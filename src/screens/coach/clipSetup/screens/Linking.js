// DK-Clip5-Linking — "Making it yours". The turntable spins the clip back to
// face us (.tt-back), the front photo + LED + blue outline fade in (.s5-hero),
// the outline draws itself (.tr-blue), blue rings pulse out (.hx-ring) while the
// rows tick through (.seq: ring → spinner → gold tick). Rows come from props
// (the controller reveals them one by one); Continue + "All done" rise when done.
import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import {
  Screen, TopBar, HeroStage, Halo, Float, ClipImage, Floor, Led, Rings, Trace, Strip, Heading, ListCard, Row,
  Spacer, Actions, PrimaryButton, TextAction, Spinner, Rise, useAnim, useReducedMotion, kf, EASE, C, T, CLIP_W,
} from '../kit';

// .s5-hero: front photo, LED and trace fade in (ambIn .35 s ease, 1 s);
// the turntable strip (.tt-back: frame 11 → 0, steps(11), .9 s from .1 s)
// disappears at 1.4 s.
function Hero() {
  const rm = useReducedMotion();
  const back = useAnim(0.9, { delay: 0.1 });
  const fin = useAnim(0.35, { delay: 1 });
  const out = useAnim(0.01, { delay: 1.4 });
  const front = kf(fin, [[0, 0], [1, 1]], EASE.ease);
  return (
    <>
      <Halo />
      <Float>
        {rm ? null : <Strip sheet={0} x={kf(back, [[0, -CLIP_W * 11], [1, 0]], { steps: 11 })} opacity={kf(out, [[0, 1], [1, 0]])} />}
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: front }]}>
          <ClipImage />
          <Led mode="blue" />
        </Animated.View>
        <Rings />
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: front }]}>
          <Trace color="blue" />
        </Animated.View>
        <Floor />
      </Float>
    </>
  );
}

// The 24 pt status mark (.seq): todo = 1.5 pt ring, doing = blue spinner,
// done = gold disc + check popping in (hxPop .45 s, spinner fades out .2 s).
function Mark({ state }) {
  const first = useRef(state);
  const pop = useRef(new Animated.Value(state === 'done' ? 1 : 0)).current;
  const spin = useRef(new Animated.Value(state === 'doing' ? 1 : 0)).current;
  const rm = useReducedMotion();
  useEffect(() => {
    if (state === first.current && state !== 'doing') return;
    first.current = null;
    if (state === 'done') {
      if (rm) { pop.setValue(1); spin.setValue(0); return; }
      pop.setValue(0);
      Animated.parallel([
        Animated.timing(pop, { toValue: 1, duration: 450, easing: EASE.pop, useNativeDriver: true }),
        Animated.timing(spin, { toValue: 0, duration: 200, easing: EASE.linear, useNativeDriver: true }),
      ]).start();
    } else {
      pop.setValue(0);
      spin.setValue(state === 'doing' ? 1 : 0);
    }
  }, [state, rm, pop, spin]);
  return (
    <View style={{ width: 24, height: 24, flexShrink: 0 }}>
      <View style={[StyleSheet.absoluteFill, { borderRadius: 12, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.3)' }]} />
      {state !== 'todo' ? (
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: spin }]}>
          <Spinner size={24} />
        </Animated.View>
      ) : null}
      <Animated.View
        style={[StyleSheet.absoluteFill, {
          borderRadius: 12, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center',
          opacity: pop, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }],
        }]}
      >
        <Svg width={12} height={12} viewBox="0 0 512 512">
          <Path d="M416 128L192 384l-96-96" fill="none" stroke="#05070b" strokeWidth={56} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Animated.View>
    </View>
  );
}

// Trailing value ("82%", "29 GB free"): rises in like the board's .late.
function Value({ text }) {
  return (
    <Rise delay={0}>
      <Text style={T.rowValue} numberOfLines={1}>{text}</Text>
    </Rise>
  );
}

export default function Linking({ rows = [], done = false, onContinue }) {
  const doneAtMount = useRef(done).current;
  return (
    <Screen>
      <TopBar step={4} />
      <HeroStage cam="s5">
        <Hero />
      </HeroStage>
      <Heading title="Making it yours" lead="Keep your clip close. It only takes a moment." />
      <ListCard style={{ flexShrink: 1, minHeight: 132 }}>
        <View accessibilityRole="progressbar" accessibilityLabel={done ? 'All done' : 'Setting up your clip'}>
          {rows.map((r, i) => (
            <Row
              key={r.key || i}
              first={i === 0}
              leading={<Mark state={r.state} />}
              title={r.title}
              trailing={r.value && r.state === 'done' ? <Value key={r.value} text={r.value} /> : null}
            />
          ))}
        </View>
      </ListCard>
      <Spacer />
      {done ? (
        <Actions delay={doneAtMount ? 0.36 : 0.15}>
          <PrimaryButton label="Continue" onPress={onContinue} />
          <TextAction label="All done" color={C.greenText} />
        </Actions>
      ) : (
        <View style={{ height: 106, flexShrink: 0 }} />
      )}
    </Screen>
  );
}
