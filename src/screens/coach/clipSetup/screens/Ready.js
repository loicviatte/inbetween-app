// DK-Clip7-Ready — "Ready when you are". The camera pulls back from the mic
// (.hx-s7), the spot lifts (.sp-out), a green outline draws round the clip and
// breathes (.tr-green), a sheen sweeps across it, the green tick pops (.hx-badge),
// then it floats (.idle-float).
import React from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Screen, TopBar, HeroStage, Halo, Float, ClipImage, Floor, Led, Trace, Spot, Heading, ListCard, Row,
  Spacer, Actions, PrimaryButton, TextAction, useAnim, useReducedMotion, kf, cssLine, EASE, C, T, CLIP_W, CLIP_H,
} from '../kit';

// .hx-sheen: inset 6% 9.5%, pill, clipped; its <i> (left -60%, width 60%,
// top/bottom -10%, linear-gradient(100deg, transparent 20%, #fff .2 50%,
// transparent 80%)) slides translateX(0 → 290%) — hxSheen 1.4 s sine from .8 s.
// Hidden under reduced motion.
const SH_L = CLIP_W * 0.095;
const SH_T = CLIP_H * 0.06;
const SH_W = CLIP_W - 2 * SH_L;
const SH_H = CLIP_H - 2 * SH_T;
const SI_W = SH_W * 0.6;
const SI_H = SH_H * 1.2;
const SI_G = cssLine(100, SI_W, SI_H);
function Sheen() {
  const rm = useReducedMotion();
  const v = useAnim(1.4, { delay: 0.8 });
  if (rm !== false) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: SH_L, top: SH_T, width: SH_W, height: SH_H, borderRadius: 999, overflow: 'hidden' }}>
      <Animated.View style={{ position: 'absolute', left: -SH_W * 0.6, top: -SH_H * 0.1, width: SI_W, height: SI_H, transform: [{ translateX: kf(v, [[0, 0], [1, SI_W * 2.9]], EASE.sine) }] }}>
        <LinearGradient
          style={StyleSheet.absoluteFill}
          start={{ x: SI_G.x1 / SI_W, y: SI_G.y1 / SI_H }}
          end={{ x: SI_G.x2 / SI_W, y: SI_G.y2 / SI_H }}
          colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0)', 'rgba(255,255,255,0.2)', 'rgba(255,255,255,0)', 'rgba(255,255,255,0)']}
          locations={[0, 0.2, 0.5, 0.8, 1]}
        />
      </Animated.View>
    </View>
  );
}

// .hx-badge at (222, 34) of the stage: 40 pt green disc, 5 pt #0a0d14 ring
// (box-shadow spread), check icon; hxPop .5 s cubic-bezier(.34,1.56,.64,1) from .9 s.
function Badge() {
  const v = useAnim(0.5, { delay: 0.9 });
  const e = kf(v, [[0, 0], [1, 1]], EASE.pop);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute', left: 217, top: 29, width: 50, height: 50, borderRadius: 25, backgroundColor: '#0a0d14',
        alignItems: 'center', justifyContent: 'center', zIndex: 2,
        opacity: e,
        transform: [{ scale: e.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }],
      }}
    >
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: C.green, alignItems: 'center', justifyContent: 'center' }}>
        <Svg width={18} height={18} viewBox="0 0 24 24">
          <Path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#05070b" strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </View>
    </Animated.View>
  );
}

// 8 pt light with its glow (box-shadow 0 0 8px 2px), centred in the 18 pt column.
function Light({ color }) {
  return (
    <View style={{ width: 18, alignItems: 'center', flexShrink: 0 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color, shadowColor: color, shadowOpacity: 1, shadowRadius: 5, shadowOffset: { width: 0, height: 0 } }} />
    </View>
  );
}

export default function Ready({ onStart, onLater }) {
  return (
    <Screen>
      <TopBar />
      <HeroStage
        cam="s7"
        view={<Spot out />}
        overlay={<Badge />}
      >
        <Halo />
        <Float idle="float">
          <ClipImage />
          <Sheen />
          <Led mode="blue" />
          <Trace color="green" />
          <Floor />
        </Float>
      </HeroStage>
      <Heading
        overline="All set"
        title="Ready when you are"
        lead="Leave Bluetooth on. Your phone receives the lesson as you teach, and your music keeps playing."
      />
      <ListCard style={{ flexShrink: 1, minHeight: 132 }}>
        <Row first leading={<Light color={C.red} />} title="Slide up to record" sub="The light flashes red every 5 seconds." />
        <Row leading={<Text style={[T.rowNum, { flexShrink: 0 }]}>↓</Text>} title="Slide down to stop" sub="Saved on the clip." />
        <Row leading={<Light color={C.blue} />} title="After class, open InBetween" sub="An hour’s lesson arrives in about 6 minutes." />
      </ListCard>
      <Spacer />
      <Actions>
        <PrimaryButton label="Start a lesson" onPress={onStart} />
        <TextAction label="Later" onPress={onLater} />
      </Actions>
    </Screen>
  );
}
