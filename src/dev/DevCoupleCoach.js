// DEV ONLY — couple previews, group "coach". See DevCouple.js.
//   show 'validate'     → DC-Couple-Validate (Action needed, "Who is each one for?")
//   show 'new'          → DC-Couple-New (Students ▸ Couples ▸ New couple sheet)
//   show 'guest-detail' → DC-Couple-Guest-Detail (couple page, guest partner)
//   show 'guest-more'   → DC-Couple-Guest-More (its "Read more" sheet)
import React from 'react';
import { View, Alert } from 'react-native';
import { DomeBackground } from '../components/dome';
import CoupleValidateView from '../components/couple/coach/CoupleValidateView';
import NewCoupleSheet from '../components/couple/coach/NewCoupleSheet';
import CoupleGuestDetailView from '../components/couple/coach/CoupleGuestDetail';

const STUDENTS = [
  { id: 'dev-nina', name: 'Nina Farrow' },
  { id: 'dev-amy', name: 'Amy Chen' },
  { id: 'dev-leo', name: 'Leo Marsh' },
];

// Shaped as coachAudience.getCoupleGuestDetail() returns it. No couple or
// guest points: the coach never sees those (product rule).
const GUEST_DETAIL = {
  coupleId: 'dev-couple',
  category: 'ballroom',
  lessonsCount: 2,
  a: { id: 'dev-nina', name: 'Nina Farrow', role: 'follower' },
  b: { id: null, guestId: 'dev-tom', name: 'Tom', guest: true, role: 'leader' },
  counts: { toValidate: 0, questions: 1, duplicates: 0 },
  waiting: [{
    key: 'focus_points:w1', table: 'focus_points', id: 'w1',
    name: 'Even second step', subtitle: 'Step two stays as long as step one.',
    context: 'Step two stays as long as step one. The second step is cut short on the natural turn, so the rise comes too early.',
    drill: 'Four natural turns, counting the length of two out loud.',
    classInputId: 'dev-class', lessonDate: '2026-12-07T18:00:00Z', lessonKind: 'couple', category: 'ballroom', dance: 'Waltz',
  }],
  dancerPoints: [{ id: 'p1', name: 'Head stays left in promenade', done: 1, target: 2 }],
  practice: [
    { id: 's1', completedAt: '2026-11-29T18:00:00Z', focusName: 'Head stays left in promenade', durationMinutes: 18 },
    { id: 's2', completedAt: '2026-11-25T18:00:00Z', focusName: 'Head stays left in promenade', durationMinutes: 14 },
  ],
  lastLesson: { classInputId: 'dev-class-0', date: '2026-11-23T18:00:00Z', title: 'Quickstep — lock steps', corrections: 2 },
};

const LESSON = {
  classInputId: 'dev-class',
  coupleId: 'dev-couple',
  date: '2026-12-07T18:00:00Z',
  dance: null,
  a: { id: 'dev-nina', name: 'Nina', role: 'follower' },
  b: { id: null, guestId: 'dev-tom', name: 'Tom', guest: true, role: 'leader' },
  points: [
    { key: 'c1', table: 'couple_focus_points', id: 'c1', audience: 'couple', needsCheck: false, name: 'Shared rise through the natural turn', subtitle: 'Rise together at the end of one, not one after the other.' },
    { key: 'c2', table: 'couple_focus_points', id: 'c2', audience: 'couple', needsCheck: true, name: 'Frame stays wide on the lock step', subtitle: 'Keep the elbows away from the body as the feet close.' },
    { key: 'f1', table: 'focus_points', id: 'f1', audience: 'a', needsCheck: false, name: 'Head stays left in promenade', subtitle: 'Let the head arrive late, after the body has turned.' },
    { key: 'f2', table: 'focus_points', id: 'f2', audience: 'b', needsCheck: false, name: 'Lead from the body', subtitle: 'The turn starts in the centre, the arms only follow.' },
    { key: 'f3', table: 'focus_points', id: 'f3', audience: 'a', needsCheck: false, name: 'Even second step', subtitle: 'Step two stays as long as step one.' },
  ],
};

export default function DevCoupleCoach({ navigation, route }) {
  const show = route?.params?.show || 'validate';
  if (show === 'validate') {
    return (
      <CoupleValidateView
        lesson={LESSON}
        onBack={() => navigation?.goBack?.()}
        onApprove={(pts) => Alert.alert('Preview', pts.map((p) => `${p.name} → ${p.audience}`).join('\n'))}
        onEdit={() => {}}
        onAssistant={() => {}}
      />
    );
  }
  if (show === 'new') {
    return (
      <View style={{ flex: 1 }}>
        <DomeBackground />
        <NewCoupleSheet
          visible
          onClose={() => navigation?.goBack?.()}
          students={STUDENTS}
          initialStudentId="dev-nina"
          initialName="Tom"
          onCreate={(c) => Alert.alert('Preview', JSON.stringify(c))}
        />
      </View>
    );
  }
  if (show === 'guest-detail' || show === 'guest-more') {
    return (
      <CoupleGuestDetailView
        key={show}
        detail={GUEST_DETAIL}
        title="Nina & Tom"
        initials="NT"
        styleLabel="Ballroom"
        readiness={{ percent: 80, minutesRemaining: 12 }}
        initialMoreKey={show === 'guest-more' ? 'focus_points:w1' : null}
        onBack={() => navigation?.goBack?.()}
        onTile={() => {}}
        onLesson={() => {}}
        onAudience={async (p, v) => { Alert.alert('Preview', `${p.name} → ${v}`); }}
      />
    );
  }
  return <View style={{ flex: 1 }}><DomeBackground /></View>;
}
