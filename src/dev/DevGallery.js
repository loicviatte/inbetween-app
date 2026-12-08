// DEV ONLY — shows the pieces not yet in the Dome style, on the Dome ground,
// for review screenshots. Registered only in __DEV__ (StudentAppNavigator).
import React from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { DomeBackground, useDomeTop } from '../components/dome';
import { Bone } from '../components/GroupSwitchSkeleton';
import { SkeletonBox } from '../components/Skeleton';
import { ChildPhoneBanner } from '../components/ChildPhoneNudge';
import HoldToConfirm from '../components/HoldToConfirm';
import { BrowseTabChip, NoNameChip } from '../components/DjiFilesChips';
import { Fonts } from '../theme';

function Label({ children }) {
  return <Text style={g.label}>{children}</Text>;
}

export default function DevGallery() {
  const top = useDomeTop();
  const nudge = { first: 'Leon', openFromBanner: () => {}, dismiss: () => {} };
  return (
    <View style={{ flex: 1, backgroundColor: '#05070b' }}>
      <DomeBackground />
      <ScrollView contentContainerStyle={{ paddingTop: top, paddingBottom: 60, paddingHorizontal: 16, gap: 10 }}>
        <Label>1 · Loading bones (GroupSwitchSkeleton · Bone)</Label>
        <View style={{ gap: 8 }}>
          <Bone w={220} h={22} r={6} />
          <Bone w={300} h={14} r={4} />
          <Bone w={160} h={14} r={4} />
        </View>
        <Label>1b · Loading bones (Skeleton · SkeletonBox)</Label>
        <View style={{ gap: 8 }}>
          <SkeletonBox width={220} height={22} />
          <SkeletonBox width={300} height={14} />
        </View>

        <Label>2 · Parent banner (ChildPhoneNudge)</Label>
        <ChildPhoneBanner nudge={nudge} />

        <Label>3 · Hold to confirm (HoldToConfirm, coach settings)</Label>
        <HoldToConfirm label="Hold to change studio" busyLabel="Changing studio…" onConfirm={() => {}} />

        <Label>4 · DJI file chips (DjiFilesChips)</Label>
        <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
          <BrowseTabChip />
          <NoNameChip />
        </View>
      </ScrollView>
    </View>
  );
}

const g = StyleSheet.create({
  label: { marginTop: 22, fontFamily: Fonts.medium, fontSize: 15, color: '#FFFFFF' },
});
