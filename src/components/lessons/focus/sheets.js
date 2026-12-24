// The sheets and popups of the Focus points tab (design page 13).
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, Modal, Pressable, StyleSheet, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import BottomSheet from '../../BottomSheet';
import { SheetSurface } from '../../FocusPointEditSheet';
import { GoldButton, GhostButton } from '../../dome';
import { Dome, DomeText } from '../../../theme/dome';
import { Fonts } from '../../../theme';
import { FC } from './palette';
import { ChevronRight, LockIcon, PeopleIcon, TrashIcon } from './icons';

const RADIUS = 32;

export function FocusSheet({ visible, onClose, title, violet, avoidKeyboard, children, height, headRight, headLeft, headTop = 13 }) {
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      avoidKeyboard={avoidKeyboard}
      overlayColor={FC.overlay}
      sheetStyle={[sh.sheet, { maxHeight: winH * 0.92, paddingBottom: Math.max(insets.bottom, 24) + 18 }, height ? { height } : null]}
    >
      <SheetSurface radius={RADIUS} violet={violet} />
      <View style={sh.handle} />
      <View style={[sh.head, { marginTop: headTop }]}>
        {headLeft}
        <Text style={sh.title} numberOfLines={2} accessibilityRole="header">{title}</Text>
        {headRight}
      </View>
      {children}
    </BottomSheet>
  );
}

export function TextLink({ label, onPress, disabled, style }) {
  return (
    <TouchableOpacity onPress={onPress} disabled={disabled} activeOpacity={0.6} style={[sh.link, style]} accessibilityRole="button">
      <Text style={sh.linkT}>{label}</Text>
    </TouchableOpacity>
  );
}

export const Gold = (props) => <GoldButton full height={52} textStyle={sh.btnT} {...props} />;

// The points did not load.
export function Retry({ onPress }) {
  return (
    <TouchableOpacity onPress={onPress} accessibilityRole="button" style={{ paddingVertical: 32, paddingHorizontal: Dome.textSide }}>
      <Text style={[DomeText.bodySecondary, { textAlign: 'center' }]}>Could not load the focus points. Tap to try again.</Text>
    </TouchableOpacity>
  );
}

