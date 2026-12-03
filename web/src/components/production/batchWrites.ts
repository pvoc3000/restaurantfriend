import type { SupabaseClient } from "@supabase/supabase-js";
import { myEmployeeId } from "@/lib/myEmployee";

/**
 * ADD ONE BATCH TO A LOG, by hand: what `NewBatch` (Add Batch…) and a batch's
 * recipe tab (Add to batch log, 2026-12-03) both write, so the two cannot
 * drift.
 *
 * The number comes from 044's definer, `next_batch_number`: a plain `nextval`
 * is not reachable by `authenticated`, the same arrangement 006 made for POs.
 * `org_id` is passed EXPLICITLY (design rule 1: a WITH CHECK runs before the
 * NOT NULL, so an omitted org_id reports as an RLS violation).
 *
 * `status` is TO-DO, as a generated row's is (Mark, 2026-10-28: a batch added
 * by hand is added to be made). The operator is whoever added it. No recipe
 * version is named, so the batch reads the element's master.
 */
export async function insertBatch(
  supabase: SupabaseClient,
  batch: {
    orgId: string;
    logId: string;
    locationId: string;
    elementId: string;
    /** The size to make, a column label of the element's recipe; null for none. */
    scaleLabel?: string | null;
  }
): Promise<{ id: string } | { error: string }> {
  const [{ data: number, error: numberError }, operatorId] = await Promise.all([
    supabase.rpc("next_batch_number", { p_location_id: batch.locationId }),
    myEmployeeId(supabase, batch.orgId),
  ]);
  if (numberError) return { error: numberError.message };

  const { data, error } = await supabase
    .from("production_batches")
    .insert({
      org_id: batch.orgId,
      log_id: batch.logId,
      element_id: batch.elementId,
      location_id: batch.locationId,
      batch_number: number as string,
      is_generated: false,
      status: "to_do",
      operator_employee_id: operatorId,
      scale_label: batch.scaleLabel ?? null,
    })
    .select("id")
    .single();
  if (error || !data) return { error: error?.message ?? "The batch was not added." };
  return { id: data.id as string };
}
