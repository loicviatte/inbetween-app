// The partner sheets of the Links view while the dancer has no partner:
//   · DancePartnerSheet (DP-Guest-Sheet) — "Your partner has the app": their
//     code → the existing pairing request (coupleStorage.requestPartnerByCode,
//     run by the caller), and your own code; then, once guests are live,
//     "Not on InBetween yet · Add as a guest".
//   · AddGuestSheet (DP-Guest-Add) — first name + Leader | Follower, then
//     guestPartner.addGuestPartner (run by the caller through onAdd).
import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import { Fonts } from '../../theme';
import { Dome, DomeType } from '../../theme/dome';
import { GoldButton, TopSheen } from '../dome';
import CoupleSheet, { SheetLabel, cs } from './CoupleSheet';
import { isAppPartnerCode, normalizeInviteCode } from '../../services/couple/guestPartner';
import { isInviteCode } from '../onboarding/invite/inviteCheck';

// What the partner field takes: their 6-character app code, or a guest invite
// (THEO-4K7Q2X) — typed loosely (lowercase, spaces, no dash).
export function partnerCodeKind(raw) {
  if (isAppPartnerCode(raw)) return 'app';
  if (isInviteCode(raw)) return 'guest';
  return null;
}
export const PARTNER_CODE_HINT = 'Their 6-character InBetween code, or a guest invite like THEO-4K7Q2X.';

function PlusIcon({ size = 18, color = Dome.fg1 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round">
      <Path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

function ArrowRight({ size = 20, color = Dome.onGold }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M5 12h14M13 6l6 6-6 6" />
    </Svg>
  );
}

// The gold round "go" beside the code field (56). It stays full gold while the
// field is empty (the board), it just does nothing then.
function GoCircle({ onPress, disabled, busy }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel="Link"
      style={gs.goWrap}
    >
      <LinearGradient colors={[Dome.goldTop, Dome.gold]} style={gs.go}>
        <TopSheen radius={28} opacity={0.5} />
        {busy ? <ActivityIndicator size="small" color={Dome.onGold} /> : <ArrowRight />}
      </LinearGradient>
    </TouchableOpacity>
  );
}

export function DancePartnerSheet({
  visible, onClose,
  code, onCodeChange, onRequest, linking = false, error = '',
  myCode,
  showGuest = false, onAddGuest,
}) {
  const kind = partnerCodeKind(code);
  const canSend = !!kind && !linking;
  // Typed but not a code yet: say what it takes, instead of a dead button.
  const hint = !error && code?.trim() && !kind ? PARTNER_CODE_HINT : '';
  return (
    <CoupleSheet visible={visible} onClose={onClose} title="Dance partner" avoidKeyboard>
      <SheetLabel>Your partner has the app</SheetLabel>
      <View style={gs.codeRow}>
        <TextInput
          style={[cs.field, gs.codeField]}
          value={code}
          onChangeText={onCodeChange}
          placeholder="Their code"
          placeholderTextColor={Dome.muted}
          selectionColor={Dome.gold}
          cursorColor={Dome.gold}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={40}
          keyboardAppearance="dark"
          returnKeyType="go"
          onSubmitEditing={() => canSend && onRequest?.(kind, kind === 'guest' ? normalizeInviteCode(code) : code.trim().toUpperCase())}
          accessibilityLabel="Your partner's code"
        />
        <GoCircle
          onPress={() => onRequest?.(kind, kind === 'guest' ? normalizeInviteCode(code) : code.trim().toUpperCase())}
          disabled={!canSend}
          busy={linking}
        />
      </View>
      {!!error && <Text style={gs.err}>{error}</Text>}
      {!!hint && <Text style={gs.hint}>{hint}</Text>}
      <Text style={gs.mine} accessibilityLabel={`Your code ${(myCode || '').split('').join(' ')}`}>
        Your code<Text style={gs.mineCode}>{'  '}{myCode || '——'}</Text>
      </Text>

      {showGuest ? (
        <>
          <LinearGradient
            colors={['rgba(255,255,255,0.22)', 'rgba(255,255,255,0)']}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={gs.divider}
          />
          <SheetLabel>Not on InBetween yet</SheetLabel>
          <TouchableOpacity
            style={[cs.ghost, gs.addGuest]}
            onPress={onAddGuest}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <PlusIcon />
            <Text style={cs.ghostTxt}>Add as a guest</Text>
          </TouchableOpacity>
        </>
      ) : null}

      <TouchableOpacity style={gs.close} onPress={onClose} activeOpacity={0.7} accessibilityRole="button">
        <Text style={gs.closeTxt}>Close</Text>
      </TouchableOpacity>
    </CoupleSheet>
  );
}

