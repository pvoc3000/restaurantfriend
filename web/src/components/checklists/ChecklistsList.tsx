"use client";

import { useMemo, useState } from "react";
import { PageHeading } from "@/components/ui/PageHeading";
import Link from "next/link";
import { DataTable, type DataColumn } from "@/components/catalog/DataTable";
import { PickList } from "@/components/ui/PickList";
import { ControlField } from "@/components/ui/ControlField";
import { TextInput } from "@/components/ui/TextInput";
import { SearchGlyph } from "@/components/ui/SearchGlyph";
import { SHIFT_SLOT_LABEL } from "@/lib/employeeEvents";
import { CHECKLIST_KIND_LABEL, type ChecklistKind } from "@/lib/checklists";
import { PAUSED } from "@/components/ui/FilterMenus";
import { FilterToggle } from "@/components/ui/FilterToggle";

const WIDTHS_KEY = "rf.checklists.columnWidths.v1";

export type RunRow = {
  id: string;
  kind: ChecklistKind;
  title: string;
  business_date: string;
  shift: string | null;
  status: "open" | "submitted";
  item_count: number;
  done_count: number;
  issue_count: number;
  in_shift_report: boolean;
};

export type StartableTemplate = {
  id: string;
  name: string;
  kind: ChecklistKind;
  shifts: string[] | null;
  asked_today: boolean;
  already_run_today: boolean;
};

/**
 * The walks.
 *
 * It renders NO create command of its own (Mark, 2026-08-30): both callers —
 * `/checklists` and `/inspection-logs` — put Start a walk beside their own
 * heading, which is where this app keeps a screen's commands. Passing one in
 * would have been a slot nobody needs; the caller already owns that row.
 */
