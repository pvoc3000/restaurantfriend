"use client";

/**
 * THE FILTERS' ON/OFF SWITCH (Mark, 2026-12-07), first on the order guide.
 *
 * It replaces "while the search box has text the filters pause" (2026-11-30),
 * which was right on some lists and wrong on others: sometimes a search should
 * REFINE what the filters show, sometimes it should reach past them. Rather than
 * the screen guessing, the search now always refines, and this button is how
 * you set the filters aside yourself — searching or not.
 *
 * A borderless power glyph between the search box and the first filter. LIT
 * BLACK (`text-ink`) while the filters are narrowing the list; pressed, it
 * goes LIGHT grey (`text-faint`) — black against the mid grey `text-muted` was
 * too close to tell on from off, and a blue tried for it was dropped the same
 * day (Mark, 2026-12-07), the
 * filters dim (`PAUSED`) and keep their values, and the list shows as if each
 * were at its widest. Pressing it again, or picking a value in any filter,
 * puts them back — the caller does the latter, since choosing a filter is
 * asking for it.
 *
 * `idle` is "the filters are at their widest anyway": nothing to set aside, so
 * the button is unlit and does nothing rather than offering a switch with no
 * effect.
 *
 * 36px tall, the filter row's field height, so `items-end` puts the glyph on
 * the boxes' line.
 */
export function FilterPower({
  on,
  idle = false,
  onToggle,
}: {
  /** The filters are in force (not bypassed). */
  on: boolean;
  /** Nothing is being filtered, so there is nothing to switch off. */
  idle?: boolean;
  onToggle: () => void;
}) {
  const lit = on && !idle;
  const label = idle
    ? "Filters: nothing is filtered"
    : on
      ? "Filters on — press to show everything"
      : "Filters off — press to apply them";
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={lit}
      disabled={idle}
      onClick={onToggle}
      className={`grid h-9 w-9 shrink-0 place-items-center ${
        lit ? "text-ink" : "text-faint"
      } ${idle ? "cursor-default opacity-50" : "hover:bg-neutral-100"}`}
    >
      <PowerGlyph />
    </button>
  );
}

/** The IEC power symbol in `IconButton`'s idiom: 1.5px strokes, no fill. */
function PowerGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <path d="M8 1.75v6" />
        <path d="M4.6 3.9a5.25 5.25 0 1 0 6.8 0" />
      </g>
    </svg>
  );
}
