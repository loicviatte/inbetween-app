-- "More focus points": base points per lesson, bonus unlocked at 100%, the
-- coach's setting, levels that move with the dancer.
--
-- Decided with the product owner (2026-12-09):
--   · Base points per lesson: 3 minimum, 5 maximum. Coach setting per student:
--     Automatic (a ceiling, "Up to N"; the app starts at 3 and moves up) or
--     I choose (a fixed number). A change applies from the next lesson.
--   · Bonus: the lesson's other focus points, in the extraction's order. They
--     are written in full (cue, context, drill) only when the dancer is ONE
--     session away from finishing the base — never for nothing (cost). They
--     unlock together when the last base point is drilled N of N.
--     Automatic: ceiling − base. I choose: always 2. None hidden → no bonus.
--   · The percent counts the base only, capped at 100; with bonus it reads 100+.
--   · Up (Automatic only): after 3 lessons in a row at 90% or more, the app
--     offers one more base point (up to the ceiling). Refused → offered again
--     only after a new full series.
--   · Down (Automatic only): no offer. After 3 lessons in a row where at least
--     one base point was never drilled, the level drops by one (never under 3).
--     The dancer sees a small pop-up once, at the next app open, explaining it
--     (level_offer 'stepped_down', cleared by respond_level_offer).
--   · No "fixed" by the coach (not in the app).
--   · Lessons already in the database don't change (no retroactive bonus).
--   · Solo lessons only (private / group); couple points are another spec.
-- Every threshold: public.focus_level_config (mirrored in src/config/focusLevels.js).

begin;

-- ─── Config ──────────────────────────────────────────────────────────────────
create table if not exists public.focus_level_config (
  id               boolean primary key default true check (id),
  base_min         int not null default 3,
  base_max         int not null default 5,
  ceiling_default  int not null default 5,
  level_up_streak  int not null default 3,   -- lessons in a row …
  level_up_percent int not null default 90,  -- … at this percent or more
  step_down_streak int not null default 3,   -- lessons in a row with a base point never drilled
  manual_bonus     int not null default 2,   -- bonus points in "I choose"
  prepare_at_left  int not null default 1    -- sessions left when the bonus is written in full
);
insert into public.focus_level_config (id) values (true) on conflict do nothing;
alter table public.focus_level_config enable row level security;
drop policy if exists focus_level_config_read on public.focus_level_config;
create policy focus_level_config_read on public.focus_level_config for select to authenticated using (true);

-- ─── The coach's setting, per student and style ──────────────────────────────
alter table public.coach_requests
  add column if not exists focus_mode text not null default 'auto' check (focus_mode in ('auto', 'manual')),
  add column if not exists focus_ceiling int not null default 5 check (focus_ceiling between 3 and 5),
  add column if not exists focus_manual_count int check (focus_manual_count between 3 and 5),
  add column if not exists focus_level int not null default 3 check (focus_level between 3 and 5),
  add column if not exists full_streak int not null default 0,
  add column if not exists low_streak int not null default 0,
  -- none | offered_up | declined_up | stepped_down (a one-time note for the dancer)
  add column if not exists level_offer text not null default 'none'
    check (level_offer in ('none', 'offered_up', 'declined_up', 'stepped_down'));

-- ─── Focus points: base / bonus, locked until unlocked ───────────────────────
alter table public.focus_points drop constraint if exists focus_points_status_check;
alter table public.focus_points add constraint focus_points_status_check
  check (status = any (array['pending_coach', 'active', 'past_candidate', 'past', 'pending_name_confirm', 'locked']));
alter table public.focus_points
  add column if not exists focus_role text check (focus_role in ('base', 'bonus')),
  add column if not exists focus_rank int,           -- the extraction's order, 1 = first
  add column if not exists unlocked_at timestamptz;

