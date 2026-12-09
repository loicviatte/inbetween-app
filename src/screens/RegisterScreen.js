// Register — multi-step onboarding flow (Dome: dark ground, glass, gold CTA).
//
// Flow (student): form → role (1/5) → dance (2/5) → studio (3/5, skip)
//   → lessons (4/5, skip) → solo (5/5, skip)
//   → ready → confirm (only when email confirmation is on).
// Coaches get the short path: role → dance → studio → ready.
//
// The account is created at the END of the flow ("Enter InBetween" on the
// ready screen): with email confirmation enabled signUp returns no session,
// so onboarding answers travel in the auth metadata and the handle_new_user
// trigger copies them into public.users. When a session IS returned we also
// write the row directly and App.js's onAuthStateChange swaps navigators.
//
// Layout follows the artboards DO-Register1 (form) and DO-Register2 (lessons);
// the other steps borrow DO-Role / DO-Studio / DX-CheckEmail.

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
  Animated,
  Linking,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Circle, Rect } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { supabase } from '../services/supabase/client';
import { Fonts } from '../theme';
import { Dome, DomeType } from '../theme/dome';
import { DomeBackground, DomeCard, Glass, GlassIconButton, GoldButton, useDomeTop, useKeyboardShown } from '../components/dome';
import { ChevronLeft } from '../components/dome/icons';
import { filterStudios, hasExactMatch } from '../utils/studioMatch';
import { isValidEmail, passwordStrength } from '../utils/authValidation';
import PasswordField from '../components/PasswordField';

const TERMS_URL = 'https://www.useinbetween.com/terms';
const PRIVACY_URL = 'https://www.useinbetween.com/privacy';

const ROLE_OPTIONS = [
  { value: 'student', title: 'Student', desc: 'Train your focus points' },
  { value: 'coach', title: 'Coach', desc: 'Run lessons & assign focus' },
];

const DANCE_OPTIONS = [
  { value: 'Latin', title: 'Latin', desc: 'Cha Cha, Rumba, Samba…' },
  { value: 'Ballroom', title: 'Ballroom', desc: 'Waltz, Tango, Foxtrot…' },
  { value: 'Latin & Ballroom', title: 'Both styles', desc: 'Latin & Ballroom' },
];

const SOLO_OPTIONS = [
  { value: 'few_per_month', title: 'A few times a month', chip: 'Solo: a few / mo' },
  { value: '1_2_per_week', title: '1 to 2 times a week', chip: 'Solo: 1 to 2 / wk' },
  { value: '3_4_per_week', title: '3 to 4 times a week', chip: 'Solo: 3 to 4 / wk' },
  { value: 'almost_daily', title: 'Almost daily', chip: 'Solo: daily' },
];

const LESSONS_DEFAULT = 3;
const LESSONS_MIN = 0;
const LESSONS_MAX = 10; // capped — the top of the range reads "10+"

// The screen's bottom edge (the artboards keep 44pt under the last control).
const FOOT_BOTTOM = 44;
const PLACEHOLDER = Dome.muted;

// Light tactile feedback on selection. No-op on devices without a haptics
// engine; never let it throw into the UI.
function haptic() {
  Haptics.selectionAsync().catch(() => {});
}

function strengthColor(level) {
  // Red is reserved for level 0 (below the 6-char minimum, actually blocked).
  // A valid-but-weak password reads amber, not the same red as error states.
  if (level === 0) return Dome.danger;
  if (level === 1) return Dome.warning;
  if (level === 2) return Dome.gold;
  return Dome.success;
}

// Progress steps per role — the account form sits before the bar starts.
function progressStepsFor(role) {
  return role === 'coach'
    ? ['role', 'dance', 'studio']
    : ['role', 'dance', 'studio', 'lessons', 'solo'];
}

// DO-Role's step dots: done 70% white, current a 22pt gold dash, to come 28%.
function StepDots({ steps, current }) {
  const idx = steps.indexOf(current);
  return (
    <View style={styles.dots} accessibilityRole="image" accessibilityLabel={`Step ${idx + 1} of ${steps.length}`}>
      {steps.map((s, i) => (i === idx ? (
        <LinearGradient key={s} colors={['rgba(240,194,74,0.25)', Dome.goldSoft]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.dotOn} />
      ) : (
        <View key={s} style={[styles.dot, i < idx && styles.dotDone]} />
      )))}
    </View>
  );
}

function TopBar({ onBack, steps, current }) {
  return (
    <View style={styles.topBar}>
      <GlassIconButton iconNode={<ChevronLeft size={18} color={Dome.fg1} />} label="Back" onPress={onBack} />
      {steps ? <StepDots steps={steps} current={current} /> : null}
      <View style={styles.topBarSpacer} />
    </View>
  );
}

