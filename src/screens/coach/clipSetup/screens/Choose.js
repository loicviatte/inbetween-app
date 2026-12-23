// DK-Clip4-Choose — "Which one is yours?". The camera pulls back from the
// power button (.hx-s4) while the turntable turns 3 frames to the record-switch
// view (.tt-in), then the hero loop shows the switch going up and down with the
// LED blinking, and the "Record" callout rises (.late 2.2 s). The clip can be
// dragged round 360° (72 frames, 5° each, 7 pt per frame); 2.5 s after letting
// go it snaps back to frame 11 by the shortest way, one frame every 28 ms.
// Below: the nearby clips (props), each with a radio, the selected one ticked and ringed (was "Yours" on the
// clip that moved.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Rect, Path } from 'react-native-svg';
import { Image } from 'expo-image';
import {
  Screen, TopBar, HeroStage, Halo, Strip, Led, Callout, Rise, Heading, Spacer, Actions, Surface,
  PrimaryButton, TextAction, STAGE_IMG, IMG, CLIP_W, CLIP_H, EASE, T, C, F, kf, useAnim, useReducedMotion,
} from '../kit';

const HOME = 11; // the record-switch view
const KEYS = [IMG.k0, IMG.k25, IMG.k50, IMG.k75, IMG.k100];

// The settled hero (.tt-hero): k0 under the four switch keys, swapped by a
// 2.6 s step-end loop from 2.2 s (k25 → k100 up, held, back down), + the LED.
function SwitchHero() {
  const v = useAnim(2.6, { delay: 2.2, loop: true, reduced: 0 });
  const gate = useAnim(0.001, { delay: 2.2, reduced: 0 }); // before the loop: keys hidden
  const step = (wins) => {
    const s = [[0, 0]];
    wins.forEach(([a, b]) => { s.push([a - 1e-4, 0], [a, 1], [b - 1e-4, 1], [b, 0]); });
    s.push([1, 0]);
    return Animated.multiply(gate, kf(v, s));
  };
  const ops = [
    null,
    step([[0.1, 0.14], [0.68, 0.72]]),
    step([[0.14, 0.18], [0.64, 0.68]]),
    step([[0.18, 0.22], [0.6, 0.64]]),
    step([[0.22, 0.6]]),
  ];
  return (
    <>
      {KEYS.map((src, i) => (
        <Animated.View key={i} style={[StyleSheet.absoluteFill, i > 0 && { opacity: ops[i] }]}>
          <Image source={src} style={{ width: CLIP_W, height: CLIP_H }} {...STAGE_IMG} />
        </Animated.View>
      ))}
      <Led mode="blink" left="34.9%" top="77.4%" />
    </>
  );
}

