import { supabase } from '../services/supabase/client';
import { categoryFromStyle, categoryFromDances } from '../utils/danceCategory';

// The signed-in account. Use this only where the ACCOUNT is what matters —
// sign-out, push tokens, anything keyed to auth itself.
export async function getAuthUserId() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) throw new Error('Not authenticated');
  return session.user.id;
}

// Whose training this app is showing. For almost everyone that is themselves.
// A parent's account holds no training of its own — the dancers are their
// children — so it resolves to the one they are currently following, and every
// caller below (focus points, practice logs, readiness, the dashboard) reads
// the right person without knowing a guardian exists.
let _subjectId = null;
let _subjectFor = null;

supabase.auth.onAuthStateChange(() => { _subjectId = null; _subjectFor = null; });

export async function getUserId() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) throw new Error('Not authenticated');
  const authId = session.user.id;
  // Only a parent account pays for the lookup: the flag is written into the
  // auth metadata at sign-up, so everyone else short-circuits here.
  if (session.user.user_metadata?.account_for !== 'child') return authId;
  if (_subjectFor === authId && _subjectId) return _subjectId;
  const [{ data: me }, { data: kids }] = await Promise.all([
    supabase.from('users').select('active_child_id').eq('id', authId).maybeSingle(),
    supabase.from('guardians').select('child_id').eq('guardian_id', authId).order('created_at'),
  ]);
  // The stored choice wins, but only while it is still one of their children —
  // an unlinked child must never keep the app pointed at a stranger.
  const linked = (kids || []).map((r) => r.child_id);
  const chosen = me?.active_child_id && linked.includes(me.active_child_id)
    ? me.active_child_id
    : linked[0];
  // No child yet (a sign-up still creating one): answer self, but don't keep
  // that answer — the next read should find the child.
  if (!chosen) return authId;
  _subjectFor = authId;
  _subjectId = chosen;
  return _subjectId;
}

// Called when the guardian switches child, so the next read resolves again.
// The version lets a mounted screen notice it now shows someone else.
let _subjectVersion = 0;
export function clearSubjectCache() { _subjectId = null; _subjectFor = null; _subjectVersion += 1; }
export function subjectVersion() { return _subjectVersion; }

// ─── In-memory cache (speeds up stack screens that reuse tab data) ───────────
const _cache = {};
const CACHE_TTL = 60000; // 60s — long enough that tab switches & back-nav feel instant.
// Critical mutations call invalidateCache(key) explicitly, so we don't need a tight TTL.

function cached(key, fetcher, ttl = CACHE_TTL) {
  return async function (...args) {
    const entry = _cache[key];
    if (entry && Date.now() - entry.ts < ttl) return entry.data;
    const data = await fetcher(...args);
    _cache[key] = { data, ts: Date.now() };
    return data;
  };
}

export function invalidateCache(key) {
  if (key) delete _cache[key];
  else Object.keys(_cache).forEach((k) => delete _cache[k]);
}

// ─── User ────────────────────────────────────────────────────────────────────

export async function getUser() {
  const userId = await getUserId();
  const { data } = await supabase
    .from('users')
    .select('*, studio:studios!users_studio_id_fkey(id, name)')
    .eq('id', userId)
    .single();
  return data;
}

// The signed-in account's own row. For everyone but a guardian this is the
// same row getUser() returns; for a guardian it is the parent rather than the
// dancer, which is what "your account" has to mean on a settings screen.
export async function getAccountUser() {
  const authId = await getAuthUserId();
  const { data } = await supabase.from('users').select('id, name, email, account_for').eq('id', authId).maybeSingle();
  return data || null;
}

// Renames the ACCOUNT, never the dancer. A parent editing "your account" must
// not silently rename their child.
export async function saveAccountName(name) {
  const authId = await getAuthUserId();
  const { error } = await supabase.from('users').update({ name }).eq('id', authId);
  if (error) throw error;
}

export async function saveUserProfile({ name, studio_id, dance_style }) {
  const userId = await getUserId();
  await supabase.from('users').update({ name, studio_id, dance_style }).eq('id', userId);
}

// Student preferences surfaced on Profile > Settings. Partial patch: pass only
// the keys that changed.
export async function saveUserPreferences(patch) {
  const userId = await getUserId();
  const allowed = ['weekly_goal_minutes', 'notify_practice_reminders', 'notify_lesson_ready', 'notification_prefs'];
  const body = {};
  for (const k of allowed) if (patch[k] !== undefined) body[k] = patch[k];
  if (!Object.keys(body).length) return;
  const { error } = await supabase.from('users').update(body).eq('id', userId);
  if (error) throw error;
}

export async function updateUserSummary(summary) {
  const userId = await getUserId();
  await supabase
    .from('users')
    .update({ current_summary: summary })
    .eq('id', userId);
}

