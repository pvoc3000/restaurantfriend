/**
 * THE REQUIRED MARK — a red asterisk after a field's label (Mark, 2026-09-24
 * on /inquiry: "Indicate the fields that are required by putting a symbol or
 * something"; 2026-12-16 on the order record, after SO-10311: "required fields
 * are clearly differentiated from non-required fields (perhaps following the
 * label with a red asterisk)").
 *
 * Hidden from screen readers, which hear "(required)" beside it instead. Red
 * is `text-accent`, an INK, so it reads on white. Put it INSIDE the label,
 * after a space: `Pickup location <RequiredMark />`.
 *
 * It is the mark only. What actually requires the field is somewhere else —
 * `lib/inquiry`'s validation on the form, `lib/orderRequirements` and
 * migration 235 on an order.
 */
export function RequiredMark() {
  return (
    <>
      <span aria-hidden className="font-semibold text-accent">
        *
      </span>
      <span className="sr-only"> (required)</span>
    </>
  );
}
