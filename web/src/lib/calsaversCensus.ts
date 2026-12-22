/**
 * EXPORT TO CALSAVERS (Mark, 2026-12-22): the people CalSavers needs to hear
 * about, as rows of the program's own "Payroll census" upload template.
 *
 * WHO: current employees (Active or New Hire) whom the "Not enrolled, not
 * opted out" Quick Find would find — `calsaversNeedsAction`, one rule for
 * both. Former employees are never sent: CalSavers is for people on payroll.
 *
 * THE COLUMNS are the template's twenty, in its order and with its exact
 * headers (asterisk = required by CalSavers). What we cannot fill:
 *  - SSN/ITIN* — the app does not store social security numbers, by design.
 *    The column is there and empty; it is filled in by hand (from Gusto)
 *    before uploading.
 *  - M.I. and Suffix — not recorded.
 *  - Mailing address — optional, and the same as the physical one for us.
 *
 * THE ADDRESS is one free-text field (migration 020 chose that, on purpose),
 * and CalSavers wants street, city, state and ZIP apart. Measured 2026-12-22:
 * nearly every one is "street ⏎ City, ST 12345". `splitAddress` takes that
 * shape and its near relations; anything else goes whole into Address 1 and
 * the person is flagged, rather than guessed at.
 */
import { calsaversNeedsAction } from "./calsavers";

export const CENSUS_HEADER = [
  "SSN/ITIN*",
  "First name*",
  "M.I.",
  "Last name*",
  "Suffix",
  "Birthdate*",
  "Physical Address 1*",
  "Physical Address 2",
  "Physical City*",
  "Physical State*",
  "Physical ZIP Code*",
  "Primary Phone*",
  "Email",
  "Mailing Address 1",
  "Mailing Address 2",
  "Mailing City",
  "Mailing State",
  "Mailing ZIP Code",
  "Other Phone",
  "External Payroll ID",
] as const;

/** The template's own widths: SSN narrower, the rest alike. */
export const CENSUS_WIDTHS = CENSUS_HEADER.map((_, i) => (i === 0 ? 17.86 : 25.43));

/** The template's tab name. */
export const CENSUS_SHEET_NAME = "Payroll census";

export type CensusPerson = {
  id: string;
  status: string;
  first_name: string;
  last_name: string;
  calsavers_status: string | null;
  date_of_birth: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  /** Gusto's id — the "Payroll ID" on the record. */
  gusto_id: string | null;
};

/** Who goes in the file. */
export function inCensus(p: Pick<CensusPerson, "status" | "calsavers_status">): boolean {
  return (p.status === "active" || p.status === "new_hire") && calsaversNeedsAction(p.calsavers_status);
}

export type SplitAddress = {
  line1: string;
  line2: string;
  city: string;
  state: string;
  zip: string;
  /** False when some part could not be found — the row is still written. */
  complete: boolean;
};

const ZIP = String.raw`(\d{5}(?:-\d{4})?)`;
/** "City, ST 12345", "City ST 12345", "City, St. 12345". */
const CITY_STATE_ZIP = new RegExp(String.raw`^(.+?),?\s+([A-Za-z]{2})\.?,?\s+${ZIP}$`);
/** "City 12345" or "City, 12345" — no state written. */
const CITY_ZIP = new RegExp(String.raw`^(.+?),?\s+${ZIP}$`);
const ONLY_ZIP = new RegExp(String.raw`^${ZIP}$`);

export function splitAddress(raw: string | null): SplitAddress {
  const empty = { line1: "", line2: "", city: "", state: "", zip: "", complete: false };
  if (!raw || !raw.trim()) return empty;

  let lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/\s+/g, " ").replace(/,$/, ""))
    .filter(Boolean);

  // "City, ST ⏎ 12345": the ZIP on a line of its own joins the line above.
  if (lines.length >= 2 && ONLY_ZIP.test(lines[lines.length - 1])) {
    const zip = lines.pop()!;
    lines[lines.length - 1] = `${lines[lines.length - 1]} ${zip}`;
  }

  // One line: only a comma can say where the street ends and the city starts.
  // "123 Main St, Los Angeles, CA 90026" splits; "123 Main St Los Angeles, CA
  // 90026" cannot be split without guessing, and is not.
  if (lines.length === 1) {
    const parts = lines[0].split(",").map((p) => p.trim()).filter(Boolean);
    if (parts.length < 3) return { ...empty, line1: lines[0] };
    const last = `${parts[parts.length - 2]}, ${parts[parts.length - 1]}`;
    lines = [parts.slice(0, -2).join(", "), last];
  }

  const last = lines[lines.length - 1];
  const street = lines.slice(0, -1);
  const line1 = street[0] ?? "";
  const line2 = street.slice(1).join(", ");

  const csz = last.match(CITY_STATE_ZIP);
  if (csz) {
    return {
      line1,
      line2,
      city: csz[1].trim(),
      state: csz[2].toUpperCase(),
      zip: csz[3],
      complete: line1 !== "",
    };
  }
  const cz = last.match(CITY_ZIP);
  if (cz) {
    return { line1, line2, city: cz[1].trim(), state: "", zip: cz[2], complete: false };
  }
  return { ...empty, line1: lines.join(", ") };
}

/** 10 digits (or 11 starting with 1) as 555-555-5555; anything else as typed. */
export function censusPhone(raw: string | null): string {
  if (!raw) return "";
  let d = raw.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  if (d.length !== 10) return raw.trim();
  return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
}

/** ISO 1990-04-07 → 04/07/1990, the template's first example. */
export function censusDate(iso: string | null): string {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[2]}/${m[3]}/${m[1]}` : "";
}

/** What a person's row is missing that CalSavers requires (SSN aside). */
export type CensusGap = "birthdate" | "address" | "phone";

export const CENSUS_GAP_LABEL: Record<CensusGap, string> = {
  birthdate: "birthdate",
  address: "address",
  phone: "phone",
};

export type CensusRow = { person: CensusPerson; cells: string[]; gaps: CensusGap[] };

export function censusRow(p: CensusPerson): CensusRow {
  const a = splitAddress(p.address);
  const phone = censusPhone(p.phone);
  const birth = censusDate(p.date_of_birth);
  const gaps: CensusGap[] = [];
  if (!birth) gaps.push("birthdate");
  if (!a.complete) gaps.push("address");
  if (!phone) gaps.push("phone");
  return {
    person: p,
    gaps,
    cells: [
      "", // SSN/ITIN — not stored; filled by hand
      p.first_name.trim(),
      "",
      p.last_name.trim(),
      "",
      birth,
      a.line1,
      a.line2,
      a.city,
      a.state,
      a.zip,
      phone,
      p.email?.trim() ?? "",
      "",
      "",
      "",
      "",
      "",
      "",
      p.gusto_id?.trim() ?? "",
    ],
  };
}

/** Everyone who belongs in the file, as rows, by last name. */
export function censusRows(people: CensusPerson[]): CensusRow[] {
  return people
    .filter(inCensus)
    .sort(
      (a, b) =>
        a.last_name.localeCompare(b.last_name) || a.first_name.localeCompare(b.first_name)
    )
    .map(censusRow);
}

export function censusFileName(today: string): string {
  return `CalSavers census ${today}.xlsx`;
}
