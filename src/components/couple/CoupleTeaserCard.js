// The teaser in All focus points (DP-Couple-Teaser): the couple's focus points
// stay hidden while the partner is a guest — only their number shows, with
// the way to invite them. No couple content ever goes in here.
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { Fonts } from '../../theme';
import { Dome } from '../../theme/dome';
import { DomeCard } from '../dome';

function Lock() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={Dome.fg1} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Rect x="5" y="11" width="14" height="9.5" rx="3" />
      <Path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3" />
    </Svg>
  );
}

export default function CoupleTeaserCard({ count, firstName, onInvite, style }) {
  const name = firstName || 'your partner';
  const title = `${count} couple focus point${count === 1 ? '' : 's'}`;
  const sub = `${count === 1 ? 'It unlocks' : 'They unlock'} when ${name} joins InBetween.`;
  return (
    <DomeCard tone="cool" style={[t.card, style]} contentStyle={t.inner} accessibilityLabel={`${title} waiting until ${name} joins InBetween`}>
      <View style={t.top}>
        <View style={t.lock}><Lock /></View>
        <View style={t.text}>
          <Text style={t.title} numberOfLines={2}>{title}</Text>
          <Text style={t.sub}>{sub}</Text>
        </View>
      </View>
      <TouchableOpacity style={t.btn} onPress={onInvite} activeOpacity={0.7} accessibilityRole="button">
        <Text style={t.btnTxt} numberOfLines={1}>Invite {firstName || 'your partner'}</Text>
      </TouchableOpacity>
    </DomeCard>
  );
}

const t = StyleSheet.create({
  card: { marginHorizontal: Dome.side },
  // +1 on every side: the design's 1px card border sits outside its padding.
  inner: { paddingTop: 19, paddingBottom: 19, paddingLeft: 21, paddingRight: 19, gap: 14 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  lock: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center',
  },
  text: { flex: 1, minWidth: 0 },
  title: { fontFamily: Fonts.medium, fontSize: 18, lineHeight: 23, color: Dome.fg1 },
  sub: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2, marginTop: 2 },
  btn: {
    height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center',
    backgroundColor: Dome.ghostFill, borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)',
  },
  btnTxt: { fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1 },
});
