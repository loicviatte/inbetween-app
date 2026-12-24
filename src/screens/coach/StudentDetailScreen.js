import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Pressable,
  Alert,
  useWindowDimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient as SvgLinear, Stop, Path } from 'react-native-svg';
import { Fonts } from '../../theme';
import { Dome, DomeType } from '../../theme/dome';
import { DomeBackground, DomeCard, Glass, GlassIconButton, useDomeTop } from '../../components/dome';
import { ArrowUpRight, Caret, ChevronLeft } from '../../components/dome/icons';
import { supabase } from '../../services/supabase/client';
import { showVerificationPopup, showAgeReviewPopup } from '../../utils/studentLock';
import { coachReviewPending } from '../../services/ageCheck';
import {
  getCoachStudentDetail,
  getStudentFocusPoints,
  getStudentRecentActivity,
  getStudentQuestions,
  getStudentLastClassDate,
  getPendingFocusPoints,
  approveFocusPoint,
  editAndApproveFocusPoint,
  rejectPendingFocusPoint,
  updateFocusPoint,
  getReconcileNeeded,
  applyReconcile,
  getLockedBonusPoints,
} from '../../storage/coachStorage';
import { moreFocus, getFocusLevel } from '../../services/focusLevels';
import { BonusCard, FocusSettingRow } from '../../components/morefocus/coach/CoachBonus';
import FocusLevelSheet from '../../components/morefocus/coach/FocusLevelSheet';
import PendingFocusCard from '../../components/coach/PendingFocusCard';
import { LessonsToValidate } from '../../components/coach/LessonsToValidate';
import { coachHasFocusTab, getLessonsToValidate } from '../../services/lessons/focusTab';
import RejectFocusSheet from '../../components/coach/RejectFocusSheet';
import ReconcileFocusSheet from '../../components/coach/ReconcileFocusSheet';
import MergeCompareCard from '../../components/coach/MergeCompareCard';
import { getNotifications } from '../../storage/notificationsStorage';
import { getUser, getLessonReadiness } from '../../storage/storage';
import { categoryFromStyle } from '../../utils/danceCategory';
import FocusPointEditSheet from '../../components/FocusPointEditSheet';
import QuestionSheet, { splitFocusTag } from '../../components/coach/QuestionSheet';
import { StyleMenu } from '../../components/StyleTitle';
import { Pulse, FadeIn } from '../../components/GroupSwitchSkeleton';
import { useIntroOnce, RollNumber, IntroBarFill, AnimatedPath, useDrawOffset } from '../../components/motion/coachMotion';
import { useCoachData } from '../../context/CoachDataContext';
import { NextCompetitionCard } from '../../components/competitions/coach';
import { useNextCompetition } from '../../components/competitions/data';
import { daysAgo, dayLabel, agoLabel } from '../../utils/dates';

// ─── Coach ▸ Student (Dome · DC-StudentDetail) ──────────────────────────────
// One page: how ready they are for the next private (the arc, sessions since
// and minutes left), what's waiting on the coach (to validate, questions,
// duplicates — each tile folds open onto its cards; too many focus points), the
// focus points from the last private, and every practice since that lesson
// down to the lesson itself. CoupleDetailScreen reuses the pieces below.

const STYLE_NAME = { latin: 'Latin', ballroom: 'Ballroom' };
const RED = '#FF6B5E';
const ZERO = '#A0A3AB';

// ── Helpers ─────────────────────────────────────────────────────────────────

function initialsOf(name) {
  const w = (name || '').trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] || '?') + (w[1]?.[0] || '')).toUpperCase();
}

// No LayoutAnimation (it misbehaves on the new architecture): lists just change.
function animateNext() {}

// The merge-request rows for this student, each with both focus points in full
// for the side-by-side card.
async function loadMergeRequests(studentId) {
  const { data: merges, error } = await supabase
    .from('merge_requests')
    .select('id, student_id, focus_a, focus_b, status, created_at')
    .eq('student_id', studentId)
    .eq('status', 'pending_coach')
    .order('created_at', { ascending: false });
  if (error) throw error;
  const mrList = merges || [];
  if (mrList.length === 0) return [];
  const fpIds = [...new Set(mrList.flatMap((mr) => [mr.focus_a, mr.focus_b]))];
  const { data: fpRows } = await supabase
    .from('focus_points')
    .select('id, name, user_id, subtitle, context, dance, drill, tier, category, created_at, class_input_id, source_class_input_id')
    .in('id', fpIds);
  const fpMap = Object.fromEntries((fpRows || []).map((f) => [f.id, f]));
  return mrList.map((mr) => ({
    ...mr,
    focusA: fpMap[mr.focus_a] || null,
    focusB: fpMap[mr.focus_b] || null,
    focusAName: fpMap[mr.focus_a]?.name || '?',
    focusBName: fpMap[mr.focus_b]?.name || '?',
  }));
}

// ── Shared pieces (also used by CoupleDetailScreen) ─────────────────────────

// A dark loading bone.
export function DBone({ w, h, r = 5, style }) {
  return <View style={[{ width: w, height: h, borderRadius: r, backgroundColor: 'rgba(255,255,255,0.08)' }, style]} />;
}

// The 30pt "open" circle with the up-right arrow.
export function ArrowCircle() {
  return (
    <View style={d.arrow}>
      <ArrowUpRight size={12} color={Dome.fg1} />
    </View>
  );
}

// Back, the name with its style line (a menu for a coach teaching both), the avatar.
export function DetailTop({ onBack, title, sub, canSwitch, category, onSelect, initials, photo }) {
  const btnRef = useRef(null);
  const [menu, setMenu] = useState(null);
  const openMenu = () => btnRef.current?.measureInWindow((x, y, w, h) => setMenu({ x, y: y + h + 8 }));
  const subTxt = <Text style={d.topSub} numberOfLines={1}>{sub}</Text>;
  return (
    <View style={d.top}>
      <GlassIconButton
        iconNode={<ChevronLeft size={18} color={Dome.fg1} />}
        onPress={onBack}
        label="Back to students"
      />
      <View style={d.topMid}>
        <Text style={d.topTitle} numberOfLines={1} accessibilityRole="header">{title}</Text>
        {!!sub && (canSwitch ? (
          <TouchableOpacity
            ref={btnRef}
            onPress={openMenu}
            activeOpacity={0.6}
            style={d.topSubBtn}
            hitSlop={{ top: 10, bottom: 10, right: 16 }}
            accessibilityRole="button"
            accessibilityLabel={`${sub}. Change style`}
          >
            {subTxt}
            <Caret size={8} color={Dome.fg2} />
          </TouchableOpacity>
        ) : subTxt)}
      </View>
      <Glass radius={22} style={d.me}>
        {photo ? (
          <Image source={{ uri: photo }} style={d.mePhoto} />
        ) : (
          <Text style={d.meT}>{initials}</Text>
        )}
      </Glass>
      {canSwitch ? (
        <StyleMenu at={menu} value={category} onSelect={onSelect} onClose={() => setMenu(null)} />
      ) : null}
    </View>
  );
}

