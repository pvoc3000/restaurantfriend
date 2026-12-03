"use client";

import { useEffect, useRef, useState } from "react";
import { useScrollMemory } from "@/lib/scrollMemory";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { createClient } from "@/lib/supabase/client";
import { TabPicker } from "@/components/ui/TabPicker";
import { columnCell, formatCell, scaleColumns, type ScaleColumn } from "@/lib/production";
import { batchSizeFor, costingRecipe, recipeHref } from "@/lib/recipes";
import { SMALL_BUTTON_CLASS } from "@/components/ui/buttons";
import { insertBatch } from "./batchWrites";

type Line = {
  id: string;
  label: string | null;
  qty: number | null;
  unit: string | null;
  note: string | null;
  sort: number | null;
  element_id: string | null;
  scale_auto: boolean | null;
  scale_amounts: (number | string | null)[] | null;
  scale_units: (string | null)[] | null;
  hide_on_print: boolean | null;
  /** Migration 222 — 'divider' and 'spacer' are separators, not ingredients. */
  kind: string | null;
  production_elements: { name: string } | null;
};

type Step = { id: string; sort: number | null; body: string };

type Loaded = {
  recipeId: string;
  versionLabel: string;
  columns: ScaleColumn[];
  lines: Line[];
  steps: Step[];
  /**
   * THE RECIPE FOR EACH MADE INGREDIENT, by element id (Mark, 2026-12-03). A
   * line whose element has a recipe of its own ("Royal Icing" in "Royal Icing,
   * Green") links to it, so the baker can make that part without leaving the
   * batch log to go looking. The recipe is the one the element is COSTED from
   * (`costingRecipe`: first by name with a master), opened on its master.
   * Its master's strips and lines come too, for Add to batch log's size
   * (`batchSizeFor`).
   */
  made: Record<string, MadeRecipe>;
};

type MadeRecipe = {
  recipeId: string;
  scale_labels: string[] | null;
  scale_multipliers: number[] | null;
  lines: {
    label: string | null;
    qty: number | null;
    unit: string | null;
    scaleAuto: boolean;
    scaleAmounts: (number | null)[] | null;
    scaleUnits: (string | null)[] | null;
  }[];
};

/**
 * THE LOG THIS BATCH IS ON, for "Add to batch log" (Mark, 2026-12-03). Passed
 * only to someone who may add batches; without it the recipe reads as before.
 */
export type BatchRecipeLog = {
  orgId: string;
  logId: string;
  locationId: string;
  /** Every batch on the log, for "On this log". */
  batches: { id: string; elementId: string | null }[];
  /** Select a batch in the log's pane. */
  onOpen: (batchId: string) => void;
};

/**
 * THE RECIPE, BESIDE THE BATCH — FileMaker's second tab (Mark, 2026-08-09: "we
 * need a way to switch the detail pane from info to the element's recipe").
 *
 * It is a READER, not `RecipeVersionSheet`. That component is the recipe's own
 * screen: every cell editable, the AUTO switch, per-row delete, a measured
 * frame. None of that belongs half a screen down under a work list — you are
 * standing at a mixer wanting to know how much flour, and an editable grid
 * there is a way to damage the recipe with your elbow. The sheet is one link
 * away and says so.
 *
 * WHICH VERSION: the one the BATCH says it followed, falling back to the
 * element's master. That order is the point — a batch run against v19 must not
 * show v20's amounts just because somebody has since made v20 the master, which
 * is the same reason 044 snapshots `recipe_version_label` beside the id.
 *
 * ONE SCALE COLUMN AT A TIME, chosen with a TabPicker. FileMaker sets the chosen
 * batch beside a second, fainter one — a comparison — and a picker gives the
 * same comparison by switching, in a third of the width. Width is the whole
 * constraint here: this pane is ~400px tall and shares the screen, where the
 * recipe screen has a window to itself and shows all four columns at once for
 * exactly the reason it can.
 *
 * Fetched when the tab is first opened for a version and cached per version —
 * a baker flips between Info and Recipe on one batch repeatedly, and re-reading
 * three tables each time would make the tab feel broken.
 */
