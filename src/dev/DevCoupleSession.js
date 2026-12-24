// DEV ONLY — couple previews, group "session". See DevCouple.js.
// params.show:
//   'start'          DP-Couple-Start    couple focus, before the session
//   'active'         DP-Couple-Active   couple focus, running (03:42 of 5 min)
//   'forgotten'      own point, a 20 min timer left running for 43 h
//   'done'           DP-Couple-Done     the moment, with the partner
//   'notforme'       DP-NotForMe-Start  own point from a couple lesson, the "?"
//   'notforme-sheet' DP-NotForMe-Sheet  the "?" sheet open
//   'notforme-done'  DP-NotForMe-Done   back on All focus points, the toast
//                    (params.choice: 'partner' | 'couple' | 'unsure')
// The real FocusSessionScreen / SessionDoneFlow, fed sample rows (no network).
import React from 'react';
import { View, Text, ScrollView } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Dome } from '../theme/dome';
import { DomeBackground, BackPill, Glass, useDomeTop } from '../components/dome';
import { Caret } from '../components/dome/icons';
import { AllFocusTabs, AllFocusHead, AllFocusCard, allFocusStyles as af } from '../screens/AllFocusPointsScreen';
import RedirectToast from '../components/couple/session/RedirectToast';
import { redirectToastText } from '../services/couple/redirectToast';
import FocusSessionScreen from '../screens/FocusSessionScreen';
import SessionDoneFlow from '../components/SessionDoneFlow';
import { setActiveSession } from '../storage/activeSession';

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

// DP-NotForMe-Done: what is left after "Stay Left" went away.
const LEFT = [
  { id: 'dev-rib', name: 'Rib Cage Travel', subtitle: 'Take your rib cage across before the step, so the movement reads.', _target: 2, _done: 2, meta: 'Main focus · Tue 17 Nov' },
  { id: 'dev-knee', name: 'Knee Bounce', subtitle: 'Keep the bounce alive in the knees on every count.', _target: 3, _done: 3, meta: 'Secondary focus · Tue 17 Nov' },
];
const noop = () => {};

function NotForMeDone({ choice }) {
  const top = useDomeTop();
  const text = redirectToastText({ name: SOLO_FP.name, choice, partnerFirst: 'Theo', coachFirst: NAMES.coach });
  return (
    <View style={{ flex: 1, backgroundColor: Dome.bg }}>
      <DomeBackground />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: top, paddingBottom: 124 }}>
        <View style={af.top}>
          <BackPill label="Train" onPress={noop} />
          <Glass style={af.style}><Text style={af.styleT}>Latin</Text><Caret /></Glass>
        </View>
        <View style={af.hero}>
          <View>
            <Text style={af.heroN}>0</Text>
            <Text style={af.heroL}>left to train</Text>
          </View>
          <View style={af.tally}>
            <View style={af.tallyRow}><Text style={af.tallyN}>2</Text><Text style={af.tallyL}>active</Text></View>
            <View style={af.tallyLine} />
            <View style={af.tallyRow}><Text style={af.tallyN}>3</Text><Text style={af.tallyL}>past</Text></View>
          </View>
        </View>
        <View style={af.tabsRow}>
          <AllFocusTabs
            options={[{ key: 'all', label: 'All' }, { key: 'solo', label: 'Solo' }, { key: 'couple', label: 'Couple' }, { key: 'group', label: 'Group' }]}
            value="all"
            onChange={noop}
          />
        </View>
        <AllFocusHead title="Active" count={2} />
        <View style={af.cards}>
          {LEFT.map((it) => <AllFocusCard key={it.id} item={it} kind="solo" meta={it.meta} onPractice={noop} />)}
        </View>
        <AllFocusHead title="Past" count={3} />
      </ScrollView>
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(5,7,11,0)', 'rgba(5,7,11,0.9)', Dome.bg]}
        locations={[0, 0.7, 1]}
        style={af.bottomFade}
      />
      <RedirectToast visible still text={text} onUndo={noop} />
    </View>
  );
}

function Forgotten({ navigation, route }) {
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => {
    setActiveSession({ sessionId: 'dev-forgotten', focusPointId: SOLO_FP.id, focusPointName: SOLO_FP.name, duration: 20, startedAt: Date.now() - 2570 * 60000 });
    setReady(true);
  }, []);
  if (!ready) return null;
  const params = { focusPointId: SOLO_FP.id, focusPointData: SOLO_FP, sessionId: 'dev-forgotten', rank: 1, sessionCount: 3 };
  return <FocusSessionScreen navigation={navigation} route={{ ...route, params }} />;
}

export default function DevCoupleSession({ navigation, route }) {
  const show = route?.params?.show || 'start';
  const n = route?.params?.n || 0;

  if (show === 'forgotten') return <Forgotten key={n} navigation={navigation} route={route} />;
  if (show === 'notforme-done') return <NotForMeDone key={n} choice={route?.params?.choice || 'partner'} />;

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
