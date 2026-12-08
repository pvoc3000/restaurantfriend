"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { money } from "@/lib/purchaseOrders";
import { withFrom } from "@/lib/breadcrumbs";
import { useScrollMemoryKey } from "@/lib/scrollMemory";
import { useRememberedView } from "@/lib/viewMemory";
import { useShell } from "@/components/ShellProvider";
import { ControlField } from "@/components/ui/ControlField";
import { PAUSED } from "@/components/ui/FilterMenus";
import { FilterToggle } from "@/components/ui/FilterToggle";
import { Checkbox } from "@/components/ui/Checkbox";
import { TextInput } from "@/components/ui/TextInput";
import { SearchGlyph } from "@/components/ui/SearchGlyph";
import { PickList } from "@/components/ui/PickList";
import { PickSet } from "@/components/ui/PickSet";
import {
  matchesVendorFilter,
  vendorFilterOptions,
} from "@/lib/vendorFilter";
import { DateField } from "@/components/ui/DateField";
import {
  applyExpansions,
  daySourceIndex,
  expansionKey,
  groupGuide,
  lastPurchaseLabel,
  matchesGuideFilter,
  vendorTotals,
  serializeGuideView,
  GROUPING_LABEL,
  GUIDE_FILTERS,
  GUIDE_FILTER_LABEL,
  GUIDE_GROUPINGS,
  GUIDE_VIEW_SHORTCUTS,
  GUIDE_VIEW_COOKIE,
  WEEKDAY_LABELS,
  guideHref,
  type EntryState,
  type GuideEntry,
  type GuideFilter,
  type GuideGrouping,
  type GuideRow,
  type LastPurchase,
} from "@/lib/orderGuide";
import type { Reminder } from "@/lib/reminders";
import { GuideLine } from "./GuideLine";
import { GeneratePos } from "./GeneratePos";
import { Reminders } from "./Reminders";
import { GuideRequests, type GuideRequest } from "./GuideRequests";
import { ActionMenu, type ActionMenuItem } from "@/components/ui/ActionMenu";
import { publishBarActions } from "@/lib/tabletBarActions";
import { ICON_DOUBLE_CHEVRON_RIGHT, ICON_REFRESH } from "@/components/tablet/BarLabel";
import { BackToTop } from "@/components/ui/BackToTop";
import { usePublishedHeight } from "@/lib/tableHead";
import { confirmDialog, splitConfirmMessage } from "@/lib/confirm";
import { glideDestination, glideScrollTo } from "@/lib/glideScroll";

/**
 * TRIAL, 2026-08-10 (Mark): the item header's par is hidden — "distracting…
 * a little irrelevant" now that every line states its own par in its own
 * packages under its own order box. It was the same number said twice, once in
 * base units at 15px in red across the whole walk and once per line where you
 * actually decide, and only the second reading is in the unit you order in.
 *
 * Flip to true to bring it back; nothing else moved. `itemPar` still reaches
 * GuideLine, which is what the per-line "par 3 CS" and count mode's suggestion
 * divide — this hides a restatement, it does not remove a number the guide
 * computes from.
 *
 * The NO PAR marker is deliberately still shown. It isn't the thing that was
 * distracting (faint grey, not red) and it's the only place on the walk that
 * flags a missing par at item level — with this off, the header goes quiet
 * except where there's a gap, which is the exception worth marking.
 */
const SHOW_ITEM_PAR: boolean = false;

/**
 * The order guide (spec §4.6): the shop in walk order, item headers with par,
 * plan lines nested beneath, and the vendor totals bar tracking each vendor
 * against its minimum as you go.
 *
 * There is no clear/update ceremony — this renders from `v_order_guide` on
 * every load (design rule 4). Entries are written per line as you walk, so a
 * closed laptop loses nothing.
 */
/** No item open — one array, so the remembered-view fallback is stable. */
const NONE_OPEN: string[] = [];

/** Ignore Order Days is parked (2026-12-08) — see `ignoreDaysOffered`. */
const IGNORE_DAYS_OFFERED = false;

