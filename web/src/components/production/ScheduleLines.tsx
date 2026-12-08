"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { DataTable, type DataColumn, type DataGroup } from "@/components/catalog/DataTable";
import { InlineValue } from "@/components/catalog/InlineValue";
import { READ_ONLY_VALUE } from "@/components/ui/fieldMetrics";
import { Checkbox } from "@/components/ui/Checkbox";
import { PickList } from "@/components/ui/PickList";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { useScheduleSearch } from "@/components/production/ScheduleSearch";
import { BUTTON_CLASS, DANGER_BUTTON_CLASS } from "@/components/ui/buttons";
import { RowMenu } from "@/components/ui/RowMenu";
import { Steppers } from "@/components/ui/Steppers";
import { useLatestWrite } from "@/lib/latestWrite";
import { stepPar } from "@/lib/productionPlans";
import {
  countTotals,
  formatParDelta,
  planDeviation,
  planParTotal,
  type ScheduleLine,
} from "@/lib/productionSchedule";
import { confirmDialog, splitConfirmMessage } from "@/lib/confirm";
import { formatTypedTime } from "@/lib/timeInput";

export type ScheduleLineRow = ScheduleLine & {
  planned_par: number | null;
  par_source: string;
  tray_band: string | null;
  note: string | null;
  unit_cost: number | null;
  unit_price: number | null;
  cost_unresolved: number | null;
  costed_at: string | null;
  /** From `v_production_schedule_lines`, never computed here — see the Sold
   *  column. Null until something has been counted. */
  sold: number | null;
  /** When somebody last counted this line. 044 stores the author beside it;
   *  the date is the half worth showing without a second query for names. */
  counted_at: string | null;
  /** The time of day the last one sold, or null — migration 204. */
  sold_out_at: string | null;
};

/**
 * `made`, `leftover` or `rescued` (203), written through migration 044's
 * definer function.
 *
 * NOT `.from("production_schedule_items").update(…)`, and the difference is
 * invisible until it bites: RLS filters ROWS, and "a supervisor may set these
 * two and nothing else" is a COLUMN rule, so the table's own UPDATE policy
 * names purchaser+ only. A direct write by a supervisor matches zero rows and
 * PostgREST returns NO error — the cell would report success and the number
 * would vanish on the next refresh. The function RAISES instead, so a refusal
 * arrives as a sentence in the cell.
 *
 * `countable` is deliberately a different gate from the screen's `editable`:
 * everything else on this table is purchaser+, and these two cells are the only
 * ones a supervisor may touch.
 */
const ACTUAL_LABEL = { made: "Made", rescued: "Rescued", leftover: "Left over" } as const;

function ActualCell({
  row,
  column,
  countable,
}: {
  row: ScheduleLineRow;
  column: "made" | "leftover" | "rescued";
  countable: boolean;
}) {
  const supabase = createClient();
  const value = row[column];
  const counted = row.counted_at
    ? `Counted ${row.counted_at.slice(0, 10)}`
    : undefined;

  if (!countable) {
    return value === null ? (
      <span className="text-faint">—</span>
    ) : (
      <span className={`${READ_ONLY_VALUE} tabular-nums`} title={counted}>
        {value}
      </span>
    );
  }

  return (
    <InlineValue
      table="production_schedule_items"
      id={row.id}
      column={column}
      kind="number"
      align="right"
      value={value}
      ariaLabel={`${ACTUAL_LABEL[column]}, ${row.item_name}`}
      onWrite={async (next) => {
        const { error } = await supabase.rpc("set_schedule_actual", {
          p_line_id: row.id,
          p_column: column,
          p_value: next,
        });
        return { error: error ? error.message : null };
      }}
    />
  );
}

/**
 * When the last one sold — migration 204, through its own definer function for
 * 044's reason (a supervisor may write it; the table's UPDATE policy says
 * purchaser+, and a direct write would match no rows and say nothing).
 */
function SoldOutCell({ row, countable }: { row: ScheduleLineRow; countable: boolean }) {
  const supabase = createClient();
  if (!countable) {
    return row.sold_out_at === null ? (
      <span className="text-faint">—</span>
    ) : (
      <span className={`${READ_ONLY_VALUE} tabular-nums`}>{formatTypedTime(row.sold_out_at)}</span>
    );
  }
  return (
    <InlineValue
      table="production_schedule_items"
      id={row.id}
      column="sold_out_at"
      kind="time"
      value={row.sold_out_at}
      ariaLabel={`Sold out at, ${row.item_name}`}
      onWrite={async (next) => {
        const { error } = await supabase.rpc("set_schedule_sold_out", {
          p_line_id: row.id,
          p_time: next,
        });
        return { error: error ? error.message : null };
      }}
    />
  );
}

