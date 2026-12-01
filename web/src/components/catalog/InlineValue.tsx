"use client";

import { useRef, useState } from "react";
import { HeightGrip, useFieldHeight } from "@/components/ui/HeightGrip";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { evaluateNumeric, looksLikeExpression } from "@/lib/calc";
import { DateField } from "@/components/ui/DateField";
import { TimePicker } from "@/components/ui/TimePicker";
import {
  BOXED_FIELD,
  BOXED_FIELD_BORDER,
  BOXED_FIELD_TALL,
  BOXED_FIELD_TALLER,
  fieldPlaceholder,
  INLINE_BOX,
  READ_ONLY_VALUE,
} from "@/components/ui/fieldMetrics";
import { PickList, type PickOption } from "@/components/ui/PickList";
import { useCalcField } from "@/components/ui/CalcPad";

/**
 * One inline-editable cell: click, type, Enter or blur to save. The write is a
 * plain supabase-js update under RLS (purchaser+ for catalog tables), so price
 * and par edits still fire the DB history triggers — never log in app code
 * (CLAUDE.md rule 6).
 *
 * A `kind="number"` cell accepts arithmetic: type "4*9*25" and it stores 900,
 * with a live "= 900" under the box while you type (lib/calc.ts). Par is the
 * reason — it's in base units, but you know the pack and how many cases you
 * want, so entering it meant doing the multiplication somewhere else.
 *
 * Escape reverts. A failed write keeps the typed value on screen with the error
 * so nothing is silently lost.
 *
 * `kind="pick"` is the one that DOESN'T take typing: it renders a PickList and
 * the choice is the edit, saved immediately, with no blur to wait for. Use it
 * for any column whose values are a known vocabulary — a package token, a unit,
 * a category — which is most of what used to accept anything at all.
 *
 * A cell can also address a key INSIDE a jsonb column: pass `jsonColumn` +
 * `jsonPath` + the column's current value as `jsonDocument`. That's what the
 * location's two addresses are — thirteen fields living in `locations.address`,
 * which stays jsonb because `lib/poProcessing.ts` reads `address.shipping` as
 * the Ship-to on every vendor PO. See `write()` for the one caveat.
 */
/**
 * A copy of `doc` with `path` set to `next` — or with that key REMOVED when
 * next is null, so clearing a field leaves `{city: "…"}` rather than
 * `{city: "…", street2: null}` and the address renders the same way an
 * untouched one does.
 *
 * PostgREST can't `jsonb_set`, so the whole column is rewritten. Two people
 * editing two keys of the same column at the same moment would lose one of the
 * edits; one person edits this app, and the alternative is a security-definer
 * RPC per jsonb column, which is a lot of machinery for a form.
 */
function setJsonPath(
  doc: Record<string, unknown> | null | undefined,
  path: string[],
  next: string | number | null
): Record<string, unknown> {
  const root: Record<string, unknown> = structuredClone(doc ?? {});
  let node = root;
  for (const key of path.slice(0, -1)) {
    const child = node[key];
    node[key] =
      child && typeof child === "object" && !Array.isArray(child)
        ? (child as Record<string, unknown>)
        : {};
    node = node[key] as Record<string, unknown>;
  }
  const leaf = path[path.length - 1];
  if (next === null) delete node[leaf];
  else node[leaf] = next;
  return root;
}

/**
 * A copy of `strip` with slot `index` set to `next`, padded out to `width`.
 *
 * The array counterpart of `setJsonPath`, and it exists for the same reason:
 * PostgREST can't write one element, so the whole column is rewritten. Padding
 * rather than assuming the array is already long enough matters because a row
 * that predates a column being added has no array at all, and the first slot
 * somebody edits is as likely to be the fourth as the first.
 */
function setArraySlot(
  strip: readonly (string | number | null)[] | null | undefined,
  index: number,
  next: string | number | null,
  width: number
): (string | number | null)[] {
  const out: (string | number | null)[] = [];
  for (let i = 0; i < Math.max(width, index + 1); i++) out.push(strip?.[i] ?? null);
  out[index] = next;
  return out;
}

/**
 * A value that ISN'T editable, wearing the padding `InlineValue`'s resting
 * button wears. Every editable value starts 4px in; a plain string started at 0
 * and broke the column (Mark, 2026-08-02, on an emailed order: "'email' isn't
 * aligned with the ordered date and note, probably having something to do with
 * it not being editable" — which was exactly the cause).
 *
 * It lives HERE rather than beside either caller because it is defined by this
 * component's own resting padding: change `px-1 py-0.5` below and this is what
 * has to change with it.
 */
