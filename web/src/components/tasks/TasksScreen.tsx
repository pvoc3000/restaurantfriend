"use client";

import { sectionPickOptions } from "@/lib/locations";
import { TASK_PRIORITY_OPTIONS } from "@/lib/facilityTasks";
import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { withFrom } from "@/lib/breadcrumbs";
import { usePublishRecordSet } from "@/lib/recordSet";
import { sortRows, type SortDir } from "@/lib/tableSort";
import { PageHeading } from "@/components/ui/PageHeading";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useOptimisticRows } from "@/lib/useOptimisticRows";
import { DataTable, type DataColumn } from "@/components/catalog/DataTable";
import { InlineValue } from "@/components/catalog/InlineValue";
import { READ_ONLY_VALUE } from "@/components/ui/fieldMetrics";
import { PickList } from "@/components/ui/PickList";
import { ControlField } from "@/components/ui/ControlField";
import { TextInput } from "@/components/ui/TextInput";
import { SearchGlyph } from "@/components/ui/SearchGlyph";
import { RowMenu } from "@/components/ui/RowMenu";
import { TaskPhotos, type TaskPhoto } from "./TaskPhotos";
import { SHIFT_SLOT_LABEL, SHIFT_SLOT_OPTIONS } from "@/lib/employeeEvents";
import {
  TASK_PRIORITY_LABEL,
  TASK_LIST,
  TASK_STATUS_LABEL,
  isTaskOpen,
  taskDetailPath,
  staleTaskBanner,
  taskAgeLabel,
  taskTone,
  type TaskKind,
  type TaskPriority,
  type TaskStatus,
} from "@/lib/facilityTasks";
import { ResolveTask } from "./ResolveTask";
import { PAUSED } from "@/components/ui/FilterMenus";
import { FilterToggle } from "@/components/ui/FilterToggle";

export type TaskRow = {
  id: string;
  kind: TaskKind;
  title: string;
  details: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  target_shift: string | null;
  due_on: string | null;
  carry_forward: boolean;
  created_at: string;
  equipment_id: string | null;
  equipment_name: string | null;
  shop_section_id: string | null;
  section_name: string | null;
  from_walk: boolean;
  /** 079 — an `org_members.user_id`, or null for anybody. */
  assigned_to: string | null;
  photos: TaskPhoto[];
};

/** Somebody a task can be handed to: an app user, because a checklist is walked
 *  by somebody signed in. See 079's header. */
export type Assignee = { user_id: string; name: string };

/**
 * Tasks and maintenance requests — ONE table, two screens, told apart by `kind`.
 *
 * That is 035's own precedent in Mark's words ("what's one more type") and
 * 051's `kind` column. Promotion between them is an UPDATE, which is the point:
 * "waiting on a plumber" is not a supervisor's task and should leave the nightly
 * list without losing its history.
 */
