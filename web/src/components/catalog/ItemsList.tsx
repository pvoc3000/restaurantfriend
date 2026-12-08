"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { inRange } from "@/lib/dateRange";
import { RangePicker } from "@/components/ui/RangePicker";
import { qty } from "@/lib/catalog";
import { urlFilterParams } from "@/lib/filterMenus";
import {
  itemDetailHref,
  itemFiltersToQuery,
  parseItemFilters,
  type ActiveFilter,
  type ItemFilters,
  type SortKey,
  LAST_ORDERED_PRESETS,
} from "@/lib/itemFilters";
import { makeComparator, type SortDir, type SortValue } from "@/lib/tableSort";
import { usePublishRecordSet } from "@/lib/recordSet";
import { DataTable, type DataColumn } from "./DataTable";
import { Checkbox } from "@/components/ui/Checkbox";
import { TextInput } from "@/components/ui/TextInput";
import { SearchGlyph } from "@/components/ui/SearchGlyph";
import { ControlField } from "@/components/ui/ControlField";
import { PageHeading } from "@/components/ui/PageHeading";
import { NewInventoryItem } from "./NewInventoryItem";
import { InventoryItemActions } from "./InventoryItemActions";
import { PickList } from "@/components/ui/PickList";
import type { ItemRow } from "@/app/(app)/items/page";
import { ActionMenu, type ActionMenuItem } from "@/components/ui/ActionMenu";
import { SelectionBar } from "@/components/ui/SelectionBar";
import { PAUSED } from "@/components/ui/FilterMenus";
import { FilterToggle } from "@/components/ui/FilterToggle";

const ACTIVE_TABS: { key: ActiveFilter; label: string }[] = [
  { key: "active", label: "Active" },
  { key: "inactive", label: "Inactive" },
  { key: "all", label: "All" },
];

const WIDTHS_STORAGE_KEY = "rf.items.columnWidths.v1";

// Sorting by category or section turns the list into a grouped report: a
// banner row before each run of matching rows. Only these two group — the rest
// (name, par, price, date) have no meaningful repeated value to break on.
const GROUPING_KEYS: SortKey[] = ["category", "section"];

function groupLabel(item: ItemRow, key: SortKey): string {
  if (key === "section") {
    return item.inventory_item_locations[0]?.shop_sections?.display_name ?? "No section";
  }
  return item.category ?? "No category";
}

/**
 * What each sortable column sorts on. Sections sort by their numeric
 * sort_order, not the display name, so the list follows the physical walk order
 * of the shop rather than alphabet.
 */
function sortValue(item: ItemRow, key: SortKey): SortValue {
  const il = item.inventory_item_locations[0] ?? null;
  switch (key) {
    case "name":
      return item.name;
    case "category":
      return item.category;
    case "section":
      return il?.shop_sections?.sort_order ?? null;
    case "par":
      return il?.default_par === null || il?.default_par === undefined
        ? null
        : Number(il.default_par);
    case "unit":
      return item.base_unit;
    case "last":
      // YYYY-MM-DD sorts chronologically as a string.
      return item.last_order_date;
  }
}

/**
 * The general catalog list (brief §D) — search / category / active /
 * last-ordered, with multi-select deactivate. Unlike /cleanup this shows the
 * whole catalog, healthy rows included; it's the way in to item detail.
 *
 * Filters live in the URL so they survive a trip into item detail and back.
 * The URL is written with history.replaceState rather than router.replace on
 * purpose: router.replace would re-run the server component (a full refetch of
 * ~790 items) on every keystroke, and all the filtering here is client-side.
 */
