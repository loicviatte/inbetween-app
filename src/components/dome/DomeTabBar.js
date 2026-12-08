// The tab bar of the Dome redesign: a floating glass pill at the bottom-left
// holding the tabs as icons, the open tab a white lozenge. Students: Stats ·
// Train · Lessons; coaches: Students · Home · Lessons (icons picked by route
// name). Screens leave useDomeTabBarSpace() free at their foot.
import React, { useState } from 'react';
import { View, TouchableOpacity, StyleSheet } from 'react-native';
import Svg, { Rect, Path, Circle } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Glass } from './index';
import { Dome } from '../../theme/dome';
import { AssistantButton, AssistantSheet } from './AssistantSheet';

const BAR_H = 60;

function bottomOf(insets) {
  return Math.max(insets.bottom - 8, 14);
}

export function useDomeTabBarSpace() {
  const insets = useSafeAreaInsets();
  return BAR_H + bottomOf(insets) + 14;
}

function StatsIcon({ color }) {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill={color}>
      <Rect x="3.5" y="12" width="4.5" height="8.5" rx="1.6" />
      <Rect x="9.75" y="4" width="4.5" height="16.5" rx="1.6" />
      <Rect x="16" y="8.5" width="4.5" height="12" rx="1.6" />
    </Svg>
  );
}

function TrainIcon({ color }) {
  return (
    <Svg width={26} height={26} viewBox="0 0 24 24" fill={color}>
      <Rect x="1.5" y="9.5" width="2.6" height="5" rx="1" />
      <Rect x="5" y="6.5" width="3.2" height="11" rx="1.3" />
      <Rect x="8.2" y="11" width="7.6" height="2" />
      <Rect x="15.8" y="6.5" width="3.2" height="11" rx="1.3" />
      <Rect x="19.9" y="9.5" width="2.6" height="5" rx="1" />
    </Svg>
  );
}

// Stroke icons draw a touch bolder on the open tab (2 vs 1.8), as designed.
function LessonsIcon({ color, on }) {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={on ? 2 : 1.8} strokeLinecap="round" strokeLinejoin="round">
      <Rect x="3.5" y="5" width="17" height="15.5" rx="3.5" />
      <Path d="M3.5 10.5h17M8 3v4M16 3v4" />
    </Svg>
  );
}

function StudentsIcon({ color, on }) {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={on ? 2 : 1.8} strokeLinecap="round" strokeLinejoin="round">
      <Circle cx="9" cy="8.5" r="3.4" />
      <Path d="M2.8 19.5c.6-3.3 3.1-5.2 6.2-5.2s5.6 1.9 6.2 5.2M16 5.4a3.3 3.3 0 0 1 0 6.2M18.2 14.8c1.7.8 2.8 2.4 3.1 4.7" />
    </Svg>
  );
}

// Home: filled on its own tab, an outline elsewhere.
function HomeIcon({ color, on }) {
  if (!on) {
    return (
      <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round">
        <Path d="M4.2 10.4L12 3.8l7.8 6.6v8.3a1.6 1.6 0 0 1-1.6 1.6h-3.6v-5.6H9.4v5.6H5.8a1.6 1.6 0 0 1-1.6-1.6z" />
      </Svg>
    );
  }
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill={color}>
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

export default function DomeTabBar({ state, navigation }) {
  const insets = useSafeAreaInsets();
  const routes = state?.routes ?? [];
  const [asking, setAsking] = useState(false);
  const role = routes.some((r) => r.name === 'STUDENTS' || r.name === 'DASHBOARD') ? 'coach' : 'student';
  return (
    <View pointerEvents="box-none" style={[s.wrap, { bottom: bottomOf(insets) }]}>
      <Glass radius={BAR_H / 2} style={s.bar} accessibilityRole="tablist">
        {routes.map((route, i) => {
          const on = state.index === i;
          const Icon = ICONS[route.name] || StatsIcon;
          return (
            <TouchableOpacity
              key={route.key}
              activeOpacity={0.75}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={LABELS[route.name] || route.name}
              style={[s.tab, on && s.tabOn]}
              onPress={() => {
                const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!on && !event.defaultPrevented) {
                  Haptics.selectionAsync().catch(() => {});
                  navigation.navigate(route.name);
                }
              }}
            >
              <Icon color={on ? '#000000' : Dome.link} on={on} />
            </TouchableOpacity>
          );
        })}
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
  bar: { height: BAR_H, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, shadowOpacity: 0.55, shadowRadius: 17, shadowOffset: { width: 0, height: 14 } },
  tab: { width: 60, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: '#FFFFFF' },
});
