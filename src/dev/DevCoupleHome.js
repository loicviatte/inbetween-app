// DEV ONLY — couple previews, group "home". See DevCouple.js.
//   show 'home'   → Train (HomeScreen) with a couple focus among the solo ones (DP-Couple-Home)
//   show 'lesson' → a couple lesson's detail (ClassDetailScreen, DP-Couple-Lesson)
// The real screens, fed mock data through their `preview` prop: nothing is
// fetched or written.
import React from 'react';
import HomeScreen from '../screens/HomeScreen';
import ClassDetailScreen from '../screens/ClassDetailScreen';

const COUPLE_ID = 'dev-couple';

const HOME = {
  user: { id: 'dev-me', name: 'Alexandra', dance_style: 'Latin', solo_practice_frequency: '3_4_per_week' },
  category: null,
  couple: {
    coupleId: COUPLE_ID,
    partner: { id: 'dev-theo', name: 'Theo Lang', avatarUrl: null },
    doesLatin: true,
    doesBallroom: false,
  },
  coupleSlots: [
    { id: 'dev-cfp-1', couple_id: COUPLE_ID, name: 'Promenade connection', subtitle: 'Keep the connection between you both all the way through the promenade.', train_target: 2 },
  ],
  coupleReadiness: { percent: 0, focuses: [{ focusPointId: 'dev-cfp-1', done: 0, target: 2 }] },
  slots: [
    { id: 'dev-fp-1', name: 'Rib Cage Travel', subtitle: 'Take the rib cage across before the weight, then let the hips follow.', train_target: 2 },
    { id: 'dev-fp-2', name: 'Knee Bounce', subtitle: 'Keep the bounce soft and even through the knees on every count.', train_target: 3 },
  ],
  readiness: {
    percent: 100,
    focuses: [
      { focusPointId: 'dev-fp-1', done: 2, target: 2 },
      { focusPointId: 'dev-fp-2', done: 3, target: 3 },
    ],
  },
  lessons: {
    solo: null,
    couple: { id: 'dev-lesson', created_at: '2026-11-17T18:00:00Z', lesson_type: 'couple', teacher_name: 'Marius Iepure', corrections: 3 },
  },
  weekActivity: { 0: { sessions: [{}, {}] } },
  coachLink: { id: 'dev-coach', name: 'Marius Iepure' },
};

const LESSON = {
  item: {
    id: 'dev-lesson',
    created_at: '2026-11-17T18:00:00Z',
    lesson_type: 'couple',
    couple_id: COUPLE_ID,
    title: 'Pivots, rib cage and bounce',
    teacher_name: 'Marius Iepure',
    transcript: 'x',
    class_summary: 'Marius worked on the pivot sequence. The main thread was holding your place on his left side instead of stepping in front of him. He asked you to take the rib cage across before the weight, and to keep the bounce soft and even on the slow counts as much as on the quick ones.',
    focus_points: [
      { id: 'a', name: 'Promenade connection', tier: 'critical', status: 'active' },
      { id: 'b', name: 'Rib Cage Travel', tier: 'important', status: 'active' },
      { id: 'c', name: 'Knee Bounce', tier: 'important', status: 'active' },
    ],
  },
  pair: { initials: ['AL', 'TL'], partnerName: 'Theo Lang' },
  questions: [
    { id: 'q1', message: 'How do I stay on his left when the pivot speeds up?', reply: 'Lead with the hip, not the shoulder.' },
    { id: 'q2', message: 'Should the bounce be the same on the slow counts?', reply: 'Yes — same depth, just spread over the count.' },
  ],
  notes: [{ id: 'n1', content: 'Pivots', linked_class_input_id: 'dev-lesson', created_at: '2026-11-17T20:00:00Z' }],
};

export default function DevCoupleHome({ navigation, route }) {
  const show = route?.params?.show || 'home';
  if (show === 'lesson') {
    return <ClassDetailScreen navigation={navigation} route={{ ...route, params: { inputId: 'dev-lesson', preview: LESSON } }} />;
  }
  return <HomeScreen navigation={navigation} preview={HOME} />;
}
