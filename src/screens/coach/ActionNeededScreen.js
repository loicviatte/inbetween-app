import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Modal,
  Alert,
  Animated,
  Easing,
  BackHandler,
} from 'react-native';
import { Pressable } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, LinearGradient as SvgLinearGradient, Stop, Circle, Path } from 'react-native-svg';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Fonts } from '../../theme';
import { Dome, DomeType, DomeText } from '../../theme/dome';
import { DomeBackground, DomeCard, BackPill, GoldButton, GhostButton, SectionHead, Initials, useDomeTop } from '../../components/dome';
import { ArrowUpRight } from '../../components/dome/icons';
import { Pulse, Bone } from '../../components/GroupSwitchSkeleton';
import { useCoachData } from '../../context/CoachDataContext';
import {
  getPendingFocusPoints,
  approveFocusPoint,
  editAndApproveFocusPoint,
  rejectPendingFocusPoint,
  getReconcileNeeded,
  applyReconcile,
  getPendingQuestions,
} from '../../storage/coachStorage';
import {
  getPendingCoupleFocusPoints,
  approveCoupleFocusPoint,
  editAndApproveCoupleFocusPoint,
  rejectCoupleFocusPoint,
} from '../../storage/coupleStorage';
import FocusPointEditSheet from '../../components/FocusPointEditSheet';
import QuestionSheet, { splitFocusTag } from '../../components/coach/QuestionSheet';
import { dateLabel, dayLabel } from '../../components/coach/LessonUI';
import { getQuestionContext } from '../../storage/coachStorage';
import ClassContextSheet from '../../components/coach/ClassContextSheet';
import ApproveConfirmSheet from '../../components/coach/ApproveConfirmSheet';
import RejectFocusSheet from '../../components/coach/RejectFocusSheet';
import ReconcileFocusSheet from '../../components/coach/ReconcileFocusSheet';
import { supabase } from '../../services/supabase/client';
import { RollNumber, Collapsible, isReduceMotion } from '../../components/motion/ActionNeededMotion';
import CoupleValidateView, { pointToCheck } from '../../components/couple/coach/CoupleValidateView';
import { AUDIENCE_LIVE, getPendingCoupleLessons, setFocusAudience } from '../../services/couple/coachAudience';
import { coachFocusTabNow, coachHasFocusTab, getLessonsToValidate } from '../../services/lessons/focusTab';
import { LessonsToValidate, ListHead, NeedYouHead } from '../../components/coach/LessonsToValidate';
import { QuestionRow } from '../../components/coach/QuestionRow';
import { PlanTodoCard, DeletedNoticeCard, IdeasTodoCard } from '../../components/competitions/coach';
import { useCompetitionTodos } from '../../components/competitions/data';
import { dismissNotice } from '../../components/competitions/live';

function daysAgoLabel(date) {
  const n = Math.floor((Date.now() - new Date(date).getTime()) / 86400000);
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
}