// "You can invite Theo later." — the first name once typed, never he/she by role.

export function AddGuestSheet({ visible, onClose, onAdd, initialName = '', initialRole = 'leader', busy = false, error = '' }) {
  const [name, setName] = useState(initialName);
  const [role, setRole] = useState(initialRole);
  const [focused, setFocused] = useState(false);
  // A fresh sheet each time it opens.
  useEffect(() => {
    if (visible) { setName(initialName); setRole(initialRole); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const first = name.trim();
  const label = first ? `Add ${first}` : 'Add your partner';
  return (
    <CoupleSheet visible={visible} onClose={onClose} title="Add your partner" avoidKeyboard>
      <SheetLabel>First name</SheetLabel>
      <TextInput
        style={[cs.field, gs.nameField, (focused || !!first) && gs.nameOn]}
        value={name}
        onChangeText={setName}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholder="First name"
        placeholderTextColor={Dome.muted}
        selectionColor={Dome.gold}
        cursorColor={Dome.gold}
        autoCapitalize="words"
        autoCorrect={false}
        maxLength={40}
        returnKeyType="done"
        keyboardAppearance="dark"
        accessibilityLabel="Your partner's first name"
      />
      <SheetLabel>Role</SheetLabel>
      <View style={gs.seg} accessibilityRole="radiogroup" accessibilityLabel="Role">
        {[{ key: 'leader', label: 'Leader' }, { key: 'follower', label: 'Follower' }].map((o) => {
          const on = role === o.key;
          return (
            <TouchableOpacity
              key={o.key}
              style={[gs.segItem, on && gs.segOn]}
              onPress={() => setRole(o.key)}
              activeOpacity={0.75}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
            >
              <Text style={[gs.segTxt, on && gs.segTxtOn]}>{o.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {!!error && <Text style={gs.err}>{error}</Text>}
      <GoldButton
        label={busy ? 'Adding…' : label}
        onPress={() => first && !busy && onAdd?.(first, role)}
        disabled={!first || busy}
        height={58}
        full
        style={[gs.addBtn, cs.goldShadow]}
        textStyle={gs.addTxt}
      />
      <Text style={gs.later}>You can invite {first || 'them'} later.</Text>
    </CoupleSheet>
  );
}

const gs = StyleSheet.create({
  codeRow: { alignSelf: 'stretch', flexDirection: 'row', gap: 10 },
  codeField: { flex: 1 },
  goWrap: {
    width: 56, height: 56, borderRadius: 28, backgroundColor: Dome.gold,
    shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 15, shadowOffset: { width: 0, height: 14 },
  },
  go: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  err: { alignSelf: 'flex-start', marginTop: 8, marginLeft: 6, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.danger },
  hint: { alignSelf: 'flex-start', marginTop: 8, marginLeft: 6, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  mine: { alignSelf: 'flex-start', marginTop: 10, marginLeft: 6, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  mineCode: { fontFamily: DomeType.numeric, fontSize: 13, letterSpacing: 1.5, color: Dome.fg1 },
  divider: { alignSelf: 'stretch', height: 1, marginTop: 22, marginHorizontal: 6 },
  addGuest: { height: 56, borderRadius: 28 },
  close: { marginTop: 8, height: 44, paddingHorizontal: 20, justifyContent: 'center' },
  closeTxt: { fontFamily: Fonts.regular, fontSize: 16, color: Dome.link },

  nameField: { alignSelf: 'stretch', fontSize: 17 },
  nameOn: { borderColor: 'rgba(255,255,255,0.55)' },
  seg: {
    alignSelf: 'stretch', height: 52, borderRadius: 26, paddingHorizontal: 4,
    flexDirection: 'row', alignItems: 'center', gap: 2,
    backgroundColor: 'rgba(0,0,0,0.30)', borderWidth: 1, borderColor: Dome.border,
  },
  segItem: { flex: 1, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: '#FFFFFF' },
  segTxt: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  segTxtOn: { fontFamily: Fonts.semiBold, color: '#000000' },
  addBtn: { marginTop: 24 },
  addTxt: { fontSize: 18 },
  later: { marginTop: 12, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, textAlign: 'center' },
});
