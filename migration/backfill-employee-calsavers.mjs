#!/usr/bin/env node
/**
 * Restaurant Friend — restore CalSavers from FileMaker (migration 236).
 *
 * FileMaker kept `CalSavers_Account_Status`, `CalSavers_Contribution_Eligible`
 * and `CalSavers_Contribution_Percentage` on the employee. The HR transform
 * dropped them as "vestigial" (field-map.md), as it wrongly did the commuter
 * benefit. Measured 2026-12-17: 125 of 445 records carry a value.
 *
 * Reads `Employees.mer` directly, as `backfill-employee-benefits.mjs` does,
 * and matches on `employees.legacy_id` = FileMaker's `Employee_ID`.
 *
 * Run from the migration/ folder, AFTER 236 is applied:
 *     node --env-file=.env backfill-employee-calsavers.mjs           # dry run
 *     node --env-file=.env backfill-employee-calsavers.mjs --apply   # write
 *
 * Idempotent: it writes FileMaker's three values over the three columns, and
 * says how many rows already match. It touches only people with a CalSavers
 * value in FileMaker, so anything entered in the app for anyone else stands.
 * It does not overwrite a CalSavers value entered in the app: a person whose
 * row already holds a status different from FileMaker's is reported and skipped.
 */
import { createClient } from '@supabase/supabase-js';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const HR = resolve(HERE, process.env.MER_DIR ?? '../../FMP Export/HR');
const EMPLOYEES_MER = resolve(HR, 'Employees.mer');
const APPLY = process.argv.includes('--apply');

/** FileMaker's wording → 236's keys. Kept in step with `web/src/lib/calsavers.ts`. */
const STATUS = {
  'New Hire': 'new_hire',
  'Invited': 'invited',
  'Registered': 'registered',
  'Auto Enrolled': 'auto_enrolled',
  'Opted In': 'opted_in',
  'Opted Out': 'opted_out',
  'Declined': 'opted_out', // 237: one way to say no
  'Not Established': 'not_established',
  'Failed': 'failed',
  'Underage': 'underage',
};

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY.');
  console.error('Run with: node --env-file=.env backfill-employee-calsavers.mjs');
  process.exit(1);
}
if (!existsSync(EMPLOYEES_MER)) {
  console.error(`No ${EMPLOYEES_MER} (override the folder with MER_DIR=…)`);
  process.exit(1);
}
const db = createClient(url, key, { auth: { persistSession: false } });

