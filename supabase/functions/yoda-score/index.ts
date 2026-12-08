import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  type FocusPoint,
  type Tier,
  STARTING_SCORES,
  TRAIN_TARGET_BY_TIER,
  MERGE_NOTIFY_STUDENT_DAYS,
  RECONCILE_TIER_RANK,
  applyMerge,
  applyPracticeLog,
  autoResolveCarryover,
  focusInCategory,
  dbRowToFocusPoint,
  focusPointToDbUpdate,
} from '../_shared/yoda-score.ts'
import { normalizeFocusName } from '../_shared/normalize.ts'
import { sendTelegramMessage, escapeHtml } from '../_shared/telegram.ts'

// Base URL of the admin dashboard, for deep links in queue notifications.
const ADMIN_DASHBOARD_URL =
  Deno.env.get('ADMIN_DASHBOARD_URL') ?? 'https://inbetween-admin.vercel.app'

// Fire a real-time Telegram alert when a freshly-scored class lands in the
// admin review queue (coach-recorded + not auto-approved). Best-effort —
// never throws into the scoring flow.
async function notifyQueueIfNeeded(
  supabase: any,
  classInputId: string,
  wasAlreadyScored: boolean,
): Promise<void> {
  if (wasAlreadyScored) return
  try {
    const { data: ci } = await supabase
      .from('class_inputs')
      .select('id, title, lesson_type, admin_approved_at, admin_rejected_at, user_id, users!class_inputs_user_id_fkey(name, role)')
      .eq('id', classInputId)
      .single()
    if (!ci) return
    if (ci.admin_approved_at || ci.admin_rejected_at) return
    const coach = Array.isArray(ci.users) ? ci.users[0] : ci.users
    if (coach?.role && coach.role !== 'coach') return

    const coachName = escapeHtml(coach?.name ?? 'Unknown coach')
    const title = escapeHtml(ci.title ?? '(untitled class)')
    const lessonType = escapeHtml(ci.lesson_type ?? 'private')
    const link = `${ADMIN_DASHBOARD_URL}/class/${ci.id}`
    const text =
      `🎓 <b>New class to review</b>\n` +
      `${title}\n` +
      `Coach: ${coachName} · ${lessonType}\n` +
      `<a href="${link}">Open in admin queue →</a>`
    await sendTelegramMessage(text)
    console.log(`[yoda-score] Queue notification sent for class ${classInputId}`)
  } catch (err) {
    console.warn('[yoda-score] notifyQueueIfNeeded failed:', err instanceof Error ? err.message : err)
  }
}

// ─── Deno / Supabase Edge Runtime globals ────────────────────────────────────

declare global {
  const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void }
}

// ─── The five categories, and nothing else ───────────────────────────────
// A focus point's category is a fixed list — it drives the student's readiness
// per category and is named as such in the product's terms. The model is asked
// to pick one (yoda-extract's prompt lists them), but what it answers is a
// string, and a string is not a promise: "Technique", "technicality " or a
// category it invented would all arrive here. The database refuses them
// (focus_points_category_check) — which, without this, means the whole focus
// point fails to insert over a word. Anything off the list becomes no category
// at all, which the app already renders (plenty of older rows have none).
const FOCUS_CATEGORIES = ['Stability', 'Technicality', 'Strength', 'Creativity', 'Musicality'] as const

function focusCategory(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const needle = raw.trim().toLowerCase()
  return FOCUS_CATEGORIES.find((c) => c.toLowerCase() === needle) ?? null
}

// Constant-time-ish string compare (avoids leaking the service-role key via
// early-exit timing). Length is allowed to leak; the secret is high-entropy.
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

// ─── Main handler ─────────────────────────────────────────────────────────────

Deno.serve(async (req: Request) => {
  // verify_jwt is false for this function (it must accept the service-role key
  // from server-to-server callers), so the Supabase gateway does NOT validate
  // the token — we MUST do it here. A bare presence check would let anyone POST
  // `Authorization: Bearer x` and trigger service-role cross-user writes.
  const authHeader = req.headers.get('Authorization')
  const token = authHeader?.replace(/^Bearer\s+/i, '').trim()
  if (!token) {
    return new Response(JSON.stringify({ error: 'Missing authorization header' }), { status: 401 })
  }

  let payload: any
  try {
    payload = await req.json()
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid payload' }), { status: 400 })
  }

  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  // Always use service role for DB operations — yoda-score touches multiple users' data
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    serviceRoleKey,
  )

  // Authorize the caller. Server-to-server callers (practice-log, DB triggers)
  // present the service-role key and may drive any event. Client callers
  // (algorithm.js applyPracticeLog) present a real user JWT and may ONLY drive
  // their own 'practice_log' event — the cross-user 'class_input' re-scoring
  // path is service-role only.
  const isServiceRole = safeEqual(token, serviceRoleKey)
  if (!isServiceRole) {
    const { data: { user }, error: authErr } = await supabase.auth.getUser(token)
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 })
    }
    if (payload.event !== 'practice_log') {
      return new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 })
    }
    // A client may only score its own practice (or, for a parent, their child's).
    const { data: log } = await supabase
      .from('practice_logs')
      .select('student_id')
      .eq('id', payload.practice_log_id)
      .maybeSingle()
    if (!log) {
      return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 })
    }
    if (log.student_id !== user.id) {
      const { data: guardian } = await supabase
        .from('guardians')
        .select('child_id')
        .eq('guardian_id', user.id)
        .eq('child_id', log.student_id)
        .maybeSingle()
      if (!guardian) {
        return new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 })
      }
    }
  }

  try {
    if (payload.event === 'class_input') {
      await processClassInput(supabase, payload)
    } else if (payload.event === 'practice_log') {
      await processPracticeLog(supabase, payload)
    } else {
      return new Response(JSON.stringify({ error: 'Unknown event' }), { status: 400 })
    }
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[yoda-score] Error:', msg)
    return new Response(JSON.stringify({ error: msg }), { status: 500 })
  }
})

// ─── Focus Point auto-publish ─────────────────────────────────────────────────

