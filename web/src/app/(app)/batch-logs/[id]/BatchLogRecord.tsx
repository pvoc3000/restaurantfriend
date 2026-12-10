import { notFound } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { getAppSession } from "@/lib/session";
import { canLogBatch, canWriteCatalog } from "@/lib/roles";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { RecordNav } from "@/components/ui/RecordNav";
import { InlineValue } from "@/components/catalog/InlineValue";
import { READ_ONLY_VALUE } from "@/components/ui/fieldMetrics";
import { BOXED_FIELDS } from "@/components/ui/fieldMetrics";
import { ControlField } from "@/components/ui/ControlField";
import { crumbPath, parseTrail } from "@/lib/breadcrumbs";
import { batchDate } from "@/lib/productionBatches";
import { dateInTimeZone, serverTimeZone } from "@/lib/today";
import { guideToday } from "@/lib/orderGuide";
import { scheduleLabel } from "@/lib/production";
import { type BatchRow } from "@/components/production/BatchItemsTable";
import { BatchLogItems } from "@/components/production/BatchLogItems";
import { StayUnlocked } from "@/components/production/StayUnlocked";
import { type BatchFieldsRow } from "@/components/production/BatchFields";
import { BATCH_PHOTO_BUCKET, BATCH_PHOTO_TTL_SECONDS } from "@/lib/batchPhotos";
import { BatchLogCommandMenu } from "@/components/production/BatchLogCommandMenu";
import { BatchLogNote } from "@/components/production/BatchLogNote";

/**
 * One batch log — the MASTER record, and its batches.
 *
 * Mark, 2026-08-09: "a batch log record is really just a date the log was
 * generated, who generated it, what the status is … basically a way to
 * associate batch logs together." So the header is four facts and the screen is
 * mostly the items, which is what somebody actually works.
 *
 * The items table is the same component the flat list used, because it IS the
 * same table — it simply arrives scoped to one log now.
 */
