// The coach's view while a lesson runs, and right after End (design page 14,
// row 1). Presentational: StartClassScreen keeps the recording, the verdicts
// and the questions; the running bar at the foot is its own.
import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { DomeCard } from '../../dome';
import { Dome, DomeType } from '../../../theme/dome';
import { Fonts } from '../../../theme';
import { dayLabel } from '../../../utils/dates';
import { FC } from '../../lessons/focus/palette';
import { CheckIcon, ChevronRight } from '../../lessons/focus/icons';
import { Gold } from '../../lessons/focus/sheets';
import LessonHeader from '../../lessons/focus/LessonHeader';
import { undecided } from './liveData';

function Head({ title, meta, first }) {
  return (
    <View style={[s.head, first && { paddingTop: 16 }]}>
      <Text style={s.headT} accessibilityRole="header">{title}</Text>
      {meta != null ? <Text style={s.headM}>{meta}</Text> : null}
    </View>
  );
}

// ─── During the lesson ───────────────────────────────────────────────────────
// lastLesson: { title, summary, date, onOpen } | null · trained: { minutes, sessions }
// questions: [{ id, message }] · onVerdict(pointId, 'good' | 'not_yet' | null)
export default function LiveLesson({ name, kind, since, avatar, onBack, lastLesson, trained, points, verdicts, onVerdict, questions, answered, onQuestion, questionsTitle, top, bottom, initialOpen = null }) {
  const untouched = points.filter((p) => !p.trained).length;
  return (
    <ScrollView contentContainerStyle={{ paddingTop: top, paddingBottom: bottom }} showsVerticalScrollIndicator={false}>
      <LessonHeader title={name} meta={[kind, since ? `since ${dayLabel(since)}` : null].filter(Boolean).join(' · ')} onBack={onBack} right={avatar} />

      {lastLesson ? (
        <>
          <Head title="Last lesson" meta={dayLabel(lastLesson.date)} first />
          <DomeCard tone="cool" radius={26} style={s.card} contentStyle={s.last} onPress={lastLesson.onOpen} accessibilityLabel={`Last lesson: ${lastLesson.title}`}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.lastT} numberOfLines={1}>{lastLesson.title}</Text>
              {lastLesson.summary ? <Text style={s.lastS} numberOfLines={2}>{lastLesson.summary}</Text> : null}
            </View>
            <ChevronRight size={17} />
          </DomeCard>
        </>
      ) : null}

      <Head title="Trained so far" first={!lastLesson} />
      <View style={s.tiles}>
        <Tile n={trained.minutes} label={trained.minutes === 1 ? 'minute' : 'minutes'} />
        <Tile n={trained.sessions} label={trained.sessions === 1 ? 'session' : 'sessions'} />
        <Tile n={untouched} label={`point${untouched === 1 ? '' : 's'} not trained`} red={untouched > 0} />
      </View>

      <Head title="Need to check today" />
      {points.length ? (
        <PointList points={points} verdicts={verdicts} onVerdict={onVerdict} given={lastLesson} initialOpen={initialOpen} />
      ) : (
        <DomeCard tone="cool" radius={26} style={s.card} contentStyle={{ paddingVertical: 20, paddingHorizontal: 19 }}>
          <Text style={s.lastS}>Nothing carried over from the last lesson.</Text>
        </DomeCard>
      )}

      {questions.length ? (
        <>
          <Head title={questionsTitle} meta={questions.length} />
          <View style={{ gap: 10 }}>
            {questions.map((q) => (
              <DomeCard key={q.id} tone="cool" radius={26} style={s.card} contentStyle={s.q} onPress={() => onQuestion(q)} accessibilityLabel={q.message}>
                <Text style={s.qT}>{q.message}</Text>
                {answered[q.id] ? <Chip good label="Answered" /> : null}
                <ChevronRight size={17} />
              </DomeCard>
            ))}
          </View>
        </>
      ) : null}
    </ScrollView>
  );
}

function Tile({ n, label, red }) {
  return (
    <DomeCard tone="cool" radius={22} style={{ flex: 1 }} contentStyle={s.tile}>
      <Text style={[s.tileN, red && { color: FC.redText }]} numberOfLines={1} adjustsFontSizeToFit>{n}</Text>
      <Text style={[s.tileL, red && { color: Dome.fg2 }]}>{label}</Text>
    </DomeCard>
  );
}

