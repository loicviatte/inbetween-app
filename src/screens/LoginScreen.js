// Login — Dome (DO-Login). "Forgot password?" opens the reset view on this
// same screen (DX-Forgot), then "Check your email" once the link is sent
// (DX-CheckEmail).

import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  ScrollView,
  Linking,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Rect } from 'react-native-svg';
import { supabase } from '../services/supabase/client';
import { registerPushToken } from '../services/notifications';
import { Fonts } from '../theme';
import { Dome } from '../theme/dome';
import { DomeBackground, Glass, GlassIconButton, GoldButton, useDomeTop, useKeyboardShown } from '../components/dome';
import { ChevronLeft } from '../components/dome/icons';
import { isValidEmail } from '../utils/authValidation';
import PasswordField from '../components/PasswordField';

const RESEND_AFTER = 60; // seconds before "Resend" opens again

export default function LoginScreen({ navigation, route }) {
  const top = useDomeTop();
  const kbShown = useKeyboardShown();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  // 'signin' | 'forgot' (DX-Forgot) | 'sent' (DX-CheckEmail) — local views only.
  const [wait, setWait] = useState(0);
  const [mode, setMode] = useState('signin');
  // DEV only: the design review opens a view directly ({ devMode: 'sent' }).
  const devMode = __DEV__ ? route?.params?.devMode : null;
  useEffect(() => { if (devMode) { setMode(devMode); if (devMode === 'sent') setWait(42); } }, [devMode]);

  const emailRef = useRef(null);
  const passwordRef = useRef(null);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function handleLogin() {
    if (resetting) return;
    if (!email.trim() || !password.trim()) {
      setError('Please enter your email and password.');
      return;
    }
    if (!isValidEmail(email)) {
      setError('That email does not look right.');
      return;
    }
    setLoading(true);
    setError('');
    setInfo('');
    const { data: authData, error: err } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (!err && authData?.user?.id) {
      registerPushToken(authData.user.id).catch(() => {}); // fire and forget
    }
    setLoading(false);
    if (err) setError(err.message);
  }

  async function handleForgotPassword() {
    if (loading) return; // sign-in already in flight
    if (!isValidEmail(email)) {
      setError('Enter your email first, then tap Send link.');
      emailRef.current?.focus();
      return;
    }
    setResetting(true);
    setError('');
    setInfo('');
    // Supabase stays silent for an email with no account, so a typo would
    // still read "link sent". Ask first; if the check itself fails, send anyway.
    const { data: exists, error: checkErr } = await supabase.rpc('account_exists_for_email', { p_email: email.trim() });
    if (!checkErr && exists === false) {
      setResetting(false);
      setError(`No account uses ${email.trim()}. Check the spelling, or create an account.`);
      return;
    }
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim());
    setResetting(false);
    if (err) setError(err.message);
    else {
      setInfo(`Reset link sent to ${email.trim()}. Check your inbox, and your spam folder too.`);
      setMode('sent');
      setWait(RESEND_AFTER);
    }
  }

  function go(next) {
    setError('');
    setInfo('');
    setMode(next);
  }

  function openMail() {
    const url = Platform.OS === 'ios' ? 'message://' : 'mailto:';
    Linking.openURL(url).catch(() => {});
  }

  function onBack() {
    if (mode === 'sent') go('forgot');
    else if (mode === 'forgot') go('signin');
    else navigation.goBack();
  }
  const canBack = mode !== 'signin' || navigation.canGoBack();

  const mm = Math.floor(wait / 60);
  const ss = String(wait % 60).padStart(2, '0');

  return (
    <View style={s.page}>
      <DomeBackground />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={[s.kv, { paddingTop: top }]}
      >
        <ScrollView
          style={s.scroll}
          contentContainerStyle={s.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={s.topBar}>
            {canBack && (
              <GlassIconButton
                iconNode={<ChevronLeft size={18} color={Dome.fg1} />}
                onPress={onBack}
                label="Back"
              />
            )}
          </View>

          {mode === 'sent' && (
            <View style={s.mailWrap}>
              <Glass radius={32} style={s.mailIcon}>
                <Svg width={28} height={28} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
                  <Rect x="3.5" y="5.5" width="17" height="13" rx="3" />
                  <Path d="M4.5 8l7.5 5.5L19.5 8" />
                </Svg>
              </Glass>
            </View>
          )}

          <View style={s.head}>
            <Text style={s.h1}>
              {mode === 'signin' ? 'Welcome back' : mode === 'forgot' ? 'Reset your password' : 'Check your email'}
            </Text>
            <Text style={s.sub}>
              {mode === 'signin'
                ? 'Sign in to continue your training.'
                : mode === 'forgot'
                  ? 'We’ll email you a link to choose a new one.'
                  : `We sent a link to ${email.trim()}. Check your spam folder too.`}
            </Text>
          </View>

          {mode !== 'sent' && (
            <View style={s.fields}>
              <View style={s.fieldGroup}>
                <Text style={s.fieldLabel}>Email</Text>
                <View style={s.field}>
                  <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.4)', 'rgba(0,0,0,0)']} style={s.fieldInset} />
                  <TextInput
                    ref={emailRef}
                    style={s.fieldInput}
                    value={email}
                    onChangeText={setEmail}
                    placeholder="you@example.com"
                    placeholderTextColor="#858890"
                    keyboardAppearance="dark"
                    selectionColor={Dome.gold}
                    autoFocus
                    autoCapitalize="none"
                    keyboardType="email-address"
                    autoComplete="email"
                    textContentType="username"
                    returnKeyType={mode === 'forgot' ? 'send' : 'next'}
                    onSubmitEditing={() => (mode === 'forgot' ? handleForgotPassword() : passwordRef.current?.focus())}
                  />
                </View>
              </View>
              {mode === 'signin' && (
                <>
                  <View style={s.fieldGroup}>
                    <Text style={s.fieldLabel}>Password</Text>
                    <PasswordField
                      dome
                      ref={passwordRef}
                      value={password}
                      onChangeText={setPassword}
                      placeholder="Password"
                      autoComplete="password"
                      textContentType="password"
                      returnKeyType="go"
                      onSubmitEditing={handleLogin}
                    />
                  </View>
                  <TouchableOpacity
                    style={s.forgot}
                    onPress={() => go('forgot')}
                    disabled={resetting || loading}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                  >
                    <Text style={s.forgotText}>Forgot password?</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          )}
        </ScrollView>

        <View style={[s.foot, kbShown && { paddingBottom: 12 }]}>
          {!!error && <Text style={s.error}>{error}</Text>}
          {!!info && mode !== 'sent' && <Text style={s.info}>{info}</Text>}

          {mode === 'signin' && (
            <>
              <GoldButton
                label={loading ? 'Signing in' : 'Sign in'}
                icon={loading ? <ActivityIndicator color={Dome.onGold} /> : null}
                onPress={handleLogin}
                disabled={loading || resetting}
                height={58}
                full
                textStyle={s.goldTxt}
              />
              <View style={s.linkRow}>
                <Text style={s.linkMuted}>No account?</Text>
                <TouchableOpacity
                  style={s.linkHit}
                  // Onboarding is the sign-up now; it sits under this screen, past its welcome.
                  onPress={() => navigation.navigate('Onboarding', { startAt: 'role' })}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                >
                  <Text style={s.linkBold}>Create one</Text>
                </TouchableOpacity>
              </View>
              <View style={[s.linkRow, s.linkRowTight]}>
                <Text style={s.linkMuted}>Under 18?</Text>
                <TouchableOpacity
                  style={s.linkHit}
                  onPress={() => navigation.navigate('PairChild')}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                >
                  <Text style={s.linkBold}>I have a code from my parent</Text>
                </TouchableOpacity>
              </View>
            </>
          )}

          {mode === 'forgot' && (
            <>
              <GoldButton
                label={resetting ? 'Sending' : 'Send link'}
                icon={resetting ? <ActivityIndicator color={Dome.onGold} /> : null}
                onPress={handleForgotPassword}
                disabled={resetting || loading}
                height={58}
                full
                textStyle={s.goldTxt}
              />
              <View style={s.linkRow}>
                <TouchableOpacity style={s.linkHit} onPress={() => go('signin')} activeOpacity={0.7} accessibilityRole="button">
                  <Text style={s.linkBold}>Back to sign in</Text>
                </TouchableOpacity>
              </View>
            </>
          )}

          {mode === 'sent' && (
            <>
              <GoldButton label="Open mail app" onPress={openMail} height={58} full textStyle={s.goldTxt} />
              <View style={s.linkRow}>
                {wait > 0 ? (
                  <Text style={s.linkMuted}>Resend in {mm}:{ss}</Text>
                ) : (
                  <TouchableOpacity
                    style={s.linkHit}
                    onPress={handleForgotPassword}
                    disabled={resetting}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                  >
                    <Text style={s.linkBold}>{resetting ? 'Sending…' : 'Resend link'}</Text>
                  </TouchableOpacity>
                )}
              </View>
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: Dome.bg },
  kv: { flex: 1 },
  scroll: { flex: 1 },
  content: { flexGrow: 1, paddingBottom: 22 },
  topBar: { height: 44, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center' },
  mailWrap: { paddingTop: 60, paddingHorizontal: 22 },
  mailIcon: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center' },
  head: { paddingTop: 26, paddingHorizontal: 22 },
  h1: { fontFamily: Fonts.medium, fontSize: 34, lineHeight: 40, letterSpacing: -0.4, color: Dome.fg1, transform: [{ translateY: 1 }] },
  sub: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: Dome.fg2, marginTop: 10 },
  fields: { paddingTop: 30, paddingHorizontal: 16, gap: 16 },
  fieldGroup: { gap: 7 },
  fieldLabel: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 17, color: Dome.fg2, paddingLeft: 6 },
  field: {
    height: 56,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.30)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 18,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  fieldInset: { position: 'absolute', top: 0, left: 0, right: 0, height: 3 },
  fieldInput: { height: 54, paddingVertical: 0, fontFamily: Fonts.regular, fontSize: 16, color: Dome.fg1 },
  forgot: { alignSelf: 'flex-end', height: 44, marginTop: -7, justifyContent: 'center', paddingRight: 6, paddingLeft: 12 },
  forgotText: { fontFamily: Fonts.regular, fontSize: 14, color: Dome.link },

  foot: { paddingHorizontal: 16, paddingBottom: 44, gap: 6 },
  error: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 19, color: Dome.danger, textAlign: 'center', paddingHorizontal: 6, marginBottom: 6 },
  info: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 19, color: Dome.success, textAlign: 'center', paddingHorizontal: 6, marginBottom: 6 },
  goldTxt: { fontSize: 18 },
  linkRow: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  linkRowTight: { marginTop: -10 },
  linkHit: { height: 44, justifyContent: 'center' },
  linkMuted: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  linkBold: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.fg1 },
});
