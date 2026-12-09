import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  Animated,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Circle } from 'react-native-svg';
import PullLogo, { usePullRefresh } from '../../components/PullLogo';
import { supabase } from '../../services/supabase/client';
import { Fonts } from '../../theme';
import { Dome, DomeType } from '../../theme/dome';
import { DomeCard, Glass, Initials } from '../../components/dome';
import { ArrowUpRight } from '../../components/dome/icons';
import { useDomeTabBarSpace } from '../../components/dome/DomeTabBar';
import { respondToCoachRequest } from '../../storage/coachStorage';
import { setStudentAge } from '../../services/ageCheck';
import { guardStudent } from '../../utils/studentLock';
import { getMyCouples, getPendingCoupleCoachRequests, respondToCoupleCoachRequest, getCoupleReadiness, coupleReadinessCategory } from '../../storage/coupleStorage';
import { useGroupSwitch, Pulse, FadeIn } from '../../components/GroupSwitchSkeleton';
import useSlideSwap from '../../components/useSlideSwap';
import CoachLinksView from '../../components/CoachLinksView';
import { useCoachTabView } from '../../context/CoachTabView';
import { useCoachData } from '../../context/CoachDataContext';
import { getStudentsReadiness } from '../../storage/storage';
import { moreFocus } from '../../services/focusLevels';
import { coachBonusLine } from '../../components/morefocus/coach/CoachBonus';
import { dateLabel } from '../../utils/dates';
import NewCoupleSheet from '../../components/couple/coach/NewCoupleSheet';
import { COACH_COUPLES_LIVE, coachCreateGuestCouple, coachCreateStudentCouple } from '../../services/couple/coachAudience';

// ─── Coach ▸ Students (Dome · DC-CoachStudents) ─────────────────────────────
// Under the top bar: how many students and how many are ready (a gold bar),
// what needs the coach (to validate · questions → Action needed), Students |
// Couples with sort (readiness ↔ last private lesson) and search, then the
// roster in two groups — Needs attention, On track. Each row: the name, a
// question chip, readiness % with its trend, a bar, focus points trained and
// the last practice. The whole page scrolls; a pull refreshes it.

const RED = '#FF6B5E';

function relative(iso) {
  if (!iso) return null;
  const h = Math.floor((Date.now() - new Date(iso).getTime()) / 3600000);
  if (h < 1) return 'less than an hour ago';
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

function lessonDate(iso) {
  if (!iso) return 'Never';
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return dateLabel(d);
}

// The last practice, as the row's right-hand line.
function practisedLabel(iso) {
  if (!iso) return 'Never practised';
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return `${days} days ago`;
}

// ── Pieces ───────────────────────────────────────────────────────────────────

function trendOf(weeks) {
  if (!weeks?.some(Boolean)) return 'flat';
  const d = weeks[5] - weeks[4];
  if (d > 0) return 'up';
  if (d < 0) return 'down';
  return 'flat';
}

// What's going on with a student, in one line.
function statusOf(s) {
  if (s.age_review_pending) return { text: 'Asked you to review their age', tone: 'warn' };
  if (s.age_check === 'minor_pending') return { text: 'Awaiting verification', tone: 'muted' };
  if (s.consent_status === 'pending') return { text: 'Awaiting parent approval', tone: 'muted' };
  if (s.pendingQuestions > 0) {
    return { text: `${s.pendingQuestions} pending question${s.pendingQuestions > 1 ? 's' : ''}`, tone: 'warn', practice: true };
  }
  if (s.needsReview) return { text: 'Focus points to validate', tone: 'warn' };
  if (s.status !== 'on_track') {
    const days = s.lastActiveDate ? Math.floor((Date.now() - new Date(s.lastActiveDate).getTime()) / 86400000) : null;
    return { text: days == null ? 'No practice yet' : `No practice in ${days}d`, tone: 'bad', practice: true };
  }
  return { text: `Practised ${relative(s.lastActiveDate)}`, tone: 'ok', practice: true };
}

function ArrowCircle() {
  return (
    <View style={st.arrow}>
      <ArrowUpRight size={12} color={Dome.fg1} />
    </View>
  );
}

function TrendArrow({ trend }) {
  if (trend === 'flat') return null;
  const down = trend === 'down';
  // In a baseline row iOS sets a view's top on the baseline; CSS sets its bottom there.
  return (
    <View style={{ transform: [{ translateY: -12 }] }}>
      <Svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke={down ? RED : '#FFFFFF'} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
        <Path d={down ? 'M12 5v14M6 13l6 6 6-6' : 'M12 19V5M6 11l6-6 6 6'} />
      </Svg>
    </View>
  );
}

function QuestionChip({ count }) {
  return (
    <View style={st.chip}>
      <Svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="#000000" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4.2A8 8 0 1 1 20 12Z" />
      </Svg>
      <Text style={st.chipT}>{count}</Text>
    </View>
  );
}

// A student (or couple): name and chip, readiness, a bar, two lines.
// Memoized on what it shows (onPress left out: callers pass handlers that only
// capture the row's own data and a ref), so typing in the search doesn't redraw
// every card.
export const Row = React.memo(function Row({ name, readiness, plus, trend, left, right, rightBright, rightTone, questions, reviewing, waiting, first, onPress, label }) {
  const pct = readiness == null ? null : Math.max(0, Math.min(100, readiness));
  return (
    <DomeCard
      style={[st.rowCard, !first && { marginTop: 10 }, waiting && { opacity: 0.5 }]}
      contentStyle={st.rowIn}
      onPress={onPress}
      accessibilityLabel={label}
    >
      <View style={st.rowTop}>
        <View style={st.nameWrap}>
          <Text style={st.name} numberOfLines={1}>{name}</Text>
          {reviewing ? (
            <View style={[st.chip, { backgroundColor: Dome.gold }]}><Text style={st.chipT}>Tap to review</Text></View>
          ) : questions > 0 ? <QuestionChip count={questions} /> : null}
        </View>
        <View style={st.pctWrap}>
          {pct == null ? (
            <Text style={st.pctNone}>—</Text>
          ) : (
            <>
              <Text style={st.pct}>{readiness}</Text>
              {plus ? <Text style={st.pctPlus}>+</Text> : null}
              <Text style={st.pctSign}>%</Text>
              <TrendArrow trend={trend} />
            </>
          )}
        </View>
        <ArrowCircle />
      </View>
      <View style={st.track}>
        <View style={[st.fill, { width: `${pct || 0}%` }]} />
      </View>
      <View style={st.rowFoot}>
        <Text style={st.footL} numberOfLines={1}>{left}</Text>
        {right ? (
          <Text style={[st.footR, rightBright && { color: Dome.fg1 }, rightTone === 'warn' && { color: Dome.gold }]} numberOfLines={1}>{right}</Text>
        ) : null}
      </View>
    </DomeCard>
  );
}, (a, b) => Object.keys(a).every((k) => k === 'onPress' || a[k] === b[k]) && Object.keys(a).length === Object.keys(b).length);

// The roster while a group switch loads: a section head and rows, as bones.
function DBone({ w, h, r = 5, style }) {
  return <View style={[{ width: w, height: h, borderRadius: r, backgroundColor: 'rgba(255,255,255,0.08)' }, style]} />;
}
function RosterBones() {
  return (
    <View>
      <Pulse style={st.sectionHead}>
        <DBone w={140} h={14} r={5} />
        <DBone w={12} h={12} r={4} />
      </Pulse>
      {[0, 1, 2, 3, 4].map((i) => (
        <DomeCard key={i} style={[st.rowCard, i > 0 && { marginTop: 10 }]} contentStyle={st.rowIn}>
          <Pulse style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: 4 }}>
              <DBone w={i % 2 ? '44%' : '58%'} h={16} r={5} />
              <DBone w={64} h={22} r={6} />
            </View>
            <DBone w="100%" h={4} r={2} />
            <DBone w="62%" h={12} r={4} />
          </Pulse>
        </DomeCard>
      ))}
    </View>
  );
}

