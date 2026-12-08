// lib/filterMenus — the brain behind `ui/FilterMenus`, the row of popup menus
// that combine (Mark, 2026-08-09).
//
// The case to trust is the CONDITIONED COUNT, and specifically that a
// dimension is left out of its OWN arithmetic. Count a menu against its own
// current value and every option in it reads 0 except the one already chosen,
// which on screen looks exactly like the data having vanished — and it would
// look plausible, because the one you picked still reads correctly. Several
// cases below fail if that exclusion is removed.
//
// The rest pin the two rules the component leans on: the menus are an AND, and
// `FILTER_ALL` never reaches a dimension's own `matches`.

import {
  FILTER_ALL,
  activeFilterCount,
  appliedFilterValues,
  applyListFilters,
  FILTERS_OFF_PARAM,
  filtersAreOff,
  filtersIdle,
  filtersOffInParams,
  withFiltersOff,
  clearedFilters,
  dimensionDefault,
  filterCounts,
  filterHref,
  filterQuery,
  matchesDimension,
  parseFilterSearch,
  parseFilterValues,
  parseListSort,
  urlFilterParams,
  type FilterDimension,
} from "../../src/lib/filterMenus";
import { eq, test } from "./harness";

type Row = { name: string; kind: string; schedule: string | null; active: boolean };

const rows: Row[] = [
  { name: "Almonds", kind: "purchased", schedule: "WEEKLY", active: true },
  { name: "Bear Claw", kind: "made", schedule: "WEEKLY", active: true },
  { name: "Cocoa", kind: "purchased", schedule: "AB", active: true },
  { name: "Dish Soap", kind: "purchased", schedule: null, active: false },
  { name: "Egg Wash", kind: "made", schedule: null, active: true },
  { name: "Fryer Oil", kind: "manual", schedule: "DONUT", active: false },
];

const KIND: FilterDimension<Row> = {
  key: "kind",
  label: "Kind",
  options: [
    { value: "made", label: "Made" },
    { value: "purchased", label: "Purchased" },
    { value: "manual", label: "Manual" },
  ],
  matches: (r, v) => r.kind === v,
};

const SCHEDULE: FilterDimension<Row> = {
  key: "schedule",
  label: "Schedule",
  options: [
    { value: "DONUT", label: "Donut" },
    { value: "AB", label: "AB" },
    { value: "WEEKLY", label: "Weekly" },
    { value: "none", label: "None" },
  ],
  matches: (r, v) => (v === "none" ? r.schedule === null : r.schedule === v),
};

const STATUS: FilterDimension<Row> = {
  key: "active",
  label: "Status",
  options: [
    { value: "active", label: "Active" },
    { value: "inactive", label: "Inactive" },
  ],
  matches: (r, v) => (v === "active" ? r.active : !r.active),
};

const DIMS = [STATUS, KIND, SCHEDULE];
const names = (list: Row[]) => list.map((r) => r.name);

// --- applyListFilters -------------------------------------------------------

test("no values at all → every row, nothing filtered", () => {
  eq(applyListFilters(rows, DIMS, {}).length, 6);
});

test("FILTER_ALL is the same as saying nothing", () => {
  eq(applyListFilters(rows, DIMS, { kind: FILTER_ALL, schedule: FILTER_ALL }).length, 6);
});

test("one menu narrows on its own dimension", () => {
  eq(names(applyListFilters(rows, DIMS, { kind: "made" })), ["Bear Claw", "Egg Wash"]);
});

test("TWO MENUS ARE AN AND, not an or — the whole point of the control", () => {
  eq(names(applyListFilters(rows, DIMS, { kind: "made", schedule: "WEEKLY" })), ["Bear Claw"]);
});

test("three menus combine, and an impossible combination is empty rather than wrong", () => {
  eq(applyListFilters(rows, DIMS, { active: "inactive", kind: "made", schedule: "AB" }), []);
});

test("null is reachable only through its own option, never through a value", () => {
  eq(names(applyListFilters(rows, DIMS, { schedule: "none" })), ["Dish Soap", "Egg Wash"]);
});

test("a value for a dimension that isn't declared is ignored, not obeyed", () => {
  // A stale key — from a URL, or a menu since removed — must not empty the list.
  eq(applyListFilters(rows, DIMS, { colour: "green" }).length, 6);
});

test("matchesDimension lets FILTER_ALL through without calling matches", () => {
  let called = false;
  const spy: FilterDimension<Row> = {
    ...KIND,
    matches: () => {
      called = true;
      return false;
    },
  };
  eq(matchesDimension(spy, rows[0], {}), true, "unset passes");
  eq(called, false, "and the predicate was never asked");
});

