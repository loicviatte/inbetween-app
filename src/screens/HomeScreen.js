import React, { useState, useCallback, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
  ScrollView,
  RefreshControl,
  Platform,
  PanResponder,
  Dimensions,
  Easing,
  AccessibilityInfo,
} from 'react-native';
import Svg, { Path, G, Defs, Stop, Filter, FeGaussianBlur, LinearGradient as SvgLinear } from 'react-native-svg';

import AsyncStorage from '@react-native-async-storage/async-storage';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import TabHeader, { useIsParentAccount } from '../components/TabHeader';
import StyleTitle from '../components/StyleTitle';
import { useDomeTabBarSpace } from '../components/dome/DomeTabBar';
import { RollingNumber, reduceMotion, EASE } from '../components/motion/studentMotion';
import { DomeBackground, DomeCard, GlassIconButton, GoldButton, GhostButton, SectionHead, CoupleTone } from '../components/dome';
import PairAvatars, { initialsOf } from '../components/couple/home/PairAvatars';
import { PlayIcon, ReplayIcon, ArrowUpRight } from '../components/dome/icons';
import { Dome, DomeType, DomeText } from '../theme/dome';
import PullLogo, { usePullRefresh } from '../components/PullLogo';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Fonts } from '../theme';
import {
  getUser,
  getTrainingSessionsThisWeek,
  getSessionsThisWeek,
  getFocusTrainedThisWeek,
  getWeekActivity,
  getTeacherContextForAI,
  getClassInputs,
  invalidateCache,
  subjectVersion,
  getMyCoach,
  getMyCoachForCategory,
  countMyCoachQuestions,
} from '../storage/storage';
import {
  getTrainFocus,
  startTrainingSession,
  getClassPendingValidation,
  getSoloFocusCounts,
} from '../utils/algorithm';
import { markFirstScreenReady } from '../utils/firstPaint';
import { getMyCouple, getCoupleReadiness, getCoupleLock } from '../storage/coupleStorage';
import { supabase } from '../services/supabase/client';
import {
  getActiveSession,
  subscribeToActiveSession,
  getSessionTimeLeft,
} from '../storage/activeSession';
import HomeSkeleton from '../components/HomeSkeleton';
import PendingLessonTile from '../components/lessons/PendingLessonTile';
import { isLessonPreparing } from '../components/lessons/lessonReadiness';
import { lessonFocusCount, getCoupleLessonFocusCounts } from '../components/lessons/lessonFocusPoints';
import { consumeTrainStale } from '../utils/trainRefresh';
import { resumeActiveSession } from '../utils/openFocusSession';
import { isGuestCouple } from '../utils/guestCouple';
import { getAllStudentMetrics } from '../utils/studentMetrics';
import { getStudentDashboard } from '../storage/dashboardStorage';
import { countUnseenAnswers } from '../storage/questionsSeen';
import { moreFocus, bonusPointsDone, markBonusSeen, respondLevelOffer } from '../services/focusLevels';
import { legacyRings, cycleRings, ringsKey } from '../components/morefocus/rings';
import { BonusTag, BonusFrame, BonusPill } from '../components/morefocus/BonusBits';
import LevelSheet from '../components/morefocus/LevelSheet';
import CountdownCard from '../components/competitions/CountdownCard';
import { NextLessonIdeaCard } from '../components/competitions/progress';
import { Pill } from '../components/competitions/parts';
import { TrophyIcon } from '../components/competitions/icons';
import { useHomeCompetition, useMyPlan, useMyNextIdea } from '../components/competitions/data';

// The bonus unlock motion (src/components/motion/BonusUnlockMotion), built apart:
// required defensively, Train simply goes without it if it fails to load.
let BonusUnlockMotion = null;
try { BonusUnlockMotion = require('../components/motion/BonusUnlockMotion').default; } catch { BonusUnlockMotion = null; }

const HOME_CACHE_KEY = '@cache_home';
// Couple card is fetched non-blocking (separate from the solo HOME_CACHE), so it
// gets its own cache slice — lets the couple focus paint instantly on reopen
// instead of waiting on the cold-start couple fetch.
const COUPLE_CACHE_KEY = '@cache_home_couple';
const CATEGORY_STORAGE_KEY = 'train_category_filter';
// Per-style snapshot of fetchCategoryData (solo+couple slots/readiness/counts),
// persisted so the FIRST Latin↔Ballroom toggle after a cold start paints
// instantly from disk instead of waiting on a round-trip (the in-memory
// categoryCacheRef prefetch is lost across launches). Suffixed by category.
const STYLE_CACHE_KEY = '@cache_train_style:';
function persistStyleData(cat, d) {
  if (d && !d.error && (d.slot1 || d.coupleSlots?.slot1)) {
    AsyncStorage.setItem(STYLE_CACHE_KEY + (cat || 'all'), JSON.stringify(d)).catch(() => {});
  }
}

// ─── Train (Dome redesign) ─────────────────────────────────────────────────────
const CARD_GAP = 10;
// The focus cards' track: between 218 and 304pt tall with the free height of
// the page, 26pt of it under the cards for their shadow.
const CAROUSEL_MIN = 218;
const CAROUSEL_MAX = 304;
const CAROUSEL_PAD = 26;
// Pull to refresh on a page that doesn't scroll: how far the page must be
// pulled (after the rubber-band damping) to refresh, and where it rests while
// the refresh runs.
const PULL_TRIGGER = 64;
const PULL_REST = 52;
const pullDamp = (dy) => Math.min(Math.max(0, dy) * 0.5, 120);

// Solo + couple readiness as one plan: the server's own count (drills done,
// capped at each target, over the sum of the targets), across both.
function mergeReadiness(a, b) {
  if (!a) return b;
  if (!b) return a;
  const focuses = [...(a.focuses || []), ...(b.focuses || [])];
  let done = 0; let target = 0;
  focuses.forEach((f) => { const t = f.target ?? 0; target += t; done += Math.min(f.done ?? 0, t); });
  return { ...b, focuses, percent: target > 0 ? Math.round((done / target) * 100) : 0 };
}
// The newest of two reviewed lessons (the Last lesson tile on a mixed Train).
function newerLesson(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return new Date(b.created_at) > new Date(a.created_at) ? b : a;
}

function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60).toString().padStart(2, '0');
  const sc = (s % 60).toString().padStart(2, '0');
  return `${m}:${sc}`;
}

const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function currentWeekRange() {
  const now = new Date();
  const dow = (now.getDay() + 6) % 7; // 0 = Mon
  const mon = new Date(now);
  mon.setDate(now.getDate() - dow);
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);
  if (mon.getMonth() === sun.getMonth()) {
    return `${MONTHS[mon.getMonth()]} ${mon.getDate()}–${sun.getDate()}`;
  }
  return `${MONTHS[mon.getMonth()]} ${mon.getDate()} – ${MONTHS[sun.getMonth()]} ${sun.getDate()}`;
}

const firstName = (name) => (name || '').trim().split(/\s+/)[0] || '';
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// This week's Monday, 00:00 local — the week the "This week" tile counts.
function thisMondayMs() {
  const now = new Date();
  const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  return mon.getTime();
}
// A guest partner (first name only, no account): Train shows no linked
// partner for them — no "Partner" / "P", no couple side (their shared points
// are hidden from the dancer until the guest joins).
const linkedCoupleOnly = (c) => (c && !isGuestCouple(c) ? c : null);

// The weekly session goal, from how often the dancer said they practise solo.
// Accepts both the stored keys ('3_4_per_week') and the onboarding labels
// ('3 to 4 times a week'). Unknown → no goal, the rail just counts.
function weeklySessionGoal(freq) {
  const f = (freq || '').toLowerCase();
  if (!f) return null;
  if (f.includes('daily')) return 6;
  if (/3.{0,4}4/.test(f)) return 4;
  if (/1.{0,4}2/.test(f)) return 2;
  if (f.includes('few') || f.includes('month')) return 1;
  return null;
}

// "Fri 11 Jul · with Marc · 6 corrections"
function lessonMeta(lesson) {
  if (!lesson) return '';
  const d = new Date(lesson.created_at);
  const parts = [`${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`];
  if (lesson.lesson_type === 'group') parts.push('group lesson');
  else {
    const teacher = firstName(lesson.teacher_name || lesson._teacher_fallback);
    if (teacher) parts.push(`with ${teacher}`);
  }
  if (lesson.corrections > 0) parts.push(plural(lesson.corrections, 'correction'));
  return parts.join(' · ');
}

// ─── This week: a tile with the count and one dot per day ─────────────────────
// Trained days are white dots, today a ring with a centre, the rest hollow.
// The tile opens Trend, where each week breaks down in detail.
function WeekTile({ activity, goal, onPress }) {
  const today = (new Date().getDay() + 6) % 7;
  const done = Object.values(activity || {}).reduce((n, d) => n + (d?.sessions?.length ?? 0), 0);
  const big = goal ? `${done} of ${goal}` : `${done}`;
  const rest = goal ? 'this week' : (done === 1 ? 'session this week' : 'sessions this week');
  return (
    <DomeCard
      tone="cool"
      style={tl.tile}
      contentStyle={tl.inner}
      onPress={onPress}
      accessibilityLabel={`This week, ${goal ? `${done} of ${plural(goal, 'session')}` : plural(done, 'session')}, ${currentWeekRange()}. Open your trend`}
    >
      <Text style={tl.line} numberOfLines={1}>
        <Text style={tl.big}>{big}</Text> {rest}
      </Text>
      <View style={tl.dots}>
        {DAY_LETTERS.map((_, i) => {
          const trained = (activity?.[i]?.sessions?.length ?? 0) > 0;
          // Trained today: the white dot inside a ring (CSS box-shadow 0 0 0 2px card, 0 0 0 3.5px #fff).
          if (trained) return <View key={i} style={[tl.dot, tl.dotOn]}>{i === today ? <View style={tl.dotRing} /> : null}</View>;
          if (i === today) return <View key={i} style={[tl.dot, tl.dotToday]}><View style={tl.dotCore} /></View>;
          return <View key={i} style={tl.dot} />;
        })}
      </View>
    </DomeCard>
  );
}

// ─── Last lesson: corrections count, opens the lesson summary ────────────────
function LessonTile({ lesson, onPress }) {
  const n = lesson?.corrections ?? 0;
  return (
    <DomeCard
      tone="cool"
      style={tl.tile}
      contentStyle={tl.inner}
      onPress={onPress}
      accessibilityLabel={`Read last lesson summary. ${lessonMeta(lesson)}`}
    >
      <Text style={tl.line} numberOfLines={1}>
        {n > 0 ? <><Text style={tl.big}>{n}</Text> {n === 1 ? 'correction' : 'corrections'}</> : <Text style={tl.big}>Summary</Text>}
      </Text>
      <View style={tl.foot}>
        <Text style={tl.small} numberOfLines={1}>Last lesson</Text>
        <ArrowUpRight />
      </View>
    </DomeCard>
  );
}

