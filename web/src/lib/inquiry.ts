/**
 * The public inquiry form's rules — decision 18 of docs/special-orders-brief.md.
 *
 * Pure, so every one of them can be broken in a fixture rather than in front of
 * a customer. Nothing here touches the DB, React or the DOM.
 *
 * ---------------------------------------------------------------------------
 * THESE RULES ARE STATED TWICE, ON PURPOSE
 * ---------------------------------------------------------------------------
 * Migration 057's `create_inquiry` enforces the same validation in SQL, because
 * it is the gate and a form is only ever a courtesy — anyone can POST past it.
 * So this module is not the authority; it exists so a person is told what is
 * wrong beside the field rather than after a round trip.
 *
 * The pair has to be kept in step by hand. If you change a rule here, change it
 * in 057 too, and vice versa: the fixtures pin this side and the Docker harness
 * pins that one.
 */

import { coveringEntry, spokenDate } from "./blackoutDates";
import { formatTypedTime } from "./timeInput";

/** Every state `create_inquiry` can answer with, and the two the transport can
 *  add. The page never composes a sentence from a code — see
 *  `inquiryStateMessage`. */
export type InquiryState =
  | "created"
  | "received"
  | "unknown_org"
  | "name_required"
  | "contact_required"
  // Migration 135 (Mark, 2026-09-24): email AND phone, the occasion, and the
  // date and time are all required now.
  | "email_required"
  | "phone_required"
  | "phone_invalid"
  | "occasion_required"
  | "date_required"
  | "time_required"
  // Migration 136: a delivery needs an address.
  | "address_required"
  // Migration 235: a pickup needs a shop (SO-10311).
  | "location_required"
  | "email_invalid"
  | "date_invalid"
  | "time_invalid"
  | "fulfillment_invalid"
  // Migration 133 — the basket. The page checks all four first
  // (`lib/inquiryOrder`), so a customer only meets these past a stale menu.
  // The exception was 133's 10-flavor bound on a letters request, which the
  // page never checked; 232 raised it to 100, over the whole menu.
  | "items_invalid"
  | "item_unavailable"
  | "letter_invalid"
  | "minimum_not_met"
  // Migration 182 — a calendar entry says no special orders that day. The page
  // disables those days and `validateInquiry` refuses a typed one, so a
  // customer only meets this when an entry was added while the form was open.
  | "date_unavailable"
  // Migration 201 — today or earlier. The calendar disables those days and
  // `validateInquiry` refuses a typed one.
  | "date_past"
  // Migration 200 — the time is outside the shop's hours for a pickup or a
  // delivery. `validateInquiry` refuses it first, from `inquiry_hours`.
  | "time_unavailable";

/**
 * What `inquiry_blackouts` hands the public form: the dates no special order
 * is taken, and the shop an inquiry falls to when none is named. DATES AND
 * SHOPS ONLY — the entry's title is internal and has not left the database
 * since migration 191.
 */
export type InquiryBlackouts = {
  default_location_id: string | null;
  /** Every shop an inquiry can go to, in the order `create_inquiry` tries them
   *  (migration 192). Empty from a function older than that. */
  shop_ids: string[];
  entries: InquiryBlackout[];
};

export type InquiryBlackout = {
  starts_on: string;
  ends_on: string;
  /** Empty means every shop. */
  location_ids: string[];
};

export const NO_INQUIRY_BLACKOUTS: InquiryBlackouts = {
  default_location_id: null,
  shop_ids: [],
  entries: [],
};

/** Read the RPC's jsonb defensively — a malformed answer is no blackouts. */
export function readInquiryBlackouts(data: unknown): InquiryBlackouts {
  if (!data || typeof data !== "object") return NO_INQUIRY_BLACKOUTS;
  const raw = data as { default_location_id?: unknown; shop_ids?: unknown; entries?: unknown };
  const entries = Array.isArray(raw.entries) ? raw.entries : [];
  return {
    default_location_id: typeof raw.default_location_id === "string" ? raw.default_location_id : null,
    shop_ids: Array.isArray(raw.shop_ids)
      ? raw.shop_ids.filter((id): id is string => typeof id === "string")
      : [],
    entries: entries.flatMap((e): InquiryBlackout[] => {
      const r = (e ?? {}) as Record<string, unknown>;
      if (typeof r.starts_on !== "string" || typeof r.ends_on !== "string") return [];
      return [
        {
          starts_on: r.starts_on,
          ends_on: r.ends_on,
          location_ids: Array.isArray(r.location_ids)
            ? r.location_ids.filter((id): id is string => typeof id === "string")
            : [],
        },
      ];
    }),
  };
}