function Turntable() {
  const rm = useReducedMotion();
  const [st, setSt] = useState({ f: HOME, drag: false, touched: false });
  const ref = useRef({ st, x0: null, f0: HOME, idle: null, snap: null });
  ref.current.st = st;
  const intro = useAnim(0.6, { delay: 1.1 }); // ttIn steps(3,end): frame 8 → 11
  const f8Out = useAnim(0.01, { delay: 1.1 }); // .tt-f8 ambOut
  const heroIn = useAnim(0.01, { delay: 1.7 }); // .hero-in ambIn

  const clear = () => { clearTimeout(ref.current.idle); clearInterval(ref.current.snap); };
  useEffect(() => clear, []);
  const goHome = () => {
    clearInterval(ref.current.snap);
    ref.current.snap = setInterval(() => {
      const f = ref.current.st.f;
      if (f === HOME) { clearInterval(ref.current.snap); return; }
      const d = ((HOME - f + 108) % 72) - 36;
      setSt((s) => ({ ...s, f: (s.f + (d > 0 ? 1 : -1) + 72) % 72 }));
    }, 28);
  };
  const setF = (f) => { clear(); setSt((s) => ({ ...s, f: (f + 72) % 72, touched: true })); };

  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => {
      clear();
      ref.current.x0 = e.nativeEvent.pageX;
      ref.current.f0 = ref.current.st.f;
      setSt((s) => (s.touched ? s : { ...s, touched: true }));
    },
    onPanResponderMove: (e) => {
      const r = ref.current;
      if (r.x0 == null) return;
      const dx = e.nativeEvent.pageX - r.x0;
      if (!r.st.drag && Math.abs(dx) < 4) return;
      const n = (((r.f0 - Math.round(dx / 7)) % 72) + 72) % 72;
      if (n !== r.st.f || !r.st.drag) setSt((s) => ({ ...s, f: n, drag: true }));
    },
    onPanResponderRelease: () => end(),
    onPanResponderTerminate: () => end(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);
  function end() {
    const r = ref.current;
    if (r.x0 == null) return;
    r.x0 = null;
    setSt((s) => ({ ...s, drag: false }));
    clearTimeout(r.idle);
    r.idle = setTimeout(goHome, 2500);
  }

  const { f, drag, touched } = st;
  const row = Math.floor(f / 12);
  const tx = -(f % 12) * 120;
  const deg = (f * 5) % 360;
  const label = `InBetween clip, turned ${deg} degrees${f >= 6 && f <= 16 ? ', record switch visible' : ''}`;
  const home = f === HOME && !drag;
  const x0 = touched || rm ? tx : kf(intro, [[0, -960], [1, -1320]], { steps: 3 });

  return (
    <View
      {...pan.panHandlers}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Turn the clip"
      accessibilityValue={{ min: 0, max: 71, now: f, text: label }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => setF(f + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
      style={{ flexShrink: 1000, minHeight: 150, height: 264 }}
    >
      <HeroStage
        cam="s4"
        label={label}
        style={{ flexShrink: 1, height: '100%' }}
        overlay={home ? (
          <Rise delay={2.2} pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Callout x={241} y={103} len={20} title="Record" sub="Up, then down" />
          </Rise>
        ) : null}
      >
        <Halo />
        <View style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Strip key={i} sheet={i} x={i === 0 ? x0 : tx} opacity={i === row ? 1 : 0} />
          ))}
          {touched ? null : (
            <Animated.View style={[StyleSheet.absoluteFill, { opacity: rm ? 0 : kf(f8Out, [[0, 1], [1, 0]]) }]}>
              <Image source={IMG.frame8} style={{ width: CLIP_W, height: CLIP_H }} {...STAGE_IMG} />
            </Animated.View>
          )}
          <View style={[StyleSheet.absoluteFill, { opacity: home ? 1 : 0 }]}>
            <Animated.View style={[StyleSheet.absoluteFill, { opacity: heroIn }]}>
              <SwitchHero />
            </Animated.View>
          </View>
        </View>
      </HeroStage>
    </View>
  );
}

// Fades in after `at` s from the screen's mount (the board's --d delays), or
// right away if the screen has been up longer than that (a later tap).
function useLateIn(mountedAt, at, dur, easing) {
  const v = useRef(new Animated.Value(0)).current;
  const rm = useReducedMotion();
  useEffect(() => {
    if (rm === null) return undefined;
    if (rm) { v.setValue(1); return undefined; }
    const wait = Math.max(0, at * 1000 - (Date.now() - mountedAt));
    const a = Animated.sequence([Animated.delay(wait), Animated.timing(v, { toValue: 1, duration: (wait > 0 ? dur : 0.2) * 1000, useNativeDriver: true, isInteraction: false })]);
    a.start();
    return () => a.stop();
  }, [rm]); // eslint-disable-line react-hooks/exhaustive-deps
  return kf(v, [[0, 0], [1, 1]], easing);
}

// Selection mark (2026-12-09, after the first device test: "Yours" read as a
// verdict, not a choice): every row carries a radio; the chosen one is a gold tick.
function Radio({ on }) {
  return on ? (
    <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: '#F0C24A', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      <Svg width={13} height={13} viewBox="0 0 512 512"><Path fill="none" stroke="#141005" strokeLinecap="round" strokeLinejoin="round" strokeWidth={60} d="M416 128L192 384l-96-96" /></Svg>
    </View>
  ) : (
    <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.38)', flexShrink: 0 }} />
  );
}

