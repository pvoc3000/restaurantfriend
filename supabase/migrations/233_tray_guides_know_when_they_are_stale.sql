-- ============================================================================
-- 233 — THE APP KNOWS WHEN A NIGHT'S TRAY GUIDES ARE OUT OF DATE (Mark, 2026-12-10)
-- ============================================================================
-- SO-10305 was paid at 5:38 PM on Dec 9, after DF02's 5:04 packet. Its
-- schedule and kitchen order were printed at 7:51, but the tray guides on the
-- wall were the 5:04 ones, without its 26 donuts, and nothing said so. Mark:
-- "the app should be able to know this and recommend to the user they need to
-- also reprint the production packet."
--
-- Since 2026-12-10 the tray guides print only for a COMPLETE night (every
-- schedule a kitchen makes on a date), so "when were this night's guides
-- printed" is a fact worth keeping. Two columns and a trigger:
--
--   guides_printed_at/_by  stamped on EVERY schedule of a night when its tray
--                          guides print. The night's guides date from the
--                          latest of them.
--   lines_changed_at       bumped whenever a line the tray guides read is
--                          added, removed, or has its item, tray or par
--                          changed. Counting (made, leftover, rescued,
--                          sold out), costing and notes do NOT bump it: none
--                          of them is on a guide.
--
-- A night's guides are STALE when any of its schedules has
-- lines_changed_at later than the night's latest guides_printed_at. That
-- covers a late special order (a new schedule's lines are inserted after),
-- Regenerate, Add Item and a par edit, with one rule. The app reads it in
-- `lib/productionPacket.ts` (`staleGuides`).
--
-- Both start NULL on every existing schedule, which reads as "never printed
-- as a night" and "no change recorded", so no old night warns.
--
-- `mark_schedules_printed` replaces the per-schedule loop over 044's
-- `mark_schedule_printed` with one call and ONE now(), so every schedule of a
-- night carries exactly the same guides stamp. 044's function stays, so a page
-- still open on the old code keeps working until it reloads.
--
-- THE TRIGGER IS SECURITY DEFINER because `production_schedules`' UPDATE
-- policy is purchaser+, and a supervisor's Add Item or a staff member's
-- schedule-generating path must still bump it. It writes one column and
-- nothing else.
--
-- APPLIED 2026-12-10 (dry run first, rolled back; then applied via the CLI).
--
-- Order: APPLY BEFORE THE WEB CHANGE ships — the print dialog reads these
-- columns and calls the new function. Wrap in begin/commit. RERUNNABLE.
-- THE SQL STARTS ON THE LINE AFTER THIS ONE.
-- ============================================================================
begin;

alter table public.production_schedules
  add column if not exists guides_printed_at timestamptz,
  add column if not exists guides_printed_by uuid references auth.users(id),
  add column if not exists lines_changed_at  timestamptz;

-- ----------------------------------------------------------------------------
-- 1. lines_changed_at — bumped from the lines
-- ----------------------------------------------------------------------------
create or replace function public.touch_schedule_lines_changed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- A schedule deleted with its lines matches no row here, which is the
  -- right answer: there is nothing left to mark.
  update production_schedules
     set lines_changed_at = now()
   where id = coalesce(new.schedule_id, old.schedule_id);
  if tg_op = 'UPDATE' and new.schedule_id is distinct from old.schedule_id then
    update production_schedules set lines_changed_at = now() where id = old.schedule_id;
  end if;
  return null;
end;
$$;

revoke all on function public.touch_schedule_lines_changed() from public;
revoke all on function public.touch_schedule_lines_changed() from anon;

drop trigger if exists trg_production_schedule_items_lines_changed on public.production_schedule_items;
create trigger trg_production_schedule_items_lines_changed
  after insert or delete or update of
    schedule_id, item_id, item_name, item_type, subtype, finish, size,
    tally_box_size, tray_capacity, tray_number, tray_band, par, sort
  on public.production_schedule_items
  for each row execute function public.touch_schedule_lines_changed();

-- ----------------------------------------------------------------------------
-- 2. mark_schedules_printed — one call, one now()
-- ----------------------------------------------------------------------------
-- p_printed: the schedules whose paper came out (their premade sheet, or a
--            tray guide they are summed into) — printed_at/_by, as 044.
-- p_guides:  the schedules of the COMPLETE nights whose tray guides printed —
--            guides_printed_at/_by.
create or replace function public.mark_schedules_printed(
  p_printed uuid[],
  p_guides  uuid[] default '{}'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_orgs uuid[];
begin
  select array_agg(distinct s.org_id) into v_orgs
    from production_schedules s
   where s.id = any(coalesce(p_printed, '{}') || coalesce(p_guides, '{}'));

  if v_orgs is null then
    return;
  end if;

  if exists (select 1 from unnest(v_orgs) o where o not in (select user_org_ids())) then
    raise exception 'Not your organisation';
  end if;

  if exists (
    select 1 from unnest(v_orgs) o
     where not user_has_role(o, array['owner', 'admin', 'purchaser', 'supervisor'])
  ) then
    raise exception 'insufficient role to mark a schedule printed';
  end if;

  update production_schedules
     set printed_at = now(),
         printed_by = auth.uid()
   where id = any(coalesce(p_printed, '{}'));

  update production_schedules
     set guides_printed_at = now(),
         guides_printed_by = auth.uid()
   where id = any(coalesce(p_guides, '{}'));
end;
$$;

revoke all on function public.mark_schedules_printed(uuid[], uuid[]) from public;
revoke all on function public.mark_schedules_printed(uuid[], uuid[]) from anon;
grant execute on function public.mark_schedules_printed(uuid[], uuid[]) to authenticated;

commit;
