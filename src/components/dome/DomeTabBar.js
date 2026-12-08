// The tab bar of the Dome redesign (artboards DM-Nav-L2, DM-Nav-L2-Motion): a
// floating glass pill at the bottom-left. Closed tabs are grey icons (52pt);
// the open one widens to icon + label in white, lit from below by a white glow
// and a bright line that slide to it and stretch on the way. Students: Stats ·
// Train · Lessons; coaches: Students · Home · Lessons (icons picked by route
// name). Screens leave useDomeTabBarSpace() free at their foot.
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Animated, Easing, AccessibilityInfo, LayoutAnimation, Platform, UIManager } from 'react-native';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}
import Svg, { Rect, Path, Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import { Fonts } from '../../theme';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Glass } from './index';
import { AssistantButton, AssistantSheet } from './AssistantSheet';

const BAR_H = 60;

function bottomOf(insets) {
  return Math.max(insets.bottom - 8, 14);
}

export function useDomeTabBarSpace() {
  const insets = useSafeAreaInsets();
  return BAR_H + bottomOf(insets) + 14;
}

const S = 22;
function StatsIcon({ color }) {
  return (
    <Svg width={S} height={S} viewBox="0 0 24 24" fill={color}>
      <Rect x="3.5" y="12" width="4.5" height="8.5" rx="1.6" />
      <Rect x="9.75" y="4" width="4.5" height="16.5" rx="1.6" />
      <Rect x="16" y="8.5" width="4.5" height="12" rx="1.6" />
    </Svg>
  );
}
function TrainIcon({ color }) {
  return (
    <Svg width={S} height={S} viewBox="0 0 24 24" fill={color}>
      <Rect x="1.5" y="9.5" width="2.6" height="5" rx="1" />
      <Rect x="5" y="6.5" width="3.2" height="11" rx="1.3" />
      <Rect x="8.2" y="11" width="7.6" height="2" />
      <Rect x="15.8" y="6.5" width="3.2" height="11" rx="1.3" />
      <Rect x="19.9" y="9.5" width="2.6" height="5" rx="1" />
    </Svg>
  );
}
function LessonsIcon({ color }) {
  return (
    <Svg width={S} height={S} viewBox="0 0 24 24" fill={color}>
      <Path d="M7 2.5a1 1 0 0 1 2 0V4h6V2.5a1 1 0 0 1 2 0V4.05A4 4 0 0 1 20.5 8v1h-17V8A4 4 0 0 1 7 4.05zM3.5 11h17v6a4 4 0 0 1-4 4h-9a4 4 0 0 1-4-4z" />
    </Svg>
  );
}
// Filled, to sit with the L2 set.
function StudentsIcon({ color }) {
  return (
    <Svg width={S} height={S} viewBox="0 0 24 24" fill={color}>
      <Circle cx="9" cy="8" r="3.8" />
      <Path d="M2.2 19.2c.5-3.7 3.3-6 6.8-6s6.3 2.3 6.8 6a1.2 1.2 0 0 1-1.2 1.3H3.4a1.2 1.2 0 0 1-1.2-1.3z" />
      <Path d="M15.6 4.4a3.6 3.6 0 0 1 0 7.2 5.3 5.3 0 0 0 0-7.2zM17.4 13.6c2.4.6 4 2.6 4.4 5.6a1.2 1.2 0 0 1-1.2 1.3h-2.3a8.4 8.4 0 0 0-.9-6.9z" />
    </Svg>
  );
}
function HomeIcon({ color }) {
  return (
    <Svg width={S} height={S} viewBox="0 0 24 24" fill={color}>
      <Path d="M10.9 3.3a1.7 1.7 0 0 1 2.2 0l7 6.1c.4.3.6.8.6 1.3v8.1a1.9 1.9 0 0 1-1.9 1.9H15a.9.9 0 0 1-.9-.9v-4.3a.9.9 0 0 0-.9-.9h-2.4a.9.9 0 0 0-.9.9v4.3a.9.9 0 0 1-.9.9H5.2a1.9 1.9 0 0 1-1.9-1.9v-8.1c0-.5.2-1 .6-1.3z" />
    </Svg>
  );
}

const ICONS = {
  PROFILE: StatsIcon, TRAIN: TrainIcon, LOG: LessonsIcon,
  // Coach tabs
  STUDENTS: StudentsIcon, DASHBOARD: HomeIcon, CLASS: LessonsIcon,
};
const LABELS = {
  PROFILE: 'Stats', TRAIN: 'Train', LOG: 'Lessons',
  STUDENTS: 'Students', DASHBOARD: 'Home', CLASS: 'Lessons',
};

