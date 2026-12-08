"use client";

import type { ReactNode } from "react";
import { ActionMenu, type ActionMenuItem } from "@/components/ui/ActionMenu";
import { BUTTON_CLASS, DANGER_BUTTON_CLASS } from "@/components/ui/buttons";

/**
 * WHAT YOU CAN DO WITH THE TICKED ROWS, for `DataTable`'s `pinnedBar` (Mark,
 * 2026-12-07, on the schedule record: "what you can do with checked rows
 * should be immediately apparent"; rolled out to every list with a selection
 * on 2026-12-08). The count, the commands, and Clear at the right margin.
 *
 * IT TAKES `ActionMenuItem`s, the shape the screens' Actions menus already
 * build, so a component that owns its commands (`InventoryItemActions`,
 * `BillBatchActions`, `SpecialOrderBatchActions`, `PrintPacket`) hands the bar
 * the same rows it used to hand the menu — the commands moved, their
 * implementations did not. A plain row is a button (red when `danger`); a row
 * with `items` is a small `ActionMenu` of its own, opening its submenu
 * downward — the PO list's Mark ▸ and Documents ▸. `separatorBefore` means
 * nothing in a row of buttons and is ignored.
 *
 * Pass it to `pinnedBar` ONLY while something is ticked; with nothing ticked
 * the bar is gone and the labels sit on the rows.
 */
export function SelectionBar({
  count,
  noun,
  items,
  onClear,
  before,
  after,
}: {
  count: number;
  /** Singular and plural — ["tag", "tags"]. */
  noun: [string, string];
  items: ActionMenuItem[];
  onClear: () => void;
  /** Options the buttons read, set before pressing them — Tags' Hide Price. */
  before?: ReactNode;
  /** After the buttons — a refusal line, say. */
  after?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      <span className="font-medium">
        {count} {count === 1 ? noun[0] : noun[1]} selected
      </span>
      {before}
      {items.map((item) =>
        item.items ? (
          <ActionMenu
            key={item.label}
            label={item.label}
            items={item.items}
            disabled={item.disabled}
            align="left"
            minWidth={200}
          />
        ) : (
          <button
            key={item.label}
            type="button"
            className={item.danger ? DANGER_BUTTON_CLASS : BUTTON_CLASS}
            disabled={item.disabled}
            onClick={item.onSelect}
          >
            {item.label}
          </button>
        )
      )}
      {after}
      <button
        type="button"
        onClick={onClear}
        className="ml-auto text-muted underline underline-offset-[3px] hover:text-ink"
      >
        Clear
      </button>
    </div>
  );
}
