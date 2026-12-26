// A forgotten practice timer. The clock is wall-clock time, so it keeps counting
// while the phone is locked or the app is closed, but the "Still training?" check
// only runs on the open screen: practices were saved at 24, 43 and 70 hours.
// Past the point where that check would have ended the session by itself, the
// time on the clock can't be trusted and the dancer is asked how long it was.

export const OVERRUN_PROMPT_SEC = 5 * 60; // overtime before "Still training?"
export const OVERRUN_ANSWER_SEC = 5 * 60; // time to answer it before the auto-stop
export const TRAINED_STEP_MIN = 5;
export const TRAINED_MAX_MIN = 180;

/** `overrunNextSec` is the overtime the dancer has said yes to so far (+ 5 min). */
export function isForgottenSession(session, trainedSec) {
  if (!session?.startedAt || session.trainedConfirmed) return false;
  const over = trainedSec - (session.duration || 0) * 60;
  return over >= (session.overrunNextSec || OVERRUN_PROMPT_SEC) + OVERRUN_ANSWER_SEC;
}

/** Longest answer: what the clock shows, never more than 3 hours. */
export function maxTrainedMinutes(trainedSec) {
  return Math.max(TRAINED_STEP_MIN, Math.min(TRAINED_MAX_MIN, Math.floor(trainedSec / 60)));
}

/** One tap on − / +: lands on multiples of 5, inside [5, max]. */
export function stepTrainedMinutes(value, dir, max) {
  const next = dir > 0
    ? (Math.floor(value / TRAINED_STEP_MIN) + 1) * TRAINED_STEP_MIN
    : (Math.ceil(value / TRAINED_STEP_MIN) - 1) * TRAINED_STEP_MIN;
  return Math.max(TRAINED_STEP_MIN, Math.min(max, next));
}

/** The session with the dancer's answer: that long, from when it really started. */
export function withTrainedMinutes(session, minutes) {
  return {
    ...session,
    pausedElapsed: minutes * 60,
    trainedConfirmed: true,
    completedAt: session.startedAt + minutes * 60000,
  };
}
