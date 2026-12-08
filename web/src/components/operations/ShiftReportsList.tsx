"use client";

import { useMemo, useOptimistic, useState, useTransition } from "react";
import { PageHeading } from "@/components/ui/PageHeading";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { confirmDialog } from "@/lib/confirm";
import { useRememberedView } from "@/lib/viewMemory";
import { DataTable, type DataColumn } from "@/components/catalog/DataTable";
import { PickList } from "@/components/ui/PickList";
import { ControlField } from "@/components/ui/ControlField";
import { TextInput } from "@/components/ui/TextInput";
import { SearchGlyph } from "@/components/ui/SearchGlyph";
import { RowMenu } from "@/components/ui/RowMenu";
import { NewShiftReport } from "./NewShiftReport";
import {
  SHIFT_SLOT_LABEL,
  attentionReason,
  missingNights,
  type ShiftSlot,
} from "@/lib/shiftReports";
import { daysBefore } from "@/lib/today";
import { RangePicker } from "@/components/ui/RangePicker";
import type { DateRange } from "@/lib/dateRange";
import {
  DEFAULT_SHIFT_REPORT_RANGE,
  SHIFT_REPORT_RANGE_PRESETS,
  shiftReportRangeToken,
} from "@/lib/shiftReportRange";
import { PAUSED } from "@/components/ui/FilterMenus";
import { FilterToggle } from "@/components/ui/FilterToggle";
import { FILTERS_OFF_PARAM } from "@/lib/filterMenus";

export type ShiftReportRow = {
  id: string;
  reportDate: string;
  shift: ShiftSlot;
  status: "draft" | "sent";
  narrative: string | null;
  supervisorName: string | null;
  mine: boolean;
  sentAt: string | null;
  emailedAt: string | null;
  /** Set when a sent, emailed report was reopened (107) — see `remove`. */
  previouslyEmailedAt: string | null;
  updatedAt: string;
};

/**
 * NO "NEEDS ATTENTION" TIER SINCE 2026-09-09 (Mark: "let's get rid of the
 * 'needs attention' tab on the shift report list page. Make 'drafts' the
 * default tab").
 *
 * It was the list's opening view and it was a tier over a QUEUE that is
 * normally empty — which is the wrong shape for the screen you land on. Drafts
 * is what somebody comes here to finish.
 *
 * NEITHER HALF OF WHAT IT COUNTED IS LOST, which is why this is a tab going
 * rather than a feature: the per-row reason still paints the Status cell yellow
 * ("Sent, but not emailed", "Still a draft"), and the missing-night sweep is
 * still a sentence over the table — now on every tier rather than only on the
 * one you had to choose. What goes is a fourth way to filter, and a landing
 * view whose usual answer was "nothing".
 */
type Tier = "draft" | "sent" | "all";

/** How far back the missing-night sweep looks — a gap three weeks old is
 *  history rather than a task. The page fetches these nights on their own
 *  (`recentClosingDates`), so the sweep is independent of the date window. */
const GAP_DAYS = 7;

