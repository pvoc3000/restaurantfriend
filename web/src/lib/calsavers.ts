/**
 * CalSavers, California's state-run retirement savings program (migration 236).
 *
 * The status keys are the check constraint's (236, narrowed by 237); change
 * both or neither. The labels are the program's own wording, as FileMaker
 * recorded it. The order is the account's life: invited, then in, then out or
 * stuck.
 *
 * ONE WAY TO SAY NO (237, Mark 2026-12-17): FileMaker also had Declined, which
 * meant the same as Opted Out and was folded into it.
 */
export const CALSAVERS_STATUSES = [
  { value: "new_hire", label: "New Hire" },
  { value: "invited", label: "Invited" },
  { value: "registered", label: "Registered" },
  { value: "auto_enrolled", label: "Auto Enrolled" },
  { value: "opted_in", label: "Opted In" },
  { value: "opted_out", label: "Opted Out" },
  { value: "not_established", label: "Not Established" },
  { value: "failed", label: "Failed" },
  { value: "underage", label: "Underage" },
] as const;

export type CalSaversStatus = (typeof CALSAVERS_STATUSES)[number]["value"];

export function calsaversStatusLabel(value: string | null): string | null {
  if (!value) return null;
  return CALSAVERS_STATUSES.find((s) => s.value === value)?.label ?? value;
}

/** Has an account and contributions are taken. */
export const CALSAVERS_ENROLLED: readonly string[] = ["registered", "auto_enrolled", "opted_in"];

/**
 * Needs someone to act: not in, and has not said no. No status at all counts —
 * that is someone CalSavers has never heard of. Underage is neither: exempt.
 */
export function calsaversNeedsAction(status: string | null): boolean {
  return (
    status === null ||
    status === "new_hire" ||
    status === "invited" ||
    status === "not_established" ||
    status === "failed"
  );
}
