// DEV ONLY — couple previews, group "coach". See DevCouple.js.
//   show 'validate' → DC-Couple-Validate (Action needed, "Who is each one for?")
import React from 'react';
import { View, Alert } from 'react-native';
import { DomeBackground } from '../components/dome';
import CoupleValidateView from '../components/couple/coach/CoupleValidateView';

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
  return <View style={{ flex: 1 }}><DomeBackground /></View>;
}