export async function BatchLogRecord({
  id,
  rawParams,
}: {
  id: string;
  rawParams: Record<string, string | string[] | undefined>;
}) {
  const session = await getAppSession();
  const supabase = await createClient();
  const editable = canLogBatch(session.membership.role);
  // Deleting a batch is purchaser+ where editing one is supervisor+: correcting
  // a batch is editing it, and erasing the record that one happened is a
  // different act (044's policies).
  const removable = canWriteCatalog(session.membership.role);

  const { data: log, error } = await supabase
    .from("production_batch_logs")
    .select(
      `id, org_id, location_id, log_date, schedule, status, note,
       generated_by, generated_at, printed_by, printed_at`
    )
    .eq("id", id)
    .maybeSingle();

  if (error) {
    return (
      <p className="text-sm text-accent">
        Could not load this batch log: {error.message}
        {/production_batch_logs/.test(error.message)
          ? " — migration 045 has not been applied yet."
          : ""}
      </p>
    );
  }
  if (!log) notFound();

  const BATCH_COLUMNS = `id, log_id, element_id, is_generated, batch_number,
     batch_label, sort, status, operator_employee_id,
     recipe_version_id, recipe_version_label, scale_label,
     par_count, par_size, par_unit,
     on_hand_count, on_hand_size, on_hand_unit,
     yield_count, yield_size, yield_unit, notes, photo_path, photo_name,
     production_elements ( name, element_type )`;

  const [batchesResult, { data: employees }, { data: members }] = await Promise.all([
    supabase
      .from("production_batches")
      .select(`${BATCH_COLUMNS}, legacy_id`)
      .eq("log_id", id),
    // 044's definer — `employees` READ is owner/admin only (020), so this is
    // the only way a supervisor can name who made something.
    supabase.rpc("production_operators", { p_location_id: log.location_id as string }),
    supabase.from("org_members").select("user_id, display_name"),
  ]);

  // ONE RETRY WITHOUT `legacy_id`, for the window before 046 is applied.
  //
  // Every other screen in this app announces a missing column rather than
  // hiding it — 018's and 019's pattern — and that is right where the column is
  // the POINT of the block. Here it decides one asterisk. Taking a thirty-row
  // work list down over a marker would be the tail wagging the dog, so the
  // select degrades instead, and the only visible consequence is that a
  // migrated batch would read "by hand" — which cannot happen anyway, since
  // nothing is migrated until the migration this column comes from is applied.
  //
  // It costs a second round trip exactly once per page load in that window, and
  // never afterwards. Delete the fallback when 046 has been applied everywhere.
  const missingLegacyId =
    batchesResult.error !== null && /legacy_id/.test(batchesResult.error.message);
  const { data: batches, error: itemErr } = missingLegacyId
    ? await supabase.from("production_batches").select(BATCH_COLUMNS).eq("log_id", id)
    : batchesResult;

  const nameById = new Map(
    ((employees ?? []) as { id: string; name: string }[]).map((e) => [e.id, e.name])
  );
  const memberById = new Map(
    (members ?? []).map((m) => [m.user_id as string, (m.display_name ?? null) as string | null])
  );
  const operatorOptions = ((employees ?? []) as { id: string; name: string }[]).map((o) => ({
    value: o.id,
    label: o.name,
  }));
  const codeById = new Map(session.locations.map((l) => [l.id, l.code]));
  const kitchenCode = codeById.get(log.location_id as string) ?? "—";
  const logDate = log.log_date as string;
  // Which schedule generated it (153); a FileMaker log has none.
  const schedule = log.schedule ? scheduleLabel(log.schedule as string) : null;

  // Every photo signed in ONE round trip, not one per batch — `createSignedUrls`
  // is plural for exactly this, and a URL built to expire must not outlive the
  // page (018's rule).
  const photoPaths = (batches ?? [])
    .map((b) => b.photo_path as string | null)
    .filter((p): p is string => p !== null);
  // The element's own recipe versions, for the pane's picker. One query for the
  // whole log rather than one per batch. It and the photo signing both need only
  // the batches, so they run side by side — every edit in the pane re-runs this
  // page through `router.refresh()`, and this was a round trip of its own.
  const elementIds = [
    ...new Set((batches ?? []).map((b) => b.element_id as string).filter(Boolean)),
  ];
  const [{ data: signed }, { data: versionRows }] = await Promise.all([
    photoPaths.length > 0
      ? supabase.storage
          .from(BATCH_PHOTO_BUCKET)
          .createSignedUrls(photoPaths, BATCH_PHOTO_TTL_SECONDS)
      : Promise.resolve({ data: [] as { path: string | null; signedUrl: string }[] }),
    elementIds.length
      ? supabase
          .from("production_recipe_versions")
          .select("id, version_label, is_master, scale_labels, production_recipes!inner(element_id)")
          .in("production_recipes.element_id", elementIds)
          .order("version_sort", { nullsFirst: false })
      : Promise.resolve({ data: [] }),
  ]);
  const signedByPath = new Map<string, string>();
  for (const s of signed ?? []) {
    if (s.path && s.signedUrl) signedByPath.set(s.path, s.signedUrl);
  }

  const versionsByElement: Record<string, { value: string; label: string; hint?: string }[]> = {};
  // Each version's BATCH SIZES — its scale column labels — so the pane's
  // Scale picker can offer the sizes that version actually has (Mark,
  // 2026-09-09: "It should be specified what size batch was made"). The `%`
  // column is a baker's percentage, not a size, and is left out.
  const scaleLabelsByVersion: Record<string, string[]> = {};
  // The element's MASTER, which the pane's Recipe tab falls back to for a batch
  // that names no version of its own — see `BatchFieldsRow.masterVersionId`.
  const masterByElement = new Map<string, string>();
  for (const v of (versionRows ?? []) as unknown as {
    id: string;
    version_label: string;
    is_master: boolean;
    scale_labels: (string | null)[] | null;
    production_recipes: { element_id: string };
  }[]) {
    const key = v.production_recipes.element_id;
    scaleLabelsByVersion[v.id] = (v.scale_labels ?? []).filter(
      (l): l is string => typeof l === "string" && l.trim() !== "" && l.trim() !== "%"
    );
    (versionsByElement[key] ??= []).push({
      value: v.id,
      label: v.version_label,
      hint: v.is_master ? "master" : undefined,
    });
    // 036 enforces one master per FAMILY with a partial unique index, and an
    // element can carry several families — so first master wins rather than
    // last, which keeps the answer stable under the query's own order.
    if (v.is_master && !masterByElement.has(key)) masterByElement.set(key, v.id);
  }

  /**
   * Did this batch come from FileMaker?
   *
   * Read through a cast because the two selects above differ by one column, so
   * the union type has no `legacy_id` on it — which is the fallback working as
   * designed rather than a hole. `!= null` catches undefined (the degraded
   * select) and null (an app row) with one test.
   */
  const migratedOf = (b: unknown) =>
    (b as { legacy_id?: string | null }).legacy_id != null;

  const fields: Record<string, BatchFieldsRow> = {};

  const rows: BatchRow[] = (batches ?? []).map((b) => {
    const element = b.production_elements as unknown as
      | { name: string; element_type: string | null }
      | null;
    return {
      id: b.id as string,
      element_name: element?.name ?? "—",
      element_type: element?.element_type ?? null,
      operatorName: b.operator_employee_id
        ? nameById.get(b.operator_employee_id as string) ?? null
        : null,
      batch_label: (b.batch_label ?? null) as string | null,
      sort: (b.sort ?? null) as number | null,
      status: (b.status ?? "to_do") as string,
      recipe_version_label: (b.recipe_version_label ?? null) as string | null,
      par_count: num(b.par_count),
      par_size: num(b.par_size),
      par_unit: (b.par_unit ?? null) as string | null,
      on_hand_count: num(b.on_hand_count),
      on_hand_size: num(b.on_hand_size),
      on_hand_unit: (b.on_hand_unit ?? null) as string | null,
      yield_count: num(b.yield_count),
      yield_size: num(b.yield_size),
      yield_unit: (b.yield_unit ?? null) as string | null,
      generated: (b.is_generated ?? false) as boolean,
      migrated: migratedOf(b),
      notes: (b.notes ?? null) as string | null,
      hasPhoto: b.photo_path !== null,
    };
  });

  for (const b of batches ?? []) {
    const element = b.production_elements as unknown as { name: string } | null;
    const path = (b.photo_path ?? null) as string | null;
    fields[b.id as string] = {
      id: b.id as string,
      batch_number: b.batch_number as string,
      element_name: element?.name ?? "—",
      element_id: (b.element_id ?? null) as string | null,
      batch_label: (b.batch_label ?? null) as string | null,
      status: (b.status ?? "to_do") as string,
      operator_employee_id: (b.operator_employee_id ?? null) as string | null,
      recipe_version_id: (b.recipe_version_id ?? null) as string | null,
      recipe_version_label: (b.recipe_version_label ?? null) as string | null,
      masterVersionId: b.element_id
        ? masterByElement.get(b.element_id as string) ?? null
        : null,
      scale_label: (b.scale_label ?? null) as string | null,
      par_count: num(b.par_count),
      par_size: num(b.par_size),
      par_unit: (b.par_unit ?? null) as string | null,
      on_hand_count: num(b.on_hand_count),
      on_hand_size: num(b.on_hand_size),
      on_hand_unit: (b.on_hand_unit ?? null) as string | null,
      yield_count: num(b.yield_count),
      yield_size: num(b.yield_size),
      yield_unit: (b.yield_unit ?? null) as string | null,
      notes: (b.notes ?? null) as string | null,
      photo_path: path,
      photo_name: (b.photo_name ?? null) as string | null,
      photoUrl: path ? signedByPath.get(path) ?? null : null,
      generated: (b.is_generated ?? false) as boolean,
      migrated: migratedOf(b),
    };
  }

  const done = rows.filter((r) => r.status === "complete" || r.status === "skipped").length;
  const generatedByName = log.generated_by
    ? memberById.get(log.generated_by as string) ?? null
    : null;

  // The org's day, for the printed sheet — `guideToday`, as `/batch-logs` reads it.
  const today = guideToday(session.orgSettings.timezone ?? serverTimeZone()).date;

  const trail = parseTrail(rawParams, { href: "/batch-logs", label: "Batch Logs" });

  // THE TABLET KEEPS THE CRUMB, THE LIST AND THE PANE, AND LOSES THE REST
  // (Mark, 2026-09-09, with FileMaker's own tablet layout beside it): no
  // heading ("It's big and takes up a lot of space. It's already in the
  // breadcrumb"), no "0 of 2 done", no status / generated-by / not-printed
  // strip. Its commands went to a sticky footer on that day and, on
  // 2026-09-12, from there into an Actions menu in the crumb row. Every pixel above the pinned frame comes out of the list, and on
  // a 768px-tall screen that strip and heading were a third of it.
  const touch = session.shell === "tablet";
  const crumbs = (
    <Breadcrumbs
      trail={trail}
      current={`${batchDate(logDate)} · ${kitchenCode}${schedule ? ` · ${schedule}` : ""}`}
      trailing={
        touch ? (
          // THE TABLET'S ACTIONS MENU, where the footer's two commands went
          // (Mark, 2026-09-12). The crumb row, because the tablet has no title
          // row.
          // NO RECORD BOOK IN THE TABLET BAR (Mark, 2026-11-13: "the nav
          // buttons aren't useful on the batch log detail page unless the
          // datatable is completely hidden", and the divider never hides it).
          // It also appeared only when the found set had survived — never
          // after an idle lock's reload — so Stay unlocked hopped sideways.
          <div className="flex items-center gap-3">
            {/* The bar's Stay unlocked switch — only where there is an idle
                lock to extend. Renders nothing here. */}
            {session.registeredDevice ? <StayUnlocked userId={session.userId} /> : null}
            <BatchLogCommandMenu
              orgId={session.membership.org_id}
              logId={id}
              locationId={log.location_id as string}
              kitchenCode={kitchenCode}
              logDate={logDate}
              status={(log.status ?? "open") as string}
              batches={rows.length}
              outstanding={rows.length - done}
              editable={editable}
              removable={removable}
              today={today}
            />
          </div>
        ) : (
          <RecordNav listKey={crumbPath(trail[trail.length - 1])} id={id} />
        )
      }
    />
  );

  return (
    <div className="space-y-4">
      {/* The crumbs stand alone on both shells again: the search went back to
          the table's own filter row (Mark, 2026-09-10). */}
      {crumbs}

      {/* The Actions menu rides in the title row, top-right (Mark,
          2026-09-12), where its three buttons sat at the end of the strip. */}
      {touch ? null : (
      <header className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-4">
          <h1 className="text-[28px] font-bold uppercase leading-tight tracking-[-0.02em]">
            {kitchenCode} — {schedule ? `${schedule} — ` : ""}{batchDate(logDate)}
          </h1>
          <p className="text-sm text-muted">
            {rows.length === 0 ? "Nothing on this log yet" : `${done} of ${rows.length} done`}
          </p>
        </div>
        <div className="ml-auto">
          <BatchLogCommandMenu
            orgId={session.membership.org_id}
            logId={id}
            locationId={log.location_id as string}
            kitchenCode={kitchenCode}
            logDate={logDate}
            status={(log.status ?? "open") as string}
            batches={rows.length}
            outstanding={rows.length - done}
            editable={editable}
            removable={removable}
            today={today}
          />
        </div>
      </header>
      )}

      {/* NO RULES AND NO NOTE since 2026-09-12 (Mark: "move the note field to
          the right of the groupby picklist … and delete the dividers between
          the page title and the filter row"). The note is in the table's
          filter row now; what is left here is the log's three facts.

          ONE STRIP, not a field grid plus an action row.
          The pane below is pinned to the window, so every pixel above it comes
          out of the table: the first cut spent 441px on chrome and left 279 for
          the list and the detail together, which is under the frame's own floor
          — so nothing pinned at all and the page scrolled. The log has four
          facts and two commands; they fit on a line. */}
      {touch ? null : (
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
          {log.status === "complete" ? "Complete" : "Open"}
        </span>
        <span className="text-muted">
          Generated{" "}
          {log.generated_at
            ? dateInTimeZone(String(log.generated_at), session.orgSettings.timezone ?? serverTimeZone())
            : "—"}
          {generatedByName ? ` by ${generatedByName}` : ""}
        </span>
        {log.printed_at ? (
          <span className="text-muted">Printed{" "}
            {dateInTimeZone(String(log.printed_at), session.orgSettings.timezone ?? serverTimeZone())}</span>
        ) : (
          <span className="bg-mark-fill px-1">not printed</span>
        )}
      </div>
      )}

      {itemErr ? (
        // Not folded into the page's own error: a failed item read must not
        // blank a readable log. It isn't swallowed either — an empty table
        // asserts a log with nothing on it, which is a real claim.
        <p className="text-sm text-accent">
          The batches could not be read: {itemErr.message}
        </p>
      ) : (
        <BatchLogItems
          rows={rows}
          fields={fields}
          orgId={session.membership.org_id}
          operators={operatorOptions}
          versionsByElement={versionsByElement}
          scaleLabelsByVersion={scaleLabelsByVersion}
          locationId={log.location_id as string}
          logId={id}
          editable={editable}
          touch={touch}
          // THE LOG'S NOTE, beside Group by (Mark, 2026-09-12) — a boxed field
          // on the desk. The tablet's row has no width for one: it gets an Add
          // note button there and the note on a line of its own underneath
          // (Mark, 2026-11-14), `filterTail`.
          filterTail={
            touch ? (
              <BatchLogNote
                key={id}
                logId={id}
                note={(log.note ?? null) as string | null}
                editable={editable}
              />
            ) : undefined
          }
          filterExtra={
            touch ? undefined : (
              <ControlField label="Note">
                {editable ? (
                  <InlineValue
                    boxed={BOXED_FIELDS}
                    table="production_batch_logs"
                    id={id}
                    column="note"
                    value={(log.note ?? null) as string | null}
                    ariaLabel="Note on this batch log"
                  />
                ) : (
                  <span className={`${READ_ONLY_VALUE} text-muted`}>{log.note ?? "—"}</span>
                )}
              </ControlField>
            )
          }
        />
      )}

    </div>
  );
}

function num(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
