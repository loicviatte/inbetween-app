// Motion pieces for the coach's "Action needed" screen (DC-Motion-Approve):
// a figure that rolls to its new value, and a block that folds its height
// to nothing. Both rest as plain views, so the still screen is unchanged.
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Animated, Easing, AccessibilityInfo, StyleSheet } from 'react-native';

// Reduce Motion, read once and kept current.
let reduceMotion = false;
AccessibilityInfo.isReduceMotionEnabled?.().then((v) => { reduceMotion = !!v; }).catch(() => {});
AccessibilityInfo.addEventListener?.('reduceMotionChanged', (v) => { reduceMotion = !!v; });
export function isReduceMotion() { return reduceMotion; }

// ─── A figure that rolls: the old value slides up, the new one comes in under it.
// Only a fall between two numbers rolls (an approval); a load or a rise snaps.
export function RollNumber({ value, style, lineHeight, duration = 420, allowFontScaling }) {
  const [roll, setRoll] = useState(null); // { from, to } while rolling
  const prevRef = useRef(value);
  const y = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = value;
    if (prev === value) return;
    if (typeof prev !== 'number' || typeof value !== 'number' || value > prev || reduceMotion) {
      y.stopAnimation();
      setRoll(null);
      return;
    }
    y.setValue(0);
    setRoll({ from: prev, to: value });
    Animated.timing(y, {
      toValue: 1,
      duration,
      easing: Easing.bezier(0.3, 0.7, 0.2, 1),
      useNativeDriver: true,
    }).start(({ finished }) => { if (finished) setRoll(null); });
  }, [value, duration, y]);

  useEffect(() => () => y.stopAnimation(), [y]);

  if (!roll) {
    return <Text style={style} allowFontScaling={allowFontScaling}>{value}</Text>;
  }
  const flat = StyleSheet.flatten(style) || {};
  const inner = [style, { marginTop: 0, marginBottom: 0, height: lineHeight }];
  const wider = String(roll.from).length >= String(roll.to).length ? roll.from : roll.to;
  return (
    <View style={{ height: lineHeight, overflow: 'hidden', marginTop: flat.marginTop || 0, marginBottom: flat.marginBottom || 0 }}>
      <Text style={[inner, { opacity: 0 }]} allowFontScaling={allowFontScaling}>{wider}</Text>
      <Animated.View
        style={[st.col, { transform: [{ translateY: y.interpolate({ inputRange: [0, 1], outputRange: [0, -lineHeight] }) }] }]}
      >
        <Text style={inner} allowFontScaling={allowFontScaling}>{roll.from}</Text>
        <Text style={inner} allowFontScaling={allowFontScaling}>{roll.to}</Text>
      </Animated.View>
    </View>
  );
}

// ─── A block that folds away: height and opacity to 0 (480 ms, the board's
// section close), then onClosed. Rests as a plain View.
export function Collapsible({ closing, onClosed, children, duration = 480 }) {
  const heightRef = useRef(0);
  const started = useRef(false);
  const onClosedRef = useRef(onClosed);
  onClosedRef.current = onClosed;
  const v = useRef(new Animated.Value(0)).current;
  const [h, setH] = useState(null);

  useEffect(() => {
    if (!closing) {
      // Called off mid-fold (new work arrived): stand back up.
      if (started.current) { started.current = false; v.stopAnimation(); v.setValue(0); setH(null); }
      return;
    }
    if (started.current) return;
    started.current = true;
    const measured = heightRef.current;
    if (!measured || reduceMotion) { onClosedRef.current?.(); return; }
    setH(measured);
    Animated.timing(v, {
      toValue: 1,
      duration,
      easing: Easing.bezier(0.4, 0, 0.2, 1),
      useNativeDriver: false,
    }).start(({ finished }) => { if (finished) onClosedRef.current?.(); });
  }, [closing, duration, v]);

  useEffect(() => () => v.stopAnimation(), [v]);

  const style = h == null ? null : {
    height: v.interpolate({ inputRange: [0, 1], outputRange: [h, 0] }),
    opacity: v.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
    overflow: 'hidden',
  };
  return (
    <Animated.View style={style} onLayout={(e) => { heightRef.current = e.nativeEvent.layout.height; }}>
      {children}
    </Animated.View>
  );
}

const st = StyleSheet.create({
  col: { position: 'absolute', left: 0, right: 0, top: 0 },
});
