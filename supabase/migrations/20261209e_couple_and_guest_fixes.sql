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

begin;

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

commit;

-- NOT IN THIS FILE (app / edge functions):
--   · guestPartner.getMyCouple: drop invite_code from the guest_dancers select,
--     read it with rpc('my_guest_invite_code', { p_guest }).
--   · coachAudience.createGuestCouple: no inviteCode in the result any more.
--   · minor-consent (erase a child): don't delete the child's couples; blank
--     the member and set unpaired_at as erase_user does.
--   · publish-expired-fps must keep skipping student_flag = 'unsure' rows.
