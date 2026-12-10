"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { BUTTON_CLASS, PRIMARY_BUTTON_CLASS } from "@/components/ui/buttons";
import { openWindowNow, showBlob } from "@/lib/poProcessing";
import type { ActionMenuItem } from "@/components/ui/ActionMenu";
import { fetchPacketData, premadeSheetTitle, stampPrinted } from "@/lib/productionPacket";
import {
  guideNights,
  printStamps,
  scheduleName,
  selectionNights,
  type Night,
  type NightSchedule,
} from "@/lib/printNights";
import { ordersForNights } from "@/lib/specialOrderSchedule";
import { Checkbox } from "@/components/ui/Checkbox";
import { Dialog, DIALOG_CANCEL_CLASS, DIALOG_COMMIT_CLASS } from "@/components/ui/Dialog";
import { PACKET_PARTS, type PacketPart } from "@/components/production/pdf/ProductionPacketPdfs";
import { DOCUMENT_LABEL, fetchOrderDocData } from "@/lib/specialOrderDocs";
import { logOrderEvents } from "@/lib/specialOrderWrites";

/**
 * Print a selection of production schedules — and, with them, the kitchen
 * order sheets and the tray guides where those make sense.
 *
 * WHAT IS SELECTED IS WHAT PRINTS (Mark, 2026-12-10). Until then a plan
 * schedule pulled its night's special-order schedules in behind it (decision
 * 11), so one schedule and all of them printed the same packet, and printing
 * a special order's schedule alone never offered its kitchen order. On Dec 9
 * SO-10305's schedule was printed at DF02 without its kitchen sheet, and the
 * order was stamped printed anyway. Now:
 *
 *   * The PREMADE sheet prints for each selected schedule, and only those.
 *   * A special-order schedule offers its order's KITCHEN SHEET, ticked; the
 *     order is stamped printed only when that sheet prints.
 *   * The BAKER, FRYER and DECORATOR guides are offered only for a COMPLETE
 *     night — every schedule a kitchen makes on a date — because they sum the
 *     whole night and anything less is a guide short by somebody's order. A
 *     complete night also offers every ready order's kitchen sheet, scheduled
 *     or not, as Print All Documents always did.
 *   * A night whose guides already printed and have since gone out of date
 *     (migration 233) says so, and its guides are offered at once, unticked
 *     and marked OUT OF DATE in red; ticked, they print for the whole night
 *     while the premade sheets stay the selection's.
 *
 * Two mechanics, both inherited and both load-bearing:
 *   * the renderer is imported DYNAMICALLY at click — `@react-pdf/renderer` is
 *     heavy and nothing on a normal page load needs it;
 *   * the window is opened SYNCHRONOUSLY before any await, because a
 *     `window.open` after an await is silently blocked (the popup gotcha).
 */

const REMEMBERED = "rf.packet.parts";

/** The parts that only make sense for a complete night. */
const GUIDE_PARTS = new Set<PacketPart>(["baker", "fryer", "decorator"]);

/**
 * SPECIAL ORDERS ARE TICKED EVEN FOR SOMEBODY WHO HAS PRINTED BEFORE.
 *
 * The remembered set is what you last chose, and every reader of it predates
 * this part existing — so an honest replay would leave the new part OFF for
 * everyone who has ever opened this dialog, which is exactly the population
 * that would not think to look for it. `columnOrder`'s rule, in a checklist's
 * terms: a part added later surfaces at its declared default rather than being
 * silently missing for anyone with a stored preference.
 */
function initialParts(offered: PacketPart[]): PacketPart[] {
  const all = () => offered;
  if (typeof window === "undefined") return all();
  try {
    const raw = window.localStorage.getItem(REMEMBERED);
    if (!raw) return all();
    const saved = JSON.parse(raw) as string[];
    const known = new Set(saved);
    const valid = offered.filter((k) => known.has(k) || !SAVEABLE.has(k));
    return valid.length ? valid : all();
  } catch {
    return all();
  }
}

/** Parts a stored preference is allowed to speak for — see `initialParts`. */
const SAVEABLE = new Set<PacketPart>(["premade", "baker", "fryer", "decorator"]);

/** A special order the packet prints, with what the dialog names it by. */
export type PacketOrder = { id: string; number: string | null; title: string | null };

