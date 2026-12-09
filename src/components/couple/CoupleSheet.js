// The Dome bottom sheet of the guest-partner boards (DP-Guest-Sheet,
// DP-Guest-Add, DP-Couple-Invite): a cool card rising from the bottom, top
// corners 34, the grab handle, a centred 20pt title. Content is stacked in a
// centred column; children stretch themselves where the board does.
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import BottomSheet from '../BottomSheet';
import { SheetSurface } from '../FocusPointEditSheet';
import { Fonts } from '../../theme';
import { Dome } from '../../theme/dome';

export const COUPLE_SHEET_OVERLAY = 'rgba(3,5,9,0.62)';
const RADIUS = 34;

export default function CoupleSheet({ visible, onClose, title, children, avoidKeyboard = false }) {
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      avoidKeyboard={avoidKeyboard}
      overlayColor={COUPLE_SHEET_OVERLAY}
      sheetStyle={cs.sheet}
    >
      <SheetSurface radius={RADIUS} />
      <View style={cs.handle} />
      {title ? <Text style={cs.title} numberOfLines={1} accessibilityRole="header">{title}</Text> : null}
      {children}
    </BottomSheet>
  );
}

// A grey label over a field, at the board's 6pt indent.
export function SheetLabel({ children, style }) {
  return <Text style={[cs.label, style]}>{children}</Text>;
}

export const cs = StyleSheet.create({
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
  title: { marginTop: 20, fontFamily: Fonts.medium, fontSize: 20, lineHeight: 25, color: Dome.fg1, textAlign: 'center' },
  label: {
    alignSelf: 'flex-start', marginTop: 18, marginBottom: 8, marginLeft: 6,
    fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2,
  },
  // The recessed field: 56 tall, corners 20.
  field: {
    height: 56, borderRadius: 20, paddingHorizontal: 18,
    backgroundColor: 'rgba(0,0,0,0.28)', borderWidth: 1, borderColor: Dome.border,
    fontFamily: Fonts.regular, fontSize: 16, color: Dome.fg1,
  },
  // The board's outlined button (0.42 rim, not the kit's 0.62).
  ghost: {
    alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9,
    backgroundColor: Dome.ghostFill, borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)',
  },
  ghostTxt: { fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1 },
  goldShadow: { shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 15, shadowOffset: { width: 0, height: 14 } },
});
