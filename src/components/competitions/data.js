// Where every screen reads competition data from.
//   none  the account has no early access (featureFlags.hasCompetitionsAccess):
//         no competition piece anywhere
//   demo  early access, COMPETITIONS_LIVE_DATA off: the demonstration data
//   live  early access, COMPETITIONS_LIVE_DATA on: the real tables (live.js)
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../services/supabase/client';
import { hasCompetitionsAccess, COMPETITIONS_LIVE_DATA } from '../../services/featureFlags';
import * as live from './live';
import {
  DEMO_COACH_STUDENT, DEMO_PLAN_TODO, DEMO_COACH_CALENDAR, DEMO_STATS_SUMMARY, DEMO_HOME_CARD, DEMO_CALENDAR,
  DEMO_COMPETITIONS, DEMO_LIST, DEMO_DANCER, DEMO_PARTNER, DEMO_COACH,
  DEMO_DEBRIEF_CATEGORIES, DEMO_HUB_STATE, FEELINGS,
} from './demo';

// ─── access, kept in step with sign-in/out ───────────────────────────────────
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
export function useCompetitionsMode() {
  const access = useCompetitionsAccess();
  if (!access) return 'none';
  return COMPETITIONS_LIVE_DATA ? 'live' : 'demo';
}

// ─── changes: a write anywhere reloads every live hook ───────────────────────
const changeListeners = new Set();
export function competitionsChanged() { changeListeners.forEach((fn) => fn()); }
function useChangeTick() {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const fn = () => setTick((t) => t + 1);
    changeListeners.add(fn);
    return () => { changeListeners.delete(fn); };
  }, []);
  return tick;
}