// ─── The dome: one arc per focus point, the readiness figure under them ───────
// Concentric arcs between the screen edges (outermost = first card), each
// filled in gold as far as that focus point is drilled. Everything scales with
// the screen width from the 390pt design.
const GOLD_STOPS = [['0', '#e8b530', '0.18'], ['0.5', '#f0c24a', '0.65'], ['1', '#f9df9b', '1']];
const WHITE_STOPS = [['0', '#cfd8ff', '0.45'], ['1', '#ffffff', '1']];
const GLOW_PAD = 30; // room around the arcs for the blurred glow (the design's filter region)
// Motion (board DM-Motion-Home): when readiness goes up — back on Train after a
// session — the figure rolls from the old value to the new and the arcs grow
// from where they were; on the first paint of the screen they fill from zero.
const AnimatedPath = Animated.createAnimatedComponent(Path);
const DOME_START = 120;                                   // ms after the data lands
const DOME_ARC_MS = 1100;                                 // arcs: 1200→2300 on the board
const DOME_ROLL = { units: [DOME_START, 750], others: [DOME_START + 50, 500], samples: 6 };
const DOME_MARK_DELAY = DOME_START + 1300;         // a newly drilled mark: 2500→3000
// `plan` ({ done, total }): an accepted competition plan — the figure reads
// "1 of 4 / plan points done" in place of the percentage (CP-S-Home-Plan).
const Dome3 = React.memo(function Dome3({ percent, rows, plus, fs100 = 66, onPress, disabled, label, animKey, introRef, plan }) {
  const W = Dimensions.get('window').width;
  const k = W / 390;
  const H = 182 * k;
  const cx = W / 2;
  const cy = 262 * k;
  const half = (W / 2) - 16 * k;
  const pc = Math.max(0, Math.min(100, Math.round(percent || 0)));
  const fs = pc >= 100 ? fs100 : 78;
  // CSS centres the Michroma glyphs in the 78pt line; iOS sits them on its
  // bottom (measured): move the row down by the difference.
  const figTop = 76 + 0.705 * fs - 39;
  // The % sits 5pt after the number without moving it off centre (a 0-wide box in the design).
  const [pctW, setPctW] = useState(0);
  const P = GLOW_PAD * k;

  // One value per single-stroke row (its drawn fraction), JS driver: it feeds
  // SVG props. A segmented row (the bonus layout) is drawn still.
  const fracs = rows.map((row) => (row.segs.length === 1 ? fracOf(row.segs[0]) : 0));
  const motion = useRef(null);
  if (!motion.current) {
    const intro = !!introRef && !introRef.current && !reduceMotion();
    motion.current = { intro, vals: [0, 1, 2, 3, 4].map((i) => new Animated.Value(intro ? 0 : (fracs[i] || 0))) };
  }
  const numRef = useRef(null);
  const prevRef = useRef(null);
  const fracKey = fracs.join(',');
  // Layout effect: the new figure must not paint before its roll covers it.
  React.useLayoutEffect(() => {
    const prev = prevRef.current;
    prevRef.current = { key: animKey, pc, fracs };
    const vals = motion.current.vals.slice(0, fracs.length);
    let from = null;
    let grow = false;
    if (!prev) {
      // (the figure's own intro roll is RollingNumber's introFrom)
      if (motion.current.intro) { introRef.current = true; grow = true; }
    } else if (prev.key === animKey && !reduceMotion()) {
      if (pc > prev.pc) from = prev.pc;
      grow = fracs.some((f, i) => f > (prev.fracs[i] || 0));
    }
    if (grow) {
      Animated.parallel(vals.map((v, i) => Animated.timing(v, {
        toValue: fracs[i] || 0, delay: DOME_START, duration: DOME_ARC_MS, easing: EASE, useNativeDriver: false,
      }))).start();
    } else {
      vals.forEach((v, i) => { v.stopAnimation(); v.setValue(fracs[i] || 0); });
    }
    if (from !== null && pc > from) numRef.current?.roll(from, pc, DOME_ROLL);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animKey, pc, fracKey]);
  useEffect(() => () => motion.current.vals.forEach((v) => v.stopAnimation()), []);
  const geo = (row) => {
    const r = row.r * k;
    const y = cy - Math.sqrt(Math.max(0, r * r - half * half));
    return { r, d: `M ${cx - half} ${y} A ${r} ${r} 0 0 1 ${cx + half} ${y}`, len: r * 2 * Math.asin(Math.min(1, half / r)) };
  };
  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ width: W, height: H }}
    >
      <View pointerEvents="none" style={{ position: 'absolute', left: -P, top: -P }}>
        <Svg width={W + 2 * P} height={H + 2 * P} viewBox={`${-P} ${-P} ${W + 2 * P} ${H + 2 * P}`}>
          <Defs>
            <SvgLinear id="domeGuide" x1="0" y1="0" x2={W} y2="0" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor="#ffffff" stopOpacity="0" />
              <Stop offset="0.16" stopColor="#ffffff" stopOpacity="0.46" />
              <Stop offset="0.84" stopColor="#ffffff" stopOpacity="0.46" />
              <Stop offset="1" stopColor="#ffffff" stopOpacity="0" />
            </SvgLinear>
            {/* Segmented rows: one gradient over the whole width (auA1 / auW). */}
            <SvgLinear id="domeGoldAll" x1={cx - half} y1="0" x2={cx + half} y2="0" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor="#e8b530" stopOpacity="0.18" />
              <Stop offset="0.5" stopColor="#f0c24a" stopOpacity="0.65" />
              <Stop offset="1" stopColor="#f9df9b" stopOpacity="1" />
            </SvgLinear>
            <SvgLinear id="domeWhiteAll" x1={cx - half} y1="0" x2={cx + half} y2="0" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor="#cfd8ff" stopOpacity="0.45" />
              <Stop offset="1" stopColor="#ffffff" stopOpacity="1" />
            </SvgLinear>
            {rows.map((row, i) => {
              if (row.segs.length !== 1) return null;
              const r = row.r * k;
              const frac = fracOf(row.segs[0]);
              // The colour runs from the arc's start to where its fill ends.
              const a0 = Math.asin(Math.min(1, half / r));
              const x2 = cx + r * Math.sin(-a0 + 2 * a0 * frac);
              return (
                <SvgLinear key={i} id={`domeGold${i}`} x1={cx - half} y1="0" x2={Math.max(x2, cx - half + 1)} y2="0" gradientUnits="userSpaceOnUse">
                  {/* (Stops as a flat array: the gradient ignores a fragment.) */}
                  {(row.color === 'white' ? WHITE_STOPS : GOLD_STOPS).map(([o, c, op]) => (
                    <Stop key={o} offset={o} stopColor={c} stopOpacity={op} />
                  ))}
                </SvgLinear>
              );
            })}
            <Filter id="domeSoft" filterUnits="userSpaceOnUse" x={-P} y={-P} width={W + 2 * P} height={H + 2 * P}>
              <FeGaussianBlur stdDeviation={6 * k} />
            </Filter>
          </Defs>
          {rows.map((row, i) => {
            const { d, len } = geo(row);
            if (row.segs.length !== 1) {
              // Cut into as many segments as points, 2.5% of the arc between them.
              const n = row.segs.length;
              const gap = 0.025 * len;
              const seg = (len - (n - 1) * gap) / n;
              const url = row.color === 'white' ? 'url(#domeWhiteAll)' : 'url(#domeGoldAll)';
              return (
                <G key={i}>
                  {row.segs.map((s, j) => (
                    <Path key={`g${j}`} d={d} fill="none" stroke="url(#domeGuide)" strokeWidth={1} strokeDasharray={[seg, len * 2]} strokeDashoffset={-j * (seg + gap)} />
                  ))}
                  {row.segs.map((s, j) => {
                    const f = fracOf(s);
                    if (!(f > 0)) return null;
                    return (
                      <G key={`f${j}`}>
                        <Path d={d} fill="none" stroke={url} strokeWidth={row.g * k} strokeDasharray={[seg * f, len * 2]} strokeDashoffset={-j * (seg + gap)} filter="url(#domeSoft)" opacity={row.glow} />
                        <Path d={d} fill="none" stroke={url} strokeWidth={row.w * k} strokeDasharray={[seg * f, len * 2]} strokeDashoffset={-j * (seg + gap)} />
                      </G>
                    );
                  })}
                </G>
              );
            }
            const frac = fracs[i];
            // [len, len] offset len·(1 − v) draws the same stretch as [len·v, len].
            const v = motion.current.vals[i];
            const off = v.interpolate({ inputRange: [0, 1], outputRange: [len, 0] });
            return (
              <G key={i}>
                <Path d={d} fill="none" stroke="url(#domeGuide)" strokeWidth={1} />
                {frac > 0 ? (
                  <>
                    <AnimatedPath d={d} fill="none" stroke={`url(#domeGold${i})`} strokeWidth={row.g * k} strokeLinecap="round" strokeDasharray={[len, len]} strokeDashoffset={off} filter="url(#domeSoft)" opacity={v.interpolate({ inputRange: [0, 0.015, 1], outputRange: [0, row.glow, row.glow] })} />
                    <AnimatedPath d={d} fill="none" stroke={`url(#domeGold${i})`} strokeWidth={row.w * k} strokeLinecap="round" strokeDasharray={[len, len]} strokeDashoffset={off} opacity={v.interpolate({ inputRange: [0, 0.015, 1], outputRange: [0, 1, 1] })} />
                  </>
                ) : null}
              </G>
            );
          })}
        </Svg>
      </View>
      {plan ? (
        <View style={[dm.figure, { top: (76 + 0.705 * 78 - 39) * k }]} pointerEvents="none">
          <Text style={[dm.num, { fontSize: 78 * k, lineHeight: 78 * k }]} allowFontScaling={false}>{plan.done}</Text>
          <Text style={[dm.pct, { fontSize: 28 * k, marginLeft: 10 }]} allowFontScaling={false}>of {plan.total}</Text>
        </View>
      ) : (
      <View style={[dm.figure, { top: figTop * k }]} pointerEvents="none">
        <RollingNumber
          ref={numRef}
          value={pc}
          introFrom={motion.current.intro ? 0 : null}
          timing={DOME_ROLL}
          style={[dm.num, { fontSize: fs * k, lineHeight: 78 * k }]}
          allowFontScaling={false}
        />
        <Text
          style={[dm.pct, { fontSize: 28 * k, marginRight: -(5 + pctW) }]}
          allowFontScaling={false}
          onLayout={(e) => setPctW(e.nativeEvent.layout.width)}
        >{plus ? <Text style={dm.plus}>+</Text> : null}{plus ? ' ' : ''}%</Text>
      </View>
      )}
      <Text style={[dm.ready, { top: 158 * k }]} allowFontScaling={false}>{plan ? 'plan points done' : 'ready'}</Text>
    </TouchableOpacity>
  );
}, (a, b) => a.percent === b.percent && a.disabled === b.disabled && a.label === b.label
  && a.onPress === b.onPress && a.animKey === b.animKey && a.plus === b.plus && a.fs100 === b.fs100
  && a.plan?.done === b.plan?.done && a.plan?.total === b.plan?.total
  && ringsKey(a.rows) === ringsKey(b.rows));
// Memoized on what it draws: its blurred SVG glow is costly to redraw, and the
// Train tab re-renders for many unrelated reasons.

// How far an arc is filled: a focus point that has barely started still shows a visible stretch.
function fracOf(a) {
  return a && a.target > 0 ? (a.done > 0 ? Math.max(0.06, Math.min(1, a.done / a.target)) : 0) : 0;
}

