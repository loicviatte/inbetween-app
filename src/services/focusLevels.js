// "More focus points" — the app's calls (server: migration 20261209d).
// Readiness (get_lesson_readiness) carries everything the screens draw:
//   percent (base only, ≤100), focuses[] (base), plus (bonus unlocked),
//   bonus[] {focusPointId, name, target, done}, bonusTotal, bonusDone,
//   bonusCount, lockedCount (locked bonus waiting, a number only), baseCount,
//   cycleId, unlockedAt, unlockSeen, levelOffer, coachRequestId.
// A server without the feature returns none of the new keys: every screen
// then looks exactly as before.
import { supabase } from './supabase/client';

export function moreFocus(readiness) {
  const r = readiness || {};
  return {
    hasCycle: !!r.cycleId,
    cycleId: r.cycleId || null,
    baseCount: r.baseCount || (r.focuses?.length ?? 0),
    plus: !!r.plus,
    bonus: Array.isArray(r.bonus) ? r.bonus : [],
    bonusDone: r.bonusDone || 0,
    bonusTotal: r.bonusTotal || 0,
    bonusCount: r.bonusCount || 0,
    lockedCount: r.lockedCount || 0,
    unlockSeen: !!r.unlockSeen,
    levelOffer: r.levelOffer || null,       // 'offered_up' | 'stepped_down' | …
    coachRequestId: r.coachRequestId || null,
  };
}

// Bonus points fully done (each bonus point drilled N of N).
export function bonusPointsDone(m) {
  return m.bonus.filter((b) => (b.done || 0) >= (b.target || 1)).length;
}

// The unlock motion was played (once, any device).
export async function markBonusSeen(cycleId) {
  if (!cycleId) return;
  await supabase.rpc('mark_bonus_seen', { p_cycle: cycleId });
}

// The level-up offer (accept → one more base point from the next lesson), or
// dismissing the step-down note (accept ignored).
export async function respondLevelOffer(coachRequestId, accept) {
  if (!coachRequestId) return;
  const { error } = await supabase.rpc('respond_level_offer', { p_request: coachRequestId, p_accept: !!accept });
  if (error) throw error;
}

// The coach's setting for one student and style; applies from the next lesson.
//   mode 'auto' + ceiling (3..5) | mode 'manual' + count (3..5)
export async function setFocusLevel({ studentId, category = null, mode, ceiling = null, count = null }) {
  const { error } = await supabase.rpc('coach_set_focus_level', {
    p_student: studentId, p_category: category, p_mode: mode, p_ceiling: ceiling, p_count: count,
  });
  if (error) throw error;
}

// The coach's current setting for one student (coach_requests row).
export async function getFocusLevel(studentId, category = null) {
  const { data: { session } } = await supabase.auth.getSession();
  const coachId = session?.user?.id;
  if (!coachId) return null;
  let q = supabase.from('coach_requests')
    .select('id, category, focus_mode, focus_ceiling, focus_manual_count, focus_level')
    .eq('coach_id', coachId).eq('student_id', studentId).eq('status', 'accepted');
  const { data, error } = await q;
  if (error || !data?.length) return null; // older server: no columns yet
  // The row for this style; a legacy row with no category stands for any
  // style. Never another style's row: its setting is not this one's.
  const row = !category
    ? data[0]
    : data.find((r) => r.category === category) || data.find((r) => r.category == null);
  if (!row) return null;
  return {
    requestId: row.id,
    mode: row.focus_mode || 'auto',
    ceiling: row.focus_ceiling ?? 5,
    count: row.focus_manual_count ?? null,
    level: row.focus_level ?? 3,
  };
}