// The arc (DC-StudentDetail): a faint 250pt-radius line across the page, the
// gold share of it lit with a glow, and the number under it.
// Drawn for a 390pt screen; every measure scales with the width so wider phones
// keep the dome's top (and its glow) inside the box.
const ARC0 = { x0: 16, y: 101.5, r: 250, h: 150 };
// With `intro` (first open, DC-Motion-Student): the gold share draws 300→1500 ms
// and the figure's digits roll in 300→1280 / 340→1400 ms. Without it, static.
const READY_ROLL = (i) => ({ delay: 300 + 40 * i, duration: 980 + 80 * i });
const BIG_TEXT_PROPS = { allowFontScaling: false };

// The lit share and its glow, drawn along the arc (lit = its length).
function ReadyLit({ d: path, lit, intro }) {
  const offset = useDrawOffset(intro, 300, 1200, lit);
  const dash = [lit, lit + 20];
  return (
    <>
      {[16, 11].map((w) => (
        <AnimatedPath key={w} d={path} fill="none" stroke="url(#arcGold)" strokeWidth={w} strokeLinecap="round" opacity={0.06} strokeDasharray={dash} strokeDashoffset={offset} />
      ))}
      <AnimatedPath d={path} fill="none" stroke="url(#arcGold)" strokeWidth={5} strokeLinecap="round" strokeDasharray={dash} strokeDashoffset={offset} />
    </>
  );
}

export function ReadyArc({ percent, plus = false, label = 'ready for next private', intro = null }) {
  const { width } = useWindowDimensions();
  const k = width / 390;
  const ARC = { x0: ARC0.x0 * k, y: ARC0.y * k, r: ARC0.r * k };
  const H = ARC0.h * k;
  const x1 = width - ARC.x0;
  const half = (x1 - ARC.x0) / 2;
  const cx = ARC.x0 + half;
  const cy = ARC.y + Math.sqrt(Math.max(0, ARC.r * ARC.r - half * half));
  const a0 = Math.atan2(ARC.y - cy, ARC.x0 - cx);
  const a1 = Math.atan2(ARC.y - cy, x1 - cx);
  const p = percent == null ? 0 : Math.max(0, Math.min(100, percent)) / 100;
  const a = a0 + (a1 - a0) * p;
  const ex = cx + ARC.r * Math.cos(a);
  const ey = cy + ARC.r * Math.sin(a);
  const full = `M ${ARC.x0} ${ARC.y} A ${ARC.r} ${ARC.r} 0 0 1 ${x1} ${ARC.y}`;
  const lit = `M ${ARC.x0} ${ARC.y} A ${ARC.r} ${ARC.r} 0 0 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`;
  const gx2 = ex; // the gold gradient runs to where the lit arc ends
  return (
    <View style={[d.arcBox, { width, height: H }]} accessible accessibilityRole="image"
      accessibilityLabel={percent == null ? 'No readiness yet' : `Ready for next private ${percent} percent${plus ? ' plus bonus' : ''}`}>
      <Svg width={width} height={H} style={{ overflow: 'visible' }}>
        <Defs>
          <SvgLinear id="arcLine" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={width} y2="0">
            <Stop offset="0" stopColor="#ffffff" stopOpacity="0" />
            <Stop offset="0.16" stopColor="#ffffff" stopOpacity="0.46" />
            <Stop offset="0.84" stopColor="#ffffff" stopOpacity="0.46" />
            <Stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </SvgLinear>
          <SvgLinear id="arcGold" gradientUnits="userSpaceOnUse" x1={ARC.x0} y1="0" x2={Math.max(ARC.x0 + 1, gx2)} y2="0">
            <Stop offset="0" stopColor="#e8b530" stopOpacity="0" />
            <Stop offset="0.45" stopColor="#f0c24a" stopOpacity="0.6" />
            <Stop offset="1" stopColor="#f9df9b" stopOpacity="1" />
          </SvgLinear>
        </Defs>
        <Path d={full} fill="none" stroke="url(#arcLine)" strokeWidth={1} />
        {p > 0 && intro ? (
          <ReadyLit d={lit} lit={ARC.r * Math.abs(a - a0) + 1} intro={intro} />
        ) : p > 0 ? (
          <>
            {/* The glow: a blurred 16pt stroke at 50%, as widening faint strokes. */}
            {[16, 11].map((w) => (
              <Path key={w} d={lit} fill="none" stroke="url(#arcGold)" strokeWidth={w} strokeLinecap="round" opacity={0.06} />
            ))}
            <Path d={lit} fill="none" stroke="url(#arcGold)" strokeWidth={5} strokeLinecap="round" />
          </>
        ) : null}
      </Svg>
      <View style={[d.arcText, { top: 60 * k }]} pointerEvents="none">
        <View style={d.bigWrap}>
          {intro && percent != null ? (
            <RollNumber value={percent} style={d.big} lineHeight={76} intro={intro} timing={READY_ROLL} textProps={BIG_TEXT_PROPS} />
          ) : (
            <Text style={d.big} allowFontScaling={false}>{percent == null ? '—' : percent}</Text>
          )}
          {percent != null && plus ? (
            <Text style={d.bigPctPlus} numberOfLines={1}><Text style={d.plus}>+</Text>%</Text>
          ) : percent != null ? <Text style={d.bigPct}>%</Text> : null}
        </View>
        <Text style={d.arcLabel}>{label}</Text>
      </View>
    </View>
  );
}

// Two figures between hairlines: sessions since, minutes left.
export function Figures({ left, right }) {
  const cell = (f) => (
    <View style={d.figCell}>
      <View style={d.figTop}>
        <Text style={d.figN}>{f.n}</Text>
        {f.unit ? <Text style={d.figU}>{f.unit}</Text> : null}
      </View>
      <Text style={d.figL} numberOfLines={1}>{f.label}</Text>
    </View>
  );
  return (
    <View style={d.fig}>
      {cell(left)}
      <View style={d.figLine} />
      {cell(right)}
    </View>
  );
}

