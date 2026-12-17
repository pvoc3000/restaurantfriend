/**
 * CUSTOMER INVOICES (124) — the reads. Client-safe: every query goes through
 * the caller's own supabase client, so RLS applies. The server page uses it to
 * draw the record; the Send dialog uses it again to render the PDF and the
 * pay link's snapshot from the same figures.
 *
 * Since 141 the invoice's LINES are its content — copied from its orders, or
 * free — so the paper, the pay link and QuickBooks read them, not the orders.
 * The orders are read for their links, their status and (for a deposit, or a
 * one-line order sent before 141) the money a breakdown is cut from.
 */

import { isLineGrouping } from "./specialOrderLines";
import type { SupabaseClient } from "@supabase/supabase-js";
import { refundLeft } from "./customerPayments";

import {
  groupInvoiceLines,
  invoiceBalance,
  invoiceNumberText,
  readInvoiceTerms,
  type CustomerInvoice,
  type CustomerInvoiceLine,
  type InvoiceCredit,
  type InvoiceGroup,
  type InvoiceTerms,
} from "./customerInvoices";
import {
  buildStatement,
  type AccountEntry,
  type AccountInvoice,
  type StatementDocument,
} from "./customerStatement";
import {
  customerLabel,
  orderTotals,
  type OrderTotals,
  type RushTerms,
  type SpecialOrderStatus,
} from "./specialOrders";

export type InvoiceCustomer = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  phone: string | null;
  email: string | null;
};

export type InvoiceOrder = {
  id: string;
  number: string;
  title: string | null;
  event_date: string | null;
  status: SpecialOrderStatus | null;
  tax_rate: number | null;
  square_item: "special_order" | "wholesale";
  /** The shop that makes it — its QuickBooks Class and Location (165). */
  kitchen_location_id: string | null;
  /** The order's money TODAY — what a deposit's breakdown is cut from. */
  totals: OrderTotals;
};

/** One order's standing on the invoice (141's `customer_invoice_groups`). */
export type InvoiceGroupState = {
  special_order_id: string;
  kind: string;
  billed: number;
  /** What a fresh copy of the order would bill here now. */
  expected: number;
  /** The draft's copy no longer matches the order. */
  stale: boolean;
};

export type InvoiceViewPayment = {
  id: string;
  order_id: string | null;
  order_number: string | null;
  paid_on: string | null;
  amount: number;
  payment_type: string | null;
  note: string | null;
  external_ref: string | null;
  /** The payment this row is a share of, and the payment a refund gives
   *  back — so the tab can tell what is left to refund (`refundLeft`). */
  payment_id: string;
  refund_of: string | null;
  refundable: number;
  /** 218: this row is a CREDIT MEMO's credit, not money — read-only, never
   *  refunded or edited from here. */
  credit_memo: { id: string; label: string } | null;
  /** A DRAFT REVISION's preview of money still on its original — "INV-10115"
   *  — that sending it will move here (`mark_customer_invoice_sent`, 143).
   *  Not on this invoice yet: read-only, never refunded from here. */
  carried_from?: string;
};

export type InvoiceView = {
  invoice: CustomerInvoice & { org_id: string; location_id: string | null };
  customer: InvoiceCustomer | null;
  customerName: string;
  lines: CustomerInvoiceLine[];
  groups: InvoiceGroup[];
  orders: Map<string, InvoiceOrder>;
  groupState: Map<string, InvoiceGroupState>;
  payments: InvoiceViewPayment[];
  /** 218: the credit memos applied to it, oldest first — the Totals window's
   *  "Credit CM-10000" lines. Their money is in `paid` too. */
  credits: InvoiceCredit[];
  /** What was PAID, money only: `paid` less `credits`. */
  cashPaid: number;
  /** Sent, void or holding money: its lines are settled (141). */
  frozen: boolean;
  total: number;
  paid: number;
  balance: number;
  /** A draft revision only: what the original holds that this does NOT need,
   *  which becomes the customer's credit when it is sent. */
  carriedCredit: number;
};

const LINE_COLUMNS =
  "id, special_order_id, line_type, description, qty, unit_price, amount, taxable, tax_rate, order_label, sort, square_item, kind, special_order_item_id, ordered_qty";

