"use client";

import {
  Fragment,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import {
  activeGrouping,
  nextSortDir,
  sortRows,
  type SortDir,
  type SortValue,
} from "@/lib/tableSort";
import { useResizableColumns, type ColumnWidths, MIN_COLUMN_WIDTH } from "@/lib/columnWidths";
import { isColumnVisible, useColumnVisibility } from "@/lib/columnVisibility";
import {
  applyColumnOrder,
  isMovableColumn,
  movedColumnOrder,
  useColumnDrag,
  useColumnOrder,
  type ColumnDropTarget,
} from "@/lib/columnOrder";
import { useScrollMemory } from "@/lib/scrollMemory";
import {
  STICKY_HEAD_ROW,
  STICKY_HEAD_ROW_IN_PANE,
  STICKY_PINNED_BAR,
  STICKY_PINNED_BAR_IN_PANE,
  useExactViewportHeight,
  useFillViewportHeight,
  useOverflowOnlyWhenNeeded,
  useViewportAtLeast,
  STICKY_TOTALS_ROW,
} from "@/lib/tableHead";
import { ColumnHeader } from "./ColumnHeader";
import { ColumnsMenu } from "./ColumnsMenu";
import { ExtrasMenu, type ChooserExtras } from "./ExtrasMenu";

/** What a row knows about the table it is in. See `rowStyle`. */
export type RowLayout = { boundaries: number[] };

export type DataColumn<T> = {
  key: string;
  label: string;
  width: number;
  /**
   * The least this column may be squeezed to by a resize — its own drag, or
   * another column's drag paying with it (`resizeWeights`). Default 48. A
   * column holding a control with a real minimum (a `WeekdayPicker` needs
   * `WEEKDAY_PICKER_WIDTH`) declares it here, or a drag two columns away can
   * quietly clip its All/None off the edge.
   */
  minWidth?: number;
  align?: "right";
  /** Omit to make the column unsortable (e.g. a control column). */
  sortValue?: (row: T) => SortValue;
  /**
   * Applied in order when `sortValue` ties, never overriding the chosen
   * column. For a column with few distinct values — a category, a status —
   * the primary sort alone leaves the rows inside each group in whatever
   * order they arrived, which reads as unsorted.
   */
  sortTiebreaks?: ((row: T) => string)[];
  render: (row: T) => ReactNode;
  /** Cells truncate by default; opt out for cells that need to wrap. */
  wrap?: boolean;
  /**
   * Replaces the header's sort button with a control — the select-all checkbox
   * on a selection column, which has no label and nothing to sort by.
   */
  header?: ReactNode;
  /**
   * Drop this column BY DEFAULT when the table is compact — see DataTable's
   * `compactBelow`. For the reference data you'd read at a desk but not while
   * standing in the shop; it's still on the record's own screen. A default
   * only: the reader can bring it back from the Columns menu, whose checkbox
   * beats the width tier in both directions (lib/columnVisibility).
   */
  hideWhenCompact?: boolean;
  /**
   * Keep this column out of the Columns menu, so the reader can't hide it.
   *
   * For the column that IS the row — the item's name, the PO number — and for
   * control columns (select-all, the ⋯ menu), which carry no label to offer
   * anyway. Everything else is the reader's business.
   *
   * It does NOT hold the column in place: a pinned column still drags. See
   * `fixed` for that.
   */
  pinned?: boolean;
  /**
   * Keep this column in its DECLARED place — it can't be dragged, and the
   * movable columns flow around it.
   *
   * Separate from `pinned` since 2026-11-03 (Mark: "hiding and moving a column
   * are two different things"): `pinned` only stops a column being hidden, and
   * a pinned name column moves like any other. This is for a labelled CONTROL
   * whose position is part of how the screen works — Locations' Work here,
   * last for the thumb. A column with no label is already held in place.
   */
  fixed?: boolean;
};

/**
 * Turns a sorted list into a grouped report: a full-width band before each run
 * of rows sharing a label, with the size of the run.
 *
 * Grouping only makes sense on a column with repeated values — a category, a
 * section, a type — and only while THAT column is the sort, or you get a heading
 * every few rows instead of a break between runs. Two ways to say so:
 *
 *   - The caller decides, passing `undefined` when it doesn't apply. That's what
 *     the lists keeping their sort in the URL do (Inventory, Vendors,
 *     Employees), since they already hold the sort.
 *   - `sortKey`, for a table that leaves its sort to DataTable — the vendor's
 *     items. The caller has no way to know what the sort currently is, so it
 *     names the column and the table decides.
 *
 * Either way the rows must arrive already grouped, which follows from being
 * sorted by the same column.
 *
 * `summary` puts a SUBTOTAL on a closing row beneath each run, above a rule.
 *
 * It first went in the BAND, on the reasoning that the band already exists and
 * a table of 56px rows can't afford an extra row per group. Mark used it and
 * said otherwise (2026-08-05): "subtotals should be trailing the data, not
 * leading in the header band, and the values should align with their columns."
 * He is right, and the alignment is the whole of the argument — a subtotal is a
 * number you check against the column above it, and one rendered as a sentence
 * in the band is a number you have to re-read to place. Trailing also matches
 * how every printed register in this trade sets a total: under the run it sums,
 * not over it.
 *
 * So it returns a map KEYED BY COLUMN KEY rather than a ReactNode. The table
 * renders one cell per visible column and fills it from that map, which is what
 * makes the figures line up automatically and keeps working when the reader
 * hides or reorders a column.
 */
export type DataGroup<T> = {
  label: (row: T) => string;
  sortKey?: string;
  summary?: (rows: T[]) => Record<string, ReactNode>;
  /**
   * A SECOND heading INSIDE each band — FileMaker's own batch log, where a
   * black 8/4/2026 rule is followed by an underlined "ICE CREAM" over that
   * night's ice creams.
   *
   * Deliberately a lighter mark than the band: black text on white with a rule
   * under it, not a second filled bar. A second black band would read as
   * another break of the SAME weight, where this is a heading inside one — the
   * distinction the plan matrix already draws between its type band and its
   * cut heading.
   *
   * Like `label`, it can only band what the ORDER already groups, so the
   * caller's comparator must sort by the sub-key within each run.
   */
  subLabel?: (row: T) => string;
  /**
   * Open each run with a HEADING — black caps text over a rule — instead of the
   * filled black band.
   *
   * Mark, 2026-08-09, on the batch log: "the bands in the list don't need to be
   * black. Black all caps text should suffice." That is not a second opinion
   * about the band; it is the FileMaker screen beside it. FMP bands the DATE in
   * black and sets the item type under it as underlined black text — and a log
   * has ONE date, so the only grouping left on this screen is the one FMP
   * itself renders as a heading. This is exactly `subLabel`'s treatment,
   * promoted to the top level for a table whose runs never have a band above
   * them.
   *
   * It is also the lighter mark for a lighter break, which is the distinction
   * the plan matrix already draws between its type band and its cut heading.
   * Everything else keeps the band — one style per weight, not per caller.
   */
  heading?: boolean;
  /**
   * Something to draw DIRECTLY UNDER each band, across the table's full width,
   * before the run's first row — given that first row, which is how the caller
   * knows which run it is.
   *
   * For a fact about the GROUP that is not one of its rows: the special orders
   * list, banded by day, puts what the calendar says about that day here (a
   * closure, a note). Return null for nothing, and no row is drawn.
   */
  under?: (firstRow: T) => ReactNode;
  /**
   * EMPTY groups to draw between two runs — a band with no rows under it.
   *
   * A band normally exists because a row does. This is for a list banded by
   * something that has values NO row carries and that still wants saying: the
   * special orders list, banded by day, shows a closed day that has no orders
   * on it. Called at every boundary with the rows either side — `prev` null
   * before the first run, `next` null after the last — and returns the bands
   * to put there, in order. Only ever the filled band, never the `heading`.
   */
  gaps?: (prev: T | null, next: T | null) => { key: string; label: string; under?: ReactNode }[];
  /**
   * WHITE SPACE ABOVE A BAND, at a boundary the caller names — given the last
   * row of one run and the first of the next. For a break heavier than the
   * bands around it: the special orders list sets its pinned "Waiting for
   * Reply" orders apart from the days below them (Mark, 2026-11-04).
   */
  spaceBefore?: (prev: T, next: T) => boolean;
  /**
   * A FILL FOR ONE BAND in place of the black, given the run's first row —
   * for a run that is an alarm rather than a place in the order: the special
   * orders list's "Waiting for Reply" band is black with yellow text (Mark, 2026-11-04, after
   * trying red, yellow, dark grey, light grey, white and dark grey with yellow). The fill AND its ink, since white text does not read on a
   * light fill. Return undefined for the usual black with white text.
   */
  bandFill?: (firstRow: T) => string | undefined;
};

/**
 * The standard list table: sortable headers, drag-resizable columns persisted
 * per table, and column labels that stick under the masthead as you scroll.
 * Every list in the app uses this so the behaviour is identical everywhere and
 * lives in one place.
 *
 * Sort state is local rather than in the URL — these tables are usually one of
 * several on a detail screen, and they'd collide over the same query params.
 * The big list screens (Inventory, Vendors) keep URL-persisted sort because
 * there the sort IS the view; they share the same primitives underneath.
 */
export function DataTable<T>({
  rows,
  columns,
  totals,
  openRowKey = null,
  rowKey,
  storageKey,
  defaultSort,
  rowClassName,
  rowStyle,
  onRowClick,
  scroll = false,
  fill = false,
  fillViewport = false,
  maxHeightClass,
  empty,
  expand,
  group,
  compactBelow,
  sort: controlledSort,
  onSortChange,
  columnChooser = false,
  chooserExtras,
  leading,
  dense = false,
  resetFooter = true,
  pinnedBar,
}: {
  rows: T[];
  columns: DataColumn<T>[];
  rowKey: (row: T) => string;
  /** localStorage key for this table's column widths. */
  storageKey: string;
  defaultSort?: { key: string; dir?: SortDir };
  rowClassName?: (row: T) => string;
  /**
   * Inline style for the whole row — for something COMPUTED that no class can
   * express.
   *
   * The special-orders list is what forced it: its progress wash is a fraction
   * of the row's width, and there is no set of utilities covering a hundred
   * widths. It goes on the `<tr>` rather than a cell so a background spans the
   * row; the hover wash is a background COLOUR on the same element, so an image
   * passed here paints over it and both survive.
   *
   * Return `undefined` for a row that wants nothing — a cancelled order gets no
   * bar at all rather than an empty track.
   *
   * `layout.boundaries` is where the column rules fall, as fractions of the
   * table's width — cumulative, one per visible column, ending at 1. Only this
   * component knows them (they come from the weights, the reader's dragged
   * widths and whatever is currently hidden), and a bar that stops mid-column
   * reads as a mistake, so a caller that wants to SNAP to a rule needs them
   * handed over rather than guessed.
   */
  rowStyle?: (row: T, layout: RowLayout) => CSSProperties | undefined;
  /**
   * Clicking anywhere on a row.
   *
   * For a list paired with a DETAIL PANE, where picking a row is the whole
   * gesture — the batch log. It does not replace the row's own link or
   * controls: those still fire, and selecting the row you just started editing
   * is the right outcome rather than a conflict.
   *
   * A row is not focusable, so anything reachable this way must ALSO be
   * reachable from a control inside the row. The batch log makes its element
   * cell a button for exactly that reason.
   */
  onRowClick?: (row: T) => void;
  scroll?: boolean;
  /**
   * With `scroll`: fill the parent instead of capping at a height.
   *
   * For a table that is one column of a row sized to the window — invoice
   * detail's lines beside its document — where the answer to "how tall" is
   * "whatever is left", and the parent already knows. The root becomes a flex
   * column and the pane takes the slack, so the column labels stay put and the
   * rows scroll under them.
   *
   * `min-h-0` on both is the load-bearing part: without it a flex child takes
   * its CONTENT height and overflows its parent rather than scrolling — the
   * same trap the receiving screen's lines pane documents.
   */
  fill?: boolean;
  /**
   * With `scroll`: the pane ends where the WINDOW does, whatever its rows come
   * to (Mark, 2026-09-07, of the vendor's items: "make the vendoritem table …
   * extend to the bottom of the screen").
   *
   * The difference from the cap is only visible on a SHORT list. A cap leaves
   * the box content-sized, so filtering 95 items down to 3 collapses the table
   * to 128px and strands it at the top of a screen of white; a definite height
   * keeps the pane where it is and scrolls three rows inside it. On a list that
   * already overflows the two are identical, which is why this changes nothing
   * for the case you normally see.
   *
   * NOT the default for `scroll`, and the reason is in the wrapper's own note:
   * dropping `min-h-64` was deliberate, so that "a short table is as tall as its
   * rows and a long one stops at the window". That rule is right for a pane with
   * a page under it and wrong for one that IS the screen — hence a caller's
   * choice rather than a new default. `fill` (the parent decides) still wins
   * over both.
   */
  fillViewport?: boolean;
  maxHeightClass?: string;
  /**
   * What to say instead of the table when there are no rows — "No vendors match
   * these filters." Optional: without it the table says "Nothing to show.", so
   * a list can't accidentally have no empty state at all.
   *
   * It replaces the TABLE, never the strip. `leading` (this list's search box
   * and filters) and the columns eye render either way — see the empty branch
   * for why that isn't merely tidier.
   */
  empty?: ReactNode;
  /**
   * Makes rows expandable: a chevron joins the first cell, and `render` fills a
   * full-width panel below the row. `summary` shows what's inside without
   * opening it — a disclosure that looks identical on every row tells you
   * nothing about which ones are worth a click.
   */
  expand?: {
    render: (row: T) => ReactNode;
    summary?: (row: T) => ReactNode;
    canExpand?: (row: T) => boolean;
    /**
     * WHICH COLUMN THE CHEVRON RIDES IN. The default is the first, and the
     * reason is stated where it renders: a disclosure reads as part of the
     * row's IDENTITY rather than as another column. That holds while the first
     * column is the row's name — which it is on three of the six tables that
     * expand — and breaks where the first column is a CONTROL, as it is on the
     * two whose Active toggle leads: there the chevron lands beside a switch,
     * two controls jammed together read as a pair of controls, and the Active
     * header no longer sits over the thing it labels (Mark, 2026-09-11: "the
     * fact the expansion button and switch are right next to each other looks
     * strange").
     *
     * So name the identity column instead. It is not an escape from the rule,
     * it is the rule reaching a table whose identity is not in column one.
     * A key that is hidden or unknown falls back to the first visible column.
     */
    columnKey?: string;
  };
  /**
   * Band rows before each run of like-labelled rows. See DataGroup.
   *
   * AN ARRAY DECLARES ONE GROUPING PER SORT COLUMN, which is how a list bands
   * by whatever you are sorting by rather than by one fixed field: the
   * production items list groups by Type when sorted by Type, by Cut when
   * sorted by Cut, and by NOTHING when sorted by name (Mark, 2026-08-13 — "when
   * sorting by item name there's no need to group the list by type"). Each
   * entry needs its own `sortKey`; the first one matching the live sort wins,
   * and no match means no bands.
   *
   * A single object is the ordinary case and behaves as before.
   */
  group?: DataGroup<T> | DataGroup<T>[];
  /**
   * A GRAND TOTAL on a closing row beneath the whole table, under the columns
   * it sums.
   *
   * Same contract as `DataGroup.summary` and for the same reason (Mark,
   * 2026-08-05): "the values should align with their columns". A total is a
   * number you check against the column above it, so it returns a map KEYED BY
   * COLUMN KEY rather than a ReactNode — which keeps each figure under its own
   * heading when the reader hides or reorders a column, and is the one thing a
   * sentence in a band above the table can never do.
   *
   * It is handed the rows the table is SHOWING, filters and all, because that
   * is what the reader is looking at.
   *
   * Deliberately NOT sticky, matching `summary`: a closing row sits under the
   * run it sums, which is how every printed register in this trade sets a
   * total. Pinning it is a separate decision and would have to negotiate with
   * `ui/StickyFooter` and the ActionBar on the fifteen screens this serves.
   */
  totals?: (rows: T[]) => Record<string, ReactNode>;
  /**
   * Open this row from OUTSIDE, for a deep link into one row's expansion.
   *
   * A nudge rather than control: the table keeps owning which rows are open,
   * and this only ever ADDS. Lifting the whole set would make every caller
   * responsible for a piece of state fourteen of them do not care about.
   *
   * Applied by adjusting state DURING RENDER when the value changes — React's
   * own documented pattern for exactly this, and what `PlanMatrix` already does
   * when its location prop moves. An effect would trip the `set-state-in-effect`
   * lint and paint one frame with the row still shut.
   *
   * Pass a fresh value to re-open the same row (see `lib/shiftFocus`, which
   * carries a nonce for that reason).
   */
  openRowKey?: string | null;
  /**
   * Below this viewport width, drop every column marked `hideWhenCompact`.
   *
   * This is what makes the sticky column labels work on a tablet, and the
   * reason is worth stating: a sticky cell inside an `overflow-x: auto` box
   * pins to that box, which never scrolls vertically, so a table that has to
   * scroll sideways cannot have a sticky header (see useOverflowOnlyWhenNeeded).
   * Shedding columns until the table FITS is the only fix that also stops you
   * swiping sideways to read a row — and it's what the order guide has always
   * done, dropping its Line column below 880.
   *
   * Set it to the narrowest width at which the FULL set still fits, so nothing
   * is hidden while there's room for it. Omit for a table narrow enough
   * everywhere, or one on a detail screen.
   *
   * A DEFAULT, not a law (Mark's iPad report, 2026-08-01): the Columns menu
   * shows what this tier dropped and an explicit check brings the column back.
   * Before that, a width-dropped column looked exactly like a setting synced
   * in from another device — missing, "visible" in the menu, untogglable.
   */
  compactBelow?: number;
  /**
   * Controlled sort, for screens that persist it in the URL. Pass both or
   * neither: with `onSortChange` the caller owns the sort (and the ordering of
   * `rows`), otherwise the table sorts itself. Two sources of truth here was a
   * real bug — the header arrow and the URL disagreeing about the order.
   */
  sort?: { key: string; dir: SortDir } | null;
  onSortChange?: (next: { key: string; dir: SortDir }) => void;
  /**
   * Show the columns chooser above the table's right edge — for a LIST, the
   * screen whose table is the point. Off by default so the tables embedded in
   * detail screens (a vendor's items, an item's locations) don't each sprout a
   * control for four columns.
   */
  columnChooser?: boolean;
  /**
   * A second button to the LEFT of the columns button, for things this table
   * shows that are not columns. See `ExtrasMenu`. Needs `columnChooser`.
   */
  chooserExtras?: ChooserExtras;
  /**
   * Content for the strip that runs above the table, to the LEFT of the columns
   * eye — this table's own filters, or its heading.
   *
   * It exists because that strip was otherwise an EMPTY 32px band wherever the
   * chooser was on (Mark, 2026-08-01: the filters should "feel more a part of
   * the datatable... since that's what they work on", and a table's heading
   * "could come closer to the table"). Measured on vendor detail before this:
   * 44px between a heading and its table and 48px between the filters and
   * theirs, of which 32px was the eye's band in both cases — so no amount of
   * margin tuning could close them. Sharing the row removes the band entirely
   * and says something true besides: what's on that strip belongs to this
   * table.
   */
  leading?: ReactNode;
  /**
   * Tighter rows — 36px against the standard 56.
   *
   * For a table that shares its screen with a PINNED DETAIL PANE, where every
   * pixel a row spends is one the list doesn't have: the batch log's frame is
   * one viewport tall and the pane under it takes a fixed slice, so 56px rows
   * left about six of thirty batches on screen (Mark, 2026-08-09: "tighten up
   * the line height on the list items"). FileMaker's own batch log runs ~29px
   * and fits the whole round.
   *
   * NOT a general density setting to sprinkle about. 56px is the standard
   * because it is a comfortable touch target, and giving that up is only worth
   * it where the list is half a screen and you are picking from it rather than
   * reading it.
   */
  dense?: boolean;
  /**
   * The "Reset column widths / order" line under a table somebody has dragged.
   * Off on the tablet shell (Mark, 2026-09-09: "don't think we need the reset
   * column widths for the ipad") — a shared device carries whatever the last
   * person dragged, and a line offering to undo it is desk furniture there.
   */
  resetFooter?: boolean;
  /**
   * A band pinned DIRECTLY UNDER THE COLUMN LABELS, sticking with them as the
   * rows scroll — for what you can do with the ticked rows (Mark, 2026-12-07,
   * on the schedule record: "what you can do with checked rows should be
   * immediately apparent"). A bar under the table, or a row in the Actions
   * menu, both sit wherever the page put them; this sits where you are looking
   * when you tick a box.
   *
   * Pass it only while it has something to say (`null` otherwise), so the
   * labels sit on the rows the rest of the time. It is a second head row, one
   * `th` spanning every column, offset by the label row's MEASURED height
   * (`--rf-thead-h`, set on this table alone) for the masthead's reason: the
   * labels wrap, so any constant is wrong at some width.
   *
   * WHAT WAS TRIED THE SAME DAY: no rule under the bar (a stray strip on the
   * rows); the rule moved down to the bar alone (Mark didn't like it); and the
   * label row itself turning into the bar, Mail-style ("i miss the header").
   * What stayed is a BOX — see STICKY_PINNED_BAR.
   */
  pinnedBar?: ReactNode;
}) {
  const defaultWidths = useMemo<ColumnWidths>(
    () => Object.fromEntries(columns.map((c) => [c.key, c.width])),
    [columns]
  );

  const { widths, startResize, resetColumn, reset, customized } =
    useResizableColumns(storageKey, defaultWidths);

  // A table in `scroll` mode is the one list the page's own scroll memory can't
  // see: the rows move inside this pane and the window never moves at all. Its
  // key is the path plus the widths key, which is already this table's identity
  // — so a paned table remembers its place with no caller changes, and every
  // future one does too. Unpaned tables pass an empty key, which is a no-op.
  const paneRef = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  useScrollMemory(scroll ? `pane:${pathname}:${storageKey}` : "", paneRef);
  // Only the unpaned case: a pane is a scroll container on purpose, and its
  // header sticks to the pane rather than to the masthead.
  //
  // `rows.length > 0` is load-bearing, not a micro-optimisation. An empty table
  // returns before the pane is rendered at all (see the early return below), so
  // the layout effect measures a NULL ref and gives up — and its deps are only
  // [ref, enabled], so when rows arrive later it never runs again. The wrapper
  // then keeps its pre-JS `overflow-x-auto`, which the last column's resize grip
  // overhangs by 6px, which makes it a scroll container, which pushes the sticky
  // labels 64px DOWN — under the rows they label.
  //
  // Found on the pay-period list (since folded into Timesheets), whose default
  // filter was legitimately empty until someone opened a fortnight: land on it,
  // click All, and the header paints over the first row. No list defaults to an
  // empty filter today, which is the only reason this had never shown before and
  // is why the guard has to stay rather than being "no longer needed". Flipping
  // `enabled` false → true when the first row appears re-runs the measurement.
  useOverflowOnlyWhenNeeded(paneRef, !scroll && rows.length > 0);
  // A pane ends where the window does, unless the caller named a height. Same
  // hazard, same guard: a paned table that starts empty would otherwise keep
  // whatever height it first computed against a pane that wasn't there.
  //
  // `!fill` IS LOAD-BEARING and was missing (Mark, 2026-08-09: "the list doesn't
  // seem attached to split view… if you drag the split view past it the list
  // stops resizing"). In fill mode the PARENT owns the height — that is the
  // whole meaning of the prop — so measuring the window here writes a second,
  // competing answer onto the same node. On the batch log the two disagreed the
  // moment the divider moved: the flex-basis said "58% of the frame" and this
  // hook said "as far as the window minus what follows you", and the smaller
  // won. Dragging down past that point did nothing at all, which reads exactly
  // as the list not being part of the split.
  // Mutually exclusive: both write to the same node's style, so a pane can be
  // capped or sized, never both.
  const sizesToWindow = scroll && !fill && !maxHeightClass && rows.length > 0;
  useFillViewportHeight(paneRef, sizesToWindow && !fillViewport);
  // The same 256px floor the cap has, not the hook's own 320: past it the page
  // scrolls instead, and this pane has always stopped there.
  useExactViewportHeight(paneRef, sizesToWindow && fillViewport, 256);

  // COMPACT: below `compactBelow` the marked columns come out, so the table
  // narrows enough to fit — which is what lets its labels stick. A threshold of
  // 0 always matches, so a table without a compact set still calls the hook.
  const wide = useViewportAtLeast(compactBelow ?? 0);
  const compact = compactBelow !== undefined && !wide;
  // Two reasons a column can be absent — the reader unchecked it, or the
  // window is too narrow for it — and the reader's explicit choice beats the
  // width default in BOTH directions (lib/columnVisibility, keyed by this same
  // storageKey, so a table gets this by having a key rather than by opting in).
  const { hidden, shown } = useColumnVisibility(storageKey);
  // WHERE the columns sit is the reader's too (lib/columnOrder, same key):
  // drag a header sideways to move it. Order is applied before the visibility
  // filters so all three compose — the compact set still sheds, your unchecked
  // columns still come out, and what's left stands where you put it.
  const { stored: storedOrder, setOrder, resetOrder, customized: orderCustomized } =
    useColumnOrder(storageKey);
  const orderedColumns = useMemo(
    () => applyColumnOrder(columns, storedOrder),
    [columns, storedOrder]
  );
  const visibleColumns = orderedColumns.filter((col) =>
    isColumnVisible(col, compact, hidden, shown)
  );

  /** Which cell carries the chevron — see `expand.columnKey`. A named column
   *  that is hidden (or misspelt) falls back to the first visible one, so the
   *  disclosure can never go missing. */
  const expandColumnKey =
    expand?.columnKey && visibleColumns.some((c) => c.key === expand.columnKey)
      ? expand.columnKey
      : visibleColumns[0]?.key;
  /** How many columns sit before it — what the open panel is indented past. */
  const expandColumnIndex = Math.max(
    0,
    visibleColumns.findIndex((c) => c.key === expandColumnKey)
  );

  // The drag writes through the FULL movable order (hidden columns keep their
  // places); the drop target always names a VISIBLE column, so the anchor is
  // present in both.
  const headRowRef = useRef<HTMLTableRowElement>(null);
  const { dragging, startColumnDrag, indicatorRef, chipRef } = useColumnDrag({
    headRowRef,
    onDrop: (dragKey: string, target: ColumnDropTarget) => {
      const movableKeys = orderedColumns.filter(isMovableColumn).map((c) => c.key);
      setOrder(movedColumnOrder(movableKeys, dragKey, target));
    },
  });
  const dragSlots = visibleColumns.map((c) => ({
    key: c.key,
    movable: isMovableColumn(c),
  }));
  const movableVisible = dragSlots.filter((s) => s.movable).length;

  // The label row's height, for `pinnedBar` to stack beneath. On the TABLE and
  // not `<html>` (`usePublishedHeight`'s choice), because it is this table's
  // own fact and a page may carry two. Written to the style directly, so a
  // reflow re-renders nothing.
  const hasPinnedBar = pinnedBar !== undefined && pinnedBar !== null && pinnedBar !== false;
  const hasRows = rows.length > 0;
  useLayoutEffect(() => {
    const row = headRowRef.current;
    const table = row?.closest("table");
    if (!hasPinnedBar || !row || !table) return;
    const publish = () =>
      table.style.setProperty("--rf-thead-h", `${row.getBoundingClientRect().height}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(row);
    return () => observer.disconnect();
  }, [hasPinnedBar, hasRows]);

  const [internalSort, setInternalSort] = useState<{ key: string; dir: SortDir } | null>(
    defaultSort ? { key: defaultSort.key, dir: defaultSort.dir ?? "asc" } : null
  );
  const controlled = onSortChange !== undefined;
  const sort = controlled ? controlledSort ?? null : internalSort;
  const [open, setOpen] = useState<Set<string>>(new Set());

  // See `openRowKey`. Adjusting state during render, not in an effect.
  const [lastOpenRequest, setLastOpenRequest] = useState<string | null>(openRowKey);
  if (openRowKey !== lastOpenRequest) {
    setLastOpenRequest(openRowKey);
    if (openRowKey) {
      const key = openRowKey;
      setOpen((prev) => (prev.has(key) ? prev : new Set(prev).add(key)));
    }
  }

  function toggleOpen(key: string) {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  // When the caller owns the sort it has already ordered `rows`; re-sorting
  // here would fight it (and lose its tiebreaks). `sortRows` is the same
  // function those callers use, so the two orders cannot drift.
  const sorted = useMemo(
    () => (controlled ? rows : sortRows(rows, columns, sort)),
    [rows, columns, sort, controlled]
  );

  // How many rows sit under each band. Recomputed whenever the order changes,
  // which is cheap even on Inventory's 790 rows and keeps the count honest when
  // a filter narrows the list.
  // A `sortKey` group bands only while that column is the sort. Resolved here
  // rather than at the call site because for an internally-sorted table the
  // caller has no way to know what the sort currently is — which is also why an
  // ARRAY has to be resolved here: picking "the grouping for the column you are
  // sorting by" is a question only this component can answer.
  //
  // An entry with NO `sortKey` bands unconditionally, so in an array it would
  // swallow every column after it. That is the caller's mistake to make and it
  // reads the same as the single-object case, so it is left alone rather than
  // guarded.
  const banding = activeGrouping(group, sort?.key);

  // The rows under each band, kept rather than just counted — a `summary` needs
  // the run itself to total it, and the count is `.length` of the same thing.
  const groupRows = useMemo(() => {
    const runs = new Map<string, T[]>();
    if (banding) {
      for (const row of sorted) {
        const label = banding.label(row);
        const run = runs.get(label);
        if (run) run.push(row);
        else runs.set(label, [row]);
      }
    }
    return runs;
  }, [sorted, banding]);

  // space-y-2, not 1 (Mark, 2026-08-01): once the strip above carried real
  // content — a heading, a filter bar — sitting 4px off the column labels it
  // read as crowding them rather than belonging to them. This is the gap
  // between the strip and the table, and between the table and the
  // reset-widths footer.
  const rootClass = fill ? "flex h-full min-h-0 flex-col gap-y-2" : "space-y-2";

  /* Directly above the LAST column header, at the table's right edge
     (Mark, 2026-07-31). It belongs to the table, not to each list's filter
     row: it acts on these columns, and every list putting it somewhere
     slightly different is how you end up hunting for it.

     It is the only thing on this strip. A `tools` slot lived here for one
     commit, holding the PO list's select-all opposite the chooser; that
     checkbox belongs in the selection column's `header` cell, where every
     list's has always gone, so the slot went with it rather than staying
     as a second way to do the same thing. */
  const strip = (columnChooser || leading) && (
    // `leading` on the left, the eye on the right, one row — and the eye
    // gets a cell of its OWN (Mark, 2026-08-01: "so when the screen gets
    // smaller the other elements wrap but the eye stays in place"). NOT
    // flex-wrap on this row: the leading content is what wraps, inside its
    // own `min-w-0 flex-1` box, so the eye never breaks onto a line of its
    // own and never leaves the table's right edge. Measured before the
    // fix at 1440: the filters overflowed and pushed the eye to a second
    // line, left-aligned, which looked like a stray button.
    // items-end: the eye belongs to the column headers directly beneath it
    // (Mark, 2026-08-01), so it sits at the BOTTOM of the strip — beside
    // the last row of a wrapping filter block, not floating at the top of
    // it.
    <div className="flex items-end justify-between gap-x-4">
      <div className="min-w-0 flex-1">{leading}</div>
      {/* The ordered list, not the declared one — the checklist reads in
          the same order as the table it acts on. It gets `compact` so its
          checkboxes can tell the truth about the width tier. */}
      {columnChooser && (
        // `-mb-1` because `items-end` aligns BOXES and the eye is a 32px
        // button centring a 24px glyph, so its artwork stops 4px short of
        // its own bottom edge. Against a ~20px heading that read as the eye
        // floating above the line rather than sitting on it (Mark,
        // 2026-08-02). Nudging the button rather than shifting the glyph
        // inside it keeps the hover wash centred on the artwork, which is
        // the thing the button's size exists to do.
        <div className="-mb-1 flex shrink-0 items-center">
          {/* The extras LEAD and the columns button keeps the far right, over
              the last column header (Mark, 2026-10-13: "swap the order"). */}
          {chooserExtras && <ExtrasMenu extras={chooserExtras} />}
          <ColumnsMenu
            storageKey={storageKey}
            columns={orderedColumns}
            compact={compact}
            // The menu's own Reset column widths — the only way back from a bad
            // drag on a tablet, where the footer line is often off and a
            // double-click is no gesture (Mark, 2026-09-10).
            onResetWidths={customized ? reset : undefined}
          />
        </div>
      )}
    </div>
  );

  // AN EMPTY TABLE STILL RENDERS ITS STRIP, and that is the whole of this
  // branch (Mark, 2026-08-09, searching the element list: "when I add the final
  // 'y' the whole page goes blank and I have to reload to recover").
  //
  // It used to return `empty ?? null`, which threw away `leading` — and
  // `leading` is where the search box and the filter tabs live. So narrowing a
  // list to nothing removed the very controls you would use to widen it again,
  // leaving a page with a heading and nothing under it and no way back except a
  // reload. The search TERM was never lost; the field to edit it was. On a
  // screen whose body is only this table (the element catalog, the recipe list)
  // that reads as the page having crashed.
  //
  // The table itself still doesn't render, which the two layout hooks above
  // depend on — see the `rows.length > 0` note there. And an `empty` message is
  // now a caption UNDER the filters rather than a replacement for them, which
  // is what every caller passing one already meant.
  if (rows.length === 0) {
    return (
      <div className={rootClass}>
        {strip}
        {empty ?? (
          // A default, so a list gets an honest empty state by existing rather
          // than by remembering to ask for one. Every table here is either a
          // filtered list or a record's own child rows, and "nothing to show"
          // is true of both; a caller with something better to say passes it.
          <p className="text-sm text-muted">Nothing to show.</p>
        )}
      </div>
    );
  }

  function toggleSort(key: string) {
    const next = { key, dir: nextSortDir(sort?.key === key, sort?.dir ?? "asc") };
    if (onSortChange) onSortChange(next);
    else setInternalSort(next);
  }

  // No outer box: the header's 2px black rule and the row hairlines are the
  // only structure a table gets.
  //
  // `overflow-x-hidden` on a pane, not `overflow-auto` (Mark, 2026-08-01: "a
  // bottom scroll bar when there shouldn't be"). The columns are fluid — the
  // table is a percentage of the pane and can never exceed it — so a pane has
  // nothing to scroll sideways TO. What it was scrolling to was 6px of nothing:
  // the LAST column's resize grip is `w-3` shifted `translate-x-1/2` so it
  // straddles the column boundary, which on the final column means it hangs 6px
  // past the table's right edge. Measured here: table 1314px in a 1314px pane,
  // scrollWidth 1320. Hiding the axis costs nothing (the grip's outer half is
  // dead space either way) and the pane stays a scroll container for y, so the
  // sticky header still sticks to it.
  //
  // No `min-h-64` either. It existed to stop a pane collapsing, but it's a
  // MINIMUM HEIGHT, so a vendor with one item got a 256px box around a 110px
  // table — 146px of empty pane. The floor belongs on the max-height (the hook
  // refuses to go below 256), not on the height itself: then a short table is
  // as tall as its rows and a long one stops at the window.
  const wrapper = scroll
    ? `${fill ? "min-h-0 flex-1" : maxHeightClass ?? ""} overflow-y-auto overflow-x-hidden`
    : "overflow-x-auto";

  // FLUID COLUMNS. The table is exactly as wide as its container and the
  // columns divide that width in the PROPORTIONS their pixel widths describe.
  // A wide screen gets wider columns instead of dead space; a narrow one
  // squeezes instead of growing a horizontal scrollbar. And because the table
  // can never be wider than the box it sits in, the sticky column labels always
  // work — pixel widths plus hand-picked breakpoints were what made this feel
  // "old school html" (Mark, 2026-07-31), and they had left the PO list a 6px
  // margin that a visible scrollbar was enough to eat.
  //
  // PURE PERCENTAGES, never a calc mixing % and px. A <col> width like
  // `calc((100% - 95px) * 0.22)` is DISCARDED — measured 2026-07-31: the eight
  // vendor columns all collapsed to an equal 163px share, while the same shares
  // written as `calc(100% * 0.22)` resolved correctly. So a column can't be held
  // at a fixed pixel width while its neighbours flex; everything scales, which
  // is also why a control column just needs a share generous enough to stay
  // usable at the narrowest width it will meet.
  const naturalTotal = visibleColumns.reduce(
    (sum, col) => sum + (widths[col.key] ?? col.width),
    0
  );

  /**
   * Where the column rules fall, as cumulative fractions of the table. Computed
   * from the same weights `colWidth` uses, so the two can never disagree about
   * where a boundary is. Handed to `rowStyle`; nothing else reads it.
   */
  const boundaries: number[] = [];
  if (naturalTotal > 0) {
    let run = 0;
    for (const col of visibleColumns) {
      run += widths[col.key] ?? col.width;
      boundaries.push(run / naturalTotal);
    }
  }

  // The rule in `resizeWeights` needs the visible columns left to right, and
  // each one's floor.
  const visibleKeys = visibleColumns.map((c) => c.key);
  const minByKey = new Map(visibleColumns.map((c) => [c.key, c.minWidth ?? MIN_COLUMN_WIDTH]));
  const minFor = (key: string) => minByKey.get(key) ?? MIN_COLUMN_WIDTH;

  const colWidth = (col: DataColumn<T>) => {
    const w = widths[col.key] ?? col.width;
    if (naturalTotal <= 0) return `${w}px`;
    return `${((w / naturalTotal) * 100).toFixed(4)}%`;
  };

  return (
    <div className={rootClass}>
      {strip}
      <div ref={paneRef} className={wrapper}>
        {/* 13px on a tablet, 15 at a desk (Mark, 2026-07-31) — the row has
            less width to give at the small end, and smaller type buys back
            more of it than any column tuning does. */}
        <table className="w-full table-fixed border-collapse text-[13px] xl:text-[15px]">
          <colgroup>
            {visibleColumns.map((col) => (
              <col key={col.key} style={{ width: colWidth(col) }} />
            ))}
          </colgroup>
          <thead>
            {/* The column labels stick: under the masthead for a table in the
                page's own flow, at the top of the pane for one that scrolls
                inside itself. See lib/tableHead for both, and for why the
                wrapper's overflow has to get out of the way. */}
            <tr
              ref={headRowRef}
              className={`text-left ${scroll ? STICKY_HEAD_ROW_IN_PANE : STICKY_HEAD_ROW}`}
            >
              {visibleColumns.map((col) => (
                <ColumnHeader
                  key={col.key}
                  label={col.label}
                  align={col.align}
                  sorted={sort?.key === col.key ? sort.dir : false}
                  onSort={col.sortValue ? () => toggleSort(col.key) : undefined}
                  onResizeStart={(e) => startResize(e, col.key, visibleKeys, minFor)}
                  onResizeReset={() => resetColumn(col.key, visibleKeys, col.width, minFor)}
                  onDragStart={
                    movableVisible > 1 && isMovableColumn(col)
                      ? (e) =>
                          startColumnDrag(e, { key: col.key, label: col.label }, dragSlots)
                      : undefined
                  }
                  dragSource={dragging?.key === col.key}
                >
                  {col.header}
                </ColumnHeader>
              ))}
            </tr>
            {hasPinnedBar ? (
              <tr className={scroll ? STICKY_PINNED_BAR_IN_PANE : STICKY_PINNED_BAR}>
                <th colSpan={visibleColumns.length} className="px-3 pb-3 pt-2 text-left font-normal">
                  {pinnedBar}
                </th>
              </tr>
            ) : null}
          </thead>
          <tbody>
            {sorted.map((row, index) => {
              const key = rowKey(row);
              const expandable = expand !== undefined && (expand.canExpand?.(row) ?? true);
              const isOpen = expandable && open.has(key);

              // A band opens each new run. Comparing with the PREVIOUS row's
              // label rather than tracking a running value keeps this a pure
              // function of the sorted array.
              const label = banding ? banding.label(row) : null;
              const startsGroup =
                label !== null &&
                (index === 0 || banding!.label(sorted[index - 1]) !== label);
              // The last row of a run — where the subtotal goes. The final row
              // of the table always ends its run, which is what puts a subtotal
              // under the last group as well as the ones with a band after them.
              const endsGroup =
                label !== null &&
                (index === sorted.length - 1 || banding!.label(sorted[index + 1]) !== label);

              // The sub-heading opens on the first row of each run of like
              // sub-labels, and also whenever the BAND above it changes — so a
              // new day repeats the type heading rather than swallowing it,
              // which is what the printed log does.
              const subLabel = banding?.subLabel ? banding.subLabel(row) : null;
              const startsSubGroup =
                subLabel !== null &&
                (startsGroup ||
                  index === 0 ||
                  banding!.subLabel!(sorted[index - 1]) !== subLabel);

              // Empty groups that belong BEFORE this run, and — on the last row
              // — after it. See `DataGroup.gaps`.
              const emptyBand = (g: { key: string; label: string; under?: ReactNode }) => (
                <Fragment key={`gap:${g.key}`}>
                  <tr className="bg-ink text-white">
                    <td
                      colSpan={visibleColumns.length}
                      className="px-3 py-2 text-xs font-semibold tracking-[0.12em] uppercase"
                    >
                      {g.label}
                      <span className="ml-2 font-normal tracking-normal text-white/55 normal-case">0</span>
                    </td>
                  </tr>
                  {g.under ? (
                    <tr>
                      <td colSpan={visibleColumns.length} className="p-0">
                        {g.under}
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
              const gapsBefore =
                startsGroup && banding!.gaps && !banding!.heading
                  ? banding!.gaps(index === 0 ? null : sorted[index - 1], row)
                  : [];
              const gapsAfter =
                index === sorted.length - 1 && banding?.gaps && !banding.heading
                  ? banding.gaps(row, null)
                  : [];

              return (
                <Fragment key={key}>
                  {startsGroup && index > 0 && banding!.spaceBefore?.(sorted[index - 1], row) ? (
                    <tr aria-hidden="true">
                      <td colSpan={visibleColumns.length} className="h-8 border-0 p-0" />
                    </tr>
                  ) : null}
                  {gapsBefore.map(emptyBand)}
                  {/* BLACK, white text (Mark, 2026-08-02, with a screenshot of
                      the FileMaker employee list beside it). It was a grey
                      wash, which at 56px row height read as one more row rather
                      than as a break between runs. Black is what the app
                      already uses for a band that DELIMITS — the masthead, the
                      ActionBar — and it's the mark FMP used for exactly this.
                      One style for every list that groups, not a per-caller
                      option: the same argument the TabPicker settled. */}
                  {startsGroup &&
                    (banding!.heading ? (
                      // The lighter mark — see DataGroup.heading. Same treatment
                      // as a sub-heading, because that is what it is.
                      <tr>
                        <td
                          colSpan={visibleColumns.length}
                          // A HAIRLINE, not the black rule a sub-heading uses
                          // (Mark, 2026-08-09: "make the dividing line in the
                          // list light grey instead of black. They're really
                          // not necessary"). The caps text is already doing the
                          // work; the rule is only there to stop the heading
                          // floating between two runs, and at black it was a
                          // third weight of line in a table that has two.
                          className={`border-b border-hairline px-3 pb-1 text-xs font-semibold uppercase tracking-[0.08em] text-ink ${
                            index === 0 ? "pt-1" : "pt-4"
                          }`}
                        >
                          {label}
                          <span className="ml-2 font-normal tracking-normal text-subtle normal-case">
                            {groupRows.get(label)?.length ?? 0}
                          </span>
                        </td>
                      </tr>
                    ) : (
                      <tr className={banding!.bandFill?.(row) ?? "bg-ink text-white"}>
                        <td
                          colSpan={visibleColumns.length}
                          className="px-3 py-2 text-xs font-semibold tracking-[0.12em] uppercase"
                        >
                          {label}
                          <span className="ml-2 font-normal tracking-normal normal-case opacity-55">
                            {groupRows.get(label)?.length ?? 0}
                          </span>
                        </td>
                      </tr>
                    ))}
                  {startsGroup && banding!.under
                    ? (() => {
                        const under = banding!.under!(row);
                        return under ? (
                          <tr>
                            <td colSpan={visibleColumns.length} className="p-0">
                              {under}
                            </td>
                          </tr>
                        ) : null;
                      })()
                    : null}
                  {startsSubGroup && (
                    <tr>
                      <td
                        colSpan={visibleColumns.length}
                        className="border-b border-ink px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-[0.08em] text-ink"
                      >
                        {subLabel}
                      </td>
                    </tr>
                  )}
                  {/* No rule between rows (Mark, 2026-07-25) — the hover wash
                      carries the eye across the width instead. */}
                  <tr
                    data-row-key={key}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    style={rowStyle?.(row, { boundaries })}
                    className={`hover:bg-neutral-50 ${onRowClick ? "cursor-pointer" : ""} ${
                      rowClassName?.(row) ?? ""
                    }`}
                  >
                    {visibleColumns.map((col) => {
                      const cell = col.render(row);
                      // The chevron and summary ride in the row's IDENTITY cell
                      // so the disclosure reads as part of it rather than as
                      // another column — the first by default, or whichever
                      // `expand.columnKey` names. See that prop for why a table
                      // whose first column is a control has to say so.
                      const content =
                        col.key === expandColumnKey && expand ? (
                          <span className="flex min-w-0 items-center gap-3">
                            {expandable ? (
                              // A bordered box rather than a bare glyph: it
                              // reads as a control at a glance and gives a
                              // real click target. The Mac look (`mac-disclosure`,
                              // mac-look.css): raised, a 2px edge on hover.
                              // Open and closed differ only in the arrow.
                              <button
                                type="button"
                                onClick={() => toggleOpen(key)}
                                aria-expanded={isOpen}
                                aria-label={isOpen ? "Collapse row" : "Expand row"}
                                className="mac-disclosure flex h-[22px] w-[22px] shrink-0 items-center justify-center border border-ink bg-white text-[9px] leading-none text-ink"
                              >
                                {isOpen ? "▼" : "▶"}
                              </button>
                            ) : (
                              <span aria-hidden className="w-[22px] shrink-0" />
                            )}
                            <span className="min-w-0 shrink-0 truncate">{cell}</span>
                            {/* A summary that returns nothing renders nothing —
                                no placeholder eating the row's width. */}
                            {expand.summary?.(row) && (
                              <span className="min-w-0 truncate text-xs text-faint">
                                {expand.summary(row)}
                              </span>
                            )}
                          </span>
                        ) : (
                          cell
                        );

                      return (
                        <td
                          key={col.key}
                          // px-3 at every width, matching the header (which
                          // needed the 8px back — see ColumnHeader). The xl step
                          // to px-4 was buying air a dense table can't afford.
                          className={`px-3 ${dense ? "h-9 py-1" : "h-14 py-4"} ${
                            col.wrap ? "" : "truncate"
                          } ${col.align === "right" ? "text-right tabular-nums" : ""}`}
                        >
                          {content}
                        </td>
                      );
                    })}
                  </tr>

                  {/* THE PANEL BEGINS WHERE ITS OWN DISCLOSURE DOES (Mark,
                      2026-09-11: the expansion's fields "should align with the
                      location column not the active column"). Empty cells hold
                      the columns BEFORE the chevron's, so the panel starts on a
                      real column boundary rather than at a guessed indent — the
                      widths are the table's own, so it stays aligned through a
                      drag, a hidden column or the compact tier.

                      `px-3` is the cell padding, so the panel's content shares
                      a left edge with that column's. It was `px-4`, which on
                      the three tables whose chevron is in column one put the
                      panel 4px off the cell above it — this lines those up
                      too. */}
                  {isOpen && expand && (
                    <tr className="border-b border-hairline bg-neutral-50">
                      {expandColumnIndex > 0 && (
                        <td aria-hidden colSpan={expandColumnIndex} />
                      )}
                      <td
                        colSpan={visibleColumns.length - expandColumnIndex}
                        className="px-3 py-5"
                      >
                        {expand.render(row)}
                      </td>
                    </tr>
                  )}

                  {/* The run's subtotal, UNDER the run and aligned to the
                      columns it sums. One cell per visible column, filled from
                      the caller's map, so the figures land beneath their own
                      headings however the reader has hidden or reordered them.

                      The rule ABOVE it is the only rule between rows in this
                      table, and it earns that: a rule which delimits is exactly
                      what the design system keeps (the head's 2px, a group
                      band), where a rule between every row is what it drops. */}
                  {endsGroup && banding?.summary && (
                    <tr className="border-t-2 border-ink">
                      {(() => {
                        const cells = banding.summary(groupRows.get(label!) ?? []);
                        return visibleColumns.map((col) => (
                          <td
                            key={col.key}
                            className={`h-11 px-3 py-2 text-[13px] font-semibold ${
                              col.align === "right" ? "text-right" : ""
                            } ${col.key in cells ? "tabular-nums" : ""}`}
                          >
                            {cells[col.key] ?? null}
                          </td>
                        ));
                      })()}
                    </tr>
                  )}
                  {gapsAfter.map(emptyBand)}
                </Fragment>
              );
            })}
          </tbody>
          {totals && sorted.length > 0 && (
            <tfoot>
              <tr className={STICKY_TOTALS_ROW}>
                {(() => {
                  const cells = totals(sorted);
                  return visibleColumns.map((col) => (
                    <td
                      key={col.key}
                      className={`h-11 px-3 py-2 text-[13px] font-semibold ${
                        col.align === "right" ? "text-right" : ""
                      } ${col.key in cells ? "tabular-nums" : ""}`}
                    >
                      {cells[col.key] ?? null}
                    </td>
                  ));
                })()}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {resetFooter && (customized || orderCustomized) && (
        <div className="flex justify-end gap-4">
          {orderCustomized && (
            <button
              onClick={resetOrder}
              title="Restore the default column order"
              className="text-[12px] uppercase tracking-[0.12em] text-subtle hover:underline"
            >
              Reset column order
            </button>
          )}
          {customized && (
            <button
              onClick={reset}
              title="Restore the default column widths"
              className="text-[12px] uppercase tracking-[0.12em] text-subtle hover:underline"
            >
              Reset column widths
            </button>
          )}
        </div>
      )}

      {/* The drag overlay: the drop line down the table's on-screen height and
          a chip naming what's in hand. Portalled to the body — a fixed element
          inside the table would still be clipped by a transformed ancestor —
          and pointer-events-none so neither can swallow the pointerup. The
          per-move positions are written through the refs (lib/columnOrder), so
          nothing here re-renders while the pointer moves. */}
      {dragging &&
        createPortal(
          <>
            <div
              ref={indicatorRef}
              aria-hidden
              className="pointer-events-none fixed z-50 w-0.5 bg-ink"
              style={{
                top: dragging.tableTop,
                height: dragging.tableHeight,
                display: "none",
              }}
            />
            <div
              ref={chipRef}
              aria-hidden
              className="pointer-events-none fixed z-50 border-2 border-ink bg-white px-2 py-1 text-[11px] font-semibold whitespace-nowrap uppercase tracking-[0.12em] text-ink"
              style={{
                left: dragging.x,
                top: dragging.y,
                // Above the finger — which is covering the drop area — but
                // beside a mouse pointer, which isn't.
                transform: dragging.touch
                  ? "translate(-50%, calc(-100% - 16px))"
                  : "translate(14px, 18px)",
              }}
            >
              {dragging.label}
            </div>
          </>,
          document.body
        )}
    </div>
  );
}