export async function getUserSummary() {
  const userId = await getUserId();
  const { data } = await supabase
    .from('users')
    .select('current_summary')
    .eq('id', userId)
    .single();
  return data?.current_summary || null;
}

// ─── AI Coach Context ─────────────────────────────────────────────────────────

async function _getTeacherContextForAI() {
  const { data, error } = await supabase.functions.invoke('get-teacher-context');
  if (error) throw error;
  return data;
}
// 2 min TTL — heavy payload (transcripts, knowledge base), pre-warmed from HomeScreen
export const getTeacherContextForAI = cached('teacherContext', _getTeacherContextForAI, 120000);

// ─── Class Inputs ────────────────────────────────────────────────────────────

async function _getClassInputs() {
  const userId = await getUserId();
  const { data, error } = await supabase
    .from('class_inputs')
    .select('*, focus_points!focus_points_class_input_id_fkey(id, name, subtitle, context, drill, dance, tier, status, is_deleted, is_other)')
    .not('is_deleted', 'is', true)
    .order('created_at', { ascending: false });

  if (error) console.warn('[getClassInputs] error:', error.message);

  const inputs = data || [];

  // Lessons still with the coach. A dancer can't read points that were not
  // sent, so the server says which lessons hold some (lessons_waiting); where
  // that isn't there yet, the points in the rows answer as before.
  const { data: waitingIds } = inputs.length
    ? await supabase.rpc('lessons_waiting', { p_ids: inputs.map((i) => i.id) }).then((r) => r, () => ({ data: null }))
    : { data: null };
  const waiting = new Set(waitingIds || []);

  // Batch-resolve teacher name from user_id for classes missing teacher_name
  const missingIds = [...new Set(
    inputs.filter(i => !i.teacher_name && i.user_id).map(i => i.user_id)
  )];
  let userNameMap = {};
  if (missingIds.length > 0) {
    const { data: users } = await supabase
      .from('users')
      .select('id, name')
      .in('id', missingIds);
    userNameMap = Object.fromEntries((users || []).map(u => [u.id, u.name]));
  }

  return inputs.map(i => {
    const hasPendingFPs = waiting.has(i.id) || (i.focus_points ?? []).some(fp => fp.status === 'pending_coach');
    const isProcessing   = i.status === 'processing' || i.status === 'extracted' || i.status === 'pending';
    const deadline       = (hasPendingFPs || isProcessing)
      ? new Date(new Date(i.created_at).getTime() + 18 * 60 * 60 * 1000).toISOString()
      : null;
    return {
      ...i,
      _teacher_fallback: !i.teacher_name ? (userNameMap[i.user_id] || null) : null,
      _pendingDeadline:  deadline,
      _hasPendingFPs:    hasPendingFPs,
    };
  });
}
export const getClassInputs = cached('classInputs', _getClassInputs);

// Minutes each lesson ran, from its recording — { [classInputId]: minutes }.
// Recordings are the coach's to read, so this goes through lesson_minutes,
// which returns minutes only, for lessons the caller can already see. Lessons
// without a recording (logged by hand) are simply absent.
export async function getLessonMinutes(classInputIds) {
  const ids = (classInputIds || []).filter(Boolean);
  if (ids.length === 0) return {};
  const { data, error } = await supabase.rpc('lesson_minutes', { p_ids: ids });
  if (error || !data) return {};
  return Object.fromEntries(data.map((r) => [r.class_input_id, r.minutes]));
}

export async function respondToAttendance(classInputId, attended) {
  const { data, error } = await supabase.functions.invoke('attendance-response', {
    body: { class_input_id: classInputId, attended: attended === 'yes' || attended === true },
  });
  console.log('[respondToAttendance] result:', data, error);
  if (error) throw error;
}

export async function saveClassInput(input) {
  const userId = await getUserId();
  const { data, error } = await supabase
    .from('class_inputs')
    // status/user_id/is_deleted come AFTER the spread so a caller-supplied
    // field can't override the intended values (new class inputs are always
    // 'pending' and owned by the current user).
    .insert({ ...input, status: 'pending', user_id: userId, is_deleted: false })
    .select('id')
    .single();
  if (error) throw error;
  invalidateCache('classInputs');
  return data?.id;
}

export async function deleteClassInput(id) {
  await supabase
    .from('class_inputs')
    .update({ is_deleted: true })
    .eq('id', id);
  invalidateCache('classInputs');
}

export async function getRecentClassInputs(limit = 3) {
  const userId = await getUserId();
  const { data } = await supabase
    .from('class_inputs')
    .select('*')
    .eq('user_id', userId)
    .not('is_deleted', 'is', true)
    .order('created_at', { ascending: false })
    .limit(limit);
  return data || [];
}

