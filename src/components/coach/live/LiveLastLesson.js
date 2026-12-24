// "Last lesson" opened while a lesson runs (design page 14): the usual lesson
// detail, to read. It lies over the live view, so the recording bar stays and
// back returns to the lesson. The pencil and the three dots only say why not.
import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { DomeBackground, DomeCard, Initials, Segmented } from '../../dome';
import { Dome, DomeText } from '../../../theme/dome';
import { Fonts } from '../../../theme';
import { dayLabel } from '../../../utils/dates';
import { Pulse } from '../../GroupSwitchSkeleton';
import { supabase } from '../../../services/supabase/client';
import { getCoachClassDetail } from '../../../storage/coachStorage';
import { getCoachLessonFocus } from '../../../services/lessons/focusTab';
import LessonHeader from '../../lessons/focus/LessonHeader';
import CoachFocusPanel from '../../lessons/focus/CoachFocusPanel';
import { InfoPopup, Retry } from '../../lessons/focus/sheets';
import LessonSummary from '../../lessons/LessonSummary';
import { isSummaryEmpty, summaryFrom } from '../../lessons/lessonSummaryData';

export default function LiveLastLesson({ classId, title, coachName, onBack, top }) {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let on = true;
    setFailed(false);
    (async () => {
      const [detail, { data: row }] = await Promise.all([
        getCoachClassDetail(classId),
        supabase.from('class_inputs').select('summary_json, class_summary').eq('id', classId).maybeSingle(),
      ]);
      const lesson = await getCoachLessonFocus(detail);
      if (on) setData({ lesson, notes: detail.linkedNotes, date: detail.class.created_at, summary: summaryFrom(row) });
    })().catch(() => { if (on) setFailed(true); });
    return () => { on = false; };
  }, [classId, round]);
  return <LastLessonView data={data} failed={failed} onRetry={() => setRound((r) => r + 1)} title={title} coachName={coachName} onBack={onBack} top={top} />;
}

// data: { lesson, notes, date, summary } | null while loading
export function LastLessonView({ data, failed, onRetry, title, coachName, onBack, top, initialTab = 'summary', initialPopup = false }) {
  const [tab, setTab] = useState(initialTab);
  const [running, setRunning] = useState(initialPopup);
  const locked = () => setRunning(true);
  const n = data?.lesson.points.length || 0;
  return (
    <View style={StyleSheet.absoluteFill}>
      <DomeBackground />
      <View style={{ flex: 1, paddingTop: top }}>
        <LessonHeader title={title} onBack={onBack} backLabel="the lesson" />
        <Segmented
          softBadge
          value={tab}
          onChange={setTab}
          style={{ marginHorizontal: Dome.side, marginTop: 15, marginBottom: 14 }}
          options={[
            { key: 'summary', label: 'Summary', flex: 1 },
            { key: 'focus', label: 'Focus points', badge: n ? String(n) : null, flex: 1.35 },
            { key: 'notes', label: 'Notes', badge: data?.notes.length ? String(data.notes.length) : null, flex: 0.9 },
          ]}
        />
        {failed ? <Retry onPress={onRetry} /> : !data ? (
          <Pulse><View style={v.bone} /><View style={[v.bone, { height: 120, marginTop: 12 }]} /></Pulse>
        ) : tab === 'focus' ? (
          <CoachFocusPanel lesson={data.lesson} locked={locked} />
        ) : (
          <ScrollView style={{ marginTop: -14 }} contentContainerStyle={{ paddingBottom: 140 }} showsVerticalScrollIndicator={false}>
            {tab === 'summary' ? (
              isSummaryEmpty(data.summary) ? <Text style={v.empty}>No summary for this lesson.</Text> : (
                <LessonSummary
                  summary={data.summary}
                  aside={<GivenBy coachName={coachName} date={data.date} />}
                />
              )
            ) : data.notes.length ? (
              <View style={{ gap: 10, marginTop: 16 }}>
                {data.notes.map((note) => (
                  <DomeCard key={note.id} tone="cool" style={{ marginHorizontal: Dome.side }} contentStyle={{ paddingVertical: 18, paddingHorizontal: 21 }} onPress={locked}>
                    <Text style={DomeText.body} numberOfLines={4}>{note.title || note.content || 'Untitled'}</Text>
                  </DomeCard>
                ))}
              </View>
            ) : <Text style={v.empty}>No notes linked to this lesson.</Text>}
          </ScrollView>
        )}
      </View>
      <InfoPopup visible={running} title="A lesson is running" body="You can edit this one once it has ended." onClose={() => setRunning(false)} />
    </View>
  );
}

// Who gave the lesson and when, beside "The lesson".
export function GivenBy({ coachName, date }) {
  return (
    <View style={v.aside}>
      {coachName ? <Initials name={coachName} initials={coachName.slice(0, 2).toUpperCase()} size={18} fontSize={8} rim={0.4} /> : null}
      <Text style={v.asideT} numberOfLines={1}><Text style={v.asideN}>{coachName}</Text>{coachName ? ' · ' : ''}{dayLabel(date)}</Text>
    </View>
  );
}

const v = StyleSheet.create({
  bone: { height: 150, borderRadius: 26, marginHorizontal: Dome.side, backgroundColor: 'rgba(255,255,255,0.08)' },
  empty: { ...DomeText.bodySecondary, textAlign: 'center', paddingVertical: 32, paddingHorizontal: Dome.textSide },
  aside: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  asideT: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 18, color: Dome.fg2 },
  asideN: { fontFamily: Fonts.medium, color: Dome.fg1 },
});
