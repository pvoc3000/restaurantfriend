"use client";

import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { moveInOrder, renumber, useRowDrag, type DropTarget } from "@/lib/rowDrag";
import { createClient } from "@/lib/supabase/client";
import { PickList, type PickOption } from "@/components/ui/PickList";
import { ingredientChoice, ingredientUpdate, placeBelow } from "@/lib/recipes";
import { InlineValue } from "@/components/catalog/InlineValue";
import { READ_ONLY_VALUE } from "@/components/ui/fieldMetrics";
import { useExactViewportHeight } from "@/lib/tableHead";
import type { LaborCells } from "@/lib/productionCost";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { DataTable, type DataColumn } from "@/components/catalog/DataTable";
import { MenuButton } from "@/components/ui/MenuButton";
import { confirmDialog } from "@/lib/confirm";
import { removeScaleColumn } from "./recipeWrites";
import { AddIngredientDialog, insertLine, type LinePlacement } from "./AddIngredientDialog";
import { AddStepDialog } from "./AddStepDialog";
import { RowMenu } from "@/components/ui/RowMenu";
import {
  scaleColumns,
  scaleWidth,
  bakersPercent,
  lineGrams,
  percentBasis,
  type LineKind,
  type ScaleColumn,
} from "@/lib/production";
import { convert } from "@/lib/units";
import type { Cost } from "@/lib/productionCost";
import { RecipeScaleCell } from "./RecipeScaleCell";
import { ScaleAutoBox, HideOnPrint, PercentBase } from "./RecipeRowControls";
import { RecipeStepImage } from "./RecipeStepImage";

export type SheetLine = {
  id: string;
  label: string | null;
  qty: number | null;
  unit: string | null;
  note: string | null;
  sort: number | null;
  elementId: string | null;
  elementName: string | null;
  /** Migration 041 — the AUTO switch and the strip it guards. */
  scaleAuto: boolean;
  scaleAmounts: (number | null)[] | null;
  scaleUnits: (string | null)[] | null;
  hideOnPrint: boolean;
  /** Migration 221 — this line is the baker's-percentage 100%. */
  percentBase: boolean;
  /** Migration 222 — an ingredient, or a divider or spacer between them. */
  kind: LineKind;
};

/** A row of the Ingredients table: the line, and what the sheet worked out for it. */
type IngredientRow = {
  line: SheetLine;
  /** Its share of the 100% line — `bakersPercent`. */
  percent: number | null;
  /** It IS the 100% line — the Base radio's state. */
  isBasis: boolean;
};

export type SheetStep = {
  id: string;
  sort: number | null;
  body: string;
  imagePath: string | null;
  imageName: string | null;
  /** A short-lived signed URL, minted server-side beside the query. */
  imageUrl: string | null;
};

export type SheetVersion = {
  id: string;
  org_id: string;
  version_label: string;
  is_master: boolean;
  is_active: boolean;
  author: string | null;
  description: string | null;
  note: string | null;
  testing_notes: string | null;
  yield_amount: number | null;
  yield_unit: string | null;
  /* NO `mixer_size` / `prep_time`. Both are per BATCH SIZE and are rows on the
     Recipe tab; the version columns still hold FileMaker's single value and
     nothing reads them (Mark, 2026-08-08). */
  shelf_life: string | null;
  storage: string | null;
  tools: string | null;
  scale_labels: string[] | null;
  scale_multipliers: number[] | null;
  created_at: string | null;
  updated_at: string | null;
  /** FileMaker's own `_ModificationTimestamp`, parked in `source_payload` by
   *  `backfill-recipe-created.mjs`. For a migrated version it is the only true
   *  answer to "when did this recipe last change" — `updated_at` is when the
   *  migration ran. */
  fmp_modified_at: string | null;
  /** Migration 042 — which batch size this recipe is costed at. Null = base. */
  cost_column: number | null;
  lines: SheetLine[];
  steps: SheetStep[];
  batchCost: Cost;
  /**
   * This version's labour, resolved per column on the SERVER (where the costing
   * graph lives) and passed as DATA — `laborCells`, not the closure itself. A
   * function cannot cross the server/client boundary, and nothing in the type
   * system or the linter catches it.
   */
  labor: LaborCells | null;
};

/* Column weights, in the order FileMaker sets them out. `DataTable` divides
   the window's width in these PROPORTIONS rather than holding them as pixels —
   until 2026-11-03 this was a hand-built table at fixed widths that scrolled
   sideways, on the reasoning that a batch size squeezed to 60px is unreadable.
   The trade now: the grid always fits, a batch size you don't need comes off
   from the Columns menu, and a dragged width is remembered. The Note keeps the
   largest share it had as the one flexible column (Mark, 2026-08-11). */
/* The ⠿ grip — a glyph, and a column only so it has somewhere to sit. Its
   handle reaches into the cell's padding (`-mx-2`): DataTable pads every cell
   12px a side, and a share small enough to look like a grip column measured
   18px at an 800px window — less than its own padding, so the glyph drew at
   nothing wide. */
const W_DRAG = 36;
/* The Procedure table's columns — Ingredients has no Sort since 2026-11-03.
   The step is prose and takes the largest share; the picture holds a
   thumbnail and its controls. */
const W_SORT = 56;
const W_STEP = 600;
const W_PICTURE = 180;
const W_AUTO = 56;
const W_SCALE = 118;
const W_ITEM = 200;
const W_NOTE = 200;
const W_HIDE = 48;
/* Base, a 16px radio under a four-letter label — Hide's width, for the same reason. */
const W_BASE = 48;
/* The row's ⋯ — a 36px square, so its share must stay clear of that plus the
   cell's 24px of padding at a narrow window: PlansList's 60. */
