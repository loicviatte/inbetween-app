// DK-ClipErr-TooQuiet — "We can barely hear you". The clip pulls back from the
// SoundCheck mic close-up (camera .hx-eTQ), LED steady blue; blurred scrim;
// the sheet rises with two numbered tips. (p is text-wrap:pretty in the board:
// a no-break space keeps "through clearly." together, as pretty does.)
import React from 'react';
import { Text, View } from 'react-native';
import {
  Screen, TopBar, HeroStage, Halo, Float, ClipImage, Floor, Led, Scrim, Sheet, Spacer, SheetList,
  Actions, PrimaryButton, TextAction, T, C,
} from '../kit';

const TIPS = [
  ['Wear it closer to your mouth', 'Chest or collar, not on your waist.'],
  ['Speak up a little', 'As you would across the studio.'],
];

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

export default function ErrTooQuiet({ onTryAgain, onSkip }) {
  return (
    <Screen>
      <TopBar />
      <HeroStage cam="eTQ" minHeight={40}>
        <Halo />
        <Float>
          <ClipImage />
          <Led mode="blue" />
          <Floor />
        </Float>
      </HeroStage>
      <Scrim />
      <Spacer />
      <Sheet title="We can barely hear you" lead={"Your corrections need to come through\u00A0clearly."}>
        <SheetList>
          {TIPS.map(([title, sub], i) => (
            <NumRow key={title} first={i === 0} n={i + 1} title={title} sub={sub} />
          ))}
        </SheetList>
        <Actions sheet>
          <PrimaryButton label="Try again" onPress={onTryAgain} />
          <TextAction label="Skip for now" onPress={onSkip} />
        </Actions>
      </Sheet>
    </Screen>
  );
}
