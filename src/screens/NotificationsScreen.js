import React, { useEffect, useState, useRef } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, Animated, PanResponder, Modal, TouchableOpacity } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Fonts } from '../theme';
import { getNotifications, markAllNotificationsRead, markNotificationRead, deleteNotification } from '../storage/notificationsStorage';
import { supabase } from '../services/supabase/client';
import { readCachedRole } from '../services/auth/role';
import { locallyRespondedAttendance } from '../storage/attendanceState';
import { respondToAttendance } from '../storage/storage';
import { Pulse, Bone } from '../components/GroupSwitchSkeleton';
import NotificationDetailSheet from '../components/NotificationDetailSheet';
import PullLogo, { usePullRefresh } from '../components/PullLogo';
import { showAgeReviewPopup } from '../utils/studentLock';
import { Dome, DomeType } from '../theme/dome';
import Svg, { Path, Circle, Rect } from 'react-native-svg';
import { DomeBackground, DomeCard, Glass, GlassIconButton, SectionHead, useDomeTop } from '../components/dome';
import { SlidersIcon, BellIcon } from '../components/dome/icons';

// Stroke glyphs drawn in DN-Notifications (24-unit box, 1.9 stroke).
function Glyph({ size = 19, color = Dome.fg1, width = 1.9, children }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round">
      {children}
    </Svg>
  );
}
const DOME_GLYPHS = {
  people: () => <><Circle cx="9" cy="8.5" r="3.2" /><Path d="M3 19c.6-3.1 3-4.9 6-4.9s5.4 1.8 6 4.9M16 5.6a3.1 3.1 0 0 1 0 5.8M18 14.6c1.6.8 2.7 2.3 3 4.4" /></>,
  target: () => <><Circle cx="12" cy="12" r="8" /><Circle cx="12" cy="12" r="3" /></>,
  check: () => <Path d="M5 12.5l4.5 4.5L19 7.5" />,
  copy: () => <><Rect x="8" y="8" width="11.5" height="11.5" rx="2.5" /><Path d="M16 5.5A1.5 1.5 0 0 0 14.5 4h-8A2.5 2.5 0 0 0 4 6.5v8A1.5 1.5 0 0 0 5.5 16" /></>,
  bars: () => <Path d="M5 19V11M12 19V5M19 19v-6" />,
  doc: () => <><Path d="M6.5 3.5h8l4 4v11a2 2 0 0 1-2 2h-10a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z" /><Path d="M14.5 3.5v4h4M8.5 12.5h7M8.5 16.5h5" /></>,
  trophy: () => <Path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4" />,
};
// Which drawn glyph a type takes in the dark list (others keep their Ionicon).
const DOME_GLYPH_OF = {
  attendance_check: 'people',
  group_class_attendance: 'people',
  focus_point_added: 'target',
  focus_points_added: 'target',
  focus_reconcile_needed: 'copy',
  merge_request_student: 'copy',
  merge_request: 'copy',
  transcript_ready: 'doc',
  competition_marks_saved: 'doc',
  competition_debrief_due: 'trophy',
  competition_added_by_partner: 'people',
  competition_added_by_coach: 'trophy',
  competition_plan_set: 'trophy',
  coach_request_accepted: 'check',
  age_check_adult_confirmed: 'check',
};
const ChevronBack = () => <Glyph size={18} width={2.2}><Path d="M15 5l-7 7 7 7" /></Glyph>;
const MarkAllIcon = () => <Glyph size={20}><Path d="M2.5 12.5l4.5 4.5L16 7.5M12.5 16l1 1L22 7.5" /></Glyph>;

// ─── Notifications (docs/design/notifications-list.html) ──────────────────────
// The coach's stack registers this same screen and keeps this light look; the
// dancer's gets the dark Dome redesign (DN-Notifications, DX-Empty-Notifs).
const PAGE = '#F2F0EB';
const INK = '#0A0A0A';
const INK_72 = 'rgba(10,10,10,0.72)';
const INK_65 = 'rgba(10,10,10,0.65)';
const INK_60 = 'rgba(10,10,10,0.6)';
const INK_55 = 'rgba(10,10,10,0.55)';
const INK_50 = 'rgba(10,10,10,0.5)';
const INK_45 = 'rgba(10,10,10,0.45)';
const INK_34 = 'rgba(10,10,10,0.34)';
const LINE = 'rgba(10,10,10,0.12)';
const HAIR = 'rgba(10,10,10,0.07)';
const GOLD = '#E8B530';
const GOLD_100 = '#FCEFC9';
const GOLD_INK = '#8A6414';
const TILE = '#F4F2EC';
const SIDE = 20;

const ATTENDANCE_TYPES = new Set(['attendance_check', 'group_class_attendance']);
const ACTIONABLE_TYPES = new Set(['attendance_check', 'group_class_attendance', 'merge_request_student']);
// Coach-facing "action needed" notification types: tapping any of these
// routes straight to the ActionNeeded screen (where the coach can validate
// focus points or resolve merge requests).
const COACH_ACTION_TYPES = new Set([
  'focus_points_added',
  'focus_point_added',
  'focus_reconcile_needed',
  'merge_request',
]);
// Read-only notif types — tapping opens an info popup instead of navigating.
const POPUP_READONLY_TYPES = new Set([
  'coach_request_accepted',
  'coach_request_declined',
  'focus_point_rejected',
]);

