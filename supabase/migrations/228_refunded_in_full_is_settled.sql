-- ============================================================================
-- 228 — AN ORDER REFUNDED IN FULL IS SETTLED: sell it again as a new order
-- ============================================================================
-- Mark, 2026-11-30, on SO-10222: "Build A: lock it".
--
-- SO-10222 was invoiced (INV-10072), paid by pay link, then canceled and
-- refunded with Refund… ▸ All (CM-10003, $118.64). Twelve days later the
-- customer came back; the order was edited while still canceled (date, seven
-- quantities), un-canceled, re-quoted and approved online. It then read
-- "Paid $118.64", and the next invoice would have billed only what was ADDED
-- ($82.65, by 176's rule) instead of the whole order.
--
-- WHY. 220 decided that a refund of anything but a short is money given back
-- "on a sale that stands": CM-10003's lines do not correct billing, INV-10072
-- still bills the order, and the memo counts toward the order's Paid. That is
-- right for a sale that happened. A sale that was called off and then edited
-- back to life is a different sale on the same record, and every reader of an
-- order's money (Paid, what is left to bill, "Less invoice", the memo's own
-- billed − given-back) assumes one record is one sale.
--
-- THE RULE. Once everything an order's invoices billed has been given back by
-- credit memos, its billing is settled. It still reads, its notes and contact
-- still change, and it can be CANCELED; but its items, its money, its event
-- date and its status (other than to Cancelled) are refused, with the message
-- pointing at Duplicate Order. Mark chose this over teaching the order to bill
-- itself again (option B), which would mean reading Paid from invoices across
-- every order for a case this rare.
--
-- "Given back in full" is 220's `order_refundable(...).total <= 0` on an order
-- whose sent invoices bill something. A PARTIAL refund (delivery, rush, an
-- amount, a short) leaves the order editable, as now: on 2026-11-30 the only
-- other orders with memos (SO-10137, SO-10152, SO-10187) all have something
-- left to give back. SO-10222 is the only order this locks.
--
-- AND IT IS NOT INVOICED AGAIN: `order_invoice_refusal` refuses it, because
-- SO-10222 already carries edits made before this lock existed.
--
-- ESCAPE HATCH for a deliberate one-off repair: `set local
-- rf.refunded_order_edit = 'on'` inside the repairing transaction.
--
-- Run after 227. Wrap in begin/commit. RERUNNABLE.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. The question
-- ----------------------------------------------------------------------------
create or replace function public.special_order_refunded_in_full(p_order uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select sum(p.amount) from order_prior_invoice_lines(p_order, null) p), 0) > 0
     and (select r.total from order_refundable(p_order) r) <= 0;
$$;
revoke all on function public.special_order_refunded_in_full(uuid) from public, anon, authenticated;

