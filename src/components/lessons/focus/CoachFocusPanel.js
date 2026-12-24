// The coach's Focus points tab (design page 13): the lesson's timeline, one
// card per point, and one button that approves group by group, then sends.
// Presentational: `actions` does the writing, then the screen reloads and
// passes the new `lesson`.
import React, { useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { Dome, DomeText } from '../../../theme/dome';
import { Fonts } from '../../../theme';
import { FC } from './palette';
import { CheckIcon } from './icons';
import LessonTimeline from './LessonTimeline';
import FocusCarousel from './FocusCarousel';
import { EditPointSheet, PointMenuSheet, WhoForSheet, LockPopup, Gold } from './sheets';
import { VideoBlock } from '../../video/PointVideo';
import { approveLabel, coachStep, nextIndex, recipients, startIndex } from './focusLogic';

const CARD_H = 356;
const FOOT = 120; // pager, button and the space under it, below the cards
const SMALL = 560; // under this much room (iPhone SE), everything closes up a little
const FOOT_LIVE = 208; // the recording bar instead of the button
const SHEET_OUT = 280; // let one sheet leave before the next one comes

// lesson: getCoachLessonFocus(). actions: { approve(group), send(),
// resolve(point, audience), edit(point, values), remove(point) } — each
// resolves to true once saved. locked(): the points are only to read (a lesson
// is running); it is called instead of any action. video: usePointVideoActions
// with of(point) and any (the lesson has videos). initialKey / initialSheet: dev previews.
export default function CoachFocusPanel({ lesson, presentCount, actions, busy, locked, video, initialKey, initialSheet, initialPick }) {
  const { width, height: winH } = useWindowDimensions();
  const { points, a, b, locks } = lesson;
  const [openKey, setOpenKey] = useState(() => initialKey || points[startIndex(points)]?.key || null);
  const first = initialSheet ? points.find((p) => p.key === openKey) : null;
  const [editing, setEditing] = useState(initialSheet === 'edit' ? first : null);
  const [menu, setMenu] = useState(initialSheet === 'menu' ? first : null);
  const [who, setWho] = useState(initialSheet === 'who' ? first : null);
  const [lock, setLock] = useState(null); // { key, at }
  const [h, setH] = useState(0);
  const card = useRef(null);

  // A moved point can come back with a new key: stay where the coach was.
  const lastIndex = useRef(0);
  const found = points.findIndex((p) => p.key === openKey);
  const openIndex = found >= 0 ? found : Math.min(lastIndex.current, Math.max(0, points.length - 1));
  lastIndex.current = openIndex;
  const open = (i) => setOpenKey(points[i]?.key || null);

  const rows = useMemo(() => {
    if (lesson.kind === 'group') return [{ key: 'group', group: true, label: 'Group' }];
    if (lesson.kind === 'solo') return [{ key: 'solo', people: [a], label: a.short }];
    return [
      { key: 'a', people: [a], label: a.short },
      { key: 'b', people: [b], label: b.short, note: b.guest ? 'guest' : null, dashed: b.guest },
    ];
  }, [lesson.kind, a, b]);
  const dots = useMemo(() => points.map((p, i) => ({ ...p, n: i + 1, row: p.audience === 'together' ? 'bridge' : p.audience })), [points]);
  const lockDots = useMemo(() => locks.map((l) => ({ ...l, row: 'bridge' })), [locks]);

  const whoFor = (p) => {
    if (p.state === 'red') return p.flaggedBy ? `${p.flaggedBy}: “not for me”` : 'Not sure who it is for';
    if (p.audience === 'together') return 'Together';
    if (p.audience === 'group') return 'For the group';
    return `For ${p.audience === 'b' ? b.short : a.short}`;
  };
  const resolveOptions = lesson.kind === 'couple'
    ? [{ key: 'a', label: a.short }, { key: 'together', label: 'Together' }, { key: 'b', label: b.short }]
    : a ? [{ key: 'solo', label: `Keep for ${a.short}` }] : [];

  const step = coachStep(points, openIndex);
  const to = recipients(lesson, presentCount);

  async function approve() {
    const { group } = step;
    if (!await actions.approve(group)) return;
    const after = points.map((p) => (p.audience === group && p.state === 'waiting' ? { ...p, state: 'approved' } : p));
    open(nextIndex(after));
  }

  const small = h > 0 && h < SMALL;
  const rowGap = small ? 50 : 72;
  const foot = locked ? FOOT_LIVE : small ? 102 : FOOT;
  const timelineH = 105 + (rows.length - 1) * rowGap;
  // The design's card, shorter on a small phone and taller on a big one.
  const cardH = Math.max(190, Math.min(CARD_H + Math.max(0, winH - 844), h ? h - timelineH - 12 - foot : CARD_H));

  if (!points.length && !locks.length) {
    return <Text style={s.empty}>No focus points in this lesson.</Text>;
  }

  return (
    <View style={{ flex: 1 }} onLayout={(e) => setH(e.nativeEvent.layout.height)}>
      <View ref={card} collapsable={false} style={{ marginHorizontal: Dome.side }}>
        <LessonTimeline
          rows={rows}
          rowGap={rowGap}
          points={dots}
          locks={lockDots}
          openKey={points[openIndex]?.key}
          lockOn={lock?.key}
          onOpen={setOpenKey}
          onLock={(l) => card.current?.measureInWindow((_x, y, _w, ch) => setLock({ key: l.key, at: y + ch + 22 }))}
          durationMin={lesson.durationMin}
          width={width - 2 * Dome.side}
        />
      </View>
      {points.length ? (
        <View style={{ marginTop: 12 }}>
          <FocusCarousel
            role="coach"
            quietPager={lesson.kind === 'couple'}
            points={points}
            openIndex={openIndex}
            onIndex={open}
            height={cardH}
            screenWidth={width}
            whoFor={whoFor}
            onEdit={locked || setEditing}
            onMore={locked || setMenu}
            onResolve={(p, key) => (locked ? locked() : actions.resolve(p, key === 'solo' ? p.ownAudience : key))}
            resolveOptions={resolveOptions}
            busy={busy}
            hasVideo={video ? (p) => !!video.of(p) : null}
            onPlay={video?.play}
          />
        </View>
      ) : (
        <Text style={s.empty}>{locks.length} to do together. Hidden until {b.short} joins the app.</Text>
      )}

      {locked ? null : (
      <View style={[s.foot, small && { bottom: 12 }]} pointerEvents="box-none">
        {step.kind === 'approve' ? <Gold label={approveLabel(step, { a, b, presentCount })} disabled={busy} onPress={approve} /> : null}
        {step.kind === 'send' ? <Gold label={busy ? 'Sending…' : 'Send'} disabled={busy} onPress={actions.send} /> : null}
        {step.kind === 'check' ? (
          <TouchableOpacity style={s.check} onPress={() => open(step.index)} activeOpacity={0.75} accessibilityRole="button">
            <View style={s.checkDot}><Text style={s.checkQ} allowFontScaling={false}>?</Text></View>
            <Text style={s.checkT}>{step.n} point{step.n === 1 ? '' : 's'} to check{step.first ? ' first' : ''}</Text>
          </TouchableOpacity>
        ) : null}
        {step.kind === 'sent' ? (
          <View style={s.sent} accessibilityLiveRegion="polite">
            <View style={s.sentDot}><CheckIcon size={15} color={FC.onDot} /></View>
            <Text style={s.sentT} numberOfLines={1}>{to.text ? `Sent to ${to.sent}` : 'Sent'}</Text>
          </View>
        ) : null}
      </View>
      )}

      <EditPointSheet
        point={editing}
        busy={busy}
        video={editing && video && (video.any || video.of(editing)) ? (
          <VideoBlock
            value={video.of(editing)}
            onTrim={() => { video.trim(editing); setEditing(null); }}
            onChange={() => { video.change(editing); setEditing(null); }}
            onRemove={() => { video.remove(editing); setEditing(null); }}
          />
        ) : null}
        onClose={() => setEditing(null)} onSave={async (p, v) => { if (await actions.edit(p, v)) setEditing(null); }} />
      <PointMenuSheet
        point={menu}
        whoLabel={menu ? (menu.audience === 'together' ? 'Now together' : `Now for ${menu.audience === 'b' ? b?.short : a?.short}`) : ''}
        onClose={() => setMenu(null)}
        onWho={lesson.kind === 'couple' ? (p) => { setMenu(null); setTimeout(() => setWho(p), SHEET_OUT); } : null}
        onRemove={(p) => { setMenu(null); setTimeout(() => actions.remove(p), SHEET_OUT); }}
      />
      <WhoForSheet point={who} a={a} b={b} busy={busy} initialPick={initialPick} onClose={() => setWho(null)} onMove={async (p, key) => { if (await actions.resolve(p, key)) setWho(null); }} />
      <LockPopup at={lock?.at ?? null} count={locks.length} partner={b?.short} onClose={() => setLock(null)} />
    </View>
  );
}

const s = StyleSheet.create({
  empty: { ...DomeText.bodySecondary, textAlign: 'center', paddingVertical: 32, paddingHorizontal: Dome.textSide },
  foot: { position: 'absolute', left: Dome.side, right: Dome.side, bottom: 30, height: 52, justifyContent: 'center' },
  check: { height: 52, borderRadius: 26, borderWidth: 1, borderColor: 'rgba(255,255,255,0.62)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  checkDot: { width: 18, height: 18, borderRadius: 9, backgroundColor: FC.red, alignItems: 'center', justifyContent: 'center' },
  checkQ: { fontFamily: Fonts.semiBold, fontSize: 12, color: '#FFFFFF' },
  checkT: { fontFamily: Fonts.medium, fontSize: 16.5, color: Dome.fg1 },
  sent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 11 },
  sentDot: { width: 26, height: 26, borderRadius: 13, backgroundColor: FC.green, alignItems: 'center', justifyContent: 'center' },
  sentT: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 16.5, color: Dome.fg1 },
});
