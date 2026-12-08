-- A couple where only one dancer has the app.
--
-- The dancer with the app adds their partner as a GUEST: a first name and a
-- role, no email, no login. The guest's own focus points are kept for them
-- (focus_points.guest_id); the couple's shared points stay in
-- couple_focus_points but are only readable by the dancers once BOTH have an
-- account (can_see_couple_points). The coach never sees a guest's points,
-- their own or the couple's, and has none of them to validate: they are kept
-- as they come out of the lesson, out of everyone's sight (the admin aside),
-- until the guest joins. 30 days after a guest couple ends, all of it goes.
-- When the guest signs up with their invite code, claim_guest_invite hands
-- them everything that was kept: their points, the couple, its history.
--
-- Also: a couple and its history now outlive an account (no more cascade),
-- and a dancer can send a focus point that isn't theirs to their partner, to
-- the couple, or back to the coach ("?" on the focus point).

begin;

-- ─── 1. Guest dancers ────────────────────────────────────────────────────────
create table if not exists public.guest_dancers (
  id           uuid primary key default gen_random_uuid(),
  first_name   text not null check (length(btrim(first_name)) between 1 and 40),
  role         text not null check (role in ('leader', 'follower')),
  created_by   uuid references public.users(id) on delete set null,
  -- 6 characters, same alphabet as users.invite_code; never reused.
  invite_code  text not null unique,
  claimed_by   uuid references public.users(id) on delete set null,
  claimed_at   timestamptz,
  created_at   timestamptz not null default now()
);

alter table public.guest_dancers enable row level security;

-- ─── 2. Couples: one member can be a guest; the couple outlives an account ──
alter table public.couples
  add column if not exists guest_id uuid references public.guest_dancers(id) on delete set null;

alter table public.couples alter column user_a_id drop not null;
alter table public.couples alter column user_b_id drop not null;
-- The leader may be the guest (guest_dancers.role) or an erased account.
alter table public.couples alter column leader_user_id drop not null;

-- A guest takes the place of the second account, never both at once.
alter table public.couples drop constraint if exists couples_guest_or_member;
alter table public.couples add constraint couples_guest_or_member
  check (guest_id is null or user_b_id is null);

-- Deleting an account no longer deletes the couple, its focus points and its
-- practice: the member is blanked and the history stays with the partner and
-- the coach.
alter table public.couples drop constraint if exists couples_user_a_id_fkey;
alter table public.couples add constraint couples_user_a_id_fkey
  foreign key (user_a_id) references public.users(id) on delete set null;
alter table public.couples drop constraint if exists couples_user_b_id_fkey;
alter table public.couples add constraint couples_user_b_id_fkey
  foreign key (user_b_id) references public.users(id) on delete set null;
alter table public.couples drop constraint if exists couples_leader_user_id_fkey;
alter table public.couples add constraint couples_leader_user_id_fkey
  foreign key (leader_user_id) references public.users(id) on delete set null;

create unique index if not exists couples_one_active_per_guest
  on public.couples (guest_id) where unpaired_at is null and guest_id is not null;

-- ─── 3. Focus points: who each one is for ────────────────────────────────────
-- An individual point belongs to a dancer (user_id) or to a guest (guest_id).
alter table public.focus_points
  add column if not exists guest_id uuid references public.guest_dancers(id) on delete cascade;
alter table public.focus_points drop constraint if exists focus_points_one_owner;
alter table public.focus_points add constraint focus_points_one_owner
  check (user_id is null or guest_id is null);
create index if not exists focus_points_guest_idx on public.focus_points (guest_id) where guest_id is not null;

-- What the extraction thought, so the coach's screen can flag the doubtful ones.
--   audience_confidence: 0..1 from the model; needs_check: shown "Check who this is for".
--   student_flag: the dancer's "?" answer while it waits on the coach ('unsure').
alter table public.focus_points
  add column if not exists audience_confidence numeric,
  add column if not exists needs_check boolean not null default false,
  add column if not exists student_flag text check (student_flag in ('unsure')),
  add column if not exists student_flagged_at timestamptz,
  -- The dancer's "?" can be undone from the toast: who moved it, when, and how
  -- it was before (owner, status, deadline; the couple row it became, if any).
  add column if not exists redirected_by uuid references public.users(id) on delete set null,
  add column if not exists redirected_at timestamptz,
  add column if not exists redirect_prev jsonb;
alter table public.couple_focus_points
  add column if not exists audience_confidence numeric,
  add column if not exists needs_check boolean not null default false;

