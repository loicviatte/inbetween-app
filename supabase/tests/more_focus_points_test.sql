-- More focus points — server test. Runs the migration and the checks in ONE
-- transaction and rolls back: nothing is kept. Uses the demo dancer Nina Farrow.
-- Run: Management API /database/query with this file (see scripts/go-live).
begin;
-- (migration 20261209d inlined below)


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

-- ─── Readiness: base only, plus the bonus and the locked count ───────────────
-- Same output as before for lessons without a cycle; new keys: cycleId,
-- baseCount, bonus[], bonusTotal, bonusDone, bonusCount, lockedCount, plus,
-- unlockedAt, unlockSeen, levelOffer, coachRequestId.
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
            AND fp.status <> 'past'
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
    SELECT fp.id, fp.name, fp.tier, fp.train_target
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
      (CASE fps.tier WHEN 'critical' THEN 0 WHEN 'important' THEN 1 WHEN 'supporting' THEN 2 ELSE 99 END) AS tier_order
    FROM fps
    LEFT JOIN counts c ON c.focus_point_id = fps.id
  )
  SELECT
    COALESCE(jsonb_agg(
      jsonb_build_object('focusPointId', id, 'name', name, 'tier', tier, 'target', target, 'done', done)
      ORDER BY tier_order, id
    ), '[]'::jsonb),
    COALESCE(sum(target), 0),
    COALESCE(sum(done), 0)
    INTO v_focuses, v_target_sum, v_done_sum
  FROM rows;

  IF v_focuses IS NULL OR jsonb_array_length(v_focuses) = 0 THEN
    RETURN NULL;
  END IF;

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
    v_locked := CASE WHEN v_cycle.unlocked_at IS NULL THEN v_cycle.bonus_count ELSE 0 END;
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
    'plus',             (v_cycle.unlocked_at IS NOT NULL AND jsonb_array_length(v_bonus) > 0),
    'unlockedAt',       v_cycle.unlocked_at,
    'unlockSeen',       (v_cycle.unlock_seen_at IS NOT NULL),
    'levelOffer',       v_offer,
    'coachRequestId',   v_request,
    'lastClassDate',    v_last.created_at,
    'focuses',          v_focuses,
    'percent',          CASE WHEN v_target_sum > 0 THEN round((v_done_sum::numeric / v_target_sum) * 100)::int ELSE 0 END,
    'minutesRemaining', GREATEST(0, v_target_sum - v_done_sum) * 7
  );
END;
$function$;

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

create temp table t_out(n serial, step text, val text);
grant all on t_out to authenticated; grant usage on sequence t_out_n_seq to authenticated;
insert into focus_points (user_id, name, tier, status, is_other, class_input_id, dance) values
  ('88b44067-443e-4aa9-9466-d764cae42016','Test other one','supporting','past',true,'2c6375c1-d4f5-4031-89cc-58e4433b2fd9'::uuid,array['Waltz']),
  ('88b44067-443e-4aa9-9466-d764cae42016','Test other two','supporting','past',true,'2c6375c1-d4f5-4031-89cc-58e4433b2fd9'::uuid,array['Waltz']),
  ('88b44067-443e-4aa9-9466-d764cae42016','Test other three','supporting','past',true,'2c6375c1-d4f5-4031-89cc-58e4433b2fd9'::uuid,array['Waltz']);
select start_focus_cycle('88b44067-443e-4aa9-9466-d764cae42016', '2c6375c1-d4f5-4031-89cc-58e4433b2fd9'::uuid, 'ballroom');
insert into t_out(step,val) select 'cycle', base_count||' base / '||bonus_count||' bonus ('||mode||')' from focus_cycles where id=(select id from focus_cycles where user_id='88b44067-443e-4aa9-9466-d764cae42016' and class_input_id='2c6375c1-d4f5-4031-89cc-58e4433b2fd9'::uuid);
insert into t_out(step,val) select 'start again = same cycle', (start_focus_cycle('88b44067-443e-4aa9-9466-d764cae42016', '2c6375c1-d4f5-4031-89cc-58e4433b2fd9'::uuid, 'ballroom') = (select id from focus_cycles where user_id='88b44067-443e-4aa9-9466-d764cae42016' and class_input_id='2c6375c1-d4f5-4031-89cc-58e4433b2fd9'::uuid))::text;
insert into t_out(step,val) select 'progress', done_sum||'/'||target_sum||' left '||sessions_left||' pct '||percent from focus_cycle_progress((select id from focus_cycles where user_id='88b44067-443e-4aa9-9466-d764cae42016' and class_input_id='2c6375c1-d4f5-4031-89cc-58e4433b2fd9'::uuid));
update focus_points set is_other=false, status='locked', focus_role='bonus', subtitle='prepared', train_target=2
 where id in (select id from focus_points where user_id='88b44067-443e-4aa9-9466-d764cae42016' and class_input_id='2c6375c1-d4f5-4031-89cc-58e4433b2fd9'::uuid and is_other order by name limit 2);
