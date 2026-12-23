// DK-Clip2-Bluetooth — "Allow Bluetooth". The camera eases back from the Intro
// pose (.hx-s2), the clip floats, two blue rings pulse out of it (.hx-ring ×2).
import React from 'react';
import {
  Screen, TopBar, HeroStage, Halo, Float, ClipImage, Rings, Floor, Heading, Spacer, Actions,
  PrimaryButton, TextAction,
} from '../kit';

export default function Bluetooth({ onBack, onLater, onContinue, onDenied }) {
  return (
    <Screen>
      <TopBar back onBack={onBack} step={1} later onLater={onLater} />
      <HeroStage cam="s2">
        <Halo />
        <Float idle="float">
          <ClipImage />
          <Rings />
          <Floor />
        </Float>
      </HeroStage>
      <Heading
        title="Allow Bluetooth"
        lead="So we can find your clip and collect your lessons. Your phone asks next: tap Allow. On Android it’s called Nearby devices."
      />
      <Spacer />
      <Actions>
        <PrimaryButton label="Continue" onPress={onContinue} />
        <TextAction label="I tapped Don’t Allow" onPress={onDenied} />
      </Actions>
    </Screen>
  );
}
