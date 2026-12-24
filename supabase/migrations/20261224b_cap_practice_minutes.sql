-- Applied to production 2026-12-24.
-- A forgotten practice timer was saved at 24, 43 and 70 hours. The app now asks
-- "How long did you train?" (src/utils/forgottenSession.js); this is the floor
-- under it, and the only protection for versions that never get that update.
-- Clamped, not rejected: a CHECK would leave an old app stuck on "Could not save".
create or replace function public.cap_practice_minutes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.duration_minutes > 180 then
    new.duration_minutes := 180;
    if new.started_at is not null then
      new.completed_at := new.started_at + interval '180 minutes';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists cap_practice_minutes on public.practice_logs;
create trigger cap_practice_minutes before insert or update of duration_minutes on public.practice_logs
  for each row execute function public.cap_practice_minutes();

drop trigger if exists cap_practice_minutes on public.couple_practice_logs;
create trigger cap_practice_minutes before insert or update of duration_minutes on public.couple_practice_logs
  for each row execute function public.cap_practice_minutes();
