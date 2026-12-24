// DEV ONLY — the Focus points tab (design page 13) with the design's own data,
// for review screenshots. `show` is the name of the board: 'r1-01' … 'r5-05'.
// Nothing is fetched or saved; the coach's buttons change the data in memory.
import React, { useState } from 'react';
import { View, ScrollView } from 'react-native';
import { BackPill, CoupleTone, DomeScreen, DomeCard, Initials, Segmented } from '../components/dome';
import { Dome } from '../theme/dome';
import LessonHeader from '../components/lessons/focus/LessonHeader';
import CoachFocusPanel from '../components/lessons/focus/CoachFocusPanel';
import StudentFocusPanel from '../components/lessons/focus/StudentFocusPanel';
import AttendanceSheet, { AttendanceButton } from '../components/lessons/focus/AttendanceSheet';
import { NotSentPopup } from '../components/lessons/focus/sheets';
import { recipients } from '../components/lessons/focus/focusLogic';
import { LessonsToValidate, ListHead, NeedYouHead } from '../components/coach/LessonsToValidate';
import { QuestionRow } from '../components/coach/QuestionRow';
import DevLive from './DevLive';
import DevVideo from './DevVideo';

const pt = (key, min, audience, name, subtitle, drill, more) => ({
  key, id: key, table: 'focus_points', rowIds: [key], offsetSec: min * 60 + 5, audience, ownAudience: audience,
  name, subtitle, drill, state: 'waiting', flaggedBy: null, flagged: false, ...more,
});
const HIP = ['Hip Settle Logic', 'Push out through the leg on count 2 and cha cha counts; never produce the hip deliberately.', 'Slow cha cha walks, hold count 2 for two beats. Five minutes a day.'];
const YORK = ['New Yorker Timing', 'Arrive together on count 2 and hold the line for one beat.', 'New Yorkers to a metronome at 100, hold the line on 2.'];
const RONDE = ['Ronde Control', 'Collect the ronde under your body, never let the leg escape far from the standing leg.', 'Ten slow rondes on each side at the barre, eyes on the mirror.'];
const LEAD = ['Lead From The Body', 'Start the lead from your centre before the arm moves.', 'Lead a hand-to-hand with no arms, body only.'];
const HAND = ['Hand-to-Hand Shape', 'Keep the same distance on the way in and on the way out.', 'Spot turns side by side, one metre between you.'];
const FOOT = ['Foot Activation', 'Push actively through the heel and foot on every direction change and back basic.', 'Back basic with a resistance band under the foot, 3 sets of 16.'];

const A = { id: 'a', name: 'Alexandra', initials: 'AL', short: 'Alexandra' };
const J = { id: 'b', name: 'Jian Jun', initials: 'JJ', short: 'Jian Jun' };
const GUEST = { ...J, id: null, guest: true };
const couple = (points, more) => ({ classId: 'c', kind: 'couple', durationMin: 45, a: A, b: J, locks: [], points, ...more });

