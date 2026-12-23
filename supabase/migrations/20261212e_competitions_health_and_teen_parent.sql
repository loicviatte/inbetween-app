-- Competitions: two privacy decisions (Loïc, 12 December 2026), matching the
-- privacy policy dated 12 December 2026.
--
-- 1. Health consent (policy, section 3). A dancer who has WITHDRAWN health
--    consent no longer gives words or a voice note in a debrief (they can
--    mention an injury): round, place and the feeling scale stay. The app
--    hides the two fields; this RPC drops them whatever the app sends.
--
-- 2. A student aged 16 or 17 whose profile was converted into their own
--    account (policy, section 11): the parent keeps focus points, and for
--    competitions places and rounds only — never feelings, words or voice
--    notes. The conversion is a manual support step; it now sets
--    guardians.access = 'focus_only' (default 'full'). Only the server can
--    change it. At 18 the guardians row is removed, as before.
--
-- Rollback: at the end.

begin;

-- ─── the parent link's reach ─────────────────────────────────────────────────
alter table public.guardians
  add column if not exists access text not null default 'full' check (access in ('full', 'focus_only'));

create or replace function public.guard_guardian_access()
returns trigger language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') and new.access is distinct from old.access then
    raise exception 'access is set by InBetween support only' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists guard_guardian_access on public.guardians;
create trigger guard_guardian_access before update of access on public.guardians
  for each row execute function public.guard_guardian_access();

-- A parent with full reach (a child's profile, or a teen not yet converted).
create or replace function public.is_full_guardian_of(target uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from guardians g
                 where g.guardian_id = auth.uid() and g.child_id = target and g.access = 'full');
$$;
revoke execute on function public.is_full_guardian_of(uuid) from public, anon;
grant execute on function public.is_full_guardian_of(uuid) to authenticated;

-- Feelings, words, voice notes: the dancer, their coach, a FULL parent only.
create or replace function public.can_see_competition_feelings(p_user uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select p_user = auth.uid() or public.is_full_guardian_of(p_user) or public.coaches_student(p_user)
      or (auth.jwt() ->> 'email') = public.admin_email();
$$;

-- ─── the debrief follows health consent ──────────────────────────────────────
create or replace function public.competition_save_debrief(
  p_category uuid, p_round text, p_place int, p_tied boolean, p_withdrew boolean,
  p_feel smallint, p_words text, p_voice_path text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_no_health boolean;
begin
  if not exists (select 1 from competition_dancers d join competition_categories k on k.competition_id = d.competition_id
                 where k.id = p_category and d.user_id = auth.uid()) then
    raise exception 'not your category';
  end if;
  select health_consent_withdrawn_at is not null into v_no_health from users where id = auth.uid();
  if coalesce(v_no_health, false) then
    p_words := null;
    p_voice_path := null;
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

commit;

-- Rollback:
-- begin;
-- (restore can_see_competition_feelings and competition_save_debrief from 20261212a)
-- drop trigger if exists guard_guardian_access on public.guardians;
-- drop function if exists public.guard_guardian_access(), public.is_full_guardian_of(uuid);
-- alter table public.guardians drop column if exists access;
-- commit;
