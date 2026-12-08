import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import BottomSheet, { SheetHandle } from '../BottomSheet';
import { Fonts } from '../../theme';
import { Dome, DomeText } from '../../theme/dome';

// The lesson a focus point came from: its date, kind and coach over its title,
// then the lesson's summary. Dome sheet (dark glass, rim, grab handle).

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const y = d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : '';
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}${y}`;
}

export default function ClassContextSheet({ visible, fp, onClose }) {
  const src = Array.isArray(fp?.source_class_input) ? fp.source_class_input[0] : fp?.source_class_input;
  if (!src) return null;

  const title = src.title || src.ai_primary_focus || 'Lesson';
  const isGroup = src.lesson_type === 'public' || src.lesson_type === 'group';
  const meta = [
    'From the lesson',
    formatDate(src.created_at),
    isGroup ? 'Group' : 'Private',
    src.teacher_name || null,
  ].filter(Boolean).join(' · ');

  return (
    <BottomSheet visible={visible} onClose={onClose} overlayColor="rgba(3,5,9,0.66)" sheetStyle={s.sheet} dome>
      <SheetHandle dome style={s.handle} />

      <View style={s.header}>
        <Text style={[DomeText.meta, { flex: 1 }]} numberOfLines={1}>{meta}</Text>
        <TouchableOpacity
          onPress={onClose}
          style={s.close}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Close"
        >
          <Ionicons name="close" size={22} color={Dome.fg2} />
        </TouchableOpacity>
      </View>

      <Text style={s.title}>{title}</Text>

      {!!src.class_summary && (
        <ScrollView style={s.scroll} contentContainerStyle={s.scrollContent} showsVerticalScrollIndicator={false}>
          <Text style={s.summaryLabel}>Summary</Text>
          <Text style={DomeText.body}>{src.class_summary}</Text>
        </ScrollView>
      )}
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  sheet: {
    paddingHorizontal: Dome.textSide,
    paddingTop: 10,
    paddingBottom: 40,
    maxHeight: '85%',
  },
  handle: { marginBottom: 10 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginRight: -12,
  },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: {
    fontFamily: Fonts.medium,
    fontSize: 22,
    lineHeight: 27,
    color: Dome.fg1,
    marginTop: 2,
    marginBottom: 18,
  },
  scroll: { flexGrow: 0 },
  scrollContent: { paddingBottom: 8 },
  summaryLabel: { ...DomeText.h2, marginBottom: 8 },
});
