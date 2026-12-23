// DEV ONLY — the competition screens, lot 1 (canvas "Competitions", CP-S-*),
// for review screenshots on a logged-out simulator. DevCouple group 'comp',
// param `show`:
//   home-far · home-prep · home-pending · home-plan   Train with the countdown card (CP-S-Home-*)
//   add · add-category                                 Add a competition, the category sheet
//   detail · detail-solo · delete                      A competition, the delete confirmation
//   notifications · confirm                            Coach added it: the notification, confirming
//   list · list-empty · calendar                       All competitions, none yet, the calendar
//   debrief-hub · debrief · debrief-bad · debrief-minor · debrief-done      After: the debrief
//   marks-add · marks-loading · marks-match · marks-pick · marks · marks-recall   After: the marks
//   coach-student · coach-comps · coach-prep · coach-todo · coach-plan · coach-plans · coach-deleted
//   coach-add · coach-debrief · coach-list · coach-list-empty · coach-calendar            Coach
//   progress · progress-trends · coach-progress · coach-progress-trends · coach-ideas · home-idea · stats-widget   Progress
//   parent                                                                               Parent
// The real screens, fed the demonstration data: nothing is fetched or written.
import React from 'react';
import { View, ScrollView } from 'react-native';
import { DomeScreen, DomeBackground } from '../components/dome';
import CountdownCard from '../components/competitions/CountdownCard';
import { CpCard, CategoryRow, Divider } from '../components/competitions/parts';
import HomeScreen from '../screens/HomeScreen';
import LogScreen from '../screens/LogScreen';
import NotificationsScreen from '../screens/NotificationsScreen';
import CompetitionsScreen from '../screens/competitions/CompetitionsScreen';
import CompetitionDetailScreen from '../screens/competitions/CompetitionDetailScreen';
import AddCompetitionScreen from '../screens/competitions/AddCompetitionScreen';
import ConfirmCompetitionScreen from '../screens/competitions/ConfirmCompetitionScreen';
import DebriefHubScreen from '../screens/competitions/DebriefHubScreen';
import DebriefScreen from '../screens/competitions/DebriefScreen';
import DebriefDoneScreen from '../screens/competitions/DebriefDoneScreen';
import { MarksAddScreen, MarksLoadingScreen, MarksMatchScreen, MarksPickScreen } from '../screens/competitions/MarksFlowScreens';
import MarksScreen from '../screens/competitions/MarksScreen';
import { Text, StyleSheet } from 'react-native'; // eslint-disable-line import/no-duplicates
import { Initials } from '../components/dome';
import { CpHeader, CpSection, IconLine } from '../components/competitions/parts';
import { ArrowUpRightIcon } from '../components/competitions/icons';
import { NextCompetitionCard, PlanTodoCard, DeletedNoticeCard } from '../components/competitions/coach';
import { CoachPlanScreen, CoachPlansScreen } from '../screens/competitions/coach/CoachPlanScreens';
import { CoachStudentCompetitionsScreen, CoachCompetitionsScreen } from '../screens/competitions/coach/CoachCompetitionScreens';
import CoachClassesScreen from '../screens/coach/CoachClassesScreen';
import { CoachTabViewProvider } from '../context/CoachTabView';
import { CoachDataPreviewProvider } from '../context/CoachDataContext';
import { DetailFrame, DetailTop, ReadyArc, SectionTitle, FocusCard, Timeline } from '../screens/coach/StudentDetailScreen';
import { DEMO_COACH_STUDENT, DEMO_PLAN_TODO, DEMO_DELETED, DEMO_COACH_CALENDAR, DEMO_IDEAS } from '../components/competitions/demo';
import { StudentProgressScreen, CoachProgressScreen, LessonIdeasScreen } from '../screens/competitions/ProgressScreens';
import ProfileDashboard from '../components/ProfileDashboard';
import ParentCompetitionsScreen from '../screens/competitions/ParentCompetitionsScreen';
import { DEMO_STATS_DASHBOARD, DEMO_STATS_SUMMARY } from '../components/competitions/demo';
import { Dome } from '../theme/dome';
import { Fonts } from '../theme';
import { DEMO_HOME_CARD, DEMO_PLAN, DEMO_NOTIFICATIONS, DEMO_CALENDAR } from '../components/competitions/demo';

const HOUR = 3600000;

