// DEV ONLY — couple previews, group "session". See DevCouple.js.
// params.show:
//   'start'          DP-Couple-Start    couple focus, before the session
//   'active'         DP-Couple-Active   couple focus, running (03:42 of 5 min)
//   'done'           DP-Couple-Done     the moment, with the partner
//   'notforme'       DP-NotForMe-Start  own point from a couple lesson, the "?"
//   'notforme-sheet' DP-NotForMe-Sheet  the "?" sheet open
// The real FocusSessionScreen / SessionDoneFlow, fed sample rows (no network).
import React from 'react';
import { View } from 'react-native';
import FocusSessionScreen from '../screens/FocusSessionScreen';
import SessionDoneFlow from '../components/SessionDoneFlow';

const COUPLE_FP = {
  id: 'dev-couple-fp',
  name: 'Promenade connection',
  subtitle: 'Keep the connection between you both all the way through the promenade.',
  context: 'Your frames stay joined from the first step of the promenade to the close.',
  drill: 'Dance the promenade slowly together, without losing the connection.\n4 × 8 counts',
  dance: ['Waltz'],
};

const SOLO_FP = {
  id: 'dev-solo-fp',
  name: 'Stay Left',
  subtitle: "Remain on your partner's left side throughout the pivot, never step in front of him.",
  context: 'Hold your lane on his left side through the whole pivot.',
  drill: 'Dance the pivot sequence slowly, holding your lane on his left side.\n4 × 8 counts\nWith partner',
  dance: ['Waltz'],
};

const NAMES = { me: 'Alex Laurent', partner: 'Theo Lambert', coach: 'Marius' };

export default function DevCoupleSession({ navigation, route }) {
  const show = route?.params?.show || 'start';
  const n = route?.params?.n || 0;

  if (show === 'done') {
    return (
      <View style={{ flex: 1, backgroundColor: '#05070b' }}>
        <SessionDoneFlow
          key={n}
          visible
          focusName={COUPLE_FP.name}
          minutes={5}
          moment={{ before: 71, after: 86, done: 1, target: 2 }}
          coachFirst={NAMES.coach}
          couple
          pair={{ me: NAMES.me, partner: NAMES.partner, partnerFirst: 'Theo' }}
          onSave={async () => {}}
          onAgain={null}
        />
      </View>
    );
  }

  const couple = show === 'start' || show === 'active';
  const params = couple
    ? {
      focusPointId: COUPLE_FP.id, focusPointData: COUPLE_FP, sessionId: 'dev', rank: 0, sessionCount: 3,
      couple: true, coupleId: null,
      preview: { ...NAMES, state: show === 'active' ? 'active' : 'start', duration: 5, timeLeft: 222 },
    }
    : {
      focusPointId: SOLO_FP.id, focusPointData: SOLO_FP, sessionId: 'dev', rank: 1, sessionCount: 3,
      preview: { ...NAMES, state: show === 'notforme-sheet' ? 'sheet' : 'start', fromCouple: true, duration: 5 },
    };
  return <FocusSessionScreen key={`${show}-${n}`} navigation={navigation} route={{ ...route, params }} />;
}