function isoWeekday(date: string): number {
  // Parsed as UTC deliberately: `new Date("2026-08-28")` is UTC midnight, and
  // asking for the LOCAL weekday of that instant moves the answer for everyone
  // west of Greenwich. getUTCDay() is Sunday-0, ISO is Monday-1.
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

export function ShiftReportsList({
  rows,
  today,
  range,
  filtersOff,
  recentClosingDates,
  orgId,
  locationId,
  locationCode,
  openDays,
  closedDates,
  myEmployeeId,
  myName,
}: {
  rows: ShiftReportRow[];
  today: string;
  /** The date window the rows were loaded for — null is all time. */
  range: DateRange | null;
  /** `?filters=off`: the server loaded every date, whatever `range` says. */
  filtersOff: boolean;
  /** The last week's closing report dates, whatever `range` is showing. */
  recentClosingDates: string[];
  orgId: string;
  locationId: string;
  locationCode: string;
  openDays: number[];
  /** Dates in the last week the calendar says this shop was closed. */
  closedDates: string[];
  /** The signed-in member's own employee id — migration 080. */
  myEmployeeId: string | null;
  myName: string;
}) {
  const router = useRouter();
  const supabase = createClient();
  // REMEMBERED (Mark, 2026-10-06): an idle lock gives the list back as it was,
  // and so does coming back from a report — see `lib/viewMemory`.
  const [storedTier, setTier] = useRememberedView<string>("shift-reports.tier", "draft");
  const tier: Tier = storedTier === "sent" || storedTier === "all" ? storedTier : "draft";
  const [storedShift, setShift] = useRememberedView<string>("shift-reports.shift", "all");
  const shift: ShiftSlot | "all" =
    storedShift in SHIFT_SLOT_LABEL ? (storedShift as ShiftSlot) : "all";
  const [search, setSearch] = useRememberedView("shift-reports.search", "");
  const [failed, setFailed] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  // THE FILTER TOGGLE (`ui/FilterToggle`) is the URL's, like the window it
  // lifts: off, the server loads every date. Optimistic, so the row dims on
  // the click rather than when the page lands.
  const [off, setOff] = useOptimistic(filtersOff);

  // The window is the URL's and the SERVER's: the page loads only the reports
  // inside it. The default is left off the URL. Picking one turns the filters
  // back on, so `filters=off` does not ride along.
  function changeRange(picked: DateRange | null) {
    const token = shiftReportRangeToken(picked, today);
    startTransition(() => {
      setOff(false);
      const params = new URLSearchParams();
      if (token !== DEFAULT_SHIFT_REPORT_RANGE) params.set("range", token);
      router.replace(params.size ? `/shift-reports?${params}` : "/shift-reports", { scroll: false });
    });
  }

  /** The filters on or off, everything else in the URL kept. */
  function switchFilters(nextOff: boolean) {
    if (nextOff === off) return;
    startTransition(() => {
      setOff(nextOff);
      const url = new URL(window.location.href);
      if (nextOff) url.searchParams.set(FILTERS_OFF_PARAM, "off");
      else url.searchParams.delete(FILTERS_OFF_PARAM);
      router.replace(url.pathname + url.search, { scroll: false });
    });
  }

  /** Choosing a filter is asking for it: the filters come back on. */
  function pickTier(next: Tier) {
    setTier(next);
    switchFilters(false);
  }
  function pickShift(next: ShiftSlot | "all") {
    setShift(next);
    switchFilters(false);
  }

  /**
   * The nights that produced no report at all.
   *
   * Ends YESTERDAY: today's closing report is not late at 4pm. Only closing
   * shifts are expected — an opening report is a nice-to-have and flagging its
   * absence every morning would be noise on the tier that has to stay quiet to
   * be worth reading.
   */
  const gaps = useMemo(() => {
    if (openDays.length === 0) return [];
    const days: { date: string; isoWeekday: number }[] = [];
    for (let i = 1; i <= GAP_DAYS; i += 1) {
      const date = daysBefore(today, i);
      days.push({ date, isoWeekday: isoWeekday(date) });
    }
    return missingNights({
      reportDates: recentClosingDates,
      openDays,
      days,
      closedDates: new Set(closedDates),
    });
  }, [recentClosingDates, openDays, closedDates, today]);

  const withReason = useMemo(
    () =>
      rows.map((r) => ({
        ...r,
        reason: attentionReason({
          status: r.status,
          reportDate: r.reportDate,
          emailedAt: r.emailedAt,
          updatedAt: r.updatedAt,
          today,
        }),
      })),
    [rows, today]
  );

  const draftCount = rows.filter((r) => r.status === "draft").length;
  const sentCount = rows.filter((r) => r.status === "sent").length;

  // The search always refines; the toggle sets Dates, Shift and Show aside.
  // Idle when all three are at their widest anyway — nothing to switch off.
  const filtersIdle = range === null && shift === "all" && tier === "all";
  const setAside = off && !filtersIdle;
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return withReason
      .filter((r) => {
        if (setAside) return true;
        if (tier === "draft") return r.status === "draft";
        if (tier === "sent") return r.status === "sent";
        return true;
      })
      .filter((r) => setAside || shift === "all" || r.shift === shift)
      .filter((r) => {
        if (term === "") return true;
        // The narrative is searchable, which is what makes the archive worth
        // keeping — "when did the walk-in fail?" is a question about prose.
        return (
          (r.narrative ?? "").toLowerCase().includes(term) ||
          (r.supervisorName ?? "").toLowerCase().includes(term) ||
          r.reportDate.includes(term) ||
          SHIFT_SLOT_LABEL[r.shift].toLowerCase().includes(term)
        );
      });
  }, [withReason, tier, shift, search, setAside]);

  async function remove(row: ShiftReportRow) {
    const ok = await confirmDialog({
      // THE QUESTION IS THE TITLE, THE CONSEQUENCE THE BODY (Mark, 2026-09-18).
      // This was one string through `splitConfirmMessage`, joined with a space
      // rather than a blank line, so the whole message landed in the title.
      title: `Delete the ${SHIFT_SLOT_LABEL[row.shift].toLowerCase()} report for ${row.reportDate}?`,
      // THREE CASES, not two (2026-09-18). A REOPENED report is a draft whose
      // ratings and counts the reopen already took back off the records, so
      // this row is the only copy left — "nothing has been written… discards
      // the draft" was false for it, and a reopened report was lost that way.
      body:
        row.status === "sent"
          ? "It has already been sent, so the ratings and counts it wrote stay where they are — only the report goes."
          : row.previouslyEmailedAt
            ? "This report was sent and emailed, then reopened. Reopening took its ratings off people's records and its counts off the schedule, so this is the only copy left — deleting it loses them for good. To keep them, resume it and send it again."
            : "Nothing has been written to the schedule or to anybody's record yet, so this discards the whole draft.",
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!ok) return;
    startTransition(async () => {
      // `.select()` on a delete: with no matching policy Postgres removes zero
      // rows and PostgREST returns NO error, so a bare delete reports a
      // cheerful success and the row is still there after the refresh.
      const { data, error } = await supabase
        .from("shift_reports")
        .delete()
        .eq("id", row.id)
        .select("id");
      if (error) {
        setFailed(error.message);
        return;
      }
      if (!data || data.length === 0) {
        setFailed(
          "That report could not be deleted — a sent report is a document, and only a manager may remove one."
        );
        return;
      }
      setFailed(null);
      router.refresh();
    });
  }

  const columns: DataColumn<(typeof withReason)[number]>[] = [
    {
      key: "date",
      label: "Date",
      width: 150,
      pinned: true,
      sortValue: (r) => r.reportDate,
      render: (r) => (
        <Link
          href={r.status === "draft" ? `/shift-reports/${r.id}/run` : `/shift-reports/${r.id}`}
          className="underline"
        >
          {r.reportDate}
        </Link>
      ),
    },
    {
      key: "shift",
      label: "Shift",
      width: 120,
      sortValue: (r) => SHIFT_SLOT_LABEL[r.shift],
      render: (r) => SHIFT_SLOT_LABEL[r.shift],
    },
    {
      key: "supervisor",
      label: "Supervisor",
      width: 200,
      sortValue: (r) => r.supervisorName ?? "",
      render: (r) => r.supervisorName ?? <span className="text-faint">—</span>,
    },
    {
      key: "status",
      label: "Status",
      width: 190,
      sortValue: (r) => r.reason ?? r.status,
      render: (r) =>
        r.reason ? (
          // Yellow as a FILL, never as ink — `text-mark` on white is 1.43:1.
          <span className="bg-mark-fill px-1">{r.reason}</span>
        ) : r.status === "sent" ? (
          "Sent"
        ) : (
          "Draft"
        ),
    },
    {
      key: "narrative",
      label: "Report",
      width: 420,
      wrap: true,
      sortValue: (r) => r.narrative ?? "",
      render: (r) =>
        r.narrative ? (
          <span className="line-clamp-2">{r.narrative}</span>
        ) : (
          <span className="text-faint">Nothing written yet</span>
        ),
    },
    {
      key: "menu",
      label: "",
      width: 60,
      render: (r) => (
        <RowMenu
          label={`Commands for the ${r.reportDate} report`}
          items={[
            r.status === "draft"
              ? {
                  label: "Resume…",
                  onSelect: () => router.push(`/shift-reports/${r.id}/run`),
                }
              : { label: "Open", onSelect: () => router.push(`/shift-reports/${r.id}`) },
            { label: "Delete…", danger: true, onSelect: () => void remove(r) },
          ]}
        />
      ),
    },
  ];

  // The nights this shop was open and nobody reported. It has no ROW of its
  // own — there is no report to show — so it is a sentence over the table.
  const gapsNote =
    gaps.length > 0 ? (
      <p className="text-sm">
        <span className="bg-mark-fill px-1">
          {gaps.length === 1 ? "One night" : `${gaps.length} nights`} at {locationCode} closed
          with no report
        </span>{" "}
        <span className="text-muted">— {gaps.join(", ")}</span>
      </p>
    ) : null;

  return (
    <div className="space-y-4">
      <PageHeading
        title="Shift Reports"
        code={locationCode}
        visible={visible.length}
        total={rows.length}
        noun="shift reports"
        action={
          <NewShiftReport
            orgId={orgId}
            locationId={locationId}
            locationCode={locationCode}
            today={today}
            myEmployeeId={myEmployeeId}
            myName={myName}
            openDays={openDays}
            closedDates={closedDates}
            existing={rows.map((r) => ({
              id: r.id,
              mine: r.mine,
              date: r.reportDate,
              shift: r.shift,
              status: r.status,
            }))}
          />
        }
      />

      {failed ? <p className="text-sm text-accent">{failed}</p> : null}

      <DataTable
        rows={visible}
        columns={columns}
        rowKey={(r) => r.id}
        storageKey="rf.shiftReports.v1"
        defaultSort={{ key: "date", dir: "desc" }}
        compactBelow={1280}
        columnChooser
        empty={
          <p className="text-sm text-muted">
            {search.trim()
              ? "No reports match the search."
              : setAside
              ? "No shift reports here yet."
              : shift !== "all"
              ? `No ${SHIFT_SLOT_LABEL[shift].toLowerCase()} reports here.`
              : tier === "draft"
              ? "No drafts — everything here has been sent."
              : tier === "sent"
                ? "Nothing has been sent yet."
                : "No shift reports here yet."}
          </p>
        }
        leading={
          <div className="space-y-3">
          {/* SEARCH FIRST, then the tiers — the order every other list uses
              (Mark, 2026-09-03). The command is in the title row (2026-09-10). */}
          <div className="flex flex-wrap items-end gap-3">
            <TextInput
              value={search}
              onValueChange={setSearch}
              aria-label="Search the reports"
              clearLabel="Clear the search"
              search
              icon={<SearchGlyph />}
            />
            {/* The filter toggle, flush against the search box and the first
                filter it governs (`-ml-3` takes back the row's gap). */}
            <div className="-ml-3 flex items-end">
              <FilterToggle
                on={!off}
                idle={filtersIdle}
                onToggle={() => switchFilters(!off)}
              />
              {/* The window straight after the search, where the PO, bill and
                  invoice lists put theirs (Mark, 2026-10-04). Never empty: ✕
                  would only mean the default, so it is not offered. */}
              <div className={setAside ? PAUSED : undefined}>
                <ControlField label="Dates">
                  <div className="w-52">
                    <RangePicker
                      value={range}
                      onChange={changeRange}
                      presets={SHIFT_REPORT_RANGE_PRESETS}
                      today={today}
                      ariaLabel="Which shift reports to show, by date"
                      placeholder="All Time"
                      clearable={false}
                    />
                  </div>
                </ControlField>
              </div>
            </div>
            {/* Which shift (Mark, 2026-10-04). Counted like Show beside it,
                over the rows the date window loaded. */}
            <div className={setAside ? PAUSED : undefined}>
              <ControlField label="Shift">
                <PickList
                  ariaLabel="Which shift"
                  variant="field"
                  value={shift}
                  repick
                  onPick={(next) => pickShift(next as typeof shift)}
                  options={[
                    { value: "all", label: "All", hint: String(rows.length) },
                    ...(Object.keys(SHIFT_SLOT_LABEL) as ShiftSlot[]).map((slot) => ({
                      value: slot,
                      label: SHIFT_SLOT_LABEL[slot],
                      hint: String(rows.filter((r) => r.shift === slot).length),
                    })),
                  ]}
                  fit
                />
              </ControlField>
            </div>
            {/* A captioned PICKLIST rather than tabs (Mark, 2026-09-10), the
                purchasing lists' conversion: counts ride as hints, `fit`
                sizes the trigger to its widest option. */}
            <div className={setAside ? PAUSED : undefined}>
              <ControlField label="Show">
                <PickList
                  ariaLabel="Which shift reports"
                  variant="field"
                  value={tier}
                  repick
                  onPick={(next) => pickTier(next as typeof tier)}
                  options={[
                    { value: "draft", label: "Drafts", hint: String(draftCount) },
                    { value: "sent", label: "Sent", hint: String(sentCount) },
                    { value: "all", label: "All", hint: String(rows.length) },
                  ]}
                  fit
                />
              </ControlField>
            </div>
          </div>
          {/* UNDER THE TABS, NOT OVER THEM (Mark, 2026-09-03), and ON EVERY
              TIER since the Needs-attention tab went (2026-09-09).

              It was shown on that one tier because it was half of that tab's
              count, and it explained the half you could not see. With the tab
              gone there is no count to explain — but the FACT is unchanged and
              belongs to the shop's last seven days rather than to any tier, so
              hiding it behind a filter would be the only way left to lose it.
              It has no ROW of its own (there is no report to show), so no
              filter can reach it and none should try. */}
          {gapsNote}
          </div>
        }
      />
    </div>
  );
}
