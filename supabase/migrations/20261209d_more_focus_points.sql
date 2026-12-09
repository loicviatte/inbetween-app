-- "More focus points": base points per lesson, bonus unlocked at 100%, the
-- coach's setting, levels that move with the dancer.
--
-- Decided with the product owner (2026-12-09):
--   · Base points per lesson: 3 minimum, 5 maximum. Coach setting per student:
--     Automatic (a ceiling, "Up to N"; the app starts at 3 and moves up) or
--     I choose (a fixed number). A change applies from the next lesson.
--   · Bonus: the lesson's other focus points, in the extraction's order (main
--     points past the base count come first). They are written in full (cue,
--     context, drill) only when the dancer is ONE session away from finishing
--     the base — never for nothing (cost). They unlock together when the last
--     base point is drilled N of N.
--     Automatic: ceiling − base. I choose: always 2. None hidden → no bonus.
--   · The percent counts the base only, capped at 100; with bonus unlocked it
--     reads 100+ (only once the base is really at 100).
--   · Up (Automatic only): after 3 lessons in a row at 90% or more, the app
--     offers one more base point (up to the ceiling). Refused → offered again
--     only after a new full series.
--   · Down (Automatic only): no offer. After 3 lessons in a row where at least
--     one base point was never drilled, the level drops by one (never under 3).
--     The dancer sees a small pop-up once, at the next app open, explaining it
--     (level_offer 'stepped_down', cleared by respond_level_offer).
--   · No "fixed" by the coach (not in the app).
--   · Lessons already in the database don't change (no retroactive bonus).
--   · PRIVATE lessons only: yoda-score starts a cycle for a private lesson.
--     Group points (group_fp) and couple points never join a cycle; couple
--     points are another spec.
--   · A lesson's cycle is judged ("frozen") when a LATER lesson (by lesson
--     date) of the same style starts its cycle: its percent over every base
--     point it had, retired ones included, moves the level. A cycle with
--     nothing to drill (target 0) never moves the level. Its bonus (locked or
--     unlocked) is retired then: one lesson's bonus never outlives the next.
--   · focus_level / full_streak / low_streak / level_offer and the coach's
--     setting are only written by the functions below (trigger), never by a
--     direct update from the app.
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

-- Only the functions of this file write these (they run as their owner). The
-- coach's update policy on coach_requests would otherwise let the app set a
-- level, a streak or an offer directly; a dancer's insert starts at defaults.
create or replace function public.guard_focus_level_columns()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.focus_mode := 'auto';
    new.focus_ceiling := 5;
    new.focus_manual_count := null;
    new.focus_level := 3;
    new.full_streak := 0;
    new.low_streak := 0;
    new.level_offer := 'none';
    return new;
  end if;
  if new.focus_mode is distinct from old.focus_mode
     or new.focus_ceiling is distinct from old.focus_ceiling
     or new.focus_manual_count is distinct from old.focus_manual_count
     or new.focus_level is distinct from old.focus_level
     or new.full_streak is distinct from old.full_streak
     or new.low_streak is distinct from old.low_streak
     or new.level_offer is distinct from old.level_offer then
    raise exception 'The focus point setting is changed with coach_set_focus_level / respond_level_offer.'
      using errcode = '42501';
  end if;
  return new;
end; $$;
drop trigger if exists guard_focus_level_columns on public.coach_requests;
create trigger guard_focus_level_columns before insert or update on public.coach_requests
  for each row execute function public.guard_focus_level_columns();

-- ─── Focus points: base / bonus, locked until unlocked ───────────────────────
alter table public.focus_points drop constraint if exists focus_points_status_check;
alter table public.focus_points add constraint focus_points_status_check
  check (status = any (array['pending_coach', 'active', 'past_candidate', 'past', 'pending_name_confirm', 'locked']));
alter table public.focus_points
  add column if not exists focus_role text check (focus_role in ('base', 'bonus')),
  add column if not exists focus_rank int,           -- the extraction's order, 1 = first
  add column if not exists unlocked_at timestamptz;

