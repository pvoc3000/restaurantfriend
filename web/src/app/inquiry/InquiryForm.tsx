"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { RequiredMark } from "@/components/ui/RequiredMark";

import { DateField } from "@/components/ui/DateField";
import { TimePicker } from "@/components/ui/TimePicker";
import { createClient } from "@/lib/supabase/client";
import { entryDates } from "@/lib/blackoutDates";
import {
  EMPTY_INQUIRY,
  inquiryBlackoutNotices,
  inquiryBlackoutOn,
  inquiryShopFor,
  inquiryPayload,
  inquiryStateMessage,
  inquiryTimeWindow,
  isRealDate,
  isRealTime,
  NO_INQUIRY_BLACKOUTS,
  NO_INQUIRY_HOURS,
  readInquiryBlackouts,
  readInquiryHours,
  validateInquiry,
  type InquiryBlackouts,
  type InquiryDraft,
  type InquiryErrors,
  type InquiryHours,
  type InquiryShop,
} from "@/lib/inquiry";
import {
  EMPTY_BASKET,
  EMPTY_RULES,
  basketIsEmpty,
  basketLines,
  basketPayload,
  basketProblems,
  estimateTotals,
  readMenu,
  todayIn,
  type Basket,
  type InquiryMenuItem,
  type InquiryRules,
} from "@/lib/inquiryOrder";
import { BasketSummary, OrderBuilder, type DeliveryQuote } from "./OrderBuilder";

/**
 * The customer's whole surface for starting an order.
 *
 * MOBILE-FIRST, because that is where it will be filled in — this link lives on
 * a Square site somebody reached from Instagram on a phone. One column, big
 * type, big targets, no chrome.
 *
 * ---------------------------------------------------------------------------
 * IT FOLLOWS `/q/{token}`, NOT THE APP'S PARTS TABLE
 * ---------------------------------------------------------------------------
 * CLAUDE.md is emphatic that every control in this app is one of ours —
 * `ui/TextInput`, `ui/PickList`, `ui/Checkbox` — and that reaching for a raw
 * `<input>` is nearly always a mistake. That rule is about the SIGNED-IN power
 * tool, whose controls are dense, keyboard-driven and 36px high because a
 * purchaser reads a hundred rows at a desk.
 *
 * The customer-facing surface has its own dress, and `/q/{token}` set it: raw
 * inputs, `h-12`, and `text-[16px]` — sixteen pixels being the exact threshold
 * below which iOS Safari zooms the page on focus, which on a twelve-field form
 * is the difference between usable and infuriating. This is that dress's second
 * page. Do not "fix" it by swapping in the app's controls.
 *
 * ---------------------------------------------------------------------------
 * THE FIELDS ARE THE SQUARE FORM'S, IN ITS ORDER AND ITS WORDS
 * ---------------------------------------------------------------------------
 * Measured off the three real submissions in `FMP Export/Special Orders/`. A
 * customer who has ordered before should recognise the form they are filling
 * in; there is nothing to gain from rewording "Any allergies?".
 *
 * ---------------------------------------------------------------------------
 * THE TWO `<select>`s ARE DELIBERATE, AND THE DATE AND TIME ARE OURS
 * ---------------------------------------------------------------------------
 * CLAUDE.md records that there are no native `<select>`s left in this app,
 * because an OS menu landing in the middle of a screen that looks nothing like
 * it reads as a different application. That argument is about the DESK. On a
 * phone a native select is the platform's own wheel picker — one thumb, no
 * scrolling a 320px panel — and `ui/PickList` portals to the body and
 * positions `fixed`, which is machinery for escaping table cells that this page
 * does not have.
 *
 * The date and time go the OTHER way, to `ui/DateField` / `ui/TimePicker`, and
 * for a reason that is not consistency: those components carry the fix for
 * Safari painting today's date into an empty date input, which on a form whose
 * date starts empty is a customer submitting no date while believing they
 * asked for today. The rule is not "always ours" or "always native" — it is
 * that a control carrying a hard-won bug fix is never re-implemented.
 */
