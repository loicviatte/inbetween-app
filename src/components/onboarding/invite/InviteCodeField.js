// The invite-code well (DO-Invite-Register): label 13.5 over a 56pt field, the
// code in Michroma with wide tracking, a white tick once the code is known, and
// one line under it — whose partner the code makes you, or why it can't.
import React, { useState } from 'react';
import { View, Text, TextInput, ActivityIndicator, StyleSheet, Platform } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Fonts } from '../../../theme';
import { Dome, DomeType } from '../../../theme/dome';

// ascii-capable keeps the dash and the letters on one iOS keyboard page
const KEYBOARD = Platform.OS === 'ios' ? 'ascii-capable' : 'visible-password';

function Tick() {
  return (
    <View style={f.tick}>
      <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={Dome.onGold} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M5 12.5l4.5 4.5L19 7.5" />
      </Svg>
    </View>
  );
}

// check: the useInviteCheck state. okHint(preview) → the line once known.
// idleHint: a plain line while nothing is being checked (what the field takes).
export default function InviteCodeField({
  label = 'Invite code', value, onChange, check, okHint, idleHint, error, editable = true, autoFocus = false, inputRef,
}) {
  const [focus, setFocus] = useState(false);
  const status = check?.status || 'idle';
  const ok = status === 'ok';
  const hint = error
    ? { t: error, bad: true }
    : ok ? { t: okHint ? okHint(check.preview) : `${check.preview?.inviter_first_name || 'Your partner'}’s partner` }
      : status === 'bad' ? { t: 'We don’t know this code. Check it with your partner: a code works once.', bad: true }
        : status === 'error' ? { t: check.message || 'We couldn’t check this code. Try again in a moment.', bad: true }
          : idleHint && status === 'idle' ? { t: idleHint }
            : null;
  return (
    <View style={f.wrap}>
      <Text style={f.lbl}>{label}</Text>
      <View style={[f.well, (focus || ok) && f.wellOn, hint?.bad && f.wellBad]}>
        <TextInput
          ref={inputRef}
          style={f.input}
          value={value}
          onChangeText={(t) => onChange?.(t.toUpperCase().replace(/\s+/g, ''))}
          placeholder="THEO-4K7Q2X"
          placeholderTextColor="rgba(255,255,255,0.28)"
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          spellCheck={false}
          editable={editable}
          autoFocus={autoFocus}
          keyboardType={KEYBOARD}
          keyboardAppearance="dark"
          selectionColor={Dome.gold}
          maxLength={32}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          accessibilityLabel={label}
        />
        {ok ? <Tick /> : status === 'checking' ? <ActivityIndicator size="small" color={Dome.fg2} /> : null}
      </View>
      {hint ? <Text style={[f.hint, hint.bad && f.hintBad]} accessibilityLiveRegion="polite">{hint.t}</Text> : null}
    </View>
  );
}

const f = StyleSheet.create({
  wrap: { gap: 7 },
  lbl: { paddingLeft: 6, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 17, color: Dome.fg2 },
  well: {
    height: 56, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', backgroundColor: 'rgba(0,0,0,0.30)',
    paddingLeft: 18, paddingRight: 16, flexDirection: 'row', alignItems: 'center', gap: 10,
  },
  wellOn: { borderColor: 'rgba(255,255,255,0.55)' },
  wellBad: { borderColor: Dome.danger },
  input: { flex: 1, padding: 0, fontFamily: DomeType.numeric, fontSize: 15, letterSpacing: 2, color: Dome.fg1 },
  tick: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  hint: { paddingLeft: 6, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 17, color: Dome.link },
  hintBad: { color: Dome.danger },
});
