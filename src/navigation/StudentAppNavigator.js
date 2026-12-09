// Student navigator extracted from App.js so the coach + trainer modules
// stay off the cold-start critical path for student users.

import React, { useEffect } from 'react';
import { View, Linking } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import HomeScreen from '../screens/HomeScreen';
import LogScreen from '../screens/LogScreen';
import StatsScreen from '../screens/StatsScreen';
import DomeTabBar from '../components/dome/DomeTabBar';
import { Dome } from '../theme/dome';
import { ProfileProvider } from '../context/ProfileContext';
import { useAgeLock } from '../components/AgeCheckGate';
import useInviteClaim from '../screens/invite/useInviteClaim';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

const TAB_ROUTES = ['PROFILE', 'TRAIN', 'LOG'];

// Dev builds only: inbetween://dev/<Route>?p=<json params> opens any student
// screen, so a screen can be checked against its design without tapping there.
function useDevJump(navigation) {
  useEffect(() => {
    if (!__DEV__) return undefined;
    const go = (url) => {
      const m = /^inbetween:\/\/dev\/([A-Za-z]+)(?:\?p=(.*))?$/.exec(url || '');
      if (!m) return;
      let params;
      try { params = m[2] ? JSON.parse(decodeURIComponent(m[2])) : undefined; } catch { params = undefined; }
      if (TAB_ROUTES.includes(m[1])) navigation.navigate('MainTabs', { screen: m[1], params });
      else navigation.navigate(m[1], params);
    };
    Linking.getInitialURL().then(go).catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => go(url));
    return () => sub.remove();
  }, [navigation]);

  // Review simulators: src/dev/jump-<n>.json (see src/dev/devJump.js).
  const jump = __DEV__ ? require('../dev/devJump').currentJump() : null;
  const key = jump ? JSON.stringify(jump) : '';
  useEffect(() => {
    if (!jump?.route) return;
    if (TAB_ROUTES.includes(jump.route)) navigation.navigate('MainTabs', { screen: jump.route, params: jump.params || undefined });
    else navigation.navigate(jump.route, jump.params || undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

function MainTabs({ navigation }) {
  useDevJump(navigation);
  // A partner's invite code waiting on this phone is claimed once, here
  // (off while guestPartner.GUEST_LIVE is false).
  useInviteClaim(navigation);
  return (
    <View style={{ flex: 1, backgroundColor: Dome.bg }}>
      <Tab.Navigator
        initialRouteName="TRAIN"
        // Android back from Stats or Lessons returns to Train (not the first tab).
        backBehavior="initialRoute"
        tabBar={(props) => <DomeTabBar {...props} />}
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: Dome.bg },
          tabBarStyle: { backgroundColor: 'transparent', borderTopWidth: 0, elevation: 0 },
        }}
      >
        {/* Routes keep their names (deep links, navigate calls); the tabs read Stats and Lessons. */}
        <Tab.Screen name="PROFILE" component={StatsScreen} options={{ tabBarLabel: 'STATS' }} />
        <Tab.Screen name="TRAIN" component={HomeScreen} />
        <Tab.Screen name="LOG" component={LogScreen} options={{ tabBarLabel: 'LESSONS' }} />
      </Tab.Navigator>
    </View>
  );
}

export default function StudentAppNavigator() {
  // A coach said this student is under 18 and no parent has approved: the app
  // stays closed behind the lock screen until the account is sorted.
  const ageLocked = useAgeLock();
  if (ageLocked) {
    const AgeCheckScreen = require('../screens/AgeCheckScreen').default;
    return <AgeCheckScreen />;
  }
  return (
    <ProfileProvider>
      {/* The Dome redesign is dark: light status bar over it. */}
      <StatusBar style="light" />
      <Stack.Navigator screenOptions={{ headerShown: false, detachInactiveScreens: false, contentStyle: { backgroundColor: Dome.bg } }}>
        <Stack.Screen name="MainTabs" component={MainTabs} />
        <Stack.Screen
          name="StatsDetail"
          getComponent={() => require('../screens/StatsDetailScreen').default}
          options={{ animation: 'slide_from_right' }}
        />
        <Stack.Screen
          name="ClassDetail"
          getComponent={() => require('../screens/ClassDetailScreen').default}
          options={{ animation: 'slide_from_right' }}
        />
        <Stack.Screen
          name="NoteDetail"
          getComponent={() => require('../screens/NoteDetailScreen').default}
          options={{ animation: 'slide_from_right' }}
        />
        <Stack.Screen
          name="FocusSession"
          getComponent={() => require('../screens/FocusSessionScreen').default}
          options={{ animation: 'slide_from_right' }}
        />
        <Stack.Screen
          name="Notifications"
          getComponent={() => require('../screens/NotificationsScreen').default}
          options={{ animation: 'slide_from_right' }}
        />
        <Stack.Screen
          name="NotificationSettings"
          getComponent={() => require('../screens/NotificationSettingsScreen').default}
          options={{ animation: 'slide_from_right' }}
        />
        <Stack.Screen
          name="ChildQuestions"
          getComponent={() => require('../screens/ChildQuestionsScreen').default}
          options={{ animation: 'slide_from_right' }}
        />
        <Stack.Screen
          name="QuestionAnswer"
          getComponent={() => require('../screens/ChildQuestionsScreen').QuestionAnswerScreen}
          options={{ animation: 'slide_from_right' }}
        />
        <Stack.Screen
          name="AskCoach"
          getComponent={() => require('../screens/AskCoachScreen').default}
          options={{ animation: 'slide_from_bottom' }}
        />
        {__DEV__ ? (
          <Stack.Screen name="DevGallery" getComponent={() => require('../dev/DevGallery').default} />
        ) : null}
        <Stack.Screen
          name="MergeDecision"
          getComponent={() => require('../screens/MergeDecisionScreen').default}
          options={{ animation: 'slide_from_right' }}
        />
        <Stack.Screen
          name="AllFocusPoints"
          getComponent={() => require('../screens/AllFocusPointsScreen').default}
          options={{ animation: 'slide_from_right' }}
        />
        <Stack.Screen
          name="InviteLinked"
          getComponent={() => require('../screens/invite/InviteLinkedScreen').default}
          options={{ animation: 'fade', presentation: 'fullScreenModal', contentStyle: { backgroundColor: '#06060c' } }}
        />
        <Stack.Screen
          name="AttendanceConfirm"
          getComponent={() => require('../screens/AttendanceConfirmScreen').default}
          options={{ animation: 'slide_from_bottom', presentation: 'fullScreenModal' }}
        />
      </Stack.Navigator>
    </ProfileProvider>
  );
}
