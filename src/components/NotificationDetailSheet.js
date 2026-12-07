import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors, Fonts } from '../theme';
import { Dome } from '../theme/dome';
import { dayLabel } from '../utils/dates';

const ATTENDANCE_TYPES = new Set(['attendance_check', 'group_class_attendance']);

const TYPE_LABELS = {
  coach_request_accepted: { label: 'Request',  color: '#34C759' },
  coach_request_declined: { label: 'Request',  color: '#FF3B30' },
  attendance_check:       { label: 'Attendance', color: Colors.orange },
  group_class_attendance: { label: 'Attendance', color: Colors.orange },
  focus_points_added:     { label: 'Review',   color: Colors.orange },
  focus_point_added:      { label: 'Review',   color: Colors.orange },
  focus_point_rejected:   { label: 'Declined', color: '#FF3B30' },
  merge_request:          { label: 'Merge',    color: '#5788E6' },
  merge_request_student:  { label: 'Merge',    color: '#5788E6' },
  sync_reminder:          { label: 'Sync',      color: Colors.orange },
};

// The same labels on the dark sheet, in Dome's status colours.
const DOME_TYPE_COLORS = {
  coach_request_accepted: Dome.success,
  coach_request_declined: Dome.danger,
  focus_point_rejected:   Dome.danger,
  merge_request:          Dome.info,
  merge_request_student:  Dome.info,
};

function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return dayLabel(d);
}

// dome: the dark redesign (the dancer's Notifications); without it, the light
// sheet as before (the coach's).
export default function NotificationDetailSheet({ notif, priorAttendance, onClose, onAttendanceChange, dome = false }) {
  if (!notif) return null;

  const isAttendance = ATTENDANCE_TYPES.has(notif.type);

  return (
    <View style={s.overlay}>
      <TouchableOpacity style={s.backdrop} activeOpacity={1} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
      <View style={[s.sheet, dome && d.sheet]}>
        <View style={[s.handle, dome && d.handle]} />
        {isAttendance ? (
          <AttendanceEditView
            notif={notif}
            priorAttendance={priorAttendance}
            onChange={onAttendanceChange}
            onClose={onClose}
            dome={dome}
          />
        ) : (
          <ReadOnlyView notif={notif} onClose={onClose} dome={dome} />
        )}
      </View>
    </View>
  );
}

// The dark sheet's main button: Dome's gold pill.
function GoldPill({ label, onPress, disabled, style, children }) {
  return (
    <TouchableOpacity style={[d.goldBtn, style]} onPress={onPress} disabled={disabled} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={label}>
      <LinearGradient colors={[Dome.goldTop, Dome.gold]} style={d.goldFill}>
        {children || <Text style={d.goldText}>{label}</Text>}
      </LinearGradient>
    </TouchableOpacity>
  );
}

function ReadOnlyView({ notif, onClose, dome }) {
  const config = TYPE_LABELS[notif.type] ?? { label: 'Notification', color: Colors.secondary };
  if (dome) {
    return (
      <View>
        <Text style={[d.category, { color: DOME_TYPE_COLORS[notif.type] || Dome.gold }]}>{config.label}</Text>
        <Text style={d.title}>{notif.title}</Text>
        {!!notif.body && <Text style={d.body}>{notif.body}</Text>}
        <GoldPill label="Got it" onPress={onClose} style={{ marginTop: 12 }} />
      </View>
    );
  }
  return (
    <View>
      <Text style={[s.category, { color: config.color }]}>{config.label}</Text>
      <Text style={s.title}>{notif.title}</Text>
      {!!notif.body && <Text style={s.body}>{notif.body}</Text>}
      <TouchableOpacity style={s.closeBtn} onPress={onClose} activeOpacity={0.85}>
        <Text style={s.closeText}>Got it</Text>
      </TouchableOpacity>
    </View>
  );
}

