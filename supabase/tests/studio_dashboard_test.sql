-- Studio dashboard (20261210b) — server test. Runs the migration (inlined,
-- without its begin/commit) and the checks in ONE transaction, then rolls back:
-- nothing is kept. Studio SangriStudio Dancing, demo coach David Yates
-- (viatteloic@gmail.com, 11 students), dashboard member = loic@useinbetween.com.
-- Run: POST the file to the Management API /database/query. A failed check
-- raises "FAILED: …" listing every failed step; otherwise the rows come back.
begin;
-- ═══ migration 20261210b ═══

-- ═══ 1. studios: profile columns, hidden from the public picker ═══════════════

alter table public.studios
  add column if not exists code text,
  add column if not exists city text,
  add column if not exists address text,
  add column if not exists styles text[] not null default '{}',
  add column if not exists class_tags text[] not null default '{}',
  add column if not exists logo_url text,
  add column if not exists avg_spend_per_student_gbp numeric(8,2)
    check (avg_spend_per_student_gbp is null or avg_spend_per_student_gbp >= 0),
  add column if not exists privacy_reviewed_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

-- "BELL-4821": four letters of the name, four digits. Unique.
create or replace function public._studio_new_code(p_name text)
returns text
language plpgsql
volatile
set search_path to 'public'
as $function$
declare
  v_prefix text := rpad(upper(left(regexp_replace(coalesce(p_name, ''), '[^A-Za-z]', '', 'g'), 4)), 4, 'X');
  v_code text;
begin
  loop
    v_code := v_prefix || '-' || lpad((floor(random() * 10000))::int::text, 4, '0');
    exit when not exists (select 1 from public.studios where code = v_code);
  end loop;
  return v_code;
end;
$function$;
revoke all on function public._studio_new_code(text) from public, anon, authenticated;

create or replace function public._studios_fill_code()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if new.code is null then new.code := public._studio_new_code(new.name); end if;
  return new;
end;
$function$;

drop trigger if exists studios_fill_code on public.studios;
create trigger studios_fill_code before insert on public.studios
  for each row execute function public._studios_fill_code();

update public.studios set code = public._studio_new_code(name) where code is null;
alter table public.studios alter column code set not null;
create unique index if not exists uniq_studios_code on public.studios (code);

-- The signup picker reads studios WITHOUT a session (policy studios_read_all).
-- Only the name may stay public: the code, address and spend may not.
revoke all on public.studios from anon, authenticated;
grant select (id, name, created_by, created_at) on public.studios to anon, authenticated;
grant insert (name, created_by) on public.studios to authenticated;

-- ═══ 2. members: who runs the studio's dashboard ═════════════════════════════

create table if not exists public.studio_members (
  studio_id  uuid not null references public.studios(id) on delete cascade,
  user_id    uuid not null references public.users(id) on delete cascade,
  role       text not null check (role in ('owner', 'manager', 'admin')),
  created_at timestamptz not null default now(),
  primary key (studio_id, user_id)
);
create unique index if not exists uniq_studio_members_owner
  on public.studio_members (studio_id) where role = 'owner';
create index if not exists idx_studio_members_user on public.studio_members (user_id);

create or replace function public.is_studio_member(p_studio uuid, p_roles text[] default null)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select auth.uid() is not null and exists (
    select 1 from public.studio_members m
     where m.studio_id = p_studio and m.user_id = auth.uid()
       and (p_roles is null or m.role = any (p_roles))
  );
$function$;
revoke all on function public.is_studio_member(uuid, text[]) from public, anon;
grant execute on function public.is_studio_member(uuid, text[]) to authenticated;

alter table public.studio_members enable row level security;
drop policy if exists studio_members_read on public.studio_members;
create policy studio_members_read on public.studio_members
  for select using (user_id = auth.uid() or public.is_studio_member(studio_id));
revoke all on public.studio_members from anon;
revoke insert, update, delete on public.studio_members from authenticated;

-- ═══ 3. the coach's choice: shares details or stays private ══════════════════

create table if not exists public.studio_coach_sharing (
  coach_id           uuid primary key references public.users(id) on delete cascade,
  studio_id          uuid not null references public.studios(id) on delete cascade,
  sharing            text not null default 'private' check (sharing in ('private', 'shares_details')),
  joined_at          timestamptz not null default now(),
  sharing_changed_at timestamptz
);
create index if not exists idx_studio_coach_sharing_studio on public.studio_coach_sharing (studio_id);

alter table public.studio_coach_sharing enable row level security;
drop policy if exists studio_coach_sharing_read on public.studio_coach_sharing;
create policy studio_coach_sharing_read on public.studio_coach_sharing
  for select using (coach_id = auth.uid() or public.is_studio_member(studio_id));
revoke all on public.studio_coach_sharing from anon;
revoke insert, update, delete on public.studio_coach_sharing from authenticated;

-- ═══ 4. coach invitations sent from the dashboard ════════════════════════════

create table if not exists public.studio_coach_invites (
  id          uuid primary key default gen_random_uuid(),
  studio_id   uuid not null references public.studios(id) on delete cascade,
  email       text not null check (email = lower(btrim(email)) and email like '%_@_%'),
  invited_by  uuid references public.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_by uuid references public.users(id) on delete set null,
  revoked_at  timestamptz
);
create unique index if not exists uniq_studio_coach_invites_open
  on public.studio_coach_invites (studio_id, email) where accepted_at is null and revoked_at is null;

alter table public.studio_coach_invites enable row level security;
drop policy if exists studio_coach_invites_read on public.studio_coach_invites;
create policy studio_coach_invites_read on public.studio_coach_invites
  for select using (public.is_studio_member(studio_id));
revoke all on public.studio_coach_invites from anon;
revoke insert, update, delete on public.studio_coach_invites from authenticated;

