// The dancer's Focus points tab (design page 13): the same timeline and cards,
// with only what is theirs. In a couple lesson a second line holds the points
// to do together; the partner's own points do not exist here, not even as a count.
import React, { useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { Dome, DomeText } from '../../../theme/dome';
import LessonTimeline from './LessonTimeline';
import FocusCarousel from './FocusCarousel';
import { LockPopup, NotForYouSheet } from './sheets';

const CARD_H = 431;
const FOOT = 57;

// lesson: getStudentLessonFocus(). onTell(point) resolves to true once the
// coach was told. initialKey / initialSheet: dev previews.
export default function StudentFocusPanel({ lesson, coachName, onTell, onInvite, busy, video, initialKey, initialSheet }) {
  const { width, height: winH } = useWindowDimensions();
  const { points, locks, a, b, kind } = lesson;
  const couple = kind === 'couple';
  const [openKey, setOpenKey] = useState(initialKey || points[0]?.key || null);
  const [asking, setAsking] = useState(initialSheet === 'ask' ? points[0] : null);
  const [lock, setLock] = useState(null);
  const [h, setH] = useState(0);
  const card = useRef(null);
  const openIndex = Math.max(0, points.findIndex((p) => p.key === openKey));

  const showTogether = couple && (locks.length > 0 || points.some((p) => p.audience === 'together'));
  const rows = useMemo(() => {
    if (kind === 'group') return [{ key: 'group', group: true, label: 'Group' }];
    const me = { key: couple ? 'a' : 'solo', people: [a], label: 'You' };
    return showTogether ? [me, { key: 'together', people: [a, b], label: 'Together', dashed: b.guest }] : [me];
  }, [kind, couple, showTogether, a, b]);
  const dots = useMemo(() => points.map((p, i) => ({ ...p, n: i + 1, row: p.audience })), [points]);
  const lockDots = useMemo(() => locks.map((l) => ({ ...l, row: 'together' })), [locks]);
  const whoFor = (p) => (p.audience === 'group' ? 'For the group' : p.audience === 'together' ? `Together · with ${b.short}` : 'For you');

  const timelineH = 105 + (rows.length - 1) * 60;
  const cardH = Math.max(190, Math.min(CARD_H + Math.max(0, winH - 844), h ? h - timelineH - 12 - FOOT : CARD_H));

  if (!points.length && !locks.length) {
    return <Text style={s.empty}>No focus points from this lesson yet.</Text>;
  }

  return (
    <View style={{ flex: 1 }} onLayout={(e) => setH(e.nativeEvent.layout.height)}>
      <View ref={card} collapsable={false} style={{ marginHorizontal: Dome.side }}>
        <LessonTimeline
          rows={rows}
          rowGap={60}
          points={dots}
          locks={lockDots}
          openKey={points[openIndex]?.key}
          lockOn={lock?.key}
          onOpen={setOpenKey}
          onLock={(l) => card.current?.measureInWindow((_x, y, _w, ch) => setLock({ key: l.key, at: y + ch + 5 }))}
          durationMin={lesson.durationMin}
          width={width - 2 * Dome.side}
        />
      </View>
      {points.length ? (
        <View style={{ marginTop: 12 }}>
          <FocusCarousel
            role="student"
            points={points}
            openIndex={openIndex}
            onIndex={(i) => setOpenKey(points[i]?.key)}
            height={cardH}
            screenWidth={width}
            whoFor={whoFor}
            onAsk={couple ? setAsking : null}
            coachName={coachName}
            busy={busy}
            hasVideo={video ? (p) => !!video.of(p) : null}
            onPlay={video?.play}
          />
        </View>
      ) : (
        <Text style={s.empty}>{locks.length} to do together. They open when {b.short} joins the app.</Text>
      )}
      <NotForYouSheet point={asking} coachName={coachName} violet={couple} busy={busy} onClose={() => setAsking(null)} onTell={async (p) => { if (await onTell(p)) setAsking(null); }} />
      <LockPopup
        student
        at={lock?.at ?? null}
        count={locks.length}
        partner={b?.short}
        onClose={() => setLock(null)}
        onInvite={onInvite ? () => { setLock(null); setTimeout(onInvite, 250); } : null}
      />
    </View>
  );
}

const s = StyleSheet.create({
  empty: { ...DomeText.bodySecondary, textAlign: 'center', paddingVertical: 32, paddingHorizontal: Dome.textSide },
});
