-- 234 - scheduling production makes a special order an Order.
--
-- Mark, 2026-12-10, after a test order (SO-10308) reached DF02's night while
-- still a lead: "if someone pushes a special order to production, the status
-- should be 'order'". Asked whether to refuse or promote, he chose PROMOTE.
--
-- Generate (Tomorrow, /schedules) still pulls only orders already at Order
-- (pullReadiness); this is the order record's Schedule Production, which
-- accepted any order that was not cancelled. The function is the live
-- definition with one change, marked 234. An order is never moved DOWN, and a
-- cancelled one is still refused above. Grants are unchanged (create or
-- replace keeps them).

CREATE OR REPLACE FUNCTION public.schedule_special_order(p_order_id uuid, p_date date, p_today date, p_title text, p_lines jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_org_id     uuid;
  v_kind       text;
  v_status     text;
  v_number     text;
  v_existing   uuid;
  v_loc_id     uuid;
  v_kitchen_id uuid;
  v_sells      uuid;
  v_kitchen    uuid;
  v_scheduled  date;
  v_sched_id   uuid;
  v_bad        text;
  v_lines      integer;
  v_par_total  numeric;
begin
  if p_order_id is null then
    raise exception 'no order given';
  end if;
  if p_date is null then
    raise exception 'no date given';
  end if;
  -- THE ORG'S CALENDAR DAY, PASSED IN, NEVER `current_date`. Postgres answers
  -- that in UTC, so after 4pm Pacific it is tomorrow and the stamp would date
  -- an act to a day that has not happened. `lib/today` already computes it and
  -- every caller of this holds it.
  if p_today is null then
    raise exception 'no calendar day given';
  end if;

  select o.org_id, o.kind, o.status, o.number, o.production_schedule_id,
         o.location_id, o.kitchen_location_id, o.order_scheduled_at
    into v_org_id, v_kind, v_status, v_number, v_existing,
         v_loc_id, v_kitchen_id, v_scheduled
    from special_orders o
   where o.id = p_order_id;

  -- RLS decides what this select can see, so "not found" and "not yours" are
  -- the same sentence on purpose — an error that told them apart would say
  -- whether an order exists to somebody who may not read it.
  if v_org_id is null then
    raise exception 'no such special order';
  end if;

  -- 051's `special_orders_status_iff_order` makes `status` null exactly when
  -- `kind` is not 'order', so a template or a standing order has no workflow to
  -- advance and nothing yet to bake.
  if v_kind is distinct from 'order' then
    raise exception 'only an order can be scheduled; this is a %', v_kind;
  end if;
  if v_status = 'cancelled' then
    raise exception 'order % is cancelled', v_number;
  end if;

  -- One schedule per order, and the order itself is the record of that. This
  -- is what makes the whole lock/unschedule cycle a state you can read off one
  -- column rather than infer.
  if v_existing is not null then
    raise exception 'order % is already scheduled; unschedule it first', v_number;
  end if;

  v_kitchen := coalesce(v_kitchen_id, v_loc_id);
  v_sells   := coalesce(v_loc_id, v_kitchen_id);
  if v_kitchen is null then
    raise exception
      'order % has no kitchen and no pickup shop, so there is nowhere to make it',
      v_number;
  end if;

  if p_lines is null or jsonb_array_length(p_lines) = 0 then
    raise exception 'order % has nothing to make', v_number;
  end if;

  -- ------------------------------------------------------------------------
  -- Validate the payload. Each of these is a way a wrong or stale client could
  -- otherwise put something on a kitchen sheet that nobody ordered.
  -- ------------------------------------------------------------------------
  -- A TEMP TABLE WOULD BE THE OBVIOUS SHAPE AND IS THE WRONG ONE: PL/pgSQL
  -- caches a statement's plan against the relation's OID, and a temp table
  -- recreated on the next call has a new one, so the second invocation in a
  -- session fails with "relation with OID ... does not exist".
  -- `jsonb_to_recordset` is the same reading with no relation to go stale, and
  -- the column list below is the payload's contract, stated once.
  if exists (
    select 1 from jsonb_to_recordset(p_lines)
      as d(item_id uuid, item_name text, par numeric)
     where d.item_id is null or nullif(btrim(coalesce(d.item_name, '')), '') is null
  ) then
    raise exception 'every line needs an item and a name';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_lines) as d(par numeric)
     where d.par is null or d.par <= 0
  ) then
    raise exception 'every line needs a quantity above zero';
  end if;

  -- Not merely "is a production item" — is a production item THIS ORDER ASKS
  -- FOR. Without the second half, a caller holding one order's id could
  -- schedule any item in the catalog against it.
  select string_agg(distinct d.item_id::text, ', ')
    into v_bad
    from jsonb_to_recordset(p_lines) as d(item_id uuid)
   where not exists (
     select 1
       from special_order_items li
       join production_items pi on pi.id = li.production_item_id
      where li.order_id = p_order_id
        and li.production_item_id = d.item_id
        and pi.org_id = v_org_id);
  if v_bad is not null then
    raise exception 'these items are not on order %: %', v_number, v_bad;
  end if;

  -- NO UNIQUENESS CHECK, deliberately. 069 exempts special-order lines from
  -- the key because a repeated (item, cut) is the normal case: HAPPY has two
  -- P's, and two Mini lines differing only by a note are two different things
  -- to make. One order line, one schedule line.

  -- ------------------------------------------------------------------------
  -- Commit
  -- ------------------------------------------------------------------------
  insert into production_schedules
    (org_id, schedule_date, location_id, kitchen_location_id,
     source, source_ref, title, generated_by)
  values
    (v_org_id, p_date, v_sells, v_kitchen,
     'special_order', p_order_id, nullif(btrim(coalesce(p_title, '')), ''), auth.uid())
  returning id into v_sched_id;

  insert into production_schedule_items
    (org_id, schedule_id, item_id, item_name, item_type, subtype, finish, size,
     tally_box_size, tray_capacity, par, par_source, note, sort)
  select
    v_org_id, v_sched_id, d.item_id, btrim(d.item_name),
    nullif(d.item_type, ''), nullif(d.subtype, ''),
    nullif(d.finish, ''), nullif(d.size, ''),
    -- The COUNTING artefacts come from the catalog, not from the order: a box
    -- of six and a tray of twenty-four are facts about the donut, and the
    -- defaults are 037's own. `tray_number` and `tray_band` stay null — a
    -- special-order line has no tray and sorts last, which 040 says in as many
    -- words. `planned_par` stays null: nothing planned this.
    coalesce(pi.tally_box_size, 6),
    coalesce(pi.tray_capacity, 24),
    d.par, 'special_order', nullif(btrim(coalesce(d.note, '')), ''),
    coalesce(d.sort, 0)
  from jsonb_to_recordset(p_lines)
    as d(item_id uuid, item_name text, item_type text, subtype text,
         finish text, size text, par numeric, note text, sort integer)
  join production_items pi on pi.id = d.item_id;

  select count(*), coalesce(sum(li.par), 0)
    into v_lines, v_par_total
    from production_schedule_items li
   where li.schedule_id = v_sched_id;

  -- The two stamps, in the same transaction as the document they describe.
  --
  -- `order_scheduled_at` takes TODAY, not `p_date`. Every stage date beside it
  -- records the day the ACT happened — a quote sent, an order printed — and
  -- the day production was scheduled FOR is on the schedule itself. Only when
  -- EMPTY, which is SendDocument's rule: a second act does not move a date
  -- somebody's paperwork already carries.
  update special_orders o
     set production_schedule_id = v_sched_id,
         order_scheduled_at = coalesce(o.order_scheduled_at, p_today),
         -- <<< 234: SCHEDULED MEANS ORDER (Mark, 2026-12-10: "if someone pushes
         -- a special order to production, the status should be 'order'"). A
         -- lead, quote or invoice moves up; 054's trigger writes the "Status"
         -- History line. The to-do follows 121's rule for an order paid
         -- online: a stage's to-do that no longer applies becomes Print Order
         -- while the order sheet is unprinted, and is cleared once it is.
         status = case when o.status in ('lead', 'quote', 'invoice')
                         then 'order' else o.status end,
         todo = case
                  when o.status in ('lead', 'quote', 'invoice')
                   and (o.todo is null or btrim(o.todo) = ''
                        or o.todo in ('Respond to Email/Call', 'Send Quote',
                                      'Send Invoice', 'Invoice Overdue!'))
                    then case when o.order_printed_at is null
                              then 'Print Order' end
                  else o.todo
                end
         -- >>> 234
   where o.id = p_order_id;

  -- 054's trigger watches columns, and deliberately does NOT watch the stage
  -- dates or `production_schedule_id` — so the biggest act in this module would
  -- otherwise leave no trace in its own history. Written here for the same
  -- reason `Duplicated from order N` is: a fact about the order with no watched
  -- column behind it.
  insert into special_order_events (org_id, order_id, author_id, message)
  values (v_org_id, p_order_id, auth.uid(),
          format('Production scheduled for %s at %s — %s lines, %s to make',
                 to_char(p_date, 'FMDy FMMon FMDD'),
                 (select l.code from locations l where l.id = v_kitchen),
                 v_lines, trim_scale(v_par_total)));

  -- 040's own "no lines -> no document" rule. Unreachable given the empty-payload
  -- guard above, and kept because a silent empty schedule is worse than a raise.
  if v_lines = 0 then
    raise exception 'order % produced no schedule lines', v_number;
  end if;

  return jsonb_build_object(
    'schedule_id', v_sched_id,
    'order_id',    p_order_id,
    'number',      v_number,
    'date',        p_date,
    'sells',       v_sells,
    'kitchen',     v_kitchen,
    'lines',       v_lines,
    'par_total',   v_par_total,
    'scheduled_at_was_already_set', v_scheduled is not null
  );

-- The `production_schedule_id is null` test above is the rule; the partial
-- unique index is the backstop for two calls racing past it. Without this a
-- double-click answers with a raw 23505 naming an index.
exception when unique_violation then
  raise exception 'order % is already scheduled for that day', v_number;
end $function$;

notify pgrst, 'reload schema';
