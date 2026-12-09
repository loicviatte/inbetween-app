// ─── Student motion helpers (Train dome + Stats first open) ──────────────────
// Small, dependency-free pieces shared by HomeScreen and ProfileDashboard:
//  - reduceMotion(): the system setting, cached (no hook, no re-render)
//  - ramp()/pop(): an Animated "clock" (ms) mapped through a CSS easing. The
//    easing is sampled into the input/output ranges, so the same interpolation
//    works on the native driver (which cannot run an easing function itself).
//  - RollingNumber: a Text whose digits roll like an odometer from one value to
//    another (the boards' .h-t/.h-u and .s-t/.s-u strips). At rest it IS the
//    plain Text; the rolling strips only overlay it while they run.
import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Text, View } from 'react-native';

let reduced = false;
AccessibilityInfo.isReduceMotionEnabled().then((v) => { reduced = !!v; }).catch(() => {});
AccessibilityInfo.addEventListener?.('reduceMotionChanged', (v) => { reduced = !!v; });
export const reduceMotion = () => reduced;

// The boards' curves.
export const EASE = Easing.bezier(0.2, 0.8, 0.2, 1);      // cubic-bezier(.2,.8,.2,1)
export const EASE_OUT = Easing.bezier(0, 0, 0.58, 1);     // CSS ease-out
export const EASE_LINE = Easing.bezier(0.45, 0, 0.3, 1);  // the trend line's draw

// clock (ms) → from..to between t0 and t0+dur, eased, clamped outside.
// Never an exact 0: a scale of 0 is a singular transform on iOS.
const nz = (v) => (v === 0 ? 0.001 : v);

export function ramp(clock, t0, dur, from = 0, to = 1, easing = EASE, steps = 12) {
  const inputRange = [];
  const outputRange = [];
  for (let i = 0; i <= steps; i++) {
    inputRange.push(t0 + (dur * i) / steps);
    outputRange.push(nz(from + (to - from) * easing(i / steps)));
  }
  return clock.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
}

// clock (ms) → 0, up to `peak` after `up` ms, back to 1 after `down` ms more
// (each leg ease-out), times `base`.
export function pop(clock, t0, up, down, peak, base = 1) {
  const inputRange = [];
  const outputRange = [];
  const N = 6;
  for (let i = 0; i <= N; i++) {
    inputRange.push(t0 + (up * i) / N);
    outputRange.push(nz(base * peak * EASE_OUT(i / N)));
  }
  for (let i = 1; i <= N; i++) {
    inputRange.push(t0 + up + (down * i) / N);
    outputRange.push(base * (peak + (1 - peak) * EASE_OUT(i / N)));
  }
  return clock.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
}