// ─── A focus point card ───────────────────────────────────────────────────────
// A thin arc in the bottom-right corner fills in gold as the drills are done.
// The corner arc: centre (330,184) r 110 in a 330x184 box pinned to the card's
// bottom-right (the design's svg, preserveAspectRatio xMaxYMax slice). The box
// is min(184, card height - 132) tall and fades in over its top 26pt.
const CORNER_ARC = 'M 250.5 108.0 A 110 110 0 0 1 330 74';
const CORNER_LEN = 88.9;
// Gradient stops along the corner arc's chord: t = position, m = the top fade
// of a boxH-tall box, g/c = the gold's opacity/colour (gold from x 250.5 to endX).
function cornerStops(boxH, endX) {
  const P1 = [250.5, 108]; const d = [79.5, -34]; const dd = d[0] * d[0] + d[1] * d[1];
  const top = 184 - boxH;
  const mix = (a, b, f) => Math.round(a + (b - a) * f);
  const out = [];
  for (let i = 0; i <= 12; i++) {
    const ang = (-136.28 + (46.28 * i) / 12) * Math.PI / 180;
    const x = 330 + 110 * Math.cos(ang);
    const y = 184 + 110 * Math.sin(ang);
    const tt = Math.max(0, Math.min(1, ((x - P1[0]) * d[0] + (y - P1[1]) * d[1]) / dd));
    const m = Math.max(0, Math.min(1, (y - top) / 26));
    const f = endX ? Math.max(0, Math.min(1, (x - 250.5) / Math.max(1, endX - 250.5))) : 0;
    const c = `rgb(${mix(0xe8, 0xf9, f)},${mix(0xb5, 0xdf, f)},${mix(0x30, 0x9b, f)})`;
    out.push({ t: tt, m, g: f, c });
  }
  return out;
}
const TICKS_MAX = 6; // past this many drills the steps show as one bar
// The drill marks. A mark that turns on while the card is up (a drill just
// done) grows in from the left, after the dome has rolled (DM-Motion-Home).
function DrillTicks({ done, target }) {
  const prevDone = useRef(done);
  const grow = useRef(new Animated.Value(1)).current;
  const [fresh, setFresh] = useState(null); // [from, to) of the marks growing
  // Before paint, so a new mark never flashes on before it grows.
  React.useLayoutEffect(() => {
    const from = prevDone.current;
    prevDone.current = done;
    if (done > from && !reduceMotion()) {
      grow.stopAnimation();
      grow.setValue(0);
      setFresh([from, done]);
      Animated.timing(grow, { toValue: 1, delay: DOME_MARK_DELAY, duration: 500, easing: EASE, useNativeDriver: true })
        .start(({ finished }) => { if (finished) setFresh(null); });
    } else if (done !== from) {
      grow.stopAnimation();
      grow.setValue(1);
      setFresh(null);
    }
  }, [done, grow]);
  useEffect(() => () => grow.stopAnimation(), [grow]);
  return (
    <View style={fc.ticks}>
      {Array.from({ length: target }).map((_, i) => (
        fresh && i >= fresh[0] && i < fresh[1] ? (
          <View key={i} style={[fc.tick, { overflow: 'hidden' }]}>
            <Animated.View style={[StyleSheet.absoluteFill, fc.tickOn, { borderRadius: 3, transformOrigin: 'left', transform: [{ scaleX: grow }] }]} />
          </View>
        ) : (
          <View key={i} style={[fc.tick, i < done && fc.tickOn]} />
        )
      ))}
    </View>
  );
}
// `planTag`: the pill a plan point carries during an accepted competition plan
// ("UK Open plan · 1 of 4", CP-S-Home-Plan).
function FocusSlide({ width, height, couple, focus, done, target, action, who, bonus = false, planTag }) {
  const full = target > 0 && done >= target;
  const frac = target > 0 ? Math.min(1, done / target) : 0;
  // The design says min(184, 100% - 132); its render shows the box ~26pt shorter
  // than that reads on a 250pt card, so match the render.
  const boxH = height ? Math.max(0, Math.min(184, height - 158)) : 184;
  const a0 = -136.28 * Math.PI / 180; // angle of the arc's start round its centre
  const endX = 330 + 110 * Math.cos(a0 + frac * 46.28 * Math.PI / 180);
  return (
    <DomeCard tone="warm" style={[fc.card, { width }, height ? { height } : null]} contentStyle={fc.inner}>
      {boxH > 0 ? (
        <View pointerEvents="none" style={[fc.corner, { height: boxH }]}>
          <Svg width={130} height={boxH} viewBox={`200 ${184 - boxH} 130 ${boxH}`}>
            {/* No SVG mask on iOS: both fades (gold from the left, the box's
                26pt top fade) are baked into gradients along the arc's chord. */}
            <Defs>
              <SvgLinear id="cornerBase" x1="250.5" y1="108" x2="330" y2="74" gradientUnits="userSpaceOnUse">
                {cornerStops(boxH, null).map((st, i) => (
                  <Stop key={i} offset={st.t} stopColor="#ffffff" stopOpacity={0.08 * st.m} />
                ))}
              </SvgLinear>
              <SvgLinear id="cornerGold" x1="250.5" y1="108" x2="330" y2="74" gradientUnits="userSpaceOnUse">
                {cornerStops(boxH, endX).map((st, i) => (
                  <Stop key={i} offset={st.t} stopColor={st.c} stopOpacity={st.g * st.m} />
                ))}
              </SvgLinear>
            </Defs>
            <Path d={CORNER_ARC} fill="none" stroke="url(#cornerBase)" strokeWidth={1} />
            {frac > 0 ? (
              <Path d={CORNER_ARC} fill="none" stroke="url(#cornerGold)" strokeWidth={2} strokeLinecap="round" opacity={full ? 0.85 : 0.45} strokeDasharray={[CORNER_LEN * frac, CORNER_LEN]} />
            ) : null}
          </Svg>
        </View>
      ) : null}
      {bonus ? <BonusFrame /> : null}
      {bonus ? <BonusTag /> : null}
      {couple && who ? (
        <PairAvatars initials={who.initials} size={24} label={`with ${who.partner}`} style={fc.who} />
      ) : null}
      {planTag ? <Pill label={planTag} icon={<TrophyIcon size={13} color={Dome.link} />} style={fc.plan} /> : null}
      <Text style={[fc.title, bonus && { paddingRight: 84 }]} numberOfLines={2} accessibilityLabel={bonus ? `Bonus focus: ${focus.name}` : undefined}>{focus.name}</Text>
      {/* A plan point's pill takes a row: on a short card its line runs to one. */}
      {focus.subtitle ? <Text style={fc.desc} numberOfLines={planTag && (!height || height < 236) ? 1 : 2}>{focus.subtitle}</Text> : null}
      <View style={[fc.foot, planTag && { paddingTop: 10 }]}>
        {target > 0 ? (
          <View style={fc.steps}>
            {target > TICKS_MAX ? (
              <View style={fc.bar}>
                <View style={[fc.barFill, { width: `${Math.round(frac * 100)}%` }]} />
              </View>
            ) : (
              <DrillTicks done={done} target={target} />
            )}
            <Text style={fc.stepsTxt} numberOfLines={1}>{done} of {target} drilled</Text>
          </View>
        ) : <View />}
        <SlideAction action={action} full={full} name={focus.name} />
      </View>
    </DomeCard>
  );
}

function SlideAction({ action, full, name }) {
  if (action.kind === 'progress' || action.kind === 'partner') {
    const partner = action.kind === 'partner';
    return (
      <TouchableOpacity style={fc.live} onPress={action.onPress} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={`${action.label}, ${action.timer}`}>
        {partner
          ? <Ionicons name="lock-closed" size={13} color="rgba(255,255,255,0.85)" />
          : <View style={fc.liveDot} />}
        <Text style={[fc.liveTimer, action.over && { color: Dome.gold }]}>{action.timer}</Text>
        <Ionicons name="chevron-forward" size={14} color="rgba(255,255,255,0.6)" />
      </TouchableOpacity>
    );
  }
  const idle = action.kind === 'locked' || action.kind === 'starting';
  if (action.kind === 'locked') {
    return <Text style={fc.lockedTxt} numberOfLines={2}>Finish your session first</Text>;
  }
  const again = full && !idle;
  const label = action.kind === 'starting' ? 'Starting…' : again ? 'Drill again' : 'Start now';
  if (again) {
    return (
      <GhostButton
        label={label}
        icon={<ReplayIcon />}
        onPress={action.onPress}
        disabled={idle}
        accessibilityLabel={`${label}: ${name}`}
      />
    );
  }
  return (
    <GoldButton
      label={label}
      icon={<PlayIcon />}
      onPress={action.onPress}
      disabled={idle}
      accessibilityLabel={`${label}: ${name}`}
    />
  );
}

function Bone({ width, height, radius = 8, color = 'rgba(255,255,255,0.08)', style }) {
  return (
    <View style={[{ width, height, borderRadius: radius, backgroundColor: color }, style]} />
  );
}

// Skeleton shown while a not-yet-prefetched style loads after a toggle. Mirrors
// the style-dependent part (dome + focus cards).
function TrainSwitchSkeleton({ cardWidth }) {
  const pulse = useRef(new Animated.Value(0.4)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 800, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.4, duration: 800, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => { try { loop.stop(); } catch {} };
  }, []);
  return (
    <Animated.View style={{ opacity: pulse }}>
      <View style={{ alignItems: 'center', paddingTop: 70, paddingBottom: 30, gap: 14 }}>
        <Bone width={150} height={64} radius={14} />
        <Bone width={220} height={16} radius={5} />
      </View>
      <View style={{ flexDirection: 'row', paddingHorizontal: Dome.side, gap: CARD_GAP, marginTop: 20 }}>
        <Bone width={cardWidth} height={230} radius={Dome.radiusCard} />
        <Bone width={cardWidth} height={230} radius={Dome.radiusCard} />
      </View>
    </Animated.View>
  );
}

