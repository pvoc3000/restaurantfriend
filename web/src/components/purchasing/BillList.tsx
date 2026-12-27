"use client";

import { useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { TextInput } from "@/components/ui/TextInput";
import { SearchGlyph } from "@/components/ui/SearchGlyph";
import { PickSet } from "@/components/ui/PickSet";
import { ControlField } from "@/components/ui/ControlField";
import { PickList } from "@/components/ui/PickList";
import { RangePicker } from "@/components/ui/RangePicker";
import { PO_RANGE_PRESETS, poRangeBounds, poRangeFromPicker } from "@/lib/poFilters";
import type { DateRange } from "@/lib/dateRange";
import {
  matchesVendorFilter,
  vendorFilterOptions,
} from "@/lib/vendorFilter";
import { money } from "@/lib/purchaseOrders";
import {
  agingBucket,
  signedTotal,
  sumSignedTotals,
  AGING_LABEL,
  AGING_ORDER,
  BILL_STAGE_CLASS,
  BILL_STAGE_LABEL,
  BILL_STAGE_ORDER,
  billStage,
  type AgingBucket,
} from "@/lib/bills";
import {
  billDetailHref,
  billFiltersToQuery,
  billListHref,
  billStatusFilterLabel,
  matchesBillStatus,
  parseBillFilters,
  serializeBillView,
  BILL_VIEW_COOKIE,
  BILL_KIND_LABEL,
  type AgingFilter,
  type BillKindFilter,
  type BillFilters,
  type BillSortKey,
  type BillStatusFilter,
} from "@/lib/billFilters";
import { urlFilterParams } from "@/lib/filterMenus";
import { makeComparator, type SortValue } from "@/lib/tableSort";
import { withFrom } from "@/lib/breadcrumbs";
import { usePublishRecordSet } from "@/lib/recordSet";
import { DataTable, type DataColumn } from "@/components/catalog/DataTable";
import { createClient } from "@/lib/supabase/client";
import { invokeQbo } from "@/lib/qboClient";
import { ActionMenu, type ActionMenuItem } from "@/components/ui/ActionMenu";
import { SelectionBar } from "@/components/ui/SelectionBar";
import { ATTACHMENT_BUCKET, SIGNED_URL_TTL_SECONDS } from "@/lib/attachments";
import { openWindowNow, showBlob, downloadBlob } from "@/lib/poProcessing";
import { Checkbox } from "@/components/ui/Checkbox";
import { BillBatchActions } from "./BillBatchActions";
import { NewBill } from "./NewBill";
import type { BillListRow } from "@/app/(app)/bills/page";
import { PAUSED } from "@/components/ui/FilterMenus";
import { FilterToggle } from "@/components/ui/FilterToggle";
import { useSearchLoadsAllDates } from "@/lib/searchWindow";

const BILL_WIDTHS_KEY = "rf.bills.columnWidths.v1";

/** When the ordering behind this bill began — the earliest of its purchase
 *  orders' dates, or null when it has none. Sorting, grouping and the cell all
 *  read this one function, so they cannot disagree about which date it is. */
function poDate(i: BillListRow): string | null {
  const dates = i.purchase_orders.map((p) => p.order_date).filter(Boolean) as string[];
  if (dates.length === 0) return null;
  // ISO strings, so a plain comparison is a date comparison — `new Date` here
  // would be UTC midnight and could move the day west of Greenwich.
  return dates.reduce((a, b) => (a < b ? a : b));
}

/** Where a bill has got to, from what is on the row. Derived here rather than
 *  stored — see `billStage`. One call, so the chip, the sort and the search
 *  cannot disagree about which rung a bill is on. */
function stageOf(i: BillListRow) {
  return billStage({
    status: i.status,
    linked: i.qbo_linked,
    qbo_balance: i.qbo_balance,
    qbo_checked_at: i.qbo_checked_at,
  });
}

function sortValue(bill: BillListRow, key: BillSortKey): SortValue {
  switch (key) {
    case "invoice_number":
      return bill.invoice_number;
    case "invoice_date":
      return bill.invoice_date;
    case "due_date":
      return bill.due_date;
    case "vendor":
      return bill.vendors?.name ?? null;
    case "status":
      // THE LADDER, because that is what the chip says. It read
      // `BILL_STATUS_ORDER.indexOf(bill.status)` until 2026-09-02, so
      // after the chip became Open/Approved/Submitted/Paid the column sorted by
      // a vocabulary it no longer displayed — Paid and Submitted tied, since
      // both are `approved` underneath.
      return BILL_STAGE_ORDER.indexOf(stageOf(bill));
    case "po":
      // A set, so it sorts by how MANY orders it touches — there is no single
      // number to order by, and "which one comes first alphabetically" would
      // be an answer about a detail the column only shows part of.
      return bill.purchase_orders.length;
    case "total":
      return signedTotal(bill);
    case "po_date":
      return poDate(bill);
    case "lines":
      return bill.line_count;
  }
  // EXHAUSTIVE, AND THE COMPILER CHECKS IT. This used to fall through to the
  // aging bucket "for the linter's benefit", which meant a sort key added later
  // sorted silently by the wrong thing — `po_date` did exactly that for the
  // ten minutes between adding the column and finding this. A `never` makes the
  // next one a build error instead.
  const unreachable: never = key;
  return unreachable;
}

/**
 * The columns whose runs are worth a band — few values, many rows each.
 *
 * No `invoice_date`, deliberately, and this is where the bill list departs
 * from the PO list: purchase orders are generated in a Monday batch, so a date
 * band there names a real run. Bills arrive one per delivery, all week, so a
 * date band would be a heading above one or two rows.
 *
 * `due_date` bands by BUCKET rather than raw value — the one place a band names
 * something other than its own column. The raw date fails the few-values test
 * and its bucket passes, and because the list is sorted by that same date the
 * buckets come out contiguous, so the band is honest about what it opens.
 */
const GROUP_LABEL: Partial<
  Record<BillSortKey, (i: BillListRow, today: string) => string>
> = {
  status: (i) => BILL_STAGE_LABEL[stageOf(i)],
  vendor: (i) => i.vendors?.name ?? "No vendor",
  due_date: (i, today) => AGING_LABEL[agingBucket(i.due_date, today)],
  // BY THE DATE ITSELF, not a bucket. Ordering here is WEEKLY, so each PO date
  // is one shop's order for that week and the band is the batch — which is the
  // reason to group by it at all.
  po_date: (i) => poDate(i) ?? "No purchase order",
};

/**
 * The bill list — what we owe, and what needs a decision.
 *
 * Where the PO list answers "what did we order", this answers "what do we owe
 * and when", which is why it opens on Open and sorts by due date ascending.
 */
export function BillList({
  bills,
  initialFilters,
  activeLocationCode,
  today,
  capped,
  searchLoaded,
  filtersOffLoaded,
  orgId,
  locationId,
  vendors,
  canEdit,
  canApprove,
}: {
  bills: BillListRow[];
  initialFilters: BillFilters;
  activeLocationCode: string;
  /** The org's calendar day, computed once on the server — see lib/today. */
  today: string;
  capped: boolean;
  /** The term the server searched for — `lib/searchWindow`. */
  searchLoaded: string;
  /** Whether the server loaded every date, the filters being off. */
  filtersOffLoaded: boolean;
  orgId: string;
  locationId: string;
  /** Every ACTIVE vendor, order_type 'none' included — the landlord and the
   *  plumber are the whole reason this screen can create anything. */
  vendors: { id: string; name: string; inactive?: boolean }[];
  canEdit: boolean;
  /** Manager and Owner only — the module's own decision (025). */
  canApprove: boolean;
}) {
  const router = useRouter();
  // Seeded from the ADDRESS BAR where it can be read, and only from the props
  // otherwise — see `urlFilterParams`. A back or forward restore hands this
  // component the props of whatever query the history entry was created with,
  // which after a `replaceState` is not the query it now shows.
  // The props are the fallback PER FIELD — see the PO list for the argument.
  const [filters, setFilters] = useState<BillFilters>(() => {
    const live = urlFilterParams("/bills");
    return live ? parseBillFilters(live, initialFilters) : initialFilters;
  });
  const [checked, setChecked] = useState<Set<string>>(new Set());

  useEffect(() => {
    document.cookie = `${BILL_VIEW_COOKIE}=${serializeBillView(filters)}; path=/; SameSite=Lax`;
  }, [filters]);

  function update(patch: Partial<BillFilters>) {
    const next = { ...filters, ...patch };
    setFilters(next);
    const query = billFiltersToQuery(next);
    window.history.replaceState(null, "", query ? `/bills?${query}` : "/bills");
  }

  /** Choosing a filter is asking for it: the filters come back on. */
  function pick(patch: Partial<BillFilters>) {
    update({ ...patch, filtersOff: false });
  }

  // The date window is a SERVER filter, so it has to re-run the page —
  // router.push rather than replaceState, and setFilters as well, because the
  // push re-renders the server component without remounting this one. Picking
  // one turns the filters back on, and the cookie is written before the push —
  // the PO list's reason: the URL never says "on", so the server reads it there.
  function setRange(picked: DateRange | null) {
    const next = {
      ...filters,
      range: poRangeFromPicker(picked, today),
      filtersOff: false,
    };
    setFilters(next);
    document.cookie = `${BILL_VIEW_COOKIE}=${serializeBillView(next)}; path=/; SameSite=Lax`;
    router.push(billListHref(next));
  }

  // THE FILTER TOGGLE (`ui/FilterToggle`): the search always refines, and the
  // toggle sets Window, Vendors, Due, Status and Type aside — the window on the
  // server, which then loads every date. Idle when all five are at their widest.
  const filtersIdle =
    filters.range === "all" &&
    filters.vendors.length === 0 &&
    filters.aging === "all" &&
    filters.status === "all" &&
    filters.kind === "all";
  const off = filters.filtersOff && !filtersIdle;

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { all: bills.length, unpaid: 0 };
    for (const i of bills) {
      const stage = stageOf(i);
      counts[stage] = (counts[stage] ?? 0) + 1;
      if (matchesBillStatus(stage, "unpaid")) counts.unpaid += 1;
    }
    return counts;
  }, [bills]);

  const creditCount = useMemo(() => bills.filter((i) => i.is_credit).length, [bills]);

  const agingCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const i of bills) {
      const bucket = agingBucket(i.due_date, today);
      counts[bucket] = (counts[bucket] ?? 0) + 1;
    }
    return counts;
  }, [bills, today]);

  /** Everything but the vendor filter — see the PO list for why. */
  const beforeVendor = useMemo(() => {
    const words = filters.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return bills.filter((i) => {
      if (words.length > 0) {
        const haystack = [
          i.invoice_number ?? "",
          i.vendors?.name ?? "",
          i.status,
          ...i.purchase_orders.map((p) => p.po_number),
        ]
          .join(" ")
          .toLowerCase();
        if (!words.every((w) => haystack.includes(w))) return false;
      }
      if (off) return true;
      if (!matchesBillStatus(stageOf(i), filters.status)) return false;
      if (filters.aging !== "all" && agingBucket(i.due_date, today) !== filters.aging) {
        return false;
      }
      if (filters.kind !== "all" && i.is_credit !== (filters.kind === "credit")) return false;
      return true;
    });
  }, [bills, filters.status, filters.aging, filters.kind, filters.q, today, off]);

  const vendorOptions = useMemo(
    () => vendorFilterOptions(beforeVendor.map((i) => i.vendors?.name), filters.vendors),
    [beforeVendor, filters.vendors]
  );

  // The server searches, within the window unless the filters are off — so
  // it is asked again when the term changes (debounced, because the page caps
  // at 500 and the term decides which 500) or the filters switch on or off.
  useSearchLoadsAllDates(
    `${filters.q.trim()}|${filters.filtersOff ? "off" : ""}`,
    `${searchLoaded}|${filtersOffLoaded ? "off" : ""}`,
    () => billListHref(filters)
  );
  const visible = useMemo(
    () =>
      off
        ? beforeVendor
        : beforeVendor.filter((i) => matchesVendorFilter(i.vendors?.name, filters.vendors)),
    [beforeVendor, filters.vendors, off]
  );

  const sorted = useMemo(
    () =>
      [...visible].sort(
        makeComparator<BillListRow>({
          value: (i) => sortValue(i, filters.sort),
          dir: filters.dir,
          // Vendor as the secondary sort whatever the primary is, matching the
          // PO list: a due-date band and a status band are both read vendor by
          // vendor. The bill number is last because it is the closest thing
          // to unique per row, so it makes the whole order deterministic.
          tiebreaks: [
            (i) => i.vendors?.name ?? "",
            (i) => i.invoice_number ?? "",
          ],
        })
      ),
    [visible, filters.sort, filters.dir]
  );

  usePublishRecordSet(
    "/bills",
    useMemo(
      () => sorted.map((i) => ({ id: i.id, href: billDetailHref(i.id, filters) })),
      [sorted, filters]
    )
  );

  // Three figures rather than the PO list's one: a bills list that can't tell
  // you how much is overdue isn't doing its job.
  const windowTotal = useMemo(() => sumSignedTotals(visible), [visible]);
  const openTotal = useMemo(
    () => sumSignedTotals(visible.filter((i) => i.status === "open")),
    [visible]
  );
  const overdueTotal = useMemo(
    () =>
      sumSignedTotals(
        visible.filter(
          (i) => i.status === "open" && agingBucket(i.due_date, today) === "overdue"
        )
      ),
    [visible, today]
  );

  const allVisibleChecked =
    sorted.length > 0 && sorted.every((i) => checked.has(i.id));

  /**
   * TOUCHING THE SELECTION RETIRES THE LAST REPORT, which is what the report's
   * own note always asked for ("cleared as soon as a new selection begins") and
   * used to be implemented as a render guard instead — shown only while NOTHING
   * was ticked. That worked while every command cleared the selection on its
   * way out, and stopped working the moment Documents reported without
   * clearing: its message could never appear. Clearing at the source states the
   * rule once and lets the message render whenever it exists.
   */
  function toggleAllVisible() {
    setBatchReport(null);
    setChecked((prev) => {
      const next = new Set(prev);
      if (allVisibleChecked) sorted.forEach((i) => next.delete(i.id));
      else sorted.forEach((i) => next.add(i.id));
      return next;
    });
  }

  function toggleOne(id: string) {
    setBatchReport(null);
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** What the last bulk command did. Held HERE and not in the component that
   *  ran it: `BillBatchActions` clears the selection on its way out, and a
   *  message owned by something the clearing unmounts is destroyed the instant
   *  it is set — which is exactly what the first real bulk approve did. */
  const [batchReport, setBatchReport] = useState<{
    message: string;
    tone: "done" | "error";
  } | null>(null);
  const [qboBusy, setQboBusy] = useState(false);
  const [qboError, setQboError] = useState<string | null>(null);
  const [scansBusy, startScans] = useTransition();
  const qboSupabase = createClient();

  /** Every command in the menu but New bill and Sync acts on the ticked
   *  rows, so with none ticked those rows are dead — and say why. */
  const nothingTicked = checked.size === 0;

  /**
   * THE SELECTION'S FILED PAPERWORK, AS ONE PDF (Mark, 2026-09-11, asking for
   * Documents ▸ Preview / Download Bills).
   *
   * A VENDOR INVOICE IS A DOCUMENT WE RECEIVE, so there is no bill PDF for
   * this app to render and there must not be one: the real document is the
   * scan the vendor sent, and a generated sheet beside it would be a second
   * answer to "what were we billed" with no original behind it. So Documents
   * means the SCANS — `DocumentsList`'s merge, one screen over, over the
   * attachments this module already files.
   *
   * An bill with nothing filed is SKIPPED AND COUNTED rather than silently
   * absent: "3 of 5 had nothing filed" is the useful half of the answer, and a
   * merge quietly two bills short is worse than one that refused.
   *
   * THE TAB IS OPENED BEFORE ANYTHING IS AWAITED (`openWindowNow`'s rule) —
   * a window opened after an await is silently blocked, and `ActionMenu` runs
   * this inside the click that closes it, so the gesture is still live here.
   */
  function openScans(mode: "open" | "download") {
    const targets = sorted.filter((i) => checked.has(i.id) && i.document_count > 0);
    const empty = checked.size - targets.length;
    if (targets.length === 0) {
      setBatchReport({
        message: "None of those bills has any paperwork filed, so there was nothing to open.",
        tone: "error",
      });
      return;
    }
    const win = mode === "open" ? openWindowNow() : null;
    setBatchReport(null);
    startScans(async () => {
      if (mode === "open" && !win) {
        setBatchReport({
          message: "The browser blocked the new tab. Allow pop-ups for this site, then try again.",
          tone: "error",
        });
        return;
      }
      try {
        const { data, error } = await qboSupabase
          .from("purchase_order_attachments")
          .select("bill_id, storage_path, file_name, content_type")
          .in("bill_id", targets.map((i) => i.id))
          .order("created_at");
        if (error) throw new Error(error.message);

        // In the order the LIST is showing them, each bill's files oldest
        // first — so the merged file reads down the screen rather than in
        // whatever order Postgres answered.
        const byInvoice = new Map<string, { path: string; name: string | null; type: string | null }[]>();
        for (const a of data ?? []) {
          const list = byInvoice.get(a.bill_id as string) ?? [];
          list.push({
            path: a.storage_path as string,
            name: (a.file_name as string | null) ?? null,
            type: (a.content_type as string | null) ?? null,
          });
          byInvoice.set(a.bill_id as string, list);
        }
        const files = targets.flatMap((i) => byInvoice.get(i.id) ?? []);
        const { data: urls } = await qboSupabase.storage
          .from(ATTACHMENT_BUCKET)
          .createSignedUrls(files.map((f) => f.path), SIGNED_URL_TTL_SECONDS);
        const signed = new Map<string, string>();
        for (const u of urls ?? []) if (u.path && u.signedUrl) signed.set(u.path, u.signedUrl);
        const sources = files
          .map((f) => ({ url: signed.get(f.path), fileName: f.name, contentType: f.type }))
          .filter((x): x is { url: string; fileName: string | null; contentType: string | null } => !!x.url);

        if (sources.length === 0) throw new Error("Those files could not be opened. Reload and try again.");

        const { mergeToSinglePdf, mergedFileName } = await import("@/lib/mergeDocuments");
        const result = await mergeToSinglePdf(sources);
        if (result.merged === 0) throw new Error("None of those files could be read.");
        const name = mergedFileName(today, result.merged, "paperwork");
        if (mode === "open") showBlob(win, result.blob, name);
        else downloadBlob(result.blob, name);

        const caveats = [
          empty ? `${empty} of the ${checked.size} had nothing filed` : null,
          result.skipped.length ? `left out: ${result.skipped.join(", ")}` : null,
        ].filter(Boolean);
        if (caveats.length > 0) {
          setBatchReport({
            message: `${result.merged} document${result.merged === 1 ? "" : "s"} in the file — ${caveats.join("; ")}.`,
            tone: "error",
          });
        }
      } catch (e) {
        win?.close();
        setBatchReport({
          message: e instanceof Error ? e.message : "The documents could not be merged.",
          tone: "error",
        });
      }
    });
  }

  /**
   * Ask QuickBooks what these bills' balances are, write them (088), and
   * refresh so the STORED figures land on screen.
   *
   * NO LOCAL PREVIEW ANY MORE (Mark, 2026-09-03: the per-row "paid · as
   * of…" line under the bill number "not necessary"). `refresh_status`'s
   * response used to be held in state so a row could say what QuickBooks
   * *just* answered before the page had re-read it; without that line to
   * feed, there is nothing left to hold — the router refresh below is the
   * only path a checked balance needs to reach the screen.
   *
   * WITHOUT THE REFRESH THE CHIP CANNOT MOVE. The balance was written
   * server-side, so the rows this list is holding are the ones the last
   * render was given — measured: QuickBooks reported "2 of 3 paid" while
   * the tabs still read "Submitted 3", because `billStage` reads the row
   * and the row was stale.
   *
   * Below purchaser+ the write changes nothing (025's policy) and the
   * server says so in `not_stored`, which is the one thing still worth a
   * sentence — the figures on screen are still correct for THIS visit, and
   * a reload would quietly lose them.
   */
  async function checkQuickBooks() {
    setQboBusy(true);
    setQboError(null);
    const { data, message } = await invokeQbo(qboSupabase, { mode: "refresh_status" });
    setQboBusy(false);
    if (message) {
      setQboError(message);
      return;
    }
    if (Number(data?.stored ?? 0) > 0) router.refresh();
    if (Number(data?.not_stored ?? 0) > 0) {
      setQboError(
        `${data!.not_stored} of these could not be saved, so they will be blank again ` +
          `after a reload. Recording what QuickBooks says needs purchaser access.`
      );
    }
  }

  const columns: DataColumn<BillListRow>[] = [
    // THE SELECTION IS FOR EVERY ROLE SINCE 2026-09-11, where it used to need
    // approve (manager+) or delete (`canEdit`) — the two commands the old batch
    // bar held — so that a purchaser, Read Only here per the Page Permissions
    // sheet, was not given boxes to tick with nothing to press.
    //
    // Documents ▸ Preview / Download is what changed it: opening the selection's
    // filed scans is a READ, and this screen is already role-gated, so a reader
    // who may open each bill's paperwork one at a time on its record may
    // certainly open several at once. Withholding the ticks would leave that
    // row permanently dead for the one role most likely to want it.
    {
      key: "select",
      label: "",
      width: 48,
      header: (
        <Checkbox
          checked={allVisibleChecked}
          onChange={toggleAllVisible}
          label="Select all shown"
        />
      ),
      render: (i) => (
        <Checkbox
          checked={checked.has(i.id)}
          onChange={() => toggleOne(i.id)}
          label={`select ${i.invoice_number ?? "bill"}`}
        />
      ),
    },
    {
      key: "invoice_number",
      label: "Invoice",
      pinned: true,
      width: 150,
      sortValue: (i) => i.invoice_number,
      render: (i) => (
        <Link
          href={billDetailHref(i.id, filters)}
          className="text-ink underline decoration-neutral-400 underline-offset-[3px] hover:decoration-neutral-900"
        >
          {/* A rent bill has no number, and saying so beats an em dash you
              can't click. */}
          {i.invoice_number ?? <span className="text-faint">No number</span>}
        </Link>
      ),
    },
    {
      key: "vendor",
      label: "Vendor",
      width: 205,
      sortValue: (i) => i.vendors?.name ?? null,
      render: (i) =>
        i.vendors ? (
          <Link
            href={withFrom(`/vendors/${i.vendors.id}`, {
              href: billListHref(filters),
              label: "Bills",
            })}
            className="text-ink underline decoration-neutral-400 underline-offset-[3px] hover:decoration-neutral-900"
          >
            {i.vendors.name}
          </Link>
        ) : (
          "—"
        ),
    },
    {
      key: "invoice_date",
      label: "Invoiced",
      width: 120,
      sortValue: (i) => i.invoice_date,
      render: (i) => (
        <span className="tabular-nums text-muted">{i.invoice_date ?? "—"}</span>
      ),
    },
    {
      key: "due_date",
      label: "Due",
      width: 120,
      sortValue: (i) => i.due_date,
      render: (i) => {
        // Red only when it's genuinely a problem: an overdue bill nobody has
        // approved. An approved one is someone else's clock.
        const overdue =
          i.status === "open" && agingBucket(i.due_date, today) === "overdue";
        return (
          <span
            className={
              overdue ? "font-semibold tabular-nums text-accent" : "tabular-nums text-muted"
            }
          >
            {i.due_date ?? "—"}
          </span>
        );
      },
    },
    {
      key: "status",
      label: "Status",
      width: 120,
      sortValue: (i) => BILL_STAGE_ORDER.indexOf(stageOf(i)),
      render: (i) => {
        const stage = stageOf(i);
        return (
          <span
            className={`inline-flex h-6 items-center px-2 text-[12px] font-semibold uppercase tracking-[0.12em] ${BILL_STAGE_CLASS[stage]}`}
          >
            {BILL_STAGE_LABEL[stage]}
          </span>
        );
      },
    },
    {
      key: "po",
      label: "PO",
      width: 160,
      sortValue: (i) => i.purchase_orders.length,
      render: (i) => {
        if (i.purchase_orders.length === 0) return <span className="text-faint">—</span>;
        const [first, ...rest] = i.purchase_orders;
        return (
          <span className="text-muted">
            <Link
              href={withFrom(`/purchase-orders/${first.id}`, {
                href: billListHref(filters),
                label: "Bills",
              })}
              className="text-ink underline decoration-neutral-400 underline-offset-[3px] hover:decoration-neutral-900"
            >
              {first.po_number}
            </Link>
            {rest.length > 0 && ` +${rest.length}`}
          </span>
        );
      },
    },
    {
      key: "po_date",
      label: "PO Date",
      width: 120,
      // THE EARLIEST, when an bill covers more than one order — the question
      // this column answers is "when was this ordered", and that is when the
      // ordering began. Measured on the real data: 47 of 50 linked bills
      // carry ONE purchase order, the other 3 carry two a week apart, and in
      // all three the lowest PO NUMBER is also the earliest date, so this
      // agrees with the PO column beside it rather than naming a different
      // document. The `+N` there already says there are more.
      sortValue: (i) => poDate(i),
      render: (i) => {
        const date = poDate(i);
        return (
          <span className="tabular-nums text-muted">{date ?? <span className="text-faint">—</span>}</span>
        );
      },
    },
    {
      key: "total",
      label: "Total",
      width: 135,
      align: "right",
      sortValue: (i) => signedTotal(i),
      render: (i) => (
        // A credit carries its sign and the mark colour: it is money moving the
        // other way, which is worth seeing in a column of amounts owed.
        <span className={i.is_credit ? "font-semibold text-accent" : "text-body"}>
          {money(signedTotal(i))}
        </span>
      ),
    },
    {
      key: "lines",
      label: "Lines",
      width: 80,
      align: "right",
      hideWhenCompact: true,
      sortValue: (i) => i.line_count,
      render: (i) =>
        i.line_count === 0 ? (
          <span className="text-faint">—</span>
        ) : (
          <span className="tabular-nums text-muted">{i.line_count}</span>
        ),
    },
    {
      key: "documents",
      label: "Files",
      width: 80,
      align: "right",
      sortValue: (i) => i.document_count,
      render: (i) =>
        i.document_count === 0 ? (
          <span className="text-faint">—</span>
        ) : (
          <span className="tabular-nums text-muted">{i.document_count}</span>
        ),
    },
  ];

  /**
   * All and Open are always shown even at zero; Approved and Void are dropped
   * when empty. The PO list's argument: "Approved 0" says only that nothing
   * happens to be in that state, where "Open 0" says nothing is outstanding,
   * which is the answer you came for.
   */
  /**
   * An empty stage is DROPPED — a list of every stage this window does not
   * contain says nothing — EXCEPT the one you are currently filtered to, which
   * is always here (2026-09-10, the PO list's rule).
   *
   * The exception is what a collapsed control needs and a row of tabs did not:
   * narrow the window until your chosen stage has no bills and the option
   * would vanish, leaving `PickList` to fall back to the raw column value and
   * render a lowercase "submitted". Kept, the trigger reads "Submitted" and
   * the list reads "Submitted 0" — you filtered to Submitted and this window
   * holds none.
   */
  const statusTabs: BillStatusFilter[] = [
    "all",
    "unpaid",
    "open",
    ...BILL_STAGE_ORDER.filter(
      (s) => s !== "open" && ((statusCounts[s] ?? 0) > 0 || s === filters.status)
    ),
  ];

  /** Same rule — this one has been a `PickList` since 2026-09-08. */
  /**
   * `NewBill` owns its own dialog, so the menu's row has to come FROM it —
   * and a role that cannot create one renders no component at all, hence the
   * empty-row fallback (`OrderCommandMenu`'s `withX` shape).
   */
  const withNewBill = (render: (items: ActionMenuItem[]) => ReactNode) =>
    canEdit ? (
      <NewBill
        orgId={orgId}
        locationId={locationId}
        vendors={vendors}
        today={today}
        // The vendor's id lives on the embed, not as its own column on the row
        // — the duplicate check only ever compares within one vendor, so that
        // is the shape it wants.
        existing={bills.map((i) => ({
          id: i.id,
          vendor_id: i.vendors?.id ?? "",
          invoice_number: i.invoice_number,
          invoice_date: i.invoice_date,
          total: i.total,
          status: i.status,
        }))}
      >
        {(open) =>
          render([
            { label: "New Bill", onSelect: () => open("bill") },
            { label: "New Credit Memo", onSelect: () => open("credit") },
          ])
        }
      </NewBill>
    ) : (
      render([])
    );

  /** THE SELECTION BAR (2026-12-08), pinned under the column labels — the
   *  Actions menu's selection rows from 2026-09-11, in their order. */
  const bar = (batchRows: ActionMenuItem[]) =>
    nothingTicked ? null : (
      <SelectionBar
        count={checked.size}
        noun={["bill", "bills"]}
        onClear={() => setChecked(new Set())}
        items={[
          {
            label: scansBusy ? "Merging…" : "Documents",
            disabled: scansBusy,
            items: [
              { label: "Preview Paperwork", onSelect: () => openScans("open") },
              { label: "Download Paperwork", onSelect: () => openScans("download") },
            ],
          },
          ...batchRows,
        ]}
      />
    );

  const agingTabs: AgingFilter[] = [
    "all",
    ...AGING_ORDER.filter((b) => (agingCounts[b] ?? 0) > 0 || b === filters.aging),
  ];

  return (
    <div className="space-y-4">
      {/* THE IDENTITY ROW: title, the three totals, then the commands at the far
          right (Mark, 2026-09-10: "the bills action buttons should move to
          the identity row too"). `items-start`, so the buttons' top is the
          title's top — the app's rule for a command in the title row. They had
          their own right-aligned strip under this row. */}
      <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
        <div>
          <h1 className="text-[28px] font-bold uppercase leading-tight tracking-[-0.02em]">
            Bills
          </h1>
          <p className="mt-1 text-[12px] uppercase tracking-[0.12em] text-subtle">
            {activeLocationCode} · {visible.length} of {bills.length} bills
          </p>
        </div>
        {/* THE TOTALS RIDE 5px UP so their small-caps labels' INK meets the
            Actions button's border, which is a hard line. `items-start` levels
            BOXES, not ink: measured on the PO list the same day at 4.9px for
            this exact pair of type sizes (12px label, 18px line-height, over a
            36px bordered button). A RELATIVE offset, never a margin — a margin
            is layout and would move the row. */}
        <div className="relative bottom-[5px] ml-auto flex items-end gap-8 text-right">
          <div>
            <div className="text-[12px] uppercase tracking-[0.12em] text-subtle">
              Window total
            </div>
            <div className="text-[22px] font-bold tabular-nums tracking-[-0.01em]">
              {money(windowTotal)}
            </div>
          </div>
          <div>
            <div className="text-[12px] uppercase tracking-[0.12em] text-subtle">
              Open
            </div>
            <div className="text-[22px] font-bold tabular-nums tracking-[-0.01em]">
              {money(openTotal)}
            </div>
          </div>
          <div>
            <div className="text-[12px] uppercase tracking-[0.12em] text-subtle">
              Overdue
            </div>
            <div
              className={`text-[22px] font-bold tabular-nums tracking-[-0.01em] ${
                overdueTotal > 0.005 ? "text-accent" : ""
              }`}
            >
              {money(overdueTotal)}
            </div>
          </div>
        </div>
        {/* ONE "ACTIONS" MENU FOR THE SCREEN (Mark, 2026-09-11), the day after
            the PO list's and to the same shape: New Bill · New Credit Memo ·
            Documents ▸ ·
            Check QuickBooks · Approve · Push to QuickBooks, then a rule, then Delete Selected… and
            Clear Selection. It replaces a Check QuickBooks button, a New
            bill button and a selection bar carrying two more.

            SINCE 2026-12-08 THE SELECTION'S ROWS ARE BACK ON A BAR — pinned
            under the column labels this time (`ui/SelectionBar`), so it is
            on screen wherever you tick — and this menu keeps the three that
            read no selection: New Bill, New Credit Memo, Check QuickBooks.

            THE TWO COMPONENTS THAT OWN THEIR COMMANDS KEEP OWNING THEM —
            `NewBill` its dialog and duplicate warning, `BillBatchActions`
            its confirms, the approval RPC's row count and the document order on
            the delete — and hand their rows out through a render prop, which is
            `OrderCommandMenu`'s arrangement and its reason: those are each a
            lesson paid for once.

            ALWAYS RENDERED AND ALWAYS LIVE, greying only while something runs;
            the ROWS carry the refusals, with their counts in the labels
            ("Approve (0)"), so the menu explains itself where a dead trigger
            could not — the PO list's rule, argued there at length. */}
        {withNewBill((newInvoice) => (
          <ActionMenu
            label={qboBusy ? "Checking…" : "Actions"}
            ariaLabel="Bill actions"
            disabled={qboBusy}
            minWidth={230}
            items={[
              ...newInvoice,
              { label: "Check QuickBooks", onSelect: () => void checkQuickBooks() },
            ]}
          />
        ))}
      </div>

      {/* THE FILTER ROW, in Mark's order (2026-09-08): search · window ·
          vendors · due · status. It was two rows of TabPickers under captions;
          the window is a `RangePicker` and Due and Status are `PickList`s, and
          every one of them is captioned again (2026-09-10) — see
          `ui/ControlField` for why a control that shows ONE value has to name
          its own dimension where a row of tabs did not.

          LEFT-ALIGNED, which it now is by construction rather than by a rule:
          the commands have gone up, so nothing in here is pushed right and the
          flexible search simply fills what the four fields leave. `items-end`
          levels the BOXES, so the uncaptioned search sits on the line of four
          fields that each carry a caption above them. */}
      <div className="flex flex-wrap items-end gap-4">
        {/* THE SEARCH FLEXES, the PO list's arrangement (Mark, 2026-09-10):
            it is the one control here with no natural width, so it takes the
            leftover. `fullWidth` is load-bearing — `TextInput`'s wrapper
            SHRINK-WRAPS, so `w-full` on the input alone resolves against a
            span the input itself sized and the pair settles at ~20
            characters. */}
        <TextInput
          value={filters.q}
          onValueChange={(q) => update({ q })}
          aria-label="Search invoice number, vendor or PO"
          clearLabel="Clear the search"
          search
          icon={<SearchGlyph />}
        />

        {/* The filter toggle, flush against the search box and the window
            (`-ml-4` takes back the row's gap). */}
        <div className="-ml-4 flex items-end">
          <FilterToggle
            on={!filters.filtersOff}
            idle={filtersIdle}
            onToggle={() => update({ filtersOff: !filters.filtersOff })}
          />
          <div className={off ? PAUSED : undefined}>
            <ControlField label="Window">
              {/* `w-52`, measured — see the PO list, whose range cell this is. */}
              <div className="w-52">
                <RangePicker
                  value={poRangeBounds(filters.range, today)}
                  onChange={setRange}
                  presets={PO_RANGE_PRESETS}
                  today={today}
                  ariaLabel="Date window"
                  placeholder="All time"
                />
              </div>
            </ControlField>
          </div>
        </div>

        <div className={off ? PAUSED : undefined}>
          <ControlField label="Vendors">
            <PickSet
              options={vendorOptions}
              value={filters.vendors}
              onChange={(vendors) => pick({ vendors })}
              allLabel="All vendors"
              noun="vendors"
              label="Which vendors to show"
              className="max-w-[16rem]"
              minWidth={240}
            />
          </ControlField>
        </div>

        {/* Due, as a list rather than a row of tabs (Mark, 2026-09-08). The
            counts ride as HINTS, which is where the tabs carried them. */}
        <div className={off ? PAUSED : undefined}>
          <ControlField label="Due">
            <PickList
              ariaLabel="Due"
              variant="field"
              value={filters.aging}
              repick
              onPick={(aging) => pick({ aging: aging as AgingFilter })}
              options={agingTabs.map((b) => ({
                value: b,
                label: b === "all" ? "Any due date" : AGING_LABEL[b as AgingBucket],
                hint: String(b === "all" ? bills.length : agingCounts[b] ?? 0),
              }))}
              fit          />
          </ControlField>
        </div>

        {/* A LIST RATHER THAN A ROW OF TABS (Mark, 2026-09-10) — the fourth
            time, after `/bills`' own Due, the order guide's tier and
            grouping, and the PO list's status. Here it was the widest thing in
            the row by a distance: **478px** with five stages and their counts,
            against 160 as a list, and that 478 was the whole reason this row
            could not be one line at any width. */}
        <div className={off ? PAUSED : undefined}>
          <ControlField label="Status">
            <PickList
              ariaLabel="Status"
              variant="field"
              value={filters.status}
              repick
              onPick={(status) => pick({ status: status as BillStatusFilter })}
              options={statusTabs.map((s) => ({
                value: s,
                label: billStatusFilterLabel(s),
                hint: String(statusCounts[s] ?? 0),
              }))}
              fit          />
          </ControlField>
        </div>

        <div className={off ? PAUSED : undefined}>
          <ControlField label="Type">
            <PickList
              ariaLabel="Type"
              variant="field"
              value={filters.kind}
              repick
              onPick={(kind) => pick({ kind: kind as BillKindFilter })}
              options={(["all", "bill", "credit"] as const).map((k) => ({
                value: k,
                label: BILL_KIND_LABEL[k],
                hint: String(
                  k === "all"
                    ? bills.length
                    : k === "credit"
                      ? creditCount
                      : bills.length - creditCount
                ),
              }))}
              fit
            />
          </ControlField>
        </div>

      </div>

      {capped && (
        <p className="border border-ink bg-mark-fill px-4 py-3 text-sm text-ink">
          {filtersOffLoaded
            ? "Showing the 500 most recent bills across every date — refine the search or switch the filters back on."
            : "Showing the 500 most recent bills in this window — narrow the window to see everything in it."}
        </p>
      )}

      {/* WHAT THE LAST COMMAND DID, and a failed QuickBooks check, both in the
          BAND SLOT beside the capped notice — the PO list's placement, reached
          the same way: the selection bar they used to sit in or beside is gone
          (Mark, 2026-09-11). Same frame and fill as that notice; RED type where
          something went wrong, ink where it merely reports.

          THE REPORT IS CLEARED BY TOUCHING THE SELECTION (see `toggleOne`), so
          it can never be read as being about rows ticked since — which is why
          it renders whenever it exists, including while the rows it describes
          are still ticked, as Documents leaves them. */}
      {qboError && (
        <p className="border border-ink bg-mark-fill px-4 py-3 text-sm text-accent">{qboError}</p>
      )}
      {batchReport && (
        <p
          className={`border border-ink bg-mark-fill px-4 py-3 text-sm ${
            batchReport.tone === "error" ? "text-accent" : "text-ink"
          }`}
        >
          {batchReport.message}
        </p>
      )}

      {/* `BillBatchActions` WRAPS THE TABLE so its push-progress dialog is
          drawn outside the pinned bar — inside it, the dialog would sit in a
          sticky header cell's stacking context, under the masthead. */}
      <BillBatchActions
        selected={sorted.filter((i) => checked.has(i.id))}
        orgId={orgId}
        canEdit={canEdit}
        canApprove={canApprove}
        onReport={(message, tone) => {
          setBatchReport({ message, tone });
          setChecked(new Set());
        }}
      >
        {(batchRows) => (
          <DataTable
            pinnedBar={bar(batchRows)}
            rows={sorted}
            columns={columns}
            rowKey={(i) => i.id}
            // Eleven columns summing to 1338, the width the PO list's own columns
            // were tuned to. Tax and Freight came off on 2026-09-02 and PO Date
            // took part of what they left; the compact set drops Lines.
            compactBelow={1280}
            storageKey={BILL_WIDTHS_KEY}
            columnChooser
            sort={{ key: filters.sort, dir: filters.dir }}
            onSortChange={(next) =>
              update({ sort: next.key as BillSortKey, dir: next.dir })
            }
            group={
              GROUP_LABEL[filters.sort]
                ? { label: (i: BillListRow) => GROUP_LABEL[filters.sort]!(i, today) }
                : undefined
            }
            empty={
              <p className="text-sm text-muted">
                {filtersOffLoaded ? "No bills match the search." : "No bills in this window."}
              </p>
            }
          />
        )}
      </BillBatchActions>
    </div>
  );
}
