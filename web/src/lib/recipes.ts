// The recipe record's own address: which section you are reading, and which
// version of the recipe you are reading it for.
//
// Both live in the URL, which is this app's rule for view state and is what
// makes the two agree: the sections are real addresses (`ui/SectionNav`, not a
// `TabPicker`), and a version held in client state instead would be lost the
// moment you moved between them.

import {
  columnCell,
  metadataLine,
  scaleColumns,
  type ScalableLine,
} from "./production";
import { convert } from "./units";

export type RecipeTab = "info" | "ingredients" | "procedure";

export const RECIPE_TABS: RecipeTab[] = ["info", "ingredients", "procedure"];

export const RECIPE_TAB_LABEL: Record<RecipeTab, string> = {
  info: "Info",
  ingredients: "Ingredients",
  procedure: "Procedure",
};

/**
 * Tab slugs that no longer exist, and where they now go.
 *
 * `recipe` held the ingredients AND the procedure on one screen until
 * 2026-08-11, when they were split because the two lists sharing one viewport
 * left both crowded (Mark: "it's a little crowded vertically"). Falling back to
 * `info` like any other unrecognised value would be wrong for this one: it is
 * not a typo, it is every link, bookmark and remembered nav path written before
 * the split, and they all meant the ingredients.
 */
const RETIRED_TABS: Record<string, RecipeTab> = { recipe: "ingredients" };

/**
 * The tab a request is asking for. Anything unrecognised — a stale bookmark, a
 * typo, a missing parameter — falls back to `info` rather than throwing or
 * rendering an empty shell: a bad tab should show you the record, not an error.
 */
export function parseRecipeTab(raw: string | string[] | undefined): RecipeTab {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if ((RECIPE_TABS as string[]).includes(value ?? "")) return value as RecipeTab;
  return RETIRED_TABS[value ?? ""] ?? "info";
}

/**
 * The version label a request is asking for, or null for "whichever is master".
 *
 * The LABEL and not the id, because this is the one identifier on the screen a
 * person reads and says out loud — `?v=11` is a URL somebody can check at a
 * glance, and a uuid is not. A label that matches nothing falls through to the
 * master, so a version deleted after a link was shared still lands on the
 * recipe.
 */
export function parseRecipeVersion(raw: string | string[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = (value ?? "").trim();
  return trimmed === "" ? null : trimmed;
}

/**
 * A link to one section of the recipe you are already on, at one version.
 *
 * It carries the CURRENT params through — `from` and `fromLabel` above all, or
 * moving between tabs would quietly strip the breadcrumb trail that led here and
 * the record book would lose its found set.
 *
 * The defaults write NO parameter: `info` is the plain record address, and so is
 * the master version. That keeps every link already stored elsewhere — the
 * list's rows, the found set, a pasted URL — pointing at something canonical.
 */
export function recipeHref(
  id: string,
  {
    tab,
    version,
  }: {
    tab: RecipeTab;
    /** The version label, or null for the master. */
    version?: string | null;
  },
  params: Record<string, string | string[] | undefined> = {}
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key === "tab" || key === "v") continue;
    const single = Array.isArray(value) ? value[0] : value;
    if (single) search.set(key, single);
  }
  if (tab !== "info") search.set("tab", tab);
  if (version) search.set("v", version);
  const query = search.toString();
  return `/recipes/${id}${query ? `?${query}` : ""}`;
}

/**
 * What the ingredient picker was asked for — an element from the catalog, a
 * name that isn't one, or nothing.
 *
 * The picker is ONE `PickList` with `allowNew`, so both answers arrive as the
 * same string and only the caller's option list can tell them apart. That is
 * the whole of the correctness here: an element id written into `label` gives a
 * line named `0b39de9c-…`, and a typed name written into `element_id` is a
 * foreign-key violation. Neither is recoverable by looking at the row.
 *
 * Why one control rather than two fields: a recipe line is EITHER a catalog
 * element or a bare name (036 made `element_id` nullable for FileMaker's
 * "pinch of salt" lines), and asking which before asking what would put a mode
 * switch in front of the common case. Choosing from the list is the common
 * case; typing something the catalog has never heard of is the exception, and
 * `allowNew` is exactly the shape the rest of the app uses for that.
 */
export type IngredientChoice =
  | { kind: "element"; elementId: string }
  | { kind: "label"; label: string }
  | { kind: "clear" };

export function ingredientChoice(
  next: string,
  elementIds: ReadonlySet<string>
): IngredientChoice {
  const value = next.trim();
  if (!value) return { kind: "clear" };
  if (elementIds.has(value)) return { kind: "element", elementId: value };
  return { kind: "label", label: value };
}

/**
 * The columns that choice writes onto `production_recipe_lines`.
 *
 * LINKING AN ELEMENT DOES NOT TOUCH `label`, and that is deliberate: on a line
 * somebody typed a name into, that text is their own words and the sheet
 * already knows what to do with it — it renders under the element's name as
 * FileMaker's `columnName_t` override, and hides itself when the two agree.
 * Clearing it would silently destroy what they wrote in the act of improving
 * the row.
 *
 * A typed name likewise leaves `element_id` alone: this control is only ever
 * offered on a line that has none, so there is nothing to unlink.
 */
