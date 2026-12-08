import React, { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Animated, Easing } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Rect, Defs, RadialGradient, Stop } from 'react-native-svg';
import BottomSheet from './BottomSheet';
import { Fonts } from '../theme';
import { Dome } from '../theme/dome';
import { GoldButton, GhostButton } from './dome';

const MIC_REC_IMG = require('../../assets/dji-setup/dji_mic_2-side.png');

// Copy per mode — mirrors the design spec (coach-mic-modals).
const COPY = {
  start: {
    eyebrow: 'Before we start',
    title: 'Press REC on your mic.',
    body: ['The ', { b: 'red tally should turn on' }, ' when your DJI mic is recording.'],
    cta: 'Red tally is on',
  },
  stop: {
    eyebrow: 'Before we end',
    title: 'Press STOP on your mic.',
    body: ['The ', { b: 'red tally should turn off' }, '. That finalizes the file so we can match it when you sync.'],
    cta: 'Red tally is off',
  },
};

/**
 * MicCueSheet — the bottom sheet that gates start/stop of a local (DJI-mic)
 * class on the coach physically pressing REC / STOP on the mic. Replaces the
 * old white centered confirm cards. Non-dismissible: the coach must Cancel or
 * confirm (they can't skip past it and silently record nothing).
 *
 * Props: visible, mode ('start'|'stop'), onCancel, onConfirm.
 */
export default function MicCueSheet({ visible, mode = 'start', onCancel, onConfirm }) {
  const copy = COPY[mode] ?? COPY.start;

  // Red "tally" pulse over the mic's REC button — a steady glow + an expanding
  // ping, looping only while the sheet is on screen.
  const glow = useRef(new Animated.Value(0)).current;
  const ping = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return undefined;
    glow.setValue(0);
    ping.setValue(0);
    const glowLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(glow, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(glow, { toValue: 0, duration: 1100, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    const pingLoop = Animated.loop(
      Animated.timing(ping, { toValue: 1, duration: 2200, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    );
    glowLoop.start();
    pingLoop.start();
    return () => {
      glowLoop.stop();
      pingLoop.stop();
    };
  }, [visible, glow, ping]);

  const glowOpacity = glow.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] });
  const pingScale = ping.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.9] });
  const pingOpacity = ping.interpolate({ inputRange: [0, 0.85, 1], outputRange: [0.9, 0, 0] });

  return (
    <BottomSheet
      visible={visible}
      onClose={onCancel}
      dismissable={false}
      overlayColor="rgba(3,5,9,0.66)"
      sheetStyle={s.sheet}
    >
      {/* The Dome sheet surface (card, cool light top-left) and its rim. */}
      <View style={[StyleSheet.absoluteFill, s.clip]} pointerEvents="none">
        <LinearGradient
          colors={[Dome.glassTop, Dome.cardMid, Dome.cardBottom]}
          locations={[0, 0.55, 1]}
          start={{ x: 0.37, y: 0 }}
          end={{ x: 0.63, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" style={StyleSheet.absoluteFill}>
          <Defs>
            <RadialGradient id="cueCool" gradientUnits="userSpaceOnUse" cx="0" cy="0" rx="120" ry="120" fx="0" fy="0">
              <Stop offset="0" stopColor="#4a6a9a" stopOpacity="0.42" />
              <Stop offset="0.42" stopColor="#2e4670" stopOpacity="0.14" />
              <Stop offset="0.7" stopColor="#2e4670" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width="100" height="100" fill="url(#cueCool)" />
        </Svg>
        <View style={s.rim} />
      </View>
      <View style={s.handle} />

      <View style={s.content}>
        <View style={s.micWrap}>
          <Image source={MIC_REC_IMG} style={s.micImg} contentFit="contain" />
          {/* Pulsing red tally over the REC button */}
          <View style={s.tally} pointerEvents="none">
            <Animated.View style={[s.tallyPing, { transform: [{ scale: pingScale }], opacity: pingOpacity }]} />
            <Animated.View style={[s.tallyRing, { opacity: glowOpacity }]} />
          </View>
        </View>

        <View style={s.body}>
          <View style={s.eyebrowRow}>
            <View style={s.eyebrowDot} />
            <Text style={s.eyebrow}>{copy.eyebrow}</Text>
          </View>
          <Text style={s.title}>{copy.title}</Text>
          <Text style={s.bodyText}>
            {copy.body.map((part, i) =>
              typeof part === 'string'
                ? part
                : <Text key={i} style={s.bodyStrong}>{part.b}</Text>,
            )}
          </Text>
        </View>
      </View>

      <View style={s.actions}>
        <GhostButton label="Cancel" onPress={onCancel} height={58} style={s.cancel} textStyle={s.cancelText} />
        <GoldButton
          label={copy.cta}
          onPress={onConfirm}
          height={58}
          full
          style={s.primary}
          textStyle={s.primaryText}
          icon={(
            <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={Dome.onGold} strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round">
              <Path d="M5 12.5l4.5 4.5L19 7.5" />
            </Svg>
          )}
        />
      </View>
    </BottomSheet>
  );
}

// Dome sheet (artboard DC-Start-Mic's "Choose your mic" sheet): radius 32 on
// top, padding 10 20 40 20 (+1 for the rim), the 40×4 handle, Outfit type,
// Cancel as the ghost button and the gold confirm, both 58 high.
const s = StyleSheet.create({
  sheet: {
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingTop: 11,
    paddingHorizontal: 21,
    paddingBottom: 41,
    shadowColor: '#000',
    shadowOpacity: 0.6,
    shadowRadius: 25,
    shadowOffset: { width: 0, height: -20 },
  },
  clip: { borderTopLeftRadius: 32, borderTopRightRadius: 32, overflow: 'hidden' },
  rim: {
    ...StyleSheet.absoluteFillObject,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: Dome.border,
  },
  handle: {
    width: 40, height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.3)',
    alignSelf: 'center',
    marginBottom: 16,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  micWrap: {
    width: 118, height: 118,
    alignItems: 'center', justifyContent: 'center',
  },
  micImg: { width: 118, height: 118 },
  tally: {
    position: 'absolute',
    left: '50%', top: '60%',
    width: 34, height: 34,
    marginLeft: -17, marginTop: -17,
    alignItems: 'center', justifyContent: 'center',
  },
  tallyRing: {
    position: 'absolute',
    width: 34, height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: '#ff6b5e',
    shadowColor: '#ff6b5e',
    shadowOpacity: 0.7,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 0 },
  },
  tallyPing: {
    position: 'absolute',
    width: 34, height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: '#ff6b5e',
  },
  body: { flex: 1, minWidth: 0 },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 6 },
  eyebrowDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#ff6b5e' },
  eyebrow: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  title: { fontFamily: Fonts.medium, fontSize: 22, lineHeight: 27, color: Dome.fg1, marginBottom: 6 },
  bodyText: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2 },
  bodyStrong: { fontFamily: Fonts.medium, color: Dome.fg1 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 22 },
  cancel: { paddingLeft: 22, paddingRight: 22 },
  cancelText: { fontSize: 17 },
  primary: { flex: 1 },
  primaryText: { fontSize: 17, letterSpacing: 0 },
});
