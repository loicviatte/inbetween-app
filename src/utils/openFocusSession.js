import { Alert } from 'react-native';
import { startTrainingSession } from './algorithm';
import { getActiveSession } from '../storage/activeSession';

// Start training one focus point, from anywhere outside Train.
//
// Mirrors HomeScreen's handleStartSession: the same active-session guard, the
// same session id, the same route. Kept here rather than duplicated so the two
// entry points cannot drift — Train's carousel and Profile's readiness rows
// must land a student in exactly the same place.
//
// `rank` / `sessionCount` are Train-carousel context (position in the plan) and
// are left at their defaults here, where there is no carousel.
//
// Pass `coupleId` for a couple focus point: the session then runs as the
// couple's, exactly like Train's couple Start (the couple lock is taken inside
// the session).

// Back into the session that is running, on its own screen.
export function resumeActiveSession(navigation) {
  const s = getActiveSession();
  if (!navigation || !s) return false;
  navigation.navigate('FocusSession', {
    focusPointId: s.focusPointId,
    sessionId: s.sessionId,
    rank: s.rank,
    sessionCount: s.sessionCount,
    ...(s.bonus ? { bonus: true } : {}),
    ...(s.couple ? { couple: true, coupleId: s.coupleId } : {}),
  });
  return true;
}

// One behaviour everywhere a focus point can be opened while a session runs
// (Train, All focus points, Stats, Questions): the running point opens its
// session again; any other point says why it can't start yet (Train's
// "Finish your session first"), with a way back to the running one.
// Returns true when a session is running (the caller must not start another).
export function handleRunningSession(navigation, focusPointId) {
  const s = getActiveSession();
  if (!s) return false;
  if (focusPointId && s.focusPointId === focusPointId) {
    resumeActiveSession(navigation);
    return true;
  }
  Alert.alert(
    'Finish your session first',
    `${s.focusPointName ? `“${s.focusPointName}” is` : 'A session is'} still running. One focus point at a time.`,
    [
      { text: 'Not now', style: 'cancel' },
      { text: 'Back to it', onPress: () => resumeActiveSession(navigation) },
    ],
  );
  return true;
}

export async function openFocusSession(navigation, focusPointId, { coupleId } = {}) {
  if (!navigation || !focusPointId) return;

  // One session at a time.
  if (handleRunningSession(navigation, focusPointId)) return;

  const sessionId = await startTrainingSession(focusPointId, null);
  navigation.navigate('FocusSession', {
    focusPointId,
    sessionId,
    ...(coupleId ? { couple: true, coupleId } : {}),
  });
}
