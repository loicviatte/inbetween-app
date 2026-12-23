// Pieces shared by the competition screens (canvas "Competitions", CP-*).
// Built on the Dome kit (components/dome): these only add what the competition
// designs draw and the kit has not got yet — the grain on cards, the pills,
// form fields, the date badge, the bottom action bar.
import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Image, StyleSheet, ScrollView, Keyboard, Platform, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, RadialGradient, Stop, Rect } from 'react-native-svg';
import { DomeCard, GlassIconButton, useCoupleTone } from '../dome';
import BottomSheet from '../BottomSheet';
import { Dome, DomeType } from '../../theme/dome';
import { Fonts } from '../../theme';
import { BackIcon, CloseIcon, ChevronRightIcon, MicIcon } from './icons';

// Colours the competition designs use beyond theme/dome.
export const CP = {
  grey: '#A0A3AB', // placeholders
  red: '#FF8F80', // "Delete" — text and icon
  redLine: 'rgba(255,107,94,0.6)', // "Delete" — outline
  coupleLine: 'rgba(240,154,124,0.6)', // "Couple · with Theo"
  coupleText: '#FFD0BC',
  infoFill: 'rgba(255,255,255,0.10)',
  goldLine: 'rgba(240,194,74,0.6)', // the countdown card in the preparation period
  rowLine: 'rgba(255,255,255,0.10)',
};

const GRAIN = require('../../../assets/textures/grain.png');

// ─── Grain ────────────────────────────────────────────────────────────────────
// The designs lay a grey fractal noise over every card. A tiled texture does
// the same here; put it first inside a card.
export const Grain = React.memo(function Grain({ radius = Dome.radiusCard, topOnly = false }) {
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, {
        overflow: 'hidden',
        borderTopLeftRadius: radius,
        borderTopRightRadius: radius,
        borderBottomLeftRadius: topOnly ? 0 : radius,
        borderBottomRightRadius: topOnly ? 0 : radius,
      }]}
    >
      <Image source={GRAIN} resizeMode="repeat" style={[StyleSheet.absoluteFill, g.grain]} />
    </View>
  );
});

// A Dome card with the grain. `outline`: a coloured rim drawn over the card's own.
export function CpCard({ children, style, contentStyle, onPress, outline, accessibilityLabel, tone = 'cool', onLayout }) {
  return (
    <DomeCard tone={tone} style={[{ marginHorizontal: Dome.side }, style]} contentStyle={contentStyle} onPress={onPress} accessibilityLabel={accessibilityLabel} onLayout={onLayout}>
      <Grain />
      {outline ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, g.outline, { borderColor: outline }]} /> : null}
      {children}
    </DomeCard>
  );
}

// ─── Pills ────────────────────────────────────────────────────────────────────
// info: grey, a fact. action: solid white, something waits on you. couple: rosy.
export function Pill({ label, kind = 'info', icon, style }) {
  return (
    <View style={[g.pill, g[`pill_${kind}`], icon && { paddingLeft: 8, gap: 6 }, style]}>
      {icon || null}
      <Text style={[g.pillTxt, g[`pillTxt_${kind}`]]} numberOfLines={1} maxFontSizeMultiplier={1.4}>{label}</Text>
    </View>
  );
}

// ─── Header ───────────────────────────────────────────────────────────────────
export function CpHeader({ title, sub, onBack, backLabel = 'Back', right }) {
  return (
    <View style={g.header}>
      <GlassIconButton iconNode={<BackIcon />} onPress={onBack} label={backLabel} />
      <View style={g.headText}>
        <Text style={g.title} numberOfLines={2} maxFontSizeMultiplier={1.3}>{title}</Text>
        {sub ? <Text style={g.sub} numberOfLines={1} maxFontSizeMultiplier={1.3}>{sub}</Text> : null}
      </View>
      {right || null}
    </View>
  );
}

// Section title with a count or a note on the right.
// The person's initials in the header's right slot: the Dome look (44 round),
// with letters that keep their size so they never leave the circle.
export function HeaderInitials({ initials }) {
  return (
    <View style={g.hInit} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text style={g.hInitTxt} allowFontScaling={false}>{initials}</Text>
    </View>
  );
}

export function CpSection({ title, right, top = 26 }) {
  return (
    <View style={[g.section, { paddingTop: top }]}>
      <Text style={[g.sectionTitle, { flexShrink: 0 }]} numberOfLines={1} maxFontSizeMultiplier={1.4}>{title}</Text>
      {right != null ? <Text style={[g.sectionRight, { flexShrink: 1 }]} numberOfLines={1} maxFontSizeMultiplier={1.4}>{right}</Text> : null}
    </View>
  );
}

