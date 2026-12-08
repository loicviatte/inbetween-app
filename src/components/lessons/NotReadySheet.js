// "Not ready yet" (board DL-Lessons-NotReady): tapping a lesson whose focus
// points haven't arrived opens this sheet instead of an empty summary.
// A cool card rising from the bottom (top corners 34), the grab handle, a clock
// in a glass circle, the title, one line of why, and "Got it".
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import BottomSheet from '../BottomSheet';
import { SheetSurface } from '../FocusPointEditSheet';
import { Fonts } from '../../theme';
import { Dome } from '../../theme/dome';

const RADIUS = 34;
const OVERLAY = 'rgba(3,5,9,0.62)';

function ClockIcon() {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Circle cx="12" cy="12" r="8.5" />
      <Path d="M12 7.5V12l3 2" />
    </Svg>
  );
}

// lessonTitle: the lesson's name as the row shows it (null → "this lesson").
export default function NotReadySheet({ visible, onClose, lessonTitle }) {
  const from = lessonTitle ? lessonTitle : 'this lesson';
  return (
    <BottomSheet visible={visible} onClose={onClose} overlayColor={OVERLAY} sheetStyle={ns.sheet}>
      <SheetSurface radius={RADIUS} />
      <View style={ns.handle} />
      <View style={ns.icon}><ClockIcon /></View>
      <Text style={ns.title} accessibilityRole="header">Not ready yet</Text>
      <Text style={ns.body}>
        Your focus points from {from} are on the way. We'll tell you when they arrive.
      </Text>
      <TouchableOpacity style={ns.btn} onPress={onClose} activeOpacity={0.7} accessibilityRole="button">
        <Text style={ns.btnTxt}>Got it</Text>
      </TouchableOpacity>
    </BottomSheet>
  );
}

const ns = StyleSheet.create({
  sheet: {
    borderTopLeftRadius: RADIUS,
    borderTopRightRadius: RADIUS,
    backgroundColor: Dome.cardMid,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 40,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.6,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: -24 },
  },
  handle: { width: 38, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.3)' },
  icon: {
    marginTop: 22, width: 52, height: 52, borderRadius: 26,
    backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center', justifyContent: 'center',
  },
  title: { marginTop: 14, fontFamily: Fonts.medium, fontSize: 20, lineHeight: 25, color: Dome.fg1, textAlign: 'center' },
  body: { marginTop: 8, marginHorizontal: 20, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.link, textAlign: 'center' },
  btn: {
    alignSelf: 'stretch', marginTop: 24, height: 56, borderRadius: 28,
    backgroundColor: Dome.ghostFill, borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)',
    alignItems: 'center', justifyContent: 'center',
  },
  btnTxt: { fontFamily: Fonts.medium, fontSize: 17, color: Dome.fg1 },
});
