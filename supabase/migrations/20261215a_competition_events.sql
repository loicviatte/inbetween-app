-- Competitions: one shared event behind each dancer's competition.
--
-- Every dancer keeps her own competition (categories, debrief, plan). What is
-- shared is the event: "Westminster Cup, 13 Dec, Bournemouth". Once one dancer
-- sent the results of an event (link, PDF, photo), the next dancer of that
-- event gives her number and the same sheet is read for her: nothing to upload.
--
--   competition_events            name, venue, first and last day. Readable by
--                                 any signed-in user (no personal data).
--   competitions.event_id         the event it belongs to.
--   competition_imports.shared_from  the import whose sheet was reused.
--   competition_imports.verified_at  two matching uploads (decision 2026-12-15):
--                                 set by competition-marks-import when a dancer
--                                 of another couple confirmed her line from her
--                                 own upload and the two sheets agree. Only
--                                 verified sheets are shared.
--
-- Linking: competition_add takes p_event (an event the dancer picked from the
-- suggestions). Without one, the competition joins an event of the same name
-- (spaces and case ignored) whose days overlap, give or take a day; otherwise
-- a new event is made. Editing the categories widens the event's days.
--
-- Not applied to production. Rollback: at the end.
begin;

create table if not exists public.competition_events (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  venue text not null default '' check (char_length(venue) <= 120),
  first_day date,
  last_day date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists competition_events_day_idx on public.competition_events (first_day);
create index if not exists competition_events_name_idx on public.competition_events (lower(regexp_replace(trim(name), '\s+', ' ', 'g')));

alter table public.competitions
  add column if not exists event_id uuid references public.competition_events(id) on delete set null;
create index if not exists competitions_event_idx on public.competitions (event_id);

alter table public.competition_imports
  add column if not exists shared_from uuid references public.competition_imports(id) on delete set null,
  add column if not exists verified_at timestamptz;

alter table public.competition_events enable row level security;
create policy competition_events_select on public.competition_events for select to authenticated using (true);
revoke insert, update, delete on public.competition_events from anon, authenticated;

-- ─── linking ─────────────────────────────────────────────────────────────────
create or replace function public._competition_norm_name(p text)
returns text language sql immutable as $$
  select lower(regexp_replace(trim(coalesce(p, '')), '\s+', ' ', 'g'));
$$;

-- Link p_comp to p_event (when given and real), else to a same-name event
-- whose days overlap (±1 day), else to a new event. Widens the event's days.
create or replace function public._competition_link_event(p_comp uuid, p_event uuid)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_name text; v_venue text; v_first date; v_last date; v_event uuid;
begin
  select name, venue into v_name, v_venue from competitions where id = p_comp;
  select min(day), max(day) into v_first, v_last from competition_categories where competition_id = p_comp;

  if p_event is not null and exists (select 1 from competition_events where id = p_event) then
    v_event := p_event;
  else
    select e.id into v_event from competition_events e
    where public._competition_norm_name(e.name) = public._competition_norm_name(v_name)
      and (v_first is null or e.first_day is null
           or (e.first_day - 1 <= v_last and v_first <= e.last_day + 1))
    order by e.created_at limit 1;
  end if;

  if v_event is null then
    insert into competition_events (name, venue, first_day, last_day)
    values (v_name, coalesce(v_venue, ''), v_first, v_last) returning id into v_event;
  else
    update competition_events set
      first_day = least(coalesce(first_day, v_first), coalesce(v_first, first_day)),
      last_day = greatest(coalesce(last_day, v_last), coalesce(v_last, last_day)),
      venue = case when venue = '' then coalesce(v_venue, '') else venue end,
      updated_at = now()
    where id = v_event;
  end if;

  update competitions set event_id = v_event where id = p_comp;
  return v_event;
end $$;

-- ─── competition_add: + p_event ──────────────────────────────────────────────
-- The 4-argument version goes: older apps call it with named arguments, which
-- the new one (p_event defaults to null) still answers.
drop function if exists public.competition_add(uuid, text, text, jsonb);
create or replace function public.competition_add(p_for uuid, p_name text, p_venue text, p_categories jsonb, p_event uuid default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_comp uuid; v_by_coach boolean; c jsonb; v_i int := 0;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  v_by_coach := p_for <> auth.uid();
  if v_by_coach and not public.coaches_student(p_for) then raise exception 'not your student'; end if;
  if jsonb_array_length(coalesce(p_categories, '[]')) = 0 then raise exception 'at least one category'; end if;

  insert into competitions (name, venue, added_by) values (trim(p_name), coalesce(trim(p_venue), ''), auth.uid())
  returning id into v_comp;
  insert into competition_dancers (competition_id, user_id, role, confirmed_at)
  values (v_comp, p_for, 'owner', case when v_by_coach then null else now() end);

  for c in select * from jsonb_array_elements(p_categories) loop
    v_i := v_i + 1;
    insert into competition_categories (competition_id, discipline, level, age_group, partnering, couple_id, day, position)
    values (v_comp, c->>'discipline', coalesce(c->>'level', ''), coalesce(c->>'age_group', ''),
            c->>'partnering', nullif(c->>'couple_id', '')::uuid, (c->>'day')::date, v_i);
  end loop;

  perform public._competition_link_event(v_comp, p_event);

  if v_by_coach then
    insert into notifications (user_id, type, title, body, data)
    values (p_for, 'competition_added_by_coach', 'Competition', (select coalesce(name, 'Your coach') from users where id = auth.uid())
            || ' added the ' || trim(p_name) || ' for you', jsonb_build_object('competition_id', v_comp));
  else
    perform public._competition_share_with_partner(v_comp, p_for);
  end if;
  return v_comp;
end $$;

-- ─── competition_update: widens the event's days ─────────────────────────────
create or replace function public.competition_update(p_comp uuid, p_name text, p_venue text, p_categories jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare c jsonb; v_i int := 0; v_keep uuid[] := '{}'; v_new uuid;
begin
  if not exists (select 1 from competition_dancers where competition_id = p_comp and user_id = auth.uid()) then
    raise exception 'not your competition';
  end if;
  update competitions set name = trim(p_name), venue = coalesce(trim(p_venue), ''), updated_at = now() where id = p_comp;
  for c in select * from jsonb_array_elements(p_categories) loop
    v_i := v_i + 1;
    if c ? 'id' then
      update competition_categories set discipline = c->>'discipline', level = coalesce(c->>'level',''),
        age_group = coalesce(c->>'age_group',''), partnering = c->>'partnering',
        couple_id = nullif(c->>'couple_id','')::uuid, day = (c->>'day')::date, position = v_i
      where id = (c->>'id')::uuid and competition_id = p_comp;
      v_keep := v_keep || (c->>'id')::uuid;
    else
      insert into competition_categories (competition_id, discipline, level, age_group, partnering, couple_id, day, position)
      values (p_comp, c->>'discipline', coalesce(c->>'level',''), coalesce(c->>'age_group',''), c->>'partnering',
              nullif(c->>'couple_id','')::uuid, (c->>'day')::date, v_i)
      returning id into v_new;
      v_keep := v_keep || v_new;
    end if;
  end loop;
  delete from competition_categories where competition_id = p_comp and not (id = any (v_keep));
  perform public._competition_link_event(p_comp, (select event_id from competitions where id = p_comp));
end $$;

-- ─── suggestions while adding ────────────────────────────────────────────────
-- Events whose name holds every word typed (2+ letters), from about a year
-- back to a year ahead, nearest first. has_results: a verified sheet is in
-- (two matching uploads).
create or replace function public.competition_event_search(p_q text)
returns table (id uuid, name text, venue text, first_day date, last_day date, has_results boolean)
language sql stable security definer set search_path to 'public' as $$
  with words as (
    select w from regexp_split_to_table(lower(trim(coalesce(p_q, ''))), '\s+') w where char_length(w) >= 2
  )
  select e.id, e.name, e.venue, e.first_day, e.last_day,
         exists (select 1 from competitions k join competition_imports i on i.competition_id = k.id
                 where k.event_id = e.id and i.status = 'confirmed' and i.verified_at is not null and i.shared_from is null) as has_results
  from competition_events e
  where auth.uid() is not null
    and char_length(trim(coalesce(p_q, ''))) >= 3
    and (select count(*) from words) > 0
    and not exists (select 1 from words where position(w in lower(e.name)) = 0)
    and (e.first_day is null or e.first_day between current_date - 400 and current_date + 400)
  order by abs(coalesce(e.first_day, current_date) - current_date), e.created_at
  limit 6;
$$;

-- How many verified sheets (two matching uploads) other dancers of the same
-- event sent. Only for a dancer of p_comp.
create or replace function public.competition_shared_results(p_comp uuid)
returns int language sql stable security definer set search_path to 'public' as $$
  select count(*)::int
  from competitions mine
  join competitions k on k.event_id = mine.event_id and k.id <> mine.id
  join competition_imports i on i.competition_id = k.id
  where mine.id = p_comp
    and exists (select 1 from competition_dancers d where d.competition_id = p_comp and d.user_id = auth.uid())
    and i.status = 'confirmed' and i.verified_at is not null and i.shared_from is null;
$$;

revoke execute on function public._competition_norm_name(text), public._competition_link_event(uuid, uuid),
  public.competition_add(uuid, text, text, jsonb, uuid), public.competition_update(uuid, text, text, jsonb),
  public.competition_event_search(text), public.competition_shared_results(uuid)
from public, anon;
revoke execute on function public._competition_link_event(uuid, uuid) from authenticated;
grant execute on function public.competition_add(uuid, text, text, jsonb, uuid), public.competition_update(uuid, text, text, jsonb),
  public.competition_event_search(text), public.competition_shared_results(uuid)
to authenticated;

-- ─── backfill: every competition gets its event ──────────────────────────────
do $$
declare r record;
begin
  for r in select id from competitions where event_id is null order by created_at loop
    perform public._competition_link_event(r.id, null);
  end loop;
end $$;

commit;

-- Rollback:
--   drop function public.competition_shared_results(uuid), public.competition_event_search(text);
--   restore competition_add(uuid, text, text, jsonb) and competition_update from 20261212a (+ grants 20261212b);
--   drop function public.competition_add(uuid, text, text, jsonb, uuid), public._competition_link_event(uuid, uuid),
--     public._competition_norm_name(text);
--   alter table public.competition_imports drop column shared_from, drop column verified_at;
--   alter table public.competitions drop column event_id;
--   drop table public.competition_events;
