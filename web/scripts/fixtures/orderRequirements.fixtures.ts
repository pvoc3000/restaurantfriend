/**
 * lib/orderRequirements — the list of what an order must have before it goes
 * any further (235, Mark, 2026-12-16, after SO-10311). Migration 235's
 * `special_order_missing` is the same list in SQL; a change to one is a change
 * to both.
 */
import { test, eq, ok, no } from "./harness";
import {
  documentRefusal,
  isRequired,
  listLabels,
  missingRequired,
  missingSentence,
  type RequirementOrder,
} from "../../src/lib/orderRequirements";

function order(over: Partial<RequirementOrder> = {}): RequirementOrder {
  return {
    kind: "order",
    fulfillment: "pickup",
    customer_id: "cust-1",
    event_date: "2026-12-16",
    event_time: "10:00:00",
    location_id: "df02",
    kitchen_location_id: "df01",
    delivery_address: null,
    tax_rate: 0.0975,
    line_count: 3,
    ...over,
  };
}

test("a complete pickup is missing nothing", () => {
  eq(missingRequired(order()), []);
});

test("SO-10311: a pickup with no shop is missing its Pickup location", () => {
  eq(missingRequired(order({ location_id: null })), ["pickup_location"]);
});

test("each field on its own is exactly one problem", () => {
  eq(missingRequired(order({ customer_id: null })), ["customer"]);
  eq(missingRequired(order({ event_date: null })), ["event_date"]);
  eq(missingRequired(order({ event_time: null })), ["event_time"]);
  eq(missingRequired(order({ kitchen_location_id: null })), ["kitchen"]);
  eq(missingRequired(order({ tax_rate: null })), ["tax_rate"]);
  eq(missingRequired(order({ line_count: 0 })), ["items"]);
});

test("a ZERO tax rate is a rate, not a blank", () => {
  eq(missingRequired(order({ tax_rate: 0 })), []);
  eq(missingRequired(order({ tax_rate: "0" })), []);
});

test("whitespace is blank", () => {
  eq(missingRequired(order({ fulfillment: "delivery", delivery_address: "   " })), ["delivery_address"]);
});

test("a delivery needs an address and NOT a pickup shop", () => {
  eq(missingRequired(order({ fulfillment: "delivery", location_id: null, delivery_address: "5107 York Blvd" })), []);
  eq(missingRequired(order({ fulfillment: "delivery", location_id: null })), ["delivery_address"]);
  // …and a pickup never needs an address.
  eq(missingRequired(order({ delivery_address: null })), []);
});

test("lines not fetched are not judged; zero lines fetched are", () => {
  eq(missingRequired(order({ line_count: null })), []);
  eq(missingRequired(order({ line_count: 0 })), ["items"]);
});

test("templates and standing orders are never judged", () => {
  eq(missingRequired(order({ kind: "template", location_id: null, customer_id: null })), []);
  eq(missingRequired(order({ kind: "standing_order", location_id: null })), []);
});

test("several are named in the screen's order", () => {
  eq(
    missingRequired(order({ tax_rate: null, location_id: null, customer_id: null })),
    ["customer", "pickup_location", "tax_rate"]
  );
});

test("isRequired: the shop is a pickup's, the address a delivery's", () => {
  ok(isRequired("pickup_location", "pickup"));
  no(isRequired("pickup_location", "delivery"));
  ok(isRequired("delivery_address", "delivery"));
  no(isRequired("delivery_address", "pickup"));
  ok(isRequired("kitchen", "delivery"));
  ok(isRequired("event_time", "pickup"));
});

test("the sentences name the labels on the screen", () => {
  eq(listLabels(["pickup_location"]), "Pickup location");
  eq(listLabels(["pickup_location", "tax_rate"]), "Pickup location and Tax rate");
  eq(listLabels(["customer", "pickup_location", "tax_rate"]), "Customer, Pickup location and Tax rate");
  eq(missingSentence(["pickup_location"], "sending the quote"), "Fill in Pickup location before sending the quote.");
});

test("documentRefusal: null when complete, the sentence when not", () => {
  eq(documentRefusal([], "Quote", "sending"), null);
  eq(
    documentRefusal(["pickup_location"], "Quote", "sending"),
    "Fill in Pickup location before sending the quote."
  );
  eq(
    documentRefusal(["kitchen", "tax_rate"], "Kitchen Order", "downloading"),
    "Fill in Kitchen and Tax rate before downloading the kitchen order."
  );
});
