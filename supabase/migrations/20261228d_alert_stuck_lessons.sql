-- ════════════════════════════════════════════════════════════════════════════
-- PROPOSAL — NOT APPLIED. A lesson stuck in 'processing' tells the admin.
--
-- When yoda-extract dies mid-analysis nothing marks the lesson failed, so no
-- alert was written: it was only visible in the dashboard. Every 5 minutes,
-- a lesson claimed 15 minutes ago or more and still 'processing' gets an alert
-- (same 15 minutes as retry_lesson_analysis, 20261228b). It starts nothing.
--
-- kind 'lesson_analysis_failed', so the dashboard's Retry works on it, and
-- transcribe-class-retry sends it to Telegram: no function to deploy.
-- ════════════════════════════════════════════════════════════════════════════

begin;

create or replace function public.alert_stuck_lessons()
returns integer language plpgsql security definer
set search_path = public, pg_temp as $$
declare v_new integer;
begin
  insert into ai_alerts (class_input_id, attempts, error_code, error_message)
  select c.id, r.runs, 'ANALYSIS_STUCK',
         'The analysis started at ' || to_char(r.last_at at time zone 'Europe/London', 'HH24:MI "on" DD/MM')
         || ' (London) and never finished. '
         || case when c.raw_ai_json is null or c.raw_ai_json = '{}'::jsonb then 'It can be retried.'
                 else 'The AI had already answered: repair it by hand.' end
    from class_inputs c join lesson_analysis_runs r on r.class_input_id = c.id
   where c.status = 'processing' and c.is_deleted is not true
     and r.last_at <= now() - interval '15 minutes'
     -- Once for each analysis: marked as seen, it must not come back 5 minutes later.
     and not exists (select 1 from ai_alerts a where a.class_input_id = c.id and a.created_at > r.last_at)
  on conflict do nothing;
  get diagnostics v_new = row_count;
  return v_new;
end $$;

revoke all on function public.alert_stuck_lessons() from public, anon, authenticated;

select cron.schedule('alert-stuck-lessons', '*/5 * * * *', 'select public.alert_stuck_lessons()');

commit;

-- Rollback:
-- select cron.unschedule('alert-stuck-lessons');
-- drop function public.alert_stuck_lessons();
