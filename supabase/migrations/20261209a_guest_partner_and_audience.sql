-- A couple where only one dancer has the app.
--
-- The dancer with the app adds their partner as a GUEST: a first name and a
-- role, no email, no login. The guest's own focus points are kept for them
-- (focus_points.guest_id); the couple's shared points stay in
-- couple_focus_points but are only readable by the dancers once BOTH have an
-- account (can_see_couple_points). The coach sees a guest's points (their own
-- and the couple's) only while validating them; once validated they are kept
-- out of sight for everyone until the guest joins.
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
  add column if not exists student_flagged_at timestamptz;
alter table public.couple_focus_points
  add column if not exists audience_confidence numeric,
  add column if not exists needs_check boolean not null default false;

-- ─── 4. Practice "with partner" ──────────────────────────────────────────────
-- A dancer's own session done with their partner. Tied to the couple (not to
-- users.couple_id) so the history survives a split; one row = counted once.
alter table public.practice_logs
  add column if not exists couple_id uuid references public.couples(id) on delete set null;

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

-- Dancers (and their guardians) read the shared points only when both have an
-- account. The couple's coaches read them always when both have an account;
-- with a guest, only while validating (pending_coach). The admin always does.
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
    or (coach_sees_couple_focus(couple_id, dance)
        and (can_see_couple_points(couple_id) or status = 'pending_coach'))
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

-- A guest's own points: the couple's coach only while validating them
-- (pending_coach) — then nobody but the admin until the guest joins. The
-- partner who added them never sees them, not even as a count.
drop policy if exists focus_points_guest_coach_select on public.focus_points;
create policy focus_points_guest_coach_select on public.focus_points
  for select to authenticated
  using (guest_id is not null and status = 'pending_coach' and is_guest_coach(guest_id));

drop policy if exists focus_points_guest_coach_update on public.focus_points;
create policy focus_points_guest_coach_update on public.focus_points
  for update to authenticated
  using (guest_id is not null and status = 'pending_coach' and is_guest_coach(guest_id))
  with check (guest_id is not null and is_guest_coach(guest_id));

drop policy if exists focus_points_style_boundary on public.focus_points;
create policy focus_points_style_boundary on public.focus_points
  as restrictive for select to authenticated
  using (
    user_id = (select auth.uid())
    or is_guardian_of(user_id)
    or ((select auth.jwt()) ->> 'email') = admin_email()
    or coach_sees_focus(user_id, dance, class_input_id)
    or (guest_id is not null and status = 'pending_coach' and is_guest_coach(guest_id))
  );

-- Guests: the dancer who added them and the couple's coaches see the name/role.
drop policy if exists guest_dancers_select on public.guest_dancers;
create policy guest_dancers_select on public.guest_dancers
  for select to authenticated
  using (created_by = (select auth.uid()) or is_guest_coach(id)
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
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  if v_me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if p_role not in ('leader', 'follower') then raise exception 'role must be leader or follower'; end if;
  select * into v_user from users where id = v_me;
  if exists (select 1 from couples c where c.unpaired_at is null and v_me in (c.user_a_id, c.user_b_id)) then
    raise exception 'You already have a partner.' using errcode = 'P0001';
  end if;

  loop
    v_code := (select string_agg(substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1), '')
                 from generate_series(1, 6));
    exit when not exists (select 1 from guest_dancers where invite_code = v_code)
          and not exists (select 1 from users where invite_code = v_code);
  end loop;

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
  select * into g from guest_dancers where invite_code = upper(btrim(p_code)) for update;
  if not found then raise exception 'This code does not exist.' using errcode = 'P0002'; end if;
  if g.claimed_by is not null then raise exception 'This code was already used.' using errcode = 'P0001'; end if;
  if g.created_by = v_me then raise exception 'This is your own invite.' using errcode = 'P0001'; end if;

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
begin
  select * into f from focus_points where id = p_focus for update;
  if not found or f.user_id is distinct from v_me then
    raise exception 'not your focus point' using errcode = '42501';
  end if;
  select cp.* into c
    from class_inputs ci join couples cp on cp.id = ci.couple_id
   where ci.id = coalesce(f.source_class_input_id, f.class_input_id) and ci.lesson_type = 'couple';
  if not found then raise exception 'only for couple lessons' using errcode = 'P0001'; end if;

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
      case when f.status = 'pending_coach' then 'pending_coach' else 'active' end, f.first_timestamp, now());
    update focus_points set is_deleted = true, status = 'past' where id = f.id;
  elsif p_choice = 'unsure' then
    update focus_points
       set status = 'pending_coach', coach_review_deadline = null,
           student_flag = 'unsure', student_flagged_at = now(), needs_check = true
     where id = f.id;
  else
    raise exception 'choice must be partner, couple or unsure';
  end if;
end; $$;

revoke all on function public.add_guest_partner(text, text) from public, anon;
revoke all on function public.claim_guest_invite(text) from public, anon;
revoke all on function public.student_redirect_focus(uuid, text) from public, anon;
grant execute on function public.add_guest_partner(text, text) to authenticated;
grant execute on function public.claim_guest_invite(text) to authenticated;
grant execute on function public.student_redirect_focus(uuid, text) to authenticated;
grant execute on function public.can_see_couple_points(uuid) to authenticated;

commit;

-- NOT IN THIS FILE (to settle before applying):
--   • erase_user step 5 deletes the couples of the erased person. With a guest
--     partner the spec wants the guest's data kept for the coach: change it to
--     blank the member (user_a_id/user_b_id = null) and set unpaired_at.
--   • publish-expired-fps must skip rows with student_flag = 'unsure' (they
--     carry no deadline, so they are not picked up today — keep it that way).
--   • The coach's choice screen for "unsure" points: design pending.
