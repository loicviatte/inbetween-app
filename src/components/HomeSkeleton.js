import React, { useEffect, useRef } from 'react';
import { View, StyleSheet, Animated, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DomeBackground, useDomeTop } from './dome';
import { useDomeTabBarSpace } from './dome/DomeTabBar';
import { Dome } from '../theme/dome';

// Loading state for Train — same frame as the Dome screen (top bar, dome,
// tiles, focus cards) so the content lands without anything jumping.
const BONE = 'rgba(255,255,255,0.08)';
function Bone({ width, height, radius = 8, style }) {
  return <View style={[{ width, height, borderRadius: radius, backgroundColor: BONE }, style]} />;
}

export default function HomeSkeleton() {
  const pulse = useRef(new Animated.Value(0.4)).current;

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

  const W = Dimensions.get('window').width;
  const cardWidth = W - 60;
  const top = useDomeTop();
  const tabBarSpace = useDomeTabBarSpace();

  return (
    <View style={{ flex: 1, backgroundColor: Dome.bg }}>
      <DomeBackground />
      <SafeAreaView style={{ flex: 1, paddingTop: top }} edges={['left', 'right']}>
        <Animated.View style={{ flex: 1, opacity: pulse, paddingBottom: tabBarSpace }}>
          {/* Top bar: avatar · title · three round buttons */}
          <View style={sk.header}>
            <Bone width={44} height={44} radius={22} />
            <View style={{ flex: 1, gap: 6 }}>
              <Bone width={70} height={16} radius={5} />
              <Bone width={90} height={11} radius={4} />
            </View>
            <Bone width={44} height={44} radius={22} />
            <Bone width={44} height={44} radius={22} />
            <Bone width={44} height={44} radius={22} />
          </View>

          {/* Dome figure + line */}
          <View style={sk.hero}>
            <Bone width={150} height={70} radius={14} />
            <Bone width={60} height={12} radius={4} style={{ marginTop: 14 }} />
            <Bone width={240} height={16} radius={5} style={{ marginTop: 21 }} />
          </View>

          {/* Tiles */}
          <View style={sk.tiles}>
            <Bone width={0} height={92} radius={28} style={{ flex: 1 }} />
            <Bone width={0} height={92} radius={28} style={{ flex: 1 }} />
          </View>

          {/* Focus cards */}
          <View style={sk.label}>
            <Bone width={100} height={14} radius={4} />
            <Bone width={60} height={14} radius={4} />
          </View>
          <View style={sk.track}>
            <Bone width={cardWidth} height={undefined} radius={28} style={sk.card} />
            <Bone width={cardWidth} height={undefined} radius={28} style={sk.card} />
          </View>
        </Animated.View>
      </SafeAreaView>
    </View>
  );
}

const sk = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, height: 44 },
  hero: { alignItems: 'center', paddingTop: 88 },
  tiles: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 24 },
  label: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 22, paddingTop: 28, paddingBottom: 14 },
  track: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, overflow: 'hidden', flexGrow: 1, flexShrink: 1, minHeight: 192, maxHeight: 278 },
  card: { alignSelf: 'stretch' },
});