-- The cycle columns are the server's: the app (dancer or coach, through the
-- focus_points update policies) can't take a point out of the base, re-rank
-- it, fake an unlock, or lock / unlock a point. The functions of this file
-- and yoda-score (service role) run as their owner and are not concerned.
create or replace function public.guard_focus_point_cycle_columns()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status = 'locked' or new.focus_role is not null or new.unlocked_at is not null then
      raise exception 'Bonus and base points are set by the server.' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.focus_role is distinct from old.focus_role
     or new.focus_rank is distinct from old.focus_rank
     or new.unlocked_at is distinct from old.unlocked_at
     or (new.status is distinct from old.status and 'locked' in (old.status, new.status)) then
    raise exception 'Bonus and base points are set by the server.' using errcode = '42501';
  end if;
  return new;
end; $$;
drop trigger if exists guard_focus_point_cycle_columns on public.focus_points;
create trigger guard_focus_point_cycle_columns before insert or update on public.focus_points
  for each row execute function public.guard_focus_point_cycle_columns();

-- ─── One cycle per lesson and dancer ─────────────────────────────────────────
create table if not exists public.focus_cycles (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references public.users(id) on delete cascade,
  class_input_id     uuid not null references public.class_inputs(id) on delete cascade,
  coach_request_id   uuid references public.coach_requests(id) on delete set null,
  category           text,
  mode               text not null,                -- the setting used for THIS lesson
  lesson_at          timestamptz not null,         -- the lesson's date (class_inputs.created_at)
  base_target        int not null,                 -- the base count the setting asked for
  base_count         int not null,                 -- the base actually picked (≤ target)
  bonus_count        int not null default 0,       -- how many will unlock (0 = no bonus)
  bonus_prepared_at  timestamptz,                  -- bonus written in full
  bonus_attempts     int not null default 0,       -- times yoda-score tried to write it
  bonus_failed_at    timestamptz,                  -- gave up writing it: this lesson has no bonus
  completed_at       timestamptz,                  -- the base reached 100%
  unlocked_at        timestamptz,                  -- bonus unlocked (once)
  unlock_seen_at     timestamptz,                  -- the animation was played (once, any device)
  frozen_at          timestamptz,                  -- judged: a later lesson started its cycle
  final_percent      int,                          -- at freezing (null: nothing to drill)
  all_drilled        boolean,                      -- every base point drilled at least once
  created_at         timestamptz not null default now(),
  unique (user_id, class_input_id)
);
create index if not exists focus_cycles_user_recent on public.focus_cycles (user_id, lesson_at desc);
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
-- Internal: no caller check. p_with_retired counts base points retired since
-- (the debrief of the next lesson retires them) — that is how a cycle is
-- judged; the live progress (unlock, the app) leaves them out.
create or replace function public._focus_cycle_progress(p_cycle uuid, p_with_retired boolean default false)
returns table (target_sum int, done_sum int, sessions_left int, percent int, all_drilled boolean)
language sql stable security definer
set search_path = public, pg_temp
as $$
  with cy as (select fc.* from focus_cycles fc where fc.id = p_cycle),
  base as (
    select f.id, coalesce(f.train_target, case when f.tier = 'critical' then 3 else 2 end) as target,
           (select count(*) from practice_logs pl, cy
             where pl.focus_point_id = f.id and pl.student_id = cy.user_id
               and pl.completed_at is not null and pl.completed_at >= cy.lesson_at)::int as done
      from focus_points f, cy
     where f.class_input_id = cy.class_input_id and f.user_id = cy.user_id
       and f.focus_role = 'base' and f.is_deleted is not true
       and (p_with_retired or f.status <> 'past')
  )
  select coalesce(sum(target), 0)::int,
         coalesce(sum(least(done, target)), 0)::int,
         greatest(0, coalesce(sum(target), 0) - coalesce(sum(least(done, target)), 0))::int,
         case when coalesce(sum(target), 0) = 0 then 0
              else least(100, round(100.0 * sum(least(done, target)) / sum(target)))::int end,
         coalesce(bool_and(done > 0), false)
    from base;
$$;

