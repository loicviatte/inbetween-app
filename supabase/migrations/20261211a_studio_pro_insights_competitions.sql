-- Studio dashboard, Studio Pro on real data (www.useinbetween.com/studio).
--
--   · Insights: "Next classes" (themes for group classes, people to follow up,
--     corrections that come back) and "This month" (last month's brief).
--   · Competitions: entered BY THE STUDIO on the site (decided 2026-12-09); the app
--     keeps no competition data. A couple is entered from the named students of
--     coaches who share details; if that coach later goes private, the couple is
--     counted, never named.
--   · Ask InBetween: conversation history (the answers come from the studio-ask
--     edge function, which reads only these studio_dashboard_* functions).
--
-- Same rules as 20261210b: the site reads through SECURITY DEFINER functions that
-- check membership; a private coach gives numbers, never people, dates or lesson
-- content. Insights and Ask need Studio Pro; Competitions work on both plans.

begin;

-- ═══ 1. Studio Pro guard and small helpers ═══════════════════════════════════

create or replace function public._studio_pro_guard(p_studio uuid)
returns void
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  perform public._studio_guard(p_studio);
  if not exists (select 1 from studios s where s.id = p_studio
                  and (s.plan_tier = 'studio_pro' or s.plan_trial_ends_at > now())) then
    raise exception 'Studio Pro only.' using errcode = '42501';
  end if;
end;
$function$;
revoke all on function public._studio_pro_guard(uuid) from public, anon, authenticated;

create or replace function public._ordinal(n int)
returns text language sql immutable as $$
  select n || case when n % 100 between 11 and 13 then 'th'
                   when n % 10 = 1 then 'st' when n % 10 = 2 then 'nd' when n % 10 = 3 then 'rd'
                   else 'th' end;
$$;

-- Coaches of the studio who share details.
create or replace function public._studio_sharing_coaches(p_studio uuid)
returns table (coach_id uuid)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select u.id from users u
    join studio_coach_sharing s on s.coach_id = u.id and s.studio_id = p_studio
   where u.studio_id = p_studio and u.role = 'coach' and s.sharing = 'shares_details';
$function$;
revoke all on function public._studio_sharing_coaches(uuid) from public, anon, authenticated;

-- A student took part in a lesson: named on it, answered "attended", or got a focus point from it.
create or replace function public._lesson_has_student(p_class uuid, p_student uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select exists (select 1 from class_inputs ci where ci.id = p_class
                   and (ci.student_id = p_student or p_student = any (coalesce(ci.student_ids, '{}'))))
      or exists (select 1 from attendance_responses ar
                  where ar.class_input_id = p_class and ar.student_id = p_student and ar.attended);
$function$;
revoke all on function public._lesson_has_student(uuid, uuid) from public, anon, authenticated;

-- What a group class costs a student, for the class idea's revenue (set in Settings).
alter table public.studios
  add column if not exists group_class_price_gbp numeric(8, 2)
    check (group_class_price_gbp is null or group_class_price_gbp between 0 and 1000);
-- Hidden from the public picker like the other profile columns (grants from 20261210b).

-- ═══ 2. Competitions, entered by the studio ═══════════════════════════════════

create table if not exists public.studio_competitions (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios(id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 120),
  event_date date not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists studio_competitions_studio_idx on public.studio_competitions (studio_id, event_date);
alter table public.studio_competitions enable row level security;
-- No policy: read and written only through the functions below.

create table if not exists public.studio_competition_entries (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.studio_competitions(id) on delete cascade,
  -- The coach through whom the studio saw the couple when entering them.
  coach_id uuid not null references public.users(id) on delete cascade,
  student_a uuid not null references public.users(id) on delete cascade,
  student_b uuid references public.users(id) on delete cascade,
  category text not null default '' check (length(category) <= 60),
  -- Null until the studio says how the event went.
  reached_final boolean,
  created_at timestamptz not null default now(),
  check (student_b is null or student_b <> student_a)
);
create unique index if not exists studio_competition_entries_uniq
  on public.studio_competition_entries (competition_id, student_a, coalesce(student_b, student_a));
alter table public.studio_competition_entries enable row level security;

-- A writer of the studio's dashboard (owner, manager or admin).
create or replace function public._studio_write_guard(p_studio uuid)
returns void
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  if not public.is_studio_member(p_studio, array['owner', 'manager', 'admin']) then
    raise exception 'Not allowed for this studio.' using errcode = '42501';
  end if;
end;
$function$;
revoke all on function public._studio_write_guard(uuid) from public, anon, authenticated;

create or replace function public.studio_add_competition(p_studio uuid, p_name text, p_date date)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_id uuid;
begin
  perform public._studio_write_guard(p_studio);
  if p_date is null or p_date < (now() at time zone 'Europe/London')::date - 365 then
    raise exception 'Pick the event''s date.' using errcode = '22023';
  end if;
  if (select count(*) from studio_competitions where studio_id = p_studio) >= 200 then
    raise exception 'Too many events.' using errcode = '54000';
  end if;
  insert into studio_competitions (studio_id, name, event_date, created_by)
  values (p_studio, btrim(p_name), p_date, auth.uid())
  returning id into v_id;
  return v_id;
end;
$function$;

create or replace function public.studio_delete_competition(p_studio uuid, p_competition uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  perform public._studio_write_guard(p_studio);
  delete from studio_competitions where id = p_competition and studio_id = p_studio;
end;
$function$;

-- Enter a couple (or a solo dancer) from the named students of coaches who share.
create or replace function public.studio_enter_couple(
  p_studio uuid, p_competition uuid, p_student_a uuid, p_student_b uuid default null, p_category text default ''
)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_coach uuid;
  v_id uuid;
begin
  perform public._studio_write_guard(p_studio);
  if not exists (select 1 from studio_competitions where id = p_competition and studio_id = p_studio) then
    raise exception 'Unknown event.' using errcode = '22023';
  end if;
  select l.coach_id into v_coach from public._studio_links(p_studio) l
   where l.student_id = p_student_a and l.sharing = 'shares_details'
   order by l.coach_id limit 1;
  if v_coach is null then
    raise exception 'Only students of coaches who share details can be entered here.' using errcode = '42501';
  end if;
  if p_student_b is not null and not exists (
       select 1 from public._studio_links(p_studio) l
        where l.student_id = p_student_b and l.sharing = 'shares_details') then
    raise exception 'Only students of coaches who share details can be entered here.' using errcode = '42501';
  end if;
  insert into studio_competition_entries (competition_id, coach_id, student_a, student_b, category)
  values (p_competition, v_coach, p_student_a, p_student_b, left(btrim(coalesce(p_category, '')), 60))
  on conflict do nothing
  returning id into v_id;
  return v_id;
end;
$function$;

create or replace function public.studio_remove_entry(p_studio uuid, p_entry uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  perform public._studio_write_guard(p_studio);
  delete from studio_competition_entries e
   using studio_competitions c
   where e.id = p_entry and c.id = e.competition_id and c.studio_id = p_studio;
end;
$function$;

create or replace function public.studio_set_entry_result(p_studio uuid, p_entry uuid, p_reached_final boolean)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  perform public._studio_write_guard(p_studio);
  update studio_competition_entries e set reached_final = p_reached_final
    from studio_competitions c
   where e.id = p_entry and c.id = e.competition_id and c.studio_id = p_studio;
end;
$function$;

-- The couple's readiness: average of the two dancers' (the app's own number).
create or replace function public._entry_readiness(p_a uuid, p_b uuid)
returns integer
language sql
stable
security definer
set search_path to 'public'
as $function$
  select round(avg(x))::int
    from unnest(array[public._readiness_percent(p_a, null),
                      case when p_b is not null then public._readiness_percent(p_b, null) end]) x;
$function$;
revoke all on function public._entry_readiness(uuid, uuid) from public, anon, authenticated;

-- One focus before the event: the dancer's most important active focus point
-- from a coach who shares details.
create or replace function public._entry_focus(p_studio uuid, p_a uuid, p_b uuid)
returns text
language sql
stable
security definer
set search_path to 'public'
as $function$
  select lower(fp.name)
    from focus_points fp
    join class_inputs ci on ci.id = fp.class_input_id
   where fp.user_id in (p_a, p_b)
     and ci.user_id in (select coach_id from public._studio_sharing_coaches(p_studio))
     and fp.status = 'active' and fp.is_deleted is not true and fp.is_other is not true and fp.alias_of is null
   order by case fp.tier when 'critical' then 0 when 'important' then 1 else 2 end,
            fp.focus_rank nulls last, fp.created_at desc
   limit 1;
$function$;
revoke all on function public._entry_focus(uuid, uuid, uuid) from public, anon, authenticated;

-- The competitions page. Null while the studio has no upcoming event.
create or replace function public.studio_dashboard_competitions(p_studio uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_today date := (now() at time zone 'Europe/London')::date;
  v_next studio_competitions;
  v_last studio_competitions;
  v_rows jsonb;
  v_finals jsonb;
  v_worked jsonb;
  v_upcoming jsonb;
begin
  perform public._studio_guard(p_studio);

  select * into v_next from studio_competitions
   where studio_id = p_studio and event_date >= v_today order by event_date, created_at limit 1;
  if v_next.id is null then return null; end if;

  with e as (
    select e.*,
           exists (select 1 from public._studio_sharing_coaches(p_studio) s where s.coach_id = e.coach_id) as named
      from studio_competition_entries e where e.competition_id = v_next.id
  )
  select coalesce(jsonb_agg(j order by ord1, ord2), '[]'::jsonb) into v_rows
    from (
      select jsonb_build_object(
               'kind', 'named', 'id', e.id,
               'couple', a.name || coalesce(' & ' || b.name, ''),
               'category', e.category,
               'readiness', coalesce(public._entry_readiness(e.student_a, e.student_b), 0),
               'focus', coalesce(public._entry_focus(p_studio, e.student_a, e.student_b), ''),
               'coach_id', e.coach_id, 'coach_name', c.name) as j,
             0 as ord1, a.name as ord2
        from e join users a on a.id = e.student_a left join users b on b.id = e.student_b
        join users c on c.id = e.coach_id
       where e.named
      union all
      select jsonb_build_object('kind', 'private_group', 'coach_id', e.coach_id, 'count', count(*)), 1, e.coach_id::text
        from e where not e.named group by e.coach_id
    ) x;

  -- Past events where the studio recorded results: share of couples who made a final.
  select coalesce(jsonb_agg(jsonb_build_object('event', name, 'finalists', finalists, 'entered', entered)
                            order by event_date), '[]'::jsonb) into v_finals
    from (
      select c.name, c.event_date,
             count(*) filter (where e.reached_final)::int as finalists, count(*)::int as entered
        from studio_competitions c join studio_competition_entries e on e.competition_id = c.id
       where c.studio_id = p_studio and c.event_date < v_today
       group by c.id, c.name, c.event_date
      having count(*) filter (where e.reached_final is not null) > 0
       order by c.event_date desc limit 6
    ) f;

  -- What couples practised most in the 30 days before the last past event.
  select * into v_last from studio_competitions
   where studio_id = p_studio and event_date < v_today
     and exists (select 1 from studio_competition_entries e where e.competition_id = studio_competitions.id)
   order by event_date desc limit 1;
  if v_last.id is not null then
    select coalesce(jsonb_agg(t.name order by t.n desc, t.name), '[]'::jsonb) into v_worked
      from (
        select min(fp.name) as name, count(*) as n
          from studio_competition_entries e
          join practice_logs pl on pl.student_id in (e.student_a, e.student_b)
          join focus_points fp on fp.id = pl.focus_point_id
          join class_inputs ci on ci.id = fp.class_input_id
         where e.competition_id = v_last.id
           and ci.user_id in (select coach_id from public._studio_sharing_coaches(p_studio))
           and pl.completed_at >= (v_last.event_date - 30)::timestamp at time zone 'Europe/London'
           and pl.completed_at < v_last.event_date::timestamp at time zone 'Europe/London'
         group by coalesce(fp.normalized_name, lower(fp.name))
         order by count(*) desc limit 3
      ) t;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'name', c.name, 'date', to_char(c.event_date, 'YYYY-MM-DD'),
           'couples_entered', (select count(*) from studio_competition_entries e where e.competition_id = c.id),
           -- Entries usually close a week before the event.
           'entries_final', c.event_date - v_today <= 7)
         order by c.event_date), '[]'::jsonb) into v_upcoming
    from studio_competitions c where c.studio_id = p_studio and c.event_date >= v_today;

  return jsonb_build_object(
    'next_event', jsonb_build_object(
      'id', v_next.id, 'name', v_next.name, 'date', to_char(v_next.event_date, 'YYYY-MM-DD'),
      'couples_entered', (select count(*) from studio_competition_entries e where e.competition_id = v_next.id)),
    'rows', v_rows,
    'finals', v_finals,
    'worked_most', coalesce(v_worked, '[]'::jsonb),
    'upcoming', v_upcoming);
end;
$function$;

-- Every event of the studio, newest first (the page that manages entries).
create or replace function public.studio_dashboard_competition_events(p_studio uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  perform public._studio_guard(p_studio);
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', c.id, 'name', c.name, 'date', to_char(c.event_date, 'YYYY-MM-DD'),
             'couples_entered', (select count(*) from studio_competition_entries e where e.competition_id = c.id),
             'past', c.event_date < (now() at time zone 'Europe/London')::date)
           order by c.event_date desc), '[]'::jsonb)
      from studio_competitions c where c.studio_id = p_studio);
end;
$function$;

-- The entries of one event (names only through coaches who share).
create or replace function public.studio_dashboard_competition_entries(p_studio uuid, p_competition uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  perform public._studio_guard(p_studio);
  if not exists (select 1 from studio_competitions where id = p_competition and studio_id = p_studio) then
    return null;
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', e.id, 'student_a', e.student_a, 'student_b', e.student_b,
             'couple', a.name || coalesce(' & ' || b.name, ''), 'category', e.category,
             'reached_final', e.reached_final) order by a.name), '[]'::jsonb)
      from studio_competition_entries e
      join users a on a.id = e.student_a left join users b on b.id = e.student_b
     where e.competition_id = p_competition
       and e.coach_id in (select coach_id from public._studio_sharing_coaches(p_studio)));