const GREY = '#8d9099';
const PAD = 7;       // padding 6 + the 1pt rim
const GAP = 2;
const CLOSED = 52;
const OPEN_EXTRA = 15 + S + 8 + 22; // left pad · icon · gap · right pad, around the label
const GLOW_W = 160;
const EASE = Easing.bezier(0.3, 0.7, 0.2, 1);
const DUR = 300;

// The white light under the open tab: a soft radial wash and a bright line.
function Glow() {
  return (
    <>
      <Svg width={GLOW_W} height={BAR_H} style={StyleSheet.absoluteFill}>
        <Defs>
          <RadialGradient id="navGlow" cx={GLOW_W / 2} cy={BAR_H} rx={GLOW_W * 0.48} ry={BAR_H * 0.95} fx={GLOW_W / 2} fy={BAR_H} gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.38" />
            <Stop offset="0.45" stopColor="#FFFFFF" stopOpacity="0.10" />
            <Stop offset="0.78" stopColor="#FFFFFF" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width={GLOW_W} height={BAR_H} fill="url(#navGlow)" />
      </Svg>
      <View style={g.lineGlow}>
        <LinearGradient colors={['rgba(255,255,255,0)', '#FFFFFF', 'rgba(255,255,255,0)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={g.line} />
      </View>
    </>
  );
}

function Tab({ route, on, open, openW, onPress, progress }) {
  const Icon = ICONS[route.name] || StatsIcon;
  const label = LABELS[route.name] || route.name;
  // The width is plain layout, animated by LayoutAnimation (Core Animation, on
  // the UI thread): a JS-driven width stalled while the next screen mounted.
  const width = open ? (openW || CLOSED) : CLOSED;
  return (
    <TouchableOpacity
      activeOpacity={0.8}
      accessibilityRole="tab"
      accessibilityState={{ selected: on }}
      accessibilityLabel={label}
      onPress={onPress}
    >
      <View style={[g.tab, { width }]}>
        <View style={{ width: S, height: S }}>
          <Icon color={GREY} />
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: progress }]}><Icon color="#FFFFFF" /></Animated.View>
        </View>
        {/* The label's glow as a view shadow: an iOS text shadow draws a dark box here. */}
        <Animated.View style={[g.labelGlow, { opacity: progress }]}>
          <Text style={g.label} numberOfLines={1}>{label}</Text>
        </Animated.View>
      </View>
    </TouchableOpacity>
  );
}

