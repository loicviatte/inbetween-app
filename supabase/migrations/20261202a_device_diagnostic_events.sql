-- A device can report what a maintenance sweep actually did.
--
-- user_events.event_type is limited to the three UX signals. The tmp/ storage
-- leak stayed invisible for weeks because the fix shipped with no way to see,
-- from here, whether it freed anything on a real phone. Allowing one extra
-- type lets the app write a short, greppable line (the detail goes in
-- screen_name, e.g. 'tmp_purge src=cache scan=9 del=7 freed=4482mb left=0mb').
--
-- Deliberately a single generic 'diagnostic' type rather than one per probe:
-- the constraint keeps meaning something, and the next probe needs no migration.

alter table public.user_events
  drop constraint if exists user_events_event_type_check;

alter table public.user_events
  add constraint user_events_event_type_check
  check (event_type in ('app_open', 'app_close', 'screen_view', 'diagnostic'));