export function ChecklistsList({
  rows,
  startable,
  locationCode,
  heading,
}: {
  rows: RunRow[];
  startable: StartableTemplate[];
  locationCode: string;
  /**
   * The page heading, when this list IS the page — `/inspection-logs`. On
   * `/checklists` the heading sits above the view tabs, so the screen owns it
   * and this is left off.
   */
  heading?: { title: string; code: string; noun: string };
}) {
  const [tier, setTier] = useState<"open" | "all">("open");
  const [filtersOff, setFiltersOff] = useState(false);
  const [search, setSearch] = useState("");

  // The search reads what each row SHOWS — name, kind, shift and date — so a
  // supervisor can type "closing" or "10-14" and find it. The Show counts
  // describe the SEARCHED set, the templates list's rule.
  const searched = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      [
        r.title,
        CHECKLIST_KIND_LABEL[r.kind],
        r.shift ? (SHIFT_SLOT_LABEL[r.shift as never] ?? r.shift) : "",
        r.business_date,
      ].some((v) => v.toLowerCase().includes(q)),
    );
  }, [rows, search]);

  // THE FILTER TOGGLE (`ui/FilterToggle`): the search always refines, and the
  // toggle sets Show aside. Idle at All — nothing to switch off.
  const filtersIdle = tier === "all";
  const off = filtersOff && !filtersIdle;
  const shown = useMemo(
    () => (tier === "open" && !off ? searched.filter((r) => r.status === "open") : searched),
    [searched, tier, off],
  );

  // What today is asked for and has NOT been walked. Stated as a sentence
  // rather than as an empty row, because "nobody has walked the closing list"
  // and "there is no closing list" are different facts and a missing row says
  // neither.
  const outstanding = startable.filter((t) => t.asked_today && !t.already_run_today);

  const columns: DataColumn<RunRow>[] = [
    {
      key: "business_date",
      label: "Date",
      width: 130,
      sortValue: (r) => r.business_date,
      render: (r) => <span className="tabular-nums">{r.business_date}</span>,
    },
    {
      key: "title",
      // NOT "Walk". That word was one this module invented and Mark took it out
      // of every visible string on 2026-08-30; this column header survived the
      // sweep. "Name" rather than "Checklist", because /inspection-logs renders
      // the same table and the Kind column beside it already says which.
      label: "Name",
      width: 320,
      pinned: true,
      sortValue: (r) => r.title,
      render: (r) => (
        <Link href={`/checklists/${r.id}`} className="font-medium hover:underline">
          {r.title}
        </Link>
      ),
    },
    {
      key: "kind",
      label: "Kind",
      width: 130,
      hideWhenCompact: true,
      sortValue: (r) => r.kind,
      render: (r) => CHECKLIST_KIND_LABEL[r.kind],
    },
    {
      key: "shift",
      label: "Shift",
      width: 120,
      sortValue: (r) => r.shift ?? "",
      render: (r) =>
        r.shift ? (SHIFT_SLOT_LABEL[r.shift as never] ?? r.shift) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      key: "progress",
      label: "Progress",
      width: 140,
      align: "right",
      sortValue: (r) => (r.item_count ? r.done_count / r.item_count : 0),
      render: (r) => (
        <span className="tabular-nums">
          {r.done_count} of {r.item_count}
        </span>
      ),
    },
    {
      key: "issue_count",
      label: "Issues",
      width: 100,
      align: "right",
      sortValue: (r) => r.issue_count,
      // Red, because an issue IS something wrong — which is the one thing the
      // accent is reserved for. The count is silent at zero rather than
      // rendering a nought, so the eye lands only where there is something.
      render: (r) =>
        r.issue_count > 0 ? (
          <span className="bg-accent px-1 tabular-nums text-white">{r.issue_count}</span>
        ) : (
          <span className="text-faint">—</span>
        ),
    },
    {
      key: "status",
      label: "Status",
      width: 130,
      sortValue: (r) => r.status,
      render: (r) =>
        r.status === "open" ? (
          <Link href={`/checklists/${r.id}/run`} className="underline">
            Continue
          </Link>
        ) : (
          <span className="text-muted">Finished</span>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      {heading ? (
        <PageHeading
          title={heading.title}
          code={heading.code}
          visible={shown.length}
          total={rows.length}
          noun={heading.noun}
        />
      ) : null}

      <div className="flex flex-wrap items-end gap-4">
        <TextInput
          value={search}
          onValueChange={setSearch}
          aria-label="Search checklists"
          clearLabel="Clear the search"
          search
          icon={<SearchGlyph />}
        />
        {/* The filter toggle, flush against the search box and Show (`-ml-4`
            takes back the row's gap). */}
        <div className="-ml-4 flex items-end">
          <FilterToggle
            on={!filtersOff}
            idle={filtersIdle}
            onToggle={() => setFiltersOff((v) => !v)}
          />
          <div className={off ? PAUSED : undefined}>
            <ControlField label="Show">
              <PickList
                ariaLabel="Which ones"
                variant="field"
                value={tier}
                options={[
                  {
                    value: "open",
                    label: "Unfinished",
                    hint: String(searched.filter((r) => r.status === "open").length),
                  },
                  { value: "all", label: "All", hint: String(searched.length) },
                ]}
                repick
                onPick={(v) => {
                  // Choosing a filter is asking for it: the filters come back on.
                  setTier(v as typeof tier);
                  setFiltersOff(false);
                }}
                fit
              />
            </ControlField>
          </div>
        </div>
      </div>

      {outstanding.length > 0 && (
        <section className="mt-8 border-2 border-hairline p-3">
          <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
            Asked for today — not started
          </h2>
          <ul className="space-y-1 text-sm">
            {outstanding.map((t) => (
              <li key={t.id}>
                <span className="bg-mark-fill px-1">{t.name}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <DataTable
        rows={shown}
        columns={columns}
        rowKey={(r) => r.id}
        compactBelow={1280}
        storageKey={WIDTHS_KEY}
        columnChooser
        defaultSort={{ key: "business_date", dir: "desc" }}
        // Bands sort by the ISO DATE underneath, never by a friendly label —
        // the bug 044 found in `BatchLogsIndex`, where a week read Mon 8/3 →
        // Thu 8/6 → Tue 8/4 because the string sorted alphabetically.
        group={{ label: (r) => r.business_date, sortKey: "business_date" }}
        empty={
          <p className="max-w-[72ch] text-sm text-muted">
            {search.trim()
              ? "No checklists match the search."
              : tier === "open" && !off
              ? "Nothing unfinished at " + locationCode + "."
              : `Nothing recorded at ${locationCode} in this window.`}
          </p>
        }
      />
    </div>
  );
}
