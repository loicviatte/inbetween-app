-- Competitions, V1 data model (spec-competitions.md, 12 December 2026).
-- PROPOSAL — NOT APPLIED. To review with Loïc before it touches production,
-- and not before the legal basis + privacy policy line are confirmed (spec,
-- "Points à vérifier avant la mise en production").
--
-- What this file does
--   * Stores competitions entered by the dancer (or for them by a coach):
--     competitions → categories (one date each, Latin OR Standard, solo or
--     couple) → the dancers who hold it (owner, partner auto-added).
--   * Debrief per category: round reached (the only required answer), place
--     (optional), "I withdrew". Feelings and words live in a SEPARATE table
--     with a narrower audience (rule 22b).
--   * Imported detailed marks in one format (rule 30): result per category
--     (couple number, N couples, direct final), each judge's mark per round
--     and dance (a cross before the final, a place in the final), judges by name.
--   * Preparation: days per student set by the coach (default 7), plans sent
--     to the coach (waiting / accepted / refused / expired / stopped) and their
--     focus points. Enforcing the focus-point pause is step 2 (yoda-score,
--     release_class_to_coach, publish-expired-fps): only the helper is here.
--   * Lesson ideas for the coach (rule 53) and the stats settings (σ, trends
--     switch) editable without an app release (acceptance criterion).
--
-- Who sees what — enforced here, server side (acceptance criterion)
--   competitions, categories, debriefs, results, marks:
--     the dancer, the partner (only if they have an account: they are a row in
--     competition_dancers), the dancer's coach, the parent of a minor, admin.
--     The studio reads through a SECURITY DEFINER RPC only (rule 22: every
--     student by name, also with a private coach — an exception that covers
--     competitions only).
--   competition_feelings (scale, words, voice note):
--     the dancer, their coach, their parent. Never the partner, never the studio.
--   Writes go through RPCs (security definer, checked), never direct inserts.
--   A dancer cannot hide a result (rule 23): there is no hide column.
--
-- Rollback: at the end.

begin;

-- ─── settings ────────────────────────────────────────────────────────────────
create table if not exists public.competition_settings (
  id boolean primary key default true check (id),
  trends_enabled boolean not null default false,      -- rules 39-45, 57: off until recalibrated
  sigma_r numeric not null default 0.23,               -- rule 39
  sigma_dance numeric not null default 0.15,           -- rule 39
  sigma_group numeric not null default 0.18,           -- rule 43
  default_prep_days int not null default 7 check (default_prep_days between 1 and 28)
);
insert into public.competition_settings (id) values (true) on conflict do nothing;

