// Start a lesson: the pieces every step of it is built from — top bar, the
// readiness hero, section heads, the check card (focus rows, question rows),
// the activity timeline, the list rows of the picker, the foot (gold Start,
// then the running timer with End lesson) and the popups. Dome (dark) look:
// glass and cool cards over the near-black ground.

import React, { useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity, Pressable, StyleSheet, Animated, Easing } from 'react-native';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { Fonts } from '../../theme';
import { Dome } from '../../theme/dome';
import { Glass, DomeCard, BackPill } from '../dome';

export const L = {
  INK: Dome.fg1, // text
  INK_62: Dome.fg2,
  LINE: Dome.hairline,
  PAGE: Dome.bg,
  GOLD: Dome.gold,
  GOLD_INK: Dome.goldSoft,
  CREAM: Dome.goldWash,
  RED: Dome.danger,
  RED_DOT: Dome.danger,
  RED_BTN: '#C0442D', // reads as red on the dark running bar
  GREEN: Dome.success,
  NAVY: Dome.blueSoft,
};

export function initialsOf(name) {
  const w = (name || '').trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] || '?') + (w[1]?.[0] || '')).toUpperCase();
}

// Dates come from one place for the whole app (see utils/dates), and are
// re-exported here so the coach kit stays a single import.
import { daysAgo, dayLabel, dateLabel } from '../../utils/dates';

export { daysAgo, dayLabel, dateLabel };
// "since Mon 8 Sep", "since yesterday", "today"; no date → "in the last 7 days".
export function sincePhrase(date) {
  if (!date) return 'in the last 7 days';
  const n = daysAgo(date);
  if (n <= 0) return 'today';
  if (n === 1) return 'since yesterday';
  return `since ${dayLabel(date)}`;
}
export function askedLabel(date) {
  if (!date) return 'Asked';
  const n = daysAgo(date);
  if (n <= 0) return 'Asked today';
  if (n === 1) return 'Asked yesterday';
  return `Asked ${dayLabel(date)}`;
}