-- ─── 4. Practice ─────────────────────────────────────────────────────────────
-- Nothing to add: training together = training a couple focus point
-- (couple_practice_logs, one row for the pair). A solo point is always a solo
-- session, partner present or not (decided: no "with partner" on solo points).

-- ─── 5. Who may see the couple's shared points ──────────────────────────────
-- Today: both dancers have an account. Extension point for "both subscribed".
create or replace function public.can_see_couple_points(p_couple uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from couples c
     where c.id = p_couple
       and c.user_a_id is not null
       and c.user_b_id is not null
       and c.guest_id is null
  );
$$;

-- The coach of the couple a guest dances in.
create or replace function public.is_guest_coach(p_guest uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from couples c
     where c.guest_id = p_guest
       and (select auth.uid()) in (c.latin_couple_coach_id, c.ballroom_couple_coach_id)
  );
$$;

-- Dancers, their guardians and the couple's coaches read the shared points only
-- when both dancers have an account. The admin always does.
drop policy if exists couple_focus_points_style_boundary on public.couple_focus_points;
create policy couple_focus_points_style_boundary on public.couple_focus_points
  as restrictive for select to authenticated
  using (
    ((is_guardian_of_couple(couple_id)
       or exists (select 1 from couples c
                   where c.id = couple_focus_points.couple_id
                     and (select auth.uid()) in (c.user_a_id, c.user_b_id)))
      and can_see_couple_points(couple_id))
    or ((select auth.jwt()) ->> 'email') = admin_email()
    or (coach_sees_couple_focus(couple_id, dance) and can_see_couple_points(couple_id))
  );

-- Couple practice is on shared points: same gate for the dancers.
drop policy if exists couple_practice_logs_insert on public.couple_practice_logs;
create policy couple_practice_logs_insert on public.couple_practice_logs
  for insert to authenticated
  with check (
    couple_id in (select c.id from couples c
                   where (select auth.uid()) in (c.user_a_id, c.user_b_id))
    and can_see_couple_points(couple_id)
  );

-- A guest's own points: nobody but the admin until the guest joins (no coach,
-- and the partner who added them never sees them, not even as a count). The
-- existing focus_points policies all key on user_id, which is null here, so
-- they already match no one; nothing to add.
drop policy if exists focus_points_guest_coach_select on public.focus_points;
drop policy if exists focus_points_guest_coach_update on public.focus_points;

drop policy if exists focus_points_style_boundary on public.focus_points;
create policy focus_points_style_boundary on public.focus_points
  as restrictive for select to authenticated
  using (
    user_id = (select auth.uid())
    or is_guardian_of(user_id)
    or ((select auth.jwt()) ->> 'email') = admin_email()
    or coach_sees_focus(user_id, dance, class_input_id)
  );

-- Guests: the dancer who added them and the couple's coaches see the name/role.
drop policy if exists guest_dancers_select on public.guest_dancers;
create policy guest_dancers_select on public.guest_dancers
  for select to authenticated
  using (created_by = (select auth.uid()) or is_guest_coach(id)
         or exists (select 1 from couples c
                     where c.guest_id = guest_dancers.id
                       and (select auth.uid()) in (c.user_a_id, c.user_b_id))
         or ((select auth.jwt()) ->> 'email') = admin_email());

-- ─── 6. "You are paired" skips a guest (it has no inbox) ────────────────────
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
   where uid is not null;
  return new;
end; $$;

-- ─── 7. RPCs ─────────────────────────────────────────────────────────────────

-- An invite code: the guest's first name (letters only, up to 6) and 6 random
-- characters, e.g. THEO-4K7Q2X. ~1 billion combinations per name, so codes
-- can't be guessed (the invite preview shows names to someone with no account).
create or replace function public.new_guest_invite_code(p_first text)
returns text
language plpgsql volatile
set search_path = public, pg_temp
as $$
declare
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_name text := left(regexp_replace(upper(unaccent_safe(coalesce(p_first, ''))), '[^A-Z]', '', 'g'), 6);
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

-- Accents off when the unaccent extension is there (Chloé → CHLOE), as-is otherwise.
create or replace function public.unaccent_safe(p text)
returns text
language plpgsql stable
set search_path = public, extensions, pg_temp
as $$
begin
  return unaccent(p);
exception when others then
  return p;
end; $$;