-- ─── competitions ────────────────────────────────────────────────────────────
create table if not exists public.competitions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  venue text not null default '' check (char_length(venue) <= 120),
  added_by uuid references public.users(id) on delete set null,   -- the dancer, or the coach
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The dancers who hold the competition. The owner added (or confirmed) it;
-- a partner with an account receives it automatically for couple categories
-- (rule 6). Added by a coach: confirmed_at stays null until the dancer
-- confirms (rule 5) — no countdown, no preparation until then.
create table if not exists public.competition_dancers (
  competition_id uuid not null references public.competitions(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  role text not null check (role in ('owner', 'partner')),
  confirmed_at timestamptz,
  added_at timestamptz not null default now(),
  primary key (competition_id, user_id)
);
create index if not exists competition_dancers_user_idx on public.competition_dancers (user_id);

create table if not exists public.competition_categories (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions(id) on delete cascade,
  discipline text not null check (discipline in ('latin', 'standard')),   -- rule 2: never both
  level text not null default '' check (char_length(level) <= 60),
  age_group text not null default '' check (char_length(age_group) <= 60),
  partnering text not null check (partnering in ('solo', 'couple')),
  couple_id uuid references public.couples(id) on delete set null,
  day date not null,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists competition_categories_comp_idx on public.competition_categories (competition_id, day);

-- ─── debrief ─────────────────────────────────────────────────────────────────
create table if not exists public.competition_debriefs (
  category_id uuid not null references public.competition_categories(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  round text not null check (round in ('round_1','round_2','round_3','round_4','round_5',
                                       'quarter_final','semi_final','final','did_not_dance')),
  place int check (place is null or place >= 1),          -- optional (rule 19)
  place_tied boolean not null default false,              -- "=2nd" (rule 47)
  withdrew boolean not null default false,                -- "I withdrew" (rule 36)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (category_id, user_id)
);

-- Feelings and words: the dancer, their coach, the parent of a minor only.
create table if not exists public.competition_feelings (
  category_id uuid not null references public.competition_categories(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  feel smallint check (feel between 1 and 5),             -- Rough · Shaky · OK · Good · Great
  words text check (char_length(words) <= 2000),
  voice_path text,                                        -- competition-voice bucket
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (category_id, user_id)
);

-- ─── imported marks (rule 30) ────────────────────────────────────────────────
create table if not exists public.competition_results (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.competition_categories(id) on delete cascade,
  couple_number text,
  n_couples int check (n_couples is null or n_couples >= 1),
  direct_final boolean not null default false,            -- rule 31
  final_place numeric,                                    -- 3, or 2.5 for a tie (written "=2nd")
  final_place_tied boolean not null default false,
  source_url text,
  source_path text,                                       -- competition-docs bucket (PDF)
  confirmed_by uuid references public.users(id) on delete set null,
  confirmed_at timestamptz not null default now(),
  unique (category_id)
);

create table if not exists public.competition_marks (
  result_id uuid not null references public.competition_results(id) on delete cascade,
  round text not null,                                    -- as published ("1st round", "Final")
  round_index int not null,                               -- 1 = first round … last = final
  dance text not null,
  judge_letter text not null,
  judge_name text,
  crossed boolean,                                        -- rounds before the final
  place numeric,                                          -- the final
  primary key (result_id, round_index, dance, judge_letter)
);

-- Per round: how many couples danced it (to place an eliminated couple in the
-- middle of the eliminated band, rule 37) and the couple's per-dance place in
-- the final ("Final mark" table, rule 32).
create table if not exists public.competition_result_rounds (
  result_id uuid not null references public.competition_results(id) on delete cascade,
  round_index int not null,
  round text not null,
  couples_in_round int,
  recalled boolean,                                       -- went through to the next round
  primary key (result_id, round_index)
);
create table if not exists public.competition_result_dances (
  result_id uuid not null references public.competition_results(id) on delete cascade,
  dance text not null,
  place numeric,
  primary key (result_id, dance)
);

-- ─── preparation ─────────────────────────────────────────────────────────────
-- Days of preparation, set by the coach per student (rule 10). One row per
-- student; no row = competition_settings.default_prep_days.
create table if not exists public.competition_prep_days (
  student_id uuid primary key references public.users(id) on delete cascade,
  days int not null check (days between 1 and 21),
  set_by uuid references public.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.competition_plans (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions(id) on delete cascade,
  student_id uuid not null references public.users(id) on delete cascade,
  coach_id uuid not null references public.users(id) on delete cascade,
  status text not null default 'waiting'
    check (status in ('waiting','accepted','refused','expired','stopped')),
  opens_on date not null,                                 -- first day of preparation
  ends_on date not null,                                  -- last category day (pause lifts after)
  generated_at timestamptz not null default now(),
  answered_at timestamptz,
  unique (competition_id, student_id)
);
create index if not exists competition_plans_coach_idx on public.competition_plans (coach_id, status);

create table if not exists public.competition_plan_points (
  plan_id uuid not null references public.competition_plans(id) on delete cascade,
  focus_point_id uuid not null references public.focus_points(id) on delete cascade,
  position int not null,
  done_at timestamptz,
  primary key (plan_id, focus_point_id)
);

-- ─── lesson ideas (rule 53) ──────────────────────────────────────────────────
create table if not exists public.competition_lesson_ideas (
  id uuid primary key default gen_random_uuid(),
  result_id uuid not null references public.competition_results(id) on delete cascade,
  student_id uuid not null references public.users(id) on delete cascade,
  coach_id uuid not null references public.users(id) on delete cascade,
  kind text not null check (kind in ('weak_dance','isolated_judge','general_basics')),
  finding text not null,
  idea text not null,
  short text not null,                                    -- "Paso doble in full, at the end"
  focus_point_ids uuid[] not null default '{}',
  status text not null default 'proposed' check (status in ('proposed','added','ignored')),
  created_at timestamptz not null default now(),
  answered_at timestamptz
);
create index if not exists competition_lesson_ideas_coach_idx on public.competition_lesson_ideas (coach_id, status);

-- ─── who may see ─────────────────────────────────────────────────────────────
-- The caller coaches this student (accepted request or a direct style link).
create or replace function public.coaches_student(p_student uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from coach_requests r
                 where r.student_id = p_student and r.coach_id = auth.uid() and r.status = 'accepted')
      or exists (select 1 from users u
                 where u.id = p_student and auth.uid() in (u.latin_coach_id, u.ballroom_coach_id));
$$;

-- Competitions, categories, debriefs, results, marks (rule 22, 24).
create or replace function public.can_see_competition(p_comp uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select (auth.jwt() ->> 'email') = public.admin_email()
      or exists (select 1 from competition_dancers d
                 where d.competition_id = p_comp
                   and (d.user_id = auth.uid() or public.is_guardian_of(d.user_id) or public.coaches_student(d.user_id)));
$$;

-- Feelings and words (rule 22b): never the partner, never the studio.
create or replace function public.can_see_competition_feelings(p_user uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select p_user = auth.uid() or public.is_guardian_of(p_user) or public.coaches_student(p_user)
      or (auth.jwt() ->> 'email') = public.admin_email();
$$;

create or replace function public.competition_of_category(p_cat uuid)
returns uuid language sql stable security definer set search_path to 'public' as $$
  select competition_id from competition_categories where id = p_cat;
$$;

-- RLS: select only; every write goes through the RPCs below.
alter table public.competition_settings enable row level security;
alter table public.competitions enable row level security;
alter table public.competition_dancers enable row level security;
alter table public.competition_categories enable row level security;
alter table public.competition_debriefs enable row level security;
alter table public.competition_feelings enable row level security;
alter table public.competition_results enable row level security;
alter table public.competition_marks enable row level security;
alter table public.competition_result_rounds enable row level security;
alter table public.competition_result_dances enable row level security;
alter table public.competition_prep_days enable row level security;
alter table public.competition_plans enable row level security;
alter table public.competition_plan_points enable row level security;
alter table public.competition_lesson_ideas enable row level security;

create policy competition_settings_select on public.competition_settings for select to authenticated using (true);
create policy competitions_select on public.competitions for select to authenticated using (public.can_see_competition(id));
create policy competition_dancers_select on public.competition_dancers for select to authenticated using (public.can_see_competition(competition_id));
create policy competition_categories_select on public.competition_categories for select to authenticated using (public.can_see_competition(competition_id));
create policy competition_debriefs_select on public.competition_debriefs for select to authenticated
  using (public.can_see_competition(public.competition_of_category(category_id)));
create policy competition_feelings_select on public.competition_feelings for select to authenticated
  using (public.can_see_competition_feelings(user_id));
create policy competition_results_select on public.competition_results for select to authenticated
  using (public.can_see_competition(public.competition_of_category(category_id)));
create policy competition_marks_select on public.competition_marks for select to authenticated
  using (exists (select 1 from competition_results r where r.id = result_id
                 and public.can_see_competition(public.competition_of_category(r.category_id))));
create policy competition_result_rounds_select on public.competition_result_rounds for select to authenticated
  using (exists (select 1 from competition_results r where r.id = result_id
                 and public.can_see_competition(public.competition_of_category(r.category_id))));
create policy competition_result_dances_select on public.competition_result_dances for select to authenticated
  using (exists (select 1 from competition_results r where r.id = result_id
                 and public.can_see_competition(public.competition_of_category(r.category_id))));
create policy competition_prep_days_select on public.competition_prep_days for select to authenticated
  using (student_id = auth.uid() or public.coaches_student(student_id) or public.is_guardian_of(student_id));
-- Plans: the coach, and the student once accepted (the student never sees a waiting plan, rule 11).
create policy competition_plans_select on public.competition_plans for select to authenticated
  using (coach_id = auth.uid() or ((student_id = auth.uid() or public.is_guardian_of(student_id)) and status = 'accepted'));
create policy competition_plan_points_select on public.competition_plan_points for select to authenticated
  using (exists (select 1 from competition_plans p where p.id = plan_id
                 and (p.coach_id = auth.uid() or ((p.student_id = auth.uid() or public.is_guardian_of(p.student_id)) and p.status = 'accepted'))));
-- Ideas: the coach; the student sees only those added to the next lesson (rule 56).
create policy competition_lesson_ideas_select on public.competition_lesson_ideas for select to authenticated
  using (coach_id = auth.uid() or ((student_id = auth.uid() or public.is_guardian_of(student_id)) and status = 'added'));

revoke insert, update, delete on public.competition_settings, public.competitions, public.competition_dancers,
  public.competition_categories, public.competition_debriefs, public.competition_feelings, public.competition_results,
  public.competition_marks, public.competition_result_rounds, public.competition_result_dances,
  public.competition_prep_days, public.competition_plans, public.competition_plan_points,
  public.competition_lesson_ideas from anon, authenticated;

-- ─── RPCs (writes) ───────────────────────────────────────────────────────────
-- Add a competition (rule 4, 5, 6). p_for = the dancer; a coach may add for a
-- student they coach (then it waits for the dancer's confirmation).
-- p_categories: [{discipline, level, age_group, partnering, couple_id, day}]
create or replace function public.competition_add(p_for uuid, p_name text, p_venue text, p_categories jsonb)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_comp uuid; v_by_coach boolean; c jsonb; v_i int := 0;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  v_by_coach := p_for <> auth.uid();
  if v_by_coach and not public.coaches_student(p_for) then raise exception 'not your student'; end if;
  if jsonb_array_length(coalesce(p_categories, '[]')) = 0 then raise exception 'at least one category'; end if;

  insert into competitions (name, venue, added_by) values (trim(p_name), coalesce(trim(p_venue), ''), auth.uid())
  returning id into v_comp;
  insert into competition_dancers (competition_id, user_id, role, confirmed_at)
  values (v_comp, p_for, 'owner', case when v_by_coach then null else now() end);

  for c in select * from jsonb_array_elements(p_categories) loop
    v_i := v_i + 1;
    insert into competition_categories (competition_id, discipline, level, age_group, partnering, couple_id, day, position)
    values (v_comp, c->>'discipline', coalesce(c->>'level', ''), coalesce(c->>'age_group', ''),
            c->>'partnering', nullif(c->>'couple_id', '')::uuid, (c->>'day')::date, v_i);
  end loop;

  if v_by_coach then
    insert into notifications (user_id, type, title, body, data)
    values (p_for, 'competition_added_by_coach', 'Competition', (select coalesce(name, 'Your coach') from users where id = auth.uid())
            || ' added the ' || trim(p_name) || ' for you', jsonb_build_object('competition_id', v_comp));
  else
    perform public._competition_share_with_partner(v_comp, p_for);
  end if;
  return v_comp;
end $$;

-- A partner with an account receives the competition (couple categories), no confirmation.
create or replace function public._competition_share_with_partner(p_comp uuid, p_dancer uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_partner uuid;
begin
  select case when c.user_a_id = p_dancer then c.user_b_id else c.user_a_id end into v_partner
  from competition_categories k join couples c on c.id = k.couple_id
  where k.competition_id = p_comp and k.partnering = 'couple' and c.unpaired_at is null and c.guest_id is null
  limit 1;
  if v_partner is not null then
    insert into competition_dancers (competition_id, user_id, role, confirmed_at)
    values (p_comp, v_partner, 'partner', now()) on conflict do nothing;
    insert into notifications (user_id, type, title, body, data)
    values (v_partner, 'competition_added_by_partner', 'Competition',
            (select coalesce(name, 'Your partner') from users where id = p_dancer) || ' added the '
            || (select name from competitions where id = p_comp), jsonb_build_object('competition_id', p_comp));
  end if;
end $$;

create or replace function public.competition_confirm(p_comp uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  update competition_dancers set confirmed_at = now()
  where competition_id = p_comp and user_id = auth.uid() and confirmed_at is null;
  if not found then raise exception 'nothing to confirm'; end if;
  perform public._competition_share_with_partner(p_comp, auth.uid());
end $$;

-- Delete directly after one confirmation in the app (rule 8): gone for the
-- partner too, the coach is told, a plan stops (focus points resume).
create or replace function public.competition_delete(p_comp uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_name text; r record;
begin
  if not exists (select 1 from competition_dancers where competition_id = p_comp and user_id = auth.uid()) then
    raise exception 'not your competition';
  end if;
  select name into v_name from competitions where id = p_comp;
  update competition_plans set status = 'stopped', answered_at = coalesce(answered_at, now())
  where competition_id = p_comp and status in ('waiting', 'accepted');
  for r in select distinct p.coach_id from competition_plans p where p.competition_id = p_comp
           union select distinct cr.coach_id from coach_requests cr
                 where cr.student_id = auth.uid() and cr.status = 'accepted' loop
    insert into notifications (user_id, type, title, body, data)
    values (r.coach_id, 'competition_deleted', 'Competition',
            (select coalesce(name, 'Your student') from users where id = auth.uid()) || ' deleted the ' || v_name,
            jsonb_build_object('student_id', auth.uid()));
  end loop;
  delete from competitions where id = p_comp;
end $$;

-- Edit (rule 7): name, venue, categories replaced as a whole. Debriefs of a
-- category that stays (same id) are kept.
create or replace function public.competition_update(p_comp uuid, p_name text, p_venue text, p_categories jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare c jsonb; v_i int := 0; v_keep uuid[] := '{}'; v_new uuid;
begin
  if not exists (select 1 from competition_dancers where competition_id = p_comp and user_id = auth.uid()) then
    raise exception 'not your competition';
  end if;
  update competitions set name = trim(p_name), venue = coalesce(trim(p_venue), ''), updated_at = now() where id = p_comp;
  for c in select * from jsonb_array_elements(p_categories) loop
    v_i := v_i + 1;
    if c ? 'id' then
      update competition_categories set discipline = c->>'discipline', level = coalesce(c->>'level',''),
        age_group = coalesce(c->>'age_group',''), partnering = c->>'partnering',
        couple_id = nullif(c->>'couple_id','')::uuid, day = (c->>'day')::date, position = v_i
      where id = (c->>'id')::uuid and competition_id = p_comp;
      v_keep := v_keep || (c->>'id')::uuid;
    else
      insert into competition_categories (competition_id, discipline, level, age_group, partnering, couple_id, day, position)
      values (p_comp, c->>'discipline', coalesce(c->>'level',''), coalesce(c->>'age_group',''), c->>'partnering',
              nullif(c->>'couple_id','')::uuid, (c->>'day')::date, v_i)
      returning id into v_new;
      v_keep := v_keep || v_new;
    end if;
  end loop;
  delete from competition_categories where competition_id = p_comp and not (id = any (v_keep));
end $$;

-- Debrief (rule 19): round required, place optional, feelings separate.
create or replace function public.competition_save_debrief(
  p_category uuid, p_round text, p_place int, p_tied boolean, p_withdrew boolean,
  p_feel smallint, p_words text, p_voice_path text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not exists (select 1 from competition_dancers d join competition_categories k on k.competition_id = d.competition_id
                 where k.id = p_category and d.user_id = auth.uid()) then
    raise exception 'not your category';
  end if;
  insert into competition_debriefs (category_id, user_id, round, place, place_tied, withdrew)
  values (p_category, auth.uid(), p_round, p_place, coalesce(p_tied, false), coalesce(p_withdrew, false))
  on conflict (category_id, user_id) do update set round = excluded.round, place = excluded.place,
    place_tied = excluded.place_tied, withdrew = excluded.withdrew, updated_at = now();
  insert into competition_feelings (category_id, user_id, feel, words, voice_path)
  values (p_category, auth.uid(), p_feel, nullif(trim(p_words), ''), p_voice_path)
  on conflict (category_id, user_id) do update set feel = excluded.feel, words = excluded.words,
    voice_path = excluded.voice_path, updated_at = now();
end $$;

-- Coach: preparation days per student (rule 10, 28).
create or replace function public.coach_set_prep_days(p_student uuid, p_days int)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.coaches_student(p_student) then raise exception 'not your student'; end if;
  insert into competition_prep_days (student_id, days, set_by) values (p_student, p_days, auth.uid())
  on conflict (student_id) do update set days = excluded.days, set_by = excluded.set_by, updated_at = now();
end $$;

-- Coach: answer a plan (rule 13-14). p_points = ordered focus point ids (edited plan).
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
            jsonb_build_object('plan_id', p_plan));
  else
    update competition_plans set status = 'refused', answered_at = now() where id = p_plan;
  end if;
end $$;

-- Coach: a lesson idea added / ignored (rule 53, 56).
create or replace function public.coach_answer_lesson_idea(p_idea uuid, p_status text, p_idea_text text default null, p_short text default null)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if p_status not in ('added', 'ignored') then raise exception 'bad status'; end if;
  update competition_lesson_ideas set status = p_status, answered_at = now(),
    idea = coalesce(nullif(trim(p_idea_text), ''), idea), short = coalesce(nullif(trim(p_short), ''), short)
  where id = p_idea and coach_id = auth.uid();
  if not found then raise exception 'not your idea'; end if;
end $$;

-- Is a preparation pause running for this student today? (rule 15, 17)
-- Step 2 hooks it into the focus-point pipeline.
create or replace function public.competition_pause_active(p_student uuid, p_on date default current_date)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from competition_plans p
                 where p.student_id = p_student and p.status = 'accepted' and p_on <= p.ends_on);
$$;

-- ─── studio read (rule 22: every student by name, competitions only) ─────────
create or replace function public.studio_dashboard_competition_results(p_studio uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v jsonb;
begin
  perform public._studio_guard(p_studio);
  with studio_students as (
    select distinct l.student_id, l.coach_id, l.sharing from public._studio_links(p_studio) l
  ), last_comp as (
    select k.competition_id, max(k.day) as day
    from competition_categories k
    join competition_dancers d on d.competition_id = k.competition_id
    join studio_students s on s.student_id = d.user_id
    join competition_debriefs b on b.category_id = k.id and b.user_id = d.user_id
    group by k.competition_id order by max(k.day) desc limit 1
  )
  select jsonb_build_object(
    'event', c.name, 'date', lc.day,
    'rows', coalesce(jsonb_agg(jsonb_build_object(
      'id', k.id || ':' || d.user_id, 'student_id', d.user_id, 'name', u.name, 'category', k.level || ' ' || k.discipline,
      'coach_id', s.coach_id, 'coach_name', cu.name, 'coach_private', s.sharing <> 'shares_details',
      'place', coalesce(r.final_place, b.place), 'of', r.n_couples, 'round', b.round,
      'marks_added', r.id is not null) order by k.position), '[]'))
  into v
  from last_comp lc
  join competitions c on c.id = lc.competition_id
  join competition_categories k on k.competition_id = c.id
  join competition_dancers d on d.competition_id = c.id and d.confirmed_at is not null
  join studio_students s on s.student_id = d.user_id
  join users u on u.id = d.user_id
  left join users cu on cu.id = s.coach_id
  join competition_debriefs b on b.category_id = k.id and b.user_id = d.user_id
  left join competition_results r on r.category_id = k.id
  group by c.name, lc.day;
  return v;  -- feelings and words are never read here (rule 22b)
end $$;

-- ─── storage: voice notes and result PDFs ────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('competition-files', 'competition-files', false, 20971520,
        array['audio/m4a','audio/mp4','audio/aac','audio/x-m4a','application/pdf','application/octet-stream'])
on conflict (id) do nothing;
create policy "competition-files own folder rw" on storage.objects for all to authenticated
  using (bucket_id = 'competition-files' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'competition-files' and (storage.foldername(name))[1] = auth.uid()::text);
-- TODO before apply: add 'competition-files' to user_audio_objects (erase) and
-- the retention purge, as for class-audio (20260923c, 20260923e).

-- ─── grants ──────────────────────────────────────────────────────────────────
revoke all on function public._competition_share_with_partner(uuid, uuid) from public, anon, authenticated;
grant execute on function public.competition_add(uuid, text, text, jsonb), public.competition_confirm(uuid),
  public.competition_delete(uuid), public.competition_update(uuid, text, text, jsonb),
  public.competition_save_debrief(uuid, text, int, boolean, boolean, smallint, text, text),
  public.coach_set_prep_days(uuid, int), public.coach_answer_plan(uuid, boolean, uuid[]),
  public.coach_answer_lesson_idea(uuid, text, text, text), public.competition_pause_active(uuid, date),
  public.studio_dashboard_competition_results(uuid) to authenticated;

commit;

-- Rollback:
-- begin;
-- drop function if exists public.studio_dashboard_competition_results(uuid), public.competition_pause_active(uuid, date),
--   public.coach_answer_lesson_idea(uuid, text, text, text), public.coach_answer_plan(uuid, boolean, uuid[]),
--   public.coach_set_prep_days(uuid, int), public.competition_save_debrief(uuid, text, int, boolean, boolean, smallint, text, text),
--   public.competition_update(uuid, text, text, jsonb), public.competition_delete(uuid), public.competition_confirm(uuid),
--   public._competition_share_with_partner(uuid, uuid), public.competition_add(uuid, text, text, jsonb),
--   public.competition_of_category(uuid), public.can_see_competition_feelings(uuid), public.can_see_competition(uuid),
--   public.coaches_student(uuid);
-- drop table if exists public.competition_lesson_ideas, public.competition_plan_points, public.competition_plans,
--   public.competition_prep_days, public.competition_result_dances, public.competition_result_rounds,
--   public.competition_marks, public.competition_results, public.competition_feelings, public.competition_debriefs,
--   public.competition_categories, public.competition_dancers, public.competitions, public.competition_settings;
-- delete from storage.buckets where id = 'competition-files';
-- commit;