const SIX = [
  pt('p1', 6, 'a', ...HIP), pt('p2', 13, 'together', ...YORK), pt('p3', 20, 'a', ...RONDE),
  pt('p4', 26, 'b', ...LEAD), pt('p6', 39, 'a', ...FOOT), pt('p5', 45, 'together', ...HAND),
];
const set = (points, state, keys) => points.map((p) => (!keys || keys.includes(p.key) ? { ...p, state } : p));
const GUEST_POINTS = [pt('g1', 8, 'a', ...HIP), pt('g2', 18, 'a', ...RONDE), pt('g3', 31, 'a', ...FOOT)];
const GUEST_LESSON = couple(GUEST_POINTS, { b: GUEST, locks: [{ key: 'l1', offsetSec: 38 * 60 }] });
const BUSY = couple([
  pt('q1', 4, 'a', ...HIP), pt('q2', 9, 'a', ...RONDE), pt('q3', 14, 'a', ...FOOT),
  pt('q4', 20, 'a', 'Cuban Break Timing', 'Hold count 4 a little longer before the break.', 'Slow repetitions in front of the mirror, three times a week.'),
  pt('q5', 26, 'a', 'Spot Turn Balance', 'Fix your eyes before the turn starts.', 'Slow spot turns, three each side.'),
  pt('q6', 33, 'a', ...LEAD), pt('q7', 40, 'a', ...HAND),
], { b: GUEST, locks: [{ key: 'k1', offsetSec: 11.5 * 60 }, { key: 'k2', offsetSec: 28 * 60 }, { key: 'k3', offsetSec: 37 * 60 }] });
const SOLO = { classId: 's', kind: 'solo', durationMin: 45, a: A, b: null, locks: [], points: [pt('s1', 7, 'solo', ...HIP), pt('s2', 19, 'solo', ...RONDE), pt('s3', 33, 'solo', ...FOOT)] };
const GROUP = {
  classId: 'g', kind: 'group', durationMin: 60, a: null, b: null, locks: [], points: [
    pt('w1', 14, 'group', 'Even Second Step', 'Make step two as long as step one; do not rush the side step.', 'Natural turns along the long side, counting “one, twooo, three” out loud.'),
    pt('w2', 32, 'group', 'Rise At The End Of One', 'Start the rise as the first step ends and never drop before three.', 'Box steps at half speed, four bars.'),
  ],
};
const MIA = couple(set(SIX, 'sent'), { a: { id: 'a', name: 'Mia', initials: 'MI', short: 'Mia' }, b: { id: 'b', name: 'Tom', initials: 'TO', short: 'Tom' } });
const flag = (l) => ({ ...l, points: l.points.map((p) => (p.key === 'p3' ? { ...p, state: 'red', flaggedBy: 'Mia', flagged: true } : p)) });
const moved = (l, state) => ({ ...l, points: l.points.map((p) => (p.key === 'p3' ? { ...p, state, audience: 'b' } : p)) });

const student = (l) => ({ ...l, a: { ...l.a, short: 'You' }, points: l.points.map((p) => ({ ...p, state: 'waiting' })) });
const ALEX = student(couple([SIX[0], SIX[1], SIX[2], { ...SIX[5], offsetSec: 32 * 60 }, SIX[4]]));
const JIAN = student(couple([SIX[1], { ...SIX[3], audience: 'a', ownAudience: 'a' }, SIX[5]], { a: { ...J }, b: { ...A } }));
const ALEX_GUEST = student(couple(GUEST_POINTS, { b: GUEST, locks: [{ key: 'l1', offsetSec: 25 * 60 }, { key: 'l2', offsetSec: 38 * 60 }] }));

const ROLL = [
  ['Priya Raman', 'yes', true], ['Daniel Okafor', 'pending', null], ['Sofia Ricci', 'yes', false],
  ['Nina Farrow', 'yes', true], ['Chloé Fontaine', 'no', false], ['Loic Viatte', 'yes', true],
].map(([name, attendance, said]) => ({ id: name, name, attendance, studentResponse: said == null ? null : { attended: said } }));
const STUDENTS = [['Tom Rivers', 'Waltz · Tuesdays'], ['Mia Lund', 'Latin · private'], ['Emma Blake', 'Waltz · Thursdays'], ['Jonas Hale', 'Ballroom · private']]
  .map(([name, danceStyle]) => ({ id: name, name, danceStyle }));

const ROWS = [
  { classId: '1', kind: 'solo', names: ['Chloé Fontaine'], date: '2026-12-13T12:00:00Z', toValidate: 3 },
  { classId: '2', kind: 'couple', names: ['Alexandra', 'Jian Jun'], initials: ['AL', 'JJ'], date: '2026-12-15T12:00:00Z', toValidate: 6 },
  { classId: '3', kind: 'group', names: [], title: 'Waltz class', date: '2026-12-17T12:00:00Z', toValidate: 0, toSend: true },
];
const FLAG_ROW = { classId: '0', kind: 'couple', names: ['Mia', 'Tom'], initials: ['MI', 'TO'], date: '2026-12-10T12:00:00Z', toValidate: 0, flagged: 1 };