// ── Avatar ───────────────────────────────────────────────────────────────────
export function Avatar({ name, photoUrl, size = 36, dim }) {
  return (
    <View style={[{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden' }, dim && { opacity: 0.5 }]}>
      {photoUrl ? (
        <Image source={{ uri: photoUrl }} style={StyleSheet.absoluteFill} />
      ) : (
        <View style={st.avFill}>
          <Text style={[st.avT, { fontSize: Math.round(size * 0.33) }]}>{initialsOf(name)}</Text>
        </View>
      )}
    </View>
  );
}

// ring: the colour behind the pair (white in a card, the page in the top bar).
export function PairAvatars({ a, b, size = 36, ring = '#171a21' }) {
  return (
    <View style={{ flexDirection: 'row' }}>
      <Avatar name={a?.name} photoUrl={a?.avatarUrl || a?.photoUrl} size={size} />
      <View style={{ marginLeft: -size * 0.35, borderRadius: size / 2, borderWidth: 2, borderColor: ring }}>
        <Avatar name={b?.name} photoUrl={b?.avatarUrl || b?.photoUrl} size={size - 4} />
      </View>
    </View>
  );
}

// ── Top bar ──────────────────────────────────────────────────────────────────
export function TopBar({ icon = 'chevron-back', onBack, title, sub, right, backLabel = 'Back' }) {
  return (
    <View style={st.top}>
      {onBack ? (
        icon === 'chevron-back' ? (
          <BackPill label={backLabel} onPress={onBack} />
        ) : (
          <TouchableOpacity onPress={onBack} activeOpacity={0.75} accessibilityRole="button" accessibilityLabel={backLabel}>
            <Glass radius={22} style={st.ib}>
              <Ionicons name={icon} size={20} color={Dome.fg1} />
            </Glass>
          </TouchableOpacity>
        )
      ) : null}
      <View style={st.hd}>
        {!!title && <Text style={st.hdT} numberOfLines={1}>{title}</Text>}
        {!!sub && <Text style={st.hdS} numberOfLines={1}>{sub}</Text>}
      </View>
      {right}
    </View>
  );
}

// ── Gauge ────────────────────────────────────────────────────────────────────
export function Gauge({ percent, dark }) {
  const p = Math.max(0, Math.min(100, percent || 0));
  return (
    <View style={[st.gauge, dark && st.gaugeDark]}>
      <View style={[st.gaugeFill, { width: `${p}%` }]} />
      {Array.from({ length: 9 }).map((_, i) => (
        <View key={i} style={[st.gaugeNotch, dark && { backgroundColor: L.INK }, { left: `${(i + 1) * 10}%` }]} />
      ))}
    </View>
  );
}

// ── The dark hero ────────────────────────────────────────────────────────────
// big: the gold figure ('50' + '%'), or null for a dash. figures: [{ value, unit, label }].
export function Hero({ big, unit = '%', title, label, gauge, children, figures }) {
  return (
    <DomeCard tone="warm" style={st.heroWrap} contentStyle={st.hero}>
      <View style={st.heroL1}>
        <View style={st.heroPc}>
          <Text style={st.heroPcN}>{big == null ? '—' : big}</Text>
          {big != null && !!unit && <Text style={st.heroPcU}>{unit}</Text>}
        </View>
        <View style={st.heroNm}>
          <Text style={st.heroT} numberOfLines={2}>{title}</Text>
          {!!label && <Text style={st.heroLb}>{label}</Text>}
        </View>
      </View>
      {gauge != null && <Gauge percent={gauge} dark />}
      {!!children && <Text style={st.heroP}>{children}</Text>}
      {!!figures?.length && (
        <View style={st.heroFig}>
          {figures.map((f, i) => (
            <View key={f.label} style={[st.heroFigCell, i > 0 && st.heroFigLine]}>
              <Text style={st.heroFigN}>
                {f.value}
                {!!f.unit && <Text style={st.heroFigU}>{f.unit}</Text>}
              </Text>
              <Text style={st.heroFigL} numberOfLines={1}>{f.label}</Text>
            </View>
          ))}
        </View>
      )}
    </DomeCard>
  );
}
export const HeroStrong = ({ children }) => <Text style={st.heroStrong}>{children}</Text>;
export const HeroAlert = ({ children }) => <Text style={st.heroAlert}>{children}</Text>;

// ── Section head ─────────────────────────────────────────────────────────────
export function SectionHead({ title, right }) {
  return (
    <View style={st.sh}>
      <Text style={st.shT}>{title}</Text>
      {!!right && <Text style={st.shR} numberOfLines={1}>{right}</Text>}
    </View>
  );
}

export function Card({ children, style }) {
  return <DomeCard tone="cool" style={style} contentStyle={st.card}>{children}</DomeCard>;
}

// ── A focus to check ─────────────────────────────────────────────────────────
export function TierChip({ tier }) {
  const crit = tier === 'critical';
  const label = tier === 'critical' ? 'Critical' : tier === 'important' ? 'Important' : tier === 'supporting' ? 'Supporting' : 'Focus';
  return (
    <View style={[st.chip, crit && st.chipCrit, tier === 'supporting' && st.chipSupp]}>
      <Text style={[st.chipT, crit && { color: L.RED }, tier === 'supporting' && { color: L.INK_62 }]}>{label}</Text>
    </View>
  );
}

export function CheckRow({ first, name, tier, meta, done, onPress, disabled, verdict }) {
  const notYet = verdict === 'not_yet';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [st.it, !first && st.itLine, pressed && !disabled && { backgroundColor: 'rgba(255,255,255,0.04)' }]}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: !!done, disabled: !!disabled }}
    >
      <View style={[st.tk, done && st.tkDone, notYet && st.tkNotYet]}>
        {notYet
          ? <Ionicons name="refresh" size={11} color="#FFFFFF" />
          : <Ionicons name="checkmark" size={12} color={done ? '#FFFFFF' : 'rgba(255,255,255,0.3)'} />}
      </View>
      <View style={st.itBd}>
        <Text style={[st.itT, done && st.itTDone]} numberOfLines={2}>{name}</Text>
        <View style={st.itMetaRow}>
          {!!tier && <TierChip tier={tier} />}
          {!!meta && <Text style={st.itMeta} numberOfLines={1}>{meta}</Text>}
        </View>
      </View>
    </Pressable>
  );
}

