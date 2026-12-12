-- Competitions: function grants (follow-up to 20261212a, applied 2026-12-12).
-- Postgres grants EXECUTE to PUBLIC on new functions. Take it back: anon
-- calls nothing; authenticated calls the RPCs and the RLS helpers (policies
-- run as the caller); the pause check is server-only (step 2 pipeline).
begin;

revoke execute on function
  public.coaches_student(uuid), public.can_see_competition(uuid), public.can_see_competition_feelings(uuid),
  public.competition_of_category(uuid), public._competition_share_with_partner(uuid, uuid),
  public.competition_add(uuid, text, text, jsonb), public.competition_confirm(uuid), public.competition_delete(uuid),
  public.competition_update(uuid, text, text, jsonb),
  public.competition_save_debrief(uuid, text, int, boolean, boolean, smallint, text, text),
  public.coach_set_prep_days(uuid, int), public.coach_answer_plan(uuid, boolean, uuid[]),
  public.coach_answer_lesson_idea(uuid, text, text, text), public.competition_pause_active(uuid, date),
  public.studio_dashboard_competition_results(uuid)
from public, anon;

revoke execute on function public.competition_pause_active(uuid, date) from authenticated;

grant execute on function
  public.coaches_student(uuid), public.can_see_competition(uuid), public.can_see_competition_feelings(uuid),
  public.competition_of_category(uuid)
to authenticated;

commit;

-- Rollback: grant execute on the functions above to public.
