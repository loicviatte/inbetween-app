// The Focus points tab of a lesson (design page 13): what the coach reviews,
// approves group by group and sends, and what the dancer then finds.
//
// On for the coaches listed in public.focus_tab_coaches (and for their dancers,
// in their lessons); everyone else keeps the old tabs and the old Action
// needed. On a database without migration 20261221a the questions below fail, which
// also means "off": the app can ship first.
//
// A point, as the tab draws it:
//   { key, table, id, rowIds, name, subtitle, drill, offsetSec,
//     audience: 'a' | 'b' | 'together' | 'solo' | 'group',
//     state: 'waiting' | 'red' | 'approved' | 'sent',
//     flaggedBy: first name of the dancer who tapped "?" | null,
//     flagged: the dancer's own "?" is waiting on the coach (dancer side) }
import { supabase } from '../supabase/client';
import { normalizeFocusName } from '../../utils/normalizeFocusName';
import { markFocusAddedNotificationsReadForStudent } from '../../storage/coachStorage';
import { markCoupleFocusAddedRead } from '../../storage/coupleStorage';

// Is the signed-in coach on the list? Asked once per account, then remembered;
// a failed call is not remembered.
let coachAnswer = { uid: null, on: null };
export async function coachHasFocusTab() {
  const { data } = await supabase.auth.getSession();
  const uid = data?.session?.user?.id || null;
  if (!uid) return false;
  if (coachAnswer.uid === uid) return coachAnswer.on;
  const { data: on, error } = await supabase.rpc('my_focus_tab');
  if (error) return false;
  coachAnswer = { uid, on: on === true };
  return coachAnswer.on;
}
// The remembered answer: true, false, or null while unknown.
export const coachFocusTabNow = () => coachAnswer.on;

// Is this lesson reviewed the new way? (dancer's side: it depends on the coach)
export async function lessonHasFocusTab(classId) {
  const { data, error } = await supabase.rpc('focus_tab_on', { p_class: classId });
  return !error && data === true;
}

const FP_COLS = 'id, user_id, guest_id, name, subtitle, drill, status, is_deleted, is_other, group_fp, shared_group_id, normalized_name, needs_check, student_flag, pending_audience, coach_approved_at, sent_at, lesson_offset_sec';
const CFP_COLS = 'id, couple_id, name, subtitle, drill, status, is_deleted, is_other, needs_check, student_flag, student_flagged_by, pending_audience, coach_approved_at, sent_at, lesson_offset_sec';

export const firstName = (name) => (name || '').trim().split(/\s+/)[0] || '';

// By time in the lesson; without a time, in the order they came.
export function inLessonOrder(points) {
  return points
    .map((p, i) => ({ p, i }))
    .sort((x, y) => (x.p.offsetSec ?? Infinity) - (y.p.offsetSec ?? Infinity) || x.i - y.i)
    .map(({ p }) => p);
}

export function pointState(r) {
  const pending = r.status === 'pending_coach';
  if ((pending && r.needs_check) || (r.student_flag && !r.pending_audience)) return 'red';
  if (r.pending_audience) return 'approved';
  if (!pending) return 'sent';
  return r.coach_approved_at ? 'approved' : 'waiting';
}

const shown = (r) => !r.is_deleted && !r.is_other && r.status !== 'pending_name_confirm';

function toPoint(table, r, audience, flaggedBy = null) {
  const moved = r.pending_audience && r.pending_audience !== 'keep' ? r.pending_audience : null;
  return {
    key: `${table}:${r.id}`,
    table,
    id: r.id,
    rowIds: [r.id],
    name: r.name,
    subtitle: r.subtitle,
    drill: r.drill,
    offsetSec: r.lesson_offset_sec,
    ownAudience: audience,
    audience: moved || audience,
    state: pointState(r),
    flaggedBy: r.student_flag ? flaggedBy : null,
    flagged: !!r.student_flag,
  };
}

// One group point = one row per student: the tab shows it once.
export function groupPoints(rows) {
  const by = new Map();
  for (const r of rows) {
    const k = r.shared_group_id || r.normalized_name || r.id;
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(r);
  }
  return [...by.values()].map((rs) => {
    const states = rs.map(pointState);
    // Sent once anyone has it: an absent student's row waits by itself.
    const state = states.includes('sent') ? 'sent' : states.includes('waiting') ? 'waiting' : states[0];
    return { ...toPoint('focus_points', rs[0], 'group'), state, rowIds: rs.map((r) => r.id) };
  });
}

function check({ data, error }) {
  if (error) throw error;
  return data;
}

// ─── Coach ───────────────────────────────────────────────────────────────────

