/**
 * WHAT AN ORDER MUST HAVE BEFORE IT GOES ANY FURTHER (Mark, 2026-12-16).
 *
 * SO-10311 came in through /inquiry with "No preference" for its pickup shop.
 * The kitchen fell to DF01 by alphabet, the quote, the approval and the receipt
 * all printed no location at all, and the customer went to DF02 while the
 * order waited at DF01. Nothing refused it at any step, because nothing said a
 * pickup shop was required. Mark: "We should make a list of required fields
 * that need to be filled out for an order to proceed."
 *
 * THIS IS THAT LIST, and migration 235's `special_order_missing` is the same
 * list in SQL. Keep the two in step by hand — the fixtures pin this side, and
 * the migration's header names this file.
 *
 * ONE LIST, NOT ONE PER STEP. Each field was measured on every order made in
 * the app since go-live (2026-10-01, 228 orders): the only one ever missing
 * past Lead was the pickup shop (7, all from /inquiry), plus one order with no
 * customer and one quote with no items. So the list costs the ordinary path
 * nothing, and a single list is one thing to remember.
 *
 * WHERE IT IS ENFORCED:
 *   · **Leaving Lead** — to Quote, Invoice or Order, by any route: the status
 *     cell, a workflow offer, the catch-up, scheduling (234). The database
 *     refuses, so a route nobody thought of is covered too.
 *   · **Scheduling production.**
 *   · **Sending or downloading a document** — the quote, invoice, receipt or
 *     kitchen order. The screen refuses BEFORE anything goes, because once an
 *     email has left, refusing the date stamp afterwards is too late.
 *   · **Clearing** one of these on an order already past Lead.
 * A LEAD MAY BE INCOMPLETE: it is a conversation that has just started.
 */

/** The fields, in the order the warnings name them. */
export type RequiredField =
  | "customer"
  | "event_date"
  | "event_time"
  | "pickup_location"
  | "delivery_address"
  | "kitchen"
  | "tax_rate"
  | "items";

/** The words on the screen beside each field — a warning names the label you
 *  can see, so you can find it. */
export const REQUIRED_LABEL: Record<RequiredField, string> = {
  customer: "Customer",
  event_date: "Event date",
  event_time: "Event time",
  pickup_location: "Pickup location",
  delivery_address: "Delivery address",
  kitchen: "Kitchen",
  tax_rate: "Tax rate",
  items: "Items",
};

/** Just enough of the order. `line_count` is null when the caller did not
 *  fetch the lines — then Items is not judged, rather than judged missing. */
export type RequirementOrder = {
  kind: string | null;
  fulfillment: string | null;
  customer_id: string | null;
  event_date: string | null;
  event_time: string | null;
  location_id: string | null;
  kitchen_location_id: string | null;
  delivery_address: string | null;
  tax_rate: number | string | null;
  line_count: number | null;
};

const blank = (v: string | number | null | undefined) =>
  v === null || v === undefined || (typeof v === "string" && v.trim() === "");

/** Is this field required on an order of this fulfillment? The address is a
 *  delivery's; the pickup shop is a pickup's. Everything else, always. */
export function isRequired(field: RequiredField, fulfillment: string | null): boolean {
  if (field === "pickup_location") return fulfillment !== "delivery";
  if (field === "delivery_address") return fulfillment === "delivery";
  return true;
}

/**
 * What the order is missing, in `REQUIRED_LABEL` order. Empty when nothing is.
 * Templates and standing orders are never judged: they are not on the ladder,
 * and each day a standing order makes is judged as an order of its own.
 */
export function missingRequired(order: RequirementOrder): RequiredField[] {
  if (order.kind !== "order") return [];
  // `fulfillment` is NOT NULL with a default of pickup, so a null here is a
  // caller that did not select it; read it as the default, as the column does.
  const delivery = order.fulfillment === "delivery";
  const missing: RequiredField[] = [];
  if (blank(order.customer_id)) missing.push("customer");
  if (blank(order.event_date)) missing.push("event_date");
  if (blank(order.event_time)) missing.push("event_time");
  if (!delivery && blank(order.location_id)) missing.push("pickup_location");
  if (delivery && blank(order.delivery_address)) missing.push("delivery_address");
  if (blank(order.kitchen_location_id)) missing.push("kitchen");
  if (blank(order.tax_rate)) missing.push("tax_rate");
  if (order.line_count !== null && order.line_count <= 0) missing.push("items");
  return missing;
}

/** "Pickup location", "Pickup location and Tax rate", "A, B and C". */
export function listLabels(missing: RequiredField[]): string {
  const words = missing.map((f) => REQUIRED_LABEL[f]);
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/**
 * The refusal, in one sentence: "Fill in Pickup location before sending the
 * quote." `before` is the act, worded to follow "before".
 */
export function missingSentence(missing: RequiredField[], before: string): string {
  return `Fill in ${listLabels(missing)} before ${before}.`;
}

/**
 * Why a document may not go out, or null when it may. Every document is
 * refused alike — the quote is where SO-10311's blank first reached the
 * customer, and the kitchen order is where it reached the kitchen — and only
 * PREVIEW is never refused, because looking commits to nothing and is how you
 * see the blank.
 */
export function documentRefusal(
  missing: RequiredField[],
  documentLabel: string,
  verb: "sending" | "downloading"
): string | null {
  return missing.length === 0
    ? null
    : missingSentence(missing, `${verb} the ${documentLabel.toLowerCase()}`);
}
