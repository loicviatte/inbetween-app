import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { getMyStudents, getCoachActivityFeed, getPendingCoachRequests, getCoachNotes, getPendingFocusPoints, getReconcileNeeded, getPendingQuestions, countToValidate } from '../storage/coachStorage';
import { sendVideos } from '../services/video/lessonVideos';
import { coachFocusTabNow, getLessonsToValidate } from '../services/lessons/focusTab';
import { getPendingCoupleFocusPoints } from '../storage/coupleStorage';
import { getUser } from '../storage/storage';
import { getNotifications } from '../storage/notificationsStorage';
import { supabase } from '../services/supabase/client';
import { categoryFromStyle } from '../utils/danceCategory';

const CoachDataContext = createContext(null);

export function CoachDataProvider({ children }) {
  const [students, setStudents] = useState([]);
  const [events, setEvents] = useState([]);
  const [requests, setRequests] = useState([]);
  const [notes, setNotes] = useState([]);
  const [user, setUser] = useState(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [actionCounts, setActionCounts] = useState({ focus: 0, questions: 0, merge: 0, name: 0, reconcile: 0, total: 0 });
  const [studentActionCounts, setStudentActionCounts] = useState({});
  const [initialLoading, setInitialLoading] = useState(true);
  const [styleChoice, setStyleChoice] = useState(null); // 'latin' | 'ballroom' | null (not picked yet)
  const [styleReadFor, setStyleReadFor] = useState(null); // the storage key the pick was read from
  const loaded = useRef(false);

  // Short-lived per-key cache so navigating away and back to a screen
  // (e.g. coach taps a student, scrolls, hits back, taps again) returns
  // instantly instead of re-fetching the same Supabase rows. TTL is short
  // enough that fresh server data still surfaces on the next focus.
  // Keyed by an arbitrary string ("student:<id>:fps", "readiness:<id>", …).
  const cacheRef = useRef(new Map());

  const getOrFetch = useCallback(async (key, fetcher, ttlMs = 60000) => {
    const cached = cacheRef.current.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      if ('data' in cached) return cached.data;      // resolved
      if (cached.promise) return cached.promise;     // in-flight → share it (dedup)
    }
    // Store the in-flight promise so a background prefetch + a near-simultaneous
    // tap on the same key await ONE request instead of firing two (critical when
    // each round-trip is a slow cold-start on the free tier).
    const promise = fetcher();
    cacheRef.current.set(key, { promise, expiresAt: Date.now() + ttlMs });
    try {
      const data = await promise;
      cacheRef.current.set(key, { data, expiresAt: Date.now() + ttlMs });
      return data;
    } catch (e) {
      cacheRef.current.delete(key);                  // don't cache failures
      throw e;
    }
  }, []);

  const invalidateCache = useCallback((prefix) => {
    if (!prefix) {
      cacheRef.current.clear();
      return;
    }
    for (const k of Array.from(cacheRef.current.keys())) {
      if (k.startsWith(prefix)) cacheRef.current.delete(k);
    }
  }, []);

  const computeUnread = useCallback((notifs) => {
    return (notifs || []).filter((n) => !n.read).length;
  }, []);

  const loadAll = useCallback(async () => {
    // ─── Critical wave: blocks first render. Just the data the coach
    // home screen NEEDS to render its student list + identity. The rest
    // (feed, notes, action badges) populates in the background.
    let studentList = [];
    try {
      const [s, u] = await Promise.all([
        getMyStudents().catch(() => []),
        getUser().catch(() => null),
      ]);
      studentList = s || [];
      setStudents(studentList);
      setUser(u);
    } catch {}
    if (!loaded.current) {
      loaded.current = true;
      setInitialLoading(false);
    }

    // ─── Deferred wave: fires in parallel, doesn't block render.
    // Notes / feed / counts arrive a beat later but the coach can
    // already see + tap their students.
    Promise.all([
      getCoachActivityFeed().catch(() => []),
      getPendingCoachRequests().catch(() => []),
      getCoachNotes().catch(() => []),
      getNotifications().catch(() => []),
      getPendingFocusPoints(null).catch(() => []),
      supabase
        .from('merge_requests')
        .select('id, student_id', { count: 'exact' })
        .eq('status', 'pending_coach')
        .then((res) => res)
        .catch(() => ({ count: 0, data: [] })),
      getPendingCoupleFocusPoints().catch(() => []),
      getReconcileNeeded(studentList.map((x) => x.id)).catch(() => []),
      getPendingQuestions().catch(() => []),
      getLessonsToValidate().catch(() => []),
    ]).then(([ev, r, n, notifs, fps, mergesRes, coupleFps, reconcileGroups, questions, lessons]) => {
      setEvents((ev || []).slice(0, 12));
      setRequests(r || []);
      setNotes(n || []);
      setUnreadCount(computeUnread(notifs));

      // The same counts Action needed shows (a group focus point is one card):
      // Home, Students and Action needed all read these.
      const focusCount = coachFocusTabNow() ? lessons.length : countToValidate(fps, coupleFps);
      const questionCount = (questions || []).length;
      const mergeCount = mergesRes?.count || 0;
      const reconcileCount = (reconcileGroups || []).length;
      sendVideos(); // anything filmed that has not reached the server yet
      setActionCounts({
        focus: focusCount,
        questions: questionCount,
        merge: mergeCount,
        reconcile: reconcileCount,
        total: focusCount + questionCount + mergeCount + reconcileCount,
      });

      // Per-student action count (focus validation + merge)
      const perStudent = {};
      for (const fp of fps || []) {
        if (fp.user_id) perStudent[fp.user_id] = (perStudent[fp.user_id] || 0) + 1;
      }
      for (const mr of mergesRes?.data || []) {
        if (mr.student_id) perStudent[mr.student_id] = (perStudent[mr.student_id] || 0) + 1;
      }
      setStudentActionCounts(perStudent);
    }).catch(() => {});
  }, [computeUnread]);

  // Load once on mount
  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Refresh when the app returns to the foreground — without this the coach
  // can sit on the home screen while a student sends a request and never see
  // the new pending row until they manually re-launch the app. Also clears
  // the per-key cache so any screen-level data the coach was looking at
  // before backgrounding gets pulled fresh on the next mount.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        cacheRef.current.clear();
        loadAll();
      }
    });
    return () => sub.remove();
  }, [loadAll]);

  // The AppState refresh above only fires on background→foreground. When a
  // student sends a coach request (or any push) while the coach is ALREADY
  // foregrounded, pull fresh so the pending row / action badge appears live —
  // so tapping the notification lands on a Students tab that actually shows it.
  useEffect(() => {
    const sub = Notifications.addNotificationReceivedListener((notification) => {
      if (notification?.request?.content?.data?.type) {
        cacheRef.current.clear();
        loadAll();
      }
    });
    return () => sub.remove();
  }, [loadAll]);

  // Refresh in background (no loading state) — called on tab focus.
  // Wipes the per-key cache so the next screen visit re-fetches fresh data.
  const refresh = useCallback(async () => {
    cacheRef.current.clear();
    await loadAll();
  }, [loadAll]);

  // ── Latin group / Ballroom group ──────────────────────────────────────────
  // The header's style filter for Home and Students. The styles on offer are
  // the coach's own dance style plus whatever their students are coached in
  // here, so a coach whose roster spans both can switch even if their profile
  // says one. The pick is remembered per coach.
  const coachStyles = useMemo(() => {
    const set = new Set();
    if (user?.dance_style === 'Latin & Ballroom') { set.add('latin'); set.add('ballroom'); }
    const own = categoryFromStyle(user?.dance_style);
    if (own) set.add(own);
    for (const s of students) for (const c of s.coachStyles || []) set.add(c);
    return ['latin', 'ballroom'].filter((c) => set.has(c));
  }, [user?.dance_style, students]);
  const canSwitchStyle = coachStyles.length > 1;
  const styleFilter = styleChoice && coachStyles.includes(styleChoice)
    ? styleChoice
    : (coachStyles[0] || 'latin');
  // What readiness is scoped to: the group, or null (any style) when nothing
  // says which style this coach teaches.
  const styleCategory = coachStyles.length ? styleFilter : null;
  const styleKey = user?.id ? `coachStyleFilter.v1:${user.id}` : null;

  useEffect(() => {
    if (!styleKey) return;
    let alive = true;
    AsyncStorage.getItem(styleKey)
      .then((v) => { if (alive && (v === 'latin' || v === 'ballroom')) setStyleChoice(v); })
      .catch(() => {})
      .finally(() => { if (alive) setStyleReadFor(styleKey); });
    return () => { alive = false; };
  }, [styleKey]);
  // Screens wait for the remembered group, so a Ballroom pick doesn't open on
  // Latin and switch a beat later.
  const styleLoading = !!styleKey && styleReadFor !== styleKey;

  const setStyleFilter = useCallback((cat) => {
    setStyleChoice(cat);
    if (styleKey) AsyncStorage.setItem(styleKey, cat).catch(() => {});
  }, [styleKey]);

  // Students in the chosen group. One-style coaches see everyone; a student
  // with no known style (legacy request) shows in both groups.
  const styleStudents = useMemo(() => (
    canSwitchStyle
      ? students.filter((s) => !s.coachStyles?.length || s.coachStyles.includes(styleFilter))
      : students
  ), [students, canSwitchStyle, styleFilter]);

  // Targeted setters for screens that mutate data locally
  const updateStudents = useCallback((fn) => {
    setStudents((prev) => (typeof fn === 'function' ? fn(prev) : fn));
  }, []);
  const updateRequests = useCallback((fn) => {
    setRequests((prev) => (typeof fn === 'function' ? fn(prev) : fn));
  }, []);
  const updateNotes = useCallback((fn) => {
    setNotes((prev) => (typeof fn === 'function' ? fn(prev) : fn));
  }, []);

  return (
    <CoachDataContext.Provider
      value={{
        students,
        events,
        requests,
        notes,
        user,
        unreadCount,
        actionCounts,
        studentActionCounts,
        initialLoading: initialLoading || styleLoading,
        refresh,
        updateStudents,
        updateRequests,
        updateNotes,
        getOrFetch,
        invalidateCache,
        styleFilter,
        setStyleFilter,
        canSwitchStyle,
        styleCategory,
        styleStudents,
      }}
    >
      {children}
    </CoachDataContext.Provider>
  );
}

// DEV ONLY — previews (src/dev) hand a fixed value in instead of the provider's
// fetched one.
export function CoachDataPreviewProvider({ value, children }) {
  return <CoachDataContext.Provider value={value}>{children}</CoachDataContext.Provider>;
}

export function useCoachData() {
  const ctx = useContext(CoachDataContext);
  if (!ctx) throw new Error('useCoachData must be used within CoachDataProvider');
  return ctx;
}
