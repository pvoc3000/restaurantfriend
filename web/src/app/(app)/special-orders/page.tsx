import { dayMarks, markedDates, type DayMark } from "@/lib/calendarMarks";
import { fetchEntries } from "@/lib/calendarQueries";
import { readLayerColors } from "@/lib/calendarColors";
import type { SubscriptionEventRow } from "@/lib/calendarFeeds";
import { cookies } from "next/headers";

import { createClient } from "@/lib/supabase/server";
import { getAppSession } from "@/lib/session";
import { daysAfter, renderedAt, serverTimeZone, todayInTimeZone } from "@/lib/today";
import type { RawSearchParams } from "@/lib/filterMenus";
import { filtersOffInParams, parseFilterSearch } from "@/lib/filterMenus";
import {
  SPECIAL_ORDER_VIEW_COOKIE,
  hasViewParams,
  parseSpecialOrderView,
} from "@/lib/specialOrderView";
import { orderTotals, readSettings, topUpWindow, type MoneyPayment } from "@/lib/specialOrders";
import { orderRangeBounds } from "@/lib/specialOrderRange";
import {
  SpecialOrdersList,
  type SpecialOrderRow,
} from "@/components/specialOrders/SpecialOrdersList";
import { canEditPage } from "@/lib/pageAccess";
import { searchWords } from "@/lib/searchQuery";

/**
 * The special orders work queue.
 *
 * ORG-WIDE (decision 8) — no `location_id` filter anywhere below, and the
 * screen is exempt from `InactiveLocationGate` for the same reason
 * `/employees` is. Kitchen and pickup shop are filter MENUS.
 *
 * THE MONEY IS DERIVED HERE, on the server, from the lines and the payments
 * (decision 6). That is three queries instead of one, and it is the price of
 * having no stored total to drift: FileMaker kept `Order_Subtotal` AND
 * `Order_Subtotal2`, by era, and 50 of its 8,330 orders no longer reproduce
 * either from their own lines.
 *
 * Both child sweeps PAGINATE. `special_order_items` holds 47,827 rows and
 * `order_payments` (140's view of the ledger) 6,495 — well past PostgREST's
 * silent 1,000-row cap,
 * which returns a short array and no error. A 500-order page can easily carry
 * more than a thousand lines.
 */
