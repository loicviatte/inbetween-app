// The bonus unlock motion (board DM-Motion-Bonus): the base plan is done, the
// dome fills to 100, its strokes merge into one, and the bonus points arrive.
// Plays once over the whole screen when `visible` turns on:
//   1. the interface fades to near-black, only the number stays
//   2. the gold strokes arrive one by one, drawn left to right
//   3. the last one fills while the number climbs to 100 (slowing at the end)
//   4. the strokes shrink to 1/n each and line up end to end into one stroke
//   5. a quarter second of stillness
//   6. impact: a gold halo, the number grows 8% and settles, the gold "+"
//   7. white light traces the bonus strokes, one after the other
//   8. "Bonus unlocked", the bonus cards one by one, then "Start …" / "Later"
// One tap skips to the last state (cards + buttons). Reduce Motion: nothing is
// drawn, onDone() is called at once. Timings: config/focusLevels BONUS_MOTION.
//
// Props
//   visible       play when true (restarts on each false → true)
//   percentFrom   the readiness before (the figure starts there)
//   baseCount     base focus points: one gold stroke each (3..5, Home's geometry)
//   bonus         [{ focusPointId, name, category?, description?, target? }]
//   onStart(fp)   "Start <first bonus>", called once the overlay is gone
//   onLater()     "Later", called once the overlay is gone (back on Home)
//   onDone()      always called last, when the overlay is gone (or at once
//                 under Reduce Motion): the caller hides it, Home shows its new state
//   domeTop       window y of Home's dome (default: Home's own layout)
//   haptics       false to mute this motion's haptics
//   startAtEnd    render the final frame straight away (previews)
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, Easing, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions,
} from 'react-native';
import Svg, {
  Defs, Stop, Path, G, Rect, Filter, FeGaussianBlur, LinearGradient as SvgLinear, RadialGradient,
} from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { DomeCard, GoldButton, useDomeTop } from '../dome';
import { Dome, DomeType } from '../../theme/dome';
import { Fonts } from '../../theme';
import { BONUS_MOTION as M } from '../../config/focusLevels';
import { reduceMotion } from './studentMotion';

// ─── Haptics, behind one switch ───────────────────────────────────────────────
let hapticsOn = true;
export function setBonusMotionHaptics(on) { hapticsOn = !!on; }
function buzz(kind) {
  if (!hapticsOn) return;
  const style = kind === 'impact' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light;
  Haptics.impactAsync(style).catch(() => {});
}

// ─── Curves (the board's) ─────────────────────────────────────────────────────
const E_IO = Easing.bezier(0.65, 0, 0.35, 1);    // strokes, traces, sheens
const E_ARRIVE = Easing.bezier(0.16, 1, 0.3, 1); // cards, copy, punch
const E_PUSH = Easing.bezier(0.42, 0, 0.58, 1);  // the dome stepping back
const E_HALO = Easing.bezier(0, 0, 0.58, 1);
const LIN = (x) => x;
const OUT_CUBIC = (x) => 1 - (1 - x) ** 3;       // the last fill: fast, then slow

// ─── Timeline (ms from the start), from BONUS_MOTION + the board's ratios ─────
const CARD_HOLD = 400;   // a card presented alone, bigger
const CARD_SETTLE = 450; // …then settles into its place
const CTA_IN = 700;
function timeline(nStrokes, nBonus) {
  const t = {};
  t.push0 = M.FADE_OUT;                                   // the dome steps back, "ready" goes
  t.stroke0 = M.FADE_OUT + 450;                           // first gold stroke
  t.fill0 = t.stroke0 + (nStrokes - 1) * M.STROKE_STAGGER + M.STROKE_DRAW + 160;
  t.fill1 = t.fill0 + M.LAST_FILL;
  t.shrink0 = t.fill1 + 120;
  t.merge0 = t.shrink0 + M.SHRINK / 2;                    // shrink, then line up
  t.merge1 = t.shrink0 + M.SHRINK;
  t.impact = t.merge1 + M.HOLD;
  const nTraces = nBonus > 2 ? 1 : nBonus;
  t.traces = Array.from({ length: nTraces }, (_, i) => t.impact + 300 + i * (M.BONUS_TRACE + 100));
  t.svgEnd = (t.traces[t.traces.length - 1] ?? t.impact) + M.BONUS_TRACE + 500; // nothing moves in the svg after
  t.copy0 = (t.traces[t.traces.length - 1] ?? t.impact) + 450;
  t.cards = Array.from({ length: nBonus }, (_, i) => t.copy0 + 500 + i * (M.CARD_IN + M.CARD_GAP));
  const lastCard = t.cards[t.cards.length - 1] ?? t.copy0;
  t.cta0 = lastCard + M.CARD_IN + CARD_HOLD + 350;
  t.button = t.cta0 + CTA_IN;                             // ≈ M.TOTAL_TO_BUTTON with 2 bonus points
  t.end = t.button + 900;                                 // the button's sheen has passed
  return t;
}

