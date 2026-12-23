import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, RadialGradient, Stop, Rect } from 'react-native-svg';
import BottomSheet from './BottomSheet';
import { Fonts } from '../theme';
import { Dome } from '../theme/dome';
import { GoldButton, TopSheen } from './dome';

// The Dome sheet surface (DC-Approval): a cool card — blue light top-left over
// the card gradient — with rounded top corners and the glass rim. The coach
// sheets (edit, decline, reconcile) sit on it. `violet`: a couple's sheet.
export const SHEET_OVERLAY = 'rgba(3,5,9,0.66)';
export function SheetSurface({ radius = 32, violet = false }) {
  const top = { borderTopLeftRadius: radius, borderTopRightRadius: radius };
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, top, { overflow: 'hidden' }]}>
      <LinearGradient
        colors={violet ? ['#242432', '#171722', '#101018'] : [Dome.glassTop, Dome.cardMid, Dome.cardBottom]}
        locations={[0, 0.55, 1]}
        start={{ x: 0.37, y: 0 }}
        end={{ x: 0.63, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" style={StyleSheet.absoluteFill}>
        <Defs>
          <RadialGradient id="sheetCool" gradientUnits="userSpaceOnUse" cx="0" cy="0" rx="120" ry="120" fx="0" fy="0">
            <Stop offset="0" stopColor={violet ? '#7064be' : '#4a6a9a'} stopOpacity="0.42" />
            <Stop offset="0.42" stopColor={violet ? '#463c82' : '#2e4670'} stopOpacity="0.14" />
            <Stop offset="0.7" stopColor={violet ? '#463c82' : '#2e4670'} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill="url(#sheetCool)" />
      </Svg>
      <View style={[StyleSheet.absoluteFill, top, { borderWidth: 1, borderBottomWidth: 0, borderColor: Dome.border }]} />
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: radius * 2 }} pointerEvents="none">
        <TopSheen radius={radius} inset={1} opacity={0.16} />
      </View>
    </View>
  );
}

// The sheet frame every coach sheet passes to BottomSheet as sheetStyle.
export const sheetFrame = {
  borderTopLeftRadius: 32,
  borderTopRightRadius: 32,
  backgroundColor: Dome.cardMid,
  paddingHorizontal: 20,
  paddingTop: 10,
  paddingBottom: 40,
  shadowColor: '#000',
  shadowOpacity: 0.6,
  shadowRadius: 25,
  shadowOffset: { width: 0, height: -20 },
};

// A dark input field (DC-Approval): label above, recessed box.
export const field = StyleSheet.create({
  wrap: { gap: 6 },
  label: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, paddingLeft: 4 },
  input: {
    minHeight: 48,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingTop: 13,
    paddingBottom: 13,
    backgroundColor: 'rgba(0,0,0,0.34)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    fontFamily: Fonts.regular,
    fontSize: 15,
    lineHeight: 21,
    color: Dome.fg1,
  },
});

// Reusable edit sheet for a focus point. Caller supplies onSave(fpId, updates)
// and controls what persistence to run (e.g. updateFocusPoint vs
// editAndApproveFocusPoint) and what button label to show.
export default function FocusPointEditSheet({ visible, fp, onSave, onClose, saveLabel = 'Save' }) {
  const [name, setName] = useState(fp.name ?? '');
  const [subtitle, setSubtitle] = useState(fp.subtitle ?? '');
  const [context, setContext] = useState(fp.context ?? '');
  const [drill, setDrill] = useState(fp.drill ?? '');
  const [tier, setTier] = useState(fp.tier ?? 'important');
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    await onSave(fp.id, { name, subtitle, context, drill, tier });
    setSaving(false);
  }

  const fields = [
    ['Title', name, setName],
    ['Subtitle', subtitle, setSubtitle],
    ['Context', context, setContext],
    ['Drill', drill, setDrill],
  ];

  return (
    <BottomSheet visible={visible} onClose={onClose} avoidKeyboard overlayColor={SHEET_OVERLAY} sheetStyle={es.sheet}>
      <>
        <SheetSurface />
        <View style={es.handle} />
        <Text style={es.title}>Edit focus point</Text>
        <ScrollView showsVerticalScrollIndicator={false} style={es.scroll} contentContainerStyle={es.fields} keyboardShouldPersistTaps="handled">
          {fields.map(([label, val, set]) => (
            <View key={label} style={field.wrap}>
              <Text style={field.label}>{label}</Text>
              <TextInput
                style={[field.input, label === 'Context' && { minHeight: 84 }]}
                value={val}
                onChangeText={set}
                multiline
                scrollEnabled={false}
                textAlignVertical="top"
                placeholder={label === 'Context' || label === 'Drill' ? 'Optional' : undefined}
                placeholderTextColor={Dome.muted}
                keyboardAppearance="dark"
                selectionColor={Dome.gold}
              />
            </View>
          ))}
          <View style={field.wrap}>
            <Text style={field.label}>Tier</Text>
            <View style={es.pillRow}>
              {['critical', 'important', 'supporting'].map((t) => (
                <TouchableOpacity
                  key={t}
                  style={[es.pill, tier === t && es.pillActive]}
                  onPress={() => setTier(t)}
                  activeOpacity={0.8}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: tier === t }}
                >
                  <Text style={[es.pillText, tier === t && es.pillTextActive]}>{t[0].toUpperCase() + t.slice(1)}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </ScrollView>
        <GoldButton
          label={saving ? 'Saving…' : saveLabel}
          onPress={handleSave}
          disabled={saving}
          height={58}
          full
          style={es.save}
          textStyle={es.saveText}
        />
        <TouchableOpacity style={es.cancelBtn} onPress={onClose} activeOpacity={0.7} accessibilityRole="button">
          <Text style={es.cancelText}>Cancel</Text>
        </TouchableOpacity>
      </>
    </BottomSheet>
  );
}

const es = StyleSheet.create({
  sheet: { ...sheetFrame, maxHeight: '92%' },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)' },
  title: {
    marginTop: 18, marginBottom: 16,
    fontFamily: Fonts.medium, fontSize: 18, lineHeight: 22, color: Dome.fg1, textAlign: 'center',
  },
  scroll: { flexGrow: 0 },
  fields: { gap: 14 },
  pillRow: { flexDirection: 'row', gap: 8 },
  pill: {
    height: 38, paddingHorizontal: 16, borderRadius: 19, justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.04)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)',
  },
  pillActive: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  pillText: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  pillTextActive: { fontFamily: Fonts.semiBold, color: '#000000' },
  save: { marginTop: 22, shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 15, shadowOffset: { width: 0, height: 14 } },
  saveText: { fontSize: 18 },
  cancelBtn: { alignSelf: 'center', height: 44, marginTop: 6, marginBottom: -14, paddingHorizontal: 16, justifyContent: 'center' },
  cancelText: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
});