const W_MENU = 60;
/* The trailing "add a batch size" slot — a NARROW AFFORDANCE, not a column
   (Mark, 2026-08-11): a column-sized hole in every row for something pressed a
   handful of times in a recipe's life. Pressing it CREATES the column with a
   name you then edit in place; clearing that name removes it again, because
   `scaleColumns` drops an unlabelled slot. So a mis-tap is one gesture from
   undone.

   44, and the button reaching into the header's padding (`-mx-2`): at 28 it
   measured 18px at an 800px window, and the column's own resize grip covered
   most of it, so a press on the + resized the column instead (2026-11-03). */
const W_SPARE = 44;

/* The glyph buttons — each batch size's ⋯, the add-a-column +, and the add +
   beside the Ingredients and Procedure headings — dressed alike:
   a bare glyph at rest, a black 1px edge with a 2px hard shadow on hover
   (`mac-small`'s size, the Mac look's raised control), and on press the
   shadow closes as the button drops into it. The border is there at rest,
   transparent, so the hover doesn't nudge the glyph by a pixel. */
const HEADER_GLYPH_BUTTON =
  "grid h-6 w-6 place-items-center border border-transparent text-[17px] font-normal leading-none text-muted hover:border-ink hover:text-ink hover:shadow-[2px_2px_0_0_#000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none disabled:opacity-35";

/**
 * One version of a recipe, set the way FileMaker set it and — since 2026-08-08
 * — editable in place.
 *
 * EVERY BATCH SIZE IS ON SCREEN AT ONCE (Mark). It used to be a `TabPicker` over
 * the columns, one at a time, which reads fine and is the wrong shape for the
 * job: scaling a recipe is a COMPARISON, and the sheet in the binder has always
 * shown four columns side by side so a baker can find the one that matches the
 * bowl in front of them.
 *
 * Each batch size's header carries what makes the column mean something — the
 * name of the batch it makes, and the multiplier it is the base times. Both are
 * editable, and neither had any editor at all before: 036 loaded the strip and
 * no screen could touch it.
 *
 * The per-row AUTO switch is the interesting control and its own component
 * explains itself. In one line: on, the columns to its right are computed
 * (decision 3, still the default and still right for 3,350 of FMP's 5,260
 * ingredient lines); off, they are typed, which is what the other 1,910 need
 * and what this model could not express until 041.
 */