update focus_cycles set bonus_prepared_at=now() where id=(select id from focus_cycles where user_id='88b44067-443e-4aa9-9466-d764cae42016' and class_input_id='2c6375c1-d4f5-4031-89cc-58e4433b2fd9'::uuid);
insert into t_out(step,val) select 'progress before sessions', done_sum||'/'||target_sum||' pct '||percent from focus_cycle_progress((select id from focus_cycles where user_id='88b44067-443e-4aa9-9466-d764cae42016' and class_input_id='2c6375c1-d4f5-4031-89cc-58e4433b2fd9'::uuid));
insert into practice_logs (student_id, focus_point_id, duration_minutes, rating, started_at, completed_at)
select '88b44067-443e-4aa9-9466-d764cae42016', f.id, 6, 'good', now() - interval '1 hour', now() - interval '50 minutes'
  from focus_points f, generate_series(1, 3) g
 where f.user_id='88b44067-443e-4aa9-9466-d764cae42016' and f.class_input_id='2c6375c1-d4f5-4031-89cc-58e4433b2fd9'::uuid and f.focus_role='base'
   and g <= coalesce(f.train_target, case when f.tier='critical' then 3 else 2 end);
insert into t_out(step,val) select 'progress after sessions', done_sum||'/'||target_sum||' pct '||percent from focus_cycle_progress((select id from focus_cycles where user_id='88b44067-443e-4aa9-9466-d764cae42016' and class_input_id='2c6375c1-d4f5-4031-89cc-58e4433b2fd9'::uuid));
insert into t_out(step,val) select 'unlocked by the trigger', (unlocked_at is not null)::text from focus_cycles where id=(select id from focus_cycles where user_id='88b44067-443e-4aa9-9466-d764cae42016' and class_input_id='2c6375c1-d4f5-4031-89cc-58e4433b2fd9'::uuid);
select set_config('request.jwt.claims', '{"sub":"88b44067-443e-4aa9-9466-d764cae42016","role":"authenticated"}', true); set local role authenticated;
insert into t_out(step,val) select 'dancer reads locked rows', count(*)::text from focus_points where user_id='88b44067-443e-4aa9-9466-d764cae42016' and status='locked';
reset role;
select set_config('request.jwt.claims', '{"sub":"b34fc050-3431-49e7-bf8f-0df0560dcbe3","role":"authenticated"}', true); set local role authenticated;
insert into t_out(step,val) select 'coach reads locked rows', count(*)::text from focus_points where user_id='88b44067-443e-4aa9-9466-d764cae42016' and status='locked';
insert into t_out(step,val) select 'readiness before unlock', (r->>'percent')||'% locked='||(r->>'lockedCount')||' plus='||(r->>'plus') from (select get_lesson_readiness('88b44067-443e-4aa9-9466-d764cae42016', null) r) x;
reset role;
insert into t_out(step,val) select 'unlock', unlock_bonus_if_complete((select id from focus_cycles where user_id='88b44067-443e-4aa9-9466-d764cae42016' and class_input_id='2c6375c1-d4f5-4031-89cc-58e4433b2fd9'::uuid))::text;
insert into t_out(step,val) select 'unlock again', unlock_bonus_if_complete((select id from focus_cycles where user_id='88b44067-443e-4aa9-9466-d764cae42016' and class_input_id='2c6375c1-d4f5-4031-89cc-58e4433b2fd9'::uuid))::text;
select set_config('request.jwt.claims', '{"sub":"b34fc050-3431-49e7-bf8f-0df0560dcbe3","role":"authenticated"}', true); set local role authenticated;
insert into t_out(step,val) select 'readiness after unlock', (r->>'percent')||'% plus='||(r->>'plus')||' bonus='||(r->>'bonusCount')||' '||(r->>'bonusDone')||'/'||(r->>'bonusTotal')||' locked='||(r->>'lockedCount') from (select get_lesson_readiness('88b44067-443e-4aa9-9466-d764cae42016', null) r) x;
reset role;
select step, val from t_out order by n;
rollback;