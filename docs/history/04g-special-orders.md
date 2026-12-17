<!-- Moved verbatim from CLAUDE.md on 2026-09-18 (Claude Code /doctor). Everything below line 2 is the original text. -->

4g. 🚧 **Special Orders** — specced 2026-08-16; **phases 1–3, 4a AND ALL OF 5
   DONE; 4b and 4c not built. Migrations 051–058, 067–069 and 099 + 100 are
   ALL APPLIED (099 + 100 by Mark, 2026-09-08). All three edge functions are
   deployed.**
   *Probe, don't read this line.*
   The module records, quotes, invoices, prints, emails as specialorders@, takes
   a customer's approval on a public page, takes inquiries on a public form,
   proposes the next step as things happen, **puts the order's donuts on a
   real production schedule**, and **makes a wholesale account's days by
   itself**. The inquiry form's build-your-order picker (4b) was built
   2026-09-24 (below); what remains is the organic-email parser (4c).

   **Shipped 2026-09-25, MIGRATION 139 APPLIED (Mark, same day), `square-pay` v11 (the pre-138 source) DEPLOYED — NEW
   PAYMENT: ONE INVOICE PER PAYMENT ASKED FOR. SUPERSEDES 138's SHAPE** (below,
   kept as history). Mark, before testing 138: "imagine a fresh order with no
   payments yet. It's for a wedding in December. We press [New Payment] …
   Balance Due, Deposit or Other … generates an invoice for the amount
   indicated and a note. The user is taken to the invoice where they can edit
   it or press Send … If it was a deposit, then when the event approaches we
   could press [it] again … Balance Due … a second invoice … for the remaining
   amount." Then: rename Take Payment to **New Payment**, add a **Cash**
   option, VERTICAL radios — (•) Cash Payment [$] · ( ) Invoice Balance Due ·
   ( ) Invoice Deposit [$] [%] · ( ) Invoice Other [$] — and "the deposit
   should only exist once someone asks for it".
   **The rule that makes several invoices per order safe — NO OVERLAP:** what
   is not yet invoiced = the order's total − payments on no live invoice (cash;
   a voided invoice's) − every line on its live invoices, paid or not
   (`special_order_uninvoiced`; `lib/newPayment.uninvoicedAmount`). A deposit
   or part payment may ask for at most that; a BALANCE line IS that, and still
   follows the order (128) — add donuts and the balance invoice grows and says
   Changed since sent; a deposit line keeps its figure. One live balance line
   per order.
   **139:** `customer_invoice_lines.kind` ('balance' default | 'deposit' |
   'other'). The line trigger (129's in full): a balance line's amount is
   worked out, a fixed one is checked (> 0, ≤ not yet invoiced), and a fixed
   line's AMOUNT may be edited by hand while its invoice is a draft — nothing
   else. Wording by `invoice_line_text`: "Deposit · Order #…", "Part payment ·
   …", and "Balance due · …" only when the order is on another live invoice,
   so a weekly wholesale invoice reads as before. The sync (129's in full)
   moves only balance amounts; new triggers re-sync an order when a line
   arrives, leaves or changes amount and when an invoice is voided (guarded
   against the sync's own writes). **`allocate_customer_invoice_payment` now
   settles the ORDER only when the order's balance reaches zero** — 124 settled
   it when its line was met, which would have moved the December wedding to
   Order and Print Order the moment its deposit was paid. `create_customer_
   invoice` refuses only a second BALANCE invoice. New signed-in RPC
   `create_payment_invoice(order, kind, amount, note)`: a draft, due on the
   org's terms, the note on it, "Added to invoice N (deposit of $x)" in the
   log; refuses in words (no customer, not a live order, a second balance
   invoice, nothing left, more than is left). 138 withdrawn: the approval
   trigger, `deposit_due`, `special_order_deposit` / `customer_invoice_deposit`
   and the `deposit_rate` column are dropped (no order had one);
   `claim_pay_token(p_token, p_pay)` is kept as is — with no `deposit_due` it
   charges the balance, and keeping the signature means no `square-pay` deploy
   is coupled to this file. `orgs.settings.special_orders.deposit_rate` stays,
   as New Payment's starting percentage.
   **The app:** the order's Payments tab has **New Payment…** in place of
   Take a payment and Create invoice… (and the "Billed on Invoice N" stop is
   gone — an invoiced order can still take cash or ask for more), and an
   **Invoices** table above Payments: invoice, what for, amount, status chip.
   The Info tab's Invoice row lists every live invoice. `NewPaymentDialog`:
   typing in an option's box chooses it; the deposit's $ and % fill each other
   (of the order's TOTAL, starting at Settings' 10%); Cash records a `Cash`
   payment on the order and asks the Paid-in-full question when it settles
   it; the others create the invoice and open it. The invoice record gained a
   "This invoice" column (editable on a draft deposit or part payment). A
   one-order invoice's PDF is itemized only for a balance line, and its gap
   row now reads "Deposits and earlier payments". Send ▸ Invoice goes to the
   order's BALANCE invoice; the list's Create Invoice… and Record Payment read
   only balance lines. QuickBooks: any line for PART of an order is refused
   with "collect this invoice through Square" (not modelled yet). 138's order
   switch, `/pay` choice, quote/PDF/email deposit lines and `square-pay` change
   are reverted in the source.
   **Verified** on a throwaway Postgres (001–139, 139 twice): deposit $36.85 →
   draft 1001, note, 4-day terms; refusals (over, zero, no customer); draft
   amount edit to $50 allowed, $500 refused, wording refused; deposit paid by
   the pay link → order unchanged (Quote, no paid date, no to-do); Balance Due
   → $331.65 "Balance due · …"; a second balance refused, other of $1 refused
   (nothing left); +10 donuts → $364.50, deposit still $36.85; $20 cash →
   $344.50; balance paid by hand → Order, Print Order, $0.00; voiding a deposit
   hands its $30 back to the balance line and drops its "Balance due" prefix;
   a sent deposit's amount refused; Create Invoice… refuses an order with a
   balance invoice. Fixtures 2,104 (`newPayment.fixtures.ts`; two breaks seen
   red). tsc, lint. NOT verified in the pane (signed out; 139 not applied).
   **Deploy:** apply 139 — the order screen reads `customer_invoice_lines.
   kind`, so it fails until then. `square-pay`'s source is back to v9; the
   deployed v10 is compatible (it asks for the balance) — redeploy to match.

   **Then (same day) — NEW INVOICE AND NEW PAYMENT ARE TWO DOORS.** Mark:
   "Now that we have both invoice and payment sections, I kinda feel like we
   should have dedicated New Invoice and New Payment buttons." **New
   Invoice…** under the Payments tab's Invoices section (always shown on an
   order that can take money, "No invoices yet." when empty): Balance Due (its
   figure, unboxed, aligned with the boxes), Deposit [$][%], Other [$], "Note on
   the Invoice"; Continue makes the draft and opens it. **New Payment…** under
   Payments: **Apply to** — each OPEN invoice with its whole due ("Invoice
   1010 · Deposit · $3.80 due"), the oldest chosen, then "The order — no
   invoice" — then Amount, How (the payment-type list, starting at Cash),
   Date, Note. On an invoice it is `record_customer_invoice_payment`, so the
   invoice closes when met and the database settles the order; on the order it
   is a plain row and asks Paid in full when it clears it. Without Apply to, a
   deposit paid in cash would have left its invoice asking for money already
   received while the balance invoice shrank. The order's Actions menu carries
   both rows. The page reads each open invoice's lines and tagged payments in
   the same wave as the schedule count. Also that day: Money on top of the
   tab with Invoices and Payments below it at every width, a 96px gutter
   between Money's columns, `.mac-radio`'s rules `>`-scoped and `ui/Radio`'s
   `after` slot (the amount boxes had been invisible).

   **SUPERSEDED BY 139 (above). Shipped 2026-09-25, MIGRATION 138 APPLIED (Mark, same day), `square-pay` v10 DEPLOYED — DEPOSITS,
   AS A PART OF THE ORDER'S ONE INVOICE.** Mark: "Being able to place a deposit
   is my next priority here. I want to get it right." First the research he
   asked for: QuickBooks has two deposit flows — a deposit requested on the
   INVOICE (the customer part-pays it; QBO's pay page always lets the customer
   type the amount, and that cannot be turned off), and a deposit requested on
   the ESTIMATE, which on payment converts the estimate to an invoice with the
   deposit as its first payment (held in a liability account until then).
   Square's invoices are one invoice with a DEPOSIT and a BALANCE request.
   Neither makes a second invoice, so 124's "a deposit invoice + a balance
   invoice, later" is WITHDRAWN — it was my inference, never asked for.
   Mark's model: "the payments area on a special order should just be payments
   made to invoices linked to the order", with a link to each — which the
   Payments tab already does for tagged payments (124).
   **His answers:** built as #1 (a deposit on the invoice) and #2 (asked for on
   the quote); a PERCENTAGE SETTING, 10%
   (`orgs.settings.special_orders.deposit_rate`, a fraction like `rush_rate`,
   seeded by 138, on Settings under Timing and limits); "most orders will just
   pay all at once … we need to be able to take a deposit, without having to
   take a deposit" — so it is OPT-IN PER ORDER; the switch lives on the ORDER,
   not the invoice (one fact, and the quote needs it before any invoice
   exists); the customer may pay the deposit OR in full; and approving a quote
   that asks for one makes the invoice with NO payment yet ("Invoice made, no
   payment yet"). Deposits are income today (Mark), booked like any pay-link
   payment; existing orders' payments are ignored — this is for go-live.
   **138:** `special_orders.deposit_rate` (null = none; check 0 < r < 1; on the
   log's watch list, 118's function copied in full plus one row).
   `special_order_deposit(order)` = `js_cents(total × rate)` in DOUBLE
   PRECISION like the screen; `customer_invoice_deposit(invoice)` sums them,
   each capped at its line. `pay_token_state` (131's body in full) adds
   `deposit_due` to an open invoice link — the deposit less what the invoice
   has collected — ONLY when that is more than nothing and less than the
   balance. `claim_pay_token(p_token, p_pay default 'balance')` replaces the
   one-argument version (dropped, so PostgREST has one to choose): 'deposit'
   charges `deposit_due`, falling back to the balance when none is due any
   more; `is_deposit` says which. An AFTER UPDATE OF approved_at trigger on
   `special_order_quote_tokens` makes the order's DRAFT invoice (org terms for
   the due date; lines filled by 128/129's triggers) when the order asks for a
   deposit — skipped, with a log line, for an order with no linked customer or
   one already on a live invoice; the approval itself never fails for it.
   **Nothing else moves**: a deposit does not settle the order or stamp a paid
   date (allocate's `v_share >= v_owed`), and the quote stays a quote.
   **The app:** the order's Money section has a "Deposit" switch ("Ask for a
   10% deposit", orders only, not templates or standing orders) and a
   "Deposit (10%)" figure under Total. The quote PDF, the signed copy and
   `/q` print "Deposit to hold your date (10%)" under the total (the quote
   snapshot carries `deposit`). The invoice record has a Deposit row (amount,
   rate, paid or still to pay); its PDF prints the deposit still due under
   Amount due; its email's `{pay_line}` is led by a sentence naming the
   deposit and saying paying in full is fine — on QuickBooks' page too, where
   the customer types the amount. `/pay` offers two choices, "Deposit, to hold
   your date" (selected first, because it is what the email named) and "Pay in
   full"; the page sends WHICH, never a figure; changing it updates the
   wallets' total without rebuilding the card fields. `square-pay` passes the
   choice to the claim and labels a deposit in Square's order, note and the
   payment row. `lib/customerInvoices.invoiceDeposit` is the SQL's rule in TS.
   **Verified:** every migration 001–138 replayed on a throwaway Postgres, 138
   twice. $368.50 at 10% → $36.85 (100.05 → 10.01 in both); 150% refused;
   approval → draft 1001 due in 4 days, line $368.50, Sold as special order;
   re-approval → already_approved, no second invoice; no customer → no
   invoice, the log says why; the link says `deposit_due` 36.85; claim
   'deposit' → 36.85, second claim busy, default → 368.50; after the deposit
   the order is unchanged (status, paid date, to-do) and the link offers only
   the balance, and a 'deposit' claim falls back to it; the rest → order
   settled at Order + Print Order, two tagged payments; anon can call the new
   claim. Fixtures 2,104 (`deposits.fixtures.ts`; the cap and the
   strict-less-than each broken to see red). tsc, lint. NOT verified in the
   pane — the hosted DB has no 138 yet — and no `deno check` (no Deno here).
   **Deploy order (done):** apply 138 (safe with the old `square-pay`: the new claim
   defaults to the balance), THEN redeploy `square-pay`. The order screen and
   the invoice read `deposit_rate`, so they fail until 138 is applied.
   **Open:** the invoice made on approval takes the org's terms as its due
   date, which suits the deposit rather than a balance due near the event;
   whether an order becomes status `order` when its deposit is paid (a held
   date) is untouched — 121's "a deposit moves nothing" stands.

   **Also 2026-09-24 — THREE SHOP NOTICES, AND NO MORE CC (DEPLOYED the same
   day: submit-inquiry v14, approve-quote v13, square-pay v9, qbo-sync v35,
   qbo-webhook v3 — the last with `--no-verify-jwt`, checked afterwards; a
   plain deploy would have turned verification on and bounced Intuit).** Mark asked which
   emails we should get at each step, then: "build the approval and
   paid-online emails, and stop the cc". The rule: the SHOP gets its own email
   only when a CUSTOMER acts without anybody here pressing a button — a new
   inquiry, a quote approved, a payment taken online — and no copy of what
   staff send themselves (the sent copy is in specialorders@ already).
   · `_shared/shopNotices.ts` — ONE pure, fixture-tested file holding the
     shared layout and all three builders (`buildInquiryNotice`,
     `buildApprovalNotice`, `buildPaymentNotice`). One file on purpose: Deno
     needs an import's `.ts` and the fixtures' CommonJS build cannot load one.
     `inquiryNotice.ts` folded into it.
   · `_shared/shopNotify.ts` — the delivery: `sendShopNotice` (recipient
     `special_orders.inquiry_notify`, the module mailbox, Reply-To the
     customer, a log line on each order either way, never throws),
     `notifyInvoicePaid` (a customer invoice's payment: balance = its lines
     less its payments, the orders it covers) and `qboInvoice` (realm + QBO id
     → our invoice), and `appLink` (the `APP_URL` button, or none).
   · QUOTE APPROVED (`approve-quote`): its own email with the signed PDF
     attached, the lines, who signed and when in the org's zone. The
     customer's confirmation NO LONGER Cc's the shop (`approval_cc`, the
     sending-mailbox fallback and `bareAddress` are gone; "Copy quote
     approvals to" left Settings; the key stays, unread).
   · PAID ONLINE: `square-pay` (order or invoice) and BOTH QuickBooks paths —
     `qbo-webhook` and `qbo-sync`'s `sync_qbo_payments` poll — send it only
     when their recording step answered `recorded`, which each of
     `record_pay_link_payment` / `record_qbo_invoice_payment` says exactly once
     per payment, so whichever path gets there first is the one that tells the
     shop. `square-pay`'s customer receipt no longer Cc's `email_cc`.
   · `_shared/email.ts` gained the one MIME case it lacked: HTML AND a PDF
     (mixed wrapping an alternative pair). Before, an attachment made the
     Gmail path send text only and drop the HTML silently. The three existing
     cases are unchanged.
   · STOP THE CC on staff-sent documents: `special_orders.email_cc` was
     removed from the live org's settings (it was specialorders@donutfriend.com);
     "Copy every customer message to" now rests at "nobody" and says why.
     `approval_cc` (also specialorders@) is left in the document, unread.
   · Settings: the recipient row is now "Tell us when a customer acts, at",
     covering all three.
   Fixtures for both new builders (the org-zone stamp: 22:41Z is 3:41 PM in
   Los Angeles; "no signed copy" said, not hidden; paid in full vs still
   owed; an invoice's orders). Both rendered and looked at in the pane.

   **Also 2026-09-24 — THE SHOP IS TOLD (migration 137 APPLIED by Mark —
   probed: `inquiry_notify` = specialorders@donutfriend.com; `submit-inquiry`
   REDEPLOYED as v13 the same day).** Mark: "create a
   nice html email that includes all the submitted info and send it to
   specialorders@donutfriend.com so we know". `_shared/inquiryNotice.ts`
   (pure, fixture-tested) builds it from the LEAD as the gate wrote it — the
   server's prices, the delivery estimate, no address on a pickup: a header
   with the number, name, occasion and when; an "Open inquiry" button
   (`APP_URL/special-orders/{id}`, omitted without the secret); who and when
   (mailto/tel links); the order with an estimated subtotal, unpriced extras
   "to be quoted" and a letter line's own `"H"` note hidden; details; and a
   plain-text part. Email-safe HTML (tables, inline styles). Sent by
   `notifyShop` for every created lead, phone-only included, AFTER the
   delivery estimate, from the module's mailbox with the CUSTOMER as
   Reply-To; logged on the order either way. The address is
   `special_orders.inquiry_notify` (design rule 2), seeded by 137 from the
   module's own `email_cc` (specialorders@) so no migration names a mailbox;
   Settings ▸ Messages ▸ "Tell us about new inquiries at"; several addresses
   → the first is To and the rest Cc (Resend reads `to` as ONE address);
   empty turns it off. Looked at rendered in the browser pane.

   **Also 2026-09-24 — A DELIVERY NEEDS AN ADDRESS (migration 136 APPLIED by
   Mark).** Mark: "yes, require the address for delivery". 136
   reproduces 135's gate with one check, `address_required` when the
   fulfillment is delivery and the address blank; the page marks Address
   (shown only for delivery) with the same `*` and says "Where are we
   delivering to?". A pickup still needs none. Harness: delivery with no or
   blank address refused, with one created, pickup created, honeypot
   `received`, rerun. Browser: an empty delivery Send marks the address and
   posts nothing.

   **Also 2026-09-24 — REQUIRED FIELDS, MARKED (migration 135 APPLIED by Mark
   — probed: a name-and-email-only call answers `phone_required`).** Mark: "I don't see any indications that any fields are
   required" — true: only the name and ONE of email/phone were, and nothing
   said so. Now "make both email and phone number required. Make Occasion
   required. make date and time required", each label marked "with a symbol
   or glyph": a red `*` after the label (screen readers hear "(required)"),
   and a "* Required" key under the intro. `INQUIRY_REQUIRED` in
   lib/inquiry.ts is the list; `validateInquiry` names each missing field on
   its own box (email and phone are two problems now, not one). 135 refuses
   the same set in the gate — `email_required`, `phone_required`,
   `phone_invalid` (under seven digits), `occasion_required`,
   `date_required`, `time_required` — with the honeypot still decided first.
   Delivery address, pickup shop, the order, details and allergies stay
   optional. **Going back to the v1 form now also means going back on 135**,
   since v1 did not ask for all of these. Harness: every refusal, a bot with
   everything blank still told `received`, a full submission created, 135
   rerun. Browser: an empty Send shows all six messages and posts nothing.

   **Also 2026-09-24 — EXTRAS, AND NO "INTERESTED IN" (migration 134 APPLIED by
   Mark; `submit-inquiry` REDEPLOYED the same day — probed: the live menu
   carries 2 extras, Catering Platter at $5.00 (Mark priced it) and Utensils
   (ea) unpriced).** Mark: "add
   a section at the end of the inquiry form for misc items like catering
   platters, utensils, etc" and "the 'what are you interested in?' field …
   seems unnecessary now".
   · A fifth category, `extra` = item TYPE `Misc`, and the type WINS over size —
     which fixes a latent fault: the two 3-gallon ice cream items are Misc but
     sized Regular, so switched on they would have been offered as DONUTS
     (proved in the harness: `inquiry_category('Other','Regular')` was
     'regular' before 134). `inquiry_category` takes the type as a third
     argument; the two-argument one is dropped after the menu and the gate
     (reproduced whole, `<<< 134`) stop calling it.
   · None of the Misc items has a price class/tier — staff price them by hand
     (since 2025: Catering Platter $5 on 64 of 74 lines; Utensils $0.25 to
     $28.95; Menu Card $0–$2.50). So an EXTRA may be offered UNPRICED: the page
     says "Priced in your quote", the summary "in your quote" plus "Plus the
     extras priced in your quote", the gate writes $0 with the note "Price to
     be quoted", and `{items}` in the confirmation email says "priced in your
     quote" rather than "$0.00". A donut is still never offered unpriced. Give
     an extra a price class and tier and it prices like anything else.
   · No minimum on an extra; it counts toward none. Catering Platter and
     Utensils (ea) are switched on by 134; Menu Card, the donut cakes and the
     ice cream stay off.
   · "What are you interested in?" is gone from the page; `interest` still
     travels as null, so the column and the v1 form are untouched.
   Harness (001–134 replayed): menu with an unpriced and a priced extra, an
   extras-only basket created, 12 donuts + an extra still refused, a hidden
   extra refused, an extra refused as a letter flavour, the v1 call, 134 rerun.
   Browser: the live menu with two extras appended in the pane only; submits
   intercepted.

   **Also 2026-09-24 — DESCRIPTIONS FROM SQUARE** (Mark: "pull the
   descriptions for the donuts … the same description is fine for the giant,
   mini, and letter version"). A one-off, local, service-role fill of
   `production_items.public_description`: Square's catalog read through
   `sync-square-sales`' read-only `get` mode on a minted owner session (signed
   out after). Matched BY NAME across every size, inactive items included; the
   in-store copy preferred over the "(D)" Delivery App copy; anything under 20
   characters skipped (the Delivery App's placeholders "Donut", "Ice Cream"); a
   filled description never overwritten. A short ALIAS list only where Square's
   text is TRUE of our donut: Yellowcarrot, Fritter Seems Forever → FSF - Apple,
   Dag Nutty → its three nuts, Jelly Sound → Raspberry only (it names the jam),
   Promise Ring → Glazed/Choc/Maple/Vanilla only (the glazes it lists), Old
   Fashioned → Chocolate/Maple/No Glaze/Vanilla, Rites of Sprinkles - Cake →
   Cake/Choc + Cake/Van, King Puff, Strawberrylab - Choc, Donut Letter → Donut
   Letters. Skipped on purpose: Small Brown Bites (Square says "bundle of 9",
   ours is x12). **201 items across 71 flavors written.** Square's text is
   copied verbatim, typos included ("tard lemon curd", "cinnamon role",
   "bizmark", "Strawberries glaze").
   **Then Mark's catalog export** (`…_catalog-2026-09-23-0018.xlsx`, header on
   ROW 2, text as inline strings): it holds items the API list no longer
   returns. 41 more — Cannoli Ghost, Limp Twist ×2, the eight Mochi (the
   generic "Mochi Donut"), raised Rites ×3 and the raised-dough mini/giant/
   letter Rites (by `item_type`), Pride ×3, Holiday Rites; and the specific
   Promise Ring (Plain/Chocolate/Maple) and Rites (Chocolate/Vanilla) texts
   REPLACED the generic ones written minutes earlier, guarded on the text
   still being that generic one. Skipped: the Valentine's items (different
   names; one is an HTML sales blurb). **Menu now: giants 39/39, minis 40/40,
   letters 40/50, regular 61/67.** Still blank on the menu: the nine Promise
   Ring flavours beyond the three glazes, Bar - Maple / Rocky Road, Bismark -
   No Glaze / Sugar, Glazed Donut, Motion City Sandwich, Small Brown Bites.
   **Then Mark: "fix those typos" and, on minis, giants and letters, replace
   any cake-donut wording** ("vanilla cake", "banana cake" …) with "raised
   mini donut" / "raised giant donut" / "raised letter donut" — those sizes
   are all raised dough whatever the flavour's regular is. One pattern
   covered all fifteen flavours' phrasings ("A [moist] <flavour> cake [and
   spice] donut" → "A raised <size> donut"; Lavender Arms' lowercase "a" became
   "A"); the four typos fixed on every size. 55 items, each write guarded on
   the text being unchanged since the dry run; afterwards no mini, giant or
   letter description mentions cake.

   **Also 2026-09-24, after Mark used it — EVERY LETTER GETS A FLAVOR, AND NO
   ADDRESS ON A PICKUP.** (1) "force the user to set the flavor for each
   letter, but in the stages you've set up already": the letters card is now
   1. message → 2. flavors → 3. a flavor for each letter. One flavor is every
   letter's; with two or more each row starts at "Choose a flavor" (outlined in
   the accent colour) and the basket will not send until all are set ("3 of 10
   still to choose"). "Set every letter to…" fills them all in one pick —
   a shortcut the customer chooses, never a default. The "make it work"
   option and its checkbox are gone from the PAGE; 133's gate still accepts an
   unassigned letter (an unlinked line), which is now unreachable from the
   form and was left rather than migrated for. (2) "hide the 'where are you'
   field if it's a pickup order": the Address field shows for delivery only,
   and `inquiryPayload` sends an address only for delivery (fixture-pinned).
   Web only — no migration, no function redeploy.

   **2026-09-24 — 4b, BUILD YOUR ORDER ON `/inquiry` (migrations 132 + 133
   APPLIED by Mark; `submit-inquiry` v11 and `inquiry-delivery-quote` v1
   DEPLOYED the same day — probed: the live menu returns 229 items (80 regular,
   48 mini, 45 giant, 56 letter), a bad basket is refused with nothing written,
   and the delivery function answers `not_configured` until the Google key and
   Settings are in). *Probe, don't read this line.*** Mark: customers should BUILD the order rather than only describe
   it — regular donuts, minis, giants and letters, with prices shown, and a
   fallback for anything else. Still a LEAD ("it's a lead, not an order").
   Decisions, all Mark's, 2026-09-24:
   · **Prices shown** ("99% of the time that's what we're asked for").
   · **Hide by exception**: every ACTIVE item is offered, not a ticked menu —
     132 flips `show_on_inquiry_form` to default TRUE and switches everything on
     except `Custom …` and `Misc`, once (a marker stops a re-run switching back
     on what somebody switched off). The menu also requires a PRICE, so an
     unpriced item is off the page until priced. Duplicate now WRITES the flag
     false, because an omitted column means ON since 132.
   · **Minimums, each category that is ordered meets its own**: 24 regulars;
     24 minis and 6 of each flavour; 10 letters; 1 giant.
     `special_orders.inquiry_minimums`, editable in Settings. 12 regulars + 1
     giant is refused.
   · **Letters: a message plus flavours, per-letter optional.** One flavour
     means every letter is it. Several and "you choose" means the lead gets an
     UNLINKED line per letter, priced at the flavours' average, noted with the
     customer's flavours — the app's existing "unlinked, can't schedule" flag is
     the prompt to assign. Per-letter choices link the line. Sequence kept; cut
     `Letter - "A"`, note `"A"`, qty = sets.
   · **Descriptions live on the production item** (`public_description`, not
     Square); the menu falls back to a same-named item's, so a flavour is
     written once across sizes.
   · **No Square mapping.** Minis, giants and letters are not in Square, and
     special-order prices come from the grid.
   · **Delivery estimate: base + per DRIVING mile from one shop, up to a max**
     (Google Routes API, `GOOGLE_MAPS_API_KEY`, see
     `docs/inquiry-delivery-setup.md`). This REVERSES the brief's kill-list
     line "distance stays hand-entered" for the estimate; the order's
     `delivery_charge` is still a field. `submit-inquiry` re-measures and writes
     `delivery_distance` + `delivery_charge` on the lead (only if empty) with a
     log entry. No estimate until Settings has an origin shop and a per-mile
     rate. Historic charges could not seed a rate: 268 delivery orders since
     2024 carry NO distance, and the charge does not follow DeliverLA's flat $18
     cost ($33–$211).
   **THE GATE RE-PRICES.** 132's `production_item_price` is `resolveItemPrice`
   in SQL — proved equal over all 312 live items × {org, DF01, DF02} (936
   prices) in the harness, and proved to FAIL (14 differences) with the item
   override step broken. `inquiry_price_location` makes the menu and the gate
   price at the same shop (pickup shop, else delivery origin, else first
   physical shop). 133 adds `p_items` LAST with a default, so a 14-argument v1
   call still resolves and writes 058's lead exactly — **git tag `inquiry-v1`
   is the v1 form, and going back is a code revert, not a migration.**
   Harness (all 133 migrations replayed): every refusal state, every minimum
   boundary (23/24, 19+5 vs 18+6, 9/10, sets counting), hidden/retired/
   unpriced/not-at-this-shop/wrong-category items, a client price of $0.01
   ignored for the server's $6.00 DTLA override, honeypot beating a bad basket,
   nothing written by any refusal, and the browser's REAL payload producing
   $186.80 in the gate against $186.80 on the page.
   **Browser, against a live-data menu served to the page** (132 not applied, so
   `inquiry_menu` was stubbed in the pane only; submits intercepted): the four
   cards, steppers (+6 regulars/minis, +1 giants), filters, the summary with tax
   at the pickup shop, delivery, a blocked submit naming the shortfall in red,
   375px with no overflow. **Two bugs found and fixed there:** every size's
   quantity box was labelled "How many Angry Samoa" (the size is in the label
   now), and ticking a FIRST letter flavour silently assigned it to every
   letter, so per-letter mode opened pre-filled after a second flavour was
   ticked (`alignAssign(…, fillSingle=false)` when storing; fixture-pinned).
   Without a menu (132 unapplied) the page is exactly the v1 form.
   **To finish:** add the Google key and fill Settings ▸ Delivery
   estimate; add `{items}` to the inquiry email template if wanted; consider
   switching off "Donut Letters" (a generic letter item the menu offers as a
   flavour).

   **Also 2026-09-23 — THE ORDER'S MENU AND SPACING.** (1) "disable 'Send to
   quickbooks...'" — `quickbooks={null}` on the order record, so the row is
   gone; `PushOrderToQuickBooks` is kept (orders are now invoiced and collected
   through Square, and a pay-link sale must not also be pushed to QBO as an
   invoice). (2) "We need a way to create an invoice from the special order
   detail page" — the documents group gains ONE row that changes: "Create
   Invoice…" (the same `CreateInvoiceDialog`, `thenSend={false}` — "Create
   $x", stops at the draft and opens it) or "Open Invoice 1001" when a live
   invoice bills the order; Send ▸ Invoice still creates-and-sends. (3) more
   room under the Order number | Sold as pair (`Row` takes a `className`;
   `sm:pb-4`, then `sm:pb-8` — "even more padding"), ending the top block
   before Event date | Event time. (4) A "Create invoice…" button LEFT of Take a
   payment on the Payments tab, orders only and only while no invoice bills the
   order (the same dialog, stopping at the draft); the candidate the dialog
   needs is built once on the page (`invoiceCandidate`) for both doors.

   **Also 2026-09-23 — "ORDERS", AND THE KIND FILTER BY SOLD AS.** Mark:
   rename the Kind filter's "Regular Orders" → "Special Orders", "Standing
   Orders" → "Wholesale Orders", "Regular Order Templates" → "Special Order
   Templates"; call the section, its first menu item and the list's title just
   "Orders"; put Invoices between Orders and Customers. Done, plus the tablet
   start tile ("View Orders") and every breadcrumb that said "Special Orders".
   The filter's split now reads each order's Sold as (129) rather than
   `standing_order_id` — otherwise "Wholesale Orders" would have hidden the
   one-off wholesale order the rename is about; the values (`order`,
   `standing_day`) are unchanged so saved views keep working. Route, slug and
   the word "special order" inside the record are unchanged.

   **Verified live 2026-09-23 — THE FIRST CUSTOMER INVOICE, SENT AND PAID.**
   Invoice 1001 (a new 1001 after the draft was deleted) for one-off wholesale
   order #10075 ($0.75 goods untaxed + $0.75 delivery): created from the order,
   sent to mark@ and specialorders@ (the Sent row carries both — so the
   redeployed function records recipients), paid with a Visa: one $1.50
   `Square Online` row tagged to the invoice with Square's id; invoice paid;
   #10075 Lead → Invoice at send, → Order + Print Order at payment; the token's
   per-line breakdown split $0.75 goods / $0.75 delivery — CONFIRMED in Square's
   Sales summary for DF02 DTLA (Mark's screenshot): Items $0.75, Service charges ▸
   Delivery $0.75, Taxes $0.00, Card $1.50, Square fees ($0.34), and the item
   categorized correctly (Mark). Two faults found,
   fixed next: (1) coming BACK to the invoice reopened the Send card — Next
   restores the page from its router cache with the original `?send=1` props,
   and a fresh mount re-ran the effect; `?send=<one-time code>` now, each code
   remembered in sessionStorage (`sendIntent`); (2) the sent PDF never reached
   the order's Documents tab — `send-special-order-email` now uploads a copy
   per order under `{org}/{order}/` and records an `invoice_document`
   attachment (deployed by Mark the same day). #10075's own copy was not backfilled.

   **Shipped 2026-09-23 — SEND ▸ INVOICE GOES THROUGH A CUSTOMER INVOICE, FOR
   EVERY ORDER.** Mark: "can we insert creating the invoice into the send
   invoice... workflow. i.e., the user chooses send invoice, the create invoice
   dialogue appears, the user sets it up to their liking, the invoice is
   created, and the user is then taken to the send invoice screen". Asked
   three things, he chose: EVERY order (not wholesale only — the "one
   workflow" step, knowingly: regular customers now get invoice numbers from
   1001, an order needs a linked customer, and once invoiced its money is taken
   on the invoice); the list's Create Invoice… ALSO goes straight to Send; an
   order already on a live invoice goes to THAT invoice's Send.
   `customerInvoices/CreateInvoiceDialog` is the one dialog for both doors
   (moved out of `SpecialOrderBatchActions`): refusals first, due date from
   terms, "Create and Send $x", then `/customer-invoices/[id]?send=1` with the
   door as the breadcrumb. The invoice page opens `SendCustomerInvoice`'s
   compose card on arrival when `send=1` and strips the param so a reload does
   not reopen it; cancelling leaves a draft. On the order, `SendDocument` takes
   `invoice: { liveInvoiceId, candidate, from }` and routes ONLY Send ▸ Invoice
   (Preview/Download ▸ Invoice still render the order's own paper; quote,
   receipt and kitchen order are untouched). The per-order invoice send path
   in `SendDocument` (its own pay token, `onCustomerInvoice`) is now
   unreachable from the menu and was left in place, not deleted.
   **A ONE-ORDER INVOICE'S PDF IS ITEMIZED**: under the order's row, each item
   (qty × name @ price), then its discount, delivery, rush and tax, then "Paid
   before this invoice" (a deposit) or "Order cancelled", then "This order" =
   the line — so a regular customer still sees what they bought. Multi-order
   invoices stay one row per order. The invoice read now carries each order's
   items. Checked by tsc/lint/fixtures only; the PDF was not rendered (no
   bundler here, and the pane cannot show PDFs).

   **Also 2026-09-23 — THE NEW-ORDER DIALOG AND THE INFO TAB'S TOP.** Mark:
   "when creating a new special order, remove the kitchen picklist and
   automatically set it to whatever the location is when the order is
   created" — both create doors (the dialog and the customer record's "New
   order for them") now pass the WORKING location as `kitchen_location_id`;
   the dialog's Kitchen field is gone and "Sold as" (129) takes its place
   beside Pickup shop ("add the ability to set if the order is a special order
   or wholesale order"), defaulting to Special Order and to Wholesale when Kind
   is set to Standing order; `createSpecialOrder` takes `squareItem`. The Info
   tab's Details now open with two pairs — Order name | Status, Order number |
   Sold as (the name no longer spans the row; a template, which has no Sold
   as, keeps an empty cell so the pairs below do not shift).

   **Shipped 2026-09-23, MIGRATION 130 APPLIED (Mark, same day) — AN ORDER'S
   LOG SAYS WHEN IT LEAVES AN INVOICE.** Mark deleted draft 1001; its orders'
   logs ended at "Added to invoice 1001". "yes, add the removed-from-invoice
   log." A BEFORE DELETE trigger on `customer_invoices` (the cascade reaches
   the lines after the number is gone) logs "Removed from invoice N (draft
   deleted)" on each order; an AFTER UPDATE OF voided_at logs "Invoice N
   voided" the first time it is set — voiding is the other way an order leaves
   an invoice, added unasked and said so. Also noted: numbering is max + 1, so
   deleting the only invoice lets 1001 be issued again — harmless, since only
   an unsent draft can be deleted. Verified on the throwaway Postgres: add,
   delete, re-add, void, re-void → four lines, the re-void silent.

   **Shipped 2026-09-23, MIGRATION 129 APPLIED (Mark, same day) — "SOLD AS"
   LIVES ON THE ORDER, SO A ONE-OFF CAN BE WHOLESALE.** Mark, having asked how
   the app tells regular from wholesale (answer: by ORIGIN — `kind = 'order'`
   with or without a `standing_order_id`): "I feel like we need to be able to
   create a one-off wholesale order. Like I want to do that now to test the
   invoicing." `special_orders.square_item` ('special_order' | 'wholesale',
   not null, default special_order), backfilled by 125's rule (standing orders
   and their days wholesale). A BEFORE INSERT trigger gives a materialized day
   its standing order's value, so 112's materializer is untouched; Duplicate
   copies it (114 copies every column). The invoice line now FOLLOWS the
   order's value through 128's sync while the invoice is unpaid and non-void,
   is filled from the order on insert (a caller's choice is ignored), and is
   no longer hand-editable; the order's own pay link sells as the order says
   (`pay_link_token_variation`). UI: a "Sold as" row on the Info tab (orders
   and standing orders — a standing order's value reaches days made AFTER the
   change, like every field they inherit); the invoice's Sold as column edits
   the ORDER. The Info tab's Made from comment had been split from its row by
   the Invoice row — put back. **Verified** on the throwaway Postgres (on top
   of 124–128, twice): backfill; a standing order's day takes wholesale, a hand
   order special; a new line takes the order's value over the caller's; flips
   both ways while unpaid, stays once paid; hand edit refused; the order link
   SPECIAL → WHOLE when flipped; bad value refused. tsc, lint, fixtures.
   The order screen selects `square_item`; pushed once 129 was applied.

   **Shipped 2026-09-23, MIGRATION 128 APPLIED (Mark, same day; the order-money parity check over 1,096 real orders — every 2026 order and every 12th older — found 0 mismatches once the script paged its lines past PostgREST's 1,000-row cap) — A CUSTOMER
   INVOICE FOLLOWS ITS ORDERS, AND IS RE-SENT WHEN THEY CHANGE.** Mark: "the
   case where an invoice is sent then the order is changed … needs to be
   handled because it happens all the time", then "automatic updates, manual
   re-send, build it now". It REPLACES 124's freeze (a changed order meant
   void and re-invoice, a new number each time).
   **The lines follow**: triggers on `special_order_items`, the money/status/
   title/date/number/customer columns of `special_orders`, and
   `special_order_payments` call `sync_customer_invoice_lines(order)`, which
   re-derives every NON-VOID invoice line of that order — amount = the order's
   total less payments NOT tagged with this invoice (a deposit), 0 when the
   order is cancelled; description = "Order #n · title-or-customer · date".
   Only the sync may write amount/description (`rf.invoice_line_sync`); a line
   insert is filled by the trigger whatever the caller passed; Sold as stays
   hand-editable until paid/void. The invoice's paid date is recomputed after
   every change (`refresh_customer_invoice_paid`), so growth after payment
   REOPENS it and a refund does too.
   **The total in SQL**: `special_order_money(order)` is `orderTotals` line for
   line IN JAVASCRIPT'S FLOATING POINT (`js_cents` = floor(x·100+0.5)/100 on
   double precision) and summed in the record's line order (sort, id) — found
   by generating orders through the real `orderTotals`: exact numeric
   disagreed on 15 of 300 (65.105 is 65.10499… in a double), float summed by id
   on 2 more (half-cent ties depend on addition order); with both, 0 of 2,000.
   `migration/check-order-money-parity.cjs` repeats the check over real
   orders once applied.
   **Changed since sent**: `customer_invoice_lines.sent_amount` (what went out)
   and `customer_invoices.last_sent_at`; `customer_invoice_sends` keeps every
   send (date, to, total, PDF path). A line moving from its sent amount makes
   the invoice "Changed since sent" (derived, `invoiceChanged`; it outranks
   paid — a shrink after payment is a credit to send — and loses only to void)
   and puts "Send Invoice" on that order's EMPTY to-do. **Re-send keeps the
   number**: `mark_customer_invoice_sent(p_invoice, p_document_path, p_sent_to)`
   (the old 2-arg overload dropped) stamps `last_sent_at`, catches `sent_amount`
   up, records the send, clears "Send Invoice" on its orders (117 only clears
   it on the first stamp) and logs "re-sent". `pay_token_state` answers
   SUPERSEDED for an invoice token whose total no longer equals the invoice,
   BEFORE the paid check.
   **The app**: status "Changed since sent" on the record, list, customer
   record and the order's Invoice row; a banner; "sent as $x" under a moved
   line's Balance; a Sent section listing every send with its PDF; "Send
   Again…" as before; Update Amounts REMOVED. `send-special-order-email`
   passes who it went to (NEEDS A REDEPLOY — without it the To column is blank).
   **Verified** on the throwaway Postgres (124–128 in order, 128 twice): create
   ignores passed amounts/wording (613.50 from 370 × 1.55 + 40); hand amount
   edit refused, Sold as allowed; send → sent amounts, 1 send, to-dos cleared;
   +12 donuts → 632.10, changed, empty to-do → Send Invoice, old link
   superseded; a typed to-do kept; retitle → wording follows; re-send → still
   1001, 2 sends, 0 changed lines, to-do cleared, "re-sent" ×3; pay in full → 3
   tagged rows, orders at Order; growth after payment → reopened, $20 due, the
   paid link superseded; cancel → line 0; a refund reopens; an untagged
   deposit shrinks its line; void → lines stop following; a sent invoice
   refuses added/removed lines; a draft deletes. Fixtures 2,029; tsc; lint;
   `deno check`.

   **Shipped 2026-09-23, MIGRATION 127 APPLIED (Mark, same day) — BOTH
   DOUBLE-PAY GAPS CLOSED** (Mark: "yes, close both gaps"). (1) The list's bulk
   **Record Payment…** skips orders a non-void customer invoice bills and says
   how many ("record those payments on the invoice"); the list page reads
   `customer_invoice_lines` → non-void invoice for its rows (`invoice_id` on
   `SpecialOrderRow`), which also lets **Create Invoice…** refuse an
   already-invoiced order before the database does (`createRefusals`,
   `on_invoice`). (2) The order's own **Send ▸ Invoice** carries NO pay link
   while a customer invoice bills it (`SendDocument.onCustomerInvoice`), and
   127's `pay_token_state` answers SUPERSEDED for an ORDER token whose order is
   on a non-void customer invoice — so a link emailed BEFORE the invoice
   existed stands down too, with "this invoice has been updated". Nothing is
   written to the token: voiding the invoice revives the order's own link; a
   settled order still reads "paid" first. **Verified** on the throwaway
   Postgres (applied twice): invoiced → superseded (and unclaimable), free →
   open, settled → paid, the invoice's own token open, void → open again; one
   overload, granted to nobody. Fixture for the new refusal (2,028); tsc, lint.

   **And (same day) — THE ORDER KNOWS ITS INVOICE.** Mark: "we need to put the
   invoice in the payments area of the payments tab … remove the take a
   payment button from special orders that are part of a customer invoice …
   try adding the invoice field on the orders info tab". The order record now
   reads `customer_invoice_lines` → `customer_invoices` (void ones too) in its
   first batch of queries. **Payments tab:** an Invoice column — shown only when
   some payment carries `customer_invoice_id` — linking "Invoice 1001"; and
   while a NON-VOID invoice bills the order, "Take a payment" is replaced by
   "Billed on Invoice 1001 — payments are recorded there", because a payment
   typed on the order is untagged and the invoice would go on asking for it.
   **Info tab:** an "Invoice" row after the Details (like Made from, present
   only when there is one): the link and its derived status. NOT yet: the
   list's bulk Record Payment still takes a payment on an invoiced order, and
   the per-order pay-link double-pay gap is still open — BOTH CLOSED next, below.

   **And (same day) — THE ORDERS TABLE IS A `DataTable`** (Mark: "the order
   table should be a datatable"): `customerInvoices/CustomerInvoiceLinesTable`,
   a client component fed plain rows by the server page — sortable, hideable
   and reorderable columns (`customer-invoice-lines.v1`), defaulting to the
   invoice's own line order, with `totals` summing the money under each column.

   **Then (same day) — THE ORDERS TABLE READS LIKE THE ORDER'S PAYMENTS
   SECTION:** Items · Discount · Delivery · Rush fee · Tax · Paid · Balance (Mark: "add the
   item total field … change amount to 'Balance'"). All six are the ORDER's
   figures today (`orderTotals`: subtotal, discount, delivery, tax, every
   payment, balance), so the row adds across (Rush fee added the same day) and the footer's
   Balance is what the orders still owe. The invoice's frozen line amount
   appears under Balance as "invoiced $x" only when it differs; the header's
   total and "due" are still the invoice's own.

   **Also 2026-09-23 — THE ORDERS TABLE SHOWS DISCOUNT, DELIVERY AND TAX** beside
   Amount and Paid (Mark: "can we also display the other payments fields"). They
   are each ORDER's figures today from `orderTotals`, summed in the footer; Amount
   stays the frozen line, so after an order changes those move and it does not.

   **Shipped 2026-09-23, MIGRATION 126 APPLIED, `square-pay` REDEPLOYED (Mark, same day) — EACH
   INVOICE LINE SAYS WHICH SQUARE ITEM IT IS SOLD AS.** Mark, once 125 was in:
   "since we can select the wholesale or special order item with a picklist
   now, why don't we allow the user to set/change it on the invoice. It could
   be a column in the orders section." `customer_invoice_lines.square_item`
   ('special_order' | 'wholesale', not null) — a KIND, not a Square id, so it
   means the same in sandbox and production and follows Settings; backfilled
   and written at creation by 125's rule (a standing-order day → wholesale), a
   caller's `square_item` in `p_lines` wins. **Editable through the freeze** on
   a sent invoice until it is paid or void — the one column the trigger lets
   through, because the category is not on the customer's paper. A "Sold as"
   picker column on the record's Orders table. At pay time `claim_pay_token`
   returns `items` (each line's variation via `pay_link_item_variation`,
   wholesale falling back to special when unset); the web snapshots each
   line's split in the token's `breakdown.lines`; `_shared/squareOrder`'s
   `buildSquareOrder` takes `groups`, merges same-item groups and cuts one
   order into lines PER ITEM (delivery summed into one service charge, the
   pennies on the biggest untaxed line). Taxed goods under two items collapse
   to the one-item order rather than predict Square's per-line tax rounding.
   An invoice token's single `variation_id` (the fallback) is wholesale only
   when every line is. **Verified:** 126 on the throwaway Postgres over a SENT
   pre-126 invoice (backfill by the rule; applied twice); a new invoice by rule
   with an override; on a sent invoice the item changes and an amount (alone or
   with it) is refused; a bad value refused; paid → refused; claim items
   WHOLE/SPECIAL/SPECIAL; wholesale-unset fallback; an order token keeps 125's
   rule with no items; one overload each, anon only on `claim_pay_token`. Six
   new squareOrder fixtures (2,027) — merged groups, two items to the cent, a
   part-paid scale, tax on one item, the collapse, and "one group is exactly
   the one-item order"; dropping the grouped rounding line turns the part-paid
   case red. tsc, lint, `deno check square-pay`. `square-pay` NEEDS A REDEPLOY.

   **Shipped 2026-09-23, MIGRATION 125 APPLIED, `square-catalog` DEPLOYED (Mark, same day) — THE INVOICE'S
   COMMANDS ARE ONE ACTIONS MENU; A WHOLESALE PAYMENT IS SOLD AS "WHOLESALE
   ORDER"; SQUARE ITEMS ARE PICKED, NOT PASTED.** Mark applied 124, redeployed
   the three functions and made invoice 1001 (three Knotted days, 3 × $613.50,
   due 10/1 — read back, 3 "Added to invoice 1001" log lines). Then three asks.
   (a) "move all the 'command' buttons into an actionmenu at the top of the
   invoice detail page like every other page" — `CustomerInvoiceCommandMenu`
   in the title row (`OrderCommandMenu`'s shape: `SendCustomerInvoice` hands
   its row up through a render prop and keeps its compose card); groups
   Preview · Download · Send… / Record Payment… / Update Amounts / Void… ·
   Delete…. Readers get Preview and Download.
   (b) "Don't we need to set a 'Wholesale Order' square token in settings the
   same way we did 'Special Order'?" — yes: 125's `pay_link_token_variation`
   sells a payment as `square_payments.wholesale_item_variation_id` (or the
   sandbox twin) when EVERY order it pays was made by a standing order — the
   app's existing definition of wholesale — and as Special Order otherwise; an
   empty wholesale field falls back, so nothing moved until it is set.
   `claim_pay_token` redefined in full to use it. The QBO side needs no code: a
   new Square category registers itself in `accounting_sales_mappings` and posts
   to Uncategorized Income, named, until mapped (Wholesale Income exists).
   (c) "is there a way to grab the item names and tokens from square and use a
   picklist in settings" — the new signed-in `square-catalog` function (owner/
   admin; the pay link's own token pair, so it lists that environment's
   catalog; `/v2/catalog/list` ITEM + CATEGORY, every page) feeds
   `settings/SquareItemSetting`, a picker of "Item — Variation" with the
   category as hint (`lib/squareCatalog.variationOptions`); the other
   environment's fields stay typed; a saved id Square no longer lists is kept
   under its raw id. One request per settings visit (module-level promise).
   **Also found reading back 1001: Settings says PRODUCTION**, not sandbox as I
   had told Mark — so a pay link sent now charges a real card.
   **Verified:** 125 on the throwaway Postgres (prelude + 124 + 125, applied
   twice): all-standing invoice → WHOLE, mixed → SPECIAL, a standing day's own
   link → WHOLE, a regular order → SPECIAL, empty wholesale → SPECIAL, sandbox →
   the sandbox ids; one overload, anon cannot call the helper. Fixtures 2,021
   (the keep-a-missing-id case broken to see it red); tsc, lint, `deno check
   square-catalog`. NOT verified: the menu or the pickers in the pane (PIN
   screen), a real catalog response.

   **Shipped 2026-09-23, MIGRATION 124 APPLIED, THREE FUNCTIONS REDEPLOYED (Mark, same day) — CUSTOMER
   INVOICES: ONE INVOICE, MANY ORDERS, ONE PAY LINK.** Mark: "what's the next
   step … to get closer to our customer invoices page?", then, answering the
   open questions: Knotted has a RESALE CERTIFICATE (no tax); **one line per
   special order**, worded like the pay page ("Order #n · title · event date"),
   delivery NOT its own line ("we don't do it that way with our regular special
   orders"); the order's own stage fields "go with your instinct"; and weekly
   billing is Knotted's arrangement, not a rule — "we should also be planning
   on integrating our customer_invoices with regular orders eventually so we
   have one workflow for everything".
   **Probed first (read-only):** Knotted's standing orders #9762/#9763 and
   every materialized day carry `tax_rate = 0`, so no tax whatever the lines'
   taxable flags — no data fix. `ignore_balance` is FALSE on all of them, and
   their days are already paid one row per order ("Square Invoice", by hand).
   The first real week to invoice is Oct 5–11 (10057, 10068, 10074 … at Send
   Invoice).
   **The shape (124):** `customer_invoices` (number per org from 1001, issued,
   due, notes, sent/paid/voided dates, `document_path`) + `customer_invoice_lines`
   (`special_order_id` on the LINE, restrict, no unique — 025's A/P shape, so a
   deposit invoice + balance invoice for one order is two invoices later).
   Status is DERIVED in `lib/customerInvoices` (draft · sent · overdue · paid ·
   void). A line's amount is the order's BALANCE at creation, snapshotted
   because `orderTotals` lives in TS; a trigger FREEZES the lines once the
   invoice is sent (void and invoice again). **The order keeps its stage fields
   and the invoice writes through them** — my call, because production
   (`pullReadiness` wants status `order`), the stage wash, the progress ladder
   and the to-do suggestions all read them: `mark_customer_invoice_sent` stamps
   each order's `invoice_sent_at` (lead/quote → invoice) and logs "Invoice 1001
   sent"; a payment that meets an order's share calls
   `settle_special_order_paid` — 121/122's rule lifted into ONE function that the
   per-order pay link now calls too. **A payment stays per order, tagged**:
   `special_order_payments.customer_invoice_id`; one Square payment becomes one
   row per order sharing its id, split oldest event first, any excess on the
   last line; 119's unique index widened to `(org_id, external_ref, order_id)`.
   **One invoice, one Square location** — the create function refuses orders
   whose `pay_link_square_location` differ (120's rule: money lands at the shop
   that makes it). Pay tokens point at an order OR an invoice
   (`num_nonnulls = 1`); `pay_token_state` / `pay_by_token` / `claim_pay_token`
   / `record_pay_link_payment` branch on it, the `ignore_balance` shortcut
   applying to ORDER tokens only. Signed-in RPCs: `create_customer_invoice`,
   `mark_customer_invoice_sent`, `record_customer_invoice_payment` (refuses
   more than is owed); everything else revoked from anon/authenticated.
   **The app:** Special Orders ▸ Actions ▸ **Create Invoice…** (refusals said in
   the dialog before the database says them; due date from
   `orgs.settings.customer_invoices.terms_days`, default 4 — Sunday → Thursday;
   `prefix` for the printed number) lands on **`/customer-invoices/[id]`**:
   details, lines with a "now $x" flag when an order changed since, payments,
   notes, and Preview · Download · Send… · Record Payment… · Update Amounts
   (draft) · Void… · Delete (unsent, unpaid). **`/customer-invoices`** is the
   list (menu: Special Orders ▸ Invoices; page access staff none, supervisor+
   write — the table read is membership-wide, the screen is not). The customer
   record gained an Invoices section. `CustomerInvoicePdf` is the statement's
   one-row-per-order layout. Two new templates on Settings → Messages:
   `customer_invoice` ({orders}, {due_on}, {pay_line}) and `invoice_payment`.
   `/pay` shows one row per order for an invoice token.
   **Edge functions (all three NEED A REDEPLOY once 124 is applied):**
   `send-special-order-email` takes `customer_invoice_id` (files the PDF under
   `{org}/customer-invoices/{id}/`, calls `mark_customer_invoice_sent`, retires
   older links) — and its order path now stamps the ORG's date, where
   `toISOString()` had stamped a send after 5pm Pacific as tomorrow;
   `square-pay` labels the Square order "Invoice #n — customer" and sends the
   `invoice_payment` confirmation; `square-refund` caps a refund at the row's
   own share (one Square payment now spans rows) and tags the refund row.
   **Verified:** 124 on a throwaway Postgres (condensed prelude of 119/120/123)
   — 7-order invoice 1001 at $760; each refusal by name (already invoiced, two
   customers, two shops, cancelled, staff, anon); sent → 7 orders stamped + 7
   log lines; frozen lines refuse an edit; anon reads/claims the link at the
   right location; paying $760 → 7 tagged rows, each order Order + Print Order
   (the delivery Schedule Delivery, a typed to-do kept), invoice paid, link
   reads paid; a retried record adds nothing; a $250 hand payment on 3×$100
   settles the two oldest and refuses $60 against $50 owed; void → link reads
   cancelled and the orders re-invoice; the ORDER token path unchanged and
   `ignore_balance` still reads paid; one overload each; staff read, cannot
   write; reruns clean. 17 new fixtures (2,019), three rules broken to see them
   go red. tsc, lint, and — a first — `deno check` on all three functions (via
   `npx deno`). `/pay/…` loads in the pane. NOT verified: any signed-in screen
   in the pane (it sits at the PIN screen), a real send, a real sandbox payment
   against an invoice — all need 124 applied and the redeploys.

   **Verified live 2026-09-22 — A PRODUCTION DELIVERY ORDER, PAID WITH APPLE
   PAY.** #10073 (delivery from DF02, $1.00 taxable item at 9.75%, $1.00
   delivery): breakdown taxable 1.00 / other 0 / delivery 1.00; Square charged
   $2.10 = the invoice, so the built order met the total-must-match check;
   Square's item report shows only the $1.00 Special Orders line — delivery is
   a SERVICE CHARGE and lives in the Sales summary, not the item report. Paid
   with Apple Pay in Safari once the domain verified (`web/public/.well-known/
   apple-developer-merchantid-domain-association`, with `/.well-known/` taken
   out of `proxy.ts`'s matcher — it had been redirecting Apple's verifier to
   /login). Landed at Order + Schedule Delivery, 122's rule in production.
   Still not exercised: an UNTAXED goods line / rush fee, a gift card, a
   decline, Google Pay.

   **Verified live 2026-09-22 — THE FIRST REFUND, AND WHAT IT DOES TO THE
   BOOKS.** Mark refunded #10072's $1.10 from the order: a −$1.10 `Square
   Refund` row carrying Square's refund id, `created_by` Mark, net paid 0,
   status/to-do untouched; Square showed "Pending refunds $1.10". BUT Square
   reports an API refund as REFUNDS BY AMOUNT, and `docs/square-setup.md`
   already measured that a refund by amount is a CUSTOM_AMOUNT return on
   UNCATEGORIZED, tax included — so the day's journal entry books Special
   Orders +1.00, tax +0.10, Uncategorized −1.10: balanced, but the sale and its
   reversal sit in different accounts and the tax is never reversed. Open: an
   itemized refund (returning the original order's lines) if Square's API
   allows it on an online payment, else teach the journal-entry builder to map
   a pay-link refund back by its refund id. **Checked the same day: Square's API
   CANNOT** — "the Refunds API doesn't support itemized refunds" (Refunds and
   Exchanges doc), dashboard/app only (Square staff, forums 2024-02, 2025-01).
   **Mark chose to LEAVE IT for now** — refunds are rare, the books are
   reclassified by hand — and pinned it in CLAUDE.md's open threads with the
   three ways out, including "maybe there's another payment solution".

   **Shipped 2026-09-22, `square-refund` DEPLOYED (Mark, same day) — REFUND A PAY-LINK
   PAYMENT FROM THE ORDER.** Mark, after the first real payment (#10072, $1.10
   = $1.00 Special Orders + $0.10 tax at DF02 — the Square report showed the
   line under Special Orders): "is refunding it from within restaurant friend a
   possibility?" … "build it — manager and up, leave status alone". A
   **Refund…** command on Payments rows that `isRefundablePayment` accepts
   (`Square Online` + a Square payment id + positive), shown to
   `canRefundPayments` (lib/roles, = `canManageMembers`, named separately). The
   new signed-in function reads the row through the CALLER's client (RLS),
   re-checks owner/admin, reads the payment back from Square and refuses more
   than `amount − refunded_money` (so a refund made in Square's dashboard
   counts), posts `/v2/refunds` with one idempotency key per dialog, and records
   a NEGATIVE `special_order_payments` row, `payment_type = 'Square Refund'`,
   `external_ref` = the refund id, through the caller's client. Status, to-do
   and dates are not touched. A refund Square accepted but we failed to record
   is logged on the order and returned as a warning. No migration. NOT
   verified against Square yet — needs the deploy and a real refund (#10072
   is the obvious one).

   **Shipped 2026-09-22, MIGRATION 123 APPLIED (Mark, same day) — THE PAYMENT
   SAYS WHAT IT WAS.** Mark asked how pay-link payments categorize in Square:
   a bare payment is a custom amount → UNCATEGORIZED → Uncategorized Income,
   tax and delivery folded in. "Let's do it the proper way." `square-pay` now
   creates a Square ORDER first and pays against it: goods as the existing
   "Special Order" item (variable price, Special Orders category — Mark), the
   tax as a real Square tax on the taxable line, delivery as an untaxed
   TOTAL_PHASE service charge, rush on the untaxed goods line, discounts netted
   (`invoiceSplit`, as the QBO push). Square takes a tax only as a PERCENTAGE
   and rounds half-to-even where `orderTotals` rounds half-up, so
   `_shared/squareOrder.ts` predicts Square's tax and puts the difference on
   the untaxed line; `square-pay` then refuses to charge unless Square's own
   `total_money` equals the balance. Part-paid invoices scale every part by
   balance ÷ total. 123 adds `special_order_pay_tokens.breakdown` (snapshotted
   at send by `payBreakdown`) and returns it, the title and the item variation
   (`square_payments.item_variation_id`, or `sandbox_item_variation_id` in
   sandbox) from `claim_pay_token`. A link sent before 123, or with no item
   configured, still pays: one line, or Uncategorized. The builder lives under
   `supabase/functions/_shared` and the FIXTURE SUITE NOW COMPILES IT — its
   tsconfig's rootDir moved to the repo, the run path to
   `.fixtures-build/web/scripts/fixtures/run.js`, and two data paths gained a
   `../`. 9 new cases (2,004 total); removing the rounding line turns the
   half-to-even case red. Verified on a throwaway Postgres with 119–123. The
   WEB half (writing `breakdown` at send) was held back until 123 is applied,
   because an insert naming a missing column would break sending invoices.

   **Verified live 2026-09-22 — THE FIRST PRODUCTION PAYMENT.** #10072,
   pickup at DF02, one $1.00 taxable item at 9.75%: charged $1.10, recorded
   as Square Online "visa ending 2998", moved to Order + Print Order. Square's
   item report shows "Order #10072 — production test order" in the SPECIAL
   ORDERS category at $1.00 (tax not per-item). Our half-up and Square's
   half-to-even agree on 9.75¢ → 10¢. Delivery/untaxed split not yet exercised
   in production.

   **Verified live 2026-09-22 — 121 AND 122 ON REAL SANDBOX PAYMENTS.** #10070
   (pickup, then re-invoiced): the pay link moved it invoice → order and set
   Print Order in one statement; re-sending the invoice superseded the older
   link. #10071 (delivery, no courier booked, fresh): paid online → "Status
   changed from invoice to order; To-do set to Schedule Delivery"; Mark then
   filled the delivery-scheduled date → "To-do cleared (was Schedule
   Delivery)", flag untouched, suggestion now Print Order. One test detour
   worth knowing: #10070's second payment left a LEFTOVER Print Order in place
   (the status had been moved back to invoice by hand, the to-do had not) —
   correct, since the pay link only replaces an empty or answered to-do.

   **Shipped 2026-09-22, MIGRATION 122 APPLIED (Mark, same day) — A DELIVERY
   PAID IN FULL BOOKS ITS COURIER FIRST.** Mark: "if the order is set for
   delivery, when it's paid in full, the to do should be set to 'schedule
   delivery'". One rule, `paidTodo` in `lib/specialOrders` — delivery with no
   `delivery_scheduled_at` → Schedule Delivery, else Print Order — read by the
   hand-recorded payment's offer (`DATE_IMPLIES.invoice_paid_at`), by
   `suggestedTodo` (paid invoice, and an unprinted Order: a delivery books its
   courier before printing; an order already printed is NOT sent back for its
   courier, so old printed deliveries don't change), and copied into SQL by 122
   for the pay link. 122 also adds `delivery_scheduled_at` to 117's trigger —
   the "one line to add if he wants it" — so booking the courier clears
   'Schedule Delivery' / 'Respond to Email/Call' and the suggestion moves on to
   Print Order. TO-DO ONLY: it does not clear a system flag, which 117 reserved
   for Mark's five named acts. Verified: fixtures (1,995; the two new ones go red
   when `paidTodo` is forced to Print Order), and 119–122 on a throwaway
   Postgres — delivery unbooked → Schedule Delivery, booked → Print Order,
   pickup → Print Order; booking clears it and leaves a system flag; a typed
   note survives; a corrected (second) stamp clears nothing; 117's printing
   still clears Print Order and the flag.

   **Shipped 2026-09-22 — THE PAY PAGE SHOWS ONE LINE, NOT THE ITEMS.** Mark:
   "we don't need individual line items. let's do one line item with the order
   number, name, and date." `/pay/{token}` now reads "Order #10070 · Birthday ·
   9/26/2026" against the invoice TOTAL, then Paid and Amount due; the
   subtotal/discount/tax/delivery/rush rows and the event block went with the
   items. "Name" read as the ORDER's title, falling back to the customer's name
   when there is none — say so if he meant the customer. The attached PDF and
   the snapshot are unchanged (the snapshot still carries the lines, so going
   back is a render change only).

   **Shipped 2026-09-22, MIGRATION 121 WRITTEN, NOT YET APPLIED — AN INVOICE
   PAID ONLINE MAKES THE ORDER AN ORDER.** Mark, seeing #10070 left at Invoice
   with its paid date stamped: "shouldn't the special order status be set to
   Order when it's paid?" Yes — `DATE_IMPLIES.invoice_paid_at` already says paid
   means Order + Print Order, and a hand-recorded payment OFFERS both. 119 had
   borrowed 052's "a person decides" line, which fits an approved quote (a
   judgement remains) and not a settled invoice (the ladder defines Order as
   paid), and a pay-link payment has nobody at the desk to accept an offer. 121
   redefines `record_pay_link_payment` in full: on the payment that clears the
   balance, `status` → order only from lead/quote/invoice and only on
   `kind = 'order'`; `todo` → Print Order only when empty or one the payment
   answers (Send Invoice, Invoice Overdue!, Respond to Email/Call) — a typed
   note stays, 117's rule. A deposit moves nothing. Verified on a throwaway
   Postgres with 119–121: deposit → unchanged; final payment → order + Print
   Order + stamped; a custom to-do kept while the status moves; an order
   already at Order untouched; a standing order untouched; Invoice Overdue! →
   Print Order; still service_role-only and one overload. #10070 not
   backfilled — its screen's catch-up offer proposes the move.

   **Verified 2026-09-22 — THE FIRST SANDBOX PAYMENT, END TO END.** 120
   applied, `square-pay` deployed (its first compile — no Deno here, and it
   compiled), sandbox settings filled. Mark sent himself test order #10070's
   invoice ($0.42, pickup DF01, no kitchen) and paid it with Square's test Visa.
   Read back: ONE pay token, bound, total 0.42, claim released; a
   `special_order_payments` row of 0.42, `Square Online`, note "Pay link · visa
   ending 1111", `external_ref` = the Square payment id, `created_by` null;
   `invoice_paid_at` stamped the same day; status left at `invoice` (by
   design); the 054 trigger's "Payment of $0.42 recorded · Square Online" in the
   log and NO "Paid online, but…" event, so recording and the confirmation send
   both succeeded; `pay_by_token` now answers `paid`. Two things found on the
   way: the settings cells can overwrite each other (each writes the WHOLE
   `orgs.settings` from its render-time snapshot — the first three Square
   fields vanished, re-entering one at a time with reloads kept them; spun off
   as its own task), and `{pay_line}` went into the saved invoice template while
   still in sandbox, harmless only because nobody else sends invoices yet.
   NOT yet exercised: a decline, a gift card, two tabs at once, a superseded
   link, Apple/Google Pay, production.

   **Shipped 2026-09-22, MIGRATION 120 APPLIED (Mark, same day) — THE PAYMENT
   LANDS AT THE SHOP THAT MAKES THE ORDER.** Mark, the same day, once 119 was
   applied: "I don't want to create an 'Orders' location. I think sales should
   stay with the location that makes the donuts." 120 redefines `pay_by_token`
   and `claim_pay_token` (in full, arguments unchanged, so 119's grants stand)
   to charge into `pay_link_square_location(order)`: the KITCHEN's
   `square_location_id`, then the pickup shop's, else `square: null` and no
   online payment. Measured over 2026's 386 orders: 380 name a kitchen, 4 of
   the rest a pickup shop, 2 neither. In SANDBOX every payment goes to
   `square_payments.sandbox_location_id` instead, since DF01's real id does not
   exist in Square's sandbox account. `square_payments.location_id` is no longer
   read and the settings field for it became "Sandbox location ID". Consequence,
   accepted: these payments are in the kitchen's Square sales, so the nightly
   journal entry posts them and a pay-link order must NOT be pushed to QBO as an
   invoice (CLAUDE.md, "What NOT to build"). Verified on a throwaway Postgres
   with 119 + 120: kitchen DF02 / pickup DF01 → DF02's id; a kitchen with no id
   → the pickup's; neither → `square: null` and a null claim location (which
   `square-pay` refuses); sandbox → the sandbox id for every order; the helper
   refused to anon; still exactly one `pay_by_token` and one `claim_pay_token`.
   The edge function is unchanged — it already charged `claim.location_id`.

   **Shipped 2026-09-22, MIGRATION 119 APPLIED (Mark, same day), `square-pay` NOT YET
   DEPLOYED, `send-special-order-email` NEEDS A REDEPLOY — THE PAY LINK: SQUARE
   COLLECTS, ON OUR OWN PAGE.** Setup is `docs/square-payments-setup.md`; nothing
   changes for a customer until both Square ids are on Settings → General AND
   the saved invoice template carries `{pay_line}` (the live one still says
   "You have been sent an online invoice from Square", and a saved template
   overrides the default that carries the link). The decision itself is in
   CLAUDE.md's customer-invoices thread. Verified: 119 on a throwaway Postgres
   (states, anon refusals, a second claim reads `busy`, a retried record is a
   no-op, a partial payment leaves `invoice_paid_at` alone and the final one
   stamps it); `/pay/…` loads SIGNED OUT in the pane (the proxy exemption) and
   reads "This link isn't valid" while 119 is unapplied; tsc, lint, 1,993
   fixtures. NOT verified: a real sandbox charge (needs 119, the deploy and the
   sandbox keys), Apple Pay (Safari + a verified domain), and `square-pay` has
   not been through `deno check` — there is no Deno on this Mac. Phase 1: the invoice email carries `{pay_line}` → `/pay/[token]`,
   a public page (the `/q` pattern: token table, anon definer RPCs, an edge
   function gated through the anon key before it touches service_role) that
   charges the BALANCE DUE — the customer cannot change the amount — with
   Square's Web Payments SDK (card, Apple Pay, Google Pay, Square gift card).
   Edge function `square-pay` computes the amount itself, claims the token for
   two minutes so two tabs cannot both charge, calls `POST /v2/payments` into
   the DEDICATED invoiced-sales Square location (`orgs.settings.square_payments`,
   no `locations` row, so the sales sync never reads it — WITHDRAWN by 120,
   above), and records a
   `special_order_payments` row (`Square Online`, `external_ref` = the Square
   payment id, unique) through a service_role-only function. Balance = the
   invoice total snapshotted at send − live Σ payments, so a payment recorded
   by hand afterwards shrinks what the link charges; re-sending the invoice
   supersedes the old link, as with quotes. Later phases, in order: ACH + a
   signed webhook, loyalty (needs a Square Order), a QBO Payment push against
   the pushed invoice, `customer_invoices`, wholesale autopay from a card or
   bank on file. This reverses brief decision 20's "NOT BUILT" and the brief's
   kill-list lines on the Square API and a payment page, both amended there.

   **Shipped 2026-09-22, MIGRATION 118 APPLIED (Mark, same day) — A RUSH ORDER
   ARRIVES CARRYING ITS RATE** (Mark: "if you notice the initiated date is less than two
   business days from the event date, automatically apply the rush fee", then,
   asked which of three shapes: "the user facing rush fee field should be a
   percentage, i.e. 35%, but when applied to the order it should be either the
   user facing percentage, or $25, whichever is greater").
   **THIS REVERSES DECISION 22, KNOWINGLY.** That decision was "suggest, never
   write", and the measurement behind it still stands: of 8,167 orders carrying
   both dates, **1,448 were initiated inside the two-business-day window and
   only 442 of those (31%) ever carried a rush fee** — 8% outside it. Mark was
   shown the 31% and asked for the write anyway, which is a policy change
   rather than a misreading: the old number measures what FileMaker made easy,
   not what anybody decided. The `→` suggestion stays for orders that have no
   rate.
   **THE RATE IS WRITTEN, NOT THE MONEY, and that is the whole design.** A new
   order has NO LINES, so 35% of its subtotal is nothing and the only figure
   writable at creation is the $25 floor — which would then sit there while
   somebody added $800 of donuts around it. So `special_orders.rush_rate`
   mirrors `discount_rate`, and the money is derived wherever money is derived.
   **THE ARITHMETIC IS NOT THE DISCOUNT PAIR'S, and the comment says so at both
   ends**: a discount's two fields ADD (82 real orders carry a rate and 8,145 an
   amount), where a rush rate RESOLVES — `max(subtotal × rate, minimum)`, and an
   amount beside it is not added. So while a rate is set the dollar box on the
   record is READ-ONLY and shows what the rate came to; leaving it editable
   would offer a box that accepts a number and ignores it. **Zero is a rate**
   and means no fee, never the floor — or saying "no rush fee on this one" would
   charge $25 for saying it.
   **THE WHOLESALE TRAP WAS THE REASON THIS IS NOT A TRIGGER.** `OrderTotals`
   has carried the warning since decision 22: an automatic fee "would charge a
   wholesale customer a rush fee every Friday, quietly". Cafe Knotted's days are
   real orders one or two days out. They are safe because the rule lives in
   `lib/createSpecialOrder` — the three doors a PERSON creates through — and
   099's `ensure_standing_orders_materialized` makes standing days in SQL and
   never calls it. A trigger on `special_orders` would have caught precisely the
   rows that must not be caught. `kind = 'order'` only, for the same reason and
   because neither a template nor a standing order has one event date.
   **THE WINDOW IS BUSINESS DAYS, which the weekend makes visible**: exercised
   through the shipped predicate, **Friday → Monday is 1 day and gets the rate;
   Friday → Tuesday is 2 and does not.** A past event never does.
   **EVERY READER OF THE MONEY HAD TO LEARN THE COLUMN.** `orderTotals` gained
   the terms (defaulted, and the default IS the org's 25 today, so nothing moved
   under anybody), and all six selects that read the money block now read
   `rush_rate` beside `rush_fee` — a select that missed it would have shown a
   different total from the one beside it, which is the drift this file keeps
   warning about.
   **THE SETTINGS FIELD IS A PERCENTAGE NOW** ("Rush fee rate (%)", typed and
   read as 30 and stored as .30 through `PERCENT_SCALE`), where it said "a
   fraction — .30 is 30%". All three terms were already editable; only the unit
   was wrong.
   **THE RATE STAYS 30, and the 35 in this module's record is an example rather
   than a number** (Mark, 2026-09-22: "30 was right. I was wrong earlier"). He
   said 35% twice while describing the SHAPE he wanted — a percentage floored at
   $25 — and nothing was ever changed on the strength of it, because the value
   is org settings and this was always his to type. Read the 35s above as the
   worked example they were. The fixtures deliberately keep 35% as their test
   rate: a test that used the live 30 could pass on a default it never set.
   **054's WATCH LIST LEARNED IT**, 055's function reproduced in full with one
   row added — without which a rate change would be the only money edit on the
   record writing no history. Verified in the harness: the column lands, a rate
   change logs "Rush fee (%) set to 0.35", and the whole file re-runs clean.
   **AND THEN THE FIRST REAL RUSH ORDER SHOWED TWO BLANK BOXES** (Mark, the
   same day: "I created a new special order for tomorrow, which should have
   triggered the auto rush fee, but it didn't. The fields are blank").
   **THE RATE HAD BEEN WRITTEN.** Order 10070, read straight from the table:
   `date_initiated 2026-09-22`, `event_date 2026-09-23`, **`rush_rate 0.3`**.
   The creation rule worked on its first real use; the DISPLAY was the bug, and
   looking at the row rather than the code is what said so in one step.
   **FIVE HAND-BUILT MONEY OBJECTS HAD NOT BEEN TAUGHT THE COLUMN.** Every
   SELECT was updated; what was not was the object literals the selects feed —
   `moneyInputs` on the record, the list's `money`, the document loader's, the
   list row type, the signed-quote reconstruction. So the record read a rate of
   `undefined`, `resolveRushFee` fell through to `rush_fee` (null), and both
   boxes went blank. **This is design rule 1's lesson in a second place**: the
   rule warns about a copied column LIST, and these are copied column list's
   younger sibling.
   **THE REAL FAULT WAS `rush_rate?:`.** It shipped OPTIONAL, reasoned as "so
   rows written before 118 mean what they meant" — and optional is exactly why
   `tsc` could not see five omissions. `null` already says "no rate", so the
   only thing optionality bought was silence. It is REQUIRED now, and the type
   was checked by deleting one of the five lines again and watching the compiler
   name both call sites.
   **PROBED LIVE AFTER APPLYING.** The app's own money select — all six columns
   plus `rush_rate` — answers, so no screen is reading a column that is not
   there; 0 orders carry a rate; and the 60-line logger reproduction, which was
   the risky part of the file, landed: setting a rate on a scratch TEMPLATE
   (numbered `ZZZ-118-PROBE` by hand, so the order-number sequence is untouched)
   logged **"Rush fee (%) set to 0.35"**. Deleted after, events 114,889 either
   side.
   **STILL TO DO, AND IT IS MARK'S**: the settings rate is 30, and he asked for
   35. The field is percent-facing now, so it is one number on the Messages
   tab's neighbour — but it is a policy figure, not a code one.

   **Shipped 2026-09-22, NEEDS A REDEPLOY — A QUOTE APPROVAL IS COPIED TO THE
   MAILBOX IT WAS SENT FROM** (Mark: "it should cc
   specialorders@donutfriend.com").
   **THE MECHANISM WAS ALREADY THERE AND THE CONFIGURATION WAS NOT.**
   `approve-quote` has always sent ONE message — the customer's confirmation
   with the shop on Cc — resolving that address
   `approval_cc ?? reply_to ?? billing.email`. Probed the live org before
   touching anything: **`approval_cc`, `reply_to` and `email_cc` are all
   unset**, `billing.email` is info@donutfriend.com, and the provider sends as
   `Donut Friend <specialorders@donutfriend.com>`. So every approval was copied
   to ACCOUNTS while the letter it answered had gone out from specialorders@.
   **THE FIX IS A FALLBACK, NOT AN ADDRESS.** The transport's own `from` now
   comes before the billing address, so the mailbox that wrote the letter sees
   the reply to it — and the address stays in settings where design rule 2
   wants it rather than being typed into an edge function. Nothing had to be
   configured for Donut Friend to get what Mark asked for.
   **THE DISPLAY NAME IS STRIPPED**, which is not tidiness: `_shared/email.ts`
   splits a Cc field on COMMAS for the Resend path (as of the same day's cc
   work), so a sender ever configured as `Donut Friend, Inc. <…>` would have
   arrived as two malformed addresses. A bare address cannot be torn in half.
   **AND IT IS EDITABLE NOW** — "Copy quote approvals to" sits beside "Copy
   every customer message to", because they are different messages: the first
   rides documents somebody here chose to send, this one rides a confirmation
   the approval page sends by itself with nobody standing over it. Empty means
   the sending mailbox, and the resting word says so.

   **Shipped 2026-09-22 — `{fulfillment_note}`, THE PARAGRAPH THAT REITERATES
   PICKUP OR DELIVERY** (Mark, with FileMaker's own two messages).
   **A FLAT TOKEN CANNOT BRANCH, and one receipt template has to say two
   different things.** The shortcut is a token whose wording lives in code —
   which would put a paragraph a customer reads beyond the reach of the screen
   built for editing paragraphs customers read, three days after Mark started
   writing his own. So the two notes are TEMPLATES like the six above, in
   `orgs.settings.special_orders.fulfillment_note`, defaulted to FileMaker's
   wording to the character and editable beside the messages.
   **TWO PASSES, AND THE ORDER IS THE POINT.** The note is itself a template,
   so it is filled from the ordinary variables FIRST and only then becomes one.
   That is also what makes recursion impossible: `{fulfillment_note}` is not in
   the map the note is filled from, so a note naming it resolves empty rather
   than eating itself — asserted.
   **A LINE WHOSE PLACEHOLDERS ARE ALL EMPTY IS DROPPED, and the measurement is
   why.** Of 157 deliveries since 2025, 156 carry a company, 155 a phone and
   both window ends, and **only 85 a tracking number** — so a fixed paragraph
   would tell 46% of customers they can quote tracking number "" when they
   call. That sentence is its own line and disappears. The rule is deliberately
   NOT in `fillTemplate`: a body losing a line because a figure came out blank
   is a surprise nobody asked for, and these two notes are short enough to read
   the rule off.
   **AND THE GAP AN EMPTY TOKEN LEAVES IS CLOSED**, which the fixtures caught
   rather than a person: "It will arrive {delivery_window} on {event_day}" has
   a space either side, so a delivery with no window read "It will arrive  on
   Saturday…". Runs of spaces collapse and a space before a full stop goes. The
   cost — a deliberate double space inside a note is normalised — is the right
   way round for an assembled sentence.
   `{delivery_window}` carries its own connecting words for the same reason
   (`between … and …`, `after …`, `by …`, or nothing), so the sentence reads in
   all four shapes.
   **`usLongDate` IS UTC ARITHMETIC**, `usWeekday`'s rule: a wall-clock date
   parsed in local time lands on the day before for everyone west of Greenwich,
   which here would tell a customer the wrong day for their order.
   **VERIFIED BY RENDERING, not only by unit test**: both of Mark's messages
   reproduced word for word through the shipped module (esbuild + Node), plus
   the no-tracking case ending cleanly on the sentence before.

   **Shipped 2026-09-22 — `{employee_name}`, THE FIRST NAME OF WHOEVER IS
   HANDLING THE ORDER** (Mark). The first name only, because a sign-off reads
   "— Traci" and not "— Traci Smith", and the roster leads with the NICKNAME
   where an employee has one, so somebody who goes by Bee is Bee here too.
   `firstNameOf` is now shared with the customer's greeting, so the two cannot
   reach different conclusions about what a first name is.
   **READING `taken_by` WOULD HAVE BEEN EMPTY ON EVERY ORDER THE APP MADE.**
   053 keeps two columns and both are right — 7,944 migrated orders carry only
   FileMaker's TEXT, and since 2026-09-21 an app-made order carries only the
   LINK, because `takenByFields` clears the text when it has one. Confirmed on
   the live data before writing it: all three linked orders have `taken_by`
   null. So `OrderDocData` gains `taken_by_name`, which is the linked
   employee's name where there is one and the text where there is not.
   **THE NAME COMES THROUGH THE DEFINER, NOT THE TABLE.** `employees` is
   owner/admin (020) and special orders are supervisor+, so the person sending
   the quote usually CANNOT read the table that knows the name —
   `special_order_takers` is 053's answer to exactly this and `TakenBy` already
   uses it. Asked for only when some order carries a link, and **not thrown on
   failure**, unlike every other fetch there: the rest is the document, this is
   one word in a greeting, and refusing to render a quote because a roster
   lookup failed is the wrong trade.
   **MEASURED, AND ONE CASE IS WORTH KNOWING: A WEBSITE INQUIRY HAS NO TAKER.**
   Of 384 orders initiated in 2026, 3 are linked, 376 carry text, and **5 have
   neither — among them the two live inquiries**, because nobody TOOK an order
   that arrived by itself. So a quote template signing off with
   `— {employee_name}` signs off with nothing on precisely the orders the form
   creates, until somebody sets Taken by. Left empty rather than papered over
   (the key says "or nothing"); the obvious fallback is the SENDER, who is a
   signed-in member with a display name and is usually the same person — but
   that is a different fact from the one Mark asked for, so it is his call.
   No employee on the roster was inactive, so the roster's active-only rule
   costs nothing today.
   **NOT SEEN END TO END** — the pane idle-locked before the compose card could
   be opened on a linked order. Types, lint and 1,971 fixtures pass, the five
   token cases included, and the RPC is the same call `TakenBy` already makes
   on that screen for that role.

   **Shipped 2026-09-22 — THE MESSAGE FIELDS HOLD THE DEFAULTS, AND NOTHING
   JUMPS WHEN YOU CLICK INTO ONE.** Two reports, one screen, and they turned
   out to be two separate bugs.
   **(a) THE PLACEHOLDER WAS INDISTINGUISHABLE FROM THE MESSAGE** (Mark: "the
   impulse is to be able to click into the field and edit it, but when we do
   the text disappears since it's just placeholder"). A grey nine-line
   paragraph that reads like the message IS the message as far as anyone can
   tell. The fields now HOLD the default — `text(configured) ?? fallback` — and
   that is the placeholder convention applying rather than bending: a default
   that will really be sent is a LIVE value, like the payment box resting at
   the outstanding balance, not example text.
   **NOTHING IS WRITTEN BY LOOKING**, which is what makes it safe:
   `InlineValue.write` returns early when the draft matches the value it was
   given, so clicking in and out of an untouched default saves nothing and the
   org stays ON the default, later improvements included. Only typing pins the
   wording. **CLEARING IS THE WAY BACK** — an emptied cell writes null and the
   fallback resolves again.
   **WHICH MADE AN OLD MISMATCH LOAD-BEARING.** The settings screen has always
   rendered `configured || fallback`; `buildDocumentEmail` read
   `configured ?? fallback`. A stored empty string therefore showed the default
   on screen and would have sent a mail with NO SUBJECT. Nothing writes one
   today (an emptied cell becomes null), which is why it never happened — but
   once clearing is the documented way back to a default, the two reads have to
   agree. They do now.
   **(b) THE FIELD COLLAPSED ON CLICK, AND IT WAS NOT THIS SCREEN'S FAULT**
   (Mark: "It's annoying when things jump around"). Measured before touching
   anything: the quote body at 410px wide was **546px at rest and 321px
   editing**. `InlineValue`'s `Sizer` exists precisely to stop this and carries
   a comment saying so — but it was `whitespace-pre` while the resting button
   is `whitespace-pre-wrap`, so it laid each paragraph out as ONE UNWRAPPED
   LINE and counted the newlines and none of the wrapping. **Every long note in
   the app had it**; a short one has no wrapping to lose, which is why it sat
   there unnoticed. One word fixed it, and the width fallback the editing
   branch depends on is unharmed — a max-content measurement does not wrap, so
   `pre-wrap` is `pre` exactly where that matters.
   **Verified by measuring both states**: all eight message fields and the
   order record's five notes, 0px on both axes. It is now a convention, because
   it has been broken once per axis: whatever the resting button wears, the
   Sizer wears.

   **Shipped 2026-09-22 — `{cutoff_clause}`, AND THE TEMPLATE TOKENS GET A KEY**
   (Mark, writing the default customer emails, first asking "what is the
   {event_time_clause} token?" and then "a key next to the messages fields would
   be useful").
   **THE QUESTION WAS THE BUG REPORT.** `/settings` listed the tokens as bare
   names — `{number} · {title} · {first_name} · …` — and said nothing about any
   of them, so the one fact a name cannot carry (what it PUTS ON THE PAGE) was
   the one thing missing. Now each template's list is a two-track `dl` giving
   **an example, not a description**: `{event_time_clause}` reads
   ` at 10:00 AM, or nothing`, which is shorter than the sentence explaining it
   and answers faster. That is the no-hints rule being satisfied rather than
   bent — "ship a line ONLY if it states a fact the reader cannot see".
   **THE TOKEN IS THE DARKER OF THE TWO GREYS** (`muted` 600 for the name,
   `subtle` 500 for the example). It shipped the other way round for one commit,
   which made the column you scan the faintest text in the block.
   **AND THE KEY SITS BESIDE THE FIELDS, NOT UNDER THEM, UNDER ITS OWN
   HEADING** (Mark, same day; "Field Token Keys"). The heading wears the
   SUBJECT/BODY dress — 11px, uppercase, `subtle` — so the two columns start on
   one line (measured: both tops at 445) and read as peers rather than as a
   field with an afterthought beside it.
   Under them it was below the fold of the box you were typing in, which is the
   one place it cannot help. The template block is therefore the only one on the
   page WIDER than `max-w-2xl` — `max-w-5xl`, which is exactly what the pair
   needs: 672 of field, 40 of gap, 288 of key. **Its hairline rule widens with
   it**, because a rule that stops short of its own content reads as a mistake,
   and the prose above keeps the 2xl reading width regardless.
   **SIDE BY SIDE ONLY AT `xl`, where both fit at FULL SIZE** — 1000 needed
   against 1184 available with the page's own gutters, so nothing is squeezed to
   achieve it. Below that it stacks back to exactly what it was. Measured both:
   at 1440 the field ends at 912 and the key runs 952–1240 with no page
   overflow; at 1100 the key sits 8px under the field, the old spacing to the
   pixel.
   **`{cutoff_clause}` IS FOR "paid in full by {cutoff_clause} for it to be
   placed into our production queue!"** — 5pm two days before the event. Mark
   named two cases; TWO MORE fall out of the same rule and would read as a bug
   without it, so the implementation is one line — **the cutoff is never in the
   past**:
   event in 5 days → "5pm on 9/25/2026" · event TOMORROW → the cutoff was
   yesterday, so "5pm TODAY" · **event in 2 days → the cutoff IS today, so "5pm
   TODAY"**, because printing today's own date there is true and reads as a
   machine talking · event today or past → "5pm TODAY" likewise.
   **NO EVENT DATE GIVES "5pm two days before your event", which is not a
   fallback so much as the same sentence with the specifics left out.**
   `{event_time_clause}` may expand to nothing because it sits at the END of a
   line; this one sits in the MIDDLE of Mark's, and an empty expansion leaves
   "paid in full by  for it to be placed". An order with no event date is a real
   state — every template and standing order, and any lead from before the date
   was made compulsory.
   **`today` IS PASSED IN, never read from the clock** (`lib/today`'s rule, and
   the one token that needs it): a browser's idea of today is the browser's
   timezone, and this decides whether a customer is told TODAY. `SendDocument`
   already held it. Absent, the token says the sentence without the date rather
   than guessing.
   Fixtures cover both of Mark's cases, both of the derived ones, the month,
   leap-year and year boundaries (the arithmetic is `addDays`, string-based
   UTC), and the whole sentence rendered three ways; checked by removing the
   never-in-the-past clause and watching two go red.
   **NOT SEEN RENDERED** — the browser pane was PIN-locked at the time, so the
   key is verified by types, lint and reading, not by eye.

   **Shipped 2026-09-21, MIGRATION 117 APPLIED (Mark, 2026-09-22) — A FINISHED
   STAGE CLEARS THE NOTE IT WAS ABOUT** (Mark, answering the question 116 left open:
   "'Respond to Email/Call' should be cleared (along with any flag) if we send
   a quote, invoice, receipt, print or schedule the order").
   **BOTH PROBED LIVE, 2026-09-22.** 116 has a surface to read: both flagged
   orders backfilled to 'system' and no row breaks the pairing. **117 HAS NONE**
   — no column, no callable function, so the only honest test is a write. Done
   on a scratch record built to leave nothing behind: a TEMPLATE (invisible to
   the attention queue) numbered `ZZZ-117-PROBE` BY HAND, so
   `special_order_number_seq` is untouched and no gap appears in the real
   numbering. Stamping `quote_sent_at` cleared the to-do and the flag; the row
   was deleted and its events cascaded. Counts either side: **8,362 orders and
   114,876 events, unchanged.** That insert also re-proved 116's derivation
   live — written with no session, it came out 'system'.
   116 deliberately left `todo` alone because an edit is not proof a customer
   was answered. The five acts named here are not edits: each is a RUNG
   COMPLETING, and each is the answer to the note — you cannot send a quote
   without having dealt with the enquiry that asked for one. So 116's rule is
   "somebody is here" and 117's is "the thing the note asked for is DONE".
   **THE FIRST DRAFT CLEARED THE TO-DO WHATEVER IT SAID, AND THE REPO ALREADY
   SAID WHY THAT IS WRONG.** `lib/orderWorkflow` had the sentence, about this
   exact act: "CLEARED ONLY IF IT IS STILL THE PRINT TO-DO. Somebody who has
   typed 'call about the balloons' in there is not asking for it to be thrown
   away because a sheet came off the printer." And the column really holds such
   sentences — `TODO_OPTIONS` is `allowNew` BECAUSE the measured export carries
   "ON HOLD", "HOLIDAY", "*" and "Adjust time to 9am or later", so a trigger
   that blanked the field would have deleted a quarter of the real values. The
   argument for the broad version (decision 4 lets a stale to-do override the
   right suggestion) was real and still lost.
   **SO EACH STAGE CLEARS THE TO-DO IT ANSWERS AND NOTHING ELSE**:
   'Respond to Email/Call' on all five — Mark's sentence exactly — plus the one
   that names the very thing that just happened ('Send Quote', 'Send Invoice',
   'Send Receipt', 'Print Order', 'Schedule Production'). **'Post Event
   Followup' is deliberately absent**: it is an instruction for AFTER the
   receipt, so a receipt going out is not an answer to it.
   **THE FLAG CLEARS ON ANY OF THE FIVE, AND ONLY IF THE APP RAISED IT.** Asked
   again, because "any flag" could have meant either and one reading destroys
   something; Mark chose SYSTEM ONLY, consistent with 116. Printing an order
   does not resolve "customer disputes the flavour".
   **`delivery_scheduled_at` IS NOT ONE OF THE FIVE.** "Schedule the order" is
   `order_scheduled_at`, the production schedule; booking a courier is a
   different act nobody named, and it is one line to add.
   **ONLY THE FIRST STAMP FIRES IT** (`old is null and new is not null`), so
   correcting the date a quote went out never clears a note written since —
   verified, along with the balloons case and the Post Event Followup case.
   **THE TRIGGER ORDER IS LOAD-BEARING AND WAS ASSERTED.** Postgres fires BEFORE
   triggers in NAME order, so `…_flag_source` runs before `…_stage_clears`; had
   this one nulled `flag_reason` alone, 116's derivation would already have run
   and `flag_source` would survive — tripping the paired CHECK on a statement
   that looks nothing to do with flags. It nulls both.
   **AND `orderWorkflow` LOST TWO OFFERS.** `order_printed_at` and
   `receipt_sent_at` each offered to clear their own to-do; the trigger does it
   unasked, and an offer to do what the database has already done is a dialog
   that changes nothing — worse on a client still holding the pre-refresh copy,
   where it offers it about a value that is gone. The reasoning did not go away,
   it moved into 117. `clearTodo` had no other caller and went with them. **The
   fixtures caught this rather than a person**: two went red the moment the
   consequences were removed.

   **Shipped 2026-09-21, MIGRATION 116 APPLIED (Mark, 2026-09-22) — THE FLAG
   SAYS WHO RAISED IT, CLEARS ITSELF WHEN THE TEAM ARRIVES, AND COMES BACK WHEN
   THE CUSTOMER ACTS** (Mark: a website order "needs to be cleared by hand, which
   isn't intuitive. Any activity on the record… should really clear the flag
   automatically… when a customer approves a quote, it would be nice if it were
   flagged again… Anything that happens to a record that isn't done by a member
   of the team should be highlighted").
   *Probe, don't read that line.* **The app breaks against a database without
   116** — four screens now select `flag_source` and PostgREST answers
   `42703 column special_orders.flag_source does not exist`, which was measured
   against the hosted DB rather than assumed.
   **THE COLUMN WAS ALWAYS DOING TWO JOBS.** A flag somebody TYPES is a
   problem: "Resolve Issue" is its to-do and clearing it is a decision. A flag
   the APP raises is a notice: something reached the order from outside and
   nobody here has seen it. Opposite lifecycles — a notice should die when a
   human engages, a problem should outlive an unrelated edit — which is why one
   auto-clear rule for both would have been wrong. Asked; Mark chose SYSTEM
   FLAGS ONLY.
   **`flag_source` IS DERIVED FROM `auth.uid()`, SO NO WRITER HAS TO REMEMBER.**
   A flag written with nobody signed in came from outside (the inquiry form and
   the approval page both reach the table through a definer as `anon`); one
   written while signed in was typed. A BEFORE trigger decides, which is design
   rule 1's lesson turned into a mechanism — `NewPayPeriod` shipped without
   `org_id` because every insert had to remember. The payoff is concrete:
   `OrderActions.flag` was not touched and still gets 'person', and
   `create_inquiry` — 200 lines that 058's own rule would have made us
   reproduce in full to add one literal — was not touched at all and still gets
   'system'.
   **"ANY ACTIVITY" IS A ROW THAT ALREADY EXISTED.** 054 logs every watched
   field, every line, every payment, and 115's logger stamps `auth.uid()` on
   each. So the rule lives on `special_order_events`: an entry with an author
   clears a system flag, an entry with `source = 'customer'` raises one carrying
   its own sentence. The three things Mark named are all covered without naming
   any of them — responding writes a note, adding items fires the items trigger,
   sending a quote logs from the edge function.
   **THE LOOP QUESTION, ANSWERED IN THE HARNESS RATHER THAN IN PROSE.** Both
   branches update `flag_reason`, which 054 watches, so each writes another
   event and re-enters the trigger. Clearing is `where flag_source = 'system'`,
   so the second pass matches nothing; setting logs through the stamped logger
   with `auth.uid()` null on both anon paths, so the second pass is neither
   'customer' nor authored. Measured: **7 events on the order that went through
   the whole cycle, 4 on the other** — bounded, and the working-the-lead case
   wrote exactly three.
   **PROVED BOTH WAYS ON A THROWAWAY PG15** (the condensed-prelude method:
   ~170 lines naming only what 116 names, copied from 051/052/054/055/115).
   Before 116: working the lead left "New Inquiry" standing and the approval
   changed no flag — Mark's two complaints, reproduced. After: backfill →
   'system'; a hand-raised flag → 'person' and survives a team edit; a system
   flag clears on one; the approval re-raises it as "Quote approved online by
   Jane Doe"; the next team touch clears that too; a customer event does NOT
   overwrite a person's flag; the paired invariant holds; and the whole file
   re-runs clean (exit 0) for the paste-it-twice case.
   **THE CONSTRAINT IS DROPPED BY WHAT IT SAYS, NOT BY WHAT IT IS PROBABLY
   CALLED**, and this is the trap worth remembering. 051 wrote the `source`
   check INLINE, so its name is Postgres's invention. A `drop … if exists` on a
   guessed name that does not match drops NOTHING, the new constraint is added
   beside the old one, and the old one still refuses 'customer' — the first
   symptom being a customer unable to approve a quote. So a `do` block drops
   every check on that table mentioning `source`, and a second one RAISES if any
   survivor still lacks 'customer'. Verified by planting a constraint called
   `some_other_name` and watching the loop take it.
   **THREE CONSUMERS HAD TO LEARN THE DIFFERENCE, and only three.**
   `suggestedTodo` stops answering "Resolve Issue" to good news and lets the
   ladder speak (an approved quote suggests Send Invoice). `pullReadiness`
   stops HOLDING a production schedule for a system flag — an approval is the
   opposite of a reason to keep an order off the day. `OrderActions` words its
   command for what it is: "Mark as seen" over "Quote approved online by Jane
   Doe", where "Resolve the issue" called good news a problem on the most
   prominent control the record has. Everything that only asks "does this want a
   human" — `needsAttention`, the red row, the progress tone, `/start`'s
   ordering — still reads `flag_reason` and is right to.
   **`isPersonFlag` TREATS AN ABSENT COLUMN AS A PERSON'S FLAG**, so a query
   that has not been taught to select it keeps pre-116 behaviour — the half that
   hides nothing.
   **AND RESOLVING NO LONGER ALWAYS CLEARS THE TO-DO.** Decision 4 pairs
   "Resolve Issue" with a hand-raised flag, so clearing one clears the other;
   but a new inquiry's companion to-do is "Respond to Email/Call" (058), which
   is a real instruction about a customer rather than bookkeeping about a flag.
   `resolve` now clears the to-do only when it IS `FLAG_TODO`.
   **KNOWN AND LEFT: the auto-clear does not touch `todo` either**, so a lead
   worked on loses its red row and keeps "Respond to Email/Call" until somebody
   changes it. That is the honest reading — an edit is not proof the customer
   was answered — but it is a judgement Mark has not been asked about.

   **Shipped 2026-09-21 — ON THE NOTES TAB ONLY THE HISTORY SCROLLS** (Mark,
   the same afternoon: "the history area needs to be in a scroll view but the
   rest of the tab does not"). Both sides were `GrowingPane`s, and the two are
   not the same kind of thing at all. The log is a LIST whose length is a fact
   about the order's age — nobody reads to the bottom of it, and letting it
   size the page would bury everything under two hundred entries, which is the
   arrangement this layout exists to replace. The notes are FIVE FIELDS YOU
   TYPE IN, and a box that scrolls them hides one of five things you came here
   to edit, behind a scrollbar INSIDE a page that scrolls too. Measured at
   1400×620 before the change: the five fields are 615px, the frame was 420px,
   so 195px of them sat behind that inner scrollbar.
   **THE FLOOR ALREADY KNEW HOW TO DO THIS**, once it stopped assuming. It now
   asks the DOM which of a column's children scroll (`overflow-y`) instead of
   taking the last one: a scrolling child counts for `min(scrollHeight, 160)`,
   anything else counts IN FULL. So the notes column reports its real 615px and
   the frame grows to it, the log column reports 160 and never stretches the
   page — one rule, both tabs, and neither layout describes its shape twice.
   After: frame 615px, every field on the page, 615px of scroll view beside
   them. **Proved the log still can't push the page around** by injecting 200
   entries into the pane: content 4,799px, box 615px, frame and document
   unchanged.
   The notes column is `shrink-0`, like the quadrants' heads — which is exactly
   what makes it a column rather than a pane: it reports its real height to the
   floor and never gives way to the frame.

   **Shipped 2026-09-21 — THE INFO TAB'S FRAME STOPS PROMISING A HEIGHT IT
   HASN'T GOT** (Mark: on a small screen "the completion dates are truncated
   but scrollable, but the 'also that day' section is below the bottom of the
   screen and unreachable. I think it's the scroll view's fault"). He was
   right, and the measurement is worth keeping because a flat 420px floor looks
   like it already covers a short window.
   **REPRODUCED AT 1400×620 on order #9885 before touching anything.** The
   frame took its 420px floor; the LEFT column's head — Details, a `shrink-0`
   grid of sixteen fields — measured **528px on its own**. `flex-1 min-h-0`
   then resolves the pane under it to **ZERO**, and a zero-height
   `overflow-y-auto` box does not spill, it CLIPS: "Also that day" was laid out
   at y=860 in a document 796px tall, so scrolling to the very bottom of the
   page still could not reach it. The right column's head is 228px, so
   Completion dates got 128px of its 367px — the truncated-but-scrollable half
   of the same fault. Two symptoms, one cause, and the page had no extra height
   to scroll BECAUSE the content was clipped inside the pane rather than
   overflowing it.
   **THE FLOOR IS NOW MEASURED FROM THE COLUMNS** (`useColumnFloor`): each
   column's non-growing children, their gaps, and a pane worth reading. The
   frame then overflows the window and the PAGE scrolls — which is what this
   layout already does below `xl`, and is the same promise it makes there:
   nothing hidden, no pane too short to read. Same case after the fix: frame
   677.5px, both panes unclipped, "Also that day" fully on screen at the bottom
   of a 358px scroll.
   **IT ASKS FOR CONTENT, NOT FOR A CONSTANT, which is what keeps it from
   putting a scrollbar on screens that never needed one.** A pane's demand is
   `min(scrollHeight, 160)`, and `scrollHeight` reads the CONTENT while the box
   is smaller and the BOX once the box is bigger — so the empty "Nothing else
   is booked" pane asks for its 86px rather than 160, and a pane that already
   has room asks for exactly what it has. That second half is also why the
   recurrence settles instead of oscillating: asking for the box you already
   hold changes nothing. Verified at 1400×620, 1400×420 (the extreme: frame
   751.5px, the left pane held at the 160 floor, nothing clipped), 1600×1100
   (frame 799.5px — the available height, NOT the floor, so a tall window is
   untouched) and 900×620 (stacked, no inline height, panes at their natural
   size).
   **THE OBSERVERS WATCH THE CHILDREN, NOT THE COLUMNS.** A column's own height
   is pinned by the frame, so it does not change when Details grows a line —
   which is precisely when the floor has to be recomputed, and an inline edit
   does it.
   **AND `useExactViewportHeight` NOW MEASURES FROM A DOCUMENT COORDINATE**
   (`rect.top + scrollY`). `rect.top` falls as you scroll, so a resize fired
   halfway down a scrolled page returned a frame taller than the window by
   however far you had scrolled — and on iOS the URL bar collapsing IS a
   resize. Harmless while every caller fitted the window and the page never
   scrolled; this change makes page-scrolling a normal state at `xl`, so it had
   to go. Identical arithmetic at the top of the page. Proved by firing a
   `resize` at scrollY 358 and watching the height not move.
   **CHECKED AND NOT CHANGED:** the Notes tab (`OrderSplitLayout`) has no fixed
   head, so its panes cannot be squeezed to nothing — at 1400×620 they are a
   real 420px with their own scrollbars, which is the design working. The
   recipe record, whose two-column frame is this one's ancestor, clips nothing
   at the same size.

   **Shipped 2026-09-21 — A DOCUMENT EMAIL GOES TO THE CUSTOMER, NOT TO THE
   DAY-OF CONTACT** (Mark: "the app is using the day of contact name and info
   rather than the customer name and info. I think the email should go to the
   customer"). `documentRecipient` had preferred `contact_email` since the
   compose card was built, on the reasoning written into its own header — the
   contact is filled on 7,735 of the 8,330 migrated orders, and on a corporate
   order it is the person who actually placed it. That reasoning collapsed the
   distinction (n) drew on purpose: **`customers` is who the order BELONGS TO
   and who is billed; `contact_*` is who to ring ON THE DAY**, which on a
   wedding is the planner and on a corporate order is whoever is running the
   party. A quote, an invoice and a receipt are the customer's papers.
   **THE GREETING MOVED WITH THE ADDRESS, which is the half that would have
   been easy to miss.** `templateVars` derived `{full_name}`/`{first_name}`
   from `contact_name` too, so leaving it would have addressed one person by
   name in an email sent to another — worse than the bug being fixed. It now
   uses **`customerContactName`, never `customerLabel`**: the label composes
   "Cafe Knotted (Ji-Yeon Kim)" for a LIST, so `{first_name}` off it reads
   "Cafe". The old line also fell back to `customerLabel(null)`, which returns
   an em dash — a greeting of "Hi —," on an order with neither.
   **AND THE DAY-OF CONTACT IS CC'D WHEN THEY ARE SOMEBODY ELSE** (Mark, same
   day, on being offered it). The other half of the move: on a corporate order
   the contact is the person chasing the thing, so an invoice that reaches only
   accounts payable is one they never see — and a Cc says exactly what is true,
   that they are not who it is addressed to. `documentCc` compares TRIMMED,
   LOWERCASED addresses rather than records, because (n) seeds `contact_*` from
   the customer on nine orders in ten: the same human reached twice would be
   the ordinary case, not the exception, and a Cc to the recipient reads as a
   bug in the app. The same comparison drops a contact already sitting in the
   configured `email_cc`, and an order with no customer — where the contact IS
   the To — falls out of it for nothing. `email_cc` leads the list because it
   is the standing setting and was the whole of the field until today.
   **IT ALSO EXPOSED A LATENT BUG IN THE RESEND TRANSPORT.** `_shared/email.ts`
   sent `cc: [mail.cc]` — the WHOLE comma-separated field as ONE array element,
   which Resend reads as a single address. Nothing had caught it because
   `email_cc` has only ever held one address; the moment this feature appends a
   second, a Resend send would have silently dropped both. Split there now
   (`ccList`); the Gmail path was always right, since a `Cc:` header's
   separator is the comma. **Special orders send through GMAIL, so the deployed
   behaviour was never wrong** — but `send-po-email` and `send-shift-report`
   share that module, so the fix belongs to all three. **The three functions
   need a redeploy to pick it up**; nothing else in them changed.
      **THE CONTACT IS STILL READ, as the FALLBACK on both**: an order with no
   customer linked — every lead, and every phone order until somebody presses
   Link customer — holds no other address, and the alternative is a compose
   card with an empty To field. Order of preference is the only thing that
   changed. The To field is editable, so sending a quote to the planner instead
   is one edit, and the compose card is where a human reviews it either way.
   **THE PDFs WERE ALREADY RIGHT and were left alone.** The quote/invoice
   masthead prints CUSTOMER and CONTACT as two separate bands (both facts, both
   labelled), and the KITCHEN SHEET's CONTACT INFO leads with the day-of
   contact — which is correct there and for the same reason: that sheet is read
   by somebody who may need to ring about the order on the day.
   Fixtures updated and checked by reverting the preference order, which turns
   the recipient case red; four new greeting cases cover the corporate
   customer, the company-only customer, the contactless lead and the order with
   neither (`{first_name}` stays "there").

   **Shipped 2026-09-21 — A NEW ORDER IS TAKEN BY WHOEVER IS SIGNED IN, AS AN
   EMPLOYEE** (Mark: "when creating a new special order, the user signed in
   should be set as the 'taken by' person"). The create path already wrote the
   member's display NAME into `taken_by` — FileMaker's text column — and never
   wrote 053's `taken_by_employee_id`, the LINK. So every order the app made
   said who took it in the one way nothing else can follow: no employee record
   to open, no way to count a person's orders, and a name that goes stale the
   day that employee's is corrected.
   **NOTHING NEW WAS NEEDED TO DO IT.** 080's `my_employee_id` has existed since
   2026-09-01 and its own header says this in as many words — "`special_orders.
   taken_by` can seed itself from the same call whenever that is picked up" —
   answering "which employee am I?" through a definer because `employees` READ
   is owner/admin (020) and a supervisor cannot look themselves up. Probed live
   before writing any of this: it returns Mark's employee uuid, against a
   deliberate typo that 404s as the control.
   **THE TEXT IS CLEARED WHEN THERE IS A LINK** (`takenByFields`), which is the
   rule the record's own `TakenBy` cell already enforces when you pick a name
   (`alsoUpdate`). Two columns saying who took the order, one of them a stale
   copy, is the drift this module exists to prevent — and the cell renders the
   link where it has one, so the text would be invisible as well as wrong.
   **THE NAME IS THE FALLBACK, not a belt-and-braces**: `employees.user_id` is
   nullable, so an owner or a bookkeeper with a login and no HR record has no
   employee to be, and the typed name is then the only true answer. A null from
   the definer — including its soft null on error — lands in the same branch.
   Resolved inside `createSpecialOrder` rather than at each door, which is what
   that module is for: all THREE doors (the list, the record's Actions menu and
   "New order for them" on a customer) got it in one edit.
   `currentOperatorId` moved out of `components/production/` to
   **`lib/myEmployee.ts`** as `myEmployeeId` with the three batch callers
   repointed — it has two modules reading it now, and a second copy of a definer
   call is how these drift.
   Fixture-tested (`takenByFields`, four cases, checked by making the link
   branch keep the text and watching it go red). **NOT verified end to end**:
   the pane hit the shared-device lock, which wants a PIN, and a live create
   would take a number off `special_order_number_seq` for good — worth Mark's
   nod rather than a silent gap in the numbering.

   **Shipped 2026-09-21 — LINKING A CUSTOMER IS A DIALOG** (Mark: "instead of
   doing it inline, let's pop up a dialogue box instead… the sizing and
   placement of the controls in the inline version are bad. Use a fresh take
   when creating the new panel"). `LinkCustomer` unfolded a search box, a result
   list and a create button INSIDE the Customer row of a `dl` — a cell sized for
   a name — so the list was pinned to a hand-typed `w-80`, the three little
   bordered buttons were a size nothing else in the app uses, and opening it
   shoved the whole Customer block down the page. **Choosing a customer is a
   TASK, not a field edit**, which is what `ui/Dialog` is for: the search pins
   in the toolbar, only the list scrolls, and the record's own layout is left
   alone. The row keeps ONE command at the app's button size (`BUTTON_CLASS`),
   reading "Link a customer" or "Change customer"; **Unlink moved into the
   dialog's footer**, because everything that decides the link now lives in one
   place, and a row carrying a name and two little buttons was the placement
   complaint.
   **THE HAND-COPIED SEARCH IS GONE.** This screen still built its own `or()`
   clauses from before `lib/customerSearch` was extracted for `CustomerPicker` —
   the same five columns and the same digit-run phone rule, in a second copy,
   which is the drift the module keeps warning about. It now calls
   `searchCustomers`, and the create path `draftToRow`. The search fires from
   TYPING rather than an effect, last-request-wins through a ref, so a slow "sm"
   landing after "smith" cannot flicker the right answer away.
   **THE ONE-SHOT CREATE BUTTON BECAME A FORM.** "New customer from this order's
   contact" made a customer out of the contact details exactly as typed — right
   for the common case and useless the moment the caller gives a company or
   spells the name a second way. The four boxes open SEEDED from the contact, so
   the common case is still one press. Unlike `CustomerPicker` this one really
   does write: there is already an order to hang the customer on.
   **THE PANEL'S HEIGHT IS PER HALF.** The list gets a definite `h-[60vh]`
   because it grows and shrinks with every keystroke and a shrink-wrapped panel
   would jump under the pointer; the form takes the cap, since 70vh of white
   under a name and a phone number is a panel pretending to have more to say.
   **AND IT SAYS WHO IS LINKED NOW**, because the search opens seeded with the
   order's CONTACT, who is often not the customer — without the line a linked
   order opened reading "Nobody matches" with nothing on screen naming the
   person it was about to replace.
   Verified in the pane against the live DB on #10055: link wrote and the row
   redrew as "Change customer", Unlink cleared it and the order is back as it
   was; #10046 shows the Linked-now line.

   **AND THE SEARCH NOW MATCHES A FULL NAME — same day, and it is the same
   bug the dialog made visible.** Mark, on the seeded box: "the app doesn't find
   'Alyssa Rosario' even though they exist. just 'Alyssa' finds all alyssas, but
   'Alyssa Rosario' finds nothing." Every clause in `customerSearchClauses` put
   the WHOLE term against ONE column and a person's name lives in TWO, so the
   most natural thing to type — their name as you would say it — was the one
   thing that could not match. **It read as the customer not existing**, which
   is the worst lie this box can tell: the next move is New customer, and you
   have made a duplicate of somebody already on file. (Measured while fixing it:
   "tanvi shah" now returns TWO Tanvi Shahs, which is what that failure looks
   like after the fact.)
   A term of two words or more now also asks for the PAIR — the first word
   against `first_name` AND the last against `last_name`, `and(…)` nested inside
   the `or(…)` — **and the same pair reversed**, since a list sorted by surname
   trains people to type "Rosario Alyssa". First-and-last word rather than
   `splitName`'s last-space cut, because the columns hold whatever was typed
   into them: "Mary Jo Alvarez" has to find a `first_name` of either "Mary" or
   "Mary Jo", and `%Mary%` finds both. Dots and colons come out of the words —
   inside a logic tree they END a value, so "St. John Smith" would otherwise
   stop parsing.
   In `lib/customerSearch`, so the create dialog gained it in the same edit, and
   fixture-tested (checked by deleting the reversed clause and watching the case
   go red). Verified live: "Alyssa Rosario" and "Rosario Alyssa" both find her,
   "Cafe Knotted" still finds the company on the whole-term clause, "Alyssa"
   still finds all six, and "337-7966" still finds Alexandra David on the
   digit-run phone clause.
   **This is why the seeded box stays.** Seeding the search with the order's
   contact was what surfaced the bug; with the pair clause the seed does what it
   was for — you open the dialog on a repeat customer and they are already on
   screen.

   **Shipped 2026-09-08 — THE LIST'S ROWS HAVE THEIR OWN ⋯** (Mark: "add a
   'more options' button column to the special order list screen with
   'duplicate' and 'delete' options to start"). `ProductionItemsList`'s shape,
   three weeks after the PO list made the same argument: acting on ONE order
   meant opening it, and the list is where you are already looking at the one
   you mean. Unlabelled last column, so it stays out of the Columns menu — it is
   a control rather than a field, and hiding it would hide the only door.
   **BOTH VERBS LIVE IN `lib/specialOrderWrites`, WHICH IS THE POINT.** The
   record's command row does the same two things, and a delete on this table has
   THREE refusals and a confirm that counts what goes — precisely the things the
   PO list names as "remembered in one copy and forgotten in the other". Ninety
   lines moved out of `OrderActions` rather than being written a second time, and
   the two pure halves — `deleteRefusal` and `deleteConfirmMessage` — are what
   the two doors must agree about, so they are fixture-tested where a component
   is not.
   **IT PRE-COMPUTES NOTHING.** The row carries no line count, no schedule link
   and no `standing_order_id`, so Delete reads what it needs when it is pressed:
   one indexed read for one click, against widening the list's own query with
   three columns every row pays for and one row in fifty uses. That also means
   both doors ask the same question of the same data rather than of whatever
   each happened to hold — `OrderActions` lost `lineCount`, `paymentCount` and
   `fromStanding` outright.
   **A REFUSAL IS AN `alertDialog`, NOT A LINE IN THE CELL.**
   `InventoryItemActions` prints its errors under the ⋯ and can afford to; these
   are three-sentence refusals and this column is ~65px, so in flow they would
   wrap to twenty lines and push the table apart. `lib/confirm`'s `notice` is
   its own answer for "an error the reader must see".
   **THE STANDING-ORDER CONFIRM IS A DIFFERENT QUESTION**, which only became
   visible once one function wrote both: deleting a DAY should have been
   cancelled, where deleting a RECURRENCE should have been PAUSED — and the days
   it has already made survive it (051's `on delete set null`), which is worth
   saying because what actually stops is the making, silently. The refusals are
   ORDERED, and the materialized-day one outranks the scheduled one: both are
   true of a scheduled wholesale day and only one is about something the app
   would undo by itself.
   **WRITE ROLES ONLY** — both entries write, so below that the ⋯ would open an
   empty panel, unlike the PO list's, which keeps Preview and Download for every
   reader. `/special-orders` is staff-READ in the permissions sheet, so that is
   a real state.
   Measured at 1440 and 1280: nothing clipped, no page overflow, the cell 76px
   and 67px around a 36px button. Walked live and left as found — the refusal
   fired on the real materialized day 10021 naming standing order 9762, a
   duplicate of it landed as lead #10036 with its line and no `standing_order_id`,
   and deleting THAT copy through the record's own button worked, which is also
   migration 100 proving itself on a real order carrying a line.

   **Shipped 2026-09-08 — THE LIST REMEMBERS ITS VIEW ACROSS A HARD LOAD**
   (Mark: "make sure that the filter settings persist across page loads.
   'Upcoming' keeps getting set"). They already survived everything EXCEPT a
   hard load, which is what made this confusing to describe: the filters live in
   the URL, so a reload of the same address keeps them, and `lib/navMemory`'s
   `paths` puts them back when you leave the section and come back — but `paths`
   is IN MEMORY ONLY, deliberately, and "a hard load has nothing worth
   restoring" is true of a record somebody was reading yesterday and false of a
   list's own filters. Opening the app landed on a bare `/special-orders`, and a
   bare URL means the `view` dimension's default, which is Upcoming.
   **A SESSION COOKIE, this app's answer to exactly that three times over**
   (`rf.guide.view`, `rf.po.view`, `rf.invoice.view`), and the order guide's
   stated reason applies word for word: the nav link is a bare path with no
   query to carry, AND the server must know the view before it queries — the
   window under the filters is "a month back" unless the view is `past` or
   `all`, so a client-side restore would fetch a month and then filter to a
   view that wanted a decade.
   **WHAT IS STORED IS THE HREF'S OWN QUERY STRING, VERBATIM** — whatever
   `filterHref` just wrote, not a parsed shape. The dimensions have changed
   twice already and a second schema for them here is a second thing to keep in
   step; reading it back is `URLSearchParams`, and anything that no longer means
   something is dropped by `parseFilterValues` exactly as a hand-edited URL is.
   ONE function writes the view and writes it twice — URL and cookie together —
   so the two cannot disagree about what the view currently is.
   **IT REPLACES, IT DOES NOT MERGE.** A request carrying ANY view key uses its
   own view outright: merging would quietly add this browser's other filters to
   a shared link, so a colleague opening `?status=order` would also get whichever
   kitchen you happen to have selected. Proved live — `?view=upcoming` came up
   Upcoming with every other menu on All while the cookie held four filters.
   **`urlFilterParams` RETURNS AN EMPTY OBJECT ON A BARE PATH, NOT NULL**, which
   is the trap this had to dodge: the list's `urlFilterParams(PATH) ??
   initialFilters` would therefore have ignored the server's remembered view and
   left the filter bar saying "Upcoming" over rows the server had already
   filtered to something else. A screen disagreeing with itself is worse than
   not remembering at all. `hasViewParams` is the test both ends use, and an
   EMPTY value counts as a value — `?q=` is a cleared search box, which is a
   view somebody chose.
   Verified live end to end: setting view/status/kitchen/sort wrote a cookie
   mirroring the URL to the character, and a hard load of the bare
   `/special-orders` came back **All orders · Order · DF02 · Customer ▲, 133 of
   500**, with the menus and the rows agreeing. `clearSessionCookies` drops it
   with the rest, so a shared iPad does not hand the next person your view.

   **Shipped 2026-09-08 — AN ORDER WITH LINES COULD NOT BE DELETED (migration
   100, APPLIED 2026-09-08).** Found on the harness while proving 099's "a deleted
   day is remade" rule — which could not happen, because the delete itself
   failed. Reproduced in isolation as a real authenticated supervisor:
   `delete from special_orders` cascades to the order's items and payments, each
   fires 054's AFTER DELETE log trigger, the trigger writes into
   `special_order_events`, and that row's FK names the order the statement has
   just deleted. The whole statement rolls back and `OrderActions` reports the
   raw Postgres text.
   **EVERY SPECIAL ORDER CARRYING A LINE OR A PAYMENT HAS BEEN UNDELETABLE SINCE
   054 SHIPPED ON 2026-08-20** — which is every real order.
   **WHY A LIVE WALK MISSED IT, and it is the lesson worth keeping:** the
   2026-08-20 verification created an order, added a line, edited it, REMOVED THE
   LINE (to prove the "Removed 24 ×" entry), and only then deleted the order — by
   which point it was empty. The 2026-08-27 walk's delete was refused earlier by
   the scheduled-order guard. The one path never walked was the ordinary one.
   **THE GUARD GOES IN `log_special_order_event`, NOT IN THE TWO TRIGGERS.**
   Eleven lines both paths already go through, against two ~90-line
   reproductions of functions this migration otherwise has no business touching
   — and 055's rule cuts both ways, since a migration that restates a function it
   does not mean to change is how one gets silently reverted. It is also the
   honest place: that function already returns quietly on an empty message, and
   "there is no longer an order to record this against" is the same kind of
   answer. Nothing is lost, because `special_order_events` cascades with the
   order too. Verified both ways on the harness — an order with a line AND a
   payment deletes leaving zero orphan events, and a line removed from a LIVING
   order still logs "Removed 24 × Cruller", so the fix is not a mute.

   **Shipped 2026-09-08 — DECISION 13, STANDING ORDERS MATERIALIZE THEMSELVES
   (migration 099, APPLIED 2026-09-08 and LIVE).** Mark: "I haven't seen any special order
   'standing orders' get created automatically. I thought this was something we
   had built but maybe not."
   **IT WAS NOT, AND EVERYTHING AROUND IT WAS**, which is why it read as built.
   051 shipped `kind = 'standing_order'`, `standing_days`, `starts_on`,
   `ends_on`, `paused` and `standing_order_id`; it created
   `special_orders_standing_day` as the idempotency key "the materializer" would
   be safe on; it created `special_orders_standing_idx` FOR "the materializer's
   own sweep"; 057 set `horizon_days` to 14; `standingMaterializationDates` was
   written and fixture-tested; and `StandingOrderBlock` has been telling anybody
   who opened a standing order that "orders appear by themselves 14 days ahead —
   nobody has to remember". **The function those six things describe had never
   been written.** Measured before starting: **ZERO rows in the whole database
   carry a `standing_order_id`**, and Cafe Knotted's last wholesale day was
   **2026-08-23**, sixteen days earlier, loaded out of FileMaker.
   Worth remembering as a CLASS: a feature can be complete in its schema, its
   pure helpers, its indexes, its settings and its copy, and still not exist. The
   probe that settles it is the one nobody had run — `select count(*) ... where
   standing_order_id is not null`.
   **THE FUNCTION IS `security invoker`, 068's ARGUMENT VERBATIM** — every insert
   flows through 051's own supervisor+ policies, so a top-up cannot create an
   order its caller could not have created by hand. **Which makes the role
   check's SHAPE the opposite of every other guard in this schema: below
   supervisor+ it RETURNS `{skipped: "role"}`, it does not raise.** 092 widened
   the select policy to every member, so staff read `/special-orders` — and the
   list calls this before it queries, so a raise would replace the whole screen
   with a role error for the people least able to act on it.
   **THREE DOORS, ONE FUNCTION** (013's precedent): the list's server component
   and the generate-schedules dialog both top up the ROLLING HORIZON through
   `topUpWindow`, and `MaterializeNow` on the record reaches past it for a
   one-off, scoped by `p_order_id`. The horizon lives in `orgs.settings` and is
   read by the CALLERS rather than by the function, precisely because the escape
   hatch's whole job is to reach further.
   **IT NEVER BACKFILLS.** `p_from` is passed in — `current_date` is UTC, which
   after 4pm Pacific silently skips a day — and the window opens at `p_from`
   however old `starts_on` is. Cafe Knotted's sixteen missing days have HAPPENED;
   making them now would put orders nobody delivered onto a statement. Verified
   by breaking it on the harness: honouring `starts_on` produced **200 orders
   back to 2020-01-01**, which is also the `p_max` cap proving itself (uncapped
   it would have been ~2,400).
   **THE `exists` CHECK AND THE `on conflict do nothing` ARE TWO GUARDS, NOT
   ONE.** The conflict clause is the race guard; the pre-check is what stops an
   order number being burned for a day that already exists (013's rule). Proved
   by breaking it: with the pre-check gone the rows stay correct and a NO-OP RUN
   ADVANCES THE SEQUENCE BY EIGHT.
   **A CANCELLED DAY STILL BLOCKS RE-CREATION**, which is 051's stated intent and
   is now enforceable — so `OrderActions` REFUSES to delete a materialized day
   outright rather than confirming it. Not a click-through: deleting frees the
   slot, the next top-up makes the day again, and the donuts get made. Cancelling
   is the only thing that means "we are not making these", and the refusal says
   so. `standing_order_id` had no reader anywhere in `web/src`; a **Made from**
   row on the record is the other half, since "why is this order here" had no
   answer on screen.
   **THE RECORD NOW SAYS WHAT HAS ACTUALLY BEEN MADE**, beside the rule it has
   always described — "Made so far: 9 orders, through 2026-09-22", or a yellow
   "No orders have been made from this yet." Those are two different claims and
   for three weeks they disagreed completely; a line naming the real count is
   what would have caught this on the screen rather than in a database probe.
   **EIGHT OF THE TEN STANDING ORDERS ARE PAUSED BY THE MIGRATION** (Mark,
   2026-09-08: "everything should be paused except 9762 and 9763"). The seven
   **Yeastie Boys** orders are unpaused with `starts_on` null and 84 Bismarks
   each, and their last real order was **February 2025** — switching the top-up
   on without this would have made a week of orders for a dormant account, which
   is exactly why decision 13 said the migration must materialize nothing.
   **#10018** is an app-numbered duplicate of #9762 with an EMPTY weekday set,
   which would have made nothing and warned about itself forever. Paused rather
   than deleted: a standing order is the record of an arrangement, and unpausing
   is one tap.
   Verified: all 100 migrations replay on the Docker harness, and every rule was
   checked as a real authenticated role — a supervisor's run makes 8 orders on
   the right weekdays with the header snapshot and the lines copied, a second run
   makes 0 and burns no number, a cancelled day blocks re-creation, a deleted one
   is remade, staff get `skipped: "role"` with no error, `anon` is refused
   execute, a non-member gets "not your organisation", a range over a year is
   refused, and the misconfigured standing orders are NAMED. **1688 fixtures
   pass**, 11 new, each checked by breaking it.
   **THE FIRST REAL RUN, measured the same day it was applied.** *Probe, don't
   read this line.* `select public.ensure_standing_orders_materialized(null,
   null, null)` raises **"no organisation given"** from its first statement,
   which proves the body runs; `select count(*) from special_orders where
   standing_order_id is not null` was **15** an hour after Mark applied it — Cafe
   Knotted's 2026-09-08 through 2026-09-22, every day of the week, #9762 taking
   Mon–Thu and #9763 Fri–Sun, numbered 10021–10035 and each carrying "Print
   Order"; and `select number, paused from special_orders where kind =
   'standing_order'` shows the seven Yeastie Boys rows PAUSED with those two
   live. #10018 is gone — Mark deleted the duplicate rather than leaving it
   paused.
      **Not built, and named so nobody thinks it was forgotten:** nothing warns when
   a standing order's line has no `production_item_id` (it would schedule
   nothing — `unschedulableLines` already knows how to say this), and the
   materialized days are not shown ON the standing order's record, only counted.

   **Shipped 2026-08-27 — DECISION 9, SCHEDULING PRODUCTION (migrations 067 +
   068, BOTH NEED APPLYING).** 040 shipped the entire seam and left it unused
   for three weeks: `production_schedules.source` already accepted
   `'special_order'` with `source_ref` and `title` beside it,
   `production_schedule_items.par_source` accepted it too, its `tray_number`
   comment named "every special-order line", 051 gave
   `special_orders.production_schedule_id` an FK **that nothing had ever read**,
   `unschedulableLines()` was written and exported with **zero callers**, and
   the generate dialog said in user-visible copy *"Nothing generates special
   orders yet."*
   **067 EXISTS BECAUSE `unique (schedule_id, item_id)` CANNOT HOLD, and that is
   a MEASUREMENT.** `production_items` has **ONE generic `Letter` subtype** — 56
   rows, one per FLAVOUR — and no per-character item, because the character is a
   property of the ORDER. So every letter of a customer's name resolves to the
   same production item: order **#7769** spells HAPPY BIRTHDAY VINNY in 18 lines
   that ALL point at `Rites of Sprinkles - Choc`, which under 040's key is one
   line reading "18 × Rites of Sprinkles - Letter" and a decorator who does not
   know which letters to cut. Not an edge case — **943 of the 3,133 orders
   carrying linked lines (30.1%)** have two lines sharing a production item, and
   **roughly three in four of those collisions are different letters** rather
   than duplicates. So the key is
   `(schedule_id, item_id, coalesce(subtype, ''))`, an EXPRESSION index because
   two NULLs are never equal in a plain unique index. Cheap when it landed: 17
   schedules, 546 lines, all `source = 'plan'`.
   **PLAN SCHEDULES ARE UNAFFECTED AND THAT IS PROVABLE**: `production_day`
   groups by `(kitchen, item_id)` and returns one row per item, each with one
   subtype, so there is never a second row to split from.
   **THE DELETE-STALE PREDICATE HAD TO MOVE WITH THE CONFLICT TARGET, and
   forgetting it is a silently DOUBLED PAR.** 040's replacement pass deletes a
   line only when the day no longer carries its `item_id`; with the key widened
   but that predicate left alone, renaming an item's subtype in the catalog and
   regenerating leaves the old line standing AND inserts a new one. **Measured
   by breaking it on the harness: 2 lines, 48 donuts where 24 is right.** Both
   `not exists` blocks — the delete and the `v_lost` actuals count above it —
   gain `coalesce(d.subtype,'') = coalesce(li.subtype,'')`, and they must keep
   saying the same thing or the guard and the delete disagree about what is
   about to be lost. The function is REPRODUCED IN FULL (055's rule); the
   reproduction was diffed against 040:821-1109 and is byte-identical but for
   those three lines.
   **068 IS THE `freeze_pay_period` SHAPE: TypeScript computes, SQL validates
   and commits.** Grouping means normalising the CUT, and the live data holds
   **93 letter-ish spellings** of forty-odd characters (`Letter - "A"` 1,170,
   `Letter "A"` 17, `Letter. "A"`, lowercase, a stray `Letter - U"`, one
   escape-mangled `Letter - ""Y""`). That logic already exists, fixture-tested,
   in `lib/specialOrderLines`; a PL/pgSQL twin is 016's `nextDeliveryDate` trap
   on a document a kitchen bakes from. `lib/specialOrderSchedule` groups on
   `(production_item_id, canonicalCut)` and SUMS — repeated letters within a
   word are one line ("HAPPY" is 2 for P) — which is exactly what Mark asked
   for. A **bare `Letter`** is its own group and is never folded into a
   character (935 real rows: letters ordered, the word not settled), and a
   non-letter cut is trimmed and otherwise untouched, because two spellings of
   `Promise Ring` are both somebody's deliberate typing.
   **THE PAYLOAD IS NOT TRUSTED.** Every item must be a production item in this
   org AND appear as the `production_item_id` of a line on THIS order — without
   the second half, a caller holding one order's id could schedule any item in
   the catalog against it. Plus `(item_id, subtype)` unique within the payload
   (checked before it can raise as a `unique_violation` naming an index) and
   every par positive.
   **BOTH FUNCTIONS ARE `security invoker`, WHICH IS 013's PRECEDENT VERBATIM.**
   `production_schedules` is purchaser+ on insert and delete (040) while this
   module is supervisor+ (051), so a definer would silently widen "who commits a
   kitchen's night" as a side effect of wanting atomicity. Verified on the
   harness as real roles: **a supervisor's schedule is refused by RLS by name, a
   supervisor's unschedule DELETES ZERO ROWS AND RETURNS NO ERROR** — which is
   why `unschedule_special_order` checks the row count and says so — and `anon`
   is refused both outright. Atomicity holds anyway: a function body is one
   transaction, so an order can never rest half-scheduled.
   **`order_scheduled_at` TAKES TODAY, NOT THE PRODUCTION DATE**, and `p_today`
   is a PARAMETER — `current_date` is UTC, so after 4pm Pacific it dates an act
   to a day that has not happened. Every stage date beside it records the day
   the ACT happened; the day production was scheduled FOR is on the schedule.
   Only when empty (SendDocument's rule).
   **BOTH SHOP COERCIONS ARE NAMED IN THE DIALOG** (040's "names every coercion
   in its receipt"): the schedule's two location columns are NOT NULL where the
   order's are both nullable (kitchen filled on 83%, pickup shop only on recent
   rows), so kitchen ?? pickup and pickup ?? kitchen, with a yellow mark saying
   which stood in. Verified on the real #7769, which has no pickup shop.
   **054's TRIGGER WATCHES NEITHER `production_schedule_id` NOR THE STAGE
   DATES**, so the biggest act in the module would have left no trace in its own
   history. Both functions write a `special_order_events` row — the
   `Duplicated from order N` case, a fact with no watched column behind it.
   Unscheduling says it discarded a document and NOT that it undid anybody's
   decision: a to-do or status the workflow offer moved stays where a human put
   it.
   **SCHEDULED IS A LOCK, NOT A SYNC** (Mark's call). The Items tab, the event
   date and the kitchen — the three things the schedule was BUILT from — go
   read-only until somebody unschedules, which deletes the schedule outright.
   Everything else stays editable, because none of it changes what gets made.
   Keeping a live schedule in step with a changing order is a standing
   obligation; delete-and-rebuild is a rule you can state in a sentence. It is a
   UI lock and does not pretend otherwise — the guard that matters is in the
   function.
   **UNSCHEDULE REFUSES ONCE PRINTED OR COUNTED**, which is the one place this
   module is stricter than `closeReadiness`'s name-it-and-let-you-through rule,
   and deliberately: both facts are about the WORLD rather than the record —
   paper is in a kitchen, or somebody stood at a bench and counted. The escape
   hatch is real and is not a hole: a purchaser deletes the schedule from
   `/schedules/[id]`, which clears the link through the FK, and that confirm is
   now source-aware because "generating the day again would rebuild it from the
   plans" is FALSE here.
   **DELETING THE ORDER IS REFUSED WHILE IT IS SCHEDULED**, because `source_ref`
   deliberately carries no FK (040: the table did not exist yet), so the delete
   would leave a kitchen holding a schedule with a dead backlink. Cancelling is
   allowed and NAMES the schedule — cancelling does not unschedule, so those
   donuts still get made.
   **DECISION 11: SELECTING A NIGHT'S PLAN SCHEDULE PULLS IN ITS SPECIAL
   ORDERS** (`companionScheduleIds`). The packet summed the schedules you had
   TICKED, so "the tray guides include special orders by construction" was only
   true if somebody remembered — and forgetting produced a guide that looked
   complete and was short by a wedding. ONE DIRECTION only: ticking a special
   order alone does not drag the plan in, because printing one order's sheet is
   a real thing to want. Two consequences that are easy to get backwards: the
   print stamp goes on the EXPANDED set (an unstamped special-order schedule
   would slip past the printed guard while the kitchen holds the paper), and the
   FILENAME comes from the SELECTION (one chosen night is still one night).
   PostgREST has no tuple `IN`, so it is two `.in()`s narrowed to exact pairs in
   JS.
   `DATE_IMPLIES.order_scheduled_at` is order-aware now — the sixth rung is
   compound (printed AND scheduled) and since scheduling became a command the
   order can arrive from either side, so it offers **Print Order** when the
   order has not been printed and Send Receipt when it has.
   Verified: all 69 migrations replay on the Docker harness and every rule was
   checked by BREAKING it. (The 12-line roll-up this originally shipped is gone
   — see the 069 block below; #7769 now transcribes to 20 lines.) The same order
   rendered through the real dialog against the LIVE database gives the same 12
   lines and 118 to make, and the commit refuses legibly ("migration 068 has not
   been applied") while writing nothing.
   **GENERATING A NIGHT OFFERS ITS SPECIAL ORDERS — decision 12's pull, built
   at last** (Mark, 2026-08-27: "initially we thought we would pull special
   orders into a production schedule from this end, instead of pushing them
   from the special order page? Is that still a possibility?" — he was right
   about the history). Production brief decision 12 says special orders "inject
   production the same way FMP's do" and "the generate dialog's 'ignore special
   orders' toggle survives" — that toggle exists because FileMaker's generation
   PULLED them in. Nine days later the special-orders brief's decision 9
   specified push-from-the-order, nobody reconciled the two, and the toggle sat
   **inert for three weeks**: `p_ignore_special_orders` was written to
   `ignored_special_orders` and read by nothing.
   **THE PULL RUNS IN THE CLIENT, AND THAT IS THE DESIGN RATHER THAN A
   SHORTCUT.** Folding it into `generate_production_schedules` needs a PL/pgSQL
   twin of `scheduleDraft` — the cut canonicalisation over 93 spellings, the
   note copy, the Misc filter — which is 016's `nextDeliveryDate` trap and the
   thing 069 argued against. So the dialog calls `schedule_special_order` once
   per ticked order: **push stays the only writer and this is a second DOOR onto
   it**, same function, same guards, same transcript. No migration, no
   duplicated rule. Each call is its own transaction, so one refusal leaves the
   rest done and is NAMED in the receipt (the commonest being somebody having
   scheduled it while the dialog was open).
   **"READY FOR PRODUCTION" IS `status = 'order'`, AND THAT IS A MEASUREMENT**
   (Mark: "only special orders that are 'ready for production' (whatever that
   ends up meaning) should be offered"). Of the eleven upcoming orders that day,
   the two he had scheduled BY HAND were both `order` and both paid; of the
   eight he had not, **six were still quotes** — four without even a returned
   quote — one was an unpaid invoice, and exactly one was a committed order. So
   the rung the module already calls "paid — printing and scheduling remain" is
   the rung he schedules at, and offering a quote asks a kitchen to make donuts
   nobody has agreed to buy. It is also `suggestedTodo`'s own sequencing.
   Worth noting because the first reading of that data was ALARMIST and wrong:
   "eight upcoming orders unscheduled" sounds like a hole and is mostly correct
   behaviour.
   **A FLAGGED order is offered UNTICKED with its flag as the reason** — 013's
   under-minimum vendor, "unchecked-but-checkable". Everything else is withheld
   and **COUNTED in a sentence** ("1 more not ready — still a Quote"), never
   silently absent: an order that simply does not appear is indistinguishable
   from one the query missed.
   **The match is on the KITCHEN, not the pickup shop** — the dialog picks shops
   that SELL, while the schedule is made at the kitchen, so generating DF01
   brings along the wedding DF01 bakes for DF02.
   **`loadCandidates` carries a SEQUENCE GUARD**, because changing the date and
   then the day count puts two queries in flight and whichever answers last
   wins regardless of which was asked last. It also refuses to swallow a query
   failure into an empty list — "none ready for production" is a CLAIM, and a
   failed query must not make it.
   The toggle now means what it always said: tick it and the plans generate
   alone. Verified live end to end and **left exactly as found** — #9618
   offered and ticked while its quote-stage neighbour was withheld, generated
   alongside two plan schedules, `order_scheduled_at` stamped **2026-08-27**
   (the org's day, where UTC was already the 28th), `todo` untouched, five lines
   each carrying its own note; then all of it deleted back to 19 events, 21
   schedules, 622 lines.

   **THE GENERATE RECEIPT'S "DONE" WAS A NO-OP** (Mark, 2026-08-27), and the
   cause is worth knowing because it can only ever happen this way round: it was
   a `<Link href="/schedules">` in a dialog that ONLY EVER RENDERS ON
   `/schedules`, so it pointed at the page it was already on — which Next
   correctly treats as nothing to do, leaving the panel up and the button
   reading as dead. There was never anything to navigate to: `run` refreshes the
   list the moment the receipt arrives, so finishing means putting the receipt
   away, and it is a button that closes.

   **SORTING BY THE COLUMN A LIST IS GROUPED BY TURNS THE BANDS OVER** (Mark,
   2026-09-09: "changing the sort direction of the date column on the schedule
   list page doesn't actually change the sort direction"). It didn't, and it
   COULD NOT. `DataTable` bands a run of like-labelled rows, so a grouped list
   sorts by the group FIRST and by the chosen column WITHIN each run — and the
   group led with a HARDCODED direction. Inside a date band every row carries
   the same date, so the within-run comparison was a no-op and the arrow moved
   nothing at all.
   **THE FIX IS ONE CLAUSE: when the grouping and the sort name the same field,
   the direction drives the BANDS**, which by then is the only thing left for it
   to drive. Every grouping on these lists has a same-named sort key, so
   `grouping === sort.key` IS "you are sorting by what you are grouped by". A
   group the sort does not name keeps its own lead — ascending, except by DATE,
   where "most recent first" is what anybody means and an ascending band would
   open the list on last month.
   **THE SAME BUG WAS IN THREE LISTS AND ONLY ONE WAS REPORTED.**
   `/schedules` (default grouping DATE, so the Date column was the first thing
   anybody would try), **`/timesheets` (default grouping EMPLOYEE — sorting by
   Employee did nothing)** and `/batch-logs` (default grouping none, so it bit
   only once you picked one). Fixed in all three; grep for a comparator that
   leads with a group before adding a fourth.
   The schedules comparator moved to `lib/productionSchedule.sortSchedules` to
   be fixture-tested — **a comparator inside a `useMemo` is exactly where this
   hid**. 10 fixtures, checked in BOTH directions: restoring the hardcoded lead
   turns 3 red, and letting the direction drive every band turns 2.
   **THE SELECTION BAR DELETES** (Mark, 2026-09-09: "in the box that appears
   when selecting multiple schedules … add a delete button"). The bar had held
   only Print packet since it shipped, so removing a night meant opening it.
   **ONE IMPLEMENTATION BEHIND BOTH DOORS**, `components/production/scheduleWrites`,
   taking the ids as a parameter — the PO list's rule and its reason: what gets
   remembered in one copy and forgotten in the other is the `.select()` row-count
   check (a delete matching no policy removes ZERO rows and returns NO error, and
   on the record that cheerful success also NAVIGATES) and what the confirm NAMES.
   **THE CONFIRM IS PURE AND FIXTURE-TESTED**, which is how a real defect was
   caught before it shipped: keying the singular sentence on "every row is a
   special order" reads correctly on ONE night and then says "This came from a
   special order" over a selection of five. Three branches, not two.
   **ONE NIGHT NAMES ITSELF, A SELECTION IS COUNTED** — from a record the date is
   the useful fact, from a bar over fifteen ticked rows one row's date is a worse
   answer to "which ones?" than the number. It sums the items going with them,
   names counted quantities where any night carries them (somebody stood at a
   bench for those), and **a MIXED selection gets BOTH last sentences**: the
   plan one is FALSE of a special-order night (the generator only ever touches
   `source = 'plan'`, and this route bypasses `unschedule_special_order`'s
   printed/counted guard), so either alone would be true of some of what is
   going and a silent omission about the rest.
   **GATED ON `editable`, NOT ON `stampable`.** Printing STAMPS a night and is
   supervisor+ (044); deleting one is a purchaser's write. They are different
   rungs, so the bar can legitimately exist for somebody who may print and not
   delete — which is why `SchedulesList` now takes both flags. Red, like the
   record's own Delete and every destructive command on a screen: a reader
   cannot tell "opens a confirm" from "destroys" by looking.
   Measured at 1280: Print packet and Delete both 36px on the same top, 16px
   apart, Clear holding the bar's right edge, no wrap.
   **THE FROM COLUMN NAMES THE PLAN** (Mark, 2026-08-27: "instead of 'Plan' can
   the from column say the name of the plan instead?"). "Plan" was true of every
   plan schedule and so distinguished none of them, where "SUMMER 2026 (DF01)"
   is the thing you would go and look at — and the record's own sentence now
   names it too, as a LINK to `/plans/[id]`.
   **IT IS DERIVED, NOT SNAPSHOTTED, and that is the thing to know before
   trusting it.** Nothing records which plans fed a generation, so
   `plansInForce` answers "which plans are in force for this shop, KITCHEN and
   day" — which is the claim the record screen has always made in words ("From
   the plans active that day"), now with the names in it. The cost: activating
   or retiring a plan changes what an OLD schedule says it came from.
   Snapshotting `plan_ids` at generation is the fix and it is a migration.
   **The kitchen is in the match, not just the shop**: a shop running two plans
   into two kitchens produces two schedules, each fed by one of them, and
   without that test the wrong plan's name lands on the row. A plan with a null
   kitchen falls back to its selling shop (039's nullable column, decision 9's
   reading). Dates compare as STRINGS — `new Date` is UTC midnight and moves a
   plan's first day west of Greenwich.
   **Several plans can be in force**, since decision 9 makes a shop's menu their
   union and their pars SUM, so the label holds two names and counts past that
   ("EVERYDAY + 2 more", the full list in the row's `title`). Measured
   2026-08-27: all 17 real plan schedules resolve to exactly one.
   `scheduleSourceLabel` is ONE function called by the column that renders it
   AND the search that has to find it; sorting moved onto the LABEL, since
   sorting by the raw `source` would group every plan schedule under an order
   the reader cannot see. Date gave up 30px to pay for From's 210.

   **AND SINCE 2026-09-12 THEY ARE ONE ACTIONS MENU** (Mark), top-right in
   that same row: Add Item… · Print… · Recost · Regenerate… · Delete
   Schedule… (red). `AddScheduleItems` and `PrintPacket` gained an optional
   `children` render prop that hands out a menu row while keeping their
   dialogs, so `ScheduleActions` composes them itself (a server page cannot
   pass a function) and takes `stampable`/`orgId`/`addable` in place of the
   `print`/`add` slots. The trigger reads Costing… / Regenerating… /
   Deleting… while one runs.
   **THE RECORD'S COMMANDS MOVED UP INTO THE IDENTITY BLOCK** (Mark,
   2026-08-27, "like we do in the other detail views"), **Add item… with them**
   — so the row is Add item · Print · Recost · Regenerate · Delete, which reads
   build → produce → maintain → destroy. Add LEADS because it is the only one
   that changes what the kitchen MAKES; the rest act on the document as a whole.
   It rides in ScheduleActions as an `add` SLOT, `print`'s own idiom, which
   keeps the panel's query and state out of that component while letting the row
   decide the order. The Items heading is now a heading and nothing else.
   **That move exposed FOUR hand-typed near-copies of one button class** —
   `ScheduleActions`' local `COMMAND`, `AddScheduleItems`, `PrintPacket` and
   `ui/buttons`' own `BUTTON_CLASS` — which had already drifted (one had lost
   its `disabled:` state). Harmless while they sat on different rows; they now
   stand in ONE row where any drift is visible at a glance, so all three copies
   read `${BUTTON_CLASS} shrink-0`. Measured after: all five buttons 36px tall,
   1px border, 12px, 16px padding, tops on the same pixel as the h1. Print / Recost /
   Regenerate / Delete sat under the field grid, so on a long night they were a
   scroll away from the thing they act on. `items-start`, so they line up with
   the TOP of the title rather than centring against a block whose height
   changes with the source line and the special-order backlink; right-aligned
   beside it and left-aligned once they wrap under it. Measured: the h1's top
   and Print's top are the same pixel, and Delete, Add item and the table all
   end on 1217 — the page's own content edge. `ScheduleActions` lost the
   `ml-auto` on Delete, which in a content-sized cluster could only ever have
   been a no-op.

   **THE ALLERGEN CHIP ONLY SHOWS WHEN IT SAYS SOMETHING**, which the same
   session's backlink introduced and this fixes. Measured over the 835 real
   orders carrying `allergen_info`: **446 of them (53%) say some spelling of
   "no"** — "no" 242, "none" 132, "n/a" 44. A yellow mark reading "none" on
   half the orders is how the one reading PEANUTS stops being read.
   `meansNoAllergy` is a WHOLE-STRING match against a closed list and **fails
   safe**: "no nuts" contains "no" and means the opposite of it, so anything
   unrecognised is SHOWN. A new way of writing nothing costs one redundant
   chip; a new way of writing an allergy costs a great deal more.

   **FOUR CHANGES TO THE SCHEDULE, 2026-09-07, all Mark's.**
   **(a) GENERATING DEFAULTS TO TOMORROW.** The dialog is opened at the END of a
   shift, by the closer, to make the paper the overnight bake works from — so
   the night it is about has not happened yet. Defaulting to today meant every
   routine generation began by correcting the date, and the one time somebody
   forgot produced a schedule for a day already made. `daysAfter` in `lib/today`
   (the mirror of `daysBefore`), off the ORG's calendar day, so the boundary is
   the shop's rather than UTC's.
   **(b) TYPE, SIZE, CUT AND FINISH ARE EDITABLE, as picklists.** The note above
   that table had them read-only as "the line's own SNAPSHOT … a rename must not
   rewrite a printed document", and both halves are still true — neither argues
   against this. It is BECAUSE they are the line's own copy that editing one is
   safe: nothing here touches `production_items`, so tonight's sheet can say
   `Letter - "H"` without the catalog learning anything. Proved on the live
   09-07 schedule — the line's finish went Coffee Glaze → Maple Glaze and the
   FOUR catalog rows named Javabreaker stayed Coffee Glaze. The item's NAME
   stays read-only; it is the line's identity.
   The options come from the catalog query the Add-item panel ALREADY runs, plus
   the values on this schedule's own rows — the second source being the one that
   matters, since a special-order line carries a cut no `production_items` row
   has ever held (069). `allowNew` on top.
   **(c) A ROW HAS ITS OWN ⋯ — Duplicate line, Delete line.** Delete is the
   selection bar's own implementation taking the ids as a parameter (the PO
   list's rule: the confirm and the row-count check are what gets remembered in
   one copy and forgotten in the other), and it NAMES the single line, since
   from a row menu "1 item" is a worse answer to "which one?" than the name you
   just pressed.
   **DUPLICATE WORKS ON EVERY LINE — migration 096, APPLIED 2026-09-07.** It was
   special-order-only for one commit, because 069's key was
   `unique (schedule_id, item_id) where par_source <> 'special_order'` and so
   covered every line the generator did NOT write as well as the ones it did.
   Mark, 2026-09-07: "let's relax the index so plan lines can duplicate too."
   **THE KEY IS FOR THE GENERATOR AND NOW SAYS SO** —
   `where par_source in ('plan', 'override')`. 040 keyed the table because
   REGENERATION UPSERTS: `on conflict ... do update` needs exactly one row per
   item to aim at, and a second would double the day's par with nothing
   noticing. Every word of that is about the rows the generator writes. A
   `manual` row is invisible to the upsert in every respect except the index —
   the delete-stale pass already skips it by name — so the index was catching it
   for no reason of its own.
   **WHAT REMAINS FORBIDDEN is two rows the GENERATOR owns**, which is the
   doubling 040 exists against; verified on the harness, where a second `plan`
   line AND a `plan`+`override` pair are both refused by name.
   **THE CONSEQUENCE, WHICH IS THE POINT RATHER THAN A COST:** regenerating a
   day holding a duplicate restores the PLAN's line to the plan's par and leaves
   the copy alone, so the item is made once per line — `manual_kept: 2` in the
   receipt, measured. It is visible too: the copy carries no `planned_par`, so
   `planDeviation` reads it as ADDED and the Par column marks it.
   The copy is written `manual` unless it came from an order (then
   `special_order`) — both true, and both outside the key.
   **THE TRAP THIS MIGRATION NEARLY FELL INTO, and it is general: reproduce the
   function from the last migration that TOUCHED it, not from the one you are
   thinking about.** 096 is about 069's index, so 069's body was the obvious
   thing to copy — and **092** is the current version, having reproduced it to
   widen the role check to supervisor+. Copying 069 would have silently reverted
   that, with nothing failing and nobody looking. Caught by reading the guard
   while seeding the harness.
   And the CONFLICT TARGET has to carry the predicate WORD FOR WORD: the
   predicate given in `on conflict` must IMPLY the index's, and "not
   special_order" does not imply "in ('plan','override')" — a `manual` row
   satisfies the first and not the second. Written identically, and proved by
   RUNNING the generator on the harness, since plpgsql plans lazily and creating
   the function proves nothing about the inference.
   *Probe, don't read this line:* `select indexdef from pg_indexes where
   indexname = 'production_schedule_items_generated_line'` must end
   `WHERE (par_source = ANY (ARRAY['plan'::text, 'override'::text]))`, and
   `select count(*) from pg_proc where proname =
   'generate_production_schedules'` must be 1. NOT rerunnable — the `drop index`
   fails a second time, which is the signal it already ran.
   **PostgREST cannot reach `pg_indexes`, so the LIVE probe is BEHAVIOURAL** and
   is the better one anyway: a second `plan` line of an item must come back
   **23505**, a `manual` duplicate must be accepted, and the generator must
   raise `no locations given` from a null-argument RPC (two overloads would make
   PostgREST refuse to choose instead). All three confirmed on the hosted DB the
   day it was applied.
   **WALKED THROUGH THE APP on the real DF02 09-07 schedule and left as found**
   (35 lines, all `plan`, par total 380): Duplicate is enabled on a plan line
   and reads "A copy of this line, added by hand"; pressing it produced a second
   Javabreaker carrying the yellow **added** mark beside its 18, the badge went
   to "1 line differs from the plan", and the header moved **380 across 35
   items → 398 across 36** — which is the whole meaning of the change, the item
   being made once per line. Delete line put all three figures back.
   **(d) THE PAR SAYS WHEN IT DISAGREES WITH THE PLAN, and what the plan said.**
   The record has carried "N lines differ from the plan" since 040 and
   `planned_par` has been on every row since, rendered NOWHERE — so the badge
   sent you down 64 rows comparing a number against one you could not see
   (Mark: "it doesn't tell which one. Flag that par").
   **`planDeviation` in `lib/productionSchedule` is the ONE function the badge
   counts with and the cell marks with**, so the two cannot drift into saying
   "3 differ" over a table with two marks in it. It reads `par_source` first —
   `plan`/`override` are the generator's own and `special_order` is a different
   SOURCE with no plan figure to disagree with — and then `planned_par`: a
   number means the par was CHANGED, null means the line was ADDED by hand,
   which the plan cannot disagree with because it never carried the line.
   **A manual par EQUAL to the plan's is not a deviation**: `par_source` stays
   manual once touched (it also tells a regeneration to leave the line alone)
   but "differs from the plan" is a claim about the NUMBER. 5 fixtures, checked
   by breaking that clause.
   A FILL beside the number, never `text-mark` (1.43:1 on white) and never a
   colour on the figure itself — the figure is right, it is what somebody
   decided, and what is worth an eye is that it was decided rather than derived.
   Par took 20px for it, out of Name, which WRAPS and so loses a wrap point
   rather than any text.
   Walked live on the real DF02 09-07 schedule and left byte-identical (35
   lines, all `par_source = 'plan'`, `par = planned_par`): the par edit raised
   both the badge and a `plan 18` chip beside 24, the row menu showed Duplicate
   disabled with its reason, and the generate dialog opened on 2026-09-08.

   **THE SCHEDULE'S LINE TABLE LOST TWO COLUMNS AND GAINED TWO** (Mark,
   2026-08-27): Type - Size - Cut - Finish - Name - Par - Made - Left over -
   Sold - Note. **Tray** went because a special-order line never has one and a
   plan line's is already the band you can group by; **Planned** went with it —
   it was `planned_par`, what the plans said before an override or a hand edit,
   and its job was to let a row explain its own number. The header's "n lines
   differ from the plan" badge still counts them, so what is lost is the
   per-row figure, and restoring the column is a dozen lines. `sourceTitle`
   went too, being its only caller.
   **Cut is the column that had to exist**: with one generic `Letter`
   production item per flavour, twelve letter lines are twelve identical-looking
   rows without it — so it is wide (150) and is the one descriptor never dropped
   when the table goes compact. The Name cell stopped repeating
   `subtype · finish` underneath itself, both being columns now. Widths key
   bumped to `.v2`, or a stored order from before would outrank the new one.
   **Boxes went as well and was NOT in the removals Mark named** — his column
   list simply did not include it, and it is `filled × tally_box_size`, the
   printed tally strip restated on screen. One line to restore if that was an
   oversight.
   Measured at 1280: nothing clipped, no page overflow, and every letter cut
   fits the Cut column with room (`Letter - "<3"` is the widest at 87px in
   107px of space; only the inactive `Bullseye "<3" Center` would ellipsis). At
   1100 the compact tier sheds Size, Finish and Left over.

   **WALKED END TO END ON THE REAL #7769, 2026-08-27, AND LEFT AS FOUND**
   (17 schedules / 546 lines before and after, 27 events, the order byte-identical).
   Scheduled onto 2026-08-28 — a night DF01 already had a plan schedule for, so
   decision 11 could be tested — and what that proved beyond the harness:
   **`order_scheduled_at` STAYED 2023-07-14.** The real order already carried
   one, and the coalesce refused to move a date its 2023 paperwork was dated
   with. That is also the fact that makes the RESTORE step non-optional if
   anybody walks this again: **unscheduling CLEARS that column**, so on an order
   that had a real date, a test unschedule destroys it. Capture it first.
   **Both stamps landed on the right rows**: printing the DF01 plan schedule
   alone stamped `printed_at` on it AND on the special order, while the
   unselected DF02 plan schedule stayed null — which is the expanded-set
   stamping, and exactly what stops a printed special order slipping past the
   unschedule guard.
   **Both refusals fired by name** — first "was printed on 2026-08-28", then,
   after a real count entered through 044's definer on the schedule screen,
   "has counted quantities on 1 of 12 lines". Deleting the ORDER while scheduled
   was refused without even opening its confirm.
   The lock was checked for what it does NOT touch as well: no Add item, no row
   drag, no line remove — while the six column-RESIZE grips and "Remove this
   payment" stayed live, which is the rule (view controls and money are not
   what the schedule was built from).
   **One layout bug only the live walk found**: the refusal sentences are whole
   sentences, and as ordinary flex items in `OrderActions`' row one of them
   pushed Duplicate / Flag / Cancel / Delete off the side of the screen.
   `basis-full` puts it on its own line.
   **THE ROLL-UP IS GONE — MIGRATION 069, NEEDS APPLYING** (Mark, 2026-08-27,
   the same day, after seeing the first real one: "don't consolidate lines, even
   if they result in the same donut. Keep each line intact, and be sure to copy
   the notes column"). **ONE ORDER LINE IS ONE SCHEDULE LINE.**
   **The case that settled it was on #7769 all along**, and the walk surfaced it
   an hour after shipping the opposite: its two Mini lines are 50 with a note
   reading "chocolate glaze" and 50 reading "vanilla glaze" — same menu item,
   same cut, same size, and NOT the same thing to make. Rolled up they printed
   as one line of 100 and the decorator was never told half were chocolate.
   **No key over the taxonomy could have fixed that**, because the
   distinguishing fact is free text, which is the whole argument for
   transcribing rather than summarising: the order already says what to make, at
   the grain somebody typed it, and any grain imposed on top can only lose
   something.
   **069 MAKES THE KEY PARTIAL AND TAKES 067's COLUMN BACK OUT OF IT** —
   `unique (schedule_id, item_id) where par_source <> 'special_order'`. HAPPY
   has two P's, so a repeated (item, cut) is now the NORMAL case and no
   uniqueness can apply to these rows at all. 040's rule was always about
   REGENERATION (two rows of one item double the day's par and nothing notices),
   which is a fact about the generator and never about a special order — whose
   lines are written once from a validated payload and which the generator
   refuses to read. With special-order lines exempt, **subtype was doing nothing
   in the key**: `production_day` returns one row per item, so there was never a
   second row for it to separate.
   That also RETIRES 067's own hazard rather than patching it. With subtype in
   the key, renaming an item's subtype made the upsert miss its own row and a
   regeneration left the old line standing beside the new one — measured at 2
   lines and 48 donuts where 24 was right. 069's generator is **040's body byte
   for byte** but for the conflict target gaining
   `where par_source <> 'special_order'` (Postgres will not infer a PARTIAL
   index from a bare `on conflict`, and fails loudly rather than misbehaving if
   you forget). Verified on the harness: the rename case now gives 1 line and 24
   donuts with no special predicate at all.
   **The three line kinds separate cleanly, which is what makes the predicate
   safe**: the generator writes `plan`/`override`, `AddScheduleItems` writes
   `manual`, and only `schedule_special_order` writes `special_order`. Proved at
   the boundary — a second `manual` line of one item is still refused by the
   index, while a second `special_order` line is allowed.
   **`note` now travels** from `special_order_items.notes` onto
   `production_schedule_items.note`, where the schedule's own Note column
   already renders and edits it.
   **AND THE LINES KEEP THE ORDER'S OWN SEQUENCE, WHICH ON A LETTER ORDER IS THE
   WORD.** Sorting by name would turn HAPPY BIRTHDAY VINNY into
   A B D H H I I N N P P R T V Y Y Y — an anagram of the right donuts and
   useless to whoever lays them out. Fixture-pinned by asserting the letters
   join to `HAPPYBIRTHDAYVINNY`, and checked by breaking it (2 red).
   One consequence worth knowing: a credit line no longer cancels its sibling.
   Under the roll-up, +80 and −80 on one (item, cut) summed to zero and the
   whole thing vanished off the sheet; now the credit is dropped on its own and
   the 80 still get made.
   `canonicalCut` survives and its JOB CHANGED: it no longer decides what
   merges, only what the sheet SAYS, so three spellings of A are three lines
   spelled one way. Reverting to the raw cut is one line if that is ever wanted.
   Harness: 20 lines from #7769's 21, in order, the two Minis apart by their
   notes. **1,276 fixtures pass.**
   **Read `docs/special-orders-brief.md` before designing or touching anything
   here, and START AT ITS "Where a next session picks up" SECTION** — that is
   the handoff, and it carries the probes for everything this line claims, what
   4b and 4c each still need, and what test data is on the live database. Its
   CORRECTIONS block comes first: five measurements in the body are wrong,
   because the brief was designed from a `parseInt` reading of `OrderID`.
   **Shipped 2026-08-20/21, phase 4a — THE FRONT DOOR (migrations 057 + 058
   APPLIED, `submit-inquiry` DEPLOYED). *Probe, don't read this line.*** Decision 18: a public
   `/inquiry` form that creates a lead directly, replacing the Square web form
   whose entries a human retyped. Scoped to the form ALONE on Mark's call — the
   build-your-box picker (4b) and the paste-and-parse fallback (4c) are
   separate, because the Square form has no picker either and 4a already
   retires it.
   **THE RPC IS THE GATE AND THE FUNCTION IS THE DOOR**, which is
   `approve_quote_by_token` + `approve-quote` a second time and for the same
   reasons: the page posts once to `submit-inquiry`, which calls
   `create_inquiry` THROUGH THE ANON KEY — so the gate is the same SQL a direct
   caller hits, and the function can create nothing the page could not — and
   only then escalates to `service_role` to read the org's mail config and
   send. `create_inquiry` and `inquiry_shops` are the **third and fourth
   deliberate `anon` grants**, inverting 002's revoke rule in exactly the places
   the brief named.
   **IT NEVER RAISES, AND THAT IS A SECURITY PROPERTY.** 052's lesson: a
   function that errors on some inputs and answers quietly on others is a probe.
   Every refusal is a returned jsonb state. **And the answer is the SAME whether
   the email was already a customer, was new, or was throttled** — decision 18's
   central rule — which `inquiryStateMessage` carries into the UI by wording
   `received` and `created` identically. Broken on purpose in both places: in
   SQL the two answers diverge visibly, in TS a fixture goes red.
   **`create_inquiry` CANNOT CALL `next_special_order_number`** — 051 revokes it
   from `anon` by name and its body demands supervisor+, so it advances the
   sequence itself. Migration 014's footgun in a new costume, and the single
   easiest thing here to get wrong.
   **`lib/createSpecialOrder` COULD NOT BE THE THIRD DOOR**, which the brief's
   handoff had hoped: it takes the CALLER's client so RLS applies, and `anon`
   has no policy on the three tables. The lead's defaults are restated once in
   SQL and the duplication is argued in 057's header. 4c's staff-facing paste
   dialog still goes through it — that is the door the note meant.
   **`sendMail` RETURNS A PROVIDER ID, NOT AN RFC `Message-ID`** (`gmail 19f9…`
   is the message *resource* id), so storing it as decision 12's thread root
   produces something nothing will ever match **and the failure is silent**.
   `Mail` gained an optional **`messageId`** the caller generates, emits and
   stores; `newMessageId` takes the domain from the resolved sender. Rendered in
   Node against both providers: the header carries exactly our string, and with
   the field omitted **no header is emitted at all** — which is why redeploying
   the other three functions is hygiene rather than a requirement, even though
   `_shared` is compiled in at deploy.
   **AN ADDRESS IS NOT EVIDENCE OF DELIVERY** — measured over the three real
   Square submissions, two are PICKUPS carrying an address anyway and the third
   omits the field. Writing it to `delivery_address` unconditionally puts a
   customer's home address on a kitchen document for an order they collect
   themselves; checked by breaking it. All three samples are pickups, so **there
   is no delivery sample** for 4c's parser.
   Also: `customers.source` had no `'inquiry'` value where `special_orders.source`
   did (051 wrote the two checks differently), widened in 057;
   `locations.public_name` is nullable and falls back to `name`, because ours are
   internal ("Donut Friend 01 Highland Park") where Square's form said "Highland
   Park"; abuse is a honeypot decided IN THE GATE plus per-email and global
   hourly caps **counted off `special_orders` itself** (one partial index, no new
   table, no sweeper — the IP is recorded in `source_payload` as evidence, never
   as a key). The org comes from **`NEXT_PUBLIC_ORG_ID`**, a per-deployment
   constant exactly as `NEXT_PUBLIC_APP_URL` is, read on the SERVER so a missing
   value is a sentence rather than a form that fails on submit.
   **The page follows `/q/{token}`, NOT the parts table** — raw inputs, `h-12`,
   `text-[16px]` (the threshold below which iOS Safari zooms on focus). Its two
   `<select>`s are deliberate and noted in the file: that convention is about the
   DESK, and on a phone the platform's wheel picker beats a portalled panel. The
   DATE and TIME go the other way, to `ui/DateField` / `ui/TimeField` with a new
   **`variant="field"`** (`PickList`'s own prop name for the same dense-cell-vs-
   form-box problem), because those carry the fix for Safari painting TODAY into
   an empty date input — on a form whose date starts empty that means somebody
   submitting no date while believing they asked for today. **The rule is not
   "always ours" or "always native": a control carrying a hard-won bug fix is
   never re-implemented.**
   **WALKED END TO END 2026-08-21 against the live database**, through the real
   form. The lead is **#10013**: tax 0.09750 snapshotted from DF01,
   `date_initiated` the org's own day, `created_by` null, and
   **`delivery_address` null on a pickup that supplied an address** — the
   measured rule holding on real data. **The customer MATCHED rather than
   duplicating** (`trombino@mac.com` was already a FileMaker customer), and the
   answer was byte-identical to a create, which is the privacy rule proved on
   real rows. The confirmation sent and **`inbound_message_id` holds the exact
   Message-ID we generated**; a quote emailed afterwards stamped
   `quote_sent_at`, filed its PDF, minted a token, and **left
   `inbound_message_id` unchanged**, so it went out `In-Reply-To` the
   confirmation. The one leg no probe can settle is what the mailbox does with
   it.
   **Four tweaks the same day, all Mark's, after using it:**
   **(a) A NEW INQUIRY ARRIVES FLAGGED** (migration **058**, APPLIED) —
   `flag_reason = 'New Inquiry'`, because a lead that joins 8,330 others as an
   ordinary row is not "easily noticed" and `flag_reason` is what this module
   already has for "look at this one". **The to-do deliberately stays "Respond
   to Email/Call"** rather than the flag path's "Resolve Issue": the flag says
   LOOK AT THIS, the to-do says WHAT TO DO, and "Resolve Issue" describes
   nothing on a lead nobody has read. Known consequence and the intended arc —
   resolving clears both, and `suggestedTodo` then returns "Send Quote", which
   is the actual next step. **It is a separate migration rather than an edit to
   057** (055's rule: 057 is applied, and a file that no longer describes what
   was run is how the harness and production stop being the same database), so
   the function is reproduced in full and changed in exactly two places. The
   argument list is COPIED, not retyped — a changed one would create an
   OVERLOAD and leave 057's version live beside it, which is 033's
   `freeze_pay_period` lesson; the harness asserts `pg_proc` holds ONE row and
   that the grants survived `create or replace`.
   **(b) "Resolve the issue" IS BLACK WHILE FLAGGED** —
   **`PRIMARY_BUTTON_CLASS`**, a shared class rather than an inlined string
   (that file's own history: the red exception was shared while the rule it
   excepts was retyped, and three commands came out three heights). It is
   `DIALOG_COMMIT_CLASS`'s argument applied outside a dialog rather than a
   breach of the black-fill rule: a flagged record is in an abnormal state with
   exactly ONE way out, so this is a commit standing beside no peers. **Only
   ever right CONDITIONALLY** — unflagged, the same slot holds "Flag an issue",
   an ordinary command, and it stays white.
   **(c) THE NOTE FIELDS WEAR BOUNDING BOXES** — `InlineValue`'s new `boxed`,
   which swaps the dotted underline for a border and a `min-h`. The underline
   is the quietest possible "editable" and that is right for a value in a dense
   `dl`, where the LABEL beside it already bounds the field; a column of five
   multiline notes has no such structure, an empty one is a single blank line,
   and a dotted rule under a wrapped paragraph marks only its LAST line — so
   five notes read as five headings with loose text under them. **The SIZER
   wears it too**, or the field jumps the moment you click in, which is the
   same reason the underline was on the sizer in the first place; and the
   read-only branch keeps the box, or the tab looks broken for anyone below
   purchaser+.
   **(d) The interest vocabulary lost "Donut Cake" and "Vegan / Gluten-free".**
   **Shipped 2026-08-21 — THE SETTINGS ARE REACHABLE AT LAST** (Mark: "the
   display names for the shops should be editable on the locations detail page.
   Same with all the email stuff for special orders like what the confirmation
   email says. The user needs a way to set these things"). Design rule 2 had
   always said the business's own words live in `orgs.settings` and never in
   code, and every key did — but the only way to change one was a hand-written
   UPDATE in the SQL editor. **A settings key nobody can reach is a literal with
   extra steps**, which is the rule being honoured rather than merely stated.
   **`/settings` is a real screen now**, replacing the placeholder that had said
   since the skeleton "this is the slot for the screen that will edit them
   properly". It edits `orgs.settings` through `InlineValue`'s `jsonColumn` /
   `jsonPath` — the `locations.address` idiom — in five blocks: the six email
   templates, what the inquiry form says, what the documents say (terms,
   invoice footer, `document_phone`), the timing numbers (rush terms, attention
   thresholds, horizon, inquiry caps), and a READ-ONLY statement of the mailbox.
   **EMPTY MEANS "USE THE DEFAULT", which is why each box's PLACEHOLDER IS the
   default** — `setJsonPath` DELETES the key when a cell is cleared, so clearing
   a template restores the built-in wording rather than sending an empty subject
   line, and the placeholder is also how somebody reads what a message currently
   says before deciding to replace it.
   **THE MAILBOX IS STATED, NEVER OFFERED.** `email_provider` is plumbing: its
   `secret_ref` names an edge secret holding an OAuth refresh token, and its
   `from` must be an address that credential may send as. **Gmail does not
   refuse a `From` it is not authorised for — it silently REWRITES it** — so an
   editable field here would not fail on a typo, it would quietly start signing
   the shop's quotes as somebody else. The block says what is in force and
   points at `docs/po-email-setup.md`.
   **Owner/admin only**, because 001's `org_update` names that pair; below it
   the screen renders READ-ONLY rather than offering a write RLS would accept,
   change zero rows and return no error. Every value is still SHOWN — knowing
   what the shop's quote says is not manager-only, changing it is.
   **THE CONFIRMATION TEMPLATE MOVED TO `special_orders.email.inquiry`**, beside
   the other five, from a key of its own (`inquiry_email`). One editor should
   cover every message the module sends, and a special case is a message
   somebody has to be told about separately. Its default is now MIRRORED in
   `DEFAULT_TEMPLATES` so the screen can show it — the Deno function still holds
   the copy that is actually sent, the same `web/`-boundary duplication
   `send-special-order-email` makes for `STAGE_COLUMN`, flagged at both ends.
   **`submit-inquiry` was REDEPLOYED for the new key** (v2, 2026-08-21) — v1
   looked for the old one, which nobody ever set, so both paths fell back to the
   same built-in text and nothing broke in between.
   **`locations.public_name` is editable on the location record**, in the
   identity `dl` between Code and Kind, with the location's own `name` as the
   PLACEHOLDER — so the cell always says what a customer would see right now,
   whether or not anybody has set it. Mark filled DF01 and DF02 the same day
   ("Highland Park", "DTLA"), and the inquiry form's shop list reads them.
   Verified against the live database and **left byte-identical**: a template
   written through the screen landed at exactly
   `special_orders.email.inquiry.subject`, creating both intermediate objects,
   with **zero drift** in payroll, po_email, billing, timezone or
   email_provider — which is the thing to check whenever a cell writes a whole
   jsonb document, since `setJsonPath` is a read-modify-write over all of it.
   **All 57 migrations replay on the Docker harness and every rule was checked
   by BREAKING it** (see 057's own tail block): as a real `anon`, nine different
   malformed submissions all return states and none raises; the real Victoria Fay
   submission lands as a lead with the tax snapshotted and two log rows; a known
   and an unknown email answer identically; the caps stop the fourth submission;
   three punctuations of one phone number are one customer; an inactive, virtual
   or foreign shop is dropped rather than refused; and with 14 orders really
   present `anon` sees 0, a direct insert is refused by RLS, and
   `next_special_order_number` is permission-denied. **1068 fixtures pass**, 28
   new.
   **Migration 052 is APPLIED and all three edge functions are DEPLOYED**
   (Mark applied 052, 2026-08-17; the deploy was verified the same day).
   *Probe, don't read this line.* For 052:
   `select column_name from information_schema.columns where table_name =
   'special_order_quote_tokens' and column_name = 'document_snapshot'` (1 row),
   and `select public.quote_by_token('nope-nope-nope-nope1')`, which must
   answer `{"state": "unknown"}` rather than raising.
   For the functions, POST an EMPTY body with the anon key — each refuses by
   name from its first statement, which proves the code ran AND that the
   `_shared/email.ts` import resolved:
   `send-special-order-email` → 400 "missing order_id, kind, to, subject,
   pdf_base64 or filename"; `approve-quote` → 400 "missing token or name";
   `send-po-email` → 400 "missing po_id, …".
   Verified deeper the same day: `approve-quote` with a bogus token returns
   **`{"state":"unknown"}`** and with an empty name **`{"state":"name_required"}`**
   — so the gate really is the SQL, reached through the anon key, live; and
   `send-special-order-email` answers **401 "not signed in"** to an anon
   caller and names an unknown document kind at 400.
   **THE specialorders@ CREDENTIAL IS SET UP** (Mark, 2026-08-19, Path A of
   `docs/po-email-setup.md` — its own OAuth refresh token, secret
   `EMAIL_CREDS_SPECIALORDERS`, `orgs.settings.special_orders.email_provider`
   pointing at it). Probe with
   `select settings->'special_orders'->'email_provider' from orgs` — expect
   `kind: gmail`, `secret_ref: SPECIALORDERS`, and a `from` naming
   specialorders@.
   **`special_orders.reply_to` and `document_phone` are deliberately UNSET.**
   The masthead falls back to `email_provider.reply_to` for the address (so a
   configured mailbox names itself — see the 2026-08-18 fix), and to
   `billing.phone` for the number. That means the documents print
   `(213) 908-2743` where FileMaker's print `213 995 6191`. Setting
   `document_phone` is a one-line SQL in the setup doc and Mark has not asked
   for it; do not "fix" it unprompted.
   **`NEXT_PUBLIC_APP_URL` is what the approval link is built on**
   (`https://restaurantfriend.vercel.app`, in `web/.env.local` and in Vercel).
   Without it a quote composed on a dev server carries a `localhost` link that
   works for nobody — the compose card refuses to open rather than let that
   happen, and the send re-checks the link's origin against the `APP_URL`
   secret. **Next inlines it at BUILD time, so a new value needs a dev-server
   restart and a redeploy**, not just a page reload.
   **Migration 051 is APPLIED and LOADED (Mark, 2026-08-17)** — 5,874
   customers · 8,330 orders · 47,827 lines · 6,457 payments · 106,471 log
   entries. *Probe, don't read this line.* Sanity: `select count(*) from
   special_orders` (8,330), `… where standing_order_id is not null` (**0** —
   the migration materializes nothing, decision 13), and `select
   settings->'special_orders'->>'horizon_days' from orgs` (14).
   **VERIFIED IN THE BROWSER against the real data the same day**, which is
   where four bugs were found that typecheck, lint and 943 fixtures all
   passed: see (g). The headline result is that **order 9885 derives
   $147.40 / $14.37 / $161.77 — matching FileMaker's own sent quote PDF to the
   cent**, with no stored total anywhere. That is decision 6 proved against a
   document a customer received.
   It was also HARNESS-VERIFIED before it was applied: all 51 migrations apply on the Docker stub; as real
   authenticated roles a supervisor reads 8,330 orders / 47,827 lines / 6,457
   payments / 5,874 customers while **a staffer reads 0 of each and an UPDATE
   changes 0 rows with NO error**; `anon` cannot execute
   `next_special_order_number` and a staffer is refused by name from inside it;
   the storage policies pass 018's own three tests. Every constraint was checked
   by breaking it, including that **a CANCELLED wholesale day still blocks
   re-creation**. **The whole real export was then replayed through the real
   constraints, and that is what found the one real bug** — see (f) below.
   Also shipped: the
   transform/load pair, `lib/specialOrders.ts` + 56 fixtures, `/special-orders`
   + its record, and `/customers` + its record. See the brief's build-phase list
   for exactly what each contains.
   **THE FIVE THINGS TO KNOW BEFORE TOUCHING ANY OF IT:**
   **(a) `special_orders.number` IS TEXT.** `2899-01`, `3932 cont.`, `5689a`,
   `5542b`, `7220a` are real FileMaker order numbers a human suffixed to split a
   job; an integer column rounds every one into a collision with its unsuffixed
   sibling. Over the raw strings exactly ONE number repeats — `6002`, twice, and
   they are DIFFERENT ORDERS — so both migrate and `legacy_seq` records the
   collision (028's `source_row_key` lesson, on the one row that needs it).
   **(b) THE MONEY HAS NO COLUMN AND MUST NEVER GET ONE.** There is no subtotal,
   tax, total or balance on `special_orders`; `orderTotals` derives all of them
   from the lines, the payments and six stored INPUTS on every read. FileMaker
   stored them TWICE, by era (`Order_Subtotal` and `Order_Subtotal2`), which is
   how they drifted — and yet **only 50 of its 8,330 orders now fail to
   reproduce their own stored subtotal from their own lines**, which is the
   measurement that says the model is right. Two arithmetic decisions inside it
   a rewrite could plausibly flip, both fixture-pinned: **the discount comes off
   BEFORE tax, proportionally across the taxable and non-taxable parts** (taxing
   the undiscounted amount charges sales tax on money nobody paid), and
   **delivery and rush are NOT taxed** (the real 9885 invoice computes tax on
   the item subtotal alone). The immutable copy of a quote is the PDF that was
   sent, filed as an attachment — decision 17's whole mechanism.
   **(c) `status` IS NULL EXACTLY WHEN `kind` IS NOT `order`** — the brief's
   open question 2, answered as a BICONDITIONAL check rather than a default. So
   "does this record have a status" and "is this record an order" are the SAME
   question and the app cannot get two answers. A template with status `lead`
   would be a claim about a workflow it is not in, and every list filter would
   have to know to ignore it. Consequence: the record screen shows the status
   picker only for `kind = 'order'` — offering it otherwise offers a write a
   CHECK refuses, which is the one refusal `InlineValue` cannot explain.
   **(d) A `Misc*` LINE IS MONEY, NOT PRODUCTION, and an UNTYPED line is
   PRODUCTION.** `isProductionLine` is prefix-insensitive (the data holds `Misc`
   495 times and `Misc- Cupcake liners` once) and the fallback direction is
   load-bearing: 569 real lines carry no type, they are ordinary donuts, and
   treating an unclassified line as money would silently drop it off the kitchen
   sheet. `unschedulableLines` names decision 9's blockers — a production line
   with no `production_item_id` — because `production_schedule_items.item_id` is
   NOT NULL and must stay so.
   **(e) `menuItemKey_n` IS A PRODUCTION ITEM ID, checked rather than assumed.**
   The brief expected FMP's retired MenuItems catalog; instead 20,518 of 20,561
   keyed lines resolve, and over those the line's donut name agrees with the
   item's on 19,482 while the SIZE agrees on 19,497 of 19,520. The 1,015
   name disagreements are the feature working — "DIY", "Custom", and a product
   renamed from "(x9)" to "(x12)" — which is decision 5's customized copy. So
   **twelve years of history carries `production_item_id` and is schedulable**,
   which decision 9 assumed only new lines would be.
   Two smaller things worth not rediscovering: **`Notes_Invoice` is boilerplate**
   ("We appreciate your business!" on 8,052 of 8,060 rows) and lives in
   `orgs.settings.special_orders.invoice_footer`, not on eight thousand orders;
   and **`todo` is empty on 8,233 of 8,334 rows** and its real values include
   "OH HOLD" and "No need to print *page 2*", so decision 4's `allowNew` is
   load-bearing and this column must never become a check constraint.
   **(f) THERE IS NO `check (qty >= 0)` ON A LINE, and putting one back breaks
   the load.** It was there, and replaying the real export on the harness failed
   partway through 47,827 inserts: three lines carry a NEGATIVE quantity and
   they name themselves — `short s'morrisseys` (-80), `short (dropped bin)`
   (-30), `short donuts (quality issues)` (-26). That is how this shop credits a
   customer for what it failed to deliver, and two of the three are recent. It
   was also incoherent with the column beside it, since `unit_price` has no
   check and six real lines use a negative one ("Tasting Discount",
   "Wedding Sampler Discount", -$248.50) — the same idea expressible one way and
   refused the other. 024's lesson, found the same way: a statement true about
   finished data is still wrong as a constraint.
   **(g) FOUR BUGS THAT ONLY RENDERING FOUND**, all fixed, and each one a
   class worth knowing:
   · **A controlled `DataTable` IGNORES `defaultSort`** (`sort = controlled ?
   controlledSort ?? null : …`), and a null controlled sort renders rows as
   given — so the work queue opened on the server's `event_date DESC` with
   December at the top and TODAY at the bottom. A list that owns its sort needs
   a `NATURAL_SORT` it passes down; the `sort` STATE stays null so the URL
   keeps one canonical address.
   · **A `FilterMenus` dimension with a `defaultValue` needs a real token for
   "no filter"** — `lib/filterMenus` says so and `/recipes` writes `?tier=all`.
   Without it "All orders" wrote no parameter, so a round trip silently put you
   back on Upcoming. Known cost: the menu now shows two entries reading "All
   orders", the bar's own and the real token.
   · **A `time` column reads back as `10:00:00`**, and the list formatted it
   while the record didn't. `format` is a FUNCTION, so a server component
   cannot pass it — hence `specialOrders/TimeCell`, a client cell.
   · **The customer record counted STANDING ORDERS as unpaid.** A recurrence
   carries lines and no payments, so it always derives a balance: the record
   claimed Cafe Knotted owed $1,738.50 while the list, which does check
   `kind`, said nothing was owed. Two screens disagreeing about one customer's
   money is the tell.
   And a measuring trap: **check the label SPAN, not the button around it** —
   a button sizes to its own content and can never report an overflow, which is
   how two clipped column headers survived a check that said everything fit.
   **PHASE 3 IS DONE — the documents, the email and the public approval page,
   LIVE AND WALKED END TO END** (2026-08-19/20). 052 applied, all three
   functions deployed, the specialorders@ credential set up, and the whole loop
   exercised against real customers by Mark. Nothing here is outstanding.
   Five documents from three renderers
   (`components/specialOrders/pdf/SpecialOrderPdfs.tsx`): quote · invoice ·
   receipt are ONE layout at three moments, the kitchen order is its own
   (no money at all, grouped by SIZE CLASS, the customized name over the full
   taxonomy), and the statement is decision 21's. `SignedQuotePdf` is an
   ADAPTER over the first, not a fourth renderer — the artifact a customer
   signed has to BE the paper they read.
   **VERIFIED BY RENDERING against FileMaker's own four PDFs for order 9885**,
   in Node over the live rows (the recipe-sheet pattern, which the brief made
   this phase's acceptance test). The money reproduces to the cent — $147.40 /
   $14.37 / $161.77 — and the render found FOUR bugs a code review would not
   have:
   the transform was **eating the letter-cake notes** (`text()` stripped a
   wrapping pair of quotes, written for `"DeliverLA"`; the note on a letter
   order IS `"W"`) — fixed, and `migration/backfill-special-order-notes.mjs`
   HAS RUN, restoring **4,617 line notes and 384 orders**, idempotent;
   the masthead **printed the date twice**, because Mark's titles routinely end
   with it, which is why FileMaker prints the title alone there;
   **@react-pdf hyphenates by default**, breaking a customer's address into
   `alexlan-dayan@gmail.com` (a no-op callback is registered at module scope —
   it is GLOBAL to the renderer, so per-document would be a second place to
   forget); and a **`fixed` table header repeats onto a page holding only the
   totals**, so the financial documents' header is not fixed while the kitchen
   sheet's is.
   Two departures from the reference, both deliberate: the quote's terms and
   signature print AFTER the totals rather than at the foot of page one
   (nobody signs a figure they have not reached), and the reference invoice's
   **TOTAL DUE $0.00 on an unpaid $161.77 quote is wrong** — that is the
   stored-total drift decision 6 exists to end, and ours derives $161.77.
   **THE PROVIDER LAYER MOVED TO `supabase/functions/_shared/email.ts`**, which
   is the change most likely to bite: `_shared` is compiled into each function
   at DEPLOY time, so **`send-po-email` must be redeployed too** or it keeps
   running the old copy (harmless, but it never gets the threading headers).
   `send-special-order-email` sends **as specialorders@** — decision 12, and
   the reason it needs its own credential is that **Gmail does not refuse a
   `From` it is not authorized for, it silently REWRITES it**, so the send
   looks like it worked and the reply goes to info@. Resolution is
   org-module → org → app default with **no location tier**: a PO belongs to a
   shop, a customer's quote is the org's letter.
   The send does FOUR bookkeeping writes after the mail is out — stage date,
   log entry, a filed copy of what was sent, and binding decision 17's token —
   and **none of them may turn a sent email into a failure**; they come back as
   warnings on a 200, or somebody sends the quote twice.
   **DECISION 17'S TOKEN IS MINTED WHEN THE COMPOSE CARD OPENS, WITHOUT A
   SNAPSHOT**, so the link in the draft body is a real URL the human can read
   and edit — and a compose that is CANCELLED leaves a token that shows
   nothing, because `quote_by_token` reads a snapshot-less row as `unknown`.
   The snapshot is written BEFORE the send, not after: a live link nobody has
   been given is harmless, where a link the customer HAS that says the quote
   does not exist is not.
   **Migration 052 adds `document_snapshot` and the two anon RPCs.** The
   snapshot is a COLUMN because money is derived live, so the order can change
   after a quote goes out — and because a definer function cannot mint a
   signed URL for the PDF in the private bucket. What makes the public route
   sound is not the entropy, it is what the token can REACH: `quote_by_token`
   reads ONE row of ONE table and touches neither `special_orders` nor
   `customers`; `approve_quote_by_token` writes the approval, one date and one
   log row. Both are granted to `anon` DELIBERATELY, inverting 002's revoke
   rule in exactly two places. Neither ever RAISES on a bad token — an error
   where an empty answer belongs is how you let somebody probe which tokens
   exist.
   `/q/{token}` is exempt in `proxy.ts` (verified signed out: 200, where
   `/special-orders` 307s to /login). **Reading is safe and APPROVING is the
   act** — the opposite of `/welcome`, whose token is spent by verification and
   must therefore never be touched on load. The signed PDF is rendered in the
   CUSTOMER's browser and posted to `approve-quote`, which is the only place it
   can be: @react-pdf needs a DOM and the customer cannot write to a private
   bucket. A render failure does NOT block the approval.
   `approve-quote` is the one function here with no signed-in caller. Its gate
   is the RPC, called with the ANON key so the check lives in SQL and it can
   approve nothing the page could not; only then does it use `service_role`,
   and every write is scoped to an `order_id` that came back FROM the check
   rather than from the request body.
   The compose card is a PICKER PLUS TWO VERBS (Document ▾ · Preview ·
   Download · Email…), not FileMaker's nine cells — the question is "which
   document", then "look at it" or "send it".
   Also shipped: the **attachments card** (decision 14 — pics and documents
   merged, `signed_quote`/`picture`/`document` pickable while
   `quote_document`/`invoice_document` are only ever produced by the app, so
   nobody can file a document as having been sent when it wasn't), which
   OFFERS the `quote_returned` stamp rather than forcing it; and the
   **statement** (decision 21) on the customer record, defaulting to LAST WEEK
   Monday–Sunday — "last week", not "the last seven days", because two
   consecutive statements must neither overlap nor leave a day out.
   **967 fixtures pass**, 24 new, each rule checked by breaking it — and the
   break-check earned its keep: `usDate` written through `new Date()` really
   does print **8/15** for 8/16 west of Greenwich, which on a quote is
   somebody's wedding on the wrong day.

   **(j) THE CREATE PATH HAD THREE HOLES, and the one that surfaced was the
   one a second COLLEAGUE opened** (Mark, 2026-08-18). `NewSpecialOrder`
   resolved the org with `from("org_members").select("org_id").maybeSingle()`
   and NO filter — but 001's `members_read` policy shows you every member of
   your org, so that returns one row per member. Correct with one member,
   "JSON object requested, multiple (or no) rows returned" with three. **A
   create that only ever ran while the org had one person is a create nobody
   has tested**, which is design rule 1's lesson in a second costume. Swept:
   this was the only unfiltered `.maybeSingle()` on that table; every other
   caller either filters by `user_id` or wants the whole list.
   Fixing it surfaced two more, both invisible until then because the crash
   came first:
   **the pickup shop was never asked for** — the form offered only the KITCHEN,
   so decision 8's other half was null and the quote printed no LOCATION while
   the Items tab priced at the org grid rather than the selling shop;
   and **`tax_rate` was never written by anything**. 051 calls it "snapshotted
   from the pickup shop, editable" and every reference in `web/src` was a
   SELECT, so an order created in the app derived ZERO TAX on a document a
   customer pays from. Measured before fixing: **0 app-created orders exist**,
   so nothing was corrupted — the crash had been preventing the very rows that
   would have carried the bug.
   All three are fixed in ONE place, `lib/createSpecialOrder.ts`, because there
   are TWO doors — the list's New special order and the customer record's New
   order for them — and each had a different subset of the truth, which is how
   this survived. **Pickup defaults to the shop you are standing in and the
   kitchen deliberately does not**: an order taken at DF01 is usually collected
   there, while which kitchen bakes it is decided later. The tax rate comes
   from the PICKUP shop because sales tax is charged where the goods change
   hands, and a null rate stays NULL rather than being defaulted to a number
   invented in code — the record's own Tax rate cell is right there.

   **WALKED ON REAL DATA, 2026-08-19/20, and the residue is the proof.** Order
   **#9877** carries three quote tokens and the whole of decision 17's design
   showing through:
   · **two sends succeeded** and the log names both by provider id
     ("Quote emailed to trombino@mac.com · gmail 1a01…"), each filing its own
     `quote_document`;
   · **the earlier tokens are SUPERSEDED** and only the newest was approvable —
     which is the rule that stops a customer signing a price you have revised;
   · **the approval came through the public page**: `approved_name`
     "mark trombino", `quote_returned_at` stamped by the RPC, and a
     `signed_quote` PDF filed — rendered in the CUSTOMER's browser and uploaded
     by `approve-quote`, which is the one path that cannot be tested any other
     way.
   · **And the FIRST token has a snapshot but no PDF and no log entry** — that
     is the failed send from the credential bug, behaving exactly as designed:
     the snapshot is written BEFORE the send, so a send that throws leaves a
     live link NOBODY HAS BEEN GIVEN (no email went out), and the next send
     superseded it. If that ordering is ever "tidied up" to write the snapshot
     after the send, the same failure instead leaves a link the customer HOLDS
     saying the quote does not exist.
   **Deliberately left in place**: those 4 tokens, 3 attachments and order
   #9877's stage dates are Mark's real test and the evidence above. The only
   app-created order is **#10000** ("test order"). Everything Claude created
   while verifying was deleted.

   **(n) THE ORDER STARTS KNOWING FOUR THINGS IT USED TO HAVE TO BE TOLD, and
   the ITEM stopped being read-only** (Mark, 2026-08-19, four notes in one).
   **A CUSTOMER'S DETAILS BECOME THE ORDER'S DAY-OF CONTACT.** They are two
   different facts — `customers` is who the order BELONGS TO, `contact_*` is
   who to ring on the day, which on a corporate order is whoever is running the
   party and is why (m) stopped asking for it — and they are the same fact nine
   times out of ten. Seeded once in `createSpecialOrder`, per FIELD ("if it
   exists"), never slaved: editing the customer next month must not rewrite who
   to call about an order already quoted. Both doors get it because the read
   lives in the shared creator, which is what that module exists for — the
   customer record has the row on screen and the list's picker has only a
   label. `contactNameFor` leads with the PERSON where `customerLabel` leads
   with the company: "Cafe Knotted (Jane Doe)" is not somebody you ask for on
   the phone. **`date_initiated` IS WRITTEN AT LAST** — the date the quote's
   signature band prints and the head of the completion dates, and nothing had
   ever set it, so every app-made order carried a blank where all 8,330
   migrated ones carry FileMaker's `Date_Created`. It takes the ORG's calendar
   day (`lib/today`, passed in — both callers already held it), and the live
   test proves why: a real create at 04:16 UTC wrote **2026-08-19** while
   `created_at` says 2026-08-20, so a browser clock or a UTC host would have
   dated it tomorrow.
   **THE ADD-ITEM PANEL'S `Done` IS BLACK** ("a real black button") — the
   panel-commit exception rather than a breach of it, the receiving screen's
   `Complete` argument: the chooser produces ONE outcome and Done is the only
   way out of it, so it is a commit standing beside no peers. It had been an
   underlined phrase, which gave the control that closes the thing less weight
   than the Add button on every row.
   **THE FIVE TAXONOMY FIELDS ARE EDITABLE** ("We need to be able to edit the
   fields of an item after it has been added"). Donut · type · cut · finish ·
   size were plain text, so the fields that decide what the KITCHEN DOCUMENT
   says were the only ones on the row nobody could correct — and they are the
   likeliest to need it, arriving as a snapshot of a menu item that is only
   approximately the thing being ordered. Same line, same `·` separators, each
   a `PickList` over the live menu's own distinct values with `allowNew`.
   **THE LETTER IS THE CUT** ("If the item is a letter donut, the app should
   allow the user to select the cut that represents the actual letter"), and
   that is a measurement: FileMaker put the character IN the cut, so of the
   9,926 migrated letter lines 8,991 read `Letter - "A"` — the canonical
   spelling `letterCut` writes, against `Letter "A"` and `Letter. "A"`, which
   `cutLetter` reads but never writes. So an option's VALUE is the composed cut
   and choosing the letter IS choosing the cut; nothing is composed at write
   time. The character set is the real one — all 26 letters, all 10 digits, and
   `<3` (277 lines), `!` (160), `+`, `&`, `?`, `-`; rarer ones (`OP`, `AB`, one
   line each) are why `allowNew` stays. **The letter group appears ONLY on a
   letter line**, where it LEADS (it is what you opened the list for) and the
   letter-family subtypes come out of the cuts beneath it, or the same donut is
   offered twice under two spellings. A BARE `Letter` IS A REAL STATE, never
   inferred — 935 lines are an order for letters whose word nobody has settled
   — so it stays pickable and the row says "(no letter yet)" in the mark
   colour. A chosen letter renders as the character alone under a static
   "Letter", because `Letter - "D"` in a row of five values is four words of
   packaging around the one that matters. `lib/specialOrderLines`, 21 fixtures,
   each rule checked by breaking it. Verified against real order **#7769**,
   which spells HAPPY BIRTHDAY VINNY: 21 lines, every character ticked in its
   own picker, and the order left as found.
   **(p) TWO LABELS AND A DEFAULT** (Mark, 2026-08-19). "What it is" is
   **Order name** and "How it leaves" is **Pickup / delivery** — both were
   descriptions of a field rather than names for one, which reads fine once and
   badly every day after. And **`taken_by` seeds from whoever creates the
   order** ("the name of the employee who started/initiated the order"), through
   `createSpecialOrder` so both doors agree. It is a SNAPSHOT OF A NAME and not
   a link to a user, which is the column this schema already has: FileMaker's
   holds "Traci", and 8,330 migrated orders name people who mostly no longer
   work here. It stays free text and editable — the order taken over the phone
   by somebody who then hands it to you is a real thing. Verified live: a real
   create wrote `taken_by: "Mark"` where the order made an hour earlier carries
   null.

   **(q) THE ORDER'S HISTORY WRITES ITSELF, AND "TAKEN BY" IS A LINK
   (migrations 053 + 054, BOTH NEED APPLYING).** Mark, 2026-08-19: "no edits I
   make to my test order are getting logged as events in the history section. Is
   that still to come?" — and it was never built. `special_order_events` had
   four writers and all four were ACTS on a screen (a document emailed,
   paperwork filed, an order flagged, a note); nothing watched the RECORD, so
   changing an event date, a price or a quantity left no trace.
   **FILEMAKER LOGGED FIELD EDITS AND WE DID NOT** — measured over its own
   106,465 entries, more than half the top shapes are column changes: "Order
   Type set to Quote" 8,045 · "Order To Do cleared" 4,792 · "Order Taken By
   changed to Traci" 3,457 · "Changed Event Date to …" 1,434 · "Delivery Charge
   changed to …" 1,262. So this is a missing half rather than a new idea. What
   IS new is **the lines and the payments**, which FMP never logged and Mark
   asked for ("adding/editing/removing items was absent from FMP and would be
   nice to have").
   **IT IS A TRIGGER**, which is design rule 6's own words for the catalog
   ("logged automatically by DB triggers — don't log in app code") and is here
   because there are already four ways an order changes — inline cells, two edge
   functions, `approve_quote_by_token` — so app-side logging has to be
   remembered in each, and the day it is forgotten looks exactly like the bug
   reported.
   Four decisions inside it, each of which the obvious version gets wrong.
   **ONE ENTRY PER STATEMENT, not per column**, so a three-column edit is one
   sentence — which also settles double-entry by construction. **`sort` IS NOT
   WATCHED**, and that is the omission that would flood the log: one drag
   renumbers the WHOLE list, 21 rows on a real order. **NOR ARE THE STAGE
   DATES**, which are set by acts that already write their own entry, so
   watching them would print each send twice. And **A UUID IS RESOLVED** —
   locations to their code, the customer and the employee to a name.
   **IT IS `security definer`, WHICH IS 001's ANSWER TOO** (`log_price_change`
   and its three siblings). Written plain first, and the harness said no twice:
   the writer calls `auth.uid()`, and the renderer reads `employees`, which 020
   gates to owner/admin — so a SUPERVISOR's edit would have logged "a record
   that no longer exists" where the taker's name belongs. What a definer opens
   is a DIRECT call, so **execute is revoked from `authenticated` rather than
   granted**; a trigger's permission is checked when it is created, not when it
   fires. Verified: `anon` AND `authenticated` are both refused the writer.
   Consequence that landed in the same commit: `OrderActions` stopped writing
   "Order cancelled", "Flagged: …" and "Issue resolved", each of which the
   trigger now says with more in it. Its `log()` helper is gone entirely — the
   one entry left is `Duplicated from order N`, a fact with no column anywhere.
   **AND `taken_by` IS A LINK (053).** `taken_by_employee_id` references
   `employees`, `on delete set null` (023 lets an owner delete a typo, and an
   order must not go with them). The roster comes from
   **`special_order_takers`**, a definer returning id and name only — 044's
   `production_operators` applied a second time, and a SECOND narrow function
   rather than a general one because 044 says why in as many words. It differs
   in being scoped by ORG, not location: whoever answered the phone is not a
   fact about a shop.
   **HISTORY IS DELIBERATELY NOT BACKFILLED, and the check is why.** A first
   pass said 98.7% of the 7,944 legacy names "resolve to an employee"; that was
   first-match-wins over 445 people. Checked properly, **2,386 (30%) match MORE
   THAN ONE** — mark → two, adam → three, amanda → five, sarah → four. A
   backfill would have attributed 558 orders to whichever Adam sorted first and
   said nothing about it. So the text column stays, the link is null on every
   migrated row, and the cell renders whichever it has — a link where we know,
   plain text where we only roughly do.
   **053 AND 054 ARE APPLIED** (Mark, 2026-08-20). *Probe, don't read this
   line*: `select taken_by_employee_id from special_orders limit 1` (present),
   and `select public.special_order_takers('00000000-0000-0000-0000-000000000000')`,
   which answers **"Not your organisation"** to a service_role script — that is
   migration 014's footgun and is what proves the function exists AND that its
   guard runs. The triggers only show themselves by FIRING, so look for an entry
   no app code writes: any message beginning "Order started" or containing
   "changed from".
   **055 IS APPLIED** (Mark, 2026-08-20) and the whole chain was walked live the
   same day: a real create through "New order for them" logged **"Order started
   as a lead"**, picking from the roster set the link, cleared the text and
   logged it as one entry, and the Notes tab's History rendered both with author
   and date. The order was then deleted, leaving 8,330.
   **055 adds the entry for the order EXISTING.** 054 watched
   UPDATE only, so a brand-new order had an empty history until somebody edited
   it — which reads as the logging not working rather than as nothing having
   happened yet. FMP wrote one ("Order started by tracit", 3,482 times).
   **It is a separate migration rather than an edit to 054, and that is the rule
   worth keeping**: 054 is applied, and once a migration has run it is history —
   a file that no longer describes what was run is how the harness and
   production quietly stop being the same database. 054 IS rerunnable, so
   re-pasting it would have worked; the ledger is the reason not to.
   The trigger has to be RECREATED, not just the function: `create or replace`
   on a function does not widen the events its trigger fires on.
   **056 IS APPLIED** (Mark, 2026-08-20) and the whole log was walked live
   afterwards on a throwaway order, one path at a time: create → "Order started
   as a lead"; pick from the roster → **"Taken by set to Mark Trombino"**, one
   line, which is 056 working; a title edit → "Order name changed from … to …";
   add a line → "Added 12 × Angry Samoa"; edit its quantity → "Angry Samoa —
   quantity changed from 12.00 to 24.00"; remove it → "Removed 24 × Angry
   Samoa". Order deleted afterwards, leaving 8,330 and 47,819 lines.
   Known cosmetic residue, NOT fixed: a numeric column renders through
   `to_jsonb`, so a quantity reads **"12.00"** rather than "12". Trimming
   trailing zeros generally would turn money into "5.1", which is worse, so the
   fix is per-column in `special_order_value_label` and is a migration nobody
   needs today.
   **056 makes "Taken by" report as ONE field.** Found by using
   it minutes after 055 went in: picking somebody from the roster writes both
   halves in one statement — the link set, the superseded text cleared — and
   both carry the label "Taken by", so the entry came out **"Taken by cleared
   (was Mark); Taken by set to Mark Trombino"**. Every word true, and it reads
   like a glitch on the commonest edit this field will ever see. The text half
   is suppressed WHEN THE LINK MOVED IN THE SAME STATEMENT and only then —
   editing the legacy text on one of the 7,944 orders that has no link still
   logs "Taken by changed from Traci to Levi", which is the case where that text
   IS the answer. Both pinned on the harness. Nothing but the function changes;
   055's trigger already fires on insert and update.
   Known gap: **the CREATE still seeds only the text.** Resolving the signed-in
   member to their employee row needs `employees.user_id`, which a supervisor
   cannot read — a third definer, not built. Pick the person on the record.
   **057 AND 058 ARE APPLIED** (Mark, 2026-08-21) — the inquiry form and its
   auto-flag. *Probe, don't read this line*, and there are two that matter.
   `select public.create_inquiry(null, 'A Name')` must return
   `{"ok": false, "state": "unknown_org"}` — an ANSWER, not an error, which is
   the property the whole public surface rests on; and
   `select count(*) from pg_proc where proname = 'create_inquiry'` must return
   **ONE**, because two would mean 058's argument list drifted from 057's and
   both versions are live (033's `freeze_pay_period` trap). Also
   `select public.inquiry_shops(null)` → `[]`, and `locations.public_name`
   selects, with DF01/DF02 reading "Highland Park" / "DTLA".
   **`submit-inquiry` is DEPLOYED at v2** — v1 read the confirmation template
   from `special_orders.inquiry_email`, v2 from `special_orders.email.inquiry`
   beside the other five, which is what `/settings` edits. `send-po-email`,
   `send-special-order-email` and `approve-quote` still run the pre-`messageId`
   `_shared/email.ts` (last deployed 2026-08-19) and that is FINE, verified
   rather than assumed: the field is optional and none of them passes it, so no
   `Message-ID` header is emitted and Resend's `headers` object stays
   `undefined`, exactly as before.

   **059 IS APPLIED** (Mark, 2026-08-21 — purchase requests). *Probe, don't read
   this line; it has been wrong in both directions for four different
   migrations.* Three probes, because it does three distinguishable things:
   `select column_name from information_schema.columns where table_name =
   'purchase_requests' and column_name in ('priority','resolution_note',
   'inventory_item_id','resolved_at','dismiss_reason')` — expect the first four
   and NOT `dismiss_reason`; `select polname from pg_policy where polrelid =
   'public.purchase_requests'::regclass` — **four** rows, the new one being
   `preq_author_update`; and `select conname from pg_constraint where conrelid =
   'public.purchase_requests'::regclass and contype = 'c'` — includes
   `purchase_requests_reason_when_dismissed`.
   It had to be applied BEFORE deploying, which is the opposite of 012's order:
   the new screen SELECTS these columns, so a deploy in front of the migration
   400s the whole select and the list renders its "migration 059 has not been
   applied yet" sentence rather than a queue. It is NOT rerunnable — the rename fails a
   second time, which is the signal it already ran — and all-or-nothing, since
   a partial run dies on that rename before it reaches the constraint, the
   policy or the index.

   **067 AND 068 ARE APPLIED** (Mark, 2026-08-27 — scheduling a special order's
   production), and the whole loop was WALKED on the real #7769 the same day and
   left exactly as found. *Probe, don't read this line; it has been wrong in both
   directions for four different migrations.* For 067, three probes because it
   does three things:
   `select conname from pg_constraint where conrelid =
   'public.production_schedule_items'::regclass and contype = 'u'` — must NOT
   include `production_schedule_items_schedule_id_item_id_key`;
   its own index `production_schedule_items_line` is GONE and probing for it
   today proves nothing — 069 dropped it and 096 narrowed its successor, so what
   survives of 067 is the dropped constraint above and the fact that the table
   is keyed by an INDEX at all (`production_schedule_items_generated_line`;
   see 096 for the predicate it should carry). This clause said "must include
   `production_schedule_items_line`" from 2026-08-27, when 069 made it false,
   until 2026-09-07 — which is the file's own warning about probes coming true.
   Then `select count(*) from pg_proc where proname =
   'generate_production_schedules'` — must be **ONE**, because two means the
   argument list drifted and 040's version is live beside it (033's
   `freeze_pay_period` trap).
   For 068: `select public.schedule_special_order(null, null, null, null, null)`
   must raise **"no order given"** from its first statement, and
   `select public.unschedule_special_order(null)` the same, which proves the
   code ran; and `select count(*) from production_schedules where source =
   'special_order'` — 0 until somebody schedules one.
   067 must go FIRST: 068's insert relies on the widened key. Neither is
   rerunnable — 067's `drop constraint` fails a second time, which is the signal
   it already ran.

   **069 IS APPLIED** (Mark, 2026-08-27 — a special order's lines stop being
   rolled up), and it was VINDICATED on his own data within the hour: he
   scheduled two real orders, and **#9886 is two rows differing only by their
   note — 18 "Vanilla glaze with gold dust sprinkles" and 18 "Maple glaze with
   gold dust sprinkles", same item, same cut, same size.** Under the roll-up
   that was one line of 36 Custom Mini and the kitchen made whichever it
   guessed. *Probe, don't read this line.* The one that matters is the key's
   shape, because everything else here follows from it:
   `select indexname, indexdef from pg_indexes where tablename =
   'production_schedule_items' and indexname like '%line%'` — expect ONE row,
   `production_schedule_items_generated_line`, and NO
   `production_schedule_items_line`. **Its PREDICATE is 096's now, not 069's**:
   `WHERE (par_source = ANY (ARRAY['plan'::text, 'override'::text]))`, which is
   the narrowing that let a plan line be duplicated. 069's own
   `WHERE (par_source <> 'special_order'::text)` is what this probe expected
   between 2026-08-27 and 2026-09-07, and finding it today means 096 has NOT
   been applied. Then
   `select proname, count(*) from pg_proc where proname in
   ('generate_production_schedules','schedule_special_order') group by 1` —
   **1 each**, or an argument list drifted and an overload is live beside it.
   NOT rerunnable: `drop index production_schedule_items_line` fails a second
   time, which is the signal it already ran.

   **075, 076, 077 AND 078 ARE ALL APPLIED** (Mark, 2026-08-29/30 — facility
   checks). *Probe, don't read this line; it has been wrong in both directions
   for four different migrations.* Four probes, because they do four things:
   `select count(*) from equipment` and `… from location_tasks` (075's tables);
   `select polname, polcmd from pg_policy where polrelid =
   'public.location_tasks'::regclass` → **THREE** rows and NO delete, or
   somebody added an eraser that bypasses the reason;
   `select id, public from storage.buckets where id = 'facility-photos'` → one
   row, public **FALSE**, since a public bucket here is a data leak; and 078's
   `select column_name, is_nullable from information_schema.columns where
   column_name in ('guidance','position') and table_name in
   ('checklist_template_items','checklist_run_items')` → **FOUR** rows, every
   one YES.
   The one that would be SILENT if it broke is 076's empty-array refusal, which
   is what was wrong first:
   `insert into checklist_templates (org_id, location_id, kind, name, weekdays)
   select id, (select id from locations limit 1), 'checklist', 'x',
   '{}'::smallint[] from orgs limit 1;` must **ERROR**. If it inserts, the check
   is using `array_length` again — which returns NULL for an empty array, and a
   CHECK passes on NULL.
   Order is load-bearing: **075 → 076 → 077 → 078**. 076's
   `checklist_run_items.task_id` references a table 075 creates, 077's photos
   reference both, and 078 alters 076's tables. None is rerunnable.

   **060 IS APPLIED** (Mark, 2026-08-22 — the request's details box).
   *Probe, don't read this line.* `select column_name, is_nullable from
   information_schema.columns where table_name = 'purchase_requests' and
   column_name = 'details'` — expect one row, `YES`. One nullable column, no
   policy and no constraint, so nothing else moves. Same order as 059: it had to be applied
   BEFORE deploying, since the list selects the column; until it was, the
   screen said so in the same sentence. A SEPARATE FILE rather than an edit to
   059 because 059 is applied — 055's rule, that a migration which has run is
   history and a file no longer describing what was run is how the harness and
   production stop being the same database.

   **061 AND 062 ARE APPLIED** (Mark, 2026-08-22 — the per-employee workday
   start, and the paycheck that stopped following it). *Probe, don't read this
   line.* For 061, three things, because it does three:
   `select column_name, data_type, is_nullable from information_schema.columns
   where table_name = 'employees' and column_name = 'workday_starts_at'` (one
   row, `time without time zone`, `YES`);
   `select conname from pg_constraint where conrelid = 'public.employees'::regclass
   and contype = 'c'` (includes `employees_workday_start_is_afternoon`); and
   `select count(*) from employees where workday_starts_at is not null` — **11**
   today, the back-of-house crew, all `14:00:00`. The constraint bites through
   PostgREST as well as in SQL, so an app write of `03:00` or `14:00:30` is
   refused by name rather than rounded.
   For 062 the trigger only shows itself by FIRING, so probe the invariant it
   maintains rather than the function:
   `select count(*) from timesheets t join pay_periods p on p.id = t.pay_period_id
   where t.business_date not between p.start_date and p.end_date` (**0**);
   `select count(*) from timesheets where pay_period_id is null` (**0**); and
   `select count(*) from timesheets where workday <> business_date` (**24** —
   the kitchen's evening shifts in the 08-03→08-16 pay period, the first rows in
   seven years where the two columns differ at all).
   Note 062 is RERUNNABLE where 061 is not, and its backfill is a no-op once the
   invariant holds — verified by running it twice on the Docker harness.

   **070, 071, 072, 073 AND 074 ARE ALL APPLIED** (Mark, 2026-08-28/29 — the
   shift report, its break time, its reopen, the per-shop access grid, and the
   password-reset log). *Probe, don't read this line; it has been wrong in both
   directions for four different migrations.*
   For **070**: `select count(*) from shift_reports` (the tables exist), and
   `select public.submit_shift_report(null)`, which must RAISE "No such shift
   report" from its first statement — that proves the body runs AND its guards
   do. For **071**: `select data_type, is_nullable from
   information_schema.columns where table_name = 'shift_report_ratings' and
   column_name = 'break_started_at'` → `time without time zone`, YES.
   For **072**: `select public.reopen_shift_report(null)` raises the same way,
   and `select count(*) from pg_proc where proname = 'reopen_shift_report'` must
   be **1** — two would mean an argument list drifted and an overload is live
   beside it (033's `freeze_pay_period` trap).
   For **073**, the one that matters is the EMPTY-TABLE rule rather than the
   table: `select public.may_work_at(o.id, m.user_id, l.id) from orgs o,
   org_members m, locations l limit 1` must be **true** while
   `select count(*) from location_members` is **0**. If that ever answers false
   on an empty table, every member has just been locked out of every shop.
   For **074**: `select count(*) from pg_policy where polrelid =
   'public.password_reset_requests'::regclass` → **1**, SELECT only; a second
   policy would mean somebody added a write path the service_role function is
   supposed to be the only holder of.
   Deploy order for the functions: `send-shift-report` and
   `request-password-reset` are new, and **`sync-square-sales` must be
   REDEPLOYED** for its `preview` mode or the shift report's Sales page can only
   ever say "Square has not reported this day yet". `_shared/email.ts` gained an
   optional `html`, and since it is compiled in AT DEPLOY TIME the other
   consumers pick it up only when redeployed — hygiene, not a requirement, since
   none of them passes the field.

   **(r) THE ROW IS A PROGRESS BAR** (Mark, 2026-08-20, after a mockup pass).
   A wash fills each row of `/special-orders` to the fraction of stages done,
   yellow at the first rung and green at the last, under a 3px rule on the row's
   bottom edge — plus a six-tick **Progress** strip saying WHICH.
   **THE SIX STAGES ARE MARK'S AND THEY ARE A LADDER WHERE THE SEVEN ARE NOT.**
   Measured over the 8,321 real orders, the seven stage columns are prefix-clean
   on **32%** — 68% carry a later stamp before an earlier one. Two of the seven
   cause nearly all of it: `delivery_scheduled_at` is filled on 11% because 82%
   of orders are pickups (of 6,846 pickups, NINE ever booked a delivery), and
   `order_scheduled_at` on 23%. Mark's six — Lead · Quote sent · Quote returned
   · Invoice sent · Invoice paid · Printed & scheduled — drops the booking and
   folds scheduling into printing, and is **88.6% prefix-clean**. That is what
   makes a bar honest here.
   **Two things offered and DECLINED, recorded because they will read as
   oversights.** Stage 6 is printed **AND** scheduled, not OR: printed is 64%,
   scheduled 23%, both 22.7%, so 41% of printed orders sit at 5 of 6 for good —
   deliberate, because scheduling is the real last step. And there is **no
   Receipt rung** though `receipt_sent_at` is filled on 58.4%; the ladder ends
   where the kitchen's work does.
   **STAGE ONE IS ALWAYS DONE, AND IT DRAWS NO BAR** (Mark, 2026-08-21: "Stage 1
   (leads) should have no visible progress bar. Stage 2 (quotes sent) should
   have the first visible display of a progress bar."). This REVERSES the first
   cut, which drew a 1/6 sliver so the bar was never an empty track — zero was
   thought to read as "broken" where a sliver reads as "started". Using it
   settled it the other way and the argument is better: **being a lead is the
   starting line, not progress.** Every order has reached it, so a mark every
   row carries distinguishes nothing, and on a list whose leads run to 39 rows
   it is a column of identical slivers.
   So the BAR measures the five rungs BEYOND the lead — nothing at rung 1, the
   first visible length at rung 2, full at rung 6 — while the STRIP still shows
   all six, because "which rungs are done" and "how far along" are different
   questions and the tick answers the first. **`OrderProgress.fraction` IS THE
   BAR'S OWN LENGTH**, `(done - 1) / (total - 1)` rather than `done / total`:
   both the width and the colour ramp read it, which is what keeps the first
   VISIBLE bar yellow and the last green, and a field that said 1/6 while the
   bar drew nothing would be a trap. `snapStops` is asked for FIVE stops, not
   six, indexed `done - 2`.
   **A FLAGGED LEAD STILL DRAWS, and since 058 that is the common case rather
   than an edge** — every inquiry from the public form arrives flagged and most
   arrive as nothing but a lead. Flagged is full-width red whatever the stages
   say, so the "no bar at rung 1" test runs AFTER it; the other order makes
   every new inquiry invisible, which is the exact opposite of what flagging it
   is for. Fixture-pinned in both directions.
   **The off-by-one in the snapped index was NOT caught by the suite** and was
   found by breaking it: nothing pinned WHICH stop a given rung draws to, so
   `snapped[done - 1]` passed all 1072 cases while drawing every bar one column
   too long and reading `undefined` — "NaN%" — on the last rung. There is a
   fixture for it now.
   **THE BAR'S LENGTH IS FOUR STEPS AND ITS COLOUR IS SIX** (Mark,
   2026-09-16: "make the steps of the bar 5 but the color of the bar 6"). The
   team's work ends at Invoice paid — printing and scheduling are the
   kitchen's, mostly done from the generate dialog — so rungs 2–5 fill the row
   (`OrderProgress.length`) and rung 6 adds no length. The colour still ramps
   over all six (`fraction`), so paid-and-unprinted is full width a shade short
   of green and only printed-and-scheduled is the final green. The strip's
   sixth tick is unchanged and still says whether the kitchen has it.
   **THE STATUS SETS A FLOOR AND THE DATES ONLY PUSH IT FURTHER** (Mark,
   2026-08-20: "once an order is set to 'order', then it should jump to stage
   5"). That is not a new rule — it is `STATUS_HINT` believed by the bar:
   lead→1, quote→2 ("sent, awaiting approval"), invoice→4 ("sent, awaiting
   payment"), order→5 ("**paid** — printing and scheduling remain"). The status
   is the record's claim about where it got to; the dates are how. When they
   disagree the status wins, because plenty of real orders reach a rung without
   stamping it — **925 orders at status `order` have no quote date and 770 no
   payment date** (wholesale and standing orders, billed weekly, which never
   pass through a quote). Measured, the floor moves **1,501 of 6,664 committed
   orders (23%)** off a bar that made finished work look unfinished.
   **The floor fills the TICKS, not just the count** — raising the number alone
   would leave the strip showing gaps while the wash said five, which is two
   readings of one fact disagreeing.
   **WHOSE MOVE IT IS BEATS HOW CLOSE THE EVENT IS** (Mark, 2026-08-20, with two
   real orders). `stageState`'s two waiting rungs — `quote_returned` and
   `invoice_paid` — were `close || past ? "overdue" : "waiting"`, and `close` is
   `printWithinDays`, TWO days. So order 9882 (quoted the 12th for the 22nd) and
   9863 (invoiced the 6th for the 22nd) both painted RED when we are plainly
   waiting on somebody else. They are `past ? "overdue" : "waiting"` now: while
   the event is ahead of you, waiting on them IS waiting; once it is behind you,
   "waiting" is a euphemism. Known cost, accepted: no warning in the last two
   days from the strip, which the row's event date and the attention queue both
   still carry. **Only the two THEIR-move rungs changed** — the four we act on
   are still `close || past`.
   **AND `suggestedTodo` NOW ASKS WHETHER ITS OWN DOCUMENT HAS GONE OUT.** It
   only ever looked at the NEXT stage's date, so it could not tell "not sent
   yet" from "sent and unanswered": 9863 was told to "Send Invoice" sixteen days
   after the invoice went out, and 9882 to "Respond to Email/Call", which is
   what you do for a LEAD that has written in. **When the ball is in their court
   the suggestion is NOTHING** until the event has passed, at which point an
   unpaid invoice gets FileMaker's own "Invoice Overdue!". A to-do suggested on
   every waiting row is the noise that teaches people to ignore the column, and
   the strip already says "waiting on them" in yellow. It takes `today` now —
   optional, and without it the chase simply never fires.
   **ONLY THE FIRST BLOCKED RUNG IS COLOURED** (Mark, 2026-08-20: "once we hit
   either a red or yellow one, the ones after it should just be 'not yet'").
   `stageState` judges each rung alone, so a near or past event calls EVERY
   undone rung overdue — an order with nothing stamped came out
   `done · OVERDUE · — · OVERDUE · — · OVERDUE`, which reads as three separate
   things being late when the quote is the blocker and the rest have not come
   up. A strip painting them all says nothing about WHERE the order is stuck,
   which is the one thing it exists to say. **A `done` rung is never demoted**:
   it is a fact rather than a prediction, and `done` is COUNTED from these
   ticks, so greying one would also shorten the bar. The tooltip inherits it and
   now carries at most one reason.
   **Cancelled gets NO bar** (the style is `undefined`, not a zero width) and the
   row greys out; **flagged is full-width red** whatever the stages say. Cancelled
   BEATS flagged — 705 orders are cancelled and a flag is cleared as soon as it
   is dealt with, so an order called off is not an open problem.
   **THE BAR SNAPS TO A COLUMN RULE** (Mark, 2026-08-20: "it looks a bit off
   when a column is partially colored"). The eye takes a vertical rule as the
   edge of a thing, so a wash stopping just short of one reads as having failed
   to reach it rather than as a measurement. `snapStops` takes the NEAREST rule
   and forces the run STRICTLY INCREASING — the second half is what makes it
   safe, because nearest alone sends two adjacent rungs to the same rule
   whenever a column is wide, and then 2 of 6 and 3 of 6 draw identically, which
   is worse than landing mid-cell. With fewer rules than rungs (a reader who has
   hidden the table down to five columns) it returns null and the raw fraction
   is used: snapping badly is worse than not snapping. **Only the LENGTH
   snaps** — the colour still runs off the true fraction, so the ramp stays even
   however the columns are dragged.
   That is what `rowStyle`'s second argument is for: only `DataTable` knows
   where the rules fall (weights, the reader's dragged widths, whatever is
   hidden), so it hands them over rather than the caller guessing.
   **The wash is 20% alpha and the fraction is inline**, which is why
   `DataTable` gained **`rowStyle`**: a computed width is not something a set of
   utilities can cover. It goes on the `<tr>` so the background spans the row —
   anchoring it to a cell makes it as wide as that column, which is exactly how
   the first mockup came out wrong — and the hover wash is a background COLOUR
   on the same element, so both survive.
   **`SHOW_ROW_PROGRESS_WASH` is the seam** for Mark's "make it a preference
   later… it might be too loud for some": one constant, not a stored preference,
   because a preference nobody can reach is dead machinery. Turning it into one
   is a `useSyncExternalStore` over localStorage plus a switch in the filter row.
   **It governs the WASH only** — the strip is a column, so the Columns menu
   already hides it, which is why the two are separate.
   The legend is pinned in a `ui/StickyFooter` and draws its OWN top rule (that
   component contributes position and a white backdrop and nothing else).
   **The strip's tooltip is a CHECKLIST** (Mark, 2026-08-20, who drew it) —
   `☑ Lead / ☐ Quote returned — waiting on them` rather than `Lead: done /
   Quote returned: waiting`. A column of boxes is scanned rather than read, and
   the eye lands on the first empty one, which is the next thing to do and the
   only reason to open it. The box is TWO-state and the strip is four, so
   overdue and waiting are said in words after the label while a rung merely not
   due yet says nothing — otherwise most rows carry four "not yet"s, which is
   the noise this replaced. **Both glyphs carry U+FE0E**: `☑` has an emoji
   presentation and `☐` does not, so without it Apple renders a colour box
   beside a plain outline one — the order guide's ♥/★ pair carries the same
   selector for the same reason. It is a native `title` like every tooltip here
   and inherits that there is NO HOVER ON AN IPAD; acceptable because the
   strip's colours already say done, overdue and waiting without it.
   **ALL SEVEN STAGE COLUMNS ARE GONE** (Mark, same day, in two steps — the six,
   then "the print column can go too"), and the strip moved to the END where
   they used to be. 868px of dates replaced by 92px of ticks: they were the
   third grain of one fact — how far, which, WHEN — and the day is on the
   record, which is where you go when you want it. The list went 16 columns to
   9. `STAGES` is NOT trimmed: `stageState` and `orderProgress` read the whole
   ladder and the record still prints every stamp.
   Final order: **Number · Kitchen · Status · Date · Customer · Event · Total ·
   Progress · To-do**. To-do led the list until this pass, which put a
   mostly-empty column — set on 101 of 8,330 orders — at the margin the eye
   starts from; last, it reads as what it is, a note left on an order.
   No `storageKey` bump for any of it — a stored key whose column is gone drops
   out, and a column added since the last drag appears at its declared position;
   both are already `columnOrder` fixtures.

   Not done, and worth asking about: **`LinkCustomer` does not seed the
   contact.** Linking a customer to an EXISTING order is the same idea, and
   overwriting a day-of contact somebody has already typed is not.

   **A STANDING ORDER CARRIES THE STATUS AND TO-DO ITS DAYS START WITH —
   migration 112, APPLIED 2026-09-20 (by Mark).**
   It began as "when a standing order is instantiated, the status should be
   'Invoice' and the to do should be set to 'Send Invoice' going forward"
   (Mark), which 112 first did with two literals. **That version was wrong and
   the argument that replaced it was his**: "the most simple solution, to me, is
   to allow the user to set the status of a standing order, and copy it when
   instantiating it."
   **HE WAS RIGHT AND THE FIRST OBJECTION WAS OVERSTATED.** `status` and `todo`
   were the ONLY two fields 099's insert hardcoded — every other value on a day
   comes from `s.something`, because a standing order is a PROTOTYPE and its
   days inherit it. Those two being literals was the anomaly. A separate
   `standing_day_status` column, which was proposed first, would have been a
   second way to say what this table already says.
   **THE CLAIM THAT THE BICONDITIONAL WAS LOAD-BEARING DID NOT SURVIVE READING
   THE CALLERS.** `isAdvanceable`, `pullReadiness`, `countsAsOwed` and
   `matchesKindFilter` all gate on KIND; nothing infers a kind from a status
   being null. The constraint is data integrity, not an inference.
   **SO IT IS WIDENED, NOT DROPPED** — `(kind in ('order','standing_order')) =
   (status is not null)`. A TEMPLATE still may not hold one, and that is not
   timidity: a template is duplicated rather than instantiated on a schedule, so
   it has no days to prototype. 051 proved this constraint by breaking it in
   both directions on the Docker harness and both of those claims still hold.
   **ORDER MATTERS INSIDE THE FILE.** The two existing standing orders held
   NULL, which the wider constraint forbids, so it drops the old one, sets the
   rows (`status = 'invoice'`, `todo = 'Send Invoice'`, Mark's instruction, and
   `where status is null` so a rerun cannot stamp over a later edit), and only
   then adds the new one. Adding it first fails on the rows it is being added
   for.
   **WHY IT IS WANTED, IN HIS WORDS:** Cafe Knotted pays in ADVANCE, so a day
   materialized on Monday for Friday is not paid for and must not reach a
   kitchen night; an account billed in arrears wants the opposite. One literal
   cannot be right for both. `pullReadiness` is UNCHANGED and still offers only
   `status = 'order'` — which is now the thing each template decides for itself,
   which is the whole point.
   **AND `ignore_balance` IS NOT WHAT THIS FILE SAID IT WAS.** Asked about the
   contradiction — everything written here in August says Cafe Knotted is billed
   weekly in ARREARS and that the flag exists for it — Mark answered plainly
   (2026-09-20): "disregard what you think you know about ignore_balance: it
   doesn't exist for orders paid in arrears."
   **So the arrears story is RETRACTED and nothing replaces it yet.** What the
   flag DOES is unchanged and is all any code may lean on: it keeps an order out
   of the unpaid queue, which is what its own checkbox says. `isSettled`,
   `settlingPayment` and the record's Paid chip all still behave exactly as they
   did — only the sentence explaining WHY was wrong, and it has been removed
   from all three code comments that carried it rather than rewritten into a
   second guess. **The paragraphs further down this file still tell the old
   story**; they are left standing as the record of what was believed, and this
   note is why they are not to be trusted. One sentence from Mark on what the
   flag is actually for would close it.
   **FOUR THINGS IN THE APP MOVED WITH IT, and one of them was a latent bug.**
   `createSpecialOrder` wrote `status: kind === "order" ? "lead" : null`, which
   the widened constraint REFUSES for a new standing order — the New special
   order dialog would have stopped being able to make one. It and the to-do are
   now `startingState(kind)`, one pure function with fixtures, defaulting a new
   standing order to `invoice` / "Send Invoice" because that is the safe one of
   the two: the other way round, a half-configured wholesale account quietly
   puts donuts on a schedule. The record offers the status on a standing order
   through `STANDING_STATUS_OPTIONS` — **two rungs, not five**, because `lead`
   and `quote` describe a conversation this arrangement finished long ago and
   `cancelled` is what `paused` says better. The list's status GROUP BAND and
   the column's `sortValue` both read kind first now, where `status ?? kind`
   would have banded the two templates in among the invoices. And the Status
   FILTER stays an order's: a standing order's status is the rung its days start
   at, not a state this record is in, which is the distinction that moved Unpaid
   and Needs Attention out of the Show menu earlier the same day.
   **The record's chip stays an order's too**, for the same reason — a yellow
   INVOICE beside a title whose own line reads "Standing order" answers a
   question nobody asked. The fields are NOT relabelled: every field on that
   record is what its days inherit, so calling one of them "Days start as" would
   imply the others are not.


**THE LIST SELECTS AND ACTS IN BULK — 2026-09-20** (Mark: "add a column to
   the first position on the special order list so we can 'select' multiple
   special orders and perform actions on them"). `BillList`'s arrangement, which
   is where every rule here was already paid for: a tick column, one **Actions**
   menu beside the create button, and a `SpecialOrderBatchActions` that hands
   its rows OUT through a render prop so the menu owns where they sit while it
   owns what they do.
   **THE TICK BOX IS FIRST, AHEAD EVEN OF THE NUMBER** — it is not a field, it
   is how you ADDRESS the row, so it sits where your hand goes before you have
   read anything. `pinned`, so a dragged layout cannot put the boxes in the
   middle of the table, and an EMPTY label, which is what keeps a control column
   out of the Columns and Reorder menus: hiding it would hide the only way to
   select anything.
   **THE VERBS ARE THE ONES THAT ALREADY EXIST FOR ONE ORDER** — Set Status ▸,
   Mark Paid, Resolve Flags, Delete Selected…. **Duplicate is deliberately
   absent**: in bulk it would make a dozen leads and leave you on the list
   looking at them, which reads as an accident rather than a command, and the
   thing it is for ("same as last year") is one order at a time. Flag-with-a-
   reason is not here either, because a reason shared across a selection is a
   question nobody has asked yet.
   **SET STATUS IS THE LADDER AS A SUBMENU** (Mark, hours after the column: "I'd
   like to have the ability to change the status of selected special orders, and
   to be able to mark them all paid"). **Cancelled is ON it**, routed to the
   cancel path so it keeps the warning that cancelling does NOT unschedule
   anything — it stopped being a command of its own the moment the submenu
   existed, because somebody looking for "cancelled" looks under the statuses,
   and two doors with different words for one write is the drift this module
   keeps out. It keeps `danger`, so the one rung you cannot simply undo still
   reads that way. Each rung counts the orders that would actually MOVE, so a
   rung everything is already on reads "(0)" rather than promising a write that
   does nothing.
   **SET TO-DO IS THE SAME SHAPE, WITH CLEAR AT ITS FOOT** (Mark, same day:
   "add the ability to batch change the to do on selected special orders",
   then "including clearing them" — `null` is a rung under its own rule, which
   the record's `clearable` cell has always offered and which is the COMMONEST
   state in the data: 8,233 of 8,334 migrated orders have no to-do).
   **DECISION 4 SURVIVES IT INTACT.** The rule is that the app SUGGESTS a to-do
   and never writes one; a human picking a row off a menu is the human writing
   it, which is the same act as typing it into the cell, done to twenty rows at
   once.
   **FILEMAKER'S TEN VALUES, AND ONLY THOSE.** The record's cell is `allowNew`
   because a quarter of the real data is free text ("ON HOLD", "Adjust time to
   9am or later"), and a menu cannot offer typing — so one-off wording stays
   where it has always been written, on the record. What a SELECTION wants is
   the shared vocabulary, which is the rule for a known one: chosen, never
   typed.
   **NO KIND TEST HERE**, unlike the status: `todo` has no constraint behind it,
   and a note to whoever picks this up next reads the same on a template as on
   an order. The only rows skipped are the ones already saying it.

   **SET COMPLETION DATE IS A DIALOG, WHERE EVERY OTHER COMMAND IS A MENU ROW**
   (Mark, same day: "add the ability to batch set the various completion dates
   for selected special orders"). It takes TWO answers — which of the nine, and
   what it should say — and a submenu could ask the first while assuming the
   second is today, which is right for the batch you have just printed and wrong
   for the batch you printed yesterday. Backfilling is most of why anybody
   reaches for this.
   **AN EMPTY DATE CLEARS, AND THE COMMIT BUTTON SAYS WHICH** — "Clear on 6"
   against "Set on 6". A button labelled Set that unsets nine orders is the kind
   of surprise a confirm exists to prevent, so the label carries it instead of a
   second dialog. The record's own cells clear the same way, and "unset the
   printed date on these six" is a real correction.
   **NO "ALREADY SAYS IT" SKIP**, unlike the status and the to-do. Those are one
   value out of a short vocabulary, where a row already on the rung is plainly
   not moving; a date reading the 14th and being set to the 20th IS moving, and
   a row whose date happens to match is a coincidence rather than a state.
   **`COMPLETION_DATES` IS NOW SHARED** with the record's own block, which had
   held the nine and their order since Mark arranged them on 2026-09-16. A
   second copy is how one door quietly starts offering a date the other does
   not. The LAYOUT stayed behind — `newRow`, which starts the first pair on a
   fresh row — because that is the block's business and not the vocabulary's.
   **`Mark Paid` STAYS, and Invoice paid is on the dialog's list too.** Two
   doors to one COLUMN, not two implementations: the dialog writes a date
   somebody chose, the verb is the named one with the balance warning attached,
   and it was asked for by name.

   **A SHAPE WEARS A CHIP SAYING WHAT IT IS — 2026-09-21** (Mark: "add a yellow
   chip next to the page title on the special order detail screen for templates.
   'Template' for regular order templates, and 'Standing Order Template' for
   standing order templates"). An ORDER wears its status; a shape wears the one
   fact that changes how everything else on the screen reads — that this is not
   a live order.
   **BOTH ARE YELLOW, which is the design system applying rather than being
   bent**: yellow is this app's "worth your eye" mark, and being a template is
   exactly that. Green stays spoken for by Paid.
   **A THIRD SPELLING, AND IT EARNS ITS PLACE.** `KIND_LABEL` is the schema's
   vocabulary — "Standing order" — right in a `dl` beside the word Kind and
   wrong on a badge; `ORDER_KIND_FILTERS` says "Standing Order Templates"
   because a menu names a SET. `KIND_CHIP_LABEL` is the singular of the filter's
   words, and has no entry for an order, whose chip is its status.
   **THE KIND LEFT THE LINE BELOW**, the same move the status made when it
   became a chip and for the same reason — the word twice, 20px apart, reads as
   two facts. **And the PAID chip is now an order's too**: a shape has no
   invoice to have been paid, since the conversion strips the stage dates.

   **THE CLIENT-SIDE COPY IS GONE — 2026-09-21** (Mark, once 114 and 115 were
   applied: "remove the client-side copy fallback"). `duplicateSpecialOrder` is
   now fifteen lines around `copy_special_order`; 160 lines of stripping,
   kind rules, line copying and provenance came out, because only the database
   can do that in ONE transaction and the whole point of 113–115 was that it
   must be one.
   **IT HAD ALREADY EARNED ITS KEEP IN THE WRONG DIRECTION.** The fallback
   caught 113's failure, quietly did the copy the old way and reported success —
   which is how a broken migration looked like a working feature for a day, and
   why the narrowing to `PGRST202` went in before the removal did. Both are now
   moot.
   **`number` LEFT THE SIGNATURE WITH IT**: the provenance sentence is built in
   SQL from the source row, so the caller no longer has to hand over a value the
   function already has. `(supabase, orgId, id, kind)` — the org first, because
   it is the one argument design rule 1 is about.
   **VERIFIED AFTER THE REMOVAL, on the live database**: template 10061
   duplicated into order 10062, chipped LEAD, one log entry — "Created from
   template 10061" — and then deleted, which also exercised 115's guard on a
   13-line record. The template it came from is untouched.

   **AND 113 SILENTLY REVERTED 100 — migration 115, 2026-09-21.** Mark,
   deleting the template he had just made: "insert or update on table
   'special_order_events' violates foreign key constraint
   'special_order_events_order_id_fkey'". Word for word the error 100 exists to
   kill.
   **100 PUT A `where exists` GUARD INSIDE `log_special_order_event`**: deleting
   an order cascades to its lines, each line's AFTER DELETE trigger logs
   "Removed 12 × Donut", and that insert references an order already gone — so
   the statement rolls back and the delete fails. Every special order carrying a
   line was undeletable between 054 and 100.
   **113 NEEDED A SECOND GUARD IN THE SAME FUNCTION** — a copy suppresses the
   log for one transaction — and restated the function to add it, FROM 054's
   TEXT, which predates 100. The `exists` check went with it.
   **100's OWN HEADER NAMES THIS**: "a migration that restates a function it
   does not mean to change is how one gets silently reverted". It was written
   about the two triggers 100 chose not to touch, and it applied to 100 itself.
   The lesson for next time is narrower than "be careful": before restating any
   function, `grep` the migrations for its name and start from the LAST
   definition, not the one the comments send you to.
   **115 KEEPS BOTH GUARDS**, in the order suppressed → nothing to say → no
   order to say it about; each is "a state this function knows how to handle",
   which is 100's argument for putting the check here, and it is why a third one
   fits without the shape changing. The revoke is restated for the reason 100
   restated it.
   **REPRODUCED AND FIXED ON THE HARNESS**, not reasoned about: the stub built
   from 051's DDL with 100's logger, 112's constraint and 114's copy gave the
   error verbatim on `delete from special_orders where kind='template'` with 113
   loaded, and `templates_left = 1`. With 115 loaded the same delete leaves
   `templates_left = 0`, the copy still logs exactly one entry, and the
   19-entry, 18-line source order deletes too.

   **A COPY CARRIES ONE LINE OF HISTORY — migration 113, APPLIED 2026-09-21 AND
   BROKEN; FIXED BY 114 THE SAME DAY.**
   **113 NEVER RAN.** Mark, having applied it and made a template: "adding item
   log entries are still being recorded between 'Created from Order N' and
   'Template Created'." Three entries where there should be one — which is the
   app's client-side FALLBACK exactly, and therefore proof that the function had
   failed and the fallback had swallowed it. Confirmed on the record itself:
   template 10060, HISTORY 20 — eighteen "Added …" lines between the two.
   **A STRIPPED KEY IS AN EXPLICIT NULL.** 113 built the copy as
   `to_jsonb(source)` minus the keys that must not travel, then
   `insert … select * from jsonb_populate_record(…)`. A key REMOVED comes back
   out as NULL, and a NULL in an INSERT is not an absent column — it OVERRIDES
   the DEFAULT. So it died on `null value in column "id"`, with `legacy_seq`,
   `created_at`, `updated_at` and `external_ref` queued behind it. **The columns
   113 most wanted to leave behind were precisely the ones that cannot be.**
   114 separates the two ideas that were being conflated — "do not copy this"
   and "this may be null" — replacing the five and dropping the rest.
   **THE LIST CAME FROM THE DATABASE, NOT FROM READING IT.** The first draft of
   114 fixed four of the five and shipped the same bug a second time
   (`external_ref jsonb not null default '{}'`). A throwaway Postgres loaded
   with 051's real DDL found it in a second; two passes of careful reading had
   not. `information_schema` then gave the full list, and every NOT NULL column
   on both tables is now either carried through or replaced.
   **114 WAS RUN BEFORE IT WAS HANDED OVER**, on that same container: an
   18-line order copied into a template gives 18 lines, 18 distinct ids, and a
   log of ONE entry — "Created from order 9999", authored. Into a standing
   order, one entry. A template back into an order, one entry, "Created from
   template 17790", `status = lead`, the to-do seeded, the event date kept where
   the template's was dropped. The source's own 19 entries were untouched
   throughout. The standing-order case failed first against a stub built from
   051's ORIGINAL constraint, which is 112 not being in the harness rather than
   a fault in 114 — proven by applying 112's constraint and re-running.
   **AND THE FALLBACK NO LONGER HIDES A FAILURE.** It read "anything that is not
   a refusal means the migration is missing"; it now falls through on `PGRST202`
   alone — PostgREST saying the function is not in the schema cache — and
   reports everything else. A fallback that hides the thing it stands in for is
   worse than no fallback. (Mark: "do not copy the history when copying an order that
   will be converted into a template. Just include a line on the new template
   specifying which order the template came from", and the same the other way
   for a template copied into an order. "That way history we care about is
   retained. No history is removed — it just stays where it matters, and isn't
   duplicated anywhere.")
   **NOTHING WAS EVER COPIED; THE COPY WAS WRITING ITS OWN.**
   `duplicateSpecialOrder` has never touched `special_order_events`. What a
   converted template's log held was written FRESH by 054's item trigger — one
   "Added 12 × Glazed" per line the copy inserted, under 056's "Template
   created". The same words as the source's log, generated independently, which
   is why it reads as duplicated history and for this purpose IS that. So there
   is nothing to stop copying; there is something to stop WRITING.
   **NO LOG ENTRY IS EVER DELETED and 051's no-DELETE rule stands untouched** —
   which is the second thing this replaced. The first 113 added a
   `clear_special_order_log` at purchaser+, i.e. exactly the "anyone can clear a
   log later" Mark then ruled out; the second draft tried to scope it with a
   two-minute window, which is a guess dressed as a rule. Both are gone.
   **THE COPY IS NOW ONE TRANSACTION THAT KNOWS IT IS A COPY.** The app did it
   as three calls — row, lines, provenance — and a trigger cannot tell one of
   those inserts from an edit somebody made by hand. `copy_special_order` raises
   `rf.suppress_order_log` with `set_config(..., TRUE)`, which is what makes it
   TRANSACTION-local rather than leaking to the next request on the pooled
   connection, and `log_special_order_event` returns early while it is set.
   **Guarding that ONE helper covers all three of 054's triggers** — the order,
   its items and its payments all log through it.
   **THE PROVENANCE LINE IS A PLAIN INSERT**, not a call to the helper, so the
   suppression cannot silence the one thing the function exists to say:
   "Duplicated from order 10034" when an order is duplicated, "Created from
   order 10034" on a template, "Created from template 10056" on an order made
   from one — the source and what kind of thing it was.
   **THE COPY ITSELF IS `to_jsonb` MINUS SOME KEYS**, deliberately not a column
   list: a column added to `special_orders` next year travels on its own, where
   a list would silently stop copying it. It is the app's own shape, moved.
   **THE CLIENT-SIDE COPY SURVIVES AS A FALLBACK** and is marked for deletion —
   it runs only while 113 is unapplied, and what it costs is the noisy log this
   migration is about. Both paths write the same single provenance line, because
   two doors must not produce records anybody can tell apart.

   **THE KIND MENU SWITCHES THE DATE WINDOW OFF — 2026-09-21** (Mark: "since
   templates do not carry dates, selecting them in the Kind filter requires also
   changing the 'show' filter to all time. Can the all time filter be inactive
   when kind is a standing order or regular order template?").
   Yes. A template and a standing order have no `event_date` by design — the
   conversion strips it and `inOrderRange` has always said a record with none is
   "OUT of every window and IN all time" — so asking for the shapes by name and
   being shown nothing was the list obeying two controls that cannot both be
   satisfied. **The date gives way, because the Kind menu is the more specific
   answer**: you asked for them by name.
   **THE DIMENSION IS DROPPED, NOT ITS VALUE CHANGED.** `filters.view` stays
   exactly as it was, so it still travels in the URL and the view cookie and
   switching Kind back restores the window you were looking at. The control says
   so for itself: it reads **All Time** and goes disabled, because a disabled
   picker still reading "Upcoming" over a list of templates would be the screen
   contradicting itself.
   **IT COULD NOT BE A `matches` TEST.** A `FilterDimension` reading another
   dimension's value cannot exist in this list — `filters` is parsed FROM
   `dimensions`, so the two would define each other, which the compiler said in
   as many words. The override lives where the filters are APPLIED instead, and
   if a second dimension ever wants this, `lib/filterMenus` should grow a way to
   say it rather than that closure growing a second special case.

   **CONVERT INTO AN ORDER TEMPLATE / A STANDING ORDER — 2026-09-20** (Mark:
   "say you made a complicated order that turned out really nice and you'd like
   to be able to redo it later on repeatedly. Selecting 'Convert into an Order
   Template' would copy it and set it up as a standing order for later use. Same
   with standing order templates").
   **IT READS AS A CONVERSION AND BEHAVES AS A COPY**, which is his own
   description and the right way round: a finished order is HISTORY — invoiced,
   made and eaten — and turning that row into a shape would delete the record of
   a thing that happened. You land on the copy, which is what makes the command
   feel like it did something.
   **ONE FUNCTION, ONE NEW ARGUMENT.** `duplicateSpecialOrder` already stripped
   identity, stage dates, the schedule link and the payments, and copied the
   lines; it now takes the copy's KIND. Duplicate passes `order` and is
   unchanged. What the kind decides beyond the column: **status and to-do** come
   from `startingState` (decision 3 as widened by 112 — a template has neither,
   a standing order has the rung its days start at); **the event date goes** for
   anything that is not an order, because `inOrderRange` already assumes a shape
   has none and a template carrying last August's date would surface in a range
   that has nothing to do with it; the event TIME stays, since 099 copies it
   onto every day a standing order makes; and **the recurrence stays empty**, so
   a converted standing order makes nothing until somebody sets its weekdays —
   the materializer's "a misconfigured standing order is NAMED, never guessed
   at", reached from the other side. The log line follows the kind too:
   "Order Template made from order 10034", not "Duplicated from".
   **NEITHER ROW IS OFFERED ON A RECORD THAT IS ALREADY THAT KIND** — converting
   a template into a template is Duplicate with a longer name.
   **VERIFIED BY RUNNING ONE**, against the live database: order 10034 →
   template 10056, `kind=template`, `status=null`, `todo=null`,
   `event_date=null`, `event_time` kept, stage dates cleared, both lines copied,
   and the constraint accepted it. The template was deleted afterwards; the
   number it spent is a gap, which this schema already treats as the ordinary
   cost of being correct (099 says so about its own race guard).
   **AND IT EXPOSED "$1,125.00 DUE" ON A SHAPE.** A template carries lines and
   no payments, so the arithmetic produces a balance, and the identity line
   printed it in red — the same falsehood as the progress wash, and invisible
   until this command made templates easy to create. Gated on `kind` rather than
   `countsAsOwed`, which would also silence a lead or a quote; those are orders,
   and what their balance means is a separate argument.

   **A SHAPE HAS NO PROGRESS BAR — 2026-09-20** (Mark: "suppress the special
   order row progress bar backgrounds for both standing order and regular order
   templates"). **A regression 112 introduced, and worth naming as one.** A
   standing order's status was NULL until that morning, so `STATUS_FLOOR` fell
   through to 1 and `progressRowStyle`'s "the lead rung draws nothing" rule kept
   the row clean BY ACCIDENT. Give it `invoice` — the rung its days now start at
   — and the floor is 4: two templates woke up wearing a wash most of the way
   across the row, claiming a quote sent and an invoice raised for an
   arrangement that has never been either.
   **SO THE RULE IS ABOUT KIND**, not about the accident of a null status —
   `orderProgress` sets `tone: "none"` for anything that is not an order. A
   template and a standing order are SHAPES: the ladder is a thing an order
   climbs, and their stage dates are deliberately not copied to the days they
   make.
   **`none` TAKES THE STRIP WITH IT**, which is one size smaller than the thing
   asked for and the same falsehood: a strip reading four of six would be the
   wash's claim in miniature. The column already renders "—" for a cancelled
   order, so those rows read the way cancelled ones have always read.
   Four fixtures, two of which go red when the kind test is removed — including
   one that pins the floor as the reason it would come back.

   **MARK PAID LASTED AN AFTERNOON AND BECAME `Record Payment…`** (Mark,
   2026-09-20: "instead of 'mark paid'… let's instead go deeper and do 'Record
   Payment' — which brings up a dialogue box and allows the user to specify a
   dollar amount or 'Paid in full'… the date, and the payment source"). The
   first version stamped `invoice_paid_at` and said, in its own confirm, that it
   was NOT recording the money. That was the right thing for a menu ROW to do
   and the wrong place to leave it: a dialog can ask the three things a payment
   needs and a row cannot — how much, when, and how it arrived. The date is
   still reachable in bulk through Set Completion Date ▸ Invoice paid, so
   nothing was lost.
   **"AMOUNT" IS ONE FIELD IN TWO PARTS** — a picker saying WHICH amount (Paid
   in Full, the default, or Other) and a box holding it when the answer is a
   number. Third arrangement in a day and the one that reads: it shipped as a
   `TabPicker` between two modes, then as a field with a "Paid in Full" checkbox
   beside it, and both made the choice look like a separate question from the
   figure it governs when it is the same question asked one step earlier (Mark:
   "a picklist labeled 'Amount' with two options").
   **FOUR FIELDS, ONE GRID, ONE WIDTH** (Mark, 2026-09-20: "make the width of
   the fields on the record payment dialog the same"). Amount's two controls had
   been a flex row of their own at `w-44` and `w-32`, which put three widths in
   a dialog four fields tall; sharing the `grid-cols-2` makes every field the
   width of a column and nobody has to pick a number. The amount box takes the
   second cell of the first row, captioned **Per order** — its own caption, so
   the two controls sit on one baseline and because "per order" is the thing the
   sentence below otherwise carries alone.
   **AND AN EMPTY CELL STANDS IN ITS PLACE UNDER PAID IN FULL.** Absent
   entirely, Date flows up beside Amount and How drops to a row of its own, so
   the whole dialog rearranges itself when you touch the picker — the very thing
   hiding the box was meant to avoid. **Caught by looking at it**, in the first
   pass through the unlocked pane; measured after the fix at 186px across all
   four fields on two clean rows.
   **THE BOX IS ABSENT UNDER "PAID IN FULL"**, not greyed. It shipped greyed on
   the argument that a control which vanishes takes what you typed with it;
   seeing it, Mark asked for it hidden, and he is right — a disabled box still
   asks to be read and there is nothing to read, because the picker two inches
   to its left has already said the figure is each order's own balance. The pair
   sits on ONE ROW, so the dialog does not change height when it goes, and
   `autoFocus` now puts the cursor in it the moment Other is picked — which a
   permanently mounted box could not do.
   **Either an amount above zero or Paid in Full**, which is Mark's rule
   verbatim and the whole of `payReady`.
   **A TYPED AMOUNT MUST BE POSITIVE**, where the record's own Payments table
   still takes a negative one — a refund or a correction is a real row. Against
   a SELECTION it would be a credit applied to orders chosen for some other
   reason, which is not a thing anybody means to do in bulk.
   **ONE FIGURE TIMES SIX ORDERS IS SIX HUNDRED DOLLARS**, and nobody should
   learn that from the report — so the sentence under the fields states it
   before you commit ("$50.00 on each of 6 orders — $300.00 in all") and the
   button reads `Record $300.00`.
   **AND THE DIALOG SHIPPED WITH A CHECKBOX NOBODY COULD READ.** `ui/Checkbox`
   takes `label` as the ACCESSIBLE name and `children` as the visible one; the
   invoice-paid-date box had the first and not the second, so it rendered as a
   bare square that appeared to do nothing (Mark: "there's currently a checkbox
   on the dialogue that is unlabeled and doesn't seem to do anything"). It was
   doing exactly what it said — silently. Both boxes here now carry children.
   **PAID IN FULL SKIPS THE ALREADY-SETTLED**, because their amount would be
   zero or a credit and a $0.00 payment row is a record of nothing the balance
   then has to be read around. A TYPED amount has no such test: "put $50 against
   each of these" is a legitimate thing to say about an order already part-paid.
   **ONE INSERT, NOT ONE PER ORDER.** PostgREST takes an array, so the amounts
   differ per row and the write is still a single statement — and a
   half-recorded batch of PAYMENTS is the worst version of a half-finished
   write, because you cannot tell by looking which half landed.
   **THE DATE FOLLOWS THE MONEY, AND IS NOT ASKED ABOUT.** It was a pre-ticked
   box for an afternoon — the record's `afterPaymentSettled` offer, asked once
   instead of order by order — and Mark cut it: "I don't understand the need for
   the 'set the invoice-paid date…' checkbox. That should just be what happens
   when recording a payment." He is right; it was a choice nobody wants to make
   twice.
   **WHAT IT IS NOT is "every payment stamps a date".** `afterPaymentSettled`'s
   rule still holds and reads the BALANCE rather than the payment, because a
   deposit on a wedding order is not the moment an invoice is paid — so it
   stamps the orders this payment actually settled, and only where there is no
   date already. **Nothing announces it in the dialog**: the report says what
   happened ("4 of them settled and now carry a paid date"), which is this app's
   idiom and cheaper than a sentence predicting it. It is a SECOND statement and
   allowed to fail on its own: a paid order with no paid date is a discrepancy
   the record can fix, where a date with no payment is a lie about the books.
   **`payment_type` IS ASKED FOR HERE**, where Mark Paid could not ask and so
   wrote nothing — the difference between stamping a date and recording money.
   The vocabulary moved to `lib/specialOrders` as `PAYMENT_TYPE_OPTIONS`, shared
   with the record's own cell, `allowNew` in both.
   **EVERY COMMAND COUNTS WHAT IT WILL ACT ON IN ITS OWN LABEL** — "Cancel
   Orders (4)" — and says what it will SKIP before it writes. A selection is a
   mixed bag, and **decision 3's biconditional decides who can be cancelled**:
   051's `special_orders_status_iff_order` makes `status` null exactly when
   `kind` is not `order`, so cancelling a template is asking the database for a
   row it will refuse, and a check-constraint refusal is the one failure this
   app cannot put into words. Templates, standing orders and the already-
   cancelled are skipped, and the confirm says how many.
   **ONE STATEMENT PER COMMAND, NOT ONE PER ROW.** Twenty round trips are
   twenty chances to half-finish, and a selection half-cancelled is worse than
   one nobody touched. Each `.select()`s its rows, because an update matching no
   policy changes nothing and PostgREST returns no error — and here the count is
   also what the report sentence is made of.
   **`deleteBlock` SPLITS THE TEST FROM ITS PROSE.** The row menu's refusal
   names the parent standing order in a sentence; a selection wants "3 were made
   by a standing order" instead. Two copies of the TEST is how a batch quietly
   starts deleting what the row menu refuses, so there is now one predicate and
   two vocabularies on top of it, with a fixture asserting the two doors always
   agree. The batch reads `production_schedule_id` for the TICKED ids when the
   command is pressed rather than carrying it on all 500 rows — the row menu's
   own argument, and the reason Delete's label cannot state a refusal count the
   way Cancel's does; the confirm states it, before anything is written.
   **THE REPORT IS HELD BY THE LIST**, not by the component that ran the
   command: reporting clears the selection, and a message owned by something
   that clearing re-renders past is a message nobody reads. `BillBatchActions`
   paid for that with a bulk approve that worked and said nothing.
   **AND THE CREATE BUTTON WENT INTO THAT MENU, FIRST ROW** (Mark, hours later:
   "move 'new special order' button into the new actionmenu you created. first
   position"). It had ridden in the title row since 2026-09-10; it is now the
   first row of the menu that stands there instead — which is where the bill
   list and the PO list both ended up the day they grew a selection. New Order
   leads for the record menu's reason, read again: it is the one row that is
   about no ticked row at all.
   **`NewSpecialOrder`'s BUTTON BRANCH IS GONE WITH IT** and `children` is now
   REQUIRED. The component drew its own button until the record grew a "New
   Order…" row that morning and the list moved its create command into a menu
   that afternoon, at which point the branch had no callers — one dialog, two
   menus, and no third dress to keep in step. The label is "New Order…" in both:
   "New special order" was right beside a heading already reading SPECIAL
   ORDERS, where the word was said twice, and wrong in a menu, where the row has
   to name the noun it makes.

   **"CLEAR ITEMS" SITS BESIDE ADD ITEM SINCE 2026-09-22** (Mark: "removes
   all items in a special order"). It shipped as the first row of the Actions
   menu's destructive group and moved within the hour ("make it a button next to
   the add item button in the footer"): it undoes what Add item does, so it sits
   with it rather than with Cancel and Delete. `OrderLines.clearAll`, handed to
   `AddOrderLine` through its `beside` slot. A confirm that counts the lines,
   then ONE delete by `order_id`, so a refusal leaves the order whole. Payments,
   documents and the record stay. A WHITE button, the confirm carrying the
   danger tone. **HIDDEN ONCE SCHEDULED** for free — the footer's `canWrite` is
   already `canEditItems`, decision 9's lock — and on an order with no lines.
   No log line written here: 054's trigger records "Removed N × …" per line.
   **THEN THE FOOTER WAS REARRANGED** (Mark, same day): Add item · Add Line ·
   Clear items, the last two `SMALL_BUTTON_CLASS`. "Add a line by hand", an
   underlined link after both, became the small **Add Line** between them.

   **A LETTER BOX TAKES SEVERAL LETTERS SINCE 2026-09-22** (Mark: "instead of
   adding an H, then adding an A, then adding a P… we could instead enter
   H, A, P"). `parseLetters` in `lib/specialOrderLines`, read by the chooser's
   row box AND its "Something else" box. **COMMAS SEPARATE AND NOTHING ELSE
   DOES** — offered splitting `HAPPY` letter by letter, Mark chose "consistency
   over convenience", so a comma-free entry is one character exactly as before
   and `OP`, `AB` and `<3` never change meaning. No character in the set is a
   comma. One line per letter in the order typed, repeats kept (a second P is a
   second line, the word's sequence being the point), consecutive `sort`
   numbers, the qty box applied to each, and ONE insert for the whole list so a
   refusal adds none of the word rather than half. The row box lost its
   3-character cap and widened to `w-40`. Fixtures cover the space-is-not-a-
   separator rule and were checked by splitting on whitespace too (one red).
   **SPACES SEPARATE TOO SINCE 2026-11-12** (Mark: "let spaces split too",
   after typing `S T R I K E R S` on SO-10220 and getting one line). Split on
   any run of commas and whitespace. A run of characters with no separator is
   still ONE character, so `STRIKERS` solid is one line and `OP`, `AB` and
   `<3` keep their meaning; no character in the set holds a space either.
   The space-is-not-a-separator fixture became its opposite.

   **AND SHOW IS A RANGEPICKER — 2026-09-20** (Mark: "convert the show picklist
   to a rangepicker"). With the two non-time options gone to Status, what was
   left of that menu was four words for date windows, and the app already has a
   control for one on five other lists.
   **IT IS STILL A DIMENSION, WHICH IS WHAT BUYS THE CONVERSION FOR ALMOST
   NOTHING.** `parseFilterValues`, `filterHref` and the view cookie all read the
   dimension list, so the window still travels in the URL and survives a hard
   load exactly as it did — `FilterMenus` is simply handed every dimension BUT
   this one, and a `RangePicker` is drawn in its place. A dimension nobody
   draws a menu for is still a filter. `?view=past` and `?view=all` keep
   working, so the desk start links needed no second edit.
   **ONE TOKEN, BECAUSE THE WINDOW IS A SERVER FILTER.** `lib/specialOrderRange`
   turns `view` into dates, and the QUERY and the PICKER each ask it. This is
   the fix for a warning `page.tsx` has carried since the list was built — the
   server's idea of the window and the filter's "must match — a window that
   disagrees with the filter shows an empty list and blames the filter for it" —
   which was kept true by hand and by a hard-coded month of slack. It is also
   what makes the calendar work at all: the old window was a month back at its
   widest unless you said `past` or `all`, so a range tapped in 2024 would have
   filtered rows the server never loaded.
   **CHANGING THE RANGE PUSHES; every other control still replaces.** The PO
   list's lesson in its own words, and the reason `setFilters` runs beside the
   push: the push re-renders the server component without remounting this one.
   **TWO PRESETS ARE OPEN AT ONE END AND SAY SO WITH A SENTINEL.** `DateRange`
   is a closed pair and Upcoming and Past are not, so they are bounded at 1900
   and 2999 — dates no donut order will carry — which keeps them ordinary ranges
   everywhere else: the calendar paints them, the server compares them, and
   `matchingPreset` puts the WORD back on the control's face. Past ends
   YESTERDAY, so today belongs to exactly one of the two.
   **`accepts` IS A ONE-LINE WIDENING OF `lib/filterMenus`.** A calendar pair is
   `2024-01-01..2024-03-31`, which no list of options can hold, and
   `parseFilterValues` validated against options — so a custom range would have
   survived being picked and not survived being bookmarked.
   **TWO BUGS THE FIXTURES FOUND, NEITHER BY REVIEW.** A digit-shaped token
   (`2024-13-45`) matched the pattern, and this value is interpolated STRAIGHT
   into `event_date.gte.…`, so a typo in the address bar would have come back as
   a Postgres date-parse error in place of the whole list; it now falls back to
   the resting view. And the bar's **Clear** hands back a record with no `view`
   in it, which would have dropped the window to Upcoming client-side only while
   the server still held a year of past orders — the exact empty list above.
   Clear now keeps the window, which is also the right reading: it clears the
   MENUS, and the range wears its own ✕.
   **`upcoming` LOST TWO QUESTIONS IT SHOULD NEVER HAVE ASKED.** It had matched
   `kind === "order" && status !== "cancelled" && event_date >= today` — three
   questions in one option. Show answers WHEN: a cancelled order still happens
   on its day, and Status is where you say you would rather not see it.
   The generated PostgREST filter was checked by building the query and reading
   its URL: `or=(and(event_date.gte.…,event_date.lte.…),event_date.is.null)`.

   **SHOW ANSWERS "WHEN", STATUS ANSWERS "WHAT STATE" — 2026-09-20** (Mark:
   "move 'unpaid' from the show picklist to the status picklist", then "move
   'needs attention' from show to the status picklist too, and any others that
   aren't time based"). Show had carried Needs Attention and Unpaid beside
   Upcoming, Tomorrow and Past on the argument — written into this file — that
   they "answer the same question the other five options do". **They do not, and
   the cost was a filter you could not express**: one menu holds one answer, so
   picking Unpaid silently threw away Upcoming, and the two are questions you
   want to ask at the same time. Status now reads Lead · Quote · Invoice ·
   Order · Cancelled, a rule, then **Needs Attention · Unpaid** — the derived
   pair below the stored five, with Needs Attention first because it is the
   wider net (an unpaid order whose event has gone by is one of the things it
   catches). Both matchers moved verbatim: `attention.has(r.id)` is decision
   19's own map, the one the to-do column paints from, and Unpaid is
   `countsAsOwed` + a balance, which is what both customer screens already ask.
   **THE DESK START LINKS GAINED `view=all`, AND THAT IS A FIX.** They pointed
   at `?view=attention`, which REPLACED the default Upcoming window and so
   showed overdue orders. Split across two menus, `?status=attention` alone
   would have left Show on Upcoming and hidden exactly the orders those two
   lines count — the ones whose event has gone by unpaid or unprinted. `all`
   also widens the SERVER window (`page.tsx`'s `showAll`), which `attention`
   never did, so the link now reaches orders the old one could not load at all.

   **A RATE IS TYPED AS A PERCENTAGE SINCE 2026-09-20** (Mark, on the Payments
   tab: "it seems like we should enter a whole number and let the app convert it
   to a decimal. I intuitively typed 20 for a percentage instead of .2. I think
   others would as well"). He is right, and **the cell had been telling him so**:
   it rested on "20%" and its editor wanted `.2` — two units in one control. 20
   into Discount stored 20, which is a **2000% discount** and would have taken
   the order below zero.
   **NOTHING NEW WAS INVENTED. `InlineValue.scale` ALREADY EXISTED** and its own
   doc describes this exact failure — "showing 0.50 at rest and putting 30 in
   the box the moment you click it invites someone to type an hour figure into a
   minutes column" — written for `unpaid_break_minutes` in August and never
   applied to a rate. `lib/percent` is the fraction↔percent pair plus the label,
   and the three cells that needed it now carry `scale` and `format` TOGETHER,
   because either alone is a cell in two units.
   **IT DOES NOT GUESS.** "Over 1 means a percentage" would read 20 and 0.2 as
   the same thing, which works until somebody means half a per cent. 0.2 typed
   here is two tenths of one per cent, and the cell then reads "0.2%" — the
   display and the box agree, which is the whole fix.
   **THE LOCATION'S TAX RATE CAME ALONG**, which is the one place this went
   past the Payments tab. It is the identical trap on the same quantity, and it
   is the column the order's rate is SNAPSHOTTED FROM — leaving it in fractions
   would mean two screens asking for one number in two units. Its local
   `percent()` helper is gone.
   **AND `scale` NOW TOLERATES A NUMERIC STRING**, which is not politeness: it
   is the `labor_rate` lesson that `lib/specialOrders`'s own `n()` exists for.
   PostgREST hands `numeric` back as a STRING often enough, and `row.tax_rate as
   number | null` is a CAST that converts nothing — so without it the scale
   would silently not apply and the cell would rest on "0.0975%".
   Rounding is deliberate at both ends: `0.07 * 100` is `7.000000000000001`, and
   that is what would land in the edit box. Nine fixture cases, four of which go
   red when the conversion is removed.
   **"Discount (rate)" IS NOW "Discount (%)"** (Mark, same day), which pairs it
   with "Discount ($)" directly above: two rows asking one question in two
   units, each label naming its own. Tax rate keeps its name — it has no sibling
   to be told apart from.

   **"NEW ORDER…" IS ON THE RECORD'S ACTIONS MENU SINCE 2026-09-20** (Mark: "add
   a 'New Order…' option to the navmenu on the special order detail page").
   **It is the LIST'S dialog, not a second one** — `NewSpecialOrder` gained
   `ScheduleProduction`'s render-prop idiom, so it keeps its own state, its own
   dialog and its own insert and hands the menu a row instead of drawing a
   button. A create form written again on the record is exactly the "second
   version that never behaves quite like the first" the conventions warn about,
   and this one would have had to learn pickup/delivery twice.
   **IT LEADS THE MENU** (Mark, same day: "'new order…' should appear at the top
   of the actionmenu"). It sat above Duplicate for a few hours, on the argument
   that those two are the pair that end with a DIFFERENT order on screen. The
   top is better, and for the same reason read the other way round: it is the
   one row here that is not about this order at all, so it belongs before the
   menu starts talking about this one — and it is the row you reach for while
   the last order is still open, which is to say without reading the menu.
   **THE RULES NOW FALL OUT OF A LIST OF GROUPS**, empties dropped first and a
   rule above every group but the first. That replaced three hand-made
   conditionals, each of which had to know what might be above it: on a template
   there are no documents and no QuickBooks row, so the first group would
   otherwise open the menu with a line drawn across the top of nothing.
   **The two labels differ on purpose**: the list's button says "New special
   order" beside a heading reading SPECIAL ORDERS, where the word would be said
   twice; the menu row says "New Order…" above "Duplicate", where it has to name
   the noun it makes. Title Case with an ellipsis, like every row that opens a
   dialog.

   **THE CREATE DIALOG ASKS PICKUP OR DELIVERY SINCE 2026-09-20** (Mark: "give
   the user the option for pickup or delivery. If delivery, allow the user to
   enter the delivery address as well"). **It earns its place by the create-
   dialog rule** — a field makes the cut when something BREAKS without it, not
   when it would be nice to have. `fulfillment` is `not null default 'pickup'`,
   so a delivery taken on this form started life claiming to be a pickup, and
   everything downstream believed it: `tabsFor` hides the Delivery TAB, so there
   was nowhere to type the address; `stageState` returns null for
   `delivery_scheduled` on a pickup, so the attention queue never chased the
   booking; and both PDFs print "PICK UP TIME" over an order nobody is
   collecting. Three silent failures, fixed by one tap at the moment the phone
   rings.
   **IT IS ASKED OF EVERY KIND**, unlike the two halves of "when". The column is
   `not null` on all three, Duplicate carries fulfillment across, and a standing
   wholesale account is the likeliest delivery in the building.
   **KIND NO LONGER SITS ALONE.** It had the row to itself as "the switch"; the
   new field is the second switch — Kind decides whether the date and time are
   required, Pickup / delivery decides whether an address is asked — so the two
   of them pair, and every row below stays a real pair rather than three fields
   wide with a hole in it.
   **THE ADDRESS IS OPTIONAL AND FULL WIDTH.** Mark asked to "allow" it, and an
   order taken over the phone often has a date and a customer long before it has
   a street, so `ready` is untouched and nothing can stop a delivery being
   created. Full width because "1638 Colorado Blvd, Los Angeles, CA 90041" is 44
   characters and not a half-column value. SINGLE LINE where the record's own
   cell is `multiline`, matching the public inquiry form: a textarea in a dialog
   invites a paragraph nobody wants to read back off a kitchen sheet. It sits
   with Pickup shop and Kitchen rather than under its own switch two rows up —
   those three are one question asked three ways.
   **`deliveryFields` IS THE ONE RULE WORTH A FIXTURE**, and it says an address
   belongs to a DELIVERY and to nothing else — the app's side of migration 058's
   `case when v_fulfillment = 'delivery' then v_address else null end`. It
   matters because the dialog KEEPS what you typed when you flip back to Pickup
   (a mis-tap should not silently delete an address), so without it the row
   would store as a pickup carrying a delivery address: true on the Info tab,
   with no tab to show it on. It also floors anything that is not `delivery` to
   `pickup` rather than passing it through, because the column is
   `check (fulfillment in ('pickup','delivery'))` and a check-constraint refusal
   is the one failure `InlineValue` cannot explain. Six cases, verified by
   breaking the guard and watching two go red.
   **The customer record's "New order for them" is UNCHANGED** — it is a
   one-click stub with no dialog, so it keeps the column default, exactly as
   before.

   **THE PAID DATE OFFERS TO SETTLE THE BALANCE SINCE 2026-09-19** (Mark:
   "when we set a paid date and the order is still unsettled/has a balance due,
   we should offer to create a payment for the order so it becomes settled") —
   the mirror of the offer that has run the other way since 2026-08-21, where
   recording the money offers the date. Both directions exist because the two
   facts are entered from two tabs and either can come first; together they are
   what stops a record saying it was paid over a balance nobody cleared, which
   is precisely the disagreement the new PAID chip would otherwise put on
   screen beside "$1,125.00 due".
   **IT IS A LINE IN THE SAME DIALOG, NOT A SECOND ONE.** `whatFollows` returns
   everything at once for exactly this reason — a second prompt reads as the app
   second-guessing the answer you just gave — so setting the paid date on an
   unsettled invoice asks one question with three ticks: record the payment,
   move to Order, set the Print Order to-do. **The money is FIRST in the list**:
   the ladder is bookkeeping, the balance is money.
   **THE CONSEQUENCE TYPE IS NOW A UNION**, and `payment` is the only member
   that is not a column on `special_orders`. `Consequence` = `ColumnConsequence`
   | `PaymentConsequence`, the latter carrying an `amount` and an `on` rather
   than a `value`. That is what makes `WorkflowOffer` handle it — the compiler
   refuses `patch[c.column] = c.value` until it does — and it is why
   `statusCatchUp` now returns the narrower `ColumnConsequence`.
   **THE AMOUNT AND DATE ARE DERIVED; THE METHOD IS LEFT BLANK.** The app knows
   what is outstanding and the day somebody just said it was paid. It does not
   know how the money arrived, and "Square Invoice" — right on 1,188 of 1,190
   real payments — would still be a guess written into a record of money
   received. `OrderPayments` shows the method as an inline cell, so the one fact
   the app cannot know is the one left for a human.
   **THREE WAYS TO GET NO OFFER, AND EACH IS A REAL ORDER** (`settlingPayment`,
   all fixture-tested by breaking the guard and watching the case go red):
   no money passed — `afterPaymentSettled` deliberately passes none, because a
   payment just landed there and proposing another is proposing to take the
   money twice; **`ignore_balance`** — decision 13's wholesale account is billed
   weekly in arrears, and Cafe Knotted has seven of those days a week, every one
   carrying a balance on purpose; and nothing outstanding, which is `<=` half a
   cent rather than `=== 0` so that a CREDIT (an overpayment, where "record a
   -$4.00 payment" is not a thing to offer) and a third of a cent of float
   arithmetic both stay off the screen. The broken-epsilon run proved the last
   one earns its keep: it offered a **$0.00** payment.
   **`WorkflowOffer` TAKES A REQUIRED `orgId` NOW**, which is why two components
   that can never raise a payment gained a prop they do not use. Design rule 1's
   failure mode is an insert that omits `org_id` and reports "new row violates
   row-level security policy" — a message that sends you to read policies when
   the fault is a missing column. A required prop makes the compiler ask first.
   **TWO WRITES, AND THE MONEY GOES FIRST.** The dialog is no longer one
   statement. A payment that lands without the status move leaves the catch-up
   offer to propose it; a status move without the payment leaves an order
   reading "Order" over an unsettled balance, which is the state this whole
   consequence exists to prevent. A failed insert writes nothing else, and
   `recorded` is a REF rather than state so that pressing "Do it" again after a
   failed status move cannot take the money twice.

   **THE STATUS AND "PAID" ARE CHIPS BESIDE THE TITLE SINCE 2026-09-19** (Mark:
   "add a chip next to the page title that says the status in yellow, and a
   chip that says 'Paid' in green if the order is paid"). `PurchaseOrderDetail`
   already wore one — same box, same type, same `gap-4` row — so this is the
   second record screen adopting a badge the first one settled, not a new part:
   the layout half of the class string is a local `CHIP` const and each chip
   states its own colours, which is CLAUDE.md's rule for a shared class string.
   **THE STATUS MOVED OUT OF THE LINE BELOW rather than joining it.** It had
   been plain text in `#9469 · Order · 2026-01-09 · …`; the same word twice,
   20px apart, reads as two facts. That line keeps the KIND for a template or a
   standing order — `#9762 · Standing order · …` — which has no status to chip
   (decision 3), so the chip and the word are never both on screen.
   **ONE YELLOW FOR EVERY STATUS, not a colour per rung.** Yellow is the app's
   "worth your eye" mark and the chip is here to be read at a glance; a
   five-colour ladder would make the colour the message and leave the word as
   decoration. Green is spoken for by Paid.
   **PAID IS THE `invoice_paid_at` STAMP** — what the list's Paid stage column
   and the progress ladder's "Invoice paid" rung both mean by the word.
   Deliberately NOT `isSettled`, which counts `ignore_balance` (decision 13's
   weekly-statement escape hatch) as settled: a wholesale day that has not been
   billed yet is not a paid order, and a green chip saying so would be a lie on
   every Cafe Knotted record. The money keeps speaking for itself on the line
   below, where an outstanding balance still prints as "$X due" in `text-accent`
   — so the two facts stay separable, which is the whole reason there are two.

   **(o) THE RECORD LOST ITS PINNED BAR, THE DOCUMENT PICKER, AND THE COLUMN
   UNDER THE MONEY** (Mark, 2026-08-19, three layout notes in one).
   **THE COMMANDS ARE LEVEL WITH THE TITLE** — right-aligned in the identity
   block's own row, and the "Commands" heading is gone with the move. They went
   there in two steps the same day: first out of `ui/StickyFooter` and into the
   Info tab's top-right quadrant ("move the buttons pinned to the bottom to
   above the customer quadrant"), then up one more level ("remove the title
   'commands' and move the buttons up a level so they're even with the title
   area"). Only the final arrangement is in the code; the intermediate one is
   recorded because its cost is what the second step bought back.
   Three things this settles.
   `ui/StickyFooter` is gone from this screen, and with it the spacer every tab
   was paying for whether or not you were going to press anything.
   **The heading went because a row of seven buttons is self-evidently a row of
   buttons** — `OrderActions` made that argument when it lost its own — and a
   caption over it spends exactly the vertical space the move was meant to give
   back.
   **And they are on EVERY TAB again**, because the identity block sits above
   the tab switch. The quadrant version was Info-only, which meant emailing a
   quote from Items took a click on Info first; that consequence is retired.
   The row is `items-start`, so the buttons line up with the TOP of the title
   rather than centring against a block whose height changes with the attention
   sentence — measured, the Preview button's top and the `h1`'s top are the same
   pixel. The two button rows **right-align beside the title and left-align once
   they wrap under it** (`items-start xl:items-end`): right is what makes a
   cluster read as one block when both rows end on the page margin, and wrong
   under the heading, where it indents the shorter row from the heading's own
   margin for no reason. The wrap happens between 1024 and 1280, which is where
   the breakpoint is. Measured: 1440 and 1280 level and unwrapped with both rows
   ending on the margin; 1024 wrapped with both rows starting on it; no
   horizontal overflow at any of the three.
   **THE DOCUMENT PICKER IS GONE AND EACH VERB IS A MENU OF THE FOUR
   DOCUMENTS** ("Delete the document selection picklist, then make Preview,
   Download, and Email… picklist buttons… Same functionality, one less
   button"). The picker held STATE, which is the thing this fixes rather than
   the button count: you chose Invoice, pressed Preview, came back a minute
   later and the bar still said Invoice, so the next Email went to whatever you
   had been looking at. Folded into the verb it is one gesture and leaves
   nothing selected — press Preview, pick Quote, and that is the sentence. It is
   **`ui/MenuButton`, NOT a `PickList`**, and the distinction is what the choice
   MEANS: a PickList chooses a value that stays chosen and shows which one is
   current; these are verbs. That control is `ui/RowMenu` lifted out rather than
   a second anchored panel — the two-pass placement, the flip near the window's
   foot, the close-on-scroll and the `z-[70]` are not worth learning twice.
   `kind` survives as state only because the compose DIALOG needs to know what
   it is sending; it is set by the act that opens it. **The popup gotcha still
   holds and still works**: `MenuButton` closes synchronously inside the click,
   so `openWindowNow()` is still inside the gesture.
   **Each of the three wears the caret** (Mark: "the new document picklist
   buttons should have the arrow glyph to indicate it's a picklist"), and the
   glyph itself moved to `lib/anchoredPanel` as `MENU_CARET` so `PickList` and
   `MenuButton` cannot draw the same affordance two ways. Its SIZE and COLOUR
   deliberately stay at each call site: a PickList trigger hovers to a pale wash
   where `text-muted` reads fine, and a command button fills BLACK, where a
   fixed grey would go dark-on-dark — so this one is `currentColor` at 60%.
   It is **opt-in, and `RowMenu` does not take it**: `⋯` already means "there is
   more here", and a caret beside it is the same claim twice inside a 36px
   square.
   **PAYMENTS AND MONEY HAVE THEIR OWN TAB SINCE 2026-09-16** (Mark) —
   Info · Items · Payments · Notes · Delivery · Documents, every kind of record
   included (a template's Money block is what a duplicate inherits). The Items
   tab keeps the lines, sticky column labels, and a pinned footer holding Add
   item and the Items total, which borrows the lines' own `colgroup` so the
   figure sits under Total. The paragraph below still describes the pair's
   arrangement, now on the Payments tab.
   **PAYMENTS LEFT, MONEY RIGHT ON THE ITEMS TAB.** Stacked, the payments table
   sat a screen below the balance it settles. They shipped Money-left first and
   were swapped the same day ("move the 'money' section… all the way to the
   right of the page, and the payment… all the way to the left"), which is
   better than it was: the lines table above ENDS in a money column against the
   right margin, and Money's own figures are a column of amounts against a right
   margin too, so on that side they continue the page's one vertical rule of
   numbers instead of starting a second one 400px to its left.
   **Money is sized to its CONTENT and Payments takes the rest**, rather than an
   even split — the recipe record's Costs-pane call and its reason: Money is
   label/value pairs set `justify-between`, so half of a 1150px column becomes
   500px of white space between "Delivery charge" and "$49.50", where a table
   with a free-text Note uses every pixel. Payments being the FLEXIBLE one is
   also what holds Money on the right margin when that table stops at its own
   `max-w`.
   **MONEY IS TWO COLUMNS INSIDE ITS OWN BLOCK** — tax rate through ignore-the-
   balance on the left, Items through Balance on the right, which is the two
   `dl`s exactly as they were written: what you SET beside what it COMES TO. It
   was briefly stacked, on the day the block became half a row and the pair
   would not fit; a `max-w-[32rem]` is what buys it back, and the block still
   sizes ITSELF rather than taking a share of the row, which is what keeps its
   right edge on the page margin. `max-w` and not a fixed `w`, because below
   `xl` it is stacked at the full width of the page where two 400px tracks would
   reintroduce the white space this is avoiding. Measured with real figures: two
   201px tracks, no label wrapping.
   **THE SWITCH HAS NO SENTENCE BESIDE IT.** "Wholesale days are billed weekly,
   not per order" was one REASON somebody might reach for Ignore the balance,
   not what it does — so on every other order it was a sentence about somebody
   else's order. Its accessible name still says what it does.
   **ONE DOM ORDER AT EVERY WIDTH, no `order-*` classes**: below `xl` you read
   Payments then Money, which is the price of keeping the visual order and the
   tab order the same thing. Measured at 1440: Payments starts at 240 and Money
   ends at 1392, which are exactly the lines table's own two edges; at 1024,
   stacked, Payments first; no horizontal overflow at either.
   **THE LINES TABLE'S COLUMNS DRAG TO RESIZE, AND IT IS STILL NOT A
   `DataTable`.** Worth stating, because the convention says every list is one.
   Two things this table does that the component cannot: a line is DRAGGED TO
   REORDER (`useRowDrag`, the ⠿ grip — a special order's line order is
   meaningful, and FileMaker's slots are where it comes from), and the last row
   is a SUBTOTAL spanning most of the width. Teaching `DataTable` row-drag would
   touch fifteen screens to serve one, which is the same reasoning that leaves
   `/order-guide` and `/cleanup` hand-rolled.
   What it does NOT hand-roll is the resizing: `useResizableColumns` and
   `catalog/ColumnHeader` are the shared primitives UNDERNEATH `DataTable`, so
   the grip, its Safari fixes, the persistence and the "Reset column widths"
   footer behave here exactly as on every list. Widths are WEIGHTS turned into
   percentages of the visible total (the fluid-column rule), the table is
   `table-fixed` — without which a `<col>` width is a suggestion the browser
   ignores — and **no column sorts**, because the ORDER IS THE DOCUMENT and a
   click that reordered it would fight the drag handle beside it.
   That last part surfaced a bug in the shared header: **`ColumnHeader` drew its
   resting `↕` on every column, sortable or not.** The marker is a promise, and
   on a column with no `onSort` it is one nothing keeps — equally wrong on every
   CONTROL column, which has never had an `onSort` either. It is now conditional.
   **AND THE LINES TABLE'S NOTE IS ITS SECOND COLUMN**, where it used to sit
   between Tax and Total. It belongs beside the thing it is about — `"H".
   Chocolate glaze with rainbow sprinkles` is a sentence about the item on its
   left — and moving it out of the middle lets Qty · Price · Tax · Total run as
   one unbroken band of figures against the right margin. Item and Note are both
   unsized, so they share whatever the four fixed columns leave.

   **(m) THE CREATE DIALOG ASKS WHO IS ORDERING, not who to call** (Mark,
   2026-08-18: "we should be able to set the customer when creating a special
   order. Remove the contact, phone and email and add the ability to link or
   create a new contact"). Those three boxes wrote `contact_*` — the DAY-OF
   contact, which on a corporate order is whoever is running the party and is
   genuinely a later detail. WHO IS ORDERING is what you know when the phone
   rings, and it was the one thing the form could not record. All three survive
   on the record.
   **`CustomerPicker` WRITES NOTHING.** A create dialog that has already made a
   customer by the time you press Cancel is a dialog that lies about what Cancel
   means, so a new customer is held as a DRAFT and `createSpecialOrder` writes
   it in the same act as the order — which also makes it impossible for an order
   to end up pointing at a customer that failed to save. Verified: typing a name
   into the form leaves `customers` at 5,874, and only Create moves it.
   The QUERY lives in `lib/customerSearch` because two screens ask it — this and
   the record's `LinkCustomer` — and it is the half with a rule in it. The UI
   differs legitimately; the search must not.
   **(k) AN ORDER COULD NOT BE GIVEN A CUSTOMER** (Mark, 2026-08-18: "how am I
   supposed to link a customer to the order?"). The only writer of
   `customer_id` in the whole app was "New order for them" on the customer
   record, which sets it at CREATION — so the link existed in one direction
   only, and an order that began as a lead (every phone order, and everything
   decision 18's inquiry form will create) said "None linked" forever with
   nothing to press. `LinkCustomer` is `InventoryItemPicker`'s shape, built for
   the same reason that one was.
   A SEARCH BOX, not a `PickList`: there are 5,874 customers and a picker loads
   its options up front. It searches five columns in one `or()` — and **the
   phone is matched on its DIGIT RUNS rather than as text**, which is not
   fussiness: stored `(323) 337-7966`, pasted `(323) 337`, and a plain `ilike`
   finds NOTHING, because the parentheses have to be stripped to keep them out
   of PostgREST's `or` list and stripping them leaves spaces the record does not
   have. `*323*337*` is indifferent to punctuation, which the real data needs —
   it holds `3233833742`, `310.721.5994` and `323) 485-2621`.
   It also offers **New customer from this order's contact**, because the common
   case is somebody ringing who turns out to be new and whose name and number
   are already typed into the order; sending them to `/customers` to type it a
   second time is the transcription the customer record exists to avoid.
   **(l) WHEN IT IS WANTED IS REQUIRED ON A REAL ORDER** (Mark, 2026-08-18).
   The create form asked for a title and nothing else, on the reasoning that a
   lead acquires the rest as the conversation happens. True of the customer, the
   lines and the money; false of WHEN — the kitchen sheet prints the pickup time
   as its most prominent field, the attention queue measures every threshold in
   days before the event, and an order nobody can date cannot be scheduled or
   chased. **The date is required with it**, which is forced rather than chosen:
   a time with no date says nothing. **Both are asked only of `kind = order`** —
   a template is a shape with no event and a standing order recurs by weekday,
   so demanding a date would make those two kinds uncreatable. The form had no
   time field at all before this; `ui/TimeField` is new and in the parts table.

   **(i) "ALSO THAT DAY" IS SCOPED TO THE KITCHEN** (Mark, 2026-08-17: "I
   assume you're only displaying orders for the same kitchen" — it wasn't).
   The block exists to stop a supervisor double-booking a KITCHEN, so another
   shop's night is not context, it is noise that inflates the count. Measured
   on 2026-08-16: order 9885 is DF01 and two of the four it listed were DF02,
   so half the block was somebody else's work.
   **Unassigned orders come too, and are marked**: 1,403 of the 8,329 real
   orders carry no kitchen, and they are load that will land somewhere —
   hiding 17% of the history would understate the day while looking complete,
   which is the failure this block exists to prevent. An order with no kitchen
   of its own has nothing to scope by, so it sees every kitchen and says so.
   Each row also carries its STATUS, in WEIGHT rather than colour — a
   committed `order` in full ink, a lead or quote muted. Colour is reserved
   for a state that is wrong or wants an eye and a lead is neither; dimming the
   whole ROW is refused for the Locations list's reason, that greying text you
   can still click reads as disabled and lies.
   **(h) THE INFO TAB IS FOUR QUADRANTS, ONE SECTION EACH** (Mark, 2026-08-17:
   the stacked column "just looks like a wall of text"), with FileMaker's own
   EVENT INFO tab as the reference:
   **Details · Customer** on top, **Also that day · Completion dates** beneath —
   the two panes that GROW at the bottom, where they can run as long as they
   like. Mark set that arrangement; the first cut stacked Customer over
   Completion dates and put the log bottom-right, which made the right column
   494px of a 588px frame and left the log FIFTY-FOUR PIXELS.
   **The log moved to the Notes tab**, which is what freed a quadrant — and is
   the right home for it: notes want WIDTH (they are paragraphs), the log wants
   HEIGHT (two hundred entries), so `OrderSplitLayout` puts them side by side
   and neither is under the other. Info stops paying for 200 log rows too.
   **DELIVERY IS NOT A TAB FOR A PICKUP ORDER** (Mark: "Delivery being on its
   own is weird but not sure where it fits"). It was weird because **6,842 of
   the 8,330 real orders are pickups**, and for those the tab held a two-cell
   toggle and one sentence — four times out of five, a tab leading nowhere. The
   CHOICE moved into the Details quadrant beside Pickup shop, where it is a
   fact about the order rather than a delivery detail, and `tabsFor` shows the
   tab only when that cell says delivery. Switching the cell makes it appear, so
   nothing hides behind a state you cannot reach.
   `components/specialOrders/OrderInfoLayout` measures the frame with
   `useExactViewportHeight` (the recipe record's hook, `xl`-gated, 420px floor)
   and each column's LAST pane takes the slack and scrolls its own rows.
   TWO COLUMNS OF STACKED PANES rather than a literal 2x2 grid, which is
   `RecipeInfo`'s shape and reason: a grid ties both bottom cells to one row
   height, so a long log would stretch the empty pane beside it.
   Three things this cost, each found by measuring rather than reading:
   **`overflow-y-auto` on the growing pane is load-bearing** — without it
   `xl:flex-1` gives the pane a box, the log simply overflows it, and the page
   runs to 1402px inside a 588px frame, which is the arrangement the layout
   exists to replace. **The top blocks decide whether the bottom ones exist**:
   Customer + Completion dates came to 494px of a 588px frame and left History
   FIFTY-FOUR PIXELS, a heading and nothing else — which is why the dates moved
   to the bottom-LEFT quadrant. And **inline labels were tried everywhere and
   kept only for the dates**: at ~272px per sub-column a 128px label track
   leaves too little for a name or a phone, so those wrap; the dates are short
   values and stay inline, which is what makes that block compact.
   **NOTES IS ITS OWN TAB** (FileMaker has one) — five multiline document notes
   are a screenful and they pushed the log below the fold. **The commands moved
   to a `ui/StickyFooter`**, FMP's bottom row: on the Info tab they sat under
   the log, so Delete was two hundred entries down the page.
   Known residue: at 1440x900 the page still scrolls ~32px. Nothing is hidden
   and every pane fits; it has not been chased down.
   Also: `ui/FilterMenus` gained a **`trailing`** slot (right-aligned; on its
   own line ABOVE the menus since 2026-08-21, in the row until then) for a
   list's create command — `EmployeesList` had the
   same slot before the control existed. And `/special-orders` and `/customers`
   join `/employees` in `InactiveLocationGate`'s exempt list, because decision 8
   makes them deliberately ORG-WIDE.
   The rest of this entry is the design as specced; it was settled in
   conversation with Mark against the fresh exports
   (`FMP Export/Special Orders/`, re-exported the same day after the first
   export proved to be an 18-month-stale copy — check `max(OrderID)` ≈ 9887+
   before trusting any future re-export), fifteen screenshots, four real
   generated PDFs for order 9885, and three real inquiry emails.
   The decisions in one line each: full migration (two ERAS — items in
   ␝-separated 20-slot repeating fields before Aug 2021, real OrderItems rows
   after; payments as rows only since Mar 2022, `Spent_c` synthesized into one
   legacy payment where no rows exist); FMP's one `Order_Type` field splits
   into **`kind`** (order | template | standing_order) × **`status`**
   (lead → quote → invoice → order, + cancelled); money DERIVED from lines +
   stored inputs, never stored totals; Square invoicing stays MANUAL in v1
   with `external_ref` seams for Square/QBO later (Mark, 2026-08-16); to-do is
   a manual field the app may hint at but never writes; items are editable
   COPIES of production items and **`Misc*` lines never reach the kitchen**;
   scheduling production inserts a real `production_schedules` row through
   040's `source='special_order'` seam (schedule line `item_id` stays NOT
   NULL — a schedulable line must link a production item, the custom name
   riding the snapshot columns); RLS is **supervisor+ on every verb including
   SELECT, customers too** (PII, 020's reasoning); inquiry emails (Square web
   form → specialorders@donutfriend.com) parse via a `parse-inquiry` Claude
   edge function as a PROPOSAL; outbound mail sends as specialorders@ through
   a second org-level provider config and threads by
   `In-Reply-To`/`References` (the stored `Email_Token` was the inbound
   SUBJECT — a threading kludge, retired); **standing orders (= wholesale,
   e.g. Cafe Knotted 370 M–Th / 700 F–Su, billed weekly in arrears)
   MATERIALIZE THEMSELVES on a 14-day rolling horizon** (BUILT 2026-09-08,
   migration 099 — read that entry, which corrects this line in one place) —
   no cron and no manual Instantiate (Mark forgot it in FMP):
   `ensure_standing_orders_materialized` is called from the list AND from
   the generate-schedules dialog, idempotent on `unique (standing_order_id,
   event_date)` where a CANCELLED day still blocks re-creation (cancel,
   never delete, or the donuts get ordered again), and the migration
   materializes NOTHING. **It is INVOKER, not the definer this line
   predicted** — 068's argument, so every insert flows through 051's own
   supervisor+ policies; pics + documents merge into one attachments
   card on a new `special-order-attachments` bucket; **the customer approves
   a quote on a public tokenized page** (`/q/{token}`, proxy-exempt like
   `/welcome`; typed-name clickwrap; the token is minted at SEND time bound
   to the exact PDF sent, spent by approval, superseded by a re-send; two
   definer RPCs deliberately granted `anon` and nothing else reachable —
   print/sign/scan survives as the manual lane); **the front door is OUR OWN
   public `/inquiry` form** (Mark, 2026-08-16 — the Square web form and its
   email layer retire; submission creates a Lead directly via a third
   deliberate anon-granted definer that never reveals whether an email is a
   known customer, and the confirmation email from specialorders@ becomes
   the thread root), with an optional **build-your-box picker** over
   production items curated by a new `show_on_inquiry_form` flag (default
   FALSE — opt-in, the catalog holds Scrap), picked lines landing as real
   order lines on the lead, totals labelled ESTIMATE, the free-text
   description always beside it, email paste-and-parse kept as the fallback
   lane; the list carries a DERIVED **needs-attention tier** (each order
   names its reason in words; the manual todo overrides on display; nothing
   stored); weekly **wholesale statements** are a one-tap rendering command
   on the customer record (Cafe Knotted is billed weekly in arrears today,
   by hand); the **rush fee suggests itself** inside the two-business-day
   cutoff (receiving's `→` idiom, never auto-written — only 795 of 5,198 v1
   orders ever carried one); **approve-and-pay via the Square API is the
   named first post-v1 feature** and nothing in v1 may make it harder;
   numbering seeds at
   10000 (FMP max 9887; `legacy_id` is NOT unique — 5 duplicated OrderIDs);
   customers migrate WITHOUT the plain-text CC fields, ever.

**A CUSTOMER INVOICE CAN COLLECT THROUGH QUICKBOOKS (2026-09-24, migration
131)** — Mark is trying QuickBooks Payments against Square, for special orders
and wholesale alike. `customer_invoices.processor` (Square by default, set on
the draft, locked once sent); a QuickBooks invoice is pushed at Send and our
email carries QuickBooks' pay link instead of `/pay`; the payment returns by
Intuit webhook and settles the orders through `allocate_customer_invoice_payment`
exactly as a pay-link payment does. The full decisions and setup are in
`docs/history/04l-quickbooks.md`.

**THE DOCUMENTS ARE REDRAWN IN THE APP'S OWN DESIGN LANGUAGE (2026-09-25).**
Mark drafted them on `/forms` one at a time — quote, invoice, receipt, kitchen
order, customer invoice (one order and weekly), statement — and then: "these
are all superior to what we are currently using. Wire them to send." The new
set REPLACED `components/specialOrders/pdf/SpecialOrderPdfs.tsx` under the same
export names, so Send, the `/q` signed quote, the customer invoice's Send, the
statement, the QuickBooks attachment and the production packet's kitchen
sheets all switched at once. The FileMaker-faithful set (and its verification
against order 9885's four PDFs) is in git history at `ac727f0c`.
Same data and fields; what changed is the look — black masthead band, page
and section headings, grey caps labels over black values, rule-free rows,
size classes as black group bands, ISO dates, terms in sentence case (they
were upper-cased), boxes only where somebody writes, totals in a Classic Mac
window with the one yellow fill on what is owed (gone once settled).
**Two deliberate changes of CONTENT, not just look:** the kitchen sheet's
allergen warning moved from after the list to under the pickup time (on a
two-page order it had landed on page 2), in the red "stop" fill; and the
kitchen sheet's facts vs. blanks split — what the record knows prints as
fields, what the kitchen writes (completed by, boxes, tracking, received) is a
box. `kitchenOrderPages` now takes the org name, for the masthead.

**THE CUSTOMER INVOICE'S TOTALS WINDOW READS LIKE AN ORDER'S (Mark,
2026-09-27: "add discounts, delivery, rush fee, tax, and payments").** It was
Total · Payments · Amount due; it is now Subtotal · Discount · Delivery · Rush
fee · Tax · Payments · Amount due, summed over every order on the invoice by
`invoiceTotalsBreakdown` (`lib/customerInvoices`, fixtures beside it). A
BALANCE line contributes its order's own figures, and the gap between the
order's total and the line — a deposit taken first, or asked for on another
invoice (139) — goes into Payments with what this invoice has collected, so the
window adds to Amount due to the cent. A deposit or part-payment line, and a
cancelled order, count their line amount as Subtotal. Consequence on a
one-order invoice: the itemized block now lists the ITEMS only and lost its
"This order" row, since discount, delivery, rush, tax and earlier payments
would otherwise print twice — the order's own documents already work this way.

**THE TEXTBOOK A/R MODEL — PHASE 1 OF 5: THE PAYMENTS LEDGER (migration 140,
APPLIED 2026-09-27; square-refund v4, square-pay v12, qbo-sync v36, qbo-webhook
v4 `--no-verify-jwt` DEPLOYED the same day).** Mark, 2026-09-27: "FMP
never had invoices and when we added them to Restaurant Friend we tried to make
them fit an old, outdated model instead of starting from scratch. Make
Restaurant Friend use the textbook model." The approved plan is five
migrations: 140 the payments ledger · 141 invoices own their lines (lines with
no order, Add Orders…, Add Line…, a sent invoice FROZEN) · 142 Revise ("1014-2")
and customer credit · 143 A/R reporting (statements, aging, who owes us from
invoices) · 144 clean-up. Decided on Mark's behalf and his to overturn: sent =
frozen; revisions numbered "-2"; credit auto-applies to the next invoice; free
lines untaxed; QuickBooks invoices stay supported with today's limits; and THE
ORDER'S `invoice` STATUS STAYS — it is what holds Knotted's unpaid days out of
production (`pullReadiness`), so only the order's MONEY is read from the ledger.
**140 is where money is recorded, not what any screen shows.** Two tables:
`customer_payments` (money received — one row per real payment, signed, a
refund names what it refunds with `refund_of`, a processor's id unique per org)
and `payment_applications` (where it went: order only = HELD on the order, the
textbook customer deposit; order + invoice = that order's share of an invoice
payment; invoice only = 141's free lines). Nothing writes either table except
definer functions — `record_order_payment(s)`, `update_order_payment`,
`delete_order_payment`, `payment_refundable`, `record_payment_refund`, and the
restated processor paths — and writes are REVOKED so a stale client fails
loudly. Readers get the old table's columns from the security-invoker view
**`order_payments`** (id = the application's = the old row's id); readers of
what an INVOICE collected read `payment_applications` directly, since 141's
invoice-only money has no order. `special_order_payments` is frozen (writes
revoked, triggers dropped) and dropped in 144.
**THE BACKFILL PROVES ITSELF OR ROLLS BACK**: each old row → a payment + an
application keeping its id; Square/QuickBooks rows sharing an id become ONE
payment (none in live data; the harness has one); a row tagged to a VOID
invoice becomes money held on its order (139's reading). A parity block raises
unless every order's paid AND held totals, every live invoice's collected, and
every payment's full application are unchanged — proved to bite by sabotaging
the grouped amount (it raised and nothing was created). **Rehearsed on a copy
of the live money columns**: 6,495 rows → 6,495 payments, parity holds, 0 log
lines written (the log triggers are created after the backfill), 8 payments
with no customer (the 8 FileMaker rows the probe predicted).
**Behaviour changes, all deliberate:** one QuickBooks payment paying TWO
invoices is one payment with applications on both (the old index would have
called the second a duplicate); a VOIDED invoice releases its money to its
orders in the ledger (the new `trg_customer_invoice_void_releases_payments`),
and `record_qbo_invoice_payment` answers `void` rather than re-adding it; an
order's delete takes payments that went only to it (a before-delete trigger,
log suppressed as 100 does); a payment follows its order's customer. The
Payments tab hides the amount editor on a processor's payment or a split one,
and the × on a split one (`lib/customerPayments`, fixtures; each rule proved by
breaking it). Excess on an invoice payment still lands on the last order until
142 brings credit. **Harness**: all 139 migrations replay on PG15, 140 applies
twice, and eleven role scenarios pass (staff read/no write; old table refused
loudly; anon nothing; held cash logs once; hand amount edit logged; Square
amount and split delete refused; pay-link retry records nothing; refund capped
per order and manager-only, reopens the invoice; QuickBooks two-invoice payment
and replay; void releases; batch all-or-nothing). Read-only re-check after it
is applied: `node --env-file=.env migration/check-ledger-parity.mjs`.
**Verified on the hosted DB after Mark applied it:** `check-ledger-parity.mjs`
→ 6,495 carried, 6,476 orders and 5 live invoices compared, parity holds; the
app's own reads, run as a signed-in owner (one-off magic-link session, signed
out after), see all 6,495 rows through RLS and are refused an insert into the
frozen table; server renders of the order Payments tab, `/customer-invoices`
and its record, `/customers` and a customer, `/special-orders` and `/start`
all return 200 with the right figures, and a QuickBooks payment's amount
renders read-only (0 editors) where an order's hand-typed ones stay editable
(3). The browser pane itself had no session, so nothing was clicked.

**THE TEXTBOOK A/R MODEL — PHASE 2 OF 5: AN INVOICE OWNS ITS LINES (migration
141, APPLIED 2026-09-27; send-special-order-email v19 and square-pay v13
DEPLOYED the same day).** Mark's three asks,
built: an invoice with no order (**New Invoice…** on `/customer-invoices`, in
the filter row: customer — `CustomerPicker`, a new one allowed — the shop that
collects, due date, processor); orders added to it later (**Add Orders…**, the
customer's orders at that shop with something left to bill,
`customer_unbilled_orders`); and a line of its own (**Add Line…**, Delivery or
Item, qty × price, untaxed in v1 — his "Delivery Fee").
**THE LINES ARE COPIES.** `order_invoice_lines(order, invoice)` is the one
place an order becomes lines: each item (qty × price, any rounding penny on the
largest item so the group nets to `special_order_money`'s total exactly), then
discount, delivery, rush, tax, then **"Less invoice N"** (`prior_billing`) for
what the order's other live invoices bill. Balance Due is that copy; a deposit
is one fixed `deposit` line. SQL refuses over-billing in words ("Order #10074 is
billed $25.00 more than it now comes to — revise the invoice that bills it").
Free lines are `item`/`delivery` with no order, written directly under RLS; the
line trigger normalises them (untaxed, amount = qty × price) and refuses any
direct write to an ORDER's lines. **FROZEN = SENT, VOID, OR HOLDING MONEY** — two
of the live drafts (1012, 1013) had been paid before they were sent. 128/139's
follow-the-order triggers are GONE (`sync_customer_invoice_lines` and the
item/order/line/void triggers); only "Sold as" still follows to unpaid lines. A
draft whose order changed shows "The order has changed — it now comes to $x
here" with an **Update** button (`customer_invoice_groups` compares the copy to
a fresh one with EXCEPT both ways), and **Send refuses** it —
`customer_invoice_send_problems`, asked by the Send button AND by
`send-special-order-email` BEFORE it mails, since `mark_customer_invoice_sent`
runs after the email and must never refuse. The "Changed since sent" status is
retired with `sent_amount`'s meaning.
**THE HEADER OWNS ITS CUSTOMER AND SHOP**: `customer_id` not null (restrict),
`location_id` = 120's rule as a column (`special_order_collecting_location`:
the kitchen with a Square location, else the pickup shop), required unless
void — order #10081 has neither, and sits only on void invoices. The pay link
reads the header's shop; `claim_pay_token` emits one Square item per ORDER
(keyed by order id, free lines 'free') and the send keys the breakdown the same
way, each group's split cut from its own lines and scaled to what it bills
here, so `square-pay` and `_shared/squareOrder` are unchanged.
**CASH HELD ON AN ORDER APPLIES AT SEND** (moved or split onto the invoice,
oldest first, logged as one line "$x already paid applied to invoice N"; not on
a QuickBooks invoice, which send refuses along with deposit and "Less invoice"
lines). So "unbilled" no longer subtracts cash (`unbilledAmount`,
`special_order_unbilled`), and a paid-in-full order is settled on send.
Payments split orders oldest first, then the invoice's own lines last with an
application naming no order.
**Screens:** the invoice record has an Orders section (billed here, Sold as,
Update / Remove, a deposit's amount inline) and a Lines section (a `DataTable`
banded by order like the paper, free lines inline-editable on a draft, ×). The
PDF is drawn from the lines — one row per order, itemized when it is the only
order, free lines as themselves, "Invoiced earlier" in the Totals window when
non-zero. The order's Preview/Download ▸ Invoice opens its live invoice's PDF;
its Payments tab says when its invoices don't bill what it comes to. The
QuickBooks push is one line per order from its own lines (Knotted's payload
unchanged) and a line per free line.
**Verified:** 141 applies twice on the harness after 140; seventeen scenarios as
real roles (empty invoice, add orders, every refusal, free line by supervisor
refused to staff, stale → Update, held cash applied at send, frozen after,
pay link splitting orders then the free line, deposit → "Less invoice 1004",
QuickBooks refusal, over-billed refusal, Sold as following, picker, remove,
create from orders, empty-invoice send refusal, anon grants). Three bugs it
caught before Mark saw them: a `text[] || 'literal'` read as an array literal;
deleting an order ITEM blocked by a paid line pointing at it (the FK's set
null); the re-copy check "before = after" wrong wherever cash was held (the
invariant is after = before + held). **Real-data rehearsal**: every one of the
13 invoices totals what it did; #1014 re-copies to 15 lines, still $5,288.00.
Fixtures: grouping (oldest event first; free lines last — a "~" sentinel had
sorted them FIRST under locale collation), group totals, scaling to the cent,
snapshot rows, the Totals window — each claim proved by breaking the code.
**After 141 was applied (2026-09-27):** the hosted DB matched the rehearsal
exactly — every invoice total unchanged, #1014 15 lines at $5,288.00, only the
two void invoices without a shop, ledger parity still holding. As the owner
(one-off session, signed out): #1014's seven groups not stale, its send check
empty; server renders of the list (New Invoice…), #1014 (Orders 7, Lines 15,
Add Orders…, Add Line…, Shop DF02), #1013, order #10057's Payments tab and
Knotted's customer record all 200. **Two things the real data showed, fixed by
migration 142 (written 2026-09-27):** Add Orders… offered 48 Knotted days back
to August — unbilled in 141's sense because they were billed by hand in Square
before the app invoiced, but every one PAID IN FULL — so the picker now offers
only orders with something left to bill AND still owed; and 139's deposit lines
read "Part payment · Order #10055 · …" under a band that already names the
order, so they now say "Deposit" / "Part payment" (wording only; the migration
checks no amount moved). The textbook plan's later phases move up one: Revise
and credit is 143, reporting 144, clean-up 145.

**THE TEXTBOOK A/R MODEL — PHASE 3: REVISE AND CUSTOMER CREDIT (migration 143,
written, rehearsed and APPLIED 2026-09-27).** A sent invoice is never
edited; it is REPLACED. **Revise…** (Actions, on a sent invoice not already
being revised) makes a DRAFT with the same number and the next revision —
"1014-2", `revision`/`revision_of`, unique (org, number, revision) — its orders
re-copied as they are now, deposits and free lines carried. **The original
stays live and payable while the revision is a draft**; the two are ONE BILL
(`special_order_billed` counts the original and not a draft revision, and the
revision's own copy looks past the original instead of subtracting it as "Less
invoice"). **Sending the revision** voids the original (its pay link answers
"superseded", not "cancelled") and moves its money across — per ORIGINAL
payment, netted against that payment's refunds, or the revision would claim
money already given back — spread orders-oldest-first then free lines by
`apply_payment_to_invoice`; anything the revision does not need stays with its
payment as **CREDIT** (unapplied money — a payment's amount less its
applications; money held on an order is earmarked, not credit). An overpayment
through QuickBooks' page, which 140 put on the last order, is now credit too.
Credit is applied **automatically when the customer's next Square invoice is
sent** (QuickBooks' default), by hand with **Apply Credit ($x)**, or refunded:
the customer record's **Credit** section lists it, with Refund… on pay-link
money for managers (`square-refund`'s new `credit_payment_id` mode →
`record_credit_refund`). A QuickBooks invoice takes no credit and is revised
only while unpaid; its revision is pushed as a NEW QuickBooks invoice ("1014-2")
and the original is voided there after the send. The invoice record says what
replaces what (a draft revision's banner, "Being revised as…", "Replaced by…",
"Replaces…"). **Verified**: 143 applies twice after 142; scenarios — refusals
(a draft, staff, a second pending revision), a revision while the order grew
(billed 623.50 / unbilled 25.00 while pending, the old link still open), the
original paid meanwhile and its $623.50 moved on send, the order shrinking after
payment → $25 credit → applied automatically to the next invoice, a QuickBooks
overpayment → $76.50 credit, QuickBooks refusing credit and a paid revision,
credit refunds capped and manager-only, a partial refund on the original moving
netted (523.50 on the revision, the payment's credit and its refund cancelling).
On the real data copy every invoice's total and paid are unchanged.
**After 143 was applied (2026-09-27):** every invoice revision 1 with nothing
revising it, totals and paid unchanged (#1014 $5,288.00 draft); 6,495 payments,
6,495 applications, none with unapplied money, so nobody holds credit yet;
`check-ledger-parity.mjs` holds; none of the new functions visible to `anon`;
the one pay token (on void #1011) still answers "cancelled". `square-refund`
deployed with its credit mode. As the owner (one-off session, signed out):
`customer_credit` empty for Knotted and Alyssa Rosario, #1014's send check
empty, and server renders of the list, #1014, #1013, both customers and order
#10057 all 200. The Credit section draws nothing while there is no credit.

**THE TEXTBOOK A/R MODEL — PHASE 4: WHO OWES US (migration 144, written,
rehearsed and APPLIED 2026-09-27).** What a customer owes is read the
textbook way, in three parts that never overlap:
- **invoiced:** the open balance of every POSTED invoice. Posted means not
  void, and sent, paid or holding money. #1012 and #1013 were paid through
  their links without ever being marked sent, and money on a draft already
  freezes it (141).
- **not invoiced:** an order that `countsAsOwed` owing more than its posted
  invoices still ask of it; the difference (`special_order_receivable`).
- **credit:** a payment's amount less its applications.

`customer_balances(p_org, p_customer)` returns the three; the list gets only
the customers who have any. `customer_uninvoiced_orders` lists the orders
behind "not invoiced". Both are definer functions, because
`special_order_money` is, and both re-check the caller's org.

**On the real data** (a copy, 2026-09-27) invoiced + not invoiced equals
today's order-based "outstanding" customer by customer: 3 customers, $5,888.24,
Knotted's $5,248 among them. The customer page's $5,248 against draft #1014's
$5,288 was the $40 free Delivery line, which no order carries. It is owed once
#1014 is sent.

**Two security-invoker views:**
- `customer_invoice_totals`: one row per invoice with its total, applied,
  balance, order count and `posted`. It replaces the invoice list's sweep of
  every line and payment.
- `customer_account_entries`: the money that reached the account, one row per
  payment per invoice it paid plus one for its unapplied remainder. Unique on
  (payment, invoice), so a page can sweep it.

**The statement** (`lib/customerStatement.buildStatement`, pure, with fixtures)
is balance forward: the opening balance, every posted invoice and payment with
the balance after each, the closing balance, then the invoices still open as of
its last day with a full-width aging row (Current, 1–30, 31–60, 61–90, 90+,
Credit). The aging less the credit is the closing balance, by construction.
- A voided invoice that was sent stays on it at no charge, so a revision's
  original is accounted for.
- A refund is a charge.
- Money HELD on an order is left off until an invoice for that order is sent.
  Every FileMaker payment is held; counting them would set $61,010 of Knotted's
  history against $5,288 of invoices. It is then dated the day it was paid, so
  re-rendering an old period can change after a later send.
- The period defaults to a month back to today, as QuickBooks' does.
  Decision 21's one-row-per-order statement and `lastWeek` are gone:
  invoices are the bill now.

**Screens:**
- **Customers list:** Invoiced, Not Invoiced and Credit columns replace Owed.
  It no longer sweeps 47,827 order lines and every payment.
- **Customer record:** the header states the three parts. Money comes first:
  Invoices, with today's aging above them, then Not Invoiced, Credit, then
  Orders.
- **Invoice list:** reads `customer_invoice_totals`, and gains a Shop column
  and filter.
- **Desk start page:** gains an Invoices card for the working shop (overdue,
  sent awaiting payment, drafts). Each count is a status-and-shop filter on the
  list, so the two agree.

**One phase-2 rule 141 had left out, found by the rehearsal:**
`record_order_payment(s)` held every dollar on the order, even an order on a
sent invoice. The order read paid while its invoice kept asking. The paths are
New Payment ▸ The order, a workflow's "paid in full", and the list's Record
Payment….
- Since 144 (`record_order_money`), money pays the order's share of its open
  posted invoices first, oldest first, and holds only the rest. A share paid in
  full settles the order.
- An order with a share open on a QUICKBOOKS invoice is refused by name:
  QuickBooks collects it, and its webhook records it here.
- A negative amount stays on the order.
- New Payment offers "The order — no invoice" only while no sent invoice is
  open (`offersOrderChoice`).
- `record_held_payment` is dropped; nothing else called it.

**Verified:**
- 144 applies twice after 143 on the copy.
- Scenarios, run as real roles:
  - anon refused on every view and function;
  - a member of no org sees nothing;
  - sending #1014 moves Knotted from $5,248 not invoiced to $5,288 invoiced;
  - hand cash on a QuickBooks-invoiced day is refused (single and bulk);
  - a QuickBooks overpayment leaves $76.50 credit;
  - a Square invoice: cash on its draft is held → applied on send → $30 by hand
    goes onto the invoice → $70 pays the $60 left, settling the order, and
    holds $10;
  - a hand refund stays on the order;
  - a pending revision is not posted while its original still is;
  - for every customer, invoiced − credit = posted totals − account entries.
- Fixtures: the statement, the aging boundaries, the as-of date, same-day
  order, void and refund rows, the period clamp, the order choice. Each claim
  was proved by breaking the code.
- PDFs rendered in Node (the /forms sample, and Knotted's account from the
  scenario: void #1001 at no charge, #1014, the QuickBooks payment naming 1014
  once, $76.50 credit).

**Two test invoices read oddly and are left alone:** #1006 and #1007 bill
$0.00 but hold $1.10 each, left over from the follow-the-order days. Their
statements close $1.10 in credit, where `customer_balances` says 0.
**After 144 was applied (2026-09-27):** `customer_invoice_totals` matches the
rehearsal invoice for invoice (#1014 draft $5,288.00 not posted; #1006–#1008,
#1012, #1013 posted); no money on a void invoice; `record_held_payment` gone;
none of the new views or functions visible to `anon`; ledger parity holds. As
the owner (one-off session, signed out): `customer_balances` gives the same 3
customers and $5,888.24 as the rehearsal; the invoice view embeds its customer
through PostgREST; server renders of /customers (Invoiced · Not Invoiced ·
Credit; 2.5s), Knotted's record ("$5248.00 not invoiced", Invoices, Not
Invoiced 7, Orders), /customer-invoices (Shop DF02), #1014, order #10057, /start
(the Invoices card, zero at DF01) and /forms all 200. `fetchStatement` run as
the owner rendered Alyssa Rosario's real account: #1012 and #1013 and their two
pay-link payments, closing $0.00.

**THE TEXTBOOK A/R MODEL — PHASE 5: CLEAN-UP (migration 145, written,
rehearsed and APPLIED 2026-09-27).** The plan waited for two weeks of
clean parity reports. Mark: "The existing invoices were all tests. The app
won't be live until October 1st. We can do the cleanup now."

Each item was checked for callers in the database (`pg_proc` bodies, views,
keys), the app and the edge functions before it went:
- **`special_order_payments`:** dropped. It had been frozen since 140, and
  nothing read it.
- **Retired with it:** `migration/check-ledger-parity.mjs`. The FileMaker
  loaders (`load-special-orders.mjs`) still name the table; they are one-time
  history and will not run again.
- **`create_customer_invoice(org, lines jsonb, …)`:** 124's shape, kept by 141
  as a wrapper, with no callers. Dropped.
- **`special_order_uninvoiced`:** 139's function, replaced by
  `special_order_unbilled`. Dropped.
- **`customer_invoice_lines.sent_amount`:** 128's "changed since sent" record,
  equal to `amount` on every invoice sent since 141. Its two writers were
  redefined without it (the frozen-lines trigger's Sold-as comparison, and
  `mark_customer_invoice_sent`'s copy), then the column was dropped.
- **Order pay links (119):** no order link had been made since 2026-09-23, when
  Send ▸ Invoice began going through a customer invoice, and none exists. 145
  refuses to run if one does.
  - The order branches came out of `pay_token_state`, `claim_pay_token`,
    `record_pay_link_payment`, `pay_link_token_location` and
    `pay_link_token_variation`.
  - `pay_link_square_location` and the token's `order_id` are dropped;
    `customer_invoice_id` is required.
  - `claim_pay_token` still says `kind: 'customer_invoice'`, so a `square-pay`
    deployed on either side of the migration reads a claim the same way.
- **Edge functions:**
  - `square-pay` lost its order path: the order lookup, the order
    confirmation's cc, taker and reply threading, and the order paid-online
    notice. The invoice path is unchanged.
  - `send-special-order-email` no longer retires order links.
- **App:**
  - `SendDocument` no longer mints an order link. Its Send ▸ Invoice has gone
    through a customer invoice since 2026-09-23, so the path was unreachable.
  - `specialOrderSend` loses `offersPayLink`, `invoiceSnapshot` and
    `payBreakdown`; `mintPayToken` is invoice-only.
  - The pay page renders invoices only.
  - Settings → Messages drops the order's "Payment received". The invoice's
    takes that name.

**KEPT, though the plan listed it:** `customer_invoice_lines.kind`. It is the
only record of Deposit versus Part payment (`line_type` is 'deposit' for both),
and 141's functions read it.

**Verified on a copy of the data:**
- 145 refuses while an order link exists.
- It applies twice.
- The old table and the column are gone; so are the dropped functions, whose
  names appear in no function body. (The one false match is
  `approve_quote_by_token`, which reads the quote tokens' own `order_id`.)
- Phase 4's scenarios give output identical to their run before 145.
- A new Square invoice:
  - sends without `sent_amount`;
  - Sold as still follows its unpaid lines, and an amount edit is refused;
  - an order-only link is refused by the NOT NULL;
  - the link goes open → claimed (Square location and item resolved) →
    recorded → a retry "already_recorded" → paid, and the order is settled.
- `tsc`, lint and 2,125 fixtures pass, and both edge functions parse.
**Applied 2026-09-27 by Claude, at Mark's request** ("Can you apply 145 for
me?"). This is the first migration not pasted into the SQL editor.
- **How:** `npx supabase link --project-ref kltxioacvneshbyhxtaj`, then
  `npx supabase db query --linked -f` on the file wrapped in `begin; … commit;`.
  `supabase db push` was NOT used: it would try every migration missing from
  Supabase's history table, which is all of them.
- **Backup first:** the rows it removes were saved outside the repo, in
  `FMP Export/pre145-backup-2026-09-27.json`: the 6,495 old payments, every
  line's `sent_amount` and the one pay token.
- **After it ran:** the old table, both columns and the dropped functions are
  gone, and no function body names them. One `create_customer_invoice` is left.
  The ledger's 6,495 payments and all 13 invoices are unchanged.
- **Deployed:** `square-pay` and `send-special-order-email`. The deployed
  `square-pay`, given a token that does not exist, stops at the claim
  (`unknown`) before Square.
- **Checked live:** the one real link (void #1001) answers "cancelled". As the
  owner, #1014, the invoice list, #10057's Payments tab, Knotted's record and
  /start all 200, and the pay page loads. The textbook A/R rebuild is complete.

**BEFORE GOING LIVE (2026-09-27): MESSAGES THAT MAKE SENSE, AND INVOICES FROM
10000.** Mark: "Update the wording on messages so they make sense. Start the
next invoice at 10000." Both were applied by Claude through
`supabase db query --linked`, in one transaction. The org's settings were saved
first to `FMP Export/org-settings-before-2026-09-27.json`.

**Messages** (`orgs.settings.special_orders.email`, Mark's own wording kept):
- **Invoice** (`customer_invoice`) and **Payment received**
  (`invoice_payment`): his order versions carried over, reworded for
  invoices.
  - "Order #" became "Invoice #".
  - The broken "Balance Due: {balance_line}" is now "Balance Due: {balance}".
  - His cut-off sentence reads "Please pay in full by {due_on} so we can place
    your order into our production queue!"
  - They are signed "Donut Friend" beside his address, since an invoice
    carries no `{employee_name}`.
- **Retired:** the order versions ("invoice", "payment"). Nothing had sent them
  since 2026-09-23 and 145 respectively.
- **Quote:** no longer promises "an invoice from Square". It introduced the
  approval link twice (its own sentence, then `{approve_line}`'s), and now
  keeps only `{approve_line}`'s.
- **Inquiry:** a line break inside a sentence was removed.
- **Receipt:** untouched.
- **Settings → Messages** lists only what something sends: Inquiry, Quote,
  Invoice, Payment received, Receipt, Kitchen order. The order Invoice and the
  Statement (never emailed) are gone from it; "Customer invoice" is now
  "Invoice".

**Numbering (migration 146):** `next_customer_invoice_number` is now the
larger of the org's highest number plus one and
`orgs.settings.customer_invoices.first_number`, with 1001 when that is unset.
The setting sits beside the terms and the prefix, which also have no screen.
It is set to 10000.
- **On a copy of the data:** unset → 1015; 10000 as a number or text → 10000;
  junk → 1015; two new invoices → 10000, 10001.
- **Live:** next number 10000.
- **Left as they are:** the test invoices 1001–1014 keep their numbers, draft
  #1014 among them. Invoices from 10000 will share a range with order numbers
  (#10057…).

**GO-LIVE PREP, CONTINUED (2026-09-27, migration 147).** Mark: "delete the
test invoices and apply 146. Let's preface invoices with "INV-" and orders with
"SO-". We need an {employee_name} field token for Invoices and Payment
Received." (146 had already been applied.)

**Applied** by Claude in one transaction. Backed up first to
`FMP Export/pre147-backup-2026-09-27.json`: every invoice, line, send, pay
token and invoice application, the org settings, and all 8,374 order numbers.
- **The 13 test invoices** are deleted. Their five applications fell back to
  being held on their orders; all 6,495 payments are still there, and nothing
  sat on an invoice's own lines. The QuickBooks tests #1002–#1009 still exist
  in QuickBooks. The first real invoice is INV-10000.
- **"INV-"** is `customer_invoices.prefix`, an existing display setting.
- **"SO-"** is `special_orders.number_prefix`, and it is STORED in the order
  number. An order's number is text printed in some 77 places, where an
  invoice's is an integer with a display prefix.
  - New numbers take it through `special_order_number_for`, which
    `next_special_order_number` and `create_inquiry` now call.
  - All 8,374 orders were renumbered ("10057" → "SO-10057") with the table's
    triggers off: no log lines and no changed `updated_at`.
  - The sequence is untouched, so the next order is SO-10087.
- **`{employee_name}`** on Invoice and Payment received is whoever sent the
  invoice, or the org's name when nobody can be named. It comes from
  `member_first_name(org, user)`: the linked employee's nickname or first
  name, else the display name's first word.
  - The browser asks `my_first_name` when composing.
  - `square-pay` asks about the last `customer_invoice_sends.created_by`.
  - Mark's two invoice messages now sign off with it, as his others do.

**Verified:**
- On a copy of the data: the deletion kept every payment; 147 applied twice
  with no double prefixes and no log lines; a new order and an inquiry are
  numbered SO-.
- Live: 0 invoices, 6,495 payments all held, 8,374 of 8,374 orders prefixed,
  next invoice 10000.
- `square-pay` redeployed.

**THE PRINTED INVOICE ADDS UP; LINES BECOME OTHER CHARGES (2026-09-27).**
Mark: "On the actual printed/emailed invoice, the numbers do not add up … I'd
like to see delivery, rush fee, and tax columns … I don't understand why the
'Lines' section … duplicates what's in the 'Orders' section … My expectations
were 'lines' were for items that aren't orders."

**Why it didn't add up:** 2026-09-23's one-row-per-order paper put each
order's whole cost in its Amount (items less discount, plus delivery, rush and
tax, less anything invoiced earlier). This morning's Totals window then began
at a Subtotal of items alone, so the column summed to the total and never to
the Subtotal.

**The paper now** (`invoicePaper`, lib/customerInvoices):
- **Several orders, or none:** a row per order with Subtotal, Discount,
  Delivery, Rush fee and Tax columns. Columns nobody uses are hidden; Subtotal
  always shows. Then an "Other charges" band, each charge in its type's column.
  Every column adds up to its Totals line. "Invoiced earlier" and Payments
  belong to the invoice and stay in the window alone.
- **One order:** still itemized in one Amount column, which sums to the
  Subtotal. The exception is a Delivery-type other charge, which has no place
  in that column, so the paper takes the columns instead.
- **Fixtures** prove the column sums on a mixed week (discount, rush, tax, a
  "Less invoice" and a free fee) and the layout rule; each was checked by
  breaking it. The pay page and the email's list of orders still give one
  total per order.

**The record screen:**
- **Lines is now "Other Charges":** only the invoice's own lines, with a
  **Type** column (Item → Subtotal, Delivery → Delivery), editable on a draft.
  Add Line… is now Add Charge…, and the section is hidden on a sent invoice
  that has none.
- **Each Orders row opens** (▸) to show what it copied: its items, then its
  discount, delivery, rush, tax and any "Less invoice".

**Mark asked whether Other charges should have a column per fee.** Answered
no: each row is one charge of one TYPE. A row with fee, delivery, rush and tax
columns could be all of them at once, and QuickBooks and Square would have to
split it apart again. Other charges stay untaxed (v1), and Rush is not a type
(it is worked out from an order's size). Either can be added if wanted.

**The pay page and the email match the columns (2026-09-27).**
- **Pay page:** a link sent from now on carries the paper's rows
  (`invoicePaper`) and the Totals window (less the payments) in its snapshot.
  The page draws Orders and Other charges the way the PDF does: column labels,
  then each order's name with its figures on the line beneath, since a phone
  is narrow. The totals are `paperTotals`: Subtotal always, the rest when not
  zero, Paid read live, then Amount due. A link sent before this still shows
  its one-line-per-order list.
- **Email:** `{orders}` is `paperText`, the same thing in plain text. Each
  order is followed by "   Subtotal $573.50 · Delivery $50.00", or by its
  items on a one-order invoice. Then come the other charges, then the totals
  lines.
- **Fixtures** check both, and fail when the zero-filter is removed.

**The invoice record gets tabs (2026-09-27).** Mark: "add tabs to the
invoice detail page: 'Detail', 'Charges', 'Payments'". The order record's
`SectionNav` (vertical on a wide screen, horizontal on a narrow one), with the
tab in `?tab=` and Detail the default.
- **Detail:** Details and Notes.
- **Charges:** Orders and Other Charges; its count is both.
- **Payments:** the Sent history at the top (moved from Detail, Mark,
  2026-09-28), then the payments and the QuickBooks check.

The revision banners and the Actions menu stay above the tabs. Switching tabs
drops `?send=`, so a Send opened from an order does not reopen.

**The customer record gets tabs and an Actions menu (2026-09-28).** Mark:
"add two tabs: 'Info' and 'Billing'. And let's move the 'commands' buttons into
an actionmenu that sits at the top of the page like all the other detail
pages." The same `SectionNav` as the invoice record, `?tab=billing`, Info the
default.
- **Info:** Details, Address and Notes.
- **Billing:** Invoices (aged), Not Invoiced and Credit (`CustomerOrdersTable`
  for Not Invoiced).
- **Later the same day (Mark):** QuickBooks moved from Info to Billing, then
  to the TOP of Billing; and a third tab, **Orders**, between Info and Billing,
  took the Orders list. It first shipped LAST on Billing in a `fillViewport`
  pane that ended at the foot of the window; on a tab of its own it is a plain
  `DataTable` and the page scrolls. Links out of a tab come back to that tab.
- The invoices, not-invoiced and credit reads are skipped on Info; the balances
  are still read, because the line under the name states them on both tabs.
- **Actions** (`CustomerCommandMenu`, was `CustomerActions`): New Order ·
  Statement… | Delete. `CustomerStatement` keeps its dialog and hands out the
  row through a render prop. Still manager+ only, as the buttons were.
- **"Invoice Drafted" (2026-09-28).** Mark asked why Cafe Knotted's 10-5 to
  10-11 orders sat in Not Invoiced when they were on an invoice. It was on a
  DRAFT, and 144 counts only a posted invoice (sent, paid or holding money) as
  invoiced — rightly, for the money. Mark: "we just need to make it clear". So
  the money is unchanged, and in Not Invoiced an order on a live, unposted
  invoice has the Status **Invoice Drafted**, linking to the draft. The record
  finds those by reading the draft invoices' lines; no migration.

**Cancel Order on the list's row menu (2026-09-28).** Mark: "add a 'Cancel
Order' option to the more options menu on special order rows". The ⋯ now reads
Duplicate · Cancel Order… · Delete…, Cancel offered on an ORDER not already
cancelled, as on the record. The confirm and the write moved to
`lib/specialOrderWrites` (`cancelConfirmMessage`, `cancelSpecialOrder`) so the
record and the row say the same thing; the row reads `production_schedule_id`
on the click (`readScheduled`) so its confirm still warns that cancelling does
not unschedule.

**Cancel Order calls off the order's schedule, invoicing and money
(2026-09-28, migration 148).** Mark asked whether cancelling should unschedule
and refund, agreed the reasoning below, and said "build all three". The flow
is `lib/cancelOrderFlow` (read → confirm → write → tell), shared by the record
and the list's ⋯; the words and writes are `lib/specialOrderWrites`
(`readCancelContext`, `cancelConfirmMessage`, `cancelSpecialOrder`), with
fixtures on the wording.
- **Invoices.** An invoice owns a copy of its orders' lines (141), so changing
  the status changed no invoice. Now the order comes off every DRAFT, and the
  confirm names any SENT invoice, which still asks for the money and changes
  only by Revise… or Void….
- **Schedule.** It comes off, through 068's `unschedule_special_order`. A
  schedule that is printed or counted is refused by that function's own guard;
  the order is still cancelled and the refusal is shown ("Tell the kitchen").
- **Money → credit, never a refund.** Held money (140) on a cancelled order
  was stranded: not owed, never invoiced, not credit. 148's
  `cancel_special_order` removes the held applications, which makes it credit
  (143), applied to the customer's next Square invoice or refunded from their
  record. Not an automatic refund because a deposit may be non-refundable, a
  late cancel may carry a fee, the customer may want it on the next order, a
  refund cannot be undone, Square refunds book to the wrong accounts, and cash
  or cheques cannot be refunded by the app. An order with no customer keeps its
  money held.
- **148 also** leaves cancelled orders out of `revise_customer_invoice` (143
  re-copied them at full price) and makes a VOID give a cancelled order's share
  to credit rather than back to the order.
- **Tested** on a throwaway Postgres with a trimmed prelude (the real
  logger, frozen-lines guard, credit and revise functions): cancel with a
  draft, a held payment and a held refund ($100 − $30 → $70 credit); no
  customer (held stays); a sent invoice (untouched, then void → $80 credit,
  the live order's $20 back to held); revise (only the live order); and the
  three refusals. Run without 148, the same script left the money held and the
  revision re-billing the cancelled order.
- **NO BACKFILL.** On 2026-09-28, 11 already-cancelled orders held $1,232.93
  (7 FileMaker-era: SO-8097 $494.06, SO-8175 $242.43, SO-8824 $154.60,
  SO-8825 $95.59, SO-8187 $87.05, SO-7576 $85.96, SO-8143 $68.44; 4 app-era
  test-sized, SO-10075/10080/10082/10083). Credit is applied automatically to
  the next Square invoice, and the FileMaker ones were almost certainly settled
  by hand at the time, so releasing them would take money off real invoices.
  Left for Mark to decide one by one.
- **Un-cancelling** leaves the money as credit; it is applied when the order
  is next invoiced and sent.
- **The confirm, cut to the bare minimum (same day).** Mark: "the text on the
  cancel order confirmation dialogue is a lot." Now the question, plus only
  "$X paid becomes the customer's credit." and "INV-N has been sent and still
  bills this order — revise or void it." when they apply. Drafts, the
  schedule, "stays on the list" and "reversible" went: they are what cancel
  means, and a schedule the kitchen already has is still reported afterwards.

**2026-09-29 — the list hides cancelled orders by default** (Mark: "I want to
be able to hide canceled orders"). The Status menu could only pick ONE value,
so it could show cancelled orders but never leave them out. It now opens on
**Not Cancelled**, with a real **All** above it (`?status=all`) and the rungs
below a rule. It is the first defaulted dimension drawn by `ui/FilterMenus`,
which now leaves off its own empty "All" for such a menu — an empty value
writes no parameter, so it would have read as the default on the next reload.
Clear returns Status to Not Cancelled, not to everything. DeskStart's
`?status=attention` links are unaffected.
Same day, relabelled (Mark: "more intuitive"): Show's **Upcoming** preset
reads **Future**, and Status's **Not Cancelled** reads **Upcoming**. Labels
only — the tokens `?view=upcoming` and `not-cancelled` are unchanged, so saved
views and DeskStart's links still resolve.
Then Status's choice became **Active** instead of Upcoming, which sat too
close to Show's Future and read wrong beside Past.

**2026-09-29 — a special order's invoice is due two business days before its
event** (Mark: SO-10092's event was 10/1 and its invoice said due 10/3). The
due date had always been `today + terms_days` (4), whatever the event. Now
`dueDateFor` (`lib/customerInvoices`) sets Create Invoice's starting value to
two business days (Mon–Fri, no holidays) before the earliest event, or today
when that has passed. **Wholesale keeps the terms** (Mark: "this is for special
orders only and shouldn't affect wholesale orders") — any wholesale order on
the invoice (`isWholesaleOrder`, by Sold as), or no dated order, falls back to
`today + terms_days`. The two is `orgs.settings.customer_invoices.
due_business_days_before`, default 2. Invoices already created keep their date.
Same day, the quote's `{cutoff_clause}` followed: **5pm two BUSINESS days
before the event** (a Monday event's cutoff is Thursday, not Saturday), through
the shared `businessDaysBefore` in `lib/specialOrders`, so the quote and the
invoice name one deadline. The dateless phrase reads "5pm two business days
before your event".

**2026-09-29 — 152: an inquiry's kitchen is its pickup shop** (Mark, on
SO-10094). 9/23's "the kitchen is the shop the order is created at" reached the
two in-app doors only; `create_inquiry` never wrote `kitchen_location_id`, so
every /inquiry lead arrived without one. 152 sets it to the pickup shop, or for
a delivery to `v_price_loc` (the delivery origin, where 133 takes the tax
from), and backfills the one open lead it missed. APPLIED 2026-09-29 (SO-10094 → DF02).

**2026-09-30 — the list's progress bar holds for an unbooked delivery; the To-do
column shows only real to-dos.** (Mark: a delivery order without delivery
scheduled is not "complete"; "the suggested ones just clutter the screen".)
`orderProgress` gained `awaitingDelivery` and `steps`: a delivery order with no
`delivery_scheduled_at` that has climbed to paid draws 3 of 4 steps and stays
yellow, and its tooltip adds "☐ Delivery scheduled". It is a hold, not a rung,
so pickups' bars do not move. The To-do column no longer renders
`suggestedTodo`, and the function and its fixtures were then deleted (Mark,
same day). `paidTodo` stays: the payment offer and migration 122 use it. The
menu section "Selling" was renamed "Sales" the same day.
Later the same day (Mark): an unbooked delivery at status `order` is GREEN while
still one step short — ready for the kitchen, not yet complete
(`OrderProgress.ready`). Paid but still at `invoice`, it stays yellow.

**2026-10-01 — 161 APPLIED (same day, via the CLI): the app flags what needs doing; a
system flag is a red BAR, a person's flag a red ROW.** Mark: "Set a system flag
and a to do when we need to act". Inquiry → Respond to Email/Call (058,
unchanged; Mark wrote "Call/Email", the stored value was kept because 117 and
the settle function match on it). Quote approved online → **Send Invoice** (new
to-do; 116 already flagged it). Paid in full online (Square pay link or
QuickBooks) → Schedule Delivery, or **Send Receipt** where it used to be Print
Order — and a new 'customer' event, "Paid online through Square/QuickBooks",
which 116's trigger turns into the flag. Only a payment that SETTLES an order
flags it (a deposit asks nothing), and a hand-recorded payment flags nothing.
Delivery booked on a PAID order whose receipt hasn't gone → **Send Receipt** and
a system flag "Delivery scheduled"; on an unpaid order 122's behaviour is
unchanged. `paidTodo` (the hand-payment offer) follows: Send Receipt.
**`flag_raised_at` is new and load-bearing:** the delivery case is the first
SYSTEM flag raised by a signed-in person's own write, and 054 logs that write
as an authored event in the same statement, which 116 reads as "the team
arrived" — the flag would have been cleared before anyone saw it. A system flag
now clears only on an authored event in a LATER transaction.
To-dos are still set only over an empty or answered one; a person's flag is
never overwritten. Verified on a throwaway PG15 (condensed prelude; 116's
triggers and 115's logger verbatim; 161 applied twice): approval → Send Invoice
+ flag, typed to-do kept, person flag kept; Square payment over a pickup and an
unbooked delivery → Send Receipt / Schedule Delivery + flag, replay recorded
nothing; QBO payment → flag; deposit → nothing; staff note clears the flag and
keeps the to-do; booking the delivery → Send Receipt + "Delivery scheduled",
surviving its own logging; next staff touch clears it; the receipt clears both.
**The list:** `orderProgress` gained tone `notice` (system flag): the bar keeps
its length and is red, at least one step so a new inquiry's bare lead still
shows. `flagged` (a person's) stays full-width red. The To-do text is regular
weight, not bold.

**2026-10-01 — 162 APPLIED, `submit-inquiry` and `inquiry-delivery-quote` DEPLOYED: delivery is measured from the KITCHEN** (Mark: "not
a set location the user chooses in settings"; for a website lead, which has no
kitchen yet, he chose the NEAREST shop over asking the customer or a default
kitchen). `_shared/deliveryQuote` takes an optional `from` (the kitchen);
without one it routes from every open physical shop with a street address and
keeps the nearest, returning its `location_id`. `inquiry-delivery-quote`
passes that id to the form, which prices the basket there and submits it as
`location_id` on a delivery (never a stale pickup pick — `inquiryPayload`).
162 makes `create_inquiry` treat a delivery's `p_location_id` as its price shop
and so its kitchen (152 already made the kitchen the price shop), and stop
writing it as a pickup shop; `inquiry_price_location` loses the settings step;
`inquiry_menu` offers the estimate on a per-mile rate alone; the dead
`origin_location_id` key is removed. `submit-inquiry` measures from the lead's
stored kitchen. Settings → General → Delivery estimate lost "Measured from".
The three live function bodies were md5-checked identical to 132/134/152 before
editing. Live rates (Mark): $35 base, $2.50/mi, 50 mi max. Probed after
deploy: Dodger Stadium → DF02, 3.4 mi, $43.50; Pasadena → DF01, 4.4 mi, $46;
LAX → DF02, 18.1 mi, $80.25. The in-app order screen still does not calculate.

**2026-10-01 — the order screen calculates the delivery distance** (Mark:
"calculate delivery distance on the order screen too"). New edge function
`order-delivery-distance` (DEPLOYED, default JWT check): runs entirely as the
caller — reads the order, the org's rates and the kitchen's address under their
RLS, measures with `_shared/deliveryQuote` from the KITCHEN, and writes
`delivery_distance` (always) and `delivery_charge` (only when empty) with a
plain update whose row count is checked. No service_role. The Delivery tab's
address cell writes through `onWrite` and then measures; a Calculate button
beside Distance re-measures (kitchen changed, first try failed). States are
sentences under the field: no kitchen, no address, Google can't find it, rates
not set, beyond the farthest estimate (distance only). Probed: anon → 401. Not
yet exercised signed in, since that writes to a real order.

**2026-10-01 — new customer invoices collect through QUICKBOOKS by default**
(Mark: "make paying through quickbooks the default option on special orders
and invoices", then "change the database default to quickbooks too"). Both
create dialogs start from `DEFAULT_PROCESSOR` in `lib/customerInvoices`;
Square is still offered. Migration 163 (APPLIED the same day) sets
`customer_invoices.processor`'s column default to 'quickbooks'. Nothing in the
app relies on the column default — `create_customer_invoice` takes
`p_processor` with no default, and 124's five-argument signature was dropped by
145. Existing invoices are unchanged.

**2026-10-01 — 164 APPLIED, `send-special-order-email` DEPLOYED — the Delivery tab: a carrier picklist, its email, and Request
Quote.** Company is a picklist of active vendors of type Delivery (stored as
the vendor's name in `delivery_company`, as FileMaker's text always was; an old
value matching no vendor stays as its own option). Choosing one copies the
vendor's `rep_phone` and `rep_email` at the order's kitchen (else any shop)
into `delivery_company_phone` and the new `delivery_company_email` (164) in the
same write (`alsoUpdate`). **Request Quote** fills the new
`delivery_quote` template (Settings → Messages → Delivery quote request;
FileMaker's script with `{org}` for its hardcoded signature and no Delivery
Type line, since there is no such field) into an editable compose card, and
`send-special-order-email`'s new `kind: "delivery_quote"` branch sends it from
the special orders mailbox, unthreaded, and logs "Delivery quote requested from
…". Tokens: `{pickup_address}` (the kitchen's shipping address),
`{delivery_address}` on one line, `{boxes}`, `{weight}`, `{delivery_time}`
(the window's END, as FileMaker sent), `{delivery_window}`. Fixtures:
`deliveryQuote.fixtures.ts`.

**2026-10-01 — Request delivery** beside Request Quote (Mark, with FileMaker's
booking script). `CarrierEmail` (was `RequestDeliveryQuote`) draws both from
`buildCarrierEmail(kind, …)`; the new `delivery_request` template is on
Settings → Messages. FileMaker's three hardcoded values became tokens:
`{pickup_phone}` is the KITCHEN's shipping phone (FileMaker printed
(213) 995-6191 for every shop — type it into the template if that number is
the one carriers should call), `{notify_emails}` is `settings.billing.email`
then the customer's email (else the day-of contact's), de-duplicated, and the
signature is `{org}`. `{pickup_time}` is the window's START, as FileMaker sent.
No Delivery Type line. `send-special-order-email` takes `kind:
"delivery_request"` through the same branch and logs "Delivery requested from
…" (DEPLOYED).

**2026-10-01 — the invoice list gets an Issued window** (Mark: "add a
rangepicker to the customer invoices filter row with some sensible options").
A `RangePicker` straight after the search, over `issued_on`, presets This Week ·
Previous Week · This Month · Last Month · Last 90 Days · This Year · Last Year ·
All Time (`lib/invoiceRange`). **ALL TIME IS THE RESTING VIEW** — what the list
showed before — so an old overdue invoice never vanishes because the list
opened on a window. It is `specialOrderRange`'s design, one `?issued=` token
that is a preset key or `from..to`, but a CLIENT filter, since this page fetches
every invoice. The `from..to` parser moved into `lib/dateRange`
(`parseRangeToken`/`rangeToken`) so the two lists share it, and that move
found `dateRange`'s `isRealDate` THROWING on a month past 12 (Invalid Date's
`toISOString`) where the special-order copy had guarded it — which also meant a
hand-typed `?from=2026-13-45` could take down the PO, bill or items list. Fixed
at the source, with fixtures.

## One email conversation per order (migration 167, 2026-10-02)

Mark: "something we lost from FMP that would be nice to have again: threaded
emails … This is really only applicable to special orders." Then: "keep the
subject the same even if the title changes, but make the subject a little
smaller, i.e. 'Donut Friend SO-10098: Smith Wedding'. Build it."

- **Two columns on `special_orders`:** `thread_message_id` (the Message-ID
  every later customer email answers) and `thread_subject` (the subject they
  all go under). Backfilled from 051's `inbound_message_id`, with the subject
  "Re: " the inquiry confirmation's so the 12 existing inquiry threads hold.
  `inbound_*` stay as the inquiry's own record.
- **`_shared/orderThread.ts`** opens or continues the thread: an order with a
  root gets `In-Reply-To`/`References`; one without gets a generated
  `Message-ID` on this email, recorded only AFTER the send (`is null`-guarded),
  so a failed send never leaves a root no message carries.
- **The subject is fixed by the FIRST customer email and never rewritten.**
  Template `orgs.settings.special_orders.thread_subject`, default
  `{org} {number}: {title}` (no title → "Donut Friend SO-10098"). Pure rule in
  `_shared/threadSubject.ts`, MIRRORED as `threadSubject` in
  `lib/specialOrderDocs`; `threadSubject.fixtures.ts` runs both over the same
  cases (checked: changing the server copy turns it red).
- **What threads:** the inquiry confirmation (`submit-inquiry`, which now
  starts the thread under the new subject — the inquiry's own subject template
  is unused), quote, invoice and receipt (`send-special-order-email`; the
  compose card shows `orderEmailSubject`), the approval confirmation
  (`approve-quote`), and — for an invoice covering ONE order — the customer
  invoice email and `square-pay`'s Payment received. **What does not:** the
  kitchen sheet (it used to thread onto the inquiry like everything else, which
  was wrong), the carrier emails (never did), statements, and multi-order
  invoices, which keep their own subjects.
- Settings → Messages → Orders gained **Order email subject**; the inquiry,
  quote and receipt lost their Subject boxes (none had been customised).
- **APPLIED 2026-10-02** (via `db query --linked`, in a transaction, at Mark's
  word; 12 roots and subjects carried over) and the four functions deployed
  with their JWT settings unchanged (`submit-inquiry` `--no-verify-jwt`, the
  other three verified). Not verified by a real send.
  **Order of operations, for any rebuild: apply 167, then deploy
  `send-special-order-email`, `approve-quote`, `square-pay` and
  `submit-inquiry`, then ship the web change** — `fetchOrderDocData` selects
  `thread_subject`, so the web half without the column breaks every order
  document send.

## Switching to pickup removes the delivery charge, after asking (168, 2026-10-02)

Mark: "when the user changes an order from delivery to pickup, we either need
to hide and disregard the delivery fee if there is one or delete it", then
"you should prompt the user to make sure they want to clear the fee before
doing so".

- **Deleted, not disregarded:** an order's money is worked out twice
  (`orderTotals` and `special_order_money`) and read by documents, invoices,
  balances, Square and QuickBooks; a charge that is gone needs no second rule
  in each. The change log keeps the old figure.
- **`FulfillmentCell`** replaces the generic pick cell on the record: picking
  Pickup on a delivery order with a charge asks "Remove the $X delivery
  charge?" (Cancel keeps delivery and the fee), then writes `fulfillment` and
  `delivery_charge = null` in ONE update.
- **Migration 168**, a BEFORE UPDATE OF fulfillment trigger, does the same for
  any other path, ONLY on a switch. Tested on a temp table in a rolled-back
  transaction (switch clears; untouched pickup keeps; to-delivery no-op; both
  columns in one statement still clears). **APPLIED 2026-10-02** at Mark's
  word (`db query --linked`, in a transaction): trigger present, anon cannot
  execute the function, and the 377 existing pickup-with-charge orders were
  untouched (377 before and after).
- **Found, not changed:** 377 orders were already pickup WITH a charge,
  including every Cafe Knotted standing-order day ($40, $50 since 10-05) —
  real deliveries marked pickup — and SO-10055 (a lead) at $4,000.00. Money
  keeps showing the Delivery charge row on any pickup order that carries one,
  so nothing is counted but hidden; it hides only on pickup orders without one.

## An unread /inquiry note flags the Notes tab (169, 2026-10-02)

Mark: "if an inquiry comes in with a note, add some sort of alert on the label
for the Notes tab. A '!' with a yellow background", then "the alert can be
removed once the user has viewed the tab."

- The customer's words are `notes_general` on a `source = 'inquiry'` order
  (`create_inquiry` writes the interest and description there).
- **`special_order_note_reads`** (169): one row per order once anybody opens
  its Notes tab (`MarkNoteRead`, an insert-or-nothing on mount). Its own table
  so a look never runs the order's update triggers or moves `updated_at`, and
  so staff who may read an order can clear it. Membership-only policies.
  Read for EVERYBODY, not per person: the question is whether the customer's
  note has been read.
- **`ui/AlertMark`**, reached through `alert` on `TabPicker` options and
  `SectionNav` items: a bold "!" on the yellow fill. Hidden while you are on
  the Notes tab.
- Backfill: the 5 inquiry orders past the lead stage are marked read; the 3
  open leads with notes keep the mark.
- Without 169 the read query fails quietly: every inquiry order with a note
  shows the mark and opening the tab cannot clear it. Nothing else breaks.
- **APPLIED 2026-10-02** at Mark's word (`db query --linked`, in a
  transaction): RLS on, 2 policies, anon cannot read, 9 orders marked read by
  the backfill, 3 open leads flagged.

- **The general note on Info too (2026-10-17).** Mark: the "!" clears as
  soon as anybody looks, "so the next person who looks at it is unaware a note
  exists." The read is per ORDER, not per person, by design (above). Rather
  than make it per person, `notes_general` now also sits on the Info tab, a
  wide boxed row under Pickup / delivery and Allergies (moved there from the foot of Customer the same day): the same column and the same cell,
  not a copy. The "!" stays. Opening Info does not mark the note read; only
  the Notes tab does.

## The inquiry note is its own field, and the "!" is per person (206, 2026-10-17)

Mark: "I don't like that general notes are shared with inquiry notes. I think
we need to create an 'inquiry note' field that is used only to store notes from
the customer … General notes should be internal notes from staff about the
order. Both … displayed on the notes tab. When a special order is created from
an inquiry, the app should add 'See inquiry notes.' to the general notes. The
flag should track which user views the notes page and only be cleared per
user."

- **`special_orders.inquiry_note`**: the customer's words (interest, then
  description). `create_inquiry` writes them there and puts "See inquiry
  notes." in `notes_general`, only when the customer wrote something.
- **Notes tab:** "From the inquiry (prints nowhere)" sits above General,
  READ-ONLY (what the customer sent; replies go in General), and only when
  there is one.
- **Backfill, measured first:** all 27 inquiry orders still held exactly what
  `create_inquiry` wrote (rebuilt from `source_payload`), so 19 moved whole and
  8 have no note. The log and `updated_at` triggers were off for it.
- **`special_order_note_reads` is per person:** key `(order_id, read_by)`, and
  the insert policy only lets you record your own read. 169's reader-less rows
  were dropped; inquiry orders past the lead stage are marked read for every
  member at the time (12), and open leads keep only real reads. Someone who
  joins later sees the "!" on older inquiry orders until they open Notes.
- **Dry-run** on the hosted DB in a transaction that raised its results
  (number function stubbed): 19 moved, 8 empty, 206 read rows, a new inquiry
  got "See inquiry notes." + its words, a member could record their own read
  and was refused one for another member, sequence unchanged, nothing left.
- **Order:** 206, then the web change (it selects `inquiry_note`).
- **APPLIED 2026-10-17** at Mark's word (`db query --linked`, in a
  transaction), after saving the 17 old read rows and the 27 inquiry orders'
  general notes to `FMP Export/pre206-inquiry-notes-2026-10-17.json`: 19
  moved, 8 empty, 206 read rows with none reader-less, key `(order_id,
  read_by)`, `create_inquiry` writes the pointer and keeps its grants, both
  triggers back on, no log lines written.

## The delivery window is the ready and event times (170, 2026-10-02)

Mark: "window opens = ready time; window closes = event time. Keep Event Time
and Ready Time, and use in place of Window Opens and Window Closes", and "for
delivery orders, if ready time is blank and an event time is entered, set the
ready time to 2 hours before the event time. For pickup orders, set it to the
event time."

- **Measured first:** the window agreed with ready/event on all but one order
  each way (SO-10098 — kept fields win); 1 ready and 2 event times were blank
  where the window had a value, and the merge fills them. Every window value
  is saved in `FMP Export/pre170-delivery-windows-2026-10-02.json` (8,245).
- **170 drops `delivery_window_start` / `_end`.** No live function or view
  named them.
- **The app reads ready → event as the window:** `{delivery_window}`,
  `{pickup_time}` (ready), `{delivery_time}` (event), the fulfillment note,
  and the time under Delivery on the order's document (a ready time equal to
  the event time prints once; an event time alone prints bare). The Delivery
  tab lost its Window opens / Window closes rows; the times live on Info.
- **Ready time from event time:** a BEFORE INSERT trigger and a BEFORE UPDATE
  OF event_time trigger fill a BLANK ready time — delivery 2 hours before
  (held at midnight rather than wrapping before 2 AM), pickup the same time.
  A typed ready time is never moved; a cleared one stays clear until the event
  time changes. Tested on a temp table in a rolled-back transaction.
- **Order:** the web change first (it no longer selects the columns), then
  170 — the other way round, the order page's select fails on the dropped
  columns.
- **APPLIED 2026-10-02** at Mark's word (`db query --linked`, in a
  transaction): ready times 8,092 → 8,093 and event times 8,210 → 8,212 (the
  three blanks filled), both window columns gone, both triggers present, anon
  cannot execute the function. SO-8291, SO-7110, SO-9357 and SO-10098 read
  as expected.

## One discount or the other (2026-10-02)

Mark: "if a user enters a dollar discount amount, the percentage discount
field should be cleared disabled, and vice versa. Clearing it enables both
fields again."

- `OrderTotals`: entering a dollar discount writes `discount_rate = null` in
  the SAME update (`alsoUpdate`), and the percentage the other way; each cell
  is disabled while the other holds a value (null, blank and 0 are "no
  discount"). An order holding both keeps both enabled so either can be
  cleared. `InlineValue`'s `disabled` now reaches the typed kinds' resting
  button (greyed, box kept), not only dates.
- **Found: 492 FileMaker orders carry BOTH**, and `orderTotals` /
  `special_order_money` ADD them — every one is the percentage plus its own
  dollar figure (491 to the cent, SO-8432 one rounding step off), so each is
  discounted twice. 345 have payments (so they read as overpaid), none is on
  an app invoice, 29 are cancelled, and one is live: SO-9849, a quote for
  10/19 at $880.22 where it should be $84.60 higher.
- **171 FIXED THEM, at Mark's word ("Fix all 492"), APPLIED 2026-10-02:**
  `discount_amount` cleared where the rate was also set, the percentage kept.
  Rows as they stood saved in `FMP Export/pre171-double-discounts-2026-10-02.json`.
  After: none holds both; **255 of the 345 paid orders now balance to the
  cent** (before, all read overpaid), 1 is overpaid, and 89 owe — $3,266.40,
  every event before 2026-07-26, and NOT the cleared amount (0 of 89 equal it,
  taxed or not), so that is an older FileMaker mismatch rather than this fix.
  SO-9849's total went $880.22 → $973.49 (the $84.60 plus its tax). SO-9868
  and SO-9844 no longer total below zero.

## The rush fee pair excludes itself too (2026-10-02)

Mark: "we need to do the same with rush fee as we did discount."

- `OrderTotals`: a dollar rush fee clears `rush_rate` in the same write and a
  rate clears `rush_fee`; each is disabled while the other holds a value;
  clearing opens both. The dollar box no longer shows what a rate came to,
  read-only — that figure is the right-hand column's "Rush fee".
- A rate of 0 counts as SET (118: "no rush fee on this one"); a $0 fee does
  not. `orderTotals` already lets a rate win, so nothing was ever counted
  twice here.
- Data: no order holds a rush rate yet, and none holds both, so no migration.

## SO-10104 merged into SO-10102 (2026-10-02, a one-off data fix)

SO-10102 (Catering, pickup 10/5 10:00) was paid; the customer added 50 of each
donut, and a second order, SO-10104, was made and invoiced (INV-10008,
QuickBooks, paid $264.60) instead of increasing the first. Mark: "Can we merge
them?" — then "Merge and delete SO-10104".

Done in one transaction that checked itself before committing: SO-10102's two
lines went 280 → 330; INV-10008's three lines re-pointed to SO-10102 (wording
unchanged, through the freeze's own `rf.invoice_line_write` bypass); the
$264.60 application re-pointed; the two documents moved; a log note written;
then SO-10104 deleted. After: total = paid = $1,746.36, unbilled $0, two
invoices and two payments on one order, QuickBooks untouched. Rows saved first
to `FMP Export/pre-merge-SO-10104-into-SO-10102-2026-10-02.json`.

**The trap worth remembering for any future merge:** deleting an order runs
`trg_special_order_takes_its_payments`, which DELETES every payment applied
only to it. Re-point the applications before the delete, never after.

## 2026-10-03 — Migration 172: standing orders stopped topping up after 170

`/special-orders` showed "Standing orders were not topped up: column
"delivery_window_start" of relation "special_orders" does not exist". 170
dropped the two window columns; `ensure_standing_orders_materialized` still
copied them, and PL/pgSQL checks a column only when the statement runs, so the
drop succeeded and the function failed on its next insert. 172 is the live
function (read with `pg_get_functiondef`) minus those two columns. APPLIED
2026-10-03 by CLI at Mark's request; confirmed the live body no longer names
them and the grants are unchanged (authenticated yes, anon no). Days existed
through 10/16, so no standing day was missed. `trg_log_special_order` still
lists the two labels and is left: its loop reads only columns the row has.
**Before dropping a column, search `pg_proc.prosrc` for its name** — grepping
the migrations finds the function's history, not what is live.

**THE KITCHEN ORDER'S HEADER IS SMALLER (Mark, 2026-10-03: "the header area
takes up too much space, about half the page").** Kitchen-only styles in
`SpecialOrderPdfs.tsx` (`kH1`, `kNumber`, `statHead`, `statLine`, `kBlocks`,
`kItems`); the shared `docStyles` heading is untouched, so the quote, invoice
and receipt still set their title at 22pt. Title and number 22pt → 15pt;
Kitchen / Day / time 20pt → 13pt, with the date and the shop code moved BESIDE
their value instead of on a line beneath it; the gaps between the bands 18–20pt
→ 12pt. On the `/forms` sample the item list starts about 80pt higher and the
eight lines plus "End of list" now fit page 1. The pickup time keeps its yellow
fill and the allergen band its place above the fields.

## 2026-10-06 — Migration 174: no invoice for taxable items with no tax rate

Traci made INV-10013 for SO-10110 and the app refused to SEND it ("This invoice
charges tax but none of its orders has a tax rate"). Mark: "the app should have
refused to create the invoice without a tax rate set instead of refusing to
send it."

- **How the rate came to be empty:** SO-10110 was a DELIVERY lead from
  `/inquiry` with no basket. A delivery has no pickup shop (162), so no rate
  from one, and 133's fallback to the price shop's rate ran only when the form
  sent items. Staff added the items a day later; nothing sets a rate then.
- **Why nothing said so:** the order's total simply carried no tax, the invoice
  copied it with $0 tax, and the only check was `qbo-sync` choosing a tax code
  by rate. A Square-collected invoice would have gone out untaxed.
- **174, three parts:** `create_inquiry` takes the price shop's rate whenever
  there is no pickup shop, basket or not. `order_invoice_refusal` refuses an
  order with taxable items and an EMPTY rate — every create passes through it
  via `add_orders_to_customer_invoice`. 0 is a rate (Knotted's days are 0%) and
  is allowed. In the app, `missingTaxRate` (`lib/specialOrders`) is the one
  rule: the Money block marks Tax rate "not set", and both create dialogs
  (`createRefusals`, `newInvoiceProblem`) say it before anything is written.
- **Measured:** 39 orders have an empty rate, all FileMaker history, none live
  in the last 30 days, so no backfill. Both functions compile in a throwaway
  Postgres 15; the bodies are the live ones (`pg_get_functiondef`).
- **Not changed:** `update_order_on_customer_invoice` and
  `revise_customer_invoice` do not ask `order_invoice_refusal`, so clearing the
  rate on an order already on a draft is still caught only at send.
- **APPLIED 2026-10-06** by CLI at Mark's request (`db query --linked`, in a
  transaction). Confirmed after: both live bodies carry the 174 change and the
  grants are as before (`create_inquiry` anon and authenticated;
  `order_invoice_refusal` neither).

## 176 — an invoice bills what was added (2026-10-06)

Knotted raised SO-10085 and SO-10086 (560 a day → 1,300 and 1,100) after
INV-10000 had billed them and been PAID through QuickBooks. Mark put both on a
new invoice, INV-10014, and the send refused: "A deposit or a "Less invoice"
line cannot go on a QuickBooks invoice yet". Revise was no way out either —
`revise_customer_invoice` refuses a QuickBooks invoice with money on it.

- **What 141 did:** an order its other invoices already bill was copied as ALL
  of its charges and then `prior_billing` ("Less invoice INV-10000", −$918.00).
  Right to the cent and unreadable to QuickBooks, which works its own figures
  out from the lines it is sent.
- **Mark chose billed-by-quantity**, the way an ERP tracks quantity invoiced on
  an order line, over teaching the push to net the figures (which would have
  left the paper and QuickBooks saying different things).
- **176:** `order_invoice_lines` copies WHAT WAS ADDED when every difference is
  an addition: each item for the quantity its earlier invoice lines have not
  billed (matched on `special_order_item_id`, at the order's price), an item
  billed in full left off, and delivery / rush / discount / tax for what was
  not billed of each. A PRICE that went up on billed units is its own line with
  no quantity ("Bismark — price change on 560 already invoiced"), and a line
  with no quantity is how the next copy knows not to count it as units. Any
  rounding cent goes on the largest line, so the group still nets to
  `special_order_unbilled` exactly. `write_order_invoice_lines` adds
  " · in addition to INV-10000" to the group's `order_label`, which the band,
  the paper's row, the pay page and QuickBooks' line all read.
- **"Less invoice" stays** for what a quantity cannot say: an item that went
  down, was removed (the FK's set null) or changed its tax; a price, delivery,
  rush or tax that went down; a smaller discount; a changed tax rate; and an
  earlier invoice that is a deposit or a pre-141 one-line order. Those copy
  exactly as before, and are still Square-only. A decrease on a paid QuickBooks
  invoice has no clean path — that is a credit memo, on the not-built list.
- **Nothing else in SQL changed.** With no `prior_billing` line,
  `customer_invoice_send_problems`, `customerInvoiceRefusals`, the pay
  breakdown and the payment split all treat the group as ordinary charges.
- **The list had refused first.** Create Invoice… treated any order on a live
  invoice as "already on an invoice — void that one first"; the database never
  had that rule. `InvoiceCandidate.on_invoice` became `unbilled` (set only when
  an invoice bills the order): refused when nothing is left ("already invoiced
  in full"), otherwise the dialog shows what is not billed. The list page sums
  `invoice_billed` per order by `special_order_billed`'s rule (not void, not a
  draft revision); the order record passes its existing `unbilled`.
- **Verified** on a throwaway Postgres 15 with 001–175 replayed, as the owner
  role, the scenario run BEFORE 176 (the Less-invoice lines and the refusal
  reproduce exactly) and after (applied twice): Knotted's two days copy as
  740 × $1.55 = $1,147.00 and 540 × $1.55 = $837.00, no delivery, send problems
  empty, and a QuickBooks payment of $1,984.00 splits 1,147 / 837. Also: a taxed
  and discounted order with a new item; one item down and one up (falls back);
  a price rise then a third invoice ("in addition to INV-10000, INV-10001");
  a price drop (falls back); deposit first (falls back); delivery-only added;
  an item removed (falls back); revising either invoice; fractional quantities;
  billed in full still refused. Every one nets to unbilled 0.00. It caught one
  bug: a NEW item read as "tax changed" off the left join's empty row, which
  sent the taxed case to the fallback.
- **Measured on the live DB:** no invoice, draft or sent, carries a
  `prior_billing` line, so nothing existing reads as changed; the live bodies
  of both replaced functions are 143's and 141's.
- **Not verified:** the list and the dialog in a browser (the pane was signed
  out), and a real QuickBooks push of an added-quantity invoice.
- **A draft copied before 176** would read "The order has changed" and
  re-copy on Update; there are none.
- **APPLIED 2026-10-06** by CLI at Mark's request (`db query --linked`, in a
  transaction). Confirmed after: both replaced bodies carry the 176 change, the
  three helpers exist, none of the five is executable by anon or authenticated,
  and a read-only `order_invoice_lines` for SO-10085 and SO-10086 returns
  740 × $1.55 = $1,147.00 and 540 × $1.55 = $837.00, "in addition to INV-10000".

### 2026-10-07 — the quote, invoice and receipt list items the way the Items tab does (a trial)

Mark: "display special order items in a quote, invoice, receipt, etc. in the
same order and with the same grouping as in the items tab … Can we try that?"

- **What changed:** `OrderDocumentPdf` takes a `grouping` and runs its lines
  through `groupLines` — the Items tab's own function, so the bands, their
  order, the Size and Cut levels under Item type and the skipped empty
  sub-level are the screen's. Each band carries its qty and cost under those
  columns. The row numbers count down the page as printed. `none` is the
  document order (`sort`), as before, and draws exactly what it drew.
- **Where the grouping comes from:** `readLineGrouping()` — the Group by of
  the browser that renders the PDF, read at render time
  (`renderOrderDocument`, so Send and the QuickBooks attachment; and `/forms`).
- **NOT DONE, and each needs a decision first:**
  - The Group by is a per-BROWSER preference, not a fact about the order. Two
    people sending the same quote can send two layouts, and a customer's own
    browser has no preference at all — so `/q`'s line list and the signed
    quote rendered there stay ungrouped. Following the Items tab everywhere
    means storing the grouping on the order (a migration).
  - The customer invoice (`CustomerInvoicePdf`, `/pay`) prints its own frozen
    `customer_invoice_lines`, which carry a description and no type, size or
    cut. Grouping a one-order invoice's items means copying the taxonomy onto
    the invoice line (a migration, and the copy functions).
  - The kitchen sheet keeps its size classes.
- **Verified** by a Node render of the quote over the /forms sample plus three
  added lines, at None, Item type and Price; `tsc`, eslint and the 2,255
  fixtures pass. **Not verified:** a real Send from the browser.
- **The Item type band is not printed** (Mark, same day: "I would hide the
  type header though. Still sort by it but just hide the header"). The lines
  keep the type's order and a 10pt gap marks each change of type; Size and Cut
  keep their headings, moved one step left. On the PDF only — the Items tab
  still draws the black band. Known cost: two types each holding Minis print
  two "MINI" headings with nothing naming the type above them.

### 2026-10-07 — the grouping is stored on the order (migration 177)

Mark: "store the grouping on the order", "hide the donut counts in the
headers", and "move the cost column after the price column. Make the item
column a little wider and the notes column a little smaller by the same
amount".

- **177** adds `special_orders.line_grouping` (`none` by default, checked
  against `LINE_GROUPINGS`). `none` is what every order prints today.
- **The Items tab** reads and writes it (`OrderLines`, `lib/latestWrite`).
  Gated on the page's write permission, NOT the schedule's item lock — banding
  changes nothing the kitchen makes. A read-only member can still regroup the
  screen for the visit. `lib/lineGroupingPref` (the localStorage preference)
  is deleted, and this supersedes the "per browser" note above.
- **The documents** read `OrderDocData.line_grouping`. The quote snapshot
  carries it and each line's donut, type, cut and size, so `/q` bands its list
  and the signed quote is banded as sent. A snapshot from before this has
  neither and lists its lines as sent.
- **On the paper only:** a band shows its cost and no quantity; the columns
  run Item · Qty · Price · Cost · Notes, with Item 200pt (was 170) and Notes
  30pt narrower. The Items tab keeps its own columns and its quantities.
- **Not copied** by `copy_special_order` or the standing-order materializer,
  so a duplicate and a standing order's days start at None. **Still not
  grouped:** the customer invoice and `/pay` (frozen lines carry no taxonomy).
- **Verified:** Node renders of the quote at Item type, Item size and None,
  and of a signed quote built through `quoteSnapshot`; `tsc`, eslint, 2,255
  fixtures. **Not verified:** the Items tab's save and `/q` in a browser —
  both need 177 applied first.
- **APPLIED 2026-10-07** by CLI at Mark's request (`db query --linked`, in a
  transaction). Confirmed after: the check constraint is in place and all
  8,400 orders read `none`.
- **Cost is the last column again** (Mark, same day): Item · Qty · Price ·
  Notes · Cost. Item keeps its 200pt.
- **Item is 230pt** (Mark, same day: "a little more width"), Notes another
  30pt narrower.

### 2026-10-07 — a standing order's days take its grouping (migration 178)

Mark: "make copies and standing orders inherit the grouping."

- **Copies already did.** The note above ("Not copied by `copy_special_order`")
  was WRONG: 114's function copies the whole row through `to_jsonb` and strips
  a named list that `line_grouping` is not on. Read off the live body. Nothing
  to change for a duplicate, a template, or an order made from one.
- **178** adds `line_grouping` to `ensure_standing_orders_materialized`'s
  insert list and select — the live body (172's) with those two lines added,
  diffed to confirm nothing else moved.
- **Days already made are not touched**, and changing a standing order's
  grouping later reaches only the days made after. All orders read `none`
  when it was written, so no backfill.
- **Not verified:** not run anywhere — WRITTEN, NOT APPLIED.
- **APPLIED 2026-10-07** by CLI at Mark's request (`db query --linked`, in a
  transaction). Confirmed after: the live body names `line_grouping` twice
  (none before), and its grants are unchanged (authenticated yes, anon no).
  The function itself has not been run since — the next top-up is its test.

### 2026-10-07 — Hide From Customer, a checkbox on an order line (migration 179)

Mark: 'add a check box column to the special order items "Hide From Customer"
that, when selected, hides that row on quotes, invoices, and receipts, but NOT
kitchen orders. put the column after tax column.'

- **179** adds `special_order_items.hide_from_customer` (false by default) and
  adds it to the standing-order materializer's item insert (178's body, two
  lines changed, diffed). `copy_special_order` copies whole rows and needed
  nothing.
- **The Items tab** has the column after Tax (`OrderLines`): `ui/Checkbox`,
  written like Tax. Duplicate carries it. The spans that cross it (band, line
  2's tail, the empty row, the footer's count) are each one wider, and the
  table's minimum width went 54rem → 60rem.
- **IT HIDES THE ROW, NOT THE MONEY.** Nothing that computes money reads the
  column, so a hidden line with a price leaves rows that do not add up to the
  subtotal. Deliberate and unguarded; the use is a no-charge line the kitchen
  needs and the customer does not.
- **Where the row is left off:** `customerLines` (lib/specialOrderDocs) feeds
  `OrderDocumentPdf` — quote, invoice, receipt, and its Items count — and
  `quoteSnapshot`, so a hidden line never reaches the `/q` link or the signed
  quote. The kitchen order and the production packet read `order.lines`
  directly and print it.
- **The customer invoice** keeps the line in `customer_invoice_lines` (the SQL
  copy is unchanged). `fetchInvoiceView` reads the flag LIVE through
  `special_order_item_id` and marks the line `hidden`; `invoicePaper` leaves
  it out of a one-order invoice's itemized rows, which is what the PDF, the
  email's text and the pay page's snapshot are built from. So the one
  departure from "frozen": un-hiding an item later changes a re-rendered
  invoice's rows (never its amounts). The in-app invoice record shows every
  line.
- **Verified:** a Node render with one line hidden — absent from the quote
  (Items 8 of 9), present on the kitchen order; fixtures for `customerLines`
  and `invoicePaper`; `tsc`, eslint, 2,256 fixtures. **Not verified:** the
  column in a browser, and a real invoice — both need 179 applied.
- **APPLIED 2026-10-07** by CLI at Mark's request (`db query --linked`, in a
  transaction). Confirmed after: the column exists and all 48,061 lines read
  false; the materializer's live body names `hide_from_customer` twice and
  still names `line_grouping` twice; its grants are unchanged. The materializer
  has not run since 178 or 179 — the next top-up is its test.
- **Only a line with no cost can be hidden** (Mark, same day: "force a hidden
  line's price to $0 or disable the checkbox if the row has a cost. You
  decide"). DISABLED, not forced — zeroing a price to hide a row would change
  what the customer owes as a side effect of a display choice. The Hide box is
  disabled while `lineTotal` is not zero (a tooltip says why), and a hidden
  line's Price is read-only until it is unticked; its Qty stays editable,
  because the kitchen needs it. This supersedes "deliberate and unguarded"
  above. **UI only:** there is no database check, so a write from outside the
  Items tab could still pair the two. Not verified in a browser.
- **180 — the database check** (Mark, 2026-10-08: "add the database check"):
  `special_order_items_hidden_has_no_cost`, `not hide_from_customer or
  round(qty × unit_price, 2) = 0`, nulls as zero — `lineTotal`'s arithmetic.
  This supersedes "UI only" above. Measured first: 1 line hidden, 0 that would
  fail; nothing in the schema or the edge functions rewrites a line's price or
  quantity in bulk. **APPLIED 2026-10-08** by CLI (`db query --linked`, in a
  transaction); confirmed validated. **Not verified:** that a refused write
  reads sensibly in the app — the Items tab cannot produce one, so nothing
  words the constraint's error for a person.

### 2026-10-08 — the customer invoice PDF bands a one-order invoice's items

Mark: "group the order items on an invoice pdf as well."

- **No migration.** `fetchInvoiceView` already loads the invoice's orders and
  their items; it now also reads the order's `line_grouping` and each item's
  donut, type, cut and size, and puts them on the invoice line through
  `special_order_item_id` — LIVE, like 179's `hidden`. The frozen lines and
  the SQL copy are untouched, and so is every amount.
- **`invoicePaper`** runs the items through `groupLines` and returns
  `detail.groups` beside `detail.rows`; the rows are in band order.
  `CustomerInvoicePdf` draws the groups by the order documents' rules: Item
  type sorted by and not printed, a band shows its amount and no count.
- **Only where items are listed at all:** a ONE-order invoice with no Delivery
  other charge. A weekly invoice is a row per order and has no items to band.
- **`/pay` and the email's text** read `detail.rows`, so they list the items
  in the same order with no headings. Mark asked for the PDF.
- **A line whose order item is gone**, and 176's added-quantity lines if they
  carry no item id, have no taxonomy and fall in the empty band.
- **Verified:** a Node render of a one-order invoice at Item type and Item
  size; a fixture for the bands; `tsc`, eslint, 2,256 fixtures. **Not
  verified:** a real invoice loaded from the database.
- **A band on the paper is its label alone** (Mark, 2026-10-08: "remove the
  price subtotals from the headers on the pdf invoice, quote, and receipt as
  well") — on the order documents and the customer invoice. `detail.groups`
  still carries each band's `amount`; nothing prints it. The Items tab keeps
  its quantities and totals.

### 2026-10-13 — an inquiry's time is inside the shop's opening hours (200)

Mark: "limit pickup times to between 30 minutes after opening and 30 minutes
before close only, using store hours set Locations. For delivery, we need to
limit event times to between two hours after opening up until close."

- **The hours are the location record's** (017): `open_days` and the two
  per-weekday time arrays. Pickup is opening + 30 min to close − 30 min;
  a delivery's event time is opening + 2 h to close. DF01 on a Friday
  (10–10): pickup 10:30 AM–9:30 PM, delivery 12:00 PM–10:00 PM.
- **The margins are org settings with those defaults**
  (`special_orders.inquiry_pickup_after_open_minutes`,
  `inquiry_pickup_before_close_minutes`,
  `inquiry_delivery_after_open_minutes`). Nothing writes them yet.
- **Migration 200:** `inquiry_time_window` (internal) works out the window;
  `inquiry_hours` (anon) hands the form the hours and margins;
  `create_inquiry` refuses with a new state, `time_unavailable`, after 192's
  reroute so the shop judged is the one the lead is made at.
- **The form** (`lib/inquiry`: `inquiryTimeWindow`, `validateInquiry`'s third
  argument) says "Pickup is between 10:30 AM and 8:30 PM that day." under the
  Time field as soon as an outside time is in the box. The picker still
  offers every hour.
- **Nothing is refused** when the shop has no hours typed for that weekday,
  the weekday is not an open day, or the margins leave no window.
- **NO PREFERENCE IS JUDGED BY THE SHOP THE LEAD GOES TO**, which is DF01
  unless it is blacked out. So a no-preference pickup at 8 AM is refused
  though DF02 opens at 7. Not rerouted by time; ask before building that.
- **A delivery before its address is quoted** is judged by the default shop
  in the form and by the nearest shop once quoted, as the gate does.
- **Verified:** dry run of 200 on the hosted database in a transaction that
  never committed (windows for both shops, four refusals, four accepted at
  the edges, anon cannot call the internal function); fixtures broken and
  restored; `tsc`, eslint, 2,364 fixtures. **200 APPLIED 2026-10-13**, and the form checked in a browser: both sentences appear for 8 AM on a Friday. No inquiry was submitted.

### 2026-10-13 — an inquiry is for tomorrow at the earliest (201)

Mark: "the inquiry form should not allow the user to select dates in the past
or the current day."

- **The form:** the calendar disables today and every day before it, and a
  typed one reads "Choose a date after today." at once (`validateInquiry`'s
  fourth argument). Today is the org's (`todayIn(rules.timezone)`), which is
  UTC until the menu has loaded.
- **Migration 201:** `create_inquiry` refuses `v_date <= v_today` with a new
  state, `date_past`.
- **Verified:** dry run of 201 on the hosted database, never committed
  (yesterday and today refused, tomorrow created); the form in a browser;
  a fixture broken and restored; `tsc`, eslint, 2,366 fixtures. **201 APPLIED 2026-10-13**; the live gate answers `date_past` for today.

### 2026-10-20 — a receipt for an incomplete order asks first

Mark: "if a user tries to send a receipt for a special order that isn't
complete, i.e. isn't paid for, or doesn't have delivery scheduled, etc., then
the app should warn them before continuing."

- **The rule** is `lib/receiptReadiness`'s `receiptGaps`, read off what the app
  already says complete means: `paidTodo` puts Send Receipt after the money
  AND the courier, and the receipt's fulfillment paragraph prints the event day
  and the ready time (`event_time`). Missing, in this order: still a Lead or
  Quote (a price offered, not a debt, so no amount is named); a balance over
  half a cent; a delivery with no `delivery_scheduled_at`; no event date; no
  event time ("pickup time" or "delivery time"). A canceled order says only
  that it is canceled.
- **Calls made without asking, for Mark to overrule:** `ignore_balance` does
  NOT excuse a balance (the flag keeps an order off the unpaid queue; it does
  not make it paid); a credit counts as paid; a pickup needs no booking;
  production (printed, scheduled) is not asked, since a paid order's to-do has
  gone straight to Send Receipt since 2026-10-01; a receipt already sent is not
  a gap.
- **Where:** Send ▸ Receipt and Download ▸ Receipt, before anything renders,
  via `confirmDialog` ("Send a receipt for an incomplete order?" with the gaps
  as a `·` list, "Send Anyway" / "Download Anyway"). Download asks too because
  it stamps `receipt_sent_at` like a send. Preview never asks. A complete order
  goes straight through. The detail page computes the gaps from the row and
  `totals.balance` and hands them to `SendDocument` as `receiptGaps`.
- **Verified:** 17 fixtures, broken four ways (no delivery clause, no epsilon,
  balance excused, no canceled early return) and restored; `tsc`, eslint, 2,446
  fixtures. **NOT checked in a browser**: the pane sat on `/lock`.

### 2026-10-21 — one conversation per order, for real (migration 210)

Mark: "figure out why they aren't threading the way I asked for several weeks
ago … from the inquiry email forward, all emails to this customer regarding
their order should be together in a single thread, including the notification
emails when they approve or pay." Read in Mail.app and in Gmail; neither
threaded.

- **167 had never threaded anything.** Read off the specialorders@ mailbox:
  SO-10136's inquiry confirmation was stored as root
  `<rf-f814b734…@donutfriend.com>` but went out as
  `<CAP6m4V8_…@mail.gmail.com>`. **`users.messages.send` REPLACES a supplied
  Message-ID** (`email.ts` had said the opposite), so every later email was
  `In-Reply-To` an id no message anywhere carried; `rfc822msgid:` finds
  nothing for it. All 41 roots written since 167 were of this kind. Second
  cause: **in the sending mailbox an API send joins a conversation only when
  it names its `threadId`** (Gmail's rule: threadId, reply headers, same
  subject), and nothing passed one, so SO-10136 was six one-message
  conversations. Third: the shop notices went to specialorders@ under their
  own subjects with no headers at all, by design.
- **The send path now reads back what Gmail actually did.** `sendMailWithIds`
  (`_shared/email.ts`) returns `{ ref, messageId, threadId, note }`: the
  `threadId` from the send response and the real Message-ID from a
  `messages.get?format=metadata` right after. `sendMail` still returns the
  provider ref, so the other senders are untouched. A stored conversation
  Gmail refuses (404/400: deleted, or another mailbox) is retried as a new
  one rather than failing a customer's email.
- **`special_orders.thread_conversation_id` (210, APPLIED 2026-10-21)** holds
  the Gmail `threadId`. `orderThread` puts it in `headers.threadId`, and
  `record(sent, subject)` fills root, conversation and subject each only where
  null, from what the send returned, never from what we generated.
- **The notices join the conversation.** `sendShopNotice` takes
  `threadOrderId`; the new-inquiry, quote-approved and (one-order) paid-online
  notices go under the ORDER's subject, because Gmail splits on a changed
  one. What happened moves from the subject to the notice's own heading,
  which is the conversation's preview line. A notice about several orders
  keeps its own subject. `submit-inquiry` now sends the notice AFTER the
  confirmation so it has a conversation to join; a phone-only inquiry's notice
  starts the conversation itself.
- **The credential needed a second scope.** specialorders@'s refresh token
  had `gmail.send` only, which cannot read a header back. It needs
  `gmail.metadata` too (headers and labels, no bodies); `po-email-setup.md`
  A2 now asks for both. Until it is re-minted every send logs "Gmail would not
  say which Message-ID it gave the email".
- **Deployed** `submit-inquiry` and `qbo-webhook` (`--no-verify-jwt`),
  `approve-quote`, `square-pay`, `send-special-order-email`, `qbo-sync`
  (which also carried 10-20's one respelled error message); verify_jwt
  confirmed unchanged afterwards.
- **Repaired 2026-10-21, from the mailbox.** The 16 open orders (event today
  or later, not canceled) were pointed at their real conversation: of the
  conversations under the order's subject, the one with the latest activity,
  its first message's real Message-ID as root and its Gmail threadId as
  conversation (read with the Gmail connector, RAW headers; all 16 subjects
  equal `thread_subject`). The other 25 generated roots (past, canceled, test
  leads) were cleared, subject kept, so their next email starts a real
  conversation. Guarded on `like '<rf-%'` in one transaction; before-values
  were saved outside the repo. Emails already sent stay split; this only
  decides where the next ones go.
- **Token re-minted by Mark 2026-10-21** with `gmail.send` + `gmail.metadata`,
  in project 967634606189 (renamed "RF specialorders Mail"; the setup doc had
  named a project neither account has, now corrected).
- **VERIFIED 2026-10-21 by a real send** (Mark's test lead SO-10155, "Testy
  testy", to trombino@mac.com): root `<CAP6m4V_gBaJ…@mail.gmail.com>` is the
  real Message-ID, `thread_conversation_id` `1a15f42a5fdf1ebc`, no warning in
  the order's log, and the confirmation, the new-inquiry notice and the quote
  are ONE three-message conversation in specialorders@; Mark saw it thread in
  Mail.app. **Not yet exercised:** the approval confirmation and
  quote-approved notice (`approve-quote`) and the paid-online pair
  (`square-pay`, `qbo-webhook`/`qbo-sync`) — same `orderThread` path, but no
  real send has gone through them.

### 2026-10-29 — an order's emails, and whether anybody answered them (migrations 214, 215)

Mark: "Traci keeps missing incoming special order emails … is it possible to
have a tab on the special order detail page for reading and responding to
emails? could the app flag when a message comes in about an order?" Then,
after the inbox was measured: "Build the tab."

- **Measured first** (Gmail connector, specialorders@, 14 days to
  2026-10-29): ~117 inbox conversations held mail the app sent ITSELF (the
  `special_orders.email_cc` copy of every quote and invoice, and the shop
  notices to itself) against ~26 from customers and carriers. Traci reads the
  inbox in Mail.app on her laptop, so each customer reply sits among four of
  ours. Clearing `email_cc` (a setting, read by `documentCc`) was offered and
  not taken yet; the tab came first.
- **`special_order_messages` (214) MIRRORS the mailbox**; Gmail stays the
  record. Written only by `order-mail` with service_role; supervisor+ read,
  like the log. `special_order_mail_sync` holds where the check got to and
  its last error, which the tab prints.
- **`order-mail`** (new function, `--no-verify-jwt`; cron + three signed-in
  modes): `check` lists `after:<last check − 1 h>` (first check: 30 days),
  skips what is copied, reads ≤150 per run oldest first, and ties each to an
  order by (1) its Gmail conversation — an already-copied message, or
  `thread_conversation_id` — (2) exactly one order number in the subject
  (`number_prefix` + digits, case-blind), (3) inbound only: a sender who is
  the contact or customer of exactly ONE open order (not canceled, event ≥ 3
  days ago). Untied mail is not copied. A message from the mailbox to nobody
  but itself (a shop notice) is skipped; so are drafts, spam, trash, chats.
  `reply` sends in the conversation of the message it answers ("Re: " its
  base subject, In-Reply-To its Message-ID, its threadId), copies the sent
  message in at once, settles, and logs "Reply emailed to …". `attachment`
  re-reads the message and finds the file by PART ID, because Gmail mints a
  fresh `attachmentId` on every fetch.
- **WAITING IS NOT UNREAD.** An inbound message waits until an email to the
  customer follows it (`settle_special_order_messages` — the tab's reply, the
  app's documents, or Traci's reply from Mail.app, all of which land in Sent
  and are copied) or somebody presses **No reply needed**
  (`dismiss_special_order_messages`, definer, supervisor+, writes the log
  line). Opening the tab clears nothing.
- **Screens:** the order's **Email** tab (after Notes; orders only, not
  templates or standing orders) — conversation oldest first, quoted history
  folded (`lib/orderEmail` `splitQuoted`: "On … wrote:", wrapped Gmail
  attribution, Outlook From/Sent, trailing ">" runs), attachments as buttons,
  a yellow Waiting band, a reply box (⌘↵ sends), Check for email with the last
  check's time and error. The tab carries `AlertMark`'s "!" while a message
  waits. The **Orders list** gained an **Email** column after Number (the "!"
  and how long, oldest sorts first) and **Waiting for Reply** in the Status
  menu. The wait is computed against `renderedAt()` (`lib/today`) so it does
  not change between server render and hydration.
- **The credential needs `gmail.readonly`** beside `gmail.send`, and NOT
  `gmail.metadata` as well (`po-email-setup.md` A2 rewritten). `_shared/email.ts`
  gained `gmailAccessToken`, which `sendViaGmail` now uses — byte-identical
  behaviour, but every function importing it picks it up only on redeploy.
- **Fixtures:** `orderEmail.fixtures.ts` (addresses, order numbers, Re:
  stripping, text/HTML bodies, attachments, in/out/notice, quote folding,
  wait wording, de-duplication). Checked by breaking the ">" rule: red.
- **NOT DONE AS OF WRITING:** 214 not applied, `order-mail` not deployed,
  token not re-minted, 215 (the every-5-minutes cron, vault secrets
  `order_mail_url` and `order_mail_secret`, edge secret `ORDER_MAIL_SECRET`)
  not applied. Not seen in a browser: the pane was at the PIN lock. Not built:
  an Unmatched list for mail no rule ties (a brand-new customer's first
  email), attaching the quote PDF to a reply, an overdue alert, a morning
  summary.

### 2026-10-29 — 214 live: the first check, and what it found

Mark re-minted the specialorders@ token (gmail.send + gmail.readonly) and said
go ahead. 214 APPLIED; `order-mail` DEPLOYED with `--no-verify-jwt` (v2 decodes
Gmail's snippet, which arrives with its HTML entities still in — `&lt;`).
The first check was run from a script as Mark's owner account (a minted
magic-link session, signed out after), four runs because one reads at most 150:
**317 messages tied to 49 orders, 30 days back, no error.** By rule: 87
inbound by thread, 2 by subject, **0 by sender address**; outbound 106 by
thread, 122 by subject. Traci's Mail.app replies ARE among the outbound — Mail
saves to Gmail's Sent, so they settle a waiting message exactly as an app send
does. Every message has a body (none fell back to the snippet); 168 carry files.

**7 left waiting.** Four are thank-yous (SO-10048, -10121, -10144, -10175 —
though -10175 also asks whether there are holiday donuts), one says a PDF was
signed (SO-10157), and two are real: **SO-10152 asks for a refund for donut
holes left out of the order (Oct 26)**, and SO-10156 asks to swap letter
flavors (today). That ratio is the case for No reply needed being one click.

215 is NOT applied: the cron secret is a secret-store write, which Mark does by
hand (`ORDER_MAIL_SECRET` edge secret + the `order_mail_url` and
`order_mail_secret` Vault entries, both values the same). Until then the mailbox
is checked only by Check for email on an order's Email tab.

**215 APPLIED 2026-10-29.** Mark set `ORDER_MAIL_SECRET` and the two Vault
entries (one generated value, never displayed). The job's first firing at
23:30 UTC succeeded and `special_order_mail_sync.checked_at` moved to 23:30:01
with no `last_error` — the cron door accepted the secret end to end.

**The Orders list's Email column is gone (Mark, 2026-10-29)** — its warning
moved into To-do, first line: "! Reply to email · 1 d 1 h", with the order's own
to-do under it. Status → Waiting for Reply still filters to them. The Email
tab meanwhile became: history newest first, each message boxed; Reply (in the
waiting band, or right-aligned beside Check for email) opens a compose box that
quotes the answered message the Mail.app way, fills To and Cc (Reply All, never
the shop's own addresses — `orderMailboxes`) and puts the caret at the top; Send
or Cancel (Discard / Keep Writing once anything is typed) puts it away.

**216 APPLIED 2026-10-29 — an emailed reply clears "Respond to Email/Call"**
(Mark: "remove any 'respond to email' to-dos after replying to an email").
`settle_special_order_messages` became plpgsql (the second update must see the
first; one statement's CTEs share a snapshot) and, after settling, clears that
exact to-do on the orders it settled — only when nothing inbound is still
waiting. So a reply from the tab and one from Mail.app both clear it; No reply
needed does not. Dry-run on the live DB in a raised-exception transaction:
SO-10156 (reply after the waiting email) → cleared; SO-10175 (reply, then the
customer wrote again) → kept, 1 waiting. The 00:10 UTC cron check ran clean on
the new function.

### 2026-10-29 — one compose box: Send… moves into the Email tab

Mark: "we now have two different ways to send emails … combine these into one
clean workflow", then: Attach offers Quote, Receipt and Other… (files from
outside the app); the kitchen order uses the same box with To and Cc empty
("almost never get used"); drop the shop's standing Cc ("what we've built is
better now"); quote the customer's email only when it is a reply; keep the PDF
preview, under the compose box, only while a document is attached.

- **Actions ▸ Send… ▸ Quote / Receipt / Kitchen Order** now go to
  `?tab=emails&send=<kind>.<n>` (the counter makes a second choice a new
  request; `orderTabHref` strips `send` like `reply`). Send ▸ Invoice still
  goes through a customer invoice. `SendDocument`'s compose window is gone; its
  render-mint-build step is `orderDocumentDraft.prepareDocument`, used by the tab.
- **The compose box** gained Subject and an Attach menu; one document at a
  time, any number of files (10 MB together, checked both sides —
  `mailFilesFrom`). A customer document answers their WAITING email when there
  is one (Re: subject, quoted, Reply-All Cc), else starts fresh in the order's
  conversation with To = the customer and Cc = the contact when different —
  never `email_cc`. Its paragraph goes in below what was typed and above the
  quote (`insertBlock`) and comes back out on detach if unedited (`removeBlock`).
- **Send with a document** binds a quote's snapshot first, then calls
  `send-special-order-email` (v32: `answering` threads on that message instead
  of the order root; `files` ride along), which still stamps, logs, files the
  PDF and retires old links. Then `order-mail`'s new `record` mode copies the
  sent email into the order and settles what it answers, and the workflow
  offer appears. **Without a document** it is `order-mail`'s reply (v4: takes
  `subject` and `files`).
- **`_shared/email.ts` carries several files of any type** (`attachments`,
  `contentType`, RFC 2231 names). Checked by compiling the old and new
  `buildMime`: plain, one-PDF and HTML+PDF messages are byte-identical, so
  every other function is unchanged whether or not it is redeployed.
- **Walked through in the browser, SO-10156, 1440 wide, nothing sent:**
  Send… ▸ Quote landed on the tab answering Kelly's waiting email (To her, Re:
  subject, quote paragraph above her quoted email, PDF chip and preview, Send
  reply on); ✕ put the text back exactly as a plain reply; typing then Attach
  ▸ Quote put the paragraph below the typing and above the quote; a test file
  through Other… got its chip and an 11 MB one was refused; Cancel asked
  (Keep Writing / Discard); Send… ▸ Kitchen Order opened with To and Cc empty,
  its own subject, nothing quoted and Send off. No console errors. The
  pane's Chromium cannot draw a PDF in an `<object>`, so the preview frame is
  blank there; it is the same element the old window used.
- NOT YET DONE: a real send of each kind (it emails a person).

**Every email the app sends about an order is on its Email tab at once, and
opening the tab checks the mailbox** (Mark, 2026-10-29, after a test approval:
the confirmation "did not appear in the email thread … seems like I shouldn't
have to" press Check for email).
- `_shared/orderMailCopy.copySentToOrder` reads the just-sent message back from
  the mailbox and writes it to `special_order_messages` (its own service-role
  client — the table has no write policy) and settles what it answers. Called
  beside `orderThread.record` by `approve-quote` (v24, the confirmation),
  `square-pay` (v23, "Payment received"), `submit-inquiry` (v24, the inquiry
  confirmation), `send-special-order-email` (v33, documents and one-order
  customer invoices) and `order-mail`'s reply (v5). An invoice for several
  orders belongs to none of their conversations and is not copied, as before.
  Never throws; the five-minute check is still the backstop. `rowFor` moved
  into `_shared/orderMail`; `order-mail`'s short-lived `record` mode is gone.
- The tab runs a quiet check on open (no busy state, refresh only when
  something was copied), skipped if one ran in the last minute. Seen working:
  opening SO-10179's tab at 04:03:53 UTC ran a check between the 04:00 and
  04:05 jobs, no error.
- The history pane's height now comes from `spaceBelow` rather than the
  body's bottom edge (`useFillViewportHeight`), which counted the page's slack
  and the tall compose column beside it. 1440×900: the pane ends 32px above
  the window's foot with the page not scrolling, Reply open or closed.

**An open Email tab refreshes itself** (Mark, 2026-10-29: "I was expecting the
page to reload if a new email came in"). Measured first: the approval
confirmation and its neighbor reached `special_order_messages` 1–2 s after
sending (`matched_by = 'sent'`), and the cron was running on time — the tab
simply never asked again. Now, every 30 s while visible, it reads this order's
`id, handled_at` and calls `router.refresh()` when they differ from what it
shows (so a message answered or cleared elsewhere updates too); and opening the
tab or coming back to the window runs a quiet mailbox check, at most once a
minute. Seen in the pane: the messages query at 31 s after load; a `focus` ran
the check.

**CUSTOMER CREDIT MEMOS — DESIGNED 2026-10-31, NOT BUILT.** Mark: "we
accidentally shorted Knotted some donuts this morning (518 when it should have
been 560). Since they paid in advance, I think I need to create a credit memo."
SO-10137 is on INV-10025-2 (QuickBooks, paid 10/22), and the next invoice,
INV-10033, was paid 10/30. The short is 42 × $1.55 = $65.10. Nothing in the
app could carry it: Revise refuses a QuickBooks invoice with money on it, 143's
credit never reaches a QuickBooks invoice, and lowering the order to 518 hides
the $65.10 (over-billed orders are not counted). The design is
`docs/customer-credit-memos-brief.md`: a memo is its own document, credits what
was taken off the order (176 in reverse), is a second source of credit beside
payments in `payment_applications`, and is pushed as a QuickBooks `CreditMemo`
applied by a zero-total `Payment`. It also found a trap that must be fixed in
the same release: `sync_qbo_payments` and `qbo-webhook` would record that
zero-total Payment as $65.10 of cash.
**Mark answered the brief's six questions the same day:** an order's quantity
means ORDERED, so the memo carries the short and the order's billing is left
alone (the design had assumed delivered and has been rewritten); "CM-" from
10000; manager and up; memo credit before payment credit; no refunding memo
credit in v1; a Square customer's memo leaves nothing in QuickBooks.
**REVISED AROUND A DELIVERY RECORD, same day.** Mark: "just issuing a credit on
its own is problematic as well … I want whatever we design for credit memos to
follow world class accounting standards." Standard order-to-cash keeps three
quantities (ordered, delivered, invoiced), each with its own document, and a
credit memo's quantity comes from the delivery record. The app had no delivery
record, so the brief now adds one (`special_order_items.delivered_qty`,
recorded at the handover) and derives the memo from billed − delivered, capped.
Allowances (no quantity, a reason code) are a separate kind. Mark asked whether
the premade sheet's "made" count could serve: measured since 2026-09-01, 227 of
228 counted special-order lines read made = planned and none read less (the
shop's own lines vary normally), so it is kept as a cross-check, not the record.

**Credit memos — the delivery questions answered (Mark, 2026-10-31).** A
delivery is recorded on the SHIFT REPORT, on a new Special orders page.
Delivered DEFAULTS TO ORDERED ("we can change it if anything ever goes
wrong"): exception-based recording, with null `delivered_qty` read as ordered
and shown as "not confirmed", so an assumption and a confirmation stay
distinguishable. There is no To-do flag. Staff and up record a delivery;
supervisor and up correct one after the report is submitted. There is NO
cross-check against the premade made count, and the `→` stays. Only the
bookkeeper's questions (advance vs arrears, the allowance account, tax on
allowances) remain open.

**Credit memos — a short is recorded ON THE ORDER (Mark, 2026-11-01)**, not on
the shift report: a Delivered column on the Items tab, defaulting to ordered,
and Record Short… with a required reason. Recording a short moves no money; a
manager issues the memo. Since staff only read `/special-orders`, recording a
short is supervisor and up unless Mark gives staff that one write (asked).
Also asked: a To-do flag for a short recorded but not yet credited.

**Credit memos — an order not yet invoiced bills what was DELIVERED, and a
short on billed quantity is flagged (Mark, 2026-11-01).** A memo only corrects
an invoice that went out. So the billing functions now aim at the billable
quantity, `coalesce(delivered_qty, qty)`, net of memo credits, and a short on
an already-billed order must NOT fall into 176's "Less invoice" fallback
(that would credit with no memo and no QuickBooks record); it raises a To-do
flag, "Short, not credited", instead.

Recording a short is **supervisor and up** (Mark, 2026-11-01), the order screen's existing write access. Only the bookkeeper's questions remain open.

**Credit memos — the invoice takes the QUOTE'S COLUMNS (Mark, 2026-11-01):**
Item · Ordered · Price · Delivered · Notes · Cost, Cost = price × delivered,
Delivered shown only for an order billed after the fact (its date on or
before the invoice's issue date). Applies to the one-order (itemized) invoice;
a 176 "what was added" line prints the quantity THIS invoice bills, so Cost
still equals Qty × Price. Asked: the several-order invoice is a row per order
with no items, so it has nowhere for Delivered.

**Credit memos — several-order invoices stay a row per order; a retail short is
REFUNDED (Mark, 2026-11-01).** SO-10152 (a retail pickup 10/25, $164.05 on
QuickBooks invoice INV-10032) was missing an item, and Mark wants its cost
refunded. Today's Refund… (149) moves the money and books a proportional
RefundReceipt in QuickBooks, but the app applies the refund to the invoice,
which still bills the item, so INV-10032 reopens with that amount due. The
brief's §6a: the same credit memo, settled by "Refund to the card", the refund
applied to the memo so the invoice stays paid, and an itemized RefundReceipt
instead of a QuickBooks CreditMemo. Asked whether this goes into v1.

A memo refunded to the card when it is issued is **in v1** (Mark, 2026-11-01): phase 1 for Square and by hand, phase 2 for QuickBooks. Refunding credit later, once unapplied, stays out.

**Credit memos — BUILT 2026-11-01 (Mark: "build it. build all phases").**
Migrations 217, 218, 219 APPLIED; `qbo-sync` v59, `qbo-webhook` v12
(--no-verify-jwt kept), `square-refund` v11, `send-special-order-email` v35
DEPLOYED. What landed where:
- **217 — the delivery record.** `special_order_items.delivered_qty` (null =
  as ordered) with note/by/at; `record_order_short` (supervisor+, refuses more
  than ordered and a short without a reason; a line set back to ordered is
  cleared); `decide_order_short` (manager+, "no credit" with why);
  `order_delivery` (Ordered · Delivered · Billed on invoices that went out ·
  Credited · creditable, per item). BILLING AIMS AT A TARGET:
  `target = greatest(billable, least(billed − credited, ordered))`, so an
  order not yet invoiced bills what was delivered, a short on billed quantity
  stays billed (the memo's to correct) and never becomes "Less invoice", and a
  credited order is not offered again. `special_order_target_money` is
  `special_order_money` at the target — over 8,461 orders it came to exactly
  `special_order_money` for every one (no order moved). `order_invoice_lines`
  and `order_item_billing` were dropped and recreated (new columns,
  `ordered_qty` on lines); `customer_invoice_lines.ordered_qty` backfilled
  where the line billed the whole item. The to-do "Issue Credit Memo" is set
  over an empty to-do and cleared when nothing is left to decide.
- **218 — the ledger.** `customer_credit_memos` + `_lines` (read by the org,
  written only by definer functions). `payment_applications.payment_id` is
  nullable beside `credit_memo_id` (exactly one) and `qbo_payment_id`.
  `issue_credit_memo` works out the discount/rush/tax lines so billed −
  credited equals the target's money TO THE CENT (SO-10152's four Brown Bites:
  $17.80 + $1.82 = $19.62, which is 15.25 − 13.43 of tax). Memo credit is
  applied memos-first at send (Square in `mark_customer_invoice_sent`,
  QuickBooks in `push_customer_invoice`, only to an invoice the same processor
  collects). `record_credit_memo_refund` applies the memo to the invoice it
  credits BEFORE taking the refund off it, so the invoice never reopens and
  its paid date is kept (the first rehearsal moved INV-10032's 10/24 to 11/01;
  fixed by the order). An invoice a live memo corrects cannot be voided or
  revised; voiding an invoice a memo was applied to gives the credit back.
  `record_qbo_invoice_payment` answers 'credit memo' for a Payment id we
  stored, the second lock behind `_shared/qboCredit.ts`'s `paymentCash`
  (TotalAmt 0 = no cash; one invoice beside memo lines = the difference;
  credit spread over several invoices = a problem). 219 only rewords a
  refusal.
- **QuickBooks.** `AutoApplyCredit` read 2026-11-01: FALSE for this company
  (read-only `select * from Preferences` through a minted owner session,
  signed out after). `push_credit_memo` builds the CreditMemo server-side on
  the credited invoice's own item/class/location (`invoiceCoding`), checks
  QuickBooks' total against ours and deletes on a mismatch; a refunded memo is
  an ITEMIZED RefundReceipt instead (`bookMemoRefundReceipt`), never both.
- **Rehearsed on the live DB in transactions that never committed**, against
  SO-10137/INV-10025-2 (two memos 20 + 22, a third refused, cap message, void
  and revise guards, next invoice SO-10168 credited $65.10 through a test QBO
  id, voiding it gave the credit back, clearing the short re-bills the 20
  still credited), SO-10152 (refund memo $19.62, invoice still $164.05 paid on
  10/24, second refund refused), SO-10048 (short before invoicing bills 11 of
  12 each, $99.45 = target) and a Square customer (memo applied at send).
  Not exercised live: a real QuickBooks CreditMemo, the zero Payment, and a
  memo refund through either processor — the first real ones are Knotted's
  and SO-10152's.

### 220 — every refund on an invoiced order is a credit memo (2026-11-01, APPLIED)

Mark: "Tap 'Refund…' and it brings up the 'Record Short…' dialogue … a refund
for delivery … for the rush fee … an arbitrary refund not tied to an item …
including an 'All' option to refund the entire order", and it must work for
QuickBooks- and Square-collected invoices alike.

- **One dialog.** `IssueCreditMemo` is both Issue Credit Memo… (Items) and
  Refund… (Billing, on a payment taken on a sent invoice; money held on an
  order with no invoice is still refunded by amount through `RefundPayment`).
  Each item's **Short** starts at what the record leaves creditable; raising it
  records the short first (`record_order_short`, the Note as its reason).
  Then **Delivery**, **Rush fee**, **Another amount**, and **All** — every
  short, then everything else billed and not given back, tax included. Anything
  but shorts takes a **Why** from Settings' allowance reasons.
- **`issue_order_credit_memo`** writes one memo: shorts through 218's
  `issue_credit_memo` (kind short_shipment), the rest as lines with
  `corrects_billing = false` (new column; null on 218's rows = by kind). Only
  correcting lines count in `special_order_credited`/`_item_credited`, so a
  delivery refund or an All never makes the order offer to bill again. New
  line type `'delivery'`. `order_refundable` (billed − every memo line, by
  kind) caps each part and rides `order_delivery` as `refundable`. All refuses
  an order that already had an amount given back.
- **QuickBooks:** `memoSalesLines` puts delivery on the delivery item, untaxed;
  a rush line keeps its own words. RefundReceipt/CreditMemo unchanged otherwise.
- **Square (the pinned 2026-09-22 thread, option 1):** `square_memo_refunds`
  lists each memo refund by Square reporting day (local, 01:00 rollover), with
  goods / delivery / tax cents. `sync-square-sales` reads the refunded sale's
  order and catalogue for the goods' categories (`memoGoodsByCategory`, three
  calls a refund) and `_shared/memoRefundSplit` moves the refund out of the
  Uncategorized return onto those categories, the Delivery service charge and
  sales tax — the day's sum unchanged. A refund the day does not show as an
  Uncategorized return of at least its amount is left alone with a warning.
  `totals.memo_refunds_cents` records what moved; the builder's "refunded by
  amount" warning nets it out and says what posted against the memo.
- **Rehearsed** in a transaction that never committed, on SO-10152: the short
  memo $19.62 (17.80 + 1.82 tax, both correcting), a $10 Goodwill amount (not
  correcting, unbilled stayed 0), All refused beside it; then All alone gave
  back the remaining $144.43 with $13.43 tax and left `order_refundable` at 0
  and unbilled at 0; over-cap delivery and amounts refused by name.
- **Applied 2026-11-01** (begin/commit, Mark's go-ahead) and `qbo-sync`,
  `sync-square-sales` and `sales-nightly` (--no-verify-jwt, for the shared
  `salesPosting` copy) deployed. Not yet exercised: a real memo refund through
  the new dialog (SO-10152 is the first), and a Square memo refund in a
  morning run.

### A waiting email outranks the date (2026-11-04)

Mark: "what about orders that have already happened? What if a customer
replies to an email from an order in the past?" The check already matched such
a reply to its order (by Gmail thread or the SO number in the subject, any
date), but the only place a waiting email shows is the Orders list's To-do, and
the date filter hid the order. Of the options offered, Mark chose "option 1":

- `page.tsx` reads the waiting messages BEFORE the orders and ORs their ids
  into the date window, so they load whatever their date.
- `SpecialOrdersList` shows an order with a waiting email that the date filter
  leaves out anyway, pinned above the days under a "Waiting for Reply" band.
  Every other menu (Status, Location, Kitchen) still applies, so a CANCELLED
  order with a reply stays hidden under the resting Active status. The count,
  Select All and the bulk commands include the pinned rows.
- Verified on live data: SO-10121 (Oct 10), SO-10144 (Oct 24) and SO-10175
  (Oct 29) — real customer emails nobody had answered — now head the default
  view; "39 of 113 orders" where it had read 36.

- The pinned band is BLACK WITH YELLOW TEXT, 32 px of white space below it
  before the days (Mark, 2026-11-04, after trying red, yellow, dark grey, light
  grey, white and dark grey with yellow: "that's probably best"). Two new
  `DataGroup` options carry it: `spaceBefore` and `bandFill` (fill and ink).

Not done, still a gap: a NEW email (no thread, no SO number) from a past
customer matches only orders dated from three days ago on (`matchOrder` step
3), so it stays in Gmail. An unmatched-mail list was option 5.

## 2026-11-05 — Standing order days can start at Quote (migration 223, APPLIED)

Mark: "I need a status option to precede Invoice for standing orders when they
are instantiated. When the order is created, it hasn't been invoiced yet." He
chose the existing **Quote** rung rather than a new status, "but also make sure
that even though the status is Quote they are also included in the 'not
invoiced' balance."

- `STANDING_STATUS_OPTIONS` offers Quote · Invoice · Order. New standing orders
  still default to Invoice (`createSpecialOrder`). The materializer copies the
  status, and sending the invoice moves lead/quote → invoice (141/143/145).
- **A standing-order day at Quote is OWED**, unlike any other quote: its terms
  were agreed when the standing order was set up. The test is
  `status in ('invoice','order') or (status = 'quote' and standing_order_id is
  not null)`, in `countsAsOwed` and in 223's `customer_balances` and
  `customer_uninvoiced_orders`; the two must agree. The customer record and the
  Start widget now select `standing_order_id` so the app half can apply it.
- Separately, both Status pickers pass `nullable={false}`: `InlineValue`
  defaults to nullable, so they offered a None row that 051/112's
  `special_orders_status_iff_order` refused.
- 223 was dry-run on the hosted DB first (live functions confirmed as 218's and
  144's), then applied in one transaction by CLI.

## 2026-11-05 — The first person to change an order takes it (migration 224, APPLIED)

Mark: "the 'taken by' field is pretty much not getting used when it should be.
Can we automatically assign it to the first person to interact with the order?
Not the first person to view it, but the first person to modify it in some
way. Unless the field is already assigned to someone."

Measured first (orders since 2026-09-01): 27 of 28 web inquiries and 24 of 51
other orders had no taker. Standing order days copy their template's taker, and
an order made in the app has named its maker since 2026-09-21.

- **Triggers, not app code**, so every route counts. `special_orders` claims
  BEFORE UPDATE, so 054's log records "Taken by set to …" with the edit. Items,
  attachments, messages, payment applications, invoice lines, credit memos and
  memo lines claim their order AFTER a write. The child trigger is told which
  column names the order.
- **Not a claim:**
  - Viewing, including note read receipts. The events log isn't watched.
  - `auth.uid()` null: `order-mail`, the morning run, `qbo-webhook`, the
    inquiry form.
  - A row this transaction made or already changed (`xmin =
    pg_current_xact_id()::xid`). The standing-order top-up runs as whoever has
    the Orders list open.
  - Templates and standing orders (`kind <> 'order'`).
  - Already taken, by the employee link or by FileMaker's text `taken_by`.
- `order_taker_for_me(org)` is a definer, because `employees` is owner/admin
  only and a supervisor's edit must still claim. Execute is revoked from
  anon/authenticated.
- **Known edge:** scheduling or printing production for an untouched order is a
  write, so it claims. Accepted, since inquiries get answered long before
  production.
- Dry-run on the hosted DB first (six checks: order edit claims, item edit
  claims, an untouched control stays empty, the same-transaction guard holds,
  an already-taken order is unchanged, history is logged). Then applied in one
  transaction by CLI. Verified live: 8 triggers, 3 functions, none executable
  by anon.

## The kitchen order prints Misc lines (2026-11-09)

Mark: "the kitchen order page needs to display misc. special order items, not
hide them. Otherwise staff has no way to know if an order is supposed to
include a catering platter or a 96oz coffee carrier. These items should still
NOT appear on the tray guides."

This reverses decision 5 (**`Misc*` lines never reach the kitchen**) for the
kitchen order ONLY. Decision 5 treated every Misc line as money, like a Delivery
Fee. But measured on orders since 2026-06-01, most of them are things that go
out with the order: Catering Platter (26), Stumptown Coffee 96 oz, Menu Card,
Napkins, Utensils, coffee travelers, clamshell boxes. The real money lines were
"Delivery Fee" (20, last 2026-09-20, before 165 made delivery an order charge)
and one "Cart deposit". Those print too when an old order is reprinted, which
is accepted: they are history, and staff can read a fee.

- `sizeClassGroups` (lib/specialOrderDocs) puts every Misc line in a `MISC`
  band, last, in the order's own sequence. It gets its own band whatever its
  size, because a size band stands for a tray.
- `isProductionLine` is unchanged and still drives `scheduleDraft`. A Misc line
  never becomes a `production_schedule_items` row, so it never reaches the tray
  guides or the packet's schedule pages. The packet's kitchen-order pages are
  the same `kitchenOrderPages`, so they show the band.
- `productionCount` still counts donuts only. The sheet's "Items" count
  includes the Misc lines.
- The Items tab's note on a Misc row now reads "On the kitchen order, not the
  tray guides". It used to say "Money only — this never reaches the kitchen".
- Fixtures: the old "never reaches the kitchen" case now asserts the MISC band:
  it comes last, it is not merged into a same-size donut band, and it keeps the
  order's sequence. Breaking the rule turned one case red.


## Moved from CLAUDE.md on 2026-11-10 (verbatim)

The build-sequence status line as CLAUDE.md carried it until 2026-11-10:

4g. 🚧 Special orders (quotes, documents, /q approval, /inquiry, standing orders, scheduling, /pay link via Square, customer invoices — 124–130 applied; build-your-order on /inquiry, 132–133 applied and deployed 2026-09-24, v1 form tagged `inquiry-v1`; **textbook A/R rebuild, 5 phases, 2026-09-27 — 140 payments ledger APPLIED + deployed; 141 invoices own their lines APPLIED + deployed; 142 picker fix APPLIED; 143 revise + credit APPLIED + deployed; 144 who owes us (balances, statement, aging) APPLIED; 145 clean-up APPLIED + deployed — the rebuild is complete; 146 invoices number from `customer_invoices.first_number` (10000) APPLIED; 147 order numbers STORE the `special_orders.number_prefix` ("SO-"), invoices print "INV-", `{employee_name}` on invoice emails, test invoices deleted — APPLIED; go-live 2026-10-01; 148 Cancel Order calls off the money (held → credit, off drafts, revise and void skip cancelled orders) APPLIED 2026-09-28; 149 QuickBooks Payments refunds recorded APPLIED 2026-09-28, with `qbo-sync` `refund_payment` deployed; 167 one email conversation per order APPLIED + deployed 2026-10-02; 168 switching to pickup removes the delivery charge, after asking — APPLIED 2026-10-02; 169 an unread inquiry note flags the Notes tab — APPLIED 2026-10-02; 170 the delivery window is the ready and event times (window columns dropped, ready time follows event time) — APPLIED 2026-10-02; 171 492 FileMaker orders discounted twice, dollar amount cleared — APPLIED 2026-10-02; 172 standing orders top up again (170 had dropped two columns the materializer still copied) — APPLIED 2026-10-03; 174 no invoice for taxable items with no tax rate, and a delivery inquiry always gets its price shop's rate — APPLIED 2026-10-06; 176 an order an earlier invoice bills goes on a new one as WHAT WAS ADDED (quantity not yet billed, no "Less invoice"), so it can go through QuickBooks — APPLIED 2026-10-06; 177 an order stores its Items tab Group by (`line_grouping`), and the quote, invoice, receipt and `/q` band their items by it — APPLIED 2026-10-07; 178 a standing order's days take its `line_grouping` (copies already did) — APPLIED 2026-10-07; 179 `special_order_items.hide_from_customer`, a line left off the quote, invoice and receipt but not the kitchen order — APPLIED 2026-10-07; 180 a hidden line must have no cost (check constraint) — APPLIED 2026-10-08; 200 an inquiry's time is inside the shop's opening hours (pickup 30 min inside both ends, delivery from 2 h after opening) — APPLIED 2026-10-13; 201 an inquiry's date is tomorrow at the earliest — APPLIED 2026-10-13; 206 the customer's words in their own `inquiry_note`, General says "See inquiry notes.", the Notes "!" per person — APPLIED 2026-10-17; 210 an order's emails really are one conversation (Gmail's own Message-ID read back, its threadId stored, the shop notices inside it) — APPLIED + deployed 2026-10-21; 214 the order's Email tab (the mailbox mirrored by `order-mail`, a message WAITING until answered, shown in the Orders list's To-do) APPLIED + `order-mail` DEPLOYED (--no-verify-jwt) 2026-10-29, token re-minted with `gmail.readonly`; 215 its 5-minute cron APPLIED 2026-10-29 (secrets set by Mark), first run 23:30 UTC clean; 216 an emailed reply clears 'Respond to Email/Call' (unless the customer wrote again) APPLIED 2026-10-29; 217 the delivery record (a short recorded on the order, an invoice bills what was delivered), 218 customer credit memos (credit or refund, QuickBooks CreditMemo / itemized RefundReceipt, credit never read back as cash), 219 APPLIED 2026-11-01; 220 every refund on an invoiced order is a credit memo — Refund… opens the memo dialog with delivery, rush, another amount and All, and the morning run books a Square memo refund as what it gave back — APPLIED and deployed 2026-11-01; 223 a standing order's days can start at Quote and a standing day at Quote still counts as owed (not invoiced) — APPLIED 2026-11-05; 224 the first signed-in person to change an untaken order (or its items, emails, payments, invoice lines, memos) becomes its Taken by — viewing does not — APPLIED 2026-11-05**) — `docs/history/04g-special-orders.md`

### Replace item (2026-11-10)

Mark: a "Replace Item" on each line's ⋯ menu on the Items tab, opening the Add
Item panel; Done swaps the line's item for the new one and keeps its position.
`AddOrderLine.tsx` now has one panel (`OrderLinePanel`) in two modes: Add item
adds on each tap as before; `ReplaceOrderLine` turns each row's Add into Choose,
marks the chosen donut (and its letter, one only), and Done UPDATES THE SAME ROW
— never a delete and insert, so the id, `sort`, delivery record and any invoice
copy stay attached. The menu item supplies `production_item_id`, name, the five
taxonomy fields and a fresh price snapshot; the line keeps its quantity (unless
one is typed on the chosen row), note, Tax and Hide — except a bare letter note
(`"A"`), which is dropped for a plain donut and rewritten for a letter one.
Typechecked and linted; NOT yet exercised in a browser (the pane was on the
shared-device PIN lock).

### The website's delivery estimate asks before a quote goes out (2026-11-10, migration 225)

Mark: if the delivery fee is still the guess the inquiry form made, warn before
sending the quote. `submit-inquiry` now also writes `delivery_charge_estimate`
(225, backfilled from the "Delivery estimated on the website: … $X" log lines).
`unconfirmedDeliveryEstimate` (`lib/specialOrders`) is the estimate while
`delivery_charge` still equals it, else null — so editing the fee to anything
silences it with no flag to keep in step. `deliveryEstimateGoAhead`
(`lib/specialOrderSend`) asks at the Email tab's Send with a quote attached and
at Download ▸ Quote (a printed quote is a sent one), "Send Anyway" /
"Download Anyway". Send ▸ Quote itself only opens the compose box, so it does
not ask. Status: 225 APPLIED 2026-11-10 (11 orders backfilled); `submit-inquiry`
v26 DEPLOYED (--no-verify-jwt) 2026-11-10; the order screen selects the new
column, which is why 225 had to land before the push.

### The kitchen order sheet's title is the band (2026-11-29)

With the production packet (see `04f-production.md`, same date): the kitchen
order sheet dropped its masthead (org name, "Kitchen order N", As of) and its
white heading block. `TitleBand` now carries "Kitchen order", the title and the
shop on the left, and `No.`, the number and As of on the right. The title stays
15pt, Mark's 2026-10-03 size. It is one layout everywhere the sheet prints: the
order's Download and the packet. The footer still names the org. The /schedules
packet now prints the checked nights' ready orders, the Tomorrow page's rule
(`ordersForNights`).
**Later the same day — two lines** (Mark: "do the same two-line header on the
kitchen order sheet"). The small line reads "KITCHEN ORDER · HIGHLAND PARK" over
the title on the left, and "AS OF 2026-09-25 · 1 OF 2" over the number on the
right. With no sheet printing anything under its title or date, `TitleBand`
lost its `notes` / `asideNotes` props and their styles.
**And As of moved to the footer** (Mark): "AS OF 2026-09-25" on the right of
the kitchen order sheet's footer, where a packet sheet says "Printed". The
band's corner is the page count alone.
**And no org name in the footer** (Mark): it reads "KITCHEN ORDER 10123" on the
left and "AS OF …" on the right. Nothing in the packet prints the org's name
now, so `kitchenOrderPages` lost its `orgName` argument, `KitchenOrderPdf` its
`org` prop, and `PacketData` its `orgName`. `fetchPacketData` no longer queries
`orgs` on every print.

## 228 — an order refunded in full is settled (2026-11-30)

**What happened, SO-10222.** Invoiced on INV-10072 and paid by pay link
($118.64) on 2026-11-17; canceled the next day and refunded with Refund… ▸ All,
which issued CM-10003 (an allowance, Goodwill) and refunded it through Square.
On 2026-11-30 the customer came back: the order was edited while still
canceled (event date and seven quantities), un-canceled, re-quoted, and the
quote approved online. Its Payments then read the pay link, the memo and the
refund (+118.64, +118.64, −118.64), so Money said **Paid $118.64**. Worse,
`order_invoice_lines` (read-only probe) would have billed only what was ADDED,
$82.65, since INV-10072 still billed the original $118.64 by 176's rule.

**Why.** 220 decided that a refund of anything but a short is money given back
"on a sale that stands": the memo's lines do not correct billing, the earlier
invoice still bills the order, and the memo counts toward the order's Paid.
Right for a sale that happened; wrong for one called off and then edited back
to life on the same record. Every reader of an order's money assumes one record
is one sale.

**Decided (Mark, "Build A: lock it").** Option A, over B (teach a revived
order to bill itself again, which would mean reading Paid from invoices on
every order). Once memos have given back everything the order's sent invoices
billed (`order_refundable(...).total <= 0` with something billed,
`special_order_refunded_in_full`), the order's billing is settled:

- BEFORE triggers refuse changes to its items (add, remove, qty, price,
  taxable), its money columns, its event date, and any status but Cancelled.
  Notes, contact, item names and notes stay editable.
- `order_invoice_refusal` (174's live body, one change) refuses invoicing it,
  because SO-10222 already carries edits made before the lock.
- `order_delivery` returns `refunded_in_full` and `refunded_by`; the order
  screen makes Status, the Money block and everything under `canEditItems`
  read-only, and shows "Refunded in full by CM-10003. To sell it again, use
  Duplicate Order." above every tab.
- Escape hatch for a one-off repair: `set local rf.refunded_order_edit = 'on'`.

A partial refund (delivery, rush, an amount, a short) does not lock anything.
On 2026-11-30 SO-10222 was the only order the rule matches; SO-10137, SO-10152
and SO-10187 (the other orders with memos) all have something left.

**Dry run 2026-11-30** on the hosted DB, in a transaction that raised instead
of committing: SO-10222 locked and the three others not; date, item qty, item
delete, discount, status → order and un-cancel refused with the message; item
notes, order notes and status → Cancelled allowed; the escape hatch allowed;
SO-10137's edits allowed; invoicing SO-10222 refused. Nothing left behind.
`tsc` and eslint clean. The screen change is inert until 228 is applied (it
reads the new key), so it has not been seen in a browser.

**Status: 228 APPLIED 2026-11-30** by Claude at Mark's request (`db query
--linked -f`, one transaction). Checked afterwards: both triggers present,
`order_invoice_refusal` and `order_delivery` carry the change, only SO-10222
reads locked, `special_order_refunded_in_full` not executable by anon, and
`order_delivery` called as a signed-in owner returns `refunded_in_full: true,
refunded_by: "CM-10003"` for SO-10222 and false for SO-10137. The screen itself
was not seen: the browser pane stops at the shared-iPad PIN. SO-10222 itself still needs sorting out:
Duplicate Order for the new event (the copy takes the new quantities), then
SO-10222 back to Cancelled (allowed under the lock).

**SO-10222 put back (2026-11-30, a one-off data fix, Mark's request).** Traci
had already made SO-10268 for the new event (10 / 24 / 12 / 12 / 18 / 12 / 12,
invoiced) and Mark had moved SO-10222 back to Cancelled. Its five changed
quantities were set back to what INV-10072 billed (6 Apple, 12 Toast, 6 Choc
Sprinkles, 6 Vanilla Sprinkles, 6 Strawberry), in one transaction under
`rf.refunded_order_edit`; the logger wrote the five lines, with no author. The
event date (2026-12-02) and times were left as they are. **Paid still reads
$118.64**: 228 does not change how Paid is summed (a memo counts toward it), so
that is a display question of its own.

## An order's Paid is money; credit memos are Credited (2026-11-30)

Mark, after SO-10222 still read "Paid $118.64" with $118.64 paid and $118.64
refunded: "Yes, split it out." Since 218 a memo's application is a row of
`order_payments` (type "Credit memo"), and `orderTotals` summed every row into
`paid`, so a memo refunded to the card read as money kept.

`orderTotals` now puts rows with a `credit_memo_id` in a new `credited` and the
rest in `paid`; `balance = total − paid − credited`, the same figure as before,
so nothing that reads the balance (the list's "due", the unpaid queue, batch
pay, the customer page) moves. Every reader of `order_payments` that feeds it
now selects `credit_memo_id` (the order screen already did): the list, the
start page widget, the customer page (its "spent" is now money only), the
invoice picker's orders and the documents. A reader that leaves the column out
gets the old sum in `paid`, so the type keeps it optional.

On screen: the Money block shows **Credited** under Paid when there is any; the
order's invoice/receipt PDF adds a **Credits** row under Payments. The
documents' `{paid}` template value is money only. SO-10222 now reads Paid $0.00
· Credited $118.64 · Balance $0.00; SO-10152 Paid $144.43 · Credited $19.62;
SO-10187 Paid $38.81 · Credited $5.51.

**Not changed: the pay page.** Its Paid is `customer_invoice_paid` in the
database (via `pay_token_state`), which still counts a memo applied to that
invoice. It only matters on an invoice that has a memo against itself and is
still open, which none is today. Fixtures: three new cases (SO-10222's shape,
SO-10152's, and a row with a null memo id); 2,593 pass. Not seen in a browser:
the pane stops at the shared-iPad PIN.

## 229 — the pay page's Paid is money too (2026-11-30)

Mark: "fix the pay page too." `pay_token_state` (143's body, checked live)
reported `paid` as `customer_invoice_paid`, every application on the invoice,
a memo's included. It now returns `paid` as money only and `credited` (memo
applications on that invoice) beside it; `balance` is unchanged, and it is what
`claim_pay_token` hands `square-pay` to charge. `customer_invoice_paid` is NOT
changed: settlement, the paid stamp and the refusals read it, and for them a
memo does settle the invoice. `pay_by_token` passes the state through.

The page folds `credited` into the invoice's existing **Credits** line
(`paperTotals` takes it as an optional fourth argument), so a memo against the
invoice reads as credit alongside any applied from earlier memos, never as
Paid. Before 229 is applied the field is absent and the page reads as it did.
One fixture added (2,594 pass).

**Dry run 2026-11-30**, in a transaction that raised: of 51 pay links, none
changed state or balance; `paid` changed on exactly the 2 with memo credit;
INV-10072 (SO-10222) reads paid $0.00, credited $118.64.

**Status: 229 WRITTEN, NOT APPLIED** — my apply was refused by the permission
check, since Mark's go-ahead had been for 228.

### 2026-12-08 — the order selection's commands pin under the column labels

- `/special-orders`: Set Status ▾, Set To-do ▾, Record Payment…, Create Invoice…, More ▾ (Set Completion Date…, Resolve Flags) and Delete Selected…. Seven buttons wrapped the bar, so the two least-used went under More. The menu keeps New Order alone.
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

### 2026-12-08 — the list's search stays inside the Dates window

- The filter toggle (`ui/FilterToggle`, built into `ui/FilterMenus`) reached
  `/special-orders`. A search no longer lifts the Dates window and the menus
  by itself; it refines them, and switching the filters off (`?filters=off`,
  remembered in the view cookie — `SPECIAL_ORDER_VIEW_KEYS` gained `filters`)
  is what loads every date. `page.tsx` applies the window when
  `!filtersOff` rather than when there is no search, and still runs the search
  in the database, so a match outside the 500 most recent is still found.
  The list re-runs the page when the term or the off flag changes
  (`useSearchLoadsAllDates`, keyed on both). Full story in
  `docs/history/04-order-guide-and-pos.md`, 2026-12-07/08.

### 2026-12-08 — a duplicate is initiated today (migration 231, APPLIED 2026-12-08)

- Mark: "when duplicating a special order, the 'order initiated' date should
  be set to the current date. I don't think it is." It was not: 114's
  `copy_special_order` drops `date_initiated` with the stage dates, so every
  copy arrived blank, where the new-order path stamps today (2026-08-19).
- 231 is 114's function with one line: `date_initiated` is REPLACED with
  `org_today(p_org_id)` (124), for every kind, as `createSpecialOrder` does.
  The live function was checked to be 114's before writing (it carries
  `external_ref`).
- BACKFILLED 2026-12-08 (Mark: "Yes, backfill them"): the 11 copies made
  since 114 with a blank date — 10 duplicated orders and template SO-10061,
  every one carrying a "Duplicated from"/"Created from" line — got their
  `created_at` as an org-timezone date. The log trigger does not watch
  `date_initiated`, so no History lines; `updated_at` moved. None left blank.

### 2026-12-09 — a letters request may use up to 100 flavors (migration 232, APPLIED 2026-12-09)

- **The failure.** Two customers (Ashley, SO-10287, 2026-12-03/04; Yuri,
  SO-10298, 2026-12-08) were told "That didn't go through" by /inquiry; staff
  entered both orders by hand. `submit-inquiry` answers every refusal with
  HTTP 200, so nothing showed as an error. `items_invalid` was the one state
  `create_inquiry` returns that `inquiryStateMessage` had no words for, so it
  fell to the default.
- **The cause.** 133 bounded a letters request at 1–10 flavors. The page's
  flavor picker has no bound, and the per-letter flow invites one flavor per
  letter. Ashley's order is 13 letters in 13 flavors. **Yuri's is not proven:**
  the order staff entered has 10 flavors, which 10 allowed, and the edge logs
  for 12-08 are gone. Yuri may have ticked more than were kept; whatever it was,
  it now gets words rather than the default.
- **232** is 206's function with that one line at 100, the same as `lines`.
  Drafted by another session as "231", which collided with
  `231_copy_is_initiated_today`; that session also APPLIED it (live md5
  `82835063…` = the file's function text). Checked here: the diff against 206
  is the one line, and a live call with all 33 letter flavors on the menu
  passed the bound and every flavor check, stopping at the letter minimum
  (set up that way so nothing was written).
- **The page** words `items_invalid` ("We couldn't read part of your order …
  reload … or tell us in the box at the bottom"), and stops offering "Add
  another message" at 10 (`MAX_LETTER_REQUESTS`), the gate's other bound the
  page never checked. The one left: 200 characters per message, unguarded,
  which would also come back as `items_invalid`.

### 2026-12-10 — scheduling production makes the order an Order (migration 234, WRITTEN, not applied)

Mark, after test order SO-10308 reached DF02's Dec 10 night while still a
lead: "if someone pushes a special order to production, the status should be
'order'". Offered refuse or promote, he chose **promote**.

- `schedule_special_order` (the order record's Schedule Production) moves a
  lead, quote or invoice to `order` in the same update that links the
  schedule. 054's trigger writes the Status History line. Never moves an
  order down; cancelled is still refused.
- The to-do follows 121's paid-online rule: empty, Respond to Email/Call, Send
  Quote, Send Invoice or Invoice Overdue! becomes Print Order while the order
  sheet is unprinted, and is cleared once it is printed.
- The dialog says it before the press: "Scheduling moves this quote to Order."
- Generate is unchanged: it still pulls only orders already at Order.
- **Dry run on the hosted DB (rolled back)**, SO-10313, a real quote, with its
  to-do set to Send Quote, scheduled as Mark: status order, to-do Print Order,
  scheduled stamp today, 5 lines; History "Status changed from quote to
  order; To-do changed from Send Quote to Print Order", then "Production
  scheduled for Sun Dec 20 at DF02". Afterwards SO-10313 was still a quote
  with no schedule, and the live function had no 234 change.
- A standing order's day at Quote (223) is promoted too when scheduled by
  hand — Mark's choice covers it.

### 2026-12-16 — required fields; a pickup names its shop (migration 235, APPLIED 2026-12-16)

**The incident.** SO-10311 came in through /inquiry with "No preference" for
its pickup shop. `inquiry_price_location` fell to the first open shop by code,
DF01, and 152 made that the kitchen; the pickup shop stayed null. The quote,
the approval and the receipt printed "—" for Location, the schedule dialog's
`pickup ?? kitchen` recorded it as sold at DF01 (with its yellow note), and the
customer went to DF02 while the order waited at DF01. Mark: "a customer should
probably have to choose a location for pickup … if the pickup location is
blank, that should be a blocker … We should make a list of required fields."

**Measured first** over the 228 orders made in the app since 2026-10-01: the
only required field ever missing past Lead was the pickup shop — 7 orders, all
from /inquiry — plus one order with no customer and one quote with no items.
So one list costs the ordinary path nothing. Open at the time: **SO-10310**
(Order, Dec 18) and **SO-10124** (Quote, Jan 27), both pickups with no shop,
both left for staff to ask the customer.

- **THE LIST** is `lib/orderRequirements` and, the same in SQL,
  `special_order_missing(order)`: Customer · Event date · Event time · Pickup
  location (pickup) or Delivery address (delivery) · Kitchen · Tax rate ·
  Items. A zero tax rate is a rate. Templates and standing orders are never
  judged; a LEAD may be incomplete.
- **THE DATABASE REFUSES** (`trg_special_orders_require_fields`), by any route:
  moving an order into Quote, Invoice or Order from anything else ("Fill in
  Pickup location before moving SO-10311 to Quote."); scheduling production
  ("… before scheduling production for SO-10310."); and blanking a required
  field on an order past Lead ("Pickup location is required once an order is
  past Lead."). Only what the write itself emptied is refused, so a FileMaker
  order already missing its shop can still have its note edited. A pickup ↔
  delivery switch is NOT a blanking: the address is typed on the Delivery tab,
  which only appears after the switch. Inserts are not judged.
- **THE SCREENS REFUSE FIRST**: Send ▸ and Download ▸ every document (quote,
  invoice, receipt, kitchen order), the Email tab's attach and Send, and
  Schedule Production all stop with "Fill in … before sending the quote." An
  email cannot be unsent, so the screen must refuse before it goes, not after.
  Preview is never refused — it is how you see the blank.
- **THE RED ASTERISK** is `ui/RequiredMark` (moved out of `/inquiry`'s form):
  Event date, Event time, Pickup location (pickups), Kitchen, Customer, the
  Delivery tab's Address and the Items tab's Tax rate.
- **NEEDS ATTENTION** names the blank ahead of everything the app works out —
  "Missing pickup location" — on an order past Lead whose event has not
  passed (the 8,000 FileMaker orders with no shop must not light up). The list
  and the start-page widget now select `customer_id`, `delivery_address` (and
  the widget `event_time`), because an unselected column reads as missing.
- **/inquiry**: "Preferred location" is now **Pickup location**, required, with
  no "No preference". `create_inquiry` (232 verbatim otherwise) refuses a pickup
  with no shop (`location_required`) and a named shop that no longer resolves
  (it used to be dropped to null); and the kitchen is never a shop nobody
  named — a delivery measured from no shop arrives with no kitchen, and says
  so.
- **The schedule dialog** lost its `kitchenAssumed` note (a missing kitchen is
  refused now); a delivery's "sold at its kitchen" is the only coercion left.
- **The kitchen sheet** says `Pickup at DF02` under Handoff, and `→ DF02` under
  the pickup time when the pickup shop is not the kitchen.
- **Dry run on the hosted DB (raised, nothing committed):** a complete lead to
  Quote passed; SO-10246 (no items) to Quote refused; a note on SO-10310
  passed; scheduling SO-10310 refused; filling its shop passed, blanking it
  again refused; blanking SO-10274's tax refused; switching SO-10274 to
  delivery passed; blanking SO-10322's shop while moving it to Order refused;
  `create_inquiry` with no shop and with a random shop id both answered
  `location_required` (the number function stubbed, no sequence read).
  Afterwards: SO-10322 still a lead, SO-10310 still blank, no trigger and no
  `special_order_missing` live.
- **Not covered:** deleting an order's last item past Lead (another table);
  New invoice from the Payments tab or a customer record does not consult the
  list; the order screens were checked in a browser once Mark unlocked
  the pane (below), and /inquiry before that.
- **APPLIED 2026-12-16** by Claude at Mark's word ("Apply 235"), through
  `supabase db query --linked -f`. Before: the live `create_inquiry` hashed to
  232's md5 (82835063…) and no trigger existed. After: the trigger is live,
  `special_order_missing` names Pickup location on SO-10310 and SO-10124 and
  nothing on SO-10274, `create_inquiry` carries `location_required`, and anon
  cannot execute the new function.
- **CHECKED IN A BROWSER 2026-12-16** on SO-10310 (pickup, no shop): the
  asterisks on Event date, Event time, Pickup location, Kitchen and Customer
  (not Ready by); "Missing pickup location" under the title; Send ▸ Quote and
  Download ▸ Kitchen Order each refused with their sentence; Schedule
  Production's dialog showed the refusal with its button disabled. Status ▸
  Needs Attention lists 22 future orders, and only SO-10124, SO-10310 and
  SO-10311 are there for a missing field. Two fixes came out of it: the
  dialog told a PICKUP with no shop "A delivery has no pickup shop…", and
  said "picked up at DF01" (the kitchen standing in) while refusing; the
  note is now a delivery's only and the shop line hides while anything is
  missing. And an older React duplicate-key warning in the same table — two
  P's in "HAPPY" share item and subtype — is fixed by keying on the index too.
  NOT checked live: the status cell's refusal, because a test that passed
  would change a real order; the dry run covered it.
- **A REQUIRED FIELD LEFT EMPTY FILLS YELLOW** (Mark, 2026-12-16: "can [you]
  give any fields that are required but empty a yellow fill?"). The row's `dd`
  carries `data-rf-missing`, and one unlayered rule in `globals.css` fills
  `[data-rf-missing] .rf-box` with `--color-mark-fill`. `rf-box` is now part of
  `BOXED_FIELD_BORDER`, so every boxed control (InlineValue, DateField,
  TimePicker, PickList) carries it and the rule needs no per-control code. The
  Info tab reads `missing` from `lib/orderRequirements`; the Delivery tab's
  Address and the Totals' Tax rate read their own live value. CUSTOMER IS NOT
  FILLED: an unlinked customer is a Link… BUTTON, not a box, and every button
  is white. Checked on SO-10310: only Pickup location is yellow.

## 2026-12-16 — SO-10313: additions to a paid order (three fixes)

The customer added to an order already paid in full on INV-10115. Traci
pressed Revise… on the paid invoice; the draft revision showed the whole
order ($459.19), because a revision moves the paid money across only when
it is SENT. Mark deleted it and had her use New Invoice from Billing, which
made a draft that collected through QuickBooks (163's column default), with
no choice in the dialog; she saw it only on the send screen and left the
draft behind. It ended as INV-10125, $19.30, Square, sent.
- **Revise… is not offered once an invoice is paid in full** (Mark: "I don't
  think revise should be offered on invoices that are already paid in
  full"). `revisable` in `CustomerInvoiceDetail` adds `status !== "paid"`.
  Additions are a new invoice for the difference; taking money back off a
  paid invoice is a credit memo (217). A menu gate only: the database's
  `revise_customer_invoice` still accepts a paid invoice.
- **The order's New Invoice asks Collect through** (Mark: "there should be a
  switch on the dialogue to allow the user to change billing services"),
  the same radio and default as the Invoices list's Create Invoice.
  `create_payment_invoice` takes no processor, so the dialog updates the
  draft straight after it is made, as `ProcessorField` does; no migration.
- **Send Invoice for Balance… beside "$X of this order is not on an invoice
  yet."** (Mark: a small button next to that text). It opens the same
  dialog with Balance Due chosen and lands on the draft with Send open
  (`?send=`), its commit reading Continue to Send.
- Checked in the browser: INV-10115's menu is Preview, Download, Send
  Again…, Void…; SO-10301 ($5.51 unbilled) shows the button, and the dialog
  shows Collect through and Continue to Send. NOT checked: pressing Continue,
  which would make a real draft.
- **A DRAFT REVISION SHOWS THE MONEY IT WILL TAKE OVER** (Mark, same day: "if
  that's how revise is meant to work, then it's okay, but the invoice
  displayed should reflect what is actually being billed, previous payments,
  etc."). `fetchInvoiceView` previews `mark_customer_invoice_sent`'s move: the
  original's payments, netted per payment with their refunds, oldest first,
  capped at what the revision needs, as Payments rows reading "Paid on
  INV-10115 — moves here when this is sent". They count in `paid`, `cashPaid`
  and `balance`, so the screen, the Totals window and the PDF emailed at send
  (rendered BEFORE the move) all ask for what is still due. They do not count
  in `frozen` and are not refundable (`refundable: 0`). What the revision does
  not need is `carriedCredit`, named in the banner as the customer's credit.
  Credit memos on the original are not previewed, because the send does not
  move them.
- **REVISE… IS OFFERED ON A PAID INVOICE AGAIN** (Mark: "Yes, test on
  INV-10115"), the hour-old `status !== "paid"` gate removed now that the
  draft shows what it bills. Checked by revising INV-10115: INV-10115-2,
  Draft, $439.89, one Payments row "Paid on INV-10115 — moves here when this
  is sent", no amount due, banner "…moves the $439.89 paid on it here, which
  pays it in full." Issued, Due and Collect through stayed editable. The check
  caught a bug: the menu offered Void… and not Delete…, because its `paid`
  read the carried money; the detail now passes `view.paid` less the carried
  rows. After the fix Delete… was offered, and the draft was deleted with it;
  INV-10115 is untouched (paid, $439.89 applied). The PDF was not opened (the
  pane cannot show one); it reads the same `cashPaid`.
