-- Competitions, step 2: results imports, the focus-point pause, the daily job.
-- PROPOSAL — NOT APPLIED. To review with Loïc (spec: propose, he validates).
--
-- 1. competition_imports: a link or PDF the dancer sent, the candidate rows
--    the AI found, and the one the dancer confirmed (rules 20-21: nothing is
--    stored in competition_results before the dancer confirms).
-- 2. The pause (rules 15, 17). While a student has an ACCEPTED plan that has
--    not ended (competition_pause_active), a focus point that would go
--    pending_coach → active (the coach approves, or the 18 h sweep publishes)
--    is held instead: it stays pending_coach, stamped held_for_plan +
--    held_approved_at, with no review deadline so publish-expired-fps leaves
--    it alone. The plan's own points are untouched. The day after the plan's
--    last category, competition_daily() publishes the held points.
--    Solo focus points only in V1 (couple points: follow-up).
-- 3. competition_daily() (pg_cron, 05:30 UTC):
--      a. a plan still waiting on the day of the first category → expired
--         (rule 16: no answer = refusal);
--      b. plans past their last category → held points published (rule 17);
--      c. the day of a category and the day after, a debrief reminder to each
--         dancer without a debrief, once (rule 18).
--    Opening plans needs the AI: the edge function competition-plan
--    (action open_due) is called by a second cron job, scheduled by hand
--    with the service key (the key is never committed) — see the end.
--
-- Rollback: at the end.

begin;

