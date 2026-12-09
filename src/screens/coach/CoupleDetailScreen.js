// ─── Coach ▸ Couple (Dome · DC-CoupleDetail) ────────────────────────────────
// The student page, for two: how ready the couple is for their next lesson
// (the arc, sessions since and minutes left), the focus points they carry, and
// every session since that lesson. Built from StudentDetailScreen's pieces.
// When the partner is a guest (no account) the page is CoupleGuestDetailView
// (DC-Couple-Guest-Detail): no couple or guest points, the app dancer's "not
// sure" points to assign. Its data (coachAudience.getCoupleGuestDetail) is null
// when both dancers have an account: those couples get the page below.

import React, { useCallback, useEffect, useState } from 'react';
import { Text, StyleSheet, Alert } from 'react-native';
import { Fonts } from '../../theme';
import { Dome } from '../../theme/dome';
import { supabase } from '../../services/supabase/client';
import { getCoupleDetail, getCoupleFocusPoints, getCoupleActivity } from '../../storage/coupleStorage';
import { getCoupleGuestDetail, setFocusAudience } from '../../services/couple/coachAudience';
import { useCoachData } from '../../context/CoachDataContext';
import CoupleGuestDetailView from '../../components/couple/coach/CoupleGuestDetail';
import { Pulse, FadeIn } from '../../components/GroupSwitchSkeleton';
import { dayLabel } from '../../components/coach/LessonUI';
import {
  DetailFrame, DetailTop, ReadyArc, Figures, SectionTitle, FocusCard, Timeline, LessonCard, DBone,
} from './StudentDetailScreen';

function pairInitials(a, b, name) {
  const ia = (a?.name || '').trim()[0];
  const ib = (b?.name || '').trim()[0];
  if (ia || ib) return `${ia || ''}${ib || ''}`.toUpperCase();
  const w = (name || '').split(/[\s&]+/).filter(Boolean);
  return ((w[0]?.[0] || '?') + (w[1]?.[0] || '')).toUpperCase();
}

function CoupleSkeleton({ name, onBack }) {
  return (
    <DetailFrame top={<DetailTop onBack={onBack} title={name || 'Couple'} initials={pairInitials(null, null, name)} />}>
      <Pulse style={{ alignItems: 'center', paddingTop: 62, gap: 12 }}>
        <DBone w={140} h={56} r={10} />
        <DBone w={170} h={14} r={5} />
      </Pulse>
      <Pulse style={{ paddingHorizontal: 22, paddingTop: 44 }}>
        <DBone w="100%" h={68} r={8} />
      </Pulse>
      <Pulse style={{ paddingHorizontal: 16, paddingTop: 58 }}>
        <DBone w="100%" h={150} r={28} />
      </Pulse>
    </DetailFrame>
  );
}