end;
$function$;

-- ═══ 3. Insights · Next classes ═══════════════════════════════════════════════

create or replace function public.studio_dashboard_insights_next(p_studio uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_follow int := 14;          -- days without practice before someone needs a follow-up
  v_min_classes int := 3;      -- MIN_CLASSES_FOR_THEME on the site
  v_r0 timestamptz := now() - interval '30 days';
  v_p0 timestamptz := now() - interval '60 days';
  v_c0 timestamptz := now() - interval '90 days';
  v_classes jsonb;
  v_people jsonb;
  v_returning jsonb;
  v_sessions int;
begin
  perform public._studio_pro_guard(p_studio);

  -- Group classes of coaches who share, one type per dance, last 90 days.
  with sc as (select coach_id from public._studio_sharing_coaches(p_studio)),
  gc as (
    select ci.id, ci.created_at, btrim(split_part(ci.dance, ',', 1)) as dance
      from class_inputs ci
     where ci.user_id in (select coach_id from sc)
       and ci.lesson_type = 'group' and ci.is_deleted is not true
       and ci.created_at >= v_c0 and nullif(btrim(ci.dance), '') is not null
  ),
  types as (
    select gc.dance, public.focus_category_of(array[gc.dance]) as style, count(*)::int as n,
           (array_agg(gc.id order by gc.created_at desc))[1] as last_id
      from gc group by gc.dance
  ),
  attendees as (
    select distinct gc.dance, x.sid
      from gc cross join lateral (
        select fp.user_id as sid from focus_points fp where fp.class_input_id = gc.id
        union select ar.student_id from attendance_responses ar where ar.class_input_id = gc.id and ar.attended
        union select unnest(coalesce(ci.student_ids, '{}') || ci.student_id) from class_inputs ci where ci.id = gc.id
      ) x
     where x.sid is not null
  ),
  -- Their active focus points in that dance, from lessons of coaches who share.
  cand as (
    select a.dance, min(fp.name) as name, count(distinct fp.user_id)::int as students
      from attendees a
      join focus_points fp on fp.user_id = a.sid
      join class_inputs fci on fci.id = fp.class_input_id
     where fci.user_id in (select coach_id from sc)
       and fp.status = 'active' and fp.is_deleted is not true and fp.is_other is not true and fp.alias_of is null
       and fp.dance && array[a.dance]
     group by a.dance, coalesce(fp.normalized_name, lower(fp.name))
  ),
  ranked as (
    select c.*, row_number() over (partition by c.dance order by c.students desc, c.name) as rn from cand c
  ),
  -- What the latest class of the type that produced focus points worked on.
  last_topic as (
    select t.dance,
           (select min(fp.name) from gc g join focus_points fp on fp.class_input_id = g.id
             where g.dance = t.dance and fp.is_deleted is not true and fp.is_other is not true
               and g.created_at = (select max(g2.created_at) from gc g2
                                    where g2.dance = t.dance
                                      and exists (select 1 from focus_points f2 where f2.class_input_id = g2.id))
             group by coalesce(fp.normalized_name, lower(fp.name))
             order by count(*) desc, min(fp.name) limit 1) as name
      from types t
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', md5(p_studio::text || t.dance)::uuid,
           'style', coalesce(t.style, 'ballroom'),
           'level', t.dance,
           'last_class', case when lt.name is not null then t.dance || ' · ' || lower(lt.name) end,
           'next_class', case when t.n >= v_min_classes and r1.name is not null then t.dance || ' · ' || lower(r1.name) end,
           'also_strong', case when t.n >= v_min_classes and r2.students >= 2
                               then jsonb_build_object('topic', r2.name, 'students', r2.students) end,
           'students', case when t.n >= v_min_classes then coalesce(r1.students, 0) else 0 end,
           'classes_recorded', t.n,
           'classes_needed', v_min_classes)
         order by t.n desc, t.dance), '[]'::jsonb)
    into v_classes
    from (select * from types order by n desc, dance limit 6) t
    left join last_topic lt on lt.dance = t.dance
    left join ranked r1 on r1.dance = t.dance and r1.rn = 1
    left join ranked r2 on r2.dance = t.dance and r2.rn = 2;

  -- People to act on. Named only through coaches who share; a private coach's
  -- students are one counted line per coach, with a generic measure.
  with l as (select * from public._studio_links(p_studio)),
  act as (
    select fp.user_id, min(fp.created_at) as since
      from focus_points fp
     where fp.user_id in (select student_id from l)
       and fp.status = 'active' and fp.is_deleted is not true and fp.is_other is not true and fp.alias_of is null
     group by fp.user_id
  ),
  lastp as (
    select pl.student_id, max(pl.completed_at) as at
      from practice_logs pl
     where pl.student_id in (select student_id from l) and pl.completed_at is not null
     group by pl.student_id
  ),
  lessons as (
    select l.coach_id, l.student_id,
           count(*) filter (where ci.created_at >= v_r0)::int as recent,
           count(*) filter (where ci.created_at < v_r0)::int as before
      from l join class_inputs ci on ci.user_id = l.coach_id
     where ci.is_deleted is not true and ci.created_at >= v_r0 - interval '90 days'
       and public._lesson_has_student(ci.id, l.student_id)
     group by l.coach_id, l.student_id
  ),
  ret as (
    select distinct on (fp.user_id, ci.user_id) fp.user_id, ci.user_id as coach_id, fp.name, fp.mention_count
      from focus_points fp join class_inputs ci on ci.id = fp.class_input_id
     where fp.user_id in (select student_id from l)
       and fp.status = 'active' and fp.is_deleted is not true and fp.is_other is not true and fp.alias_of is null
       and coalesce(fp.mention_count, 1) >= 3 and fp.last_mentioned_at >= v_r0
     order by fp.user_id, ci.user_id, fp.mention_count desc, fp.last_mentioned_at desc
  ),
  flags as (
    select 'no_practice' as list, l.coach_id, l.student_id, l.sharing,
           floor(extract(epoch from now() - greatest(lp.at, a.since)) / 86400)::int as sortkey,
           floor(extract(epoch from now() - greatest(lp.at, a.since)) / 86400)::int || ' days' as metric
      from l join act a on a.user_id = l.student_id left join lastp lp on lp.student_id = l.student_id
     where greatest(lp.at, a.since) < now() - make_interval(days => v_follow)
    union all
    select 'corrections_returning', l.coach_id, l.student_id, l.sharing, r.mention_count,
           r.name || ', ' || public._ordinal(r.mention_count) || ' time'
      from l join ret r on r.user_id = l.student_id and r.coach_id = l.coach_id
    union all
    select 'fewer_lessons', l.coach_id, l.student_id, l.sharing,
           round(x.before / 3.0)::int - x.recent,
           x.recent || case when x.recent = 1 then ' lesson' else ' lessons' end
             || ', usually ' || round(x.before / 3.0)::int
      from l join lessons x on x.coach_id = l.coach_id and x.student_id = l.student_id
     where round(x.before / 3.0) >= 2 and x.recent * 2 <= round(x.before / 3.0)
  ),
  named as (
    select f.list, f.sortkey,
           jsonb_build_object('kind', 'named', 'student_id', f.student_id, 'full_name', st.name,
                              'coach_id', f.coach_id, 'coach_name', c.name, 'metric', f.metric) as j,
           row_number() over (partition by f.list order by f.sortkey desc, st.name) as rn
      from flags f join users st on st.id = f.student_id join users c on c.id = f.coach_id
     where f.sharing = 'shares_details'
  ),
  priv as (
    select f.list,
           jsonb_build_object('kind', 'private_group', 'coach_id', f.coach_id,
                              'count', count(distinct f.student_id),
                              'metric', case f.list when 'no_practice' then v_follow || '+ days'
                                                    when 'corrections_returning' then 'Same correction, 3rd time or more'
                                                    else 'Half the usual lessons or fewer' end) as j
      from flags f where f.sharing <> 'shares_details' group by f.list, f.coach_id
  ),
  lists(list) as (values ('no_practice'), ('corrections_returning'), ('fewer_lessons'))
  select jsonb_object_agg(ls.list, coalesce(
           (select jsonb_agg(j order by o1, o2) from (
               select n.j, 0 as o1, -n.sortkey as o2 from named n where n.list = ls.list and n.rn <= 8
               union all
               select p.j, 1, 0 from priv p where p.list = ls.list) z),
           '[]'::jsonb))
    into v_people
    from lists ls;

  -- Corrections that come back (mentioned in 2+ lessons), per 10 lessons, by style × category.
  with studio_lessons as (
    select count(*) filter (where ci.created_at >= v_r0) as r,
           count(*) filter (where ci.created_at >= v_p0 and ci.created_at < v_r0) as p
      from class_inputs ci join users c on c.id = ci.user_id
     where c.studio_id = p_studio and c.role = 'coach' and ci.is_deleted is not true and ci.created_at >= v_p0
  ),
  rc as (
    select public.focus_category_of(fp.dance) as style, fp.category,
           count(*) filter (where fp.last_mentioned_at >= v_r0) as r,
           count(*) filter (where fp.last_mentioned_at < v_r0) as p
      from focus_points fp
      join class_inputs ci on ci.id = fp.class_input_id
      join users c on c.id = ci.user_id
     where c.studio_id = p_studio and c.role = 'coach'
       and fp.is_deleted is not true and fp.is_other is not true and fp.alias_of is null
       and coalesce(fp.mention_count, 1) >= 2 and fp.category is not null
       and public.focus_category_of(fp.dance) is not null
       and fp.last_mentioned_at >= v_p0
     group by 1, 2
  ),
  cats as (
    select category from rc group by category having sum(r) > 0 order by sum(r) desc, category limit 5
  ),
  sty as (
    select style from rc where category in (select category from cats) group by style having sum(r) > 0
  ),
  cell as (
    select s.style, k.category,
           round(coalesce(rc.r, 0) * 10.0 / nullif(sl.r, 0), 1) as v,
           round(coalesce(rc.r, 0) * 10.0 / nullif(sl.r, 0), 1)
             - round(coalesce(rc.p, 0) * 10.0 / nullif(sl.p, 0), 1) as d
      from sty s cross join cats k cross join studio_lessons sl
      left join rc on rc.style = s.style and rc.category = k.category
  )
  select jsonb_build_object(
           'styles', coalesce((select jsonb_agg(style order by style desc) from sty), '[]'::jsonb),
           'categories', coalesce((select jsonb_agg(category order by category) from cats), '[]'::jsonb),
           'values', coalesce((select jsonb_agg(row_v order by style desc) from (
                        select c.style, jsonb_agg(coalesce(c.v, 0) order by c.category) as row_v
                          from cell c group by c.style) rv), '[]'::jsonb),
           'top', (select jsonb_build_object('style', c.style, 'category', c.category,
                                             'delta_vs_prev', coalesce(c.d, 0))
                     from cell c where c.v > 0 order by c.v desc limit 1))
    into v_returning;

  -- Practice sessions done on focus points from group classes, last 30 days.
  select count(*)::int into v_sessions
    from practice_logs pl
    join focus_points fp on fp.id = pl.focus_point_id
    join class_inputs ci on ci.id = fp.class_input_id
    join users c on c.id = ci.user_id
   where c.studio_id = p_studio and c.role = 'coach' and ci.lesson_type = 'group'
     and pl.completed_at >= v_r0;

  return jsonb_build_object(
    'tab', 'next',
    'follow_up_days', v_follow,
    'attended_sessions', v_sessions,
    'classes', v_classes,
    'people', v_people,
    'returning', v_returning);
