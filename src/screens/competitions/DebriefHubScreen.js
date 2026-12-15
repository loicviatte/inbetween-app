// "How did it go?" for a competition with several categories
// (CP-S-Debrief-Hub): one list, in the order danced, filled in any order.
// A category filled in shows its place (or "place to come" when only the
// round is known); the next one to do carries the screen's one gold action.
// The place stands alone here: with no "number of couples" in the debrief
// (decision 2026-12-12), "of 24" only comes with the marks.
// Lot 1/2: demonstration data (components/competitions/demo).
import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { DomeScreen, CoupleTone } from '../../components/dome';
import { CpHeader, CpSection, CpCard, Divider, IconLine, TextAction } from '../../components/competitions/parts';
import { ArcFigure } from '../../components/competitions/CountdownArc';
import { ChevronRightIcon, LockIcon, EditIcon } from '../../components/competitions/icons';
import { ordinal } from '../../components/competitions/demo';
import { useDebriefState, usePeople } from '../../components/competitions/data';
import { Dome, DomeType } from '../../theme/dome';
import { Fonts } from '../../theme';

export default function DebriefHubScreen({ navigation, route }) {
  const { mode, comp, cats } = useDebriefState(route?.params?.id);
  const people = usePeople();
  const coach = people.coach?.first || 'Your coach';
  const partner = people.partner?.first;
  const state = cats.map((c) => c.done);
  const filled = state.filter(Boolean).length;
  const nextIndex = state.findIndex((x) => !x); // the first one not filled in
  const open = (index) => navigation?.navigate?.('CompetitionDebrief', mode === 'live' ? { id: comp.id, index } : { index });
  const couple = mode === 'live' ? !!comp?.couple : true;
  if (!comp || !cats.length) return <DomeScreen><CpHeader title="How did it go?" onBack={() => navigation?.goBack?.()} /></DomeScreen>;

  return (
    <CoupleTone on={couple}>
      <DomeScreen>
        <ScrollView contentContainerStyle={h.scroll} showsVerticalScrollIndicator={false}>
          <CpHeader title="How did it go?" sub={comp.name} onBack={() => navigation?.goBack?.()} />
          <ArcFigure value={filled} unit={`of ${cats.length}`} caption="categories filled in" fraction={filled / cats.length} />
          <CpSection top={20} title="Your categories" right="in the order you danced" />
          <CpCard>
            {cats.map((cat, i) => {
              const done = state[i];
              const meta = done ? `${cat.day} · ${done.withdrew ? 'withdrew' : done.round}` : cat.day;
              return (
                <React.Fragment key={cat.id}>
                  {i > 0 ? <Divider /> : null}
                  <TouchableOpacity style={h.row} onPress={() => open(i)} activeOpacity={0.7} accessibilityRole="button"
                    accessibilityLabel={`${cat.name}, ${meta}. ${done ? (done.place ? `${ordinal(done.place)}${done.nCouples ? ` of ${done.nCouples}` : ''}` : 'place to come') : 'Add result'}`}
                  >
                    <View style={h.text}>
                      <Text style={h.name} numberOfLines={2}>{cat.name}</Text>
                      <Text style={h.meta} numberOfLines={1}>{meta}</Text>
                    </View>
                    {done ? (
                      done.place ? (
                        <Text style={h.place} allowFontScaling={false}>
                          {ordinal(done.place)}
                          {done.nCouples ? <Text style={h.of}>{` of ${done.nCouples}`}</Text> : null}
                        </Text>
                      ) : (
                        <Text style={h.toCome}>place to come</Text>
                      )
                    ) : i === nextIndex ? (
                      <LinearGradient colors={[Dome.goldTop, Dome.gold]} style={h.add}>
                        <Text style={h.addTxt}>Add result</Text>
                      </LinearGradient>
                    ) : (
                      <ChevronRightIcon />
                    )}
                  </TouchableOpacity>
                </React.Fragment>
              );
            })}
          </CpCard>
          <IconLine small icon={<LockIcon />} style={h.note}>
            {`Fill them in any order, now or later. ${coach}${couple && partner ? `, ${partner}` : ''} and your studio see places and rounds. Only ${coach} reads how it felt.`}
          </IconLine>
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

const h = StyleSheet.create({
  scroll: { paddingBottom: 40 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 70, paddingVertical: 14, paddingLeft: 20, paddingRight: 14 },
  text: { flex: 1, minWidth: 0 },
  name: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  meta: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },
  place: { fontFamily: DomeType.numeric, fontSize: 18, letterSpacing: -0.5, color: Dome.fg1, paddingRight: 4 },
  of: { fontFamily: Fonts.regular, fontSize: 13.5, letterSpacing: 0, color: Dome.fg2 },
  toCome: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2, paddingRight: 4 },
  add: { height: 36, paddingHorizontal: 16, borderRadius: 18, justifyContent: 'center' },
  addTxt: { fontFamily: Fonts.semiBold, fontSize: 14, color: Dome.onGold },
  note: { paddingTop: 16, paddingHorizontal: Dome.textSide, gap: 10 },
});
