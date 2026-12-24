// The focus points of a lesson as cards that slide, one open at a time, with
// the pager under them. The timeline and the cards show the same open point.
import React, { useEffect, useMemo, useRef } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { DomeCard } from '../../dome';
import { Dome } from '../../../theme/dome';
import { Fonts } from '../../../theme';
import { PlayGlyph } from '../../video/pieces';
import { FC } from './palette';
import { CheckIcon, ClockIcon, DotsIcon, PencilIcon } from './icons';

const GAP = 12;

// role 'coach' | 'student' sets the card's size and foot.
export default function FocusCarousel({ role, quietPager, points, openIndex, onIndex, height, screenWidth, whoFor, onEdit, onMore, onResolve, resolveOptions, onAsk, coachName, busy, hasVideo, onPlay }) {
  const student = role === 'student';
  const cardW = screenWidth - (student ? 70 : 72);
  const max = Dome.side * 2 + cardW * points.length + GAP * (points.length - 1) - screenWidth;
  const offsets = useMemo(
    () => points.map((_, i) => Math.max(0, Math.min(i * (cardW + GAP), max))),
    [points.length, cardW, max],
  );
  const ref = useRef(null);
  const placed = useRef(false);
  const shown = useRef(openIndex);
  const target = useRef(null); // a scroll we started: its passing cards don't open

  useEffect(() => {
    if (shown.current === openIndex || !points.length) return;
    shown.current = openIndex;
    target.current = offsets[openIndex];
    ref.current?.scrollTo({ x: offsets[openIndex], animated: true });
  }, [openIndex, offsets, points.length]);

  function onScroll(e) {
    const x = e.nativeEvent.contentOffset.x;
    if (target.current != null) {
      if (Math.abs(x - target.current) < 2) target.current = null;
      return;
    }
    let best = 0;
    offsets.forEach((o, i) => { if (Math.abs(o - x) < Math.abs(offsets[best] - x)) best = i; });
    if (best !== shown.current) { shown.current = best; onIndex(best); }
  }

  return (
    <>
      <ScrollView
        ref={ref}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToOffsets={offsets}
        decelerationRate="fast"
        onContentSizeChange={() => {
          // Opens on its card, without a slide.
          if (placed.current) return;
          placed.current = true;
          if (offsets[openIndex]) { target.current = offsets[openIndex]; ref.current?.scrollTo({ x: offsets[openIndex], animated: false }); }
        }}
        onScroll={onScroll}
        onScrollBeginDrag={() => { target.current = null; }}
        scrollEventThrottle={32}
        style={{ flexGrow: 0, height }}
        contentContainerStyle={{ paddingHorizontal: Dome.side, gap: GAP }}
      >
        {points.map((p, i) => (
          <PointCard
            key={p.key}
            p={p}
            n={i + 1}
            open={i === openIndex}
            student={student}
            width={cardW}
            height={height}
            who={whoFor(p)}
            onPress={() => onIndex(i)}
            onEdit={onEdit}
            onMore={onMore}
            onResolve={onResolve}
            resolveOptions={resolveOptions}
            onAsk={onAsk}
            coachName={coachName}
            busy={busy}
            onPlay={hasVideo?.(p) ? () => onPlay(p, i + 1) : null}
          />
        ))}
      </ScrollView>
      <View style={c.pager} accessibilityLabel={`Point ${openIndex + 1} of ${points.length}`}>
        {points.map((p, i) => <View key={p.key} style={[c.pip, !quietPager && c.pipBright, i === openIndex && (quietPager ? c.pipOn : c.pipOnBright)]} />)}
      </View>
    </>
  );
}