// Where along [0,1] of time an eased curve reaches `f` of its travel.
export function invEase(easing, f) {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (easing(mid) < f) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

// One strip per digit place, left to right: the digits it passes through on the
// way from `from` to `to` (sampled, like the boards: 71→86 rolls 1 4 9 2 7 6).
function buildStrips(from, to, samples) {
  const n = String(to).length;
  const N = Math.max(2, Math.min(samples, to - from + 1));
  const vals = [];
  for (let j = 0; j < N; j++) vals.push(Math.round(from + ((to - from) * j) / (N - 1)));
  const strips = [];
  for (let p = 0; p < n; p++) {
    const place = 10 ** (n - 1 - p);
    const seq = [];
    vals.forEach((v) => {
      const d = place === 1 || v >= place ? String(Math.floor(v / place) % 10) : ' ';
      if (seq[seq.length - 1] !== d) seq.push(d);
    });
    strips.push(seq);
  }
  return strips;
}

const RESET = { margin: 0, marginTop: 0, marginBottom: 0, marginVertical: 0, marginLeft: 0, marginRight: 0, marginHorizontal: 0 };

// timing: { units: [delayMs, durMs], others: [delayMs, durMs], samples }
// introFrom: roll from this value on mount (the figure stays hidden until the
// strips are laid out, so the final value never shows first).
// roll(from, to, timing): call it from a useLayoutEffect, so the new value is
// never painted before the strips cover it.
export const RollingNumber = forwardRef(function RollingNumber({ value, style, introFrom = null, timing: introTiming, ...textProps }, ref) {
  const [box, setBox] = useState(null);
  const [run, setRun] = useState(null);     // { to, strips, vals, timing }
  const runRef = useRef(null);
  runRef.current = run;
  const valueRef = useRef(value);
  valueRef.current = value;
  const pendingRef = useRef(undefined);
  if (pendingRef.current === undefined) {
    pendingRef.current = introFrom != null && !reduced && value > introFrom && introTiming
      ? { from: introFrom, timing: introTiming } : null;
  }
  const [waiting, setWaiting] = useState(() => !!pendingRef.current);
  const boxRef = useRef(null);

  const begin = (from, to, timing) => {
    const strips = buildStrips(from, to, timing.samples || 6);
    setRun({ to, strips, timing, vals: strips.map(() => new Animated.Value(0)) });
  };

  useImperativeHandle(ref, () => ({
    roll(from, to, timing) {
      if (reduced || !(to > from) || from < 0) return;
      // A second roll while one runs starts from where the first was heading.
      const f = runRef.current ? Math.min(runRef.current.to, to - 1) : from;
      if (!boxRef.current) { pendingRef.current = { from: f, timing }; setWaiting(true); return; }
      begin(f, to, timing);
    },
  }), []);

  // Run the strips; the plain Text comes back when they land.
  useEffect(() => {
    if (!run || !box) return undefined;
    const h = box.h;
    const anims = run.strips.map((seq, p) => {
      if (seq.length < 2) return null;
      const units = p === run.strips.length - 1;
      const [delay, duration] = units ? run.timing.units : run.timing.others;
      return Animated.timing(run.vals[p], { toValue: -(seq.length - 1) * h, delay, duration, easing: EASE, useNativeDriver: true });
    }).filter(Boolean);
    const a = Animated.parallel(anims);
    a.start(({ finished }) => { if (finished) setRun(null); });
    return () => a.stop();
  }, [run, box]);

  // The figure changed under a running roll (a picked week, a refresh): drop it.
  useEffect(() => {
    setRun((r) => (r && r.to !== valueRef.current ? null : r));
  }, [value]);

  const onLayout = (e) => {
    const { x, y, width, height } = e.nativeEvent.layout;
    const b = boxRef.current;
    if (b && b.x === x && b.y === y && b.w === width && b.h === height) return;
    boxRef.current = { x, y, w: width, h: height };
    setBox(boxRef.current);
    if (pendingRef.current) {
      const { from, timing } = pendingRef.current;
      pendingRef.current = null;
      setWaiting(false);
      if (valueRef.current > from) begin(from, valueRef.current, timing);
    }
  };

  const final = String(value);
  const live = run && box && run.to === value;
  return (
    <>
      <Text {...textProps} style={[style, live || waiting ? { color: 'transparent' } : null]} onLayout={onLayout}>{value}</Text>
      {live ? (
        <View
          pointerEvents="none"
          style={{ position: 'absolute', left: box.x, top: box.y, width: box.w + 14, height: box.h, overflow: 'hidden', flexDirection: 'row' }}
        >
          {run.strips.map((seq, p) => (
            <View key={p} style={{ height: box.h }}>
              {/* sizes the column exactly like the final glyph in the real Text */}
              <Text style={[style, RESET, { height: box.h, opacity: 0 }]} allowFontScaling={false} numberOfLines={1}>{final[p] ?? ' '}</Text>
              <Animated.View style={{ position: 'absolute', left: 0, top: 0, transform: [{ translateY: run.vals[p] }] }}>
                {seq.map((d, j) => (
                  <Text key={j} style={[style, RESET, { height: box.h }]} allowFontScaling={false} numberOfLines={1}>{d}</Text>
                ))}
              </Animated.View>
            </View>
          ))}
        </View>
      ) : null}
    </>
  );
});
