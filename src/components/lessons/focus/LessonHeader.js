// The compact head of a lesson page (design page 13): back, the lesson's
// title over who gave it and when, and one optional button on the right.
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { GlassIconButton, Initials } from '../../dome';
import { ChevronLeft } from '../../dome/icons';
import { Dome } from '../../../theme/dome';
import { Fonts } from '../../../theme';

export default function LessonHeader({ title, coachName, coachLabel, meta, onBack, backLabel, right }) {
  return (
    <View style={h.row}>
      <GlassIconButton iconNode={<ChevronLeft size={18} />} onPress={onBack} label={`Back${backLabel && backLabel !== 'Back' ? ` to ${backLabel}` : ''}`} />
      <View style={h.text}>
        {/* Alone, the title may take the room of the line under it. */}
        <Text style={[h.title, !meta && { marginTop: 3 }]} numberOfLines={meta ? 1 : 3} accessibilityRole="header">{title}</Text>
        {meta ? (
        <View style={h.sub}>
          {coachName ? <Initials name={coachName} initials={coachName.trim().includes(' ') ? undefined : coachName.trim().slice(0, 2).toUpperCase()} size={18} fontSize={8} rim={0.4} /> : null}
          {coachName ? <Text style={h.coach} numberOfLines={1}>{coachLabel || coachName}</Text> : null}
          <Text style={h.meta} numberOfLines={1}>{coachName ? `· ${meta}` : meta}</Text>
        </View>
        ) : null}
      </View>
      {right || null}
    </View>
  );
}

const h = StyleSheet.create({
  row: { minHeight: 44, marginHorizontal: Dome.side, flexDirection: 'row', alignItems: 'center', gap: 10 },
  text: { flex: 1, minWidth: 0, marginTop: -3 },
  title: { fontFamily: Fonts.medium, fontSize: 18.5, lineHeight: 23, color: Dome.fg1 },
  sub: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  coach: { flexShrink: 0, maxWidth: 110, fontFamily: Fonts.medium, fontSize: 14, lineHeight: 18, color: Dome.fg1 },
  meta: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 14, lineHeight: 18, color: Dome.fg2 },
});
