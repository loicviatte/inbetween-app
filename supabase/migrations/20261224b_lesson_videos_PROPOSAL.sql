-- ════════════════════════════════════════════════════════════════════════════
-- PROPOSAL — NOT APPLIED. Videos of a lesson (design page 14).
--
-- Adds tables and a private bucket; changes nothing that exists, except one
-- trigger that copies a recording's lesson onto its videos.
--
-- Loïc's decisions (2026-12-24):
--   · who sees a lesson's videos: its coach, its dancer, both dancers of a
--     couple, the students present in a group class, and their parents;
--   · when: once the lesson's points were sent to them, like the points;
--   · 1080p at 60 pictures a second, 5 minutes at most.
--
-- Also needed, in the project's storage settings (not SQL): the upload limit,
-- 200 MB today, must be raised to 400 MB for a 5 minute video.
-- ════════════════════════════════════════════════════════════════════════════

begin;

-- ─── 1. Videos ──────────────────────────────────────────────────────────────
-- Filmed while a lesson runs, so before the lesson exists as a class_input:
-- the video hangs on the recording, and gets the lesson with it.
create table if not exists public.lesson_videos (
  id             uuid primary key default gen_random_uuid(),
  coach_id       uuid not null default auth.uid() references public.users(id) on delete cascade,
  recording_id   uuid references public.class_recordings(id) on delete set null,
  class_input_id uuid references public.class_inputs(id) on delete cascade,
  -- 'debrief': the coach's voice and gestures over another video. It has no
  -- picture file of its own: `path` is the original's, `events` replays them.
  kind           text not null default 'video' check (kind in ('video', 'debrief')),
  source_id      uuid references public.lesson_videos(id) on delete set null,
  offset_sec     integer not null default 0 check (offset_sec >= 0),
  duration_sec   numeric not null check (duration_sec > 0 and duration_sec <= 1800),
  has_sound      boolean not null default true,
  path           text not null,
  thumb_path     text,
  audio_path     text,
  drawings       jsonb not null default '[]',
  events         jsonb,
  uploaded_at    timestamptz,
  deleted_at     timestamptz,
  created_at     timestamptz not null default now(),
  check (kind = 'video' or (audio_path is not null and events is not null))
);
create index if not exists lesson_videos_class on public.lesson_videos (class_input_id) where deleted_at is null;
create index if not exists lesson_videos_recording on public.lesson_videos (recording_id) where deleted_at is null;
create index if not exists lesson_videos_path on public.lesson_videos (path);

