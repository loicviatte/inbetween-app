// The coach home's clip chip (board DT-ClipChip "Clip icon · states", placed as
// on DC-CoachHome): a small clip glyph whose outline fills with the battery, and
// the battery %. States: connected · full · recording (red dot) · syncing
// (turning ring, sync spec 2026-12) · low (red) · off (dashed glyph + "Off").
// Priorities: off beats everything; recording beats syncing (one indicator at a
// time); low only recolours and combines with recording / syncing.
// 44 pt tap target; tap opens My clip.
//
// <ClipChip> is presentational. <HomeClipChip> wires it to the LA367 engine:
// shown only for LA367 accounts with a paired clip, and keeps the clip
// connected (La367.watch) only while it is on screen and the app is active.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, FeGaussianBlur, Filter, G, Path } from 'react-native-svg';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import * as La367 from 'la367-mic';
import { supabase } from '../services/supabase/client';
import { isLa367Enabled, subscribeLa367, getLa367Jobs } from '../services/la367';
import { LOW_BATTERY_PERCENT, SYNC_SPINNER_PERIOD_MS } from '../constants/clipSync';

const GOLD = '#f0c24a';
const RED_ARC = '#ff6b5e';
const RED_TEXT = '#ff8f80';
const MUTED = '#858890';

// The board's glyph (viewBox 0 0 20 26): a 14×21 capsule drawn from the
// bottom centre, clockwise (left side up, over the top, right side down).
const D = 'M9 23 H9 A7 7 0 0 1 2 16 V8 A7 7 0 0 1 16 8 V16 A7 7 0 0 1 9 23 Z';
const LEN = 16 + 14 * Math.PI; // two 8 pt sides + a full 7 pt-radius circle
const NUB = 'M18.4 9.5v3.4';
// The SVG is drawn with a margin so the glow (drop-shadow 0 0 3px) is not clipped.
const P = 6;

let gid = 0;

function Glyph({ state, battery, low }) {
  const id = useMemo(() => `cc${++gid}`, []);
  const off = state === 'off';
  const color = low ? RED_ARC : GOLD;
  const pct = Math.max(0, Math.min(100, battery ?? 0));
  const dash = [(pct / 100) * LEN, LEN];
  const showArc = !off && battery != null && pct > 0;
  return (
    <Svg width={20 + 2 * P} height={26 + 2 * P} viewBox={`${-P} ${-P} ${20 + 2 * P} ${26 + 2 * P}`} style={s.glyph}>
      <Defs>
        {/* drop-shadow(0 0 3px) = a Gaussian blur of σ 3 under the stroke (a filter drop-shadow length is σ itself) */}
        <Filter id={`${id}b`} filterUnits="userSpaceOnUse" x={-P} y={-P} width={20 + 2 * P} height={26 + 2 * P}>
          <FeGaussianBlur stdDeviation={3} />
        </Filter>
      </Defs>
      {off ? (
        <>
          <Path d={D} fill="none" stroke={MUTED} strokeWidth={1.6} strokeDasharray={[2.2, 2.6]} />
          <Path d={NUB} fill="none" stroke={MUTED} strokeWidth={1.6} strokeLinecap="round" />
        </>
      ) : (
        <>
          <Path d={D} fill="none" stroke="rgba(255,255,255,0.32)" strokeWidth={1.6} />
          {showArc ? (
            <G>
              <Path d={D} fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeDasharray={dash} filter={`url(#${id}b)`} />
              <Path d={D} fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeDasharray={dash} />
            </G>
          ) : null}
          <Path d={NUB} fill="none" stroke="rgba(255,255,255,0.6)" strokeWidth={1.6} strokeLinecap="round" />
        </>
      )}
    </Svg>
  );
}

// 6 pt red dot with box-shadow 0 0 8px 2px rgba(255,77,77,0.8): a 10 pt disc
// (6 + 2×2 spread) blurred σ 4, under the dot.
const DOT_P = 12;
function RecDot() {
  const id = useMemo(() => `cd${++gid}`, []);
  const W = 6 + 2 * DOT_P;
  return (
    <Svg width={W} height={W} viewBox={`${-DOT_P} ${-DOT_P} ${W} ${W}`} style={s.dot}>
      <Defs>
        <Filter id={`${id}b`} filterUnits="userSpaceOnUse" x={-DOT_P} y={-DOT_P} width={W} height={W}>
          <FeGaussianBlur stdDeviation={4} />
        </Filter>
      </Defs>
      <Circle cx={3} cy={3} r={5} fill="rgba(255,77,77,0.8)" filter={`url(#${id}b)`} />
      <Circle cx={3} cy={3} r={3} fill="#ff4d4d" />
    </Svg>
  );
}

// 12 × 12 ring: grey circle 1.6 + a gold quarter arc 1.8 turning once every
// SYNC_SPINNER_PERIOD_MS at constant speed; still under Reduce Motion.
function SyncRing() {
  const spin = useRef(new Animated.Value(0)).current;
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((r) => { if (alive) setReduce(!!r); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (r) => setReduce(!!r));
    return () => { alive = false; sub?.remove?.(); };
  }, []);
  useEffect(() => {
    if (reduce) { spin.setValue(0); return undefined; }
    const a = Animated.loop(Animated.timing(spin, { toValue: 1, duration: SYNC_SPINNER_PERIOD_MS, easing: Easing.linear, useNativeDriver: true }));
    a.start();
    return () => a.stop();
  }, [reduce, spin]);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const r = 5.1; // (12 - 1.8) / 2
  const q = (2 * Math.PI * r) / 4;
  return (
    <Animated.View style={{ width: 12, height: 12, transform: [{ rotate }] }}>
      <Svg width={12} height={12} viewBox="0 0 12 12">
        <Circle cx={6} cy={6} r={r} fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth={1.6} />
        <Circle cx={6} cy={6} r={r} fill="none" stroke={GOLD} strokeWidth={1.8} strokeLinecap="round"
          strokeDasharray={[q, 2 * Math.PI * r]} transform="rotate(-90 6 6)" />
      </Svg>
    </Animated.View>
  );
}

