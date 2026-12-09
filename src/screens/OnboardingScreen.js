// ─── Onboarding v3 ──────────────────────────────────────────────────────────
// A port of assets/onboarding-v3.html, not an adaptation of it: the sizes,
// spacing, colours, copy and motion below are read straight off that file's
// stylesheet. Where the comp uses a CSS feature React Native has no equivalent
// for, the note says what replaced it and why.
//
// Two things the comp could not tell us, resolved here:
//   · its --font-display / --font-sans never resolve (colors_and_type.css is
//     not in the repo), so a browser renders the headings in Times. The app's
//     own spec sets the whole onboarding in TT Travels, so that is what the
//     display and body faces map to.
//   · its welcome screen loads a white wordmark PNG we do not ship. The
//     wordmark is drawn as text in the same face the app uses elsewhere.
//
// Structure follows the comp exactly: one surface holding every screen, answers
// collected BEFORE the account form, and the reward — focus points for a
// student, his card for a coach — shown blurred behind the signup wall first.
import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput,
  ActivityIndicator, KeyboardAvoidingView, Platform, Animated, Easing, Linking, Keyboard, Modal, Alert, Image,
  AccessibilityInfo,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurView } from 'expo-blur';
import Slider from '@react-native-community/slider';
import Svg, { Path, Circle } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';
import { Fonts } from '../theme';
import { Dome, DomeType } from '../theme/dome';
import {
  DomeBackground, DomeCard, Glass, GlassIconButton, GoldButton, GhostButton, TopSheen, useDomeTop,
} from '../components/dome';
import { ChevronLeft } from '../components/dome/icons';
import { supabase } from '../services/supabase/client';
import { filterStudios, hasExactMatch } from '../utils/studioMatch';
import { setOnboardingHold } from '../utils/onboardingHold';
import { recallToFocusPoints, saveOnboardingFocusPoints } from '../services/ai/onboardingRecall';
import { createChildAccount } from '../services/childAccount';
import { holdPendingOnboarding } from '../services/pendingOnboarding';
import { HEALTH_CONSENT_VERSION, giveHealthConsent } from '../services/healthConsent';
import { accountConsentStatements, recordAccountConsent } from '../services/consentRecord';
import { clearSubjectCache, invalidateCache } from '../storage/storage';
import { DEFAULT_COUNTRY, toE164, splitE164 } from '../utils/phone';
import PhoneField from '../components/PhoneField';
import {
  saveCoachCard, slugify, essenceFrom, howITeachFrom, myMethodFrom, credentialFrom,
  CORRECT_OPTIONS, METHOD_OPTIONS, EXPERIENCE_OPTIONS,
} from '../storage/coachCardStorage';
import CoachCard from '../components/CoachCard';
import {
  inviteParent, getInviteStatus, resendInvite, updateInvite, cancelInvite, verifyInvitation, approveInvitation,
  savePendingInvite, loadPendingInvite, clearPendingInvite, tokenFromUrl, getConsentCopy,
  sendPhoneCode, checkPhoneCode,
} from '../services/minorConsent';
// A partner's invite code (boards DO-Invite-*). Not the parent invitation above:
// that one is minorConsent's pending invite; this one is guestPartner's.
import {
  GUEST_LIVE, normalizeInviteCode, inviteCodeFromUrl, extractInviteCode, isAppPartnerCode,
  savePendingInvite as saveGuestInvite, clearPendingInvite as clearGuestInvite,
  savePendingPartnerCode, clearPendingPartnerCode,
} from '../services/couple/guestPartner';
import InviteLanding from '../components/onboarding/invite/InviteLanding';
import InviteCodeField from '../components/onboarding/invite/InviteCodeField';
import { useInviteCheck, previewInvite, isInviteCode } from '../components/onboarding/invite/inviteCheck';

// ── tokens: the Dome redesign (dark) ────────────────────────────────────────
// Artboards DO-Hook, DO-Role, DO-Level, DO-Lessons, DO-Studio, DO-Ready. Steps
// with no artboard (account, recap, the parent and minor paths…) are set in the
// same language: cards, fields and checks as in DO-Register1.
const T = {
  screen: Dome.bg,
  ink: Dome.fg1,
  ink2: Dome.fg2,
  ink3: Dome.muted,
  line: Dome.rowLine,
  line2: Dome.hairline,
  line3: 'rgba(255,255,255,0.16)',
  gold: Dome.gold,
  gold300: Dome.goldSoft,
  goldInk: Dome.gold,
  field: 'rgba(0,0,0,0.30)',
  link: Dome.link,
};
// the coach card's own ink (it is drawn dark)
const D = {
  bg: '#0A0A0A', on: '#FFFFFF', on2: 'rgba(255,255,255,0.70)',
  on3: 'rgba(255,255,255,0.56)',
  line: 'rgba(255,255,255,0.12)',
  chip: 'rgba(255,255,255,0.10)', chipEdge: 'rgba(255,255,255,0.20)',
};

// --out and --spring from :root
const OUT = Easing.bezier(0.2, 0.7, 0.2, 1);
const SPRING = Easing.bezier(0.34, 1.56, 0.64, 1);
const haptic = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

// ── motion ──────────────────────────────────────────────────────────────────
// rise: from opacity 0 and 12pt lower, .5s on --out. `delay` stages a screen's
// content in order.
function Rise({ delay = 0, duration = 500, instant = false, style, children }) {
  const v = useRef(new Animated.Value(instant ? 1 : 0)).current;
  useEffect(() => {
    if (instant) { v.setValue(1); return; }
    v.setValue(0);
    Animated.timing(v, { toValue: 1, duration, delay: delay * 1000, easing: OUT, useNativeDriver: true }).start();
  }, [v, delay, duration, instant]);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

// a step slides in from the side it comes from — .4s, ±20pt, opacity
function ScreenIn({ step, dir, children }) {
  const v = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    v.setValue(0);
    Animated.timing(v, { toValue: 1, duration: 400, easing: OUT, useNativeDriver: true }).start();
  }, [v, step]);
  return (
    <Animated.View style={{ flex: 1, opacity: v, transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [20 * dir, 0] }) }] }}>
      {children}
    </Animated.View>
  );
}

// the gold button's light band — 42% wide, 3.6s, 1.1s in, forever
function Sheen({ width }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(1100),
      Animated.timing(v, { toValue: 1, duration: 1512, easing: OUT, useNativeDriver: true }),   // 42% of 3.6s
      Animated.delay(2088),
      Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [v]);
  if (!width) return null;
  const band = width * 0.42;
  return (
    <Animated.View pointerEvents="none" style={{
      position: 'absolute', top: 0, bottom: 0, width: band,
      opacity: v.interpolate({ inputRange: [0, 0.03, 0.97, 1], outputRange: [0, 1, 1, 0] }),
      transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [-band, width] }) }],
    }}>
      <LinearGradient colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.45)', 'rgba(255,255,255,0)']}
        start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill} />
    </Animated.View>
  );
}

// ── icons ───────────────────────────────────────────────────────────────────
const AnimatedPath = Animated.createAnimatedComponent(Path);

function SearchIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24">
      <Circle cx={11} cy={11} r={6.5} stroke={T.ink2} strokeWidth={2} fill="none" />
      <Path d="M16 16l4.5 4.5" stroke={T.ink2} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  );
}
function PlusIcon({ color = T.link }) {
  return (
    <Svg width={17} height={17} viewBox="0 0 24 24">
      <Path d="M12 5v14M5 12h14" stroke={color} strokeWidth={2.2} strokeLinecap="round" fill="none" />
    </Svg>
  );
}
function LockIcon({ color = D.on3, size = 14 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4 10h16v11H4z M8 10V7a4 4 0 0 1 8 0v3" stroke={color} strokeWidth={2}
        strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

// the tick's check — drawn on selection (.34s, .08s in)
function Check({ on, color = '#000000', size = 13, width = 3.2 }) {
  const d = useRef(new Animated.Value(on ? 0 : 24)).current;
  useEffect(() => {
    Animated.timing(d, {
      toValue: on ? 0 : 24, duration: on ? 340 : 0, delay: on ? 80 : 0,
      easing: OUT, useNativeDriver: false,
    }).start();
  }, [d, on]);
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" style={{ opacity: on ? 1 : 0 }}>
      <AnimatedPath d="M5 12.5l4.5 4.5L19 7.5" stroke={color} strokeWidth={width} strokeLinecap="round"
        strokeLinejoin="round" fill="none" strokeDasharray="24" strokeDashoffset={d} />
    </Svg>
  );
}

// pop — scale .4 → 1 on the spring curve
function Pop({ on, style, children }) {
  const v = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: on ? 1 : 0, duration: on ? 420 : 120, easing: on ? SPRING : OUT, useNativeDriver: true }).start();
  }, [v, on]);
  return (
    <Animated.View style={[style, { transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }]}>
      {children}
    </Animated.View>
  );
}

// the round tick of a choice: a grey ring, or white with a black check
function Tick({ on }) {
  return (
    <View style={s.tick}>
      {on ? <Pop on style={s.tickOn}><Check on /></Pop> : <View style={s.tickRing} />}
    </View>
  );
}

// ── primitives ──────────────────────────────────────────────────────────────
// The bar above every question: the glass back button, and the step dots
// (done ones lit, this one a gold dash). Steps outside the flow show none.
function TopBar({ onBack, index, total }) {
  return (
    <View style={s.top}>
      <GlassIconButton iconNode={<ChevronLeft size={18} color={Dome.fg1} />} onPress={onBack} label="Back" />
      {index >= 0 && total > 0 ? (
        <View style={s.dots} accessibilityRole="image" accessibilityLabel={`Step ${index + 1} of ${total}`}>
          {Array.from({ length: total }).map((_, i) => (i === index ? (
            <LinearGradient key={i} colors={['rgba(240,194,74,0.25)', Dome.goldSoft]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }}
              style={s.dotNow} />
          ) : (
            <View key={i} style={[s.dot, i < index && s.dotDone]} />
          )))}
        </View>
      ) : null}
      <View style={{ width: 44 }} />
    </View>
  );
}

// A choice: a Dome card, gold-warm with a light rim when it is the one.
function Opt({ t, d, on, onPress, delay }) {
  return (
    <Rise delay={delay} style={s.optWrap}>
      <TouchableOpacity onPress={onPress} activeOpacity={0.85}
        accessibilityRole="radio" accessibilityState={{ selected: on }}>
        <DomeCard tone={on ? 'warm' : 'cool'} radius={26} contentStyle={s.opt}>
          <View style={s.optTxt}>
            <Text style={s.optB}>{t}</Text>
            {!!d && <Text style={s.optS}>{d}</Text>}
          </View>
          <Tick on={on} />
          {on && <View pointerEvents="none" style={s.optRimOn} />}
        </DomeCard>
      </TouchableOpacity>
    </Rise>
  );
}

// A list of choices in one card (studios, coaches), rows split by hairlines.
function ListCard({ children, delay = 0.1 }) {
  return (
    <Rise delay={delay}>
      <DomeCard radius={28} contentStyle={s.list}>{children}</DomeCard>
    </Rise>
  );
}
function ListRow({ t, d, on, onPress }) {
  return (
    <>
      <TouchableOpacity style={[s.lrow, on && s.lrowOn]} onPress={onPress} activeOpacity={0.7}
        accessibilityRole="radio" accessibilityState={{ selected: on }}>
        <View style={s.lrowTxt}>
          <Text style={[s.lrowT, on && s.lrowTOn]} numberOfLines={2}>{t}</Text>
          {!!d && <Text style={s.lrowS} numberOfLines={1}>{d}</Text>}
        </View>
        {on ? <Tick on /> : null}
      </TouchableOpacity>
      <View style={s.lsep} />
    </>
  );
}

function Pick({ label, on, onPress }) {
  return (
    <TouchableOpacity style={[s.pick, on && s.pickOn]} onPress={onPress} activeOpacity={0.85}
      accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Text style={[s.pickT, on && s.pickTOn]}>{label}</Text>
    </TouchableOpacity>
  );
}

function Field({ label, value, onChange, placeholder, ...rest }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={s.field}>
      <Text style={s.lbl}>{label}</Text>
      <View style={[s.fieldIn, focus && s.fieldOn]}>
        <TextInput style={s.input} value={value} onChangeText={onChange} placeholder={placeholder}
          placeholderTextColor={T.ink3} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
          keyboardAppearance="dark" {...rest} />
      </View>
    </View>
  );
}

// The one gold action of a step: 58pt, gold gradient, its 1pt top light.
function Cta({ label, onPress, disabled, busy }) {
  const [w, setW] = useState(0);
  return (
    <TouchableOpacity onLayout={(e) => setW(e.nativeEvent.layout.width)}
      style={[s.cta, disabled && s.ctaOff]}
      onPress={onPress} disabled={disabled || busy} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={label}>
      <View style={s.ctaFace}>
        <LinearGradient colors={[Dome.goldTop, Dome.gold]} style={StyleSheet.absoluteFill} />
        {!disabled && <Sheen width={w} />}
        <TopSheen radius={29} opacity={0.5} />
        {busy ? <ActivityIndicator color={Dome.onGold} />
          : <Text style={s.ctaT} numberOfLines={1}>{label}</Text>}
      </View>
    </TouchableOpacity>
  );
}

// Blur is what an account still buys: the content is veiled, as in DO-Ready.
function Veil({ on, children, style }) {
  if (!on) return <View style={style}>{children}</View>;
  return (
    <View style={style} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ opacity: 0.8 }}>{children}</View>
      <BlurView intensity={34} tint="dark" style={[StyleSheet.absoluteFill, { margin: -6 }]} pointerEvents="none" />
    </View>
  );
}

// ── the questions, verbatim from the comp ───────────────────────────────────
const ROLES = [
  { v: 'student', t: 'Student', d: 'Train your focus points between lessons' },
  { v: 'parent', t: 'Parent', d: 'Follow your child’s training between lessons' },
  { v: 'coach', t: 'Coach', d: 'Run lessons and assign focus points' },
];
// A parent holds the account and follows a child's training, so every question
// in the student flow is asked about someone else. Only the wording changes —
// the flow, the plan and the focus points are the same.
const PARENT_COPY = {
  style: ['Your child’s dance style', 'This decides which dances appear in their focus list.'],
  level: ['Where is your child now?', 'Their level sets the depth of the corrections they get.'],
  age: ['Your child’s age category', 'Competition grading works by age — it keeps their focus list realistic.'],
  solo: ['How often do they train solo?', 'Between lessons, on their own. Their weekly target is built from this.'],
  lessons: ['Private lessons a month?', 'On average. Reminders get timed around them.'],
  studio: ['Find their studio', 'Connect it and their coach’s corrections land straight in the app.'],
  coach: ['Is their coach here?', 'Pick who teaches them. Their corrections land straight in the app.'],
  recall: ['Recall their last lesson', 'Type what the coach worked on. We’ll turn it into focus points they can train tonight.'],
};
// Under-18 categories: consent has to come from an adult, so the age screen
// offers the parent account rather than blocking the person outright.
const MINOR_AGES = ['Juvenile', 'Junior', 'Youth'];
const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_OK = (v) => /^\+[0-9]{8,15}$/.test((v || '').replace(/[\s().-]/g, ''));
const STYLES = [
  { v: 'Latin', t: 'Latin', d: 'Cha Cha · Rumba · Samba · Paso · Jive' },
  { v: 'Ballroom', t: 'Ballroom', d: 'Waltz · Tango · Foxtrot · Quickstep · Viennese' },
  { v: 'Latin & Ballroom', t: 'Both styles', d: 'Ten Dance — all 10 dances tracked separately' },
];
const LEVELS = [
  { v: 'Beginners', t: 'Beginner / Newcomer', d: 'First-time or novice competitors, basic figures' },
  { v: 'Intermediate', t: 'Intermediate / Novice', d: 'Mid-tier, more technical dances' },
  { v: 'Advanced', t: 'Advanced / Open', d: 'Top-tier amateur or professional, full routines' },
];
const AGES = [
  { v: 'Juvenile', t: 'Juvenile', d: 'Under 12' },
  { v: 'Junior', t: 'Junior', d: '12 to 15' },
  { v: 'Youth', t: 'Youth', d: '16 to 18' },
  { v: 'Adult', t: 'Adult', d: '18 to 35' },
  { v: 'Senior', t: 'Senior', d: '36 and over' },
];
const SOLO = [
  { v: 0.75, t: 'A few times a month', d: '≈ 3 sessions a month' },
  { v: 1.5, t: '1 to 2 times a week', d: '≈ 6 sessions a month' },
  { v: 3.5, t: '3 to 4 times a week', d: '≈ 14 a month — where most progress happens' },
  { v: 6, t: 'Almost daily', d: '≈ 26 sessions a month' },
];
const WORDS = ['Energetic', 'Calm', 'Hands-on', 'Verbal', 'Demanding', 'Encouraging',
  'Rhythm first', 'Technique first', 'Visual', 'Analytical', 'Intuitive', 'Structured'];
