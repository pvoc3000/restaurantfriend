import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { getAppSession } from "@/lib/session";
import type { RawSearchParams } from "@/lib/itemFilters";
import {
  parsePoFilters,
  parsePoView,
  poRangeBounds,
  PO_VIEW_COOKIE,
} from "@/lib/poFilters";
import { serverTimeZone, todayInTimeZone } from "@/lib/today";
import type { PoStatus } from "@/lib/purchaseOrders";
import { PurchaseOrderList } from "@/components/purchasing/PurchaseOrderList";
import { canEditPage } from "@/lib/pageAccess";
import { searchWords } from "@/lib/searchQuery";

export type PoListRow = {
  id: string;
  po_number: string;
  status: PoStatus;
  sent_via: string | null;
  order_date: string;
  delivery_date: string | null;
  vendors: { id: string; name: string; order_type: string } | null;
  line_count: number;
  ordered_total: number;
  received_total: number;
  /** Invoices and packing slips on file (migration 018) — the Friday question
   *  is which delivery still has no paperwork. */
  attachment_count: number;
};

export default async function PurchaseOrdersPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  // How you left the list last time, from the session cookie — read on the
  // server so the first paint is already sorted and filtered the way you had
  // it, rather than flashing the defaults. An explicit query param still wins.
  const remembered = parsePoView((await cookies()).get(PO_VIEW_COOKIE)?.value);
  const filters = parsePoFilters(await searchParams, remembered);
  const session = await getAppSession();
  const supabase = await createClient();

  if (!session.activeLocation) {
    return (
      <p className="text-sm text-muted">
        Pick a location to see its purchase orders.
      </p>
    );
  }

  // POs are location-scoped (design rule 3) and bounded by the date window —
  // 16.8k rows exist and the working set is the recent past.
  let query = supabase
    .from("purchase_orders")
    .select(
      `id, po_number, status, sent_via, order_date, delivery_date,
       vendors ( id, name, order_type )`
    )
    .eq("location_id", session.activeLocation.id)
    .order("order_date", { ascending: false })
    .limit(500);

  // The org's calendar day, not the host's — a Today window on a UTC host
  // would otherwise start hiding this afternoon's orders (see lib/today).
  const today = todayInTimeZone(session.orgSettings.timezone ?? serverTimeZone());
  const bounds = poRangeBounds(filters.range, today);
  // A SEARCH RUNS ON THE SERVER, past the 500 cap: the database matches every
  // word — `lib/searchQuery`. IT SEARCHES WITHIN THE WINDOW (Mark,
  // 2026-12-08): until then a search looked past the dates by itself; now the
  // search refines the filters and `ui/FilterToggle` is how you set them
  // aside, so the window is lifted only when the filters are OFF.
  const words = searchWords(filters.q);
  for (const w of words) {
    const { data: vendorHits } = await supabase
      .from("vendors")
      .select("id")
      .ilike("name", `*${w}*`)
      .limit(100);
    const clauses = [`po_number.ilike.*${w}*`, `status.ilike.*${w}*`];
    if (vendorHits?.length) clauses.push(`vendor_id.in.(${vendorHits.map((v) => v.id).join(",")})`);
    // One `or` per word; PostgREST ANDs them.
    query = query.or(clauses.join(","));
  }
  if (bounds && !filters.filtersOff) {
    query = query.gte("order_date", bounds.from);
    // A PRESET HAS NO UPPER BOUND (Mark, 2026-09-21) — a PO SCHEDULED for next
    // week must not fall off the list for being ahead of today.
    //
    // Every preset runs `from` back to `to: today`, which reads as a window
    // with two ends and is really one: the reason a window exists here at all
    // is that 16.8k POs exist and the working set is the recent past. That is
    // a claim about VOLUME IN THE PAST. Ahead of today there is a handful of
    // rows and there never will be more, so the forward end was bounding
    // nothing and hiding the one record you had just made.
    //
    // A PAIR TAPPED ON THE CALENDAR KEEPS ITS `to`, because that end is an
    // answer rather than an artifact: the picker's face says "09/01/26 –
    // 09/10/26", and a row dated later showing up under it would be the
    // control lying about what it is doing. The presets' faces say "7 days",
    // which only ever described the lookback.
    if (typeof filters.range !== "string") query = query.lte("order_date", bounds.to);
  }

  const { data: orders, error } = await query;

  if (error) {
    return (
      <p className="text-sm text-accent">
        Could not load purchase orders: {error.message}
      </p>
    );
  }

  const poIds = (orders ?? []).map((o) => o.id);

  // Line counts and totals in one pass rather than per-PO. Paginated because
  // PostgREST caps a page at 1000 and 500 POs is a few thousand lines.
  const totals = new Map<string, { lines: number; ordered: number; received: number }>();
  for (let from = 0; poIds.length > 0; from += 1000) {
    const { data: lines, error: lineError } = await supabase
      .from("purchase_order_items")
      .select("po_id, qty_ordered, qty_received, unit_price")
      .in("po_id", poIds)
      .range(from, from + 999);

    if (lineError) {
      return (
        <p className="text-sm text-accent">
          Could not load order lines: {lineError.message}
        </p>
      );
    }
    for (const line of lines ?? []) {
      const entry = totals.get(line.po_id) ?? { lines: 0, ordered: 0, received: 0 };
      entry.lines += 1;
      entry.ordered += Number(line.qty_ordered ?? 0) * Number(line.unit_price ?? 0);
      entry.received += Number(line.qty_received ?? 0) * Number(line.unit_price ?? 0);
      totals.set(line.po_id, entry);
    }
    if (!lines || lines.length < 1000) break;
  }

  // One more bulk pass, same shape as the totals above. Attachments are far
  // rarer than lines, so a single page covers any realistic window.
  const attachmentCounts = new Map<string, number>();
  if (poIds.length > 0) {
    const { data: files } = await supabase
      .from("purchase_order_attachments")
      .select("po_id")
      .in("po_id", poIds);
    for (const f of files ?? []) {
      attachmentCounts.set(f.po_id, (attachmentCounts.get(f.po_id) ?? 0) + 1);
    }
  }

  const rows: PoListRow[] = (orders ?? []).map((o) => {
    const t = totals.get(o.id);
    return {
      ...(o as unknown as Omit<
        PoListRow,
        "line_count" | "ordered_total" | "received_total" | "attachment_count"
      >),
      line_count: t?.lines ?? 0,
      ordered_total: t?.ordered ?? 0,
      received_total: t?.received ?? 0,
      attachment_count: attachmentCounts.get(o.id) ?? 0,
    };
  });

  return (
    <PurchaseOrderList
      orders={rows}
      initialFilters={filters}
      today={today}
      activeLocationCode={session.activeLocation.code}
      capped={rows.length === 500}
      searchLoaded={filters.q.trim()}
      filtersOffLoaded={filters.filtersOff}
      editable={canEditPage(session.membership.role, "/purchase-orders")}
      orgId={session.membership.org_id}
      locationId={session.activeLocation.id}
    />
  );
}