// Runs `load` in live mode, and again after any competition write.
function useLive(mode, load, deps = []) {
  const tick = useChangeTick();
  const [state, setState] = useState({ loading: mode === 'live', data: null, error: null });
  const run = useCallback(() => {
    if (mode !== 'live') return;
    let off = false;
    setState((s) => ({ ...s, loading: true }));
    load().then((data) => { if (!off) setState({ loading: false, data, error: null }); })
      .catch((error) => { if (!off) setState({ loading: false, data: null, error }); });
    return () => { off = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, tick, ...deps]);
  useEffect(run, [run]);
  return state;
}

const DEMO_DATA = { list: DEMO_LIST, byId: DEMO_COMPETITIONS };
const EMPTY = { list: { upcoming: [], past: [] }, byId: {} };

// ─── the dancer ──────────────────────────────────────────────────────────────
// All my competitions: { list: {upcoming, past}, byId }, plus loading.
export function useMyCompetitions(dancerId) {
  const mode = useCompetitionsMode();
  const s = useLive(mode, () => live.fetchCompetitions(dancerId), [dancerId]);
  // Screens are only reached with access (or in a dev preview): anything but
  // live reads the demonstration data. Entry points on existing screens use
  // the hooks below, which return nothing without access.
  if (mode !== 'live') return { mode, loading: false, data: DEMO_DATA };
  return { mode, loading: s.loading, data: s.data || EMPTY, error: s.error };
}
export function useCompetition(id, dancerId) {
  const { mode, loading, data } = useMyCompetitions(dancerId);
  const comp = data.byId[id] || (mode !== 'live' ? DEMO_COMPETITIONS['uk-open'] : null);
  return { mode, loading, comp };
}

// Student Home: the countdown card (CP-S-Home-*), or null.
export function useHomeCompetition() {
  const mode = useCompetitionsMode();
  const s = useLive(mode, async () => {
    const [data, plan] = await Promise.all([live.fetchCompetitions(), live.fetchMyPlan()]);
    return live.homeCardFrom(data, 7, plan);
  });
  if (mode === 'demo') return DEMO_HOME_CARD.prep;
  return mode === 'live' ? s.data : null;
}
// Student Home: the accepted plan ({competitionName, approvedBy, done, total}) or null.
export function useMyPlan() {
  const mode = useCompetitionsMode();
  const s = useLive(mode, () => live.fetchMyPlan());
  return mode === 'live' ? s.data : null;
}
// Student Home: a lesson idea the coach added (rule 56), or null.
export function useMyNextIdea() {
  const mode = useCompetitionsMode();
  const s = useLive(mode, () => live.fetchMyNextIdea());
  return mode === 'live' && s.data ? { short: s.data.short, idea: s.data.idea } : null;
}

// Student Log calendar: competition days (CP-S-Calendar).
const NONE = [];
export function useCalendarCompetitions() {
  const mode = useCompetitionsMode();
  const s = useLive(mode, async () => live.calendarFrom(await live.fetchCompetitions()));
  if (mode === 'demo') return DEMO_CALENDAR.competitions;
  return mode === 'live' ? s.data || NONE : NONE;
}

// Stats page widget (17c): the summary for a style, or null until a result.
export function useCompetitionSummary(category) {
  const mode = useCompetitionsMode();
  const style = category === 'ballroom' ? 'standard' : 'latin';
  const s = useLive(mode, async () => {
    const { data: u } = await supabase.auth.getUser();
    const p = await live.fetchProgress(u?.user?.id, style, 'student');
    if (!p || !p.total) return null;
    const partner = (p.partnerName || '').split(' ')[0];
    return { scope: `${p.styleLabel || (style === 'latin' ? 'Latin' : 'Ballroom')}${partner ? ` · with ${partner}` : ''}`, figure: p.figure, points: p.points, count: p.total, finals: p.markers?.finals || 0 };
  }, [style]);
  if (mode === 'demo') return DEMO_STATS_SUMMARY;
  return mode === 'live' ? s.data : null;
}

// ─── the coach ───────────────────────────────────────────────────────────────
// A student's page: the next competition card, or null.
export function useNextCompetition(studentId) {
  const mode = useCompetitionsMode();
  const s = useLive(mode, async () => {
    if (!studentId) return null;
    const [data, plans] = await Promise.all([live.fetchCompetitions(studentId), live.fetchCoachPlans('waiting')]);
    const next = data.list.upcoming.map((id) => data.byId[id])[0];
    if (!next) return null;
    const waiting = plans.some((p) => p.studentId === studentId);
    return {
      competitionId: next.id, name: next.name, badge: next.badge, daysLeft: next.daysLeft, studentId,
      status: next.pending ? 'Waiting for the student to confirm' : waiting ? 'Plan waiting for you' : null,
      action: waiting,
    };
  }, [studentId]);
  if (mode === 'demo') return DEMO_COACH_STUDENT.next;
  return mode === 'live' ? s.data : null;
}

// To-dos: plans to answer, deletions to know about.
const NO_TODOS = { plans: [], deleted: [] };
const DEMO_TODOS = { plans: [{ id: 'uk-open-plan', ...DEMO_PLAN_TODO }], deleted: [] };
export function useCompetitionTodos() {
  const mode = useCompetitionsMode();
  const s = useLive(mode, async () => {
    const [plans, deleted, ideas] = await Promise.all([live.fetchCoachPlans('waiting'), live.fetchDeletedNotices(), live.fetchIdeas()]);
    return { plans, deleted, ideas: ideas.length };
  });
  if (mode === 'demo') return DEMO_TODOS;
  return mode === 'live' ? s.data || NO_TODOS : NO_TODOS;
}

// The coach's calendar: competitions of the coach's students.
export function useCoachCompetitions() {
  const mode = useCompetitionsMode();
  const s = useLive(mode, () => live.fetchCoachCalendar());
  if (mode === 'demo') return DEMO_COACH_CALENDAR.competitions;
  return mode === 'live' ? s.data || NONE : NONE;
}

// Generic loader for the screens' own live reads (plans, progress, ideas…).
export function useLiveLoad(load, deps = []) {
  const mode = useCompetitionsMode();
  const s = useLive(mode, load, deps);
  return { mode, ...s };
}

// My partner and coach: { me, partner, coach } with name / first / initials.
const BOTH_STYLES = ['Latin', 'Ballroom'];
const DEMO_PEOPLE = { me: DEMO_DANCER, partner: DEMO_PARTNER, coach: DEMO_COACH, styles: BOTH_STYLES };
const NO_PEOPLE = { me: { name: '', first: '', initials: '' }, partner: null, coach: null, styles: BOTH_STYLES };
export function usePeople() {
  const mode = useCompetitionsMode();
  const s = useLive(mode, () => live.fetchMyPeople());
  if (mode !== 'live') return DEMO_PEOPLE;
  return s.data || NO_PEOPLE;
}

// The debrief of one competition: its categories in the order danced, each
// with what the dancer saved (round, place) and her feeling and words.
//   [{ id, name, day, dancing, done: {round, place, tied, withdrew} | null, feel, words }]
export function useDebriefState(compId) {
  const { mode, comp, loading } = useCompetition(compId);
  const ids = mode === 'live' && comp ? comp.categories.map((c) => c.id).join(',') : '';
  const s = useLive(mode, async () => {
    if (!ids) return {};
    const { data } = await supabase.auth.getUser();
    return live.fetchFeelings(ids.split(','), data?.user?.id);
  }, [ids]);
  if (mode !== 'live') {
    const cats = DEMO_DEBRIEF_CATEGORIES.map((c, i) => ({
      ...c, done: DEMO_HUB_STATE[i] ? { round: DEMO_HUB_STATE[i].round, place: DEMO_HUB_STATE[i].place, nCouples: DEMO_HUB_STATE[i].nCouples } : null,
      nCouples: DEMO_HUB_STATE[i]?.nCouples || null,
    }));
    return { mode, loading: false, comp: { name: 'International Championships', dates: 'Tue 13 – Thu 15 Oct', town: 'Brentwood', couple: true }, cats };
  }
  const feel = s.data || {};
  const cats = (comp?.categories || []).map((c) => ({
    id: c.id, name: c.name, day: c.day, dancing: c.dancing,
    done: c.debrief ? { round: c.debrief.round, place: c.debrief.place, nCouples: c.debrief.nCouples, tied: c.debrief.tied, withdrew: c.debrief.withdrew } : null,
    feel: feel[c.id]?.feel ? FEELINGS[feel[c.id].feel - 1] : null,
    words: feel[c.id]?.words || null,
    round: c.debrief?.round || null,
    place: c.debrief?.place || null,
    nCouples: c.debrief?.nCouples || null,
  }));
  return { mode, loading: loading || s.loading, comp, cats };
}