-- The app and yoda-score: the dancer, their guardian, a coach who sees them,
-- the admin, or the service key.
create or replace function public.focus_cycle_progress(p_cycle uuid)
returns table (target_sum int, done_sum int, sessions_left int, percent int, all_drilled boolean)
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1 from focus_cycles fc
     where fc.id = p_cycle
       and (coalesce(auth.role() = 'service_role', false)
            or coalesce(current_setting('role', true), 'none') not in ('authenticated', 'anon')
            or fc.user_id = auth.uid()
            or is_guardian_of(fc.user_id)
            or coach_sees_focus(fc.user_id, null, fc.class_input_id)
            or coalesce((auth.jwt() ->> 'email') = admin_email(), false))
  ) then
    return;
  end if;
  return query select * from _focus_cycle_progress(p_cycle, false);
end; $$;

-- ─── Picking a lesson's base (internal) ──────────────────────────────────────
-- The lesson's own main points by focus_rank (then tier, then age); the first
-- p_target become the base. The ones past it become bonus candidates (title
-- kept, out of the plan: is_other, past) so the dancer's plan is exactly the
-- base. Locked / bonus / retired / guest / group points are never ranked.
-- Runs again on a re-score (yoda-score clears focus_role on the points it
-- re-anchors). Returns how many base points were picked.
create or replace function public._pick_focus_base(p_user uuid, p_class uuid, p_target int)
returns int
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_n int;
begin
  update focus_points set focus_role = null
   where user_id = p_user and class_input_id = p_class and focus_role = 'base';

  with ranked as (
    select f.id, row_number() over (order by coalesce(f.focus_rank, 99),
             case f.tier when 'critical' then 0 when 'important' then 1 else 2 end, f.created_at, f.id) as rn
      from focus_points f
     where f.user_id = p_user and f.class_input_id = p_class
       and f.is_other = false and f.is_deleted is not true and coalesce(f.group_fp, false) = false
       and f.status not in ('past', 'locked') and f.focus_role is null
  )
  update focus_points f set focus_role = 'base' from ranked r where r.id = f.id and r.rn <= p_target;
  get diagnostics v_n = row_count;

  -- Past the base: bonus candidates (the extraction may return more than asked).
  with ranked as (
    select f.id, row_number() over (order by coalesce(f.focus_rank, 99),
             case f.tier when 'critical' then 0 when 'important' then 1 else 2 end, f.created_at, f.id) as rn
      from focus_points f
     where f.user_id = p_user and f.class_input_id = p_class
       and f.is_other = false and f.is_deleted is not true and coalesce(f.group_fp, false) = false
       and f.status not in ('past', 'locked') and f.focus_role is null
  )
  update focus_points f set is_other = true, status = 'past'
    from ranked r where r.id = f.id;

  return v_n;
end; $$;

