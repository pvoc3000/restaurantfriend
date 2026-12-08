"use client";

/**
 * THE FILTERS' ON/OFF BUTTON (Mark, 2026-12-07), first on the order guide.
 *
 * It replaces "while the search box has text the filters pause" (2026-11-30),
 * which was right on some lists and wrong on others: sometimes a search should
 * REFINE what the filters show, sometimes it should reach past them. Rather than
 * the screen guessing, the search now always refines, and this button is how
 * you set the filters aside yourself — searching or not.
 *
 * APPLE MAIL'S FILTER BUTTON (Mark, 2026-12-07, after a power glyph and then a
 * blue one): SF Symbols' `line.3.horizontal.decrease.circle`. Mail keeps the
 * chosen criteria and this one button turns them all on or off, which is this
 * feature exactly. ON is the FILLED circle, black with the lines knocked out in
 * white; OFF is the OUTLINE in light grey (`text-faint`). Filled-versus-outline
 * tells the two apart by SHAPE, not only by shade, and black-when-set is the
 * app's own rule ("only a SET FILTER is black").
 *
 * Off, the caller dims its filters (`PAUSED`), keeps their values, and shows
 * the list as if each were at its widest. Pressing it again, or picking a value
 * in any filter, puts them back — the caller does the latter, since choosing a
 * filter is asking for it.
 *
 * `idle` is "the filters are at their widest anyway": nothing to set aside, so
 * it shows the outline, faded, and does nothing.
 *
 * 36px tall, the filter row's field height, so `items-end` puts the glyph on
 * the boxes' line.
 */
export function FilterToggle({
  on,
  idle = false,
  onToggle,
}: {
  /** The filters are in force. */
  on: boolean;
  /** Nothing is being filtered, so there is nothing to switch off. */
  idle?: boolean;
  onToggle: () => void;
}) {
  const lit = on && !idle;
  const label = idle ? "Nothing is filtered" : on ? "Filters on" : "Filters off";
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
      <FilterGlyph filled={lit} />
    </button>
  );
}

/** Three lines, each shorter, in a circle — filled when on, outlined when off. */
function FilterGlyph({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden focusable="false">
      <circle
        cx="10"
        cy="10"
        r={filled ? 9 : 8.25}
        fill={filled ? "currentColor" : "none"}
        stroke={filled ? "none" : "currentColor"}
        strokeWidth="1.5"
      />
      <g
        fill="none"
        stroke={filled ? "white" : "currentColor"}
        strokeWidth="1.5"
        strokeLinecap="round"
      >
        <path d="M5.75 7h8.5" />
        <path d="M7.25 10h5.5" />
        <path d="M8.75 13h2.5" />
      </g>
    </svg>
  );
}
