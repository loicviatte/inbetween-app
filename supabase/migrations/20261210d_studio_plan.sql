-- Studio dashboard: the studio's plan (Studio Free / Studio Pro), read by the site.
-- Billing (Stripe) is phase 3; until then the plan is set by hand (admin SQL).
-- SangriStudio Dancing, the demo studio, is on Studio Pro (decided 2026-12-09).

begin;

alter table public.studios
  add column if not exists plan_tier text not null default 'studio_free'
    check (plan_tier in ('studio_free', 'studio_pro')),
  add column if not exists plan_trial_ends_at timestamptz;

-- The public picker still sees only id and name (column grants from 20261210b).

create or replace function public.studio_dashboard_plan(p_studio uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare v jsonb;
begin
  perform public._studio_guard(p_studio);
  select jsonb_build_object(
           'tier', s.plan_tier,
           'trial_ends_at', s.plan_trial_ends_at,
           'trial_days_left', case when s.plan_trial_ends_at > now()
                                   then ceil(extract(epoch from s.plan_trial_ends_at - now()) / 86400)::int end)
    into v from studios s where s.id = p_studio;
  return v;
end;
$function$;
revoke all on function public.studio_dashboard_plan(uuid) from public, anon;
grant execute on function public.studio_dashboard_plan(uuid) to authenticated;

update public.studios set plan_tier = 'studio_pro', plan_trial_ends_at = null
 where id = '4889f2cc-b877-4991-ad2f-55bf00c10059';

commit;
