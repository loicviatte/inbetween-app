-- Debrief: "out of how many" next to the place (decision 2026-12-14, overrides
-- spec rule 19). Optional, typed by the dancer ("Leave empty if not sure").
-- The judges' marks stay the source for N in the stats: this number is only
-- shown with the place until marks are imported.
begin;

alter table public.competition_debriefs
  add column if not exists n_couples int check (n_couples is null or n_couples >= 1);

-- Same function, one new optional parameter. The old signature is dropped so
-- the named-argument call stays unambiguous; apps still on the previous OTA
-- omit p_n_couples and keep working (it defaults to null).
drop function if exists public.competition_save_debrief(uuid, text, int, boolean, boolean, smallint, text, text);

create or replace function public.competition_save_debrief(
  p_category uuid, p_round text, p_place int, p_tied boolean, p_withdrew boolean,
  p_feel smallint, p_words text, p_voice_path text, p_n_couples int default null)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_no_health boolean;
begin
  if not exists (select 1 from competition_dancers d join competition_categories k on k.competition_id = d.competition_id
                 where k.id = p_category and d.user_id = auth.uid()) then
    raise exception 'not your category';
  end if;
  if p_n_couples is not null and p_place is not null and p_place > p_n_couples then
    raise exception 'place above the number of couples';
  end if;
  select health_consent_withdrawn_at is not null into v_no_health from users where id = auth.uid();
  if coalesce(v_no_health, false) then
    p_words := null;
    p_voice_path := null;
  end if;
  insert into competition_debriefs (category_id, user_id, round, place, place_tied, withdrew, n_couples)
  values (p_category, auth.uid(), p_round, p_place, coalesce(p_tied, false), coalesce(p_withdrew, false), p_n_couples)
  on conflict (category_id, user_id) do update set round = excluded.round, place = excluded.place,
    place_tied = excluded.place_tied, withdrew = excluded.withdrew,
    n_couples = excluded.n_couples, updated_at = now();
  insert into competition_feelings (category_id, user_id, feel, words, voice_path)
  values (p_category, auth.uid(), p_feel, nullif(trim(p_words), ''), p_voice_path)
  on conflict (category_id, user_id) do update set feel = excluded.feel, words = excluded.words,
    voice_path = excluded.voice_path, updated_at = now();
end $$;

revoke all on function public.competition_save_debrief(uuid, text, int, boolean, boolean, smallint, text, text, int) from public, anon;
grant execute on function public.competition_save_debrief(uuid, text, int, boolean, boolean, smallint, text, text, int) to authenticated;

commit;

-- Rollback:
-- begin;
-- drop function if exists public.competition_save_debrief(uuid, text, int, boolean, boolean, smallint, text, text, int);
-- (recreate competition_save_debrief from 20261212e)
-- alter table public.competition_debriefs drop column if exists n_couples;
-- commit;