end;
$function$;

-- ═══ 4. Insights · This month (last month's brief) ════════════════════════════

create or replace function public.studio_dashboard_insights_month(p_studio uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_this date := date_trunc('month', now() at time zone 'Europe/London')::date;
  v_m date := (v_this - interval '1 month')::date;
  v_t0 timestamptz := v_m::timestamp at time zone 'Europe/London';
  v_t1 timestamptz := v_this::timestamp at time zone 'Europe/London';
  v_a0 timestamptz := (v_m - interval '3 months')::timestamp at time zone 'Europe/London';
  v_acted int;
  v_back int;
  v_spend numeric;
  v_price numeric;
  v_idea jsonb;
  v_capacity jsonb;
  v_bootcamp jsonb;
  v_next studio_competitions;
begin
  perform public._studio_pro_guard(p_studio);
  select avg_spend_per_student_gbp, group_class_price_gbp into v_spend, v_price from studios where id = p_studio;

  -- Students who had gone quiet when the month began (a plan, no practice for 14
  -- days), and how many of them practised during the month.
  with st as (select distinct student_id from public._studio_links(p_studio)),
  quiet as (
    select st.student_id
      from st
     where exists (select 1 from focus_points fp
                    where fp.user_id = st.student_id and fp.created_at < v_t0 - interval '14 days'
                      and fp.is_deleted is not true and fp.is_other is not true)
       and not exists (select 1 from practice_logs pl
                        where pl.student_id = st.student_id
                          and pl.completed_at >= v_t0 - interval '14 days' and pl.completed_at < v_t0)
  )
  select count(*)::int,
         count(*) filter (where exists (select 1 from practice_logs pl
                                         where pl.student_id = q.student_id
                                           and pl.completed_at >= v_t0 and pl.completed_at < v_t1))::int
    into v_acted, v_back
    from quiet q;

  -- Class idea: the correction most students of sharing coaches are working on now.
  with sc as (select coach_id from public._studio_sharing_coaches(p_studio)),
  fps as (
    select fp.user_id, fp.name, fp.created_at, btrim(fp.dance[1]) as dance,
           coalesce(fp.normalized_name, lower(fp.name)) as k
      from focus_points fp join class_inputs ci on ci.id = fp.class_input_id
     where ci.user_id in (select coach_id from sc)
       and fp.status = 'active' and fp.is_deleted is not true and fp.is_other is not true and fp.alias_of is null
       and cardinality(fp.dance) > 0
  ),
  best as (
    select dance, k, min(name) as name, count(distinct user_id)::int as students, min(created_at) as since
      from fps group by dance, k
     having count(distinct user_id) >= 3
     order by count(distinct user_id) desc, min(name) limit 1
  )
  select jsonb_build_object(
           'dance', b.dance,
           'topic', lower(b.name),
           'style', coalesce(public.focus_category_of(array[b.dance]), 'ballroom'),
           'level', b.dance,
           'weeks_running', greatest(1, ceil(extract(epoch from now() - b.since) / 604800))::int,
           'students_in_level', b.students,
           'students_across', (select count(distinct user_id) from fps where fps.k = b.k)::int,
           'price_per_class_gbp', v_price,
           'classes_per_month', 4,
           'min_students', greatest(3, ceil(b.students * 0.6))::int,
           'max_students', greatest(3, (select count(distinct user_id) from fps where fps.k = b.k))::int)
    into v_idea
    from best b;

  -- Each coach's lessons last month vs their own 3-month average before it.
  with c as (
    select u.id, u.name, coalesce(s.sharing, 'private') as sharing,
           (select count(*) from class_inputs ci where ci.user_id = u.id and ci.is_deleted is not true
               and ci.created_at >= v_t0 and ci.created_at < v_t1) as m,
           (select count(*) / 3.0 from class_inputs ci where ci.user_id = u.id and ci.is_deleted is not true
               and ci.created_at >= v_a0 and ci.created_at < v_t0) as avg3
      from users u
      left join studio_coach_sharing s on s.coach_id = u.id and s.studio_id = p_studio
     where u.studio_id = p_studio and u.role = 'coach'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'coach_id', c.id, 'full_name', c.name, 'pronouns', 'they',
           'private', c.sharing <> 'shares_details',
           'pct', round((c.m - c.avg3) * 100 / c.avg3)::int)
         order by (c.m - c.avg3) / c.avg3 desc), '[]'::jsonb)
    into v_capacity
    from c where c.avg3 > 0;

  -- Competition bootcamp: corrections shared by couples entered in the next event.
  select * into v_next from studio_competitions
   where studio_id = p_studio and event_date >= (now() at time zone 'Europe/London')::date
   order by event_date limit 1;
  if v_next.id is not null then
    with e as (
      select e.id, array_remove(array[e.student_a, e.student_b], null) as dancers
        from studio_competition_entries e
       where e.competition_id = v_next.id
         and e.coach_id in (select coach_id from public._studio_sharing_coaches(p_studio))
    ),
    t as (
      select min(fp.name) as topic, count(distinct e.id)::int as couples
        from e
        join focus_points fp on fp.user_id = any (e.dancers)
        join class_inputs ci on ci.id = fp.class_input_id
       where ci.user_id in (select coach_id from public._studio_sharing_coaches(p_studio))
         and fp.status = 'active' and fp.is_deleted is not true and fp.is_other is not true and fp.alias_of is null
       group by coalesce(fp.normalized_name, lower(fp.name))
      having count(distinct e.id) >= 2
       order by count(distinct e.id) desc, min(fp.name) limit 3
    )
    select jsonb_build_object(
             'event', jsonb_build_object('id', v_next.id, 'name', v_next.name,
                                         'date', to_char(v_next.event_date, 'YYYY-MM-DD'),
                                         'couples_entered', (select count(*) from studio_competition_entries x
                                                              where x.competition_id = v_next.id)),
             'couples', (select count(*) from studio_competition_entries x where x.competition_id = v_next.id),
             'shared', coalesce((select jsonb_agg(jsonb_build_object('topic', topic, 'couples', couples)
                                                  order by couples desc, topic) from t), '[]'::jsonb))
      into v_bootcamp;
  end if;

  return jsonb_build_object(
    'tab', 'month',
    'month', to_char(v_m, 'YYYY-MM-DD'),
    'next_brief_on', to_char(v_this + interval '1 month', 'YYYY-MM-DD'),
    'acted', v_acted,
    'came_back', v_back,
    'avg_spend_gbp', v_spend,
    'kept_monthly_gbp', case when v_spend is not null then v_back * v_spend end,
    'class_idea', v_idea,
    'capacity', v_capacity,
    'bootcamp', v_bootcamp);
