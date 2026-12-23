import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Linking,
  AppState,
  Animated,
  RefreshControl,
  useWindowDimensions,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import MaskedView from '@react-native-masked-view/masked-view';
import Svg, { Path, G, Line, Circle, Defs, Stop, Filter, FeGaussianBlur, LinearGradient as SvgLinear, Text as SvgText } from 'react-native-svg';
import { Fonts } from '../../theme';
import { Dome, DomeType, DomeText } from '../../theme/dome';
import { DomeBackground, DomeCard, Glass, GlassIconButton, useDomeTop, TopSheen } from '../../components/dome';
import { useDomeTabBarSpace } from '../../components/dome/DomeTabBar';
import { ArrowUpRight, PlayIcon } from '../../components/dome/icons';
import { useCoachData } from '../../context/CoachDataContext';
import { useCoachTabView } from '../../context/CoachTabView';
import { markFirstScreenReady } from '../../utils/firstPaint';
import { guardStudent, isAwaitingVerification } from '../../utils/studentLock';
import { getStudentsReadiness } from '../../storage/storage';
import { getStartClassRoster } from '../../storage/coachStorage';
import { getMyCouples } from '../../storage/coupleStorage';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getActiveCoachClass, subscribeToActiveCoachClass } from '../../storage/activeCoachClass';
import { supabase } from '../../services/supabase/client';
import { isLocalRecordingMode } from '../../services/featureFlags';
import { isLa367Enabled, isLa367Paired } from '../../services/la367';
import * as DjiFiles from 'local-recording-files';
import * as Notifications from 'expo-notifications';
import { registerPushToken } from '../../services/notifications';
import { useDjiSync } from '../../context/DjiSyncContext';
import PullLogo, { usePullRefresh } from '../../components/PullLogo';
import { PULL_REST } from '../../components/usePullDown';
import { useGroupSwitch, Pulse, Bone, FadeIn } from '../../components/GroupSwitchSkeleton';
import { useIntroOnce, RollNumber, IntroBarFill, AnimatedPath, AnimatedLine, useDrawOffset, IntroRiseLine, useIntroOpacity } from '../../components/motion/coachMotion';

// ─── Coach ▸ Home (Dome redesign: artboards DC-CoachHome, -Filter, -Scrolled,
// DX-Empty-Students) ─────────────────────────────────────────────────────────
// Group readiness in one big number, ten weeks of group practice, what's
// waiting on the coach (to validate, questions, duplicates), Start class, then
// every student as a square — sortable by least practised, readiness or name.

const SORTS = [['need', 'Least practised'], ['ready', 'Readiness'], ['az', 'A–Z']];

function practisedLabel(iso) {
  if (!iso) return 'Never';
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return `${days} days ago`;
}

// A short word under the name: where the student stands.
function standing(s) {
  if (s.age_review_pending) return 'Tap to review';
  if (isAwaitingVerification(s)) return 'Awaiting verification';
  if (s.consent_status === 'pending') return 'Awaiting parent';
  if (s.status === 'on_track') return 'On track';
  if (!s.lastActiveDate) return 'Never practised';
  const days = Math.floor((Date.now() - new Date(s.lastActiveDate).getTime()) / 86400000);
  return `Silent ${days} day${days === 1 ? '' : 's'}`;
}

// ── Pieces ───────────────────────────────────────────────────────────────────

// Group readiness: one gold arc between the screen edges (artboard
// DC-CoachHome), the figure and "group readiness · N students" under it.
// Memoized: an SVG with a blur filter, costly to redraw.
// First open (DC-Motion-Home): the gold arc draws 300→1600 ms, the figure's
// digits roll in 300→1380 / 340→1500 ms.
const ARC_ROLL = (i) => ({ delay: 300 + 40 * i, duration: 1080 + 80 * i });
const ReadinessArc = React.memo(function ReadinessArc({ percent, count, W, bones, intro }) {
  const k = W / 390;
  const half = 179 * k;
  const r = 250 * k;
  const cx = W / 2;
  const y = 101.5 * k;
  const d = `M ${cx - half} ${y} A ${r} ${r} 0 0 1 ${cx + half} ${y}`;
  const a0 = Math.asin(half / r);
  const len = r * 2 * a0;
  const f = Math.max(0, Math.min(1, (percent || 0) / 100));
  const x2 = cx + r * Math.sin(-a0 + 2 * a0 * f);
  const P = 30;
  const H = 150 * k;
  return (
    <View style={{ width: W, height: H, marginTop: 2 }}>
      <View pointerEvents="none" style={{ position: 'absolute', left: -P, top: -P }}>
        <Svg width={W + 2 * P} height={H + 2 * P} viewBox={`${-P} ${-P} ${W + 2 * P} ${H + 2 * P}`}>
          <Defs>
            <SvgLinear id="chG" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={W} y2="0">
              <Stop offset="0" stopColor="#ffffff" stopOpacity="0" />
              <Stop offset="0.16" stopColor="#ffffff" stopOpacity="0.46" />
              <Stop offset="0.84" stopColor="#ffffff" stopOpacity="0.46" />
              <Stop offset="1" stopColor="#ffffff" stopOpacity="0" />
            </SvgLinear>
            <SvgLinear id="chA" gradientUnits="userSpaceOnUse" x1={cx - half} y1="0" x2={Math.max(x2, cx - half + 1)} y2="0">
              <Stop offset="0" stopColor="#e8b530" stopOpacity="0" />
              <Stop offset="0.45" stopColor="#f0c24a" stopOpacity="0.6" />
              <Stop offset="1" stopColor="#f9df9b" stopOpacity="1" />
            </SvgLinear>
            <Filter id="chB" filterUnits="userSpaceOnUse" x={-P} y={-P} width={W + 2 * P} height={H + 2 * P}>
              <FeGaussianBlur stdDeviation={6} />
            </Filter>
          </Defs>
          <Path d={d} fill="none" stroke="url(#chG)" strokeWidth={1} />
          {!bones && f > 0 ? <ArcLit d={d} lit={len * f} len={len} intro={intro} /> : null}
        </Svg>
      </View>
      <View style={[st.arcFig, { top: 60 * k }]}>
        {bones ? (
          <Pulse><Bone w={110} h={52} r={12} style={st.boneDark} /></Pulse>
        ) : (
          <FadeIn style={st.arcNumRow}>
            <RollNumber value={percent} style={st.arcNum} lineHeight={60} intro={intro} timing={ARC_ROLL} textProps={ARC_TEXT_PROPS} />
            <View style={st.arcPctBox}>
              <Text style={st.arcPct} allowFontScaling={false}>%</Text>
            </View>
          </FadeIn>
        )}
        <Text style={st.arcSub} numberOfLines={1}>
          {count === 0 ? 'No students yet' : `group readiness · ${count} student${count === 1 ? '' : 's'}`}
        </Text>
      </View>
    </View>
  );
});