// A tile of what's waiting: the count (red when it's to validate), the open circle, the label.
export function Tile({ n, label, alert, open, onPress }) {
  const zero = !n;
  return (
    <DomeCard
      style={[d.tile, open && d.tileOpen]}
      contentStyle={d.tileIn}
      onPress={zero ? undefined : onPress}
      accessibilityLabel={`${n} ${label}`}
    >
      <View style={d.tileTop}>
        <Text style={[d.tileN, zero ? { color: ZERO } : alert && { color: RED }]}>{n}</Text>
        {!zero ? <ArrowCircle /> : null}
      </View>
      <Text style={[d.tileL, zero && { color: ZERO }]} numberOfLines={1}>{label}</Text>
    </DomeCard>
  );
}

export function SectionTitle({ title, right }) {
  return (
    <View style={d.sh}>
      <Text style={d.shT}>{title}</Text>
      {right ? <Text style={d.shR} numberOfLines={1}>{right}</Text> : null}
    </View>
  );
}

// The focus points card: name, a bar of how far they've got, "x of y".
// With `intro` (first open): each bar fills from the left, 1300 ms + 140 ms a
// row, 650 ms each.
export function FocusCard({ rows, onPress, intro = null }) {
  return (
    <DomeCard style={d.cardM}>
      {rows.map((f, i) => {
        const ratio = f.target > 0 ? Math.min(1, (f.done || 0) / f.target) : 0;
        const complete = f.target > 0 && (f.done || 0) >= f.target;
        const body = (
          <>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={d.fpName} numberOfLines={2}>{f.name}</Text>
              <View style={d.fpBarRow}>
                <View style={d.fpTrack}>
                  {intro
                    ? <IntroBarFill style={[d.fpFill, { width: `${ratio * 100}%` }]} intro={intro} delay={1300 + 140 * Math.min(i, 9)} duration={650} />
                    : <View style={[d.fpFill, { width: `${ratio * 100}%` }]} />}
                </View>
                <Text style={[d.fpOf, complete && { color: Dome.fg1 }]}>{f.progress}</Text>
              </View>
            </View>
            {onPress ? (
              <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={Dome.fg2} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M9 5l7 7-7 7" />
              </Svg>
            ) : null}
          </>
        );
        return (
          <View key={f.id || i}>
            {i > 0 ? <View style={d.fpLine} /> : null}
            {onPress ? (
              <Pressable onPress={() => onPress(f)} style={({ pressed }) => [d.fp, i === 0 && d.fpFirst, i === rows.length - 1 && d.fpLast, pressed && { opacity: 0.7 }]}
                accessibilityRole="button" accessibilityLabel={`${f.name}, ${f.progress}`}>
                {body}
              </Pressable>
            ) : (
              <View style={[d.fp, i === 0 && d.fpFirst, i === rows.length - 1 && d.fpLast]}>{body}</View>
            )}
          </View>
        );
      })}
    </DomeCard>
  );
}

// Practice since the lesson: a line of white dots, the day, the focus, the minutes.
export function Timeline({ items }) {
  if (!items.length) return null;
  return (
    <View style={d.tl}>
      {items.length > 1 ? (
        <LinearGradient colors={['rgba(255,255,255,0.5)', 'rgba(255,255,255,0.12)']} style={d.tlLine} pointerEvents="none" />
      ) : null}
      {items.map((x, i) => (
        <View key={x.key || i} style={d.tlRow}>
          <View style={d.tlDot} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={d.tlLabel} numberOfLines={1}>{x.label}</Text>
            <Text style={d.tlTitle} numberOfLines={2}>{x.title}</Text>
          </View>
          {x.detail ? <Text style={d.tlMin}>{x.detail}</Text> : null}
        </View>
      ))}
    </View>
  );
}

// The last lesson, at the foot of the timeline.
export function LessonCard({ label, title, detail, onPress }) {
  return (
    <DomeCard style={d.cardM} contentStyle={d.lesson} onPress={onPress} accessibilityLabel={`${label}. ${title}`}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={d.lessonL} numberOfLines={1}>{label}</Text>
        <Text style={d.lessonT} numberOfLines={2}>{title}</Text>
        {!!detail && <Text style={d.lessonD} numberOfLines={1}>{detail}</Text>}
      </View>
      {onPress ? <ArrowCircle /> : null}
    </DomeCard>
  );
}

function QuestionRow({ q, first, onAnswer }) {
  // The focus it was asked from reads better as a line of its own than as a
  // tag trailing the question.
  const { text, focusName } = splitFocusTag(q.message);
  return (
    <View>
      {!first ? <View style={d.qLine} /> : null}
      <Pressable onPress={onAnswer} style={({ pressed }) => [d.qRow, pressed && { opacity: 0.7 }]}
        accessibilityRole="button" accessibilityLabel={`Question: ${q.message}. Answer`}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={d.qText}>{text || q.message}</Text>
          <Text style={d.qMeta} numberOfLines={1}>{[agoLabel(q.created_at), focusName].filter(Boolean).join(' · ')}</Text>
        </View>
        <ArrowCircle />
      </Pressable>
    </View>
  );
}

// The page frame of a coach detail: the ground, the top bar, a scroll.
export function DetailFrame({ top, children }) {
  const domeTop = useDomeTop();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: Dome.bg }}>
      <DomeBackground />
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: domeTop, paddingBottom: Math.max(insets.bottom, 20) + 44 }}
        showsVerticalScrollIndicator={false}
      >
        {top}
        {children}
      </ScrollView>
    </View>
  );
}

function StudentDetailSkeleton({ name, onBack }) {
  return (
    <DetailFrame top={<DetailTop onBack={onBack} title={name || ' '} initials={initialsOf(name)} />}>
      <Pulse style={{ alignItems: 'center', paddingTop: 62, gap: 12 }}>
        <DBone w={140} h={56} r={10} />
        <DBone w={170} h={14} r={5} />
      </Pulse>
      <Pulse style={{ paddingHorizontal: 22, paddingTop: 44 }}>
        <DBone w="100%" h={68} r={8} />
      </Pulse>
      <Pulse style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 20 }}>
        {[0, 1, 2].map((i) => <DBone key={i} w={undefined} h={88} r={28} style={{ flex: 1 }} />)}
      </Pulse>
      <Pulse style={{ paddingHorizontal: 16, paddingTop: 58 }}>
        <DBone w="100%" h={150} r={28} />
      </Pulse>
    </DetailFrame>
  );
}