// detail: what getCoachClassDetail returned (its class and attendees).
export async function getCoachLessonFocus(detail) {
  const cls = detail.class;
  const kind = cls.lesson_type === 'couple' ? 'couple' : (cls.lesson_type === 'private' || !cls.lesson_type) ? 'solo' : 'group';
  const [rows, shared, locked, extra] = await Promise.all([
    supabase.from('focus_points').select(FP_COLS).eq('class_input_id', cls.id).order('created_at').then(check),
    kind === 'couple' ? supabase.from('couple_focus_points').select(CFP_COLS).eq('class_input_id', cls.id).order('created_at').then(check) : [],
    kind === 'couple' ? supabase.rpc('lesson_locked_points', { p_class: cls.id }).then(check) : [],
    supabase.from('class_inputs').select('couple_id').eq('id', cls.id).maybeSingle().then(check),
  ]);
  const own = (rows || []).filter((r) => shown(r) && !r.guest_id);
  const base = { classId: cls.id, kind, durationMin: cls.durationMin ?? null, a: null, b: null, locks: [] };

  if (kind === 'group') {
    const points = groupPoints(own.filter((r) => r.group_fp));
    return { ...base, points: inLessonOrder(points) };
  }
  if (kind === 'solo') {
    const a = cls.student || { id: cls.student_id, name: 'Student' };
    return {
      ...base,
      a: { id: a.id, name: a.name, short: firstName(a.name) },
      points: inLessonOrder(own.map((r) => toPoint('focus_points', r, 'solo', firstName(a.name)))),
    };
  }

  const { a, b } = await getCouplePeople(extra?.couple_id);
  const nameOf = (uid) => (uid === a.id ? a.short : b.short);
  return {
    ...base,
    a,
    b,
    coupleId: extra?.couple_id || null,
    points: inLessonOrder([
      ...own.map((r) => toPoint('focus_points', r, r.user_id === a.id ? 'a' : 'b', nameOf(r.user_id))),
      ...(shared || []).filter(shown).map((r) => toPoint('couple_focus_points', r, 'together', nameOf(r.student_flagged_by))),
    ]),
    // Only the together points show as locks; a guest's own points stay out of
    // the coach's sight altogether.
    locks: (locked || []).filter((l) => l.kind === 'together').map((l, i) => ({ key: `lock${i}`, offsetSec: l.lesson_offset_sec })),
  };
}

async function getCouplePeople(coupleId) {
  const none = { a: { id: null, name: 'Dancer', short: 'Dancer' }, b: { id: null, name: 'Partner', short: 'Partner' } };
  if (!coupleId) return none;
  const c = await supabase.from('couples').select('user_a_id, user_b_id, guest_id').eq('id', coupleId).maybeSingle().then(check);
  if (!c) return none;
  const ids = [c.user_a_id, c.user_b_id].filter(Boolean);
  const [users, guest] = await Promise.all([
    supabase.from('users').select('id, name').in('id', ids).then(check),
    c.guest_id ? supabase.from('guest_dancers').select('first_name').eq('id', c.guest_id).maybeSingle().then(check) : null,
  ]);
  const person = (id, fallback) => {
    const name = (users || []).find((u) => u.id === id)?.name || fallback;
    return { id, name, short: firstName(name) };
  };
  const guestName = guest?.first_name || 'Partner';
  return {
    a: person(c.user_a_id, 'Dancer'),
    b: c.guest_id ? { id: null, name: guestName, short: guestName, guest: true } : person(c.user_b_id, 'Partner'),
  };
}

export const approveTarget = (lesson, group) => (
  group === 'a' || group === 'solo' ? lesson.a.id : group === 'b' ? lesson.b.id : group
);

export async function approveGroup(lesson, group) {
  return supabase.rpc('coach_approve_group', { p_class: lesson.classId, p_target: String(approveTarget(lesson, group)) }).then(check);
}

export async function sendLesson(lesson) {
  const n = await supabase.rpc('coach_send_lesson', { p_class: lesson.classId }).then(check);
  // The coach's bell: "points to validate" from this lesson are done with.
  await Promise.all([
    ...[lesson.a?.id, lesson.b?.id].filter(Boolean).map((id) => markFocusAddedNotificationsReadForStudent(id)),
    lesson.coupleId ? markCoupleFocusAddedRead(lesson.coupleId) : null,
  ]).catch(() => {});
  return n;
}

// audience: 'a' | 'b' | 'together'.
export async function resolvePoint(point, audience) {
  await supabase.rpc('coach_resolve_point', {
    p_table: point.table, p_focus: point.id, p_audience: audience === point.ownAudience ? 'keep' : audience,
  }).then(check);
}

export async function editPoint(point, { name, subtitle, drill }) {
  const clean = name.trim();
  await supabase.from(point.table)
    .update({ name: clean, normalized_name: normalizeFocusName(clean), subtitle: subtitle.trim() || null, drill: drill.trim() || null })
    .in('id', point.rowIds).then(check);
}

export async function removePoint(point) {
  await supabase.from(point.table).update({ is_deleted: true, status: 'past' }).in('id', point.rowIds).then(check);
}

export async function setAttendance(classId, studentIds, value) {
  await supabase.rpc('coach_set_attendance', { p_class: classId, p_students: studentIds, p_value: value }).then(check);
}