-- ─── 1. imports ──────────────────────────────────────────────────────────────
create table if not exists public.competition_imports (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  source_url text,
  source_path text,                                       -- competition-files bucket
  status text not null default 'reading'
    check (status in ('reading', 'found', 'not_found', 'confirmed', 'failed')),
  candidates jsonb not null default '[]',                 -- [{key, couple_number, names, category, place, n_couples, ...}]
  parsed jsonb,                                           -- full marks per category, rule 30 format
  chosen text,                                            -- the candidate key the dancer confirmed
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists competition_imports_user_idx on public.competition_imports (user_id, created_at desc);
alter table public.competition_imports enable row level security;
create policy competition_imports_select on public.competition_imports for select to authenticated
  using (user_id = auth.uid());
revoke insert, update, delete on public.competition_imports from anon, authenticated;

-- ─── 2. the pause ────────────────────────────────────────────────────────────
alter table public.focus_points
  add column if not exists held_for_plan uuid references public.competition_plans(id) on delete set null,
  add column if not exists held_approved_at timestamptz;

create or replace function public.competition_active_plan(p_student uuid, p_on date default current_date)
returns uuid language sql stable security definer set search_path to 'public' as $$
  select p.id from competition_plans p
  where p.student_id = p_student and p.status = 'accepted' and p_on <= p.ends_on
  order by p.ends_on limit 1;
$$;
revoke execute on function public.competition_active_plan(uuid, date) from public, anon, authenticated;

create or replace function public.hold_focus_points_during_plan()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_plan uuid;
begin
  if old.status = 'pending_coach' and new.status = 'active' and new.user_id is not null then
    v_plan := public.competition_active_plan(new.user_id);
    if v_plan is not null
       and not exists (select 1 from competition_plan_points pp where pp.plan_id = v_plan and pp.focus_point_id = new.id) then
      new.status := 'pending_coach';
      new.coach_review_deadline := null;
      new.held_for_plan := v_plan;
      new.held_approved_at := coalesce(new.held_approved_at, now());
    end if;
  end if;
  return new;
end $$;

-- Runs after refuse_publish_before_release (alphabetical order of triggers).
drop trigger if exists zz_hold_focus_points_during_plan on public.focus_points;
create trigger zz_hold_focus_points_during_plan
  before update of status on public.focus_points
  for each row execute function public.hold_focus_points_during_plan();

-- ─── 3. the daily job ────────────────────────────────────────────────────────
create or replace function public.competition_daily()
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_expired int; v_released int; v_reminded int;
begin
  -- a. no answer before the competition = refused (rule 16)
  with first_day as (
    select k.competition_id, min(k.day) as day from competition_categories k group by k.competition_id
  )
  update competition_plans p set status = 'expired', answered_at = now()
  from first_day f
  where p.competition_id = f.competition_id and p.status = 'waiting' and f.day <= current_date;
  get diagnostics v_expired = row_count;

  -- b. the pause lifts after the last category (rule 17): publish held points
  update focus_points f set status = 'active', held_for_plan = null
  from competition_plans p
  where f.held_for_plan = p.id and f.status = 'pending_coach' and p.ends_on < current_date;
  get diagnostics v_released = row_count;

  -- c. debrief reminder, the day of a category and the day after, once (rule 18)
  with due as (
    select k.id as category_id, k.competition_id, d.user_id, c.name
    from competition_categories k
    join competition_dancers d on d.competition_id = k.competition_id and d.confirmed_at is not null
    join competitions c on c.id = k.competition_id
    where k.day between current_date - 1 and current_date
      and not exists (select 1 from competition_debriefs b where b.category_id = k.id and b.user_id = d.user_id)
      and not exists (select 1 from notifications n where n.user_id = d.user_id and n.type = 'competition_debrief_due'
                      and n.data ->> 'category_id' = k.id::text)
  )
  insert into notifications (user_id, type, title, body, data)
  select user_id, 'competition_debrief_due', 'Competition', 'How did the ' || name || ' go?',
         jsonb_build_object('competition_id', competition_id, 'category_id', category_id)
  from due;
  get diagnostics v_reminded = row_count;

  return jsonb_build_object('expired', v_expired, 'released', v_released, 'reminded', v_reminded);
end $$;
revoke execute on function public.competition_daily() from public, anon, authenticated;

-- ─── 4. the plan notification names its competition (the app opens it) ──────
create or replace function public.coach_answer_plan(p_plan uuid, p_accept boolean, p_points uuid[])
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_student uuid; i int;
begin
  select student_id into v_student from competition_plans
  where id = p_plan and coach_id = auth.uid() and status = 'waiting';
  if v_student is null then raise exception 'no waiting plan'; end if;
  if p_accept then
    delete from competition_plan_points where plan_id = p_plan;
    for i in 1 .. coalesce(array_length(p_points, 1), 0) loop
      if exists (select 1 from focus_points f where f.id = p_points[i] and f.user_id = v_student) then
        insert into competition_plan_points (plan_id, focus_point_id, position) values (p_plan, p_points[i], i);
      end if;
    end loop;
    update competition_plans set status = 'accepted', answered_at = now() where id = p_plan;
    insert into notifications (user_id, type, title, body, data)
    values (v_student, 'competition_plan_set', 'Competition plan',
            (select coalesce(name, 'Your coach') from users where id = auth.uid()) || ' set your plan for the '
            || (select c.name from competitions c join competition_plans p on p.competition_id = c.id where p.id = p_plan),
            jsonb_build_object('plan_id', p_plan, 'competition_id', (select competition_id from competition_plans where id = p_plan)));
  else
    update competition_plans set status = 'refused', answered_at = now() where id = p_plan;
  end if;
end $$;

-- ─── 5. a plan point is done once trained (Home: "1 of 4 plan points done") ──
create or replace function public.mark_plan_point_done()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update competition_plan_points pp set done_at = coalesce(pp.done_at, now())
  from competition_plans p
  where pp.plan_id = p.id and p.status = 'accepted' and p.student_id = new.student_id
    and pp.focus_point_id = new.focus_point_id and current_date <= p.ends_on;
  return new;
end $$;
drop trigger if exists mark_plan_point_done on public.practice_logs;
create trigger mark_plan_point_done after insert on public.practice_logs
  for each row when (new.focus_point_id is not null) execute function public.mark_plan_point_done();

select cron.unschedule('competition-daily') where exists (select 1 from cron.job where jobname = 'competition-daily');
select cron.schedule('competition-daily', '30 5 * * *', $cron$ select public.competition_daily(); $cron$);

commit;

-- Second cron job, scheduled by hand at apply time (the key is never committed):
-- select cron.schedule('competition-open-plans', '45 5 * * *', $cron$
--   select net.http_post(url := 'https://<PROJECT_REF>.supabase.co/functions/v1/competition-plan',
--     headers := jsonb_build_object('Authorization', 'Bearer <SERVICE_ROLE_KEY>', 'Content-Type', 'application/json'),
--     body := '{"action":"open_due"}'::jsonb);
-- $cron$);

-- Rollback:
-- begin;
-- drop trigger if exists mark_plan_point_done on public.practice_logs; drop function if exists public.mark_plan_point_done();
-- select cron.unschedule('competition-daily');
-- drop function if exists public.competition_daily();
-- drop trigger if exists zz_hold_focus_points_during_plan on public.focus_points;
-- drop function if exists public.hold_focus_points_during_plan(), public.competition_active_plan(uuid, date);
-- update public.focus_points set status = 'active' where held_for_plan is not null and status = 'pending_coach';
-- alter table public.focus_points drop column if exists held_approved_at, drop column if exists held_for_plan;
-- drop table if exists public.competition_imports;
-- commit;
