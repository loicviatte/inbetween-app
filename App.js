// ─── Root app ────────────────────────────────────────────────────────────────
// Cold-start critical path. Everything imported at the top is parsed before
// the first useful frame, so we keep the eager surface tiny:
//   - React Navigation root + the auth + student navigators
//   - Supabase client + role cache helpers
//   - Batched AsyncStorage hydration
//
// Coach + trainer navigators are conditionally `require()`d inside the
// render function so their modules only parse when the role actually needs
// them. With Hermes inline-requires, an entire branch of the screen graph
// is skipped on a student cold start.

import React, { useEffect, useRef, useState } from 'react';
import { View, AppState, StyleSheet, Animated, Platform, Linking } from 'react-native';
import { NavigationContainer, DefaultTheme, createNavigationContainerRef } from '@react-navigation/native';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { registerPushToken } from './src/services/notifications';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { supabase } from './src/services/supabase/client';
import { reconcileAuthUser } from './src/storage/userCaches';
import { hydrateAllFromCold } from './src/storage/hydrate';
import { readCachedRole, loadFreshRole } from './src/services/auth/role';
import { getOrCreateInviteCode } from './src/storage/coachStorage';
import {
  trackAppOpen,
  trackAppClose,
  trackScreenView,
  resetAnalyticsUser,
} from './src/services/analytics';
import AuthNavigator from './src/navigation/AuthNavigator';
import { useOnboardingHold } from './src/utils/onboardingHold';
import StudentAppNavigator from './src/navigation/StudentAppNavigator';
import { isFirstScreenReady, onFirstScreenReady } from './src/utils/firstPaint';
import InBetweenLoader from './src/components/InBetweenLoader';
import RootErrorBoundary from './src/components/RootErrorBoundary';

const navigationRef = createNavigationContainerRef();

// Android: hold the native splash on screen until the JS logo loader paints, so
// the static splash logo hands off seamlessly to the shimmering InBetweenLoader
// (kills the flash/gap between the two). NOT on iOS — SplashScreen.hideAsync
// from JS crashes iOS 26 + iPhone 17 Pro in distribution builds
// (facebook/react-native#53960), so iOS keeps the default auto-hide behaviour.
if (Platform.OS === 'android') {
  SplashScreen.preventAutoHideAsync().catch(() => {});
}

// Brand logo on the cold-start background. Same visual whether shown alone
// (while session/role resolve) or as the overlay (while the first page loads),
// so the logo stays put across the whole launch instead of swapping/flashing.
function LogoLoader() {
  return (
    <View style={styles.loader}>
      <InBetweenLoader size={200} />
    </View>
  );
}

// Sits on TOP of the (already mounted, still-loading) navigator and fades out
// the moment the first screen signals it has painted — so a kill→reopen shows
// the logo continuously until real content is ready. Never mounts on a warm
// start (firstScreenReady already true) or when there's no signalling screen.
function ColdStartOverlay({ done }) {
  const [mounted, setMounted] = useState(!done);
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!done || !mounted) return;
    Animated.timing(opacity, { toValue: 0, duration: 280, useNativeDriver: true })
      .start(() => setMounted(false));
  }, [done, mounted, opacity]);
  if (!mounted) return null;
  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, styles.loader, { opacity }]}
      pointerEvents={done ? 'none' : 'auto'}
    >
      <InBetweenLoader size={200} />
    </Animated.View>
  );
}

const AppTheme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: '#05070b' }, // the Dome ground: no white flash behind transparent scenes
};

const COACH_ACTION_TYPES = new Set([
  'focus_points_added',
  'focus_point_added',
  'merge_request',
  'name_match_confirm',
]);

// Onboarding answers that couldn't be saved at sign-up (email confirmation held
// the session back) are applied at the first sign-in. Loaded only when there
// are some: this file is the cold-start path.
function finishOnboarding(s) {
  if (!s?.user?.user_metadata?.pending_onboarding) return;
  require('./src/services/pendingOnboarding').applyPendingOnboarding(s).catch(() => {});
}

