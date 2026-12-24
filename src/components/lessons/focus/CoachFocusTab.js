// The coach's lesson page for a coach who has the Focus points tab (design page 13):
// the compact head, Summary / Focus points / Notes, and — in a group lesson —
// attendance behind the button top right. Loads the points, does the writing,
// and stops the coach who leaves with everything approved but nothing sent.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Alert } from 'react-native';
import { useFocusEffect, usePreventRemove } from '@react-navigation/native';
import { Segmented } from '../../dome';
import { Dome } from '../../../theme/dome';
import { supabase } from '../../../services/supabase/client';
import { Pulse } from '../../GroupSwitchSkeleton';
import { getMyStudents } from '../../../storage/coachStorage';
import {
  approveGroup, editPoint, firstName, getCoachLessonFocus, isPresent, removePoint, resolvePoint, sendLesson, setAttendance,
} from '../../../services/lessons/focusTab';
import LessonHeader from './LessonHeader';
import CoachFocusPanel from './CoachFocusPanel';
import AttendanceSheet, { AttendanceButton } from './AttendanceSheet';
import { NotSentPopup, Retry } from './sheets';
import { recipients } from './focusLogic';
import { VideosButton, usePointVideoActions, usePointVideos } from '../../video/PointVideo';

const NONE = [];
const BONE = { backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 26, marginHorizontal: Dome.side };

