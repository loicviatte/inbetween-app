// The "?" hand-off (DP-NotForMe-Done): FocusSessionScreen posts what it just
// redirected, then goes back; the All focus points list takes it on focus and
// shows "<Name> is now Theo's · Undo". A tiny module-level mailbox (no
// navigation params: the session can be opened from several screens, and only
// the list shows the toast). A note left unread goes stale after STALE_MS, so
// a session opened from Train never leaks its toast into a later visit.
const STALE_MS = 15000;
let pending = null; // { focusPointId, name, choice, partnerFirst, coachFirst, at }

export function postRedirectToast({ focusPointId, name, choice, partnerFirst, coachFirst }) {
  pending = { focusPointId, name: name || 'Your focus point', choice, partnerFirst: partnerFirst || '', coachFirst: coachFirst || '', at: Date.now() };
}

// Read-once.
export function takeRedirectToast() {
  const p = pending;
  pending = null;
  if (!p || Date.now() - p.at > STALE_MS) return null;
  return p;
}

// The toast's line, per choice.
export function redirectToastText({ name, choice, partnerFirst, coachFirst }) {
  if (choice === 'partner') return `${name} is now ${partnerFirst ? `${partnerFirst}'s` : "your partner's"}`;
  if (choice === 'couple') return `${name} is now a couple focus point`;
  return `${name} went to ${coachFirst || 'your coach'}`;
}
