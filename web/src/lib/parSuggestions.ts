/**
 * SUGGESTION MODE — what the last weeks of premade schedules say a plan's pars
 * should have been (Mark, 2026-12-30).
 *
 * Par Check compares a plan with the shop's DEFAULTS; this compares it
 * with what HAPPENED. A donut that keeps running out with hours of trading left
 * ALWAYS gets its raise; the rest of the case is then balanced so the night
 * ends near a target number left over (Mark, 2026-12-30: "if we're already at
 * 100 leftover and we need to suggest raising a donut because of this, then we
 * also need to suggest lowering another donut to keep it around 100").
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

/** How many whole weeks to look back, not counting today. */
export const DEFAULT_SUGGESTION_WEEKS = 4;
export const SHORTEST_SUGGESTION_WEEKS = 2;
/**
 * The most, and what the screen fetches, once: every shorter window is a slice
 * of it. A season is about this long, and a par rarely stands for longer.
 */
export const LONGEST_SUGGESTION_WEEKS = 12;
/**
 * Fewer counted days than this and there is no suggestion. TWO WEEKS HOLD ONLY
 * TWO of each weekday, so there both must count; three would switch it off.
 */
export function minDaysFor(weeks: number): number {
  return weeks <= 2 ? 2 : 3;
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
/** Left over per shop per night, all donuts together, when the shop's settings
 *  name no other (`locations.settings.leftover_target`). */
export const DEFAULT_LEFTOVER_TARGET = 100;
/** The target in a shop's `settings`, or the default. 0 is a real answer. */
export function leftoverTargetOf(settings: unknown): number {
  const set = (settings as { leftover_target?: unknown } | null | undefined)?.leftover_target;
  return typeof set === "number" && Number.isFinite(set) && set >= 0
    ? set
    : DEFAULT_LEFTOVER_TARGET;
}
/**
 * "About" the target. Outside this, the balance may also move pars whose own
 * evidence is weaker; inside it, only the clear ones.
 */
export const NIGHT_BAND = 10;
/** The share of days that must have had 6 spare for a par to be lowered to
 *  BALANCE a night that is over. Less than `LOWER_SHARE`, never less than half. */
export const BALANCE_SHARE = 0.5;
/** On a night that is short, a donut leaving fewer than this may go up. */
export const NEARLY_EMPTY = 3;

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
  /** How many donuts should be left at the end of a night. Null = judge each
   *  donut alone and balance nothing. */
  leftoverTarget: number | null;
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
  /** Its own days would not have moved it; the night's total did. */
  forNight: boolean;
  /** The days it rests on, oldest first — what the hover shows. */
  days: EvidenceDay[];
};

/** What a weekday is expected to leave, all donuts together. */
export type NightForecast = {
  /** At the pars on the plan now. */
  now: number;
  /** With every suggestion taken. */
  after: number;
};

export type ParSuggestions = {
  /** Keyed by slot id. A slot with nothing to change is absent. */
  bySlot: Map<string, ParSuggestion>;
  /** Slots with a par but fewer than `minDaysFor` counted days. */
  tooFew: number;
  /** By ISO weekday; absent when too little is known to say. */
  nights: Map<number, NightForecast>;
};

/** A day's counts, and the par it was made against: null when a line was added
 *  by hand or the plan carried no par. */
type ReadDay = EvidenceDay & { planned: number | null };

/**
 * The days of one donut on one weekday that were counted, whatever its par was.
 *
 * A DAY IS LEFT OUT, never read as zero, when anything about it is unknown: a
 * line nobody finished counting, nothing made, or a day the calendar closes.
 * Special orders are their own schedules (`source`), so they never reach the
 * sum.
 */
