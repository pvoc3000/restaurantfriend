import type { SupabaseClient } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/server";
import { getAppSession } from "@/lib/session";
import { canLogBatch } from "@/lib/roles";
import { guideToday, serverTimeZone } from "@/lib/orderGuide";
import { addDays } from "@/lib/productionBatches";
import { dateInTimeZone } from "@/lib/today";
import { batchLogWindowBounds, parseBatchLogWindow } from "@/lib/batchLogFilters";
import { BatchLogsIndex, type BatchLogRow } from "@/components/production/BatchLogsIndex";
import { GenerateBatches } from "@/components/production/GenerateBatches";
import { filtersOffInParams } from "@/lib/filterMenus";

/** One page of the window, swept until it runs out. See the call site. */
async function fetchLogs(
  supabase: SupabaseClient,
  locationId: string,
  from: string | null,
  to: string
) {
  const PAGE = 1000;
  const out: Record<string, unknown>[] = [];
  for (let start = 0; ; start += PAGE) {
    // One string literal, never a concatenation: Supabase types the result from
    // the select's literal type, and `"a" + "b"` widens to `string`.
    //
    // The items come back as an embed rather than a second query — a log is
    // asked "how far through are you", and that is two numbers, not rows.
    let query = supabase
      .from("production_batch_logs")
      .select(
        `id, log_date, location_id, schedule, status, generated_by, generated_at,
         printed_at, note,
         production_batches ( id, status )`
      )
      .eq("location_id", locationId)
      .lte("log_date", to)
      // Ordered, and not only for display: a `.range()` sweep with no ORDER BY
      // returns rows in whatever order Postgres likes, so pages overlap and
      // rows go missing (the timesheets-audit lesson). `id` breaks the tie,
      // because two kitchens can share a date and `log_date` alone is not a
      // total order.
      .order("log_date", { ascending: false })
      .order("id")
      .range(start, start + PAGE - 1);
    if (from) query = query.gte("log_date", from);

    const { data, error } = await query;
    if (error) return { data: null, error };
    out.push(...data);
    if (data.length < PAGE) return { data: out, error: null };
  }
}

/**
 * The batch logs — the MASTER records, one per kitchen per day.
 *
 * A LOG is the document — a date, who generated it, a status — and a BATCH is
 * its item: one making of an element. Migrations 044 and 045.
 *
 * The round has no days in it (Mark, 2026-08-09): the staff have a couple of
 * days and choose the order, so a log carries the date it was generated and its
 * items carry no date at all.
 *
 * SCOPED TO THE WORKING KITCHEN, which is the OPPOSITE of `/schedules` on
 * purpose. A schedule's kitchen makes FOR several shops, so scoping that list
 * to one shop would hide half of what DF01 is making — but a batch is made AT a
 * kitchen and belongs to it, so the shop you are standing in is the right
 * default (design rule 3).
 */
export default async function BatchLogsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const rawParams = await searchParams;
  const range = parseBatchLogWindow(rawParams);
  const session = await getAppSession();
  const supabase = await createClient();
  const editable = canLogBatch(session.membership.role);
  const timeZone = session.orgSettings.timezone ?? serverTimeZone();
  const today = guideToday(timeZone).date;
  const active = session.activeLocation;

  if (!active) {
    return <p className="text-sm text-muted">Pick a location to see its batch logs.</p>;
  }

  // The window's BACK edge is the reader's (lib/batchLogFilters). Its FORWARD
  // edge is not, and stays fixed: generation is allowed to run ahead of time
  // (040's rule), so a log dated next week is real work you must be able to
  // reach — but nothing is ever generated a year out, so there is no window to
  // choose. A preset that moved both edges would let you hide tomorrow's log
  // by asking for less history, which is two questions on one control. A
  // CUSTOM pair tapped on the calendar is the exception, and deliberately: two
  // dates somebody chose are both edges, and "August" must not include next
  // week.
  const bounds = batchLogWindowBounds(range, today);
  // THE FILTERS OFF TAKE EVERY DATE (Mark, 2026-12-08): with `?filters=off`
  // (`ui/FilterToggle`) the query is All time's, and the picker still shows
  // the window it will return to. The search is the client's, within what
  // loaded.
  const filtersOff = filtersOffInParams(rawParams);
  const from = filtersOff ? null : (bounds?.from ?? null);
  const to = typeof range === "string" || filtersOff ? addDays(today, 21) : range.to;

  const [{ data: logs, error }, { data: members }] = await Promise.all([
    // POSTGREST RETURNS AT MOST 1,000 ROWS AND SAYS NOTHING ABOUT IT, and All
    // time is already 609 rows the day 046 lands. A single select would start
    // silently dropping the oldest kitchen-days somewhere in 2027 — with the
    // list looking complete, which is how this trap always presents.
    fetchLogs(supabase, active.id, from, to),
    supabase.from("org_members").select("user_id, display_name"),
  ]);

  if (error) {
    return (
      <p className="text-sm text-accent">
        Could not load the batch logs: {error.message}
        {/production_batch_logs/.test(error.message)
          ? " — migration 045 has not been applied yet."
          : ""}
      </p>
    );
  }

  const memberById = new Map(
    (members ?? []).map((m) => [m.user_id as string, (m.display_name ?? null) as string | null])
  );
  const codeById = new Map(session.locations.map((l) => [l.id, l.code]));

  const rows: BatchLogRow[] = (logs ?? []).map((l) => {
    const items = (l.production_batches ?? []) as unknown as { status: string }[];
    return {
      id: l.id as string,
      log_date: l.log_date as string,
      kitchenCode: codeById.get(l.location_id as string) ?? "—",
      schedule: (l.schedule ?? null) as string | null,
      status: (l.status ?? "open") as string,
      generatedByName: l.generated_by
        ? memberById.get(l.generated_by as string) ?? null
        : null,
      generated_at: (l.generated_at ?? null) as string | null,
      // The org's day, not the UTC date a slice of the timestamptz would read.
      printed_at: l.printed_at ? dateInTimeZone(l.printed_at as string, timeZone) : null,
      note: (l.note ?? null) as string | null,
      batches: items.length,
      // DONE is complete OR skipped — a batch somebody decided not to make is
      // dealt with, and counting it as outstanding would leave every log
      // permanently unfinished.
      done: items.filter((b) => b.status === "complete" || b.status === "skipped").length,
    };
  });

  return (
    <div className="space-y-6">
      <BatchLogsIndex
        rows={rows}
        range={range}
        filtersOff={filtersOff}
        today={today}
        params={rawParams}
        locationCode={active.code}
        action={
          editable ? (
            <GenerateBatches
              orgId={session.membership.org_id}
              locationId={active.id}
              locationCode={active.code}
              today={today}
            />
          ) : null
        }
        // TWO DIFFERENT SENTENCES, because they are two different facts. With a
        // window in force an empty list usually means "not in these 90 days",
        // and telling somebody their kitchen has never made anything — over six
        // years of history sitting one chip away — would be plainly false.
        note={
          rows.length > 0 ? null : range === "all" || filtersOff ? (
            <p className="max-w-[80ch] text-sm text-muted">
              No batch logs at {active.code} yet. Generating one turns that
              kitchen&rsquo;s weekly round into a batch to do per element — what
              needs making, in no particular order — and anything off the round
              is logged by hand on the log itself.
            </p>
          ) : (
            <p className="max-w-[80ch] text-sm text-muted">
              No batch logs at {active.code} in this window.
            </p>
          )
        }
      />
    </div>
  );
}
