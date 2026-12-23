// DK-Clip3-PowerOn — "Hold power for 3 seconds". The camera dives onto the
// clip's side (.hx-s3) while the turntable turns it 8 frames (.tt-to8), then a
// 7 s loop (from 1.2 s) mimes the press: a finger on the button (.pressq), the
// gold hold-arc around it (.pfx), the LED flashing red/blue then blue (.led-press),
// and the "Light · Flashes" callout (.lc) once the LED is lit.
import React from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { Defs, RadialGradient, Stop, Rect, Path } from 'react-native-svg';
import { Image } from 'expo-image';
import {
  Screen, TopBar, HeroStage, Halo, Float, Floor, Strip, Led, Callout, Heading, Spacer, Actions,
  TextAction, Spinner, CamSvg, STAGE_IMG, IMG, CLIP_W, CLIP_H, EASE, kf, useAnim, useReducedMotion, rrPath, F,
} from '../kit';

const AnimatedPath = Animated.createAnimatedComponent(Path);

// The 7 s press loop (delay 1.2 s, infinite, no fill). Before it starts the
// elements sit at their base state (opacity 0): `gate` (0 → 1 at 1.2 s)
// multiplies every opacity.
function useLoop(native = true) {
  const loop = useAnim(7, { delay: 1.2, loop: true, native, reduced: 0 });
  const gate = useAnim(0.001, { delay: 1.2, native, reduced: 0 });
  return { loop, gate };
}
const gated = (gate, v) => Animated.multiply(gate, v);
// step-end keyframes: each value holds until the next keyframe.
function stepEnd(stops) {
  const out = [];
  stops.forEach(([t, y], i) => {
    out.push([t, y]);
    if (i < stops.length - 1) out.push([stops[i + 1][0] - 1e-4, y]);
  });
  return out;
}

// .pfx — 13×29 at 84.6 % / 61.8 % of the clip box, on the power button.
const PFX_W = 13, PFX_H = 29;
const ARC_D = rrPath(0.6, 0.6, 11.8, 27.8, 5.9);
const ARC_L = 2 * (27.8 - 11.8) + 2 * Math.PI * 5.9;
function PressFx({ L, J }) {
  const { loop, gate } = L;
  const g = (v) => gated(gate, v);
  const trk = g(kf(loop, stepEnd([[0, 0], [0.02, 1], [0.41, 0], [1, 0]])));
  const arcOff = kf(J.loop, [[0, ARC_L], [0.02, ARC_L], [0.41, 0], [1, 0]]);
  const arcOp = kf(loop, [[0, 1], [0.41, 1], [0.46, 0], [1, 0]]);
  const glow = g(kf(loop, [[0, 0], [0.02, 0], [0.08, 1], [0.38, 1], [0.43, 0], [1, 0]], EASE.inOut));
  const rip1 = { opacity: g(kf(loop, [[0, 0], [0.02, 0.9], [0.12, 0], [1, 0]], EASE.pulse)), transform: [{ scale: kf(loop, [[0, 0.6], [0.02, 0.8], [0.12, 2.2], [1, 1]], EASE.pulse) }] };
  const rip2 = { opacity: g(kf(loop, [[0, 0], [0.41, 0], [0.42, 0.8], [0.52, 0], [1, 0]], EASE.pulse)), transform: [{ scale: kf(loop, [[0, 0.8], [0.41, 0.8], [0.42, 0.9], [0.52, 2.6], [1, 1]], EASE.pulse) }] };
  const rip = { position: 'absolute', left: 2, top: 2, right: 2, bottom: 2, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.7)' };
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: CLIP_W * 0.846 - PFX_W / 2, top: CLIP_H * 0.618 - PFX_H / 2, width: PFX_W, height: PFX_H }}>
      <Animated.View style={{ position: 'absolute', left: -4, top: -4, right: -4, bottom: -4, borderRadius: 999, overflow: 'hidden', opacity: glow }}>
        <CamSvg width={PFX_W + 8} height={PFX_H + 8}>
          <Defs>
            <RadialGradient id="pfxglow" gradientUnits="userSpaceOnUse" cx={(PFX_W + 8) / 2} cy={(PFX_H + 8) / 2} fx={(PFX_W + 8) / 2} fy={(PFX_H + 8) / 2} rx={(PFX_W + 8) / 2} ry={(PFX_H + 8) / 2}>
              <Stop offset="0" stopColor="rgb(232,181,48)" stopOpacity="0.35" />
              <Stop offset="0.7" stopColor="rgb(232,181,48)" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width={PFX_W + 8} height={PFX_H + 8} fill="url(#pfxglow)" />
        </CamSvg>
      </Animated.View>
      <Animated.View style={[rip, rip1]} />
      <Animated.View style={[rip, rip2]} />
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: trk }]}>
        <CamSvg width={PFX_W} height={PFX_H} pad={1}>
          <Path d={ARC_D} fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth={0.8} />
        </CamSvg>
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: arcOp }]}>
        <CamSvg width={PFX_W} height={PFX_H} pad={1}>
          <AnimatedPath d={ARC_D} fill="none" stroke="#E8B530" strokeWidth={0.9} strokeLinecap="round" strokeDasharray={[ARC_L, ARC_L]} strokeDashoffset={arcOff} />
        </CamSvg>
      </Animated.View>
    </View>
  );
}

