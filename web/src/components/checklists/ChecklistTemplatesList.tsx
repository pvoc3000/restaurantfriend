"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { DataTable, type DataColumn } from "@/components/catalog/DataTable";
import { ActiveToggle } from "@/components/catalog/ActiveToggle";
import { PickList } from "@/components/ui/PickList";
import { ControlField } from "@/components/ui/ControlField";
import { TextInput } from "@/components/ui/TextInput";
import { SearchGlyph } from "@/components/ui/SearchGlyph";
import { SHIFT_SLOT_LABEL } from "@/lib/employeeEvents";
import {
  CHECKLIST_KIND_LABEL,
  shiftSetLabel,
  weekdaySetLabel,
  type ChecklistKind,
} from "@/lib/checklists";
import { PAUSED } from "@/components/ui/FilterMenus";
import { FilterToggle } from "@/components/ui/FilterToggle";

const WIDTHS_KEY = "rf.checklistTemplates.columnWidths.v1";

export type TemplateRow = {
  id: string;
  kind: ChecklistKind;
  name: string;
  weekdays: number[] | null;
  shifts: string[] | null;
  is_active: boolean;
  notes: string | null;
  item_count: number;
};

const KINDS: ChecklistKind[] = ["checklist", "walkthrough", "inspection"];

/**
 * The templates.
 *
 * ONE dimension — kind — so it is a single captioned `PickList` (a `TabPicker`
 * until 2026-09-10) and not `ui/FilterMenus`, which is for three or more ANDed
 * together. The counts ride as hints and describe the SEARCHED set, so
 * searching narrows them rather than leaving them claiming a total the table
 * isn't showing.
 *
 * Local state rather than the URL: this is one small list read in one sitting,
 * and unlike `/items` there is no detail round trip deep enough to lose.
 */
export function ChecklistTemplatesList({
  rows,
  locationCode,
  editable,
}: {
  rows: TemplateRow[];
  locationCode: string;
  editable: boolean;
}) {
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<ChecklistKind | "all">("all");
  const [filtersOff, setFiltersOff] = useState(false);

  const searched = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        (r.notes ?? "").toLowerCase().includes(q),
    );
  }, [rows, search]);

  // THE FILTER TOGGLE (`ui/FilterToggle`): the search always refines, and the
  // toggle sets Kind aside. Idle at All — nothing to switch off.
  const filtersIdle = kind === "all";
  const off = filtersOff && !filtersIdle;
  const shown = useMemo(
    () => (kind === "all" || off ? searched : searched.filter((r) => r.kind === kind)),
    [searched, kind, off],
  );

  const columns: DataColumn<TemplateRow>[] = [
    {
      key: "is_active",
      label: "Active",
      width: 90,
      // The Active toggle leads every catalog table in this app.
      // No `disabled` on this control by design: below purchaser+ the row
      // renders the WORD instead, so nobody is offered a write RLS would
      // silently swallow (076 changes 0 rows and returns no error).
      render: (r) =>
        editable ? (
          <ActiveToggle
            table="checklist_templates"
            id={r.id}
            active={r.is_active}
            control="switch"
          />
        ) : (
          <span className="text-muted">{r.is_active ? "Active" : "Inactive"}</span>
        ),
      sortValue: (r) => (r.is_active ? 0 : 1),
    },
    {
      key: "name",
      label: "Name",
      width: 340,
      pinned: true,
      sortValue: (r) => r.name,
      render: (r) => (
        <Link href={`/checklist-templates/${r.id}`} className="font-medium hover:underline">
          {r.name}
        </Link>
      ),
    },
    {
      key: "kind",
      label: "Kind",
      width: 140,
      sortValue: (r) => r.kind,
      render: (r) => CHECKLIST_KIND_LABEL[r.kind],
    },
    {
      key: "item_count",
      label: "Items",
      width: 90,
      align: "right",
      sortValue: (r) => r.item_count,
      render: (r) => <span className="tabular-nums">{r.item_count}</span>,
    },
    {
      key: "weekdays",
      label: "Days",
      width: 200,
      sortValue: (r) => weekdaySetLabel(r.weekdays),
      render: (r) => (
        <span className={r.weekdays ? "" : "text-muted"}>
          {weekdaySetLabel(r.weekdays)}
        </span>
      ),
    },
    {
      key: "shifts",
      label: "Shifts",
      width: 200,
      hideWhenCompact: true,
      sortValue: (r) => shiftSetLabel(r.shifts, (s) => s),
      render: (r) => (
        <span className={r.shifts ? "" : "text-muted"}>
          {shiftSetLabel(r.shifts, (s) => SHIFT_SLOT_LABEL[s as never] ?? s)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-4">
        <TextInput
          value={search}
          onValueChange={setSearch}
          aria-label="Search templates"
          clearLabel="Clear the search"
          search
          icon={<SearchGlyph />}
        />
        {/* The filter toggle, flush against the search box and Kind (`-ml-4`
            takes back the row's gap). */}
        <div className="-ml-4 flex items-end">
          <FilterToggle
            on={!filtersOff}
            idle={filtersIdle}
            onToggle={() => setFiltersOff((v) => !v)}
          />
          <div className={off ? PAUSED : undefined}>
            <ControlField label="Kind">
              <PickList
                ariaLabel="Kind"
                variant="field"
                value={kind}
                options={[
                  { value: "all", label: "All", hint: String(searched.length) },
                  ...KINDS.map((k) => ({
                    value: k,
                    label: CHECKLIST_KIND_LABEL[k],
                    hint: String(searched.filter((r) => r.kind === k).length),
                  })),
                ]}
                repick
                onPick={(v) => {
                  // Choosing a filter is asking for it: the filters come back on.
                  setKind(v as ChecklistKind | "all");
                  setFiltersOff(false);
                }}
                fit
              />
            </ControlField>
          </div>
        </div>
      </div>

      <DataTable
        rows={shown}
        columns={columns}
        rowKey={(r) => r.id}
        compactBelow={1280}
        storageKey={WIDTHS_KEY}
        columnChooser
        defaultSort={{ key: "name" }}
        empty={
          <p className="text-sm text-muted">No templates at {locationCode} yet.</p>
        }
      />
    </div>
  );
}