// --- filterCounts -----------------------------------------------------------

test("with nothing set, every option counts over the whole population", () => {
  const counts = filterCounts(rows, DIMS, {});
  eq(counts.kind.made, 2);
  eq(counts.kind.purchased, 3);
  eq(counts.kind.manual, 1);
  eq(counts.kind[FILTER_ALL], 6, "the All option carries the total");
});

test("A DIMENSION IS NOT COUNTED AGAINST ITSELF — its other options stay live", () => {
  // Kind is set to `made`. Its own menu must still say what the OTHER kinds
  // would give, or every option but the chosen one reads 0 and the menu looks
  // like it has lost its data.
  const counts = filterCounts(rows, DIMS, { kind: "made" });
  eq(counts.kind.purchased, 3, "purchased is still offered honestly");
  eq(counts.kind.manual, 1);
  eq(counts.kind[FILTER_ALL], 6);
});

test("but the OTHER menus do narrow to what the set one leaves", () => {
  const counts = filterCounts(rows, DIMS, { kind: "made" });
  eq(counts.schedule.WEEKLY, 1, "only Bear Claw is made AND weekly");
  eq(counts.schedule.none, 1, "only Egg Wash is made with no schedule");
  eq(counts.schedule.AB, 0, "nothing is made AND on AB");
  eq(counts.schedule[FILTER_ALL], 2, "All = the two made ones");
});

test("two set menus condition a third", () => {
  const counts = filterCounts(rows, DIMS, { active: "active", kind: "purchased" });
  eq(counts.schedule.WEEKLY, 1, "Almonds");
  eq(counts.schedule.AB, 1, "Cocoa");
  eq(counts.schedule.none, 0, "Dish Soap is purchased with no schedule but INACTIVE");
});

test("a zero-count option is reported as 0, never dropped", () => {
  // The vocabulary has to stay put as you filter, or the menu's contents jump
  // around and the option you were reaching for moves.
  const counts = filterCounts(rows, DIMS, { schedule: "DONUT" });
  eq(Object.keys(counts.kind).length, 4, "All plus the three kinds");
  eq(counts.kind.made, 0);
});

test("an empty row set counts zeros rather than throwing", () => {
  const counts = filterCounts([], DIMS, { kind: "made" });
  eq(counts.kind[FILTER_ALL], 0);
  eq(counts.schedule.WEEKLY, 0);
});

// --- the bar's own state ----------------------------------------------------

test("activeFilterCount counts only the menus actually saying something", () => {
  eq(activeFilterCount(DIMS, {}), 0);
  eq(activeFilterCount(DIMS, { kind: FILTER_ALL }), 0, "All is not a filter");
  eq(activeFilterCount(DIMS, { kind: "made" }), 1);
  eq(activeFilterCount(DIMS, { kind: "made", schedule: "AB", active: "active" }), 3);
});

test("clearedFilters puts every declared dimension back to All", () => {
  const cleared = clearedFilters(DIMS);
  eq(activeFilterCount(DIMS, cleared), 0);
  eq(applyListFilters(rows, DIMS, cleared).length, 6);
});

// --- the URL ----------------------------------------------------------------

test("an unfiltered view writes NO query, so the list keeps one address", () => {
  eq(filterQuery(DIMS, {}), "");
  eq(filterQuery(DIMS, { kind: FILTER_ALL }), "", "All is not worth a parameter");
  eq(filterHref("/elements", DIMS, {}), "/elements");
});

test("a set menu writes its key, and the search rides as q", () => {
  eq(filterQuery(DIMS, { kind: "made" }), "kind=made");
  eq(
    filterHref("/elements", DIMS, { kind: "made", schedule: "WEEKLY" }, "glaze"),
    "/elements?q=glaze&kind=made&schedule=WEEKLY"
  );
});

test("a blank or whitespace search writes nothing", () => {
  eq(filterQuery(DIMS, {}, "   "), "");
  eq(filterQuery(DIMS, {}, "glaze"), "q=glaze");
  eq(filterQuery(DIMS, {}, "  glaze  "), "q=glaze", "and it is trimmed");
});

test("a value for an UNDECLARED dimension never reaches the URL", () => {
  eq(filterQuery(DIMS, { colour: "green", kind: "made" }), "kind=made");
});

