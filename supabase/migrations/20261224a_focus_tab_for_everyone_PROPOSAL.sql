-- ════════════════════════════════════════════════════════════════════════════
-- PROPOSAL — NOT APPLIED. The Focus points tab for every coach, new ones
-- included (Loïc validated it on David Yates' account, 2026-12-24).
--
-- Order: publish the OTA with "lessons_waiting" in the app first, then apply.
-- To go back to the list of coaches: run the "ROLLBACK" block at the bottom.
-- ════════════════════════════════════════════════════════════════════════════

begin;

-- ─── 1. "Focus points coming soon" for the dancer ───────────────────────────
-- A dancer no longer reads points that were not sent, so the app cannot see
-- by itself that a lesson is still with the coach. This says which lessons
-- are, and nothing else: no name, no count.
-- A group class already sent to the others is not waiting for an absent student.
create or replace function public.lessons_waiting(p_ids uuid[])
returns setof uuid language sql stable security definer
set search_path = public, pg_temp as $$
  select f.class_input_id from focus_points f
   where f.class_input_id = any (p_ids) and f.status = 'pending_coach'
     and f.is_deleted is not true and f.is_other is not true
     and class_is_open(f.class_input_id)
     and (f.user_id = auth.uid() or is_guardian_of(f.user_id))
     and not (f.group_fp and exists (
           select 1 from focus_points s
            where s.class_input_id = f.class_input_id and s.shared_group_id = f.shared_group_id and s.sent_at is not null))
  union
  select f.class_input_id from couple_focus_points f join couples c on c.id = f.couple_id
   where f.class_input_id = any (p_ids) and f.status = 'pending_coach'
     and f.is_deleted is not true and f.is_other is not true and c.guest_id is null
     and class_is_open(f.class_input_id)
     and (auth.uid() in (c.user_a_id, c.user_b_id) or is_guardian_of(c.user_a_id) or is_guardian_of(c.user_b_id));
$$;
revoke all on function public.lessons_waiting(uuid[]) from public, anon;
grant execute on function public.lessons_waiting(uuid[]) to authenticated;

-- ─── 2. Every lesson given by a coach ───────────────────────────────────────
create or replace function public.focus_tab_on(p_class uuid)
returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select exists (
    select 1 from class_inputs ci join users u on u.id in (ci.user_id, ci.reviewer_coach_id)
     where ci.id = p_class and u.role = 'coach'
  );
$$;

create or replace function public.my_focus_tab()
returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select exists (select 1 from users where id = auth.uid() and role = 'coach');
$$;

commit;

-- ROLLBACK (only the coaches of focus_tab_coaches again):
-- create or replace function public.focus_tab_on(p_class uuid) returns boolean
--   language sql stable security definer set search_path = public, pg_temp as $$
--   select exists (select 1 from class_inputs ci join focus_tab_coaches t
--     on t.coach_id in (ci.user_id, ci.reviewer_coach_id) where ci.id = p_class); $$;
-- create or replace function public.my_focus_tab() returns boolean
--   language sql stable security definer set search_path = public, pg_temp as $$
--   select exists (select 1 from focus_tab_coaches where coach_id = auth.uid()); $$;