async function publishExpiredFocusPoints(supabase: any): Promise<void> {
  const now = new Date().toISOString()
  const { data: expired } = await supabase
    .from('focus_points')
    .select('id, user_id, group_fp, source_class_input_id, class_input_id')
    .eq('status', 'pending_coach')
    .lte('coach_review_deadline', now)

  if (!expired || expired.length === 0) return

  // No admin check here any more: a deadline exists only once the class has
  // opened to the coach (migration 20260926b), so anything expired is by
  // definition past both gates. A class the admin rejected never opens and its
  // focus points carry no deadline, so they can never be picked up.
  const eligible = expired as any[]

  // Group FPs publish only if the student explicitly confirmed attendance
  // (attendance_responses.attended = true). Pending or missing responses
  // count as "not attended" → soft-delete. Source of truth is
  // attendance_responses, NOT class_input_students.attendance.
  const groupEligible = eligible.filter((fp: any) => fp.group_fp && fp.source_class_input_id)
  const groupClassIds = [...new Set(groupEligible.map((fp: any) => fp.source_class_input_id as string))]
  const groupStudentIds = [...new Set(groupEligible.map((fp: any) => fp.user_id as string))]
  const attendedKeys = new Set<string>()
  if (groupClassIds.length > 0 && groupStudentIds.length > 0) {
    const { data: attendedRows } = await supabase
      .from('attendance_responses')
      .select('class_input_id, student_id')
      .in('class_input_id', groupClassIds)
      .in('student_id', groupStudentIds)
      .eq('attended', true)
    for (const r of (attendedRows ?? []) as any[]) {
      attendedKeys.add(`${r.class_input_id}:${r.student_id}`)
    }
  }

  const publishedStudentIds = new Set<string>()
  for (const fp of eligible) {
    const isGroup = !!(fp.group_fp && fp.source_class_input_id)
    const attended = !isGroup || attendedKeys.has(`${fp.source_class_input_id}:${fp.user_id}`)
    if (!attended) {
      await supabase.from('focus_points').update({ is_deleted: true, status: 'past', coach_review_deadline: null }).eq('id', fp.id)
    } else {
      await supabase.from('focus_points').update({ status: 'active', coach_review_deadline: null }).eq('id', fp.id)
      if (!isGroup) publishedStudentIds.add(fp.user_id)
    }
  }
  if (eligible.length > 0) {
    console.log(`[yoda-score] Auto-published ${eligible.length} expired pending_coach FPs (${expired.length - eligible.length} gated by admin)`)
  }

  // #autoResolve: any student a just-published focus left over 3 active private
  // focuses (because a "not yet" carry-over was never reconciled) is resolved in
  // favour of the carry-over now that the 18h window has closed.
  for (const sid of publishedStudentIds) {
    const dropped = await autoResolveCarryover(supabase, sid)
    if (dropped > 0) console.log(`[yoda-score] 18h auto-resolved carry-over for ${sid}: dropped ${dropped}`)
  }

  // Couple focus points — same 18h auto-publish (no per-dancer attendance).
  const { data: expiredCouple } = await supabase
    .from('couple_focus_points')
    .select('id')
    .eq('status', 'pending_coach')
    .lte('coach_review_deadline', now)
  for (const cfp of expiredCouple ?? []) {
    await supabase.from('couple_focus_points')
      .update({ status: 'active', coach_review_deadline: null })
      .eq('id', cfp.id)
  }
  if ((expiredCouple ?? []).length > 0) {
    console.log(`[yoda-score] Auto-published ${expiredCouple!.length} expired pending_coach couple FPs`)
  }
}

// ─── Empty-class plan guard ───────────────────────────────────────────────────
// The end-of-class debrief default-retires the previous private class's carry-over
// (StartClassScreen "default-retire") the moment the coach taps Done — BEFORE this
// class is transcribed/scored — on the assumption this class produces replacements.
// A test / content-less lesson breaks that assumption: it yields 0 focus points, so
// the student is left with 0 active private focuses and an empty Train (readiness
// anchors only on private FPs). This restores the carry-over the debrief retired so
// the invariant "a student is never at 0 private FPs (unless brand-new)" holds.
async function restorePlanIfClassEmpty(
  supabase: any,
  studentId: string,
  classInputId: string,
): Promise<void> {
  // Did THIS class create/re-anchor any (non-past) focus for the student? If so it
  // had real content — the debrief's retire stands, nothing to heal.
  const { data: produced } = await supabase
    .from('focus_points')
    .select('id')
    .eq('user_id', studentId)
    .eq('is_other', false)
    .eq('is_deleted', false)
    .neq('status', 'past')
    .or(`class_input_id.eq.${classInputId},source_class_input_id.eq.${classInputId}`)
    .limit(1)
  if (produced && produced.length > 0) return

  // Does the student still have a private readiness plan? If readiness resolves,
  // an earlier real class's focuses are still active — don't resurrect a stale set.
  const { data: readiness } = await supabase.rpc('get_lesson_readiness', {
    p_user: studentId,
    p_category: null,
  })
  if (readiness && Array.isArray(readiness.focuses) && readiness.focuses.length > 0) return

  // Find the most recent PRIOR private class that carries this student's focuses —
  // its non-held focuses are exactly what this class's debrief just retired.
  const { data: fpClasses } = await supabase
    .from('focus_points')
    .select('class_input_id')
    .eq('user_id', studentId)
    .eq('is_other', false)
    .eq('is_deleted', false)
    .not('class_input_id', 'is', null)
  const priorIds = [
    ...new Set(
      (fpClasses ?? [])
        .map((r: any) => r.class_input_id as string)
        .filter((id: string) => id && id !== classInputId),
    ),
  ]
  if (priorIds.length === 0) return // brand-new student — 0 private FPs is legitimate

  const { data: priorClasses } = await supabase
    .from('class_inputs')
    .select('id')
    .in('id', priorIds)
    .or('lesson_type.eq.private,lesson_type.eq.couple,lesson_type.is.null')
    .not('is_deleted', 'is', true)
    .order('created_at', { ascending: false })
    .limit(1)
  const prior = priorClasses?.[0]
  if (!prior) return

  // Re-activate that class's retired, non-held solo focuses.
  const { error: restoreErr } = await supabase
    .from('focus_points')
    .update({ status: 'active' })
    .eq('user_id', studentId)
    .eq('class_input_id', prior.id)
    .eq('status', 'past')
    .eq('is_held', false)
    .eq('is_other', false)
    .eq('is_deleted', false)
    .or('group_fp.is.null,group_fp.eq.false')
  if (restoreErr) {
    console.error(`[yoda-score] Empty-class plan restore failed for ${studentId}:`, restoreErr.message)
  } else {
    console.log(`[yoda-score] Empty class ${classInputId} produced 0 FPs for ${studentId}; restored carry-over from prior private ${prior.id} (debrief default-retire had emptied the plan)`)
  }
}