const ARC_TEXT_PROPS = { allowFontScaling: false };

// The lit share of the arc and its glow, drawn along the arc on first open.
function ArcLit({ d, lit, len, intro }) {
  const offset = useDrawOffset(intro, 300, 1300, lit);
  return (
    <>
      <AnimatedPath d={d} fill="none" stroke="url(#chA)" strokeWidth={16} strokeLinecap="round" strokeDasharray={[lit, len + 20]} strokeDashoffset={offset} filter="url(#chB)" opacity={0.5} />
      <AnimatedPath d={d} fill="none" stroke="url(#chA)" strokeWidth={5} strokeLinecap="round" strokeDasharray={[lit, len + 20]} strokeDashoffset={offset} />
    </>
  );
}

// The dashed average line fades in (1500→1900 ms) once the bars have risen.
function AvgLine({ intro, width, y }) {
  const op = useIntroOpacity(intro, 1500, 400);
  return <AnimatedLine x1="0" y1={y} x2={width} y2={y} stroke="url(#wkA)" strokeWidth={1} strokeDasharray={[3, 4]} opacity={op} />;
}

// Ten weeks of group practice: thin white bars, this week in gold with a glow,
// a dashed average line across.
const CH_H = 62;
const CH_BASE = 58;
const CH_SPAN = 52;
// Memoized: an SVG with a blur filter, costly to redraw.
// First open: each bar rises from its base, 900 ms + 70 ms a bar, 500 ms each.
const PracticeChart = React.memo(function PracticeChart({ weeks, width, bones, intro }) {
  const vals = bones ? BONE_BARS.map((f) => f * 100) : weeks;
  const max = Math.max(1, ...vals);
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  const n = vals.length;
  const xOf = (i) => 8 + (i * (width - 16)) / (n - 1);
  const topOf = (v) => CH_BASE - Math.max(0, (v / max) * CH_SPAN);
  const avgY = topOf(avg);
  const last = n - 1;
  return (
    <View style={st.chartWrap}>
      <Svg width={width} height={CH_H} style={{ overflow: 'visible' }}>
        <Defs>
          <SvgLinear id="wkW" gradientUnits="userSpaceOnUse" x1="0" y1={CH_BASE} x2="0" y2="0">
            <Stop offset="0" stopColor="#ffffff" stopOpacity="0.34" />
            <Stop offset="1" stopColor="#ffffff" stopOpacity="0.9" />
          </SvgLinear>
          <SvgLinear id="wkL" gradientUnits="userSpaceOnUse" x1="0" y1={CH_BASE} x2="0" y2="0">
            <Stop offset="0" stopColor="#e8b530" stopOpacity="0.45" />
            <Stop offset="1" stopColor="#f9df9b" stopOpacity="1" />
          </SvgLinear>
          <SvgLinear id="wkA" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={width} y2="0">
            <Stop offset="0" stopColor="#ffffff" stopOpacity="0" />
            <Stop offset="0.2" stopColor="#ffffff" stopOpacity="0.6" />
            <Stop offset="0.8" stopColor="#ffffff" stopOpacity="0.6" />
            <Stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </SvgLinear>
          <Filter id="wkB" filterUnits="userSpaceOnUse" x={width - 60} y="-30" width="100" height="118">
            <FeGaussianBlur stdDeviation={5} />
          </Filter>
        </Defs>
        {!bones && avg > 0 ? (
          <>
            <AvgLine intro={intro} width={width} y={avgY} />
            <SvgText x="0" y={avgY - 3} fontFamily={Fonts.regular} fontSize={13} fill={Dome.fg2}>avg</SvgText>
          </>
        ) : null}
        {vals.map((v, i) => {
          const y2 = Math.min(topOf(v), CH_BASE - 0.01);
          if (bones) return <Line key={i} x1={xOf(i)} y1={CH_BASE} x2={xOf(i)} y2={y2} stroke="rgba(255,255,255,0.12)" strokeWidth={4} strokeLinecap="round" />;
          const rise = { intro, delay: 900 + 70 * i, duration: 500 };
          if (i === last) {
            return (
              <G key={i}>
                {v > 0 ? <IntroRiseLine {...rise} x1={xOf(i)} y1={CH_BASE} x2={xOf(i)} y2={y2} stroke={Dome.gold} strokeWidth={9} strokeLinecap="round" filter="url(#wkB)" opacity={0.5} /> : null}
                <IntroRiseLine {...rise} x1={xOf(i)} y1={CH_BASE} x2={xOf(i)} y2={y2} stroke="url(#wkL)" strokeWidth={4} strokeLinecap="round" />
              </G>
            );
          }
          return <IntroRiseLine key={i} {...rise} x1={xOf(i)} y1={CH_BASE} x2={xOf(i)} y2={y2} stroke="url(#wkW)" strokeWidth={4} strokeLinecap="round" />;
        })}
      </Svg>
      <View style={st.chartFoot}>
        <Text style={st.meta}>Group practice · 10 weeks</Text>
        <Text style={[st.meta, { color: Dome.gold }]}>this week</Text>
      </View>
    </View>
  );
});

