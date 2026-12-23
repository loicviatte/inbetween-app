// DK-ClipErr-NotFound — "We can’t find your clip". The clip pulls back from the
// PowerOn close-up (camera .hx-eNF) while the turntable turns it back to the
// front (.er-hero .tt-back8), LED off; blurred scrim; the sheet rises with the
// four numbered checks.
import React from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import {
  Screen, TopBar, HeroStage, Halo, Float, ClipImage, Strip, Floor, Scrim, Sheet, Spacer, SheetList,
  Actions, PrimaryButton, TextAction, T, C, useAnim, kf, CLIP_W,
} from '../kit';

// .er-hero: the turntable strip shows until .85 s, then the front photo.
// .tt-back8: ttBack8 .7 s steps(8,end) .05 s both, -960 → 0 (frame 8 → 0).
function ErHero() {
  const swap = useAnim(0.01, { delay: 0.85 });
  const spin = useAnim(0.7, { delay: 0.05 });
  const x = kf(spin, [[0, -8 * CLIP_W], [1, 0]], { steps: 8 });
  return (
    <>
      <Strip sheet={0} x={x} opacity={kf(swap, [[0, 1], [1, 0]])} />
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: kf(swap, [[0, 0], [1, 1]]) }]}>
        <ClipImage />
      </Animated.View>
    </>
  );
}

const CHECKS = [
  ['Charge for 10 minutes', 'The light blinks red while charging.'],
  ['Hold power for 3 seconds', 'Red and blue, then blinking blue. It switches off after 3 minutes idle.'],
  ['Bring it closer', 'Within arm’s reach.'],
  ['Used with another app?', 'Remove it there first, or contact us.'],
];

// onBack: the controller's way out to the intro; the board shows no back
// button on this sheet, so it is not drawn.
// A numbered row of the sheet list (the kit's Row with a number as leading).
function NumRow({ first, n, title, sub }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 15, paddingBottom: 15, paddingRight: 18, paddingLeft: 20 }, !first && { borderTopWidth: 1, borderTopColor: C.hairline }]}>
      <Text style={[T.rowNum, { flexShrink: 0 }]}>{n}</Text>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={T.rowTitle}>{title}</Text>
        <Text style={T.rowSub}>{sub}</Text>
      </View>
    </View>
  );
}

export default function ErrNotFound({ onTryAgain, onContact }) {
  return (
    <Screen>
      <TopBar />
      <HeroStage cam="eNF" minHeight={40}>
        <Halo />
        <Float>
          <ErHero />
          <Floor />
        </Float>
      </HeroStage>
      <Scrim />
      <Spacer />
      <Sheet title="We can’t find your clip" lead="Try these, then try again.">
        <SheetList>
          {CHECKS.map(([title, sub], i) => (
            <NumRow key={title} first={i === 0} n={i + 1} title={title} sub={sub} />
          ))}
        </SheetList>
        <Actions sheet>
          <PrimaryButton label="Try again" onPress={onTryAgain} />
          <TextAction label="Contact us" onPress={onContact} />
        </Actions>
      </Sheet>
    </Screen>
  );
}
