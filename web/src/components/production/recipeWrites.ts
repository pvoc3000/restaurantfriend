import type { SupabaseClient } from "@supabase/supabase-js";
import { RECIPE_IMAGE_BUCKET, recipeImagePath } from "@/lib/recipeImages";
import { nextRecipeVersion } from "@/lib/recipes";
import { scaleColumns, scaleWidth, withoutSlot } from "@/lib/production";

/**
 * The recipe record's writes for the title row's Actions menu (Mark,
 * 2026-09-12): Duplicate makes a new family from one version, Delete removes
 * this one, and New Version (2026-11-03) adds a version inside it.
 */

type Row = Record<string, unknown>;

/**
 * Columns never carried onto a copy. The rest are copied as `select("*")`
 * returns them, so a column added by a later migration comes along without
 * this list having to learn about it — `ProductionItemActions`' lesson that a
 * hand-written column list goes stale (049 dropped one it named).
 *
 * `legacy_id` is FileMaker's identity; two rows claiming it would corrupt any
 * reconciliation against the export. `source_payload` holds FMP's modified
 * stamp, which the record reads as MODIFIED — a copy made today was not
 * modified in 2022.
 */
const NEVER_COPIED = new Set([
  "id",
  "created_at",
  "updated_at",
  "created_by",
  "updated_by",
  "legacy_id",
  "source_payload",
]);

function strip(row: Row): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) {
    if (!NEVER_COPIED.has(k)) out[k] = v;
  }
  return out;
}

/**
 * DUPLICATE RECIPE: a new recipe from ONE version (Mark, 2026-12-03). It copies
 * the version on screen, with its lines, steps and step pictures, as v01 of a new
 * family with the name and element the dialog asked for.
 *
 * IT USED TO COPY THE WHOLE FAMILY (2026-09-12), every version back to
 * FileMaker's, under "… copy", against the SAME element, with no way to rename
 * it from the record. Making "Royal icing, green" from Royal Icing gave a recipe
 * with Royal Icing's whole history, the wrong name and the wrong element (Mark:
 * "duplicating a recipe should not duplicate the version history — it should be
 * a fresh start from the version you're copying from"). The history of how
 * Royal Icing got to v11 is Royal Icing's.
 *
 * The new v01 is the MASTER, because a family's only version has to be: every
 * reader goes through the master (`NewRecipe` says why). Its note and testing
 * notes start empty, as `newRecipeVersion`'s do: they describe the version they
 * were written on. Each step picture becomes its OWN storage object, because
 * 041's policies authorise off the folder, and a shared object would vanish from
 * both when either removed it.
 *
 * The recipe keeps its original's type and Active flag. Joining an element can
 * change what it costs; the dialog says so first (`recipeJoinNote`).
 *
 * No transaction spans it; a failure part way through keeps what it made and
 * says so.
 */