// `preview` (DEV only, src/dev/DevCoupleHome): the screen's data handed in
// whole — nothing is fetched, nothing is written.
export default function HomeScreen({ navigation, preview }) {
  // Pre-mount sibling tabs (LOG + PROFILE) shortly after TRAIN settles, so
  // a tap on either feels instant instead of paying parse + first-fetch
  // cost. Idempotent: subsequent calls are no-ops once the screen renders.
  useEffect(() => {
    if (preview) return undefined; // the preview's navigator holds none of these
    const t = setTimeout(() => {
      try { navigation.preload?.('LOG'); } catch {}
      try { navigation.preload?.('PROFILE'); } catch {}
      // Warm the (lazy, heavy) FocusSession screen so the first "Start" tap
      // doesn't pay its dev-time module-resolution + first-render cost (~seconds
      // in dev with Metro; free in a release bundle). require() loads the
      // module; preload() also pre-mounts it off-screen so the render is paid.
      try { require('../screens/FocusSessionScreen'); } catch {}
      try { navigation.preload?.('FocusSession'); } catch {}
    }, 600);
    return () => clearTimeout(t);
  }, [navigation]);

  const [user, setUser] = useState(null);
  const [slot1, setSlot1] = useState(null);
  const [slot2, setSlot2] = useState(null);
  const [slot3, setSlot3] = useState(null);
  const [sessionCount, setSessionCount] = useState(0);
  const [slot2Count, setSlot2Count] = useState(0);
  const [starting, setStarting] = useState(false);
  const [activeSession, setActiveSessionState] = useState(null);
  const [countdown, setCountdown] = useState(0);
  const [homeOverTime, setHomeOverTime] = useState(0);
  const [sessionsThisWeek, setSessionsThisWeek] = useState(0);
  const [classesThisWeek, setClassesThisWeek] = useState(0);
  const [focusTrainedThisWeek, setFocusTrainedThisWeek] = useState(0);
  const [weekActivity, setWeekActivity] = useState({});
  const [readiness, setReadiness] = useState(null);
  // Latest class still awaiting admin validation. Its focus points are hidden
  // by RLS until approved, so the Train cards would otherwise fall into the
  // misleading "log your next class" empty state. `soloCounts` says whether we
  // can offer anything to train meanwhile — and which tab to send them to.
  const [pendingValidation, setPendingValidation] = useState(null);
  const [soloCounts, setSoloCounts] = useState({ active: 0, past: 0 });
  const [metrics, setMetrics] = useState({ progression: 0, retention: 100, global: 0 });
  const [showFilter, setShowFilter] = useState(false);
  const isParent = useIsParentAccount();
  // Coach answers not read yet — the badge on the Questions button.
  const [unseenAnswers, setUnseenAnswers] = useState(0);
  // Any question at all: the button stays once the answers are read.
  const [questionsN, setQuestionsN] = useState(0);
  // More focus points: the cycle's cards past the 3 slots (a 4th/5th base
  // point, the unlocked bonus), fetched by id. { [id]: focus_points row }.
  const [extraRows, setExtraRows] = useState({});
  // The one-time level sheet ('up' | 'down') and the bonus unlock motion.
  const [levelSheet, setLevelSheet] = useState(null);
  const [levelBusy, setLevelBusy] = useState(false);
  const [unlockOn, setUnlockOn] = useState(false);
  // Competitions (lot 1, design only): the countdown card and an accepted
  // plan. Only a preview hands them in for now — the live Home is unchanged.
  const [previewCard, setCompCard] = useState(null);
  // Early access only (featureFlags.hasCompetitionsAccess): demo data.
  const liveCompCard = useHomeCompetition();
  const compCard = preview ? previewCard : liveCompCard;
  const [previewPlan, setCompPlan] = useState(null);
  const livePlan = useMyPlan();
  const compPlan = preview ? previewPlan : livePlan;
  // A lesson idea the coach accepted (CP-S-Home-Idea), in the same slot.
  const [previewIdea, setCompIdea] = useState(null);
  const liveIdea = useMyNextIdea();
  const compIdea = preview ? previewIdea : liveIdea;
  const levelShownRef = useRef(null);
  const readinessLiveRef = useRef(false);
  const unlockPlayedRef = useRef(null);
  useFocusEffect(useCallback(() => {
    let alive = true;
    countUnseenAnswers().then((n) => { if (alive) setUnseenAnswers(n); }).catch(() => {});
    if (!preview) countMyCoachQuestions().then((n) => { if (alive) setQuestionsN(n); }).catch(() => {});
    return () => { alive = false; };
  }, []));
  // Train doesn't scroll: it keeps clear of the floating tab bar.
  const tabBarSpace = useDomeTabBarSpace();
  const [category, setCategory] = useState(null); // global: 'latin' | 'ballroom' | null

  // The dancer's coach for the style on screen: undefined until read, null when
  // there is none, else the coach ({ pending } while the request waits). With
  // nothing to train, it decides Train's first steps: a studio, then a coach.
  const [coachLink, setCoachLink] = useState(undefined);
  useFocusEffect(useCallback(() => {
    if (preview) { setCoachLink(preview.coachLink ?? null); return undefined; }
    let alive = true;
    (category ? getMyCoachForCategory(category) : getMyCoach())
      .then((c) => { if (alive) setCoachLink(c || null); })
      .catch(() => { if (alive) setCoachLink(undefined); });
    return () => { alive = false; };
  }, [category]));
  const [categorySwitching, setCategorySwitching] = useState(false);
  // ── Couple feature ──
  const [couple, setCouple] = useState(null);
  const [coupleSlots, setCoupleSlots] = useState({ slot1: null, slot2: null, slot3: null });
  const [coupleReadiness, setCoupleReadiness] = useState(null);
  // Solo | Couple tab. Solo comes first and is the default; a running session
  // or a side with nothing to train moves it (effects below).
  const [mode, setMode] = useState('solo');
  const [coupleLock, setCoupleLock] = useState(null);
  const [myUserId, setMyUserId] = useState(null);
  const [lockRemaining, setLockRemaining] = useState(0);
  // Trend bundle for "This week", prefetched per style so the tap opens at once.
  const trendRef = useRef({ cat: undefined, data: null });
  // Latest reviewed lesson on each side, for "Read last lesson summary".
  const [lessons, setLessons] = useState({ solo: null, couple: null });
  const [refreshing, setRefreshing] = useState(false);
  // Train fits on the screen on most phones: then the page is fixed (nothing
  // to scroll up to) and only a pull down does something — it refreshes. When
  // the content is taller than the screen (small phones) it scrolls normally,
  // with the system pull to refresh.
  const [viewportH, setViewportH] = useState(0);
  const [carouselH, setCarouselH] = useState(0);
  const [contentH, setContentH] = useState(0);
  const overflow = viewportH > 0 && contentH > viewportH + 1;
  const pullY = useRef(new Animated.Value(0)).current;
  const pullLogoRef = useRef(null);
  // When the page does scroll (small phones), the pull is read off the scroll.
  const pageScrollRef = useRef(null);
  const pagePull = usePullRefresh({
    refreshing,
    onRefresh: () => handleRefresh(),
    scrollToTop: () => pageScrollRef.current?.scrollTo({ y: 0, animated: true }),
    logoRef: pullLogoRef,
  });
  const pullRef = useRef({ enabled: false, busy: false, armed: false, refresh: null, logo: pullLogoRef });
  pullRef.current.enabled = !overflow;
  const pullResponder = useRef(PanResponder.create({
    // Capture: a pull that starts on a card or a button is still a pull.
    onMoveShouldSetPanResponderCapture: (_, g) => {
      const p = pullRef.current;
      return p.enabled && !p.busy && g.dy > 10 && g.dy > Math.abs(g.dx) * 1.5;
    },
    onPanResponderMove: (_, g) => {
      const y = pullDamp(g.dy);
      pullY.setValue(y);
      const p = pullRef.current;
      p.logo.current?.setProgress(y / PULL_TRIGGER);  // the mark draws itself as the page comes down
      if (!p.armed && y >= PULL_TRIGGER) {
        p.armed = true;
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      } else if (p.armed && y < PULL_TRIGGER) {
        p.armed = false;
      }
    },
    onPanResponderRelease: (_, g) => {
      const p = pullRef.current;
      p.armed = false;
      if (pullDamp(g.dy) < PULL_TRIGGER) {
        Animated.spring(pullY, { toValue: 0, useNativeDriver: true, bounciness: 0, speed: 18 })
          .start(() => p.logo.current?.setProgress(0));
        return;
      }
      p.busy = true;
      Animated.spring(pullY, { toValue: PULL_REST, useNativeDriver: true, bounciness: 0, speed: 18 }).start();
      Promise.resolve(p.refresh?.()).finally(() => {
        Animated.timing(pullY, { toValue: 0, duration: 220, useNativeDriver: true }).start(() => {
          p.busy = false;
          p.logo.current?.setProgress(0);
        });
      });
    },
    onPanResponderTerminate: () => {
      const p = pullRef.current;
      p.armed = false;
      Animated.spring(pullY, { toValue: 0, useNativeDriver: true, bounciness: 0, speed: 18 })
        .start(() => p.logo.current?.setProgress(0));
    },
    onPanResponderTerminationRequest: () => false,
  })).current;
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const carouselRef = useRef(null);
  const carouselIdxRef = useRef(0);
  const [isLoading, setIsLoading] = useState(true);
  // True once the first load cycle has resolved the focus slots. Until then, an
  // empty focus area means "still loading" (show skeleton), not "no focus points"
  // (show the empty state) — avoids the misleading "log your next class" flash.
  const [initialLoadDone, setInitialLoadDone] = useState(false);
  const hasLoadedRef = useRef(false);
  // Throttle background refreshes: if the user pops back to TRAIN within
  // FRESH_TTL ms of the last successful load, skip the network round-trip.
  const FRESH_TTL = 60000; // 60s
  const lastLoadRef = useRef(0);
  // A parent who switched child: whatever this screen holds is the other child's.
  const subjectRef = useRef(subjectVersion());
  // Per-style data cache so the Latin/Ballroom toggle is instant. Keyed by
  // category ('latin' | 'ballroom'); each entry is a full bundle of the slots,
  // readiness, couple data and session counts for that style. We snapshot the
  // style we leave, prefetch the other style after load, and stale-while-
  // revalidate on every switch. Cleared whenever load() refetches everything.
  const categoryCacheRef = useRef({});
  // Monotonic guard so a slow background revalidate can't clobber the screen
  // after the user has toggled again.
  const switchSeqRef = useRef(0);

  // Fetch the complete per-style data bundle (solo slots + readiness, couple
  // slots + readiness, and the two solo session counts). Used by the toggle,
  // the background prefetch, and the revalidate-after-cache-hit path.
  // One round-trip for a style's solo + couple cards. Shape kept identical to the
  // old multi-query version so applyCategoryData / the toggle path are unchanged.
  // (The 2nd arg is now resolved server-side and ignored — kept for call sites.)
  async function fetchCategoryData(cat) {
    const b = await getTrainFocus(cat);
    if (!b) {
      return {
        slot1: null, slot2: null, slot3: null, readiness: null,
        coupleSlots: { slot1: null, slot2: null, slot3: null }, coupleReadiness: null,
        sessionCount: 0, slot2Count: 0,
        // error → callers keep the current cards rather than blanking them.
        error: true,
      };
    }
    const ss = b.solo?.slots || [];
    const cs = b.couple?.slots || [];
    return {
      slot1: ss[0] || null, slot2: ss[1] || null, slot3: ss[2] || null,
      readiness: b.solo?.readiness ?? null,
      coupleSlots: { slot1: cs[0] || null, slot2: cs[1] || null, slot3: cs[2] || null },
      coupleReadiness: b.couple?.readiness ?? null,
      sessionCount: b.sessionCounts?.slot1 ?? 0,
      slot2Count: b.sessionCounts?.slot2 ?? 0,
      error: false,
    };
  }

  // Which style to open on when the dancer has never chosen one. Latin was the
  // convention, and a dancer whose profile says "Latin & Ballroom" but whose
  // lessons are all Ballroom opened on an empty plan — the focus points were
  // there, one tap away, and the app looked like it had lost them. So: probe
  // Latin (still the default when both hold something, and when neither does),
  // and fall back to Ballroom when Latin is empty and Ballroom is not. The
  // bundle it fetched is handed back so the caller does not fetch it twice.
  async function resolveDefaultStyle() {
    const hasContent = (d) => !!(d && !d.error && (d.slot1 || d.coupleSlots?.slot1));
    const latin = await fetchCategoryData('latin');
    if (hasContent(latin)) return { cat: 'latin', data: latin };
    const ballroom = await fetchCategoryData('ballroom');
    if (hasContent(ballroom)) return { cat: 'ballroom', data: ballroom };
    return { cat: 'latin', data: latin };
  }

  // Push a fetched bundle into the on-screen state.
  function applyCategoryData(d, hasCouple) {
    setSlot1(d.slot1);
    setSlot2(d.slot2);
    setSlot3(d.slot3);
    readinessLiveRef.current = true; // from the network: the unlock motion may play
    setReadiness(d.readiness);
    if (hasCouple) {
      setCoupleSlots(d.coupleSlots || { slot1: null, slot2: null, slot3: null });
      setCoupleReadiness(d.coupleReadiness ?? null);
    }
    setSessionCount(d.sessionCount || 0);
    setSlot2Count(d.slot2Count || 0);
  }

  // The newest reviewed lesson on each side. Reuses getClassInputs (cached), the
  // same list ClassDetail opens from, so the summary opens instantly.
  async function loadLessons(coupleId) {
    const list = await getClassInputs();
    // A newer lesson whose focus points aren't ready yet takes the tile over
    // ("Focus points coming soon", board DM-Home-Pending): `_preparing`.
    // A lesson stuck in the pipeline for over a week doesn't hold the tile.
    const reviewed = (c) => c.status === 'scored' && !c.admin_rejected_at;
    const preparing = (c) => isLessonPreparing(c) && Date.now() - new Date(c.created_at).getTime() < 7 * 86400000;
    const latest = (c) => !c.admin_rejected_at && (preparing(c) || reviewed(c));
    const solo = list.find((c) => latest(c) && !c.couple_id) || null;
    const coupleLesson = coupleId ? (list.find((c) => latest(c) && c.couple_id === coupleId) || null) : null;
    // One count everywhere (lessonFocusPoints.js): own points ready for the
    // dancer + a couple lesson's shared points — the Lessons list and the
    // lesson page read the same number.
    let coupleCounts = {};
    if (coupleLesson && !preparing(coupleLesson)) {
      coupleCounts = await getCoupleLessonFocusCounts([coupleLesson.id]).catch(() => ({}));
    }
    setLessons({
      solo: solo && {
        ...solo,
        corrections: lessonFocusCount(solo, coupleCounts),
        _preparing: preparing(solo),
      },
      couple: coupleLesson && { ...coupleLesson, corrections: lessonFocusCount(coupleLesson, coupleCounts), _preparing: preparing(coupleLesson) },
    });
  }

  async function load(catOverride) {
    // A full refetch invalidates the per-style toggle cache; the prefetch
    // effect repopulates the other style once this lands.
    categoryCacheRef.current = {};
    // The Latin/Ballroom toggle is GLOBAL: one style applies to both the solo
    // and couple cards. It only appears when the union of what the dancer does
    // solo AND what the couple does spans BOTH styles — otherwise there's
    // nothing to toggle. A side is later hidden if its owner doesn't do the
    // selected style (handled in render). Couple is fetched up-front (parallel
    // with the user) because the toggle's default depends on it.
    const [u, coupleRaw, pendingCls] = await Promise.all([
      getUser(),
      getMyCouple().catch(() => null),
      getClassPendingValidation().catch(() => null),
    ]);
    const coupleV = linkedCoupleOnly(coupleRaw);
    setPendingValidation(pendingCls);
    const soloLatin = (u?.dance_style || '').includes('Latin');
    const soloBallroom = (u?.dance_style || '').includes('Ballroom');
    const availLatin = soloLatin || !!coupleV?.doesLatin;
    const availBallroom = soloBallroom || !!coupleV?.doesBallroom;
    const both = availLatin && availBallroom;
    let cat = catOverride;
    let preloaded = null;
    if (cat === undefined) {
      if (both) {
        const saved = await AsyncStorage.getItem(CATEGORY_STORAGE_KEY).catch(() => null);
        if (saved === 'latin' || saved === 'ballroom') {
          cat = saved;
        } else {
          preloaded = await resolveDefaultStyle();
          cat = preloaded.cat;
          // Persist it like a toggle, so the cold-start path (which reads this
          // key before anything is fetched) opens on the same side next time.
          AsyncStorage.setItem(CATEGORY_STORAGE_KEY, cat).catch(() => {});
        }
      } else {
        cat = null; // single-style across the union → no filter needed
      }
    }
    setShowFilter(both);
    setCategory(cat);
    // Counts are category-scoped, so they can only be fetched once `cat` is
    // resolved. Non-blocking: they only gate the pending-validation CTA.
    getSoloFocusCounts(cat).then(setSoloCounts).catch(() => {});

    // Pre-warm the AI assistant context so the chat in FocusSessionScreen
    // has a warm cache. Deferred 2s so it doesn't compete with the
    // Supabase fetches that produce the first paint.
    setTimeout(() => { getTeacherContextForAI().catch(() => {}); }, 2000);

    // ─── First paint blocks ONLY on the hero focus (the get_train_focus bundle).
    // The week stats, metrics and last lessons aren't needed for it, so they
    // fill in just after (below) instead of adding round-trips to the
    // cold-start critical path.
    setMyUserId(u?.id || null);
    const coupleId = coupleV?.coupleId || null;
    const catData = preloaded && preloaded.cat === cat ? preloaded.data : await fetchCategoryData(cat);
    setUser(u);
    setCouple(coupleV);
    // A transient failure returns { error:true } with null slots — DON'T apply it,
    // or focus points already on screen vanish into the "log your next class"
    // empty state. Keep the current (cached) cards until a clean fetch lands.
    if (!catData.error) {
      applyCategoryData(catData, !!coupleId);
      persistStyleData(cat, catData);
    }
    lastLoadRef.current = Date.now();
    loadLessons(coupleId).catch(() => {});
    setTimeout(() => {
      getStudentDashboard(cat)
        .then((d) => { if (d) trendRef.current = { cat, data: d }; })
        .catch(() => {});
    }, 1500);

    // ─── Couple lock (category-independent) ──
    if (coupleId) {
      getCoupleLock(coupleId).then(setCoupleLock).catch(() => setCoupleLock(null));
      // Cache the couple slice for instant paint on reopen — only when there's
      // a focus to show (don't poison the next launch with an empty couple).
      if (catData.coupleSlots?.slot1) {
        AsyncStorage.setItem(COUPLE_CACHE_KEY, JSON.stringify({
          couple: coupleV, coupleSlots: catData.coupleSlots,
          coupleReadiness: catData.coupleReadiness ?? null, category: cat,
        })).catch(() => {});
      }
    } else {
      setCoupleSlots({ slot1: null, slot2: null, slot3: null });
      setCoupleReadiness(null);
      setCoupleLock(null);
      AsyncStorage.removeItem(COUPLE_CACHE_KEY).catch(() => {}); // unpaired → drop stale couple
    }

    // ─── Week stats + metrics (non-blocking) → fill in after the hero, then
    // persist the full cache snapshot once everything has landed. ──
    Promise.all([
      getTrainingSessionsThisWeek(),
      getSessionsThisWeek(),
      getFocusTrainedThisWeek(),
      getWeekActivity(),
      u?.id ? getAllStudentMetrics(u.id, cat).catch(() => null) : Promise.resolve(null),
    ]).then(([sessions, classes, focusTrained, wa, m]) => {
      setSessionsThisWeek(sessions);
      setClassesThisWeek(classes);
      setFocusTrainedThisWeek(focusTrained);
      setWeekActivity(wa || {});
      const metricsFinal = m || { progression: 0, retention: 100, global: 0 };
      if (m) setMetrics(metricsFinal);
      // Persist the FULL snapshot — only when there's a focus to show (caching an
      // empty/failed load would poison the next launch into the empty state).
      if (catData.slot1) {
        AsyncStorage.setItem(HOME_CACHE_KEY, JSON.stringify({
          ts: Date.now(),
          user: u, slot1: catData.slot1, slot2: catData.slot2, slot3: catData.slot3,
          sessionCount: catData.sessionCount, slot2Count: catData.slot2Count,
          sessionsThisWeek: sessions, classesThisWeek: classes,
          focusTrainedThisWeek: focusTrained, weekActivity: wa || {}, metrics: metricsFinal,
          readiness: catData.readiness ?? null,
          category: cat,
          // Whether the toggle shows: it follows the dancer's styles AND the
          // couple's, which the cached user alone can't tell on a cold start.
          showFilter: both,
        })).catch(() => {});
      }
    }).catch(() => {});
  }

  // Switching style only changes the focus slots + readiness — NOT the week
  // activity, metrics, etc. The other style is prefetched after load, so the
  // common back-and-forth toggle is instant (cache hit → swap now, refresh
  // quietly). Only an un-prefetched style shows the switch skeleton.
  async function handleSelectCategory(next) {
    if (next === category) return;
    AsyncStorage.setItem(CATEGORY_STORAGE_KEY, next).catch(() => {});
    getSoloFocusCounts(next).then(setSoloCounts).catch(() => {});

    const prev = category;
    const hasCouple = !!(couple?.coupleId);
    // Snapshot the style we're leaving so toggling back is instant.
    if (prev) {
      categoryCacheRef.current[prev] = {
        slot1, slot2, slot3, readiness,
        coupleSlots, coupleReadiness, sessionCount, slot2Count,
      };
    }

    setCategory(next); // optimistic — title + side visibility flip now
    const seq = ++switchSeqRef.current;

    const cached = categoryCacheRef.current[next];
    if (cached) {
      // Instant swap from in-memory cache, then refresh in the background.
      applyCategoryData(cached, hasCouple);
      fetchCategoryData(next).then((d) => {
        if (d.error) return; // keep the cached view rather than blanking it
        categoryCacheRef.current[next] = d;
        persistStyleData(next, d);
        if (switchSeqRef.current === seq) applyCategoryData(d, hasCouple);
      }).catch(() => {});
      return;
    }

    // No in-memory cache → paint instantly from the persisted style cache if we
    // have it (covers the first toggle after a cold start, before the prefetch
    // warms it). Only show the skeleton when there's nothing cached at all.
    let paintedFromDisk = false;
    try {
      const raw = await AsyncStorage.getItem(STYLE_CACHE_KEY + (next || 'all'));
      if (raw && switchSeqRef.current === seq) {
        const d = JSON.parse(raw);
        categoryCacheRef.current[next] = d;
        applyCategoryData(d, hasCouple);
        paintedFromDisk = true;
      }
    } catch {}
    if (!paintedFromDisk && switchSeqRef.current === seq) setCategorySwitching(true);
    try {
      const d = await fetchCategoryData(next);
      if (!d.error) {
        categoryCacheRef.current[next] = d;
        persistStyleData(next, d);
        if (switchSeqRef.current === seq) applyCategoryData(d, hasCouple);
      }
    } catch {}
    if (switchSeqRef.current === seq) setCategorySwitching(false);
  }

  // Prefetch the OTHER style in the background once the screen has loaded, so
  // the first Latin↔Ballroom toggle is instant instead of a ~cold round-trip.
  // Re-runs after each switch to keep the newly-opposite style warm.
  useEffect(() => {
    if (preview || !showFilter || isLoading || !category) return;
    const other = category === 'latin' ? 'ballroom' : 'latin';
    if (categoryCacheRef.current[other]) return;
    let cancelled = false;
    // Defer so the prefetch yields to the initial screen's own secondary
    // waves (session counts, metrics, AI pre-warm) on slow connections.
    const t = setTimeout(() => {
      fetchCategoryData(other)
        .then((d) => { if (!cancelled && !d.error) { categoryCacheRef.current[other] = d; persistStyleData(other, d); } })
        .catch(() => {});
    }, 1200);
    return () => { cancelled = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showFilter, isLoading, category, couple?.coupleId]);

  useFocusEffect(useCallback(() => {
    if (subjectRef.current !== subjectVersion()) {
      subjectRef.current = subjectVersion();
      lastLoadRef.current = 0;
      categoryCacheRef.current = {};
    }
    // A session saved / a point handed away with the "?" since the last load:
    // refetch now rather than show the plan as it was for up to a minute.
    if (consumeTrainStale()) {
      lastLoadRef.current = 0;
      categoryCacheRef.current = {};
    }
    if (preview) {
      const cs = preview.coupleSlots || [];
      const ss = preview.slots || [];
      setUser(preview.user || null);
      setCategory(preview.category ?? null);
      setShowFilter(!!preview.showFilter);
      setSlot1(ss[0] || null); setSlot2(ss[1] || null); setSlot3(ss[2] || null);
      setReadiness(preview.readiness || null);
      setExtraRows(Object.fromEntries((preview.extra || []).map((r) => [r.id, r])));
      setCouple(preview.couple || null);
      setCoupleSlots({ slot1: cs[0] || null, slot2: cs[1] || null, slot3: cs[2] || null });
      setCoupleReadiness(preview.coupleReadiness || null);
      setLessons(preview.lessons || { solo: null, couple: null });
      setWeekActivity(preview.weekActivity || {});
      setCompCard(preview.competitionCard || null);
      setCompPlan(preview.competitionPlan || null);
      setCompIdea(preview.lessonIdea || null);
      setUnseenAnswers(0);
      hasLoadedRef.current = true;
      setIsLoading(false);
      setInitialLoadDone(true);
      fadeAnim.setValue(1);
      return undefined;
    }
    const isFirst = !hasLoadedRef.current;
    if (isFirst) setIsLoading(true);
    const reveal = () => {
      fadeAnim.setValue(0);
      Animated.timing(fadeAnim, { toValue: 1, duration: 200, useNativeDriver: true }).start();
      // First real content is on screen — let App.js drop the cold-start logo.
      markFirstScreenReady();
    };
    async function init() {
      let hadCache = false;
      let cacheTs = 0;
      let revealed = false;
      let cacheMatchesToggle = false;
      if (isFirst) {
        try {
          const [raw, savedCat] = await Promise.all([
            AsyncStorage.getItem(HOME_CACHE_KEY),
            AsyncStorage.getItem(CATEGORY_STORAGE_KEY),
          ]);
          if (raw) {
            const c = JSON.parse(raw);
            hadCache = true;
            cacheTs = c.ts || 0;
            const isBoth = typeof c.showFilter === 'boolean'
              ? c.showFilter
              : c.user?.dance_style === 'Latin & Ballroom';
            // Single source of truth for the active style = the persisted toggle.
            // NEVER let a stale HOME_CACHE.category override it — that mismatch is
            // what made the Train toggle "revert on its own".
            const wantCat = isBoth ? (savedCat === 'ballroom' ? 'ballroom' : 'latin') : null;
            cacheMatchesToggle = (c.category ?? null) === wantCat;
            setUser(c.user);
            setShowFilter(isBoth);
            setCategory(wantCat);
            // Category-independent stats always paint from cache — except the
            // week ones from a cache written before this Monday: those dots
            // are last week's (a Monday open showed them as this week's).
            setSessionCount(c.sessionCount || 0);
            setSlot2Count(c.slot2Count || 0);
            if ((c.ts || 0) >= thisMondayMs()) {
              setSessionsThisWeek(c.sessionsThisWeek || 0);
              setClassesThisWeek(c.classesThisWeek || 0);
              setFocusTrainedThisWeek(c.focusTrainedThisWeek || 0);
              setWeekActivity(c.weekActivity || {});
            }
            if (c.metrics) setMetrics(c.metrics);
            // Focus slots/readiness only paint when the cache is for the style the
            // toggle is on; otherwise they're the other style → keep the skeleton
            // until load() fetches the right one (now a single fast RPC).
            if (cacheMatchesToggle) {
              setSlot1(c.slot1);
              setSlot2(c.slot2);
              setSlot3(c.slot3 || null);
              setReadiness(c.readiness || null);
              if (cacheTs) lastLoadRef.current = cacheTs;
              setIsLoading(false); // stale-while-revalidate: show cache instantly
              reveal(); // fade cached content in NOW, even while the refresh runs
              revealed = true;
            }
          }
          // Couple slice — separate cache key, applied even if the solo cache
          // was empty, so the couple focus paints instantly on reopen instead
          // of waiting on the cold-start couple fetch.
          const rawC = await AsyncStorage.getItem(COUPLE_CACHE_KEY);
          if (rawC) {
            const cc = JSON.parse(rawC);
            if (cc.couple && !isGuestCouple(cc.couple)) setCouple(cc.couple);
            if (cc.coupleSlots) setCoupleSlots(cc.coupleSlots);
            setCoupleReadiness(cc.coupleReadiness ?? null);
          }
        } catch {}
      }
      // Skip the network refresh entirely if cache is fresh (< FRESH_TTL).
      // Tab switches & quick back-nav feel instant, no spinner flash.
      const fresh = isFirst
        ? hadCache && cacheTs && cacheMatchesToggle && (Date.now() - cacheTs < FRESH_TTL)
        : (Date.now() - lastLoadRef.current < FRESH_TTL);
      if (!fresh) {
        try { await load(); } catch {}
      } else if (isFirst) {
        // A fresh cache skips load(), but the last lessons aren't cached.
        getMyCouple()
          .then((cv) => loadLessons(cv?.coupleId || null))
          .catch(() => {});
      }
      hasLoadedRef.current = true;
      setIsLoading(false);
      setInitialLoadDone(true);
      // No cache → the skeleton was showing; fade the real content in now.
      if (isFirst && !revealed) reveal();
    }
    init();

    // Sync active session state
    const current = getActiveSession();
    setActiveSessionState(current);
    setCountdown(Math.floor(getSessionTimeLeft()));

    const unsub = subscribeToActiveSession((s) => {
      setActiveSessionState(s);
      setCountdown(s ? Math.floor(getSessionTimeLeft()) : 0);
    });

    const tick = setInterval(() => {
      const s = getActiveSession();
      if (s) {
        const tl = Math.floor(getSessionTimeLeft());
        setCountdown(tl);
        if (tl <= 0) {
          // Paused: frozen at the pause (pausedElapsed), not still running.
          const trained = s.pausedElapsed !== undefined ? s.pausedElapsed : (Date.now() - s.startedAt) / 1000;
          const over = Math.floor(trained - s.duration * 60);
          setHomeOverTime(Math.max(0, over));
        } else {
          setHomeOverTime(0);
        }
      }
    }, 1000);

    return () => {
      unsub();
      clearInterval(tick);
    };
  }, []));

  // Pull to refresh: everything Train shows is refetched — including the
  // lessons list and the Trend bundle, which otherwise ride their caches.
  async function handleRefresh() {
    setRefreshing(true);
    invalidateCache('classInputs');
    trendRef.current = { cat: undefined, data: null };
    try { await load(); } catch {}
    setRefreshing(false);
  }
  pullRef.current.refresh = handleRefresh;

  // The Profile dashboard bundle behind Trend and Readiness, for this style.
  async function dashboardBundle() {
    const cat = category;
    if (trendRef.current.cat === cat && trendRef.current.data) return trendRef.current.data;
    const data = await getStudentDashboard(cat).catch(() => null);
    if (data) trendRef.current = { cat, data };
    return data;
  }

  async function openTrend() {
    const data = await dashboardBundle();
    if (!data) return;
    navigation.navigate('StatsDetail', {
      kind: 'trend',
      data,
      scope: `${styleName}${paired ? ' · Solo' : ''}`,
    });
  }

  // Opens on the side on screen, with the very readiness the dial shows, so the
  // detail can't disagree with it.
  async function openReadiness() {
    const data = await dashboardBundle();
    if (!data) return;
    navigation.navigate('StatsDetail', {
      kind: 'readiness',
      data: { ...data, readiness: sideReadiness },
      scope: `${styleName}${paired ? (isCouple ? ' · Couple' : isMixed ? '' : ' · Solo') : ''}`,
      coupleId: isCouple ? couple?.coupleId : undefined,
    });
  }

  async function handleStartSession(focusPoint, rank, count, { bonus = false } = {}) {
    if (starting || !focusPoint?.id) return;
    if (getActiveSession()) return;
    setStarting(true);
    const sessionId = await startTrainingSession(slot1?.id, slot2?.id || null);
    setStarting(false);
    navigation.navigate('FocusSession', {
      focusPointId: focusPoint.id,
      sessionId,
      rank,
      sessionCount: count,
      ...(bonus ? { bonus: true } : {}),
    });
  }

  // Couple training. The couple-wide lock + FocusSession couple handling land in
  // M5; for now this navigates with couple params (dormant until couple focus
  // points exist via a couple class).
  async function handleStartCoupleSession(focusPoint) {
    if (starting || !focusPoint?.id || !couple?.coupleId) return;
    if (getActiveSession() || partnerLock) return;
    // Navigate immediately, exactly like the solo path — no pre-nav network so
    // the screen opens instantly instead of stalling on a serialized-pooler
    // round-trip. The partnerLock guard above already blocks the known-busy
    // case, and acquireCoupleLock inside the session is the atomic gate that
    // bounces a genuine race (alert + goBack). We pass the full focus row
    // (getCoupleSlots already select('*')-ed it) so FocusSession skips its own
    // getCoupleFocusPointById fetch and paints from params.
    setStarting(true);
    const sessionId = await startTrainingSession(focusPoint.id, null);
    setStarting(false);
    navigation.navigate('FocusSession', {
      focusPointId: focusPoint.id,
      focusPointData: focusPoint,
      sessionId,
      rank: 0,
      sessionCount: 0,
      couple: true,
      coupleId: couple.coupleId,
    });
  }

  const isSessionActive = !!activeSession;
  // Which side is actually training — the chrono + lock must land on the right
  // card. activeSession carries `couple` (set by FocusSessionScreen on start).
  const coupleSessionActive = isSessionActive && activeSession.couple === true;
  const soloSessionActive = isSessionActive && !activeSession.couple;
  const paired = !!couple;

  // Global Latin/Ballroom filter. A side is shown only if its owner actually
  // does the selected style — so picking Ballroom hides the solo side for a
  // Latin-only dancer whose couple does Ballroom (and vice-versa). When there's
  // no active filter (category null), everything shows as before.
  const soloDoesLatin = (user?.dance_style || '').includes('Latin');
  const soloDoesBallroom = (user?.dance_style || '').includes('Ballroom');
  const soloInStyle = !category || (category === 'latin' ? soloDoesLatin : soloDoesBallroom);
  const coupleInStyle = !category || (category === 'latin' ? !!couple?.doesLatin : !!couple?.doesBallroom);
  // Couple lock — live mirror: when the partner holds the lock, the couple side
  // shows their training EXACTLY like training it yourself (tab forced + "is
  // training" on the card + every Start locked).
  const partnerLock = (coupleLock && myUserId && coupleLock.lockedByUserId !== myUserId) ? coupleLock : null;
  const coupleInProgress = coupleSessionActive || !!partnerLock;
  const anyInProgress = isSessionActive || !!partnerLock;
  const soloHasFocus = !!slot1;
  const coupleHasFocus = !!(coupleSlots && coupleSlots.slot1);
  // The side that's actually training stays visible regardless of the style
  // filter (can't hide a running session behind a filter); the idle side still
  // follows the filter.
  const soloVisible = soloInStyle || soloSessionActive;
  const coupleVisible = paired && (coupleInStyle || coupleInProgress);
  // Both sides on screen: the couple's focus points sit among the dancer's own
  // (DP-Couple-Home), each labelled with the partner — no Solo/Couple tabs.
  const mixedSides = soloVisible && coupleVisible;
  const viewMode = mixedSides ? 'mixed' : coupleVisible ? 'couple' : 'solo';

  // Solo ↔ Couple slide. The tabs answer the tap at once; everything below
  // them slides out towards the side being left, the other side's content is
  // swapped in (shownMode lags viewMode by the exit) and slides in from the
  // opposite edge. Only a tap slides — a mode set by a session or by the data
  // just swaps.
  const [shownMode, setShownMode] = useState(viewMode);
  const modeSlideX = useRef(new Animated.Value(0)).current;
  const modeSlideO = useRef(new Animated.Value(1)).current;
  const modeTapRef = useRef(false);
  const modeTargetRef = useRef(viewMode);
  modeTargetRef.current = viewMode;
  useEffect(() => {
    if (shownMode === viewMode) { modeTapRef.current = false; return; }
    if (!modeTapRef.current) { setShownMode(viewMode); return; }
    modeTapRef.current = false;
    // Couple sits to the right of Solo: going there pushes the page left.
    const dir = viewMode === 'couple' ? -1 : 1;
    const shift = Dimensions.get('window').width * 0.45;
    modeSlideX.stopAnimation();
    modeSlideO.stopAnimation();
    Animated.parallel([
      Animated.timing(modeSlideX, { toValue: dir * shift, duration: 150, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      Animated.timing(modeSlideO, { toValue: 0, duration: 150, useNativeDriver: true }),
    ]).start(({ finished }) => {
      if (!finished) return;
      setShownMode(modeTargetRef.current);
      modeSlideX.setValue(-dir * shift);
      Animated.parallel([
        Animated.timing(modeSlideX, { toValue: 0, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(modeSlideO, { toValue: 1, duration: 220, useNativeDriver: true }),
      ]).start();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode]);
  const modeSlideStyle = { opacity: modeSlideO, transform: [{ translateX: modeSlideX }] };

  // A running session (yours or your partner's) opens its own tab.
  const forcedMode = soloSessionActive ? 'solo' : coupleInProgress ? 'couple' : null;
  useEffect(() => {
    if (forcedMode) setMode(forcedMode);
  }, [forcedMode]);
  // When only one side has focus points in progress, open that side.
  useEffect(() => {
    if (forcedMode) return;
    if (!soloHasFocus && coupleHasFocus) setMode('couple');
    else if (soloHasFocus && !coupleHasFocus) setMode('solo');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [soloHasFocus, coupleHasFocus]);

  useEffect(() => {
    const cid = couple?.coupleId;
    if (!cid || preview) return;
    // Only a real change re-renders: the 4s poll used to hand back a new object
    // each time, so the Train tab re-rendered every 4s, even behind a session.
    const lockKey = (l) => (l ? `${l.lockedByUserId}|${l.coupleFocusPointId}|${l.startedAt}|${l.durationMinutes}|${l.focusPointName || ''}` : '');
    const refetchLock = () => getCoupleLock(cid)
      .then((next) => setCoupleLock((prev) => (lockKey(prev) === lockKey(next) ? prev : next)))
      .catch(() => {});
    const ch = supabase
      .channel(`home-couple-${cid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'couple_focus_locks', filter: `couple_id=eq.${cid}` },
        (payload) => {
          // DELETE = partner cancelled / finished → clear instantly (skip the
          // re-fetch round-trip). INSERT/UPDATE → re-fetch for the focus name.
          if (payload.eventType === 'DELETE') setCoupleLock(null);
          else refetchLock();
        })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'couple_practice_logs', filter: `couple_id=eq.${cid}` },
        () => { getCoupleReadiness(cid, category).then(setCoupleReadiness).catch(() => {}); })
      .subscribe();
    // Always-on fallback poll (not just while a lock is shown): on free-tier,
    // realtime can drop the INSERT (partner starts → "X is training" never
    // appears) OR the DELETE (partner cancels/restarts → never clears). A light
    // 4s re-check guarantees BOTH directions reflect within a few seconds.
    const poll = setInterval(refetchLock, 4000);
    return () => { supabase.removeChannel(ch); clearInterval(poll); };
  }, [couple?.coupleId, category]);

  useEffect(() => {
    if (!partnerLock) { setLockRemaining(0); return; }
    const compute = () => {
      const end = new Date(partnerLock.startedAt).getTime() + (partnerLock.durationMinutes || 7) * 60000;
      setLockRemaining(Math.max(0, Math.floor((end - Date.now()) / 1000)));
    };
    compute();
    const id = setInterval(compute, 1000);
    // (Lock refresh is handled by the always-on poll in the subscription effect.)
    return () => { clearInterval(id); };
  }, [partnerLock?.coupleFocusPointId, partnerLock?.startedAt]);
  const activeFocusName = activeSession?.focusPointName ?? null;

  // ─── The side on screen ──────────────────────────────────────────────────
  const isCouple = shownMode === 'couple';
  const isMixed = shownMode === 'mixed';
  const coupleItems = (isCouple || isMixed) ? [coupleSlots.slot1, coupleSlots.slot2, coupleSlots.slot3].filter(Boolean) : [];
  // More focus points (solo only): the cycle's base points past the 3 slots,
  // and the unlocked bonus first. A server without the feature has no cycle:
  // the slots alone, as before.
  const more = moreFocus(isCouple || isMixed ? null : readiness);
  // The dancer's own cycle, also when the couple's cards share the row (mixed):
  // bonus cards, extra base cards and the unlock motion follow it; the dome
  // keeps the merged reading in mixed mode.
  const moreSolo = moreFocus(isCouple ? null : readiness);
  const slotItems = [slot1, slot2, slot3].filter(Boolean);
  const baseExtra = moreSolo.hasCycle
    ? (readiness?.focuses || []).map((f) => f.focusPointId).filter((id) => !slotItems.some((s) => s.id === id)).map((id) => extraRows[id]).filter(Boolean)
    : [];
  const bonusIds = new Set(moreSolo.plus ? moreSolo.bonus.map((b) => b.focusPointId) : []);
  const bonusItems = moreSolo.plus
    ? moreSolo.bonus.map((b) => extraRows[b.focusPointId] || { id: b.focusPointId, name: b.name, subtitle: null })
    : [];
  const soloItems = isCouple ? [] : [...bonusItems, ...slotItems, ...baseExtra];
  const allItems = [...coupleItems, ...soloItems];
  // An accepted competition plan: its points take the place of the others
  // (rule 15). Only when they are among the dancer's points (never empty).
  const planIds = compPlan?.pointIds;
  const items = planIds?.length && allItems.some((f) => planIds.includes(f.id))
    ? allItems.filter((f) => planIds.includes(f.id))
    : allItems;
  // Which cards are the pair's (ids are uuids from two tables, never shared).
  const coupleIds = new Set(coupleItems.map((f) => f.id));
  // A session started on a focus that isn't among the cards (e.g. from All
  // focus points) still gets its card, first, so it can be resumed from here.
  const liveCouple = (isCouple || isMixed) && (coupleSessionActive || (!!partnerLock && !soloSessionActive));
  const liveId = liveCouple
    ? (coupleSessionActive ? activeSession?.focusPointId : partnerLock?.coupleFocusPointId)
    : (!isCouple && soloSessionActive ? activeSession?.focusPointId : null);
  if (liveId && !items.some((f) => f.id === liveId)) {
    items.unshift({
      id: liveId,
      name: (partnerLock && !coupleSessionActive && liveCouple) ? partnerLock.focusName : (activeFocusName || 'Focus point'),
      subtitle: null,
    });
  }
  if (liveId && liveCouple) coupleIds.add(liveId);
  const isCoupleFocus = (f) => !!f && coupleIds.has(f.id);
  // Mixed: one readiness over both plans, counted the way the server counts
  // each (drills done, capped at the target, over the sum of the targets).
  const sideReadiness = isCouple ? coupleReadiness : isMixed ? mergeReadiness(coupleReadiness, readiness) : readiness;
  const focuses = sideReadiness?.focuses ?? [];
  const progressOf = (fp) => {
    const r = focuses.find((f) => f.focusPointId === fp.id)
      || (bonusIds.has(fp.id) ? moreSolo.bonus.find((b) => b.focusPointId === fp.id) : null);
    const target = r?.target ?? fp.train_target ?? (fp.tier ? (fp.tier === 'critical' ? 3 : 2) : 0);
    return { done: Math.min(r?.done ?? 0, target), target };
  };
  const doneN = focuses.filter((f) => (f.target ?? 0) > 0 && (f.done ?? 0) >= f.target).length;
  const openN = focuses.length - doneN;
  const drillsLeft = focuses.reduce((n, f) => n + Math.max(0, (f.target ?? 0) - (f.done ?? 0)), 0);
  const soloPending = !isCouple && !!pendingValidation;
  // Nothing to train and no coach yet: Train walks a new dancer to one — their
  // studio first (their coach and group lessons come through it), then the coach.
  const setupStep = (!isCouple && focuses.length === 0 && items.length === 0 && !soloPending && coachLink !== undefined)
    ? coachLink?.pending ? 'waiting'
      : coachLink ? null
        : !(user?.studio_id || user?.studio?.id) ? 'studio' : 'coach'
    : null;
  const coachFirst = firstName(coachLink?.name) || 'your coach';
  const SETUP = {
    studio: { lead: 'Add your studio to get started', sub: 'Your coach and your group lessons come through your studio.' },
    coach: { lead: 'Link your coach', sub: 'Their corrections become the focus points you train here.' },
    waiting: { lead: `Waiting for ${coachFirst} to accept`, sub: 'Your focus points arrive once they accept you.' },
  };
  const bonusN = more.plus ? more.bonus.length : 0;
  const lead = compPlan && !setupStep ? `${compPlan.total - compPlan.done} left before the ${compPlan.competitionName}`
    : setupStep ? SETUP[setupStep].lead : focuses.length === 0
    ? (soloPending ? 'Your latest lesson is being reviewed' : 'Nothing to prepare yet')
    : bonusN > 0
      ? `You’re ready. ${plural(bonusN, 'bonus focus point')} unlocked`
    : openN === 0
      ? (more.hasCycle ? 'You’re ready for your next lesson' : 'You’re set for your next lesson')
      : `${plural(openN, 'focus point')} left before your next lesson`;
  const sub = setupStep ? SETUP[setupStep].sub : focuses.length === 0
    ? (isCouple
      ? 'Your couple private lesson brings shared focus points.'
      : soloPending
        ? 'Your new focus points appear once it’s approved.'
        // No lesson at all yet: a new dancer can start from a lesson they had.
        : !lessons.solo
          ? 'Attend or manually log your last lesson to get focus points.'
          : 'Log your next private lesson to get focus points.')
    : openN === 0
      ? `All ${focuses.length} fully drilled — nothing left to prepare`
      : `${doneN === 0 ? 'None fully drilled yet' : `${doneN} of ${focuses.length} fully drilled`} · ${plural(drillsLeft, 'drill')} to go`;
  // Only offer a way out of the pending state if there is genuinely something on
  // the other side — prefer active; fall back to Past; offer nothing if both are
  // empty.
  const emptyCta = (items.length === 0 && soloPending)
    ? soloCounts.active > 0
      ? { label: 'Train your current focus points', onPress: () => navigation.navigate('AllFocusPoints', { category, canSwitch: showFilter }) }
      : soloCounts.past > 0
        ? { label: 'Revisit your past focus points', onPress: () => navigation.navigate('AllFocusPoints', { category, view: 'past', canSwitch: showFilter }) }
        : null
    : null;
  const seeAllCount = Math.max(focuses.length + bonusN, items.length);

  const partnerFirst = firstName(couple?.partner?.name) || 'Partner';
  const who = couple
    ? { initials: [initialsOf(user?.name), initialsOf(couple?.partner?.name)], partner: partnerFirst }
    : null;

  function actionFor(fp, idx, full) {
    const cpl = isCoupleFocus(fp);
    if (cpl && partnerLock && fp.id === partnerLock.coupleFocusPointId && !coupleSessionActive) {
      return {
        kind: 'partner',
        label: `${partnerFirst} is training`,
        timer: formatTime(lockRemaining),
        onPress: () => navigation.navigate('FocusSession', {
          focusPointId: partnerLock.coupleFocusPointId,
          focusPointData: items.find((f) => f.id === partnerLock.coupleFocusPointId && f.couple_id) || undefined,
          couple: true,
          coupleId: couple.coupleId,
          partnerView: true,
          partnerStartedAt: new Date(partnerLock.startedAt).getTime(),
          partnerDuration: partnerLock.durationMinutes || 7,
        }),
      };
    }
    const mine = cpl ? coupleSessionActive : soloSessionActive;
    if (mine && fp.id === activeSession?.focusPointId) {
      return {
        kind: 'progress',
        label: 'In progress',
        timer: countdown > 0 ? formatTime(countdown) : `+ ${formatTime(homeOverTime)}`,
        over: countdown <= 0,
        onPress: () => resumeActiveSession(navigation),
      };
    }
    if (anyInProgress) return { kind: 'locked' };
    if (starting) return { kind: 'starting' };
    return {
      kind: full ? 'again' : 'start',
      onPress: () => (cpl ? handleStartCoupleSession(fp) : startSolo(fp)),
    };
  }

  // A solo card's own place and count. The rank counts the dancer's own cards
  // only (slot1/2/3; -1 past them); the count is this point's sessions (the
  // readiness' done for it), not slot 1's for every card. Unknown → no count.
  function startSolo(fp) {
    const rank = slotItems.indexOf(fp);
    const r = focuses.find((f) => f.focusPointId === fp.id)
      || (bonusIds.has(fp.id) ? moreSolo.bonus.find((b) => b.focusPointId === fp.id) : null);
    const count = r && typeof r.done === 'number' ? r.done
      : rank === 0 ? sessionCount : rank === 1 ? slot2Count : null;
    handleStartSession(fp, rank, count, { bonus: bonusIds.has(fp.id) });
  }

  const windowWidth = Dimensions.get('window').width;
  // The next card always peeks (W - 60); a single card takes the full width.
  const cardWidth = items.length > 1 ? windowWidth - 60 : windowWidth - Dome.side * 2;
  const interval = cardWidth + CARD_GAP;
  const liveIdx = liveId ? items.findIndex((f) => f.id === liveId) : -1;
  const carouselKey = `${shownMode}:${category || 'all'}:${items.map((f) => f.id).join(',')}`;

  // The carousel remounts (back at the first card) whenever its set of cards
  // changes; a running session scrolls its own card into view.
  const prevCarouselKeyRef = useRef(carouselKey);
  useEffect(() => {
    const remounted = prevCarouselKeyRef.current !== carouselKey;
    prevCarouselKeyRef.current = carouselKey;
    if (liveIdx >= 0) {
      carouselIdxRef.current = liveIdx;
      requestAnimationFrame(() => carouselRef.current?.scrollTo({ x: liveIdx * interval, animated: false }));
    } else if (remounted) {
      carouselIdxRef.current = 0;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveIdx, carouselKey]);

  const lesson = isCouple ? lessons.couple
    : isMixed ? newerLesson(lessons.solo, lessons.couple)
    : lessons.solo;

  const styleName = category === 'ballroom' ? 'Ballroom'
    : category === 'latin' ? 'Latin'
    : soloDoesLatin && !soloDoesBallroom ? 'Latin'
    : soloDoesBallroom && !soloDoesLatin ? 'Ballroom'
    : couple?.doesLatin ? 'Latin'
    : couple?.doesBallroom ? 'Ballroom'
    : 'Train';

  // (Above the loading early return: hooks must run on every render.)
  // A stable handler for the memoized dome (it calls the latest openReadiness).
  const openReadinessRef = useRef(openReadiness);
  openReadinessRef.current = openReadiness;
  const onDomePress = useCallback(() => openReadinessRef.current(), []);
  // The dome fills from zero once per mount of Train; after that it only moves
  // when readiness goes up on the same side and style.
  const domeIntroRef = useRef(false);

  // More focus points — the cycle's cards past the 3 slots, fetched by id
  // (read only). Never runs without a cycle, so today's server fetches nothing.
  const wantIds = moreSolo.hasCycle
    ? [...(readiness?.focuses || []).map((f) => f.focusPointId), ...(moreSolo.plus ? moreSolo.bonus.map((b) => b.focusPointId) : [])]
      .filter((id) => id && !slotItems.some((s) => s.id === id) && !extraRows[id])
    : [];
  const wantKey = wantIds.join(',');
  useEffect(() => {
    if (preview || !wantKey) return undefined;
    let alive = true;
    supabase.from('focus_points').select('*').in('id', wantKey.split(','))
      .then(({ data }) => {
        if (!alive || !data?.length) return;
        setExtraRows((prev) => ({ ...prev, ...Object.fromEntries(data.map((r) => [r.id, r])) }));
      }, () => {});
    return () => { alive = false; };
  }, [wantKey, preview]);

  // The bonus unlock motion: once per cycle, marked seen the moment it starts
  // (so it never plays twice, on any device). Reduce motion: skipped, still marked.
  const unlockDue = !isLoading && (readinessLiveRef.current || !!preview) && moreSolo.plus && !moreSolo.unlockSeen && !!moreSolo.cycleId && unlockPlayedRef.current !== moreSolo.cycleId;
  useEffect(() => {
    if (!unlockDue) return undefined;
    const cycleId = moreSolo.cycleId;
    // (Marking it played flips unlockDue at the next render: no cleanup guard,
    // or that re-render would cancel the motion before it starts.)
    unlockPlayedRef.current = cycleId;
    AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then((reduce) => {
      if (!preview) markBonusSeen(cycleId).catch(() => {});
      if (!reduce && BonusUnlockMotion) setUnlockOn(true);
    });
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlockDue]);
  const closeUnlock = useCallback(() => {
    setUnlockOn(false);
    if (!preview) load().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview]);

  // The level note, once at Home open: 'offered_up' asks, 'stepped_down' tells.
  const offerKind = more.levelOffer === 'offered_up' ? 'up' : more.levelOffer === 'stepped_down' ? 'down' : null;
  const offerKey = offerKind && more.coachRequestId ? `${more.coachRequestId}:${offerKind}` : null;
  useEffect(() => {
    if (isLoading || !offerKey || unlockOn || unlockDue || levelShownRef.current === offerKey) return;
    levelShownRef.current = offerKey;
    setLevelSheet(offerKind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, offerKey, unlockOn, unlockDue]);
  async function answerLevel(accept) {
    if (levelBusy) return;
    setLevelBusy(true);
    try {
      if (!preview) await respondLevelOffer(more.coachRequestId, accept);
      setLevelSheet(null);
      if (!preview) load().catch(() => {});
    } catch {
      setLevelSheet(null); // asked again at the next open
    } finally {
      setLevelBusy(false);
    }
  }

  if (isLoading) {
    return <HomeSkeleton />;
  }

  // Whose training is on screen: the dancer on Solo, the pair on Couple.
  const me = firstName(user?.name);
  const dancers = isCouple ? [me, partnerFirst].filter(Boolean).join(' & ') : me;
  const headerSub = isParent
    ? [dancers, 'parent’s account'].filter(Boolean).join(' · ')
    : (dancers || null);


  return (
    <CoupleTone on={paired}>
    <View style={{ flex: 1, backgroundColor: Dome.bg }}>
    <DomeBackground />
    <SafeAreaView style={s.safe} edges={['left', 'right']}>
      {/* The cards end 74pt above the screen foot; their track keeps 26pt of
          that for their shadow, so the page itself stops at tabBarSpace - 26. */}
      <Animated.View style={{ flex: 1, opacity: fadeAnim, paddingBottom: tabBarSpace - CAROUSEL_PAD }}>

      <TabHeader
        navigation={navigation}
        dome
        domeTop
        // What the dancer asked their coach while training, and the answers (a
        // parent follows their child's). Shown once there is something to read.
        actions={unseenAnswers > 0 || questionsN > 0 ? (
          <GlassIconButton
            icon="chatbubbles-outline"
            iconSize={19}
            label={isParent ? 'Questions to the coach' : 'Your questions'}
            badge={unseenAnswers}
            onPress={() => navigation.navigate('ChildQuestions')}
          />
        ) : null}
        lead={
          <StyleTitle
            dark
            label={styleName}
            category={category}
            canSwitch={showFilter}
            disabled={anyInProgress}
            onSelect={handleSelectCategory}
            sub={headerSub}
          />
        }
      />

      <View style={{ flex: 1 }} {...pullResponder.panHandlers}>
      {/* The InBetween mark: drawn by the pull, then a line runs round it while
          Train reloads. When the page scrolls (small phones) the system pull
          drives it through onScroll instead — iOS only; Android keeps its
          native spinner there. */}
      {!(overflow && Platform.OS === 'android') ? (
        <Animated.View
          style={[s.pullSpinner, overflow ? null : { opacity: pullY.interpolate({ inputRange: [0, 6], outputRange: [0, 1], extrapolate: 'clamp' }) }]}
          pointerEvents="none"
        >
          <PullLogo ref={pullLogoRef} refreshing={refreshing} />
        </Animated.View>
      ) : null}
      <Animated.View style={{ flex: 1, transform: [{ translateY: pullY }] }}>
      <ScrollView
        ref={pageScrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={s.scrollContent}
        showsVerticalScrollIndicator={false}
        scrollEnabled={overflow}
        onLayout={(e) => setViewportH(e.nativeEvent.layout.height)}
        onContentSizeChange={(_, h) => setContentH(h)}
        {...(overflow ? pagePull.scrollProps : {})}
        refreshControl={overflow && !pagePull.ios ? (
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={Dome.gold} colors={[Dome.gold]} />
        ) : undefined}
      >
        {/* Swap the dome + cards for a skeleton while they load — either a
            not-yet-prefetched style toggle, or the very first load before the
            slots resolve. After the first load resolves, an empty side is the
            genuine "no focus points" state, not loading. */}
        {(categorySwitching || (!initialLoadDone && !slot1 && !coupleSlots?.slot1)) ? (
          <TrainSwitchSkeleton cardWidth={cardWidth} />
        ) : (
          <Animated.View style={[{ flexGrow: 1 }, modeSlideStyle]}>
            {/* The dome opens the readiness detail — once there is something
                to break down. */}
            <View style={s.hero}>
              <Dome3
                percent={sideReadiness?.percent ?? 0}
                rows={more.hasCycle
                  ? cycleRings({
                    base: items.filter((f) => !bonusIds.has(f.id)).map((f) => progressOf(f)),
                    baseCount: more.baseCount,
                    plus: more.plus,
                    bonus: more.bonus.map((b) => ({ done: b.done || 0, target: b.target || 0 })),
                  })
                  : legacyRings(items.slice(0, 3).map((f) => progressOf(f)))}
                plus={bonusN > 0}
                fs100={more.hasCycle ? 70 : 66}
                onPress={onDomePress}
                animKey={`${shownMode}:${category || 'all'}`}
                introRef={domeIntroRef}
                plan={compPlan}
                disabled={focuses.length === 0}
                label={compPlan ? `${compPlan.done} of ${compPlan.total} plan points done. ${lead}. Open readiness` : `${bonusN > 0 ? '100 plus percent' : `${sideReadiness?.percent ?? 0}%`} ready. ${lead}.${bonusN > 0 ? ` Bonus ${bonusPointsDone(more)} of ${bonusN} done.` : ''} Open readiness`}
              />
              <Text style={s.lead} numberOfLines={2}>{lead}</Text>
              {focuses.length === 0 || setupStep ? <Text style={s.sub} numberOfLines={3}>{sub}</Text> : null}
              {bonusN > 0 ? <BonusPill text={`Bonus · ${bonusPointsDone(more)} of ${bonusN} done`} /> : null}
              {emptyCta ? (
                <TouchableOpacity onPress={emptyCta.onPress} activeOpacity={0.7} style={s.cta} accessibilityRole="button">
                  <Text style={s.ctaTxt}>{emptyCta.label}</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {setupStep === 'studio' || setupStep === 'coach' ? (
              <View style={s.setup}>
                <GoldButton
                  full
                  height={56}
                  icon={setupStep === 'studio' ? 'business-outline' : 'person-add-outline'}
                  label={setupStep === 'studio' ? 'Add your studio' : 'Add your coach'}
                  onPress={() => navigation.navigate('PROFILE', setupStep === 'studio'
                    ? { tab: 'settings', open: 'studio' }
                    : { tab: 'links', open: 'coach', category })}
                />
              </View>
            ) : null}

            {compCard ? (
              <CountdownCard
                card={compCard}
                onPress={() => (compCard.state === 'add'
                  ? navigation.navigate('Competitions')
                  : navigation.navigate(compCard.state === 'pending' ? 'CompetitionConfirm' : 'CompetitionDetail', { id: compCard.competitionId }))}
              />
            ) : null}
            <NextLessonIdeaCard idea={compIdea} />

            <View style={[s.tiles, bonusN > 0 && { paddingTop: 16 }, (compCard || compIdea) && { paddingTop: 10 }]}>
              <WeekTile
                activity={weekActivity}
                goal={weeklySessionGoal(user?.solo_practice_frequency)}
                onPress={openTrend}
              />
              {lesson?._preparing ? (
                <PendingLessonTile lesson={lesson} style={tl.tile} contentStyle={tl.inner} />
              ) : lesson ? (
                <LessonTile
                  lesson={lesson}
                  onPress={() => navigation.navigate('ClassDetail', { inputId: lesson.id })}
                />
              ) : <View style={tl.tile} />}
            </View>

            {items.length > 0 ? (
              <>
                {compPlan ? (
                  <View style={s.planHead}>
                    <View style={s.planTitle}>
                      <Text style={[DomeText.h2, { flexShrink: 1 }]} numberOfLines={1}>{compPlan.competitionName} plan</Text>
                      <Pill label={`approved by ${compPlan.approvedBy}`} style={{ flexShrink: 0 }} />
                    </View>
                    <TouchableOpacity
                      onPress={() => navigation.navigate('AllFocusPoints', { category, tab: isCouple ? 'couple' : 'solo', canSwitch: showFilter })}
                      hitSlop={{ top: 12, bottom: 12, left: 12, right: 8 }}
                      accessibilityRole="button"
                      accessibilityLabel={`See all ${compPlan.total} plan points`}
                    >
                      <Text style={DomeText.link}>See all {compPlan.total}</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                <SectionHead
                  top={24}
                  title="Focus points"
                  link={`See all ${seeAllCount}`}
                  onLink={() => navigation.navigate('AllFocusPoints', { category, tab: isCouple ? 'couple' : 'solo', canSwitch: showFilter })}
                />
                )}

                <ScrollView
                  key={carouselKey}
                  ref={carouselRef}
                  horizontal
                  style={fp.carousel}
                  onLayout={(e) => setCarouselH(e.nativeEvent.layout.height)}
                  showsHorizontalScrollIndicator={false}
                  decelerationRate="fast"
                  snapToInterval={interval}
                  snapToAlignment="start"
                  disableIntervalMomentum
                  contentContainerStyle={fp.track}
                  scrollEventThrottle={16}
                  onScroll={(e) => {
                    const k = Math.max(0, Math.min(items.length - 1, Math.round(e.nativeEvent.contentOffset.x / interval)));
                    // A ref, not state: nothing on screen reads it, and a state
                    // update re-rendered the whole Train tab mid-swipe.
                    if (k !== carouselIdxRef.current) carouselIdxRef.current = k;
                  }}
                >
                  {items.map((f, i) => {
                    const { done, target } = progressOf(f);
                    return (
                      <FocusSlide
                        key={f.id}
                        width={cardWidth}
                        height={carouselH > 0 ? carouselH - CAROUSEL_PAD : null}
                        couple={isCoupleFocus(f)}
                        who={who}
                        focus={f}
                        done={done}
                        target={target}
                        action={actionFor(f, i, target > 0 && done >= target)}
                        bonus={bonusIds.has(f.id)}
                        planTag={compPlan ? `${compPlan.competitionName} plan · ${i + 1} of ${compPlan.total}` : undefined}
                      />
                    );
                  })}
                </ScrollView>
              </>
            ) : null}
          </Animated.View>
        )}
      </ScrollView>
      </Animated.View>
      </View>

      </Animated.View>
    </SafeAreaView>
    <LevelSheet
      visible={!!levelSheet}
      kind={levelSheet}
      count={moreSolo.baseCount}
      busy={levelBusy}
      onAnswer={answerLevel}
      onClose={() => setLevelSheet(null)}
    />
    {BonusUnlockMotion && unlockOn ? (
      <BonusUnlockMotion
        visible={unlockOn}
        // The last drill of the base took it to 100.
        percentFrom={(() => { const T = focuses.reduce((n, f) => n + (f.target || 0), 0); return T > 1 ? Math.round(((T - 1) / T) * 100) : 0; })()}
        baseCount={moreSolo.baseCount}
        bonus={moreSolo.bonus.map((b) => ({
          focusPointId: b.focusPointId, name: b.name, target: b.target,
          description: extraRows[b.focusPointId]?.subtitle || undefined,
        }))}
        // (onDone always follows onStart / onLater: it hides the overlay and reloads.)
        onStart={(picked) => {
          const id = typeof picked === 'string' ? picked : picked?.focusPointId;
          const fp = items.find((f) => f.id === id) || bonusItems[0];
          if (fp && !preview) startSolo(fp);
        }}
        onLater={() => {}}
        onDone={closeUnlock}
      />
    ) : null}
    </View>
    </CoupleTone>
  );
}

// ─── Main styles ──────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  pullSpinner: { position: 'absolute', top: (PULL_REST - 27) / 2, left: 0, right: 0, alignItems: 'center' },
  scrollContent: { flexGrow: 1 },
  hero: { alignItems: 'center', paddingTop: 6 },
  lead: { fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1, marginTop: 10, paddingHorizontal: 28, textAlign: 'center' },
  sub: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 20, color: Dome.fg2, marginTop: 6, paddingHorizontal: 36, textAlign: 'center' },
  cta: { paddingVertical: 10, paddingHorizontal: 12 },
  ctaTxt: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.gold },
  setup: { paddingHorizontal: Dome.side, paddingTop: 20 },
  tiles: { flexDirection: 'row', gap: 10, paddingHorizontal: Dome.side, paddingTop: 24 },
  planHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingTop: 24, paddingBottom: 10, paddingHorizontal: Dome.textSide },
  planTitle: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
});

// ─── Tiles (this week, last lesson) ───────────────────────────────────────────
const tl = StyleSheet.create({
  tile: { flex: 1, minWidth: 0, height: 92 },
  inner: { flex: 1, paddingVertical: 16, paddingHorizontal: 22, justifyContent: 'space-between' },
  line: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  big: { fontFamily: Fonts.medium, fontSize: 22, color: Dome.fg1 },
  dots: { flexDirection: 'row', justifyContent: 'space-between' },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 1.5, borderColor: Dome.muted },
  dotOn: { backgroundColor: '#FFFFFF', borderWidth: 0 },
  dotToday: { borderWidth: 2, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  dotCore: { width: 4.6, height: 4.6, borderRadius: 2.3, backgroundColor: '#FFFFFF' },
  dotRing: { position: 'absolute', left: -3.5, top: -3.5, width: 19, height: 19, borderRadius: 9.5, borderWidth: 1.5, borderColor: '#FFFFFF' },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  small: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.fg2, flexShrink: 1 },
});

// ─── Dome ─────────────────────────────────────────────────────────────────────
const dm = StyleSheet.create({
  figure: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center' },
  num: { fontFamily: DomeType.numeric, letterSpacing: -3, color: Dome.fg1, fontVariant: ['tabular-nums'] },
  pct: { marginLeft: 5, fontFamily: Fonts.regular, color: Dome.link },
  ready: { position: 'absolute', left: 0, right: 0, textAlign: 'center', fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, letterSpacing: 0.3, color: Dome.fg2 },
  plus: { fontFamily: Fonts.medium, color: Dome.gold },
});

// ─── Focus points track ───────────────────────────────────────────────────────
const fp = StyleSheet.create({
  // A ScrollView grows by default; the cards keep their own height instead of
  // filling the free space of the page.
  carousel: { flexGrow: 1, flexShrink: 1, minHeight: CAROUSEL_MIN, maxHeight: CAROUSEL_MAX },
  track: { paddingHorizontal: Dome.side, gap: CARD_GAP, alignItems: 'stretch', paddingBottom: CAROUSEL_PAD },
});

// ─── Focus card ───────────────────────────────────────────────────────────────
const fc = StyleSheet.create({
  card: { minHeight: CAROUSEL_MIN - CAROUSEL_PAD },
  inner: { flex: 1, paddingTop: 22, paddingRight: 18, paddingBottom: 18, paddingLeft: 22 },
  corner: { position: 'absolute', right: 0, bottom: 0, width: 130 },
  who: { marginTop: -4, marginBottom: 10 },
  plan: { marginBottom: 10 },
  title: { fontFamily: Fonts.medium, fontSize: 22, lineHeight: 27, color: Dome.fg1 },
  desc: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2, marginTop: 8, paddingRight: 6 },
  foot: { marginTop: 'auto', paddingTop: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  steps: { gap: 8, minWidth: 0, flexShrink: 1 },
  ticks: { flexDirection: 'row', gap: 3, width: 84 },
  tick: { flex: 1, height: 6, borderRadius: 3, backgroundColor: Dome.muted },
  tickOn: { backgroundColor: '#FFFFFF' },
  bar: { width: 84, height: 6, borderRadius: 3, backgroundColor: Dome.muted, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3, backgroundColor: '#FFFFFF' },
  stepsTxt: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.fg2, fontVariant: ['tabular-nums'] },
  live: { height: 48, borderRadius: 24, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Dome.gold },
  liveTimer: { fontFamily: Fonts.semiBold, fontSize: 16, color: Dome.fg1, fontVariant: ['tabular-nums'] },
  lockedTxt: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.fg2, textAlign: 'right', flexShrink: 1, maxWidth: 140 },
});
