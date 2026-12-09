import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

// ─── Main handler ─────────────────────────────────────────────────────────────

Deno.serve(async (req: Request) => {
  let body: any
  try {
    body = await req.json()
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid payload' }), { status: 400 })
  }

  // Auth check — verify the JWT is real and matches the claimed student_id.
  // Without this, any caller with any non-empty bearer token could log
  // practice for ANY student, since service-role bypasses RLS below.
  const authHeader = req.headers.get('Authorization')
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 })
  }
  const userClient = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: authHeader } } },
  )
  const { data: userData, error: userErr } = await userClient.auth.getUser()
  if (userErr || !userData?.user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 })
  }
  const callerId = userData.user.id

  const { focus_point_id, duration_minutes, rating, student_id } = body

  if (!focus_point_id || !duration_minutes || !rating || !student_id) {
    return new Response(
      JSON.stringify({ error: 'focus_point_id, duration_minutes, rating, student_id are required' }),
      { status: 400 },
    )
  }

  // Practice logs can only be written for the authenticated student. This
  // mirrors the RLS policy on `practice_logs` (auth.uid() = student_id) so
  // service-role doesn't accidentally bypass the intended boundary.
  if (callerId !== student_id) {
    return new Response(
      JSON.stringify({ error: 'student_id does not match authenticated user' }),
      { status: 403 },
    )
  }

  const validRatings = ['hard', 'struggled', 'okay', 'good', 'great']
  if (!validRatings.includes(rating)) {
    return new Response(
      JSON.stringify({ error: `rating must be one of: ${validRatings.join(', ')}` }),
      { status: 400 },
    )
  }

  // Service role client for all DB operations and invoking yoda-score
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  )

  // 0. The focus point must be the dancer's own (service role skips RLS, so the
  // check is here): a log on someone else's point counted in their cycle and
  // advanced their train count. A locked point (a bonus not earned yet) or a
  // deleted one cannot be practised either.
  const { data: owned, error: ownErr } = await supabase
    .from('focus_points')
    .select('id, user_id, status, is_deleted')
    .eq('id', focus_point_id)
    .maybeSingle()
  if (ownErr) {
    return new Response(JSON.stringify({ error: ownErr.message }), { status: 500 })
  }
  if (!owned || owned.user_id !== student_id) {
    return new Response(JSON.stringify({ error: 'focus point not found for this student' }), { status: 403 })
  }
  if (owned.is_deleted === true || owned.status === 'locked') {
    return new Response(JSON.stringify({ error: 'this focus point cannot be practised' }), { status: 409 })
  }

  // 1. Insert practice log
  const { data: newLog, error: insertError } = await supabase
    .from('practice_logs')
    .insert({ focus_point_id, duration_minutes, rating, student_id })
    .select('id')
    .single()

  if (insertError || !newLog) {
    console.error('[practice-log] Insert error:', insertError?.message)
    return new Response(JSON.stringify({ error: insertError?.message ?? 'Insert failed' }), { status: 500 })
  }

  // 2. Hand the session to yoda-score. A plain fetch with the service key, as
  // in yoda-extract: functions.invoke() stopped getting through yoda-score's
  // service-role check when the injected key changed on 26 September.
  const scoreRes = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/yoda-score`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
    },
    body: JSON.stringify({ event: 'practice_log', student_id, practice_log_id: newLog.id }),
  })

  if (!scoreRes.ok) {
    console.error(`[practice-log] yoda-score ${scoreRes.status}:`, (await scoreRes.text()).slice(0, 300))
    // Non-fatal: the log is inserted, and readiness counts logs directly.
  }

  // 3. Return updated focus point
  const { data: fp, error: fpError } = await supabase
    .from('focus_points')
    .select('id, name, subtitle, tier, status, base_score, practice_count')
    .eq('id', focus_point_id)
    .single()

  if (fpError) {
    return new Response(JSON.stringify({ ok: true, log_id: newLog.id }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  return new Response(JSON.stringify({ ok: true, log_id: newLog.id, focus_point: fp }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
})