export function ingredientUpdate(
  choice: IngredientChoice
): { element_id?: string; label?: string | null } {
  switch (choice.kind) {
    case "element":
      return { element_id: choice.elementId };
    case "label":
      return { label: choice.label };
    case "clear":
      return { label: null };
  }
}

/** One recipe family as the link between a recipe and its element sees it. */
export type RecipeLink = {
  id: string;
  name: string;
  /** `production_recipes.element_id` — the ONE element this recipe makes. */
  elementId: string;
  /** Whether the family has a master version, which is all costing reads. */
  hasMaster: boolean;
};

/**
 * WHERE A LINE ADDED BELOW ANOTHER GOES (Mark, 2026-11-03: "selecting any
 * add… option adds a row below the row the sending button is on").
 *
 * `sorts` are the version's lines in the order shown; the new line goes after
 * `index`. Sort is an integer, so:
 *   · the LAST line — ten past it, the add dialogs' habit;
 *   · room before the next line — halfway into the gap (10 and 20 → 15);
 *   · no room, or a null anywhere (a null sorts last and would put the new
 *     line somewhere nobody chose) — `renumber` the whole list in tens first,
 *     the drag's own numbering, and go five past this line.
 * `renumber` is the new Sort for each EXISTING line, in the same order, or
 * null when nothing needs to move.
 */
export function sortBelow(
  sorts: readonly (number | null)[],
  index: number
): { sort: number; renumber: number[] | null } {
  const cur = sorts[index];
  const next = sorts[index + 1];
  const clean = sorts.every((s) => s !== null);
  if (clean && cur !== null && cur !== undefined) {
    if (index === sorts.length - 1) return { sort: cur + 10, renumber: null };
    if (next !== null && next !== undefined && next - cur >= 2) {
      return { sort: cur + Math.floor((next - cur) / 2), renumber: null };
    }
  }
  const renumber = sorts.map((_, i) => (i + 1) * 10);
  return { sort: (index + 1) * 10 + 5, renumber };
}

/**
 * `sortBelow` as a placement for a list of rows: the new row's Sort, and the
 * rows whose Sort has to change first, by id. Only rows whose number actually
 * changes are listed, so a renumber writes as little as it can. `rows` are in
 * the order shown. `index` -1 on an empty list places the first row.
 *
 * Shared by the ingredient and procedure rows' ⋯ ("add below this one") and
 * the Actions menu's adds, which go below the LAST row (2026-12-03).
 */
export function placeBelow(
  rows: readonly { id: string; sort: number | null }[],
  index: number
): { sort: number; renumber: { id: string; sort: number }[] } {
  if (rows.length === 0) return { sort: 10, renumber: [] };
  const r = sortBelow(rows.map((row) => row.sort), index);
  return {
    sort: r.sort,
    renumber: r.renumber
      ? rows
          .map((row, j) => ({ id: row.id, sort: r.renumber![j], was: row.sort }))
          .filter((w) => w.sort !== w.was)
          .map(({ id, sort }) => ({ id, sort }))
      : [],
  };
}

/**
 * The number a recipe's next version takes: one past the highest it has, read
 * from `version_sort` AND from the label's leading digits, since FileMaker left
 * some rows with only one of the two ("27a" sorts at 27.1).
 *
 * Two digits, the way 460 of FileMaker's 490 labels are written and the way
 * New Recipe writes its "01" — so Pavemint's 04, 5 is followed by 06. Bare,
 * no "v": every reader prefixes it.
 */
export function nextRecipeVersion(
  versions: { version_label: string; version_sort: number | null }[]
): { label: string; sort: number } {
  let high = 0;
  for (const v of versions) {
    if (v.version_sort !== null && Number.isFinite(v.version_sort)) {
      high = Math.max(high, Math.floor(v.version_sort));
    }
    const lead = parseInt(v.version_label, 10);
    if (Number.isFinite(lead)) high = Math.max(high, lead);
  }
  const n = high + 1;
  return { label: String(n).padStart(2, "0"), sort: n };
}

/**
 * The recipe an element is costed from: its first family BY NAME that has a
 * master version.
 *
 * `loadProductionGraph` makes this choice with the same sort and the same test;
 * this is that rule on its own so a screen can say what a move would do BEFORE
 * it is made. Change one and the other has to follow.
 */
export function costingRecipe(recipes: RecipeLink[], elementId: string): RecipeLink | null {
  return (
    recipes
      .filter((r) => r.elementId === elementId && r.hasMaster)
      .sort((a, b) => a.name.localeCompare(b.name))[0] ?? null
  );
}

/**
 * What a NEW recipe joining an element does to that element's cost, for the
 * Duplicate Recipe dialog: a sentence when it would take over the costing,
 * null when it changes nothing worth saying.
 *
 * An element with no recipe yet gaining one is the point of the copy, so that
 * says nothing. One that is already costed from another recipe is costed from
 * whichever sorts first by name (`costingRecipe`), and a copy named to sort
 * ahead would take over quietly, so that is said before it happens.
 */