// The bars while a group switch loads.
const BONE_BARS = [0.34, 0.5, 0.42, 0.62, 0.46, 0.7, 0.52, 0.64, 0.5, 0.8];

function SquareBones() {
  return (
    <DomeCard style={st.square} contentStyle={st.sqIn}>
      <Pulse style={{ flex: 1 }}>
        <Bone w="70%" h={14} r={5} style={st.boneDark} />
        <View style={{ flex: 1 }} />
        <Bone w={54} h={26} r={6} style={st.boneDark} />
        <Bone w="100%" h={4} r={2} style={[st.boneDark, { marginTop: 8 }]} />
        <Bone w="60%" h={10} r={4} style={[st.boneDark, { marginTop: 12 }]} />
      </Pulse>
    </DomeCard>
  );
}

// A student: name, readiness and its bar, then where they stand.
// First open: its bar fills from the left, 1700 ms + 100 ms a square, 600 ms.
function StudentSquare({ s, readiness, onPress, intro, order }) {
  const reviewing = !!s.age_review_pending;
  const waiting = isAwaitingVerification(s) && !reviewing;
  const pct = readiness == null ? null : Math.max(0, Math.min(100, readiness));
  const word = standing(s);
  const never = word === 'Never practised';
  const meta = s.status === 'on_track' && !reviewing && !waiting && s.consent_status !== 'pending'
    ? `${word} · ${practisedLabel(s.lastActiveDate).toLowerCase()}`
    : word;
  return (
    <DomeCard
      style={[st.square, waiting && { opacity: 0.5 }]}
      contentStyle={st.sqIn}
      onPress={onPress}
      accessibilityLabel={`${s.name}, ${pct == null ? 'no lesson yet' : `${pct}% ready`}, ${meta}`}
    >
      <View style={st.sqHead}>
        <Text style={st.sqName} numberOfLines={2}>{s.name}</Text>
        <View style={st.go}><ArrowUpRight size={12} /></View>
      </View>
      <View style={st.sqPctRow}>
        <Text style={st.sqPct}>{pct == null ? '—' : pct}</Text>
        {pct != null && <Text style={st.sqPctSign}>%</Text>}
      </View>
      <View style={st.sqBar}>
        <IntroBarFill style={[st.sqBarFill, { width: `${pct ?? 0}%` }]} intro={intro} delay={1700 + 100 * Math.min(order || 0, 9)} duration={600} />
      </View>
      <View style={st.sqMetaRow}>
        {never ? <View style={st.sqDot} /> : null}
        <Text
          style={[st.meta, st.sqMeta, never && { color: Dome.fg1 }, reviewing && { color: Dome.gold, fontFamily: Fonts.medium }]}
          numberOfLines={2}
        >
          {meta}
        </Text>
      </View>
    </DomeCard>
  );
}

// The one gold action of Home (Start a lesson, or a setup step), 58pt tall.
function BigGold({ label, icon, onPress, accessibilityLabel }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.88}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      style={st.cta}
    >
      <LinearGradient colors={[Dome.goldTop, Dome.gold]} style={st.ctaFill}>
        <TopSheen radius={29} opacity={0.5} />
        {icon}
        <Text style={st.ctaT} numberOfLines={1}>{label}</Text>
      </LinearGradient>
    </TouchableOpacity>
  );
}

function SortIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round">
      <Path d="M4 7h16M7 12h10M10 17h4" />
    </Svg>
  );
}

function PeopleIcon() {
  return (
    <Svg width={30} height={30} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <Circle cx="9" cy="8.5" r="3.2" />
      <Path d="M3 19c.6-3.1 3-4.9 6-4.9s5.4 1.8 6 4.9M16 5.6a3.1 3.1 0 0 1 0 5.8M18 14.6c1.6.8 2.7 2.3 3 4.4" />
    </Svg>
  );
}

// ── Screen ───────────────────────────────────────────────────────────────────

