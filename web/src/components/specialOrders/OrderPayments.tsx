"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { BOXED_FIELDS } from "@/components/ui/fieldMetrics";
import { useRouter } from "next/navigation";

import {
  afterPaymentSettled,
  type Consequence,
  type WorkflowOrder,
} from "@/lib/orderWorkflow";
import { WorkflowOffer } from "./WorkflowOffer";
import { RefundPayment } from "./RefundPayment";
import { IssueCreditMemo, type MemoInvoice } from "@/components/creditMemos/IssueCreditMemo";
import { normalizeDelivery } from "@/lib/creditMemos";

/** What a credit memo needs, from the order screen (`memoContext` there). */
export type MemoContext = {
  /** 217/220's `order_delivery`. */
  raw: unknown;
  orderNumber: string;
  standing: boolean;
  reasons: string[];
  invoices: MemoInvoice[];
};
import { NewPaymentDialog } from "./NewPaymentDialog";
import { NewInvoiceDialog } from "./NewInvoiceDialog";
import type { OpenInvoice } from "@/lib/newPayment";
import { amountEditable, removable } from "@/lib/customerPayments";
import { InvoiceStatusChip } from "@/components/customerInvoices/InvoiceStatusChip";
import type { InvoiceStatus } from "@/lib/customerInvoices";

import { createClient } from "@/lib/supabase/client";
import { confirmDialog, splitConfirmMessage } from "@/lib/confirm";
import { InlineValue } from "@/components/catalog/InlineValue";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { SMALL_BUTTON_CLASS } from "@/components/ui/buttons";
import {
  PAYMENT_TYPE_OPTIONS as PAYMENT_TYPES,
  isRefundablePayment,
  refundProcessor,
  money,
} from "@/lib/specialOrders";

export type PaymentRow = {
  /** The APPLICATION's id (140): this order's slice of a payment. */
  id: string;
  paid_on: string | null;
  amount: number | null;
  payment_type: string | null;
  note: string | null;
  external_ref: string | null;
  /** Square or QuickBooks took it, so its amount is theirs (140). */
  processor?: string | null;
  /** One payment split across several orders or invoices (140): its amount
   *  and its removal are not this order's to change. */
  shared?: boolean;
  /** The customer invoice this payment was taken on (124), if any. */
  invoice?: { label: string; href: string } | null;
  customer_invoice_id?: string | null;
  /** What is left to refund of it (`refundLeft`); 0 once given back in full. */
  refundable?: number;
  /** 218: not money but a CREDIT MEMO applied here. Read-only — it changes on
   *  its own record, never as a payment. */
  credit_memo_id?: string | null;
};

/** One of the order's invoices (139: an order can be on several — a deposit,
 *  a part payment, the balance), as the Payments tab lists them. */
export type OrderInvoiceRow = {
  id: string;
  label: string;
  href: string;
  /** "Deposit", "Balance due", "Part payment" — or "" for a plain one. */
  what: string;
  /** What it bills for THIS order. */
  amount: number;
  status: InvoiceStatus;
};

/** What New Invoice… and New Payment… need to know about the order. */
export type OrderMoneyContext = {
  orderNumber: string;
  total: number;
  /** What is left to bill (141's `special_order_unbilled`). */
  unbilled: number;
  hasCustomer: boolean;
  /** `missingTaxRate` — New Invoice refuses until a rate is set. */
  noTaxRate: boolean;
  defaultDepositRate: number;
  from: { href: string; label: string };
  /** The invoices a payment can be applied to — open, with what each is due. */
  openInvoices: OpenInvoice[];
};

/**
 * Payments as ROWS, which is decision 2's whole point.
 *
 * Each row is this order's slice of a payment (140): the money received is a
 * `customer_payments` row, and where it went is its applications — one here,
 * or one per order when an invoice payment covered several. The balance on the
 * totals card is the sum of these; there is no `paid` status to drift.
 */