export async function duplicateRecipe(
  supabase: SupabaseClient,
  recipeId: string,
  fromVersionId: string,
  to: { name: string; elementId: string }
): Promise<{ id: string; warning?: string } | { error: string; id?: string }> {
  const [{ data: recipe, error }, { data: from, error: vErr }] = await Promise.all([
    supabase.from("production_recipes").select("*").eq("id", recipeId).maybeSingle(),
    supabase
      .from("production_recipe_versions")
      .select("*, production_recipe_lines ( * ), production_recipe_steps ( * )")
      .eq("id", fromVersionId)
      .eq("recipe_id", recipeId)
      .maybeSingle(),
  ]);
  if (error || !recipe) return { error: error?.message ?? "The recipe could not be read." };
  if (vErr || !from) return { error: vErr?.message ?? "The version could not be read." };

  const name = to.name.trim();
  const { data: made, error: recipeError } = await supabase
    .from("production_recipes")
    .insert({ ...strip(recipe as Row), name, element_id: to.elementId, source: "app" })
    .select("id")
    .single();
  if (recipeError || !made) {
    return { error: recipeError?.message ?? "The copy could not be created." };
  }
  const newId = made.id as string;

  const { production_recipe_lines: lines, production_recipe_steps: steps, ...version } =
    from as Row & { production_recipe_lines: Row[]; production_recipe_steps: Row[] };

  const { data: nv, error: nvErr } = await supabase
    .from("production_recipe_versions")
    .insert({
      ...strip(version),
      recipe_id: newId,
      // BARE, no "v": every reader prefixes it (see `NewRecipe`).
      version_label: "01",
      version_sort: 1,
      is_master: true,
      is_active: true,
      note: null,
      testing_notes: null,
      source: "app",
    })
    .select("id")
    .single();
  if (nvErr || !nv) {
    return {
      id: newId,
      error: `${name} was created, but v${version.version_label} could not be copied into it: ${nvErr?.message ?? "nothing was written"}`,
    };
  }

  const copied = await copyVersionContent(
    supabase,
    String(recipe.org_id),
    nv.id as string,
    lines,
    steps
  );
  if ("error" in copied) {
    return {
      id: newId,
      error: `${name} was created, but the ${copied.error} of v${version.version_label} could not be copied: ${copied.message}`,
    };
  }
  return copied.lostImages > 0
    ? {
        id: newId,
        warning: `${copied.lostImages} step picture${copied.lostImages === 1 ? "" : "s"} could not be copied.`,
      }
    : { id: newId };
}

/**
 * One version's ingredient lines and procedure steps, written under another
 * version — Duplicate Recipe's inner loop, and the whole of New Version's.
 * Each step picture becomes its own storage object (see `duplicateRecipe`); a
 * picture that will not copy leaves its step without one and is counted.
 */
async function copyVersionContent(
  supabase: SupabaseClient,
  orgId: string,
  versionId: string,
  lines: Row[] | null | undefined,
  steps: Row[] | null | undefined
): Promise<{ lostImages: number } | { error: "ingredients" | "procedure"; message: string }> {
  let lostImages = 0;

  if (lines?.length) {
    const rows = lines.map((l) => ({ ...strip(l), version_id: versionId }));
    const { data, error: lErr } = await supabase
      .from("production_recipe_lines")
      .insert(rows)
      .select("id");
    if (lErr || data?.length !== rows.length) {
      return { error: "ingredients", message: lErr?.message ?? "not every line was written" };
    }
  }

  if (steps?.length) {
    const rows: Row[] = [];
    for (const s of steps) {
      const row: Row = { ...strip(s), version_id: versionId };
      const from = s.image_path as string | null;
      if (from) {
        const to = recipeImagePath(orgId, versionId, (s.image_name as string | null) ?? from);
        const { error: copyErr } = await supabase.storage.from(RECIPE_IMAGE_BUCKET).copy(from, to);
        if (copyErr) {
          row.image_path = null;
          row.image_name = null;
          lostImages += 1;
        } else {
          row.image_path = to;
        }
      }
      rows.push(row);
    }
    const { data, error: sErr } = await supabase
      .from("production_recipe_steps")
      .insert(rows)
      .select("id");
    if (sErr || data?.length !== rows.length) {
      return { error: "procedure", message: sErr?.message ?? "not every step was written" };
    }
  }

  return { lostImages };
}

/**
 * NEW VERSION (Mark, 2026-11-03): FileMaker's "duplicate the version, bump the
 * number", which Duplicate Recipe did not do (it copied the whole family then,
 * and since 2026-12-03 makes a NEW family from one version).
 * The version on screen is copied into the same recipe as the next number
 * (`nextRecipeVersion`), with its lines, steps and pictures.
 *
 * THE COPY IS NOT THE MASTER. The master is what costing, item prices and batch
 * logs read, so a version still being worked out would change them the moment
 * it existed; Make master on the Info tab is the deliberate second step. Its
 * note and testing notes start empty — they describe the version they were
 * written on, and v06 carrying v5's "less sugar" would say something untrue.
 */
export async function newRecipeVersion(
  supabase: SupabaseClient,
  recipeId: string,
  fromVersionId: string
): Promise<
  { label: string; warning?: string } | { error: string; label?: string }