/**
 * THE BOX EVERY STATE OF AN INLINE VALUE OCCUPIES, and the reason it is one
 * constant: clicking a cell must not move it (Mark, 2026-08-13: "when I click
 * into a field it moves/resizes and this really slows me down").
 *
 * It used to. At rest a value was `px-1 py-0.5` with no border; editing it
 * became `border-2 px-2 py-1`, so the box grew 12px wider and 8px taller and
 * the text jumped 6px right and 4px down — on every cell, on every click, in a
 * list you are typing down.
 *
 * THE EDIT STATE IS AN OUTLINE, NOT A BORDER. That is the whole trick: an
 * outline is painted outside the layout box and occupies no space, so the
 * editing frame can be as heavy as the old border while the text stays exactly
 * where it was sitting. A border can only be matched by reserving its width at
 * rest with a transparent one, which works but pushes every value — editable
 * and read-only alike — 2px further from its label across the whole app.
 */
// `INLINE_BOX` is imported from `ui/fieldMetrics` (see READ_ONLY_VALUE there).

/** The resting cue — a dotted underline, the quietest possible "editable". The
 *  SIZER wears it too, or the two states differ by the underline's offset. */
const INLINE_REST_LOOK =
  "underline decoration-neutral-300 decoration-dotted underline-offset-4";

/**
 * `boxed`'s resting cue — a real bounding box instead of the dotted underline
 * (Mark, 2026-08-21, on the special order's five note fields: "let's put
 * bounding boxes on the Notes fields to make them more easily differentiated").
 *
 * WHY THE UNDERLINE ISN'T ENOUGH THERE. It is the quietest possible "editable",
 * which is right for a value in a dense `dl` where the LABEL beside it already
 * says where one field ends and the next begins. A column of five multiline
 * notes has no such structure: each is a paragraph under its own heading, an
 * empty one is a single blank line, and a dotted rule under a wrapped paragraph
 * marks only its LAST line — so five notes read as five headings with some text
 * loose underneath rather than as five fields.
 *
 * `min-h` is half the point. Without it an empty note is a one-line box, which
 * is a hard target and gives the reader nothing to aim a paragraph at.
 *
 * The underline comes OFF when this goes on: a box and a dotted rule are two
 * cues for one fact, and the second one just looks like an artefact.
 */
const INLINE_REST_BOXED = BOXED_FIELD_BORDER;

/**
 * `min-h` is half the point FOR A NOTE, and only for a note.
 *
 * It used to live inside `INLINE_REST_BOXED`, from when `boxed` had exactly one
 * caller and that caller was five paragraphs. It is split out because the box
 * and the height answer different questions: the box says "editable", which any
 * field may want to say, while 64px of it says "put a paragraph here", which
 * would be absurd on a one-line date. A boxed MULTILINE field still gets both,
 * so the Notes tab is unchanged.
 */
const INLINE_REST_TALL = BOXED_FIELD_TALL;

/** The resting floor for a note, sized to the editor's `rows` so the field
 *  does not jump on click: 4 rows is a paragraph's worth, 8 is twice that. */
function tallFor(rows: number): string {
  return rows >= 8 ? BOXED_FIELD_TALLER : INLINE_REST_TALL;
}

/**
 * The resting dress: a box or the dotted underline.
 *
 * A BOXED FIELD ALSO TAKES THE SHARED METRICS — one height, the width of its
 * track — because the box is what makes a 1.5px difference read as a mistake.
 * `flex items-center` is what centres a single line inside a height it no
 * longer gets from its own content; `justify-*` carries the alignment that
 * `text-right` used to, since a flex container ignores it.
 */
function restLook(
  boxed: boolean,
  multiline = false,
  align?: "left" | "right",
  rows = 4
): string {
  if (!boxed) return INLINE_REST_LOOK;
  // `rf-typed` marks a box you TYPE into, so a `.mac-page` screen can sink it
  // (styles/mac-look.css). It does nothing anywhere else.
  // `flex items-start`: a <button> centres its content vertically, so a
  // one-line note in a 128px box sat mid-air (Mark, 2026-09-06: "top align the
  // text"). The Sizer wears the same, or the field jumps on click.
  if (multiline) return `rf-typed ${INLINE_REST_BOXED} ${tallFor(rows)} flex items-start text-left`;
  return `rf-typed ${INLINE_REST_BOXED} ${BOXED_FIELD} flex items-center ${
    align === "right" ? "justify-end" : "justify-start"
  }`;
}

/**
 * The editing frame. `-outline-offset-1` keeps it inside the cell's own padding
 * rather than bleeding into the column beside it, and `absolute inset-0` takes
 * the input OUT OF FLOW — see `Sizer`.
 */
const INLINE_EDITING = `rf-typed-editing absolute inset-0 w-full bg-transparent ${INLINE_BOX} outline outline-2 -outline-offset-1 outline-ink`;

