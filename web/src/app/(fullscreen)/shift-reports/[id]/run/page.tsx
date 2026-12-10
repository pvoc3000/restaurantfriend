import { blackoutFor } from "@/lib/blackoutDates";
import { fetchEntries } from "@/lib/calendarQueries";
import { notFound } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { getAppSession } from "@/lib/session";
import { canEnterCounts, canReadHr } from "@/lib/roles";
import { dateInTimeZone, daysBefore, serverTimeZone, todayInTimeZone } from "@/lib/today";
import { compareForPremadeSheet } from "@/lib/productionSchedule";
import { localDateISO, localTime } from "@/lib/timeZone";
import { isDayComplete } from "@/lib/sales";
import { readSettings } from "@/lib/specialOrders";
import { SHIFT_REPORT_BATCH_SCHEDULE } from "@/lib/production";
import { describeAmount } from "@/lib/productionBatches";
import { ordersForPacket } from "@/lib/specialOrderSchedule";
import {
  pagesForShift,
  donutsToRecord,
  showsDonutBatch,
  submitBlockers,
  submitReadiness,
  type EmailReport,
  type ReadinessInput,
  type ShiftReportPage,
  type ShiftSlot,
} from "@/lib/shiftReports";
import { loadChecklistRun } from "@/lib/checklistRunData";
import {
  outstandingCount,
  templatesForShift,
  type ChecklistKind,
} from "@/lib/checklists";
import { ChecklistPage } from "@/components/operations/pages/ChecklistPage";
import { ShiftReportRunner } from "@/components/operations/ShiftReportRunner";
import { InfoPage } from "@/components/operations/pages/InfoPage";
import { RatingsPage, type RatingRow } from "@/components/operations/pages/RatingsPage";
import { SalesPage } from "@/components/operations/pages/SalesPage";
import { PremadesPage, type PremadeRow } from "@/components/operations/pages/PremadesPage";
import {
  ElementsPage,
  type ElementBatchRow,
} from "@/components/operations/pages/ElementsPage";
import { ReportPage } from "@/components/operations/pages/ReportPage";
import {
  TomorrowPage,
  type TomorrowOrder,
  type TomorrowSchedule,
} from "@/components/operations/pages/TomorrowPage";
import { SubmitPage } from "@/components/operations/pages/SubmitPage";

/**
 * The ratings, with a ONE-SHOT RETRY without `break_started_at`.
 *
 * 071 adds that column and migrations are applied by hand, so between a deploy
 * and the SQL editor the select would 400 and — because this query's error is
 * not fatal to the page — the ratings would render as NONE. Somebody testing
 * would reasonably conclude their ratings had been lost.
 *
 * `BatchLogRecord`'s pattern: ask for everything, and if the message names the
 * new column, ask again without it. The break time then reads as unrecorded,
 * which is exactly what it is until the migration runs.
 */
async function ratingsQuery(supabase: SupabaseClient, reportId: string) {
  const full = await supabase
    .from("shift_report_ratings")
    .select("id, employee_id, position, score, note, got_break, break_started_at, break_reason")
    .eq("report_id", reportId)
    .order("created_at");

  if (!full.error || !/break_started_at/.test(full.error.message)) return full;

  return supabase
    .from("shift_report_ratings")
    .select("id, employee_id, position, score, note, got_break, break_reason")
    .eq("report_id", reportId)
    .order("created_at");
}

/**
 * The draft counts, with a ONE-SHOT RETRY without `sold_out_at`.
 *
 * 204 adds that column (081's `note` and 203's `rescued` needed this before it,
 * and are applied) and migrations are applied by hand, so between a deploy
 * and the SQL editor this select would 400 — and because the whole draft map
 * would come back null, EVERY count already typed would render as empty. A
 * supervisor mid-shift would reasonably conclude the report had lost their
 * work.
 *
 * `ratingsQuery`'s pattern, thirty lines up and there for exactly this reason
 * (071's `break_started_at`): ask for everything, and if the message names the
 * new column, ask again without it. Sold out then reads as unrecorded, which is
 * precisely what it is until the migration runs.
 */
async function countsQuery(supabase: SupabaseClient, reportId: string) {
  const full = await supabase
    .from("shift_report_counts")
    .select("schedule_item_id, made, leftover, rescued, sold_out_at, note")
    .eq("report_id", reportId);

  if (!full.error || !/sold_out_at/.test(full.error.message)) return full;

  return supabase
    .from("shift_report_counts")
    .select("schedule_item_id, made, leftover, rescued, note")
    .eq("report_id", reportId);
}

/** The packet's comparator over the runner's own row shape. */
const compareRows = (a: PremadeRow, b: PremadeRow) =>
  compareForPremadeSheet(
    { item_type: a.itemType, size: a.size, subtype: a.subtype, item_name: a.name },
    { item_type: b.itemType, size: b.size, subtype: b.subtype, item_name: b.name }
  );

/** Standing in for a query this shift does not need. The employee record's
 *  tab-fetching idiom: only the pages in play cost anything. */
const SKIP = { data: null, error: null } as const;