// Present = the coach's mark, else the student's own answer (as was_at_lesson).
export function isPresent(att) {
  if (att.attendance === 'yes') return true;
  if (att.attendance === 'no') return false;
  return !!att.studentResponse?.attended;
}

// Lessons waiting on the coach, oldest first:
//   { classId, kind, date, title, names: [..], studentIds: [..], toValidate, flagged, toSend }
export async function getLessonsToValidate() {
  if (!await coachHasFocusTab()) return [];
  const rows = await supabase.rpc('coach_action_needed').then(check) || [];
  const coupleIds = [...new Set(rows.map((r) => r.couple_id).filter(Boolean))];
  const couples = coupleIds.length
    ? await supabase.from('couples').select('id, user_a_id, user_b_id, guest_id').in('id', coupleIds).then(check) : [];
  const guestIds = (couples || []).map((c) => c.guest_id).filter(Boolean);
  const userIds = [...new Set([
    ...rows.filter((r) => r.lesson_type !== 'group').flatMap((r) => r.student_ids || []),
    ...(couples || []).flatMap((c) => [c.user_a_id, c.user_b_id]),
  ].filter(Boolean))];
  const [users, guests] = await Promise.all([
    userIds.length ? supabase.from('users').select('id, name').in('id', userIds).then(check) : [],
    guestIds.length ? supabase.from('guest_dancers').select('id, first_name').in('id', guestIds).then(check) : [],
  ]);
  const nameById = Object.fromEntries((users || []).map((u) => [u.id, u.name]));
  const guestById = Object.fromEntries((guests || []).map((g) => [g.id, g.first_name]));
  return rows.map((r) => {
    const c = (couples || []).find((x) => x.id === r.couple_id);
    const kind = r.lesson_type === 'couple' ? 'couple' : r.lesson_type === 'private' || !r.lesson_type ? 'solo' : 'group';
    const names = kind === 'couple' && c
      ? [firstName(nameById[c.user_a_id]), c.guest_id ? guestById[c.guest_id] : firstName(nameById[c.user_b_id])]
      : kind === 'solo' ? [nameById[r.student_ids?.[0]]] : [];
    return {
      classId: r.class_input_id,
      kind,
      date: r.lesson_at,
      title: r.title,
      names: names.map((n) => n || 'Student'),
      studentIds: [...new Set([...(r.student_ids || []), c?.user_a_id, c?.user_b_id].filter(Boolean))],
      toValidate: r.to_validate,
      flagged: r.flagged,
      toSend: r.to_send,
    };
  });
}

// ─── Dancer ──────────────────────────────────────────────────────────────────

// item: the lesson as storage.getClassInputs returns it. partner: { name,
// isGuest } for a couple lesson.
export async function getStudentLessonFocus(item, { me, partner, durationMin }) {
  const kind = item.couple_id || item.lesson_type === 'couple' ? 'couple'
    : item.lesson_type === 'group' || item.lesson_type === 'public' ? 'group' : 'solo';
  const [rows, shared, locked] = await Promise.all([
    supabase.from('focus_points').select(FP_COLS).eq('class_input_id', item.id).eq('user_id', me.id).order('created_at').then(check),
    kind === 'couple' ? supabase.from('couple_focus_points').select(CFP_COLS).eq('class_input_id', item.id).order('created_at').then(check) : [],
    kind === 'couple' && partner?.isGuest ? supabase.rpc('lesson_locked_points', { p_class: item.id }).then(check) : [],
  ]);
  // A point flagged while still pending stays with the dancer (it was theirs).
  const visible = (r) => shown(r) && (r.status !== 'pending_coach' || r.student_flag);
  const own = (rows || []).filter(visible).map((r) => toPoint('focus_points', r, kind === 'couple' ? 'a' : kind));
  const together = (shared || []).filter(visible).map((r) => toPoint('couple_focus_points', r, 'together'));
  return {
    classId: item.id,
    kind,
    durationMin: durationMin ?? null,
    a: { id: me.id, name: me.name, short: 'You' },
    b: kind === 'couple' ? { name: partner?.name || 'Partner', short: partner?.isGuest ? partner.name : firstName(partner?.name) || 'your partner', guest: !!partner?.isGuest } : null,
    // To the dancer a point is simply theirs, wherever the coach means to move it.
    points: inLessonOrder([...own, ...together].map((p) => ({ ...p, audience: p.ownAudience, state: 'waiting' }))),
    locks: (locked || []).filter((l) => l.kind === 'together').map((l, i) => ({ key: `lock${i}`, offsetSec: l.lesson_offset_sec })),
  };
}

export async function tellCoachNotMine(point) {
  if (point.table === 'couple_focus_points') {
    await supabase.rpc('student_flag_together', { p_focus: point.id }).then(check);
  } else {
    await supabase.rpc('student_redirect_focus', { p_focus: point.id, p_choice: 'unsure' }).then(check);
  }
}
