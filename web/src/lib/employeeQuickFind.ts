/**
 * QUICK FIND on `/employees` (Mark, 2026-12-17): ready-made searches FileMaker
 * would have been a saved find — "who isn't in CalSavers and hasn't said no",
 * "who has no phone", "whose paperwork is incomplete".
 *
 * One at a time, and it NARROWS whatever Location, Position and Status already
 * show, so "Active + not in CalSavers" is the two of them together. Each find
 * is one test over facts the page already loads; a new one is a row here.
 */
import { CALSAVERS_ENROLLED, calsaversNeedsAction } from "./calsavers";
import { missingPaperwork } from "./employeeDocuments";

/** What the finds look at, gathered by the page for each person. */
export type QuickFindFacts = {
  phone: string | null;
  email: string | null;
  /** Payroll ID. */
  gusto_id: string | null;
  /** Time Clock ID. */
  homebase_id: string | null;
  /** Organization ID. */
  legacy_id: number | null;
  calsavers_status: string | null;
  /** Every document kind on file. */
  doc_kinds: string[];
  /** The food handler card's expiry — the filed card's, else the record's. */
  food_handler_expires: string | null;
};

export type QuickFind = {
  value: string;
  label: string;
  group: "CalSavers" | "Contact" | "IDs" | "Documents";
  test: (f: QuickFindFacts, today: string) => boolean;
};

const blank = (v: string | null) => !v || !v.trim();

export const QUICK_FINDS: QuickFind[] = [
  {
    value: "calsavers_needs_action",
    label: "Not enrolled, not opted out",
    group: "CalSavers",
    test: (f) => calsaversNeedsAction(f.calsavers_status),
  },
  {
    value: "calsavers_enrolled",
    label: "Enrolled",
    group: "CalSavers",
    test: (f) => f.calsavers_status !== null && CALSAVERS_ENROLLED.includes(f.calsavers_status),
  },
  {
    value: "calsavers_opted_out",
    label: "Opted out",
    group: "CalSavers",
    test: (f) => f.calsavers_status === "opted_out",
  },
  { value: "no_phone", label: "Missing phone", group: "Contact", test: (f) => blank(f.phone) },
  { value: "no_email", label: "Missing email", group: "Contact", test: (f) => blank(f.email) },
  { value: "no_payroll_id", label: "Missing Payroll ID", group: "IDs", test: (f) => blank(f.gusto_id) },
  { value: "no_time_clock_id", label: "Missing Time Clock ID", group: "IDs", test: (f) => blank(f.homebase_id) },
  { value: "no_org_id", label: "Missing Organization ID", group: "IDs", test: (f) => f.legacy_id === null },
  {
    value: "paperwork_incomplete",
    label: "Paperwork incomplete",
    group: "Documents",
    test: (f) => missingPaperwork(f.doc_kinds).length > 0,
  },
  {
    value: "no_food_handler",
    label: "Missing food handler card",
    group: "Documents",
    test: (f) => !f.doc_kinds.includes("food_handler_card") && f.food_handler_expires === null,
  },
  {
    value: "food_handler_expired",
    label: "Food handler card expired",
    group: "Documents",
    test: (f, today) => f.food_handler_expires !== null && f.food_handler_expires < today,
  },
  {
    value: "no_handbook",
    label: "Missing handbook",
    group: "Documents",
    test: (f) => !f.doc_kinds.includes("handbook"),
  },
  {
    value: "no_meal_break_waiver",
    label: "Missing meal break waiver",
    group: "Documents",
    test: (f) => !f.doc_kinds.includes("meal_break_waiver"),
  },
];

export function quickFind(value: string): QuickFind | null {
  return QUICK_FINDS.find((q) => q.value === value) ?? null;
}
