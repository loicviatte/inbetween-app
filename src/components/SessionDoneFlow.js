// The end of a focus session, in two steps:
//  1. The moment (artboards DF-Done-Moment / DF-Done-Moment-Anim): the arc of
//     readiness fills to where it was, its light beats like a drum roll, then
//     bursts — flash, ring, sparks — as it climbs to the new readiness; the
//     figure rolls from the old percent to the new one, then the label, the
//     "up from" pill, the practice card and Continue come in.
//  2. How it went (DX-Session-Done): the minutes, drilled / ready, Okay · Good
//     · Great, a word for the coach, Done (saves) or Train once more.
// Shown in a Modal over the focus screen. Saving is the caller's (onSave).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, TextInput, Modal, Animated, Easing, StyleSheet, TouchableOpacity, ScrollView,
  useWindowDimensions, KeyboardAvoidingView, Platform, AccessibilityInfo,
} from 'react-native';
import Svg, { Path, Defs, LinearGradient as SvgLinear, RadialGradient, Stop, Rect } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { DomeBackground, DomeCard, Glass, GoldButton, useDomeTop, useKeyboardShown, CoupleTone } from './dome';
import PairAvatars from './couple/session/PairAvatars';
import { Dome, DomeType } from '../theme/dome';
import { Fonts } from '../theme';
import { BonusPill } from './morefocus/BonusBits';

const AnimatedPath = Animated.createAnimatedComponent(Path);

// ─── The arc (design: M16 150 A250 250 0 0 1 374 150 in a 390 frame) ─────────
const R = 250;
const HALF = 179;
const A0 = Math.asin(HALF / R);
const ARC_LEN = R * 2 * A0;
const CY = 150 + Math.sqrt(R * R - HALF * HALF); // the circle's centre, below
// More focus points (DX-More-Done): the bonus stroke, above the readiness arc.
const RB = 264;
const BONUS_LEN = RB * 2 * Math.asin(HALF / RB);

// A point on the arc at fraction f (0 = left end), in design units.
function arcPoint(f) {
  const phi = -A0 + 2 * A0 * f;
  return { x: 195 + R * Math.sin(phi), y: CY - R * Math.cos(phi) };
}

// The 12 sparks of the burst (design offsets, px).
const SPARKS = [
  [-42, -19, 3], [-34, -76, 4], [-16, -74, 5], [35, -60, 3], [41, -46, 4], [55, -6, 5],
  [48, 5, 3], [57, 63, 4], [39, 68, 5], [-15, 69, 3], [-26, 58, 4], [-52, 23, 5],
];

// ms of the 10 s design loop (1% = 100 ms).
const T = (pct) => pct * 100;

function useMoment() {
  const v = useMemo(() => ({
    head: new Animated.Value(0),
    track: new Animated.Value(0),
    fill: new Animated.Value(0), // JS: drives the SVG dash
    dotF: new Animated.Value(0), // native twin of `fill`, for the light
    dotO: new Animated.Value(0),
    beat: new Animated.Value(1),
    glow: new Animated.Value(0),
    glowS: new Animated.Value(0.8),
    newSeg: new Animated.Value(0),
    dim: new Animated.Value(0),
    flash: new Animated.Value(0),
    ring: new Animated.Value(0),
    sparks: new Animated.Value(0),
    num: new Animated.Value(0),
    numS: new Animated.Value(0.84),
    shake: new Animated.Value(0),
    roll: new Animated.Value(0),
    lab: new Animated.Value(0),
    pill: new Animated.Value(0),
    card: new Animated.Value(0),
    mark: new Animated.Value(0),
    btn: new Animated.Value(0),
  }), []);
  return v;
}

// One reel of the rolling figure: a column of digits slid up to the last.
function Reel({ digits, roll, size }) {
  const h = size;
  const steps = digits.length - 1;
  const translateY = roll.interpolate({ inputRange: [0, 1], outputRange: [0, -steps * h] });
  return (
    <View style={{ height: h, overflow: 'hidden' }}>
      <Animated.View style={{ transform: [{ translateY }] }}>
        {digits.map((d, i) => (
          <Text key={i} style={[st.bigNum, { fontSize: size, lineHeight: h * 1.2, height: h, marginTop: i === 0 ? -h * 0.055 : 0 }]} allowFontScaling={false}>{d}</Text>
        ))}
      </Animated.View>
    </View>
  );
}