export function OrderGuide({
  rows,
  lastPurchases,
  lastPurchaseError,
  entries: initialEntries,
  reminders,
  weekday,
  initialFilter,
  initialGrouping,
  initialIgnoreDays,
  initialVendors,
  initialTerm,
  initialFiltersOff,
  guideDate,
  today,
  locationId,
  locationCode,
  orgId,
  canGeneratePos,
  canResolveRequests,
  requests,
  userId,
}: {
  rows: GuideRow[];
  /** Migration 048 — the most recent non-void purchase per item-location. */
  lastPurchases: LastPurchase[];
  /** Set only while 048 is unapplied; see the note where it's rendered. */
  lastPurchaseError: string | null;
  entries: GuideEntry[];
  /** Due at this location and not yet dismissed (spec §2 step 1). */
  reminders: Reminder[];
  weekday: number;
  initialFilter: GuideFilter;
  initialGrouping: GuideGrouping;
  initialIgnoreDays: boolean;
  /** The remembered vendor filter — see GuideView.vendors. */
  initialVendors: string[];
  /** The remembered search term — see GuideView.term. */
  initialTerm: string;
  /** The filters switched off — see GuideView.filtersOff. */
  initialFiltersOff: boolean;
  guideDate: string;
  /** Today in the ORG's zone. `guideDate` is usually this and need not be. */
  today: string;
  locationId: string;
  locationCode: string;
  orgId: string;
  /** Purchaser+ only — staff walk the guide but can't create POs (RLS). */
  canGeneratePos: boolean;
  /** Supervisor+ since 092 — `canResolveRequests`, no longer the PO gate. */
  canResolveRequests: boolean;
  /** Open purchase requests at this location, for the header's right column. */
  requests: GuideRequest[];
  /** Who is walking — the request menu needs it to know its own author. */
  userId: string;
}) {
  const router = useRouter();
  // REFRESH SAYS IT IS WORKING (Mark, 2026-09-10: "it feels like it does
  // nothing"). `router.refresh()` inside a transition keeps `refreshing` true
  // until the fresh server data has rendered; the button reads "Refreshing"
  // and dims until then.
  const [refreshing, startRefresh] = useTransition();
  const refresh = () => startRefresh(() => router.refresh());
  const supabase = createClient();

  // The sticky controls band publishes its own height, so the column labels
  // know where to stop. See the band itself, further down.
  const controlsRef = useRef<HTMLDivElement>(null);
  /** The item a jump could not reach, so its request row can say why. */
  const [jumpMiss, setJumpMiss] = useState<string | null>(null);
  usePublishedHeight(controlsRef, "--rf-controls-h");

  // Every screen is scroll-restored by the shell (components/ScrollMemory), but
  // the guide is the one screen its default key can't describe, so it names its
  // own. Two reasons, both fatal to a URL-derived key:
  // - WEEKDAY. `guideDate` is today — the day you're walking, which the picker
  //   does NOT change — so location + path would restore Monday's position into
  //   Thursday's much shorter list.
  // - The same list arrives at two URLs. The nav link is a bare `/order-guide`
  //   (the day comes from the view cookie) while the trail back from an item is
  //   `/order-guide?day=4`, so a key carrying the query would lose the position
  //   on exactly the round trip this exists for.
  // The remembered filter and grouping ride in that same cookie, so the list
  // you come back to is the list the position was measured against.
  useScrollMemoryKey(`guide:${locationId}:${guideDate}:${weekday}`);

  // Entries are held locally and written through: a walk is hundreds of small
  // edits and a server round-trip per keystroke would make it unusable.
  const [entries, setEntries] = useState<Map<string, EntryState>>(
    () =>
      new Map(
        initialEntries.map((e) => [
          e.vendor_item_id,
          { on_hand: e.on_hand, qty_to_order: e.qty_to_order },
        ])
      )
  );
  // Vendor items with a write still on its way to the database.
  const [pendingWrites, setPendingWrites] = useState<ReadonlySet<string>>(() => new Set());

  // FRESH SERVER DATA RE-SEEDS THE COUNTS (Mark, 2026-09-10). The state above
  // is seeded ONCE, so a refresh used to bring back new entries and ignore
  // them — a count entered on another device never appeared. Adjusting state
  // during render when the prop changes is React's documented alternative to a
  // sync effect. Two things are protected: a box being TYPED IN keeps its own
  // draft in `GuideLine`, so its text is untouched; and a vendor item whose
  // write is still in flight keeps its local value rather than the server's
  // older one.
  const [seenEntries, setSeenEntries] = useState(initialEntries);
  if (initialEntries !== seenEntries) {
    setSeenEntries(initialEntries);
    setEntries((prev) => {
      const next = new Map<string, EntryState>(
        initialEntries.map((e) => [
          e.vendor_item_id,
          { on_hand: e.on_hand, qty_to_order: e.qty_to_order },
        ])
      );
      for (const id of pendingWrites) {
        const local = prev.get(id);
        if (local) next.set(id, local);
      }
      return next;
    });
  }
  const [error, setError] = useState<string | null>(null);
  // Seeded from the session cookie by the server, so you come back to the view
  // you left rather than to the defaults. Favorites is the working mode when
  // there's nothing remembered: the day's preferred sources, everything else
  // present but quiet.
  const [filter, setFilter] = useState<GuideFilter>(initialFilter);
  // Lifts the vendor/item ordering-day gates off the list, for looking
  // something up regardless of when you'd order it. The walked day still
  // decides which day's pars and favorites the rows carry.
  const [ignoreDaysSetting, setIgnoreDays] = useState(initialIgnoreDays);
  /**
   * THE DAY GATES CANNOT BE LIFTED ON A TABLET (Mark, 2026-09-10: "drop the
   * ignore ordering days switch on tablets"), and what is dropped is the MODE
   * rather than the widget.
   *
   * Hiding the switch alone would leave the flag reachable — it is remembered
   * in `rf.guide.view`, so a tablet that had it on yesterday would open with
   * the gates lifted and nothing on screen to put them back. A mode you cannot
   * leave is worse than one you cannot enter. So the shell decides the VALUE
   * and every reader below sees `false`, including the cookie write, which
   * quietly settles that stale flag the first time the guide is opened.
   *
   * Shell, not viewport — "SHELL DECIDES POSTURE, VIEWPORT DECIDES DENSITY".
   * A narrow desk window keeps the switch; the iPad does not have it at any
   * width.
   *
   * Note this is the standing "a control that VANISHES cannot be told from a
   * feature that does not exist" rule being overruled deliberately, by the
   * person who wrote it. What keeps it honest is that nothing left on the
   * tablet names the switch — see the empty state, which drops its own
   * instruction to turn it on.
   */
  const tablet = useShell() === "tablet";
  /**
   * THE CHECKBOX IS PARKED EVERYWHERE, NOT ONLY ON THE TABLET (Mark,
   * 2026-12-08: "I can't remember the last time I needed it … keep the code in
   * place for when we revisit it"). Since `ui/FilterToggle`, switching the
   * filters off already lifts the day gates, which was this mode's FileMaker
   * purpose (`g_IgnoreOrderDayWhenSearching_b`). What only the checkbox could
   * do is lift them UNDER Show and Vendors — "every Bakemark line, any day".
   * It returns when that has a reason, or a better control than a checkbox
   * (a captioned Days menu, an "Any day" beside the date, a Show shortcut —
   * all weighed the same day). Flip this to bring it back; everything behind
   * it — the state, the cookie's `ignore=1`, `toggleIgnoreDays`, the
   * checkbox — is intact. Parked by the tablet's rule above: the VALUE is
   * forced false, so a stale cookie cannot leave the gates lifted with
   * nothing on screen to put them back.
   */
  const ignoreDaysOffered = IGNORE_DAYS_OFFERED && !tablet;
  const ignoreDays = ignoreDaysOffered ? ignoreDaysSetting : false;
  // Which vendors the walk is narrowed to — empty means all of them.
  const [vendors, setVendors] = useState<string[]>(initialVendors);
  // Remembered with the rest of the view since 2026-08-03 (Mark). Seeded from
  // the server like the others, so the first paint is already narrowed rather
  // than showing the whole walk and then snapping — see GuideView.term for why
  // this stopped being a trap.
  const [term, setTerm] = useState(initialTerm);
  /**
   * THE FILTERS HAVE A POWER BUTTON, AND THE SEARCH REFINES THEM (Mark,
   * 2026-12-07). From 2026-11-30 a search paused the filters by itself, which
   * was right when the filters were hiding what you searched for and wrong when
   * you wanted to search WITHIN them. Now the search always refines, and
   * `ui/FilterToggle` between the search box and Show is how you set the
   * filters aside — searching or not. Off, Show, Vendors and Ignore Order Days
   * stay as picked, dimmed (`PAUSED`), and the list is shown as if they were
   * All, every vendor, and every day — the last except on the tablet, which
   * has no day-blind mode at all (see `ignoreDays`). `filter`, `vendors` and
   * `ignoreDays` are still what is remembered and what the Show counts are
   * drawn from; the `shown*` three are what the rows are filtered by.
   */
  const [filtersOffSetting, setFiltersOff] = useState(initialFiltersOff);
  /** The filters are already at their widest, so the button has nothing to do. */
  const filtersIdle =
    filter === "all" && vendors.length === 0 && (ignoreDays || tablet);
  const filtersOff = filtersOffSetting && !filtersIdle;
  const searching = term.trim() !== "";
  const shownFilter: GuideFilter = filtersOff ? "all" : filter;
  const shownVendors = useMemo(() => (filtersOff ? [] : vendors), [filtersOff, vendors]);
  const shownIgnoreDays = ignoreDays || (filtersOff && !tablet);
  // Grouping is client-side only — the rows are already loaded, so switching
  // between the walk, an A–Z list and a per-vendor view costs nothing.
  const [grouping, setGrouping] = useState<GuideGrouping>(initialGrouping);

  /**
   * Which item blocks are open on their other sources for the day. Held here
   * and nowhere else: expansion does not stick (Mark, 2026-07-26) — not across
   * a filter change, a regrouping, or a reload. It's a glance, not a setting,
   * and a guide that came back with a scatter of items pre-opened would be
   * lying about where you'd got to. Keys are (group, item) — see expansionKey.
   *
   * ONE EXCEPTION (Mark, 2026-10-06): an idle lock gives the guide back exactly
   * as it was, and the open items are part of that — the scroll position it
   * also restores was measured WITH them open. So this is `lib/viewMemory`
   * rather than `useState`, keyed by the list like the scroll key above. That
   * also keeps them across a trip to an item and back, which is the same
   * argument; a reload still starts closed.
   */
  const [openKeys, setOpenKeys] = useRememberedView<string[]>(
    `guide.expanded:${locationId}:${guideDate}:${weekday}`,
    NONE_OPEN
  );
  const expanded = useMemo(
    () => new Set(Array.isArray(openKeys) ? openKeys : NONE_OPEN),
    [openKeys]
  );
  const setExpanded = (next: Set<string>) => setOpenKeys([...next]);

  function toggleExpanded(key: string) {
    const next = new Set(expanded);
    if (!next.delete(key)) next.add(key);
    setExpanded(next);
  }

  /**
   * The triangle discloses the day's OTHER sources for one item, so it belongs
   * only on the lists that are narrower than that — Favorites, the working
   * mode (Mark, 2026-07-26), and Will order (Mark, 2026-10-05), where reviewing
   * a decision is exactly when you swap it for another source. Everywhere else
   * it would either mean nothing or mean something different:
   * - All — already shows every day-relevant source; there is nothing behind it.
   * - Skipped — a burn-down of what you haven't looked at. Expanding it mixes
   *   in lines you've already priced, which isn't what that list is for.
   * - Ignore ordering days — the expansion is DEFINED by the day gates and the
   *   switch lifts them, so day-filtering one item inside a day-blind list
   *   would be incoherent; the switch is already this feature's global form.
   *
   * When it's off, the header shows NO triangle at all — not the greyed one.
   * The grey means "this item has no other source today", which is a claim
   * only a narrowed list is in a position to make.
   */
  const canExpand =
    !shownIgnoreDays && (shownFilter === "favorites" || shownFilter === "will_order");

  /** Changing what the list shows drops the expansions with it. */
  function changeFilter(next: GuideFilter) {
    setFilter(next);
    setFiltersOff(false);
    setExpanded(new Set());
  }

  function changeGrouping(next: GuideGrouping) {
    setGrouping(next);
    setExpanded(new Set());
  }

  function toggleIgnoreDays() {
    setIgnoreDays((v) => !v);
    setFiltersOff(false);
    setExpanded(new Set());
  }

  function changeVendors(next: string[]) {
    setVendors(next);
    setFiltersOff(false);
    setExpanded(new Set());
  }

  // Picking a value in any filter (above) switches them back on: choosing a
  // filter is asking for it, and a dimmed picker that changed nothing would be
  // a control that seems broken.
  function toggleFilters() {
    setFiltersOff(!filtersOff);
    setExpanded(new Set());
  }

  // Remember the view for the rest of the browser session. A session cookie
  // (no max-age) is what "until you log out" means here, and signOut clears it.
  useEffect(() => {
    document.cookie = `${GUIDE_VIEW_COOKIE}=${serializeGuideView({
      filter,
      grouping,
      ignoreDays,
      vendors,
      term,
      filtersOff,
    })}; path=/; SameSite=Lax`;
  }, [weekday, filter, grouping, ignoreDays, vendors, term, filtersOff]);

  /**
   * A TAP NEVER WAITS ON THE LAST ONE (Mark, 2026-09-28: the steppers "feel
   * very sluggish"). The number always moved on the tap, but one page-wide
   * `saving` flag disabled EVERY stepper, box and suggestion on the guide
   * until the save came back, so a second tap within the round trip was
   * swallowed and the whole row blinked to 35%. Tapping + three times did not
   * add three.
   *
   * Now nothing is disabled, and each vendor item saves one write at a time:
   * `wanted` holds the latest value asked for while a save is running, and when
   * a save lands the loop sends whatever was asked for since. Firing each tap as
   * its own upsert instead would race — two requests in flight can land in
   * either order, and the database could keep 2 while the screen says 3. A
   * failed save puts back the last value the database is known to hold.
   */
  const wanted = useRef(new Map<string, EntryState>());

  async function commit(row: GuideRow, patch: Partial<EntryState>) {
    const id = row.vendor_item_id;
    const stored = entries.get(id) ?? { on_hand: null, qty_to_order: null };
    const running = wanted.current.has(id);
    const next: EntryState = { ...(wanted.current.get(id) ?? stored), ...patch };

    wanted.current.set(id, next);
    setEntries((prev) => new Map(prev).set(id, next));
    setError(null);
    if (running) return; // the loop below sends it when the current save lands

    setPendingWrites((prev) => new Set(prev).add(id));
    let saved = stored;
    for (;;) {
      const sending = wanted.current.get(id)!;
      const { error } = await supabase.from("order_guide_entries").upsert(
        {
          org_id: orgId,
          location_id: locationId,
          guide_date: guideDate,
          vendor_item_id: id,
          on_hand: sending.on_hand,
          qty_to_order: sending.qty_to_order,
        },
        { onConflict: "location_id,guide_date,vendor_item_id" }
      );
      if (error) {
        // Put the last saved value back rather than leaving a number on
        // screen that isn't in the database.
        wanted.current.delete(id);
        setEntries((prev) => new Map(prev).set(id, saved));
        setError(error.message);
        break;
      }
      saved = sending;
      if (wanted.current.get(id) === sending) {
        wanted.current.delete(id);
        break;
      }
    }
    setPendingWrites((prev) => {
      const rest = new Set(prev);
      rest.delete(id);
      return rest;
    });
  }

  // One function for every line, so a memoised `GuideLine` whose entry did not
  // change skips re-rendering: a tap redraws its own row, not all of them.
  const commitRef = useRef(commit);
  useEffect(() => {
    commitRef.current = commit;
  });
  const onCommit = useCallback(
    (row: GuideRow, patch: Partial<EntryState>) => void commitRef.current(row, patch),
    []
  );

  /**
   * The tier and the search applied, but NOT the vendor filter — what the
   * vendor picker's options and counts are drawn from, so each control's
   * counts are conditioned on the others and never on itself
   * (`lib/filterMenus`' rule, and `vendorFilterOptions` says the same).
   */
  const beforeVendor = useMemo(() => {
    const words = term.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return rows.filter((row) => {
      if (
        !matchesGuideFilter(
          row,
          entries.get(row.vendor_item_id),
          shownFilter,
          weekday,
          shownIgnoreDays
        )
      )
        return false;
      if (words.length === 0) return true;
      const haystack = [
        row.item_name,
        row.vendor_name,
        row.brand,
        row.vendor_item_description,
        row.shop_section,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return words.every((w) => haystack.includes(w));
    });
  }, [rows, entries, term, shownFilter, weekday, shownIgnoreDays]);

  const vendorOptions = useMemo(
    () => vendorFilterOptions(beforeVendor.map((row) => row.vendor_name), vendors),
    [beforeVendor, vendors]
  );

  const visibleRows = useMemo(
    () => beforeVendor.filter((row) => matchesVendorFilter(row.vendor_name, shownVendors)),
    [beforeVendor, shownVendors]
  );

  // Counts on the buttons ignore the search box: they describe the day's work,
  // not whatever you happen to have typed.
  //
  // THE VENDOR FILTER IS NOT A SEARCH TERM, so it DOES narrow them. It is a
  // standing scope with a control on screen naming it, where a term is one
  // lookup you have usually finished with — and while you are walking one
  // supplier's shelf, "189 favorites" is a count of a walk you are not doing.
  const filterCounts = useMemo(() => {
    const counts: Record<GuideFilter, number> = {
      all: 0,
      favorites: 0,
      skipped: 0,
      will_order: 0,
    };
    for (const row of rows) {
      if (!matchesVendorFilter(row.vendor_name, vendors)) continue;
      const entry = entries.get(row.vendor_item_id);
      for (const f of GUIDE_FILTERS) {
        if (matchesGuideFilter(row, entry, f, weekday, ignoreDays)) counts[f] += 1;
      }
    }
    return counts;
  }, [rows, entries, weekday, ignoreDays, vendors]);

  // Leaving the guide for an item must lead back to the guide — and to the day
  // you were walking, not whichever day defaults today.
  // The trail back from an item returns to the DAY you left, which is now one
  // parameter rather than two.
  const here = useMemo(
    () => ({ href: guideHref(guideDate, today), label: "Order Guide" }),
    [guideDate, today]
  );

  /**
   * Last purchase keyed by item-location, so an item header is a map lookup
   * rather than a scan of ~450 rows per header.
   */
  const lastByItemLocation = useMemo(() => {
    const map = new Map<string, LastPurchase>();
    for (const p of lastPurchases) map.set(p.item_location_id, p);
    return map;
  }, [lastPurchases]);

  // Every day-relevant line keyed by item, so an item header can ask "is there
  // anything behind my triangle" without rescanning the whole day.
  const sourceIndex = useMemo(() => daySourceIndex(rows, weekday), [rows, weekday]);

  const sections = useMemo(() => {
    const grouped = groupGuide(visibleRows, grouping);
    return canExpand
      ? applyExpansions(grouped, sourceIndex, expanded, grouping)
      : grouped;
  }, [visibleRows, grouping, canExpand, sourceIndex, expanded]);
  /**
   * WALK THE LIST from the ActionBar: jump to the next line still waiting for a
   * decision, or to the next section band (Mark, 2026-07-29). On a long guide
   * these replace hunting with the scrollbar — the guide is ~190 lines on a
   * Saturday at DF01 and the thing you want is always "the next one".
   *
   * Positions come from the DOM rather than from `sections`, because what the
   * jump needs is where a row physically IS, and only the browser knows that
   * once the item headers, section bands and expansions have laid out. The
   * offset is MEASURED off the masthead and the sticky column labels for the
   * same reason the labels themselves use a live variable: the masthead is 64px
   * open, 32 collapsed, and taller again when it wraps.
   */
  /**
   * Everything pinned above the list, measured rather than assumed — the
   * masthead wraps at iPad widths and the controls band wraps at 1440, so any
   * constant is wrong at some width. The controls band joined this stack on
   * 2026-08-03; miss it out and every jump lands its row underneath the search
   * box.
   */
  function chromeOffset() {
    const header = document.querySelector("header");
    const controls = document.querySelector("[data-guide-controls]");
    const labels = document.querySelector("thead th");
    return (
      (header?.getBoundingClientRect().height ?? 0) +
      (controls?.getBoundingClientRect().height ?? 0) +
      (labels?.getBoundingClientRect().height ?? 0)
    );
  }

  /**
   * NEXT FAVORITE LANDS ON THE ITEM, NOT THE LINE (Mark, 2026-11-23: "so the
   * user can see the inventory item of the order guide item … I have to scroll
   * up to see what inventory item the order guide item is part of";
   * "particularly important when viewing all"). A line says who sells it and
   * what the vendor calls it; WHAT IT IS — the item, and so the par you are
   * ordering against — is its header, which a line-under-the-chrome jump put
   * just out of sight. Under All an item carries every orderable source, so
   * the favorite can sit several lines below its header.
   *
   * So the jump aims at the line's item header — its name a little under the
   * chrome, the header's 48px `pt-12` gap mostly scrolled away — and falls back
   * to the line itself only when the line would not fit on screen below its
   * header (an item with more sources than the window holds), because the line
   * you have to act on matters more than its label.
   */
  function itemAnchor(line: HTMLElement): HTMLElement | null {
    let el = line.previousElementSibling;
    while (el && !(el instanceof HTMLElement && el.matches("tr[data-guide-item]"))) {
      el = el.previousElementSibling;
    }
    return el as HTMLElement | null;
  }

  function scrollToNext(selector: string, toItem = false) {
    const offset = chromeOffset();

    const targets = Array.from(document.querySelectorAll<HTMLElement>(selector));
    if (targets.length === 0) return;

    // Compare in SCROLL space, not viewport space, and clamp to the page's real
    // limit first. Asking "is this row below the chrome?" breaks on the last few
    // rows: the page runs out of room to lift them that high, so they sit below
    // the chrome no matter what and the jump picks the same one forever. Measured
    // 2026-07-29 — the final untouched row parked 516px down and presses 6, 7
    // and 8 all landed on the same pixel. Asking "would this row move me?"
    // instead is the same question everywhere on the page.
    const maxScroll = Math.max(
      0,
      document.documentElement.scrollHeight - window.innerHeight
    );
    const landing = (top: number) =>
      Math.min(maxScroll, Math.max(0, window.scrollY + top - offset));
    // What a press would scroll to for this target: the line, or — for Next
    // favorite — its item header, when the line still fits beneath it.
    const scrollFor = (el: HTMLElement) => {
      const line = el.getBoundingClientRect();
      if (!toItem) return landing(line.top);
      const header = itemAnchor(el);
      if (!header) return landing(line.top);
      const cell = header.firstElementChild;
      const gap = cell ? parseFloat(getComputedStyle(cell).paddingTop) || 0 : 0;
      const top = header.getBoundingClientRect().top + Math.max(0, gap - 12);
      const fits = line.bottom - top <= window.innerHeight - offset - 16;
      return landing(fits ? top : line.top);
    };

    // Nothing further down means you're at the end, so wrap: on a burn-down the
    // answer to "no more after here" is the first one still outstanding.
    // Two favorites under one item that both fit share a landing, so the second
    // never "moves" you and the press goes on to the next item — it is already
    // on screen under the header you are looking at. Every press either scrolls
    // further down or wraps, so the walk cannot get stuck.
    // "Below here" means below where a glide still in flight is heading, so a
    // second press mid-glide goes on to the one after rather than re-finding it.
    const from = glideDestination();
    const next = targets.find((el) => scrollFor(el) > from + 2) ?? targets[0];

    // A GLIDE, not a jump (Mark, 2026-11-23: "fast, but … an obvious scroll and
    // not a snap"). It was instant until then, on the design system's
    // near-zero-motion rule; a snap left you unsure which way the page had
    // gone. Hand-driven, not `behavior: "smooth"`, which silently did nothing
    // in one Chromium build — see lib/glideScroll.
    glideScrollTo(scrollFor(next));
  }

  /**
   * TAKE ME TO THAT ITEM IN THE WALK (Mark, 2026-08-22 — "go to the inventory
   * item on the order guide").
   *
   * The requests band names an item; this is how you get to the row that lets
   * you order it. Not a link to `/items/[id]` — the list screen offers that,
   * and it is the right destination there, but from the guide the useful place
   * is fifteen feet down this page rather than a different screen.
   *
   * Three outcomes, in the order they are tried:
   *
   *   1. The row is on screen — scroll to it, under the chrome.
   *   2. It is somewhere in today's guide but this VIEW is hiding it, which the
   *      filter and the search box are the two ways of doing. Both are widened
   *      and the scroll is deferred to the render that follows. The change is
   *      deliberately visible — the tab moves to All and the search box empties
   *      — because a jump that silently rearranged the screen would be worse
   *      than one that explained nothing.
   *   3. It is not on today's guide at all, which is decided SYNCHRONOUSLY off
   *      `rows` (every orderable line for this weekday) rather than by looking
   *      for a row that was never going to appear. Saying so beats widening
   *      two controls to no effect.
   */
  const pendingJump = useRef<string | null>(null);

  function scrollToItem(itemId: string): boolean {
    const row = document.querySelector<HTMLElement>(
      `tr[data-guide-item="${itemId}"]`
    );
    if (!row) return false;
    const maxScroll = Math.max(
      0,
      document.documentElement.scrollHeight - window.innerHeight
    );
    window.scrollTo({
      top: Math.min(
        maxScroll,
        Math.max(0, window.scrollY + row.getBoundingClientRect().top - chromeOffset())
      ),
      behavior: "auto",
    });
    return true;
  }

  function jumpToItem(itemId: string) {
    setJumpMiss(null);
    if (scrollToItem(itemId)) return;

    // Not rendered. Is it even here today?
    if (!rows.some((r) => r.inventory_item_id === itemId)) {
      setJumpMiss(itemId);
      return;
    }

    // It is — so something in the view is hiding it. Widen both, and scroll on
    // the other side of the render. A ref rather than state, so this never
    // becomes a set-state-in-effect.
    pendingJump.current = itemId;
    if (term) setTerm("");
    changeFilter("all");
  }

  useEffect(() => {
    const itemId = pendingJump.current;
    if (!itemId) return;
    pendingJump.current = null;
    // One more miss here is possible in principle — an item orderable today
    // that even the All tier will not show — and it reports rather than
    // scrolling nowhere.
    if (!scrollToItem(itemId)) setJumpMiss(itemId);
    // Runs after the widened view has rendered; the deps are what widened.
  }, [filter, term]); // eslint-disable-line react-hooks/exhaustive-deps

  // What the two jumps have to aim at, so each button can say when there's
  // nowhere to go. Counted off the same data the list renders from.
  // Next favorite aims at the Skipped set — favorites still untouched — not
  // at every empty box, or under All it would stop on every other source.
  const favoritesLeft = visibleRows.filter((row) =>
    matchesGuideFilter(row, entries.get(row.vendor_item_id), "skipped", weekday, shownIgnoreDays)
  ).length;
  const sectionCount = sections.filter((section) => section.showHeader).length;

  const totals = useMemo(() => vendorTotals(rows, entries), [rows, entries]);
  /** The same running figures by vendor id, for the band that heads each
   *  vendor when the guide is grouped that way. */
  const totalByVendor = useMemo(
    () => new Map(totals.map((t) => [t.vendor_id, t.subtotal])),
    [totals]
  );
  const grandTotal = totals.reduce((sum, t) => (t.short ? sum : sum + t.subtotal), 0);
  const shortTotal = totals.reduce((sum, t) => (t.short ? sum + t.subtotal : sum), 0);

  /**
   * ZERO SECTION (from the FMP original): mark the section's still-untouched
   * SHOULD-ORDER lines explicitly zero, so "not ordering" is a decision on
   * record rather than a gap (Mark, 2026-07-25). Lines that weren't today's
   * work stay untouched, and entered quantities are never overwritten —
   * zeroing is for what you walked past, not what you chose.
   *
   * THEN IT MOVES ON TO THE NEXT SECTION (Mark, 2026-11-23: "This would avoid
   * having to tap 'zero section' then 'next section' repeatedly"). Zeroing is
   * the last thing you do in a section, so the band that follows the one you
   * pressed comes up under the chrome — the one after THIS band in the walk,
   * not whichever is next below the scroll, which is what Next section asks.
   * It moves on even when there was nothing left to zero, because the press
   * still means "done here". The last section stays put rather than wrapping
   * to the top: there is nothing after it to walk. Nothing moves on a failed
   * write, so the error is seen where it happened.
   */
  const [zeroing, setZeroing] = useState<string | null>(null);
  const pendingSection = useRef<string | null>(null);
  // Bumped to run the scroll effect below once the zeroed lines have rendered.
  const [sectionTick, setSectionTick] = useState(0);

  function moveOnFrom(band: Element | null) {
    let el = band?.nextElementSibling ?? null;
    while (el && !el.matches("tr[data-guide-section]")) el = el.nextElementSibling;
    const key = el?.getAttribute("data-guide-section");
    if (!key) return;
    // After the render: under Skipped, the lines just zeroed leave the view
    // and the next band rises, so its position is only known afterwards.
    pendingSection.current = key;
    setSectionTick((n) => n + 1);
  }
  useEffect(() => {
    const key = pendingSection.current;
    if (!key) return;
    pendingSection.current = null;
    const band = document.querySelector<HTMLElement>(
      `tr[data-guide-section="${CSS.escape(key)}"]`
    );
    if (!band) return;
    // The same glide as Next section, which this press stands in for.
    glideScrollTo(window.scrollY + band.getBoundingClientRect().top - chromeOffset());
  }, [sectionTick]);

  async function zeroSection(sectionKey: string, lines: GuideRow[], band: Element | null) {
    const untouched = lines.filter(
      (row) =>
        row.should_order &&
        (entries.get(row.vendor_item_id)?.qty_to_order ?? null) === null
    );
    if (untouched.length === 0) {
      moveOnFrom(band);
      return;
    }

    setZeroing(sectionKey);
    setError(null);
    const { error } = await supabase.from("order_guide_entries").upsert(
      untouched.map((row) => ({
        org_id: orgId,
        location_id: locationId,
        guide_date: guideDate,
        vendor_item_id: row.vendor_item_id,
        on_hand: entries.get(row.vendor_item_id)?.on_hand ?? null,
        qty_to_order: 0,
      })),
      { onConflict: "location_id,guide_date,vendor_item_id" }
    );
    setZeroing(null);
    if (error) {
      setError(error.message);
      return;
    }
    setEntries((prev) => {
      const next = new Map(prev);
      for (const row of untouched) {
        const current = next.get(row.vendor_item_id);
        next.set(row.vendor_item_id, {
          on_hand: current?.on_hand ?? null,
          qty_to_order: 0,
        });
      }
      return next;
    });
    moveOnFrom(band);
  }

  /**
   * CLEAR THE WHOLE DAY — reset every line of this location's guide for this
   * date back to untouched: quantities entered, quantities explicitly zeroed,
   * and on-hand counts alike (Mark, 2026-07-26 — a full reset of the walk, not
   * just the order column).
   *
   * An UPDATE to nulls rather than a DELETE, because `order_guide_entries` has
   * select/insert/update policies and no DELETE policy (migration 001) — a
   * delete from the app would match zero rows and report success. Nulling is
   * equivalent anyway: every reader treats a (null, null) row exactly as it
   * treats an absent one.
   *
   * Scoped by location + date, not by the loaded rows, so it also clears
   * entries against vendor items that have since stopped being orderable and
   * so aren't on screen to be seen. Any member may do it — that's what the
   * update policy allows, and whoever can walk the guide can restart it.
   */
  const [clearing, setClearing] = useState(false);

  const dayTally = useMemo(() => {
    let entered = 0;
    let zeroed = 0;
    let counted = 0;
    for (const entry of entries.values()) {
      const qty = entry.qty_to_order;
      if (qty !== null && Number(qty) > 0) entered += 1;
      else if (qty !== null) zeroed += 1;
      if (entry.on_hand !== null) counted += 1;
    }
    return { entered, zeroed, counted, total: entered + zeroed + counted };
  }, [entries]);

  async function clearGuide() {
    const parts = [
      dayTally.entered > 0
        ? `${dayTally.entered} order quantit${dayTally.entered === 1 ? "y" : "ies"}` +
          ` worth ${money(grandTotal + shortTotal)}`
        : null,
      dayTally.zeroed > 0 ? `${dayTally.zeroed} zeroed line${dayTally.zeroed === 1 ? "" : "s"}` : null,
      dayTally.counted > 0
        ? `${dayTally.counted} on-hand count${dayTally.counted === 1 ? "" : "s"}`
        : null,
    ].filter(Boolean);

    if (
      !(await confirmDialog({ ...splitConfirmMessage(`Clear the whole guide for ${guideDate} at ${locationCode}?\n\n` +
          `This resets every line to untouched, discarding ${parts.join(", ")}.` +
          `\n\nPurchase orders already generated are not affected. This cannot be undone.`), confirmLabel: "Clear guide", tone: "danger" }))
    )
      return;

    setClearing(true);
    setError(null);
    const { error } = await supabase
      .from("order_guide_entries")
      .update({ on_hand: null, qty_to_order: null })
      .eq("location_id", locationId)
      .eq("guide_date", guideDate);
    setClearing(false);

    if (error) {
      setError(error.message);
      return;
    }
    setEntries(new Map());
  }

  // Is there a band above the guide at all? A band shows only when it holds
  // something (Mark, 2026-09-10: "if there are no reminders or requests, you
  // don't need to say it on screen").
  // A purchaser always gets the row: with no reminder due, its left column is
  // the "Add reminder" line (Mark, 2026-09-10).
  const bands = reminders.length > 0 || requests.length > 0 || canGeneratePos;

  /**
   * The Actions menu's rows. Generate POs leads (the walk's end point, spec §2
   * step 3) and Clear Guide… is last and red, being the one that throws work
   * away. Next Favorite / Next Section are NOT here (Mark, 2026-09-14): the
   * tablet has them in its top bar and the desk does not need them. A row with
   * nothing to act on is dead, never absent.
   */
  function guideMenuItems(openGenerate: (() => void) | null): ActionMenuItem[] {
    const items: ActionMenuItem[] = [];
    if (openGenerate) {
      items.push({
        label: "Generate POs…",
        onSelect: openGenerate,
        disabled: totals.length === 0,
      });
    }
    items.push({
      label: "Clear Guide…",
      onSelect: () => void clearGuide(),
      disabled: clearing || dayTally.total === 0,
      danger: true,
      separatorBefore: items.length > 0,
    });
    return items;
  }

  /**
   * ON A TABLET, NEXT FAVORITE AND NEXT SECTION LIVE IN THE TOP BAR (Mark,
   * 2026-09-10: "should move to the upper nav bar on tablets, with an '>>'
   * glyph for each and with text 'favorite' and 'section'"), seated through
   * `lib/tabletBarActions` and gone from the bottom ActionBar. REFRESH is in the
   * bar too, right after Home (Mark, 2026-09-10: "move the refresh button into
   * the top nav bar. use an appropriate glyph", then "next to the home button")
   * — Material Symbols `refresh`. On the desk it stays a link above the title,
   * the masthead having no seat for a command.
   *
   * Published on EVERY render, because the handlers are fresh closures; the
   * slot re-renders the bar only when a word, a disabled state or a tooltip
   * changes, and refreshes the handlers in place otherwise. The seat is given
   * back on unmount, or leaving the guide would leave its buttons in the bar.
   */
  useEffect(() => {
    if (!tablet) return;
    publishBarActions([
      {
        key: "refresh",
        word: refreshing ? "Refreshing" : "Refresh",
        icon: ICON_REFRESH,
        onClick: refresh,
        disabled: refreshing,
        title: "Reload this guide, counts from other devices included",
        side: "leading",
      },
      {
        key: "favorite",
        word: "Favorite",
        icon: ICON_DOUBLE_CHEVRON_RIGHT,
        onClick: () => scrollToNext("tr[data-next-favorite]", true),
        disabled: favoritesLeft === 0,
        title:
          favoritesLeft === 0
            ? "Every favorite in this view has an order quantity or an explicit zero"
            : "Scroll to the next favorite with an empty order box — " + favoritesLeft + " left",
      },
      {
        key: "section",
        word: "Section",
        icon: ICON_DOUBLE_CHEVRON_RIGHT,
        onClick: () => scrollToNext("tr[data-guide-section]"),
        disabled: sectionCount === 0,
        title:
          sectionCount === 0
            ? "Nothing to jump to in this view"
            : "Scroll to the next " +
              (grouping === "vendor" ? "vendor" : "shop section") +
              " — " +
              sectionCount +
              " in this view",
      },
    ]);
  });
  useEffect(() => (tablet ? () => publishBarActions(null) : undefined), [tablet]);

  return (
    // The two FIXED children — the command bar and the back-to-top disc — sit
    // OUTSIDE the spacing container, and that placement is load-bearing.
    // Tailwind's space-y-4 compiles to `margin-block-end` on every child except
    // the LAST one, and for a fixed box with bottom:0 it's the MARGIN edge that
    // lands on the viewport bottom. So while the bar was the last child it was
    // fine, and the moment the disc rendered after it the bar picked up 16px of
    // bottom margin and lifted 16px off the floor — footer jumping, a strip of
    // content scrolling through the gap underneath, and the bar's top rising
    // into the disc (Mark, 2026-07-29). Vertical rhythm means nothing to a fixed
    // element; keeping them out of the container is the fix, not zeroing the
    // margin, because the next fixed child would hit it all over again.
    //
    // -mt-8 collapsed, cancelling the page gutter's 32px top padding exactly
    // (layout.tsx, py-8). With the shelf gone that padding is the last thing
    // left between the strip and the column labels, and against a 32px strip a
    // 32px band of nothing reads as shelf that failed to hide. The labels' own
    // py-3 is the breathing room they need. Only this screen does it: every
    // other page keeps its title and filters when the chrome collapses, so
    // their top padding isn't leftover.
    //
    // NO FOOTER (Mark, 2026-09-14): the ActionBar's commands moved to the
    // Actions menu in the title row, so the page no longer pads for a bar.
    <>
    <div className="space-y-4">
      {/* The shelf — everything above the list: the title, the day picker,
          the vendor totals and the filters. It used to hide with the
          masthead's collapse toggle, on the argument that these are all
          things you set BEFORE you start walking; that toggle is gone
          (Mark, 2026-08-02) and so is the hiding. */}
      {/* Title block. The count sits UNDER the title and leads with the shop
          (Mark, 2026-09-03) — `PurchaseOrderList`'s header, which is this
          module's model. It rode BESIDE the title from 2026-07-29 until then. */}
      <div className="space-y-3">
        {/* ON THE DESK, REFRESH SITS ABOVE THE TITLE ROW, right-aligned. On a
            tablet it is in the top bar (see the `publishBarActions` effect). */}
        {!tablet && (
          <div className="flex justify-end">
            <button
              onClick={refresh}
              disabled={refreshing}
              className="text-[12px] uppercase tracking-[0.12em] text-subtle underline decoration-neutral-400 underline-offset-[3px] hover:decoration-neutral-900 disabled:no-underline disabled:opacity-60"
            >
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        )}
        <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
          {/* The module's model header (`PurchaseOrderList`): the count sits
              UNDER the title and leads with the shop. */}
          <div>
            <h1 className="text-[28px] font-bold uppercase leading-tight tracking-[-0.02em]">
              Order Guide
            </h1>
            <p className="mt-1 text-[12px] uppercase tracking-[0.12em] text-subtle">
              {locationCode} · {visibleRows.length} of {rows.length} vendor items
            </p>
          </div>

          {/* THE DAY PICKER IS AT THE RIGHT, TOP-ALIGNED, in the Mac look
              (Mark, 2026-09-10: "make the date picker macos style, and align it
              to the right") — the identity row's command position, and the
              only thing there. Today sits before the weekday, so the box keeps
              its place whether or not that link is showing. */}
          <div className="ml-auto flex flex-wrap items-center gap-x-6 gap-y-2">
            <span className="flex items-center gap-2">
              {guideDate !== today && (
                <Link
                  href={guideHref(today, today)}
                  className="text-[12px] uppercase tracking-[0.12em] text-ink underline decoration-neutral-400 underline-offset-[3px] hover:decoration-neutral-900"
                >
                  Today
                </Link>
              )}
              <span
                className={`px-1.5 text-[14px] font-semibold uppercase tracking-[0.06em] ${
                  guideDate === today ? "text-subtle" : "bg-mark-fill text-ink"
                }`}
              >
                {WEEKDAY_LABELS[weekday - 1]}
              </span>
              <DateField
                variant="title"
                ariaLabel="The day this guide is showing"
                value={guideDate}
                onChange={(next) => router.push(guideHref(next ?? today, today))}
              />
            </span>

            {/* THE SCREEN'S COMMANDS ARE ONE ACTIONS MENU, right of the day
                picker (Mark, 2026-09-14), replacing the bottom ActionBar.
                `GeneratePos` keeps its dialog and hands its row out through
                its `trigger` render prop, so the menu is drawn INSIDE it. */}
            {canGeneratePos ? (
              <GeneratePos
                totals={totals}
                locationId={locationId}
                guideDate={guideDate}
                weekday={weekday}
                trigger={(open) => (
                  <ActionMenu
                    items={guideMenuItems(open)}
                    label={clearing ? "Clearing…" : "Actions"}
                    disabled={clearing}
                    ariaLabel="Order guide actions"
                  />
                )}
              />
            ) : (
              <ActionMenu
                items={guideMenuItems(null)}
                label={clearing ? "Clearing…" : "Actions"}
                disabled={clearing}
                ariaLabel="Order guide actions"
              />
            )}
          </div>
        </div>

        {/* The guide is the screen the shop is walked on, so a view it can't
            read must not take it down — every row, quantity and total above
            still renders and only the last-purchase line is missing. But it
            isn't swallowed either: an absent line and "never ordered here" look
            identical, so without this the headers would quietly assert
            something false about every item. One muted sentence, gone the
            moment 048 lands. */}
        {lastPurchaseError && (
          <p className="text-[12px] text-subtle">
            Last-ordered is unavailable — {lastPurchaseError}
          </p>
        )}

      </div>

      {/* THE HEADER'S TWO COLUMNS (Mark, 2026-08-22): what's due on the left,
          what the shop has asked for on the right. BELOW THE TITLE ROW since
          2026-09-10 (Mark: "can the reminder/requests row be placed below the
          identity row?"), where they were above the whole shelf.

          `items-start`, so the taller column does not stretch the shorter one
          into a box of white space — these are two lists that happen to be
          side by side, not two halves of one card.

          An EMPTY list renders no band (Mark, 2026-09-10). With no reminder
          due, the left column holds just "Add reminder", top-left, beside the
          requests (Mark, the same day). */}
      {bands && (
      <div className="grid gap-4 md:grid-cols-2 md:items-start">
        <Reminders
          reminders={reminders}
          guideDate={guideDate}
          locationId={locationId}
          orgId={orgId}
          // Both dismissing and writing are UPDATEs/INSERTs on
          // purchase_reminders, which 001's generic policy makes purchaser+ —
          // the same gate that decides whether POs can be generated.
          canWrite={canGeneratePos}
        />
        <GuideRequests
          requests={requests}
          userId={userId}
          canResolve={canResolveRequests}
          onJumpToItem={jumpToItem}
          jumpMiss={jumpMiss}
        />
      </div>
      )}

      {/* Vendor totals bar — the guide's central instrument (§4.2). No rules
          above or below and no sentence while it is empty (Mark, 2026-09-10),
          and WILL ORDER IS HIDDEN AT $0 (Mark, the same day) — unless an
          under-minimum vendor is holding money back, which it still names. So
          with nothing ordered the bar is not there at all. */}
      {(totals.length > 0 || grandTotal > 0 || shortTotal > 0) && (
      <div className="flex flex-wrap items-center gap-4">
        {totals.map((t) => (
            <span
              key={t.vendor_id}
              title={
                t.short
                  ? `Under the ${money(t.minimum)} minimum — this vendor generates no PO`
                  : undefined
              }
              className={`inline-flex items-baseline gap-3 border border-ink px-4 py-2 ${
                t.short
                  ? "bg-[var(--rf-red-200)]"
                  : "bg-[var(--rf-green-200)]"
              }`}
            >
              <span className="text-[12px] font-semibold uppercase tracking-[0.06em]">
                {t.vendor_name}
              </span>
              <span className="text-[13px] tabular-nums">
                {money(t.subtotal)}
                {t.minimum !== null ? ` / ${money(t.minimum)}` : ""}
              </span>
            </span>
        ))}

        {(grandTotal > 0 || shortTotal > 0) && (
        <span className="ml-auto inline-flex items-baseline gap-3">
          <span className="text-[12px] uppercase tracking-[0.12em] text-subtle">
            Will order
          </span>
          <span className="text-[22px] font-bold tabular-nums tracking-[-0.01em]">
            {money(grandTotal)}
          </span>
          {shortTotal > 0 && (
            <span
              className="text-[12px] uppercase tracking-[0.12em] text-accent"
              title="Vendors under their minimum"
            >
              +{money(shortTotal)} blocked
            </span>
          )}
        </span>
        )}
      </div>
      )}

      {/* THE CONTROLS STAY ON SCREEN FOR THE WHOLE WALK (Mark, 2026-08-03:
          "I would like to still have access to the search and filters when
          scrolling down the order guide"). Everything else in the shelf — the
          title, the day picker, the totals bar — is something you set before
          you take a step, so it scrolls away; these three you reach for
          mid-walk, and the guide is 66,000px long.

          It publishes its measured height (see usePublishedHeight) and the
          column labels below offset against the SUM, so the two bands stack
          instead of overlapping. Measured, not a constant: this row wraps to a
          second line the moment "Group by" can't share it, which at 1440 it
          already can't.

          z-30 puts it over the labels (20) and under the masthead (50). The
          ActionBar and BackToTop share 30 and never meet it — they live at the
          bottom of the viewport. */}
      <div
        ref={controlsRef}
        data-guide-controls=""
        className="sticky top-[var(--rf-header-h)] z-30 bg-white py-3"
      >
      {/* ONE ROW OF CONTROLS OVER A ROW FOR THE SWITCH (Mark, 2026-09-10:
          "make the search bar width flexible so all elements can fit in a
          single row … except ignore ordering days - that should be on a
          second row").

          THE SEARCH BOX IS WHAT FLEXES, and that is what makes the single row
          a rule rather than a hope: it is the one control here with no natural
          width — the three pickers are as wide as their vocabularies and the
          switch is as wide as its words — so giving it the leftover is the
          only arrangement that fits every window without a breakpoint. It is
          `flex-1` in a pen with a floor; below that floor the row wraps, which
          is the honest failure. And a CEILING of 18rem (Mark, 2026-09-10:
          "there should be a maximum width") — the width every other search
          box in the app tops out at, so on a wide window the leftover stays
          empty rather than becoming an 885px box for a one-word term.

          `fullWidth` on the input is not decoration: `TextInput`'s wrapper
          SHRINK-WRAPS, so a `w-full` on the input alone resolves against a
          span that is itself sized by the input and the pair settles at ~20
          characters. That prop is what stretches the wrapper.

          `items-end` levels the BOXES, so the search sits on the same line as
          three fields that each carry a caption above them. */}
      <div className="flex flex-wrap items-end gap-4 text-sm">
        <TextInput
          value={term}
          onValueChange={setTerm}
          aria-label="Jump to item, vendor or section"
          clearLabel="Clear the search"
          search
          icon={<SearchGlyph />}
        />

        {/* THE BUTTON SITS FLUSH ON BOTH SIDES (Mark, 2026-12-07: "remove the
            gap", first against Show, then against the search box). Against
            Show it is one gapless flex pair; against the search, `-ml-4` takes
            back the row's gap-4, because putting the search inside the pair
            would let the pair claim the search's flexible width and push
            Vendors and Group by right. The cost: if the row ever wraps at this
            point, the pair hangs 16px past the left margin — it does not at
            any window the guide is used in. */}
        <div className="-ml-4 flex items-end">
        <FilterToggle on={!filtersOff} idle={filtersIdle} onToggle={toggleFilters} />

        {/* EVERY PICKER IS CAPTIONED NOW (Mark, 2026-09-10: "put labels above
            the picklists"), which retires the argument made the day before
            that only Group by needed one. It was right about Group by and
            wrong to stop there: at rest these read "Favorites", "All vendors"
            and "Shop section", three values of three different dimensions with
            nothing on screen saying which is which, where four tabs and a
            segmented bar had at least shown their whole vocabulary. The
            caption is what a collapsed control gives up, so it is what a
            collapsed control has to state.

            Above rather than beside — `/items`' Last-ordered rule (Mark,
            2026-08-01): a caption to the left starts the control 130px in, so
            it no longer lines up with the box above it, and stacked, every
            control in the row begins on one margin.

            The captions are VISUAL. Each control keeps its own `ariaLabel`,
            which is longer and better ("Which vendors to walk"), so nothing is
            announced twice. */}
        <ControlField label="Show" className={filtersOff ? PAUSED : undefined}>
          {/* A LIST RATHER THAN FOUR TABS (Mark, 2026-09-10), which is the
              conversion `/bills` already made for its Due tabs and is made
              here for that one's reason: this band is the one thing on the
              guide that must stay on screen for a 66,000px walk, and four tabs
              plus three groupings plus a search box plus a vendor set plus a
              switch is more than a row can hold.

              THE COUNTS RIDE AS HINTS, which is where the tabs carried them
              and where `/bills` put them. What that costs is the count of
              the tier you are ON at rest — the burn-down when you are working
              Skipped down to zero — and what it buys is that all four are
              still one tap away, conditioned exactly as before.

              NO FIND BOX, and it needs no asking for: `PickList` grows one
              past eight options or with `allowNew`, and this is four of a
              closed vocabulary. Same for the two beside it. */}
          <PickList
            ariaLabel="Guide filter"
            variant="field"
            // Re-choosing the tier on show switches the filters back on.
            repick
            value={filter}
            onPick={(next) => {
              // Below the rule, the two shortcuts: a filter and a grouping in
              // one pick, and back to the top of the walk, since a new view
              // starts there (Mark, 2026-11-23). Above it, the filter alone.
              const shortcut = GUIDE_VIEW_SHORTCUTS.find((v) => v.value === next);
              if (shortcut) {
                setFilter(shortcut.filter);
                setFiltersOff(false);
                setGrouping(shortcut.grouping);
                setExpanded(new Set());
                window.scrollTo({ top: 0, behavior: "auto" });
              } else {
                changeFilter(next as GuideFilter);
              }
            }}
            options={[
              ...GUIDE_FILTERS.map((f) => ({
                value: f,
                label: GUIDE_FILTER_LABEL[f],
                hint: String(filterCounts[f]),
              })),
              ...GUIDE_VIEW_SHORTCUTS.map((v, i) => ({
                value: v.value,
                label: v.label,
                separatorBefore: i === 0,
                command: true,
              })),
            ]}
            fit
          />
        </ControlField>
        </div>

        {/* A SET, not a one-of-N — "BakeMark and Chefs Warehouse" is a real
            way to walk, and a day at DF01 spans dozens of vendors, so the
            picker grows its own find box past eight. It sits with the tier
            because it NARROWS the list.

            IT NARROWS THE LIST AND NOTHING ELSE. The vendor totals bar and
            Generate POs read every row (`totals` is computed from `rows`), so
            a filtered walk can never quietly produce a partial order or read
            as under a minimum it has met. */}
        <ControlField label="Vendors" className={filtersOff ? PAUSED : undefined}>
          <PickSet
            options={vendorOptions}
            value={vendors}
            onChange={changeVendors}
            allLabel="All vendors"
            noun="vendors"
            label="Which vendors to walk"
            className="max-w-[15rem]"
            minWidth={240}
          />
        </ControlField>

        {/* LAST IN THE ROW, which is where it has been since 2026-07-29:
            everything left of it narrows the list — the search, the tier, the
            vendors, and the switch below — and this one only rearranges what
            survived, so it reads better as its own thing at the far end than
            as a fourth filter. It no longer needs `ml-auto` to get there: the
            flexible search eats the leftover, so there is none for an auto
            margin to claim and the row's own order is what puts this at the
            right edge. */}
        <ControlField label="Group by">
          <PickList
            ariaLabel="Group by"
            variant="field"
            value={grouping}
            onPick={(next) => changeGrouping(next as GuideGrouping)}
            options={GUIDE_GROUPINGS.map((mode) => ({
              value: mode,
              label: GROUPING_LABEL[mode],
            }))}
            fit
          />
        </ControlField>

        {/* The escape hatch from the day gates (FMP's "ignore order day"):
            every orderable line, whenever you'd normally buy it. A mode you
            leave on, not an action you fire.

            A CHECKBOX, TO THE RIGHT OF GROUP BY (Mark, 2026-09-11), which
            reverses its own row of 2026-09-10 — and what makes that reversal
            fit is the same edit: as a 46px switch under a sentence-cased
            "Ignore ordering days" it was the widest thing here and had to wrap,
            where a 24px box beside "Ignore Order Days" is about half that. It
            was also the last hand-rolled switch in the app, which the
            2026-09-11 "there are no switches" sweep had missed because it was a
            `role="switch"` button rather than a `ui/Switch`.

            `pb-0.5` lifts it onto the FIELDS' line: `items-end` levels boxes,
            and a 36px `PickList` in a `ControlField` sits on the row's floor
            while a 24px box centred in its own 36px row does not.

            AND ON A TABLET IT IS NOT HERE AT ALL (Mark, 2026-09-10) — see
            `ignoreDays`, where the mode rather than the widget is what the
            shell drops. */}
        {ignoreDaysOffered && (
          <div className={`pb-0.5 ${filtersOff ? PAUSED : ""}`}>
            <Checkbox
              size="lg"
              checked={ignoreDays}
              onChange={toggleIgnoreDays}
              title="Show every orderable line, regardless of vendor or item ordering days"
              className="text-[12px] font-semibold uppercase tracking-[0.06em] text-body hover:text-ink"
            >
              Ignore Order Days
            </Checkbox>
          </div>
        )}
      </div>

      </div>

      {/* Deliberately OUTSIDE the shelf: a failed write is the one thing up
          here that isn't a control, and it has to reach you whether or not the
          chrome is collapsed. */}
      {error && <p className="text-sm text-accent">{error}</p>}

      {sections.length === 0 ? (
        <p className="pt-4 text-sm text-muted">
          {searching
            ? filtersOff || filtersIdle
              ? "No lines match the search."
              : "No lines match the search with the filters on."
            : filter === "favorites" || filter === "skipped"
            ? "No favorites for this day — nothing here has it in the vendor, item, and favorite order days. Switch to All to see everything orderable this day."
            : shownIgnoreDays
              ? "No lines match. Every orderable line is listed — check the search box."
              : tablet || filtersIdle
                ? // Nothing on screen widens the days here — the tablet has no
                  // day-blind mode, and an idle toggle has nothing to switch
                  // off — and a sentence pointing at a control that does
                  // nothing is worse than no sentence at all.
                  "No lines for this day — no vendor takes orders and no item is scheduled."
                : "No lines for this day — no vendor takes orders and no item is scheduled. Switch the filters off to see everything orderable."}
        </p>
      ) : (
        // The list is in the PAGE's flow — no pane, no second scrollbar (Mark,
        // 2026-07-29). It used to scroll in its own height-capped box, which
        // meant a wheel moved the shelf or the lines depending on where the
        // pointer happened to be, and the cap was a hand-tuned guess at the
        // shelf's height that left a band of dead space above the ActionBar
        // whenever the guess was wrong. One scroller can't disagree with
        // itself. No outer box — the sticky head's 2px rule is the structure.
        <table className="w-full border-collapse text-[15px]">
          <thead>
            {/* Sticky to the VIEWPORT now that nothing else scrolls, parked
                directly under the masthead — so the labels follow the chrome
                when it collapses (88px → 32px) instead of needing a constant.
                On the cells, since Safari won't make a <thead>/<tr> a sticky
                container. */}
            <tr className="text-left text-[12px] uppercase tracking-[0.12em] text-subtle">
              {[
                ["Vendor", ""],
                // Description CARRIES the pack, stacked beneath it (Mark,
                // 2026-07-29) — the same shape as this row's first cell, where
                // brand and delivery day sit under the vendor name. Two
                // columns' worth of information in one column's width, and
                // labelled for the line that leads it, as Vendor is.
                ["Description", ""],
                ["Price", "text-right"],
                ["On hand", "w-24 text-right"],
                ["Sugg", "w-14 text-right"],
                // The ONE column that gives way, and only below 880px (Mark,
                // 2026-07-29). Two measured facts set that number: the row's
                // seven columns bottom out at 815px of content (Vendor 146,
                // Description 112, Price 76, On hand 98, Sugg 56, Line 105,
                // Order 222), and dropping Line alone takes that to 710 — which
                // is what makes a 768px portrait window fit. Description is the
                // column that absorbs the squeeze on the way down; it is the
                // one that can wrap. Line is the right sacrifice because it's
                // pure arithmetic you can redo in your head, and the totals bar
                // already sums it per vendor. Sugg stays at every width — it's
                // what count mode is FOR, and it earns its 56px on a walk.
                ["Line", "w-28 text-right max-[880px]:hidden"],
                // LAST column on purpose (Mark, 2026-07-27): the stepper is
                // what a thumb reaches for all the way down the walk, so it
                // sits against the right edge and the line total — read, never
                // touched — moves inboard of it.
                //
                // w-64 is a comfort width, not a requirement — the stepper's
                // own floor is 222px. Below 1180 it's dropped so the slack goes
                // to Description instead of padding a column that doesn't need
                // it: measured at 768, that's Description 112 → 131 and 23px
                // off the tallest row. Description is the one column here that
                // can use width, so it should get it.
                ["Order", "w-64 pr-0 text-right max-[1180px]:w-auto"],
              ].map(([label, extra]) => (
                // CELL PADDING TAKES A SECOND STEP AT 880 — px-4 → px-2 → px-1
                // — and it buys the guide a real margin on a small iPad (Mark,
                // 2026-08-10: the 10th-gen "seems to zoom in when changing
                // orientation", while the 12.9" Pro was fine).
                //
                // A table cannot render below its min-content, and the six
                // columns left at this width bottomed out at 795px against the
                // 788px a 820pt portrait iPad has to give. So the guide was
                // ~7px wider than the screen at every rotation — enough for
                // iOS Safari to rescale the page to fit, which is what reads as
                // "it zoomed in". The 12.9" hands it 992px and never came near
                // the floor, which is exactly why one iPad showed it and the
                // other didn't.
                //
                // The padding is the honest lever, because the alternative is
                // dropping another column and the ones left all earn their
                // place (see the notes above — Sugg is what count mode is FOR).
                // 4px a side over six columns takes the floor 795 → 751, so the
                // walk now clears a portrait 10th-gen by ~37px with its full
                // 16px page gutter intact, rather than by 5px with the table
                // overrunning the gutter. Safari sets type slightly wider than
                // Chromium, and that margin is what absorbs it.
                <th
                  key={label}
                  className={`sticky top-[calc(var(--rf-header-h)_+_var(--rf-controls-h))] z-20 bg-white px-4 py-3 font-normal shadow-[inset_0_-2px_0_var(--rf-neutral-900)] max-[1180px]:px-2 max-[880px]:px-1 ${extra}`}
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sections.map((section, sectionIndex) => (
              <Fragment key={section.key}>
                {section.showHeader && (
                  <>
                    {/* A new section gets 64px of nothing above its band. */}
                    {sectionIndex > 0 && (
                      <tr aria-hidden>
                        <td colSpan={7} className="h-16" />
                      </tr>
                    )}
                    <tr className="bg-ink" data-guide-section={section.key}>
                      {/* colSpan stays 8 even where two columns are hidden
                          below 1180px — the browser clamps a colSpan to the
                          real column count, so the band still spans the row. */}
                      <td colSpan={7} className="px-4 py-0 xl:px-8">
                        {/* w-0 min-w-full: SIZE ME FROM THE TABLE, never the
                            table from me. See the item header below for the
                            whole argument — a banner row spans every column, so
                            whatever it can't wrap is added to the table's
                            minimum and pushes the guide off the side of an
                            iPad. A section name is one long word away from
                            doing exactly what the last-purchase line did. */}
                        <div className="flex min-h-20 w-0 min-w-full items-center gap-6">
                          <span className="text-[36px] font-bold uppercase leading-none tracking-[-0.02em] text-white">
                            {section.label}
                          </span>
                          <span className="text-[12px] uppercase tracking-[0.12em] text-white/55">
                            {section.items.length}{" "}
                            {section.items.length === 1 ? "item" : "items"}
                          </span>
                          {/* Grouped by vendor, the band IS that vendor's
                              basket, so it carries the basket's running total
                              against the minimum. The minimum comes off the
                              rows, not `totals`, which has no entry for a
                              vendor with nothing ordered yet. */}
                          {grouping === "vendor" &&
                            (() => {
                              const first = section.items[0]?.lines[0];
                              if (!first) return null;
                              const minimum =
                                first.vendor_minimum === null ? null : Number(first.vendor_minimum);
                              return (
                                <span className="whitespace-nowrap text-[12px] uppercase tracking-[0.12em] tabular-nums text-white/55">
                                  {money(totalByVendor.get(first.vendor_id) ?? 0)}
                                  {minimum !== null
                                    ? ` / $${minimum.toLocaleString("en-US", { maximumFractionDigits: 2 })}`
                                    : ""}
                                </span>
                              );
                            })()}
                          {/* The section's own command lives in its band, as
                              the original had it: an explicit zero for every
                              line you walked past. Entered quantities are
                              never touched. */}
                          <button
                            type="button"
                            disabled={zeroing !== null}
                            onClick={(event) => {
                              const lines = section.items.flatMap((i) => i.lines);
                              void zeroSection(
                                section.key,
                                lines,
                                event.currentTarget.closest("tr")
                              );
                            }}
                            className="ml-auto h-9 border border-white/40 px-4 text-[12px] font-semibold uppercase tracking-[0.06em] text-white transition-colors hover:bg-white hover:text-ink disabled:opacity-35"
                          >
                            {zeroing === section.key ? "Zeroing…" : "Zero section"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  </>
                )}

                {section.items.map((item) => {
                  const itemKey = expansionKey(section.key, item.inventory_item_id);
                  const isOpen = expanded.has(itemKey);
                  return (
                  <Fragment key={item.inventory_item_id}>
                    {/* Item header: bold caps over a 2px black rule. The par
                        used to sit in red on the right, directly above the
                        order boxes, because it's the number you order up TO;
                        it's off behind SHOW_ITEM_PAR while Mark lives without
                        it, leaving only the NO PAR marker for items missing
                        one. What's on the right now is the last purchase. */}
                    {/* `data-guide-item` is what the requests band aims at
                        when you tap an item on a request — see jumpToItem. */}
                    <tr data-guide-item={item.inventory_item_id}>
                      <td colSpan={7} className="px-0 pb-0 pt-12">
                        {/* items-BASELINE, not items-end (Mark, 2026-08-10: the last-purchase
                            text "appears 1 or 2 px lower than the inventory item").
                            It was 2.5px, measured. Bottom-aligning a 12px line
                            against a 22px one lines up their line BOXES, and a
                            line box is font metrics plus half-leading, so the
                            two baselines land apart — which is what the eye
                            reads. Sharing a baseline is the only alignment that
                            makes two different sizes look set on one line. */}
                        {/* w-0 min-w-full, and it is load-bearing on an iPad
                            (Mark, 2026-08-10: content wider than the screen on
                            two of them, and only on this screen).

                            `truncate` is `white-space: nowrap`, and a nowrap
                            element's MIN-CONTENT is its whole string. `min-w-0`
                            doesn't reduce that — it only licenses flex
                            shrinking against a DEFINITE width, and this cell
                            has none: it spans all seven columns of an
                            auto-layout table, so the table's width is being
                            derived FROM this content. The truncation therefore
                            never got a chance to happen; the table just grew.
                            Measured at 820px: the columns' own minimum is
                            795px, and the item headers were forcing 1210 —
                            "STICKER, SAFETY SEAL · last 2026-08-10 · Amazon ·
                            Food Grade Tamper Evident Safety Seal Stickers"
                            being set as one unbreakable line. Every one of the
                            eight widest rows was an item header, which is what
                            named the culprit: the last-purchase subtitle,
                            added the same day.

                            width:0 makes the intrinsic contribution zero (a
                            percentage min-width is ignored while the browser
                            is measuring), then min-width:100% fills the cell
                            once the columns are settled. So the row still
                            spans the table and its 2px rule still runs the
                            full width — the ONLY thing that changes is that it
                            stops voting on how wide the table is, and `truncate`
                            starts doing its job. 1210 → 799 in a 788px box.

                            Anything added to this row from now on inherits
                            that: it can be as long as it likes, and it will be
                            clipped rather than pushing the walk sideways. */}
                        {/* items-END, not baseline (Mark, 2026-08-31). Baseline is right while
                            every child is one line, and wrong the moment the
                            last-purchase label is a paragraph: a flex item's
                            baseline is its FIRST line, so the label pinned its
                            top to the title and hung the rest below — which is
                            what "bottom aligned" was asked for instead. On the
                            bottom edge the block grows UPWARD and its last line
                            stays beside the name. `align-self: last baseline`
                            would express this exactly and is not safe at the
                            Safari 16.4 floor. */}
                        <div className="flex w-0 min-w-full items-end gap-4 border-b-2 border-ink px-4 pb-2 max-[1180px]:px-2 max-[880px]:px-1">
                          {/* items-BASELINE here too, with the triangle opted OUT via self-center.
                            A flex container's baseline comes from its first
                            item that PARTICIPATES in baseline alignment, and
                            the triangle is first in the DOM — so while it
                            participated, the group handed the row the button's
                            baseline instead of the name's and the label landed
                            0.75px high. self-center takes the button out of
                            that chain, which is the point of it: a baseline is
                            for text, and a 28px control has no business
                            claiming one. */}
                          {/* PULLED 6px LEFT (Mark, 2026-08-10), and it is an
                              optical correction rather than a layout change.
                              The ▶ is centred inside a 28px hit box, so while
                              the box lines up with the heart below it — both at
                              64px — the INK starts at 70.21, measured. Six
                              pixels right of every other left edge on the
                              screen, which is what Mark saw and sized by eye.

                              A negative margin on this group rather than
                              padding on the row: the row carries the 2px rule
                              under the item name, and that must keep spanning
                              the table. Flex lays out in order, so the
                              last-purchase label following the name comes along
                              for free — "the whole inventory item line" — while
                              the ml-auto par marker stays pinned right. */}
                          <span className="-ml-1.5 flex min-w-0 max-w-[75%] shrink-0 items-baseline gap-3">
                            {/* The day's other sources for THIS item, without
                                leaving Favorites (see applyExpansions).

                                IT LEADS THE NAME (Mark, 2026-08-10), reversing
                                his own 2026-07-26 call that nothing should sit
                                to the left of the thing you scan for. What
                                changed is that the triangle is now a column in
                                its own right: every header has one, live or
                                greyed, so trailing the name put it at a ragged
                                left edge that moved with the length of every
                                item name. Leading, the triangles line up and
                                the names still start on one margin.

                                A bare triangle at the scale of that name rather
                                than DataTable's small bordered box: this header
                                is a 22px title read standing up and the control
                                has to be hittable at arm's length. Absent
                                entirely on All and Skipped — see canExpand. */}
                            {canExpand &&
                              (item.expandable ? (
                                <button
                                  type="button"
                                  onClick={() => toggleExpanded(itemKey)}
                                  aria-expanded={isOpen}
                                  aria-label={
                                    isOpen
                                      ? `Hide other sources for ${item.item_name}`
                                      : `Show other sources for ${item.item_name}`
                                  }
                                  title={
                                    isOpen
                                      ? "Show only today's favorites"
                                      : "Show every source orderable today"
                                  }
                                  className="flex h-7 w-7 shrink-0 self-center items-center justify-center text-[20px] leading-none text-ink transition-colors hover:text-muted"
                                >
                                  {isOpen ? "▼" : "▶"}
                                </button>
                              ) : (
                                // Greyed and inert rather than absent (Mark,
                                // 2026-07-26): every item on the working list
                                // says something about its other sources, and
                                // silence would be ambiguous between "none" and
                                // "not checked".
                                <span
                                  aria-hidden
                                  title="No other sources orderable today"
                                  className="flex h-7 w-7 shrink-0 self-center items-center justify-center text-[20px] leading-none text-faint"
                                >
                                  ▶
                                </span>
                              ))}
                            <Link
                              href={withFrom(`/items/${item.inventory_item_id}`, here)}
                              className="truncate text-[22px] font-bold uppercase leading-tight tracking-[0.06em] text-ink no-underline hover:underline"
                            >
                              {item.item_name}
                            </Link>
                          </span>
                          {/* WHAT THIS ITEM WAS LAST BOUGHT, AND AS WHAT
                              (Mark, 2026-08-10). It follows the name directly
                              and stays left (Mark, same day) — it first sat at
                              the far right, in the slot hiding the par freed
                              up, where it was a line of text with the width of
                              the screen between it and the thing it describes.
                              Beside the name it reads as a subtitle of that
                              name, which is what it is.

                              Quiet, and it never competes: it is context, not
                              the decision. A shrink of 3 so it gives way three
                              times faster than the item name — a vendor
                              description is arbitrary text.

                              THE NAME TAKES WHAT IT NEEDS AND THIS TAKES THE
                              REST (Mark, 2026-08-31, in two passes). First: the
                              label "takes up too much space and causes the
                              inventory item to get truncated… especially on
                              tablets" — measured at 820, the portrait iPad this
                              is walked on, it was taking ~420px of a 768px row
                              and the item NAME, the thing you scan for down the
                              walk, read "COCOA POWDER, DUT…". As one `truncate`
                              line its width was set by the longest VENDOR
                              DESCRIPTION in the catalog, which is arbitrary text
                              nobody chose, and it won.

                              Then: "make the inventory item as wide as it needs
                              to be, whatever that is, and use the remaining
                              space on that line". So the name group is
                              `shrink-0` at its natural width and this is
                              `flex-1` — the leftover, whatever that is. A 12rem
                              cap stood here in between and is gone; it was only
                              ever a way of bounding the label without knowing
                              what the name wanted.

                              Measured over all 261 headers AS RENDERED: the
                              widest name group is 430px ("Flour, Mix, Raised,
                              Non-Vegan" plus the triangle), which is 57% of the
                              row at 768 — the portrait iPad, and the narrowest
                              width this is really used at. `max-w-[75%]` is
                              therefore a safety valve rather than a working
                              limit: it cannot bite until about a 550px window,
                              and it is what stops a pathologically long name
                              pushing the label to nothing and the par off the
                              screen. The link keeps `truncate` as the failure
                              when it does, which is the old behaviour and a
                              graceful one.

                              Measure this as RENDERED, never with a probe span
                              carrying only `font`: the title is
                              `tracking-[0.06em]` and the `font` shorthand does
                              not include letter-spacing, so a probe reports
                              309px for a name that really occupies 390 — which
                              is how the cap first got set to 60% with a
                              three-point margin.

                              `line-clamp-3` rather than a fourth line, because
                              past three the block is taller than the 22px title
                              it hangs off and starts to read as the row's
                              content rather than its footnote. With the row's
                              full leftover most labels now fit on ONE.

                              Bottom alignment is the ROW's (`items-end`, see
                              there) rather than a `self-end` here, because the
                              par marker needs it too — its own bottom is what
                              the title is level with.

                              `bottom-[2.75px]` IS THE DIFFERENCE BETWEEN
                              ALIGNING BOXES AND ALIGNING TEXT (Mark, 2026-08-31: "the
                              bottoms… don't appear to be aligned"). `items-end`
                              levels the BOXES, and a line box carries descender
                              space below its baseline in proportion to its font
                              size — so at 22px against 11px the two baselines
                              came out 2.75px apart while their boxes were level
                              to half a pixel. Measured, not guessed: both line
                              heights are 1.25, so the space below each baseline
                              is F × (1.25 − ascent − descent) / 2 + F × descent,
                              which is simply proportional to F, and the gap is
                              (22 − 11) × 0.25. **Re-measure it if either font
                              size or either line-height moves** — put a
                              zero-sized inline-block at the end of each and
                              compare its bottom, which is the baseline.

                              A RELATIVE OFFSET, not a margin: a margin is
                              layout, so on the rows where this block wraps it
                              made the row 2px taller for a purely optical
                              correction. `relative` moves the paint and leaves
                              the box where it was, so every row keeps the
                              height it had.

                              `align-self: last baseline` is what this means and
                              is not used: at the Safari 16.4 floor its fallback
                              behaviour and its baseline-group semantics beside
                              an `items-end` sibling are not something that can
                              be verified from here. */}
                          <span className="relative bottom-[2.75px] line-clamp-3 min-w-0 flex-1 text-[11px] leading-[1.25] tracking-[0.02em] text-muted">
                            {/* Suppressed entirely when the view is unreadable,
                                because `lastPurchaseLabel` renders a missing
                                row as "never ordered here" — true when the view
                                answered and said nothing, a lie when it never
                                answered at all. The note under the title
                                carries the reason instead. */}
                            {!lastPurchaseError &&
                              lastPurchaseLabel(
                                lastByItemLocation.get(item.lines[0].item_location_id),
                                item.item_name,
                                item.base_unit
                              )}
                          </span>
                          <span className="ml-auto shrink-0">
                            {item.par_qty === null ? (
                              // A missing par is a gap to fix, not an alarm —
                              // red is reserved for the number you order up to.
                              <span className="text-xs uppercase tracking-[0.12em] text-faint">
                                no par
                              </span>
                            ) : SHOW_ITEM_PAR ? (
                              // The ITEM's par, in base units, and nothing else
                              // (Mark, 2026-07-29). It used to append the
                              // favorite's package translation, but an item can
                              // have several favorites, so that silently picked
                              // the first and showed one source's reading as if
                              // it were the item's. Each line states its own
                              // package par under its own order box, which is
                              // where a per-source number belongs.
                              <span className="whitespace-nowrap text-[15px] font-bold uppercase tracking-[0.06em] text-accent">
                                par {Number(item.par_qty)} {item.base_unit}
                              </span>
                            ) : null}
                          </span>
                        </div>
                      </td>
                    </tr>

                    {item.lines.map((row) => (
                      <GuideLine
                        key={row.vendor_item_id}
                        row={row}
                        entry={entries.get(row.vendor_item_id)}
                        weekday={weekday}
                        backHref={here}
                        ignoreDays={shownIgnoreDays}
                        itemPar={item.par_qty}
                        baseUnit={item.base_unit}
                        // Compared against the LINE's own vendor item, not the
                        // item's — an item with four sources gets at most one
                        // star, on the one it was actually bought from.
                        wasLastPurchased={
                          !lastPurchaseError &&
                          lastByItemLocation.get(row.item_location_id)
                            ?.vendor_item_id === row.vendor_item_id
                        }
                        onCommit={onCommit}
                      />
                    ))}
                  </Fragment>
                  );
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
      </div>

      {/* Floating, not a bar cell: scrolling back to the top is a scrolling
          affordance, so it lives over the list rather than among the commands. */}
      <BackToTop />
    </>
  );
}
