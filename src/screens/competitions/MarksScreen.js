// The marks of one category, once confirmed (CP-S-Marks, CP-S-Marks-Recall).
//   final    the place under the arc; "That day": place, best dance that day,
//            to strengthen; then each judge's placing, dance by dance
//   earlier  the marks under the arc; a white dot for each judge who recalled
//            the couple, dance by dance, and the total (same view for the coach)
// Categories move with previous / next and the segment bar, as in the debrief.
// The coach's view (CP-C-Debrief, params { coach: true }): the same marks on the
// blue ground, with how it felt and her words — read by the coach only (and a
// minor's parent), never by the studio (decision 2026-12-12).
// Demonstration data. Categories past the first two borrow their shape
// from the demo marks, with the debrief's round and place.
import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { DomeScreen, CoupleTone, GlassIconButton } from '../../components/dome';
import { CpHeader, CpSection, CpCard, CategoryNav, Divider, Pill, IconLine, HeaderInitials } from '../../components/competitions/parts';
import { ArcFigure } from '../../components/competitions/CountdownArc';
import { InfoIcon, PlayIcon } from '../../components/competitions/icons';
import { DEMO_DEBRIEF_CATEGORIES, DEMO_MARKS, DEMO_NUMBER, DEMO_COACH_STUDENT, ordinal } from '../../components/competitions/demo';
import { Dome } from '../../theme/dome';
import { Fonts } from '../../theme';

const LATIN = ['Cha Cha', 'Samba', 'Rumba', 'Paso Doble', 'Jive'];
const BALLROOM = ['Waltz', 'Tango', 'Viennese Waltz', 'Foxtrot', 'Quickstep'];

function marksFor(i) {
  const cat = DEMO_DEBRIEF_CATEGORIES[i];
  if (DEMO_MARKS[cat.id]) return DEMO_MARKS[cat.id];
  const dances = cat.name.includes('Ballroom') ? BALLROOM : LATIN;
  const base = cat.round === 'Final' ? DEMO_MARKS['ic-1'] : DEMO_MARKS['ic-2'];
  return {
    ...base,
    round: cat.round,
    place: cat.place,
    dances: base.dances.map((d, k) => ({ ...d, dance: dances[k] })),
  };
}

