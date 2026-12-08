// Whether a lesson's focus points have reached the dancer yet (boards
// "Lesson being prepared": DM-Home-Pending, DL-Lessons-Pending,
// DL-Lessons-NotReady, and the pending row of DL-Lessons-A / DL-Cal-A).
// Reads only what getClassInputs already returns:
//   'processing' — the recording is still being written down / its focus points
//                  extracted (class_inputs.status processing | extracted | pending).
//                  The row reads "Focus points on the way".
//   'review'     — the focus points exist but the coach hasn't validated them yet
//                  (a focus point still `pending_coach`, flagged _hasPendingFPs).
//                  The row is greyed and reads "Focus points coming soon".
//   null         — ready (or failed / local: handled by the caller).
export function lessonPrep(item) {
  if (!item || item._localPending || item._failed) return null;
  if (item.status === 'error' || item.status === 'failed') return null;
  if (item.status === 'processing' || item.status === 'extracted' || item.status === 'pending') return 'processing';
  if (item._hasPendingFPs) return 'review';
  return null;
}

export const isLessonPreparing = (item) => lessonPrep(item) != null;

const WEEKDAY_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "Yesterday's lesson", "Today's lesson", "Friday's lesson", "Lesson of 12 Nov".
export function lessonDayLabel(iso) {
  const d = new Date(iso);
  const now = new Date();
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const ago = Math.round((today - day) / 86400000);
  if (ago <= 0) return 'Today’s lesson';
  if (ago === 1) return 'Yesterday’s lesson';
  if (ago < 7) return `${WEEKDAY_FULL[d.getDay()]}’s lesson`;
  return `Lesson of ${d.getDate()} ${MONTH_SHORT[d.getMonth()]}`;
}