const LEAVE = ['Cleaner technique', 'More confidence', 'Better musicality',
  'Presence on the floor', 'Solid foundations', 'A competitor’s mindset'];
const WHO = ['Beginners', 'Regular amateurs', 'Pro-Am', 'Competitors', 'Children', 'Social couples'];
const AXES = ['Technique', 'Musicality', 'Mental', 'Performance'];
const TERMS_URL = 'https://www.useinbetween.com/terms';
// Health data needs its own, explicit permission: a lesson's audio can carry an
// injury, a pain, a limitation, and that is a special category under the GDPR.
// Asked of every account — coach, student and parent. The sentence and its
// version live in services/healthConsent, which is also what withdraws it.

// What a coach or a student ticks before their account is made — the parent's
// statements, in the first person. A parent doesn't see them here: they have
// already given the same permission, for their child, in the minor consent.
// The sentences live in services/consentRecord, which is also what stores them:
// what was shown and what is kept as proof have to be the same text.
const accountChecks = accountConsentStatements;
const PRIVACY_URL = 'https://www.useinbetween.com/privacy';

const DANCES = {
  Latin: ['Cha Cha', 'Rumba', 'Samba', 'Paso Doble', 'Jive'],
  Ballroom: ['Waltz', 'Tango', 'Foxtrot', 'Quickstep', 'Viennese Waltz'],
  'Latin & Ballroom': ['Cha Cha', 'Rumba', 'Samba', 'Paso Doble', 'Jive',
    'Waltz', 'Tango', 'Foxtrot', 'Quickstep', 'Viennese Waltz'],
};
// A coach finishing onboarding has captured nothing: every earned section shows
// as padlocked, which is the promise that the card grows with use.
const NO_LESSONS_YET = { lessons: 0, students: 0, corrections: 0, categories: [], dances: [] };

// this screen's answers → the shape the shared card renders
const toCard = (a) => ({
  name: a.name,
  credential: credentialFrom(a.cred) || `${a.style || 'Latin'} coach`,
  essence: essenceFrom(a.words, a.alloc),
  styleWords: a.words,
  teaches: DANCES[a.style] || DANCES.Latin,
  worksWith: a.who,
  howITeach: howITeachFrom(a.correct),
  myMethod: myMethodFrom(a.signature),
  alloc: a.alloc,
  bestFor: a.leave,
});

// The coach card — its questions and its reveal — is parked for now: a coach
// stops at their studio and creates the account. The screens stay in this file,
// so bringing the card back is this one flag.
const COACH_CARD_ONBOARDING = false;
const COACH_FLOW = COACH_CARD_ONBOARDING
  ? ['role', 'style', 'studio', 'recap', 'correct', 'words', 'signature', 'alloc', 'leave', 'who', 'cred']
  : ['role', 'style', 'studio', 'recap'];
const STUDENT_FLOW = ['role', 'style', 'level', 'age', 'solo', 'lessons', 'studio', 'coach', 'recap'];
// A parent first says whether their child already invited them: with a code
// they approve that account, without one they set the child up themselves.
const PARENT_FLOW = ['role', 'parentEntry', 'childName', 'style', 'level', 'age', 'solo', 'lessons', 'studio', 'coach', 'recap'];
// Under 18: the explanation comes straight after the age, the coach is still
// chosen (their parent is told who it is), and the recall is gone — a minor's
// account of a lesson is not sent to an AI before a parent has approved.
const MINOR_FLOW = ['role', 'style', 'level', 'age', 'minorExplain', 'solo', 'lessons', 'studio', 'coach', 'minorParent'];

// The weekly target agreed here IS the goal the Trend view scores against, so
// it is written to users.weekly_goal_minutes rather than staying in onboarding.
// The stepper stops at 10, which means "10 or more": read back as 10+ wherever
// it's shown. The value stored stays 10.
const lessonsLabel = (n) => (n >= 10 ? '10+' : String(n));

function weeklyTarget(a) {
  return Math.max(30, Math.round((a.solo * 30 + (a.lessons / 4.33) * 45) / 10) * 10);
}

// DEV ONLY — sample content for the design-review jumps (never reaches a server)
const DEV_FOCUS = [
  { dance: 'Rumba', tier: 'critical', name: 'Rumba walk: settle into the standing leg', drills: 3, minutes: 12 },
  { dance: 'Samba', tier: 'this week', name: 'Samba bounce: keep it through the whole bar', drills: 3, minutes: 12 },
  { dance: 'Cha Cha', tier: 'this week', name: 'Cha-cha lock: cross from the knee', drills: 2, minutes: 10 },
];
const DEV_STUDIOS = ['Acton Ballroom Centre', 'Bellini Dance Studio', 'Imperial Dance Academy', 'Latin Motion London', 'Starlight Dancesport']
  .map((name, i) => ({ id: `dev-studio-${i}`, name }));
const DEV_COACHES = [{ id: 'dev-coach-0', name: 'Marco Bellini', dance_style: 'Latin', studio_id: 'dev-studio-1' }];

// ── screen 00 · welcome (DO-Hook) ───────────────────────────────────────────
// The gap between two lessons drawn as a rail that fills, then the headline
// rising line by line out of its own mask. The entrance is for the first sight
// of the app, not for every return to this screen: once it has played, coming
// back (Back from the role step, signing out) shows the finished frame. Module
// scope, so it plays again only after the app process is killed.
let welcomePlayed = false;

function Welcome({ onStart, onSignIn, onCode }) {
  const [instant] = useState(() => welcomePlayed);
  const fill = useRef(new Animated.Value(instant ? 1 : 0)).current;      // the rail's gold line + spark
  const lit = useRef(new Animated.Value(instant ? 1 : 0)).current;       // the Saturday ring
  const [railW, setRailW] = useState(0);

  useEffect(() => {
    welcomePlayed = true;
    if (instant) return;
    Animated.sequence([
      Animated.delay(420),
      Animated.timing(fill, { toValue: 1, duration: 900, easing: OUT, useNativeDriver: false }),
    ]).start();
    Animated.sequence([
      Animated.delay(1300),
      Animated.timing(lit, { toValue: 1, duration: 400, easing: OUT, useNativeDriver: false }),
    ]).start();
  }, [fill, lit, instant]);

  return (
    <View style={s.w0}>
      <View style={s.w0Body}>
        <Rise delay={0.05} duration={700} instant={instant} style={s.brand}>
          <Image source={require('../../assets/splash-icon.png')} style={s.brandMark} />
          <Text style={s.brandT}>InBetween</Text>
        </Rise>

        <View style={s.w0Gap1} />
        <Rise delay={0.18} duration={600} style={s.span} instant={instant}>
          <View style={s.rail}>
            <View style={s.railDot} />
            <View style={s.railLine} onLayout={(e) => setRailW(e.nativeEvent.layout.width)}>
              <Animated.View style={[s.railFill, { width: fill.interpolate({ inputRange: [0, 1], outputRange: [0, railW] }) }]}>
                <LinearGradient colors={['rgba(232,181,48,0.10)', '#F0C24A', Dome.goldSoft]} locations={[0, 0.55, 1]}
                  start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ width: railW, height: 2 }} />
              </Animated.View>
              <Animated.View style={[s.spark, {
                opacity: fill.interpolate({ inputRange: [0, 0.12, 0.92, 1], outputRange: [0, 1, 1, 0] }),
                transform: [{ translateX: fill.interpolate({ inputRange: [0, 1], outputRange: [0, Math.max(0, railW - 5)] }) }],
              }]} />
            </View>
            <Animated.View style={[s.railRing, {
              borderColor: lit.interpolate({ inputRange: [0, 1], outputRange: ['rgba(255,255,255,0.28)', '#FFFFFF'] }),
            }]} />
          </View>
          <View style={s.ends}>
            <Text style={s.endT}>Tue · lesson</Text>
            <View style={s.mid}>
              <Text style={s.midN} allowFontScaling={false}>96</Text>
              <Text style={s.midT}>hours on your own</Text>
            </View>
            <Text style={s.endT}>Sat · lesson</Text>
          </View>
        </Rise>
        <View style={s.w0Gap2} />

        <View style={s.w0Copy}>
          {/* each line climbs out of its own overflow mask */}
          <LineUp delay={1.05} instant={instant}>The lesson ends.</LineUp>
          <LineUp delay={1.17} instant={instant}>The work doesn’t.</LineUp>
          <Rise delay={1.45} duration={600} instant={instant}>
            <Text style={s.w0p}>
              Every correction your coach gives you, kept and turned into what you practise tonight.
            </Text>
          </Rise>
        </View>
      </View>

      <Rise delay={1.6} duration={600} style={s.acts0} instant={instant}>
        <Cta label="Start" onPress={onStart} />
        <TouchableOpacity onPress={onSignIn} style={s.ghost} accessibilityRole="button">
          <Text style={s.ghostT}>I already have an account</Text>
        </TouchableOpacity>
        {/* a partner's invite code (off until guest partners are live) */}
        {onCode ? (
          <TouchableOpacity onPress={onCode} style={s.codeLink} accessibilityRole="button" hitSlop={{ left: 12, right: 12 }}>
            <Text style={s.codeLinkT}>I have a code</Text>
          </TouchableOpacity>
        ) : null}
        <Text style={s.legal0}>
          By continuing you agree to our{' '}
          <Text style={s.legal0Link} onPress={() => Linking.openURL(TERMS_URL)} accessibilityRole="link">Terms</Text>
          {' '}and{' '}
          <Text style={s.legal0Link} onPress={() => Linking.openURL(PRIVACY_URL)} accessibilityRole="link">Privacy{'\u00A0'}Policy</Text>.
        </Text>
      </Rise>
    </View>
  );
}

// Each sentence is one line that climbs out of its own mask. On two lines the
// first was already inside the mask before the climb began — so each line is
// held to one (the font shrinks to fit) and starts exactly its own measured
// height below the mask.
function LineUp({ delay, instant = false, children }) {
  const v = useRef(new Animated.Value(instant ? 1 : 0)).current;
  const [h, setH] = useState(0);
  useEffect(() => {
    if (instant) { v.setValue(1); return; }
    if (!h) return;
    Animated.timing(v, { toValue: 1, duration: 700, delay: delay * 1000, easing: OUT, useNativeDriver: true }).start();
  }, [v, delay, instant, h]);
  return (
    <View style={s.lineMask}>
      <Animated.Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}
        onLayout={(e) => { if (!h) setH(e.nativeEvent.layout.height); }}
        style={[s.w0h2, {
          // hidden until measured, so nothing shows before it has a place to start from
          opacity: instant || h ? 1 : 0,
          transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [Math.ceil(h * 1.05) || 60, 0] }) }],
        }]}>
        {children}
      </Animated.Text>
    </View>
  );
}

