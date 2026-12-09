// DEV ONLY — "More focus points" previews (DevCouple group 'more').
//   show 'rings1'     → Train, 3 base strokes (DM-Rings-1)
//   show 'home4'      → Train, 4 base strokes (DX-More-Home4)
//   show 'home5'      → Train, 5 base strokes (DX-More-Home5)
//   show 'rings2'     → Train at 100% (DM-Rings-2)
//   show 'rings3'     → Train, bonus unlocked: 100+% (DM-Rings-3)
//   show 'unlock'     → Train + the bonus unlock motion (BonusUnlockMotion)
//   show 'listlocked' → All focus points, 2 more locked (DX-More-ListLocked)
//   show 'listbonus'  → All focus points, the Bonus section (DX-More-ListBonus)
//   show 'done'       → Session done on a bonus point (DX-More-Done)
//   show 'levelup'    → Train + "Ready for a 4th focus point?" (DX-Level-Up)
//   show 'leveldown'  → Train + "Busy weeks?" (DX-Level-Down)
// The real screens, fed mock data through their `preview` prop: nothing is
// fetched or written.
import React from 'react';
import { View } from 'react-native';
import HomeScreen from '../screens/HomeScreen';
import AllFocusPointsScreen from '../screens/AllFocusPointsScreen';
import SessionDoneFlow from '../components/SessionDoneFlow';

const LESSON_AT = '2026-11-17T18:00:00Z';
const FP = {
  stay: { id: 'dev-fp-1', name: 'Stay Left', tier: 'important', subtitle: 'Remain on your partner\'s left side throughout the pivot, never step in front of him.', train_target: 2, created_at: LESSON_AT },
  rib: { id: 'dev-fp-2', name: 'Rib Cage Travel', tier: 'critical', subtitle: 'Take your rib cage across before the step, so the movement reads.', train_target: 2, created_at: LESSON_AT },
  knee: { id: 'dev-fp-3', name: 'Knee Bounce', tier: 'important', subtitle: 'Keep the bounce alive in the knees on every count.', train_target: 3, created_at: LESSON_AT },
  hip: { id: 'dev-fp-4', name: 'Hip Settle', tier: 'important', subtitle: 'Let the hip settle before the next step starts.', train_target: 2, created_at: LESSON_AT },
  arm: { id: 'dev-fp-5', name: 'Free Arm Finish', tier: 'supporting', subtitle: 'Finish the line through the fingers, then release.', train_target: 2, created_at: LESSON_AT },
};
const BONUS = {
  spot: { id: 'dev-bn-1', name: 'Spot Early', subtitle: 'Find your spot before the turn starts, not during it.', train_target: 2, created_at: LESSON_AT },
  neck: { id: 'dev-bn-2', name: 'Free the Neck', subtitle: 'Let the head finish the line, without tension.', train_target: 2, created_at: LESSON_AT },
};

const base = {
  user: { id: 'dev-me', name: 'Alexandra', dance_style: 'Latin', solo_practice_frequency: '3_4_per_week' },
  category: null,
  lessons: { solo: { id: 'dev-lesson', created_at: LESSON_AT, lesson_type: 'private', teacher_name: 'Marius Iepure', corrections: 3 }, couple: null },
  weekActivity: { 1: { sessions: [{}, {}] } },
  coachLink: { id: 'dev-coach', name: 'Marius Iepure' },
};
const f = (fp, done) => ({ focusPointId: fp.id, name: fp.name, done, target: fp.train_target });
const cycle = (over) => ({ cycleId: 'dev-cycle', coachRequestId: 'dev-cr', unlockSeen: true, levelOffer: 'none', bonus: [], plus: false, lockedCount: 2, ...over });

function home(focusRows, slots, readiness, extra = []) {
  return { ...base, slots: slots.slice(0, 3), extra: [...slots.slice(3), ...extra], readiness: { ...readiness, focuses: focusRows } };
}