function AttendanceEditView({ notif, priorAttendance, onChange, onClose, dome }) {
  const [submitting, setSubmitting] = useState(false);
  const [pendingAnswer, setPendingAnswer] = useState(null);
  const coachName = notif.data?.coach_name ?? 'your coach';
  const classDate = notif.data?.lesson_date ?? notif.data?.class_date;
  const hasPrior = typeof priorAttendance === 'boolean';

  async function applyChange(newAnswer) {
    setSubmitting(true);
    setPendingAnswer(newAnswer);
    try {
      await onChange(newAnswer);
    } catch (e) {
      Alert.alert('Error', String(e?.message ?? e));
      setSubmitting(false);
      setPendingAnswer(null);
      return;
    }
    setSubmitting(false);
    onClose();
  }

  function handleTap(newAnswer) {
    if (submitting) return;
    if (hasPrior && priorAttendance === newAnswer) return;
    if (hasPrior && priorAttendance === true && newAnswer === false) {
      Alert.alert(
        'Are you sure?',
        'The focus points your coach assigned from this lesson will be removed.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Remove', style: 'destructive', onPress: () => applyChange(false) },
        ],
      );
      return;
    }
    applyChange(newAnswer);
  }

  return (
    <View>
      <Text style={[s.category, { color: Colors.orange }, dome && d.category, dome && { color: Dome.gold }]}>Attendance</Text>
      <Text style={[s.title, dome && d.title]}>Were you at {coachName}'s group lesson?</Text>
      {!!classDate && <Text style={[s.date, dome && d.date]}>{formatDate(classDate)}</Text>}

      {hasPrior && (
        <View style={s.priorRow}>
          <Ionicons
            name={priorAttendance ? 'checkmark-circle' : 'close-circle'}
            size={16}
            color={priorAttendance ? (dome ? Dome.success : '#34C759') : (dome ? Dome.muted : '#9A9A9A')}
          />
          <Text style={[s.priorText, dome && d.priorText]}>
            You said: <Text style={[s.priorBold, dome && d.priorBold]}>{priorAttendance ? 'Yes, I was there' : 'No, I wasn’t'}</Text>
          </Text>
        </View>
      )}

      <View style={s.buttons}>
        <AnswerButton
          label="Yes, I was there"
          isCurrent={priorAttendance === true}
          loading={submitting && pendingAnswer === true}
          disabled={submitting}
          onPress={() => handleTap(true)}
          dome={dome}
        />
        <AnswerButton
          label="No, I wasn't"
          isCurrent={priorAttendance === false}
          loading={submitting && pendingAnswer === false}
          disabled={submitting}
          onPress={() => handleTap(false)}
          secondary
          dome={dome}
        />
      </View>

      <TouchableOpacity onPress={onClose} disabled={submitting} style={[s.cancelBtn, dome && d.cancelBtn]} activeOpacity={0.7} accessibilityRole="button">
        <Text style={[s.cancelText, dome && d.cancelText]}>Close</Text>
      </TouchableOpacity>
    </View>
  );
}