export function QuestionRow({ first, text, meta, answered, onPress, onAnswer, disabled }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [st.it, st.itQ, !first && st.itLine, pressed && { backgroundColor: 'rgba(255,255,255,0.04)' }]}
      accessibilityRole="button" accessibilityLabel={`Question: ${text}`}>
      <Text style={st.qm}>“</Text>
      <View style={st.itBd}>
        <Text style={st.itT} numberOfLines={3}>{text}</Text>
        {!!meta && <Text style={st.itMeta} numberOfLines={1}>{meta}</Text>}
      </View>
      {onAnswer ? (
        <TouchableOpacity onPress={onAnswer} disabled={disabled} style={[st.vb, answered && st.vbDone, disabled && { opacity: 0.4 }]}
          activeOpacity={0.75} accessibilityRole="button" accessibilityState={{ checked: !!answered, disabled: !!disabled }}>
          <Text style={[st.vbT, answered && { color: Dome.success }]}>{answered ? 'Answered' : 'Answer'}</Text>
        </TouchableOpacity>
      ) : null}
    </Pressable>
  );
}

export function CardLabel({ children }) {
  return <Text style={st.qh}>{children}</Text>;
}

// ── Activity timeline ────────────────────────────────────────────────────────
export function TimelineRow({ first, last, label, title, detail, lesson, onPress }) {
  const body = (
    <>
      <View style={st.tlLine}>
        <View style={[st.tlSeg, first && { backgroundColor: 'transparent' }]} />
        {lesson ? <View style={st.tlHalo}><View style={st.tlDotLesson} /></View> : <View style={st.tlDot} />}
        <View style={[st.tlSeg, (last || lesson) && { backgroundColor: 'transparent' }]} />
      </View>
      <View style={[st.tlBody, lesson && { paddingBottom: 6 }]}>
        <Text style={[st.tlLabel, lesson && { color: L.GOLD_INK }]}>{label}</Text>
        <Text style={lesson ? st.tlTitleLesson : st.tlTitle} numberOfLines={2}>{title}</Text>
        {!!detail && <Text style={st.tlDetail}>{detail}</Text>}
      </View>
    </>
  );
  if (!onPress) return <View style={st.tlRow}>{body}</View>;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [st.tlRow, pressed && { opacity: 0.7 }]} accessibilityRole="button">
      {body}
      <Ionicons name="chevron-forward" size={13} color={Dome.muted} style={{ alignSelf: 'center' }} />
    </Pressable>
  );
}

// ── Picker rows ──────────────────────────────────────────────────────────────
export function PickRow({ first, avatar, name, meta, metaTone, right, dim, onPress }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [st.pr, !first && st.itLine, dim && { opacity: 0.5 }, pressed && { backgroundColor: 'rgba(255,255,255,0.04)' }]}
      accessibilityRole="button">
      {avatar}
      <View style={st.itBd}>
        <Text style={st.prName} numberOfLines={1}>{name}</Text>
        {!!meta && <Text style={[st.itMeta, metaTone === 'gold' && { color: L.GOLD_INK, fontFamily: Fonts.semiBold }]} numberOfLines={1}>{meta}</Text>}
      </View>
      {right}
      <Ionicons name="chevron-forward" size={13} color={Dome.muted} />
    </Pressable>
  );
}