/**
 * THE PAR, TYPED OR STEPPED (Mark, 2026-10-26: the plan's ▲▼ "to the right of
 * the par column", so a night can be nudged a box at a time). One box is the
 * item's `tally_box_size`, the plan's step — `stepPar`, shared with it.
 *
 * A TAP NEVER WAITS (`lib/latestWrite`): the number changes on the tap and the
 * write follows, three quick taps landing as three boxes rather than one. Both
 * doors write `par_source = 'manual'` in the SAME update as the par, the typed
 * cell's rule, so a stepped par cannot claim to have come from the plan.
 */
function ParCell({ row }: { row: ScheduleLineRow }) {
  const supabase = createClient();
  const router = useRouter();
  const [overlay, setOverlay] = useState<number | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // Fresh rows from the server replace the overlay, by adjusting during render.
  const [seen, setSeen] = useState(row.par);
  if (seen !== row.par) {
    setSeen(row.par);
    setOverlay(null);
  }
  const par = overlay ?? row.par;

  const save = useLatestWrite<number>(
    async (next) => {
      const { data, error } = await supabase
        .from("production_schedule_items")
        .update({ par: next, par_source: "manual" })
        .eq("id", row.id)
        .select("id");
      return error?.message ?? (data?.length ? null : "That par could not be changed.");
    },
    (error) => {
      if (error) {
        setOverlay(null);
        setFailed(error);
      }
      router.refresh();
    }
  );

  function step(direction: 1 | -1) {
    const next = stepPar(par, row.tally_box_size, direction);
    if (next === par) return; // already on the floor
    setFailed(null);
    setOverlay(next);
    save(next);
  }

  return (
    <span className="flex flex-col items-end">
      <span className="flex items-center gap-1">
        <InlineValue
          table="production_schedule_items"
          id={row.id}
          column="par"
          kind="number"
          align="right"
          nullable={false}
          value={par}
          // ONE update, so the pair can't half-succeed: a par that
          // disagrees with the plan while still claiming to have come
          // from it is the outcome worth preventing.
          alsoUpdate={() => ({ par_source: "manual" })}
          className="w-auto"
        />
        <Steppers
          disabled={false}
          onUp={() => step(1)}
          onDown={() => step(-1)}
          labelUp={`Raise ${row.item_name} by one box`}
          labelDown={`Lower ${row.item_name} by one box`}
        />
      </span>
      {failed ? <span className="text-xs text-accent">{failed}</span> : null}
    </span>
  );
}

export type TaxonomyVocabulary = {
  item_type: string[];
  size: string[];
  subtype: string[];
  finish: string[];
};

/**
 * One of the four snapshot descriptors — Type, Size, Cut, Finish.
 *
 * EDITABLE since 2026-09-07 (Mark: "allow editing of the type, size, cut and
 * finish on a generated production schedule. use picklists to replace the
 * value"), where the note above this table had them read-only as "the line's
 * own SNAPSHOT ... a rename must not rewrite a printed document".
 *
 * Both halves of that are still true and neither argues against this: it is
 * BECAUSE these are the line's own copy that editing one is safe. Nothing here
 * touches `production_items`, so tonight's sheet can say `Letter - "H"` without
 * the catalog learning anything, which is the purchase order's "a working
 * document, not a frozen record" reaching the last four cells that had not had
 * it. What must not be edited is the item's NAME, which is the line's identity
 * and stays read-only.
 *
 * A PICKLIST rather than a text box, per the ask and per the app's own rule
 * that a known vocabulary is chosen and never typed — the four columns are a
 * closed set in practice, and free text would spell "Mini" three ways by
 * Thursday. `allowNew` because the set is only closed in practice.
 */
function TaxonomyCell({
  row,
  column,
  label,
  options,
  editable,
}: {
  row: ScheduleLineRow;
  column: "item_type" | "size" | "subtype" | "finish";
  label: string;
  options: string[];
  editable: boolean;
}) {
  const value = row[column] ?? null;
  if (!editable) {
    return <span className="text-muted">{value ?? "—"}</span>;
  }
  return (
    <InlineValue
      table="production_schedule_items"
      id={row.id}
      column={column}
      kind="pick"
      value={value}
      options={options.map((o) => ({ value: o, label: o }))}
      allowNew
      clearable
      ariaLabel={`${label}, ${row.item_name}`}
    />
  );
}