export function RecipeVersionSheet({
  version,
  editable,
  elementOptions,
  show,
}: {
  version: SheetVersion;
  editable: boolean;
  /** The element catalog, for naming an ingredient. Active elements only. */
  elementOptions: PickOption[];
  /**
   * Which of the two lists this render is. They were on ONE screen until
   * 2026-08-11 and are now a tab each (Mark: "it's a little crowded
   * vertically") — a seventy-row ingredient grid and a fifteen-step procedure
   * splitting one viewport left both of them short.
   *
   * A prop rather than two components: everything above them — the scale
   * columns, the base multiplier, the measured frame — is computed from the
   * same version, and two components would either compute it twice or need a
   * third to hold it.
   */
  show: "ingredients" | "procedure";
}) {
  const columns = scaleColumns(version.scale_labels, version.scale_multipliers);
  const baseColumn: ScaleColumn | null = columns[0] ?? null;
  const baseIndex = baseColumn?.index ?? 0;
  const base = baseColumn?.multiplier ?? 1;
  const width = scaleWidth(columns);

  // THE 100% LINE (221). Held here as well as in the rows, so the radio moves
  // on the tap and the whole % column re-reads with it, before the write lands.
  const [baseLineId, setBaseLineId] = useState<string | null>(
    () => version.lines.find((l) => l.percentBase)?.id ?? null
  );
  // DRAGGED ORDER, shown at once and dropped as soon as the server's order
  // changes under it — the refresh after the write, or anybody else's edit.
  // `ItemComponents`' arrangement.
  const router = useRouter();
  const supabase = createClient();
  const serverOrder = version.lines.map((l) => l.id).join(",");
  const [optimistic, setOptimistic] = useState<{ order: string[]; basedOn: string } | null>(
    null
  );
  const [dragError, setDragError] = useState<string | null>(null);
  const [, startDrop] = useTransition();
  const lines =
    optimistic && optimistic.basedOn === serverOrder
      ? optimistic.order
          .map((id) => version.lines.find((l) => l.id === id))
          .filter((l): l is SheetLine => l !== undefined)
      : version.lines;

  /**
   * A drop: renumber the WHOLE list in tens, write only what moved — `renumber`
   * owns both rules and says why. Tens, not 1..n, to stay in step with the add
   * dialogs, which write last-plus-ten. Each write `.select()`s its row: an update RLS filters to
   * nothing returns no error.
   */
  function dropLine(dragId: string, target: DropTarget) {
    const next = moveInOrder(
      lines.map((l) => l.id),
      dragId,
      target
    );
    const writes = renumber(next, new Map(lines.map((l) => [l.id, l.sort])), 10);
    if (writes.length === 0) return;
    setDragError(null);
    setOptimistic({ order: next, basedOn: serverOrder });
    startDrop(async () => {
      const results = await Promise.all(
        writes.map((w) =>
          supabase
            .from("production_recipe_lines")
            .update({ sort: w.sort })
            .eq("id", w.id)
            .select("id")
        )
      );
      const failed = results.find((r) => r.error || !r.data?.length);
      if (failed) {
        setOptimistic(null);
        setDragError(failed.error?.message ?? "The new order wasn't saved.");
      }
      router.refresh();
    });
  }

  // `data-row-key` is what DataTable puts on every row, and it IS the line id.
  const dragBody = useRef<HTMLDivElement>(null);
  const { dragging, startRowDrag, indicatorRef, chipRef } = useRowDrag({
    bodyRef: dragBody,
    onDrop: dropLine,
    rowAttribute: "data-row-key",
  });

  // ADDING BELOW A ROW (the row ⋯). `sortBelow` finds the Sort, renumbering
  // in tens first when the gap is gone; only lines whose number changes are
  // written.
  const [addAt, setAddAt] = useState<LinePlacement | null>(null);
  const placementBelow = (i: number): LinePlacement => placeBelow(lines, i);
  async function addSeparatorBelow(i: number, kind: "divider" | "spacer") {
    setDragError(null);
    const failed = await insertLine(supabase, placementBelow(i), {
      org_id: version.org_id,
      version_id: version.id,
      kind,
    });
    if (failed) setDragError(failed);
    router.refresh();
  }
  async function deleteLine(line: SheetLine) {
    const what = line.kind === "ingredient" ? `"${lineName(line)}"` : `this ${line.kind}`;
    const ok = await confirmDialog({
      title: `Delete ${what} from v${version.version_label}?`,
      body: "This cannot be undone.",
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!ok) return;
    setDragError(null);
    const { data, error } = await supabase
      .from("production_recipe_lines")
      .delete()
      .eq("id", line.id)
      .select("id");
    if (error || !data?.length) setDragError(error?.message ?? "Nothing was deleted — you may not have permission.");
    router.refresh();
  }

  const percentLines = lines.map((l) => ({
    qty: l.qty,
    unit: l.unit,
    percentBase: l.id === baseLineId,
  }));
  const percents = bakersPercent(percentLines, convert);
  const basisAt = percentBasis(percentLines, convert);

  // One trailing slot so a batch size can be ADDED — FileMaker's own layout
  // leaves a blank box at the end of both header rows for exactly this. Capped
  // at 8, which is the repetition count 036's check constraint enforces.
  const spare = editable && width < 8 ? width : null;

  // A row is the line and what the sheet worked out for it: its share of
  // the 100% line, and whether it IS that line.
  const rows: IngredientRow[] = lines.map((line, i) => ({
    line,
    percent: percents[i],
    isBasis: i === basisAt,
  }));

  // EVERY COLUMN MOVES (Mark, 2026-11-03: unlock the base amount and Auto,
  // then "hiding and moving a column are two different things"). Column order
  // is the reader's view and nothing is calculated from it — every amount
  // reads its column's stored slot. Item is pinned, which only stops it being
  // hidden.
  const scaleColumn = (column: ScaleColumn, isBase = false): DataColumn<IngredientRow> => ({
    key: `scale:${column.index}`,
    // The batch name, for the Columns menu — the header shows its editor.
    label: column.label || "Batch",
    width: W_SCALE,
    header: (
      <ScaleHeader
        version={version}
        column={column}
        width={width}
        editable={editable}
        // The base column shows no multiplier: it is what the others are a
        // multiple OF. Nor does `%`, which is a share rather than a scale.
        multiplier={!isBase && !column.isPercent}
        // Every column but the base can be removed: the base IS the lines'
        // own amounts, and the others are multiples of it.
        removable={!isBase}
      />
    ),
    render: (r) => (
      <RecipeScaleCell
        line={r.line}
        column={column}
        base={base}
        baseIndex={baseIndex}
        width={width}
        editable={editable}
        percent={r.percent}
      />
    ),
  });

  // NO COLUMN SORTS: the line order IS the recipe (its stored Sort), and a
  // header click that re-ordered the screen would show an order the recipe
  // does not have. The special-order lines table is the same case.
  const tableColumns: DataColumn<IngredientRow>[] = [
    // THE ⠿ HANDLE (Mark, 2026-11-03: "can we add drag handles to reorder
    // rows?"). A small grip rather than the whole row: the handle has to be
    // `touch-none` to take a vertical drag, and across a full row that would
    // stop an iPad scrolling the table at all. No label, so it is a control
    // column — never hidden, never moved.
    ...(editable
      ? [
          {
            key: "drag",
            label: "",
            width: W_DRAG,
            render: (r: IngredientRow) => (
              <span
                role="button"
                tabIndex={-1}
                aria-label={`Reorder ${lineName(r.line)}`}
                title={`Drag to reorder ${lineName(r.line)}`}
                onPointerDown={(e) => startRowDrag(e, { id: r.line.id, label: lineName(r.line) })}
                className="-mx-2 block cursor-grab touch-none select-none text-center text-[13px] leading-none text-subtle hover:text-ink"
              >
                ⠿
              </span>
            ),
          } satisfies DataColumn<IngredientRow>,
        ]
      : []),
    // NO SORT COLUMN since 2026-11-03 (Mark: "is there any legit reason to keep
    // the sort column now?"). The ⠿ grip orders the lines and scrolls the table
    // when held at an edge, which was the one move a typed number still did
    // better. `sort` itself stays — it IS the order — and the add dialogs keep
    // writing last-plus-ten.
    {
      key: "item",
      label: "Item",
      width: W_ITEM,
      pinned: true,
      wrap: true,
      render: (r) => <ItemCell line={r.line} editable={editable} options={elementOptions} />,
    },
    ...(baseColumn ? [scaleColumn(baseColumn, true)] : []),
    {
      // BASE BESIDE THE BASE AMOUNT (Mark, 2026-11-03), left of Auto: it picks
      // which of these amounts the % column counts from.
      key: "base",
      label: "Base",
      width: W_BASE,
      render: (r) => (
        <span className="flex justify-center">
          <PercentBase
            versionId={version.id}
            lineId={r.line.id}
            previousId={baseLineId}
            checked={r.isBasis}
            // Only a weighable line can be the 100% — a radio on "2 ea" would
            // choose a base that blanks the column. The line already chosen
            // keeps its radio live whatever its unit became, so it can be
            // moved off.
            weighable={(lineGrams(r.line, convert) ?? 0) > 0}
            editable={editable}
            onPick={setBaseLineId}
          />
        </span>
      ),
    },
    {
      // Declared BETWEEN the first two amount columns, FileMaker's place for
      // it, because it governs the ones to its right. Movable since 2026-11-03.
      key: "auto",
      label: "Auto",
      width: W_AUTO,
      render: (r) => (
        <span className="flex justify-center">
          <ScaleAutoBox
            line={r.line}
            columns={columns}
            base={base}
            baseIndex={baseIndex}
            percent={r.percent}
            editable={editable}
          />
        </span>
      ),
    },
    ...columns.slice(1).map((c) => scaleColumn(c)),
    // One trailing slot so a batch size can be ADDED — FileMaker's own layout
    // leaves a blank box for exactly this. Capped at 8, the repetition count
    // 036's check constraint enforces. No label: a control column, kept out of
    // the Columns menu and never dragged.
    ...(spare === null
      ? []
      : [
          {
            key: "spare",
            label: "",
            width: W_SPARE,
            header: (
              <AddScaleColumn
                version={version}
                index={spare}
                width={width}
                hasPercent={columns.some((c) => c.isPercent)}
              />
            ),
            render: () => null,
          } satisfies DataColumn<IngredientRow>,
        ]),
    {
      key: "note",
      label: "Note",
      width: W_NOTE,
      wrap: true,
      render: (r) =>
        editable ? (
          <span className="text-[13px] text-muted">
            <InlineValue
              table="production_recipe_lines"
              id={r.line.id}
              column="note"
              value={r.line.note}
              placeholder=""
            />
          </span>
        ) : (
          <span className={`${READ_ONLY_VALUE} text-[13px] text-muted`}>{r.line.note ?? ""}</span>
        ),
    },
    {
      key: "hide",
      label: "Hide",
      width: W_HIDE,
      render: (r) => (
        <span className="flex justify-center">
          <HideOnPrint id={r.line.id} hidden={r.line.hideOnPrint} editable={editable} />
        </span>
      ),
    },
    // THE ROW'S ⋯, all the way right (Mark, 2026-11-03: "move the add
    // ingredient/item/divider into a new ⋯ on each ingredient table row, add
    // delete row … adds a row below the row the sending button is on"). It
    // replaced the row's × and the Actions menu's three adds; a line now goes
    // where you are looking, not on the end to be dragged up.
    ...(editable
      ? [
          {
            key: "menu",
            label: "",
            width: W_MENU,
            align: "right",
            render: (r: IngredientRow) => {
              const i = lines.findIndex((l) => l.id === r.line.id);
              return (
                <RowMenu
                  label={`Actions for ${lineName(r.line)}`}
                  items={[
                    { label: "Add Ingredient…", onSelect: () => setAddAt(placementBelow(i)) },
                    { label: "Add Divider", onSelect: () => void addSeparatorBelow(i, "divider") },
                    { label: "Add Spacer", onSelect: () => void addSeparatorBelow(i, "spacer") },
                    { label: "Delete Row…", onSelect: () => void deleteLine(r.line), danger: true },
                  ]}
                />
              );
            },
          } satisfies DataColumn<IngredientRow>,
        ]
      : []),
  ];

  // A DIVIDER OR SPACER IS A ROW WITH NOTHING IN IT (222) but the ⠿ to move it
  // and the ⋯ for its commands — no item, amounts, Base, Auto, note or Hide. The
  // divider's rule is drawn by `separatorStyle` across the whole row, because
  // a DataTable row is one cell per column and a rule in one of them would
  // stop at its edges.
  const SEPARATOR_KEEPS = new Set(["drag", "menu"]);
  const shownColumns = tableColumns.map((c) =>
    SEPARATOR_KEEPS.has(c.key)
      ? c
      : { ...c, render: (r: IngredientRow) => (r.line.kind === "ingredient" ? c.render(r) : null) }
  );


  // THE PROCEDURE'S STEPS, on DataTable with a row ⋯ (2026-11-03). Steps
  // keep their typed Sort — they have no ⠿ — and no divider or spacer: 222
  // gave only ingredient lines a `kind`. No column sorts, for the Ingredients
  // tab's reason: the order IS the procedure.
  const [stepAddAt, setStepAddAt] = useState<LinePlacement | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);
  const stepPlacementBelow = (i: number): LinePlacement => placeBelow(version.steps, i);
  async function deleteStep(i: number, id: string) {
    const ok = await confirmDialog({
      title: `Delete step ${i + 1} from v${version.version_label}?`,
      body: "This cannot be undone.",
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!ok) return;
    setStepError(null);
    const { data, error } = await supabase
      .from("production_recipe_steps")
      .delete()
      .eq("id", id)
      .select("id");
    if (error || !data?.length) setStepError(error?.message ?? "Nothing was deleted — you may not have permission.");
    router.refresh();
  }
  const stepColumns: DataColumn<SheetStep>[] = [
    {
      key: "sort",
      label: "Sort",
      width: W_SORT,
      align: "right",
      render: (st) =>
        editable ? (
          <InlineValue
            table="production_recipe_steps"
            id={st.id}
            column="sort"
            kind="number"
            align="right"
            placeholder=""
            value={st.sort}
          />
        ) : (
          <span className={`${READ_ONLY_VALUE} tabular-nums text-subtle`}>{st.sort ?? ""}</span>
        ),
    },
    {
      key: "step",
      label: "Step",
      width: W_STEP,
      pinned: true,
      wrap: true,
      render: (st) =>
        editable ? (
          <InlineValue
            table="production_recipe_steps"
            id={st.id}
            column="body"
            value={st.body}
            multiline
            // NOT NULL in 036 — a step with no words is not a step, and asking
            // for one beats bouncing a Postgres null-violation back at whoever
            // cleared the box.
            nullable={false}
          />
        ) : (
          <span className={`${READ_ONLY_VALUE} whitespace-pre-wrap`}>{st.body}</span>
        ),
    },
    {
      key: "picture",
      label: "Picture",
      width: W_PICTURE,
      wrap: true,
      render: (st) => (
        <RecipeStepImage
          stepId={st.id}
          orgId={version.org_id}
          versionId={version.id}
          url={st.imageUrl}
          path={st.imagePath}
          name={st.imageName}
          editable={editable}
        />
      ),
    },
    ...(editable
      ? [
          {
            key: "menu",
            label: "",
            width: W_MENU,
            align: "right",
            render: (st: SheetStep) => {
              const i = version.steps.findIndex((x) => x.id === st.id);
              return (
                <RowMenu
                  label={`Actions for step ${i + 1}`}
                  items={[
                    { label: "Add Procedure…", onSelect: () => setStepAddAt(stepPlacementBelow(i)) },
                    { label: "Delete Row…", onSelect: () => void deleteStep(i, st.id), danger: true },
                  ]}
                />
              );
            },
          } satisfies DataColumn<SheetStep>,
        ]
      : []),
  ];

  // ONE LIST FILLS THE WINDOW. They shared it from 2026-08-08 until
  // 2026-08-11, when the crowding that arrangement was meant to cure came back
  // at half the height (Mark: "it's a little crowded vertically") — a
  // seventy-row grid and a fifteen-step procedure both want a screen, and
  // giving each half of one made neither readable. A tab each now, so whichever
  // you are reading gets all of it.
  //
  // The frame still fills the window exactly. The floor is small on purpose: it
  // is the fallback for a window too short to divide, not a target — a
  // generous floor makes the page
  // scroll on every laptop, which is the opposite of filling it.
  const frame = useRef<HTMLDivElement>(null);
  useExactViewportHeight(frame, true, 360);

  return (
    <div ref={frame} className="flex flex-col gap-10 overflow-hidden">
      {/* ------------------------------------------------------------------ */}
      {/* Ingredients                                                         */}
      {/* ------------------------------------------------------------------ */}
      {show === "ingredients" ? (
      <section className="flex min-h-0 basis-0 grow flex-col gap-3">
        {/* A `DataTable` since 2026-11-03 (Mark: "is the ingredient table one
            of our datatables? It doesn't appear to be"). `scroll` + `fill`: the
            frame above is sized to the window, so the pane takes what is left
            and the column labels stay put while the lines scroll under them.
            The heading rides in the table's own strip, beside the Columns
            eye — the strip above a table carries that table's heading. */}
        <div ref={dragBody} className="min-h-0 flex-1">
        <DataTable
          // Ingredients only — a divider or spacer is not one more of them.
          // THE + BESIDE THE HEADING adds at the END (Mark, 2026-12-03: "a small
          // '+' button to the right of the 'ingredients' table name"), the
          // Actions menu's Add Ingredient… one reach away. A row's ⋯ still adds
          // below that row.
          leading={
            <span className="flex items-center gap-2">
              <SectionHeading count={version.lines.filter((l) => l.kind === "ingredient").length}>
                Ingredients
              </SectionHeading>
              {editable ? (
                <button
                  type="button"
                  aria-label="Add ingredient"
                  title="Add ingredient"
                  onClick={() => setAddAt(placementBelow(lines.length - 1))}
                  className={HEADER_GLYPH_BUTTON}
                >
                  +
                </button>
              ) : null}
            </span>
          }
          columnChooser
          rows={rows}
          columns={shownColumns}
          rowKey={(r) => r.line.id}
          rowStyle={(r, layout) => (r.line.kind === "divider" ? dividerRule(layout.boundaries) : undefined)}
          storageKey="recipe-ingredients"
          rowClassName={(r) =>
            `${r.line.hideOnPrint ? "text-muted" : ""} ${dragging?.id === r.line.id ? "opacity-40" : ""}`
          }
          scroll
          fill
          empty={<p className="text-[13px] text-muted">No ingredients on this version.</p>}
        />
        </div>
        {dragError ? <p className="shrink-0 text-[13px] text-accent">{dragError}</p> : null}
        {addAt ? (
          <AddIngredientDialog
            orgId={version.org_id}
            versionId={version.id}
            versionLabel={version.version_label}
            elements={elementOptions}
            placement={addAt}
            onClose={() => setAddAt(null)}
            onAdded={() => {
              setAddAt(null);
              router.refresh();
            }}
          />
        ) : null}

        {/* PORTALLED TO THE BODY, like `ItemComponents`' and for its reason: a
            `fixed` element inside the table would be clipped by any transformed
            ancestor. Positioned per move through refs, no re-render. */}
        {dragging
          ? createPortal(
              <>
                <div
                  ref={indicatorRef}
                  style={{ display: "none", left: dragging.tableLeft, width: dragging.tableWidth }}
                  className="pointer-events-none fixed z-50 h-0.5 bg-ink"
                />
                <div
                  ref={chipRef}
                  style={{
                    left: dragging.x,
                    top: dragging.y,
                    transform: dragging.touch
                      ? "translate(-50%, calc(-100% - 16px))"
                      : "translate(14px, 18px)",
                  }}
                  className="pointer-events-none fixed z-50 border border-ink bg-white px-2 py-1 text-[12px] font-medium"
                >
                  {dragging.label}
                </div>
              </>,
              document.body
            )
          : null}

        {/* No add row here: the + beside the heading adds at the end, and each
            row's ⋯ adds an ingredient, divider or spacer BELOW it. */}
      </section>
      ) : null}

      {/* ------------------------------------------------------------------ */}
      {/* Procedure                                                           */}
      {/* ------------------------------------------------------------------ */}
      {show === "procedure" ? (
      <section className="flex min-h-0 basis-0 grow flex-col gap-3">
        {/* A `DataTable` since 2026-11-03, with the Ingredients tab's row ⋯ in
            its last column in place of the ×. `scroll` + `fill`, for the same
            frame. */}
        <div className="min-h-0 flex-1">
        <DataTable
          // The same + as Ingredients', adding a step at the end.
          leading={
            <span className="flex items-center gap-2">
              <SectionHeading count={version.steps.length}>Procedure</SectionHeading>
              {editable ? (
                <button
                  type="button"
                  aria-label="Add step"
                  title="Add step"
                  onClick={() => setStepAddAt(stepPlacementBelow(version.steps.length - 1))}
                  className={HEADER_GLYPH_BUTTON}
                >
                  +
                </button>
              ) : null}
            </span>
          }
          columnChooser
          rows={version.steps}
          columns={stepColumns}
          rowKey={(st) => st.id}
          storageKey="recipe-procedure"
          scroll
          fill
          empty={<p className="text-[13px] text-muted">No procedure on this version.</p>}
        />
        </div>
        {stepError ? <p className="shrink-0 text-[13px] text-accent">{stepError}</p> : null}
        {stepAddAt ? (
          <AddStepDialog
            orgId={version.org_id}
            versionId={version.id}
            versionLabel={version.version_label}
            placement={stepAddAt}
            onClose={() => setStepAddAt(null)}
            onAdded={() => {
              setStepAddAt(null);
              router.refresh();
            }}
          />
        ) : null}
      </section>
      ) : null}

    </div>
  );
}

/**
 * A batch size's column header: its NAME over its MULTIPLIER, both editable.
 *
 * These were two header rows until 2026-11-03 — a strip of multipliers above a
 * row of names — and became one cell each when the table moved onto
 * `DataTable`, which has a single header row. Stacked in the column they
 * describe, they still read as one fact ("X2.5, ×2.5") and the grid gives back
 * a row of height.
 *
 * The multiplier is LEFT-aligned under the name, not right: right-aligned it
 * sat against the next column's name and read as belonging to that one.
 */
function ScaleHeader({
  version,
  column,
  width,
  editable,
  multiplier,
  removable,
}: {
  version: SheetVersion;
  column: ScaleColumn;
  width: number;
  editable: boolean;
  multiplier: boolean;
  removable: boolean;
}) {
  return (
    // `w-full`: the header cell is a flex row that sizes this to its content,
    // so without it the ⊗ below could only ever sit beside the multiplier.
    <span className="flex w-full min-w-0 flex-col gap-0.5 text-ink">
      {editable ? (
        <InlineValue
          table="production_recipe_versions"
          id={version.id}
          column="scale_labels"
          value={column.label}
          placeholder="—"
          className="font-semibold uppercase tracking-[0.06em]"
          arrayColumn="scale_labels"
          arrayIndex={column.index}
          arrayStrip={version.scale_labels}
          arrayWidth={Math.max(width, column.index + 1)}
          // 036 refuses a version whose two strips differ in length, and a
          // version with no strip at all shows its base unnamed
          // (`scaleColumns`). Naming that base grows the labels to one slot,
          // so the multipliers grow with them, in the same statement.
          alsoUpdate={() =>
            (version.scale_multipliers?.length ?? 0) < Math.max(width, column.index + 1)
              ? { scale_multipliers: padTo(version.scale_multipliers, Math.max(width, column.index + 1)) }
              : null
          }
        />
      ) : (
        <span className={`${READ_ONLY_VALUE} font-semibold uppercase tracking-[0.06em]`}>
          {column.label}
        </span>
      )}
      {/* THE SECOND ROW: the multiplier, then the ⊗ (Mark, 2026-11-03: "move
          it out of the first row of the column header and into the second").
          Beside the name it crowded the one thing the header is for; down
          here it sits with the column's other setting. The `%` column has no
          multiplier, so its second row is the ⊗ alone. */}
      {multiplier || (editable && removable) ? (
        <span className="flex min-w-0 items-center gap-1">
          {multiplier ? (
            editable ? (
              <span className="min-w-0 flex-1 normal-case tracking-normal text-subtle">
                <InlineValue
                  table="production_recipe_versions"
                  id={version.id}
                  column="scale_multipliers"
                  kind="number"
                  placeholder="×"
                  value={column.multiplier}
                  arrayColumn="scale_multipliers"
                  arrayIndex={column.index}
                  arrayStrip={version.scale_multipliers}
                  arrayWidth={width}
                />
              </span>
            ) : (
              <span className={`${READ_ONLY_VALUE} tabular-nums normal-case tracking-normal text-subtle`}>
                ×{column.multiplier}
              </span>
            )
          ) : (
            <span className="flex-1" />
          )}
          {editable && removable ? <ScaleColumnMenu version={version} column={column} /> : null}
        </span>
      ) : null}
    </span>
  );
}

/**
 * THE ⋯ ON A BATCH SIZE'S HEADER — its column menu, today holding Delete… (Mark, 2026-11-03: "we
 * need to be able to remove a column in the ingredient table"). Until now the
 * only way was to clear its name, which worked and which nobody would guess.
 *
 * Asks first, and says what goes: the typed amounts on lines with Auto off
 * (the computed ones were never stored), and the version's cost basis when it
 * was costed at this column. Batch logs that ran it keep their own record —
 * the slot is emptied, not reused by the columns after it.
 */
function ScaleColumnMenu({ version, column }: { version: SheetVersion; column: ScaleColumn }) {
  const router = useRouter();
  const supabase = createClient();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const typed = version.lines.filter(
    (l) => !l.scaleAuto && l.scaleAmounts?.[column.index] != null
  ).length;

  async function remove() {
    const body = [
      typed > 0
        ? `The amounts typed into it on ${typed} line${typed === 1 ? "" : "s"} go with it.`
        : null,
      version.cost_column === column.index
        ? "This version is costed at this column; it will be costed at the base instead."
        : null,
      "Batch logs that used it keep their record.",
    ]
      .filter(Boolean)
      .join(" ");
    const ok = await confirmDialog({
      title: `Remove the “${column.label}” column from v${version.version_label}?`,
      body,
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!ok) return;
    setError(null);
    start(async () => {
      const result = await removeScaleColumn(supabase, version, column.index);
      if ("error" in result) setError(result.error);
      router.refresh();
    });
  }

  return (
    // `ml-auto`: against the column's right edge (Mark, 2026-11-03).
    <span className="ml-auto shrink-0">
      {/* A ⋯ MENU, not a delete button (Mark, 2026-11-03: "instead of just
          deleting the column, it's a popup menu with the Delete… option.
          Maybe eventually … Hide and Pin"). The column's own commands live
          here, so the next one is a row in `items` rather than a second glyph
          in a header that has room for one. Grey at rest. */}
      <MenuButton
        label={`${column.label} column`}
        trigger="⋯"
        // ⋯, the app's mark for "commands for this thing" — every row menu wears
        // it (`ui/RowMenu`). Not ▼ (Mark, 2026-11-03, after trying ▾ then ▼):
        // ▼ is the picklist caret and means "choose a value", which a column's
        // commands are not.
        // ON HOVER IT BECOMES A BUTTON (Mark, 2026-11-03: "instead of the grey
        // fill, can we do a black outline and drop shadow on hover?") — see
        // HEADER_GLYPH_BUTTON. At rest it is a bare glyph, so a header of them
        // doesn't read as a row of buttons.
        triggerClassName={HEADER_GLYPH_BUTTON}
        disabled={pending}
        align="right"
        minWidth={160}
        items={[{ label: "Delete…", onSelect: () => void remove(), danger: true }]}
      />
      {error ? <span className="block text-[11px] normal-case text-accent">{error}</span> : null}
    </span>
  );
}

/**
 * The narrow `+` at the end of the header — press it and choose what the
 * version grows (Mark, 2026-11-03): a **Batch Size Column**, named "New", or a
 * **Baker's Percentage Column**, named "%" — the label `scaleColumns` reads as
 * a percentage column, so it fills with each line's share of the Base line
 * rather than a multiple. Disabled when the version already has one.
 *
 * IT WRITES BOTH STRIPS IN ONE STATEMENT. `scaleColumns` reads labels and
 * multipliers in step, and 036's check constraint refuses a version whose two
 * arrays are different lengths — so a label without its multiplier slot is a
 * write the database rejects.
 *
 * A batch size is named "New" rather than left blank, because a blank one
 * would not exist: `scaleColumns` drops an unlabelled slot, so an empty label
 * writes a row nobody can see. Clearing that name in the real column is
 * therefore also how you REMOVE a column, which is what makes choosing this by
 * accident cost one gesture.
 */
function AddScaleColumn({
  version,
  index,
  width,
  hasPercent,
}: {
  version: SheetVersion;
  index: number;
  width: number;
  hasPercent: boolean;
}) {
  const router = useRouter();
  const supabase = createClient();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function add(label: string) {
    start(async () => {
      setError(null);
      const labels = padStrings(version.scale_labels, index + 1);
      labels[index] = label;
      const { data, error: e } = await supabase
        .from("production_recipe_versions")
        .update({
          scale_labels: labels,
          scale_multipliers: padTo(version.scale_multipliers, Math.max(width, index + 1)),
        })
        .eq("id", version.id)
        .select("id");
      if (e) {
        setError(e.message);
        return;
      }
      if (!data?.length) {
        setError("not allowed");
        return;
      }
      router.refresh();
    });
  }

  return (
    <MenuButton
      label="Add a column"
      trigger={error ? <span className="text-[11px] text-accent">!</span> : "+"}
      // Raised on hover, like the column menus' ⋯ beside it.
      triggerClassName={`-mx-2 ${HEADER_GLYPH_BUTTON}`}
      disabled={pending}
      minWidth={240}
      items={[
        { label: "Batch Size Column", onSelect: () => add("New") },
        {
          label: "Baker's Percentage Column",
          onSelect: () => add("%"),
          disabled: hasPercent,
          hint: hasPercent ? "This version already has one." : undefined,
        },
      ]}
    />
  );
}

function padStrings(strip: string[] | null, width: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < width; i++) out.push(strip?.[i] ?? "");
  return out;
}

function padTo(strip: number[] | null, width: number): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i < width; i++) out.push(strip?.[i] ?? null);
  return out;
}