export function Percent({ value }) {
  if (value == null) return <Text style={[st.prPct, { color: Dome.muted }]}>—</Text>;
  return <Text style={st.prPct}>{value}<Text style={st.prPctU}>%</Text></Text>;
}

// ── Underline tabs (Solo · Couple) ───────────────────────────────────────────
export function Tabs({ items, value, onChange, right }) {
  return (
    <View style={st.tabs}>
      {items.map(([key, label]) => (
        <TouchableOpacity key={key} style={[st.tab, value === key && st.tabOn]} onPress={() => onChange(key)} activeOpacity={0.7}
          accessibilityRole="tab" accessibilityState={{ selected: value === key }}>
          <Text style={[st.tabT, value === key && { color: L.INK }]}>{label}</Text>
        </TouchableOpacity>
      ))}
      {!!right && <Text style={st.tabsR}>{right}</Text>}
    </View>
  );
}

// ── Foot: Start, then the running timer with End lesson ─────────────────────
function PulseDot() {
  const v = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 0.35, duration: 800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(v, { toValue: 1, duration: 800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [v]);
  return <Animated.View style={[st.liveDot, { opacity: v }]} />;
}

export function StartFoot({ label = 'Start', icon = 'play', disabled, onPress, bottom = 0 }) {
  return (
    <View style={[st.foot, { paddingBottom: 14 + bottom }]} pointerEvents="box-none">
      <LinearGradient colors={['rgba(5,7,11,0)', Dome.bg]} locations={[0, 0.34]} style={StyleSheet.absoluteFill} pointerEvents="none" />
      <TouchableOpacity style={[st.goWrap, disabled && { opacity: 0.45 }]} onPress={onPress} disabled={disabled} activeOpacity={0.88} accessibilityRole="button">
        <LinearGradient colors={[Dome.goldTop, Dome.gold]} style={st.go}>
          <View pointerEvents="none" style={st.goRim} />
          {!!icon && <Ionicons name={icon} size={17} color={Dome.onGold} />}
          <Text style={st.goT}>{label}</Text>
        </LinearGradient>
      </TouchableOpacity>
    </View>
  );
}

export function RunningFoot({ time, source, onEnd, bottom = 0 }) {
  return (
    <View style={[st.foot, { paddingBottom: 14 + bottom }]} pointerEvents="box-none">
      <LinearGradient colors={['rgba(5,7,11,0)', Dome.bg]} locations={[0, 0.34]} style={StyleSheet.absoluteFill} pointerEvents="none" />
      <Glass radius={30} style={st.live} accessibilityRole="timer" accessibilityLabel={`Lesson running, ${time}`}>
        <PulseDot />
        <Text style={st.liveTime}>{time}</Text>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={st.liveLabel} numberOfLines={1}>Lesson running</Text>
          {!!source && <Text style={st.liveSource} numberOfLines={1}>{source}</Text>}
        </View>
        <TouchableOpacity style={st.liveEnd} onPress={onEnd} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="End lesson">
          <View style={st.liveEndIcon} />
          <Text style={st.liveEndT}>End</Text>
        </TouchableOpacity>
      </Glass>
    </View>
  );
}

// ── Popups ───────────────────────────────────────────────────────────────────
// A centred card over a dim backdrop. `onDismiss` null = the coach must answer.
export function Popup({ icon, title, children, actions, onDismiss }) {
  return (
    <Pressable style={st.popBackdrop} onPress={onDismiss || undefined} accessibilityViewIsModal>
      <Pressable style={st.popWrap} onPress={() => {}}>
        <View style={st.popCard}>
          {!!icon && (
            <Glass radius={22} style={st.popIcon}>
              <Ionicons name={icon} size={20} color={Dome.gold} />
            </Glass>
          )}
          <Text style={st.popTitle}>{title}</Text>
          {!!children && <Text style={st.popBody}>{children}</Text>}
          <View style={st.popActions}>{actions}</View>
        </View>
      </Pressable>
    </Pressable>
  );
}
export const PopupStrong = ({ children }) => <Text style={st.popStrong}>{children}</Text>;

// tone: gold (the one action), dark (an outlined choice), ghost (a quiet way out).
export function PopupButton({ label, tone = 'gold', onPress, style }) {
  if (tone === 'gold') {
    return (
      <TouchableOpacity style={[st.popBtnGoldWrap, style]} onPress={onPress} activeOpacity={0.85} accessibilityRole="button">
        <LinearGradient colors={[Dome.goldTop, Dome.gold]} style={st.popBtn}>
          <View pointerEvents="none" style={st.goRim} />
          <Text style={st.popBtnT}>{label}</Text>
        </LinearGradient>
      </TouchableOpacity>
    );
  }
  return (
    <TouchableOpacity
      style={[st.popBtn, tone === 'dark' && st.popBtnDark, tone === 'ghost' && st.popBtnGhost, style]}
      onPress={onPress}
      activeOpacity={0.75}
      accessibilityRole="button"
    >
      <Text style={[st.popBtnT, tone === 'dark' && st.popBtnTDark, tone === 'ghost' && st.popBtnTGhost]}>{label}</Text>
    </TouchableOpacity>
  );
}

// Two-way verdict pills (Good · Not yet).
export function VerdictPills({ value, onGood, onNotYet }) {
  return (
    <View style={st.vps}>
      <TouchableOpacity onPress={onGood} activeOpacity={0.8} accessibilityRole="button" accessibilityState={{ selected: value === 'good' }}
        style={[st.vp, value === 'good' && st.vpGood]}>
        <Ionicons name="checkmark" size={12} color={value === 'good' ? '#000000' : Dome.success} />
        <Text style={[st.vpT, { color: value === 'good' ? '#000000' : Dome.success }]}>Good</Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={onNotYet} activeOpacity={0.8} accessibilityRole="button" accessibilityState={{ selected: value === 'not_yet' }}
        style={[st.vp, value === 'not_yet' && st.vpNotYet]}>
        <Text style={[st.vpT, { color: value === 'not_yet' ? '#000000' : Dome.warning }]}>Not yet</Text>
      </TouchableOpacity>
    </View>
  );
}

export function Empty({ children }) {
  return <Text style={st.empty}>{children}</Text>;
}

export const lessonStyles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Dome.bg },
  scroll: { paddingHorizontal: Dome.side },
});

