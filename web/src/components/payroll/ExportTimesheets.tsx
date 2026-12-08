"use client";

import type { ReactNode } from "react";
import type { ActionMenuItem } from "@/components/ui/ActionMenu";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { createClient } from "@/lib/supabase/client";
import { Dialog, DIALOG_CANCEL_CLASS, DIALOG_COMMIT_CLASS } from "@/components/ui/Dialog";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { requestShiftFocus } from "@/lib/shiftFocus";
import { PRIMARY_BUTTON_CLASS } from "@/components/ui/buttons";
import { confirmDialog } from "@/lib/confirm";
import { InlineValue } from "@/components/catalog/InlineValue";
import { READ_ONLY_VALUE } from "@/components/ui/fieldMetrics";
import {
  buildExportRows,
  exportFileName,
  exportReadiness,
  toCsv,
  GUSTO_COLUMNS,
  type ExportEmployee,
  type ExportShift,
} from "@/lib/gustoExport";
import { totalByBenefit, type BenefitAccrual, type PayrollBenefit } from "@/lib/payrollBenefits";
import type { DayPool, WorkdayFinding, WorksheetEmployee } from "@/lib/payrollWorksheet";
import {
  daysBetween,
  formatPeriodRange,
  isPayPeriodEditable,
  type PayPeriodStatus,
} from "@/lib/payPeriods";
import { PayPeriodActions } from "./PayPeriodActions";
import { PayrollWorksheet } from "./PayrollWorksheet";
import { SyncFromSquare } from "@/components/sales/SyncFromSquare";
import { StatusChip } from "./PayPeriodStatusChip";

/**
 * What the export needs, plus the two fields the FREEZE needs. Kept here rather
 * than pushed into `ExportShift`: `lib/gustoExport` has no business knowing
 * about timesheet ids or frozen tip hours, and widening its type to carry them
 * would let a future column leak into the file by accident.
 */
type FreezeShift = ExportShift & { id: string; tip_hours: number | null };

/** The fortnight itself. Was the shape of `/pay-periods/[id]`'s own query. */
export type PayPeriodRecord = {
  id: string;
  legacy_id: string | null;
  start_date: string;
  end_date: string;
  status: PayPeriodStatus;
  notes: string | null;
  exported_at: string | null;
  closed_at: string | null;
  reopened_at: string | null;
  reopen_reason: string | null;
};

const BUTTON =
  "inline-flex h-9 shrink-0 items-center whitespace-nowrap mac-control border border-ink bg-white px-4 text-[12px] font-semibold uppercase tracking-[0.06em] text-ink transition-colors hover:bg-ink hover:text-white disabled:opacity-35";

/** A timestamptz as a readable local moment, or an em dash. */
function stamp(value: string | null, timeZone: string): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-US", {
    timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  });
}

