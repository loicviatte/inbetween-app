// ─── Profile dashboard ───────────────────────────────────────────────────────
// The student's Stats landing (Dome: DS-Stats). This week's minutes and the
// trend lead; readiness follows, because it is the only number here they can
// still change before their next private; everything else is a record of a
// past they cannot.
//
// Every figure comes from getStudentDashboard(), which derives them all from one
// practice_logs query, so no two cards can disagree.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Animated } from 'react-native';
import Svg, { Circle, Defs, FeGaussianBlur, Filter, Line, LinearGradient, Path, Polyline, Stop, Text as SvgText } from 'react-native-svg';
import { Fonts } from '../theme';
import { Dome, DomeType, DomeText } from '../theme/dome';
import { DomeCard, Glass, Segmented } from './dome';
import { ArrowUpRight } from './dome/icons';
import { getStudentDashboard, getCoupleDashboard } from '../storage/dashboardStorage';
import { categoryFromStyle } from '../utils/danceCategory';
import { getMyCouple } from '../storage/coupleStorage';
import { openFocusSession } from '../utils/openFocusSession';
import { StatsBones } from './ProfileSkeleton';
import { CompetitionsWidget } from './competitions/progress';
import { useCompetitionSummary } from './competitions/data';
import { RollingNumber, reduceMotion, ramp, pop, invEase, EASE_OUT, EASE_LINE } from './motion/studentMotion';

const TRACK = 'rgba(255,255,255,0.10)';
const DOT_FILL = '#0b0e15';