export async function getSessionsThisWeek() {
  const userId = await getUserId();
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  const { data } = await supabase
    .from('class_inputs')
    .select('id')
    .or(`user_id.eq.${userId},student_id.eq.${userId}`)
    .not('is_deleted', 'is', true)
    .gte('created_at', weekAgo);
  return (data || []).length;
}

// ─── AI Coach Chats ───────────────────────────────────────────────────────────

export async function loadAIChat(focusPointId) {
  const userId = await getUserId();
  const { data } = await supabase
    .from('focus_ai_chats')
    .select('messages')
    .eq('student_id', userId)
    .eq('focus_point_id', focusPointId)
    .single();
  return data?.messages || [];
}

export async function saveAIChat(focusPointId, messages) {
  const userId = await getUserId();
  await supabase
    .from('focus_ai_chats')
    .upsert(
      { student_id: userId, focus_point_id: focusPointId, messages, updated_at: new Date().toISOString() },
      { onConflict: 'student_id,focus_point_id' }
    );
}

export async function getTrainingSessionsThisWeek() {
  const userId = await getUserId();
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  const { data } = await supabase
    .from('practice_logs')
    .select('id')
    .eq('student_id', userId)
    .gte('started_at', weekAgo)
    .not('completed_at', 'is', null);
  return (data || []).length;
}

// Returns completed practice_logs for the current calendar month (used by
// the LogScreen monthly heatmap).
export async function getTrainingSessionsThisMonth() {
  try {
    const userId = await getUserId();
    const now = new Date();
    const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const firstOfNextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const { data } = await supabase
      .from('practice_logs')
      .select('id, started_at, completed_at, feeling, focus_point_id')
      .eq('student_id', userId)
      .gte('started_at', firstOfMonth.toISOString())
      .lt('started_at', firstOfNextMonth.toISOString())
      .not('completed_at', 'is', null);
    return data || [];
  } catch {
    return [];
  }
}

export async function getTrainingDaysThisWeek() {
  try {
    const userId = await getUserId();
    const now = new Date();
    const mondayOffset = (now.getDay() + 6) % 7;
    const monday = new Date(now);
    monday.setDate(now.getDate() - mondayOffset);
    monday.setHours(0, 0, 0, 0);
    const { data } = await supabase
      .from('practice_logs')
      .select('started_at')
      .eq('student_id', userId)
      .gte('started_at', monday.toISOString())
      .not('completed_at', 'is', null);
    const days = new Set();
    for (const row of data || []) {
      const idx = (new Date(row.started_at).getDay() + 6) % 7; // Mon=0…Sun=6
      days.add(idx);
    }
    return days;
  } catch {
    return new Set();
  }
}

export async function getWeekActivity() {
  try {
    const userId = await getUserId();
    const now = new Date();
    const mondayOffset = (now.getDay() + 6) % 7;
    const monday = new Date(now);
    monday.setDate(now.getDate() - mondayOffset);
    monday.setHours(0, 0, 0, 0);
    const mondayISO = monday.toISOString();
    const [{ data: sessions }, { data: classes }, { data: focusPoints }] = await Promise.all([
      supabase
        .from('practice_logs')
        .select('id, started_at, feeling, focus_point_id')
        .eq('student_id', userId)
        .gte('started_at', mondayISO)
        .not('completed_at', 'is', null),
      supabase
        .from('class_inputs')
        .select('id, created_at, title, practice_point_1, ai_primary_focus, lesson_type')
        .or(`user_id.eq.${userId},student_id.eq.${userId}`)
        .not('is_deleted', 'is', true)
        .gte('created_at', mondayISO),
      supabase
        .from('focus_points')
        .select('id, name')
        .eq('user_id', userId),
    ]);
    const focusMap = {};
    for (const fp of focusPoints || []) focusMap[fp.id] = fp.name;
    const activity = {};
    for (const s of sessions || []) {
      const idx = (new Date(s.started_at).getDay() + 6) % 7;
      if (!activity[idx]) activity[idx] = { sessions: [], classes: [] };
      activity[idx].sessions.push({ ...s, focusName: focusMap[s.focus_point_id] || null });
    }
    for (const c of classes || []) {
      const idx = (new Date(c.created_at).getDay() + 6) % 7;
      if (!activity[idx]) activity[idx] = { sessions: [], classes: [] };
      activity[idx].classes.push(c);
    }
    return activity;
  } catch {
    return {};
  }
}

// ─── Focus Points ────────────────────────────────────────────────────────────

export async function getFocusPoints() {
  const userId = await getUserId();
  const { data } = await supabase
    .from('focus_points')
    .select('*')
    .eq('user_id', userId)
    .eq('is_deleted', false)
    .eq('is_archived', false)
    .eq('status', 'active')
    .eq('is_other', false)
    .order('created_at', { ascending: true });
  return data || [];
}