-- A coach joins or leaves a studio (app picker, coach_change_studio): the sharing
-- row follows, always PRIVATE on arrival, and an open invite for their email is
-- marked accepted.
create or replace function public._coach_studio_sharing_sync()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if new.role is distinct from 'coach' then
    delete from public.studio_coach_sharing where coach_id = new.id;
    return new;
  end if;
  if tg_op = 'UPDATE' and new.studio_id is not distinct from old.studio_id
     and old.role is not distinct from new.role then
    return new;
  end if;
  if new.studio_id is null then
    delete from public.studio_coach_sharing where coach_id = new.id;
    return new;
  end if;
  insert into public.studio_coach_sharing (coach_id, studio_id, sharing, joined_at, sharing_changed_at)
  values (new.id, new.studio_id, 'private', now(), null)
  on conflict (coach_id) do update
    set studio_id = excluded.studio_id, sharing = 'private',
        joined_at = now(), sharing_changed_at = null
    where public.studio_coach_sharing.studio_id is distinct from excluded.studio_id;
  update public.studio_coach_invites
     set accepted_at = now(), accepted_by = new.id
   where studio_id = new.studio_id and email = lower(btrim(new.email))
     and accepted_at is null and revoked_at is null;
  return new;
end;
$function$;

drop trigger if exists users_coach_studio_sharing on public.users;
create trigger users_coach_studio_sharing
  after insert or update of studio_id, role on public.users
  for each row execute function public._coach_studio_sharing_sync();

-- Coaches already in a studio: private, joined when the later of the two began.
insert into public.studio_coach_sharing (coach_id, studio_id, sharing, joined_at)
select u.id, u.studio_id, 'private', greatest(u.created_at, s.created_at)
  from public.users u join public.studios s on s.id = u.studio_id
 where u.role = 'coach'
on conflict (coach_id) do nothing;

