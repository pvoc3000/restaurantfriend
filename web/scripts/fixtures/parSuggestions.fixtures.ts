// lib/parSuggestions — a plan's pars against the last weeks of schedules.
//
// Each case is a way this could offer a confident wrong number: a short-made
// night read as low demand, a night nobody finished counting read as zero
// left, a holiday read as a slow Thursday, a suggestion stacking on itself.

import { test, eq, no } from "./harness";
import {
  evidenceLine,
  leftoverTargetOf,
  suggestPars,
  type ParEvidence,
  type SuggestionLine,
  type SuggestionSlot,
} from "../../src/lib/parSuggestions";
import type { CalendarEntry } from "../../src/lib/blackoutDates";

const SHOP = "df01";
// Four Mondays; the weekday is 1.
const MON = ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"];
const FRI = ["2026-12-04", "2026-12-11", "2026-12-18"];

const slot = (over: Partial<SuggestionSlot> = {}): SuggestionSlot => ({
  id: "s1",
  item_id: "samoa",
  weekday: 1,
  par: 18,
  ...over,
});

/** A counted line: `sold` follows from the counts, as the view computes it. */
function line(
  date: string,
  made: number | null,
  leftover: number | null,
  over: Partial<SuggestionLine> = {}
): SuggestionLine {
  const rescued = over.rescued ?? 0;
  return {
    schedule_date: date,
    item_id: "samoa",
    kitchen_location_id: SHOP,
    source: "plan",
    par_source: "plan",
    planned_par: 18,
    made,
    leftover,
    rescued,
    sold: made === null ? null : made - (leftover ?? 0) - (rescued ?? 0),
    sold_out_at: null,
    ...over,
  };
}

const CLOSES = ["21:00:00", "21:00:00", "21:00:00", "21:00:00", "22:00:00", "22:00:00", "21:00:00"];

function ask(
  lines: SuggestionLine[],
  slots: SuggestionSlot[] = [slot()],
  entries: CalendarEntry[] = [],
  weeks = 4,
  target: number | null = null,
  declined: string[] = []
) {
  const evidence: ParEvidence = { lines, entries, closeByWeekday: CLOSES, leftoverTarget: target };
  return suggestPars(slots, evidence, SHOP, { today: "2026-12-30", weeks }, new Set(declined));
}
const parOf = (r: ReturnType<typeof ask>, id = "s1") => r.bySlot.get(id)?.par ?? null;

const closure = (starts_on: string, over: Partial<CalendarEntry> = {}): CalendarEntry => ({
  id: "e",
  title: "Holiday",
  starts_on,
  ends_on: starts_on,
  location_ids: [],
  no_special_orders: false,
  no_standing_orders: false,
  no_production: false,
  shop_closed: true,
  note: null,
  ...over,
});

/* -- lowering ------------------------------------------------------------ */

test("par suggestions: leftovers every week lower the par by one step", () => {
  const r = ask(MON.map((d) => line(d, 18, 7)));
  eq(r.bySlot.get("s1")?.direction, "lower");
  eq(parOf(r), 12);
});

test("par suggestions: rescued donuts are unsold too", () => {
  eq(parOf(ask(MON.map((d) => line(d, 18, 3, { rescued: 4 })))), 12);
});

test("par suggestions: 3 of 4 days agreeing is enough to lower, 2 of 4 is not", () => {
  const good = MON.slice(0, 3).map((d) => line(d, 18, 7));
  eq(parOf(ask([...good, line(MON[3], 18, 1)])), 12);
  eq(parOf(ask([...good.slice(0, 2), line(MON[2], 18, 1), line(MON[3], 18, 1)])), null);
});

test("par suggestions: with 3 days, all 3 must agree to lower", () => {
  eq(parOf(ask([line(MON[0], 18, 7), line(MON[1], 18, 7), line(MON[2], 18, 1)])), null);
});

test("par suggestions: the size is what 3 in 4 days would still have covered", () => {
  const p = { planned_par: 30 };
  const r = ask(
    [line(MON[0], 30, 20, p), line(MON[1], 30, 13, p), line(MON[2], 30, 12, p), line(MON[3], 30, 6, p)],
    [slot({ par: 30 })]
  );
  eq(parOf(r), 18);
});

test("par suggestions: the change is a multiple of 6, not the par", () => {
  eq(parOf(ask(MON.map((d) => line(d, 20, 8, { planned_par: 20 })), [slot({ par: 20 })])), 14);
});

test("par suggestions: never below 6", () => {
  eq(parOf(ask(MON.map((d) => line(d, 6, 6, { planned_par: 6 })), [slot({ par: 6 })])), null);
  eq(parOf(ask(MON.map((d) => line(d, 18, 18)))), 6);
});