// ─── class_input event ────────────────────────────────────────────────────────

async function processClassInput(supabase: any, payload: any): Promise<void> {
  const { class_input_id } = payload
  // Repair mode: write the couple's shared focus points and nothing else. The
  // per-dancer focus points of a class already scored are correct and must not
  // be scored a second time — re-running the student pass would merge or
  // duplicate them. Used after yoda-extract's couple_shared_only pass fills in
  // a shared plan that the first extraction missed.
  const sharedOnly = payload.couple_shared_only === true

  // Auto-publish expired pending_coach FPs before processing new ones
  await publishExpiredFocusPoints(supabase)

  // 1. Load class input (also fetch dance to determine coach category)
  const { data: classInput, error: ciError } = await supabase
    .from('class_inputs')
    .select('id, user_id, raw_ai_json, status, dance, lesson_type, couple_id, student_id, coach_released_at')
    .eq('id', class_input_id)
    .single()

  if (ciError || !classInput?.raw_ai_json) {
    throw new Error(`[yoda-score] Cannot load class_input ${class_input_id}: ${ciError?.message}`)
  }

  const aiData = classInput.raw_ai_json as any
  const now = new Date()
  // Is this class already open to its coach? Most are not at this point — the
  // admin has not looked yet, and public.release_class_to_coach will tell him
  // when they open. But a class the database approves at insert (the test
  // account, and every class a student logs themselves) is open before it is
  // even scored, and for those the coach is told here, as he always was.
  const classOpen = !!classInput.coach_released_at
  // Only the first transition into 'scored' should notify the review queue.
  const wasAlreadyScored = classInput.status === 'scored'

  // 2. Process each student
  const classDance: string[] = classInput.dance ?? []
  const isGroupClass = classInput.lesson_type === 'public' || classInput.lesson_type === 'group'

  // A couple with a GUEST partner (no account yet): the guest's own points and
  // the couple's shared points are kept straight away — active, no coach
  // review, no notification — out of everyone's sight until the guest joins
  // (RLS: focus_points keys on user_id, couple points on can_see_couple_points).
  // The coach validates only the app dancer's own points, as for any couple.
  let coupleGuestId: string | null = null
  if (classInput.lesson_type === 'couple' && classInput.couple_id) {
    const { data: cpl } = await supabase
      .from('couples')
      .select('guest_id')
      .eq('id', classInput.couple_id)
      .maybeSingle()
    coupleGuestId = cpl?.guest_id ?? null
  }

  // A group class makes two focus points, the same two for everyone (2b below),
  // and nothing else. The per-student pass is skipped there entirely — not just
  // its creations, its merges too. It used to hand the students the AI happened
  // to name their own copies of the same material in different words, and to
  // notify the coach the STUDENT is linked to rather than the one who taught
  // the class (Tanya's Latin group class notified Esther's ballroom coach).
  // Private and couple classes keep it: individual work is what they are for.
  if (!isGroupClass && !sharedOnly) {
    for (const studentJson of aiData.students ?? []) {
      const studentId: string = studentJson.student_id
      if (!studentId) continue

      // "guest:<uuid>" — the couple's guest partner (see yoda-extract).
      if (isGuestStudentId(studentId)) {
        const guestId = studentId.slice(GUEST_PREFIX.length)
        if (!coupleGuestId || guestId !== coupleGuestId) {
          console.warn(`[yoda-score] Skipping ${studentId}: not this class's guest partner`)
          continue
        }
        await processGuestFocusPoints(supabase, guestId, studentJson, class_input_id, classDance, now, classInput.user_id)
        continue
      }

      await processStudentFocusPoints(supabase, studentId, studentJson, class_input_id, classDance, now, isGroupClass, classOpen)
    }
  }

  // 2a. Empty-class guard (private only): the end-of-class debrief default-retires
  // the previous class's carry-over BEFORE this class is scored, betting this class
  // produces replacements. If this class yielded ZERO focus points for the student
  // (a test / content-less lesson), that bet fails and the student is left with 0
  // active private focuses — which must never happen. Restore the retired carry-over.
  if (!isGroupClass && !sharedOnly && classInput.lesson_type !== 'couple') {
    const privateStudentIds = [
      ...new Set(
        [classInput.student_id, ...(aiData.students ?? []).map((s: any) => s.student_id)]
          .filter((x: string | null): x is string => !!x && !isGuestStudentId(x)),
      ),
    ]
    for (const studentId of privateStudentIds) {
      await restorePlanIfClassEmpty(supabase, studentId, class_input_id)
    }
  }

  // 2b. Process shared_focus_points (group-wide drills) — insert one row per student
  // linked by shared_group_id so the coach can aggregate across students.
  const sharedFps = aiData.shared_focus_points ?? []
  if (isGroupClass && !sharedOnly && sharedFps.length > 0) {
    // Shared focus points are CLASS-WIDE → give them to every attendee (the
    // class_input_students roster), not just the students the AI happened to
    // return. The AI omits students it had nothing individual to say about, so
    // keying off aiData.students silently dropped shared FPs for quiet
    // attendees. Fall back to the AI's list only if the roster is empty.
    const { data: rosterRows } = await supabase
      .from('class_input_students')
      .select('student_id')
      .eq('class_input_id', class_input_id)
    let studentIds: string[] = [
      ...new Set((rosterRows ?? []).map((r: any) => r.student_id).filter((x: string) => !!x)),
    ]
    if (studentIds.length === 0) {
      studentIds = (aiData.students ?? []).map((s: any) => s.student_id).filter((x: string) => !!x && !isGuestStudentId(x))
    }
    // Group classes surface at most 2 shared focus points.
    for (const sfp of sharedFps.slice(0, 2)) {
      const sharedGroupId = crypto.randomUUID()
      const tier = (sfp.tier ?? 'supporting') as Tier
      const sharedDance = (sfp.dance && sfp.dance.length > 0) ? sfp.dance : classDance
      const rows = studentIds.map((sid) => ({
        user_id: sid,
        name: sfp.title,
        normalized_name: normalizeFocusName(sfp.title),
        subtitle: sfp.subtitle ?? null,
        context: sfp.context ?? null,
        dance: sharedDance,
        drill: sfp.drill ?? null,
        tier,
        category: focusCategory(sfp.category),
        base_score: STARTING_SCORES[tier],
        train_target: TRAIN_TARGET_BY_TIER[tier],
        mention_count: sfp.mention_count ?? 0,
        explicit_priority: sfp.explicit_priority ?? false,
        first_timestamp: sfp.timestamp ?? null,
        last_mentioned_at: now.toISOString(),
        class_input_id: class_input_id,
        source_class_input_id: class_input_id,
        status: 'pending_coach',
        // No deadline yet: the 18 hour window starts when the class opens to the
        // coach (the admin's approval, or four hours) — public.release_class_to_coach.
        coach_review_deadline: null,
        group_fp: true,
        shared_group_id: sharedGroupId,
        count: 0,
        is_archived: false,
        is_deleted: false,
        is_other: false,
      }))
      const { error: sharedErr } = await supabase.from('focus_points').insert(rows)
      if (sharedErr) {
        console.error(`[yoda-score] shared_focus_points insert error:`, sharedErr.message)
      } else {
        console.log(`[yoda-score] Created shared focus point ${sfp.title} (group ${sharedGroupId}) for ${studentIds.length} students`)
      }
    }
  }

  // 2c. Couple lesson — shared_focus_points belong to the COUPLE (one row in
  // couple_focus_points, keyed by couple_id). Per-dancer focus_points were
  // already inserted above via processStudentFocusPoints (solo, unchanged).
  const isCoupleClass = classInput.lesson_type === 'couple'
  if (isCoupleClass && classInput.couple_id && sharedFps.length > 0) {
    let coupleCreated = 0
    for (const sfp of sharedFps) {
      const tier = (sfp.tier ?? 'supporting') as Tier
      const sharedDance = (sfp.dance && sfp.dance.length > 0) ? sfp.dance : classDance
      const norm = normalizeFocusName(sfp.title)

      // Dedup: if the couple already has a focus with this name (any non-past
      // status), re-anchor + bump it instead of creating a duplicate row.
      const { data: dup } = await supabase
        .from('couple_focus_points')
        .select('id, mention_count')
        .eq('couple_id', classInput.couple_id)
        .eq('normalized_name', norm)
        .eq('is_other', false)
        .neq('status', 'past')
        .limit(1)
        .maybeSingle()
      if (dup) {
        await supabase.from('couple_focus_points').update({
          last_mentioned_at: now.toISOString(),
          class_input_id: class_input_id,
          mention_count: (dup.mention_count || 0) + (sfp.mention_count ?? 1),
          lessons_since_mentioned: 0,
        }).eq('id', dup.id)
        console.log(`[yoda-score] Merged duplicate couple FP "${sfp.title}" into ${dup.id}`)
        continue
      }

      const { error: cErr } = await supabase.from('couple_focus_points').insert({
        couple_id: classInput.couple_id,
        name: sfp.title,
        normalized_name: norm,
        subtitle: sfp.subtitle ?? null,
        context: sfp.context ?? null,
        dance: sharedDance,
        drill: sfp.drill ?? null,
        tier,
        category: focusCategory(sfp.category),
        base_score: STARTING_SCORES[tier],
        train_target: TRAIN_TARGET_BY_TIER[tier],
        mention_count: sfp.mention_count ?? 0,
        explicit_priority: sfp.explicit_priority ?? false,
        first_timestamp: sfp.timestamp ?? null,
        last_mentioned_at: now.toISOString(),
        class_input_id: class_input_id,
        source_class_input_id: class_input_id,
        // Couple FP go through coach review like solo: pending_coach until the
        // couple-coach approves (or the 18h deadline auto-publishes them).
        // A guest couple's are kept as they come: active, nobody reviews them
        // and nobody sees them until the guest joins (can_see_couple_points).
        status: coupleGuestId ? 'active' : 'pending_coach',
        // No deadline yet: the 18 hour window starts when the class opens to the
        // coach (the admin's approval, or four hours) — public.release_class_to_coach.
        coach_review_deadline: null,
        is_deleted: false,
        is_other: false,
      })
      if (cErr) {
        console.error(`[yoda-score] couple_focus_points insert error:`, cErr.message)
      } else {
        coupleCreated++
        console.log(`[yoda-score] Created couple focus point ${sfp.title} for couple ${classInput.couple_id}`)
      }
    }
    if (coupleCreated > 0 && coupleGuestId) {
      // Kept for the pair until the guest joins: nothing to review, nobody told.
      console.log(`[yoda-score] ${coupleCreated} couple focus point(s) kept for guest couple ${classInput.couple_id}`)
    } else if (coupleCreated > 0 && !classOpen) {
      // The couple's coaches hear about it when the class opens — see
      // public.release_class_to_coach. Telling them now is what used to put a
      // coach ahead of the admin.
      console.log(`[yoda-score] ${coupleCreated} couple focus point(s) waiting for the class to open`)
    } else if (coupleCreated > 0) {
      const { data: cpl } = await supabase
        .from('couples')
        .select('latin_couple_coach_id, ballroom_couple_coach_id')
        .eq('id', classInput.couple_id)
        .maybeSingle()
      const coachIds = [...new Set([cpl?.latin_couple_coach_id, cpl?.ballroom_couple_coach_id].filter(Boolean))]
      for (const cid of coachIds) {
        await supabase.from('notifications').insert({
          user_id: cid,
          type: 'focus_points_added',
          title: 'New couple focus points',
          body: `${coupleCreated} new couple focus point${coupleCreated > 1 ? 's' : ''}. Review before they publish.`,
          data: { couple_id: classInput.couple_id, class_input_id: class_input_id },
        })
      }
      console.log(`[yoda-score] Notified ${coachIds.length} couple coach(es) of ${coupleCreated} new couple FPs`)
    }
  }

  if (sharedOnly) {
    console.log(`[yoda-score] ✓ Couple shared focus points only for ${class_input_id} — nothing else touched`)
    return
  }

  // 3. Check merge_requests older than MERGE_NOTIFY_STUDENT_DAYS → escalate to student
  const cutoff = new Date(now.getTime() - MERGE_NOTIFY_STUDENT_DAYS * 24 * 60 * 60 * 1000)
  const { data: staleMerges } = await supabase
    .from('merge_requests')
    .select('id, student_id, focus_a, focus_b')
    .eq('status', 'pending_coach')
    .lt('created_at', cutoff.toISOString())

  for (const merge of staleMerges ?? []) {
    await supabase
      .from('merge_requests')
      .update({ status: 'pending_student' })
      .eq('id', merge.id)

    await supabase.from('notifications').insert({
      user_id: merge.student_id,
      type: 'merge_request_student',
      title: 'Focus point to review',
      body: 'Two of your focus points may be the same — tap to decide.',
      data: { merge_request_id: merge.id, focus_a: merge.focus_a, focus_b: merge.focus_b },
    })
    console.log(`[yoda-score] Escalated merge_request ${merge.id} to student`)
  }

  // 4. Mark class input as scored
  await supabase
    .from('class_inputs')
    .update({ status: 'scored' })
    .eq('id', class_input_id)

  console.log(`[yoda-score] ✓ Scored class_input ${class_input_id}`)

  // 5. Real-time queue alert: coach-recorded class still needing admin review.
  await notifyQueueIfNeeded(supabase, class_input_id, wasAlreadyScored)
}