function AnswerButton({ label, isCurrent, loading, disabled, onPress, secondary, dome }) {
  const dim = isCurrent ? { opacity: 0.4 } : null;
  if (dome) {
    const inner = loading ? (
      <ActivityIndicator color={secondary ? Dome.fg1 : Dome.onGold} />
    ) : (
      <View style={s.btnInner}>
        <Text style={secondary ? d.ghostText : d.goldText}>{label}</Text>
        {isCurrent && <Text style={[secondary ? d.ghostText : d.goldText, s.currentTag]}>· current</Text>}
      </View>
    );
    if (!secondary) return <GoldPill label={label} onPress={onPress} disabled={disabled} style={dim}>{inner}</GoldPill>;
    return (
      <TouchableOpacity style={[d.ghostBtn, dim]} onPress={onPress} disabled={disabled} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={label}>
        {inner}
      </TouchableOpacity>
    );
  }
  const baseStyle = secondary ? s.btnSecondary : s.btnPrimary;
  const baseTextStyle = secondary ? s.btnSecondaryText : s.btnPrimaryText;
  return (
    <TouchableOpacity
      style={[s.btn, baseStyle, dim]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.85}
    >
      {loading ? (
        <ActivityIndicator color={secondary ? Colors.secondary : '#fff'} />
      ) : (
        <View style={s.btnInner}>
          <Text style={baseTextStyle}>{label}</Text>
          {isCurrent && (
            <Text style={[baseTextStyle, s.currentTag]}>· current</Text>
          )}
        </View>
      )}
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  sheet: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 12,
    paddingHorizontal: 22,
    paddingBottom: 32,
  },
  handle: {
    alignSelf: 'center',
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E5E5E5',
    marginBottom: 18,
  },
  category: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  title: {
    fontFamily: Fonts.semiBold,
    fontSize: 20,
    color: Colors.black,
    letterSpacing: -0.3,
    lineHeight: 27,
    marginBottom: 8,
  },
  date: {
    fontFamily: Fonts.semiBold,
    fontSize: 13,
    color: Colors.orange,
    marginBottom: 4,
  },
  body: {
    fontFamily: Fonts.regular,
    fontSize: 14.5,
    color: '#5C6370',
    lineHeight: 21,
    marginTop: 4,
    marginBottom: 24,
  },
  priorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    marginBottom: 18,
  },
  priorText: {
    fontFamily: Fonts.regular,
    fontSize: 13.5,
    color: Colors.secondary,
  },
  priorBold: {
    fontFamily: Fonts.semiBold,
    color: Colors.black,
  },
  buttons: {
    gap: 10,
    marginBottom: 12,
  },
  btn: {
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
  },
  btnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  currentTag: {
    fontFamily: Fonts.medium,
    opacity: 0.8,
  },
  btnPrimary: { backgroundColor: Colors.black },
  btnPrimaryText: { fontFamily: Fonts.semiBold, fontSize: 15, color: Colors.white },
  btnSecondary: {
    backgroundColor: Colors.statCardBg,
    borderWidth: 0.5,
    borderColor: Colors.statCardBorder,
  },
  btnSecondaryText: { fontFamily: Fonts.semiBold, fontSize: 15, color: Colors.secondary },
  cancelBtn: {
    alignItems: 'center',
    paddingVertical: 12,
    marginTop: 4,
  },
  cancelText: {
    fontFamily: Fonts.semiBold,
    fontSize: 13,
    color: Colors.secondary,
  },
  closeBtn: {
    backgroundColor: Colors.black,
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 12,
  },
  closeText: {
    fontFamily: Fonts.semiBold,
    fontSize: 15,
    color: Colors.white,
  },
});

// The dark redesign, layered over `s` when `dome` is on.
const d = StyleSheet.create({
  sheet: {
    backgroundColor: Dome.glassBottom,
    borderTopLeftRadius: Dome.radiusCard,
    borderTopRightRadius: Dome.radiusCard,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: Dome.border,
    borderTopColor: Dome.borderTop,
    paddingBottom: 40,
  },
  handle: { width: 36, height: 4, backgroundColor: 'rgba(255,255,255,0.25)' },
  category: { fontFamily: Fonts.medium, fontSize: 13.5, letterSpacing: 0, textTransform: 'none' },
  title: { fontFamily: Fonts.medium, fontSize: 22, lineHeight: 27, letterSpacing: -0.2, color: Dome.fg1 },
  date: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  body: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: Dome.fg2, marginTop: 4, marginBottom: 24 },
  priorText: { fontSize: 15, color: Dome.fg2 },
  priorBold: { fontFamily: Fonts.medium, color: Dome.fg1 },
  goldBtn: { height: 52, borderRadius: 26 },
  goldFill: { flex: 1, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  goldText: { fontFamily: Fonts.semiBold, fontSize: 16, color: Dome.onGold },
  ghostBtn: {
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Dome.ghostFill,
    borderWidth: 1,
    borderColor: Dome.ghostBorder,
  },
  ghostText: { fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1 },
  cancelBtn: { minHeight: 44, justifyContent: 'center' },
  cancelText: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
});
