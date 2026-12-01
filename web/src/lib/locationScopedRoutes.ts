/**
 * THE RECORDS THAT BELONG TO ONE SHOP (Mark, 2026-11-30).
 *
 * Each entry is a list screen that shows only the WORKING shop's records, so
 * its detail pages (`/<list>/<id>` and anything under it, like a PO's
 * `/receive`) are out of place the moment the working shop changes: the
 * record stays on screen under another shop's code and reads as if it were
 * that shop's. `LeaveOnLocationSwitch` sends such a page back to its list.
 *
 * What is deliberately NOT here, and why (surveyed the same day, all 29
 * detail routes):
 * - Org-wide records that re-render FOR the new shop: inventory items,
 *   vendors, vendor items (per-shop rows side by side; config at the working
 *   shop), production items, recipes, elements (costs at the working shop's
 *   prices — switching to compare is a reason to stay), tags (priced at the
 *   working shop).
 * - `/locations/[id]`: any shop's record is editable from anywhere.
 * - Lists that treat the shop as a FILTER, not a scope: special orders,
 *   customers, customer invoices, credit memos, employees, pay periods,
 *   documents, checklist templates.
 * - Production schedules: a schedule names a selling shop AND a kitchen, and
 *   switching between the two still leaves it relevant. Left alone on purpose.
 *
 * A new list scoped to the working shop adds its path here.
 */
export const LOCATION_SCOPED_LISTS = [
  "/plans",
  "/purchase-orders",
  "/bills",
  "/batch-logs",
  "/checklists",
  "/shift-reports",
  "/inspection-logs",
  "/equipment",
  "/tasks",
  "/maintenance-requests",
] as const;

/**
 * The list to go back to when `pathname` is a detail page of a shop-scoped
 * list, or null when it isn't one (including the list itself, which simply
 * re-renders for the new shop).
 */
export function scopedListFor(pathname: string): string | null {
  for (const list of LOCATION_SCOPED_LISTS) {
    if (pathname.startsWith(`${list}/`) && pathname.length > list.length + 1) return list;
  }
  return null;
}
