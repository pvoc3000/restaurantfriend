/** What `lib/parSuggestions` reads, fetched when Suggestion Mode is turned on. */

import type { SupabaseClient } from "@supabase/supabase-js";

import { fetchEntries } from "./calendarQueries";
import {
  DEFAULT_LEFTOVER_TARGET,
  LONGEST_SUGGESTION_WEEKS,
  type ParEvidence,
  type SuggestionLine,
} from "./parSuggestions";
import { daysBefore } from "./today";

const PAGE = 1000;
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/**
 * One shop's plan schedules for the LONGEST window before `today`, with the
 * calendar and closing times they are judged against. The longest always, so
 * choosing another window re-reads nothing (`suggestPars` slices it).
 *
 * `today` comes from the server, in the org's timezone (`lib/today`). Paged
 * and ordered: twelve weeks of one shop is about 3,000 lines, and PostgREST
 * stops at 1,000 without saying so.
 */
export async function fetchParEvidence(
  supabase: SupabaseClient,
  locationId: string,
  today: string
): Promise<{ evidence: ParEvidence | null; error: string | null }> {
  const from = daysBefore(today, LONGEST_SUGGESTION_WEEKS * 7);
  const to = daysBefore(today, 1);

  const readLines = async () => {
    const lines: SuggestionLine[] = [];
    for (let at = 0; ; at += PAGE) {
      const { data, error } = await supabase
        .from("v_production_schedule_lines")
        .select(
          "id, schedule_date, item_id, kitchen_location_id, source, par_source, planned_par, made, leftover, rescued, sold, sold_out_at"
        )
        .eq("location_id", locationId)
        .eq("source", "plan")
        .gte("schedule_date", from)
        .lte("schedule_date", to)
        .order("id")
        .range(at, at + PAGE - 1);
      if (error) return { lines, error: error.message };
      for (const r of data ?? []) {
        lines.push({
          schedule_date: r.schedule_date as string,
          item_id: r.item_id as string,
          kitchen_location_id: r.kitchen_location_id as string,
          source: r.source as string,
          par_source: r.par_source as string,
          planned_par: num(r.planned_par),
          made: num(r.made),
          leftover: num(r.leftover),
          rescued: num(r.rescued),
          sold: num(r.sold),
          sold_out_at: (r.sold_out_at ?? null) as string | null,
        });
      }
      if (!data || data.length < PAGE) return { lines, error: null };
    }
  };

  const [read, calendar, shop] = await Promise.all([
    readLines(),
    fetchEntries(supabase, { from, to }),
    supabase.from("locations").select("close_time_by_weekday, settings").eq("id", locationId).maybeSingle(),
  ]);
  const error = read.error ?? calendar.error ?? shop.error?.message ?? null;
  if (error) return { evidence: null, error };
  const target = (shop.data?.settings as { leftover_target?: unknown } | null)?.leftover_target;
  return {
    evidence: {
      lines: read.lines,
      entries: calendar.entries,
      closeByWeekday: (shop.data?.close_time_by_weekday ?? []) as (string | null)[],
      leftoverTarget: typeof target === "number" ? target : DEFAULT_LEFTOVER_TARGET,
    },
    error: null,
  };
}