export function OrderPayments({
  orderId,
  rows,
  invoices = [],
  money: ctx = null,
  balance,
  canWrite,
  canRefund = false,
  memoContext: mc = null,
  today,
  workflow,
}: {
  orderId: string;
  rows: PaymentRow[];
  /** Its invoices, void ones left out (139). */
  invoices?: OrderInvoiceRow[];
  /**
   * NEW INVOICE… under Invoices and NEW PAYMENT… under Payments (Mark,
   * 2026-09-25: "we should have dedicated New Invoice and New Payment
   * buttons"). Null where an order cannot take either — a template, a
   * standing order, a cancelled order.
   */
  money?: OrderMoneyContext | null;
  balance: number;
  canWrite: boolean;
  /** Manager and up — `canRefundPayments`. Offers Refund… on pay-link rows. */
  canRefund?: boolean;
  /**
   * 220: what a credit memo needs. A payment taken on an invoice that went
   * out is refunded THROUGH A MEMO — Refund… opens Issue Credit Memo's dialog,
   * so the books say what was given back. Money held on the order, with no
   * invoice to correct, is still refunded by amount.
   */
  memoContext?: MemoContext | null;
  today: string;
  /** Enough of the order to ask whether a settling payment finishes it. */
  workflow: WorkflowOrder;
}) {
  const router = useRouter();
  const supabase = createClient();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [offer, setOffer] = useState<Consequence[] | null>(null);
  const [refunding, setRefunding] = useState<PaymentRow | null>(null);
  const memoDelivery = useMemo(() => normalizeDelivery(mc?.raw), [mc?.raw]);
  const memoInvoiceOf = (p: PaymentRow) =>
    p.customer_invoice_id && mc?.invoices.some((i) => i.id === p.customer_invoice_id) ? p.customer_invoice_id : null;
  const [opening, setOpening] = useState<"invoice" | "balance" | "payment" | null>(null);

  /**
   * RECORDING THE MONEY IS THE PAID EVENT (Mark, 2026-08-21) — asked only
   * when a payment on the ORDER settles it, which is why it reads the balance rather than
   * the payment. `balance` is the figure BEFORE this payment; the server has
   * not re-rendered yet. An invoice's payment settles the order in the
   * database instead (139's allocate).
   */
  function afterOrderPayment(amount: number) {
    if (balance - amount <= 0.005) {
      const cs = afterPaymentSettled(workflow, today);
      if (cs.length > 0) setOffer(cs);
    }
  }

  async function remove(row: PaymentRow) {
    if (
      !(await confirmDialog({
        ...splitConfirmMessage(
          `Remove the ${money(Number(row.amount ?? 0))} payment?\n\nThe balance recomputes without it. This is a record of money received — remove it only if it was entered by mistake.`
        ),
        confirmLabel: "Remove",
        tone: "danger",
      }))
    ) {
      return;
    }
    setError(null);
    start(async () => {
      const { error: e } = await supabase.rpc("delete_order_payment", { p_application: row.id });
      if (e) setError(e.message);
      else router.refresh();
    });
  }

  /**
   * THE PAYMENT'S FIELDS GO THROUGH ITS FUNCTION (140): a row here is this
   * order's slice of a payment, and the date, method and note are the
   * payment's — one write, and every order it paid shows the change.
   */
  const writeField = (row: PaymentRow, column: string) => async (next: string | number | null) => {
    const { error: e } = await supabase.rpc("update_order_payment", {
      p_application: row.id,
      p_column: column,
      p_value: next === null ? null : String(next),
    });
    return { error: e?.message ?? null };
  };

  // The Invoice column only where some payment has one — the thousands of
  // orders billed on their own keep the table they had.
  const showInvoice = rows.some((p) => p.invoice);

  return (
    <div className="space-y-14">
    {invoices.length > 0 || ctx ? (
      <section className="space-y-2">
        {/* THE ORDER'S INVOICES, then what they collected (Mark, 2026-09-25:
            "Back on the special order page, the invoice is shown along with
            its status"). ALWAYS THERE on an order that can take a payment,
            empty or not (Mark, same day) — like Payments below it. */}
        {/* EACH COMMAND ON ITS HEADING'S LINE, at the right edge of the table
            under it, small (Mark, 2026-09-25) — it acts on that section. */}
        <div className="flex max-w-[52rem] items-center justify-between gap-4">
          <SectionHeading count={invoices.length}>Invoices</SectionHeading>
          {canWrite && ctx ? (
            <button type="button" className={SMALL_BUTTON_CLASS} onClick={() => setOpening("invoice")}>
              New Invoice…
            </button>
          ) : null}
        </div>
        {/* WHAT ITS INVOICES DO NOT COVER (141): an invoice is a copy of the
            order's charges when it was made, so an order that grew has some
            left to bill, and one that shrank is billed for more than it now
            comes to. */}
        {ctx && invoices.length > 0 && Math.abs(ctx.unbilled) >= 0.01 ? (
          <p className="flex flex-wrap items-center gap-3 text-[13px]">
            <span className="box-decoration-clone bg-mark-fill px-1">
              {ctx.unbilled > 0
                ? `${money(ctx.unbilled)} of this order is not on an invoice yet.`
                : `Its invoices bill ${money(-ctx.unbilled)} more than the order now comes to.`}
            </span>
            {/* THE NEXT STEP, BESIDE THE SENTENCE THAT CALLS FOR IT (Mark,
                2026-12-16, SO-10313: additions to a paid order went to
                Revise… instead). New Invoice with Balance Due chosen, then
                straight to the draft's Send. */}
            {canWrite && ctx.unbilled > 0 ? (
              <button type="button" className={SMALL_BUTTON_CLASS} onClick={() => setOpening("balance")}>
                Send Invoice for Balance…
              </button>
            ) : null}
          </p>
        ) : null}
        {invoices.length === 0 ? (
          <p className="text-sm text-muted">No invoices yet.</p>
        ) : (
        <table className="w-full max-w-[52rem] border-collapse text-[14px]">
          <thead>
            <tr className="border-b-2 border-ink text-[11px] uppercase tracking-[0.12em]">
              <th className="w-36 px-3 py-2 text-left">Invoice</th>
              <th className="px-3 py-2 text-left">For</th>
              <th className="w-28 px-3 py-2 text-right">Amount</th>
              <th className="w-44 px-3 py-2 text-left">Status</th>
            </tr>
          </thead>
          <tbody>
            {invoices.map((i) => (
              <tr key={i.id} className="hover:bg-neutral-50">
                <td className="px-3 py-2">
                  <Link href={i.href} className="underline underline-offset-2">
                    {i.label}
                  </Link>
                </td>
                <td className="px-3 py-2 text-muted">{i.what || "Order"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(i.amount)}</td>
                <td className="px-3 py-2">
                  <InvoiceStatusChip status={i.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        )}
      </section>
    ) : null}
    <section className="space-y-2">
      <div className="flex max-w-[52rem] items-center justify-between gap-4">
        <SectionHeading count={rows.length}>Payments</SectionHeading>
        {canWrite && ctx ? (
          <button type="button" className={SMALL_BUTTON_CLASS} onClick={() => setOpening("payment")}>
            New Payment…
          </button>
        ) : null}
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-muted">Nothing received yet.</p>
      ) : (
        <table className="w-full max-w-[52rem] border-collapse text-[14px]">
          <thead>
            <tr className="border-b-2 border-ink text-[11px] uppercase tracking-[0.12em]">
              <th className="w-36 px-3 py-2 text-left">Date</th>
              <th className="w-28 px-3 py-2 text-right">Amount</th>
              <th className="w-44 px-3 py-2 text-left">How</th>
              {showInvoice ? <th className="w-32 px-3 py-2 text-left">Invoice</th> : null}
              <th className="px-3 py-2 text-left">Note</th>
              {canWrite ? <th className="w-8 px-1 py-2" /> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const memo = Boolean(p.credit_memo_id);
              const editable = canWrite && !memo;
              return (
              <tr key={p.id} className="hover:bg-neutral-50">
                <td className="px-3 py-2">
                  {editable ? (
                    <InlineValue boxed={BOXED_FIELDS} table="order_payments" id={p.id} column="paid_on" kind="date"
                                 value={p.paid_on} ariaLabel="Payment date" onWrite={writeField(p, "paid_on")} />
                  ) : (
                    <span className="tabular-nums">{p.paid_on ?? "—"}</span>
                  )}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {/* A processor's figure is the processor's, and a split
                      payment's is the payment's (140). */}
                  {editable && amountEditable(p) ? (
                    <InlineValue boxed={BOXED_FIELDS} table="order_payments" id={p.id} column="amount" kind="number"
                                 value={p.amount} nullable={false} align="right" className="text-right"
                                 ariaLabel="Payment amount" format={(v) => money(Number(v))}
                                 onWrite={writeField(p, "amount")} />
                  ) : (
                    money(Number(p.amount ?? 0))
                  )}
                </td>
                <td className="px-3 py-2">
                  {memo ? (
                    <Link href={`/credit-memos/${p.credit_memo_id}`} className="underline underline-offset-2">
                      {p.payment_type ?? "Credit memo"}
                    </Link>
                  ) : editable ? (
                    <InlineValue boxed={BOXED_FIELDS} table="order_payments" id={p.id} column="payment_type" kind="pick"
                                 allowNew clearable options={PAYMENT_TYPES} value={p.payment_type}
                                 ariaLabel="How it was paid" onWrite={writeField(p, "payment_type")} />
                  ) : (
                    <span className="text-muted">{p.payment_type ?? "—"}</span>
                  )}
                </td>
                {showInvoice ? (
                  <td className="px-3 py-2">
                    {p.invoice ? (
                      <Link href={p.invoice.href} className="underline underline-offset-2">
                        {p.invoice.label}
                      </Link>
                    ) : (
                      <span className="text-faint">—</span>
                    )}
                  </td>
                ) : null}
                <td className="px-3 py-2">
                  {editable ? (
                    <InlineValue boxed={BOXED_FIELDS} table="order_payments" id={p.id} column="note" value={p.note}
                                 ariaLabel="Payment note" placeholder="—" onWrite={writeField(p, "note")} />
                  ) : (
                    <span className="text-muted">{p.note ?? "—"}</span>
                  )}
                </td>
                {canWrite ? (
                  <td className="whitespace-nowrap px-1 py-2 text-right">
                    {!memo && canRefund && isRefundablePayment(p) && (p.refundable ?? Number(p.amount ?? 0)) > 0.005 ? (
                      <button
                        type="button"
                        onClick={() => setRefunding(p)}
                        disabled={pending}
                        className="mr-2 text-[13px] text-muted underline underline-offset-2 hover:text-ink disabled:opacity-35"
                      >
                        Refund…
                      </button>
                    ) : null}
                    {memo || !removable(p) ? null : (
                      <button
                        type="button"
                        onClick={() => remove(p)}
                        disabled={pending}
                        aria-label="Remove this payment"
                        className="px-1 text-[15px] leading-none text-subtle hover:text-accent disabled:opacity-35"
                      >
                        ×
                      </button>
                    )}
                  </td>
                ) : null}
              </tr>
              );
            })}
          </tbody>
        </table>
      )}


      {error ? <p className="text-[13px] text-accent">{error}</p> : null}
      {(opening === "invoice" || opening === "balance") && ctx && (
        <NewInvoiceDialog
          sendAfter={opening === "balance"}
          orderId={orderId}
          orderNumber={ctx.orderNumber}
          total={ctx.total}
          unbilled={ctx.unbilled}
          hasCustomer={ctx.hasCustomer}
          noTaxRate={ctx.noTaxRate}
          defaultDepositRate={ctx.defaultDepositRate}
          from={ctx.from}
          onClose={() => setOpening(null)}
        />
      )}
      {opening === "payment" && ctx && (
        <NewPaymentDialog
          orderId={orderId}
          orderNumber={ctx.orderNumber}
          openInvoices={ctx.openInvoices}
          today={today}
          onClose={() => setOpening(null)}
          onOrderPayment={afterOrderPayment}
        />
      )}
      {refunding && memoDelivery && mc && memoInvoiceOf(refunding) ? (
        <IssueCreditMemo
          refund
          orderId={orderId}
          orderNumber={mc.orderNumber}
          delivery={memoDelivery}
          invoices={mc.invoices}
          invoiceId={memoInvoiceOf(refunding)!}
          reasons={mc.reasons}
          standing={mc.standing}
          note=""
          onClose={() => setRefunding(null)}
        />
      ) : refunding && (
        <RefundPayment
          paymentId={refunding.id}
          amount={refunding.refundable ?? Number(refunding.amount ?? 0)}
          method={(refunding.note ?? "").replace(/^Pay link · /, "") || null}
          processor={refundProcessor(refunding) ?? "square"}
          onClose={() => setRefunding(null)}
        />
      )}
      {/* Asked only once the balance is clear — see `afterOrderPayment`. */}
      {offer && (
        <WorkflowOffer
          orderId={orderId}
          consequences={offer}
          onClose={() => setOffer(null)}
          title="Paid in full"
        />
      )}
    </section>
    </div>
  );
}
