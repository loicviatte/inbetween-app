// Clip setup kit — the pieces every "Clip setup v3" board shares
// (docs/design/clip-setup/src/DK-Clip1…7 + DK-ClipErr-*). All values are the
// boards' CSS, in points (1 board px = 1 pt). A screen = <Screen> + <TopBar> +
// <HeroStage> + <Heading> + <Spacer> + <Actions>, plus its own specifics.
//
// Motion: the boards' CSS animations are rebuilt with useAnim (one 0→1 clock per
// CSS animation, same duration/delay/loop) + kf (the @keyframes, with the CSS
// timing function applied per segment, like the browser does). Reduced motion =
// the board's prefers-reduced-motion block (animations off, final/base state).

import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient as SvgLinear, RadialGradient, Stop, Rect, Path, ClipPath, G } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import MaskedView from '@react-native-masked-view/masked-view';
import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';

// ── Tokens ────────────────────────────────────────────────────────────────
export const C = {
  bg: '#05070b',
  text: '#FFFFFF',
  muted: '#b5b5b5', // lead, row subtitles, overline
  link: '#d6d6d6', // "Later", secondary text actions
  gold: '#E8B530', // active step dot, focus rings
  ink: '#141005', // text on the gold CTA
  blue: '#5AA9FF',
  green: '#7FB77E',
  greenText: '#A6D3A5',
  red: '#FF4D4D',
  hairline: 'rgba(255,255,255,0.10)',
  dot: 'rgba(255,255,255,0.4)',
};

export const F = {
  light: 'Outfit-Light',
  regular: 'Outfit-Regular',
  medium: 'Outfit-Medium',
  semibold: 'Outfit-SemiBold',
  num: 'Michroma-Regular', // .au-n
};

// Text styles, by the board element they reproduce.
export const T = StyleSheet.create({
  title: { fontFamily: F.medium, fontSize: 29, lineHeight: 34, letterSpacing: -0.3, color: C.text }, // h1 (screens)
  sheetTitle: { fontFamily: F.medium, fontSize: 26, lineHeight: 31, letterSpacing: -0.3, color: C.text }, // h1 (error sheets)
  lead: { fontFamily: F.regular, fontSize: 16, lineHeight: 24, color: C.muted }, // p under h1
  overline: { fontFamily: F.regular, fontSize: 13.5, lineHeight: 17, letterSpacing: 0.27, color: C.muted }, // "3 clips nearby", "All set"
  rowTitle: { fontFamily: F.medium, fontSize: 16, lineHeight: 20, letterSpacing: -0.2, color: C.text }, // 'normal' line box, as the browser rounds it
  rowSub: { fontFamily: F.regular, fontSize: 14, lineHeight: 20, color: C.muted },
  rowValue: { fontFamily: F.medium, fontSize: 14, color: C.muted }, // "82%"
  rowNum: { width: 18, fontFamily: F.medium, fontSize: 18, color: C.text }, // "1", "↓"
  link: { fontFamily: F.medium, fontSize: 15, color: C.link }, // Later / secondary action
  cta: { fontFamily: F.semibold, fontSize: 18, color: C.ink },
  callTitle: { fontFamily: F.semibold, fontSize: 13, lineHeight: 16, letterSpacing: 0.26, color: C.text }, // .hx-call b
  callSub: { fontFamily: F.regular, fontSize: 12.5, lineHeight: 16, color: C.muted }, // .hx-call span
  hint: { fontFamily: F.medium, fontSize: 12, color: 'rgba(255,255,255,0.5)' }, // meter labels
});

// CSS timing functions.
export const EASE = {
  linear: Easing.linear,
  ease: Easing.bezier(0.25, 0.1, 0.25, 1),
  inOut: Easing.bezier(0.42, 0, 0.58, 1), // ease-in-out
  out: Easing.bezier(0.16, 1, 0.3, 1), // .up, hxFade, hxDraw, hxLabel …
  cam: Easing.bezier(0.45, 0, 0.1, 1), // hxCam, amb, tr-green, m3turn
  sine: Easing.bezier(0.37, 0, 0.63, 1), // hxFloat, hxNo, hxBlink, hxSheen
  pop: Easing.bezier(0.34, 1.56, 0.64, 1), // hxPop, s-tick, .pop
  pulse: Easing.bezier(0.2, 0.6, 0.3, 1), // hxPulse
  wave: Easing.bezier(0.15, 0.6, 0.3, 1), // hxWave
  rim: Easing.bezier(0.45, 0, 0.3, 1), // rimA/rimB
  trace: Easing.bezier(0.45, 0, 0.4, 1), // tr-blue
  reveal: Easing.bezier(0.45, 0, 0.2, 1), // rvBody
  flipOut: Easing.bezier(0.55, 0, 0.8, 0.3),
  flipIn: Easing.bezier(0.2, 0.7, 0.3, 1),
  knob: Easing.bezier(0.6, 0, 0.3, 1),
};

// Images (`/_blob/<id>` in the boards).
export const IMG = {
  clip: require('../../../../assets/clip/eb4a27b7ebf18b0ef1df625726406e4a.webp'), // front, 3/4 view (most boards)
  frame8: require('../../../../assets/clip/2b0063aa727e670b00446b3584110dfa.webp'), // turntable frame 8 (tt-f8, PowerOn)
  pressQ1: require('../../../../assets/clip/39f39e34273eeb48c64656c684ec1542.webp'), // PowerOn .pressq q1
  pressQ2: require('../../../../assets/clip/0918226319ceb402da86a998951489ef.webp'), // PowerOn .pressq q2
  k0: require('../../../../assets/clip/3c23601d457ce7e08ddfa88f58cc8010.webp'), // Choose record-switch keys
  k25: require('../../../../assets/clip/59effdb36f58d36d757576d3324ea8ef.webp'),
  k50: require('../../../../assets/clip/acb47d10e3dbac90df929a10f00c416d.webp'),
  k75: require('../../../../assets/clip/7b072068242fafa8059d68a0ef1e9bf4.webp'),
  k100: require('../../../../assets/clip/88c0e4fbe7777779fca8afc5df9eafa0.webp'),
};
// Turntable: 6 sheets × 12 frames of 120×256 pt (3600×640 px) = 72 frames, 5° each.
// Sheet order = DK-Clip4's o0…o5.
export const SHEETS = [
  require('../../../../assets/clip/b8fdfc1d3bd456353bb6591bd12e72da.webp'),
  require('../../../../assets/clip/e6f5903741c5756033ca7e0c72eff26e.webp'),
  require('../../../../assets/clip/0a1b6e48c2e0ba0eb7ea399ff86fc544.webp'),
  require('../../../../assets/clip/dd628184eccceeab7e63642d3709c3a3.webp'),
  require('../../../../assets/clip/85545aca0b0723ab676111da040d1414.webp'),
  require('../../../../assets/clip/a6669e2ed5b2e22a84b3c1917a58b73b.webp'),
];
export const CLIP_W = 120; // .hx-cam / .hx-clip img
export const CLIP_H = 256;