// The live lesson's chrono. It ticks on its own: the tick used to live in the
// screen and re-render all of Home (charts, the roster) every second.
function LiveChrono({ startedAt, style }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!startedAt) return undefined;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [startedAt]);
  if (!startedAt) return null;
  const total = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const h = Math.floor(total / 3600);
  const mm = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  return <Text style={style}>{h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`}</Text>;
}

export default function DashboardScreen({ navigation }) {
  // Everything below is for the header's group (Latin / Ballroom).
  const { user, students: allStudents, styleStudents: students, styleFilter, styleCategory, actionCounts, requests, refresh, initialLoading: loading } = useCoachData();
  const { setLinksOpen } = useCoachTabView();

  // Whether this coach has taught yet: a lesson on record, or a couple coached.
  // Read once; unknown (offline) counts as taught — never hold a lesson back.
  const [taught, setTaught] = useState(null);
  useEffect(() => {
    if (!user?.id || taught) return undefined;
    let alive = true;
    Promise.all([
      supabase.from('class_inputs').select('id', { count: 'exact', head: true })
        .eq('user_id', user.id).not('is_deleted', 'is', true),
      getMyCouples().catch(() => []),
    ])
      .then(([cls, couples]) => {
        if (!alive) return;
        if (cls.error) { setTaught(true); return; }
        setTaught((cls.count ?? 0) > 0 || (couples || []).length > 0);
      })
      .catch(() => { if (alive) setTaught(true); });
    return () => { alive = false; };
    // A coach who adds a student and comes back is re-read then.
  }, [user?.id, taught, allStudents.length]);

  // Cold-start: once the coach dashboard's initial data has loaded, let App.js
  // drop the logo overlay (mirrors HomeScreen's reveal() on the student side).
  useEffect(() => {
    if (!loading) markFirstScreenReady();
  }, [loading]);

  // Pre-mount sibling tabs (STUDENTS + CLASS) shortly after Home settles, so a
  // tap on either feels instant; warm the student sheet's module too.
  useEffect(() => {
    const t = setTimeout(() => {
      try { navigation.preload?.('STUDENTS'); } catch {}
      try { navigation.preload?.('CLASS'); } catch {}
      try { require('./StudentDetailScreen'); } catch {}
    }, 600);
    return () => clearTimeout(t);
  }, [navigation]);

  // The running class turns Start class into a "Class in progress" pill.
  const [activeClass, setActiveClass] = useState(getActiveCoachClass());

  // Local-recording mode: release the audio-route monitor before a class starts.
  const [authUser, setAuthUser] = useState(null);
  useEffect(() => {
    supabase.auth.getUser()
      .then(({ data: { user } }) => setAuthUser(user))
      .catch(() => setAuthUser(null));
  }, []);
  const isLocalMode = isLocalRecordingMode(authUser);
  // LA367 Bluetooth mic (test accounts): until it is paired, pairing takes the
  // place of Start a lesson — a lesson without it would have no audio.
  const la367On = isLa367Enabled(authUser);
  const [la367Paired, setLa367Paired] = useState(null); // null = not read yet
  useEffect(() => {
    if (!la367On) return undefined;
    const check = () => isLa367Paired().then(setLa367Paired);
    check();
    return navigation.addListener('focus', check);
  }, [la367On, navigation]);
  const la367Setup = la367On && la367Paired === false && !isLocalMode;
  // A coach who already teaches with a DJI keeps Start a lesson; pairing is offered under it.
  const clipOffer = la367On && la367Paired === false && isLocalMode;

  // ── Notifications-off nudge ──────────────────────────────────────────────
  // A denied iOS permission is invisible: the nightly sync-reminder rows are
  // still created server-side, but no push can ever be delivered. Surface it
  // only when it matters: permission not granted AND a class waiting for audio.
  const { pendingUploadCount, hasFolderAccess, requestMicSetup } = useDjiSync() ?? {};
  const [notifPerm, setNotifPerm] = useState('granted'); // optimistic — no flash
  const notifPermRef = useRef('granted');
  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        const { status } = await Notifications.getPermissionsAsync();
        if (!alive) return;
        const prev = notifPermRef.current;
        notifPermRef.current = status;
        setNotifPerm(status);
        if (status === 'granted' && prev !== 'granted' && authUser?.id) {
          registerPushToken(authUser.id).catch(() => {});
        }
      } catch { /* keep the last known state */ }
    };
    check();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') check();
    });
    return () => { alive = false; sub.remove(); };
  }, [authUser?.id]);

  const showNotifNudge = notifPerm !== 'granted' && (pendingUploadCount ?? 0) > 0;
  const onNotifNudgePress = async () => {
    if (notifPerm === 'undetermined') {
      if (authUser?.id) await registerPushToken(authUser.id).catch(() => {});
      try {
        const { status } = await Notifications.getPermissionsAsync();
        notifPermRef.current = status;
        setNotifPerm(status);
      } catch { /* recheck happens on next foreground */ }
    } else {
      Linking.openSettings();
    }
  };

  useEffect(() => subscribeToActiveCoachClass(setActiveClass), []);
  // Warm the Start-class roster cache so the first open of Start Class is instant.
  useEffect(() => {
    (async () => {
      try {
        const { students: roster } = await getStartClassRoster();
        await AsyncStorage.setItem('startClassRoster.v1', JSON.stringify(roster || []));
      } catch {}
    })();
  }, []);

  // ── Readiness ────────────────────────────────────────────────────────────
  // One batch for the roster. null = no private lesson yet (nothing to be
  // ready for); the group number averages the students who have one.
  const [readinessByStudent, setReadinessByStudent] = useState({});
  const [readinessFor, setReadinessFor] = useState(null); // the roster + group it was read for
  const lastSigRef = useRef(null);
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);
  const readinessSig = `${styleCategory}:${students.map((s) => s.id).sort().join('|')}`;
  useEffect(() => {
    const signature = readinessSig;
    if (!students || students.length === 0) {
      setReadinessByStudent({});
      setReadinessFor(signature);
      lastSigRef.current = null; // an empty group, then back: read it again
      return;
    }
    if (signature === lastSigRef.current) return;
    lastSigRef.current = signature;
    // A newer read (another group, a refresh) supersedes this one.
    const current = () => mountedRef.current && lastSigRef.current === signature;
    getStudentsReadiness(students.map((s) => s.id), styleCategory)
      .then((map) => {
        if (!current()) return;
        const byStudent = {};
        for (const s of students) byStudent[s.id] = map[s.id] ? (map[s.id].percent ?? 0) : null;
        setReadinessByStudent(byStudent);
        setReadinessFor(signature);
      })
      .catch(() => { if (current()) { setReadinessByStudent({}); setReadinessFor(signature); } });
  }, [students, styleCategory]);
  // Bones in the screen's own layout — on the first load, until the roster and
  // its readiness are in, and for a second when the group switches.
  const firstDone = useRef(false);
  if (!loading && readinessFor === readinessSig) firstDone.current = true;
  const bones = useGroupSwitch(styleFilter, readinessFor === readinessSig) || !firstDone.current;

  const withLesson = students.filter((s) => readinessByStudent[s.id] != null);
  const groupReadiness = withLesson.length
    ? Math.round(withLesson.reduce((n, s) => n + readinessByStudent[s.id], 0) / withLesson.length)
    : 0;
  const groupWeeks = useMemo(() => {
    const w = new Array(10).fill(0);
    for (const s of students) (s.weeklyMinutes || []).forEach((m, i) => { w[i] += m; });
    return w.map((m) => Math.round(m));
  }, [students]);

  // One set of counts for Home, Students and Action needed (CoachDataContext).
  const questions = actionCounts?.questions || 0;
  const toValidate = actionCounts?.focus || 0;
  const duplicates = actionCounts?.merge || 0;

  // ── The squares ──────────────────────────────────────────────────────────
  const [sort, setSort] = useState('need');
  const sorted = useMemo(() => {
    const rows = [...students];
    const lastMs = (s) => (s.lastActiveDate ? new Date(s.lastActiveDate).getTime() : 0);
    if (sort === 'need') rows.sort((a, b) => lastMs(a) - lastMs(b));
    if (sort === 'ready') rows.sort((a, b) => (readinessByStudent[b.id] ?? -1) - (readinessByStudent[a.id] ?? -1));
    if (sort === 'az') rows.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    return rows;
  }, [students, sort, readinessByStudent]);

  const openStudent = (s) =>
    guardStudent(s, () => navigation.navigate('StudentDetail', { studentId: s.id, studentName: s.name }), () => refresh());

  // Pulling the page down reloads it (the InBetween mark draws with the pull).
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    lastSigRef.current = null;   // readiness is re-read even if the roster is the same
    try { await refresh(); } finally { setRefreshing(false); }
  };
  const pageRef = useRef(null);
  const pull = usePullRefresh({ refreshing, onRefresh, scrollToTop: () => pageRef.current?.scrollTo({ y: 0, animated: true }) });
  const tabBarSpace = useDomeTabBarSpace();
  const { width: W } = useWindowDimensions();
  // Scrolled past the arc: its figure comes back small, pinned under the top bar.
  const scrollY = useRef(new Animated.Value(0)).current;
  const [sortOpen, setSortOpen] = useState(false);
  const domeTop = useDomeTop();

  // What stands between a new coach and a first lesson: a studio (students find
  // their coach through it), then the mic, then a student. Requests already
  // waiting count as the way in. Only before a coach has taught: one who records
  // lessons with couples or a studio's group, with no student linked, keeps
  // Start.
  const openStudents = () => { setLinksOpen(false); navigation.navigate('STUDENTS'); };
  // The mic comes before the first lesson, not after it. Until the coach has
  // linked the folder once, nothing they record can be imported — so that step
  // takes the main button rather than sitting in a pill they may never notice,
  // and it is the only thing offered here: a lesson started before the mic is
  // linked is a lesson whose audio has nowhere to go. The + on Lessons still
  // reaches Start a lesson for a coach who has to teach anyway.
  const micSetup = isLocalMode && hasFolderAccess === false && !(la367On && la367Paired);
  const setup = !user || taught !== false ? null
    : !(user.studio_id || user.studio?.id)
      ? { icon: 'business-outline', label: 'Add your studio', hint: 'Your students find you through your studio.',
          onPress: () => navigation.navigate('CoachSettings', { open: 'studio' }) }
      // The mic before the first student: it is set up once, alone, while the
      // students come at their own pace.
      : micSetup || allStudents.length > 0 ? null
        : requests?.length
          ? { icon: 'person-add-outline', label: `Review ${requests.length} request${requests.length === 1 ? '' : 's'}`,
              hint: 'Students asked to join you. Accept them to record their lessons.', onPress: openStudents }
          : { icon: 'person-add-outline', label: 'Add a student', hint: 'Share your invite code — a student links to you with it.',
              onPress: () => { setLinksOpen(true); navigation.navigate('STUDENTS'); } };

  const total = toValidate + questions + duplicates;
  const waitingParts = [
    toValidate ? `${toValidate} to validate` : null,
    questions ? `${questions} question${questions === 1 ? '' : 's'}` : null,
    duplicates ? `${duplicates} duplicate${duplicates === 1 ? '' : 's'}` : null,
  ].filter(Boolean);
  const firstTab = toValidate ? 'focus' : questions ? 'questions' : duplicates ? 'merge' : 'focus';
  const noStudents = !bones && allStudents.length === 0;
  // The first-open motion (DC-Motion-Home): once, when the data first shows
  // (not while the bones are up), never again on a refresh or a group switch.
  // Above the early return below: a hook after it would change the hook count.
  const intro = useIntroOnce(!bones && !noStudents);

  const startLesson = async () => {
    // Local-recording mode: no audio session active during the class.
    if (isLocalMode) {
      try { await DjiFiles.stopAudioRouteMonitor?.(); } catch {}
    }
    navigation.navigate('StartClass');
  };

  // A running class isn't tied to the style being shown: its pill stays put
  // while the rest swaps. Before the first lesson, the same place walks a new
  // coach through what a lesson needs: a studio, then the mic, then a student.
  const cta = activeClass ? (
    <TouchableOpacity onPress={() => navigation.navigate('StartClass')} activeOpacity={0.88} style={st.cta}
      accessibilityRole="button" accessibilityLabel="Lesson in progress">
      <Glass radius={29} style={st.ctaFill}>
        <View style={st.liveDot} />
        <Text style={[st.ctaT, { color: Dome.fg1 }]}>Lesson in progress</Text>
        <LiveChrono startedAt={activeClass?.startedAt} style={st.liveTimer} />
      </Glass>
    </TouchableOpacity>
  ) : bones || (!!user && taught === null) ? (
    <Pulse style={st.cta}><Glass radius={29} style={st.ctaFill}><Bone w={128} h={17} r={6} style={st.boneDark} /></Glass></Pulse>
  ) : setup ? (
    <View>
      <BigGold label={setup.label} icon={<Ionicons name={setup.icon} size={18} color={Dome.onGold} />} onPress={setup.onPress} />
      <Text style={st.setupHint}>{setup.hint}</Text>
    </View>
  ) : la367Setup ? (
    <View>
      <TouchableOpacity onPress={() => navigation.navigate('La367Pair')} activeOpacity={0.88} style={st.cta}
        accessibilityRole="button" accessibilityLabel="Pair your mic">
        <View style={[st.ctaFill, st.ctaMic]}>
          <Ionicons name="bluetooth" size={18} color="#FFFFFF" />
          <Text style={[st.ctaT, { color: '#FFFFFF' }]}>Pair your mic</Text>
        </View>
      </TouchableOpacity>
      <Text style={st.setupHint}>Once. Switch the mic on and keep it next to your phone.</Text>
    </View>
  ) : micSetup ? (
    <View>
      <TouchableOpacity onPress={() => requestMicSetup?.()} activeOpacity={0.88} style={st.cta}
        accessibilityRole="button" accessibilityLabel="Set up your mic">
        <View style={[st.ctaFill, st.ctaMic]}>
          <Ionicons name="flash" size={18} color="#FFFFFF" />
          <Text style={[st.ctaT, { color: '#FFFFFF' }]}>Set up your mic</Text>
        </View>
      </TouchableOpacity>
      <Text style={st.setupHint}>Two minutes, once. After that your lessons import themselves.</Text>
    </View>
  ) : clipOffer ? (
    <View>
      <BigGold label="Start a lesson" icon={<PlayIcon size={16} />} onPress={startLesson} />
      <TouchableOpacity onPress={() => navigation.navigate('La367Pair')} accessibilityRole="button" hitSlop={8}
        style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={[st.setupHint, { color: Dome.link }]}>Set up your new clip</Text>
      </TouchableOpacity>
    </View>
  ) : (
    <BigGold label="Start a lesson" icon={<PlayIcon size={16} />} onPress={startLesson} />
  );

  const nudge = showNotifNudge ? (
    <TouchableOpacity onPress={onNotifNudgePress} activeOpacity={0.85} style={st.nudgeWrap} accessibilityRole="button">
      <Glass radius={22} style={st.nudge}>
        <Ionicons name="notifications-off-outline" size={16} color={Dome.gold} />
        <Text style={st.nudgeT} numberOfLines={1}>
          Notifications off. <Text style={st.nudgeA}>Enable upload reminders</Text>
        </Text>
        <Ionicons name="chevron-forward" size={14} color={Dome.link} />
      </Glass>
    </TouchableOpacity>
  ) : null;

  // No student yet (DX-Empty-Students): the invitation, then the one action.
  if (noStudents) {
    const emptyCta = activeClass || setup || micSetup ? cta : (
      <BigGold label="Add a student" onPress={() => { setLinksOpen(true); navigation.navigate('STUDENTS'); }} />
    );
    return (
      <View style={[st.page, { paddingBottom: tabBarSpace }]}>
        {nudge}
        <View style={st.emptyMid}>
          <Glass radius={38} style={st.emptyIcon}><PeopleIcon /></Glass>
          <Text style={st.emptyH}>No students yet</Text>
          <Text style={st.emptyB}>Send your link and they join in a minute.</Text>
        </View>
        <View style={st.emptyFoot}>{emptyCta}</View>
      </View>
    );
  }

  const compactOpacity = scrollY.interpolate({ inputRange: [110, 150], outputRange: [0, 1], extrapolate: 'clamp' });

  return (
    <View style={st.page}>
      <View pointerEvents="none" style={st.pullLogo}>
        <PullLogo ref={pull.logoRef} refreshing={refreshing} />
      </View>
      <Animated.ScrollView
        ref={pageRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: Math.max(124, tabBarSpace + 24) }}
        showsVerticalScrollIndicator={false}
        {...pull.scrollProps}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: true,
          listener: pull.scrollProps.onScroll,
        })}
        refreshControl={pull.ios ? undefined : (
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Dome.gold} colors={[Dome.gold]} />
        )}
      >
        {nudge}

        {/* ── Group readiness, ten weeks of practice ── */}
        <ReadinessArc percent={groupReadiness} count={students.length} W={W} bones={bones} intro={intro} />
        <PracticeChart weeks={groupWeeks} width={W - 44} bones={bones} intro={intro} />

        {/* ── What's waiting on the coach ── */}
        {bones ? (
          <Pulse style={st.waitWrap}>
            <DomeCard contentStyle={st.waitIn}><Bone w={24} h={30} r={6} style={st.boneDark} /><Bone w="50%" h={12} r={4} style={st.boneDark} /></DomeCard>
          </Pulse>
        ) : (
          <DomeCard
            style={st.waitWrap}
            contentStyle={st.waitIn}
            onPress={() => navigation.navigate('ActionNeeded', { tab: firstTab })}
            accessibilityLabel={total ? `${total} need you: ${waitingParts.join(', ')}` : 'Nothing waiting on you'}
          >
            <RollNumber value={total} style={st.waitN} lineHeight={36} intro={intro} timing={WAIT_ROLL} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={st.waitT} numberOfLines={1}>{total ? 'need you' : 'Nothing waiting'}</Text>
              <Text style={[st.meta, { marginTop: 2 }]} numberOfLines={1}>
                {total ? waitingParts.join(' · ') : 'No focus point, question or duplicate'}
              </Text>
            </View>
            <View style={st.go}><ArrowUpRight size={12} /></View>
          </DomeCard>
        )}

        <View style={st.ctaWrap}>{cta}</View>

        {/* ── Students, sortable ── */}
        <View style={st.sort}>
          {bones
            ? <Pulse><Bone w={90} h={14} r={4} style={st.boneDark} /></Pulse>
            : <Text style={[DomeText.h2, { flexShrink: 1 }]} numberOfLines={1}>{students.length} student{students.length === 1 ? '' : 's'}</Text>}
          {sortOpen ? (
            <View style={st.chips} accessibilityRole="radiogroup" accessibilityLabel="Sort students">
              {SORTS.map(([key, label]) => (
                <TouchableOpacity
                  key={key}
                  style={[st.chip, sort === key && st.chipOn]}
                  onPress={() => { setSort(key); setSortOpen(false); }}
                  activeOpacity={0.75}
                  hitSlop={{ top: 6, bottom: 6 }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: sort === key }}
                >
                  <Text style={[st.chipT, sort === key && st.chipTOn]} numberOfLines={1}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : (
            <GlassIconButton label="Sort students" iconNode={<SortIcon />} onPress={() => setSortOpen(true)} />
          )}
        </View>

        <View style={st.grid}>
          {bones ? (
            [0, 1].map((r) => (
              <View key={r} style={st.gridRow}>
                <View style={st.cell}><SquareBones /></View>
                <View style={st.cell}><SquareBones /></View>
              </View>
            ))
          ) : sorted.length === 0 ? (
            <Text style={st.empty}>
              {`No ${styleFilter === 'ballroom' ? 'Ballroom' : 'Latin'} students yet.`}
            </Text>
          ) : (
            <FadeIn style={{ gap: 10 }}>
              {pairs(sorted).map((row, r) => (
                <View key={row[0].id} style={st.gridRow}>
                  {row.map((s, c) => (
                    <View key={s.id} style={st.cell}>
                      <StudentSquare s={s} readiness={readinessByStudent[s.id] ?? null} onPress={() => openStudent(s)} intro={intro} order={r * 2 + c} />
                    </View>
                  ))}
                  {row.length === 1 ? <View style={st.cell} /> : null}
                </View>
              ))}
            </FadeIn>
          )}
        </View>
      </Animated.ScrollView>

      {/* Scrolled: the readiness, small, pinned under the top bar on its own
          piece of the page's ground (DC-CoachHome-Scrolled). */}
      <Animated.View pointerEvents="none" style={[st.compact, { opacity: compactOpacity }]}>
        <MaskedView
          style={StyleSheet.absoluteFill}
          maskElement={
            <View style={{ flex: 1 }}>
              <View style={{ flex: 0.8, backgroundColor: '#000' }} />
              <LinearGradient colors={['#000', 'transparent']} style={{ flex: 0.2 }} />
            </View>
          }
        >
          <View style={{ flex: 1, overflow: 'hidden' }}>
            <View style={{ position: 'absolute', left: 0, right: 0, top: -(domeTop + 44), height: 844 }}>
              <DomeBackground />
            </View>
          </View>
        </MaskedView>
        <View style={st.compactIn}>
          <View style={st.compactRow}>
            <View style={st.compactNumRow}>
              <Text style={st.compactNum} allowFontScaling={false}>{groupReadiness}</Text>
              <Text style={st.compactPct}>%</Text>
            </View>
            <Text style={st.compactSub} numberOfLines={1}>
              group readiness · {students.length} student{students.length === 1 ? '' : 's'}
            </Text>
          </View>
          <View style={st.compactBar}>
            <LinearGradient
              colors={['rgba(255,255,255,0.46)', 'rgba(255,255,255,0.46)', 'rgba(255,255,255,0)']}
              locations={[0, 0.8, 1]}
              start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
              style={st.compactTrack}
            />
            <View style={[st.compactGlow, { width: `${groupReadiness}%` }]}>
              <LinearGradient colors={['rgba(232,181,48,0)', Dome.gold]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
            </View>
            <LinearGradient
              colors={['rgba(232,181,48,0.18)', Dome.gold, Dome.goldSoft]}
              locations={[0, 0.5, 1]}
              start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
              style={[st.compactFill, { width: `${groupReadiness}%` }]}
            />
          </View>
        </View>
      </Animated.View>

      {/* The page fades out above the floating tab bar. */}
      <LinearGradient
        colors={['rgba(5,7,11,0)', 'rgba(5,7,11,0.92)', Dome.bg]}
        locations={[0, 0.62, 1]}
        style={st.fade}
        pointerEvents="none"
      />
    </View>
  );
}

// "N need you" rolls in 1400→2000 ms.
const WAIT_ROLL = (i) => ({ delay: 1400 + 40 * i, duration: 600 + 80 * i });

function pairs(rows) {
  const out = [];
  for (let i = 0; i < rows.length; i += 2) out.push(rows.slice(i, i + 2));
  return out;
}

const st = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'transparent' },
  pullLogo: { position: 'absolute', top: (PULL_REST - 27) / 2, left: 0, right: 0, alignItems: 'center' },
  meta: DomeText.meta,
  boneDark: { backgroundColor: 'rgba(255,255,255,0.10)' },

  nudgeWrap: { marginHorizontal: Dome.side, marginTop: 8 },
  nudge: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 44, paddingHorizontal: 16 },
  nudgeT: { flex: 1, fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  nudgeA: { fontFamily: Fonts.medium, color: Dome.gold },

  // Readiness arc
  arcFig: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  // iOS sets Michroma ~10pt higher in its line than CSS does.
  arcNumRow: { flexDirection: 'row', alignItems: 'flex-start', transform: [{ translateX: -2 }, { translateY: 10 }] },
  arcNum: { fontFamily: DomeType.numeric, fontSize: 58, lineHeight: 60, letterSpacing: -2.5, color: Dome.fg1, fontVariant: ['tabular-nums'] },
  // CSS: absolute at left 100% + 6, top 6 — it doesn't move the number off centre.
  arcPctBox: { width: 0, height: 60 },
  arcPct: { position: 'absolute', left: 6, top: -4, width: 40, fontFamily: Fonts.regular, fontSize: 22, color: Dome.link },
  arcSub: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, letterSpacing: 0.3, color: Dome.fg2, marginTop: 4 },

  // Practice chart
  chartWrap: { paddingHorizontal: 22, paddingTop: 14 },
  chartFoot: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },

  // What's waiting
  waitWrap: { marginHorizontal: Dome.side, marginTop: 24 },
  waitIn: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 15, paddingBottom: 15, paddingLeft: 21, paddingRight: 15 },
  waitN: { fontFamily: Fonts.medium, fontSize: 34, lineHeight: 36, color: Dome.fg1 },
  waitT: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  go: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },

  // The gold action
  ctaWrap: { marginHorizontal: Dome.side, marginTop: 14 },
  cta: {
    height: 58, borderRadius: 29,
    shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 15, shadowOffset: { width: 0, height: 14 },
  },
  ctaFill: { height: 58, borderRadius: 29, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 20 },
  ctaRim: { ...StyleSheet.absoluteFillObject, borderRadius: 29, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.5)' },
  ctaT: { fontFamily: Fonts.semiBold, fontSize: 18, color: Dome.onGold },
  // The one action that isn't gold: linking the mic is the only thing that can
  // quietly cost a coach a whole lesson's audio.
  ctaMic: { backgroundColor: '#C93838' },
  setupHint: { ...DomeText.meta, textAlign: 'center', paddingHorizontal: 12, marginTop: 9 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Dome.danger },
  liveTimer: { fontFamily: Fonts.semiBold, fontSize: 16, color: Dome.gold, fontVariant: ['tabular-nums'] },

  // Sort row
  sort: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 18, paddingLeft: 22, paddingRight: 16, height: 44 },
  chips: { flexDirection: 'row', gap: 5, flexShrink: 0 },
  chip: { height: 32, paddingHorizontal: 10, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)', alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  chipT: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg1 },
  chipTOn: { fontFamily: Fonts.medium, color: '#000000' },

  // Student squares
  grid: { paddingHorizontal: Dome.side, paddingTop: 10, gap: 10 },
  gridRow: { flexDirection: 'row', gap: 10, alignItems: 'stretch' },
  cell: { flex: 1, minWidth: 0 },
  square: { flex: 1, minHeight: 148 },
  // +1 on each side: DomeCard draws its 1px rim over the content.
  sqIn: { flex: 1, paddingTop: 15, paddingRight: 15, paddingBottom: 17, paddingLeft: 21 },
  sqHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  sqName: { flex: 1, minWidth: 0, fontFamily: Fonts.medium, fontSize: 16, lineHeight: 19, color: Dome.fg1 },
  sqPctRow: { marginTop: 'auto', flexDirection: 'row', alignItems: 'baseline', gap: 4, transform: [{ translateY: 2 }] },
  sqPct: { fontFamily: Fonts.medium, fontSize: 30, lineHeight: 32, color: Dome.fg1 },
  sqPctSign: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  sqBar: { height: 4, borderRadius: 2, marginTop: 8, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' },
  sqBarFill: { height: 4, borderRadius: 2, backgroundColor: '#FFFFFF' },
  sqMetaRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8 },
  sqDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#FFFFFF', marginRight: 7 },
  sqMeta: { flexShrink: 1 },

  empty: { paddingTop: 24, textAlign: 'center', ...DomeText.bodySecondary },

  // Scrolled header
  compact: { position: 'absolute', left: 0, right: 0, top: 0, height: 124 },
  compactIn: { paddingTop: 12, paddingHorizontal: 22 },
  compactRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', transform: [{ translateY: 4.5 }] },
  compactNumRow: { flexDirection: 'row', alignItems: 'baseline', gap: 5 },
  compactNum: { fontFamily: DomeType.numeric, fontSize: 32, lineHeight: 36, letterSpacing: -1, color: Dome.fg1 },
  compactPct: { fontFamily: Fonts.regular, fontSize: 16, color: Dome.link },
  compactSub: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2, flexShrink: 1 },
  compactBar: { height: 5, marginTop: 8 },
  compactTrack: { position: 'absolute', left: 0, right: 0, top: 2, height: 1 },
  compactGlow: { position: 'absolute', left: 0, top: -3, height: 11, borderRadius: 6, opacity: 0.3, overflow: 'hidden' },
  compactFill: { position: 'absolute', left: 0, top: 0, height: 5, borderRadius: 3 },

  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 140 },

  // No student yet
  emptyMid: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 34 },
  emptyIcon: { width: 76, height: 76, alignItems: 'center', justifyContent: 'center' },
  emptyH: { marginTop: 24, fontFamily: Fonts.medium, fontSize: 26, lineHeight: 32, letterSpacing: -0.3, color: Dome.fg1, textAlign: 'center' },
  emptyB: { marginTop: 8, fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: Dome.fg2, textAlign: 'center' },
  emptyFoot: { paddingHorizontal: Dome.side, paddingBottom: 12 },
});