test("round trip: what is written is what is read back", () => {
  const values = { active: "active", kind: "purchased", schedule: "none" };
  const query = filterQuery(DIMS, values, "cocoa");
  const params = Object.fromEntries(new URLSearchParams(query));
  eq(parseFilterValues(DIMS, params), values);
  eq(parseFilterSearch(params), "cocoa");
});

test("A VALUE NO OPTION OFFERS IS DROPPED, not obeyed", () => {
  // ?kind=cheese would otherwise filter to nothing while the menu — which shows
  // a stored value even when it is off its own list — sat there reading
  // "cheese". Not filtering is the better answer to a mistyped link.
  eq(parseFilterValues(DIMS, { kind: "cheese" }), {});
  eq(parseFilterValues(DIMS, { kind: "cheese", schedule: "AB" }), { schedule: "AB" });
});

test("a parameter for a dimension that doesn't exist is ignored", () => {
  eq(parseFilterValues(DIMS, { colour: "green" }), {});
});

test("repeated parameters take the first, never the array", () => {
  // Next hands `?kind=made&kind=manual` over as an array; a raw array reaching
  // `matches` would compare an object to a string and quietly match nothing.
  eq(parseFilterValues(DIMS, { kind: ["made", "manual"] }), { kind: "made" });
  eq(parseFilterSearch({ q: ["a", "b"] }), "a");
});

test("an empty query parses to no filters at all", () => {
  eq(parseFilterValues(DIMS, {}), {});
  eq(parseFilterSearch({}), "");
  eq(activeFilterCount(DIMS, parseFilterValues(DIMS, {})), 0);
});

/* -------------------------------------------------------------------------
 * urlFilterParams — the cure for a back button that loses the filters.
 *
 * `history.replaceState` moves the address bar but does NOT rewrite the RSC
 * payload cached against that history entry, so a restore hands a list the
 * props of the query it FIRST arrived with. The list therefore reads the live
 * URL — but only when the browser is already showing this list's own path,
 * because a Link navigation applies its `pushState` AFTER the incoming tree
 * renders, so mid-breadcrumb `window.location` is still the detail screen's.
 * Every case below fails if that guard is dropped.
 * ------------------------------------------------------------------------- */

/** Stand in for the browser for one call; restores whatever was there. */
function atUrl<T>(href: string | null, run: () => T): T {
  const g = globalThis as { window?: unknown };
  const had = "window" in g;
  const before = g.window;
  if (href === null) delete g.window;
  else g.window = { location: new URL(href, "http://localhost") };
  try {
    return run();
  } finally {
    if (had) g.window = before;
    else delete g.window;
  }
}

test("on the server there is no URL to read, so the props stand", () => {
  eq(atUrl(null, () => urlFilterParams("/elements")), null);
});

test("THE LIVE QUERY WINS on the list's own path — the restore case", () => {
  // Arrive bare, pick a filter (replaceState), open an element, press Back:
  // the address bar reads ?kind=made while the cached payload says nothing.
  eq(
    atUrl("/elements?kind=made&q=cocoa", () => urlFilterParams("/elements")),
    { kind: "made", q: "cocoa" }
  );
  eq(atUrl("/elements", () => urlFilterParams("/elements")), {});
});

test("A DIFFERENT PATH IS REFUSED — the breadcrumb case", () => {
  // Next pushes the new URL in an effect AFTER this renders, so on the first
  // render of the list `location` is still the DETAIL screen. Reading it there
  // would parse ?from=…&fromLabel=… , find no filter keys, and clear the very
  // filters the breadcrumb exists to restore.
  const detail = "/elements/abc?from=%2Felements%3Fkind%3Dmade&fromLabel=Elements";
  eq(atUrl(detail, () => urlFilterParams("/elements")), null);
  // A prefix is not a match either — /elements must not answer for /elements/abc.
  eq(atUrl("/elements/abc", () => urlFilterParams("/elements")), null);
  eq(atUrl("/production-items?type=Raised", () => urlFilterParams("/elements")), null);
});

test("what it returns parses like any other searchParams", () => {
  const live = atUrl("/elements?kind=made&q=cocoa&colour=green", () =>
    urlFilterParams("/elements")
  );
  eq(parseFilterValues(DIMS, live ?? {}), { kind: "made" });
  eq(parseFilterSearch(live ?? {}), "cocoa");
});