// ── the flow ────────────────────────────────────────────────────────────────
export default function OnboardingScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const top = useDomeTop();
  const [a, setA] = useState({
    role: '', style: '', level: '', age: '', solo: 0, soloLabel: '', lessons: 3,
    studioId: null, studioName: '', noStudio: false, createStudio: false,
    correct: '', signature: '', words: [], leave: [], who: [], cred: '',
    coachId: null, coachName: '', noCoach: false,
    recall: '', focus: [],
    parentFirstName: '', parentEmail: '', parentPhone: '', parentPhoneCountry: DEFAULT_COUNTRY,
    inviteId: '', deviceSecret: '', maskedEmail: '', inviteStatus: '', inviteNote: '', editingInvite: false, inviteClosed: false,
    // Their parent already signed them up: the answer is the pairing code, not
    // another account (minor-consent returns code 'child_exists').
    childExists: false,
    invToken: '', invCode: '', consent: null, checks: [false, false, false, false], parentPassword: '', hasInvite: null, signupCopy: null,
    acctChecks: [false, false, false],
    signupPhone: '', signupPhoneCountry: DEFAULT_COUNTRY, smsId: '', smsMasked: '', smsCode: '', phoneToken: '',
    alloc: { Technique: 40, Musicality: 25, Mental: 20, Performance: 15 },
    name: '', childName: '', email: '', password: '', slug: '',
    // A partner's invite code (DO-Invite-*): the code, what it previews, where
    // it came from ('link' | 'code'), the under-18 sheet, the minor path taken
    // from it; and the "Dancing solo or as a couple" step of the normal flow.
    guestCode: '', invitePreview: null, inviteFrom: '', inviteSheet: false, inviteMinor: false,
    fromInvite: false, codeError: '',
    partnerMode: '', partnerCode: '', partnerSaved: false,
  });
  const [step, setStep] = useState('welcome');
  const [dir, setDir] = useState(1);
  const [studios, setStudios] = useState([]);
  const [studiosLoading, setStudiosLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [coaches, setCoaches] = useState([]);
  const [coachesLoading, setCoachesLoading] = useState(false);
  const [noticeFor, setNoticeFor] = useState('');     // 'studio' | 'coach'
  const [invited, setInvited] = useState('');
  const [studioPrompt, setStudioPrompt] = useState(false);
  const [studioDraft, setStudioDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // "Check again" on the teen's waiting screen: failures in a row, and the last one.
  const [checkFails, setCheckFails] = useState(0);
  const [checkError, setCheckError] = useState('');
  const scroller = useRef(null);
  const bump = useRef(new Animated.Value(1)).current;

  const set = (patch) => setA((p) => ({ ...p, ...patch }));
  const isCoach = a.role === 'coach';
  const isParent = a.role === 'parent';
  // `them` when a parent is filling this in, `you` otherwise.
  const copy = (key, h1, sub2) => (isParent && PARENT_COPY[key]) || [h1, sub2];
  const isMinor = !isCoach && !isParent && MINOR_AGES.includes(a.age);
  // Partner invite codes: live with guestPartner.GUEST_LIVE; the dev previews
  // (src/dev/DevInvite) show them before that.
  const inviteOn = GUEST_LIVE || (__DEV__ && !!route?.params?.devInvite);
  // "Dancing solo or as a couple" sits after the level — not for someone who
  // came in with a code already.
  const withPartner = (f) => (inviteOn && !a.guestCode ? f.flatMap((x) => (x === 'level' ? ['level', 'partner'] : [x])) : f);
  const flow = isCoach ? COACH_FLOW : isParent ? PARENT_FLOW : withPartner(isMinor ? MINOR_FLOW : STUDENT_FLOW);
  const inFlow = flow.indexOf(step);
  const progress = inFlow < 0 ? 1 : (inFlow + 1) / flow.length;

  // The code being typed on the partner step, or the one the invite account
  // links to — checked once complete (inviteCheck.js).
  const inviteCheck = useInviteCheck(
    step === 'partner' && a.partnerMode === 'couple' ? a.partnerCode : step === 'inviteRegister' ? a.guestCode : '',
    { code: a.guestCode, preview: a.invitePreview },
  );

  useEffect(() => { scroller.current?.scrollTo({ y: 0, animated: false }); }, [step]);
  useEffect(() => () => setOnboardingHold(false), []);

  // While the keyboard is up it already covers the home indicator, so the
  // footer drops that inset — and the line of explanation above the button,
  // which would otherwise take the room the list needs.
  const [keyboardUp, setKeyboardUp] = useState(false);
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const a1 = Keyboard.addListener(showEvt, () => setKeyboardUp(true));
    const a2 = Keyboard.addListener(hideEvt, () => setKeyboardUp(false));
    return () => { a1.remove(); a2.remove(); };
  }, []);

  // A student who closed the app while waiting comes back to the wait, not to
  // a fresh onboarding that would create a second pending profile.
  useEffect(() => {
    let alive = true;
    loadPendingInvite().then((p) => {
      if (!alive || !p?.inviteId) return;
      const phone = splitE164(p.parentPhone);
      set({
        inviteId: p.inviteId, deviceSecret: p.deviceSecret, name: p.childName || '',
        parentFirstName: p.parentFirstName || '', parentEmail: p.parentEmail || '',
        parentPhone: phone.national, parentPhoneCountry: phone.iso,
      });
      setStep('minorWaiting');
    });
    return () => { alive = false; };
  }, []);

  // Sign in ▸ "Create one" comes back here past the welcome, straight to the
  // first question — or to the wait, if this device already invited a parent.
  const startAt = route?.params?.startAt;
  useEffect(() => {
    if (!startAt) return;
    setDir(1);
    setStep(a.inviteId ? 'minorWaiting' : startAt);
    navigation.setParams({ startAt: undefined });
  }, [startAt]);

  // DEV ONLY — design review: params { devStep, devA } open a step directly,
  // with sample answers, and keep the studio/coach steps off the network.
  const devStep = __DEV__ ? route?.params?.devStep : undefined;
  const devRef = useRef(false);
  useEffect(() => {
    if (!__DEV__ || !devStep) return;
    devRef.current = true;
    set({
      role: 'student', style: 'Latin', level: 'Intermediate', lessons: 4,
      solo: 1.5, soloLabel: '1 to 2 times a week',
      focus: ['focusLocked', 'focusLive'].includes(devStep) ? DEV_FOCUS : [],
      ...(route.params.devA || {}),
    });
    if (route.params.devQuery != null) setQuery(route.params.devQuery);
    setDir(1);
    setStep(devStep);
  }, [devStep, route?.params?.devA, route?.params?.devQuery]);

  // The invitation email opens the app on a link carrying the email code.
  useEffect(() => {
    const open = (url) => {
      const token = tokenFromUrl(url);
      if (token) { set({ invToken: token }); setStep('parentCode'); return; }
      // A partner's invite link: inbetween://invite?code=… (the website's
      // /invite page sends people here) → the invite landing.
      const code = GUEST_LIVE ? inviteCodeFromUrl(url) : null;
      if (code) openInvite(code, 'link');
    };
    Linking.getInitialURL().then(open).catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => open(url));
    return () => sub.remove();
  }, []);

  // The waiting screen notices the approval on its own.
  useEffect(() => {
    if (step !== 'minorWaiting' || !a.inviteId || a.inviteClosed
      || ['approved', 'withdrawn'].includes(a.inviteStatus)) return undefined;
    let alive = true;
    const tick = () => getInviteStatus(a.inviteId, a.deviceSecret)
      .then((r) => { if (alive) set({ inviteStatus: r.status }); })
      .catch(() => {});
    tick();
    const t = setInterval(tick, 8000);
    return () => { alive = false; clearInterval(t); };
  }, [step, a.inviteId, a.inviteStatus, a.inviteClosed]);
  const noticeShowing = (step === 'studio' && noticeFor === 'studio') || (step === 'coach' && noticeFor === 'coach');
  useEffect(() => {
    if (!noticeShowing) return undefined;
    const t = setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 90);
    return () => clearTimeout(t);
  }, [noticeShowing]);

  useEffect(() => {
    if (step !== 'coach') return;
    if (__DEV__ && devRef.current) { setCoaches(DEV_COACHES); setCoachesLoading(false); return; }
    let cancelled = false;
    setCoachesLoading(true);
    // The directory, not the profile: this screen runs before the account
    // exists, so it reads public.coach_directory (name, style, studio) and
    // never the users table, which is closed to the app's public key.
    let q = supabase.from('coach_directory').select('id, name, dance_style, studio_id');
    if (a.studioId) q = q.eq('studio_id', a.studioId);
    q.order('name', { ascending: true }).limit(24).then(({ data }) => {
      if (!cancelled) { setCoaches(data || []); setCoachesLoading(false); }
    });
    return () => { cancelled = true; };
  }, [step, a.studioId]);

  useEffect(() => {
    if (step !== 'studio') return;
    if (__DEV__ && devRef.current) { setStudios(DEV_STUDIOS); setStudiosLoading(false); return; }
    let cancelled = false;
    setStudiosLoading(true);
    supabase.from('studios').select('id, name').order('name', { ascending: true })
      .then(({ data }) => { if (!cancelled) { setStudios(data || []); setStudiosLoading(false); } });
    return () => { cancelled = true; };
  }, [step]);

  function go(to, d = 1) { haptic(); setDir(d); setStep(to); }

  // ── a partner's invite code ─────────────────────────────────────────────
  // Known → DO-Invite-Landing. Unknown or used → the code screen, saying so.
  async function openInvite(raw, from) {
    const code = normalizeInviteCode(raw);
    setError('');
    set({ guestCode: code, codeError: '', inviteFrom: from, inviteSheet: false });
    if (from === 'link') { setDir(1); setStep('inviteCode'); }
    setBusy(true);
    try {
      const preview = await previewInvite(code);
      if (!preview) {
        set({ codeError: 'We don’t know this code. Check it with your partner: a code works once.' });
        if (from === 'link') set({ inviteFrom: 'code' });
        return;
      }
      set({ invitePreview: preview, inviteFrom: from });
      go('inviteLanding');
    } catch (e) {
      set({ codeError: e?.message || 'We couldn’t check this code. Try again in a moment.' });
    } finally {
      setBusy(false);
    }
  }

  async function pasteInvite() {
    haptic();
    try {
      // the code, the shared link, or the whole share message
      const text = extractInviteCode(await Clipboard.getStringAsync());
      if (!isInviteCode(text)) { set({ codeError: 'There’s no invite code to paste. Copy it again, or type it.' }); return; }
      set({ guestCode: text, codeError: '' });
    } catch {
      set({ codeError: 'We couldn’t paste. Type the code instead.' });
    }
  }

  // The code waits on this phone until a signed-in account claims it
  // (screens/invite/useInviteClaim) — whichever way the account comes.
  function keepInvite() { return saveGuestInvite(a.guestCode).catch(() => {}); }

  async function submitInvite() {
    await keepInvite();
    return submit();
  }

  // A submitted studio goes the same way as "Create …": its name is kept here and
  // the row is created with the account (see submit).
  function confirmStudio() {
    const name = studioDraft.trim();
    if (name.length < 2) return;
    haptic();
    // a name that is already in the list is that studio, not a new one — creating
    // it would fail on the unique name at sign-up
    const existing = studios.find((st) => (st.name || '').trim().toLowerCase() === name.toLowerCase());
    if (existing) {
      setQuery(existing.name);
      set({ studioId: existing.id, studioName: existing.name, createStudio: false, noStudio: false });
      setNoticeFor('');
      setStudioPrompt(false);
      return;
    }
    setQuery(name);
    set({ createStudio: true, studioId: null, studioName: name, noStudio: false });
    setInvited('studio');
    setStudioPrompt(false);
  }

  // No studio means no coach list worth picking from, so the coach step is
  // passed over — forward, and on the way back.
  const afterCoach = flow.includes('coach') ? flow[flow.indexOf('coach') + 1] : null;
  function skipStudio() {
    haptic();
    set({ noStudio: true, studioId: null, createStudio: false, studioName: '', noCoach: true, coachId: null, coachName: '' });
    if (afterCoach) go(afterCoach); else next();
  }

  function next() {
    if (step === 'inviteCode') return openInvite(a.guestCode, 'code');
    if (step === 'partner') {
      // A known guest invite waits for the account (claimed once signed in);
      // a partner's own app code waits too (the request goes out once signed
      // in). A code dropped (solo, or the field emptied) is forgotten again.
      if (a.partnerMode === 'couple' && inviteCheck.status === 'ok') {
        saveGuestInvite(a.partnerCode).catch(() => {});
        clearPendingPartnerCode().catch(() => {});
        set({ partnerSaved: true });
      } else if (a.partnerMode === 'couple' && isAppPartnerCode(a.partnerCode)) {
        savePendingPartnerCode(a.partnerCode).catch(() => {});
        clearGuestInvite().catch(() => {});
        set({ partnerSaved: true });
      } else if (a.partnerSaved) {
        clearGuestInvite().catch(() => {});
        clearPendingPartnerCode().catch(() => {});
        set({ partnerSaved: false });
      }
    }
    const i = flow.indexOf(step);
    if (step === 'studio' && a.noStudio && !isCoach && afterCoach) {
      set({ noCoach: true, coachId: null, coachName: '' });
      return go(afterCoach);
    }
    if (step === 'parentEntry' && a.hasInvite) return go('parentCode');
    if (i > -1 && i < flow.length - 1) return go(flow[i + 1]);
    if (step === 'minorParent') return sendInvite();
    if (step === 'parentCode') return runVerify();
    if (step === 'parentContext') return go('parentWhat');
    if (step === 'parentWhat') return go('parentConsent');
    if (step === 'parentConsent') return go('parentAccount');
    if (step === 'parentAccount') return runApprove();
    if (step === 'cred') return go('cardLocked');
    if (step === 'recap' && isCoach) return go('account');
    // A parent setting their child up gives the permission an invited parent
    // gives — and before the child's lesson is ever sent anywhere.
    if (step === 'recap' && isParent) return go('signupPhone');
    if (step === 'signupPhone') return a.smsId ? checkSignupSms() : sendSignupSms();
    if (step === 'signupWhat') return go('signupConsent');
    if (step === 'signupConsent') return go('recall');
    if (step === 'recap' && !isCoach) return go('recall');
    if (step === 'recall') return runRecall();
    if (step === 'cardLocked' || step === 'planReady' || step === 'focusLocked') return go('account');
  }

  function back() {
    const i = flow.indexOf(step);
    // Out of the code screen: the code goes too, or it would hide the
    // "Dancing solo or as a couple" step of the ordinary sign-up.
    if (step === 'inviteCode') {
      set({ guestCode: '', invitePreview: null, inviteFrom: '', codeError: '', fromInvite: false });
      return go('welcome', -1);
    }
    if (step === 'inviteRegister') return go('inviteLanding', -1);
    if (step === 'style' && a.inviteMinor) { set({ inviteMinor: false, role: '' }); return go('inviteLanding', -1); }
    if (step === 'minorParent' && a.editingInvite) { set({ editingInvite: false }); return go('minorWaiting', -1); }
    if (step === 'parentCode') return go(isParent ? 'parentEntry' : 'welcome', -1);
    if (step === 'parentContext') return go('parentCode', -1);
    if (step === 'parentWhat') return go('parentContext', -1);
    if (step === 'parentConsent') return go('parentWhat', -1);
    if (step === 'parentAccount') return go('parentConsent', -1);
    if (step === 'account') return go(isCoach ? (COACH_CARD_ONBOARDING ? 'cardLocked' : 'recap') : (a.focus.length ? 'focusLocked' : 'planReady'), -1);
    if (step === 'cardLocked') return go('cred', -1);
    if (step === 'signupConsent') return go('signupWhat', -1);
    if (step === 'signupWhat') return go('signupPhone', -1);
    if (step === 'signupPhone') {
      // from the code back to the number first, then out of the step
      if (a.smsId && !a.phoneToken) { setError(''); return set({ smsId: '', smsCode: '' }); }
      return go('recap', -1);
    }
    if (step === 'planReady' || step === 'recall') return go(isParent ? 'signupConsent' : 'recap', -1);
    if (step === 'focusLocked' || step === 'analysing') return go('recall', -1);
    if (step === afterCoach && a.noStudio && !isCoach) return go('studio', -1);
    if (i > 0) return go(flow[i - 1], -1);
    if (i === 0) return go('welcome', -1);
    navigation.goBack();
  }

  function toggle(key, value, max) {
    const list = a[key];
    if (list.includes(value)) return set({ [key]: list.filter((x) => x !== value) });
    if (list.length >= max) return;
    haptic();
    set({ [key]: [...list, value] });
  }

  // @keyframes bump — the count reacts to its own change
  function stepLessons(delta) {
    const v = Math.max(0, Math.min(10, a.lessons + delta));
    if (v === a.lessons) return;
    haptic();
    set({ lessons: v });
    bump.setValue(1);
    Animated.sequence([
      Animated.timing(bump, { toValue: 1.22, duration: 136, easing: SPRING, useNativeDriver: true }),
      Animated.timing(bump, { toValue: 1, duration: 204, easing: SPRING, useNativeDriver: true }),
    ]).start();
  }

  // ── under 18: the student invites a parent ──────────────────────────────
  async function sendInvite() {
    setError(''); set({ childExists: false }); setBusy(true);
    const contact = {
      parentFirstName: a.parentFirstName.trim(), parentEmail: a.parentEmail.trim(),
      parentPhone: toE164(a.parentPhoneCountry, a.parentPhone),
    };
    try {
      let inviteId = a.inviteId, deviceSecret = a.deviceSecret, maskedEmail;
      if (a.editingInvite && inviteId) {
        ({ maskedEmail } = await updateInvite(inviteId, deviceSecret, contact));
      } else {
        const res = await inviteParent({
          childName: a.name.trim(), danceStyle: a.style, level: a.level, ageCategory: a.age,
          studioId: a.studioId || null, coachId: a.coachId || null,
          lessonsPerMonth: a.lessons, soloFrequency: a.soloLabel, ...contact,
        });
        ({ inviteId, deviceSecret, maskedEmail } = res);
      }
      set({ inviteId, deviceSecret, maskedEmail, inviteStatus: 'pending', inviteNote: '', editingInvite: false });
      await savePendingInvite({ inviteId, deviceSecret, childName: a.name.trim(), ...contact });
      go('minorWaiting');
    } catch (e) {
      // 'child_exists' is not a dead end: it is the one case where the next
      // step is a different screen, so the message comes with the way out.
      if (e.code === 'child_exists') set({ childExists: true });
      else if ([404, 409, 410].includes(e.status)) set({ inviteClosed: true, editingInvite: false });
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function refreshInvite() {
    if (busy) return;
    setError(''); setBusy(true);
    const started = Date.now();
    try {
      const r = await getInviteStatus(a.inviteId, a.deviceSecret);
      // Long enough for the spinner to register as a check, not a flicker.
      await new Promise((res) => setTimeout(res, Math.max(0, 700 - (Date.now() - started))));
      setCheckFails(0); setCheckError('');
      set({ inviteStatus: r.status,
        inviteNote: r.status === 'pending' ? `Still waiting for ${a.parentFirstName || 'your parent'}.` : '' });
    } catch (e) {
      if ([404, 409, 410].includes(e.status)) set({ inviteClosed: true });
      else { setCheckFails((n) => n + 1); setCheckError(e.message || ''); }
    } finally {
      setBusy(false);
    }
  }

  // After three failed checks: a written-out email, so support can find the invitation.
  function contactSupport() {
    haptic();
    const subject = 'My parent invitation won’t update';
    const body = [
      'Hi InBetween,', '',
      `I’m waiting for ${a.parentFirstName || 'my parent'} to approve my account, but “Check again” keeps failing.`, '',
      `My first name: ${a.name.trim() || '—'}`,
      `Invitation: ${a.inviteId || '—'}`,
      `Phone: ${Platform.OS} ${Platform.Version}`,
      ...(checkError ? [`Error: ${checkError}`] : []),
    ].join('\n');
    Linking.openURL(`mailto:hello@useinbetween.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`)
      .catch(() => Alert.alert('Write to us', 'Email hello@useinbetween.com and we’ll sort it out.'));
  }

  // Back to the start with nothing left behind: the server drops the pending
  // profile (and the coach's request) before this device forgets the invitation.
  function resetInvite() {
    clearPendingInvite();
    setCheckFails(0); setCheckError('');
    set({ inviteId: '', deviceSecret: '', inviteStatus: '', inviteClosed: false, inviteNote: '',
      parentFirstName: '', parentEmail: '', parentPhone: '' });
    setError('');
    go('welcome', -1);
  }

  function confirmStartOver() {
    Alert.alert(
      'Start over?',
      `Your invitation to ${a.parentFirstName || 'your parent'} will be cancelled and nothing is kept.`,
      [
        { text: 'Keep waiting', style: 'cancel' },
        {
          text: 'Start over',
          style: 'destructive',
          onPress: async () => {
            setError('');
            try {
              await cancelInvite(a.inviteId, a.deviceSecret);
              resetInvite();
            } catch (e) {
              setError(e.message);
            }
          },
        },
      ],
    );
  }

  async function doResend() {
    setError(''); set({ inviteNote: '' });
    try { await resendInvite(a.inviteId, a.deviceSecret); set({ inviteNote: 'Sent again.', inviteStatus: 'pending' }); }
    catch (e) { if ([404, 409, 410].includes(e.status)) set({ inviteClosed: true }); else setError(e.message); }
  }

  // ── the parent approves ─────────────────────────────────────────────────
  async function runVerify() {
    setError(''); setBusy(true);
    try {
      const r = await verifyInvitation(a.invToken, a.invCode);
      // Every box starts empty, every time the codes are entered.
      set({ consent: r, checks: [false, false, false, false], parentPassword: '' });
      go('parentContext');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function runApprove() {
    setError(''); setBusy(true);
    try {
      await approveInvitation(a.consent.ticket, a.checks, a.consent.accountExists ? undefined : a.parentPassword);
      go('parentDone');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  // ── the parent's mobile, on the path without an invitation ──────────────
  async function sendSignupSms() {
    setError(''); setBusy(true);
    try {
      const r = await sendPhoneCode(toE164(a.signupPhoneCountry, a.signupPhone));
      set({ smsId: r.verificationId, smsMasked: r.maskedPhone, smsCode: '', phoneToken: '' });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function checkSignupSms() {
    setError(''); setBusy(true);
    try {
      const r = await checkPhoneCode(a.smsId, a.smsCode);
      set({ phoneToken: r.phoneToken });
      setBusy(false);
      return loadSignupCopy();
    } catch (e) {
      setError(e.message);
      // a spent, expired or locked code can only be replaced, not retried
      if ([404, 410, 423].includes(e.status)) set({ smsId: '', smsCode: '' });
      setBusy(false);
    }
  }

  async function loadSignupCopy() {
    setError(''); setBusy(true);
    try {
      const r = await getConsentCopy(a.childName.trim(), a.coachId || null);
      // every box starts empty, every time the wording is shown
      set({ signupCopy: r, checks: [false, false, false, false] });
    } catch (e) {
      set({ signupCopy: null });
      setError(e.message);
    } finally {
      setBusy(false);
      go('signupWhat');
    }
  }

  async function runRecall() {
    setError('');
    go('analysing');
    try {
      const points = await recallToFocusPoints(a.recall.trim(), a.style);
      set({ focus: points });
      // The analysing screen is not a fake wait — it is however the only place
      // the call can breathe, so it is held to its own animation's length.
      setTimeout(() => go('focusLocked'), 400);
    } catch (e) {
      setError(e.message || 'Could not read that lesson.');
      go('recall', -1);
    }
  }

  // Same mechanics RegisterScreen proved: answers ride in the auth metadata so
  // handle_new_user can persist them even when email confirmation returns no
  // session.
  const childRetryRef = useRef(false);
  async function submit() {
    setBusy(true); setError('');
    // A parent's child is created after the account: hold the swap to the app
    // until it exists, or the app opens on the parent's own empty profile.
    if ((isCoach && COACH_CARD_ONBOARDING) || a.focus.length || isParent) setOnboardingHold(true);
    const dbRole = isCoach ? 'coach' : 'student';
    // Someone signing up from a partner's invite answered none of the questions:
    // nothing is invented for them (no style, no lesson counts, no target).
    const answered = !a.fromInvite;
    const metadata = { name: a.name.trim(), role: dbRole };
    if (a.style) metadata.dance_style = a.style;
    if (isParent) metadata.account_for = 'child';
    else if (!isCoach) metadata.account_for = 'self';
    if (a.studioId && !a.createStudio) metadata.studio_id = a.studioId;
    if (!isCoach && answered) {
      metadata.lessons_per_month = a.lessons;
      metadata.solo_practice_frequency = a.soloLabel;
    }
    // Everything below that needs a signed-in account, as data: done right here
    // when sign-up returns a session; kept in the account's metadata and applied
    // at first sign-in (services/pendingOnboarding) when email confirmation
    // holds the session back.
    const childProfile = isParent ? {
      childName: a.childName.trim(),
      parentFirstName: a.name.trim().split(/\s+/)[0],
      consent: { checks: a.checks, termsVersion: a.signupCopy?.termsVersion },
      phoneToken: a.phoneToken,
      danceStyle: a.style,
      level: a.level,
      ageCategory: a.age,
      studioId: a.studioId || null,
      coachId: a.coachId || null,
      lessonsPerMonth: a.lessons,
      soloFrequency: a.soloLabel,
      weeklyGoalMinutes: weeklyTarget(a),
      focusPoints: a.focus,
    } : null;
    const coachCats = a.style === 'Latin & Ballroom' ? ['latin', 'ballroom'] : [a.style === 'Ballroom' ? 'ballroom' : 'latin'];
    metadata.pending_onboarding = {
      v: 1,
      role: dbRole,
      style: a.style,
      studioId: a.studioId && !a.createStudio ? a.studioId : null,
      createStudio: isCoach && a.createStudio && query.trim() ? query.trim() : null,
      card: isCoach && COACH_CARD_ONBOARDING ? {
        name: a.name, words: a.words, alloc: a.alloc, style: a.style, who: a.who,
        correct: a.correct, signature: a.signature, leave: a.leave, cred: a.cred,
      } : null,
      child: childProfile,
      // The health-data permission, carried through email confirmation like the
      // rest, so the proof isn't lost when the session only arrives later.
      healthConsentAt: healthConsentGiven() ? new Date().toISOString() : null,
      healthConsentVersion: healthConsentGiven() ? HEALTH_CONSENT_VERSION : null,
      accountChecksAcceptedAt: !isParent && healthConsentGiven() ? new Date().toISOString() : null,
      student: !isCoach && !isParent && answered ? {
        lessons: a.lessons, soloLabel: a.soloLabel, weeklyGoal: weeklyTarget(a),
        coachId: a.coachId || null, cats: coachCats, focus: a.focus,
      } : null,
    };
    // A parent whose account exists but whose child couldn't be created: try
    // again is only the child, not a second sign-up with the same email.
    let userId;
    holdPendingOnboarding(true);
    const { data: { session: made } } = await supabase.auth.getSession();
    if (isParent && childRetryRef.current && made?.user?.id) {
      userId = made.user.id;
    } else {
      const { data, error: signUpErr } = await supabase.auth.signUp({
        email: a.email.trim(), password: a.password, options: { data: metadata },
      });
      if (signUpErr) { holdPendingOnboarding(false); setBusy(false); setOnboardingHold(false); setError(signUpErr.message); return; }
      userId = data?.user?.id;
      if (!data?.session) { holdPendingOnboarding(false); setBusy(false); setOnboardingHold(false); go('confirm'); return; }
      // Signed in straight away: this screen does the rest, so nothing is left pending.
      await supabase.auth.updateUser({ data: { pending_onboarding: null } }).catch(() => {});
    }
    holdPendingOnboarding(false);

    if (userId && healthConsentGiven()) {
      // The wording goes in with the timestamp: proof of consent is knowing
      // which sentence the person read.
      giveHealthConsent(userId);
      // …and the three statements as they were shown, which is what proves the
      // other two boxes were ticked at all.
      if (!isParent) recordAccountConsent({ userId, isCoach, role: isCoach ? 'coach' : 'student' });
    }

    let studioId = a.studioId;
    if (isCoach && a.createStudio && query.trim()) {
      const { data: made, error: createErr } = await supabase
        .from('studios').insert({ name: query.trim(), created_by: userId }).select('id').single();
      if (createErr) {
        setBusy(false); setOnboardingHold(false);
        setError(createErr.code === '23505' ? 'A studio with that name already exists.'
          : (createErr.message || 'Could not create studio.'));
        return;
      }
      studioId = made.id;
    }
    if (userId) {
      await supabase.from('users').update({
        role: dbRole, studio_id: studioId || null, ...(a.style ? { dance_style: a.style } : {}),
      }).eq('id', userId);
      if (isCoach && COACH_CARD_ONBOARDING) {
        // Eleven answers that until now only existed in this screen's state.
        const { slug, error: cardErr } = await saveCoachCard(userId, a);
        if (cardErr) {
          setBusy(false); setOnboardingHold(false);
          setError(cardErr);
          return;
        }
        set({ slug });
      }

      if (isParent) {
        // Everything the parent answered describes their child, so it is the
        // child's profile that gets it — created server-side, since a student
        // row needs an auth account and only the service role can make one.
        const { error: childErr } = await createChildAccount(childProfile);
        if (childErr) {
          // Stay here (keep the hold): letting go would open the app on a
          // parent account with no child. The button tries the child again.
          childRetryRef.current = true;
          setBusy(false);
          setError(`${childErr} Tap again to retry.`);
          return;
        }
        childRetryRef.current = false;
        // Anything that read "whose training is this" before the child existed
        // answered "the parent's own".
        clearSubjectCache();
        invalidateCache();
      } else if (!isCoach && answered) {
        const { error: stuErr } = await supabase.from('users').update({
          lessons_per_month: a.lessons, solo_practice_frequency: a.soloLabel,
          weekly_goal_minutes: weeklyTarget(a),
        }).eq('id', userId);
        if (stuErr) console.warn('[onboarding] student fields not saved:', stuErr.message);
        // Picking a coach here is asking them to coach you: the same pending
        // request as linking by code, which notifies the coach to accept.
        if (a.coachId) {
          const { error: reqErr } = await supabase.from('coach_requests').insert(
            coachCats.map((category) => ({ student_id: userId, coach_id: a.coachId, status: 'pending', category })),
          );
          if (reqErr) console.warn('[onboarding] coach request not sent:', reqErr.message);
        }
        // Generated before the account existed; written now that there is one
        // to attach them to. Abandon the flow and they were never anywhere.
        await saveOnboardingFocusPoints(userId, a.focus);
      }
    }
    setBusy(false);
    if (isCoach && COACH_CARD_ONBOARDING) return go('cardLive');
    if (a.focus.length) return go('focusLive');
    setOnboardingHold(false);
    // App.js's onAuthStateChange swaps to the home navigator for students.
  }

  // The health sentence is the last box here, and the parent's fourth check.
  const healthConsentGiven = () => (isParent ? !!a.checks[3] : !!a.acctChecks[2]);

  const allocLeft = 100 - AXES.reduce((t, k) => t + a.alloc[k], 0);

  const gate = {
    role: !!a.role, style: !!a.style, level: !!a.level,
    age: !!a.age && (!(isParent || a.inviteMinor) || MINOR_AGES.includes(a.age)), solo: !!a.soloLabel,
    lessons: true, studio: !!a.studioId || a.noStudio || a.createStudio,
    coach: !!a.coachId || a.noCoach, recap: true,
    recall: a.recall.trim().length > 11, analysing: false, focusLocked: true, focusLive: true,
    minorExplain: true,
    minorParent: !!((a.editingInvite || a.name.trim()) && a.parentFirstName.trim()
      && EMAIL_OK.test(a.parentEmail.trim()) && PHONE_OK(toE164(a.parentPhoneCountry, a.parentPhone))),
    minorWaiting: true,
    parentEntry: a.hasInvite !== null,
    childName: a.childName.trim().length > 0,
    signupPhone: a.smsId ? /^[0-9]{6}$/.test(a.smsCode) : PHONE_OK(toE164(a.signupPhoneCountry, a.signupPhone)),
    signupWhat: !!a.signupCopy,
    signupConsent: !!a.signupCopy && a.checks.every(Boolean),
    parentCode: a.invToken.trim().length > 0 && /^[0-9]{6}$/.test(a.invCode),
    parentContext: true, parentWhat: true,
    parentConsent: a.checks.every(Boolean),
    parentAccount: !!a.consent && (a.consent.accountExists || a.parentPassword.length >= 8),
    parentDone: true,
    correct: !!a.correct, words: a.words.length > 0,
    signature: !!a.signature, alloc: allocLeft === 0, leave: a.leave.length > 0,
    who: a.who.length > 0, cred: true, cardLocked: true, planReady: true, cardLive: true, confirm: true,
    account: !!(a.name.trim() && a.email.trim() && a.password.length >= 6
      && (isParent ? a.childName.trim() : a.acctChecks.every(Boolean))),
    inviteCode: isInviteCode(a.guestCode),
    inviteRegister: !!(inviteCheck.status === 'ok' && a.name.trim() && a.email.trim() && a.password.length >= 6
      && a.acctChecks.every(Boolean)),
    partner: !!a.partnerMode && (a.partnerMode === 'solo' || !a.partnerCode.trim() || inviteCheck.status === 'ok'
      || isAppPartnerCode(a.partnerCode)),
  }[step];

  const planLine = [a.role && (isCoach ? 'Coach' : isParent ? 'Parent' : 'Student'), a.style, a.level].filter(Boolean).join(' · ');

  function body() {
    switch (step) {
      case 'role': return (
        <Q h1="How will you use InBetween?" sub="This sets up your home screen from the start.">
          {ROLES.map((r, i) => (
            <Opt key={r.v} t={r.t} d={r.d} on={a.role === r.v} delay={0.1 + i * 0.06}
              onPress={() => { haptic(); set({ role: r.v }); }} />
          ))}
        </Q>
      );
      case 'style': return (
        <Q plan={planLine} {...qc(copy('style',
          isCoach ? 'Which style do you teach?' : 'Your dance style',
          isCoach ? 'This decides which dances appear across your students.' : 'This decides which dances appear in your focus list.'))}>
          {STYLES.map((r, i) => (
            <Opt key={r.v} t={r.t} d={r.d} on={a.style === r.v} delay={0.1 + i * 0.06}
              onPress={() => { haptic(); set({ style: r.v }); }} />
          ))}
        </Q>
      );
      case 'level': return (
        <Q plan={planLine} {...qc(copy('level', 'Where are you now?', 'Your level sets the depth of the corrections you’ll get.'))}>
          {LEVELS.map((r, i) => (
            <Opt key={r.v} t={r.t} d={r.d} on={a.level === r.v} delay={0.1 + i * 0.06}
              onPress={() => { haptic(); set({ level: r.v }); }} />
          ))}
        </Q>
      );
      case 'age': return (
        <Q plan={planLine} {...qc(copy('age', 'Your age category', 'Competition grading works by age — it keeps your focus list realistic.'))}>
          {AGES.filter((r) => !(isParent || a.inviteMinor) || MINOR_AGES.includes(r.v)).map((r, i) => (
            <Opt key={r.v} t={r.t} d={r.d} on={a.age === r.v} delay={0.1 + i * 0.06}
              onPress={() => { haptic(); set({ age: r.v }); }} />
          ))}
        </Q>
      );
      case 'solo': return (
        <Q plan={planLine} {...qc(copy('solo', 'How often do you train solo?', 'Between lessons, on your own. Your weekly target is built from this.'))}>
          {SOLO.map((r, i) => (
            <Opt key={r.t} t={r.t} d={r.d} on={a.soloLabel === r.t} delay={0.1 + i * 0.06}
              onPress={() => { haptic(); set({ solo: r.v, soloLabel: r.t }); }} />
          ))}
        </Q>
      );
      case 'lessons': return (
        <Q top={44} plan={planLine} {...qc(copy('lessons', 'Private lessons a month?', 'On average. Reminders get timed around them.'))}>
          <View style={s.ctl}>
            <GlassIconButton size={60} iconNode={<Text style={s.rndT}>−</Text>} onPress={() => stepLessons(-1)}
              disabled={a.lessons === 0} label="One fewer lesson" />
            <View style={s.countBox}>
              <Animated.Text style={[s.countN, { transform: [{ scale: bump }] }]} allowFontScaling={false} numberOfLines={1}>
                {lessonsLabel(a.lessons)}
              </Animated.Text>
            </View>
            <GlassIconButton size={60} iconNode={<Text style={s.rndT}>+</Text>} onPress={() => stepLessons(1)}
              disabled={a.lessons === 10} label="One more lesson" />
          </View>
          <Text style={s.cons}>{a.lessons * 12}{a.lessons >= 10 ? '+' : ''} a year · 45 min each</Text>
          <Text style={s.consNote}>Set it to zero if you only take group lessons.</Text>
        </Q>
      );
      case 'studio': return (
        <Q top={22} plan={planLine} {...qc(copy('studio', 'Find your studio',
          isCoach ? 'Connect it to sync your lessons and your student list.' : 'Connect it and your coach’s corrections land straight in your app.'))}>
          <View style={s.search}>
            <SearchIcon />
            <TextInput style={s.searchIn} value={query} placeholder="Search studios…" placeholderTextColor={T.ink3}
              keyboardAppearance="dark"
              onChangeText={(t) => { setQuery(t); set({ studioId: null, createStudio: false }); }} autoCorrect={false} />
          </View>
          {studiosLoading ? <ActivityIndicator color={T.gold} style={{ marginTop: 24 }} /> : (
            <View>
              <ListCard>
                {filterStudios(studios, query).slice(0, 5).map((st) => (
                  <ListRow key={st.id} t={st.name} on={a.studioId === st.id}
                    onPress={() => { haptic(); set({ studioId: st.id, studioName: st.name, noStudio: false, createStudio: false }); }} />
                ))}
                {isCoach && query.trim().length >= 2 && !hasExactMatch(studios, query.trim()) && (
                  <ListRow t={`Create “${query.trim()}”`} d="We’ll set it up with you after sign-up" on={a.createStudio}
                    onPress={() => { haptic(); set({ createStudio: true, studioId: null, studioName: query.trim(), noStudio: false }); }} />
                )}
                <AddRow title="Can’t find your studio?"
                  onPress={() => { haptic(); setNoticeFor('studio'); set({ studioId: null, createStudio: false, studioName: '' }); }} />
              </ListCard>
              {noticeFor === 'studio' && (
                <Notice
                  lead="Can’t find your studio?"
                  body={isCoach
                    ? 'Submit its name and we’ll add it with your account. This won’t hold up your setup.'
                    : 'Without one, nothing syncs automatically. You’ll add lessons and coaches by hand.'}
                  inviteLabel={isCoach ? 'Submit my studio' : 'Invite them'}
                  invited={invited === 'studio'}
                  onInvite={() => {
                    haptic();
                    if (isCoach) { setStudioDraft(query.trim()); setStudioPrompt(true); return; }
                    setInvited('studio'); set({ noStudio: true });
                  }}
                  onSkip={skipStudio}
                />
              )}
            </View>
          )}
        </Q>
      );
      case 'coach': return (
        <Q plan={planLine} {...qc(copy('coach', 'Is your coach here?',
          a.studioName ? `${a.studioName}: pick who teaches you. Their corrections land straight in your app.`
            : 'Pick who teaches you. Their corrections land straight in your app.'))}>
          {coachesLoading ? <ActivityIndicator color={T.gold} style={{ marginTop: 24 }} /> : (
            <View>
              <ListCard>
                {coaches.map((c) => (
                  <ListRow key={c.id} t={c.name || 'Coach'} d={[c.dance_style, a.studioName].filter(Boolean).join(' · ')}
                    on={a.coachId === c.id}
                    onPress={() => { haptic(); set({ coachId: c.id, coachName: c.name || 'Coach', noCoach: false }); }} />
                ))}
                <AddRow title="Can’t find your coach?"
                  onPress={() => { haptic(); setNoticeFor('coach'); set({ coachId: null, coachName: '' }); }} />
              </ListCard>
              {noticeFor === 'coach' && (
                <Notice
                  lead="Can’t find your coach?"
                  body="Without one you get focus points from your own recall. New ones come from corrections a coach captures in your lessons."
                  inviteLabel="Invite them"
                  invited={invited === 'coach'}
                  onInvite={() => { haptic(); setInvited('coach'); set({ noCoach: true }); }}
                  onSkip={() => { haptic(); set({ noCoach: true, coachId: null, coachName: '' }); next(); }}
                />
              )}
            </View>
          )}
        </Q>
      );

      case 'recall': return (
        <Q grow {...qc(copy('recall', 'Recall your last lesson',
          'Type what your coach worked on. We’ll turn it into focus points you can train tonight.'))}>
          <Rise delay={0.1} style={s.grow}>
            <TextInput style={s.taTall} value={a.recall} onChangeText={(t) => set({ recall: t })} multiline
              textAlignVertical="top" scrollEnabled
              placeholder="She kept saying my hip wasn’t opening on the rumba walk, and my samba bounce dies halfway through the bar…"
              placeholderTextColor={T.ink3} keyboardAppearance="dark" />
          </Rise>
          {!!error && <Text style={s.err}>{error}</Text>}
          <TouchableOpacity onPress={() => { haptic(); set({ recall: '', focus: [] }); go('planReady'); }}
            style={s.later} accessibilityRole="button">
            <Text style={s.laterT}>I’ll add a lesson later</Text>
          </TouchableOpacity>
        </Q>
      );

      case 'analysing': return <Analysing style={a.style} />;

      // DO-Ready: the count large, tonight's minutes and drills beside it; the
      // first point legible (proof it came from their own words), the rest veiled.
      case 'focusLocked': return (
        <View>
          <Rise style={s.ready}>
            <View accessibilityRole="header" accessibilityLabel={`${fpWord(a.focus.length)}, ready`}>
              <Text style={s.readyN} allowFontScaling={false}>{a.focus.length}</Text>
              <Text style={s.readyL}>focus point{a.focus.length === 1 ? '' : 's'}, ready</Text>
            </View>
            <View style={s.readyStats}>
              <View style={s.readyStat}>
                <Text style={s.readyStatN}>{a.focus.reduce((t, f) => t + (f.minutes || 0), 0)}</Text>
                <Text style={s.readyStatU} numberOfLines={1}>min tonight</Text>
              </View>
              <View style={s.readyRule} />
              <View style={s.readyStat}>
                <Text style={s.readyStatN}>{a.focus.reduce((t, f) => t + (f.drills || 0), 0)}</Text>
                <Text style={s.readyStatU} numberOfLines={1}>drills</Text>
              </View>
            </View>
          </Rise>
          <Rise delay={0.05}><Text style={s.readySub}>Pulled from your own words.</Text></Rise>
          <View style={s.fpList}>
            {a.focus.map((f, i) => (
              <Rise key={f.name + i} delay={0.1 + i * 0.06}>
                {i === 0 ? <UnlockFpCard f={f} /> : <FpCard f={f} warm={i === 0} veiled={i > 0} />}
              </Rise>
            ))}
          </View>
        </View>
      );

      case 'focusLive': return (
        <Q h1={`You’re in, ${a.name.trim().split(/\s+/)[0] || 'welcome'}`}
          sub={`${fpWord(a.focus.length)} from your last lesson, ready tonight.`}>
          <View style={{ gap: 10 }}>
            {a.focus.map((f, i) => (
              <Rise key={f.name + i} delay={0.1 + i * 0.18}>
                <FpCard f={f} warm={i === 0} />
              </Rise>
            ))}
          </View>
        </Q>
      );

      case 'childName': return (
        <Q plan={planLine} h1="What’s your child’s first name?" sub="Everything from here is about them.">
          <Rise delay={0.1}><Field label="Their first name" value={a.childName}
            onChange={(t) => set({ childName: t })} placeholder="Emma" autoCapitalize="words" /></Rise>
        </Q>
      );

      case 'signupPhone': return a.smsId ? (
        <Q h1="Enter the code we texted you" sub={`Sent to ${a.smsMasked}.`}>
          <Rise delay={0.05}><Field label="6-digit code" value={a.smsCode}
            onChange={(t) => set({ smsCode: t.replace(/\D/g, '').slice(0, 6) })}
            placeholder="123456" keyboardType="number-pad" textContentType="oneTimeCode" /></Rise>
          {!!error && <Text style={s.err}>{error}</Text>}
          <View style={s.waitActs}>
            <TouchableOpacity style={s.later} onPress={sendSignupSms} accessibilityRole="button">
              <Text style={s.laterT}>Send a new code</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.later} accessibilityRole="button"
              onPress={() => { setError(''); set({ smsId: '', smsCode: '' }); }}>
              <Text style={s.laterT}>Change number</Text>
            </TouchableOpacity>
          </View>
        </Q>
      ) : (
        <Q h1="Your mobile number"
          sub="We’ll text you a code. The permission comes from you, so the number has to be yours.">
          <Rise delay={0.05}><PhoneField dome label="Mobile number" country={a.signupPhoneCountry}
            onCountry={(iso) => set({ signupPhoneCountry: iso })} value={a.signupPhone}
            onChange={(t) => set({ signupPhone: t })} /></Rise>
          {!!error && <Text style={s.err}>{error}</Text>}
        </Q>
      );

      case 'signupWhat': return (
        <Q h1="What happens">
          {(a.signupCopy?.copy?.what || []).map((line, i) => (
            <Rise key={line} delay={0.08 + i * 0.05}>
              <View style={s.bullet}><View style={s.bulletDot} /><Text style={s.bulletT}>{line}</Text></View>
            </Rise>
          ))}
          {!!error && <Text style={s.err}>{error} Go back and try again.</Text>}
        </Q>
      );

      case 'signupConsent': return (
        <Q h1="Your permission">
          <ListCard delay={0.08}>
            {(a.signupCopy?.copy?.checks || []).map((line, i, all) => (
              <CheckRow key={line} label={line} on={a.checks[i]} last={i === all.length - 1}
                onPress={() => { haptic(); set({ checks: a.checks.map((c, k) => (k === i ? !c : c)) }); }} />
            ))}
          </ListCard>
        </Q>
      );

      case 'parentEntry': return (
        <Q h1="Do you have an invitation code?"
          sub="If your child asked you to approve their account, the code is in the email we sent you.">
          <Opt t="I have an invitation code" d="Approve your child’s account" on={a.hasInvite === true}
            delay={0.1} onPress={() => { haptic(); set({ hasInvite: true }); }} />
          <Opt t="I don’t have an invitation code" d="Set up your child’s training yourself" on={a.hasInvite === false}
            delay={0.16} onPress={() => { haptic(); set({ hasInvite: false }); }} />
        </Q>
      );

      case 'minorExplain': return (
        <Q h1="This part needs a grown-up"
          sub="Because you’re under 18, a parent or guardian holds the account and gives permission for your lessons to be captured.">
          <Rise delay={0.1}>
            <Text style={s.para}>They’ll get everything you would — your focus points, your progress. You’ll see it all on their account.</Text>
          </Rise>
        </Q>
      );

      case 'minorParent': return (
        <Q h1={a.editingInvite ? 'Correct their details' : 'Who’s your parent or guardian?'}>
          {/* The parent's details come first, under the question they answer; the
              teen's own name sits apart — side by side, "Your first name" and
              "Their first name" read as one person's first and last name. */}
          <View style={s.fields}>
            <Rise delay={0}><Field label="Parent’s first name" value={a.parentFirstName}
              onChange={(t) => set({ parentFirstName: t })} placeholder="Sarah" autoCapitalize="words" /></Rise>
            <Rise delay={0.04}><Field label="Parent’s email" value={a.parentEmail} onChange={(t) => set({ parentEmail: t })}
              placeholder="sarah@email.com" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" /></Rise>
            <Rise delay={0.08}><PhoneField dome label="Parent’s mobile number" country={a.parentPhoneCountry}
              onCountry={(iso) => set({ parentPhoneCountry: iso })} value={a.parentPhone}
              onChange={(t) => set({ parentPhone: t })} /></Rise>
          </View>
          {!a.editingInvite && (
            <Rise delay={0.12}>
              <View style={s.youBlock}>
                <Field label="Your first name" value={a.name} onChange={(t) => set({ name: t })}
                  placeholder="Emma" autoCapitalize="words" />
                <Text style={s.youNote}>So they know who’s asking.</Text>
              </View>
            </Rise>
          )}
          <Text style={s.fieldNote}>We’ll send them a link. Nothing is recorded until they approve.</Text>
          {!!error && <Text style={s.err}>{error}</Text>}
          {a.childExists && (
            <TouchableOpacity
              style={[s.later, { alignSelf: 'stretch', alignItems: 'center', marginTop: 12 }]}
              onPress={() => { haptic(); setError(''); set({ childExists: false }); navigation.navigate('PairChild'); }}
              accessibilityRole="button"
            >
              <Text style={s.laterT}>I have a code from my parent</Text>
            </TouchableOpacity>
          )}
        </Q>
      );

      case 'minorWaiting': {
        if (a.inviteStatus === 'withdrawn' || a.inviteClosed) return (
          <Q h1="This invitation is closed"
            sub="It was withdrawn, or it can’t be used any more. You can start again whenever you’re ready." />
        );
        if (a.inviteStatus === 'approved') return (
          <Q h1={`${a.parentFirstName || 'Your parent'} said yes`}
            sub={`Now ask ${a.parentFirstName || 'them'} for a code to sign in on this phone — it’s in their InBetween app, under Stats ▸ Settings. Your coach can start capturing your lessons.`} />
        );
        return (
          <Q h1={`Invitation sent to ${a.parentEmail || a.maskedEmail}`} sub="We’ve also texted them.">
            <Rise delay={0.1}>
              <Text style={s.para}>Once they approve, your coach can start capturing your lessons.</Text>
            </Rise>
            {a.inviteStatus === 'expired' && <Text style={s.err}>This invitation has expired. Send it again.</Text>}
            {!!a.inviteNote && <Text style={s.fieldNote}>{a.inviteNote}</Text>}
            {!!error && <Text style={s.err}>{error}</Text>}
            <View style={s.waitActs}>
              <TouchableOpacity style={s.later} onPress={doResend} accessibilityRole="button">
                <Text style={s.laterT}>Resend</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.later} accessibilityRole="button"
                onPress={() => { setError(''); set({ editingInvite: true }); go('minorParent', -1); }}>
                <Text style={s.laterT}>Correct their details</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.later, s.laterDanger]} onPress={confirmStartOver} accessibilityRole="button">
                <Text style={[s.laterT, s.laterDangerT]}>Start over</Text>
              </TouchableOpacity>
            </View>
          </Q>
        );
      }

      case 'parentCode': return (
        <Q h1="Your invitation" sub="Enter the code from the email, then the 6-digit code we texted you. You need both.">
          <View style={s.fields}>
            <Rise delay={0}><Field label="Email code" value={a.invToken} onChange={(t) => set({ invToken: t })}
              placeholder="ABCD-EFGH-JKMN" autoCapitalize="characters" autoCorrect={false} /></Rise>
            <Rise delay={0.05}><Field label="Text message code" value={a.invCode}
              onChange={(t) => set({ invCode: t.replace(/\D/g, '').slice(0, 6) })}
              placeholder="123456" keyboardType="number-pad" textContentType="oneTimeCode" /></Rise>
          </View>
          {!!error && <Text style={s.err}>{error}</Text>}
        </Q>
      );

      case 'parentContext': return (
        <Q big h1={a.consent?.copy?.context?.title || ''} sub={a.consent?.copy?.context?.subtitle || undefined} />
      );

      case 'parentWhat': return (
        <Q h1="What happens">
          {(a.consent?.copy?.what || []).map((line, i) => (
            <Rise key={line} delay={0.08 + i * 0.05}>
              <View style={s.bullet}><View style={s.bulletDot} /><Text style={s.bulletT}>{line}</Text></View>
            </Rise>
          ))}
        </Q>
      );

      case 'parentConsent': return (
        <Q h1="Your permission">
          <ListCard delay={0.08}>
            {(a.consent?.copy?.checks || []).map((line, i, all) => (
              <CheckRow key={line} label={line} on={a.checks[i]} last={i === all.length - 1}
                onPress={() => { haptic(); set({ checks: a.checks.map((c, k) => (k === i ? !c : c)) }); }} />
            ))}
          </ListCard>
        </Q>
      );

      case 'parentAccount': return a.consent?.accountExists ? (
        <Q h1="You already have an account" sub={`${a.consent.parentEmail} — you’ll sign in with your existing password.`}>
          {!!error && <Text style={s.err}>{error}</Text>}
        </Q>
      ) : (
        <Q h1="Create your account"
          sub={`This account holds ${a.consent?.childName || 'your child'}’s training. You’ll sign in with ${a.consent?.parentEmail || 'your email'}.`}>
          <Rise delay={0.05}><Field label="Password" value={a.parentPassword} onChange={(t) => set({ parentPassword: t })}
            placeholder="At least 8 characters" secureTextEntry textContentType="newPassword" /></Rise>
          {!!error && <Text style={s.err}>{error}</Text>}
        </Q>
      );

      case 'parentDone': return (
        <Q big h1={`${a.consent?.childName || 'Your child'} is set up`}
          sub={`You’ll receive their focus points after every lesson. To get ${a.consent?.childName || 'them'} on their own phone, sign in and open Stats ▸ Settings.`} />
      );

      case 'recap': return (
        <Q plan={planLine} h1="Does this look right?" sub="Tap anything to change it.">
          <ListCard>
              <Row k="Role" v={isCoach ? 'Coach' : isParent ? 'Parent' : 'Student'} onPress={() => go('role', -1)} />
              <Row k="Style" v={a.style} onPress={() => go('style', -1)} />
              {!isCoach && <Row k="Level" v={a.level} onPress={() => go('level', -1)} />}
              {!isCoach && <Row k="Age" v={a.age} onPress={() => go('age', -1)} />}
              {!isCoach && <Row k="Solo" v={a.soloLabel} onPress={() => go('solo', -1)} />}
              {!isCoach && <Row k="Lessons" v={`${lessonsLabel(a.lessons)} a month`} onPress={() => go('lessons', -1)} />}
              <Row k="Studio" v={a.studioName || 'Not connected'} onPress={() => go('studio', -1)} last={isCoach} />
              {!isCoach && <Row k="Coach" v={a.coachName || (a.noCoach ? 'Not connected' : '—')} onPress={() => go('coach', -1)} last />}
          </ListCard>
        </Q>
      );

      // Each choice shows, underneath, the sentence a student will read on the card.
      case 'correct': return (
        <Q h1="When a student misses a movement, what do you do first?" sub="Pick the one closest to what you actually do.">
          {CORRECT_OPTIONS.map((o, i) => (
            <Opt key={o.v} t={o.t} d={o.card} on={a.correct === o.v} delay={0.1 + i * 0.05}
              onPress={() => { haptic(); set({ correct: o.v }); }} />
          ))}
        </Q>
      );
      case 'words': return (
        <Q h1="Your teaching style" sub="Pick up to three. These become the words on your card.">
          <Rise delay={0.1}><View style={s.picks}>
            {WORDS.map((w) => <Pick key={w} label={w} on={a.words.includes(w)} onPress={() => toggle('words', w, 3)} />)}
          </View></Rise>
        </Q>
      );
      case 'signature': return (
        <Q h1="For a correction to stick, what do you rely on?" sub="Pick one.">
          {METHOD_OPTIONS.map((o, i) => (
            <Opt key={o.v} t={o.t} d={o.card} on={a.signature === o.v} delay={0.1 + i * 0.05}
              onPress={() => { haptic(); set({ signature: o.v }); }} />
          ))}
        </Q>
      );
      case 'alloc': return (
        <Q h1="In an hour with an adult, where does your time go?" sub="Spend 100 points.">
          <Rise delay={0.1}><View style={s.alloc}>
            {AXES.map((k) => (
              <View key={k} style={s.allocRow}>
                <View style={s.al}>
                  <Text style={s.alB}>{k}</Text>
                  <Text style={s.alI} allowFontScaling={false}>{a.alloc[k]}</Text>
                </View>
                <Slider minimumValue={0} maximumValue={100} step={5} value={a.alloc[k]}
                  upperLimit={a.alloc[k] + allocLeft}
                  onValueChange={(v) => setA((p) => {
                    // the limit already stops the thumb; this also clamps a value
                    // that arrives from a stale render mid-drag
                    const others = AXES.reduce((t, x) => (x === k ? t : t + p.alloc[x]), 0);
                    return { ...p, alloc: { ...p.alloc, [k]: Math.min(Math.round(v), 100 - others) } };
                  })}
                  minimumTrackTintColor={T.gold} maximumTrackTintColor="rgba(255,255,255,0.18)" thumbTintColor={T.gold} />
              </View>
            ))}
          </View></Rise>
        </Q>
      );
      case 'leave': return (
        <Q h1="A student leaves your lesson with what?" sub="Pick up to two.">
          <Rise delay={0.1}><View style={s.picks}>
            {LEAVE.map((w) => <Pick key={w} label={w} on={a.leave.includes(w)} onPress={() => toggle('leave', w, 2)} />)}
          </View></Rise>
        </Q>
      );
      case 'who': return (
        <Q h1="Who do you work with?"
          sub="Pick up to three. It’s the first thing a student checks — and it saves you the lessons you don’t want.">
          <Rise delay={0.1}><View style={s.picks}>
            {WHO.map((w) => <Pick key={w} label={w} on={a.who.includes(w)} onPress={() => toggle('who', w, 3)} />)}
          </View></Rise>
        </Q>
      );
      case 'cred': return (
        <Q h1="How long have you been teaching?" sub="Shown under your name on your card. Optional — tap again to clear.">
          {EXPERIENCE_OPTIONS.map((o, i) => (
            <Opt key={o.v} t={o.t} d={o.card} on={a.cred === o.v} delay={0.1 + i * 0.05}
              onPress={() => { haptic(); set({ cred: a.cred === o.v ? '' : o.v }); }} />
          ))}
        </Q>
      );

      case 'planReady': return (
        <Q h1="Your account is ready." sub="Add your first lesson whenever you’re ready. Focus points come from it.">
          <Rise delay={0.1}>
            <DomeCard tone="warm" radius={28} contentStyle={s.pcard}>
              <View style={s.peb}>
                <Text style={s.pebT}>Weekly target</Text>
                <Text style={s.pebT}>{[a.level, a.style].filter(Boolean).join(' · ') || 'Your training'}</Text>
              </View>
              <View style={s.pd1}>
                <Text style={s.pd1B} allowFontScaling={false}>{weeklyTarget(a)}</Text>
                <Text style={s.pd1S}>min a week</Text>
              </View>
              <View style={s.meter}><View style={s.meterFill} /></View>
              <Text style={s.pp}>
                Built from <Text style={s.ppB}>{a.soloLabel.toLowerCase() || 'solo practice'}</Text> and{' '}
                <Text style={s.ppB}>{lessonsLabel(a.lessons)} private lesson{a.lessons === 1 ? '' : 's'}</Text> a month.
              </Text>
            </DomeCard>
          </Rise>
        </Q>
      );

      case 'cardLocked': return (
        <Q h1="Your card is built."
          sub="Assembled from your own answers. This is what a student reads before booking you.">
          {/* cut by the fold, not dissolved: the scrim is the card's own black */}
          <Rise delay={0.15} duration={700}>
            {/* scrollable, so the sections he earns with lessons — far below the
                fold — can be reached; the scrim stays pinned to the fold */}
            <View style={s.peek}>
              <ScrollView nestedScrollEnabled showsVerticalScrollIndicator={false} contentContainerStyle={s.peekScroll}>
                <CoachCard card={toCard(a)} observed={NO_LESSONS_YET} locked preview />
              </ScrollView>
              <LinearGradient colors={['rgba(5,7,11,0)', 'rgba(5,7,11,0.74)', Dome.bg]} locations={[0, 0.58, 1]}
                style={s.peekFade} pointerEvents="none" />
            </View>
          </Rise>
          <Rise delay={0.34}>
            <View style={s.lockbar}>
              <LockIcon color={T.goldInk} size={16} />
              <Text style={s.lockT}>Create your account and get your link.</Text>
            </View>
          </Rise>
        </Q>
      );

      case 'cardLive': return (
        <Q h1="It’s live. Here’s your link." big>
          <Rise delay={0.5}>
            <View style={s.link}>
              <Text style={s.linkPre}>useinbetween.com/</Text>
              <Text style={s.linkSlug}>{a.slug || slugify(a.name)}</Text>
            </View>
          </Rise>
          <Rise delay={0.15} duration={700}><CoachCard card={toCard(a)} observed={NO_LESSONS_YET} preview /></Rise>
          <Text style={s.lead}>Send it to anyone who asks about lessons. You can adjust it whenever you want.</Text>
        </Q>
      );

      case 'confirm': return (
        <Q h1="Check your inbox." sub={`We sent a confirmation link to ${a.email.trim()}. Open it and you’re in.`} />
      );

      // DO-Invite-Register: the account form, the invite code on top. Same
      // fields, same permission boxes, same sign-up call (submit) as 'account'.
      case 'inviteRegister': return (
        <Q large top={28} h1="Create your account"
          sub={`Your invite code links you to ${inviteCheck.preview?.inviter_first_name || a.invitePreview?.inviter_first_name || 'your partner'}.`}>
          <View style={s.fields}>
            <Rise delay={0}>
              <InviteCodeField value={a.guestCode} check={inviteCheck}
                onChange={(t) => set({ guestCode: t })} />
            </Rise>
            {accountFields(0.04)}
          </View>
          {accountPermission()}
          {!!error && <Text style={s.err}>{error}</Text>}
        </Q>
      );

      // No board: the onboarding's own code entry, in DO-PairChild's language.
      case 'inviteCode': return (
        <Q h1="Enter your invite code" sub="Your partner shares it from InBetween. It looks like THEO-4K7Q2X.">
          <Rise delay={0.08}>
            <InviteCodeField value={a.guestCode} error={a.codeError} autoFocus={!devRef.current}
              check={{ status: busy ? 'checking' : 'idle' }}
              onChange={(t) => set({ guestCode: t, codeError: '' })} />
          </Rise>
          <Rise delay={0.12} style={s.pasteWrap}>
            <TouchableOpacity onPress={pasteInvite} activeOpacity={0.75} accessibilityRole="button">
              <Glass radius={22} style={s.paste}><Text style={s.pasteT}>Paste code</Text></Glass>
            </TouchableOpacity>
          </Rise>
        </Q>
      );

      // No board: "Dancing solo or as a couple", after the level. A couple may
      // give their partner's invite code now (checked, then kept for the
      // account); without one, the partner is added later from Links.
      case 'partner': return (
        <Q plan={planLine} h1="Dancing solo or as a couple?" sub="A couple gets focus points of its own, shared by both of you.">
          <Opt t="Solo" d="Your lessons, your focus points" on={a.partnerMode === 'solo'} delay={0.1}
            onPress={() => { haptic(); set({ partnerMode: 'solo' }); }} />
          <Opt t="As a couple" d="You train with a regular partner" on={a.partnerMode === 'couple'} delay={0.16}
            onPress={() => {
              haptic(); set({ partnerMode: 'couple' });
              setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 120);
            }} />
          {a.partnerMode === 'couple' && (
            <Rise style={s.partnerCode}>
              <InviteCodeField label="Partner’s invite code · optional" value={a.partnerCode} check={inviteCheck}
                okHint={(pv) => `You’ll be linked to ${pv?.inviter_first_name || 'your partner'}`}
                // their own app code can't be checked before the account exists:
                // the request goes out once it does. Anything else: what it takes.
                idleHint={!a.partnerCode.trim() ? ''
                  : isAppPartnerCode(a.partnerCode) ? 'Your partner gets a request to confirm once your account is ready.'
                    : 'Their 6-character InBetween code, or a guest invite like THEO-4K7Q2X.'}
                onChange={(t) => set({ partnerCode: t })} />
              <Text style={s.fieldNote}>No code? You can add your partner later from Links.</Text>
            </Rise>
          )}
        </Q>
      );

      default: return ( // account
        <Q large top={28} h1={isCoach ? (COACH_CARD_ONBOARDING ? 'Publish your coach card' : 'Create your account') : 'Create your account'}
          sub={isCoach ? (COACH_CARD_ONBOARDING ? 'Under a minute. Your card is built and waiting.' : 'Under a minute. Everything you just set up is already in.')
            : isParent ? 'Under a minute. The account is yours; the training is theirs.'
            : 'Under a minute. Everything you just set up is already in.'}>
          <View style={s.fields}>{accountFields(0)}</View>
          {!isParent && accountPermission()}
          {!!error && <Text style={s.err}>{error}</Text>}
        </Q>
      );
    }
  }

  // The account form's fields and its permission card — the 'account' step's,
  // shared with the invite sign-up (DO-Invite-Register) so both ask the same.
  function accountFields(d0) {
    return (
      <>
        <Rise delay={d0}><Field label="Your name" value={a.name} onChange={(t) => set({ name: t })}
          placeholder="Alexandra Lambert" autoCapitalize="words" textContentType="name" /></Rise>
        <Rise delay={d0 + 0.06}><Field label="Email" value={a.email} onChange={(t) => set({ email: t })}
          placeholder="you@example.com" autoCapitalize="none" keyboardType="email-address" textContentType="emailAddress" /></Rise>
        <Rise delay={d0 + 0.12}><Field label="Password" value={a.password} onChange={(t) => set({ password: t })}
          placeholder="Min. 6 characters" secureTextEntry textContentType="newPassword" /></Rise>
      </>
    );
  }
  function accountPermission() {
    return (
      <View style={s.perm}>
        <Rise delay={0.16}><Text style={s.permT}>Your permission</Text></Rise>
        <ListCard delay={0.2}>
          {accountChecks(isCoach).map((line, i, all) => (
            <CheckRow
              key={line}
              label={line}
              on={a.acctChecks[i]}
              last={i === all.length - 1}
              onPress={() => { haptic(); set({ acctChecks: a.acctChecks.map((c, k) => (k === i ? !c : c)) }); }}
            />
          ))}
        </ListCard>
      </View>
    );
  }

  // Under the home indicator: the designs keep 44pt below the button.
  const footBottom = Math.max(44, insets.bottom + 10);

  if (step === 'welcome') {
    return (
      <View style={s.phone}>
        <DomeBackground />
        <View style={{ flex: 1, paddingTop: top, paddingBottom: footBottom }}>
          <Welcome
            // the ordinary sign-up starts without a leftover invite code
            onStart={() => { set({ guestCode: '', invitePreview: null, inviteFrom: '', codeError: '', fromInvite: false }); go('role'); }}
            onSignIn={() => navigation.navigate('Login')}
            onCode={inviteOn ? () => { set({ codeError: '' }); go('inviteCode'); } : null} />
        </View>
      </View>
    );
  }

  // DO-Invite-Landing (+ DO-Invite-Minor, its sheet). Every way out keeps the
  // code on the phone first, so whichever account signs in next claims it.
  if (step === 'inviteLanding') {
    return (
      <View style={s.phone}>
        <DomeBackground />
        <ScreenIn step={step} dir={dir}>
          <InviteLanding
            preview={a.invitePreview}
            code={a.guestCode}
            top={top}
            bottom={footBottom}
            onCreate={() => { set({ role: 'student', fromInvite: true, inviteMinor: false }); go('inviteRegister'); }}
            onMinor={() => { haptic(); set({ inviteSheet: true }); }}
            onSignIn={() => { keepInvite(); navigation.navigate('Login'); }}
            onBack={a.inviteFrom === 'code' ? () => go('inviteCode', -1) : null}
            sheetOpen={a.inviteSheet}
            onCloseSheet={() => set({ inviteSheet: false })}
            // the existing child pairing: the parent's code signs this phone in
            onParentCode={() => { keepInvite(); set({ inviteSheet: false }); navigation.navigate('PairChild'); }}
            // the existing minor consent path, from its first question
            onParentLink={() => {
              keepInvite();
              set({ inviteSheet: false, role: 'student', fromInvite: true, inviteMinor: true, age: '' });
              go('style');
            }}
          />
        </ScreenIn>
      </View>
    );
  }

  const ctaLabel = step === 'age' && isMinor ? 'Continue with a parent'
    : step === 'minorParent' ? (a.editingInvite ? 'Update and resend' : 'Send invitation')
    : step === 'minorWaiting' ? (a.inviteStatus === 'withdrawn' || a.inviteClosed ? 'Start again'
      : a.inviteStatus === 'approved' ? 'Enter the code' : 'Check again')
    : step === 'signupPhone' ? (a.smsId ? 'Verify' : 'Text me a code')
    : step === 'parentConsent' || step === 'signupConsent' ? 'Give permission'
    : step === 'parentAccount' ? 'Finish'
    : step === 'parentDone' ? 'Sign in'
    : step === 'focusLive' ? `Start tonight’s session · ${a.focus.reduce((t, f) => t + f.minutes, 0)} min`
    : step === 'focusLocked' ? 'See it'
    : step === 'recall' ? 'Build my focus points'
    : step === 'cardLocked' ? 'See it'
    : step === 'planReady' ? 'Create account'
    : step === 'account' ? (isCoach && COACH_CARD_ONBOARDING ? 'Publish my card'
      : a.focus.length ? 'Save my focus points' : 'Create account')
    : step === 'cardLive' ? 'Done'
    : step === 'confirm' ? 'Go to sign in'
    : step === 'cred' ? 'Build my card'
    : step === 'inviteRegister' ? 'Create account'
    : step === 'recap' ? 'Looks right' : 'Continue';

  // A line of explanation under the step's content (DO-Role draws it there).
  const whyLine = {
    role: 'Switch roles any time, nothing is locked in.',
    studio: isCoach ? 'Submitting a studio never holds up your setup.'
      : 'Connecting a studio pulls in your coaches and lessons.',
    coach: 'They’ll see you in their student list once you join.',
    words: `${a.words.length} of 3 chosen`,
    leave: `${a.leave.length} of 2 chosen`,
    who: `${a.who.length} of 3 chosen`,
    alloc: allocLeft === 0 ? 'All 100 spent' : `${allocLeft} points left`,
  }[step];
  // …and the one above the button (DO-Ready).
  const footLine = step === 'focusLocked' ? 'Create your account to unlock them and keep them.' : '';

  function onCta() {
    if (step === 'minorWaiting') {
      if (a.inviteStatus === 'withdrawn' || a.inviteClosed) {
        // Usually nothing is left to cancel here; if something is, it goes.
        cancelInvite(a.inviteId, a.deviceSecret).catch(() => {});
        return resetInvite();
      }
      if (a.inviteStatus !== 'approved') return refreshInvite();
      // The invitation is forgotten once the code signs this phone in.
      return navigation.navigate('PairChild');
    }
    if (step === 'parentDone') return navigation.navigate('Login');
    if (step === 'account') return submit();
    if (step === 'inviteRegister') return submitInvite();
    if (step === 'cardLive' || step === 'focusLive') return setOnboardingHold(false);
    if (step === 'confirm') return navigation.navigate('Login');
    next();
  }

  return (
    <View style={s.phone}>
      <DomeBackground />
      <View style={{ flex: 1, paddingTop: top }}>
        {/* offset 0: RN pads by frame.y + height − (keyboard top − offset), and this
            view's frame.y already includes the top inset — any offset became
            empty space above the keyboard */}
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={0}>
          {!['cardLive', 'focusLive', 'confirm', 'analysing', 'minorWaiting', 'parentDone'].includes(step)
            && <TopBar onBack={back} index={inFlow} total={flow.length} />}
          <ScreenIn step={step} dir={dir}>
            <ScrollView ref={scroller} contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" keyboardAppearance="dark">
              {body()}
              {!!whyLine && <Text style={s.whyIn}>{whyLine}</Text>}
            </ScrollView>
            {/* the scroll's last 22pt fade into the ground */}
            <LinearGradient colors={['rgba(5,7,11,0)', Dome.bg]} style={s.scrollFade} pointerEvents="none" />
          </ScreenIn>
          {step !== 'analysing' && (
            <View style={[s.foot, { paddingBottom: keyboardUp ? 12 : footBottom }]}>
              {!!footLine && !keyboardUp && <Text style={s.why}>{footLine}</Text>}
              {step === 'minorWaiting' && checkFails > 0 && !a.inviteClosed && a.inviteStatus !== 'approved' && (
                <View style={s.checkFail} accessibilityLiveRegion="polite">
                  <Text style={s.checkFailT}>We couldn’t check just now. Try again in a few moments.</Text>
                  {checkFails >= 3 && (
                    <TouchableOpacity onPress={contactSupport} accessibilityRole="link" hitSlop={10}>
                      <Text style={s.checkContactT}>Still not working? <Text style={s.checkContactL}>Contact us</Text></Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
              <Cta label={ctaLabel} onPress={onCta} disabled={!gate} busy={busy} />
              {step === 'inviteRegister' && (
                <>
                  <Text style={[s.legal0, s.legalFoot]}>
                    By continuing you agree to our{' '}
                    <Text style={s.legal0Link} onPress={() => Linking.openURL(TERMS_URL)} accessibilityRole="link">Terms</Text>
                    {' '}and{' '}
                    <Text style={s.legal0Link} onPress={() => Linking.openURL(PRIVACY_URL)} accessibilityRole="link">Privacy{'\u00A0'}Policy</Text>.
                  </Text>
                  <View style={s.signRow}>
                    <Text style={s.signQ}>Already have an account?</Text>
                    <TouchableOpacity onPress={() => { keepInvite(); navigation.navigate('Login'); }} style={s.signBtn}
                      accessibilityRole="button" hitSlop={{ left: 6, right: 10 }}>
                      <Text style={s.signL}>Sign in</Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}
            </View>
          )}
        </KeyboardAvoidingView>
      </View>

      {/* the studio a coach submits: created with the account, like "Create …" */}
      <Modal visible={studioPrompt} transparent animationType="fade" onRequestClose={() => setStudioPrompt(false)}>
        <KeyboardAvoidingView style={s.promptBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <DomeCard radius={28} contentStyle={s.prompt}>
            <Text style={s.promptTitle}>Your studio’s name</Text>
            <Text style={s.promptSub}>We’ll add it with your account, so your lessons and students can sync to it.</Text>
            <View style={[s.fieldIn, s.promptField]}>
              <TextInput style={s.input} value={studioDraft} onChangeText={setStudioDraft} autoFocus
                placeholder="Studio name" placeholderTextColor={T.ink3} autoCapitalize="words" returnKeyType="done"
                keyboardAppearance="dark"
                onSubmitEditing={() => { if (studioDraft.trim().length >= 2) confirmStudio(); }} />
            </View>
            <View style={s.promptActs}>
              <GhostButton label="Cancel" onPress={() => setStudioPrompt(false)} full style={{ flex: 1 }} />
              <GoldButton label="Submit" onPress={confirmStudio} disabled={studioDraft.trim().length < 2} full style={{ flex: 1 }} />
            </View>
          </DomeCard>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

// role-aware copy → the two props Q takes
const qc = ([h1, sub]) => ({ h1, sub });

// A question: the plan line, the title and its sub on the 22pt text gutter;
// the answers on the 16pt card gutter, `top` below the sub.
function Q({ h1, sub, plan, big, large, grow, top = 24, children }) {
  return (
    <View style={grow && s.grow}>
      <View style={s.qhead}>
        {!!plan && <Text style={s.plan}>{plan}</Text>}
        {!!h1 && <Rise><Text style={[s.h1, !!plan && s.h1AfterPlan, large && s.h1Large, big && s.h1Big]}>{h1}</Text></Rise>}
        {!!sub && <Rise delay={0.05}><Text style={[s.sub, big && s.subBig]}>{sub}</Text></Rise>}
      </View>
      <View style={[s.qbody, { marginTop: top }, grow && s.grow]}>{children}</View>
    </View>
  );
}

const COUNTS = ['No', 'One', 'Two', 'Three', 'Four', 'Five'];
const fpWord = (n) => `${COUNTS[n] || n} focus point${n === 1 ? '' : 's'}`;

// The last row of a list: the way out when the list may not hold you.
function AddRow({ title, onPress }) {
  return (
    <TouchableOpacity style={s.addRow} onPress={onPress} activeOpacity={0.7} accessibilityRole="button">
      <PlusIcon />
      <Text style={s.addRowT}>{title}</Text>
    </TouchableOpacity>
  );
}

// A consent box. Never ticked on arrival, and the whole row is the target.
// Rows sit in one card (DO-Register1), split by hairlines.
function CheckRow({ label, on, onPress, last }) {
  return (
    <>
      <TouchableOpacity style={s.check} onPress={onPress} activeOpacity={0.7}
        accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
        <View style={[s.box, on && s.boxOn]}>{on ? <Check on size={14} width={3} /> : null}</View>
        <Text style={s.checkT}>{label}</Text>
      </TouchableOpacity>
      {!last && <View style={s.lsep} />}
    </>
  );
}

// Says what continuing without it actually costs, then offers both
function Notice({ lead, body, inviteLabel, invited, onInvite, onSkip }) {
  return (
    <Rise>
      <View style={s.notice}>
        <Text style={s.noticeP}><Text style={s.noticeB}>{lead}</Text> {body}</Text>
        <View style={s.noticeActs}>
          <TouchableOpacity style={[s.invite, invited && s.inviteDone]} onPress={onInvite} disabled={invited}
            activeOpacity={0.85} accessibilityRole="button">
            <Text style={s.inviteT} numberOfLines={1}>{invited ? `${inviteLabel} ✓` : inviteLabel}</Text>
          </TouchableOpacity>
          {!!onSkip && (
            <TouchableOpacity style={s.skip} onPress={onSkip} activeOpacity={0.85} accessibilityRole="button">
              <Text style={s.skipT} numberOfLines={1}>Continue anyway</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Rise>
  );
}

// The orb turns while the three lines tick over in sequence
function Analysing({ style }) {
  const spin = useRef(new Animated.Value(0)).current;
  const [done, setDone] = useState(0);
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 1600, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    const t1 = setTimeout(() => setDone(1), 700);
    const t2 = setTimeout(() => setDone(2), 1500);
    const t3 = setTimeout(() => setDone(3), 2400);
    return () => { loop.stop(); clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [spin]);
  const lines = ['Reading your lesson', `Matching the ${style || 'Latin'} syllabus`, 'Building your focus points'];
  return (
    <View style={s.load}>
      <Animated.View style={[s.orb, { transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }]}>
        <LinearGradient colors={[Dome.goldSoft, Dome.gold, 'rgba(240,194,74,0.12)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill} />
        <View style={s.orbHole} />
      </Animated.View>
      <View style={s.loadSteps}>
        {lines.map((l, i) => (
          <View key={l} style={s.loadRow}>
            <View style={[s.bx, i < done && s.bxOn]}><Check on={i < done} size={11} width={3} /></View>
            <Text style={[s.loadT, i < done && s.loadTOn]}>{l}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function Row({ k, v, onPress, last }) {
  return (
    <>
      <TouchableOpacity style={s.rrow} onPress={onPress} activeOpacity={0.7}
        accessibilityRole="button" accessibilityLabel={`${k}: ${v}. Change it.`}>
        <Text style={s.rk}>{k}</Text>
        <Text style={s.rv} numberOfLines={1}>{v || '—'}</Text>
        <Text style={s.re}>Edit</Text>
      </TouchableOpacity>
      {!last && <View style={s.lsep} />}
    </>
  );
}

// A focus point as DO-Ready draws it: eyebrow, title, drills · minutes.
function FpCard({ f, warm, veiled }) {
  return (
    <DomeCard tone={warm ? 'warm' : 'cool'} radius={26} contentStyle={s.fpc}>
      <Veil on={veiled}>
        <Text style={s.fpEb}>{[f.dance, f.tier === 'critical' ? 'critical' : 'this week'].filter(Boolean).join(' · ')}</Text>
        <Text style={s.fpB}>{f.name}</Text>
        <Text style={s.fpS}>{f.drills} drills · {f.minutes} min{f.subtitle ? ` · ${f.subtitle}` : ''}</Text>
      </Veil>
    </DomeCard>
  );
}

// DO-Motion-Unlock: the first focus point unlocks once, as the step appears.
// It starts veiled like the others; from 0.7 s its gold rim flickers on
// (0.55 → .12 → .75 → .12 → .3 → 1 at 1.98 s, out by 3.7 s) while the card
// ticks (×1.008, ×1.012, dips to .985 then swells to 1.045 at 2.06 s, back to
// 1 at 2.45 s); at 1.86 s the blur clears (440 ms, cubic-bezier(.2,.8,.2,1))
// and a light band sweeps across it (1.88 → 2.65 s). Rest = the plain warm
// card. Reduce Motion: the plain card at once.
const AnimatedBlurView = Animated.createAnimatedComponent(BlurView);
const UNLOCK_MS = 3700;
const unlockAt = (ms) => ms / UNLOCK_MS;
function UnlockFpCard({ f }) {
  const t = useRef(new Animated.Value(0)).current;       // native: rim, scale
  const shine = useRef(new Animated.Value(0)).current;   // native: light band
  const clear = useRef(new Animated.Value(0)).current;   // JS: blur + text opacity
  const [done, setDone] = useState(false);
  const [w, setW] = useState(0);
  useEffect(() => {
    let anim = null;
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then((reduce) => {
      if (!alive) return;
      if (reduce) { setDone(true); return; }
      anim = Animated.parallel([
        Animated.timing(t, { toValue: 1, duration: UNLOCK_MS, easing: Easing.linear, useNativeDriver: true }),
        Animated.timing(shine, { toValue: 1, delay: 1880, duration: 770, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(clear, { toValue: 1, delay: 1860, duration: 440, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: false }),
      ]);
      anim.start(({ finished }) => { if (finished && alive) setDone(true); });
    });
    return () => { alive = false; if (anim) anim.stop(); };
  }, []);
  const card = (
    <DomeCard tone="warm" radius={26} contentStyle={s.fpc}>
      {done ? (
        <View>
          <Text style={s.fpEb}>{[f.dance, f.tier === 'critical' ? 'critical' : 'this week'].filter(Boolean).join(' · ')}</Text>
          <Text style={s.fpB}>{f.name}</Text>
          <Text style={s.fpS}>{f.drills} drills · {f.minutes} min{f.subtitle ? ` · ${f.subtitle}` : ''}</Text>
        </View>
      ) : (
        <View>
          <Animated.View style={{ opacity: clear.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) }}>
            <Text style={s.fpEb}>{[f.dance, f.tier === 'critical' ? 'critical' : 'this week'].filter(Boolean).join(' · ')}</Text>
            <Text style={s.fpB}>{f.name}</Text>
            <Text style={s.fpS}>{f.drills} drills · {f.minutes} min{f.subtitle ? ` · ${f.subtitle}` : ''}</Text>
          </Animated.View>
          <AnimatedBlurView
            intensity={clear.interpolate({ inputRange: [0, 1], outputRange: [34, 0] })}
            tint="dark"
            style={[StyleSheet.absoluteFill, { margin: -6 }]}
            pointerEvents="none"
          />
        </View>
      )}
    </DomeCard>
  );
  if (done) return card;
  const band = w * 0.4;
  return (
    <Animated.View
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      style={{ transform: [{ scale: t.interpolate({
        inputRange: [0, unlockAt(700), unlockAt(950), unlockAt(1200), unlockAt(1400), unlockAt(1680), unlockAt(1800), unlockAt(2060), unlockAt(2450), 1],
        outputRange: [1, 1, 1.008, 1, 1.012, 1, 0.985, 1.045, 1, 1],
      }) }] }}
    >
      {card}
      {band > 0 ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: 26, overflow: 'hidden' }]}>
          <Animated.View style={{
            position: 'absolute', top: -40, bottom: -40, left: -w * 0.45, width: band,
            opacity: shine.interpolate({ inputRange: [0, 0.09, 1], outputRange: [0, 1, 0] }),
            transform: [{ translateX: shine.interpolate({ inputRange: [0, 1], outputRange: [0, band * 4.2] }) }],
          }}>
            <LinearGradient
              colors={['rgba(255,255,255,0)', 'rgba(255,247,222,0.5)', 'rgba(255,255,255,0)']}
              start={{ x: 0, y: 0.45 }} end={{ x: 1, y: 0.55 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        </View>
      ) : null}
      <Animated.View pointerEvents="none" style={[s.unlockRim, { opacity: t.interpolate({
        inputRange: [0, unlockAt(700), unlockAt(950), unlockAt(1230), unlockAt(1400), unlockAt(1680), unlockAt(1780), unlockAt(1980), unlockAt(2800), 1],
        outputRange: [0, 0, 0.55, 0.12, 0.75, 0.12, 0.3, 1, 0.35, 0],
      }) }]} />
    </Animated.View>
  );
}

// Sizes, spacing and colour below are the artboards' (1 CSS px = 1pt).
const s = StyleSheet.create({
  phone: { flex: 1, backgroundColor: Dome.bg },
  scroll: { flexGrow: 1, paddingBottom: 22 },
  scrollFade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 22 },

  // the bar: back button, step dots, a 44pt spacer
  top: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 6, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.28)' },
  dotDone: { backgroundColor: 'rgba(255,255,255,0.7)' },
  dotNow: { width: 22, height: 3, borderRadius: 2 },

  // the question
  qhead: { paddingTop: 26, paddingHorizontal: Dome.textSide },
  plan: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: T.ink2 },
  h1: { fontFamily: Fonts.medium, fontSize: 29, lineHeight: 34, letterSpacing: -0.4, color: T.ink },
  h1AfterPlan: { marginTop: 6 },
  h1Large: { fontSize: 34, lineHeight: 40 },
  h1Big: { textAlign: 'center' },
  sub: { marginTop: 10, fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: T.ink2 },
  subBig: { textAlign: 'center' },
  qbody: { paddingHorizontal: Dome.side },
  grow: { flex: 1, minHeight: 0 },
  whyIn: { marginTop: 4, marginHorizontal: Dome.textSide, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 19, color: T.ink2 },

  promptBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', paddingHorizontal: 16 },
  prompt: { padding: 23 },
  promptTitle: { fontFamily: Fonts.medium, fontSize: 22, lineHeight: 27, color: T.ink },
  promptSub: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: T.ink2, marginTop: 6 },
  promptField: { marginTop: 16 },
  promptActs: { flexDirection: 'row', gap: 10, marginTop: 18 },

  para: { marginHorizontal: 6, fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: T.ink2 },
  fieldNote: { marginTop: 14, marginHorizontal: 6, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 19, color: T.ink2 },
  youBlock: { marginTop: 22, paddingTop: 20, borderTopWidth: 1, borderTopColor: T.line },
  youNote: { marginTop: 8, paddingLeft: 6, fontFamily: Fonts.regular, fontSize: 13, lineHeight: 17, color: T.ink2 },
  waitActs: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 22, marginHorizontal: 6 },
  bullet: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 13, marginHorizontal: 6,
    borderBottomWidth: 1, borderBottomColor: T.line },
  bulletDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: T.gold, marginTop: 8.5 },
  bulletT: { flex: 1, fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: T.ink },
  check: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, paddingTop: 15, paddingBottom: 15, paddingLeft: 20, paddingRight: 18 },
  box: { width: 24, height: 24, borderRadius: 8, borderWidth: 1.5, borderColor: T.ink3,
    alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  boxOn: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  checkT: { flex: 1, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: T.ink },
  lead: { marginTop: 14, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 19, color: T.ink2, textAlign: 'center' },
  err: { marginTop: 14, marginHorizontal: 6, fontFamily: Fonts.medium, fontSize: 13.5, lineHeight: 19, color: Dome.danger },
  checkFail: { alignItems: 'center', marginBottom: 6, gap: 6 },
  checkFailT: { fontFamily: Fonts.medium, fontSize: 13.5, lineHeight: 19, color: Dome.danger, textAlign: 'center', maxWidth: 300 },
  checkContactT: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 19, color: T.ink2, textAlign: 'center' },
  checkContactL: { fontFamily: Fonts.medium, color: T.ink, textDecorationLine: 'underline' },

  // a choice (DO-Role / DO-Level): card 26, padding 16 18 16 22 inside its 1pt rim
  optWrap: { marginBottom: 10 },
  opt: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 17, paddingBottom: 17, paddingLeft: 23, paddingRight: 19 },
  optRimOn: { ...StyleSheet.absoluteFillObject, borderRadius: 26, borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)' },
  optTxt: { flex: 1, minWidth: 0 },
  optB: { fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: T.ink },
  optS: { marginTop: 3, fontFamily: Fonts.regular, fontSize: 14, lineHeight: 19, color: T.ink2 },
  tick: { width: 24, height: 24 },
  tickOn: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  tickRing: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: T.ink3 },

  // a list card (DO-Studio): rows 54pt, hairlines from 22pt
  list: { paddingVertical: 5, paddingHorizontal: 1 },
  lrow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 10, paddingBottom: 10, paddingLeft: 22, paddingRight: 18, minHeight: 54 },
  lrowOn: { backgroundColor: 'rgba(255,255,255,0.05)' },
  lrowTxt: { flex: 1, minWidth: 0 },
  lrowT: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 21, color: T.ink },
  lrowTOn: { fontFamily: Fonts.medium },
  lrowS: { marginTop: 2, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: T.ink2 },
  lsep: { height: 1, marginLeft: 22, backgroundColor: Dome.hairline },

  // the lesson count (DO-Lessons)
  ctl: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 34 },
  rndT: { fontFamily: DomeType.light, fontSize: 28, lineHeight: 34, color: T.ink },
  countBox: { minWidth: 96, height: 96, alignItems: 'center', justifyContent: 'center' },
  countN: { fontFamily: DomeType.numeric, fontSize: 96, lineHeight: 120, letterSpacing: -4, color: T.ink,
    textAlign: 'center', includeFontPadding: false, marginTop: -4, marginBottom: -20 },
  cons: { alignSelf: 'center', marginTop: 14, fontFamily: Fonts.regular, fontSize: 16, lineHeight: 20, color: T.link },
  consNote: { marginTop: 30, marginHorizontal: 6, textAlign: 'center', fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 19, color: T.ink2 },

  // the studio search (DO-Studio)
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 52, borderRadius: 26, borderWidth: 1,
    borderColor: T.line3, backgroundColor: T.field, paddingHorizontal: 18, marginBottom: 12 },
  searchIn: { flex: 1, fontFamily: Fonts.regular, fontSize: 16, color: T.ink, padding: 0 },
  later: { alignSelf: 'center', borderWidth: 1, borderColor: Dome.ghostBorder, backgroundColor: Dome.ghostFill, borderRadius: 22,
    height: 44, justifyContent: 'center', paddingHorizontal: 18, marginTop: 10 },
  laterT: { fontFamily: Fonts.medium, fontSize: 15, color: T.ink },
  // Start over deletes the invitation and the profile — the same red as errors.
  laterDanger: { borderColor: Dome.danger },
  laterDangerT: { color: Dome.danger },

  // the recap card
  rrow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingLeft: 22, paddingRight: 18, minHeight: 54 },
  rk: { width: 84, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: T.ink2 },
  rv: { flex: 1, fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: T.ink },
  re: { fontFamily: Fonts.regular, fontSize: 15, color: T.link },

  // the parked coach card's questions
  picks: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pick: { borderWidth: 1, borderColor: T.line3, backgroundColor: Dome.ghostFill, borderRadius: 22,
    height: 44, justifyContent: 'center', paddingHorizontal: 16 },
  pickOn: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  pickT: { fontFamily: Fonts.regular, fontSize: 15, color: T.ink },
  pickTOn: { fontFamily: Fonts.medium, color: '#000000' },
  alloc: { gap: 17, paddingHorizontal: 6 },
  allocRow: { gap: 8 },
  al: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  alB: { fontFamily: Fonts.medium, fontSize: 16, color: T.ink },
  alI: { fontFamily: DomeType.numeric, fontSize: 16, color: T.gold },

  // fields (DO-Register1): label 13.5 over a 56pt well
  fields: { gap: 16 },
  perm: { marginTop: 26 },
  permT: { marginBottom: 10, marginHorizontal: 6, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: T.ink2 },
  field: { gap: 7 },
  lbl: { paddingLeft: 6, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: T.ink2 },
  fieldIn: { borderWidth: 1, borderColor: T.line3, borderRadius: 20, backgroundColor: T.field,
    height: 56, paddingHorizontal: 18, justifyContent: 'center' },
  fieldOn: { borderColor: 'rgba(255,255,255,0.5)' },
  input: { fontFamily: Fonts.regular, fontSize: 16, color: T.ink, padding: 0 },

  // the weekly target (planReady)
  pcard: { paddingTop: 19, paddingBottom: 19, paddingLeft: 23, paddingRight: 21, gap: 12 },
  peb: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 },
  pebT: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: T.ink2 },
  pd1: { flexDirection: 'row', alignItems: 'baseline', gap: 9 },
  pd1B: { fontFamily: DomeType.numeric, fontSize: 34, lineHeight: 44, letterSpacing: -1, color: T.ink },
  pd1S: { fontFamily: Fonts.regular, fontSize: 15, color: T.ink2 },
  meter: { height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.12)' },
  meterFill: { height: '100%', width: '100%', borderRadius: 2, backgroundColor: T.gold },
  pp: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 19, color: T.ink2 },
  ppB: { fontFamily: Fonts.medium, color: T.ink },

  // the coach card glimpse (parked)
  peek: { height: 392, borderTopLeftRadius: 18, borderTopRightRadius: 18, overflow: 'hidden' },
  peekFade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 112 },
  peekScroll: { paddingBottom: 90 },
  lockbar: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 20, backgroundColor: Dome.goldWash,
    paddingVertical: 13, paddingHorizontal: 16, marginTop: 16 },
  lockT: { flex: 1, fontFamily: Fonts.regular, fontSize: 14, lineHeight: 19, color: T.ink },
  link: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', backgroundColor: T.field,
    borderWidth: 1, borderColor: T.line3, borderRadius: 20, height: 52, marginBottom: 13 },
  linkPre: { fontFamily: Fonts.regular, fontSize: 15, color: T.ink2 },
  linkSlug: { fontFamily: Fonts.medium, fontSize: 15, color: T.ink },

  // the foot: gutter 16, 6 between its parts
  foot: { paddingHorizontal: Dome.side, gap: 6 },
  cta: { width: '100%', height: 58, borderRadius: 29,
    shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 15, shadowOffset: { width: 0, height: 14 }, elevation: 8 },
  ctaFace: { flex: 1, borderRadius: 29, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  ctaOff: { opacity: 0.45 },
  ctaT: { fontFamily: Fonts.semiBold, fontSize: 18, color: Dome.onGold },
  why: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 19, color: T.ink2, textAlign: 'center',
    paddingHorizontal: 24, paddingBottom: 6 },
  ghost: { height: 44, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', paddingHorizontal: 8 },
  ghostT: { fontFamily: Fonts.medium, fontSize: 15, color: T.ink },

  // "Can't find …" and its notice
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 54, paddingLeft: 22, paddingRight: 18 },
  addRowT: { flex: 1, fontFamily: Fonts.regular, fontSize: 16, color: T.link },
  notice: { marginTop: 14, marginHorizontal: 6, gap: 12 },
  noticeP: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 20, color: T.ink2 },
  noticeB: { fontFamily: Fonts.medium, color: T.ink },
  // Two pills of one size, side by side: the way forward, and the way past.
  noticeActs: { flexDirection: 'row', gap: 8 },
  invite: { flex: 1, height: 44, borderRadius: 22, backgroundColor: '#FFFFFF',
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  inviteDone: { backgroundColor: 'rgba(255,255,255,0.55)' },
  inviteT: { fontFamily: Fonts.medium, fontSize: 15, color: '#000000' },
  skip: { flex: 1, height: 44, borderRadius: 22, borderWidth: 1, borderColor: Dome.ghostBorder, backgroundColor: Dome.ghostFill,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  skipT: { fontFamily: Fonts.medium, fontSize: 15, color: T.ink },

  // the recall, the wait, the focus points
  taTall: { flex: 1, minHeight: 160, borderWidth: 1, borderColor: T.line3, borderRadius: 20, backgroundColor: T.field,
    paddingTop: 16, paddingBottom: 16, paddingHorizontal: 18, fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: T.ink },
  load: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 30, paddingTop: 90 },
  orb: { width: 72, height: 72, borderRadius: 36, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  orbHole: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#0c1220' },
  loadSteps: { gap: 14 },
  loadRow: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  bx: { width: 20, height: 20, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
  bxOn: { backgroundColor: '#FFFFFF' },
  loadT: { fontFamily: Fonts.regular, fontSize: 15, color: T.ink3 },
  loadTOn: { color: T.ink },

  // DO-Ready: the count, the minutes and drills, the cards
  ready: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16,
    paddingTop: 30, paddingLeft: 22, paddingRight: 24, paddingBottom: 6 },
  readyN: { fontFamily: DomeType.numeric, fontSize: 84, lineHeight: 104, letterSpacing: -4, color: T.ink,
    includeFontPadding: false, marginTop: -7, marginBottom: -21 },
  readyL: { marginTop: 4, marginLeft: 5, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, letterSpacing: 0.3, color: T.ink2 },
  readyStats: { gap: 10, paddingBottom: 2 },
  readyStat: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'flex-end', gap: 8 },
  readyStatN: { top: 1.5, fontFamily: Fonts.medium, fontSize: 26, lineHeight: 30, color: T.ink },
  readyStatU: { top: 1.5, fontFamily: Fonts.regular, fontSize: 15, color: T.ink2 },
  readyRule: { height: 1, backgroundColor: 'rgba(255,255,255,0.16)' },
  readySub: { marginTop: 14, marginBottom: 18, marginHorizontal: 22, fontFamily: Fonts.regular, fontSize: 16, lineHeight: 22, color: T.ink2 },
  fpList: { gap: 10, paddingHorizontal: Dome.side },
  fpc: { paddingTop: 17, paddingBottom: 17, paddingLeft: 23, paddingRight: 21 },
  unlockRim: {
    position: 'absolute', top: -1, left: -1, right: -1, bottom: -1, borderRadius: 27,
    borderWidth: 1.5, borderColor: '#F9DF9B',
  },
  fpEb: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: T.ink2 },
  fpB: { marginTop: 3, fontFamily: Fonts.medium, fontSize: 18, lineHeight: 23, color: T.ink },
  fpS: { marginTop: 5, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 17, color: T.ink2 },

  // legal under the welcome's buttons
  legal0: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 18, color: T.ink2,
    textAlign: 'center', paddingTop: 2, paddingHorizontal: 20 },
  legal0Link: { color: T.ink, textDecorationLine: 'underline' },
  legalFoot: { paddingTop: 4 },

  // a partner's invite code: the welcome's quiet link, the code screen's
  // Paste (DO-PairChild), the register foot's Sign in, the partner step's field
  codeLink: { height: 36, marginTop: -8, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', paddingHorizontal: 8 },
  codeLinkT: { fontFamily: Fonts.regular, fontSize: 14, color: T.ink2 },
  pasteWrap: { alignSelf: 'center', marginTop: 18 },
  paste: { height: 44, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  pasteT: { fontFamily: Fonts.regular, fontSize: 15, color: T.ink },
  signRow: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  signQ: { fontFamily: Fonts.regular, fontSize: 15, color: T.ink2 },
  signBtn: { height: 44, justifyContent: 'center' },
  signL: { fontFamily: Fonts.medium, fontSize: 15, color: T.ink },
  partnerCode: { marginTop: 8 },

  // ── screen 00 (DO-Hook) ──
  w0: { flex: 1 },
  w0Body: { flex: 1, paddingBottom: 22, overflow: 'hidden' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 14, paddingHorizontal: Dome.textSide },
  brandMark: { width: 40, height: 40 },
  brandT: { fontFamily: Fonts.medium, fontSize: 19, color: T.ink },
  w0Gap1: { flexGrow: 1, flexShrink: 1, flexBasis: 110, minHeight: 30, maxHeight: 130 },
  w0Gap2: { flexGrow: 1, flexShrink: 1, flexBasis: 70, minHeight: 30, maxHeight: 90 },
  span: { marginHorizontal: Dome.textSide, gap: 12 },
  rail: { flexDirection: 'row', alignItems: 'center', height: 11 },
  railDot: { width: 11, height: 11, borderRadius: 5.5, backgroundColor: '#FFFFFF' },
  railLine: { flex: 1, height: 11, justifyContent: 'center' },
  railFill: { height: 2, overflow: 'hidden' },
  railRing: { width: 11, height: 11, borderRadius: 5.5, borderWidth: 2 },
  spark: { position: 'absolute', left: 0, width: 5, height: 5, borderRadius: 2.5, backgroundColor: Dome.goldSoft,
    shadowColor: Dome.gold, shadowOpacity: 0.85, shadowRadius: 7, shadowOffset: { width: 0, height: 0 } },
  ends: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  endT: { fontFamily: Fonts.regular, fontSize: 13.5, color: T.ink2 },
  mid: { flexDirection: 'row', alignItems: 'baseline' },
  midN: { fontFamily: DomeType.numeric, fontSize: 20, color: T.ink, marginRight: 6 },
  midT: { fontFamily: Fonts.regular, fontSize: 15, color: T.ink },
  w0Copy: { paddingHorizontal: Dome.textSide },
  lineMask: { overflow: 'hidden' },
  // Outfit sits ~2pt higher in its line on iOS than in the CSS box
  w0h2: { top: 2, fontFamily: Fonts.medium, fontSize: 40, lineHeight: 45, letterSpacing: -0.7, color: T.ink },
  w0p: { marginTop: 16, fontFamily: Fonts.regular, fontSize: 17, lineHeight: 24, color: T.ink2 },
  acts0: { gap: 6, paddingHorizontal: Dome.side },
});