/**
 * What the line IS — the element it names, with FMP's `columnName_t` override
 * under it.
 *
 * A line with no element is a real state and not a gap: FileMaker has ingredient
 * lines that are a name and an amount with nothing behind them ("pinch of
 * salt"), which is why 036 made `element_id` nullable. Those cost nothing and
 * say so in the Cost column.
 *
 * BUT AN UNLINKED LINE MUST BE ABLE TO BECOME A LINKED ONE, and until
 * 2026-08-11 it could not: this cell was an `InlineValue` over `label`, so the
 * only thing you could change about a nameless line was its name. Nothing in
 * `web/src` wrote `element_id` at all, which made every line the app itself
 * added permanently uncosted. It is a `PickList` over the catalog now, the same
 * control the foot of the list uses, with the line's current free text carried
 * as the current value so choosing is a correction rather than a retype.
 */
function ItemCell({
  line,
  editable,
  options,
}: {
  line: SheetLine;
  editable: boolean;
  options: PickOption[];
}) {
  if (!line.elementId) {
    return editable ? (
      <LinkIngredient line={line} options={options} />
    ) : (
      <span className={`${READ_ONLY_VALUE} text-muted`}>{line.label ?? "—"}</span>
    );
  }

  return (
    <span className="flex flex-col items-start">
      <Link href={`/elements/${line.elementId}`} className="px-1 hover:underline">
        {line.elementName ?? line.label}
      </Link>
      {editable ? (
        // FMP's `columnName_t`. NOT what prints — the element's own name is,
        // here and on the sheet, because this override goes stale when a
        // version is copied (Banana Cake Donut v10 still calls its bananas
        // "Coffee"). It is kept and editable because it is real stored data and
        // somebody may have meant it; it just doesn't get to name the line.
        <span className="w-full text-[12px] text-subtle">
          <InlineValue
            table="production_recipe_lines"
            id={line.id}
            column="label"
            value={line.label}
            placeholder="also called…"
          />
        </span>
      ) : line.label && line.label !== line.elementName ? (
        <span className={`${READ_ONLY_VALUE} text-[12px] text-subtle`}>{line.label}</span>
      ) : null}
    </span>
  );
}

