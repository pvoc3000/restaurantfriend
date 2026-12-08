"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { qty, unitPrice, unitPriceLabel, type CatalogVendorItem } from "@/lib/catalog";
import { withFrom, type Crumb } from "@/lib/breadcrumbs";
import type { StaleBucket } from "@/lib/lastOrdered";
import { PACKAGE_DESC_OPTIONS } from "@/lib/units";
import { InlineValue } from "./InlineValue";
import { confirmRelink } from "./confirmRelink";
import type { PickOption } from "@/components/ui/PickList";
import { OpenRecordLink } from "@/components/ui/OpenRecordLink";
import { ActiveToggle } from "./ActiveToggle";
import { DataTable, type DataColumn } from "./DataTable";
import {
  ListFilters,
  listFiltersIdle,
  type ActiveFilter,
  type StaleFilter,
} from "./ListFilters";
import { VendorItemActions } from "./VendorItemActions";

// On the vendor screen each row belongs to a different inventory item, so the
// query embeds the item; on the item screen that column is redundant.
export type VendorItemWithItem = CatalogVendorItem & {
  inventory_items?: {
    id: string;
    name: string;
    base_unit: string;
    category?: string | null;
  } | null;
  // Attached by the vendor screen: when the linked inventory item was last
  // ordered AT THE ACTIVE LOCATION (`item_last_ordered`), same semantics as the
  // Inventory list. Not vendor-item specific — see the note in the page.
  last_order_date?: string | null;
  stale?: StaleBucket;
};

/**
 * Inline-editable vendor-item grid, shared by item detail (all vendors for one
 * item) and vendor detail (all items for one vendor). Sorting and column
 * resizing come from DataTable, same as every other list.
 *
 * Price edits go straight to vendor_items.price — the DB trigger writes the
 * price history, so nothing is logged here (CLAUDE.md rule 6). package_content
 * is in the ITEM's base unit.
 *
 * EVERY CELL TAKES `canEdit`, not just the ⋯ menu (2026-09-07). They used to
 * render for everyone and let the database refuse, which below purchaser+ is a
 * cell that opens, accepts typing, matches zero rows and returns NO error — the
 * Page Permissions rule, which this table had been missed by.
 */
