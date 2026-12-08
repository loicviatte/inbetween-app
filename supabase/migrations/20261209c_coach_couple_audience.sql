-- The coach's side of couple lessons (boards DC-Couple-Validate,
-- DC-Couple-Guest-Detail, DC-Couple-New). Contracts: src/services/couple/coachAudience.js.
--
-- Rules (product owner):
--   · After a couple lesson each point is for dancer A, dancer B or the couple.
--   · With a GUEST partner the coach never sees the guest's points nor the
--     couple's: they are kept, out of sight, until the guest joins. The coach
--     validates only the app dancer's own points, and the points that dancer
--     sent back with "I'm not sure this is for me".

begin;

-- Who coaches the couple a class was for (null when no couple / not theirs).
create or replace function public.coach_couple_of_class(p_class uuid)
returns public.couples
language sql stable security definer
set search_path = public, pg_temp
as $$
  select c.* from class_inputs ci join couples c on c.id = ci.couple_id
   where ci.id = p_class
     and (select auth.uid()) in (c.latin_couple_coach_id, c.ballroom_couple_coach_id);
$$;

-- ─── 1. Couple lessons waiting on the coach ──────────────────────────────────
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
             'name', f.name, 'subtitle', f.subtitle, 'context', f.context, 'drill', f.drill,
             'coach_review_deadline', f.coach_review_deadline) as p,
           f.created_at
      from focus_points f
      join lessons l on l.id = coalesce(f.source_class_input_id, f.class_input_id)
      join mine m on m.id = l.couple_id
     where f.status = 'pending_coach' and f.is_deleted = false and f.is_other = false
       and f.coach_review_deadline is not null
       and f.user_id is not null and f.user_id in (m.user_a_id, m.user_b_id)
    union all
    -- The couple's points, only when both dancers have an account.
    select coalesce(cf.source_class_input_id, cf.class_input_id),
           jsonb_build_object(
             'table', 'couple_focus_points', 'id', cf.id, 'audience', 'couple',
             'needs_check', cf.needs_check, 'audience_confidence', cf.audience_confidence,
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

-- ─── 2. Set who a point is for (and approve it) ──────────────────────────────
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
  if p_audience not in ('a', 'b', 'couple') then raise exception 'audience must be a, b or couple'; end if;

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
        case when v_status = 'pending_coach' then f.coach_review_deadline end, now())
      returning id into v_new;
      update focus_points set is_deleted = true, status = 'past', needs_check = false where id = f.id;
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
           needs_check = false, student_flag = null, student_flagged_at = null
     where id = f.id;
    return jsonb_build_object('table', 'focus_points', 'id', f.id, 'kept_for_guest', v_guest);
  else
    v_name := coalesce(nullif(btrim(p_name), ''), cf.name);
    insert into focus_points (user_id, guest_id, name, extracted_name, normalized_name, subtitle, context, drill,
      dance, tier, category, status, class_input_id, source_class_input_id, first_timestamp, coach_review_deadline)
    values (case when v_guest then null else v_owner end, case when v_guest then c.guest_id end,
      v_name, cf.extracted_name, lower(btrim(v_name)), coalesce(p_subtitle, cf.subtitle), cf.context, cf.drill,
      cf.dance, coalesce(cf.tier, 'important'), cf.category, v_status, cf.class_input_id, cf.source_class_input_id,
      cf.first_timestamp, case when v_status = 'pending_coach' then cf.coach_review_deadline end)
    returning id into v_new;
    update couple_focus_points set is_deleted = true, status = 'past', needs_check = false where id = cf.id;
    return jsonb_build_object('table', 'focus_points', 'id', v_new, 'kept_for_guest', v_guest);
  end if;
end; $$;

-- ─── 3. A guest couple's page, for the coach ─────────────────────────────────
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
            and coalesce(f.source_class_input_id, f.class_input_id) = ci.id and f.is_deleted = false) as corrections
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
                        and f.is_deleted = false and f.is_other = false and f.coach_review_deadline is not null),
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
       where f.user_id = c.user_a_id and f.student_flag = 'unsure' and f.status = 'pending_coach' and f.is_deleted = false), '[]'::jsonb),
    'dancer_points', coalesce((
      select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name,
               'done', least(f.practice_count, coalesce(f.train_target, 2)), 'target', coalesce(f.train_target, 2))
             order by f.created_at desc)
        from focus_points f
       where f.user_id = c.user_a_id and f.status = 'active' and f.is_deleted = false and f.is_other = false), '[]'::jsonb),
    'practice', coalesce((
      select jsonb_agg(x order by x->>'completed_at' desc) from (
        select jsonb_build_object('id', pl.id, 'completed_at', pl.completed_at, 'focus_name', f.name,
                 'duration_minutes', pl.duration_minutes) as x
          from practice_logs pl join focus_points f on f.id = pl.focus_point_id
         where pl.student_id = c.user_a_id and pl.completed_at is not null
         order by pl.completed_at desc limit 10) s), '[]'::jsonb),
    'last_lesson', case when v_last.id is null then null else jsonb_build_object(
      'class_input_id', v_last.id, 'date', v_last.created_at, 'title', v_last.title, 'corrections', v_last.corrections) end
  );
end; $$;

-- ─── 4. The coach pairs two of their students ────────────────────────────────
-- Through the dancers' own pairing flow: a request from A to B, which B
-- accepts and A confirms in their apps. Nobody is paired without consent.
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
  insert into couple_requests (requester_id, target_id, status)
  values (p_student_a, p_student_b, 'pending')
  returning id into v_req;
  return jsonb_build_object('couple_id', null, 'pending', true, 'request_id', v_req);
end; $$;

revoke all on function public.coach_couple_of_class(uuid) from public, anon;
revoke all on function public.coach_pending_couple_lessons() from public, anon;
revoke all on function public.coach_set_focus_audience(text, uuid, text, boolean, text, text) from public, anon;
revoke all on function public.coach_couple_guest_detail(uuid) from public, anon;
revoke all on function public.coach_create_couple(uuid, uuid) from public, anon;
grant execute on function public.coach_pending_couple_lessons() to authenticated;
grant execute on function public.coach_set_focus_audience(text, uuid, text, boolean, text, text) to authenticated;
grant execute on function public.coach_couple_guest_detail(uuid) to authenticated;
grant execute on function public.coach_create_couple(uuid, uuid) to authenticated;

commit;
