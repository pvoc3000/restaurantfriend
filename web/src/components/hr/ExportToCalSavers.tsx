"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { createClient } from "@/lib/supabase/client";
import { Dialog, DIALOG_CANCEL_CLASS, DIALOG_COMMIT_CLASS } from "@/components/ui/Dialog";
import { employeeDetailHref, employeeName } from "@/lib/employees";
import { calsaversStatusLabel } from "@/lib/calsavers";
import { buildXlsx, XLSX_MIME } from "@/lib/xlsx";
import {
  CENSUS_GAP_LABEL,
  CENSUS_HEADER,
  CENSUS_SHEET_NAME,
  CENSUS_WIDTHS,
  censusFileName,
  censusRows,
  type CensusPerson,
  type CensusRow,
} from "@/lib/calsaversCensus";

/**
 * EXPORT TO CALSAVERS (Mark, 2026-12-22): the people CalSavers has not yet
 * heard about, as the program's own "Payroll census" upload file
 * (`lib/calsaversCensus` says who and how).
 *
 * Two steps in one dialog. First the list — who is going and what each row is
 * missing — and Download. Then, once the file is saved, the question Mark asked
 * for: set everyone in it to Invited? A download cannot tell whether the upload
 * happened, so this is ASKED, never done on its own; Not Now leaves every
 * status as it was.
 *
 * The rows are read when the dialog opens rather than carried by the list,
 * because the list does not load addresses or birthdates and has no reason to.
 */
export function ExportToCalSavers({
  today,
  children,
}: {
  /** The org's today, for the file name. */
  today: string;
  children: (open: () => void) => ReactNode;
}) {
  const router = useRouter();
  const supabase = createClient();

  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<CensusRow[] | null>(null);
  const [step, setStep] = useState<"review" | "invite" | "done">("review");
  const [failed, setFailed] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function start() {
    setOpen(true);
    setRows(null);
    setStep("review");
    setFailed(null);
    startTransition(async () => {
      const { data, error } = await supabase
        .from("employees")
        .select(
          "id, status, first_name, last_name, calsavers_status, date_of_birth, address, phone, email, gusto_id"
        )
        .in("status", ["active", "new_hire"]);
      if (error) {
        setFailed(error.message);
        return;
      }
      setRows(censusRows((data ?? []) as CensusPerson[]));
    });
  }

  function close() {
    if (pending) return;
    setOpen(false);
  }

  function download() {
    if (!rows || rows.length === 0) return;
    const bytes = buildXlsx({
      name: CENSUS_SHEET_NAME,
      header: [...CENSUS_HEADER],
      rows: rows.map((r) => r.cells),
      widths: CENSUS_WIDTHS,
    });
    const blob = new Blob([bytes as BlobPart], { type: XLSX_MIME });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = censusFileName(today);
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setStep("invite");
  }

  function markInvited() {
    if (!rows) return;
    setFailed(null);
    const ids = rows.map((r) => r.person.id);
    startTransition(async () => {
      const { data, error } = await supabase
        .from("employees")
        .update({ calsavers_status: "invited" })
        .in("id", ids)
        .select("id");
      // RLS returns no rows rather than an error when it refuses an update,
      // so the count is the check.
      if (error || (data ?? []).length !== ids.length) {
        setFailed(
          error?.message ??
            `Only ${(data ?? []).length} of ${ids.length} could be changed.`
        );
        return;
      }
      router.refresh();
      setStep("done");
    });
  }

  const count = rows?.length ?? 0;
  const people = count === 1 ? "person" : "people";

  let footer: ReactNode;
  if (step === "review") {
    footer = (
      <>
        <button type="button" onClick={close} disabled={pending} className={DIALOG_CANCEL_CLASS}>
          Cancel
        </button>
        <button
          type="button"
          onClick={download}
          disabled={pending || count === 0}
          className={DIALOG_COMMIT_CLASS}
        >
          Download
        </button>
      </>
    );
  } else if (step === "invite") {
    footer = (
      <>
        <button type="button" onClick={close} disabled={pending} className={DIALOG_CANCEL_CLASS}>
          Not Now
        </button>
        <button type="button" onClick={markInvited} disabled={pending} className={DIALOG_COMMIT_CLASS}>
          {pending ? "Saving…" : "Set to Invited"}
        </button>
      </>
    );
  } else {
    footer = (
      <button type="button" onClick={close} className={DIALOG_COMMIT_CLASS}>
        Done
      </button>
    );
  }

  return (
    <>
      {children(start)}

      {open && (
        <Dialog
          title="Export to CalSavers"
          onClose={close}
          busy={pending && step === "invite"}
          width="max-w-2xl"
          footer={footer}
        >
          {failed ? <p className="mb-4 text-sm text-accent">{failed}</p> : null}

          {rows === null ? (
            failed ? null : <p className="text-sm text-muted">Reading the roster…</p>
          ) : count === 0 ? (
            <p className="text-sm">
              Every current employee is enrolled in CalSavers, opted out, or exempt.
            </p>
          ) : step === "review" ? (
            <div className="space-y-4 text-sm">
              <p>
                {count} current {count === 1 ? "employee is" : "employees are"} not enrolled
                and {count === 1 ? "has" : "have"} not opted out.
              </p>
              <p className="border border-ink bg-mark-fill px-3 py-2">
                The app does not store social security numbers. Fill in the SSN/ITIN column
                before uploading the file to CalSavers.
              </p>
              <ul className="divide-y divide-neutral-200 border-y border-neutral-200">
                {rows.map((r) => (
                  <li key={r.person.id} className="flex items-baseline gap-3 py-1.5">
                    <Link
                      href={employeeDetailHref(r.person.id)}
                      className="underline decoration-neutral-400 underline-offset-[3px] hover:decoration-neutral-900"
                    >
                      {employeeName(r.person)}
                    </Link>
                    <span className="text-muted">
                      {calsaversStatusLabel(r.person.calsavers_status) ?? "No status"}
                    </span>
                    {r.gaps.length > 0 ? (
                      <span className="ml-auto text-accent">
                        Missing {r.gaps.map((g) => CENSUS_GAP_LABEL[g]).join(", ")}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : step === "invite" ? (
            <p className="text-sm">
              Set the CalSavers status of the {count} {people} in this file to Invited?
            </p>
          ) : (
            <p className="text-sm">
              {count} {people} set to Invited.
            </p>
          )}
        </Dialog>
      )}
    </>
  );
}