/** The shops a no-preference inquiry can go to, default first. */
function candidateShops(blackouts: InquiryBlackouts): string[] {
  if (blackouts.shop_ids.length > 0) return blackouts.shop_ids;
  return blackouts.default_location_id ? [blackouts.default_location_id] : [];
}

/**
 * The shop an inquiry that names none yet for `date` goes to: the first that
 * is NOT blacked out that day, or null when every one is (Mark, 2026-10-10: "a
 * blackout at either shop should set the location of the inquiry to the other
 * shop automatically"). `create_inquiry` makes the same choice (migration 192).
 * Since 235 a pickup must name its shop to be sent, so this only judges the
 * page before one is chosen, and a delivery not yet measured from one.
 */
export function inquiryShopFor(blackouts: InquiryBlackouts, date: string): string | null {
  const shops = candidateShops(blackouts);
  // No shop list at all: nothing to route between, so only an every-shop
  // entry can refuse the date.
  if (shops.length === 0) return coveringEntry(blackouts.entries, date, []) ? null : "";
  return shops.find((id) => coveringEntry(blackouts.entries, date, [id]) === null) ?? null;
}

/**
 * The entry that refuses `date` for this inquiry, or null.
 *
 * A NAMED shop (`locationId` — the pickup shop chosen, or the shop a delivery
 * was measured from) is judged by itself: the customer asked for it. With no
 * shop named the date is refused only when EVERY shop is blacked out, because
 * the inquiry would simply go to one that is not.
 */
export function inquiryBlackoutOn(
  blackouts: InquiryBlackouts,
  date: string,
  locationId: string | null,
): InquiryBlackout | null {
  if (locationId) return coveringEntry(blackouts.entries, date, [locationId]);
  if (inquiryShopFor(blackouts, date) !== null) return null;
  const first = candidateShops(blackouts)[0];
  return coveringEntry(blackouts.entries, date, first ? [first] : []);
}

/**
 * The stretches of days to WARN about up front, for this shop or for none.
 * With no shop named, only what blacks out every shop — an entry for all of
 * them. (Two one-shop entries that happen to overlap still grey the calendar,
 * through `inquiryBlackoutOn`; they are just not worth a sentence.)
 */
export function inquiryBlackoutNotices(
  blackouts: InquiryBlackouts,
  locationId: string | null,
): InquiryBlackout[] {
  const shops = candidateShops(blackouts);
  return blackouts.entries.filter((e) =>
    locationId
      ? e.location_ids.length === 0 || e.location_ids.includes(locationId)
      : e.location_ids.length === 0 || (shops.length > 0 && shops.every((id) => e.location_ids.includes(id))),
  );
}

export type InquiryFulfillment = "pickup" | "delivery";

/**
 * What `inquiry_hours` hands the public form (migration 200): each shop's
 * opening hours off its location record, and the three margins.
 *
 * Mark, 2026-10-13: a PICKUP is between 30 minutes after opening and 30
 * minutes before close; a DELIVERY's event time is between two hours after
 * opening and close. `inquiry_time_window` in SQL is the gate's copy of
 * `inquiryTimeWindow` below; keep the two in step by hand.
 */
export type InquiryHours = {
  pickup_after_open_minutes: number;
  pickup_before_close_minutes: number;
  delivery_after_open_minutes: number;
  shops: InquiryShopHours[];
};

export type InquiryShopHours = {
  id: string;
  /** ISO weekdays, 1 = Monday. */
  open_days: number[];
  /** `HH:MM`, seven slots, slot n − 1 = weekday n. Null = no time recorded. */
  open: (string | null)[];
  close: (string | null)[];
};

export const NO_INQUIRY_HOURS: InquiryHours = {
  pickup_after_open_minutes: 30,
  pickup_before_close_minutes: 30,
  delivery_after_open_minutes: 120,
  shops: [],
};

/** Read the RPC's jsonb defensively — a malformed answer is no hours, and no
 *  hours refuses no time. */