/**
 * WHY AN INVISIBLE COPY OF THE TEXT, AND NOT JUST MATCHING PADDING.
 *
 * Matching the padding fixed the HEIGHT and left the width alone, and the width
 * was the part that hurt (Mark, 2026-08-13, after the first attempt: "still
 * moving"). Measured with the app's own CSS on a real cell: at rest 37.6px,
 * editing 194.9px.
 *
 * The cause is that these cells sit in SHRINK-TO-FIT parents — an `inline-flex`
 * wrapper holding a quantity beside its unit. A percentage width cannot be
 * resolved while the parent is being sized by its content, so `w-full` on the
 * input is ignored for that purpose and the input falls back to its INTRINSIC
 * width: the `size` attribute, which defaults to about twenty characters. The
 * resting button contributes the width of "1".
 *
 * So the input is taken out of flow and an invisible copy of the value is left
 * behind to hold the box open. Nothing else sizes reliably: `size={1}` still
 * imposes a floor (42.9px against the button's 37.6), and a `size` computed
 * from the text is in "0" widths rather than pixels, so it only ever
 * approximates.
 *
 * TWO DETAILS ARE LOad-BEARING and each was worth 4px:
 *  - the sizer is `block`, because vertical padding on an INLINE box does not
 *    affect the line box, so an inline sizer came out 4px short;
 *  - it carries the resting underline, whose `underline-offset-4` is part of
 *    the button's line height.
 *
 * Verified against every shape a cell holds — "1", "0.3333", "12.5", "1000",
 * "x", "0.02" — all identical to a tenth of a pixel in both axes.
 */
function Sizer({
  text,
  align,
  boxed = false,
  multiline = false,
  rows = 4,
  minHeight = null,
}: {
  text: string;
  align?: "left" | "right";
  /** Whatever the RESTING state wears, this wears — otherwise the two differ in
   *  height and the field jumps the moment you click into it. That is why the
   *  underline was here in the first place, and `boxed` inherits the rule. */
  boxed?: boolean;
  /** …and so does a note's `min-h`, for exactly the same reason. */
  multiline?: boolean;
  rows?: number;
  /** A height the reader dragged to (`ui/HeightGrip`) — worn here too, so
   *  the editor opens at the size the resting box had. */
  minHeight?: number | null;
}) {
  return (
    <span
      aria-hidden
      // `whitespace-pre-wrap` FOR A NOTE, `pre` FOR A LINE — the resting button's
      // own rule (Mark, 2026-09-22: "clicking into a message to edit it
      // [shouldn't] change the size of the field. It's annoying when things
      // jump around").
      //
      // `pre` alone was the last thing left differing between the two states,
      // and it only shows on text that WRAPS: the sizer laid each paragraph out
      // as one unwrapped line, so it counted the newlines and none of the
      // wrapping. Measured on the quote template, 410px wide — resting 546px,
      // editing 321px, a 225px collapse the moment you clicked in. Every long
      // note in the app had it, not just this screen; a short one has no
      // wrapping to lose, which is why it went unnoticed.
      //
      // The WIDTH fallback the editing branch depends on is unharmed: with no
      // definite width to resolve against, a max-content measurement does not
      // wrap, so `pre-wrap` is `pre` exactly where that matters.
      className={`invisible ${multiline ? "whitespace-pre-wrap" : "whitespace-pre"} ${INLINE_BOX} ${
        boxed && !multiline ? "" : "block"
      } ${restLook(boxed, multiline, align, rows)} ${
        align === "right" ? "text-right tabular-nums" : "text-left"
      }`}
      style={minHeight ? { minHeight } : undefined}
    >
      {/* A space, never "", or an empty cell collapses to no height at all. */}
      {text === "" ? " " : text}
    </span>
  );
}