export default function DomeTabBar({ state, navigation }) {
  const insets = useSafeAreaInsets();
  const routes = state?.routes ?? [];
  const index = state?.index ?? 0;
  const [asking, setAsking] = useState(false);
  const role = routes.some((r) => r.name === 'STUDENTS' || r.name === 'DASHBOARD') ? 'coach' : 'student';

  // Open widths come from each label's measured width.
  const [labelW, setLabelW] = useState({});
  const openW = (name) => (labelW[name] ? Math.ceil(OPEN_EXTRA + labelW[name]) : null);
  const ready = routes.every((r) => labelW[r.name]);

  // Where the open tab's centre sits, in the bar's own coordinates.
  const centreOf = (i) => {
    let x = PAD;
    for (let j = 0; j < i; j++) x += CLOSED + GAP;
    return x + (openW(routes[i]?.name) || CLOSED) / 2;
  };

  const progress = useRef(routes.map((_, i) => new Animated.Value(i === index ? 1 : 0))).current;
  const glowX = useRef(new Animated.Value(0)).current;
  const glowS = useRef(new Animated.Value(1)).current;
  const glowO = useRef(new Animated.Value(1)).current;
  const [open, setOpen] = useState(index); // the tab drawn open (leads navigation by a frame)
  const placed = useRef(false);
  const last = useRef(index);
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduce).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => sub?.remove?.();
  }, []);

  // Open tab i: widths by LayoutAnimation, fades and the glow on the native driver.
  const openTab = (i) => {
    if (!ready) { setOpen(i); return; }
    const to = centreOf(i) - GLOW_W / 2;
    if (!placed.current) { glowX.setValue(to); placed.current = true; last.current = i; setOpen(i); return; }
    if (last.current === i) { glowX.setValue(to); setOpen(i); return; }
    const dist = Math.abs(centreOf(i) - centreOf(last.current));
    last.current = i;
    if (!reduce) LayoutAnimation.configureNext({ duration: DUR, update: { type: LayoutAnimation.Types.easeInEaseOut } });
    setOpen(i);
    const d = reduce ? 0 : DUR;
    const half = d / 2;
    Animated.parallel([
      ...progress.map((p, j) => Animated.timing(p, { toValue: j === i ? 1 : 0, duration: d, easing: EASE, useNativeDriver: true })),
      Animated.timing(glowX, { toValue: to, duration: d, easing: EASE, useNativeDriver: true }),
      // It stretches on the way (×1.45 one tab, ×1.9 two) and dims a little.
      Animated.sequence([
        Animated.timing(glowS, { toValue: 1 + dist * 0.0075, duration: half, easing: EASE, useNativeDriver: true }),
        Animated.timing(glowS, { toValue: 1, duration: half, easing: EASE, useNativeDriver: true }),
      ]),
      Animated.sequence([
        Animated.timing(glowO, { toValue: dist > 90 ? 0.6 : 0.75, duration: half, useNativeDriver: true }),
        Animated.timing(glowO, { toValue: 1, duration: half, useNativeDriver: true }),
      ]),
    ]).start();
  };

  // Navigation that didn't come from a tap here (a deep link, a back) still opens its tab.
  useEffect(() => {
    if (!ready) return;
    if (!placed.current || index !== last.current) openTab(index);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, ready]);

  return (
    <View pointerEvents="box-none" style={[s.wrap, { bottom: bottomOf(insets) }]}>
      {/* Measures each label once, off screen. */}
      <View style={g.measure} pointerEvents="none">
        {routes.map((r) => (
          <Text
            key={r.key}
            style={g.label}
            onLayout={(e) => { const w = e.nativeEvent.layout.width; setLabelW((m) => (m[r.name] === w ? m : { ...m, [r.name]: w })); }}
          >
            {LABELS[r.name] || r.name}
          </Text>
        ))}
      </View>
      <Glass radius={BAR_H / 2} style={[s.bar, !ready && { opacity: 0 }]} accessibilityRole="tablist">
        <View style={g.clip} pointerEvents="none">
          <Animated.View style={[g.glow, { opacity: glowO, transform: [{ translateX: glowX }, { scaleX: glowS }] }]}>
            <Glow />
          </Animated.View>
        </View>
        {routes.map((route, i) => (
          <Tab
            key={route.key}
            route={route}
            on={index === i}
            open={open === i}
            openW={openW(route.name)}
            progress={progress[i] || new Animated.Value(0)}
            onPress={() => {
              const on = index === i;
              const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!on && !event.defaultPrevented) {
                Haptics.selectionAsync().catch(() => {});
                // The bar starts moving first; the screen switch follows a frame
                // later, so it isn't caught in the LayoutAnimation batch.
                openTab(i);
                requestAnimationFrame(() => navigation.navigate(route.name));
              }
            }}
          />
        ))}
      </Glass>
      <View style={{ flex: 1 }} pointerEvents="none" />
      {/* The assistant (DX-AI-*): same height and baseline as the bar. */}
      <AssistantButton onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); setAsking(true); }} />
      <AssistantSheet visible={asking} role={role} navigation={navigation} onClose={() => setAsking(false)} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, flexDirection: 'row' },
  bar: { height: BAR_H, flexDirection: 'row', alignItems: 'center', gap: GAP, paddingHorizontal: PAD, shadowOpacity: 0.55, shadowRadius: 17, shadowOffset: { width: 0, height: 14 } },
});

const g = StyleSheet.create({
  tab: { height: 48, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 15, overflow: 'hidden' },
  label: { fontFamily: Fonts.semiBold, fontSize: 16, color: '#FFFFFF' },
  labelGlow: { shadowColor: '#FFFFFF', shadowOpacity: 0.55, shadowRadius: 7, shadowOffset: { width: 0, height: 0 } },
  measure: { position: 'absolute', left: -1000, top: 0, opacity: 0, flexDirection: 'row', alignItems: 'flex-start' },
  clip: { ...StyleSheet.absoluteFillObject, borderRadius: BAR_H / 2, overflow: 'hidden' },
  glow: { position: 'absolute', left: 0, top: 0, width: GLOW_W, height: BAR_H },
  lineGlow: { position: 'absolute', left: GLOW_W * 0.34, right: GLOW_W * 0.34, bottom: 0, height: 2, shadowColor: '#FFFFFF', shadowOpacity: 0.9, shadowRadius: 7, shadowOffset: { width: 0, height: 0 } },
  line: { flex: 1, borderRadius: 1 },
});
