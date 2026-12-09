// Auth-only navigator. Onboarding is the first thing a logged-out person sees
// — it opens on its own welcome screen — so it is the eager import; Welcome
// (the previous entry) and the account screens parse lazily.

import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import OnboardingScreen from '../screens/OnboardingScreen';

const AuthStack = createNativeStackNavigator();

// Onboarding is always the bottom of this stack, so it carries the dev-only
// design-review jump files (src/dev/devJump.js) for every auth screen.
function OnboardingEntry(props) {
  // eslint-disable-next-line react-hooks/rules-of-hooks
  if (__DEV__) require('../dev/devJump').useJumpFile(props.navigation, null, []);
  return <OnboardingScreen {...props} />;
}

export default function AuthNavigator() {
  return (
    <>
    {/* The Dome redesign is dark: light status bar over it. */}
    <StatusBar style="light" />
    <AuthStack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#05070b' } }}>
      <AuthStack.Screen name="Onboarding" component={OnboardingEntry} />
      {__DEV__ ? <AuthStack.Screen name="DevDoneFlow" getComponent={() => require('../dev/DevDoneFlow').default} /> : null}
      {__DEV__ ? <AuthStack.Screen name="DevPieces" getComponent={() => require('../dev/DevPieces').default} /> : null}
      {__DEV__ ? <AuthStack.Screen name="DevCouple" getComponent={() => require('../dev/DevCouple').default} /> : null}
      <AuthStack.Screen
        name="Login"
        getComponent={() => require('../screens/LoginScreen').default}
      />
      {/* A child signing in on their own phone with a code from their parent */}
      <AuthStack.Screen
        name="PairChild"
        getComponent={() => require('../screens/PairChildScreen').default}
      />
      {/* kept registered: the form-first flow this replaced, and its welcome */}
      <AuthStack.Screen
        name="Welcome"
        getComponent={() => require('../screens/WelcomeScreen').default}
      />
      <AuthStack.Screen
        name="Register"
        getComponent={() => require('../screens/RegisterScreen').default}
      />
    </AuthStack.Navigator>
    </>
  );
}