export default function CoupleDetailScreen({ route, navigation }) {
  const { coupleId, coupleName } = route?.params || {};
  // Readiness for the same style Home shows it for (the header's group), or
  // the one the caller names — so the % here matches the roster's.
  const { styleCategory } = useCoachData();
  const category = route?.params?.category || styleCategory || null;
  const [detail, setDetail] = useState(null);
  const [fps, setFps] = useState([]);
  const [activity, setActivity] = useState([]);
  const [guest, setGuest] = useState(null); // the guest couple's page, or null
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    const [d, f, a, gd] = await Promise.all([
      getCoupleDetail(coupleId, category).catch(() => null),
      getCoupleFocusPoints(coupleId).catch(() => []),
      getCoupleActivity(coupleId).catch(() => []),
      getCoupleGuestDetail(coupleId).catch(() => null),
    ]);
    setDetail(d); setFps(f); setActivity(a); setGuest(gd); setLoading(false);
  }, [coupleId, category]);

  useEffect(() => { reload(); }, [reload]);

  // The partner's phone writes to these tables too — the page follows along.
  useEffect(() => {
    if (!coupleId) return undefined;
    const ch = supabase
      .channel(`couple-detail-${coupleId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'couple_focus_points', filter: `couple_id=eq.${coupleId}` }, () => reload())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'couple_practice_logs', filter: `couple_id=eq.${coupleId}` }, () => reload())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [coupleId, reload]);

  if (loading) return <CoupleSkeleton name={coupleName} onBack={() => navigation.goBack()} />;

  if (guest) {
    const styleName = guest.category === 'latin' ? 'Latin' : guest.category === 'ballroom' ? 'Ballroom'
      : [detail?.doesLatin && 'Latin', detail?.doesBallroom && 'Ballroom'].filter(Boolean).join(' · ');
    return (
      <CoupleGuestDetailView
        detail={guest}
        title={detail?.name || coupleName}
        styleLabel={styleName}
        readiness={detail?.readiness || null}
        onBack={() => navigation.goBack()}
        onTile={(tab) => navigation.navigate('ActionNeeded', { tab })}
        onLesson={(l) => l.classInputId && navigation.navigate('CoachClassDetail', { classId: l.classInputId })}
        onAudience={async (point, audience) => {
          try {
            await setFocusAudience({ table: point.table, id: point.id, audience, approve: true });
            reload();
          } catch (e) {
            Alert.alert('Not saved', e?.code === 'AUDIENCE_NOT_LIVE' ? 'This is not switched on yet.' : (e?.message || 'Try again.'));
            throw e;
          }
        }}
      />
    );
  }

  const readiness = detail?.readiness || null;
  const hasReadiness = !!readiness;
  const pct = readiness?.percent ?? 0;
  const lastClassDate = readiness?.lastClassDate || null;
  const leader = detail?.dancerA?.isLeader ? detail?.dancerA : detail?.dancerB;
  const leadName = (leader?.name || '').split(' ')[0];
  const styleLabel = [detail?.doesLatin && 'Latin', detail?.doesBallroom && 'Ballroom'].filter(Boolean).join(' · ');

  // Sessions since the lesson that set the current focus points (as readiness counts them).
  const sessions = (activity || []).filter(
    (x) => !lastClassDate || new Date(x.completedAt) >= new Date(lastClassDate),
  );
  const minutes = sessions.reduce((sum, x) => sum + (x.durationMinutes || 0), 0);

  // The carryover first (it has tiers and targets); otherwise what they're on.
  const doneById = {};
  (readiness?.focuses || []).forEach((f) => { doneById[f.focusPointId] = f.done ?? 0; });
  const focusRows = hasReadiness && (readiness.focuses || []).length > 0
    ? readiness.focuses.map((f) => ({
        id: f.focusPointId, name: f.name, tier: f.tier, done: f.done, target: f.target,
        progress: `${f.done ?? 0} of ${f.target ?? 0}`, meta: 'from the last lesson',
      }))
    : (fps || []).slice(0, 6).map((f) => ({
        id: f.id, name: f.name, tier: f.tier, done: doneById[f.id] ?? f.practice_count ?? 0, target: 0,
        progress: `${doneById[f.id] ?? f.practice_count ?? 0}×`, meta: f.subtitle || null,
      }));

  const timeline = sessions.slice(0, 8).map((x) => ({
    key: x.id,
    label: dayLabel(x.completedAt),
    title: x.focusName || 'Couple session',
    detail: [x.durationMinutes ? `${x.durationMinutes} min` : null, x.feeling || x.rating || null]
      .filter(Boolean).join(' · ') || null,
  }));

  return (
    <DetailFrame
      top={(
        <DetailTop
          onBack={() => navigation.goBack()}
          title={detail?.name || coupleName || 'Couple'}
          sub={[styleLabel || null, leadName ? `${leadName} leads` : null].filter(Boolean).join(' · ') || null}
          initials={pairInitials(detail?.dancerA, detail?.dancerB, detail?.name || coupleName)}
        />
      )}
    >
      <FadeIn>
        {/* ── Readiness ── */}
        <ReadyArc percent={hasReadiness ? pct : null} label={hasReadiness ? 'ready for next lesson' : 'no couple lesson logged yet'} />
        <Figures
          left={{ n: sessions.length, unit: '×', label: lastClassDate ? 'since last lesson' : 'logged together' }}
          right={{ n: hasReadiness ? readiness.minutesRemaining : '—', label: 'minutes left' }}
        />

        <SectionTitle
          title="Focus points"
          right={hasReadiness && (readiness.focuses || []).length > 0 ? 'from last lesson' : (fps.length ? 'active' : null)}
        />
        {focusRows.length === 0 ? (
          <Text style={st.empty}>No couple focus points yet. They appear once a couple lesson is processed.</Text>
        ) : (
          <FocusCard rows={focusRows} />
        )}

        <SectionTitle
          title="Practice"
          right={sessions.length > 0 ? `${sessions.length} session${sessions.length === 1 ? '' : 's'}${minutes ? ` · ${minutes} min` : ''}` : null}
        />
        {sessions.length === 0 && !lastClassDate ? (
          <Text style={st.empty}>No couple sessions logged yet.</Text>
        ) : (
          <>
            <Timeline items={timeline} />
            {!!lastClassDate && (
              <LessonCard
                label={`${dayLabel(lastClassDate)} · last lesson together`}
                title="Couple lesson"
                detail={(readiness.focuses || []).length
                  ? `${readiness.focuses.length} focus point${readiness.focuses.length === 1 ? '' : 's'} set`
                  : null}
              />
            )}
          </>
        )}
      </FadeIn>
    </DetailFrame>
  );
}

const st = StyleSheet.create({
  empty: { paddingHorizontal: 22, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2 },
});
