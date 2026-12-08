import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import MaskedView from '@react-native-masked-view/masked-view';
import { LinearGradient } from 'expo-linear-gradient';
import { Line, Path } from 'react-native-svg';

// ── Coach Home / Student detail: the first-open motion (boards DC-Motion-Home,
// DC-Motion-Student). Played once, when the data first shows; the last frame
// is the screen as it rests. Nothing loops, nothing re-renders a screen per
// frame: every moving piece owns its own Animated value.

export const EASE_OUT = Easing.bezier(0.2, 0.8, 0.2, 1);
export const EASE_ARC = Easing.bezier(0.3, 0.7, 0.2, 1);
export const EASE_CSS_OUT = Easing.bezier(0, 0, 0.58, 1);

// Reduce Motion, read once for the app and kept current.
let reduceMotion = false;
AccessibilityInfo.isReduceMotionEnabled?.()
  .then((v) => { reduceMotion = !!v; })
  .catch(() => {});
AccessibilityInfo.addEventListener?.('reduceMotionChanged', (v) => { reduceMotion = !!v; });

// The intro of a screen: decided once per mount, the first render `ready` is
// true. null = no motion (Reduce Motion on) — everything rests at once.
export function useIntroOnce(ready) {
  const ref = useRef(undefined);
  if (ref.current === undefined && ready) ref.current = reduceMotion ? null : { t0: Date.now() };
  return ref.current || null;
}

// 0 → 1 on the intro's timeline (delay/duration in ms from its start). A piece
// that mounts after its slot (a regroup, a resort) rests at 1 straight away.
export function useIntroValue(intro, delay, duration, easing = EASE_OUT, native = true) {
  const pending = (it) => !!it && Date.now() - it.t0 < delay + duration;
  const ref = useRef(null);
  const seen = useRef(intro);
  if (ref.current === null) ref.current = new Animated.Value(pending(intro) ? 0 : 1);
  if (seen.current !== intro) {
    // The intro arrived after this piece mounted: start it from its first frame.
    seen.current = intro;
    ref.current.setValue(pending(intro) ? 0 : 1);
  }
  useEffect(() => {
    const v = ref.current;
    if (!pending(intro)) { v.setValue(1); return undefined; }
    const anim = Animated.timing(v, {
      toValue: 1,
      duration,
      delay: Math.max(0, intro.t0 + delay - Date.now()),
      easing,
      useNativeDriver: native,
    });
    anim.start();
    return () => anim.stop();
  }, [intro]); // eslint-disable-line react-hooks/exhaustive-deps
  return ref.current;
}

// ── Rolling figures (odometer) ───────────────────────────────────────────────

// The glyphs one digit rolls through. The lead digit of a longer number comes
// in from blank in 3 steps; the others make a turn in 6; a lone digit counts up.
function reel(ch, pos, len) {
  const d = Number(ch);
  if (len === 1) return Array.from({ length: d + 1 }, (_, j) => String(j));
  if (pos === 0) return [' ', String(Math.max(1, Math.round((d * 1) / 3))), String(Math.max(1, Math.round((d * 2) / 3))), ch];
  return Array.from({ length: 7 }, (_, j) => String(Math.round(((10 + d) * j) / 6) % 10));
}

const FADE = ['rgba(0,0,0,0)', '#000', '#000', 'rgba(0,0,0,0)'];
const FADE_AT = [0, 0.14, 0.86, 1];

function RollDigit({ ch, glyphs, lh, textStyle, textProps, intro, delay, duration }) {
  const v = useIntroValue(intro, delay, duration, EASE_OUT, true);
  const steps = glyphs.length - 1;
  const ty = v.interpolate({ inputRange: [0, 1], outputRange: [0, -steps * lh] });
  return (
    <MaskedView
      style={{ height: lh }}
      maskElement={<LinearGradient colors={FADE} locations={FADE_AT} style={StyleSheet.absoluteFill} />}
    >
      {/* The final digit sizes the cell, as the resting figure would. */}
      <Text style={[textStyle, { opacity: 0 }]} {...textProps}>{ch}</Text>
      <Animated.View style={[rs.reel, { transform: [{ translateY: ty }] }]}>
        {glyphs.map((g, j) => (
          <Text key={j} style={[textStyle, { height: lh }]} {...textProps}>{g}</Text>
        ))}
      </Animated.View>
    </MaskedView>
  );
}