-- ─── A new lesson starts a cycle (service only: yoda-score) ──────────────────
-- Picks the base, freezes the earlier cycles and moves the level. Idempotent;
-- one at a time per dancer (advisory lock). On a re-score it picks the base
-- again (same target) and changes nothing else. p_base (clamped 3..5), when
-- given, is the base count the extraction was asked for and wins over the
-- setting read here (the two must not disagree).
drop function if exists public.start_focus_cycle(uuid, uuid, text);
create or replace function public.start_focus_cycle(p_user uuid, p_class uuid, p_category text default null, p_base int default null)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  cfg focus_level_config;
  cr coach_requests;
  prev focus_cycles;
  ex focus_cycles;
  pp record;
  v_coach uuid;
  v_lesson_at timestamptz;
  v_base int;
  v_picked int;
  v_bonus int;
  v_others int;
  v_newer boolean;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('start_focus_cycle'), hashtext(p_user::text));

  select user_id, created_at into v_coach, v_lesson_at from class_inputs where id = p_class;
  if v_lesson_at is null then raise exception 'start_focus_cycle: no such lesson' using errcode = 'P0002'; end if;

  -- Re-score: same cycle, base picked again with the same target.
  select * into ex from focus_cycles where user_id = p_user and class_input_id = p_class;
  if ex.id is not null then
    v_picked := _pick_focus_base(p_user, p_class, ex.base_target);
    update focus_cycles set base_count = v_picked where id = ex.id and base_count is distinct from v_picked;
    return ex.id;
  end if;

  select * into cfg from focus_level_config limit 1;
  -- The setting: the style's own request first, then a style-less one; oldest first.
  select * into cr from coach_requests
   where student_id = p_user and coach_id = v_coach and status = 'accepted'
     and (p_category is null or category is null or category::text = p_category)
   order by case when category::text = p_category then 0 when category is null then 1 else 2 end,
            created_at, id
   limit 1;

  -- Earlier lessons of this style still open: judge them, oldest first, and
  -- move the level once per lesson. Their bonus ends here. No style given →
  -- nothing is judged (another style's cycles are not this lesson's business).
  for prev in
    select * from focus_cycles
     where user_id = p_user and frozen_at is null and lesson_at < v_lesson_at
       and p_category is not null and category = p_category
     order by lesson_at, created_at
  loop
    select * into pp from _focus_cycle_progress(prev.id, true);
    update focus_cycles set
      frozen_at = now(),
      final_percent = case when pp.target_sum > 0 then pp.percent end,
      all_drilled = case when pp.target_sum > 0 then pp.all_drilled end,
      bonus_count = case when unlocked_at is null then 0 else bonus_count end
     where id = prev.id;
    update focus_points set status = 'past'
     where user_id = p_user and class_input_id = prev.class_input_id
       and focus_role = 'bonus' and status in ('locked', 'active');

    if pp.target_sum > 0 and cr.id is not null and cr.focus_mode = 'auto' then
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
  end loop;

  -- The base for this lesson (the setting as it is NOW; changes wait for this point).
  if cr.id is null then
    v_base := cfg.base_min;
  elsif cr.focus_mode = 'manual' then
    v_base := greatest(cfg.base_min, least(cfg.base_max, coalesce(cr.focus_manual_count, cfg.base_min)));
  else
    v_base := greatest(cfg.base_min, least(cfg.base_max, cr.focus_level, cr.focus_ceiling));
  end if;
  if p_base is not null then
    v_base := greatest(cfg.base_min, least(cfg.base_max, p_base));
  end if;

  v_picked := _pick_focus_base(p_user, p_class, v_base);

  -- A lesson scored late, older than one already running: it never runs itself
  -- (judged at once, no bonus, the level untouched).
  v_newer := p_category is not null
             and exists (select 1 from focus_cycles
                          where user_id = p_user and lesson_at > v_lesson_at and category = p_category);

  select count(*) into v_others from focus_points f
   where f.user_id = p_user and f.class_input_id = p_class and f.is_other = true
     and f.is_deleted is not true and f.focus_role is null;
  v_bonus := case when cr.id is not null and cr.focus_mode = 'manual' then cfg.manual_bonus
                  else greatest(0, coalesce(cr.focus_ceiling, cfg.ceiling_default) - v_base) end;
  v_bonus := case when v_newer or v_picked = 0 then 0 else least(v_bonus, v_others) end;

  insert into focus_cycles (user_id, class_input_id, coach_request_id, category, mode, lesson_at,
                            base_target, base_count, bonus_count, frozen_at)
  values (p_user, p_class, cr.id, p_category, coalesce(cr.focus_mode, 'auto'), v_lesson_at,
          v_base, v_picked, v_bonus, case when v_newer then now() end)
  on conflict (user_id, class_input_id) do nothing
  returning id into v_id;
  return v_id;
end; $$;

-- ─── Unlock the bonus when the base is done (idempotent) ─────────────────────
-- Runs after every practice log; the bonus must be written in full first
-- (yoda-score prepares it one session before the end and calls this again).
-- A judged (frozen) cycle never unlocks.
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
  if not found or cy.unlocked_at is not null or cy.frozen_at is not null then return false; end if;
  select * into pp from _focus_cycle_progress(cy.id, false);
  if pp.target_sum = 0 or pp.done_sum < pp.target_sum then return false; end if;
  if cy.completed_at is null then
    update focus_cycles set completed_at = now() where id = cy.id;
  end if;
  if cy.bonus_count = 0 or cy.bonus_prepared_at is null or cy.bonus_failed_at is not null then return false; end if;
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
   where f.id = new.focus_point_id and f.focus_role = 'base' and f.user_id = new.student_id
   order by fc.lesson_at desc limit 1;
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
  if p_student is null then raise exception 'student is required'; end if;
  if p_mode is null or p_mode not in ('auto', 'manual') then raise exception 'mode must be auto or manual'; end if;
  if p_mode = 'auto' and p_ceiling is null then raise exception 'Automatic needs a ceiling (3 to 5)'; end if;
  if p_mode = 'manual' and p_count is null then raise exception 'I choose needs a count (3 to 5)'; end if;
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

