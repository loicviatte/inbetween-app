// DK-Clip1-Intro — "Meet your clip". The clip rises out of the dark (camera
// .hx-s1), lights up (.rv), two light points run round its edge and meet at the
// bottom (.rim ra/rb), the rim settles faint (.rf), the halo comes up, then it floats.
import React from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import {
  Screen, TopBar, HeroStage, Halo, Float, ClipImage, Floor, Heading, Spacer, Actions, PrimaryButton,
  useAnim, useReducedMotion, kf, EASE, CLIP_W, CLIP_H, CLIP_OUTLINE_PATH, pctLen,
} from '../kit';

const AnimatedPath = Animated.createAnimatedComponent(Path);

// drop-shadow glows faked with wider, fainter strokes under the core line.
const GLOW_RUN = [[12, 0.07], [7, 0.16], [3.6, 0.45]]; // ra/rb: 4px .9 + 10px .5
const GLOW_REST = [[5, 0.18]]; // rf: 3px .6

// .rim: rf (faint full outline, rimF 1.6 s ease from 1.6 s) + ra/rb (14 % dashes
// from the top centre, rimA/rimB 1.5 s cubic-bezier(.45,0,.3,1) from .35 s).
function Rim() {
  const rm = useReducedMotion();
  const run = useAnim(1.5, { delay: 0.35, native: false });
  const rest = useAnim(1.6, { delay: 1.6 });
  const dash = [pctLen(14), pctLen(86)];
  const offA = kf(run, [[0, pctLen(7)], [1, pctLen(-43)]], EASE.rim);
  const offB = kf(run, [[0, pctLen(7)], [1, pctLen(57)]], EASE.rim);
  const runOp = kf(run, [[0, 0], [0.12, 1], [0.88, 1], [1, 0]], EASE.rim);
  const restOp = rm ? 0.18 : kf(rest, [[0, 0], [0.3, 0.9], [1, 0.18]], EASE.ease);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: restOp }]}>
        <Svg width={CLIP_W} height={CLIP_H} style={{ overflow: 'visible' }}>
          {GLOW_REST.map(([w, o], i) => <Path key={i} d={CLIP_OUTLINE_PATH} fill="none" stroke="#fff" strokeOpacity={o} strokeWidth={w} />)}
          <Path d={CLIP_OUTLINE_PATH} fill="none" stroke="#fff" strokeWidth={1.2} />
        </Svg>
      </Animated.View>
      {rm ? null : (
        <Svg width={CLIP_W} height={CLIP_H} style={[StyleSheet.absoluteFill, { overflow: 'visible' }]}>
          {[offA, offB].map((off, k) => (
            <React.Fragment key={k}>
              {GLOW_RUN.map(([w, o], i) => (
                <AnimatedPath key={i} d={CLIP_OUTLINE_PATH} fill="none" stroke="#fff" strokeOpacity={runOp.interpolate({ inputRange: [0, 1], outputRange: [0, o] })} strokeWidth={w} strokeLinecap="round" strokeDasharray={dash} strokeDashoffset={off} />
              ))}
              <AnimatedPath d={CLIP_OUTLINE_PATH} fill="none" stroke="#fff" strokeOpacity={runOp} strokeWidth={1.6} strokeLinecap="round" strokeDasharray={dash} strokeDashoffset={off} />
            </React.Fragment>
          ))}
        </Svg>
      )}
    </View>
  );
}

export default function Intro({ onBack, onLater, onSetUp }) {
  return (
    <Screen>
      <TopBar back onBack={onBack} later onLater={onLater} />
      <HeroStage cam="s1">
        <Halo late />
        <Float idle="float">
          <ClipImage reveal />
          <Rim />
          <Floor />
        </Float>
      </HeroStage>
      <Heading title="Meet your clip" lead="It records each lesson on its own and syncs after class. Your phone stays free for the music." />
      <Spacer />
      <Actions>
        <PrimaryButton label="Set up" onPress={onSetUp} />
        <View style={{ height: 44 }} />
      </Actions>
    </Screen>
  );
}
