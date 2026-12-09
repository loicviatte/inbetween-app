// DEV ONLY — the bonus unlock motion (board DM-Motion-Bonus), DevCouple group 'motion'.
//   show 'play' → Train at 86%, then the motion plays (replays on every jump-file bump)
//   show 'end'  → the motion's final frame (cards + buttons)
//   show 'one'  → one bonus point (singular copy), plays
//   show 'play4' / 'play5' → 4 / 5 base points (one gold stroke each), plays
// Train behind is the real HomeScreen fed mock data (nothing fetched).
import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import HomeScreen from '../screens/HomeScreen';
import BonusUnlockMotion from '../components/motion/BonusUnlockMotion';
import { currentJump } from './devJump';

const HOME = {
  user: { id: 'dev-me', name: 'Alexandra', dance_style: 'Latin', solo_practice_frequency: '3_4_per_week' },
  category: null,
  slots: [
    { id: 'dev-fp-1', name: 'Stay Left', subtitle: 'Remain on your partner\'s left side throughout the pivot.', train_target: 2 },
    { id: 'dev-fp-2', name: 'Rib Cage Travel', subtitle: 'Take the rib cage across before the weight, then let the hips follow.', train_target: 2 },
    { id: 'dev-fp-3', name: 'Knee Bounce', subtitle: 'Keep the bounce soft and even through the knees on every count.', train_target: 3 },
  ],
  readiness: {
    percent: 86,
    focuses: [
      { focusPointId: 'dev-fp-1', done: 1, target: 2 },
      { focusPointId: 'dev-fp-2', done: 2, target: 2 },
      { focusPointId: 'dev-fp-3', done: 3, target: 3 },
    ],
  },
  lessons: { solo: { id: 'l1', created_at: new Date(Date.now() - 2 * 86400000).toISOString(), title: 'Rumba walks', lesson_type: 'private', status: 'scored', focus_points: [], corrections: 3 }, couple: null },
  weekActivity: { 1: { sessions: [{}] } },
  coachLink: { id: 'dev-coach', name: 'Marius Iepure' },
};

// 4 / 5 base points: Home with a cycle (the outermost half drilled, the rest done).
const MORE = [
  { id: 'dev-fp-4', name: 'Hip Settle', subtitle: 'Let the hip settle before the next step starts.', train_target: 2 },
  { id: 'dev-fp-5', name: 'Free Arm Finish', subtitle: 'Finish the line through the fingers, then release.', train_target: 2 },
];
function homeN(n, percent) {
  const slots = [HOME.slots[0], ...MORE.slice(0, n - 3), ...HOME.slots.slice(1)];
  return {
    ...HOME,
    slots: slots.slice(0, 3),
    extra: slots.slice(3),
    readiness: {
      cycleId: 'dev-cycle', coachRequestId: 'dev-cr', unlockSeen: true, levelOffer: 'none', bonus: [], plus: false, lockedCount: 2,
      percent, baseCount: n,
      focuses: slots.map((fp, i) => ({ focusPointId: fp.id, name: fp.name, done: i === 0 ? 1 : fp.train_target, target: fp.train_target })),
    },
  };
}
const SETUPS = {
  play: { home: HOME, base: 3, from: 86 },
  end: { home: HOME, base: 3, from: 86 },
  one: { home: HOME, base: 3, from: 86 },
  play4: { home: homeN(4, 88), base: 4, from: 88 },
  play5: { home: homeN(5, 90), base: 5, from: 90 },
};

const BONUS = [
  { focusPointId: 'b1', name: 'Spot Early', category: 'Technique', description: 'Find your spot before the turn starts, not during it.', target: 2 },
  { focusPointId: 'b2', name: 'Free the Neck', category: 'Performance', description: 'Let the head finish the line.', target: 2 },
];

export default function DevBonusMotion({ navigation, route }) {
  const show = route?.params?.show || 'play';
  const n = currentJump()?.n ?? 0;
  const [run, setRun] = useState(0);
  const setup = SETUPS[show] || SETUPS.play;
  return (
    <View style={{ flex: 1, backgroundColor: '#05070b' }}>
      <HomeScreen key={show} navigation={navigation} preview={setup.home} />
      <Player key={`${show}:${n}:${run}`} show={show} setup={setup} onReplay={() => setRun((r) => r + 1)} />
    </View>
  );
}

// Remounted on every jump bump / replay, so each one plays from the start.
function Player({ show, setup, onReplay }) {
  // Train plays its own intro on mount: start once it has settled ('end': at once).
  const [visible, setVisible] = useState(show === 'end');
  const [started, setStarted] = useState(show === 'end');
  useEffect(() => {
    if (started) return undefined;
    const id = setTimeout(() => { setStarted(true); setVisible(true); }, 2500);
    return () => clearTimeout(id);
  }, [started]);
  return (
    <>
      <BonusUnlockMotion
        visible={visible}
        percentFrom={setup.from}
        baseCount={setup.base}
        bonus={show === 'one' ? BONUS.slice(0, 1) : BONUS}
        startAtEnd={show === 'end'}
        onStart={(fp) => console.log('[DevBonusMotion] start', fp?.name)}
        onLater={() => console.log('[DevBonusMotion] later')}
        onDone={() => setVisible(false)}
      />
      {started && !visible ? (
        <TouchableOpacity
          onPress={onReplay}
          style={{ position: 'absolute', top: 60, alignSelf: 'center', padding: 10, backgroundColor: '#222', borderRadius: 10 }}
        >
          <Text style={{ color: '#fff' }}>Replay</Text>
        </TouchableOpacity>
      ) : null}
    </>
  );
}