const COACH = {
  'r1-01': { lesson: couple(SIX) },
  'r1-02': { lesson: couple(set(SIX, 'approved', ['p1', 'p3', 'p6'])), key: 'p4' },
  'r1-03': { lesson: couple(set(SIX, 'approved', ['p1', 'p3', 'p6', 'p4'])), key: 'p2' },
  'r1-04': { lesson: couple(set(SIX, 'approved')), key: 'p6' },
  'r1-05': { lesson: couple(set(SIX, 'approved')), key: 'p6', leave: true },
  'r1-06': { lesson: couple(set(SIX, 'sent')), key: 'p6' },
  'r1-07': { lesson: couple(set(SIX, 'red', ['p3'])) },
  'r1-08': { lesson: couple(set(SIX, 'red', ['p3'])), key: 'p3' },
  'r1-09': { lesson: couple(SIX), key: 'p3' },
  'r1-10': { lesson: GUEST_LESSON },
  'r1-11': { lesson: BUSY, key: 'q4' },
  'r1-12': { lesson: GUEST_LESSON },
  'r1-13': { lesson: GUEST_LESSON, key: 'g2', sheet: 'edit' },
  'r1-14': { lesson: GUEST_LESSON, key: 'g2', sheet: 'menu' },
  'r1-15': { lesson: GUEST_LESSON, key: 'g2', sheet: 'who', pick: 'together' },
  'r3-01': { lesson: SOLO, meta: 'Tue 15 Dec · Private · 45 min' },
  'r3-02': { lesson: { ...SOLO, points: set(SOLO.points, 'approved') }, key: 's3', meta: 'Tue 15 Dec · Private · 45 min' },
  'r4-01': { lesson: GROUP },
  'r4-02': { lesson: { ...GROUP, points: set(GROUP.points, 'approved') }, key: 'w2' },
  'r4-04': { lesson: GROUP, attendance: {} },
  'r4-05': { lesson: GROUP, attendance: { initialAdd: true, initialPicked: ['Tom Rivers', 'Emma Blake'] } },
  'r4-06': { lesson: GROUP, attendance: { initialAdd: true, initialPicked: ['Tom Rivers', 'Emma Blake'], initialSoon: true } },
  'r5-03': { lesson: flag(MIA), key: 'p3', title: 'Rumba: walks and timing', meta: 'Thu 10 Dec · Couple · 45 min' },
  'r5-04': { lesson: moved(MIA, 'approved'), key: 'p3', title: 'Rumba: walks and timing', meta: 'Thu 10 Dec · Couple · 45 min' },
  'r5-05': { lesson: moved(MIA, 'sent'), key: 'p3', title: 'Rumba: walks and timing', meta: 'Thu 10 Dec · Couple · 45 min' },
};
const STUDENT = {
  'r2-01': { lesson: ALEX },
  'r2-02': { lesson: ALEX, key: 'p2' },
  'r2-03': { lesson: JIAN, key: 'p4' },
  'r2-04': { lesson: ALEX_GUEST },
  'r2-05': { lesson: ALEX, sheet: 'ask' },
  'r2-06': { lesson: { ...ALEX, points: ALEX.points.map((p, i) => (i ? p : { ...p, flagged: true })) } },
  'r3-03': { lesson: student(SOLO), meta: 'Tue 15 Dec · Private · 45 min' },
  'r4-03': { lesson: student({ ...GROUP, a: A }) },
};

export default function DevFocusTab({ navigation, route }) {
  const show = route?.params?.show || 'r1-01';
  const back = () => navigation?.goBack?.();
  if (show.startsWith('video-')) return <DevVideo show={show.slice(6)} uri={route?.params?.uri} />;
  if (show.startsWith('live-')) return <DevLive show={show.slice(5)} />;
  if (show === 'r5-01' || show === 'r5-02') return <ActionNeeded flagged={show === 'r5-02'} back={back} />;
  if (STUDENT[show]) return <StudentLesson key={show} spec={STUDENT[show]} back={back} />;
  return <CoachLesson key={show} spec={COACH[show] || COACH['r1-01']} back={back} />;
}

const tabs = (n) => [{ key: 'summary', label: 'Summary', flex: 1 }, { key: 'focus', label: 'Focus points', badge: String(n), flex: 1.35 }, { key: 'notes', label: 'Notes', flex: 0.9 }];