function SelectedRing({ mountedAt, first, last }) {
  const o = useLateIn(mountedAt, 3.8, 0.5, EASE.out); // .hl hlIn
  const r = { borderTopLeftRadius: first ? 27 : 0, borderTopRightRadius: first ? 27 : 0, borderBottomLeftRadius: last ? 27 : 0, borderBottomRightRadius: last ? 27 : 0 };
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, r, { borderWidth: 1, borderColor: 'rgba(255,255,255,0.55)', opacity: o }]} />;
}

function Lock() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.6)" strokeWidth={2} strokeLinecap="round">
      <Rect x="5" y="11" width="14" height="10" rx="2" />
      <Path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </Svg>
  );
}

function ClipRow({ clip, first, last, selected, mountedAt, onPress }) {
  const r = { borderTopLeftRadius: first ? 27 : 0, borderTopRightRadius: first ? 27 : 0, borderBottomLeftRadius: last ? 27 : 0, borderBottomRightRadius: last ? 27 : 0 };
  return (
    <Pressable
      onPress={clip.disabled ? undefined : onPress}
      disabled={!!clip.disabled}
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled: !!clip.disabled }}
      accessibilityLabel={`Clip ${clip.short}. ${clip.sub || ''}${clip.yours ? '. Yours' : ''}`}
      style={[{ opacity: clip.disabled ? 0.55 : 1 }, !first && { borderTopWidth: 1, borderTopColor: C.hairline }]}
    >
      <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 15, paddingBottom: 15, paddingRight: 18, paddingLeft: 20 }, r, selected && { backgroundColor: 'rgba(255,255,255,0.06)' }]}>
        <Image source={IMG.clip} style={{ width: 18, height: 18 * CLIP_H / CLIP_W, flexShrink: 0 }} contentFit="fill" transition={0} cachePolicy="memory" />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={T.rowTitle} numberOfLines={1}>{`Clip •••${clip.short}`}</Text>
          {clip.sub ? <Text style={T.rowSub} numberOfLines={1}>{clip.sub}</Text> : null}
        </View>
        {clip.disabled ? <Lock /> : <Radio on={selected} />}
        {selected ? <SelectedRing mountedAt={mountedAt} first={first} last={last} /> : null}
      </View>
    </Pressable>
  );
}

// .up2.au-card.au-cool.dk-list: shrinks (min 132) and scrolls when the list is long.
function ClipList({ clips, selectedId, onSelect, mountedAt }) {
  // The card fits its rows (a single clip left an empty band under it).
  return (
    <Rise step={2} style={{ marginTop: 24, marginHorizontal: 16, flexShrink: 1, minHeight: clips.length > 1 ? 132 : undefined }}>
      <Surface fill="cool" shadow="card" radius={28} insetBottom="rgba(0,0,0,0.5)" style={StyleSheet.absoluteFill} />
      <ScrollView style={{ margin: 1, borderRadius: 27, flexGrow: 0 }} bounces={false} showsVerticalScrollIndicator={false}>
        {clips.map((c, i) => (
          <ClipRow
            key={c.id}
            clip={c}
            first={i === 0}
            last={i === clips.length - 1}
            selected={c.id === selectedId}
            mountedAt={mountedAt}
            onPress={() => onSelect?.(c.id)}
          />
        ))}
      </ScrollView>
    </Rise>
  );
}

export default function Choose({ onBack, clips = [], selectedId, onSelect, onUse, onNotListed }) {
  const mountedAt = useRef(Date.now()).current;
  const n = clips.length;
  return (
    <Screen>
      <TopBar back onBack={onBack} step={3} />
      <Turntable />
      <Heading
        overline={n === 1 ? '1 clip found' : `${n} clips nearby`}
        title={n === 1 ? 'Is this your clip?' : 'Which one is yours?'}
        lead={n === 1 ? 'It’s the one right next to your phone.' : 'Tap yours to select it. It’s usually the one closest to your phone.'}
      />
      {n ? <ClipList clips={clips} selectedId={selectedId} onSelect={onSelect} mountedAt={mountedAt} /> : null}
      <Spacer />
      <Actions>
        <PrimaryButton label="Use this clip" onPress={onUse} disabled={!selectedId} />
        <TextAction label="Mine isn’t listed" onPress={onNotListed} />
      </Actions>
    </Screen>
  );
}
