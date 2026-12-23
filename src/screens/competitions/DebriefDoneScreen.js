// After the debrief (CP-S-Debrief-Done): every category's round, place and
// how it felt; the dancer's words (read by the coach only); then the way to
// the judges' marks. The place stands alone: "of 24" only comes with the marks
// (no "number of couples" in the debrief, decision 2026-12-12).
// Lot 2: demonstration data.
import React from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { DomeScreen, CoupleTone } from '../../components/dome';
import { CpHeader, CpSection, CpCard, Divider, TextAction } from '../../components/competitions/parts';
import { DocIcon, ArrowUpRightIcon, EditIcon } from '../../components/competitions/icons';
import { ordinal } from '../../components/competitions/demo';
import { useDebriefState, usePeople } from '../../components/competitions/data';
import { Dome, DomeType } from '../../theme/dome';
import { Fonts } from '../../theme';

const felt = (f) => (f === 'OK' ? 'OK' : f.toLowerCase());

export default function DebriefDoneScreen({ navigation, route }) {
  const { mode, comp, cats: all } = useDebriefState(route?.params?.id);
  const people = usePeople();
  const cats = all.filter((c) => c.done || c.round);
  const withWords = cats.filter((c) => c.words);
  const coach = people.coach?.first || 'your coach';
  const couple = mode === 'live' ? !!comp?.couple : true;
  const seenBy = `seen by ${coach}${couple && people.partner ? `, ${people.partner.first}` : ''} and your studio`;
  if (!comp) return <DomeScreen><CpHeader title="Saved" onBack={() => navigation?.goBack?.()} /></DomeScreen>;
  return (
    <CoupleTone on={couple}>
      <DomeScreen>
        <ScrollView contentContainerStyle={r.scroll} showsVerticalScrollIndicator={false}>
          <CpHeader title={comp.name} sub={[comp.town, comp.dates].filter(Boolean).join(' · ')} onBack={() => navigation?.goBack?.()} />
          <CpSection top={20} title="Your results" right={seenBy} />
          <CpCard>
            {cats.map((c, i) => (
              <React.Fragment key={c.id}>
                {i > 0 ? <Divider /> : null}
                <View style={r.row} accessible accessibilityLabel={`${c.name}. ${c.round}${c.feel ? `, it felt ${felt(c.feel)}` : ''}. ${c.place ? `${ordinal(c.place)}${c.nCouples ? ` of ${c.nCouples}` : ''}` : ''}`}>
                  <View style={r.text}>
                    <Text style={r.name} numberOfLines={2}>{c.name}</Text>
                    <Text style={r.meta} numberOfLines={2}>{[c.done?.withdrew ? 'Withdrew' : c.round, c.feel ? `it felt ${felt(c.feel)}` : null].filter(Boolean).join(' · ')}</Text>
                  </View>
                  {c.place ? (
                    <Text style={r.place} allowFontScaling={false}>
                      {ordinal(c.place)}
                      {c.nCouples ? <Text style={r.of}>{` of ${c.nCouples}`}</Text> : null}
                    </Text>
                  ) : null}
                </View>
              </React.Fragment>
            ))}
          </CpCard>

          {withWords.length ? (
            <>
              <CpSection title="Your words" right={`only ${coach} reads them`} />
              <CpCard contentStyle={r.words}>
                {withWords.map((c, i) => (
                  <View key={c.id} style={i > 0 && { marginTop: 14 }}>
                    <Text style={r.wordsCat}>{c.name}</Text>
                    <Text style={r.wordsTxt}>{`“${c.words}”`}</Text>
                  </View>
                ))}
              </CpCard>
            </>
          ) : null}

          <CpSection title="Detailed marks" />
          <CpCard contentStyle={r.marks} onPress={() => navigation?.navigate?.('CompetitionMarksAdd', mode === 'live' ? { id: comp.id } : undefined)} accessibilityLabel="Add the judges’ marks. One link, PDF or photo for all 7 categories, once results are out.">
            <DocIcon size={20} />
            <View style={r.text}>
              <Text style={r.marksTitle}>Add the judges’ marks</Text>
              <Text style={r.meta}>{`One link, PDF or photo for all ${cats.length} categories, once results are out.`}</Text>
            </View>
            <View style={r.go}><ArrowUpRightIcon /></View>
          </CpCard>
          {mode === 'live' ? (
            <View style={{ paddingTop: 18 }}>
              <TextAction label="Edit competition" icon={<EditIcon size={16} color={Dome.link} />} onPress={() => navigation?.navigate?.('CompetitionAdd', { id: comp.id, edit: true })} />
            </View>
          ) : null}
        </ScrollView>
      </DomeScreen>
    </CoupleTone>
  );
}

const r = StyleSheet.create({
  scroll: { paddingBottom: 40 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 70, paddingVertical: 14, paddingLeft: 20, paddingRight: 20 },
  text: { flex: 1, minWidth: 0 },
  name: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  meta: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },
  place: { fontFamily: DomeType.numeric, fontSize: 20, letterSpacing: -0.5, color: Dome.fg1 },
  of: { fontFamily: Fonts.regular, fontSize: 13.5, letterSpacing: 0, color: Dome.fg2 },
  words: { paddingVertical: 18, paddingHorizontal: 20 },
  wordsCat: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  wordsTxt: { marginTop: 4, fontFamily: Fonts.regular, fontSize: 16, lineHeight: 22, color: Dome.fg1 },
  marks: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 18, paddingLeft: 22, paddingRight: 14 },
  marksTitle: { fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1 },
  go: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
});
