// THE APP'S DESIGN LANGUAGE, IN PRINT — the parts every document drawn in it
// shares (the special-order documents since 2026-09-25, and the purchase
// order). Extracted when the second family arrived, so the two cannot drift:
// a masthead, a heading, a field or a group band here is the same thing on a
// quote and on a PO.
//
// What each rule is on screen: the black masthead band is the app's masthead;
// the heading is `ui/PageHeading` (big bold caps, a tracked caption); a
// section head is `ui/SectionHeading`; a field is a detail screen's `dl` —
// grey tracked caps beside a black value, NO box, since nothing printed is
// editable; the table head and group band are `DataTable`'s; an empty value is
// an em dash.

import { StyleSheet, Text, View } from "@react-pdf/renderer";

/* The app's tokens, in print. */
export const INK = "#000000";
export const MUTED = "#545454"; // --rf-neutral-600, secondary text
export const SUBTLE = "#757575"; // --rf-neutral-500, captions and labels
export const HAIRLINE = "#e4e4e4"; // --rf-neutral-200
export const STRIP_FILL = "#f1f1f1"; // --rf-neutral-100, a group strip
export const MARK_FILL = "#ffe98a"; // --rf-yellow-200
export const STOP_FILL = "#ffcfc9"; // --rf-red-200, "stop"

/* Tracking, as the app sets it: +0.06em for names and commands, +0.12em for
   labels. react-pdf takes letterSpacing in points, so it is per size. */
export const caps = (size: number, em: number) => ({
  fontSize: size,
  letterSpacing: size * em,
  textTransform: "uppercase" as const,
});

export const PAGE_X = 40;

export const docStyles = StyleSheet.create({
  page: {
    // The masthead is ABSOLUTE and fixed, so it sits on every page without
    // pushing the flow; the page's own top padding clears it.
    paddingTop: 40 + 20,
    paddingBottom: 44,
    paddingHorizontal: 0,
    fontFamily: "Helvetica",
    fontSize: 9,
    color: INK,
  },

  /* ---- masthead ---- */
  masthead: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: INK,
    paddingHorizontal: PAGE_X,
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  wordmark: { ...caps(13, 0.06), fontFamily: "Helvetica-Bold", color: "#fff" },
  mastheadRight: { alignItems: "flex-end" },
  mastheadLine: { ...caps(6.5, 0.12), color: "#fff", marginTop: 1.5 },

  body: { paddingHorizontal: PAGE_X },

  /* ---- page heading ---- */
  headingRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  kicker: { ...caps(7.5, 0.12), color: SUBTLE },
  h1: {
    ...caps(22, -0.02),
    fontFamily: "Helvetica-Bold",
    marginTop: 3,
    lineHeight: 1.1,
  },
  caption: { ...caps(7.5, 0.12), color: SUBTLE, marginTop: 5 },
  numberBlock: { alignItems: "flex-end" },
  number: { fontSize: 22, fontFamily: "Helvetica-Bold", marginTop: 3 },

  /* ---- section heading (ui/SectionHeading) ---- */
  sectionHead: {
    ...caps(9, 0.08),
    fontFamily: "Helvetica-Bold",
    paddingBottom: 4,
    borderBottomWidth: 2,
    borderBottomColor: INK,
    marginBottom: 7,
  },
  sectionCount: { color: SUBTLE, fontFamily: "Helvetica" },

  /* ---- field blocks ---- */
  blocks: { flexDirection: "row", gap: 22, marginTop: 20 },
  block: { flexGrow: 1, flexBasis: 0 },
  field: { flexDirection: "row", marginBottom: 4 },
  // paddingTop sets the label's baseline level with the value's first line.
  // react-pdf puts a value's extra leading BELOW each line, not split above
  // and below, so the value's leading does not move this.
  label: { ...caps(6.5, 0.12), color: SUBTLE, width: 54, paddingTop: 1.5 },
  // 8.5pt with 1.35 leading (Mark, 2026-09-25: the values at 9pt with no
  // leading looked "a little too big/cramped", worst on a wrapped address).
  // The leading is safe HERE: the extra blank line react-pdf once reserved
  // came from `lineHeight` on a TABLE cell's flexBasis-0 column (the item
  // notes), and a field's value measured clean at every wrap — checked on the
  // PO's addresses and the quote's contact block.
  value: { flexGrow: 1, flexBasis: 0, fontSize: 8.5, lineHeight: 1.35 },
  empty: { color: SUBTLE },

  /* ---- tables (DataTable) ---- */
  items: { marginTop: 20 },
  tableHead: {
    flexDirection: "row",
    borderBottomWidth: 2,
    borderBottomColor: INK,
    paddingBottom: 4,
  },
  th: { ...caps(6.5, 0.12), color: SUBTLE },
  itemName: { ...caps(8.5, 0.06), fontFamily: "Helvetica-Bold" },
  /* DataTable's group band: black, white caps. */
  groupBand: {
    ...caps(7.5, 0.12),
    fontFamily: "Helvetica-Bold",
    color: "#fff",
    backgroundColor: INK,
    paddingHorizontal: 6,
    paddingVertical: 4,
    marginTop: 8,
  },

  prose: { fontSize: 9, color: INK },

  /* ---- footer ---- */
  footer: {
    position: "absolute",
    bottom: 20,
    left: PAGE_X,
    right: PAGE_X,
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopWidth: 0.75,
    borderTopColor: HAIRLINE,
    paddingTop: 6,
  },
  footerText: { ...caps(6.5, 0.12), color: SUBTLE },
});