// Which tab a type belongs to ('coach' | 'class' | other → All only), its
// glyph, and the call to action it offers.
const TYPE_META = {
  transcript_ready:        { group: 'coach', icon: 'document-text-outline', cta: 'Read the summary' },
  focus_point_added:       { group: 'coach', icon: 'locate-outline', cta: 'See your focus points', coachCta: 'Review' },
  focus_points_added:      { group: 'coach', icon: 'locate-outline', cta: 'Review' },
  focus_point_rejected:    { group: 'coach', icon: 'close-circle-outline' },
  focus_reconcile_needed:  { group: 'coach', icon: 'swap-horizontal-outline', cta: 'Pick which to keep' },
  merge_request:           { group: 'coach', icon: 'git-merge-outline', cta: 'Review' },
  merge_request_student:   { group: 'coach', icon: 'git-merge-outline', cta: 'Review' },
  coach_reply:             { group: 'coach', icon: 'chatbubble-ellipses-outline', cta: 'Read the answer' },
  coach_request_received:  { group: 'coach', icon: 'person-add-outline', cta: 'Review' },
  coach_request_accepted:  { group: 'coach', icon: 'checkmark-circle-outline' },
  coach_request_declined:  { group: 'coach', icon: 'close-circle-outline' },
  couple_coach_request:    { group: 'coach', icon: 'people-outline' },
  couple_coach_accepted:   { group: 'coach', icon: 'people-outline' },
  attendance_check:        { group: 'class', icon: 'time-outline', cta: 'Confirm attendance' },
  group_class_attendance:  { group: 'class', icon: 'time-outline', cta: 'Confirm attendance' },
  sync_reminder:           { group: 'class', icon: 'cloud-upload-outline', cta: 'Import audio' },
  couple_request_received: { group: 'other', icon: 'people-outline' },
  couple_request_accepted: { group: 'other', icon: 'people-outline' },
  couple_paired:           { group: 'other', icon: 'heart-outline' },
  child_phone_linked:      { group: 'other', icon: 'phone-portrait-outline', cta: 'See their phone' },
  age_check_required:      { group: 'coach', icon: 'lock-closed-outline' },
  age_check_adult_confirmed: { group: 'coach', icon: 'checkmark-circle-outline' },
  age_review_requested:    { group: 'coach', icon: 'person-circle-outline', cta: 'Review' },
  age_check_unlocked:      { group: 'coach', icon: 'lock-open-outline' },
  age_review_declined:     { group: 'coach', icon: 'lock-closed-outline' },
  // Competitions (CP-S-Notifications). Lot 1 is design only: nothing sends
  // these yet. A coach's "added for you" waits on the dancer: its "Review" is
  // a gold pill, as drawn.
  competition_added_by_coach:   { group: 'coach', icon: 'trophy-outline', cta: 'Review', pill: true },
  competition_plan_set:         { group: 'coach', icon: 'trophy-outline' },
  competition_added_by_partner: { group: 'other', icon: 'people-outline' },
  competition_debrief_due:      { group: 'other', icon: 'trophy-outline' },
  competition_marks_saved:      { group: 'other', icon: 'document-text-outline' },
};
const DEFAULT_META = { group: 'other', icon: 'notifications-outline' };

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function daysAgo(iso) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const d = new Date(iso);
  return Math.round((today - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
}

// Today → "2h" / "5m"; this week → "Wed"; before → "1 Sep".
function formatTime(dateStr) {
  if (!dateStr) return '';
  const t = new Date(dateStr).getTime();
  if (Number.isNaN(t)) return '';
  const ago = daysAgo(dateStr);
  if (ago === 0) {
    const mins = Math.floor((Date.now() - t) / 60000);
    if (mins < 1) return 'now';
    if (mins < 60) return `${mins}m`;
    return `${Math.floor(mins / 60)}h`;
  }
  const d = new Date(dateStr);
  if (ago < 7) return WEEKDAY_SHORT[d.getDay()];
  return `${d.getDate()} ${MONTH_SHORT[d.getMonth()]}`;
}

function groupOf(dateStr) {
  const ago = daysAgo(dateStr);
  return ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : 'Earlier';
}

const firstName = (name) => (name || '').trim().split(/\s+/)[0] || '';
const initialsOf = (name) => (name || '').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

// Dancer or coach? Only the coach's stack has 'CoachMainTabs'. Known on the
// first frame, so the screen never flashes the wrong look (the role read in
// the screen is async).
export function isCoachStack(navigation) {
  const names = navigation?.getState?.()?.routeNames || [];
  return names.includes('CoachMainTabs');
}

// ─── Swipe to delete ──────────────────────────────────────────────────────────

const DELETE_ZONE_WIDTH = 80;
const SNAP_THRESHOLD = 44;

function SwipeToDelete({ id, onDelete, onSwipeStart, onSwipeEnd, children, dome }) {
  const translateX = useRef(new Animated.Value(0)).current;
  const isOpen = useRef(false);
  // isOpen mirrored in state: render reads this (a ref read in render went
  // stale — the row stayed untappable after closing, or tappable while open).
  const [open, setOpenState] = useState(false);
  const setOpen = (v) => { isOpen.current = v; setOpenState(v); };
  // Only render delete zone after swipe starts — prevents it showing on long press
  const [swipeStarted, setSwipeStarted] = useState(false);

  const deleteOpacity = translateX.interpolate({
    inputRange: [-DELETE_ZONE_WIDTH, -SNAP_THRESHOLD * 0.4, 0],
    outputRange: [1, 0.4, 0],
    extrapolate: 'clamp',
  });

  const iconScale = translateX.interpolate({
    inputRange: [-DELETE_ZONE_WIDTH, -SNAP_THRESHOLD, 0],
    outputRange: [1, 0.7, 0.5],
    extrapolate: 'clamp',
  });

  function slideOut() {
    setOpen(false);
    onSwipeEnd?.();
    Animated.timing(translateX, { toValue: -500, duration: 240, useNativeDriver: true })
      .start(() => onDelete(id));
  }

  function snapOpen() {
    setOpen(true);
    onSwipeEnd?.();
    Animated.spring(translateX, { toValue: -DELETE_ZONE_WIDTH, useNativeDriver: true, tension: 90, friction: 10 }).start();
  }

  function snapClose() {
    setOpen(false);
    onSwipeEnd?.();
    Animated.spring(translateX, { toValue: 0, useNativeDriver: true, tension: 90, friction: 12 }).start();
  }

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy }) =>
        Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 8,
      onPanResponderGrant: () => {
        setSwipeStarted(true);
        onSwipeStart?.();
      },
      onPanResponderMove: (_, { dx }) => {
        const base = isOpen.current ? -DELETE_ZONE_WIDTH : 0;
        translateX.setValue(Math.min(8, Math.max(base + dx, -DELETE_ZONE_WIDTH * 2)));
      },
      onPanResponderRelease: (_, { dx, vx }) => {
        const base = isOpen.current ? -DELETE_ZONE_WIDTH : 0;
        const finalX = base + dx;
        if (vx < -1.0 || finalX < -DELETE_ZONE_WIDTH * 1.4) {
          slideOut();
        } else if (isOpen.current && finalX > -DELETE_ZONE_WIDTH * 0.4) {
          snapClose();
        } else if (finalX < -SNAP_THRESHOLD) {
          snapOpen();
        } else {
          snapClose();
        }
      },
      onPanResponderTerminate: () => {
        onSwipeEnd?.();
        if (isOpen.current) snapOpen(); else snapClose();
      },
    })
  ).current;

  return (
    <View style={swipeStyles.row}>
      {swipeStarted && (
        <Animated.View style={[swipeStyles.deleteZone, dome && { backgroundColor: Dome.danger }, { opacity: deleteOpacity }]}>
          <Pressable onPress={slideOut} style={swipeStyles.deleteBtn} hitSlop={12}>
            <Animated.View style={{ transform: [{ scale: iconScale }] }}>
              <Ionicons name="trash-outline" size={22} color="#fff" />
            </Animated.View>
          </Pressable>
        </Animated.View>
      )}
      <Animated.View
        style={{
          transform: [{ translateX }],
          // Dome: see-through on the card at rest, solid only while it slides.
          backgroundColor: dome ? (swipeStarted ? Dome.cardMid : 'transparent') : '#FFFFFF',
        }}
        // Open: the row's own tap is off (box-only), but it still takes the
        // swipe that closes it.
        pointerEvents={open ? 'box-only' : 'auto'}
        {...panResponder.panHandlers}
      >
        {children}
      </Animated.View>
    </View>
  );
}

