"use client";

import { useMemo, useOptimistic, useTransition, type ReactNode } from "react";
import { PageHeading } from "@/components/ui/PageHeading";
import Link from "next/link";
import { DataTable, type DataColumn, type DataGroup } from "@/components/catalog/DataTable";
import type { SortDir } from "@/lib/tableSort";
import { useRouter } from "next/navigation";
import { PickList } from "@/components/ui/PickList";
import { ControlField } from "@/components/ui/ControlField";
import { RangePicker } from "@/components/ui/RangePicker";
import { TextInput } from "@/components/ui/TextInput";
import { SearchGlyph } from "@/components/ui/SearchGlyph";
import { READ_ONLY_VALUE } from "@/components/ui/fieldMetrics";
import { usePublishRecordSet } from "@/lib/recordSet";
import { useRememberedView } from "@/lib/viewMemory";
import { batchDate } from "@/lib/productionBatches";
import {
  BATCH_LOG_PRESETS,
  batchLogWindowBounds,
  batchLogWindowFromPicker,
  batchLogRangeHref,
  type BatchLogWindow,
} from "@/lib/batchLogFilters";
import { SCHEDULE_CLASSES, scheduleLabel } from "@/lib/production";
import { PAUSED } from "@/components/ui/FilterMenus";
import { FilterToggle } from "@/components/ui/FilterToggle";
import { FILTERS_OFF_PARAM } from "@/lib/filterMenus";
import type { DateRange } from "@/lib/dateRange";
import { BatchLogRowMenu } from "@/components/production/PreviewBatchLog";

export type BatchLogRow = {
  id: string;
  log_date: string;
  kitchenCode: string;
  /** Which schedule generated it (153) — null for a FileMaker log, which mixed them. */
  schedule: string | null;
  status: string;
  generatedByName: string | null;
  generated_at: string | null;
  printed_at: string | null;
  note: string | null;
  /** Its items, rolled up — the two figures the list exists to answer. */
  batches: number;
  done: number;
};

type Tier = "open" | "today" | "complete" | "all";
type Grouping = "date" | "location" | "schedule" | "none";

const isTier = (v: string): v is Tier => ["open", "today", "complete", "all"].includes(v);
const isGroupingKey = (v: string): v is Grouping =>
  ["date", "location", "schedule", "none"].includes(v);

const GROUP_LABEL: Record<Exclude<Grouping, "none">, (r: BatchLogRow) => string> = {
  date: (r) => batchDate(r.log_date),
  location: (r) => r.kitchenCode,
  schedule: (r) => scheduleLabel(r.schedule),
};

/** What the BANDS sort by, which is not what they say — a date's label sorts
 *  alphabetically and reads Mon, Thu, Tue. */
const GROUP_KEY: Record<Exclude<Grouping, "none">, (r: BatchLogRow) => string> = {
  date: (r) => r.log_date,
  location: (r) => r.kitchenCode,
  schedule: (r) => scheduleLabel(r.schedule),
};

/**
 * The batch logs — the MASTER records.
 *
 * Mark, 2026-08-09: "a batch log record is really just a date the log was
 * generated, who generated it, what the status is … basically a way to
 * associate batch logs together." So this list is one row per DOCUMENT, and
 * opening one shows the batches on it.
 *
 * The column that earns its place is DONE — "18 of 26" — because "how far
 * through is that day" is the question you open this screen with, and it is the
 * one thing no other column can be scanned for.
 */
