// DEV ONLY — lesson videos (design page 14, rows 2 to 5) with the design's data.
// Opened through DevFocusTab with show = 'video-r2-01' … params.uri: a sample
// video to play (none: the dark ground alone).
import React, { useState } from 'react';
import { View } from 'react-native';
import { DomeBackground, DomeScreen, Initials, Segmented, useDomeTop } from '../components/dome';
import { Dome } from '../theme/dome';
import LessonHeader from '../components/lessons/focus/LessonHeader';
import CoachFocusPanel from '../components/lessons/focus/CoachFocusPanel';
import LessonSummary from '../components/lessons/LessonSummary';
import { GivenBy } from '../components/coach/live/LiveLastLesson';
import { LiveMediaView } from '../components/video/LiveMedia';
import { FilmFrame } from '../components/video/FilmView';
import { Studio } from '../components/video/VideoStudio';
import { PointWatch, Trim, Watch } from '../components/video/PointPlayer';
import { ChooseVideoSheet, VideosButton } from '../components/video/PointVideo';
import { DeletePopup } from '../components/video/VideoStudio';
import DebriefPlayer from '../components/video/DebriefPlayer';
import { VideosView } from '../screens/VideosScreen';

const min = (m, s = 0) => m * 60 + s;
const vid = (id, offsetSec, durationSec, kind = 'video', more) => ({ id, kind, offsetSec, durationSec, sent: true, drawings: [], createdAt: '2026-12-20T10:00:00Z', ...more });
const LIVE = [vid('a', min(6, 12), 21), vid('b', min(14, 3), 34)];
const in3 = [
  ['w1', 'Waltz: rise and fall', '2026-12-20T12:00:00Z', [vid('1', min(6), 21), vid('2', min(6), 32, 'debrief'), vid('3', min(14), 34)]],
  ['w2', 'Waltz: natural turn', '2026-12-13T12:00:00Z', [vid('4', min(9), 27), vid('5', min(9), 41, 'debrief'), vid('6', min(22), 16), vid('7', min(31), 23)]],
  ['w3', 'Foxtrot: feather step', '2026-12-06T12:00:00Z', [vid('8', min(18), 30), vid('9', min(18), 38, 'debrief')]],
].flatMap(([classId, lessonTitle, lessonDate, list]) => list.map((v) => ({ ...v, classId, lessonTitle, lessonDate })));
const SHAPES = [
  { t: 'line', c: 'gold', p: [[0.508, 0.297], [0.489, 0.45]] },
  { t: 'angle', c: 'gold', p: [[0.489, 0.45], [0.427, 0.567], [0.587, 0.557]] },
  { t: 'arrow', c: 'gold', p: [[0.72, 0.498], [0.608, 0.55]] },
  { t: 'circle', c: 'gold', p: [[0.447, 0.698], [0.513, 0.698]] },
];
const pt = (k, m, name, subtitle, drill) => ({ key: k, id: k, table: 'focus_points', rowIds: [k], offsetSec: min(m, 5), audience: 'solo', ownAudience: 'solo', name, subtitle, drill, state: 'approved' });
const LESSON = {
  kind: 'solo', durationMin: 45, a: { id: 'c', name: 'Chloé Fontaine', short: 'Chloé' }, b: null, locks: [],
  points: [pt('1', 6, 'Rise On The End Of One', 'Start the rise at the end of step one and lower at the end of three, never drop.', 'Box step at the barre, eyes closed, four bars up and down.'), pt('2', 22, 'Early Spot', 'Find the mirror before the body turns.', 'Spot turns, four each side.'), pt('3', 36, 'Even Second Step', 'Step two as long as step one.', 'Natural turns, counting out loud.')],
};
const SUMMARY = {
  intro: '', story: 'You worked on the natural turn, from slow weight changes to the full figure with rise and fall. Marius kept coming back to two ideas: lower at the end of three instead of dropping, and keep step two as long as step one.',
  key_points: [{ kind: 'bounce', title: 'Rise and fall', bullets: ['Rise late, at the end of one.', 'Lower, never drop.'], quote: 'Like a lift arriving.' }, { kind: 'timing', title: 'Timing', bullets: ['Step two as long as step one.'] }],
  watch_out: [{ mistake: 'Dropping at the end of three', fix: 'Lower through the foot instead.' }, { mistake: 'Rushing step two', fix: 'It makes the turn look small.' }], next_lesson: null,
};
const STUDIO = {
  'r3-01': {}, 'r3-02': {}, 'r3-03': { tools: true }, 'r3-04': { tools: true, colors: true }, 'r3-05': { speeds: true },
  'r3-06': { tools: true, tool: 'circle', speaking: 'on', voice: 14 }, 'r3-07': { tools: true, tool: 'circle', speaking: 'paused', voice: 21 }, 'r3-09': { asking: true },
};
const nothing = () => {};