// One of the user's focus points by id, whatever its status. A retired ("past")
// focus point can still be trained again, and getFocusPoints() only lists the
// active ones.
export async function getFocusPointById(id) {
  if (!id) return null;
  const userId = await getUserId();
  const { data } = await supabase
    .from('focus_points')
    .select('*')
    .eq('id', id)
    .eq('user_id', userId)
    .eq('is_deleted', false)
    .maybeSingle();
  return data || null;
}

export async function saveFocusPoint(fp) {
  const userId = await getUserId();
  if (fp.id) {
    const { data: existing } = await supabase
      .from('focus_points')
      .select('id')
      .eq('id', fp.id)
      .single();

    if (existing) {
      const { id, user_id, created_at, ...updates } = fp;
      await supabase
        .from('focus_points')
        .update(updates)
        .eq('id', fp.id);
      return fp.id;
    }
  }

  const { id, ...rest } = fp;
  const { data } = await supabase
    .from('focus_points')
    .insert({ ...rest, user_id: userId })
    .select('id')
    .single();

  return data?.id;
}

export async function archiveFocusPoint(id) {
  await supabase
    .from('focus_points')
    .update({ is_archived: true })
    .eq('id', id);
}

export async function getClassInputsForFocus(focusName) {
  const userId = await getUserId();
  const { data } = await supabase
    .from('class_inputs')
    .select('id, created_at, practice_point_1, practice_point_2, priority_score_1, priority_score_2, class_summary, ai_primary_focus, ai_secondary_focus')
    .eq('user_id', userId)
    .not('is_deleted', 'is', true)
    .or(`ai_primary_focus.eq.${focusName},ai_secondary_focus.eq.${focusName}`)
    .order('created_at', { ascending: false })
    .limit(5);
  return data || [];
}

export async function getFocusTrainedCount() {
  const userId = await getUserId();
  const { data } = await supabase
    .from('practice_logs')
    .select('focus_point_id')
    .eq('student_id', userId)
    .not('completed_at', 'is', null)
    .not('focus_point_id', 'is', null);
  const ids = new Set((data || []).map(r => r.focus_point_id));
  return ids.size;
}

export async function getFocusTrainedThisWeek() {
  const userId = await getUserId();
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  const { data } = await supabase
    .from('practice_logs')
    .select('focus_point_id')
    .eq('student_id', userId)
    .gte('started_at', weekAgo)
    .not('completed_at', 'is', null)
    .not('focus_point_id', 'is', null);
  const ids = new Set((data || []).map(r => r.focus_point_id));
  return ids.size;
}

export async function getTopFocusPointsWithCounts(n = 3) {
  const userId = await getUserId();
  const [points, sessions] = await Promise.all([
    getFocusPoints(),
    supabase
      .from('practice_logs')
      .select('focus_point_id')
      .eq('student_id', userId)
      .not('completed_at', 'is', null)
      .not('focus_point_id', 'is', null)
      .then(({ data }) => data || []),
  ]);

  const counts = {};
  for (const s of sessions) {
    if (s.focus_point_id) counts[s.focus_point_id] = (counts[s.focus_point_id] || 0) + 1;
  }

  return [...points]
    .sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0))
    .slice(0, n)
    .map(p => ({ ...p, count: counts[p.id] || 0 }));
}

