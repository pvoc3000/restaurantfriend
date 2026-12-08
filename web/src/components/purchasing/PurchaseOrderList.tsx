"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { markPurchaseOrdersReceived } from "@/lib/poStatus";
import {
  matchesVendorFilter,
  vendorFilterOptions,
} from "@/lib/vendorFilter";
import { TextInput } from "@/components/ui/TextInput";
import { SearchGlyph } from "@/components/ui/SearchGlyph";
import { ControlField } from "@/components/ui/ControlField";
import { PickSet } from "@/components/ui/PickSet";
import { RangePicker } from "@/components/ui/RangePicker";
import type { DateRange } from "@/lib/dateRange";
import {
  downloadBlob,
  fetchPoDocData,
  openWindowNow,
  showBlob,
  SENT_VIA_FOR_ORDER_TYPE,
} from "@/lib/poProcessing";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { NewPurchaseOrder } from "./NewPurchaseOrder";
import { confirmAndDeletePurchaseOrders } from "./deletePurchaseOrders";
import {
  money,
  PO_STATUS_CLASS,
  PO_STATUS_LABEL,
  PO_STATUS_ORDER,
  poDocumentFileName,
  type PoStatus,
} from "@/lib/purchaseOrders";
import {
  parsePoFilters,
  poDetailHref,
  poFiltersToQuery,
  poListHref,
  serializePoView,
  PO_VIEW_COOKIE,
  PO_RANGE_PRESETS,
  poRangeBounds,
  poRangeFromPicker,
  type PoFilters,
  type PoSortKey,
} from "@/lib/poFilters";
import { urlFilterParams } from "@/lib/filterMenus";
import { makeComparator, type SortValue } from "@/lib/tableSort";
import { withFrom } from "@/lib/breadcrumbs";
import { usePublishRecordSet } from "@/lib/recordSet";
import { DataTable, type DataColumn } from "@/components/catalog/DataTable";
import { SelectionBar } from "@/components/ui/SelectionBar";
import { Checkbox } from "@/components/ui/Checkbox";
import { RowMenu } from "@/components/ui/RowMenu";
import type { PoListRow } from "@/app/(app)/purchase-orders/page";
import { BUTTON_CLASS } from "@/components/ui/buttons";
import { confirmDialog, splitConfirmMessage } from "@/lib/confirm";
import { PAUSED } from "@/components/ui/FilterMenus";
import { FilterToggle } from "@/components/ui/FilterToggle";
import { useSearchLoadsAllDates } from "@/lib/searchWindow";

// Widths and hidden columns share this key — one table, one identity.
const PO_WIDTHS_KEY = "rf.purchaseOrders.columnWidths.v2";

function sortValue(po: PoListRow, key: PoSortKey): SortValue {
  switch (key) {
    case "po_number":
      return po.po_number;
    case "order_date":
      return po.order_date;
    case "vendor":
      return po.vendors?.name ?? null;
    case "status":
      return PO_STATUS_ORDER.indexOf(po.status);
    case "lines":
      return po.line_count;
    case "total":
      return po.ordered_total;
  }
}

/**
 * The columns that band their runs when the list is sorted by them (Mark,
 * 2026-08-02) — the ordering day, the vendor, the state.
 *
 * Not the others, and the test is the same one everywhere: a band is worth its
 * row when the column has few values and many rows each. `po_number` is unique
 * per row, and `lines` and `total` are figures — banding either would put a
 * heading above nearly every order. A date passes because ordering happens in
 * batches, so a day's band is a day's run of POs.
 */
const GROUP_LABEL: Partial<Record<PoSortKey, (po: PoListRow) => string>> = {
  order_date: (po) => po.order_date,
  vendor: (po) => po.vendors?.name ?? "No vendor",
  status: (po) => PO_STATUS_LABEL[po.status],
};

/**
 * The PO list — the Monday workflow surface (spec §4.8): status at a glance,
 * a totals row, and selection for the batch operations that follow once PDF
 * generation exists.
 */
