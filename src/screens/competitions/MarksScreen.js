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
import { CpHeader, CpSection, CpCard, CategoryNav, Divider, Pill, IconLine, HeaderInitials, TextAction } from '../../components/competitions/parts';
import { ArcFigure } from '../../components/competitions/CountdownArc';
import { InfoIcon, PlayIcon, EditIcon } from '../../components/competitions/icons';
import { DEMO_DEBRIEF_CATEGORIES, DEMO_MARKS, DEMO_NUMBER, DEMO_COACH_STUDENT, ordinal, FEELINGS } from '../../components/competitions/demo';
import { useCompetition, useLiveLoad } from '../../components/competitions/data';
import { fetchReading, fetchFeelings } from '../../components/competitions/live';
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
const HEAD_H = 32;
const ROW_H = 46;
// The judges' table: the dance names stay put on the left, the judges' columns
// scroll sideways (14 judges do not fit on a phone).
function Table({ m }) {
  const final = m.kind === 'final';
  return (
    <CpCard>
      <View style={t.wrap} accessibilityRole="grid" accessibilityLabel="Marks by judge and by dance">
        <View style={t.fixed}>
          <View style={t.head}><Text style={t.hTxt}>Judge</Text></View>
          {m.dances.map((d) => (
            <View key={d.dance} style={t.row}>
              <Text style={t.dance} numberOfLines={1}>{d.dance}</Text>
            </View>
          ))}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={t.scroll}>
          <View style={t.table}>
            <View style={t.head}>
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
      </View>
    </CpCard>
  );
}

export default function MarksScreen({ navigation, route }) {
  const params = route?.params || {};
  const coach = !!params.coach;
  const { mode, comp } = useCompetition(params.id, params.studentId);
  const isLive = mode === 'live';
  // Live: the categories that have marks, in the order danced.
  const liveCats = isLive ? (comp?.categories || []).filter((k) => k.result) : [];
  const cats = isLive ? liveCats : DEMO_DEBRIEF_CATEGORIES;
  const [index, setIndex] = useState(Math.max(0, Math.min(Math.max(cats.length - 1, 0), params.index || 0)));
  const catId = isLive ? cats[index]?.id : null;
  const { data: live } = useLiveLoad(() => (catId ? fetchReading(catId) : Promise.resolve(null)), [catId]);
  const { data: feelings } = useLiveLoad(() => (coach && params.studentId && liveCats.length ? fetchFeelings(liveCats.map((k) => k.id), params.studentId) : Promise.resolve({})), [coach, params.studentId, liveCats.length]);
  if (isLive && (!comp || !cats.length || !live?.reading)) {
    return <DomeScreen><CpHeader title={coach ? comp?.name || 'Marks' : 'Your marks'} sub={comp?.name} onBack={() => navigation?.goBack?.()} /></DomeScreen>;
  }
  const f = isLive ? feelings?.[catId] : null;
  const cat = isLive ? { ...cats[index], feel: f?.feel ? FEELINGS[f.feel - 1] : null, words: f?.words || null } : cats[index];
  const m = isLive ? live.reading : marksFor(index);
  const number = isLive ? live.number : DEMO_NUMBER;
  const placeText = m.placeText || (m.place ? ordinal(m.place) : '');
  const final = m.kind === 'final';
  const total = final ? 0 : m.dances.reduce((a, d) => a + d.recalled.reduce((x, y) => x + y, 0), 0);
  const possible = m.judges.length * m.dances.length;

  return (
    <CoupleTone on={!coach}>
      <DomeScreen>
        <ScrollView contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {coach ? (
            <CpHeader
              title={isLive ? comp.name : 'International Championships'}
              sub={isLive ? comp.dates : `${DEMO_COACH_STUDENT.name} · Tue 13 – Thu 15 Oct`}
              onBack={() => navigation?.goBack?.()}
              right={isLive ? null : <HeaderInitials initials={DEMO_COACH_STUDENT.initials} />}
            />
          ) : (
            <CpHeader title="Your marks" sub={isLive ? comp.name : 'International Championships'} onBack={() => navigation?.goBack?.()} />
          )}
          <CategoryNav
            index={index}
            count={cats.length}
            name={cat.name}
            onPrev={() => setIndex(index - 1)}
            onNext={() => setIndex(index + 1)}
            onAll={() => (isLive ? navigation?.goBack?.() : navigation?.navigate?.('CompetitionDebriefDone'))}
            track="rgba(255,255,255,0.5)"
          />
          <View style={{ height: 8 }} />
          {final ? (
            <ArcFigure value={placeText} caption={`${cat.name} · ${m.round}`} />
          ) : (
            <ArcFigure value={total} unit="marks" caption={`${cat.name} · ${m.round}`} />
          )}
          <View style={s.chips}>
            {number ? <Pill label={`Number ${number}`} /> : null}
            {m.couples ? <Pill label={`${m.couples} couples`} /> : null}
            {coach && cat.feel ? <Pill label={`It felt ${cat.feel === 'OK' ? 'OK' : cat.feel.toLowerCase()}`} /> : (
              <Pill label={final || m.cutoff == null ? `${m.judges.length} judges` : `${m.cutoff} marks went through`} />
            )}
          </View>

          {coach && cat.words ? (
            <>
              <CpSection title="In her words" right="only you read this" />
              <CpCard contentStyle={s.words}>
                <Text style={s.wordsTxt}>{`“${cat.words}”`}</Text>
                {isLive ? null : <View style={s.voice}>
                  <GlassIconButton iconNode={<PlayIcon />} label="Play her voice note, 42 seconds" onPress={() => {}} />
                  <View style={s.track} />
                  <Text style={s.time}>0:42</Text>
                </View>}
              </CpCard>
            </>
          ) : null}

          {final && !coach ? (
            <>
              <CpSection title="That day" />
              <CpCard>
                {[
                  // placeText may already say "of 2".
                  ['Place', m.couples && !/ of /.test(placeText) ? `${placeText} of ${m.couples}` : placeText],
                  // No best dance when every dance got the same place.
                  ['Best dance that day', m.bestDance || null],
                  ['To strengthen', m.toStrengthen],
                ].filter(([, v]) => v).map(([k, v], i) => (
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
          {isLive && !coach ? (
            <View style={{ paddingTop: 18 }}>
              <TextAction label="Edit competition" icon={<EditIcon size={16} color={Dome.link} />} onPress={() => navigation?.navigate?.('CompetitionAdd', { id: comp.id, edit: true })} />
            </View>
          ) : null}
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
  wrap: { flexDirection: 'row', paddingTop: 16, paddingBottom: 6 },
  fixed: { width: 128, paddingLeft: 20 },
  scroll: { flexGrow: 1 },
  table: { flexGrow: 1, paddingRight: 18 },
  head: { flexDirection: 'row', alignItems: 'center', height: HEAD_H },
  hTxt: { fontFamily: Fonts.regular, fontSize: 12.5, color: Dome.fg2 },
  col: { width: COL, textAlign: 'center' },
  last: { width: 48, textAlign: 'right' },
  row: { flexDirection: 'row', alignItems: 'center', height: ROW_H, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.10)' },
  dance: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.fg1, paddingRight: 8 },
  cell: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link, fontVariant: ['tabular-nums'] },
  total: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.fg1 },
  dotCell: { alignItems: 'center', justifyContent: 'center', height: 20 },
  dotOn: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#FFFFFF' },
  dotOff: { width: 5, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)' },
});