-- The dancer adds their partner as a guest. The couple takes the dancer's own
-- coaches, so the coach finds it in "Couple" at Start class.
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
begin
  if v_me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if p_role not in ('leader', 'follower') then raise exception 'role must be leader or follower'; end if;
  select * into v_user from users where id = v_me;
  if exists (select 1 from couples c where c.unpaired_at is null and v_me in (c.user_a_id, c.user_b_id)) then
    raise exception 'You already have a partner.' using errcode = 'P0001';
  end if;

  v_code := new_guest_invite_code(p_first_name);

  insert into guest_dancers (first_name, role, created_by, invite_code)
  values (btrim(p_first_name), p_role, v_me, v_code)
  returning id into v_guest;

  insert into couples (user_a_id, user_b_id, guest_id, leader_user_id,
                       does_latin, does_ballroom, latin_couple_coach_id, ballroom_couple_coach_id)
  values (v_me, null, v_guest, case when p_role = 'leader' then null else v_me end,
          v_user.latin_coach_id is not null, v_user.ballroom_coach_id is not null,
          v_user.latin_coach_id, v_user.ballroom_coach_id)
  returning id into v_couple;

  update users set couple_id = v_couple where id = v_me;
  return jsonb_build_object('guest_id', v_guest, 'couple_id', v_couple, 'invite_code', v_code);
end; $$;

