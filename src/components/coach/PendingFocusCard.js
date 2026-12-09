// A focus point waiting on the coach (docs/design/action-needed.html): the dark
// card of the student's own Train page — where it came from, whose it is, how
// long before it publishes itself, the cue, and the note and drill folded away
// until asked for. Approve fills the width; edit and reject sit beside it.

import React from 'react';
import { View, Text, TouchableOpacity, Pressable, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import Svg, { Path } from 'react-native-svg';
import { Fonts } from '../../theme';
import { Dome } from '../../theme/dome';
import { DomeCard, GoldButton, GhostButton } from '../dome';
import { dateLabel } from './LessonUI';

function lessonLabel(src, groupFp) {
  const kind = src?.lesson_type === 'group' || src?.lesson_type === 'public' || groupFp
    ? 'Group'
    : src?.lesson_type === 'couple' ? 'Couple' : 'Private';
  const style = Array.isArray(src?.dance) ? src.dance[0] : src?.dance;
  const when = src?.created_at ? dateLabel(src.created_at) : null;
  const head = kind === 'Group' && style ? `${style} group` : kind;
  return [head, when].filter(Boolean).join(' · ');
}

/**
 * Props: fp, isExpanded, onToggle, studentName, onApprove, onEdit, onDelete,
 * onShowContext. `fp._rows` marks an aggregate of one group focus across
 * several students — the screen passes the aggregate through unchanged.
 */
export default function PendingFocusCard({
  fp, isExpanded, onToggle, studentName, onApprove, onEdit, onDelete, onShowContext,
}) {
  const hoursLeft = fp.coach_review_deadline
    ? Math.max(0, Math.ceil((new Date(fp.coach_review_deadline) - Date.now()) / 3600000))
    : null;
  const left = hoursLeft == null ? null
    : hoursLeft === 0 ? 'publishing now'
    : hoursLeft < 24 ? `${hoursLeft}h left`
    : `${Math.round(hoursLeft / 24)}d left`;

  const src = Array.isArray(fp.source_class_input) ? fp.source_class_input[0] : fp.source_class_input;
  const isGroup = src?.lesson_type === 'public' || src?.lesson_type === 'group' || !!fp.group_fp;

  // The student's own words on this focus, when the lesson's AI kept them.
  const fpNameLower = fp.name?.trim().toLowerCase();
  const studentNote = isGroup
    ? null
    : src?.ai_primary_focus && fpNameLower && src.ai_primary_focus.trim().toLowerCase() === fpNameLower
      ? src?.practice_point_1
      : src?.ai_secondary_focus && fpNameLower && src.ai_secondary_focus.trim().toLowerCase() === fpNameLower
        ? src?.practice_point_2
        : src?.practice_point_1 || null;

  const name = (studentName || '').trim();

  const head = [name || null, lessonLabel(src, fp.group_fp)].filter(Boolean).join(' · ');
  // The dancer sent it back ("I'm not sure this one is mine"): no deadline,
  // it waits on the coach.
  const unsure = fp.student_flag === 'unsure';

  return (
    <DomeCard tone="warm" style={s.card} contentStyle={s.in}>
      {unsure && (
        <View style={s.unsure}>
          <View style={s.unsureDot} />
          <Text style={s.unsureT}>Not sure it's theirs</Text>
        </View>
      )}
      <View style={s.cb}>
        <Text style={s.tag} numberOfLines={1}>{head}</Text>
        {!!left && <Text style={s.lft}>{left}</Text>}
      </View>

      <Text style={s.name}>{fp.name}</Text>
      {!!fp.subtitle && <Text style={s.cue}>{fp.subtitle}</Text>}

      {(!!studentNote || !!fp.drill || !!fp.context || !!onShowContext) && (
        <View style={s.fold}>
          <Pressable onPress={onToggle} style={s.summary} accessibilityRole="button"
            accessibilityState={{ expanded: !!isExpanded }} hitSlop={{ top: 8, bottom: 8 }}>
            <Text style={s.summaryT}>Note and drill</Text>
            <Ionicons name={isExpanded ? 'chevron-up' : 'chevron-down'} size={14} color={Dome.link} />
          </Pressable>

          {isExpanded && (
            <View style={s.foldIn}>
              {!!fp.context && (
                <View>
                  <Text style={s.dt}>What happened</Text>
                  <Text style={s.dd}>{fp.context}</Text>
                </View>
              )}
              {!!studentNote && (
                <View>
                  <Text style={s.dt}>Student's note</Text>
                  <Text style={s.dd}>{studentNote}</Text>
                </View>
              )}
              {!!fp.drill && (
                <View>
                  <Text style={s.dt}>Drill</Text>
                  <Text style={s.dd}>{fp.drill}</Text>
                </View>
              )}
              {!!src && !!onShowContext && (
                <TouchableOpacity onPress={() => onShowContext(fp)} activeOpacity={0.7} accessibilityRole="button">
                  <Text style={s.link}>Open the lesson →</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      )}

      <View style={s.act}>
        <TouchableOpacity style={s.gh} activeOpacity={0.8} onPress={() => onDelete(fp)}
          accessibilityRole="button" accessibilityLabel="Reject this focus point">
          <Ionicons name="close" size={20} color={Dome.fg1} />
        </TouchableOpacity>
        <View style={{ flex: 1 }} />
        <GhostButton label="Edit" onPress={() => onEdit(fp)} style={s.edit} accessibilityLabel="Edit this focus point" />
        <GoldButton
          label="Approve"
          icon={<CheckIcon />}
          onPress={() => onApprove(fp.id)}
          style={s.go}
        />
      </View>
    </DomeCard>
  );
}

function CheckIcon() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={Dome.onGold} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M5 12.5l4.5 4.5L19 7.5" />
    </Svg>
  );
}

const s = StyleSheet.create({
  card: { marginBottom: 10 },
  // DC-Action: padding 20 18 18 22, +1 for the rim the kit draws on top.
  in: { paddingTop: 21, paddingRight: 19, paddingBottom: 19, paddingLeft: 23 },

  cb: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  unsure: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  unsureDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: '#FF6B5E' },
  unsureT: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: '#FF6B5E' },
  tag: { flex: 1, minWidth: 0, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  lft: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.gold, fontVariant: ['tabular-nums'] },

  name: { marginTop: 4, fontFamily: Fonts.medium, fontSize: 22, lineHeight: 27, color: Dome.fg1 },
  cue: { marginTop: 6, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2 },

  fold: { marginTop: 14, borderTopWidth: 1, borderTopColor: Dome.hairline },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 12, alignSelf: 'flex-start' },
  summaryT: { fontFamily: Fonts.regular, fontSize: 14, color: Dome.link },
  foldIn: { paddingTop: 12, gap: 12 },
  dt: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  dd: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg1, marginTop: 2 },
  link: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.gold },

  act: { marginTop: 18, flexDirection: 'row', alignItems: 'center', gap: 8 },
  gh: {
    width: 48, height: 48, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)',
    backgroundColor: 'rgba(255,255,255,0.04)', alignItems: 'center', justifyContent: 'center',
  },
  edit: { paddingLeft: 20, paddingRight: 20, borderColor: 'rgba(255,255,255,0.42)' },
  go: {},
});
