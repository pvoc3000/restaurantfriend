"use client";

import { InlineValue } from "@/components/catalog/InlineValue";
import { createClient } from "@/lib/supabase/client";
import { confirmDialog } from "@/lib/confirm";
import { packetDate } from "@/lib/productionSchedule";

/**
 * A schedule's date, editable on its record (Mark, 2026-12-21: "i need to be
 * able to change the date of a production schedule").
 *
 * The date lives ONLY on the schedule. A special order points at its schedule
 * by id and keeps no production date of its own (068: `order_scheduled_at` is
 * the day the act happened, not the day it was for), and the shift report,
 * batch logs and the calendar all find a night by reading `schedule_date` — so
 * one update moves the night everywhere it is read.
 *
 * A client component so it can hand `InlineValue` an `onWrite`, which a server
 * component cannot (functions do not cross that boundary). The write is the
 * plain update the cell would issue anyway; what it adds is the two things the
 * bare cell would get wrong:
 *
 * - THE KEY'S MESSAGE IN WORDS. 040's `production_schedules_plan_day` allows
 *   one plan schedule per shop, date and kitchen, and the special-order key one
 *   per order per shop-day. A move onto a taken night fails 23505, which would
 *   otherwise show as the index's name.
 * - A QUESTION FIRST WHEN THE NIGHT HAS PAPER OR COUNTS. A printed sheet in the
 *   kitchen still carries the old date, and counted lines carry their sales to
 *   the new one. Neither is wrong to do; both are worth saying before, not
 *   discovering after.
 */
export function ScheduleDateCell({
  scheduleId,
  value,
  printed,
  counted,
  boxed = false,
  className = "",
}: {
  scheduleId: string;
  value: string;
  printed: boolean;
  counted: boolean;
  boxed?: boolean;
  className?: string;
}) {
  return (
    <InlineValue
      boxed={boxed}
      kind="date"
      table="production_schedules"
      id={scheduleId}
      column="schedule_date"
      value={value}
      ariaLabel="Date"
      className={className}
      confirmChange={async (next) => {
        if (!printed && !counted) return true;
        const facts = [
          printed ? "· It has been printed — the sheet in the kitchen still says the old date." : null,
          counted ? "· It has counts — what was made and sold moves to the new date with it." : null,
        ].filter(Boolean);
        return confirmDialog({
          title: `Move this schedule to ${packetDate(String(next))}?`,
          body: facts.join("\n"),
          confirmLabel: "Move",
        });
      }}
      onWrite={async (next) => {
        const { data, error } = await createClient()
          .from("production_schedules")
          .update({ schedule_date: next })
          .eq("id", scheduleId)
          .select("id");
        if (error) {
          return {
            error:
              error.code === "23505"
                ? "That shop already has a schedule from this source on that date."
                : error.message,
          };
        }
        // An update RLS refuses matches zero rows and says nothing.
        if (!data?.length) return { error: "That schedule could not be changed." };
        return { error: null };
      }}
    />
  );
}