-- The guest signs up and enters their code: their account takes the guest's
-- place, and everything kept for them becomes theirs.
create or replace function public.claim_guest_invite(p_code text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  g guest_dancers;
  c couples;
begin
  if v_me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into g from guest_dancers where invite_code = upper(regexp_replace(p_code, '\s', '', 'g')) for update;
  if not found then raise exception 'This code does not exist.' using errcode = 'P0002'; end if;
  if g.claimed_by is not null then raise exception 'This code was already used.' using errcode = 'P0001'; end if;
  if g.created_by = v_me then raise exception 'This is your own invite.' using errcode = 'P0001'; end if;
  if exists (select 1 from couples x where x.unpaired_at is null and v_me in (x.user_a_id, x.user_b_id)) then
    raise exception 'You already have a dance partner.' using errcode = 'P0001';
  end if;

  select * into c from couples where guest_id = g.id order by created_at desc limit 1 for update;

  update focus_points set user_id = v_me, guest_id = null where guest_id = g.id;
  update guest_dancers set claimed_by = v_me, claimed_at = now() where id = g.id;

  if c.id is not null then
    update couples
       set user_b_id = v_me,
           guest_id = null,
           leader_user_id = case when g.role = 'leader' then v_me else coalesce(leader_user_id, c.user_a_id) end
     where id = c.id;
    if c.unpaired_at is null then
      update users set couple_id = c.id where id = v_me;
    end if;
    -- The new dancer joins the couple's coaches too.
    update users u set
      latin_coach_id    = coalesce(u.latin_coach_id, c.latin_couple_coach_id),
      ballroom_coach_id = coalesce(u.ballroom_coach_id, c.ballroom_couple_coach_id)
     where u.id = v_me;
    -- The partner who invited them hears it.
    if c.user_a_id is not null then
      insert into notifications (user_id, type, title, body, data)
      values (c.user_a_id, 'couple_paired', g.first_name || ' joined',
              'You are linked. Your couple focus points are unlocked.',
              jsonb_build_object('couple_id', c.id));
    end if;
  end if;

  return jsonb_build_object('couple_id', c.id, 'first_name', g.first_name);
end; $$;

-- The dancer's "?" on a focus point from a couple lesson that isn't theirs.
--   'partner' → straight to the partner (their account, or kept for the guest)
--   'couple'  → becomes a shared couple point
--   'unsure'  → back to the coach, waits there with no time limit
-- In every case the dancer stops seeing it as theirs.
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
begin
  select * into f from focus_points where id = p_focus for update;
  if not found or f.user_id is distinct from v_me then
    raise exception 'not your focus point' using errcode = '42501';
  end if;
  select cp.* into c
    from class_inputs ci join couples cp on cp.id = ci.couple_id
   where ci.id = coalesce(f.source_class_input_id, f.class_input_id) and ci.lesson_type = 'couple';
  if not found then raise exception 'only for couple lessons' using errcode = 'P0001'; end if;

  update focus_points
     set redirected_by = v_me, redirected_at = now(),
         redirect_prev = jsonb_build_object('user_id', f.user_id, 'guest_id', f.guest_id, 'status', f.status,
                                            'deadline', f.coach_review_deadline, 'choice', p_choice)
   where id = f.id;

  if p_choice = 'partner' then
    update focus_points
       set user_id  = case when c.guest_id is null then (case when c.user_a_id = v_me then c.user_b_id else c.user_a_id end) end,
           guest_id = c.guest_id
     where id = f.id;
  elsif p_choice = 'couple' then
    insert into couple_focus_points (couple_id, class_input_id, source_class_input_id, name, extracted_name,
      normalized_name, subtitle, context, drill, dance, tier, category, status, first_timestamp, created_at)
    values (c.id, f.class_input_id, f.source_class_input_id, f.name, f.extracted_name,
      f.normalized_name, f.subtitle, f.context, f.drill, f.dance, f.tier, f.category,
      case when f.status = 'pending_coach' then 'pending_coach' else 'active' end, f.first_timestamp, now())
    returning id into v_cfp;
    update focus_points
       set is_deleted = true, status = 'past',
           redirect_prev = redirect_prev || jsonb_build_object('couple_fp_id', v_cfp)
     where id = f.id;
  elsif p_choice = 'unsure' then
    update focus_points
       set status = 'pending_coach', coach_review_deadline = null,
           student_flag = 'unsure', student_flagged_at = now(), needs_check = true
     where id = f.id;
  else
    raise exception 'choice must be partner, couple or unsure';
  end if;
end; $$;

-- The teaser: how many couple points wait for the guest. A number only, and
-- only for a dancer of that couple.
create or replace function public.kept_couple_points_count(p_couple uuid)
returns integer
language sql stable security definer
set search_path = public, pg_temp
as $$
  select count(*)::int
    from couple_focus_points f
    join couples c on c.id = f.couple_id
   where f.couple_id = p_couple
     and c.guest_id is not null
     and (select auth.uid()) in (c.user_a_id, c.user_b_id)
     and f.is_deleted = false
     and f.is_other = false
     and f.status = 'active';
$$;

-- 30 days after a couple with a guest ends (split, or the dancer erased their
-- account), the guest and everything kept for them go: their own points, the
-- couple's points and practice, the couple itself.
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
    delete from couples where id = r.couple_id;          -- cascades couple points + couple practice
    if not exists (select 1 from couples where guest_id = r.guest_id) then
      delete from guest_dancers where id = r.guest_id;   -- cascades the guest's own points
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end; $$;
revoke all on function public.purge_ended_guest_couples() from public, anon, authenticated;

select cron.unschedule('purge-ended-guest-couples')
 where exists (select 1 from cron.job where jobname = 'purge-ended-guest-couples');
select cron.schedule('purge-ended-guest-couples', '40 3 * * *', $$select public.purge_ended_guest_couples()$$);

-- The toast's Undo: the dancer who used "?" takes the point back, within an
-- hour and only if nobody acted on it since (the partner/coach/couple row
-- still as the redirect left it).
create or replace function public.student_undo_redirect(p_focus uuid)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  f focus_points;
  prev jsonb;
  v_cfp uuid;
begin
  select * into f from focus_points where id = p_focus for update;
  if not found or f.redirected_by is distinct from v_me or f.redirect_prev is null then
    raise exception 'nothing to undo' using errcode = 'P0001';
  end if;
  if f.redirected_at < now() - interval '1 hour' then
    raise exception 'too late to undo' using errcode = 'P0001';
  end if;
  prev := f.redirect_prev;
  v_cfp := nullif(prev ->> 'couple_fp_id', '')::uuid;
  if v_cfp is not null then
    if exists (select 1 from couple_practice_logs where couple_focus_point_id = v_cfp) then
      raise exception 'already practised as a couple point' using errcode = 'P0001';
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

-- The coach creates a couple for one of their students with a guest partner
-- (board DC-Couple-New). The couple takes the student's coaches; the student
-- can then invite the guest from their app.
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
begin
  if v_me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if p_role not in ('leader', 'follower') then raise exception 'role must be leader or follower'; end if;
  select * into s from users where id = p_student;
  if not found or not (v_me in (s.latin_coach_id, s.ballroom_coach_id)
       or exists (select 1 from coach_requests cr where cr.coach_id = v_me and cr.student_id = p_student and cr.status = 'accepted')) then
    raise exception 'not your student' using errcode = '42501';
  end if;
  if exists (select 1 from couples c where c.unpaired_at is null and p_student in (c.user_a_id, c.user_b_id)) then
    raise exception 'This student already has a partner.' using errcode = 'P0001';
  end if;

  v_code := new_guest_invite_code(p_first_name);

  insert into guest_dancers (first_name, role, created_by, invite_code)
  values (btrim(p_first_name), p_role, p_student, v_code)
  returning id into v_guest;

  insert into couples (user_a_id, user_b_id, guest_id, leader_user_id,
                       does_latin, does_ballroom, latin_couple_coach_id, ballroom_couple_coach_id)
  values (p_student, null, v_guest, case when p_role = 'leader' then null else p_student end,
          coalesce(s.latin_coach_id, case when s.ballroom_coach_id is null then v_me end) is not null,
          s.ballroom_coach_id is not null,
          coalesce(s.latin_coach_id, case when s.ballroom_coach_id is null then v_me end),
          s.ballroom_coach_id)
  returning id into v_couple;

  update users set couple_id = v_couple where id = p_student;
  return jsonb_build_object('guest_id', v_guest, 'couple_id', v_couple, 'invite_code', v_code);
end; $$;

-- What the invite screen shows before an account exists (board DO-Invite-Landing):
-- first names and counts, nothing else. Callable without an account, so it is
-- rate-limited per address: 20 looks an hour.
create table if not exists public.invite_preview_attempts (
  ip text not null,
  at timestamptz not null default now()
);
create index if not exists invite_preview_attempts_ip_at on public.invite_preview_attempts (ip, at);
alter table public.invite_preview_attempts enable row level security;

create or replace function public.invite_preview(p_code text)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  v_ip text := coalesce(
    split_part(coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1),
    'unknown');
  g guest_dancers;
  c couples;
  v_inviter text;
  v_coach text;
begin
  delete from invite_preview_attempts where at < now() - interval '1 day';
  if (select count(*) from invite_preview_attempts where ip = v_ip and at > now() - interval '1 hour') >= 20 then
    raise exception 'Too many tries. Try again later.' using errcode = 'P0001';
  end if;
  insert into invite_preview_attempts (ip) values (v_ip);

  select * into g from guest_dancers
   where invite_code = upper(regexp_replace(p_code, '\s', '', 'g')) and claimed_by is null;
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
                       where f.couple_id = c.id and f.is_deleted = false and f.is_other = false and f.status = 'active'),
    'own_points', (select count(*) from focus_points f
                    where f.guest_id = g.id and coalesce(f.is_deleted, false) = false and f.is_other = false and f.status = 'active')
  );