const LATIN_DANCES_TS = ['Cha Cha', 'Samba', 'Rumba', 'Paso Doble', 'Jive']

// Marker dances used when a focus point would otherwise be inserted with an
// empty dance list. Stored as a single-element array so it pills cleanly and
// so categoryFromDances() routes it into the right Latin/Ballroom ranking.
const LATIN_FALLBACK = ['Cha Cha']
const BALLROOM_FALLBACK = ['Waltz']

function fallbackDanceForCoachStyle(danceStyle: string | null | undefined): string[] {
  const ds = (danceStyle ?? '').toLowerCase()
  if (ds === 'latin') return LATIN_FALLBACK
  if (ds === 'ballroom' || ds === 'standard') return BALLROOM_FALLBACK
  return []
}

function coachIdFromRow(row: any, classDance: string[]): string | null {
  const isLatin = classDance.some(d => LATIN_DANCES_TS.includes(d))
  return isLatin ? (row?.latin_coach_id ?? null) : (row?.ballroom_coach_id ?? null)
}

// ─── A couple's guest partner (no account yet) ────────────────────────────────

const GUEST_PREFIX = 'guest:'
function isGuestStudentId(v: unknown): v is string {
  return typeof v === 'string' && v.startsWith(GUEST_PREFIX)
}