/** The caller's orders first, in its order, then any it did not name. */
function mergeOrders(given: PacketOrder[], more: PacketOrder[]): PacketOrder[] {
  const seen = new Set(given.map((o) => o.id));
  return [...given, ...more.filter((o) => !seen.has(o.id))];
}

/**
 * `2026-11-28` → `Sat Nov 28`, the wording `schedule_special_order`'s own
 * History line uses (`to_char(p_date, 'FMDy FMMon FMDD')`). UTC throughout: a
 * wall-clock date, not an instant.
 */
function shortDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(date.getTime())) return iso;
  return date
    .toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" })
    .replace(",", "");
}

/** An instant as the org reads it: "Dec 9, 5:04 PM". */
function whenPrinted(iso: string, timeZone: string | undefined): string {
  return new Date(iso)
    .toLocaleString("en-US", {
      timeZone,
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    })
    .replace(" at ", ", ");
}

/** "A", "A and B", "A, B and C". */
function listed(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

type Loaded = {
  nights: Night[];
  orders: PacketOrder[];
  timeZone: string | undefined;
};

/**
 * Everything the dialog needs about a selection, read when it opens — so an
 * order scheduled a minute ago, or a schedule a filter is hiding, is counted.
 */
async function loadSelection(
  supabase: ReturnType<typeof createClient>,
  scheduleIds: string[]
): Promise<Loaded> {
  const [{ data: org }, { data: seed }] = await Promise.all([
    supabase.from("orgs").select("settings").maybeSingle(),
    scheduleIds.length
      ? supabase.from("production_schedules").select("schedule_date, kitchen_location_id").in("id", scheduleIds)
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
  ]);
  const timeZone =
    ((org?.settings as { timezone?: string } | null)?.timezone as string | undefined) ?? undefined;

  const dates = [...new Set((seed ?? []).map((s) => s.schedule_date as string))];
  const kitchens = [...new Set((seed ?? []).map((s) => s.kitchen_location_id as string))];
  if (dates.length === 0) return { nights: [], orders: [], timeZone };

  // EVERY schedule of the touched nights, from the database — never the rows a
  // filtered list shows. PostgREST has no two-column IN, so this reads the
  // union of dates × kitchens and `selectionNights` keeps the touched pairs.
  const [{ data: rows, error }, { data: locs }, { data: members }, { data: readyOrders }] =
    await Promise.all([
      supabase
        .from("production_schedules")
        .select(
          `id, schedule_date, kitchen_location_id, location_id, source, title,
           guides_printed_at, guides_printed_by, lines_changed_at`
        )
        .in("schedule_date", dates)
        .in("kitchen_location_id", kitchens),
      supabase.from("locations").select("id, code"),
      supabase.from("org_members").select("user_id, display_name"),
      // Ready orders on those dates — a complete night offers every one its
      // kitchen makes (`ordersForPacket`'s rule), scheduled or not.
      supabase
        .from("special_orders")
        .select("id, number, title, status, kind, event_date, kitchen_location_id, location_id, production_schedule_id")
        .eq("kind", "order")
        .eq("status", "order")
        .in("event_date", dates)
        .order("number"),
    ]);
  if (error) throw new Error(error.message);

  const code = new Map((locs ?? []).map((l) => [l.id as string, l.code as string]));
  const name = new Map((members ?? []).map((m) => [m.user_id as string, (m.display_name ?? null) as string | null]));
  const all: NightSchedule[] = (rows ?? []).map((r) => ({
    id: r.id as string,
    date: r.schedule_date as string,
    kitchenId: r.kitchen_location_id as string,
    kitchenCode: code.get(r.kitchen_location_id as string) ?? "—",
    source: (r.source ?? "plan") as string,
    title: (r.title ?? null) as string | null,
    sellsCode: code.get(r.location_id as string) ?? "—",
    guidesPrintedAt: (r.guides_printed_at ?? null) as string | null,
    guidesPrintedBy: r.guides_printed_by ? name.get(r.guides_printed_by as string) ?? null : null,
    linesChangedAt: (r.lines_changed_at ?? null) as string | null,
  }));
  const nights = selectionNights(all, scheduleIds);

  const ready = (readyOrders ?? []).map((o) => ({
    id: o.id as string,
    number: (o.number ?? null) as string | null,
    title: (o.title ?? null) as string | null,
    status: (o.status ?? null) as string | null,
    kind: (o.kind ?? null) as string | null,
    event_date: (o.event_date ?? null) as string | null,
    kitchen_location_id: (o.kitchen_location_id ?? null) as string | null,
    location_id: (o.location_id ?? null) as string | null,
    production_schedule_id: (o.production_schedule_id ?? null) as string | null,
  }));
  const forComplete = ordersForNights(
    ready,
    nights.filter((n) => n.complete).map((n) => ({ date: n.date, kitchenId: n.kitchenId }))
  );

  // AND THE SELECTED SPECIAL-ORDER SCHEDULES' OWN ORDERS, whatever night they
  // sit in — through `production_schedule_id`, the one link between the two.
  // Asked separately because a schedule's date need not be its order's event
  // date; same readiness rule, since a kitchen sheet prints no status.
  const chosen = new Set(scheduleIds);
  const soIds = nights.flatMap((n) => n.schedules).filter((s) => chosen.has(s.id) && s.source === "special_order").map((s) => s.id);
  let own: PacketOrder[] = [];
  if (soIds.length) {
    const { data } = await supabase
      .from("special_orders")
      .select("id, number, title")
      .in("production_schedule_id", soIds)
      .eq("kind", "order")
      .eq("status", "order")
      .order("number");
    own = (data ?? []).map((o) => ({
      id: o.id as string,
      number: (o.number ?? null) as string | null,
      title: (o.title ?? null) as string | null,
    }));
  }

  return {
    nights,
    orders: mergeOrders(
      forComplete.map((o) => ({ id: o.id, number: o.number, title: o.title })),
      own
    ),
    timeZone,
  };
}

export function PrintPacket({
  scheduleIds,
  specialOrders,
  printedOn,
  stampable,
  label = "Print…",
  children,
  onPrinted,
  primary = false,
}: {
  scheduleIds: string[];
  /**
   * Kitchen sheets the CALLER knows the print should offer, beyond what the
   * selection implies — the Tomorrow page's Print All Documents passes its
   * night's ready orders, so a night with orders and no schedule yet can
   * still print them. Passing it at all (even `[]`) also says this print is
   * about the night's orders, so the Special orders row shows and says
   * "Nothing to print" rather than going quiet (Mark, 2026-09-01).
   *
   * Everything else is read by the dialog itself (`loadSelection`): the
   * selected special-order schedules' own orders, and every ready order of a
   * complete night.
   */
  specialOrders?: PacketOrder[];
  /**
   * The org's calendar day, for the kitchen sheets' AS OF line and stamp.
   *
   * REQUIRED (2026-12-10). It was optional, with `fetchPacketData`'s own day
   * as the fallback, and that day is UTC: the Tomorrow page's per-row Print
   * passed none, so SO-10305, printed at DF02 at 7:51 PM on Dec 9, was stamped
   * printed on Dec 10. Every caller has the org's day; make it say so.
   */
  printedOn: string;
  /**
   * Supervisor and up — migration 044's role line, now 233's
   * `mark_schedules_printed`. Below it the PDF still renders and nothing is
   * stamped, which is what the note at the foot of the dialog says.
   */
  stampable: boolean;
  label?: string;
  onPrinted?: () => void;
  /** Fill the trigger black — see `GenerateSchedules.primary`. */
  primary?: boolean;
  /**
   * Hand the command out as an Actions menu row instead of drawing a button —
   * `OrderCommandMenu`'s arrangement. The dialog stays here either way.
   */
  children?: (row: ActionMenuItem) => React.ReactNode;
}) {
  const supabase = createClient();
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState<string | null>(null);
  // The selection the dialog is printing. Starts as the caller's; "Print the
  // whole night" widens it to every schedule of a night.
  const [ids, setIds] = useState<string[]>(scheduleIds);
  // Null while the dialog is still asking, and Print waits for the answer: a
  // click in that moment could print a schedule without its kitchen order.
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [parts, setParts] = useState<PacketPart[]>([]);

  const nights = loaded?.nights ?? [];
  // Nights whose guides this print can carry: complete ones, and partial ones
  // whose printed guides are out of date (`guideNights`).
  const guidable = guideNights(nights);
  const allOrders = mergeOrders(specialOrders ?? [], loaded?.orders ?? []);
  const orderIds = allOrders.map((o) => o.id);

  function offeredFor(l: Loaded | null, selection: string[]): PacketPart[] {
    const orders = mergeOrders(specialOrders ?? [], l?.orders ?? []);
    const complete = (l?.nights ?? []).some((n) => n.complete);
    const guides = guideNights(l?.nights ?? []).length > 0;
    return PACKET_PARTS.map((p) => p.key).filter((key) => {
      if (key === "special") return specialOrders !== undefined || complete || orders.length > 0;
      if (key === "premade") return selection.length > 0;
      return GUIDE_PARTS.has(key) ? guides : true;
    });
  }

  /**
   * The parts ticked when the dialog opens. A late order's stale guides are
   * OFFERED BUT UNTICKED (Mark, 2026-12-10): reprinting the night's guides is
   * the user's call, and the row says why it is there. With a complete night
   * in the selection the remembered choice stands, as before.
   */
  function startingParts(l: Loaded, selection: string[]): PacketPart[] {
    const parts = initialParts(offeredFor(l, selection));
    return l.nights.some((n) => n.complete) ? parts : parts.filter((p) => !GUIDE_PARTS.has(p));
  }
  const offered = loaded ? offeredFor(loaded, ids) : [];

  function load(selection: string[]) {
    setIds(selection);
    setLoaded(null);
    setFailed(null);
    loadSelection(supabase, selection)
      .then((l) => {
        setLoaded(l);
        setParts(startingParts(l, selection));
      })
      .catch((e: Error) => setFailed(e.message ?? "The schedules could not be read."));
  }

  function openDialog() {
    setOpen(true);
    load(scheduleIds);
  }

  /** Widen the selection to every schedule of one night. */
  function wholeNight(night: Night) {
    load([...new Set([...ids, ...night.schedules.map((s) => s.id)])]);
  }

  function toggle(key: PacketPart) {
    setParts((prev) => (prev.includes(key) ? prev.filter((p) => p !== key) : [...prev, key]));
  }

  /**
   * Stamp `order_printed_at` on these orders, where it is still empty.
   *
   * ONLY FOR A KITCHEN SHEET THAT PRINTED (Mark, 2026-12-10). From 2026-11-27
   * an order's production schedule printing stamped it too, which is how
   * SO-10305 read printed with no kitchen sheet in the kitchen. The schedule
   * has its own stamp; this one now means the sheet.
   *
   * THE "ONLY WHERE EMPTY" TEST IS POSTGRES', not a filter over what the page
   * happened to be holding — a sheet printed from the row above a minute ago
   * must not be re-stamped from a stale null. A second copy next week is not a
   * second print. `printedOn` is the day the act happened. Each order it stamps
   * gets a History line, and only those.
   */
  async function stampOrdersPrinted(orders: string[], day: string): Promise<string | null> {
    const { data, error } = await supabase
      .from("special_orders")
      .update({ order_printed_at: day })
      .in("id", orders)
      .is("order_printed_at", null)
      .select("id, org_id");
    if (error) return error.message;
    await logOrderEvents(
      supabase,
      (data ?? []).map((o) => ({
        org_id: o.org_id as string,
        order_id: o.id as string,
        message: `${DOCUMENT_LABEL.order} printed`,
      }))
    );
    return null;
  }

  function print() {
    setFailed(null);
    try {
      window.localStorage.setItem(REMEMBERED, JSON.stringify(parts));
    } catch {
      // A private-mode browser is no reason not to print.
    }
    // Before the await, while the user gesture is still live.
    const win = openWindowNow();
    start(async () => {
      try {
        const wantOrders = parts.includes("special") && orderIds.length > 0;
        const wantGuides = parts.some((p) => GUIDE_PARTS.has(p));

        const [{ pdf }, docs, orderDocs] = await Promise.all([
          import("@react-pdf/renderer"),
          import("./pdf/ProductionPacketPdfs"),
          wantOrders ? fetchOrderDocData(supabase, orderIds) : null,
        ]);

        // THE ORG'S DAY, NEVER THE PACKET'S OWN, which is UTC and dates
        // anything after 4pm Pacific to tomorrow.
        //
        // A GUIDE SUMS ITS WHOLE NIGHT. A kitchen in `fetched.kitchens` is
        // whatever was fetched, so a partial night's would be a guide short by
        // the schedules left out: only the guidable nights keep their guides,
        // and a stale night's other schedules are fetched for them. The
        // premade sheets stay the SELECTION's.
        const printing = wantGuides ? guidable : [];
        const guideKeys = new Set(printing.map((n) => `${n.date}|${n.kitchenCode}`));
        const fetched = await fetchPacketData(supabase, [
          ...new Set([...ids, ...printing.flatMap((n) => n.schedules.map((x) => x.id))]),
        ]);
        const chosen = new Set(ids);
        const packet = {
          ...fetched,
          printedOn,
          schedules: fetched.schedules.filter((x) => chosen.has(x.id)),
          kitchens: fetched.kitchens.filter((k) => guideKeys.has(k.key)),
        };

        const blob = await pdf(
          <docs.ProductionPacketPdf packet={packet} parts={parts} orders={orderDocs?.orders ?? []} />
        ).toBlob();

        // A SPECIAL ORDER'S FILE IS NAMED AFTER THE ORDER: "2026-08-29 DF01
        // packet.pdf" tells you nothing about which of the night's documents
        // you just saved. `premadeHeading` so the file and the page cannot
        // disagree; the slashes in an order title would make a path.
        const only = packet.schedules.length === 1 ? packet.schedules[0] : null;
        const name = only
          ? only.source === "special_order" && only.title
            ? `${only.date} ${premadeSheetTitle(only).heading.replace(/[/\\]/g, "-")}.pdf`
            : `${only.date} ${only.sellsCode} packet.pdf`
          : `Production packet ${packet.printedOn}.pdf`;
        showBlob(win, blob, name);

        // Stamped only after the document exists. A print stamp on a render
        // that threw would tell the list a kitchen has paper it does not have.
        if (stampable) {
          const stampError = await stampPrinted(
            supabase,
            printStamps(ids, guidable, { premade: parts.includes("premade"), guides: wantGuides })
          );
          if (stampError) setFailed(stampError);
        }

        // `special_orders.order_printed_at` is the sixth rung of the progress
        // ladder and what `unschedule_special_order` refuses on (as well as the
        // schedule's own `printed_at`).
        if (wantOrders) {
          const stampErr = await stampOrdersPrinted(orderIds, packet.printedOn);
          if (stampErr) setFailed(stampErr);
        }
        setOpen(false);
        onPrinted?.();
        router.refresh();
      } catch (e) {
        win?.close();
        setFailed((e as Error).message ?? "The packet could not be rendered.");
      }
    });
  }

  const tz = loaded?.timeZone;
  const partialNights = nights.filter((n) => !n.complete);
  // Every touched night whose printed guides are out of date. Its guides are
  // always offered here (`guideNights`), marked OUT OF DATE.
  const staleShown = nights.filter((n) => n.stale);

  return (
    <>
      {children
        ? children({
            label,
            onSelect: openDialog,
            disabled: scheduleIds.length === 0 && (specialOrders ?? []).length === 0,
          })
        : (
        <button
          type="button"
          onClick={openDialog}
          // ENABLED WHENEVER THERE IS A DOCUMENT, which since the special-orders
          // part is no longer the same as "there is a schedule": a night with
          // orders and nothing generated still has sheets to print.
          disabled={scheduleIds.length === 0 && (specialOrders ?? []).length === 0}
          className={`${primary ? PRIMARY_BUTTON_CLASS : BUTTON_CLASS} shrink-0`}
        >
          {label}
        </button>
        )}

      {open && (
        <Dialog
          title="Print Documents"
          onClose={() => setOpen(false)}
          busy={pending}
          footer={
            <>
              <button
                type="button"
                onClick={() => setOpen(false)}
                disabled={pending}
                className={DIALOG_CANCEL_CLASS}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={print}
                disabled={pending || loaded === null || parts.length === 0}
                className={DIALOG_COMMIT_CLASS}
              >
                {pending ? "Rendering…" : "Print"}
              </button>
            </>
          }
        >
          {failed ? <p className="mt-2 text-sm text-accent">{failed}</p> : null}

          {loaded === null && !failed ? (
            <p className="mt-3 text-sm text-muted">Reading the schedules…</p>
          ) : null}

          {loaded ? (
            <div className="mt-3 space-y-4">
              {/* THE GUIDES ON THE WALL ARE OUT OF DATE (Mark, 2026-12-10: "the
                  app should be able to know this and recommend to the user they
                  need to also reprint the production packet"). The guide rows
                  below are offered at once, unticked and marked OUT OF DATE;
                  this line says what made them so. */}
              {staleShown.map((n) => (
                <div key={`stale-${n.key}`} className="text-sm">
                  <p>
                    <span className="bg-mark-fill px-1">
                      {n.kitchenCode}&rsquo;s tray guides for {shortDay(n.date)} are out of date
                    </span>{" "}
                    — printed {whenPrinted(n.stale!.printedAt, tz)}
                    {n.stale!.printedBy ? ` by ${n.stale!.printedBy}` : ""}, before{" "}
                    {listed(
                      n.stale!.changed.map(
                        (c) => `${scheduleName(c.schedule)} was ${c.added ? "added" : "changed"}`
                      )
                    )}
                    .
                  </p>
                </div>
              ))}

              {/* WHY THERE ARE NO TRAY GUIDES, for a partial night that is not
                  already explained above. A filter on /schedules can hide a
                  schedule, so "I selected them all" may not be true; this names
                  what is missing rather than leaving the rows to vanish. */}
              {partialNights
                .filter((n) => !n.stale)
                .map((n) => (
                  <p key={`partial-${n.key}`} className="text-sm text-muted">
                    Tray guides print with all {n.schedules.length} of {n.kitchenCode}&rsquo;s
                    schedules for {shortDay(n.date)}. Not selected:{" "}
                    {listed(n.missing.map((s) => scheduleName(s)))}.{" "}
                    <button
                      type="button"
                      onClick={() => wholeNight(n)}
                      className="underline hover:bg-neutral-100"
                    >
                      Print the whole night
                    </button>
                  </p>
                ))}

              <ul className="divide-y divide-hairline border border-ink">
                {PACKET_PARTS.filter((p) => offered.includes(p.key)).map((p) => (
                  <li key={p.key} className="flex flex-wrap items-center gap-x-3 px-4 py-2.5 text-sm">
                    <Checkbox
                      checked={parts.includes(p.key)}
                      onChange={() => toggle(p.key)}
                      // NOTHING TO CHOOSE IS NOT A CHOICE — disabled rather than
                      // hidden, so the packet still reads as having looked.
                      disabled={p.key === "special" && orderIds.length === 0}
                      label={`Include the ${p.label}`}
                    />
                    <span className="font-medium">{p.label}</span>
                    {/* RED CAPS AFTER THE LABEL (Mark, 2026-12-10), on the
                        guide rows when a night they would sum has stale guides
                        on the wall. */}
                    {GUIDE_PARTS.has(p.key) && guidable.some((n) => n.stale) ? (
                      <span className="font-medium uppercase text-accent">Out of date</span>
                    ) : null}
                    {/* COUNTED, and it SPEAKS at zero: an absent row and a row
                        reading nothing are the same picture to somebody
                        wondering whether the app looked. "Nothing to print",
                        not "None", beside a ticked box (Mark, 2026-09-01). */}
                    {p.key === "special" ? (
                      <span className="ml-auto text-muted">
                        {orderIds.length === 0
                          ? "Nothing to print"
                          : `${orderIds.length} ${orderIds.length === 1 ? "order" : "orders"}`}
                      </span>
                    ) : null}
                    {p.key === "special" && orderIds.length > 0 ? (
                      <ul className="basis-full pl-7 pt-1 text-muted">
                        {allOrders.map((o) => (
                          <li key={o.id}>
                            {[o.number, o.title].filter(Boolean).join(" · ") || "Special order"}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {/* A guide names the night it sums, so a mixed selection
                        says which kitchen's guides these are. */}
                    {GUIDE_PARTS.has(p.key) && guidable.length > 0 && guidable.length < nights.length ? (
                      <span className="ml-auto text-muted">
                        {listed(guidable.map((n) => `${n.kitchenCode} ${shortDay(n.date)}`))}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>

              {!stampable ? (
                <p className="text-xs text-muted">
                  The documents will print, but the schedules won&rsquo;t be stamped
                  as printed — that needs supervisor access.
                </p>
              ) : null}
            </div>
          ) : null}
        </Dialog>
      )}
    </>
  );
}