-- ─── One cycle per lesson and dancer ─────────────────────────────────────────
create table if not exists public.focus_cycles (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references public.users(id) on delete cascade,
  class_input_id     uuid not null references public.class_inputs(id) on delete cascade,
  coach_request_id   uuid references public.coach_requests(id) on delete set null,
  category           text,
  mode               text not null,                -- the setting used for THIS lesson
  base_count         int not null,
  bonus_count        int not null default 0,       -- how many will unlock (0 = no bonus)
  bonus_prepared_at  timestamptz,                  -- bonus written in full
  completed_at       timestamptz,                  -- the base reached 100%
  unlocked_at        timestamptz,                  -- bonus unlocked (once)
  unlock_seen_at     timestamptz,                  -- the animation was played (once, any device)
  final_percent      int,                          -- frozen when the next lesson starts
  all_drilled        boolean,                      -- every base point drilled at least once
  created_at         timestamptz not null default now(),
  unique (user_id, class_input_id)
);
create index if not exists focus_cycles_user_recent on public.focus_cycles (user_id, created_at desc);
alter table public.focus_cycles enable row level security;
drop policy if exists focus_cycles_read on public.focus_cycles;
create policy focus_cycles_read on public.focus_cycles for select to authenticated
  using (user_id = (select auth.uid()) or is_guardian_of(user_id)
         or coach_sees_focus(user_id, null, class_input_id)
         or ((select auth.jwt()) ->> 'email') = admin_email());

-- ─── A locked point never reaches the dancer ─────────────────────────────────
drop policy if exists focus_points_locked_hidden on public.focus_points;
create policy focus_points_locked_hidden on public.focus_points
  as restrictive for select to authenticated
  using (
    status <> 'locked'
    or ((select auth.jwt()) ->> 'email') = admin_email()
    or (user_id is distinct from (select auth.uid())
        and not is_guardian_of(user_id)
        and coach_sees_focus(user_id, dance, class_input_id))
  );

-- ─── Progress of a cycle (base only) ─────────────────────────────────────────
create or replace function public.focus_cycle_progress(p_cycle uuid)
returns table (target_sum int, done_sum int, sessions_left int, percent int, all_drilled boolean)
language sql stable security definer
set search_path = public, pg_temp
as $$
  with cy as (select fc.*, ci.created_at as lesson_at from focus_cycles fc join class_inputs ci on ci.id = fc.class_input_id where fc.id = p_cycle),
  base as (
    select f.id, coalesce(f.train_target, case when f.tier = 'critical' then 3 else 2 end) as target,
           (select count(*) from practice_logs pl, cy
             where pl.focus_point_id = f.id and pl.completed_at is not null and pl.completed_at >= cy.lesson_at)::int as done
      from focus_points f, cy
     where f.class_input_id = cy.class_input_id and f.user_id = cy.user_id
       and f.focus_role = 'base' and f.is_deleted is not true and f.status <> 'past'
  )
  select coalesce(sum(target), 0)::int,
         coalesce(sum(least(done, target)), 0)::int,
         greatest(0, coalesce(sum(target), 0) - coalesce(sum(least(done, target)), 0))::int,
         case when coalesce(sum(target), 0) = 0 then 0
              else least(100, round(100.0 * sum(least(done, target)) / sum(target)))::int end,
         coalesce(bool_and(done > 0), false)
    from base;
$$;

-- ─── A new lesson starts a cycle (service only: yoda-score) ──────────────────
-- Picks the base, freezes the previous cycle and moves the level. Idempotent.
create or replace function public.start_focus_cycle(p_user uuid, p_class uuid, p_category text default null)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  cfg focus_level_config;
  cr coach_requests;
  prev focus_cycles;
  pp record;
  v_coach uuid;
  v_base int;
  v_bonus int;
  v_others int;
  v_id uuid;