/** FileMaker .mer is CSV with quoted fields and \r line endings. */
function parseCSV(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/* 1. What FileMaker says ---------------------------------------------------- */

const rows = parseCSV(readFileSync(EMPLOYEES_MER, 'utf8')).filter((r) => r.length > 1);
const idx = Object.fromEntries(rows[0].map((h, i) => [h.trim(), i]));
for (const col of ['Employee_ID', 'CalSavers_Account_Status', 'CalSavers_Contribution_Eligible', 'CalSavers_Contribution_Percentage']) {
  if (idx[col] === undefined) {
    console.error(`Employees.mer has no ${col} column — is this a LAYOUT export rather than the full table?`);
    process.exit(1);
  }
}

const wanted = new Map(); // legacy_id → { calsavers_status, calsavers_eligible, calsavers_contribution }
const problems = [];
for (const r of rows.slice(1)) {
  const get = (c) => String(r[idx[c]] ?? '').trim();
  const rawStatus = get('CalSavers_Account_Status');
  const rawEligible = get('CalSavers_Contribution_Eligible');
  const rawPct = get('CalSavers_Contribution_Percentage');
  if (!rawStatus && !rawEligible && !rawPct) continue;

  const legacyId = Number(get('Employee_ID'));
  if (!Number.isInteger(legacyId)) { problems.push(`no Employee_ID on a row with CalSavers data`); continue; }

  let status = null;
  if (rawStatus) {
    status = STATUS[rawStatus];
    if (!status) { problems.push(`Employee_ID ${legacyId}: unknown status "${rawStatus}"`); continue; }
  }
  if (rawEligible && rawEligible !== 'Yes' && rawEligible !== 'No') {
    problems.push(`Employee_ID ${legacyId}: unknown eligible "${rawEligible}"`); continue;
  }
  let contribution = null;
  if (rawPct) {
    contribution = Number(rawPct);
    if (!Number.isFinite(contribution) || contribution < 0 || contribution > 1) {
      problems.push(`Employee_ID ${legacyId}: contribution "${rawPct}" is not a fraction`); continue;
    }
  }
  wanted.set(legacyId, {
    calsavers_status: status,
    calsavers_eligible: rawEligible === 'Yes',
    calsavers_contribution: contribution,
  });
}

console.log(`=== FileMaker ===`);
console.log(`${rows.length - 1} employee records, ${wanted.size} with CalSavers data`);
if (problems.length) {
  console.error(`\n${problems.length} rows refused — nothing written:`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}

/* 2. Who they are in the app ------------------------------------------------ */

const people = [];
for (let from = 0; ; from += 1000) {
  const { data, error } = await db
    .from('employees')
    .select('id, legacy_id, calsavers_status, calsavers_eligible, calsavers_contribution')
    .not('legacy_id', 'is', null)
    .range(from, from + 999);
  if (error) {
    console.error(error.message);
    if (/calsavers/.test(error.message)) console.error('Migration 236 has not been applied yet.');
    process.exit(1);
  }
  people.push(...data);
  if (data.length < 1000) break;
}
const byLegacy = new Map(people.map((p) => [Number(p.legacy_id), p]));

const writes = [];
let same = 0;
const unmatched = [];
const conflicts = [];
for (const [legacyId, w] of wanted) {
  const p = byLegacy.get(legacyId);
  if (!p) { unmatched.push(legacyId); continue; }
  const have = {
    calsavers_status: p.calsavers_status,
    calsavers_eligible: p.calsavers_eligible,
    calsavers_contribution: p.calsavers_contribution === null ? null : Number(p.calsavers_contribution),
  };
  if (have.calsavers_status === w.calsavers_status
    && have.calsavers_eligible === w.calsavers_eligible
    && have.calsavers_contribution === w.calsavers_contribution) { same++; continue; }
  if (have.calsavers_status !== null && have.calsavers_status !== w.calsavers_status) {
    conflicts.push(`Employee_ID ${legacyId}: app says ${have.calsavers_status}, FileMaker says ${w.calsavers_status}`);
    continue;
  }
  writes.push({ id: p.id, legacyId, ...w });
}

const tally = {};
for (const w of writes) tally[w.calsavers_status ?? '(no status)'] = (tally[w.calsavers_status ?? '(no status)'] ?? 0) + 1;

console.log(`\n=== Plan ===`);
console.log(`to write:        ${writes.length}`, tally);
console.log(`already match:   ${same}`);
console.log(`eligible (Yes):  ${writes.filter((w) => w.calsavers_eligible).length} of those written`);
console.log(`not in the app:  ${unmatched.length}${unmatched.length ? ` (Employee_ID ${unmatched.join(', ')})` : ''}`);
console.log(`kept, edited in the app: ${conflicts.length}`);
for (const c of conflicts) console.log(`  ${c}`);

if (!APPLY) {
  console.log('\nDry run. Re-run with --apply to write.');
  process.exit(0);
}

/* 3. Write ------------------------------------------------------------------ */

let done = 0;
for (const w of writes) {
  const { error } = await db
    .from('employees')
    .update({
      calsavers_status: w.calsavers_status,
      calsavers_eligible: w.calsavers_eligible,
      calsavers_contribution: w.calsavers_contribution,
    })
    .eq('id', w.id);
  if (error) {
    console.error(`Employee_ID ${w.legacyId}: ${error.message}`);
    console.error(`${done} written before the failure; re-running is safe.`);
    process.exit(1);
  }
  done++;
}
console.log(`\nWrote ${done}.`);
