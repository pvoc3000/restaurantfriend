"use client";

import { InlineValue } from "@/components/catalog/InlineValue";
import { BOXED_FIELDS, READ_ONLY_VALUE } from "@/components/ui/fieldMetrics";
import { EmployeeCheckbox } from "@/components/hr/EmployeePayroll";
import { CALSAVERS_STATUSES, calsaversStatusLabel } from "@/lib/calsavers";
import { PERCENT_SCALE, percentLabel, toPercent } from "@/lib/percent";

/**
 * CalSavers on the employee (migration 236): the account status, whether
 * contributions are taken, and the rate. Under Payroll on the Employment tab,
 * after Benefits — not IN Benefits, whose rows are employer-paid entitlements
 * with an amount, a unit and shops.
 *
 * A CLIENT component because `scale` and `format` are functions, which a
 * server component cannot pass to `InlineValue`.
 */
export function EmployeeCalSavers({
  employeeId,
  status,
  eligible,
  contribution,
  editable,
}: {
  employeeId: string;
  status: string | null;
  eligible: boolean;
  /** A fraction: 0.05 is 5%. */
  contribution: number | null;
  editable: boolean;
}) {
  // The same track as the Payroll block above, so the two read as one column.
  return (
    <dl className="grid max-w-md grid-cols-[8rem_1fr] items-center gap-x-4 gap-y-2 text-sm">
      <dt className="text-subtle">Status</dt>
      <dd>
        {editable ? (
          <InlineValue
            boxed={BOXED_FIELDS}
            table="employees"
            id={employeeId}
            column="calsavers_status"
            kind="pick"
            value={status}
            options={CALSAVERS_STATUSES.map((s) => ({ value: s.value, label: s.label }))}
            ariaLabel="CalSavers status"
          />
        ) : (
          <span className={READ_ONLY_VALUE}>{calsaversStatusLabel(status) ?? "—"}</span>
        )}
      </dd>

      <dt className="text-subtle">Eligible</dt>
      <dd>
        <EmployeeCheckbox
          employeeId={employeeId}
          column="calsavers_eligible"
          value={eligible}
          editable={editable}
          onLabel="Contributions are taken"
          offLabel="Not contributing"
        />
      </dd>

      <dt className="text-subtle">Contribution</dt>
      <dd>
        {editable ? (
          <InlineValue
            boxed={BOXED_FIELDS}
            table="employees"
            id={employeeId}
            column="calsavers_contribution"
            kind="number"
            value={contribution}
            scale={PERCENT_SCALE}
            format={percentLabel}
            ariaLabel="CalSavers contribution"
          />
        ) : (
          <span className={READ_ONLY_VALUE}>
            {contribution === null ? "—" : percentLabel(toPercent(contribution))}
          </span>
        )}
      </dd>
    </dl>
  );
}
