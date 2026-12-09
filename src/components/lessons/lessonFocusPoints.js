// The focus points a lesson gave the dancer, counted the same way everywhere
// (Lessons list, Train's last-lesson tile, the lesson page).
//
// - Own points: the lesson's focus_points minus deleted / "other" ones and the
//   ones still waiting for the coach (`pending_coach` — not the dancer's yet).
// - A couple lesson also gave the pair shared points (couple_focus_points of
//   that lesson), filtered the same way. RLS hides them when the partner is a
//   guest, so they simply don't count then.
import { supabase } from '../../services/supabase/client';

export function isShownFocusPoint(fp) {
  return !!fp && !fp.is_other && !fp.is_deleted && fp.status !== 'pending_coach';
}

export function isCoupleLessonItem(item) {
  return !!(item?.couple_id || item?.lesson_type === 'couple');
}

export function ownLessonFocusPoints(item) {
  return (item?.focus_points || []).filter(isShownFocusPoint);
}

// { [classInputId]: number of shared points } for the given couple lessons.
export async function getCoupleLessonFocusCounts(classInputIds) {
  const ids = (classInputIds || []).filter(Boolean);
  if (ids.length === 0) return {};
  const { data, error } = await supabase
    .from('couple_focus_points')
    .select('class_input_id, status, is_deleted, is_other')
    .in('class_input_id', ids);
  if (error) throw error;
  const counts = {};
  for (const r of data || []) {
    if (!isShownFocusPoint(r)) continue;
    counts[r.class_input_id] = (counts[r.class_input_id] || 0) + 1;
  }
  return counts;
}

// The shared points of one couple lesson, as rows.
export async function getCoupleLessonFocusPoints(classInputId) {
  if (!classInputId) return [];
  const { data, error } = await supabase
    .from('couple_focus_points')
    .select('id, name, subtitle, tier, status, is_deleted, is_other, created_at')
    .eq('class_input_id', classInputId);
  if (error) throw error;
  return (data || []).filter(isShownFocusPoint);
}

// The one count: own points + (couple lesson) shared points.
export function lessonFocusCount(item, coupleCounts) {
  const own = ownLessonFocusPoints(item).length;
  const shared = isCoupleLessonItem(item) ? (coupleCounts?.[item.id] || 0) : 0;
  return own + shared;
}