function Hero() {
  const rm = useReducedMotion();
  const L = useLoop(true);
  const J = useLoop(false);
  // .tt-to8: sheet 0, frames 0 → 8 (.6 s steps(8,end) from .1 s); at .7 s the
  // strip hides and the still frame 8 shows.
  const turn = useAnim(0.6, { delay: 0.1 });
  const swap = useAnim(0.01, { delay: 0.7 });
  const q1 = gated(L.gate, kf(L.loop, stepEnd([[0, 1], [0.02, 0], [0.41, 1], [0.43, 0], [1, 0]])));
  const q2 = gated(L.gate, kf(L.loop, stepEnd([[0, 0], [0.02, 1], [0.41, 0], [1, 0]])));
  const img = { position: 'absolute', left: 0, top: 0, width: CLIP_W, height: CLIP_H };
  return (
    <>
      <Halo />
      <Float>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: kf(swap, [[0, 1], [1, 0]]) }]}>
          <Strip sheet={0} x={kf(turn, [[0, 0], [1, -960]], { steps: 8 })} />
        </Animated.View>
        <Animated.View style={[img, { opacity: swap }]}>
          <Image source={IMG.frame8} style={{ width: CLIP_W, height: CLIP_H }} {...STAGE_IMG} />
        </Animated.View>
        <Led mode="press" left="38.1%" top="77.7%" />
        {rm ? null : (
          <>
            <Animated.View pointerEvents="none" style={[img, { opacity: q1 }]}>
              <Image source={IMG.pressQ1} style={{ width: CLIP_W, height: CLIP_H }} {...STAGE_IMG} />
            </Animated.View>
            <Animated.View pointerEvents="none" style={[img, { opacity: q2 }]}>
              <Image source={IMG.pressQ2} style={{ width: CLIP_W, height: CLIP_H }} {...STAGE_IMG} />
            </Animated.View>
            <PressFx L={L} J={J} />
          </>
        )}
        <Floor />
      </Float>
    </>
  );
}

// .lc: the "Light" callout shows while the LED is lit (45 %–96 % of the loop).
function LightCallout() {
  const rm = useReducedMotion();
  const { loop, gate } = useLoop(true);
  const op = rm ? 1 : gated(gate, kf(loop, [[0, 0], [0.42, 0], [0.45, 1], [0.96, 1], [1, 0]]));
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: op }]}>
      <Callout x={93} y={217} len={152} title="Light" sub="Flashes" />
    </Animated.View>
  );
}

export default function PowerOn({ onBack, onLater, searching = true, onNothing }) {
  return (
    <Screen>
      <TopBar back onBack={onBack} step={2} later onLater={onLater} />
      <HeroStage
        cam="s3"
        overlay={(
          <>
            <Callout x={234} y={127} len={16} title="Power" sub="Hold 3 s" />
            <LightCallout />
          </>
        )}
      >
        <Hero />
      </HeroStage>
      <Heading
        title="Hold power for 3 seconds"
        lead="The light flashes red and blue, then blinks blue. Keep it near your phone."
      />
      <Spacer />
      <Actions>
        <View accessibilityRole="text" accessibilityLiveRegion="polite" style={{ height: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          {searching ? (
            <>
              <Spinner size={18} />
              <Text style={{ fontFamily: F.medium, fontSize: 16, color: 'rgba(255,255,255,0.85)' }}>Looking for your clip…</Text>
            </>
          ) : null}
        </View>
        <TextAction label="Nothing happening?" onPress={onNothing} />
      </Actions>
    </Screen>
  );
}
