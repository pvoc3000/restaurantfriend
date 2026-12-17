/**
 * lib/employeeQuickFind — the ready-made finds on /employees (Mark, 2026-12-17),
 * and lib/calsavers' "needs action" line, which is the reason it was asked for.
 */
import { test, ok, no, eq } from "./harness";
import { QUICK_FINDS, quickFind, type QuickFindFacts } from "../../src/lib/employeeQuickFind";
import { CALSAVERS_STATUSES } from "../../src/lib/calsavers";

const TODAY = "2026-12-17";
const ALL_DOCS = [
  "application", "w4", "i9", "i9_docs", "food_handler_card", "handbook",
  "orientation", "notice_to_employee", "meal_break_waiver",
];

function facts(over: Partial<QuickFindFacts> = {}): QuickFindFacts {
  return {
    phone: "555-0100",
    email: "a@example.com",
    gusto_id: "g1",
    homebase_id: "h1",
    legacy_id: 1000,
    calsavers_status: "auto_enrolled",
    doc_kinds: ALL_DOCS,
    food_handler_expires: "2028-01-01",
    ...over,
  };
}

function finds(f: QuickFindFacts): string[] {
  return QUICK_FINDS.filter((q) => q.test(f, TODAY)).map((q) => q.value);
}

test("a complete, enrolled person matches only Enrolled", () => {
  eq(finds(facts()), ["calsavers_enrolled"]);
});

test("needs action: New Hire, Invited, Not Established, Failed and no status", () => {
  for (const s of ["new_hire", "invited", "not_established", "failed", null]) {
    ok(quickFind("calsavers_needs_action")!.test(facts({ calsavers_status: s }), TODAY), String(s));
  }
});

test("needs action excludes the enrolled, the opted out and the underage", () => {
  for (const s of ["registered", "auto_enrolled", "opted_in", "opted_out", "underage"]) {
    no(quickFind("calsavers_needs_action")!.test(facts({ calsavers_status: s }), TODAY), s);
  }
});

test("every CalSavers status lands in exactly one of needs action, enrolled, opted out — except underage", () => {
  const groups = ["calsavers_needs_action", "calsavers_enrolled", "calsavers_opted_out"];
  for (const { value } of CALSAVERS_STATUSES) {
    const hits = groups.filter((g) => quickFind(g)!.test(facts({ calsavers_status: value }), TODAY));
    eq(hits.length, value === "underage" ? 0 : 1, value);
  }
});

test("237: Declined is no longer a status", () => {
  no(CALSAVERS_STATUSES.some((s) => (s.value as string) === "declined"));
});

test("a blank or whitespace phone and email are missing", () => {
  ok(quickFind("no_phone")!.test(facts({ phone: "  " }), TODAY));
  ok(quickFind("no_email")!.test(facts({ email: null }), TODAY));
});

test("each ID find looks at its own column", () => {
  eq(finds(facts({ gusto_id: null, calsavers_status: "opted_out" })), ["calsavers_opted_out", "no_payroll_id"]);
  eq(finds(facts({ homebase_id: "", calsavers_status: "opted_out" })), ["calsavers_opted_out", "no_time_clock_id"]);
  eq(finds(facts({ legacy_id: null, calsavers_status: "opted_out" })), ["calsavers_opted_out", "no_org_id"]);
});

test("a missing handbook is also incomplete paperwork; a missing waiver is not", () => {
  const noHandbook = facts({ doc_kinds: ALL_DOCS.filter((k) => k !== "handbook") });
  ok(quickFind("no_handbook")!.test(noHandbook, TODAY));
  ok(quickFind("paperwork_incomplete")!.test(noHandbook, TODAY));
  const noWaiver = facts({ doc_kinds: ALL_DOCS.filter((k) => k !== "meal_break_waiver") });
  ok(quickFind("no_meal_break_waiver")!.test(noWaiver, TODAY));
  no(quickFind("paperwork_incomplete")!.test(noWaiver, TODAY));
});

test("food handler: a date on the record with no card filed is not missing", () => {
  const f = facts({ doc_kinds: [], food_handler_expires: "2027-03-01" });
  no(quickFind("no_food_handler")!.test(f, TODAY));
  ok(quickFind("no_food_handler")!.test(facts({ doc_kinds: [], food_handler_expires: null }), TODAY));
});

test("food handler expired is before today, not on it", () => {
  ok(quickFind("food_handler_expired")!.test(facts({ food_handler_expires: "2026-12-16" }), TODAY));
  no(quickFind("food_handler_expired")!.test(facts({ food_handler_expires: TODAY }), TODAY));
  no(quickFind("food_handler_expired")!.test(facts({ food_handler_expires: null }), TODAY));
});
