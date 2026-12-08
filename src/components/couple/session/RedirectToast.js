// DP-NotForMe-Done: the toast on the All focus points list after the "?" sent a
// focus point away — "Stay Left is now Theo's" and an "Undo" pill. A raised
// glass pill 16pt in from the sides, 30pt above the bottom edge. It rises in,
// stays STAY_MS, then sinks away (onHide). Undo shows a spinner while it runs.
import React, { useEffect, useRef } from 'react';
import { Animated, View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Fonts } from '../../../theme';
import { Dome } from '../../../theme/dome';
import { TopSheen } from '../../dome';

const STAY_MS = 6000;
const G165 = { start: { x: 0.37, y: 0 }, end: { x: 0.63, y: 1 } };

// text: the line; visible: shown or not; onUndo: null hides the pill;
// still: no entrance or auto-hide (dev previews).
export default function RedirectToast({ text, visible, onUndo, undoing = false, onHide, still = false }) {
  const v = useRef(new Animated.Value(still && visible ? 1 : 0)).current;
  const hideRef = useRef(onHide);
  hideRef.current = onHide;

  useEffect(() => {
    if (!visible) return undefined;
    if (still) { v.setValue(1); return undefined; }
    v.setValue(0);
    Animated.spring(v, { toValue: 1, useNativeDriver: true, damping: 20, stiffness: 220, mass: 1 }).start();
    return undefined;
  }, [visible, text, still, v]);

  // Auto-hide, paused while an undo runs.
  useEffect(() => {
    if (!visible || still || undoing) return undefined;
    const t = setTimeout(() => {
      Animated.timing(v, { toValue: 0, duration: 220, useNativeDriver: true })
        .start(({ finished }) => { if (finished) hideRef.current?.(); });
    }, STAY_MS);
    return () => clearTimeout(t);
  }, [visible, text, still, undoing, v]);

  if (!visible) return null;

  const style = {
    opacity: v,
    transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }],
  };

  return (
    <Animated.View style={[t.wrap, style]} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <View style={t.face} pointerEvents="none">
        <LinearGradient colors={['#2a2f3b', '#181b22']} {...G165} style={StyleSheet.absoluteFill} />
        <View style={t.rim} />
        <TopSheen radius={28} inset={1} opacity={0.16} />
      </View>
      <Text style={t.text} numberOfLines={1}>{text}</Text>
      {onUndo ? (
        <TouchableOpacity
          onPress={onUndo}
          disabled={undoing}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Undo"
          style={t.undo}
        >
          {undoing
            ? <ActivityIndicator size="small" color={Dome.fg1} style={t.spin} />
            : <Text style={t.undoT}>Undo</Text>}
        </TouchableOpacity>
      ) : null}
    </Animated.View>
  );
}

const t = StyleSheet.create({
  wrap: {
    position: 'absolute', left: 16, right: 16, bottom: 30, zIndex: 25,
    height: 56, borderRadius: 28, paddingLeft: 20, paddingRight: 8,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    backgroundColor: '#181b22',
    shadowColor: '#000', shadowOpacity: 0.6, shadowRadius: 18, shadowOffset: { width: 0, height: 16 },
  },
  face: { ...StyleSheet.absoluteFillObject, borderRadius: 28, overflow: 'hidden' },
  rim: { ...StyleSheet.absoluteFillObject, borderRadius: 28, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  text: { flex: 1, minWidth: 0, fontFamily: Fonts.regular, fontSize: 15, color: '#FFFFFF' },
  undo: {
    height: 40, minWidth: 40, borderRadius: 20, paddingHorizontal: 16,
    backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center',
  },
  undoT: { fontFamily: Fonts.medium, fontSize: 15, color: '#FFFFFF' },
  spin: { transform: [{ scale: 0.8 }] },
});