const COL = 26;
function Table({ m }) {
  const final = m.kind === 'final';
  return (
    <CpCard>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={t.scroll}>
        <View style={t.table} accessibilityRole="grid" accessibilityLabel="Marks by judge and by dance">
          <View style={t.head}>
            <Text style={[t.hTxt, t.first]}>Judge</Text>
            {m.judges.map((j) => <Text key={j} style={[t.hTxt, t.col]}>{j}</Text>)}
            <Text style={[t.hTxt, t.last]}>{final ? 'Place' : 'Marks'}</Text>
          </View>
          {m.dances.map((d) => {
            const total = final ? null : d.recalled.reduce((a, b) => a + b, 0);
            return (
              <View key={d.dance} style={t.row} accessible accessibilityLabel={final
                ? `${d.dance}: ${d.marks.join(', ')}. ${ordinal(d.place)}`
                : `${d.dance}: ${total} of ${m.judges.length} judges recalled you`}
              >
                <Text style={[t.dance, t.first]} numberOfLines={1}>{d.dance}</Text>
                {final
                  ? d.marks.map((v, k) => <Text key={k} style={[t.cell, t.col]}>{v}</Text>)
                  : d.recalled.map((v, k) => (
                    <View key={k} style={[t.col, t.dotCell]}>
                      <View style={v ? t.dotOn : t.dotOff} />
                    </View>
                  ))}
                <Text style={[t.total, t.last]}>{final ? ordinal(d.place) : total}</Text>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </CpCard>
  );
}

export default function MarksScreen({ navigation, route }) {
  const cats = DEMO_DEBRIEF_CATEGORIES;
  const coach = !!route?.params?.coach;
  const [index, setIndex] = useState(Math.max(0, Math.min(cats.length - 1, route?.params?.index || 0)));
  const cat = cats[index];
  const m = marksFor(index);
  const final = m.kind === 'final';
  const total = final ? 0 : m.dances.reduce((a, d) => a + d.recalled.reduce((x, y) => x + y, 0), 0);
  const possible = m.judges.length * m.dances.length;

  return (
    <CoupleTone on={!coach}>
      <DomeScreen>
        <ScrollView contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {coach ? (
            <CpHeader
              title="International Championships"
              sub={`${DEMO_COACH_STUDENT.name} · Tue 13 – Thu 15 Oct`}
              onBack={() => navigation?.goBack?.()}
              right={<HeaderInitials initials={DEMO_COACH_STUDENT.initials} />}
            />
          ) : (
            <CpHeader title="Your marks" sub="International Championships" onBack={() => navigation?.goBack?.()} />
          )}
          <CategoryNav
            index={index}
            count={cats.length}
            name={cat.name}
            onPrev={() => setIndex(index - 1)}
            onNext={() => setIndex(index + 1)}
            onAll={() => navigation?.navigate?.('CompetitionDebriefDone')}
            track="rgba(255,255,255,0.5)"
          />
          <View style={{ height: 8 }} />
          {final ? (
            <ArcFigure value={ordinal(m.place)} caption={`${cat.name} · ${m.round}`} />
          ) : (
            <ArcFigure value={total} unit="marks" caption={`${cat.name} · ${m.round}`} />
          )}
          <View style={s.chips}>
            <Pill label={`Number ${DEMO_NUMBER}`} />
            <Pill label={`${m.couples} couples`} />
            {coach && cat.feel ? <Pill label={`It felt ${cat.feel === 'OK' ? 'OK' : cat.feel.toLowerCase()}`} /> : (
              <Pill label={final ? `${m.judges.length} judges` : `${m.cutoff} marks went through`} />
            )}
          </View>

          {coach && cat.words ? (
            <>
              <CpSection title="In her words" right="only you read this" />
              <CpCard contentStyle={s.words}>
                <Text style={s.wordsTxt}>{`“${cat.words}”`}</Text>
                <View style={s.voice}>
                  <GlassIconButton iconNode={<PlayIcon />} label="Play her voice note, 42 seconds" onPress={() => {}} />
                  <View style={s.track} />
                  <Text style={s.time}>0:42</Text>
                </View>
              </CpCard>
            </>
          ) : null}

          {final && !coach ? (
            <>
              <CpSection title="That day" />
              <CpCard>
                {[
                  ['Place', `${ordinal(m.place)} of ${m.couples}`],
                  ['Best dance that day', m.bestDance],
                  ['To strengthen', m.toStrengthen],
                ].map(([k, v], i) => (
                  <React.Fragment key={k}>
                    {i > 0 ? <Divider /> : null}
                    <View style={s.dayRow}>
                      <Text style={s.dayKey}>{k}</Text>
                      <Text style={s.dayVal}>{v}</Text>
                    </View>
                  </React.Fragment>
                ))}
              </CpCard>
            </>
          ) : null}

          <CpSection
            title="Marks by judge"
            right={final ? `final · ${m.finalists} couples` : `${m.round.toLowerCase()} · ${m.judges.length} judges`}
          />
          <Table m={m} />
          {coach ? null : <IconLine small icon={<InfoIcon />} style={s.note}>
            {final
              ? `Each number is where one judge placed you in that dance, from 1 to ${m.finalists}.`
              : `A white dot is a judge who wanted you in the next round. ${possible} marks were possible.`}
          </IconLine>}
        </ScrollView>
      </DomeScreen>
    </CoupleTone>
  );
}

const s = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, paddingTop: 16, paddingHorizontal: Dome.side },
  dayRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, paddingVertical: 13, paddingHorizontal: 20 },
  dayKey: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  dayVal: { flexShrink: 1, fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1, textAlign: 'right' },
  note: { paddingTop: 14, paddingHorizontal: Dome.textSide, gap: 10 },
  words: { padding: 20, gap: 14 },
  wordsTxt: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 22, color: Dome.fg1 },
  voice: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  track: { flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.18)' },
  time: { fontFamily: Fonts.regular, fontSize: 14, color: Dome.link, fontVariant: ['tabular-nums'] },
});

const t = StyleSheet.create({
  scroll: { flexGrow: 1 },
  table: { flexGrow: 1, minWidth: 322, paddingTop: 16, paddingRight: 18, paddingBottom: 6, paddingLeft: 20 },
  head: { flexDirection: 'row', alignItems: 'center', paddingBottom: 8 },
  hTxt: { fontFamily: Fonts.regular, fontSize: 12.5, color: Dome.fg2 },
  first: { flexGrow: 1, flexBasis: 92, flexShrink: 0 },
  col: { width: COL, textAlign: 'center' },
  last: { width: 48, textAlign: 'right' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.10)' },
  dance: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.fg1 },
  cell: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link, fontVariant: ['tabular-nums'] },
  total: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.fg1 },
  dotCell: { alignItems: 'center', justifyContent: 'center', height: 20 },
  dotOn: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#FFFFFF' },
  dotOff: { width: 5, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)' },
});