export function BatchLogsIndex({
  rows,
  range,
  filtersOff,
  today,
  params,
  locationCode,
  action,
  note,
}: {
  rows: BatchLogRow[];
  /**
   * How far back the SERVER fetched. Unlike every other control on this list it
   * is not local state: it bounds the query, so it has to reach the server
   * component, which means the URL (see lib/batchLogFilters).
   */
  range: BatchLogWindow;
  /** `?filters=off`: the server loaded every date, whatever `range` says. */
  filtersOff: boolean;
  /** The org's calendar day — the presets and the Today tier resolve on it. */
  today: string;
  /** Whatever else is in the URL, so a range keeps it. */
  params: Record<string, string | string[] | undefined>;
  /** The working shop, for the heading's count line. */
  locationCode?: string | null;
  /** The screen's create command, on its own strip above the filters. */
  action?: ReactNode;
  /** A line under the heading — what the count alone cannot say. */
  note?: ReactNode;
}) {
  // ALL, not Open (Mark, 2026-08-09). Open was the right default while this
  // screen held one row: a log is a thing you work, so the one being worked is
  // what you came for. 046 changed the shape of the list under it — 439 of
  // DF02's 440 logs are complete history — so the default now hid 99.8% of the
  // screen and read as an empty page beside a chip saying "Complete 439".
  //
  // REMEMBERED (Mark, 2026-10-06): an idle lock gives the list back as it was,
  // and so does coming back from a log — see `lib/viewMemory`.
  const [storedTier, setTier] = useRememberedView<string>("batch-logs.tier", "all");
  const tier: Tier = isTier(storedTier) ? storedTier : "all";
  const [storedGrouping, setGrouping] = useRememberedView<string>("batch-logs.grouping", "none");
  const grouping: Grouping = isGroupingKey(storedGrouping) ? storedGrouping : "none";
  // WHICH SCHEDULE (Mark, 2026-10-28). "all", a stored schedule value, or
  // "none" for the FileMaker logs, which predate a log having one.
  const [schedule, setSchedule] = useRememberedView<string>("batch-logs.schedule", "all");
  const [term, setTerm] = useRememberedView("batch-logs.search", "");
  const [sort, setSort] = useRememberedView<{ key: string; dir: SortDir }>("batch-logs.sort", {
    key: "date",
    dir: "desc",
  });

  const router = useRouter();
  const [, startTransition] = useTransition();
  // THE FILTER TOGGLE (`ui/FilterToggle`) is the URL's, like the window it
  // lifts: off, the server loads every date. Optimistic, so the row dims on
  // the click rather than when the page lands.
  const [off, setOff] = useOptimistic(filtersOff);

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

  /** Picking a window is asking for it: the filters come back on, so
   *  `filters=off` is not kept with the rest of the URL. */
  function changeWindow(picked: DateRange | null) {
    const rest = { ...params };
    delete rest[FILTERS_OFF_PARAM];
    startTransition(() => {
      setOff(false);
      router.push(batchLogRangeHref(batchLogWindowFromPicker(picked, today), rest));
    });
  }

  /** Choosing a filter is asking for it: the filters come back on. */
  function pickTier(next: Tier) {
    setTier(next);
    switchFilters(false);
  }
  function pickSchedule(next: string) {
    setSchedule(next);
    switchFilters(false);
  }

  const counts = useMemo(
    () => ({
      open: rows.filter((r) => r.status === "open").length,
      today: rows.filter((r) => r.log_date === today).length,
      complete: rows.filter((r) => r.status === "complete").length,
      all: rows.length,
    }),
    [rows, today]
  );

  const scheduleCount = (value: string | null) =>
    rows.filter((r) => r.schedule === value).length;
  const hasUnscheduled = rows.some((r) => r.schedule === null);

  // The search always refines; the toggle sets Window, Show and Schedule
  // aside. Idle when all three are at their widest anyway — nothing to switch
  // off. Group by only arranges, so it is not one of them.
  const filtersIdle = range === "all" && tier === "all" && schedule === "all";
  const setAside = off && !filtersIdle;
  const shown = useMemo(() => {
    const q = term.trim().toLowerCase();
    return rows.filter((r) => {
      if (
        q &&
        ![r.log_date, r.kitchenCode, scheduleLabel(r.schedule), r.generatedByName ?? "", r.note ?? ""]
          .join(" ")
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      if (setAside) return true;
      if (tier === "open" && r.status !== "open") return false;
      if (tier === "today" && r.log_date !== today) return false;
      if (tier === "complete" && r.status !== "complete") return false;
      if (schedule === "none" && r.schedule !== null) return false;
      if (schedule !== "all" && schedule !== "none" && r.schedule !== schedule) return false;
      return true;
    });
  }, [rows, tier, schedule, term, today, setAside]);

  const visible = useMemo(() => {
    const value = (r: BatchLogRow): string | number => {
      switch (sort.key) {
        case "date": return r.log_date;
        case "location": return r.kitchenCode;
        case "schedule": return scheduleLabel(r.schedule);
        case "status": return r.status;
        case "batches": return r.batches;
        case "done": return r.batches === 0 ? -1 : r.done / r.batches;
        case "generated": return r.generatedByName ?? "";
        case "printed": return r.printed_at ?? "";
        default: return r.log_date;
      }
    };
    const dir = sort.dir === "asc" ? 1 : -1;
    const groupOf = grouping === "none" ? null : GROUP_KEY[grouping];
    return [...shown].sort((a, b) => {
      if (groupOf) {
        const ag = groupOf(a), bg = groupOf(b);
        // Dates band newest first, like the schedules list: an ascending band
        // would put last month at the top of the screen.
        // SORTING BY THE COLUMN YOU ARE GROUPED BY TURNS THE BANDS OVER
        // (Mark, 2026-09-09, of the schedules list, which had this same bug and
        // the same cause). Inside a band every row shares the grouped value, so
        // the within-run comparison below is a NO-OP and a hardcoded lead means
        // the arrow moves nothing at all. Both groupings have a same-named sort
        // key, so `grouping === sort.key` is exactly "you are sorting by what
        // you are grouped by"; otherwise the group keeps its own lead —
        // ascending, except by DATE, where "most recent first" is what anybody
        // means.
        if (ag !== bg) {
          const lead = grouping === sort.key ? dir : grouping === "date" ? -1 : 1;
          return (ag < bg ? -1 : 1) * lead;
        }
      }
      const av = value(a), bv = value(b);
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return a.kitchenCode < b.kitchenCode ? -1 : 1;
    });
  }, [shown, sort, grouping]);

  usePublishRecordSet(
    "/batch-logs",
    visible.map((r) => ({ id: r.id, href: `/batch-logs/${r.id}` }))
  );

  const columns: DataColumn<BatchLogRow>[] = [
    {
      key: "date",
      label: "Date",
      width: 150,
      pinned: true,
      sortValue: (r) => r.log_date,
      render: (r) => (
        <Link href={`/batch-logs/${r.id}`} className="font-medium hover:underline">
          {batchDate(r.log_date)}
        </Link>
      ),
    },
    {
      key: "location",
      label: "Location",
      width: 110,
      sortValue: (r) => r.kitchenCode,
      render: (r) => <span className="font-medium">{r.kitchenCode}</span>,
    },
    {
      key: "schedule",
      label: "Schedule",
      width: 120,
      sortValue: (r) => scheduleLabel(r.schedule),
      render: (r) =>
        r.schedule ? (
          <span>{scheduleLabel(r.schedule)}</span>
        ) : (
          // A FileMaker log: every schedule on one day, before logs had one.
          <span className="text-faint">—</span>
        ),
    },
    {
      key: "batches",
      label: "Batches",
      width: 100,
      align: "right",
      sortValue: (r) => r.batches,
      render: (r) => <span className="tabular-nums text-muted">{r.batches}</span>,
    },
    {
      key: "done",
      label: "Done",
      width: 130,
      align: "right",
      sortValue: (r) => (r.batches === 0 ? -1 : r.done / r.batches),
      // How far through the day is. Yellow while there is work left — worth an
      // eye, never wrong; a log with batches outstanding is the normal state of
      // one somebody is working.
      render: (r) => {
        if (r.batches === 0) return <span className="text-faint">—</span>;
        const left = r.batches - r.done;
        return (
          <span
            className={`tabular-nums ${left > 0 ? "text-mark" : "text-muted"}`}
            title={left > 0 ? `${left} still to make` : "Everything on this log is done"}
          >
            {r.done} of {r.batches}
          </span>
        );
      },
    },
    {
      key: "status",
      label: "Status",
      width: 120,
      sortValue: (r) => r.status,
      render: (r) =>
        r.status === "complete" ? (
          <span className={`${READ_ONLY_VALUE} text-muted`}>Complete</span>
        ) : (
          <span className={`${READ_ONLY_VALUE}`}>Open</span>
        ),
    },
    {
      key: "generated",
      label: "Generated by",
      width: 160,
      sortValue: (r) => r.generatedByName ?? "",
      hideWhenCompact: true,
      render: (r) =>
        r.generatedByName ? (
          <span className="text-muted">{r.generatedByName}</span>
        ) : (
          <span className="text-faint">—</span>
        ),
    },
    {
      key: "printed",
      label: "Printed",
      width: 130,
      sortValue: (r) => r.printed_at ?? "",
      hideWhenCompact: true,
      render: (r) =>
        r.printed_at ? (
          <span className="text-muted">{r.printed_at.slice(0, 10)}</span>
        ) : (
          <span className="text-faint">—</span>
        ),
    },
    {
      key: "note",
      label: "Note",
      width: 220,
      wrap: true,
      sortValue: (r) => r.note ?? "",
      hideWhenCompact: true,
      render: (r) =>
        r.note ? <span>{r.note}</span> : <span className="text-faint">—</span>,
    },
    // THE ROW'S OWN COMMANDS, all the way right (Mark, 2026-11-09): Preview
    // Batch Log… today. Unlabelled, so it stays out of the Columns menu and
    // holds its slot through a drag — a control column, not a field, as on
    // `/elements`. Offered to everybody: previewing writes nothing.
    {
      key: "actions",
      label: "",
      width: 60,
      align: "right",
      render: (r) => (
        <BatchLogRowMenu
          logId={r.id}
          name={`${r.kitchenCode} ${batchDate(r.log_date)}`}
          printedOn={today}
        />
      ),
    },
  ];

  const group: DataGroup<BatchLogRow> | undefined =
    grouping === "none" ? undefined : { label: GROUP_LABEL[grouping] };

  return (
    <div className="space-y-4">
      <PageHeading
        title="Batch Logs"
        code={locationCode}
        visible={visible.length}
        total={rows.length}
        noun="logs"
        action={action}
      />

      {/* THE FILTER ROW, left-aligned: search · window · show · schedule · group by.
          The two TabPickers became captioned `PickList`s (Mark, 2026-09-10),
          the purchasing lists' conversion — the counts ride as hints, and
          `fit` sizes each trigger to its widest option. The search is the one
          control with no natural width, so it flexes; `fullWidth` is
          load-bearing, since `TextInput`'s wrapper shrink-wraps. `items-end`
          sits the uncaptioned search on the line of the captioned fields. */}
      <div className="flex flex-wrap items-end gap-4">
        <TextInput
          value={term}
          onValueChange={setTerm}
          aria-label="Search date, kitchen or note"
          clearLabel="Clear the search"
          search
          icon={<SearchGlyph />}
        />

        {/* A NAVIGATION, not local state — the rows it wants do not exist on
            the client yet (the order guide's day strip, for the same reason).
            `w-52`, the purchasing lists' measured width now the face carries a
            two-digit year. */}
        {/* The filter toggle, flush against the search box and the first
            filter it governs (`-ml-4` takes back the row's gap). */}
        <div className="-ml-4 flex items-end">
          <FilterToggle
            on={!off}
            idle={filtersIdle}
            onToggle={() => switchFilters(!off)}
          />
          <div className={setAside ? PAUSED : undefined}>
            <ControlField label="Window">
              <div className="w-52">
                <RangePicker
                  value={batchLogWindowBounds(range, today)}
                  onChange={changeWindow}
                  presets={BATCH_LOG_PRESETS}
                  today={today}
                  ariaLabel="How far back to look"
                  placeholder="All time"
                />
              </div>
            </ControlField>
          </div>
        </div>

        <div className={setAside ? PAUSED : undefined}>
          <ControlField label="Show">
            <PickList
              ariaLabel="Which logs"
              variant="field"
              value={tier}
              repick
              onPick={(next) => pickTier(next as Tier)}
              options={[
                { value: "open", label: "Open", hint: String(counts.open) },
                { value: "today", label: "Today", hint: String(counts.today) },
                { value: "complete", label: "Complete", hint: String(counts.complete) },
                { value: "all", label: "All", hint: String(counts.all) },
              ]}
              fit
            />
          </ControlField>
        </div>

        <div className={setAside ? PAUSED : undefined}>
          <ControlField label="Schedule">
            <PickList
              ariaLabel="Which schedule"
              variant="field"
              value={schedule}
              repick
              onPick={(next) => pickSchedule(next || "all")}
              options={[
                { value: "all", label: "All", hint: String(rows.length) },
                ...SCHEDULE_CLASSES.map((value) => ({
                  value,
                  label: scheduleLabel(value),
                  hint: String(scheduleCount(value)),
                })),
                ...(hasUnscheduled
                  ? [{ value: "none", label: "None", hint: String(scheduleCount(null)) }]
                  : []),
              ]}
              fit
            />
          </ControlField>
        </div>

        <ControlField label="Group by">
          <PickList
            ariaLabel="Group the logs"
            variant="field"
            value={grouping}
            onPick={(next) => setGrouping(next as Grouping)}
            options={[
              { value: "none", label: "None" },
              { value: "date", label: "Date" },
              { value: "location", label: "Location" },
              { value: "schedule", label: "Schedule" },
            ]}
            fit
          />
        </ControlField>
      </div>
      {note}
    <DataTable
      rows={visible}
      columns={columns}
      rowKey={(r) => r.id}
      storageKey="production-batch-log-index"
      compactBelow={1100}
      columnChooser
      group={group}
      sort={sort}
      onSortChange={setSort}
      empty={<p className="text-sm text-muted">No logs match.</p>}
    />
    </div>
  );
}