// The white tick in a 24pt round (selected) or the empty 1.5pt ring.
function Radio({ on }) {
  return on ? (
    <View style={styles.radioOn}>
      <Svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="#000000" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M5 12.5l4.5 4.5L19 7.5" />
      </Svg>
    </View>
  ) : <View style={styles.radioOff} />;
}

// DO-Role's choice card: warm + brighter rim when picked, cool otherwise.
function OptionRow({ title, desc, selected, onPress }) {
  return (
    <DomeCard
      tone={selected ? 'warm' : 'cool'}
      radius={26}
      style={styles.opt}
      contentStyle={styles.optIn}
      onPress={() => { haptic(); onPress(); }}
      accessibilityRole="radio"
      accessibilityLabel={title}
    >
      {selected ? <View pointerEvents="none" style={styles.optSelRim} /> : null}
      <View style={styles.optBody}>
        <Text style={styles.optTitle}>{title}</Text>
        {desc ? <Text style={styles.optDesc}>{desc}</Text> : null}
      </View>
      <Radio on={selected} />
    </DomeCard>
  );
}

// The artboard's input: a dark well, 56pt, 20pt corners, label above.
// bare: the child draws its own box (PasswordField dome).
function Field({ label, children, style, bare }) {
  return (
    <View style={[styles.fieldGroup, style]}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {bare ? children : (
        <View style={styles.field}>
          {/* CSS `inset 0 1px 2px rgba(0,0,0,0.4)`: a dark lip under the top rim. */}
          <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.4)', 'rgba(0,0,0,0)']} style={styles.fieldInset} />
          {children}
        </View>
      )}
    </View>
  );
}

// The one gold action at the foot of every step (58pt, 18pt label).
function Cta({ label, onPress, disabled, loading }) {
  return (
    <View style={styles.ctaShadow}>
      <GoldButton
        label={loading ? '' : label}
        icon={loading ? <ActivityIndicator color={Dome.onGold} /> : null}
        onPress={onPress}
        disabled={disabled}
        height={58}
        full
        textStyle={styles.ctaText}
        accessibilityLabel={label}
      />
    </View>
  );
}

function SearchIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={Dome.fg2} strokeWidth={2} strokeLinecap="round">
      <Circle cx="11" cy="11" r="6.5" />
      <Path d="M16 16l4.5 4.5" />
    </Svg>
  );
}

