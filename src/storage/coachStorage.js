import { supabase } from '../services/supabase/client';
import { computeAllStudentMetricsBatch } from '../utils/studentMetrics';
import { categoryFromStyle, focusMatchesCategory } from '../utils/danceCategory';
import { normalizeFocusName } from '../utils/normalizeFocusName';
import { getStudentsReadiness, getLessonReadiness } from './storage';

async function getCoachId() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');
  return user.id;
}

// ─── Invite Code ─────────────────────────────────────────────────────────────

function generateInviteCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

export async function getOrCreateInviteCode() {
  const coachId = await getCoachId();
  const { data: user } = await supabase
    .from('users')
    .select('invite_code')
    .eq('id', coachId)
    .single();

  if (user?.invite_code) return user.invite_code;

  // Generate a unique code
  let code;
  let attempts = 0;
  while (attempts < 10) {
    code = generateInviteCode();
    const { data: existing } = await supabase
      .from('users')
      .select('id')
      .eq('invite_code', code)
      .maybeSingle();
    if (!existing) break;
    attempts++;
  }

  await supabase
    .from('users')
    .update({ invite_code: code })
    .eq('id', coachId);

  return code;
}

// ─── Coach Requests ───────────────────────────────────────────────────────────

export async function getPendingCoachRequests() {
  const coachId = await getCoachId();
  const { data } = await supabase
    .from('coach_requests')
    .select('id, student_id, category, created_at, users!coach_requests_student_id_fkey(name, dance_style, consent_status)')
    .eq('coach_id', coachId)
    .eq('status', 'pending')
    .order('created_at', { ascending: false });
  return (data || []).map(r => ({
    id: r.id,
    studentId: r.student_id,
    category: r.category, // 'latin' | 'ballroom' | null — lets the card distinguish
                          // two requests from the same 2-style student.
    name: r.users?.name || 'Unknown',
    danceStyle: r.users?.dance_style || '',
    consentStatus: r.users?.consent_status || 'not_required',
    createdAt: r.created_at,
  }));
}

export async function respondToCoachRequest(requestId, accept) {
  // Server-side: the request's status and, on accept, the student's coach
  // column for its style (a coach can't write the student's row directly).
  const { error } = await supabase.rpc('coach_respond_request', { p_request: requestId, p_accept: !!accept });
  if (error) throw new Error(error.message);
}

// ─── Links ▸ Edit ─────────────────────────────────────────────────────────────

// What the edit sheet needs about a linked student: the styles they dance and
// who holds each style's coach slot.
export async function getStudentLink(studentId) {
  const { data } = await supabase
    .from('users')
    .select('dance_style, latin_coach_id, ballroom_coach_id')
    .eq('id', studentId)
    .maybeSingle();
  return data || null;
}

// The styles this coach coaches a student in. Both off removes the student.
// Server-side (coach_set_student_link): the coach can't write the student's row.
export async function setStudentLink(studentId, { latin, ballroom }) {
  const { data, error } = await supabase.rpc('coach_set_student_link', {
    p_student: studentId, p_latin: !!latin, p_ballroom: !!ballroom,
  });
  if (error) throw new Error(error.message);
  return data;
}

// A coach moving studio: sets the studio and ends every student and couple link
// (coach_change_studio). Returns { students, couples } — how many were unlinked.
export async function changeCoachStudio(studioId) {
  const { data, error } = await supabase.rpc('coach_change_studio', { p_studio: studioId || null });
  if (error) throw new Error(error.message);
  return data;
}

