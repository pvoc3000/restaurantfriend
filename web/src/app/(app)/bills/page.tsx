import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { getAppSession } from "@/lib/session";
import { canApprovePayment } from "@/lib/roles";
import type { RawSearchParams } from "@/lib/itemFilters";
import {
  parseBillFilters,
  parseBillView,
  BILL_VIEW_COOKIE,
} from "@/lib/billFilters";
import { serverTimeZone, todayInTimeZone } from "@/lib/today";
import { poRangeBounds } from "@/lib/poFilters";
import type { BillStatus } from "@/lib/bills";
import { BillList } from "@/components/purchasing/BillList";
import { canEditPage } from "@/lib/pageAccess";
import { searchWords } from "@/lib/searchQuery";

export type BillListRow = {
  id: string;
  invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  total: number | null;
  tax: number | null;
  freight: number | null;
  is_credit: boolean;
  status: BillStatus;
  vendors: { id: string; name: string } | null;
  line_count: number;
  /** The purchase orders this bill's lines point at — derived, never a
   *  column, so it cannot claim an order none of its lines touch. */
  purchase_orders: { id: string; po_number: string; order_date: string | null }[];
  document_count: number;
  /** Whether a QuickBooks document is linked. Only the presence matters here —
   *  086's reasoning, applied one level down: a list has no use for the id. */
  qbo_linked: boolean;
  /** 088's cache: what QuickBooks last said was owed, and when. Never one
   *  without the other. */
  qbo_balance: number | null;
  qbo_checked_at: string | null;
};

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  // How you left the list last time, read on the server so the first paint is
  // already filtered — same session cookie as the PO list, same reasoning.
  const remembered = parseBillView(
    (await cookies()).get(BILL_VIEW_COOKIE)?.value
  );
  const filters = parseBillFilters(await searchParams, remembered);
  const session = await getAppSession();
  const supabase = await createClient();

  if (!session.activeLocation) {
    return (
      <p className="text-sm text-muted">Pick a location to see its bills.</p>
    );
  }

  // The org's calendar day, not the host's — the aging buckets are computed
  // from it, and a UTC server would start calling this afternoon's bills
  // overdue at 5pm Pacific (see lib/today, migration 007).
  const timeZone = session.orgSettings.timezone ?? serverTimeZone();
  const today = todayInTimeZone(timeZone);

  const bounds = poRangeBounds(filters.range, today);
  const locationId = session.activeLocation.id;

  // A SEARCH RUNS ON THE SERVER, past the 500 cap: the database matches every
  // word — `lib/searchQuery`. One `or` per word, which PostgREST ANDs; each
  // holds every field the client searches — the number, the status, the vendor
  // and the PO numbers. IT SEARCHES WITHIN THE WINDOW (Mark, 2026-12-08): the
  // window is lifted only when `ui/FilterToggle` has the filters OFF, searching
  // or not, where until then a search alone lifted it.
  const windowed = bounds && !filters.filtersOff ? bounds : null;
  const searchOrs: string[] = [];
  for (const w of searchWords(filters.q)) {
    const clauses = [`invoice_number.ilike.*${w}*`, `status.ilike.*${w}*`];
    const { data: vendorHits } = await supabase
      .from("vendors")
      .select("id")
      .ilike("name", `*${w}*`)
      .limit(100);
    if (vendorHits?.length) clauses.push(`vendor_id.in.(${vendorHits.map((v) => v.id).join(",")})`);
    const { data: poHits } = await supabase
      .from("purchase_orders")
      .select("id")
      .eq("location_id", locationId)
      .ilike("po_number", `*${w}*`)
      .limit(30);
    if (poHits?.length) {
      const { data: linked } = await supabase
        .from("vendor_bill_lines")
        .select("bill_id")
        .in("purchase_order_id", poHits.map((p) => p.id))
        .limit(150);
      const billIds = [...new Set((linked ?? []).map((l) => l.bill_id as string))];
      if (billIds.length) clauses.push(`id.in.(${billIds.join(",")})`);
    }
    searchOrs.push(clauses.join(","));
  }

  // THE SELECT LIST IS WRITTEN OUT AT EACH CALL SITE, not passed in. A helper
  // taking `columns: string` reads better and breaks the types: supabase-js
  // parses the list at the TYPE level, so a `string` parameter collapses every
  // row to `GenericStringError` — which is what happened when this was written
  // that way (2026-09-02), and is the same trap `CONNECTION_COLUMNS` fell into.
  let query = supabase
    .from("vendor_bills")
    .select(
      `id, invoice_number, invoice_date, due_date, total, tax, freight,
       is_credit, status, external_ref, qbo_balance, qbo_checked_at,
       vendors ( id, name )`
    )
    .eq("location_id", locationId)
    .order("invoice_date", { ascending: false })
    .limit(500);
  for (const or of searchOrs) query = query.or(or);
  if (windowed)
    query = query.gte("invoice_date", windowed.from).lte("invoice_date", windowed.to);

  let { data: bills, error } = await query;

  // 088's two columns arrive after this code. Selecting a column that does not
  // exist yet 400s the WHOLE query, which would take the bill list down
  // rather than costing it one chip — so on that ONE failure it asks again
  // without them. Bills then read Submitted where they would read Paid, which
  // is the honest answer when nothing has been cached.
  //
  // Narrow on purpose: only a missing column is retried, and every other
  // failure is still reported rather than swallowed.
  if (error && /qbo_balance|qbo_checked_at/.test(error.message)) {
    let retry = supabase
      .from("vendor_bills")
      .select(
        `id, invoice_number, invoice_date, due_date, total, tax, freight,
         is_credit, status, external_ref, vendors ( id, name )`
      )
      .eq("location_id", locationId)
      .order("invoice_date", { ascending: false })
      .limit(500);
    for (const or of searchOrs) retry = retry.or(or);
    if (windowed)
      retry = retry.gte("invoice_date", windowed.from).lte("invoice_date", windowed.to);
    const fallback = await retry;
    bills = fallback.data as unknown as typeof bills;
    error = fallback.error;
  }

  if (error) {
    return (
      <p className="text-sm text-accent">
        Could not load bills: {error.message}
      </p>
    );
  }

  const ids = (bills ?? []).map((i) => i.id);

  // Line counts and the PO link, in one bulk pass rather than per bill.
  // Paginated for the same reason the PO list's totals pass is: PostgREST caps
  // a page at 1000.
  const counts = new Map<string, number>();
  const poIdsByInvoice = new Map<string, Set<string>>();
  for (let from = 0; ids.length > 0; from += 1000) {
    const { data: lines, error: lineError } = await supabase
      .from("vendor_bill_lines")
      .select("bill_id, purchase_order_id")
      .in("bill_id", ids)
      .range(from, from + 999);

    if (lineError) {
      return (
        <p className="text-sm text-accent">
          Could not load bill lines: {lineError.message}
        </p>
      );
    }
    for (const line of lines ?? []) {
      counts.set(line.bill_id, (counts.get(line.bill_id) ?? 0) + 1);
      if (line.purchase_order_id) {
        const set = poIdsByInvoice.get(line.bill_id) ?? new Set<string>();
        set.add(line.purchase_order_id);
        poIdsByInvoice.set(line.bill_id, set);
      }
    }
    if (!lines || lines.length < 1000) break;
  }

  // One more pass so the PO column prints numbers rather than uuids.
  const poNumbers = new Map<string, { po_number: string; order_date: string | null }>();
  const allPoIds = [...new Set([...poIdsByInvoice.values()].flatMap((s) => [...s]))];
  if (allPoIds.length > 0) {
    const { data: orders } = await supabase
      .from("purchase_orders")
      .select("id, po_number, order_date")
      .in("id", allPoIds);
    for (const o of orders ?? []) poNumbers.set(o.id, o);
  }

  // And the documents, exactly as the PO list counts its Files column.
  const documentCounts = new Map<string, number>();
  if (ids.length > 0) {
    const { data: files } = await supabase
      .from("purchase_order_attachments")
      .select("bill_id")
      .in("bill_id", ids);
    for (const f of files ?? []) {
      if (!f.bill_id) continue;
      documentCounts.set(f.bill_id, (documentCounts.get(f.bill_id) ?? 0) + 1);
    }
  }

  const rows: BillListRow[] = (bills ?? []).map((i) => ({
    ...(i as unknown as Omit<
      BillListRow,
      "line_count" | "purchase_orders" | "document_count" | "qbo_linked"
    >),
    // The PRESENCE of a link, never the id — a list has no use for it, and
    // sending an id to the browser is what 086 exists to stop.
    qbo_linked: Boolean(
      (i as unknown as { external_ref?: { qbo?: { id?: string } } }).external_ref?.qbo?.id
    ),
    line_count: counts.get(i.id) ?? 0,
    purchase_orders: [...(poIdsByInvoice.get(i.id) ?? [])]
      .map((id) => ({
        id,
        po_number: poNumbers.get(id)?.po_number ?? "",
        order_date: poNumbers.get(id)?.order_date ?? null,
      }))
      .filter((p) => p.po_number)
      .sort((a, b) => a.po_number.localeCompare(b.po_number)),
    document_count: documentCounts.get(i.id) ?? 0,
  }));

  // Every active vendor, order_type 'none' included — the landlord and the
  // plumber are precisely why this screen can create an bill at all.
  // NO ACTIVE FILTER (Mark, 2026-08-15): a retired vendor is listed under
  // `PickList`'s own Inactive heading rather than being unfindable. A bill
  // from a vendor you have stopped ordering from still arrives.
  const { data: vendors } = await supabase
    .from("vendors")
    .select("id, name, is_active")
    .eq("org_id", session.membership.org_id)
    .order("name");

  return (
    <BillList
      bills={rows}
      initialFilters={filters}
      activeLocationCode={session.activeLocation.code}
      today={today}
      capped={rows.length === 500}
      searchLoaded={filters.q.trim()}
      filtersOffLoaded={filters.filtersOff}
      orgId={session.membership.org_id}
      locationId={session.activeLocation.id}
      vendors={(vendors ?? []).map((v) => ({
        id: v.id as string,
        name: v.name as string,
        inactive: v.is_active === false,
      }))}
      canEdit={canEditPage(session.membership.role, "/bills")}
      canApprove={canApprovePayment(session.membership.role)}
    />
  );
}