export function TasksScreen({
  rows: savedRows,
  kind,
  today,
  orgId,
  locationCode,
  editable,
  equipment,
  sections,
  assignees,
  openRowKey,
  action,
}: {
  rows: TaskRow[];
  kind: TaskKind;
  today: string;
  orgId: string;
  locationCode: string;
  editable: boolean;
  equipment: { id: string; name: string }[];
  sections: { id: string; display_name: string }[];
  assignees: Assignee[];
  openRowKey?: string;
  /**
   * The screen's create command, right-aligned at the end of the filter row
   * (Mark, 2026-09-03, moving it down out of the title row). A NODE rather than
   * a flag: only the page knows which command this list is for.
   */
  action?: ReactNode;
}) {
  const router = useRouter();
  const supabase = createClient();
  // Mark done, Reopen and the kind picker show on the tap rather than after
  // the refresh that follows them.
  const { rows, optimistic } = useOptimisticRows(savedRows);
  const [search, setSearch] = useState("");
  const [tier, setTier] = useState<"open" | "done" | "all">("open");
  const [filtersOff, setFiltersOff] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [resolving, setResolving] = useState<{ row: TaskRow; mode: "done" | "cancel" } | null>(
    null,
  );
  // THE SORT IS THE SCREEN'S, not the table's, so the record book on the
  // detail page can walk the rows in the order they are on screen
  // (`lib/recordSet` — the credit memo list's shape).
  const [sort, setSort] = useState<{ key: string; dir: SortDir }>({ key: "age", dir: "asc" });
  // THE ID, NOT THE ROW. `router.refresh()` re-renders the server component and
  // hands down fresh `rows`, but a captured row object is a snapshot taken when
  // the dialog opened — so a photo you had just added did not appear until you
  // closed and reopened it, which reads as the upload having failed. Looking
  // the row up each render is what makes the panel live.
  const [photosForId, setPhotosForId] = useState<string | null>(null);
  const photosFor = photosForId ? (rows.find((r) => r.id === photosForId) ?? null) : null;

  const assigneeName = useMemo(
    () => new Map(assignees.map((a) => [a.user_id, a.name])),
    [assignees],
  );

  const searched = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        (r.details ?? "").toLowerCase().includes(q) ||
        (r.equipment_name ?? "").toLowerCase().includes(q) ||
        (assigneeName.get(r.assigned_to ?? "") ?? "").toLowerCase().includes(q),
    );
  }, [rows, search, assigneeName]);

  // THE FILTER TOGGLE (`ui/FilterToggle`): the search always refines, and the
  // toggle sets Show aside. Idle at All — nothing to switch off.
  const filtersIdle = tier === "all";
  const off = filtersOff && !filtersIdle;
  const shown = useMemo(() => {
    if (tier === "all" || off) return searched;
    if (tier === "done") return searched.filter((r) => !isTaskOpen(r));
    return searched.filter((r) => isTaskOpen(r));
  }, [searched, tier, off]);

  const banner = staleTaskBanner(rows, today);

  async function reopen(row: TaskRow) {
    setFailed(null);
    await optimistic(row.id, { status: "open" }, async () => {
      // Reopening clears the RESOLUTION as well as the status, or the row reads
      // open while still claiming somebody settled it on Tuesday — 059's rule
      // for a reopened purchase request, and the same failure.
      const { data, error } = await supabase
        .from("location_tasks")
        .update({ status: "open", done_at: null, done_by: null, resolution_note: null })
        .eq("id", row.id)
        .select("id");
      if (error || !data || data.length === 0) {
        setFailed(error?.message ?? "That change was not saved.");
        return false;
      }
      router.refresh();
      return true;
    });
  }

  async function setKind(row: TaskRow, next: TaskKind) {
    setFailed(null);
    await optimistic(row.id, { kind: next }, async () => {
      const { data, error } = await supabase
        .from("location_tasks")
        .update({ kind: next })
        .eq("id", row.id)
        .select("id");
      if (error || !data || data.length === 0) {
        setFailed(error?.message ?? "That change was not saved.");
        return false;
      }
      router.refresh();
      return true;
    });
  }

  function detailHref(id: string): string {
    return withFrom(taskDetailPath(kind, id), TASK_LIST[kind]);
  }

  const columns: DataColumn<TaskRow>[] = [
    {
      key: "title",
      label: kind === "maintenance" ? "What needs doing" : "Task",
      width: 330,
      pinned: true,
      sortValue: (r) => r.title,
      // THE TITLE OPENS THE RECORD (Mark, 2026-11-23), where it — and the
      // description, in full — are edited. Every other cell stays inline.
      render: (r) => (
        <span className="block">
          <Link href={detailHref(r.id)} className="font-semibold hover:underline">
            {r.title}
          </Link>
          {r.details && (
            <span className="block text-[13px] text-muted">{r.details}</span>
          )}
          {r.from_walk && (
            <span className="block text-[12px] text-muted">raised on a checklist</span>
          )}
        </span>
      ),
    },
    {
      key: "priority",
      label: "Priority",
      width: 130,
      sortValue: (r) => ({ high: 0, normal: 1, low: 2 })[r.priority],
      // HIGH IS RED, not the mark colour — a high-priority job is the same class
      // of thing as a flagged special order: not an error, a thing that cannot
      // wait. And `text-mark` on white is 1.43:1, which is text you cannot read.
      render: (r) =>
        editable ? (
          <InlineValue
            table="location_tasks"
            id={r.id}
            column="priority"
            value={r.priority}
            kind="pick"
            nullable={false}
            ariaLabel={`Priority for ${r.title}`}
            options={TASK_PRIORITY_OPTIONS}
            className={r.priority === "high" ? "text-accent" : ""}
          />
        ) : (
          <span className={r.priority === "high" ? "text-accent" : READ_ONLY_VALUE}>
            {TASK_PRIORITY_LABEL[r.priority]}
          </span>
        ),
    },
    {
      key: "age",
      label: "Age",
      width: 150,
      sortValue: (r) => r.created_at,
      render: (r) => {
        const label = taskAgeLabel(r, today);
        if (!isTaskOpen(r)) return <span className="text-muted">—</span>;
        if (!label) return <span className="text-muted">{r.created_at.slice(0, 10)}</span>;
        const tone = taskTone(r, today);
        return (
          <span
            className={
              tone === "loud" ? "bg-accent px-1 text-white" : "bg-mark-fill px-1"
            }
          >
            {label}
          </span>
        );
      },
    },
    {
      key: "equipment",
      label: "About",
      width: 180,
      hideWhenCompact: true,
      sortValue: (r) => r.equipment_name ?? "",
      render: (r) =>
        editable ? (
          <InlineValue
            table="location_tasks"
            id={r.id}
            column="equipment_id"
            value={r.equipment_id ?? ""}
            kind="pick"
            ariaLabel={`Equipment for ${r.title}`}
            options={[
              { value: "", label: "Nothing in particular" },
              ...equipment.map((e) => ({ value: e.id, label: e.name })),
            ]}
          />
        ) : (
          <span className={READ_ONLY_VALUE}>{r.equipment_name ?? ""}</span>
        ),
    },
    {
      key: "section",
      label: "Where",
      width: 170,
      hideWhenCompact: true,
      sortValue: (r) => r.section_name ?? "",
      render: (r) =>
        editable ? (
          <InlineValue
            table="location_tasks"
            id={r.id}
            column="shop_section_id"
            value={r.shop_section_id ?? ""}
            kind="pick"
            ariaLabel={`Section for ${r.title}`}
            options={sectionPickOptions(sections)}
          />
        ) : (
          <span className={READ_ONLY_VALUE}>{r.section_name ?? ""}</span>
        ),
    },
    {
      key: "target_shift",
      label: "Shift",
      width: 140,
      hideWhenCompact: true,
      sortValue: (r) => r.target_shift ?? "",
      render: (r) =>
        editable ? (
          <InlineValue
            table="location_tasks"
            id={r.id}
            column="target_shift"
            value={r.target_shift ?? ""}
            kind="pick"
            ariaLabel={`Shift for ${r.title}`}
            options={[
              { value: "", label: "Any shift" },
              ...SHIFT_SLOT_OPTIONS.map((o) => ({
                value: String(o.value),
                label: SHIFT_SLOT_LABEL[o.value as never] ?? String(o.label),
              })),
            ]}
          />
        ) : (
          <span className={READ_ONLY_VALUE}>
            {r.target_shift
              ? (SHIFT_SLOT_LABEL[r.target_shift as never] ?? r.target_shift)
              : "Any shift"}
          </span>
        ),
    },
    {
      key: "assigned_to",
      label: "Assigned",
      width: 150,
      // Sorted by the NAME, never the uuid — sorting by the raw column would
      // group the rows by something the reader cannot see. Unassigned sinks
      // last, which is `lib/tableSort`'s empty rule and the right one here:
      // "anybody's" is the resting state, not a person.
      sortValue: (r) => (r.assigned_to ? (assigneeName.get(r.assigned_to) ?? "") : ""),
      render: (r) =>
        editable ? (
          <InlineValue
            table="location_tasks"
            id={r.id}
            column="assigned_to"
            value={r.assigned_to ?? ""}
            kind="pick"
            ariaLabel={`Who ${r.title} is for`}
            options={[
              { value: "", label: "Anybody" },
              ...assignees.map((a) => ({ value: a.user_id, label: a.name })),
            ]}
          />
        ) : (
          <span className={READ_ONLY_VALUE}>
            {r.assigned_to ? (assigneeName.get(r.assigned_to) ?? "Somebody") : "Anybody"}
          </span>
        ),
    },
    {
      key: "due_on",
      label: "Due",
      width: 150,
      sortValue: (r) => r.due_on ?? "",
      render: (r) =>
        editable ? (
          <InlineValue
            table="location_tasks"
            id={r.id}
            column="due_on"
            value={r.due_on}
            kind="date"
            ariaLabel={`Due date for ${r.title}`}
          />
        ) : (
          <span className={READ_ONLY_VALUE}>{r.due_on ?? ""}</span>
        ),
    },
    {
      key: "status",
      label: "Status",
      width: 130,
      sortValue: (r) => r.status,
      render: (r) => (
        <span className={isTaskOpen(r) ? "" : "text-muted"}>
          {TASK_STATUS_LABEL[r.status]}
        </span>
      ),
    },
    {
      key: "menu",
      label: "",
      width: 50,
      render: (r) =>
        editable ? (
          <RowMenu
            label={`Commands for ${r.title}`}
            items={[
              {
                // OFFERED WHETHER OR NOT IT IS OPEN. A photo of what was fixed
                // is worth as much as one of what was broken, and a finished
                // task is the record somebody will read next year.
                label: r.photos.length === 0 ? "Photos…" : `Photos (${r.photos.length})…`,
                onSelect: () => setPhotosForId(r.id),
              },
              ...(isTaskOpen(r)
                ? [
                    { label: "Mark done…", onSelect: () => setResolving({ row: r, mode: "done" }) },
                    {
                      label: kind === "task" ? "Make it maintenance" : "Make it a task",
                      hint:
                        kind === "task"
                          ? "a vendor's job, off the nightly list"
                          : "back to the crew's list",
                      onSelect: () =>
                        void setKind(r, kind === "task" ? "maintenance" : "task"),
                    },
                    {
                      label: "Cancel…",
                      hint: "needs a reason",
                      danger: true,
                      onSelect: () => setResolving({ row: r, mode: "cancel" }),
                    },
                  ]
                : [{ label: "Reopen", onSelect: () => void reopen(r) }]),
            ]}
          />
        ) : null,
    },
  ];

  const sorted = sortRows(shown, columns, sort);
  usePublishRecordSet(
    TASK_LIST[kind].href,
    sorted.map((r) => ({ id: r.id, href: detailHref(r.id) })),
  );

  return (
    <div className="space-y-4">
      {banner && (
        // THE ESCALATION. This is the half of the carry-forward that stops it
        // becoming wallpaper: after a week something has to surface where a
        // MANAGER reads, not only in front of whoever is closing tonight.
        <p className="border-2 border-accent p-3 text-sm">{banner}</p>
      )}

      {failed && <p className="text-sm text-accent">{failed}</p>}

      {/* The search box does NOT grow (Mark, 2026-09-03). It was `flex-1`, which
          took every spare pixel and pushed the tabs to the far right edge,
          reading as a different section from the control beside it. */}
      <PageHeading
        title={kind === "maintenance" ? "Maintenance Requests" : "Tasks"}
        code={locationCode}
        visible={shown.length}
        total={rows.length}
        noun={kind === "maintenance" ? "requests" : "tasks"}
        action={action}
      />

      <div className="flex flex-wrap items-end gap-4">
        <TextInput
          value={search}
          onValueChange={setSearch}
          aria-label="Search"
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
                ariaLabel="Which"
                variant="field"
                value={tier}
                options={[
                  {
                    value: "open",
                    label: "Open",
                    hint: String(searched.filter((r) => isTaskOpen(r)).length),
                  },
                  {
                    value: "done",
                    label: "Finished",
                    hint: String(searched.filter((r) => !isTaskOpen(r)).length),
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

      <DataTable
        rows={sorted}
        sort={sort}
        onSortChange={setSort}
        columns={columns}
        rowKey={(r) => r.id}
        compactBelow={1280}
        storageKey={`rf.${kind === "maintenance" ? "maintenance" : "tasks"}.columnWidths.v2`}
        columnChooser
        openRowKey={openRowKey}
        defaultSort={{ key: "age" }}
        empty={
          <p className="text-sm text-muted">
            {kind === "maintenance"
              ? `Nothing needs a vendor at ${locationCode}.`
              : `Nothing outstanding at ${locationCode}.`}
          </p>
        }
      />

      {photosFor && (
        <TaskPhotos
          task={photosFor}
          orgId={orgId}
          photos={photosFor.photos}
          onClose={() => setPhotosForId(null)}
        />
      )}

      {resolving && (
        <ResolveTask
          task={resolving.row}
          mode={resolving.mode}
          onClose={() => setResolving(null)}
          onDone={() => {
            setResolving(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