/**
 * A QUARTER INCH ABOVE THE MASTHEAD (Mark, 2026-09-30) on every special-order
 * and purchasing document, then the production packet. It began with the
 * emailed ones: a mail client previews the PDF directly under the message, and
 * iCloud trims any blank lines at the end of the text, so the gap has to be on
 * the page. Spread AFTER `docStyles`; recipes, checklists, tags and the vendor
 * item list keep their masthead at the top edge.
 */
export const TOP_GAP = 18; // pt: 1/4"
export const topGapDocStyles = {
  page: { ...docStyles.page, paddingTop: docStyles.page.paddingTop + TOP_GAP },
  masthead: { ...docStyles.masthead, top: TOP_GAP },
};

/**
 * THE KITCHEN'S PAPER WEARS ITS TITLE IN THE BAND (Mark, 2026-11-29: "I think
 * the header is a waste of space … nothing in the header area would be missed
 * if it were gone"). The production packet's sheets and the kitchen order sheet
 * used to spend their top on the masthead — the org's name and when it printed
 * — and then on a white title block under it. The title block now IS the band,
 * and the org's name and the print stamp are gone: the shop knows whose paper
 * it is, and the one date that matters on a kitchen sheet, AS OF, rides in the
 * band's right side.
 *
 * Customer- and vendor-facing documents (quote, invoice, PO) keep the
 * masthead — they leave the building, and there the org's name is the point.
 *
 * IN FLOW AND `fixed`, not absolute: the band's height depends on its content
 * (a blurb, a note, a second line of shops), so the page cannot pad for it by a
 * constant. A fixed element in flow repeats on every page AND reserves its own
 * height there, so a sheet that runs to page 2 opens with its title again.
 * The page's top padding is only `TOP_GAP`.
 */
export const bandPageStyle = { ...docStyles.page, paddingTop: TOP_GAP };

const BAND_DIM = "#bdbdbd"; // a kicker on black — the band's SUBTLE
const BAND_SOFT = "#dcdcdc"; // a note on black — the band's MUTED

const bandStyles = StyleSheet.create({
  band: {
    backgroundColor: INK,
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    paddingTop: 8,
    paddingBottom: 9,
    marginBottom: 12,
  },
  left: { flexGrow: 1, flexBasis: 0, paddingRight: 24 },
  right: { alignItems: "flex-end" },
  kicker: { ...caps(7, 0.12), color: BAND_DIM },
  title: { fontFamily: "Helvetica-Bold", color: "#fff", marginTop: 2, lineHeight: 1.1 },
  aside: { fontFamily: "Helvetica-Bold", color: "#fff", marginTop: 2 },
  note: { fontSize: 8, color: BAND_SOFT, marginTop: 3 },
  asideNote: { ...caps(6.5, 0.12), color: BAND_DIM, marginTop: 3 },
});

/**
 * react-pdf's render props, as a `render` callback receives them. The
 * sub-page pair is what makes a count PER FORM: one `<Page>` element is one
 * form (a premade schedule, a tray guide, a kitchen order) however many sheets
 * of paper it wraps onto.
 *
 * THE SUB-PAGE PAIR IS ABSENT WHILE THE DOCUMENT IS BEING SPLIT. react-pdf
 * calls every `render` once per page as it decides where pages break, passing
 * only `pageNumber`, and then once more per finished page with all four
 * (`@react-pdf/layout` 4.6, `splitPage` vs `resolvePageIndices`). So a callback
 * must return text of the same SIZE in both passes, and the final pass is the
 * only one that knows which form's page it is on.
 */
export type PageProps = {
  pageNumber: number;
  totalPages?: number;
  subPageNumber?: number;
  subPageTotalPages?: number;
};

