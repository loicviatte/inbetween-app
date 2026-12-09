// Where a back pill returns to: the screen under this one in the stack.
// Shared by the student stack screens (ClassDetail, FocusSession,
// AllFocusPoints) so the pill names the screen it really goes back to.
const TAB_LABELS = { PROFILE: 'Stats', TRAIN: 'Train', LOG: 'Lessons' };
const ROUTE_LABELS = {
  StatsDetail: 'Stats',
  NoteDetail: 'Note',
  Notifications: 'Notifications',
  AllFocusPoints: 'Focus points',
  ClassDetail: 'Lesson',
  FocusSession: 'Focus',
  QuestionAnswer: 'Question',
  ChildQuestions: 'Questions',
};

export function backLabelFor(navigation, route, fallback = 'Back') {
  if (route?.params?.backLabel) return route.params.backLabel;
  try {
    const st = navigation?.getState?.();
    const idx = st?.routes?.findIndex((r) => r.key === route?.key) ?? -1;
    const prev = idx > 0 ? st.routes[idx - 1] : null;
    if (!prev) return fallback;
    if (prev.name === 'MainTabs') {
      // No tab state yet = the initial tab (TRAIN).
      const tab = prev.state ? prev.state.routes?.[prev.state.index ?? 0]?.name : 'TRAIN';
      return TAB_LABELS[tab] || fallback;
    }
    return ROUTE_LABELS[prev.name] || fallback;
  } catch (_) {
    return fallback;
  }
}