export default async function SpecialOrdersPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const params = await searchParams;
  const session = await getAppSession();
  const supabase = await createClient();

  /**
   * THE VIEW THE READER LAST HAD, when this request carries none of its own.
   *
   * The filters live in the URL, so a reload keeps them and a breadcrumb brings
   * them back; what they did not survive was a HARD load, because the nav's
   * `paths` memory is in-session only and the menu's link is a bare
   * `/special-orders`. See `lib/specialOrderView` for why this is a cookie and
   * why it REPLACES rather than merges.
   *
   * It has to happen HERE and not only in the browser: the window a few lines
   * down is chosen from `view`, so a client-side restore would query a month of
   * orders and then filter to a view that wanted a decade.
   */
  const remembered = parseSpecialOrderView(
    (await cookies()).get(SPECIAL_ORDER_VIEW_COOKIE)?.value
  );
  const viewParams = hasViewParams(params) ? params : { ...params, ...remembered };

  const timeZone = session.orgSettings.timezone ?? serverTimeZone();
  const today = todayInTimeZone(timeZone);
  const settings = readSettings(session.orgSettings);

  /**
   * DECISION 13'S TOP-UP, and one of the two moments it happens.
   *
   * Standing orders materialize themselves rather than waiting for anybody to
   * press Instantiate, which Mark forgot often enough to ask for this. Opening
   * the list is the first of the two moments the orders have to be REAL —
   * generating a production schedule is the other — so it runs here, BEFORE
   * the query below, or the days it makes would not appear until the next
   * load.
   *
   * Idempotent on `(standing_order_id, event_date)`, which is what makes it
   * safe on every render including `router.refresh()`: a second call over a
   * full horizon creates nothing and burns no order number.
   *
   * IT MUST NOT BE ABLE TO BREAK THIS SCREEN. 092 widened the select policy to
   * every member, so staff read this list — and 099 answers them with
   * `skipped: "role"` rather than raising, for exactly that reason. What is
   * left is the migration not being applied at all, which is reported as one
   * muted line rather than in place of the list: a list with no wholesale days
   * in it looks entirely normal, which is the whole reason to say so.
   */
  const horizon = topUpWindow(today, settings.horizonDays);
  const { error: topUpError } = await supabase.rpc("ensure_standing_orders_materialized", {
    p_org_id: session.membership.org_id,
    p_from: horizon.from,
    p_through: horizon.through,
    p_order_id: null,
  });

  /**
   * The window. Twelve years and 8,330 orders is not a list, so the server
   * fetches only the dates the filter is asking for — and says when it is
   * capped.
   *
   * IT RESOLVES THE SAME TOKEN THE PICKER DOES (`lib/specialOrderRange`,
   * 2026-09-20). This used to be `view === "past" || view === "all"` with a
   * hard-coded month of slack and a comment warning that the two must be kept
   * in step by hand — "a window that disagrees with the filter shows an empty
   * list and blames the filter for it". They cannot disagree now: one function
   * turns the token into dates, and the query and the control each ask it.
   *
   * It is also what makes the picker's CALENDAR work at all. The old window
   * was a month back at the widest unless you said `past` or `all`, so a range
   * tapped in 2024 would have filtered rows the server never loaded.
   *
   * A null bound is all time — no date filter, the old `showAll`. And a record
   * with NO event date (every template and standing order) survives every
   * window, or the Kind menu would lead to an empty list.
   */
  // WHICH ORDERS HAVE A CUSTOMER'S EMAIL WAITING FOR A REPLY (214), and since
  // when — the oldest unanswered message per order. Org-wide off the partial
  // index, so a handful of rows. Read BEFORE the orders, because the window
  // lets these through whatever their date (below). A failed read (214 unapplied, or a role RLS
  // does not let read the mail) is no marks, never a broken list.
  const waitingSince = new Map<string, string>();
  {
    const { data } = await supabase
      .from("special_order_messages")
      .select("order_id, sent_at")
      .eq("org_id", session.membership.org_id)
      .eq("direction", "in")
      .is("handled_at", null)
      .order("sent_at", { ascending: true })
      .limit(1000);
    for (const m of data ?? []) {
      if (!waitingSince.has(m.order_id as string)) waitingSince.set(m.order_id as string, m.sent_at as string);
    }
  }

  const view = Array.isArray(viewParams.view) ? viewParams.view[0] : viewParams.view;
  const bounds = orderRangeBounds(view, today);

  let query = supabase
    .from("special_orders")
    .select(
      `id, number, kind, status, todo, flag_reason, flag_source, created_at, title, event_date, event_time,
       fulfillment, standing_days, standing_order_id, ignore_balance, square_item,
       tax_rate, discount_amount, discount_rate, delivery_charge, rush_fee, rush_rate,
       quote_sent_at, quote_returned_at, invoice_sent_at, invoice_paid_at,
       receipt_sent_at, delivery_scheduled_at, order_printed_at, order_scheduled_at,
       location_id, kitchen_location_id, customer_id, delivery_address,
       customers ( id, first_name, last_name, company )`
    )
    .eq("org_id", session.membership.org_id)
    .order("event_date", { ascending: false })
    .limit(500);

  /**
   * A SEARCH RUNS ON THE SERVER, past the 500 cap (Mark, 2026-11-03): the
   * database matches every word (`lib/searchQuery`), across what the client
   * searches — number, title, to-do and the customer. One `or` per word, which
   * PostgREST ANDs.
   *
   * IT SEARCHES WITHIN THE WINDOW (Mark, 2026-12-08). From 2026-11-03 a search
   * looked past the dates by itself; now the search refines the filters and
   * `ui/FilterToggle` is how you set them aside, so the window is lifted only
   * when the filters are OFF (`?filters=off`) — searching or not.
   */
  const search = parseFilterSearch(viewParams).trim();
  const filtersOff = filtersOffInParams(viewParams);
  const words = searchWords(search);
  for (const w of words) {
    const clauses = [`number.ilike.*${w}*`, `title.ilike.*${w}*`, `todo.ilike.*${w}*`];
    const { data: customerHits } = await supabase
      .from("customers")
      .select("id")
      .or(`first_name.ilike.*${w}*,last_name.ilike.*${w}*,company.ilike.*${w}*`)
      .limit(100);
    if (customerHits?.length)
      clauses.push(`customer_id.in.(${customerHits.map((c) => c.id).join(",")})`);
    query = query.or(clauses.join(","));
  }
  if (bounds && !filtersOff) {
    query = query.or(
      [
        `and(event_date.gte.${bounds.from},event_date.lte.${bounds.to})`,
        "event_date.is.null",
        // AN ORDER WITH A CUSTOMER'S EMAIL WAITING IS LOADED WHATEVER ITS DATE
        // (Mark, 2026-11-04): a reply to last spring's order lands on that
        // order, and the list is the only place anybody would see it. The list
        // pins these above the days (`SpecialOrdersList`).
        ...(waitingSince.size ? [`id.in.(${[...waitingSince.keys()].join(",")})`] : []),
      ].join(",")
    );
  }

  const { data: orders, error } = await query;

  if (error) {
    return (
      <p className="text-sm text-accent">
        Could not load special orders: {error.message}
        {error.message.includes("special_orders") ? (
          <span className="mt-2 block text-muted">
            If this names a missing relation, migration 051 has not been applied yet.
          </span>
        ) : null}
      </p>
    );
  }

  const ids = (orders ?? []).map((o) => o.id as string);

  const lines = new Map<string, { qty: number | null; unit_price: number | null; taxable: boolean }[]>();
  const payments = new Map<string, MoneyPayment[]>();

  if (ids.length > 0) {
    // `.order()` before `.range()`, always — without it the pages overlap and
    // an order silently loses lines, which here would understate its total.
    for (let from = 0; ; from += 1000) {
      const { data, error: lineError } = await supabase
        .from("special_order_items")
        .select("order_id, qty, unit_price, taxable")
        .in("order_id", ids)
        .order("id")
        .range(from, from + 999);
      if (lineError) {
        return <p className="text-sm text-accent">Could not load order lines: {lineError.message}</p>;
      }
      for (const l of data ?? []) {
        const list = lines.get(l.order_id as string) ?? [];
        list.push({ qty: l.qty as number, unit_price: l.unit_price as number, taxable: l.taxable as boolean });
        lines.set(l.order_id as string, list);
      }
      if (!data || data.length < 1000) break;
    }

    for (let from = 0; ; from += 1000) {
      const { data, error: payError } = await supabase
        .from("order_payments")
        .select("order_id, amount, credit_memo_id")
        .in("order_id", ids)
        .order("id")
        .range(from, from + 999);
      if (payError) {
        return <p className="text-sm text-accent">Could not load payments: {payError.message}</p>;
      }
      for (const p of data ?? []) {
        const list = payments.get(p.order_id as string) ?? [];
        list.push({ amount: p.amount as number, credit_memo_id: (p.credit_memo_id as string | null) ?? null });
        payments.set(p.order_id as string, list);
      }
      if (!data || data.length < 1000) break;
    }
  }

  // WHICH ORDERS A CUSTOMER INVOICE BILLS (124): bulk Record Payment skips
  // them, and Create Invoice bills only what they do not (176). A failed read
  // (124 unapplied) leaves every order unbilled, which is what they were
  // before it.
  const invoiceOf = new Map<string, string>();
  const billedOf = new Map<string, number>();
  if (ids.length > 0) {
    for (let from = 0; ; from += 1000) {
      const { data, error: invoiceError } = await supabase
        .from("customer_invoice_lines")
        .select("special_order_id, invoice_id, amount, kind, customer_invoices!inner ( voided_at, revision_of, sent_at )")
        .in("special_order_id", ids)
        .is("customer_invoices.voided_at", null)
        .order("id")
        .range(from, from + 999);
      if (invoiceError) break;
      for (const l of data ?? []) {
        const order = l.special_order_id as string;
        // 139: the invoice billing its BALANCE — a deposit invoice does not
        // stop the list's Record Payment.
        if (l.kind === "balance") invoiceOf.set(order, l.invoice_id as string);
        // What is BILLED counts every line, a deposit's too, and not a draft
        // revision's: the invoice it would replace is still the bill (143).
        const inv = l.customer_invoices as unknown as { revision_of: string | null; sent_at: string | null } | null;
        if (inv?.revision_of && !inv.sent_at) continue;
        billedOf.set(order, (billedOf.get(order) ?? 0) + Number(l.amount || 0));
      }
      if (!data || data.length < 1000) break;
    }
  }

  // WHAT THE CALENDAR SAYS ABOUT THE DAYS ON SCREEN (Mark, 2026-10-10): typed
  // entries and subscribed events between the first and last event date in the
  // list, drawn under each day's band. Two small reads, bounded by those dates;
  // a failure (the tables predate nothing here, but RLS can say no) is no
  // marks, never a broken list.
  const eventDates = [
    ...new Set((orders ?? []).map((o) => o.event_date as string | null).filter((d): d is string => Boolean(d))),
  ].sort();
  let marks: Record<string, DayMark[]> = {};
  let markCalendars: { id: string; name: string }[] = [];
  if (eventDates.length > 0) {
    // FROM the first order (or today, if that is earlier) TO the last order or
    // sixty days out, whichever is later — so an upcoming closure shows even
    // past the last booking — and never outside the window the list itself is
    // showing. Bounded on purpose: "Future" runs to the end of time.
    const first = eventDates[0];
    const last = eventDates[eventDates.length - 1];
    const ahead = daysAfter(today, 60);
    let span = { from: first < today ? first : today, to: last > ahead ? last : ahead };
    if (bounds && !filtersOff) {
      span = {
        from: bounds.from > span.from ? bounds.from : span.from,
        to: bounds.to < span.to ? bounds.to : span.to,
      };
    }
    const [{ entries }, subs, feedEvents] = await Promise.all([
      fetchEntries(supabase, span),
      supabase
        .from("calendar_subscriptions")
        .select("id, name, color")
        .eq("is_active", true)
        .order("name"),
      supabase
        .from("calendar_subscription_events")
        .select("id, subscription_id, starts_on, ends_on, start_time, title, place")
        .gte("ends_on", span.from)
        .lte("starts_on", span.to)
        .order("starts_on")
        .order("id")
        .limit(1000),
    ]);
    const events = (feedEvents.data ?? []) as SubscriptionEventRow[];
    markCalendars = ((subs.data ?? []) as { id: string; name: string }[]).map((c) => ({
      id: c.id,
      name: c.name,
    }));
    marks = dayMarks({
      // The order days AND every day the calendar marks, orders or not.
      dates: [...eventDates, ...markedDates(entries, events, span)],
      entries,
      feedEvents: events,
      subscriptions: (subs.data ?? []) as { id: string; name: string; color: string | null }[],
      colors: readLayerColors(session.orgSettings),
      locations: session.locations,
    });
  }

  // Codes rather than ids on the row: the list groups, filters and prints by
  // code, and `session.locations` is the FULL list so an order at a closed
  // shop still shows which one instead of an em dash.
  const codeOf = (id: string | null) =>
    id ? session.locations.find((l) => l.id === id)?.code ?? null : null;

  const rows: SpecialOrderRow[] = (orders ?? []).map((o) => {
    const raw = o as unknown as Record<string, unknown>;
    const money = {
      tax_rate: raw.tax_rate as number | null,
      discount_amount: raw.discount_amount as number | null,
      discount_rate: raw.discount_rate as number | null,
      delivery_charge: raw.delivery_charge as number | null,
      rush_fee: raw.rush_fee as number | null,
      rush_rate: raw.rush_rate as number | null,
      ignore_balance: raw.ignore_balance as boolean,
    };
    return {
      ...(raw as unknown as SpecialOrderRow),
      ...money,
      ignore_balance: Boolean(raw.ignore_balance),
      location_code: codeOf(raw.location_id as string | null),
      kitchen_code: codeOf(raw.kitchen_location_id as string | null),
      customer: (raw.customers as SpecialOrderRow["customer"]) ?? null,
      invoice_id: invoiceOf.get(o.id as string) ?? null,
      invoice_billed: billedOf.has(o.id as string)
        ? Math.round((billedOf.get(o.id as string) ?? 0) * 100) / 100
        : null,
      totals: orderTotals(money, lines.get(o.id as string) ?? [], payments.get(o.id as string) ?? [], settings.rush),
      waiting_since: waitingSince.get(o.id as string) ?? null,
    };
  });

  return (
    <SpecialOrdersList
      rows={rows}
      searchLoaded={search}
      filtersOffLoaded={filtersOff}
      today={today}
      thresholds={settings.attention}
      canWrite={canEditPage(session.membership.role, "/special-orders")}
      orgId={session.membership.org_id}
      kitchens={session.activeLocations.map((l) => ({ id: l.id, code: l.code }))}
      defaultLocationId={session.activeLocation?.id ?? null}
      takenBy={session.membership.display_name ?? session.email}
      initialFilters={viewParams}
      initialSearch={parseFilterSearch(viewParams)}
      capped={rows.length === 500}
      topUpError={topUpError?.message ?? null}
      dayMarks={marks}
      markCalendars={markCalendars}
      nowMs={renderedAt()}
    />
  );
}