end; $$;
revoke all on function public.invite_preview(text) from public;
grant execute on function public.invite_preview(text) to anon, authenticated;

revoke all on function public.student_undo_redirect(uuid) from public, anon;
revoke all on function public.coach_create_guest_couple(uuid, text, text) from public, anon;
grant execute on function public.student_undo_redirect(uuid) to authenticated;
grant execute on function public.coach_create_guest_couple(uuid, text, text) to authenticated;

revoke all on function public.add_guest_partner(text, text) from public, anon;
revoke all on function public.claim_guest_invite(text) from public, anon;
revoke all on function public.student_redirect_focus(uuid, text) from public, anon;
grant execute on function public.add_guest_partner(text, text) to authenticated;
grant execute on function public.claim_guest_invite(text) to authenticated;
grant execute on function public.student_redirect_focus(uuid, text) to authenticated;
grant execute on function public.can_see_couple_points(uuid) to authenticated;
grant execute on function public.kept_couple_points_count(uuid) to authenticated;

-- ─── 8. Erasing the dancer who has the app ends a guest couple, keeps it 30 days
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
    'unmatched_recordings',    (select count(*) from unmatched_recordings where user_id = p_user)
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

  -- 5. The partnership goes with the person. couples.leader_user_id is NOT
  --    NULL, so it cannot be blanked, and the row would be deleted by the
  --    cascade on user_a_id / user_b_id anyway — do it here, in the open,
  --    including the couples this person only led or coached.
  --    A couple with a GUEST partner is not deleted: it ends (unpaired_at) and
  --    loses this person, and the guest's data stays for 30 days
  --    (purge_ended_guest_couples), as it would after a split.
  update couples
     set user_a_id = null,
         leader_user_id = case when leader_user_id = p_user then null else leader_user_id end,
         unpaired_at = coalesce(unpaired_at, now())
   where guest_id is not null and user_a_id = p_user;
  delete from couples
   where user_a_id = p_user or user_b_id = p_user or leader_user_id = p_user;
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

commit;

-- NOT IN THIS FILE:
--   • publish-expired-fps must skip rows with student_flag = 'unsure' (they
--     carry no deadline, so they are not picked up today — keep it that way).
--   • The coach's choice screen for "unsure" points: design pending.
--   • yoda-score: a lesson of a guest couple writes the guest's points
--     (guest_id) and the couple's points straight as 'active', with no coach
--     review and no notification; the coach validates only the app dancer's.
