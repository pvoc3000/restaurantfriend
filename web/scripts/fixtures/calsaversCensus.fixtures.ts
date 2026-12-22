/**
 * lib/calsaversCensus + lib/xlsx — Export to CalSavers on /employees
 * (Mark, 2026-12-22): who goes in the file, the template's columns, the
 * address split, and a zip any reader can open.
 */
import { test, ok, no, eq } from "./harness";
import {
  CENSUS_HEADER,
  censusDate,
  censusPhone,
  censusRow,
  censusRows,
  inCensus,
  splitAddress,
  type CensusPerson,
} from "../../src/lib/calsaversCensus";
import { buildXlsx, columnLetters, crc32, workbookFiles } from "../../src/lib/xlsx";

function person(over: Partial<CensusPerson> = {}): CensusPerson {
  return {
    id: "e1",
    status: "active",
    first_name: "Ana",
    last_name: "Lopez",
    calsavers_status: "new_hire",
    date_of_birth: "1990-04-07",
    address: "123 Hill St.\nAnaheim, CA 92801",
    phone: "(555) 555-1234",
    email: "ana@example.com",
    gusto_id: "G-77",
    ...over,
  };
}

test("census: current people who need action are in; enrolled, opted out, underage and former are not", () => {
  for (const s of ["new_hire", "invited", "not_established", "failed", null]) {
    ok(inCensus({ status: "active", calsavers_status: s }), String(s));
    ok(inCensus({ status: "new_hire", calsavers_status: s }), `new hire ${s}`);
  }
  for (const s of ["registered", "auto_enrolled", "opted_in", "opted_out", "underage"]) {
    no(inCensus({ status: "active", calsavers_status: s }), s);
  }
  no(inCensus({ status: "inactive", calsavers_status: null }), "former employee");
});

test("census: the header is the template's twenty, in its order", () => {
  eq(CENSUS_HEADER.length, 20);
  eq(CENSUS_HEADER[0], "SSN/ITIN*");
  eq(CENSUS_HEADER[5], "Birthdate*");
  eq(CENSUS_HEADER[19], "External Payroll ID");
});

test("census: the usual two-line address splits", () => {
  eq(splitAddress("123 Hill St.\nAnaheim, CA 92801"), {
    line1: "123 Hill St.", line2: "", city: "Anaheim", state: "CA", zip: "92801", complete: true,
  });
});

test("census: a second street line, ZIP+4, a lower-case state and a dotted one", () => {
  const a = splitAddress("456 Elm Ave\nApt 9\nLos Angeles, ca 90026-1234");
  eq([a.line1, a.line2, a.city, a.state, a.zip, a.complete], ["456 Elm Ave", "Apt 9", "Los Angeles", "CA", "90026-1234", true]);
  eq(splitAddress("1 A St\nGlendale, Ca. 91201").state, "CA");
});

test("census: a ZIP on its own line joins the line above", () => {
  const a = splitAddress("9 Oak Rd\nPasadena, CA\n91101");
  eq([a.city, a.state, a.zip, a.complete], ["Pasadena", "CA", "91101", true]);
});

test("census: one line splits only on commas", () => {
  const a = splitAddress("12 Pine St, Burbank, CA 91502");
  eq([a.line1, a.city, a.state, a.zip, a.complete], ["12 Pine St", "Burbank", "CA", "91502", true]);
  const b = splitAddress("12 Pine St Burbank, CA 91502");
  eq([b.line1, b.city, b.complete], ["12 Pine St Burbank, CA 91502", "", false]);
});

test("census: no state written is incomplete, not guessed", () => {
  const a = splitAddress("5 Vine St\nLos Angeles 90028");
  eq([a.city, a.state, a.zip, a.complete], ["Los Angeles", "", "90028", false]);
});

test("census: no address at all", () => {
  eq(splitAddress(null).complete, false);
  eq(splitAddress("  ").line1, "");
});

test("census: phone and birthdate formats", () => {
  eq(censusPhone("(555) 555-1234"), "555-555-1234");
  eq(censusPhone("1 555 555 1234"), "555-555-1234");
  eq(censusPhone("555-1234"), "555-1234");
  eq(censusPhone(null), "");
  eq(censusDate("1990-04-07"), "04/07/1990");
  eq(censusDate(null), "");
});

test("census: a row puts each value in its column, SSN empty", () => {
  const r = censusRow(person());
  eq(r.cells.length, 20);
  eq(r.cells[0], "");
  eq([r.cells[1], r.cells[3], r.cells[5]], ["Ana", "Lopez", "04/07/1990"]);
  eq([r.cells[6], r.cells[8], r.cells[9], r.cells[10]], ["123 Hill St.", "Anaheim", "CA", "92801"]);
  eq([r.cells[11], r.cells[12], r.cells[19]], ["555-555-1234", "ana@example.com", "G-77"]);
  eq(r.gaps, []);
});

test("census: gaps name what CalSavers requires and the record lacks", () => {
  eq(censusRow(person({ date_of_birth: null, address: null, phone: null })).gaps, ["birthdate", "address", "phone"]);
});

test("census: rows are filtered and sorted by last name", () => {
  const rows = censusRows([
    person({ id: "z", last_name: "Zed" }),
    person({ id: "x", last_name: "Out", calsavers_status: "opted_out" }),
    person({ id: "a", last_name: "Abe" }),
    person({ id: "f", last_name: "Former", status: "inactive" }),
  ]);
  eq(rows.map((r) => r.person.id), ["a", "z"]);
});

test("xlsx: column letters", () => {
  eq([columnLetters(0), columnLetters(19), columnLetters(25), columnLetters(26)], ["A", "T", "Z", "AA"]);
});

test("xlsx: crc32 of a known string", () => {
  eq(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
});

test("xlsx: every cell is a text inline string, and XML is escaped", () => {
  const sheet = workbookFiles({ name: "S", header: ["A"], rows: [["01234"], ["a & <b>"]] })["xl/worksheets/sheet1.xml"];
  ok(sheet.includes('<c r="A2" s="1" t="inlineStr"><is><t xml:space="preserve">01234</t>'), "leading zero kept as text");
  ok(sheet.includes("a &amp; &lt;b&gt;"), "escaped");
});

test("xlsx: the zip starts with a local header and ends with the directory", () => {
  const b = buildXlsx({ name: "S", header: ["A"], rows: [] });
  eq([b[0], b[1], b[2], b[3]], [0x50, 0x4b, 0x03, 0x04]);
  const end = b.length - 22;
  eq([b[end], b[end + 1], b[end + 2], b[end + 3]], [0x50, 0x4b, 0x05, 0x06]);
  eq(b[end + 10], 6, "six files");
});