-- ─── Readiness: base only, plus the bonus and the locked count ───────────────
-- Same output as before for lessons without a cycle; new keys: cycleId,
-- baseCount, bonus[], bonusTotal, bonusDone, bonusCount, lockedCount, plus,
-- unlockedAt, unlockSeen, levelOffer, coachRequestId. With a cycle, focuses[]
-- is the base in the lesson's order (focus_rank); plus is true only at 100%.
CREATE OR REPLACE FUNCTION public.get_lesson_readiness(p_user uuid, p_category text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  latin        text[] := ARRAY['Cha Cha','Samba','Rumba','Paso Doble','Jive'];
  v_uid        uuid := auth.uid();
  v_trainer    boolean := coalesce((auth.jwt() ->> 'email') = public.admin_email(), false);
  -- The service key (edge functions such as yoda-score) bypassed every policy.
  v_service    boolean := coalesce(auth.role() = 'service_role', false);
  v_self       boolean;
  v_guardian   boolean;
  v_coach      boolean;
  v_logs       boolean;
  v_last       record;
  v_focuses    jsonb;
  v_target_sum int := 0;
  v_done_sum   int := 0;
  v_percent    int := 0;
  -- More focus points: the lesson's cycle (base / bonus / locked).
  v_cycle      record;
  v_bonus      jsonb := '[]'::jsonb;
  v_bonus_total int := 0;
  v_bonus_done  int := 0;
  v_locked     int := 0;
  v_offer      text;
  v_request    uuid;
BEGIN
  -- Who may read this dancer's readiness — the focus_points read policy, checked
  -- once instead of on every row (row policies cost ~40x here).
  v_self := v_uid IS NOT NULL AND v_uid = p_user;
  v_guardian := public.is_guardian_of(p_user);
  v_coach := v_uid IS NOT NULL AND (
    EXISTS (SELECT 1 FROM coach_requests cr WHERE cr.coach_id = v_uid AND cr.student_id = p_user AND cr.status = 'accepted')
    OR EXISTS (SELECT 1 FROM users u WHERE u.id = p_user AND (u.latin_coach_id = v_uid OR u.ballroom_coach_id = v_uid))
  );
  IF NOT (v_service OR v_self OR v_guardian OR v_coach OR v_trainer) THEN
    RETURN NULL;
  END IF;
  -- practice_logs' read policy has no trainer branch.
  v_logs := v_service OR v_self OR v_guardian OR v_coach;

  SELECT ci.id, ci.created_at
    INTO v_last
  FROM class_inputs ci
  WHERE ci.id IN (
          SELECT DISTINCT fp.class_input_id
          FROM focus_points fp
          WHERE fp.user_id = p_user
            AND fp.is_other = false
            AND fp.is_deleted IS NOT TRUE
            AND fp.is_archived IS NOT TRUE
            AND fp.status NOT IN ('past', 'locked')
            AND fp.focus_role IS DISTINCT FROM 'bonus'
            AND fp.class_input_id IS NOT NULL
            AND (
              p_category IS NULL
              OR fp.dance IS NULL OR cardinality(fp.dance) = 0
              OR (p_category = 'latin'    AND fp.dance && latin)
              OR (p_category = 'ballroom' AND NOT (fp.dance && latin))
            )
        )
    AND (ci.lesson_type IN ('private', 'couple') OR ci.lesson_type IS NULL)
    AND ci.is_deleted IS NOT TRUE
    -- the focus points' admin-approval policy, and the class read policy
    AND (v_service OR v_trainer OR ci.coach_released_at IS NOT NULL)
    AND (
      v_service
      OR v_trainer
      OR (ci.couple_id IS NOT NULL AND public.is_couple_participant(ci.couple_id))
      OR public.guardian_can_read_class_input(ci.id)
      OR ci.user_id = v_uid
      OR ci.student_id = v_uid
      OR EXISTS (SELECT 1 FROM users u WHERE u.id = ci.user_id AND (u.latin_coach_id = v_uid OR u.ballroom_coach_id = v_uid))
      OR EXISTS (SELECT 1 FROM users u WHERE u.id = v_uid AND (u.latin_coach_id = ci.user_id OR u.ballroom_coach_id = ci.user_id)
                   AND (ci.student_id = v_uid
           OR (ci.student_id IS NULL
               AND ci.couple_id IS NULL
               AND COALESCE(ci.lesson_type, '') <> 'couple')))
      OR ci.user_id IN (SELECT cr.student_id FROM coach_requests cr WHERE cr.coach_id = v_uid AND cr.status = 'accepted')
    )
  ORDER BY ci.created_at DESC
  LIMIT 1;

  IF v_last.id IS NULL THEN
    RETURN NULL;
  END IF;

  -- The lesson's cycle, when it has one (lessons before "More focus points"
  -- have none and read exactly as before).
  SELECT fc.* INTO v_cycle FROM focus_cycles fc
   WHERE fc.user_id = p_user AND fc.class_input_id = v_last.id;

  WITH fps AS (
    SELECT fp.id, fp.name, fp.tier, fp.train_target, fp.focus_rank
    FROM focus_points fp
    WHERE fp.user_id = p_user
      AND fp.class_input_id = v_last.id
      AND fp.is_other = false
      AND fp.is_deleted IS NOT TRUE
      AND fp.is_archived IS NOT TRUE
      AND fp.status NOT IN ('past', 'locked')
      AND (v_cycle.id IS NULL OR fp.focus_role = 'base')
      AND (
        p_category IS NULL
        OR fp.dance IS NULL OR cardinality(fp.dance) = 0
        OR (p_category = 'latin'    AND fp.dance && latin)
        OR (p_category = 'ballroom' AND NOT (fp.dance && latin))
      )
  ),
  counts AS (
    SELECT pl.focus_point_id, count(*) AS done
    FROM practice_logs pl
    WHERE v_logs
      AND pl.student_id = p_user
      AND pl.focus_point_id IN (SELECT id FROM fps)
      AND pl.completed_at IS NOT NULL
      AND pl.completed_at >= v_last.created_at
    GROUP BY pl.focus_point_id
  ),
  rows AS (
    SELECT
      fps.id,
      fps.name,
      fps.tier,
      COALESCE(fps.train_target, CASE WHEN fps.tier = 'critical' THEN 3 ELSE 2 END) AS target,
      LEAST(COALESCE(fps.train_target, CASE WHEN fps.tier = 'critical' THEN 3 ELSE 2 END), COALESCE(c.done, 0)) AS done,
      -- With a cycle the base reads in the lesson's order; before, by tier.
      (CASE WHEN v_cycle.id IS NOT NULL THEN COALESCE(fps.focus_rank, 99) ELSE 0 END) AS rank_order,
      (CASE fps.tier WHEN 'critical' THEN 0 WHEN 'important' THEN 1 WHEN 'supporting' THEN 2 ELSE 99 END) AS tier_order
    FROM fps
    LEFT JOIN counts c ON c.focus_point_id = fps.id
  )
  SELECT
    COALESCE(jsonb_agg(
      jsonb_build_object('focusPointId', id, 'name', name, 'tier', tier, 'target', target, 'done', done)
      ORDER BY rank_order, tier_order, id
    ), '[]'::jsonb),
    COALESCE(sum(target), 0),
    COALESCE(sum(done), 0)
    INTO v_focuses, v_target_sum, v_done_sum
  FROM rows;

  IF v_focuses IS NULL OR jsonb_array_length(v_focuses) = 0 THEN
    RETURN NULL;
  END IF;

  v_percent := CASE WHEN v_target_sum > 0 THEN round((v_done_sum::numeric / v_target_sum) * 100)::int ELSE 0 END;

  -- The bonus (unlocked) and how many still wait, locked (a number only).
  IF v_cycle.id IS NOT NULL THEN
    SELECT
      COALESCE(jsonb_agg(jsonb_build_object('focusPointId', b.id, 'name', b.name, 'target', b.target, 'done', b.done)
               ORDER BY b.rank, b.id), '[]'::jsonb),
      COALESCE(sum(b.target), 0), COALESCE(sum(b.done), 0)
      INTO v_bonus, v_bonus_total, v_bonus_done
      FROM (
        SELECT fp.id, fp.name, COALESCE(fp.focus_rank, 99) AS rank,
               COALESCE(fp.train_target, 2) AS target,
               LEAST(COALESCE(fp.train_target, 2), (
                 SELECT count(*) FROM practice_logs pl
                  WHERE v_logs AND pl.student_id = p_user AND pl.focus_point_id = fp.id
                    AND pl.completed_at IS NOT NULL AND pl.completed_at >= v_last.created_at))::int AS done
          FROM focus_points fp
         WHERE fp.user_id = p_user AND fp.class_input_id = v_last.id
           AND fp.focus_role = 'bonus' AND fp.status = 'active' AND fp.is_deleted IS NOT TRUE
      ) b;
    -- A bonus that could not be written (bonus_failed_at) counts as none.
    v_locked := CASE WHEN v_cycle.unlocked_at IS NULL AND v_cycle.frozen_at IS NULL AND v_cycle.bonus_failed_at IS NULL
                     THEN v_cycle.bonus_count ELSE 0 END;
    IF v_self THEN
      SELECT cr.level_offer, cr.id INTO v_offer, v_request FROM coach_requests cr WHERE cr.id = v_cycle.coach_request_id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'cycleId',          v_cycle.id,
    'baseCount',        v_cycle.base_count,
    'bonus',            v_bonus,
    'bonusTotal',       v_bonus_total,
    'bonusDone',        v_bonus_done,
    'bonusCount',       COALESCE(jsonb_array_length(v_bonus), 0),
    'lockedCount',      v_locked,
    'plus',             (v_percent >= 100 AND v_cycle.unlocked_at IS NOT NULL AND v_cycle.bonus_failed_at IS NULL
                         AND jsonb_array_length(v_bonus) > 0),
    'unlockedAt',       v_cycle.unlocked_at,
    'unlockSeen',       (v_cycle.unlock_seen_at IS NOT NULL),
    'levelOffer',       v_offer,
    'coachRequestId',   v_request,
    'lastClassDate',    v_last.created_at,
    'focuses',          v_focuses,
    'percent',          v_percent,
    'minutesRemaining', GREATEST(0, v_target_sum - v_done_sum) * 7
  );