const HOME = {
  user: { id: 'dev-me', name: 'Alexandra', dance_style: 'Latin', solo_practice_frequency: '3_4_per_week' },
  category: 'Latin',
  showFilter: true,
  slots: [
    { id: 'dev-fp-1', name: 'Stay Left', subtitle: 'Remain on your partner\'s left side throughout the pivot, never step in front of him.', train_target: 2 },
    { id: 'dev-fp-2', name: 'Rib Cage Travel', subtitle: 'Take the rib cage across before the weight, then let the hips follow.', train_target: 2 },
    { id: 'dev-fp-3', name: 'Knee Bounce', subtitle: 'Keep the bounce soft and even through the knees on every count.', train_target: 3 },
  ],
  readiness: {
    percent: 71,
    focuses: [
      { focusPointId: 'dev-fp-1', done: 0, target: 2 },
      { focusPointId: 'dev-fp-2', done: 2, target: 2 },
      { focusPointId: 'dev-fp-3', done: 3, target: 3 },
    ],
  },
  lessons: { solo: { id: 'dev-lesson', created_at: new Date(Date.now() - 2 * 24 * HOUR).toISOString(), lesson_type: 'private', teacher_name: 'Marius Iepure', corrections: 3 }, couple: null },
  weekActivity: { 1: { sessions: [{}] }, 2: { sessions: [{}] } },
  coachLink: { id: 'dev-coach', name: 'Marius Iepure' },
};

// An accepted UK Open plan: its points replace new focus points until after
// the last category.
const HOME_PLAN = {
  ...HOME,
  slots: [
    { id: 'dev-pp-1', name: 'Hip action in rumba walks', subtitle: 'Settle the hip after the weight arrives, on every walk.', train_target: 2 },
    { id: 'dev-pp-2', name: 'Spot the turn in the spiral', subtitle: 'Reach the spot before the body turns, then follow it round.', train_target: 2 },
    { id: 'dev-pp-3', name: 'Rib Cage Travel', subtitle: 'Take the rib cage across before the weight, then let the hips follow.', train_target: 2 },
  ],
  readiness: {
    percent: 25,
    focuses: [
      { focusPointId: 'dev-pp-1', done: 0, target: 2 },
      { focusPointId: 'dev-pp-2', done: 1, target: 2 },
      { focusPointId: 'dev-pp-3', done: 2, target: 2 },
    ],
  },
  competitionPlan: DEMO_PLAN,
};

function notifications() {
  const now = Date.now();
  const yesterday = new Date(now - 24 * HOUR);
  yesterday.setHours(17, 0, 0, 0);
  const at = { n1: now - 2 * HOUR, n2: now - 5 * HOUR, n3: now - 6 * HOUR, n4: yesterday.getTime(), n5: yesterday.getTime() - HOUR };
  const TYPE = {
    coach_added: 'competition_added_by_coach',
    marks_saved: 'competition_marks_saved',
    debrief: 'competition_debrief_due',
    partner_added: 'competition_added_by_partner',
    plan_set: 'competition_plan_set',
  };
  return DEMO_NOTIFICATIONS.map((n) => ({
    id: n.id,
    type: TYPE[n.kind],
    title: n.title,
    body: null,
    read: !n.unread,
    created_at: new Date(at[n.id]).toISOString(),
    data: { competition_id: n.competitionId, from_name: n.initials ? 'Marius Iepure' : undefined },
  }));
}

const oct = (d) => new Date(2026, 9, d, 18).toISOString();
const fps = (n) => Array.from({ length: n }, (_, i) => ({ id: `fp${i}`, status: 'active', is_deleted: false, is_other: false }));
const CALENDAR = {
  view: 'calendar',
  month: '2026-10-15T12:00:00',
  dancer: { id: 'dev-me', name: 'Alexandra', dance_style: 'Latin' },
  inputs: [
    { id: 'c1', created_at: oct(24), title: 'Samba bounce and voltas', lesson_type: 'private', status: 'scored', focus_points: fps(4) },
    { id: 'c2', created_at: oct(23), title: 'Rumba walks: settle into the standing leg', lesson_type: 'private', status: 'scored', focus_points: fps(6) },
    { id: 'c3', created_at: oct(16), title: 'Cha-cha timing on the chassé', lesson_type: 'private', status: 'scored', focus_points: fps(5) },
    { id: 'c4', created_at: oct(8), title: 'Jive kicks and flicks', lesson_type: 'group', status: 'scored', focus_points: fps(3) },
  ],
  minutesById: { c1: 60, c2: 60, c3: 45, c4: 60 },
  notes: [],
  competitions: DEMO_CALENDAR.competitions,
};

