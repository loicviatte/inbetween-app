-- ════════════════════════════════════════════════════════════════════════════
-- APPLIED to production 2026-12-28. The admin's retry also takes a lesson stuck in 'processing'.
--
-- retry_lesson_analysis (20261228a) only restarted a lesson in 'error'. When the
-- function dies mid-analysis the lesson stays in 'processing' for good: nothing
-- marks it failed, no alert is written, and claim_lesson_analysis refuses it.
-- The dashboard's old button reset such a lesson itself, wiping any AI answer.
--
-- Stuck = in 'processing' for 15 minutes or more since it was claimed
-- (lesson_analysis_runs.last_at). An edge function cannot live that long, so
-- the first analysis is dead and two never run together. No row = claimed
-- before the count existed (20261228a), so long dead.
--
-- Also new: a lesson that cannot be retried is refused with a message. Before,
-- the call reset its count and closed its alert while starting nothing.
--
-- Apply AFTER 20261228a and BEFORE deploying the dashboard that relies on it.
-- ════════════════════════════════════════════════════════════════════════════

begin;

-- Same signature: the grants of 20261228a (authenticated, service_role) stay.
create or replace function public.retry_lesson_analysis(p_class uuid)
returns void language plpgsql security definer
set search_path = public, pg_temp as $$
declare v_status text; v_raw jsonb; v_claimed timestamptz;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role'
     and coalesce(auth.jwt() ->> 'email', '') <> admin_email() then
    raise exception 'admin only' using errcode = '42501';
  end if;

  -- Locked: a second click waits here, then finds the lesson already restarted.
  select status, raw_ai_json into v_status, v_raw from class_inputs where id = p_class for update;
  if not found then
    raise exception 'This lesson no longer exists.';
  end if;
  if v_raw is not null and v_raw <> '{}'::jsonb then
    raise exception 'The AI already answered for this lesson: what failed came after. Repair it by hand.';
  end if;
  if v_status = 'processing' then
    select last_at into v_claimed from lesson_analysis_runs where class_input_id = p_class;
    if v_claimed > now() - interval '15 minutes' then
      raise exception 'This lesson is being analysed right now. Retry only if it is still there 15 minutes after it started.';
    end if;
  elsif v_status is distinct from 'error' then
    raise exception 'This lesson is not in error (status: %): nothing to retry.', v_status;
  end if;

  update ai_alerts set resolved_at = now() where class_input_id = p_class and resolved_at is null;
  delete from lesson_analysis_runs where class_input_id = p_class;
  -- '{}' is what a lesson stopped by hand carries (2026-12-28). This update fires the webhook.
  update class_inputs set status = 'pending', error_message = null, raw_ai_json = null where id = p_class;
end $$;

commit;

-- Rollback: run the retry_lesson_analysis block of 20261228a again.