// What the studio's dashboard sees of this coach's students: 'private' (numbers
// only, the default) or 'shares_details' (names and progress). Null without a studio.
export async function getMyStudioSharing() {
  const { data: { user } = {} } = await supabase.auth.getUser();
  if (!user?.id) return null;
  const { data, error } = await supabase
    .from('studio_coach_sharing')
    .select('sharing')
    .eq('coach_id', user.id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.sharing ?? null;
}

export async function setMyStudioSharing(sharing) {
  const { data, error } = await supabase.rpc('coach_set_studio_sharing', { p_sharing: sharing });
  if (error) throw new Error(error.message);
  return data?.sharing ?? sharing;
}

// ─── Students ─────────────────────────────────────────────────────────────────

// In-flight dedup: on a cold start BOTH CoachDataContext.loadAll AND
// getStartClassRoster call getMyStudents() within the same slow window, firing
// the exact same ~3 round-trips twice and stuffing the front of the cold-start
// request queue. Sharing the in-flight promise removes that duplicate. Shared
// ONLY while in-flight (cleared on settle), so there's no staleness — any call
// made after the previous one resolves fetches fresh.
let _myStudentsInflight = null;
export async function getMyStudents() {
  if (_myStudentsInflight) return _myStudentsInflight;
  _myStudentsInflight = _getMyStudentsImpl();
  try {
    return await _myStudentsInflight;
  } finally {
    _myStudentsInflight = null;
  }
}

async function _getMyStudentsImpl() {
  const coachId = await getCoachId();

  // The *request* is the source of truth for "this student chose me and I
  // accepted". The users.x_coach_id columns are only set by the client on
  // accept, and RLS forbids the coach from patching them after the fact —
  // so if they drift (wrong column / null), we must still find the student.
  //
  // Filter by category to match the coach's own dance_style:
  // - coach 'Latin'    → accepted requests with category = 'latin'
  // - coach 'Ballroom' → accepted requests with category = 'ballroom'
  // - coach dual/null  → any accepted request
  // dance_style and the accepted requests both only need coachId → fetch them
  // in parallel (one round-trip wave instead of two on the slow free-tier
  // pooler). Filter requests by category in JS afterwards to match the coach's
  // dance_style (avoids PostgREST .or()+.is.null parsing quirks).
  const [{ data: me }, { data: acceptedReqs }] = await Promise.all([
    supabase.from('users').select('dance_style').eq('id', coachId).maybeSingle(),
    supabase.from('coach_requests').select('student_id, category').eq('coach_id', coachId).eq('status', 'accepted'),
  ]);

  const ds = (me?.dance_style || '').toLowerCase();
  const isLatin = ds === 'latin';
  const isBallroom = ds === 'ballroom' || ds === 'standard';

  const wantedReqs = (acceptedReqs || []).filter((r) => {
    if (isLatin) return r.category === 'latin' || r.category == null;
    if (isBallroom) return r.category === 'ballroom' || r.category == null;
    return true;
  });

  const wantedIds = [...new Set(wantedReqs.map((r) => r.student_id).filter(Boolean))];
  if (wantedIds.length === 0) return [];

  // Which styles THIS coach coaches each student in (latin/ballroom), from their
  // accepted requests' categories. Drives the "Latin or Ballroom?" picker when a
  // coach teaches the same student both styles. Null-category (legacy) adds none.
  const catsByStudent = {};
  for (const r of wantedReqs) {
    if (r.student_id && r.category) (catsByStudent[r.student_id] ||= new Set()).add(r.category);
  }

  // Step 2 — fetch the actual user rows for those students (separate query
  // instead of FK embed, which can get silently dropped by RLS).
  const { data: userRows } = await supabase
    .from('users')
    .select('id, name, dance_style, last_active_date, avatar_url, latin_coach_id, ballroom_coach_id, consent_status, age_check')
    .in('id', wantedIds);

  // Students who asked this coach to look at their age again.
  const { data: reviewIds } = await supabase.rpc('coach_pending_age_reviews');
  const reviewPending = new Set((reviewIds || []).map((r) => (typeof r === 'string' ? r : r?.coach_pending_age_reviews)));

  const byId = new Map();
  for (const u of userRows || []) {
    if (u?.id) byId.set(u.id, { ...u, photo_url: u.avatar_url || null });
  }

  const students = Array.from(byId.values());
  if (students.length === 0) return [];

  const studentIds = students.map(s => s.id);
  const sevenDaysAgo = new Date(Date.now() - 7 * 86400000).toISOString();

  // Parallel batch queries — includes all practice_logs for metrics (replaces
  // the old per-student getAllStudentMetrics N+1 pattern).
  const [
    { data: pendingMessages },
    { data: pendingFPs },
    { data: allFocuses },
    { data: recentLogs },
    { data: allClasses },
    { data: allLogs },
  ] = await Promise.all([
    supabase
      .from('coach_messages')
      .select('student_id')
      .eq('coach_id', coachId)
      .eq('status', 'pending')
      .in('student_id', studentIds),
    // The roster's "review needed" badge counts what is open for review (or
    // sent back as "not sure it's mine"), not what is still waiting for the
    // class to be checked — same rule as Action needed (getPendingFocusPoints).
    pendingQuery('id, user_id, group_fp, source_class_input_id', (q) => q.in('user_id', studentIds))
      .then(async (rows) => {
        const attended = await loadAttendedKeys(rows).catch(() => new Set());
        return { data: rows.filter((fp) => !fpAttendanceMissing(fp, attended)) };
      }, () => ({ data: [] })),
    supabase
      .from('focus_points')
      .select('id, name, user_id, status, tier, merge_action, dance, class_input_id')
      .in('user_id', studentIds)
      .eq('is_deleted', false)
      .eq('is_other', false),
    supabase
      .from('practice_logs')
      .select('student_id, focus_point_id, started_at')
      .in('student_id', studentIds)
      .not('completed_at', 'is', null)
      .gte('started_at', sevenDaysAgo),
    supabase
      .from('class_inputs')
      .select('id, user_id, student_id, created_at, lesson_type')
      .or(`user_id.in.(${studentIds.join(',')}),student_id.in.(${studentIds.join(',')})`)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false }),
    supabase
      .from('practice_logs')
      // `started_at` + `completed_at` are needed by the status computation
      // below (distinct focus points practiced since last private class —
      // filters on completed_at existing + started_at >= cutoff). `created_at`
      // drives the regularity math in computeAllStudentMetricsBatch.
      .select('student_id, focus_point_id, created_at, started_at, completed_at')
      .in('student_id', studentIds)
      .order('created_at', { ascending: true }),
  ]);

  // Pending questions per student
  const questionCountByStudent = {};
  for (const m of pendingMessages || []) {
    questionCountByStudent[m.student_id] =
      (questionCountByStudent[m.student_id] || 0) + 1;
  }
  const pendingReviewStudents = new Set((pendingFPs || []).map(v => v.user_id));
  const pendingFocusCountByStudent = {};
  for (const v of pendingFPs || []) pendingFocusCountByStudent[v.user_id] = (pendingFocusCountByStudent[v.user_id] || 0) + 1;

  const activeFocuses = (allFocuses || []).filter(f => f.status === 'active');
  const activeFocusCountByStudent = {};
  for (const f of activeFocuses) {
    activeFocusCountByStudent[f.user_id] =
      (activeFocusCountByStudent[f.user_id] || 0) + 1;
  }

  // Last practice timestamp per student — use the full logs set (allLogs is
  // ordered by started_at asc, so the last entry per student is the most recent).
  const lastPracticeByStudent = {};
  for (const l of allLogs || []) {
    if (l.completed_at) {
      lastPracticeByStudent[l.student_id] = l.started_at;
    }
  }

  // Finished sessions per week over the last six weeks, oldest first — the
  // small activity bars on the Students roster.
  // …and minutes practised per week over ten weeks, oldest first — the
  // group practice chart on Home. A session counts for at most 3 hours.
  const WEEK = 7 * 86400000;
  const weeklyByStudent = {};
  const weeklyMinutesByStudent = {};
  const nowMs = Date.now();
  for (const l of allLogs || []) {
    if (!l.completed_at) continue;
    const ago = Math.floor((nowMs - new Date(l.completed_at).getTime()) / WEEK);
    if (ago < 0 || ago > 9) continue;
    if (ago <= 5) {
      const w = (weeklyByStudent[l.student_id] ||= [0, 0, 0, 0, 0, 0]);
      w[5 - ago] += 1;
    }
    const mins = l.started_at
      ? Math.min(180, Math.max(0, (new Date(l.completed_at).getTime() - new Date(l.started_at).getTime()) / 60000))
      : 0;
    const m = (weeklyMinutesByStudent[l.student_id] ||= new Array(10).fill(0));
    m[9 - ago] += mins;
  }

  // Build the set of class_input_ids that have non-past FPs per student.
  // This matches getLessonReadiness's anchor logic: a class only "counts" as
  // the cutoff if the AI has already extracted focus points for it. A class
  // that's still processing (no FPs yet) is skipped, otherwise the two
  // sources disagree and the UI shows contradictions like 100% carryover
  // alongside "no practice since last class".
  const classIdsWithFPsByStudent = {};
  for (const fp of allFocuses || []) {
    if (!fp.class_input_id) continue;
    if (fp.status === 'past') continue;
    if (!classIdsWithFPsByStudent[fp.user_id]) {
      classIdsWithFPsByStudent[fp.user_id] = new Set();
    }
    classIdsWithFPsByStudent[fp.user_id].add(fp.class_input_id);
  }

  // Most recent class (any type) and most recent PRIVATE class per student.
  // A class can reference a student via user_id (student-logged) or
  // student_id (coach-logged / attendance-confirmed). The private cutoff
  // only counts classes that have FPs extracted (see comment above).
  const studentIdSet = new Set(studentIds);
  const lastClassByStudent = {};
  const lastPrivateClassByStudent = {};
  for (const c of allClasses || []) {
    const sid = studentIdSet.has(c.user_id) ? c.user_id
              : studentIdSet.has(c.student_id) ? c.student_id
              : null;
    if (!sid) continue;
    if (!lastClassByStudent[sid]) lastClassByStudent[sid] = c.created_at;
    if (
      // Same set get_lesson_readiness anchors on — couple included, since a
      // couple lesson's personal focus points are that dancer's own plan.
      (c.lesson_type === 'private' || c.lesson_type === 'couple' || !c.lesson_type) &&
      !lastPrivateClassByStudent[sid]
    ) {
      const fpClassIds = classIdsWithFPsByStudent[sid];
      if (!fpClassIds || !fpClassIds.has(c.id)) continue;
      lastPrivateClassByStudent[sid] = c.created_at;
    }
  }

  function daysSince(iso) {
    if (!iso) return null;
    return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  }

  // Distinct focus points practiced since last private class (with FPs),
  // per student. Filters on `completed_at` to match getLessonReadiness —
  // a session counts the moment it finishes, regardless of when it started.
  const distinctFPSincePrivate = {};
  for (const id of studentIds) {
    const cutoff = lastPrivateClassByStudent[id] || null;
    const focusSet = new Set();
    for (const l of allLogs || []) {
      if (l.student_id !== id || !l.completed_at || !l.focus_point_id) continue;
      if (cutoff && l.completed_at < cutoff) continue;
      focusSet.add(l.focus_point_id);
    }
    distinctFPSincePrivate[id] = focusSet.size;
  }

  // Compute the shared Retention / Motivation / Health metrics for every
  // student in a single pass using pre-fetched data (no extra DB calls).
  // Filter to the coach's own dance category so a Latin coach only sees Latin
  // metrics (and vice versa). Dual-style coaches get unfiltered totals.
  const coachCategory = categoryFromStyle(me?.dance_style);
  const metricsByStudent = computeAllStudentMetricsBatch(studentIds, allFocuses, allLogs, coachCategory);

  return students
    .map(s => {
      const pendingQuestions = questionCountByStudent[s.id] || 0;
      const activeFocusCount = activeFocusCountByStudent[s.id] || 0;
      const needsReview = pendingReviewStudents.has(s.id);

      const lastPracticeIso =
        lastPracticeByStudent[s.id] || s.last_active_date || null;
      const daysSincePractice = daysSince(lastPracticeIso);
      const lastClassIso = lastClassByStudent[s.id] || null;
      const lastPrivateClassIso = lastPrivateClassByStudent[s.id] || null;
      const lastPrivateDays = daysSince(lastPrivateClassIso);

      // How many distinct focus points practiced since last private class
      const fpSincePrivate = distinctFPSincePrivate[s.id] || 0;

      // "Needs attention" is recency-based (coach request 2026-07-08): a student
      // who logged ANY training in the last 72h is on track; one who hasn't
      // trained in >72h (or has never trained) needs attention. A single recent
      // session is enough — we no longer require 2 distinct focuses, and a new
      // class no longer resets it (only fresh training does). Uses the most-
      // recent completed training (NOT the last_active_date fallback, which
      // isn't necessarily a training session).
      const NEEDS_ATTENTION_HOURS = 72;
      const lastTrainIso = lastPracticeByStudent[s.id] || null;
      const hoursSinceTrain = lastTrainIso
        ? (Date.now() - new Date(lastTrainIso).getTime()) / 3600000
        : null;
      const status = (hoursSinceTrain == null || hoursSinceTrain > NEEDS_ATTENTION_HOURS)
        ? 'silent'
        : 'on_track';

      // Shared Progression / Retention / Global metrics (identical source
      // as the student detail hero gauges). All three are on a 0-100 scale
      // where 100 = good.
      const m = metricsByStudent[s.id] || { progression: 0, retention: 100, global: 0 };
      const progression = m.progression;
      const retention = m.retention;
      const global = m.global;

      // Primary alert
      let alert = null;
      if (pendingQuestions > 0) {
        alert = {
          kind: 'question',
          text: `${pendingQuestions} pending question${pendingQuestions > 1 ? 's' : ''}`,
        };
      } else if (needsReview) {
        alert = {
          kind: 'review',
          text: 'New focus points to review',
        };
      } else if (status === 'silent') {
        const label = hoursSinceTrain == null
          ? 'No practice yet'
          : `No practice in ${Math.floor(hoursSinceTrain / 24)}d`;
        alert = { kind: 'inactive', text: label };
      }

      return {
        id: s.id,
        name: s.name || 'Student',
        danceStyle: s.dance_style || '',
        // Styles this coach coaches them in — union of accepted-request categories
        // and the live users.{style}_coach_id link (either can drift; the union is
        // robust). Drives the "Latin or Ballroom?" picker when it has both.
        coachStyles: [...new Set([
          ...(catsByStudent[s.id] || []),
          ...(s.latin_coach_id === coachId ? ['latin'] : []),
          ...(s.ballroom_coach_id === coachId ? ['ballroom'] : []),
        ])],
        photoUrl: s.avatar_url || null,
        // Whether they can be recorded: a parent's permission, and a coach's
        // "under 18" still waiting on the student (read by the roster chips and
        // Start class). They were fetched but never passed on.
        weeklySessions: weeklyByStudent[s.id] || [0, 0, 0, 0, 0, 0],
        weeklyMinutes: weeklyMinutesByStudent[s.id] || new Array(10).fill(0),
        pendingFocusCount: pendingFocusCountByStudent[s.id] || 0,
        consent_status: s.consent_status || 'not_required',
        age_check: s.age_check || null,
        age_review_pending: s.age_check === 'minor_pending' && reviewPending.has(s.id),
        lastActiveDate: lastPracticeIso,
        daysSincePractice,
        lastClassDate: lastClassIso,
        lastPrivateClassDate: lastPrivateClassIso,
        lastPrivateDays,
        pendingQuestions,
        fpSincePrivate,
        activeFocuses: activeFocusCount,
        needsReview,
        status,
        // `health` kept for any legacy consumer that reads it; mirrors global.
        health: global,
        global,
        progression,
        retention,
        alert,
      };
    })
    .sort((a, b) => {
      // Order: silent → attention → on_track, then lowest health first
      const order = { silent: 0, attention: 1, on_track: 2 };
      if (a.status !== b.status) return (order[a.status] ?? 3) - (order[b.status] ?? 3);
      return a.health - b.health;
    });
}

// ─── Student Detail ───────────────────────────────────────────────────────────

// One round-trip for the StudentDetail core (profile + focusPoints + lastClass
// + questions + pendingFps + readiness) instead of 6 serialized queries. The
// heavier analytics (activity, metrics) + coach-global (notifications, merges)
// stay separate. See supabase/migrations/20260612f_coach_student_detail_bundle.sql.
export async function getCoachStudentDetail(studentId) {
  const { data } = await supabase.rpc('get_coach_student_detail', { p_student: studentId });
  return data || null;
}

