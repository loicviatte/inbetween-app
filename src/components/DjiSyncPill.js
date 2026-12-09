// ───────────────────────────────────────────────────────────────────────
// DjiSyncPill — the compact sync-status pill that lives in the coach header
// (between the notifications button and the avatar). Four states, all driven
// by DjiSyncContext; tapping any of them opens the full-screen flow on the
// screen that matches the current phase:
//
//   Sync files  (red dot)  — files waiting; opens Connect
//   Syncing nn% (gold ring) — import running; opens Importing
//   Synced      (green dot) — done (sticky until tapped / app restart); opens Complete
//   Sync error  (red dot)  — failed; opens the typed error screen
// Drawn as a Dome glass pill, 44pt like the header's other buttons.
//
// Returns null when there's nothing to show, so the header collapses cleanly.
// ───────────────────────────────────────────────────────────────────────

import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import Svg, { Circle } from 'react-native-svg';
import { Fonts } from '../theme';
import { Dome } from '../theme/dome';
import { Glass } from './dome';
import { useDjiSync } from '../context/DjiSyncContext';

const RING_C = 2 * Math.PI * 8;

// The status colour of the little round icon (always beside its word).
const TONE = {
  'sync-files': Dome.danger,
  syncing: Dome.gold,
  done: Dome.success,
  error: Dome.danger,
};

export default function DjiSyncPill() {
  const sync = useDjiSync();
  if (!sync) return null;

  const { pillState, progressPct, openFlow } = sync;
  if (!pillState || pillState === 'hidden') return null;

  const label =
    pillState === 'sync-files'
      ? 'Sync files'
      : pillState === 'syncing'
      ? 'Syncing'
      : pillState === 'done'
      ? 'Synced'
      : 'Sync error';

  const pct = Math.max(0, Math.min(100, Math.round(progressPct)));
  const dash = `${(pct / 100) * RING_C} ${RING_C}`;

  return (
    <TouchableOpacity
      style={s.wrap}
      activeOpacity={0.85}
      onPress={openFlow}
      accessibilityRole="button"
      accessibilityLabel={`DJI mic sync: ${label}`}
    >
      <Glass radius={22} style={s.pill}>
        {pillState === 'syncing' ? (
          <View style={s.ring}>
            <Svg width={28} height={28} viewBox="0 0 20 20" style={{ transform: [{ rotate: '-90deg' }] }}>
              <Circle cx="10" cy="10" r="8" stroke="rgba(255,255,255,0.16)" strokeWidth="1.8" fill="none" />
              <Circle
                cx="10"
                cy="10"
                r="8"
                stroke={Dome.gold}
                strokeWidth="1.8"
                fill="none"
                strokeLinecap="round"
                strokeDasharray={dash}
              />
            </Svg>
            <Text style={s.ringPct}>{pct}</Text>
          </View>
        ) : (
          <View style={[s.ic, { backgroundColor: TONE[pillState] }]}>
            <Ionicons
              name={
                pillState === 'sync-files'
                  ? 'arrow-up'
                  : pillState === 'done'
                  ? 'checkmark'
                  : 'alert'
              }
              size={15}
              color={Dome.bg}
            />
          </View>
        )}
        <Text style={s.lbl} numberOfLines={1}>
          {label}
        </Text>
      </Glass>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', marginHorizontal: 10 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    paddingLeft: 8,
    paddingRight: 16,
  },
  ic: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  ring: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  ringPct: {
    position: 'absolute',
    fontFamily: Fonts.medium,
    fontSize: 9.5,
    color: Dome.fg1,
    includeFontPadding: false,
  },
  lbl: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1 },
});