/**
 * Running payroll for a fortnight: the period's own record, the worksheet, the
 * file, and the freeze that follows it.
 *
 * A PANEL, not a screen (Mark, 2026-08-06). This was `/pay-periods/[id]`, and
 * the pay-period LIST beside it — two screens for one fortnightly task, which
 * you reached by leaving the shifts you were working on. But the 2026-08-05
 * rework had already moved every DECISION onto the timesheet row, so what was
 * left here decides nothing: it states the period, steps it along the ladder,
 * rolls the shifts up, and produces the file. That is a ROUTINE you open, do,
 * and close — so it opens over the shifts instead of replacing them, and the
 * period `PickList` on the bar behind it is what the list used to be for.
 *
 * Export Timesheets and Close Pay Period are TWO ACTS, side by side in the
 * footer, and each MOVES THE STATUS (Mark, 2026-09-29). Whichever is next is
 * the primary.
 *
 * THE LOCK IS AT CLOSE, NOT AT EXPORT (Mark, 2026-10-13, migration 202:
 * "Payroll should be editable until it is final/closed/complete"). Export used
 * to snapshot every tip allocation and benefit accrual and make the period
 * read-only — but the file is checked against Gusto AFTER it is exported, which
 * is exactly when a correction is found, and getting back in meant a Reopen
 * with a reason. Now EXPORT downloads the file and marks the period exported,
 * as often as you like, and everything stays editable. CLOSE takes the
 * snapshot and sets `closed` in one transaction (`close_pay_period`).
 *
 * Decision 10 is why the snapshot exists at all: someone correcting a person's
 * entitlement in March must not silently re-derive a February allocation that
 * disagrees with money already paid. Money is paid when payroll runs, which is
 * what `closed` means. Until then everything in here is derived on each open.
 *
 * Finalize is BLACK, where on the old screen it was white. That is the rule
 * applying rather than bending: a panel exists to produce one outcome, so its
 * footer is a two-weight decision — `DIALOG_COMMIT_CLASS` beside a text Close —
 * which is exactly the case CLAUDE.md carves out. The same button on a screen
 * full of peers was correctly white.
 *
 * Nothing is rendered until it is opened. Every block in here is a client
 * component fed plain data, so a fortnight you never export costs the markup of
 * one button.
 */