export function readInquiryHours(data: unknown): InquiryHours {
  if (!data || typeof data !== "object") return NO_INQUIRY_HOURS;
  const raw = data as Record<string, unknown>;
  const minutes = (v: unknown, fallback: number) =>
    typeof v === "number" && Number.isFinite(v) ? v : fallback;
  const times = (v: unknown): (string | null)[] =>
    Array.isArray(v) ? v.map((t) => (typeof t === "string" && isRealTime(t) ? t : null)) : [];
  return {
    pickup_after_open_minutes: minutes(raw.pickup_after_open_minutes, NO_INQUIRY_HOURS.pickup_after_open_minutes),
    pickup_before_close_minutes: minutes(raw.pickup_before_close_minutes, NO_INQUIRY_HOURS.pickup_before_close_minutes),
    delivery_after_open_minutes: minutes(raw.delivery_after_open_minutes, NO_INQUIRY_HOURS.delivery_after_open_minutes),
    shops: (Array.isArray(raw.shops) ? raw.shops : []).flatMap((s): InquiryShopHours[] => {
      const r = (s ?? {}) as Record<string, unknown>;
      if (typeof r.id !== "string") return [];
      return [
        {
          id: r.id,
          open_days: Array.isArray(r.open_days)
            ? r.open_days.filter((d): d is number => typeof d === "number")
            : [],
          open: times(r.open),
          close: times(r.close),
        },
      ];
    }),
  };
}

/** The earliest and latest time an inquiry may ask for, both `HH:MM` and both
 *  allowed. */
export type InquiryTimeWindow = { earliest: string; latest: string };

const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const hhmmOf = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/**
 * The times `locationId` takes a pickup or a delivery on `date`, or null when
 * nothing is refused: no shop, a date that is not one, a weekday the shop has
 * no hours typed for or is not open on, or margins that leave no window at
 * all. An inquiry is a lead, and a gap in a location record must not turn one
 * away.
 *
 * The weekday is read in UTC off the string, for `isRealDate`'s reason.
 */
export function inquiryTimeWindow(
  hours: InquiryHours,
  locationId: string | null,
  date: string,
  fulfillment: InquiryFulfillment,
): InquiryTimeWindow | null {
  if (!locationId || !isRealDate(date)) return null;
  const shop = hours.shops.find((s) => s.id === locationId);
  if (!shop) return null;

  const [y, m, d] = date.trim().split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7;
  if (!shop.open_days.includes(weekday)) return null;
  const open = shop.open[weekday - 1];
  const close = shop.close[weekday - 1];
  if (!open || !close) return null;

  const from =
    minutesOf(open) +
    (fulfillment === "delivery" ? hours.delivery_after_open_minutes : hours.pickup_after_open_minutes);
  const to = minutesOf(close) - (fulfillment === "delivery" ? 0 : hours.pickup_before_close_minutes);
  if (from < 0 || to > 1439 || from > to) return null;
  return { earliest: hhmmOf(from), latest: hhmmOf(to) };
}

export type InquiryDraft = {
  name: string;
  email: string;
  phone: string;
  occasion: string;
  fulfillment: InquiryFulfillment;
  address: string;
  locationId: string;
  eventDate: string;
  eventTime: string;
  interest: string;
  description: string;
  allergies: string;
};

export const EMPTY_INQUIRY: InquiryDraft = {
  name: "",
  email: "",
  phone: "",
  occasion: "",
  fulfillment: "pickup",
  address: "",
  locationId: "",
  eventDate: "",
  eventTime: "",
  interest: "",
  description: "",
  allergies: "",
};

/**
 * The coarse "What are you interested in?" vocabulary, taken verbatim from the
 * Square form this replaces so a returning customer sees the same words.
 *
 * It survives the arrival of a build-your-box picker rather than being replaced
 * by it: most of this shop's work is custom, and no picker expresses "spell WE'RE
 * PREGNANT! in letter donuts". This is what somebody choosing to describe
 * instead of build still gets to say.
 */
export const INQUIRY_INTEREST_OPTIONS = [
  "Regular Donuts",
  "Miniature Donuts",
  "Giant Donuts",
  "Donut Letters",
  "Something else",
] as const;

/** A shop as the public sees it — `inquiry_shops` returns exactly this. */
export type InquiryShop = { id: string; name: string };

/**
 * Shape-only, deliberately. There is no regex that decides whether an address
 * receives mail, and every attempt to write a strict one turns away somebody
 * with a legitimate address. The confirmation email is the real test, which is
 * one of the three reasons decision 18 sends it.
 */
export function looksLikeEmail(value: string): boolean {
  const v = value.trim();
  if (!v || /\s/.test(v)) return false;
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);
}