export function clipChipLabel(state, battery, low = false) {
  if (state === 'off') return 'Clip not connected';
  if (state === 'failed') return 'A lesson is still on the clip. Open My clip to sync it again';
  const pct = battery != null ? Math.round(battery) : null;
  if (low && pct != null && state !== 'recording' && state !== 'syncing') return `Clip battery low, ${pct} percent`;
  const bat = pct != null ? `, battery ${pct} percent${low ? ', low' : ''}` : '';
  if (state === 'recording') return `Clip recording${bat}`;
  if (state === 'syncing') return `Clip syncing lessons${bat}`;
  return `Clip connected${bat}`;
}

export default function ClipChip({ state = 'connected', battery = null, low: lowProp, onPress, style }) {
  const off = state === 'off';
  // `low` may come as its own flag (it combines with recording / syncing) or as the state.
  const low = !off && (lowProp ?? (state === 'low' || (battery != null && battery <= LOW_BATTERY_PERCENT)));
  const failed = state === 'failed';
  const label = off ? 'Off' : failed ? 'Retry' : battery != null ? `${Math.round(battery)}%` : '';
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole="button"
      accessibilityLabel={clipChipLabel(state, battery, low)}
      style={({ pressed }) => [s.chip, pressed && { opacity: 0.7 }, style]}
    >
      <Glyph state={state} battery={battery} low={low} />
      {state === 'recording' ? <RecDot /> : state === 'syncing' ? <SyncRing /> : null}
      {label ? (
        <Text
          style={[s.pct, off && { color: MUTED }, (low || failed) && { color: RED_TEXT }]}
          allowFontScaling={false}
          numberOfLines={1}
        >
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** Is a lesson's recording still on its way from the clip to the server (phase 1)? */
export function isClipSyncing(st, jobs) {
  const p = st?.lesson?.phase;
  if (p === 'failed') return false; // stopped: nothing is moving until a retry
  if (p === 'recovering' || p === 'outOfReach' || p === 'waitingStop') return true;
  return (jobs || []).some((j) => j.stage === 'stopped' || j.stage === 'uploading' || j.stage === 'uploadFailed');
}

/** state from the engine's La367State (see modules/la367-mic) + the upload jobs. */
export function clipChipState(st, jobs) {
  if (!st?.connected) return 'off';
  if (st.micRecording) return 'recording';
  if (st.lesson?.phase === 'failed') return 'failed';
  if (isClipSyncing(st, jobs)) return 'syncing';
  const b = st.battery;
  if (b != null && b <= LOW_BATTERY_PERCENT) return 'low';
  if (b != null && b >= 100) return 'full';
  return 'connected';
}

// ── Live, on the coach home header ──────────────────────────────────────────
// `active`: Home is the selected tab. The header lives above the tabs, so
// "Home focused" = this stack screen is focused (no pushed screen over it) AND
// Home is the selected tab.
export function HomeClipChip({ active = true, style }) {
  const navigation = useNavigation();
  const focused = useIsFocused();
  const [enabled, setEnabled] = useState(false);
  const [st, setSt] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');

  // Only LA367 accounts (local session, no network).
  useEffect(() => {
    let alive = true;
    supabase.auth.getSession()
      .then(({ data }) => { if (alive) setEnabled(isLa367Enabled(data?.session?.user)); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (a) => setAppActive(a === 'active'));
    return () => sub.remove();
  }, []);

  // Live state: read now, on every engine event, and on each return to Home
  // (pairing / forgetting happens on other screens).
  const visible = enabled && active && focused;
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    const read = () => {
      La367.getState().then((x) => { if (alive) setSt(x); }).catch(() => {});
      getLa367Jobs().then((j) => { if (alive) setJobs(j); }).catch(() => {});
    };
    read();
    const unsub = subscribeLa367(read);
    return () => { alive = false; unsub(); };
  }, [enabled, visible]);

  // Keep the clip connected only while the chip is on screen and the app is in
  // the foreground. watch() is counted: every true gets its false.
  const paired = !!st?.paired;
  const watching = visible && appActive && paired;
  useEffect(() => {
    if (!watching) return undefined;
    La367.watch(true).catch(() => {});
    return () => { La367.watch(false).catch(() => {}); };
  }, [watching]);

  if (!enabled || !paired || !active) return null;
  const state = clipChipState(st, jobs);
  const battery = st?.battery ?? null;
  return (
    <ClipChip
      state={state}
      battery={battery}
      low={state !== 'off' && battery != null && battery <= LOW_BATTERY_PERCENT}
      onPress={() => navigation.navigate('La367')}
      style={style}
    />
  );
}

const s = StyleSheet.create({
  // <a>: height 44, min-width 44, padding 0 4, inline-flex centre, gap 6.
  chip: { height: 44, minWidth: 44, paddingHorizontal: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, flexShrink: 0 },
  glyph: { width: 20 + 2 * P, height: 26 + 2 * P, margin: -P },
  dot: { margin: -DOT_P },
  pct: { fontFamily: 'Outfit-Medium', fontSize: 14, color: '#FFFFFF', fontVariant: ['tabular-nums'] },
});
