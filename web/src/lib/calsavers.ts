/**
 * CalSavers, California's state-run retirement savings program (migration 236).
 *
 * The status keys are 236's check constraint; change both or neither. The
 * labels are the program's own wording, as FileMaker recorded it. The order is
 * the account's life: invited, then in, then out or stuck.
 */
export const CALSAVERS_STATUSES = [
  { value: "new_hire", label: "New Hire" },
  { value: "invited", label: "Invited" },
  { value: "registered", label: "Registered" },
  { value: "auto_enrolled", label: "Auto Enrolled" },
  { value: "opted_in", label: "Opted In" },
  { value: "opted_out", label: "Opted Out" },
  { value: "declined", label: "Declined" },
  { value: "not_established", label: "Not Established" },
  { value: "failed", label: "Failed" },
  { value: "underage", label: "Underage" },
] as const;

export type CalSaversStatus = (typeof CALSAVERS_STATUSES)[number]["value"];

export function calsaversStatusLabel(value: string | null): string | null {
  if (!value) return null;
  return CALSAVERS_STATUSES.find((s) => s.value === value)?.label ?? value;
}
