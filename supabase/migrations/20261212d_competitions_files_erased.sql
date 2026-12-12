-- Competitions: erasing an account also deletes its competition files
-- (voice notes of a debrief, result PDFs) in the competition-files bucket.
-- The rows go by cascade with public.users (20261212a); only the storage
-- objects need listing here, as for class-audio and avatars (20260923e).
-- Retention: kept while the account exists (stated in the privacy policy).
begin;

create or replace function public.user_audio_objects(p_user uuid)
returns table (bucket text, name text)
language sql
security definer
set search_path = storage, pg_temp
as $$
  select o.bucket_id, o.name
    from storage.objects o
   where o.bucket_id in ('class-audio', 'avatars', 'competition-files')
     and o.name like p_user::text || '/%'
$$;

revoke execute on function public.user_audio_objects(uuid) from public, anon, authenticated;

commit;

-- Rollback: the same function with ('class-audio', 'avatars') only.
