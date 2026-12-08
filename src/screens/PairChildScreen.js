// Pair — a child signs in on their own phone with the code their parent got
// from Settings. Dome (DO-PairChild), like Login.

import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, KeyboardAvoidingView, Platform,
  ActivityIndicator, ScrollView,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';
import { Fonts } from '../theme';
import { Dome } from '../theme/dome';
import { DomeBackground, Glass, GlassIconButton, GoldButton, useDomeTop, useKeyboardShown } from '../components/dome';
import { ChevronLeft } from '../components/dome/icons';
import { signInWithPairingCode } from '../services/childPairing';
import { registerPushToken } from '../services/notifications';
import { clearPendingInvite } from '../services/minorConsent';

const LEN = 6;
const clean = (t) => t.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, LEN);

export default function PairChildScreen({ navigation }) {
  const top = useDomeTop();
  const kbShown = useKeyboardShown();
  const [code, setCode] = useState('');
  const [focused, setFocused] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef(null);

  useEffect(() => {
    const t = setTimeout(() => input.current?.focus(), 350);
    return () => clearTimeout(t);
  }, []);

  async function submit(value = code) {
    if (busy || value.length !== LEN) return;
    setBusy(true); setError('');
    try {
      const { user } = await signInWithPairingCode(value);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      clearPendingInvite();
      if (user?.id) registerPushToken(user.id).catch(() => {});
      // The signed-in app takes over from here.
    } catch (e) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      setError(e.message);
      setBusy(false);
    }
  }

  function take(text) {
    const v = clean(text);
    setCode(v);
    if (error) setError('');
    if (v.length === LEN) submit(v);
  }

  // Long-pressing the boxes offers the system Paste; this is the obvious way.
  async function pasteCode() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      const text = await Clipboard.getStringAsync();
      if (clean(text || '').length !== LEN) {
        setError('There’s no 6-character code to paste. Copy it again, or type it.');
        return;
      }
      take(text);
    } catch {
      setError('We couldn’t paste. Type the code instead.');
    }
  }

  const boxes = Array.from({ length: LEN }, (_, i) => code[i] || '');

  return (
    <View style={styles.page}>
      <DomeBackground />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={[styles.kv, { paddingTop: top }]}>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={styles.topBar}>
            {navigation.canGoBack() && (
              <GlassIconButton
                iconNode={<ChevronLeft size={18} color={Dome.fg1} />}
                onPress={() => navigation.goBack()}
                label="Back"
              />
            )}
          </View>

          <View style={styles.head}>
            <Text style={styles.h1}>Enter the code from your parent</Text>
            <Text style={styles.sub}>
              They get it in their InBetween app, under Settings. It works once, for 10 minutes.
            </Text>
          </View>

          {/* One real input laid over six boxes: typing, deleting, autofill and the
              long-press Paste menu all land in it. */}
          <View style={styles.boxes}>
            {boxes.map((ch, i) => {
              const current = focused && code.length < LEN && i === code.length;
              return (
                <View key={i} style={[styles.box, current && styles.boxOn, !!error && styles.boxErr]}>
                  {current && !ch ? <View style={styles.caret} /> : <Text style={styles.boxT}>{ch}</Text>}
                </View>
              );
            })}
            <TextInput
              ref={input}
              value={code}
              onChangeText={take}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              autoCapitalize="characters"
              autoCorrect={false}
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              keyboardType={Platform.OS === 'ios' ? 'ascii-capable' : 'visible-password'}
              keyboardAppearance="dark"
              caretHidden
              selectionColor="transparent"
              style={styles.overlayInput}
              accessibilityLabel="Code from your parent, 6 characters"
            />
          </View>

          <TouchableOpacity style={styles.pasteWrap} onPress={pasteCode} activeOpacity={0.75} accessibilityRole="button">
            <Glass radius={22} style={styles.paste}>
              <Text style={styles.pasteT}>Paste code</Text>
            </Glass>
          </TouchableOpacity>

          {!!error && <Text style={styles.error}>{error}</Text>}
        </ScrollView>

        <View style={[styles.foot, kbShown && { paddingBottom: 12 }]}>
          <GoldButton
            label={busy ? 'Signing in' : 'Sign in'}
            icon={busy ? <ActivityIndicator color={Dome.onGold} /> : null}
            onPress={() => submit()}
            disabled={busy || code.length !== LEN}
            height={58}
            full
            textStyle={styles.goldTxt}
          />
          <Text style={styles.footT}>No code? Ask your parent to open InBetween on their phone.</Text>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Dome.bg },
  kv: { flex: 1 },
  scroll: { flex: 1 },
  content: { flexGrow: 1, paddingBottom: 22 },
  topBar: { height: 44, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center' },
  head: { paddingTop: 26, paddingHorizontal: 22 },
  h1: { fontFamily: Fonts.medium, fontSize: 29, lineHeight: 34, letterSpacing: -0.4, color: Dome.fg1, transform: [{ translateY: 1 }] },
  sub: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: Dome.fg2, marginTop: 10 },

  boxes: { flexDirection: 'row', gap: 8, marginTop: 30, marginHorizontal: 16 },
  box: {
    flex: 1, height: 68, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)',
    backgroundColor: 'rgba(0,0,0,0.30)', alignItems: 'center', justifyContent: 'center',
  },
  boxOn: { borderColor: '#FFFFFF', borderWidth: 1.5 },
  boxErr: { borderColor: Dome.danger },
  boxT: { fontFamily: Fonts.medium, fontSize: 28, color: Dome.fg1 },
  caret: { width: 2, height: 28, backgroundColor: '#FFFFFF' },
  overlayInput: { ...StyleSheet.absoluteFillObject, color: 'transparent', backgroundColor: 'transparent', fontSize: 1 },
  pasteWrap: { alignSelf: 'center', marginTop: 18 },
  paste: { height: 44, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  pasteT: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1 },

  error: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 19, color: Dome.danger, textAlign: 'center', marginTop: 14, paddingHorizontal: 22 },
  foot: { paddingHorizontal: 16, paddingBottom: 44, gap: 6 },
  goldTxt: { fontSize: 18 },
  footT: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 19, color: Dome.fg2, textAlign: 'center', paddingTop: 8, paddingHorizontal: 24 },
});
