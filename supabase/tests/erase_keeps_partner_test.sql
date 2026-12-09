-- Erase keeps the partner's couple history (20261210a) — server test.
-- Runs the migration and the checks in ONE transaction, then ROLLS BACK:
-- nothing is kept. Demo couple Chloé & Lucas (0dc68ee9…), David Yates' students.
-- A failed check raises "FAILED: …"; otherwise the rows come back.
begin;

create or replace function public.end_couples_of_erased_user(p_user uuid)
returns integer
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  c record;
  v_n integer := 0;
  v_partner uuid;
begin
  if p_user is null then return 0; end if;

  for c in
    select * from couples
     where p_user in (user_a_id, user_b_id) or leader_user_id = p_user
     for update
  loop
    v_partner := case when c.user_a_id = p_user then c.user_b_id
                      when c.user_b_id = p_user then c.user_a_id end;

    update couples
       set user_a_id         = case when user_a_id = p_user then null else user_a_id end,
           user_b_id         = case when user_b_id = p_user then null else user_b_id end,
           leader_user_id    = case when leader_user_id = p_user then null else leader_user_id end,
           pending_change    = case when pending_change_by = p_user then null else pending_change end,
           pending_change_at = case when pending_change_by = p_user then null else pending_change_at end,
           pending_change_by = case when pending_change_by = p_user then null else pending_change_by end,
           unpaired_at       = case when p_user in (c.user_a_id, c.user_b_id)
                                    then coalesce(unpaired_at, now()) else unpaired_at end
     where id = c.id;

    if p_user in (c.user_a_id, c.user_b_id) then
      update users set couple_id = null where couple_id = c.id;
      delete from couple_focus_locks where couple_id = c.id;
      -- The partner hears it once, when the couple was still on.
      if v_partner is not null and c.unpaired_at is null then
        insert into notifications (user_id, type, title, body, data)
        values (v_partner, 'couple_unpaired', 'Couple ended',
                'Your partner closed their InBetween account. Your lessons together stay with you.',
                jsonb_build_object('couple_id', c.id));
      end if;
      v_n := v_n + 1;
    end if;
  end loop;

  -- Nobody left to keep it for: no dancer account, no guest.
  delete from couples
   where user_a_id is null and user_b_id is null and guest_id is null;

  return v_n;
end; $$;
revoke all on function public.end_couples_of_erased_user(uuid) from public, anon, authenticated;
grant execute on function public.end_couples_of_erased_user(uuid) to service_role;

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
    'couples_ended',           (select count(*) from couples where p_user in (user_a_id, user_b_id)),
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

  -- 5. A couple ends with the person, the way a split does: their place is
  --    blanked and the partner keeps the lessons they took together and the
  --    couple's shared points (published rule since 10 December 2026,
  --    docs/DATA_PROTECTION.md §3). A guest couple still goes 30 days later
  --    (purge_ended_guest_couples); a couple left with nobody goes now.
  perform public.end_couples_of_erased_user(p_user);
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
revoke execute on function public.erase_user(uuid, boolean, text) from public, anon, authenticated;

-- ─── Test harness ────────────────────────────────────────────────────────────
create temp table t_out(n serial, step text, ok boolean, val text);
create function pg_temp.ck(p_step text, p_ok boolean, p_val text default null) returns void
language sql as $$ insert into t_out(step, ok, val) values (p_step, coalesce(p_ok, false), p_val) $$;
create temp table t_v as select now() as t0,
  (select count(*) from couple_focus_points where couple_id = '0dc68ee9-da1b-4dea-b455-2389aa36765f') as cfp,
  (select count(*) from couple_practice_logs where couple_id = '0dc68ee9-da1b-4dea-b455-2389aa36765f') as cpl,
  (select count(*) from class_inputs where couple_id = '0dc68ee9-da1b-4dea-b455-2389aa36765f') as lessons,
  (select count(*) from couples where user_a_id is null and user_b_id is null and guest_id is null) as orphans;
grant all on t_out, t_v to authenticated; grant usage on sequence t_out_n_seq to authenticated;