// ── Motion helpers ─────────────────────────────────────────────────────────
let reduceCache = null;
// prefers-reduced-motion. null until known (animations wait for it).
export function useReducedMotion() {
  const [rm, setRm] = useState(reduceCache);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => { reduceCache = !!v; if (alive) setRm(!!v); })
      .catch(() => { reduceCache = false; if (alive) setRm(false); });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => { reduceCache = !!v; if (alive) setRm(!!v); });
    return () => { alive = false; sub?.remove?.(); };
  }, []);
  return rm;
}

// One CSS animation's clock: 0 → 1 (linear) over `duration` s after `delay` s,
// once or forever (`loop`). Shape it with kf(). Times in SECONDS, like the CSS.
// native: false for props the native driver can't animate (SVG props).
// reduced: value to sit at under reduced motion (1 = end state of a `both`
// animation; 0 = the base state of a looping one).
export function useAnim(duration, { delay = 0, loop = false, native = true, reduced = 1, run = true } = {}) {
  const v = useRef(new Animated.Value(0)).current;
  const rm = useReducedMotion();
  useEffect(() => {
    if (rm === null || !run) return undefined;
    if (rm) { v.setValue(reduced); return undefined; }
    v.setValue(0);
    const t = Animated.timing(v, { toValue: 1, duration: duration * 1000, easing: Easing.linear, useNativeDriver: native, isInteraction: false });
    const body = loop ? Animated.loop(t) : t;
    const a = delay > 0 ? Animated.sequence([Animated.delay(delay * 1000), body]) : body;
    a.start();
    return () => a.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rm, run]);
  return v;
}

// @keyframes → interpolation. stops: [[0, a], [0.45, b], [1, c]] (offsets 0…1,
// values numbers). easing: a CSS timing function (applied to each segment, as
// CSS does) or { steps: n } for steps(n, end). unit: 'deg' etc. for strings.
export function kf(value, stops, easing = EASE.linear, unit = '') {
  const inp = [];
  const out = [];
  const push = (t, y) => {
    if (inp.length && t <= inp[inp.length - 1]) t = inp[inp.length - 1] + 1e-6;
    inp.push(t); out.push(unit ? `${y}${unit}` : y);
  };
  push(stops[0][0], stops[0][1]);
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, y0] = stops[i];
    const [t1, y1] = stops[i + 1];
    const dt = t1 - t0;
    if (easing && easing.steps) {
      // steps(n, end): hold each step until the next one starts.
      const n = easing.steps;
      for (let k = 0; k < n; k++) {
        const yk = y0 + ((y1 - y0) * k) / n;
        if (k > 0) push(t0 + (dt * k) / n, yk);
        push(t0 + (dt * (k + 1)) / n - 1e-6, yk);
      }
      push(t1, y1);
    } else if (easing === EASE.linear || y0 === y1) {
      push(t1, y1);
    } else {
      const N = 16;
      for (let k = 1; k <= N; k++) push(t0 + (dt * k) / N, y0 + (y1 - y0) * easing(k / N));
    }
  }
  return value.interpolate({ inputRange: inp, outputRange: out, extrapolate: 'clamp' });
}

// ── Geometry helpers ───────────────────────────────────────────────────────
// CSS linear-gradient(<deg>) → SVG x1/y1/x2/y2 on a w×h box.
export function cssLine(deg, w, h) {
  const a = (deg * Math.PI) / 180;
  const dx = Math.sin(a);
  const dy = -Math.cos(a);
  const L = Math.abs(w * dx) + Math.abs(h * dy);
  return { x1: w / 2 - (dx * L) / 2, y1: h / 2 - (dy * L) / 2, x2: w / 2 + (dx * L) / 2, y2: h / 2 + (dy * L) / 2 };
}
// Rounded-rect path (r clamped to half the short side).
export function rrPath(x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  return `M${x + rr},${y}H${x + w - rr}A${rr},${rr} 0 0 1 ${x + w},${y + rr}V${y + h - rr}A${rr},${rr} 0 0 1 ${x + w - rr},${y + h}H${x + rr}A${rr},${rr} 0 0 1 ${x},${y + h - rr}V${y + rr}A${rr},${rr} 0 0 1 ${x + rr},${y}Z`;
}
// The clip's outline in its 120×256 box (board: <rect x=25 y=34.5 w=249.5
// h=569.5 rx=124.75> in viewBox 300×640). Starts at the top centre, clockwise —
// where SVG starts a <rect>, so the boards' dash offsets (pathLength=100) apply:
// dash = pct * CLIP_OUTLINE_LEN / 100.
const OX = 10, OY = 13.8, OW = 99.8, OH = 227.8, OR = 49.9;
export const CLIP_OUTLINE_PATH = `M${OX + OR},${OY}A${OR},${OR} 0 0 1 ${OX + OW},${OY + OR}V${OY + OH - OR}A${OR},${OR} 0 0 1 ${OX + OR},${OY + OH}A${OR},${OR} 0 0 1 ${OX},${OY + OH - OR}V${OY + OR}A${OR},${OR} 0 0 1 ${OX + OR},${OY}Z`;
export const CLIP_OUTLINE_LEN = 2 * (OH - 2 * OR) + 2 * Math.PI * OR;
export const pctLen = (p) => (p * CLIP_OUTLINE_LEN) / 100;

let gid = 0;
const useGid = (p) => useMemo(() => `${p}${++gid}`, [p]);

// ── Ground ─────────────────────────────────────────────────────────────────
// .au-bg — gold glow top right + blue haze left over #05070b, full screen.
// (transparent stops reuse the neighbour colour at 0 alpha: CSS blends
// premultiplied, SVG doesn't.)
export function Ground() {
  const { width: W, height: H } = useWindowDimensions();
  const id = useGid('g');
  return (
    <Svg style={StyleSheet.absoluteFill} width={W} height={H} pointerEvents="none">
      <Defs>
        <RadialGradient id={`${id}b`} gradientUnits="userSpaceOnUse" cx={0.08 * W} cy={0.24 * H} rx={1.5 * W} ry={0.62 * H} fx={0.08 * W} fy={0.24 * H}>
          <Stop offset="0" stopColor="#263c62" />
          <Stop offset="0.40" stopColor="#17243b" />
          <Stop offset="0.78" stopColor="#17243b" stopOpacity="0" />
        </RadialGradient>
        <RadialGradient id={`${id}a`} gradientUnits="userSpaceOnUse" cx={1.08 * W} cy={0.02 * H} rx={0.95 * W} ry={0.48 * H} fx={1.08 * W} fy={0.02 * H}>
          <Stop offset="0" stopColor="rgb(240,194,74)" stopOpacity="0.5" />
          <Stop offset="0.32" stopColor="rgb(232,181,48)" stopOpacity="0.2" />
          <Stop offset="0.66" stopColor="rgb(232,181,48)" stopOpacity="0" />
        </RadialGradient>
      </Defs>
      <Rect x="0" y="0" width={W} height={H} fill={C.bg} />
      <Rect x="0" y="0" width={W} height={H} fill={`url(#${id}b)`} />
      <Rect x="0" y="0" width={W} height={H} fill={`url(#${id}a)`} />
    </Svg>
  );
}