test("par suggestions: extra made and left over is not evidence against the par", () => {
  // 24 made against a par of 18, 6 left: 18 sold, so the par was right.
  eq(parOf(ask(MON.map((d) => line(d, 24, 6)))), null);
});

/* -- raising ------------------------------------------------------------- */

test("par suggestions: selling out 2 hours early on half the days raises one step", () => {
  const early = (d: string) => line(d, 18, 0, { sold_out_at: "19:00:00" });
  const r = ask([early(MON[0]), early(MON[1]), line(MON[2], 18, 1), line(MON[3], 18, 1)]);
  eq(r.bySlot.get("s1")?.direction, "raise");
  eq(parOf(r), 24);
  eq(parOf(ask([early(MON[0]), ...MON.slice(1).map((d) => line(d, 18, 1))])), null);
});

test("par suggestions: a minute inside 2 hours is not early", () => {
  eq(parOf(ask(MON.map((d) => line(d, 18, 0, { sold_out_at: "19:01:00" })))), null);
});

test("par suggestions: Friday closes at 10, so 8 PM is early there", () => {
  const lines = FRI.map((d) => line(d, 18, 0, { sold_out_at: "20:00:00" }));
  eq(parOf(ask(lines, [slot({ weekday: 5 })])), 24);
  eq(parOf(ask(MON.map((d) => line(d, 18, 0, { sold_out_at: "20:00:00" })))), null);
});

test("par suggestions: none left and no time recorded = the par was right", () => {
  eq(parOf(ask(MON.map((d) => line(d, 18, 0)))), null);
  // …and it argues AGAINST lowering: two of four say 12, two say 18.
  eq(parOf(ask([...MON.slice(0, 2).map((d) => line(d, 18, 7)), ...MON.slice(2).map((d) => line(d, 18, 0))])), null);
});

test("par suggestions: made short and sold out argues for nothing", () => {
  eq(parOf(ask(MON.map((d) => line(d, 10, 0, { sold_out_at: "12:00:00" })))), null);
});

test("par suggestions: selling 3 past the par is a step, 2 is not", () => {
  eq(parOf(ask(MON.map((d) => line(d, 24, 3)))), 24);
  eq(parOf(ask(MON.map((d) => line(d, 24, 4)))), null);
  eq(parOf(ask(MON.map((d) => line(d, 36, 4)))), 30);
});

/* -- which days count ---------------------------------------------------- */

test("par suggestions: two counted days are too few, and are reported", () => {
  const r = ask(MON.slice(0, 2).map((d) => line(d, 18, 7)));
  eq(parOf(r), null);
  eq(r.tooFew, 1);
  eq(ask(MON.slice(0, 3).map((d) => line(d, 18, 7))).tooFew, 0);
});

test("par suggestions: an unfinished, hand-added or special-order line does not count", () => {
  const two = MON.slice(0, 2).map((d) => line(d, 18, 7));
  for (const bad of [
    line(MON[2], null, 7),
    line(MON[2], 18, null),
    line(MON[2], 0, 0),
    line(MON[2], 6, 8), // more left than made: a miscount
    line(MON[2], 18, 7, { par_source: "manual" }),
    line(MON[2], 18, 7, { source: "special_order" }),
  ]) {
    eq(ask([...two, bad]).tooFew, 1);
  }
});

test("par suggestions: days made under another par go quiet, so an applied change cannot stack", () => {
  const lines = MON.map((d) => line(d, 18, 13));
  eq(parOf(ask(lines)), 6);
  const after = ask(lines, [slot({ par: 6 })]);
  eq(parOf(after), null);
  eq(after.tooFew, 1);
});

test("par suggestions: a closure or a no-production day is skipped, another shop's is not", () => {
  const lines = MON.slice(0, 3).map((d) => line(d, 18, 7));
  eq(ask(lines, [slot()], [closure(MON[2])]).tooFew, 1);
  eq(ask(lines, [slot()], [closure(MON[2], { shop_closed: false, no_production: true })]).tooFew, 1);
  eq(ask(lines, [slot()], [closure(MON[2], { shop_closed: false })]).tooFew, 0);
  eq(ask(lines, [slot()], [closure(MON[2], { location_ids: ["df02"] })]).tooFew, 0);
});

test("par suggestions: another weekday's lines say nothing about Monday", () => {
  eq(ask(FRI.map((d) => line(d, 18, 7))).tooFew, 1);
});

test("par suggestions: a blank par and a par of none are left alone, and not counted as too few", () => {
  const r = ask(MON.map((d) => line(d, 18, 7)), [slot({ par: null }), slot({ id: "s2", par: 0 })]);
  no(r.bySlot.size);
  eq(r.tooFew, 0);
});