// The new pieces under stress: every countdown state, a long competition name,
// a long category and partner name (for the 320pt and large-text checks).
function StressGallery() {
  const long = 'Northern Counties Amateur Dancesport Championships';
  return (
    <DomeScreen>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        {['far', 'prep', 'pending', 'plan'].map((k) => (
          <CountdownCard key={k} card={DEMO_HOME_CARD[k]} />
        ))}
        <CountdownCard card={{ ...DEMO_HOME_CARD.prep, name: long, sub: 'Preparation week · Saturday 30 January' }} />
        <CountdownCard card={{ ...DEMO_HOME_CARD.pending, name: long, sub: 'From Marius · not confirmed' }} />
        <View style={{ height: 14 }} />
        <CpCard>
          <CategoryRow category={{ name: 'Amateur Rising Star Latin · Under 21 · Second round qualifier', dayLabel: 'Thursday 21 January · day 3', dancing: 'couple' }} partner="Maximilian-Alexander" />
          <Divider />
          <CategoryRow category={{ name: 'Solo Latin · Under 21', dayLabel: 'Sat 30 Jan', dancing: 'solo' }} partner="Theo" />
        </CpCard>
      </ScrollView>
    </DomeScreen>
  );
}

// ─── Coach (lot 3) ────────────────────────────────────────────────────────────
const noop = () => {};

// The student's page, built from its own pieces with the competition card
// where it goes: after the focus points (CP-C-Student).
function CoachStudent({ navigation }) {
  const rows = [
    { id: 'a', name: 'Stay Left', done: 0, target: 2, progress: '0 of 2' },
    { id: 'b', name: 'Rib Cage Travel', done: 2, target: 2, progress: '2 of 2' },
    { id: 'c', name: 'Knee Bounce', done: 3, target: 3, progress: '3 of 3' },
  ];
  return (
    <DetailFrame top={<DetailTop onBack={noop} title={DEMO_COACH_STUDENT.name} sub={DEMO_COACH_STUDENT.sub} initials={DEMO_COACH_STUDENT.initials} />}>
      <ReadyArc percent={71} />
      <SectionTitle title="Focus points" right="from last private" />
      <FocusCard rows={rows} onPress={noop} />
      <NextCompetitionCard next={DEMO_COACH_STUDENT.next} onPress={() => navigation?.navigate?.('CoachStudentCompetitions')} />
      <SectionTitle title="Practice" right="3 sessions · 20 min" />
      <Timeline items={[
        { key: 1, label: 'Sun 10 Jan', title: 'Rib Cage Travel', detail: '7 min' },
        { key: 2, label: 'Sat 9 Jan', title: 'Knee Bounce', detail: '6 min' },
      ]} />
    </DetailFrame>
  );
}

// Action needed with a competition waiting (CP-C-Todo) or a deletion to know
// about (CP-C-Deleted). A composition of the new cards under the screen's
// figures; the live screen places the same cards above its lessons.
function CoachTodo({ deleted, navigation }) {
  return (
    <DomeScreen>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <CpHeader title="Action needed" onBack={noop} />
        <View style={td.figs}>
          <View style={td.fig}><Text style={td.n}>{deleted ? 0 : 1}</Text><Text style={td.l}>plan to answer</Text></View>
          <View style={td.rule} />
          <View style={td.fig}><Text style={td.n}>5</Text><Text style={td.l}>focus points to validate</Text></View>
        </View>
        {deleted ? (
          <>
            <CpSection title="Good to know" right={1} />
            <DeletedNoticeCard notice={DEMO_DELETED} onDismiss={noop} />
          </>
        ) : (
          <>
            <CpSection title="Competitions" right={1} />
            <PlanTodoCard todo={DEMO_PLAN_TODO} onOpen={() => navigation?.navigate?.('CoachCompetitionPlan')} />
          </>
        )}
        <CpSection title="Lessons" right="5 to validate" />
        <View style={td.lessonWrap}>
          <View style={td.lesson}>
            <Initials initials="NT" size={40} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={td.who}>Nina & Tom</Text>
              <Text style={td.meta}>Mon 7 Dec · couple · 5 focus points</Text>
            </View>
            <View style={td.go}><ArrowUpRightIcon /></View>
          </View>
        </View>
      </ScrollView>
    </DomeScreen>
  );
}

