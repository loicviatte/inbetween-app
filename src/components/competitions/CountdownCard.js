// The countdown card on Home, between the dome and the two tiles
// (CP-S-Home-Far / -Prep / -Pending / -Plan).
//   far      neutral: the next competition and how many days
//   prep     preparation period: gold rim, gold trophy and figure
//   pending  added by the coach, not confirmed: a white "Review", no countdown
//   plan     an accepted plan running: as prep, with when corrections resume
//   add      no competition yet (live data): opens the list to add one —
//            not drawn in the designs, the quiet card with a chevron
import React from 'react';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { CpCard, CP } from './parts';
import { TrophyIcon, ChevronRightIcon } from './icons';
import { Dome, DomeType } from '../../theme/dome';
import { Fonts } from '../../theme';

export default function CountdownCard({ card, onPress, style }) {
  // With a large text size the countdown (or "Review") drops under the words,
  // which keep the whole width instead of shrinking to a letter.
  const { fontScale } = useWindowDimensions();
  if (!card) return null;
  const lit = card.state === 'prep' || card.state === 'plan';
  const stacked = fontScale > 1.3;
  return (
    <CpCard
      style={[c.card, style]}
      contentStyle={[c.inner, stacked && c.innerStacked]}
      outline={lit ? CP.goldLine : null}
      onPress={onPress}
      accessibilityLabel={card.label}
    >
      <View style={c.icon}>
        <TrophyIcon color={lit ? Dome.goldSoft : Dome.fg1} />
      </View>
      <View style={[c.text, stacked && c.textStacked]}>
        <Text style={c.name} numberOfLines={stacked ? 3 : 1} maxFontSizeMultiplier={2}>{card.name}</Text>
        <Text style={c.sub} numberOfLines={stacked ? 4 : 2} maxFontSizeMultiplier={2}>{card.sub}</Text>
      </View>
      {card.state === 'add' ? (
        <View style={[c.days, stacked && c.trailStacked]}><ChevronRightIcon /></View>
      ) : card.state === 'pending' ? (
        <View style={[c.review, stacked && c.trailStacked]}>
          <Text style={c.reviewTxt} maxFontSizeMultiplier={2}>Review</Text>
        </View>
      ) : (
        <View style={[c.days, stacked && c.trailStacked]}>
          <Text style={[c.num, lit && { color: Dome.goldSoft }]} allowFontScaling={false}>{card.days}</Text>
          <Text style={c.unit} maxFontSizeMultiplier={2}>{card.days === 1 ? 'day' : 'days'}</Text>
        </View>
      )}
    </CpCard>
  );
}

const c = StyleSheet.create({
  card: { marginTop: 14 },
  inner: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7, paddingLeft: 12, paddingRight: 10 },
  icon: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  text: { flex: 1, minWidth: 0 },
  innerStacked: { flexWrap: 'wrap', paddingVertical: 12 },
  textStacked: { flexBasis: '70%' },
  trailStacked: { marginLeft: 46 },
  name: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 20, color: Dome.fg1 },
  sub: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 17, color: Dome.fg2 },
  days: { flexDirection: 'row', alignItems: 'baseline', gap: 5, paddingRight: 8, flexShrink: 0 },
  num: { fontFamily: DomeType.numeric, fontSize: 22, lineHeight: 26, letterSpacing: -1, color: Dome.fg1 },
  unit: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.fg2 },
  review: { height: 44, paddingHorizontal: 18, borderRadius: 22, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  reviewTxt: { fontFamily: Fonts.semiBold, fontSize: 15, color: '#000000' },
});