end;
$function$;

-- ═══ 5. Ask InBetween: conversations ══════════════════════════════════════════

create table if not exists public.studio_ask_chats (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists studio_ask_chats_studio_idx on public.studio_ask_chats (studio_id, user_id, updated_at desc);
alter table public.studio_ask_chats enable row level security;

create table if not exists public.studio_ask_messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.studio_ask_chats(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  body jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists studio_ask_messages_chat_idx on public.studio_ask_messages (chat_id, created_at);
alter table public.studio_ask_messages enable row level security;

-- Recent conversations of the signed-in member in this studio.
create or replace function public.studio_ask_recent(p_studio uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  perform public._studio_pro_guard(p_studio);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title,
                                                       'at', to_char(updated_at at time zone 'Europe/London', 'YYYY-MM-DD'))
                                    order by updated_at desc), '[]'::jsonb)
            from (select * from studio_ask_chats
                   where studio_id = p_studio and user_id = auth.uid()
                   order by updated_at desc limit 12) c);
end;
$function$;

create or replace function public.studio_ask_chat(p_studio uuid, p_chat uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare v studio_ask_chats;
begin
  perform public._studio_pro_guard(p_studio);
  select * into v from studio_ask_chats where id = p_chat and studio_id = p_studio and user_id = auth.uid();
  if v.id is null then return null; end if;
  return jsonb_build_object(
    'id', v.id, 'title', v.title,
    'started_at', to_char(v.created_at at time zone 'Europe/London', 'YYYY-MM-DD'),
    'messages', (select coalesce(jsonb_agg(m.body || jsonb_build_object('id', m.id, 'role', m.role)
                                           order by m.created_at), '[]'::jsonb)
                   from studio_ask_messages m where m.chat_id = v.id));
end;
$function$;

-- Saves one question and its answer (called by the studio-ask edge function with
-- the member's session). Returns the conversation id. 60 questions a day per studio.
create or replace function public.studio_ask_save(p_studio uuid, p_chat uuid, p_question text, p_answer jsonb)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_chat uuid := p_chat;
begin
  perform public._studio_pro_guard(p_studio);
  if (select count(*) from studio_ask_messages m join studio_ask_chats c on c.id = m.chat_id
       where c.studio_id = p_studio and m.role = 'user' and m.created_at > now() - interval '1 day') >= 60 then
    raise exception 'Daily question limit reached.' using errcode = '54000';
  end if;
  if v_chat is not null and not exists (select 1 from studio_ask_chats
                                         where id = v_chat and studio_id = p_studio and user_id = auth.uid()) then
    v_chat := null;
  end if;
  if v_chat is null then
    insert into studio_ask_chats (studio_id, user_id, title)
    values (p_studio, auth.uid(), left(btrim(p_question), 80)) returning id into v_chat;
  else
    update studio_ask_chats set updated_at = now() where id = v_chat;
  end if;
  insert into studio_ask_messages (chat_id, role, body, created_at)
  values (v_chat, 'user', jsonb_build_object('text', left(btrim(p_question), 500)), now()),
         (v_chat, 'assistant', p_answer, now() + interval '1 millisecond');
  return v_chat;
end;
$function$;

-- Questions asked in the last 24 hours (the edge function checks before calling the AI).
create or replace function public.studio_ask_quota(p_studio uuid)
returns integer
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  perform public._studio_pro_guard(p_studio);
  return (select count(*)::int from studio_ask_messages m join studio_ask_chats c on c.id = m.chat_id
           where c.studio_id = p_studio and m.role = 'user' and m.created_at > now() - interval '1 day');
end;
$function$;

-- ═══ 6. Studio profile: the group class price ═════════════════════════════════

create or replace function public.studio_set_group_class_price(p_studio uuid, p_price numeric)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  perform public._studio_write_guard(p_studio);
  update studios set group_class_price_gbp = p_price, updated_at = now() where id = p_studio;
end;
$function$;

-- The studio read gains the price (same body as 20261210b otherwise).
create or replace function public.studio_dashboard_studio(p_studio uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v jsonb;
begin
  perform public._studio_guard(p_studio);
  select jsonb_build_object(
           'id', s.id, 'name', s.name, 'code', s.code,
           'city', coalesce(s.city, ''), 'address', coalesce(s.address, ''),
           'styles', to_jsonb(s.styles), 'class_tags', to_jsonb(s.class_tags),
           'avg_spend_per_student_gbp', s.avg_spend_per_student_gbp,
           'group_class_price_gbp', s.group_class_price_gbp,
           'privacy_reviewed', s.privacy_reviewed_at is not null,
           'created_at', s.created_at,
           'owner', (select jsonb_build_object('id', u.id, 'full_name', coalesce(u.name, ''), 'email', coalesce(u.email, ''), 'role', 'owner')
                       from studio_members m join users u on u.id = m.user_id
                      where m.studio_id = s.id and m.role = 'owner'),
           'manager', (select jsonb_build_object('id', u.id, 'full_name', coalesce(u.name, ''), 'email', coalesce(u.email, ''), 'role', 'manager')
                         from studio_members m join users u on u.id = m.user_id
                        where m.studio_id = s.id and m.role = 'manager'
                        order by m.created_at limit 1))
    into v
    from studios s where s.id = p_studio;
  return v;
end;
$function$;

-- ═══ 7. grants ═════════════════════════════════════════════════════════════════

-- The tables are reached only through the functions (RLS is on with no policy;
-- this removes the table rights as well).
revoke all on public.studio_competitions, public.studio_competition_entries,
              public.studio_ask_chats, public.studio_ask_messages from anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'studio_add_competition(uuid, text, date)',
    'studio_delete_competition(uuid, uuid)',
    'studio_enter_couple(uuid, uuid, uuid, uuid, text)',
    'studio_remove_entry(uuid, uuid)',
    'studio_set_entry_result(uuid, uuid, boolean)',
    'studio_dashboard_competitions(uuid)',
    'studio_dashboard_competition_entries(uuid, uuid)',
    'studio_dashboard_competition_events(uuid)',
    'studio_dashboard_insights_next(uuid)',
    'studio_dashboard_insights_month(uuid)',
    'studio_ask_recent(uuid)',
    'studio_ask_chat(uuid, uuid)',
    'studio_ask_save(uuid, uuid, text, jsonb)',
    'studio_ask_quota(uuid)',
    'studio_set_group_class_price(uuid, numeric)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
