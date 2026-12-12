// Where the existing screens read competition data from.
// Early access (services/featureFlags: hasCompetitionsAccess): the demo
// accounts and the people trying the feature get the demonstration data;
// everyone else gets nothing, so their screens show no competition piece.
// No competition data is stored yet (spec-competitions v4 to wire).
import { useEffect, useState } from 'react';
import { supabase } from '../../services/supabase/client';
import { hasCompetitionsAccess } from '../../services/featureFlags';
import {
  DEMO_COACH_STUDENT, DEMO_PLAN_TODO, DEMO_COACH_CALENDAR, DEMO_STATS_SUMMARY, DEMO_HOME_CARD, DEMO_CALENDAR,
} from './demo';

// The signed-in account's access, read once and kept in step with sign-in/out.
let accessCache = null;
const listeners = new Set();
function setAccess(v) {
  if (accessCache === v) return;
  accessCache = v;
  listeners.forEach((fn) => fn(v));
}
let watching = false;
function watch() {
  if (watching) return;
  watching = true;
  supabase.auth.getSession()
    .then(({ data }) => setAccess(hasCompetitionsAccess(data?.session?.user?.email)))
    .catch(() => setAccess(false));
  supabase.auth.onAuthStateChange((_e, session) => setAccess(hasCompetitionsAccess(session?.user?.email)));
}

export function useCompetitionsAccess() {
  const [v, setV] = useState(!!accessCache);
  useEffect(() => {
    watch();
    listeners.add(setV);
    setV(!!accessCache);
    return () => { listeners.delete(setV); };
  }, []);
  return v;
}

// Student Home: the countdown card (CP-S-Home-*), or null.
export function useHomeCompetition() {
  return useCompetitionsAccess() ? DEMO_HOME_CARD.prep : null;
}

// Student Log calendar: competition days (CP-S-Calendar).
const NONE = [];
export function useCalendarCompetitions() {
  return useCompetitionsAccess() ? DEMO_CALENDAR.competitions : NONE;
}

// The student's Stats page: the Competitions widget's summary for a style
// ('latin' | 'ballroom'), or null until a competition has a result.
export function useCompetitionSummary(/* category */) {
  return useCompetitionsAccess() ? DEMO_STATS_SUMMARY : null;
}

// The coach's student page: the next competition card, or null.
export function useNextCompetition(/* studentId */) {
  return useCompetitionsAccess() ? DEMO_COACH_STUDENT.next : null;
}

// The coach's to-dos: plans to answer, deletions to know about.
const NO_TODOS = { plans: [], deleted: [] };
const DEMO_TODOS = { plans: [{ id: 'uk-open-plan', ...DEMO_PLAN_TODO }], deleted: [] };
export function useCompetitionTodos() {
  return useCompetitionsAccess() ? DEMO_TODOS : NO_TODOS;
}

// The coach's calendar: competitions of the coach's students.
export function useCoachCompetitions() {
  return useCompetitionsAccess() ? DEMO_COACH_CALENDAR.competitions : NONE;
}