export async function fetchInvoiceView(
  supabase: SupabaseClient,
  id: string,
  rush: RushTerms
): Promise<InvoiceView | null> {
  const { data: inv, error } = await supabase
    .from("customer_invoices")
    .select(
      `id, org_id, number, revision, revision_of, customer_id, location_id, issued_on, due_on, notes, sent_at, paid_at, voided_at, document_path, last_sent_at, processor, external_ref,
       customers ( id, first_name, last_name, company, phone, email )`
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!inv) return null;

  const [{ data: lineRows, error: lineError }, { data: appRows, error: appError }, { data: groupRows }, { data: orgRow }] =
    await Promise.all([
      supabase.from("customer_invoice_lines").select(LINE_COLUMNS).eq("invoice_id", id),
      // What THIS invoice has collected, free lines' money included — the
      // ledger's applications to it (140), each with its payment's facts.
      supabase
        .from("payment_applications")
        .select(
          "id, payment_id, credit_memo_id, special_order_id, amount, customer_payments ( paid_on, payment_type, note, external_ref, refund_of ), customer_credit_memos ( number, issued_on )"
        )
        .eq("customer_invoice_id", id),
      supabase.rpc("customer_invoice_groups", { p_invoice: id }),
      // The memo series' prefix (218): "CM-".
      supabase.from("orgs").select("settings").eq("id", (inv as { org_id: string }).org_id).maybeSingle(),
    ]);
  if (lineError) throw new Error(lineError.message);
  if (appError) throw new Error(appError.message);

  const lines = ((lineRows ?? []) as unknown as CustomerInvoiceLine[]).map((l) => ({
    ...l,
    amount: Number(l.amount),
    qty: l.qty === null ? null : Number(l.qty),
    unit_price: l.unit_price === null ? null : Number(l.unit_price),
    ordered_qty: l.ordered_qty === null || l.ordered_qty === undefined ? null : Number(l.ordered_qty),
  }));
  const orderIds = [...new Set(lines.map((l) => l.special_order_id).filter((o): o is string => !!o))];

  const orders = new Map<string, InvoiceOrder>();
  if (orderIds.length) {
    const [{ data: o }, { data: it }, { data: p }] = await Promise.all([
      supabase
        .from("special_orders")
        .select(
          `id, number, title, event_date, status, tax_rate, square_item, kitchen_location_id, discount_amount, discount_rate,
           delivery_charge, rush_fee, rush_rate, ignore_balance, line_grouping`
        )
        .in("id", orderIds),
      supabase
        .from("special_order_items")
        .select("order_id, qty, unit_price, taxable, sort, id, hide_from_customer, item_donut, item_type, item_cut, item_size, notes")
        .in("order_id", orderIds)
        .order("sort", { ascending: true, nullsFirst: false })
        .order("id"),
      supabase.from("order_payments").select("order_id, amount, credit_memo_id").in("order_id", orderIds),
    ]);
    const itemsOf = new Map<string, { qty: number | null; unit_price: number | null; taxable: boolean }[]>();
    // 179: mark the lines whose order item is hidden from the customer.
    const hiddenItems = new Set((it ?? []).filter((l) => l.hide_from_customer).map((l) => l.id as string));
    // …and give each its item's taxonomy and its order's Group by (177), so
    // a one-order invoice's items band as the Items tab does.
    const itemOf = new Map((it ?? []).map((l) => [l.id as string, l]));
    const groupingOf = new Map(
      ((o ?? []) as { id: string; line_grouping?: unknown }[]).map((r) => [
        r.id,
        isLineGrouping(r.line_grouping) ? r.line_grouping : ("none" as const),
      ])
    );
    for (const l of lines) {
      if (l.special_order_item_id && hiddenItems.has(l.special_order_item_id)) l.hidden = true;
      if (l.special_order_id) l.grouping = groupingOf.get(l.special_order_id) ?? "none";
      const item = l.special_order_item_id ? itemOf.get(l.special_order_item_id) : null;
      if (item) {
        l.item_donut = item.item_donut as string | null;
        l.item_type = item.item_type as string | null;
        l.item_cut = item.item_cut as string | null;
        l.item_size = item.item_size as string | null;
        l.item_notes = (item.notes as string | null) ?? null;
      }
    }
    for (const l of it ?? []) {
      itemsOf.set(l.order_id as string, [
        ...(itemsOf.get(l.order_id as string) ?? []),
        { qty: l.qty as number, unit_price: l.unit_price as number, taxable: l.taxable as boolean },
      ]);
    }
    const paysOf = new Map<string, { amount: number | null; credit_memo_id: string | null }[]>();
    for (const row of p ?? []) {
      paysOf.set(row.order_id as string, [...(paysOf.get(row.order_id as string) ?? []), { amount: row.amount as number, credit_memo_id: (row.credit_memo_id as string | null) ?? null }]);
    }
    for (const row of (o ?? []) as unknown as (InvoiceOrder & Record<string, unknown>)[]) {
      orders.set(row.id, {
        id: row.id,
        number: row.number,
        title: row.title,
        event_date: row.event_date,
        status: row.status,
        tax_rate: row.tax_rate,
        square_item: row.square_item,
        kitchen_location_id: row.kitchen_location_id ?? null,
        totals: orderTotals(row as never, itemsOf.get(row.id) ?? [], paysOf.get(row.id) ?? [], rush),
      });
    }
  }

  const numberOf = (orderId: string | null) => (orderId ? orders.get(orderId)?.number ?? null : null);
  const appList = ((appRows ?? []) as unknown as {
    id: string;
    payment_id: string | null;
    credit_memo_id: string | null;
    special_order_id: string | null;
    amount: number;
    customer_payments: {
      paid_on: string | null; payment_type: string | null; note: string | null; external_ref: string | null; refund_of: string | null;
    } | null;
    customer_credit_memos: { number: number; issued_on: string | null } | null;
  }[]);
  const memoPrefix =
    (((orgRow?.settings ?? {}) as { customer_credit_memos?: { prefix?: unknown } }).customer_credit_memos?.prefix as string | undefined) ?? "";
  const memoLabel = (a: (typeof appList)[number]) =>
    a.customer_credit_memos ? `${memoPrefix}${a.customer_credit_memos.number}` : "Credit memo";
  const refundRows = appList.map((a) => ({
    refund_of: a.customer_payments?.refund_of ?? null,
    amount: Number(a.amount),
    order_id: a.special_order_id,
  }));
  const payments: InvoiceViewPayment[] = appList
    .map((a) =>
      a.credit_memo_id
        ? {
            id: a.id,
            payment_id: a.credit_memo_id,
            refund_of: null,
            refundable: 0,
            order_id: a.special_order_id,
            order_number: numberOf(a.special_order_id),
            paid_on: a.customer_credit_memos?.issued_on ?? null,
            amount: Number(a.amount),
            payment_type: "Credit memo",
            note: memoLabel(a),
            external_ref: null,
            credit_memo: { id: a.credit_memo_id, label: memoLabel(a) },
          }
        : {
            id: a.id,
            payment_id: a.payment_id as string,
            refund_of: a.customer_payments?.refund_of ?? null,
            refundable: refundLeft({ payment_id: a.payment_id as string, amount: Number(a.amount), order_id: a.special_order_id }, refundRows),
            order_id: a.special_order_id,
            order_number: numberOf(a.special_order_id),
            paid_on: a.customer_payments?.paid_on ?? null,
            amount: Number(a.amount),
            payment_type: a.customer_payments?.payment_type ?? null,
            note: a.customer_payments?.note ?? null,
            external_ref: a.customer_payments?.external_ref ?? null,
            credit_memo: null,
          }
    )
    .sort((a, b) => (a.paid_on ?? "").localeCompare(b.paid_on ?? ""));
  const realPayments = payments.length;

  /*
   * A DRAFT REVISION SHOWS THE MONEY IT WILL TAKE OVER (Mark, 2026-12-16,
   * SO-10313: "the invoice displayed should reflect what is actually being
   * billed, previous payments, etc."). Sending a revision moves every payment
   * on its original here, net of refunds, up to what this invoice needs; the
   * rest becomes credit (`mark_customer_invoice_sent`, 143). Until then the
   * draft held nothing, so it — and the PDF emailed AT that send, rendered
   * before the move — asked for the whole order again. These rows are the
   * same move, previewed: in `paid`, `cashPaid` and `balance`, but not in
   * `frozen` (the draft stays editable) and not refundable from here.
   * Credit memos on the original are not carried; neither does the send.
   */
  let carriedCredit = 0;
  const pendingRevision = Boolean(
    (inv as { revision_of: string | null }).revision_of &&
      !(inv as { sent_at: string | null }).sent_at &&
      !(inv as { voided_at: string | null }).voided_at
  );
  if (pendingRevision) {
    type PayFacts = NonNullable<(typeof appList)[number]["customer_payments"]>;
    const originalId = (inv as { revision_of: string }).revision_of;
    const [{ data: original }, { data: origApps, error: origError }] = await Promise.all([
      supabase.from("customer_invoices").select("number, revision").eq("id", originalId).maybeSingle(),
      supabase
        .from("payment_applications")
        .select("payment_id, special_order_id, amount, customer_payments ( paid_on, payment_type, note, external_ref, refund_of )")
        .eq("customer_invoice_id", originalId)
        .not("payment_id", "is", null),
    ]);
    if (origError) throw new Error(origError.message);
    const fromLabel = original
      ? invoiceNumberText(
          (original as { number: number }).number,
          readInvoiceTerms((orgRow?.settings ?? {}) as Record<string, unknown>),
          (original as { revision: number }).revision
        )
      : "the original";
    // Net per PAYMENT (a refund rides with the payment it gave back), as the
    // send groups them.
    const byRoot = new Map<string, { amount: number; order_id: string | null; pay: PayFacts | null }>();
    for (const a of (origApps ?? []) as unknown as {
      payment_id: string;
      special_order_id: string | null;
      amount: number;
      customer_payments: PayFacts | null;
    }[]) {
      const root = a.customer_payments?.refund_of ?? a.payment_id;
      const had = byRoot.get(root);
      byRoot.set(root, {
        amount: (had?.amount ?? 0) + Number(a.amount),
        order_id: had?.order_id ?? a.special_order_id,
        pay: a.customer_payments?.refund_of ? had?.pay ?? null : a.customer_payments,
      });
    }
    let room = invoiceBalance(lines, payments).balance;
    const ordered = [...byRoot.entries()].sort((a, b) => (a[1].pay?.paid_on ?? "").localeCompare(b[1].pay?.paid_on ?? ""));
    for (const [root, c] of ordered) {
      const amount = Math.round(c.amount * 100) / 100;
      if (amount <= 0) continue;
      const take = Math.max(0, Math.min(amount, room));
      carriedCredit += amount - take;
      room = Math.round((room - take) * 100) / 100;
      if (take <= 0) continue;
      payments.push({
        id: `carried:${root}`,
        payment_id: root,
        refund_of: null,
        refundable: 0,
        order_id: c.order_id,
        order_number: numberOf(c.order_id),
        paid_on: c.pay?.paid_on ?? null,
        amount: take,
        payment_type: c.pay?.payment_type ?? null,
        note: `Paid on ${fromLabel} — moves here when this is sent`,
        external_ref: c.pay?.external_ref ?? null,
        credit_memo: null,
        carried_from: fromLabel,
      });
    }
    carriedCredit = Math.round(carriedCredit * 100) / 100;
  }

  // Each memo once, however many of its orders' shares it was split into.
  const creditOf = new Map<string, InvoiceCredit>();
  for (const p of payments) {
    if (!p.credit_memo) continue;
    const had = creditOf.get(p.credit_memo.id);
    creditOf.set(p.credit_memo.id, {
      memo_id: p.credit_memo.id,
      label: p.credit_memo.label,
      issued_on: p.paid_on,
      amount: Math.round(((had?.amount ?? 0) + p.amount) * 100) / 100,
    });
  }
  const credits = await describeInvoiceCredits(
    supabase,
    [...creditOf.values()].sort((a, b) => (a.issued_on ?? "").localeCompare(b.issued_on ?? ""))
  );

  const groupState = new Map<string, InvoiceGroupState>(
    ((groupRows ?? []) as InvoiceGroupState[]).map((g) => [
      g.special_order_id,
      { ...g, billed: Number(g.billed), expected: Number(g.expected) },
    ])
  );

  const money = invoiceBalance(lines, payments);
  const customer = (inv as unknown as { customers: InvoiceCustomer | null }).customers ?? null;
  const invoice = inv as unknown as InvoiceView["invoice"];

  return {
    invoice,
    customer,
    customerName: customerLabel(customer) || "Customer",
    lines,
    groups: groupInvoiceLines(lines, orders),
    orders,
    groupState,
    payments,
    credits,
    cashPaid: Math.round((money.paid - credits.reduce((a, c) => a + c.amount, 0)) * 100) / 100,
    frozen: Boolean(invoice.sent_at || invoice.voided_at || realPayments > 0),
    carriedCredit,
    ...money,
  };
}