// ════════════════════════════════════════════════════════════════════════════
export default function ActionNeededScreen({ navigation, route }) {
  const { students, refresh } = useCoachData();
  const top = useDomeTop();
  const insets = useSafeAreaInsets();
  const [expandedId, setExpandedId] = useState(null);

  // Focus points
  const [pendingFPs, setPendingFPs] = useState([]);
  const [pendingCoupleFPs, setPendingCoupleFPs] = useState([]);
  const [fpLoading, setFpLoading] = useState(true);
  const [editingFp, setEditingFp] = useState(null);
  const [rejectingFp, setRejectingFp] = useState(null);
  const [contextFp, setContextFp] = useState(null);
  const [approvingFp, setApprovingFp] = useState(null);

  // Merge requests
  const [mergeRequests, setMergeRequests] = useState([]);

  // Questions students asked
  const [questions, setQuestions] = useState([]);
  const [activeQuestion, setActiveQuestion] = useState(null);
  const [questionSheetVisible, setQuestionSheetVisible] = useState(false);
  const [questionReply, setQuestionReply] = useState('');

  const [comparing, setComparing] = useState(null); // { mr, existing, incoming }
  // The focus point a question was asked from, opened from the question itself.
  const [focusPopup, setFocusPopup] = useState(null); // { name, ctx } — ctx null while loading
  // What the coach got through in this sitting — shown once nothing is left.
  const [done, setDone] = useState({ approved: 0, answered: 0, merged: 0 });
  const [reconcileGroups, setReconcileGroups] = useState([]);
  const [reconciling, setReconciling] = useState(null);
  const [coachName, setCoachName] = useState('your coach');

  // Couple lessons whose points need a recipient (DC-Couple-Validate). Only
  // once the server side is live (AUDIENCE_LIVE); until then this stays empty
  // and the screen is exactly the old list.
  // They show as one card each in "To validate"; tapping one opens the "Who is
  // each one for?" view, whose Back returns here. A notification naming a
  // lesson (route.params.classInputId) opens that lesson straight away.
  const [coupleLessons, setCoupleLessons] = useState([]);
  const [coupleLessonsLoaded, setCoupleLessonsLoaded] = useState(!AUDIENCE_LIVE);
  const [openLessonId, setOpenLessonId] = useState(route?.params?.classInputId || null);
  const [coupleBusy, setCoupleBusy] = useState(false);
  const [editingCouplePoint, setEditingCouplePoint] = useState(null); // { point, apply }
  const loadCoupleLessons = useCallback(async () => {
    if (!AUDIENCE_LIVE) return;
    if (await coachHasFocusTab().catch(() => false)) { setCoupleLessonsLoaded(true); return; }
    getPendingCoupleLessons()
      .then(setCoupleLessons)
      .catch(() => setCoupleLessons([]))
      .finally(() => setCoupleLessonsLoaded(true));
  }, []);
  useEffect(() => { loadCoupleLessons(); }, [loadCoupleLessons]);
  // Design page 13: one line per lesson, reviewed in the lesson itself, for
  // the coaches it is switched on for; the cards above then stay empty.
  const [focusTab, setFocusTab] = useState(coachFocusTabNow() === true);
  const [lessons, setLessons] = useState([]);
  const [lessonsLoaded, setLessonsLoaded] = useState(coachFocusTabNow() === false);
  useFocusEffect(useCallback(() => {
    coachHasFocusTab()
      .then((on) => { setFocusTab(on); return on ? getLessonsToValidate().then(setLessons) : null; })
      .catch(() => {})
      .finally(() => setLessonsLoaded(true));
  }, []));
  const openLesson = (l) => navigation.navigate('CoachClassDetail', { classId: l.classId, tab: 'focus' });
  // A notification naming a lesson goes straight to it.
  useEffect(() => {
    if (focusTab && route?.params?.classInputId) navigation.replace('CoachClassDetail', { classId: route.params.classInputId, tab: 'focus' });
  }, [focusTab, route?.params?.classInputId]); // eslint-disable-line react-hooks/exhaustive-deps

  // A new deep link (same screen, new params) opens its lesson.
  useEffect(() => {
    if (route?.params?.classInputId) setOpenLessonId(route.params.classInputId);
  }, [route?.params?.classInputId]);

  // One write at a time: every write button checks this before it acts, so a
  // double tap (or two cards at once) never fires the same write twice.
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const runWrite = useCallback(async (fn, failTitle = 'Could not save') => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn();
      return true;
    } catch (e) {
      Alert.alert(failTitle, e?.message && !/fetch|network/i.test(e.message)
        ? e.message
        : 'Check your connection and try again.');
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  // route.params.tab ('focus' | 'questions' | 'merge' | 'reconcile'): the list
  // scrolls to that section once it is on screen.
  const scrollRef = useRef(null);
  const sectionY = useRef({});
  const tabDone = useRef(false);
  const wantTab = route?.params?.tab || null;
  const onSectionLayout = (key) => (e) => {
    sectionY.current[key] = e.nativeEvent.layout.y;
    if (!tabDone.current && wantTab === key && scrollRef.current) {
      tabDone.current = true;
      // The first section sits under the hero: nothing to scroll.
      if (key !== 'focus') scrollRef.current.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - 12), animated: true });
    }
  };

  // Approve motion (DC-Motion-Approve): an approved card confirms, slides out,
  // and the list closes up; only then does it leave the data. key → 'out'
  // (confirming / sliding out) | 'gone' (counted out; folding away).
  const [leaving, setLeaving] = useState({});
  const removersRef = useRef({});
  const leaveTimersRef = useRef({});
  const finishLeave = useCallback((key) => {
    clearTimeout(leaveTimersRef.current[key]);
    delete leaveTimersRef.current[key];
    const remove = removersRef.current[key];
    delete removersRef.current[key];
    if (remove) remove();
    setLeaving((l) => {
      if (!(key in l)) return l;
      const n = { ...l };
      delete n[key];
      return n;
    });
  }, []);
  const animateOut = useCallback((key, remove) => {
    if (isReduceMotion()) { remove(); return; }
    removersRef.current[key] = remove;
    setLeaving((l) => ({ ...l, [key]: 'out' }));
    // Never hold the data on the animation: out of the list by 2.5 s whatever happens.
    clearTimeout(leaveTimersRef.current[key]);
    leaveTimersRef.current[key] = setTimeout(() => finishLeave(key), 2500);
  }, [finishLeave]);
  const markGone = useCallback((key) => {
    setLeaving((l) => (l[key] === 'out' ? { ...l, [key]: 'gone' } : l));
  }, []);
  useEffect(() => () => {
    Object.values(leaveTimersRef.current).forEach(clearTimeout);
  }, []);

  const studentMap = {};
  for (const s of students) studentMap[s.id] = s;

  const loadData = useCallback(async () => {
    setFpLoading(true);
    const byLesson = await coachHasFocusTab().catch(() => false);
    try {
      const [fps, coupleFps, qs, { data: merges }] = await Promise.all([
        byLesson ? [] : getPendingFocusPoints(null).catch(() => []),
        byLesson ? [] : getPendingCoupleFocusPoints().catch(() => []),
        getPendingQuestions().catch(() => []),
        supabase
          .from('merge_requests')
          .select('id, student_id, focus_a, focus_b, status, created_at')
          .eq('status', 'pending_coach')
          .order('created_at', { ascending: false }),
      ]);
      setPendingFPs(fps || []);
      setPendingCoupleFPs(coupleFps || []);
      setQuestions(qs || []);

      // Enrich merge requests with focus point names
      const mrList = merges || [];
      if (mrList.length > 0) {
        const fpIds = [...new Set(mrList.flatMap(m => [m.focus_a, m.focus_b]))];
        const { data: fpRows } = await supabase
          .from('focus_points')
          .select('id, name, user_id, subtitle, context, dance, drill, tier, category, created_at, class_input_id, source_class_input_id')
          .in('id', fpIds);
        // What each one has cost the student so far — the card weighs the two
        // by their practice, so "Merge" doesn't quietly throw sessions away.
        const { data: logs } = await supabase
          .from('practice_logs')
          .select('focus_point_id, duration_minutes, completed_at')
          .in('focus_point_id', fpIds)
          .not('completed_at', 'is', null);
        const practice = {};
        for (const l of logs || []) {
          const p = practice[l.focus_point_id] || { count: 0, minutes: 0 };
          p.count += 1;
          p.minutes += l.duration_minutes || 0;
          practice[l.focus_point_id] = p;
        }
        const fpMap = {};
        for (const fp of fpRows || []) {
          fpMap[fp.id] = {
            ...fp,
            practiceCount: practice[fp.id]?.count || 0,
            practiceMinutes: practice[fp.id]?.minutes || 0,
          };
        }
        setMergeRequests(mrList.map(m => ({
          ...m,
          focusA: fpMap[m.focus_a] || null,
          focusB: fpMap[m.focus_b] || null,
          focusAName: fpMap[m.focus_a]?.name || '?',
          focusBName: fpMap[m.focus_b]?.name || '?',
        })));
      } else {
        setMergeRequests([]);
      }
    } catch {}
    setFpLoading(false);
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  // Reconciliation groups (students with >3 active focus points → keep 3).
  const loadReconcile = useCallback(() => {
    const ids = students.map((s) => s.id);
    if (ids.length === 0) { setReconcileGroups([]); return; }
    getReconcileNeeded(ids).then(setReconcileGroups).catch(() => setReconcileGroups([]));
  }, [students]);
  useEffect(() => { loadReconcile(); }, [loadReconcile]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      const uid = data?.session?.user?.id;
      if (!uid) return;
      supabase.from('users').select('name').eq('id', uid).single()
        .then(({ data: u }) => { if (u?.name) setCoachName(u.name); });
    }).catch(() => {});
  }, []);

  // Actions. Group focus points are aggregated in the UI (1 card per
  // shared_group_id), so handlers must operate on all underlying rows when
  // an aggregate is passed via `_rows`. Every write goes through runWrite (one
  // at a time, an Alert when it fails); a point someone already handled
  // elsewhere simply leaves the list.
  const handleApproveRows = (rowIds, animKey) => runWrite(async () => {
    for (const id of rowIds) await approveFocusPoint(id);
    const set = new Set(rowIds);
    animateOut(animKey, () => setPendingFPs(prev => prev.filter(fp => !set.has(fp.id))));
    setDone((d) => ({ ...d, approved: d.approved + 1 }));
    refresh();
  }, 'Could not approve');

  // Approve flow goes through a confirmation modal: tapping "Approve" on a
  // card opens the sheet via openApprove*, and the sheet's "Yes, send"
  // button calls handleConfirmApprove below.
  const openApproveForSolo = (fp) => {
    const student = studentMap[fp.user_id];
    setApprovingFp({ ...fp, _studentNames: student ? [student.name] : [] });
  };

  const openApproveForGroup = (agg) => {
    setApprovingFp({ ...agg, _isGroup: true });
  };

  const handleConfirmApprove = async () => {
    if (!approvingFp || busyRef.current) return;
    const fp = approvingFp;
    setApprovingFp(null);
    if (fp._rows) {
      await handleApproveRows(fp._rows.map(r => r.id), `g-${fp.shared_group_id || fp.id}`);
    } else {
      await handleApproveRows([fp.id], `fp-${fp.id}`);
    }
  };

  const handleReject = (fp) => {
    setRejectingFp(fp);
  };

  const handleConfirmReject = async (reason) => {
    if (!rejectingFp) return;
    const target = rejectingFp;
    const rows = target._rows || [{ id: target.id, user_id: target.user_id }];
    await runWrite(async () => {
      for (const r of rows) {
        await rejectPendingFocusPoint({ fpId: r.id, studentId: r.user_id, fpName: target.name, reason });
      }
      const set = new Set(rows.map(r => r.id));
      setPendingFPs(prev => prev.filter(fp => !set.has(fp.id)));
      setRejectingFp(null);
      refresh();
    }, 'Could not decline');
  };

  const handleSaveEdit = async (fpId, updates) => {
    const target = editingFp;
    // On failure runWrite alerts and the edit sheet stays open with the text.
    await runWrite(async () => {
      if (target?.couple_id) {
        // A couple's shared point lives in couple_focus_points.
        await editAndApproveCoupleFocusPoint(fpId, updates);
        setPendingCoupleFPs(prev => prev.filter(x => x.id !== fpId));
      } else {
        const rowIds = target?._rows ? target._rows.map(r => r.id) : [fpId];
        for (const id of rowIds) await editAndApproveFocusPoint(id, updates);
        const set = new Set(rowIds);
        setPendingFPs(prev => prev.filter(fp => !set.has(fp.id)));
      }
      setDone((d) => ({ ...d, approved: d.approved + 1 }));
      setEditingFp(null);
      refresh();
    }, 'Could not approve');
  };

  // ── Couple focus point review ──
  const handleApproveCouple = (fp) => runWrite(async () => {
    await approveCoupleFocusPoint(fp.id);
    animateOut(`c-${fp.id}`, () => setPendingCoupleFPs(prev => prev.filter(x => x.id !== fp.id)));
    setDone((d) => ({ ...d, approved: d.approved + 1 }));
    refresh();
  }, 'Could not approve');

  const handleRejectCouple = (fp) => {
    Alert.alert(
      'Decline couple focus?',
      `"${fp.name}" won't be shown to ${fp.coupleName || 'the couple'}.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Decline',
          style: 'destructive',
          onPress: () => runWrite(async () => {
            await rejectCoupleFocusPoint({ fpId: fp.id, coupleId: fp.couple_id, fpName: fp.name });
            setPendingCoupleFPs(prev => prev.filter(x => x.id !== fp.id));
            refresh();
          }, 'Could not decline'),
        },
      ],
    );
  };

  const openQuestionFocus = (q, focusName) => {
    setFocusPopup({ name: focusName, ctx: null });
    getQuestionContext(q.student_id, focusName)
      .then((ctx) => setFocusPopup((p) => (p && p.name === focusName ? { ...p, ctx } : p)))
      .catch(() => setFocusPopup((p) => (p ? { ...p, ctx: { focus: null } } : p)));
  };

  const handleMerge = (mr) => runWrite(async () => {
    // Keep focus_a, delete focus_b, mark merged. Carry focus_b's
    // class_input_id onto focus_a so the readiness card anchors to the
    // class that surfaced this merge (otherwise focus_a stays pinned to
    // its original creation class and disappears from the latest
    // private's checklist). source_class_input_id locks the original
    // creation class — backfilled from focus_a.class_input_id for legacy
    // rows where it was never set.
    const a = mr.focusA;
    const b = mr.focusB;
    if (a && b?.class_input_id) {
      const { error } = await supabase
        .from('focus_points')
        .update({
          class_input_id: b.class_input_id,
          source_class_input_id: a.source_class_input_id ?? a.class_input_id ?? b.class_input_id,
        })
        .eq('id', mr.focus_a);
      if (error) throw error;
    }
    const { error: delErr } = await supabase.from('focus_points').update({ is_deleted: true, status: 'past' }).eq('id', mr.focus_b);
    if (delErr) throw delErr;
    const { error: mrErr } = await supabase.from('merge_requests').update({ status: 'merged', resolved_at: new Date().toISOString(), resolved_by: 'coach' }).eq('id', mr.id);
    if (mrErr) throw mrErr;
    setMergeRequests(prev => prev.filter(m => m.id !== mr.id));
    setDone((d) => ({ ...d, merged: d.merged + 1 }));
    refresh();
  }, 'Could not merge');

  const handleRejectMerge = (mr) => runWrite(async () => {
    // "Keep both" means the new (incoming) focus point is NOT a duplicate
    // after all, so send it through the normal coach review flow: bump it
    // to pending_coach with a fresh deadline. The older (existing) one is
    // left alone — it's already published.
    const a = mr.focusA;
    const b = mr.focusB;
    const olderFirst = a && b && new Date(a.created_at) <= new Date(b.created_at);
    const incoming = olderFirst ? b : a;

    if (incoming) {
      const deadline = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
      const { error } = await supabase
        .from('focus_points')
        .update({ status: 'pending_coach', coach_review_deadline: deadline })
        .eq('id', incoming.id);
      if (error) throw error;
    }

    const { error: mrErr } = await supabase.from('merge_requests')
      .update({ status: 'rejected', resolved_at: new Date().toISOString(), resolved_by: 'coach' })
      .eq('id', mr.id);
    if (mrErr) throw mrErr;
    setMergeRequests(prev => prev.filter(m => m.id !== mr.id));
    loadData();
    refresh();
  }, 'Could not save');

  // ── What's waiting, in the order the coach should meet it ────────────────
  // A couple lesson waiting for "who is each one for?" is ONE card; its points
  // never show again as loose cards below it.
  const lessonPointIds = new Set();
  const lessonCouplePointIds = new Set();
  for (const l of coupleLessons) {
    for (const p of l.points || []) {
      (p.table === 'couple_focus_points' ? lessonCouplePointIds : lessonPointIds).add(p.id);
    }
  }
  const listFPs = pendingFPs.filter((fp) => !lessonPointIds.has(fp.id));
  const listCoupleFPs = pendingCoupleFPs.filter((fp) => !lessonCouplePointIds.has(fp.id));
  // Group focus points sharing a shared_group_id are one card listing the
  // whole group, not one card per student row.
  const groupAggMap = new Map();
  for (const fp of listFPs) {
    if (!fp.group_fp) continue;
    const key = fp.shared_group_id || `single-${fp.id}`;
    if (!groupAggMap.has(key)) groupAggMap.set(key, { ...fp, _rows: [], _students: [] });
    const agg = groupAggMap.get(key);
    agg._rows.push({ id: fp.id, user_id: fp.user_id });
    const student = studentMap[fp.user_id];
    if (student) agg._students.push(student);
  }
  const groupAggregates = Array.from(groupAggMap.values());
  const soloFPs = listFPs.filter((fp) => !fp.group_fp);
  const lessonCards = AUDIENCE_LIVE ? coupleLessons : [];
  const lessonPoints = lessonCards.reduce((n, l) => n + (l.points?.length || 0), 0);
  // Every card still on screen (an approved one stays until it has left)…
  const validateKeys = [
    ...groupAggregates.map((agg) => `g-${agg.shared_group_id || agg.id}`),
    ...soloFPs.map((fp) => `fp-${fp.id}`),
    ...listCoupleFPs.map((fp) => `c-${fp.id}`),
  ];
  const toValidateAll = validateKeys.length + lessonCards.length + lessons.length;
  // …but the counts drop as soon as it is on its way out. A couple lesson
  // counts its points, as Home does (CoachDataContext · countToValidate).
  const toValidate = validateKeys.filter((k) => leaving[k] !== 'gone').length + lessonPoints + lessons.length;
  // Competitions (CP-C-Todo, CP-C-Deleted): none until the data is wired.
  const compTodos = useCompetitionTodos();
  const [seenDeleted, setSeenDeleted] = useState(new Set());
  const deletedShown = compTodos.deleted.filter((d) => !seenDeleted.has(d.id));
  const compIdeas = compTodos.ideas || 0;
  const otherWaiting = questions.length + mergeRequests.length + reconcileGroups.length
    + compTodos.plans.length + deletedShown.length + (compIdeas > 0 ? 1 : 0);
  const totalCount = toValidate + otherWaiting;
  const loadingAny = fpLoading || !coupleLessonsLoaded || !lessonsLoaded;
  const allClear = !loadingAny && toValidateAll + otherWaiting === 0;
  // The last card going takes the whole section with it.
  const validateClosing = validateKeys.length > 0 && lessonCards.length === 0
    && validateKeys.every((k) => leaving[k] === 'gone');

  // "Approve all": exactly the cards on screen that a plain yes settles — not a
  // couple lesson (it needs its recipients), not a point the dancer marked
  // "not sure it's mine" (it needs a decision of its own).
  const bulkGroups = groupAggregates.filter((agg) => agg.student_flag !== 'unsure' && !leaving[`g-${agg.shared_group_id || agg.id}`]);
  const bulkSolo = soloFPs.filter((fp) => fp.student_flag !== 'unsure' && !leaving[`fp-${fp.id}`]);
  const bulkCouple = listCoupleFPs.filter((fp) => !leaving[`c-${fp.id}`]);
  const bulkCount = bulkGroups.length + bulkSolo.length + bulkCouple.length;
  const handleApproveAll = () => runWrite(async () => {
    const rowIds = [...bulkGroups.flatMap((g) => g._rows.map((r) => r.id)), ...bulkSolo.map((fp) => fp.id)];
    const coupleIds = bulkCouple.map((fp) => fp.id);
    const failed = [];
    for (const id of rowIds) {
      try { await approveFocusPoint(id); } catch (e) { failed.push(e); }
    }
    for (const id of coupleIds) {
      try { await approveCoupleFocusPoint(id); } catch (e) { failed.push(e); }
    }
    setDone((d) => ({ ...d, approved: d.approved + Math.max(0, bulkCount - failed.length) }));
    await loadData();
    refresh();
    if (failed.length) {
      throw new Error(`${failed.length} of ${rowIds.length + coupleIds.length} could not be approved. They are still in the list.`);
    }
  }, 'Not all approved');

  const expand = (key) => {
    setExpandedId(expandedId === key ? null : key);
  };

  // The two counts beside the big number: what's waiting, at most two kinds
  // (to validate and questions when nothing else is).
  const otherCount = mergeRequests.length + reconcileGroups.length;
  const allStats = [
    [compTodos.plans.length, compTodos.plans.length === 1 ? 'plan to answer' : 'plans to answer'],
    [toValidate, 'to validate'],
    [questions.length, questions.length === 1 ? 'question' : 'questions'],
    [otherCount, 'to tidy up'],
  ];
  const nonZero = allStats.filter(([n]) => n > 0);
  const heroStats = nonZero.length >= 2 ? nonZero.slice(0, 2) : allStats.slice(0, 2);

  // ── A couple lesson, opened: who is each one for? ──
  const coupleLesson = AUDIENCE_LIVE && openLessonId
    ? coupleLessons.find((l) => l.classInputId === openLessonId) || null
    : null;
  const closeCoupleLesson = useCallback(() => setOpenLessonId(null), []);
  // Android back from the lesson view returns to the list, not out of the screen.
  useEffect(() => {
    if (!coupleLesson) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { closeCoupleLesson(); return true; });
    return () => sub.remove();
  }, [coupleLesson, closeCoupleLesson]);

  const approveCoupleLesson = async (points) => {
    if (!coupleLesson || coupleBusy || busyRef.current) return;
    const lesson = coupleLesson;
    busyRef.current = true;
    setCoupleBusy(true);
    const doneKeys = new Set();
    let approved = 0;
    try {
      // One call per point: sets who it is for, moves it if needed, approves.
      // A guest's and the couple's points leave the coach's hands here. A
      // declined point is rejected where it sits.
      for (const p of points) {
        if (p.declined) {
          if (p.table === 'couple_focus_points') {
            await rejectCoupleFocusPoint({ fpId: p.id, coupleId: lesson.coupleId, fpName: p.name });
          } else {
            // The row's real owner, not the chip the coach may have moved.
            const owner = (p.ownerAudience ?? p.audience) === 'b' ? lesson.b?.id : lesson.a?.id;
            await rejectPendingFocusPoint({ fpId: p.id, studentId: owner, fpName: p.name });
          }
        } else {
          await setFocusAudience({
            table: p.table,
            id: p.id,
            audience: p.audience,
            approve: true,
            name: p.edited ? p.name : null,
            subtitle: p.edited ? p.subtitle : null,
          });
          approved += 1;
        }
        doneKeys.add(p.key);
      }
      setCoupleLessons((ls) => ls.filter((l) => l.classInputId !== lesson.classInputId));
      setOpenLessonId(null);
    } catch (e) {
      // What went through stays done: the lesson keeps only what is left, with
      // the coach's choices for it.
      setCoupleLessons((ls) => ls.map((l) => (l.classInputId !== lesson.classInputId ? l : {
        ...l,
        points: points.filter((p) => !doneKeys.has(p.key)),
      })));
      Alert.alert(
        doneKeys.size ? 'Not all saved' : 'Could not approve',
        doneKeys.size
          ? `${doneKeys.size} of ${points.length} went through. The rest are still here — try again.`
          : 'Check your connection and try again.',
      );
    } finally {
      if (approved) setDone((d) => ({ ...d, approved: d.approved + approved }));
      busyRef.current = false;
      setCoupleBusy(false);
      loadData();
      refresh();
    }
  };
  if (coupleLesson) {
    return (
      <>
        <CoupleValidateView
          key={coupleLesson.classInputId}
          lesson={coupleLesson}
          busy={coupleBusy}
          backLabel="Action needed"
          onBack={closeCoupleLesson}
          onApprove={approveCoupleLesson}
          onEdit={(point, apply) => setEditingCouplePoint({ point, apply })}
        />
        {!!editingCouplePoint && (
          <FocusPointEditSheet
            visible
            fp={{ ...editingCouplePoint.point, id: editingCouplePoint.point.key }}
            onSave={async (_id, u) => {
              editingCouplePoint.apply({ name: u.name, subtitle: u.subtitle, edited: true });
              setEditingCouplePoint(null);
            }}
            onClose={() => setEditingCouplePoint(null)}
          />
        )}
      </>
    );
  }

  return (
    <View style={s.page}>
      <DomeBackground />
      <View style={{ flex: 1 }}>
        {allClear ? (
          /* ── Nothing left ── */
          <View style={[s.clear, { paddingTop: top, paddingBottom: Math.max(insets.bottom, 34) + 16 }]}>
            <View style={s.top}>
              <BackPill label="Home" onPress={() => navigation.goBack()} />
            </View>
            <View style={s.clearMid}>
              <Svg width={132} height={132} viewBox="0 0 132 132">
                <Defs>
                  <SvgLinearGradient id="acG" x1="0" y1="1" x2="1" y2="0">
                    <Stop offset="0" stopColor="#e8b530" stopOpacity="0.05" />
                    <Stop offset="1" stopColor="#f9df9b" />
                  </SvgLinearGradient>
                </Defs>
                <Circle cx="66" cy="66" r="62" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
                <Circle cx="66" cy="66" r="62" fill="none" stroke="url(#acG)" strokeWidth="3" strokeLinecap="round" />
                <Path d="M44 68l15 15 30-33" fill="none" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
              <Text style={s.clearH}>All clear</Text>
              <Text style={s.clearP}>Your students have everything.</Text>
            </View>
            {(done.approved > 0 || done.answered > 0 || done.merged > 0) && (
              <View style={s.nums}>
                {[['approved', done.approved], ['answered', done.answered], ['merged', done.merged]]
                  .filter(([, n]) => n > 0)
                  .map(([label, n]) => (
                    <DomeCard key={label} tone="cool" style={s.numCard} contentStyle={s.numIn}>
                      <Text style={s.numN}>{n}</Text>
                      <Text style={s.numL}>{label}</Text>
                    </DomeCard>
                  ))}
              </View>
            )}
            <GoldButton
              label="Back to your students"
              onPress={() => navigation.goBack()}
              full
              height={58}
              style={s.cta}
              textStyle={s.ctaT}
            />
          </View>
        ) : (
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={{ paddingTop: top, paddingBottom: insets.bottom + 76 }}
            showsVerticalScrollIndicator={false}
          >
            <View style={s.top}>
              <BackPill label="Home" onPress={() => navigation.goBack()} />
            </View>
            {/* Hero: everything waiting, then what it is */}
            {focusTab ? (
              <NeedYouHead
                total={loadingAny && totalCount === 0 ? '–' : totalCount}
                stats={[
                  [compTodos.plans.length, compTodos.plans.length === 1 ? 'plan to answer' : 'plans to answer'],
                  [lessons.filter((l) => !l.flagged).length, 'to validate'],
                  [lessons.filter((l) => l.flagged).length, 'to check'],
                  [questions.length, questions.length === 1 ? 'question' : 'questions'],
                  [otherCount, 'to tidy up'],
                ]}
              />
            ) : (
            <View style={s.hero}>
              <View style={{ flexShrink: 1 }}>
                <RollNumber
                  value={loadingAny && totalCount === 0 ? '–' : totalCount}
                  style={s.heroN}
                  lineHeight={96}
                  duration={420}
                  allowFontScaling={false}
                />
                <Text style={s.heroL}>need you</Text>
              </View>
              <View style={s.heroSide}>
                {heroStats.map(([n, label], i) => (
                  <React.Fragment key={label}>
                    {i > 0 && <View style={s.heroLine} />}
                    <View style={s.heroStat}>
                      <RollNumber value={n} style={s.heroStatN} lineHeight={30} duration={350} />
                      <Text style={s.heroStatL}>{label}</Text>
                    </View>
                  </React.Fragment>
                ))}
              </View>
            </View>
            )}

            {loadingAny && totalCount === 0 && (
              <Pulse>
                {[0, 1].map((i) => (
                  <View key={i} style={s.skel}>
                    <Bone w="45%" h={12} r={4} style={BONE} />
                    <Bone w="75%" h={22} r={6} style={[BONE, { marginTop: 12 }]} />
                    <Bone w="60%" h={14} r={4} style={[BONE, { marginTop: 10 }]} />
                    <Bone w={150} h={48} r={24} style={[BONE, { marginTop: 18, alignSelf: 'flex-end' }]} />
                  </View>
                ))}
              </Pulse>
            )}

            {/* ── Competitions: a plan waiting for the coach's answer ── */}
            {(compTodos.plans.length > 0 || compIdeas > 0) && (
              <>
                <SectionHead title="Competitions" count={compTodos.plans.length + (compIdeas > 0 ? 1 : 0)} style={s.sectionHead} />
                {compTodos.plans.map((todo) => (
                  <PlanTodoCard key={todo.id} todo={todo} onOpen={() => navigation.navigate('CoachCompetitionPlan', { planId: todo.id })} />
                ))}
                {compIdeas > 0 ? <IdeasTodoCard count={compIdeas} onOpen={() => navigation.navigate('CoachLessonIdeas')} /> : null}
              </>
            )}
            {/* ── A student deleted a competition: nothing to do, the coach is told ── */}
            {deletedShown.length > 0 && (
              <>
                <SectionHead title="Good to know" count={deletedShown.length} style={s.sectionHead} />
                {deletedShown.map((d) => (
                  <DeletedNoticeCard key={d.id} notice={d} onDismiss={() => { setSeenDeleted(new Set([...seenDeleted, d.id])); dismissNotice(d.id).catch(() => {}); }} />
                ))}
              </>
            )}

            {/* ── Focus points to validate ── */}
            {lessons.length > 0 && (
              <View onLayout={onSectionLayout('focus')}>
                <ListHead title="To validate" count={lessons.length} />
                <LessonsToValidate lessons={lessons} onOpen={openLesson} />
              </View>
            )}
            {toValidateAll > lessons.length && (
              <Collapsible
                closing={validateClosing}
                onClosed={() => validateKeys.forEach(finishLeave)}
              >
                <View onLayout={onSectionLayout('focus')}>
                  <SectionHead title="To validate" count={toValidate} style={s.sectionHead} />
                </View>
                <View style={s.stack}>
                {lessonCards.map((l) => (
                  <CoupleLessonCard key={`l-${l.classInputId}`} lesson={l} onPress={() => setOpenLessonId(l.classInputId)} />
                ))}
                {groupAggregates.map((agg) => {
                  const key = agg.shared_group_id || agg.id;
                  return (
                    <ValidateCard
                      key={`g-${key}`}
                      fp={agg}
                      isExpanded={expandedId === `group-${key}`}
                      onToggle={() => expand(`group-${key}`)}
                      studentName={agg._students.length === 1 ? agg._students[0].name : `${agg._students.length} students`}
                      onApprove={() => openApproveForGroup(agg)}
                      onEdit={() => setEditingFp(agg)}
                      onDelete={() => handleReject(agg)}
                      onShowContext={setContextFp}
                      leaving={!!leaving[`g-${key}`]}
                      collapse={leaving[`g-${key}`] === 'gone' && !validateClosing}
                      onGone={() => markGone(`g-${key}`)}
                      onExited={() => finishLeave(`g-${key}`)}
                    />
                  );
                })}
                {soloFPs.map((fp) => (
                  <ValidateCard
                    key={fp.id}
                    fp={fp}
                    isExpanded={expandedId === `fp-${fp.id}`}
                    onToggle={() => expand(`fp-${fp.id}`)}
                    studentName={studentMap[fp.user_id]?.name || 'Student'}
                    onApprove={() => openApproveForSolo(fp)}
                    onEdit={setEditingFp}
                    onDelete={handleReject}
                    onShowContext={setContextFp}
                    leaving={!!leaving[`fp-${fp.id}`]}
                    collapse={leaving[`fp-${fp.id}`] === 'gone' && !validateClosing}
                    onGone={() => markGone(`fp-${fp.id}`)}
                    onExited={() => finishLeave(`fp-${fp.id}`)}
                  />
                ))}
                {pendingCoupleFPs.map((fp) => (
                  <ValidateCard
                    key={`c-${fp.id}`}
                    fp={{ ...fp, group_fp: false }}
                    isExpanded={expandedId === `couple-${fp.id}`}
                    onToggle={() => expand(`couple-${fp.id}`)}
                    studentName={fp.coupleName || 'The couple'}
                    onApprove={() => handleApproveCouple(fp)}
                    onEdit={() => setEditingFp(fp)}
                    onDelete={() => handleRejectCouple(fp)}
                    leaving={!!leaving[`c-${fp.id}`]}
                    collapse={leaving[`c-${fp.id}`] === 'gone' && !validateClosing}
                    onGone={() => markGone(`c-${fp.id}`)}
                    onExited={() => finishLeave(`c-${fp.id}`)}
                  />
                ))}
                </View>
                {bulkCount > 1 && (
                  <GhostButton
                    label={busy ? 'Approving…' : `Approve all ${bulkCount}`}
                    onPress={handleApproveAll}
                    disabled={busy}
                    height={44}
                    style={s.bulk}
                    textStyle={s.bulkT}
                  />
                )}
              </Collapsible>
            )}

            {/* ── Questions students asked ── */}
            {focusTab && questions.length > 0 && (
              <View onLayout={onSectionLayout('questions')}>
                <ListHead title="Questions" count={questions.length} />
                <DomeCard tone="cool" radius={26} style={s.card}>
                  {questions.map((q, i) => {
                    const { text, focusName } = splitFocusTag(q.message);
                    return (
                      <QuestionRow
                        key={q.id}
                        first={i === 0}
                        name={q.studentName}
                        text={text || q.message}
                        when={daysAgoLabel(q.created_at)}
                        onPress={() => {
                          if (q.id !== activeQuestion?.id) setQuestionReply('');
                          setActiveQuestion(q);
                          setQuestionSheetVisible(true);
                        }}
                      >
                        {focusName ? (
                          <Pressable style={({ pressed }) => [s.fpx, pressed && { opacity: 0.6 }]} onPress={() => openQuestionFocus(q, focusName)} hitSlop={{ top: 8, bottom: 8 }} accessibilityRole="button" accessibilityLabel={`About ${focusName}`}>
                            <View style={s.fpxDot} />
                            <Text style={s.fpxT} numberOfLines={1}>{focusName}</Text>
                            <Ionicons name="chevron-forward" size={12} color={Dome.fg3} />
                          </Pressable>
                        ) : null}
                      </QuestionRow>
                    );
                  })}
                </DomeCard>
              </View>
            )}
            {!focusTab && questions.length > 0 && (
              <>
                <View onLayout={onSectionLayout('questions')}>
                  <SectionHead title="Questions" count={questions.length} style={s.sectionHead} />
                </View>
                <DomeCard tone="cool" style={s.card} contentStyle={s.listIn}>
                  {questions.map((q, i) => {
                    const { text, focusName } = splitFocusTag(q.message);
                    return (
                      <View key={q.id}>
                        {i > 0 && <View style={s.sep} />}
                        <Pressable
                          style={({ pressed }) => [s.qRow, pressed && { opacity: 0.75 }]}
                          accessibilityRole="button"
                          accessibilityLabel={`See ${q.studentName}'s question`}
                          onPress={() => {
                            if (q.id !== activeQuestion?.id) setQuestionReply('');
                            setActiveQuestion(q);
                            setQuestionSheetVisible(true);
                          }}
                        >
                          <Initials name={q.studentName} size={40} fontSize={13} rim={0.14} />
                          <View style={s.qBody}>
                            <Text style={s.qT}>{text || q.message}</Text>
                            <Text style={s.qS}>{q.studentName} · {daysAgoLabel(q.created_at)}</Text>
                            {!!focusName && (
                              <Pressable
                                style={({ pressed }) => [s.fpx, pressed && { opacity: 0.6 }]}
                                onPress={() => openQuestionFocus(q, focusName)}
                                hitSlop={{ top: 8, bottom: 8 }}
                                accessibilityRole="button"
                                accessibilityLabel={`About ${focusName}`}
                              >
                                <View style={s.fpxDot} />
                                <Text style={s.fpxT} numberOfLines={1}>{focusName}</Text>
                                <Ionicons name="chevron-forward" size={12} color={Dome.fg3} />
                              </Pressable>
                            )}
                          </View>
                          <View style={s.go}><ArrowUpRight size={12} color="#FFFFFF" /></View>
                        </Pressable>
                      </View>
                    );
                  })}
                </DomeCard>
              </>
            )}

            {/* ── Possible duplicates ── */}
            {mergeRequests.length > 0 && (
              <>
                <View onLayout={onSectionLayout('merge')}>
                  <SectionHead title="Duplicates" count={mergeRequests.length} style={s.sectionHead} />
                </View>
                <View style={s.stack}>
                {mergeRequests.map((mr) => (
                  <MergeCard
                    key={mr.id}
                    mr={mr}
                    studentName={studentMap[mr.student_id]?.name || 'Your student'}
                    onMerge={handleMerge}
                    onKeepBoth={handleRejectMerge}
                    onShowContext={(m, pair) => setComparing({ mr: m, ...pair })}
                  />
                ))}
                </View>
              </>
            )}

            {/* ── Too many focus points at once ── */}
            {reconcileGroups.length > 0 && (
              <>
                <View onLayout={onSectionLayout('reconcile')}>
                  <SectionHead title="Too many focus points" count={reconcileGroups.length} style={s.sectionHead} />
                </View>
                <DomeCard tone="cool" style={s.card} contentStyle={s.listIn}>
                  {reconcileGroups.map((g, i) => {
                    const st = studentMap[g.userId];
                    const total = 1 + g.candidates.length;
                    return (
                      <View key={`${g.userId}:${g.category || 'all'}`}>
                        {i > 0 && <View style={s.sep} />}
                        <Pressable
                          style={({ pressed }) => [s.qRow, pressed && { opacity: 0.75 }]}
                          onPress={() => setReconciling(g)}
                          accessibilityRole="button"
                        >
                          <Initials name={st?.name || 'Student'} size={40} fontSize={13} rim={0.14} />
                          <View style={s.qBody}>
                            <Text style={s.qT} numberOfLines={1}>{st?.name || 'Student'}</Text>
                            <Text style={s.qS} numberOfLines={2}>
                              {total} focus points at once{g.category ? ` in ${g.category === 'ballroom' ? 'Ballroom' : 'Latin'}` : ''}. Keep {g.cap || 3}.
                            </Text>
                          </View>
                          <View style={s.go}><ArrowUpRight size={12} color="#FFFFFF" /></View>
                        </Pressable>
                      </View>
                    );
                  })}
                </DomeCard>
              </>
            )}
          </ScrollView>
        )}
      </View>

      {/* The list fades out under the bottom edge */}
      {!allClear && (
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(5,7,11,0)', 'rgba(5,7,11,0.9)', Dome.bg]}
          locations={[0, 0.66, 1]}
          style={s.fadeBottom}
        />
      )}

      <QuestionSheet
        visible={questionSheetVisible}
        question={activeQuestion}
        studentId={activeQuestion?.student_id}
        studentName={activeQuestion?.studentName}
        focusPoints={[]}
        reply={questionReply}
        onReplyChange={setQuestionReply}
        onClose={() => setQuestionSheetVisible(false)}
        onDone={() => {
          setQuestionSheetVisible(false);
          setQuestions((prev) => prev.filter((x) => x.id !== activeQuestion?.id));
          setActiveQuestion(null);
          setQuestionReply('');
          setDone((d) => ({ ...d, answered: d.answered + 1 }));
          refresh();
        }}
      />

      {!!editingFp && (
        <FocusPointEditSheet
          visible
          fp={editingFp}
          onSave={handleSaveEdit}
          onClose={() => setEditingFp(null)}
          saveLabel="Save & Approve"
        />
      )}

      <RejectFocusSheet
        visible={!!rejectingFp}
        fp={rejectingFp}
        onConfirm={handleConfirmReject}
        onClose={() => setRejectingFp(null)}
      />

      <Modal visible={!!approvingFp} transparent animationType="fade" onRequestClose={() => setApprovingFp(null)}>
        {approvingFp && (
          <ApproveConfirmSheet fp={approvingFp} onConfirm={handleConfirmApprove} onCancel={() => setApprovingFp(null)} />
        )}
      </Modal>

      <ClassContextSheet visible={!!contextFp} fp={contextFp} onClose={() => setContextFp(null)} />

      {!!reconciling && (
          <ReconcileFocusSheet
            visible
            student={{
              name: studentMap[reconciling.userId]?.name || 'Student',
              initials: (studentMap[reconciling.userId]?.name || '?').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase(),
            }}
            coachName={coachName}
            kept={reconciling.kept}
            candidates={reconciling.candidates}
            cap={reconciling.cap || 3}
            onConfirm={async (removedId) => {
              const ok = await runWrite(() => applyReconcile(removedId));
              if (!ok) return;
              setReconciling(null);
              loadReconcile();
              loadData();
              refresh();
            }}
            onClose={() => setReconciling(null)}
          />
      )}

      {/* The focus point a question came from. */}
      <Modal visible={!!focusPopup} transparent animationType="fade" onRequestClose={() => setFocusPopup(null)}>
        {focusPopup && (
          <FocusPopup popup={focusPopup} onClose={() => setFocusPopup(null)} />
        )}
      </Modal>

      {/* The two focus points, read side by side before merging. */}
      <Modal visible={!!comparing} transparent animationType="fade" onRequestClose={() => setComparing(null)}>
        {comparing && (
          <MergeContextSheet
            pair={comparing}
            studentName={studentMap[comparing.mr.student_id]?.name || 'Your student'}
            onClose={() => setComparing(null)}
            onMerge={() => { if (busyRef.current) return; const m = comparing.mr; setComparing(null); handleMerge(m); }}
            onKeepBoth={() => { if (busyRef.current) return; const m = comparing.mr; setComparing(null); handleRejectMerge(m); }}
          />
        )}
      </Modal>
    </View>
  );
}