END;
$function$;

revoke all on function public._focus_cycle_progress(uuid, boolean) from public, anon, authenticated;
revoke all on function public._pick_focus_base(uuid, uuid, int) from public, anon, authenticated;
revoke all on function public.guard_focus_level_columns() from public, anon, authenticated;
revoke all on function public.guard_focus_point_cycle_columns() from public, anon, authenticated;
revoke all on function public.focus_cycle_progress(uuid) from public, anon;
revoke all on function public.start_focus_cycle(uuid, uuid, text, int) from public, anon, authenticated;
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
--   · yoda-extract: ask for the student's base count (from their setting) as
--     full points, keep the rest short, keep their order (focus_rank). Points
--     past the base that still come back are turned into bonus candidates by
--     _pick_focus_base (is_other, past), so nothing breaks if the model
--     returns more.
--   · yoda-score: start_focus_cycle(p_user, p_class, p_category, p_base) after writing a lesson (also on a
--     re-score: it picks the base again); on a practice log, when one session
--     is left, write the bonus candidates in full from the transcript (AI),
--     mark them locked + bonus, set bonus_prepared_at, then
--     unlock_bonus_if_complete. Skip a cycle with frozen_at set (its
--     bonus_count is 0 then). The active-per-style reconcile follows the
--     cycle's base_count, the newest cycle by lesson_at (not created_at).