-- The memos that did it, for the refusal and the screen: "CM-10003".
create or replace function public.special_order_refund_memo_labels(p_order uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select string_agg(credit_memo_label(m.id), ', ' order by m.number)
    from customer_credit_memos m
   where m.special_order_id = p_order and m.voided_at is null;
$$;
revoke all on function public.special_order_refund_memo_labels(uuid) from public, anon, authenticated;

create or replace function public.special_order_refunded_refusal(p_order uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select o.number || ' was refunded in full (' || coalesce(special_order_refund_memo_labels(p_order), 'credit memo')
         || '), so its items, money, date and status are settled. Use Duplicate Order to sell it again.'
    from special_orders o where o.id = p_order;
$$;
revoke all on function public.special_order_refunded_refusal(uuid) from public, anon, authenticated;


-- ----------------------------------------------------------------------------
-- 2. The order
-- ----------------------------------------------------------------------------
create or replace function public.trg_special_order_refunded_lock()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('rf.refunded_order_edit', true), '') = 'on' then
    return new;
  end if;
  -- Nothing settled changed: notes, contact, flags, to-do and the rest pass
  -- without the (cheaper than it looks, but not free) billing read.
  if (new.event_date, new.tax_rate, new.discount_amount, new.discount_rate,
      new.delivery_charge, new.rush_fee, new.rush_rate)
     is not distinct from
     (old.event_date, old.tax_rate, old.discount_amount, old.discount_rate,
      old.delivery_charge, old.rush_fee, old.rush_rate)
     and (new.status is not distinct from old.status or new.status = 'cancelled') then
    return new;
  end if;
  if special_order_refunded_in_full(new.id) then
    raise exception '%', special_order_refunded_refusal(new.id);
  end if;
  return new;
end;
$$;
revoke all on function public.trg_special_order_refunded_lock() from public, anon, authenticated;

drop trigger if exists trg_special_orders_refunded_lock on special_orders;
create trigger trg_special_orders_refunded_lock
  before update of event_date, status, tax_rate, discount_amount, discount_rate,
                   delivery_charge, rush_fee, rush_rate
  on special_orders
  for each row execute function trg_special_order_refunded_lock();


-- ----------------------------------------------------------------------------
-- 3. Its items
-- ----------------------------------------------------------------------------
-- An item added or removed, or its quantity, price or taxable changed. Its
-- name, notes, sort, Sold as and hide-from-customer stay editable: they change
-- no money.
create or replace function public.trg_special_order_item_refunded_lock()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order uuid := coalesce(new.order_id, old.order_id);
begin
  if coalesce(current_setting('rf.refunded_order_edit', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE'
     and (new.order_id, new.qty, new.unit_price, new.taxable)
         is not distinct from (old.order_id, old.qty, old.unit_price, old.taxable) then
    return new;
  end if;
  -- The order's own delete cascades here: no order row, nothing to protect.
  if tg_op = 'DELETE' and not exists (select 1 from special_orders where id = v_order) then
    return old;
  end if;
  if special_order_refunded_in_full(v_order) then
    raise exception '%', special_order_refunded_refusal(v_order);
  end if;
  return coalesce(new, old);
end;
$$;
revoke all on function public.trg_special_order_item_refunded_lock() from public, anon, authenticated;

drop trigger if exists trg_special_order_items_refunded_lock on special_order_items;
create trigger trg_special_order_items_refunded_lock
  before insert or update or delete on special_order_items
  for each row execute function trg_special_order_item_refunded_lock();


-- ----------------------------------------------------------------------------
-- 4. The screen's read: 220's `order_delivery` IN FULL, plus the lock
-- ----------------------------------------------------------------------------
create or replace function public.order_delivery(p_order uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  o record;
  v_locked boolean;                                                          -- <<< 228
begin
  select * into o from special_orders where id = p_order;
  if not found or o.org_id not in (select user_org_ids()) then
    return null;
  end if;
  v_locked := special_order_refunded_in_full(p_order);                       -- <<< 228
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(to_jsonb(d) order by d.sort nulls last, d.item_id)
                         from order_delivery_items(p_order) d), '[]'::jsonb),
    'unbilled', special_order_unbilled(p_order, null),
    'credited', (select c.total from special_order_credited(p_order) c),
    'refundable', (select to_jsonb(r) from order_refundable(p_order) r),
    'short_decision', o.short_decision,
    'short_decision_note', o.short_decision_note,
    'short_decision_by', (select mb.display_name from org_members mb
                           where mb.user_id = o.short_decision_by and mb.org_id = o.org_id),
    'short_decision_at', o.short_decision_at,
    'refunded_in_full', v_locked,                                            -- <<< 228
    'refunded_by', case when v_locked then special_order_refund_memo_labels(p_order) end   -- <<< 228
  );
end;
$$;


-- ----------------------------------------------------------------------------
-- 5. Not invoiced again: `order_invoice_refusal` (174, THE LIVE BODY, checked
--    against pg_get_functiondef 2026-11-30; one change, marked "228").
-- ----------------------------------------------------------------------------
-- The lock stops new edits; this stops billing edits made BEFORE it (SO-10222
-- already carries $82.65 nobody invoiced). Every create goes through
-- `add_orders_to_customer_invoice`, which asks this function.
CREATE OR REPLACE FUNCTION public.order_invoice_refusal(p_invoice uuid, p_order uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  inv record;
  o record;
  v_left numeric(10,2);
  v_where text;
begin
  select * into inv from customer_invoices where id = p_invoice;
  select * into o from special_orders where id = p_order;
  if o.id is null or o.org_id <> inv.org_id then
    return 'an order that is not this org''s';
  end if;
  if o.kind <> 'order' then
    return 'Order #' || o.number || ' is a template or a standing order, not a day';
  end if;
  if o.status = 'cancelled' then
    return 'Order #' || o.number || ' is cancelled';
  end if;
  -- <<< 228: refunded in full, the sale is over — a new one is a new order.
  if special_order_refunded_in_full(p_order) then
    return special_order_refunded_refusal(p_order);
  end if;
  if o.customer_id is distinct from inv.customer_id then
    return 'Order #' || o.number || ' is ' || coalesce(customer_label(o.customer_id), 'no customer') ||
           '''s, and this invoice is ' || coalesce(customer_label(inv.customer_id), 'someone else') || '''s';
  end if;
  if special_order_collecting_location(p_order) is distinct from inv.location_id then
    select code into v_where from locations where id = special_order_collecting_location(p_order);
    return 'Order #' || o.number || ' collects at ' || coalesce(v_where, 'no shop') ||
           ', and one payment cannot cover two shops';
  end if;
  if exists (select 1 from customer_invoice_lines where invoice_id = p_invoice and special_order_id = p_order) then
    return 'Order #' || o.number || ' is already on this invoice';
  end if;
  -- <<< 174: taxable items and no rate would be billed with no tax. 0 is a
  -- rate (an untaxed order); only an EMPTY one is refused.
  if o.tax_rate is null and coalesce((
       select sum(round(coalesce(i.qty, 0) * coalesce(i.unit_price, 0), 2))
         from special_order_items i
        where i.order_id = p_order and i.taxable), 0) <> 0 then
    return 'Order #' || o.number || ' has taxable items and no tax rate — set one on the order (0% if it is not taxed)';
  end if;
  v_left := special_order_unbilled(p_order, p_invoice);
  if v_left < 0 then
    return 'Order #' || o.number || ' is billed $' || to_char(-v_left, 'FM999999990.00') ||
           ' more than it now comes to — revise the invoice that bills it';
  end if;
  if v_left = 0 then
    return 'Order #' || o.number || ' is already billed in full';
  end if;
  return null;
end;
$function$;


notify pgrst, 'reload schema';