-- The coach's switch in the app (Settings ▸ Dance studio).
create or replace function public.coach_set_studio_sharing(p_sharing text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_row public.studio_coach_sharing;
begin
  if auth.uid() is null then raise exception 'Not signed in.'; end if;
  if p_sharing not in ('private', 'shares_details') then raise exception 'Unknown choice.'; end if;
  update public.studio_coach_sharing
     set sharing = p_sharing,
         sharing_changed_at = case when sharing = p_sharing then sharing_changed_at else now() end
   where coach_id = auth.uid()
  returning * into v_row;
  if v_row.coach_id is null then raise exception 'Choose your studio first.'; end if;
  return jsonb_build_object('sharing', v_row.sharing, 'studio_id', v_row.studio_id);
end;
$function$;
revoke all on function public.coach_set_studio_sharing(text) from public, anon;
grant execute on function public.coach_set_studio_sharing(text) to authenticated;

-- ═══ 5. readiness, the app's number, readable by the dashboard functions ═════
-- Same rules as get_lesson_readiness (latest RELEASED private/couple lesson with
-- active base points, drilled ÷ target), without its per-caller access check:
-- internal only, never granted. Keep the two in step.

create or replace function public._readiness_percent(p_user uuid, p_category text default null)
returns integer
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  latin    text[] := array['Cha Cha','Samba','Rumba','Paso Doble','Jive'];
  v_last   record;
  v_cycle  uuid;
  v_n      int;
  v_target int;
  v_done   int;
begin
  select ci.id, ci.created_at into v_last
    from class_inputs ci
   where ci.id in (
           select distinct fp.class_input_id from focus_points fp
            where fp.user_id = p_user and fp.is_other = false
              and fp.is_deleted is not true and fp.is_archived is not true
              and fp.status not in ('past', 'locked')
              and fp.focus_role is distinct from 'bonus'
              and fp.class_input_id is not null
              and (p_category is null or fp.dance is null or cardinality(fp.dance) = 0
                   or (p_category = 'latin' and fp.dance && latin)
                   or (p_category = 'ballroom' and not (fp.dance && latin))))
     and (ci.lesson_type in ('private', 'couple') or ci.lesson_type is null)
     and ci.is_deleted is not true
     and ci.coach_released_at is not null
   order by ci.created_at desc
   limit 1;
  if v_last.id is null then return null; end if;

  select fc.id into v_cycle from focus_cycles fc
   where fc.user_id = p_user and fc.class_input_id = v_last.id;

  select count(*), coalesce(sum(t.target), 0), coalesce(sum(t.done), 0)
    into v_n, v_target, v_done
    from (
      select coalesce(fp.train_target, case when fp.tier = 'critical' then 3 else 2 end) as target,
             least(coalesce(fp.train_target, case when fp.tier = 'critical' then 3 else 2 end),
                   (select count(*) from practice_logs pl
                     where pl.student_id = p_user and pl.focus_point_id = fp.id
                       and pl.completed_at is not null and pl.completed_at >= v_last.created_at))::int as done
        from focus_points fp
       where fp.user_id = p_user and fp.class_input_id = v_last.id
         and fp.is_other = false and fp.is_deleted is not true and fp.is_archived is not true
         and fp.status not in ('past', 'locked')
         and (v_cycle is null or fp.focus_role = 'base')
         and (p_category is null or fp.dance is null or cardinality(fp.dance) = 0
              or (p_category = 'latin' and fp.dance && latin)
              or (p_category = 'ballroom' and not (fp.dance && latin)))
    ) t;
  if v_n = 0 then return null; end if;
  return case when v_target > 0 then round(v_done::numeric / v_target * 100)::int else 0 end;
end;
$function$;
revoke all on function public._readiness_percent(uuid, text) from public, anon, authenticated;

-- Nightly history for the trends. 'all' = both styles with the same coach.
create table if not exists public.readiness_snapshots (
  user_id  uuid not null references public.users(id) on delete cascade,
  category text not null check (category in ('latin', 'ballroom', 'all')),
  day      date not null,
  percent  integer not null check (percent between 0 and 100),
  primary key (user_id, category, day)
);
alter table public.readiness_snapshots enable row level security;  -- no policy: internal only
revoke all on public.readiness_snapshots from anon, authenticated;

-- ═══ 6. who the studio's students are ═════════════════════════════════════════
-- One row per (coach, student): a student with a Latin coach and a Ballroom coach
-- appears under both, each with that style's readiness only (a private coach's
-- lessons never colour a sharing coach's row).

create or replace function public._studio_links(p_studio uuid)
returns table (coach_id uuid, student_id uuid, style text, sharing text)
language sql
stable
security definer
set search_path to 'public'
as $function$
  with coaches as (
    select u.id as coach_id, coalesce(s.sharing, 'private') as sharing
      from users u
      left join studio_coach_sharing s on s.coach_id = u.id and s.studio_id = p_studio
     where u.studio_id = p_studio and u.role = 'coach'
  ),
  links as (
    select cr.coach_id, cr.student_id, cr.category
      from coach_requests cr join coaches c on c.coach_id = cr.coach_id
     where cr.status = 'accepted'
    union
    select u.latin_coach_id, u.id, 'latin' from users u join coaches c on c.coach_id = u.latin_coach_id
    union
    select u.ballroom_coach_id, u.id, 'ballroom' from users u join coaches c on c.coach_id = u.ballroom_coach_id
  )
  select l.coach_id, l.student_id,
         case when bool_or(l.category = 'latin') and bool_or(l.category = 'ballroom') then 'ten_dance'
              when bool_or(l.category = 'ballroom') then 'ballroom'
              when bool_or(l.category = 'latin') then 'latin'
              else 'ten_dance' end,
         min(c.sharing)
    from links l
    join coaches c on c.coach_id = l.coach_id
    join users st on st.id = l.student_id and st.role = 'student'
   group by l.coach_id, l.student_id;
$function$;
revoke all on function public._studio_links(uuid) from public, anon, authenticated;

create or replace function public._style_category(p_style text)
returns text language sql immutable as $$
  select case p_style when 'latin' then 'latin' when 'ballroom' then 'ballroom' else null end;
$$;

-- The last snapshot of a month (null when there is none).
create or replace function public._readiness_at(p_user uuid, p_style text, p_month date)
returns integer
language sql
stable
security definer
set search_path to 'public'
as $function$
  select rs.percent from readiness_snapshots rs
   where rs.user_id = p_user
     and rs.category = coalesce(public._style_category(p_style), 'all')
     and rs.day >= p_month and rs.day < (p_month + interval '1 month')::date
   order by rs.day desc limit 1;
$function$;
revoke all on function public._readiness_at(uuid, text, date) from public, anon, authenticated;

create or replace function public.snapshot_studio_readiness()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_n int;
  v_day date := (now() at time zone 'Europe/London')::date;
begin
  insert into readiness_snapshots (user_id, category, day, percent)
  select x.student_id, x.cat, v_day, x.pct
    from (
      select distinct l.student_id, coalesce(public._style_category(l.style), 'all') as cat,
             public._readiness_percent(l.student_id, public._style_category(l.style)) as pct
        from studios s, lateral public._studio_links(s.id) l
    ) x
   where x.pct is not null
  on conflict (user_id, category, day) do update set percent = excluded.percent;
  get diagnostics v_n = row_count;
  return v_n;
end;
$function$;
revoke all on function public.snapshot_studio_readiness() from public, anon, authenticated;

select cron.unschedule('snapshot-studio-readiness')
 where exists (select 1 from cron.job where jobname = 'snapshot-studio-readiness');
select cron.schedule('snapshot-studio-readiness', '50 2 * * *',
  $cron$ select public.snapshot_studio_readiness(); $cron$);

-- ═══ 7. one row per (coach, student) with this month's numbers ════════════════

create or replace function public._studio_rows(p_studio uuid, p_month date)
returns table (
  coach_id uuid, student_id uuid, style text, sharing text,
  full_name text, is_minor boolean,
  readiness integer, readiness_prev integer,
  lesson_count integer, last_lesson_at timestamptz, last_practice_at timestamptz
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  with bounds as (
    select (p_month::timestamp at time zone 'Europe/London') as t0,
           ((p_month + interval '1 month')::timestamp at time zone 'Europe/London') as t1
  ),
  l as (select * from public._studio_links(p_studio))
  select l.coach_id, l.student_id, l.style, l.sharing,
         st.name,
         (st.account_for = 'child' or exists (select 1 from guardians g where g.child_id = st.id)),
         public._readiness_percent(l.student_id, public._style_category(l.style)),
         public._readiness_at(l.student_id, l.style, (p_month - interval '1 month')::date),
         (select count(*)::int from class_inputs ci, bounds b
           where ci.user_id = l.coach_id and ci.is_deleted is not true
             and ci.created_at >= b.t0 and ci.created_at < b.t1
             and (ci.student_id = l.student_id or l.student_id = any (coalesce(ci.student_ids, '{}'))
                  or exists (select 1 from attendance_responses ar
                              where ar.class_input_id = ci.id and ar.student_id = l.student_id and ar.attended))),
         (select max(ci.created_at) from class_inputs ci
           where ci.user_id = l.coach_id and ci.is_deleted is not true
             and (ci.student_id = l.student_id or l.student_id = any (coalesce(ci.student_ids, '{}'))
                  or exists (select 1 from attendance_responses ar
                              where ar.class_input_id = ci.id and ar.student_id = l.student_id and ar.attended))),
         (select max(pl.completed_at) from practice_logs pl
            join focus_points fp on fp.id = pl.focus_point_id
            join class_inputs ci on ci.id = fp.class_input_id
           where pl.student_id = l.student_id and ci.user_id = l.coach_id and pl.completed_at is not null)
    from l join users st on st.id = l.student_id;
$function$;
revoke all on function public._studio_rows(uuid, date) from public, anon, authenticated;

create or replace function public._studio_month(p_month date)
returns date language sql stable as $$
  select coalesce(date_trunc('month', p_month)::date,
                  date_trunc('month', now() at time zone 'Europe/London')::date);
$$;

create or replace function public._studio_guard(p_studio uuid)
returns void
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  if not public.is_studio_member(p_studio) then
    raise exception 'Not a member of this studio.' using errcode = '42501';
  end if;
end;
$function$;
revoke all on function public._studio_guard(uuid) from public, anon, authenticated;

-- Monthly average of one coach's (or every) student, oldest first, 6 points.
-- The current month is live; past months come from the snapshots.
create or replace function public._studio_trend(p_studio uuid, p_month date, p_coach uuid default null)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  with months as (
    select (p_month - (n || ' month')::interval)::date as m from generate_series(5, 0, -1) n
  ),
  l as (select * from public._studio_links(p_studio) where p_coach is null or coach_id = p_coach),
  live as (
    select round(avg(public._readiness_percent(l.student_id, public._style_category(l.style))))::int as v from l
  )
  select jsonb_agg(jsonb_build_object(
           'month', to_char(m.m, 'YYYY-MM-DD'),
           'value', case when m.m = p_month then (select v from live)
                         else (select round(avg(public._readiness_at(l.student_id, l.style, m.m)))::int from l) end)
         order by m.m)
    from months m;
$function$;
revoke all on function public._studio_trend(uuid, date, uuid) from public, anon, authenticated;

-- ═══ 8. dashboard reads (members only) ════════════════════════════════════════

-- The studios the signed-in person runs (account menu, studio switcher).
create or replace function public.studio_my_studios()
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'role', m.role)
                            order by s.name), '[]'::jsonb)
    from studio_members m join studios s on s.id = m.studio_id
   where m.user_id = auth.uid();