// A roster section head. The first one on the page also carries the sort and
// search buttons on its right (DC-CoachStudents, padding 22 16 10 22).
export function SectionHead({ label, count, dot, tools }) {
  if (tools) {
    return (
      <View style={st.sectionHeadTools}>
        <View style={st.sectionTitleRow}>
          <View style={st.sectionL}>
            {dot ? <View style={st.sectionDot} /> : null}
            <Text style={st.sectionT}>{label}</Text>
          </View>
          <Text style={st.sectionN}>{count}</Text>
        </View>
        {tools}
      </View>
    );
  }
  return (
    <View style={st.sectionHead}>
      <View style={st.sectionL}>
        {dot ? <View style={st.sectionDot} /> : null}
        <Text style={st.sectionT}>{label}</Text>
      </View>
      <Text style={st.sectionN}>{count}</Text>
    </View>
  );
}

function RequestRow({ name, sub, onAccept, onReject, couple, first }) {
  return (
    <View>
      {!first ? <View style={st.reqLine} /> : null}
      <View style={st.reqRow}>
        {couple ? (
          <View style={[st.reqAv, { backgroundColor: Dome.blue }]}>
            <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <Circle cx="9" cy="8.5" r="3.4" />
              <Path d="M2.8 19.5c.6-3.3 3.1-5.3 6.2-5.3s5.6 2 6.2 5.3M15.5 5.3a3.3 3.3 0 0 1 0 6.4M17.6 14.6c2 .6 3.3 2.3 3.6 4.9" />
            </Svg>
          </View>
        ) : (
          <Initials name={name} size={40} />
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={st.reqName} numberOfLines={1}>{name}</Text>
          <Text style={st.reqSub} numberOfLines={1}>{sub}</Text>
        </View>
        <TouchableOpacity onPress={onReject} activeOpacity={0.75} accessibilityRole="button" accessibilityLabel="Decline">
          <Glass radius={22} style={st.reqBtn}>
            <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={2.2} strokeLinecap="round"><Path d="M6 6l12 12M18 6L6 18" /></Svg>
          </Glass>
        </TouchableOpacity>
        <TouchableOpacity style={[st.reqBtn, st.reqAccept]} onPress={onAccept} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Accept">
          <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#000000" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round"><Path d="M5 12.5l4.5 4.5L19 7.5" /></Svg>
        </TouchableOpacity>
      </View>
    </View>
  );
}

// ── Screen ───────────────────────────────────────────────────────────────────

export default function CoachHomeScreen({ navigation, route }) {
  // Students and couples are the header's group (Latin / Ballroom). Requests
  // aren't: each says which style it's for, and none should hide in the other group.
  const {
    students: allStudents, styleStudents: students, styleFilter, styleCategory, canSwitchStyle, user,
    requests, initialLoading: loading, refresh, updateRequests, setStyleFilter, actionCounts,
  } = useCoachData();
  const tabBarSpace = useDomeTabBarSpace();
  const { linksOpen } = useCoachTabView(); // the header's link button

  // Lesson readiness % per student — the ring and the number on each row.
  // null: no private lesson yet, so nothing to be ready for.
  const [readinessByStudent, setReadinessByStudent] = useState({});
  // More focus points: the bonus line for a student at 100+ (server keys only).
  const [bonusByStudent, setBonusByStudent] = useState({});
  const [readinessFor, setReadinessFor] = useState(null); // the roster + group it was read for
  const lastReadinessSigRef = useRef(null);
  const readinessSig = `${styleCategory}:${students.map((s) => s.id).sort().join('|')}`;
  useEffect(() => {
    const signature = readinessSig;
    if (!students || students.length === 0) {
      setReadinessByStudent({});
      setBonusByStudent({});
      setReadinessFor(signature);
      lastReadinessSigRef.current = null; // an empty group, then back: read it again
      return;
    }
    if (signature === lastReadinessSigRef.current) return;
    lastReadinessSigRef.current = signature;

    // A newer read (another group, a refresh) supersedes this one.
    const current = () => aliveRef.current && lastReadinessSigRef.current === signature;
    (async () => {
      try {
        const map = await getStudentsReadiness(students.map((s) => s.id), styleCategory);
        if (!current()) return;
        const byStudent = {};
        const bonus = {};
        for (const s of students) {
          const r = map[s.id];
          byStudent[s.id] = r ? (r.percent ?? 0) : null;
          const m = r ? moreFocus(r) : null;
          if (m?.plus) bonus[s.id] = coachBonusLine(m, r.focuses);
        }
        setReadinessByStudent(byStudent);
        setBonusByStudent(bonus);
        setReadinessFor(signature);
      } catch {
        if (current()) { setReadinessByStudent({}); setBonusByStudent({}); setReadinessFor(signature); }
      }
    })();
  }, [students, styleCategory]);

  const [tab, setTab] = useState('readiness'); // 'readiness' | 'last'
  // Readiness ↔ Last private lesson, like Train's Solo ↔ Couple.
  const [shownTab, tabSlideStyle] = useSlideSwap(tab, 'last');
  const [view, setView] = useState('students'); // 'students' | 'couples'
  // "New couple" (DC-Couple-New) — only once the server side is live.
  const [newCouple, setNewCouple] = useState(false);
  const [newCoupleBusy, setNewCoupleBusy] = useState(false);
  const [newCoupleErr, setNewCoupleErr] = useState('');
  const [newCoupleSent, setNewCoupleSent] = useState(false); // two students: true (asked) | 'existing' (already asked), waiting for both
  const newCoupleTimer = useRef(null);
  useEffect(() => () => clearTimeout(newCoupleTimer.current), []);
  // Students ↔ Couples: the summary and the roster slide the same way.
  const [shownView, viewSlideStyle] = useSlideSwap(view, 'couples');
  const [allCouples, setCouples] = useState([]);
  // The group's couples: the ones this coach coaches in that style.
  const couples = useMemo(() => {
    if (!canSwitchStyle) return allCouples;
    const ballroom = styleFilter === 'ballroom';
    return allCouples.filter((c) => (user?.id
      ? (ballroom ? c.ballroomCoupleCoachId : c.latinCoupleCoachId) === user.id
      : (ballroom ? c.doesBallroom : c.doesLatin)));
  }, [allCouples, canSwitchStyle, styleFilter, user?.id]);
  // Couples this coach has in the OTHER style: the empty Couples tab points to them
  // (a Latin couple doesn't show while the header is on Ballroom).
  const otherStyleCouples = useMemo(() => {
    if (!canSwitchStyle) return 0;
    const ballroom = styleFilter === 'ballroom';
    return allCouples.filter((c) => (user?.id
      ? (ballroom ? c.latinCoupleCoachId : c.ballroomCoupleCoachId) === user.id
      : (ballroom ? c.doesLatin : c.doesBallroom))).length;
  }, [allCouples, canSwitchStyle, styleFilter, user?.id]);
  const [couplesFor, setCouplesFor] = useState(undefined); // the style couple readiness was read for
  const [coupleReqs, setCoupleReqs] = useState([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Accepting asks the one thing the coach knows better than the sign-up form:
  // is this student 18 or over? A student who came with a parent is already
  // known to be under 18, so they're accepted straight away.
  // One request write at a time (a double tap must not answer twice), and a
  // failure says so instead of leaving the row looking answered.
  const reqBusyRef = useRef(false);
  async function guardedWrite(fn, failTitle) {
    if (reqBusyRef.current) return;
    reqBusyRef.current = true;
    try {
      await fn();
    } catch (e) {
      Alert.alert(failTitle, 'Check your connection and try again.');
    } finally {
      reqBusyRef.current = false;
    }
  }
  async function handleAccept(requestId, fallback = {}) {
    const req = requests.find((r) => r.id === requestId) || fallback;
    const known = ['pending', 'granted'].includes(req.consentStatus);
    const accept = (minor) => guardedWrite(async () => {
      await respondToCoachRequest(requestId, true);
      if (minor !== null && req.studentId) {
        try { await setStudentAge(req.studentId, minor); }
        catch (e) { Alert.alert('Accepted', `We couldn't save their age: ${e.message}`); }
      }
      updateRequests((prev) => prev.filter((r) => r.id !== requestId));
      refresh();
    }, 'Could not accept');
    if (known) return accept(null);
    const first = (req.name || 'this student').split(/\s+/)[0];
    Alert.alert(
      `Is ${first} 18 or over?`,
      'It helps us keep younger dancers safe: under-18s need a parent’s permission before their lessons are captured.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Under 18', onPress: () => { accept(true).catch(() => {}); } },
        { text: '18 or over', onPress: () => { accept(false).catch(() => {}); } },
      ],
    );
  }
  function handleReject(requestId) {
    return guardedWrite(async () => {
      await respondToCoachRequest(requestId, false);
      updateRequests((prev) => prev.filter((r) => r.id !== requestId));
      refresh();
    }, 'Could not decline');
  }

  // Pop an Accept/Decline modal for a new student request. Shared by the
  // notification-tap deep link AND the live realtime subscription below, so the
  // coach can say yes/no immediately either way. shownReqRef dedupes when both
  // fire for the same request.
  const shownReqRef = useRef(null);
  async function showCoachRequestModal(reqId, studentId) {
    if (!reqId || shownReqRef.current === reqId) return;
    shownReqRef.current = reqId;
    const listed = requests.find((r) => r.id === reqId);
    let name = listed?.name;
    let consentStatus = listed?.consentStatus;
    if (!listed && studentId) {
      const { data } = await supabase.from('users').select('name, consent_status').eq('id', studentId).maybeSingle();
      name = data?.name;
      consentStatus = data?.consent_status;
    }
    const fallback = { studentId, name, consentStatus };
    Alert.alert(
      'New student request',
      `${name || 'A student'} wants to add you as their coach.`,
      [
        { text: 'Later', style: 'cancel' },
        { text: 'Decline', style: 'destructive', onPress: () => handleReject(reqId).catch(() => {}) },
        { text: 'Accept', onPress: () => handleAccept(reqId, fallback).catch(() => {}) },
      ],
    );
  }
  const showModalRef = useRef(showCoachRequestModal);
  showModalRef.current = showCoachRequestModal;

  // Notification tap → deep link with the request id → modal.
  useEffect(() => {
    const reqId = route?.params?.coachRequestId;
    if (!reqId) return;
    const studentId = route?.params?.coachRequestStudentId;
    navigation.setParams({ coachRequestId: undefined, coachRequestStudentId: undefined });
    refresh(); // surface it in the list under the modal
    showCoachRequestModal(reqId, studentId);
  }, [route?.params?.coachRequestId]);

  // Realtime: a student linking while the coach sits on this screen → the row
  // appears live + the modal pops, with no push needed.
  useEffect(() => {
    let ch;
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const myId = session?.user?.id;
      if (!myId) return;
      ch = supabase
        .channel(`coach-requests-${myId}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'coach_requests', filter: `coach_id=eq.${myId}` },
          (payload) => {
            refresh();
            showModalRef.current(payload.new?.id, payload.new?.student_id);
          })
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'coach_requests', filter: `coach_id=eq.${myId}` },
          () => { refresh(); })
        .subscribe();
    })();
    return () => { if (ch) supabase.removeChannel(ch); };
  }, []);

  const aliveRef = useRef(true);
  useEffect(() => () => { aliveRef.current = false; }, []);
  // Couple readiness is read for the group's style; a newer load wins.
  const styleCatRef = useRef(styleCategory);
  styleCatRef.current = styleCategory;
  const couplesLoadRef = useRef(0);
  async function loadCouples() {
    const seq = ++couplesLoadRef.current;
    const category = styleCatRef.current;
    const [cs, crs] = await Promise.all([
      getMyCouples().catch(() => []),
      getPendingCoupleCoachRequests().catch(() => []),
    ]);
    if (!aliveRef.current || seq !== couplesLoadRef.current) return;
    setCoupleReqs(crs);
    setCouples(cs); // show fast, then enrich with readiness + last private below
    const enriched = await Promise.all((cs || []).map(async (c) => {
      const r = await getCoupleReadiness(c.coupleId, coupleReadinessCategory(c, category)).catch(() => null);
      const days = r?.lastClassDate
        ? Math.floor((Date.now() - new Date(r.lastClassDate).getTime()) / 86400000)
        : null;
      return { ...c, lastPrivateDays: days, lastClassDate: r?.lastClassDate ?? null, readiness: r?.percent ?? null };
    }));
    if (aliveRef.current && seq === couplesLoadRef.current) {
      setCouples(enriched);
      setCouplesFor(category);
    }
  }
  useEffect(() => { loadCouples(); }, [styleCategory]);

  // ── Pull to refresh: the page scrolls, the InBetween mark draws in the gap ──
  const [refreshing, setRefreshing] = useState(false);
  const scrollRef = useRef(null);
  async function handleRefresh() {
    setRefreshing(true);
    try {
      lastReadinessSigRef.current = null;   // readiness is re-read even if the roster is the same
      await Promise.all([refresh(), loadCouples()]);
    } catch {}
    setRefreshing(false);
  }
  const pull = usePullRefresh({
    refreshing,
    onRefresh: () => handleRefresh(),
    scrollToTop: () => scrollRef.current?.scrollTo({ y: 0, animated: true }),
  });

  function handleAcceptCoupleCoach(reqId) {
    return guardedWrite(async () => {
      await respondToCoupleCoachRequest(reqId, true);
      setCoupleReqs((prev) => prev.filter((r) => r.id !== reqId));
      loadCouples();
    }, 'Could not accept');
  }
  function handleRejectCoupleCoach(reqId) {
    return guardedWrite(async () => {
      await respondToCoupleCoachRequest(reqId, false);
      setCoupleReqs((prev) => prev.filter((r) => r.id !== reqId));
    }, 'Could not decline');
  }

  // Bones in the screen's own layout — on the first load, until the roster and
  // its readiness are in, and when the group switches, until what's on screen
  // is read for the new group.
  const firstDone = useRef(false);
  if (!loading && readinessFor === readinessSig) firstDone.current = true;
  const bones = useGroupSwitch(
    styleFilter,
    readinessFor === readinessSig && (view === 'students' || couplesFor === styleCategory),
  ) || !firstDone.current;

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return students;
    return students.filter((s) => (s.name || '').toLowerCase().includes(q));
  }, [students, searchQuery]);

  const attention = filteredStudents.filter((s) => s.status !== 'on_track');
  const onTrack = filteredStudents.filter((s) => s.status === 'on_track');
  const byLastPrivate = useMemo(() => [...filteredStudents].sort((a, b) => {
    const da = a.lastPrivateDays == null ? 99999 : a.lastPrivateDays;
    const db = b.lastPrivateDays == null ? 99999 : b.lastPrivateDays;
    return db - da; // oldest first
  }), [filteredStudents]);
  const couplesByLastPrivate = useMemo(() => [...couples].sort((a, b) => {
    const da = a.lastPrivateDays == null ? 99999 : a.lastPrivateDays;
    const db = b.lastPrivateDays == null ? 99999 : b.lastPrivateDays;
    return db - da;
  }), [couples]);

  // The same counts Action needed and the Dashboard show (CoachDataContext).
  const asked = actionCounts?.questions || 0;
  const toValidate = actionCounts?.focus || 0;

  const openStudent = (s) =>
    guardStudent(s, () => navigation.navigate('StudentDetail', { studentId: s.id, studentName: s.name }), () => refresh());
  const openStudentRef = useRef(openStudent);
  openStudentRef.current = openStudent;


  // The navigator draws the top bar and the Dome ground behind all tabs: this
  // screen is transparent and starts right under the bar.
  const padTop = 0;

  if (linksOpen) {
    return (
      <View style={st.page}>
        <CoachLinksView bottomSpace={tabBarSpace} topSpace={padTop} />
      </View>
    );
  }

  function studentRow(s, i, attentionRow, showLast) {
    const readiness = readinessByStudent[s.id] ?? null;
    const bonusLine = readiness != null ? bonusByStudent[s.id] || null : null;
    const status = statusOf(s);
    const open = s.activeFocuses || 0;
    const trained = s.fpSincePrivate || 0;
    const left = showLast
      ? `Last private · ${lessonDate(s.lastPrivateClassDate)}`
      : bonusLine || `${trained} of ${open} focus point${open === 1 ? '' : 's'} trained`;
    // The right line: what's going on when it needs saying, else the last practice.
    const right = status.practice ? practisedLabel(s.lastActiveDate) : status.text;
    return (
      <Row
        key={s.id}
        first={i === 0}
        name={s.name}
        readiness={readiness}
        plus={!!bonusLine}
        trend={trendOf(s.weeklySessions)}
        left={left}
        right={right}
        rightBright={attentionRow}
        rightTone={status.practice ? null : status.tone}
        questions={s.pendingQuestions || 0}
        reviewing={!!s.age_review_pending}
        waiting={s.age_check === 'minor_pending' && !s.age_review_pending}
        label={`${s.name}. ${readiness == null ? 'No readiness yet' : `${readiness}% ready${bonusLine ? ' plus bonus' : ''}`}. ${left}. ${status.text}`}
        onPress={() => openStudentRef.current(s)}
      />
    );
  }

  // The titles answer the tap at once; what they show follows the slide.
  const isStudents = shownView === 'students';
  const studentsOn = view === 'students';
  const total = isStudents ? students.length : couples.length;
  // The roster's own numbers: a search narrows the list below, not the summary.
  const ready = isStudents
    ? students.filter((s) => s.status === 'on_track').length
    : couples.filter((c) => (c.readiness ?? 0) >= 50).length;
  const behind = total - ready;
  const readyShare = total > 0 ? ready / total : 0;
  const needYou = asked + toValidate;

  // Which section head comes first on the page: it carries the sort and search
  // buttons (and the search field opens under it).
  const firstHead = isStudents
    ? (requests.length > 0 ? 'req'
      : bones || filteredStudents.length === 0 ? 'none'
      : shownTab === 'readiness' ? (attention.length > 0 ? 'attention' : 'track')
      : 'last')
    : (coupleReqs.length > 0 ? 'req' : couples.length === 0 ? 'none' : 'couples');
  const searchField = searchOpen && studentsOn ? (
    <View style={st.search}>
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={Dome.fg2} strokeWidth={2} strokeLinecap="round">
    <Circle cx="11" cy="11" r="6.5" />
    <Path d="M16 16l4 4" />
    </Svg>
    <TextInput style={st.searchInput} value={searchQuery} onChangeText={setSearchQuery}
    placeholder="Search students…" placeholderTextColor={Dome.muted} autoFocus clearButtonMode="while-editing"
    keyboardAppearance="dark" selectionColor={Dome.gold} />
    </View>
  ) : null;
  // Sort and search: on the first section head of the roster.
  const tools = (
    <View style={st.ctrlBtns}>
      <TouchableOpacity
        onPress={() => setTab((t) => (t === 'readiness' ? 'last' : 'readiness'))}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel={tab === 'last' ? 'Sorted by last private lesson. Sort by readiness' : 'Sorted by readiness. Sort by last private lesson'}
      >
        <Glass radius={24} style={[st.ctrlBtn, tab === 'last' && st.ctrlBtnOn]}>
          <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={tab === 'last' ? '#000000' : '#FFFFFF'} strokeWidth={2} strokeLinecap="round">
            <Path d="M4 7h16M7 12h10M10 17h4" />
          </Svg>
        </Glass>
      </TouchableOpacity>
      {!studentsOn && COACH_COUPLES_LIVE && (
        <TouchableOpacity
          onPress={() => { setNewCoupleErr(''); setNewCoupleSent(false); setNewCouple(true); }}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel="New couple"
        >
          <Glass radius={24} style={st.ctrlBtn}>
            <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round">
              <Path d="M12 5v14M5 12h14" />
            </Svg>
          </Glass>
        </TouchableOpacity>
      )}
      {studentsOn && (
        <TouchableOpacity
          onPress={() => { setSearchOpen((v) => !v); if (searchOpen) setSearchQuery(''); }}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel="Search students"
          accessibilityState={{ expanded: searchOpen }}
        >
          <Glass radius={24} style={[st.ctrlBtn, searchOpen && st.ctrlBtnOn]}>
            <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={searchOpen ? '#000000' : '#FFFFFF'} strokeWidth={2} strokeLinecap="round">
              <Circle cx="11" cy="11" r="6.5" />
              <Path d="M16 16l4 4" />
            </Svg>
          </Glass>
        </TouchableOpacity>
      )}
    </View>
  );

  return (
    <View style={st.page}>
      {pull.ios ? (
        <View pointerEvents="none" style={[st.pullLogo, { top: padTop + 14 }]}>
          <PullLogo ref={pull.logoRef} refreshing={refreshing} />
        </View>
      ) : null}
      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: padTop, paddingBottom: tabBarSpace + 24 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        {...pull.scrollProps}
      >
        {/* ── Roster summary ── */}
        <Animated.View style={[st.sum, viewSlideStyle]}>
          <View style={st.sumRow}>
            <View style={st.sumTop}>
              {bones
                ? <Pulse><DBone w={64} h={46} r={8} style={{ marginVertical: 4 }} /></Pulse>
                : <Text style={st.sumCount} allowFontScaling={false}>{total}</Text>}
              <Text style={st.sumLabel}>{isStudents ? (total === 1 ? 'student' : 'students') : (total === 1 ? 'couple' : 'couples')}</Text>
            </View>
            {/* Students | Couples, up in the summary row */}
            <Glass radius={22} style={st.seg} accessibilityRole="tablist">
              {[['students', 'Students'], ['couples', 'Couples']].map(([key, label]) => {
                const on = (key === 'students') === studentsOn;
                return (
                  <TouchableOpacity
                    key={key}
                    onPress={() => setView(key)}
                    activeOpacity={0.75}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: on }}
                    hitSlop={{ top: 5, bottom: 5 }}
                    style={[st.segItem, on && st.segOn]}
                  >
                    <Text style={[st.segT, on && st.segTOn]}>{label}</Text>
                  </TouchableOpacity>
                );
              })}
            </Glass>
          </View>
          <View style={st.bar}>
            <View style={st.barLine} />
            {!bones && readyShare > 0 ? (
              <>
                <LinearGradient
                  colors={['rgba(232,181,48,0)', Dome.gold]}
                  start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                  style={[st.barGlow, { width: `${readyShare * 100}%` }]}
                />
                <LinearGradient
                  colors={['rgba(232,181,48,0.18)', Dome.gold, Dome.goldSoft]}
                  locations={[0, 0.5, 1]}
                  start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                  style={[st.barFill, { width: `${readyShare * 100}%` }]}
                />
              </>
            ) : null}
          </View>
          {bones ? (
            <Pulse style={st.legend}><DBone w={60} h={12} r={4} style={{ marginVertical: 3 }} /><DBone w={60} h={12} r={4} style={{ marginVertical: 3 }} /></Pulse>
          ) : (
            <View style={st.legend}>
              <Text style={st.legendReady}>{ready} ready</Text>
              <Text style={st.legendBehind}>{behind} behind</Text>
            </View>
          )}
        </Animated.View>

        {/* ── What needs the coach ── */}
        {isStudents && (
          <DomeCard
            style={st.need}
            contentStyle={st.needIn}
            onPress={() => navigation.navigate('ActionNeeded', { tab: toValidate > 0 ? 'focus' : 'questions' })}
            accessibilityLabel={`${needYou} need you: ${toValidate} to validate, ${asked} question${asked === 1 ? '' : 's'}`}
          >
            {bones ? (
              <Pulse style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <DBone w={22} h={30} r={6} />
                <View style={{ height: 41, justifyContent: 'center', gap: 8 }}><DBone w={80} h={14} r={4} /><DBone w={160} h={12} r={4} /></View>
              </Pulse>
            ) : (
              <>
                <Text style={st.needN}>{needYou}</Text>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={st.needT}>need you</Text>
                  <Text style={st.needS} numberOfLines={1}>
                    {`${toValidate} to validate · ${asked} question${asked === 1 ? '' : 's'}`}
                  </Text>
                </View>
              </>
            )}
            <ArrowCircle />
          </DomeCard>
        )}

        <Animated.View style={viewSlideStyle}>
        <Animated.View style={tabSlideStyle}>
          {/* Requests waiting on the coach */}
          {isStudents && requests.length > 0 && (
            <>
              <SectionHead label="Requests" count={requests.length} tools={firstHead === 'req' ? tools : null} />
              {firstHead === 'req' ? searchField : null}
              <DomeCard style={st.rowCard} contentStyle={st.reqCard}>
                {requests.map((r, i) => (
                  <RequestRow key={r.id} first={i === 0} name={r.name}
                    sub={r.consentStatus === 'pending' ? 'Awaiting parent approval'
                      : r.category === 'latin' ? 'Wants a Latin coach' : r.category === 'ballroom' ? 'Wants a Ballroom coach' : 'Wants to be coached'}
                    onAccept={() => handleAccept(r.id)} onReject={() => handleReject(r.id)} />
                ))}
              </DomeCard>
            </>
          )}
          {!isStudents && coupleReqs.length > 0 && (
            <>
              <SectionHead label="Requests" count={coupleReqs.length} tools={firstHead === 'req' ? tools : null} />
              {firstHead === 'req' ? searchField : null}
              <DomeCard style={st.rowCard} contentStyle={st.reqCard}>
                {coupleReqs.map((r, i) => (
                  <RequestRow key={r.id} first={i === 0} couple name={r.coupleName} sub={`Wants you as their ${r.category} couple coach`}
                    onAccept={() => handleAcceptCoupleCoach(r.id)} onReject={() => handleRejectCoupleCoach(r.id)} />
                ))}
              </DomeCard>
            </>
          )}

          {firstHead === 'none' ? (
            <>
              <View style={st.toolsOnly}>{tools}</View>
              {searchField}
            </>
          ) : null}
          {bones ? (
            <RosterBones />
          ) : (
          <FadeIn>
          {isStudents ? (
            filteredStudents.length === 0 ? (
              <Text style={st.empty}>
                {searchQuery.trim() ? `Nobody matches “${searchQuery.trim()}”.`
                  : allStudents.length > 0 ? `No ${styleFilter === 'ballroom' ? 'Ballroom' : 'Latin'} students yet.`
                  : 'No students yet. Share your invite code from Students ▸ Links to add them.'}
              </Text>
            ) : shownTab === 'readiness' ? (
              <>
                {attention.length > 0 && (
                  <>
                    <SectionHead label="Needs attention" count={attention.length} dot tools={firstHead === 'attention' ? tools : null} />
              {firstHead === 'attention' ? searchField : null}
                    {attention.map((s, i) => studentRow(s, i, true, false))}
                  </>
                )}
                {onTrack.length > 0 && (
                  <>
                    <SectionHead label="On track" count={onTrack.length} tools={firstHead === 'track' ? tools : null} />
              {firstHead === 'track' ? searchField : null}
                    {onTrack.map((s, i) => studentRow(s, i, false, false))}
                  </>
                )}
              </>
            ) : (
              <>
                <SectionHead label="Longest since a private lesson" count={byLastPrivate.length} tools={firstHead === 'last' ? tools : null} />
              {firstHead === 'last' ? searchField : null}
                {byLastPrivate.map((s, i) => studentRow(s, i, false, true))}
              </>
            )
          ) : couples.length === 0 ? (
            <View>
              <Text style={st.empty}>
                {allCouples.length > 0 ? `No ${styleFilter === 'ballroom' ? 'Ballroom' : 'Latin'} couples yet.`
                  : 'No couples yet. When a couple picks you as their couple coach, they’ll appear here.'}
              </Text>
              {otherStyleCouples > 0 && setStyleFilter ? (() => {
                const other = styleFilter === 'ballroom' ? 'Latin' : 'Ballroom';
                return (
                  <TouchableOpacity
                    onPress={() => setStyleFilter(other.toLowerCase())}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    accessibilityRole="button"
                    accessibilityLabel={`See your ${other} couples`}
                    style={st.otherStyle}
                  >
                    <Text style={st.otherStyleT}>
                      {otherStyleCouples} {other} couple{otherStyleCouples > 1 ? 's' : ''} · <Text style={st.otherStyleGo}>See {otherStyleCouples > 1 ? 'them' : 'it'}</Text>
                    </Text>
                  </TouchableOpacity>
                );
              })() : null}
            </View>
          ) : (
            <>
              <SectionHead label={shownTab === 'last' ? 'Longest since a private lesson' : 'Couples'} count={couples.length} tools={firstHead === 'couples' ? tools : null} />
              {firstHead === 'couples' ? searchField : null}
              {(shownTab === 'last' ? couplesByLastPrivate : couples).map((c, i) => (
                <Row
                  key={c.coupleId}
                  first={i === 0}
                  name={c.name}
                  readiness={c.readiness ?? null}
                  trend="flat"
                  left={c.lastClassDate ? `Last private · ${lessonDate(c.lastClassDate)}` : 'No private lesson yet'}
                  label={`${c.name}. ${c.readiness == null ? 'No readiness yet' : `${c.readiness}% ready`}`}
                  onPress={() => navigation.navigate('CoupleDetail', { coupleId: c.coupleId, coupleName: c.name })}
                />
              ))}
            </>
          )}
          </FadeIn>
          )}
        </Animated.View>
        </Animated.View>
      </ScrollView>
      {COACH_COUPLES_LIVE ? (
        <NewCoupleSheet
          visible={newCouple}
          onClose={() => { clearTimeout(newCoupleTimer.current); setNewCouple(false); setNewCoupleSent(false); }}
          students={allStudents}
          busy={newCoupleBusy}
          sent={newCoupleSent}
          error={newCoupleErr}
          onCreate={async (c) => {
            if (newCoupleBusy || newCoupleSent) return;
            setNewCoupleBusy(true); setNewCoupleErr('');
            try {
              if (c.kind === 'guest') {
                await coachCreateGuestCouple({ studentId: c.studentId, firstName: c.firstName, role: c.role });
                setNewCouple(false);
              } else {
                // Two students: nothing is paired until both say yes in their
                // app. Say so, then close.
                const r = await coachCreateStudentCouple({ studentAId: c.studentId, studentBId: c.partnerId });
                setNewCoupleSent(r?.existing ? 'existing' : true);
                clearTimeout(newCoupleTimer.current);
                newCoupleTimer.current = setTimeout(() => { setNewCouple(false); setNewCoupleSent(false); }, 1800);
              }
              loadCouples();
            } catch (e) {
              setNewCoupleErr(e?.message || 'Could not create the couple.');
            } finally {
              setNewCoupleBusy(false);
            }
          }}
        />
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  page: { flex: 1 },
  pullLogo: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  arrow: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },

  // Summary (padding 28 22 0)
  sum: { paddingTop: 28, paddingHorizontal: 22 },
  // Count + label on the left, Students | Couples on the right (margin-right -6)
  sumRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginRight: -6 },
  sumTop: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, flexShrink: 1 },
  // Michroma sits high in its iOS line box: a taller box pulled back by margins.
  sumCount: { fontFamily: DomeType.numeric, fontSize: 52, lineHeight: 70, marginTop: -8, marginBottom: -8, letterSpacing: -2, color: Dome.fg1 },
  sumLabel: { fontFamily: Fonts.regular, fontSize: 17, lineHeight: 22, color: Dome.link, marginBottom: -1 },
  bar: { height: 5, marginTop: 14 },
  barLine: { position: 'absolute', left: 0, right: 0, top: 2, height: 1, backgroundColor: 'rgba(255,255,255,0.46)' },
  barGlow: { position: 'absolute', left: 0, top: -3, height: 11, borderRadius: 6, opacity: 0.22 },
  barFill: { position: 'absolute', left: 0, top: 0, height: 5, borderRadius: 3 },
  legend: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  legendReady: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.gold },
  legendBehind: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg1 },

  // "need you" card (margin 20 16 0, padding 14 14 14 20 +1 for the rim)
  need: { marginTop: 20, marginHorizontal: 16 },
  needIn: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 15, paddingBottom: 15, paddingLeft: 21, paddingRight: 15 },
  needN: { fontFamily: Fonts.medium, fontSize: 34, lineHeight: 36, color: Dome.fg1 },
  needT: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  needS: { marginTop: 2, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },

  // Students | Couples, in the summary row (pill 44, tabs 34, padding 14)
  seg: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 5 },
  segItem: { height: 34, paddingHorizontal: 14, borderRadius: 17, justifyContent: 'center' },
  segOn: { backgroundColor: '#FFFFFF' },
  segT: { fontFamily: Fonts.regular, fontSize: 14.5, color: Dome.link },
  segTOn: { fontFamily: Fonts.semiBold, color: '#000000' },
  // Sort and search, 44pt, on the first section head
  ctrlBtns: { flexDirection: 'row', gap: 8 },
  ctrlBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  toolsOnly: { flexDirection: 'row', justifyContent: 'flex-end', paddingTop: 22, paddingRight: 16, paddingBottom: 10 },
  ctrlBtnOn: { backgroundColor: '#FFFFFF' },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12, marginHorizontal: 16, height: 48, borderRadius: 24,
    paddingHorizontal: 16, backgroundColor: 'rgba(0,0,0,0.30)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)',
  },
  searchInput: { flex: 1, fontFamily: Fonts.regular, fontSize: 16, color: Dome.fg1, padding: 0 },

  // First section head, with sort + search (padding 22 16 10 22)
  sectionHeadTools: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingTop: 22, paddingRight: 16, paddingBottom: 10, paddingLeft: 22 },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'baseline', gap: 10, flexShrink: 1 },
  // Section heads (padding 24 22 10)
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingTop: 24, paddingHorizontal: 22, paddingBottom: 10 },
  sectionL: { flexDirection: 'row', alignItems: 'center' },
  sectionDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#FFFFFF', marginRight: 8, marginTop: 1 },
  sectionT: { fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1 },
  sectionN: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },

  // Rows (margin 0 16, padding 14 14 16 20 +1 for the rim)
  rowCard: { marginHorizontal: 16 },
  rowIn: { paddingTop: 15, paddingRight: 15, paddingBottom: 17, paddingLeft: 21 },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  nameWrap: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4 },
  name: { flexShrink: 1, fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  chip: { height: 22, paddingHorizontal: 8, borderRadius: 11, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', gap: 4 },
  chipT: { fontFamily: Fonts.semiBold, fontSize: 13, color: '#000000' },
  pctWrap: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  pct: { fontFamily: Fonts.medium, fontSize: 26, lineHeight: 30, color: Dome.fg1 },
  pctSign: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  pctPlus: { fontFamily: Fonts.medium, fontSize: 20, color: Dome.gold, marginLeft: -2 },
  pctNone: { fontFamily: Fonts.regular, fontSize: 26, lineHeight: 30, color: Dome.muted },
  track: { height: 4, marginTop: 10, marginRight: 6, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2, backgroundColor: '#FFFFFF' },
  rowFoot: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, marginTop: 9, marginRight: 6 },
  footL: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg1 },
  footR: { flexShrink: 0, maxWidth: '55%', fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },

  // Requests (DX-Coach-Invite list rows)
  reqCard: { paddingVertical: 5 },
  reqLine: { height: 1, marginLeft: 75, backgroundColor: 'rgba(255,255,255,0.10)' },
  reqRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingLeft: 21, paddingRight: 13 },
  reqAv: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  reqName: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  reqSub: { marginTop: 2, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  reqBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  reqAccept: { backgroundColor: '#FFFFFF' },

  empty: { paddingTop: 30, paddingHorizontal: 22, textAlign: 'center', fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2 },
  otherStyle: { alignSelf: 'center', marginTop: 10, paddingVertical: 4 },
  otherStyleT: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2, textAlign: 'center' },
  otherStyleGo: { fontFamily: Fonts.semiBold, color: Dome.gold },
});