export default function DevVideo({ show, uri }) {
  const top = useDomeTop();
  const [spoken, setSpoken] = useState(null);
  const [picked, setPicked] = useState({ 'r2-02': { id: 'a' }, 'r2-05': { id: 'c', isNew: true }, 'r3-08': { id: 'd' } }[show] || null);
  if (['r2-01', 'r2-02', 'r2-05', 'r3-08'].includes(show)) {
    const videos = show === 'r2-05' ? [...LIVE, vid('c', min(18, 50), 18)] : show === 'r3-08' ? [...LIVE, vid('d', min(6, 12), 32, 'debrief')] : LIVE;
    return (
      <View style={{ flex: 1, backgroundColor: Dome.bg }}>
        <DomeBackground />
        <LiveMediaView top={top} name="Chloé Fontaine" kind="Private · Waltz" avatar={<Initials name="Chloé Fontaine" size={40} rim={0.2} />} seconds={show === 'r2-05' ? min(19, 8) : show === 'r3-08' ? min(19, 40) : min(18, 42)} source="Recording · InBetween clip" videos={videos} picked={picked} onPick={(id) => setPicked({ id })} onOpen={nothing} onFilm={nothing} onEnd={nothing} onBack={nothing} />
      </View>
    );
  }
  if (show === 'r2-03' || show === 'r2-04') return <FilmFrame lessonTime={show === 'r2-03' ? '18:50' : '19:02'} since={show === 'r2-04' ? Date.now() - 12000 : null} onClose={nothing} onPress={nothing} />;
  // What was just spoken, played back at once.
  if (spoken) return <DebriefPlayer video={vid('d', min(6, 12), spoken.durationSec, 'debrief', { uri, voiceUri: spoken.voiceUri, events: spoken.events })} onClose={() => setSpoken(null)} />;
  if (STUDIO[show]) return <Studio video={vid('a', min(6, 12), 21, 'video', { uri, drawings: show === 'r3-02' ? [] : SHAPES })} initial={STUDIO[show]} onClose={nothing} onDelete={nothing} onDebrief={async (d) => { console.log('debrief', JSON.stringify(d.events.map((e) => [e.at, e.pos, e.on, e.r, e.d?.length])), d.durationSec); setSpoken(d); }} />;
  if (['r4-02', 'r4-04', 'r4-05'].includes(show)) return <VideosView name="Chloé Fontaine" videos={in3} here="w1" onBack={nothing} onOpen={nothing} onLesson={nothing} initialMenu={show === 'r4-04'} initialFilter={show === 'r4-05' ? 'debrief' : 'all'} />;
  const moment = { start: 8, end: 20 };
  if (show === 'r5-02' || show === 'r6-03') return <Watch video={vid('a', min(6), 21, 'video', { uri })} moment={moment} n={1} name="Rise On The End Of One" onClose={nothing} onStudio={show === 'r5-02' ? nothing : null} muted autoPlay={false} />;
  // A film with the coach's comment, on and off.
  if (show === 'comment' || show === 'comment-coach') {
    const film = vid('a', min(6), 21, 'video', { uri });
    const debrief = vid('d', min(6), 32, 'debrief', { uri, sourceId: 'a', events: [{ at: 0, pos: 2, on: false, r: 1, d: SHAPES }] });
    return <PointWatch video={debrief} moment={{ start: 0, end: 32 }} film={film} debrief={debrief} n={1} name="Rise On The End Of One" onClose={nothing} onStudio={show === 'comment-coach' ? nothing : null} muted />;
  }
  if (show === 'r5-04') return <Trim video={vid('a', min(6), 21, 'video', { uri })} moment={{ start: 8, end: 20 }} onClose={nothing} onDone={nothing} />;

  const group = show === 'r4-06';
  const summary = show === 'r4-01' || group;
  const video = { of: (p) => (p.key === '1' ? { video: vid('a', min(6), 21, 'video', { uri }), moment } : null), any: true, play: nothing, trim: nothing, change: nothing, remove: nothing };
  return (
    <DomeScreen>
      <LessonHeader title={group ? 'Waltz: rise and fall through the natural turn' : 'Waltz: rise and fall'} coachName="Marius" onBack={nothing} right={<VideosButton count={3} onPress={nothing} attendance={group ? '4/6' : null} onAttendance={nothing} />} />
      <Segmented
        softBadge
        value={summary ? 'summary' : 'focus'}
        onChange={nothing}
        style={{ marginHorizontal: Dome.side, marginTop: 15, marginBottom: 14 }}
        options={[{ key: 'summary', label: 'Summary', flex: 1 }, { key: 'focus', label: 'Focus points', badge: '3', flex: 1.35 }, { key: 'notes', label: 'Notes', flex: 0.9 }]}
      />
      {summary ? <View style={{ marginTop: -14 }}><LessonSummary summary={SUMMARY} aside={<GivenBy coachName="Marius" date="2026-12-20T12:00:00Z" />} /></View>
        : <CoachFocusPanel lesson={LESSON} actions={{}} video={video} initialKey="1" initialSheet={show === 'r5-03' ? 'edit' : null} />}
      <ChooseVideoSheet visible={show === 'r5-05'} videos={in3.slice(0, 3)} currentId="1" initialPick="2" classId="w1" onUse={nothing} onClose={nothing} />
      <DeletePopup visible={show === 'r5-06'} title="Remove from this point?" body="The video stays in the lesson." action="Remove" onDelete={nothing} onClose={nothing} />
    </DomeScreen>
  );
}
