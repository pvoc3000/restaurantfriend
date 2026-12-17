-- ============================================================================
-- 236 — CALSAVERS ON THE EMPLOYEE (Mark, 2026-12-17)
-- ============================================================================
-- California's state-run retirement savings program. FileMaker kept three
-- fields on the employee — `CalSavers_Account_Status`,
-- `CalSavers_Contribution_Eligible`, `CalSavers_Contribution_Percentage` — and
-- the HR transform dropped them as "vestigial", the same mistake it made with
-- the commuter benefit (033). Measured in `Employees.mer` (export of
-- 2026-08-01): 125 of 445 records carry a value; of the 100 with no end date,
-- 38 have a status and 6 are contributing (5 Auto Enrolled, 1 Registered).
--
-- THREE COLUMNS ON `employees`, not a row in `employee_benefits`: that table
-- is an employer-paid entitlement with an amount, a unit and shops, stamped onto
-- shifts. CalSavers is the employee's own deduction with an enrollment status —
-- none of those columns would mean anything.
--
--   calsavers_status        the program's account status, one of ten. Stored
--                           as a key; `web/src/lib/calsavers.ts` holds the
--                           labels (change both or neither). Null = no record.
--   calsavers_eligible      FileMaker's "Contribution Eligible": deductions
--                           are taken. Not null, false by default — FileMaker's
--                           blank and its "No" mean the same thing to payroll.
--   calsavers_contribution  a FRACTION (0.05 = 5%), as FileMaker stored it and
--                           as every rate in this schema is (`lib/percent`).
--
-- Policies: none new. `employees` is owner/admin for select and update (020),
-- so these columns are HR's like every other on the row.
--
-- Backfill: `migration/backfill-employee-calsavers.mjs`, matched on
-- `legacy_id` = FileMaker's Employee_ID, AFTER this has run.
--
-- APPLIED 2026-12-17 (Claude, at Mark's word), backfill run the same day.
--
-- ORDER: run this BEFORE deploying the web change — the employee record
-- selects these columns. NOT rerunnable (add column fails a second time, which
-- means it already ran).
-- ============================================================================

alter table employees
  add column calsavers_status text,
  add column calsavers_eligible boolean not null default false,
  add column calsavers_contribution numeric(5, 4);

alter table employees add constraint employees_calsavers_status_known
  check (
    calsavers_status is null
    or calsavers_status in (
      'new_hire', 'invited', 'registered', 'auto_enrolled', 'opted_in',
      'opted_out', 'declined', 'not_established', 'failed', 'underage'
    )
  );

alter table employees add constraint employees_calsavers_contribution_fraction
  check (calsavers_contribution is null or (calsavers_contribution >= 0 and calsavers_contribution <= 1));

comment on column employees.calsavers_status is
  'CalSavers account status: new_hire, invited, registered, auto_enrolled, '
  'opted_in, opted_out, declined, not_established, failed, underage. Null means '
  'no CalSavers record. Labels live in web/src/lib/calsavers.ts.';
comment on column employees.calsavers_eligible is
  'CalSavers contributions are taken from this person''s pay.';
comment on column employees.calsavers_contribution is
  'CalSavers contribution rate as a fraction of pay: 0.05 is 5%.';

notify pgrst, 'reload schema';

-- ============================================================================
-- Verify (after running):
--
--   select column_name, data_type, is_nullable, column_default
--     from information_schema.columns
--    where table_name = 'employees' and column_name like 'calsavers%'
--    order by column_name;
--     -- calsavers_contribution | numeric | YES | null
--     -- calsavers_eligible     | boolean | NO  | false
--     -- calsavers_status       | text    | YES | null
--
--   select count(*) from employees where calsavers_status is not null;
--     -- 0 until the backfill runs
-- ============================================================================