// ── Screen ──────────────────────────────────────────────────────────────────
export default function StudentDetailScreen({ route, navigation }) {
  const { studentId, studentName } = route.params;
  // The student's next competition (CP-C-Student): none until the competition
  // data is wired, so the page is unchanged today.
  const nextCompetition = useNextCompetition(studentId);
  // Every other way in (a feed, a notification, a deep link) lands here: a
  // student still waiting on their age check turns the coach straight back.
  useEffect(() => {
    let alive = true;
    supabase.from('users').select('age_check').eq('id', studentId).maybeSingle().then(({ data }) => {
      if (!alive || data?.age_check !== 'minor_pending') return;
      const back = () => { if (navigation.canGoBack()) navigation.goBack(); };
      coachReviewPending(studentId).catch(() => false).then((pending) => {
        if (!alive) return;
        if (pending) showAgeReviewPopup({ id: studentId, name: studentName }, (r) => { if (r !== 'unlocked') back(); });
        else showVerificationPopup(studentName, back);
      });
    });
    return () => { alive = false; };
  }, [studentId]);

  const { refresh: refreshCoachData, getOrFetch, invalidateCache, styleFilter } = useCoachData();
  const [profile, setProfile] = useState(null);
  const [focusPoints, setFocusPoints] = useState([]);
  const [activity, setActivity] = useState([]);
  const [questions, setQuestions] = useState([]);
  const [pendingFPs, setPendingFPs] = useState([]);
  // With the Focus points tab, "To validate" lists this dancer's lessons: points
  // are approved and sent from the lesson. null = the old cards.
  const [lessonsHere, setLessonsHere] = useState(null);
  useFocusEffect(useCallback(() => {
    let on = true;
    coachHasFocusTab()
      .then((has) => (has ? getLessonsToValidate() : null))
      .then((ls) => { if (on) setLessonsHere(ls && ls.filter((l) => l.studentIds.includes(studentId))); })
      .catch(() => {});
    return () => { on = false; };
  }, [studentId]));
  const [reconcileGroup, setReconcileGroup] = useState(null);
  const [showReconcile, setShowReconcile] = useState(false);
  const [mergeRequests, setMergeRequests] = useState([]);
  const [lastClassDate, setLastClassDate] = useState(null);
  const [readiness, setReadiness] = useState(null);
  // The style readiness is read for. A one-style coach is fixed to theirs; a
  // coach who teaches both starts on the header group they had picked and can
  // switch from the title (for a student who dances both).
  const [viewCategory, setViewCategory] = useState(null);
  const [isDualCoach, setIsDualCoach] = useState(false);
  const viewCategoryRef = useRef(null);
  const [loading, setLoading] = useState(true);

  const [open, setOpen] = useState(null); // which action card is unfolded
  const [expandedPendingFpId, setExpandedPendingFpId] = useState(null);
  const [editingPendingFp, setEditingPendingFp] = useState(null);
  const [rejectingPendingFp, setRejectingPendingFp] = useState(null);
  const [activeQuestion, setActiveQuestion] = useState(null);
  const [questionSheetVisible, setQuestionSheetVisible] = useState(false);
  const [questionReply, setQuestionReply] = useState(''); // survives closing and reopening the same question
  const [editingFocus, setEditingFocus] = useState(null);
  const [lessonMinutes, setLessonMinutes] = useState(null);
  const [lessonCount, setLessonCount] = useState(null); // every lesson logged for them
  // More focus points: still-locked bonus rows, and the coach's setting (null on
  // a server without the setting columns → no row).
  const [lockedBonus, setLockedBonus] = useState([]);
  const [focusSetting, setFocusSetting] = useState(null);
  const [settingOpen, setSettingOpen] = useState(false);

  const toggle = (key) => { animateNext(); setOpen((o) => (o === key ? null : key)); };

  // One write at a time (a double tap never fires twice); a failure says so.
  const busyRef = useRef(false);
  async function runWrite(fn, failTitle = 'Could not save') {
    if (busyRef.current) return false;
    busyRef.current = true;
    try {
      await fn();
      return true;
    } catch (e) {
      Alert.alert(failTitle, e?.message && !/fetch|network/i.test(e.message) ? e.message : 'Check your connection and try again.');
      return false;
    } finally {
      busyRef.current = false;
    }
  }

  function handleApprovePendingFp(fpId) {
    return runWrite(async () => {
      await approveFocusPoint(fpId);
      setPendingFPs((prev) => prev.filter((fp) => fp.id !== fpId));
      refreshCoachData();
    }, 'Could not approve');
  }

  async function handleConfirmRejectPendingFp(reason) {
    const target = rejectingPendingFp;
    if (!target) return;
    await runWrite(async () => {
      await rejectPendingFocusPoint({
        fpId: target.id,
        studentId: target.user_id ?? studentId,
        fpName: target.name,
        reason,
      });
      setPendingFPs((prev) => prev.filter((fp) => fp.id !== target.id));
      setRejectingPendingFp(null);
      refreshCoachData();
    }, 'Could not decline');
  }

  async function handleSavePendingFpEdit(fpId, updates) {
    // On failure the edit sheet stays open with the coach's text.
    await runWrite(async () => {
      await editAndApproveFocusPoint(fpId, updates);
      setPendingFPs((prev) => prev.filter((fp) => fp.id !== fpId));
      setEditingPendingFp(null);
      refreshCoachData();
    }, 'Could not approve');
  }

  function handleMerge(mr) {
    return runWrite(async () => {
      // Re-anchor focus_a to focus_b's class so readiness sees the merge in
      // the current private (mirrors ActionNeededScreen).
      const a = mr.focusA;
      const b = mr.focusB;
      if (a && b?.class_input_id) {
        const { error } = await supabase
          .from('focus_points')
          .update({
            class_input_id: b.class_input_id,
            source_class_input_id: a.source_class_input_id ?? a.class_input_id ?? b.class_input_id,
          })
          .eq('id', mr.focus_a);
        if (error) throw error;
      }
      const { error: delErr } = await supabase.from('focus_points').update({ is_deleted: true, status: 'past' }).eq('id', mr.focus_b);
      if (delErr) throw delErr;
      const { error: mrErr } = await supabase.from('merge_requests').update({ status: 'merged', resolved_at: new Date().toISOString(), resolved_by: 'coach' }).eq('id', mr.id);
      if (mrErr) throw mrErr;
      setMergeRequests((prev) => prev.filter((m) => m.id !== mr.id));
      refreshCoachData();
    }, 'Could not merge');
  }

  function handleKeepBoth(mr) {
    return runWrite(async () => {
      // The newer one goes through normal review instead of vanishing.
      const a = mr.focusA;
      const b = mr.focusB;
      const olderFirst = a && b && new Date(a.created_at) <= new Date(b.created_at);
      const incoming = olderFirst ? b : a;
      if (incoming) {
        const deadline = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
        const { error } = await supabase
          .from('focus_points')
          .update({ status: 'pending_coach', coach_review_deadline: deadline })
          .eq('id', incoming.id);
        if (error) throw error;
      }
      const { error: mrErr } = await supabase.from('merge_requests').update({ status: 'rejected', resolved_at: new Date().toISOString(), resolved_by: 'coach' }).eq('id', mr.id);
      if (mrErr) throw mrErr;
      setMergeRequests((prev) => prev.filter((m) => m.id !== mr.id));
      getPendingFocusPoints(studentId).then(setPendingFPs).catch(() => {});
      refreshCoachData();
    }, 'Could not save');
  }

  // The reconcile group for the style on screen (a 2-style dancer can have one
  // per style), else the first.
  const pickReconcile = (groups) => (groups || []).find((g) => g.category === viewCategoryRef.current) || (groups || [])[0] || null;

  useFocusEffect(
    useCallback(() => {
      let active = true;
      let channel = null;

      async function load() {
        try {
          const me = await getUser().catch(() => null);
          const cat = categoryFromStyle(me?.dance_style);
          const initialView = cat || styleFilter || 'latin';
          viewCategoryRef.current = initialView;

          // Per-student reads go through the context cache so back → tap → back
          // is instant (60 s); the core pieces come from one bundled RPC.
          const sk = `student:${studentId}`;
          const [bundle, act, , merges, rdScoped, pend] = await Promise.all([
            getOrFetch(`${sk}:bundle`, () => getCoachStudentDetail(studentId)),
            getOrFetch(`${sk}:activity:40`, () => getStudentRecentActivity(studentId, 40)),
            getOrFetch('coach:notifications', () => getNotifications().catch(() => [])),
            getOrFetch(`${sk}:merges`, () => loadMergeRequests(studentId)).catch(() => []),
            getOrFetch(`${sk}:readiness:${initialView}`, () => getLessonReadiness(studentId, initialView).catch(() => null)),
            // The same list Action needed shows (incl. points the dancer marked
            // "not sure it's mine"), not the bundle's narrower one.
            getPendingFocusPoints(studentId).catch(() => null),
          ]);
          const b = bundle || {};
          if (!active) return;
          setProfile(b.profile ?? null);
          supabase
            .from('class_inputs')
            .select('id', { count: 'exact', head: true })
            .or(`user_id.eq.${studentId},student_id.eq.${studentId}`)
            .eq('is_deleted', false)
            .then(({ count }) => { if (active && count != null) setLessonCount(count); });
          setFocusPoints(b.focusPoints ?? []);
          setActivity(act || []);
          setQuestions(b.questions ?? []);
          setPendingFPs(pend ?? b.pendingFps ?? []);
          getReconcileNeeded([studentId]).then((g) => { if (active) setReconcileGroup(pickReconcile(g)); }).catch(() => {});
          setViewCategory(initialView);
          setIsDualCoach(cat == null);
          setLastClassDate(rdScoped?.lastClassDate ?? b.lastClassDate ?? null);
          setReadiness(rdScoped ?? null);
          setMergeRequests(merges || []);
        } catch (e) {
          console.error('StudentDetailScreen load error:', e);
        }
        if (active) setLoading(false);
      }

      async function reload() {
        invalidateCache(`student:${studentId}:`);
        // Everything a focus point or a question change can move: the
        // pending list and the duplicates too, not just the active points.
        const [fp, qsD, act, rd, pend, mrs, rec] = await Promise.all([
          getStudentFocusPoints(studentId).catch(() => null),
          getStudentQuestions(studentId).catch(() => null),
          getStudentRecentActivity(studentId, 40).catch(() => null),
          getLessonReadiness(studentId, viewCategoryRef.current).catch(() => undefined),
          getPendingFocusPoints(studentId).catch(() => null),
          loadMergeRequests(studentId).catch(() => null),
          getReconcileNeeded([studentId]).catch(() => null),
        ]);
        if (active) {
          if (fp) setFocusPoints(fp);
          if (qsD) setQuestions(qsD);
          if (act) setActivity(act);
          if (rd !== undefined) {
            setReadiness(rd);
            setLastClassDate(rd?.lastClassDate ?? null);
          }
          if (pend) setPendingFPs(pend);
          if (mrs) setMergeRequests(mrs);
          if (rec) setReconcileGroup(pickReconcile(rec));
        }
      }

      async function setup() {
        await load();
        if (!active) return;
        channel = supabase
          .channel(`student-detail-${studentId}`)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'coach_messages', filter: `student_id=eq.${studentId}` },
            () => active && reload())
          .on('postgres_changes', { event: '*', schema: 'public', table: 'focus_points', filter: `user_id=eq.${studentId}` },
            () => active && reload())
          .on('postgres_changes', { event: '*', schema: 'public', table: 'merge_requests', filter: `student_id=eq.${studentId}` },
            () => active && reload())
          .on('postgres_changes', { event: '*', schema: 'public', table: 'practice_logs', filter: `student_id=eq.${studentId}` },
            async () => {
              if (!active) return;
              invalidateCache(`student:${studentId}:`);
              const [act, lcd, rd] = await Promise.all([
                getStudentRecentActivity(studentId, 40),
                getStudentLastClassDate(studentId),
                getLessonReadiness(studentId, viewCategoryRef.current).catch(() => null),
              ]);
              if (active) {
                setActivity(act);
                setLastClassDate(rd?.lastClassDate ?? lcd);
                setReadiness(rd);
              }
            })
          .subscribe();
      }

      setup();
      return () => {
        active = false;
        if (channel) supabase.removeChannel(channel);
      };
    }, [studentId]) // eslint-disable-line react-hooks/exhaustive-deps
  );

  const switchCategory = useCallback((c) => {
    if (c === viewCategoryRef.current) return;
    viewCategoryRef.current = c;
    setViewCategory(c);
    // Nothing from the other style lingers while this one loads: a style
    // with no private yet has no "since last private" date.
    setLastClassDate(null);
    setReadiness(null);
    getLessonReadiness(studentId, c)
      .then((rd) => {
        if (viewCategoryRef.current !== c) return;
        setReadiness(rd);
        setLastClassDate(rd?.lastClassDate ?? null);
      })
      .catch(() => {});
    getReconcileNeeded([studentId])
      .then((g) => { if (viewCategoryRef.current === c) setReconcileGroup(pickReconcile(g)); })
      .catch(() => {});
  }, [studentId]);

  // ── Derived ───────────────────────────────────────────────────────────────
  const displayName = profile?.name || studentName || 'Student';
  const first = displayName.split(' ')[0];
  const dancesBoth = !profile?.dance_style || profile.dance_style === 'Latin & Ballroom';
  const canSwitch = isDualCoach && dancesBoth;
  const styleLabel = STYLE_NAME[viewCategory] || 'Student';

  // Since the last private (or the last 14 days before any).
  const sinceMs = useMemo(
    () => (lastClassDate ? new Date(lastClassDate).getTime() : Date.now() - 14 * 86400000),
    [lastClassDate],
  );
  const sessions = useMemo(
    () => activity.filter((e) => e.type === 'training' && new Date(e.date).getTime() >= sinceMs),
    [activity, sinceMs],
  );
  const sessionMinutes = sessions.reduce((n, e) => n + (e.durationMin || 0), 0);

  // The last private with this coach: the readiness reference.
  const lastLesson = useMemo(() => activity.find(
    (ev) => ev.type === 'class' && ev.withCurrentCoach && ev.lessonType !== 'group' && (ev.focusPoints?.length ?? 0) > 0,
  ) || null, [activity]);

  useEffect(() => {
    setLessonMinutes(null);
    if (!lastLesson?.id) return undefined;
    let alive = true;
    supabase
      .from('class_recordings')
      .select('started_at, ended_at, mic_file_duration_sec')
      .eq('class_input_id', lastLesson.id)
      .then(({ data }) => {
        if (!alive) return;
        let min = 0;
        for (const r of data || []) {
          if (r.mic_file_duration_sec > 0) min += r.mic_file_duration_sec / 60;
          else if (r.started_at && r.ended_at) min += Math.max(0, (new Date(r.ended_at) - new Date(r.started_at)) / 60000);
        }
        setLessonMinutes(min > 0 ? Math.max(1, Math.round(min)) : null);
      });
    return () => { alive = false; };
  }, [lastLesson?.id]);

  // Focus rows: the last private's, with progress; before any private, the active ones.
  const focusRows = useMemo(() => {
    if (readiness?.focuses?.length) {
      return readiness.focuses.map((f) => ({
        id: f.focusPointId, name: f.name, tier: f.tier, done: f.done, target: f.target,
        progress: `${f.done} of ${f.target}`, fromLastPrivate: true,
      }));
    }
    return focusPoints.slice(0, 5).map((f) => ({
      id: f.id, name: f.name, tier: f.tier, done: f.weekCount, target: 0,
      progress: `${f.weekCount}×`, fromLastPrivate: false,
    }));
  }, [readiness, focusPoints]);

  const more = useMemo(() => moreFocus(readiness), [readiness]);
  const firstBaseId = readiness?.focuses?.[0]?.focusPointId || null;
  useEffect(() => {
    if (!more.hasCycle || more.lockedCount <= 0 || !firstBaseId) { setLockedBonus([]); return undefined; }
    let alive = true;
    getLockedBonusPoints(studentId, firstBaseId).then((rows) => { if (alive) setLockedBonus(rows); }).catch(() => {});
    return () => { alive = false; };
  }, [studentId, more.hasCycle, more.lockedCount, firstBaseId]);
  useEffect(() => {
    if (!viewCategory) return undefined;
    let alive = true;
    getFocusLevel(studentId, viewCategory).then((v) => { if (alive) setFocusSetting(v); }).catch(() => { if (alive) setFocusSetting(null); });
    return () => { alive = false; };
  }, [studentId, viewCategory]);

  const openFocus = (row) => {
    const fp = focusPoints.find((f) => f.id === row.id);
    setEditingFocus(fp || { id: row.id, name: row.name, tier: row.tier });
  };

  const oldestQuestion = questions.length ? questions[questions.length - 1] : null;
  const oldestDays = oldestQuestion ? daysAgo(oldestQuestion.created_at) : 0;

  // The first-open motion (DC-Motion-Student): once, when the student's data
  // first shows. Above the early return below (hook count must not change).
  const intro = useIntroOnce(!loading);

  if (loading) {
    return <StudentDetailSkeleton name={studentName} onBack={() => navigation.goBack()} />;
  }

  const pct = readiness?.percent;
  const hasReadiness = readiness != null;
  const lessonsSub = lessonCount == null ? null : lessonCount === 0 ? 'No lessons yet' : `${lessonCount} lesson${lessonCount === 1 ? '' : 's'}`;

  const timeline = sessions.length === 0
    ? [{ key: 'none', label: lastClassDate ? `Since ${dayLabel(lastClassDate)}` : 'Last 14 days', title: 'No practice logged' }]
    : sessions.slice(0, 12).map((e, i) => ({
        key: e.id || i,
        label: dayLabel(e.date),
        title: e.focusName || 'Practice session',
        detail: e.durationMin ? `${e.durationMin} min` : null,
      }));

  return (
    <View style={{ flex: 1 }}>
      <DetailFrame
        top={(
          <DetailTop
            onBack={() => navigation.goBack()}
            title={displayName}
            sub={[styleLabel, lessonsSub].filter(Boolean).join(' · ')}
            canSwitch={canSwitch}
            category={viewCategory}
            onSelect={switchCategory}
            initials={initialsOf(displayName)}
            photo={profile?.photo_url}
          />
        )}
      >
        <FadeIn>
          {/* ── Readiness ── */}
          <ReadyArc percent={hasReadiness ? pct : null} plus={more.plus} label={hasReadiness ? 'ready for next private' : 'no private logged yet'} intro={intro} />
          <Figures
            left={{ n: sessions.length, unit: '×', label: lastClassDate ? 'since last private' : 'last 14 days' }}
            right={{ n: hasReadiness ? readiness.minutesRemaining : '—', label: 'minutes left' }}
          />

          {/* ── Waiting on the coach ── */}
          <View style={st.tiles}>
            <Tile n={lessonsHere ? lessonsHere.length : pendingFPs.length} label="To validate" alert open={open === 'validate'} onPress={() => toggle('validate')} />
            <Tile n={questions.length} label="Questions" open={open === 'questions'} onPress={() => toggle('questions')} />
            <Tile n={mergeRequests.length} label="Duplicates" open={open === 'merge'} onPress={() => toggle('merge')} />
          </View>

          {open === 'validate' && lessonsHere?.length > 0 && (
            <View style={{ marginTop: 14 }}>
              <LessonsToValidate lessons={lessonsHere} onOpen={(l) => navigation.navigate('CoachClassDetail', { classId: l.classId, tab: 'focus' })} />
            </View>
          )}
          {open === 'validate' && !lessonsHere && pendingFPs.length > 0 && (
            <View style={st.panel}>
              <Text style={st.panelHead}>
                From the last lesson, before {first} sees {pendingFPs.length === 1 ? 'it' : 'them'}
              </Text>
              {pendingFPs.map((fp) => {
                const isExpanded = expandedPendingFpId === fp.id;
                return (
                  <PendingFocusCard
                    key={`review_${fp.id}`}
                    fp={fp}
                    isExpanded={isExpanded}
                    onToggle={() => { animateNext(); setExpandedPendingFpId(isExpanded ? null : fp.id); }}
                    studentName={null}
                    onApprove={handleApprovePendingFp}
                    onEdit={setEditingPendingFp}
                    onDelete={setRejectingPendingFp}
                  />
                );
              })}
            </View>
          )}

          {open === 'questions' && questions.length > 0 && (
            <View style={st.panel}>
              <Text style={st.panelHead}>
                {oldestDays === 0 ? 'Asked today' : `Oldest waiting ${oldestDays} day${oldestDays === 1 ? '' : 's'}`}
              </Text>
              <DomeCard>
                {questions.map((q, i) => (
                  <QuestionRow
                    key={q.id}
                    q={q}
                    first={i === 0}
                    onAnswer={() => {
                      if (q.id !== activeQuestion?.id) setQuestionReply('');
                      setActiveQuestion(q);
                      setQuestionSheetVisible(true);
                    }}
                  />
                ))}
              </DomeCard>
            </View>
          )}

          {open === 'merge' && mergeRequests.length > 0 && (
            <View style={st.panel}>
              {mergeRequests.map((mr) => (
                <MergeCompareCard
                  key={`merge_${mr.id}`}
                  mr={mr}
                  studentName={null}
                  onMerge={() => handleMerge(mr)}
                  onKeepBoth={() => handleKeepBoth(mr)}
                />
              ))}
            </View>
          )}

          {reconcileGroup && (
            <DomeCard style={st.recon} contentStyle={st.reconIn} onPress={() => setShowReconcile(true)}
              accessibilityLabel={`Too many focus points. Keep ${reconcileGroup.cap || 3}, pick what to drop`}>
              <Text style={st.reconN}>{1 + reconcileGroup.candidates.length}</Text>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={st.reconT} numberOfLines={1}>Too many focus points</Text>
                <Text style={st.reconS} numberOfLines={1}>{`Keep ${reconcileGroup.cap || 3} — pick what to drop`}</Text>
              </View>
              <ArrowCircle />
            </DomeCard>
          )}

          {/* ── Focus points ── */}
          <SectionTitle
            title="Focus points"
            right={focusRows[0]?.fromLastPrivate === false ? 'active · this week' : 'from last private'}
          />
          {focusRows.length === 0 ? (
            <Text style={st.empty}>No focus points yet. They appear after a private lesson is processed.</Text>
          ) : (
            <FocusCard rows={focusRows} onPress={openFocus} intro={intro} />
          )}

          {/* ── More focus points: the bonus, then the coach's setting ── */}
          {(more.plus || (more.hasCycle && more.lockedCount > 0)) ? (
            <>
              <SectionTitle title="Bonus" right={more.plus ? 'unlocked at 100%' : 'unlocks at 100%'} />
              <BonusCard bonus={more.plus ? more.bonus : []} locked={lockedBonus} lockedCount={more.lockedCount} />
            </>
          ) : null}
          {focusSetting ? <FocusSettingRow setting={focusSetting} onPress={() => setSettingOpen(true)} /> : null}

          {/* ── Competitions: one card, after the focus points ── */}
          <NextCompetitionCard
            next={nextCompetition}
            onPress={() => navigation.navigate('CoachStudentCompetitions', { studentId, studentName })}
          />

          {/* ── Practice since the last private, down to the lesson ── */}
          <SectionTitle
            title="Practice"
            right={`${sessions.length} session${sessions.length === 1 ? '' : 's'}${sessionMinutes > 0 ? ` · ${sessionMinutes} min` : ''}${lastClassDate ? '' : ' · last 14 days'}`}
          />
          <Timeline items={timeline} />
          {lastLesson && (
            <LessonCard
              label={`${dayLabel(lastLesson.date)} · last private with you`}
              title={lastLesson.title || lastLesson.dance || 'Private lesson'}
              detail={[
                lessonMinutes ? `${lessonMinutes} min` : null,
                `${lastLesson.focusPoints.length} correction${lastLesson.focusPoints.length === 1 ? '' : 's'}`,
              ].filter(Boolean).join(' · ')}
              onPress={() => navigation.navigate('CoachClassDetail', { classId: lastLesson.id })}
            />
          )}
        </FadeIn>
      </DetailFrame>

      <QuestionSheet
        visible={questionSheetVisible}
        question={activeQuestion}
        reply={questionReply}
        onReplyChange={setQuestionReply}
        focusPoints={focusPoints}
        studentId={studentId}
        studentName={profile?.name || studentName}
        onClose={() => setQuestionSheetVisible(false)}
        onDone={() => {
          setQuestionSheetVisible(false);
          setActiveQuestion(null);
          setQuestionReply('');
          animateNext();
          setQuestions((prev) => prev.filter((x) => x.id !== activeQuestion?.id));
          refreshCoachData();
        }}
      />

      {!!editingFocus && (
          <FocusPointEditSheet
            visible
            fp={editingFocus}
            saveLabel="Save"
            onSave={async (fpId, updates) => {
              await runWrite(async () => {
                await updateFocusPoint(fpId, updates);
                setFocusPoints((prev) => prev.map((f) => (f.id === fpId ? { ...f, ...updates } : f)));
                if (updates?.name) {
                  setReadiness((r) => (r ? { ...r, focuses: r.focuses.map((f) => (f.focusPointId === fpId ? { ...f, name: updates.name } : f)) } : r));
                }
                setEditingFocus(null);
              });
            }}
            onClose={() => setEditingFocus(null)}
          />
      )}

      {!!editingPendingFp && (
          <FocusPointEditSheet
            visible
            fp={editingPendingFp}
            saveLabel="Save & Approve"
            onSave={handleSavePendingFpEdit}
            onClose={() => setEditingPendingFp(null)}
          />
      )}

      {!!focusSetting && (
        <FocusLevelSheet
          visible={settingOpen}
          onClose={() => setSettingOpen(false)}
          studentId={studentId}
          studentName={displayName}
          category={viewCategory}
          setting={focusSetting}
          onSaved={setFocusSetting}
        />
      )}

      <RejectFocusSheet
        visible={!!rejectingPendingFp}
        fp={rejectingPendingFp}
        onConfirm={handleConfirmRejectPendingFp}
        onClose={() => setRejectingPendingFp(null)}
      />

      {!!reconcileGroup && (
          <ReconcileFocusSheet
            visible={showReconcile}
            student={{ name: displayName, initials: initialsOf(displayName) }}
            kept={reconcileGroup.kept}
            candidates={reconcileGroup.candidates}
            cap={reconcileGroup.cap || 3}
            onConfirm={async (removedId) => {
              const ok = await runWrite(() => applyReconcile(removedId));
              if (!ok) return;
              setShowReconcile(false);
              refreshCoachData();
              getReconcileNeeded([studentId]).then((g) => setReconcileGroup(pickReconcile(g))).catch(() => {});
            }}
            onClose={() => setShowReconcile(false)}
          />
      )}
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────
// The screen's own.
const st = StyleSheet.create({
  tiles: { flexDirection: 'row', gap: 10, paddingTop: 20, paddingHorizontal: 16 },
  panel: { paddingTop: 14, paddingHorizontal: 16 },
  panelHead: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, paddingHorizontal: 6, paddingBottom: 10 },
  recon: { marginTop: 10, marginHorizontal: 16 },
  reconIn: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 15, paddingBottom: 15, paddingLeft: 21, paddingRight: 15 },
  reconN: { fontFamily: Fonts.medium, fontSize: 28, lineHeight: 30, color: RED },
  reconT: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  reconS: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },
  empty: { paddingHorizontal: 22, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2 },
});