begin
  select id into v_id from focus_cycles where user_id = p_user and class_input_id = p_class;
  if v_id is not null then return v_id; end if;

  select * into cfg from focus_level_config limit 1;
  select user_id into v_coach from class_inputs where id = p_class;
  select * into cr from coach_requests
   where student_id = p_user and coach_id = v_coach and status = 'accepted'
     and (p_category is null or category is null or category::text = p_category)
   order by (category::text = p_category) desc nulls last limit 1;

  -- The previous cycle in this style: freeze it and move the level.
  select * into prev from focus_cycles
   where user_id = p_user and (p_category is null or category is not distinct from p_category)
   order by created_at desc limit 1;
  if prev.id is not null and prev.final_percent is null then
    select * into pp from focus_cycle_progress(prev.id);
    update focus_cycles set final_percent = pp.percent, all_drilled = pp.all_drilled where id = prev.id;
    if cr.id is not null and cr.focus_mode = 'auto' then
      update coach_requests c set
        full_streak = case when pp.percent >= cfg.level_up_percent then c.full_streak + 1 else 0 end,
        low_streak  = case when pp.all_drilled then 0 else c.low_streak + 1 end
       where c.id = cr.id
       returning * into cr;
      -- Down: silently, one step, never under the minimum.
      if cr.low_streak >= cfg.step_down_streak and cr.focus_level > cfg.base_min then
        update coach_requests set focus_level = focus_level - 1, low_streak = 0, full_streak = 0, level_offer = 'stepped_down'
         where id = cr.id returning * into cr;
      -- Up: an offer, never above the ceiling; a refusal waits for a new full series.
      elsif cr.full_streak >= cfg.level_up_streak and cr.focus_level < least(cr.focus_ceiling, cfg.base_max)
            and cr.level_offer <> 'offered_up' then
        update coach_requests set level_offer = 'offered_up', full_streak = 0 where id = cr.id returning * into cr;
      end if;
    end if;
  end if;

  -- The base for this lesson (the setting as it is NOW; changes wait for this point).
  if cr.id is null then
    v_base := cfg.base_min;
  elsif cr.focus_mode = 'manual' then
    v_base := greatest(cfg.base_min, least(cfg.base_max, coalesce(cr.focus_manual_count, cfg.base_min)));
  else
    v_base := greatest(cfg.base_min, least(cfg.base_max, cr.focus_level, cr.focus_ceiling));
  end if;

  -- The lesson's own points: base by rank; anything past the base waits as a bonus candidate.
  with ranked as (
    select f.id, row_number() over (order by coalesce(f.focus_rank, 99),
             case f.tier when 'critical' then 0 when 'important' then 1 else 2 end, f.created_at) as rn
      from focus_points f
     where f.user_id = p_user and f.class_input_id = p_class
       and f.is_other = false and f.is_deleted is not true and coalesce(f.group_fp, false) = false
  )
  update focus_points f set focus_role = 'base' from ranked r where r.id = f.id and r.rn <= v_base;

  select count(*) into v_others from focus_points f
   where f.user_id = p_user and f.class_input_id = p_class and f.is_other = true and f.is_deleted is not true;
  v_bonus := case when cr.id is not null and cr.focus_mode = 'manual' then cfg.manual_bonus
                  else greatest(0, coalesce(cr.focus_ceiling, cfg.ceiling_default) - v_base) end;
  v_bonus := least(v_bonus, v_others);

  insert into focus_cycles (user_id, class_input_id, coach_request_id, category, mode, base_count, bonus_count)
  values (p_user, p_class, cr.id, p_category, coalesce(cr.focus_mode, 'auto'), v_base, v_bonus)
  on conflict (user_id, class_input_id) do nothing
  returning id into v_id;
  return v_id;
end; $$;

-- ─── Unlock the bonus when the base is done (idempotent) ─────────────────────
-- Runs after every practice log; the bonus must be written in full first
-- (yoda-score prepares it one session before the end and calls this again).
create or replace function public.unlock_bonus_if_complete(p_cycle uuid)
returns boolean
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  cy focus_cycles;
  pp record;
begin
  select * into cy from focus_cycles where id = p_cycle for update;
  if not found or cy.unlocked_at is not null then return false; end if;
  select * into pp from focus_cycle_progress(cy.id);
  if pp.target_sum = 0 or pp.done_sum < pp.target_sum then return false; end if;
  if cy.completed_at is null then
    update focus_cycles set completed_at = now() where id = cy.id;
  end if;
  if cy.bonus_count = 0 or cy.bonus_prepared_at is null then return false; end if;
  update focus_points set status = 'active', unlocked_at = now()
   where user_id = cy.user_id and class_input_id = cy.class_input_id
     and focus_role = 'bonus' and status = 'locked';
  update focus_cycles set unlocked_at = now() where id = cy.id;
  return true;
end; $$;

create or replace function public.practice_log_unlocks_bonus()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_cycle uuid;
begin
  select fc.id into v_cycle
    from focus_points f join focus_cycles fc on fc.class_input_id = f.class_input_id and fc.user_id = f.user_id
   where f.id = new.focus_point_id and f.focus_role = 'base'
   order by fc.created_at desc limit 1;
  if v_cycle is not null and new.completed_at is not null then
    perform unlock_bonus_if_complete(v_cycle);
  end if;
  return new;
exception when others then
  return new; -- never block saving a practice session