// Category-scoped bundle for the Start Class briefing: ONE RPC round-trip that
// returns { profile, focusPoints, readiness (scoped to p_category), questions,
// openQuestions, activity, lastClassDate, pendingFps } — replacing the ~8
// separate round-trips loadStudentDetail used to fire (measured cold: 48s of
// client-side queue wait). Falls back to the separate calls if the 2-arg RPC
// isn't resolvable yet (deploy-propagation / PostgREST schema-cache lag): the
// stale 1-arg overload returns no `activity`, which we detect and reconstruct.
export async function getCoachStudentDetailBundle(studentId, category = null) {
  try {
    const { data, error } = await supabase.rpc('get_coach_student_detail', {
      p_student: studentId,
      p_category: category ?? null,
    });
    if (!error && data && Array.isArray(data.activity)) return data;
  } catch {}
  // Fallback — reconstruct the same shape from the granular functions.
  const [focusPoints, readiness, questions, openQuestions, activity] = await Promise.all([
    getStudentFocusPoints(studentId).catch(() => []),
    getLessonReadiness(studentId, category).catch(() => null),
    getStudentQuestions(studentId).catch(() => []),
    getStudentOpenQuestions(studentId).catch(() => []),
    getStudentRecentActivity(studentId, 40).catch(() => []),
  ]);
  return { focusPoints, readiness, questions, openQuestions, activity };
}

export async function getStudentProfile(studentId) {
  const { data } = await supabase
    .from('users')
    .select('id, name, dance_style, last_active_date, avatar_url, studio:studios!users_studio_id_fkey(id, name)')
    .eq('id', studentId)
    .single();
  if (!data) return null;
  return { ...data, photo_url: data.avatar_url || null };
}

export async function getStudentFocusPoints(studentId) {
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();

  // Get active focus points (pending_coach removed — FPs go direct to student)
  const { data: focusPoints } = await supabase
    .from('focus_points')
    .select('id, name, subtitle, drill, created_at, status, tier')
    .eq('user_id', studentId)
    .eq('is_deleted', false)
    .eq('is_other', false)
    .in('status', ['active', 'past_candidate'])
    .order('created_at', { ascending: true });

  if (!focusPoints || focusPoints.length === 0) return [];

  // Count practice_logs this week for each focus + capture latest log details
  const focusIds = focusPoints.map(f => f.id);
  const { data: logs } = await supabase
    .from('practice_logs')
    .select('focus_point_id, duration_minutes, feeling, created_at, started_at, completed_at')
    .eq('student_id', studentId)
    .gte('created_at', weekAgo)
    .in('focus_point_id', focusIds)
    .order('created_at', { ascending: false });

  const weekCounts = {};
  const totalDuration = {};
  const lastLogByFocus = {};
  for (const l of logs || []) {
    weekCounts[l.focus_point_id] = (weekCounts[l.focus_point_id] || 0) + 1;
    totalDuration[l.focus_point_id] =
      (totalDuration[l.focus_point_id] || 0) + (l.duration_minutes || 0);
    if (!lastLogByFocus[l.focus_point_id]) {
      lastLogByFocus[l.focus_point_id] = l; // first = most recent (desc order)
    }
  }

  return focusPoints.map(f => ({
    id: f.id,
    name: f.name,
    subtitle: f.subtitle || null,
    drill: f.drill || null,
    weekCount: weekCounts[f.id] || 0,
    totalDurationMin: totalDuration[f.id] || 0,
    lastFeeling: lastLogByFocus[f.id]?.feeling || null,
    lastPracticedAt: lastLogByFocus[f.id]?.created_at || null,
    status: f.status,
    tier: f.tier || null,
  }));
}

export async function updateFocusPoint(focusPointId, updates) {
  const { error } = await supabase
    .from('focus_points')
    .update(updates)
    .eq('id', focusPointId);
  if (error) throw error;
}