function Chip({ good, label }) {
  return (
    <View style={[s.chip, good ? { borderColor: FC.greenRim } : { borderColor: 'rgba(255,255,255,0.5)' }]}>
      {good ? <CheckIcon size={12} color={FC.greenText} width={2.6} /> : null}
      <Text style={[s.chipT, { color: good ? FC.greenText : Dome.fg1 }]}>{label}</Text>
    </View>
  );
}

// ─── The points ──────────────────────────────────────────────────────────────
// ask: after End, the two choices sit under every point; during the lesson they
// come with its detail, and the choice then shows on the line.
function PointList({ points, verdicts, onVerdict, given, ask, initialOpen = null }) {
  const [open, setOpen] = useState(initialOpen);
  return (
    <DomeCard tone="cool" radius={26} style={s.card} contentStyle={s.list}>
      {points.map((p, i) => {
        const on = open === p.id;
        const v = verdicts[p.id];
        const choices = (
          <View style={[s.choices, ask && !on && { paddingTop: 1 }]}>
            <Choice label="Validate" check on={v === 'good'} onPress={() => onVerdict(p.id, v === 'good' ? null : 'good')} />
            <Choice label="Still needs to train" on={v === 'not_yet'} onPress={() => onVerdict(p.id, v === 'not_yet' ? null : 'not_yet')} />
          </View>
        );
        return (
          <View key={p.id}>
            {i > 0 ? <View style={s.sep} /> : null}
            <TouchableOpacity style={s.point} onPress={() => setOpen(on ? null : p.id)} activeOpacity={0.75} accessibilityRole="button" accessibilityState={{ expanded: on }} accessibilityLabel={`${p.name}, ${p.trained ? `${p.minutes} minutes trained` : 'not trained'}`}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={s.pointRow}>
                  <Text style={s.pointT} numberOfLines={2}>{p.name}</Text>
                  {v && !ask ? <Chip good={v === 'good'} label={v === 'good' ? 'Validated' : 'Still training'} />
                    : <Text style={[s.pointM, !p.trained && { color: FC.redText }]}>{p.trained ? `${p.minutes} min` : 'Not trained'}</Text>}
                </View>
                <View style={s.track}><View style={[s.fill, { width: `${Math.round(p.ratio * 100)}%` }]} /></View>
              </View>
              <View style={{ transform: [{ rotate: on ? '-90deg' : '90deg' }] }}><ChevronRight size={16} /></View>
            </TouchableOpacity>
            {on ? <Detail p={p} given={ask ? null : given} /> : null}
            {ask || on ? choices : null}
          </View>
        );
      })}
    </DomeCard>
  );
}

function Detail({ p, given }) {
  return (
    <View style={{ paddingBottom: 2 }}>
      {p.subtitle ? <Text style={s.body}>{p.subtitle}</Text> : null}
      {p.drill ? <><Text style={s.label}>DRILL</Text><Text style={[s.body, { color: Dome.fg1 }]}>{p.drill}</Text></> : null}
      <Text style={s.label}>TRAINED</Text>
      {p.sessions.length ? p.sessions.map((x) => (
        <View key={x.id} style={s.session}><Text style={s.sessionT}>{dayLabel(x.date)}</Text><Text style={s.sessionT}>{x.minutes} min</Text></View>
      )) : <Text style={s.sessionT}>Not yet</Text>}
      {given ? <Text style={s.given} numberOfLines={2}>Given on {dayLabel(given.date)} · {given.title}</Text> : null}
    </View>
  );
}