export function InlineValue({
  table,
  id,
  column,
  value: saved,
  kind = "text",
  placeholder = "—",
  align = "left",
  className = "",
  emptyClassName = "text-faint",
  ariaLabel,
  nullable = true,
  format,
  alsoUpdate,
  options,
  allowNew = false,
  clearable,
  clearLabel,
  jsonColumn,
  jsonPath,
  jsonDocument,
  arrayColumn,
  arrayIndex,
  arrayStrip,
  arrayWidth,
  match,
  onWrite,
  onPending,
  activateTable,
  confirmChange,
  scale,
  multiline = false,
  rows = 4,
  resizable = false,
  restHeight,
  boxed = false,
  readOnly = false,
  disabled = false,
}: {
  table: string;
  /** The row's uuid — the identity of every table in the catalog. Omit it only
   *  when passing `match` instead, for a table keyed some other way. */
  id?: string;
  /** The column this cell writes — unless `jsonPath` is set, in which case
   *  this is only the field's name for error messages and aria labels. */
  column: string;
  value: string | number | null;
  /** "date" edits with a real date picker and stores an ISO yyyy-mm-dd;
   *  "pick" chooses from `options` instead of accepting typing. */
  kind?: "text" | "number" | "date" | "time" | "pick";
  placeholder?: string;
  align?: "left" | "right";
  className?: string;
  /**
   * What the resting cell wears when it holds NOTHING — faint by default,
   * because an empty cell is usually just an empty cell.
   *
   * It is a prop rather than something the caller folds into `className`
   * because Tailwind resolves competing utilities by STYLESHEET order, not by
   * class-string order: `text-faint` and `text-mark` are two `@theme inline`
   * entries in the same layer, so which one wins is a coin flip that a token
   * reorder would silently flip back. The plan matrix needs a yellow "—" (an
   * unset par is worth your eye, where a blank note is not), and this is the
   * only way to say so reliably.
   */
  emptyClassName?: string;
  /**
   * The cell's accessible name. Defaults to `column`, which is right in a
   * detail `dl` where a `<dt>` sits beside it and wrong in a grid of identical
   * cells — the plan matrix is 7 × N par boxes that would otherwise all
   * announce as "—, click to edit".
   */
  ariaLabel?: string;
  /** False for a NOT NULL column: clearing the cell asks for a value instead
   *  of handing back a raw Postgres null-violation. */
  nullable?: boolean;
  /** Display-only formatting (e.g. money). Editing always shows the raw value. */
  format?: (value: string | number) => string;
  /**
   * Extra columns to write in the SAME update, derived from the value being
   * saved. For a field another column is computed from — a vendor item's pack
   * size and its base-unit total — a one-column write leaves the pair
   * disagreeing, which is exactly how a case of 16 oz bottles kept a content of
   * 192 after the item started being counted in bottles.
   *
   * Return null to write only this column. One statement either way, so the two
   * can't half-succeed.
   */
  alsoUpdate?: (
    next: string | number | null
  ) => Record<string, string | number | null | (string | number | null)[]> | null;
  /** Required by kind="pick": the vocabulary this column may hold. */
  options?: PickOption[];
  /** kind="pick" only — let a value off the list be typed in (categories). */
  allowNew?: boolean;
  /**
   * kind="pick" only — offer a "None" row that writes null. DEFAULTS TO
   * `nullable`, so every pick cell over a nullable column can be emptied and no
   * cell over a NOT NULL one offers a write the database would reject. Pass it
   * explicitly only to overrule that.
   */
  clearable?: boolean;
  /** kind="pick" only — the clear row's word, when "None" isn't the right one. */
  clearLabel?: string;
  /** The jsonb column to write, when this cell edits a key inside one. */
  jsonColumn?: string;
  /** Path to the key within that column, e.g. ["shipping", "street1"]. */
  jsonPath?: string[];
  /** That column's CURRENT value — the object the new one is derived from. */
  jsonDocument?: Record<string, unknown> | null;
  /**
   * The array column to write, when this cell edits ONE SLOT of one.
   *
   * The same shape as the jsonb trio above, for the same reason: a Postgres
   * array is a single value to PostgREST, so the slot is set in the browser and
   * the whole column is rewritten. Built for the recipe sheet, whose scale
   * columns are `numeric[]` + `text[]` aligned with the version's own strip —
   * the `par_by_weekday` idiom, which until now had no editor at all.
   *
   * A column whose length is CONSTRAINED against a sibling array (041's scale
   * strip) must write both in one statement; that is what `alsoUpdate` is for.
   */
  arrayColumn?: string;
  /** Which slot, 0-based. */
  arrayIndex?: number;
  /** That column's CURRENT value — the array the new one is derived from. */
  arrayStrip?: readonly (string | number | null)[] | null;
  /** How many slots the written array should have. Defaults to the strip's own
   *  length, which is wrong the moment a version grows a scale column. */
  arrayWidth?: number;
  /**
   * How to find the row, when its identity ISN'T a column called `id`.
   *
   * Every table in the catalog has a uuid `id`, so `id` alone is the normal
   * case and stays the default. `org_members` doesn't: it is keyed
   * `(org_id, user_id)`, which is what the App access block edits a role
   * through. Passing the full key rather than matching on `user_id` alone
   * keeps this correct the day someone belongs to two orgs.
   */
  match?: Record<string, string>;
  /**
   * Write this cell through something OTHER than an update to `table`.
   *
   * Everything else about the cell is unchanged — the arithmetic evaluator,
   * Escape-reverts, reopen-on-failure, the dotted underline, the aria name —
   * only the statement at the end differs. `table` and `column` are still
   * required, and are what the error text and the accessible name are built
   * from.
   *
   * It exists because RLS filters ROWS and some rules are about COLUMNS.
   * `production_schedule_items.made` is the case that forced it: a supervisor
   * may set it and may not touch `par` or the cost snapshot beside it, so
   * migration 044 exposes it as a definer function. Without this prop the cell
   * would issue a plain UPDATE, which for a supervisor matches zero rows and
   * returns NO ERROR — the component would report success, `router.refresh()`
   * would hand back the old value, and the number they typed would vanish with
   * nothing on screen to say why.
   *
   * Return `{ error }` — a string to show in the cell, or null for success.
   * Resolve the "wrote nothing" case yourself: a definer function that RAISES
   * gives a sentence, where a zero-row update gives silence.
   */
  onWrite?: (next: string | number | null) => Promise<{ error: string | null }>;
  /**
   * Told the value the moment a write STARTS, and told the old value back if
   * it fails — so a screen showing the same fact elsewhere (the batch log's
   * list above its pane) can change on the keystroke rather than after
   * `router.refresh()` has re-run the whole route (Mark, 2026-11-13).
   */
  onPending?: (next: string | number | null) => void;
  /**
   * kind="pick" only — passed straight to `PickList`. The table an `inactive`
   * option lives in, so choosing a retired one offers to revive it first rather
   * than quietly writing it into this column. See `PickList.activateTable`.
   */
  activateTable?: string;
  /**
   * Asked before a write, with the new value and the old; resolve false and
   * nothing is written — the cell keeps its value. For the few changes that
   * move more than they look like (a vendor item's inventory item:
   * `catalog/confirmRelink`). Absent, every write commits as before.
   */
  confirmChange?: (
    next: string | number | null,
    before: string | number | null
  ) => Promise<boolean>;
  /**
   * A column STORED in one unit and read in another.
   *
   * `format` is display-only and editing deliberately shows the raw value, which
   * is right for money but wrong for a unit change: showing 0.50 at rest and
   * putting 30 in the box the moment you click it invites someone to type an
   * hour figure into a minutes column. `scale` converts BOTH ways, so the cell
   * is honestly in the reader's unit end to end and the database keeps its own.
   *
   * Built for `timesheets.unpaid_break_minutes`, which is minutes in the schema
   * and has to read as hours beside Regular / OT / Worked (Mark, 2026-08-05:
   * "break times should be in fractions of an hour instead of minutes to fit
   * with hours worked"). Null passes through untouched at both ends — an empty
   * cell has no unit.
   */
  scale?: { toShown: (stored: number) => number; toStored: (shown: number) => number };
  /**
   * A field whose value is PROSE — a recipe step, a storage note.
   *
   * It edits in a textarea, so Enter makes a paragraph instead of saving, and
   * it rests with `whitespace-pre-wrap` so the line breaks somebody typed are
   * still there when they come back. ⌘/Ctrl+Enter and blur both save, since
   * with Enter spoken for there has to be a keyboard way out.
   */
  multiline?: boolean;
  /** How tall a multiline editor opens — and, boxed, how tall it rests, so the
   *  two never differ. 4 is a paragraph; 8 is a page of violations. */
  rows?: number;
  /** A multiline field the reader can drag TALLER (never wider) by a grip in
   *  its corner, at rest and while editing — `ui/HeightGrip`. The height is
   *  remembered per field (`table.column`) in this browser. */
  resizable?: boolean;
  /**
   * A FLOOR IN PX for a boxed multiline field, worn at rest AND by the editor's
   * sizer, so the box does not jump on click. For a note that has to line up
   * with the fields beside it rather than hold a paragraph's worth — the
   * production plan's Notes, three field rows tall so its foot meets Find's
   * (Mark, 2026-12-01). `rows` keeps its own floors; this one wins over them.
   */
  restHeight?: number;
  /** Wear a bounding box at rest instead of the dotted underline — see
   *  `INLINE_REST_BOXED`. For a stack of multiline notes, where the quiet cue
   *  leaves the fields indistinguishable from each other. */
  boxed?: boolean;
  /**
   * Render the VALUE and offer no edit at all — the Page Permissions sheet's
   * "Read Only" cell reaching a field block (2026-09-04, found by Mark on a
   * staff account editing a vendor). One switch here rather than a
   * conditional at every call site, because a field block with twelve cells
   * would otherwise carry twelve copies of the same `editable ? … :` and drift
   * the way the hand-rolled dialogs did. Wears `READ_ONLY_VALUE`'s padding so
   * a column does not shift 4px between a role that may edit and one that may
   * not, and NO box: the box means "you can change this".
   */
  readOnly?: boolean;
  /**
   * Greyed and unwritable, but KEEPING its box — where `readOnly` drops it. For
   * a field that is editable in general and does not apply to this record
   * (a special order's Delivery scheduled on a pickup, 2026-09-16), so it sits
   * in line with its neighbours instead of reading as a different kind of
   * field. Honoured by `kind="date"` and by the typed kinds' resting button
   * (2026-10-02: an order's two discount fields, each disabled while the other
   * holds a value), not yet by `pick` or `time`.
   */
  disabled?: boolean;
}) {
  const router = useRouter();
  const supabase = createClient();
  const calcField = useCalcField();
  const [editing, setEditing] = useState(false);
  const growBox = useRef<HTMLSpanElement>(null);
  const grows = resizable && multiline;
  const [grownHeight, setGrownHeight] = useFieldHeight(
    grows ? `rf.fieldHeight.${table}.${jsonColumn ?? column}` : null,
  );
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * THE VALUE JUST SAVED, shown until the server's copy catches up.
   *
   * The editor closes on save, and the resting button used to go straight back
   * to the `value` prop — the OLD value — until `router.refresh()` had re-run
   * the whole route, a second or more later. So every inline edit in the app
   * looked, briefly, as though it had not taken (Mark, 2026-09-23, after the
   * same fix on the checklist walk). Wrapped in an object so a saved `null` can
   * be told from "nothing pending".
   *
   * Dropped the moment a new `value` arrives from the server (the "adjust
   * state while rendering" pattern, so there is no frame of the old value), and
   * on a failed write, so the cell falls back to what the database holds.
   */
  const [pending, setPending] = useState<{ v: string | number | null } | null>(null);
  const [seen, setSeen] = useState(saved);
  if (seen !== saved) {
    setSeen(saved);
    setPending(null);
  }
  const value = pending ? pending.v : saved;

  // The draft only exists while editing — seeded on open, discarded on close —
  // so a fresh server value after router.refresh() needs no re-sync effect.
  // What the reader sees and types. Identical to `value` unless `scale` is set.
  //
  // A NUMERIC STRING COUNTS AS A NUMBER HERE, and that is not politeness — it
  // is the `labor_rate` lesson that `lib/specialOrders`'s own `n()` was written
  // for. PostgREST hands `numeric` back as a STRING often enough that a caller
  // doing `row.tax_rate as number | null` (a CAST, which converts nothing) can
  // pass "0.09750" through a prop typed `number`. Without this the scale would
  // silently not apply, and a percentage cell would rest on "0.0975%".
  const asNumber =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : NaN;
  const shown = scale && Number.isFinite(asNumber) ? scale.toShown(asNumber) : value;

  function open() {
    setDraft(shown === null ? "" : String(shown));
    setError(null);
    setEditing(true);
  }

  async function save() {
    const trimmed = draft.trim();

    let next: string | number | null;
    if (trimmed === "") {
      next = null;
    } else if (kind === "number") {
      // A number cell accepts arithmetic — "4*9*25" stores 900. A plain number
      // is just an expression that evaluates to itself, so this is a widening,
      // not a change of behaviour.
      const value = evaluateNumeric(trimmed);
      if (value === null) {
        setError(looksLikeExpression(trimmed) ? "can't work that out" : "not a number");
        return;
      }
      // Back into the column's own unit before anything is compared or written.
      next = scale ? scale.toStored(value) : value;
    } else {
      next = trimmed;
    }

    if (next === null && !nullable) {
      setError("required");
      return;
    }
    setEditing(false);
    await write(next, true);
  }

  /**
   * The write itself, shared by the typed editors and by `kind="pick"` — which
   * has no draft and no blur, so it can't go through `save`.
   *
   * `reopen` is for the typed path only: putting the box back with the value
   * still in it is how a failed write stops being silent. A pick has nothing to
   * put back, and its error shows beside the closed control instead.
   */
  async function write(next: string | number | null, reopen: boolean) {
    if (next === value || (next === null && value === null)) return;
    if (confirmChange && !(await confirmChange(next, value))) {
      if (reopen) setEditing(true);
      return;
    }

    const before = value;
    setSaving(true);
    setError(null);
    setPending({ v: next });
    onPending?.(next);

    // A caller-supplied write replaces the statement and nothing else. It is
    // checked FIRST so none of the row-identity machinery below applies: a
    // definer function is handed the id it needs by the closure, and asking a
    // cell that writes through an RPC for a `match` would be asking it to
    // describe an update it never makes.
    if (onWrite) {
      const { error } = await onWrite(next);
      setSaving(false);
      if (error) {
        setPending(null);
        onPending?.(before);
        setError(error);
        if (reopen) setEditing(true);
        return;
      }
      router.refresh();
      return;
    }

    // One or the other; a cell with neither would silently update every row in
    // the table, so this is a hard stop rather than a default.
    const where = match ?? (id ? { id } : null);
    if (!where) {
      setSaving(false);
      setPending(null);
      onPending?.(before);
      setError("this field has no row to write to");
      return;
    }
    const { data, error } = await supabase
      .from(table)
      .update(
        jsonColumn && jsonPath
          ? { [jsonColumn]: setJsonPath(jsonDocument, jsonPath, next) }
          : arrayColumn && arrayIndex !== undefined
            ? {
                [arrayColumn]: setArraySlot(
                  arrayStrip,
                  arrayIndex,
                  next,
                  arrayWidth ?? arrayStrip?.length ?? 0
                ),
                ...(alsoUpdate?.(next) ?? {}),
              }
            : { [column]: next, ...(alsoUpdate?.(next) ?? {}) }
      )
      .match(where)
      // THE ROW COUNT IS THE ONLY HONEST SUCCESS TEST. An update RLS will not
      // let through matches zero rows and returns no error, and since `pending`
      // it would otherwise leave the typed value on screen as though it had
      // been saved. Selecting the key columns back is the cheapest way to ask.
      .select(Object.keys(where).join(","));
    setSaving(false);
    if (error || !data || data.length === 0) {
      setPending(null);
      onPending?.(before);
      setError(error?.message ?? "not saved");
      if (reopen) setEditing(true);
      return;
    }
    router.refresh();
  }

  // The answer, while you're still typing the sum. Only for something that
  // actually looks like a calculation — echoing "= 900" under a box you just
  // typed 900 into would be noise.
  const preview =
    editing && kind === "number" && looksLikeExpression(draft)
      ? evaluateNumeric(draft)
      : null;

  // A chosen value writes on the spot (unless the caller passed
  // `confirmChange`): there's no draft to abandon, which is the same call BaseUnitEditor made ("picking a unit IS
  // the edit") and the reason the control can live in a table cell at all.
  if (readOnly) {
    const label =
      kind === "pick"
        ? (options?.find((o) => o.value === String(value))?.label ??
          (value === null ? null : String(value)))
        : shown === null || shown === ""
          ? null
          : format
            ? format(shown)
            : String(shown);
    return (
      <span
        aria-label={ariaLabel ?? column}
        className={`${READ_ONLY_VALUE} ${align === "right" ? "text-right tabular-nums" : ""} ${
          multiline ? "whitespace-pre-wrap" : ""
        } ${label === null ? emptyClassName : ""} ${className}`}
      >
        {label ?? (fieldPlaceholder(placeholder, boxed) || "\u00A0")}
      </span>
    );
  }

  if (kind === "pick") {
    return (
      <span className="inline-flex w-full flex-col">
        <PickList
          value={value === null ? null : String(value)}
          options={options ?? []}
          allowNew={allowNew}
          clearable={clearable ?? nullable}
          clearLabel={clearLabel}
          disabled={saving}
          placeholder={placeholder}
          ariaLabel={ariaLabel ?? column}
          align={align}
          activateTable={activateTable}
          onPick={(next) => void write(next === "" ? null : next, false)}
          // The three kinds that do not click-to-edit each carry their own
          // control, so `boxed` has to be handed to each of them or a page
          // that boxes its fields boxes only the typed ones — which says the
          // pickers and dates are NOT editable, the exact opposite of what the
          // box is for.
          boxed={boxed}
          className={className}
        />
        {error && <span className="text-xs text-accent">{error}</span>}
      </span>
    );
  }

  // A DATE ALWAYS SHOWS ITS CALENDAR (Mark, 2026-08-02: "always include a
  // calendar picker for any date field"). So `kind="date"` is the second kind
  // that doesn't click-to-edit — a date input is already a box you can type
  // into AND a picker, and hiding that behind a dotted underline cost the one
  // affordance a date has that no other field does.
  //
  // The box itself is `ui/DateField`, which carries the Safari empty-date
  // apparatus and the reasons for it. All that's left here is the write.
  // A `time` column, and the third kind that does NOT click-to-edit — the box
  // is `ui/TimePicker`, our own Mac window of hours and minutes with a typed
  // field at its foot (Mark, 2026-09-11: "Make all time pickers use our own";
  // it was the browser's `<input type="time">` through `ui/TimeField`).
  //
  // It writes ON CHANGE: the picker only reports a finished `HH:MM` (Set, Enter
  // or a click away), so there is no half-picked state to protect.
  if (kind === "time") {
    return (
      // `inline-flex` is SHRINK-TO-FIT, so a boxed control's `w-full` resolves
      // against its own content and the field comes out the width of the value
      // rather than the width of the column. Measured: a boxed date sat at
      // 144.5px in a row of 214.3px fields, which is the misalignment this was
      // meant to end.
      <span className={boxed ? "flex w-full flex-col" : "inline-flex flex-col items-start"}>
        <TimePicker
          value={value === null ? null : String(value)}
          disabled={saving}
          required={!nullable}
          ariaLabel={ariaLabel ?? column}
          className={className}
          boxed={boxed}
          onChange={(next) => {
            if (next === null && !nullable) {
              setError("required");
              return;
            }
            if (next === (value ?? null)) return;
            setError(null);
            void write(next, false);
          }}
        />
        {error && <span className="text-xs text-accent">{error}</span>}
      </span>
    );
  }

  if (kind === "date") {
    return (
      <span className={boxed ? "flex w-full flex-col" : "inline-flex flex-col items-start"}>
        <DateField
          value={value === null ? null : String(value)}
          disabled={saving || disabled}
          required={!nullable}
          // The same gap the `pick` branch had until 2026-08-08: `ariaLabel`
          // reached the text/number button and nothing else, so a date cell
          // announced its raw COLUMN NAME ("batch_date") however carefully the
          // caller had named it.
          ariaLabel={ariaLabel ?? column}
          className={className}
          boxed={boxed}
          onChange={(next) => {
            if (next === null && !nullable) {
              setError("required");
              return;
            }
            if (next === (value ?? null)) return;
            setError(null);
            void write(next, false);
          }}
        />
        {error && <span className="text-xs text-accent">{error}</span>}
      </span>
    );
  }

  if (editing && multiline) {
    return (
      <span className="flex flex-col">
        {/* `w-full` on the WRAPPER is what makes this work in both kinds of
            parent, and it is the whole reason the sizer can be safe. Where the
            column has a definite width — a `table-fixed` cell, a `dl` track —
            it fills it, exactly as the resting button's own `w-full` does.
            Where the parent is shrink-to-fit, a percentage cannot resolve, so
            it falls back to the sizer's content width, which is the resting
            button's width. One rule, both cases. */}
        <span ref={growBox} className="relative block w-full">
          <Sizer
            text={draft}
            align={align}
            boxed={boxed}
            multiline
            rows={rows}
            minHeight={grows ? grownHeight : restHeight ?? null}
          />
        <textarea
          autoFocus
          rows={rows}
          value={draft}
          disabled={saving}
          autoComplete="off"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            // Enter is a paragraph break here, so the commit moves to the
            // modifier — a field you can only leave by clicking elsewhere is
            // one you can't fill in from a keyboard.
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save();
            if (e.key === "Escape") {
              // Handled here — a dialog around the cell must not close too.
              e.preventDefault();
              setError(null);
              setEditing(false);
            }
          }}
          className={`${grows ? "resize-none" : "resize-y"} ${INLINE_EDITING}`}
        />
        {grows && <HeightGrip target={growBox} onHeight={setGrownHeight} />}
        </span>
        {error && <span className="text-xs text-accent">{error}</span>}
      </span>
    );
  }

  if (editing) {
    // `flex w-full`, not `inline-flex`: the RESTING button is returned bare, so
    // its own `w-full` resolves against the table cell. An `inline-flex` wrapper
    // here is shrink-to-fit, so everything inside it resolved against the
    // wrapper instead and the field came out at the text's width in a fixed
    // column.
    return (
      <span className="flex w-full flex-col">
        {/* `w-full` on the WRAPPER is what makes this work in both kinds of
            parent, and it is the whole reason the sizer can be safe. Where the
            column has a definite width — a `table-fixed` cell, a `dl` track —
            it fills it, exactly as the resting button's own `w-full` does.
            Where the parent is shrink-to-fit, a percentage cannot resolve, so
            it falls back to the sizer's content width, which is the resting
            button's width. One rule, both cases. */}
        <span className="relative block w-full">
          <Sizer text={draft} align={align} boxed={boxed} />
        <input
          autoFocus
          value={draft}
          disabled={saving}
          // Same reason as the date box above: no restored values, no autofill.
          autoComplete="off"
          // No date here any more — `kind="date"` returned above with a picker
          // that's always on screen.
          // iOS's number pad has no operators, so on a touch device the field
          // asks for no system keyboard at all and `ui/CalcPad` supplies one
          // that has them. Only on the kind that runs `evaluateNumeric`.
          {...(kind === "number" ? calcField : {})}
          // The editor carries the resting button's name, so it keeps it while
          // you type — and `ui/CalcPad`'s title bar reads it to say which field
          // the pad is on.
          aria-label={ariaLabel ?? column}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") {
              // Handled here — a dialog around the cell must not close too.
              e.preventDefault();
              setError(null);
              setEditing(false);
            }
          }}
          // NO `w-full` or `min-w-16` of its own — the box is the Sizer's, and
          // this fills it.
          className={`${INLINE_EDITING} ${
            align === "right" ? "text-right tabular-nums" : ""
          }`}
        />
        </span>
        {error ? (
          <span className="text-xs text-accent">{error}</span>
        ) : (
          preview !== null && (
            <span className="text-xs tabular-nums text-muted">= {preview}</span>
          )
        )}
      </span>
    );
  }

  const resting = (
    <button
      type="button"
      onClick={open}
      disabled={disabled}
      title={disabled ? undefined : "Click to edit"}
      aria-label={ariaLabel ?? column}
      // A stop for `ui/CalcPad`'s ‹ ›: at rest this cell is a button, and
      // clicking it opens the calculator field.
      data-rf-calc-opener={kind === "number" ? "" : undefined}
      // Dotted underline at rest — the quietest possible "this is editable".
      className={`w-full ${INLINE_BOX} ${restLook(boxed, multiline, align, rows)} ${
        disabled ? "opacity-35" : "hover:bg-neutral-100"
      } ${
        align === "right" ? "text-right tabular-nums" : "text-left"
      } ${multiline ? "whitespace-pre-wrap" : ""} ${
        shown === null || shown === "" ? emptyClassName : ""
      } ${className}`}
      style={
        grows && grownHeight
          ? { minHeight: grownHeight }
          : restHeight
            ? { minHeight: restHeight }
            : undefined
      }
    >
      {/* A NON-BREAKING SPACE when there is nothing to show and no placeholder
          to show instead. A caller that passes `placeholder=""` — the recipe
          sheet's note column — otherwise rendered a button with no line box at
          all: 4px tall, which is both a hard thing to click and the last cell
          that still jumped, from 4px to a full line, the moment you did.
          Invisible either way, so nothing looks different at rest. */}
      {shown === null || shown === ""
        ? // A box says "empty" by itself, so the dash comes off — see
          // `fieldPlaceholder`. The non-breaking space stays: it is what gives
          // the button a line box, and without it an empty cell is 4px tall.
          fieldPlaceholder(placeholder, boxed) === ""
          ? "\u00A0"
          : fieldPlaceholder(placeholder, boxed)
        : format
          ? format(shown)
          : String(shown)}
    </button>
  );

  if (!grows) return resting;
  return (
    <span ref={growBox} className="relative block w-full">
      {resting}
      {!disabled && <HeightGrip target={growBox} onHeight={setGrownHeight} />}
    </span>
  );
}
