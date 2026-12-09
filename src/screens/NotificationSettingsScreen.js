import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Animated, Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { Fonts } from '../theme';
import { getUser, saveUserPreferences } from '../storage/storage';
import { supabase } from '../services/supabase/client';
import { Dome } from '../theme/dome';
import Svg, { Path } from 'react-native-svg';
import { DomeBackground, DomeCard, Glass, SectionHead, useDomeTop } from '../components/dome';
import { ArrowUpRight } from '../components/dome/icons';

// Drawn in DN-NotifSettings.
function ChevronBack() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={Dome.fg1} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M15 5l-7 7 7 7" />
    </Svg>
  );
}
function PauseIcon({ color }) {
  return (
    <Svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round">
      <Path d="M9 6v12M15 6v12" />
    </Svg>
  );
}
const G165 = { start: { x: 0.37, y: 0 }, end: { x: 0.63, y: 1 } };

// ─── Notification settings (docs/design/notifications.html) ───────────────────
// One switch per notification the app really sends a dancer, under the
// design's four headings. "Lesson summary ready" keeps its existing column
// (notify_lesson_ready); the rest live in users.notification_prefs. Requests
// from a coach or a partner aren't switchable. The send-push function reads
// them before every push: the notification is always kept, the phone is only
// buzzed when the settings allow it.
// The coach's stack opens this same screen and keeps this light look; the
// dancer's gets the dark Dome redesign (DN-NotifSettings).
const PAGE = '#F2F0EB';
const INK = '#0A0A0A';
const INK_55 = 'rgba(10,10,10,0.55)';
const INK_50 = 'rgba(10,10,10,0.5)';
const INK_45 = 'rgba(10,10,10,0.45)';
const INK_42 = 'rgba(10,10,10,0.42)';
const HAIR = 'rgba(10,10,10,0.07)';
const GOLD = '#E8B530';
const GOLD_INK = '#8A6414';
const SIDE = 20;

const DEFAULT_PREFS = {
  new_focus_point: true,   // focus_point_added — the coach validated one
  coach_comments: true,    // a comment on one of your focus points
  attendance: true,        // group_class_attendance / attendance_check
  milestones: true,        // a focus point mastered
  focus_reviews: true,     // merge_request_student — two may be the same
  push: 'on',
  quiet: 'off',
  paused_until: null,
};
const QUIET_HOURS = [
  { key: 'off', label: 'Off' },
  { key: '21-7', label: '21:00 – 7:00' },
  { key: '22-8', label: '22:00 – 8:00' },
  { key: '23-7', label: '23:00 – 7:00' },
];

// A child's account is never pushed at night or for milestones (send-push):
// the settings say so rather than offering what won't happen.
const CHILD_QUIET = QUIET_HOURS.filter((o) => o.key !== 'off');

const labelOf = (list, key) => (list.find((o) => o.key === key) || list[0]).label;
const firstName = (name) => (name || '').trim().split(/\s+/)[0] || '';

function Toggle({ value, onChange, disabled }) {
  const t = useRef(new Animated.Value(value ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(t, { toValue: value ? 1 : 0, duration: 200, useNativeDriver: false }).start();
  }, [value, t]);
  return (
    <TouchableOpacity
      onPress={() => !disabled && onChange(!value)}
      activeOpacity={disabled ? 1 : 0.8}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
    >
      <Animated.View
        style={[sw.track, {
          backgroundColor: t.interpolate({ inputRange: [0, 1], outputRange: ['rgba(10,10,10,0.16)', GOLD] }),
        }, disabled && { opacity: 0.55 }]}
      >
        <Animated.View style={[sw.knob, { transform: [{ translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, 18] }) }] }]} />
      </Animated.View>
    </TouchableOpacity>
  );
}

function Section({ title, side }) {
  return (
    <View style={st.section}>
      <Text style={st.sectionTitle}>{title}</Text>
      {side ? <Text style={st.sectionSide} numberOfLines={1}>{side}</Text> : null}
    </View>
  );
}

function RowText({ title, sub, dim }) {
  return (
    <View style={st.rowText}>
      <Text style={[st.rowTitle, dim && { color: INK_50 }]}>{title}</Text>
      {sub ? <Text style={st.rowSub} numberOfLines={2}>{sub}</Text> : null}
    </View>
  );
}

function SwitchRow({ title, sub, value, onChange, disabled, first }) {
  return (
    <View style={[st.row, !first && st.rowSep]}>
      <RowText title={title} sub={sub} dim={!value} />
      <Toggle value={value} onChange={onChange} disabled={disabled} />
    </View>
  );
}

