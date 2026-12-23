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
      {/* The Focus points tab (design page 13): params.show = 'r1-01' … 'r5-05'. */}
      {__DEV__ ? <AuthStack.Screen name="DevFocusTab" getComponent={() => require('../dev/DevFocusTab').default} /> : null}
      {/* Competition screens (lot 1, design only), reachable from the DevCouple 'comp' previews. */}
      {__DEV__ ? <AuthStack.Screen name="Competitions" getComponent={() => require('../screens/competitions/CompetitionsScreen').default} /> : null}
      {__DEV__ ? <AuthStack.Screen name="CompetitionDetail" getComponent={() => require('../screens/competitions/CompetitionDetailScreen').default} /> : null}
      {__DEV__ ? <AuthStack.Screen name="CompetitionAdd" getComponent={() => require('../screens/competitions/AddCompetitionScreen').default} options={{ animation: 'slide_from_bottom' }} /> : null}
      {__DEV__ ? <AuthStack.Screen name="CompetitionConfirm" getComponent={() => require('../screens/competitions/ConfirmCompetitionScreen').default} /> : null}
      {__DEV__ ? <AuthStack.Screen name="CompetitionDebriefHub" getComponent={() => require('../screens/competitions/DebriefHubScreen').default} /> : null}
      {__DEV__ ? <AuthStack.Screen name="CompetitionDebrief" getComponent={() => require('../screens/competitions/DebriefScreen').default} /> : null}
      {__DEV__ ? <AuthStack.Screen name="CompetitionDebriefDone" getComponent={() => require('../screens/competitions/DebriefDoneScreen').default} /> : null}
      {__DEV__ ? <AuthStack.Screen name="CompetitionMarksAdd" getComponent={() => require('../screens/competitions/MarksFlowScreens').MarksAddScreen} /> : null}
      {__DEV__ ? <AuthStack.Screen name="CompetitionMarksLoading" getComponent={() => require('../screens/competitions/MarksFlowScreens').MarksLoadingScreen} /> : null}
      {__DEV__ ? <AuthStack.Screen name="CompetitionMarksMatch" getComponent={() => require('../screens/competitions/MarksFlowScreens').MarksMatchScreen} /> : null}
      {__DEV__ ? <AuthStack.Screen name="CompetitionMarksPick" getComponent={() => require('../screens/competitions/MarksFlowScreens').MarksPickScreen} /> : null}
      {__DEV__ ? <AuthStack.Screen name="CoachStudentCompetitions" getComponent={() => require('../screens/competitions/coach/CoachCompetitionScreens').CoachStudentCompetitionsScreen} /> : null}
      {__DEV__ ? <AuthStack.Screen name="CoachCompetitions" getComponent={() => require('../screens/competitions/coach/CoachCompetitionScreens').CoachCompetitionsScreen} /> : null}
      {__DEV__ ? <AuthStack.Screen name="CoachCompetitionPlan" getComponent={() => require('../screens/competitions/coach/CoachPlanScreens').CoachPlanScreen} /> : null}
      {__DEV__ ? <AuthStack.Screen name="CoachCompetitionPlans" getComponent={() => require('../screens/competitions/coach/CoachPlanScreens').CoachPlansScreen} /> : null}
      {__DEV__ ? <AuthStack.Screen name="CoachCompetitionAdd" getComponent={() => require('../screens/competitions/AddCompetitionScreen').default} initialParams={{ forStudent: true }} /> : null}
      {__DEV__ ? <AuthStack.Screen name="CoachCompetitionDebrief" getComponent={() => require('../screens/competitions/MarksScreen').default} initialParams={{ coach: true }} /> : null}
      {__DEV__ ? <AuthStack.Screen name="CompetitionProgress" getComponent={() => require('../screens/competitions/ProgressScreens').StudentProgressScreen} /> : null}
      {__DEV__ ? <AuthStack.Screen name="CoachCompetitionProgress" getComponent={() => require('../screens/competitions/ProgressScreens').CoachProgressScreen} /> : null}
      {__DEV__ ? <AuthStack.Screen name="CoachLessonIdeas" getComponent={() => require('../screens/competitions/ProgressScreens').LessonIdeasScreen} /> : null}
      {__DEV__ ? <AuthStack.Screen name="ParentCompetitions" getComponent={() => require('../screens/competitions/ParentCompetitionsScreen').default} /> : null}
      {__DEV__ ? <AuthStack.Screen name="CompetitionMarks" getComponent={() => require('../screens/competitions/MarksScreen').default} /> : null}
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
