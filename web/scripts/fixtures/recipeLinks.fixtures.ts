// Pointing a recipe at a different element.
//
// A recipe makes exactly one element, so linking is a move, and costing takes
// an element's FIRST recipe by name that has a master version. These pin what
// the confirm says a move will do to both elements' costs.

import { batchSizeFor, costingRecipe, nextRecipeVersion, placeBelow, recipeJoinNote, recipeMoveNotes, sortBelow, type RecipeLink } from "../../src/lib/recipes";
import { test, eq } from "./harness";

const NAMES: Record<string, string> = { glaze: "Chocolate Glaze", cream: "Vanilla Cream", bare: "Sprinkles" };
const name = (id: string) => NAMES[id] ?? id;

const RECIPES: RecipeLink[] = [
  { id: "r1", name: "Chocolate Glaze", elementId: "glaze", hasMaster: true },
  { id: "r2", name: "Chocolate Glaze copy", elementId: "glaze", hasMaster: true },
  { id: "r3", name: "Vanilla Cream", elementId: "cream", hasMaster: true },
  { id: "r4", name: "A draft", elementId: "cream", hasMaster: false },
];

test("an element is costed from its first recipe by name", () => {
  eq(costingRecipe(RECIPES, "glaze")?.id, "r1", "glaze");
});

test("a recipe with no master version is passed over, whatever its name", () => {
  eq(costingRecipe(RECIPES, "cream")?.id, "r3", "cream");
});

test("an element with no recipe is costed from none", () => {
  eq(costingRecipe(RECIPES, "bare"), null, "bare");
});

test("moving to the element it already makes is nothing", () => {
  eq(recipeMoveNotes(RECIPES, "r1", "glaze", name), [], "notes");
});

test("moving the costing recipe hands its element to the next one", () => {
  eq(
    recipeMoveNotes(RECIPES, "r1", "bare", name),
    [
      "“Chocolate Glaze” will make Sprinkles instead of Chocolate Glaze.",
      "Chocolate Glaze will be costed from “Chocolate Glaze copy”.",
      "Sprinkles will be costed from “Chocolate Glaze”.",
    ],
    "notes"
  );
});

test("moving an element's only costed recipe leaves it with none", () => {
  eq(
    recipeMoveNotes(RECIPES, "r3", "bare", name)[1],
    "Vanilla Cream will have no recipe to cost it from.",
    "from"
  );
});

test("a recipe that sorts first takes over the element it joins", () => {
  eq(
    recipeMoveNotes(RECIPES, "r1", "cream", name)[2],
    "Vanilla Cream is costed from “Vanilla Cream” today. It will be costed from “Chocolate Glaze”, which comes first by name.",
    "to"
  );
});

test("a recipe that sorts later changes nothing where it lands", () => {
  eq(
    recipeMoveNotes(RECIPES, "r3", "glaze", name)[2],
    "Chocolate Glaze will still be costed from “Chocolate Glaze”, which comes first by name.",
    "to"
  );
});

test("a recipe that is not the costing one leaves its old element alone", () => {
  eq(recipeMoveNotes(RECIPES, "r2", "bare", name).length, 2, "notes");
});

test("a recipe with no master version costs nothing where it lands", () => {
  eq(
    recipeMoveNotes(RECIPES, "r4", "bare", name)[1],
    "“A draft” has no master version, so Sprinkles will have no cost from it.",
    "to"
  );
});

/* Duplicate Recipe's note — what a new copy does to the element it joins. */

test("a copy joining an element with no recipe says nothing — that is the point of it", () => {
  eq(recipeJoinNote(RECIPES, "bare", "Sprinkles, red", "Sprinkles"), null);
});

test("a copy that sorts after the element's costing recipe says nothing", () => {
  eq(recipeJoinNote(RECIPES, "glaze", "Chocolate Glaze, dark", "Chocolate Glaze"), null);
});

test("a copy that sorts first takes over the costing, and says so", () => {
  eq(
    recipeJoinNote(RECIPES, "glaze", "Bittersweet Glaze", "Chocolate Glaze"),
    "Chocolate Glaze is costed from “Chocolate Glaze” today. It will be costed from “Bittersweet Glaze”, which comes first by name."
  );
});

test("a recipe with no master is not what an element is costed from, so it is not displaced", () => {
  eq(recipeJoinNote([RECIPES[3]], "cream", "0 first", "Vanilla Cream"), null);
});

test("an empty name says nothing yet", () => {
  eq(recipeJoinNote(RECIPES, "glaze", "  ", "Chocolate Glaze"), null);
});