> {
  const [{ data: from, error }, { data: siblings, error: sErr }] = await Promise.all([
    supabase
      .from("production_recipe_versions")
      .select("*, production_recipe_lines ( * ), production_recipe_steps ( * )")
      .eq("id", fromVersionId)
      .maybeSingle(),
    supabase
      .from("production_recipe_versions")
      .select("version_label, version_sort")
      .eq("recipe_id", recipeId),
  ]);
  if (error || !from) return { error: error?.message ?? "The version could not be read." };
  if (sErr) return { error: sErr.message };

  const next = nextRecipeVersion(
    (siblings ?? []).map((v) => ({
      version_label: String(v.version_label),
      version_sort: v.version_sort === null ? null : Number(v.version_sort),
    }))
  );

  const { production_recipe_lines: lines, production_recipe_steps: steps, ...version } =
    from as Row & { production_recipe_lines: Row[]; production_recipe_steps: Row[] };

  const { data: made, error: vErr } = await supabase
    .from("production_recipe_versions")
    .insert({
      ...strip(version),
      recipe_id: recipeId,
      version_label: next.label,
      version_sort: next.sort,
      is_master: false,
      is_active: true,
      note: null,
      testing_notes: null,
      source: "app",
    })
    .select("id")
    .single();
  if (vErr || !made) {
    return { error: vErr?.message ?? `v${next.label} could not be created.` };
  }

  const copied = await copyVersionContent(
    supabase,
    String(version.org_id),
    made.id as string,
    lines,
    steps
  );
  if ("error" in copied) {
    return {
      label: next.label,
      error: `v${next.label} was created, but the ${copied.error} of v${version.version_label} could not be copied: ${copied.message}`,
    };
  }
  return copied.lostImages > 0
    ? {
        label: next.label,
        warning: `${copied.lostImages} step picture${copied.lostImages === 1 ? "" : "s"} could not be copied.`,
      }
    : { label: next.label };
}

/**
 * REMOVE A BATCH-SIZE COLUMN from a version (Mark, 2026-11-03). The slot is
 * emptied rather than spliced out — `withoutSlot` says why — on the version and
 * on every line that holds something there, and a version costed AT this
 * column goes back to being costed at the base.
 *
 * Version first: once its label is blank the column is gone from every screen,
 * so a failure on the lines after it leaves stale typed values nobody can see
 * rather than a column with half its amounts. Each write `.select()`s its row.
 */
export async function removeScaleColumn(
  supabase: SupabaseClient,
  version: {
    id: string;
    scale_labels: string[] | null;
    scale_multipliers: number[] | null;
    cost_column: number | null;
    lines: { id: string; scaleAmounts: (number | null)[] | null; scaleUnits: (string | null)[] | null }[];
  },
  index: number
): Promise<{ ok: true } | { error: string }> {
  const remaining = scaleColumns(version.scale_labels, version.scale_multipliers).filter(
    (c) => c.index !== index
  );
  const width = scaleWidth(remaining);

  const { data, error } = await supabase
    .from("production_recipe_versions")
    .update({
      scale_labels: withoutSlot(version.scale_labels, index, width, ""),
      scale_multipliers: withoutSlot(version.scale_multipliers, index, width, null),
      ...(version.cost_column === index ? { cost_column: null } : {}),
    })
    .eq("id", version.id)
    .select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "Nothing changed — this version is not one you may edit." };

  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
  const writes = version.lines
    .map((l) => ({
      id: l.id,
      amounts: withoutSlot(l.scaleAmounts, index, width, null),
      units: withoutSlot(l.scaleUnits, index, width, null),
      was: l,
    }))
    .filter((w) => !same(w.amounts, w.was.scaleAmounts) || !same(w.units, w.was.scaleUnits));
  const results = await Promise.all(
    writes.map((w) =>
      supabase
        .from("production_recipe_lines")
        // BOTH strips in one statement — 041 keeps them the same length.
        .update({ scale_amounts: w.amounts, scale_units: w.units })
        .eq("id", w.id)
        .select("id")
    )
  );
  const failed = results.find((r) => r.error || !r.data?.length);
  if (failed) {
    return {
      error: `The column was removed, but not every line's typed amounts were cleared: ${failed.error?.message ?? "not allowed"}`,
    };
  }
  return { ok: true };
}