test("par suggestions: on two trays the total is judged and the larger tray changes", () => {
  const lines = MON.map((d) => line(d, 30, 7, { planned_par: 30 }));
  const r = ask(lines, [slot({ par: 12 }), slot({ id: "s2", par: 18 })]);
  eq(parOf(r), null);
  eq(parOf(r, "s2"), 12);
});

/* -- the window ---------------------------------------------------------- */

test("par suggestions: two weeks needs both days counted, and both agreeing", () => {
  const two = (a: SuggestionLine, b: SuggestionLine) => ask([a, b], [slot()], [], 2);
  eq(parOf(two(line(MON[2], 18, 7), line(MON[3], 18, 7))), 12);
  eq(parOf(two(line(MON[2], 18, 1), line(MON[3], 18, 7))), null);
  const early = (d: string) => line(d, 18, 0, { sold_out_at: "15:00:00" });
  eq(parOf(two(early(MON[2]), early(MON[3]))), 24);
  // Half of two is one, and one day is never enough.
  eq(parOf(two(early(MON[2]), line(MON[3], 18, 1))), null);
  eq(ask([early(MON[3])], [slot()], [], 2).tooFew, 1);
});

test("par suggestions: the window decides which days are read", () => {
  // Six Mondays: the last two had 7 left, the four before them 1.
  const six = ["2026-11-23", "2026-11-30", ...MON];
  const lines = six.map((d, i) => line(d, 18, i < 4 ? 1 : 7));
  eq(parOf(ask(lines, [slot()], [], 2)), 12);
  eq(parOf(ask(lines, [slot()], [], 4)), null);
  eq(ask(lines, [slot()], [], 6).bySlot.size, 0);
  const old = six.slice(0, 3).map((d) => line(d, 18, 7));
  eq(ask(old, [slot()], [], 4).tooFew, 1);
  eq(parOf(ask(old, [slot()], [], 6)), 12);
});

test("par suggestions: three weeks and up need 3 counted days", () => {
  const two = MON.slice(2).map((d) => line(d, 18, 7));
  eq(ask(two, [slot()], [], 3).tooFew, 1);
  eq(parOf(ask([line(MON[1], 18, 7), ...two], [slot()], [], 3)), 12);
  eq(ask(two, [slot()], [], 12).tooFew, 1);
});

test("par suggestions: the window's first day is in, and today is not", () => {
  // Wednesdays: today is Wed 12/30, and two weeks back is Wed 12/16.
  const wed = ["2026-12-16", "2026-12-23", "2026-12-30"].map((d) => line(d, 18, 7));
  const r = ask(wed, [slot({ weekday: 3 })], [], 2);
  eq(r.bySlot.get("s1")?.days.map((d) => d.date), ["2026-12-16", "2026-12-23"]);
});

/* -- the night's total ---------------------------------------------------- */

// Donuts on one Monday tray list, each made to its par of 18 every week.
// `left` is per Monday; a string is the time it sold out.
function night(
  donuts: Record<string, (number | string)[]>,
  target: number,
  declined: string[] = [],
  par = 18
) {
  const ids = Object.keys(donuts);
  return ask(
    ids.flatMap((id) =>
      donuts[id].map((v, i) =>
        line(MON[i], par, typeof v === "string" ? 0 : v, {
          item_id: id,
          planned_par: par,
          sold_out_at: typeof v === "string" ? v : null,
        })
      )
    ),
    ids.map((id) => slot({ id, item_id: id, par })),
    [],
    4,
    target,
    declined
  );
}
const EARLY = ["15:00:00", "15:00:00", "15:00:00", "15:00:00"];
const moves = (r: ReturnType<typeof ask>) =>
  [...r.bySlot].map(([id, s]) => `${id} ${s.par}`).sort();

test("par suggestions: a night at its target keeps donuts that have some to spare", () => {
  const r = night({ a: [7, 7, 7, 7], b: [7, 7, 7, 7] }, 14);
  eq(moves(r), []);
  eq(r.nights.get(1), { now: 14, after: 14 });
});

test("par suggestions: an early sell-out is raised even on a night already at its target", () => {
  const r = night({ a: EARLY, b: [3, 3, 3, 3], c: [4, 4, 4, 4] }, 7);
  eq(r.bySlot.get("a")?.par, 24);
  eq(r.bySlot.get("a")?.forNight, false);
});

