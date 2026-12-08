"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { qty } from "@/lib/catalog";
import {
  canClose,
  closeReadiness,
  money,
  orderedQty,
  orderedTotal,
  priceDifferenceLabel,
  receivedQty,
  receivedTotal,
  PO_STATUS_CLASS,
  PO_STATUS_LABEL,
  PO_STATUS_ORDER,
  type PoLine,
  type PoStatus,
  type PurchaseOrder,
} from "@/lib/purchaseOrders";
import { withFrom } from "@/lib/breadcrumbs";
import { unfiledReadings, type SignedAttachment } from "@/lib/attachments";
import { documentsNamingOtherOrders, fileReadingsLabel } from "@/lib/bills";
import { fileReadings } from "@/lib/billFromExtraction";
import {
  billLinesFromOrder,
  billsForOrder,
  createBillFromOrder,
  type OrderBill,
  headerFromReadings,
} from "@/lib/billFromOrder";
import { PoAttachments } from "./PoAttachments";
import { DataTable, type DataColumn } from "@/components/catalog/DataTable";
import { SaveLineToCatalog } from "./SaveLineToCatalog";
import { InlineValue } from "@/components/catalog/InlineValue";
import { READ_ONLY_VALUE } from "@/components/ui/fieldMetrics";
import { BOXED_FIELDS } from "@/components/ui/fieldMetrics";
import { Checkbox } from "@/components/ui/Checkbox";
import { AddPoLines } from "./AddPoLines";
import { MovePoLines } from "./MovePoLines";
import { ProcessPo, type ProcessingContext } from "./ProcessPo";
import { ActionMenu, type ActionMenuItem } from "@/components/ui/ActionMenu";
import { SelectionBar } from "@/components/ui/SelectionBar";
import { RowMenu } from "@/components/ui/RowMenu";
import { confirmAndDeletePurchaseOrders } from "./deletePurchaseOrders";
import { nextDeliveryDate } from "@/lib/poProcessing";
import { markPurchaseOrdersReceived } from "@/lib/poStatus";
import { BUTTON_CLASS } from "@/components/ui/buttons";
import {
  confirmDialog,
  confirmDialogWithAlternate,
  confirmDialogWithOption,
  splitConfirmMessage,
} from "@/lib/confirm";

/**
 * PO detail: what was ordered, what arrived, and the gap between them.
 *
 * The order is EDITABLE (Mark, 2026-07-28 — "I should be able to edit the
 * information in a purchase order, especially before it's sent. At the very
 * least the item amount"). Ordered quantity, price, and the snapshot fields the
 * vendor reads are all inline cells; this screen used to freeze them as
 * "historical record", which was the wrong reading of a draft — a PO is a
 * working document until it's sent, and after it's sent it's still the place a
 * correction has to land. It's deliberately not gated on status: you can
 * already delete a line off a received order, so refusing to fix a typo on one
 * would be a strange place to draw the line. Every write is purchaser+, which
 * is what the RLS policy allows — below that the cells render as plain text
 * rather than offering an edit the database would reject.
 *
 * What stays read-only: the catalog item's NAME (that's the catalog's, not the
 * order's — edit it on the item).
 *
 * RECEIVING is no longer here. It had been a mode on this table — a toggle that
 * swapped two columns in — and being a mode on a record-editing screen was the
 * whole problem (Mark, 2026-07-31). It lives at `[id]/receive` now, writing
 * through the same columns; this screen keeps its inline cells for desk
 * corrections.
 */
