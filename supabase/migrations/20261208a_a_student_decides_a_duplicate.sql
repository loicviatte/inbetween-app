-- A dancer decides a duplicate their coach left too long (merge_requests in
-- 'pending_student', escalated by yoda-score with a merge_request_student
-- notification). Same outcome as the coach's decision in ActionNeeded:
--   merge     → focus_a stays (re-pointed at focus_b's lesson), focus_b goes past
--   keep_both → the newer of the two goes back to the coach for review (24 h)
-- The dancer can't update merge_requests under RLS (coach-only), hence a
-- SECURITY DEFINER function that checks ownership and state itself.

create or replace function public.resolve_merge_as_student(p_merge_id uuid, p_action text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  mr      public.merge_requests%rowtype;
  a       public.focus_points%rowtype;
  b       public.focus_points%rowtype;
  newer   uuid;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if p_action not in ('merge', 'keep_both') then
    raise exception 'unknown action %', p_action;
  end if;

  select * into mr from public.merge_requests
   where id = p_merge_id and student_id = auth.uid()
   for update;
  if not found then
    raise exception 'merge request not found';
  end if;
  if mr.status <> 'pending_student' then
    return mr.status; -- already decided (by the coach, or on another phone)
  end if;

  select * into a from public.focus_points where id = mr.focus_a;
  select * into b from public.focus_points where id = mr.focus_b;

  if p_action = 'merge' then
    if a.id is not null and b.class_input_id is not null then
      update public.focus_points
         set class_input_id = b.class_input_id,
             source_class_input_id = coalesce(a.source_class_input_id, a.class_input_id, b.class_input_id)
       where id = a.id;
    end if;
    if b.id is not null then
      update public.focus_points set is_deleted = true, status = 'past' where id = b.id;
    end if;
    update public.merge_requests
       set status = 'merged', resolved_at = now(), resolved_by = 'student'
     where id = mr.id;
  else
    newer := case
      when a.id is null then b.id
      when b.id is null then a.id
      when a.created_at <= b.created_at then b.id
      else a.id
    end;
    if newer is not null then
      update public.focus_points
         set status = 'pending_coach', coach_review_deadline = now() + interval '24 hours'
       where id = newer;
    end if;
    update public.merge_requests
       set status = 'rejected', resolved_at = now(), resolved_by = 'student'
     where id = mr.id;
  end if;

  -- The "Focus point to review" notification has been answered.
  update public.notifications
     set read = true
   where user_id = auth.uid()
     and type = 'merge_request_student'
     and data->>'merge_request_id' = mr.id::text;

  return case when p_action = 'merge' then 'merged' else 'rejected' end;
end;
$$;

revoke all on function public.resolve_merge_as_student(uuid, text) from public, anon;
grant execute on function public.resolve_merge_as_student(uuid, text) to authenticated;