export function InquiryForm({ orgId }: { orgId: string }) {
  const [draft, setDraft] = useState<InquiryDraft>(EMPTY_INQUIRY);
  const [shops, setShops] = useState<InquiryShop[]>([]);
  const [honeypot, setHoneypot] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ title: string; body: string; ok: boolean } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  // THE BASKET (4b). The menu is priced at a SHOP, so it is fetched again when
  // the pickup shop changes — the price a customer sees must be the one 133
  // writes, and that is read at the same shop (`inquiry_price_location`).
  const [menu, setMenu] = useState<InquiryMenuItem[]>([]);
  const [rules, setRules] = useState<InquiryRules>(EMPTY_RULES);
  const [basket, setBasket] = useState<Basket>(EMPTY_BASKET);
  const [blackouts, setBlackouts] = useState<InquiryBlackouts>(NO_INQUIRY_BLACKOUTS);
  const [hours, setHours] = useState<InquiryHours>(NO_INQUIRY_HOURS);
  // The delivery estimate, KEYED BY THE ADDRESS it was worked out for: an
  // edited address makes it stale without an effect to clear it.
  // `from` is the NEAREST shop the estimate measured from (Mark, 2026-10-01):
  // a delivery's kitchen, so the basket is priced there and the lead names it.
  const [quoted, setQuoted] = useState<{ address: string; quote: DeliveryQuote; from: string | null } | null>(null);

  const address = draft.address.trim();
  const deliveryFrom =
    draft.fulfillment === "delivery" && quoted && quoted.address === address ? quoted.from : null;
  const priceLocation =
    draft.fulfillment === "pickup" ? draft.locationId || null : deliveryFrom;

  // BLACKOUT DATES (migrations 181, 182). The shop asked about is the one the
  // inquiry would be made at: the pickup shop, the shop a delivery was
  // measured from, or — with neither yet — the org's default, which is what
  // `create_inquiry` falls to. So the calendar greys out exactly the days the
  // gate would refuse, and changing the shop can change them.
  //
  // WITH NO SHOP NAMED YET — a pickup before its shop is chosen (235 requires
  // one to submit), or a delivery not yet measured — the page judges as 192's
  // routing would: a date is refused only when every shop is off, and the
  // basket is priced at the first shop taking orders that day.
  const unavailable = (date: string) => inquiryBlackoutOn(blackouts, date, priceLocation);
  const upcomingBlackouts = inquiryBlackoutNotices(blackouts, priceLocation).slice(0, 6);
  const routedShop =
    !priceLocation && draft.eventDate ? inquiryShopFor(blackouts, draft.eventDate) || null : null;
  const menuLocation = priceLocation ?? routedShop;

  // OPENING HOURS (migration 200). Judged at the shop the inquiry would be
  // made at — the same one the blackouts and the menu are read for, falling to
  // the org's default when no date has routed it yet. `create_inquiry` checks
  // the same window.
  const timeWindow = inquiryTimeWindow(
    hours,
    menuLocation ?? blackouts.default_location_id,
    draft.eventDate,
    draft.fulfillment,
  );

  // TOMORROW AT THE EARLIEST (migration 201). Today is the org's, not the
  // browser's, because that is the day the gate compares against.
  const today = todayIn(rules.timezone);

  const errors: InquiryErrors = validateInquiry(draft, unavailable, timeWindow, today);
  // A blacked-out date is refused THE MOMENT IT IS IN THE BOX, not after
  // Submit like the other fields: the calendar will not let it be picked, so
  // the only way it gets there is by typing, and somebody who typed it should
  // be told before they fill in the rest of the form.
  const dateRefused =
    isRealDate(draft.eventDate) && (draft.eventDate <= today || unavailable(draft.eventDate) !== null)
      ? errors.eventDate
      : undefined;
  // A time outside the shop's hours is said at once too: the picker offers
  // every hour, so this sentence is how a customer learns the range.
  const timeRefused =
    timeWindow &&
    isRealTime(draft.eventTime) &&
    (draft.eventTime < timeWindow.earliest || draft.eventTime > timeWindow.latest)
      ? errors.eventTime
      : undefined;
  const shown: InquiryErrors = touched
    ? errors
    : {
        ...(dateRefused ? { eventDate: dateRefused } : {}),
        ...(timeRefused ? { eventTime: timeRefused } : {}),
      };

  const empty = basketIsEmpty(basket);
  const lines = useMemo(() => basketLines(basket, menu), [basket, menu]);
  const problems = useMemo(() => basketProblems(basket, menu, rules.minimums), [basket, menu, rules]);

  const delivery: DeliveryQuote =
    draft.fulfillment !== "delivery"
      ? { status: "none" }
      : !rules.delivery_estimate
        ? { status: "unavailable" }
        : !address
          ? { status: "needs_address" }
          : quoted && quoted.address === address
            ? quoted.quote
            : { status: "needs_address" };
  const estimate = estimateTotals({
    lines,
    rules,
    eventDate: draft.eventDate || null,
    today,
    deliveryFee: delivery.status === "ok" ? delivery.fee : null,
  });

  /**
   * THE HYDRATION GUARD, and `/welcome`'s lesson behind it: before React
   * hydrates, `onSubmit` is not attached, so pressing the button makes the
   * BROWSER submit the form natively. There it costs somebody a filled-in form
   * rather than a one-time token, which is still the worst thing this page can
   * do to a person.
   *
   * `useSyncExternalStore` rather than an effect, because setting state in one
   * is what the `set-state-in-effect` lint objects to.
   */
  const ready = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("inquiry_shops", { p_org_id: orgId });
      if (cancelled) return;
      if (error) {
        // A customer never sees a Postgres message. An empty shop list simply
        // renders no shop question, which is a fine form to fill in — but a
        // developer looking at this needs the cause, and the commonest one by
        // far is migration 057 not having been applied.
        console.error("inquiry_shops failed", error.message);
        return;
      }
      setShops((data ?? []) as InquiryShop[]);
    })();
    return () => {
      cancelled = true;
    };
  }, [orgId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("inquiry_blackouts", { p_org_id: orgId });
      if (cancelled) return;
      if (error) {
        // No list means no day is greyed out, and the gate still refuses one
        // (182). The commonest cause is migration 181 not having been applied.
        console.error("inquiry_blackouts failed", error.message);
        return;
      }
      setBlackouts(readInquiryBlackouts(data));
    })();
    return () => {
      cancelled = true;
    };
  }, [orgId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("inquiry_hours", { p_org_id: orgId });
      if (cancelled) return;
      if (error) {
        // No hours means no time is refused here, and the gate still refuses
        // one (200). The commonest cause is migration 200 not having been
        // applied.
        console.error("inquiry_hours failed", error.message);
        return;
      }
      setHours(readInquiryHours(data));
    })();
    return () => {
      cancelled = true;
    };
  }, [orgId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("inquiry_menu", {
        p_org_id: orgId,
        p_location_id: menuLocation,
      });
      if (cancelled) return;
      if (error) {
        // No menu means no builder, and the form is exactly the v1 form —
        // which is a fine form to fill in. The commonest cause by far is
        // migration 132 not having been applied.
        console.error("inquiry_menu failed", error.message);
        return;
      }
      const read = readMenu(data);
      setMenu(read.items);
      setRules(read.rules);
    })();
    return () => {
      cancelled = true;
    };
  }, [orgId, menuLocation]);

  /** Ask `inquiry-delivery-quote` what delivery to this address comes to. On
   *  BLUR, not per keystroke: every call is a paid maps lookup. */
  async function quoteDelivery() {
    if (draft.fulfillment !== "delivery" || !rules.delivery_estimate || !address) return;
    if (quoted && quoted.address === address && quoted.quote.status !== "unavailable") return;
    const asked = address;
    setQuoted({ address: asked, quote: { status: "loading" }, from: null });
    const supabase = createClient();
    const { data, error } = await supabase.functions.invoke("inquiry-delivery-quote", {
      body: { org_id: orgId, address: asked },
    });
    const r = (data ?? {}) as { state?: string; fee?: number; miles?: number; location_id?: string };
    const quote: DeliveryQuote =
      error || !r.state
        ? { status: "unavailable" }
        : r.state === "ok" && typeof r.fee === "number" && typeof r.miles === "number"
          ? { status: "ok", fee: r.fee, miles: r.miles }
          : r.state === "outside_area"
            ? { status: "outside" }
            : { status: "unavailable" };
    const from = typeof r.location_id === "string" ? r.location_id : null;
    setQuoted((prev) => (prev && prev.address === asked ? { address: asked, quote, from } : prev));
  }

  function set<K extends keyof InquiryDraft>(key: K, value: InquiryDraft[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
  }

  async function submit() {
    setTouched(true);
    if (Object.keys(errors).length > 0) return;
    // The basket's own rules — the minimums, a flavour for every message, no
    // character we cannot cut. 133 checks them all again.
    if (problems.length > 0) {
      document.getElementById("summary-heading")?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }

    setBusy(true);
    setFailed(null);
    const supabase = createClient();
    const { data, error } = await supabase.functions.invoke("submit-inquiry", {
      body: inquiryPayload(draft, orgId, honeypot, empty ? null : basketPayload(basket, menu), deliveryFrom),
    });
    setBusy(false);

    if (error) {
      setFailed(
        "Something went wrong sending your inquiry. Please try again, or email " +
          "us directly and we’ll pick it up from there."
      );
      return;
    }

    const state = (data ?? {}) as { state?: string };
    setDone(inquiryStateMessage(state.state ?? ""));
  }

  if (done) {
    return (
      <Shell>
        <h1 className="text-[26px] font-bold uppercase leading-tight tracking-[-0.02em]">
          {done.title}
        </h1>
        <p className="text-[16px] leading-relaxed text-muted">{done.body}</p>
        {!done.ok && (
          <button
            type="button"
            onClick={() => setDone(null)}
            className="h-12 w-full border border-ink text-[14px] font-semibold uppercase tracking-[0.06em] transition-colors hover:bg-ink hover:text-white"
          >
            Go back to the form
          </button>
        )}
      </Shell>
    );
  }

  return (
    <Shell>
      <header className="space-y-2">
        <h1 className="text-[26px] font-bold uppercase leading-tight tracking-[-0.02em]">
          Special order inquiry
        </h1>
        <p className="text-[15px] leading-relaxed text-muted">
          Tell us about your order and we’ll come back to you with a quote.
          Everything we make is custom, so a real person reads every one of
          these.
        </p>
        {/* The key to the mark every required label carries (Mark, 2026-09-24:
            "Indicate the fields that are required by putting a symbol or
            glyph after the label"). Hidden from screen readers, which hear
            "(required)" on each field instead and need no key. */}
        <p aria-hidden className="text-[13px] text-muted">
          <RequiredMark /> Required
        </p>
      </header>

      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label="Full name" required error={shown.name}>
          <input
            type="text"
            value={draft.name}
            autoComplete="name"
            onChange={(e) => set("name", e.target.value)}
            aria-required
            className={inputClass(shown.name)}
          />
        </Field>

        <Field label="Email" required error={shown.email}>
          <input
            type="email"
            inputMode="email"
            value={draft.email}
            autoComplete="email"
            onChange={(e) => set("email", e.target.value)}
            aria-required
            className={inputClass(shown.email)}
          />
        </Field>

        <Field label="Phone number" required error={shown.phone}>
          <input
            type="tel"
            inputMode="tel"
            value={draft.phone}
            autoComplete="tel"
            onChange={(e) => set("phone", e.target.value)}
            aria-required
            className={inputClass(shown.phone)}
          />
        </Field>

        <Field label="Occasion" required hint="Birthday, wedding, office party…" error={shown.occasion}>
          <input
            type="text"
            value={draft.occasion}
            onChange={(e) => set("occasion", e.target.value)}
            aria-required
            className={inputClass(shown.occasion)}
          />
        </Field>

        {/* Pickup or delivery, as two big cells rather than a menu — it is a
            choice of two on a phone, and a native <select> for two options is
            three taps where this is one. */}
        <Field label="Delivery or pickup">
          <div className="flex border border-ink">
            {(["pickup", "delivery"] as const).map((mode, i) => (
              <button
                key={mode}
                type="button"
                onClick={() => set("fulfillment", mode)}
                aria-pressed={draft.fulfillment === mode}
                className={
                  "h-12 flex-1 text-[14px] font-semibold uppercase tracking-[0.06em] " +
                  (i === 1 ? "border-l border-ink " : "") +
                  (draft.fulfillment === mode
                    ? "bg-ink text-white"
                    : "bg-white hover:bg-neutral-100")
                }
              >
                {mode === "pickup" ? "Pickup" : "Delivery"}
              </button>
            ))}
          </div>
        </Field>

        {/* PICKUP ONLY, AND REQUIRED (migration 235, Mark, 2026-12-16).
            "No preference" sent SO-10311 to DF01 by alphabet while the
            customer went to DF02. Shown even before the shops arrive, so the
            error that holds the button is never under a hidden field. */}
        {draft.fulfillment === "pickup" && (
          <Field label="Pickup location" required error={shown.locationId}>
            <select
              value={draft.locationId}
              onChange={(e) => set("locationId", e.target.value)}
              aria-required
              className={inputClass(shown.locationId)}
            >
              <option value="" disabled>
                Choose a shop
              </option>
              {shops.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
        )}

        {/* DELIVERY ONLY (Mark, 2026-09-24: for pickup "not necessary"). What
            was typed survives a switch back to pickup, but only a delivery
            sends it (`inquiryPayload`). */}
        {draft.fulfillment === "delivery" && (
        <Field label="Address" required hint="Where we’re delivering to." error={shown.address}>
          <input
            type="text"
            value={draft.address}
            autoComplete="street-address"
            onChange={(e) => set("address", e.target.value)}
            onBlur={() => void quoteDelivery()}
            aria-required
            className={inputClass(shown.address)}
          />
        </Field>
        )}

        <div className="grid grid-cols-2 gap-4">
          {/* `ui/DateField`, not a raw `<input type="date">`, and that is the
              one place on this page where the app's parts table wins over the
              simpler public dress. SAFARI PAINTS TODAY'S DATE INTO AN EMPTY
              DATE INPUT — its internal edit fields render the current date as
              a ghost whenever the value is "" — so on a form whose date starts
              empty, a customer would see today already filled in, leave it, and
              submit no date at all believing they had asked for today. That
              component is where the fix lives, and copying a second one here is
              how the bug comes back. */}
          <Field label="Date" required error={shown.eventDate}>
            <DateField
              variant="field"
              value={draft.eventDate || null}
              onChange={(next) => set("eventDate", next ?? "")}
              ariaLabel="Date you need it"
              isDisabled={(iso) => iso <= today || unavailable(iso) !== null}
            />
          </Field>
          {/* `ui/TimePicker` beside `ui/DateField`, both in the form box, so
              the two read as one pair (Mark, 2026-09-11: every time in the app
              is our own picker). */}
          <Field label="Time" required error={shown.eventTime}>
            <TimePicker
              variant="field"
              value={draft.eventTime || null}
              onChange={(next) => set("eventTime", next ?? "")}
              ariaLabel="Time you need it"
            />
          </Field>
        </div>

        {/* The dates we are not taking orders for, said before anybody picks
            one (Mark, 2026-10-09: "Makes it clear on the inquiry form that no
            special orders are available on certain dates"). The calendar greys
            the same days; this is for the person who types. */}
        {upcomingBlackouts.length > 0 && (
          <p className="border-l-2 border-mark pl-3 text-[14px] leading-relaxed text-muted">
            We’re not taking special orders for{" "}
            {upcomingBlackouts.map((e, i) => (
              <span key={`${e.starts_on}:${e.ends_on}:${i}`}>
                {i > 0 && (i === upcomingBlackouts.length - 1 ? " or " : ", ")}
                <span className="whitespace-nowrap">{entryDates(e)}</span>
              </span>
            ))}
            .
          </p>
        )}

        {menu.length > 0 && (
          <>
            <OrderBuilder
              menu={menu}
              basket={basket}
              onChange={setBasket}
              minimums={rules.minimums}
            />
            <BasketSummary
              lines={lines}
              problems={problems}
              showProblems={touched}
              estimate={estimate}
              delivery={delivery}
            />
          </>
        )}

        {/* NO "What are you interested in?" any more (Mark, 2026-09-24: "seems
            unnecessary now") — the builder says it, and the box below says the
            rest. `interest` still travels as null, so 058's column and the v1
            form keep working. */}

        {/* THE FALLBACK, always here (Mark: "If they want something we don't
            have the ability to model in this page, we should have a fall back
            option for them"). "Details", with one hint (Mark, 2026-09-24): "We
            definitely want customers to build their order rather than describe
            it" — so the box is worded as support for the build, and as the
            place for what the builder does not have. */}
        <Field
          label="Details"
          hint="More info on what you selected above, or if you couldn’t find what you were looking for, you can describe it here."
        >
          <textarea
            value={draft.description}
            rows={5}
            onChange={(e) => set("description", e.target.value)}
            className="w-full border border-ink px-3 py-2 text-[16px] leading-relaxed outline-none focus:border-2"
          />
        </Field>

        <Field label="Any allergies?">
          <input
            type="text"
            value={draft.allergies}
            onChange={(e) => set("allergies", e.target.value)}
            className={inputClass()}
          />
        </Field>

        {/* THE HONEYPOT. Hidden from people and from screen readers, reachable
            by a bot that fills every input it finds. Its VALUE is posted and
            migration 057 decides what to do about it — a filled one answers
            with the ordinary "received", so a bot cannot tell it was refused. */}
        <div aria-hidden className="hidden">
          <label>
            Company website
            <input
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
            />
          </label>
        </div>

        <p className="border-l-2 border-mark pl-3 text-[14px] leading-relaxed text-muted">
          We need two business days to put an order into production. Sooner than
          that and a rush fee applies — we’ll tell you what it is before you
          commit to anything.
        </p>

        {failed && <p className="text-[15px] text-accent">{failed}</p>}

        <button
          type="submit"
          disabled={busy || !ready}
          className="h-12 w-full border-2 border-ink bg-ink text-[14px] font-semibold uppercase tracking-[0.06em] text-white transition-colors hover:bg-neutral-800 disabled:opacity-35"
        >
          {busy ? "Sending…" : ready ? "Send my inquiry" : "Loading…"}
        </button>

        <p className="text-[13px] text-muted">
          Nothing is ordered or charged here — this starts a conversation.
        </p>
      </form>
    </Shell>
  );
}

function inputClass(error?: string): string {
  // 16px is not a taste: below it, iOS Safari zooms the page on focus.
  return (
    "h-12 w-full border px-3 text-[16px] outline-none focus:border-2 " +
    (error ? "border-accent" : "border-ink")
  );
}

function Field({
  label,
  hint,
  error,
  required = false,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  /** Marks the label (`INQUIRY_REQUIRED`, migration 135). The mark only —
   *  `validateInquiry` and the gate are what actually require it. */
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-[12px] uppercase tracking-[0.12em] text-subtle">
        {label}
        {required && (
          <>
            {" "}
            <RequiredMark />
          </>
        )}
      </span>
      {children}
      {error ? (
        <span className="block text-[13px] text-accent">{error}</span>
      ) : hint ? (
        <span className="block text-[13px] text-muted">{hint}</span>
      ) : null}
    </label>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto w-full max-w-xl space-y-6 px-5 py-10">{children}</main>;
}