export function PurchaseOrderDetail({
  order,
  lines,
  locationCode,
  vendorLink,
  orgId,
  processing,
  attachments,
  attachmentError,
  bills,
  receiveHref,
  canFileBills,
  autoAddItem = false,
}: {
  /** `?add=1` — a PO the list just created; opens Add Item… on arrival. */
  autoAddItem?: boolean;
  order: PurchaseOrder;
  lines: PoLine[];
  locationCode: string;
  vendorLink: ReactNode;
  /** Needed to INSERT a line — org_id is not null and RLS checks it. */
  orgId: string;
  /** Null for viewers below purchaser — the card writes, so it isn't shown. */
  processing: ProcessingContext | null;
  /** The order's paperwork, signed by the server (migration 018). */
  attachments: SignedAttachment[];
  /** Non-null if the attachments couldn't be read at all — see the page. */
  attachmentError: string | null;
  /**
   * The bills holding this order's lines, void ones left out — or null when
   * this role cannot open /bills, which hides the field rather than offering
   * links that would be refused. An error string when the read failed.
   */
  bills: OrderBill[] | string | null;
  /** Link to the receiving screen, stamped with this page's own trail. Built on
   *  the server, which is the only side that has the search params. */
  receiveHref: string;
  /**
   * May this role turn paperwork into a BILL — a row on /bills? The Page
   * Permissions sheet has a purchaser at Read Only there, so a purchaser who
   * can process and close this order is still not offered "File as bill" or
   * the ticked box on Close: a record they could create and then not open is
   * worse than no offer. Without this the two offers followed `canEditLines`.
   */
  canFileBills: boolean;
}) {
  const router = useRouter();
  const supabase = createClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkedLines, setCheckedLines] = useState<Set<string>>(new Set());
  // The lines Move… was asked for (null: the dialog is shut), and where the
  // last move went — said under the fields with a link, since the screen
  // stays on THIS order to show what is left.
  const [movingIds, setMovingIds] = useState<string[] | null>(null);
  const [moved, setMoved] = useState<{ id: string; po_number: string; count: number } | null>(
    null
  );

  // Line selection (and deletion) is purchaser+ work — `processing` is
  // already null for anyone below that role.
  const canEditLines = processing !== null;
  // Moving lines to another order is a DRAFT's command (Mark, 2026-10-12):
  // once sent, the vendor has the lines, and moving them would change what
  // they were told. Migration 199 refuses it as well.
  const canMoveLines = canEditLines && order.status === "draft";

  function toggleLine(id: string) {
    setCheckedLines((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** Delete the selected lines. Received quantities are order history, so
   *  the confirm names them before anything irreversible happens. */
  /**
   * ONE implementation behind both doors — the Actions menu's Delete
   * Selected… and a row's own ⋯ Delete Item (Mark, 2026-09-14) — so the
   * confirm and the row-count check cannot drift between them. From a row menu
   * the confirm NAMES the item: "1 line" is a worse answer to "which one?"
   * than the name on the row you just pressed.
   */
  async function deleteLines(ids: string[]) {
    const selected = lines.filter((l) => ids.includes(l.id));
    if (selected.length === 0) return;
    const received = selected.filter((l) => l.qty_received !== null);
    const one = selected.length === 1 ? selected[0] : null;
    const oneName = one
      ? one.vendor_items?.inventory_items?.name ?? one.description ?? "this item"
      : null;
    const message =
      (oneName
        ? `Delete ${oneName} from ${order.po_number}?`
        : `Delete ${selected.length} lines from ${order.po_number}?`) +
      (received.length > 0
        ? one
          ? "\n\nWARNING: it has a received quantity — deleting erases that history permanently."
          : `\n\nWARNING: ${received.length} of them ${
              received.length === 1 ? "has" : "have"
            } a received quantity — deleting erases that history permanently.`
        : "\n\nThis cannot be undone.");
    if (!(await confirmDialog({ ...splitConfirmMessage(message), confirmLabel: "Delete", tone: "danger" }))) return;

    setBusy(true);
    setError(null);
    // `.select()` its own result: a delete matching no policy removes zero rows
    // and returns NO error, which would otherwise read as success.
    const { data, error } = await supabase
      .from("purchase_order_items")
      .delete()
      .in("id", selected.map((l) => l.id))
      .select("id");
    setBusy(false);
    if (error) {
      setError(error.message);
      return;
    }
    if ((data ?? []).length === 0) {
      setError("Nothing was deleted — you may not have permission to change this order.");
      return;
    }
    setCheckedLines((prev) => {
      const next = new Set(prev);
      for (const l of selected) next.delete(l.id);
      return next;
    });
    router.refresh();
  }

  /** Delete the whole order — the list's own confirm and delete, then back to
   *  the list, since the record under your feet no longer exists. */
  async function deletePurchaseOrder() {
    setError(null);
    setBusy(true);
    const result = await confirmAndDeletePurchaseOrders(supabase, [order]);
    if (result === "deleted") {
      router.push("/purchase-orders");
      router.refresh();
      return;
    }
    setBusy(false);
    if (result !== "cancelled") setError(result.error);
  }

  const ordered = orderedTotal(lines);
  const received = receivedTotal(lines);
  const orderedPackages = orderedQty(lines);
  const receivedPackages = receivedQty(lines);

  async function setStatus(status: PoStatus) {
    setBusy(true);
    setError(null);
    const { error } = await supabase
      .from("purchase_orders")
      .update({ status })
      .eq("id", order.id);
    setBusy(false);
    if (error) setError(error.message);
    else router.refresh();
  }

  async function markAs(status: PoStatus) {
    if (status === "closed") return close();
    if (status === "void") {
      const ok = await confirmDialog({
        title: `Void ${order.po_number}?`,
        body: "It stays on the list as Void and stops counting as an open order. Mark it again to bring it back.",
        confirmLabel: "Void",
        tone: "danger",
      });
      if (!ok) return;
    }
    if (status !== "received") return setStatus(status);
    setBusy(true);
    setError(null);
    const { error } = await markPurchaseOrdersReceived(supabase, [order.id]);
    setBusy(false);
    if (error) setError(error);
    else router.refresh();
  }

  /**
   * Close the order — "reconciled and filed". The confirm NAMES what's still
   * loose and then lets you through anyway; see closeReadiness for why gating
   * would be the wrong call.
   */
  async function close() {
    // Read first: the confirm is composed out of it twice — see the receiving
    // screen's `close`, which this mirrors deliberately. Empty for a role the
    // sheet keeps off /bills, so the box is never offered to them.
    const unfiled = canFileBills ? unfiledReadings(attachments) : [];
    // The fourth argument is how many invoices are FILED against this order.
    // PO detail does not query them, so it passes the count it can see: an
    // attachment tagged with an bill_id IS a filed invoice. The fifth is
    // what the tick box is about to offer, so the confirm doesn't name a gap
    // it is closing in the same breath.
    const caveats = closeReadiness(
      lines,
      attachments.length,
      order.location_id,
      new Set(attachments.map((a) => a.bill_id).filter(Boolean)).size,
      unfiled.length
    );
    const message =
      `Close ${order.po_number}?` +
      (caveats.length > 0
        ? `\n\nStill unresolved:\n· ${caveats.join("\n· ")}\n\nClosing anyway is fine — it just means you're done with this order.`
        : "\n\nEverything is received, reconciled and filed.");
    // Where a bill comes from — the same offer the receiving screen's Complete
    // makes, in the same words, because it is the same act reached from the
    // other screen. See that one for the argument.
    const outcome = unfiled.length
      ? await confirmDialogWithOption({
          ...splitConfirmMessage(message),
          confirmLabel: "Close order",
          option: { label: fileReadingsLabel(unfiled), defaultChecked: true },
        })
      : {
          ok: await confirmDialog({
            ...splitConfirmMessage(message),
            confirmLabel: "Close order",
          }),
          option: false,
        };
    if (!outcome.ok) return;
    await setStatus("closed");
    // After the close and unable to undo it — the module's rule for a chained
    // write. A failure reports beside the order, where the paperwork and the
    // standing "File as bill" both still are.
    if (outcome.option) await fileUnfiled(unfiled);
  }

  /**
   * Record the paperwork on this order as a bill.
   *
   * Reached two ways and they must not disagree: as the ticked consequence of
   * closing, and as a standing command beside Reconcile PO for an order that is
   * not being closed today. Both call this.
   *
   * It is keyed on there being an UNFILED READING, never on the order's status
   * (Mark, 2026-08-27, proposing the button change to "Generate Invoice" for
   * closed orders). Status is the wrong key in both directions: a `received`
   * order with unfiled paperwork needs the offer, and a `closed` order that
   * already has its bill must not get it — which is how a second record gets
   * minted for one invoice.
   */
  async function fileUnfiled(readings: SignedAttachment[]) {
    setBusy(true);
    setError(null);
    const result = await fileReadings(supabase, {
      orgId,
      order: {
        id: order.id,
        vendor_id: order.vendor_id,
        location_id: order.location_id,
        lines,
      },
      readings: readings.map((a) => ({ id: a.id, extraction: a.extraction! })),
    });
    setBusy(false);
    if (result.error) setError(result.error);
    router.refresh();
  }

  /**
   * Make a bill out of the order itself. Lines at what arrived (ordered where
   * nobody counted), at the line's price, each linked back to its PO line. The
   * header — number, dates, terms, charges — comes from the vendor's invoice
   * when the order has an unfiled reading of one, which is then filed with the
   * bill (see lib/billFromOrder); without one the number is left for the bill
   * screen, where this lands. The confirm names any bill already holding this
   * order's lines, since a second one is how a bill gets paid twice.
   */
  async function generateBill() {
    setError(null);
    const drafts = billLinesFromOrder(order.id, lines);
    const fromReadings = canFileBills
      ? headerFromReadings(
          unfiledReadings(attachments).map((a) => ({ id: a.id, extraction: a.extraction! }))
        )
      : ({ header: null, reason: null } as const);
    const existing = await billsForOrder(supabase, order.id);
    if (existing.error) {
      setError(`Could not check for an existing bill: ${existing.error}`);
      return;
    }
    const total = drafts.reduce((sum, l) => sum + Number(l.extended ?? 0), 0);
    const already = existing.bills.length
      ? `\n\nWARNING: ${order.po_number} is already on ${
          existing.bills.length === 1 ? "a bill" : `${existing.bills.length} bills`
        } (${existing.bills.map((b) => b.invoice_number ?? "no number").join(", ")}).`
      : "";
    const source = fromReadings.header
      ? `\n\nInvoice ${fromReadings.header.invoice_number ?? "with no number"}` +
        `${fromReadings.header.invoice_date ? ` of ${fromReadings.header.invoice_date}` : ""}` +
        " — the number, dates, terms and charges come from the vendor’s invoice, which is filed with the bill."
      : fromReadings.reason
        ? `\n\n${fromReadings.reason}`
        : "";
    // Named here because this is where the wrong paper costs something: a bill
    // made with no document, or with another order's number on it. A warning,
    // never a block — a rep mis-keying the printed number is the usual cause
    // (see `printedPoDisagreement`), and the person holding the paper decides.
    const otherOrders = documentsNamingOtherOrders(attachments, order.po_number);
    const wrongPaper = otherOrders.length
      ? `\n\nCHECK THE PAPERWORK: ${otherOrders
          .map((d) => `${d.document.file_name ?? "a document"} prints purchase order ${d.printed.join(", ")}`)
          .join("; ")}, not ${order.po_number}.`
      : "";
    const request = {
      ...splitConfirmMessage(
        `Generate a bill from ${order.po_number}?\n\n` +
          `${drafts.length} ${drafts.length === 1 ? "line" : "lines"}, ${money(total)} before charges, ` +
          "at the quantities received (ordered where nothing was counted)." +
          source +
          wrongPaper +
          already
      ),
      confirmLabel: "Generate bill",
    };
    // When the bill exists, the likelier wish is to SEE it (Mark, 2026-12-01:
    // a misread due date had hidden it from /bills, and this warning was the
    // only place that knew where it was). Opens the newest; the order's Bills
    // field lists every one.
    const newest = existing.bills[existing.bills.length - 1];
    const answer = newest
      ? await confirmDialogWithAlternate({
          ...request,
          alternateLabel: existing.bills.length === 1 ? "Open bill" : "Open newest bill",
        })
      : (await confirmDialog(request))
        ? "confirm"
        : "cancel";
    if (answer === "alternate" && newest) {
      router.push(
        withFrom(`/bills/${newest.id}`, { href: `/purchase-orders/${order.id}`, label: order.po_number })
      );
      return;
    }
    if (answer !== "confirm") return;
    setBusy(true);
    const result = await createBillFromOrder(supabase, {
      orgId,
      order: { id: order.id, vendor_id: order.vendor_id, location_id: order.location_id, lines },
      invoiceDate: order.delivery_date ?? todayLocal(),
      fromReading: fromReadings.header ? fromReadings : null,
    });
    setBusy(false);
    if ("billId" in result && !result.error) {
      router.push(
        withFrom(`/bills/${result.billId}`, { href: `/purchase-orders/${order.id}`, label: order.po_number })
      );
      router.refresh();
      return;
    }
    setError(result.error ?? null);
    router.refresh();
  }

  const columns: DataColumn<PoLine>[] = [
    // Selection first, purchaser+ only — the delete bar appears once
    // something is checked.
    ...(canEditLines
      ? [
          {
            key: "select",
            label: "",
            width: 40,
            render: (l: PoLine) => (
              <Checkbox
                checked={checkedLines.has(l.id)}
                onChange={() => toggleLine(l.id)}
                label={`select ${l.description ?? l.id}`}
              />
            ),
          } as DataColumn<PoLine>,
        ]
      : []),
    // Type leads (Mark, 2026-07-27 — the table ran off the screen): the item's
    // category is short, repeats down the order, and is what the vendor-facing
    // PDF groups by, so it costs a fraction of what the item NAME cost.
    {
      key: "item_type",
      label: "Type",
      width: 110,
      // Wraps rather than widens — "Flavors and Extracts" doesn't fit on one
      // line and clipping it to "Flavors and …" loses the distinction.
      wrap: true,
      sortValue: (l) => l.vendor_items?.inventory_items?.category ?? null,
      // Type, then Item, then description (Mark, 2026-07-27). A category
      // covers several lines, so the type alone leaves each group in arrival
      // order; the two tiebreaks are the Item cell's own two lines, read top
      // to bottom. Brand last so identical descriptions still land somewhere
      // predictable.
      sortTiebreaks: [
        (l: PoLine) => l.vendor_items?.inventory_items?.name ?? l.description ?? "",
        (l: PoLine) => l.description ?? "",
        (l: PoLine) => l.brand ?? "",
      ],
      render: (l: PoLine) => (
        <span className="text-muted">
          {l.vendor_items?.inventory_items?.category ?? "—"}
        </span>
      ),
    },
    {
      key: "product_id",
      label: "Product ID",
      width: 110,
      sortValue: (l) => l.product_id,
      // THE WAY TO THE VENDOR ITEM (Mark, 2026-08-02). It hangs off Product ID
      // because that column IS the vendor item's identity — the SKU this
      // vendor sells it under — where the Item cell beside it belongs to the
      // catalog and already leads to `/items`. Same shape as vendor detail's
      // Website field: the editor keeps the value, an "Open ↗" sits beside it,
      // and the wrapper is `min-w-0 flex-1` because InlineValue's trigger is
      // `w-full` of ITS parent rather than of the cell.
      //
      // Missing on a line whose vendor item has been deleted — the snapshot is
      // still the historical record, but there's nothing left to open. That's
      // also the only inbound link this screen gives `/vendor-items`, which
      // until now the order guide alone reached.
      render: (l) => (
        <span className="flex items-baseline gap-1">
          <span className="min-w-0 flex-1">
            {canEditLines ? (
              <InlineValue
                table="purchase_order_items"
                id={l.id}
                column="product_id"
                value={l.product_id}
                className="text-muted"
              />
            ) : (
              <span className={`${READ_ONLY_VALUE} text-muted`}>
                {l.product_id ?? "—"}
              </span>
            )}
          </span>
          {l.vendor_items?.id && (
            <Link
              href={withFrom(`/vendor-items/${l.vendor_items.id}`, {
                href: `/purchase-orders/${order.id}`,
                label: order.po_number,
              })}
              title="Open this vendor item"
              aria-label="Open this vendor item"
              className="shrink-0 text-xs text-muted no-underline hover:text-ink"
            >
              ↗
            </Link>
          )}
        </span>
      ),
    },
    // What the item IS and what you ordered it as, in one wrapping cell —
    // two columns' worth of information in one column's width. The catalog
    // name leads because that's what you recognise; the snapshot beneath it is
    // what the vendor's invoice will say.
    {
      key: "item",
      // The line's catalog name — the column that IS the row.
      pinned: true,
      label: "Item",
      width: 215,
      wrap: true,
      sortValue: (l) => l.vendor_items?.inventory_items?.name ?? l.description,
      // One item can appear twice under different pack sizes, so the cell's
      // second line breaks the tie here too.
      sortTiebreaks: [(l) => l.description ?? "", (l) => l.brand ?? ""],
      render: (l) => {
        const name = l.vendor_items?.inventory_items?.name ?? null;

        // TWO LINES, split name+brand / description (Mark, 2026-08-02).
        // Brand and description used to share the second line, and description
        // is much the longest of the three — a vendor's own wording, often a
        // whole phrase — so it was wrapping inside half a cell while the brand
        // beside it used a fraction of its half. Brand is short and belongs
        // with the name it qualifies; description gets the width it needs.
        //
        // Both are the SNAPSHOT — what prints on the vendor's copy — so both
        // stay editable. The catalog name above isn't the order's to change.
        const brand = canEditLines ? (
          <InlineValue
            table="purchase_order_items"
            id={l.id}
            column="brand"
            value={l.brand}
            placeholder="brand"
          />
        ) : l.brand ? (
          <span className={READ_ONLY_VALUE}>{l.brand}</span>
        ) : null;

        const description = canEditLines ? (
          <InlineValue
            table="purchase_order_items"
            id={l.id}
            column="description"
            value={l.description}
            placeholder="description"
          />
        ) : l.description ? (
          <span className={READ_ONLY_VALUE}>{l.description}</span>
        ) : null;

        // A line whose vendor item is gone still has its snapshot — that's the
        // historical record, so it leads instead of an em dash.
        if (!name && !brand && !description) {
          return <span className="text-muted">—</span>;
        }

        return (
          <span className="block leading-snug">
            <span className="flex items-baseline gap-1">
              {name && <span className="min-w-0 text-ink">{name}</span>}
              {name && brand && <span className="shrink-0 text-faint">·</span>}
              {/* flex-1 so the brand's own editor fills what's left of the line
                  rather than the whole cell — InlineValue's trigger is w-full
                  of ITS parent. */}
              {brand && <span className="min-w-0 flex-1 text-xs text-muted">{brand}</span>}
            </span>
            {/* -ml-1 pulls the editor's own px-1 back off the left edge, so
                the description's TEXT starts where the item name's does
                (Mark, 2026-08-02). The name is plain text at the cell's edge;
                without this the line below it sat 4px in. The hover wash moves
                with it, which is right — it should sit around the text, not
                4px to its right. */}
            {description && (
              <span className="-ml-1 block text-xs text-muted">{description}</span>
            )}
            {/* A line with no vendor item — a one-off just added, or one whose
                catalog row was deleted — offers to become one. It goes HERE
                rather than in the Product ID cell beside the `↗`, even though
                the two are the same slot logically: this cell already wraps and
                has the width for a phrase, and 130px of Product ID does not. */}
            {canEditLines && !l.vendor_items && (
              <span className="block">
                <SaveLineToCatalog
                  line={l}
                  orgId={orgId}
                  vendorId={order.vendor_id}
                  vendorName={order.vendors?.name ?? "this vendor"}
                />
              </span>
            )}
          </span>
        );
      },
    },
    {
      key: "package_desc",
      // Stays FREE TEXT while the catalog's own package field becomes a pick
      // list (Mark's sweep, 2026-07-30) — deliberately, because this column
      // isn't the same kind of thing. Generation snapshots the COMPOSED pack
      // here ("1 × 5 lbs", migration 013), not a token from a vocabulary, so a
      // nine-value list couldn't express what belongs in it and would invite
      // overwriting a correct pack with "CS".
      label: "Pack",
      // 85px clipped every multi-pack to "1 × 5 l…", which is the same
      // information-off-the-edge problem.
      width: 115,
      sortValue: (l) => l.package_desc,
      render: (l) =>
        canEditLines ? (
          <InlineValue
            table="purchase_order_items"
            id={l.id}
            column="package_desc"
            value={l.package_desc}
            className="text-muted"
          />
        ) : (
          <span className="text-muted">{l.package_desc ?? "—"}</span>
        ),
    },
    {
      key: "qty_ordered",
      label: "Ordered",
      width: 95,
      align: "right",
      sortValue: (l) => Number(l.qty_ordered),
      // The item amount — the one Mark named. Editable straight through to
      // sent and received orders: what you're fixing is usually what the
      // vendor actually billed.
      render: (l) =>
        canEditLines ? (
          <InlineValue
            table="purchase_order_items"
            id={l.id}
            column="qty_ordered"
            value={Number(l.qty_ordered)}
            kind="number"
            align="right"
            // NOT NULL in schema 001 — an empty box asks for a number rather
            // than bouncing a Postgres constraint back at you.
            nullable={false}
            className="text-body"
          />
        ) : (
          <span className="text-body">{Number(l.qty_ordered)}</span>
        ),
    },
    {
      key: "qty_received",
      label: "Received",
      width: 100,
      align: "right",
      sortValue: (l) => (l.qty_received === null ? null : Number(l.qty_received)),
      // Receiving is a purchase_order_items write, so it's purchaser+ too —
      // the policy has always said so; the cell now says it as well.
      render: (l) =>
        canEditLines ? (
          <InlineValue
            table="purchase_order_items"
            id={l.id}
            column="qty_received"
            value={l.qty_received}
            kind="number"
            align="right"
            placeholder="—"
          />
        ) : (
          <span className="text-body">
            {l.qty_received === null ? "—" : Number(l.qty_received)}
          </span>
        ),
    },
    {
      key: "unit_price",
      label: "Unit price",
      // Room for "$123.45 −12.5%" — the difference sits beside the price.
      width: 130,
      align: "right",
      sortValue: (l) => (l.unit_price === null ? null : Number(l.unit_price)),
      render: (l) => {
        const catalog = l.vendor_items?.price;
        // Editing this changes what the ORDER says it paid. The difference is
        // a FLAG, not an action: pushing the number the other way onto the
        // catalog is receiving's job now, where it's the second stage of a
        // labelled button rather than a band of its own. It says HOW FAR off
        // (Mark, 2026-11-02), where a bare ≠ only said that it was.
        const difference = priceDifferenceLabel(l);
        const marker = difference && (
          <span
            className="ml-1 shrink-0 whitespace-nowrap text-xs font-semibold tabular-nums text-accent"
            title={`Catalog price is ${money(catalog ?? null)} — settle it on the receiving screen`}
          >
            {difference}
          </span>
        );
        if (!canEditLines) {
          return (
            <span className="text-body">
              {money(l.unit_price)}
              {marker}
            </span>
          );
        }
        return (
          <span className="flex items-baseline justify-end">
            <InlineValue
              table="purchase_order_items"
              id={l.id}
              column="unit_price"
              value={l.unit_price}
              kind="number"
              align="right"
              className="min-w-0 flex-1 text-body"
              // Money to read, the raw number to type.
              format={(v) => money(Number(v))}
            />
            {marker}
          </span>
        );
      },
    },
    {
      key: "line_total",
      label: "Line total",
      width: 95,
      align: "right",
      sortValue: (l) => Number(l.qty_ordered ?? 0) * Number(l.unit_price ?? 0),
      render: (l) => (
        <span className="text-muted">
          {money(Number(l.qty_ordered ?? 0) * Number(l.unit_price ?? 0))}
        </span>
      ),
    },
    // The note the VENDOR reads — it prints under the description on their copy
    // (§4.9). Snapshotted at generation (migration 015) and editable here
    // precisely so it can be struck off one order without touching the catalog
    // entry every future order inherits (Mark, 2026-07-28).
    {
      key: "notes",
      label: "Note",
      width: 115,
      wrap: true,
      sortValue: (l: PoLine) => l.notes,
      render: (l: PoLine) =>
        canEditLines ? (
          <InlineValue
            table="purchase_order_items"
            id={l.id}
            column="notes"
            value={l.notes}
            placeholder="—"
            className="text-muted"
          />
        ) : (
          <span className="text-muted">{l.notes ?? "—"}</span>
        ),
    },

    {
      key: "discrepancy_note",
      // The line has two notes: this one is receiving's ("short 2 cases") and
      // never leaves the building, while "Note" above goes to the vendor.
      // "Receiving" named the PHASE where it should have named the CONTENT
      // (Mark, 2026-07-31), so it says "Receiving note" now.
      //
      // That rename cost 65px and had to be PAID for, not just typed:
      // ColumnHeader truncates its label, and at this size the words need ~185
      // against the 120 this column had — so it would have shipped the
      // misnaming again as "RECEIVING NO…". Item, Product ID, Note and Line
      // total each gave up a few pixels; the total is still 1290, which is what
      // fits a 1440 window.
      label: "Receiving note",
      width: 185,
      sortValue: (l) => l.discrepancy_note,
      render: (l) =>
        canEditLines ? (
          <InlineValue
            table="purchase_order_items"
            id={l.id}
            column="discrepancy_note"
            value={l.discrepancy_note}
          />
        ) : (
          <span className="text-muted">{l.discrepancy_note ?? "—"}</span>
        ),
    },

    // A row's own ⋯ (Mark, 2026-09-14) — Delete Item, the same `deleteLines`
    // the selection bar's Delete Selected… runs. Unlabelled, so the Columns menu
    // never offers to hide it; write roles only, since its one entry writes.
    ...(canEditLines
      ? [
          {
            key: "menu",
            label: "",
            width: 60,
            render: (l: PoLine) => (
              <RowMenu
                label={`Commands for ${
                  l.vendor_items?.inventory_items?.name ?? l.description ?? "this line"
                }`}
                items={[
                  // The same dialog the selection bar's Move Selected… opens.
                  ...(canMoveLines
                    ? [
                        {
                          label: "Move Item…",
                          disabled: busy,
                          onSelect: () => setMovingIds([l.id]),
                        },
                      ]
                    : []),
                  {
                    label: "Delete Item",
                    danger: true,
                    disabled: busy,
                    onSelect: () => void deleteLines([l.id]),
                  },
                ]}
              />
            ),
          },
        ]
      : []),
  ];

  // The expectation, stated beside the Delivery field while that field is
  // empty: the vendor's next delivery day after the order date, the same
  // arithmetic migration 016 uses. Nothing to say if the vendor has no delivery
  // days recorded, or if the date is already known.
  const expectedDelivery =
    order.delivery_date === null && processing
      ? nextDeliveryDate(order.order_date, processing.delivery_days)
      : null;

  /** The first row of a group carries the rule above it. */
  const group = (items: ActionMenuItem[]): ActionMenuItem[] =>
    items.map((it, i) => (i === 0 ? { ...it, separatorBefore: true } : it));

  // Offered only while there is something to file — keyed on the PAPERWORK,
  // never the status; see `fileUnfiled`.
  const unfiled = canEditLines && canFileBills ? unfiledReadings(attachments) : [];

  /* What you do when it comes back. Reconcile PO… is the only route from here
     to the receiving screen and stays on a closed order, which is exactly when
     you go back to it (Mark, 2026-08-27). Close Order… is the only route to
     `closed` that says what closing asserts — the Status field can set it too,
     and says nothing. */
  const receivingItems: ActionMenuItem[] = [
    { label: "Reconcile PO…", onSelect: () => router.push(receiveHref) },
    ...(unfiled.length > 0
      ? [{ label: "File as Bill", onSelect: () => void fileUnfiled(unfiled), disabled: busy }]
      : []),
    // Built from the order, not from paperwork — so offered whatever the
    // status, to anyone who may file bills; the confirm is the guard.
    ...(canEditLines && canFileBills
      ? [{ label: "Generate Bill…", onSelect: () => void generateBill(), disabled: busy }]
      : []),
    ...(canEditLines && canClose(order.status)
      ? [{ label: "Close Order…", onSelect: () => void close(), disabled: busy }]
      : []),
  ];

  /* MARK PO ▸ one row per status (Mark, 2026-09-18), the current one greyed.
     The Status field above sets the same column and says nothing; these are
     the verbs, and two of them carry what the status asserts. Received fills
     the lines nobody has counted — `markPurchaseOrdersReceived`, the list's
     own Mark ▸ Received. Closed… is Close Order…, confirm and all. Void…
     confirms, because it takes the order out of everything that is open. */
  const markItems: ActionMenuItem[] = PO_STATUS_ORDER.map((status) => ({
    label: PO_STATUS_LABEL[status] + (status === "closed" || status === "void" ? "…" : ""),
    disabled: busy || status === order.status,
    onSelect: () => void markAs(status),
  }));

  /* ONE ACTIONS MENU, level with the title at the right margin (Mark,
     2026-09-11), in the order a PO is worked: add to it · send it · receive it.
     The send rows are ProcessPo's and Add Item… is AddPoLines' — each keeps its
     own dialog and hands this its rows. Below purchaser+ there is no processing
     and no Add Item…, so the menu holds Reconcile PO… alone. */
  const actionMenu = (processItems: ActionMenuItem[]) => {
    const render = (addItems: ActionMenuItem[]) => (
      <ActionMenu
        ariaLabel={`Actions for purchase order ${order.po_number}`}
        // w-36, the width of the paperwork card's Attach… and Add as, so the
        // page's three commands are one size (Mark, 2026-09-11).
        triggerClassName={`${BUTTON_CLASS} w-36`}
        items={[
          ...addItems,
          ...group(processItems),
          ...(canEditLines
            ? group([{ label: "Mark PO", items: markItems, disabled: busy }])
            : []),
          ...group(receivingItems),
          // The line selection's commands were here from 2026-09-11 until
          // 2026-12-08; they are on the bar pinned under the line table's
          // column labels now (`ui/SelectionBar`).
          // Last and red, with a rule above it (Mark, 2026-09-14).
          ...(canEditLines
            ? group([
                {
                  label: "Delete PO…",
                  onSelect: () => void deletePurchaseOrder(),
                  danger: true,
                  disabled: busy,
                },
              ])
            : []),
        ]}
      />
    );
    return canEditLines ? (
      <AddPoLines order={order} orgId={orgId} lines={lines} autoOpen={autoAddItem}>
        {(open) => render([{ label: "Add Item…", onSelect: open }])}
      </AddPoLines>
    ) : (
      render([])
    );
  };

  /* Six figures above the paperwork, in Mark's order (2026-09-11). Packages are of
     each line's own vendor item, so a case and an each both count as one — what
     you count off the truck. A product counts as received once its line has a
     quantity above zero; an explicit 0 is "none came". The three received
     figures go red while short of what was ordered. */
  const productsReceived = lines.filter(
    (l) => l.qty_received !== null && Number(l.qty_received) > 0
  ).length;
  // "PRODUCTS" AND "PACKAGES", not "Products ordered" … (Mark, 2026-09-12):
  // the row already says which — ordered on top, received below, and each row
  // ends in its own total — and the repeated words were what made this card
  // ~530px wide and the two columns stack early.
  const selectedLines = lines.filter((l) => checkedLines.has(l.id));
  const stats: { label: string; value: string; short?: boolean }[] = [
    { label: "Products", value: String(lines.length) },
    { label: "Packages", value: qty(orderedPackages) },
    { label: "Ordered total", value: money(ordered) },
    {
      label: "Products",
      value: String(productsReceived),
      short: productsReceived < lines.length,
    },
    {
      label: "Packages",
      value: qty(receivedPackages),
      short: receivedPackages < orderedPackages - 0.005,
    },
    { label: "Received total", value: money(received), short: received < ordered - 0.005 },
    // A THIRD ROW WHILE LINES ARE TICKED (Mark, 2026-10-12): what the selection
    // comes to, as ordered — the size of the order Move Selected… would make.
    // Read off `lines`, so an id ticked and since deleted counts for nothing.
    ...(selectedLines.length > 0
      ? [
          { label: "Products", value: String(selectedLines.length) },
          { label: "Packages", value: qty(orderedQty(selectedLines)) },
          { label: "Selected total", value: money(orderedTotal(selectedLines)) },
        ]
      : []),
  ];

  // ROWS OF THREE (Mark, 2026-09-11): ordered above, received below, and the
  // selection under them while there is one. A grid
  // of `auto` tracks sizes each column to its widest figure across BOTH rows,
  // so Products ordered sits over Products received and so on down.
  // In a box that matches the paperwork card beside it (Mark, 2026-09-11;
  // below it until 2026-12-08) —
  // the same border, ground and padding `PoAttachments` gives its drop zone,
  // so the column reads as two cards of one kind.
  const figures = (
    <div className="border border-ink bg-white px-4 py-3">
      <div className="grid w-fit grid-cols-[repeat(3,auto)] gap-x-8 gap-y-3">
        {/* Keyed by POSITION: the labels repeat since the ordered and received
            rows dropped their prefixes (2026-09-12), and the order is fixed. */}
        {stats.map((s, i) => (
          <div key={i} className="text-right">
            <div className="text-[12px] uppercase tracking-[0.12em] text-subtle">{s.label}</div>
            <div
              className={`text-[16px] font-bold tabular-nums ${
                s.short ? "text-accent" : ""
              }`}
            >
              {s.value}
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  const header = (processItems: ActionMenuItem[], notice: ReactNode) => (
    <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-4">
          <h1 className="text-[28px] font-bold uppercase leading-tight tracking-[-0.02em]">
            {order.po_number}
          </h1>
          <span
            className={`inline-flex h-6 items-center px-2 text-[12px] font-semibold uppercase tracking-[0.12em] ${PO_STATUS_CLASS[order.status]}`}
          >
            {PO_STATUS_LABEL[order.status]}
          </span>
        </div>
        <p className="mt-1 text-[12px] uppercase tracking-[0.12em] text-subtle">
          {vendorLink} · {locationCode}
        </p>
      </div>

      <div className="flex flex-col items-end gap-4">
        {actionMenu(processItems)}
        {notice}
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {processing ? (
        <ProcessPo order={order} context={processing}>
          {header}
        </ProcessPo>
      ) : (
        header([], null)
      )}

      {/* TWO COLUMNS (Mark, 2026-09-11): the order's fields, and beside them
          the six figures and its paperwork (side by side since 2026-12-08) — which came out of the pinned
          footer.

          THEY STACK ONLY WHEN THEY MUST (Mark, 2026-09-12: they wrapped "so
          early"). This was a grid that went two-column at `xl`, 1280px, whatever
          the content needed — about 1,040px, so between ~1,090 and 1,280 it
          stacked for nothing. Now a wrapping flex row: the fields may shrink
          from 26rem to 22rem, the right column wants at least 24rem, the gap is
          48px (was 96), and the row breaks only when those can't share a line —
          roughly an 830px window with the shorter figure labels. */}
      <div className="flex flex-wrap items-start gap-x-12 gap-y-6">
        <div className="min-w-0 max-w-[26rem] flex-[1_1_22rem] space-y-6">
          <dl className="grid max-w-[26rem] grid-cols-[8rem_1fr] items-center gap-x-4 gap-y-2 text-sm">
            {/* Status leads the fields (Mark, 2026-09-11) — it moved here out of
                the Process box, which is gone. */}
            <dt className="text-[12px] uppercase leading-6 tracking-[0.12em] text-subtle">
              Status
            </dt>
            <dd>
              {canEditLines ? (
                <InlineValue
                  boxed={BOXED_FIELDS}
                  table="purchase_orders"
                  id={order.id}
                  column="status"
                  value={order.status}
                  kind="pick"
                  nullable={false}
                  ariaLabel="Status"
                  options={PO_STATUS_ORDER.map((s) => ({
                    value: s,
                    label: PO_STATUS_LABEL[s],
                  }))}
                />
              ) : (
                <span className={READ_ONLY_VALUE}>{PO_STATUS_LABEL[order.status]}</span>
              )}
            </dd>

            <dt className="text-[12px] uppercase leading-6 tracking-[0.12em] text-subtle">
              Ordered
            </dt>
            <dd className="tabular-nums">
              {canEditLines ? (
                <InlineValue
                  boxed={BOXED_FIELDS}
                  table="purchase_orders"
                  id={order.id}
                  column="order_date"
                  value={order.order_date}
                  kind="date"
                  nullable={false}
                />
              ) : (
                <span className={READ_ONLY_VALUE}>{order.order_date}</span>
              )}
            </dd>

            {/* Delivery sits back under Ordered (Mark, 2026-08-02) — the two dates
                read as a pair, which is the argument that beat putting it up in the
                bar beside Status.

                The field is always there and blank until the date is actually set,
                with the expectation beside it (Mark, 2026-08-02: "a blank field +
                the 'arriving on…' text to the right of it").

                IT SHOWS THE COLUMN, not a version of the column. The previous cut
                withheld the value until the order was received, and that's what
                produced the 08/02/2026 on 132-181132-02: a control whose prop is
                pinned to null can never be corrected by React, because a controlled
                input only touches the DOM when the rendered value CHANGES. Every
                guard against that had to special-case a field whose prop never
                moves — including, once written, one that could never clear itself.
                A field that shows what the row holds has none of those cases.

                Consequence worth knowing: a PO generated since migration 016 has
                `delivery_date` pre-filled from the vendor's delivery days, so it
                shows that date here rather than a blank. Making it blank until the
                delivery actually happens means generation should stop pre-filling
                the column and the vendor PDF should derive the date instead — a
                change to what the vendor document says, so it's Mark's call. */}
            {/* THE EXPECTATION RIDES WITH THE LABEL, not beside the field:
                anything hung to a field's right breaks the column's right
                edge, and the label side has room to spare. */}
            <dt className="flex flex-wrap items-center gap-2 text-[12px] uppercase leading-6 tracking-[0.12em] text-subtle">
              Delivery
              {expectedDelivery && (
                <span className="border border-ink bg-[var(--rf-yellow-200)] px-1 py-0.5 text-[11px] normal-case tracking-normal text-ink">
                  arrives {expectedDelivery}
                </span>
              )}
            </dt>
            <dd className="tabular-nums">
              {canEditLines ? (
                <InlineValue
                  boxed={BOXED_FIELDS}
                  table="purchase_orders"
                  id={order.id}
                  column="delivery_date"
                  value={order.delivery_date}
                  kind="date"
                />
              ) : (
                <span className={READ_ONLY_VALUE}>{order.delivery_date ?? "—"}</span>
              )}
            </dd>

            <dt className="text-[12px] uppercase leading-6 tracking-[0.12em] text-subtle">
              Sent via
            </dt>
            {/* The same padding the editable cells wear. Without it a read-only
                value starts 4px left of every value above and below it, which is
                what Mark saw on an email order: "'email' isn't aligned with the
                ordered date and note". */}
            <dd>
              <span className={READ_ONLY_VALUE}>{order.sent_via ?? "—"}</span>
            </dd>
            {/* THE BILL IS REACHABLE FROM ITS ORDER (Mark, 2026-12-01): a bill
                whose due date was misread as 2024 fell outside /bills' date
                range, and nothing here said it existed. Each bill names its due
                date, red when it falls before the bill's own date — which no
                real terms produce, and which is what a misread year looks like. */}
            {bills !== null && (
              <>
                <dt className="text-[12px] uppercase leading-6 tracking-[0.12em] text-subtle">
                  {Array.isArray(bills) && bills.length > 1 ? "Bills" : "Bill"}
                </dt>
                <dd>
                  {typeof bills === "string" ? (
                    <span className={`${READ_ONLY_VALUE} text-accent`}>Could not load: {bills}</span>
                  ) : bills.length === 0 ? (
                    <span className={READ_ONLY_VALUE}>—</span>
                  ) : (
                    <div className="flex flex-col">
                      {bills.map((b) => {
                        const dueBeforeDate =
                          b.due_date !== null && b.invoice_date !== null && b.due_date < b.invoice_date;
                        return (
                          <span key={b.id} className={READ_ONLY_VALUE}>
                            <Link
                              href={withFrom(`/bills/${b.id}`, {
                                href: `/purchase-orders/${order.id}`,
                                label: order.po_number,
                              })}
                              className="text-ink underline decoration-neutral-400 underline-offset-[3px] hover:decoration-neutral-900"
                            >
                              {b.invoice_number ?? "No number"}
                            </Link>
                            {b.due_date && (
                              <span
                                className={`tabular-nums ${dueBeforeDate ? "font-semibold text-accent" : "text-muted"}`}
                              >
                                {" "}· due {b.due_date}
                                {dueBeforeDate ? ", before its date" : ""}
                              </span>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </dd>
              </>
            )}
            <dt className="text-[12px] uppercase leading-6 tracking-[0.12em] text-subtle">
              Notes
            </dt>
            <dd>
              {canEditLines ? (
                <InlineValue
                  boxed={BOXED_FIELDS}
                  table="purchase_orders"
                  id={order.id}
                  column="notes"
                  value={order.notes}
                />
              ) : (
                <span className={READ_ONLY_VALUE}>{order.notes ?? "—"}</span>
              )}
            </dd>
          </dl>

          {error && <p className="text-sm text-accent">{error}</p>}
          {moved && (
            <p className="text-sm">
              Moved {moved.count} {moved.count === 1 ? "line" : "lines"} to{" "}
              <Link
                href={withFrom(`/purchase-orders/${moved.id}`, {
                  href: `/purchase-orders/${order.id}`,
                  label: order.po_number,
                })}
                className="text-ink underline decoration-neutral-400 underline-offset-[3px] hover:decoration-neutral-900"
              >
                {moved.po_number}
              </Link>
              .
            </p>
          )}
        </div>

        {/* THE FIGURES BESIDE THE PAPERWORK, not over it (Mark, 2026-12-08):
            the figures card is only as wide as its three columns, so stacked
            it left most of its own row empty and pushed the paperwork down.
            A wrapping row, so a narrow window still stacks them; the two cards
            stretch to one height. */}
        <div className="flex min-w-0 flex-[999_1_24rem] flex-wrap items-stretch gap-[18px]">
          <div className="grid flex-none">{figures}</div>
          <div className="grid min-w-0 flex-[1_1_20rem]">
          {attachmentError ? (
            <p className="border border-accent px-4 py-3 text-sm text-accent">
              Could not load this order’s paperwork: {attachmentError}
            </p>
          ) : (
            <PoAttachments
              poId={order.id}
              orgId={orgId}
              attachments={attachments}
              canEdit={canEditLines}
              canFile={canFileBills}
              // What an auto-filed invoice needs: whose vendor, whose location,
              // and the lines to match its own against.
              order={{
                id: order.id,
                vendor_id: order.vendor_id,
                location_id: order.location_id,
                lines,
              }}
              poNumber={order.po_number}
            />
          )}
          </div>
        </div>
      </div>

      <DataTable
        rows={lines}
        columns={columns}
        rowKey={(l) => l.id}
        // v4 (2026-07-31): "Receiving" became "Receiving note", which needs
        // 185px where it had 120 — a stored v3 keeps the old width and clips
        // the new label, so the key moves. Reconcile mode's two Invoice columns
        // are gone with it.
        // v3 (2026-07-28): the vendor Note column arrived and every other
        // column gave up a few pixels to pay for it — total still 1290, which
        // is what fits a 1440 window. A stored v2 layout has no width for the
        // new column and keeps the old ones fat, so a new key drops them.
        // (v2 was the same story for v1: Type replaced the item name, and the
        // name moved into the wrapping Item cell.)
        // v5 (2026-09-14): the row ⋯ column arrived; a stored v4 order has no
        // slot for it.
        storageKey="rf.purchaseOrderLines.columnWidths.v5"
        columnChooser
        // NOT `scroll` (Mark, 2026-08-24: "make the header able to be scrolled
        // away leaving just the column titles"), which reverses the 2026-08-02
        // call that put the lines in their own pane.
        //
        // That pane kept the page exactly one window tall, and the price was
        // that everything above it — the title, the two totals, the fields, the
        // Process card — was permanently on screen whether or not you were
        // reading it, so a 19-line order was read through a ~300px slot. Page
        // scroll spends the header's height on rows instead: it costs nothing
        // to get back, since scrolling up is how you reach it, and the column
        // labels stay put on their own (`STICKY_HEAD_ROW`, under the masthead's
        // measured `--rf-header-h`), which is the half of the pane that was
        // actually doing the work.
        // Type first (Mark, 2026-07-27): it groups the order the way the
        // vendor-facing PDF does, so the screen and the document read alike.
        defaultSort={{ key: "item_type" }}
        // And BANDS by it (Mark, 2026-08-02), which finishes that thought — the
        // PDF has been printing category headings since §4.9, and the screen
        // was only implying them through the sort. Since Type is also the
        // default sort, an order opens grouped. This table leaves its sort to
        // DataTable, so the banding is resolved there; see DataGroup.
        group={{
          sortKey: "item_type",
          label: (l) => l.vendor_items?.inventory_items?.category ?? "No type",
        }}
        rowClassName={(l) =>
          l.qty_received !== null && Number(l.qty_received) < Number(l.qty_ordered)
            ? "bg-[var(--rf-yellow-50)]"
            : ""
        }
        empty={<p className="text-sm text-muted">This order has no lines.</p>}
        // THE LINE SELECTION'S COMMANDS, pinned under the column labels
        // (2026-12-08) — the schedule record's bar. They were Actions menu rows
        // from 2026-09-11, offered only while a line was ticked, which put them
        // a scroll above the line you had ticked. Move Selected… leads, on a
        // draft only; `deleteLines` still confirms and names received
        // quantities.
        pinnedBar={
          canEditLines && checkedLines.size > 0 ? (
            <SelectionBar
              count={checkedLines.size}
              noun={["line", "lines"]}
              onClear={() => setCheckedLines(new Set())}
              items={[
                ...(canMoveLines
                  ? [
                      {
                        label: "Move Selected…",
                        onSelect: () => setMovingIds([...checkedLines]),
                        disabled: busy,
                      },
                    ]
                  : []),
                {
                  label: "Delete Selected…",
                  onSelect: () => void deleteLines([...checkedLines]),
                  danger: true,
                  disabled: busy,
                },
              ]}
            />
          ) : null
        }
      />

      {movingIds && (
        <MovePoLines
          order={order}
          lines={lines.filter((l) => movingIds.includes(l.id))}
          deliveryDays={processing?.delivery_days ?? null}
          onClose={() => setMovingIds(null)}
          onMoved={({ id, po_number, lineIds }) => {
            setMovingIds(null);
            setMoved({ id, po_number, count: lineIds.length });
            setCheckedLines((prev) => {
              const next = new Set(prev);
              for (const lineId of lineIds) next.delete(lineId);
              return next;
            });
            router.refresh();
          }}
        />
      )}

    </div>
  );
}

/** The browser's day — a bill's date when the order has no delivery date. */
function todayLocal(): string {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