/**
 * The name cell on a line with no element — choose one from the catalog, or
 * keep calling it whatever you called it.
 *
 * The line's own free text is the PickList's CURRENT VALUE, which is what makes
 * this read as a correction rather than a fresh question: `PickList` always
 * lists a stored value it doesn't recognise, marked as current, above the
 * vocabulary. So a line reading "Scrap Dough" opens with "Scrap Dough" ticked
 * and every element underneath it.
 *
 * Not an `InlineValue kind="pick"`, which would be the obvious reach: that
 * writes ONE column, and the two answers here go to different ones —
 * `element_id` for a catalog element, `label` for a name that isn't one. Its
 * `onWrite` escape hatch could carry it, but the value it hands back is the
 * cell's column, so the branch would still live out here. This is small enough
 * to own its own write.
 */
function LinkIngredient({ line, options }: { line: SheetLine; options: PickOption[] }) {
  const router = useRouter();
  const supabase = createClient();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const elementIds = useMemo(() => new Set(options.map((o) => o.value)), [options]);

  return (
    <span className="flex w-full flex-col items-start">
      <PickList
        value={line.label}
        options={options}
        activateTable="production_elements"
        allowNew
        clearable
        disabled={pending}
        placeholder="—"
        ariaLabel={`What line ${line.sort ?? ""} is`.trim()}
        onPick={(next) => {
          setError(null);
          start(async () => {
            const update = ingredientUpdate(ingredientChoice(next, elementIds));
            const { data, error: e } = await supabase
              .from("production_recipe_lines")
              .update(update)
              .eq("id", line.id)
              .select("id");
            if (e) {
              setError(e.message);
              return;
            }
            if (!data?.length) {
              setError("not allowed");
              return;
            }
            router.refresh();
          });
        }}
      />
      {error && <span className="px-1 text-[11px] text-accent">{error}</span>}
    </span>
  );
}