// clock (ms) → value through keyframes [[t, v], …], each leg eased. Works on
// the native driver (the easing is sampled into the ranges).
function kf(clock, stops, easing = LIN) {
  const inputRange = [];
  const outputRange = [];
  let last = -Infinity;
  const push = (x, y) => { const xx = x <= last ? last + 0.01 : x; inputRange.push(xx); outputRange.push(y); last = xx; };
  push(stops[0][0], stops[0][1]);
  for (let i = 1; i < stops.length; i++) {
    const [t0, v0] = stops[i - 1];
    const [t1, v1, e] = stops[i];
    const ease = e || easing;
    if (v0 === v1 || t1 - t0 < 1) { push(t1, v1); continue; }
    for (let s = 1; s <= 8; s++) push(t0 + ((t1 - t0) * s) / 8, v0 + (v1 - v0) * ease(s / 8));
  }
  if (inputRange.length < 2) push(last + 1, outputRange[outputRange.length - 1]);
  return clock.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
}
// The same, as plain numbers (for the svg, drawn from the JS clock).
const prog = (t, t0, dur, ease = LIN) => (dur <= 0 ? (t >= t0 ? 1 : 0) : ease(Math.max(0, Math.min(1, (t - t0) / dur))));
const lerp = (a, b, p) => a + (b - a) * p;

// ─── Dome geometry: Home's (HomeScreen Dome3), from the 390pt design ─────────
// One gold stroke per base point: radii and widths per count (boards DM-Rings,
// DX-More-Home4/5; the same values as components/morefocus/rings.js).
const GEOM = {
  3: { r: [250, 228, 206], w: 5, g: 16 },
  4: { r: [250, 235, 220, 205], w: 4.2, g: 15.2 },
  5: { r: [250, 238, 226, 214, 202], w: 3.6, g: 14.6 },
};
const ARC_R = GEOM[3].r; // the merged state: Home's 3 rows (white above, gold inner)
const geomOf = (n) => GEOM[Math.max(3, Math.min(5, n))];
const GAP = 0.025; // between merged segments, of the arc's length
function arcPath(g, r, f1, f2) {
  const a0 = Math.asin(Math.min(1, g.half / r));
  const pt = (f) => {
    const th = -a0 + 2 * a0 * f;
    return [g.cx + r * Math.sin(th), g.cy - r * Math.cos(th)];
  };
  const [x1, y1] = pt(Math.max(0, f1));
  const [x2, y2] = pt(Math.min(1, f2));
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}
// n segments end to end along one arc: [start, end] fractions of segment i.
function segOf(i, n) {
  const len = (1 - (n - 1) * GAP) / n;
  const s = i * (len + GAP);
  return [s, s + len];
}

