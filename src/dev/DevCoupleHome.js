// DEV ONLY — couple previews, group "home". See DevCouple.js.
//   show 'home'   → Train (HomeScreen) with a couple focus among the solo ones (DP-Couple-Home)
//   show 'lesson' → a couple lesson's detail (ClassDetailScreen, DP-Couple-Lesson),
//                   its Summary parsed from the legacy class_summary text
//   show 'lesson-v2' → the same lesson with a structured summary_json (DL-ClassDetail)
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
    // The legacy text format (yoda-extract), parsed by summaryFrom().
    class_summary: 'Marius worked on the pivot sequence. The main thread was holding your place on his left side instead of stepping in front of him. He asked you to take the rib cage across before the weight, and to keep the bounce soft and even on the slow counts as much as on the quick ones.\n\nTopics covered:\n• Stay on his left through the whole pivot series.\n• Rib cage travels across before the weight arrives.\n• The bounce comes from the knees, not the hip.\n• Same bounce depth on the slow counts as on the quick ones.\n• Arms stay bent and close in the fast footwork.\n\nDrills:\n• Pivot series to the count of 8, slow then at tempo, 5 times.\n\nWatch out:\n• Stepping in front of him in the pivot, instead of staying on his left.\n• Tendency to rush the slow counts.\n\nNext session focus:\n• Bring the pivot series up to full tempo.',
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

// Board DL-ClassDetail: the lesson with the structured summary the server writes.
const LESSON_V2 = {
  ...LESSON,
  item: {
    ...LESSON.item,
    title: 'Samba: bounce from the knees, stay on his left',
    summary_json: {
      version: 1,
      intro: 'You worked through your samba choreography from start to finish: the zigzag promenade runs, the lock steps and the pivot series.',
      story: 'Marius kept coming back to two ideas all lesson. First, your samba bounce has to come from the knees, not the hip. Second, in the partnering figures, and above all in the pivots, you need to stay on your partner’s left. Both ideas came back again and again, and each time he linked them to the same goal: a smoother, more musical samba and a stronger connection with your partner.',
      key_points: [
        { kind: 'bounce', title: 'The bounce', bullets: ['It starts in the knees, not the hip.', 'The thighs rise because the knees go forward.'], quote: 'Like someone kicking the back of your knees.' },
        { kind: 'connection', title: 'Position and connection', bullets: ['Stay on his left in the pivots.', 'Connect your centres in the ronde.'], quote: 'A pantomime wall.' },
        { kind: 'timing', title: 'Timing', bullets: ['Land on 8, turn on the “and” before 1.'], quote: null },
        { kind: 'body', title: 'Body and shape', bullets: ['The rib cage goes with the hip.', 'Lock step: relax, don’t go down.', 'Box step: one movement, not pieces.', 'Arms bent and close in fast footwork.', 'Pivot preparation: the cobra.'], quote: 'Like being pressed against a wall.' },
      ],
      watch_out: [
        { mistake: 'Stepping in front of him in the pivot,', fix: 'instead of staying on his left the whole time.' },
        { mistake: 'Going up and down in the zigzags and pivots.', fix: 'Stay at one steady, lower samba level.' },
        { mistake: 'Bending too deep on the lock step.', fix: 'It blocks your hips and makes you look stuck.' },
      ],
      next_lesson: 'Keep drilling the knee-driven bounce until your legs do it without you thinking about it.',
    },
  },
};

export default function DevCoupleHome({ navigation, route }) {
  const show = route?.params?.show || 'home';
  if (show === 'lesson' || show === 'lesson-v2') {
    const preview = show === 'lesson-v2' ? LESSON_V2 : LESSON;
    return <ClassDetailScreen key={show} navigation={navigation} route={{ ...route, params: { inputId: 'dev-lesson', preview } }} />;
  }
  return <HomeScreen navigation={navigation} preview={HOME} />;
}
