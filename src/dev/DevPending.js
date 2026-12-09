// DEV ONLY — "a lesson is being prepared" previews (DevCouple group 'pending').
//   show 'home'     → Train, the last-lesson tile waits (DM-Home-Pending)
//   show 'list'     → Lessons, the lesson waiting for the coach is greyed (DL-Lessons-Pending)
//   show 'way'      → Lessons, a lesson still being written down: "on the way" (DL-Lessons-A)
//   show 'notready' → Lessons + the "Not ready yet" sheet (DL-Lessons-NotReady)
//   show 'cal'      → Lessons, calendar open, "on the way" row (DL-Cal-A)
// The real screens, fed mock data through their `preview` prop: nothing is
// fetched or written. Dates are relative to today (the pending one is yesterday).
import React from 'react';
import HomeScreen from '../screens/HomeScreen';
import LogScreen from '../screens/LogScreen';

const DAY = 86400000;
const ago = (days, hour = 18) => {
  const d = new Date(Date.now() - days * DAY);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};
const fps = (n) => Array.from({ length: n }, (_, i) => ({ id: `fp${i}`, status: 'active', is_deleted: false, is_other: false }));

// The yesterday lesson, in either not-ready state.
function pendingLesson(prep) {
  const created = new Date(Date.now() - 23 * 3600000).toISOString(); // 23 h ago: yesterday, still in time
  return {
    id: 'dev-pending',
    created_at: created,
    title: 'Samba bounce and voltas',
    lesson_type: 'private',
    status: prep === 'processing' ? 'processing' : 'scored',
    focus_points: prep === 'processing' ? [] : [{ id: 'p1', status: 'pending_coach', is_deleted: false, is_other: false }],
    _hasPendingFPs: prep !== 'processing',
    // the bar at 46%, as on the boards
    _pendingDeadline: new Date(new Date(created).getTime() + (Date.now() - new Date(created).getTime()) / 0.46).toISOString(),
  };
}

function lessons(prep) {
  return [
    pendingLesson(prep),
    { id: 'l2', created_at: ago(2), title: 'Rumba walks: settle into the standing leg', lesson_type: 'private', status: 'scored', focus_points: fps(6) },
    { id: 'l3', created_at: ago(9), title: 'Cha-cha timing on the chassé', lesson_type: 'private', status: 'scored', focus_points: fps(5) },
    { id: 'l4', created_at: ago(17), title: 'Jive kicks and flicks', lesson_type: 'group', status: 'scored', focus_points: fps(3) },
    { id: 'l5', created_at: ago(40), title: 'Paso doble: chest up through the appel', lesson_type: 'private', status: 'scored', focus_points: fps(7) },
    { id: 'l6', created_at: ago(46), title: 'Waltz rise and fall', lesson_type: 'group', status: 'scored', focus_points: fps(4) },
  ];
}
const MINUTES = { l2: 60, l3: 45, l4: 60, l5: 60, l6: 60 };
const DANCER = { id: 'dev-me', name: 'Alexandra', dance_style: 'Latin' };
const NOTES = [1, 2, 3, 4, 5, 6].map((i) => ({ id: `n${i}`, content: 'Note', created_at: ago(i * 3) }));

const HOME = {
  user: { id: 'dev-me', name: 'Alexandra', dance_style: 'Latin', solo_practice_frequency: '3_4_per_week' },
  category: null,
  slots: [
    { id: 'dev-fp-1', name: 'Stay Left', subtitle: 'Remain on your partner\'s left side throughout the pivot, never step in front of him.', train_target: 2 },
    { id: 'dev-fp-2', name: 'Rib Cage Travel', subtitle: 'Take the rib cage across before the weight, then let the hips follow.', train_target: 2 },
    { id: 'dev-fp-3', name: 'Knee Bounce', subtitle: 'Keep the bounce soft and even through the knees on every count.', train_target: 3 },
  ],
  readiness: {
    percent: 71,
    focuses: [
      { focusPointId: 'dev-fp-1', done: 0, target: 2 },
      { focusPointId: 'dev-fp-2', done: 2, target: 2 },
      { focusPointId: 'dev-fp-3', done: 3, target: 3 },
    ],
  },
  lessons: { solo: { ...pendingLesson('review'), corrections: 0, _preparing: true }, couple: null },
  weekActivity: { 1: { sessions: [{}] } },
  coachLink: { id: 'dev-coach', name: 'Marius Iepure' },
};

export default function DevPending({ navigation, route }) {
  const show = route?.params?.show || 'home';
  if (show === 'home') return <HomeScreen navigation={navigation} preview={HOME} />;
  const prep = show === 'list' ? 'review' : 'processing';
  const preview = {
    inputs: lessons(prep),
    notes: NOTES,
    minutesById: MINUTES,
    dancer: DANCER,
    view: show === 'cal' ? 'calendar' : 'list',
    notReadyId: show === 'notready' ? 'dev-pending' : null,
  };
  return <LogScreen key={show} navigation={navigation} preview={preview} />;
}