export default async function RunShiftReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  /**
   * `?page=2` — where to open, 1-based.
   *
   * The runner also writes it as you turn pages (2026-10-06), so an idle lock
   * or a reload comes back to the page you were on. Of the LINKS into the
   * runner, only the create dialog passes it, and it passes 2 because page 1 restates
   * that dialog (Mark, 2026-09-01). A parameter rather than a rule inside the
   * runner, because "skip the first page" is true of the moment a report is
   * CREATED and false of resuming one: coming back to a paused report should
   * land where it always has.
   */
  searchParams: Promise<{ page?: string }>;
}) {
  const { id } = await params;
  const { page: pageParam } = await searchParams;
  const session = await getAppSession();
  const supabase = await createClient();
  const role = session.membership.role;

  if (!canEnterCounts(role)) {
    return (
      <main className="p-8">
        <p className="text-sm text-muted">
          Shift reports are written by supervisors and managers.
        </p>
      </main>
    );
  }

  const { data: report, error } = await supabase
    .from("shift_reports")
    // ONE STRING LITERAL — see the list page.
    .select(
      "id, org_id, location_id, kitchen_location_id, report_date, shift, status, narrative, supervisor_employee_id, next_production_date, created_by, task_ratings_done, task_special_orders_done, task_schedules_done"
    )
    .eq("id", id)
    .maybeSingle();

  if (error) {
    return (
      <main className="p-8">
        <p className="text-sm text-accent">
          Could not open the report: {error.message}
          {/shift_report/.test(error.message) ? (
            <span className="mt-2 block text-muted">
              If this names a missing table, migration 070 has not been applied yet.
            </span>
          ) : null}
        </p>
      </main>
    );
  }
  if (!report) notFound();

  const shift = report.shift as ShiftSlot;
  const pages = pagesForShift(shift);
  const wants = (p: ShiftReportPage) => pages.includes(p);
  const timeZone = session.orgSettings.timezone ?? serverTimeZone();
  const today = todayInTimeZone(timeZone);

  // ── The checklist linked to this report ─────────────────────────────────
  //
  // The link is an FK on the RUN, never a (location, date, shift) tuple: 070
  // declined a unique constraint on that tuple because a handover legitimately
  // produces two reports for one night, so the tuple does not identify one and
  // a join on it would attach a walk to the wrong report.
  const { data: linkedRuns } = await supabase
    .from("checklist_runs")
    .select("id, title, status")
    .eq("shift_report_id", id)
    .order("started_at");

  const linkedRun = (linkedRuns ?? [])[0] ?? null;

  // What this shift is ASKED for, so "nobody started it" is a fact rather than
  // an absence — the same argument the list's attention band makes.
  const { data: shiftTemplates } = await supabase
    .from("checklist_templates")
    .select("id, kind, name, weekdays, shifts, is_active")
    .eq("location_id", report.location_id as string)
    .eq("is_active", true);

  const reportWeekday =
    ((new Date(`${report.report_date as string}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;

  // THE CALENDAR'S SAY (migration 181). A shop closed on the report's own day
  // is asked for no checklist — which also stops the checklist page starting
  // one by itself — and a kitchen with production switched off on the next
  // production day owes no schedule.
  const calendarFrom = report.report_date as string;
  const calendarTo = (report.next_production_date as string | null) ?? calendarFrom;
  const { entries: calendarEntries } = await fetchEntries(supabase, {
    from: calendarFrom < calendarTo ? calendarFrom : calendarTo,
    to: calendarFrom < calendarTo ? calendarTo : calendarFrom,
  });
  const shopClosed =
    blackoutFor(calendarEntries, {
      date: calendarFrom,
      locationIds: [report.location_id as string],
      effect: "closed",
    }) !== null;

  const askedForByWeekday = templatesForShift(
    (shiftTemplates ?? []).map((t) => ({
      id: t.id as string,
      kind: t.kind as "checklist" | "walkthrough" | "inspection",
      is_active: t.is_active as boolean,
      weekdays: (t.weekdays as number[] | null) ?? null,
      shifts: (t.shifts as string[] | null) ?? null,
    })),
    reportWeekday,
    shift,
  );
  const askedFor = shopClosed ? [] : askedForByWeekday;

  const walk = linkedRun ? await loadChecklistRun(supabase, linkedRun.id as string, session.userId) : null;
  const walkItems = walk?.data?.items ?? [];

  // ONE object, two consumers. `finished` and "not started" are each one
  // expression, so the submit page's caveat and the emailed section cannot come
  // to different answers about the same night — which is the whole reason
  // `EmailReport` mirrors `ReadinessInput`'s two-field shape.
  //
  // A PROJECTION, not a decision: what counts as an issue, what an n/a does and
  // what an empty run says are all decided in `lib/shiftReports`, where the
  // fixtures can reach them. `position` and `checked_by` are not carried — see
  // `EmailChecklistItem`. The items are NOT re-sorted: `loadChecklistRun`
  // orders by `sort`, which is the walk's order and therefore the screen's, so
  // when the walk-order question is settled one fix moves all three surfaces.
  const emailChecklist: EmailReport["checklist"] = walk?.data
    ? {
        kind: walk.data.run.kind as ChecklistKind,
        title: walk.data.run.title,
        finished: walk.data.run.status === "submitted",
        items: walkItems.map((i) => ({
          status: i.status,
          prompt: i.prompt,
          sectionName: i.section_name,
          equipmentName: i.equipment_name,
          note: i.note,
          valueNumber: i.value_number,
          unit: i.unit,
          minValue: i.min_value,
          maxValue: i.max_value,
        })),
      }
    : null;

  const checklistReadinessInput = emailChecklist
    ? {
        outstanding: outstandingCount(walkItems),
        total: walkItems.length,
        finished: emailChecklist.finished,
      }
    : null;

  const checklistNotStarted = !linkedRun && askedFor.length > 0;
  const reportDate = report.report_date as string;
  const nextDay = (report.next_production_date as string | null) ?? null;
  const kitchenId = (report.kitchen_location_id as string) ?? (report.location_id as string);
  const isSent = report.status === "sent";
  // A sent report is a document. A draft is editable and sendable by its author
  // — and by a manager, whoever wrote it (migration 108, Mark 2026-09-18: "I can
  // reopen someone else's report, but I can't send it"). 070 already let a
  // manager update and send any report; only this screen and the three draft
  // tables still said author-only, so a manager's reopen left a draft nobody
  // but its author could finish. `submit_shift_report` and the policies
  // re-check all of it, so this only decides what the screen OFFERS.
  const editable =
    !isSent && (report.created_by === session.userId || canReadHr(role));
  const canSend = editable;

  /**
   * SOMEBODY ELSE'S DRAFT SAYS SO (2026-10-01). On the shared iPad a report
   * can be open while another supervisor's PIN is the session — DF02's opening
   * report was read as Karina's at 12:38 — and the runner rendered it as an
   * EMPTY report: 070 lets only the author and managers read the ratings, so
   * page 2 said "No Employees" and page 6 said none had been added, while the
   * row had been saved at 11:07. Nothing was lost; the screen just never said
   * whose report it was looking at, so it read as the app losing work.
   */
  /** Not yours and you are not a manager — the ratings select returns NOTHING. */
  const ratingsHidden = report.created_by !== session.userId && !canReadHr(role);

  const locationCode =
    session.locations.find((l) => l.id === report.location_id)?.code ?? "—";
  const kitchenCode = session.locations.find((l) => l.id === kitchenId)?.code ?? locationCode;

  const lastWeekDate = daysBefore(reportDate, 7);
  // 364 days, not 365 — `lib/sales.lastYearRange`'s own default, so the WEEKDAY
  // aligns. A Saturday compared against a Friday is worse than no comparison.
  const lastYearDate = daysBefore(reportDate, 364);

  const [
    { data: takers },
    { data: supervisorRows },
    { data: positionRows },
    { data: ratings },
    { data: todaySchedules },
    { data: batchLog },
    { data: kitchenSchedules },
    { data: kitchenDonuts },
    { data: salesDays },
    { data: tomorrowOrders },
    { data: tomorrowSchedules },
    { data: plans },
    { data: previousMail },
    { data: authorRow },
  ] = await Promise.all([
    supabase.rpc("special_order_takers", { p_org_id: report.org_id }),
    // Supervisors and managers only, for page 1's picker — migration 080. The
    // FULL roster above stays: it resolves the name of whoever is recorded,
    // including somebody this filter drops, and the ratings page needs all of
    // it. See `InfoPage` for why the recorded person is always offered.
    supabase.rpc("shift_supervisors", { p_org_id: report.org_id }),
    // The shop's own position vocabulary. `employees.position` is the third of
    // the three this schema carries and the one that holds the abbreviations a
    // supervisor actually writes — "DF", "Sr. DF" — where `timesheets.position`
    // holds Homebase's Role.
    //
    // THROUGH A DEFINER (103), not a plain select on `employees`, which is what
    // this was until 2026-09-09 and which made the picker EMPTY for exactly the
    // people this page is for: 020 keeps `employees_select` at owner/admin
    // because the row carries an address and a DOB, so a supervisor's select
    // matched zero rows and returned no error. Same reasoning and same shape as
    // `special_order_takers` two lines up — that one already reached the roster
    // of NAMES this way, and only the vocabulary of JOBS was left behind.
    supabase.rpc("employee_positions", { p_org_id: report.org_id }),
    ratingsQuery(supabase, id),
    wants("premades")
      ? supabase
          .from("production_schedules")
          // EVERY schedule for the shop's day, never `.maybeSingle()`. A day
          // routinely has more than one: generating a night also writes a
          // schedule per special order it pulls, and a shop fed by two
          // kitchens gets one per kitchen. `.maybeSingle()` returned null with
          // an error on two rows, and the page said "no schedule" on a day that
          // had one (2026-09-18, DF02: a plan schedule beside Cafe Knotted's).
          //
          // SPECIAL ORDERS INCLUDED since 2026-09-19 (Mark: supervisors
          // "should fill out any schedules generated, including special
          // orders"), each on a page of its own — see `premadePages`.
          .select("id, title, source, kitchen_location_id, created_at")
          .eq("location_id", report.location_id)
          .eq("schedule_date", reportDate)
          .order("created_at")
      : SKIP,
    // The kitchen's DONUT log for the day (153) — one per kitchen, day and
    // schedule, so `.maybeSingle()` is safe here. Absent until the page makes
    // it: `ElementsPage` generates it when the supervisor reaches the page.
    wants("elements")
      ? supabase
          .from("production_batch_logs")
          .select("id")
          .eq("location_id", kitchenId)
          .eq("log_date", reportDate)
          .eq("schedule", SHIFT_REPORT_BATCH_SCHEDULE)
          .maybeSingle()
      : SKIP,
    // What this kitchen made today, down to the dough: every schedule naming
    // it as the kitchen, plan or special order, each item's elements with it.
    // See `donutsToRecord`.
    wants("elements")
      ? supabase
          .from("production_schedules")
          .select(
            `id, production_schedule_items ( production_items ( production_item_elements (
               element_id, production_elements ( schedule_class, is_active ) ) ) )`
          )
          .eq("kitchen_location_id", kitchenId)
          .eq("schedule_date", reportDate)
      : SKIP,
    // The kitchen's Donut batch log membership — 157's rule, the same filter
    // `generate_production_batches` applies.
    wants("elements")
      ? supabase
          .from("production_element_locations")
          .select("element_id, production_elements!inner ( schedule_class, is_active )")
          .eq("location_id", kitchenId)
          .eq("is_active", true)
          .eq("production_elements.schedule_class", SHIFT_REPORT_BATCH_SCHEDULE)
          .eq("production_elements.is_active", true)
      : SKIP,
    wants("sales")
      ? supabase
          .from("daily_sales")
          // `synced_at` and `source` are what `isDayComplete` needs. Since
          // 2026-08-31 the sync loads TODAY as a part-day, so a stored row for
          // this date is no longer proof the day is closed — without these two
          // columns a nine-hour figure renders exactly like a settled one.
          .select("business_date, net_sales_cents, tips_cents, synced_at, source")
          .eq("location_id", report.location_id)
          .in("business_date", [reportDate, lastWeekDate, lastYearDate])
      : SKIP,
    wants("tomorrow") && nextDay
      ? supabase
          .from("special_orders")
          // THE TWO LOCATION COLUMNS COME TOO, and only so they can be thrown
          // away — see `orders` below, which narrows to THIS KITCHEN. The page
          // itself still wants nothing but the id (see `TomorrowOrder`): what
          // it does with them is hand them to the packet, which fetches each
          // order's document data for itself.
          //
          // Narrowed in JS rather than in the query because the rule is
          // `ordersForKitchen`, which is pure and fixture-pinned — a PostgREST
          // `.or(...)` spelling of the same coalesce would be a second copy of
          // it in a second language. The cost is a handful of rows: this is ONE
          // date, and the whole org has 24 committed orders in the next
          // fortnight.
          //
          // `status`, `number` and `title` since 2026-10-04: the packet prints
          // only `status = 'order'` (`ordersForPacket`), and its dialog names
          // each order it is about to print.
          .select("id, number, title, status, kitchen_location_id, location_id")
          .eq("kind", "order")
          .eq("event_date", nextDay)
      : SKIP,
    wants("tomorrow") && nextDay
      ? supabase
          .from("production_schedules")
          .select("id, title, location_id, source, printed_at")
          .eq("kitchen_location_id", kitchenId)
          .eq("schedule_date", nextDay)
      : SKIP,
    wants("tomorrow")
      ? supabase
          .from("production_plans")
          .select("id, title, location_id, kitchen_by_weekday, starts_on, ends_on, is_active")
      : SKIP,
    // WHETHER THIS SEND CORRECTS AN EMAIL PEOPLE HAVE READ — migration 107.
    // Its own query rather than a column in the report select above, so a
    // database without 107 answers with an error that is simply ignored (no
    // correction marking) instead of failing the whole report.
    supabase.from("shift_reports").select("previously_emailed_at").eq("id", id).maybeSingle(),
    // WHOSE REPORT THIS IS, by name — for the screen to say so when it is not
    // yours. `members_read` is any member, so a supervisor can read it.
    supabase
      .from("org_members")
      .select("display_name")
      .eq("org_id", report.org_id)
      .eq("user_id", report.created_by)
      .maybeSingle(),
  ]);

  const authorName =
    ((authorRow as { display_name: string | null } | null)?.display_name ?? "").trim() ||
    "Whoever started it";
  const viewerName = (session.membership.display_name ?? "").trim() || session.email;

  const nameById = new Map<string, string>(
    ((takers as { id: string; name: string }[] | null) ?? []).map((t) => [t.id, t.name])
  );
  const roster = ((takers as { id: string; name: string }[] | null) ?? []).map((t) => ({
    value: t.id,
    label: t.name,
  }));
  const supervisorRoster = (
    (supervisorRows as { id: string; name: string }[] | null) ?? []
  ).map((t) => ({ value: t.id, label: t.name }));

  // `title`, not `position` — `position` is a reserved word in a `returns table`
  // list, so 103 names its one column for the job rather than for the source
  // column. 103 returns these already distinct, trimmed and sorted, so this is a
  // shape change and nothing more; the empty-string guard stays as a belt,
  // since a blank option is invisible in a list and unpickable back out again.
  const positions = ((positionRows as { title: string | null }[] | null) ?? [])
    .map((p) => (p.title ?? "").trim())
    .filter((p) => p !== "")
    .map((p) => ({ value: p, label: p }));

  const ratingRows: RatingRow[] = ((ratings as Record<string, unknown>[] | null) ?? []).map(
    (r) => ({
      id: r.id as string,
      employeeId: r.employee_id as string,
      employeeName: nameById.get(r.employee_id as string) ?? "Somebody",
      position: (r.position as string | null) ?? null,
      score: r.score === null ? null : Number(r.score),
      note: (r.note as string | null) ?? null,
      gotBreak: (r.got_break as boolean | null) ?? null,
      // Postgres `time` arrives as HH:MM:SS; the break time is kept as HH:MM.
      breakStartedAt: ((r.break_started_at as string | null) ?? null)?.slice(0, 5) ?? null,
      breakReason: (r.break_reason as string | null) ?? null,
    })
  );

  // ---- premades: the day's lines, with any draft counts laid over them -----
  let premadeRows: PremadeRow[] = [];
  const todayScheduleRows = (todaySchedules as Record<string, unknown>[] | null) ?? [];
  if (wants("premades") && todayScheduleRows.length > 0) {
    const [{ data: lines }, { data: drafts }] = await Promise.all([
      supabase
        .from("v_production_schedule_lines")
        .select("id, schedule_id, item_name, item_type, subtype, par, note, sort")
        .in(
          "schedule_id",
          todayScheduleRows.map((t) => t.id as string)
        )
        .order("sort"),
      countsQuery(supabase, id),
    ]);
    const draftById = new Map(
      ((drafts as Record<string, unknown>[] | null) ?? []).map((d) => [
        d.schedule_item_id as string,
        d,
      ])
    );
    premadeRows = ((lines as Record<string, unknown>[] | null) ?? []).map((l) => {
      const d = draftById.get(l.id as string);
      return {
        scheduleItemId: l.id as string,
        scheduleId: l.schedule_id as string,
        itemType: (l.item_type as string | null) ?? null,
        size: (l.size as string | null) ?? null,
        subtype: (l.subtype as string | null) ?? null,
        name: l.item_name as string,
        par: l.par === null ? null : Number(l.par),
        made: d?.made == null ? null : Number(d.made),
        leftover: d?.leftover == null ? null : Number(d.leftover),
        rescued: d?.rescued == null ? null : Number(d.rescued),
        soldOutAt: (d?.sold_out_at as string | null | undefined) ?? null,
        // TWO NOTES, kept apart: the schedule's instruction and the
        // supervisor's own. See `PremadeRow`.
        note: (l.note as string | null) ?? null,
        countNote: (d?.note as string | null) ?? null,
      };
    });
    // THE ORDER OF THE PRINTED SHEET, not the schedule's own `sort` (Mark,
    // 2026-08-28). Somebody counting leftovers is holding that sheet and
    // reading down it; a screen in a different order makes them find every row
    // twice. `compareForPremadeSheet` is the packet's own comparator.
    premadeRows.sort(compareRows);
  }

  // ---- elements: the kitchen's Donut log for the day -----------------------
  type ScheduledDonuts = {
    production_schedule_items: {
      production_items: {
        production_item_elements: {
          element_id: string;
          production_elements: { schedule_class: string | null; is_active: boolean } | null;
        }[];
      } | null;
    }[];
  };
  const askedDonuts = donutsToRecord(
    ((kitchenSchedules as unknown as ScheduledDonuts[] | null) ?? []).flatMap((s) =>
      s.production_schedule_items.flatMap((i) =>
        (i.production_items?.production_item_elements ?? [])
          .filter((e) => e.production_elements?.schedule_class === SHIFT_REPORT_BATCH_SCHEDULE)
          .map((e) => e.element_id)
      )
    ),
    ((kitchenDonuts as { element_id: string }[] | null) ?? []).map((d) => d.element_id)
  );
  /** Asked for and not on the log yet — what reaching the page generates. */
  let donutsToGenerate = askedDonuts;

  let elementRows: ElementBatchRow[] = [];
  let batchOperators: { value: string; label: string }[] = [];
  if (wants("elements") && batchLog) {
    const [{ data: batches }, { data: drafts }, { data: operators }] = await Promise.all([
      supabase
        .from("production_batches")
        .select(
          "id, element_id, sort, yield_count, yield_size, yield_unit, operator_employee_id, notes, production_elements(name)"
        )
        .eq("log_id", batchLog.id as string),
      supabase
        .from("shift_report_batches")
        .select("batch_id, yield_count, yield_size, yield_unit, operator_employee_id, notes")
        .eq("report_id", id),
      // 044's definer — `employees` READ is owner/admin only (020), so this is
      // how a supervisor names who made a batch. The batch record reads it too.
      supabase.rpc("production_operators", { p_location_id: kitchenId }),
    ]);
    batchOperators = ((operators ?? []) as { id: string; name: string }[]).map((o) => ({
      value: o.id,
      label: o.name,
    }));
    const draftById = new Map(
      ((drafts as Record<string, unknown>[] | null) ?? []).map((d) => [d.batch_id as string, d])
    );
    const onLog = (batches as Record<string, unknown>[] | null) ?? [];
    donutsToGenerate = askedDonuts.filter((id) => !onLog.some((b) => b.element_id === id));
    // ONLY THE DONUTS THIS KITCHEN IS ASKED ABOUT — see `showsDonutBatch`. A
    // row left out is not counted by the send's gate and is not in the email.
    const shownBatches = onLog.filter((b) => {
      const d = draftById.get(b.id as string) ?? b;
      return showsDonutBatch(
        {
          elementId: b.element_id as string,
          recorded: d.yield_count !== null || d.yield_size !== null,
        },
        askedDonuts
      );
    });
    elementRows = shownBatches.map((b) => {
      const d = draftById.get(b.id as string);
      const el = b.production_elements as { name: string } | null;
      // THIS REPORT'S DRAFT, else what the batch already holds — the opening
      // and mid reports share one log, so whichever comes second opens on the
      // first one's numbers rather than on empty boxes.
      // THE DRAFT WHOLE, IF THERE IS ONE, else the batch (156). The page saves
      // every field of a row together, starting from the batch's values, so a
      // NULL in a draft is a box somebody emptied — falling back to the batch
      // per field is what made a cleared amount reappear.
      const src = (d ?? b) as Record<string, unknown>;
      const pick = (col: string) => (src[col] ?? null) as number | string | null;
      const operatorId = pick("operator_employee_id") as string | null;
      return {
        batchId: b.id as string,
        elementName: el?.name ?? "—",
        yieldCount: pick("yield_count") === null ? null : Number(pick("yield_count")),
        yieldSize: pick("yield_size") === null ? null : Number(pick("yield_size")),
        yieldUnit: pick("yield_unit") as string | null,
        operatorId,
        operatorName: operatorId
          ? batchOperators.find((o) => o.value === operatorId)?.label ?? null
          : null,
        notes: pick("notes") as string | null,
      };
    });
    // By name, as the tray guide's Total batches box lists them (159).
    elementRows.sort((a, b) => a.elementName.localeCompare(b.elementName));
  }

  // ---- sales: three settled days, of which today is usually absent --------
  const salesRows = (salesDays as Record<string, unknown>[] | null) ?? [];
  const salesByDate = new Map(
    salesRows.map((s) => [
      s.business_date as string,
      { netCents: Number(s.net_sales_cents), tipsCents: Number(s.tips_cents) },
    ])
  );
  const storedToday = salesByDate.get(reportDate) ?? null;

  /**
   * Is the row we have for TODAY actually finished?
   *
   * `isDayComplete` answers it from `synced_at` rather than from the calendar,
   * which is that function's own point: a row pulled at 4pm and never pulled
   * again is a part-day forever, and a date test would call it settled by
   * Thursday. A row that is NOT complete is still worth showing — it is today's
   * takings so far — but it must not be shown as though Square had closed the
   * day, and the Sales page still asks Square for a fresher figure over it.
   */
  const todayRow = salesRows.find((r) => r.business_date === reportDate);
  const todayIsSettled =
    todayRow !== undefined &&
    isDayComplete(
      {
        business_date: reportDate,
        syncedAt: (todayRow.synced_at as string | null) ?? null,
        source: (todayRow.source as string | undefined) ?? undefined,
      },
      timeZone
    );
  const settledToday = todayIsSettled ? storedToday : null;

  /**
   * Tomorrow's special orders THAT THIS KITCHEN IS MAKING.
   *
   * THE FILTER IS THE WHOLE OF THIS (Mark, 2026-09-09, of a closing DF01
   * report: "a special order (the knotted standing order) is included in the
   * documents. Why?"). There was no filter at all — the query asked for every
   * committed order in the ORG on that date — so DF01's packet printed the
   * kitchen sheet for #10023, Cafe Knotted's wholesale day, which is DF02's
   * pickup AND DF02's kitchen and has nothing to do with DF01. The query
   * directly above it had always scoped `production_schedules` by
   * `kitchen_location_id`; this one scoped by nothing.
   *
   * IT WAS LATENT FOR TEN DAYS AND THEN BECAME NIGHTLY. The omission shipped
   * with the runner on 2026-08-28, when there were almost no upcoming orders to
   * leak — Cafe Knotted's last real day was 2026-08-23 and the standing orders
   * had never been materialized. Migration 099 (2026-09-08) started minting one
   * a day, and 19 of the 24 upcoming orders are that account, so from that day
   * every DF01 closing report picked one up.
   *
   * `ordersForKitchen` uses `scheduleKitchen` and not `kitchen_location_id`
   * outright, which is the same coalesce
   * `schedule_special_order` and the generate dialog apply: an order's two
   * location columns are both nullable, so one carrying a pickup shop and no
   * kitchen belongs to that shop's kitchen. Measured today it changes nothing —
   * all 24 upcoming orders carry a kitchen — but a hand-typed order is exactly
   * the case that would not, since `createSpecialOrder` defaults the pickup
   * shop to where you are standing and deliberately does not default a kitchen.
   *
   * ONLY `status = 'order'` (Mark, 2026-10-04) — `ordersForPacket`. A quote
   * (SO-10100, 2026-10-03) had printed as a kitchen sheet because the query
   * asks for `kind = 'order'`, which every lead, quote and invoice carries.
   *
   * An order with NEITHER reaches no packet, which is the honest answer rather
   * than a gap: this is paper a kitchen bakes from, so printing it everywhere
   * would have it MADE TWICE. It is still on the Info page's "also that day"
   * (which includes the unassigned, and marks them) and on /special-orders.
   */
  const orders: TomorrowOrder[] = ordersForPacket(
    ((tomorrowOrders as Record<string, unknown>[] | null) ?? []).map((o) => ({
      id: o.id as string,
      number: (o.number as string | null) ?? null,
      title: (o.title as string | null) ?? null,
      status: (o.status as string | null) ?? null,
      kitchen_location_id: (o.kitchen_location_id as string | null) ?? null,
      location_id: (o.location_id as string | null) ?? null,
    })),
    kitchenId
  ).map((o) => ({ id: o.id, number: o.number, title: o.title }));

  const schedules: TomorrowSchedule[] = (
    (tomorrowSchedules as Record<string, unknown>[] | null) ?? []
  ).map((s) => ({
    id: s.id as string,
    title: (s.title as string | null) ?? null,
    sellsCode: session.locations.find((l) => l.id === s.location_id)?.code ?? "—",
    source: s.source as string,
    // The org's day, not the UTC date a slice of the timestamptz would read.
    printedAt: s.printed_at ? dateInTimeZone(s.printed_at as string, timeZone) : null,
  }));

  const netSalesCents = (settledToday ?? storedToday)?.netCents ?? null;

  /**
   * WHAT IS STILL OUTSTANDING — computed ONCE, read by the submit page AND by
   * the email (Mark, 2026-09-01).
   *
   * One call rather than two, for the reason `checklistReadinessInput` above is
   * one object: the page and the email must not be able to come to different
   * answers about the same night. What the email reports is exactly what the
   * person was looking at when they pressed Send.
   *
   * It is as fresh as this render, which is the same freshness the page has —
   * every write on every page calls `router.refresh()`, so the two are rebuilt
   * together. Nothing the SEND itself does can invalidate it either: finishing
   * the checklist changes no caveat, because the "answered but not finished"
   * one was retired when sending started doing that.
   */
  const readinessInput: ReadinessInput = {
    shift,
    narrative: (report.narrative as string | null) ?? null,
    ratingCount: ratingRows.length,
    // The break answers that are not finished. These BLOCK the send — see
    // `submitBlockers` for why this one thing does when nothing else does.
    //
    // `gotBreak !== true` rather than `=== false`, so an UNANSWERED row counts:
    // the column is three-state and the checkbox only two, so a row nobody has
    // touched is null and looks exactly like "no". Treating it as answered
    // would let the commonest incomplete row through the one gate there is.
    breaks: {
      missingTime: ratingRows.filter(
        (r) => r.gotBreak === true && (r.breakStartedAt ?? "").trim() === ""
      ).length,
      missingReason: ratingRows.filter(
        (r) => r.gotBreak !== true && (r.breakReason ?? "").trim() === ""
      ).length,
    },
    taskSpecialOrdersDone: report.task_special_orders_done as boolean,
    taskSchedulesDone: report.task_schedules_done as boolean,
    nextProductionDate: nextDay,
    netSalesCents,
    countedLines: premadeRows.filter((r) => r.made !== null || r.leftover !== null).length,
    rescuedLines: premadeRows.filter((r) => r.rescued !== null).length,
    scheduledLines: premadeRows.length,
    countedBatches: elementRows.filter((r) => r.yieldCount !== null || r.yieldSize !== null)
      .length,
    scheduledBatches: elementRows.length,
    // DERIVED, never a `task_checklist_done` column — see the note on
    // `ReadinessInput.checklist`.
    checklist: checklistReadinessInput,
    checklistNotStarted,
  };
  const outstanding = submitReadiness(readinessInput);
  /** The one gate — see `submitBlockers`. Read by the page AND by Send. */
  const blockers = submitBlockers(readinessInput);

  const bodies: Partial<Record<ShiftReportPage, React.ReactNode>> = {
    info: (
      <InfoPage
        key="info"
        reportId={id}
        reportDate={reportDate}
        shift={shift}
        supervisorId={(report.supervisor_employee_id as string | null) ?? null}
        nextProductionDate={nextDay}
        locationCode={locationCode}
        supervisors={supervisorRoster}
        takers={roster}
        editable={editable}
      />
    ),
    ratings: (
      <RatingsPage
        key="ratings"
        reportId={id}
        orgId={report.org_id as string}
        rows={ratingRows}
        roster={roster}
        positions={positions}
        editable={editable}
        hiddenFrom={ratingsHidden ? authorName : null}
      />
    ),
    report: (
      <ReportPage
        key="report"
        reportId={id}
        narrative={(report.narrative as string | null) ?? null}
        editable={editable}
      />
    ),
    submit: (
      <SubmitPage
        key="submit"
        outstanding={outstanding}
        blockers={blockers}
        sendableBy={!isSent && !editable ? authorName : null}
      />
    ),
  };

  if (wants("checklist")) {
    bodies.checklist = (
      <ChecklistPage
        key="checklist"
        reportId={id}
        orgId={report.org_id as string}
        locationId={report.location_id as string}
        reportDate={reportDate}
        shift={shift}
        run={walk?.data ?? null}
        askedFor={askedFor.map((t) => {
          const row = (shiftTemplates ?? []).find((x) => x.id === t.id);
          return { id: t.id, name: (row?.name as string) ?? "" };
        })}
        today={today}
        editable={editable}
      />
    );
  }

  if (wants("sales")) {
    bodies.sales = (
      <SalesPage
        key="sales"
        reportId={id}
        locationId={report.location_id as string}
        reportDate={reportDate}
        settled={settledToday}
        // Today's row when there IS one but it is not finished. The page shows
        // it immediately, marked provisional, and still asks Square over it.
        partial={todayIsSettled ? null : storedToday}
        lastWeek={salesByDate.get(lastWeekDate) ?? { netCents: null, tipsCents: null }}
        lastWeekDate={lastWeekDate}
        lastYear={salesByDate.get(lastYearDate) ?? { netCents: null, tipsCents: null }}
        lastYearDate={lastYearDate}
        editable={editable}
      />
    );
  }

  /**
   * ONE PAGE PER SCHEDULE (Mark, 2026-09-19), the day's plan schedules first
   * and its special orders after, each in the order it was generated. A day
   * with NO plan schedule still leads with an empty Premades page, because that
   * page's empty state is where "Generate today's schedule" lives — and a
   * special order on the day must not hide the fact that nobody generated the
   * premades. A special-order schedule with no lines has nothing to count and
   * gets no page.
   */
  const premadeSections: {
    title: string;
    key: string;
    scheduleTitle: string | null;
    rows: PremadeRow[];
  }[] = [];
  if (wants("premades")) {
    const special = (t: Record<string, unknown>) => t.source === "special_order";
    const planSchedules = todayScheduleRows.filter((t) => !special(t));
    const orderSchedules = todayScheduleRows.filter(
      (t) => special(t) && premadeRows.some((r) => r.scheduleId === t.id)
    );
    if (planSchedules.length === 0) {
      premadeSections.push({ title: "Premades", key: "premades", scheduleTitle: null, rows: [] });
    }
    for (const t of planSchedules) {
      const title = (t.title as string | null) ?? null;
      // Two plan schedules on one day are two KITCHENS feeding this shop, so
      // an untitled one is told apart by where it is made.
      const kitchenCode =
        session.locations.find((l) => l.id === t.kitchen_location_id)?.code ?? null;
      const label = title ?? (planSchedules.length > 1 && kitchenCode ? `made at ${kitchenCode}` : null);
      premadeSections.push({
        title: label ? `Premades — ${label}` : "Premades",
        key: `premades-${t.id as string}`,
        scheduleTitle: title,
        rows: premadeRows.filter((r) => r.scheduleId === t.id),
      });
    }
    for (const t of orderSchedules) {
      const title = (t.title as string | null) ?? "Special order";
      premadeSections.push({
        title: `Special order — ${title}`,
        key: `premades-${t.id as string}`,
        scheduleTitle: title,
        rows: premadeRows.filter((r) => r.scheduleId === t.id),
      });
    }
  }
  const premadePages: { title: string; body: React.ReactNode }[] = premadeSections.map((s) => ({
    title: s.title,
    body: (
      <PremadesPage
        key={s.key}
        reportId={id}
        orgId={report.org_id as string}
        locationId={report.location_id as string}
        reportDate={reportDate}
        scheduleTitle={s.scheduleTitle}
        rows={s.rows}
        editable={editable}
      />
    ),
  }));

  // NO BODY, NO PAGE: the runner drops Donut batches when this is absent, and
  // with it the log `ElementsPage` would have generated, the blocker and the
  // email's section.
  if (wants("elements") && (askedDonuts.length > 0 || elementRows.length > 0)) {
    bodies.elements = (
      <ElementsPage
        key="elements"
        reportId={id}
        orgId={report.org_id as string}
        kitchenId={kitchenId}
        kitchenCode={kitchenCode}
        reportDate={reportDate}
        toGenerate={donutsToGenerate}
        rows={elementRows}
        operators={batchOperators}
        editable={editable}
      />
    );
  }

  if (wants("tomorrow")) {
    bodies.tomorrow = (
      <TomorrowPage
        key="tomorrow"
        reportId={id}
        orgId={report.org_id as string}
        horizonDays={readSettings(session.orgSettings).horizonDays}
        nextProductionDate={nextDay}
        productionOff={
          blackoutFor(calendarEntries, {
            date: nextDay,
            locationIds: [kitchenId],
            effect: "production",
          })?.title ?? null
        }
        // The org's calendar day, for the kitchen order's AS OF line — that is
        // the day the sheet came off the printer, not the day of the event.
        today={today}
        kitchenId={kitchenId}
        kitchenCode={kitchenCode}
        locations={session.activeLocations.map((l) => ({
          id: l.id,
          code: l.code,
          name: l.name,
        }))}
        plans={
          ((plans as Record<string, unknown>[] | null) ?? []) as React.ComponentProps<
            typeof TomorrowPage
          >["plans"]
        }
        orders={orders}
        schedules={schedules}
        schedulesDone={report.task_schedules_done as boolean}
        editable={editable}
        // Stamping `printed_at` goes through `mark_schedules_printed` (233), which is
        // supervisor+ — the table's own UPDATE policy is purchaser+, so a
        // direct write would change zero rows and return no error.
        stampable={canEnterCounts(role)}
      />
    );
  }

  // Everything the email says except the sales figure, which is only known
  // once the Sales page has asked Square — the runner merges that in at Send.
  // "CANCEL" DELETES THE REPORT, so it is offered on narrower terms than Send
  // (2026-09-18, after exactly this destroyed a reopened report):
  //   · YOUR OWN draft — a manager may finish somebody else's (108) but not bin
  //     it from here; the list's Delete, with its own confirm, is for that.
  //   · NEVER ONE THAT HAS BEEN SENT. A reopened report's ratings and counts
  //     were taken back off the records by the reopen, so its draft is the
  //     ONLY copy left — deleting it is not "discarding a draft", and the
  //     confirm's "nothing was ever written" would be false.
  //     `previously_emailed_at` (107) is the evidence; a report reopened after
  //     a FAILED email has none, which is a known gap.
  const canDiscard =
    !isSent &&
    report.created_by === session.userId &&
    !previousMail?.previously_emailed_at;

  const emailReport: EmailReport = {
    orgName: session.orgName,
    locationCode,
    locationName: session.locations.find((l) => l.id === report.location_id)?.name ?? locationCode,
    reportDate,
    shift,
    supervisorName: report.supervisor_employee_id
      ? nameById.get(report.supervisor_employee_id as string) ?? null
      : null,
    // The SHOP's wall time, so "emailed 2026-09-18 19:50" is the time on the
    // clock in the room, not UTC.
    correctsEmailSentAt: previousMail?.previously_emailed_at
      ? (() => {
          const at = Date.parse(previousMail.previously_emailed_at as string);
          return `${localDateISO(timeZone, at)} ${localTime(timeZone, at)}`;
        })()
      : null,
    narrative: (report.narrative as string | null) ?? null,
    netSalesCents,
    // A stored part-day is quoted AS a part-day. The runner overrides both of
    // these at Send from whatever the Sales page is actually showing.
    salesAreProvisional: settledToday === null && storedToday !== null,
    lastWeekNetCents: salesByDate.get(lastWeekDate)?.netCents ?? null,
    lastYearNetCents: salesByDate.get(lastYearDate)?.netCents ?? null,
    // ONE SECTION PER SCHEDULE, headed by the runner's own page title (Mark,
    // 2026-09-25: "the shop's premades in one section, and each special order
    // or wholesale order separated by itself"). The same list the pages are
    // built from, so the email and the screen cannot name a schedule twice.
    premades: premadeSections.map((s) => ({
      title: s.title,
      lines: s.rows.map((r) => ({
        name: r.name,
        itemType: r.itemType,
        size: r.size,
        subtype: r.subtype,
        par: r.par,
        made: r.made,
        leftover: r.leftover,
        rescued: r.rescued,
        soldOutAt: r.soldOutAt,
        // The SUPERVISOR's note, not the schedule's instruction: the email
        // reports the night, and what the kitchen was asked to do is already on
        // the packet they were handed.
        note: r.countNote,
      })),
    })),
    elements: elementRows.map((r) => ({
      name: r.elementName,
      made: describeAmount(r.yieldCount, r.yieldSize, r.yieldUnit),
      preparedBy: r.operatorName,
      notes: r.notes,
    })),
    ratings: ratingRows.map((r) => ({
      employeeName: r.employeeName,
      position: r.position,
      score: r.score,
      note: r.note,
      gotBreak: r.gotBreak,
      breakReason: r.breakReason,
    })),
    checklist: emailChecklist,
    checklistNotStarted,
    outstanding,
  };

  // 1-based in the URL because that is what the page band counts in; clamped
  // by the runner, which is the only thing that knows how many pages this
  // shift has.
  const openAt = Number(pageParam);

  return (
    <ShiftReportRunner
      reportId={id}
      shift={shift}
      isSent={isSent}
      canSend={canSend}
      canDiscard={canDiscard}
      emailReport={emailReport}
      pages={bodies}
      premadePages={premadePages}
      openAtPage={Number.isFinite(openAt) ? openAt : null}
      blockers={blockers}
      nextProductionDate={nextDay}
      readOnlyNote={
        !isSent && !editable ? { authorName, viewerName } : null
      }
      // Sending FINISHES the checklist (Mark, 2026-09-01), so the runner needs
      // to know whether there is one and whether it is still open. Only the id
      // and the status: the confirm that used to stand between the two acts is
      // gone with the button, and everything it named — what is outstanding,
      // what was found — is on the submit page already.
      checklistRun={
        linkedRun && linkedRun.status === "open"
          ? { id: linkedRun.id as string, title: linkedRun.title as string }
          : null
      }
      squareSales={
        wants("sales") && !todayIsSettled
          ? { locationId: report.location_id as string, reportDate }
          : null
      }
    />
  );
}