/** "1 of 2" — the page within this form, not within the whole print job. */
export function formPageCount({ pageNumber, subPageNumber, subPageTotalPages }: PageProps): string {
  return `${subPageNumber ?? pageNumber} of ${subPageTotalPages ?? 1}`;
}

/**
 * A band's label that says "(CONT.)" on every page after the first that the
 * band is repeated on (Mark, 2026-11-29: "repeat the band on page two but
 * append it with a shortened version of 'continued'").
 *
 * The band is a `fixed` child of its group's container, so react-pdf copies it
 * onto every page the group spans; this decides which copy is the first. It
 * remembers the lowest page it was drawn on in the FINAL pass (the only one
 * carrying `subPageNumber` — see `PageProps`) and marks any later page. While
 * the document is still being split it answers with the longer form, so the
 * space a line needs is never under-measured. One call per band.
 */
export function continuedLabel(label: string): (p: PageProps) => string {
  let first: number | null = null;
  return ({ pageNumber, subPageNumber }) => {
    if (subPageNumber === undefined) return `${label} (cont.)`;
    if (first === null || pageNumber < first) first = pageNumber;
    return pageNumber > first ? `${label} (cont.)` : label;
  };
}

/**
 * The black title band: what the sheet is on the left (kicker, title, notes),
 * which night or which order on the right. Empty notes are skipped, so a caller
 * passes `null` rather than branching.
 *
 * THE RIGHT-HAND KICKER IS THE FORM'S PAGE COUNT, "1 of 2" (Mark, 2026-11-29:
 * replace "No." and "Night" with it). The value under it — the night's date, or
 * the order's number — says what it is without a label.
 */
export function TitleBand({
  kicker,
  title,
  titleSize = 18,
  notes = [],
  aside,
  asideSize = 14,
  asideNotes = [],
  asideKicker,
  inset = PAGE_X,
}: {
  kicker: string;
  title: string;
  titleSize?: number;
  notes?: (string | null | undefined)[];
  aside: string;
  asideSize?: number;
  asideNotes?: (string | null | undefined)[];
  /**
   * Said on the page-count line, before the count: "For DF01, DF02 · 1 of 2".
   * The tray guides fold their notes into the two kicker lines this way, so
   * their band is two lines and every small line in it is the same type (Mark,
   * 2026-11-29).
   */
  asideKicker?: string | null;
  /** The page's side margin — 40pt, or the tray guides' 19pt. */
  inset?: number;
}) {
  return (
    <View style={[bandStyles.band, { paddingHorizontal: inset }]} fixed>
      <View style={bandStyles.left}>
        <Text style={bandStyles.kicker}>{kicker}</Text>
        <Text style={[bandStyles.title, caps(titleSize, -0.02)]}>{title}</Text>
        {notes.filter(Boolean).map((n, i) => (
          <Text key={i} style={bandStyles.note}>
            {n}
          </Text>
        ))}
      </View>
      <View style={bandStyles.right}>
        <Text
          style={bandStyles.kicker}
          render={(p) => [asideKicker, formPageCount(p)].filter(Boolean).join(" · ")}
        />
        <Text style={[bandStyles.aside, { fontSize: asideSize }]}>{aside}</Text>
        {asideNotes.filter(Boolean).map((n, i) => (
          <Text key={i} style={bandStyles.asideNote}>
            {n}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** Quantities print as integers where they are integers — "1", never "1.00". */
export function qtyText(qty: number): string {
  return Number.isInteger(qty) ? String(qty) : String(Number(qty.toFixed(2)));
}

const WEEKDAY = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

/** `2026-10-03` → `SAT 2026-10-03` — the app's ISO date with its weekday. */
export function isoDay(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  if (!m) return "";
  const day = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay();
  return `${WEEKDAY[day]} ${m[0]}`;
}

/** A label beside its value, a detail screen's `dl` row; `—` when empty. */
export function Field({ label, value }: { label: string; value: string | null | undefined }) {
  const v = (value ?? "").trim();
  return (
    <View style={docStyles.field}>
      <Text style={docStyles.label}>{label}</Text>
      <Text style={v ? docStyles.value : [docStyles.value, docStyles.empty]}>{v || "—"}</Text>
    </View>
  );
}

/** The fixed footer: what this is on the left, the page count on the right. */
export function DocFooter({ children }: { children: string }) {
  return (
    <View style={docStyles.footer} fixed>
      <Text style={docStyles.footerText}>{children}</Text>
      <Text
        style={docStyles.footerText}
        render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`}
      />
    </View>
  );
}