$function$;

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

-- Counts by status, private coaches included as numbers.
create or replace function public.studio_dashboard_student_stats(p_studio uuid, p_month date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_month date := public._studio_month(p_month);
  v jsonb;
begin
  perform public._studio_guard(p_studio);
  with r as (select * from public._studio_rows(p_studio, v_month)),
  per_student as (
    select student_id,
           bool_or(sharing = 'shares_details') as named,
           min(readiness) as worst
      from r group by student_id
  )
  select jsonb_build_object(
           'total', count(*),
           'named', count(*) filter (where named),
           'private', count(*) filter (where not named),
           'ready', count(*) filter (where worst >= 70),
           'on_track', count(*) filter (where worst >= 60 and worst < 70),
           'behind', count(*) filter (where worst < 60))
    into v from per_student;
  return v;
end;
$function$;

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
         count(*) filter (where ci.created_at >= v_p0 and ci.created_at < v_t0)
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

-- One row per coach. A private coach: numbers only, no lesson date, and no
-- average when fewer than 3 of their students have one.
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
           count(ci.*) filter (where ci.created_at >= v_p0 and ci.created_at < v_t0)::int as n_prev,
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

-- Every student: named rows for coaches who share, one counted line per private coach.
create or replace function public.studio_dashboard_students(p_studio uuid, p_month date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_month date := public._studio_month(p_month);
  v jsonb;
begin
  perform public._studio_guard(p_studio);
  with r as (select * from public._studio_rows(p_studio, v_month)),
  c as (select id, name from users where studio_id = p_studio and role = 'coach'),
  named as (
    select jsonb_build_object(
             'kind', 'named', 'id', r.student_id, 'full_name', coalesce(r.full_name, ''),
             'style', r.style, 'level', null,
             'coach_id', r.coach_id, 'coach_name', coalesce(c.name, ''),
             'readiness', r.readiness, 'lesson_count', r.lesson_count,
             'last_lesson_at', r.last_lesson_at, 'last_practice_at', r.last_practice_at,
             'is_minor', r.is_minor) as j,
           r.full_name as k
      from r join c on c.id = r.coach_id
     where r.sharing = 'shares_details'
  ),
  grp as (
    select jsonb_build_object(
             'kind', 'private_group', 'coach_id', r.coach_id, 'coach_name', coalesce(c.name, ''),
             'coach_styles', to_jsonb(array_agg(distinct r.style)),
             'student_count', count(*),
             'behind_count', case when count(*) >= 3 then count(*) filter (where r.readiness < 60) end,
             'lesson_count', sum(r.lesson_count)) as j,
           '~' || coalesce(c.name, '') as k
      from r join c on c.id = r.coach_id
     where r.sharing = 'private'
     group by r.coach_id, c.name
  )
  select coalesce(jsonb_agg(j order by k), '[]'::jsonb) into v
    from (select * from named union all select * from grp) x;
  return v;
end;
$function$;

-- One student, only through a coach who shares. Null otherwise (a private
-- coach's students have no id the studio can see).
create or replace function public.studio_dashboard_student(p_studio uuid, p_student uuid, p_month date default null)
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
  r record;
  v_coach_name text;
  v_sessions int;
  v_sessions_prev int;
  v_skipped int := 0;
  a record;
  v_focus jsonb;
begin
  perform public._studio_guard(p_studio);
  select * into r from public._studio_rows(p_studio, v_month) x
   where x.student_id = p_student and x.sharing = 'shares_details'
   order by x.lesson_count desc limit 1;
  if r.student_id is null then return null; end if;
  select name into v_coach_name from users where id = r.coach_id;

  -- Practice on this coach's points only.
  select count(*) filter (where pl.completed_at >= v_t0 and pl.completed_at < v_t1),
         count(*) filter (where pl.completed_at >= v_p0 and pl.completed_at < v_t0)
    into v_sessions, v_sessions_prev
    from practice_logs pl
    join focus_points fp on fp.id = pl.focus_point_id
    join class_inputs ci on ci.id = fp.class_input_id
   where pl.student_id = p_student and ci.user_id = r.coach_id and pl.completed_at is not null;

  -- Group lessons with this coach the student said they missed, in a row, latest first.
  for a in
    select ar.attended from attendance_responses ar join class_inputs ci on ci.id = ar.class_input_id
     where ar.student_id = p_student and ci.user_id = r.coach_id and ci.is_deleted is not true
     order by ci.created_at desc
  loop
    exit when a.attended is distinct from false;
    v_skipped := v_skipped + 1;
  end loop;

  -- Focus areas from this coach's lessons: topic and state, never notes.
  select coalesce(jsonb_agg(f.j order by f.since desc), '[]'::jsonb) into v_focus
    from (
      select jsonb_build_object(
               'id', fp.id,
               'dance', coalesce(fp.dance[1], ''),
               'topic', fp.name,
               'since', fp.created_at,
               'state', case when fp.reactivated then 'returning'
                             when lp.last_at is null or lp.last_at < now() - interval '14 days' then 'stalled'
                             else 'improving' end,
               'weeks', case when not coalesce(fp.reactivated, false)
                                  and (lp.last_at is null or lp.last_at < now() - interval '14 days')
                             then floor(extract(epoch from now() - coalesce(lp.last_at, fp.created_at)) / 604800)::int end) as j,
             fp.created_at as since
        from focus_points fp
        join class_inputs ci on ci.id = fp.class_input_id
        left join lateral (select max(pl.completed_at) as last_at from practice_logs pl
                            where pl.focus_point_id = fp.id and pl.completed_at is not null) lp on true
       where fp.user_id = p_student and ci.user_id = r.coach_id
         and fp.status = 'active' and fp.is_other = false
         and fp.is_deleted is not true and fp.is_archived is not true
         and fp.focus_role is distinct from 'bonus'
       order by fp.created_at desc
       limit 6
    ) f;

  return jsonb_build_object(
    'kind', 'named', 'id', r.student_id, 'full_name', coalesce(r.full_name, ''),
    'style', r.style, 'level', null,
    'coach_id', r.coach_id, 'coach_name', coalesce(v_coach_name, ''),
    'readiness', r.readiness, 'lesson_count', r.lesson_count,
    'last_lesson_at', r.last_lesson_at, 'last_practice_at', r.last_practice_at,
    'is_minor', r.is_minor,
    'pronouns', 'they',
    'readiness_delta_pts', case when r.readiness is not null and r.readiness_prev is not null
                                then r.readiness - r.readiness_prev end,
    'practice_sessions', v_sessions,
    'practice_delta', case when v_sessions_prev > 0 then v_sessions - v_sessions_prev end,
    'trend', (select jsonb_agg(jsonb_build_object(
                       'month', to_char(m, 'YYYY-MM-DD'),
                       'value', case when m = v_month then r.readiness
                                     else public._readiness_at(p_student, r.style, m) end) order by m)
                from (select (v_month - (n || ' month')::interval)::date as m from generate_series(5, 0, -1) n) mm),
    'skipped_lessons', v_skipped,
    'focus_areas', v_focus,
    'next_event', null,
    'entered_next_event', false,
    'next_studio_event', null);
end;
$function$;

-- One coach. Sharing: their students, topics they correct most, trends.
-- Private: totals only.
create or replace function public.studio_dashboard_coach(p_studio uuid, p_coach uuid, p_month date default null)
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
  v_row jsonb;
  v_studio_r int;
  v_given int; v_fixed int; v_sgiven int; v_sfixed int;
  v_students jsonb;
  v_topics jsonb;
begin
  perform public._studio_guard(p_studio);
  select e into v_row from jsonb_array_elements(public.studio_dashboard_coaches(p_studio, v_month)) e
   where e ->> 'id' = p_coach::text;
  if v_row is null then return null; end if;

  select round(avg(readiness))::int into v_studio_r from public._studio_rows(p_studio, v_month);

  if v_row ->> 'sharing' = 'private' then
    return v_row || jsonb_build_object('studio_readiness', v_studio_r, 'next_event', null, 'couples_entered', 0);
  end if;

  select count(*) filter (where ci.user_id = p_coach),
         count(*) filter (where ci.user_id = p_coach and fixed),
         count(*), count(*) filter (where fixed)
    into v_given, v_fixed, v_sgiven, v_sfixed
    from (
      select fp.*, coalesce(fp.practice_count, 0)
                   >= coalesce(fp.train_target, case when fp.tier = 'critical' then 3 else 2 end) as fixed
        from focus_points fp
       where fp.is_other = false and fp.is_deleted is not true and fp.alias_of is null
         and fp.focus_role is distinct from 'bonus'
    ) fp
    join class_inputs ci on ci.id = fp.class_input_id
    join users c on c.id = ci.user_id
   where c.studio_id = p_studio and c.role = 'coach'
     and ci.created_at >= v_t0 and ci.created_at < v_t1;

  select coalesce(jsonb_agg(t.j order by t.times desc, t.topic), '[]'::jsonb) into v_topics
    from (
      select jsonb_build_object('dance', coalesce(min(fp.dance[1]), ''), 'topic', min(fp.name),
                                'times', count(*), 'students', count(distinct fp.user_id)) as j,
             count(*) as times, min(fp.name) as topic
        from focus_points fp join class_inputs ci on ci.id = fp.class_input_id
       where ci.user_id = p_coach and ci.created_at >= v_t0 and ci.created_at < v_t1
         and fp.is_other = false and fp.is_deleted is not true and fp.focus_role is distinct from 'bonus'
       group by coalesce(fp.normalized_name, lower(fp.name))
       order by count(*) desc, min(fp.name)
       limit 5
    ) t;

  select coalesce(jsonb_agg(s order by s ->> 'full_name'), '[]'::jsonb) into v_students
    from jsonb_array_elements(public.studio_dashboard_students(p_studio, v_month)) s
   where s ->> 'kind' = 'named' and s ->> 'coach_id' = p_coach::text;

  return v_row || jsonb_build_object(
    'ready_count', (select count(*) from jsonb_array_elements(v_students) s where (s ->> 'readiness')::int >= 70),
    'corrections_fixed', v_fixed,
    'corrections_given', v_given,
    'studio_readiness', v_studio_r,
    'studio_corrections_pct', case when v_sgiven > 0 then round(v_sfixed * 100.0 / v_sgiven)::int else 0 end,
    'trend', public._studio_trend(p_studio, v_month, p_coach),
    'studio_trend', public._studio_trend(p_studio, v_month),
    'most_corrected', v_topics,
    'students', v_students,
    'next_event', null,
    'entries', '[]'::jsonb);
end;
$function$;

create or replace function public.studio_dashboard_pending_invites(p_studio uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare v jsonb;
begin
  perform public._studio_guard(p_studio);
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'email', email, 'invited_at', created_at)
                            order by created_at desc), '[]'::jsonb)
    into v from studio_coach_invites
   where studio_id = p_studio and accepted_at is null and revoked_at is null;
  return v;
end;
$function$;

-- A new studio's set-up: lessons so far, coaches joined or invited, students.
create or replace function public.studio_dashboard_onboarding(p_studio uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare v jsonb;
begin
  perform public._studio_guard(p_studio);
  with c as (
    select u.id, u.name, u.email, s.sharing, s.joined_at,
           (select count(*) from class_inputs ci where ci.user_id = u.id and ci.is_deleted is not true
              and ci.created_at >= s.joined_at)::int as lessons
      from users u join studio_coach_sharing s on s.coach_id = u.id and s.studio_id = p_studio
     where u.studio_id = p_studio and u.role = 'coach'
  )
  select jsonb_build_object(
    'lessons_recorded', (select coalesce(sum(lessons), 0) from c),
    'lessons_needed', 3,
    'coaches', (
      select coalesce(jsonb_agg(x.j order by x.at), '[]'::jsonb) from (
        select jsonb_build_object('id', c.id, 'full_name', coalesce(c.name, ''), 'email', coalesce(c.email, ''),
                                  'status', 'joined', 'styles', '[]'::jsonb, 'sharing', c.sharing,
                                  'lesson_count', c.lessons, 'joined_at', c.joined_at,
                                  'invited_at', coalesce((select min(i.created_at) from studio_coach_invites i
                                                           where i.studio_id = p_studio and i.accepted_by = c.id), c.joined_at)) as j,
               c.joined_at as at
          from c
        union all
        select jsonb_build_object('id', i.id, 'full_name', '', 'email', i.email, 'status', 'pending',
                                  'styles', '[]'::jsonb, 'sharing', null, 'lesson_count', 0,
                                  'joined_at', null, 'invited_at', i.created_at), i.created_at
          from studio_coach_invites i
         where i.studio_id = p_studio and i.accepted_at is null and i.revoked_at is null
      ) x),
    'coaches_planned', (select count(*) from c)
                       + (select count(*) from studio_coach_invites i
                           where i.studio_id = p_studio and i.accepted_at is null and i.revoked_at is null),
    'students_joined', (select count(distinct student_id) from public._studio_links(p_studio)),
    'privacy_reviewed', (select privacy_reviewed_at is not null from studios where id = p_studio))
    into v;
  return v;
end;
$function$;

-- ═══ 9. dashboard writes ══════════════════════════════════════════════════════

-- Sign-up: the caller creates a studio and becomes its owner.
create or replace function public.studio_create(
  p_name text, p_city text default null, p_address text default null,
  p_styles text[] default '{}', p_class_tags text[] default '{}')
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_id uuid;
  v_code text;
begin
  if auth.uid() is null then raise exception 'Not signed in.'; end if;
  if not exists (select 1 from users where id = auth.uid()) then
    raise exception 'Finish creating your account first.';
  end if;
  if coalesce(btrim(p_name), '') = '' then raise exception 'Studio name is required.'; end if;
  if exists (select 1 from studios where lower(name) = lower(btrim(p_name))) then
    raise exception 'A studio with that name already exists. Contact us to claim it.' using errcode = '23505';
  end if;
  insert into studios (name, created_by, city, address, styles, class_tags)
  values (btrim(p_name), auth.uid(), nullif(btrim(p_city), ''), nullif(btrim(p_address), ''),
          coalesce(p_styles, '{}'), coalesce(p_class_tags, '{}'))
  returning id, code into v_id, v_code;
  insert into studio_members (studio_id, user_id, role) values (v_id, auth.uid(), 'owner');
  return jsonb_build_object('id', v_id, 'code', v_code);
end;
$function$;

create or replace function public.studio_update_profile(p_studio uuid, p_patch jsonb)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if not public.is_studio_member(p_studio, array['owner', 'manager']) then
    raise exception 'Only the owner or a manager can change the studio.' using errcode = '42501';
  end if;
  update studios set
    name = case when p_patch ? 'name' and coalesce(btrim(p_patch ->> 'name'), '') <> ''
                then btrim(p_patch ->> 'name') else name end,
    city = case when p_patch ? 'city' then nullif(btrim(p_patch ->> 'city'), '') else city end,
    address = case when p_patch ? 'address' then nullif(btrim(p_patch ->> 'address'), '') else address end,
    styles = case when p_patch ? 'styles'
                  then array(select jsonb_array_elements_text(p_patch -> 'styles')) else styles end,
    class_tags = case when p_patch ? 'class_tags'
                      then array(select jsonb_array_elements_text(p_patch -> 'class_tags')) else class_tags end,
    avg_spend_per_student_gbp = case when p_patch ? 'avg_spend_per_student_gbp'
                                     then (p_patch ->> 'avg_spend_per_student_gbp')::numeric
                                     else avg_spend_per_student_gbp end,
    privacy_reviewed_at = case when (p_patch ->> 'privacy_reviewed')::boolean is true
                               then coalesce(privacy_reviewed_at, now()) else privacy_reviewed_at end,
    updated_at = now()
  where id = p_studio;
end;
$function$;

-- Stores the invitation. The email itself is sent by phase 2 (Resend).
create or replace function public.studio_invite_coach(p_studio uuid, p_email text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_email text := lower(btrim(p_email));
  v_id uuid;
begin
  if not public.is_studio_member(p_studio, array['owner', 'manager', 'admin']) then
    raise exception 'Not a member of this studio.' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That email does not look right.'; end if;
  if exists (select 1 from users where lower(email) = v_email and studio_id = p_studio and role = 'coach') then
    raise exception 'This coach is already in your studio.';
  end if;
  select id into v_id from studio_coach_invites
   where studio_id = p_studio and email = v_email and accepted_at is null and revoked_at is null;
  if v_id is null then
    insert into studio_coach_invites (studio_id, email, invited_by)
    values (p_studio, v_email, auth.uid()) returning id into v_id;
  end if;
  return jsonb_build_object('id', v_id, 'email', v_email);
end;
$function$;

create or replace function public.studio_revoke_invite(p_invite uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_studio uuid;
begin
  select studio_id into v_studio from studio_coach_invites where id = p_invite;
  if v_studio is null or not public.is_studio_member(v_studio, array['owner', 'manager', 'admin']) then
    raise exception 'Invitation not found.';
  end if;
  update studio_coach_invites set revoked_at = now()
   where id = p_invite and accepted_at is null and revoked_at is null;
end;
$function$;

-- ═══ grants: the public functions, signed-in callers only ════════════════════
do $$
declare f text;
begin
  foreach f in array array[
    'studio_my_studios()',
    'studio_dashboard_studio(uuid)',
    'studio_dashboard_student_stats(uuid, date)',
    'studio_dashboard_overview(uuid, date)',
    'studio_dashboard_coaches(uuid, date)',
    'studio_dashboard_students(uuid, date)',
    'studio_dashboard_student(uuid, uuid, date)',
    'studio_dashboard_coach(uuid, uuid, date)',
    'studio_dashboard_pending_invites(uuid)',
    'studio_dashboard_onboarding(uuid)',
    'studio_create(text, text, text, text[], text[])',
    'studio_update_profile(uuid, jsonb)',
    'studio_invite_coach(uuid, text)',
    'studio_revoke_invite(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- First history point, so next month already has a delta.
select public.snapshot_studio_readiness();

-- ═══ checks ═══
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated', 'email', 'x@test')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create or replace function pg_temp.as_admin() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '{}', true);
end $$;


create temp table links as select * from public._studio_links('4889f2cc-b877-4991-ad2f-55bf00c10059');
grant select on links to authenticated;

create temp table t_result (step text, ok boolean, detail text);
grant all on t_result to authenticated;

do $$
declare
  v_studio uuid := '4889f2cc-b877-4991-ad2f-55bf00c10059';   -- SangriStudio Dancing
  v_coach  uuid := 'b34fc050-3431-49e7-bf8f-0df0560dcbe3';   -- David Yates
  v_member uuid := 'ce2cc7b2-da5e-45f9-ab29-c7841b6ce255';   -- loic@useinbetween.com
  v_other  uuid := 'f043dc6c-a47e-4e9e-aa31-6dd7aa2992f0';   -- loicstudent, not a member
  v_other_studio uuid := 'e4b0c90d-3160-4de2-b0e0-7bccc4069269';
  j jsonb; j2 jsonb; n int; ok boolean; v_student uuid; v_inv uuid;
begin
  -- 1. the public picker keeps the name, loses the code
  insert into t_result values ('anon reads studios.name', has_column_privilege('anon', 'public.studios', 'name', 'select'), null);
  insert into t_result values ('anon cannot read studios.code', not has_column_privilege('anon', 'public.studios', 'code', 'select'), null);
  insert into t_result values ('authenticated cannot read studios.avg_spend', not has_column_privilege('authenticated', 'public.studios', 'avg_spend_per_student_gbp', 'select'), null);
  insert into t_result values ('every studio got a code', not exists (select 1 from studios where code !~ '^[A-Z]{4}-[0-9]{4}$'), (select string_agg(code, ',') from studios));

  -- 2. backfill: coaches in studios are private
  insert into t_result values ('coaches backfilled private',
    (select count(*) from studio_coach_sharing where sharing <> 'private') = 0
    and (select count(*) from studio_coach_sharing) = (select count(*) from users where role = 'coach' and studio_id is not null), null);
  insert into t_result values ('first snapshot taken', (select count(*) from readiness_snapshots) > 0, (select count(*)::text from readiness_snapshots));

  insert into studio_members (studio_id, user_id, role) values (v_studio, v_member, 'owner');

  -- 3. a stranger gets nothing
  perform pg_temp.as_user(v_other);
  begin
    perform studio_dashboard_overview(v_studio);
    insert into t_result values ('non-member is refused', false, 'no error');
  exception when others then
    insert into t_result values ('non-member is refused', sqlstate = '42501', sqlerrm);
  end;
  begin
    perform 1 from studio_coach_sharing; get diagnostics n = row_count;
    insert into t_result values ('non-member sees no sharing rows', n = 0, n::text);
  end;
  begin
    perform 1 from readiness_snapshots;
    insert into t_result values ('snapshots closed to users', false, 'readable');
  exception when others then
    insert into t_result values ('snapshots closed to users', true, sqlerrm);
  end;
  begin
    perform _readiness_percent(v_coach, null);
    insert into t_result values ('internal readiness closed', false, 'callable');
  exception when others then
    insert into t_result values ('internal readiness closed', true, sqlerrm);
  end;

  -- 4. member, coach PRIVATE: numbers only
  perform pg_temp.as_user(v_member);
  j := studio_dashboard_studio(v_studio);
  insert into t_result values ('studio has owner', j -> 'owner' ->> 'id' = v_member::text, j::text);
  j := studio_dashboard_coaches(v_studio);
  j2 := (select e from jsonb_array_elements(j) e where e ->> 'id' = v_coach::text);
  insert into t_result values ('private coach listed', j2 ->> 'sharing' = 'private', j2::text);
  insert into t_result values ('private coach: no lesson date', not (j2 ? 'last_lesson_at'), j2::text);
  j := studio_dashboard_students(v_studio);
  insert into t_result values ('private coach: no named students',
    not exists (select 1 from jsonb_array_elements(j) e where e ->> 'coach_id' = v_coach::text and e ->> 'kind' = 'named'), left(j::text, 400));
  insert into t_result values ('private coach: one counted line',
    (select count(*) from jsonb_array_elements(j) e where e ->> 'coach_id' = v_coach::text and e ->> 'kind' = 'private_group') = 1
    and not exists (select 1 from jsonb_array_elements(j) e where e ->> 'kind' = 'private_group' and (e ? 'id' or e ? 'full_name')), left(j::text, 400));
  select l.student_id into v_student from (select * from pg_temp.links) l limit 1;
  j := studio_dashboard_student(v_studio, v_student);
  insert into t_result values ('private coach: student detail closed', j is null, coalesce(j::text, 'null'));
  j := studio_dashboard_coach(v_studio, v_coach);
  insert into t_result values ('private coach detail: totals only',
    j ->> 'sharing' = 'private' and not (j ? 'students') and not (j ? 'most_corrected'), left(j::text, 300));
  j := studio_dashboard_overview(v_studio);
  insert into t_result values ('overview builds', j is not null and jsonb_array_length(j -> 'trend') = 6
    and jsonb_array_length(j -> 'heatmap' -> 'levels') = 5, left(j::text, 500));
  j := studio_dashboard_student_stats(v_studio);
  insert into t_result values ('stats count students', (j ->> 'total')::int > 0 and (j ->> 'named')::int = 0, j::text);

  -- 5. the coach shares
  perform pg_temp.as_user(v_coach);
  j := coach_set_studio_sharing('shares_details');
  insert into t_result values ('coach can share', j ->> 'sharing' = 'shares_details', j::text);
  begin
    update studio_coach_sharing set sharing = 'shares_details' where coach_id <> v_coach;
    get diagnostics n = row_count;
    insert into t_result values ('coach cannot write the table', n = 0, n::text);
  exception when others then
    insert into t_result values ('coach cannot write the table', true, sqlerrm);
  end;

  perform pg_temp.as_user(v_member);
  j := studio_dashboard_students(v_studio);
  insert into t_result values ('sharing coach: named students',
    (select count(*) from jsonb_array_elements(j) e where e ->> 'coach_id' = v_coach::text and e ->> 'kind' = 'named') > 0, left(j::text, 400));
  j := studio_dashboard_student(v_studio, v_student);
  insert into t_result values ('sharing coach: student detail', j is not null and j ? 'focus_areas'
    and jsonb_array_length(j -> 'trend') = 6, left(coalesce(j::text, 'null'), 600));
  insert into t_result values ('student detail: no notes or audio',
    j::text !~* '(coach_note|transcript|audio|context|drill|session_note)', null);
  j := studio_dashboard_coach(v_studio, v_coach);
  insert into t_result values ('sharing coach detail', j ->> 'sharing' = 'shares_details' and j ? 'students' and j ? 'last_lesson_at', left(j::text, 600));
  begin
    perform studio_update_profile(v_studio, '{"city":"London","avg_spend_per_student_gbp":120,"privacy_reviewed":true}');
    j := studio_dashboard_studio(v_studio);
    insert into t_result values ('owner edits profile', j ->> 'city' = 'London' and (j ->> 'privacy_reviewed')::boolean, j::text);
  end;

  -- 6. invitations, and the coach arriving
  j := studio_invite_coach(v_studio, ' Jakbeale@Hotmail.com ');
  v_inv := (j ->> 'id')::uuid;
  j2 := studio_invite_coach(v_studio, 'jakbeale@hotmail.com');
  insert into t_result values ('invite is stored once', (j2 ->> 'id')::uuid = v_inv, j2::text);
  j := studio_dashboard_pending_invites(v_studio);
  insert into t_result values ('invite pending', jsonb_array_length(j) = 1, j::text);

  perform pg_temp.as_admin();
  update users set studio_id = v_studio where id = '13c78cf8-c3ac-476e-8e67-cb0349e40db8';  -- jakbeale joins
  insert into t_result values ('joining accepts the invite',
    (select accepted_at is not null from studio_coach_invites where id = v_inv), null);
  insert into t_result values ('arriving coach is private',
    (select sharing from studio_coach_sharing where coach_id = '13c78cf8-c3ac-476e-8e67-cb0349e40db8') = 'private', null);

  -- 7. a coach who leaves goes back to private, and the studio loses them
  update users set studio_id = v_other_studio where id = v_coach;
  insert into t_result values ('changing studio resets to private',
    (select sharing from studio_coach_sharing where coach_id = v_coach) = 'private'
    and (select studio_id from studio_coach_sharing where coach_id = v_coach) = v_other_studio, null);
  perform pg_temp.as_user(v_member);
  j := studio_dashboard_students(v_studio);
  insert into t_result values ('former coach gone from studio',
    not exists (select 1 from jsonb_array_elements(j) e where e ->> 'coach_id' = v_coach::text), null);

  -- 8. small private groups: no average
  perform pg_temp.as_admin();
  update users set studio_id = v_studio where id = v_coach;
  perform pg_temp.as_user(v_member);
  j := studio_dashboard_coaches(v_studio);
  insert into t_result values ('small private coach: average withheld',
    not exists (select 1 from jsonb_array_elements(j) e
                 where e ->> 'sharing' = 'private' and (e ->> 'student_count')::int < 3
                   and (e -> 'avg_readiness' <> 'null'::jsonb or e -> 'behind_count' <> 'null'::jsonb)), left(j::text, 600));

  -- 9. sign-up creates a studio with its owner
  perform pg_temp.as_user(v_other);
  j := studio_create('Test Studio Zeta', 'Leeds', null, array['latin'], array['Juniors']);
  insert into t_result values ('studio_create makes an owner',
    (select role from studio_members where studio_id = (j ->> 'id')::uuid and user_id = v_other) = 'owner', j::text);
  begin
    perform studio_create('sangristudio dancing');
    insert into t_result values ('duplicate name refused', false, 'created');
  exception when others then
    insert into t_result values ('duplicate name refused', true, sqlerrm);
  end;
  j := studio_my_studios();
  insert into t_result values ('my studios', jsonb_array_length(j) = 1, j::text);

  perform pg_temp.as_admin();
end $$;

do $$ declare f text; begin
  select string_agg(step || ' — ' || coalesce(detail, ''), E'\n') into f from t_result where not ok;
  if f is not null then raise exception E'FAILED:\n%', f; end if;
end $$;
select step, ok, left(detail, 200) detail from t_result;
rollback;
