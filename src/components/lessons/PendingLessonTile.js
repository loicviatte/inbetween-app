// Train's "last lesson" tile while that lesson's focus points aren't ready
// (board DM-Home-Pending): "Focus points / coming soon" in grey, the lesson's
// day under it. Not a button — there is nothing to open yet.
import React from 'react';
import { Text, StyleSheet } from 'react-native';
import { DomeCard } from '../dome';
import { Fonts } from '../../theme';
import { Dome } from '../../theme/dome';
import { lessonDayLabel } from './lessonReadiness';

const FAINT = '#6C6F77';

// style / contentStyle: the tile frame of the row it sits in (Home's tl.tile / tl.inner).
export default function PendingLessonTile({ lesson, style, contentStyle }) {
  const day = lessonDayLabel(lesson.created_at);
  return (
    <DomeCard
      tone="cool"
      style={style}
      contentStyle={contentStyle}
      accessibilityLabel={`${day}. Focus points coming soon`}
    >
      <Text style={pt.line} numberOfLines={2}>{'Focus points\ncoming soon'}</Text>
      <Text style={pt.small} numberOfLines={1}>{day}</Text>
    </DomeCard>
  );
}

const pt = StyleSheet.create({
  line: { fontFamily: Fonts.medium, fontSize: 15, lineHeight: 19, color: Dome.muted },
  small: { fontFamily: Fonts.regular, fontSize: 13, color: FAINT },
});