// ─── The strokes, drawn for one instant t (JS clock) ──────────────────────────
const DomeStrokes = React.memo(function DomeStrokes({ t, g, n, fracs, nBonus, T }) {
  const { k } = g;
  const P = 30 * k;
  const inner = ARC_R[2] * k;
  const geo = geomOf(n);
  const els = [];
  const guideOp = prog(t, T.stroke0, 700) * (1 - prog(t, T.shrink0 - 150, 150));
  const merged = t >= T.merge1;
  // a gentle brightening of the merged stroke right after the impact
  const flash = prog(t, T.impact + 80, 280) * (1 - prog(t, T.impact + 360, 620));

  for (let j = 0; j < n; j++) {
    // arrival order j: innermost first; the outermost (Home's first card) fills last
    const ri = n - 1 - j;
    const r0 = geo.r[ri] * k;
    const start = T.stroke0 + j * M.STROKE_STAGGER;
    if (t < start) continue;
    let e = fracs[j] * prog(t, start, M.STROKE_DRAW, E_IO);
    if (fracs[j] < 1 && t >= T.fill0) e = lerp(fracs[j], 1, prog(t, T.fill0, M.LAST_FILL, OUT_CUBIC));
    let s = 0;
    const [ts, te] = segOf(ri, n);
    const ps = prog(t, T.shrink0, T.merge0 - T.shrink0, E_IO);
    if (ps > 0) { s = lerp(0, ts, ps); e = lerp(1, te, ps); }
    const pm = prog(t, T.merge0, T.merge1 - T.merge0, E_IO);
    const r = lerp(r0, inner, pm);
    const w = lerp(geo.w, 5, pm) * k;
    const gw = lerp(geo.g, 16, pm) * k;
    if (e - s < 0.002) continue;
    const d = arcPath(g, r, s, e);
    const cap = merged ? 'butt' : 'round';
    els.push(
      <G key={`s${j}`}>
        {guideOp > 0.01 ? <Path d={arcPath(g, r0, 0, 1)} fill="none" stroke="url(#bmGuide)" strokeWidth={1} opacity={guideOp} /> : null}
        <Path d={d} fill="none" stroke="url(#bmGold)" strokeWidth={gw} strokeLinecap={cap} filter="url(#bmSoft)" opacity={0.5 + 0.35 * flash} />
        <Path d={d} fill="none" stroke="url(#bmGold)" strokeWidth={w} strokeLinecap={cap} />
      </G>,
    );
    // the bright head riding the end of the last fill
    if (fracs[j] < 1 && j === n - 1 && t >= T.fill0 && t < T.fill1) {
      const p = (t - T.fill0) / M.LAST_FILL;
      const op = 0.95 * Math.min(1, p / 0.12) * Math.min(1, (1 - p) / 0.12);
      const hd = arcPath(g, r0, e - 0.03, e);
      els.push(
        <G key="head" opacity={op}>
          <Path d={hd} fill="none" stroke="#ffffff" strokeWidth={9 * k} strokeLinecap="round" filter="url(#bmSoft)" />
          <Path d={hd} fill="none" stroke="#ffffff" strokeWidth={geo.w * k} strokeLinecap="round" />
        </G>,
      );
    }
  }
  // the merged stroke's guide, segment by segment
  if (merged) {
    for (let i = 0; i < n; i++) {
      const [a, b] = segOf(i, n);
      els.push(<Path key={`mg${i}`} d={arcPath(g, inner, a, b)} fill="none" stroke="url(#bmGuide)" strokeWidth={1} />);
    }
  }

  // the bonus strokes: a white light runs along each, a thin line stays
  // as on Home (rings.js): the white rows sit right above the gold one
  const nWhite = nBonus > 2 ? 1 : nBonus;
  const traceRadii = ARC_R.slice(3 - (nWhite + 1), 2);
  traceRadii.forEach((R, i) => {
    const t0 = T.traces[i];
    if (t0 == null || t < t0) return;
    const r = R * k;
    const restOp = prog(t, t0 + 50, 450);
    const rests = nBonus > 2 ? Array.from({ length: nBonus }, (_, m) => segOf(m, nBonus)) : [[0, 1]];
    rests.forEach(([a, b], m) => {
      const d = arcPath(g, r, a, b);
      els.push(
        <G key={`r${i}-${m}`} opacity={restOp}>
          <Path d={d} fill="none" stroke="rgba(255,255,255,0.5)" strokeWidth={1.4} strokeLinecap={nBonus > 2 ? 'butt' : 'round'} />
          <Path d={d} fill="none" stroke="url(#bmGuide)" strokeWidth={1} />
        </G>,
      );
    });
    const p = (t - t0) / M.BONUS_TRACE;
    if (p < 1.2) {
      const a = lerp(-0.04, 0.92, E_IO(Math.min(1, p)));
      const op = p <= 1 ? Math.min(1, p / 0.15) : 1 - (p - 1) / 0.2;
      const hd = arcPath(g, r, a, a + 0.11);
      els.push(
        <G key={`tr${i}`} opacity={op}>
          <Path d={hd} fill="none" stroke="#ffffff" strokeWidth={8 * k} strokeLinecap="round" filter="url(#bmSoft)" />
          <Path d={hd} fill="none" stroke="#ffffff" strokeWidth={2.4 * k} strokeLinecap="round" />
        </G>,
      );
    }
  });

  return (
    <Svg width={g.W + 2 * P} height={g.H + 2 * P} viewBox={`${-P} ${-P} ${g.W + 2 * P} ${g.H + 2 * P}`}>
      <Defs>
        <SvgLinear id="bmGold" x1={g.cx - g.half} y1="0" x2={g.cx + g.half} y2="0" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#e8b530" stopOpacity="0.18" />
          <Stop offset="0.5" stopColor="#f0c24a" stopOpacity="0.65" />
          <Stop offset="1" stopColor="#f9df9b" stopOpacity="1" />
        </SvgLinear>
        <SvgLinear id="bmGuide" x1="0" y1="0" x2={g.W} y2="0" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#ffffff" stopOpacity="0" />
          <Stop offset="0.16" stopColor="#ffffff" stopOpacity="0.46" />
          <Stop offset="0.84" stopColor="#ffffff" stopOpacity="0.46" />
          <Stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </SvgLinear>
        <Filter id="bmSoft" filterUnits="userSpaceOnUse" x={-P} y={-P} width={g.W + 2 * P} height={g.H + 2 * P}>
          <FeGaussianBlur stdDeviation={6 * k} />
        </Filter>
      </Defs>
      {els}
    </Svg>
  );
});