export function recipeJoinNote(
  recipes: RecipeLink[],
  toElementId: string,
  name: string,
  elementName: string
): string | null {
  const before = costingRecipe(recipes, toElementId);
  if (!before || name.trim() === "") return null;
  const after = costingRecipe(
    [...recipes, { id: "", name: name.trim(), elementId: toElementId, hasMaster: true }],
    toElementId
  );
  return after && after.id === ""
    ? `${elementName} is costed from “${before.name}” today. It will be costed from “${name.trim()}”, which comes first by name.`
    : null;
}

/**
 * What pointing a recipe at a different element does, in sentences for the
 * confirm that precedes it.
 *
 * A recipe makes exactly one element, so linking it to another is always a
 * MOVE, and a move can change what two elements cost: the one it leaves may
 * lose the recipe it was costed from, and the one it joins is costed from
 * whichever of its recipes sorts first. Empty when there is nothing to move.
 */
export function recipeMoveNotes(
  recipes: RecipeLink[],
  recipeId: string,
  toElementId: string,
  elementName: (id: string) => string
): string[] {
  const recipe = recipes.find((r) => r.id === recipeId);
  if (!recipe || recipe.elementId === toElementId) return [];

  const from = elementName(recipe.elementId);
  const to = elementName(toElementId);
  const moved = recipes.map((r) => (r.id === recipeId ? { ...r, elementId: toElementId } : r));
  const notes = [`“${recipe.name}” will make ${to} instead of ${from}.`];

  if (costingRecipe(recipes, recipe.elementId)?.id === recipeId) {
    const next = costingRecipe(moved, recipe.elementId);
    notes.push(
      next
        ? `${from} will be costed from “${next.name}”.`
        : `${from} will have no recipe to cost it from.`
    );
  }

  const before = costingRecipe(recipes, toElementId);
  const after = costingRecipe(moved, toElementId);
  if (after?.id === recipeId) {
    notes.push(
      before
        ? `${to} is costed from “${before.name}” today. It will be costed from “${recipe.name}”, which comes first by name.`
        : `${to} will be costed from “${recipe.name}”.`
    );
  } else if (before) {
    notes.push(`${to} will still be costed from “${before.name}”, which comes first by name.`);
  } else {
    notes.push(`“${recipe.name}” has no master version, so ${to} will have no cost from it.`);
  }
  return notes;
}

/**
 * WHICH BATCH SIZE TO MAKE OF A RECIPE, to cover an amount another batch needs
 * (Mark, 2026-12-03: a batch log's "Add to batch log" for an ingredient that is
 * made from its own recipe, such as Royal Icing in Royal Icing, Red).
 *
 * The recipe's sizes are its named columns, and what each one MAKES is its
 * Expected Yield row at that column (`recipeCostMatrix` reads it the same
 * way). The choice is the SMALLEST size whose yield covers the need. When none
 * does, it is the LARGEST, and somebody makes more than one. The answer is the
 * column's label, which is what a batch's `scale_label` stores.
 *
 * Null when it cannot say, so the batch is added with no size chosen: no
 * Expected Yield row (Cinnamon Butter, Simple Syrup on 2026-12-03), no amount
 * on the line asking, or units that do not convert (a need in oz against a
 * yield in qt). An unnamed base column has no label to store, which is null
 * too: a batch with no size already reads as the base.
 */
export function batchSizeFor(
  version: {
    scale_labels: string[] | null;
    scale_multipliers: number[] | null;
    lines: readonly (ScalableLine & { label: string | null })[];
  },
  need: { qty: number | null; unit: string | null }
): string | null {
  if (need.qty === null || !(need.qty > 0)) return null;
  const yieldLine = metadataLine(version.lines, "yield");
  if (!yieldLine) return null;

  const columns = scaleColumns(version.scale_labels, version.scale_multipliers).filter(
    (c) => !c.isPercent
  );
  const base = columns[0]?.multiplier ?? 1;
  const baseIndex = columns[0]?.index ?? 0;

  const sizes: { label: string; makes: number }[] = [];
  for (const column of columns) {
    const cell = columnCell(yieldLine, column, base, baseIndex);
    if (cell.qty === null || !(cell.qty > 0)) continue;
    const needed = sameUnit(need.unit, cell.unit)
      ? need.qty
      : need.unit && cell.unit
        ? convert(need.qty, need.unit, cell.unit)
        : null;
    if (needed === null) continue;
    // In units of "how much this size covers", so sizes whose yields are
    // written in different units still compare.
    sizes.push({ label: column.label, makes: cell.qty / needed });
  }
  if (sizes.length === 0) return null;

  // A hair under 1 still covers: 0.75 qt written as 0.7499 after a conversion
  // is the same batch.
  const covering = sizes.filter((s) => s.makes >= 1 - 1e-6).sort((a, b) => a.makes - b.makes);
  const chosen = covering[0] ?? [...sizes].sort((a, b) => b.makes - a.makes)[0];
  return chosen.label === "" ? null : chosen.label;
}

function sameUnit(a: string | null, b: string | null): boolean {
  return (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();
}
