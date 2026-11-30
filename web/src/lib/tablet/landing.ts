// THE TABLET LANDING PAGE'S TILES, AND THE BAR'S ONE QUESTION — where Back
// goes (Mark, 2026-09-09).
//
// Pure, fixture-tested. The tiles are Mark's own list, in his groups and his
// words; the hrefs are the desk routes, because the tablet shell reuses every
// screen. Which tiles a role SEES is `lib/pageAccess` applied to the href —
// the same table the desk menu reads — so a supervisor who may not open
// /purchase-orders is not shown a door to it.

import { parseTrail } from "../breadcrumbs";
import type { RawSearchParams } from "../filterMenus";
import { findSection, findSub, resolveRoute } from "../nav";
import { canEditPage, canReachPage } from "../pageAccess";
import type { Role } from "../roles";
import { TABLET_HOME } from "../shell";

export type TileKey =
  | "shift_report"
  | "documents"
  | "tags"
  | "checklist"
  | "tasks"
  | "maintenance_request"
  | "plan"
  | "schedules"
  | "recipes"
  | "batch_logs"
  | "vendors"
  | "inventory"
  | "order_guide"
  | "purchase_orders"
  | "purchase_request"
  | "special_orders"
  | "scan_bill"
  | "scan_employee";

export type Tile = {
  key: TileKey;
  label: string;
  href: string;
  /**
   * "write" for a tile that DOES something on its route rather than opening
   * it — shown only to a role the sheet lets write there, the gate the
   * route's own command reads (`canEditPage`). Absent, reaching it is enough.
   */
  needs?: "write";
};
export type TileGroup = { label: string; tiles: Tile[] };

export const LANDING_GROUPS: readonly TileGroup[] = [
  {
    label: "Shift",
    tiles: [
      { key: "shift_report", label: "Start or Resume a Shift Report", href: "/shift-reports" },
      { key: "documents", label: "Print a Document", href: "/documents" },
      { key: "tags", label: "Print some Tags", href: "/tags" },
    ],
  },
  {
    label: "Facilities",
    tiles: [
      { key: "checklist", label: "Start or Resume a Check List", href: "/checklists" },
      { key: "tasks", label: "Complete a Task", href: "/tasks" },
      // A command like Submit a Purchase Request (Mark, 2026-11-02): the tile
      // opens `MaintenanceRequestTile`, which lists what is already open so a
      // second shift adds to a request rather than filing it again.
      {
        key: "maintenance_request",
        label: "Submit a Maintenance Request",
        href: "/maintenance-requests",
        needs: "write",
      },
    ],
  },
  {
    label: "Production",
    tiles: [
      { key: "plan", label: "View the Current Plan", href: "/plans?tier=current" },
      { key: "schedules", label: "Generate or Print Schedules", href: "/schedules" },
      { key: "recipes", label: "View a Recipe", href: "/recipes" },
      { key: "batch_logs", label: "Generate Batch Logs", href: "/batch-logs" },
    ],
  },
  {
    label: "Purchasing",
    tiles: [
      { key: "vendors", label: "View the Vendor List", href: "/vendors" },
      // The catalog's /items, which the menu calls Inventory (Mark, 2026-11-30).
      { key: "inventory", label: "View the Inventory List", href: "/items" },
      { key: "order_guide", label: "Run the Order Guide", href: "/order-guide" },
      { key: "purchase_orders", label: "View Purchase Orders", href: "/purchase-orders" },
      // Not a door but the command itself (Mark, 2026-09-24): the tile opens
      // `NewPurchaseRequest` on the landing page, so noticing the gloves are
      // low is one tap and a sentence. The href is the queue it files into —
      // the fallback when there is no working shop, and the row that gates it.
      {
        key: "purchase_request",
        label: "Submit a Purchase Request",
        href: "/purchase-requests",
        needs: "write",
      },
    ],
  },
  {
    // "Sales" since 2026-09-30, with the menu ("Selling" from 2026-09-29).
    label: "Sales",
    tiles: [{ key: "special_orders", label: "View Orders", href: "/special-orders" }],
  },
  {
    // Two COMMANDS, like Submit a Purchase Request (Mark, 2026-10-05): the
    // tile opens the camera, and the scan is filed from the landing page. Each
    // href is the screen whose row gates the write — a bill is a purchaser's,
    // a personnel file a manager's, and 021's policy refuses anyone else.
    label: "Scan",
    tiles: [
      { key: "scan_bill", label: "Scan a Bill", href: "/bills", needs: "write" },
      {
        key: "scan_employee",
        label: "Scan an Employee Document",
        href: "/employees",
        needs: "write",
      },
    ],
  },
];

/** The href's PATH — `/plans?tier=current` is governed by `/plans`'s row. */
function pathOf(href: string): string {
  return href.split("?")[0];
}

/**
 * The groups a role sees, with every tile it may not open removed and any
 * group left empty removed with it — a heading over nothing is a claim that
 * something is missing.
 */
export function tilesForRole(role: Role): TileGroup[] {
  return LANDING_GROUPS.map((group) => ({
    label: group.label,
    tiles: group.tiles.filter((t) =>
      t.needs === "write" ? canEditPage(role, pathOf(t.href)) : canReachPage(role, pathOf(t.href))
    ),
  })).filter((group) => group.tiles.length > 0);
}

/**
 * Where the bar's Back goes, or null when there is nowhere back to be — the
 * landing page itself.
 *
 * DETERMINISTIC, NEVER `history.back()`: a shared iPad's history is whatever
 * the last person left in it. Three answers, in order:
 *   1. the breadcrumb trail — `?from=` records the route actually taken, so
 *      a record reached through a vendor goes back to that vendor;
 *   2. a detail route with no trail (a pasted or remembered URL) goes to its
 *      own list, which `resolveRoute` knows;
 *   3. everything else — a list, /account — goes home.
 */
export function tabletBackHref(pathname: string, params: RawSearchParams): string | null {
  if (pathname === TABLET_HOME) return null;

  const trail = parseTrail(params, { href: "", label: "" });
  const last = trail[trail.length - 1];
  if (last && last.href !== "") return last.href;

  const position = resolveRoute(pathname);
  if (position) {
    const section = findSection(position.sectionSlug);
    const sub = section && findSub(section, position.subSlug);
    if (sub && sub.href !== pathname) return sub.href;
  }

  return TABLET_HOME;
}
