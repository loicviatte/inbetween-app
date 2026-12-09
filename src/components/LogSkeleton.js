import React, { useEffect, useRef } from 'react';
import { View, StyleSheet, Animated } from 'react-native';
import { DomeBackground, useDomeTop } from './dome';
import { Dome } from '../theme/dome';

// Loading state for Lessons — same frame as the screen (header, season figures,
// filter pill with the notes and calendar buttons, a month of lesson rows) so
// the content lands without a jump.
function Bone({ width, height, radius = 8, style }) {
  return (
    <View style={[sk.bone, { width, height, borderRadius: radius }, style]} />
  );
}

export default function LogSkeleton() {
  const pulse = useRef(new Animated.Value(0.4)).current;
  const top = useDomeTop();

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 800, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.4, duration: 800, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, []);

  return (
    <View style={sk.root}>
      <DomeBackground />
      <View style={[sk.safe, { paddingTop: top }]}>
        <Animated.View style={{ flex: 1, opacity: pulse }}>
          {/* Header: avatar · title · links · settings · bell */}
          <View style={sk.header}>
            <Bone width={44} height={44} radius={22} />
            <View style={sk.headerMid}>
              <Bone width={72} height={16} radius={5} />
              <Bone width={110} height={11} radius={4} style={{ marginTop: 6 }} />
            </View>
            <Bone width={44} height={44} radius={22} />
            <Bone width={44} height={44} radius={22} />
            <Bone width={44} height={44} radius={22} />
          </View>

          {/* Lessons · corrections · on the floor */}
          <View style={sk.figures}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={[sk.figure, i === 1 && { alignItems: 'center' }, i === 2 && { alignItems: 'flex-end' }]}>
                <Bone width={56} height={36} radius={8} style={{ marginVertical: 4 }} />
                <Bone width={70} height={12} radius={4} style={{ marginTop: 5.5, marginBottom: 3.5 }} />
              </View>
            ))}
          </View>

          {/* All · Group · Private, then notes and calendar */}
          <View style={sk.tabs}>
            <Bone width={250} height={48} radius={24} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Bone width={48} height={48} radius={24} />
              <Bone width={48} height={48} radius={24} />
            </View>
          </View>

          {/* A month of lessons */}
          <View style={sk.monthHead}>
            <Bone width={120} height={15} radius={5} />
            <Bone width={60} height={12} radius={4} />
          </View>
          <View style={sk.card}>
            {[0, 1, 2].map((i) => (
              <View key={i}>
                {i > 0 ? <View style={sk.rowSep} /> : null}
                <View style={sk.row}>
                  <View style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center', gap: 5 }}>
                    <Bone width={28} height={20} radius={5} />
                    <Bone width={24} height={10} radius={3} />
                  </View>
                  <View style={{ flex: 1, height: 42, justifyContent: 'center', gap: 10 }}>
                    <Bone width="78%" height={15} radius={5} />
                    <Bone width="52%" height={11} radius={4} />
                  </View>
                </View>
              </View>
            ))}
          </View>
        </Animated.View>
      </View>
    </View>
  );
}

const sk = StyleSheet.create({
  root: { flex: 1, backgroundColor: Dome.bg },
  safe: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: Dome.side, height: 44, marginTop: 4 },
  headerMid: { flex: 1 },
  figures: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 26, paddingTop: 34, paddingBottom: 6 },
  figure: { alignItems: 'flex-start' },
  tabs: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Dome.side, paddingTop: 24 },
  monthHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Dome.textSide, paddingTop: 26, paddingBottom: 10, height: 58 },
  card: { marginHorizontal: Dome.side, borderRadius: Dome.radiusCard, paddingVertical: 5, backgroundColor: 'rgba(255,255,255,0.03)', borderWidth: 1, borderColor: Dome.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 15, paddingHorizontal: 20 },
  rowSep: { height: 1, marginLeft: 76, backgroundColor: Dome.hairline },
  bone: { backgroundColor: 'rgba(255,255,255,0.08)' },
});