function handleNotificationTap(data) {
  if (!navigationRef.isReady()) return;
  const type = data?.type;
  if (type === 'transcript_ready') {
    // Recipient may be a coach or a student (separate navigators, and there is
    // no 'Dashboard' route in either — the old target was a dead no-op). Land on
    // the Notifications list, which is registered in both navigators.
    navigationRef.navigate('Notifications');
    return;
  }
  if ((type === 'attendance_check' || type === 'group_class_attendance') && data?.class_input_id) {
    // "Were you in this class?" → the answer screen itself, as from the list.
    navigationRef.navigate('AttendanceConfirm', {
      classInputId: data.class_input_id,
      coachName: data.coach_name,
      classDate: data.lesson_date ?? data.class_date,
    });
    return;
  }
  if (type === 'sync_reminder') {
    // Coach-only nudge → the full-screen evening reminder, which names the
    // classes and leads straight into the mic import. Required lazily: this
    // file is the cold-start critical path, and the module is only ever
    // needed once a reminder is actually tapped. The bus latches the request
    // when the tap cold-starts the app (DjiSyncProvider subscribes later).
    require('./src/services/syncReminder').requestReminderOpen();
    return;
  }
  if (type === 'mic_nudge') {
    // The two-hour "No audio yet" nudge → straight into the mic sync (or the
    // mic setup, for a coach who never did it). Same lazy bus as above.
    require('./src/services/syncReminder').requestMicSyncOpen();
    return;
  }
  if (type === 'coach_reply') {
    // The coach answered a question → that question, with the answer.
    navigationRef.navigate('ChildQuestions', { openId: data?.message_id ?? null });
    return;
  }
  if (type === 'coach_request_received') {
    // Carry the request id so the Students screen pops an Accept/Decline modal
    // right away (payload uses snake_case; older pushes used camelCase).
    navigationRef.navigate('CoachMainTabs', {
      screen: 'STUDENTS',
      params: {
        coachRequestId: data.request_id || data.requestId || null,
        coachRequestStudentId: data.student_id || data.studentId || null,
      },
    });
    return;
  }
  // Partner-linking notifications (dancer↔dancer) → Profile ▸ Links, where the
  // partnership row + handshake lives. These only ever target students.
  if (type === 'couple_request_received' || type === 'couple_request_accepted' || type === 'couple_paired') {
    navigationRef.navigate('MainTabs', { screen: 'PROFILE', params: { tab: 'links' } });
    return;
  }
  if (type && COACH_ACTION_TYPES.has(type)) {
    // 'focus_point_added' is also sent to the dancer when their coach validates
    // a focus point (payload has focus_point_id, no student_id) — route by
    // payload like the Notifications list does. ActionNeeded only exists in the
    // coach navigator: a dancer's tap used to go nowhere.
    const studentSide = !!data?.focus_point_id && !data?.student_id;
    const routeNames = navigationRef.getRootState?.()?.routeNames || [];
    if (studentSide || (routeNames.length && !routeNames.includes('ActionNeeded'))) {
      navigationRef.navigate(routeNames.includes('AllFocusPoints') || !routeNames.length ? 'AllFocusPoints' : 'Notifications');
    } else {
      navigationRef.navigate('ActionNeeded');
    }
  } else {
    navigationRef.navigate('Notifications');
  }
}