/** The digits, and only the digits — the same normalisation `create_inquiry`
 *  matches customers on, and the reason '(323) 630-0095' and '323.630.0095' are
 *  one person. */
export function phoneDigits(value: string): string {
  return value.replace(/\D/g, "");
}

/** Seven digits is the shortest thing that could be a phone number; below that
 *  it is somebody typing an area code and stopping. */
export function looksLikePhone(value: string): boolean {
  return phoneDigits(value).length >= 7;
}

/**
 * A DATE, checked by ROUND TRIP rather than by regex.
 *
 * `new Date("2026-02-31")` does not fail — it rolls over to March 2nd — so a
 * shape test alone accepts a day that does not exist and a `Date` test alone
 * silently moves it. Building the date and formatting it back is the only check
 * that catches both, and it is the same one `invoiceDeliveryDate` makes for the
 * same reason.
 *
 * Also note the parts are read off the STRING and the date is built in UTC. A
 * local-time `new Date("2026-08-16")` is midnight UTC, which west of Greenwich
 * is the 15th — how a customer's wedding ends up on a document a day early.
 */
export function isRealDate(value: string): boolean {
  const v = value.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const built = new Date(Date.UTC(y, mo - 1, d));
  return (
    built.getUTCFullYear() === y &&
    built.getUTCMonth() === mo - 1 &&
    built.getUTCDate() === d
  );
}

/** `<input type="time">` yields `HH:MM` or nothing, so this exists for the
 *  values that did not come from one. */
export function isRealTime(value: string): boolean {
  const m = /^(\d{2}):(\d{2})$/.exec(value.trim());
  if (!m) return false;
  return Number(m[1]) <= 23 && Number(m[2]) <= 59;
}

export type InquiryErrors = Partial<Record<keyof InquiryDraft, string>>;

/**
 * WHAT A CUSTOMER MUST FILL IN (Mark, 2026-09-24: "make both email and phone
 * number required. Make Occasion required. make date and time required"), and
 * the page marks each of these after its label. Until then only the name and
 * ONE way to reach them were required, and nothing on the page said so.
 * Migration 135 refuses the same set; keep the two in step by hand.
 *
 * THE PICKUP SHOP JOINED THEM IN 235 (Mark, 2026-12-16, after SO-10311: a
 * customer chose "No preference", the order went to DF01 by alphabet, and
 * they went to DF02). Required for a PICKUP only — a delivery's shop is the
 * nearest one, worked out from the address — so it is not in this list,
 * whose keys are required whatever the fulfillment; its label is marked by
 * hand, as the delivery address's is.
 */
export const INQUIRY_REQUIRED: readonly (keyof InquiryDraft)[] = [
  "name",
  "email",
  "phone",
  "occasion",
  "eventDate",
  "eventTime",
];

/**
 * What is wrong with this draft, keyed by field so the message can sit under
 * the box it is about.
 *
 * What is required is `INQUIRY_REQUIRED`, plus an address for a delivery and
 * a shop for a pickup; the rest is optional.
 */
