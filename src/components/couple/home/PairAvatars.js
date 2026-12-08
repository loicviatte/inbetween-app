// The pair's two initials, overlapping (DP-Couple-Home, DP-Couple-Lesson):
// you first, your partner tucked under. Each disc keeps a 2pt ring of the card's
// dark so the overlap reads as two discs. Optional label beside them
// ("with Theo", "you and Theo Lang").
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Dome } from '../../../theme/dome';
import { Fonts } from '../../../theme';

const RING = '#14171D';

export function initialOf(name) {
  return ((name || '').trim().charAt(0) || '·').toUpperCase();
}
// Two letters from a full name ("Alexandra Lang" → "AL"), one for a single name
// padded with its second letter ("Alexandra" → "AL").
export function initialsOf(name) {
  const w = (name || '').trim().split(/\s+/).filter(Boolean);
  if (w.length >= 2) return (w[0][0] + w[w.length - 1][0]).toUpperCase();
  if (w.length === 1) return w[0].slice(0, 2).toUpperCase();
  return '·';
}

function Disc({ txt, size, first }) {
  const r = size / 2;
  return (
    <View style={[st.ring, { width: size + 4, height: size + 4, borderRadius: r + 2, marginLeft: first ? -2 : -(size * 0.3) - 4 }]}>
      <View style={[st.disc, { width: size, height: size, borderRadius: r }]}>
        <Text style={[st.txt, { fontSize: size * 0.4 }]} numberOfLines={1}>{txt}</Text>
      </View>
    </View>
  );
}

export default function PairAvatars({ initials, size = 24, label, labelStyle, gap = 9, style }) {
  const [a, b] = initials || [];
  return (
    <View style={[st.row, style]}>
      <View style={st.pair} accessible={false} importantForAccessibility="no-hide-descendants">
        <Disc txt={a} size={size} first />
        <Disc txt={b} size={size} />
      </View>
      {label ? <Text style={[st.label, { marginLeft: gap - 2 }, labelStyle]} numberOfLines={1}>{label}</Text> : null}
    </View>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  pair: { flexDirection: 'row', alignItems: 'center', marginVertical: -2 },
  ring: { backgroundColor: RING, alignItems: 'center', justifyContent: 'center' },
  disc: { backgroundColor: Dome.avatar, borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center' },
  txt: { fontFamily: Fonts.medium, color: '#FFFFFF' },
  label: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.link },
});