-- The video of a focus point: only what the coach changed. Without a row the
-- app finds the moment by itself (the point's time falls in a video).
create table if not exists public.focus_videos (
  id                    uuid primary key default gen_random_uuid(),
  coach_id              uuid not null default auth.uid() references public.users(id) on delete cascade,
  focus_point_id        uuid unique references public.focus_points(id) on delete cascade,
  couple_focus_point_id uuid unique references public.couple_focus_points(id) on delete cascade,
  video_id              uuid references public.lesson_videos(id) on delete cascade, -- null: removed by the coach
  start_sec             numeric check (start_sec >= 0),
  end_sec               numeric,
  updated_at            timestamptz not null default now(),
  check ((focus_point_id is null) <> (couple_focus_point_id is null)),
  check (video_id is null or (start_sec is not null and end_sec > start_sec))
);

-- ─── 2. The lesson, once the recording has one ──────────────────────────────
create or replace function public.lesson_video_lesson()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if new.recording_id is not null then
    select r.class_input_id into new.class_input_id from class_recordings r
     where r.id = new.recording_id and r.user_id = new.coach_id;
    if not found then raise exception 'not your recording' using errcode = '42501'; end if;
  elsif new.class_input_id is not null and not exists (
    select 1 from class_inputs c where c.id = new.class_input_id and new.coach_id in (c.user_id, c.reviewer_coach_id)) then
    raise exception 'not your lesson' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists lesson_video_lesson on public.lesson_videos;
create trigger lesson_video_lesson before insert or update of recording_id, class_input_id, coach_id
  on public.lesson_videos for each row execute function public.lesson_video_lesson();

create or replace function public.recording_lesson_to_videos()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if new.class_input_id is distinct from old.class_input_id then
    update lesson_videos set class_input_id = new.class_input_id where recording_id = new.id;
  end if;
  return null;
end $$;
drop trigger if exists recording_lesson_to_videos on public.class_recordings;
create trigger recording_lesson_to_videos after update of class_input_id
  on public.class_recordings for each row execute function public.recording_lesson_to_videos();

-- ─── 3. Who sees them ───────────────────────────────────────────────────────
-- The signed-in dancer (or a child of the signed-in parent) was in this lesson,
-- and nothing of theirs in it is still waiting for the coach's Send.
create or replace function public.sees_lesson_videos(p_class uuid)
returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  with me as (
    select auth.uid() as id
    union select g.child_id from guardians g where g.guardian_id = auth.uid()
  )
  select class_is_open(p_class) and exists (
    select 1
      from class_inputs ci
      left join couples c on c.id = ci.couple_id
      join me on me.id is not null and case
             when ci.lesson_type = 'couple' then me.id in (c.user_a_id, c.user_b_id)
             when ci.lesson_type in ('group', 'public') then was_at_lesson(ci.id, me.id)
             else ci.student_id = me.id end
     where ci.id = p_class and ci.is_deleted is not true
       and not exists (select 1 from focus_points f
                        where f.class_input_id = ci.id and f.user_id = me.id and f.status = 'pending_coach'
                          and f.is_deleted is not true and f.is_other is not true)
       and not exists (select 1 from couple_focus_points f
                        where f.class_input_id = ci.id and f.couple_id = ci.couple_id and f.status = 'pending_coach'
                          and f.is_deleted is not true and f.is_other is not true));
$$;

alter table public.lesson_videos enable row level security;
drop policy if exists lesson_videos_coach on public.lesson_videos;
create policy lesson_videos_coach on public.lesson_videos for all to authenticated
  using (coach_id = (select auth.uid())) with check (coach_id = (select auth.uid()));
drop policy if exists lesson_videos_dancer on public.lesson_videos;
create policy lesson_videos_dancer on public.lesson_videos for select to authenticated
  using (deleted_at is null and uploaded_at is not null and class_input_id is not null and sees_lesson_videos(class_input_id));

alter table public.focus_videos enable row level security;
drop policy if exists focus_videos_coach on public.focus_videos;
create policy focus_videos_coach on public.focus_videos for all to authenticated
  using (coach_id = (select auth.uid()))
  with check (coach_id = (select auth.uid())
    and (video_id is null or exists (select 1 from lesson_videos v where v.id = video_id and v.coach_id = (select auth.uid())))
    -- a point the coach can read (row level security applies inside)
    and (focus_point_id is null or exists (select 1 from focus_points f where f.id = focus_point_id and f.user_id <> (select auth.uid())))
    and (couple_focus_point_id is null or exists (select 1 from couple_focus_points f where f.id = couple_focus_point_id)));
drop policy if exists focus_videos_dancer on public.focus_videos;
create policy focus_videos_dancer on public.focus_videos for select to authenticated
  using (exists (select 1 from focus_points f where f.id = focus_point_id)
      or exists (select 1 from couple_focus_points f where f.id = couple_focus_point_id));
revoke all on public.lesson_videos, public.focus_videos from anon;

-- ─── 4. Files ───────────────────────────────────────────────────────────────
-- <coach id>/<video id>.mp4 · .jpg · .m4a — private, read through signed links.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lesson-videos', 'lesson-videos', false, 419430400, array['video/mp4', 'video/quicktime', 'image/jpeg', 'audio/mp4', 'audio/m4a', 'audio/x-m4a'])
on conflict (id) do nothing;

create or replace function public.sees_video_file(p_name text)
returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select exists (
    select 1 from lesson_videos v
     where p_name in (v.path, v.thumb_path, v.audio_path)
       and v.deleted_at is null and v.uploaded_at is not null and v.class_input_id is not null
       and sees_lesson_videos(v.class_input_id));
$$;

drop policy if exists "lesson videos: coach's own folder" on storage.objects;
create policy "lesson videos: coach's own folder" on storage.objects for all to authenticated
  using (bucket_id = 'lesson-videos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'lesson-videos' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "lesson videos: dancers of the lesson" on storage.objects;
create policy "lesson videos: dancers of the lesson" on storage.objects for select to authenticated
  using (bucket_id = 'lesson-videos' and sees_video_file(name));

revoke all on function public.sees_lesson_videos(uuid), public.sees_video_file(text) from public, anon;
grant execute on function public.sees_lesson_videos(uuid), public.sees_video_file(text) to authenticated;

commit;