/* ==========================================================================
 * THE STATEMENT (144) — a customer's posted invoices and the money that
 * reached their account, both SWEPT: PostgREST stops at 1,000 rows without a
 * word, and a weekly customer has a row a week for as long as they buy.
 * ========================================================================== */

type Page = {
  order: (column: string, opts?: { ascending?: boolean; nullsFirst?: boolean }) => Page;
  range: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;
};

/** Every row, a page at a time, in an order that is unique on `columns` —
 *  or the pages overlap. `build` is a function: a query builder is single-use. */
export async function sweepRows<T>(build: () => unknown, columns: string[]): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    let q = build() as Page;
    for (const c of columns) q = q.order(c, { ascending: true, nullsFirst: false });
    const { data, error } = await q.range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function fetchStatement(
  supabase: SupabaseClient,
  customerId: string,
  from: string,
  to: string,
  terms: Pick<InvoiceTerms, "prefix">
): Promise<StatementDocument> {
  const [{ data: customer, error }, invoiceRows, entryRows] = await Promise.all([
    supabase
      .from("customers")
      .select("first_name, last_name, company, phone, email")
      .eq("id", customerId)
      .maybeSingle(),
    sweepRows<{
      id: string;
      number: number;
      revision: number;
      issued_on: string;
      due_on: string | null;
      sent_at: string | null;
      voided_at: string | null;
      total: number;
      posted: boolean;
    }>(
      () =>
        supabase
          .from("customer_invoice_totals")
          .select("id, number, revision, issued_on, due_on, sent_at, voided_at, total, posted")
          .eq("customer_id", customerId),
      ["id"]
    ),
    sweepRows<AccountEntry>(
      () =>
        supabase
          .from("customer_account_entries")
          .select("payment_id, paid_on, payment_type, customer_invoice_id, amount, created_at")
          .eq("customer_id", customerId),
      ["payment_id", "customer_invoice_id"]
    ),
  ]);
  if (error) throw new Error(error.message);

  // On the account, and a sent invoice since voided — at no charge, so the
  // number the customer was sent is still accounted for.
  const invoices: AccountInvoice[] = invoiceRows
    .filter((r) => r.posted || (r.voided_at && r.sent_at))
    .map((r) => ({
      id: r.id,
      label: invoiceNumberText(r.number, terms, r.revision),
      issued_on: r.issued_on,
      due_on: r.due_on,
      total: Number(r.total),
      void: !r.posted,
    }));
  const entries = entryRows.map((e) => ({ ...e, amount: Number(e.amount) }));

  return {
    customer: (customer ?? null) as StatementDocument["customer"],
    statement: buildStatement({ invoices, entries, from, to }),
  };
}