function PlusIcon({ color = Dome.link }) {
  return (
    <Svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round">
      <Path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

// The 64pt glass medallion above a final screen's title (DX-CheckEmail).
function Medallion({ kind }) {
  return (
    <Glass radius={32} style={styles.medal}>
      <Svg width={28} height={28} viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
        {kind === 'mail' ? (
          <>
            <Rect x="3.5" y="5.5" width="17" height="13" rx="3" />
            <Path d="M4.5 8l7.5 5.5L19.5 8" />
          </>
        ) : (
          <Path d="M5 12.5l4.5 4.5L19 7.5" />
        )}
      </Svg>
    </Glass>
  );
}

export default function RegisterScreen({ navigation, route }) {
  // DEV: design review opens a step directly ({ devStep: 'lessons' }).
  const [step, setStep] = useState((__DEV__ && route?.params?.devStep) || 'form');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('');
  const [danceStyle, setDanceStyle] = useState('');

  // Studio step. The user types in studioQuery; we filter the list as they
  // type. Picking a row sets selectedStudioId. A coach can also tap
  // "Create '<typed>'" to defer studio creation until after signUp completes.
  const [studios, setStudios] = useState([]);
  const [studiosLoading, setStudiosLoading] = useState(false);
  const [studioQuery, setStudioQuery] = useState('');
  const [selectedStudioId, setSelectedStudioId] = useState(null);
  const [createMode, setCreateMode] = useState(false);

  const [lessonsPerMonth, setLessonsPerMonth] = useState(LESSONS_DEFAULT);
  const [soloFrequency, setSoloFrequency] = useState(null);

  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const nameRef = useRef(null);
  const emailRef = useRef(null);
  const passwordRef = useRef(null);

  // Step-change transition: the body fades + slides in. Driven from the
  // navigation handlers (not a [step] effect) so the first paint is never the
  // wrong opacity. anim starts at 1 — the form is visible immediately with no
  // flash and no entrance animation — and each goTo resets it to 0 *before*
  // the next step renders, then animates back to 1. dirRef flips the slide
  // direction: forward enters from the right, Back from the left.
  const anim = useRef(new Animated.Value(1)).current;
  const dirRef = useRef(1);

  function animateStepIn(dir) {
    dirRef.current = dir;
    anim.setValue(0);
    Animated.timing(anim, { toValue: 1, duration: 240, useNativeDriver: true }).start();
  }

  const progressSteps = progressStepsFor(role);

  function goTo(next, dir = 1) {
    setError('');
    setInfo('');
    animateStepIn(dir);
    setStep(next);
  }

  function goNext() {
    if (step === 'form') return goTo('role');
    const idx = progressSteps.indexOf(step);
    if (idx === progressSteps.length - 1) return goTo('ready');
    goTo(progressSteps[idx + 1]);
  }

  function goBack() {
    if (step === 'form') return navigation.goBack();
    if (step === 'ready') return goTo(progressSteps[progressSteps.length - 1], -1);
    const idx = progressSteps.indexOf(step);
    if (idx <= 0) return goTo('form', -1);
    goTo(progressSteps[idx - 1], -1);
  }

  function handleFormContinue() {
    if (!name.trim() || !email.trim() || !password.trim()) {
      setError('Please fill in all fields.');
      return;
    }
    if (!isValidEmail(email)) {
      setError('That email does not look right.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    goNext();
  }

  // Load studios when entering the studio step. RLS allows anon SELECT, so
  // this works without an authenticated session.
  useEffect(() => {
    if (step !== 'studio') return;
    let cancelled = false;
    setStudiosLoading(true);
    supabase
      .from('studios')
      .select('id, name')
      .order('name', { ascending: true })
      .then(({ data }) => {
        if (cancelled) return;
        setStudios(data || []);
        setStudiosLoading(false);
      });
    return () => { cancelled = true; };
  }, [step]);

  async function handleSubmit() {
    setLoading(true);
    setError('');

    // Onboarding answers ride along in the auth metadata so the
    // handle_new_user trigger can persist them even when email confirmation
    // means we get no session back.
    const metadata = { name: name.trim(), role, dance_style: danceStyle };
    if (!createMode && selectedStudioId) metadata.studio_id = selectedStudioId;
    if (role === 'student') {
      if (lessonsPerMonth != null) metadata.lessons_per_month = lessonsPerMonth;
      if (soloFrequency) metadata.solo_practice_frequency = soloFrequency;
    }

    const { data, error: signUpErr } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: metadata },
    });

    if (signUpErr) {
      setLoading(false);
      setError(signUpErr.message);
      return;
    }

    const userId = data?.user?.id;

    // Email confirmation enabled → no session yet, can't write the users row
    // directly; the trigger has already copied the metadata.
    if (!data?.session) {
      setLoading(false);
      goTo('confirm');
      return;
    }

    // Coach is registering a brand-new studio. Gated on role so a stale
    // createMode can never let a student insert a studio.
    let studioId = selectedStudioId;
    if (role === 'coach' && createMode && studioQuery.trim()) {
      const { data: created, error: createErr } = await supabase
        .from('studios')
        .insert({ name: studioQuery.trim(), created_by: userId })
        .select('id')
        .single();
      if (createErr) {
        setLoading(false);
        setError(createErr.code === '23505'
          ? 'A studio with that name already exists.'
          : (createErr.message || 'Could not create studio.'));
        return;
      }
      studioId = created.id;
    }

    if (userId) {
      await supabase
        .from('users')
        .update({ role, dance_style: danceStyle, studio_id: studioId || null })
        .eq('id', userId);
      if (role === 'student') {
        // Separate write so an un-migrated column can never block sign-up.
        // We surface (don't swallow) the error: if 20260611 hasn't been
        // applied these columns don't exist and the write fails — sign-up
        // still succeeds, but the miss should be visible in logs.
        const { error: stuErr } = await supabase
          .from('users')
          .update({
            lessons_per_month: lessonsPerMonth,
            solo_practice_frequency: soloFrequency,
          })
          .eq('id', userId);
        if (stuErr) {
          console.warn('[register] student fields not saved (is migration 20260611 applied?):', stuErr.message);
        }
      }
    }

    setLoading(false);
    // App.js's onAuthStateChange swaps to the home navigator now that the
    // session is in place.
  }

  async function handleResend() {
    setResending(true);
    setError('');
    setInfo('');
    const { error: err } = await supabase.auth.resend({ type: 'signup', email: email.trim() });
    setResending(false);
    if (err) setError(err.message);
    else setInfo('Confirmation email sent again.');
  }


  const domeTop = useDomeTop();


  const kbShown = useKeyboardShown();

  // DEV: design review of the age check, which has no logged-out route.
  if (__DEV__ && route?.params?.devAgeCheck) {
    const AgeCheckScreen = require('./AgeCheckScreen').default;
    return <AgeCheckScreen devStage={route.params.devAgeCheck} />;
  }

  // ── Final screens (no step dots) ─────────────────────────────────────────

  if (step === 'confirm') {
    return (
      <View style={styles.page}>
        <DomeBackground />
        <View style={[styles.col, { paddingTop: domeTop }]}>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollIn} showsVerticalScrollIndicator={false}>
            <View style={styles.topBar} />
            <View style={styles.medalWrap}><Medallion kind="mail" /></View>
            <View style={styles.head}>
              <Text style={styles.h1Big}>Check your email</Text>
              <Text style={styles.sub}>
                We sent a confirmation link to {email.trim()}. Confirm it, then sign in.
              </Text>
              <Text style={styles.note}>No email? Check your spam folder.</Text>
            </View>
            {!!error && <Text style={styles.error}>{error}</Text>}
            {!!info && <Text style={styles.info}>{info}</Text>}
          </ScrollView>
          <ScrollFade />
          <View style={styles.foot}>
            <Cta label="Go to sign in" onPress={() => navigation.navigate('Login')} />
            <TouchableOpacity
              style={styles.footLink}
              onPress={handleResend}
              disabled={resending}
              activeOpacity={0.7}
              accessibilityRole="button"
            >
              <Text style={styles.footLinkMuted}>
                {resending ? 'Sending…' : 'Resend confirmation email'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  }

  if (step === 'ready') {
    const firstName = name.trim().split(/\s+/)[0];
    const danceLabel = danceStyle === 'Latin & Ballroom' ? 'Ten Dance' : danceStyle;
    const studioName = createMode
      ? studioQuery.trim()
      : (studios.find((s) => s.id === selectedStudioId)?.name || '');
    const soloChip = role === 'student' && soloFrequency
      ? (SOLO_OPTIONS.find((o) => o.value === soloFrequency)?.chip || '')
      : '';
    const chips = [
      role === 'coach' ? 'Coach' : 'Student',
      danceLabel,
      studioName,
      role === 'student' && lessonsPerMonth != null
        ? `${lessonsPerMonth >= LESSONS_MAX ? `${LESSONS_MAX}+` : lessonsPerMonth} lessons / mo`
        : '',
      soloChip,
    ].filter(Boolean);

    return (
      <View style={styles.page}>
        <DomeBackground />
        <View style={[styles.col, { paddingTop: domeTop }]}>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollIn} showsVerticalScrollIndicator={false}>
            <TopBar onBack={goBack} />
            <View style={styles.medalWrap}><Medallion kind="check" /></View>
            <View style={styles.head}>
              <Text style={styles.h1Big}>You're all set,{'\n'}{firstName}.</Text>
              <Text style={styles.sub}>
                {role === 'coach'
                  ? 'Your coach dashboard is ready for your first lesson.'
                  : 'Your home screen is ready for your first focus points.'}
              </Text>
            </View>
            <View style={styles.recap}>
              {chips.map((c) => (
                <Glass key={c} radius={16} shadow={false} style={styles.recapChip}>
                  <Text style={styles.recapChipText}>{c}</Text>
                </Glass>
              ))}
            </View>
            {!!error && <Text style={styles.error}>{error}</Text>}
          </ScrollView>
          <ScrollFade />
          <View style={styles.foot}>
            <Cta label="Enter InBetween" onPress={handleSubmit} disabled={loading} loading={loading} />
          </View>
        </View>
      </View>
    );
  }

  // ── Step bodies (shared scroll scaffold) ─────────────────────────────────

  let body = null;
  let foot = null;
  const continueLabel = 'Continue';
  let onContinue = goNext;

  if (step === 'form') {
    const pw = passwordStrength(password);
    onContinue = handleFormContinue;
    body = (
      <>
        <View style={styles.head}>
          <Text style={styles.h1Big}>Create your account</Text>
          <Text style={styles.sub}>Takes about a minute.</Text>
        </View>
        <View style={styles.fields}>
          <Field label="Your name">
            <TextInput
              ref={nameRef}
              style={styles.input}
              value={name}
              onChangeText={setName}
              placeholder="Your name"
              placeholderTextColor={PLACEHOLDER}
              keyboardAppearance="dark"
              selectionColor={Dome.gold}
              autoFocus
              autoComplete="name"
              textContentType="name"
              returnKeyType="next"
              onSubmitEditing={() => emailRef.current?.focus()}
            />
          </Field>
          <Field label="Email">
            <TextInput
              ref={emailRef}
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              placeholderTextColor={PLACEHOLDER}
              keyboardAppearance="dark"
              selectionColor={Dome.gold}
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
              textContentType="username"
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
            />
          </Field>
          <View>
            <Field label="Password" bare>
              <PasswordField
                dome
                ref={passwordRef}
                value={password}
                onChangeText={setPassword}
                placeholder="Min. 6 characters"
                autoComplete="new-password"
                textContentType="newPassword"
                returnKeyType="done"
                onSubmitEditing={handleFormContinue}
              />
            </Field>
            {/* Always mounted so showing/clearing the meter never shifts the
                button below it; children only appear once typing starts. */}
            <View style={styles.pwMeter}>
              {password.length > 0 && (
                <>
                  <View style={styles.pwBars}>
                    {[0, 1, 2].map((i) => (
                      <View
                        key={i}
                        style={[
                          styles.pwBar,
                          i < pw.level && { backgroundColor: strengthColor(pw.level) },
                        ]}
                      />
                    ))}
                  </View>
                  {!!pw.label && (
                    <Text style={[styles.pwLabel, { color: strengthColor(pw.level) }]}>
                      {pw.label}
                    </Text>
                  )}
                </>
              )}
            </View>
          </View>
        </View>
      </>
    );
    foot = (
      <>
        <Text style={styles.legal}>
          By continuing you agree to our{' '}
          <Text style={styles.legalLink} onPress={() => Linking.openURL(TERMS_URL)} accessibilityRole="link">Terms</Text>
          {' '}and{' '}
          <Text style={styles.legalLink} onPress={() => Linking.openURL(PRIVACY_URL)} accessibilityRole="link">{'Privacy\u00A0Policy'}</Text>
          .
        </Text>
        <TouchableOpacity
          style={styles.footLink}
          onPress={() => navigation.navigate('Login')}
          activeOpacity={0.7}
          accessibilityRole="button"
        >
          <Text style={styles.footLinkMuted}>
            Already have an account?{'  '}<Text style={styles.footLinkStrong}>Sign in</Text>
          </Text>
        </TouchableOpacity>
      </>
    );
  } else if (step === 'role') {
    onContinue = () => {
      if (!role) { setError('Pick how you\'ll use InBetween.'); return; }
      goNext();
    };
    body = (
      <>
        <View style={styles.head}>
          <Text style={styles.h1}>How will you use InBetween?</Text>
          <Text style={styles.sub}>So we set up the right home screen for you.</Text>
        </View>
        <View style={styles.options}>
          {ROLE_OPTIONS.map((o) => (
            <OptionRow
              key={o.value}
              title={o.title}
              desc={o.desc}
              selected={role === o.value}
              onPress={() => {
                // Switching role clears studio creation state — only coaches
                // can create a studio, and a stale createMode from a previous
                // coach selection must not let a student insert one.
                if (o.value !== role) {
                  setCreateMode(false);
                  if (o.value !== 'coach') setSelectedStudioId(null);
                }
                setRole(o.value);
                setError('');
              }}
            />
          ))}
        </View>
      </>
    );
  } else if (step === 'dance') {
    onContinue = () => {
      if (!danceStyle) { setError('Pick your dance style.'); return; }
      goNext();
    };
    body = (
      <>
        <View style={styles.head}>
          <Text style={styles.h1}>Your dance style</Text>
          <Text style={styles.sub}>Pick one, or both for Ten Dance.</Text>
        </View>
        <View style={styles.options}>
          {DANCE_OPTIONS.map((o) => (
            <OptionRow
              key={o.value}
              title={o.title}
              desc={o.desc}
              selected={danceStyle === o.value}
              onPress={() => { setDanceStyle(o.value); setError(''); }}
            />
          ))}
        </View>
      </>
    );
  } else if (step === 'studio') {
    const allowCreate = role === 'coach';
    const trimmed = studioQuery.trim();
    const matches = filterStudios(studios, studioQuery);
    const showCreate = allowCreate && trimmed.length >= 2 && !hasExactMatch(studios, trimmed);

    // Studio is required — no Skip. A student must be tied to a studio to sync
    // with their coaches and classes.
    onContinue = () => {
      if (!selectedStudioId && !createMode) {
        setError('Pick your studio to continue.');
        return;
      }
      goNext();
    };
    const rows = [];
    matches.forEach((s) => {
      const on = !createMode && selectedStudioId === s.id;
      rows.push(
        <TouchableOpacity
          key={s.id}
          style={[styles.studioRow, on && styles.studioRowOn]}
          onPress={() => {
            haptic();
            setSelectedStudioId(s.id);
            setStudioQuery(s.name);
            setCreateMode(false);
            setError('');
          }}
          activeOpacity={0.7}
          accessibilityRole="radio"
          accessibilityState={{ selected: on }}
        >
          <Text style={[styles.studioName, on && styles.studioNameOn]} numberOfLines={2}>{s.name}</Text>
          {on ? <Radio on /> : null}
        </TouchableOpacity>,
      );
    });
    if (showCreate) {
      rows.push(
        <TouchableOpacity
          key="__create"
          style={[styles.createRow, createMode && styles.studioRowOn]}
          onPress={() => { haptic(); setCreateMode(true); setSelectedStudioId(null); setError(''); }}
          activeOpacity={0.7}
          accessibilityRole="radio"
          accessibilityState={{ selected: createMode }}
        >
          <PlusIcon color={createMode ? Dome.fg1 : Dome.link} />
          <Text style={[styles.createRowText, createMode && styles.studioNameOn]} numberOfLines={1}>Create "{trimmed}"</Text>
          {createMode ? <Radio on /> : null}
        </TouchableOpacity>,
      );
    }
    body = (
      <>
        <View style={styles.head}>
          <Text style={styles.h1}>Find your studio</Text>
          <Text style={styles.sub}>Connect to sync your coaches & lessons.</Text>
        </View>

        <View style={styles.searchWrap}>
          <View style={styles.search}>
            <SearchIcon />
            <TextInput
              style={styles.searchInput}
              value={studioQuery}
              onChangeText={(t) => {
                setStudioQuery(t);
                // Typing past the picked match unselects it so the user can
                // freely refine the search.
                if (selectedStudioId) {
                  const stillMatches = studios.find((s) => s.id === selectedStudioId);
                  if (!stillMatches || stillMatches.name.toLowerCase() !== t.trim().toLowerCase()) {
                    setSelectedStudioId(null);
                  }
                }
                setCreateMode(false);
                setError('');
              }}
              placeholder="Search studios…"
              placeholderTextColor={PLACEHOLDER}
              keyboardAppearance="dark"
              selectionColor={Dome.gold}
              autoCorrect={false}
              autoCapitalize="words"
            />
            {!!studioQuery && (
              <TouchableOpacity
                onPress={() => { setStudioQuery(''); setSelectedStudioId(null); setCreateMode(false); }}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={Dome.fg2} strokeWidth={2} strokeLinecap="round">
                  <Path d="M7 7l10 10M17 7L7 17" />
                </Svg>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {studiosLoading ? (
          <View style={{ paddingVertical: 40, alignItems: 'center' }}>
            <ActivityIndicator color={Dome.fg1} />
          </View>
        ) : (
          <>
            {rows.length > 0 && (
              <DomeCard tone="cool" style={styles.listCard} contentStyle={styles.listCardIn}>
                {rows.map((r, i) => (
                  <React.Fragment key={r.key}>
                    {i > 0 && <View style={styles.rowLine} />}
                    {r}
                  </React.Fragment>
                ))}
              </DomeCard>
            )}
            {matches.length === 0 && trimmed.length > 0 && !showCreate && (
              <Text style={styles.note}>No studios match "{trimmed}".</Text>
            )}
          </>
        )}
      </>
    );
  } else if (step === 'lessons') {
    const shown = lessonsPerMonth ?? LESSONS_DEFAULT;
    onContinue = () => { setLessonsPerMonth(shown); goNext(); };
    body = (
      <>
        <View style={styles.head}>
          <Text style={styles.h1}>How many private lessons a month?</Text>
          <Text style={styles.sub}>On average, so the app fits your real rhythm.</Text>
        </View>
        <View style={styles.stepper}>
          <TouchableOpacity
            onPress={() => { haptic(); setLessonsPerMonth(Math.max(LESSONS_MIN, shown - 1)); }}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="One less"
          >
            <Glass radius={30} style={styles.stepperBtn}>
              <Text style={styles.stepperSign}>−</Text>
            </Glass>
          </TouchableOpacity>
          <Text style={styles.stepperNum} accessibilityLiveRegion="polite">{shown >= LESSONS_MAX ? `${LESSONS_MAX}+` : shown}</Text>
          <TouchableOpacity
            onPress={() => { haptic(); setLessonsPerMonth(Math.min(LESSONS_MAX, shown + 1)); }}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="One more"
          >
            <Glass radius={30} style={styles.stepperBtn}>
              <Text style={styles.stepperSign}>+</Text>
            </Glass>
          </TouchableOpacity>
        </View>
        <Text style={styles.stepperUnit}>private lessons a month</Text>
        <Text style={styles.stepperHint}>Helps us time reminders before each lesson.</Text>
      </>
    );
  } else if (step === 'solo') {
    onContinue = () => {
      if (!soloFrequency) { setError('Pick one to continue.'); return; }
      goNext();
    };
    body = (
      <>
        <View style={styles.head}>
          <Text style={styles.h1}>How often do you train solo?</Text>
          <Text style={styles.sub}>Between lessons, on your own.</Text>
        </View>
        <View style={styles.options}>
          {SOLO_OPTIONS.map((o) => (
            <OptionRow
              key={o.value}
              title={o.title}
              selected={soloFrequency === o.value}
              onPress={() => { setSoloFrequency(o.value); setError(''); }}
            />
          ))}
        </View>
      </>
    );
  }

  const showProgress = step !== 'form';

  return (
    <View style={styles.page}>
      <DomeBackground />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={[styles.kv, { paddingTop: domeTop }]}
      >
        {/* KeyboardAvoidingView owns its paddingBottom: the 44pt sits inside. */}
        <View style={[styles.col, kbShown && { paddingBottom: 12 }]}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollIn}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <TopBar
            onBack={goBack}
            steps={showProgress ? progressSteps : null}
            current={step}
          />
          <Animated.View
            style={{
              opacity: anim,
              transform: [{ translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [18 * dirRef.current, 0] }) }],
            }}
          >
            {body}
          </Animated.View>
          {!!error && <Text style={styles.error}>{error}</Text>}
          {!!info && <Text style={styles.info}>{info}</Text>}
        </ScrollView>
        <ScrollFade />
        <View style={styles.foot}>
          <Cta label={continueLabel} onPress={onContinue} />
          {foot}
        </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

// The artboards fade the last 22pt of the scrolling area into the ground (a CSS
// mask); here a gradient to the ground colour over the same band.
function ScrollFade() {
  return (
    <View pointerEvents="none" style={styles.fadeWrap}>
      <LinearGradient colors={['rgba(5,7,11,0)', Dome.bg]} style={styles.fade} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Dome.bg },
  kv: { flex: 1 },
  col: { flex: 1, paddingBottom: FOOT_BOTTOM },
  scroll: { flex: 1 },
  scrollIn: { flexGrow: 1, paddingBottom: 22 },
  fadeWrap: { height: 0, zIndex: 2 },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 22 },

  topBar: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Dome.side,
  },
  topBarSpacer: { width: 44 },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 6, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.28)' },
  dotDone: { backgroundColor: 'rgba(255,255,255,0.7)' },
  dotOn: { width: 22, height: 3, borderRadius: 2 },

  head: { paddingTop: 26, paddingHorizontal: Dome.textSide },
  h1Big: {
    fontFamily: Fonts.medium,
    fontSize: 34,
    lineHeight: 40,
    letterSpacing: -0.4,
    color: Dome.fg1,
  },
  h1: {
    fontFamily: Fonts.medium,
    fontSize: 29,
    lineHeight: 34,
    letterSpacing: -0.4,
    color: Dome.fg1,
  },
  sub: {
    fontFamily: Fonts.regular,
    fontSize: 16,
    lineHeight: 23,
    color: Dome.fg2,
    marginTop: 10,
  },
  note: {
    fontFamily: Fonts.regular,
    fontSize: 13.5,
    lineHeight: 19,
    color: Dome.fg2,
    marginTop: 14,
    marginHorizontal: Dome.textSide,
  },

  fields: { gap: 16, paddingTop: 28, paddingHorizontal: Dome.side },
  fieldGroup: { gap: 7 },
  fieldLabel: {
    fontFamily: Fonts.regular,
    fontSize: 13.5,
    lineHeight: 17.25,
    color: Dome.fg2,
    paddingLeft: 6,
  },
  field: {
    height: 56,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.30)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    overflow: 'hidden',
  },
  fieldInset: { position: 'absolute', top: 0, left: 0, right: 0, height: 3 },
  input: {
    flex: 1,
    alignSelf: 'stretch',
    fontFamily: Fonts.regular,
    fontSize: 16,
    color: Dome.fg1,
    padding: 0,
  },
  pwMeter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 14,
    marginTop: 8,
    paddingHorizontal: 6,
  },
  pwBars: { flexDirection: 'row', gap: 4, flex: 1 },
  pwBar: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  pwLabel: {
    fontFamily: Fonts.medium,
    fontSize: 12,
  },

  options: { gap: 10, marginTop: 24 },
  opt: { marginHorizontal: Dome.side },
  optIn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingTop: 17,
    paddingBottom: 17,
    paddingLeft: 23,
    paddingRight: 19,
  },
  optSelRim: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    borderRadius: 26, borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)',
  },
  optBody: { flex: 1 },
  optTitle: {
    fontFamily: Fonts.medium,
    fontSize: 17,
    lineHeight: 22,
    color: Dome.fg1,
  },
  optDesc: {
    fontFamily: Fonts.regular,
    fontSize: 14,
    lineHeight: 19,
    color: Dome.fg2,
    marginTop: 3,
  },
  radioOn: {
    width: 24, height: 24, borderRadius: 12, backgroundColor: '#FFFFFF',
    alignItems: 'center', justifyContent: 'center',
  },
  radioOff: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: Dome.muted },

  searchWrap: { paddingTop: 22, paddingHorizontal: Dome.side, paddingBottom: 12 },
  search: {
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(0,0,0,0.30)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  searchInput: {
    flex: 1,
    alignSelf: 'stretch',
    fontFamily: Fonts.regular,
    fontSize: 16,
    color: Dome.fg1,
    padding: 0,
  },
  listCard: { marginHorizontal: Dome.side },
  listCardIn: { paddingVertical: 5 },
  rowLine: { height: 1, marginLeft: 23, backgroundColor: Dome.hairline },
  studioRow: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 10,
    paddingLeft: 23,
    paddingRight: 19,
  },
  studioRowOn: { backgroundColor: 'rgba(255,255,255,0.05)' },
  studioName: { flex: 1, fontFamily: Fonts.regular, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  studioNameOn: { fontFamily: Fonts.medium, color: Dome.fg1 },
  createRow: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 23,
    paddingRight: 19,
  },
  createRowText: { flex: 1, fontFamily: Fonts.regular, fontSize: 16, color: Dome.link },

  stepper: {
    marginTop: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 34,
  },
  stepperBtn: {
    width: 60,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperSign: {
    fontFamily: DomeType.light,
    fontSize: 28,
    lineHeight: 34,
    color: Dome.fg1,
  },
  stepperNum: {
    fontFamily: DomeType.numeric,
    fontSize: 96,
    lineHeight: 96,
    letterSpacing: -4,
    color: Dome.fg1,
    minWidth: 96,
    textAlign: 'center',
    // Michroma sits high in its line on iOS: down onto the design's baseline.
    transform: [{ translateY: 19 }],
  },
  stepperUnit: {
    alignSelf: 'center',
    marginTop: 14,
    fontFamily: Fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: Dome.link,
  },
  stepperHint: {
    alignSelf: 'center',
    marginTop: 4,
    fontFamily: Fonts.regular,
    fontSize: 14,
    lineHeight: 18,
    color: Dome.fg2,
  },

  medalWrap: { paddingTop: 60, paddingHorizontal: Dome.textSide },
  medal: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center' },
  recap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 22,
    paddingHorizontal: Dome.side,
  },
  recapChip: { height: 32, paddingHorizontal: 14, justifyContent: 'center' },
  recapChipText: {
    fontFamily: Fonts.regular,
    fontSize: 13.5,
    color: Dome.fg1,
  },

  error: {
    fontFamily: Fonts.regular,
    fontSize: 13.5,
    lineHeight: 19,
    color: Dome.danger,
    marginTop: 14,
    marginHorizontal: Dome.textSide,
  },
  info: {
    fontFamily: Fonts.medium,
    fontSize: 13.5,
    lineHeight: 19,
    color: Dome.success,
    marginTop: 14,
    marginHorizontal: Dome.textSide,
  },

  foot: { gap: 6, paddingHorizontal: Dome.side },
  ctaShadow: {
    borderRadius: 29,
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 15,
    shadowOffset: { width: 0, height: 14 },
  },
  ctaText: { fontSize: 18, letterSpacing: 0 },
  legal: {
    fontFamily: Fonts.regular,
    fontSize: 13,
    lineHeight: 18,
    color: Dome.fg2,
    textAlign: 'center',
    paddingTop: 4,
    paddingHorizontal: 20,
  },
  legalLink: { color: Dome.fg1, textDecorationLine: 'underline' },
  footLink: { height: 44, alignItems: 'center', justifyContent: 'center' },
  footLinkMuted: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  footLinkStrong: { fontFamily: Fonts.medium, color: Dome.fg1 },
});
