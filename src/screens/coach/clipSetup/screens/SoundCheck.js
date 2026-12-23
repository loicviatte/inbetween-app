// DK-Clip6-SoundCheck — "Say something". The camera dives onto the mic
// (.hx-s6), the stage darkens round it (.hx-spot), sound waves ripple out of the
// mic hole (.hx-wave ×3), the "Mic · <chip>" callout draws in, the 20-segment
// voice meter lives under the copy and the status pill rises at 2.4 s.
//
// Meter: the board's 20 .seg (14 pt, radius 3, rgba(255,255,255,.12), gap 4)
// whose colour layer fades in/out (segOn, ease-in-out). Here the lit part
// follows `level` (0…1 → 0…20 segments, smoothed, the edge segment fading in
// proportionally); colours as the board: green up to the 12th segment, gold
// beyond (the board's default --c); everything gold when the zone is 'quiet'.
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import {
  Screen, TopBar, HeroStage, Halo, Float, ClipImage, Floor, Led, Spot, Callout, Heading, Rise, Spacer, Actions,
  PrimaryButton, useAnim, useReducedMotion, kf, EASE, C, T, CLIP_H,
} from '../kit';

const SEGS = 20;
const GREEN_SEGS = 12;

// .hx-wave: 12 pt ring (.8 pt rgba(255,255,255,.75)) at 50 % / 22.7 % of the
// clip box; hxWave 1.8 s cubic-bezier(.15,.6,.3,1) infinite from 1.2/1.8/2.4 s:
// scale .4 → 5.5, opacity 0 → .9 (12 %) → 0. Reduced motion: one ring at
// opacity .35, scale 3.
// Drawn at its largest size (12 × 5.5) and scaled down, so the ring stays
// crisp under the 2.1× camera (a layer scaled UP is rasterized and blurs).
const WAVE_MAX = 5.5;
const WAVE_OS = 2.1; // the .hx-s6 camera zoom: draw at the on-screen size
const WAVE_D = 12 * WAVE_MAX * WAVE_OS;
const WAVE_SW = 0.8 * WAVE_MAX * WAVE_OS;
function Wave({ delay, first }) {
  const rm = useReducedMotion();
  const v = useAnim(1.8, { delay, loop: true, reduced: 0 });
  if (rm && !first) return null;
  const style = rm
    ? { opacity: 0.35, transform: [{ scale: 3 / WAVE_MAX / WAVE_OS }] }
    : { opacity: kf(v, [[0, 0], [0.12, 0.9], [1, 0]], EASE.wave), transform: [{ scale: kf(v, [[0, 0.4 / WAVE_MAX / WAVE_OS], [1, 1 / WAVE_OS]], EASE.wave) }] };
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: 'absolute', left: '50%', top: CLIP_H * 0.227, width: WAVE_D, height: WAVE_D, marginLeft: -WAVE_D / 2, marginTop: -WAVE_D / 2 }, style]}
    >
      <Svg width={WAVE_D} height={WAVE_D}><Circle cx={WAVE_D / 2} cy={WAVE_D / 2} r={(WAVE_D - WAVE_SW) / 2} fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth={WAVE_SW} /></Svg>
    </Animated.View>
  );
}