test("a repeated parameter becomes an ARRAY, as Next's own searchParams do", () => {
  // It kept only the FIRST until 2026-09-08, which this fixture used to pin —
  // and that was a divergence from Next rather than a match for it. The vendor
  // filter is repeated (`?vendor=A&vendor=B`, so a name may hold any
  // character), and collapsing it would have brought a Back press home
  // narrowed to one vendor.
  eq(
    atUrl("/elements?kind=made&kind=purchased", () => urlFilterParams("/elements")),
    { kind: ["made", "purchased"] }
  );
  // Every OTHER reader collapses through its own `one()`, which is why the
  // change reached none of them.
  const live = atUrl("/elements?kind=made&kind=purchased", () =>
    urlFilterParams("/elements")
  );
  eq(parseFilterValues(DIMS, live ?? {}), { kind: "made" });
});

/* -------------------------------------------------------------------------
 * THE SORT, in the URL beside the filters — because the sort IS part of the
 * view, and a list that left it to `DataTable`'s local state forgot it on every
 * return trip (Mark, 2026-08-14).
 * ------------------------------------------------------------------------- */

const SORTABLE = ["name", "type", "cost"];

test("a sort round-trips through the query", () => {
  const query = filterQuery(DIMS, { kind: "made" }, "cocoa", { key: "cost", dir: "desc" });
  const params = Object.fromEntries(new URLSearchParams(query));
  eq(parseListSort(params, SORTABLE), { key: "cost", dir: "desc" });
  eq(parseFilterValues(DIMS, params), { kind: "made" });
  eq(parseFilterSearch(params), "cocoa");
});

test("NO SORT WRITES NO PARAMETER, so the plain list keeps one address", () => {
  eq(filterQuery(DIMS, {}, "", null), "");
  eq(filterHref("/elements", DIMS, {}, "", null), "/elements");
  eq(filterHref("/elements", DIMS, {}, "", { key: "name", dir: "asc" }),
     "/elements?sort=name&dir=asc");
});

test("A COLUMN THAT CANNOT BE SORTED IS DROPPED, not obeyed", () => {
  // ?sort=cheese would otherwise leave the header arrow pointing at a column
  // that isn't there — `parseFilterValues`' rule, for the same reason.
  eq(parseListSort({ sort: "cheese", dir: "desc" }, SORTABLE), null);
  eq(parseListSort({}, SORTABLE), null);
  eq(parseListSort({ dir: "desc" }, SORTABLE), null, "a direction alone says nothing");
});

test("a missing or junk direction reads as ascending", () => {
  eq(parseListSort({ sort: "name" }, SORTABLE), { key: "name", dir: "asc" });
  eq(parseListSort({ sort: "name", dir: "sideways" }, SORTABLE), { key: "name", dir: "asc" });
});

test("the sort survives a back/forward restore, which is the whole point", () => {
  const live = atUrl("/elements?kind=made&sort=cost&dir=desc", () =>
    urlFilterParams("/elements")
  );
  eq(parseListSort(live ?? {}, SORTABLE), { key: "cost", dir: "desc" });
  eq(parseFilterValues(DIMS, live ?? {}), { kind: "made" });
});

/* -------------------------------------------------------------------------
 * A DIMENSION THAT RESTS SOMEWHERE OTHER THAN "ALL".
 *
 * Recipes and plans open on ACTIVE, as the catalog lists always have, so ACTIVE
 * is what the plain `/recipes` must show AND the value that writes no
 * parameter. Every case here is one a menu (resting at "All") already passes
 * unchanged — the point is that adding a resting value did not move it.
 * ------------------------------------------------------------------------- */

type Recipe = { name: string; active: boolean; master: string | null };

const TIER: FilterDimension<Recipe> = {
  key: "tier",
  label: "Which recipes",
  defaultValue: "active",
  options: [
    { value: "active", label: "Active" },
    { value: "all", label: "All" },
    { value: "no-master", label: "No master" },
  ],
  matches: (r, v) => (v === "active" ? r.active : v === "no-master" ? !r.master : true),
};

const TIERS = [TIER];

const recipes: Recipe[] = [
  { name: "Apple Fritter", active: true, master: "01" },
  { name: "Old Glaze", active: false, master: "03" },
  { name: "Orphan", active: true, master: null },
];

test("an empty query RESTS at the default rather than showing everything", () => {
  const values = parseFilterValues(TIERS, {});
  eq(values, { tier: "active" });
  eq(applyListFilters(recipes, TIERS, values).map((r) => r.name), ["Apple Fritter", "Orphan"]);
});

test("THE RESTING VALUE WRITES NO PARAMETER — one address for the plain list", () => {
  eq(filterQuery(TIERS, { tier: "active" }), "");
  eq(filterHref("/recipes", TIERS, { tier: "active" }), "/recipes");
  eq(filterHref("/recipes", TIERS, { tier: "all" }), "/recipes?tier=all");
});

