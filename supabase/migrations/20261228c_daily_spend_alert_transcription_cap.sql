-- ════════════════════════════════════════════════════════════════════════════
-- APPLIED to production 2026-12-28, with transcribe-class-retry v40 and finalize-class v45.
--
-- 1. The day's AI spending (ai_call_logs, London day) reaching $15 writes one
--    alert. Nothing is stopped. AssemblyAI is not in ai_call_logs, so not counted.
-- 2. A piece of audio is sent to AssemblyAI 5 times at most, and translated by
--    the retry sweep 5 times at most. Counted here, before the paid call: a job
--    paid for but not saved used to be sent again on every sweep, without end.
--
-- transcribe-class-retry (every 5 minutes) sends the alerts to Telegram.
-- Apply BEFORE deploying the two functions.
-- ════════════════════════════════════════════════════════════════════════════

begin;

alter table public.ai_alerts
  add column if not exists recording_id uuid references public.class_recordings(id) on delete cascade,
  add column if not exists day date;
create unique index if not exists ai_alerts_one_open_recording on public.ai_alerts (kind, recording_id)
  where resolved_at is null and recording_id is not null;
create unique index if not exists ai_alerts_one_a_day on public.ai_alerts (kind, day) where day is not null;

-- ─── 1. The day's spending ──────────────────────────────────────────────────
create or replace function public.daily_ai_alert_usd()
returns numeric language sql immutable as $$ select 15::numeric $$;

create or replace function public.check_daily_ai_spend()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
declare v_day date := (now() at time zone 'Europe/London')::date;
        v_usd numeric; v_calls integer; v_top text;
begin
  if exists (select 1 from ai_alerts where kind = 'daily_spend' and day = v_day) then return null; end if;
  select sum(cost_usd), count(*) into v_usd, v_calls
    from ai_call_logs where created_at >= (v_day::timestamp at time zone 'Europe/London');
  if v_usd >= daily_ai_alert_usd() then
    select function_name || ' $' || round(sum(cost_usd), 2) || ' in ' || count(*) || ' calls' into v_top
      from ai_call_logs where created_at >= (v_day::timestamp at time zone 'Europe/London')
     group by function_name order by sum(cost_usd) desc nulls last limit 1;
    insert into ai_alerts (kind, day, attempts, error_code, error_message)
    values ('daily_spend', v_day, v_calls, 'DAILY_SPEND',
            '$' || round(v_usd, 2) || ' of AI today in ' || v_calls || ' calls. Most of it: ' || v_top)
    on conflict do nothing;
  end if;
  return null;
exception when others then -- never lose the log line because of the alert
  raise warning 'check_daily_ai_spend: %', sqlerrm;
  return null;
end $$;

drop trigger if exists ai_call_logs_daily_spend on public.ai_call_logs;
create trigger ai_call_logs_daily_spend after insert on public.ai_call_logs
  for each row when (new.cost_usd > 0) execute function public.check_daily_ai_spend();

-- ─── 2. Transcription ───────────────────────────────────────────────────────
-- Its own table: the coach's phone can write class_recording_chunks.
create table if not exists public.transcription_tries (
  recording_id uuid not null references public.class_recordings(id) on delete cascade,
  idx          integer not null,
  step         text not null check (step in ('transcribe', 'translate')),
  tries        integer not null default 0,
  last_at      timestamptz not null default now(),
  primary key (recording_id, idx, step)
);
alter table public.transcription_tries enable row level security; -- no policy: server only
revoke all on public.transcription_tries from anon, authenticated;

create or replace function public.max_transcription_tries()
returns integer language sql immutable as $$ select 5 $$;

-- → which try this is (1 to 5), or null: do not make the paid call.
-- The first refusal writes the alert; the later ones say nothing.
create or replace function public.claim_transcription_try(p_recording uuid, p_idx integer, p_step text)
returns integer language plpgsql security definer
set search_path = public, pg_temp as $$
declare v_tries integer; v_error text;
begin
  if p_step = 'transcribe' then
    select error into v_error from class_recording_chunks
     where recording_id = p_recording and idx = p_idx and status = 'uploaded' and assemblyai_job_id is null
     for update;
    if not found then return null; end if; -- another run has it
  end if;

  insert into transcription_tries as t (recording_id, idx, step, tries) values (p_recording, p_idx, p_step, 1)
  on conflict (recording_id, idx, step) do update set tries = t.tries + 1, last_at = now()
    where t.tries <= max_transcription_tries()
  returning t.tries into v_tries;

  if v_tries <= max_transcription_tries() then
    if p_step = 'transcribe' then
      update class_recording_chunks set status = 'transcribing' where recording_id = p_recording and idx = p_idx;
    end if;
    return v_tries;
  end if;

  if p_step = 'transcribe' then -- the lesson goes on with the other pieces
    update class_recording_chunks set status = 'failed',
           error = 'stopped after ' || max_transcription_tries() || ' tries: ' || coalesce(v_error, 'the job was created but not saved')
     where recording_id = p_recording and idx = p_idx;
  end if;
  if v_tries is not null then
    insert into ai_alerts (kind, recording_id, attempts, error_code, error_message)
    values ('transcription_failed', p_recording, max_transcription_tries(),
            case p_step when 'transcribe' then 'TRANSCRIPTION_FAILED' else 'TRANSLATION_FAILED' end,
            left('Audio piece ' || (p_idx + 1) || ': ' || coalesce(v_error, 'the result could not be saved'), 2000))
    on conflict do nothing;
  end if;
  return null;
end $$;

revoke all on function public.check_daily_ai_spend(), public.claim_transcription_try(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.claim_transcription_try(uuid, integer, text) to service_role;

commit;

-- Rollback (deploy the previous two functions first):
-- drop trigger ai_call_logs_daily_spend on public.ai_call_logs;
-- drop function public.check_daily_ai_spend(), public.daily_ai_alert_usd(), public.claim_transcription_try(uuid, integer, text), public.max_transcription_tries();
-- drop table public.transcription_tries;
-- delete from public.ai_alerts where kind <> 'lesson_analysis_failed';
-- alter table public.ai_alerts drop column recording_id, drop column day;