const HOMES = {
  rings1: home([f(FP.stay, 0), f(FP.rib, 2), f(FP.knee, 3)], [FP.stay, FP.rib, FP.knee], cycle({ percent: 71, baseCount: 3 })),
  home4: home([f(FP.stay, 0), f(FP.hip, 1), f(FP.rib, 2), f(FP.knee, 3)], [FP.stay, FP.hip, FP.rib, FP.knee], cycle({ percent: 62, baseCount: 4 })),
  home5: home([f(FP.stay, 0), f(FP.hip, 1), f(FP.rib, 2), f(FP.knee, 3), f(FP.arm, 2)], [FP.stay, FP.hip, FP.rib, FP.knee, FP.arm], cycle({ percent: 70, baseCount: 5 })),
  rings2: home([f(FP.stay, 2), f(FP.rib, 2), f(FP.knee, 3)], [FP.stay, FP.rib, FP.knee], cycle({ percent: 100, baseCount: 3 })),
  rings3: home([f(FP.stay, 2), f(FP.rib, 2), f(FP.knee, 3)], [FP.stay, FP.rib, FP.knee], cycle({
    percent: 100, baseCount: 3, plus: true, lockedCount: 0, bonusCount: 2, bonusTotal: 4, bonusDone: 1,
    bonus: [f(BONUS.spot, 1), f(BONUS.neck, 0)],
  }), [BONUS.spot, BONUS.neck]),
  // The same, the unlock not seen yet: the motion plays once over Train.
  unlock: null,
  levelup: home([f(FP.stay, 2), f(FP.rib, 2), f(FP.knee, 3)], [FP.stay, FP.rib, FP.knee], cycle({ percent: 100, baseCount: 3, levelOffer: 'offered_up' })),
  leveldown: home([f(FP.stay, 0), f(FP.rib, 1), f(FP.knee, 1)], [FP.stay, FP.rib, FP.knee], cycle({ percent: 38, baseCount: 3, levelOffer: 'stepped_down' })),
};

HOMES.unlock = { ...HOMES.rings3, readiness: { ...HOMES.rings3.readiness, unlockSeen: false } };

const withProgress = (fp, done) => ({ ...fp, _target: fp.train_target, _done: done });
const PAST = [
  { id: 'dev-past-1', name: 'Quiet Shoulders', created_at: '2026-11-03T18:00:00Z' },
  { id: 'dev-past-2', name: 'Free Arm Finish', created_at: '2026-11-03T18:00:00Z' },
  { id: 'dev-past-3', name: 'Hip Settle', created_at: '2026-10-20T18:00:00Z' },
];
const LISTS = {
  listlocked: {
    solo: [withProgress(FP.stay, 0), withProgress(FP.rib, 2), withProgress(FP.knee, 3)],
    past: PAST,
    readiness: cycle({ percent: 71, baseCount: 3, focuses: [f(FP.stay, 0), f(FP.rib, 2), f(FP.knee, 3)] }),
  },
  listbonus: {
    solo: [withProgress(FP.stay, 2), withProgress(FP.rib, 2), withProgress(FP.knee, 3)],
    past: PAST,
    readiness: cycle({ percent: 100, baseCount: 3, plus: true, lockedCount: 0, bonus: [f(BONUS.spot, 0), f(BONUS.neck, 0)], focuses: [f(FP.stay, 2), f(FP.rib, 2), f(FP.knee, 3)] }),
    bonusRows: [BONUS.spot, BONUS.neck],
  },
};

export default function DevMoreFocus({ navigation, route }) {
  const show = route?.params?.show || 'rings1';
  if (LISTS[show]) {
    return <AllFocusPointsScreen key={show} navigation={navigation} route={{ ...route, params: { preview: LISTS[show] } }} />;
  }
  if (show === 'done') {
    return (
      <View style={{ flex: 1, backgroundColor: '#05070b' }}>
        <SessionDoneFlow
          visible
          focusName="Spot Early"
          minutes={5}
          moment={{ before: 100, after: 100, done: 1, target: 2, bonus: { from: 0, to: 0.25 } }}
          coachFirst="Marius"
          onSave={async () => {}}
          onAgain={async () => {}}
        />
      </View>
    );
  }
  return <HomeScreen key={show} navigation={navigation} preview={HOMES[show] || HOMES.rings1} />;
}