function ValueRow({ title, sub, value, onPress, disabled, first }) {
  return (
    <TouchableOpacity
      style={[st.row, !first && st.rowSep, disabled && { opacity: 0.45 }]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.7}
    >
      <RowText title={title} sub={sub} />
      <Text style={st.value} numberOfLines={1}>{value}</Text>
      <Ionicons name="chevron-forward" size={13} color="rgba(10,10,10,0.3)" />
    </TouchableOpacity>
  );
}

function SegRow({ title, sub, options, value, onChange, first }) {
  return (
    <View style={[st.row, !first && st.rowSep]}>
      <RowText title={title} sub={sub} />
      <View style={st.seg}>
        {options.map((o) => {
          const on = o.key === value;
          return (
            <TouchableOpacity
              key={o.key}
              style={[st.segBtn, on && st.segBtnOn]}
              onPress={() => onChange(o.key)}
              activeOpacity={0.8}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
            >
              <Text style={[st.segTxt, on && st.segTxtOn]}>{o.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

// ─── Dome (dark) rows ─────────────────────────────────────────────────────────
// The switch of DN-NotifSettings: white track with a dark knob when on, a dark
// rimmed track with a grey knob when off.
function DomeToggle({ value, disabled }) {
  const t = useRef(new Animated.Value(value ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(t, { toValue: value ? 1 : 0, duration: 200, useNativeDriver: false }).start();
  }, [value, t]);
  return (
    <Animated.View
      style={[dsw.track, {
        backgroundColor: t.interpolate({ inputRange: [0, 1], outputRange: ['rgba(0,0,0,0.38)', '#FFFFFF'] }),
        borderColor: t.interpolate({ inputRange: [0, 1], outputRange: ['rgba(255,255,255,0.22)', '#FFFFFF'] }),
      }, disabled && { opacity: 0.55 }]}
    >
      <Animated.View
        style={[dsw.knob, {
          backgroundColor: Dome.muted,
          shadowOpacity: t.interpolate({ inputRange: [0, 1], outputRange: [0, 0.5] }),
          transform: [{ translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, 20] }) }],
        }]}
      >
        {/* On: the dark glass knob (165deg #2a2e39 → #14171d). */}
        <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: 13, overflow: 'hidden', opacity: t }]}>
          <LinearGradient colors={['#2A2E39', Dome.glassBottom]} {...G165} style={StyleSheet.absoluteFill} />
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

// The whole row is the switch: a bigger target, read as one control.
// The design shows a row's title alone (Push keeps its "On this phone"); the
// explanation is still read out as the accessibility hint.
function DomeSwitchRow({ title, sub, value, onChange, disabled, first, showSub = false }) {
  return (
    <>
      {!first ? <View style={dst.sep} /> : null}
      <TouchableOpacity
        style={dst.row}
        onPress={() => !disabled && onChange(!value)}
        activeOpacity={disabled ? 1 : 0.7}
        accessibilityRole="switch"
        accessibilityLabel={title}
        accessibilityHint={sub || undefined}
        accessibilityState={{ checked: value, disabled }}
      >
        <View style={dst.rowText}>
          <Text style={dst.rowTitle}>{title}</Text>
          {sub && showSub ? <Text style={dst.rowSub} numberOfLines={1}>{sub}</Text> : null}
        </View>
        <DomeToggle value={value} disabled={disabled} />
      </TouchableOpacity>
    </>
  );
}

function DomeValueRow({ title, sub, value, onPress, first }) {
  return (
    <>
      {!first ? <View style={dst.sep} /> : null}
      <TouchableOpacity
        style={[dst.row, { paddingRight: 16 }]}
        onPress={onPress}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${value}. Change`}
      >
        <View style={dst.rowText}>
          <Text style={dst.rowTitle}>{title}</Text>
          {sub ? <Text style={dst.rowSub} numberOfLines={2}>{sub}</Text> : null}
        </View>
        <View style={dst.valueWrap}>
          <Text style={dst.value} numberOfLines={1}>{value}</Text>
          <View style={dst.chev}>
            <ArrowUpRight size={12} />
          </View>
        </View>
      </TouchableOpacity>
    </>
  );
}

function pausedLabel(iso) {
  const until = new Date(iso);
  const now = new Date();
  const time = `${until.getHours()}:${String(until.getMinutes()).padStart(2, '0')}`;
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  return `Paused until ${sameDay(until, now) ? 'today' : sameDay(until, tomorrow) ? 'tomorrow' : until.toLocaleDateString()} ${time}`;
}

export default function NotificationSettingsScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const domeTop = useDomeTop();
  const [prefs, setPrefs] = useState(DEFAULT_PREFS);
  const [lessonReady, setLessonReady] = useState(true);
  const [coachName, setCoachName] = useState(route?.params?.coachName || null);
  const [isChild, setIsChild] = useState(false); // a parent follows this account

  useEffect(() => {
    let alive = true;
    getUser().then((u) => {
      if (!alive || !u) return;
      setPrefs({ ...DEFAULT_PREFS, ...(u.notification_prefs || {}) });
      setLessonReady(u.notify_lesson_ready ?? true);
      supabase.from('guardians').select('child_id', { count: 'exact', head: true }).eq('child_id', u.id)
        .then(({ count }) => { if (alive) setIsChild((count ?? 0) > 0); });
    }).catch(() => {});
    // The coach's name from the Stats cache — no round-trip.
    AsyncStorage.getItem('@cache_profile').then((profile) => {
      if (!alive) return;
      const p = profile && JSON.parse(profile);
      const coach = p?.myCoach?.name || p?.latinCoach?.name || p?.ballroomCoach?.name;
      if (coach) setCoachName((n) => n || coach);
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  function notSaved() {
    Alert.alert('Could not save', 'That setting was not changed. Check your connection and try again.');
  }

  // A light tick on every change; the pause, which silences everything, lands
  // a little heavier.
  function tick(style = 'selection') {
    const p = style === 'selection'
      ? Haptics.selectionAsync()
      : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    p.catch(() => {});
  }

  function setPref(key, value, haptic = 'selection') {
    tick(haptic);
    const before = prefs;
    // The phone's time zone travels with the settings, so quiet hours are
    // counted in the dancer's local time on the server.
    let tz = prefs.tz;
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz; } catch {}
    const next = { ...prefs, [key]: value, ...(tz ? { tz } : {}) };
    setPrefs(next);
    saveUserPreferences({ notification_prefs: next }).catch(() => { setPrefs(before); notSaved(); });
  }

  function setColumn(field, value, set, before) {
    tick();
    set(value);
    saveUserPreferences({ [field]: value }).catch(() => { set(before); notSaved(); });
  }

  // Attendance check-ins are how a group class's focus points reach you: you
  // confirm you were there, then you get them. Say so before switching off.
  function setAttendance(on) {
    if (on) { setPref('attendance', true); return; }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    Alert.alert(
      'Turn off attendance check-ins?',
      `After a group lesson, ${coachFirst || 'your coach'} asks whether you were there. Confirming is what sends you that lesson’s focus points — without this notification, you may miss them.`,
      [
        { text: 'Keep them on', style: 'cancel' },
        { text: 'Turn off', style: 'destructive', onPress: () => setPref('attendance', false) },
      ],
    );
  }

  function pick(title, options, key) {
    Alert.alert(title, undefined, [
      ...options.map((o) => ({ text: o.label, onPress: () => setPref(key, o.key) })),
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  const paused = prefs.paused_until && new Date(prefs.paused_until) > new Date();
  const coachFirst = firstName(coachName);
  const who = coachFirst || 'Your coach';
  // A coach's own notifications (student requests, sync reminders, reviews)
  // aren't switchable one by one: only how they reach the phone is.
  const isCoach = !!route?.params?.coach;
  // Dancers and coaches alike: the dark Dome look (a coach sees only Delivery).
  const dome = true;

  if (dome) {
    const routes = navigation.getState?.()?.routes || [];
    const from = routes[routes.length - 2]?.name;
    return (
      <View style={{ flex: 1, backgroundColor: Dome.bg }}>
        <DomeBackground />
        <SafeAreaView style={{ flex: 1, paddingTop: domeTop }} edges={['left', 'right']}>
          <View style={dst.topBar}>
            <TouchableOpacity
              onPress={() => navigation.goBack()}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`Back to ${from === 'Notifications' ? 'Notifications' : 'the previous screen'}`}
            >
              <Glass style={dst.backPill}>
                <ChevronBack />
                <Text style={dst.backTxt}>{from === 'Notifications' ? 'Notifications' : 'Back'}</Text>
              </Glass>
            </TouchableOpacity>
          </View>

          <ScrollView
            contentContainerStyle={{ paddingBottom: Math.max(insets.bottom + 26, 60) }}
            showsVerticalScrollIndicator={false}
          >
            <View style={dst.head}>
              <Text style={dst.h1} accessibilityRole="header">What reaches your phone</Text>
              <Text style={dst.lead}>Everything still lands in Notifications.</Text>
            </View>

            {/* Delivery first: how anything reaches the phone. */}
            <DomeCard tone="warm" style={[dst.card, { marginTop: 22 }]} contentStyle={dst.cardContent}>
              <DomeSwitchRow first showSub title="Push" sub="On this phone"
                value={prefs.push === 'on'} onChange={(v) => setPref('push', v ? 'on' : 'off')} />
              {isChild ? (
                <DomeValueRow title="Quiet hours" sub="At least 21:00 – 7:00 under 18"
                  value={prefs.quiet === 'off' ? '21:00 – 7:00' : labelOf(QUIET_HOURS, prefs.quiet)}
                  onPress={() => pick('Quiet hours', CHILD_QUIET, 'quiet')} />
              ) : (
                <DomeValueRow title="Quiet hours"
                  value={labelOf(QUIET_HOURS, prefs.quiet)}
                  onPress={() => pick('Quiet hours', QUIET_HOURS, 'quiet')} />
              )}
            </DomeCard>

            {!isCoach && (<>
            <SectionHead title="From your coach" count={coachName || undefined} style={dst.section} />
            <DomeCard tone="cool" style={dst.card} contentStyle={dst.cardContent}>
              <DomeSwitchRow first title="New focus points"
                sub={`When ${coachFirst || 'your coach'} validates a focus point from your lesson`}
                value={prefs.new_focus_point} onChange={(v) => setPref('new_focus_point', v)} />
              <DomeSwitchRow title="Lesson summary" sub="When your lesson is transcribed and ready to read"
                value={lessonReady} onChange={(v) => setColumn('notify_lesson_ready', v, setLessonReady, lessonReady)} />
              <DomeSwitchRow title="Comments"
                sub={`When ${coachFirst || 'your coach'} comments on one of your focus points`}
                value={prefs.coach_comments} onChange={(v) => setPref('coach_comments', v)} />
            </DomeCard>

            <SectionHead title="Lessons" style={dst.section} />
            <DomeCard tone="cool" style={dst.card} contentStyle={dst.cardContent}>
              <DomeSwitchRow first title="Attendance check-ins"
                sub={`When ${coachFirst || 'your coach'} asks whether you were at a group lesson`}
                value={prefs.attendance} onChange={setAttendance} />
            </DomeCard>

            <SectionHead title="Your training" style={dst.section} />
            <DomeCard tone="cool" style={dst.card} contentStyle={dst.cardContent}>
              {!isChild && (
                <DomeSwitchRow first title="Focus points mastered" sub="When one of your focus points is cleared"
                  value={prefs.milestones} onChange={(v) => setPref('milestones', v)} />
              )}
              <DomeSwitchRow first={isChild} title="Possible duplicates" sub="When two of your focus points may be the same"
                value={prefs.focus_reviews} onChange={(v) => setPref('focus_reviews', v)} />
            </DomeCard>
            </>)}

            <TouchableOpacity
              style={[dst.mute, paused && dst.muteOn]}
              onPress={() => setPref('paused_until', paused ? null : new Date(Date.now() + 24 * 3600 * 1000).toISOString(), 'impact')}
              activeOpacity={0.8}
              accessibilityRole="button"
            >
              <PauseIcon color={paused ? '#000000' : Dome.fg1} />
              <Text style={[dst.muteTxt, paused && { color: '#000000' }]}>
                {paused ? pausedLabel(prefs.paused_until) : 'Pause all for 24 hours'}
              </Text>
            </TouchableOpacity>

            <Text style={dst.note}>
              {isChild ? 'Under 18, nothing buzzes at night and nothing is sent to bring you back, like a focus point mastered. ' : ''}
              {isCoach
                ? 'Your students can always reach you with a request.'
                : `${who} and your partner can always reach you with a request — everything else is yours to switch off.`}
            </Text>
          </ScrollView>
        </SafeAreaView>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: PAGE }}>
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'left', 'right']}>
        {/* Just the way back and the page's name, as on Notifications. */}
        <View style={st.titleRow}>
          <TouchableOpacity
            style={st.back}
            onPress={() => navigation.goBack()}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Ionicons name="chevron-back" size={19} color={INK} />
          </TouchableOpacity>
          <Text style={st.title} numberOfLines={1}>Notification settings</Text>
        </View>
        <Text style={st.lead}>
          {isCoach
            ? 'Choose how notifications reach this phone. Your students can always reach you with a request.'
            : `${who} and your partner can always reach you with a request — everything else is yours to switch off.`}
        </Text>

        <ScrollView contentContainerStyle={st.scroll} showsVerticalScrollIndicator={false}>
          {!isCoach && (<>
          <Section title="From your coach" side={coachName} />
          <View style={st.card}>
            <SwitchRow first title="New focus points"
              sub={`When ${coachFirst || 'your coach'} validates a focus point from your lesson`}
              value={prefs.new_focus_point} onChange={(v) => setPref('new_focus_point', v)} />
            <SwitchRow title="Lesson summary ready" sub="When your lesson is transcribed and ready to read"
              value={lessonReady} onChange={(v) => setColumn('notify_lesson_ready', v, setLessonReady, lessonReady)} />
            <SwitchRow title="Comments"
              sub={`When ${coachFirst || 'your coach'} comments on one of your focus points`}
              value={prefs.coach_comments} onChange={(v) => setPref('coach_comments', v)} />
          </View>

          <Section title="Lessons" />
          <View style={st.card}>
            <SwitchRow first title="Attendance check-ins"
              sub={`When ${coachFirst || 'your coach'} asks whether you were at a group lesson`}
              value={prefs.attendance} onChange={setAttendance} />
          </View>

          <Section title="Your training" />
          <View style={st.card}>
            {!isChild && (
              <SwitchRow first title="Focus points mastered" sub="When one of your focus points is cleared"
                value={prefs.milestones} onChange={(v) => setPref('milestones', v)} />
            )}
            <SwitchRow first={isChild} title="Possible duplicates" sub="When two of your focus points may be the same"
              value={prefs.focus_reviews} onChange={(v) => setPref('focus_reviews', v)} />
          </View>
          </>)}

          <Section title="Delivery" />
          <View style={st.card}>
            <SegRow first title="Push" sub="On this phone"
              options={[{ key: 'on', label: 'ON' }, { key: 'off', label: 'OFF' }]}
              value={prefs.push} onChange={(v) => setPref('push', v)} />
            {isChild ? (
              <ValueRow title="Quiet hours" sub="At least 21:00 – 7:00 under 18"
                value={prefs.quiet === 'off' ? '21:00 – 7:00' : labelOf(QUIET_HOURS, prefs.quiet)}
                onPress={() => pick('Quiet hours', CHILD_QUIET, 'quiet')} />
            ) : (
              <ValueRow title="Quiet hours" sub="Nothing buzzes between these times"
                value={labelOf(QUIET_HOURS, prefs.quiet)}
                onPress={() => pick('Quiet hours', QUIET_HOURS, 'quiet')} />
            )}
          </View>
          <Text style={st.note}>
            {isChild ? 'Under 18, nothing buzzes at night and nothing is sent to bring you back, like a focus point mastered. ' : ''}
            Everything still lands in Notifications — these settings only decide what reaches your phone.
          </Text>
        </ScrollView>

        <View style={[st.foot, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <LinearGradient
            colors={['rgba(242,240,235,0)', PAGE]}
            locations={[0, 0.34]}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          <TouchableOpacity
            style={[st.mute, paused && st.muteOn]}
            onPress={() => setPref('paused_until', paused ? null : new Date(Date.now() + 24 * 3600 * 1000).toISOString(), 'impact')}
            activeOpacity={0.85}
          >
            <Ionicons name="notifications-off-outline" size={16} color={paused ? '#FFFFFF' : INK} />
            <Text style={[st.muteTxt, paused && { color: '#FFFFFF' }]}>
              {paused ? pausedLabel(prefs.paused_until) : 'Pause all for 24 hours'}
            </Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </View>
  );
}

const sw = StyleSheet.create({
  track: { width: 46, height: 28, borderRadius: 14, padding: 3 },
  knob: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#FFFFFF', shadowColor: INK, shadowOpacity: 0.28, shadowOffset: { width: 0, height: 1 }, shadowRadius: 3, elevation: 2 },
});

const st = StyleSheet.create({
  // Same height and place as the tab headers' first row.
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingTop: 6, paddingHorizontal: SIDE },
  back: { width: 36, height: 36, borderRadius: 11, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', shadowColor: INK, shadowOpacity: 0.07, shadowOffset: { width: 0, height: 1 }, shadowRadius: 2, elevation: 1 },
  title: { flex: 1, fontFamily: Fonts.bold, fontSize: 24, letterSpacing: -0.84, lineHeight: 28, color: INK },
  lead: { fontFamily: Fonts.regular, fontSize: 12.5, lineHeight: 18, color: INK_55, paddingTop: 12, paddingHorizontal: SIDE, maxWidth: 320 },
  scroll: { paddingHorizontal: SIDE, paddingTop: 4, paddingBottom: 14 },
  section: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, paddingTop: 18, paddingBottom: 8, paddingHorizontal: 2 },
  sectionTitle: { fontFamily: Fonts.semiBold, fontSize: 9.5, letterSpacing: 1.6, textTransform: 'uppercase', color: INK_45 },
  sectionSide: { fontFamily: Fonts.regular, fontSize: 11, letterSpacing: 0.44, color: INK_42, flexShrink: 1 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: HAIR, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 13, paddingHorizontal: 15 },
  rowSep: { borderTopWidth: 1, borderTopColor: HAIR },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { fontFamily: Fonts.semiBold, fontSize: 14.5, letterSpacing: -0.22, lineHeight: 19, color: INK },
  rowSub: { fontFamily: Fonts.regular, fontSize: 11.5, lineHeight: 15.5, color: INK_55 },
  value: { fontFamily: Fonts.semiBold, fontSize: 13, color: GOLD_INK, flexShrink: 0 },
  seg: { flexDirection: 'row', gap: 3, backgroundColor: '#F4F2EC', borderRadius: 999, padding: 3 },
  segBtn: { borderRadius: 999, paddingVertical: 6, paddingHorizontal: 11 },
  segBtnOn: { backgroundColor: INK },
  segTxt: { fontFamily: Fonts.bold, fontSize: 10.5, letterSpacing: 0.63, color: INK_50 },
  segTxtOn: { color: '#FFFFFF' },
  note: { paddingTop: 12, paddingHorizontal: 4, fontFamily: Fonts.regular, fontSize: 11.5, lineHeight: 17, color: INK_50 },
  foot: { paddingHorizontal: SIDE, paddingTop: 10 },
  mute: { height: 52, borderRadius: 999, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: 'rgba(10,10,10,0.12)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  muteOn: { backgroundColor: INK, borderColor: INK },
  muteTxt: { fontFamily: Fonts.semiBold, fontSize: 14.5, letterSpacing: -0.15, color: INK },
});

// Dome (DN-NotifSettings).
const dsw = StyleSheet.create({
  track: { width: 52, height: 32, borderRadius: 16, padding: 2, borderWidth: 1, justifyContent: 'center' },
  knob: { width: 26, height: 26, borderRadius: 13, shadowColor: '#000', shadowOpacity: 0.5, shadowOffset: { width: 0, height: 1 }, shadowRadius: 3, elevation: 2 },
});

const dst = StyleSheet.create({
  topBar: { height: 44, paddingHorizontal: Dome.side, flexDirection: 'row', alignItems: 'center' },
  backPill: { height: 44, paddingLeft: 10, paddingRight: 16, flexDirection: 'row', alignItems: 'center', gap: 6 },
  backTxt: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1 },
  head: { paddingTop: 26, paddingHorizontal: Dome.textSide },
  h1: { fontFamily: Fonts.medium, fontSize: 29, lineHeight: 34, letterSpacing: -0.3, color: Dome.fg1 },
  lead: { marginTop: 8, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2 },
  // The design's h2 is 17px at line-height normal (21.4) against the kit's 22.
  section: { paddingTop: 26, paddingBottom: 9.4, alignItems: 'baseline' },
  card: { marginHorizontal: Dome.side },
  cardContent: { paddingVertical: 4 }, // 3pt + the card's 1pt rim (CSS border adds to the box)
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, minHeight: 58, paddingVertical: 13, paddingLeft: 22, paddingRight: 18 },
  sep: { height: 1, marginLeft: 22, backgroundColor: Dome.hairline },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  rowSub: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  valueWrap: { flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 0 },
  value: { fontFamily: Fonts.regular, fontSize: 16, color: Dome.link, fontVariant: ['tabular-nums'] },
  chev: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
  mute: {
    marginTop: 26,
    marginHorizontal: Dome.side,
    height: 56,
    borderRadius: 28,
    backgroundColor: Dome.ghostFill,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.42)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 20,
  },
  muteOn: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  muteTxt: { fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1, flexShrink: 1 },
  note: { paddingTop: 14, paddingHorizontal: Dome.textSide, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 19, color: Dome.fg2 },
});