export function validateInquiry(
  draft: InquiryDraft,
  /** The blackout covering a date, if any — `inquiryBlackoutOn`, with the shop
   *  already decided by the caller. Omitted, no date is refused here. */
  unavailable?: (date: string) => InquiryBlackout | null,
  /** `inquiryTimeWindow` for the shop, date and fulfillment the caller has
   *  already decided. Null or omitted, no time is refused here. */
  timeWindow?: InquiryTimeWindow | null,
  /** Today in the org's zone, `YYYY-MM-DD`. A date on or before it is refused
   *  (Mark, 2026-10-13; migration 201). Omitted, none is refused for that. */
  today?: string,
): InquiryErrors {
  const errors: InquiryErrors = {};

  if (!draft.name.trim()) {
    errors.name = "We need a name to call you by.";
  }

  // BOTH, since 135 (Mark). Each is named on its own field: two missing
  // things are two problems now, where "one of two" used to be one.
  if (!draft.email.trim()) {
    errors.email = "We need an email address — it’s where your quote goes.";
  } else if (!looksLikeEmail(draft.email)) {
    errors.email = "That doesn’t look like an email address.";
  }
  if (!draft.phone.trim()) {
    errors.phone = "We need a phone number in case we have a question.";
  } else if (!looksLikePhone(draft.phone)) {
    errors.phone = "That doesn’t look like a phone number.";
  }

  // A DELIVERY needs an address (Mark, 2026-09-24; migration 136). The field
  // only shows for a delivery, and a pickup never sends one.
  if (draft.fulfillment === "delivery" && !draft.address.trim()) {
    errors.address = "Where are we delivering to?";
  }
  // A PICKUP needs a shop (235). "No preference" is gone: everybody collects
  // from SOME shop, and a lead that named none was sent to the first one in
  // the alphabet while the customer went to the other.
  if (draft.fulfillment === "pickup" && !draft.locationId.trim()) {
    errors.locationId = "Choose the shop you’ll pick up from.";
  }

  if (!draft.occasion.trim()) {
    errors.occasion = "Tell us what it’s for — a birthday, a wedding, an office party…";
  }

  if (!draft.eventDate.trim()) {
    errors.eventDate = "Choose the date you need it.";
  } else if (!isRealDate(draft.eventDate)) {
    errors.eventDate = "That date doesn’t exist.";
  } else if (today && draft.eventDate.trim() <= today) {
    // ISO dates, so comparing the strings compares the days.
    errors.eventDate = "Choose a date after today.";
  } else if (unavailable?.(draft.eventDate)) {
    // The calendar greys these days out, but a date can be typed.
    //
    // THE DATE, NEVER THE REASON (Mark, 2026-10-10: the blackout's title is
    // "for internal use only"). "Staff retreat" or "Short-handed" is ours to
    // know; the customer is owed the fact and nothing else.
    errors.eventDate = `We’re sorry, but we are not taking special orders for ${spokenDate(draft.eventDate)}.`;
  }
  if (!draft.eventTime.trim()) {
    errors.eventTime = "Choose a time.";
  } else if (!isRealTime(draft.eventTime)) {
    errors.eventTime = "That time doesn’t look right.";
  } else if (
    timeWindow &&
    (draft.eventTime.trim() < timeWindow.earliest || draft.eventTime.trim() > timeWindow.latest)
  ) {
    // Both are zero-padded `HH:MM`, so comparing the strings compares the times.
    const between = `between ${formatTypedTime(timeWindow.earliest)} and ${formatTypedTime(timeWindow.latest)}`;
    errors.eventTime =
      draft.fulfillment === "delivery"
        ? `We deliver ${between} that day.`
        : `Pickup is ${between} that day.`;
  }

  return errors;
}

export function inquiryIsSubmittable(draft: InquiryDraft): boolean {
  return Object.keys(validateInquiry(draft)).length === 0;
}

/**
 * What each state MEANS to the person who just pressed the button, in their
 * words rather than ours — `quoteStateMessage`'s shape, and pure for the same
 * reason: a customer reading the wrong sentence here is the one failure of this
 * feature nobody would ever report.
 *
 * NOTE `received` AND `created` READ THE SAME. That is not laziness, it is the
 * privacy rule surfacing: the gate answers `received` for a throttled duplicate
 * and for a swallowed honeypot, and a page that worded those differently would
 * undo in the UI exactly what 057 is careful about in SQL. It also happens to
 * be the honest thing to tell somebody who double-tapped the button.
 */