// ─── Day streak (consecutive days with a completed practice_log) ─────────────
function _dayKey(d) {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export async function getDayStreak() {
  const userId = await getUserId();
  // Pull recent completions (90 days is more than enough for any reasonable streak)
  const since = new Date(Date.now() - 90 * 86400000).toISOString();
  const { data } = await supabase
    .from('practice_logs')
    .select('completed_at')
    .eq('student_id', userId)
    .not('completed_at', 'is', null)
    .gte('completed_at', since);

  const days = new Set();
  for (const r of data || []) days.add(_dayKey(new Date(r.completed_at)));

  // Walk back from today; if no log today, allow yesterday as the anchor
  // so the streak doesn't reset until 24h after the last activity.
  const today = new Date();
  let cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (!days.has(_dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);

  let streak = 0;
  while (days.has(_dayKey(cursor))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

// ─── Profile statistics mini-card ────────────────────────────────────────────
// All-time best daily streak + total minutes trained this calendar month, in a
// single query. Best streak = the longest run of consecutive calendar days
// that each have ≥1 completed practice_log (DST-safe via UTC day ordinals).
export async function getProfileActivityStats() {
  try {
    const userId = await getUserId();
    const { data } = await supabase
      .from('practice_logs')
      .select('started_at, duration_minutes')
      .eq('student_id', userId)
      .not('completed_at', 'is', null);
    const logs = data || [];

    const now = new Date();
    const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    let monthMinutes = 0;
    const dayKeys = new Set();
    for (const l of logs) {
      const d = new Date(l.started_at);
      if (d >= firstOfMonth) monthMinutes += l.duration_minutes || 0;
      dayKeys.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
    }

    const dayNums = [...dayKeys]
      .map((k) => {
        const [y, m, d] = k.split('-').map(Number);
        return Math.floor(Date.UTC(y, m, d) / 86400000);
      })
      .sort((a, b) => a - b);
    let bestStreakDays = 0;
    let run = 0;
    let prev = null;
    for (const n of dayNums) {
      run = prev !== null && n - prev === 1 ? run + 1 : 1;
      if (run > bestStreakDays) bestStreakDays = run;
      prev = n;
    }

    return { bestStreakDays, monthMinutes };
  } catch {
    return { bestStreakDays: 0, monthMinutes: 0 };
  }
}

// ─── Lesson readiness ────────────────────────────────────────────────────────
// "How ready you are for your next private" — measured against the focus
// points extracted from your most recent private. Critical focuses need 3
// sessions, everything else needs 2. A session = ~7 min of training.
// The computation lives server-side in the get_lesson_readiness RPC (see the
// migration); the tier targets / SESSION_MINUTES constants moved there too.

// Pass `targetUserId` to inspect another student's readiness (coach view).
// Omit it to read the readiness of the currently authenticated user.
// `category` ('latin' | 'ballroom' | null) restricts to one style — the style
// is derived from each focus's `dance` array (danceCategory.focusMatchesCategory);
// null keeps the legacy all-styles behaviour. Untagged focuses match any style.
export async function getLessonReadiness(targetUserId = null, category = null) {
  const userId = targetUserId || (await getUserId());
  // One server-side round-trip instead of the old 4-query waterfall. Same
  // result shape { lastClassDate, focuses[], percent, minutesRemaining } | null.
  // SECURITY INVOKER → identical RLS to the inline queries it replaced (incl.
  // the coach-viewing-a-student case). See migration 20260612b_lesson_readiness_rpc.sql.
  const { data } = await supabase.rpc('get_lesson_readiness', {
    p_user: userId,
    p_category: category,
  });
  return data || null;
}

// Batch readiness for a list of students (coach roster) — one round-trip
// instead of N. Returns { [studentId]: readiness|null }.
// See supabase/migrations/20260612e_students_readiness_batch.sql.
export async function getStudentsReadiness(userIds, category = null) {
  if (!userIds || userIds.length === 0) return {};
  const { data } = await supabase.rpc('get_students_readiness', {
    p_users: userIds,
    p_category: category,
  });
  return data || {};
}

// ─── Student profile bundle ───────────────────────────────────────────────────
// One round-trip for the whole Profile screen — replaces ~15 parallel queries
// the free-tier pooler was serializing (measured 2→10s staircase). Returns
// { user, coachDefault/Latin/Ballroom, couple, incomingRequest, outgoingRequest,
//   inviteCode, readiness, coupleReadiness, coachQuestions, focusPoints,
//   classInputsCount, totalSessions, activityStats } | null.
// See supabase/migrations/20260612d_student_profile_bundle.sql.
// `category` ('latin' | 'ballroom' | null) scopes the readiness/coupleReadiness
// in the bundle to that dance style — Profile passes Train's last-selected style
// so a 2-style dancer's readiness matches the toggle instead of anchoring on the
// most-recent private of any style.
export async function getStudentProfileBundle(targetUserId = null, category = null) {
  const userId = targetUserId || (await getUserId());
  const { data } = await supabase.rpc('get_student_profile', { p_user: userId, p_category: category });
  return data || null;
}

// ─── Notes ───────────────────────────────────────────────────────────────────

async function _getNotes() {
  const userId = await getUserId();
  const { data } = await supabase
    .from('notes')
    .select('*')
    .eq('user_id', userId)
    .eq('is_deleted', false)
    .order('updated_at', { ascending: false });
  return data || [];
}
export const getNotes = cached('notes', _getNotes);

export async function getNoteById(id) {
  const { data } = await supabase
    .from('notes')
    .select('*')
    .eq('id', id)
    .single();
  return data || null;
}

export async function saveNote(note) {
  const userId = await getUserId();
  const { id, user_id, created_at, ...rest } = note;

  if (id) {
    const { data: existing } = await supabase
      .from('notes')
      .select('id')
      .eq('id', id)
      .single();

    if (existing) {
      await supabase
        .from('notes')
        .update(rest)
        .eq('id', id);
      invalidateCache('notes');
      return id;
    }
  }

  const { data } = await supabase
    .from('notes')
    .insert({ ...rest, user_id: userId })
    .select('id')
    .single();
  invalidateCache('notes');
  return data?.id;
}

export async function deleteNote(id) {
  await supabase
    .from('notes')
    .update({ is_deleted: true })
    .eq('id', id);
  invalidateCache('notes');
}

export async function getNotesLinkedToClass(classInputId) {
  const userId = await getUserId();
  const { data } = await supabase
    .from('notes')
    .select('*')
    .eq('user_id', userId)
    .eq('linked_class_input_id', classInputId)
    .eq('is_deleted', false);
  return data || [];
}

// ─── Coach Linking (student side) ─────────────────────────────────────────────

// Internal: link by invite code for a given category
async function _linkToCoachByCategory(userId, inviteCode, category) {
  const code = inviteCode.trim().toUpperCase();
  const coachIdField = category === 'latin' ? 'latin_coach_id' : 'ballroom_coach_id';

  const { data: coach } = await supabase
    // public.coach_directory carries what linking needs — no email, no token.
    .from('coach_directory')
    .select('id, name, role, dance_style, studio_id, studio_name')
    .eq('invite_code', code)
    .maybeSingle();

  if (!coach) throw new Error('Coach not found. Check the code and try again.');

  const { data: existing } = await supabase
    .from('coach_requests')
    .select('id, status')
    .eq('student_id', userId)
    .eq('coach_id', coach.id)
    .eq('category', category)
    .maybeSingle();

  if (existing) {
    if (existing.status === 'accepted') {
      await supabase.from('users').update({ [coachIdField]: coach.id }).eq('id', userId);
      return { coach: { ...coach, pending: false }, alreadyLinked: true };
    }
    if (existing.status === 'pending') return { coach: { ...coach, pending: true }, pending: true };
  }

  // Surface insert failures instead of silently returning pending=true. A
  // failed insert means NO row was written, so the on_coach_request_created
  // trigger never fires and the coach is never notified — the UI must not
  // pretend the request went through.
  const { error: reqErr } = await supabase.from('coach_requests').insert({
    student_id: userId,
    coach_id: coach.id,
    status: 'pending',
    category,
  });
  if (reqErr) throw new Error(reqErr.message || 'Could not send the request. Please try again.');

  return { coach: { ...coach, pending: true }, pending: true };
}

// For single-style students (Latin or Ballroom) — category derived from dance_style
export async function linkToCoachByCode(inviteCode) {
  const userId = await getUserId();
  const { data: me } = await supabase.from('users').select('dance_style').eq('id', userId).single();
  const category = categoryFromStyle(me?.dance_style);
  if (!category) throw new Error('Set your dance style before linking a coach.');
  return _linkToCoachByCategory(userId, inviteCode, category);
}

// For 'Latin & Ballroom' students — explicit category ('latin' | 'ballroom')
export async function linkToCoachByCodeForCategory(inviteCode, category) {
  const userId = await getUserId();
  return _linkToCoachByCategory(userId, inviteCode, category);
}

// For single-style students
export async function unlinkCoach() {
  const userId = await getUserId();
  const { data: me } = await supabase.from('users').select('dance_style').eq('id', userId).single();
  const category = categoryFromStyle(me?.dance_style);
  if (!category) return;
  const field = category === 'latin' ? 'latin_coach_id' : 'ballroom_coach_id';
  // Hard-delete the request row (any status) so the coach loses RLS access
  // and stops seeing the student. Then null the column on users for
  // belt-and-suspenders. Order matters: delete first so the coach's read
  // policy via coach_requests fails immediately.
  await supabase
    .from('coach_requests')
    .delete()
    .eq('student_id', userId)
    .eq('category', category);
  await supabase.from('users').update({ [field]: null }).eq('id', userId);
}

// For 'Latin & Ballroom' students
export async function unlinkCoachForCategory(category) {
  const userId = await getUserId();
  const field = category === 'latin' ? 'latin_coach_id' : 'ballroom_coach_id';
  await supabase
    .from('coach_requests')
    .delete()
    .eq('student_id', userId)
    .eq('category', category);
  await supabase.from('users').update({ [field]: null }).eq('id', userId);
}

// Lookup a coach by id and tag the pending state. Returns null if not found.
async function _coachWithPending(coachId, pending) {
  const { data: coach } = await supabase
    .from('users')
    .select('id, name, dance_style, studio:studios!users_studio_id_fkey(id, name)')
    .eq('id', coachId)
    .single();
  return coach ? { ...coach, pending } : null;
}

// The dancer's coach. `category` ('latin' | 'ballroom') picks the style's
// coach; without it a single-style dancer gets theirs, and a 2-style dancer
// (no single category) the coach they're linked to — Latin first — instead of
// nobody (screens used to read "your coach" with no name).
export async function getMyCoach(categoryArg = null) {
  const userId = await getUserId();
  const { data: me } = await supabase
    .from('users')
    .select('dance_style, latin_coach_id, ballroom_coach_id')
    .eq('id', userId)
    .single();

  const category = categoryArg === 'latin' || categoryArg === 'ballroom'
    ? categoryArg
    : categoryFromStyle(me?.dance_style);
  if (!category) {
    const linked = me?.latin_coach_id || me?.ballroom_coach_id;
    return linked ? _coachWithPending(linked, false) : null;
  }
  const coachId = category === 'latin' ? me?.latin_coach_id : me?.ballroom_coach_id;

  // Accepted link wins — the users column is the source of truth.
  if (coachId) return _coachWithPending(coachId, false);

  // Otherwise surface the latest accepted-or-pending request so the UI can
  // show "Waiting to accept…" until the coach responds (or "Add teacher"
  // if there's no request at all). Prefer accepted over pending — alphabetical
  // ascending puts 'accepted' before 'pending' so a stale accepted row isn't
  // overshadowed by a newer pending one.
  const { data: req } = await supabase
    .from('coach_requests')
    .select('coach_id, status')
    .eq('student_id', userId)
    .eq('category', category)
    .in('status', ['accepted', 'pending'])
    .order('status', { ascending: true })
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!req?.coach_id) return null;
  return _coachWithPending(req.coach_id, req.status === 'pending');
}

// For 'Latin & Ballroom' students
export async function getMyCoachForCategory(category) {
  const userId = await getUserId();
  const field = category === 'latin' ? 'latin_coach_id' : 'ballroom_coach_id';

  const { data: me } = await supabase
    .from('users')
    .select(field)
    .eq('id', userId)
    .single();

  if (me?.[field]) return _coachWithPending(me[field], false);

  // Fallback: surface accepted requests not yet backfilled into users, plus
  // pending requests waiting on the coach. Accepted wins over pending.
  const { data: req } = await supabase
    .from('coach_requests')
    .select('coach_id, status, created_at')
    .eq('student_id', userId)
    .eq('category', category)
    .in('status', ['accepted', 'pending'])
    .order('status', { ascending: true })  // 'accepted' < 'pending' alphabetically
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!req?.coach_id) return null;

  // Self-heal the users column for accepted requests so the next read is
  // one round trip (preserves the original behaviour).
  if (req.status === 'accepted') {
    await supabase.from('users').update({ [field]: req.coach_id }).eq('id', userId);
  }

  return _coachWithPending(req.coach_id, req.status === 'pending');
}

// ─── Student → Coach Messages ─────────────────────────────────────────────────

// question_type: 'confirmation' | 'clarification' | 'confusion' (default: 'clarification')
// focusPointId: optional — the focus point this question relates to; with
// `couple`, a couple focus point. Kept on the question so its thread can open it.
// Which coach a question goes to. The style comes from the focus point it is
// about — the dancer's own point, or with `couple` the couple's shared point
// (couple_focus_points.dance) — else from `category`, else the dancer's
// dance_style. A 2-style dancer's question about a Ballroom point used to go to
// whichever coach came first.
async function _questionCoachId(userId, focusPointId, { couple = false, category = null } = {}) {
  const { data: me } = await supabase
    .from('users')
    .select('dance_style, latin_coach_id, ballroom_coach_id')
    .eq('id', userId)
    .single();
  const toArr = (d) => (Array.isArray(d) ? d : d ? [d] : []);
  let cat = null;
  if (focusPointId) {
    const { data: fp } = await supabase
      .from(couple ? 'couple_focus_points' : 'focus_points')
      .select('dance')
      .eq('id', focusPointId)
      .maybeSingle();
    cat = categoryFromDances(toArr(fp?.dance));
  }
  if (!cat && (category === 'latin' || category === 'ballroom')) cat = category;
  if (!cat) cat = categoryFromStyle(me?.dance_style);
  return cat === 'latin'
    ? (me?.latin_coach_id ?? me?.ballroom_coach_id ?? null)
    : (me?.ballroom_coach_id ?? me?.latin_coach_id ?? null);
}

// The coach a question about this focus point would go to (for "Ask Marius").
export async function getQuestionCoach(focusPointId = null, opts = {}) {
  const userId = await getUserId();
  const coachId = await _questionCoachId(userId, focusPointId, opts);
  return coachId ? _coachWithPending(coachId, false) : null;
}

export async function askCoach(message, question_type = 'clarification', focusPointId = null, { couple = false, category = null } = {}) {
  const userId = await getUserId();

  const coachId = await _questionCoachId(userId, focusPointId, { couple, category });

  if (!coachId) throw new Error('No coach linked. Add your coach first.');

  const { error: insErr } = await supabase.from('coach_messages').insert({
    student_id:    userId,
    coach_id:      coachId,
    message:       message.trim(),
    question_type: question_type,
    status:        'pending',
    focus_point_id:        couple ? null : focusPointId,
    couple_focus_point_id: couple ? focusPointId : null,
  });
  if (insErr) throw insErr;

  // Update struggle score on the related focus point
  if (focusPointId && !couple) {
    const eventType =
      question_type === 'confirmation' ? 'QUESTION_CONFIRMATION'
      : question_type === 'confusion'  ? 'QUESTION_CONFUSION'
      : 'QUESTION_CLARIFICATION';
    const { applyFocusEvent } = await import('../utils/algorithm');
    await applyFocusEvent(focusPointId, eventType, userId).catch(() => {});
  }
}

// Returns the student's own questions to their coach with current status.
// Filters to "active" statuses — pending (still in the coach's queue),
// dismissed (coach will cover it in the next class), and replied (coach
// answered). Past/rejected are excluded.
export async function getMyCoachQuestions() {
  const userId = await getUserId();
  const { data } = await supabase
    .from('coach_messages')
    .select('id, message, reply, status, created_at')
    .eq('student_id', userId)
    .in('status', ['pending', 'dismissed', 'replied'])
    .order('created_at', { ascending: false })
    .limit(20);
  return data || [];
}

// How many questions the dancer has with their coach (the same set the
// Questions screen lists). Train shows its Questions button whenever there is
// one — not only while an answer is unread.
export async function countMyCoachQuestions() {
  const userId = await getUserId();
  if (!userId) return 0;
  const { count } = await supabase
    .from('coach_messages')
    .select('id', { count: 'exact', head: true })
    .eq('student_id', userId)
    .in('status', ['pending', 'dismissed', 'replied']);
  return count || 0;
}

export async function getCoachReplies() {
  const userId = await getUserId();
  const { data } = await supabase
    .from('coach_messages')
    .select('id, message, reply, status, created_at, replied_at')
    .eq('student_id', userId)
    .in('status', ['replied'])
    .order('replied_at', { ascending: false })
    .limit(10);
  return data || [];
}


// A parent's view of what their child asked the coach, with the answers — read
// only (coach_messages_select lets a guardian read, never write). getUserId()
// is the child a parent account follows.
export async function getChildQuestions() {
  const childId = await getUserId();
  const { data, error } = await supabase
    .from('coach_messages')
    .select('id, message, reply, status, created_at, replied_at, covered_class_input_id, '
      + 'focus_point_id, couple_focus_point_id, '
      + 'coach:users!coach_messages_coach_id_fkey(name), '
      + 'lesson:class_inputs!coach_messages_covered_class_input_id_fkey(created_at, title)')
    .eq('student_id', childId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  return data || [];
}

// The focus point a question was asked from, to open it from the answer:
// { focusPointId, coupleId } (coupleId for a couple focus point), or null when
// it no longer exists. Questions asked before the id was kept are matched by the
// name the session screen appended ("… [Focus: X]").
export async function getQuestionFocus(question) {
  if (!question) return null;
  if (question.focus_point_id) {
    const { data } = await supabase
      .from('focus_points').select('id').eq('id', question.focus_point_id).eq('is_deleted', false).maybeSingle();
    return data ? { focusPointId: data.id, coupleId: null } : null;
  }
  if (question.couple_focus_point_id) {
    const { data } = await supabase
      .from('couple_focus_points').select('id, couple_id').eq('id', question.couple_focus_point_id).eq('is_deleted', false).maybeSingle();
    return data ? { focusPointId: data.id, coupleId: data.couple_id } : null;
  }
  const m = /\[Focus:\s*([^\]]+)\]\s*$/i.exec(question.message || '');
  const name = m?.[1]?.trim();
  if (!name) return null;
  const userId = await getUserId();
  const { data: solo } = await supabase
    .from('focus_points').select('id, status')
    .eq('user_id', userId).eq('is_deleted', false).ilike('name', name)
    .order('created_at', { ascending: false }).limit(5);
  const pick = (solo || []).find((f) => f.status === 'active') || (solo || [])[0];
  if (pick) return { focusPointId: pick.id, coupleId: null };
  const { data: couples } = await supabase
    .from('couples').select('id').or(`user_a_id.eq.${userId},user_b_id.eq.${userId}`);
  const coupleIds = (couples || []).map((c) => c.id);
  if (!coupleIds.length) return null;
  const { data: shared } = await supabase
    .from('couple_focus_points').select('id, couple_id, status')
    .in('couple_id', coupleIds).eq('is_deleted', false).ilike('name', name)
    .order('created_at', { ascending: false }).limit(5);
  const pc = (shared || []).find((f) => f.status === 'active') || (shared || [])[0];
  return pc ? { focusPointId: pc.id, coupleId: pc.couple_id } : null;
}

export async function getUserRole() {
  const userId = await getUserId();
  const { data } = await supabase
    .from('users')
    .select('role')
    .eq('id', userId)
    .single();
  return data?.role || 'student';
}

export async function setUserRole(role) {
  const userId = await getUserId();
  await supabase.from('users').update({ role }).eq('id', userId);
}