function readDays(
  lines: readonly SuggestionLine[],
  locationId: string,
  entries: readonly CalendarEntry[]
): ReadDay[] {
  const byDate = new Map<string, SuggestionLine[]>();
  for (const l of lines) {
    byDate.set(l.schedule_date, [...(byDate.get(l.schedule_date) ?? []), l]);
  }

  const out: ReadDay[] = [];
  for (const [date, run] of byDate) {
    if (run.some((l) => l.made === null || l.leftover === null || l.sold === null)) continue;
    const sum = (pick: (l: SuggestionLine) => number | null) =>
      run.reduce((n, l) => n + (pick(l) ?? 0), 0);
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
      planned: run.some((l) => l.par_source === "manual" || l.planned_par === null)
        ? null
        : sum((l) => l.planned_par),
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

/** The case emptied with hours of trading left. Nothing left with NO time
 *  recorded is a par that was about right (Mark), so only a time can say so. */
function ranOutEarly(day: EvidenceDay, closes: string | null): boolean {
  return (
    day.leftover + day.rescued <= 0 &&
    day.soldOutAt !== null &&
    closes !== null &&
    minutes(closes) - minutes(day.soldOutAt) >= EARLY_MINUTES
  );
}

/** How many steps UP this day argues for. */
function stepsUp(day: EvidenceDay, par: number, closes: string | null): number {
  // Half a step rounds up, so selling 3 past the par is one step.
  const beyond = Math.max(0, Math.round((day.sold - par) / PAR_STEP));
  return Math.max(beyond, day.sold >= par && ranOutEarly(day, closes) ? 1 : 0);
}

/**
 * How many this day WOULD have sold, or null when it cannot say. An early
 * sell-out would have sold a step more; a night made short of its par and
 * emptied only says "at least this many", which is not an answer.
 */
function demandOn(day: ReadDay, closes: string | null): number | null {
  if (ranOutEarly(day, closes)) return day.sold + PAR_STEP;
  const emptied = day.leftover + day.rescued <= 0;
  if (emptied && day.planned !== null && day.made < day.planned) return null;
  return day.sold;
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
 *
 * Then each weekday is balanced as a whole (`balanceNight`). `declined` slots
 * are left as they are and the rest of the night balances around them, so
 * saying no to one cut brings the next best forward.
 */
export function suggestPars(
  slots: readonly SuggestionSlot[],
  evidence: ParEvidence,
  locationId: string,
  window: { today: string; weeks: number },
  declined: ReadonlySet<string> = new Set()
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

  let tooFew = 0;
  const byWeekday = new Map<number, Donut[]>();
  for (const [k, group] of groups) {
    const weekday = group[0].weekday;
    const par = group.reduce((n, s) => n + (s.par ?? 0), 0);
    const closes = evidence.closeByWeekday[weekday - 1] ?? null;
    const read = readDays(lines.get(k) ?? [], locationId, evidence.entries);
    // The days made against ANOTHER par, or by hand, do not test this one.
    const days = read.filter((d) => d.planned === par);
    const enough = days.length >= minDays;
    if (!enough) tooFew += group.length;
    const biggest = group.reduce((a, b) => ((b.par ?? 0) > (a.par ?? 0) ? b : a));
    const found = enough ? suggestPar(days, par, closes) : null;
    const donut: Donut = {
      slotId: biggest.id,
      slotPar: biggest.par ?? 0,
      par,
      days,
      demand: read.map((d) => demandOn(d, closes)).filter((n) => n !== null),
      alone: found ? (found.par - par) / PAR_STEP : 0,
      movable: enough && !declined.has(biggest.id),
      steps: 0,
    };
    byWeekday.set(weekday, [...(byWeekday.get(weekday) ?? []), donut]);
  }

  const bySlot = new Map<string, ParSuggestion>();
  const nights = new Map<number, NightForecast>();
  for (const [weekday, donuts] of byWeekday) {
    const night = balanceNight(donuts, evidence.leftoverTarget);
    if (night) nights.set(weekday, night);
    for (const d of donuts) {
      if (d.steps === 0) continue;
      bySlot.set(d.slotId, {
        par: d.slotPar + d.steps * PAR_STEP,
        direction: d.steps > 0 ? "raise" : "lower",
        // Its own days say otherwise, or say less than this.
        forNight: d.steps > 0 ? d.alone <= 0 : d.steps < d.alone,
        days: d.days,
      });
    }
  }
  return { bySlot, tooFew, nights };
}

/** One donut on one weekday, while the night is being balanced. */
type Donut = {
  /** The tray a change goes to, and that tray's own par. */
  slotId: string;
  slotPar: number;
  /** Across every tray, which is what the days were made against. */
  par: number;
  days: ReadDay[];
  /** What each readable day would have sold, whatever its par was. */
  demand: number[];
  /** The steps its own days argue for. */
  alone: number;
  /** Enough days to judge, and nobody has said no. */
  movable: boolean;
  /** The steps suggested. */
  steps: number;
};

/** What `d` would leave on an average night, `extra` steps from where it is. */
function leaves(d: Donut, extra = 0): number {
  const par = d.par + (d.steps + extra) * PAR_STEP;
  return d.demand.reduce((n, sold) => n + Math.max(0, par - sold), 0) / d.demand.length;
}

/**
 * Settle one weekday's `steps`, and say what the night is expected to leave.
 *
 * 1. Every raise a donut's own days argue for, FIRST and always (Mark: early
 *    sell-outs "should take precedent").
 * 2. Over the target: lower the donuts with the most to spare, the surest
 *    first, until another cut would land further away. Past `NIGHT_BAND` over,
 *    a donut with 6 spare on only half its days may go too, by one step.
 * 3. Short of it by more than the band: raise the donuts that come nearest to
 *    running out. Like those weaker cuts, only until the night is ABOUT right.
 *
 * THE FORECAST IS BUILT FROM DEMAND AND THE PARS ON THE PLAN NOW, never read
 * off the old nights' totals. Those were baked to the old pars, so once the
 * suggestions were taken they would go on asking for the same cuts again.
 *
 * With no target, or less than half the case readable, every donut simply gets
 * what its own days say.
 */
function balanceNight(donuts: Donut[], target: number | null): NightForecast | null {
  const known = donuts.filter((d) => d.demand.length >= MIN_AGREEING);
  const fits = (d: Donut, extra: number) =>
    d.slotPar + (d.steps + extra) * PAR_STEP >= PAR_FLOOR;
  if (target === null || known.length * 2 < donuts.length) {
    for (const d of donuts) {
      d.steps = d.movable ? d.alone : 0;
      if (!fits(d, 0)) d.steps = 0;
    }
    return null;
  }

  // A donut with no history is taken to leave the same share as the others.
  const sum = (of: Donut[], pick: (d: Donut) => number) => of.reduce((n, d) => n + pick(d), 0);
  const share = sum(known, (d) => leaves(d)) / sum(known, (d) => d.par);
  const unknown = share * sum(donuts.filter((d) => !known.includes(d)), (d) => d.par);
  const night = () => unknown + sum(known, (d) => leaves(d));

  const now = night();
  for (const d of donuts) if (d.movable && d.alone > 0) d.steps = d.alone;

  const movable = known.filter((d) => d.movable && d.alone <= 0);
  const closer = (n: number, change: number) =>
    change !== 0 && Math.abs(n + change - target) < Math.abs(n - target);
  /** The share of its days that would have covered one more step down. */
  const spared = (d: Donut) => {
    const agree = d.days.filter((day) => stepsDown(day, d.par) >= 1 - d.steps).length;
    return agree >= MIN_AGREEING ? agree / d.days.length : 0;
  };

  for (;;) {
    const n = night();
    const wellOver = n > target + NIGHT_BAND;
    const [best] = movable
      .filter(
        (d) =>
          fits(d, -1) &&
          // ONE step past what its own days support, never two: on the other
          // half of its days this donut had nothing to spare.
          (spared(d) >= LOWER_SHARE ||
            (wellOver && d.steps === d.alone && spared(d) >= BALANCE_SHARE)) &&
          closer(n, leaves(d, -1) - leaves(d))
      )
      .sort((a, b) => spared(b) - spared(a) || leaves(b) - leaves(a));
    if (!best) break;
    best.steps -= 1;
  }
  for (;;) {
    const n = night();
    if (n >= target - NIGHT_BAND) break;
    const [best] = movable
      .filter((d) => d.steps === 0 && leaves(d) < NEARLY_EMPTY && closer(n, leaves(d, 1) - leaves(d)))
      .sort((a, b) => leaves(a) - leaves(b) || b.par - a.par);
    if (!best) break;
    best.steps = 1;
  }
  return { now: Math.round(now), after: Math.round(night()) };
}

/** "Mon 12/14: made 18, sold out 3 PM" — one line of the hover per day. */
export function evidenceLine(day: EvidenceDay): string {
  const said =
    day.leftover + day.rescued > 0
      ? [`left ${day.leftover}`, ...(day.rescued > 0 ? [`rescued ${day.rescued}`] : [])]
      : [day.soldOutAt ? `sold out ${clockTime(day.soldOutAt)}` : "none left"];
  return `${historyDate(day.date)}: made ${day.made}, ${said.join(", ")}`;
}
