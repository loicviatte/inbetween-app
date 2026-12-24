// Coach navigator — only loaded when the resolved role is `coach`. Lives in
// its own module so a student cold start never pays for parsing the coach
// screen graph, live-activities, DJI files, useDjiAutoSync, etc.
//
// The orphan Live Activity check + upload-worker poke also live here:
// they're coach-only concerns.

import React, { useEffect, useState } from 'react';
import { View, Alert, AppState } from 'react-native';
import {
  getActiveCoachRecordings as laGetActiveCoachRecordings,
  endAllCoachRecordings as laEndAllCoachRecordings,
} from 'live-activities';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {
  getActiveCoachClass,
  patchActiveCoachClass,
} from '../storage/activeCoachClass';
import { hydrateAllFromCold } from '../storage/hydrate';
import { pokeUploadWorker } from '../services/uploadWorker';
import { initLa367, processLa367Jobs } from '../services/la367';
import { initClipSyncActivity } from '../services/clipSyncActivity';
import { CoachDataProvider } from '../context/CoachDataContext';
import { DjiSyncProvider } from '../context/DjiSyncContext';
import { CoachTabViewProvider, useCoachTabView } from '../context/CoachTabView';
import MicSyncFlowModal from '../components/MicSyncFlowModal';
import SyncReminderModal from '../components/SyncReminderModal';
import CoachTabHeader from '../components/CoachTabHeader';
import DomeTabBar from '../components/dome/DomeTabBar';
import { DomeBackground, useDomeTop } from '../components/dome';
import { Dome } from '../theme/dome';
import CoachHomeScreen from '../screens/coach/CoachHomeScreen';
import DashboardScreen from '../screens/coach/DashboardScreen';
import CoachClassesScreen from '../screens/coach/CoachClassesScreen';

const Tab = createBottomTabNavigator();
const CoachStack = createNativeStackNavigator();

function CoachMainTabs({ navigation }) {
  // Dev builds only: the design-review jump files (src/dev/devJump.js).
  // eslint-disable-next-line react-hooks/rules-of-hooks
  if (__DEV__) require('../dev/devJump').useJumpFile(navigation, 'CoachMainTabs', ['STUDENTS', 'DASHBOARD', 'CLASS']);
  const [activeRoute, setActiveRoute] = useState('DASHBOARD');
  const top = useDomeTop();
  // Dome: one dark ground under the top bar and every tab (drawn once, so the
  // lights run on unbroken behind the bar); the tabs are transparent over it.
  return (
    <CoachTabViewProvider>
      <CoachTabsFrame activeRoute={activeRoute} setActiveRoute={setActiveRoute} top={top} />
    </CoachTabViewProvider>
  );
}

function CoachTabsFrame({ activeRoute, setActiveRoute, top }) {
  const { classesView } = useCoachTabView();
  const fullPage = activeRoute === 'CLASS' && classesView !== 'list';
  return (
    <View style={{ flex: 1, backgroundColor: Dome.bg }}>
      <DomeBackground />
      <View style={{ paddingTop: top }}>
        {/* Lessons' Calendar and Notes views are full pages with their own back
            pill: no top bar, no tab bar (DX-Coach-Calendar, DX-Coach-Notes). */}
        {fullPage ? null : (
          <CoachTabHeader mode={activeRoute === 'CLASS' ? 'classes' : 'group'} links={activeRoute === 'STUDENTS'} clip={activeRoute === 'DASHBOARD'} />
        )}
      </View>
      <View style={{ flex: 1 }}>
        <Tab.Navigator
          initialRouteName="DASHBOARD"
          // Android back from a tab returns to Home (the first tab is Students).
          backBehavior="initialRoute"
          // The floating glass pill (Students · Home · Lessons); each tab leaves
          // useDomeTabBarSpace() free at its foot.
          // Hidden, not unmounted, on a full page: the assistant keeps its conversation.
          tabBar={(props) => <DomeTabBar {...props} hidden={fullPage} />}
          screenListeners={{
            state: (e) => {
              const r = e.data?.state?.routes?.[e.data.state.index];
              if (r?.name) setActiveRoute(r.name);
            },
          }}
          screenOptions={{
            headerShown: false,
            sceneStyle: { backgroundColor: 'transparent' },
            tabBarStyle: { backgroundColor: 'transparent', borderTopWidth: 0, elevation: 0 },
          }}
        >
          <Tab.Screen name="STUDENTS" component={CoachHomeScreen} />
          <Tab.Screen name="DASHBOARD" component={DashboardScreen} options={{ tabBarLabel: 'HOME' }} />
          <Tab.Screen name="CLASS" component={CoachClassesScreen} options={{ tabBarLabel: 'LESSONS' }} />
        </Tab.Navigator>
      </View>
    </View>
  );
}

