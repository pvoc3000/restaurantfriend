"use client";

import { useMemo, useState, type ComponentProps } from "react";
import { useRouter } from "next/navigation";
import { PageHeading } from "@/components/ui/PageHeading";
import Link from "next/link";
import { DataTable, type DataColumn, type DataGroup } from "@/components/catalog/DataTable";
import type { SortDir } from "@/lib/tableSort";
import { PickList } from "@/components/ui/PickList";
import { RangePicker } from "@/components/ui/RangePicker";
import { inRange, type DateRange, type RangePresetSpec } from "@/lib/dateRange";
import { daysAfter, daysBefore } from "@/lib/today";
import { ControlField } from "@/components/ui/ControlField";
import { TextInput } from "@/components/ui/TextInput";
import { SearchGlyph } from "@/components/ui/SearchGlyph";
import { Checkbox } from "@/components/ui/Checkbox";
import { PickSet, type PickSetOption } from "@/components/ui/PickSet";
import { usePublishRecordSet } from "@/lib/recordSet";
import {
  packetDate,
  plansInForce,
  SCHEDULE_WINDOW_DAYS,
  sortSchedules,
  type ScheduleGrouping,
  scheduleSourceLabel,
  type SchedulePlan,
} from "@/lib/productionSchedule";
import { ScheduleLocationCell } from "@/components/production/ScheduleLocationCell";
import { PrintPacket, type PacketOrder } from "@/components/production/PrintPacket";
import { ordersForNights } from "@/lib/specialOrderSchedule";
import { GenerateSchedules } from "@/components/production/GenerateSchedules";
import { ActionMenu, type ActionMenuItem } from "@/components/ui/ActionMenu";
import { SelectionBar } from "@/components/ui/SelectionBar";
import { deleteSchedules, deleteSchedulesMessage } from "@/components/production/scheduleWrites";
import { createClient } from "@/lib/supabase/client";
import { confirmDialog, splitConfirmMessage } from "@/lib/confirm";
import { PAUSED } from "@/components/ui/FilterMenus";
import { FilterToggle } from "@/components/ui/FilterToggle";

export type ScheduleRow = {
  id: string;
  schedule_date: string;
  sellsCode: string;
  kitchenCode: string;
  source: string;
  /** `source`, with a special order told apart from a standing order's day —
   *  what the From filter picks between. */
  origin: ScheduleFrom;
  title: string | null;
  location_id: string;
  kitchen_location_id: string;
  /** The plans it was generated from (173) — what the From column names. */
  plan_ids: string[];
  generatedAt: string | null;
  printedAt: string | null;
  /** The printer's display name, when they still have one. */
  printedBy: string | null;
  regenerations: number;
  note: string | null;
  lineCount: number;
  parTotal: number;
  countedLines: number;
};

/**
 * The Window's buttons (Mark, 2026-09-19: the Show picklist became a
 * RangePicker). UPCOMING is today and the next four weeks, which is the old
 * tier; "All" is no range, which here means the whole loaded window rather than
 * all history — the page never fetches more than that. THIS MONTH and LAST
 * MONTH are why the page loads from the first of last month (Mark,
 * 2026-10-17). No LAST WEEK (the seven days to yesterday): PREVIOUS WEEK, the
 * Mon–Sun week just closed, is the one this screen wants (Mark, 2026-10-17).
 */
const SCHEDULE_PRESETS: readonly RangePresetSpec[] = [
  {
    key: "upcoming",
    label: "Upcoming",
    range: (t: string) => ({ from: t, to: daysAfter(t, SCHEDULE_WINDOW_DAYS) }),
  },
  "today",
  "tomorrow",
  "yesterday",
  "this_week",
  "previous_week",
  // Upcoming's mirror: the four weeks ENDING TODAY, 28 nights with tonight
  // the last (Mark, 2026-10-17: "in practice I would want to include today").
  // Unlike `lib/dateRange`'s Last N Days, which stop at yesterday.
  {
    key: "last_4_weeks",
    label: "Last 4 Weeks",
    range: (t: string) => ({ from: daysBefore(t, SCHEDULE_WINDOW_DAYS - 1), to: t }),
  },
  "this_month",
  "last_month",
  { key: "all", label: "All", range: () => null },
];

export type ScheduleFrom = "plan" | "special_order" | "standing_order" | "manual";

const ORIGIN_OPTIONS: { value: ScheduleFrom; label: string }[] = [
  { value: "plan", label: "Plan" },
  { value: "special_order", label: "Special Order" },
  { value: "standing_order", label: "Standing Order" },
  { value: "manual", label: "By Hand" },
];