/** What a line is called, for the drag chip and the handle's name. */
function lineName(line: SheetLine): string {
  if (line.kind === "divider") return "Divider";
  if (line.kind === "spacer") return "Spacer";
  return line.elementName ?? line.label ?? "this line";
}

/**
 * A divider's rule: 1px of ink through the middle of its row, from the end of
 * the FIRST column to the start of the LAST (Mark, 2026-11-03: "skip the first
 * and last columns so it doesn't block the drag handle … or the ⋯"). Those two
 * are the ⠿ and the ⋯, control columns that can't be moved. `boundaries` are
 * DataTable's own column edges, as fractions of the row, so the rule stops on
 * a column line however the reader has resized or hidden columns.
 *
 * A background, so the hover wash (a background COLOR) still shows under it.
 */
function dividerRule(boundaries: number[]): React.CSSProperties {
  const from = boundaries.length > 2 ? boundaries[0] * 100 : 0;
  const to = boundaries.length > 2 ? boundaries[boundaries.length - 2] * 100 : 100;
  return {
    backgroundImage: `linear-gradient(to right, transparent ${from}%, #000 ${from}%, #000 ${to}%, transparent ${to}%)`,
    backgroundSize: "100% 1px",
    backgroundPosition: "center",
    backgroundRepeat: "no-repeat",
  };
}
