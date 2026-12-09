// "More focus points" — the coach's "Focus points" sheet (boards
// DC-Level-Setting / DC-Level-Setting-Manual): Automatic (up to N, the app
// starts at BASE_MIN and moves up) or I choose (N every lesson). Applies from
// the next lesson. Save → setFocusLevel; onSaved gets the new setting.
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import BottomSheet from '../../BottomSheet';
import { Fonts } from '../../../theme';
import { Dome, DomeType } from '../../../theme/dome';
import { GoldButton } from '../../dome';
import { SheetSurface, sheetFrame } from '../../FocusPointEditSheet';
import { FOCUS_LEVELS } from '../../../config/focusLevels';
import { setFocusLevel } from '../../../services/focusLevels';

const { BASE_MIN, BASE_MAX, LEVEL_UP_STREAK } = FOCUS_LEVELS;
const clamp = (n) => Math.max(BASE_MIN, Math.min(BASE_MAX, n));

// The student's pronoun only when the app knows it ('she' | 'he'); else "they".
function words(pronoun) {
  if (pronoun === 'she') return { Subj: 'She', subj: 'she', obj: 'her', s: 's', es: 'es' };
  if (pronoun === 'he') return { Subj: 'He', subj: 'he', obj: 'him', s: 's', es: 'es' };
  return { Subj: 'They', subj: 'they', obj: 'them', s: '', es: '' };
}

function Stepper({ value, onChange }) {
  const btn = (glyph, next, label, off) => (
    <TouchableOpacity
      style={s.step}
      onPress={() => onChange(clamp(next))}
      disabled={off}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text style={s.stepG} allowFontScaling={false}>{glyph}</Text>
    </TouchableOpacity>
  );
  return (
    <View style={s.stepper}>
      {btn('−', value - 1, 'Less', value <= BASE_MIN)}
      <Text style={s.num} allowFontScaling={false}>{value}</Text>
      {btn('+', value + 1, 'More', value >= BASE_MAX)}
    </View>
  );
}

export default function FocusLevelSheet({ visible, onClose, studentId, studentName, category, setting, pronoun = null, onSaved }) {
  const [mode, setMode] = useState('auto');
  const [ceiling, setCeiling] = useState(FOCUS_LEVELS.CEILING_DEFAULT);
  const [count, setCount] = useState(BASE_MIN);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setMode(setting?.mode === 'manual' ? 'manual' : 'auto');
    setCeiling(clamp(setting?.ceiling ?? FOCUS_LEVELS.CEILING_DEFAULT));
    setCount(clamp(setting?.count ?? setting?.level ?? BASE_MIN));
  }, [visible, setting]);

  const w = words(pronoun);
  const auto = mode === 'auto';

  async function save() {
    setSaving(true);
    try {
      await setFocusLevel({
        studentId, category, mode,
        ceiling: auto ? ceiling : null,
        count: auto ? null : count,
      });
      onSaved?.({ ...(setting || {}), mode, ceiling: auto ? ceiling : (setting?.ceiling ?? ceiling), count: auto ? (setting?.count ?? null) : count });
      onClose?.();
    } catch (err) {
      Alert.alert('Could not save', String(err?.message || err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <BottomSheet visible={visible} onClose={onClose} overlayColor="rgba(3,5,9,0.62)" sheetStyle={frame}>
      <>
        <SheetSurface radius={34} />
        <View style={s.handle} />
        <Text style={s.title}>Focus points</Text>
        {studentName ? <Text style={s.who} numberOfLines={1}>{studentName}</Text> : null}

        <View style={s.seg} accessibilityRole="tablist">
          {[['auto', 'Automatic'], ['manual', 'I choose']].map(([k, label]) => {
            const on = mode === k;
            return (
              <TouchableOpacity
                key={k}
                style={[s.segItem, on && s.segOn]}
                onPress={() => setMode(k)}
                activeOpacity={0.75}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
              >
                <Text style={[s.segT, on && s.segTOn]} numberOfLines={1}>{label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={s.row}>
          <View style={s.rowText}>
            <Text style={s.label}>{auto ? 'Up to' : 'Each lesson'}</Text>
            <Text style={s.sub}>
              {auto ? `The most ${w.subj} can have at once` : `${w.Subj} start${w.s} every lesson with ${count}`}
            </Text>
          </View>
          <Stepper value={auto ? ceiling : count} onChange={auto ? setCeiling : setCount} />
        </View>

        <Text style={s.desc}>
          {auto
            ? `The app starts ${w.obj} at ${BASE_MIN} and moves ${w.obj} up after ${LEVEL_UP_STREAK} lessons in a row at 100%.`
            : `${w.Subj} always start${w.s} at ${count}, until you change it. When ${w.subj} finish${w.es} them, extra ones unlock as a bonus.`}
        </Text>
        <Text style={s.note}>Applies from the next lesson.</Text>

        <GoldButton label={saving ? 'Saving…' : 'Save'} onPress={save} disabled={saving} height={58} full style={s.save} textStyle={s.saveT} />
      </>
    </BottomSheet>
  );
}

const frame = {
  ...sheetFrame,
  borderTopLeftRadius: 34,
  borderTopRightRadius: 34,
  paddingHorizontal: 16,
  paddingTop: 10,
  paddingBottom: 36,
};

const s = StyleSheet.create({
  handle: { alignSelf: 'center', width: 38, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.3)' },
  title: { marginTop: 20, fontFamily: Fonts.medium, fontSize: 20, lineHeight: 25, color: Dome.fg1, textAlign: 'center' },
  who: { marginTop: 4, fontFamily: Fonts.regular, fontSize: 14, lineHeight: 18, color: Dome.fg2, textAlign: 'center' },

  seg: {
    marginTop: 18, height: 52, borderRadius: 26, paddingHorizontal: 4, flexDirection: 'row', alignItems: 'center', gap: 2,
    backgroundColor: 'rgba(0,0,0,0.30)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.13)',
  },
  segItem: { flex: 1, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: '#FFFFFF' },
  segT: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  segTOn: { fontFamily: Fonts.semiBold, color: '#000000' },

  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, paddingTop: 20, paddingBottom: 14, paddingHorizontal: 4 },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  label: { fontFamily: Fonts.medium, fontSize: 16.5, lineHeight: 22, color: Dome.fg1 },
  sub: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  step: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.30)', backgroundColor: 'rgba(255,255,255,0.04)',
  },
  stepG: { fontFamily: Fonts.regular, fontSize: 22, lineHeight: 26, color: Dome.fg1 },
  num: { width: 34, textAlign: 'center', fontFamily: DomeType.numeric, fontSize: 28, color: Dome.fg1 },

  desc: { minHeight: 40, paddingHorizontal: 4, fontFamily: Fonts.regular, fontSize: 14, lineHeight: 20, color: Dome.link },
  note: { marginTop: 6, paddingHorizontal: 4, fontFamily: Fonts.regular, fontSize: 13, lineHeight: 17, color: Dome.fg3 },
  save: { marginTop: 16 },
  saveT: { fontSize: 18 },
});