// ── Screen ─────────────────────────────────────────────────────────────────
// .ib-phone.au-bg: full-screen ground + a column padded like the board
// (54 px top = max(safe-area top, 54): the board's status bar is 54 tall, an
// iPhone 14's inset only 47; 40 px bottom, never less than the home-indicator
// inset). Children stack like the board's flex column.
const ScreenCtx = createContext({ top: 0, bottom: 40 });
export const useScreenPads = () => useContext(ScreenCtx);
export function Screen({ children, bottom = 40, style }) {
  const insets = useSafeAreaInsets();
  const pads = useMemo(() => ({ top: Math.max(insets.top, 54), bottom: Math.max(bottom, insets.bottom) }), [insets.top, insets.bottom, bottom]);
  return (
    <ScreenCtx.Provider value={pads}>
      <View style={{ flex: 1, backgroundColor: C.bg, overflow: 'hidden' }}>
        <Ground />
        <View style={[{ flex: 1, paddingTop: pads.top, paddingBottom: pads.bottom }, style]}>{children}</View>
      </View>
    </ScreenCtx.Provider>
  );
}

// ── Surfaces ───────────────────────────────────────────────────────────────
// Background specs (CSS layers, top first). Each: {type:'linear', deg, stops}
// or {type:'radial', at:[x%,y%], size:[w%,h%], stops}. stops: [offset, color, alpha].
const FILLS = {
  // .au-glass
  glass: [{ type: 'linear', deg: 165, stops: [[0, '#222631', 1], [1, '#14171d', 1]] }],
  // .au-cool
  cool: [
    { type: 'radial', at: [0, 0], size: [1.2, 1.2], stops: [[0, 'rgb(74,106,154)', 0.42], [0.42, 'rgb(46,70,112)', 0.14], [0.7, 'rgb(46,70,112)', 0]] },
    { type: 'linear', deg: 165, stops: [[0, '#222631', 1], [0.55, '#161920', 1], [1, '#101217', 1]] },
  ],
  // .au-warmc
  warmc: [
    { type: 'radial', at: [1, 1], size: [0.95, 1.2], stops: [[0, 'rgb(240,194,74)', 0.3], [0.38, 'rgb(232,181,48)', 0.1], [0.66, 'rgb(232,181,48)', 0]] },
    { type: 'radial', at: [0, 0], size: [0.9, 0.9], stops: [[0, 'rgb(74,106,154)', 0.22], [0.6, 'rgb(74,106,154)', 0]] },
    { type: 'linear', deg: 165, stops: [[0, '#232733', 1], [0.55, '#161920', 1], [1, '#0f1116', 1]] },
  ],
  // .au-warm
  warm: [{ type: 'linear', deg: 180, stops: [[0, '#0a0a0c', 1], [0.48, '#0a0a0c', 1], [0.8, '#3d2f10', 1], [1, '#7a5c1c', 1]] }],
  // gold CTA
  gold: [{ type: 'linear', deg: 180, stops: [[0, '#f6d273', 1], [1, '#f0c24a', 1]] }],
};
// Shadow presets (CSS box-shadow → iOS shadow: radius ≈ blur / 2).
const SHADOWS = {
  glass: [{ y: 8, blur: 20, a: 0.35 }], // .au-glass
  card: [{ y: 14, blur: 34, a: 0.5 }], // .au-card
  gold: [{ y: 14, blur: 30, a: 0.45 }, { y: 1, blur: 2, a: 0.5 }], // gold CTA
};

// A box painted like the boards' surfaces: background layers, 1px border,
// inset top highlight / bottom shade, outer shadow(s).
//   fill: 'glass'|'cool'|'warmc'|'warm'|'gold' or a layer array
//   border: CSS colour or null   insetTop / insetBottom: colour or null
//   shadow: 'glass'|'card'|'gold'|null    radius: number (999 → pill)
export function Surface({
  fill = 'cool', radius = 28, border = 'rgba(255,255,255,0.13)', insetTop = 'rgba(255,255,255,0.16)', insetBottom = null,
  shadow = 'card', style, innerStyle, children, onLayout, pointerEvents,
}) {
  const [size, setSize] = useState(null);
  const id = useGid('s');
  const layers = typeof fill === 'string' ? FILLS[fill] : fill;
  const sh = (typeof shadow === 'string' ? SHADOWS[shadow] : shadow) || [];
  const flat = StyleSheet.flatten(style) || {};
  const r = size ? Math.min(radius, size.h / 2, size.w / 2) : radius;
  const bw = border ? 1 : 0; // insets sit inside the border (padding box)
  const layout = (e) => { const { width: w, height: h } = e.nativeEvent.layout; setSize((s) => (s && s.w === w && s.h === h ? s : { w, h })); onLayout?.(e); };

  let content = (
    <View style={[{ borderRadius: r, overflow: 'hidden', flexGrow: 1 }, innerStyle]} onLayout={layout}>
      {size ? (
        <Svg style={StyleSheet.absoluteFill} width={size.w} height={size.h} pointerEvents="none">
          <Defs>
            <ClipPath id={`${id}c`}><Path d={rrPath(bw, bw, size.w - 2 * bw, size.h - 2 * bw, r - bw)} /></ClipPath>
            {layers.map((L, i) => {
              if (L.type === 'linear') {
                const g = cssLine(L.deg, size.w, size.h);
                return (
                  <SvgLinear key={i} id={`${id}${i}`} gradientUnits="userSpaceOnUse" {...g}>
                    {L.stops.map(([o, c, a], k) => <Stop key={k} offset={o} stopColor={c} stopOpacity={a} />)}
                  </SvgLinear>
                );
              }
              const cx = L.at[0] * size.w;
              const cy = L.at[1] * size.h;
              return (
                <RadialGradient key={i} id={`${id}${i}`} gradientUnits="userSpaceOnUse" cx={cx} cy={cy} fx={cx} fy={cy} rx={L.size[0] * size.w} ry={L.size[1] * size.h}>
                  {L.stops.map(([o, c, a], k) => <Stop key={k} offset={o} stopColor={c} stopOpacity={a} />)}
                </RadialGradient>
              );
            })}
          </Defs>
          {layers.slice().reverse().map((_, ri) => {
            const i = layers.length - 1 - ri;
            return <Path key={i} d={rrPath(0, 0, size.w, size.h, r)} fill={`url(#${id}${i})`} />;
          })}
          {insetTop ? (
            <G clipPath={`url(#${id}c)`}>
              <Path fillRule="evenodd" fill={insetTop} d={`M-10,-10H${size.w + 10}V${size.h + 10}H-10Z ${rrPath(bw, bw + 1, size.w - 2 * bw, size.h - 2 * bw, r - bw)}`} />
            </G>
          ) : null}
          {insetBottom ? (
            <G clipPath={`url(#${id}c)`}>
              <Path fillRule="evenodd" fill={insetBottom} d={`M-10,-10H${size.w + 10}V${size.h + 10}H-10Z ${rrPath(bw, bw - 1, size.w - 2 * bw, size.h - 2 * bw, r - bw)}`} />
            </G>
          ) : null}
          {border ? <Path d={rrPath(0.5, 0.5, size.w - 1, size.h - 1, r - 0.5)} fill="none" stroke={border} strokeWidth={1} /> : null}
        </Svg>
      ) : null}
      {children}
    </View>
  );
  // Shadows: one wrapper per CSS shadow (outermost = first).
  const solid = layers[layers.length - 1].stops[0][1];
  for (let i = sh.length - 1; i >= 0; i--) {
    const s = sh[i];
    content = (
      <View style={{ borderRadius: r, backgroundColor: solid, flexGrow: 1, shadowColor: '#000', shadowOpacity: s.a, shadowRadius: s.blur / 2, shadowOffset: { width: 0, height: s.y } }}>
        {content}
      </View>
    );
  }
  const { flex, flexGrow, flexShrink, flexBasis, ...outer } = flat;
  return <View pointerEvents={pointerEvents} style={[{ borderRadius: r }, outer, { flex, flexGrow, flexShrink, flexBasis }]}>{content}</View>;
}

