-- ============================================================================
-- 229 — THE PAY PAGE'S PAID IS MONEY; A CREDIT MEMO IS CREDITED
-- ============================================================================
-- Mark, 2026-11-30: "fix the pay page too", after 228's sibling change to the
-- order screens (an order's Paid is money; memo rows are Credited).
--
-- `pay_token_state` reports `paid` as `customer_invoice_paid`, which sums every
-- application on the invoice — a credit memo's included (218). So an invoice
-- with a memo against it read the memo inside "Paid". It now reports `paid` as
-- money only and `credited` beside it. `balance` is untouched: it is what
-- `claim_pay_token` hands `square-pay` to charge, and it was already right.
-- `customer_invoice_paid` itself is NOT changed — settlement, the paid stamp
-- and every refusal read it, and for them a memo does settle the invoice.
--
-- THE LIVE BODY (pg_get_functiondef, 2026-11-30; it is 143's), one change,
-- marked "229". `pay_by_token` passes the state through, so the page sees
-- `credited` without a change there.
--
-- Run after 228. Wrap in begin/commit. RERUNNABLE.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.pay_token_state(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  t   record;
  inv record;
  v_paid numeric(10,2);
  v_credited numeric(10,2);                                          -- <<< 229
begin
  if p_token is null or length(p_token) < 16 then
    return jsonb_build_object('state', 'unknown');
  end if;

  select * into t from special_order_pay_tokens where token = p_token;
  if not found or t.document_snapshot is null or t.total is null then
    return jsonb_build_object('state', 'unknown');
  end if;

  select * into inv from customer_invoices where id = t.customer_invoice_id;
  if not found then
    return jsonb_build_object('state', 'unknown');
  end if;
  -- 143: a sent revision replaces this invoice.
  if exists (select 1 from customer_invoices r
              where r.revision_of = inv.id and r.sent_at is not null and r.voided_at is null) then
    return jsonb_build_object('state', 'superseded');
  end if;
  if inv.voided_at is not null then
    return jsonb_build_object('state', 'cancelled');
  end if;
  if inv.processor = 'quickbooks' then
    return jsonb_build_object('state', 'superseded');
  end if;
  if (select coalesce(sum(amount), 0) from customer_invoice_lines where invoice_id = inv.id) <> t.total then
    return jsonb_build_object('state', 'superseded');
  end if;
  v_paid := customer_invoice_paid(inv.id);
  -- <<< 229: a credit memo applied here is credit, not money. The balance
  -- (and so what Square charges) is unchanged; only `paid` is split.
  select coalesce(sum(a.amount), 0) into v_credited
    from payment_applications a
   where a.customer_invoice_id = inv.id and a.credit_memo_id is not null;
  if t.total - v_paid <= 0 then
    return jsonb_build_object('state', 'paid', 'invoice', t.document_snapshot,
                              'total', t.total, 'paid', v_paid - v_credited,      -- <<< 229
                              'credited', v_credited);
  end if;

  if t.superseded_at is not null then
    return jsonb_build_object('state', 'superseded');
  end if;

  return jsonb_build_object(
    'state', 'open',
    'invoice', t.document_snapshot,
    'total', t.total,
    'paid', v_paid - v_credited,                                       -- <<< 229
    'credited', v_credited,                                            -- <<< 229
    'balance', t.total - v_paid,
    'org_id', t.org_id,
    'customer_invoice_id', t.customer_invoice_id,
    'claimed_until', t.claimed_until
  );
end;
$function$;

revoke all on function public.pay_token_state(text) from public, anon, authenticated;
