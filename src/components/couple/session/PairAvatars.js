// The pair's two initials, overlapped (DP-Couple-Active: 24pt in the focus
// card; DP-Couple-Done: 28pt in the practice card). Each circle sits on a 2pt
// ring of the card's dark so the second one cuts into the first.
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Fonts } from '../../../theme';

export function initialsOf(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '·';
  const a = parts[0][0] || '';
  const b = parts.length > 1 ? parts[parts.length - 1][0] : (parts[0][1] || '');
  return (a + b).toUpperCase();
}

function Circle({ txt, size, first }) {
  const ring = 2;
  return (
    <View
      style={[
        s.ring,
        {
          width: size + ring * 2,
          height: size + ring * 2,
          borderRadius: size / 2 + ring,
          marginLeft: first ? -ring : -size * 0.3 - ring * 2,
          marginVertical: -ring,
        },
      ]}
    >
      <View style={[s.circle, { width: size, height: size, borderRadius: size / 2 }]}>
        <Text style={[s.txt, { fontSize: size * 0.4 }]} allowFontScaling={false}>{txt}</Text>
      </View>
    </View>
  );
}

export default function PairAvatars({ me, partner, size = 24, style }) {
  return (
    <View style={[s.row, style]} accessible={false} importantForAccessibility="no-hide-descendants">
      <Circle txt={initialsOf(me)} size={size} first />
      <Circle txt={initialsOf(partner)} size={size} />
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', flexShrink: 0, marginRight: -2 },
  ring: { backgroundColor: '#14171D', alignItems: 'center', justifyContent: 'center' },
  circle: {
    backgroundColor: '#2A2E39',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  txt: { fontFamily: Fonts.medium, color: '#FFFFFF' },
});
