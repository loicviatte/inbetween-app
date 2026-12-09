-- DRAFT — "More focus points" (bonus, levels, coach setting). NOT TO APPLY yet:
-- open questions in the plan (extraction count, the 3-per-style reconcile,
-- "fixed", bonus count in "I choose"). Thresholds live in
-- public.focus_level_config (one row), mirrored in src/config/focusLevels.js.

begin;

-- ─── Config: every threshold in one place ────────────────────────────────────
create table if not exists public.focus_level_config (
  id               boolean primary key default true check (id),
  base_min         int not null default 3,
  base_max         int not null default 6,   -- technical limit; the UI caps at ceiling
  ceiling_default  int not null default 5,
  level_up_streak  int not null default 3,   -- lessons in a row at 100%
  step_down_streak int not null default 2,   -- lessons in a row under step_down_below
  step_down_below  int not null default 50,  -- percent
  manual_bonus     int not null default 2    -- bonus points in "I choose" (open question)
);
insert into public.focus_level_config (id) values (true) on conflict do nothing;
alter table public.focus_level_config enable row level security;
create policy focus_level_config_read on public.focus_level_config for select to authenticated using (true);

-- ─── The coach's setting, per student and style (the coach–student link) ─────
alter table public.coach_requests
  add column if not exists focus_mode text not null default 'auto' check (focus_mode in ('auto', 'manual')),
  add column if not exists focus_ceiling int not null default 5 check (focus_ceiling between 3 and 6),
  add column if not exists focus_manual_count int check (focus_manual_count between 3 and 6),
  add column if not exists focus_level int not null default 3 check (focus_level between 3 and 6),
  add column if not exists full_streak int not null default 0,
  add column if not exists low_streak int not null default 0,
  add column if not exists level_offer text not null default 'none'
    check (level_offer in ('none', 'offered_up', 'declined_up', 'offered_down', 'declined_down'));

-- ─── Focus points: base / bonus / locked ─────────────────────────────────────
alter table public.focus_points drop constraint if exists focus_points_status_check;
alter table public.focus_points add constraint focus_points_status_check
  check (status = any (array['pending_coach', 'active', 'past_candidate', 'past', 'pending_name_confirm', 'locked']));
alter table public.focus_points
  add column if not exists focus_role text check (focus_role in ('base', 'bonus')),
  add column if not exists focus_rank int,            -- the extraction's priority, 1 = first
  add column if not exists unlocked_at timestamptz;

-- ─── One cycle per lesson and dancer ─────────────────────────────────────────
create table if not exists public.focus_cycles (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.users(id) on delete cascade,
  class_input_id   uuid not null references public.class_inputs(id) on delete cascade,
  category         text,
  mode             text not null,          -- the setting used for THIS lesson
  base_count       int not null,
  bonus_available  int not null default 0,
  completed_at     timestamptz,            -- the moment the base reached 100%
  unlocked_at      timestamptz,            -- bonus unlocked (once)
  unlock_seen_at   timestamptz,            -- the animation was played (once, any device)
  final_percent    int,                    -- frozen when the next lesson starts
  created_at       timestamptz not null default now(),
  unique (user_id, class_input_id)
);
alter table public.focus_cycles enable row level security;
create policy focus_cycles_own on public.focus_cycles for select to authenticated
  using (user_id = (select auth.uid()) or is_guardian_of(user_id) or coach_sees_focus(user_id, null, class_input_id));

-- ─── A locked point never reaches the dancer ─────────────────────────────────
-- Restrictive: whatever else lets them read focus_points, a locked row only
-- reaches the coach and the admin. The dancer gets the count from readiness.
drop policy if exists focus_points_locked_hidden on public.focus_points;
create policy focus_points_locked_hidden on public.focus_points
  as restrictive for select to authenticated
  using (
    status <> 'locked'
    or ((select auth.jwt()) ->> 'email') = admin_email()
    or (user_id is distinct from (select auth.uid()) and not is_guardian_of(user_id)
        and coach_sees_focus(user_id, dance, class_input_id))
  );

-- Functions (to write once the questions are settled):
--   start_focus_cycle(p_user, p_class)      — service only, called by yoda-score
--     after it writes a lesson's points: picks the base (first N by focus_rank),
--     locks the rest, freezes the previous cycle's final_percent, updates
--     full_streak / low_streak, sets level_offer. Idempotent (unique row).
--   unlock_bonus_if_complete(p_user, p_class) — trigger after a practice_logs
--     insert: when every base point is drilled N of N since the lesson, sets
--     completed_at, then locked → active + focus_role 'bonus' + unlocked_at.
--     Idempotent (only while unlocked_at is null).
--   mark_bonus_seen(p_cycle)                — the animation played (once).
--   respond_level_offer(p_category, p_accept)
--   coach_set_focus_level(p_student, p_category, p_mode, p_ceiling, p_count)
--     — applies from the next lesson (the cycle keeps the mode it started with).
--   get_lesson_readiness: base only in the percent (capped at 100); adds
--     bonus_total, bonus_done, locked_count, plus (bonus unlocked).

rollback; -- DRAFT