export function ItemsList({
  items,
  categories,
  activeLocationCode,
  initialFilters,
  today,
  orgId,
  editable,
}: {
  items: ItemRow[];
  categories: string[];
  activeLocationCode: string | null;
  initialFilters: ItemFilters;
  /** The org's calendar day — what the Last-ordered presets resolve on. */
  today: string;
  orgId: string;
  /** The Page Permissions sheet's cell for /items — false hides New item,
   *  the selection column and the bulk Deactivate bar. */
  editable: boolean;
}) {
  const router = useRouter();
  const supabase = createClient();

  // Seeded from the ADDRESS BAR where it can be read, and only from the props
  // otherwise — see `urlFilterParams`. A back or forward restore hands this
  // component the props of whatever query the history entry was created with,
  // which after a `replaceState` is not the query it now shows.
  const [filters, setFilters] = useState<ItemFilters>(() => {
    const live = urlFilterParams("/items");
    return live ? parseItemFilters(live) : initialFilters;
  });
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);


  function update(patch: Partial<ItemFilters>) {
    const next = { ...filters, ...patch };
    setFilters(next);
    const query = itemFiltersToQuery(next);
    window.history.replaceState(null, "", query ? `/items?${query}` : "/items");
  }

  /** Choosing a filter is asking for it: the filters come back on. */
  function pick(patch: Partial<ItemFilters>) {
    update({ ...patch, filtersOff: false });
  }

  // THE FILTER TOGGLE (`ui/FilterToggle`): the search always refines, and the
  // toggle sets Last ordered, Category and Show aside. Idle when all three are
  // at their widest anyway — nothing to switch off.
  const filtersIdle = !filters.category && filters.active === "all" && !filters.last;
  const off = filters.filtersOff && !filtersIdle;

  const visible = useMemo(() => {
    const t = filters.q.trim().toLowerCase();
    return items.filter((i) => {
      if (
        t &&
        !i.name.toLowerCase().includes(t) &&
        !(i.category ?? "").toLowerCase().includes(t)
      ) {
        return false;
      }
      if (off) return true;
      if (filters.active === "active" && !i.is_active) return false;
      if (filters.active === "inactive" && i.is_active) return false;
      if (filters.category && i.category !== filters.category) return false;
      // A range over the last order date; an item never ordered here has no
      // date to fall inside one, so any range hides it.
      if (
        filters.last &&
        (!i.last_order_date || !inRange(i.last_order_date, filters.last))
      ) {
        return false;
      }
      return true;
    });
  }, [items, filters, off]);

  const grouping = GROUPING_KEYS.includes(filters.sort) ? filters.sort : null;

  const sorted = useMemo(
    () =>
      [...visible].sort(
        makeComparator<ItemRow>({
          value: (item) => sortValue(item, filters.sort),
          dir: filters.dir,
          // Two shop sections can share a sort_order; tie-break on the label so
          // each group stays one contiguous run under its header. Name is the
          // final tiebreaker so equal rows keep a stable order.
          tiebreaks: [
            ...(grouping ? [(item: ItemRow) => groupLabel(item, grouping)] : []),
            (item: ItemRow) => item.name,
          ],
        })
      ),
    [visible, filters.sort, filters.dir, grouping]
  );


  // The found set, in the order it's on screen, for the record book on item
  // detail (lib/recordSet). `sorted`, not `items`: what the book walks has to
  // be what you can see, filters, search and sort included.
  usePublishRecordSet(
    "/items",
    useMemo(
      () => sorted.map((i) => ({ id: i.id, href: itemDetailHref(i.id, filters) })),
      [sorted, filters]
    )
  );

  const visibleIds = visible.map((i) => i.id);
  const allVisibleChecked =
    visibleIds.length > 0 && visibleIds.every((id) => checked.has(id));

  function toggleAllVisible() {
    setChecked((prev) => {
      const next = new Set(prev);
      if (allVisibleChecked) visibleIds.forEach((id) => next.delete(id));
      else visibleIds.forEach((id) => next.add(id));
      return next;
    });
  }

  function toggleOne(id: string) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // "Here" deactivates the item-location rows at the current location; the
  // catalog master stays active elsewhere. "Everywhere" deactivates the item
  // itself — same two scopes the cleanup drawer offers, one item at a time.
  async function deactivate(scope: "here" | "everywhere") {
    const rows = items.filter((i) => checked.has(i.id));
    if (rows.length === 0) return;
    setBusy(true);
    setError(null);

    if (scope === "here") {
      const ilIds = rows
        .map((r) => r.inventory_item_locations[0]?.id)
        .filter((id): id is string => !!id);
      if (ilIds.length === 0) {
        setError("None of the selected items are stocked at this location.");
        setBusy(false);
        return;
      }
      const { error } = await supabase
        .from("inventory_item_locations")
        .update({ is_active: false })
        .in("id", ilIds);
      if (error) {
        setError(error.message);
        setBusy(false);
        return;
      }
    } else {
      const { error } = await supabase
        .from("inventory_items")
        .update({ is_active: false })
        .in(
          "id",
          rows.map((r) => r.id)
        );
      if (error) {
        setError(error.message);
        setBusy(false);
        return;
      }
    }

    setChecked(new Set());
    setBusy(false);
    router.refresh();
  }

  const itemNames = useMemo(() => items.map((i) => i.name), [items]);

  /** Every command but New acts on the ticked rows, so with none ticked those
   *  rows are dead — and the menu, opened, says why. */
  const nothingTicked = checked.size === 0;

  /**
   * `NewInventoryItem` owns its own dialog, so the menu's row has to come FROM
   * it — `NewBill`'s shape one screen over. No fallback branch: this is only
   * ever called inside the `editable` test that used to gate the button.
   */
  const withNewItem = (render: (items: ActionMenuItem[]) => ReactNode) => (
    <NewInventoryItem orgId={orgId} categories={categories} existingNames={itemNames}>
      {(open) => render([{ label: "New Inventory Item", onSelect: open }])}
    </NewInventoryItem>
  );

  /**
   * DUPLICATE SELECTED AND DELETE SELECTED ARE THE ROW MENU'S OWN COMMANDS
   * (Mark, 2026-09-11), over the ticked rows instead of one — ONE
   * implementation behind both doors, taking the items as a parameter, which
   * is the PO list's rule and its reason: what gets remembered in one copy and
   * forgotten in the other is the confirm and the row-count check, and here
   * that confirm is a whole dialog that counts what a delete would cascade.
   *
   * So `InventoryItemActions` keeps owning both verbs, its usage count, its
   * "Deactivate instead" offer and its dialog, and hands the menu its two rows.
   * Nothing about either command is re-implemented here.
   */
  const withItemActions = (render: (items: ActionMenuItem[]) => ReactNode) => (
    <InventoryItemActions
      items={items
        .filter((i) => checked.has(i.id))
        .map((i) => ({ id: i.id, name: i.name, isActive: i.is_active }))}
      existingNames={itemNames}
      scope="selection"
    >
      {render}
    </InventoryItemActions>
  );

  const columns: DataColumn<ItemRow>[] = [
    // The selection column exists for the bulk Deactivate bar, so it goes with
    // it: a Read Only role (a supervisor, per the Page Permissions sheet) gets
    // no boxes to tick and no bar to act from.
    ...(editable ? [{
      key: "select",
      label: "",
      width: 40,
      // No label and nothing to sort by — the header cell carries the
      // select-all instead. See DataColumn.header.
      header: (
        <Checkbox
          checked={allVisibleChecked}
          onChange={toggleAllVisible}
          label="select all"
        />
      ),
      render: (item) => (
        <Checkbox
          checked={checked.has(item.id)}
          onChange={() => toggleOne(item.id)}
          label={`select ${item.name}`}
        />
      ),
    } satisfies DataColumn<ItemRow>] : []),
    {
      key: "name",
      label: "Item",
      width: 310,
      // The column that IS the row, and the way into the record.
      pinned: true,
      sortValue: (item) => sortValue(item, "name"),
      render: (item) => (
        <>
          <Link
            href={itemDetailHref(item.id, filters)}
            className="text-ink underline decoration-neutral-400 underline-offset-[3px] hover:decoration-neutral-900"
          >
            {item.name}
          </Link>
          {!item.is_active && (
            <span className="ml-1.5 border border-neutral-300 bg-neutral-100 px-1 text-xs text-muted">
              inactive
            </span>
          )}
          {!item.inventory_item_locations[0] && (
            <span className="ml-1.5 border border-ink bg-mark-fill px-1 text-xs text-ink">
              not stocked here
            </span>
          )}
        </>
      ),
    },
    {
      key: "category",
      label: "Category",
      width: 170,
      sortValue: (item) => sortValue(item, "category"),
      render: (item) => <span className="text-muted">{item.category ?? "—"}</span>,
    },
    {
      key: "section",
      label: "Section",
      width: 205,
      hideWhenCompact: true,
      sortValue: (item) => sortValue(item, "section"),
      render: (item) => (
        <span className="text-muted">
          {item.inventory_item_locations[0]?.shop_sections?.display_name ?? "—"}
        </span>
      ),
    },
    {
      key: "par",
      label: "Par",
      width: 85,
      align: "right",
      sortValue: (item) => sortValue(item, "par"),
      render: (item) => (
        <span className="text-muted">
          {qty(item.inventory_item_locations[0]?.default_par)}
        </span>
      ),
    },
    {
      key: "unit",
      label: "Unit",
      width: 85,
      sortValue: (item) => sortValue(item, "unit"),
      render: (item) => <span className="text-muted">{item.base_unit}</span>,
    },
    {
      key: "last",
      label: "Last ordered",
      width: 145,
      hideWhenCompact: true,
      sortValue: (item) => sortValue(item, "last"),
      render: (item) =>
        item.last_order_date ? (
          <span className="tabular-nums text-muted">{item.last_order_date}</span>
        ) : (
          <span className="tabular-nums text-accent">never</span>
        ),
    },
    // The row's own commands — Duplicate and Delete (Mark, 2026-09-04). The
    // selection bar stays for the batch deactivate; acting on ONE item should
    // not mean ticking it and reading a bar written for many. Unlabelled, so
    // it stays out of the Columns menu, and 68 = the 36px button plus the
    // cell's padding (VendorItemsTable's arithmetic).
    ...(editable
      ? [
          {
            key: "actions",
            label: "",
            width: 68,
            render: (item: ItemRow) => (
              <span className="flex justify-end">
                <InventoryItemActions
                  items={[{ id: item.id, name: item.name, isActive: item.is_active }]}
                  existingNames={itemNames}
                />
              </span>
            ),
          } satisfies DataColumn<ItemRow>,
        ]
      : []),
  ];

  return (
    <div className="space-y-4">
      {/* ONE "ACTIONS" MENU FOR THE SCREEN (Mark, 2026-09-11), the third in a
          day after the purchase order and bill lists, in the TITLE row the
          create command already rode in (Mark, 2026-09-10: "move the action
          button into the identity row top right aligned"), in FOUR GROUPS
          (Mark, 2026-09-11, adding the rules one at a time once he had it in
          front of him): New Inventory Item, which is the only row here that
          does not read the selection — then the two Deactivates, then
          Duplicate and Delete Selected, then Clear Selection on its own,
          being housekeeping rather than a command against the catalog.

          `NewInventoryItem` KEEPS OWNING ITS COMMAND and hands the row out
          through a render prop — `OrderCommandMenu`'s arrangement, so the
          dialog, the duplicate warning and the write stay where they are and
          only the command's PLACE moves.

          FLAT, NOT A "Deactivate ▸" SUBMENU, which is where this departs from
          the PO list's "Mark ▸". Two variants do not earn a submenu — that one
          groups three and Documents four — and the destructive half of this
          pair deserves to be VISIBLE rather than a hover away, which is the
          opposite of what hiding it would achieve.

          NOTHING IS RENDERED BELOW purchaser+, unlike the bill list's,
          because every row here writes: there is no read command to keep the
          menu meaningful, so an empty one would be worse than none.

          SINCE 2026-12-08 THE MENU HOLDS NEW INVENTORY ITEM ALONE: the
          selection's rows moved to the bar pinned under the column labels
          (`ui/SelectionBar`), which appears the moment a box is ticked, and
          Clear Selection became that bar's Clear. */}
      <PageHeading
        title="Inventory"
        code={activeLocationCode}
        visible={visible.length}
        total={items.length}
        noun="inventory items"
        action={
          editable
            ? withNewItem((newItem) => (
                <ActionMenu
                  label="Actions"
                  ariaLabel="Actions for inventory"
                  minWidth={250}
                  items={newItem}
                />
              ))
            : null
        }
      />

      {/* Search · last ordered · category · show (Mark, 2026-09-08, placing
          the range picker "between the search bar and category picklist").
          Every control but the search is CAPTIONED and Active is a picklist
          (Mark, 2026-09-10) — `ui/ControlField`'s rule: a collapsed control
          names its own dimension. `items-end` puts the uncaptioned search on
          the line of the fields. */}
      <div className="flex flex-wrap items-end gap-4">
        <TextInput
          value={filters.q}
          onValueChange={(q) => update({ q })}
          aria-label="Search name or category"
          clearLabel="Clear the search"
          search
          icon={<SearchGlyph />}
        />
        {/* The filter toggle, flush against the search box and the first
            filter it governs (`-ml-4` takes back the row's gap). */}
        <div className="-ml-4 flex items-end">
          <FilterToggle
            on={!filters.filtersOff}
            idle={filtersIdle}
            onToggle={() => update({ filtersOff: !filters.filtersOff })}
          />
          {/* Last ordered, as a range over the date rather than the four age
              tabs it replaced. Its presets are those tabs' three bands; a
              client filter, so it writes the URL like the others. */}
          <div className={off ? PAUSED : undefined}>
            <ControlField label="Last ordered">
              <div className="w-64">
                <RangePicker
                  value={filters.last}
                  onChange={(last) => pick({ last })}
                  presets={LAST_ORDERED_PRESETS}
                  today={today}
                  ariaLabel="Last ordered"
                  placeholder="Any time"
                />
              </div>
            </ControlField>
          </div>
        </div>
        {/* A PickList, not a native <select> (Mark, 2026-08-01 — he named this
            one). Past 8 categories it also gains the find box, which the OS
            menu could never offer on an iPad. */}
        <div className={off ? PAUSED : undefined}>
          <ControlField label="Category">
            <PickList
              variant="field"
              ariaLabel="Category"
              value={filters.category}
              repick
              onPick={(category) => pick({ category })}
              options={[
                { value: "", label: "All categories" },
                ...categories.map((c) => ({ value: c, label: c })),
              ]}
              className="w-56"
            />
          </ControlField>
        </div>
        <div className={off ? PAUSED : undefined}>
          <ControlField label="Show">
            <PickList
              variant="field"
              ariaLabel="Active state"
              value={filters.active}
              repick
              onPick={(active) => pick({ active: active as ActiveFilter })}
              options={ACTIVE_TABS.map((t) => ({ value: t.key, label: t.label }))}
              fit
            />
          </ControlField>
        </div>
      </div>

      {/* WHAT THE LAST COMMAND SAID, in the band slot — the purchasing lists'
          placement (2026-09-11), reached the same way: the selection bar it
          used to sit in is gone, its "N selected" having only restated the
          ticks. Red type on the mark fill, because a refused write is
          something WRONG. */}
      {error && (
        <p className="border border-ink bg-mark-fill px-4 py-3 text-sm text-accent">{error}</p>
      )}

      {/* `InventoryItemActions` WRAPS THE TABLE rather than sitting inside the
          bar, because it draws the delete dialog: a dialog rendered inside the
          pinned bar would be inside a sticky header cell's stacking context,
          and `position: fixed` does not lift it out of that. */}
      {withItemActions((itemRows) => (
        <DataTable
          rows={sorted}
          columns={columns}
          rowKey={(item) => item.id}
          storageKey={WIDTHS_STORAGE_KEY}
          columnChooser
          // Below xl the list sheds Section and Last ordered (Mark, 2026-07-31),
          // taking the row from 1040px to 690 — which fits a portrait iPad's
          // 736px column, so the column labels can stick. Both are still on the
          // item's own screen.
          compactBelow={1280}
          // Inactive items stay in the list but recede; the row still carries an
          // "inactive" badge, because colour alone shouldn't have to say it.
          rowClassName={(item) => (item.is_active ? "" : "text-faint")}
          // Bands only when the sort IS a groupable column — Category or Section.
          // The rows are already contiguous by that label, because `sorted`
          // tie-breaks on it. See DataGroup.
          group={grouping ? { label: (item) => groupLabel(item, grouping) } : undefined}
          sort={{ key: filters.sort, dir: filters.dir }}
          onSortChange={(next) =>
            update({ sort: next.key as SortKey, dir: next.dir as SortDir })
          }
          empty={<p className="text-sm text-muted">No items match these filters.</p>}
          // THE SELECTION BAR, pinned under the column labels (2026-12-08) — the
          // commands that were the Actions menu's rows from 2026-09-11, in the
          // same order: the two Deactivates, then Duplicate and Delete Selected.
          pinnedBar={
            editable && !nothingTicked ? (
              <SelectionBar
                count={checked.size}
                noun={["item", "items"]}
                onClear={() => setChecked(new Set())}
                items={[
                  {
                    label: `Deactivate Here${activeLocationCode ? ` (${activeLocationCode})` : ""}`,
                    disabled: busy,
                    onSelect: () => void deactivate("here"),
                  },
                  {
                    label: busy ? "Working…" : "Deactivate Everywhere",
                    danger: true,
                    disabled: busy,
                    onSelect: () => void deactivate("everywhere"),
                  },
                  ...itemRows,
                ]}
              />
            ) : null
          }
        />
      ))}
    </div>
  );
}