end; $$;
drop trigger if exists practice_log_unlocks_bonus on public.practice_logs;
create trigger practice_log_unlocks_bonus after insert or update of completed_at on public.practice_logs
  for each row execute function public.practice_log_unlocks_bonus();

-- ─── The dancer's side ───────────────────────────────────────────────────────
create or replace function public.mark_bonus_seen(p_cycle uuid)
returns void
language sql security definer
set search_path = public, pg_temp
as $$
  update focus_cycles set unlock_seen_at = coalesce(unlock_seen_at, now())
   where id = p_cycle and user_id = (select auth.uid()) and unlocked_at is not null;
$$;

-- The level-up offer: accept → one more base point from the next lesson.
create or replace function public.respond_level_offer(p_request uuid, p_accept boolean)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare cfg focus_level_config; cr coach_requests;
begin
  select * into cfg from focus_level_config limit 1;
  select * into cr from coach_requests where id = p_request and student_id = (select auth.uid()) for update;
  if not found then raise exception 'not yours' using errcode = '42501'; end if;
  if cr.level_offer = 'stepped_down' then
    update coach_requests set level_offer = 'none' where id = cr.id; return;
  end if;
  if cr.level_offer <> 'offered_up' then return; end if;
  if p_accept then
    update coach_requests set focus_level = least(focus_level + 1, focus_ceiling, cfg.base_max), level_offer = 'none' where id = cr.id;
  else
    update coach_requests set level_offer = 'declined_up' where id = cr.id;
  end if;
end; $$;

-- ─── The coach's setting (applies from the next lesson) ──────────────────────
create or replace function public.coach_set_focus_level(p_student uuid, p_category text, p_mode text, p_ceiling int, p_count int)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare cfg focus_level_config;
begin
  select * into cfg from focus_level_config limit 1;
  if p_mode not in ('auto', 'manual') then raise exception 'mode must be auto or manual'; end if;
  update coach_requests c set
    focus_mode = p_mode,
    focus_ceiling = case when p_mode = 'auto' then greatest(cfg.base_min, least(cfg.base_max, p_ceiling)) else c.focus_ceiling end,
    focus_manual_count = case when p_mode = 'manual' then greatest(cfg.base_min, least(cfg.base_max, p_count)) else null end,
    -- A lower ceiling brings the level down with it (next lesson), without a message.
    focus_level = case when p_mode = 'auto' then least(c.focus_level, greatest(cfg.base_min, least(cfg.base_max, p_ceiling))) else c.focus_level end,
    level_offer = case when p_mode = 'manual' then 'none' else c.level_offer end
   where c.coach_id = (select auth.uid()) and c.student_id = p_student and c.status = 'accepted'
     and (p_category is null or c.category is null or c.category::text = p_category);
  if not found then raise exception 'not your student' using errcode = '42501'; end if;
end; $$;

revoke all on function public.focus_cycle_progress(uuid) from public, anon;
revoke all on function public.start_focus_cycle(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.unlock_bonus_if_complete(uuid) from public, anon, authenticated;
revoke all on function public.mark_bonus_seen(uuid) from public, anon;
revoke all on function public.respond_level_offer(uuid, boolean) from public, anon;
revoke all on function public.coach_set_focus_level(uuid, text, text, int, int) from public, anon;
grant execute on function public.focus_cycle_progress(uuid) to authenticated;
grant execute on function public.mark_bonus_seen(uuid) to authenticated;
grant execute on function public.respond_level_offer(uuid, boolean) to authenticated;
grant execute on function public.coach_set_focus_level(uuid, text, text, int, int) to authenticated;

commit;

-- NOT IN THIS FILE (code, after validation):
--   · get_lesson_readiness: base points only (focus_role = 'base' when the
--     lesson has a cycle; every point for older lessons, as today), plus
--     bonus_total, bonus_done, locked_count, plus, cycle id, level_offer.
--   · yoda-extract: ask for the student's base count (from their setting) as
--     full points, keep the rest short, keep their order (focus_rank).
--   · yoda-score: start_focus_cycle after writing a lesson; on a practice log,
--     when one session is left, write the bonus candidates in full from the
--     transcript (AI), mark them locked + bonus, set bonus_prepared_at, then
--     unlock_bonus_if_complete. The 3-active-per-style reconcile follows the
--     cycle's base count.
