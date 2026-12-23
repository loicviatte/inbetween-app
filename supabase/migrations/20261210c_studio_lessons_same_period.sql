-- Studio dashboard: lessons this month are compared with the same stretch of the
-- previous month. 20261210b compared the month so far (e.g. 9 days of December)
-- with ALL of November, so every studio read "-80 lessons" early in the month.

begin;

create or replace function public.studio_dashboard_overview(p_studio uuid, p_month date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_month date := public._studio_month(p_month);
  v_t0 timestamptz := v_month::timestamp at time zone 'Europe/London';
  v_t1 timestamptz := (v_month + interval '1 month')::timestamp at time zone 'Europe/London';
  v_p0 timestamptz := (v_month - interval '1 month')::timestamp at time zone 'Europe/London';
  -- The month so far is compared with the same stretch of the previous month
  -- (9 days of December against 1-9 November, not against all of November).
  v_p1 timestamptz := v_p0 + (least(v_t1, now()) - v_t0);
  v_rows int;
  v_with int;
  v_readiness int;
  v_prev int;
  v_total int;
  v_behind int;
  v_lessons int;
  v_lessons_prev int;
  v_given int;
  v_fixed int;
  v_heat jsonb;
begin
  perform public._studio_guard(p_studio);

  select count(*), count(readiness), round(avg(readiness))::int, round(avg(readiness_prev))::int,
         count(distinct student_id),
         count(distinct student_id) filter (where readiness < 60)
    into v_rows, v_with, v_readiness, v_prev, v_total, v_behind
    from public._studio_rows(p_studio, v_month);
  -- Nothing to show while the studio has no coach with a student.
  if v_rows = 0 then return null; end if;
  -- An average of fewer than 3 students would point at people.
  if v_with < 3 then v_readiness := null; v_prev := null; end if;

  select count(*) filter (where ci.created_at >= v_t0 and ci.created_at < v_t1),
         count(*) filter (where ci.created_at >= v_p0 and ci.created_at < v_p1)
    into v_lessons, v_lessons_prev
    from class_inputs ci join users c on c.id = ci.user_id
   where c.studio_id = p_studio and c.role = 'coach' and ci.is_deleted is not true;

  -- Corrections = focus points given in this month's lessons; "fixed" = drilled to target.
  select count(*),
         count(*) filter (where coalesce(fp.practice_count, 0)
                          >= coalesce(fp.train_target, case when fp.tier = 'critical' then 3 else 2 end))
    into v_given, v_fixed
    from focus_points fp
    join class_inputs ci on ci.id = fp.class_input_id
    join users c on c.id = ci.user_id
   where c.studio_id = p_studio and c.role = 'coach'
     and ci.created_at >= v_t0 and ci.created_at < v_t1
     and fp.is_other = false and fp.is_deleted is not true and fp.alias_of is null
     and fp.focus_role is distinct from 'bonus';

  -- Practice heatmap: completed sessions by weekday × 3-hour slot, London time.
  with p as (
    select extract(isodow from pl.completed_at at time zone 'Europe/London')::int as d,
           case when extract(hour from pl.completed_at at time zone 'Europe/London') < 12 then 0
                when extract(hour from pl.completed_at at time zone 'Europe/London') < 15 then 1
                when extract(hour from pl.completed_at at time zone 'Europe/London') < 18 then 2
                when extract(hour from pl.completed_at at time zone 'Europe/London') < 21 then 3
                else 4 end as s
      from practice_logs pl
     where pl.completed_at >= v_t0 and pl.completed_at < v_t1
       and pl.student_id in (select student_id from public._studio_links(p_studio))
  ),
  grid as (
    select gs.s, gd.d, (select count(*) from p where p.s = gs.s and p.d = gd.d) as n
      from generate_series(0, 4) gs(s), generate_series(1, 7) gd(d)
  ),
  mx as (select max(n) as m from grid),
  top as (select s, d, n from grid order by n desc, d, s limit 1)
  select jsonb_build_object(
           'slot_hours', '[9,12,15,18,21]'::jsonb,
           'days', '[1,2,3,4,5,6,7]'::jsonb,
           'levels', (select jsonb_agg(row_l order by s) from (
                        select g.s, jsonb_agg(case when g.n = 0 or mx.m = 0 then 0
                                                   when g.n * 3 <= mx.m then 1
                                                   when g.n * 3 <= mx.m * 2 then 2
                                                   else 3 end order by g.d) as row_l
                          from grid g, mx group by g.s) x),
           'busiest', (select case when top.n >= 3 then jsonb_build_object(
                                'from_day', top.d, 'to_day', top.d,
                                'from_hour', (array[9,12,15,18,21])[top.s + 1],
                                'to_hour', (array[12,15,18,21,24])[top.s + 1]) end
                         from top))
    into v_heat;

  return jsonb_build_object(
    'month', to_char(v_month, 'YYYY-MM-DD'),
    'readiness', v_readiness,
    'readiness_delta_pts', case when v_readiness is not null and v_prev is not null then v_readiness - v_prev end,
    'students_total', v_total,
    'students_behind', v_behind,
    -- No follow-up tracking yet: every behind student still waits for one.
    'students_to_follow_up', v_behind,
    'lesson_count', v_lessons,
    'lesson_delta', case when v_lessons_prev > 0 then v_lessons - v_lessons_prev end,
    'corrections_fixed', v_fixed,
    'corrections_given', v_given,
    'heatmap', v_heat,
    'trend', public._studio_trend(p_studio, v_month));
end;
$function$;

create or replace function public.studio_dashboard_coaches(p_studio uuid, p_month date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_month date := public._studio_month(p_month);
  v_t0 timestamptz := v_month::timestamp at time zone 'Europe/London';
  v_t1 timestamptz := (v_month + interval '1 month')::timestamp at time zone 'Europe/London';
  v_p0 timestamptz := (v_month - interval '1 month')::timestamp at time zone 'Europe/London';
  -- The month so far is compared with the same stretch of the previous month
  -- (9 days of December against 1-9 November, not against all of November).
  v_p1 timestamptz := v_p0 + (least(v_t1, now()) - v_t0);
  v jsonb;
begin
  perform public._studio_guard(p_studio);
  with r as (select * from public._studio_rows(p_studio, v_month)),
  c as (
    select u.id, u.name, u.dance_style,
           coalesce(s.sharing, 'private') as sharing,
           coalesce(s.joined_at, u.created_at) as joined_at
      from users u left join studio_coach_sharing s on s.coach_id = u.id and s.studio_id = p_studio
     where u.studio_id = p_studio and u.role = 'coach'
  ),
  agg as (
    select c.id,
           count(r.student_id)::int as students,
           count(r.readiness)::int as with_readiness,
           round(avg(r.readiness))::int as avg_r,
           round(avg(r.readiness_prev))::int as avg_prev,
           count(*) filter (where r.readiness < 60)::int as behind,
           coalesce(array_agg(distinct r.style) filter (where r.style is not null), '{}') as styles
      from c left join r on r.coach_id = c.id group by c.id
  ),
  lessons as (
    select c.id,
           count(ci.*) filter (where ci.created_at >= v_t0 and ci.created_at < v_t1)::int as n,
           count(ci.*) filter (where ci.created_at >= v_p0 and ci.created_at < v_p1)::int as n_prev,
           max(ci.created_at) as last_at
      from c left join class_inputs ci on ci.user_id = c.id and ci.is_deleted is not true
     group by c.id
  )
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', c.id,
      'full_name', coalesce(c.name, ''),
      'pronouns', 'they',
      'coach_since', c.joined_at,
      'styles', case when cardinality(a.styles) > 0 then to_jsonb(a.styles)
                     when c.dance_style ilike '%latin%' and c.dance_style ilike '%ballroom%' then '["ten_dance"]'::jsonb
                     when c.dance_style ilike '%ballroom%' then '["ballroom"]'::jsonb
                     when c.dance_style ilike '%latin%' then '["latin"]'::jsonb
                     else '[]'::jsonb end,
      'focus_group', null,
      'sharing', c.sharing,
      'student_count', a.students,
      'lesson_count', l.n,
      'lesson_delta', case when l.n_prev > 0 then l.n - l.n_prev end,
      'avg_readiness', case when c.sharing = 'shares_details' or a.with_readiness >= 3 then a.avg_r end,
      'readiness_delta_pts', case when (c.sharing = 'shares_details' or a.with_readiness >= 3)
                                       and a.avg_r is not null and a.avg_prev is not null
                                  then a.avg_r - a.avg_prev end,
      'behind_count', case when c.sharing = 'shares_details' or a.students >= 3 then a.behind end)
    || case when c.sharing = 'shares_details' then jsonb_build_object('last_lesson_at', l.last_at) else '{}'::jsonb end
    order by c.name), '[]'::jsonb)
    into v
    from c join agg a on a.id = c.id join lessons l on l.id = c.id;
  return v;
end;
$function$;

commit;