function Frame({ spec, group, right, n, back, children }) {
  return (
    <DomeScreen>
      <LessonHeader
        title={spec.title || (group ? 'Waltz: rise and fall' : 'Cha Cha: hips and ronde')}
        coachName="Marius"
        meta={spec.meta || (group ? 'Thu 17 Dec · Group' : 'Tue 15 Dec · Couple · 45 min')}
        onBack={back}
        right={right}
      />
      <Segmented options={tabs(n)} value="focus" onChange={() => {}} softBadge style={{ marginHorizontal: Dome.side, marginTop: 15, marginBottom: 14 }} />
      {children}
    </DomeScreen>
  );
}

function CoachLesson({ spec, back }) {
  const [lesson, setLesson] = useState(spec.lesson);
  const [att, setAtt] = useState(!!spec.attendance);
  const group = lesson.kind === 'group';
  const edit = (fn) => { setLesson((l) => ({ ...l, points: fn(l.points) })); return Promise.resolve(true); };
  const actions = {
    approve: (g) => edit((ps) => ps.map((p) => (p.audience === g && p.state === 'waiting' ? { ...p, state: 'approved' } : p))),
    send: () => edit((ps) => ps.map((p) => ({ ...p, state: 'sent' }))),
    resolve: (point, audience) => edit((ps) => ps.map((p) => (p.key === point.key ? { ...p, audience, state: p.flaggedBy ? 'approved' : 'waiting', flaggedBy: null } : p))),
    edit: (point, v) => edit((ps) => ps.map((p) => (p.key === point.key ? { ...p, ...v } : p))),
    remove: (point) => edit((ps) => ps.filter((p) => p.key !== point.key)),
  };
  const present = ROLL.filter((r) => r.attendance === 'yes').length;
  return (
    <Frame spec={spec} group={group} n={lesson.points.length} back={back} right={group ? <AttendanceButton present={present} total={ROLL.length} onPress={() => setAtt(true)} /> : null}>
      <CoachFocusPanel lesson={lesson} presentCount={group ? present : 0} actions={actions} initialKey={spec.key} initialSheet={spec.sheet} initialPick={spec.pick} />
      <NotSentPopup visible={!!spec.leave} names={recipients(lesson)} onSend={() => {}} onLeave={back} onClose={() => {}} />
      {group ? (
        <AttendanceSheet
          visible={att}
          onClose={() => setAtt(false)}
          attendees={ROLL}
          isPresent={(r) => r.attendance === 'yes'}
          students={STUDENTS}
          onMark={() => Promise.resolve(true)}
          onAdd={() => Promise.resolve(true)}
          {...spec.attendance}
        />
      ) : null}
    </Frame>
  );
}

function StudentLesson({ spec, back }) {
  const { lesson } = spec;
  return (
    <CoupleTone on={lesson.kind === 'couple'}>
      <Frame spec={spec} group={lesson.kind === 'group'} n={lesson.points.length} back={back}>
        <StudentFocusPanel lesson={lesson} coachName="Marius" onTell={() => Promise.resolve(true)} onInvite={() => {}} initialKey={spec.key} initialSheet={spec.sheet} />
      </Frame>
    </CoupleTone>
  );
}

function ActionNeeded({ flagged, back }) {
  const rows = flagged ? [FLAG_ROW, ...ROWS] : ROWS;
  return (
    <DomeScreen>
      <ScrollView>
        <View style={{ paddingHorizontal: Dome.side }}><BackPill label="Home" onPress={back} /></View>
        <NeedYouHead total={rows.length + 2} stats={[[3, 'to validate'], [flagged ? 1 : 0, 'to check'], [2, 'questions']]} />
        <ListHead title="To validate" count={rows.length} />
        <LessonsToValidate lessons={rows} onOpen={() => {}} />
        <ListHead title="Questions" count={2} />
        <DomeCard tone="cool" radius={26} style={{ marginHorizontal: Dome.side }}>
          <QuestionRow name="Chloé Fontaine" text="Should my heel lower before or after the rise on two?" when="2 days ago" first />
          <QuestionRow name="Nina Farrow" text="Is it fine to practise the natural turn without music first?" when="yesterday" />
        </DomeCard>
      </ScrollView>
    </DomeScreen>
  );
}