export function ExportTimesheets({
  period,
  canWrite,
  canReopen,
  timeZone,
  today,
  weeks,
  orgName,
  worksheetError,
  rollup,
  findings,
  pools,
  shifts,
  employees,
  premiumHours,
  benefits,
  accruals,
  earnings,
  caveatInputs,
  children,
}: {
  period: PayPeriodRecord;
  canWrite: boolean;
  /** The owner alone may reopen a closed period — `canReopenPayPeriod`. */
  canReopen: boolean;
  timeZone: string;
  /** The org's calendar day — the tip sync never asks Square for tomorrow. */
  today: string;
  /** The workweeks this period spans — stated because overtime is per WEEK. */
  weeks: string[];
  orgName: string;
  /** Already worded by the server, migration hint included, or null. */
  worksheetError: string | null;
  rollup: WorksheetEmployee[];
  findings: WorkdayFinding[];
  pools: DayPool[];
  shifts: FreezeShift[];
  employees: ExportEmployee[];
  /** Employee id → premium HOURS owed (decision = 'owed'). */
  premiumHours: [string, number][];
  /** The active benefit catalog, for the summary line's names. */
  benefits: PayrollBenefit[];
  /** Every accrual in the period — what closing snapshots. */
  accruals: BenefitAccrual[];
  /** Employee id → Gusto column → dollars. Entries, not a Map: this crosses the
   *  server→client boundary, same as `premiumHours`. */
  earnings: [string, Record<string, number>][];
  caveatInputs: {
    shiftsWithoutClockOut: number;
    undecidedBreakFindings: number;
    poolsWithoutFigure: number;
    overtimeNeedingReview: number;
    unknownEarningColumns: { name: string; column: string; dollars: number }[];
    homebaseShiftsWithoutRate: number;
  };
  /** Hand this component's rows to an `ActionMenu` instead of drawing a
   *  button — `OrderCommandMenu`'s arrangement, so the dialog, its writes and
   *  its confirms stay here and only the command's PLACE moves. Review and
   *  Export come back SEPARATELY because they sit in different groups of the
   *  menu: Review with the period, Export with the shifts. */
  children?: (review: ActionMenuItem[], exportRows: ActionMenuItem[]) => ReactNode;
}) {
  const router = useRouter();
  const supabase = createClient();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState<string | null>(null);

  const premiums = useMemo(() => new Map(premiumHours), [premiumHours]);
  const earningsMap = useMemo(() => new Map(earnings), [earnings]);

  /**
   * The tip allocations, computed from the pools — the same `allocateTips` the
   * worksheet shows, so the file and the screen can never disagree. On a
   * closed period every input is locked, so this reproduces the snapshot.
   */
  const allocationById = useMemo(() => {
    const out = new Map<string, number>();
    for (const p of pools) {
      if (!p.result) continue;
      for (const a of p.result.allocations) out.set(a.id, a.cents / 100);
    }
    return out;
  }, [pools]);

  const rows = useMemo(
    () =>
      buildExportRows(
        shifts.map((s) => ({ ...s, tip_allocation: allocationById.get(s.id) ?? s.tip_allocation })),
        employees,
        premiums,
        earningsMap
      ),
    [shifts, employees, premiums, earningsMap, allocationById]
  );

  const caveats = useMemo(
    () => exportReadiness({ rows, employees, ...caveatInputs }),
    [rows, employees, caveatInputs]
  );

  const csv = useMemo(() => toCsv(rows), [rows]);
  const people = new Set(rows.map((r) => r.employee_id)).size;
  const totalTips = rows.reduce((n, r) => n + (r.paycheck_tips ?? 0), 0);
  const totalPremium = rows.reduce((n, r) => n + r.missed_break_hours, 0);

  /** Per benefit, but only the ones that came to anything — a nil benefit on the
   *  summary line is a figure you have to read to learn it says nothing. */
  const benefitTotals = useMemo(() => {
    const totals = totalByBenefit(accruals);
    return benefits
      .map((b) => ({ name: b.name, dollars: totals.get(b.id) ?? 0 }))
      .filter((b) => b.dollars > 0);
  }, [benefits, accruals]);

  function download() {
    // A blob and an anchor, not a route: the file is already built in the
    // browser and a round trip would only give it a second chance to differ
    // from what's on screen.
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = exportFileName(orgName, period.start_date);
    a.click();
    URL.revokeObjectURL(url);
  }

  const closed = period.status === "closed";

  /**
   * EXPORTING MARKS THE PERIOD EXPORTED AND LOCKS NOTHING (Mark, 2026-09-29:
   * "The status should be changed to 'Exported' when I export time sheets";
   * 2026-10-13: it must not also make the period read-only). The download
   * comes FIRST, inside the click: Safari may refuse one started after an
   * await, as no longer the user's gesture. Every export restamps
   * `exported_at`, so the Status section says when the file was last taken.
   * A closed period is a plain download.
   */
  function exportTimesheets() {
    setFailed(null);
    download();
    if (closed || !canWrite) return;
    startTransition(async () => {
      const { data, error } = await supabase
        .from("pay_periods")
        .update({ status: "exported", exported_at: new Date().toISOString() })
        .eq("id", period.id)
        .select("id");
      if (error || !data || data.length === 0) {
        setFailed(
          `The file downloaded, but the period was not marked exported${error ? `: ${error.message}` : "."}`
        );
        // The failure is drawn inside the panel, so an export taken from the
        // Actions menu opens it to say so rather than failing out of sight.
        setOpen(true);
        return;
      }
      // STAY: Close Pay Period, now the primary, is the next act, taken once
      // Gusto has the file.
      router.refresh();
    });
  }

  /**
   * CLOSE IS WHERE THE PERIOD LOCKS (migration 202). It snapshots every tip
   * allocation and benefit accrual and sets `closed` — "payroll ran" — in one
   * transaction, from wherever the period is (Mark, 2026-09-29: "even if the
   * timesheets [weren't] exported … if they insist we should allow it").
   * Never exported, it says so first. What is still unresolved is named here,
   * because this is the last moment it can be fixed without the owner.
   */
  async function closePeriod() {
    const unresolved =
      caveats.length > 0 ? `\n\nStill unresolved:\n${caveats.map((c) => c.detail).join("\n")}` : "";
    const final =
      "Closing locks every tip allocation and benefit accrual and makes the timesheets read-only. Only the owner can reopen a closed period.";
    const ok = await confirmDialog(
      period.exported_at
        ? {
            title: "Close this pay period?",
            body: `Payroll ran. ${final}${unresolved}`,
            confirmLabel: "Close Pay Period",
          }
        : {
            title: "Close without exporting?",
            body: `These timesheets haven't been exported, so no file was produced.\n\n${final}${unresolved}`,
            confirmLabel: "Close Anyway",
            tone: "danger",
          }
    );
    if (!ok) return;
    setFailed(null);
    startTransition(async () => {
      // The allocations, in the shape close_pay_period validates. EVERY
      // timesheet in the period must be covered or it refuses — which is what
      // stops a stale browser tab closing a pay period it only half knows.
      const allocations = shifts.map((s) => ({
        timesheet_id: s.id,
        tip_hours: s.tip_hours ?? 0,
        tip_allocation: allocationById.get(s.id) ?? 0,
      }));
      const poolPayload = pools
        .filter((p) => p.poolId && p.result)
        .map((p) => ({
          tip_pool_id: p.poolId,
          tip_rate_millicents: p.result!.rateMillicents,
          residual_cents: p.result!.residualCents,
        }));

      const { error } = await supabase.rpc("close_pay_period", {
        p_period_id: period.id,
        p_allocations: allocations,
        p_pools: poolPayload,
        // SPARSE by construction — most shifts accrue nothing — which is why
        // the function checks that every row it was given landed rather than
        // that every timesheet is covered, the way the allocations are.
        p_benefits: accruals.map((a) => ({
          timesheet_id: a.timesheet_id,
          benefit_id: a.benefit_id,
          amount: a.amount,
        })),
      });

      if (error) {
        setFailed(`The pay period was not closed: ${error.message}`);
        return;
      }
      setOpen(false);
      router.refresh();
    });
  }

  // Decision 8 is the module's single read-only rule, and the period's own dates
  // and note are part of the record it describes.
  const editable = canWrite && isPayPeriodEditable(period.status);

  return (
    <>
      {/* BLACK ONCE THERE ARE SHIFTS TO CLOSE (Mark, 2026-08-22). The screen
          has one obvious next act and which one it is depends on the period: an
          empty fortnight wants Import timesheets, a full one wants this. That
          is exactly what `PRIMARY_BUTTON_CLASS` is for — "only ever right
          CONDITIONALLY" — rather than a standing primary, which this app does
          not have. The two never both fill, so the row still says one thing. */}
      {/* IN THE MENU (2026-09-12) — pass `children` and this hands back
          its row instead of drawing a button; the dialog below is
          unchanged and still belongs to this component. */}
      {/* EXPORT TIMESHEETS IS A MENU ROW TOO, and REVIEW names the panel
          (Mark, 2026-12-08). The panel is where the period is READ — worksheet,
          caveats, status — and Close is only one of its two buttons, so
          "Close Pay Period…" promised an act the row doesn't take. Export from
          the menu is the panel's own Export button: it downloads inside the
          click (`ActionMenu` runs `onSelect` in the same gesture, which Safari
          needs) and marks the period exported. It skips the panel's caveat
          list, which is advisory and never blocked an export; Review Pay Period
          is in the menu's period group for anyone who wants to read them first. Hidden when the
          worksheet failed to build, exactly as the panel's button is. */}
      {children ? (
        children(
          [
            {
              label: "Review Pay Period…",
              onSelect: () => setOpen(true),
            },
          ],
          worksheetError
            ? []
            : [
                {
                  label: "Export Timesheets",
                  onSelect: exportTimesheets,
                  disabled: pending,
                },
              ]
        )
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={shifts.length > 0 ? PRIMARY_BUTTON_CLASS : BUTTON}
        >
          Review pay period…
        </button>
      )}

      {open && (
        <Dialog
          title={`Review pay period · ${formatPeriodRange(period)}`}
          onClose={() => !pending && setOpen(false)}
          busy={pending}
          width="max-w-5xl"
          // A DEFINITE height, not the 85vh cap: the worksheet's table alone is
          // taller than the panel, so there is no shrink-wrapping to do and a
          // cap would only make the box jump as you change view. The PO email
          // compose's precedent.
          height="h-[88vh]"
          footer={
            <>
              <button
                type="button"
                onClick={() => setOpen(false)}
                disabled={pending}
                className={DIALOG_CANCEL_CLASS}
              >
                Close
              </button>
              {/* SIDE BY SIDE, AND THE NEXT ACT IS THE PRIMARY (Mark,
                  2026-09-29): Export until the period is exported, then
                  Close — with Export still there to take the file again. A
                  closed period keeps only the download. */}
              {!worksheetError && (
                <button
                  type="button"
                  onClick={exportTimesheets}
                  disabled={pending}
                  className={
                    canWrite && !closed && period.status !== "exported" ? DIALOG_COMMIT_CLASS : BUTTON
                  }
                  // UPLOAD IT AS DOWNLOADED (Mark, 2026-08-23, on seeing an id
                  // render as 1.8E+54). The FILE is right — Gusto's own import
                  // template writes `018e53` and `060f28` bare, unquoted and
                  // with no `="…"` prefix, and this produces byte-identical
                  // output. A spreadsheet is what turns `018e53` into
                  // scientific notation, and only on the way IN.
                  //
                  // So the hazard is not the export, it is opening the file to
                  // look at it and saving it again — which would send Gusto an
                  // id that no longer exists. Said here, on the control that
                  // produces it, because there is nothing to fix in the file
                  // and a fixture already stops anyone "fixing" it.
                  title="Upload this to Gusto as downloaded. Opening it in a spreadsheet can turn an employee id like 018e53 into 1.8E+54 — don't open and re-save it."
                >
                  Export Timesheets
                </button>
              )}
              {canWrite && !closed && (
                <button
                  type="button"
                  onClick={() => void closePeriod()}
                  disabled={pending}
                  className={period.status === "exported" ? DIALOG_COMMIT_CLASS : BUTTON}
                >
                  Close Pay Period
                </button>
              )}
            </>
          }
        >
          <div className="space-y-10">
            {/* ---- what this period is ----------------------------------- */}
            <dl className="grid max-w-lg grid-cols-[8rem_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="py-0.5 text-subtle">Starts</dt>
              <dd>
                {editable ? (
                  <InlineValue
                    table="pay_periods"
                    id={period.id}
                    column="start_date"
                    kind="date"
                    value={period.start_date}
                    nullable={false}
                  />
                ) : (
                  <span className={READ_ONLY_VALUE}>{period.start_date}</span>
                )}
              </dd>

              <dt className="py-0.5 text-subtle">Ends</dt>
              <dd>
                {editable ? (
                  <InlineValue
                    table="pay_periods"
                    id={period.id}
                    column="end_date"
                    kind="date"
                    value={period.end_date}
                    nullable={false}
                  />
                ) : (
                  <span className={READ_ONLY_VALUE}>{period.end_date}</span>
                )}
              </dd>

              <dt className="py-0.5 text-subtle">Length</dt>
              <dd className={READ_ONLY_VALUE}>
                {daysBetween(period.start_date, period.end_date)} days
              </dd>

              <dt className="py-0.5 text-subtle">Workweeks</dt>
              <dd className={READ_ONLY_VALUE}>
                {weeks.join(" · ")}
                <span className="block text-[13px] text-muted">
                  Overtime over 40 hours and the seventh-day rule are per
                  workweek, not per period.
                </span>
              </dd>

              <dt className="py-0.5 text-subtle">Note</dt>
              <dd>
                {editable ? (
                  <InlineValue
                    table="pay_periods"
                    id={period.id}
                    column="notes"
                    value={period.notes}
                    placeholder="—"
                  />
                ) : (
                  <span className={READ_ONLY_VALUE}>{period.notes ?? "—"}</span>
                )}
              </dd>

              {period.legacy_id && (
                <>
                  <dt className="py-0.5 text-subtle">FileMaker</dt>
                  <dd className={READ_ONLY_VALUE}>#{period.legacy_id}</dd>
                </>
              )}
            </dl>

            {/* ---- where it is on the ladder ----------------------------- */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <SectionHeading>Status</SectionHeading>
                <StatusChip status={period.status} />
              </div>

              <PayPeriodActions
                id={period.id}
                status={period.status}
                legacyId={period.legacy_id}
                canWrite={canWrite}
                canReopen={canReopen}
              />

              <dl className="grid max-w-lg grid-cols-[8rem_1fr] gap-x-4 gap-y-1 text-sm">
                <dt className="py-0.5 text-subtle">Exported</dt>
                <dd className={READ_ONLY_VALUE}>{stamp(period.exported_at, timeZone)}</dd>
                <dt className="py-0.5 text-subtle">Closed</dt>
                <dd className={READ_ONLY_VALUE}>{stamp(period.closed_at, timeZone)}</dd>
                {period.reopened_at && (
                  <>
                    <dt className="py-0.5 text-subtle">Reopened</dt>
                    <dd className={READ_ONLY_VALUE}>
                      {stamp(period.reopened_at, timeZone)}
                      {period.reopen_reason && (
                        <span className="block text-[13px] text-muted">
                          {period.reopen_reason}
                        </span>
                      )}
                    </dd>
                  </>
                )}
              </dl>
            </section>

            {/* ---- the worksheet ----------------------------------------- */}
            {worksheetError ? (
              <section className="space-y-4">
                <SectionHeading>Payroll worksheet</SectionHeading>
                <p className="max-w-[72ch] border border-accent px-4 py-3 text-sm text-accent">
                  {worksheetError}
                </p>
              </section>
            ) : (
              <PayrollWorksheet
                employees={rollup}
                findings={findings}
                pools={pools}
                // CLOSE, THEN ASK. The panel sits over the shift list, so
                // leaving it up would hand you a row you cannot see; and the
                // list is a sibling under a server component, which is why this
                // goes through a store rather than a prop (see lib/shiftFocus).
                onOpenShift={(employeeId, workday) => {
                  setOpen(false);
                  requestShiftFocus(employeeId, workday);
                }}
              />
            )}

            {/* ---- the file ---------------------------------------------- */}
            {!worksheetError && (
              <section className="space-y-4">
                <SectionHeading>Payroll export</SectionHeading>

                <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-y border-hairline py-2 text-sm">
                  <span className="text-muted">
                    {rows.length} rows · {people} {people === 1 ? "person" : "people"}
                  </span>
                  <span>
                    Tips <strong className="tabular-nums">${totalTips.toFixed(2)}</strong>
                  </span>
                  <span>
                    Premium <strong className="tabular-nums">{totalPremium.toFixed(2)}</strong> hrs
                  </span>
                  {/* One per benefit that came to something. This is the figure
                      that has to match the Gusto file's own column, on the last
                      screen before the file leaves — which is the only place
                      anyone would catch it. */}
                  {benefitTotals.map((b) => (
                    <span key={b.name}>
                      {b.name} <strong className="tabular-nums">${b.dollars.toFixed(2)}</strong>
                    </span>
                  ))}
                  {/* Said here because this is the last thing before the file
                      leaves. */}
                  <span className="text-[12px] text-muted">
                    Sick hours are not in this file — Gusto already pays them.
                  </span>
                </div>

                {/* TIPS COME FROM SQUARE, AND ONLY FOR DAYS AN OPEN PERIOD
                    COVERS (064), so a sync taken before this period existed
                    skipped them (Mark, 2026-09-29). Migration 151 now fills
                    them when the period is created; this pulls the period
                    again — for a day synced before closing time, or a tip that
                    settled late — right where a missing figure is reported. */}
                {!closed && canWrite && (
                  <div className="flex justify-end">
                    <SyncFromSquare
                      today={today}
                      range={{ from: period.start_date, to: period.end_date }}
                    />
                  </div>
                )}

                {closed && (
                  <p className="max-w-[72ch] border border-ink bg-go px-4 py-3 text-sm text-ink">
                    This period is closed. Its tip allocations and benefit
                    accruals are locked, so the numbers here are the ones it
                    was closed with — not a fresh derivation that might have
                    drifted.
                  </p>
                )}

                <details className="border border-hairline">
                  <summary className="cursor-pointer px-4 py-2 text-sm">
                    Preview the first rows
                  </summary>
                  <div className="overflow-x-auto border-t border-hairline">
                    <table className="w-full text-[13px]">
                      <thead>
                        <tr className="border-b border-ink text-left">
                          {["Name", "Title", "Payroll ID", "Reg", "OT", "Dbl", "Premium hrs", "Tips"].map(
                            (h) => (
                              <th
                                key={h}
                                className="px-3 py-2 font-semibold uppercase tracking-[0.06em]"
                              >
                                {h}
                              </th>
                            )
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.slice(0, 12).map((r, i) => (
                          <tr key={`${r.employee_id}-${r.title}-${i}`} className="hover:bg-neutral-50">
                            <td className="px-3 py-1.5">
                              {r.last_name}, {r.first_name}
                            </td>
                            <td className="px-3 py-1.5">
                              {r.title}
                              {r.title.trim() === "(Primary)" && (
                                <span className="ml-1 bg-mark-fill px-1">no job title</span>
                              )}
                            </td>
                            <td className="px-3 py-1.5">
                              {r.gusto_employee_id || (
                                <span className="bg-mark-fill px-1">none</span>
                              )}
                            </td>
                            <td className="px-3 py-1.5 tabular-nums">{r.regular_hours.toFixed(2)}</td>
                            <td className="px-3 py-1.5 tabular-nums">{r.overtime_hours.toFixed(2)}</td>
                            <td className="px-3 py-1.5 tabular-nums">
                              {r.double_overtime_hours.toFixed(2)}
                            </td>
                            <td className="px-3 py-1.5 tabular-nums">
                              {r.missed_break_hours ? r.missed_break_hours.toFixed(2) : "—"}
                            </td>
                            <td className="px-3 py-1.5 tabular-nums">
                              {r.paycheck_tips === null ? "—" : `$${r.paycheck_tips.toFixed(2)}`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {rows.length > 12 && (
                      <p className="px-3 py-2 text-[13px] text-muted">
                        …and {rows.length - 12} more. Export the timesheets to see them all.
                      </p>
                    )}
                  </div>
                </details>

                {caveats.length > 0 && (
                  <div className="max-w-[80ch] space-y-1 border border-ink bg-mark-fill px-4 py-3 text-sm text-ink">
                    <p className="font-semibold">Unresolved in this period:</p>
                    {caveats.map((c) => (
                      <p key={c.code}>{c.detail}</p>
                    ))}
                    <p className="text-[13px]">
                      None of this blocks the export or the close. Gate it on a complete set
                      and the period with one missing clock-out never exports,
                      which is how a status stops meaning anything.
                    </p>
                  </div>
                )}

                <p className="max-w-[80ch] text-sm text-muted">
                  Exporting marks the period exported and locks nothing: correct
                  what Gusto turns up and export again as often as you like.
                  Closing marks it closed — payroll ran — and locks the tip
                  allocations and benefit accruals.
                </p>

                <p className="max-w-[80ch] text-[13px] text-muted">
                  The file is {GUSTO_COLUMNS.length} columns: one row per person
                  per pay rate — titled with the Homebase role worked most at
                  that rate — one of them marked <code>(Primary)</code>, and
                  every earning — tips and premium hours — on that row only.
                </p>
              </section>
            )}

            {failed && (
              <p className="border border-accent px-4 py-3 text-sm text-accent">{failed}</p>
            )}
          </div>
        </Dialog>
      )}

    </>
  );
}