function rollDigits(from, to) {
  const a = String(Math.max(0, Math.round(from)));
  const b = String(Math.max(0, Math.round(to)));
  const n = Math.max(a.length, b.length);
  const A = a.padStart(n, ' ');
  const B = b.padStart(n, ' ');
  return [...B].map((d, i) => {
    const o = A[i];
    if (o === d) return [d];
    if (i === n - 1) {
      // The ones pass through a few figures on the way (design: 1,4,9,2,7,5,6).
      const mid = [4, 9, 2, 7, 5].map((k) => String((Number(d) + k) % 10));
      return [o === ' ' ? '0' : o, ...mid, d];
    }
    return [o === ' ' ? '' : o, d];
  });
}

// ─── Step 1: the moment ──────────────────────────────────────────────────────
// pair (couple session with the partner, DP-Couple-Done): { me, partner, partnerFirst }.
// bonus (More focus points, DX-More-Done): { from, to } — the share of the
// bonus drills done before / after this session. The figure stays at 100+%,
// the white bonus stroke advances instead of the gold arc.
function DoneMoment({ visible, focusName, before, after, done, target, onContinue, pair, bonus = null }) {
  const { width: W } = useWindowDimensions();
  const k = W / 390;
  const top = useDomeTop();
  const [reduce, setReduce] = useState(false);
  useEffect(() => { AccessibilityInfo.isReduceMotionEnabled().then(setReduce).catch(() => {}); }, []);
  const v = useMoment();
  const fromF = bonus ? Math.max(0, Math.min(1, bonus.from || 0)) : Math.max(0, Math.min(1, before / 100));
  const toF = bonus ? Math.max(fromF, Math.min(1, bonus.to || 0)) : Math.max(fromF, Math.min(1, after / 100));
  const gained = Math.max(0, Math.round(after) - Math.round(before));
  const dashOffset = v.fill.interpolate({ inputRange: [0, 1], outputRange: [bonus ? BONUS_LEN : ARC_LEN, 0] });

  useEffect(() => {
    if (!visible) return undefined;
    Object.values(v).forEach((a) => a.stopAnimation());
    const set = (a, x) => a.setValue(x);
    set(v.head, 0); set(v.track, 0); set(v.fill, 0); set(v.dotF, 0); set(v.dotO, 0); set(v.beat, 1);
    set(v.glow, 0); set(v.glowS, 0.8); set(v.newSeg, 0); set(v.dim, 0); set(v.flash, 0); set(v.ring, 0);
    set(v.sparks, 0); set(v.num, 0); set(v.numS, 0.84); set(v.shake, 0); set(v.roll, 0);
    set(v.lab, 0); set(v.pill, 0); set(v.card, 0); set(v.mark, 0); set(v.btn, 0);

    if (reduce) {
      [v.head, v.track, v.dotO, v.newSeg, v.num, v.numS, v.roll, v.lab, v.pill, v.card, v.mark, v.btn].forEach((a) => a.setValue(1));
      v.fill.setValue(toF); v.dotF.setValue(toF); v.dotO.setValue(0);
      return undefined;
    }

    const N = true; // native driver
    const tm = (a, to, start, end, easing = Easing.out(Easing.cubic), native = N) =>
      Animated.timing(a, { toValue: to, delay: T(start), duration: T(end - start), easing, useNativeDriver: native });
    const ease = Easing.bezier(0.2, 0.7, 0.2, 1);
    const spring = Easing.bezier(0.3, 1.5, 0.5, 1);
    const pop = Easing.bezier(0.3, 1.6, 0.5, 1);
    const seq = (a, steps) => Animated.sequence(steps.map(([to, ms, easing]) => Animated.timing(a, { toValue: to, duration: ms, easing: easing || Easing.inOut(Easing.quad), useNativeDriver: N })));

    // The drum roll: beats at 19, 24, 28, 30.8 %, the big one at 33 %.
    const beats = seq(v.beat, [
      [1, T(17.5)], [2.3, T(1.5)], [1, T(2.8)], [2.3, T(2.2)], [1, T(2.4)], [2.3, T(1.6)], [1, T(2)], [2.3, T(0.8)], [1, T(1)], [2.6, T(1.2)], [1, T(6)],
    ]);
    const glowO = seq(v.glow, [[0, T(5)], [0.45, T(11)], [0.95, T(3)], [0.45, T(3)], [1, T(2)], [0.5, T(2.5)], [1, T(1.5)], [0.6, T(2)], [1, T(0.8)], [1, T(2.7)], [1, T(12.5)]]);
    const glowS = seq(v.glowS, [[0.8, T(5)], [0.9, T(11)], [1, T(3)], [0.9, T(3)], [1.04, T(2)], [0.92, T(2.5)], [1.08, T(1.5)], [0.95, T(2)], [1.1, T(0.8)], [1.75, T(2.7)], [1, T(12.5)]]);
    const shake = seq(v.shake, [[0, T(27.5)], [-2, T(1.1)], [2, T(1)], [-3, T(0.8)], [3, T(0.8)], [-2, T(0.8)], [0, T(0.5)]]);
    const numO = seq(v.num, [[0, T(9)], [0.42, T(7)], [0.5, T(11.5)], [0.55, T(1.1)], [0.6, T(3.4)], [1, T(2.2)]]);
    const numS = seq(v.numS, [[0.84, T(9)], [0.9, T(7)], [0.9, T(16)], [1.26, T(2.2), spring], [0.97, T(4.3)], [1, T(3)]]);

    const haptic = [];
    const at = (pct, fn) => haptic.push(setTimeout(() => { fn().catch(() => {}); }, T(pct)));
    [19, 24, 28, 30.8].forEach((p) => at(p, () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)));
    at(33, () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
    at(43, () => Haptics.selectionAsync());

    const run = Animated.parallel([
      tm(v.head, 1, 0, 5),
      tm(v.track, 1, 3, 9),
      // The old readiness draws in, holds through the roll, then climbs.
      Animated.sequence([
        Animated.timing(v.fill, { toValue: fromF, delay: T(5), duration: T(11), easing: ease, useNativeDriver: false }),
        Animated.timing(v.fill, { toValue: toF, delay: T(16), duration: T(5), easing: ease, useNativeDriver: false }),
      ]),
      Animated.sequence([
        Animated.timing(v.dotF, { toValue: fromF, delay: T(5), duration: T(11), easing: ease, useNativeDriver: N }),
        Animated.timing(v.dotF, { toValue: toF, delay: T(16), duration: T(4.5), easing: ease, useNativeDriver: N }),
      ]),
      seq(v.dotO, [[0, T(5)], [1, T(1.2)], [1, T(35.8)], [0, T(7)]]),
      beats,
      glowO, glowS,
      tm(v.newSeg, 1, 32.5, 36.5),
      seq(v.dim, [[0, T(16)], [0.5, T(14)], [0.58, T(2.4)], [0, T(1.6)]]),
      seq(v.flash, [[0, T(32.2)], [0.75, T(1)], [0, T(7.8)]]),
      tm(v.ring, 1, 32.4, 41.5, Easing.out(Easing.quad)),
      tm(v.sparks, 1, 32.6, 44.4, Easing.bezier(0.1, 0.7, 0.2, 1)),
      numO, numS, shake,
      tm(v.roll, 1, 32, 37.2, Easing.bezier(0.15, 0.8, 0.25, 1)),
      tm(v.lab, 1, 37.5, 41.5),
      tm(v.pill, 1, 40.5, 45, pop),
      tm(v.card, 1, 45, 51.5, Easing.bezier(0.2, 0.8, 0.2, 1)),
      tm(v.mark, 1, 51.5, 56.5, Easing.bezier(0.2, 0.8, 0.2, 1)),
      tm(v.btn, 1, 57, 63, Easing.bezier(0.2, 0.8, 0.2, 1)),
    ]);
    run.start();
    return () => { run.stop(); haptic.forEach(clearTimeout); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, reduce, fromF, toF]);

  // The light rides the arc: its position is sampled along the curve.
  const samples = 24;
  const inputRange = Array.from({ length: samples + 1 }, (_, i) => i / samples);
  const dotX = v.dotF.interpolate({ inputRange, outputRange: inputRange.map((f) => arcPoint(f).x * k) });
  const dotY = v.dotF.interpolate({ inputRange, outputRange: inputRange.map((f) => arcPoint(f).y * k) });
  const end = arcPoint(toF);
  const newLen = ARC_LEN * Math.max(0.02, toF - Math.max(0, fromF - 0.04));
  const newStart = ARC_LEN * Math.max(0, fromF - 0.04);
  const headLen = ARC_LEN * 0.075;

  const digits = bonus ? [['1'], ['0'], ['0']] : rollDigits(before, after);
  const NUM = (bonus ? 88 : 104) * k;
  const stageH = 330 * k; // the design's stage grows to its 330 max on a 390×844
  const d = `M 16 150 A ${R} ${R} 0 0 1 374 150`;
  const dB = `M 16 128 A ${RB} ${RB} 0 0 1 374 128`;
  const tip = arcPoint(0.96).x;

  return (
    <View style={{ flex: 1, paddingTop: top, paddingBottom: 44 }}>
      <View style={{ flex: 1 }}>
        <View style={{ height: 16 }} />
        <Animated.View style={[st.head, { opacity: v.head, transform: [{ translateY: v.head.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }]}>
          <Text style={st.headEyebrow} numberOfLines={1}>{pair ? `Session done · with ${pair.partnerFirst}` : 'Session done'}</Text>
          <Text style={st.headTitle} numberOfLines={2}>{focusName}</Text>
        </Animated.View>

        {/* The stage: arc, light, burst, figure */}
        <View style={{ height: stageH, marginTop: 6, width: W }} accessible accessibilityRole="image"
          accessibilityLabel={bonus
            ? `100 plus percent ready for your next private. Bonus ${Math.min(done, target)} of ${target} done`
            : `Readiness for your next private lesson went from ${Math.round(before)} to ${Math.round(after)} percent`}>
          {/* The soft gold light behind */}
          <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top: -20 * k, width: W, height: 330 * k, opacity: v.glow, transform: [{ scale: v.glowS }] }}>
            <Svg width="100%" height="100%">
              <Defs>
                <RadialGradient id="mmR" cx="50%" cy="46%" r="44%">
                  <Stop offset="0" stopColor="#f0c24a" stopOpacity="0.22" />
                  <Stop offset="1" stopColor="#f0c24a" stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Rect x="0" y="0" width="100%" height="100%" fill="url(#mmR)" />
            </Svg>
          </Animated.View>

          {/* Defs shared by the arc layers */}
          {(() => {
            const box = { position: 'absolute', left: 0, top: 0, width: W, height: 210 * k };
            const defs = (
              <Defs>
                <SvgLinear id="mmT" gradientUnits="userSpaceOnUse" x1="16" y1="0" x2="374" y2="0">
                  <Stop offset="0" stopColor="#ffffff" stopOpacity="0" />
                  <Stop offset="0.16" stopColor="#ffffff" stopOpacity="0.34" />
                  <Stop offset="0.84" stopColor="#ffffff" stopOpacity="0.34" />
                  <Stop offset="1" stopColor="#ffffff" stopOpacity="0" />
                </SvgLinear>
                <SvgLinear id="mmO" gradientUnits="userSpaceOnUse" x1="16" y1="0" x2="374" y2="0">
                  <Stop offset="0" stopColor="#e8b530" stopOpacity="0" />
                  <Stop offset="0.3" stopColor="#f0c24a" stopOpacity="0.55" />
                  <Stop offset="1" stopColor="#f0c24a" stopOpacity="0.8" />
                </SvgLinear>
                <SvgLinear id="mmN" gradientUnits="userSpaceOnUse" x1={bonus ? tip : arcPoint(Math.max(0, fromF - 0.04)).x} y1="0" x2={bonus ? 374 : end.x} y2="0">
                  <Stop offset="0" stopColor="#f0c24a" stopOpacity="0" />
                  <Stop offset="0.55" stopColor="#f6d273" stopOpacity="0.85" />
                  <Stop offset="1" stopColor="#fbe9b8" stopOpacity="1" />
                </SvgLinear>
              </Defs>
            );
            return (
              <>
                {/* The track (fades in, native opacity) */}
                <Animated.View pointerEvents="none" style={[box, { opacity: v.track }]}>
                  <Svg width={W} height={210 * k} viewBox="0 0 390 210" style={{ overflow: 'visible' }}>
                    {defs}
                    <Path d={d} fill="none" stroke="url(#mmT)" strokeWidth={1} />
                  </Svg>
                </Animated.View>
                {bonus ? (
                  // The base is done: its arc keeps a gold tip; the white bonus
                  // stroke above it advances (its dash animated on JS).
                  <View pointerEvents="none" style={box}>
                    <Svg width={W} height={210 * k} viewBox="0 0 390 210" style={{ overflow: 'visible' }}>
                      {defs}
                      <Path d={d} fill="none" stroke="url(#mmN)" strokeWidth={4} strokeLinecap="round" />
                      <Path d={dB} fill="none" stroke="rgba(255,255,255,0.5)" strokeWidth={1.2} />
                      <AnimatedPath d={dB} fill="none" stroke="#ffffff" strokeWidth={2.6} strokeLinecap="round" strokeDasharray={[BONUS_LEN, BONUS_LEN]} strokeDashoffset={dashOffset} opacity={v.fill.interpolate({ inputRange: [0, 0.005, 1], outputRange: [0, 1, 1] })} />
                    </Svg>
                  </View>
                ) : null}
                {/* The readiness fill (its dash animated on JS, no re-render) */}
                {bonus ? null : (
                <View pointerEvents="none" style={box}>
                  <Svg width={W} height={210 * k} viewBox="0 0 390 210" style={{ overflow: 'visible' }}>
                    {defs}
                    <AnimatedPath d={d} fill="none" stroke="url(#mmO)" strokeWidth={2.2} strokeLinecap="round" strokeDasharray={[ARC_LEN, ARC_LEN]} strokeDashoffset={dashOffset} />
                  </Svg>
                </View>
                )}
                {/* The gain, brighter, once it lands */}
                {bonus ? null : (
                <Animated.View pointerEvents="none" style={[box, { opacity: v.newSeg }]}>
                  <Svg width={W} height={210 * k} viewBox="0 0 390 210" style={{ overflow: 'visible' }}>
                    {defs}
                    <Path d={d} fill="none" stroke="url(#mmN)" strokeWidth={9} strokeOpacity={0.3} strokeDasharray={[newLen, ARC_LEN * 2]} strokeDashoffset={-newStart} />
                    <Path d={d} fill="none" stroke="url(#mmN)" strokeWidth={3} strokeDasharray={[newLen, ARC_LEN * 2]} strokeDashoffset={-newStart} />
                    <Path d={d} fill="none" stroke="#fff3cf" strokeWidth={4.6} strokeLinecap="round" strokeDasharray={[headLen, ARC_LEN * 2]} strokeDashoffset={-(ARC_LEN * toF - headLen)} />
                  </Svg>
                </Animated.View>
                )}
              </>
            );
          })()}

          {/* The light at the head of the fill, beating */}
          {bonus ? null : (
          <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, opacity: v.dotO, transform: [{ translateX: dotX }, { translateY: dotY }] }}>
            <Animated.View style={[st.dot, { transform: [{ scale: v.beat }] }]} />
          </Animated.View>
          )}

          {/* The burst: a ring and sparks from where the light lands */}
          {bonus ? null : (
          <View pointerEvents="none" style={{ position: 'absolute', left: end.x * k, top: end.y * k }}>
            <Animated.View style={[st.ring, {
              opacity: v.ring.interpolate({ inputRange: [0, 0.07, 1], outputRange: [0, 0.95, 0] }),
              transform: [{ scale: v.ring.interpolate({ inputRange: [0, 0.07, 1], outputRange: [0.15, 0.6, 7.5] }) }],
            }]} />
            {SPARKS.map(([dx, dy, sz], i) => (
              <Animated.View key={i} style={[st.spark, {
                width: sz, height: sz, borderRadius: sz / 2, left: -sz / 2, top: -sz / 2,
                opacity: v.sparks.interpolate({ inputRange: [0, 0.08, 1], outputRange: [0, 1, 0] }),
                transform: [
                  { translateX: v.sparks.interpolate({ inputRange: [0, 1], outputRange: [0, dx * k] }) },
                  { translateY: v.sparks.interpolate({ inputRange: [0, 1], outputRange: [0, dy * k] }) },
                  { scale: v.sparks.interpolate({ inputRange: [0, 1], outputRange: [1, 0.2] }) },
                ],
              }]} />
            ))}
          </View>
          )}

          {/* The figure, its label and the gain */}
          <View style={st.figureWrap} pointerEvents="none">
            <Animated.View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, opacity: v.num, transform: [{ translateX: v.shake }, { scale: v.numS }] }}>
              <View style={{ flexDirection: 'row' }}>
                {digits.map((col, i) => <View key={i} style={{ marginLeft: i ? -2 * k : 0 }}><Reel digits={col} roll={v.roll} size={NUM} /></View>)}
              </View>
              <Text style={[st.pct, { fontSize: 30 * k, lineHeight: 34 * k, marginBottom: 1 * k }]} allowFontScaling={false}>{bonus ? <Text style={st.plus}>+</Text> : null}{bonus ? '\u200A' : ''}%</Text>
            </Animated.View>
            <Animated.Text style={[st.lab, { opacity: v.lab, transform: [{ translateY: v.lab.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] }]}>
              ready for your next private
            </Animated.Text>
            {bonus ? (
              <Animated.View style={{ opacity: v.pill, transform: [{ scale: v.pill.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] }}>
                <BonusPill variant="done" text={`Bonus · ${Math.min(done, target)} of ${target}`} />
              </Animated.View>
            ) : gained > 0 ? (
              <Animated.View style={[st.pill, { opacity: v.pill, transform: [{ scale: v.pill.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] }]}>
                <Svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="#f9df9b" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
                  <Path d="M12 19V5M5.5 11.5L12 5l6.5 6.5" />
                </Svg>
                <Text style={st.pillT}>up from {Math.round(before)}%</Text>
              </Animated.View>
            ) : null}
          </View>
        </View>

        <View style={{ height: 44 }} />
        {target > 0 ? (
          <Animated.View style={{ opacity: v.card, transform: [{ scale: v.card.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.93, 1.015, 1] }) }] }}>
            <DomeCard
              radius={26}
              style={st.card}
              contentStyle={[st.cardIn, pair && st.cardInPair]}
              accessibilityLabel={pair
                ? `${Math.min(done, target)} of ${target} times practised together before your next lesson. It counts for both of you.`
                : bonus
                  ? `Bonus point: ${Math.min(done, target)} of ${target} times practised`
                  : undefined}
            >
              <View style={st.cardNum}>
                <Text style={st.cardBig} allowFontScaling={false}>{Math.min(done, target)}</Text>
                <Text style={st.cardOf}>of {target}</Text>
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 9 }}>
                <Text style={st.cardT}>{bonus ? 'times practised · bonus' : pair ? 'times practised together before your next lesson' : 'times practised before your next lesson'}</Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {Array.from({ length: target }, (_, i) => {
                    const lit = i < Math.min(done, target);
                    const isNew = i === Math.min(done, target) - 1;
                    if (!lit) return <View key={i} style={st.markOff} />;
                    if (bonus) {
                      return <Animated.View key={i} style={[st.markOn, st.markWhite, isNew && { transform: [{ translateX: v.mark.interpolate({ inputRange: [0, 1], outputRange: [-22, 0] }) }, { scaleX: v.mark }] }]} />;
                    }
                    return (
                      <Animated.View key={i} style={[st.markOn, isNew && { transform: [{ translateX: v.mark.interpolate({ inputRange: [0, 1], outputRange: [-22, 0] }) }, { scaleX: v.mark }] }]}>
                        <LinearGradient colors={['#e8b530', '#f9df9b']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
                      </Animated.View>
                    );
                  })}
                </View>
              </View>
              {pair ? <PairAvatars me={pair.me} partner={pair.partner} size={28} /> : null}
            </DomeCard>
          </Animated.View>
        ) : null}
      </View>

      <Animated.View style={{ paddingHorizontal: 16, opacity: v.btn, transform: [{ translateY: v.btn.interpolate({ inputRange: [0, 1], outputRange: [22, 0] }) }] }}>
        <GoldButton label="Continue" onPress={onContinue} height={58} full textStyle={{ fontSize: 18 }} />
      </Animated.View>

      {/* The vignette that closes in during the roll, and the flash of the burst */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: v.dim }]}>
        <Svg width="100%" height="100%">
          <Defs>
            <RadialGradient id="mmDim" cx="50%" cy="38%" r="75%">
              <Stop offset="0" stopColor="#030509" stopOpacity="0" />
              <Stop offset="0.7" stopColor="#030509" stopOpacity="0.9" />
              <Stop offset="1" stopColor="#030509" stopOpacity="0.9" />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill="url(#mmDim)" />
        </Svg>
      </Animated.View>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: bonus ? 0 : v.flash }]}>
        <Svg width="100%" height="100%">
          <Defs>
            <RadialGradient id="mmFlash" cx="68%" cy="31%" r="62%">
              <Stop offset="0" stopColor="#fff7de" stopOpacity="0.95" />
              <Stop offset="0.39" stopColor="#f9df9b" stopOpacity="0.5" />
              <Stop offset="1" stopColor="#f0c24a" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill="url(#mmFlash)" />
        </Svg>
      </Animated.View>
    </View>
  );
}