export function PurchaseOrderList({
  orders,
  initialFilters,
  today,
  activeLocationCode,
  capped,
  searchLoaded,
  filtersOffLoaded,
  editable,
  orgId,
  locationId,
}: {
  /** For creating a purchase order — org_id is not null and RLS checks it. */
  orgId: string;
  locationId: string;
  orders: PoListRow[];
  initialFilters: PoFilters;
  /** The org's calendar day — what the presets and the window resolve on. */
  today: string;
  activeLocationCode: string;
  capped: boolean;
  /** The term the server searched for — `lib/searchWindow`. */
  searchLoaded: string;
  /** Whether the server loaded every date, the filters being off. */
  filtersOffLoaded: boolean;
  /**
   * The Page Permissions sheet's cell for /purchase-orders (2026-09-04). A
   * supervisor is Read Only there, and this list had never taken a role at
   * all — "RLS is the gate" — so they were offered the selection column, the
   * batch bar and a row's Delete, each of which then changed zero rows and
   * said so. False hides the three; Preview and Download stay, being reads.
   */
  editable: boolean;
}) {
  const router = useRouter();
  const supabase = createClient();
  // Seeded from the ADDRESS BAR where it can be read, and only from the props
  // otherwise — see `urlFilterParams`. A back or forward restore hands this
  // component the props of whatever query the history entry was created with,
  // which after a `replaceState` is not the query it now shows.
  // The props are the fallback PER FIELD, so a URL that pins only `?status=draft`
  // still keeps the remembered sort the server folded in.
  const [filters, setFilters] = useState<PoFilters>(() => {
    const live = urlFilterParams("/purchase-orders");
    return live ? parsePoFilters(live, initialFilters) : initialFilters;
  });
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [batchBusy, setBatchBusy] = useState<string | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);

  /**
   * Remember the view for the rest of the browser session. The URL alone
   * can't do it: the menu's link is a bare `/purchase-orders`, so coming back
   * through it dropped the sort and filters every time (Mark, 2026-07-27).
   * Same session cookie the order guide uses, written from an effect for the
   * same reason — a cookie write in the component body is a modification of
   * outside state, which the lint rejects. signOut deletes it.
   */
  useEffect(() => {
    document.cookie = `${PO_VIEW_COOKIE}=${serializePoView(filters)}; path=/; SameSite=Lax`;
  }, [filters]);

  function update(patch: Partial<PoFilters>) {
    const next = { ...filters, ...patch };
    setFilters(next);
    const query = poFiltersToQuery(next);
    window.history.replaceState(
      null,
      "",
      query ? `/purchase-orders?${query}` : "/purchase-orders"
    );
  }

  /** Choosing a filter is asking for it: the filters come back on. */
  function pick(patch: Partial<PoFilters>) {
    update({ ...patch, filtersOff: false });
  }

  // The date window is a server filter, so changing it must re-run the page —
  // router.push, not the replaceState the other filters use. setFilters as
  // well as pushing: the push re-renders the server component but does NOT
  // remount this one, so state seeded from props would otherwise keep showing
  // the old window on the chips. Picking one turns the filters back on, and
  // the cookie is written HERE, before the push: the URL never says "on", so
  // the server falls back to the cookie, which the effect above would only
  // update after the request had left.
  function setRange(picked: DateRange | null) {
    const next = {
      ...filters,
      range: poRangeFromPicker(picked, today),
      filtersOff: false,
    };
    setFilters(next);
    document.cookie = `${PO_VIEW_COOKIE}=${serializePoView(next)}; path=/; SameSite=Lax`;
    router.push(poListHref(next));
  }

  // THE FILTER TOGGLE (`ui/FilterToggle`): the search always refines, and the
  // toggle sets Window, Vendors and Status aside — the window on the server,
  // which then loads every date. Idle when all three are at their widest.
  const filtersIdle =
    filters.range === "all" && filters.status.length === 0 && filters.vendors.length === 0;
  const off = filters.filtersOff && !filtersIdle;

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const po of orders) counts[po.status] = (counts[po.status] ?? 0) + 1;
    return counts;
  }, [orders]);

  /**
   * Everything but the vendor filter — what the vendor picker's options and
   * counts are drawn from, so they are conditioned on the other controls and
   * never on themselves (lib/filterMenus' rule).
   */
  const beforeVendor = useMemo(() => {
    const words = filters.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return orders.filter((po) => {
      if (words.length > 0) {
        const haystack = `${po.po_number} ${po.vendors?.name ?? ""} ${po.status}`.toLowerCase();
        if (!words.every((w) => haystack.includes(w))) return false;
      }
      // A set; empty means every status.
      return off || filters.status.length === 0 || filters.status.includes(po.status);
    });
  }, [orders, filters.status, filters.q, off]);

  const vendorOptions = useMemo(
    () => vendorFilterOptions(beforeVendor.map((po) => po.vendors?.name), filters.vendors),
    [beforeVendor, filters.vendors]
  );

  // The server searches, within the window unless the filters are off — so
  // it is asked again when the term changes (debounced, because the page caps
  // at 500 and the term decides which 500) or the filters switch on or off.
  useSearchLoadsAllDates(
    `${filters.q.trim()}|${filters.filtersOff ? "off" : ""}`,
    `${searchLoaded}|${filtersOffLoaded ? "off" : ""}`,
    () => poListHref(filters)
  );
  const visible = useMemo(
    () =>
      off
        ? beforeVendor
        : beforeVendor.filter((po) => matchesVendorFilter(po.vendors?.name, filters.vendors)),
    [beforeVendor, filters.vendors, off]
  );

  const sorted = useMemo(
    () =>
      [...visible].sort(
        makeComparator<PoListRow>({
          value: (po) => sortValue(po, filters.sort),
          dir: filters.dir,
          // VENDOR IS THE SECONDARY SORT, whatever the primary is (Mark,
          // 2026-08-03): Ordered then vendor, Status then vendor. A day's
          // orders and a status's orders are both read vendor by vendor, so
          // the run under each band arrives in the order you'd read it out.
          //
          // No need to special-case sorting BY vendor — equal primaries there
          // are the same vendor, so this returns 0 and falls through to the PO
          // number, which stays the last word because it is unique per row and
          // so makes the whole order deterministic.
          tiebreaks: [(po) => po.vendors?.name ?? "", (po) => po.po_number],
        })
      ),
    [visible, filters.sort, filters.dir]
  );

  // The found set, for the record book on PO detail (lib/recordSet).
  usePublishRecordSet(
    "/purchase-orders",
    useMemo(
      () => sorted.map((po) => ({ id: po.id, href: poDetailHref(po.id, filters) })),
      [sorted, filters]
    )
  );

  const pageTotal = useMemo(
    () => visible.reduce((sum, po) => sum + po.ordered_total, 0),
    [visible]
  );
  const pageReceivedTotal = useMemo(
    () => visible.reduce((sum, po) => sum + po.received_total, 0),
    [visible]
  );

  function toggleOne(id: string) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const selectedDrafts = useMemo(
    () => orders.filter((po) => checked.has(po.id) && po.status === "draft"),
    [orders, checked]
  );

  // Receivable = anything not already received, and not closed or void — those
  // two are inert states you'd have to leave deliberately. Drafts count because
  // an order placed by phone never passes through "sent", and a delivery
  // arriving against one is a real Friday.
  const selectedReceivable = useMemo(
    () =>
      orders.filter(
        (po) => checked.has(po.id) && (po.status === "draft" || po.status === "sent")
      ),
    [orders, checked]
  );

  // Closeable = received. Deliberately narrower than the receivable set: a
  // draft or a sent order hasn't arrived yet, so there is nothing to have
  // finished with. PO detail offers Close on `sent` too, because there you're
  // looking at the one order and can see that it landed.
  const selectedCloseable = useMemo(
    () => orders.filter((po) => checked.has(po.id) && po.status === "received"),
    [orders, checked]
  );

  /**
   * Close the selection — the end of an order's life. Like the per-order close,
   * the confirm NAMES what's unresolved across the batch and then lets it
   * through; see closeReadiness. Line-level caveats aren't available here (the
   * list carries totals, not lines), so it reports the two facts it does have:
   * a short received total, and missing paperwork.
   */
  async function batchClose() {
    const short = selectedCloseable.filter(
      (po) => po.received_total < po.ordered_total - 0.005
    ).length;
    const unfiled = selectedCloseable.filter((po) => po.attachment_count === 0).length;
    const caveats = [
      short > 0 && `${short} received less than ${short === 1 ? "it" : "they"} ordered`,
      unfiled > 0 && `${unfiled} ${unfiled === 1 ? "has" : "have"} no paperwork attached`,
    ].filter(Boolean);
    const message =
      `Close ${selectedCloseable.length} order${selectedCloseable.length === 1 ? "" : "s"}?` +
      (caveats.length > 0 ? `\n\nStill unresolved:\n· ${caveats.join("\n· ")}` : "") +
      "\n\nClosed means done being worked on; you can reopen from the status menu.";
    if (!(await confirmDialog({ ...splitConfirmMessage(message), confirmLabel: "Close orders" }))) return;

    setBatchBusy("closed");
    setBatchError(null);
    try {
      const { error } = await supabase
        .from("purchase_orders")
        .update({ status: "closed" })
        .in(
          "id",
          selectedCloseable.map((po) => po.id)
        );
      if (error) throw new Error(error.message);
      setChecked(new Set());
      router.refresh();
    } catch (e) {
      setBatchError(e instanceof Error ? e.message : String(e));
    } finally {
      setBatchBusy(null);
    }
  }

  /**
   * One PDF for the whole selection — a page run per PO (spec §4.8's batch
   * preview / shopping-list modes), either OPENED for reading and printing or
   * DOWNLOADED under a name that says which orders are in it.
   *
   * Two verbs, because a preview tab cannot be named (Mark, 2026-08-27): the
   * tab is navigated to a `blob:` URL, whose path is a UUID and which carries
   * no `Content-Disposition`, so saving from the browser's own PDF viewer
   * yields `8f3c….pdf`. `a.download` is the only lever, and `downloadBlob` is
   * the only place that pulls it — see `ProcessPo.downloadPdf`.
   */
  async function batchPdf(kind: "po" | "shopping", mode: "open" | "download") {
    await renderPoPdf(kind, mode, [...checked]);
  }

  /**
   * The renderer both doors share — the selection bar, and a single row's own
   * ⋯ menu. `ids` is the only difference between them, and it is a parameter
   * rather than a second copy of this because the popup rule below is the kind
   * of thing that gets remembered in one place and forgotten in the other.
   */
  async function renderPoPdf(
    kind: "po" | "shopping",
    mode: "open" | "download",
    ids: string[]
  ) {
    if (ids.length === 0) return;
    // Opened before any await, while the click gesture still counts — a popup
    // opened after async work is silently blocked. `ActionMenu` and `RowMenu`
    // both run `onSelect` inside the click that closes them, so this is still
    // inside the gesture from either door.
    const win = mode === "open" ? openWindowNow() : null;
    setBatchBusy(`${kind}:${mode}`);
    setBatchError(null);
    try {
      const [{ pdf }, docs, { org, pos }] = await Promise.all([
        import("@react-pdf/renderer"),
        import("./pdf/PoPdfDocs"),
        fetchPoDocData(supabase, ids),
      ]);
      pos.sort((a, b) => a.po_number.localeCompare(b.po_number, undefined, { numeric: true }));
      const Doc = kind === "po" ? docs.PoPdf : docs.ShoppingListPdf;
      const blob = await pdf(<Doc pos={pos} org={org} />).toBlob();
      const name = poDocumentFileName(kind, pos.map((p) => p.po_number));
      if (mode === "open") showBlob(win, blob, name);
      else downloadBlob(blob, name);
    } catch (e) {
      win?.close();
      setBatchError(e instanceof Error ? e.message : String(e));
    } finally {
      setBatchBusy(null);
    }
  }

  /**
   * Delete orders, PO lines cascading with them. ONE implementation behind BOTH
   * doors — the selection bar and a row's own ⋯ menu — because the thing that
   * matters here is the confirm, and two copies of it would drift into
   * disagreeing about what deleting a sent order costs.
   *
   * Drafts are the expected case; anything already sent or received is order
   * HISTORY (and feeds "last ordered"), so the confirm names those separately
   * before anything irreversible happens. A single order is named outright,
   * since from a row menu "1 purchase order" is a worse answer to "which one?"
   * than the number on the row you just pressed.
   */
  // The confirm and the row-count-checked delete are `confirmAndDeletePurchaseOrders`,
  // shared with PO detail's Delete Purchase Order… (2026-09-14).
  async function deleteOrders(selected: PoListRow[]): Promise<boolean> {
    setBatchError(null);
    setBatchBusy("delete");
    try {
      const result = await confirmAndDeletePurchaseOrders(supabase, selected);
      if (result === "cancelled") return false;
      if (result !== "deleted") {
        setBatchError(result.error);
        return false;
      }
      setChecked(new Set());
      return true;
    } finally {
      setBatchBusy(null);
    }
  }

  /** The selection bar's door onto `deleteOrders`. */
  async function batchDelete() {
    if (await deleteOrders(orders.filter((po) => checked.has(po.id)))) router.refresh();
  }

  /**
   * Delete ONE order, from its own row menu.
   *
   * The selection bar could already do this and the row could not, so removing
   * a single order meant ticking it, reading a bar written for a batch, and
   * remembering to untick. It goes through `deleteOrders` with the batch, which
   * is what keeps the two confirms from drifting into disagreeing about what
   * deleting a sent order costs.
   */
  async function deleteOne(po: PoListRow) {
    setBatchError(null);
    if (await deleteOrders([po])) router.refresh();
  }

  /** Drafts only — sent_via comes from each vendor's order type. */
  async function batchMarkSent() {
    setBatchBusy("sent");
    setBatchError(null);
    try {
      const byVia = new Map<string, string[]>();
      for (const po of selectedDrafts) {
        const via = SENT_VIA_FOR_ORDER_TYPE[po.vendors?.order_type ?? "none"] ?? "print";
        byVia.set(via, [...(byVia.get(via) ?? []), po.id]);
      }
      for (const [via, ids] of byVia) {
        const { error } = await supabase
          .from("purchase_orders")
          .update({ status: "sent", sent_via: via })
          .in("id", ids);
        if (error) throw new Error(error.message);
      }
      setChecked(new Set());
      router.refresh();
    } catch (e) {
      setBatchError(e instanceof Error ? e.message : String(e));
    } finally {
      setBatchBusy(null);
    }
  }

  /**
   * Mark the selection received — the Friday counterpart to Mark sent. The
   * write is `markPurchaseOrdersReceived`, shared with PO detail's Mark PO ▸
   * Received; why it fills quantities, and only empty ones, is there.
   */
  async function batchMarkReceived() {
    setBatchBusy("received");
    setBatchError(null);
    const { error } = await markPurchaseOrdersReceived(
      supabase,
      selectedReceivable.map((po) => po.id)
    );
    setBatchBusy(null);
    if (error) return setBatchError(error);
    setChecked(new Set());
    router.refresh();
  }

  const allVisibleChecked =
    sorted.length > 0 && sorted.every((po) => checked.has(po.id));

  function toggleAllVisible() {
    setChecked((prev) => {
      const next = new Set(prev);
      if (allVisibleChecked) sorted.forEach((po) => next.delete(po.id));
      else sorted.forEach((po) => next.add(po.id));
      return next;
    });
  }

  const columns: DataColumn<PoListRow>[] = [
    ...(editable ? [{
      key: "select",
      label: "",
      width: 48,
      // The header cell carries the select-all, which is where every list in
      // the app puts it (Mark, 2026-07-31: "make it like Inventory. that's how
      // they all should be"). No visible label — a checkbox at the head of a
      // column of checkboxes has already said what it does. See
      // DataColumn.header.
      header: (
        <Checkbox
          checked={allVisibleChecked}
          onChange={toggleAllVisible}
          label="Select all shown"
        />
      ),
      render: (po) => (
        <Checkbox
          checked={checked.has(po.id)}
          onChange={() => toggleOne(po.id)}
          label={`select ${po.po_number}`}
        />
      ),
    } satisfies DataColumn<PoListRow>] : []),
    {
      key: "po_number",
      label: "PO number",
      pinned: true,
      // 170 → 155. See the note on the table's storageKey: the eleven columns
      // summed to 1393 against 1344 of content, so this list was the one that
      // couldn't have sticky column labels. A PO number is short and fixed
      // ("DF01-1043"), so this is the cheapest 15px in the row.
      width: 155,
      sortValue: (po) => po.po_number,
      render: (po) => (
        <Link
          href={poDetailHref(po.id, filters)}
          className="text-ink underline decoration-neutral-400 underline-offset-[3px] hover:decoration-neutral-900"
        >
          {po.po_number}
        </Link>
      ),
    },
    {
      key: "order_date",
      label: "Ordered",
      width: 130,
      sortValue: (po) => po.order_date,
      render: (po) => <span className="tabular-nums text-muted">{po.order_date}</span>,
    },
    {
      key: "vendor",
      label: "Vendor",
      // 240 → 210. The widest column and the one with the most slack: the
      // longest vendor name in the catalog is "Trinity Oil & Grease Recycling",
      // which truncated at 240 as well.
      width: 181,
      sortValue: (po) => po.vendors?.name ?? null,
      render: (po) =>
        po.vendors ? (
          <Link
            href={withFrom(`/vendors/${po.vendors.id}`, {
              href: poListHref(filters),
              label: "POs",
            })}
            className="text-ink underline decoration-neutral-400 underline-offset-[3px] hover:decoration-neutral-900"
          >
            {po.vendors.name}
          </Link>
        ) : (
          "—"
        ),
    },
    {
      key: "status",
      label: "Status",
      width: 130,
      sortValue: (po) => PO_STATUS_ORDER.indexOf(po.status),
      render: (po) => (
        <span
          className={`inline-flex h-6 items-center px-2 text-[12px] font-semibold uppercase tracking-[0.12em] ${PO_STATUS_CLASS[po.status]}`}
        >
          {PO_STATUS_LABEL[po.status]}
        </span>
      ),
    },
    {
      key: "sent_via",
      label: "Sent via",
      // 120 → 110. The values are one short word — gmail, resend, phone.
      width: 103,
      hideWhenCompact: true,
      sortValue: (po) => po.sent_via,
      render: (po) => <span className="text-muted">{po.sent_via ?? "—"}</span>,
    },
    {
      key: "delivery_date",
      label: "Delivery",
      width: 130,
      sortValue: (po) => po.delivery_date,
      render: (po) => (
        <span className="tabular-nums text-muted">{po.delivery_date ?? "—"}</span>
      ),
    },
    {
      key: "lines",
      label: "Lines",
      width: 78,
      hideWhenCompact: true,
      align: "right",
      sortValue: (po) => po.line_count,
      render: (po) => <span className="text-muted">{po.line_count}</span>,
    },
    {
      key: "total",
      label: "Ordered",
      width: 117,
      align: "right",
      sortValue: (po) => po.ordered_total,
      render: (po) => <span className="text-body">{money(po.ordered_total)}</span>,
    },
    {
      key: "received_total",
      label: "Received",
      width: 121,
      align: "right",
      sortValue: (po) => po.received_total,
      render: (po) => (
        <span
          className={
            // A received total short of what was ordered is the signal worth
            // catching on this screen.
            po.status === "received" && po.received_total < po.ordered_total - 0.005
              ? "font-semibold text-accent"
              : "text-muted"
          }
        >
          {money(po.received_total)}
        </span>
      ),
    },
    // The paperwork, as a count (migration 018). Narrow on purpose — the only
    // question this column answers on a Friday is "which delivery still has
    // nothing filed", and a dash answers it.
    {
      key: "attachments",
      label: "Files",
      width: 75,
      align: "right",
      sortValue: (po) => po.attachment_count,
      render: (po) =>
        po.attachment_count === 0 ? (
          <span className="text-faint">—</span>
        ) : (
          <span className="tabular-nums text-muted">{po.attachment_count}</span>
        ),
    },
    // The row's own commands. Unlabelled and last, so it stays out of the
    // Columns menu — it is a control rather than a field.
    //
    // 58, and every pixel of it was MEASURED rather than chosen. Widths are
    // WEIGHTS, so what a column resolves to depends on the table's total: at
    // 1280 (the tight case — `compactBelow` has not fired yet) a weight of 50
    // is a 42px cell holding a 36px button, and `TasksScreen`'s 50 works only
    // because that table's total is smaller.
    //
    // The total stays at the 1338 the storageKey note tuned this table to,
    // which is what keeps every column NOT named here at exactly the pixels it
    // had before — the factor does not move. The 58 was paid for out of
    // measured slack at 1280: Lines and Files had 21px and 22px spare (their
    // content is one or two digits and their own LABEL is the binding
    // constraint, so that slack is structural rather than a fact about
    // today's data), the two money columns 17px and 13px, Sent via 8px, and
    // the rest came from Vendor, whose cells are proper nouns where an
    // ellipsis is idiomatic. Nothing was taken from Status, which had ZERO
    // spare — "RECEIVED" fills its chip exactly — or from the two DATE
    // columns, which had 2px and are the thing you read this list for.
    //
    // Delete is offered only to a Write role (`editable`); Preview and
    // Download are reads and stay for everyone who can open the list.
    // `deleteOrders` still checks its own row count, so a stale session's
    // refusal is a sentence rather than a silent success.
    {
      key: "menu",
      label: "",
      width: 70,
      render: (po) => (
        <RowMenu
          label={`Commands for ${po.po_number}`}
          items={[
            {
              label: "Preview purchase order",
              hint: "Opens for reading or printing",
              disabled: batchBusy !== null,
              onSelect: () => void renderPoPdf("po", "open", [po.id]),
            },
            {
              // The FILENAME as the hint, which is what the command bar's own
              // download items do: a preview tab cannot be named (its blob URL
              // is a UUID), so the name is the whole difference between the two
              // verbs and is worth showing before you press one.
              label: "Download purchase order",
              hint: poDocumentFileName("po", [po.po_number]),
              disabled: batchBusy !== null,
              onSelect: () => void renderPoPdf("po", "download", [po.id]),
            },
            ...(editable
              ? [
                  {
                    label: "Delete purchase order",
                    hint:
                      po.status === "draft"
                        ? "and its lines"
                        : `it is ${po.status} — this erases order history`,
                    danger: true,
                    onSelect: () => void deleteOne(po),
                  },
                ]
              : []),
          ]}
        />
      ),
    },
  ];

  /**
   * All · Open · then whichever raw statuses are actually represented.
   *
   * The two roll-ups are ALWAYS shown, where an empty raw status is dropped,
   * and the difference is what a zero means. "Draft 0" says only that no order
   * happens to be in that state right now; "Open 0" says nothing is
   * outstanding, which is the answer you came to the screen for. A standing
   * view should be able to tell you it's empty.
   *
   * Open sits second because it's the working list — everything after it is a
   * way of narrowing that, and All is the archive.
   */
  /**
   * The two roll-ups, then whichever raw statuses are worth offering.
   *
   * An empty raw status is DROPPED — "Draft 0" says only that nothing is in
   * that state right now, where "Open 0" says nothing is outstanding, which is
   * the answer you came for — EXCEPT the one you are currently filtered to.
   * That one is always here (2026-09-10), because the control has to be able
   * to say what the list is showing: narrow the window until your chosen
   * status has no orders and the option would otherwise vanish, leaving
   * `PickList` to fall back to the raw column value and render a lowercase
   * "received". With it kept, the trigger reads "Received" and the list reads
   * "Received 0", which is the true and useful sentence — you filtered to
   * Received and this window holds none.
   */
  // A SET since 2026-09-14 (Mark): one option per status that has orders in
  // this window, plus any already chosen, so a ticked status can always be
  // unticked. The two roll-ups are gone — "Open" is draft, sent and received
  // ticked together, and nothing ticked is All.
  const statusOptions = PO_STATUS_ORDER.filter(
    (s) => (statusCounts[s] ?? 0) > 0 || filters.status.includes(s)
  ).map((s) => ({
    value: s,
    label: PO_STATUS_LABEL[s],
    hint: String(statusCounts[s] ?? 0),
  }));

  /**
   * What the Actions button says while it is working. Each of the six commands
   * used to be its own button carrying its own word ("Saving…", "Receiving…");
   * with one trigger there is one place left to say it, and saying WHICH is
   * worth more than a generic "Working…" when the answer to "did my click land"
   * differs between a 200ms status write and a thirty-order PDF render.
   *
   * `batchPdf` keys its busy state `"<kind>:<mode>"`, which is why the document
   * case is tested by the colon rather than by listing four spellings.
   */
  /** Every command here acts on the ticked rows, so with none ticked every row
   *  is dead — and says why, which a greyed trigger could not. */
  const nothingTicked = checked.size === 0;

  const batchBusyLabel =
    batchBusy === null
      ? null
      : batchBusy === "sent"
        ? "Saving…"
        : batchBusy === "received"
          ? "Receiving…"
          : batchBusy === "closed"
            ? "Closing…"
            : batchBusy === "delete"
              ? "Deleting…"
              : "Rendering…";

  return (
    <div className="space-y-4">
      {/* TOPS ALIGNED, not baselines (Mark, 2026-09-11): the title block, the
          window total and the Actions button all start on one line, which is
          `PageHeading`'s own `items-start` rule reaching the two headers that
          keep their own markup because they carry a total. */}
      <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
        <div>
          <h1 className="text-[28px] font-bold uppercase leading-tight tracking-[-0.02em]">
            Purchase Orders
          </h1>
          <p className="mt-1 text-[12px] uppercase tracking-[0.12em] text-subtle">
            {activeLocationCode} · {visible.length} of {orders.length} orders
          </p>
        </div>
        {/* The window total as a Statistic: small-caps label over the figure.
            `items-start` LEVELS BOXES, NOT INK — the top half of the 2026-08-31
            lesson that gave the guide's last-purchase label its
            `relative bottom-[2.75px]`. A line box carries half-leading above
            the cap, so with every box top at 96 the 12px label's CAP started at
            100.9 while the Actions button's border — a hard line — started at
            96, and Mark read the total as "a few pixels low". Measured at
            4.9px across four font fallbacks and confirmed from the metrics
            (18px line-height over 12px = 3px half-leading, baseline 109.5, cap
            ~0.72em), so it rides 5px up.

            A RELATIVE OFFSET, not a margin: a margin is layout and would move
            the row. RE-MEASURE if the label's size or line-height moves, or if
            the button stops being the thing beside it. */}
        <div className="relative bottom-[5px] ml-auto text-right">
          <div className="text-[12px] uppercase tracking-[0.12em] text-subtle">
            Ordered total
          </div>
          <div className="text-[22px] font-bold tabular-nums tracking-[-0.01em]">
            {money(pageTotal)}
          </div>
        </div>
        {/* What arrived, over the same visible rows (Mark, 2026-10-07). No
            `ml-auto` of its own — the ordered total's pushes the pair right. */}
        <div className="relative bottom-[5px] text-right">
          <div className="text-[12px] uppercase tracking-[0.12em] text-subtle">
            Received total
          </div>
          <div className="text-[22px] font-bold tabular-nums tracking-[-0.01em]">
            {money(pageReceivedTotal)}
          </div>
        </div>

        {/* THE ACTIONS MENU, BESIDE THE WINDOW TOTAL AND TOP-ALIGNED (Mark,
            2026-09-11). It held the selection's commands as well — Mark ▸,
            Documents ▸, Delete, Clear Selection — until 2026-12-08, when they
            moved to the bar pinned under the column labels
            (`ui/SelectionBar`), so what you can do with ticked rows is on
            screen the moment you tick one. New Purchase Order… stays here.

            `ml-auto` on the total pushes the pair to the right margin, and
            the row's `items-start` puts both their tops on the title's own
            line. */}
        {editable && (
          <NewPurchaseOrder orgId={orgId} locationId={locationId} today={today}>
          {(openNewPo) => (
          <ActionMenu
            label="Actions"
            ariaLabel="Purchase order actions"
            triggerClassName={BUTTON_CLASS}
            minWidth={220}
            items={[
              // The one row that does not read the selection (Mark,
              // 2026-09-14), and since 2026-12-08 the only one: the rest are on
              // the selection bar pinned under the column labels.
              { label: "New Purchase Order…", onSelect: openNewPo },
            ]}
          />
          )}
          </NewPurchaseOrder>
        )}
      </div>

      {/* ONE ROW, CAPTIONED (Mark, 2026-09-10: "caption the filter row
          elements like we did the order guide", and "make the search bar flex
          width so we can get everything on one row on a tablet").

          THE SEARCH BOX IS WHAT FLEXES, which is what makes the single row a
          rule rather than a hope: it is the one control here with no natural
          width — the range is as wide as two dates, the pickers as wide as
          their vocabularies — so giving it the leftover is the only
          arrangement that fits every window without a breakpoint. `fullWidth`
          is load-bearing: `TextInput`'s wrapper SHRINK-WRAPS, so a `w-full` on
          the input alone resolves against a span the input itself sized and
          the pair settles at ~20 characters.

          `items-end` levels the BOXES, so the uncaptioned search sits on the
          line of three fields that each carry a caption above them.

          MEASURED: one row at 1440, 1280, 1024 and **820 — the portrait iPad
          this is read on** — with the search giving up 853 → 233px as the
          window closes, nothing clipped and no horizontal overflow. It wraps
          at 768, and a 12rem floor does not rescue it: the three fields plus
          their gaps are 524px of a 705px row once the scrollbar is counted,
          so the search would have to drop to 176 to fit, which is a cramped
          box bought with the width the window ISN'T. */}
      <div className="flex flex-wrap items-end gap-4">
        <TextInput
          value={filters.q}
          onValueChange={(q) => update({ q })}
          aria-label="Search PO number or vendor"
          clearLabel="Clear the search"
          search
          icon={<SearchGlyph />}
        />

        {/* The window, straight after the search (Mark, 2026-09-08: "search
            box, rangepicker, vendor picklist, tabpicker"). It was a row of six
            tabs pushed to the right edge; the picker's presets ARE those six,
            and the calendar is what the tabs could never offer. */}
        {/* `w-52` since the face lost half its year (2026-09-10) — a picked
            range is the widest thing this control ever says, and
            "09/01/26 – 09/10/26" is 136.1px of ink where the four-digit
            version needed the 256px this cell used to have. MEASURED rather
            than guessed: 192 clipped it by 11, because the trigger gives 16px
            back to the clear button and the face `truncate`s in silence. */}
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

        {/* A SET, not a one-of-N: "BakeMark and Chefs Warehouse" is the
            question this list is asked, and eighty vendors were never going to
            be a row of tabs. It sits with the controls that NARROW the list,
            and the picker grows its own find box past eight options. */}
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

        {/* A LIST RATHER THAN A ROW OF TABS (Mark, 2026-09-10), which is the
            conversion `/bills` made for its Due tabs and the order guide
            made for its tier and grouping. Same reason each time: a tab row
            spends its width whether or not you are looking at it, and this row
            already carries a search box, a range and a vendor set.

            THE COUNTS RIDE AS HINTS, which is where the tabs carried them.
            What it costs is the count of the status you are ON at rest; what
            it buys is that all of them are still one tap away.

            NO FIND BOX, which needs no asking for: `PickList` grows one past
            eight options or with `allowNew`, and `statusTabs` is at most seven
            — the two roll-ups plus whichever raw statuses are non-empty.

            AND THE CHOSEN STATUS IS ALWAYS IN THE LIST — see `statusTabs`,
            where keeping it is what makes the trigger read "Received" rather
            than the raw column value on a window that holds none. */}
        <div className={off ? PAUSED : undefined}>
          <ControlField label="Status">
            <PickSet
              options={statusOptions}
              value={filters.status}
              onChange={(next) => pick({ status: next as PoStatus[] })}
              allLabel="All"
              noun="statuses"
              label="Which statuses to show"
              minWidth={200}
            />
          </ControlField>
        </div>
      </div>

      {/* A BATCH'S ERROR, IN THE BAND SLOT (Mark, 2026-09-11: "batcherror could
          go in the yellow area"). It used to sit in the selection bar, which is
          gone, and it was the one thing in there that was not a restatement of
          the ticks. Same frame and fill as the capped notice below it — one
          band dress per screen — with RED type, because a failed write is
          something WRONG where that one is merely worth your eye. Red on
          yellow-200 is 4.62:1, which passes AA; the shift report's blockers box
          is the same pairing. Above the capped notice, being the more urgent of
          the two, and both can stand at once. */}
      {batchError && (
        <p className="border border-ink bg-mark-fill px-4 py-3 text-sm text-accent">
          {batchError}
        </p>
      )}

      {capped && (
        <p className="border border-ink bg-mark-fill px-4 py-3 text-sm text-ink">
          {filtersOffLoaded
            ? "Showing the 500 most recent orders across every date — refine the search or switch the filters back on."
            : "Showing the 500 most recent orders in this window — narrow the window to see everything in it."}
        </p>
      )}


      <DataTable
        rows={sorted}
        columns={columns}
        rowKey={(po) => po.id}
        // v2 (2026-07-31): the eleven columns summed to 1393px against 1344 of
        // content at a 1440 window, so this list had a horizontal scrollbar —
        // and, once column labels started sticking, was the ONE list that
        // couldn't have them (a sticky cell inside an overflow-x container pins
        // to that container, not the page; see lib/tableHead). PO number,
        // Vendor and Sent via gave up 15, 30 and 10, which brings the row to
        // 1338 and fits. The key had to move with them or anyone who had ever
        // dragged a column would keep the old total and keep the scrollbar.
        // Sheds Sent via and Lines below xl (Mark, 2026-07-31). Eleven
        // columns is too many to read on a tablet; the table fits either way
        // now that the columns are proportional.
        compactBelow={1280}
        storageKey={PO_WIDTHS_KEY}
        columnChooser
        sort={{ key: filters.sort, dir: filters.dir }}
        onSortChange={(next) =>
          update({ sort: next.key as PoSortKey, dir: next.dir })
        }
        // Bands on the three columns whose runs are worth naming (Mark,
        // 2026-08-02): the ordering day, the vendor, the state. This list sorts
        // through the URL, so the caller decides — see DataGroup. Ordering
        // happens in batches, so a date band is a day's run of POs; the other
        // two are small vocabularies by construction.
        // A VOID order is GREY — EVERY WORD OF IT (Mark, 2026-08-27, twice:
        // "all the text in a purchase order list row should be faint"). It is
        // the treatment six catalog lists give an inactive row, and `isPoOpen`
        // has called void "inert" since it was written without anything on
        // screen saying so. Not `line-through` as well: a cancelled special
        // order gets that because it was called OFF, where a void PO was never
        // an order.
        //
        // `text-faint` alone reaches only the cells that state no colour of
        // their own, which on this row is four of eleven — the two links are
        // `text-ink` and the dates, Received and Files are `text-muted`, and a
        // child's own colour beats an inherited one whatever the stylesheet
        // order says (this is specificity, not Tailwind's ordering rule). So
        // the descendant variant, which is a real selector and outranks them:
        // `[&_*]:text-faint` is (0,1,1) against a plain utility's (0,1,0), so
        // it wins with no `!important` and nothing has to be restated at six
        // call sites — a twelfth column added next month is faint for free.
        //
        // It reaches the status chip too, which already reads `text-faint` for
        // void (PO_STATUS_CLASS), so that word is unchanged; the chip's border
        // and fill are untouched, being background and border rather than
        // colour. The links keep their underline — greying text you can still
        // click reads as disabled, and the underline is what says it isn't.
        rowClassName={(po) =>
          po.status === "void" ? "text-faint [&_*]:text-faint" : ""
        }
        group={GROUP_LABEL[filters.sort] ? { label: GROUP_LABEL[filters.sort]! } : undefined}
        empty={
          <p className="text-sm text-muted">
            {filtersOffLoaded ? "No orders match the search." : "No orders in this window."}
          </p>
        }
        // THE SELECTION BAR, pinned under the column labels (2026-12-08): the
        // Actions menu's selection rows from 2026-09-11, Mark ▸ and Documents ▸
        // still submenus, as small menus of their own. The busy word rides on
        // the button whose command is running.
        pinnedBar={
          editable && !nothingTicked ? (
            <SelectionBar
              count={checked.size}
              noun={["order", "orders"]}
              onClear={() => setChecked(new Set())}
              items={[
                {
                  label:
                    batchBusy === "sent" || batchBusy === "received" || batchBusy === "closed"
                      ? batchBusyLabel!
                      : "Mark",
                  disabled: batchBusy !== null,
                  items: [
                    {
                      label: `Sent (${selectedDrafts.length})`,
                      disabled: selectedDrafts.length === 0,
                      onSelect: batchMarkSent,
                    },
                    {
                      label: `Received (${selectedReceivable.length})`,
                      disabled: selectedReceivable.length === 0,
                      onSelect: batchMarkReceived,
                    },
                    {
                      label: `Closed (${selectedCloseable.length})`,
                      disabled: selectedCloseable.length === 0,
                      onSelect: batchClose,
                    },
                  ],
                },
                {
                  label: batchBusy?.includes(":") ? batchBusyLabel! : "Documents",
                  disabled: batchBusy !== null,
                  items: [
                    { label: "Preview POs", onSelect: () => void batchPdf("po", "open") },
                    { label: "Download POs", onSelect: () => void batchPdf("po", "download") },
                    {
                      label: "Preview Shopping Lists",
                      onSelect: () => void batchPdf("shopping", "open"),
                    },
                    {
                      label: "Download Shopping Lists",
                      onSelect: () => void batchPdf("shopping", "download"),
                    },
                  ],
                },
                {
                  label: batchBusy === "delete" ? "Deleting…" : "Delete",
                  danger: true,
                  disabled: batchBusy !== null,
                  onSelect: batchDelete,
                },
              ]}
            />
          ) : null
        }
      />
    </div>
  );
}
