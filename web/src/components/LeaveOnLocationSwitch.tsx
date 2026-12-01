"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";

import { scopedListFor } from "@/lib/locationScopedRoutes";

/**
 * When the WORKING LOCATION changes under a record that belongs to one shop,
 * go back to that record's list (Mark, 2026-11-30).
 *
 * A switch from the masthead or the tablet bar re-renders the screen you are
 * on in place (`setActiveLocation`'s `revalidatePath`), which is right for a
 * list filtered by the shop and wrong for one shop's record: a DF01 plan stays
 * on screen under "DF02" and reads as DF02's. Which pages count is
 * `lib/locationScopedRoutes`, one list rather than a line on each page, so a
 * new shop-bound record cannot forget it.
 *
 * Rendered ONCE, by the `(app)` layout, which stays mounted across
 * navigations — so it compares against the previous working id, not the id it
 * first saw. It reacts only to a CHANGE of shop, never to the record's own
 * shop: opening another shop's PO from a link, or moving a plan to another
 * shop, leaves you where you are. Renders nothing.
 */
export function LeaveOnLocationSwitch({ workingId }: { workingId: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const previous = useRef(workingId);
  useEffect(() => {
    if (workingId === previous.current) return;
    previous.current = workingId;
    const list = scopedListFor(pathname);
    if (list) router.replace(list);
    // `pathname` is read, not watched: navigating must never trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workingId, router]);
  return null;
}