test('"All" needs a real token, because an empty value cannot be written', () => {
  // FILTER_ALL and "absent" would be the same URL, and absent means the
  // default — so a dimension with a default must spell its no-filter option.
  eq(filterQuery(TIERS, { tier: FILTER_ALL }), "tier=");
  eq(parseFilterValues(TIERS, { tier: "" }), { tier: "active" });
  eq(parseFilterValues(TIERS, { tier: "all" }), { tier: "all" });
});

test("a list does not open reading 'Clear 1 filter'", () => {
  eq(activeFilterCount(TIERS, parseFilterValues(TIERS, {})), 0);
  eq(activeFilterCount(TIERS, { tier: "all" }), 1);
});

test("CLEAR MEANS BACK TO REST, and leaves nothing counted", () => {
  const cleared = clearedFilters(TIERS);
  eq(cleared, { tier: "active" });
  eq(activeFilterCount(TIERS, cleared), 0);
  eq(filterQuery(TIERS, cleared), "");
});

test("a menu still rests at All, so none of the above moved it", () => {
  eq(dimensionDefault(KIND), FILTER_ALL);
  eq(parseFilterValues(DIMS, {}), {});
  eq(clearedFilters(DIMS), { active: "", kind: "", schedule: "" });
  eq(activeFilterCount(DIMS, {}), 0);
});

// --- ui/FilterToggle: the filters switched off (2026-12-08) -----------------

test("FILTERS OFF: every dimension reads All, so every row shows", () => {
  const picked = withFiltersOff({ kind: "made", schedule: "WEEKLY" }, true);
  eq(names(applyListFilters(rows, DIMS, appliedFilterValues(DIMS, picked))), names(rows));
});

test("off leaves the PICKED values alone, so switching back restores the view", () => {
  const picked = { kind: "made", schedule: "WEEKLY" };
  const off = withFiltersOff(picked, true);
  eq(off.kind, "made");
  eq(withFiltersOff(off, false), picked);
  eq(names(applyListFilters(rows, DIMS, appliedFilterValues(DIMS, withFiltersOff(off, false)))), ["Bear Claw"]);
});

test("on, the values apply exactly as picked", () => {
  const picked = { kind: "made" };
  eq(appliedFilterValues(DIMS, picked), picked);
});

test("an alwaysApplies dimension keeps filtering with the filters off", () => {
  const HELD: FilterDimension<Row> = { ...KIND, key: "held", alwaysApplies: true };
  const dims = [HELD, SCHEDULE];
  const off = withFiltersOff({ held: "made", schedule: "WEEKLY" }, true);
  eq(names(applyListFilters(rows, dims, appliedFilterValues(dims, off))), ["Bear Claw", "Egg Wash"]);
});

test("IDLE: nothing to switch off while every governed menu is at All", () => {
  eq(filtersIdle(DIMS, {}), true);
  eq(filtersIdle(DIMS, { kind: "made" }), false);
  // A dimension RESTING on a real value is filtering, so it is not idle.
  eq(filtersIdle(TIERS, parseFilterValues(TIERS, {})), false);
  eq(filtersIdle([{ ...KIND, alwaysApplies: true }], { kind: "made" }), true);
});

test("a resting dimension's own All token reads as idle when it declares allValue", () => {
  const withAll = [{ ...TIER, allValue: "all" }];
  eq(filtersIdle(withAll, { tier: "all" }), true);
  eq(filtersIdle(withAll, { tier: "active" }), false);
  eq(filtersIdle(withAll, {}), false);
  // Without allValue the token is just a value: not idle.
  eq(filtersIdle(TIERS, { tier: "all" }), false);
});

test("off rides the URL as filters=off and reads back", () => {
  const off = withFiltersOff({ kind: "made" }, true);
  eq(filterQuery(DIMS, off), "kind=made&filters=off");
  eq(filtersAreOff(parseFilterValues(DIMS, { kind: "made", [FILTERS_OFF_PARAM]: "off" })), true);
  eq(filtersAreOff(parseFilterValues(DIMS, { kind: "made" })), false);
  eq(filtersOffInParams({ filters: "off" }), true);
  eq(filtersOffInParams({ filters: "on" }), false);
});

test("Clear switches the filters back on, because it drops the off flag", () => {
  eq(filtersAreOff(clearedFilters(DIMS)), false);
});
