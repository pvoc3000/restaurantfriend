/**
 * PAR SUGGESTIONS — what the last weeks of premade schedules say a plan's pars
 * should have been (Mark, 2026-12-30).
 *
 * Par Check Mode compares a plan with the shop's DEFAULTS; this compares it
 * with what HAPPENED. Leftovers and early sell-outs count equally: a par comes
 * down when the donuts would still have covered the day, and goes up when they
 * ran out with hours of trading left.
 *
 * Pure: `parSuggestionQueries` fetches, the plan matrix draws. The rule is
 * written out in `docs/history/04f-production.md`, 2026-12-30.
 *
 * `sold` is READ from `v_production_schedule_lines` and never recomputed here
 * — made − leftover − rescued is defined once, in SQL (203).
 */

// RELATIVE imports: compiled into the Node fixture run.
import { blackoutFor, type CalendarEntry } from "./blackoutDates";
import { clockTime } from "./calendar";
import { isoWeekday } from "./payPeriods";
import { historyDate } from "./productionHistory";
import { daysBefore } from "./today";

/** How far back to look, not counting today — the choices, and the default. */
export const SUGGESTION_WINDOWS = [2, 4, 6] as const;
export type SuggestionWeeks = (typeof SUGGESTION_WINDOWS)[number];
export const DEFAULT_SUGGESTION_WEEKS: SuggestionWeeks = 4;
/** What the screen fetches, once: every shorter window is a slice of it. */
export const LONGEST_SUGGESTION_WEEKS = Math.max(...SUGGESTION_WINDOWS);
/**
 * Fewer counted days than this and there is no suggestion. TWO WEEKS HOLD ONLY
 * TWO of each weekday, so there both must count; three would switch it off.
 */
export function minDaysFor(weeks: SuggestionWeeks): number {
  return weeks === 2 ? 2 : 3;
}
/** …and never one day alone, which half of two would otherwise be. */
export const MIN_AGREEING = 2;
/**
 * Every change is a multiple of this. The CHANGE, not the resulting par: 20
 * becomes 14 or 26, never 18 (Mark: "always change by factors of 6"). Not the
 * item's `tally_box_size`, which is what the steppers move by.
 */
export const PAR_STEP = 6;
/** A par is never suggested below this; dropping a donut is a person's call. */
export const PAR_FLOOR = 6;
/** The share of days that must agree. Lowering is the stricter of the two. */
export const LOWER_SHARE = 0.75;
export const RAISE_SHARE = 0.5;
/** Sold out at least this long before closing = there was more demand. */
export const EARLY_MINUTES = 120;

/** One schedule line, as `v_production_schedule_lines` hands it over. */
export type SuggestionLine = {
  schedule_date: string;
  item_id: string;
  kitchen_location_id: string;
  source: string;
  par_source: string;
  planned_par: number | null;
  made: number | null;
  leftover: number | null;
  rescued: number | null;
  sold: number | null;
  /** `HH:MM:SS`, or null when nobody recorded one. */
  sold_out_at: string | null;
};

export type SuggestionSlot = {
  id: string;
  item_id: string;
  weekday: number;
  par: number | null;
};

export type ParEvidence = {
  lines: readonly SuggestionLine[];
  entries: readonly CalendarEntry[];
  /** The shop's closing times, slot 0 = Monday. A null slot = not known. */
  closeByWeekday: readonly (string | null)[];
};

/** One counted day, shops' schedules for it summed. */
export type EvidenceDay = {
  date: string;
  made: number;
  leftover: number;
  rescued: number;
  sold: number;
  soldOutAt: string | null;
};

export type ParSuggestion = {
  par: number;
  direction: "raise" | "lower";
  /** The days it rests on, oldest first — what the hover shows. */
  days: EvidenceDay[];
};

export type ParSuggestions = {
  /** Keyed by slot id. A slot with nothing to change is absent. */
  bySlot: Map<string, ParSuggestion>;
  /** Slots with a par but fewer than `minDaysFor` counted days. */
  tooFew: number;
};

/**
 * The days that count for one donut on one weekday, made against `par`.
 *
 * A DAY IS LEFT OUT, never read as zero, when anything about it is unknown or
 * was not this par being tested: a line nobody finished counting, one added by
 * hand, nothing made, a different par on the plan that day, or a day the
 * calendar closes. Special orders are their own schedules (`source`), so they
 * never reach the sum.
 */