// ─── Edit point ──────────────────────────────────────────────────────────────
// video: its Video block, when the lesson has videos.
export function EditPointSheet({ point, onClose, onSave, busy, video = null }) {
  const last = useKept(point);
  const [v, setV] = useState({ name: '', subtitle: '', drill: '' });
  useEffect(() => {
    if (point) setV({ name: point.name || '', subtitle: point.subtitle || '', drill: point.drill || '' });
  }, [point]);
  if (!last) return null;
  const field = (key, label, minHeight) => (
    <View style={{ marginBottom: 14 }}>
      <Text style={sh.label}>{label}</Text>
      <TextInput
        style={[sh.input, { minHeight }]}
        value={v[key]}
        onChangeText={(txt) => setV((o) => ({ ...o, [key]: txt }))}
        multiline
        scrollEnabled={false}
        textAlignVertical="top"
        placeholder={key === 'name' ? undefined : 'Optional'}
        placeholderTextColor={Dome.muted}
        keyboardAppearance="dark"
        selectionColor={Dome.gold}
        accessibilityLabel={label}
      />
    </View>
  );
  return (
    <FocusSheet visible={!!point} onClose={onClose} title="Edit point" avoidKeyboard>
      <ScrollView style={{ flexShrink: 1, marginTop: 13 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {field('name', 'Name', 51)}
        {field('subtitle', 'Description', 70)}
        {field('drill', 'Drill', 70)}
        {video}
      </ScrollView>
      <Gold label={busy ? 'Saving…' : 'Save'} disabled={busy || !v.name.trim()} onPress={() => onSave(point, v)} style={{ marginTop: 6 }} />
      <TextLink label="Cancel" onPress={onClose} />
    </FocusSheet>
  );
}

// ─── The three dots ──────────────────────────────────────────────────────────
export function PointMenuSheet({ point, whoLabel, onClose, onWho, onRemove }) {
  const last = useKept(point);
  if (!last) return null;
  return (
    <FocusSheet visible={!!point} onClose={onClose} title={last.name}>
      <View style={{ marginTop: 8, marginBottom: -2 }}>
        {onWho ? (
          <>
            <TouchableOpacity style={[sh.menuRow, { height: 66 }]} onPress={() => onWho(last)} activeOpacity={0.7} accessibilityRole="button">
              <View style={sh.menuIcon}><PeopleIcon size={19} /></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={sh.menuT}>Change who it is for</Text>
                <Text style={sh.menuS} numberOfLines={1}>{whoLabel}</Text>
              </View>
              <ChevronRight />
            </TouchableOpacity>
            <View style={sh.menuSep} />
          </>
        ) : null}
        <TouchableOpacity style={[sh.menuRow, { height: 62 }]} onPress={() => onRemove(last)} activeOpacity={0.7} accessibilityRole="button">
          <View style={sh.menuIcon}><TrashIcon size={19} color={FC.redText} /></View>
          <Text style={[sh.menuT, { color: FC.redText }]}>Remove this point</Text>
        </TouchableOpacity>
      </View>
    </FocusSheet>
  );
}

// ─── Who is it for? ──────────────────────────────────────────────────────────
// The effect is said before anything moves; keeping it is the main button.
export function moveEffect(from, to, a, b) {
  const locked = `It stays locked until ${b.short} joins the app.`;
  if (to === 'together') {
    const loser = from === 'a' ? a : b;
    return b.guest ? `${loser.short} will not get this point. ${locked}` : `${a.short} and ${b.short} will both get this point.`;
  }
  const gets = to === 'a' ? a : b;
  const other = to === 'a' ? b : a;
  if (gets.guest) return `${other.short} will not get this point. ${locked}`;
  return `Only ${gets.short} will get this point, not ${other.short}.`;
}

export function WhoForSheet({ point, a, b, onClose, onMove, busy, initialPick = null }) {
  const last = useKept(point);
  const [pick, setPick] = useState(initialPick);
  useEffect(() => { if (point) setPick(initialPick || point.audience); }, [point]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!last || !a || !b) return null;
  const now = last.audience;
  const short = { a: a.short, b: b.short };
  const options = [
    { key: 'a', title: a.short, sub: 'Trains it alone' },
    { key: 'together', title: 'Together', sub: 'They train it as a couple' },
    { key: 'b', title: b.short, sub: b.guest ? 'Guest' : 'Trains it alone' },
  ];
  const moving = pick && pick !== now;
  return (
    <FocusSheet visible={!!point} onClose={onClose} title="Who is it for?">
      <View style={{ gap: 8.5, marginTop: 14 }} accessibilityRole="radiogroup">
        {options.map((o) => {
          const on = pick === o.key;
          return (
            <TouchableOpacity key={o.key} style={[sh.opt, on && sh.optOn]} onPress={() => setPick(o.key)} activeOpacity={0.8} accessibilityRole="radio" accessibilityState={{ checked: on }}>
              <View style={[sh.radio, on && { borderColor: '#FFFFFF' }]}>{on ? <View style={sh.radioIn} /> : null}</View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={sh.optT} numberOfLines={1}>{o.title}</Text>
                <Text style={sh.optS} numberOfLines={1}>{o.sub}</Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
      {moving ? (
        <View style={sh.warn}>
          <View style={sh.warnDot}><Text style={sh.warnQ} allowFontScaling={false}>!</Text></View>
          <Text style={sh.warnT}>{moveEffect(now, pick, a, b)}</Text>
        </View>
      ) : null}
      <Gold label={now === 'together' ? 'Keep together' : `Keep for ${short[now]}`} disabled={busy} onPress={onClose} style={{ marginTop: 16.5 }} />
      {moving ? (
        <GhostButton
          full
          height={52}
          label={busy ? 'Moving…' : pick === 'together' ? 'Move to together' : `Move to ${short[pick]}`}
          disabled={busy}
          onPress={() => onMove(last, pick)}
          style={{ marginTop: 8 }}
          textStyle={sh.btnT}
        />
      ) : null}
    </FocusSheet>
  );
}

// ─── Not for you? (dancer) ───────────────────────────────────────────────────
export function NotForYouSheet({ point, coachName, violet, onClose, onTell, busy }) {
  const last = useKept(point);
  if (!last) return null;
  return (
    <FocusSheet visible={!!point} onClose={onClose} title="Not for you?" violet={violet}>
      <Text style={sh.para}>{coachName} will look at it and move it if it was meant for someone else. You keep it until then.</Text>
      <Gold label={`Tell ${coachName}`} disabled={busy} onPress={() => onTell(last)} style={{ marginTop: 20 }} />
      <TextLink label="Cancel" onPress={onClose} />
    </FocusSheet>
  );
}

// ─── Popups ──────────────────────────────────────────────────────────────────
export function CenterPopup({ visible, onClose, title, body, children, width = 326, lift = 14 }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[sh.center, { paddingBottom: lift }]}>
        <View style={[sh.popup, { maxWidth: width }]} accessibilityViewIsModal>
          <Text style={sh.popT} accessibilityRole="header">{title}</Text>
          <Text style={sh.popB}>{body}</Text>
          {children}
        </View>
      </View>
    </Modal>
  );
}

// The coach goes back with everything approved and nothing sent.
export function NotSentPopup({ visible, names, onSend, onLeave, onClose, busy }) {
  return (
    <CenterPopup visible={visible} onClose={onClose} title="Not sent yet" body={`${names.text} ${names.many ? 'have' : 'has'} not received their focus points.`}>
      <Gold label={busy ? 'Sending…' : 'Send now'} disabled={busy} onPress={onSend} style={{ marginTop: 17 }} />
      <TextLink label="Leave without sending" onPress={onLeave} disabled={busy} style={{ marginTop: 3, marginBottom: -12 }} />
    </CenterPopup>
  );
}

export function ComingSoonPopup({ visible, onClose }) {
  return <InfoPopup visible={visible} onClose={onClose} title="Coming soon" body="Adding someone who is not your student yet is on its way." />;
}

export function InfoPopup({ visible, onClose, title, body }) {
  return (
    <CenterPopup visible={visible} onClose={onClose} title={title} body={body} width={310}>
      <View style={sh.popSep} />
      <TouchableOpacity onPress={onClose} style={sh.popOk} accessibilityRole="button"><Text style={sh.popOkT}>OK</Text></TouchableOpacity>
    </CenterPopup>
  );
}

// A tapped lock: what it is. Nothing takes room in the card; a tap anywhere closes.
export function LockPopup({ at, count, partner, student, onClose, onInvite }) {
  const { width } = useWindowDimensions();
  return (
    <Modal visible={at != null} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close">
        <Pressable style={[sh.lockPop, { top: at || 0, width: Math.min(student ? 267 : 261, width - 32) }]} onPress={() => {}}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
            <LockIcon size={14} />
            <Text style={sh.lockT}>{count} to do together</Text>
          </View>
          <Text style={sh.lockB}>{student ? `They open when ${partner} joins the app.` : `Saved. Hidden until ${partner} joins the app.`}</Text>
          {onInvite ? <GhostButton full height={42} label={`Invite ${partner}`} onPress={onInvite} style={{ marginTop: 11 }} textStyle={{ fontSize: 15.5, fontFamily: Fonts.regular }} /> : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// The last point a sheet showed, so it doesn't empty while it slides away.
function useKept(value) {
  const ref = useRef(value);
  if (value) ref.current = value;
  return ref.current;
}

const sh = StyleSheet.create({
  sheet: {
    borderTopLeftRadius: RADIUS, borderTopRightRadius: RADIUS, backgroundColor: Dome.cardMid,
    paddingHorizontal: 21, paddingTop: 10.5,
    shadowColor: '#000', shadowOpacity: 0.6, shadowRadius: 25, shadowOffset: { width: 0, height: -20 },
  },
  handle: { width: 40, height: 5, borderRadius: 2.5, alignSelf: 'center', backgroundColor: 'rgba(255,255,255,0.34)' },
  head: { minHeight: 28, flexDirection: 'row', alignItems: 'center' },
  title: { flexShrink: 1, fontFamily: Fonts.medium, fontSize: 21, lineHeight: 27, color: Dome.fg1 },
  btnT: { fontSize: 16.5 },
  link: { height: 44, marginTop: 5, alignItems: 'center', justifyContent: 'center' },
  linkT: { fontFamily: Fonts.regular, fontSize: 16, color: '#D6D6D6' },

  label: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 18, color: Dome.fg2, marginBottom: 8 },
  input: {
    borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', backgroundColor: 'rgba(5,7,11,0.42)',
    paddingHorizontal: 16.5, paddingTop: 13.5, paddingBottom: 13.5, fontFamily: Fonts.regular, fontSize: 16.5, lineHeight: 22, color: Dome.fg1,
  },

  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  menuIcon: { width: 26, alignItems: 'center', marginLeft: 1 },
  menuT: { fontFamily: Fonts.regular, fontSize: 17, lineHeight: 21, color: Dome.fg1 },
  menuS: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 18, color: Dome.fg2 },
  menuSep: { height: 1, backgroundColor: 'rgba(255,255,255,0.13)' },

  opt: {
    height: 57.5, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', backgroundColor: 'rgba(255,255,255,0.025)',
    flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16.5,
  },
  optOn: { borderColor: 'rgba(255,255,255,0.72)', backgroundColor: 'rgba(255,255,255,0.12)' },
  optT: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 20, color: Dome.fg1 },
  optS: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 18, color: Dome.fg2 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.3, borderColor: 'rgba(255,255,255,0.42)', alignItems: 'center', justifyContent: 'center' },
  radioIn: { width: 12, height: 12, borderRadius: 6, backgroundColor: '#FFFFFF' },
  warn: {
    marginTop: 17, borderRadius: 18, borderWidth: 1, borderColor: FC.redRim, backgroundColor: 'rgba(255,107,94,0.05)',
    flexDirection: 'row', gap: 10, paddingHorizontal: 14, paddingTop: 11.5, paddingBottom: 12,
  },
  warnDot: { width: 20, height: 20, borderRadius: 10, backgroundColor: FC.red, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  warnQ: { fontFamily: Fonts.semiBold, fontSize: 13, color: '#FFFFFF' },
  warnT: { flex: 1, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, color: '#E9EAEE' },
  para: { fontFamily: Fonts.regular, fontSize: 16.5, lineHeight: 23, color: '#C4C6CC', marginTop: 15 },

  center: { flex: 1, backgroundColor: FC.overlay, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  popup: { width: '100%', borderRadius: 26, borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)', backgroundColor: FC.popup, paddingHorizontal: 20, paddingTop: 22, paddingBottom: 22 },
  popT: { fontFamily: Fonts.medium, fontSize: 21.5, lineHeight: 28, color: Dome.fg1, textAlign: 'center' },
  popB: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 22, color: '#C4C6CC', textAlign: 'center', marginTop: 5 },
  popSep: { height: 1, backgroundColor: 'rgba(255,255,255,0.12)', marginTop: 11 },
  popOk: { height: 48, alignItems: 'center', justifyContent: 'center', marginBottom: -12 },
  popOkT: { fontFamily: Fonts.medium, fontSize: 17, color: Dome.fg1 },

  lockPop: {
    position: 'absolute', right: 16, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', backgroundColor: '#1D232E',
    paddingHorizontal: 17, paddingTop: 13, paddingBottom: 15,
    shadowColor: '#000', shadowOpacity: 0.55, shadowRadius: 18, shadowOffset: { width: 0, height: 12 }, elevation: 12,
  },
  lockT: { fontFamily: Fonts.medium, fontSize: 16.5, lineHeight: 22, color: Dome.fg1 },
  lockB: { fontFamily: Fonts.regular, fontSize: 14.5, lineHeight: 19, color: '#C4C6CC', marginTop: 4 },
});
