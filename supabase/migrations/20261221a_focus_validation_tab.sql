-- ════════════════════════════════════════════════════════════════════════════
-- APPLIED to production 2026-12-23, with Loïc's go-ahead (page 13, focus point
-- validation in the lesson's Focus points tab). Written against the
-- production state read on 2026-12-21, not only against this folder.
-- ════════════════════════════════════════════════════════════════════════════
--
-- WHO: David Yates only since 2026-12-23. Nobody else, until a coach is added to public.focus_tab_coaches (section 0).
-- Everything below that changes a behaviour asks focus_tab_on(lesson) first, so
-- the lessons, dancers and app of every other coach stay exactly as they are.
--   Switch a coach on:   insert into focus_tab_coaches (coach_id)
--                        select id from users where email = '…';
--   Switch it off again: delete from focus_tab_coaches where coach_id = '…';
--
-- What changes for them, in product terms:
--   · Approving no longer publishes. The coach approves a group (dancer A,
--     dancer B, together; the student; the class), then taps Send: only Send
--     makes the points `active` (and fires the existing student notification
--     trigger `on_focus_point_activated` / `notify_couple_focus_points_batch`).
--   · A student never sees a point that was not sent, server-side (today only
--     the app hides `pending_coach`).
--   · A student can no longer change the review columns of their own points.
--   · The dancer's "?" (Not for you?) leaves the point with the dancer until
--     the coach decides, and the lesson comes back as "to send".
--   · The coach can turn the 18 h auto-publish off (default stays on).
--   · The timeline gets a number: seconds into the lesson.
--   · Locked points (guest partner, hidden together points) are given to the
--     timeline as positions only, never their content.
--
-- NOT in this file (separate steps, see the bottom):
--   · closing the `raw_ai_json` / `transcript` leak (needs an app release
--     first, or old apps break);
--   · the AI's "who is this for" confidence (edge function yoda-extract);
--   · auto-publish honouring the new setting (edge functions).
-- ════════════════════════════════════════════════════════════════════════════

begin;

-- ─── 0. For whom ────────────────────────────────────────────────────────────

-- Its own table, not a column of users: people can update their own users row.
-- RLS on and no policy: only the server and the functions below read it.
create table if not exists public.focus_tab_coaches (
  coach_id uuid primary key references public.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.focus_tab_coaches enable row level security;
revoke all on public.focus_tab_coaches from anon, authenticated;

-- Is this lesson given by a coach on the list? (null lesson: no)
create or replace function public.focus_tab_on(p_class uuid)
returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select exists (
    select 1 from class_inputs ci join focus_tab_coaches t on t.coach_id in (ci.user_id, ci.reviewer_coach_id)
     where ci.id = p_class
  );
$$;

-- Is the caller a coach on the list?
create or replace function public.my_focus_tab()
returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select exists (select 1 from focus_tab_coaches where coach_id = auth.uid());
$$;

-- ─── 1. Columns ─────────────────────────────────────────────────────────────

-- Approved by the coach, not sent yet. Sent = made active by Send (or by the
-- 18 h auto-publish when the coach keeps it on).
alter table public.focus_points
  add column if not exists coach_approved_at timestamptz,
  add column if not exists coach_approved_by uuid references public.users(id) on delete set null,
  add column if not exists sent_at          timestamptz,
  -- The coach's answer to a dancer's "?" on a point already sent: applied at
  -- the next Send, so the dancer keeps the point until then (rule 25/29).
  -- 'keep' | 'a' | 'b' | 'together'
  add column if not exists pending_audience text
    check (pending_audience is null or pending_audience in ('keep', 'a', 'b', 'together'));

alter table public.couple_focus_points
  add column if not exists coach_approved_at timestamptz,
  add column if not exists coach_approved_by uuid references public.users(id) on delete set null,
  add column if not exists sent_at          timestamptz,
  -- The "?" also exists on a together point (board r2-02): same meaning as on
  -- focus_points, plus which of the two dancers asked.
  add column if not exists student_flag       text check (student_flag is null or student_flag = 'unsure'),
  add column if not exists student_flagged_at timestamptz,
  add column if not exists student_flagged_by uuid references public.users(id) on delete set null,
  add column if not exists pending_audience   text
    check (pending_audience is null or pending_audience in ('keep', 'a', 'b', 'together'));

-- Seconds into the lesson, from the AI's "MM:SS" (100 % filled on recorded
-- lessons in production; null on lessons typed by hand, where the timeline
-- spreads the dots evenly and shows no "N min into the lesson").
alter table public.focus_points
  add column if not exists lesson_offset_sec integer generated always as (
    case when first_timestamp ~ '^\d{1,3}:\d{2}$'
         then split_part(first_timestamp, ':', 1)::int * 60 + split_part(first_timestamp, ':', 2)::int
    end) stored;