select pg_temp.ck('fixture: the demo couple is on, two accounts',
  exists (select 1 from couples where id = '0dc68ee9-da1b-4dea-b455-2389aa36765f' and unpaired_at is null and guest_id is null
          and user_a_id = '39874feb-1e3d-4a01-9134-7d8efbe11bcb' and user_b_id = '87362ec7-5100-432d-a6d4-993363d07bbd'));
select pg_temp.ck('only the service role runs end_couples_of_erased_user',
  not has_function_privilege('authenticated', 'public.end_couples_of_erased_user(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.end_couples_of_erased_user(uuid)', 'execute'));

-- Lucas erases his account.
select pg_temp.ck('dry run counts the couple',
  (erase_user('87362ec7-5100-432d-a6d4-993363d07bbd', true, 'test') -> 'counts' ->> 'couples_ended') = '1');
select erase_user('87362ec7-5100-432d-a6d4-993363d07bbd', false, 'test');
select pg_temp.ck('Lucas is gone', not exists (select 1 from auth.users where id = '87362ec7-5100-432d-a6d4-993363d07bbd'));
select pg_temp.ck('the couple stays, ended, Lucas blanked, Chloé kept',
  exists (select 1 from couples where id = '0dc68ee9-da1b-4dea-b455-2389aa36765f' and unpaired_at is not null
          and user_a_id = '39874feb-1e3d-4a01-9134-7d8efbe11bcb' and user_b_id is null));
select pg_temp.ck('Chloé keeps the shared points',
  (select count(*) from couple_focus_points where couple_id = '0dc68ee9-da1b-4dea-b455-2389aa36765f') = (select cfp from t_v),
  (select count(*) from couple_focus_points where couple_id = '0dc68ee9-da1b-4dea-b455-2389aa36765f')::text);
select pg_temp.ck('Chloé keeps the couple practice',
  (select count(*) from couple_practice_logs where couple_id = '0dc68ee9-da1b-4dea-b455-2389aa36765f') = (select cpl from t_v));
select pg_temp.ck('the couple lessons still point at the couple',
  (select count(*) from class_inputs where couple_id = '0dc68ee9-da1b-4dea-b455-2389aa36765f') = (select lessons from t_v));
select pg_temp.ck('Chloé is unlinked (free to pair again) and told once',
  (select couple_id from users where id = '39874feb-1e3d-4a01-9134-7d8efbe11bcb') is null
  and (select count(*) from notifications where user_id = '39874feb-1e3d-4a01-9134-7d8efbe11bcb' and type = 'couple_unpaired'
        and created_at >= (select t0 from t_v)) = 1);

-- Chloé still reads them (RLS, as Chloé).
select set_config('request.jwt.claims', json_build_object('sub', '39874feb-1e3d-4a01-9134-7d8efbe11bcb', 'role', 'authenticated')::text, true);
set local role authenticated;
select pg_temp.ck('as Chloé: the couple lessons are readable',
  (select count(*) from class_inputs where couple_id = '0dc68ee9-da1b-4dea-b455-2389aa36765f') = (select lessons from t_v));
select pg_temp.ck('as Chloé: the shared points are readable',
  (select count(*) from couple_focus_points where couple_id = '0dc68ee9-da1b-4dea-b455-2389aa36765f') = (select cfp from t_v));
reset role;

-- Chloé erases too: nobody is left, the couple goes now.
select erase_user('39874feb-1e3d-4a01-9134-7d8efbe11bcb', false, 'test');
select pg_temp.ck('both erased: the couple goes', not exists (select 1 from couples where id = '0dc68ee9-da1b-4dea-b455-2389aa36765f'));
select pg_temp.ck('both erased: no shared points left',
  not exists (select 1 from couple_focus_points where couple_id = '0dc68ee9-da1b-4dea-b455-2389aa36765f'));
select pg_temp.ck('no other orphan couple was touched',
  (select count(*) from couples where user_a_id is null and user_b_id is null and guest_id is null) = 0
  and (select orphans from t_v) = 0, (select orphans from t_v)::text);

do $$ declare v text; begin
  select string_agg(n || ' ' || step || coalesce(' [' || val || ']', ''), E'\n' order by n) into v from t_out where not ok;
  if v is not null then raise exception E'FAILED:\n%', v; end if;
end $$;
select n, step, ok, val from t_out order by n;
rollback;