const swipeStyles = StyleSheet.create({
  row: { position: 'relative' },
  deleteZone: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: DELETE_ZONE_WIDTH,
    backgroundColor: '#FF3B30',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteBtn: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
});

// ─── Screen ───────────────────────────────────────────────────────────────────

// `route.params.preview` (DEV only, src/dev/DevCompetitions): { notifications }
// handed in instead of fetched — nothing is loaded or marked read.
export default function NotificationsScreen({ navigation, route }) {
  const preview = __DEV__ ? (route?.params?.preview || null) : null;
  const insets = useSafeAreaInsets();
  const domeTop = useDomeTop();
  // Dancers and coaches alike: the dark Dome look.
  const [dome] = useState(true);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [respondedAttendances, setRespondedAttendances] = useState(new Map());
  const [pendingClassInputIds, setPendingClassInputIds] = useState(new Set());
  // "Focus point to review" (merge_request_student) asks for an answer only
  // while its duplicate still waits on the dancer; decided or gone, it's news.
  const [pendingMergeIds, setPendingMergeIds] = useState(new Set());
  const [scrollEnabled, setScrollEnabled] = useState(true);
  const [activeNotif, setActiveNotif] = useState(null);
  // What was unread when the screen opened: it keeps its dot (the rows are
  // marked read in the background) until "Mark all read".
  const [unreadIds, setUnreadIds] = useState(new Set());
  const [filter, setFilter] = useState('all'); // 'all' | 'coach' | 'class'
  // Who's reading: the second tab is "From <coach>" for a dancer, "Students"
  // for a coach (who also has no settings button).
  const [isCoach, setIsCoach] = useState(false);
  const [coachName, setCoachName] = useState(null);
  // A 2-style dancer with a different coach per style: the tab can't name one.
  const [manyCoaches, setManyCoaches] = useState(false);

  const scrollRef = useRef(null);
  const notificationsRef = useRef([]);
  notificationsRef.current = notifications;
  const pull = usePullRefresh({
    refreshing,
    onRefresh: () => handleRefresh(),
    scrollToTop: () => scrollRef.current?.scrollTo({ y: 0, animated: true }),
  });

  async function refreshCoachPending() {
    // For coach-action notifs (focus_point_added etc.), find which linked
    // class_inputs still have unresolved pending_coach FPs. Resolved notifs
    // fall back to normal read/unread fading.
    const { data } = await supabase
      .from('focus_points')
      .select('source_class_input_id')
      .eq('status', 'pending_coach')
      .eq('is_deleted', false);
    setPendingClassInputIds(new Set((data ?? []).map(r => r.source_class_input_id).filter(Boolean)));
  }

  async function refreshMergePending(list) {
    const ids = [...new Set((list || []).filter((n) => n.type === 'merge_request_student')
      .map((n) => n.data?.merge_request_id).filter(Boolean))];
    if (!ids.length) { setPendingMergeIds(new Set()); return; }
    const { data } = await supabase.from('merge_requests').select('id, status').in('id', ids);
    setPendingMergeIds(new Set((data ?? []).filter((r) => r.status === 'pending_student').map((r) => r.id)));
  }

  function handleDelete(id) {
    setNotifications(prev => prev.filter(n => n.id !== id));
    deleteNotification(id);
  }

  function getPriorAttendance(classInputId) {
    if (!classInputId) return undefined;
    if (locallyRespondedAttendance.has(classInputId)) {
      return locallyRespondedAttendance.get(classInputId);
    }
    if (respondedAttendances.has(classInputId)) {
      return respondedAttendances.get(classInputId);
    }
    return undefined;
  }

  async function handleAttendanceChange(classInputId, attended) {
    const response = attended ? 'yes' : 'no';
    await respondToAttendance(classInputId, response);
    locallyRespondedAttendance.set(classInputId, attended);
    setRespondedAttendances(prev => {
      const next = new Map(prev);
      next.set(classInputId, attended);
      return next;
    });
  }

  // A tapped notification has been read — except a coach's "to validate",
  // which stays unread until the focus points are reviewed.
  function markRead(notif) {
    const coachToValidate = COACH_ACTION_TYPES.has(notif.type)
      && !(notif.type === 'focus_point_added' && !notif.data?.student_id);
    if (coachToValidate || notif.read === true) return;
    notif.read = true;
    markNotificationRead(notif.id);
    setUnreadIds((prev) => {
      if (!prev.has(notif.id)) return prev;
      const next = new Set(prev);
      next.delete(notif.id);
      return next;
    });
  }

  function handleNotificationPress(notif) {
    if (!preview) markRead(notif);
    if (notif.type?.startsWith('competition_')) {
      const id = notif.data?.competition_id;
      if (notif.type === 'competition_added_by_coach') navigation.navigate('CompetitionConfirm', { id });
      else if (notif.type === 'competition_plan_set' || notif.type === 'competition_added_by_partner') navigation.navigate('CompetitionDetail', { id });
      else if (notif.type === 'competition_debrief_due') navigation.navigate('CompetitionDebriefHub', { id });
      else if (notif.type === 'competition_marks_saved') navigation.navigate('CompetitionMarks', { id });
      return;
    }
    if (notif.type === 'attendance_check' || notif.type === 'group_class_attendance') {
      if (!notif.data) return;
      const prior = getPriorAttendance(notif.data.class_input_id);
      if (typeof prior === 'boolean') {
        // Already responded — open the edit popup instead of re-routing.
        setActiveNotif(notif);
        return;
      }
      navigation.navigate('AttendanceConfirm', {
        classInputId: notif.data.class_input_id,
        coachName: notif.data.coach_name,
        classDate: notif.data.lesson_date ?? notif.data.class_date,
      });
    } else if (notif.type === 'transcript_ready' && !isCoach && notif.data?.class_input_id) {
      // "Read the summary" — straight to the lesson.
      navigation.navigate('ClassDetail', { inputId: notif.data.class_input_id });
    } else if (POPUP_READONLY_TYPES.has(notif.type)) {
      setActiveNotif(notif);
    } else if (COACH_ACTION_TYPES.has(notif.type)) {
      // The same type ('focus_point_added' singular) is reused by two
      // unrelated triggers: a coach-side one (data has student_id) and a
      // student-side one fired when the coach validates a focus point
      // (data has focus_point_id). Route by payload, not just by type.
      const isStudentSide = !!notif.data?.focus_point_id && !notif.data?.student_id;
      if (isStudentSide) {
        // Pushed on top, so Back returns to the notifications.
        navigation.navigate('AllFocusPoints');
      } else {
        navigation.navigate('ActionNeeded');
      }
    } else if (notif.type === 'coach_reply') {
      navigation.navigate('ChildQuestions', { openId: notif.data?.message_id ?? null });
    } else if (notif.type === 'merge_request_student') {
      // "Same idea?": the dancer decides the duplicate their coach didn't.
      if (notif.data?.merge_request_id) {
        navigation.navigate('MergeDecision', { mergeRequestId: notif.data.merge_request_id });
      } else {
        navigation.navigate('AllFocusPoints');
      }
    } else if (notif.type === 'age_review_requested' && notif.data?.student_id) {
      // The coach answers right here; the student unlocks on their phone.
      showAgeReviewPopup({ id: notif.data.student_id, name: notif.data.student_name });
    } else if (notif.type === 'child_phone_linked') {
      // A parent's account: the phone is managed from Stats ▸ Settings.
      navigation.navigate('MainTabs', { screen: 'PROFILE', params: { tab: 'settings' } });
    } else if (notif.type === 'coach_request_received') {
      // CoachHomeScreen is the STUDENTS tab inside CoachMainTabs and surfaces
      // pending requests at the top of the list with accept/reject buttons.
      navigation.navigate('CoachMainTabs', { screen: 'STUDENTS' });
    } else if (notif.type === 'sync_reminder') {
      // Coach-only nudge to import unsynced DJI audio → the same full-screen
      // reminder the push opens (it names the waiting classes and leads into
      // the mic import), rather than the bare upload screen. Requested lazily
      // so the student build never pulls the coach-only module in.
      require('../services/syncReminder').requestReminderOpen();
    } else {
      // Fallback for any unknown type — at least show the content rather than no-op.
      setActiveNotif(notif);
    }
  }

  async function refreshResponded() {
    const { data: { session } } = await supabase.auth.getSession();
    const userId = session?.user?.id;
    if (!userId) return;
    const { data } = await supabase
      .from('attendance_responses')
      .select('class_input_id, attended')
      .eq('student_id', userId);
    const map = new Map();
    for (const r of (data ?? [])) map.set(r.class_input_id, r.attended);
    setRespondedAttendances(map);
  }

  async function load({ first = false } = {}) {
    const { data: { session } } = await supabase.auth.getSession();
    const userId = session?.user?.id ?? null;
    const [data, responsesRes] = await Promise.all([
      getNotifications(),
      userId
        ? supabase.from('attendance_responses').select('class_input_id, attended').eq('student_id', userId)
        : Promise.resolve({ data: [] }),
    ]);
    if (first) setUnreadIds(new Set(data.filter(n => !n.read).map(n => n.id)));
    else setUnreadIds((prev) => new Set([...prev, ...data.filter(n => !n.read).map(n => n.id)]));
    setNotifications(data);
    refreshMergePending(data).catch(() => {});
    const map = new Map();
    for (const r of (responsesRes.data ?? [])) map.set(r.class_input_id, r.attended);
    setRespondedAttendances(map);
    await refreshCoachPending();
  }

  async function handleRefresh() {
    setRefreshing(true);
    try { await load(); } catch {}
    setRefreshing(false);
  }

  useEffect(() => {
    if (preview) {
      const list = preview.notifications || [];
      setNotifications(list);
      setUnreadIds(new Set(list.filter((n) => !n.read).map((n) => n.id)));
      setLoading(false);
      return;
    }
    (async () => {
      try { await load({ first: true }); } catch {}
      setLoading(false);
      setTimeout(() => markAllNotificationsRead(), 2000);
    })();
    // Who's reading: a coach, or a dancer (and their coach's name).
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      const role = await readCachedRole(session).catch(() => null);
      if (role === 'coach') { setIsCoach(true); return; }
      AsyncStorage.getItem('@cache_profile').then((profile) => {
        const p = profile && JSON.parse(profile);
        const names = [...new Set([p?.myCoach?.name, p?.latinCoach?.name, p?.ballroomCoach?.name]
          .map((n) => (n || '').trim()).filter(Boolean))];
        if (names.length === 1) setCoachName(names[0]);
        else if (names.length > 1) setManyCoaches(true);
      }).catch(() => {});
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const unsub = navigation.addListener('focus', () => {
      if (preview) return;
      refreshResponded();
      refreshCoachPending();
      refreshMergePending(notificationsRef.current).catch(() => {});
    });
    return unsub;
  }, [navigation]);

  function markAllRead() {
    setUnreadIds(new Set());
    markAllNotificationsRead();
  }

  const unreadCount = notifications.filter(n => unreadIds.has(n.id)).length;
  const coachFirst = firstName(coachName);
  const tabs = [
    ['all', 'All'],
    ['coach', isCoach ? 'Students' : manyCoaches ? 'From coaches' : coachFirst ? `From ${coachFirst}` : 'From coach'],
    ['class', 'Lessons'],
  ];
  const shown = notifications.filter((n) => filter === 'all' || (TYPE_META[n.type] || DEFAULT_META).group === filter);
  const groups = [];
  for (const n of shown) {
    const g = groupOf(n.created_at);
    if (!groups.length || groups[groups.length - 1].title !== g) groups.push({ title: g, items: [] });
    groups[groups.length - 1].items.push(n);
  }

  function describe(notif) {
    const meta = TYPE_META[notif.type] || DEFAULT_META;
    const alreadyResponded =
      ATTENDANCE_TYPES.has(notif.type) && (
        respondedAttendances.has(notif.data?.class_input_id) ||
        locallyRespondedAttendance.has(notif.data?.class_input_id)
      );
    const mergeDecided = notif.type === 'merge_request_student'
      && !pendingMergeIds.has(notif.data?.merge_request_id);
    const isActionable = ACTIONABLE_TYPES.has(notif.type) && !alreadyResponded && !mergeDecided;
    // Coach-action notifs stay "unread" until the coach actually resolves the
    // action; once the linked class has no more pending_coach FPs, they fade.
    // (A dancer's "New focus point ready" shares the type but is just news.)
    const isStudentSideFocus = notif.type === 'focus_point_added' && !notif.data?.student_id;
    const linkedClassInputId = notif.data?.class_input_id;
    const stillHasPending =
      COACH_ACTION_TYPES.has(notif.type) && !isStudentSideFocus &&
      (!linkedClassInputId || pendingClassInputIds.has(linkedClassInputId));
    // A duplicate to decide keeps its gold "Review" until decided, but once opened
    // it reads as read (no dot) — attendance still to answer keeps its dot.
    const wantsDot = isActionable && !(notif.type === 'merge_request_student' && notif.read === true);
    const lookUnread = unreadIds.has(notif.id) || stillHasPending || wantsDot;
    const cta = isActionable || lookUnread || notif.type === 'transcript_ready' || isStudentSideFocus
      ? (isCoach && meta.coachCta) || meta.cta
      : null;
    // A lesson's own news carries the coach's initial, like a message from them.
    const fromCoach = !isCoach && coachFirst && (notif.type === 'transcript_ready' || isStudentSideFocus);
    return { meta, isActionable, wantsDot, lookUnread, cta, fromCoach };
  }

  // Attendance still to answer can't be swiped away; the rest can.
  function withSwipe(notif, isActionable, row) {
    return isActionable ? (
      <View key={notif.id}>{row}</View>
    ) : (
      <SwipeToDelete
        key={notif.id}
        id={notif.id}
        onDelete={handleDelete}
        onSwipeStart={() => setScrollEnabled(false)}
        onSwipeEnd={() => setScrollEnabled(true)}
        dome={dome}
      >
        {row}
      </SwipeToDelete>
    );
  }

  function renderRow(notif, index) {
    const { meta, isActionable, wantsDot, lookUnread, cta, fromCoach } = describe(notif);

    const row = (
      <Pressable
        style={({ pressed }) => [st.row, index > 0 && st.rowSep, pressed && { backgroundColor: '#FBFAF7' }]}
        onPress={() => handleNotificationPress(notif)}
      >
        {fromCoach ? (
          <LinearGradient colors={['#F6D27A', GOLD]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={st.avatar}>
            <Text style={st.avatarTxt}>{coachFirst.charAt(0).toUpperCase()}</Text>
          </LinearGradient>
        ) : (
          <View style={[st.icon, isActionable && st.iconWarm]}>
            <Ionicons
              name={meta.icon}
              size={17}
              color={isActionable ? GOLD_INK : lookUnread ? INK : INK_50}
            />
          </View>
        )}
        <View style={st.body}>
          <View style={st.headline}>
            <Text style={[st.title, !lookUnread && st.titleRead]} numberOfLines={2}>{notif.title}</Text>
            <Text style={st.time}>{formatTime(notif.created_at)}</Text>
          </View>
          {!!notif.body && <Text style={st.text} numberOfLines={2}>{notif.body}</Text>}
          {cta ? <Text style={st.cta}>{cta} →</Text> : null}
        </View>
        <View style={[st.dot, !(unreadIds.has(notif.id) || wantsDot) && { backgroundColor: 'transparent' }]} />
      </Pressable>
    );

    return withSwipe(notif, isActionable, row);
  }

  // A row of the dark list (DN-Notifications): round tile, title, time, dot.
  function renderDomeRow(notif, index) {
    const { meta, isActionable, wantsDot, lookUnread, cta, fromCoach } = describe(notif);
    const dot = unreadIds.has(notif.id) || wantsDot;
    const time = formatTime(notif.created_at);

    const row = (
      <Pressable
        style={({ pressed }) => pressed && dm.rowPressed}
        onPress={() => handleNotificationPress(notif)}
        accessibilityRole="button"
        accessibilityLabel={`${dot ? 'Unread. ' : ''}${notif.title}. ${time}`}
      >
        <View style={[dm.rowInner, !lookUnread && dm.rowRead]}>
          <View style={dm.tile}>
            {fromCoach || notif.data?.from_name ? (
              <Text style={dm.tileTxt}>{initialsOf(notif.data?.from_name || coachName)}</Text>
            ) : DOME_GLYPH_OF[notif.type] ? (
              <Glyph color={isActionable ? Dome.gold : Dome.fg1}>{DOME_GLYPHS[DOME_GLYPH_OF[notif.type]]()}</Glyph>
            ) : (
              <Ionicons name={meta.icon} size={19} color={isActionable ? Dome.gold : Dome.fg1} />
            )}
          </View>
          <View style={dm.body}>
            <Text style={[dm.title, !lookUnread && dm.titleRead]} numberOfLines={2}>{notif.title}</Text>
            {!!notif.body && <Text style={dm.text} numberOfLines={2}>{notif.body}</Text>}
            {cta && meta.pill ? (
              <View style={dm.pillRow}>
                <LinearGradient colors={[Dome.goldTop, Dome.gold]} style={dm.pill}>
                  <Text style={dm.pillTxt}>{cta}</Text>
                </LinearGradient>
              </View>
            ) : cta ? <Text style={dm.cta}>{cta} →</Text> : null}
          </View>
          <View style={dm.side}>
            <Text style={dm.time}>{time}</Text>
            {dot ? <View style={dm.dot} /> : null}
          </View>
        </View>
      </Pressable>
    );

    return (
      <React.Fragment key={notif.id}>
        {index > 0 ? <View style={dm.sep} /> : null}
        {withSwipe(notif, isActionable, row)}
      </React.Fragment>
    );
  }

  const detailModal = (
    <Modal
      visible={!!activeNotif}
      transparent
      animationType="slide"
      onRequestClose={() => setActiveNotif(null)}
    >
      {activeNotif && (
        <NotificationDetailSheet
          notif={activeNotif}
          priorAttendance={
            ATTENDANCE_TYPES.has(activeNotif.type)
              ? getPriorAttendance(activeNotif.data?.class_input_id)
              : undefined
          }
          onClose={() => setActiveNotif(null)}
          onAttendanceChange={(attended) =>
            handleAttendanceChange(activeNotif.data?.class_input_id, attended)
          }
          dome={dome}
        />
      )}
    </Modal>
  );

  if (dome) {
    const domeTabs = [
      { key: 'all', label: 'All' },
      { key: 'coach', label: isCoach ? 'Students' : 'Coach' },
      { key: 'class', label: 'Lessons' },
    ];
    return (
      <View style={{ flex: 1, backgroundColor: Dome.bg }}>
        <DomeBackground />
        <SafeAreaView style={{ flex: 1, paddingTop: domeTop }} edges={['left', 'right']}>
          <View style={dm.topBar}>
            <TouchableOpacity
              onPress={() => navigation.goBack()}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Back"
            >
              <Glass style={dm.backPill}>
                <ChevronBack />
                <Text style={dm.backTxt}>Back</Text>
              </Glass>
            </TouchableOpacity>
            {notifications.length > 0 || !isCoach ? (
              <View style={dm.topActions}>
                {notifications.length > 0 ? (
                  <GlassIconButton iconNode={<MarkAllIcon />} label="Mark all read" onPress={markAllRead} disabled={unreadCount === 0} />
                ) : null}
                {/* Notification settings (dancers only — the coach's live in Settings). */}
                {!isCoach ? (
                  <GlassIconButton
                    iconNode={<SlidersIcon />}
                    label="Notification settings"
                    onPress={() => navigation.navigate('NotificationSettings', { coachName })}
                  />
                ) : null}
              </View>
            ) : null}
          </View>

          {loading ? (
            <DomeListBones />
          ) : (
            <View style={{ flex: 1 }}>
              {pull.ios ? (
                <View pointerEvents="none" style={st.pullLogo}>
                  <PullLogo ref={pull.logoRef} refreshing={refreshing} />
                </View>
              ) : null}
              <ScrollView
                ref={scrollRef}
                contentContainerStyle={[dm.list, { paddingBottom: notifications.length === 0 ? 44 : insets.bottom + 60 }]}
                showsVerticalScrollIndicator={false}
                scrollEnabled={scrollEnabled}
                {...pull.scrollProps}
              >
                {notifications.length === 0 ? (
                  <View style={dm.empty}>
                    <Glass radius={38} style={dm.emptyIcon}>
                      <BellIcon size={30} />
                    </Glass>
                    <Text style={dm.emptyTitle} accessibilityRole="header">All quiet</Text>
                    <Text style={dm.emptyText}>New focus points, answers and reminders land here.</Text>
                  </View>
                ) : (
                  <>
                    <View style={dm.head}>
                      <View
                        style={dm.headCount}
                        accessibilityRole="header"
                        accessibilityLabel={unreadCount ? `${unreadCount} unread notifications` : 'All read'}
                      >
                        {unreadCount ? (
                          <>
                            <Text style={dm.countNum}>{unreadCount}</Text>
                            <Text style={dm.countWord}>unread</Text>
                          </>
                        ) : (
                          <Text style={dm.allRead}>All read</Text>
                        )}
                      </View>
                      <Glass radius={24} style={dm.filter} accessibilityRole="tablist" accessibilityLabel="Filter notifications">
                        {domeTabs.map((t) => {
                          const on = filter === t.key;
                          return (
                            <TouchableOpacity
                              key={t.key}
                              style={[dm.filterBtn, on && dm.filterBtnOn]}
                              onPress={() => setFilter(t.key)}
                              activeOpacity={0.75}
                              accessibilityRole="tab"
                              accessibilityState={{ selected: on }}
                            >
                              <Text style={[dm.filterTxt, on && dm.filterTxtOn]} numberOfLines={1}>{t.label}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </Glass>
                    </View>
                    {groups.length === 0 ? (
                      <Text style={dm.filteredEmpty}>Nothing here yet.</Text>
                    ) : groups.map((g) => (
                      <View key={g.title}>
                        <SectionHead title={g.title} count={g.items.length} style={dm.groupHead} />
                        <DomeCard tone="cool" style={dm.card} contentStyle={dm.cardContent}>
                          {g.items.map((n, i) => renderDomeRow(n, i))}
                        </DomeCard>
                      </View>
                    ))}
                  </>
                )}
              </ScrollView>
            </View>
          )}

          {detailModal}
        </SafeAreaView>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: PAGE }}>
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'left', 'right']}>
        {/* Just the way back and the page's name. */}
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
          <Text style={st.pageTitle} numberOfLines={1}>Notifications</Text>
          <TouchableOpacity onPress={markAllRead} disabled={unreadCount === 0} hitSlop={{ top: 10, bottom: 10, left: 10 }}>
            <Text style={[st.markAll, unreadCount === 0 && { color: INK_34 }]}>Mark all read</Text>
          </TouchableOpacity>
        </View>

        <View style={st.tabs}>
          {tabs.map(([key, label]) => {
            const on = filter === key;
            return (
              <TouchableOpacity
                key={key}
                style={[st.tab, on && st.tabOn]}
                onPress={() => setFilter(key)}
                activeOpacity={0.7}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
              >
                <Text style={[st.tabLabel, on && { color: INK }]} numberOfLines={1}>{label}</Text>
              </TouchableOpacity>
            );
          })}
          <Text style={st.count}>{unreadCount ? `${unreadCount} unread` : 'All read'}</Text>
        </View>

        {loading ? (
          <ListBones />
        ) : (
          <View style={{ flex: 1 }}>
            {pull.ios ? (
              <View pointerEvents="none" style={st.pullLogo}>
                <PullLogo ref={pull.logoRef} refreshing={refreshing} />
              </View>
            ) : null}
            <ScrollView
              ref={scrollRef}
              contentContainerStyle={[st.list, { paddingBottom: insets.bottom + 96 }]}
              showsVerticalScrollIndicator={false}
              scrollEnabled={scrollEnabled}
              {...pull.scrollProps}
            >
              {notifications.length === 0 ? (
                <View style={st.empty}>
                  <Text style={st.emptyTitle}>No notifications yet</Text>
                  <Text style={st.emptyText}>
                    You’ll hear here when your coach accepts a request, adds focus points, or when a class needs your attendance.
                  </Text>
                </View>
              ) : groups.length === 0 ? (
                <Text style={st.emptyText}>Nothing here yet.</Text>
              ) : groups.map((g) => (
                <View key={g.title}>
                  <View style={st.group}>
                    <Text style={st.groupTitle}>{g.title}</Text>
                    <Text style={st.groupCount}>{g.items.length}</Text>
                  </View>
                  <View style={st.card}>
                    {g.items.map((n, i) => renderRow(n, i))}
                  </View>
                </View>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Notification settings: a round button in the corner, like Lessons' +.
            (Dancers only — the settings screen lives in the student app.) */}
        {!isCoach ? (
          <TouchableOpacity
            style={[st.fab, { bottom: insets.bottom + 14 }]}
            onPress={() => navigation.navigate('NotificationSettings', { coachName })}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Notification settings"
          >
            <Ionicons name="settings-outline" size={24} color={INK} />
          </TouchableOpacity>
        ) : null}

        {detailModal}
      </SafeAreaView>
    </View>
  );
}

// The list while it loads: a day's head and a card of rows, as bones.
function ListBones() {
  return (
    <Pulse style={st.list}>
      <View style={st.group}>
        <Bone w={54} h={9} r={3} />
        <Bone w={14} h={9} r={3} />
      </View>
      <View style={st.card}>
        {[0, 1, 2, 3, 4].map((i) => (
          <View key={i} style={[st.row, i > 0 && st.rowSep]}>
            <Bone w={36} h={36} r={10} />
            <View style={[st.body, { gap: 7, paddingTop: 2 }]}>
              <Bone w={i % 2 ? '52%' : '68%'} h={12} r={4} />
              <Bone w="88%" h={9} r={4} />
            </View>
          </View>
        ))}
      </View>
    </Pulse>
  );
}

// The dark list while it loads.
const DOME_BONE = { backgroundColor: 'rgba(255,255,255,0.08)' };
function DomeListBones() {
  return (
    <Pulse style={dm.list}>
      <View style={dm.head}>
        <Bone w={90} h={44} r={10} style={DOME_BONE} />
        <Bone w={200} h={48} r={24} style={DOME_BONE} />
      </View>
      <View style={dm.groupHead}>
        <Bone w={60} h={14} r={4} style={DOME_BONE} />
      </View>
      <View style={[dm.card, dm.boneCard]}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={[dm.rowInner, { paddingVertical: 12 }]}>
            <Bone w={40} h={40} r={20} style={DOME_BONE} />
            <View style={[dm.body, { gap: 8 }]}>
              <Bone w={i % 2 ? '55%' : '72%'} h={13} r={4} style={DOME_BONE} />
              <Bone w="40%" h={10} r={4} style={DOME_BONE} />
            </View>
          </View>
        ))}
      </View>
    </Pulse>
  );
}

// Dome (DN-Notifications, DX-Empty-Notifs).
const dm = StyleSheet.create({
  topBar: { height: 44, paddingHorizontal: Dome.side, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  topActions: { flexDirection: 'row', gap: 8 },
  backPill: { height: 44, paddingLeft: 10, paddingRight: 16, flexDirection: 'row', alignItems: 'center', gap: 6 },
  backTxt: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1 },
  list: { flexGrow: 1 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingTop: 22, paddingLeft: Dome.textSide, paddingRight: Dome.side },
  headCount: { flexDirection: 'row', alignItems: 'baseline', gap: 8, flexShrink: 1, minWidth: 0 },
  countNum: { fontFamily: DomeType.numeric, fontSize: 44, lineHeight: 48, letterSpacing: -2, color: Dome.fg1 },
  countWord: { fontFamily: Fonts.regular, fontSize: 15, letterSpacing: 0.3, color: Dome.fg2 },
  allRead: { fontFamily: Fonts.medium, fontSize: 22, lineHeight: 27, color: Dome.fg1 },
  filter: { height: 48, paddingHorizontal: 5, flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 0 },
  filterBtn: { height: 38, minWidth: 44, paddingHorizontal: 14, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  filterBtnOn: { backgroundColor: '#FFFFFF', paddingHorizontal: 20 },
  filterTxt: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  filterTxtOn: { fontFamily: Fonts.semiBold, color: '#000000' },
  // The design's h2 is 17px at line-height normal (21.4) against the kit's 22.
  groupHead: { paddingTop: 26, paddingBottom: 9.4, alignItems: 'baseline' },
  card: { marginHorizontal: Dome.side },
  cardContent: { paddingVertical: 6, borderRadius: Dome.radiusCard, overflow: 'hidden' },
  boneCard: { borderRadius: Dome.radiusCard, borderWidth: 1, borderColor: Dome.rowLine, paddingVertical: 5 },
  rowPressed: { backgroundColor: 'rgba(255,255,255,0.04)' },
  rowInner: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingLeft: 20, paddingRight: 18, minHeight: 64 },
  rowRead: { opacity: 0.62 },
  tile: { width: 40, height: 40, borderRadius: 20, backgroundColor: Dome.avatar, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  tileTxt: { fontFamily: Fonts.medium, fontSize: 13, color: Dome.fg1 },
  body: { flex: 1, minWidth: 0, gap: 3 },
  title: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  titleRead: { fontFamily: Fonts.regular },
  text: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  cta: { marginTop: 3, fontFamily: Fonts.medium, fontSize: 13.5, color: Dome.gold },
  pillRow: { flexDirection: 'row', marginTop: 4 },
  pill: { height: 28, paddingHorizontal: 14, borderRadius: 14, justifyContent: 'center' },
  pillTxt: { fontFamily: Fonts.semiBold, fontSize: 13.5, color: Dome.onGold },
  side: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 0 },
  time: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.fg2 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Dome.fg1 },
  sep: { height: 1, marginLeft: 74, backgroundColor: Dome.hairline },
  filteredEmpty: { paddingTop: 40, paddingHorizontal: 34, textAlign: 'center', fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: Dome.fg2 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 34 },
  emptyIcon: { width: 76, height: 76, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { marginTop: 24, fontFamily: Fonts.medium, fontSize: 26, lineHeight: 32, letterSpacing: -0.3, color: Dome.fg1, textAlign: 'center' },
  emptyText: { marginTop: 8, fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: Dome.fg2, textAlign: 'center' },
});

const st = StyleSheet.create({
  // Same height and place as the tab headers' first row.
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingTop: 6, paddingHorizontal: SIDE },
  back: { width: 36, height: 36, borderRadius: 11, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', shadowColor: INK, shadowOpacity: 0.07, shadowOffset: { width: 0, height: 1 }, shadowRadius: 2, elevation: 1 },
  pageTitle: { flex: 1, fontFamily: Fonts.bold, fontSize: 24, letterSpacing: -0.84, lineHeight: 28, color: INK },
  markAll: { fontFamily: Fonts.semiBold, fontSize: 12, color: GOLD_INK },
  tabs: { flexDirection: 'row', alignItems: 'flex-end', gap: 22, marginTop: 20, marginHorizontal: SIDE, borderBottomWidth: 1, borderBottomColor: LINE },
  tab: { paddingBottom: 9, marginBottom: -1, borderBottomWidth: 2, borderBottomColor: 'transparent', flexShrink: 1 },
  tabOn: { borderBottomColor: GOLD },
  tabLabel: { fontFamily: Fonts.semiBold, fontSize: 15, letterSpacing: -0.3, color: INK_65 },
  count: { marginLeft: 'auto', paddingBottom: 11, fontFamily: Fonts.regular, fontSize: 11.5, color: INK_55 },
  pullLogo: { position: 'absolute', top: 14, left: 0, right: 0, alignItems: 'center' },
  list: { paddingHorizontal: SIDE },
  group: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingTop: 18, paddingBottom: 8, paddingHorizontal: 2 },
  groupTitle: { fontFamily: Fonts.semiBold, fontSize: 9.5, letterSpacing: 1.6, textTransform: 'uppercase', color: INK_45 },
  groupCount: { fontFamily: Fonts.medium, fontSize: 9.5, letterSpacing: 0.57, color: INK_45 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: HAIR, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 13, paddingVertical: 14, paddingHorizontal: 15, backgroundColor: '#FFFFFF' },
  rowSep: { borderTopWidth: 1, borderTopColor: HAIR },
  icon: { width: 36, height: 36, borderRadius: 10, backgroundColor: TILE, alignItems: 'center', justifyContent: 'center' },
  iconWarm: { backgroundColor: GOLD_100 },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  avatarTxt: { fontFamily: Fonts.bold, fontSize: 12.5, color: INK },
  body: { flex: 1, minWidth: 0, gap: 3 },
  headline: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  title: { flex: 1, minWidth: 0, fontFamily: Fonts.semiBold, fontSize: 14.5, lineHeight: 19, letterSpacing: -0.22, color: INK },
  titleRead: { fontFamily: Fonts.medium, color: INK_72 },
  time: { fontFamily: Fonts.regular, fontSize: 10.5, color: INK_45 },
  text: { fontFamily: Fonts.regular, fontSize: 12.5, lineHeight: 17.5, color: INK_60 },
  cta: { marginTop: 5, fontFamily: Fonts.semiBold, fontSize: 11.5, color: GOLD_INK },
  dot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: GOLD, marginTop: 6 },
  empty: { paddingTop: 40, paddingHorizontal: 12, alignItems: 'center', gap: 6 },
  emptyTitle: { fontFamily: Fonts.semiBold, fontSize: 15.5, color: INK, textAlign: 'center' },
  emptyText: { paddingTop: 20, fontFamily: Fonts.regular, fontSize: 13, lineHeight: 19, color: INK_50, textAlign: 'center' },
  fab: {
    position: 'absolute',
    right: SIDE,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: GOLD,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#7A5710',
    shadowOpacity: 0.28,
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 16,
    elevation: 6,
  },
});