const dec = (d, h, min = 0) => new Date(2026, 11, d, h, min).toISOString();
const COACH_CAL = {
  view: 'cal',
  month: { y: 2026, m: 11 },
  day: 7,
  competitions: DEMO_COACH_CALENDAR.competitions,
  classes: [
    { id: 'k1', created_at: dec(7, 19), lesson_type: 'group', title: 'Ballroom · Beginner', durationMin: 60, students: Array.from({ length: 12 }, (_, i) => ({ id: `g${i}`, name: `Student ${i}` })) },
    { id: 'k2', created_at: dec(7, 14, 30), lesson_type: 'couple', durationMin: 60, students: [{ id: 's1', name: 'Sofia Rossi' }, { id: 's2', name: 'Daniel Park' }] },
    { id: 'k3', created_at: dec(7, 10), lesson_type: 'private', durationMin: 45, students: [{ id: 's3', name: 'Chloé Fontaine' }] },
    ...[1, 3, 3, 4, 8, 10, 10, 11, 14, 15, 15, 17, 17, 18].map((d, i) => ({ id: `x${i}`, created_at: dec(d, 18), lesson_type: 'private', durationMin: 45, students: [{ id: 's3', name: 'Chloé Fontaine' }] })),
  ],
};
function CoachCalendar({ navigation }) {
  return (
    <CoachDataPreviewProvider value={{ notes: [], students: [], refresh: async () => {} }}>
      <CoachTabViewProvider>
        <View style={{ flex: 1, backgroundColor: Dome.bg, paddingTop: 58 }}>
          <DomeBackground />
          <CoachClassesScreen navigation={navigation} preview={COACH_CAL} />
        </View>
      </CoachTabViewProvider>
    </CoachDataPreviewProvider>
  );
}

const td = StyleSheet.create({
  figs: { flexDirection: 'row', alignItems: 'stretch', marginTop: 20, marginHorizontal: Dome.textSide, paddingVertical: 14, borderTopWidth: 1, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.13)' },
  fig: { flex: 1, alignItems: 'center' },
  rule: { width: 1, backgroundColor: 'rgba(255,255,255,0.13)' },
  n: { fontFamily: Fonts.medium, fontSize: 26, color: Dome.fg1 },
  l: { fontFamily: Fonts.regular, fontSize: 14, color: Dome.fg2, textAlign: 'center' },
  lessonWrap: { marginHorizontal: Dome.side, borderRadius: Dome.radiusCard, borderWidth: 1, borderColor: Dome.border, backgroundColor: Dome.cardMid },
  lesson: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18 },
  who: { fontFamily: Fonts.medium, fontSize: 17, color: Dome.fg1 },
  meta: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2, marginTop: 2 },
  go: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
});

export default function DevCompetitions({ navigation, route }) {
  const show = route?.params?.show || 'home-far';
  // `narrow`: the screen drawn 320pt wide, the smallest phone the app supports.
  const screen = <Screen show={show} navigation={navigation} />;
  if (!route?.params?.narrow) return screen;
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <View style={{ flex: 1, width: 320, alignSelf: 'center', overflow: 'hidden' }}>{screen}</View>
    </View>
  );
}

