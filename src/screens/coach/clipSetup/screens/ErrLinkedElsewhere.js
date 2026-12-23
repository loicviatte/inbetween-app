// DK-ClipErr-LinkedElsewhere — "This clip is linked to another coach". The clip
// pulls back from the Choose framing (camera .hx-eLE) while the turntable spins
// it back to the front (.er-hero .tt-back), then shakes its head (.idle-no);
// LED blinking, blurred scrim, sheet rises.
// h1 is text-wrap:balance in the board → explicit break after "linked".
// Copy rule 5: a third text action "Move it to my account" (onMoveHere).
import React from 'react';
import { Animated, StyleSheet } from 'react-native';
import {
  Screen, TopBar, HeroStage, Halo, Float, ClipImage, Strip, Floor, Led, Scrim, Sheet, Spacer, Actions,
  PrimaryButton, TextAction, useAnim, kf, CLIP_W,
} from '../kit';

// .er-hero: the turntable strip (.tt) shows until .85 s, then the front photo
// takes over (ambIn/ambOut .01 s linear .85 s). .tt-back: ttBack .9 s
// steps(11,end) .1 s both, -1320 → 0 (frame 11 → frame 0 of sheet o0).
function ErHero() {
  const swap = useAnim(0.01, { delay: 0.85 });
  const spin = useAnim(0.9, { delay: 0.1 });
  const x = kf(spin, [[0, -11 * CLIP_W], [1, 0]], { steps: 11 });
  return (
    <>
      <Strip sheet={0} x={x} opacity={kf(swap, [[0, 1], [1, 0]])} />
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: kf(swap, [[0, 0], [1, 1]]) }]}>
        <ClipImage />
      </Animated.View>
    </>
  );
}

export default function ErrLinkedElsewhere({ onChooseAnother, onContact, onMoveHere }) {
  return (
    <Screen>
      <TopBar />
      <HeroStage cam="eLE" minHeight={40}>
        <Halo />
        <Float idle="no">
          <ErHero />
          <Led mode="blink" />
          <Floor />
        </Float>
      </HeroStage>
      <Scrim />
      <Spacer />
      <Sheet title={"This clip is linked\nto another coach"} lead="A clip works with one account. They can remove it in Settings › My clip, or we can move it for you.">
        <Actions sheet>
          <PrimaryButton label="Choose another clip" onPress={onChooseAnother} />
          <TextAction label="Contact us" onPress={onContact} />
          <TextAction label="Move it to my account" onPress={onMoveHere} />
        </Actions>
      </Sheet>
    </Screen>
  );
}