/**
 * WHAT EACH CREDIT IS FOR, for the invoice's Credits section: "Short shipment
 * · order SO-10137, invoice INV-10025-2", or an allowance's reason. One read
 * of the memos named; a credit with no `memo_id` is left as it is.
 */
export async function describeInvoiceCredits(
  supabase: SupabaseClient,
  credits: InvoiceCredit[]
): Promise<InvoiceCredit[]> {
  const ids = [...new Set(credits.map((c) => c.memo_id).filter((v): v is string => !!v))];
  if (!ids.length) return credits;
  const [{ data: memos }, { data: org }] = await Promise.all([
    supabase
      .from("customer_credit_memos")
      .select("id, kind, reason_code, customer_invoices:credits_invoice_id ( number, revision ), special_orders ( number )")
      .in("id", ids),
    supabase.from("orgs").select("settings").maybeSingle(),
  ]);
  const prefix =
    ((org?.settings as { customer_invoices?: { prefix?: string } } | null)?.customer_invoices?.prefix ?? "") as string;
  const about = new Map(
    ((memos ?? []) as unknown as {
      id: string;
      kind: string;
      reason_code: string;
      customer_invoices: { number: number; revision: number } | null;
      special_orders: { number: string } | null;
    }[]).map((m) => {
      const what = [
        m.special_orders?.number ? `order ${m.special_orders.number}` : null,
        m.customer_invoices ? `invoice ${invoiceNumberText(m.customer_invoices.number, { prefix }, m.customer_invoices.revision)}` : null,
      ].filter(Boolean);
      return [m.id, [m.reason_code, what.join(", ")].filter(Boolean).join(" · ")] as const;
    })
  );
  return credits.map((c) => (c.memo_id && about.has(c.memo_id) ? { ...c, detail: about.get(c.memo_id) ?? null } : c));
}
