// The student tab bar of the Dome redesign: a floating glass pill at the
// bottom-left holding Stats · Train · Lessons as icons, the open tab a white
// lozenge. Screens leave useDomeTabBarSpace() free at their foot.
import React from 'react';
import { View, TouchableOpacity, StyleSheet } from 'react-native';
import Svg, { Rect, Path } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Glass } from './index';
import { Dome } from '../../theme/dome';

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

function LessonsIcon({ color }) {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Rect x="3.5" y="5" width="17" height="15.5" rx="3.5" />
      <Path d="M3.5 10.5h17M8 3v4M16 3v4" />
    </Svg>
  );
}

const ICONS = { PROFILE: StatsIcon, TRAIN: TrainIcon, LOG: LessonsIcon };
const LABELS = { PROFILE: 'Stats', TRAIN: 'Train', LOG: 'Lessons' };

export default function DomeTabBar({ state, navigation }) {
  const insets = useSafeAreaInsets();
  const routes = state?.routes ?? [];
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
              <Icon color={on ? '#000000' : Dome.link} />
            </TouchableOpacity>
          );
        })}
      </Glass>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, flexDirection: 'row' },
  bar: { height: BAR_H, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, shadowOpacity: 0.55, shadowRadius: 17, shadowOffset: { width: 0, height: 14 } },
  tab: { width: 60, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: '#FFFFFF' },
});
