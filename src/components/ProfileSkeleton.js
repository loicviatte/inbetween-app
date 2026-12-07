import React from 'react';
import { View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Pulse, Bone as LightBone } from './GroupSwitchSkeleton';
import { DomeBackground } from './dome';
import { Dome } from '../theme/dome';

// Loading state for Stats — the page's own frame (top bar, this week + trend,
// readiness, momentum · streak), so the content lands without anything jumping.
// StatsBones is also what the dashboard shows while a style or scope reloads.

const BONE = { backgroundColor: 'rgba(255,255,255,0.08)' };
const Bone = ({ style, ...p }) => <LightBone {...p} style={[BONE, style]} />;

export function StatsBones() {
  return (
    <Pulse>
      {/* This week + trend */}
      <View style={sk.hero}>
        <View style={sk.heroTop}>
          <View>
            <Bone w={120} h={52} r={8} />
            <Bone w={70} h={12} r={4} style={{ marginTop: 10 }} />
          </View>
          <View style={{ alignItems: 'flex-end', gap: 8 }}>
            <Bone w={70} h={26} r={13} />
            <Bone w={84} h={12} r={4} />
            <Bone w={100} h={12} r={4} />
          </View>
        </View>
        <Bone w="100%" h={104} r={10} style={{ marginTop: 16 }} />
      </View>

      {/* Get ready for next private lesson */}
      <View style={sk.sect}>
        <Bone w={230} h={15} r={5} />
      </View>
      <View style={sk.card}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={[sk.frow, i > 0 && sk.frowSep]}>
            <Bone w={i % 2 ? '44%' : '58%'} h={14} r={4} />
            <View style={{ alignItems: 'flex-end', gap: 7 }}>
              <Bone w={44} h={13} r={4} />
              <Bone w={54} h={6} r={3} />
            </View>
          </View>
        ))}
      </View>

      {/* Momentum · Streak */}
      <View style={sk.duo}>
        {[0, 1].map((i) => (
          <View key={i} style={[sk.card, sk.duoCard]}>
            <Bone w={80} h={13} r={4} />
            <Bone w={58} h={28} r={6} style={{ marginTop: 12 }} />
            <Bone w="100%" h={6} r={3} style={{ marginTop: 12 }} />
            <Bone w="80%" h={11} r={4} style={{ marginTop: 'auto' }} />
          </View>
        ))}
      </View>
    </Pulse>
  );
}

export default function ProfileSkeleton() {
  return (
    <View style={{ flex: 1, backgroundColor: Dome.bg }}>
      <DomeBackground />
      <SafeAreaView style={sk.safe} edges={['top', 'left', 'right']}>
        {/* Top bar: avatar · style + name · links / settings / bell */}
        <Pulse style={sk.header}>
          <Bone w={44} h={44} r={22} />
          <View style={sk.headerMid}>
            <Bone w={70} h={16} r={5} />
            <Bone w={90} h={11} r={4} />
          </View>
          <Bone w={44} h={44} r={22} />
          <Bone w={44} h={44} r={22} />
          <Bone w={44} h={44} r={22} />
        </Pulse>
        <View style={sk.content}>
          <StatsBones />
        </View>
      </SafeAreaView>
    </View>
  );
}

const sk = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: Dome.side, height: 44, marginTop: 4 },
  headerMid: { flex: 1, gap: 6 },
  content: { paddingTop: 4 },

  hero: { paddingHorizontal: Dome.textSide, paddingTop: 18 },
  heroTop: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  sect: { paddingHorizontal: Dome.textSide, paddingTop: 26, paddingBottom: 12 },
  card: { marginHorizontal: Dome.side, borderRadius: Dome.radiusCard, borderWidth: 1, borderColor: Dome.rowLine, paddingVertical: 5 },
  frow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, paddingVertical: 16, paddingHorizontal: 20 },
  frowSep: { borderTopWidth: 1, borderTopColor: Dome.rowLine },
  duo: { flexDirection: 'row', gap: 10, paddingHorizontal: Dome.side, marginTop: 14 },
  duoCard: { flex: 1, marginHorizontal: 0, height: 152, paddingVertical: 14, paddingLeft: 20, paddingRight: 14 },
});
