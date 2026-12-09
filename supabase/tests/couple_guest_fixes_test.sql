-- Couples, guests and the "?" (20261209e) — server test. Runs migrations 20261209d then 20261209e
-- (inlined, without their begin/commit) and the checks in ONE transaction,
-- then rolls back: nothing is kept. Demo coach David Yates and his dancers.
-- Run: POST the file to the Management API /database/query. A failed check
-- raises "FAILED: …" listing every failed step; otherwise the rows come back.
begin;
-- ═══ migration 20261209d ═══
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
  -- move the level once per lesson. Their bonus ends here.
  for prev in
    select * from focus_cycles
     where user_id = p_user and frozen_at is null and lesson_at < v_lesson_at
       and (p_category is null or category is not distinct from p_category)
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
  v_newer := exists (select 1 from focus_cycles
                      where user_id = p_user and lesson_at > v_lesson_at
                        and (p_category is null or category is not distinct from p_category));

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

-- ═══ migration 20261209e ═══
-- Couples, guest partners and the dancer's "?" — fixes to what 20261209a/c
-- (and older prod-only functions) put in prod. Rules (product owner, see the
-- 20261209a and 20261209c headers):
--   · A couple's shared points are visible to its dancers only when both have
--     an account (no guest); a couple whose second dancer erased their account
--     keeps its history for the one who stays and the coach.
--   · The coach never sees a guest's points nor a guest couple's shared points.
--   · A guest's data goes 30 days after the guest couple ends; the couple row
--     and its lessons stay, so the dancer keeps their lesson history.
--   · "?" on a couple-lesson point: partner / couple / unsure, undo within an
--     hour if nobody acted on it since. "unsure" points wait on the coach with
--     no deadline and must reach him.
--   · A parent account (users.account_for = 'child', or a guardian) dances
--     through the child's profile, never as itself: no guest partner, no claim,
--     no "?".
--
-- Contract changes for the app (see the report / services):
--   · guest_dancers.invite_code is no longer selectable; the dancer reads it
--     with my_guest_invite_code(p_guest). The coach never gets it (also gone
--     from coach_create_guest_couple's result).
--   · invite_preview: no own_points key.
--   · coach_pending_couple_lessons: points carry 'student_flag'; 'unsure'
--     points (coach_review_deadline null) are included.
--   · get_student_profile.couple: isGuest, guest {guestId, firstName, role};
--     partner.name is the guest's first name for a guest couple.
--   · get_all_focus_points.couple: isGuest, canSeePoints.
--   · class_input_private(class_input_id, raw_ai, updated_at): server-only
--     home of the guest entries + a guest couple's shared block.
--   · No direct insert / delete on couples: finalize_couple, add_guest_partner,
--     coach_create_guest_couple and unpair_couple only.


-- ─── Helpers ─────────────────────────────────────────────────────────────────
-- A parent account: the row the parent signs in with (account_for 'child'),
-- or anyone holding a guardians link.
create or replace function public.is_parent_account(p_user uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select p_user is not null and (
    exists (select 1 from users u where u.id = p_user and u.account_for = 'child')
    or exists (select 1 from guardians g where g.guardian_id = p_user)
  );
$$;

-- The dancer's coach in a style: the direct link, else an accepted request.
create or replace function public._style_coach_id(p_user uuid, p_category text)
returns uuid
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select case when p_category = 'latin' then u.latin_coach_id
                 when p_category = 'ballroom' then u.ballroom_coach_id end
       from users u where u.id = p_user),
    (select cr.coach_id from coach_requests cr
      where cr.student_id = p_user and cr.status = 'accepted' and cr.category::text = p_category
      order by cr.created_at, cr.id limit 1));
$$;

-- Plain capital letters for an invite code (prod has no unaccent): Latin
-- accents and Cyrillic, e.g. Chloé → CHLOE, Žofia → ZOFIA, Юлия → YULIYA.
create or replace function public.ascii_fold_upper(p text)
returns text
language plpgsql immutable
set search_path = public, pg_temp
as $$
declare v text := upper(coalesce(p, ''));
begin
  v := replace(v, 'ß', 'SS'); v := replace(v, 'Æ', 'AE'); v := replace(v, 'Œ', 'OE');
  v := replace(v, 'Ж', 'ZH'); v := replace(v, 'Х', 'KH'); v := replace(v, 'Ц', 'TS');
  v := replace(v, 'Ч', 'CH'); v := replace(v, 'Ш', 'SH'); v := replace(v, 'Щ', 'SHCH');
  v := replace(v, 'Ю', 'YU'); v := replace(v, 'Я', 'YA'); v := replace(v, 'Ё', 'YO');
  v := replace(v, 'Є', 'YE'); v := replace(v, 'Ї', 'YI');
  return translate(v,
    'ÀÁÂÃÄÅĀĂĄÇĆČĈĊĎĐÈÉÊËĒĖĘĚÌÍÎÏĪĮİÑŃŇÒÓÔÕÖØŌŐŘŚŠŞȘŤȚÙÚÛÜŪŮŰŲÝŸŹŻŽŁĞ'
    || 'АБВГҐДЕЗИЙІКЛМНОПРСТУФЫЭЪЬ',
    'AAAAAAAAACCCCCDDEEEEEEEEIIIIIIINNNOOOOOOOORSSSSTTUUUUUUUUYYZZZLG'
    || 'ABVGGDEZIYIKLMNOPRSTUFYE');
end; $$;

create or replace function public.new_guest_invite_code(p_first text)
returns text
language plpgsql volatile
set search_path = public, pg_temp
as $$
declare
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_name text := left(regexp_replace(ascii_fold_upper(p_first), '[^A-Z]', '', 'g'), 6);
  v_code text;
begin
  if v_name = '' then v_name := 'DANCE'; end if;
  loop
    v_code := v_name || '-' || (select string_agg(substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1), '')
                                  from generate_series(1, 6));
    exit when not exists (select 1 from guest_dancers where invite_code = v_code);
  end loop;
  return v_code;
end; $$;
drop function if exists public.unaccent_safe(text);

-- ─── Who sees a couple's shared points ──────────────────────────────────────
-- Not while a guest dances in it. A couple that lost an account (erased) has
-- no guest and keeps its history for the dancer who stays and the coach.
create or replace function public.can_see_couple_points(p_couple uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from couples c where c.id = p_couple and c.guest_id is null);
$$;

-- ─── Couples: no direct writes ───────────────────────────────────────────────
-- The app pairs through finalize_couple / add_guest_partner and ends a couple
-- with unpair_couple; a direct insert let a dancer pair with anyone, a direct
-- delete orphaned a guest's kept data.
drop policy if exists couples_insert on public.couples;
drop policy if exists couples_delete on public.couples;

-- "You are paired": not to the dancer who did the pairing themselves.
create or replace function public.notify_couple_created()
returns trigger
language plpgsql security definer
set search_path = public, extensions, pg_temp
as $$
declare na text; nb text;
begin
  select name into na from public.users where id = new.user_a_id;
  if new.guest_id is not null then
    select first_name into nb from public.guest_dancers where id = new.guest_id;
  else
    select name into nb from public.users where id = new.user_b_id;
  end if;
  insert into public.notifications (user_id, type, title, body, data)
  select uid, 'couple_paired', 'You are paired',
         'You are now dancing as a couple with ' || coalesce(split_part(other, ' ', 1), 'your partner') || '.',
         jsonb_build_object('couple_id', new.id)
    from (values (new.user_a_id, nb), (new.user_b_id, na)) m(uid, other)
   where uid is not null and uid is distinct from auth.uid();
  return new;
end; $$;

-- Ending a couple: only one of its dancers (a guest couple has no user_b).
create or replace function public.unpair_couple(p_couple uuid)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  c couples;
begin
  select * into c from couples where id = p_couple for update;
  if not found then raise exception 'couple not found'; end if;
  if v_me is null or not (coalesce(v_me = c.user_a_id, false) or coalesce(v_me = c.user_b_id, false)) then
    raise exception 'not a couple member' using errcode = '42501';
  end if;
  if c.unpaired_at is not null then return; end if;

  update couples set unpaired_at = now() where id = p_couple;
  update users set couple_id = null where id in (c.user_a_id, c.user_b_id) and couple_id = p_couple;
  delete from couple_focus_locks where couple_id = p_couple;
  delete from couple_requests
   where requester_id in (c.user_a_id, c.user_b_id)
      or target_id in (c.user_a_id, c.user_b_id);
end; $$;

-- ─── Guests ──────────────────────────────────────────────────────────────────
-- The invite code is the guest's key to everything kept for them: only the
-- dancer who invited them reads it (my_guest_invite_code), never the coach.
revoke select on public.guest_dancers from authenticated, anon;
grant select (id, first_name, role, created_by, claimed_by, claimed_at, created_at)
  on public.guest_dancers to authenticated;

create or replace function public.my_guest_invite_code(p_guest uuid)
returns text
language sql stable security definer
set search_path = public, pg_temp
as $$
  select g.invite_code from guest_dancers g
   where g.id = p_guest and g.claimed_by is null
     and exists (select 1 from couples c
                  where c.guest_id = g.id and c.unpaired_at is null
                    and c.user_a_id = (select auth.uid()));
$$;

