-- ============================================================================
-- 237 — CALSAVERS HAS ONE WAY TO SAY NO (Mark, 2026-12-17)
-- ============================================================================
-- Mark: "I notice there are a lot of preset ways to say an employee opted out.
-- We should probably settle on one and use it for everyone."
--
-- Of 236's ten statuses, only Opted Out and Declined say the same thing; the
-- rest are steps (New Hire → Invited → Registered / Auto Enrolled / Opted In)
-- or problems someone has to follow up (Not Established, Failed), or an
-- exemption (Underage). Opted Out is CalSavers' own word, so Declined folds into
-- it: 6 people, 4 of them active. The six rows (id, legacy_id, the three
-- columns) were saved first to
-- `FMP Export/backup-236-calsavers-declined-2026-12-17.json`.
--
-- The web change drops Declined from `lib/calsavers.ts` and maps FileMaker's
-- "Declined" to opted_out in `backfill-employee-calsavers.mjs`, so a re-run of
-- the backfill cannot bring it back.
--
-- Rerunnable: the update finds nothing the second time, and the constraint is
-- dropped by name before it is made again.
-- ============================================================================

update employees set calsavers_status = 'opted_out' where calsavers_status = 'declined';

alter table employees drop constraint employees_calsavers_status_known;
alter table employees add constraint employees_calsavers_status_known
  check (
    calsavers_status is null
    or calsavers_status in (
      'new_hire', 'invited', 'registered', 'auto_enrolled', 'opted_in',
      'opted_out', 'not_established', 'failed', 'underage'
    )
  );

comment on column employees.calsavers_status is
  'CalSavers account status: new_hire, invited, registered, auto_enrolled, '
  'opted_in, opted_out, not_established, failed, underage. Null means no '
  'CalSavers record. Labels live in web/src/lib/calsavers.ts.';

-- ============================================================================
-- Verify (after running):
--
--   select count(*) from employees where calsavers_status = 'declined';  -- 0
--   select count(*) from employees where calsavers_status = 'opted_out'; -- 38
--
-- APPLIED 2026-12-17 (Claude, at Mark's word). Measured after: 0 declined, the
-- six backed-up ids all opted_out, and 43 opted_out rather than 38 — statuses
-- had been edited in the app between the backfill and this (new_hire, failed
-- and not_established no longer match FileMaker's counts either), so 38 was a
-- FileMaker number, not a live one.
-- ============================================================================
