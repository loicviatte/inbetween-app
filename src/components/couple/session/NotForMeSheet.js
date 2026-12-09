// "Is this focus point not made for you?" (DP-NotForMe-Sheet): opened by the
// "?" on the start of a dancer's own focus point that came from a couple
// lesson. The dancer says who it is really for — the partner, both of them, or
// "not sure" (it goes to the coach). The caller does the redirect (onConfirm).
import React, { useEffect, useState } from 'react';
import { View, Text, Modal, Pressable, TouchableOpacity, StyleSheet } from 'react-native';
import * as Haptics from 'expo-haptics';
import { DomeCard, GoldButton } from '../../dome';
import { Dome } from '../../../theme/dome';
import { Fonts } from '../../../theme';

const SHEET_R = 34;
const TUCK = 40; // the sheet runs this far below the screen so its bottom corners never show

// partnerAvailable=false: the dancer is no longer in the couple that lesson
// was for — no "It's for <partner>" (it would name someone else, or nobody).
export function NotForMeSheetBody({ partnerFirst, coachFirst, choice, onChoice, onConfirm, onCancel, busy, partnerAvailable = true }) {
  const options = [
    ...(partnerAvailable ? [{ key: 'partner', label: partnerFirst ? `It's for ${partnerFirst}` : "It's for my partner" }] : []),
    { key: 'couple', label: "It's for both of us" },
    { key: 'unsure', label: "I'm not sure", sub: coachFirst ? `Goes to ${coachFirst}` : 'Goes to your coach' },
  ];
  return (
    <DomeCard
      tone="cool"
      radius={SHEET_R}
      style={s.sheet}
      contentStyle={s.sheetIn}
      accessibilityLabel="Is this focus point not made for you?"
    >
      <View style={s.handle} />
      <Text style={s.title} accessibilityRole="header">Is this focus point not made for you?</Text>
      <View style={s.options} accessibilityRole="radiogroup" accessibilityLabel="Who is it for">
        {options.map((o) => {
          const on = choice === o.key;
          return (
            <TouchableOpacity
              key={o.key}
              activeOpacity={0.8}
              onPress={() => { onChoice(o.key); Haptics.selectionAsync().catch(() => {}); }}
              style={[s.option, on && s.optionOn]}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={o.sub ? `${o.label}. ${o.sub}` : o.label}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[s.optT, on && s.optTOn]} numberOfLines={1}>{o.label}</Text>
                {o.sub ? <Text style={s.optSub} numberOfLines={1}>{o.sub}</Text> : null}
              </View>
              <View style={on ? s.radioOn : s.radio} />
            </TouchableOpacity>
          );
        })}
      </View>
      <GoldButton
        label={busy ? 'Saving…' : 'Confirm'}
        onPress={onConfirm}
        disabled={!choice || !!busy}
        height={58}
        full
        style={s.confirm}
        textStyle={{ fontSize: 18 }}
      />
      <TouchableOpacity onPress={onCancel} style={s.cancel} accessibilityRole="button">
        <Text style={s.cancelT}>Cancel</Text>
      </TouchableOpacity>
    </DomeCard>
  );
}

export default function NotForMeSheet({ visible, partnerFirst, coachFirst, onConfirm, onClose, partnerAvailable = true }) {
  const first = partnerAvailable ? 'partner' : 'couple';
  const [choice, setChoice] = useState(first);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (visible) { setChoice(first); setBusy(false); } }, [visible, first]);

  async function confirm() {
    if (!choice || busy) return;
    setBusy(true);
    try {
      await onConfirm(choice);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={s.dock} pointerEvents="box-none">
        <NotForMeSheetBody
          partnerFirst={partnerFirst}
          partnerAvailable={partnerAvailable}
          coachFirst={coachFirst}
          choice={choice}
          onChoice={setChoice}
          onConfirm={confirm}
          onCancel={onClose}
          busy={busy}
        />
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(3,5,9,0.62)' },
  dock: { position: 'absolute', left: 0, right: 0, bottom: -TUCK },
  sheet: {
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    shadowOffset: { width: 0, height: -24 },
    shadowRadius: 30,
    shadowOpacity: 0.6,
  },
  sheetIn: { paddingTop: 10, paddingHorizontal: 16, paddingBottom: 40 + TUCK, alignItems: 'center' },
  handle: { width: 38, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.3)' },
  title: {
    marginTop: 20,
    paddingHorizontal: 23, // the browser's text runs a hair wider: wraps "you?" as the design does
    fontFamily: Fonts.medium,
    fontSize: 20,
    lineHeight: 26,
    color: Dome.fg1,
    textAlign: 'center',
  },
  options: { alignSelf: 'stretch', marginTop: 20, gap: 8 },
  option: {
    height: 56,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.28)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.13)',
    paddingLeft: 18,
    paddingRight: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  optionOn: { borderColor: 'rgba(255,255,255,0.55)' },
  optT: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 20, color: Dome.fg1 },
  optTOn: { fontFamily: Fonts.medium },
  optSub: { marginTop: 1, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 17, color: Dome.fg2 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.45)' },
  radioOn: { width: 22, height: 22, borderRadius: 11, borderWidth: 7, borderColor: '#FFFFFF' },
  confirm: { alignSelf: 'stretch', marginTop: 20 },
  cancel: { marginTop: 6, height: 44, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  cancelT: { fontFamily: Fonts.regular, fontSize: 16, color: Dome.link },
});