// The shared pieces' (DC-StudentDetail numbers; cards +1 for the kit's rim).
const d = StyleSheet.create({
  arrow: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },

  top: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 },
  topMid: { flex: 1, minWidth: 0, justifyContent: 'center' },
  topTitle: { fontFamily: Fonts.medium, fontSize: 18, lineHeight: 22, color: Dome.fg1 },
  topSubBtn: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5 },
  topSub: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 16, color: Dome.fg2, flexShrink: 1 },
  me: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  mePhoto: { width: 44, height: 44, borderRadius: 22 },
  meT: { fontFamily: Fonts.medium, fontSize: 14, color: Dome.fg1 },

  arcBox: { height: 150, marginTop: 2 },
  arcText: { position: 'absolute', left: 0, right: 0, top: 60, alignItems: 'center' },
  bigWrap: { transform: [{ translateX: -2 }] },
  // Michroma sits high in its iOS line box: a taller box pulled back by margins.
  big: { fontFamily: DomeType.numeric, fontSize: 58, lineHeight: 76, marginVertical: -8, letterSpacing: -2.5, color: Dome.fg1 },
  bigPct: { position: 'absolute', right: -32, width: 26, top: 9, fontFamily: Fonts.regular, fontSize: 22, color: Dome.link },
  // 100+%: the gold "+" before the sign, the pair starting where "%" did.
  // (absolute boxes need a width: from 6 past the number, as wide as "+%" needs)
  bigPctPlus: { position: 'absolute', right: -46, width: 40, top: 9, fontFamily: Fonts.regular, fontSize: 22, color: Dome.link },
  plus: { fontFamily: Fonts.medium, color: Dome.gold },
  arcLabel: { marginTop: 4, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, letterSpacing: 0.3, color: Dome.fg2 },

  fig: {
    flexDirection: 'row', alignItems: 'stretch', marginTop: 18, marginHorizontal: 22, paddingVertical: 12,
    borderTopWidth: 1, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.12)',
  },
  figCell: { flex: 1, alignItems: 'center', gap: 2 },
  figTop: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  figN: { fontFamily: Fonts.medium, fontSize: 26, lineHeight: 30, color: Dome.fg1 },
  figU: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  figL: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  figLine: { width: 1, backgroundColor: 'rgba(255,255,255,0.12)' },

  tile: { flex: 1, minWidth: 0, minHeight: 88 },
  tileOpen: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)' },
  tileIn: { flex: 1, minHeight: 88, justifyContent: 'space-between', paddingTop: 15, paddingRight: 13, paddingBottom: 15, paddingLeft: 21 },
  tileTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  tileN: { fontFamily: Fonts.medium, fontSize: 28, lineHeight: 30, color: Dome.fg1 },
  tileL: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },

  sh: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, paddingTop: 26, paddingHorizontal: 22, paddingBottom: 10 },
  shT: { fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1 },
  shR: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },

  cardM: { marginHorizontal: 16 },
  fp: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingLeft: 20, paddingRight: 14 },
  fpFirst: { paddingTop: 15 },
  fpLast: { paddingBottom: 15 },
  fpName: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  fpBarRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  fpTrack: { flex: 1, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' },
  fpFill: { height: 4, borderRadius: 2, backgroundColor: '#FFFFFF' },
  fpOf: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  fpLine: { height: 1, marginHorizontal: 20, backgroundColor: 'rgba(255,255,255,0.10)' },

  tl: { marginHorizontal: 22 },
  tlLine: { position: 'absolute', left: 4, top: 10, bottom: 40, width: 1 },
  tlRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingLeft: 26, paddingBottom: 18 },
  tlDot: { position: 'absolute', left: 0, top: 6, width: 9, height: 9, borderRadius: 5, backgroundColor: '#FFFFFF' },
  tlLabel: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  tlTitle: { marginTop: 2, fontFamily: Fonts.regular, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  tlMin: { marginTop: 20, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.link },

  lesson: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 15, paddingBottom: 15, paddingLeft: 21, paddingRight: 15 },
  lessonL: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  lessonT: { marginTop: 3, fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  lessonD: { marginTop: 2, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },

  qLine: { height: 1, marginLeft: 20, backgroundColor: 'rgba(255,255,255,0.10)' },
  qRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 15, paddingLeft: 21, paddingRight: 15 },
  qText: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  qMeta: { marginTop: 2, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
});
