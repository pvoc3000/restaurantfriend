"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/**
 * THE SERVER LOADS WHAT THE VIEW ASKS FOR, for the lists whose date window is
 * a SERVER filter — they only ever loaded the window's rows.
 *
 * From 2026-11-03 to 2026-12-08 a search looked past the window by itself
 * (Mark: "date ranges across the whole app should also be paused when using
 * the search bar"). Now the search always REFINES, and `ui/FilterToggle` is
 * how you set the filters aside — the window counts as one of them. So these
 * pages read `?filters=off` (`filtersOffInParams`) and load every date while
 * it is set, searching or not; this hook is the client half — it re-runs the
 * page when what the page loaded no longer matches what the view wants.
 *
 * Its users are the lists whose SEARCH runs on the server too (special
 * orders, bills, purchase orders, which cap at 500 rows and could never hold
 * every date). `wanted` and `loaded` are keys, compared as strings: the term
 * plus the off flag, so typing or switching the filters re-runs the page —
 * DEBOUNCED, so a word is one trip, not five. The search runs within the
 * window unless the filters are off.
 *
 * Shift reports and batch logs read `?filters=off` too, but their search is
 * in the browser over what is loaded, so they need no hook: the toggle
 * navigates to the URL with `filters=off` set or removed, like their window.
 *
 * `loaded` is what the server says it did, so a re-run that lands settles the
 * comparison — no loop, and a page that arrives with its params set needs no
 * second trip. The stored window is untouched, so switching the filters back
 * on loads it again.
 */
export function useSearchLoadsAllDates(
  wanted: string,
  loaded: string,
  href: () => string,
  delayMs = 350
) {
  const router = useRouter();
  // The href at fire time, through a ref, so the effect keys on the two
  // strings alone.
  const hrefRef = useRef(href);
  useEffect(() => {
    hrefRef.current = href;
  });
  useEffect(() => {
    if (wanted === loaded) return;
    const timer = window.setTimeout(
      () => router.replace(hrefRef.current(), { scroll: false }),
      delayMs
    );
    return () => window.clearTimeout(timer);
  }, [wanted, loaded, delayMs, router]);
}