/** Re-exported name for the local reads below; `lib/productionSchedule` owns it. */
type Grouping = ScheduleGrouping;

const GROUP_LABEL: Record<Exclude<Grouping, "none">, (r: ScheduleRow) => string> = {
  date: (r) => packetDate(r.schedule_date),
  kitchen: (r) => `Made at ${r.kitchenCode}`,
  sells: (r) => `Sold at ${r.sellsCode}`,
};

/**
 * What the BANDS sort by, which is NOT what they say.
 *
 * A date's label is "SUN 8/9/2026", and ordering a window by that string reads
 * FRI, MON, SAT, SUN, THU — alphabetical, which is not an order anybody wants.
 * It stayed invisible while only one night existed; found on the batch log's
 * own week and fixed in both places at once.
 */
/**
 * The nights, most recent first.
 *
 * The tier that earns its place is UNPRINTED: at closing the question is "what
 * have I generated that nobody has paper for", and that is the one thing the
 * columns can't be scanned for at a glance. It is the PO list's Files column
 * doing the same job.
 *
 * Grouping is the PRIMARY sort with the chosen column sorting WITHIN each run —
 * the 2026-08-05 lesson, because `DataTable` can only band what the ORDER
 * already groups, so passing `sortKey` instead leaves a grouping that silently
 * doesn't band.
 */
/** A ready special order in the page's window — `ordersForNights`' input. */
export type SchedulePacketOrder = PacketOrder & {
  event_date: string | null;
  status: string | null;
  kitchen_location_id: string | null;
  location_id: string | null;
};