test("par suggestions: a raise that puts the night over is paid for by a cut elsewhere", () => {
  // a runs out early half the time and leaves none late the other half, so its
  // raise adds 3 a night; c has the most to spare.
  const a = ["15:00:00", "15:00:00", 0, 0];
  const r = night({ a, b: [3, 3, 3, 3], c: [9, 9, 9, 9] }, 9);
  eq(moves(r), ["a 24", "c 12"]);
  eq(r.nights.get(1), { now: 12, after: 9 });
});

test("par suggestions: cuts stop at the target, the surest and largest first", () => {
  const r = night({ a: [7, 7, 7, 7], b: [9, 9, 9, 9], c: [7, 7, 7, 0] }, 16);
  eq(moves(r), ["b 12"]);
  eq(r.nights.get(1)?.after, 15);
});

test("par suggestions: half the days is enough to lower only on a night well over", () => {
  const half = [12, 12, 0, 0];
  // 12 left against 5: over, but inside the band.
  eq(moves(night({ a: half, b: [6, 6, 6, 0].map((n) => n + 1) }, 5)), ["b 12"]);
  // 24 against 5: well over, so the weaker ones go too, 3 a night each, until
  // it is 15 and only "about" over.
  const r = night({ a: half, b: half, c: half, d: half }, 5);
  eq(r.bySlot.size, 3);
  eq(r.bySlot.get("a")?.forNight, true);
});

test("par suggestions: a cut made only for the night is one step, however far over", () => {
  // Promise Ring, DF01 Mondays: 16 and 17 left, then 1 and none.
  const r = night({ a: [16, 1, 17, 0], b: [16, 1, 17, 0] }, 0, [], 30);
  eq(moves(r), ["a 24", "b 24"]);
  // 13 spare every week is two clear steps, and then no weaker one.
  eq(moves(night({ a: [13, 13, 13, 13] }, 0, [], 30)), ["a 18"]);
});

test("par suggestions: a short night raises the donuts nearest to running out", () => {
  const r = night({ a: [0, 0, 0, 0], b: [1, 1, 1, 1], c: [4, 4, 4, 4] }, 24);
  eq(moves(r), ["a 24", "b 24"]);
  eq(r.bySlot.get("a")?.forNight, true);
  // 5 of 15 is short by exactly the band, which is still "about".
  eq(moves(night({ a: [0, 0, 0, 0], b: [1, 1, 1, 1], c: [4, 4, 4, 4] }, 15)), []);
});

test("par suggestions: saying no to one cut brings the next forward", () => {
  const d = { a: [7, 7, 7, 7], b: [9, 9, 9, 9] };
  eq(moves(night(d, 10)), ["b 12"]);
  eq(moves(night(d, 10, ["b"])), ["a 12"]);
});

test("par suggestions: once taken, a night's changes are not asked for again", () => {
  // Baked to 18 with 9 left; the plan now says 12, so 3 will be left, not 9.
  const lines = ["a", "b"].flatMap((id) => MON.map((d) => line(d, 18, 9, { item_id: id })));
  const slots = ["a", "b"].map((id) => slot({ id, item_id: id, par: 12 }));
  const r = ask(lines, slots, [], 4, 6);
  eq(r.nights.get(1), { now: 6, after: 6 });
  eq(r.bySlot.size, 0);
});

test("par suggestions: a night made short and emptied does not predict leftovers", () => {
  const short = MON.map((d) => line(d, 6, 0));
  eq(ask(short, [slot()], [], 4, 100).nights.size, 0);
});

test("par suggestions: too little known about a night and each donut is judged alone", () => {
  const lines = MON.map((d) => line(d, 18, 7));
  const slots = [slot(), slot({ id: "x", item_id: "x" }), slot({ id: "y", item_id: "y" })];
  const r = ask(lines, slots, [], 4, 100);
  eq(moves(r), ["s1 12"]);
  eq(r.nights.size, 0);
});

test("par suggestions: a shop's target is its setting, and 100 when it has none", () => {
  eq(leftoverTargetOf({ leftover_target: 60 }), 60);
  eq(leftoverTargetOf({ leftover_target: 0 }), 0);
  for (const unset of [null, undefined, {}, { leftover_target: "60" }, { leftover_target: -5 }]) {
    eq(leftoverTargetOf(unset), 100);
  }
});

/* -- the hover ----------------------------------------------------------- */

test("par suggestions: the evidence reads as a sentence per day", () => {
  const day = { date: "2026-12-14", made: 18, leftover: 0, rescued: 0, sold: 18, soldOutAt: "15:00:00" };
  eq(evidenceLine(day), "Mon 12/14: made 18, sold out 3 PM");
  eq(evidenceLine({ ...day, soldOutAt: null }), "Mon 12/14: made 18, none left");
  eq(evidenceLine({ ...day, leftover: 5, rescued: 2 }), "Mon 12/14: made 18, left 5, rescued 2");
});
