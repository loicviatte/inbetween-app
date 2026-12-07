import React from 'react';
import { View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Pulse, Bone as LightBone } from './GroupSwitchSkeleton';
import { DomeBackground, useDomeTop } from './dome';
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
            <Bone w={120} h={56} r={8} />
            <Bone w={70} h={14} r={4} style={{ marginTop: 7, marginBottom: 3, marginLeft: 4 }} />
          </View>
          <View style={{ alignItems: 'flex-end', gap: 8 }}>
            <Bone w={70} h={26} r={13} />
            <Bone w={84} h={12} r={4} />
            <Bone w={100} h={12} r={4} />
          </View>
        </View>
        <Bone w="100%" h={122} r={10} style={{ marginTop: 14 }} />
      </View>

      {/* Get ready for next private lesson */}
      <View style={sk.sect}>
        <Bone w={230} h={15} r={5} />
      </View>
      <View style={sk.card}>
        {[0, 1, 2].map((i) => (
          <React.Fragment key={i}>
            {i > 0 ? <View style={sk.frowSep} /> : null}
            <View style={sk.frow}>
              <Bone w={i % 2 ? '44%' : '58%'} h={14} r={4} />
              <View style={{ alignItems: 'flex-end', gap: 7 }}>
                <Bone w={44} h={16} r={4} />
                <Bone w={54} h={6} r={3} />
              </View>
            </View>
          </React.Fragment>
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
  const top = useDomeTop();
  return (
    <View style={{ flex: 1, backgroundColor: Dome.bg }}>
      <DomeBackground />
      <SafeAreaView style={[sk.safe, { paddingTop: top }]} edges={['left', 'right']}>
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
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: Dome.side, height: 44 },
  headerMid: { flex: 1, gap: 6 },
  content: {},

  hero: { paddingHorizontal: Dome.textSide, paddingTop: 18 },
  heroTop: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  sect: { paddingHorizontal: Dome.textSide, paddingTop: 28, paddingBottom: 11 },
  card: { marginHorizontal: Dome.side, borderRadius: Dome.radiusCard, borderWidth: 1, borderColor: Dome.border, paddingVertical: 5 },
  frow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, height: 61, paddingLeft: 20, paddingRight: 40 },
  frowSep: { height: 1, marginHorizontal: 20, backgroundColor: Dome.hairline },
  duo: { flexDirection: 'row', gap: 10, paddingHorizontal: Dome.side, marginTop: 14 },
  duoCard: { flex: 1, marginHorizontal: 0, height: 152, paddingTop: 14, paddingBottom: 16, paddingLeft: 20, paddingRight: 14 },
});
