// "More focus points" — the small pieces the student screens share (boards
// DM-Rings-3, DX-More-ListBonus, DX-More-ListLocked, DX-More-Done):
//   BonusTag    the "Bonus" word, top right of a bonus card
//   BonusFrame  the bonus card's lighter border (drawn over a DomeCard)
//   BonusPill   "— Bonus · 0 of 2 done" under the dome / on Session done
//   LockCard    "2 more focus points / They unlock when these 3 are done."
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, { Rect, Path } from 'react-native-svg';
import { DomeCard } from '../dome';
import { Dome } from '../../theme/dome';
import { Fonts } from '../../theme';

const plural = (n, one, many) => (n === 1 ? one : many);

export function BonusTag({ style }) {
  return (
    <View style={[b.tag, style]} pointerEvents="none">
      <Text style={b.tagT} allowFontScaling={false}>BONUS</Text>
    </View>
  );
}

// border-color rgba(255,255,255,0.58) + a 1px blue-white ring outside it.
export function BonusFrame({ radius = Dome.radiusCard }) {
  return (
    <>
      <View pointerEvents="none" style={[b.ring, { borderRadius: radius + 1 }]} />
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, b.frame, { borderRadius: radius }]} />
    </>
  );
}

// variant 'home' (DM-Rings-3): a light rim on a faint fill; 'done' (DX-More-Done): a quiet rim.
export function BonusPill({ text, variant = 'home', style }) {
  const done = variant === 'done';
  return (
    <View style={[b.pill, done ? b.pillDone : b.pillHome, style]} accessibilityRole="text" accessibilityLabel={text}>
      <View style={b.dash} />
      <Text style={[b.pillT, done && { fontSize: 14 }]} numberOfLines={1}>{text}</Text>
    </View>
  );
}

// The bonus still locked: a number only, never a title.
export function LockCard({ lockedCount, baseCount, style }) {
  const title = `${lockedCount} more ${plural(lockedCount, 'focus point', 'focus points')}`;
  const sub = baseCount === 1
    ? 'It unlocks when this one is done.'
    : `${plural(lockedCount, 'It unlocks', 'They unlock')} when these ${baseCount} are done.`;
  return (
    <DomeCard tone="cool" style={[b.lock, style]} contentStyle={b.lockIn} accessibilityLabel={`${title}. ${sub}`}>
      <View style={b.lockIcon}>
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
          <Rect x="5" y="11" width="14" height="9.5" rx="3" />
          <Path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3" />
        </Svg>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={b.lockT} numberOfLines={1}>{title}</Text>
        <Text style={b.lockS} numberOfLines={2}>{sub}</Text>
      </View>
    </DomeCard>
  );
}

const b = StyleSheet.create({
  tag: {
    position: 'absolute', top: 16, right: 16, zIndex: 1, height: 24, paddingHorizontal: 10,
    borderRadius: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)', justifyContent: 'center',
  },
  tagT: { fontFamily: Fonts.regular, fontSize: 11.5, letterSpacing: 0.92, color: Dome.fg1 },
  frame: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.58)' },
  ring: { position: 'absolute', left: -1, top: -1, right: -1, bottom: -1, borderWidth: 1, borderColor: 'rgba(190,205,255,0.16)' },
  pill: { alignSelf: 'center', height: 32, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1, flexDirection: 'row', alignItems: 'center' },
  pillHome: { marginTop: 12, gap: 8, borderColor: 'rgba(255,255,255,0.45)', backgroundColor: 'rgba(255,255,255,0.06)' },
  pillDone: { marginTop: 12, gap: 7, borderColor: 'rgba(255,255,255,0.22)' },
  dash: { width: 16, height: 2, borderRadius: 1, backgroundColor: '#FFFFFF' },
  pillT: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg1 },
  lock: { marginHorizontal: Dome.side, marginTop: 10 },
  lockIn: { paddingVertical: 16, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 14 },
  lockIcon: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center',
  },
  lockT: { fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1 },
  lockS: { fontFamily: Fonts.regular, fontSize: 14.5, lineHeight: 20, color: Dome.fg2, marginTop: 2 },
});