// ─── Rows ─────────────────────────────────────────────────────────────────────
export function Divider() {
  return <View style={g.divider} />;
}

// An icon then a line of text (where, when, who).
export function IconLine({ icon, children, small = false, style }) {
  return (
    <View style={[g.iconLine, style]}>
      <View style={{ marginTop: small ? 1 : 2 }}>{icon}</View>
      <Text style={small ? g.noteTxt : g.iconLineTxt}>{children}</Text>
    </View>
  );
}

// A category: name, its day, solo or couple. `trailing`: an icon on the right.
export function CategoryRow({ category, partner, onPress, trailing }) {
  const couple = category.dancing === 'couple';
  const body = (
    <>
      <View style={g.flex}>
        <Text style={g.rowTitle} numberOfLines={2}>{category.name}</Text>
        <Text style={g.rowMeta} numberOfLines={2}>{category.dayLabel}</Text>
        <View style={g.pillRow}>
          {couple
            ? <Pill kind="couple" label={`Couple · with ${partner}`} />
            : <Pill label="Solo" />}
        </View>
      </View>
      {trailing || null}
    </>
  );
  if (!onPress) return <View style={g.catRow}>{body}</View>;
  return (
    <TouchableOpacity style={g.catRow} onPress={onPress} activeOpacity={0.7} accessibilityRole="button">
      {body}
    </TouchableOpacity>
  );
}

// The date block at the start of a competition row. `solid`: the next one.
export function DateBadge({ day, month, solid = false }) {
  return (
    <View style={[g.badge, solid ? g.badgeSolid : g.badgeSoft]}>
      <Text style={[g.badgeDay, solid && { color: '#000' }]} allowFontScaling={false}>{day}</Text>
      <Text style={[g.badgeMonth, solid && { color: '#000' }]} allowFontScaling={false}>{month}</Text>
    </View>
  );
}

// "12 days", the number in Michroma.
export function Days({ n, size = 18, gold = false }) {
  return (
    <View style={g.days}>
      <Text style={[g.daysNum, { fontSize: size, lineHeight: size + 4 }, gold && { color: Dome.goldSoft }]} allowFontScaling={false}>{n}</Text>
      <Text style={g.daysUnit}>{n === 1 ? 'day' : 'days'}</Text>
    </View>
  );
}

// ─── Form ─────────────────────────────────────────────────────────────────────
export function Field({ label, value, onChangeText, placeholder, keyboardType, hint }) {
  return (
    <View style={g.field}>
      <Text style={g.fieldLabel}>{label}</Text>
      <TextInput
        style={g.input}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={CP.grey}
        accessibilityLabel={label}
        selectionColor={Dome.gold}
        keyboardType={keyboardType}
      />
      {hint ? <Text style={g.hint}>{hint}</Text> : null}
    </View>
  );
}

// ─── Debrief ──────────────────────────────────────────────────────────────────
// Category n of N between previous / next arrows, then one segment a category
// (the current one gold). No tabs: the full list is the hub (decision 12 Dec).
export function CategoryNav({ index, count, name, onPrev, onNext, onAll, track = 'rgba(255,255,255,0.18)' }) {
  const first = index === 0;
  const last = index === count - 1;
  return (
    <View style={g.nav}>
      <View style={g.navRow}>
        <GlassIconButton iconNode={<BackIcon size={18} />} onPress={onPrev} disabled={first} label="Previous category" />
        <TouchableOpacity style={g.navMid} onPress={onAll} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`Category ${index + 1} of ${count}: ${name}. See all categories`}>
          <Text style={g.navCaption} maxFontSizeMultiplier={1.6}>Category {index + 1} of {count}</Text>
          <Text style={g.navName} numberOfLines={2} maxFontSizeMultiplier={1.6}>{name}</Text>
        </TouchableOpacity>
        <GlassIconButton iconNode={<ChevronRightIcon color={Dome.fg1} />} onPress={onNext} disabled={last} label="Next category" />
      </View>
      <View style={g.segs}>
        {Array.from({ length: count }, (_, i) => (
          <View key={i} style={[g.seg, { backgroundColor: i === index ? Dome.gold : track }]} />
        ))}
      </View>
    </View>
  );
}