// ─── First-open motion (board DS-Motion-Stats) ───────────────────────────────
// Once per mount, when the numbers first show: the grid fades in, the trend line
// draws itself and each dot pops as the line reaches it, this week's minutes
// roll up, then the readiness marks, momentum, streak and dance bars grow in.
// Two clocks in ms: `j` (JS driver) for the SVG props, `n` (native) for views.
// At rest both sit past their last step, so everything reads its final frame.
const CLOCK_J_END = 2100;
const CLOCK_N_END = 3100;
const STATS_ROLL = { units: [300, 1100], others: [350, 900], samples: 8 };
const LINE_T0 = 500;
const LINE_MS = 1250;
const AnimatedLine = Animated.createAnimatedComponent(Line);
// The intro plays once per app launch: the dashboard remounts on every visit to
// the Stats tab, and after the first one its numbers should simply be there.
let statsIntroPlayed = false;
const AnimatedPolyline = Animated.createAnimatedComponent(Polyline);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const fmtMonthDay = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]}`;
};

// ─── small pieces ────────────────────────────────────────────────────────────
function Meter({ percent, style, clock, ...a11y }) {
  const w = Math.max(0, Math.min(100, percent || 0));
  return (
    <View style={[s.meter, style]} {...a11y}>
      <Animated.View style={[s.meterFill, { width: `${w}%` }, clock ? { transformOrigin: 'left', transform: [{ scaleX: ramp(clock, 2100, 700) }] } : null]} />
    </View>
  );
}

// The small round "open" mark of the designs: an arrow on a faint disc.
function OpenMark() {
  return (
    <View style={s.openMark} pointerEvents="none">
      <ArrowUpRight size={12} />
    </View>
  );
}

function Chevron({ color = Dome.fg2 }) {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24">
      <Path d="M9 5l7 7-7 7" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

// A section title with the round open mark (or a count) on the right.
function Head({ title, onOpen, openLabel, side }) {
  return (
    <View style={[s.head, !onOpen && { alignItems: 'baseline' }]}>
      <Text style={[DomeText.h2, s.headTitle]} numberOfLines={2}>{title}</Text>
      {onOpen ? (
        <TouchableOpacity
          onPress={onOpen}
          activeOpacity={0.7}
          style={s.headBtn}
          accessibilityRole="button"
          accessibilityLabel={openLabel || `Open ${title}`}
        >
          <OpenMark />
        </TouchableOpacity>
      ) : side ? (
        <Text style={DomeText.meta}>{side}</Text>
      ) : null}
    </View>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Monday-start week -> "10 Aug - 16 Aug"
function weekRange(iso) {
  const a = new Date(iso);
  const b = new Date(a.getFullYear(), a.getMonth(), a.getDate() + 6);
  const f = (d) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return `${f(a)} - ${f(b)}`;
}

// This week's minutes (or the picked week's) over the ten-week line.
function TrendHero({ trend, onOpen, clock, intro }) {
  const [w, setW] = useState(0);
  const numRef = useRef(null);
  const [sel, setSel] = useState(trend.length - 1);   // this week until they pick
  const H = 94;                          // plot bottom (the 0 line)
  const AXIS = 46;                       // room for the right-hand scale
  const PAD_T = 8;                       // the top dot must not clip
  const INSET = 6;                       // ...nor the first and last, sideways
  const plotW = Math.max(0, w - AXIS);
  const plotH = H - PAD_T;
  const innerW = Math.max(0, plotW - INSET * 2);

  // Round the ceiling up to something a person would say, so the scale reads.
  const peak = Math.max(...trend.map((t) => t.minutes), 1);
  const step = peak <= 60 ? 15 : peak <= 150 ? 30 : peak <= 300 ? 60 : 120;
  const top = Math.ceil(peak / step) * step;
  const y = (v) => PAD_T + plotH - (v / top) * plotH;
  const x = (i) => INSET + (trend.length < 2 ? innerW / 2 : (i / (trend.length - 1)) * innerW);

  const pts = trend.map((t, i) => `${x(i)},${y(t.minutes)}`).join(' ');

  // A month label only where the month actually turns over.
  const ticks = [];
  trend.forEach((t, i) => {
    const m = new Date(t.week).getMonth();
    if (i === 0 || m !== new Date(trend[i - 1].week).getMonth()) ticks.push({ i, label: MONTHS[m] });
  });

  // Nearest point to the finger, so a tap anywhere in the plot lands somewhere.
  const pick = (evt) => {
    if (plotW <= 0 || trend.length < 2) return;
    const px = evt.nativeEvent.locationX - INSET;
    const i = Math.round((px / Math.max(1, innerW)) * (trend.length - 1));
    setSel(Math.max(0, Math.min(trend.length - 1, i)));
  };

  const cur = trend[sel] || trend[trend.length - 1];
  const isThisWeek = sel === trend.length - 1;
  const last = trend.length - 1;

  // The line's length, and when the drawing line reaches each dot.
  const seg = [0];
  for (let i = 1; i < trend.length; i++) {
    seg.push(seg[i - 1] + Math.hypot(x(i) - x(i - 1), y(trend[i].minutes) - y(trend[i - 1].minutes)));
  }
  const L = seg[seg.length - 1];
  const dotT = (i) => LINE_T0 - 20 + LINE_MS * invEase(EASE_LINE, L > 0 ? seg[i] / L : 0);
  // [L+1, L+5] at offset L+3 shows nothing; at 0, the whole line.
  const dash = clock && L > 1 ? {
    strokeDasharray: [L + 1, L + 5],
    strokeDashoffset: ramp(clock, LINE_T0, LINE_MS, L + 3, 0, EASE_LINE),
  } : null;
  // No clock (at rest, or a later visit): plain props, nothing animated left to stick.
  const gridO = clock ? ramp(clock, 150, 400, 0, 1, EASE_OUT) : 1;

  return (
    <View style={s.hero}>
      <TouchableOpacity
        style={s.heroTop}
        onPress={onOpen}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`Trend. ${isThisWeek ? 'This week' : weekRange(cur.week)} ${cur.minutes} minutes, ${cur.sessions} ${cur.sessions === 1 ? 'session' : 'sessions'}, ${cur.focusPoints} ${cur.focusPoints === 1 ? 'focus point' : 'focus points'}. Open trend`}
      >
        <View style={s.heroLeft}>
          <View style={s.heroNumRow}>
            <RollingNumber ref={numRef} value={cur.minutes} introFrom={intro ? 0 : null} timing={STATS_ROLL} style={s.heroNum} allowFontScaling={false} numberOfLines={1} />
            <Text style={s.heroUnit}>min</Text>
          </View>
          <Text style={s.heroWeek}>{isThisWeek ? 'this week' : weekRange(cur.week)}</Text>
        </View>
        <View style={s.heroRight}>
          <View style={s.heroOpen}>
            <Text style={s.heroOpenTxt}>Trend</Text>
            <OpenMark />
          </View>
          <Text style={s.heroStat}><Text style={s.heroStatN}>{cur.sessions}</Text> {cur.sessions === 1 ? 'session' : 'sessions'}</Text>
          <Text style={s.heroStat}><Text style={s.heroStatN}>{cur.focusPoints}</Text> {cur.focusPoints === 1 ? 'focus point' : 'focus points'}</Text>
        </View>
      </TouchableOpacity>

      <View style={s.chart} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {w > 0 && (
          <View
            // Tap selects. Deliberately NOT claiming the move responder: the chart
            // spans the page, and stealing drags would stop the page scrolling.
            onStartShouldSetResponder={() => true}
            onResponderGrant={pick}
          >
            <Svg width={w} height={H + 28}>
              <Defs>
                <LinearGradient id="trendGrid" x1="0" y1="0" x2={String(plotW)} y2="0" gradientUnits="userSpaceOnUse">
                  <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0" />
                  <Stop offset="0.14" stopColor="#FFFFFF" stopOpacity="0.3" />
                  <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0.3" />
                </LinearGradient>
                <LinearGradient id="trendLine" x1="0" y1="0" x2={String(x(last))} y2="0" gradientUnits="userSpaceOnUse">
                  <Stop offset="0" stopColor={Dome.goldDeep} stopOpacity="0.25" />
                  <Stop offset="0.5" stopColor={Dome.gold} stopOpacity="0.7" />
                  <Stop offset="1" stopColor={Dome.goldSoft} stopOpacity="1" />
                </LinearGradient>
                <Filter id="trendBlur" filterUnits="userSpaceOnUse" x="-30" y="-30" width={w + 60} height={H + 88}>
                  <FeGaussianBlur stdDeviation="5" />
                </Filter>
              </Defs>

              {[top, top / 2, 0].map((v) => (
                <React.Fragment key={v}>
                  <AnimatedLine x1="0" y1={y(v)} x2={plotW} y2={y(v)} stroke="url(#trendGrid)" strokeWidth={1} opacity={gridO} />
                  <SvgText x={w} y={y(v) + 4} textAnchor="end" fill={Dome.fg2} fontSize={12} fontFamily={Fonts.regular}>
                    {`${Math.round(v)}`}
                  </SvgText>
                </React.Fragment>
              ))}

              {/* a soft glow under the line (10px stroke, 5px blur, 40%), then the line */}
              <AnimatedPolyline points={pts} fill="none" stroke="url(#trendLine)" strokeWidth={10} strokeLinejoin="miter" filter="url(#trendBlur)" opacity={0.4} {...dash} />
              <AnimatedPolyline points={pts} fill="none" stroke="url(#trendLine)" strokeWidth={2.2} strokeLinejoin="miter" strokeLinecap="round" {...dash} />

              {/* the picked week */}
              <AnimatedLine x1={x(sel)} y1={PAD_T} x2={x(sel)} y2={H} stroke="rgba(255,255,255,0.45)" strokeWidth={1} strokeDasharray="2 4" opacity={clock ? ramp(clock, 1650, 400, 0, 1, EASE_OUT) : 1} />

              {trend.map((t, i) => (
                i === sel ? null : (
                  <AnimatedCircle
                    key={t.week}
                    cx={x(i)} cy={y(t.minutes)} r={clock ? pop(clock, dotT(i), 180, 200, 1.45, 3.2) : 3.2}
                    fill={DOT_FILL}
                    stroke={Dome.gold}
                    strokeOpacity={0.35 + (0.6 * i) / Math.max(1, last)}
                    strokeWidth={1.8}
                  />
                )
              ))}
              <AnimatedCircle cx={x(sel)} cy={y(cur.minutes)} r={clock ? pop(clock, dotT(sel), 180, 200, 1.9, 5) : 5} fill={Dome.goldSoft} stroke={DOT_FILL} strokeWidth={2} />

              {ticks.map((t) => (
                <SvgText
                  key={t.i} x={x(t.i)} y={H + 24}
                  fill={Dome.fg2} fontSize={12} fontFamily={Fonts.regular}
                  textAnchor={t.i === 0 ? 'start' : 'middle'}
                >
                  {t.label}
                </SvgText>
              ))}
            </Svg>
          </View>
        )}
      </View>
    </View>
  );
}

// A chart of ten zeroes reads as a broken chart, not as an empty one.
function EmptyHero({ onOpen }) {
  return (
    <View style={s.empty}>
      <TouchableOpacity
        style={s.emptyOpen}
        onPress={onOpen}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel="Open trend"
      >
        <Text style={s.heroOpenTxt}>Trend</Text>
        <OpenMark />
      </TouchableOpacity>
      <Glass radius={38} style={s.emptyIcon}>
        <Svg width={30} height={30} viewBox="0 0 24 24" fill="none">
          <Path d="M5 19V11M12 19V5M19 19v-6" stroke={Dome.fg1} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Glass>
      <Text style={s.emptyTitle}>Nothing to count yet</Text>
      <Text style={s.emptySub}>Train once and your week starts filling in.</Text>
    </View>
  );
}

// "3 of 3" over a row of segments, one per training the focus point asks for.
function FocusProgress({ done, target, clock, base = 0 }) {
  const n = Math.max(0, Math.min(target || 0, 8));
  return (
    <View style={s.fProg}>
      <Text style={s.fCount}>{done} of {target}</Text>
      {n > 0 ? (
        <View style={s.fSegs}>
          {Array.from({ length: n }).map((_, i) => (
            <Animated.View
              key={i}
              style={[s.fSeg, i < done && s.fSegOn, clock ? { transformOrigin: 'left', transform: [{ scaleX: ramp(clock, 1500 + 90 * (base + i), 340) }] } : null]}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

// ─── the screen ──────────────────────────────────────────────────────────────
// The style is chosen in the tab header (StyleTitle) and arrives as `category`.
// `mode` / `onChangeMode` let the screen hold the Solo | Couple scope (the
// header names the dancer or the pair); without them the dashboard keeps it.
export default function ProfileDashboard({ user, category, navigation, mode: modeProp, onChangeMode, refreshKey = 0, preview }) {
  // Dev previews only (src/dev): the dashboard's numbers and the competitions
  // summary handed in, nothing fetched.
  const pv = __DEV__ ? preview : null;
  const [data, setData] = useState(pv?.data || null);
  const [loading, setLoading] = useState(!pv);
  const [couple, setCouple] = useState(null);        // the couple row, or null if solo
  const [coupleKnown, setCoupleKnown] = useState(false); // whether getMyCouple has answered
  const [modeState, setModeState] = useState('solo'); // 'solo' | 'couple'
  const mode = modeProp ?? modeState;
  const setMode = onChangeMode ?? setModeState;

  // First-open motion: decided on the first render that has numbers, played once.
  // (Hooks here, above the loading early return.)
  const clocksRef = useRef(null);
  if (!clocksRef.current) {
    clocksRef.current = { j: new Animated.Value(CLOCK_J_END), n: new Animated.Value(CLOCK_N_END) };
  }
  const clocks = clocksRef.current;
  const introPendingRef = useRef(true);
  const introStartRef = useRef(false);
  const introAnimRef = useRef(null);
  const [introRunning, setIntroRunning] = useState(false);
  useEffect(() => {
    if (!introStartRef.current) return;
    introStartRef.current = false;
    introAnimRef.current = Animated.parallel([
      Animated.timing(clocks.j, { toValue: CLOCK_J_END, duration: CLOCK_J_END, easing: (t) => t, useNativeDriver: false }),
      Animated.timing(clocks.n, { toValue: CLOCK_N_END, duration: CLOCK_N_END, easing: (t) => t, useNativeDriver: true }),
    ]);
    setIntroRunning(true);
    introAnimRef.current.start(() => { clocks.j.setValue(CLOCK_J_END); setIntroRunning(false); });
  }, [data, loading, clocks]);
  useEffect(() => () => introAnimRef.current?.stop(), []);

  useEffect(() => {
    getMyCouple()
      .then(setCouple)
      .catch(() => setCouple(null))
      .finally(() => setCoupleKnown(true));
  }, [refreshKey]);

  // The scope defaults to whatever style the profile says, but the header can
  // override it for this screen without writing back to the profile.
  const cat = category || categoryFromStyle(user?.dance_style) || 'latin';
  // The Competitions widget: hidden until a competition has a result.
  const liveCompetitions = useCompetitionSummary(cat);
  const competitions = pv ? pv.competitions || null : liveCompetitions;

  // `quiet`: a pull to refresh keeps the cards on screen while they refetch
  // (and keeps them if the refetch fails) instead of flashing the spinner.
  // Couple reads the pair's own sessions, focus points and lessons; it waits
  // for the couple to be known rather than painting the solo numbers first.
  const coupleId = mode === 'couple' ? couple?.coupleId || null : null;
  const load = useCallback(async ({ quiet = false } = {}) => {
    if (pv) return;
    if (mode === 'couple' && !coupleKnown) return;
    if (!quiet) setLoading(true);
    try {
      setData(await (coupleId ? getCoupleDashboard(coupleId, cat) : getStudentDashboard(cat)));
    } catch {
      if (!quiet) setData(null);
    } finally {
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cat, mode, coupleId, coupleKnown]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (refreshKey > 0) load({ quiet: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);


  const showSeg = !!couple;
  // Same Solo | Couple tabs as Train.
  const scopeBar = !showSeg ? null : (
    <Segmented
      options={[{ key: 'solo', label: 'Solo' }, { key: 'couple', label: 'Couple' }]}
      value={mode}
      onChange={setMode}
      height={40}
      style={s.tabs}
    />
  );

  // The scope stays put while the query runs — it is the control you just used.
  if (loading || !data) {
    return (
      <View style={s.root}>
        {scopeBar}
        <StatsBones />
      </View>
    );
  }

  let intro = false;
  if (introPendingRef.current) {
    introPendingRef.current = false;
    if (!reduceMotion() && !statsIntroPlayed) {
      statsIntroPlayed = true;
      intro = true;
      clocks.j.setValue(0);
      clocks.n.setValue(0);
      introStartRef.current = true;
    }
  }

  const {
    readiness, trend, momentum, streakWeeks,
    weeksTrained, trendWeeks, dances, totalDanceSessions, lessonCount, lastLesson,
  } = data;

  const isCouple = mode === 'couple';
  const scopeLabel = `${cat === 'ballroom' ? 'Ballroom' : 'Latin'}${couple ? ` · ${isCouple ? 'Couple' : 'Solo'}` : ''}`;
  const openDetail = (kind) =>
    navigation?.navigate('StatsDetail', { kind, data, scope: scopeLabel, coupleId });
  // Couple mode shows the same cards, counted from the pair's own sessions
  // trained together and the focus points of their last couple lesson.
  const focuses = readiness?.focuses || [];
  const topDance = dances[0];
  // Each readiness mark's place in the stagger, counted down the card.
  const segBase = [];
  focuses.reduce((n, f, i) => { segBase[i] = n; return n + Math.max(0, Math.min(f.target || 0, 8)); }, 0);

  return (
    <View style={s.root}>
      {scopeBar}

      {/* ── this week · trend ── */}
      {trend.some((t) => t.minutes > 0) ? (
        <TrendHero trend={trend} onOpen={() => openDetail('trend')} clock={intro || introRunning ? clocks.j : null} intro={intro} />
      ) : (
        <EmptyHero onOpen={() => openDetail('trend')} />
      )}

      {/* ── readiness ── */}
      <Head
        title={`Get ready for next ${isCouple ? 'couple' : 'private'} lesson`}
        onOpen={() => openDetail('readiness')}
        openLabel="Open readiness, from your last lesson"
      />
      <DomeCard
        tone="cool"
        style={s.cardGap}
        contentStyle={s.readyIn}
        onPress={() => openDetail('readiness')}
        accessibilityLabel={
          focuses.length
            ? `Focus points from your last lesson. ${focuses.map((f) => `${f.name} ${f.done} of ${f.target}`).join(', ')}.`
            : 'No focus points yet'
        }
      >
        {focuses.length > 0 ? (
          focuses.map((f, i) => (
            <React.Fragment key={f.focusPointId || i}>
              {i > 0 ? <View style={s.rowLine} /> : null}
              <TouchableOpacity
                style={s.frow}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={`Train ${f.name}. ${f.tier === 'critical' ? 'Critical' : 'Important'} focus. Trained ${f.done ?? 0} of ${f.target ?? 0}.`}
                onPress={() => openFocusSession(navigation, f.focusPointId, { coupleId })}
              >
                <View style={s.fText}>
                  <Text style={s.fName} numberOfLines={2}>{f.name}</Text>
                </View>
                <FocusProgress done={f.done ?? 0} target={f.target ?? 0} clock={intro || introRunning ? clocks.n : null} base={segBase[i]} />
                <Chevron />
              </TouchableOpacity>
            </React.Fragment>
          ))
        ) : (
          <View style={s.readyEmpty}>
            <Text style={s.fName}>No focus points yet</Text>
            <Text style={s.readyEmptyTxt}>
              {isCouple
                ? 'They appear after your next recorded couple lesson.'
                : 'They appear after your next recorded lesson — your coach picks what to work on.'}
            </Text>
          </View>
        )}
      </DomeCard>

      {/* ── momentum · streak ── */}
      <View style={s.duo}>
        <DomeCard
          tone="cool"
          style={s.duoCard}
          contentStyle={s.duoIn}
          onPress={() => openDetail('momentum')}
          accessibilityLabel={`Momentum ${momentum.score ?? 'not yet'}${momentum.score !== null ? ' out of 100' : ''}. ${momentum.band || 'Not enough practice yet'}`}
        >
          <View style={s.tHead}>
            <Text style={s.tLabel}>Momentum</Text>
            <OpenMark />
          </View>
          <Text style={s.tVal}>
            <Text style={s.tNum} allowFontScaling={false}>{momentum.score ?? '–'}</Text>
            {momentum.score !== null ? ' /100' : ''}
          </Text>
          <Meter percent={momentum.score ?? 0} style={s.tMeter} clock={intro || introRunning ? clocks.n : null} />
          <View style={s.tFoot}>
            <Text style={s.tFootMain} numberOfLines={1}>{momentum.band || 'Not enough practice yet'}</Text>
            {momentum.score !== null ? (
              <Text style={s.tFootSub} numberOfLines={1}>{momentum.acutePerWeek} days/week now</Text>
            ) : null}
          </View>
        </DomeCard>
        <DomeCard
          tone="cool"
          style={s.duoCard}
          contentStyle={s.duoIn}
          onPress={() => openDetail('streak')}
          accessibilityLabel={`Streak ${streakWeeks} ${streakWeeks === 1 ? 'week' : 'weeks'}. ${weeksTrained} of the last ${trendWeeks} weeks`}
        >
          <View style={s.tHead}>
            <Text style={s.tLabel}>Streak</Text>
            <OpenMark />
          </View>
          <Text style={s.tVal}>
            <Text style={s.tNum} allowFontScaling={false}>{streakWeeks}</Text>
            {` ${streakWeeks === 1 ? 'week' : 'weeks'}`}
          </Text>
          <View style={s.sq}>
            {trend.map((t, i) => (
              <Animated.View key={t.week} style={[s.sqCell, t.minutes > 0 && s.sqOn, (intro || introRunning) ? { transform: [{ scale: pop(clocks.n, 2150 + 60 * i, 140, 160, 1.35) }] } : null]} />
            ))}
          </View>
          <View style={s.tFoot}>
            <Text style={s.tFootSubS} numberOfLines={1}>{weeksTrained} of the last {trendWeeks} weeks</Text>
          </View>
        </DomeCard>
      </View>

      {/* ── competitions (17c): opens My progress ── */}
      {competitions ? (
        <>
          <View style={[s.head, { alignItems: 'baseline', flexWrap: 'wrap', rowGap: 2 }]}>
            <Text style={DomeText.h2} numberOfLines={1}>Competitions</Text>
            <Text style={[DomeText.meta, { flexShrink: 1 }]} numberOfLines={1}>{competitions.scope}</Text>
          </View>
          <CompetitionsWidget summary={competitions} onPress={() => navigation?.navigate('CompetitionProgress')} />
        </>
      ) : null}

      {/* ── where you train ── */}
      {dances.length > 0 && (
        <>
          <Head title="Where you train" side={`${totalDanceSessions} sessions`} />
          <DomeCard
            tone="cool"
            style={s.cardGap}
            contentStyle={s.whereIn}
            onPress={() => openDetail('dances')}
            accessibilityLabel={
              topDance && totalDanceSessions > 0
                ? `Where you train. ${topDance.name} is ${Math.round((topDance.sessions / totalDanceSessions) * 100)}% of your practice.`
                : 'Where you train'
            }
          >
            {dances.map((d, i) => (
              <View key={d.name} style={s.drow}>
                <Text style={[s.dn, d.sessions === 0 && s.dMuted]} numberOfLines={1}>{d.name}</Text>
                <View style={s.dt}>
                  {d.sessions > 0 && (
                    <Animated.View style={[s.dtFill, { width: `${(d.sessions / topDance.sessions) * 100}%`, ...((intro || introRunning) ? { transformOrigin: 'left', transform: [{ scaleX: ramp(clocks.n, 2500 + 100 * i, 600) }] } : null) }]} />
                  )}
                </View>
                <Text style={[s.dv, d.sessions === 0 && s.dMuted]}>{d.sessions}</Text>
              </View>
            ))}
            <View style={s.whereFoot}>
              <Text style={s.whereRead}>
                {topDance && totalDanceSessions > 0
                  ? `${topDance.name} is ${Math.round((topDance.sessions / totalDanceSessions) * 100)}% of your practice.`
                  : ''}
              </Text>
              <OpenMark />
            </View>
          </DomeCard>
        </>
      )}

      {/* ── lessons ── */}
      <Head title="Lessons & records" onOpen={() => openDetail('lessons')} openLabel="Open lessons and records" />
      <DomeCard tone="cool" style={s.cardGap} contentStyle={s.lessonsIn}>
        {lastLesson && (
          <TouchableOpacity
            style={s.lrow}
            activeOpacity={0.7}
            disabled={!lastLesson.id}
            accessibilityRole="button"
            accessibilityLabel={`Last lesson: ${lastLesson.title || 'Untitled'}, ${fmtMonthDay(lastLesson.date)}. Opens the lesson.`}
            onPress={() => lastLesson.id && navigation?.navigate('ClassDetail', { inputId: lastLesson.id })}
          >
            <Text style={s.ll}>Last lesson</Text>
            <View style={s.lr}>
              <Text style={s.lv} numberOfLines={2}>{lastLesson.title || 'Untitled'}</Text>
              <Text style={s.ls}>{fmtMonthDay(lastLesson.date)}</Text>
            </View>
            {lastLesson.id ? <Chevron /> : null}
          </TouchableOpacity>
        )}
        {lastLesson ? <View style={s.rowLine} /> : null}
        <TouchableOpacity
          style={s.lrow}
          activeOpacity={0.7}
          onPress={() => openDetail('lessons')}
          accessibilityRole="button"
          accessibilityLabel={`Lessons on record: ${lessonCount}. Opens lessons and records.`}
        >
          <Text style={s.ll}>Lessons on record</Text>
          <View style={s.lr}><Text style={s.lv}>{lessonCount}</Text></View>
          <Chevron />
        </TouchableOpacity>
      </DomeCard>
    </View>
  );
}

const s = StyleSheet.create({
  root: { paddingHorizontal: 0 },

  // Solo | Couple tabs — the space around matches Train's.
  tabs: { marginTop: 14, marginHorizontal: Dome.side },

  openMark: { width: 30, height: 30, borderRadius: 15, backgroundColor: TRACK, alignItems: 'center', justifyContent: 'center' },

  // a bar is ALWAYS a meter filled to this screen's own percentage
  meter: { height: 6, borderRadius: 3, backgroundColor: TRACK, overflow: 'hidden' },
  meterFill: { height: '100%', borderRadius: 3, backgroundColor: Dome.fg1 },

  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: Dome.textSide, paddingTop: 24, paddingBottom: 8, minHeight: 44 },
  headTitle: { flex: 1 },
  headBtn: { width: 44, height: 44, marginVertical: -12, marginRight: -8, alignItems: 'center', justifyContent: 'center' },
  cardGap: { marginHorizontal: Dome.side },

  // ── hero ──
  hero: { paddingHorizontal: Dome.textSide, paddingTop: 18 },
  heroTop: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 },
  heroLeft: { flexShrink: 1, alignItems: 'flex-start' },
  heroNumRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  heroNum: { fontFamily: DomeType.numeric, fontSize: 60, lineHeight: 80, marginVertical: -12, letterSpacing: -2.5, color: Dome.fg1 },
  heroUnit: { fontFamily: Fonts.regular, fontSize: 22, color: Dome.link },
  heroWeek: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, letterSpacing: 0.3, color: Dome.gold, marginTop: 4, marginLeft: 4 },
  heroRight: { alignItems: 'flex-end', gap: 2 },
  heroOpen: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  heroOpenTxt: { fontFamily: Fonts.regular, fontSize: 14, color: Dome.link },
  heroStat: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  heroStatN: { fontFamily: Fonts.medium, fontSize: 18, color: Dome.fg1 },
  chart: { marginTop: 14 },

  // ── empty hero ──
  empty: { alignItems: 'center', paddingHorizontal: 34, paddingTop: 10, paddingBottom: 8 },
  emptyOpen: { alignSelf: 'flex-end', flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, marginRight: Dome.textSide - 34 },
  emptyIcon: { width: 76, height: 76, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  emptyTitle: { fontFamily: Fonts.medium, fontSize: 26, lineHeight: 32, letterSpacing: -0.3, color: Dome.fg1, marginTop: 24, textAlign: 'center' },
  emptySub: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: Dome.fg2, marginTop: 8, textAlign: 'center' },

  // ── readiness ──
  // +1 everywhere: the design's 1px card border sits inside the box.
  readyIn: { paddingVertical: 6 },
  rowLine: { height: 1, marginHorizontal: 20, backgroundColor: Dome.hairline },
  frow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingLeft: 20, paddingRight: 14, minHeight: 44 },
  fText: { flex: 1, minWidth: 0 },
  fName: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  fProg: { alignItems: 'flex-end', gap: 7 },
  fCount: { fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1 },
  fSegs: { flexDirection: 'row', gap: 3, width: 54 },
  fSeg: { flex: 1, height: 6, borderRadius: 3, backgroundColor: Dome.muted },
  fSegOn: { backgroundColor: Dome.fg1 },
  readyEmpty: { paddingHorizontal: 20, paddingVertical: 16, gap: 6 },
  readyEmptyTxt: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 19, color: Dome.fg2 },

  // ── momentum · streak ──
  duo: { flexDirection: 'row', gap: 10, paddingHorizontal: Dome.side, paddingTop: 14 },
  duoCard: { flex: 1, height: 152 },
  duoIn: { flex: 1, paddingTop: 15, paddingRight: 15, paddingBottom: 17, paddingLeft: 21 }, // +1: the design's border is inside the box
  tHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tLabel: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1 },
  tVal: { marginTop: 3, fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  tNum: { fontFamily: Fonts.medium, fontSize: 28, lineHeight: 32, color: Dome.fg1 },
  tMeter: { marginTop: 7 },
  tFoot: { marginTop: 'auto' },
  tFootMain: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg1 },
  tFootSub: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  tFootSubS: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  sq: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 5 },
  sqCell: { width: 10, height: 10, borderRadius: 5, borderWidth: 1.5, borderColor: Dome.muted },
  sqOn: { backgroundColor: Dome.fg1, borderColor: Dome.fg1 },

  // ── where you train ──
  whereIn: { paddingTop: 15, paddingRight: 15, paddingBottom: 15, paddingLeft: 21 },
  drow: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 30 },
  dn: { width: 92, fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1 },
  dt: { flex: 1, height: 6, borderRadius: 3, backgroundColor: TRACK, overflow: 'hidden' },
  dtFill: { height: '100%', borderRadius: 3, backgroundColor: Dome.fg1 },
  dv: { width: 24, textAlign: 'right', fontFamily: Fonts.medium, fontSize: 15, color: Dome.fg1 },
  dMuted: { color: Dome.fg3 },
  whereFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 8 },
  whereRead: { flex: 1, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },

  // ── lessons ──
  lessonsIn: { paddingVertical: 5 },
  lrow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingLeft: 20, paddingRight: 16, minHeight: 52 },
  ll: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  lr: { flex: 1, alignItems: 'flex-end' },
  lv: { fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1, textAlign: 'right' },
  ls: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.fg2, marginTop: 2 },
});