function Choice({ label, check, on, onPress }) {
  return (
    <TouchableOpacity style={[s.choice, on && s.choiceOn]} onPress={onPress} activeOpacity={0.8} accessibilityRole="button" accessibilityState={{ selected: !!on }}>
      {check ? <CheckIcon size={13} color={on ? '#000000' : '#FFFFFF'} width={2.8} /> : null}
      <Text style={[s.choiceT, on && s.choiceTOn]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>{label}</Text>
    </TouchableOpacity>
  );
}

// ─── After End ───────────────────────────────────────────────────────────────
// Each point is asked once; there is no way to skip. extra: what the old page
// also said (the recording, notifications).
export function LessonEnd({ minutes, who, date, points, verdicts, onVerdict, onDone, extra, top, bottom, initialOpen }) {
  const left = undecided(points, verdicts);
  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ paddingTop: top, paddingBottom: bottom + 52 + 24 }} showsVerticalScrollIndicator={false}>
        <View style={s.endTop}><Text style={s.endTopT}>Lesson ended · {minutes} min</Text></View>
        <Text style={s.endT} accessibilityRole="header">{points.length ? 'Last lesson’s points' : 'Lesson saved'}</Text>
        <Text style={s.endS}>{points.length ? [who, date ? `from ${dayLabel(date)}` : null].filter(Boolean).join(' · ') : `No points from a last lesson to check${who ? ` with ${who}` : ''}.`}</Text>
        {points.length ? <View style={{ marginTop: 17 }}><PointList ask points={points} verdicts={verdicts} onVerdict={onVerdict} initialOpen={initialOpen} /></View> : null}
        {extra}
      </ScrollView>
      <View style={[s.done, { bottom }]}>
        {left ? (
          <View style={s.left} accessibilityLiveRegion="polite"><Text style={s.leftT}>{left} point{left === 1 ? '' : 's'} left to decide</Text></View>
        ) : <Gold label="Done" onPress={onDone} />}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'baseline', gap: 9, paddingHorizontal: 20, paddingTop: 15, paddingBottom: 8.5 },
  headT: { fontFamily: Fonts.medium, fontSize: 18, lineHeight: 23, color: Dome.fg1 },
  headM: { fontFamily: Fonts.regular, fontSize: 14.5, lineHeight: 19, color: Dome.fg2 },
  card: { marginHorizontal: Dome.side },

  last: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 19, paddingRight: 14, paddingTop: 13, paddingBottom: 14 },
  lastT: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  lastS: { fontFamily: Fonts.regular, fontSize: 15.5, lineHeight: 20, color: '#C4C6CC', marginTop: 3 },

  tiles: { flexDirection: 'row', gap: 8, marginHorizontal: Dome.side },
  tile: { minHeight: 96, paddingHorizontal: 17, paddingTop: 13, paddingBottom: 12 },
  tileN: { fontFamily: DomeType.numeric, fontSize: 25, lineHeight: 36, color: Dome.fg1 },
  tileL: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 17, color: Dome.fg2, marginTop: 1 },

  list: { paddingHorizontal: 19, paddingVertical: 2 },
  sep: { height: 1, backgroundColor: 'rgba(255,255,255,0.12)' },
  point: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 63, paddingVertical: 11, marginRight: -5 },
  pointRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 22 },
  pointT: { flex: 1, fontFamily: Fonts.medium, fontSize: 16.5, lineHeight: 21, color: Dome.fg1 },
  pointM: { fontFamily: Fonts.regular, fontSize: 14.5, lineHeight: 19, color: Dome.fg2 },
  track: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.14)', marginTop: 9, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: Dome.gold },
  chip: { height: 29, borderRadius: 14.5, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11 },
  chipT: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 18 },

  body: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 22, color: '#C4C6CC' },
  label: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 17, letterSpacing: 0.9, color: Dome.fg2, marginTop: 11, marginBottom: 3 },
  session: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  sessionT: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: '#E9EAEE' },
  given: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 19, color: Dome.fg2, marginTop: 8 },
  choices: { flexDirection: 'row', gap: 8, paddingTop: 7, paddingBottom: 14 },
  choice: { flex: 1, height: 48, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)', backgroundColor: 'rgba(255,255,255,0.03)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 9 },
  choiceOn: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  choiceT: { flexShrink: 1, fontFamily: Fonts.medium, fontSize: 15.5, color: Dome.fg1 },
  choiceTOn: { fontFamily: Fonts.semiBold, color: '#000000' },

  q: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 72, paddingLeft: 19, paddingRight: 14, paddingVertical: 14 },
  qT: { flex: 1, fontFamily: Fonts.regular, fontSize: 16, lineHeight: 21, color: Dome.fg1 },

  endTop: { height: 44, justifyContent: 'center', paddingHorizontal: 17 },
  endTopT: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, color: '#C4C6CC' },
  endT: { fontFamily: Fonts.medium, fontSize: 26, lineHeight: 32, color: Dome.fg1, paddingHorizontal: 20, marginTop: 7 },
  endS: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, color: '#C4C6CC', paddingHorizontal: 20, marginTop: 2 },
  done: { position: 'absolute', left: Dome.side, right: Dome.side },
  left: { height: 52, borderRadius: 26, borderWidth: 1, borderColor: 'rgba(255,255,255,0.13)', backgroundColor: '#18191E', alignItems: 'center', justifyContent: 'center' },
  leftT: { fontFamily: Fonts.medium, fontSize: 16.5, color: '#C4C6CC' },
});