export function BatchRecipe({
  versionId,
  elementName,
  show = "both",
  size = "md",
  scaleLabel = null,
  batchId = null,
  log = null,
}: {
  /** The batch's version, or the element's master. Null when the element has no
   *  recipe at all — which is legitimate: generation warns about it and makes
   *  the batch anyway, because somebody will make it from memory. */
  versionId: string | null;
  elementName: string;
  /**
   * Which half. The pane shows them as TWO TABS — Ingredients, Instructions
   * (Mark, 2026-09-09) — because side by side they were the widest thing in
   * the pane and what stopped the split fitting a portrait iPad. `both` is the
   * two-column form for anywhere with the room.
   */
  show?: "both" | "ingredients" | "instructions";
  /** "lg" is the tablet's — 16px ingredients and steps, read at arm's length
   *  from a bench (Mark, 2026-09-09). */
  size?: "md" | "lg";
  /** The size the BATCH says it made (`scale_label`) — the column the tab
   *  opens on, so the amounts shown are the ones that were weighed. */
  scaleLabel?: string | null;
  /**
   * ONE FIELD, TWO PLACES (Mark, 2026-09-09: "setting the scale on the info
   * tab changes the scale on the ingredient tab, but not the other way around.
   * make them the same field"). With a batch id the size picker above the
   * ingredients WRITES `scale_label`, the same column the Info tab's Scale
   * field writes, and the shown column is derived from it; without one — a
   * reader with no batch — the picker is local to the tab.
   */
  batchId?: string | null;
  log?: BatchRecipeLog | null;
}) {
  const body = size === "lg" ? "text-[16px]" : "text-[12px]";
  const cell = size === "lg" ? "px-3 py-2" : "px-2 py-1";
  const supabase = createClient();
  // Keyed by the version it describes, both of them — see BatchHistory for why
  // the key beats clearing in an effect. Here it also means the chosen batch
  // size resets when you move to another batch WITHOUT an effect to do it, and
  // that the cached sheet is still there when you flip back to Info and return.
  const [state, setState] = useState<{
    key: string;
    loaded: Loaded | null;
    failed: string | null;
  } | null>(null);
  const [pickedColumn, setPickedColumn] = useState<{ key: string; index: number } | null>(null);
  // While the write is in flight the picker shows the size just chosen, so it
  // does not snap back to the old column for the second before the refresh.
  const [pendingLabel, setPendingLabel] = useState<string | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);
  const router = useRouter();
  // The element being added, so its button reads "Adding…" and can't double.
  const [adding, setAdding] = useState<string | null>(null);

  /**
   * ADD TO BATCH LOG (Mark, 2026-12-03): a batch for an ingredient that is made
   * from its own recipe, so the base for "Royal Icing, Red" is a row somebody
   * makes and checks off, with its own recipe tab. Sized to cover this line's
   * amount at the size on screen (`batchSizeFor`), or left unsized when the
   * recipe cannot say. Then it is selected, so you land on it.
   */
  async function addToLog(elementId: string, need: { qty: number | null; unit: string | null }) {
    if (!log || adding) return;
    const recipe = current?.loaded?.made[elementId];
    setAdding(elementId);
    setWriteError(null);
    const result = await insertBatch(supabase, {
      orgId: log.orgId,
      logId: log.logId,
      locationId: log.locationId,
      elementId,
      scaleLabel: recipe ? batchSizeFor(recipe, need) : null,
    });
    setAdding(null);
    if ("error" in result) {
      setWriteError(result.error);
      return;
    }
    log.onOpen(result.id);
    router.refresh();
  }

  async function pickSize(index: number, label: string) {
    if (!batchId) {
      setPickedColumn({ key: versionId ?? "", index });
      return;
    }
    setWriteError(null);
    setPendingLabel(label);
    const { data, error } = await supabase
      .from("production_batches")
      .update({ scale_label: label })
      .eq("id", batchId)
      .select("id");
    if (error || (data ?? []).length === 0) {
      setPendingLabel(null);
      setWriteError(error?.message ?? "That change was not saved.");
      return;
    }
    router.refresh();
  }

  const current = state?.key === versionId ? state : null;
  const column = pickedColumn?.key === versionId ? pickedColumn.index : 0;

  useEffect(() => {
    if (!versionId) return;
    let cancelled = false;
    void (async () => {
      const { data, error } = await supabase
        .from("production_recipe_versions")
        .select(
          `id, version_label, scale_labels, scale_multipliers, recipe_id,
           production_recipe_lines (
             id, label, qty, unit, note, sort, element_id,
             scale_auto, scale_amounts, scale_units, hide_on_print, kind,
             production_elements ( name )
           ),
           production_recipe_steps ( id, sort, body )`
        )
        .eq("id", versionId)
        .maybeSingle();
      if (cancelled) return;
      if (error || !data) {
        setState({
          key: versionId,
          loaded: null,
          failed: error?.message ?? "That recipe version could not be read.",
        });
        return;
      }
      const v = data as unknown as {
        recipe_id: string;
        version_label: string;
        scale_labels: string[] | null;
        scale_multipliers: number[] | null;
        production_recipe_lines: Line[];
        production_recipe_steps: Step[];
      };

      // One more read, and only when a line names an element: most recipes
      // are all purchased ingredients and skip it. A failure here costs the
      // links, not the sheet, so it is not reported.
      const elementIds = [
        ...new Set(
          (v.production_recipe_lines ?? [])
            .map((l) => l.element_id)
            .filter((id): id is string => id !== null)
        ),
      ];
      const made: Loaded["made"] = {};
      if (elementIds.length > 0) {
        const { data: recipes } = await supabase
          .from("production_recipes")
          .select(
            `id, name, element_id,
             production_recipe_versions!inner (
               scale_labels, scale_multipliers,
               production_recipe_lines ( label, qty, unit, scale_auto, scale_amounts, scale_units )
             )`
          )
          .in("element_id", elementIds)
          .eq("production_recipe_versions.is_master", true);
        if (cancelled) return;
        const links = (recipes ?? []).map((r) => ({
          id: r.id as string,
          name: r.name as string,
          elementId: r.element_id as string,
          hasMaster: true,
        }));
        for (const elementId of elementIds) {
          const recipe = costingRecipe(links, elementId);
          const row = recipe ? (recipes ?? []).find((r) => r.id === recipe.id) : null;
          const master = (row?.production_recipe_versions as unknown as {
            scale_labels: string[] | null;
            scale_multipliers: (number | string | null)[] | null;
            production_recipe_lines: {
              label: string | null;
              qty: number | string | null;
              unit: string | null;
              scale_auto: boolean | null;
              scale_amounts: (number | string | null)[] | null;
              scale_units: (string | null)[] | null;
            }[];
          }[] | undefined)?.[0];
          if (!recipe || !master) continue;
          made[elementId] = {
            recipeId: recipe.id,
            scale_labels: master.scale_labels,
            scale_multipliers: master.scale_multipliers?.map(Number) ?? null,
            lines: (master.production_recipe_lines ?? []).map((l) => ({
              label: l.label,
              qty: l.qty === null ? null : Number(l.qty),
              unit: l.unit,
              scaleAuto: l.scale_auto ?? true,
              scaleAmounts: numbers(l.scale_amounts),
              scaleUnits: l.scale_units,
            })),
          };
        }
      }

      setState({
        key: versionId,
        failed: null,
        loaded: {
          recipeId: v.recipe_id,
          versionLabel: v.version_label,
          columns: scaleColumns(v.scale_labels, v.scale_multipliers),
          // The embed arrives in no particular order; `sort` is the sheet's own.
          lines: [...(v.production_recipe_lines ?? [])].sort(bySort),
          steps: [...(v.production_recipe_steps ?? [])].sort(bySort),
          made,
        },
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [versionId, supabase]);

  // Where you were in the sheet, per batch (Mark, 2026-10-06). Keyed only once
  // the sheet has loaded: the scrollers are not rendered before that, and the
  // key changing is what arms the hook when they are.
  const linesPane = useRef<HTMLDivElement>(null);
  const stepsPane = useRef<HTMLDivElement>(null);
  const scrollKey = current?.loaded ? `${batchId ?? versionId}` : "";
  useScrollMemory(
    scrollKey && show !== "instructions" ? `pane:batch-ingredients:${scrollKey}` : "",
    linesPane
  );
  useScrollMemory(
    scrollKey && show !== "ingredients" ? `pane:batch-instructions:${scrollKey}` : "",
    stepsPane
  );

  if (!versionId) {
    return (
      <p className="text-sm text-muted">
        {elementName} has no recipe on file — generation says so when it makes
        the batch, and somebody makes it from memory.
      </p>
    );
  }
  if (current?.failed) return <p className="text-sm text-accent">{current.failed}</p>;
  const loaded = current?.loaded;
  if (!loaded) return <p className="text-sm text-muted">Reading the recipe…</p>;

  // THE `%` COLUMN IS NOT A BATCH SIZE and is dropped from the picker. It is
  // each line's baker's percentage — a share of the first ingredient, not a
  // multiple of it — so `columnCell` returns no amount for it and choosing it
  // would blank every row. The recipe's own screen has room to show it as a
  // column beside the others; here there is only one column, and it has to be
  // one you could weigh something with.
  const columns = loaded.columns.filter((c) => !c.isPercent);
  // The batch's own size IS the column (the pending one while a write lands);
  // only a reader with no batch keeps a local pick.
  const effectiveLabel = pendingLabel ?? scaleLabel;
  const batchIndex = effectiveLabel
    ? columns.findIndex((c) => c.label.trim().toLowerCase() === effectiveLabel.trim().toLowerCase())
    : -1;
  const shownIndex = batchId
    ? batchIndex >= 0
      ? batchIndex
      : 0
    : pickedColumn?.key === versionId
      ? column
      : batchIndex >= 0
        ? batchIndex
        : 0;
  const chosen = columns[Math.min(shownIndex, Math.max(columns.length - 1, 0))];
  // The base is the FIRST column rendered — not necessarily slot 0, if a label
  // has been cleared (`lib/production`'s own caveat).
  const baseMultiplier = columns[0]?.multiplier ?? 1;
  const baseIndex = columns[0]?.index ?? 0;
  // The printed sheet's rule: a line marked hide stays in the record and off the
  // page, and this IS the page as far as a baker is concerned.
  const lines = loaded.lines.filter((l) => !l.hide_on_print);
  // A line's amount at the size on screen: the cell shows it, and Add to batch
  // log sizes the new batch from it.
  const amountOf = (line: Line) =>
    chosen
      ? columnCell(
          {
            qty: line.qty,
            unit: line.unit,
            scaleAuto: line.scale_auto ?? true,
            scaleAmounts: numbers(line.scale_amounts),
            scaleUnits: line.scale_units,
          },
          chosen,
          baseMultiplier,
          baseIndex
        )
      : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2">
        {columns.length > 1 ? (
          <TabPicker
            ariaLabel="Which batch size"
            size="sm"
            value={String(shownIndex)}
            onChange={(k) => void pickSize(Number(k), columns[Number(k)]?.label ?? "")}
            // The base is the one column that may be unnamed (`scaleColumns`);
            // a tab still needs a word.
            options={columns.map((c, i) => ({ key: String(i), label: c.label || "Base" }))}
          />
        ) : null}
        <Link
          href={recipeHref(loaded.recipeId, {
            tab: "ingredients",
            version: loaded.versionLabel,
          })}
          className="text-[12px] uppercase tracking-[0.08em] text-subtle hover:underline"
        >
          Open recipe v{loaded.versionLabel} ↗
        </Link>
        {writeError ? <span className="text-sm text-accent">{writeError}</span> : null}
      </div>

      <div className={`grid min-h-0 flex-1 gap-4 ${show === "both" ? "lg:grid-cols-2" : ""}`}>
        {/* -- what goes in ------------------------------------------------- */}
        {show !== "instructions" ? (
        <div ref={linesPane} className="min-h-0 overflow-y-auto border border-hairline">
          <table className={`w-full table-fixed border-collapse ${body}`}>
            {/* INGREDIENT · AMOUNT · NOTE (Mark, 2026-08-09), where FileMaker
                prints amount first. The ingredient is what you scan down the
                column for — the amount only means anything once you have found
                the row — which is the same argument that puts the disclosure
                triangle to the RIGHT of an item's name on the order guide. */}
            <colgroup>
              {/* AMOUNT FIRST (Mark, 2026-11-03: "swap the positions of the
                  ingredient and amount columns") — read the way a baker
                  weighs: how much, then of what — and a FIXED WIDTH ("the
                  amount column doesn't need to be so wide"): it holds a figure
                  and a 48px unit, whatever the pane's width, so a share of it
                  only ever grew empty space. 7rem fits "1,250.5 each" at 12px
                  with the cell's padding; the large type gets 9rem.
                  THE NOTE IS THE ONE THAT FLEXES (Mark, the same day: "the
                  note column should grow and shrink, not the ingredient
                  column") — the recipe sheet's rule too: a name is a known
                  size, a note is prose. The ingredient is fixed at 14rem
                  (18rem large), which holds a two-word catalog name on one
                  line and wraps a long one. */}
              <col style={{ width: size === "lg" ? "9rem" : "7rem" }} />
              <col style={{ width: size === "lg" ? "18rem" : "14rem" }} />
              <col />
            </colgroup>
            <thead>
              <tr className="sticky top-0 z-10 bg-white text-left">
                {["Amount", "Ingredient", "Note"].map((h) => (
                  <th
                    key={h}
                    className={`border-b border-hairline ${cell} ${size === "lg" ? "text-[12px]" : "text-[10px]"} font-semibold uppercase tracking-[0.08em] text-muted`}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lines.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-2 py-2 text-muted">
                    No ingredients on this version.
                  </td>
                </tr>
              ) : (
                lines.map((line) =>
                  // A DIVIDER IS A RULE AND A SPACER A BLANK ROW (222) — the
                  // same breaks the recipe sheet and its print show.
                  line.kind === "divider" ? (
                    <tr key={line.id} aria-hidden>
                      <td colSpan={3} className="px-2 py-1">
                        <div className="border-b border-ink" />
                      </td>
                    </tr>
                  ) : line.kind === "spacer" ? (
                    <tr key={line.id} aria-hidden>
                      <td colSpan={3} className="h-4" />
                    </tr>
                  ) : (
                  <tr key={line.id} className="align-top">
                    {/* THE FIGURE RIGHT, THE UNIT LEFT, A GAP BETWEEN (Mark,
                        2026-09-09) — so the numbers line up on their ones
                        column down the list and the units line up on their
                        first letter, which is how a printed recipe sets them
                        and how a baker reads down one. Two spans, never one
                        string: `formatCell` with no unit is the bare figure. */}
                    <td className={`${cell} tabular-nums whitespace-nowrap`}>
                      {(() => {
                        const amount = amountOf(line);
                        if (!amount || amount.qty === null) return null;
                        return (
                          <span className="flex gap-2">
                            <span className="flex-1 text-right">
                              {formatCell({ qty: amount.qty, unit: null })}
                            </span>
                            <span className="w-12 text-left">{amount.unit ?? ""}</span>
                          </span>
                        );
                      })()}
                    </td>
                    {/* THE ELEMENT'S NAME LEADS; `label` is only a fallback —
                        FMP's `columnName_t` override goes stale when a version
                        is copied (2026-08-08's lesson, same order here). */}
                    <td className={cell}>
                      {line.element_id && loaded.made[line.element_id] ? (
                        <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                          <Link
                            href={recipeHref(loaded.made[line.element_id].recipeId, { tab: "ingredients" })}
                            className="text-ink underline decoration-neutral-400 underline-offset-[3px] hover:decoration-neutral-900"
                          >
                            {line.production_elements?.name ?? line.label ?? "—"}
                          </Link>
                          {log ? (
                            <LogButton
                              elementId={line.element_id}
                              log={log}
                              adding={adding === line.element_id}
                              onAdd={() =>
                                void addToLog(line.element_id!, amountOf(line) ?? { qty: null, unit: null })
                              }
                            />
                          ) : null}
                        </span>
                      ) : (
                        (line.production_elements?.name ?? line.label ?? "—")
                      )}
                    </td>
                    <td className={`${cell} text-muted`}>{line.note ?? ""}</td>
                  </tr>
                  )
                )
              )}
            </tbody>
          </table>
        </div>
        ) : null}

        {/* -- what to do with it -------------------------------------------- */}
        {show !== "ingredients" ? (
        <div ref={stepsPane} className="min-h-0 overflow-y-auto border border-hairline p-2">
          {show === "both" ? (
            <h3 className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
              Instructions
            </h3>
          ) : null}
          {loaded.steps.length === 0 ? (
            <p className={`mt-1 ${body} text-muted`}>No procedure on this version.</p>
          ) : (
            <ol className={`mt-1 ${size === "lg" ? "space-y-4" : "space-y-2"}`}>
              {loaded.steps.map((s, i) => (
                <li key={s.id} className={`flex gap-2 ${body}`}>
                  <span className="shrink-0 tabular-nums text-subtle">{i + 1}.</span>
                  <span className="whitespace-pre-wrap">{s.body}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
        ) : null}
      </div>
    </div>
  );
}

function bySort(a: { sort: number | null }, b: { sort: number | null }) {
  return (a.sort ?? Number.MAX_SAFE_INTEGER) - (b.sort ?? Number.MAX_SAFE_INTEGER);
}

/** Postgres numerics arrive as strings over PostgREST. */
function numbers(raw: (number | string | null)[] | null): (number | null)[] | null {
  if (!raw) return null;
  return raw.map((v) => (v === null || v === "" ? null : Number(v)));
}

/**
 * "Add to batch log", or "On this log" once a batch of that element is there,
 * which selects it instead of adding a second (Mark, 2026-12-03). Red, green
 * and yellow on one log each need Royal Icing, and three Royal Icing batches
 * would be three bowls where one is wanted; the baker sizes the one for all of
 * them.
 */
function LogButton({
  elementId,
  log,
  adding,
  onAdd,
}: {
  elementId: string;
  log: BatchRecipeLog;
  adding: boolean;
  onAdd: () => void;
}) {
  const existing = log.batches.find((b) => b.elementId === elementId);
  return existing ? (
    <button type="button" onClick={() => log.onOpen(existing.id)} className={SMALL_BUTTON_CLASS}>
      On this log
    </button>
  ) : (
    <button type="button" onClick={onAdd} disabled={adding} className={SMALL_BUTTON_CLASS}>
      {adding ? "Adding…" : "Add to batch log"}
    </button>
  );
}
