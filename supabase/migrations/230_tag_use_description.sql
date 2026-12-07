-- ============================================================================
-- 230 — A TAG REMEMBERS WHETHER ITS DESCRIPTION REPLACES THE ART'S
-- ============================================================================
-- Mark, 2026-12-07: make Replace Description "a per-tag checkbox, and have the
-- preview screen show it". Until now it was a checkbox on the /tags print bar,
-- off by default, applying to every selected tag for that one print run. It
-- becomes a fact about the tag: `use_description`, ticked on the record, read
-- by the record's preview and by every sheet the tag prints on.
--
-- Off for every existing tag, which is what printing did by default.
-- No policy changes: 095's update policy already covers every column.
--
-- Wrap in begin/commit. RERUNNABLE.
-- ============================================================================

alter table display_tags
  add column if not exists use_description boolean not null default false;