alter table public.couple_focus_points
  add column if not exists lesson_offset_sec integer generated always as (
    case when first_timestamp ~ '^\d{1,3}:\d{2}$'
         then split_part(first_timestamp, ':', 1)::int * 60 + split_part(first_timestamp, ':', 2)::int
    end) stored;

-- "Was it recorded?" without reading the transcript (the student and coach
-- screens read `transcript` only for that today). Lets step 2 below close
-- the transcript to students.
alter table public.class_inputs
  add column if not exists is_recorded boolean generated always as (transcript is not null) stored;

-- The coach's setting (Loïc, 2026-12-21: auto-publish stays, the coach can
-- turn it off in their settings).
alter table public.users
  add column if not exists coach_auto_publish boolean not null default true;

-- Points that existed before this change were reviewed the old way: count
-- the active ones as approved and sent, so nothing reappears as "to send".
-- The notification triggers fire on any UPDATE: off for this backfill only.
alter table public.focus_points disable trigger on_focus_point_commented;
alter table public.focus_points disable trigger on_focus_point_mastered;
alter table public.couple_focus_points disable trigger trg_notify_couple_focus_points_batch;
update public.focus_points
   set coach_approved_at = coalesce(coach_approved_at, created_at), sent_at = coalesce(sent_at, created_at)
 where status <> 'pending_coach' and sent_at is null;
update public.couple_focus_points
   set coach_approved_at = coalesce(coach_approved_at, created_at), sent_at = coalesce(sent_at, created_at)
 where status <> 'pending_coach' and sent_at is null;
alter table public.focus_points enable trigger on_focus_point_commented;
alter table public.focus_points enable trigger on_focus_point_mastered;
alter table public.couple_focus_points enable trigger trg_notify_couple_focus_points_batch;

-- ─── 2. A dancer cannot touch the review columns of their own points ────────
-- `focus_points_update` lets the owner update their row (for practice and
-- comments). These columns and the pending → active move belong to the coach
-- (or the server: service_role, definer functions run as the owner role).