create or replace function public.add_guest_partner(p_first_name text, p_role text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_user users;
  v_code text;
  v_guest uuid;
  v_couple uuid;
  v_latin uuid;
  v_ballroom uuid;
begin
  if v_me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if p_role is null or p_role not in ('leader', 'follower') then raise exception 'role must be leader or follower'; end if;
  if p_first_name is null or length(btrim(p_first_name)) not between 1 and 40 then
    raise exception 'A first name, please.' using errcode = 'P0001';
  end if;
  select * into v_user from users where id = v_me;
  if not found or v_user.role is distinct from 'student' or is_parent_account(v_me) then
    raise exception 'Only a dancer can add a partner.' using errcode = '42501';
  end if;
  if exists (select 1 from couples c where c.unpaired_at is null and v_me in (c.user_a_id, c.user_b_id)) then
    raise exception 'You already have a partner.' using errcode = 'P0001';
  end if;

  v_latin := _style_coach_id(v_me, 'latin');
  v_ballroom := _style_coach_id(v_me, 'ballroom');
  v_code := new_guest_invite_code(p_first_name);

  insert into guest_dancers (first_name, role, created_by, invite_code)
  values (btrim(p_first_name), p_role, v_me, v_code)
  returning id into v_guest;

  insert into couples (user_a_id, user_b_id, guest_id, leader_user_id,
                       does_latin, does_ballroom, latin_couple_coach_id, ballroom_couple_coach_id)
  values (v_me, null, v_guest, case when p_role = 'leader' then null else v_me end,
          v_latin is not null, v_ballroom is not null, v_latin, v_ballroom)
  returning id into v_couple;

  update users set couple_id = v_couple where id = v_me;
  return jsonb_build_object('guest_id', v_guest, 'couple_id', v_couple, 'invite_code', v_code);
end; $$;

-- The guest signs up and enters their code. Only a dancer account (not a
-- coach, not a parent), and only while the couple is still on.
create or replace function public.claim_guest_invite(p_code text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_role text;
  g guest_dancers;
  c couples;
begin
  if v_me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select role into v_role from users where id = v_me;
  if v_role is distinct from 'student' or is_parent_account(v_me) then
    raise exception 'This invite is for a dancer account.' using errcode = '42501';
  end if;
  select * into g from guest_dancers where invite_code = upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g')) for update;
  if not found then raise exception 'This code does not exist.' using errcode = 'P0002'; end if;
  if g.claimed_by is not null then raise exception 'This code was already used.' using errcode = 'P0001'; end if;
  if g.created_by = v_me then raise exception 'This is your own invite.' using errcode = 'P0001'; end if;
  if exists (select 1 from couples x where x.unpaired_at is null and v_me in (x.user_a_id, x.user_b_id)) then
    raise exception 'You already have a dance partner.' using errcode = 'P0001';
  end if;

  select * into c from couples where guest_id = g.id order by created_at desc limit 1 for update;
  if c.id is null or c.unpaired_at is not null or c.user_a_id is null then
    raise exception 'This invite has ended.' using errcode = 'P0001';
  end if;

  update focus_points set user_id = v_me, guest_id = null where guest_id = g.id;
  update guest_dancers set claimed_by = v_me, claimed_at = now() where id = g.id;

  update couples
     set user_b_id = v_me,
         guest_id = null,
         leader_user_id = case when g.role = 'leader' then v_me else coalesce(leader_user_id, c.user_a_id) end
   where id = c.id;
  update users set couple_id = c.id where id = v_me;
  -- The new dancer joins the couple's coaches too.
  update users u set
    latin_coach_id    = coalesce(u.latin_coach_id, c.latin_couple_coach_id),
    ballroom_coach_id = coalesce(u.ballroom_coach_id, c.ballroom_couple_coach_id)
   where u.id = v_me;
  -- The partner who invited them hears it.
  insert into notifications (user_id, type, title, body, data)
  values (c.user_a_id, 'couple_paired', g.first_name || ' joined',
          'You are linked. Your couple focus points are unlocked.',
          jsonb_build_object('couple_id', c.id));

  return jsonb_build_object('couple_id', c.id, 'first_name', g.first_name);
end; $$;

-- The coach creates a couple for one of their students with a guest partner.
-- The couple takes the student's coaches per style; the coach himself goes in
-- his own style's slot when the student has nobody there. The invite code is
-- not returned: the student shares it from their app.
create or replace function public.coach_create_guest_couple(p_student uuid, p_first_name text, p_role text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  s users;
  v_code text;
  v_guest uuid;
  v_couple uuid;
  v_latin uuid;
  v_ballroom uuid;
  v_my_cat text;
begin
  if v_me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if p_role is null or p_role not in ('leader', 'follower') then raise exception 'role must be leader or follower'; end if;
  if p_first_name is null or length(btrim(p_first_name)) not between 1 and 40 then
    raise exception 'A first name, please.' using errcode = 'P0001';
  end if;
  select * into s from users where id = p_student;
  if not found or not (v_me in (s.latin_coach_id, s.ballroom_coach_id)
       or exists (select 1 from coach_requests cr where cr.coach_id = v_me and cr.student_id = p_student and cr.status = 'accepted')) then
    raise exception 'not your student' using errcode = '42501';
  end if;
  if exists (select 1 from couples c where c.unpaired_at is null and p_student in (c.user_a_id, c.user_b_id)) then
    raise exception 'This student already has a partner.' using errcode = 'P0001';
  end if;

  v_latin := _style_coach_id(p_student, 'latin');
  v_ballroom := _style_coach_id(p_student, 'ballroom');
  if v_me is distinct from v_latin and v_me is distinct from v_ballroom then
    select cr.category::text into v_my_cat from coach_requests cr
     where cr.coach_id = v_me and cr.student_id = p_student and cr.status = 'accepted' and cr.category is not null
     order by cr.created_at limit 1;
    if v_my_cat is null then
      select case lower(coalesce(dance_style, '')) when 'latin' then 'latin'
                  when 'ballroom' then 'ballroom' when 'standard' then 'ballroom' end
        into v_my_cat from users where id = v_me;
    end if;
    if v_my_cat = 'ballroom' then v_ballroom := coalesce(v_ballroom, v_me);
    elsif v_my_cat = 'latin' then v_latin := coalesce(v_latin, v_me);
    elsif v_latin is null and v_ballroom is null then v_latin := v_me;
    end if;
  end if;

  v_code := new_guest_invite_code(p_first_name);

  insert into guest_dancers (first_name, role, created_by, invite_code)
  values (btrim(p_first_name), p_role, p_student, v_code)
  returning id into v_guest;

  insert into couples (user_a_id, user_b_id, guest_id, leader_user_id,
                       does_latin, does_ballroom, latin_couple_coach_id, ballroom_couple_coach_id)
  values (p_student, null, v_guest, case when p_role = 'leader' then null else p_student end,
          v_latin is not null, v_ballroom is not null, v_latin, v_ballroom)
  returning id into v_couple;

  update users set couple_id = v_couple where id = p_student;
  return jsonb_build_object('guest_id', v_guest, 'couple_id', v_couple);
end; $$;

-- The coach pairs two of their students: one request at a time per pair.
create or replace function public.coach_create_couple(p_student_a uuid, p_student_b uuid)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_req uuid;
begin
  if p_student_a is null or p_student_b is null or p_student_a = p_student_b then
    raise exception 'Pick two different students.' using errcode = 'P0001';
  end if;
  if (select count(*) from users u where u.id in (p_student_a, p_student_b)
        and (v_me in (u.latin_coach_id, u.ballroom_coach_id)
             or exists (select 1 from coach_requests cr where cr.coach_id = v_me and cr.student_id = u.id and cr.status = 'accepted'))) < 2 then
    raise exception 'not your students' using errcode = '42501';
  end if;
  if exists (select 1 from couples c where c.unpaired_at is null
               and (p_student_a in (c.user_a_id, c.user_b_id) or p_student_b in (c.user_a_id, c.user_b_id))) then
    raise exception 'One of them already has a partner.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('coach_create_couple'),
                                hashtext(least(p_student_a, p_student_b)::text || greatest(p_student_a, p_student_b)::text));
  select r.id into v_req from couple_requests r
   where r.status in ('pending', 'awaiting_validation')
     and ((r.requester_id = p_student_a and r.target_id = p_student_b)
       or (r.requester_id = p_student_b and r.target_id = p_student_a))
   order by r.created_at desc limit 1;
  if v_req is not null then
    return jsonb_build_object('couple_id', null, 'pending', true, 'request_id', v_req, 'existing', true);
  end if;
  insert into couple_requests (requester_id, target_id, status)
  values (p_student_a, p_student_b, 'pending')
  returning id into v_req;
  return jsonb_build_object('couple_id', null, 'pending', true, 'request_id', v_req, 'existing', false);
end; $$;

-- ─── The dancer's "?" ────────────────────────────────────────────────────────
-- Once per point (a redirected, deleted or flagged point can't be sent again),
-- by a dancer of a couple that is still on, never by a parent account. The
-- state it leaves is kept in redirect_prev.after, so the undo can tell whether
-- anyone acted since.
create or replace function public.student_redirect_focus(p_focus uuid, p_choice text)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  f focus_points;
  c couples;
  v_cfp uuid;
  v_partner uuid;
  v_cstatus text;
begin
  if p_choice is null or p_choice not in ('partner', 'couple', 'unsure') then
    raise exception 'choice must be partner, couple or unsure';
  end if;
  if v_me is null or is_parent_account(v_me) then
    raise exception 'not your focus point' using errcode = '42501';
  end if;
  select * into f from focus_points where id = p_focus for update;
  if not found or f.user_id is distinct from v_me then
    raise exception 'not your focus point' using errcode = '42501';
  end if;
  if f.redirected_at is not null or f.is_deleted is true or f.student_flag is not null
     or f.status in ('past', 'locked') then
    raise exception 'This focus point was already sent.' using errcode = 'P0001';
  end if;
  select cp.* into c
    from class_inputs ci join couples cp on cp.id = ci.couple_id
   where ci.id = coalesce(f.source_class_input_id, f.class_input_id) and ci.lesson_type = 'couple';
  if not found then raise exception 'only for couple lessons' using errcode = 'P0001'; end if;
  if not (coalesce(v_me = c.user_a_id, false) or coalesce(v_me = c.user_b_id, false)) or c.unpaired_at is not null then
    raise exception 'You no longer dance in this couple.' using errcode = 'P0001';
  end if;
  v_partner := case when c.user_a_id = v_me then c.user_b_id else c.user_a_id end;

  update focus_points
     set redirected_by = v_me, redirected_at = now(),
         redirect_prev = jsonb_build_object('user_id', f.user_id, 'guest_id', f.guest_id, 'status', f.status,
                                            'deadline', f.coach_review_deadline, 'choice', p_choice)
   where id = f.id;

  if p_choice = 'partner' then
    if c.guest_id is null and v_partner is null then
      raise exception 'Your partner has no account any more.' using errcode = 'P0001';
    end if;
    update focus_points
       set user_id  = case when c.guest_id is null then v_partner end,
           guest_id = c.guest_id
     where id = f.id;
  elsif p_choice = 'couple' then
    v_cstatus := case when f.status = 'pending_coach' and c.guest_id is null then 'pending_coach' else 'active' end;
    insert into couple_focus_points (couple_id, class_input_id, source_class_input_id, name, extracted_name,
      normalized_name, subtitle, context, drill, dance, tier, category, status, first_timestamp,
      coach_review_deadline, created_at)
    values (c.id, f.class_input_id, f.source_class_input_id, f.name, f.extracted_name,
      f.normalized_name, f.subtitle, f.context, f.drill, f.dance, f.tier, f.category,
      v_cstatus, f.first_timestamp,
      case when v_cstatus = 'pending_coach' then coalesce(f.coach_review_deadline, now() + interval '18 hours') end, now())
    returning id into v_cfp;
    update focus_points
       set is_deleted = true, status = 'past',
           redirect_prev = redirect_prev || jsonb_build_object('couple_fp_id', v_cfp, 'couple_status', v_cstatus)
     where id = f.id;
  else
    update focus_points
       set status = 'pending_coach', coach_review_deadline = null,
           student_flag = 'unsure', student_flagged_at = now(), needs_check = true
     where id = f.id;
  end if;

  update focus_points x
     set redirect_prev = x.redirect_prev || jsonb_build_object('after', jsonb_build_object(
           'user_id', x.user_id, 'guest_id', x.guest_id, 'status', x.status,
           'is_deleted', x.is_deleted, 'student_flag', x.student_flag))
   where x.id = f.id;
end; $$;

-- The toast's Undo: the dancer who used "?", within an hour, only if the
-- point (and the couple row it became) is exactly as the "?" left it and
-- nobody practised it since.
create or replace function public.student_undo_redirect(p_focus uuid)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  f focus_points;
  prev jsonb;
  aft jsonb;
  v_cfp uuid;
  cf couple_focus_points;
begin
  select * into f from focus_points where id = p_focus for update;
  if not found or v_me is null or f.redirected_by is distinct from v_me or f.redirect_prev is null then
    raise exception 'nothing to undo' using errcode = 'P0001';
  end if;
  if f.redirected_at < now() - interval '1 hour' then
    raise exception 'too late to undo' using errcode = 'P0001';
  end if;
  prev := f.redirect_prev;
  aft := prev -> 'after';
  if aft is null
     or f.user_id is distinct from nullif(aft ->> 'user_id', '')::uuid
     or f.guest_id is distinct from nullif(aft ->> 'guest_id', '')::uuid
     or f.status is distinct from (aft ->> 'status')
     or coalesce(f.is_deleted, false) is distinct from coalesce((aft ->> 'is_deleted')::boolean, false)
     or f.student_flag is distinct from (aft ->> 'student_flag')
     or exists (select 1 from practice_logs pl where pl.focus_point_id = f.id and pl.created_at >= f.redirected_at) then
    raise exception 'Someone already acted on it.' using errcode = 'P0001';
  end if;
  v_cfp := nullif(prev ->> 'couple_fp_id', '')::uuid;
  if v_cfp is not null then
    select * into cf from couple_focus_points where id = v_cfp for update;
    if not found or cf.is_deleted or cf.status is distinct from (prev ->> 'couple_status')
       or exists (select 1 from couple_practice_logs where couple_focus_point_id = v_cfp) then
      raise exception 'Someone already acted on it.' using errcode = 'P0001';
    end if;
    delete from couple_focus_points where id = v_cfp;
  end if;
  update focus_points
     set user_id = (prev ->> 'user_id')::uuid,
         guest_id = nullif(prev ->> 'guest_id', '')::uuid,
         status = prev ->> 'status',
         coach_review_deadline = nullif(prev ->> 'deadline', '')::timestamptz,
         is_deleted = false,
         student_flag = null, student_flagged_at = null,
         needs_check = false,
         redirected_by = null, redirected_at = null, redirect_prev = null
   where id = f.id;
end; $$;

-- ─── The coach's side of couple lessons ──────────────────────────────────────
-- Waiting on the coach: the dancers' own points under review, the points a
-- dancer sent back as "unsure" (no deadline), and, with two accounts, the
-- couple's points under review.
create or replace function public.coach_pending_couple_lessons()
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  with mine as (
    select c.* from couples c
     where (select auth.uid()) in (c.latin_couple_coach_id, c.ballroom_couple_coach_id)
  ),
  lessons as (
    select ci.id, ci.couple_id, ci.created_at, ci.dance
      from class_inputs ci join mine m on m.id = ci.couple_id
     where ci.lesson_type = 'couple' and coalesce(ci.is_deleted, false) = false
  ),
  pts as (
    -- The dancers' own points (accounts only: a guest's points are never shown).
    select coalesce(f.source_class_input_id, f.class_input_id) as class_id,
           jsonb_build_object(
             'table', 'focus_points', 'id', f.id,
             'audience', case when f.user_id = m.user_a_id then 'a' else 'b' end,
             'needs_check', f.needs_check, 'audience_confidence', f.audience_confidence,
             'student_flag', f.student_flag,
             'name', f.name, 'subtitle', f.subtitle, 'context', f.context, 'drill', f.drill,
             'coach_review_deadline', f.coach_review_deadline) as p,
           f.created_at
      from focus_points f
      join lessons l on l.id = coalesce(f.source_class_input_id, f.class_input_id)
      join mine m on m.id = l.couple_id
     where f.status = 'pending_coach' and f.is_deleted = false and f.is_other = false
       and (f.coach_review_deadline is not null or f.student_flag = 'unsure')
       and f.user_id is not null and f.user_id in (m.user_a_id, m.user_b_id)
    union all
    -- The couple's points, only when both dancers have an account.
    select coalesce(cf.source_class_input_id, cf.class_input_id),
           jsonb_build_object(
             'table', 'couple_focus_points', 'id', cf.id, 'audience', 'couple',
             'needs_check', cf.needs_check, 'audience_confidence', cf.audience_confidence,
             'student_flag', null,
             'name', cf.name, 'subtitle', cf.subtitle, 'context', cf.context, 'drill', cf.drill,
             'coach_review_deadline', cf.coach_review_deadline),
           cf.created_at
      from couple_focus_points cf
      join lessons l on l.id = coalesce(cf.source_class_input_id, cf.class_input_id)
      join mine m on m.id = l.couple_id
     where cf.status = 'pending_coach' and cf.is_deleted = false and cf.is_other = false
       and cf.coach_review_deadline is not null
       and m.guest_id is null
  )
  select coalesce(jsonb_agg(x order by x->>'created_at'), '[]'::jsonb)
    from (
      select jsonb_build_object(
               'class_input_id', l.id, 'couple_id', l.couple_id, 'created_at', l.created_at, 'dance', l.dance,
               'dancer_a', jsonb_build_object('user_id', m.user_a_id, 'name', ua.name),
               'dancer_b', case when m.guest_id is not null
                 then jsonb_build_object('user_id', null, 'guest_id', g.id, 'name', g.first_name, 'role', g.role)
                 else jsonb_build_object('user_id', m.user_b_id, 'guest_id', null, 'name', ub.name,
                        'role', case when m.leader_user_id = m.user_b_id then 'leader' when m.leader_user_id is not null then 'follower' end)
               end,
               'points', (select jsonb_agg(p.p order by p.created_at) from pts p where p.class_id = l.id)
             ) as x
        from lessons l
        join mine m on m.id = l.couple_id
        left join users ua on ua.id = m.user_a_id
        left join users ub on ub.id = m.user_b_id
        left join guest_dancers g on g.id = m.guest_id
       where exists (select 1 from pts p where p.class_id = l.id)
    ) s;
$$;

-- Set who a point is for (and approve it). Any coach decision ends the
-- dancer's undo window ("nobody acted" no longer holds).
create or replace function public.coach_set_focus_audience(
  p_table text, p_id uuid, p_audience text, p_approve boolean,
  p_name text default null, p_subtitle text default null)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  f focus_points;
  cf couple_focus_points;
  c couples;
  v_class uuid;
  v_owner uuid;
  v_guest boolean := false;
  v_new uuid;
  v_status text;
  v_name text;
  v_sub text;
begin
  if p_audience is null or p_audience not in ('a', 'b', 'couple') then raise exception 'audience must be a, b or couple'; end if;
  p_approve := coalesce(p_approve, false);

  if p_table = 'focus_points' then
    select * into f from focus_points where id = p_id for update;
    if not found then raise exception 'focus point not found' using errcode = 'P0002'; end if;
    v_class := coalesce(f.source_class_input_id, f.class_input_id);
  elsif p_table = 'couple_focus_points' then
    select * into cf from couple_focus_points where id = p_id for update;
    if not found then raise exception 'focus point not found' using errcode = 'P0002'; end if;
    v_class := coalesce(cf.source_class_input_id, cf.class_input_id);
  else
    raise exception 'unknown table';
  end if;

  c := coach_couple_of_class(v_class);
  if c.id is null then raise exception 'not your couple lesson' using errcode = '42501'; end if;
  -- A coach never handles a guest's point or a guest couple's shared point.
  if p_table = 'focus_points' and f.guest_id is not null then raise exception 'not visible' using errcode = '42501'; end if;
  if p_table = 'couple_focus_points' and c.guest_id is not null then raise exception 'not visible' using errcode = '42501'; end if;

  if p_audience = 'a' then v_owner := c.user_a_id;
  elsif p_audience = 'b' then
    v_owner := c.user_b_id;
    v_guest := c.guest_id is not null;
  end if;
  if p_audience in ('a', 'b') and v_owner is null and not v_guest then
    raise exception 'This dancer has no account any more.' using errcode = 'P0001';
  end if;

  if p_audience = 'couple' then
    -- Kept out of sight for a guest couple; otherwise pending until approved.
    v_status := case when c.guest_id is not null or p_approve then 'active' else 'pending_coach' end;
    if p_table = 'focus_points' then
      v_name := coalesce(nullif(btrim(p_name), ''), f.name);
      v_sub := coalesce(p_subtitle, f.subtitle);
      insert into couple_focus_points (couple_id, class_input_id, source_class_input_id, name, extracted_name,
        normalized_name, subtitle, context, drill, dance, tier, category, status, first_timestamp,
        coach_review_deadline, created_at)
      values (c.id, f.class_input_id, f.source_class_input_id, v_name, f.extracted_name,
        lower(btrim(v_name)), v_sub, f.context, f.drill, f.dance, f.tier, f.category, v_status, f.first_timestamp,
        case when v_status = 'pending_coach' then coalesce(f.coach_review_deadline, now() + interval '18 hours') end, now())
      returning id into v_new;
      update focus_points set is_deleted = true, status = 'past', needs_check = false,
             student_flag = null, student_flagged_at = null,
             redirected_by = null, redirected_at = null, redirect_prev = null
       where id = f.id;
      return jsonb_build_object('table', 'couple_focus_points', 'id', v_new, 'kept_for_guest', c.guest_id is not null);
    else
      update couple_focus_points
         set status = case when p_approve then 'active' else status end,
             coach_review_deadline = case when p_approve then null else coach_review_deadline end,
             name = coalesce(nullif(btrim(p_name), ''), name),
             normalized_name = lower(btrim(coalesce(nullif(btrim(p_name), ''), name))),
             subtitle = coalesce(p_subtitle, subtitle),
             needs_check = false
       where id = cf.id;
      update focus_points set redirected_by = null, redirected_at = null, redirect_prev = null
       where redirect_prev ->> 'couple_fp_id' = cf.id::text;
      return jsonb_build_object('table', 'couple_focus_points', 'id', cf.id, 'kept_for_guest', false);
    end if;
  end if;

  -- To dancer A or B (an account, or the guest).
  v_status := case when v_guest or p_approve then 'active' else 'pending_coach' end;
  if p_table = 'focus_points' then
    update focus_points
       set user_id = case when v_guest then null else v_owner end,
           guest_id = case when v_guest then c.guest_id else null end,
           status = v_status,
           coach_review_deadline = case when v_status = 'pending_coach' then coalesce(coach_review_deadline, now() + interval '18 hours') else null end,
           name = coalesce(nullif(btrim(p_name), ''), name),
           normalized_name = lower(btrim(coalesce(nullif(btrim(p_name), ''), name))),
           subtitle = coalesce(p_subtitle, subtitle),
           needs_check = false, student_flag = null, student_flagged_at = null,
           redirected_by = null, redirected_at = null, redirect_prev = null
     where id = f.id;
    return jsonb_build_object('table', 'focus_points', 'id', f.id, 'kept_for_guest', v_guest);
  else
    v_name := coalesce(nullif(btrim(p_name), ''), cf.name);
    insert into focus_points (user_id, guest_id, name, extracted_name, normalized_name, subtitle, context, drill,
      dance, tier, category, status, class_input_id, source_class_input_id, first_timestamp, coach_review_deadline)
    values (case when v_guest then null else v_owner end, case when v_guest then c.guest_id end,
      v_name, cf.extracted_name, lower(btrim(v_name)), coalesce(p_subtitle, cf.subtitle), cf.context, cf.drill,
      cf.dance, coalesce(cf.tier, 'important'), cf.category, v_status, cf.class_input_id, cf.source_class_input_id,
      cf.first_timestamp, case when v_status = 'pending_coach' then coalesce(cf.coach_review_deadline, now() + interval '18 hours') end)
    returning id into v_new;
    update couple_focus_points set is_deleted = true, status = 'past', needs_check = false where id = cf.id;
    update focus_points set redirected_by = null, redirected_at = null, redirect_prev = null
     where redirect_prev ->> 'couple_fp_id' = cf.id::text;
    return jsonb_build_object('table', 'focus_points', 'id', v_new, 'kept_for_guest', v_guest);
  end if;
end; $$;

-- A guest couple's page, for the coach: only what he sees in his own style.
create or replace function public.coach_couple_guest_detail(p_couple uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  c couples;
  g guest_dancers;
  ua users;
  v_last record;
begin
  select * into c from couples where id = p_couple
     and (select auth.uid()) in (latin_couple_coach_id, ballroom_couple_coach_id);
  if not found or c.guest_id is null then return null; end if;
  select * into g from guest_dancers where id = c.guest_id;
  select * into ua from users where id = c.user_a_id;

  select ci.id, ci.created_at, ci.title,
         (select count(*) from focus_points f where f.user_id = c.user_a_id
            and coalesce(f.source_class_input_id, f.class_input_id) = ci.id and f.is_deleted = false
            and coach_sees_focus(f.user_id, f.dance, f.class_input_id)) as corrections
    into v_last
    from class_inputs ci
   where ci.couple_id = c.id and ci.lesson_type = 'couple' and coalesce(ci.is_deleted, false) = false
   order by ci.created_at desc limit 1;

  return jsonb_build_object(
    'couple_id', c.id,
    'category', case when c.does_ballroom and not c.does_latin then 'ballroom' else 'latin' end,
    'lessons_count', (select count(*) from class_inputs ci where ci.couple_id = c.id and ci.lesson_type = 'couple' and coalesce(ci.is_deleted, false) = false),
    'dancer_a', jsonb_build_object('user_id', c.user_a_id, 'name', ua.name,
                  'role', case when c.leader_user_id = c.user_a_id then 'leader' when g.role = 'leader' then 'follower' end),
    'guest', jsonb_build_object('guest_id', g.id, 'first_name', g.first_name, 'role', g.role),
    'counts', jsonb_build_object(
      'to_validate', (select count(*) from focus_points f where f.user_id = c.user_a_id and f.status = 'pending_coach'
                        and f.is_deleted = false and f.is_other = false
                        and (f.coach_review_deadline is not null or f.student_flag = 'unsure')
                        and coach_sees_focus(f.user_id, f.dance, f.class_input_id)),
      'questions', (select count(*) from coach_messages m where m.student_id = c.user_a_id and m.coach_id = (select auth.uid()) and m.status = 'pending'),
      'duplicates', (select count(*) from merge_requests mr where mr.student_id = c.user_a_id and mr.status = 'pending_coach')),
    'waiting', coalesce((
      select jsonb_agg(jsonb_build_object(
               'table', 'focus_points', 'id', f.id, 'name', f.name, 'subtitle', f.subtitle,
               'context', f.context, 'drill', f.drill,
               'class_input_id', coalesce(f.source_class_input_id, f.class_input_id),
               'lesson_date', ci.created_at, 'lesson_kind', ci.lesson_type,
               'category', f.category, 'dance', array_to_string(f.dance, ', '))
             order by f.student_flagged_at)
        from focus_points f
        left join class_inputs ci on ci.id = coalesce(f.source_class_input_id, f.class_input_id)
       where f.user_id = c.user_a_id and f.student_flag = 'unsure' and f.status = 'pending_coach' and f.is_deleted = false
         and coach_sees_focus(f.user_id, f.dance, f.class_input_id)), '[]'::jsonb),
    'dancer_points', coalesce((
      select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name,
               'done', least(f.practice_count, coalesce(f.train_target, 2)), 'target', coalesce(f.train_target, 2))
             order by f.created_at desc)
        from focus_points f
       where f.user_id = c.user_a_id and f.status = 'active' and f.is_deleted = false and f.is_other = false
         and coach_sees_focus(f.user_id, f.dance, f.class_input_id)), '[]'::jsonb),
    'practice', coalesce((
      select jsonb_agg(x order by x->>'completed_at' desc) from (
        select jsonb_build_object('id', pl.id, 'completed_at', pl.completed_at, 'focus_name', f.name,
                 'duration_minutes', pl.duration_minutes) as x
          from practice_logs pl join focus_points f on f.id = pl.focus_point_id
         where pl.student_id = c.user_a_id and pl.completed_at is not null
           and coach_sees_focus(f.user_id, f.dance, f.class_input_id)
         order by pl.completed_at desc limit 10) s), '[]'::jsonb),
    'last_lesson', case when v_last.id is null then null else jsonb_build_object(
      'class_input_id', v_last.id, 'date', v_last.created_at, 'title', v_last.title, 'corrections', v_last.corrections) end
  );
end; $$;

-- ─── Invite preview (no account) ─────────────────────────────────────────────
-- Names and counts only (the guest's own points are nobody's business before
-- they join). Rate-limited per address — the address the gateway saw, not one
-- the caller can put first in X-Forwarded-For — and overall.
create or replace function public.invite_preview(p_code text)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  v_headers json := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
  v_xff text := v_headers ->> 'x-forwarded-for';
  v_ip text := coalesce(
    nullif(btrim(v_headers ->> 'cf-connecting-ip'), ''),
    nullif(btrim(v_headers ->> 'x-real-ip'), ''),
    nullif(btrim(regexp_replace(coalesce(v_xff, ''), '^.*,', '')), ''),
    'unknown');
  g guest_dancers;
  c couples;
  v_inviter text;
  v_coach text;
begin
  delete from invite_preview_attempts where at < now() - interval '1 day';
  if (select count(*) from invite_preview_attempts where ip = v_ip and at > now() - interval '1 hour') >= 20
     or (select count(*) from invite_preview_attempts where at > now() - interval '1 hour') >= 1000 then
    raise exception 'Too many tries. Try again later.' using errcode = 'P0001';
  end if;
  insert into invite_preview_attempts (ip) values (v_ip);

  select * into g from guest_dancers
   where invite_code = upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g')) and claimed_by is null;
  if not found then return null; end if;
  select * into c from couples where guest_id = g.id and unpaired_at is null order by created_at desc limit 1;
  if not found then return null; end if;

  select split_part(name, ' ', 1) into v_inviter from users where id = c.user_a_id;
  select split_part(name, ' ', 1) into v_coach from users
   where id = coalesce(c.latin_couple_coach_id, c.ballroom_couple_coach_id);

  return jsonb_build_object(
    'guest_first_name', g.first_name,
    'inviter_first_name', v_inviter,
    'coach_first_name', v_coach,
    'lessons_together', (select count(*) from class_inputs ci
                          where ci.couple_id = c.id and ci.lesson_type = 'couple' and coalesce(ci.is_deleted, false) = false),
    'couple_points', (select count(*) from couple_focus_points f
                       where f.couple_id = c.id and f.is_deleted = false and f.is_other = false and f.status = 'active')
  );
end; $$;

-- ─── A guest's extraction, out of the dancer's reach ─────────────────────────
-- class_inputs.raw_ai_json is readable by the dancers of the lesson. A guest's
-- own entry (students[].student_id 'guest:<uuid>') and a guest couple's shared
-- block live in class_input_private.raw_ai instead — service role only (RLS on,
-- no policy, no grant). yoda-extract writes the split, yoda-score merges both.
-- raw_ai: { students: [guest entries], shared_focus_points?: [...],
--           couple_shared_none_reason?: ... }
create table if not exists public.class_input_private (
  class_input_id uuid primary key references public.class_inputs(id) on delete cascade,
  raw_ai         jsonb not null,
  updated_at     timestamptz not null default now()
);
alter table public.class_input_private enable row level security;
revoke all on public.class_input_private from anon, authenticated;

-- Moves the guest part of one lesson's raw_ai_json into class_input_private
-- (merged with what is there). p_hide_shared: the couple has a guest.
create or replace function public._move_guest_raw_ai(p_class uuid, p_hide_shared boolean)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_raw jsonb;
  v_guests jsonb;
  v_accounts jsonb;
  v_priv jsonb;
begin
  select raw_ai_json into v_raw from class_inputs where id = p_class for update;
  if v_raw is null or jsonb_typeof(v_raw) <> 'object' then return; end if;
  select coalesce(jsonb_agg(e) filter (where e ->> 'student_id' like 'guest:%'), '[]'::jsonb),
         coalesce(jsonb_agg(e) filter (where (e ->> 'student_id') is null or e ->> 'student_id' not like 'guest:%'), '[]'::jsonb)
    into v_guests, v_accounts
    from jsonb_array_elements(case when jsonb_typeof(v_raw -> 'students') = 'array' then v_raw -> 'students' else '[]'::jsonb end) e;
  if jsonb_array_length(v_guests) = 0 and not p_hide_shared then return; end if;

  v_priv := jsonb_build_object('students', v_guests);
  if p_hide_shared then
    v_priv := v_priv || jsonb_build_object('shared_focus_points',
                case when jsonb_typeof(v_raw -> 'shared_focus_points') = 'array' then v_raw -> 'shared_focus_points' else '[]'::jsonb end);
    if v_raw ? 'couple_shared_none_reason' then
      v_priv := v_priv || jsonb_build_object('couple_shared_none_reason', v_raw -> 'couple_shared_none_reason');
    end if;
  end if;

  insert into class_input_private (class_input_id, raw_ai, updated_at)
  values (p_class, v_priv, now())
  on conflict (class_input_id) do update
    set raw_ai = class_input_private.raw_ai
                 || jsonb_build_object('students',
                      coalesce(class_input_private.raw_ai -> 'students', '[]'::jsonb) || (excluded.raw_ai -> 'students'))
                 || (excluded.raw_ai - 'students'),
        updated_at = now();

  v_raw := v_raw || jsonb_build_object('students', v_accounts);
  if p_hide_shared then
    v_raw := (v_raw - 'couple_shared_none_reason') || jsonb_build_object('shared_focus_points', '[]'::jsonb);
  end if;
  update class_inputs set raw_ai_json = v_raw where id = p_class;
end; $$;
revoke all on function public._move_guest_raw_ai(uuid, boolean) from public, anon, authenticated;

-- Backfill: lessons of a couple with a guest, and any lesson holding a guest entry.
do $$
declare r record;
begin
  for r in
    select ci.id, coalesce(c.guest_id is not null, false) as hide_shared
      from class_inputs ci left join couples c on c.id = ci.couple_id
     where ci.raw_ai_json is not null
       and (c.guest_id is not null
            or exists (select 1 from jsonb_array_elements(
                         case when jsonb_typeof(ci.raw_ai_json -> 'students') = 'array' then ci.raw_ai_json -> 'students' else '[]'::jsonb end) e
                        where e ->> 'student_id' like 'guest:%'))
  loop
    perform _move_guest_raw_ai(r.id, r.hide_shared);
  end loop;
end $$;

-- ─── 30 days after a guest couple ends ───────────────────────────────────────
-- The guest and everything kept for them go: their own points, the couple's
-- shared points and practice, their part of the lessons' extraction
-- (class_input_private). The couple row stays (no "Couple ended" a month
-- later, and the couple lessons keep their couple_id so the dancer still reads
-- them). Guests left without any couple (a deleted account's couple) go too.
create or replace function public.purge_ended_guest_couples()
returns integer
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_n integer := 0; r record;
begin
  for r in
    select c.id as couple_id, c.guest_id
      from couples c
     where c.guest_id is not null
       and c.unpaired_at is not null
       and c.unpaired_at < now() - interval '30 days'
  loop
    -- The guest's part of the lessons' extraction goes too.
    perform _move_guest_raw_ai(ci.id, true) from class_inputs ci where ci.couple_id = r.couple_id;
    delete from class_input_private
     where class_input_id in (select ci.id from class_inputs ci where ci.couple_id = r.couple_id);
    delete from couple_practice_logs where couple_id = r.couple_id;
    delete from couple_focus_points where couple_id = r.couple_id;
    delete from couple_focus_locks where couple_id = r.couple_id;
    update couples set guest_id = null where id = r.couple_id;
    if not exists (select 1 from couples where guest_id = r.guest_id) then
      delete from guest_dancers where id = r.guest_id;   -- cascades the guest's own points
    end if;
    v_n := v_n + 1;
  end loop;

  with gone as (
    delete from guest_dancers g
     where g.claimed_by is null
       and g.created_at < now() - interval '1 day'
       and not exists (select 1 from couples c where c.guest_id = g.id)
    returning 1
  )
  select v_n + count(*) into v_n from gone;
  return v_n;
end; $$;

-- ─── Practice: only on your own focus points ─────────────────────────────────
-- A session counts toward a cycle and unlocks a bonus: it must be the
-- dancer's (or their guardian's child's) own focus point.
create or replace function public.focus_point_owned_by(p_focus uuid, p_user uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from focus_points f where f.id = p_focus and f.user_id = p_user);
$$;

drop policy if exists practice_logs_insert on public.practice_logs;
create policy practice_logs_insert on public.practice_logs
  for insert to authenticated
  with check (
    ((select auth.uid()) = student_id or is_guardian_of(student_id))
    and focus_point_owned_by(focus_point_id, student_id)
  );
drop policy if exists practice_logs_update on public.practice_logs;
create policy practice_logs_update on public.practice_logs
  for update to authenticated
  using ((select auth.uid()) = student_id or is_guardian_of(student_id))
  with check (
    ((select auth.uid()) = student_id or is_guardian_of(student_id))
    and focus_point_owned_by(focus_point_id, student_id)
  );

-- ─── The profile bundles: a guest partner is not a linked partner ────────────
CREATE OR REPLACE FUNCTION public.get_student_profile(p_user uuid, p_category text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  latin       text[] := ARRAY['Cha Cha','Samba','Rumba','Paso Doble','Jive'];
  v_couple_id uuid;
  v_style     text;
  v_default_cat text;
BEGIN
  SELECT couple_id, dance_style INTO v_couple_id, v_style FROM users WHERE id = p_user;
  v_default_cat := CASE lower(coalesce(v_style, ''))
                     WHEN 'latin' THEN 'latin'
                     WHEN 'ballroom' THEN 'ballroom'
                     WHEN 'standard' THEN 'ballroom'
                     ELSE NULL END;

  RETURN jsonb_build_object(
    'user', (
      SELECT to_jsonb(u) || jsonb_build_object(
        'studio', (SELECT jsonb_build_object('id', s.id, 'name', s.name) FROM studios s WHERE s.id = u.studio_id)
      )
      FROM users u WHERE u.id = p_user
    ),

    'coachDefault',  CASE WHEN v_default_cat IS NULL THEN NULL ELSE public._student_coach(p_user, v_default_cat) END,
    'coachLatin',    public._student_coach(p_user, 'latin'),
    'coachBallroom', public._student_coach(p_user, 'ballroom'),

    'couple', (
      SELECT jsonb_build_object(
        'coupleId', c.id,
        'isGuest', c.guest_id IS NOT NULL,
        'guest', CASE WHEN c.guest_id IS NULL THEN NULL
          ELSE jsonb_build_object('guestId', g.id, 'firstName', g.first_name, 'role', g.role) END,
        'partner', jsonb_build_object(
          'id', pu.id,
          'name', coalesce(CASE WHEN c.guest_id IS NOT NULL THEN g.first_name END, pu.name, 'Partner'),
          'avatarUrl', pu.avatar_url,
          'isGuest', c.guest_id IS NOT NULL
        ),
        'leaderUserId', c.leader_user_id,
        'iAmLeader', (c.leader_user_id = p_user),
        'doesLatin', c.does_latin,
        'doesBallroom', c.does_ballroom,
        'latinCoupleCoachId', c.latin_couple_coach_id,
        'ballroomCoupleCoachId', c.ballroom_couple_coach_id,
        'latinCoupleCoach', CASE WHEN c.latin_couple_coach_id IS NULL THEN NULL
          ELSE jsonb_build_object('id', c.latin_couple_coach_id, 'name', (SELECT name FROM users WHERE id = c.latin_couple_coach_id)) END,
        'ballroomCoupleCoach', CASE WHEN c.ballroom_couple_coach_id IS NULL THEN NULL
          ELSE jsonb_build_object('id', c.ballroom_couple_coach_id, 'name', (SELECT name FROM users WHERE id = c.ballroom_couple_coach_id)) END,
        'pendingChange', c.pending_change,
        'pendingChangeBy', c.pending_change_by,
        'pendingChangeMine', (c.pending_change IS NOT NULL AND c.pending_change_by = p_user),
        'createdAt', c.created_at
      )
      FROM couples c
      LEFT JOIN users pu ON pu.id = (CASE WHEN c.user_a_id = p_user THEN c.user_b_id ELSE c.user_a_id END)
      LEFT JOIN guest_dancers g ON g.id = c.guest_id
      WHERE c.id = v_couple_id AND c.unpaired_at IS NULL
      LIMIT 1
    ),

    'incomingRequest', (
      SELECT jsonb_build_object(
        'id', r.id, 'requesterId', r.requester_id,
        'requesterName', coalesce(ru.name, 'A dancer'), 'requesterAvatar', ru.avatar_url,
        'status', r.status,
        'proposedDoesLatin', r.proposed_does_latin, 'proposedDoesBallroom', r.proposed_does_ballroom,
        'proposedLeaderId', r.proposed_leader_id, 'createdAt', r.created_at
      )
      FROM couple_requests r LEFT JOIN users ru ON ru.id = r.requester_id
      WHERE r.target_id = p_user AND r.status IN ('pending', 'awaiting_validation')
      ORDER BY r.created_at DESC LIMIT 1
    ),

    'outgoingRequest', (
      SELECT jsonb_build_object(
        'id', r.id, 'targetId', r.target_id,
        'targetName', coalesce(tu.name, 'A dancer'), 'targetAvatar', tu.avatar_url,
        'status', r.status,
        'proposedDoesLatin', r.proposed_does_latin, 'proposedDoesBallroom', r.proposed_does_ballroom,
        'proposedLeaderId', r.proposed_leader_id, 'createdAt', r.created_at
      )
      FROM couple_requests r LEFT JOIN users tu ON tu.id = r.target_id
      WHERE r.requester_id = p_user AND r.status IN ('pending', 'awaiting_validation')
      ORDER BY r.created_at DESC LIMIT 1
    ),

    'inviteCode', (SELECT invite_code FROM users WHERE id = p_user),

    'readiness',       public.get_lesson_readiness(p_user, p_category),
    'coupleReadiness', CASE WHEN v_couple_id IS NULL THEN NULL ELSE public.get_couple_readiness(v_couple_id, p_category) END,

    'coachQuestions', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', id, 'message', message, 'reply', reply, 'status', status, 'created_at', created_at
      ) ORDER BY created_at DESC), '[]'::jsonb)
      FROM coach_messages
      WHERE student_id = p_user AND status IN ('pending', 'dismissed', 'replied')
    ),

    'focusPoints', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('category', category)), '[]'::jsonb)
      FROM focus_points
      WHERE user_id = p_user AND is_deleted = false AND is_archived = false
        AND status = 'active' AND is_other = false
    ),

    'classInputsCount', (
      SELECT count(*) FROM class_inputs WHERE is_deleted IS NOT TRUE
    ),

    'totalSessions', (
      SELECT count(*) FROM practice_logs WHERE student_id = p_user AND completed_at IS NOT NULL
    ),

    'activityStats', (
      WITH logs AS (
        SELECT started_at, duration_minutes
        FROM practice_logs WHERE student_id = p_user AND completed_at IS NOT NULL
      ),
      days AS (
        SELECT DISTINCT started_at::date AS d FROM logs
      ),
      islands AS (
        SELECT d, (d - (row_number() OVER (ORDER BY d))::int) AS grp FROM days
      ),
      runs AS (
        SELECT count(*) AS len FROM islands GROUP BY grp
      )
      SELECT jsonb_build_object(
        'bestStreakDays', coalesce((SELECT max(len) FROM runs), 0),
        'monthMinutes', coalesce((SELECT sum(duration_minutes) FROM logs WHERE started_at >= date_trunc('month', now())), 0)
      )
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_all_focus_points(p_user uuid, p_category text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  latin       text[] := ARRAY['Cha Cha','Samba','Rumba','Paso Doble','Jive'];
  v_style     text;
  v_couple_id uuid;
  v_is_guest  boolean := false;
  v_can_see   boolean := false;
  v_readiness jsonb;
  v_creadiness jsonb;
  v_solo      jsonb;
  v_couple    jsonb := '[]'::jsonb;
  v_group     jsonb;
BEGIN
  SELECT dance_style, couple_id INTO v_style, v_couple_id FROM users WHERE id = p_user;
  IF v_couple_id IS NOT NULL THEN
    SELECT c.guest_id IS NOT NULL INTO v_is_guest FROM couples c WHERE c.id = v_couple_id;
    v_can_see := public.can_see_couple_points(v_couple_id);
  END IF;

  -- SOLO: the readiness checklist of the last private (category-aware), as full
  -- focus_points rows + class meta + {_target,_done}, in readiness order.
  v_readiness := public.get_lesson_readiness(p_user, p_category);
  WITH rf AS (
    SELECT (e->>'focusPointId')::uuid AS id,
           (e->>'target')::int        AS target,
           (e->>'done')::int          AS done,
           ord
    FROM jsonb_array_elements(COALESCE(v_readiness->'focuses', '[]'::jsonb))
         WITH ORDINALITY AS t(e, ord)
  )
  SELECT COALESCE(jsonb_agg(
           to_jsonb(fp)
             || jsonb_build_object('_target', rf.target, '_done', rf.done)
             || jsonb_build_object('class_inputs', (
                  SELECT jsonb_build_object('id', ci.id, 'created_at', ci.created_at,
                           'class_summary', ci.class_summary, 'dance', ci.dance, 'teacher_name', ci.teacher_name)
                  FROM class_inputs ci WHERE ci.id = fp.class_input_id))
           ORDER BY rf.ord
         ), '[]'::jsonb)
    INTO v_solo
  FROM focus_points fp
  JOIN rf ON rf.id = fp.id
  WHERE fp.user_id = p_user
    AND fp.is_deleted = false AND fp.is_archived = false
    AND fp.status = 'active' AND fp.is_other = false AND fp.alias_of IS NULL;

  -- COUPLE: same against the couple's shared focus points + couple readiness
  -- (none while a guest dances in the couple).
  IF v_couple_id IS NOT NULL AND v_can_see THEN
    v_creadiness := public.get_couple_readiness(v_couple_id, p_category);
    WITH rf AS (
      SELECT (e->>'focusPointId')::uuid AS id,
             (e->>'target')::int        AS target,
             (e->>'done')::int          AS done,
             ord
      FROM jsonb_array_elements(COALESCE(v_creadiness->'focuses', '[]'::jsonb))
           WITH ORDINALITY AS t(e, ord)
    )
    SELECT COALESCE(jsonb_agg(
             to_jsonb(cfp) || jsonb_build_object('_target', rf.target, '_done', rf.done)
             ORDER BY rf.ord
           ), '[]'::jsonb)
      INTO v_couple
    FROM couple_focus_points cfp
    JOIN rf ON rf.id = cfp.id
    WHERE cfp.couple_id = v_couple_id
      AND cfp.is_deleted = false AND cfp.is_other = false
      AND cfp.status <> 'past' AND cfp.status <> 'pending_coach';
  END IF;

  -- GROUP: active group focus points from the 2 most recent group classes the
  -- student attended, + class meta, newest class first.
  WITH gfp AS (
    SELECT fp.*, COALESCE(fp.source_class_input_id, fp.class_input_id) AS cls_id
    FROM focus_points fp
    WHERE fp.user_id = p_user
      AND fp.group_fp = true
      AND fp.is_deleted = false AND fp.is_archived = false
      AND fp.status = 'active' AND fp.is_other = false AND fp.alias_of IS NULL
      AND (
        p_category IS NULL
        OR fp.dance IS NULL OR cardinality(fp.dance) = 0
        OR (p_category = 'latin'    AND fp.dance && latin)
        OR (p_category = 'ballroom' AND NOT (fp.dance && latin))
      )
  ),
  classes AS (
    SELECT ci.id, ci.created_at, ci.teacher_name, ci.dance, ci.class_summary,
           row_number() OVER (ORDER BY ci.created_at DESC) AS rn
    FROM class_inputs ci
    WHERE ci.id IN (SELECT DISTINCT cls_id FROM gfp WHERE cls_id IS NOT NULL)
      AND ci.lesson_type IN ('group', 'public')
      AND ci.is_deleted IS NOT TRUE
  ),
  recent AS (SELECT * FROM classes WHERE rn <= 2)
  SELECT COALESCE(jsonb_agg(
           (to_jsonb(gfp) - 'cls_id')
             || jsonb_build_object('class_inputs', jsonb_build_object(
                  'id', r.id, 'created_at', r.created_at, 'class_summary', r.class_summary,
                  'dance', r.dance, 'teacher_name', r.teacher_name))
           ORDER BY r.rn, gfp.created_at DESC
         ), '[]'::jsonb)
    INTO v_group
  FROM gfp JOIN recent r ON r.id = gfp.cls_id;

  RETURN jsonb_build_object(
    'danceStyle', v_style,
    'couple',     CASE WHEN v_couple_id IS NULL THEN NULL
                       ELSE jsonb_build_object('coupleId', v_couple_id, 'isGuest', v_is_guest, 'canSeePoints', v_can_see) END,
    'solo',       COALESCE(v_solo, '[]'::jsonb),
    'couple_pts', COALESCE(v_couple, '[]'::jsonb),
    'group',      COALESCE(v_group, '[]'::jsonb)
  );
END;
$function$;

-- ─── Erasing an account: the couple stays for the partner ────────────────────
CREATE OR REPLACE FUNCTION public.erase_user(p_user uuid, p_dry_run boolean DEFAULT true, p_requested_by text DEFAULT 'support'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
  v_email text;
  v_role text;
  v_counts jsonb;
begin
  if p_user is null then
    raise exception 'erase_user: no user';
  end if;

  select u.email, u.role into v_email, v_role from public.users u where u.id = p_user;
  if v_email is null then
    select au.email into v_email from auth.users au where au.id = p_user;
  end if;
  if v_email is null then
    return jsonb_build_object('error', 'no such user', 'user_id', p_user);
  end if;

  -- What is about to go. Counted before anything is touched, so a dry run and
  -- a real run report the same numbers.
  select jsonb_build_object(
    'class_inputs_owned',      (select count(*) from class_inputs where user_id = p_user),
    'class_inputs_about',      (select count(*) from class_inputs where student_id = p_user),
    'group_lessons_unlinked',  (select count(*) from class_inputs where student_ids @> array[p_user] and user_id <> p_user and student_id is distinct from p_user),
    'class_recordings',        (select count(*) from class_recordings where user_id = p_user),
    'class_recording_chunks',  (select count(*) from class_recording_chunks c join class_recordings r on r.id = c.recording_id where r.user_id = p_user),
    'focus_points',            (select count(*) from focus_points where user_id = p_user),
    'focus_score_history',     (select count(*) from focus_score_history where user_id = p_user),
    'practice_logs',           (select count(*) from practice_logs where student_id = p_user),
    'notes',                   (select count(*) from notes where user_id = p_user),
    'coach_knowledge',         (select count(*) from coach_knowledge where coach_id = p_user),
    'coach_messages',          (select count(*) from coach_messages where student_id = p_user or coach_id = p_user),
    'notifications',           (select count(*) from notifications where user_id = p_user),
    'user_events',             (select count(*) from user_events where user_id = p_user),
    'push_tokens',             (select count(*) from push_tokens where user_id = p_user),
    'attendance_responses',    (select count(*) from attendance_responses where student_id = p_user),
    'unmatched_recordings',    (select count(*) from unmatched_recordings where user_id = p_user),
    'couples_left',            (select count(*) from couples where p_user in (user_a_id, user_b_id))
  ) into v_counts;

  if p_dry_run then
    return jsonb_build_object(
      'dry_run', true, 'user_id', p_user, 'email', v_email, 'role', v_role, 'counts', v_counts
    );
  end if;

  -- 1. The focus points that name a lesson about to be deleted. NO ACTION, so
  --    they have to move first — their own go, anyone else's is only unlinked.
  delete from focus_points
   where user_id = p_user
     and class_input_id in (select id from class_inputs where student_id = p_user);
  update focus_points
     set class_input_id = null
   where class_input_id in (select id from class_inputs where student_id = p_user);

  -- 2. Lessons that are ABOUT this person, taught by someone else. A private
  --    lesson's transcript is a recording of them, so it goes with them; this
  --    also clears the NO ACTION reference that would otherwise refuse the
  --    delete outright.
  delete from class_inputs where student_id = p_user;

  -- 3. Group lessons stay for the other dancers — the person is taken out of
  --    them instead.
  update class_inputs
     set student_ids = array_remove(student_ids, p_user)
   where student_ids @> array[p_user];

  -- 4. Private recordings OF this person, taught by someone else. Same rule as
  --    their class_inputs above — and the constraint leaves no choice:
  --    class_recordings_private_has_student forbids a private recording with a
  --    null student, which is what the SET NULL foreign key would produce.
  delete from class_recordings where student_id = p_user and lesson_type = 'private';
  update class_recordings set student_id = null where student_id = p_user;

  -- 5. The partnership OUTLIVES the person: the couple ends (unpaired_at), the
  --    member is blanked, and its lessons, shared points and practice stay
  --    with the partner (or, for a guest couple, 30 days for the guest:
  --    purge_ended_guest_couples) and the coach. The partner is told, as after
  --    a split.
  insert into notifications (user_id, type, title, body, data)
  select case when c.user_a_id = p_user then c.user_b_id else c.user_a_id end,
         'couple_unpaired', 'Couple ended', 'Your dance partnership has ended.',
         jsonb_build_object('couple_id', c.id)
    from couples c
   where p_user in (c.user_a_id, c.user_b_id) and c.unpaired_at is null
     and (case when c.user_a_id = p_user then c.user_b_id else c.user_a_id end) is not null;
  update users set couple_id = null
   where couple_id in (select id from couples where p_user in (user_a_id, user_b_id));
  delete from couple_focus_locks
   where couple_id in (select id from couples where p_user in (user_a_id, user_b_id));
  update couples
     set user_a_id = case when user_a_id = p_user then null else user_a_id end,
         user_b_id = case when user_b_id = p_user then null else user_b_id end,
         leader_user_id = case when leader_user_id = p_user then null else leader_user_id end,
         unpaired_at = case when p_user in (user_a_id, user_b_id) then coalesce(unpaired_at, now()) else unpaired_at end
   where p_user in (user_a_id, user_b_id) or leader_user_id = p_user;
  delete from couple_requests
   where requester_id = p_user or target_id = p_user or proposed_leader_id = p_user;

  -- 6. A partner's focus point can be an alias of, or a merge candidate for,
  --    one of this person's — that is what merging a couple's two plans leaves
  --    behind. Both references are NO ACTION and would refuse the cascade.
  --    The partner keeps their focus point; it simply stops pointing at a row
  --    that no longer exists.
  update focus_points
     set alias_of = null
   where alias_of in (select id from focus_points where user_id = p_user)
     and user_id <> p_user;
  update focus_points
     set merge_candidate_id = null
   where merge_candidate_id in (select id from focus_points where user_id = p_user)
     and user_id <> p_user;

  -- 7. The remaining NO ACTION references: the "edited by" / "approved by"
  --    audit stamps, which have no business keeping an erased person's id
  --    alive.
  update class_inputs set admin_approved_by = null where admin_approved_by = p_user;
  delete from class_input_edits where edited_by = p_user;
  delete from focus_point_edits where edited_by = p_user;

  -- 8. The account. public.users.id references auth.users on delete cascade,
  --    so one delete takes the profile and every table keyed to it.
  delete from auth.users where id = p_user;

  insert into public.data_erasures (subject_id, subject_email, subject_role, requested_by, deleted)
  values (p_user, v_email, v_role, p_requested_by, v_counts);

  return jsonb_build_object(
    'dry_run', false, 'user_id', p_user, 'email', v_email, 'role', v_role, 'counts', v_counts
  );
end;
$function$;

-- ─── Grants ──────────────────────────────────────────────────────────────────
-- Nothing here is for a visitor without an account but invite_preview.
revoke all on function public.is_parent_account(uuid) from public, anon, authenticated;
revoke all on function public._style_coach_id(uuid, text) from public, anon, authenticated;
revoke all on function public.focus_point_owned_by(uuid, uuid) from public, anon;
revoke all on function public.can_see_couple_points(uuid) from public, anon;
revoke all on function public.kept_couple_points_count(uuid) from public, anon;
revoke all on function public.is_guest_coach(uuid) from public, anon;
revoke all on function public.my_guest_invite_code(uuid) from public, anon;
revoke all on function public.unpair_couple(uuid) from public, anon;
revoke all on function public.add_guest_partner(text, text) from public, anon;
revoke all on function public.claim_guest_invite(text) from public, anon;
revoke all on function public.student_redirect_focus(uuid, text) from public, anon;
revoke all on function public.student_undo_redirect(uuid) from public, anon;
revoke all on function public.coach_create_guest_couple(uuid, text, text) from public, anon;
revoke all on function public.coach_create_couple(uuid, uuid) from public, anon;
revoke all on function public.coach_pending_couple_lessons() from public, anon;
revoke all on function public.coach_set_focus_audience(text, uuid, text, boolean, text, text) from public, anon;
revoke all on function public.coach_couple_guest_detail(uuid) from public, anon;
revoke all on function public.purge_ended_guest_couples() from public, anon, authenticated;
revoke all on function public.erase_user(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.focus_point_owned_by(uuid, uuid) to authenticated;
grant execute on function public.can_see_couple_points(uuid) to authenticated;
grant execute on function public.kept_couple_points_count(uuid) to authenticated;
grant execute on function public.is_guest_coach(uuid) to authenticated;
grant execute on function public.my_guest_invite_code(uuid) to authenticated;
grant execute on function public.unpair_couple(uuid) to authenticated;
grant execute on function public.add_guest_partner(text, text) to authenticated;
grant execute on function public.claim_guest_invite(text) to authenticated;
grant execute on function public.student_redirect_focus(uuid, text) to authenticated;
grant execute on function public.student_undo_redirect(uuid) to authenticated;
grant execute on function public.coach_create_guest_couple(uuid, text, text) to authenticated;
grant execute on function public.coach_create_couple(uuid, uuid) to authenticated;
grant execute on function public.coach_pending_couple_lessons() to authenticated;
grant execute on function public.coach_set_focus_audience(text, uuid, text, boolean, text, text) to authenticated;
grant execute on function public.coach_couple_guest_detail(uuid) to authenticated;


-- NOT IN THIS FILE (app / edge functions):
--   · guestPartner.getMyCouple: drop invite_code from the guest_dancers select,
--     read it with rpc('my_guest_invite_code', { p_guest }).
--   · coachAudience.createGuestCouple: no inviteCode in the result any more.
--   · minor-consent (erase a child): don't delete the child's couples; blank
--     the member and set unpaired_at as erase_user does.
--   · publish-expired-fps must keep skipping student_flag = 'unsure' rows.


-- ─── Test harness ────────────────────────────────────────────────────────────
create temp table t_out(n serial, step text, ok boolean, val text);
grant all on t_out to authenticated, anon; grant usage on sequence t_out_n_seq to authenticated, anon;
create function pg_temp.ck(p_step text, p_ok boolean, p_val text default null) returns void
language sql as $$ insert into t_out(step, ok, val) values (p_step, coalesce(p_ok, false), p_val) $$;

-- Demo coach David Yates (b34fc050…) and his dancers: Emma (latin), Tom (latin),
-- Nina (ballroom), Priya (ballroom), Daniel (ballroom), Sofia (both), the couple
-- Chloé & Lucas (0dc68ee9…); a parent account (users.account_for = 'child').
reset role;
create temp table t_v(k text primary key, v text);
grant all on t_v to authenticated, anon;
create function pg_temp.who(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true) $$;
create function pg_temp.v(p text) returns text language sql as $$ select v from t_v where k = p $$;
insert into t_v values ('parent', (select id::text from users where account_for = 'child' order by created_at limit 1));
insert into t_v values ('t0', now()::text);

-- ── Grants: nothing for a visitor but invite_preview ─────────────────────────
select pg_temp.ck('anon can''t run can_see_couple_points / kept_couple_points_count / is_guest_coach',
  not has_function_privilege('anon', 'public.can_see_couple_points(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.kept_couple_points_count(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.is_guest_coach(uuid)', 'execute')
  and has_function_privilege('anon', 'public.invite_preview(text)', 'execute')
  and has_function_privilege('authenticated', 'public.can_see_couple_points(uuid)', 'execute'));
select pg_temp.ck('class_input_private: no access for the app roles',
  not has_table_privilege('authenticated', 'public.class_input_private', 'select')
  and not has_table_privilege('anon', 'public.class_input_private', 'select'));
select pg_temp.ck('no direct insert/delete policy on couples',
  not exists (select 1 from pg_policies where tablename = 'couples' and cmd in ('INSERT', 'DELETE')));

-- ── Invite codes without unaccent ───────────────────────────────────────────
select pg_temp.ck('codes: Chloé → CHLOE, Юлия → YULIYA, Žofia → ZOFIA, 李 → DANCE',
  new_guest_invite_code('Chloé') like 'CHLOE-______' and new_guest_invite_code('Юлия') like 'YULIYA-______'
  and new_guest_invite_code('Žofia') like 'ZOFIA-______' and new_guest_invite_code('李') like 'DANCE-______',
  new_guest_invite_code('Юлия'));

-- ── Emma adds a guest partner ────────────────────────────────────────────────
select pg_temp.who('77b6b8c1-5043-4a64-bffc-8fb1d19f6f00'); set local role authenticated;
insert into t_v select 'emma_add', add_guest_partner('Chloé', 'follower')::text;
select pg_temp.ck('add_guest_partner: code from the folded name', (pg_temp.v('emma_add')::jsonb ->> 'invite_code') like 'CHLOE-%', pg_temp.v('emma_add'));
do $$ begin
  perform invite_code from guest_dancers;
  perform pg_temp.ck('the dancer can''t select invite_code directly', false);
exception when others then perform pg_temp.ck('the dancer can''t select invite_code directly', true, sqlerrm); end $$;
select pg_temp.ck('the dancer reads her guest (name) and the code through my_guest_invite_code',
  (select first_name from guest_dancers where id = (pg_temp.v('emma_add')::jsonb ->> 'guest_id')::uuid) = 'Chloé'
  and my_guest_invite_code((pg_temp.v('emma_add')::jsonb ->> 'guest_id')::uuid) = pg_temp.v('emma_add')::jsonb ->> 'invite_code');
reset role;
select pg_temp.ck('no "You are paired" to the dancer who added the guest', count(*) = 0, count(*)::text)
  from notifications where user_id = '77b6b8c1-5043-4a64-bffc-8fb1d19f6f00' and type = 'couple_paired' and created_at >= pg_temp.v('t0')::timestamptz;
select pg_temp.ck('guest couple takes Emma''s latin coach only', latin_couple_coach_id = 'b34fc050-3431-49e7-bf8f-0df0560dcbe3' and ballroom_couple_coach_id is null and does_latin and not does_ballroom)
  from couples where id = (pg_temp.v('emma_add')::jsonb ->> 'couple_id')::uuid;

select pg_temp.who('b34fc050-3431-49e7-bf8f-0df0560dcbe3'); set local role authenticated;
do $$ begin
  perform invite_code from guest_dancers;
  perform pg_temp.ck('the coach can''t read the invite code', false);
exception when others then perform pg_temp.ck('the coach can''t read the invite code', true, sqlerrm); end $$;
select pg_temp.ck('the coach still reads the guest''s name and role', first_name = 'Chloé' and role = 'follower')
  from guest_dancers where id = (pg_temp.v('emma_add')::jsonb ->> 'guest_id')::uuid;
select pg_temp.ck('…but not through my_guest_invite_code', my_guest_invite_code((pg_temp.v('emma_add')::jsonb ->> 'guest_id')::uuid) is null);
reset role;

-- ── Ending a guest couple: only its dancer ───────────────────────────────────
select pg_temp.who('b10d5284-0c1c-4664-a935-6355907a17b6'); set local role authenticated;
do $$ begin
  perform unpair_couple((pg_temp.v('emma_add')::jsonb ->> 'couple_id')::uuid);
  perform pg_temp.ck('a stranger can''t end a guest couple', false);
exception when others then perform pg_temp.ck('a stranger can''t end a guest couple', true, sqlerrm); end $$;
do $$ begin
  insert into couples (user_a_id, user_b_id, leader_user_id) values ('b10d5284-0c1c-4664-a935-6355907a17b6', '88b44067-443e-4aa9-9466-d764cae42016', 'b10d5284-0c1c-4664-a935-6355907a17b6');
  perform pg_temp.ck('no direct couple insert', false);
exception when others then perform pg_temp.ck('no direct couple insert', true, sqlerrm); end $$;
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true); set local role anon;
do $$ begin
  perform unpair_couple((pg_temp.v('emma_add')::jsonb ->> 'couple_id')::uuid);
  perform pg_temp.ck('no one signed out can end a couple', false);
exception when others then perform pg_temp.ck('no one signed out can end a couple', true, sqlerrm); end $$;
reset role;
select pg_temp.who('77b6b8c1-5043-4a64-bffc-8fb1d19f6f00'); set local role authenticated;
delete from couples where id = (pg_temp.v('emma_add')::jsonb ->> 'couple_id')::uuid;
reset role;
select pg_temp.ck('a dancer''s direct delete does nothing', exists (select 1 from couples where id = (pg_temp.v('emma_add')::jsonb ->> 'couple_id')::uuid));

-- ── Invite preview ───────────────────────────────────────────────────────────
select set_config('request.headers', '{"x-forwarded-for":"1.2.3.4, 203.0.113.9"}', true);
select set_config('request.jwt.claims', '{"role":"anon"}', true); set local role anon;
insert into t_v select 'preview', invite_preview(pg_temp.v('emma_add')::jsonb ->> 'invite_code')::text;
reset role;
select pg_temp.ck('invite_preview: names and counts, no own_points',
  (pg_temp.v('preview')::jsonb ->> 'guest_first_name') = 'Chloé' and not (pg_temp.v('preview')::jsonb ? 'own_points'), pg_temp.v('preview'));
select pg_temp.ck('rate limit keys on the address the gateway appended, not the first one', ip = '203.0.113.9', ip)
  from invite_preview_attempts order by at desc limit 1;
select set_config('request.headers', '', true);

-- ── Claiming: who may, and only while the couple is on ──────────────────────
select pg_temp.who('88b44067-443e-4aa9-9466-d764cae42016'); set local role authenticated;
insert into t_v select 'nina_max', add_guest_partner('Max', 'leader')::text;
select unpair_couple((pg_temp.v('nina_max')::jsonb ->> 'couple_id')::uuid);
reset role;
select pg_temp.who('b10d5284-0c1c-4664-a935-6355907a17b6'); set local role authenticated;
do $$ begin
  perform claim_guest_invite(pg_temp.v('nina_max')::jsonb ->> 'invite_code');
  perform pg_temp.ck('a code of an ended couple can''t be claimed', false);
exception when others then perform pg_temp.ck('a code of an ended couple can''t be claimed', sqlerrm like '%ended%', sqlerrm); end $$;
reset role;
select pg_temp.who('b34fc050-3431-49e7-bf8f-0df0560dcbe3'); set local role authenticated;
do $$ begin
  perform claim_guest_invite(pg_temp.v('emma_add')::jsonb ->> 'invite_code');
  perform pg_temp.ck('a coach can''t claim an invite', false);
exception when others then perform pg_temp.ck('a coach can''t claim an invite', true, sqlerrm); end $$;
reset role;
select pg_temp.who(pg_temp.v('parent')::uuid); set local role authenticated;
do $$ begin
  perform claim_guest_invite(pg_temp.v('emma_add')::jsonb ->> 'invite_code');
  perform pg_temp.ck('a parent account can''t claim an invite', false);
exception when others then perform pg_temp.ck('a parent account can''t claim an invite', true, sqlerrm); end $$;
do $$ begin
  perform add_guest_partner('Kid', 'leader');
  perform pg_temp.ck('a parent account can''t add a guest partner', false);
exception when others then perform pg_temp.ck('a parent account can''t add a guest partner', true, sqlerrm); end $$;
reset role;
select pg_temp.who('b10d5284-0c1c-4664-a935-6355907a17b6'); set local role authenticated;
insert into t_v select 'tom_claim', claim_guest_invite(pg_temp.v('emma_add')::jsonb ->> 'invite_code')::text;
reset role;
select pg_temp.ck('Tom takes the guest''s place', user_b_id = 'b10d5284-0c1c-4664-a935-6355907a17b6' and guest_id is null and can_see_couple_points(id))
  from couples where id = (pg_temp.v('emma_add')::jsonb ->> 'couple_id')::uuid;

-- ── The "?" on a couple lesson (Emma & Tom, both accounts) ───────────────────
insert into class_inputs (id, user_id, lesson_type, status, couple_id, coach_released_at, created_at)
values ('c1000000-0000-4000-8000-000000000001', 'b34fc050-3431-49e7-bf8f-0df0560dcbe3', 'couple', 'scored',
        (pg_temp.v('emma_add')::jsonb ->> 'couple_id')::uuid, now(), now() - interval '1 hour');
insert into focus_points (id, user_id, name, tier, status, is_other, class_input_id, dance, coach_review_deadline) values
 ('f1000000-0000-4000-8000-000000000001', '77b6b8c1-5043-4a64-bffc-8fb1d19f6f00', 'Q unsure', 'important', 'active', false, 'c1000000-0000-4000-8000-000000000001', array['Rumba'], null),
 ('f1000000-0000-4000-8000-000000000002', '77b6b8c1-5043-4a64-bffc-8fb1d19f6f00', 'Q couple', 'important', 'pending_coach', false, 'c1000000-0000-4000-8000-000000000001', array['Rumba'], null),
 ('f1000000-0000-4000-8000-000000000003', '77b6b8c1-5043-4a64-bffc-8fb1d19f6f00', 'Q partner', 'important', 'active', false, 'c1000000-0000-4000-8000-000000000001', array['Rumba'], null),
 ('f1000000-0000-4000-8000-000000000004', '77b6b8c1-5043-4a64-bffc-8fb1d19f6f00', 'Q coach acts', 'important', 'active', false, 'c1000000-0000-4000-8000-000000000001', array['Rumba'], null);

select pg_temp.who('77b6b8c1-5043-4a64-bffc-8fb1d19f6f00'); set local role authenticated;
select student_redirect_focus('f1000000-0000-4000-8000-000000000001', 'unsure');
do $$ begin
  perform student_redirect_focus('f1000000-0000-4000-8000-000000000001', 'unsure');
  perform pg_temp.ck('"unsure" twice is refused', false);
exception when others then perform pg_temp.ck('"unsure" twice is refused', true, sqlerrm); end $$;
select student_redirect_focus('f1000000-0000-4000-8000-000000000002', 'couple');
do $$ begin
  perform student_redirect_focus('f1000000-0000-4000-8000-000000000002', 'couple');
  perform pg_temp.ck('"couple" twice is refused (no duplicate)', false);
exception when others then perform pg_temp.ck('"couple" twice is refused (no duplicate)', true, sqlerrm); end $$;
select student_redirect_focus('f1000000-0000-4000-8000-000000000003', 'partner');
select student_redirect_focus('f1000000-0000-4000-8000-000000000004', 'unsure');
reset role;
select pg_temp.ck('"couple" makes one shared point, pending WITH a review deadline',
  count(*) = 1 and bool_and(status = 'pending_coach' and coach_review_deadline is not null), count(*)::text)
  from couple_focus_points where couple_id = (pg_temp.v('emma_add')::jsonb ->> 'couple_id')::uuid and name = 'Q couple';
select pg_temp.ck('"partner" hands it to Tom', user_id = 'b10d5284-0c1c-4664-a935-6355907a17b6')
  from focus_points where id = 'f1000000-0000-4000-8000-000000000003';

select pg_temp.who('b34fc050-3431-49e7-bf8f-0df0560dcbe3'); set local role authenticated;
insert into t_v select 'pending', coach_pending_couple_lessons()::text;
reset role;
select pg_temp.ck('the coach sees the "unsure" point (no deadline) with its flag',
  exists (select 1 from jsonb_array_elements(pg_temp.v('pending')::jsonb) l, jsonb_array_elements(l -> 'points') p
           where p ->> 'id' = 'f1000000-0000-4000-8000-000000000001' and p ->> 'student_flag' = 'unsure'));
select pg_temp.ck('…and the couple point', exists (select 1 from jsonb_array_elements(pg_temp.v('pending')::jsonb) l, jsonb_array_elements(l -> 'points') p
           where p ->> 'table' = 'couple_focus_points' and p ->> 'name' = 'Q couple'));

-- Tom practises the point Emma sent him → her undo is refused.
select pg_temp.who('b10d5284-0c1c-4664-a935-6355907a17b6'); set local role authenticated;
insert into practice_logs (student_id, focus_point_id, duration_minutes, rating, started_at, completed_at)
values ('b10d5284-0c1c-4664-a935-6355907a17b6', 'f1000000-0000-4000-8000-000000000003', 5, 'good', now(), now());
reset role;
-- The coach acts on f4 and on the couple point.
select pg_temp.who('b34fc050-3431-49e7-bf8f-0df0560dcbe3'); set local role authenticated;
select coach_set_focus_audience('focus_points', 'f1000000-0000-4000-8000-000000000004', 'a', true);
select coach_set_focus_audience('couple_focus_points',
  (select id from couple_focus_points where name = 'Q couple' and couple_id = (pg_temp.v('emma_add')::jsonb ->> 'couple_id')::uuid), 'couple', true);
reset role;
select pg_temp.who('77b6b8c1-5043-4a64-bffc-8fb1d19f6f00'); set local role authenticated;
do $$ begin
  perform student_undo_redirect('f1000000-0000-4000-8000-000000000003');
  perform pg_temp.ck('undo refused once the partner practised it', false);
exception when others then perform pg_temp.ck('undo refused once the partner practised it', true, sqlerrm); end $$;
do $$ begin
  perform student_undo_redirect('f1000000-0000-4000-8000-000000000004');
  perform pg_temp.ck('undo refused once the coach decided', false);
exception when others then perform pg_temp.ck('undo refused once the coach decided', true, sqlerrm); end $$;
do $$ begin
  perform student_undo_redirect('f1000000-0000-4000-8000-000000000002');
  perform pg_temp.ck('undo refused once the coach approved the couple point', false);
exception when others then perform pg_temp.ck('undo refused once the coach approved the couple point', true, sqlerrm); end $$;
select student_undo_redirect('f1000000-0000-4000-8000-000000000001');
reset role;
select pg_temp.ck('undo of an untouched "unsure" gives the point back as it was',
  status = 'active' and student_flag is null and redirected_at is null and user_id = '77b6b8c1-5043-4a64-bffc-8fb1d19f6f00', status)
  from focus_points where id = 'f1000000-0000-4000-8000-000000000001';
select pg_temp.ck('the couple point survived (approved)', status = 'active' and not is_deleted)
  from couple_focus_points where name = 'Q couple' and couple_id = (pg_temp.v('emma_add')::jsonb ->> 'couple_id')::uuid;

-- ── Nina's guest couple: coaches per style, the coach's page per style ───────
select pg_temp.who('88b44067-443e-4aa9-9466-d764cae42016'); set local role authenticated;
insert into t_v select 'nina_ana', add_guest_partner('Ana', 'leader')::text;
insert into t_v select 'nina_profile', get_student_profile('88b44067-443e-4aa9-9466-d764cae42016')::text;
insert into t_v select 'nina_all', get_all_focus_points('88b44067-443e-4aa9-9466-d764cae42016')::text;
do $$ begin
  perform * from class_input_private;
  perform pg_temp.ck('a dancer can''t read class_input_private', false);
exception when others then perform pg_temp.ck('a dancer can''t read class_input_private', true, sqlerrm); end $$;
reset role;
select pg_temp.ck('Nina''s guest couple: ballroom coach David, no latin coach',
  ballroom_couple_coach_id = 'b34fc050-3431-49e7-bf8f-0df0560dcbe3' and latin_couple_coach_id is null)
  from couples where id = (pg_temp.v('nina_ana')::jsonb ->> 'couple_id')::uuid;
select pg_temp.ck('get_student_profile flags the guest partner',
  (pg_temp.v('nina_profile')::jsonb -> 'couple' ->> 'isGuest')::boolean
  and pg_temp.v('nina_profile')::jsonb -> 'couple' -> 'partner' ->> 'name' = 'Ana'
  and pg_temp.v('nina_profile')::jsonb -> 'couple' -> 'guest' ->> 'firstName' = 'Ana',
  pg_temp.v('nina_profile')::jsonb -> 'couple' ->> 'partner');
select pg_temp.ck('get_all_focus_points: isGuest, no shared points visible',
  (pg_temp.v('nina_all')::jsonb -> 'couple' ->> 'isGuest')::boolean
  and not (pg_temp.v('nina_all')::jsonb -> 'couple' ->> 'canSeePoints')::boolean,
  pg_temp.v('nina_all')::jsonb ->> 'couple');
insert into focus_points (id, user_id, name, tier, status, is_other, class_input_id, dance) values
 ('f2000000-0000-4000-8000-000000000001', '88b44067-443e-4aa9-9466-d764cae42016', 'N latin', 'important', 'active', false, null, array['Rumba']),
 ('f2000000-0000-4000-8000-000000000002', '88b44067-443e-4aa9-9466-d764cae42016', 'N ballroom', 'important', 'active', false, null, array['Waltz']);
select pg_temp.who('b34fc050-3431-49e7-bf8f-0df0560dcbe3'); set local role authenticated;
insert into t_v select 'detail', coach_couple_guest_detail((pg_temp.v('nina_ana')::jsonb ->> 'couple_id')::uuid)::text;
reset role;
select pg_temp.ck('guest page: the ballroom coach sees the ballroom point, not the latin one',
  exists (select 1 from jsonb_array_elements(pg_temp.v('detail')::jsonb -> 'dancer_points') p where p ->> 'name' = 'N ballroom')
  and not exists (select 1 from jsonb_array_elements(pg_temp.v('detail')::jsonb -> 'dancer_points') p where p ->> 'name' = 'N latin'));

-- A guest couple's lesson: the guest's part of the extraction leaves raw_ai_json.
insert into class_inputs (id, user_id, lesson_type, status, couple_id, coach_released_at, created_at, raw_ai_json)
values ('c1000000-0000-4000-8000-000000000002', 'b34fc050-3431-49e7-bf8f-0df0560dcbe3', 'couple', 'scored',
        (pg_temp.v('nina_ana')::jsonb ->> 'couple_id')::uuid, now(), now(),
        jsonb_build_object('coach', 'x',
          'students', jsonb_build_array(jsonb_build_object('student_id', '88b44067-443e-4aa9-9466-d764cae42016', 'focus_points', '[]'::jsonb),
                                        jsonb_build_object('student_id', 'guest:' || (pg_temp.v('nina_ana')::jsonb ->> 'guest_id'), 'focus_points', '[1]'::jsonb)),
          'shared_focus_points', '[{"title":"frame"}]'::jsonb));
select _move_guest_raw_ai('c1000000-0000-4000-8000-000000000002', true);
select pg_temp.ck('raw_ai_json keeps only the account dancer, no shared block',
  jsonb_array_length(raw_ai_json -> 'students') = 1 and raw_ai_json -> 'shared_focus_points' = '[]'::jsonb, raw_ai_json::text)
  from class_inputs where id = 'c1000000-0000-4000-8000-000000000002';
select pg_temp.ck('class_input_private holds the guest entry and the shared block',
  jsonb_array_length(raw_ai -> 'students') = 1 and raw_ai -> 'shared_focus_points' -> 0 ->> 'title' = 'frame', raw_ai::text)
  from class_input_private where class_input_id = 'c1000000-0000-4000-8000-000000000002';

-- ── The coach creates couples ───────────────────────────────────────────────
select pg_temp.who('b34fc050-3431-49e7-bf8f-0df0560dcbe3'); set local role authenticated;
insert into t_v select 'priya', coach_create_guest_couple('04fd469d-9e3b-4b9d-92e9-ff8a161b6ec4', 'Leo', 'leader')::text;
insert into t_v select 'req1', coach_create_couple('f87d18fb-2a93-4c1c-96b3-061538592181', '0a797dc9-9ade-44ca-934d-69962a5feb67')::text;
insert into t_v select 'req2', coach_create_couple('0a797dc9-9ade-44ca-934d-69962a5feb67', 'f87d18fb-2a93-4c1c-96b3-061538592181')::text;
reset role;
select pg_temp.ck('coach_create_guest_couple gives the coach no invite code', not (pg_temp.v('priya')::jsonb ? 'invite_code'), pg_temp.v('priya'));
select pg_temp.ck('…the ballroom-only student''s couple gets the ballroom slot only',
  ballroom_couple_coach_id = 'b34fc050-3431-49e7-bf8f-0df0560dcbe3' and latin_couple_coach_id is null)
  from couples where id = (pg_temp.v('priya')::jsonb ->> 'couple_id')::uuid;
select pg_temp.ck('…and the student hears "You are paired"', count(*) = 1, count(*)::text)
  from notifications where user_id = '04fd469d-9e3b-4b9d-92e9-ff8a161b6ec4' and type = 'couple_paired' and created_at >= pg_temp.v('t0')::timestamptz;
select pg_temp.ck('coach_create_couple twice: one request',
  pg_temp.v('req1')::jsonb ->> 'request_id' = pg_temp.v('req2')::jsonb ->> 'request_id'
  and (pg_temp.v('req2')::jsonb ->> 'existing')::boolean, pg_temp.v('req2'));

-- ── 30 days after Nina's first guest couple (Max) ended ──────────────────────
update couples set unpaired_at = now() - interval '31 days' where id = (pg_temp.v('nina_max')::jsonb ->> 'couple_id')::uuid;
insert into class_inputs (id, user_id, lesson_type, status, couple_id, coach_released_at, created_at, raw_ai_json)
values ('c1000000-0000-4000-8000-000000000003', 'b34fc050-3431-49e7-bf8f-0df0560dcbe3', 'couple', 'scored',
        (pg_temp.v('nina_max')::jsonb ->> 'couple_id')::uuid, now(), now() - interval '40 days',
        jsonb_build_object('students', jsonb_build_array(jsonb_build_object('student_id', 'guest:x')), 'shared_focus_points', '[]'::jsonb));
insert into class_input_private (class_input_id, raw_ai) values ('c1000000-0000-4000-8000-000000000003', '{"students":[{"student_id":"guest:x"}]}');
insert into focus_points (id, guest_id, name, tier, status, is_other, class_input_id)
values ('f3000000-0000-4000-8000-000000000001', (pg_temp.v('nina_max')::jsonb ->> 'guest_id')::uuid, 'Max own', 'important', 'active', false, 'c1000000-0000-4000-8000-000000000003');
insert into couple_focus_points (couple_id, name, status, class_input_id)
values ((pg_temp.v('nina_max')::jsonb ->> 'couple_id')::uuid, 'Max shared', 'active', 'c1000000-0000-4000-8000-000000000003');
insert into guest_dancers (id, first_name, role, invite_code, created_at)
values ('9a000000-0000-4000-8000-000000000001', 'Orphan', 'leader', 'ORPHAN-TEST01', now() - interval '2 days');
insert into t_v values ('t1', clock_timestamp()::text);
select purge_ended_guest_couples();
select pg_temp.ck('purge: the couple row stays (lessons keep their couple)',
  exists (select 1 from couples where id = (pg_temp.v('nina_max')::jsonb ->> 'couple_id')::uuid and guest_id is null)
  and (select couple_id from class_inputs where id = 'c1000000-0000-4000-8000-000000000003') = (pg_temp.v('nina_max')::jsonb ->> 'couple_id')::uuid);
select pg_temp.ck('purge: guest, their points, shared points and private extraction gone',
  not exists (select 1 from guest_dancers where id = (pg_temp.v('nina_max')::jsonb ->> 'guest_id')::uuid)
  and not exists (select 1 from focus_points where id = 'f3000000-0000-4000-8000-000000000001')
  and not exists (select 1 from couple_focus_points where couple_id = (pg_temp.v('nina_max')::jsonb ->> 'couple_id')::uuid)
  and not exists (select 1 from class_input_private where class_input_id = 'c1000000-0000-4000-8000-000000000003')
  and (select jsonb_array_length(raw_ai_json -> 'students') from class_inputs where id = 'c1000000-0000-4000-8000-000000000003') = 0);
select pg_temp.ck('purge: no "Couple ended" a month later', count(*) = 0, count(*)::text)
  from notifications where type = 'couple_unpaired' and user_id = '88b44067-443e-4aa9-9466-d764cae42016'
   and created_at >= pg_temp.v('t0')::timestamptz;
select pg_temp.ck('purge: an orphan guest goes', not exists (select 1 from guest_dancers where id = '9a000000-0000-4000-8000-000000000001'));
select pg_temp.ck('purge: the live guest couples are untouched',
  exists (select 1 from couples where id = (pg_temp.v('nina_ana')::jsonb ->> 'couple_id')::uuid and guest_id is not null));

-- ── Erasing Lucas: Chloé keeps the couple ────────────────────────────────────
select erase_user('87362ec7-5100-432d-a6d4-993363d07bbd', false, 'test');
select pg_temp.ck('erase: the couple survives, ended, Lucas blanked',
  unpaired_at is not null and '87362ec7-5100-432d-a6d4-993363d07bbd' not in (coalesce(user_a_id, '00000000-0000-0000-0000-000000000000'), coalesce(user_b_id, '00000000-0000-0000-0000-000000000000'))
  and '39874feb-1e3d-4a01-9134-7d8efbe11bcb' in (user_a_id, user_b_id) and can_see_couple_points(id))
  from couples where id = '0dc68ee9-da1b-4dea-b455-2389aa36765f';
select pg_temp.ck('erase: Chloé is told and unlinked',
  (select couple_id from users where id = '39874feb-1e3d-4a01-9134-7d8efbe11bcb') is null
  and exists (select 1 from notifications where user_id = '39874feb-1e3d-4a01-9134-7d8efbe11bcb' and type = 'couple_unpaired' and created_at >= pg_temp.v('t0')::timestamptz));


reset role;
do $$ declare v text; begin
  select string_agg(n || ' ' || step || coalesce(' [' || val || ']', ''), E'\n' order by n) into v from t_out where not ok;
  if v is not null then raise exception E'FAILED:\n%', v; end if;
end $$;
select n, step, ok, val from t_out order by n;
rollback;