function countedDays(
  lines: readonly SuggestionLine[],
  par: number,
  locationId: string,
  entries: readonly CalendarEntry[]
): EvidenceDay[] {
  const byDate = new Map<string, SuggestionLine[]>();
  for (const l of lines) {
    byDate.set(l.schedule_date, [...(byDate.get(l.schedule_date) ?? []), l]);
  }

  const out: EvidenceDay[] = [];
  for (const [date, run] of byDate) {
    if (
      run.some(
        (l) =>
          l.par_source === "manual" ||
          l.planned_par === null ||
          l.made === null ||
          l.leftover === null ||
          l.sold === null
      )
    ) {
      continue;
    }
    const sum = (pick: (l: SuggestionLine) => number | null) =>
      run.reduce((n, l) => n + (pick(l) ?? 0), 0);
    if (sum((l) => l.planned_par) !== par) continue;
    const made = sum((l) => l.made);
    // More left than was made is a miscount ("made 6, left 8", DF02, a real
    // Monday), and nothing can be read off it.
    if (made <= 0 || sum((l) => l.sold) < 0) continue;
    const ask = {
      date,
      locationIds: [locationId, ...run.map((l) => l.kitchen_location_id)],
    };
    if (
      blackoutFor(entries, { ...ask, effect: "closed" }) ||
      blackoutFor(entries, { ...ask, effect: "production" })
    ) {
      continue;
    }
    out.push({
      date,
      made,
      leftover: sum((l) => l.leftover),
      rescued: sum((l) => l.rescued),
      sold: sum((l) => l.sold),
      // `HH:MM:SS` sorts as text. Two kitchens' lines are one case, so it ran
      // out when the LAST of them did.
      soldOutAt: run.every((l) => l.sold_out_at !== null)
        ? run.map((l) => l.sold_out_at as string).sort()[run.length - 1]
        : null,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** How many steps DOWN this day would have allowed and still been covered. */
function stepsDown(day: EvidenceDay, par: number): number {
  // Nothing unsold: the case emptied, so `sold` is only a floor on demand —
  // and on a night the kitchen made short it is a floor below the par.
  if (day.leftover + day.rescued <= 0) return 0;
  return Math.max(0, Math.floor((par - day.sold) / PAR_STEP));
}

/** How many steps UP this day argues for. */
function stepsUp(day: EvidenceDay, par: number, closes: string | null): number {
  // Half a step rounds up, so selling 3 past the par is one step.
  const beyond = Math.max(0, Math.round((day.sold - par) / PAR_STEP));
  // Nothing left with NO time recorded is a par that was about right (Mark),
  // so only a time can argue from an empty case.
  const early =
    day.leftover + day.rescued <= 0 &&
    day.sold >= par &&
    day.soldOutAt !== null &&
    closes !== null &&
    minutes(closes) - minutes(day.soldOutAt) >= EARLY_MINUTES;
  return Math.max(beyond, early ? 1 : 0);
}

/** The most steps that at least `share` of the days support. */
function agreedSteps(steps: readonly number[], share: number): number {
  const needed = Math.max(MIN_AGREEING, Math.ceil(steps.length * share));
  return [...steps].sort((a, b) => b - a)[needed - 1] ?? 0;
}

/** What `days` say about `par`, or null when they say nothing clear. The caller
 *  has already checked there are enough of them (`minDaysFor`). */
export function suggestPar(
  days: readonly EvidenceDay[],
  par: number,
  closes: string | null
): { par: number; direction: "raise" | "lower" } | null {
  if (par <= 0) return null;
  const up = agreedSteps(days.map((d) => stepsUp(d, par, closes)), RAISE_SHARE);
  if (up > 0) return { par: par + up * PAR_STEP, direction: "raise" };
  const down = Math.min(
    agreedSteps(days.map((d) => stepsDown(d, par)), LOWER_SHARE),
    Math.floor((par - PAR_FLOOR) / PAR_STEP)
  );
  return down > 0 ? { par: par - down * PAR_STEP, direction: "lower" } : null;
}

/**
 * Every slot on the plan that the evidence would change.
 *
 * Judged per (donut, weekday), because that is the grain a schedule records: a
 * donut on two trays one day prints as one line. The change then goes to the
 * tray carrying the most of it. Which PLAN a past line came from is not asked,
 * so a new plan has suggestions on its first day.
 */
export function suggestPars(
  slots: readonly SuggestionSlot[],
  evidence: ParEvidence,
  locationId: string,
  window: { today: string; weeks: SuggestionWeeks }
): ParSuggestions {
  const from = daysBefore(window.today, window.weeks * 7);
  const minDays = minDaysFor(window.weeks);
  const key = (itemId: string, weekday: number) => `${itemId}:${weekday}`;
  const lines = new Map<string, SuggestionLine[]>();
  for (const l of evidence.lines) {
    if (l.source !== "plan") continue;
    if (l.schedule_date < from || l.schedule_date >= window.today) continue;
    const k = key(l.item_id, isoWeekday(l.schedule_date));
    const run = lines.get(k);
    if (run) run.push(l);
    else lines.set(k, [l]);
  }
  const groups = new Map<string, SuggestionSlot[]>();
  for (const s of slots) {
    if (s.par === null || s.par <= 0) continue;
    const k = key(s.item_id, s.weekday);
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }

  const bySlot = new Map<string, ParSuggestion>();
  let tooFew = 0;
  for (const [k, group] of groups) {
    const total = group.reduce((n, s) => n + (s.par ?? 0), 0);
    const days = countedDays(lines.get(k) ?? [], total, locationId, evidence.entries);
    if (days.length < minDays) {
      tooFew += group.length;
      continue;
    }
    const closes = evidence.closeByWeekday[group[0].weekday - 1] ?? null;
    const found = suggestPar(days, total, closes);
    if (!found) continue;
    const biggest = group.reduce((a, b) => ((b.par ?? 0) > (a.par ?? 0) ? b : a));
    // The floor again, on the one tray: the total can spare more than it holds.
    const par = (biggest.par ?? 0) + (found.par - total);
    if (par < PAR_FLOOR) continue;
    bySlot.set(biggest.id, { par, direction: found.direction, days });
  }
  return { bySlot, tooFew };
}

/** "Mon 12/14: made 18, sold out 3 PM" — one line of the hover per day. */
export function evidenceLine(day: EvidenceDay): string {
  const said =
    day.leftover + day.rescued > 0
      ? [`left ${day.leftover}`, ...(day.rescued > 0 ? [`rescued ${day.rescued}`] : [])]
      : [day.soldOutAt ? `sold out ${clockTime(day.soldOutAt)}` : "none left"];
  return `${historyDate(day.date)}: made ${day.made}, ${said.join(", ")}`;
}
