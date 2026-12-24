// DEV ONLY — the lesson running (design page 14, row 1) with the design's data.
// Opened through DevFocusTab with show = 'live-r1-01' … 'live-r1-09'.
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { DomeBackground, Glass, Initials, useDomeTop } from '../components/dome';
import { Dome, DomeType } from '../theme/dome';
import { Fonts } from '../theme';
import LiveLesson, { LessonEnd } from '../components/coach/live/LiveLesson';
import { LastLessonView } from '../components/coach/live/LiveLastLesson';
import { livePoints } from '../components/coach/live/liveData';

const SINCE = '2026-11-22T12:00:00Z';
const POINTS = livePoints(
  [{ focusPointId: '1', name: 'Rise on the end of one', done: 2, target: 2 }, { focusPointId: '2', name: 'Early spot', done: 1.06, target: 2 }, { focusPointId: '3', name: 'Even second step', done: 0, target: 2 }],
  [{ id: '2', subtitle: 'Find the mirror with your eyes before the body turns.', drill: 'Spot turns along the wall, one every four counts.' }],
  [{ id: 'a', focusPointId: '1', minutes: 7, date: '2026-11-25T12:00:00Z' }, { id: 'b', focusPointId: '1', minutes: 6, date: '2026-11-27T12:00:00Z' }, { id: 'c', focusPointId: '2', minutes: 7, date: '2026-11-29T12:00:00Z' }],
);
const SUMMARY = {
  intro: '', story: 'Natural turn, from slow weight changes to the full figure with rise and fall. Most corrections were about lowering at the end of three instead of dropping, and keeping step two as long as step one.',
  key_points: [{ kind: 'bounce', title: 'Rise and fall', bullets: ['Rise late, at the end of one. Lower, never drop.'] }, { kind: 'timing', title: 'Timing', bullets: ['Step two as long as step one.'] }], watch_out: [], next_lesson: null,
};
const pt = (k, min, name, subtitle, drill) => ({ key: k, id: k, rowIds: [k], offsetSec: min * 60 + 5, audience: 'solo', ownAudience: 'solo', name, subtitle, drill, state: 'sent' });
const LESSON = {
  kind: 'solo', durationMin: 45, a: { id: 'c', name: 'Chloé Fontaine', short: 'Chloé' }, b: null, locks: [],
  points: [pt('1', 9, 'Rise On The End Of One', 'Start the rise at the end of step one and lower at the end of three, never drop.', 'Box step at the barre, eyes closed, four bars up and down.'), pt('2', 22, 'Early Spot', 'Find the mirror before the body turns.', 'Spot turns, four each side.'), pt('3', 36, 'Even Second Step', 'Step two as long as step one.', 'Natural turns, counting out loud.')],
};
const PRESET = { 'r1-03': { 1: 'good', 3: 'not_yet' }, 'r1-07': { 1: 'good', 3: 'not_yet' }, 'r1-08': { 1: 'good', 3: 'not_yet' }, 'r1-09': { 1: 'good', 2: 'good', 3: 'not_yet' } };

export default function DevLive({ show }) {
  const top = useDomeTop();
  const [verdicts, setVerdicts] = useState(PRESET[show] || {});
  const onVerdict = (id, v) => setVerdicts((x) => ({ ...x, [id]: v }));
  if (['r1-07', 'r1-08', 'r1-09'].includes(show)) {
    return (
      <View style={{ flex: 1, backgroundColor: Dome.bg }}>
        <DomeBackground />
        <LessonEnd minutes={45} who="Chloé" date={SINCE} points={POINTS} verdicts={verdicts} onVerdict={onVerdict} onDone={() => {}} top={top} bottom={30} initialOpen={show === 'r1-08' ? '2' : null} />
      </View>
    );
  }
  const last = { 'r1-04': {}, 'r1-05': { initialTab: 'focus' }, 'r1-06': { initialTab: 'focus', initialPopup: true } }[show];
  return (
    <View style={{ flex: 1, backgroundColor: Dome.bg }}>
      <DomeBackground />
      <LiveLesson
        name="Chloé Fontaine"
        kind="Private"
        since={SINCE}
        avatar={<Initials name="Chloé Fontaine" size={40} rim={0.2} />}
        lastLesson={{ title: 'Waltz: rise and fall', summary: SUMMARY.story, date: SINCE, onOpen: () => {} }}
        trained={{ minutes: 20, sessions: 3 }}
        points={POINTS}
        verdicts={verdicts}
        onVerdict={onVerdict}
        questions={[{ id: 'q1', message: 'Should my heel lower before or after the rise on two?' }, { id: 'q2', message: 'Is it fine to practise without music first?' }]}
        questionsTitle="Chloé’s questions"
        answered={{}}
        onQuestion={() => {}}
        top={top}
        bottom={124}
        initialOpen={show === 'r1-02' ? '2' : null}
      />
      {last ? <LastLessonView data={{ lesson: LESSON, notes: [], date: SINCE, summary: SUMMARY }} title="Waltz: rise and fall" coachName="Marius" onBack={() => {}} top={top} {...last} /> : null}
      <View style={d.foot}>
        <Glass radius={38} style={d.run}>
          <View style={{ flex: 1 }}>
            <Text style={d.time}>18:42</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 2 }}><View style={d.dot} /><Text style={d.src}>Recording</Text></View>
          </View>
          <TouchableOpacity style={d.end}><Text style={d.endT}>End</Text></TouchableOpacity>
        </Glass>
      </View>
    </View>
  );
}

const d = StyleSheet.create({
  foot: { position: 'absolute', left: 16, right: 16, bottom: 26 },
  run: { height: 76, paddingLeft: 24, paddingRight: 10, flexDirection: 'row', alignItems: 'center', gap: 12 },
  time: { fontFamily: DomeType.numeric, fontSize: 26, lineHeight: 34, marginVertical: -2, letterSpacing: -0.5, color: Dome.fg1 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#ff6b5e' },
  src: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  end: { height: 56, paddingHorizontal: 28, borderRadius: 28, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  endT: { fontFamily: Fonts.semiBold, fontSize: 17, color: '#000000' },
});
