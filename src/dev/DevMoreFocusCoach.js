// DEV ONLY — "More focus points", coach side (DevCouple group 'morecoach').
//   show 'list'           → DX-More-CoachList (roster rows; a student at 100+)
//   show 'detail'         → DX-More-CoachDetail (100+%, Bonus card, setting row)
//   show 'detail-locked'  → the same page before the unlock (locked bonus rows)
//   show 'setting'        → DC-Level-Setting (sheet, Automatic)
//   show 'setting-manual' → DC-Level-Setting-Manual (sheet, I choose)
// The real pieces fed mock data: nothing is fetched (Save in the sheet calls
// the server and fails without a session — expected here).
import React from 'react';
import { View } from 'react-native';
import { DomeBackground } from '../components/dome';
import { Row, SectionHead } from '../screens/coach/CoachHomeScreen';
import {
  DetailFrame, DetailTop, ReadyArc, Figures, Tile, SectionTitle, FocusCard, Timeline, LessonCard,
} from '../screens/coach/StudentDetailScreen';
import { BonusCard, FocusSettingRow, coachBonusLine } from '../components/morefocus/coach/CoachBonus';
import FocusLevelSheet from '../components/morefocus/coach/FocusLevelSheet';
import { moreFocus } from '../services/focusLevels';

const noop = () => {};

const PRIYA = {
  percent: 100, plus: true, cycleId: 'dev-cycle', baseCount: 3,
  focuses: [
    { focusPointId: 'a', name: 'Even second step', done: 2, target: 2 },
    { focusPointId: 'b', name: 'Rise on the end of one', done: 2, target: 2 },
    { focusPointId: 'c', name: 'Early spot', done: 2, target: 2 },
  ],
  bonus: [
    { focusPointId: 'x', name: 'Spot Early', done: 2, target: 2 },
    { focusPointId: 'y', name: 'Free the Neck', done: 0, target: 2 },
  ],
  lockedCount: 0,
};

const DETAIL = {
  percent: 100, plus: true, cycleId: 'dev-cycle', baseCount: 3, minutesRemaining: 14,
  focuses: PRIYA.focuses,
  bonus: [
    { focusPointId: 'x', name: 'Spot Early', done: 1, target: 2 },
    { focusPointId: 'y', name: 'Free the Neck', done: 0, target: 2 },
  ],
  lockedCount: 0,
};

const LOCKED = {
  percent: 67, plus: false, cycleId: 'dev-cycle', baseCount: 3, minutesRemaining: 14,
  focuses: [
    { focusPointId: 'a', name: 'Even second step', done: 2, target: 2 },
    { focusPointId: 'b', name: 'Rise on the end of one', done: 2, target: 2 },
    { focusPointId: 'c', name: 'Early spot', done: 0, target: 2 },
  ],
  bonus: [],
  lockedCount: 2,
};
const LOCKED_ROWS = [{ id: 'x', name: 'Spot Early' }, { id: 'y', name: 'Free the Neck' }];

const FIFTY = {
  percent: 50,
  focuses: [
    { focusPointId: 'a', name: 'Even second step', done: 0, target: 2 },
    { focusPointId: 'b', name: 'Rise on the end of one', done: 2, target: 2 },
  ],
  minutesRemaining: 14,
};

const AUTO = { requestId: 'dev-req', mode: 'auto', ceiling: 5, count: null, level: 3 };
const MANUAL = { requestId: 'dev-req', mode: 'manual', ceiling: 5, count: 4, level: 3 };

const TIMELINE = [
  { key: 1, label: 'Sun 29 Nov', title: 'Early spot', detail: '7 min' },
  { key: 2, label: 'Sat 28 Nov', title: 'Rise on the end of one', detail: '6 min' },
  { key: 3, label: 'Tue 24 Nov', title: 'Rise on the end of one', detail: '7 min' },
];

function List() {
  const m = moreFocus(PRIYA);
  const priyaLeft = coachBonusLine(m, PRIYA.focuses);
  return (
    <View style={{ flex: 1 }}>
      <DomeBackground />
      <View style={{ paddingTop: 397 }}>
        <Row first name="Loic Viatte" readiness={null} trend="flat" left="0 of 3 focus points trained" right="Never practised" rightBright questions={1} onPress={noop} label="Loic" />
        <SectionHead label="On track" count={5} />
        <Row first name="Chloé Fontaine" readiness={50} trend="down" left="2 of 5 focus points trained" right="2 days ago" onPress={noop} label="Chloé" />
        <Row name="Priya Raman" readiness={100} plus trend="down" left={priyaLeft} right="Yesterday" onPress={noop} label="Priya" />
      </View>
    </View>
  );
}

function Detail({ readiness, setting, locked = [], children }) {
  const m = moreFocus(readiness);
  const rows = (readiness.focuses || []).map((f) => ({ id: f.focusPointId, name: f.name, done: f.done, target: f.target, progress: `${f.done} of ${f.target}` }));
  return (
    <View style={{ flex: 1 }}>
      <DetailFrame top={<DetailTop onBack={noop} title="Chloé Fontaine" sub="Ballroom · 2 lessons" canSwitch category="ballroom" onSelect={noop} initials="CF" />}>
        <ReadyArc percent={readiness.percent} plus={m.plus} />
        <Figures left={{ n: 3, unit: '×', label: 'since last private' }} right={{ n: readiness.minutesRemaining, label: 'minutes left' }} />
        <View style={{ flexDirection: 'row', gap: 10, paddingTop: 20, paddingHorizontal: 16 }}>
          <Tile n={1} label="To validate" alert onPress={noop} />
          <Tile n={2} label="Questions" onPress={noop} />
          <Tile n={0} label="Duplicates" onPress={noop} />
        </View>
        <SectionTitle title="Focus points" right="from last private" />
        <FocusCard rows={rows} onPress={noop} />
        {(m.plus || (m.hasCycle && m.lockedCount > 0)) ? (
          <>
            <SectionTitle title="Bonus" right={m.plus ? 'unlocked at 100%' : 'unlocks at 100%'} />
            <BonusCard bonus={m.plus ? m.bonus : []} locked={locked} lockedCount={m.lockedCount} />
          </>
        ) : null}
        {setting ? <FocusSettingRow setting={setting} onPress={noop} /> : null}
        <SectionTitle title="Practice" right="3 sessions · 20 min" />
        <Timeline items={TIMELINE} />
        <LessonCard label="Sun 22 Nov · last private with you" title="Waltz — rise and fall" detail="2 corrections" onPress={noop} />
      </DetailFrame>
      {children}
    </View>
  );
}

export default function DevMoreFocusCoach({ route }) {
  const show = route?.params?.show || 'list';
  if (show === 'list') return <List />;
  if (show === 'detail') return <Detail readiness={DETAIL} setting={AUTO} />;
  if (show === 'detail-locked') return <Detail readiness={LOCKED} setting={AUTO} locked={LOCKED_ROWS} />;
  const manual = show === 'setting-manual';
  return (
    <Detail readiness={FIFTY} setting={null}>
      <FocusLevelSheet
        visible
        onClose={noop}
        studentId="dev-chloe"
        studentName="Chloé Fontaine"
        category="ballroom"
        setting={manual ? MANUAL : AUTO}
        pronoun="she"
        onSaved={noop}
      />
    </Detail>
  );
}