/**
 * The guest's own focus points from a couple lesson: kept for them straight
 * away (user_id null, guest_id set, active), with no coach review, no merge
 * against anyone's plan, no notification, no decisions log, no readiness or
 * reconcile — claim_guest_invite hands them over when the guest signs up.
 */
async function processGuestFocusPoints(
  supabase: any,
  guestId: string,
  studentJson: any,
  classInputId: string,
  classDance: string[],
  now: Date,
  classCoachId: string | null,
): Promise<void> {
  let defaultDance: string[] = classDance
  if (defaultDance.length === 0 && classCoachId) {
    const { data: coachRow } = await supabase
      .from('users')
      .select('dance_style')
      .eq('id', classCoachId)
      .maybeSingle()
    defaultDance = fallbackDanceForCoachStyle(coachRow?.dance_style)
  }

  const rows = (studentJson.focus_points ?? []).map((fpJson: any) => {
    const tier = (fpJson.tier ?? 'supporting') as Tier
    return {
      user_id: null,
      guest_id: guestId,
      name: fpJson.title,
      normalized_name: normalizeFocusName(fpJson.title),
      subtitle: fpJson.subtitle ?? null,
      context: fpJson.context ?? null,
      dance: (fpJson.dance && fpJson.dance.length > 0) ? fpJson.dance : defaultDance,
      drill: fpJson.drill ?? null,
      tier,
      category: focusCategory(fpJson.category),
      base_score: STARTING_SCORES[tier],
      train_target: TRAIN_TARGET_BY_TIER[tier],
      mention_count: fpJson.mention_count ?? 0,
      explicit_priority: fpJson.explicit_priority ?? false,
      first_timestamp: fpJson.timestamp ?? null,
      last_mentioned_at: now.toISOString(),
      class_input_id: classInputId,
      source_class_input_id: classInputId,
      status: 'active',
      coach_review_deadline: null,
      group_fp: false,
      count: 0,
      is_archived: false,
      is_deleted: false,
      is_other: false,
    }
  })
  const otherRows = (studentJson.other_focus_points ?? []).map((ofp: any) => ({
    user_id: null,
    guest_id: guestId,
    name: ofp.title,
    normalized_name: normalizeFocusName(ofp.title),
    dance: (ofp.dance && ofp.dance.length > 0) ? ofp.dance : defaultDance,
    first_timestamp: ofp.timestamp ?? null,
    tier: 'supporting' as Tier,
    base_score: 5,
    class_input_id: classInputId,
    status: 'past',
    is_other: true,
    count: 0,
    is_archived: false,
    is_deleted: false,
    last_mentioned_at: now.toISOString(),
  }))

  if (rows.length > 0) {
    const { error } = await supabase.from('focus_points').insert(rows)
    if (error) console.error(`[yoda-score] guest focus_points insert error (${guestId}):`, error.message)
    else console.log(`[yoda-score] Kept ${rows.length} focus point(s) for guest ${guestId}`)
  }
  if (otherRows.length > 0) {
    const { error } = await supabase.from('focus_points').insert(otherRows)
    if (error) console.error(`[yoda-score] guest other_focus_points insert error (${guestId}):`, error.message)
  }
}