const st = StyleSheet.create({
  avFill: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: Dome.avatar, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  avT: { fontFamily: Fonts.medium, color: Dome.fg1 },

  top: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: Dome.side, minHeight: 44 },
  ib: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  hd: { flex: 1, minWidth: 0 },
  hdT: { fontFamily: Fonts.medium, fontSize: 18, lineHeight: 22, color: Dome.fg1 },
  hdS: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.fg2, marginTop: 1 },

  gauge: { height: 11, borderRadius: 4, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.12)' },
  gaugeDark: { height: 8, backgroundColor: 'rgba(255,255,255,0.16)' },
  gaugeFill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: Dome.gold, borderRadius: 4 },
  gaugeNotch: { position: 'absolute', top: 0, bottom: 0, width: 4, marginLeft: -2, backgroundColor: Dome.cardMid },

  heroWrap: { marginTop: 14 },
  hero: { paddingVertical: 18, paddingHorizontal: 20, gap: 13 },
  heroL1: { flexDirection: 'row', alignItems: 'flex-end', gap: 14 },
  heroPc: { flexDirection: 'row', alignItems: 'flex-start' },
  heroPcN: { fontFamily: 'Michroma-Regular', fontSize: 44, letterSpacing: -2, lineHeight: 56, marginVertical: -6, color: Dome.fg1, fontVariant: ['tabular-nums'] },
  heroPcU: { fontFamily: Fonts.regular, fontSize: 18, lineHeight: 22, color: Dome.link, paddingLeft: 2, marginTop: 1 },
  heroNm: { flex: 1, minWidth: 0, paddingBottom: 1 },
  heroT: { fontFamily: Fonts.medium, fontSize: 20, lineHeight: 25, color: Dome.fg1 },
  heroLb: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2, marginTop: 3 },
  heroP: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2 },
  heroStrong: { fontFamily: Fonts.medium, color: Dome.fg1 },
  heroAlert: { fontFamily: Fonts.medium, color: '#FF6B5E' },
  heroFig: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: Dome.hairline, paddingTop: 12 },
  heroFigCell: { flex: 1 },
  heroFigLine: { paddingLeft: 13, borderLeftWidth: 1, borderLeftColor: Dome.hairline },
  heroFigN: { fontFamily: Fonts.medium, fontSize: 22, lineHeight: 26, color: Dome.fg1, fontVariant: ['tabular-nums'] },
  heroFigU: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.link },
  heroFigL: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.fg2, marginTop: 2 },

  sh: { flexDirection: 'row', alignItems: 'baseline', gap: 10, paddingTop: 26, paddingBottom: 10, paddingHorizontal: 6 },
  shT: { fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1 },
  shR: { flex: 1, textAlign: 'right', fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },

  card: { paddingVertical: 5 },
  qh: {
    paddingTop: 14, paddingBottom: 6, paddingHorizontal: 20, borderTopWidth: 1, borderTopColor: Dome.hairline,
    fontFamily: Fonts.medium, fontSize: 13.5, color: Dome.fg2,
  },
  it: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 20, minHeight: 44 },
  itQ: { alignItems: 'flex-start' },
  itLine: { borderTopWidth: 1, borderTopColor: Dome.hairline },
  tk: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.3)', alignItems: 'center', justifyContent: 'center' },
  tkDone: { backgroundColor: Dome.success, borderColor: Dome.success },
  tkNotYet: { backgroundColor: Dome.warning, borderColor: Dome.warning },
  itBd: { flex: 1, minWidth: 0, gap: 3 },
  itT: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  itTDone: { color: Dome.fg3, textDecorationLine: 'line-through' },
  itMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  itMeta: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  chip: { paddingHorizontal: 8, height: 22, justifyContent: 'center', borderRadius: 11, backgroundColor: Dome.goldWash },
  chipCrit: { backgroundColor: 'rgba(208,106,90,0.16)' },
  chipSupp: { backgroundColor: 'rgba(255,255,255,0.08)' },
  chipT: { fontFamily: Fonts.medium, fontSize: 12, color: Dome.goldSoft },
  qm: { width: 17, fontFamily: Fonts.medium, fontSize: 26, lineHeight: 26, color: Dome.gold },
  vb: { height: 34, paddingHorizontal: 14, borderRadius: 17, borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)', backgroundColor: Dome.ghostFill, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  vbDone: { backgroundColor: 'rgba(127,183,126,0.14)', borderColor: 'rgba(127,183,126,0.5)' },
  vbT: { fontFamily: Fonts.medium, fontSize: 13.5, color: Dome.fg1 },

  tlRow: { flexDirection: 'row', gap: 13 },
  tlLine: { width: 22, alignItems: 'center' },
  tlSeg: { width: 1, flex: 1, backgroundColor: 'rgba(255,255,255,0.16)' },
  tlDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Dome.gold, marginVertical: 5 },
  tlHalo: { width: 17, height: 17, borderRadius: 8.5, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center', marginVertical: 2 },
  tlDotLesson: { width: 11, height: 11, borderRadius: 5.5, backgroundColor: Dome.fg1 },
  tlBody: { flex: 1, minWidth: 0, gap: 3, paddingTop: 2, paddingBottom: 16 },
  tlLabel: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.fg2 },
  tlTitle: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  tlTitleLesson: { fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1 },
  tlDetail: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },

  pr: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 13, paddingHorizontal: 20, minHeight: 44 },
  prName: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  prPct: { fontFamily: Fonts.medium, fontSize: 18, color: Dome.fg1, fontVariant: ['tabular-nums'] },
  prPctU: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.link },

  tabs: { flexDirection: 'row', alignItems: 'flex-end', gap: 22, marginTop: 16, borderBottomWidth: 1, borderBottomColor: Dome.hairline },
  tab: { paddingBottom: 9, marginBottom: -1, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: Dome.gold },
  tabT: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.link },
  tabsR: { marginLeft: 'auto', paddingBottom: 11, fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },

  foot: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 22, paddingHorizontal: Dome.side },
  goWrap: { height: 58, borderRadius: 29, shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 15, shadowOffset: { width: 0, height: 14 } },
  go: { height: 58, borderRadius: 29, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  goRim: { ...StyleSheet.absoluteFillObject, borderRadius: 999, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.5)' },
  goT: { fontFamily: Fonts.semiBold, fontSize: 18, color: Dome.onGold },
  live: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 20, paddingRight: 8 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Dome.danger },
  liveTime: { fontFamily: 'Michroma-Regular', fontSize: 20, color: Dome.fg1, fontVariant: ['tabular-nums'] },
  liveLabel: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.fg2 },
  liveSource: { fontFamily: Fonts.regular, fontSize: 12.5, color: Dome.link, marginTop: 1 },
  // Red on the dark bar: ending the lesson is the one irreversible tap here.
  liveEnd: { height: 44, borderRadius: 22, paddingHorizontal: 18, backgroundColor: L.RED_BTN, flexDirection: 'row', alignItems: 'center', gap: 8 },
  liveEndIcon: { width: 10, height: 10, borderRadius: 2, backgroundColor: '#FFFFFF' },
  liveEndT: { fontFamily: Fonts.semiBold, fontSize: 15, color: '#FFFFFF' },

  popBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(3,5,9,0.66)', alignItems: 'center', justifyContent: 'center', padding: 20, zIndex: 999 },
  popWrap: { width: '100%', maxWidth: 380 },
  popCard: {
    paddingTop: 22, paddingBottom: 18, paddingHorizontal: 20, gap: 8,
    backgroundColor: Dome.glassBottom, borderRadius: Dome.radiusCard,
    borderWidth: 1, borderColor: Dome.border, borderTopColor: Dome.borderTop,
    shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 17, shadowOffset: { width: 0, height: 14 },
  },
  popIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  popTitle: { fontFamily: Fonts.medium, fontSize: 20, lineHeight: 25, color: Dome.fg1 },
  popBody: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2 },
  popStrong: { fontFamily: Fonts.medium, color: Dome.fg1 },
  popActions: { gap: 8, marginTop: 12 },
  popBtnGoldWrap: { height: 52, borderRadius: 26 },
  popBtn: { height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  popBtnDark: { backgroundColor: Dome.ghostFill, borderWidth: 1, borderColor: Dome.ghostBorder },
  popBtnGhost: { backgroundColor: 'transparent', height: 44 },
  popBtnT: { fontFamily: Fonts.semiBold, fontSize: 16, color: Dome.onGold },
  popBtnTDark: { fontFamily: Fonts.medium, color: Dome.fg1 },
  popBtnTGhost: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },

  vps: { flexDirection: 'row', gap: 6 },
  vp: { height: 34, paddingHorizontal: 12, borderRadius: 17, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(0,0,0,0.32)', flexDirection: 'row', alignItems: 'center', gap: 4 },
  vpGood: { backgroundColor: Dome.success, borderColor: Dome.success },
  vpNotYet: { backgroundColor: Dome.warning, borderColor: Dome.warning },
  vpT: { fontFamily: Fonts.medium, fontSize: 13.5 },

  empty: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2, paddingVertical: 12, paddingHorizontal: 6 },
});