// Returns up to 5 candidate focus points for a group-class theme suggestion,
// ranked by how many of the coach's students currently share them.
// Looks at active focus points mentioned since the coach's last group class
// (falls back to the last 30 days if the coach has never taught one).
//
// Shape: { candidates: [{ key, name, count, studentIds }], lastGroupDate, cutoffIso }
export async function getGroupClassThemeCandidates(studentIds) {
  if (!studentIds || studentIds.length === 0) {
    return { candidates: [], lastGroupDate: null, cutoffIso: null };
  }

  const [coachId, coachName] = await Promise.all([
    getCoachId().catch(() => null),
    getCoachName(),
  ]);

  // 1. Find the coach's last group class (matched by coach-created user_id
  //    OR student-logged teacher_name).
  const { data: groupClasses } = await supabase
    .from('class_inputs')
    .select('created_at, user_id, teacher_name, lesson_type')
    .eq('lesson_type', 'group')
    .eq('is_deleted', false)
    .order('created_at', { ascending: false })
    .limit(30);

  const lc = coachName ? coachName.trim().toLowerCase() : null;
  const lastGroup = (groupClasses || []).find(
    (c) =>
      (coachId && c.user_id === coachId) ||
      (lc && (c.teacher_name || '').trim().toLowerCase() === lc)
  );

  // Fallback window: last 30 days.
  const cutoffIso =
    lastGroup?.created_at ?? new Date(Date.now() - 30 * 86400000).toISOString();

  // 2. All active focus points across these students.
  const { data: fps } = await supabase
    .from('focus_points')
    .select('id, user_id, name, normalized_name, tier, last_mentioned_at, created_at')
    .in('user_id', studentIds)
    .eq('status', 'active')
    .eq('is_deleted', false)
    .eq('is_other', false);

  // 3. Keep only those touched/created since the cutoff.
  const recent = (fps || []).filter((f) => {
    const when = f.last_mentioned_at || f.created_at;
    return !when || when >= cutoffIso;
  });

  // 4. Aggregate by normalized name — count DISTINCT students per theme.
  const byName = {};
  for (const f of recent) {
    const key = f.normalized_name || (f.name || '').toLowerCase();
    if (!key) continue;
    if (!byName[key]) byName[key] = { name: f.name, studentIds: new Set() };
    byName[key].studentIds.add(f.user_id);
  }

  const candidates = Object.entries(byName)
    .map(([k, v]) => ({
      key: k,
      name: v.name,
      count: v.studentIds.size,
      studentIds: [...v.studentIds],
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  return { candidates, lastGroupDate: lastGroup?.created_at ?? null, cutoffIso };
}

// Look up the logged-in coach's display name (used for teacher matching).
async function getCoachName() {
  const coachId = await getCoachId().catch(() => null);
  if (!coachId) return null;
  const { data } = await supabase
    .from('users')
    .select('name')
    .eq('id', coachId)
    .maybeSingle();
  return data?.name || null;
}

// Returns the ISO timestamp of the most recent PRIVATE lesson for this
// student *taught by the current coach* (matched by teacher_name).
// Falls back to the most recent private lesson of any teacher if the coach
// has never been credited.
export async function getStudentLastClassDate(studentId) {
  const [coachId, coachName] = await Promise.all([
    getCoachId().catch(() => null),
    getCoachName(),
  ]);
  const { data: classes } = await supabase
    .from('class_inputs')
    .select('created_at, user_id, student_id, teacher_name, lesson_type')
    .or(`user_id.eq.${studentId},student_id.eq.${studentId}`)
    .eq('is_deleted', false)
    .order('created_at', { ascending: false })
    .limit(30);

  if (!classes || classes.length === 0) return null;

  // One-to-one lessons only: private, couple (its personal focus points are
  // the dancer's own), or legacy null. A group class is not "their last lesson".
  const privateLessons = classes.filter(
    (c) => c.lesson_type === 'private' || c.lesson_type === 'couple' || c.lesson_type == null
  );
  if (privateLessons.length === 0) return null;

  const lc = coachName ? coachName.trim().toLowerCase() : null;
  const mine = privateLessons.find((c) => {
    // Coach-created class: user_id is the coach
    if (coachId && c.user_id === coachId) return true;
    // Student-created class: teacher_name matches coach name
    if (lc && (c.teacher_name || '').trim().toLowerCase() === lc) return true;
    return false;
  });
  if (mine) return mine.created_at;

  return privateLessons[0]?.created_at || null;
}

export async function getStudentRecentActivity(studentId, limit = 20) {
  const coachId = await getCoachId().catch(() => null);
  const [{ data: sessions }, { data: classes }, coachName] = await Promise.all([
    supabase
      .from('practice_logs')
      .select('id, started_at, completed_at, focus_point_id')
      .eq('student_id', studentId)
      .not('completed_at', 'is', null)
      .order('started_at', { ascending: false })
      .limit(limit),
    supabase
      .from('class_inputs')
      .select('id, user_id, student_id, created_at, title, dance, teacher_name, class_summary, lesson_type')
      .or(`user_id.eq.${studentId},student_id.eq.${studentId}`)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(limit),
    getCoachName(),
  ]);

  // Fetch the focus points linked to those classes in a SEPARATE query
  // (rather than as a PostgREST embed). The embed shape goes through
  // the focus_points RLS policy as a nested EXISTS, and we've seen rows
  // silently disappear from the embed even when a direct SELECT on the
  // same row succeeds under the same auth — likely a PostgREST/RLS
  // interaction. Two flat queries are slower by a millisecond but always
  // consistent: anything the coach can SELECT directly shows up here.
  const classIds = (classes || []).map(c => c.id);
  const focusByClass = {};
  if (classIds.length > 0) {
    const { data: classFPs } = await supabase
      .from('focus_points')
      .select('id, name, class_input_id, is_other, is_deleted, status')
      .in('class_input_id', classIds)
      .eq('user_id', studentId)
      .eq('is_other', false)
      .eq('is_deleted', false)
      .neq('status', 'past');
    for (const fp of classFPs || []) {
      if (!focusByClass[fp.class_input_id]) focusByClass[fp.class_input_id] = [];
      focusByClass[fp.class_input_id].push({ id: fp.id, name: fp.name });
    }
  }

  // Fetch focus point names in a single batch
  const focusIds = [...new Set((sessions || []).map(s => s.focus_point_id).filter(Boolean))];
  let focusMap = {};
  if (focusIds.length > 0) {
    const { data: fps } = await supabase
      .from('focus_points')
      .select('id, name')
      .in('id', focusIds);
    focusMap = Object.fromEntries((fps || []).map(f => [f.id, f.name]));
  }

  const lcCoach = coachName ? coachName.trim().toLowerCase() : null;

  const events = [
    ...(sessions || []).map(s => ({
      id: s.id,
      type: 'training',
      date: new Date(s.started_at),
      durationMin: s.completed_at
        ? Math.round((new Date(s.completed_at) - new Date(s.started_at)) / 60000)
        : null,
      focusPointId: s.focus_point_id || null,
      focusName: s.focus_point_id ? focusMap[s.focus_point_id] || null : null,
    })),
    ...(classes || []).map(c => {
      const teacher = c.teacher_name || null;
      // Coach-created class: user_id is the coach, student_id is the student.
      // Student-created class: user_id is the student, teacher_name matches coach name.
      const coachCreated = !!coachId && c.user_id === coachId;
      const nameMatches = !!lcCoach && !!teacher && teacher.trim().toLowerCase() === lcCoach;
      const withCurrentCoach = coachCreated || nameMatches;
      return {
        id: c.id,
        type: 'class',
        date: new Date(c.created_at),
        durationMin: null,
        title: c.title || null,
        dance: c.dance || null,
        teacherName: teacher,
        withCurrentCoach,
        classSummary: c.class_summary || null,
        lessonType: c.lesson_type || null,
        focusPoints: focusByClass[c.id] || [],
      };
    }),
  ];

  return events
    .sort((a, b) => b.date - a.date)
    .slice(0, limit);
}

export async function getStudentQuestions(studentId) {
  const coachId = await getCoachId();
  const { data } = await supabase
    .from('coach_messages')
    .select('id, message, created_at')
    .eq('student_id', studentId)
    .eq('coach_id', coachId)
    .eq('status', 'pending')
    .order('created_at', { ascending: false });
  return data || [];
}

// Questions still "open" from the coach's standpoint: unanswered ones
// (pending) plus ones the coach committed to addressing in the next class
// (dismissed). Used by the briefing card before starting a class so the
// coach has a single checklist of everything to bring up.
export async function getStudentOpenQuestions(studentId) {
  const coachId = await getCoachId();
  const { data } = await supabase
    .from('coach_messages')
    .select('id, message, status, created_at')
    .eq('student_id', studentId)
    .eq('coach_id', coachId)
    .in('status', ['pending', 'dismissed'])
    .order('created_at', { ascending: false });
  return data || [];
}


export async function getStudentArchivedFocusPoints(studentId) {
  const { data } = await supabase
    .from('focus_points')
    .select('id, name')
    .eq('user_id', studentId)
    .eq('is_deleted', false)
    .eq('is_archived', true)
    .order('created_at', { ascending: false })
    .limit(10);
  return data || [];
}

// ─── Coach Actions ────────────────────────────────────────────────────────────

// Everything behind a question a student asked while training: the focus point
// it came from, how far they've got with it, the lesson it was set in, and what
// they've done about it since. Questions carry no foreign key — the focus is
// named in the message ("… [Focus: Staccato footwork]"), so it's matched by name.
export async function getQuestionContext(studentId, focusName) {
  if (!studentId || !focusName) return null;
  const { data: found } = await supabase
    .from('focus_points')
    .select('id, name, subtitle, drill, tier, status, train_target, created_at, class_input_id, source_class_input_id')
    .eq('user_id', studentId)
    .eq('is_deleted', false)
    .ilike('name', focusName)
    .order('created_at', { ascending: false })
    .limit(1);
  const focus = found?.[0] || null;
  if (!focus) return { focus: null, lesson: null, lessonFocuses: [], history: [], done: 0, target: 0 };

  const classId = focus.class_input_id || focus.source_class_input_id || null;
  const [{ data: logs }, { data: cls }] = await Promise.all([
    supabase
      .from('practice_logs')
      .select('id, started_at, completed_at, duration_minutes')
      .eq('student_id', studentId)
      .eq('focus_point_id', focus.id)
      .not('completed_at', 'is', null)
      .order('completed_at', { ascending: false })
      .limit(12),
    classId
      ? supabase
          .from('class_inputs')
          .select('id, title, dance, lesson_type, class_summary, ai_primary_focus, created_at')
          .eq('id', classId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  let lesson = cls || null;
  let lessonFocuses = [];
  if (lesson) {
    const [{ data: recs }, { data: fps }] = await Promise.all([
      supabase.from('class_recordings').select(RECORDING_COLUMNS).eq('class_input_id', lesson.id),
      supabase
        .from('focus_points')
        .select('id, name, tier')
        .eq('class_input_id', lesson.id)
        .eq('user_id', studentId)
        .eq('is_other', false)
        .eq('is_deleted', false),
    ]);
    const min = minutesByClassInput(recs)[lesson.id];
    lesson = { ...lesson, durationMin: min != null ? Math.max(1, Math.round(min)) : null };
    lessonFocuses = fps || [];
  }

  // Same count as the readiness gauge: sessions finished since the lesson that
  // set the focus point.
  const since = lesson?.created_at || focus.created_at;
  const target = focus.train_target || (focus.tier === 'critical' ? 3 : 2);
  const done = Math.min(
    target,
    (logs || []).filter((l) => !since || l.completed_at >= since).length,
  );

  const history = (logs || []).map((l) => ({
    id: l.id,
    date: l.completed_at || l.started_at,
    minutes: l.duration_minutes || null,
  }));

  return { focus, lesson, lessonFocuses, history, done, target };
}

// Every question still waiting on this coach, across their students — what the
// "N asked" chip counts, and what Action needed ▸ Questions lists.
export async function getPendingQuestions() {
  const coachId = await getCoachId();
  const { data: rows } = await supabase
    .from('coach_messages')
    .select('id, student_id, message, status, created_at')
    .eq('coach_id', coachId)
    .eq('status', 'pending')
    .order('created_at', { ascending: true });
  if (!rows || rows.length === 0) return [];
  // A separate read rather than an embed: the embed shape goes through the
  // users policy as a nested EXISTS and has dropped rows on us before.
  const ids = [...new Set(rows.map((r) => r.student_id))];
  const { data: people } = await supabase
    .from('users')
    .select('id, name, avatar_url')
    .in('id', ids);
  const byId = Object.fromEntries((people || []).map((p) => [p.id, p]));
  return rows.map((r) => ({
    ...r,
    studentName: byId[r.student_id]?.name || 'Your student',
    studentPhotoUrl: byId[r.student_id]?.avatar_url || null,
  }));
}

// Question writes act only on a question still waiting ('pending'): a stale
// screen (or a second device) must not overwrite a reply already sent. Each
// resolves to true when it changed the row, false when the question had
// already been handled; a failed write throws.
export async function replyToQuestion(messageId, replyText) {
  const { data, error } = await supabase
    .from('coach_messages')
    .update({
      reply: replyText,
      status: 'replied',
      replied_at: new Date().toISOString(),
    })
    .eq('id', messageId)
    .eq('status', 'pending')
    .select('id');
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}

export async function dismissQuestion(messageId) {
  const { data, error } = await supabase
    .from('coach_messages')
    .update({ status: 'dismissed' })
    .eq('id', messageId)
    .eq('status', 'pending')
    .select('id');
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}

// Mark a question as addressed verbally during the class — sets status to
// 'replied' with an auto-generated reply so the student sees a positive
// closure ("Covered in your last class.") instead of the question lingering
// forever in their open-questions list. When classInputId is provided the
// link is persisted too, so the class detail screen can list every
// question addressed in that lesson under the summary.
export async function markQuestionCovered(messageId, classInputId = null) {
  const update = { status: 'replied', reply: 'Covered in your last lesson.', replied_at: new Date().toISOString() };
  if (classInputId) update.covered_class_input_id = classInputId;
  const { data, error } = await supabase
    .from('coach_messages')
    .update(update)
    .eq('id', messageId)
    .eq('status', 'pending')
    .select('id');
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}

// After a class_input row is created, retroactively link a batch of
// already-covered questions to it. Used by the recording-upload flow:
// finishDebrief marks the questions covered up-front (so the student gets
// closure even if the recording is abandoned), then we set the FK once
// the class_input id exists.
export async function linkCoveredQuestionsToClass(messageIds, classInputId) {
  if (!classInputId || !messageIds?.length) return;
  const { error } = await supabase
    .from('coach_messages')
    .update({ covered_class_input_id: classInputId })
    .in('id', messageIds);
  if (error) throw error;
}

// Returns questions addressed verbally during a given class — ordered
// chronologically by when the student asked them so the class detail
// screen can render them as a "questions covered" block under the summary.
export async function getQuestionsCoveredInClass(classInputId) {
  if (!classInputId) return [];
  const { data } = await supabase
    .from('coach_messages')
    .select('id, message, reply, status, created_at, replied_at')
    .eq('covered_class_input_id', classInputId)
    .order('created_at', { ascending: true });
  return data || [];
}


// ─── Session / Class Detail ───────────────────────────────────────────────────

export async function getTrainingSessionDetail(sessionId) {
  const { data: session } = await supabase
    .from('practice_logs')
    .select('id, started_at, completed_at, feeling, session_note, focus_point_id')
    .eq('id', sessionId)
    .single();

  if (!session) return null;

  let focusName = null;
  if (session.focus_point_id) {
    const { data: fp } = await supabase
      .from('focus_points')
      .select('name')
      .eq('id', session.focus_point_id)
      .single();
    focusName = fp?.name || null;
  }

  return {
    ...session,
    durationMin: session.completed_at
      ? Math.round((new Date(session.completed_at) - new Date(session.started_at)) / 60000)
      : null,
    focus1Name: focusName,
    focus2Name: null,
  };
}

export async function getClassDetail(classId) {
  const { data } = await supabase
    .from('class_inputs')
    .select('id, created_at, title, class_summary, practice_point_1, practice_point_2, ai_primary_focus, ai_secondary_focus, admin_approved_at')
    .eq('id', classId)
    .single();
  return data || null;
}

// ─── Reconciliation: too many active focus points (max 3 per student) ──────────
// When a new private leaves a student with >3 active focus points (a carried-over
// "not yet" focus that the coach kept + the new ones), the coach must drop one
// back to 3. We surface one reconciliation group per affected student. The new
// critical is always kept; the rest are the "drop one" candidates (the carried
// over one is flagged so the sheet can show its +2 target growth).
const TIER_RANK = { critical: 0, important: 1, supporting: 2 };
function tierTarget(tier) { return tier === 'critical' ? 3 : 2; }

export async function getReconcileNeeded(studentIds) {
  if (!studentIds || studentIds.length === 0) return [];
  const { data } = await supabase
    .from('focus_points')
    .select('*')
    .in('user_id', studentIds)
    .eq('status', 'active')
    .eq('is_deleted', false)
    .eq('is_archived', false)
    .eq('is_other', false);

  // Reconciliation is PER dance category: a 2-style dancer keeps up to 3 Latin
  // AND up to 3 Ballroom — they must never be mixed into one "too many" bucket.
  // Group focuses have their own ≤2 cap and are excluded. Untagged focuses count
  // in both styles (focusMatchesCategory), matching readiness.
  const byUser = {};
  for (const fp of data ?? []) {
    if (fp.group_fp) continue;
    // A bonus point (More focus points) never counts toward the cap.
    if (fp.focus_role === 'bonus') continue;
    (byUser[fp.user_id] ||= []).push(fp);
  }
  // The cap per style is the dancer's base count for their latest lesson
  // (More focus points: 3 to 5); 3 when there is no cycle (or an older server).
  const baseCap = {};
  try {
    const { data: cycles, error: cyErr } = await supabase
      .from('focus_cycles')
      .select('user_id, category, base_count, created_at')
      .in('user_id', Object.keys(byUser))
      .order('created_at', { ascending: false });
    if (!cyErr) {
      for (const c of cycles ?? []) {
        for (const cat of c.category ? [c.category] : ['latin', 'ballroom']) {
          const key = `${c.user_id}:${cat}`;
          if (baseCap[key] == null) baseCap[key] = c.base_count;
        }
      }
    }
  } catch {}

  const groups = [];
  for (const [userId, fps] of Object.entries(byUser)) {
    for (const category of ['latin', 'ballroom']) {
      const inCat = fps.filter((fp) => focusMatchesCategory(fp, category));
      const cap = baseCap[`${userId}:${category}`] || 3;
      if (inCat.length <= cap) continue;
      const sorted = [...inCat].sort(
        (a, b) => (TIER_RANK[a.tier] ?? 3) - (TIER_RANK[b.tier] ?? 3)
          || new Date(b.created_at) - new Date(a.created_at),
      );
      const kept = sorted[0]; // highest-rank (the new critical) — always kept
      const candidates = sorted.slice(1).map((fp) => ({
        id: fp.id,
        name: fp.name,
        tier: fp.tier,
        carried: !!fp.is_held,
        done: fp.practice_count ?? 0,
        target: tierTarget(fp.tier),
        concept: fp.context || fp.subtitle || null,
      }));
      groups.push({
        userId,
        category,
        cap, // how many the dancer keeps in this style (their base count, 3 to 5)
        kept: { id: kept.id, name: kept.name, tier: kept.tier, done: kept.practice_count ?? 0, target: tierTarget(kept.tier) },
        candidates,
      });
    }
  }
  return groups;
}

// Apply the coach's choice: drop the removed focus point(s) to `past` (the coach
// keeps 1–3). Accepts one id or an array. (The server-side re-rank + carried-over
// target +2 land with the yoda-score deploy; this keeps the student at ≤3 active.)
export async function applyReconcile(removedIds) {
  const ids = Array.isArray(removedIds) ? removedIds : (removedIds ? [removedIds] : []);
  if (ids.length === 0) return;
  const { error } = await supabase
    .from('focus_points')
    .update({ status: 'past' })
    .in('id', ids)
    .eq('status', 'active');
  if (error) throw error;
}

// ─── Focus Point Validation ───────────────────────────────────────────────────

// A group focus point can only become `active` if the student has explicitly
// confirmed attendance for the source class (attendance_responses.attended =
// true). A pending response (student hasn't tapped yes/no) or a missing row
// counts as "not attended" — focus points are dropped instead of published.
// Returns a Set of `${classId}:${studentId}` keys for FPs that should NOT be
// activated.
async function loadAttendedKeys(focusPoints) {
  const tuples = focusPoints
    .filter(fp => fp.group_fp && fp.source_class_input_id && fp.user_id)
    .map(fp => ({ classId: fp.source_class_input_id, studentId: fp.user_id }));
  if (tuples.length === 0) return new Set();
  const classIds = [...new Set(tuples.map(t => t.classId))];
  const studentIds = [...new Set(tuples.map(t => t.studentId))];
  const { data } = await supabase
    .from('attendance_responses')
    .select('class_input_id, student_id')
    .in('class_input_id', classIds)
    .in('student_id', studentIds)
    .eq('attended', true);
  return new Set((data ?? []).map(r => `${r.class_input_id}:${r.student_id}`));
}

function fpAttendanceMissing(fp, attendedKeys) {
  if (!fp.group_fp || !fp.source_class_input_id) return false;
  return !attendedKeys.has(`${fp.source_class_input_id}:${fp.user_id}`);
}

// What the coach can act on: a point whose class has opened (it carries a
// review deadline, migration 20260926b), or one the dancer sent back with
// "I'm not sure it's mine" (student_flag 'unsure', no deadline — it waits on
// the coach until they decide, migration 20261209a). An older server without
// student_flag falls back to the deadline alone.
const PENDING_OPEN = 'coach_review_deadline.not.is.null,student_flag.eq.unsure';
function isMissingColumn(err) {
  return !!err && (err.code === '42703' || err.code === 'PGRST204' || /student_flag/.test(err.message || ''));
}
async function pendingQuery(selectStr, scope) {
  const run = (withFlag) => {
    let q = supabase
      .from('focus_points')
      .select(withFlag ? `${selectStr}, student_flag` : selectStr);
    q = scope(q)
      .eq('status', 'pending_coach')
      .eq('is_other', false)
      .eq('is_deleted', false);
    q = withFlag ? q.or(PENDING_OPEN) : q.not('coach_review_deadline', 'is', null);
    return q.order('created_at', { ascending: true });
  };
  let res = await run(true);
  if (res.error && isMissingColumn(res.error)) res = await run(false);
  if (res.error) throw res.error;
  return res.data ?? [];
}

// The ids of the students this coach has accepted.
async function acceptedStudentIds() {
  const coachId = await getCoachId();
  const { data: requests, error } = await supabase
    .from('coach_requests')
    .select('student_id')
    .eq('coach_id', coachId)
    .eq('status', 'accepted');
  if (error) throw error;
  return [...new Set((requests ?? []).map(r => r.student_id).filter(Boolean))];
}

export async function getPendingFocusPoints(studentId) {
  const selectStr =
    'id, name, subtitle, context, drill, tier, coach_review_deadline, group_fp, shared_group_id, source_class_input_id, class_input_id, created_at, user_id, dance, mention_count, ' +
    'source_class_input:source_class_input_id(title, created_at, class_summary, practice_point_1, practice_point_2, ai_primary_focus, ai_secondary_focus, lesson_type, teacher_name, dance)';

  let data;
  if (studentId) {
    data = await pendingQuery(selectStr, (q) => q.eq('user_id', studentId));
  } else {
    // No studentId — load all pending FPs for all coach's students
    const studentIds = await acceptedStudentIds();
    if (studentIds.length === 0) return [];
    data = await pendingQuery(selectStr, (q) => q.in('user_id', studentIds));
  }

  // Hide group focus points whose student hasn't confirmed attendance yet.
  // Coach shouldn't be able to validate FPs for a student who wasn't there.
  const attendedKeys = await loadAttendedKeys(data);
  return data.filter(fp => !fpAttendanceMissing(fp, attendedKeys));
}

// How many cards "To validate" holds — the ONE count every coach screen shows
// (Home, Students, Action needed). A group focus point is one card for the
// whole group (one per shared_group_id), not one per student row; a couple's
// shared point is one card.
export function countToValidate(fps = [], coupleFps = []) {
  const groups = new Set();
  let n = 0;
  for (const fp of fps || []) {
    if (fp.group_fp) groups.add(fp.shared_group_id || `single-${fp.id}`);
    else n += 1;
  }
  return n + groups.size + (coupleFps || []).length;
}

export async function getPendingFocusPointsCount() {
  const fps = await getPendingFocusPoints(null);
  return countToValidate(fps);
}

export async function approveFocusPoint(fpId) {
  // Capture the student before mutating so we can clear related coach notifs.
  // '*' so an older server without student_flag still answers.
  const { data: fpRow } = await supabase
    .from('focus_points')
    .select('*')
    .eq('id', fpId)
    .maybeSingle();

  // Group FP: drop instead of publishing if the student hasn't confirmed
  // attendance. The validation screen filters these out, but this is the
  // last-line guard for stale UI state or race conditions.
  const attendedKeys = fpRow ? await loadAttendedKeys([fpRow]) : new Set();
  const update = {
    ...(fpRow && fpAttendanceMissing(fpRow, attendedKeys)
      ? { is_deleted: true, status: 'past', coach_review_deadline: null }
      : { status: 'active', coach_review_deadline: null }),
    // The coach answered the dancer's "not sure it's mine": it is.
    ...unsureCleared(fpRow),
  };

  // Only a row still waiting on the coach: a stale card (or the assistant)
  // must not re-publish a point the student already sent elsewhere.
  const { data: changed, error } = await supabase
    .from('focus_points')
    .update(update)
    .eq('id', fpId)
    .eq('status', 'pending_coach')
    .select('id');
  if (error) throw error;
  // Coach has acted on the pending FPs for this student → clear any
  // unread "focus_points_added" notifications targeting this student so
  // the bell badge in the dashboard goes back down.
  await markFocusAddedNotificationsReadForStudent(fpRow?.user_id).catch(() => {});
  return (changed?.length ?? 0) > 0;
}

// The flag a dancer's "I'm not sure it's mine" left, cleared once the coach
// decides (only on a row that carries it, so older servers never see it).
function unsureCleared(fpRow) {
  return fpRow?.student_flag === 'unsure'
    ? { student_flag: null, student_flagged_at: null, needs_check: false }
    : {};
}

export async function markFocusAddedNotificationsReadForStudent(studentId) {
  if (!studentId) return;
  const coachId = await getCoachId().catch(() => null);
  if (!coachId) return;
  await supabase
    .from('notifications')
    .update({ read: true })
    .eq('user_id', coachId)
    // student-class-score emits the SINGULAR 'focus_point_added' when a class
    // touches exactly one FP and the PLURAL when >1 — match both, else a
    // single-FP class leaves the coach's bell lit forever after review.
    .in('type', ['focus_points_added', 'focus_point_added'])
    .eq('read', false)
    .contains('data', { student_id: studentId });
}

export async function editAndApproveFocusPoint(fpId, updates) {
  const allowed = ['name', 'subtitle', 'context', 'drill', 'tier'];
  const filtered = Object.fromEntries(Object.entries(updates).filter(([k]) => allowed.includes(k)));
  // Keep normalized_name in sync whenever the human-facing name changes.
  // Missing this step is what caused duplicate "Hip Settlement" focus points
  // (name edited post-insert, normalized_name left stale — next AI match
  // failed and inserted a new row).
  if (Object.prototype.hasOwnProperty.call(filtered, 'name')) {
    filtered.normalized_name = normalizeFocusName(filtered.name);
  }
  const { data: fpRow } = await supabase
    .from('focus_points')
    .select('*')
    .eq('id', fpId)
    .maybeSingle();

  // Same attendance guard as approveFocusPoint — if the coach edits a group
  // FP for a student who hasn't confirmed attendance, drop instead of publish.
  const attendedKeys = fpRow ? await loadAttendedKeys([fpRow]) : new Set();
  const statusUpdate = fpRow && fpAttendanceMissing(fpRow, attendedKeys)
    ? { is_deleted: true, status: 'past', coach_review_deadline: null }
    : { status: 'active', coach_review_deadline: null };

  const { data: changed, error } = await supabase
    .from('focus_points')
    .update({ ...filtered, ...statusUpdate, ...unsureCleared(fpRow) })
    .eq('id', fpId)
    .eq('status', 'pending_coach')
    .select('id');
  if (error) throw error;
  await markFocusAddedNotificationsReadForStudent(fpRow?.user_id).catch(() => {});
  return (changed?.length ?? 0) > 0;
}

export async function deletePendingFocusPoint(fpId) {
  const { data: fpRow } = await supabase
    .from('focus_points')
    .select('user_id')
    .eq('id', fpId)
    .maybeSingle();
  const { data: changed, error } = await supabase
    .from('focus_points')
    .update({ is_deleted: true, status: 'past' })
    .eq('id', fpId)
    .eq('status', 'pending_coach')
    .select('id');
  if (error) throw error;
  await markFocusAddedNotificationsReadForStudent(fpRow?.user_id).catch(() => {});
  return (changed?.length ?? 0) > 0;
}

export async function rejectPendingFocusPoint({ fpId, studentId, fpName, reason }) {
  const { data: changed, error } = await supabase
    .from('focus_points')
    .update({ is_deleted: true, status: 'past' })
    .eq('id', fpId)
    .eq('status', 'pending_coach')
    .select('id');
  if (error) throw error;
  await markFocusAddedNotificationsReadForStudent(studentId).catch(() => {});
  // Already handled elsewhere: no "declined" notice for a point the student has.
  if (!changed?.length) return false;

  const trimmedReason = (reason || '').trim();
  const { error: notifErr } = await supabase.from('notifications').insert({
    user_id: studentId,
    type: 'focus_point_rejected',
    title: 'Focus point declined by your coach',
    body: trimmedReason
      ? `"${fpName}" — ${trimmedReason}`
      : `Your coach declined "${fpName}".`,
    data: { focus_point_name: fpName, reason: trimmedReason || null },
  });
  if (notifErr) {
    console.warn('[rejectPendingFocusPoint] notification insert failed:', notifErr.message);
  }
  return true;
}

export async function approveAllPendingForStudent(studentId) {
  // Load pending FPs to partition by attendance — group FPs for a class the
  // student didn't confirm should be dropped, not published.
  // Only what the coach can see and act on: open for review (a deadline — the
  // class has opened), not an "other" point. A point the dancer marked "I'm not
  // sure it's mine" (no deadline) needs a decision of its own, never a bulk yes.
  // Nor a couple lesson's point: who it is for is the coach's call first
  // (Action needed ▸ "Who is each one for?").
  const { data: rows, error: readErr } = await supabase
    .from('focus_points')
    .select('id, user_id, group_fp, source_class_input_id, source_class_input:source_class_input_id(lesson_type)')
    .eq('user_id', studentId)
    .eq('status', 'pending_coach')
    .eq('is_deleted', false)
    .eq('is_other', false)
    .not('coach_review_deadline', 'is', null);
  if (readErr) throw readErr;
  const pending = (rows || []).filter((fp) => {
    const src = Array.isArray(fp.source_class_input) ? fp.source_class_input[0] : fp.source_class_input;
    return src?.lesson_type !== 'couple';
  });
  if (pending.length === 0) {
    await markFocusAddedNotificationsReadForStudent(studentId).catch(() => {});
    return;
  }

  const attendedKeys = await loadAttendedKeys(pending);
  const toDrop = pending.filter(fp => fpAttendanceMissing(fp, attendedKeys)).map(fp => fp.id);
  const toPublish = pending.filter(fp => !fpAttendanceMissing(fp, attendedKeys)).map(fp => fp.id);

  if (toPublish.length > 0) {
    const { error } = await supabase
      .from('focus_points')
      .update({ status: 'active', coach_review_deadline: null })
      .in('id', toPublish)
      .eq('status', 'pending_coach');
    if (error) throw error;
  }
  if (toDrop.length > 0) {
    const { error } = await supabase
      .from('focus_points')
      .update({ is_deleted: true, status: 'past', coach_review_deadline: null })
      .in('id', toDrop)
      .eq('status', 'pending_coach');
    if (error) throw error;
  }
  await markFocusAddedNotificationsReadForStudent(studentId).catch(() => {});
}

export async function autoPublishExpiredFPs() {
  try {
    const coachId = await getCoachId();
    const { data: requests } = await supabase
      .from('coach_requests')
      .select('student_id')
      .eq('coach_id', coachId)
      .eq('status', 'accepted');
    const studentIds = (requests ?? []).map(r => r.student_id);
    if (studentIds.length === 0) return;

    const now = new Date().toISOString();
    const { data: expired } = await supabase
      .from('focus_points')
      .select('id, user_id, group_fp, source_class_input_id')
      .eq('status', 'pending_coach')
      .eq('is_deleted', false)
      .lte('coach_review_deadline', now)
      .in('user_id', studentIds);

    const attendedKeys = await loadAttendedKeys(expired ?? []);
    for (const fp of expired ?? []) {
      if (fpAttendanceMissing(fp, attendedKeys)) {
        await supabase.from('focus_points').update({ is_deleted: true, status: 'past', coach_review_deadline: null }).eq('id', fp.id);
      } else {
        await supabase.from('focus_points').update({ status: 'active', coach_review_deadline: null }).eq('id', fp.id);
      }
    }
  } catch (err) {
    console.error('[autoPublishExpiredFPs]', err);
  }
}

// ─── Activity Feed ────────────────────────────────────────────────────────────

export async function getCoachActivityFeed() {
  const coachId = await getCoachId();
  const fourteenDaysAgo = new Date(Date.now() - 14 * 86400000).toISOString();

  // Get all accepted students via coach_requests
  const { data: requests } = await supabase
    .from('coach_requests')
    .select('student_id, users!coach_requests_student_id_fkey(id, name)')
    .eq('coach_id', coachId)
    .eq('status', 'accepted');

  if (!requests || requests.length === 0) return [];

  const students = (requests || []).map(r => r.users).filter(Boolean);
  const studentIds = students.map(s => s.id);
  const studentMap = Object.fromEntries(students.map(s => [s.id, s.name]));

  // Fetch ALL class_inputs to compute last class per student (and as class events).
  // We cap the window wide enough (60 days) to handle stale fallback correctly.
  const sixtyDaysAgo = new Date(Date.now() - 60 * 86400000).toISOString();
  const { data: allClasses } = await supabase
    .from('class_inputs')
    .select('id, user_id, student_id, created_at, title, dance, class_summary, lesson_type, focus_points!focus_points_class_input_id_fkey(id, name, status)')
    .or(`user_id.in.(${studentIds.join(',')}),student_id.in.(${studentIds.join(',')})`)
    .eq('is_deleted', false)
    .gte('created_at', sixtyDaysAgo)
    .order('created_at', { ascending: false })
    .limit(100);

  // Per-student: most recent class date (resolve student from user_id or student_id)
  const feedStudentIdSet = new Set(studentIds);
  const lastClassByStudent = {};
  for (const c of allClasses || []) {
    const sid = feedStudentIdSet.has(c.user_id) ? c.user_id
              : feedStudentIdSet.has(c.student_id) ? c.student_id
              : null;
    if (sid && !lastClassByStudent[sid]) lastClassByStudent[sid] = c.created_at;
  }

  // Query floor: earliest "last class" across all students, or 14 days ago if none.
  const lastClassValues = Object.values(lastClassByStudent);
  const earliestLastClass = lastClassValues.length > 0
    ? lastClassValues.reduce((min, d) => (d < min ? d : min))
    : null;
  const queryFloor =
    earliestLastClass && earliestLastClass < fourteenDaysAgo
      ? earliestLastClass
      : fourteenDaysAgo;

  const [{ data: sessions }, { data: messages }] = await Promise.all([
    supabase
      .from('practice_logs')
      .select('id, student_id, started_at, completed_at, focus_point_id')
      .in('student_id', studentIds)
      .not('completed_at', 'is', null)
      .gte('started_at', queryFloor)
      .order('started_at', { ascending: false })
      .limit(60),
    supabase
      .from('coach_messages')
      .select('id, student_id, created_at')
      .eq('coach_id', coachId)
      .eq('status', 'pending')
      .in('student_id', studentIds)
      .gte('created_at', queryFloor)
      .order('created_at', { ascending: false })
      .limit(30),
  ]);

  // Batch-load focus point names for all referenced focus_point_ids
  const focusIds = [...new Set((sessions || []).map(s => s.focus_point_id).filter(Boolean))];
  let focusMap = {};
  if (focusIds.length > 0) {
    const { data: fps } = await supabase
      .from('focus_points')
      .select('id, name')
      .in('id', focusIds);
    focusMap = Object.fromEntries((fps || []).map(f => [f.id, f.name]));
  }

  const events = [
    ...(sessions || []).map(s => ({
      id: s.id,
      studentId: s.student_id,
      studentName: studentMap[s.student_id] || 'Student',
      type: 'training',
      date: new Date(s.started_at),
      durationMin: s.completed_at
        ? Math.round((new Date(s.completed_at) - new Date(s.started_at)) / 60000)
        : null,
      focusPointId: s.focus_point_id || null,
      focusName: s.focus_point_id ? focusMap[s.focus_point_id] || null : null,
    })),
    ...(allClasses || []).map(c => {
      const sid = feedStudentIdSet.has(c.user_id) ? c.user_id
                : feedStudentIdSet.has(c.student_id) ? c.student_id
                : c.user_id;
      return {
        id: c.id,
        studentId: sid,
        studentName: studentMap[sid] || 'Student',
        type: 'class',
        date: new Date(c.created_at),
        durationMin: null,
        title: c.title || null,
        dance: c.dance || null,
        classSummary: c.class_summary || null,
        lessonType: c.lesson_type || null,
        focusPoints: (c.focus_points || []).map(fp => fp.name).filter(Boolean),
      };
    }),
    ...(messages || []).map(m => ({
      id: m.id,
      studentId: m.student_id,
      studentName: studentMap[m.student_id] || 'Student',
      type: 'question',
      date: new Date(m.created_at),
      durationMin: null,
    })),
  ];

  // Filter per-student to only events AFTER (or at) that student's last class.
  // If a student has no class yet, fall back to the 14-day window.
  const fourteenDaysAgoMs = new Date(fourteenDaysAgo).getTime();
  const filtered = events.filter((e) => {
    const lc = lastClassByStudent[e.studentId];
    const ts = e.date.getTime();
    if (!lc) return ts >= fourteenDaysAgoMs;
    // Keep the class event itself and everything after it.
    return ts >= new Date(lc).getTime();
  });

  return filtered.sort((a, b) => b.date - a.date);
}

// ─── Coach Notes ─────────────────────────────────────────────────────────────
//
// Notes authored by the coach. Re-uses the existing `notes` table (created
// for students) but adds the `linked_student_id` and `linked_class_input_id`
// columns so a note can be attached to a student and/or a class.

export async function getCoachNotes() {
  const coachId = await getCoachId();
  const { data: notes } = await supabase
    .from('notes')
    .select('id, title, content, video_clips, linked_student_id, linked_class_input_id, created_at, updated_at')
    .eq('user_id', coachId)
    .eq('is_deleted', false)
    .order('updated_at', { ascending: false });

  if (!notes || notes.length === 0) return [];

  const studentIds = [...new Set(notes.map(n => n.linked_student_id).filter(Boolean))];
  let studentMap = {};
  if (studentIds.length > 0) {
    const { data: students } = await supabase
      .from('users')
      .select('id, name, avatar_url')
      .in('id', studentIds);
    (students || []).forEach(s => {
      studentMap[s.id] = { id: s.id, name: s.name, photoUrl: s.avatar_url };
    });
  }

  const classIds = [...new Set(notes.map(n => n.linked_class_input_id).filter(Boolean))];
  let classMap = {};
  if (classIds.length > 0) {
    const { data: classes } = await supabase
      .from('class_inputs')
      .select('id, title, ai_primary_focus, lesson_type, created_at')
      .in('id', classIds);
    (classes || []).forEach(c => {
      classMap[c.id] = {
        id: c.id,
        title: c.title || c.ai_primary_focus || 'Lesson',
        lessonType: c.lesson_type || null,
        createdAt: c.created_at,
      };
    });
  }

  return notes.map(n => ({
    ...n,
    linkedStudent: n.linked_student_id ? studentMap[n.linked_student_id] || null : null,
    linkedClass: n.linked_class_input_id ? classMap[n.linked_class_input_id] || null : null,
  }));
}

export async function getCoachNoteById(id) {
  const { data } = await supabase
    .from('notes')
    .select('*')
    .eq('id', id)
    .single();
  if (!data) return null;
  if (data.linked_student_id) {
    const { data: student } = await supabase
      .from('users')
      .select('id, name, avatar_url')
      .eq('id', data.linked_student_id)
      .maybeSingle();
    if (student) {
      data.linkedStudent = { id: student.id, name: student.name, photoUrl: student.avatar_url };
    }
  }
  if (data.linked_class_input_id) {
    const { data: cls } = await supabase
      .from('class_inputs')
      .select('id, title, ai_primary_focus, lesson_type, created_at')
      .eq('id', data.linked_class_input_id)
      .maybeSingle();
    if (cls) {
      data.linkedClass = {
        id: cls.id,
        title: cls.title || cls.ai_primary_focus || 'Lesson',
        lessonType: cls.lesson_type || null,
        createdAt: cls.created_at,
      };
    }
  }
  return data;
}

export async function saveCoachNote(note) {
  const coachId = await getCoachId();
  const {
    id,
    user_id,
    created_at,
    linkedStudent,
    linkedClass,
    ...rest
  } = note;

  if (id) {
    const { data: existing } = await supabase
      .from('notes')
      .select('id')
      .eq('id', id)
      .maybeSingle();
    if (existing) {
      await supabase.from('notes').update(rest).eq('id', id);
      return id;
    }
  }

  const { data } = await supabase
    .from('notes')
    .insert({ ...rest, user_id: coachId })
    .select('id')
    .single();
  return data?.id;
}

export async function deleteCoachNote(id) {
  await supabase.from('notes').update({ is_deleted: true }).eq('id', id);
}

export async function getCoachNotesForStudent(studentId) {
  const coachId = await getCoachId();
  const { data } = await supabase
    .from('notes')
    .select('id, title, content, video_clips, created_at, updated_at')
    .eq('user_id', coachId)
    .eq('linked_student_id', studentId)
    .eq('is_deleted', false)
    .order('updated_at', { ascending: false });
  return data || [];
}

// ─── Coach Classes ───────────────────────────────────────────────────────────

// How long a recorded class ran, from its class_recordings rows: the mic
// file's length (DJI imports) or the recording's start → end. The longest row
// wins and a row is capped at 3 h, as the server's lesson_minutes does, so a
// recording left open for days doesn't read as a marathon. null = unknown.
const RECORDING_COLUMNS = 'class_input_id, started_at, ended_at, mic_file_duration_sec';
function recordingMinutes(r) {
  let min = null;
  if (r.mic_file_duration_sec > 0) min = r.mic_file_duration_sec / 60;
  else if (r.started_at && r.ended_at) {
    const ms = new Date(r.ended_at) - new Date(r.started_at);
    if (ms > 0) min = ms / 60000;
  }
  return min == null ? null : Math.min(180, min);
}
function minutesByClassInput(rows) {
  const out = {};
  for (const r of rows || []) {
    const min = recordingMinutes(r);
    if (min != null) out[r.class_input_id] = Math.max(out[r.class_input_id] || 0, min);
  }
  return out;
}

// Total minutes coached, summed across all class_recordings rows that
// belong to this coach's class_inputs. Classes with no recording don't
// contribute. Returns minutes (Number); the UI rounds to hours.
export async function getTotalCoachedMinutes() {
  const coachId = await getCoachId();
  const { data: classes } = await supabase
    .from('class_inputs')
    .select('id, lesson_type')
    .eq('user_id', coachId)
    .eq('is_deleted', false);
  const list = classes || [];
  if (list.length === 0) return 0;

  // Real recorded durations, when a class was captured with the recorder.
  // (It read a duration_ms column that doesn't exist, so the query failed and
  // every class fell back to the estimate.)
  const ids = list.map((c) => c.id);
  const recordings = [];
  for (let i = 0; i < ids.length; i += 150) {
    const { data } = await supabase.from('class_recordings').select(RECORDING_COLUMNS).in('class_input_id', ids.slice(i, i + 150));
    recordings.push(...(data || []));
  }
  const recMinByClass = minutesByClassInput(recordings);

  // Manually-logged classes (no recording, or zero-length) still count toward
  // coached hours — estimated at a typical lesson length per type. Hours were
  // stuck at 0 for coaches who log classes without recording audio.
  const DEFAULT_MIN = { private: 45, couple: 45, group: 60 };
  let totalMin = 0;
  for (const c of list) {
    const min = recMinByClass[c.id] || 0;
    totalMin += min > 0 ? min : (DEFAULT_MIN[c.lesson_type] ?? 45);
  }
  return Math.round(totalMin);
}

// Roster used by the StartClass landing screen — for each of the coach's
// students, returns the readiness % since their last private and the
// per-focus-point briefing (sessions practiced since that private, or
// staleness in days). Sorted by readiness desc.
//
// "Sessions since" is counted from the student's `lastPrivateClassDate`,
// which is already computed in `getMyStudents` (handles coach-created and
// student-logged classes via teacher_name match). Single batched query
// against `practice_logs`, no N+1.
export async function getStartClassRoster() {
  const students = await getMyStudents();
  if (!students || students.length === 0) {
    return { students: [], lastClassDuration: null };
  }
  const studentIds = students.map(s => s.id);

  // Per-student readiness (same source of truth as the student's own
  // profile/Train screen: focuses from the most recent private with usable
  // focus_points, train_target-based targets, capped done counts).
  // ONE batched round-trip (get_students_readiness runs get_lesson_readiness
  // per student server-side) instead of N parallel RPCs the free-tier pooler
  // serialized into a ~20s staircase on the Start-class roster.
  const readinessMap = await getStudentsReadiness(studentIds).catch(() => ({}));
  const readinessPerStudent = studentIds.map(id => readinessMap[id] || null);
  // NOTE: we intentionally do NOT fetch each student's last-class DURATION here.
  // It was two more sequential round-trips (class_inputs → class_recordings,
  // ~8s on the free-tier pooler) just to render a "· N min" label on the
  // roster card — not worth blocking the whole Start-class list on. Dropped.

  const enriched = students.map((s, idx) => {
    const r = readinessPerStudent[idx];
    const focuses = r?.focuses || [];

    // Days between the readiness class and now — used to flag stale focuses
    // (no progress + a week or more since the class).
    const daysSinceClass = r?.lastClassDate
      ? Math.floor((Date.now() - new Date(r.lastClassDate).getTime()) / 86400000)
      : null;

    const briefings = focuses.map(f => {
      const isStale = f.done === 0 && (daysSinceClass || 0) >= 7;
      return {
        id: f.focusPointId,
        name: f.name,
        tier: f.tier,
        sessionsSince: f.done,
        target: f.target,
        daysSinceLast: null,
        staleDays: isStale ? daysSinceClass : null,
        isStale,
      };
    });

    return {
      id: s.id,
      name: s.name,
      photoUrl: s.photoUrl,
      coachStyles: s.coachStyles || [],
      lastPrivateClassDate: r?.lastClassDate || s.lastPrivateClassDate,
      lastPrivateDurationMin: null,
      readiness: r?.percent ?? 0,
      briefings,
      status: s.status,
      consent_status: s.consent_status,
      age_check: s.age_check,
      age_review_pending: s.age_review_pending,
    };
  }).sort((a, b) => b.readiness - a.readiness);

  return { students: enriched };
}

// All classes the current coach has authored, newest first.
export async function getMyClasses() {
  const coachId = await getCoachId();
  const { data } = await supabase
    .from('class_inputs')
    .select('id, created_at, title, dance, lesson_type, status, class_summary, ai_primary_focus, ai_secondary_focus, student_id, student_ids, couple_id')
    .eq('user_id', coachId)
    .eq('is_deleted', false)
    .order('created_at', { ascending: false });

  if (!data || data.length === 0) return [];
  const ids = data.map((c) => c.id);
  const coupleIds = [...new Set(data.map((c) => c.couple_id).filter(Boolean))];

  // Who was in each class (private: the student; group: the recorded
  // students; couple: both dancers) and how long it ran, when it was recorded.
  // Ids go in batches so a long history doesn't overflow the request URL.
  const inBatches = async (table, columns) => {
    const out = [];
    for (let i = 0; i < ids.length; i += 150) {
      const { data: rows } = await supabase.from(table).select(columns).in('class_input_id', ids.slice(i, i + 150));
      out.push(...(rows || []));
    }
    return { data: out };
  };
  const [{ data: cisRows }, { data: recRows }, { data: coupleRows }] = await Promise.all([
    inBatches('class_input_students', 'class_input_id, student_id'),
    inBatches('class_recordings', RECORDING_COLUMNS),
    coupleIds.length
      ? supabase.from('couples').select('id, user_a_id, user_b_id').in('id', coupleIds)
      : Promise.resolve({ data: [] }),
  ]);

  const studentsByClass = {};
  const add = (classId, sid) => {
    if (!sid) return;
    const list = (studentsByClass[classId] ||= []);
    if (!list.includes(sid)) list.push(sid);
  };
  const coupleById = Object.fromEntries((coupleRows || []).map((c) => [c.id, c]));
  for (const c of data) {
    add(c.id, c.student_id);
    for (const sid of Array.isArray(c.student_ids) ? c.student_ids : []) add(c.id, sid);
    const cp = c.couple_id && coupleById[c.couple_id];
    if (cp) { add(c.id, cp.user_a_id); add(c.id, cp.user_b_id); }
  }
  for (const r of cisRows || []) add(r.class_input_id, r.student_id);

  const minutesByClass = minutesByClassInput(recRows);

  const studentIds = [...new Set(Object.values(studentsByClass).flat())];
  let studentMap = {};
  if (studentIds.length > 0) {
    const { data: users } = await supabase
      .from('users')
      .select('id, name, avatar_url')
      .in('id', studentIds);
    (users || []).forEach(u => {
      studentMap[u.id] = { id: u.id, name: u.name, photoUrl: u.avatar_url };
    });
  }

  return data.map(c => {
    const students = (studentsByClass[c.id] || []).map((id) => studentMap[id] || { id, name: 'Student', photoUrl: null });
    const min = minutesByClass[c.id];
    return {
      ...c,
      student: c.student_id ? studentMap[c.student_id] || null : null,
      students,
      durationMin: min != null ? Math.max(1, Math.round(min)) : null,
    };
  });
}

// Detailed view of a coach's class: summary, the recorded students with
// coach-attested attendance, the student's own response, and any notes the
// coach has linked to this class.
export async function getCoachClassDetail(classId) {
  const coachId = await getCoachId();

  const { data: cls } = await supabase
    .from('class_inputs')
    .select('id, user_id, student_id, created_at, title, dance, lesson_type, status, class_summary, summary_json, transcript, practice_point_1, practice_point_2, ai_primary_focus, ai_secondary_focus, focus_points!focus_points_class_input_id_fkey(id, name, is_other, status)')
    .eq('id', classId)
    .maybeSingle();
  if (!cls) return null;

  // Class recording(s), if any — the duration stat in the UI header. (It
  // selected a duration_ms column that doesn't exist, so no class ever showed
  // a duration.)
  const { data: recordingRows } = await supabase
    .from('class_recordings')
    .select(RECORDING_COLUMNS)
    .eq('class_input_id', classId);
  const recordingRow = recordingRows?.[0] || null;

  // Recorded students for this class (group classes only — private lessons
  // store the single student in class_inputs.student_id).
  const { data: cisRows } = await supabase
    .from('class_input_students')
    .select('id, student_id, attendance, responded_at, notified_at')
    .eq('class_input_id', classId);

  // Student's own self-reported response (yes/no).
  const { data: respRows } = await supabase
    .from('attendance_responses')
    .select('student_id, attended, responded_at')
    .eq('class_input_id', classId);

  const responseByStudent = {};
  (respRows || []).forEach(r => {
    responseByStudent[r.student_id] = {
      attended: r.attended,
      respondedAt: r.responded_at,
    };
  });

  // Resolve student profiles in a single batch.
  const studentIds = [
    ...new Set([
      ...(cisRows || []).map(r => r.student_id),
      cls.student_id,
    ].filter(Boolean)),
  ];
  let userMap = {};
  if (studentIds.length > 0) {
    const { data: users } = await supabase
      .from('users')
      .select('id, name, avatar_url, dance_style')
      .in('id', studentIds);
    (users || []).forEach(u => {
      userMap[u.id] = {
        id: u.id,
        name: u.name || 'Student',
        photoUrl: u.avatar_url || null,
        danceStyle: u.dance_style || null,
      };
    });
  }

  const attendees = (cisRows || [])
    .map(r => {
      const u = userMap[r.student_id] || { id: r.student_id, name: 'Student' };
      return {
        cisId: r.id,
        ...u,
        attendance: r.attendance || 'pending',
        respondedAt: r.responded_at,
        studentResponse: responseByStudent[r.student_id] || null,
      };
    })
    .sort((a, b) => (a.name || '').localeCompare(b.name || ''));

  // Linked notes — only those authored by the current coach, not deleted.
  const { data: noteRows } = await supabase
    .from('notes')
    .select('id, title, content, video_clips, updated_at, created_at, linked_student_id')
    .eq('linked_class_input_id', classId)
    .eq('user_id', coachId)
    .eq('is_deleted', false)
    .order('updated_at', { ascending: false });

  const linkedNotes = (noteRows || []).map(n => ({
    ...n,
    linkedStudent: n.linked_student_id ? userMap[n.linked_student_id] || null : null,
  }));

  // Counted focus points for this class (excluding "other" / placeholder).
  const focusCount = (cls.focus_points || [])
    .filter(fp => !fp.is_other && fp.status !== 'past')
    .length;

  const recordedMin = minutesByClassInput(recordingRows)[classId];
  const durationMin = recordedMin != null ? Math.max(1, Math.round(recordedMin)) : null;

  // Recorded = the class came in via the audio pipeline (transcript present
  // OR a class_recordings row exists for it).
  const recorded = !!cls.transcript || !!recordingRow;

  return {
    class: {
      ...cls,
      student: cls.student_id ? userMap[cls.student_id] || null : null,
      durationMin,
      recorded,
    },
    attendees,
    linkedNotes,
    focusCount,
  };
}

// Coach updates the attendance flag on an existing class_input_students row,
// or inserts a new row if the student wasn't recorded yet.
//
// When the new value is 'no' we mirror the student-side cleanup performed
// by the attendance-response edge function: any focus points assigned to
// this student from this class get soft-deleted. Idempotent — if there
// were no FPs (or none assigned yet), the update is a no-op. The reverse
// path ('no' → 'yes') doesn't try to recreate FPs; the coach is warned
// about that in the UI before they confirm.
export async function setStudentAttendance(classInputId, studentId, attendance) {
  await supabase
    .from('class_input_students')
    .upsert(
      { class_input_id: classInputId, student_id: studentId, attendance },
      { onConflict: 'class_input_id,student_id' },
    );

  if (attendance === 'no') {
    await supabase
      .from('focus_points')
      .update({ is_deleted: true, status: 'past' })
      .eq('source_class_input_id', classInputId)
      .eq('user_id', studentId)
      .eq('is_deleted', false);
  }
}

// Remove a student from the class entirely.
export async function removeStudentFromClass(classInputId, studentId) {
  await supabase
    .from('class_input_students')
    .delete()
    .eq('class_input_id', classInputId)
    .eq('student_id', studentId);
}

// Notes authored by the coach that aren't yet linked to any class — used
// when the coach wants to attach an existing note to a class from the
// class detail screen.
export async function getCoachUnlinkedNotes() {
  const coachId = await getCoachId();
  const { data } = await supabase
    .from('notes')
    .select('id, title, content, updated_at, created_at, linked_student_id')
    .eq('user_id', coachId)
    .eq('is_deleted', false)
    .is('linked_class_input_id', null)
    .order('updated_at', { ascending: false });
  return data || [];
}

export async function linkNoteToClass(noteId, classInputId) {
  await supabase
    .from('notes')
    .update({ linked_class_input_id: classInputId })
    .eq('id', noteId);
}

export async function unlinkNoteFromClass(noteId) {
  await supabase
    .from('notes')
    .update({ linked_class_input_id: null })
    .eq('id', noteId);
}

// "More focus points": the bonus points still locked for a student's latest
// lesson (the lesson of `baseFocusPointId`, one of its base points). The coach
// reads locked rows under RLS; the dancer never does. Read-only. [] on an older
// server (no status 'locked', no focus_role) or on any error.
export async function getLockedBonusPoints(studentId, baseFocusPointId) {
  if (!studentId || !baseFocusPointId) return [];
  const { data: base, error: e1 } = await supabase
    .from('focus_points')
    .select('class_input_id')
    .eq('id', baseFocusPointId)
    .maybeSingle();
  if (e1 || !base?.class_input_id) return [];
  const { data, error } = await supabase
    .from('focus_points')
    .select('id, name, focus_rank, train_target')
    .eq('user_id', studentId)
    .eq('class_input_id', base.class_input_id)
    .eq('status', 'locked')
    .eq('focus_role', 'bonus')
    .order('focus_rank', { ascending: true, nullsFirst: false });
  if (error) return [];
  return (data || []).map((f) => ({ id: f.id, name: f.name, target: f.train_target ?? 2 }));
}
