-- ════════════════════════════════════════════════════════════════════════════
-- APPLIED to production 2026-12-28 (yoda-extract v85 deployed right after). A lesson is analysed 5 times at most, then a person is told.
--
-- 2026-12-27: one lesson was analysed 3,053 times in a night ($82). It failed,
-- was marked 'error', that update fired the yoda-extract webhook, which analysed
-- it again, without end. Same thing on Dec 8 and 9 (1,098 times) and on June 4.
--
-- The count lives here, not in the function: it is taken before the paid call,
-- in the statement that claims the lesson, so no code path can go past it.
--   claim_lesson_analysis   the only way to start one; null = do not call the AI
--   fail_lesson_analysis    marks the failure; at the fifth, writes the alert
--   retry_lesson_analysis   for the admin dashboard: five more tries
-- Apply BEFORE deploying yoda-extract.
-- ════════════════════════════════════════════════════════════════════════════

begin;

create or replace function public.max_lesson_analyses()
returns integer language sql immutable as $$ select 5 $$;

create table if not exists public.lesson_analysis_runs (
  class_input_id uuid primary key references public.class_inputs(id) on delete cascade,
  runs           integer not null default 0,
  first_at       timestamptz not null default now(),
  last_at        timestamptz not null default now()
);
alter table public.lesson_analysis_runs enable row level security; -- no policy: server only
revoke all on public.lesson_analysis_runs from anon, authenticated;

-- What the admin dashboard shows. One open alert a lesson.
create table if not exists public.ai_alerts (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  kind             text not null default 'lesson_analysis_failed',
  class_input_id   uuid references public.class_inputs(id) on delete cascade,
  attempts         integer not null,
  error_code       text not null,
  error_message    text,
  telegram_sent_at timestamptz,
  resolved_at      timestamptz
);
create unique index if not exists ai_alerts_one_open on public.ai_alerts (kind, class_input_id) where resolved_at is null;
alter table public.ai_alerts enable row level security;
revoke all on public.ai_alerts from anon, authenticated;
grant select on public.ai_alerts to authenticated;
grant update (resolved_at) on public.ai_alerts to authenticated;
drop policy if exists ai_alerts_admin_read on public.ai_alerts;
create policy ai_alerts_admin_read on public.ai_alerts for select to authenticated
  using ((select auth.jwt()) ->> 'email' = public.admin_email());
drop policy if exists ai_alerts_admin_resolve on public.ai_alerts;
create policy ai_alerts_admin_resolve on public.ai_alerts for update to authenticated
  using ((select auth.jwt()) ->> 'email' = public.admin_email())
  with check ((select auth.jwt()) ->> 'email' = public.admin_email());

-- → which analysis this is (1 to 5), or null: already done, running, or out of tries.
create or replace function public.claim_lesson_analysis(p_class uuid)
returns integer language plpgsql security definer
set search_path = public, pg_temp as $$
declare v_runs integer;
begin
  perform 1 from class_inputs c
    where c.id = p_class and c.raw_ai_json is null and c.status not in ('processing', 'extracted', 'scored')
    for update;
  if not found then return null; end if;

  insert into lesson_analysis_runs as r (class_input_id, runs) values (p_class, 1)
  on conflict (class_input_id) do update set runs = r.runs + 1, last_at = now()
    where r.runs < max_lesson_analyses()
  returning r.runs into v_runs;
  if v_runs is null then return null; end if; -- out of tries: touch nothing, or the webhook fires again

  update class_inputs set status = 'processing' where id = p_class;
  return v_runs;
end $$;

-- → the number of tries when it will not run again and nobody has been told yet, else null.
create or replace function public.fail_lesson_analysis(p_class uuid, p_code text, p_message text)
returns integer language plpgsql security definer
set search_path = public, pg_temp as $$
declare v_runs integer; v_new uuid; v_answered boolean;
begin
  select runs into v_runs from lesson_analysis_runs where class_input_id = p_class;
  -- Failed after the AI's answer was saved: the webhook never takes it again.
  select raw_ai_json is not null into v_answered from class_inputs where id = p_class;
  if v_runs >= max_lesson_analyses() or v_answered then
    insert into ai_alerts (class_input_id, attempts, error_code, error_message)
    values (p_class, coalesce(v_runs, 1), p_code, left(p_message, 2000))
    on conflict (kind, class_input_id) where resolved_at is null do nothing
    returning id into v_new;
  end if;
  update class_inputs set status = 'error', error_message = p_message where id = p_class;
  return case when v_new is not null then coalesce(v_runs, 1) end;
end $$;

create or replace function public.retry_lesson_analysis(p_class uuid)
returns void language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role'
     and coalesce(auth.jwt() ->> 'email', '') <> admin_email() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  if exists (select 1 from class_inputs where id = p_class and raw_ai_json is not null and raw_ai_json <> '{}'::jsonb) then
    raise exception 'The AI already answered for this lesson: what failed came after. Repair it by hand.';
  end if;
  update ai_alerts set resolved_at = now() where class_input_id = p_class and resolved_at is null;
  delete from lesson_analysis_runs where class_input_id = p_class;
  -- '{}' is what a lesson stopped by hand carries (2026-12-28). This update fires the webhook.
  update class_inputs set status = 'pending', error_message = null, raw_ai_json = null
   where id = p_class and status = 'error';
end $$;

revoke all on function public.claim_lesson_analysis(uuid), public.fail_lesson_analysis(uuid, text, text), public.retry_lesson_analysis(uuid) from public, anon, authenticated;
grant execute on function public.claim_lesson_analysis(uuid), public.fail_lesson_analysis(uuid, text, text) to service_role;
grant execute on function public.retry_lesson_analysis(uuid) to authenticated, service_role;

commit;

-- Rollback (deploy the previous yoda-extract first):
-- drop function public.claim_lesson_analysis(uuid), public.fail_lesson_analysis(uuid, text, text), public.retry_lesson_analysis(uuid), public.max_lesson_analyses();
-- drop table public.ai_alerts, public.lesson_analysis_runs;
