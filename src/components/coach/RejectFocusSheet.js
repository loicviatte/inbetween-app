import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import BottomSheet from '../BottomSheet';
import { Fonts } from '../../theme';
import { Dome } from '../../theme/dome';
import { GhostButton } from '../dome';
import { SheetSurface, sheetFrame, SHEET_OVERLAY, field } from '../FocusPointEditSheet';

export default function RejectFocusSheet({ visible, fp, onConfirm, onClose }) {
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleConfirm() {
    setSubmitting(true);
    try {
      await onConfirm(reason);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <BottomSheet visible={visible} onClose={onClose} avoidKeyboard overlayColor={SHEET_OVERLAY} sheetStyle={sheetFrame}>
      <>
        <SheetSurface />
        <View style={s.handle} />
        <Text style={s.title}>Decline focus point</Text>
        <Text style={s.subtitle} numberOfLines={2}>
          “{fp?.name}” will be removed and your student will be notified.
        </Text>

        <View style={field.wrap}>
          <Text style={field.label}>Reason (sent to the student)</Text>
          <TextInput
            style={[field.input, { minHeight: 100 }]}
            value={reason}
            onChangeText={setReason}
            placeholder="e.g. Not a priority right now — let's focus on your frame first."
            placeholderTextColor={Dome.muted}
            multiline
            textAlignVertical="top"
            autoFocus
            maxLength={400}
            keyboardAppearance="dark"
            selectionColor={Dome.gold}
          />
        </View>
        <Text style={s.hint}>{reason.length}/400 — optional but helpful</Text>

        <View style={s.actions}>
          <GhostButton label="Cancel" onPress={onClose} style={s.btn} />
          <TouchableOpacity
            style={[s.confirmBtn, submitting && { opacity: 0.5 }]}
            onPress={handleConfirm}
            disabled={submitting}
            activeOpacity={0.85}
            accessibilityRole="button"
          >
            <Text style={s.confirmText}>{submitting ? 'Declining…' : 'Decline'}</Text>
          </TouchableOpacity>
        </View>
      </>
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)' },
  title: { marginTop: 18, fontFamily: Fonts.medium, fontSize: 18, lineHeight: 22, color: Dome.fg1, textAlign: 'center' },
  subtitle: {
    marginTop: 8, marginBottom: 18, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2, textAlign: 'center',
  },
  hint: { marginTop: 8, paddingLeft: 4, fontFamily: Fonts.regular, fontSize: 13, lineHeight: 17, color: Dome.muted },
  actions: { flexDirection: 'row', gap: 10, marginTop: 22 },
  btn: { flex: 1, justifyContent: 'center', paddingLeft: 0, paddingRight: 0 },
  confirmBtn: {
    flex: 1, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: Dome.danger,
  },
  confirmText: { fontFamily: Fonts.semiBold, fontSize: 16, letterSpacing: 0.1, color: '#FFFFFF' },
});
