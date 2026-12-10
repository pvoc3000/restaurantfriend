/**
 * Which NIGHTS a print covers, and whether a night's tray guides are stale.
 *
 * THE RULE (Mark, 2026-12-10). A print prints what was selected and nothing
 * more: one schedule is one schedule. The tray guides sum every schedule a
 * kitchen makes on a date, so they are offered only for a COMPLETE night —
 * every one of that kitchen's schedules for that date selected. "Only when all
 * production schedules for a day are included do the baker, fryer and
 * decorator tray guides make any sense."
 *
 * A night is (date, kitchen), not (date): DF01 and DF02 bake the same day from
 * different guides. Completeness is judged against EVERY schedule in the
 * database for that night, never the rows a filtered list happens to show.
 *
 * STALE GUIDES (migration 233). When a night's guides print, every schedule of
 * the night is stamped `guides_printed_at`; a line the guides read changing
 * bumps its schedule's `lines_changed_at`. The guides on the wall are out of
 * date when any schedule of the night changed after the night's latest guide
 * stamp — a late special order (Dec 9, SO-10305), Regenerate, Add Item, a par
 * edit.
 *
 * Pure, so the fixtures can hold it to that.
 */

export type NightSchedule = {
  id: string;
  date: string;
  kitchenId: string;
  kitchenCode: string;
  source: string;
  title: string | null;
  sellsCode: string;
  guidesPrintedAt: string | null;
  guidesPrintedBy: string | null;
  linesChangedAt: string | null;
};

export type Night = {
  key: string;
  date: string;
  kitchenId: string;
  kitchenCode: string;
  /** Every schedule of the night, selected or not. */
  schedules: NightSchedule[];
  /** Every one of them is in the selection. */
  complete: boolean;
  /** The night's schedules NOT in the selection — what a partial print lacks. */
  missing: NightSchedule[];
  stale: StaleGuides | null;
};

export type StaleGuides = {
  /** The night's latest guide stamp — when the guides on the wall printed. */
  printedAt: string;
  printedBy: string | null;
  /** Schedules changed since. `added` when it was not on those guides at all. */
  changed: { schedule: NightSchedule; added: boolean }[];
};

export function nightKey(date: string, kitchenId: string): string {
  return `${date}|${kitchenId}`;
}

function ms(iso: string | null): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

/**
 * Are the night's printed guides out of date? Null when they are not — or
 * when the night's guides have never printed, since there is then nothing on
 * the wall to be wrong.
 *
 * Compared as instants, not strings: PostgREST trims trailing zeros from the
 * fraction, so "…:34.5+00:00" sorts after "…:34.535049+00:00" as text.
 */
export function staleGuides(schedules: NightSchedule[]): StaleGuides | null {
  let latest: NightSchedule | null = null;
  let latestMs = -Infinity;
  for (const s of schedules) {
    const t = ms(s.guidesPrintedAt);
    if (t !== null && t > latestMs) {
      latest = s;
      latestMs = t;
    }
  }
  if (!latest) return null;

  const changed = schedules
    .filter((s) => {
      const t = ms(s.linesChangedAt);
      return t !== null && t > latestMs;
    })
    .map((schedule) => {
      const own = ms(schedule.guidesPrintedAt);
      return { schedule, added: own === null || own < latestMs };
    });
  if (changed.length === 0) return null;

  return { printedAt: latest.guidesPrintedAt!, printedBy: latest.guidesPrintedBy, changed };
}

/**
 * The nights a selection touches, each with whether it is complete. `all` is
 * every schedule of those nights, as read from the database; `selected` the
 * ids chosen. In date order, then kitchen code.
 */
export function selectionNights(all: NightSchedule[], selected: readonly string[]): Night[] {
  const chosen = new Set(selected);
  const touched = new Set(all.filter((s) => chosen.has(s.id)).map((s) => nightKey(s.date, s.kitchenId)));
  const byNight = new Map<string, NightSchedule[]>();
  for (const s of all) {
    const key = nightKey(s.date, s.kitchenId);
    if (!touched.has(key)) continue;
    if (!byNight.has(key)) byNight.set(key, []);
    byNight.get(key)!.push(s);
  }
  return [...byNight.entries()]
    .map(([key, schedules]) => {
      const missing = schedules.filter((s) => !chosen.has(s.id));
      return {
        key,
        date: schedules[0].date,
        kitchenId: schedules[0].kitchenId,
        kitchenCode: schedules[0].kitchenCode,
        schedules,
        complete: missing.length === 0,
        missing,
        stale: staleGuides(schedules),
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.kitchenCode.localeCompare(b.kitchenCode));
}

/**
 * How a schedule is named in a sentence: a special order by its title
 * ("#SO-10305 · Food Tours" → "SO-10305 · Food Tours"), a plan schedule by its
 * shop ("the DF02 plan schedule").
 */
export function scheduleName(s: Pick<NightSchedule, "source" | "title" | "sellsCode">): string {
  if (s.source === "special_order" && s.title) return s.title.replace(/^#/, "");
  return `the ${s.sellsCode} plan schedule`;
}

/**
 * The nights whose tray guides a print can carry: every complete night, and
 * every partial night whose printed guides are out of date (Mark, 2026-12-10:
 * a late order's print offers the guides at once, unticked, marked OUT OF
 * DATE). Either way the guide sums the WHOLE night, never the selection.
 */
export function guideNights(nights: readonly Night[]): Night[] {
  return nights.filter((n) => n.complete || n.stale !== null);
}

/**
 * What a print stamps, from the selection, the nights whose guides print and
 * the parts ticked.
 *
 * `printed` — the schedules whose paper came out: every selected schedule when
 * its premade sheet prints, and every schedule of a night whose guides print
 * (its lines are on that guide). `guides` — the schedules of those nights,
 * when any tray guide prints. `nights` is what `guideNights` returns.
 */
export function printStamps(
  selected: readonly string[],
  nights: readonly Night[],
  parts: { premade: boolean; guides: boolean }
): { printed: string[]; guides: string[] } {
  const guides = parts.guides ? nights.flatMap((n) => n.schedules.map((s) => s.id)) : [];
  const printed = new Set<string>(parts.premade ? selected : []);
  for (const id of guides) printed.add(id);
  return { printed: [...printed], guides };
}