/** Coach-only side effects: orphan Live Activity recovery, upload worker. */
function useCoachStartupEffects(navigationRef) {
  useEffect(() => {
    let cancelled = false;
    let appStateSub = null;
    (async () => {
      // hydrateAllFromCold is a singleton promise — awaiting here is free
      // if App.js already kicked it off, but ensures the recording queue
      // is populated before we poke the upload worker.
      await hydrateAllFromCold();
      if (cancelled) return;
      pokeUploadWorker();
      appStateSub = AppState.addEventListener('change', (state) => {
        if (state === 'active') pokeUploadWorker();
      });

      if (cancelled) return;
      try {
        const ids = await laGetActiveCoachRecordings();
        if (cancelled || ids.length === 0) return;

        try { await Notifications.cancelAllScheduledNotificationsAsync(); } catch {}
        try { await Notifications.setBadgeCountAsync(0); } catch {}

        const persisted = getActiveCoachClass();
        await laEndAllCoachRecordings();

        if (persisted) {
          Alert.alert(
            'Recording interrupted',
            'Keep the app open to continue recording the lesson. Tap Continue to pick up where you left off.',
            [
              {
                text: 'Continue',
                style: 'default',
                onPress: () => {
                  patchActiveCoachClass({ pendingResume: true });
                  if (navigationRef?.isReady?.()) {
                    try { navigationRef.navigate('StartClass'); } catch {}
                  }
                },
              },
            ],
          );
        } else {
          Alert.alert(
            'Recording interrupted',
            'Your previous recording was interrupted. The lesson was not saved. Please start a new one.',
            [{ text: 'OK', style: 'default' }],
          );
        }
      } catch {}
    })();
    return () => {
      cancelled = true;
      try { appStateSub?.remove?.(); } catch {}
    };
  }, [navigationRef]);
}

export default function CoachAppNavigator({ navigationRef }) {
  useCoachStartupEffects(navigationRef);
  // LA367 Bluetooth mic: keep finished lessons moving (upload → delete from mic),
  // also after a relaunch and on every return to the foreground.
  useEffect(() => {
    initLa367();
    initClipSyncActivity();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') processLa367Jobs(); });
    return () => sub.remove();
  }, []);
  return (
    <CoachDataProvider>
      <DjiSyncProvider navigationRef={navigationRef}>
      {/* The Dome redesign is dark: light status bar over it. */}
      <StatusBar style="light" />
      <CoachStack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: Dome.bg } }}>
        <CoachStack.Screen name="CoachMainTabs" component={CoachMainTabs} />
        <CoachStack.Screen
          name="StudentDetail"
          getComponent={() => require('../screens/coach/StudentDetailScreen').default}
          options={{ animation: 'slide_from_right' }}
        />
        <CoachStack.Screen
          name="CoupleDetail"
          getComponent={() => require('../screens/coach/CoupleDetailScreen').default}
          options={{ animation: 'slide_from_right' }}
        />
        <CoachStack.Screen
          name="Notifications"
          getComponent={() => require('../screens/NotificationsScreen').default}
          options={{ animation: 'slide_from_right' }}
        />
        <CoachStack.Screen
          name="StartClass"
          getComponent={() => require('../screens/coach/StartClassScreen').default}
          options={{ animation: 'slide_from_bottom' }}
        />
        <CoachStack.Screen
          name="ActionNeeded"
          getComponent={() => require('../screens/coach/ActionNeededScreen').default}
          options={{ animation: 'slide_from_right' }}
        />
        <CoachStack.Screen
          name="CoachSettings"
          getComponent={() => require('../screens/coach/CoachSettingsScreen').default}
          options={{ animation: 'slide_from_right' }}
        />
        <CoachStack.Screen
          name="La367Pair"
          getComponent={() => require('../screens/coach/clipSetup/ClipSetupScreen').default}
          options={{ animation: 'slide_from_bottom', contentStyle: { backgroundColor: '#05070b' } }}
        />
        <CoachStack.Screen
          name="La367"
          getComponent={() => require('../screens/coach/La367Screen').default}
          options={{ animation: 'slide_from_right' }}
        />
        <CoachStack.Screen
          name="NotificationSettings"
          getComponent={() => require('../screens/NotificationSettingsScreen').default}
          options={{ animation: 'slide_from_right' }}
        />
        <CoachStack.Screen
          name="CoachNoteDetail"
          getComponent={() => require('../screens/coach/CoachNoteDetailScreen').default}
          options={{ animation: 'slide_from_right' }}
        />
        {/* Competitions (design with demonstration data; nothing links here until the data is wired). */}
        <CoachStack.Screen name="CoachStudentCompetitions" getComponent={() => require('../screens/competitions/coach/CoachCompetitionScreens').CoachStudentCompetitionsScreen} />
        <CoachStack.Screen name="CoachCompetitions" getComponent={() => require('../screens/competitions/coach/CoachCompetitionScreens').CoachCompetitionsScreen} />
        <CoachStack.Screen name="CoachCompetitionPlan" getComponent={() => require('../screens/competitions/coach/CoachPlanScreens').CoachPlanScreen} />
        <CoachStack.Screen name="CoachCompetitionPlans" getComponent={() => require('../screens/competitions/coach/CoachPlanScreens').CoachPlansScreen} />
        <CoachStack.Screen name="CoachCompetitionAdd" getComponent={() => require('../screens/competitions/AddCompetitionScreen').default} initialParams={{ forStudent: true }} />
        <CoachStack.Screen name="CoachCompetitionProgress" getComponent={() => require('../screens/competitions/ProgressScreens').CoachProgressScreen} />
        <CoachStack.Screen name="CoachLessonIdeas" getComponent={() => require('../screens/competitions/ProgressScreens').LessonIdeasScreen} />
        <CoachStack.Screen name="CoachCompetitionDebrief" getComponent={() => require('../screens/competitions/MarksScreen').default} initialParams={{ coach: true }} />
        <CoachStack.Screen name="Videos" getComponent={() => require('../screens/VideosScreen').default} options={{ animation: 'slide_from_right' }} />
        <CoachStack.Screen
          name="CoachClassDetail"
          getComponent={() => require('../screens/coach/CoachClassDetailScreen').default}
          options={{ animation: 'slide_from_right' }}
        />
      </CoachStack.Navigator>
      <MicSyncFlowModal />
      <SyncReminderModal />
      </DjiSyncProvider>
    </CoachDataProvider>
  );
}