function PointCard({ p, n, open, student, width, height, who, onPress, onEdit, onMore, onResolve, resolveOptions, onAsk, coachName, busy, onPlay }) {
  const red = p.state === 'red';
  const done = p.state === 'approved' || p.state === 'sent';
  const badge = red ? FC.red : done ? FC.green : open || student ? FC.open : '#5A5E69';
  const min = p.offsetSec != null ? Math.floor(p.offsetSec / 60) : null;
  const time = min == null ? null : p.flagged && student ? `${min} min` : `${min} min into the lesson`;
  return (
    <DomeCard
      tone="cool"
      radius={26}
      style={{ width, height }}
      contentStyle={{ height }}
    >
      <TouchableOpacity activeOpacity={1} disabled={open} onPress={onPress} style={{ flex: 1 }} accessible={false}>
        <View style={[c.in, !open && { opacity: 0.45 }]} pointerEvents={open ? 'auto' : 'none'}>
          <View style={c.head}>
            <View style={[c.badge, { backgroundColor: badge }]}>
              <Text style={[c.badgeN, (red || badge === '#5A5E69') && { color: '#FFFFFF' }]} allowFontScaling={false}>{n}</Text>
            </View>
            <Text style={c.who} numberOfLines={1}>{who}</Text>
            {done && !student ? (
              <View style={c.chip}><CheckIcon size={12} color={FC.greenText} width={2.6} /><Text style={c.chipT}>Approved</Text></View>
            ) : null}
            {onPlay ? (
              <TouchableOpacity style={c.play} onPress={onPlay} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={`Watch the video of ${p.name}`}><PlayGlyph size={18} color="#000000" /></TouchableOpacity>
            ) : null}
          </View>
          <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} nestedScrollEnabled bounces={false}>
            <Text style={[c.title, student && c.titleS]} accessibilityRole="header">{p.name}</Text>
            {p.subtitle ? <Text style={[c.body, student && c.bodyS]}>{p.subtitle}</Text> : null}
            {red && !student ? (
              <>
                <View style={c.askRow}>
                  <View style={c.askDot}><Text style={c.askQ} allowFontScaling={false}>?</Text></View>
                  <Text style={c.askT}>Who is this for?</Text>
                </View>
                <View style={c.options}>
                  {(resolveOptions || []).map((o) => (
                    <TouchableOpacity key={o.key} style={c.option} disabled={busy} onPress={() => onResolve(p, o.key)} activeOpacity={0.7} accessibilityRole="button">
                      <Text style={c.optionT} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{o.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            ) : p.drill ? (
              <>
                <View style={c.sep} />
                <Text style={c.drillL}>DRILL</Text>
                <Text style={[c.drill, student && c.drillS]}>{p.drill}</Text>
              </>
            ) : null}
          </ScrollView>
          <View style={c.foot}>
            {time ? <><ClockIcon size={14.5} color={Dome.fg2} /><Text style={c.time} numberOfLines={1}>{time}</Text></> : <View style={{ flex: 1 }} />}
            {!student ? (
              <>
                <TouchableOpacity style={c.tool} onPress={() => onEdit(p)} accessibilityRole="button" accessibilityLabel={`Edit ${p.name}`}><PencilIcon /></TouchableOpacity>
                <TouchableOpacity style={[c.tool, { marginLeft: 8.5, marginRight: -11.5 }]} onPress={() => onMore(p)} accessibilityRole="button" accessibilityLabel={`More for ${p.name}`}><DotsIcon /></TouchableOpacity>
              </>
            ) : p.flagged ? (
              <View style={c.sentTo}><View style={c.qSmall}><Text style={c.qSmallT} allowFontScaling={false}>?</Text></View><Text style={c.sentToT} numberOfLines={1}>Sent to {coachName}</Text></View>
            ) : onAsk ? (
              <TouchableOpacity onPress={() => onAsk(p)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} style={c.q} accessibilityRole="button" accessibilityLabel="Not for you?">
                <Text style={c.qT} allowFontScaling={false}>?</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </TouchableOpacity>
    </DomeCard>
  );
}

const c = StyleSheet.create({
  in: { flex: 1, paddingHorizontal: 21, paddingTop: 22 },
  head: { flexDirection: 'row', alignItems: 'center', height: 26, gap: 10 },
  badge: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  badgeN: { fontFamily: Fonts.semiBold, fontSize: 14.5, color: FC.onDot },
  who: { flex: 1, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, color: Dome.fg2 },
  play: { width: 44, height: 44, borderRadius: 22, marginVertical: -9, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  chip: { height: 28, borderRadius: 14, borderWidth: 1, borderColor: FC.greenRim, flexDirection: 'row', alignItems: 'center', gap: 5, paddingLeft: 10, paddingRight: 11 },
  chipT: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 18, color: FC.greenText },
  title: { fontFamily: Fonts.medium, fontSize: 26, lineHeight: 31, color: Dome.fg1, marginTop: 14 },
  titleS: { fontSize: 28, lineHeight: 34, marginTop: 16 },
  body: { fontFamily: Fonts.regular, fontSize: 16.5, lineHeight: 23, color: '#C4C6CC', marginTop: 6 },
  bodyS: { fontSize: 17, lineHeight: 24, marginTop: 8 },
  sep: { height: 1, backgroundColor: 'rgba(255,255,255,0.14)', marginTop: 12.5, marginBottom: 11 },
  drillL: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 17, letterSpacing: 0.9, color: Dome.fg2 },
  drill: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 22, color: Dome.fg1, marginTop: 4 },
  drillS: { fontSize: 16.5, lineHeight: 23 },
  askRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 13 },
  askDot: { width: 18, height: 18, borderRadius: 9, backgroundColor: FC.red, alignItems: 'center', justifyContent: 'center' },
  askQ: { fontFamily: Fonts.semiBold, fontSize: 12, color: '#FFFFFF' },
  askT: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 21, color: FC.redText },
  options: { flexDirection: 'row', gap: 8, marginTop: 7 },
  option: { flex: 1, height: 46, borderRadius: 23, borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)', backgroundColor: 'rgba(255,255,255,0.03)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  optionT: { fontFamily: Fonts.regular, fontSize: 14.5, color: Dome.fg1 },
  foot: { height: 44, marginBottom: 5, flexDirection: 'row', alignItems: 'center' },
  time: { flex: 1, marginLeft: 6, fontFamily: Fonts.regular, fontSize: 14.5, lineHeight: 19, color: Dome.fg2 },
  tool: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  q: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.2, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  qT: { fontFamily: Fonts.semiBold, fontSize: 14, color: '#FFFFFF' },
  sentTo: { height: 34, borderRadius: 17, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', flexDirection: 'row', alignItems: 'center', gap: 7, paddingLeft: 12, paddingRight: 13, maxWidth: 200 },
  sentToT: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 14.5, color: Dome.fg1 },
  qSmall: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.2, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  qSmallT: { fontFamily: Fonts.semiBold, fontSize: 11, color: '#FFFFFF' },
  pager: { height: 7, marginTop: 13.5, flexDirection: 'row', justifyContent: 'center', gap: 7 },
  pip: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: '#2F3137' },
  pipBright: { backgroundColor: '#47484D' },
  pipOn: { width: 18, backgroundColor: '#8E8F94' },
  pipOnBright: { width: 18, backgroundColor: '#FFFFFF' },
});