async function processStudentFocusPoints(
  supabase: any,
  studentId: string,
  studentJson: any,
  classInputId: string,
  classDance: string[],
  now: Date,
  isGroupClass: boolean = false,
  // True when the class was already open to its coach before it was scored —
  // the database approves some classes at insert. Then, and only then, the
  // coach is told here rather than by public.release_class_to_coach.
  classOpen: boolean = false,
): Promise<void> {
  // Get the coach linked to the class's dance category
  const { data: studentRow } = await supabase
    .from('users')
    .select('latin_coach_id, ballroom_coach_id, name')
    .eq('id', studentId)
    .single()
  const coachId: string | null = coachIdFromRow(studentRow, classDance)
  const studentName: string = studentRow?.name ?? 'your student'

  // Resolve default dance new FPs will inherit when neither the AI nor the
  // class supplies one. Falls back to the reviewing coach's dance_style.
  let defaultDance: string[] = classDance
  if (defaultDance.length === 0 && coachId) {
    const { data: coachRow } = await supabase
      .from('users')
      .select('dance_style')
      .eq('id', coachId)
      .single()
    defaultDance = fallbackDanceForCoachStyle(coachRow?.dance_style)
  }

  // Load all non-past, non-other focus points for this student
  const { data: rows, error } = await supabase
    .from('focus_points')
    .select('*')
    .eq('user_id', studentId)
    .neq('status', 'past')
    .eq('is_other', false)

  if (error) {
    console.error(`[yoda-score] Cannot load focus_points for ${studentId}:`, error.message)
    return
  }

  const existingFPs: FocusPoint[] = (rows ?? []).map(dbRowToFocusPoint)
  const mentionedFPIds = new Set<string>()
  const decisions: any[] = []

  // a. Process each focus point from AI JSON
  for (const fpJson of studentJson.focus_points ?? []) {
    const tier = (fpJson.tier ?? 'supporting') as Tier

    if (fpJson.merge_action === 'auto_merge' && fpJson.existing_focus_point_id) {
      // Auto-merge: update existing focus point
      const existing = existingFPs.find(f => f.id === fpJson.existing_focus_point_id)
      if (existing) {
        const existingRow = rows?.find(r => r.id === existing.id)
        const updated = applyMerge(existing)
        // Re-anchor class_input_id to the class that just re-addressed this
        // focus so the readiness card sees it as belonging to the current
        // private. source_class_input_id preserves the original creation
        // class (initialised on first auto-merge for legacy rows where it
        // was never set).
        const preservedSource =
          existingRow?.source_class_input_id ?? existingRow?.class_input_id ?? classInputId
        await supabase
          .from('focus_points')
          .update({
            ...focusPointToDbUpdate(updated),
            last_mentioned_at: now.toISOString(),
            merge_action: 'auto_merge',
            source_class_input_id: preservedSource,
            class_input_id: classInputId,
          })
          .eq('id', existing.id)
        mentionedFPIds.add(existing.id)
        decisions.push({
          action: 'auto_merge',
          fp_name: fpJson.title,
          existing_fp_name: existing.name,
          existing_fp_id: existing.id,
          reasoning: `AI extraction confirmed identical root cause with '${existing.name}'. Merged automatically.`,
        })
        console.log(`[yoda-score] Auto-merged FP ${existing.id} for student ${studentId}`)
      }
    } else if (fpJson.merge_action === 'notify_coach' && fpJson.existing_focus_point_id) {
      // Create merge request and notify coach
      const existing = existingFPs.find(f => f.id === fpJson.existing_focus_point_id)
      if (existing) {
        // Create the new focus point first (as a merge candidate)
        const { data: newFP } = await supabase
          .from('focus_points')
          .insert({
            user_id: studentId,
            name: fpJson.title,
            normalized_name: normalizeFocusName(fpJson.title),
            subtitle: fpJson.subtitle ?? null,
            context: fpJson.context ?? null,
            dance: (fpJson.dance && fpJson.dance.length > 0) ? fpJson.dance : defaultDance,
            drill: fpJson.drill ?? null,
            tier,
            category: focusCategory(fpJson.category),
            base_score: STARTING_SCORES[tier],
        train_target: TRAIN_TARGET_BY_TIER[tier],
            mention_count: fpJson.mention_count ?? 0,
            explicit_priority: fpJson.explicit_priority ?? false,
            first_timestamp: fpJson.timestamp ?? null,
            last_mentioned_at: now.toISOString(),
            class_input_id: classInputId,
            source_class_input_id: classInputId,
            status: 'pending_coach',
            // No deadline yet: the 18 hour window starts when the class opens to the
        // coach (the admin's approval, or four hours) — public.release_class_to_coach.
        coach_review_deadline: null,
            count: 0,
            is_archived: false,
            is_deleted: false,
            is_other: false,
            merge_status: 'pending_coach',
            merge_candidate_id: existing.id,
          })
          .select('id')
          .single()

        if (newFP) {
          await supabase.from('merge_requests').insert({
            student_id: studentId,
            focus_a: existing.id,
            focus_b: newFP.id,
            status: 'pending_coach',
          })

          // Before the class opens, the prompt goes out with everything else
          // when it does (public.release_class_to_coach picks up this
          // merge_request). A class that was already open is told now.
          if (classOpen && coachId) {
            await supabase.from('notifications').insert({
              user_id: coachId,
              type: 'merge_request',
              title: 'Possible duplicate focus point',
              body: `"${fpJson.title}" may overlap with an existing focus point for ${studentJson.student_name}.`,
              data: { student_id: studentId, focus_a: existing.id, focus_b: newFP.id },
            })
          }
          mentionedFPIds.add(existing.id)
        }
        decisions.push({
          action: 'merge_request',
          fp_name: fpJson.title,
          existing_fp_name: existing.name,
          existing_fp_id: existing.id,
          reasoning: `Possible overlap with '${existing.name}' — AI was not certain. Sent to coach for review.`,
        })
        console.log(`[yoda-score] Created merge_request for ${existing.id} / student ${studentId}`)
      }
    } else {
      // New focus point — goes to pending_coach for review before publishing to student
      const { data: inserted } = await supabase
        .from('focus_points')
        .insert({
          user_id: studentId,
          name: fpJson.title,
          normalized_name: normalizeFocusName(fpJson.title),
          subtitle: fpJson.subtitle ?? null,
          context: fpJson.context ?? null,
          dance: (fpJson.dance && fpJson.dance.length > 0) ? fpJson.dance : defaultDance,
          drill: fpJson.drill ?? null,
          tier,
          category: focusCategory(fpJson.category),
          base_score: STARTING_SCORES[tier],
        train_target: TRAIN_TARGET_BY_TIER[tier],
          mention_count: fpJson.mention_count ?? 0,
          explicit_priority: fpJson.explicit_priority ?? false,
          first_timestamp: fpJson.timestamp ?? null,
          last_mentioned_at: now.toISOString(),
          class_input_id: classInputId,
          status: 'pending_coach',
          // No deadline yet: the 18 hour window starts when the class opens to the
        // coach (the admin's approval, or four hours) — public.release_class_to_coach.
        coach_review_deadline: null,
          group_fp: isGroupClass,
          source_class_input_id: classInputId,
          count: 0,
          is_archived: false,
          is_deleted: false,
          is_other: false,
        })
        .select('id')
        .single()

      if (inserted) {
        mentionedFPIds.add(inserted.id)
        decisions.push({
          action: 'create',
          fp_name: fpJson.title,
          tier,
          reasoning: `New concept — no existing match found. Mentioned ${fpJson.mention_count ?? 1} time(s)${fpJson.explicit_priority ? ', marked explicit priority by coach' : ''}.`,
        })
        console.log(`[yoda-score] Created focus_point ${inserted.id} (${fpJson.title}) for ${studentId}`)
      }
    }

    // (Coach-signal handling removed: tier is target-count only — a coach
    // signal no longer moves any score or lifecycle, so the AI's coach_signal
    // hint is ignored.)
  }

  // Store decisions for trainer review
  if (decisions.length > 0) {
    const { error: decErr } = await supabase.from('yoda_score_decisions').insert({
      class_input_id: classInputId,
      student_id: studentId,
      student_name: studentName,
      decisions,
      reviewed: false,
    })
    if (decErr) console.error('[yoda-score] score_decisions insert error:', decErr.message)
    else console.log(`[yoda-score] ✓ Stored ${decisions.length} decisions for ${studentId}`)
  }

  // c. Insert other_focus_points
  const otherRows = (studentJson.other_focus_points ?? []).map((ofp: any) => ({
    user_id: studentId,
    name: ofp.title,
    normalized_name: normalizeFocusName(ofp.title),
    dance: (ofp.dance && ofp.dance.length > 0) ? ofp.dance : defaultDance,
    first_timestamp: ofp.timestamp ?? null,
    tier: 'supporting' as Tier,
    base_score: 5,
    class_input_id: classInputId,
    status: 'past',
    is_other: true,
    count: 0,
    is_archived: false,
    is_deleted: false,
    last_mentioned_at: now.toISOString(),
  }))

  if (otherRows.length > 0) {
    const { error: otherError } = await supabase.from('focus_points').insert(otherRows)
    if (otherError) console.error('[yoda-score] Error inserting other_focus_points:', otherError.message)
  }

  // (No cap-to-3 and no score-based retirement: focus points stay active until
  // the coach validates/rejects or the student archives. Tier is target-count only.)

  // The coach is told when the class opens (the admin's approval, or four
  // hours) — public.release_class_to_coach sends this same notification, one
  // per student. Telling him at scoring time is what used to put him ahead of
  // the admin check. A class that was open before it was scored is the one
  // case where now IS when it opens, so he is told here.
  const newFPCount = decisions.filter((d: any) => d.action === 'create').length
  if (classOpen && newFPCount > 0 && coachId) {
    await supabase.from('notifications').insert({
      user_id: coachId,
      type: 'focus_points_added',
      title: 'New focus points added',
      body: `${newFPCount} new focus point${newFPCount > 1 ? 's' : ''} for ${studentName}. Review before they publish to the student.`,
      data: { student_id: studentId, class_input_id: classInputId },
    })
    console.log(`[yoda-score] Notified coach ${coachId} of ${newFPCount} new FPs for ${studentId}`)
  }

  // Reconciliation (private lessons only): a "not yet" carry-over from the last
  // debrief plus this class's new focuses can push the student past 3 — checked
  // PER dance category (handles tagged + untagged classes).
  if (!isGroupClass && newFPCount > 0) {
    await reconcilePrivateFocusPoints(supabase, studentId, classInputId, coachId, studentName)
  }

  // (Steps d/e/f removed: no lessons_since_mentioned increment, no score-based
  // state transitions, and no inaction sweep. A focus point never decays from
  // score/practice/inaction — only the coach or the student change its status.)
}