// The level, smoothed (ease-in-out like segOn), in segments (0…20).
function useLevel(level, zone) {
  const target = zone === 'none' ? 0 : Math.max(0, Math.min(1, level || 0)) * SEGS;
  const v = useRef(new Animated.Value(target)).current;
  const rm = useReducedMotion();
  useEffect(() => {
    if (rm) { v.setValue(target); return undefined; }
    const a = Animated.timing(v, { toValue: target, duration: 260, easing: Easing.bezier(0.42, 0, 0.58, 1), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [target, rm, v]);
  return v;
}

function Meter({ level, zone }) {
  const lit = useLevel(level, zone);
  const quiet = zone === 'quiet';
  return (
    <Rise step={2} style={{ marginTop: 24, marginHorizontal: 24, gap: 10, flexShrink: 0 }}>
      <View accessibilityRole="progressbar" accessibilityLabel="Voice level" accessibilityValue={{ min: 0, max: 100, now: Math.round((zone === 'none' ? 0 : level || 0) * 100) }} style={{ flexDirection: 'row', gap: 4 }}>
        {Array.from({ length: SEGS }).map((_, i) => (
          <View key={i} style={{ flex: 1, height: 14, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' }}>
            <Animated.View
              style={[StyleSheet.absoluteFill, {
                backgroundColor: !quiet && i < GREEN_SEGS ? C.green : C.gold,
                opacity: lit.interpolate({ inputRange: [i, i + 1], outputRange: [0, 1], extrapolate: 'clamp' }),
              }]}
            />
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={T.hint}>Too quiet</Text>
        <Text style={T.hint}>Good</Text>
        <Text style={T.hint}>Loud</Text>
      </View>
    </Rise>
  );
}

// Status pill (.late 2.4 s): 8 pt dot + 600 14 text on a 15 % tint.
const STATUS = {
  good: { bg: 'rgba(127,183,126,0.15)', dot: C.green, color: C.greenText, text: 'Your voice comes through clearly' },
  loud: { bg: 'rgba(127,183,126,0.15)', dot: C.green, color: C.greenText, text: 'Loud and clear' },
  quiet: { bg: 'rgba(232,181,48,0.15)', dot: C.gold, color: '#F6D27A', text: 'A little quiet. Speak up a bit' },
  none: { bg: 'rgba(255,255,255,0.08)', dot: 'rgba(255,255,255,0.5)', color: C.muted, text: 'Waiting for your voice…' },
};
function Status({ zone, recording }) {
  const s = !recording && zone === 'none'
    ? { ...STATUS.none, text: 'Waiting for the clip to record…' }
    : (STATUS[zone] || STATUS.none);
  return (
    <Rise delay={2.4} style={{ marginTop: 18, marginHorizontal: 24, alignSelf: 'flex-start', flexShrink: 0 }}>
      <View accessibilityRole="text" accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 14, borderRadius: 999, backgroundColor: s.bg }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: s.dot }} />
        <Text style={{ fontFamily: 'Outfit-SemiBold', fontSize: 14, color: s.color }}>{s.text}</Text>
      </View>
    </Rise>
  );
}

// The clip only streams while it records (first device test, 2026-12-09): until
// the record switch is up, the heading asks for it; after Continue, it asks to
// slide it back down (the test file is then verified and deleted from the clip).
export default function SoundCheck({ level = 0, zone = 'none', chip = 'Listening', recording = true, stopping = false, canContinue = false, busy = false, onContinue }) {
  const copy = stopping && recording
    ? { title: 'Now slide it down', lead: 'That ends the test. The test recording is checked, then deleted from the clip.' }
    : !recording
      ? { title: 'Slide the record switch up', lead: 'Then talk as you would to a student, with the clip where you wear it in class.' }
      : { title: 'Say something', lead: 'Wear the clip as you would in class and talk as you would to a student.' };
  return (
    <Screen>
      <TopBar step={5} />
      <HeroStage
        cam="s6"
        view={<Spot />}
        overlay={<Callout x={205} y={156} len={36} title="Mic" sub={chip} />}
      >
        <Halo />
        <Float>
          <ClipImage />
          <Led mode="blue" />
          {zone !== 'none' ? (
            <>
              <Wave delay={1.2} first />
              <Wave delay={1.8} />
              <Wave delay={2.4} />
            </>
          ) : null}
          <Floor />
        </Float>
      </HeroStage>
      <Heading title={copy.title} lead={copy.lead} />
      <Meter level={level} zone={zone} />
      <Status zone={zone} recording={recording} />
      <Spacer />
      <Actions>
        <PrimaryButton label="Continue" onPress={onContinue} disabled={!canContinue && !busy} busy={busy} />
        <View style={{ height: 44 }} />
      </Actions>
    </Screen>
  );
}