// The JS clock as a number, only while something moves in the svg / figure, so
// a frame re-renders these small pieces and nothing else.
function useClockT(clock, lo, hi) {
  const [t, setT] = useState(() => Math.max(lo, Math.min(hi, clock.__getValue())));
  useEffect(() => {
    let last = null;
    const id = clock.addListener(({ value }) => {
      const q = Math.round(Math.max(lo, Math.min(hi, value)));
      if (q !== last) { last = q; setT(q); }
    });
    return () => clock.removeListener(id);
  }, [clock, lo, hi]);
  return t;
}
function LiveStrokes({ clock, T, ...rest }) {
  const t = useClockT(clock, T.stroke0 - 50, T.svgEnd);
  return <DomeStrokes t={t} T={T} {...rest} />;
}
function LiveFigure({ clock, T, from, style }) {
  const t = useClockT(clock, T.fill0 - 10, T.fill1 + 10);
  return <Text style={style} allowFontScaling={false}>{figureAt(t, from, T)}</Text>;
}

// The figure: Home's number until 100, then 100 with the gold "+".
function figureAt(t, from, T) {
  if (t < T.fill0) return from;
  if (t >= T.fill1) return 100;
  const p = prog(t, T.fill0, M.LAST_FILL, OUT_CUBIC);
  return Math.min(99, Math.floor(from + (100 - from) * p));
}

// ─── One bonus card ───────────────────────────────────────────────────────────
function BonusCard({ fp, i, nBonus, top, h, cardW, clock, T, compact }) {
  const cs = T.cards[i];
  const dy = i === 0 ? Math.max(0, (T.area - h) / 2 - top) : 22;
  const lift = [[cs, dy + 70], [cs + M.CARD_IN, dy], [cs + M.CARD_IN + CARD_HOLD, dy], [cs + M.CARD_IN + CARD_HOLD + CARD_SETTLE, 0]];
  const grow = [[cs, 0.86], [cs + M.CARD_IN, 1.075], [cs + M.CARD_IN + CARD_HOLD, 1.075], [cs + M.CARD_IN + CARD_HOLD + CARD_SETTLE, 1]];
  // dimmed while a later card is presented
  const dim = [[0, 1]];
  for (let m = i + 1; m < nBonus; m++) {
    const c = T.cards[m];
    dim.push([c, 1], [c + 450, 0.4], [c + M.CARD_IN + CARD_HOLD, 0.4], [c + M.CARD_IN + CARD_HOLD + CARD_SETTLE, 1]);
  }
  const ring = [[cs, 0], [cs + M.CARD_IN, 1], [cs + M.CARD_IN + CARD_HOLD, 1], [cs + M.CARD_IN + CARD_HOLD + CARD_SETTLE, 0]];
  const sheen = [[cs + 300, -0.45 * cardW], [cs + 950, 1.3 * cardW, E_IO]];
  const anim = useMemo(() => ({
    op: kf(clock, [[cs, 0], [cs + M.CARD_IN * 0.6, 1]]),
    y: kf(clock, lift, E_ARRIVE),
    s: kf(clock, grow, E_ARRIVE),
    dim: kf(clock, dim),
    ring: kf(clock, ring),
    sheen: kf(clock, sheen),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [clock, cs, dy, cardW, nBonus]);
  const label = `${i + 1} of ${nBonus}${fp.category ? ` · ${fp.category}` : ''}`;
  const showDesc = !!fp.description && h >= 80;
  return (
    <Animated.View
      style={[st.card, { top, height: h, zIndex: 2 + i }, {
        opacity: anim.op,
        transform: [{ translateY: anim.y }, { scale: anim.s }],
      }]}
    >
      <DomeCard tone="cool" radius={26} style={{ flex: 1 }} contentStyle={{ flex: 1 }}>
        <Animated.View style={[st.cardRow, { opacity: anim.dim }]}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={st.cardLabel} numberOfLines={1}>{label}</Text>
            <Text style={[st.cardName, compact && { fontSize: 20, lineHeight: 25, marginTop: 3 }]} numberOfLines={1}>{fp.name}</Text>
            {showDesc ? <Text style={st.cardDesc} numberOfLines={1}>{fp.description}</Text> : null}
          </View>
          <View style={[st.cardSide, compact && { paddingVertical: 10 }]}>
            <View style={st.pill}><Text style={st.pillTxt}>Bonus</Text></View>
            {fp.target ? <Text style={st.cardCount}>0 of {fp.target}</Text> : null}
          </View>
        </Animated.View>
      </DomeCard>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, st.cardClip]}>
        <Animated.View style={[st.cardSheen, { width: cardW * 0.38, transform: [{ translateX: anim.sheen }, { skewX: '-16deg' }] }]}>
          <LinearGradient
            colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.22)', 'rgba(255,255,255,0)']}
            start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      </View>
      <View pointerEvents="none" style={st.cardBorder} />
      <Animated.View pointerEvents="none" style={[st.cardRing, { opacity: anim.ring }]} />
    </Animated.View>
  );
}