function Screen({ show, navigation }) {
  const nav = navigation;
  switch (show) {
    case 'stress':
      return <StressGallery />;
    case 'home-far':
    case 'home-prep':
    case 'home-pending':
      return <HomeScreen key={show} navigation={nav} preview={{ ...HOME, competitionCard: DEMO_HOME_CARD[show.slice(5)] }} />;
    case 'home-plan':
      return <HomeScreen key={show} navigation={nav} preview={{ ...HOME_PLAN, competitionCard: DEMO_HOME_CARD.plan }} />;
    case 'add':
      return <AddCompetitionScreen key={show} navigation={nav} route={{ params: {} }} />;
    case 'add-category':
      return <AddCompetitionScreen key={show} navigation={nav} route={{ params: { category: true } }} />;
    case 'detail':
      return <CompetitionDetailScreen key={show} navigation={nav} route={{ params: { id: 'uk-open' } }} />;
    case 'detail-solo':
      return <CompetitionDetailScreen key={show} navigation={nav} route={{ params: { id: 'northern-star' } }} />;
    case 'delete':
      return <CompetitionDetailScreen key={show} navigation={nav} route={{ params: { id: 'uk-open', askDelete: true } }} />;
    case 'notifications':
      return <NotificationsScreen key={show} navigation={nav} route={{ params: { preview: { notifications: notifications() } } }} />;
    case 'confirm':
      return <ConfirmCompetitionScreen key={show} navigation={nav} route={{ params: { id: 'uk-open' } }} />;
    case 'list':
      return <CompetitionsScreen key={show} navigation={nav} route={{ params: {} }} />;
    case 'list-empty':
      return <CompetitionsScreen key={show} navigation={nav} route={{ params: { empty: true } }} />;
    case 'debrief-hub':
      return <DebriefHubScreen key={show} navigation={nav} />;
    case 'debrief':
      return <DebriefScreen key={show} navigation={nav} route={{ params: { index: 0 } }} />;
    case 'debrief-bad':
      return <DebriefScreen key={show} navigation={nav} route={{ params: { index: 1 } }} />;
    case 'debrief-minor':
      return <DebriefScreen key={show} navigation={nav} route={{ params: { minor: true } }} />;
    case 'debrief-done':
      return <DebriefDoneScreen key={show} navigation={nav} />;
    case 'marks-add':
      return <MarksAddScreen key={show} navigation={nav} />;
    case 'marks-loading':
      return <MarksLoadingScreen key={show} navigation={nav} route={{ params: { hold: true } }} />;
    case 'marks-match':
      return <MarksMatchScreen key={show} navigation={nav} />;
    case 'marks-pick':
      return <MarksPickScreen key={show} navigation={nav} />;
    case 'marks':
      return <MarksScreen key={show} navigation={nav} route={{ params: { index: 0 } }} />;
    case 'marks-recall':
      return <MarksScreen key={show} navigation={nav} route={{ params: { index: 1 } }} />;
    case 'coach-student':
      return <CoachStudent key={show} navigation={nav} />;
    case 'coach-comps':
      return <CoachStudentCompetitionsScreen key={show} navigation={nav} route={{ params: {} }} />;
    case 'coach-prep':
      return <CoachStudentCompetitionsScreen key={show} navigation={nav} route={{ params: { prep: true } }} />;
    case 'coach-todo':
      return <CoachTodo key={show} navigation={nav} />;
    case 'coach-deleted':
      return <CoachTodo key={show} navigation={nav} deleted />;
    case 'coach-plan':
      return <CoachPlanScreen key={show} navigation={nav} />;
    case 'coach-plans':
      return <CoachPlansScreen key={show} navigation={nav} />;
    case 'coach-add':
      return <AddCompetitionScreen key={show} navigation={nav} route={{ params: { forStudent: true } }} />;
    case 'coach-debrief':
      return <MarksScreen key={show} navigation={nav} route={{ params: { index: 0, coach: true } }} />;
    case 'coach-list':
      return <CoachCompetitionsScreen key={show} navigation={nav} route={{ params: {} }} />;
    case 'coach-list-empty':
      return <CoachCompetitionsScreen key={show} navigation={nav} route={{ params: { empty: true } }} />;
    case 'coach-calendar':
      return <CoachCalendar key={show} navigation={nav} />;
    case 'progress':
      return <StudentProgressScreen key={show} navigation={nav} route={{ params: {} }} />;
    case 'progress-trends':
      return <StudentProgressScreen key={show} navigation={nav} route={{ params: { trends: true } }} />;
    case 'coach-progress':
      return <CoachProgressScreen key={show} navigation={nav} route={{ params: {} }} />;
    case 'coach-progress-trends':
      return <CoachProgressScreen key={show} navigation={nav} route={{ params: { trends: true } }} />;
    case 'coach-ideas':
      return <LessonIdeasScreen key={show} navigation={nav} />;
    case 'stats-widget':
    case 'stats-widget-low':
      // The Stats tab's dashboard (its header is the Stats screen's, left out here).
      return (
        <View key={show} style={{ flex: 1, backgroundColor: '#05070b' }}>
          <DomeBackground />
          <ScrollView contentOffset={{ x: 0, y: show === 'stats-widget-low' ? 1450 : 560 }} contentContainerStyle={{ paddingTop: 58, paddingBottom: 140 }}>
            <ProfileDashboard navigation={nav} category="latin" preview={{ data: DEMO_STATS_DASHBOARD, competitions: DEMO_STATS_SUMMARY }} />
          </ScrollView>
        </View>
      );
    case 'parent':
      return <ParentCompetitionsScreen key={show} navigation={nav} />;
    case 'home-idea':
      return <HomeScreen key={show} navigation={nav} preview={{ ...HOME, lessonIdea: DEMO_IDEAS[0] }} />;
    case 'calendar':
      return <LogScreen key={show} navigation={nav} preview={CALENDAR} />;
    default:
      return null;
  }
}