// ─── Step 2: how it went ─────────────────────────────────────────────────────
const FEELS = ['Okay', 'Good', 'Great'];

function HowItWent({ focusName, minutes, done, target, readiness, coachFirst, saving, onDone, onAgain }) {
  const top = useDomeTop();
  const kb = useKeyboardShown();
  const [feel, setFeel] = useState('Good');
  const [note, setNote] = useState('');
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(fade, { toValue: 1, duration: 320, useNativeDriver: true }).start(); }, [fade]);
  const frac = target > 0 ? Math.min(1, done / target) : 0;
  return (
    <Animated.View style={{ flex: 1, opacity: fade }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={{ flex: 1, paddingTop: top, paddingBottom: kb ? 12 : 44 }}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 22 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={{ height: 44 }} />
          <View style={{ paddingTop: 26, paddingHorizontal: 22 }}>
            <Text style={st.eyebrow} numberOfLines={1}>Session done · {focusName}</Text>
          </View>
          <View style={st.hero}>
            <View>
              <Text style={st.heroN} allowFontScaling={false}>{minutes}</Text>
              <Text style={st.heroL}>{minutes === 1 ? 'minute' : 'minutes'}</Text>
            </View>
            <View style={st.heroSide}>
              {target > 0 ? (
                <View style={st.heroStat}><Text style={st.heroStatN}>{Math.min(done, target)}</Text><Text style={st.heroStatL}>of {target} drilled</Text></View>
              ) : null}
              {target > 0 && readiness != null ? <View style={st.heroLine} /> : null}
              {readiness != null ? (
                <View style={st.heroStat}><Text style={st.heroStatN}>{Math.round(readiness)}</Text><Text style={st.heroStatL}>% ready</Text></View>
              ) : null}
            </View>
          </View>
          {target > 0 ? (
            <View style={st.bar}>
              <LinearGradient colors={['rgba(232,181,48,0.10)', '#f0c24a', '#f9df9b']} locations={[0, 0.6, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ width: `${frac * 100}%`, height: '100%' }} />
            </View>
          ) : null}

          <View style={st.sectionHead}><Text style={st.h2}>How did it go?</Text></View>
          <View style={st.feelRow} accessibilityRole="radiogroup">
            {FEELS.map((f) => {
              const on = feel === f;
              return (
                <TouchableOpacity key={f} style={{ flex: 1 }} activeOpacity={0.8} onPress={() => { setFeel(f); Haptics.selectionAsync().catch(() => {}); }} accessibilityRole="radio" accessibilityState={{ selected: on }}>
                  {on ? (
                    <View style={[st.feel, st.feelOn]}><Text style={st.feelOnT}>{f}</Text></View>
                  ) : (
                    <Glass radius={26} style={st.feel}><Text style={st.feelT}>{f}</Text></Glass>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={st.sectionHead}>
            <Text style={st.h2}>{coachFirst ? `A word for ${coachFirst}` : 'A word for your coach'}</Text>
            <Text style={st.optional}>optional</Text>
          </View>
          <View style={st.well}>
            <TextInput
              style={st.input}
              value={note}
              onChangeText={setNote}
              placeholder="What clicked, what didn’t"
              placeholderTextColor="#858890"
              selectionColor={Dome.gold}
              multiline
              maxLength={300}
              textAlignVertical="top"
              keyboardAppearance="dark"
            />
          </View>
        </ScrollView>

        <View style={{ paddingHorizontal: 16, gap: 6 }}>
          <GoldButton label={saving ? 'Saving…' : 'Done'} onPress={() => onDone(feel, note.trim() || null)} disabled={!!saving} height={58} full textStyle={{ fontSize: 18 }} />
          {onAgain ? (
            <TouchableOpacity style={st.again} onPress={() => onAgain(feel, note.trim() || null)} disabled={!!saving} accessibilityRole="button">
              <Text style={st.againT}>Train once more</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        </View>
      </KeyboardAvoidingView>
    </Animated.View>
  );
}

// ─── The flow ────────────────────────────────────────────────────────────────
// moment: { before, after, done, target, bonus? } | null (no readiness → straight to step 2)
// moment.bonus (a bonus point, More focus points): { from, to } — see DoneMoment.
// pair: set for a couple session trained together (DP-Couple-Done) — the
// partner's name in the head, "together" and the pair's initials on the card.
export default function SessionDoneFlow({ visible, focusName, minutes, moment, coachFirst, onSave, onAgain, pair = null, couple = false }) {
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(null);
  // moment === undefined while it loads: just the ground until it's known.
  useEffect(() => { if (visible && moment !== undefined) { setStep(moment ? 1 : 2); setSaving(null); } }, [visible, moment]);

  async function run(kind, feel, note) {
    if (saving) return;
    setSaving(kind);
    try {
      if (kind === 'again') await onAgain(feel, note);
      else await onSave(feel, note);
    } catch {
      setSaving(null);
    }
  }

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={() => {}}>
      <CoupleTone on={!!(couple || pair)}>
      <View style={{ flex: 1, backgroundColor: Dome.bg }}>
        <DomeBackground />
        {moment === undefined ? null : step === 1 && moment ? (
          <DoneMoment
            visible={visible && step === 1}
            focusName={focusName}
            before={moment.before}
            after={moment.after}
            done={moment.done}
            target={moment.target}
            pair={pair}
            bonus={moment.bonus || null}
            onContinue={() => setStep(2)}
          />
        ) : (
          <HowItWent
            focusName={focusName}
            minutes={minutes}
            done={moment?.done ?? 0}
            target={moment?.target ?? 0}
            readiness={moment ? moment.after : null}
            coachFirst={coachFirst}
            saving={saving}
            onDone={(f, n) => run('done', f, n)}
            onAgain={onAgain ? (f, n) => run('again', f, n) : null}
          />
        )}
      </View>
      </CoupleTone>
    </Modal>
  );
}

const st = StyleSheet.create({
  // Step 1
  head: { alignItems: 'center', gap: 4, paddingTop: 10, paddingHorizontal: 24 },
  headEyebrow: { fontFamily: Fonts.regular, fontSize: 14, letterSpacing: 0.28, color: Dome.fg2 },
  headTitle: { fontFamily: Fonts.medium, fontSize: 24, lineHeight: 30, color: Dome.fg1, textAlign: 'center' },
  dot: { position: 'absolute', left: -4, top: -4, width: 8, height: 8, borderRadius: 4, backgroundColor: '#fff3cf', shadowColor: '#f9df9b', shadowOpacity: 0.9, shadowRadius: 8, shadowOffset: { width: 0, height: 0 } },
  ring: { position: 'absolute', left: -22, top: -22, width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, borderColor: 'rgba(255,243,207,0.9)', shadowColor: '#f9df9b', shadowOpacity: 0.7, shadowRadius: 9, shadowOffset: { width: 0, height: 0 } },
  spark: { position: 'absolute', backgroundColor: '#fff3cf', shadowColor: '#f9df9b', shadowOpacity: 0.9, shadowRadius: 5, shadowOffset: { width: 0, height: 0 } },
  figureWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
  bigNum: { fontFamily: DomeType.numeric, color: Dome.fg1, textAlign: 'center' },
  pct: { fontFamily: Fonts.regular, color: Dome.link }, // Outfit in the design (not Michroma)
  plus: { fontFamily: Fonts.medium, color: Dome.gold },
  lab: { marginTop: 6, fontFamily: Fonts.regular, fontSize: 16, lineHeight: 22, color: Dome.link },
  pill: { marginTop: 12, height: 32, paddingLeft: 11, paddingRight: 14, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)', flexDirection: 'row', alignItems: 'center', gap: 7 },
  pillT: { fontFamily: Fonts.regular, fontSize: 14, color: Dome.fg1 },
  card: { marginHorizontal: 16 },
  cardIn: { paddingVertical: 19, paddingHorizontal: 23, flexDirection: 'row', alignItems: 'center', gap: 16 },
  cardInPair: { paddingLeft: 23, paddingRight: 19, gap: 14 },
  cardNum: { flexDirection: 'row', alignItems: 'baseline', gap: 7 },
  cardBig: { fontFamily: DomeType.numeric, fontSize: 34, lineHeight: 40, letterSpacing: -1.5, color: Dome.fg1 },
  cardOf: { fontFamily: Fonts.regular, fontSize: 16, color: Dome.fg2 },
  cardT: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, color: Dome.fg1 },
  markOn: { width: 44, height: 4, borderRadius: 2, overflow: 'hidden', shadowColor: '#f0c24a', shadowOpacity: 0.6, shadowRadius: 5, shadowOffset: { width: 0, height: 0 }, backgroundColor: '#f0c24a' },
  markWhite: { backgroundColor: '#FFFFFF', shadowColor: '#FFFFFF', shadowOpacity: 0.45, shadowRadius: 5 },
  markOff: { width: 44, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.20)' },
  // Step 2
  eyebrow: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  hero: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, paddingTop: 10, paddingLeft: 22, paddingRight: 24, paddingBottom: 6 },
  heroN: { fontFamily: DomeType.numeric, fontSize: 84, lineHeight: 96, marginBottom: -20, letterSpacing: -4, color: Dome.fg1 },
  heroL: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, letterSpacing: 0.3, color: Dome.fg2, marginTop: 4, marginLeft: 5 },
  heroSide: { gap: 10, paddingBottom: 2, minWidth: 110 },
  heroStat: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'flex-end', gap: 8 },
  heroStatN: { fontFamily: Fonts.medium, fontSize: 26, lineHeight: 30, color: Dome.fg1 },
  heroStatL: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  heroLine: { height: 1, backgroundColor: 'rgba(255,255,255,0.16)' },
  bar: { marginTop: 22, marginHorizontal: 22, height: 2, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingTop: 26, paddingBottom: 10, paddingHorizontal: 22 },
  h2: { fontFamily: Fonts.medium, fontSize: 17, color: Dome.fg1 },
  optional: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  feelRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16 },
  feel: { height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  feelOn: { backgroundColor: '#FFFFFF' },
  feelT: { fontFamily: Fonts.regular, fontSize: 16, color: Dome.fg1 },
  feelOnT: { fontFamily: Fonts.semiBold, fontSize: 16, color: '#000000' },
  well: { marginHorizontal: 16, minHeight: 96, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.30)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', paddingVertical: 16, paddingHorizontal: 18 },
  input: { minHeight: 62, fontFamily: Fonts.regular, fontSize: 16, lineHeight: 22, color: Dome.fg1, padding: 0 },
  again: { height: 44, alignItems: 'center', justifyContent: 'center' },
  againT: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.fg1 },
});