export function VendorItemsTable({
  vendorItems,
  baseUnit,
  showVendor = false,
  showItem = false,
  itemOptions = [],
  scroll = false,
  fillViewport = false,
  from,
  filters = false,
  heading,
  showLastOrdered = false,
  canEdit = false,
}: {
  vendorItems: VendorItemWithItem[];
  baseUnit?: string;
  showVendor?: boolean;
  showItem?: boolean;
  /** Every inventory item, for the Item column's picklist — `showItem` with
   *  `canEdit` only. Empty, the column is a link and nothing more. */
  itemOptions?: PickOption[];
  /** Own scroll pane with a sticky header — for vendors with hundreds of items. */
  scroll?: boolean;
  /** With `scroll`: that pane ends at the foot of the window, however few rows
   *  survive the filters. See `DataTable`. */
  fillViewport?: boolean;
  /** Where links out of this table should return to. */
  from?: Crumb;
  /** Search + category + active + last-ordered bar, as on the Inventory list. */
  filters?: boolean;
  /** Sits in the table's own strip, above the last column header —
   *  see DataTable's `leading`. The heading belongs ON the table it names,
   *  not floating 40px above it (Mark, 2026-08-01 and again 2026-08-02). */
  heading?: ReactNode;
  showLastOrdered?: boolean;
  /**
   * Purchaser+, which is what the RLS policy on `vendor_items` allows. EVERY
   * cell reads it: an `InlineValue` that renders for everyone offers a write
   * the database silently refuses (zero rows, no error), which is the whole
   * reason `readOnly` exists. The ⋯ menu is gated for the sharper version of
   * the same argument — it OFFERS a delete.
   */
  canEdit?: boolean;
}) {
  const [term, setTerm] = useState("");
  const [category, setCategory] = useState("");
  // "All" rather than Inventory's "Active" default: this screen has always
  // shown every one of a vendor's items, and silently hiding the inactive ones
  // on load would look like data loss.
  const [active, setActive] = useState<ActiveFilter>("all");
  const [stale, setStale] = useState<StaleFilter>("any");
  // The filter toggle (`ui/FilterToggle`, in `ListFilters`): off sets Category,
  // Show and Last ordered aside, keeping their values. Idle when all are at
  // their widest anyway — nothing to switch off.
  const [filtersOff, setFiltersOff] = useState(false);
  const off =
    filtersOff &&
    !listFiltersIdle({ category, active, stale: showLastOrdered ? stale : undefined });

  const categories = useMemo(
    () =>
      [
        ...new Set(
          vendorItems
            .map((vi) => vi.inventory_items?.category)
            .filter((c): c is string => !!c)
        ),
      ].sort(),
    [vendorItems]
  );

  const staleCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const vi of vendorItems) if (vi.stale) counts[vi.stale] = (counts[vi.stale] ?? 0) + 1;
    return counts;
  }, [vendorItems]);

  const visible = useMemo(() => {
    if (!filters) return vendorItems;
    const words = term.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return vendorItems.filter((vi) => {
      // The search always refines; the filters apply unless toggled off.
      if (words.length > 0) {
        // Every word must appear somewhere in the row, so "bag brown" matches
        // regardless of which field each word came from.
        const haystack = [
          vi.inventory_items?.name,
          vi.vendors?.name,
          vi.product_id,
          vi.brand,
          vi.description,
          vi.package_desc,
          vi.notes,
          vi.inventory_items?.category,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!words.every((word) => haystack.includes(word))) return false;
      }
      if (off) return true;
      if (active === "active" && !vi.is_active) return false;
      if (active === "inactive" && vi.is_active) return false;
      if (category && vi.inventory_items?.category !== category) return false;
      if (showLastOrdered && stale !== "any" && vi.stale !== stale) return false;
      return true;
    });
  }, [vendorItems, filters, term, category, active, stale, showLastOrdered, off]);

  const unitFor = (vi: VendorItemWithItem) =>
    vi.inventory_items?.base_unit ?? baseUnit ?? "unit";

  const link = (href: string) => (from ? withFrom(href, from) : href);

  const columns: DataColumn<VendorItemWithItem>[] = [
    // Active leads on every catalog table (Mark, 2026-07-23): the on/off state
    // is the first thing scanned, and a fixed first position keeps the toggles
    // aligned across screens.
    {
      key: "is_active",
      label: "Active",
      width: 95,
      sortValue: (vi) => (vi.is_active ? 0 : 1),
      // A SWITCH, with the two Active columns beside it (Mark, 2026-09-11).
      // This is the vendor record's OTHER Active column — its Items tab —
      // and a page carrying one of each shape is the very confusion the
      // switch exists to end.
      //
      // WHICH ALSO REACHES THE ITEM RECORD, since this is ONE table rendered
      // on both screens, and that is the right outcome rather than a side
      // effect: making a cell behave differently on one of the two screens it
      // appears on is the "I edited this and it only changed here" complaint
      // this file already warns about for this exact component.
      render: (vi) => (
        <ActiveToggle
          table="vendor_items"
          id={vi.id}
          active={vi.is_active}
          readOnly={!canEdit}
          control="switch"
          label="Vendor item active"
        />
      ),
    },
    // The INVENTORY item's category, second (Mark, 2026-08-02) — the same
    // column PO detail calls Type and groups its lines by, from the same
    // `inventory_items.category`. It sits before the item's name for the reason
    // it does there: it's what a run of rows has in common, so it reads as the
    // heading of the run rather than as a fact about each row. Nothing new is
    // fetched — the category filter above this table already reads it.
    {
      key: "item_category",
      label: "Type",
      width: 150,
      sortValue: (vi) => vi.inventory_items?.category ?? null,
      // Inside a type, by name — a category sort alone leaves the run in
      // whatever order it arrived, which reads as unsorted.
      sortTiebreaks: [(vi) => vi.inventory_items?.name ?? ""],
      render: (vi) =>
        vi.inventory_items?.category ? (
          <span className="text-muted">{vi.inventory_items.category}</span>
        ) : (
          <span className="text-subtle">—</span>
        ),
    },
    ...(showVendor
      ? [
          {
            key: "vendor",
            label: "Vendor",
            // ...and on the item's screen, this one is.
            pinned: true,
            width: 180,
            sortValue: (vi: VendorItemWithItem) => vi.vendors?.name ?? null,
            render: (vi: VendorItemWithItem) => (
              <>
                {vi.vendors ? (
                  <Link
                    href={link(`/vendors/${vi.vendors.id}`)}
                    className="text-ink underline decoration-neutral-400 underline-offset-[3px] hover:decoration-neutral-900"
                  >
                    {vi.vendors.name}
                  </Link>
                ) : (
                  "—"
                )}
                {vi.vendors && !vi.vendors.is_active && (
                  <span className="ml-1 border border-neutral-300 bg-neutral-100 px-1 text-xs text-muted">
                    vendor inactive
                  </span>
                )}
              </>
            ),
          },
        ]
      : []),
    ...(showItem
      ? [
          {
            key: "item",
            label: "Item",
            width: 205,
            // On the vendor's screen this column IS the row.
            pinned: true,
            sortValue: (vi: VendorItemWithItem) => vi.inventory_items?.name ?? null,
            // An INLINE PICKLIST for an editor (Mark, 2026-10-01: "use the
            // picklist in the vendor items table too, but the inline type"),
            // where a linked row was a link and only "unlinked" opened a
            // search dialog. The arrow inside the cell keeps the route to the
            // item's record that the name used to be. "Not linked" at the top
            // unlinks (Mark, 2026-10-01), the ⋯ menu's Unlink having gone —
            // the row keeps its history and price and drops off the guide.
            render: (vi: VendorItemWithItem) =>
              canEdit && itemOptions.length > 0 ? (
                <span className="flex min-w-0 items-center gap-1">
                  <span className="min-w-0 flex-1">
                    <InlineValue
                      kind="pick"
                      table="vendor_items"
                      id={vi.id}
                      column="inventory_item_id"
                      ariaLabel="Inventory item"
                      value={vi.inventory_items?.id ?? null}
                      placeholder="unlinked"
                      // Red, as the dead text was — the 71 rows that need a
                      // link should still stand out. IMPORTANT (`!`) because
                      // PickList greys an empty face with `text-faint` on the
                      // same element, and two colour utilities resolve by
                      // stylesheet order, not by which one the caller passed.
                      className={vi.inventory_items ? "" : "text-accent!"}
                      options={itemOptions}
                      clearLabel="Not linked"
                      activateTable="inventory_items"
                      confirmChange={(next, before) =>
                        confirmRelink(vi, before as string | null, next as string | null, itemOptions)
                      }
                    />
                  </span>
                  {vi.inventory_items && (
                    <OpenRecordLink
                      placement="inline"
                      href={link(`/items/${vi.inventory_items.id}`)}
                      label="Open the inventory item"
                    />
                  )}
                </span>
              ) : vi.inventory_items ? (
                <Link
                  href={link(`/items/${vi.inventory_items.id}`)}
                  className="text-ink underline decoration-neutral-400 underline-offset-[3px] hover:decoration-neutral-900"
                >
                  {vi.inventory_items.name}
                </Link>
              ) : (
                <span className="text-accent">unlinked</span>
              ),
          },
        ]
      : []),
    {
      key: "product_id",
      label: "Product ID",
      width: 130,
      sortValue: (vi) => vi.product_id,
      render: (vi) => (
        <InlineValue
          readOnly={!canEdit}
          table="vendor_items"
          id={vi.id}
          column="product_id"
          value={vi.product_id}
        />
      ),
    },
    {
      key: "brand",
      label: "Brand",
      width: 130,
      sortValue: (vi) => vi.brand,
      render: (vi) => (
        <InlineValue
          readOnly={!canEdit}
          table="vendor_items"
          id={vi.id}
          column="brand"
          value={vi.brand}
        />
      ),
    },
    {
      key: "description",
      label: "Description",
      width: 310,
      sortValue: (vi) => vi.description,
      render: (vi) => (
        <InlineValue
          readOnly={!canEdit}
          table="vendor_items"
          id={vi.id}
          column="description"
          value={vi.description}
        />
      ),
    },
    {
      key: "package_desc",
      // "Sold as", matching the vendor-item screen: this column is what you buy
      // ONE of, not the size of it (Mark, 2026-07-30).
      label: "Sold as",
      width: 110,
      sortValue: (vi) => vi.package_desc,
      render: (vi) => (
        <InlineValue
          readOnly={!canEdit}
          table="vendor_items"
          id={vi.id}
          column="package_desc"
          value={vi.package_desc}
          kind="pick"
          options={PACKAGE_DESC_OPTIONS}
        />
      ),
    },
    {
      key: "package_content",
      label: "Content",
      width: 110,
      align: "right",
      sortValue: (vi) => (vi.package_content === null ? null : Number(vi.package_content)),
      /**
       * EDITABLE since 2026-09-07 (Mark: "I need to be able to edit the content
       * field from the vendor item tab on the inventory item detail screen").
       *
       * It was read-only from 2026-07-29 on the reasoning that it is derived
       * from the pack beside it, so a second hand-typed copy is only a way for
       * the two to disagree — and the vendor item's own RECORD has always
       * offered exactly this cell, as a plain number you type. So the rule was
       * never "this number is computed"; it was "the record is where you type
       * it", which is a rule about where rather than about what, and it cost a
       * trip to another screen for a correction you are looking straight at.
       *
       * WHAT THE ORIGINAL NOTE WAS RIGHT ABOUT, and it survives: a typed
       * content can silently disagree with the pack stored on the row, and
       * nothing HERE shows the pack. The record's `RecalcContent` is what
       * surfaces that — it appears only when the two differ, and names the
       * number it would write.
       *
       * The unit is the ITEM's `base_unit`, which on the vendor screen differs
       * from row to row, so the cell names it rather than leaving a bare number
       * announcing itself as "—, click to edit" down a column of identical
       * cells.
       */
      render: (vi) => (
        <InlineValue
          readOnly={!canEdit}
          table="vendor_items"
          id={vi.id}
          column="package_content"
          value={vi.package_content}
          kind="number"
          align="right"
          // A numeric column comes back with its scale ("18.000"), which is
          // what `qty` has always trimmed for this cell. Display only —
          // editing shows the raw value, which is the number you are correcting.
          format={(v) => qty(Number(v))}
          ariaLabel={`Content in ${unitFor(vi)}`}
        />
      ),
    },
    {
      key: "price",
      label: "Price",
      width: 110,
      align: "right",
      sortValue: (vi) => (vi.price === null ? null : Number(vi.price)),
      render: (vi) => (
        <InlineValue
          readOnly={!canEdit}
          table="vendor_items"
          id={vi.id}
          column="price"
          value={vi.price}
          kind="number"
          align="right"
        />
      ),
    },
    {
      key: "unit_price",
      label: "Unit price",
      width: 120,
      align: "right",
      // Sorts on the number, not the formatted string, so $9 < $10.
      sortValue: (vi) => unitPrice(vi),
      render: (vi) => (
        <span className="text-subtle">{unitPriceLabel(vi, unitFor(vi))}</span>
      ),
    },
    {
      key: "notes",
      label: "Notes",
      width: 180,
      sortValue: (vi) => vi.notes,
      render: (vi) => (
        <InlineValue
          readOnly={!canEdit}
          table="vendor_items"
          id={vi.id}
          column="notes"
          value={vi.notes}
        />
      ),
    },
    ...(showLastOrdered
      ? [
          {
            key: "last_ordered",
            label: "Last ordered",
            width: 145,
            sortValue: (vi: VendorItemWithItem) => vi.last_order_date ?? null,
            render: (vi: VendorItemWithItem) =>
              vi.last_order_date ? (
                <span className="tabular-nums text-muted">{vi.last_order_date}</span>
              ) : (
                <span className="text-accent">never</span>
              ),
          },
        ]
      : []),
    // The row's own commands, last — a ⋯ menu rather than a right-click, since
    // iPad Safari is the ordering surface and has no right-click to give.
    //
    // RENDERED FOR EVERYONE since 2026-09-07, because it now carries the route
    // to the row's own record and `/vendor-items` is readable below purchaser+.
    // Gating the only way in on a write permission would hide a screen the
    // Page Permissions sheet says staff may read.
    {
      key: "actions",
      label: "",
      // 36px button + the cell's own px-4. A narrower column CLIPS the target
      // rather than shrinking it — the table is `table-fixed` with `truncate`
      // cells — which is the same arithmetic the day-picker column needs
      // (WEEKDAY_PICKER_WIDTH).
      width: 68,
      render: (vi: VendorItemWithItem) => (
        <span className="flex justify-end">
          <VendorItemActions
            vendorItemId={vi.id}
            label={
              vi.inventory_items?.name ||
              [vi.brand, vi.description].filter(Boolean).join(" · ") ||
              "this vendor item"
            }
            isActive={vi.is_active}
            canEdit={canEdit}
            // The grid leaves out the pack, the per-location prices and
            // favorites, and the price history; this is how you reach them.
            // `link` carries the crumb, so the record comes back here rather
            // than to a bare list.
            openHref={link(`/vendor-items/${vi.id}`)}
          />
        </span>
      ),
    },
  ];

  const table = (
    <DataTable
      rows={visible}
      columns={columns}
      rowKey={(vi) => vi.id}
      // v2: the Type column arrived second, so a stored v1 layout has no width
      // for it and keeps the old ones where they were.
      storageKey={`rf.vendorItems.columnWidths.v2${showItem ? ".byVendor" : ".byItem"}`}
      columnChooser
      // Bands when — and only when — Type IS the sort. DataTable owns the sort
      // on this table, so it resolves that itself; see DataGroup.
      group={{
        sortKey: "item_category",
        label: (vi) => vi.inventory_items?.category ?? "No type",
      }}
      // The filters ride in the table's own strip, beside the columns eye
      // (Mark, 2026-08-01) — they work on this table, so they sit on it. See
      // DataTable's `leading`.
      leading={
        heading || filters ? (
          <div className="space-y-3">
            {heading}
            {filters ? (
              <ListFilters
                term={term}
                onTerm={setTerm}
                placeholder="Search item, product ID, brand, description…"
                filtersOff={filtersOff}
                onFiltersOff={setFiltersOff}
                categories={categories}
                category={category}
                onCategory={setCategory}
                active={active}
                onActive={setActive}
                stale={showLastOrdered ? stale : undefined}
                onStale={showLastOrdered ? setStale : undefined}
                staleCounts={staleCounts}
                totalCount={vendorItems.length}
              />
            ) : null}
          </div>
        ) : undefined
      }
      rowClassName={(vi) => (vi.is_active ? "" : "text-faint")}
      scroll={scroll}
      fillViewport={fillViewport}
      // No maxHeightClass: DataTable measures the remaining window instead
      // (lib/tableHead's useFillViewportHeight). The constant that used to live
      // here — 100vh − 36rem, sized around the filter bar — was 101px too tall
      // the moment this page's spacing changed, which is the argument against
      // constants rather than against that particular number.
      empty={
        <p className="text-sm text-muted">
          {vendorItems.length === 0
            ? "No vendor items yet. Link one from the vendor item's own record."
            : "No vendor items match these filters."}
        </p>
      }
    />
  );

  // No wrapper and no "n of n" line (Mark, 2026-08-01): the filters are inside
  // the table now, and the section heading already carries the count.
  return table;
}
