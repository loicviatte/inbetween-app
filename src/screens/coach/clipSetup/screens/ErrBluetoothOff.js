// DK-ClipErr-BluetoothOff — "Bluetooth is off". The clip pulls back from the
// Bluetooth step's framing (camera .hx-eBT), its LED blinking at half strength,
// under the blurred scrim; the sheet rises from the bottom.
import React from 'react';
import {
  Screen, TopBar, HeroStage, Halo, Float, ClipImage, Floor, Led, Scrim, Sheet, Spacer, Actions,
  PrimaryButton, TextAction,
} from '../kit';

export default function ErrBluetoothOff({ onOpenSettings, onNotNow }) {
  return (
    <Screen>
      <TopBar />
      <HeroStage cam="eBT" minHeight={40}>
        <Halo />
        <Float>
          <ClipImage />
          <Led mode="blink" dim />
          <Floor />
        </Float>
      </HeroStage>
      <Scrim />
      <Spacer />
      <Sheet title="Bluetooth is off" lead="We need it to find your clip and collect your lessons. Turn it on in Settings, then InBetween.">
        <Actions sheet>
          <PrimaryButton label="Open Settings" onPress={onOpenSettings} />
          <TextAction label="Not now" onPress={onNotNow} />
        </Actions>
      </Sheet>
    </Screen>
  );
}