export function inquiryStateMessage(state: InquiryState | string): {
  title: string;
  body: string;
  ok: boolean;
} {
  switch (state) {
    case "created":
    case "received":
      return {
        ok: true,
        title: "Thank you — we’ve got it",
        body:
          "A real person reads every one of these, and we’ll come back to you " +
          "with a quote. Check your email for a confirmation.",
      };
    case "unknown_org":
      return {
        ok: false,
        title: "Something’s wrong at our end",
        body:
          "This form isn’t configured correctly, which is our fault and not " +
          "yours. Please email us and we’ll take it from there.",
      };
    case "name_required":
      return { ok: false, title: "We need a name", body: "Tell us what to call you." };
    case "contact_required":
      return {
        ok: false,
        title: "We need a way to reach you",
        body: "An email address or a phone number — either will do.",
      };
    case "email_invalid":
      return {
        ok: false,
        title: "That email doesn’t look right",
        body: "Have another look — it’s where your quote will go.",
      };
    case "date_invalid":
      return { ok: false, title: "That date doesn’t exist", body: "Check the day and month." };
    case "time_invalid":
      return { ok: false, title: "That time doesn’t look right", body: "Use a 24-hour time." };
    case "email_required":
      return { ok: false, title: "We need an email address", body: "It’s where your quote will go." };
    case "phone_required":
      return { ok: false, title: "We need a phone number", body: "In case we have a question about your order." };
    case "phone_invalid":
      return { ok: false, title: "That phone number doesn’t look right", body: "Have another look at it." };
    case "occasion_required":
      return { ok: false, title: "What’s the occasion?", body: "A birthday, a wedding, an office party — tell us what it’s for." };
    case "address_required":
      return { ok: false, title: "Where are we delivering to?", body: "Add the delivery address, or choose pickup." };
    case "location_required":
      return { ok: false, title: "Where will you pick it up?", body: "Choose the shop you’ll pick up from." };
    case "date_required":
      return { ok: false, title: "When do you need it?", body: "Choose a date." };
    case "date_past":
      return {
        ok: false,
        title: "That date is too soon",
        body: "Go back and choose a date after today.",
      };
    case "date_unavailable":
      return {
        ok: false,
        title: "We’re sorry, but we are not taking special orders for that date",
        body: "Go back and choose another day.",
      };
    case "time_required":
      return { ok: false, title: "What time do you need it?", body: "Choose a time." };
    case "time_unavailable":
      return {
        ok: false,
        title: "We can’t do that time",
        body: "It’s outside the hours we take pickups and deliveries that day. Go back and choose another time.",
      };
    case "fulfillment_invalid":
      return {
        ok: false,
        title: "Pickup or delivery?",
        body: "Choose one and try again.",
      };
    case "item_unavailable":
      return {
        ok: false,
        title: "Something in your order just came off the menu",
        body:
          "Reload the page to see what we have today, or tell us what you’re " +
          "after in the box at the bottom and we’ll sort it out.",
      };
    case "minimum_not_met":
      return {
        ok: false,
        title: "Your order is under one of our minimums",
        body: "Have a look at the notes beside your order and adjust the quantities.",
      };
    // 232 (2026-12-09): until now this fell to the default below, so a basket
    // the gate refused read as "something went wrong" and the customer simply
    // tried again. The cause was a letters request over 133's flavor bound;
    // it can still mean a basket the page built from a stale menu.
    case "items_invalid":
      return {
        ok: false,
        title: "We couldn’t read part of your order",
        body:
          "Reload the page and build it again. If it still won’t go, tell us " +
          "what you want in the box at the bottom and we’ll sort it out.",
      };
    case "letter_invalid":
      return {
        ok: false,
        title: "We can’t make one of those letters",
        body: "Take it out of your message, or describe what you want in the box at the bottom.",
      };
    default:
      return {
        ok: false,
        title: "That didn’t go through",
        body:
          "Something went wrong sending your inquiry. Please try again, or " +
          "email us directly and we’ll pick it up from there.",
      };
  }
}

/** The body `submit-inquiry` takes. Kept here rather than in the component so
 *  the wire shape is fixture-tested with everything else — a renamed key is a
 *  field that silently stops arriving. */
export function inquiryPayload(
  draft: InquiryDraft,
  orgId: string,
  honeypot: string,
  /** `lib/inquiryOrder`'s `basketPayload` — 133's `p_items`. Null when the
   *  customer built nothing, which sends `{}` and makes 058's lead exactly. */
  items: unknown = null,
  /** A delivery's kitchen: the nearest shop the estimate measured from. A
   *  pickup sends its chosen shop instead, and a delivery never sends one it
   *  was left holding from before the switch. */
  deliveryFrom: string | null = null
): Record<string, unknown> {
  const orNull = (s: string) => (s.trim() === "" ? null : s.trim());
  return {
    org_id: orgId,
    name: draft.name.trim(),
    email: orNull(draft.email),
    phone: orNull(draft.phone),
    occasion: orNull(draft.occasion),
    fulfillment: draft.fulfillment,
    // Only a DELIVERY sends an address (Mark, 2026-09-24: the field is hidden
    // for pickup, "not necessary"). One typed before switching back to pickup
    // stays in the draft, in case they switch again, but is not sent.
    address: draft.fulfillment === "delivery" ? orNull(draft.address) : null,
    location_id: draft.fulfillment === "delivery" ? deliveryFrom : orNull(draft.locationId),
    event_date: orNull(draft.eventDate),
    event_time: orNull(draft.eventTime),
    interest: orNull(draft.interest),
    description: orNull(draft.description),
    allergies: orNull(draft.allergies),
    items: items ?? {},
    honeypot,
  };
}