// detail: getCoachClassDetail(). reload(): refetches it. onChanged(): the
// coach's counts elsewhere (Home, Action needed) are out of date.
// children(tab, by): what Summary and Notes show; by: who gave the lesson and
// when, once the head has no room for it.
export default function CoachFocusTab({ navigation, detail, reload, onChanged, title, meta, backLabel, initialTab, notesCount, children }) {
  const [tab, setTab] = useState(initialTab || 'focus');
  const [lesson, setLesson] = useState(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attOpen, setAttOpen] = useState(false);
  const [students, setStudents] = useState(null);
  const busyRef = useRef(false);
  const [coachName, setCoachName] = useState('');
  useEffect(() => {
    supabase.auth.getSession()
      .then(({ data }) => supabase.from('users').select('name').eq('id', data?.session?.user?.id).maybeSingle())
      .then(({ data }) => setCoachName(firstName(data?.name)))
      .catch(() => {});
  }, []);

  const load = useCallback(async (d) => {
    try {
      setLesson(await getCoachLessonFocus(d));
      setFailed(false);
    } catch (e) {
      console.warn('[CoachFocusTab] load failed:', e?.message);
      setFailed(true);
    }
  }, []);
  useFocusEffect(useCallback(() => { load(detail); }, [load, detail]));

  // One write at a time; the page shows what the server holds afterwards,
  // also when the write failed.
  const run = useCallback(async (fn, failTitle) => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    let ok = false;
    try {
      await fn();
      ok = true;
    } catch (e) {
      Alert.alert(failTitle, e?.message && !/fetch|network/i.test(e.message) ? e.message : 'Check your connection and try again.');
    }
    await load(detail);
    busyRef.current = false;
    setBusy(false);
    if (ok) onChanged?.();
    return ok;
  }, [detail, load, onChanged]);

  const attendees = detail.attendees || [];
  const present = attendees.filter(isPresent).length;
  const group = lesson?.kind === 'group';

  const actions = {
    approve: (g) => run(() => approveGroup(lesson, g), 'Could not approve'),
    send: () => {
      if (group && !present) {
        Alert.alert('Nobody is marked present', 'Mark who was there first: only they get the focus points.', [
          { text: 'Cancel', style: 'cancel' }, { text: 'Open attendance', onPress: () => setAttOpen(true) },
        ]);
        return Promise.resolve(false);
      }
      return run(() => sendLesson(lesson), 'Could not send');
    },
    resolve: (p, audience) => run(() => resolvePoint(p, audience), 'Could not save'),
    edit: (p, v) => run(() => editPoint(p, v), 'Could not save'),
    remove: (p) => Alert.alert('Remove this point?', `“${p.name}” goes away for you and for ${p.audience === 'group' ? 'the group' : 'the dancer'}.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => run(() => removePoint(p), 'Could not remove') },
    ]),
  };

  // Everything approved, nothing sent: ask before leaving, whatever the way out.
  const [leaving, setLeaving] = useState(null); // the blocked navigation action
  const ready = !!lesson && lesson.points.length > 0
    && lesson.points.every((p) => p.state === 'approved' || p.state === 'sent') && lesson.points.some((p) => p.state === 'approved')
    && (!group || present > 0);
  const [free, setFree] = useState(false);
  usePreventRemove(ready && !free, ({ data }) => setLeaving(data.action));
  useEffect(() => {
    if (!free || !leaving) return;
    const action = leaving;
    setLeaving(null);
    navigation.dispatch(action);
  }, [free]); // eslint-disable-line react-hooks/exhaustive-deps

  const markAttendance = (ids, value) => run(async () => { await setAttendance(detail.class.id, ids, value); await reload(); }, 'Could not save');

  // The lesson's videos (design page 14): the camera count in the head, and the
  // play button of the points they show.
  const pv = usePointVideos(detail.class.id, lesson?.points || NONE);
  const scope = !lesson ? null : group ? { group: true } : lesson.kind === 'couple' ? { coupleId: lesson.coupleId } : { studentId: lesson.a.id };
  const video = usePointVideoActions({ classId: detail.class.id, scope, pv, coach: true });
  const filmed = pv.videos.length > 0;
  const openVideos = () => navigation.navigate('Videos', {
    classId: detail.class.id, coach: true, scope, name: group ? 'Group classes' : [lesson?.a?.name, lesson?.b?.name].filter(Boolean).join(' & '),
  });

  const n = lesson?.points.length || 0;
  const isGroupLesson = !['couple', 'private', null, undefined].includes(detail.class.lesson_type);
  return (
    <>
      <LessonHeader
        title={title}
        coachName={coachName}
        meta={filmed ? null : meta}
        backLabel={backLabel}
        onBack={() => navigation.goBack()}
        right={filmed ? (
          <VideosButton count={pv.videos.length} onPress={openVideos} attendance={isGroupLesson ? `${present}/${attendees.length}` : null} onAttendance={() => setAttOpen(true)} />
        ) : isGroupLesson ? <AttendanceButton present={present} total={attendees.length} onPress={() => setAttOpen(true)} /> : null}
      />
      <Segmented
        softBadge
        value={tab}
        onChange={setTab}
        style={{ marginHorizontal: Dome.side, marginTop: 15, marginBottom: 14 }}
        options={[
          { key: 'summary', label: 'Summary', flex: 1 },
          { key: 'focus', label: 'Focus points', badge: n ? String(n) : null, flex: 1.35 },
          { key: 'notes', label: 'Notes', badge: notesCount ? String(notesCount) : null, flex: 0.9 },
        ]}
      />
      {tab !== 'focus' ? children(tab, filmed ? { coachName, meta } : null) : lesson ? (
        <CoachFocusPanel lesson={lesson} presentCount={group ? present : 0} actions={actions} busy={busy} video={{ ...video, of: pv.of, any: filmed }} />
      ) : failed ? (
        <Retry onPress={() => { setFailed(false); load(detail); }} />
      ) : (
        <Pulse><View style={[BONE, { height: 177 }]} /><View style={[BONE, { height: 356, marginTop: 12 }]} /></Pulse>
      )}

      {video.node}
      {isGroupLesson ? (
        <AttendanceSheet
          visible={attOpen}
          onClose={() => setAttOpen(false)}
          attendees={attendees}
          isPresent={isPresent}
          students={students}
          onOpenAdd={() => getMyStudents().then((s) => setStudents(s || [])).catch(() => setStudents([]))}
          onMark={(att, value) => markAttendance([att.id], value)}
          onAdd={(ids) => markAttendance(ids, 'yes')}
          busy={busy}
        />
      ) : null}
      <NotSentPopup
        visible={!!leaving && !free}
        names={lesson ? recipients(lesson, present) : { text: '' }}
        busy={busy}
        onClose={() => setLeaving(null)}
        onLeave={() => setFree(true)}
        onSend={async () => { if (await actions.send()) setFree(true); else setLeaving(null); }}
      />
    </>
  );
}
