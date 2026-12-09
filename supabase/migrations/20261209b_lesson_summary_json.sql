-- The lesson page's structured summary (board DL-ClassDetail): the lesson,
-- themed key points with the coach's quote, what to watch out for, and the
-- next lesson. Written by yoda-extract next to class_summary (which stays: the
-- title, the assistant and the admin dashboard read it). Old lessons have none;
-- the app falls back to class_summary.
alter table public.class_inputs
  add column if not exists summary_json jsonb;