// ── Entrance ───────────────────────────────────────────────────────────────
// .up / .up2 / .up3 (step 1/2/3 → delay .12/.24/.36 s) and .late (delay = --d).
// keyframes up: from {opacity 0, translateY 12px}, .6 s cubic-bezier(.16,1,.3,1), fill both.
export function Rise({ step = 1, delay, style, children, pointerEvents }) {
  const d = delay != null ? delay : 0.12 * step;
  const v = useAnim(0.6, { delay: d });
  const e = kf(v, [[0, 0], [1, 1]], EASE.out);
  return (
    <Animated.View pointerEvents={pointerEvents} style={[style, { opacity: e, transform: [{ translateY: e.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

// Generic one-shot fade (hxFade/ambIn: from opacity 0, fill both).
export function FadeIn({ duration = 0.45, delay = 0, easing = EASE.out, style, children, pointerEvents }) {
  const v = useAnim(duration, { delay });
  return <Animated.View pointerEvents={pointerEvents} style={[style, { opacity: kf(v, [[0, 0], [1, 1]], easing) }]}>{children}</Animated.View>;
}

// ── Top bar ────────────────────────────────────────────────────────────────
// 48 pt row, padding 0 16: [56×44 slot: round glass back] [step dots] [56×44 slot: "Later"].
// Which boards show what: back on Clip1–4 + Clip6? (no: 1–4 only), dots on 2–6,
// Later on 1–3; Clip5/6 keep empty slots, Clip7 empty bar, error boards a bare
// 48 pt spacer (<TopBar /> with nothing gives exactly that).
export function TopBar({ back = false, onBack, step = null, total = 5, later = false, onLater, laterLabel = 'Later' }) {
  return (
    <View style={{ height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, zIndex: 6, flexShrink: 0 }}>
      <View style={{ width: 56, height: 44, flexDirection: 'row', alignItems: 'center' }}>
        {back ? <BackButton onPress={onBack} /> : null}
      </View>
      {step ? <StepDots step={step} total={total} /> : <View />}
      <View style={{ width: 56, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' }}>
        {later ? (
          <Pressable onPress={onLater} hitSlop={8} accessibilityRole="button" style={({ pressed }) => ({ minWidth: 44, height: 44, alignItems: 'flex-end', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
            <Text style={T.link} numberOfLines={1}>{laterLabel}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

// 44×44 .au-glass circle with the 18 pt chevron (ionicons chevron-back, stroke 48/512).
export function BackButton({ onPress }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Back" style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}>
      <Surface fill="glass" shadow="glass" radius={22} style={{ width: 44, height: 44 }} innerStyle={{ alignItems: 'center', justifyContent: 'center' }}>
        <Svg width={18} height={18} viewBox="0 0 512 512">
          <Path d="M328 112L184 256l144 144" fill="none" stroke="#FFFFFF" strokeWidth={48} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Surface>
    </Pressable>
  );
}

// Step dots: 6×6 (active 20×6 gold), gap 5.
export function StepDots({ step, total = 5 }) {
  return (
    <View accessibilityRole="image" accessibilityLabel={`Step ${step} of ${total}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      {Array.from({ length: total }).map((_, i) => (
        <View key={i} style={{ height: 6, borderRadius: 3, width: i + 1 === step ? 20 : 6, backgroundColor: i + 1 === step ? C.gold : C.dot }} />
      ))}
    </View>
  );
}

// ── Copy block ─────────────────────────────────────────────────────────────
// .up.dk-keep block: padding 8 22 0, gap 8; [overline] h1 p(margin-top 4).
// sheet: the error sheets' variant (padding 0 24, gap 12, 26/31 title, no p margin, no Rise).
export function Heading({ overline, title, lead, children, sheet = false, step = 1, style }) {
  const body = (
    <>
      {overline ? <Text style={T.overline}>{overline}</Text> : null}
      {title ? <Text style={sheet ? T.sheetTitle : T.title} accessibilityRole="header">{title}</Text> : null}
      {lead ? <Text style={[T.lead, !sheet && { marginTop: 4 }]}>{lead}</Text> : null}
      {children}
    </>
  );
  if (sheet) return <View style={[{ paddingHorizontal: 24, gap: 12 }, style]}>{body}</View>;
  return <Rise step={step} style={[{ paddingTop: 8, paddingHorizontal: 22, gap: 8, flexShrink: 0 }, style]}>{body}</Rise>;
}

// <div style="flex: 1 1 24px; min-height: 12px">
export function Spacer() {
  return <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 24, minHeight: 12 }} />;
}

// Bottom action column: padding 0 16, gap 4 (.up3 by default; pass delay for .late).
// sheet: the error sheets' variant (padding 24 16 0, no Rise).
export function Actions({ children, step = 3, delay, sheet = false, style }) {
  if (sheet) return <View style={[{ paddingTop: 24, paddingHorizontal: 16, gap: 4 }, style]}>{children}</View>;
  return <Rise step={step} delay={delay} style={[{ paddingHorizontal: 16, gap: 4, flexShrink: 0 }, style]}>{children}</Rise>;
}

// Gold primary CTA: 58 pt pill, linear-gradient(180deg,#f6d273,#f0c24a),
// inset 0 1px 0 rgba(255,255,255,.5), shadows 0 1 2 / 0 14 30, label 600 18 #141005.
// States: pressed (slightly darker + 0.985 scale), disabled (40% opacity),
// busy (dark spinner instead of the label, not pressable).
export function PrimaryButton({ label, onPress, disabled = false, busy = false, style }) {
  const off = disabled || busy;
  return (
    <Pressable onPress={off ? undefined : onPress} disabled={off} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: off, busy }} style={style}>
      {({ pressed }) => (
        <View style={{ opacity: disabled ? 0.4 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] }}>
          <Surface fill="gold" shadow="gold" radius={999} border={null} insetTop="rgba(255,255,255,0.5)" style={{ height: 58 }} innerStyle={{ alignItems: 'center', justifyContent: 'center' }}>
            {busy ? <Spinner size={20} track="rgba(20,16,5,0.18)" color={C.ink} /> : <Text style={T.cta} numberOfLines={1}>{label}</Text>}
            {pressed ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.08)' }]} /> : null}
          </Surface>
        </View>
      )}
    </Pressable>
  );
}

// Secondary text action: 44 pt row, centered, 500 15 #d6d6d6 (color overridable,
// e.g. "All done" #A6D3A5 on Linking).
export function TextAction({ label, onPress, color, style }) {
  const txt = <Text style={[T.link, color && { color }]} numberOfLines={1}>{label}</Text>;
  if (!onPress) return <View style={[{ height: 44, alignItems: 'center', justifyContent: 'center' }, style]}>{txt}</View>;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 }, style]}>
      {txt}
    </Pressable>
  );
}

// .spin ring: border 2 rgba(255,255,255,.15), top #5AA9FF, 1 s linear infinite.
export function Spinner({ size = 18, color = C.blue, track = 'rgba(255,255,255,0.15)', width = 2 }) {
  const v = useAnim(1, { loop: true, reduced: 0 });
  return (
    <Animated.View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: width, borderColor: track, borderTopColor: color, transform: [{ rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }} />
  );
}

// ── Cards & rows ───────────────────────────────────────────────────────────
// .au-card.au-cool list (Choose, Linking, Ready): margin 24 16 0, radius 28.
export function ListCard({ children, step = 2, style }) {
  return (
    <Rise step={step} style={[{ marginTop: 24, marginHorizontal: 16 }, style]}>
      <Surface fill="cool" shadow="card" radius={28} insetBottom="rgba(0,0,0,0.5)">{children}</Surface>
    </Rise>
  );
}
// Row inside a list: padding 15 18 15 20, gap 14, hairline on top unless first.
// leading: node (18 pt column), title/sub text, trailing: node.
export function Row({ first = false, leading, title, sub, trailing, style }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 15, paddingBottom: 15, paddingRight: 18, paddingLeft: 20 }, !first && { borderTopWidth: 1, borderTopColor: C.hairline }, style]}>
      {leading}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={T.rowTitle}>{title}</Text>
        {sub ? <Text style={T.rowSub}>{sub}</Text> : null}
      </View>
      {trailing}
    </View>
  );
}

// ── Error sheets ───────────────────────────────────────────────────────────
// .hx-scrim: rgba(5,7,11,.45) + backdrop blur(6px) over the whole phone, fades in .45 s.
// Place it right after the HeroStage. Values measured against the refs: expo-blur
// intensity 30 ≈ blur(6px), and its dark tint already darkens, so the overlay is
// 0.40 (not the board's 0.45) to land on the board's colours.
export function Scrim({ intensity = 30, color = 'rgba(5,7,11,0.40)' }) {
  const pads = useScreenPads();
  return (
    <FadeIn pointerEvents="none" duration={0.45} style={{ position: 'absolute', left: 0, right: 0, top: -pads.top, bottom: -pads.bottom, zIndex: 4 }}>
      <BlurView intensity={intensity} tint="dark" style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: color }]} />
    </FadeIn>
  );
}
// The error dialog: .up.au-card.au-cool.dk-sheet, margin 0 8, radius 34, padding 28 0 8
// — inside its 1 px border (border-box), which Surface draws in SVG, so 29 / 9 here.
// Put a <Spacer /> before it. Compose: <Sheet title lead>{list?}<Actions sheet>…</Actions></Sheet>
export function Sheet({ title, lead, children, label }) {
  return (
    <Rise step={1} style={{ zIndex: 5, marginHorizontal: 8, flexShrink: 1, minHeight: 0 }}>
      <Surface fill="cool" shadow="card" radius={34} insetBottom="rgba(0,0,0,0.5)" innerStyle={{ paddingTop: 29, paddingBottom: 9 }}>
        <View accessibilityRole="alert" accessibilityLabel={label || title}>
          <Heading sheet title={title} lead={lead} />
          {children}
        </View>
      </Surface>
    </Rise>
  );
}
// Inner numbered list in a sheet: margin 20 16 0, radius 22, rgba(0,0,0,.26), 1px hairline.
export function SheetList({ children }) {
  return <View style={{ marginTop: 20, marginHorizontal: 16, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.26)', borderWidth: 1, borderColor: C.hairline, overflow: 'hidden' }}>{children}</View>;
}

// ── Hero stage (.hx-*) ─────────────────────────────────────────────────────
// Camera presets = .hx-s1…s7 / .hx-e* (--from → --to): translate x,y (pt),
// rotateZ (deg), scale. (s3/s4/eNF: the PowerOn/Choose/NotFound values.)
export const CAM = {
  s1: { from: [0, 26, -2, 0.86], to: [0, 0, -6, 0.94], duration: 1.2, fadeIn: true },
  s2: { from: [0, 0, -6, 0.94], to: [0, 0, 0, 0.7] },
  s3: { from: [0, 0, 0, 0.7], to: [-76, -71, 0, 2.2] },
  s4: { from: [-76, -71, 0, 2.2], to: [0, 0, 0, 1.1] },
  s5: { from: [0, 0, 0, 1.1], to: [0, 0, 0, 0.92] },
  s6: { from: [0, 0, 0, 0.92], to: [16.2, 169.5, -5, 2.1] },
  s7: { from: [16.2, 169.5, -5, 2.1], to: [0, 6, -6, 0.88] },
  eNF: { from: [-76, -71, 0, 2.2], to: [0, -4, 0, 0.8] },
  eLE: { from: [0, 0, 0, 1.1], to: [0, -4, 0, 0.8] },
  eBT: { from: [0, 0, 0, 0.7], to: [0, -4, 0, 0.8] },
  eTQ: { from: [16.2, 169.5, -5, 2.1], to: [0, -4, 0, 0.8] },
};

const StageCtx = createContext({ width: 390, height: 264 });
export const useStage = () => useContext(StageCtx);

// Why zoomed content used to blur: the camera is a plain layer transform, and
// Core Animation scales the BITMAPS of what's inside it — it does not redraw.
// react-native-svg draws each <Svg> into a backing store of its own layout
// size × screen scale, and expo-image decodes each image down to its view's
// size × screen scale (allowDownscaling). Under a 2.2× camera both were
// upsampled 2.2× → soft lines, jagged glows. (The MaskedView is not involved:
// removing it changes nothing.) Fix: inside a HeroStage, bitmaps are made at
// the camera's largest zoom — <CamSvg> draws its SVG Z× bigger and scales it
// back down by 1/Z (so the net transform hits device pixels 1:1 at full zoom),
// and stage images keep their full resolution (STAGE_IMG).
const CamZoomCtx = createContext(1);
export const useCamZoom = () => useContext(CamZoomCtx);
// Props for every expo-image inside the stage (keeps the 720×1536 sources whole).
export const STAGE_IMG = { contentFit: 'fill', transition: 0, cachePolicy: 'memory', allowDownscaling: false };

// An <Svg> of width×height (viewBox 0 0 width height, or pass viewBox) drawn at
// the camera's zoom. pad: extra room on every side for strokes that overflow
// the box (the old overflow: 'visible'). style: on the outer w×h box.
export function CamSvg({ width, height, viewBox, pad = 0, style, children }) {
  const Z = useCamZoom();
  const W = width + 2 * pad;
  const H = height + 2 * pad;
  let vb = viewBox;
  if (!vb) vb = `${-pad} ${-pad} ${W} ${H}`;
  else if (pad) {
    const [x, y, w, h] = vb.split(/[ ,]+/).map(Number);
    const sx = w / width, sy = h / height;
    vb = `${x - pad * sx} ${y - pad * sy} ${w + 2 * pad * sx} ${h + 2 * pad * sy}`;
  }
  return (
    <View pointerEvents="none" style={[{ width, height }, style]}>
      <Svg
        width={W * Z}
        height={H * Z}
        viewBox={vb}
        style={{ position: 'absolute', left: -pad + (W - W * Z) / 2, top: -pad + (H - H * Z) / 2, transform: [{ scale: 1 / Z }] }}
      >
        {children}
      </Svg>
    </View>
  );
}

// .hx-stage (390×264, shrinks first: flex-shrink 1000, min 150) >
//   .hx-view (overflow hidden, vertical mask 0→7%…93%→0) > .hx-cam (120×256 at
//   the centre, hxCam 1.1 s cubic-bezier(.45,0,.1,1) from→to).
// children: what sits inside .hx-cam (Halo, Float > ClipImage/Led/…).
// view: extra nodes inside the masked view, after the cam (e.g. <Spot>).
// overlay: nodes in stage coordinates, not masked (Callout, badges).
// cam: a CAM key or {from,to,duration}. s1 also fades the view in (hxIn .6 s).
export function HeroStage({ cam = 's1', height = 264, minHeight = 150, children, view, overlay, style, label = 'InBetween clip' }) {
  const spec = typeof cam === 'string' ? CAM[cam] : cam;
  const dur = spec.duration || 1.1;
  const v = useAnim(dur);
  const fade = useAnim(0.6, { run: !!spec.fadeIn });
  const [f, t] = [spec.from, spec.to];
  const p = kf(v, [[0, 0], [1, 1]], EASE.cam);
  const lerp = (i, unit) => p.interpolate({ inputRange: [0, 1], outputRange: unit ? [`${f[i]}${unit}`, `${t[i]}${unit}`] : [f[i], t[i]] });
  const [w, setW] = useState(390);
  const [h, setH] = useState(height);
  const ctx = useMemo(() => ({ width: w, height: h }), [w, h]);
  const zoom = Math.max(1, Math.abs(f[3]), Math.abs(t[3]));
  return (
    <CamZoomCtx.Provider value={zoom}>
    <StageCtx.Provider value={ctx}>
      <View
        style={[{ height, minHeight, flexShrink: 1000, width: '100%' }, style]}
        onLayout={(e) => { setW(e.nativeEvent.layout.width); setH(e.nativeEvent.layout.height); }}
        accessibilityRole="image"
        accessibilityLabel={label}
      >
        <Animated.View style={[StyleSheet.absoluteFill, spec.fadeIn && { opacity: kf(fade, [[0, 0], [1, 1]], EASE.out) }]} pointerEvents="none">
          <MaskedView
            style={StyleSheet.absoluteFill}
            maskElement={<LinearGradient style={StyleSheet.absoluteFill} colors={['rgba(0,0,0,0)', '#000', '#000', 'rgba(0,0,0,0)']} locations={[0, 0.07, 0.93, 1]} />}
          >
            <View style={StyleSheet.absoluteFill}>
              <Animated.View
                style={{
                  position: 'absolute', left: w / 2 - CLIP_W / 2, top: h / 2 - CLIP_H / 2, width: CLIP_W, height: CLIP_H,
                  transform: [{ translateX: lerp(0) }, { translateY: lerp(1) }, { rotate: lerp(2, 'deg') }, { scale: lerp(3) }],
                }}
              >
                {children}
              </Animated.View>
              {view}
            </View>
          </MaskedView>
        </Animated.View>
        <CamZoomCtx.Provider value={1}>{overlay}</CamZoomCtx.Provider>
      </View>
    </StageCtx.Provider>
    </CamZoomCtx.Provider>
  );
}

// .hx-halo: 360 pt soft white glow centred at 50%/40% of the clip box.
// late: the Intro's .late-halo (ambIn 1.4 s ease, delay 1.4 s).
export function Halo({ late = false }) {
  const id = useGid('h');
  const v = useAnim(1.4, { delay: 1.4, run: late });
  const R = 180 * Math.SQRT2; // circle, farthest-corner
  return (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', left: CLIP_W / 2 - 180, top: CLIP_H * 0.4 - 180, width: 360, height: 360, opacity: late ? kf(v, [[0, 0], [1, 1]], EASE.ease) : 1 }}>
      <Svg width={360} height={360}>
        <Defs>
          <RadialGradient id={id} gradientUnits="userSpaceOnUse" cx={180} cy={180} r={R} fx={180} fy={180}>
            <Stop offset="0" stopColor="#fff" stopOpacity="0.07" />
            <Stop offset="0.65" stopColor="#fff" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="360" height="360" fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
}

// .hx-floor: faint ellipse 22 pt under the clip. Put it inside <Float> (it floats).
export function Floor() {
  const id = useGid('f');
  return (
    <Svg pointerEvents="none" width={CLIP_W} height={12} style={{ position: 'absolute', left: 0, top: CLIP_H + 22 - 12 }}>
      <Defs>
        <RadialGradient id={id} gradientUnits="userSpaceOnUse" cx={60} cy={6} fx={60} fy={6} rx={60 * Math.SQRT2} ry={6 * Math.SQRT2}>
          <Stop offset="0" stopColor="#fff" stopOpacity="0.05" />
          <Stop offset="0.7" stopColor="#fff" stopOpacity="0" />
        </RadialGradient>
      </Defs>
      <Rect x="0" y="0" width={CLIP_W} height={12} fill={`url(#${id})`} />
    </Svg>
  );
}

// .hx-float: the clip box (inset 0 of the cam). idle:
//   'float' → .idle-float (hxFloat 6 s sine, delay 1.2 s, infinite: up 4 pt, +0.6°)
//   'no'    → .idle-no (hxNo .7 s sine, delay 1.1 s, once: little head-shake)
//   null    → still.
export function Float({ idle = null, children }) {
  const fl = useAnim(6, { delay: 1.2, loop: true, reduced: 0, run: idle === 'float' });
  const no = useAnim(0.7, { delay: 1.1, reduced: 0, run: idle === 'no' });
  let transform;
  if (idle === 'float') {
    transform = [
      { translateY: kf(fl, [[0, 0], [0.5, -4], [1, 0]], EASE.sine) },
      { rotate: kf(fl, [[0, 0], [0.5, 0.6], [1, 0]], EASE.sine, 'deg') },
    ];
  } else if (idle === 'no') {
    transform = [{ rotate: kf(no, [[0, 0], [0.2, -2.5], [0.45, 2], [0.7, -1], [1, 0]], EASE.sine, 'deg') }];
  }
  return <Animated.View style={[StyleSheet.absoluteFill, transform && { transform }]}>{children}</Animated.View>;
}

// The clip photo, 120×256 (.hx-clip img). source defaults to the front view.
// reveal: Intro's .rv (rvBody: brightness 0 → 1 over 2.2 s, delay .3 s, black
// until 25 %) — drawn as a black silhouette copy fading out on top.
export function ClipImage({ source = IMG.clip, reveal = false, style }) {
  const v = useAnim(2.2, { delay: 0.3, run: reveal });
  return (
    <View pointerEvents="none" style={[{ position: 'absolute', left: 0, top: 0, width: CLIP_W, height: CLIP_H }, style]}>
      <Image source={source} style={{ width: CLIP_W, height: CLIP_H }} {...STAGE_IMG} />
      {reveal ? (
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: kf(v, [[0, 1], [0.25, 1], [1, 0]], EASE.reveal) }]}>
          <Image source={source} style={{ width: CLIP_W, height: CLIP_H }} tintColor="#000000" {...STAGE_IMG} />
        </Animated.View>
      ) : null}
    </View>
  );
}

// One turntable strip (.tt > .tt-row): 1440×256 sheet in the 120×256 box.
// x: number or Animated value (pt; frame k of the sheet = -120 k).
export function Strip({ sheet = 0, x = 0, opacity = 1 }) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      <Animated.View style={{ position: 'absolute', left: 0, top: 0, width: CLIP_W * 12, height: CLIP_H, opacity, transform: [{ translateX: x }] }}>
        <Image source={SHEETS[sheet]} style={{ width: CLIP_W * 12, height: CLIP_H }} {...STAGE_IMG} />
      </Animated.View>
    </View>
  );
}

// .hx-led: 12 pt light on the clip (default 50 % / 78 % of the clip box).
//   mode 'blue' (.led-blue), 'blink' (hxBlink 1 s), 'press' (PowerOn's
//   hxPressB/hxPressR red-blue sequence, 7 s from 1.2 s), null = off.
//   dim: .hx-eBT's opacity .5.
function LedDot({ color }) {
  const id = useGid('l');
  return (
    <CamSvg width={12} height={12} style={StyleSheet.absoluteFill}>
      <Defs>
        <RadialGradient id={id} gradientUnits="userSpaceOnUse" cx={6} cy={6} fx={6} fy={6} r={6 * Math.SQRT2}>
          <Stop offset="0" stopColor="#fff" />
          <Stop offset="0.09" stopColor="#fff" />
          <Stop offset="0.26" stopColor={color} />
          <Stop offset="0.5" stopColor={color} stopOpacity="0.35" />
          <Stop offset="0.72" stopColor={color} stopOpacity="0" />
        </RadialGradient>
      </Defs>
      <Rect x="0" y="0" width="12" height="12" fill={`url(#${id})`} />
    </CamSvg>
  );
}
const PRESS_B = [[0, 0], [0.428, 0], [0.429, 1], [0.464, 1], [0.465, 0], [0.499, 0], [0.5, 1], [0.536, 1], [0.537, 0], [0.57, 0], [0.571, 1], [0.607, 1], [0.608, 0], [0.642, 0], [0.643, 1], [0.714, 1], [0.715, 0], [0.785, 0], [0.786, 1], [0.857, 1], [0.858, 0], [0.928, 0], [0.929, 1], [1, 1]];
const PRESS_R = [[0, 0], [0.428, 0], [0.429, 1], [0.464, 1], [0.465, 0], [0.499, 0], [0.5, 1], [0.536, 1], [0.537, 0], [0.57, 0], [0.571, 1], [0.607, 1], [0.608, 0], [1, 0]];
export function Led({ mode = 'blue', left = '50%', top = '78%', dim = false }) {
  const blink = useAnim(1, { loop: true, reduced: 0, run: mode === 'blink' });
  const press = useAnim(7, { delay: 1.2, loop: true, reduced: 0, run: mode === 'press' });
  const rm = useReducedMotion();
  if (!mode) return null;
  // Reduced motion: the board's .led-press rests on plain blue (no red).
  const still = rm === true;
  const blue = mode === 'blink' ? kf(blink, [[0, 1], [0.45, 0], [0.55, 0], [1, 1]], EASE.sine) : mode === 'press' && !still ? kf(press, PRESS_B) : 1;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left, top, width: 12, height: 12, marginLeft: -6, marginTop: -6, opacity: dim ? 0.5 : 1 }}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: blue }]}><LedDot color={C.blue} /></Animated.View>
      {mode === 'press' && !still ? <Animated.View style={[StyleSheet.absoluteFill, { opacity: kf(press, PRESS_R) }]}><LedDot color={C.red} /></Animated.View> : null}
    </View>
  );
}

// .hx-ring ×2: blue pills pulsing out (hxPulse 2.4 s from 1.2 s; 2nd from 2.4 s).
function Ring({ delay }) {
  const v = useAnim(2.4, { delay, loop: true, reduced: -1 });
  const rm = useReducedMotion();
  const style = rm
    ? { opacity: delay > 1.2 ? 0 : 0.35, transform: [{ scale: 1.15 }] }
    : { opacity: kf(v, [[0, 0], [0.15, 0.8], [1, 0]], EASE.pulse), transform: [{ scale: kf(v, [[0, 1], [1, 1.45]], EASE.pulse) }] };
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: CLIP_W * 0.095, right: CLIP_W * 0.095, top: CLIP_H * 0.06, bottom: CLIP_H * 0.06, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(90,169,255,0.35)' }, style]} />;
}
export function Rings() {
  return <><Ring delay={1.2} /><Ring delay={2.4} /></>;
}

// .hx-trace: the clip outline drawing itself (Linking: 'blue', Ready: 'green'
// + trGlow breathing). SVG dash → JS driver.
const AnimatedPath = Animated.createAnimatedComponent(Path);
export function Trace({ color = 'blue' }) {
  const green = color === 'green';
  const draw = useAnim(green ? 1.1 : 3.6, { delay: green ? 0.7 : 1, native: false });
  const glow = useAnim(2.4, { delay: 1.8, loop: true, reduced: 0, run: green });
  const col = green ? C.green : C.blue;
  const L = CLIP_OUTLINE_LEN;
  const off = kf(draw, [[0, L], [1, 0]], green ? EASE.cam : EASE.trace);
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, green && { opacity: kf(glow, [[0, 1], [0.5, 0.45], [1, 1]], EASE.inOut) }]}>
      <CamSvg width={CLIP_W} height={CLIP_H} pad={4}>
        {[[7, 0.12], [4, 0.25]].map(([sw, o], i) => (
          <AnimatedPath key={i} d={CLIP_OUTLINE_PATH} fill="none" stroke={col} strokeOpacity={o} strokeWidth={sw} strokeLinecap="round" strokeDasharray={[L, L]} strokeDashoffset={off} />
        ))}
        <AnimatedPath d={CLIP_OUTLINE_PATH} fill="none" stroke={col} strokeWidth={1.5} strokeDasharray={[L, L]} strokeDashoffset={off} />
      </CamSvg>
    </Animated.View>
  );
}

// .hx-spot: darkens the stage around (sx, sy) — transparent to 70 pt,
// rgba(5,7,11,.6) from 170 pt — with its own 24 %/76 % vertical mask.
// Fades in (.5 s, delay .7 s) or, with out, fades out (.sp-out .45 s).
// Pass it as HeroStage's `view`.
export function Spot({ sx = 198, sy = 155, out = false }) {
  const { width: w, height: h } = useStage();
  const id = useGid('p');
  const v = useAnim(out ? 0.45 : 0.5, { delay: out ? 0 : 0.7 });
  const op = out ? kf(v, [[0, 1], [1, 0]], EASE.ease) : kf(v, [[0, 0], [1, 1]], EASE.out);
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: op }]}>
      <MaskedView style={StyleSheet.absoluteFill} maskElement={<LinearGradient style={StyleSheet.absoluteFill} colors={['rgba(0,0,0,0)', '#000', '#000', 'rgba(0,0,0,0)']} locations={[0, 0.24, 0.76, 1]} />}>
        <Svg width={w} height={h}>
          <Defs>
            <RadialGradient id={id} gradientUnits="userSpaceOnUse" cx={sx} cy={sy} fx={sx} fy={sy} r={170}>
              <Stop offset={70 / 170} stopColor={C.bg} stopOpacity="0" />
              <Stop offset="1" stopColor={C.bg} stopOpacity="0.6" />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width={w} height={h} fill={`url(#${id})`} />
        </Svg>
      </MaskedView>
    </Animated.View>
  );
}