// ─── Reconciliation: keep a student at ≤3 active private focuses per category ──
// After a private class creates new focuses, a "not yet" carry-over from the
// last debrief (is_held=true, active) can push the student over 3:
//   • carry-over is critical/important → SILENT auto: it outranks a new
//     supporting, so drop the lowest-ranked new focus(es) down to 3. No notif.
//   • carry-over is only supporting → the coach must choose which to keep
//     (ReconcileFocusSheet). Notify once; if they don't act, the 18h publish
//     auto-resolves in favour of the carry-over (see autoResolveCarryover).
// Checked PER dance category (untagged focuses count in both, focusInCategory).
// A category only acts if THIS class created fresh focuses in it, so e.g. a Latin
// class never reconciles Ballroom — and an UNTAGGED class is handled correctly
// (each category evaluated independently, never merged into one bucket).
// Group/couple classes are out of scope (own ≤2 caps; couple reconcile is not
// surfaced client-side yet). Merge candidates are left to the merge flow.
async function reconcilePrivateFocusPoints(
  supabase: any,
  studentId: string,
  classInputId: string,
  coachId: string | null,
  studentName: string,
): Promise<void> {
  const { data: rows } = await supabase
    .from('focus_points')
    .select('id, tier, status, is_held, class_input_id, created_at, merge_candidate_id, dance')
    .eq('user_id', studentId)
    .eq('is_other', false)
    .eq('is_deleted', false)
    .or('group_fp.is.null,group_fp.eq.false')
    .in('status', ['active', 'pending_coach'])

  const all = (rows ?? []) as any[]
  const droppedIds = new Set<string>()
  let notifyNeeded = false

  for (const category of ['latin', 'ballroom'] as const) {
    const fps = all.filter((f) => !droppedIds.has(f.id) && focusInCategory(f.dance, category))
    if (fps.length <= 3) continue
    const carried = fps.filter((f) => f.is_held === true && f.status === 'active')
    if (carried.length === 0) continue // >3 without a carry-over isn't a reconcile case
    const fresh = fps.filter(
      (f) => f.status === 'pending_coach' && f.class_input_id === classInputId && !f.merge_candidate_id,
    )
    if (fresh.length === 0) continue // this class added nothing in this category

    const topCarriedRank = Math.min(...carried.map((f) => RECONCILE_TIER_RANK[f.tier] ?? 2))
    const keepFresh = Math.max(0, 3 - carried.length)
    // Lowest-ranked new focuses (supporting first, then newest) to drop to reach 3.
    const dropCandidates = [...fresh]
      .sort((a, b) =>
        (RECONCILE_TIER_RANK[b.tier] ?? 2) - (RECONCILE_TIER_RANK[a.tier] ?? 2)
        || new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, fresh.length - keepFresh)

    // SILENT auto-resolve only when (a) the carry-over outranks (critical/important),
    // (b) keeping every carry-over still leaves room (≤3), AND (c) the dropped
    // focuses are ALL supporting — the spec auto-drops "the new supporting" only.
    const allDroppedSupporting = dropCandidates.length > 0
      && dropCandidates.every((f) => (RECONCILE_TIER_RANK[f.tier] ?? 2) >= 2)
    if (topCarriedRank <= 1 && carried.length <= 3 && allDroppedSupporting) {
      for (const f of dropCandidates) droppedIds.add(f.id)
    } else {
      notifyNeeded = true // coach must choose (ReconcileFocusSheet)
    }
  }

  if (droppedIds.size > 0) {
    await supabase
      .from('focus_points')
      .update({ status: 'past', coach_review_deadline: null })
      .in('id', [...droppedIds])
    console.log(`[yoda-score] Auto-reconciled ${droppedIds.size} new supporting FP(s) for ${studentId} (carry-over outranks)`)
  }

  // Notify ONCE if any category needs a manual pick — skip if an unread reconcile
  // notification for this student already exists.
  if (notifyNeeded && coachId) {
    const { data: existing } = await supabase
      .from('notifications')
      .select('id')
      .eq('user_id', coachId)
      .eq('type', 'focus_reconcile_needed')
      .eq('read', false)
      .contains('data', { student_id: studentId })
      .limit(1)
      .maybeSingle()
    if (!existing) {
      await supabase.from('notifications').insert({
        user_id: coachId,
        type: 'focus_reconcile_needed',
        title: 'Too many focus points',
        body: `${studentName} has more than 3 focus points after carrying one over. Pick which to keep.`,
        data: { student_id: studentId, class_input_id: classInputId },
      })
      console.log(`[yoda-score] Notified coach ${coachId} to reconcile ${studentName}`)
    }
  }
}

