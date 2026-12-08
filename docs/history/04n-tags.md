<!-- Moved verbatim from CLAUDE.md on 2026-09-18 (Claude Code /doctor). Everything below line 2 is the original text. -->

4n. ✅ **TAGS — the case signs, priced at print time (migration 095, APPLIED
   and LOADED 2026-09-06: 86 tags, 249 backgrounds; a second `--apply` filed
   0).** Mark: "Tags are the display signs we use in different parts of the
   shop. They are linked to production items so they are aware of price … we
   use a custom font and they require special kerning and line breaks, so
   chose instead to make the tags outside of FMP, and overlay the price on top
   when printing. There are three sizes: 2x3.5", 2x8" and 2x10"."
   *Probe, don't read this line*: `select count(*) from display_tags` (86),
   `… from display_tag_images` (249), `… from display_tags where
   production_item_id is null` (5).
   FMP's `DisplaySigns` table (DF-Premade-Production) → `display_tags` +
   `display_tag_images` (one row per SIZE, `unique (tag_id, size)`), a private
   `display-tags` bucket, membership read and purchaser+ write (the Page
   Permissions row). **NO PRICE COLUMN**: the art carries the price of the day
   it was made, and the whole point is to cover it with the linked item's
   CURRENT price — `resolveItemPrice` at the WORKING shop, exactly as
   `/production-items` shows it.
   **THE GEOMETRY LIVES ONCE, in `lib/displayTags.ts`**, read by the PDF
   (`components/tags/pdf/TagSheetPdf`) and the CSS preview (`TagPreview`), so
   they can differ only by font metrics. It was MEASURED: over 151 raster
   files the baked-in price sits at x 0.442–0.557 / y 0.808–0.880 (2x3.5) and
   x 0.462–0.537 / y 0.773–0.887 (2x8), every file agreeing to three
   decimals, which is what makes one black box per size safe. Built-in
   Helvetica-Bold at 15 / 23 pt (Mark: no font file). Sheets are plain paper,
   cut by hand: 2x3.5 8-up (2×4 portrait), **2x8 AND 2x10 3-up LANDSCAPE** —
   10" does not fit portrait, and 2x8 went landscape the same day because a
   portrait sheet left a quarter-inch side margin inside some printers'
   unprintable edge, losing the cut marks — packed edge to edge, centred,
   hairline cut marks in the margins (every margin ≥ ½", fixture-pinned).
   **EVERY "2x10" FILE IS THE 2x8 ARTWORK** (2400×600 px, 8"×2"); a 2x10 is
   that art centred on a 10" black label, an inch of black each side, which
   is seamless because the backgrounds are black.
   **The images are in `~/Desktop/fmpdocs/`, not the Tags export folder**,
   named `{Title}_{size}_{original}`; `migration/load-tags.mjs` (`--dir`)
   matches on title + size, rasterises the 22 PDF backgrounds with poppler's
   `pdftoppm` at 300 dpi (the app itself REFUSES a PDF — `TAG_IMAGE_ACCEPT`),
   and links by `PI:<DonutID>` verbatim (zero-padded). Five records carry a
   stale DonutID and load UNLINKED — Hüsker Blü and MC5 Spice both say 26,
   Lemon at Work 230, Eggnostic Front 102, "The Billie-Ache" blank — and the
   first "The Jelly Sound" (51) points at Lemon At Work; the loader names all
   of them and the record's Item picker is the fix.
   Screens: `/tags` opens on **On the plan** — tags whose donut is on the
   working shop's plans in force ON THE PICKED DAY, that day's WEEKDAY, par
   null or > 0 (`onPlanItemIds`) — with All tags and a search that reaches
   everything. **The day is a calendar box in the filter row** (Mark, the
   same day: "default is the current day, and 'on the plan' finds the donuts
   that are on the plan for whatever day it's set to"), riding in the URL as
   `?date=` because the SERVER decides which plans are in force (`/events`'
   window rule: a `router.push`, the default writing no param;
   `planDateParam` refuses a rolled-over date). It first read the whole
   week; measured on DF01 the weekday matters — Monday 23, every other day
   24. `DateField boxed` in a `w-44` wrapper is the filter row's h-9 dress;
   `variant="field"` is the public form's 48px box and ran the row over. The
   row reads **All tags 84 · On plan 23 · FOR 09/06/2026** (three passes the
   same day): the count sits between the cell and the box, so the box needed a
   word of its own or two numbers ran together. **Search and tier ride in the
   URL** (`?q=`, `?tier=all`, `replaceState`, seeded from the address bar —
   `urlFilterParams`' rule) so the breadcrumb restores the view; a bare
   `useState("")` had lost a search on the way back from a record. Default
   sort is **Item**. No tagline under the heading; the selection bar sits
   under the FILTER ROW, not the table.
   **Delete and Duplicate have three doors and ONE implementation each**
   (`components/tags/tagWrites.ts`): the selection bar's Delete (names the
   tag when one, the count when several, and how many backgrounds go), a ⋯
   row menu (Duplicate · Delete, unlabelled so the Columns menu never offers
   it, purchaser+ only), and the record's own two buttons. Duplicate makes
   "… copy" (`duplicateTitle`) with the same item, description and state and
   every background COPIED in the bucket under the new tag's folder — 095's
   policies authorise off the folder, so a copy cannot share objects — and
   lands on it; a size that failed to copy is named on arrival (`?warning=`).
   **2x8 prints LANDSCAPE as well as 2x10** (Mark: a portrait sheet's
   quarter-inch side margin lost the cut marks inside some printers'
   unprintable edge); every sheet margin ≥ ½", fixture-pinned. a selection column
   for every role (printing is a read act) and a bar with Print 2x3.5 / 2x8 /
   2x10, each counting the selected tags that have THAT background AND a
   price. `/tags/[id]`: title, item, active, description, then the three
   sizes previewed with the shop's price over them and Attach / Replace /
   Remove per slot (upload = storage then upsert on `(tag_id, size)` then the
   old object; remove = row then object).
   Verified: harness as real roles (supervisor updates 0 with no error,
   purchaser writes, anon 0, cascade and set-null); the real sheets rendered
   in Node over the real art BEFORE the load (`renderToBuffer`, data: URIs,
   `pdftoppm` to look); live at DF01: 24 of 86 on the plan, a 23-tag 2x8 run
   built IN THE BROWSER from the signed URLs (8 pages, 23 images, portrait),
   a throwaway tag created, a canvas PNG attached, removed (object gone — the
   signed URL still answers 200 for a while, which is the storage CDN's cache
   and not a failed delete) and deleted, back to 86 / 249. **1641 fixtures.**


   **HIDE PRICE AND REPLACE DESCRIPTION (Mark, 2026-11-20)** — two checkboxes
   in the selection bar, before the Print buttons, both off by default and
   neither remembered. **Hide Price** keeps the black box over the art's
   baked-in price and sets nothing in it, so a tag with NO price can print
   under it (only the background is required then). **Replace Description**
   covers the art's baked-in description with a second black box and sets the
   record's Description in it; a tag whose Description is blank keeps the
   art's own words rather than printing an empty box. 31 of 84 tags had a
   Description that day, the longest 115 characters (Pride Donuts).
   The zone was MEASURED like the price (white-pixel row bands over the same
   151 raster files): 2x3.5 title ends ≤ 0.487, description 0.503–0.740,
   price from 0.807; 2x8 title ends ≤ 0.357, description 0.463–0.697, price
   from 0.775. `DESCRIPTION_ZONE` runs from just under the lowest title to the
   top of the price box, full art width. **Two 2x3.5 files start higher** —
   Fudgegazi and Paramoreo have a one-line title and their description from
   0.443, so a sliver of the old first line shows above the box on those two.
   Type matches the art, read off it by width: 2x3.5 CAPITALS in Helvetica at
   12 pt, 2x8/2x10 sentence case in Helvetica-Bold at 18 pt, each stepping down
   by half a point until it fits (`fitDescription`). The LINES are broken in
   `lib/displayTags` from the AFM widths of the two bundled faces (copied out
   of `@react-pdf/pdfkit`) and the PDF draws one `Text` per line, so the
   renderer never makes its own breaks. The record's preview (`TagPreview`)
   does not show either option — they live on the list's print bar only.
   Verified: fixtures (both new cases checked red by breaking the zone and the
   fitter); real sheets rendered in Node over the Caramel Assault and Dag Nutty
   art at all three sizes. The bar itself was NOT checked in a browser — the
   test pane sat on `/lock`.

   **USE DESCRIPTION IS PER TAG NOW (Mark, 2026-12-07; migration 230, APPLIED
   2026-12-07)** — "make it a per-tag checkbox, and have the preview screen
   show it". The print bar's Replace Description checkbox is GONE; Hide Price
   stays there. `display_tags.use_description` (default false) is ticked on the
   record, under Description, and copies with Duplicate. The list page puts the
   trimmed Description into `TagRow.description` only when it is ticked, so
   `PrintTags` just passes it on. The record's three previews (`TagPreview`) now
   draw the same black box with the same lines as the sheet — `fitDescription`
   chooses the breaks for both, and the dash/quote straightening moved from
   the PDF into `lib/displayTags` (`tagSafeText`) so they break on the same
   characters. Both it and the record's Active are SWITCHES (Mark, the same day:
   "active and use description should be switches"), which ends the tag
   record's entry in `ui-parts.md`'s list of screens still on checkboxes.
   Verified: tsc, lint, 2610 fixtures; 230 applied by CLI (84 tags, all off);
   in the browser, ticking it on Pride Donuts saved, set the box on the 2x3.5
   and 2x8 previews with the sheet's breaks, and was ticked off again; `/tags`
   loads with the new select.

### 2026-12-08 — the tag selection's bar pins under the column labels

- `/tags`: the bar between the filters and the table (2026-09-06) is now pinned under the column labels, with Hide Price first, the print buttons, Delete and the refusal line unchanged.
- Since 2026-12-07 the schedule record's bar sits pinned under the column
  labels (`DataTable`'s `pinnedBar`, Mark: "what you can do with checked rows
  should be immediately apparent"). On 2026-12-08 every list with a selection
  took it, through one part, `ui/SelectionBar`, which takes the
  `ActionMenuItem`s the Actions menus already built. The menu keeps only what
  reads no selection; Clear Selection became the bar's Clear.
- A component that draws a dialog (`BillBatchActions`, `SpecialOrderBatchActions`,
  `InventoryItemActions`, `PrintPacket`) WRAPS THE TABLE rather than sitting in
  the bar. The bar is a sticky header cell, and a dialog drawn inside one is
  stuck in its stacking context, under the masthead.