// ─── The motion ───────────────────────────────────────────────────────────────
export default function BonusUnlockMotion({
  visible, percentFrom = 86, baseCount = 3, bonus = [], onStart, onLater, onDone,
  domeTop: domeTopProp, haptics = true, startAtEnd = false,
}) {
  const { width: W, height: SH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const homeTop = useDomeTop() + 50; // Home: header row 44 + the hero's 6
  const domeTop = domeTopProp ?? homeTop;
  const k = W / 390;
  const short = SH < M.SHORT_SCREEN;
  const n = Math.max(3, Math.min(5, baseCount || 3));
  const list = (bonus || []).filter(Boolean);
  const nBonus = Math.max(1, list.length);
  const from = Math.max(0, Math.min(100, Math.round(percentFrom ?? 0)));

  // ── layout
  const L = useMemo(() => {
    const g = { W, k, H: 182 * k, cx: W / 2, cy: 262 * k, half: W / 2 - 16 * k };
    const push = short ? { y: 4, s: 0.78, sEnd: 0.82 } : { y: 50, s: 0.9, sEnd: 0.955 };
    // the dome's bottom once it has stepped back, then the copy under it
    const domeBottom = domeTop + push.y + 100 * k + 82 * k * push.s;
    const copyTop = domeBottom + (short ? 18 : 28);
    const area = short ? 178 : 206;
    const baseH = short ? 84 : 98;
    const h = Math.min(baseH, (area - 10 * (nBonus - 1)) / nBonus);
    return { g, push, copyTop, area, h, cardW: W - 40 };
  }, [W, k, short, domeTop, nBonus]);

  // arrival order (inner → outer): full first, the outermost holds the rest
  const fracs = useMemo(() => {
    const total = (from / 100) * n;
    return Array.from({ length: n }, (_, j) => Math.max(0, Math.min(1, total - j)));
  }, [from, n]);
  const T = useMemo(() => ({ ...timeline(n, nBonus), area: L.area }), [n, nBonus, L.area]);

  // ── clocks: one native (transforms, opacity), one JS (the svg + the figure)
  const clockN = useRef(new Animated.Value(startAtEnd ? T.end : 0)).current;
  const clockJ = useRef(new Animated.Value(startAtEnd ? T.end : 0)).current;
  const exitV = useRef(new Animated.Value(0)).current;
  const [phase, setPhase] = useState('idle'); // idle | play | end | exit | gone
  const timers = useRef([]);
  const doneRef = useRef(false);
  const cbs = useRef({});
  cbs.current = { onStart, onLater, onDone };

  const clearTimers = () => { timers.current.forEach(clearTimeout); timers.current = []; };
  const finish = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    cbs.current.onDone?.();
  }, []);

  const jumpToEnd = useCallback(() => {
    clearTimers();
    clockN.stopAnimation();
    clockJ.stopAnimation();
    clockN.setValue(T.end);
    clockJ.setValue(T.end);
    setPhase('end');
  }, [T, clockN, clockJ]);

  useEffect(() => {
    if (!visible) { clearTimers(); setPhase('idle'); return undefined; }
    doneRef.current = false;
    exitV.setValue(0);
    if (reduceMotion()) { setPhase('gone'); finish(); return undefined; }
    let alive = true;
    if (startAtEnd) {
      jumpToEnd();
    } else {
      clockN.setValue(0);
      clockJ.setValue(0);
      setPhase('play');
    }
    AccessibilityInfo.isReduceMotionEnabled().then((r) => {
      if (!alive) return;
      if (r) { clearTimers(); clockN.stopAnimation(); clockJ.stopAnimation(); setPhase('gone'); finish(); return; }
      if (startAtEnd) return;
      Animated.parallel([
        Animated.timing(clockN, { toValue: T.end, duration: T.end, easing: LIN, useNativeDriver: true }),
        Animated.timing(clockJ, { toValue: T.end, duration: T.end, easing: LIN, useNativeDriver: false }),
      ]).start(({ finished }) => { if (finished && alive) setPhase('end'); });
      if (haptics) {
        timers.current.push(setTimeout(() => buzz('impact'), T.impact));
        T.cards.forEach((c) => timers.current.push(setTimeout(() => buzz('card'), c + 300)));
      }
    }).catch(() => {});
    return () => { alive = false; clearTimers(); clockN.stopAnimation(); clockJ.stopAnimation(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // enable the buttons once the button is in (before the sheen finishes)
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (phase === 'end') { setArmed(true); return undefined; }
    if (phase !== 'play') { setArmed(false); return undefined; }
    const id = setTimeout(() => setArmed(true), T.cta0 + 300);
    return () => clearTimeout(id);
  }, [phase, T]);

  const leave = useCallback((which) => {
    if (phase === 'exit' || phase === 'gone') return;
    clearTimers();
    clockN.stopAnimation();
    clockJ.stopAnimation();
    setPhase('exit');
    const fp = list[0] || null;
    // "Later" lets the dome settle back over Home; "Start" just gets out of the way
    Animated.timing(exitV, { toValue: 1, duration: which === 'start' ? 320 : 900, easing: E_PUSH, useNativeDriver: true })
      .start(() => {
        setPhase('gone');
        if (which === 'start') cbs.current.onStart?.(fp);
        else cbs.current.onLater?.();
        finish();
      });
  }, [phase, clockN, clockJ, exitV, list, finish]);

  const onTap = useCallback(() => { if (phase === 'play') jumpToEnd(); }, [phase, jumpToEnd]);

  // ── native-driven values
  const A = useMemo(() => {
    const c = clockN;
    const { push } = L;
    const exitOut = exitV.interpolate({ inputRange: [0, 0.3], outputRange: [1, 0], extrapolate: 'clamp' });
    const climb = kf(c, [[T.fill0 + M.LAST_FILL * 0.4, 1], [T.fill1, 66 / 78, OUT_CUBIC]]);
    const punch = kf(c, [[T.impact - 10, 1], [T.impact + 140, 1.085, E_ARRIVE], [T.impact + M.IMPACT, 1, E_ARRIVE]]);
    const plus = kf(c, [[T.impact, 0], [T.impact + 280, 1, E_IO]]);
    return {
      overlay: Animated.multiply(
        kf(c, [[0, 0], [M.FADE_OUT, 1]]),
        exitV.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1, 0] }),
      ),
      stageY: Animated.add(
        kf(c, [[T.push0, 0], [T.push0 + 600, push.y, E_PUSH]]),
        exitV.interpolate({ inputRange: [0, 0.65], outputRange: [0, -push.y], extrapolate: 'clamp' }),
      ),
      stageS: Animated.add(
        kf(c, [[T.push0, 1], [T.push0 + 600, push.s, E_PUSH], [T.end, push.sEnd]]),
        exitV.interpolate({ inputRange: [0, 0.65], outputRange: [0, 1 - push.sEnd], extrapolate: 'clamp' }),
      ),
      ready: Animated.add(
        kf(c, [[T.push0, 1], [T.push0 + 350, 0]]),
        exitV.interpolate({ inputRange: [0.3, 0.65], outputRange: [0, 1], extrapolate: 'clamp' }),
      ),
      fig: Animated.multiply(climb, punch),
      pctS: Animated.divide(1, climb),
      plusOp: plus,
      plusS: plus.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }),
      haloOp: kf(c, [[T.impact, 0], [T.impact + 120, 0.9, E_HALO], [T.impact + 700, 0, E_HALO]]),
      haloS: kf(c, [[T.impact, 0.6], [T.impact + 120, 0.92, E_HALO], [T.impact + 700, 1.2, E_HALO]]),
      skip: Animated.multiply(kf(c, [[T.push0, 0], [T.push0 + 500, 1], [T.cta0 - 420, 1], [T.cta0, 0]]), exitOut),
      cap1: kf(c, [[T.copy0, 0], [T.copy0 + 750, 1, E_ARRIVE]]),
      cap2: kf(c, [[T.copy0 + 140, 0], [T.copy0 + 940, 1, E_ARRIVE]]),
      copyOut: exitOut,
      spot: (() => {
        const s = [[0, 0]];
        T.cards.forEach((cs, i) => {
          const lastOne = i === T.cards.length - 1;
          s.push([cs, i === 0 ? 0 : 0.35], [cs + 500, 1], [cs + M.CARD_IN + CARD_HOLD, 1]);
          s.push(lastOne ? [cs + M.CARD_IN + CARD_HOLD + 1000, 0] : [cs + M.CARD_IN + CARD_HOLD + 300, 0.35]);
        });
        return kf(c, s);
      })(),
      cta: kf(c, [[T.cta0, 0], [T.cta0 + CTA_IN, 1, E_ARRIVE]]),
      later: kf(c, [[T.cta0 + 120, 0], [T.cta0 + 120 + CTA_IN, 1, E_ARRIVE]]),
      btnSheen: kf(c, [[T.button + 200, -0.4], [T.button + 800, 1.2, E_IO]]),
    };
  }, [clockN, exitV, L, T]);

  const [pctW, setPctW] = useState(0);
  const [plusW, setPlusW] = useState(0);

  if (!visible || phase === 'gone') return null;

  const { g } = L;
  const P = 30 * k;
  const first = list[0];
  const rise = (v) => ({ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] });
  const twoLines = nBonus === 1 ? '1 new focus point' : `${nBonus} new focus points`;
  const ctaBottom = Math.max(insets.bottom, 16);
  const buttonsOn = armed && phase !== 'exit';

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={() => leave('later')}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: A.overlay }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onTap}
          accessible={phase === 'play'}
          accessibilityRole="button"
          accessibilityLabel={`Bonus unlocked, ${twoLines}. Tap to skip`}
        >
          <Svg width={W} height={SH} style={StyleSheet.absoluteFill}>
            <Defs>
              <RadialGradient id="bmBg" gradientUnits="userSpaceOnUse" cx={W / 2} cy={SH * 0.14} rx={W * 1.3} ry={SH * 0.62} fx={W / 2} fy={SH * 0.14}>
                <Stop offset="0" stopColor="#0a101c" />
                <Stop offset="0.5" stopColor="#05070c" />
                <Stop offset="1" stopColor="#020305" />
              </RadialGradient>
            </Defs>
            <Rect x="0" y="0" width={W} height={SH} fill="url(#bmBg)" />
          </Svg>

          {/* the dome: steps back (origin 100pt down its box), Home's geometry */}
          <Animated.View
            pointerEvents="none"
            style={{ position: 'absolute', left: 0, top: domeTop, width: W, height: 200 * k, transform: [{ translateY: A.stageY }, { scale: A.stageS }] }}
          >
            <Animated.View style={{ position: 'absolute', left: W / 2 - 170 * k, top: 96 * k - 170 * k, width: 340 * k, height: 340 * k, opacity: A.haloOp, transform: [{ scale: A.haloS }] }}>
              <Svg width={340 * k} height={340 * k}>
                <Defs>
                  <RadialGradient id="bmHalo" cx="50%" cy="50%" r="50%">
                    <Stop offset="0" stopColor="#f9df9b" stopOpacity="0.6" />
                    <Stop offset="0.3" stopColor="#f0c24a" stopOpacity="0.3" />
                    <Stop offset="0.68" stopColor="#f0c24a" stopOpacity="0" />
                  </RadialGradient>
                </Defs>
                <Rect x="0" y="0" width={340 * k} height={340 * k} fill="url(#bmHalo)" />
              </Svg>
            </Animated.View>
            <View style={{ position: 'absolute', left: -P, top: -P }}>
              <LiveStrokes clock={clockJ} g={g} n={n} fracs={fracs} nBonus={nBonus} T={T} />
            </View>
            {/* the figure, scaled about the glyphs' centre (115pt in the design) */}
            <Animated.View style={{ position: 'absolute', left: 0, right: 0, top: 55 * k, height: 120 * k, transform: [{ scale: A.fig }] }}>
              <View style={[st.figure, { top: 37 * k }]}>
                <LiveFigure clock={clockJ} T={T} from={from} style={[st.num, { fontSize: 78 * k, lineHeight: 78 * k }]} />
                <View style={{ marginLeft: 5 * k, marginRight: -(5 * k + pctW) }} onLayout={(e) => setPctW(e.nativeEvent.layout.width)}>
                  <Animated.View style={{ transform: [{ scale: A.pctS }] }}>
                    <Animated.Text
                      style={[st.pct, { fontSize: 28 * k, transform: [{ translateX: A.plusOp.interpolate({ inputRange: [0, 1], outputRange: [0, plusW] }) }] }]}
                      allowFontScaling={false}
                    >%</Animated.Text>
                    <Animated.Text
                      style={[st.plus, { fontSize: 28 * k, opacity: A.plusOp, transform: [{ scale: A.plusS }] }]}
                      allowFontScaling={false}
                      onLayout={(e) => setPlusW(e.nativeEvent.layout.width + 2 * k)}
                    >+</Animated.Text>
                  </Animated.View>
                </View>
              </View>
            </Animated.View>
            <Animated.Text style={[st.ready, { top: 158 * k, opacity: A.ready }]} allowFontScaling={false}>ready</Animated.Text>
          </Animated.View>

          {/* the words and the cards */}
          <Animated.View pointerEvents="none" style={[st.copy, { top: L.copyTop, opacity: A.copyOut }]}>
            <Animated.Text style={[st.cap1, rise(A.cap1)]} maxFontSizeMultiplier={1.2}>Bonus unlocked</Animated.Text>
            <Animated.Text style={[st.cap2, short && { fontSize: 26, lineHeight: 31, marginTop: 5 }, rise(A.cap2)]} maxFontSizeMultiplier={1.2} numberOfLines={1}>{twoLines}</Animated.Text>
            <View style={{ alignSelf: 'stretch', height: L.area, marginTop: short ? 14 : 24 }}>
              <Animated.View style={[st.spot, { opacity: A.spot }]}>
                <Svg width={460} height={300}>
                  <Defs>
                    <RadialGradient id="bmSpot" cx="50%" cy="50%" rx="50%" ry="50%">
                      <Stop offset="0" stopColor="#becdff" stopOpacity="0.2" />
                      <Stop offset="0.5" stopColor="#788cd2" stopOpacity="0.08" />
                      <Stop offset="1" stopColor="#788cd2" stopOpacity="0" />
                    </RadialGradient>
                  </Defs>
                  <Rect x="0" y="0" width={460} height={300} fill="url(#bmSpot)" />
                </Svg>
              </Animated.View>
              {list.map((fp, i) => (
                <BonusCard
                  key={fp.focusPointId || i}
                  fp={fp} i={i} nBonus={nBonus}
                  top={i * (L.h + 10)} h={L.h} cardW={L.cardW}
                  clock={clockN} T={T} compact={short || L.h < 90}
                />
              ))}
            </View>
          </Animated.View>

          <Animated.Text pointerEvents="none" style={[st.skip, { bottom: short ? 18 : ctaBottom + 10, opacity: A.skip }]}>Tap to skip</Animated.Text>
        </Pressable>

        {/* the actions: above the skip layer, live once the button is in */}
        <Animated.View
          pointerEvents={buttonsOn ? 'box-none' : 'none'}
          style={[st.cta, { bottom: ctaBottom, opacity: A.copyOut }]}
        >
          <Animated.View style={[{ alignSelf: 'stretch' }, rise(A.cta)]}>
            <GoldButton
              full
              height={58}
              label={first ? `Start ${first.name}` : 'Start'}
              onPress={() => leave('start')}
              textStyle={st.ctaTxt}
            />
            <View pointerEvents="none" style={st.btnClip}>
              <Animated.View style={[st.btnSheen, { transform: [{ translateX: A.btnSheen.interpolate({ inputRange: [0, 1], outputRange: [0, W - 32] }) }, { skewX: '-14deg' }] }]}>
                <LinearGradient
                  colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.55)', 'rgba(255,255,255,0)']}
                  start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill}
                />
              </Animated.View>
            </View>
          </Animated.View>
          {!short ? (
            <Animated.View style={rise(A.later)}>
              <TouchableOpacity onPress={() => leave('later')} activeOpacity={0.6} style={st.later} accessibilityRole="button">
                <Text style={st.laterTxt}>Later</Text>
              </TouchableOpacity>
            </Animated.View>
          ) : null}
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const st = StyleSheet.create({
  figure: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center' },
  num: { fontFamily: DomeType.numeric, letterSpacing: -3, color: Dome.fg1, fontVariant: ['tabular-nums'] },
  pct: { fontFamily: Fonts.regular, color: Dome.link },
  plus: { position: 'absolute', left: 0, bottom: 0, fontFamily: Fonts.medium, color: Dome.gold },
  ready: { position: 'absolute', left: 0, right: 0, textAlign: 'center', fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, letterSpacing: 0.3, color: Dome.fg2 },

  copy: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  cap1: { fontFamily: Fonts.regular, fontSize: 12.5, letterSpacing: 2.75, textTransform: 'uppercase', color: Dome.fg2 },
  cap2: { marginTop: 8, fontFamily: Fonts.medium, fontSize: 30, lineHeight: 36, letterSpacing: -0.4, color: Dome.fg1, paddingHorizontal: 20 },
  spot: { position: 'absolute', left: '50%', top: 130, marginLeft: -230, marginTop: -150, width: 460, height: 300 },

  card: { position: 'absolute', left: 20, right: 20 },
  cardRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 20, paddingRight: 18 },
  cardLabel: { fontFamily: Fonts.regular, fontSize: 11, letterSpacing: 1.76, textTransform: 'uppercase', color: Dome.fg2 },
  cardName: { fontFamily: Fonts.medium, fontSize: 22, lineHeight: 27, color: Dome.fg1, marginTop: 5 },
  cardDesc: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 19, color: Dome.fg2, marginTop: 2 },
  cardSide: { alignSelf: 'stretch', alignItems: 'flex-end', justifyContent: 'space-between', paddingVertical: 14, flexShrink: 0 },
  pill: { height: 22, paddingHorizontal: 9, borderRadius: 11, borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)', justifyContent: 'center' },
  pillTxt: { fontFamily: Fonts.regular, fontSize: 10.5, letterSpacing: 0.84, textTransform: 'uppercase', color: Dome.fg1 },
  cardCount: { fontFamily: Fonts.regular, fontSize: 12, color: Dome.fg2 },
  cardClip: { borderRadius: 26, overflow: 'hidden' },
  cardSheen: { position: 'absolute', top: '-20%', bottom: '-20%', left: 0 },
  cardBorder: { ...StyleSheet.absoluteFillObject, borderRadius: 26, borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)' },
  cardRing: { position: 'absolute', left: -1, right: -1, top: -1, bottom: -1, borderRadius: 27, borderWidth: 1, borderColor: 'rgba(255,255,255,0.55)' },

  skip: { position: 'absolute', left: 0, right: 0, textAlign: 'center', fontFamily: Fonts.regular, fontSize: 13, color: Dome.muted },
  cta: { position: 'absolute', left: 16, right: 16, alignItems: 'center', gap: 4 },
  ctaTxt: { fontSize: 18, flexShrink: 1 },
  btnClip: { ...StyleSheet.absoluteFillObject, borderRadius: 29, overflow: 'hidden' },
  btnSheen: { position: 'absolute', top: 0, bottom: 0, left: 0, width: '34%' },
  later: { height: 44, paddingHorizontal: 24, justifyContent: 'center' },
  laterTxt: { fontFamily: Fonts.regular, fontSize: 16, color: Dome.link },
});
