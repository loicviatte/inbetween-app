// "More focus points" — the coach's pieces on a student's page (board
// DX-More-CoachDetail): the Bonus card (unlocked points with their progress,
// still-locked ones greyed "Unlocks at 100%") and the setting row that opens
// the Focus points sheet. Nothing here shows unless the server sends the new
// readiness keys / the coach_requests setting columns exist.
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { Fonts } from '../../../theme';
import { Dome } from '../../../theme/dome';
import { DomeCard } from '../../dome';

// A point is done when it has been drilled target times.
export const isDone = (p) => (p.done || 0) >= (p.target || 1);

// "3 of 3 · bonus 1 of 2": base points done of base count · bonus points done of bonus count.
export function coachBonusLine(m, focuses) {
  const base = Array.isArray(focuses) ? focuses : [];
  const baseCount = base.length || m.baseCount;
  const baseDone = base.filter(isDone).length;
  const bonusDone = m.bonus.filter(isDone).length;
  return `${baseDone} of ${baseCount} · bonus ${bonusDone} of ${m.bonus.length}`;
}

function LockIcon({ size = 12, color = Dome.fg3 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <Rect x="5" y="11" width="14" height="10" rx="2" />
      <Path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </Svg>
  );
}

// bonus: [{ focusPointId, name, target, done }] (unlocked); locked: [{ id, name }]
// (read from focus_points); lockedCount: how many wait when their rows aren't
// written yet (the server writes them one session before the base is done).
export function BonusCard({ bonus = [], locked = [], lockedCount = 0 }) {
  const lockedRows = locked.length
    ? locked.map((l) => ({ key: l.id, name: l.name, locked: true }))
    : lockedCount > 0
      ? [{ key: 'locked', name: `${lockedCount} bonus point${lockedCount === 1 ? '' : 's'}`, locked: true }]
      : [];
  const rows = [
    ...bonus.map((b) => ({ key: b.focusPointId, name: b.name, done: b.done || 0, target: b.target || 0 })),
    ...lockedRows,
  ];
  if (!rows.length) return null;
  const lit = bonus.length > 0;
  return (
    <DomeCard style={s.card} contentStyle={s.cardIn}>
      {lit ? <View pointerEvents="none" style={s.bright} /> : null}
      {rows.map((r, i) => {
        const ratio = r.target > 0 ? Math.min(1, r.done / r.target) : 0;
        return (
          <View key={r.key || i}>
            {i > 0 ? <View style={s.line} /> : null}
            <View
              style={s.row}
              accessible
              accessibilityLabel={r.locked ? `${r.name}, bonus, unlocks at 100%` : `${r.name}, bonus, ${r.done} of ${r.target} drilled`}
            >
              <Text style={[s.name, r.locked && { color: Dome.fg2 }]} numberOfLines={2}>{r.name}</Text>
              {r.locked ? (
                <View style={s.lockRow}>
                  <LockIcon />
                  <Text style={s.lockT}>Unlocks at 100%</Text>
                </View>
              ) : (
                <View style={s.barRow}>
                  <View style={s.track}><View style={[s.fill, { width: `${ratio * 100}%` }]} /></View>
                  <Text style={[s.of, r.target > 0 && r.done >= r.target && { color: Dome.fg1 }]}>{`${r.done} of ${r.target}`}</Text>
                </View>
              )}
            </View>
          </View>
        );
      })}
    </DomeCard>
  );
}

// The setting, as the row reads it: "Starts with 3 focus points" / "Automatic · up to 5".
export function settingLines(setting) {
  if (!setting) return null;
  const manual = setting.mode === 'manual' && setting.count != null;
  const n = manual ? setting.count : setting.level;
  return {
    title: `Starts with ${n} focus point${n === 1 ? '' : 's'}`,
    sub: manual ? `I choose · ${setting.count} each lesson` : `Automatic · up to ${setting.ceiling}`,
  };
}

export function FocusSettingRow({ setting, onPress, style }) {
  const t = settingLines(setting);
  if (!t) return null;
  return (
    <DomeCard style={[s.setCard, style]} contentStyle={s.setIn} onPress={onPress} accessibilityLabel={`${t.title}. ${t.sub}. Change`}>
      <View style={s.setText}>
        <Text style={s.setT} numberOfLines={1}>{t.title}</Text>
        <Text style={s.setS} numberOfLines={1}>{t.sub}</Text>
      </View>
      <View style={s.circle}>
        <Svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M9 6l6 6-6 6" />
        </Svg>
      </View>
    </DomeCard>
  );
}

const s = StyleSheet.create({
  card: { marginHorizontal: 16 },
  cardIn: { paddingVertical: 4 },
  bright: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderRadius: Dome.radiusCard, borderWidth: 1, borderColor: 'rgba(255,255,255,0.58)' },
  row: { paddingVertical: 14, paddingHorizontal: 20 },
  name: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  track: { flex: 1, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2, backgroundColor: '#FFFFFF' },
  of: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  lockRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  lockT: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg3 },
  line: { height: 1, marginHorizontal: 20, backgroundColor: 'rgba(255,255,255,0.10)' },

  setCard: { marginTop: 10, marginHorizontal: 16 },
  setIn: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 16, paddingBottom: 16, paddingLeft: 20, paddingRight: 16 },
  setText: { flex: 1, minWidth: 0, gap: 2 },
  setT: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  setS: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  circle: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
});