/** What a delete takes with it, counted before asking. */
export async function recipeDeleteCounts(
  supabase: SupabaseClient,
  recipeId: string
): Promise<
  | { versions: number; lines: number; steps: number; batches: number; imagePaths: string[] }
  | { error: string }
> {
  const { data, error } = await supabase
    .from("production_recipe_versions")
    .select("id, production_recipe_lines ( id ), production_recipe_steps ( id, image_path )")
    .eq("recipe_id", recipeId);
  if (error) return { error: error.message };
  const versions = (data ?? []) as {
    id: string;
    production_recipe_lines: { id: string }[];
    production_recipe_steps: { id: string; image_path: string | null }[];
  }[];
  const ids = versions.map((v) => v.id);
  let batches = 0;
  if (ids.length) {
    const { count } = await supabase
      .from("production_batches")
      .select("id", { count: "exact", head: true })
      .in("recipe_version_id", ids);
    batches = count ?? 0;
  }
  return {
    versions: versions.length,
    lines: versions.reduce((n, v) => n + v.production_recipe_lines.length, 0),
    steps: versions.reduce((n, v) => n + v.production_recipe_steps.length, 0),
    batches,
    imagePaths: versions.flatMap((v) =>
      v.production_recipe_steps.map((s) => s.image_path).filter((p): p is string => !!p)
    ),
  };
}

/** The confirm's wording — pure, so the sentence can be read in one place. */
export function recipeDeleteMessage(
  name: string,
  c: { versions: number; lines: number; steps: number; batches: number }
): string {
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const parts = [
    plural(c.versions, "version", "versions"),
    plural(c.lines, "ingredient line", "ingredient lines"),
    plural(c.steps, "procedure step", "procedure steps"),
  ];
  return (
    `Delete "${name}"?\n\n` +
    `Its ${parts.join(", ")} go with it. This cannot be undone.` +
    (c.batches > 0
      ? `\n\n${plural(c.batches, "batch log entry names", "batch log entries name")} one of its versions; ${c.batches === 1 ? "it keeps" : "they keep"} its record but lose the link.`
      : "")
  );
}

/**
 * Delete the family. 036 cascades versions, and those their lines and steps;
 * `production_batches.recipe_version_id` goes null (044). Row FIRST, then the
 * step pictures — an orphan object is invisible and harmless, where a removed
 * picture with its row still naming it is not.
 */
export async function deleteRecipe(
  supabase: SupabaseClient,
  recipeId: string,
  imagePaths: string[]
): Promise<{ ok: true } | { error: string }> {
  const { data, error } = await supabase
    .from("production_recipes")
    .delete()
    .eq("id", recipeId)
    .select("id");
  if (error) return { error: error.message };
  // A delete matching no policy removes zero rows and returns NO error.
  if (!data?.length) return { error: "Nothing was deleted — you may not have permission." };
  if (imagePaths.length) await supabase.storage.from(RECIPE_IMAGE_BUCKET).remove(imagePaths);
  return { ok: true };
}

/**
 * Point a recipe at a different element. One column, because a recipe makes
 * exactly one element — so this is always a move, never a second link.
 *
 * The row count is read back: RLS filters an update to zero rows without an
 * error, and a bare update would report a link that was never made.
 */
export async function moveRecipe(
  supabase: SupabaseClient,
  recipeId: string,
  elementId: string
): Promise<{ ok: true } | { error: string }> {
  const { data, error } = await supabase
    .from("production_recipes")
    .update({ element_id: elementId })
    .eq("id", recipeId)
    .select("id");
  if (error) return { error: error.message };
  if (!data || data.length === 0)
    return { error: "Nothing changed — this recipe is not one you may edit." };
  return { ok: true };
}