// The rounds, three to a row; the picked one white.
export function RoundGrid({ label, options, value, onChange }) {
  return (
    <View style={g.field} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text style={g.fieldLabel}>{label}</Text>
      <View style={g.grid}>
        {options.map((o) => {
          const on = o === value;
          return (
            <TouchableOpacity
              key={o}
              onPress={() => onChange?.(o)}
              activeOpacity={0.75}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              style={[g.gridItem, g.choice, on ? g.choiceOn : g.choiceOff, { paddingHorizontal: 6 }]}
            >
              <Text style={[g.choiceTxt, { fontSize: 14 }, on && g.choiceTxtOn]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{o}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

// "How did it feel?": five words sharing one row.
export function FeelRow({ label, options, value, onChange }) {
  return (
    <View style={g.field} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text style={g.fieldLabel}>{label}</Text>
      <View style={g.feelRow}>
        {options.map((o) => {
          const on = o === value;
          return (
            <TouchableOpacity
              key={o}
              onPress={() => onChange?.(on ? null : o)}
              activeOpacity={0.75}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              style={[g.choice, on ? g.choiceOn : g.choiceOff, g.feel]}
            >
              <Text style={[g.choiceTxt, { fontSize: 13.5 }, on && g.choiceTxtOn]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>{o}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

// A few lines of the dancer's own words, with a voice-note button.
export function WordsField({ label, value, onChangeText, placeholder, onMic, micState, micNote }) {
  return (
    <View style={g.field}>
      <Text style={g.fieldLabel}>{label}</Text>
      <View>
        <TextInput
          style={[g.input, g.area]}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={CP.grey}
          multiline
          textAlignVertical="top"
          accessibilityLabel={label}
          selectionColor={Dome.gold}
        />
        <View style={g.mic}>
          <GlassIconButton
            iconNode={<MicIcon color={micState === 'recording' ? CP.red : undefined} />}
            onPress={onMic}
            label={micState === 'recording' ? 'Stop the voice note' : 'Record a voice note instead'}
          />
        </View>
      </View>
      {micNote ? <Text style={g.hint}>{micNote}</Text> : null}
    </View>
  );
}

// One of a few (Latin or Ballroom, Couple or Solo): the picked one is white.
export function Choice({ label, options, value, onChange }) {
  return (
    <View style={g.field} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text style={g.fieldLabel}>{label}</Text>
      <View style={g.choiceRow}>
        {options.map((o) => {
          const on = o === value;
          return (
            <TouchableOpacity
              key={o}
              onPress={() => onChange?.(o)}
              activeOpacity={0.75}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              style={[g.choice, on ? g.choiceOn : g.choiceOff]}
            >
              <Text style={[g.choiceTxt, on && g.choiceTxtOn]} numberOfLines={1}>{o}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

// ─── Buttons ──────────────────────────────────────────────────────────────────
export function TextAction({ label, onPress, color = Dome.link, icon }) {
  return (
    <TouchableOpacity style={g.textAction} onPress={onPress} activeOpacity={0.6} accessibilityRole="button">
      {icon || null}
      <Text style={[g.textActionTxt, { color }]}>{label}</Text>
    </TouchableOpacity>
  );
}

// The outlined red button of a delete confirmation.
export function DangerButton({ label, onPress, icon }) {
  return (
    <TouchableOpacity style={g.danger} onPress={onPress} activeOpacity={0.7} accessibilityRole="button">
      {icon || null}
      <Text style={g.dangerTxt}>{label}</Text>
    </TouchableOpacity>
  );
}

// The screen's actions pinned at the bottom over a fade of the ground.
// `tall`: two stacked buttons, so the fade reaches higher behind them.
// The keyboard's height while it is up, else 0.
export function useKeyboardHeight() {
  const [h, setH] = useState(0);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setH(e?.endCoordinates?.height || 0));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setH(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return h;
}

export function BottomBar({ children, tall = false }) {
  const insets = useSafeAreaInsets();
  const couple = useCoupleTone();
  // While typing the bar steps aside: on Android it would ride up on the
  // keyboard and cover the field being typed in (on iOS it is under it anyway).
  const keyboard = useKeyboardHeight();
  if (keyboard > 0) return null;
  const base = couple ? '6,6,12' : '5,7,11';
  return (
    <>
      <LinearGradient
        pointerEvents="none"
        colors={[`rgba(${base},0)`, `rgba(${base},0.9)`, `rgb(${base})`]}
        locations={tall ? [0, 0.3, 1] : [0, 0.6, 1]}
        style={[g.fade, tall && { height: 230 }]}
      />
      <View style={[g.bar, { bottom: Math.max(30, insets.bottom) }]}>{children}</View>
    </>
  );
}

// Space to leave under a scroll so its end clears the BottomBar.
export const BAR_SPACE = 150;

// ─── Sheet ────────────────────────────────────────────────────────────────────
// The designs' bottom sheet: the cool card face with grain, a grab handle, an
// optional title row with a close button.
export function CpSheet({ visible, onClose, title, children, avoidKeyboard = false }) {
  const insets = useSafeAreaInsets();
  const { height: screenH } = useWindowDimensions();
  const keyboard = useKeyboardHeight();
  // With the keyboard up the sheet is lifted above it: it keeps to the space
  // left under the status bar and scrolls, so the field being typed in stays
  // on screen instead of being pushed off the top.
  const typing = avoidKeyboard && keyboard > 0;
  const fit = typing ? { maxHeight: screenH - keyboard - insets.top - 8, paddingBottom: 12 } : { paddingBottom: Math.max(40, insets.bottom + 10) };
  return (
    <BottomSheet visible={visible} onClose={onClose} dome overlayColor="rgba(3,4,7,0.66)" avoidKeyboard={avoidKeyboard} sheetStyle={[g.sheet, fit]}>
      <SheetFace />
      <View style={g.handle} />
      {title ? (
        <View style={g.sheetHead}>
          <Text style={g.sheetTitle}>{title}</Text>
          <TouchableOpacity onPress={onClose} style={g.sheetClose} accessibilityRole="button" accessibilityLabel="Close">
            <CloseIcon />
          </TouchableOpacity>
        </View>
      ) : null}
      {avoidKeyboard ? (
        <ScrollView style={g.sheetScroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} automaticallyAdjustKeyboardInsets={false}>
          {children}
        </ScrollView>
      ) : children}
    </BottomSheet>
  );
}

const SheetFace = React.memo(function SheetFace() {
  const couple = useCoupleTone();
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderTopLeftRadius: 32, borderTopRightRadius: 32, overflow: 'hidden' }]}>
      <LinearGradient
        colors={couple ? ['#242432', '#171722', '#101018'] : [Dome.glassTop, Dome.cardMid, Dome.cardBottom]}
        locations={[0, 0.55, 1]}
        start={{ x: 0.37, y: 0 }}
        end={{ x: 0.63, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" style={StyleSheet.absoluteFill}>
        <Defs>
          <RadialGradient id="sheetCool" gradientUnits="userSpaceOnUse" cx="0" cy="0" rx="120" ry="120" fx="0" fy="0">
            <Stop offset="0" stopColor={couple ? '#7064be' : '#4a6a9a'} stopOpacity="0.42" />
            <Stop offset="0.42" stopColor={couple ? '#463c82' : '#2e4670'} stopOpacity="0.14" />
            <Stop offset="0.7" stopColor="#000" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill="url(#sheetCool)" />
      </Svg>
      <Grain radius={32} topOnly />
    </View>
  );
});

// A big centred title and its line, for confirmations and empty states.
export function Lead({ title, body, top = 18 }) {
  return (
    <>
      <Text style={[g.leadTitle, { marginTop: top }]}>{title}</Text>
      {body ? <Text style={g.leadBody}>{body}</Text> : null}
    </>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const g = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  // The design's soft-light blend at .55 shifts a dark card by only a few
  // percent; a plain blend at a low opacity gives the same faint texture.
  grain: { width: undefined, height: undefined, opacity: 0.07 },
  outline: { borderRadius: Dome.radiusCard, borderWidth: 1 },

  // Never shrinks (in a column it would lose its height); a long label is
  // cut at the row's width instead.
  pill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', minHeight: 24, paddingVertical: 2, paddingHorizontal: 10, borderRadius: 12, flexShrink: 0, maxWidth: '100%' },
  pill_info: { backgroundColor: CP.infoFill },
  pill_action: { backgroundColor: '#FFFFFF' },
  pill_couple: { borderWidth: 1, borderColor: CP.coupleLine },
  pillTxt: { fontFamily: Fonts.regular, fontSize: 12.5, flexShrink: 1 },
  pillTxt_info: { color: Dome.link },
  pillTxt_action: { color: '#000000', fontFamily: Fonts.medium },
  pillTxt_couple: { color: CP.coupleText },

  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: Dome.side, minHeight: 44 },
  hInit: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: Dome.avatar, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  hInitTxt: { fontFamily: Fonts.medium, fontSize: 14, color: '#FFFFFF' },
  headText: { flex: 1, minWidth: 0, justifyContent: 'center' },
  title: { fontFamily: Fonts.medium, fontSize: 18, lineHeight: 22, color: Dome.fg1 },
  sub: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 16, color: Dome.fg2 },

  section: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, paddingHorizontal: Dome.textSide, paddingBottom: 10 },
  sectionTitle: { flexShrink: 1, fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1 },
  sectionRight: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2, textAlign: 'right' },

  divider: { height: 1, marginHorizontal: 20, backgroundColor: CP.rowLine },
  iconLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  iconLineTxt: { flex: 1, minWidth: 0, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.link },
  noteTxt: { flex: 1, minWidth: 0, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 19, color: Dome.fg2 },

  catRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingLeft: 20, paddingRight: 14, minHeight: 44 },
  rowTitle: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  rowMeta: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },

  badge: { width: 46, height: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  badgeSolid: { backgroundColor: '#FFFFFF' },
  badgeSoft: { backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  badgeDay: { fontFamily: Fonts.semiBold, fontSize: 17, lineHeight: 19, color: Dome.fg1 },
  badgeMonth: { fontFamily: Fonts.regular, fontSize: 12, lineHeight: 14, color: Dome.fg1, opacity: 0.75 },

  days: { flexDirection: 'row', alignItems: 'baseline', gap: 4, flexShrink: 0 },
  daysNum: { fontFamily: DomeType.numeric, letterSpacing: -1, color: Dome.fg1 },
  daysUnit: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.fg2 },

  field: { gap: 8 },
  fieldLabel: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  input: { height: 52, paddingHorizontal: 16, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', backgroundColor: 'rgba(0,0,0,0.32)', fontFamily: Fonts.regular, fontSize: 16, color: Dome.fg1 },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  hint: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 19, color: Dome.fg2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  gridItem: { flexBasis: '30%', flexGrow: 1, minWidth: 0 },
  feelRow: { flexDirection: 'row', gap: 6 },
  feel: { flex: 1, minWidth: 0, paddingHorizontal: 2 },
  area: { height: undefined, minHeight: 118, paddingTop: 14, paddingBottom: 14, paddingRight: 60, lineHeight: 22 },
  mic: { position: 'absolute', right: 8, bottom: 8 },
  nav: { marginTop: 16, marginHorizontal: Dome.side, gap: 12 },
  navRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  navMid: { flex: 1, minWidth: 0, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  navCaption: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 16, color: Dome.fg2 },
  navName: { maxWidth: '100%', fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1, textAlign: 'center' },
  segs: { flexDirection: 'row', gap: 4, paddingHorizontal: 2 },
  seg: { flex: 1, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.18)' },
  choice: { minHeight: 44, paddingHorizontal: 16, paddingVertical: 4, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  choiceOn: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  choiceOff: { backgroundColor: 'rgba(255,255,255,0.04)', borderColor: 'rgba(255,255,255,0.2)' },
  choiceTxt: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  choiceTxtOn: { fontFamily: Fonts.medium, color: '#000000' },

  textAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12 },
  textActionTxt: { fontFamily: Fonts.regular, fontSize: 15, textAlign: 'center', flexShrink: 1 },
  danger: { minHeight: 52, borderRadius: 26, borderWidth: 1, borderColor: CP.redLine, backgroundColor: 'rgba(255,255,255,0.04)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, paddingHorizontal: 22 },
  dangerTxt: { fontFamily: Fonts.medium, fontSize: 16, color: CP.red },

  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 150 },
  bar: { position: 'absolute', left: Dome.side, right: Dome.side, gap: 6 },

  sheetScroll: { flexGrow: 0, flexShrink: 1 },
  sheet: { borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingTop: 10, backgroundColor: Dome.cardMid, borderWidth: 1, borderColor: Dome.border, borderBottomWidth: 0 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.3)', marginBottom: 14 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Dome.textSide },
  sheetTitle: { fontFamily: Fonts.medium, fontSize: 20, color: Dome.fg1 },
  sheetClose: { width: 44, height: 44, marginRight: -10, alignItems: 'center', justifyContent: 'center' },

  leadTitle: { marginHorizontal: Dome.textSide, fontFamily: Fonts.medium, fontSize: 26, lineHeight: 31, letterSpacing: -0.3, color: Dome.fg1, textAlign: 'center' },
  leadBody: { marginTop: 10, marginHorizontal: Dome.textSide, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.link, textAlign: 'center' },
});