// ─── A focus point waiting on the coach ──────────────────────────────────────
// Where it came from, whose it is, the cue; the note and drill folded away;
// reject on the left, edit and approve on the right.
function lessonLabel(src, groupFp) {
  const kind = src?.lesson_type === 'group' || src?.lesson_type === 'public' || groupFp
    ? 'Group'
    : src?.lesson_type === 'couple' ? 'Couple' : 'Private';
  const style = Array.isArray(src?.dance) ? src.dance[0] : src?.dance;
  const when = src?.created_at ? dayLabel(src.created_at) : null;
  const head = kind === 'Group' && style ? `${style} group` : kind;
  return [head, when].filter(Boolean).join(' · ');
}

// Approve motion (DC-Motion-Approve, board t = 1.3 s → our t0 = the approval
// landing): a gold rim lights (180 ms) and fades (570 ms); at +550 the card
// slides out right (46 pt, 0.97, fade; 340 ms); at +750 the counts drop
// (onGone) and the card's height folds to nothing (480 ms) so the rows below
// close up; then onExited takes it out of the data.
const LEAVE_DELAY = 120; // the confirm sheet fading off the card
const LEAVE_GONE_AT = 750;
const STACK_GAP = 10; // s.stack

function ValidateCard({ fp, isExpanded, onToggle, studentName, onApprove, onEdit, onDelete, onShowContext, leaving = false, collapse = false, onGone, onExited }) {
  const press = useRef(new Animated.Value(1)).current;
  const rim = useRef(new Animated.Value(0)).current;
  const exit = useRef(new Animated.Value(0)).current;
  const fold = useRef(new Animated.Value(0)).current;
  const heightRef = useRef(0);
  const [foldH, setFoldH] = useState(null);
  const leaveStarted = useRef(false);
  const foldStarted = useRef(false);
  const cbRef = useRef({ onGone, onExited });
  cbRef.current = { onGone, onExited };

  // The Approve pill gives under the finger (0.93), then springs back.
  const pressApprove = () => {
    if (!isReduceMotion()) {
      press.stopAnimation();
      Animated.sequence([
        Animated.timing(press, { toValue: 0.93, duration: 140, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(press, { toValue: 1, duration: 230, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      ]).start();
    }
    onApprove(fp.id);
  };

  useEffect(() => {
    if (!leaving || leaveStarted.current) return;
    leaveStarted.current = true;
    Animated.sequence([
      Animated.delay(LEAVE_DELAY),
      Animated.parallel([
        Animated.sequence([
          Animated.timing(rim, { toValue: 1, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.timing(rim, { toValue: 0, duration: 570, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        ]),
        Animated.sequence([
          Animated.delay(550),
          Animated.timing(exit, { toValue: 1, duration: 340, easing: Easing.bezier(0.5, 0, 0.8, 0.4), useNativeDriver: true }),
        ]),
      ]),
    ]).start();
    const t = setTimeout(() => cbRef.current.onGone?.(), LEAVE_DELAY + LEAVE_GONE_AT);
    return () => clearTimeout(t);
  }, [leaving, rim, exit]);

  useEffect(() => {
    if (!collapse || foldStarted.current) return;
    foldStarted.current = true;
    const h = heightRef.current;
    if (!h) { cbRef.current.onExited?.(); return; }
    setFoldH(h);
    Animated.timing(fold, { toValue: 1, duration: 480, easing: Easing.bezier(0.4, 0, 0.2, 1), useNativeDriver: false })
      .start(({ finished }) => { if (finished) cbRef.current.onExited?.(); });
  }, [collapse, fold]);

  useEffect(() => () => {
    press.stopAnimation(); rim.stopAnimation(); exit.stopAnimation(); fold.stopAnimation();
  }, [press, rim, exit, fold]);

  const hoursLeft = fp.coach_review_deadline
    ? Math.max(0, Math.ceil((new Date(fp.coach_review_deadline) - Date.now()) / 3600000))
    : null;
  const left = hoursLeft == null ? null
    : hoursLeft === 0 ? 'publishing now'
    : hoursLeft < 24 ? `${hoursLeft}h left`
    : `${Math.round(hoursLeft / 24)}d left`;

  const src = Array.isArray(fp.source_class_input) ? fp.source_class_input[0] : fp.source_class_input;
  const isGroup = src?.lesson_type === 'public' || src?.lesson_type === 'group' || !!fp.group_fp;

  // The student's own words on this focus, when the lesson's AI kept them.
  const fpNameLower = fp.name?.trim().toLowerCase();
  const studentNote = isGroup
    ? null
    : src?.ai_primary_focus && fpNameLower && src.ai_primary_focus.trim().toLowerCase() === fpNameLower
      ? src?.practice_point_1
      : src?.ai_secondary_focus && fpNameLower && src.ai_secondary_focus.trim().toLowerCase() === fpNameLower
        ? src?.practice_point_2
        : src?.practice_point_1 || null;

  const meta = [(studentName || '').trim(), lessonLabel(src, fp.group_fp)].filter(Boolean).join(' · ');
  // The dancer sent it back: "I'm not sure this one is mine" (no deadline —
  // it waits for the coach).
  const unsure = fp.student_flag === 'unsure';
  const hasFold = !!studentNote || !!fp.drill || !!fp.context || !!onShowContext;

  // Folding: height to 0 and the stack's 10 pt gap pulled back with it.
  const foldStyle = foldH == null ? null : {
    height: fold.interpolate({ inputRange: [0, 1], outputRange: [foldH, 0] }),
    marginBottom: fold.interpolate({ inputRange: [0, 1], outputRange: [0, -STACK_GAP] }),
    overflow: 'hidden',
  };
  const exitStyle = leaving ? {
    opacity: exit.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
    transform: [
      { translateX: exit.interpolate({ inputRange: [0, 1], outputRange: [0, 46] }) },
      { scale: exit.interpolate({ inputRange: [0, 1], outputRange: [1, 0.97] }) },
    ],
  } : null;

  return (
    <Animated.View style={foldStyle} onLayout={(e) => { heightRef.current = e.nativeEvent.layout.height; }}>
    <Animated.View style={exitStyle} pointerEvents={leaving ? 'none' : 'auto'}>
    <DomeCard tone="warm" style={s.vCard} contentStyle={s.vIn}>
      {unsure && (
        <View style={s.unsure}>
          <View style={s.unsureDot} />
          <Text style={s.unsureT}>Not sure it's theirs</Text>
        </View>
      )}
      <Text style={s.vMeta} numberOfLines={2}>
        {meta}
        {!!left && !unsure && <Text style={s.vLeft}>{`  ·  ${left}`}</Text>}
      </Text>
      <Text style={s.vName}>{fp.name}</Text>
      {!!fp.subtitle && <Text style={s.vCue}>{fp.subtitle}</Text>}

      {hasFold && (
        <View style={s.fold}>
          <Pressable onPress={onToggle} style={s.foldBtn} hitSlop={{ top: 10, bottom: 10 }} accessibilityRole="button"
            accessibilityState={{ expanded: !!isExpanded }}>
            <Ionicons name={isExpanded ? 'chevron-down' : 'chevron-forward'} size={13} color={Dome.link} />
            <Text style={s.foldT}>Note and drill</Text>
          </Pressable>
          {isExpanded && (
            <View style={s.foldIn}>
              {!!fp.context && (
                <View>
                  <Text style={s.dt}>What happened</Text>
                  <Text style={s.dd}>{fp.context}</Text>
                </View>
              )}
              {!!studentNote && (
                <View>
                  <Text style={s.dt}>Student's note</Text>
                  <Text style={s.dd}>{studentNote}</Text>
                </View>
              )}
              {!!fp.drill && (
                <View>
                  <Text style={s.dt}>Drill</Text>
                  <Text style={s.dd}>{fp.drill}</Text>
                </View>
              )}
              {!!src && !!onShowContext && (
                <TouchableOpacity onPress={() => onShowContext(fp)} activeOpacity={0.7} accessibilityRole="button">
                  <Text style={s.ddLink}>Open the lesson</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      )}

      <View style={s.vAct}>
        <TouchableOpacity style={s.reject} activeOpacity={0.7} onPress={() => onDelete(fp)}
          accessibilityRole="button" accessibilityLabel="Reject this focus point">
          <Ionicons name="close" size={20} color={Dome.fg1} />
        </TouchableOpacity>
        <View style={s.vActR}>
          <GhostButton label="Edit" onPress={() => onEdit(fp)} height={48} style={s.edit} accessibilityLabel="Edit this focus point" />
          <Animated.View style={{ transform: [{ scale: press }] }}>
          <GoldButton
            label="Approve"
            icon={<CheckIcon />}
            onPress={pressApprove}
            height={48}
            style={s.approve}
            textStyle={s.approveT}
          />
          </Animated.View>
        </View>
      </View>
    </DomeCard>
    {leaving && <Animated.View pointerEvents="none" style={[s.vRim, { opacity: rim }]} />}
    </Animated.View>
    </Animated.View>
  );
}

// ─── A couple lesson waiting for "who is each one for?" ──────────────────────
function CoupleLessonCard({ lesson, onPress }) {
  const first = (n) => (n || '').trim().split(/\s+/)[0] || n;
  const n = lesson.points?.length || 0;
  const toCheck = (lesson.points || []).filter(pointToCheck).length;
  const when = lesson.date ? dayLabel(lesson.date) : null;
  const head = [`${first(lesson.a?.name)} & ${first(lesson.b?.name)}`, lesson.dance ? `${lesson.dance} couple` : 'Couple', when]
    .filter(Boolean).join(' · ');
  return (
    <DomeCard tone="warm" style={s.vCard} contentStyle={s.lIn} onPress={onPress}
      accessibilityLabel={`${head}. ${n} focus point${n === 1 ? '' : 's'}: who is each one for?`}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.vMeta} numberOfLines={2}>{head}</Text>
        <Text style={s.vName}>Who is each one for?</Text>
        <Text style={s.vCue}>
          {`${n} focus point${n === 1 ? '' : 's'}`}
          {toCheck > 0 ? <Text style={s.lCheck}>{`  ·  ${toCheck} to check`}</Text> : null}
        </Text>
      </View>
      <View style={s.go}><ArrowUpRight size={12} color="#FFFFFF" /></View>
    </DomeCard>
  );
}

function CheckIcon() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={Dome.onGold} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M5 12.5l4.5 4.5L19 7.5" />
    </Svg>
  );
}

// ─── Two focus points that may be one ────────────────────────────────────────
function whereFrom(fp) {
  if (!fp) return '';
  const kind = fp.group_fp ? 'Group' : 'Private';
  const style = Array.isArray(fp.dance) ? fp.dance[0] : fp.dance;
  const head = fp.group_fp && style ? `${style} group` : kind;
  return [head, fp.created_at ? dayLabel(fp.created_at) : null].filter(Boolean).join(' · ');
}

function practiceLine(fp) {
  const times = fp?.practiceCount ?? 0;
  const minutes = fp?.practiceMinutes ?? 0;
  if (!times) return { text: 'Never practised', ratio: 0 };
  return { text: `Practised ${times}×${minutes ? ` · ${minutes} min` : ''}`, ratio: Math.min(1, times / 3) };
}

function MergeMini({ fp, isNew }) {
  const { text, ratio } = practiceLine(fp);
  return (
    <View style={s.mini}>
      <View style={s.miniTop}>
        <Text style={s.miniTag} numberOfLines={1}>{whereFrom(fp)}</Text>
        {isNew && <Text style={s.miniNew}>New</Text>}
      </View>
      <Text style={s.miniName} numberOfLines={2}>{fp?.name || '–'}</Text>
      {!!fp?.subtitle && <Text style={s.miniP} numberOfLines={2}>{fp.subtitle}</Text>}
      <View style={s.track}>
        <View style={s.trackBar}><View style={[s.trackFill, { width: `${ratio * 100}%` }]} /></View>
        <Text style={s.trackT}>{text}</Text>
      </View>
    </View>
  );
}

function MergeCard({ mr, studentName, onMerge, onKeepBoth, onShowContext }) {
  const a = mr.focusA;
  const b = mr.focusB;
  const olderFirst = a && b && new Date(a.created_at) <= new Date(b.created_at);
  const existing = olderFirst ? a : b;
  const incoming = olderFirst ? b : a;
  return (
    <DomeCard tone="cool" style={s.vCard} contentStyle={s.mIn}>
      <View style={s.mHead}>
        <Initials name={studentName} size={28} />
        <Text style={s.mName} numberOfLines={1}>{studentName || 'Your student'}</Text>
        {!!onShowContext && (
          <TouchableOpacity onPress={() => onShowContext(mr, { existing, incoming })} activeOpacity={0.6}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 8 }} accessibilityRole="button">
            <Text style={DomeText.link}>Context</Text>
          </TouchableOpacity>
        )}
      </View>
      <Text style={s.mQ}>Two names for one idea?</Text>
      <View style={{ gap: 8, marginTop: 12 }}>
        <MergeMini fp={existing} />
        <MergeMini fp={incoming} isNew />
      </View>
      <View style={s.mAct}>
        <GhostButton label="Keep both" onPress={() => onKeepBoth(mr)} height={48} style={s.edit} />
        <GoldButton label="Merge" onPress={() => onMerge(mr)} height={48} style={s.approve} textStyle={s.approveT} />
      </View>
    </DomeCard>
  );
}

// ─── The focus point behind a question ──────────────────────────────────────
function SheetClose({ onPress }) {
  return (
    <TouchableOpacity style={s.popCl} onPress={onPress} activeOpacity={0.8}
      hitSlop={{ top: 7, bottom: 7, left: 7, right: 7 }}
      accessibilityRole="button" accessibilityLabel="Close">
      <Ionicons name="close" size={16} color={Dome.fg1} />
    </TouchableOpacity>
  );
}

function FocusPopup({ popup, onClose }) {
  const ctx = popup.ctx;
  const fp = ctx?.focus || null;
  const lesson = ctx?.lesson || null;
  const rows = !ctx
    ? []
    : [
        fp?.tier ? ['Tier', TIER_LABEL[fp.tier] || 'Focus point'] : null,
        ['Practice', ctx.done > 0 ? `${ctx.done} of ${ctx.target} sessions done` : 'No practice yet'],
        lesson ? ['Set in', `${lesson.title || lesson.dance || 'A lesson'} · ${dateLabel(lesson.created_at)}`] : null,
        fp?.subtitle ? ['The cue', fp.subtitle] : null,
        fp?.drill ? ['Drill', fp.drill] : null,
      ].filter(Boolean);

  return (
    <Pressable style={s.popBack} onPress={onClose}>
      <Pressable style={s.popBox} onPress={() => {}}>
        <View style={s.handle} />
        <Text style={s.popH}>{fp?.name || popup.name}</Text>
        <SheetClose onPress={onClose} />

        {!ctx ? (
          <View style={{ paddingVertical: 30, alignItems: 'center' }}><ActivityIndicator color={Dome.gold} /></View>
        ) : !fp ? (
          <Text style={s.popNote}>“{popup.name}” isn’t on their plan any more.</Text>
        ) : (
          <View style={s.sh}>
            {rows.map(([dt, dd], i) => (
              <View key={dt} style={i > 0 && s.shRow}>
                <Text style={s.shDt}>{dt}</Text>
                <Text style={s.shDd}>{dd}</Text>
              </View>
            ))}
          </View>
        )}
      </Pressable>
    </Pressable>
  );
}

const TIER_LABEL = { critical: 'Critical focus', important: 'Important focus', supporting: 'Supporting focus' };

// ─── The two focus points, read side by side ────────────────────────────────
function MergeContextSheet({ pair, studentName, onClose, onMerge, onKeepBoth }) {
  const { existing, incoming } = pair;
  const Section = ({ fp, isNew, rows }) => (
    <View style={s.sh}>
      <View style={s.hh}>
        <View style={s.hhDot} />
        <Text style={s.hhT} numberOfLines={2}>{fp?.name || '–'}</Text>
        {isNew && <Text style={s.hhNew}>New</Text>}
      </View>
      {rows.map(([dt, dd]) => (
        <View key={dt} style={s.shRow}>
          <Text style={s.shDt}>{dt}</Text>
          <Text style={s.shDd}>{dd}</Text>
        </View>
      ))}
    </View>
  );
  const first = (studentName || 'Your student').split(' ')[0];
  const practice = (fp) => (fp?.practiceCount
    ? `${fp.practiceCount} session${fp.practiceCount === 1 ? '' : 's'}${fp.practiceMinutes ? ` · ${fp.practiceMinutes} min` : ''}`
    : 'Never practised');

  return (
    <Pressable style={s.popBack} onPress={onClose}>
      <Pressable style={s.popBox} onPress={() => {}}>
        <View style={s.handle} />
        <Text style={s.popH}>Same idea?</Text>
        <SheetClose onPress={onClose} />

        <ScrollView style={{ flexGrow: 0 }} showsVerticalScrollIndicator={false}>
          <Section
            fp={existing}
            rows={[
              ['Set in', existing?.created_at ? dateLabel(existing.created_at) : '–'],
              ['Practice', practice(existing)],
              ...(existing?.subtitle ? [['The cue', existing.subtitle]] : []),
              ...(existing?.drill ? [['Drill', existing.drill]] : []),
            ]}
          />
          <Section
            fp={incoming}
            isNew
            rows={[
              ['Set in', incoming?.created_at ? dateLabel(incoming.created_at) : '–'],
              ['Practice', practice(incoming)],
              ...(incoming?.subtitle ? [['The cue', incoming.subtitle]] : []),
              ...(incoming?.drill ? [['Drill', incoming.drill]] : []),
            ]}
          />

          <Text style={s.popNote}>
            {first} keeps <Text style={s.popNoteB}>{existing?.name}</Text>
            {existing?.practiceMinutes ? ` and its ${existing.practiceMinutes} min of practice` : ''}; the new cue is added to it.
          </Text>
        </ScrollView>

        <View style={s.popAct}>
          <GhostButton label="Keep both" onPress={onKeepBoth} height={52} style={{ flex: 1, justifyContent: 'center' }} />
          <GoldButton label="Merge" onPress={onMerge} height={52} style={{ flex: 1 }} full />
        </View>
      </Pressable>
    </Pressable>
  );
}

const BONE = { backgroundColor: 'rgba(255,255,255,0.08)' };

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: Dome.bg },
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Dome.side, height: 44 },

  hero: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 16,
    paddingTop: 30,
    paddingLeft: Dome.textSide,
    paddingRight: 24,
    paddingBottom: 6,
  },
  heroN: { fontFamily: DomeType.numeric, fontSize: 84, lineHeight: 96, marginBottom: -20, letterSpacing: -4, color: Dome.fg1 },
  heroL: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, letterSpacing: 0.3, color: Dome.fg2, marginTop: 4, marginLeft: 5 },
  heroSide: { gap: 10, paddingBottom: 2, minWidth: 110 },
  heroStat: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'flex-end', gap: 8 },
  heroStatN: { fontFamily: Fonts.medium, fontSize: 26, lineHeight: 30, color: Dome.fg1 },
  heroStatL: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  heroLine: { height: 1, backgroundColor: 'rgba(255,255,255,0.16)' },

  // The design's h2 is 17px at line-height normal (21.4) against the kit's 22.
  sectionHead: { paddingTop: 26, paddingBottom: 9.4 },
  card: { marginHorizontal: Dome.side },
  stack: { gap: STACK_GAP },
  listIn: { paddingVertical: 5 }, // 4pt + the card's 1pt rim

  skel: { marginHorizontal: Dome.side, marginTop: 26, borderRadius: Dome.radiusCard, borderWidth: 1, borderColor: Dome.rowLine, paddingTop: 20, paddingBottom: 18, paddingLeft: 22, paddingRight: 18 },

  // To validate
  vCard: { marginHorizontal: Dome.side },
  vIn: { paddingTop: 21, paddingBottom: 19, paddingLeft: 23, paddingRight: 19 }, // + the 1pt rim
  vMeta: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  vLeft: { color: Dome.gold },
  unsure: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  unsureDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: '#FF6B5E' },
  unsureT: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: '#FF6B5E' },
  lIn: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 21, paddingBottom: 19, paddingLeft: 23, paddingRight: 19 },
  lCheck: { color: '#FF6B5E' },
  vName: { fontFamily: Fonts.medium, fontSize: 22, lineHeight: 27, color: Dome.fg1, marginTop: 4 },
  vCue: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2, marginTop: 6 },
  fold: { marginTop: 14 },
  foldBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 24 },
  foldT: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  foldIn: { paddingTop: 12, gap: 12 },
  dt: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  dd: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg1, marginTop: 2 },
  ddLink: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.gold },
  vAct: { marginTop: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  vActR: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  reject: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: Dome.ghostFill, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  edit: { paddingLeft: 20, paddingRight: 20, borderColor: 'rgba(255,255,255,0.42)' },
  approve: { shadowOpacity: 0.5 },
  approveT: { letterSpacing: 0 },
  // The gold rim an approved card lights before it leaves.
  vRim: {
    position: 'absolute', top: -1, bottom: -1, left: Dome.side - 1, right: Dome.side - 1,
    borderRadius: Dome.radiusCard + 1, borderWidth: 1.5, borderColor: '#f9df9b',
    shadowColor: '#f9df9b', shadowOpacity: 0.5, shadowRadius: 11, shadowOffset: { width: 0, height: 0 },
  },
  bulk: { alignSelf: 'flex-start', marginLeft: Dome.side, marginTop: 12, paddingLeft: 18, paddingRight: 18, borderColor: 'rgba(255,255,255,0.42)' },
  bulkT: { fontSize: 15 },

  // Questions
  qRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingLeft: 21, paddingRight: 17 },
  sep: { height: 1, marginLeft: 75, backgroundColor: Dome.hairline },
  qBody: { flex: 1, minWidth: 0 },
  qT: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  qS: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 3 },
  fpx: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 6, alignSelf: 'flex-start', maxWidth: '100%' },
  fpxDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: Dome.gold },
  fpxT: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.link },
  go: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },

  // Duplicates
  mIn: { paddingTop: 19, paddingBottom: 19, paddingLeft: 21, paddingRight: 19 },
  mHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mName: { flex: 1, minWidth: 0, fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  mQ: { fontFamily: Fonts.medium, fontSize: 22, lineHeight: 27, color: Dome.fg1, marginTop: 12 },
  mini: { borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.25)', borderWidth: 1, borderColor: Dome.rowLine, paddingVertical: 12, paddingHorizontal: 14, gap: 4 },
  miniTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  miniTag: { flex: 1, minWidth: 0, fontFamily: Fonts.regular, fontSize: 13, lineHeight: 17, color: Dome.fg2 },
  miniNew: { fontFamily: Fonts.medium, fontSize: 13, color: Dome.gold },
  miniName: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  miniP: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  track: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  trackBar: { width: 42, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.16)', overflow: 'hidden' },
  trackFill: { height: 3, borderRadius: 2, backgroundColor: Dome.gold },
  trackT: { flex: 1, minWidth: 0, fontFamily: Fonts.regular, fontSize: 13, color: Dome.fg2 },
  mAct: { marginTop: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },

  fadeBottom: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 130 },

  // Nothing left
  clear: { flex: 1 },
  clearMid: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Dome.textSide },
  clearH: { fontFamily: Fonts.medium, fontSize: 34, lineHeight: 40, letterSpacing: -0.4, color: Dome.fg1, marginTop: 28 },
  clearP: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 22, color: Dome.fg2, marginTop: 8, textAlign: 'center' },
  nums: { flexDirection: 'row', gap: 10, paddingHorizontal: Dome.side },
  numCard: { flex: 1, height: 92 },
  numIn: { flex: 1, justifyContent: 'space-between', paddingTop: 17, paddingBottom: 17, paddingHorizontal: 21 },
  numN: { fontFamily: Fonts.medium, fontSize: 26, lineHeight: 30, color: Dome.fg1 },
  numL: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 19, color: Dome.fg2 },
  cta: { marginHorizontal: Dome.side, marginTop: 16, alignSelf: 'auto', shadowOpacity: 0.45, shadowRadius: 15, shadowOffset: { width: 0, height: 14 } },
  ctaT: { fontSize: 18, letterSpacing: 0 },

  // Sheets
  popBack: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  popBox: {
    backgroundColor: Dome.glassBottom,
    borderTopLeftRadius: Dome.radiusCard,
    borderTopRightRadius: Dome.radiusCard,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: Dome.border,
    paddingHorizontal: Dome.side,
    paddingTop: 10,
    paddingBottom: 34,
    maxHeight: '86%',
  },
  handle: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.22)', marginBottom: 18 },
  popH: { fontFamily: Fonts.medium, fontSize: 24, lineHeight: 30, letterSpacing: -0.2, color: Dome.fg1, paddingHorizontal: 6, paddingRight: 52 },
  popCl: {
    position: 'absolute', top: 26, right: 16, width: 32, height: 32, borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center',
  },
  sh: { borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.04)', borderWidth: 1, borderColor: Dome.rowLine, paddingVertical: 14, paddingHorizontal: 16, marginTop: 14 },
  shRow: { marginTop: 10 },
  hh: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  hhDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: Dome.gold },
  hhT: { flex: 1, minWidth: 0, fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  hhNew: { fontFamily: Fonts.medium, fontSize: 13, color: Dome.gold },
  shDt: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  shDd: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg1, marginTop: 2 },
  popNote: { marginTop: 14, padding: 14, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.05)', fontFamily: Fonts.regular, fontSize: 14, lineHeight: 20, color: Dome.link },
  popNoteB: { fontFamily: Fonts.medium, color: Dome.fg1 },
  popAct: { flexDirection: 'row', gap: 10, marginTop: 16 },
});