create or replace function public.guard_focus_review_columns()
returns trigger language plpgsql security invoker
set search_path = public, pg_temp as $$
begin
  -- Server-side writers (edge functions, definer RPCs, cron) are trusted.
  if current_user in ('postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;
  if not focus_tab_on(new.class_input_id) then
    return new;
  end if;
  -- A coach of this point may review it.
  if new.user_id is not null and coach_sees_focus(new.user_id, new.dance, new.class_input_id)
     and new.user_id is distinct from auth.uid() then
    return new;
  end if;
  if new.coach_approved_at is distinct from old.coach_approved_at
     or new.coach_approved_by is distinct from old.coach_approved_by
     or new.sent_at is distinct from old.sent_at
     or new.pending_audience is distinct from old.pending_audience
     or new.needs_check is distinct from old.needs_check
     or new.student_flag is distinct from old.student_flag
     or (old.status = 'pending_coach' and new.status is distinct from 'pending_coach' and new.is_deleted is not true) then
    raise exception 'Only your coach can review this focus point.' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists guard_focus_review_columns on public.focus_points;
create trigger guard_focus_review_columns
  before update on public.focus_points
  for each row execute function public.guard_focus_review_columns();
-- couple_focus_points: dancers have no UPDATE policy (couple coach only), so
-- nothing to guard there.

-- ─── 3. A dancer never sees a point that was not sent ───────────────────────
-- Exception: the point the dancer flagged with "?" while it was theirs (it
-- stays with them, marked "Sent to <coach>").

drop policy if exists focus_points_hide_unsent on public.focus_points;
create policy focus_points_hide_unsent on public.focus_points
  as restrictive for select to public
  using (
    status <> 'pending_coach'
    or student_flag is not null
    or not focus_tab_on(class_input_id)
    or ((select auth.jwt()) ->> 'email') = admin_email()
    or (user_id is distinct from (select auth.uid())
        and not is_guardian_of(user_id)
        and coach_sees_focus(user_id, dance, class_input_id))
  );

drop policy if exists couple_focus_points_hide_unsent on public.couple_focus_points;
create policy couple_focus_points_hide_unsent on public.couple_focus_points
  as restrictive for select to public
  using (
    status <> 'pending_coach'
    or not focus_tab_on(class_input_id)
    or ((select auth.jwt()) ->> 'email') = admin_email()
    or coach_sees_couple_focus(couple_id, dance)
  );

-- ─── 4. The dancer's "?" keeps the point with the dancer ────────────────────
-- Same function as in production, one branch added: for a coach on the list,
-- 'unsure' no longer moves the point back to pending_coach (it used to vanish for the dancer).
-- It stays as it was, flagged; the lesson goes back to the coach's list.
-- 'partner' and 'couple' are unchanged (the new app only offers "?").

create or replace function public.student_redirect_focus(p_focus uuid, p_choice text)
 returns void language plpgsql security definer
 set search_path to 'public', 'pg_temp'
as $function$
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
  elsif focus_tab_on(f.class_input_id) then
    -- NEW: status and deadline untouched; the point stays the dancer's.
    update focus_points
       set student_flag = 'unsure', student_flagged_at = now(), needs_check = true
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
end; $function$;

-- 4b. The same "?" on a together point. The pair keeps it until the coach decides.
create or replace function public.student_flag_together(p_focus uuid)
returns void language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_me uuid := auth.uid();
  cf couple_focus_points;
begin
  if v_me is null or is_parent_account(v_me) then
    raise exception 'not your focus point' using errcode = '42501';
  end if;
  select * into cf from couple_focus_points where id = p_focus for update;
  if not found or not exists (select 1 from couples c
        where c.id = cf.couple_id and c.unpaired_at is null and c.guest_id is null
          and v_me in (c.user_a_id, c.user_b_id)) then
    raise exception 'not your focus point' using errcode = '42501';
  end if;
  if not focus_tab_on(cf.class_input_id) then
    raise exception 'Not available for this lesson.' using errcode = 'P0001';
  end if;
  if cf.is_deleted or cf.status not in ('active', 'past_candidate') or cf.student_flag is not null then
    raise exception 'This focus point was already sent.' using errcode = 'P0001';
  end if;
  update couple_focus_points
     set student_flag = 'unsure', student_flagged_at = now(), student_flagged_by = v_me, needs_check = true
   where id = cf.id;
end $$;

-- Was this student at this group lesson? The coach's mark decides; without
-- one, the student's own answer (both are kept, Loïc 2026-12-21).
create or replace function public.was_at_lesson(p_class uuid, p_student uuid)
returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select case (select attendance from class_input_students
                where class_input_id = p_class and student_id = p_student)
           when 'yes' then true
           when 'no'  then false
           else coalesce((select attended from attendance_responses
                           where class_input_id = p_class and student_id = p_student), false)
         end;
$$;

-- ─── 5. Coach RPCs for the Focus points tab ─────────────────────────────────

-- Is the caller the coach of this lesson? (recorded it, or named reviewer)
create or replace function public.is_lesson_coach(p_class uuid)
returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select exists (
    select 1 from class_inputs ci
     where ci.id = p_class
       and (ci.user_id = auth.uid() or ci.reviewer_coach_id = auth.uid())
  );
$$;

-- 5a. Approve one group of the open card.
--   p_target: a dancer's user id (text), 'together', or 'group'.
-- Refuses a group that still holds a red point (rule 18). Approving does not
-- publish: status stays pending_coach until Send.
create or replace function public.coach_approve_group(p_class uuid, p_target text)
returns integer language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_n integer := 0;
begin
  if not is_lesson_coach(p_class) then
    raise exception 'not your lesson' using errcode = '42501';
  end if;

  if p_target = 'together' then
    if exists (select 1 from couple_focus_points
                where class_input_id = p_class and is_deleted is not true and needs_check
                  and (status = 'pending_coach' or pending_audience is null and student_flag is not null)) then
      raise exception 'Choose who the red point is for first.' using errcode = 'P0001';
    end if;
    update couple_focus_points
       set coach_approved_at = now(), coach_approved_by = auth.uid()
     where class_input_id = p_class and status = 'pending_coach'
       and is_deleted is not true and coach_approved_at is null;
    get diagnostics v_n = row_count;
  else
    if exists (select 1 from focus_points
                where class_input_id = p_class and is_deleted is not true and needs_check
                  and (status = 'pending_coach' or pending_audience is null and student_flag is not null)
                  and (p_target = 'group' and group_fp or user_id::text = p_target)) then
      raise exception 'Choose who the red point is for first.' using errcode = 'P0001';
    end if;
    update focus_points
       set coach_approved_at = now(), coach_approved_by = auth.uid()
     where class_input_id = p_class and status = 'pending_coach'
       and is_deleted is not true and coach_approved_at is null and is_other is not true
       and guest_id is null
       and (p_target = 'group' and group_fp or user_id::text = p_target);
    get diagnostics v_n = row_count;
  end if;
  return v_n;
end $$;

-- 5b. Send. Everything approved and nothing red, or it refuses. Applies the
-- answers to the dancers' "?" (pending_audience), then makes the approved
-- points active: that fires the existing student notifications.
-- Group lessons: only students who were there (was_at_lesson) get them; the
-- others' rows stay approved-not-sent and go out if they confirm later.
create or replace function public.coach_send_lesson(p_class uuid)
returns integer language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_n integer := 0;
  v_m integer := 0;
  v_moved jsonb;
  v_answered integer := 0;
  r record;
begin
  if not is_lesson_coach(p_class) then
    raise exception 'not your lesson' using errcode = '42501';
  end if;

  if exists (select 1 from focus_points
              where class_input_id = p_class and is_deleted is not true and guest_id is null
                and is_other is not true
                and ((status = 'pending_coach' and (coach_approved_at is null or needs_check))
                     or (student_flag is not null and pending_audience is null)))
     or exists (select 1 from couple_focus_points
              where class_input_id = p_class and is_deleted is not true
                and ((status = 'pending_coach' and (coach_approved_at is null or needs_check))
                     or (student_flag is not null and pending_audience is null))) then
    raise exception 'Approve every point before sending.' using errcode = 'P0001';
  end if;

  -- The coach's answers to "?" on points already sent.
  for r in select id, pending_audience, user_id, name from focus_points
            where class_input_id = p_class and pending_audience is not null loop
    if r.pending_audience <> 'keep' then
      -- Same move as the existing coach tool, approved. That tool says
      -- 'couple' where this file says 'together'. Practice logs stay with the
      -- dancer who practised: they are not moved to the partner.
      v_moved := coach_set_focus_audience('focus_points', r.id,
        case r.pending_audience when 'together' then 'couple' else r.pending_audience end,
        true, null, null);
      -- Moving to together creates a new row: mark it reviewed and sent too.
      if v_moved ->> 'table' = 'couple_focus_points' then
        update couple_focus_points
           set coach_approved_at = now(), coach_approved_by = auth.uid(), sent_at = now()
         where id = (v_moved ->> 'id')::uuid;
      end if;
      -- Tell the dancer who gets the point. The activation triggers stay
      -- silent here (the point was already active). Never the dancer who had
      -- it, and never for a guest couple's hidden together point.
      if v_moved ->> 'table' = 'couple_focus_points' then
        insert into notifications (user_id, type, title, body, data)
        select m.uid, 'couple_focus_added', 'New couple focus',
               'New couple focus point: ' || r.name || '.',
               jsonb_build_object('couple_id', c.id, 'couple_focus_point_id', v_moved ->> 'id')
          from couple_focus_points cfp
          join couples c on c.id = cfp.couple_id and c.guest_id is null
          cross join lateral (values (c.user_a_id), (c.user_b_id)) m(uid)
         where cfp.id = (v_moved ->> 'id')::uuid
           and m.uid is not null and m.uid is distinct from r.user_id;
      else
        insert into notifications (user_id, type, title, body, data)
        select fp.user_id, 'focus_point_added', 'New focus point ready',
               'Your coach validated a focus point from your recent class: ' || fp.name || '.',
               jsonb_build_object('focus_point_id', fp.id,
                                  'class_input_id', coalesce(fp.source_class_input_id, fp.class_input_id))
          from focus_points fp
         where fp.id = r.id and fp.user_id is not null and fp.user_id is distinct from r.user_id;
      end if;
    end if;
    update focus_points
       set pending_audience = null, student_flag = null, needs_check = false,
           sent_at = now()
     where id = r.id;
    v_answered := v_answered + 1;
  end loop;

  -- Same for a together point. Both dancers already had it: whoever keeps it
  -- needs no new notification.
  for r in select id, pending_audience from couple_focus_points
            where class_input_id = p_class and pending_audience is not null loop
    if r.pending_audience in ('a', 'b') then
      v_moved := coach_set_focus_audience('couple_focus_points', r.id, r.pending_audience, true, null, null);
      update focus_points
         set coach_approved_at = now(), coach_approved_by = auth.uid(), sent_at = now()
       where id = (v_moved ->> 'id')::uuid;
    end if;
    update couple_focus_points
       set pending_audience = null, student_flag = null, student_flagged_by = null,
           needs_check = false, sent_at = now()
     where id = r.id;
    v_answered := v_answered + 1;
  end loop;

  update focus_points fp
     set status = 'active', sent_at = now(), coach_review_deadline = null
   where fp.class_input_id = p_class and fp.status = 'pending_coach'
     and fp.is_deleted is not true and fp.coach_approved_at is not null and fp.guest_id is null
     and (fp.group_fp is not true
          or was_at_lesson(p_class, fp.user_id));
  get diagnostics v_n = row_count;

  update couple_focus_points
     set status = 'active', sent_at = now(), coach_review_deadline = null
   where class_input_id = p_class and status = 'pending_coach'
     and is_deleted is not true and coach_approved_at is not null;
  get diagnostics v_m = row_count;

  return v_n + v_m + v_answered;
end $$;

-- 5c. The coach's answer to a red point.
--   Not sent yet: the move happens now (existing tool, not approved).
--   Already sent (a dancer's "?"): remembered, applied at the next Send; the
--   dancer keeps the point until then; the lesson shows "to send" again.
--   p_table: 'focus_points' | 'couple_focus_points' (a red together point).
--   p_audience: 'a' | 'b' | 'together' | 'keep' (keep = it was theirs).
create or replace function public.coach_resolve_point(p_table text, p_focus uuid, p_audience text)
returns void language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  f focus_points;
  cf couple_focus_points;
begin
  if p_table = 'couple_focus_points' then
    select * into cf from couple_focus_points where id = p_focus for update;
    if not found or not is_lesson_coach(cf.class_input_id) then
      raise exception 'not your lesson' using errcode = '42501';
    end if;
    if p_audience not in ('a', 'b', 'together', 'keep') then
      raise exception 'audience must be a, b, together or keep';
    end if;
    if cf.status <> 'pending_coach' then
      update couple_focus_points
         set pending_audience = p_audience, needs_check = false, coach_approved_at = now(),
             coach_approved_by = auth.uid(), sent_at = null
       where id = cf.id;
      return;
    end if;
    update couple_focus_points set needs_check = false, audience_confidence = null where id = cf.id;
    if p_audience in ('a', 'b') then
      perform coach_set_focus_audience('couple_focus_points', cf.id, p_audience, false, null, null);
    end if;
    return;
  elsif p_table is distinct from 'focus_points' then
    raise exception 'table must be focus_points or couple_focus_points';
  end if;

  select * into f from focus_points where id = p_focus for update;
  if not found or not is_lesson_coach(f.class_input_id) then
    raise exception 'not your lesson' using errcode = '42501';
  end if;
  if p_audience not in ('a', 'b', 'together', 'keep') then
    raise exception 'audience must be a, b, together or keep';
  end if;
  if f.status = 'pending_coach' then
    if p_audience <> 'keep' then
      perform coach_set_focus_audience('focus_points', f.id,
        case p_audience when 'together' then 'couple' else p_audience end, false, null, null);
    end if;
    update focus_points set needs_check = false, student_flag = null, audience_confidence = null
     where id = f.id;
  else
    update focus_points
       set pending_audience = p_audience, needs_check = false, coach_approved_at = now(),
           coach_approved_by = auth.uid(), sent_at = null
     where id = f.id;
  end if;
end $$;

-- 5d. Locked points for the timeline: where they are, never what they say.
-- Coach: the guest partner's points and a guest couple's together points.
-- Dancer: the together points of a couple whose partner is a guest.
create or replace function public.lesson_locked_points(p_class uuid)
returns table (kind text, lesson_offset_sec integer, first_timestamp text)
language sql stable security definer
set search_path = public, pg_temp as $$
  with ci as (
    select ci.id, ci.couple_id, c.guest_id, c.user_a_id, c.user_b_id
      from class_inputs ci join couples c on c.id = ci.couple_id
     where ci.id = p_class and ci.lesson_type = 'couple' and c.guest_id is not null
       and (is_lesson_coach(p_class) or auth.uid() in (c.user_a_id, c.user_b_id))
  )
  select 'guest', fp.lesson_offset_sec, fp.first_timestamp
    from ci join focus_points fp on fp.class_input_id = ci.id and fp.guest_id = ci.guest_id
   where fp.is_deleted is not true and fp.is_other is not true
     and is_lesson_coach(p_class)                -- a dancer never learns the guest's own points
  union all
  select 'together', cfp.lesson_offset_sec, cfp.first_timestamp
    from ci join couple_focus_points cfp on cfp.class_input_id = ci.id and cfp.couple_id = ci.couple_id
   where cfp.is_deleted is not true;
$$;

-- 5e. Action needed: one row per lesson, oldest first (rule 35).
create or replace function public.coach_action_needed()
returns table (
  class_input_id uuid, lesson_type text, lesson_at timestamptz, title text,
  couple_id uuid, student_ids uuid[],
  to_validate integer, flagged integer, to_send boolean)
language sql stable security definer
set search_path = public, pg_temp as $$
  with mine as (
    select ci.* from class_inputs ci
     where (ci.user_id = auth.uid() or ci.reviewer_coach_id = auth.uid())
       and ci.is_deleted is not true and ci.coach_released_at is not null
  ),
  fp as (
    select f.class_input_id,
           -- a group point is one row per student: count it once
           count(distinct coalesce(case when f.group_fp then f.shared_group_id end, f.id))
             filter (where f.status = 'pending_coach' and f.coach_approved_at is null) as open_n,
           count(*) filter (where f.student_flag is not null and f.pending_audience is null) as flag_n,
           -- an absent student's group point is not "to send": it goes out
           -- by itself if they confirm (trigger in 5f)
           count(*) filter (where f.coach_approved_at is not null and f.sent_at is null
                              and (f.group_fp is not true
                                   or was_at_lesson(f.class_input_id, f.user_id))) as unsent_n,
           array_agg(distinct f.user_id) filter (where f.user_id is not null) as students
      from focus_points f join mine m on m.id = f.class_input_id
     where f.is_deleted is not true and f.is_other is not true and f.guest_id is null
       and (f.status = 'pending_coach' or f.student_flag is not null or f.pending_audience is not null)
     group by f.class_input_id
  ),
  cfp as (
    select f.class_input_id,
           count(*) filter (where f.status = 'pending_coach' and f.coach_approved_at is null) as open_n,
           count(*) filter (where f.student_flag is not null and f.pending_audience is null) as flag_n,
           count(*) filter (where f.coach_approved_at is not null and f.sent_at is null) as unsent_n
      from couple_focus_points f join mine m on m.id = f.class_input_id
     where f.is_deleted is not true
       and (f.status = 'pending_coach' or f.student_flag is not null or f.pending_audience is not null)
     group by f.class_input_id
  )
  select m.id, m.lesson_type, m.created_at, m.title, m.couple_id,
         coalesce(fp.students, '{}'),
         (coalesce(fp.open_n, 0) + coalesce(cfp.open_n, 0))::int,
         (coalesce(fp.flag_n, 0) + coalesce(cfp.flag_n, 0))::int,
         (coalesce(fp.open_n, 0) + coalesce(cfp.open_n, 0) + coalesce(fp.flag_n, 0) + coalesce(cfp.flag_n, 0) = 0
          and coalesce(fp.unsent_n, 0) + coalesce(cfp.unsent_n, 0) > 0)
    from mine m
    left join fp  on fp.class_input_id  = m.id
    left join cfp on cfp.class_input_id = m.id
   where coalesce(fp.open_n, 0) + coalesce(fp.flag_n, 0) + coalesce(fp.unsent_n, 0)
       + coalesce(cfp.open_n, 0) + coalesce(cfp.flag_n, 0) + coalesce(cfp.unsent_n, 0) > 0
   order by m.created_at asc;
$$;

-- 5f. Who was at a group lesson, and what they get.
-- Gives one student the lesson's group points: brings back the rows an earlier
-- "absent" removed, copies them for a student added afterwards, and makes them
-- active at once if the class already received them.
create or replace function public.give_group_points(p_class uuid, p_student uuid)
returns void language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  t focus_points;
begin
  for t in select distinct on (shared_group_id) * from focus_points
            where class_input_id = p_class and group_fp and shared_group_id is not null
              and is_deleted is not true and user_id is distinct from p_student
            order by shared_group_id, (sent_at is not null) desc, created_at loop
    if not exists (select 1 from focus_points where class_input_id = p_class
                    and user_id = p_student and shared_group_id = t.shared_group_id) then
      insert into focus_points (user_id, name, extracted_name, normalized_name, subtitle, context, drill, dance,
        tier, category, status, class_input_id, source_class_input_id, first_timestamp, coach_review_deadline,
        base_score, group_fp, shared_group_id, coach_approved_at, coach_approved_by)
      values (p_student, t.name, t.extracted_name, t.normalized_name, t.subtitle, t.context, t.drill, t.dance,
        t.tier, t.category, 'pending_coach', p_class, t.source_class_input_id, t.first_timestamp,
        case when t.coach_approved_at is null then t.coach_review_deadline end,
        t.base_score, true, t.shared_group_id, t.coach_approved_at, t.coach_approved_by);
    else
      update focus_points
         set is_deleted = false, status = 'pending_coach', sent_at = null,
             coach_approved_at = t.coach_approved_at, coach_approved_by = t.coach_approved_by
       where class_input_id = p_class and user_id = p_student
         and shared_group_id = t.shared_group_id and is_deleted;
    end if;
    if t.sent_at is not null then
      update focus_points
         set status = 'active', sent_at = now(), coach_review_deadline = null
       where class_input_id = p_class and user_id = p_student and shared_group_id = t.shared_group_id
         and status = 'pending_coach' and is_deleted is not true and coach_approved_at is not null;
    end if;
  end loop;
end $$;
revoke all on function public.give_group_points(uuid, uuid) from public, anon, authenticated;

-- The student answers "I was there" (maybe after Send).
create or replace function public.send_group_points_on_attendance()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if new.attended and (tg_op = 'INSERT' or old.attended is distinct from true)
     and focus_tab_on(new.class_input_id) and was_at_lesson(new.class_input_id, new.student_id) then
    perform give_group_points(new.class_input_id, new.student_id);
  end if;
  return new;
end $$;

drop trigger if exists send_group_points_on_attendance on public.attendance_responses;
create trigger send_group_points_on_attendance
  after insert or update of attended on public.attendance_responses
  for each row execute function public.send_group_points_on_attendance();

-- The coach's sheet: mark students present / absent, or add students as
-- present. Absent takes back what was sent; what was not sent just waits.
create or replace function public.coach_set_attendance(p_class uuid, p_students uuid[], p_value text)
returns void language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v uuid;
begin
  if not is_lesson_coach(p_class)
     or not exists (select 1 from class_inputs where id = p_class and lesson_type = 'group') then
    raise exception 'not your lesson' using errcode = '42501';
  end if;
  if p_value is null or p_value not in ('yes', 'no', 'pending') then
    raise exception 'value must be yes, no or pending';
  end if;
  foreach v in array coalesce(p_students, '{}') loop
    if not exists (select 1 from class_input_students where class_input_id = p_class and student_id = v)
       and not exists (select 1 from coach_requests
                        where coach_id = auth.uid() and student_id = v and status = 'accepted') then
      raise exception 'not your student' using errcode = '42501';
    end if;
    insert into class_input_students (class_input_id, student_id, attendance)
    values (p_class, v, p_value)
    on conflict (class_input_id, student_id) do update set attendance = excluded.attendance;
    if was_at_lesson(p_class, v) then
      perform give_group_points(p_class, v);
    else
      update focus_points set is_deleted = true, status = 'past'
       where class_input_id = p_class and user_id = v and group_fp
         and is_deleted is not true and sent_at is not null;
    end if;
  end loop;
end $$;

revoke all on function public.coach_approve_group(uuid, text) from public, anon;
revoke all on function public.coach_send_lesson(uuid)          from public, anon;
revoke all on function public.coach_resolve_point(text, uuid, text) from public, anon;
revoke all on function public.lesson_locked_points(uuid)       from public, anon;
revoke all on function public.coach_action_needed()            from public, anon;
revoke all on function public.coach_set_attendance(uuid, uuid[], text) from public, anon;
revoke all on function public.student_flag_together(uuid)      from public, anon;
revoke all on function public.was_at_lesson(uuid, uuid)        from public, anon, authenticated;
grant execute on function public.coach_set_attendance(uuid, uuid[], text) to authenticated;
grant execute on function public.student_flag_together(uuid)      to authenticated;
grant execute on function public.coach_approve_group(uuid, text) to authenticated;
grant execute on function public.coach_send_lesson(uuid)          to authenticated;
grant execute on function public.coach_resolve_point(text, uuid, text) to authenticated;
grant execute on function public.lesson_locked_points(uuid)       to authenticated;
grant execute on function public.coach_action_needed()            to authenticated;

commit;

-- ════════════════════════════════════════════════════════════════════════════
-- LATER STEPS (not in this transaction)
--
-- Step 2 — close the raw_ai_json / transcript leak (rule: a dancer never
-- receives the partner's individual points, even from the server).
--   1. Ship the app first: replace `select('*')` on class_inputs
--      (storage.js:154) with explicit columns, use `is_recorded` instead of
--      `transcript` (ClassDetailScreen.js:422, coachStorage.js:1989/2084), and
--      give the student assistant (assistantContext.js:102) a definer RPC
--      that returns only the caller's part of raw_ai_json.
--   2. Once old app versions are gone: revoke table-level SELECT on
--      class_inputs from anon/authenticated and grant SELECT on every column
--      except raw_ai_json and transcript (column grants; a new column then
--      needs its own grant). Doing this before step 1 breaks every app that
--      still asks for `*`.
--
-- Step 3 — red points from the AI: yoda-extract returns a confidence per point
-- on couple lessons; yoda-score writes audience_confidence and sets
-- needs_check under a threshold (to agree on, e.g. 0.6).
--
-- Step 4 — auto-publish honours users.coach_auto_publish and skips red
-- points: publish-expired-fps, the copy in yoda-score, and
-- coachStorage.autoPublishExpiredFPs. When it publishes, it also sets
-- coach_approved_at / sent_at.
-- ════════════════════════════════════════════════════════════════════════════