// ─── practice_log event ───────────────────────────────────────────────────────

async function processPracticeLog(supabase: any, payload: any): Promise<void> {
  const { practice_log_id } = payload

  // 1. Load practice log
  const { data: log, error: logError } = await supabase
    .from('practice_logs')
    .select('id, student_id, focus_point_id, duration_minutes, rating')
    .eq('id', practice_log_id)
    .single()

  if (logError || !log) {
    throw new Error(`[yoda-score] Cannot load practice_log ${practice_log_id}: ${logError?.message}`)
  }

  // 2. Load focus point
  const { data: row, error: fpError } = await supabase
    .from('focus_points')
    .select('*')
    .eq('id', log.focus_point_id)
    .single()

  if (fpError || !row) {
    throw new Error(`[yoda-score] Cannot load focus_point ${log.focus_point_id}: ${fpError?.message}`)
  }

  const fp = dbRowToFocusPoint(row)

  // 3. Apply practice log (advances the X/N train count only — no score/decay)
  const updated = applyPracticeLog(fp, {
    focus_point_id: log.focus_point_id,
    duration_minutes: log.duration_minutes,
    rating: log.rating,
  })

  // 4. Update focus point in DB
  const { error: updateError } = await supabase
    .from('focus_points')
    .update({
      ...focusPointToDbUpdate(updated),
      last_exposed_at: new Date().toISOString(),
    })
    .eq('id', fp.id)

  if (updateError) {
    throw new Error(`[yoda-score] Cannot update focus_point ${fp.id}: ${updateError.message}`)
  }

  console.log(`[yoda-score] ✓ Applied practice log ${practice_log_id} → FP ${fp.id} (${fp.status} → ${updated.status})`)
}