/* New Version's number — Pavemint's real labels are 04 and 5. */

test("a new version is one past the highest, written with two digits", () => {
  const next = nextRecipeVersion([
    { version_label: "04", version_sort: 4 },
    { version_label: "5", version_sort: 5 },
  ]);
  eq(next.label, "06", "label");
  eq(next.sort, 6, "sort");
});

test("a lettered or sortless FileMaker label still counts", () => {
  eq(nextRecipeVersion([{ version_label: "27a", version_sort: 27.1 }]).label, "28", "27a");
  eq(nextRecipeVersion([{ version_label: "38", version_sort: null }]).label, "39", "no sort");
  eq(nextRecipeVersion([{ version_label: "9", version_sort: 12 }]).label, "13", "sort wins");
});

test("a recipe with no versions starts at 01", () => {
  eq(nextRecipeVersion([]).label, "01", "empty");
});

/* Adding a line BELOW another (2026-11-03). */

test("below the last line: ten past it", () => {
  eq(sortBelow([10, 20, 30], 2), { sort: 40, renumber: null });
});

test("into a gap: halfway, nothing else moves", () => {
  eq(sortBelow([10, 20, 30], 0), { sort: 15, renumber: null });
  eq(sortBelow([1, 2, 3, 4, 10, 90], 4), { sort: 50, renumber: null }, "FileMaker's 10 → 90");
});

test("no room between: renumber in tens, then five past", () => {
  eq(sortBelow([1, 2, 3], 0), { sort: 15, renumber: [10, 20, 30] });
});

test("a null anywhere renumbers, since a null would sort last", () => {
  eq(sortBelow([10, null, 30], 2), { sort: 35, renumber: [10, 20, 30] });
});

/* placeBelow — the Actions menu adds at the end, the row ⋯ below its row. */

test("an add to an empty list is the first row, at 10", () => {
  eq(placeBelow([], -1), { sort: 10, renumber: [] });
});

test("an add at the end goes ten past the last row and moves nothing", () => {
  const rows = [{ id: "a", sort: 10 }, { id: "b", sort: 20 }];
  eq(placeBelow(rows, rows.length - 1), { sort: 30, renumber: [] });
});

test("a renumber lists only the rows whose Sort changes", () => {
  // 10 and 11 leave no room between them: the list goes to tens first.
  const rows = [{ id: "a", sort: 10 }, { id: "b", sort: 11 }, { id: "c", sort: 30 }];
  eq(placeBelow(rows, 0), { sort: 15, renumber: [{ id: "b", sort: 20 }] });
});

/* batchSizeFor — Royal Icing's real master on 2026-12-03: four sizes, an
   Expected Yield of 0.75 qt at the base. */

const ROYAL = {
  scale_labels: ["0.75 QT", "1.5 QT", "3 QT", "6 QT"],
  scale_multipliers: [1, 2, 4, 8],
  lines: [
    { label: null, qty: 2, unit: "lb", scaleAuto: true },
    { label: "Expected Yield", qty: 0.75, unit: "qt", scaleAuto: true },
  ],
};

test("the smallest size that covers the need", () => {
  eq(batchSizeFor(ROYAL, { qty: 1, unit: "qt" }), "1.5 QT", "1 qt");
  eq(batchSizeFor(ROYAL, { qty: 0.5, unit: "qt" }), "0.75 QT", "half a quart");
  eq(batchSizeFor(ROYAL, { qty: 3, unit: "qt" }), "3 QT", "exactly a size");
});

test("a need in another unit of the same kind converts first", () => {
  // 4 cups is 1 qt.
  eq(batchSizeFor(ROYAL, { qty: 4, unit: "cup" }), "1.5 QT");
});

test("a need bigger than every size takes the largest", () => {
  eq(batchSizeFor(ROYAL, { qty: 10, unit: "qt" }), "6 QT");
});

test("no Expected Yield, no amount, or units that don't convert: no size", () => {
  eq(batchSizeFor({ ...ROYAL, lines: [ROYAL.lines[0]] }, { qty: 1, unit: "qt" }), null, "no yield");
  eq(batchSizeFor(ROYAL, { qty: null, unit: "qt" }), null, "no amount");
  eq(batchSizeFor(ROYAL, { qty: 8, unit: "oz" }), null, "weight against volume");
});

test("an unnamed base is no label to store", () => {
  eq(
    batchSizeFor({ scale_labels: null, scale_multipliers: null, lines: ROYAL.lines }, { qty: 0.5, unit: "qt" }),
    null
  );
});
