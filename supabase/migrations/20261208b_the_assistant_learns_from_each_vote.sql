-- 👍 / 👎 on the app assistant's answers. Each vote keeps what was asked and
-- what was answered, so:
--   · the person's own assistant reads their recent votes back and adapts
--     (what they liked, what they didn't) — each dancer shapes theirs;
--   · the admin dashboard lists them to spot bad answers and fix the prompt.
-- One row per answer (message_id from the app); voting again updates it,
-- withdrawing the vote deletes it.

create table if not exists public.assistant_feedback (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  message_id  text not null,
  role        text not null check (role in ('student', 'coach')),
  rating      text not null check (rating in ('up', 'down')),
  question    text,
  answer      text not null,
  focus_point_id uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, message_id)
);

create index if not exists assistant_feedback_user_recent
  on public.assistant_feedback (user_id, updated_at desc);

alter table public.assistant_feedback enable row level security;

-- The person: their own votes only.
drop policy if exists assistant_feedback_own on public.assistant_feedback;
create policy assistant_feedback_own on public.assistant_feedback
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- The admin: reads everyone's (the dashboard).
drop policy if exists assistant_feedback_admin_read on public.assistant_feedback;
create policy assistant_feedback_admin_read on public.assistant_feedback
  for select to authenticated
  using ((auth.jwt() ->> 'email') = public.admin_email());

grant select, insert, update, delete on public.assistant_feedback to authenticated;