export function SchedulesList({
  rows,
  packetOrders,
  plans,
  stampable,
  editable,
  today,
  locations,
  kitchenId,
  generate,
}: {
  rows: ScheduleRow[];
  /**
   * The window's READY special orders (`status = 'order'`). The Print dialog
   * offers the ones made on the checked nights, by the checked nights'
   * kitchens — so a packet printed here carries its kitchen order sheets, as
   * the shift report's does (Mark, 2026-11-29).
   */
  packetOrders: SchedulePacketOrder[];
  /** Every plan, active or not — `plansInForce` decides which are in force. */
  plans: SchedulePlan[];
  /** Supervisor and up — who may print, which STAMPS the night (044). */
  stampable: boolean;
  /**
   * Supervisor and up, per the Page Permissions sheet — who may DELETE a night,
   * and who may re-point one at another shop or kitchen (the two picklists).
   * Separate from `stampable` because the two are different rungs and the bar
   * can legitimately exist for somebody who may print and not delete.
   */
  editable: boolean;
  today: string;
  /** The active shops, in order — the Show filter's Location and Kitchen lists. */
  locations: { id: string; code: string }[];
  /** The working location, which the Show filter starts ticked on as KITCHEN. */
  kitchenId: string | null;
  /**
   * What Generate Schedules needs, when this member may generate (purchaser+)
   * and has a working kitchen — plain data, because the server page cannot
   * hand a client component the menu's functions. Null hides the row.
   */
  generate?: Omit<ComponentProps<typeof GenerateSchedules>, "children"> | null;
}) {
  const router = useRouter();
  const [range, setRange] = useState<DateRange | null>(() => ({
    from: today,
    to: daysAfter(today, SCHEDULE_WINDOW_DAYS),
  }));
  /**
   * THE SHOW FILTER (Mark, 2026-09-19): one set holding three questions —
   * `unprinted`, `loc:<id>` and `kitchen:<id>`. OR within a group, AND across
   * them, and a group with nothing ticked asks nothing, so an empty set is
   * every night loaded. It starts on the working kitchen, which is what this
   * screen showed when that was a scope on the query.
   */
  const [show, setShow] = useState<string[]>(() => (kitchenId ? [`kitchen:${kitchenId}`] : []));
  const [origin, setOrigin] = useState<ScheduleFrom | "all">("all");
  const [grouping, setGrouping] = useState<Grouping>("date");
  const [term, setTerm] = useState("");
  // The filter toggle: off sets Window, Show and From aside, keeping their values.
  const [filtersOff, setFiltersOff] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: string; dir: SortDir }>({ key: "date", dir: "desc" });

  /**
   * SWITCHING THE WORKING SHOP MOVES THE KITCHEN TICK (Mark, 2026-12-06: "when
   * changing working locations … the current found set doesn't change"). The
   * tick above is seeded ONCE, and a location switch re-renders this list
   * without remounting it, so the list went on showing the old kitchen's
   * nights under the new shop's code — the "seed `useState` from server data"
   * trap in docs/conventions.md.
   *
   * Not fixed by KEYING the list on the kitchen, which would also throw away
   * the window, search, sort and grouping; only the kitchen group is about the
   * shop. So the Kitchen ticks become the new shop alone, Location and
   * Unprinted stay as you left them, and the checked nights are dropped —
   * they were picked from the other shop's list. Adjusted DURING RENDER, so
   * the frame that paints is already the new shop's.
   */
  const [seededKitchen, setSeededKitchen] = useState(kitchenId);
  if (seededKitchen !== kitchenId) {
    setSeededKitchen(kitchenId);
    setShow((prev) => [
      ...prev.filter((v) => !v.startsWith("kitchen:")),
      ...(kitchenId ? [`kitchen:${kitchenId}`] : []),
    ]);
    setChecked(new Set());
  }

  const showOptions = useMemo((): PickSetOption[] => {
    const count = (pred: (r: ScheduleRow) => boolean) => String(rows.filter(pred).length);
    return [
      { value: "unprinted", label: "Unprinted Only", hint: count((r) => r.printedAt === null) },
      ...locations.map((l) => ({
        value: `loc:${l.id}`,
        label: l.code,
        group: "Location",
        summary: `Sold at ${l.code}`,
        hint: count((r) => r.location_id === l.id),
      })),
      ...locations.map((l) => ({
        value: `kitchen:${l.id}`,
        label: l.code,
        group: "Kitchen",
        summary: `Made at ${l.code}`,
        hint: count((r) => r.kitchen_location_id === l.id),
      })),
    ];
  }, [rows, locations]);

  const filter = useMemo(() => {
    const ids = (prefix: string) =>
      new Set(show.filter((v) => v.startsWith(prefix)).map((v) => v.slice(prefix.length)));
    return { unprinted: show.includes("unprinted"), shops: ids("loc:"), kitchens: ids("kitchen:") };
  }, [show]);

  // The heading names a kitchen only when the list is exactly one kitchen's.
  const headingCode =
    filter.kitchens.size === 1
      ? locations.find((l) => filter.kitchens.has(l.id))?.code ?? null
      : null;

  // THE FILTER TOGGLE (`ui/FilterToggle`): the search always refines, and the
  // toggle sets Window, Show and From aside — the window is a client filter
  // here, so off reaches every loaded night. Idle when all three are at their
  // widest anyway.
  const filtersIdle = range === null && show.length === 0 && origin === "all";
  const off = filtersOff && !filtersIdle;

  /** Choosing a filter is asking for it: the filters come back on. */
  function pick(apply: () => void) {
    apply();
    setFiltersOff(false);
  }

  const shown = useMemo(() => {
    const q = term.trim().toLowerCase();
    return rows.filter((r) => {
      if (!off) {
        if (range && !inRange(r.schedule_date, range)) return false;
        if (origin !== "all" && r.origin !== origin) return false;
        if (filter.unprinted && r.printedAt !== null) return false;
        if (filter.shops.size > 0 && !filter.shops.has(r.location_id)) return false;
        if (filter.kitchens.size > 0 && !filter.kitchens.has(r.kitchen_location_id)) return false;
      }
      if (!q) return true;
      // Both spellings of the date, because the column shows one and the row
      // stores the other: `packetDate` prints "Thu 8/7/2026" where the column
      // sorts on "2026-08-07". Searching only the stored form meant that typing
      // what is printed in front of you — "Thu", "8/7" — found nothing, which
      // reads as the schedule not being there.
      return [
        r.schedule_date,
        packetDate(r.schedule_date),
        r.sellsCode,
        r.kitchenCode,
        // The From column's own words, through the same function it renders
        // with — so "by hand" finds the ones made by hand. Calling the helper
        // rather than repeating its three cases is what stops the two drifting.
        scheduleSourceLabel(r, plans),
        r.title ?? "",
        r.note ?? "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [rows, plans, range, origin, filter, term, off]);

  // The order lives in `lib/productionSchedule` so it can be fixture-tested —
  // a comparator inside a `useMemo` is exactly where the group-leads bug hid.
  const visible = useMemo(() => sortSchedules(shown, sort, grouping), [shown, sort, grouping]);

  usePublishRecordSet(
    "/schedules",
    visible.map((r) => ({ id: r.id, href: `/schedules/${r.id}` }))
  );

  function toggle(id: string) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /**
   * Delete the ticked nights (Mark, 2026-09-09).
   *
   * The confirm and the write are `scheduleWrites`' — the same pair the
   * record's own Delete goes through, so what is NAMED and the `.select()`
   * row-count check cannot drift between the two doors.
   *
   * It reads the rows out of `rows`, not `visible`: a selection survives a
   * filter change, so a night ticked and then filtered off screen is still
   * going, and the confirm has to be able to count it. `.filter` rather than a
   * lookup per id, because the set is small and the ORDER of the message's
   * facts should follow the list rather than the order things were ticked.
   */
  async function removeChecked() {
    const going = rows.filter((r) => checked.has(r.id));
    if (!going.length) return;
    if (
      !(await confirmDialog({
        ...splitConfirmMessage(deleteSchedulesMessage(going)),
        confirmLabel: going.length === 1 ? "Delete" : `Delete ${going.length}`,
        tone: "danger",
      }))
    ) {
      return;
    }
    setDeleting(true);
    setFailed(null);
    const result = await deleteSchedules(createClient(), going.map((r) => r.id));
    setDeleting(false);
    if ("error" in result) {
      setFailed(result.error);
      return;
    }
    setChecked(new Set());
    router.refresh();
  }

  const allChecked = visible.length > 0 && visible.every((r) => checked.has(r.id));

  const columns: DataColumn<ScheduleRow>[] = [
    // The selection exists for the print bar, and printing STAMPS the night
    // (044's `mark_schedule_printed`, supervisor+) — so a role that cannot
    // stamp gets no boxes: staff are Read Only here per the Page Permissions
    // sheet, and a bar whose only command raises for them is noise.
    ...(stampable ? [{
      key: "select",
      label: "",
      width: 56,
      pinned: true,
      header: (
        <Checkbox
          checked={allChecked}
          onChange={() =>
            setChecked(allChecked ? new Set() : new Set(visible.map((r) => r.id)))
          }
          label="Select every schedule shown"
        />
      ),
      render: (r) => (
        <Checkbox
          checked={checked.has(r.id)}
          onChange={() => toggle(r.id)}
          label={`Select ${r.schedule_date} ${r.sellsCode}`}
        />
      ),
    } satisfies DataColumn<ScheduleRow>] : []),
    {
      key: "date",
      label: "Date",
      width: 140,
      pinned: true,
      sortValue: (r) => r.schedule_date,
      render: (r) => (
        <Link href={`/schedules/${r.id}`} className="font-medium hover:underline">
          {packetDate(r.schedule_date)}
        </Link>
      ),
    },
    {
      key: "sells",
      label: "Sells at",
      width: 100,
      sortValue: (r) => r.sellsCode,
      render: (r) =>
        editable ? (
          <ScheduleLocationCell
            scheduleId={r.id}
            column="location_id"
            value={r.location_id}
            code={r.sellsCode}
            locations={locations}
            ariaLabel={`Sells at, ${packetDate(r.schedule_date)}`}
            className="font-medium"
            onError={setFailed}
          />
        ) : (
          <span className="font-medium">{r.sellsCode}</span>
        ),
    },
    {
      key: "kitchen",
      label: "Made at",
      width: 100,
      sortValue: (r) => r.kitchenCode,
      // The column FileMaker could not have. A kitchen that differs from the
      // shop is decision 9's whole point, so it is emphasised; a same-shop one
      // is quiet.
      render: (r) =>
        editable ? (
          <ScheduleLocationCell
            scheduleId={r.id}
            column="kitchen_location_id"
            value={r.kitchen_location_id}
            code={r.kitchenCode}
            locations={locations}
            ariaLabel={`Made at, ${packetDate(r.schedule_date)} ${r.sellsCode}`}
            className={r.kitchenCode === r.sellsCode ? "text-muted" : "font-medium"}
            onError={setFailed}
          />
        ) : (
          <span className={r.kitchenCode === r.sellsCode ? "text-muted" : "font-medium"}>
            {r.kitchenCode}
          </span>
        ),
    },
    {
      key: "source",
      label: "From",
      width: 210,
      // Sorted by the LABEL, not by `source`: the column shows plan names now,
      // so sorting by the raw value would group every plan schedule together
      // under an order the reader cannot see.
      sortValue: (r) => scheduleSourceLabel(r, plans),
      hideWhenCompact: true,
      render: (r) => {
        // The `title` carries the full list where the label had to summarise —
        // a hover is no use on an iPad, but this is the overflow of a rare
        // multi-plan day rather than something you need in order to work.
        const named = r.source === "plan" ? plansInForce(r, plans) : [];
        return (
          <span
            className="text-muted"
            title={named.length > 2 ? named.map((p) => p.title).join(" + ") : undefined}
          >
            {scheduleSourceLabel(r, plans)}
          </span>
        );
      },
    },
    {
      key: "lines",
      label: "Items",
      width: 90,
      align: "right",
      sortValue: (r) => r.lineCount,
      render: (r) => <span className="tabular-nums text-muted">{r.lineCount}</span>,
    },
    {
      key: "par",
      label: "To make",
      width: 100,
      align: "right",
      sortValue: (r) => r.parTotal,
      render: (r) => <span className="tabular-nums">{r.parTotal.toLocaleString()}</span>,
    },
    {
      key: "counted",
      label: "Counted",
      width: 110,
      align: "right",
      sortValue: (r) => r.countedLines,
      hideWhenCompact: true,
      // Phase 5 fills these. Until then the column reads an em dash, which is
      // the truth rather than a placeholder.
      render: (r) =>
        r.countedLines === 0 ? (
          <span className="text-faint">—</span>
        ) : (
          <span className="tabular-nums text-muted">
            {r.countedLines} of {r.lineCount}
          </span>
        ),
    },
    {
      key: "printed",
      label: "Printed",
      width: 200,
      sortValue: (r) => r.printedAt ?? "",
      render: (r) =>
        r.printedAt ? (
          <span className="text-muted">
            {r.printedAt}
            {r.printedBy ? ` (${r.printedBy})` : ""}
          </span>
        ) : (
          // Yellow: worth an eye, not wrong. A night with no paper in the
          // kitchen is what this list is scanned for.
          <span className="text-mark">not printed</span>
        ),
    },
    {
      key: "regenerated",
      label: "Regenerated",
      width: 120,
      align: "right",
      sortValue: (r) => r.regenerations,
      hideWhenCompact: true,
      render: (r) =>
        r.regenerations ? (
          <span className="tabular-nums text-mark" title="This day was generated more than once">
            {r.regenerations}×
          </span>
        ) : (
          <span className="text-faint">—</span>
        ),
    },
  ];

  // No `sortKey`: the group IS the primary sort above, so every grouping bands
  // whatever column you then sort within it by.
  const group: DataGroup<ScheduleRow> | undefined =
    grouping === "none"
      ? undefined
      : {
          label: GROUP_LABEL[grouping],
          summary: (run) => ({
            lines: <span className="tabular-nums">{run.reduce((n, r) => n + r.lineCount, 0)}</span>,
            par: (
              <span className="tabular-nums">
                {run.reduce((n, r) => n + r.parTotal, 0).toLocaleString()}
              </span>
            ),
          }),
        };

  /**
   * THE ACTIONS MENU (Mark, 2026-09-25: "move 'generate schedules' into an
   * actionmenu, and add an option to print the production packet for the
   * selected schedules") now holds only Generate. Print and Delete went to the
   * selection bar pinned under the column labels on 2026-12-08, where they show
   * the moment a night is ticked — so the "(0)" counts that explained a greyed
   * menu row on an iPad have nothing left to explain.
   *
   * `GenerateSchedules` and `PrintPacket` keep owning their commands — each
   * hands back a row through its `children` and still draws its own dialog.
   */
  const n = checked.size;
  // The checked nights' kitchen order sheets — each night's own date and
  // kitchen, never every date × every kitchen.
  const nightOrders: PacketOrder[] = ordersForNights(
    packetOrders,
    rows
      .filter((r) => checked.has(r.id))
      .map((r) => ({ date: r.schedule_date, kitchenId: r.kitchen_location_id }))
  ).map((o) => ({ id: o.id, number: o.number, title: o.title }));
  // The screen's one command that reads no selection keeps the menu.
  const actions = generate ? (
    <GenerateSchedules {...generate}>
      {(generateRow) => (
        <ActionMenu
          label="Actions"
          ariaLabel="Actions for schedules"
          minWidth={240}
          items={[generateRow]}
        />
      )}
    </GenerateSchedules>
  ) : null;
  // THE SELECTION'S COMMANDS, on the bar pinned under the column labels
  // (2026-12-08) rather than in the menu above. The selection column exists
  // only for `stampable` (see `columns`), so the bar does too; Delete
  // additionally needs `editable`, as before.
  const bar = (printRow: ActionMenuItem | null) =>
    n > 0 ? (
      <SelectionBar
        count={n}
        noun={["schedule", "schedules"]}
        onClear={() => setChecked(new Set())}
        items={[
          ...(printRow ? [{ ...printRow, label: "Print Production Packet…" }] : []),
          ...(editable
            ? [
                {
                  label: deleting ? "Deleting…" : "Delete",
                  danger: true,
                  disabled: deleting,
                  onSelect: () => void removeChecked(),
                },
              ]
            : []),
        ]}
      />
    ) : null;
  const table = (printRow: ActionMenuItem | null) => (
    <DataTable
      rows={visible}
      columns={columns}
      rowKey={(r) => r.id}
      storageKey="production-schedules"
      compactBelow={1200}
      columnChooser
      group={group}
      pinnedBar={bar(printRow)}
      empty={<p className="text-sm text-muted">No schedules match these filters.</p>}
      sort={sort}
      onSortChange={setSort}
    />
  );

  return (
    <div className="space-y-4">
      <PageHeading
        title="Schedules"
        code={headingCode}
        visible={visible.length}
        total={rows.length}
        noun="schedules"
        action={actions}
      />
      {failed ? <p className="text-sm text-accent">{failed}</p> : null}

      {/* Its own filter row, above the table — `PlansList`'s change and for its
          reason: in `DataTable`'s `leading` it shared a strip with the columns
          eye and read as part of the table. */}
      <div className="flex flex-wrap items-end gap-4">
        <TextInput
          value={term}
          onValueChange={setTerm}
          aria-label="Search schedules"
          search
          icon={<SearchGlyph />}
        />
        {/* A RANGE rather than a tier list (Mark, 2026-09-19), at the
            purchasing lists' measured `w-52`. Unprinted is not a date, so it
            left the range for the Show set beside it — and now combines with
            any window, where the tier could only mean "unprinted, ever". */}
        <div className="-ml-4 flex items-end">
          {/* The filter toggle, flush against the search box and Window
              (`-ml-4` takes back the row's gap). */}
          <FilterToggle
            on={!filtersOff}
            idle={filtersIdle}
            onToggle={() => setFiltersOff(!filtersOff)}
          />
          <div className={off ? PAUSED : undefined}>
            <ControlField label="Window">
              <div className="w-52">
                <RangePicker
                  value={range}
                  onChange={(next) => pick(() => setRange(next))}
                  presets={SCHEDULE_PRESETS}
                  today={today}
                  ariaLabel="Which nights"
                  placeholder="All"
                />
              </div>
            </ControlField>
          </div>
        </div>
        <div className={off ? PAUSED : undefined}>
          <ControlField label="Show">
            <PickSet
              options={showOptions}
              value={show}
              onChange={(next) => pick(() => setShow(next))}
              allLabel="All"
              label="Which schedules to show"
              noun="filters"
            />
          </ControlField>
        </div>
        <div className={off ? PAUSED : undefined}>
          <ControlField label="From">
            <PickList
              ariaLabel="Which source the schedules came from"
              variant="field"
              value={origin}
              repick
              onPick={(v) => pick(() => setOrigin(v as ScheduleFrom | "all"))}
              options={[
                { value: "all", label: "All" },
                ...ORIGIN_OPTIONS.map((o) => ({
                  ...o,
                  hint: String(rows.filter((r) => r.origin === o.value).length),
                })),
              ]}
              fit
            />
          </ControlField>
        </div>
        <ControlField label="Group by">
          <PickList
            ariaLabel="Group the schedules"
            variant="field"
            value={grouping}
            onPick={(v) => setGrouping(v as Grouping)}
            options={[
              { value: "date", label: "Date" },
              { value: "kitchen", label: "Kitchen" },
              { value: "sells", label: "Shop" },
              { value: "none", label: "None" },
            ]}
            fit
          />
        </ControlField>
      </div>

      {stampable ? (
        <PrintPacket
          scheduleIds={[...checked]}
          // Always an array, never undefined: the dialog then says "Nothing to
          // print" on a night with none rather than hiding the row, which is
          // `PrintPacket`'s own distinction between "looked" and "not my job".
          specialOrders={nightOrders}
          printedOn={today}
          stampable={stampable}
          onPrinted={() => setChecked(new Set())}
        >
          {(printRow) => table(printRow)}
        </PrintPacket>
      ) : (
        table(null)
      )}

    </div>
  );
}