// .hx-call: dot + line + two-line label, vertically centred on (x, y) in stage
// coords. side 'r' (label to the right) or 'l' (.hx-call.l, mirrored).
// Built-in delays (dot .85 s, line .9 s, label 1.05 s) + `delay` (e.g. Choose's
// .late 2.2 s wrapper → wrap in <Rise delay={2.2}> instead, as the board does).
export function Callout({ x, y, len = 32, side = 'r', title, sub, delay = 0 }) {
  const { width: sw } = useStage();
  const d = useAnim(0.3, { delay: 0.85 + delay });
  const l = useAnim(0.35, { delay: 0.9 + delay });
  const b = useAnim(0.35, { delay: 1.05 + delay });
  const left = side === 'l';
  const lineX = kf(l, [[0, 0], [1, 1]], EASE.out);
  const bo = kf(b, [[0, 0], [1, 1]], EASE.out);
  return (
    <View pointerEvents="none" style={[{ position: 'absolute', top: y - 16.5, height: 33, flexDirection: left ? 'row-reverse' : 'row', alignItems: 'center', gap: 8, zIndex: 2 }, left ? { right: sw - x } : { left: x }]}>
      <Animated.View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center', marginHorizontal: -3, opacity: kf(d, [[0, 0], [1, 1]], EASE.out) }}>
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#fff' }} />
      </Animated.View>
      <Animated.View style={{ width: len, height: 1, transform: [{ translateX: lineX.interpolate({ inputRange: [0, 1], outputRange: [left ? len / 2 : -len / 2, 0] }) }, { scaleX: lineX }] }}>
        <LinearGradient style={StyleSheet.absoluteFill} start={{ x: left ? 1 : 0, y: 0 }} end={{ x: left ? 0 : 1, y: 0 }} colors={['rgba(255,255,255,0.7)', 'rgba(255,255,255,0.2)']} />
      </Animated.View>
      <Animated.View style={{ gap: 1, alignItems: left ? 'flex-end' : 'flex-start', opacity: bo, transform: [{ translateX: bo.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) }] }}>
        <Text style={T.callTitle} numberOfLines={1}>{title}</Text>
        {sub ? <Text style={T.callSub} numberOfLines={1}>{sub}</Text> : null}
      </Animated.View>
    </View>
  );
}