export default function App() {
  const [session, setSession] = useState(undefined);
  const onboardingHeld = useOnboardingHold();
  const [userRole, setUserRole] = useState(null);
  const [userEmail, setUserEmail] = useState(null);
  // Cold-start: hold the logo until the first screen has painted (Home /
  // Dashboard call markFirstScreenReady). The 6s timeout is a pure hang-guard —
  // a wired screen normally signals well before it.
  const [firstReady, setFirstReady] = useState(isFirstScreenReady());
  // Android: React has now committed its first frame (the logo loader / cold-start
  // overlay is on screen), so drop the native splash we held at module load. The
  // handoff is invisible — both draw the same gold mark on the same black bg. On
  // iOS this is a no-op (we never held the splash there — see top-of-file guard).
  useEffect(() => {
    if (Platform.OS === 'android') SplashScreen.hideAsync().catch(() => {});
  }, []);
  useEffect(() => {
    if (firstReady) return;
    const off = onFirstScreenReady(() => setFirstReady(true));
    const t = setTimeout(() => setFirstReady(true), 6000);
    return () => { off(); clearTimeout(t); };
  }, []);
  // Minimum on-screen time for the cold-start logo, counted from launch. With a
  // warm cache the first screen is ready in ~100ms, which would flash the logo
  // for a fraction of a second — hold it ~2s so the brand glint actually lands.
  // Already-ready (warm foreground) → starts true so the overlay never shows.
  const [minElapsed, setMinElapsed] = useState(isFirstScreenReady());
  useEffect(() => {
    if (minElapsed) return;
    const t = setTimeout(() => setMinElapsed(true), 2000);
    return () => clearTimeout(t);
  }, []);

  // Buffer for a notification tap that arrived before the navigator was
  // mounted (cold launch via push). Drained from NavigationContainer.onReady.
  const pendingNotifTapRef = useRef(null);

  // Push-token registration lives here (not just at password login) so a session
  // restored on cold launch — or any SIGNED_IN — (re)writes users.push_token.
  // Deduped per user per app run; the rotation listener below forces a refresh.
  const currentUserIdRef = useRef(null);
  const registeredPushUsersRef = useRef(new Set());
  function maybeRegisterPush(userId) {
    if (!userId) {
      currentUserIdRef.current = null;
      return;
    }
    currentUserIdRef.current = userId;
    if (registeredPushUsersRef.current.has(userId)) return;
    registeredPushUsersRef.current.add(userId);
    registerPushToken(userId).catch(() => {}); // fire-and-forget
  }

  // Syne sets the whole app. In production builds it is embedded natively
  // (expo-font config plugin) so it paints on the first frame; on a binary
  // built before the switch (or in Expo Go) it isn't, so we also register it
  // at runtime. We deliberately do NOT gate the first frame on this — text
  // simply re-flows once the faces resolve.
  useFonts({
    'Syne-Regular': require('@expo-google-fonts/syne/400Regular/Syne_400Regular.ttf'),
    'Syne-Medium': require('@expo-google-fonts/syne/500Medium/Syne_500Medium.ttf'),
    'Syne-SemiBold': require('@expo-google-fonts/syne/600SemiBold/Syne_600SemiBold.ttf'),
    'Syne-Bold': require('@expo-google-fonts/syne/700Bold/Syne_700Bold.ttf'),
    'Syne-ExtraBold': require('@expo-google-fonts/syne/800ExtraBold/Syne_800ExtraBold.ttf'),
    // Redesign (Dome): Outfit sets the text, Michroma the big numbers.
    'Outfit-Light': require('@expo-google-fonts/outfit/300Light/Outfit_300Light.ttf'),
    'Outfit-Regular': require('@expo-google-fonts/outfit/400Regular/Outfit_400Regular.ttf'),
    'Outfit-Medium': require('@expo-google-fonts/outfit/500Medium/Outfit_500Medium.ttf'),
    'Outfit-SemiBold': require('@expo-google-fonts/outfit/600SemiBold/Outfit_600SemiBold.ttf'),
    'Outfit-Bold': require('@expo-google-fonts/outfit/700Bold/Outfit_700Bold.ttf'),
    'Outfit-ExtraBold': require('@expo-google-fonts/outfit/800ExtraBold/Outfit_800ExtraBold.ttf'),
    'Michroma-Regular': require('@expo-google-fonts/michroma/400Regular/Michroma_400Regular.ttf'),
  });

  // Kick off the batched AsyncStorage hydration. Singleton promise so any
  // coach-side useEffect that awaits it later doesn't double the IO.
  useEffect(() => {
    hydrateAllFromCold();
  }, []);

  // App-open / app-close analytics. AppState only fires on transitions —
  // the very first 'active' frame is lost without an explicit call here.
  useEffect(() => {
    trackAppOpen();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        trackAppOpen();
      } else if (state === 'background' || state === 'inactive') {
        trackAppClose();
      }
    });
    return () => sub.remove();
  }, []);

  // Role resolution with cache-first strategy. Reads session metadata +
  // AsyncStorage cache for an instant optimistic render, then verifies via
  // DB in the background and hot-swaps if it differs. Brand-new sign-ins
  // (no cache, no metadata role) await the DB so we don't flash the wrong
  // navigator on first launch.
  async function loadRoleFor(s) {
    if (!s?.user?.id) {
      setUserRole(null);
      // Drop the cached user_id so the next signed-in user doesn't inherit
      // any buffered events from the previous session.
      resetAnalyticsUser();
      return;
    }
    // Guard against a fast account switch (A signs out, B signs in): a
    // background role fetch for A can resolve AFTER B is active and clobber
    // B's navigator. currentUserIdRef is set synchronously by maybeRegisterPush
    // on each auth event (before this runs), so bail if we're no longer the
    // active user before any setUserRole / invite-code side effect.
    const uid = s.user.id;
    const stillCurrent = () => uid === currentUserIdRef.current;
    const cached = await readCachedRole(s);
    if (cached) {
      if (!stillCurrent()) return;
      setUserRole(cached);
      if (cached === 'coach') {
        try { await getOrCreateInviteCode(); } catch {}
      }
      loadFreshRole(uid).then((fresh) => {
        if (stillCurrent() && fresh && fresh !== cached) setUserRole(fresh);
      });
    } else {
      const fresh = await loadFreshRole(uid);
      if (!stillCurrent()) return;
      const role = fresh || 'student';
      setUserRole(role);
      if (role === 'coach') {
        try { await getOrCreateInviteCode(); } catch {}
      }
    }
  }

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session: s } }) => {
      await reconcileAuthUser(s?.user?.id ?? null);
      setSession(s ?? null);
      setUserEmail(s?.user?.email ?? null);
      maybeRegisterPush(s?.user?.id ?? null);
      loadRoleFor(s);
      finishOnboarding(s);
      // Refresh the token in the background so the session's user_metadata
      // (esp. `role`) reflects any change made AFTER the user last signed in —
      // e.g. a student later promoted to coach. Otherwise they keep running on
      // a stale JWT (misrouted to the legacy recording flow) until a manual
      // re-login. Fires TOKEN_REFRESHED → the onAuthStateChange handler below
      // re-applies the fresh session. Non-blocking, so it never delays paint.
      if (s?.user) supabase.auth.refreshSession().catch(() => {});
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (_event, s) => {
      await reconcileAuthUser(s?.user?.id ?? null);
      setSession(s ?? null);
      setUserEmail(s?.user?.email ?? null);
      maybeRegisterPush(s?.user?.id ?? null);
      loadRoleFor(s);
      finishOnboarding(s);
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data;
      if (navigationRef.isReady()) {
        handleNotificationTap(data);
      } else {
        pendingNotifTapRef.current = data;
      }
    });
    Notifications.getLastNotificationResponseAsync().then((response) => {
      if (!response) return;
      const data = response.notification.request.content.data;
      if (navigationRef.isReady()) {
        handleNotificationTap(data);
      } else {
        pendingNotifTapRef.current = data;
      }
    });
    return () => sub.remove();
  }, []);

  // The lesson's Live Activity, once its focus points are ready, opens
  // inbetween://action-needed — the same place as their push.
  useEffect(() => {
    const open = (url) => {
      if (!url?.startsWith('inbetween://action-needed')) return;
      const data = { type: 'focus_points_added' };
      if (navigationRef.isReady()) handleNotificationTap(data);
      else pendingNotifTapRef.current = data;
    };
    Linking.getInitialURL().then(open).catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => open(url));
    return () => sub.remove();
  }, []);

  // The "Clip sync" Live Activity opens inbetween://my-clip (the coach's My clip page).
  useEffect(() => {
    const open = (url) => {
      if (!url?.startsWith('inbetween://my-clip')) return;
      let tries = 0;
      const go = () => {
        if (navigationRef.isReady()) { try { navigationRef.navigate('La367'); } catch {} return; }
        if (++tries < 40) setTimeout(go, 250);
      };
      go();
    };
    Linking.getInitialURL().then(open).catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => open(url));
    return () => sub.remove();
  }, []);

  // DEV ONLY — "Clip sync" Live Activity review on any simulator, no account,
  // no clip: inbetween://dev-clipsync?stage=syncing|away|done|end&p=0.07
  // [&countDone=3&countTotal=29] (xcrun simctl openurl). Boards DC-Sync-*.
  useEffect(() => {
    if (!__DEV__) return;
    const open = async (url) => {
      if (!url?.startsWith('inbetween://dev-clipsync')) return;
      const LA = require('live-activities');
      const q = {};
      (url.split('?')[1] || '').split('&').forEach((kv) => {
        const [k, v] = kv.split('=');
        if (k) q[k] = decodeURIComponent(v || '');
      });
      const stage = q.stage || 'syncing';
      if (stage === 'end') { await LA.endClipSync(); return; }
      const countDone = q.countDone ? Number(q.countDone) : null;
      const countTotal = q.countTotal ? Number(q.countTotal) : null;
      const many = countTotal && countTotal > 1;
      const texts = {
        syncing: { title: many ? 'Syncing lessons' : 'Syncing lesson', detail: 'About 2 h 40 left · keep the clip nearby', lockDetail: 'About 2 h 40 left' },
        away: { title: 'Clip out of reach', detail: 'Bring the clip closer, it resumes on its own', lockDetail: 'Bring the clip closer, it resumes on its own' },
        done: { title: many ? `${countTotal} lessons synced` : '1 lesson synced', detail: 'Focus points are on their way', lockDetail: 'Focus points are on their way' },
      }[stage] || {};
      const s = {
        stage, progress: stage === 'done' ? 1 : Number(q.p ?? 0.07), ...texts,
        countDone, countTotal, link: 'inbetween://my-clip',
      };
      const id = await LA.startClipSync(s);
      await LA.updateClipSync(s);
      console.log('[dev-clipsync]', id, JSON.stringify(s));
    };
    Linking.getInitialURL().then(open).catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => open(url));
    return () => sub.remove();
  }, []);

  // NOTE: no Notifications.addPushTokenListener here. Calling getExpoPushTokenAsync
  // (inside registerPushToken) itself fires that listener, so re-registering from
  // it creates an infinite loop. Token rotation is rare and is covered by
  // re-registering on the next SIGNED_IN + send-push nulling DeviceNotRegistered
  // tokens, so we deliberately don't listen for rotation.

  function drainPendingNotifTap() {
    const data = pendingNotifTapRef.current;
    if (!data) return;
    pendingNotifTapRef.current = null;
    handleNotificationTap(data);
  }

  // Show loading until session + role are resolved. Fonts are embedded
  // natively (expo-font config plugin), so no fontsLoaded gate.
  // Onboarding asks to keep the auth navigator while it shows the last screen
  // of a sign-up it just completed (see src/utils/onboardingHold.js).
  const isLoading = !onboardingHeld && (session === undefined || (session !== null && userRole === null));

  if (isLoading) {
    // Session/role not resolved yet — no navigator to mount, so the logo is all
    // there is. It carries straight over to the overlay below once we render.
    return <LogoLoader />;
  }

  let activeNavigator;
  if (!session || onboardingHeld) {
    activeNavigator = <AuthNavigator />;
  } else if (userRole === 'coach') {
    const CoachAppNavigator = require('./src/navigation/CoachAppNavigator').default;
    activeNavigator = <CoachAppNavigator navigationRef={navigationRef} />;
  } else {
    activeNavigator = <StudentAppNavigator />;
  }

  // DEV ONLY — clip-setup design review: a "Dome 390" simulator whose jump file
  // says { "preview": "clip", "screen": "<name>" } shows that onboarding screen
  // alone, with fake data, no account and no mic (docs/design/clip-setup).
  if (__DEV__) {
    const pv = require('./src/dev/devJump').currentJump();
    if (pv?.preview === 'clip') {
      const ClipSetup = require('./src/screens/coach/clipSetup/ClipSetupScreen').default;
      SplashScreen.hideAsync().catch(() => {});
      const noop = () => {};
      const nav = { goBack: noop, navigate: noop, replace: noop, addListener: () => noop };
      return (
        <SafeAreaProvider>
          <StatusBar style="light" />
          <ClipSetup key={JSON.stringify(pv)} navigation={nav} route={{ params: { preview: pv } }} />
        </SafeAreaProvider>
      );
    }
    // { "preview": "myclip", "scroll": "bottom"?, "data": {...}? } → Settings ▸ My clip (DX-Coach-Clip).
    if (pv?.preview === 'myclip') {
      const MyClipView = require('./src/screens/coach/myClip/MyClipView').default;
      SplashScreen.hideAsync().catch(() => {});
      const fake = {
        status: 'connected', clipShort: '0193', statusLine: 'Clip •••0193 · ready to record',
        battery: 77, batteryHours: 7, freeGB: 58, cardGB: 58, filesOnClip: 29,
        waiting: { count: 29, sub: 'Arriving on your phone', canSync: true },
        lightSub: 'Steady blue · connected',
        tech: { clipId: '367A01B09010193', version: '1.0.4 · up to date', lastSync: 'Today, 11:42', sound: 'MP3 · 16 kHz · mono', bluetooth: 'Strong signal' },
      };
      return (
        <SafeAreaProvider>
          <StatusBar style="light" />
          <MyClipView key={JSON.stringify(pv)} {...fake} {...(pv.data || {})} scrollToEnd={pv.scroll === 'bottom'} />
        </SafeAreaProvider>
      );
    }
    // { "preview": "clipsync", "phase": 1|"away"|2 } → the after-lesson LA367 page.
    if (pv?.preview === 'clipsync') {
      const La367SyncPage = require('./src/components/coach/sync/La367SyncPage').default;
      SplashScreen.hideAsync().catch(() => {});
      const st = pv.phase === 2
        ? { stage: 'received', percent: 100, sizeBytes: 21 * 1048576 }
        : pv.phase === 'away'
          ? { stage: 'outOfReach', percent: 38, etaSec: null }
          : { stage: 'receiving', percent: 38, etaSec: 4 * 60 - 10, startedAt: Date.now() - 20000 };
      return (
        <SafeAreaProvider>
          <StatusBar style="light" />
          <La367SyncPage key={JSON.stringify(pv)} recordingId="preview" who="Chloé Fontaine · 46 min · today" mins={46}
            onHome={() => {}} preview={{ status: st, slow: pv.phase !== 2 && pv.slow !== false, percent: pv.phase === 2 ? 60 : undefined }} />
        </SafeAreaProvider>
      );
    }
    // { "preview": "clipchip" } → the 5 chip states laid out like board DT-ClipChip
    // (390×300, at y = pv.y ?? 120).
    if (pv?.preview === 'clipchip') {
      const ClipChip = require('./src/components/ClipChip').default;
      const { Text: RNText } = require('react-native');
      const Svg = require('react-native-svg').default;
      const { Defs, RadialGradient, Stop, Rect } = require('react-native-svg');
      SplashScreen.hideAsync().catch(() => {});
      const W = 390, H = 300;
      const rows = [
        ['Connected', 'connected', 77], ['Full', 'full', 100], ['Recording', 'recording', 77],
        ['Low battery', 'low', 8], ['Not connected', 'off', null],
        ...(pv.sync ? [['Syncing lessons', 'syncing', 77], ['Syncing, low', 'syncing', 8], ['Recording, low', 'recording', 8]] : []),
      ];
      const H2 = pv.sync ? 300 + 3 * 46 : H;
      return (
        <SafeAreaProvider>
          <StatusBar style="light" />
          <View key={JSON.stringify(pv)} style={{ flex: 1, backgroundColor: '#161616' }}>
            <View style={{ position: 'absolute', left: 0, top: pv.y ?? 120, width: W, height: H2, padding: 24, gap: 2 }}>
              <Svg style={StyleSheet.absoluteFill} width={W} height={H2}>
                <Defs>
                  <RadialGradient id="cbB" gradientUnits="userSpaceOnUse" cx={0.08 * W} cy={0.24 * H} rx={1.5 * W} ry={0.62 * H} fx={0.08 * W} fy={0.24 * H}>
                    <Stop offset="0" stopColor="#263c62" />
                    <Stop offset="0.40" stopColor="#17243b" />
                    <Stop offset="0.78" stopColor="#17243b" stopOpacity="0" />
                  </RadialGradient>
                  <RadialGradient id="cbA" gradientUnits="userSpaceOnUse" cx={1.08 * W} cy={0.02 * H} rx={0.95 * W} ry={0.48 * H} fx={1.08 * W} fy={0.02 * H}>
                    <Stop offset="0" stopColor="rgb(240,194,74)" stopOpacity="0.5" />
                    <Stop offset="0.32" stopColor="rgb(232,181,48)" stopOpacity="0.2" />
                    <Stop offset="0.66" stopColor="rgb(232,181,48)" stopOpacity="0" />
                  </RadialGradient>
                </Defs>
                <Rect x="0" y="0" width={W} height={H2} fill="#05070b" />
                <Rect x="0" y="0" width={W} height={H2} fill="url(#cbB)" />
                <Rect x="0" y="0" width={W} height={H2} fill="url(#cbA)" />
              </Svg>
              <RNText style={{ fontFamily: 'Outfit-Regular', fontSize: 11.5, letterSpacing: 1.61, color: '#858890', marginBottom: 8 }}>CLIP ICON · STATES</RNText>
              {rows.map(([label, state, battery]) => (
                <View key={label} style={{ height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <RNText style={{ fontFamily: 'Outfit-Regular', fontSize: 16, color: '#d6d6d6' }}>{label}</RNText>
                  <ClipChip state={state} battery={battery} onPress={() => {}} />
                </View>
              ))}
            </View>
          </View>
        </SafeAreaProvider>
      );
    }
    // { "preview": "homeheader", "data": { state, battery }? } → the coach home's
    // top bar alone (DC-CoachHome) with the chip, fake values.
    if (pv?.preview === 'homeheader') {
      const ClipChip = require('./src/components/ClipChip').default;
      const StyleTitle = require('./src/components/StyleTitle').default;
      const { DomeBackground, Glass, GlassIconButton, DOME_TOP } = require('./src/components/dome');
      const { SlidersIcon, BellIcon } = require('./src/components/dome/icons');
      const { Text: RNText } = require('react-native');
      SplashScreen.hideAsync().catch(() => {});
      const d = { state: 'connected', battery: 77, ...(pv.data || {}) };
      return (
        <SafeAreaProvider>
          <StatusBar style="light" />
          <View key={JSON.stringify(pv)} style={{ flex: 1, backgroundColor: '#05070b' }}>
            <DomeBackground />
            <View style={{ paddingTop: DOME_TOP }}>
              {/* = CoachTabHeader's row (mode 'group', Home) */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, height: 44 }}>
                <Glass radius={22} style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }}>
                  <RNText style={{ fontFamily: 'Outfit-Medium', fontSize: 15, color: '#FFFFFF', transform: [{ translateY: 1.3 }] }}>D</RNText>
                </Glass>
                <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', transform: [{ translateY: -2 }] }}>
                  <StyleTitle dark label="Ballroom" category="ballroom" canSwitch onSelect={() => {}} />
                </View>
                <ClipChip state={d.state} battery={d.battery} onPress={() => {}} />
                <GlassIconButton label="Settings" iconNode={<SlidersIcon />} onPress={() => {}} />
                <GlassIconButton label="Notifications" iconNode={<BellIcon size={20} />} badge={3} onPress={() => {}} />
              </View>
            </View>
          </View>
        </SafeAreaProvider>
      );
    }
  }

  return (
    <SafeAreaProvider>
      <RootErrorBoundary>
      <View style={{ flex: 1 }}>
        <NavigationContainer
          theme={AppTheme}
          ref={navigationRef}
          onReady={() => {
            drainPendingNotifTap();
            // Capture the landing screen on cold start — onStateChange
            // doesn't fire for the initial route.
            try {
              const route = navigationRef.getCurrentRoute();
              if (route?.name) trackScreenView(route.name);
            } catch {}
          }}
          onStateChange={() => {
            try {
              const route = navigationRef.getCurrentRoute();
              if (route?.name) trackScreenView(route.name);
            } catch {}
          }}
        >
          <StatusBar style="light" />
          {activeNavigator}
        </NavigationContainer>
        {/* The navigator mounts + loads underneath; the logo overlay covers it
            until the first screen paints. `!session` (logged-out → Auth) has no
            signalling screen, so it resolves done=true and never shows. The
            trainer navigator likewise has no screen that calls
            markFirstScreenReady(), so gate it on minElapsed instead of firstReady
            — otherwise the overlay blocks all taps until the 6s hang-guard. */}
        <ColdStartOverlay done={(firstReady && minElapsed) || !session} />
      </View>
      </RootErrorBoundary>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    // Matches the native splash backgroundColor (app.json) + the splash-icon
    // mark InBetweenLoader draws, so native splash → JS loader is seamless.
    backgroundColor: '#000000',
  },
});