type Grouping = "type" | "tray" | "none";

/**
 * The four counts summed, for a group's subtotal and the grand total alike
 * (Mark, 2026-09-19), keyed by column so each lands under its own heading.
 * The sums are `countTotals`, which the printed premade sheet uses too; a count
 * no line has is left blank.
 */
function lineTotals(rows: ScheduleLineRow[]): Record<string, string> {
  const cells: Record<string, string> = {};
  for (const [key, n] of Object.entries(countTotals(rows))) {
    if (n !== null) cells[key] = n.toLocaleString();
  }
  return cells;
}

/**
 * The night's items.
 *
 * Every cell a human may legitimately change is editable in place — decision 2
 * of the 2026-08-07 conversation, which is the purchase-order call ("a working
 * document, not a frozen record") applied here. What is NOT editable:
 *
 *   * the item's NAME and taxonomy, which are the line's own SNAPSHOT — change
 *     them on the item, and a rename must not rewrite a printed document (038);
 *   * the cost snapshot, which the Recost command writes from the live graph.
 *
 * Editing `par` also writes `par_source = 'manual'`, in ONE update. Two writes
 * would let the pair half-succeed, and a par that disagrees with the plan while
 * still claiming to have come from it is the one outcome worth preventing.
 */
export function ScheduleLines({
  rows,
  orgId,
  scheduleId,
  editable,
  countable,
  vocabulary,
}: {
  rows: ScheduleLineRow[];
  /** For the one write here that INSERTS — see `duplicateLines`. */
  orgId: string;
  scheduleId: string;
  /** Purchaser+ — the par, the note, adding and striking lines. */
  editable: boolean;
  /** Supervisor and up — the two counting cells, and only those. */
  countable: boolean;
  /**
   * What the catalog already calls these things, per column — the options for
   * the four taxonomy cells. `allowNew` on top, because a night can want a cut
   * nothing has been made in yet, and because 069's letters ARE cuts: a
   * special-order line carries `Letter - "H"`, which no `production_items` row
   * has ever held.
   */
  vocabulary: TaxonomyVocabulary;
}) {
  const supabase = createClient();
  const router = useRouter();

  const [grouping, setGrouping] = useState<Grouping>("type");
  const [checked, setChecked] = useState<Set<string>>(new Set());
  // WHICH write is running, so the bar can say so on the right button; every
  // control that writes is disabled while any of them is.
  const [busy, setBusy] = useState<"remove" | "duplicate" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const search = useScheduleSearch();


  const sorted = useMemo(() => {
    const byName = (a: string, b: string) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
    const key = (r: ScheduleLineRow) =>
      grouping === "type"
        ? `${r.item_type ?? ""}|${r.size ?? ""}|${r.subtype ?? ""}|${r.finish ?? ""}`
        : grouping === "tray"
          ? r.tray_number ?? "￿"
          : "";
    return [...rows].sort(
      (a, b) => byName(key(a), key(b)) || byName(a.item_name, b.item_name)
    );
  }, [rows, grouping]);

  // THE NAME SEARCH (Mark, 2026-10-26): a substring of the item's name, case
  // blind, typed in the record's field grid (`ScheduleSearchBox`). Everything that acts on "every item" — the select-all box, the
  // totals — acts on what is SHOWN, so a search never selects a hidden line.
  const needle = search.trim().toLocaleLowerCase();
  const shown = needle
    ? sorted.filter((r) => r.item_name.toLocaleLowerCase().includes(needle))
    : sorted;

  function toggle(id: string) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const allChecked = shown.length > 0 && shown.every((r) => checked.has(r.id));

  /**
   * ONE IMPLEMENTATION BEHIND BOTH DOORS — the selection bar and a row's own ⋯
   * menu — taking the ids as a parameter, which is the PO list's lesson: the
   * confirm and the row-count check are exactly the things remembered in one
   * copy and forgotten in the other.
   */
  async function removeLines(ids: string[]) {
    const victims = sorted.filter((r) => ids.includes(r.id));
    const counted = victims.filter(
      (r) => r.made !== null || r.leftover !== null || r.rescued !== null
    );
    const names = victims.slice(0, 6).map((r) => r.item_name).join(", ");
    // NAME the one line when there is one: from a row menu "1 item" is a worse
    // answer to "which one?" than the name on the row you just pressed.
    const message =
      (victims.length === 1
        ? `Take ${victims[0].item_name} off this schedule?\n\n`
        : `Take ${victims.length} items off this schedule?\n\n${names}${
            victims.length > 6 ? `, and ${victims.length - 6} more` : ""
          }`) +
      (counted.length
        ? `\n\n${counted.length} of them ${counted.length === 1 ? "has" : "have"} a counted quantity, which will be discarded.`
        : "") +
      `\n\nRegenerating this day would bring back anything the plans still carry.`;
    if (!(await confirmDialog({ ...splitConfirmMessage(message), confirmLabel: "Take off schedule", tone: "danger" }))) return;

    setBusy("remove");
    setError(null);
    // `.select()` its own result: a delete matching no policy removes zero rows
    // and PostgREST returns NO error, so a bare delete reports a cheerful
    // success (the employee-delete lesson).
    const { data, error: err } = await supabase
      .from("production_schedule_items")
      .delete()
      .in("id", ids)
      .select("id");
    setBusy(null);
    if (err) {
      setError(err.message);
      return;
    }
    if ((data ?? []).length === 0) {
      setError("Nothing was removed — you may not have permission to change this schedule.");
      return;
    }
    setChecked(new Set());
    router.refresh();
  }

  /**
   * Copy lines — same item, same par, same descriptors and note, ready to be
   * edited into the thing you actually wanted.
   *
   * THE COPY IS `manual` UNLESS IT CAME FROM AN ORDER, and that is migration
   * 096's index rather than a preference: the key is now
   * `unique (schedule_id, item_id) where par_source in ('plan', 'override')`,
   * so the rows the GENERATOR owns are still one per item — which is the
   * doubling 040 was written against — and anything else may repeat. A copy
   * that kept `plan` would be refused by the very index it is trying to stay
   * inside; `manual` is also the truthful answer, since a person made this row.
   * A copy of an ORDER's line stays `special_order`, which is equally true and
   * equally outside the key.
   *
   * What that means at regeneration, and it is the point rather than a cost:
   * the plan's own line is restored to the plan's number and the copy is left
   * alone (the delete-stale pass skips `manual` by name), so the item is made
   * once for each line. Proved on the harness — `manual_kept: 2` with the plan
   * line back at its own par.
   *
   * No `planned_par`: the plan never carried this row, which `planDeviation`
   * then reads as ADDED rather than as a par that disagrees.
   */
  async function duplicateLines(lines: ScheduleLineRow[]) {
    if (lines.length === 0) return;
    setBusy("duplicate");
    setError(null);
    // ONE insert for the whole selection, so a refusal leaves nothing half
    // copied. The row ⋯ menu and the selection bar both come through here.
    const { data, error: err } = await supabase
      .from("production_schedule_items")
      .insert(lines.map((row) => ({
        // EXPLICITLY — design rule 1. Nothing defaults it, and an omitted one
        // fails the insert policy's WITH CHECK and is reported as an RLS
        // refusal rather than as the missing column it is.
        org_id: orgId,
        schedule_id: scheduleId,
        item_id: row.item_id,
        item_name: row.item_name,
        item_type: row.item_type,
        size: row.size,
        subtype: row.subtype,
        finish: row.finish,
        tray_number: row.tray_number,
        tally_box_size: row.tally_box_size,
        tray_capacity: row.tray_capacity,
        par: row.par,
        par_source: row.par_source === "special_order" ? "special_order" : "manual",
        note: row.note,
      })))
      .select("id");
    setBusy(null);
    if (err) {
      setError(
        /production_schedule_items_generated_line/.test(err.message)
          ? "This schedule already has a generated line for that item."
          : err.message
      );
      return;
    }
    if ((data ?? []).length === 0) {
      setError("Nothing was added — you may not have permission to change this schedule.");
      return;
    }
    // The copies are new rows, not the ones ticked; keeping the old ticks would
    // leave a selection that looks like it covers the copies and doesn't.
    setChecked(new Set());
    router.refresh();
  }

  const columns: DataColumn<ScheduleLineRow>[] = [
    ...(editable
      ? [
          {
            key: "select",
            label: "",
            width: 50,
            pinned: true,
            header: (
              <Checkbox
                checked={allChecked}
                onChange={() =>
                  setChecked(allChecked ? new Set() : new Set(shown.map((r) => r.id)))
                }
                label="Select every item"
              />
            ),
            render: (r: ScheduleLineRow) => (
              <Checkbox
                checked={checked.has(r.id)}
                onChange={() => toggle(r.id)}
                label={`Select ${r.item_name}`}
              />
            ),
          } as DataColumn<ScheduleLineRow>,
        ]
      : []),
    {
      key: "type",
      label: "Type",
      width: 110,
      sortValue: (r) => r.item_type ?? "",
      render: (r) => (
        <TaxonomyCell
          row={r}
          column="item_type"
          label="Type"
          options={vocabulary.item_type}
          editable={editable}
        />
      ),
    },
    {
      key: "size",
      label: "Size",
      width: 90,
      sortValue: (r) => r.size ?? "",
      hideWhenCompact: true,
      render: (r) => (
        <TaxonomyCell
          row={r}
          column="size"
          label="Size"
          options={vocabulary.size}
          editable={editable}
        />
      ),
    },
    {
      key: "cut",
      label: "Cut",
      width: 150,
      sortValue: (r) => r.subtype ?? "",
      // THE COLUMN THE LETTERS LIVE IN, which is why it is wide and why it is
      // never dropped when the table goes compact. Migration 067 keys a
      // schedule line on (item, cut) precisely because one generic `Letter`
      // production item per flavour means the cut is the only thing telling
      // `Letter - "H"` from `Letter - "A"` — so a table without it shows twelve
      // identical-looking rows.
      render: (r) => (
        <TaxonomyCell
          row={r}
          column="subtype"
          label="Cut"
          options={vocabulary.subtype}
          editable={editable}
        />
      ),
    },
    {
      key: "finish",
      label: "Finish",
      width: 120,
      sortValue: (r) => r.finish ?? "",
      hideWhenCompact: true,
      render: (r) => (
        <TaxonomyCell
          row={r}
          column="finish"
          label="Finish"
          options={vocabulary.finish}
          editable={editable}
        />
      ),
    },
    {
      key: "item",
      label: "Name",
      width: 220,
      pinned: true,
      wrap: true,
      sortValue: (r) => r.item_name,
      // Read-only, deliberately: this is the line's snapshot, not a join.
      //
      // It carried `subtype · finish` on a second line until 2026-08-27. Both
      // are columns of their own now, so repeating them here would be the same
      // two facts twice on one row.
      render: (r) => <span className="font-medium">{r.item_name}</span>,
    },
    {
      key: "par",
      label: "Par",
      // 20px wider than it was, which is what the mark costs. It comes out of
      // Name (240 → 220), the one column with slack at this width: it WRAPS,
      // so what it loses is a wrap point rather than any of its text.
      // 140 since the steppers joined it (2026-10-26): their 16px and the gap.
      width: 140,
      align: "right",
      sortValue: (r) => r.par,
      /**
       * THE PAR SAYS WHEN IT DISAGREES WITH THE PLAN, and what the plan said
       * (Mark, 2026-09-07). The record has carried "N lines differ from the
       * plan" since 040 and `planned_par` has been on every row since, rendered
       * nowhere — so the badge sent you down 64 rows comparing a number against
       * one you could not see.
       *
       * A FILL, not `text-mark`: yellow on white is 1.43:1. And a mark rather
       * than a colour on the number itself, because the figure is right — it is
       * what somebody decided — and what is worth an eye is that it was decided
       * rather than derived.
       *
       * `planDeviation` is the same function the badge counts with, so the two
       * cannot disagree about how many there are.
       */
      render: (r) => {
        const off = planDeviation(r);
        const mark = off ? (
          <span
            className="bg-mark-fill px-1 text-[11px]"
            title={
              off.kind === "changed"
                ? `The plan says ${off.planned}`
                : "Added by hand — the plan does not carry this line"
            }
          >
            {off.kind === "changed" ? `plan ${off.planned}` : "added"}
          </span>
        ) : null;
        return (
          <span className="flex items-center justify-end gap-1">
            {mark}
            {editable ? (
              <ParCell row={r} />
            ) : (
              <span className={`${READ_ONLY_VALUE} tabular-nums`}>{r.par}</span>
            )}
          </span>
        );
      },
    },
    {
      key: "made",
      label: "Made",
      width: 90,
      align: "right",
      sortValue: (r) => r.made ?? -1,
      render: (r) => <ActualCell row={r} column="made" countable={countable} />,
    },
    {
      // Between Made and Left over, as on the shift report's Premades page:
      // made it, boxed some for Too Good To Go, counted the rest. Migration 203.
      key: "rescued",
      label: "Rescued",
      // Wider than Left over's 100: one word cannot wrap the way "Left over"
      // does, so at a laptop width it truncated to "RESC…".
      width: 120,
      align: "right",
      sortValue: (r) => r.rescued ?? -1,
      hideWhenCompact: true,
      render: (r) => <ActualCell row={r} column="rescued" countable={countable} />,
    },
    {
      key: "leftover",
      label: "Left over",
      width: 100,
      align: "right",
      sortValue: (r) => r.leftover ?? -1,
      hideWhenCompact: true,
      render: (r) => <ActualCell row={r} column="leftover" countable={countable} />,
    },
    {
      key: "sold",
      label: "Sold",
      width: 90,
      align: "right",
      sortValue: (r) => r.sold ?? -1,
      // DERIVED, and read-only for the reason it has no column: made − leftover
      // − rescued is computed by `v_production_schedule_lines` and nowhere else, so there
      // is one definition of it and one place for a POS feed to land later.
      //
      // It can go NEGATIVE, and it is shown that way rather than clamped:
      // yesterday's carryover counted into today's leftovers is a real thing
      // that happens, and a floor at zero would hide it.
      render: (r) =>
        r.sold === null ? (
          <span className="text-faint">—</span>
        ) : (
          <span
            className={`${READ_ONLY_VALUE} tabular-nums ${r.sold < 0 ? "bg-mark-fill px-1" : ""}`}
            title={r.sold < 0 ? "More left over and rescued than made — carried over from another day?" : undefined}
          >
            {r.sold}
          </span>
        ),
    },
    {
      // After Sold: a clock reading, not a count. Blank is "did not sell out".
      key: "sold_out_at",
      label: "Sold out",
      width: 120,
      sortValue: (r) => r.sold_out_at ?? "",
      hideWhenCompact: true,
      render: (r) => <SoldOutCell row={r} countable={countable} />,
    },
    {
      key: "note",
      label: "Note",
      width: 200,
      wrap: true,
      sortValue: (r) => r.note ?? "",
      render: (r) =>
        editable ? (
          <InlineValue
            table="production_schedule_items"
            id={r.id}
            column="note"
            value={r.note}
          />
        ) : (
          <span className={`${READ_ONLY_VALUE} text-muted`}>{r.note ?? "—"}</span>
        ),
    },
    ...(editable
      ? ([
          {
            key: "actions",
            label: "",
            // 36px button + the cell's own px-3, the same arithmetic every ⋯
            // column uses. Unlabelled, so the Columns menu never offers it: it
            // is a control, not a field.
            width: 60,
            align: "right",
            render: (r: ScheduleLineRow) => (
              <span className="flex justify-end">
                <RowMenu
                  label={`Actions for ${r.item_name}`}
                  items={[
                    {
                      label: "Duplicate line",
                      /**
                       * ON EVERY LINE since migration 096 (Mark, 2026-09-07:
                       * "let's relax the index so plan lines can duplicate
                       * too"). It was special-order-only for one commit,
                       * because 069's key covered every line the generator did
                       * NOT write as well as the ones it did — which was never
                       * what 040 keyed the table for.
                       *
                       * The hint says what the copy will BE rather than what it
                       * copies: on a plan line it lands as a hand-added line,
                       * which is what survives a regeneration and what the Par
                       * column then marks as "added".
                       */
                      hint:
                        r.par_source === "special_order"
                          ? "Same item and par, ready to be edited"
                          : "A copy of this line, added by hand",
                      disabled: busy !== null,
                      onSelect: () => void duplicateLines([r]),
                    },
                    {
                      label: "Delete line",
                      hint:
                        r.made !== null || r.leftover !== null || r.rescued !== null
                          ? "It carries a counted quantity"
                          : "Takes it off tonight's sheet",
                      danger: true,
                      disabled: busy !== null,
                      onSelect: () => void removeLines([r.id]),
                    },
                  ]}
                />
              </span>
            ),
          },
        ] as DataColumn<ScheduleLineRow>[])
      : []),
  ];

  const group: DataGroup<ScheduleLineRow> | undefined =
    grouping === "none"
      ? undefined
      : {
          label:
            grouping === "type"
              ? (r) => [r.item_type || "(no type)", r.size].filter(Boolean).join(" · ")
              : (r) => (r.tray_number ? `Tray ${r.tray_number}` : "Not on a tray"),
          summary: lineTotals,
        };

  return (
    <section className="space-y-3">
      {error ? <p className="text-sm text-accent">{error}</p> : null}

      <DataTable
        rows={shown}
        columns={columns}
        rowKey={(r) => r.id}
        storageKey="production-schedule-lines.v2"
        compactBelow={1200}
        columnChooser
        group={group}
        // THE SELECTION BAR, pinned under the column labels (Mark, 2026-12-07:
        // "when items are selected it's always visible"). It sat under the
        // table until then, which on a night of 80 lines put it a screen below
        // the box you had just ticked.
        pinnedBar={
          editable && checked.size > 0 ? (
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <span className="font-medium">
                {checked.size} {checked.size === 1 ? "item" : "items"} selected
              </span>
              <button
                type="button"
                onClick={() =>
                  void duplicateLines(sorted.filter((r) => checked.has(r.id)))
                }
                disabled={busy !== null}
                className={BUTTON_CLASS}
              >
                {busy === "duplicate" ? "Duplicating…" : "Duplicate"}
              </button>
              <button
                type="button"
                onClick={() => void removeLines([...checked])}
                disabled={busy !== null}
                className={DANGER_BUTTON_CLASS}
              >
                {busy === "remove" ? "Removing…" : "Remove from this schedule"}
              </button>
              <button
                type="button"
                onClick={() => setChecked(new Set())}
                className="ml-auto text-muted underline underline-offset-[3px] hover:text-ink"
              >
                Clear
              </button>
            </div>
          ) : null
        }
        // THE NIGHT'S GRAND TOTALS (Mark, 2026-09-19) — `lineTotals`, the
        // same sums each group's subtotal shows. Once any par differs from the
        // plan, the par total wears the DELTA from the plan's total to its
        // left, in the line marks' yellow fill (Mark, 2026-11-23: "Place the
        // delta between the plan and the schedule to the left of the schedule
        // total"). On ONE line: nowrap, because the first cut ("plan 572")
        // wrapped onto a second line inside the column. Grand total only;
        // group subtotals stay plain.
        totals={(shown) => {
          const cells: Record<string, ReactNode> = { item: "Total", ...lineTotals(shown) };
          const planned = planParTotal(shown);
          if (planned !== null) {
            const delta = countTotals(shown).par - planned;
            cells.par = (
              <span className="inline-flex items-center justify-end gap-1 whitespace-nowrap">
                <span
                  className="bg-mark-fill px-1 text-[11px] font-normal"
                  title={`The plan's pars come to ${planned.toLocaleString()}`}
                >
                  {formatParDelta(delta)}
                </span>
                {cells.par}
              </span>
            );
          }
          return cells;
        }}
        empty={
          needle ? (
            <p className="text-sm text-muted">No item on this schedule matches “{search.trim()}”.</p>
          ) : (
          <p className="text-sm text-muted">
            Nothing on this schedule. Add an item, or regenerate the day if the
            plans have changed.
          </p>
          )
        }
        // THE HEADING AND GROUP BY SHARE ONE LINE (Mark, 2026-09-12: move the
        // picker "to the right of the datatable title"), in the table's
        // `leading` — the heading-over-a-table convention. The caption sits
        // to the LEFT of the control, the plan record's arrangement, since a
        // caption above it would drop the picker below the heading's line.
        leading={
          <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
            <SectionHeading count={shown.length}>Items</SectionHeading>
            <div className="flex items-center gap-2">
              <span className="text-xs uppercase tracking-[0.12em] text-subtle">Group by</span>
              {/* A PICKLIST since 2026-09-19 (Mark), the list screens' Group by. */}
              <PickList
                ariaLabel="Group the items"
                variant="field"
                value={grouping}
                onPick={(v) => setGrouping(v as Grouping)}
                options={[
                  { value: "type", label: "Type" },
                  { value: "tray", label: "Tray" },
                  { value: "none", label: "None" },
                ]}
                fit
              />
            </div>
          </div>
        }
      />

    </section>
  );
}