// A figure whose digits roll into place, then the plain Text it rests as.
// timing(pos) → { delay, duration } in ms on the intro's timeline.
export function RollNumber({ value, style, lineHeight, intro, timing, textProps }) {
  const str = String(value ?? '');
  const numeric = /^\d+$/.test(str) && str !== '0';
  const last = numeric ? timing(str.length - 1) : { delay: 0, duration: 0 };
  const end = last.delay + last.duration;
  const [done, setDone] = useState(() => !(numeric && intro && Date.now() - intro.t0 < end));
  useEffect(() => {
    if (done) return undefined;
    const t = setTimeout(() => setDone(true), Math.max(0, intro.t0 + end - Date.now()) + 30);
    return () => clearTimeout(t);
  }, [done]); // eslint-disable-line react-hooks/exhaustive-deps

  if (done || !numeric) return <Text style={style} {...textProps}>{str}</Text>;

  // The row takes the Text's outer margins; the cells take its line.
  const flat = StyleSheet.flatten(style) || {};
  const { margin, marginVertical, marginTop, marginBottom, marginHorizontal, marginLeft, marginRight, ...text } = flat;
  const box = { margin, marginVertical, marginTop, marginBottom, marginHorizontal, marginLeft, marginRight };
  const textStyle = { ...text, lineHeight };
  return (
    <View style={[rs.row, box]}>
      {str.split('').map((ch, i) => {
        const t = timing(i);
        return (
          <RollDigit
            key={i}
            ch={ch}
            glyphs={reel(ch, i, str.length)}
            lh={lineHeight}
            textStyle={textStyle}
            textProps={textProps}
            intro={intro}
            delay={t.delay}
            duration={t.duration}
          />
        );
      })}
    </View>
  );
}

// A bar that fills from the left (scaleX from its left edge, native driver).
export function IntroBarFill({ style, intro, delay, duration = 600 }) {
  const v = useIntroValue(intro, delay, duration, EASE_OUT, true);
  // Never a 0 scale (a singular transform on iOS).
  const sx = v.interpolate({ inputRange: [0, 1], outputRange: [0.001, 1] });
  return <Animated.View style={[style, { transformOrigin: 'left', transform: [{ scaleX: sx }] }]} />;
}

// ── SVG pieces (JS driver: SVG props can't run on the native driver) ────────

export const AnimatedPath = Animated.createAnimatedComponent(Path);
export const AnimatedLine = Animated.createAnimatedComponent(Line);

// A stroke drawn along its length: give the path strokeDasharray
// [length, length + 20] and this as strokeDashoffset. It starts past the dash
// (+12, so the round cap doesn't show as a dot) and ends at 0 — the resting stroke.
export function useDrawOffset(intro, delay, duration, length) {
  const v = useIntroValue(intro, delay, duration, EASE_ARC, false);
  return v.interpolate({ inputRange: [0, 1], outputRange: [length + 12, 0] });
}

// A vertical bar rising from its base (y1) to y2, as a scaleY from the bottom.
export function IntroRiseLine({ intro, delay, duration = 500, y1, y2, opacity = 1, ...rest }) {
  const v = useIntroValue(intro, delay, duration, EASE_OUT, false);
  const top = v.interpolate({ inputRange: [0, 1], outputRange: [y1, y2] });
  // Hidden while it has no length (its round cap would show as a dot).
  const op = v.interpolate({ inputRange: [0, 0.08, 1], outputRange: [0, opacity, opacity] });
  return <AnimatedLine {...rest} y1={y1} y2={top} opacity={op} />;
}

// Fades an SVG element's opacity in (0 → `to`).
export function useIntroOpacity(intro, delay, duration, to = 1) {
  const v = useIntroValue(intro, delay, duration, EASE_CSS_OUT, false);
  return v.interpolate({ inputRange: [0, 1], outputRange: [0, to] });
}

const rs = StyleSheet.create({
  row: { flexDirection: 'row' },
  reel: { position: 'absolute', left: 0, right: 0, top: 0, alignItems: 'center' },
});
