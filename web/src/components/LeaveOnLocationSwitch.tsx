"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/**
 * Leave this screen for `to` when the WORKING LOCATION changes under it.
 *
 * A switch from the masthead re-renders the screen you are on in place
 * (`setActiveLocation`'s `revalidatePath`), which is right for a list filtered
 * by the shop and wrong for a record that belongs to one shop: a production
 * plan stays on screen while the masthead says another shop's code, and reads
 * as if it were that shop's (Mark, 2026-11-30). So such a record renders this,
 * and the switch lands on its list, now showing the new shop's.
 *
 * It compares against the id it FIRST saw, not the record's own shop, on
 * purpose: opening another shop's plan from a link, or moving a plan to
 * another shop, changes nothing about where you are working and must not
 * throw you out. Renders nothing.
 */
export function LeaveOnLocationSwitch({
  workingId,
  to,
}: {
  workingId: string | null;
  to: string;
}) {
  const router = useRouter();
  const first = useRef(workingId);
  useEffect(() => {
    if (workingId !== first.current) router.replace(to);
  }, [workingId, to, router]);
  return null;
}
