// The dancer's Focus points tab, with its data (design page 13).
import React, { useCallback, useState } from 'react';
import { View, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { supabase } from '../../../services/supabase/client';
import { getPartnerState } from '../../../services/couple/guestPartner';
import { getLessonMinutes, invalidateCache } from '../../../storage/storage';
import { getStudentLessonFocus, tellCoachNotMine } from '../../../services/lessons/focusTab';
import { Pulse } from '../../GroupSwitchSkeleton';
import { Dome } from '../../../theme/dome';
import InviteGuestSheet from '../../couple/InviteGuestSheet';
import StudentFocusPanel from './StudentFocusPanel';
import { Retry } from './sheets';
import { usePointVideoActions } from '../../video/PointVideo';

const BONE = { backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 26, marginHorizontal: Dome.side };

// The lesson's dots and cards. Kept by the page, so its tab can show the count
// and coming back to the tab doesn't load again.
export function useStudentLessonFocus(item, enabled) {
  const [state, setState] = useState({ lesson: null, partner: null, failed: false });
  const load = useCallback(async () => {
    if (!enabled || !item?.id) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const uid = session?.user?.id;
      const couple = !!(item.couple_id || item.lesson_type === 'couple');
      const [{ data: u }, p, minutes] = await Promise.all([
        supabase.from('users').select('name').eq('id', uid).maybeSingle(),
        couple ? getPartnerState().catch(() => null) : null,
        getLessonMinutes([item.id]).catch(() => ({})),
      ]);
      // A lesson from an earlier couple: today's partner was not there.
      const partner = p && p.kind !== 'none' && (!item.couple_id || p.coupleId === item.couple_id)
        ? { name: p.kind === 'guest' ? p.firstName : p.name, isGuest: p.kind === 'guest', inviteCode: p.inviteCode }
        : null;
      const min = minutes[item.id];
      const lesson = await getStudentLessonFocus(item, {
        me: { id: uid, name: u?.name || 'You' }, partner, durationMin: min ? Math.max(1, Math.round(min)) : null,
      });
      setState({ lesson, partner, failed: false });
    } catch (e) {
      console.warn('[StudentFocusTab] load failed:', e?.message);
      setState((s) => ({ ...s, failed: !s.lesson }));
    }
  }, [enabled, item?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useFocusEffect(useCallback(() => { load(); }, [load]));
  return { ...state, load };
}

export default function StudentFocusTab({ focus, coachName, pv }) {
  const { lesson, partner, failed, load } = focus;
  const [busy, setBusy] = useState(false);
  const [inviting, setInviting] = useState(false);
  const video = usePointVideoActions({ classId: lesson?.classId, pv });

  async function tell(point) {
    if (busy) return false;
    setBusy(true);
    try {
      await tellCoachNotMine(point);
      invalidateCache('classInputs');
      return true;
    } catch (e) {
      Alert.alert('Could not send', e?.message && !/fetch|network/i.test(e.message) ? e.message : 'Check your connection and try again.');
      return false;
    } finally {
      await load();
      setBusy(false);
    }
  }

  if (!lesson) {
    if (failed) return <Retry onPress={load} />;
    return <Pulse><View style={[BONE, { height: 165 }]} /><View style={[BONE, { height: 400, marginTop: 12 }]} /></Pulse>;
  }
  return (
    <>
      <StudentFocusPanel lesson={lesson} coachName={coachName || 'Your coach'} onTell={tell} busy={busy} video={{ ...video, of: pv.of }} onInvite={partner?.isGuest && partner.inviteCode ? () => setInviting(true) : null} />
      <InviteGuestSheet visible={inviting} onClose={() => setInviting(false)} firstName={partner?.name} inviteCode={partner?.inviteCode} />
      {video.node}
    </>
  );
}
