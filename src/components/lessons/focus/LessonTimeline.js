// The lesson timeline (design page 13): one line per dancer, a dot per focus
// point where it came up. On the coach's side a couple's shared points sit on a
// bridge between the two lines; on the dancer's side they have their own line.
import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Svg, { Defs, Line, LinearGradient, Mask, Path, Rect, Stop } from 'react-native-svg';
import { DomeCard, Initials, useCoupleTone } from '../../dome';
import { Dome } from '../../../theme/dome';
import { Fonts } from '../../../theme';
import { FC } from './palette';
import { CheckIcon, LockIcon, PeopleIcon } from './icons';
import { layoutTimeline } from './timelineLayout';

// Measured on the design (390 pt wide), from the card's left edge.
const TRACK_X = 144;
const FIRST_DOT = 24; // from the track's start to minute 0
const LAST_DOT = 24; // from the last minute to the arrow's tip
const TRACK_RIGHT = 15;
const ROW_1 = 76;
const FOOT = 29;
const EDGE = 18; // the faded edges of a timeline that scrolls
const OPEN = 30;

// rows: [{ key, people: [{ name }], label, note, dashed, group }]
// points: [{ key, row, offsetSec, state, n }] — row 'bridge' sits between lines 1 and 2.
export default function LessonTimeline({ rows, rowGap = 72, points, locks = [], openKey, onOpen, onLock, lockOn, durationMin, width, onLayout }) {
  const cardW = width;
  const violet = useCoupleTone();
  const trackW = cardW - TRACK_X - TRACK_RIGHT;
  const room = trackW - FIRST_DOT - LAST_DOT;
  const plan = useMemo(
    () => layoutTimeline([...points, ...locks], durationMin, room),
    [points, locks, durationMin, room],
  );
  const contentW = trackW + (plan.width - room);
  const scrolls = contentW > trackW + 1;
  const height = ROW_1 + rowGap * (rows.length - 1) + FOOT;
  const yOf = (row) => (row === 'bridge'
    ? ROW_1 + rowGap / 2
    : ROW_1 + rowGap * Math.max(0, rows.findIndex((r) => r.key === row)));
  const bridge = [...points, ...locks].filter((p) => p.row === 'bridge');
  const yEnd = ROW_1 + rowGap * (rows.length - 1);

  // The open point stays in sight.
  const scroller = useRef(null);
  // An edge is faded only while there is more to see behind it.
  const scrollX = useRef(new Animated.Value(0)).current;
  const onScroll = useMemo(
    () => Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true }),
    [scrollX],
  );
  const maxX = Math.max(EDGE, contentW - trackW);
  const leftFade = scrollX.interpolate({ inputRange: [0, EDGE], outputRange: [0, 1], extrapolate: 'clamp' });
  const rightFade = scrollX.interpolate({ inputRange: [maxX - EDGE, maxX - 1], outputRange: [1, 0], extrapolate: 'clamp' });
  const openX = openKey ? plan.x[openKey] : null;
  useEffect(() => {
    if (!scrolls || openX == null) return;
    scroller.current?.scrollTo({ x: Math.max(0, Math.min(contentW - trackW, FIRST_DOT + openX - trackW / 2)), animated: true });
  }, [openX, scrolls, contentW, trackW]);

  return (
    <DomeCard tone="cool" style={{ height, width: cardW }} contentStyle={{ height }} onLayout={onLayout}>
      <Text style={t.title}>LESSON TIMELINE</Text>
      {rows.map((r, i) => <RowLabel key={r.key} row={r} y={ROW_1 + rowGap * i} />)}

      <View style={[t.track, { width: trackW, height }]}>
        <Animated.ScrollView
          ref={scroller}
          onScroll={onScroll}
          scrollEventThrottle={16}
          horizontal
          scrollEnabled={scrolls}
          showsHorizontalScrollIndicator={false}
          bounces={false}
          contentContainerStyle={{ width: contentW, height }}
        >
          <Text style={[t.scale, { left: 0 }]}>Start</Text>
          {/* No recording, no known length: the line still says where it ends. */}
          <Text style={[t.scale, { right: 0 }]}>{durationMin ? `${durationMin} min` : 'End'}</Text>
          <Svg width={contentW} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
            {rows.map((r, i) => {
              const y = ROW_1 + rowGap * i;
              return (
                <React.Fragment key={r.key}>
                  <Line x1={0} y1={y} x2={contentW - 1} y2={y} stroke={FC.line} strokeWidth={1} strokeDasharray={r.dashed ? '3 2.5' : undefined} />
                  <Path d={`M${contentW - 6} ${y - 5}L${contentW - 1} ${y}L${contentW - 6} ${y + 5}`} stroke={FC.line} strokeWidth={1} fill="none" strokeLinecap="round" strokeLinejoin="round" />
                </React.Fragment>
              );
            })}
            {bridge.map((p) => (
              <Line key={p.key} x1={FIRST_DOT + plan.x[p.key]} x2={FIRST_DOT + plan.x[p.key]} y1={ROW_1} y2={yEnd} stroke={FC.line} strokeWidth={1} />
            ))}
          </Svg>
          {locks.map((l) => (
            <Dot key={l.key} x={FIRST_DOT + plan.x[l.key]} y={yOf(l.row)} label="Locked point, to do together" onPress={() => onLock?.(l)}>
              <View style={lockOn === l.key ? t.halo : null}><View style={[t.lock, lockOn === l.key && t.lockOn]}><LockIcon size={11} /></View></View>
            </Dot>
          ))}
          {points.map((p) => (
            <Dot
              key={p.key}
              x={FIRST_DOT + plan.x[p.key]}
              y={yOf(p.row)}
              top={p.key === openKey}
              label={`Point ${p.n}, ${p.name}${p.state === 'red' ? ', to check' : p.state === 'waiting' ? '' : ', approved'}`}
              selected={p.key === openKey}
              onPress={() => onOpen?.(p.key)}
            >
              <DotFace n={p.n} state={p.state} open={p.key === openKey} />
            </Dot>
          ))}
        </Animated.ScrollView>
        {scrolls ? (
          <>
            <Animated.View pointerEvents="none" style={[t.edge, { left: -1, opacity: leftFade }]}>
              <EdgeFade side="left" height={height} violet={violet} />
            </Animated.View>
            <Animated.View pointerEvents="none" style={[t.edge, { right: -1, opacity: rightFade }]}>
              <EdgeFade side="right" height={height} violet={violet} />
            </Animated.View>
          </>
        ) : null}
      </View>
    </DomeCard>
  );
}

// The card's own colours at the two edges of the timeline, top to bottom, so
// the fade melts into the card instead of showing as a box.
const FADE = {
  cool: {
    left: [[16, '#1c1f28'], [36, '#1a1d25'], [60, '#171a21'], [94, '#15171e']],
    right: [[16, '#16191f'], [36, '#14171e'], [60, '#12151b'], [94, '#111318']],
  },
  violet: {
    left: [[16, '#1d1d2a'], [36, '#1b1b27'], [60, '#181823'], [94, '#151520']],
    right: [[16, '#161621'], [36, '#15151f'], [60, '#13131c'], [94, '#101019']],
  },
};
function EdgeFade({ side, height, violet }) {
  const id = `edge-${side}-${violet ? 'v' : 'c'}`;
  const y = height * 0.14;
  return (
    <Svg width={EDGE} height={height}>
      <Defs>
        <LinearGradient id={`${id}-card`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={height}>
          {FADE[violet ? 'violet' : 'cool'][side].map(([at, color]) => <Stop key={at} offset={at / 100} stopColor={color} />)}
        </LinearGradient>
        <LinearGradient id={`${id}-out`} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#fff" stopOpacity={side === 'left' ? 1 : 0} />
          <Stop offset="1" stopColor="#fff" stopOpacity={side === 'left' ? 0 : 1} />
        </LinearGradient>
        <Mask id={`${id}-mask`} maskUnits="userSpaceOnUse" x="0" y="0" width={EDGE} height={height}>
          <Rect x="0" y="0" width={EDGE} height={height} fill={`url(#${id}-out)`} />
        </Mask>
      </Defs>
      <Rect x="0" y={y} width={EDGE} height={height - y - 6} fill={`url(#${id}-card)`} mask={`url(#${id}-mask)`} />
    </Svg>
  );
}

function RowLabel({ row, y }) {
  const pair = row.people?.length > 1;
  return (
    <View style={[t.row, { top: y - 18 }]} pointerEvents="none">
      {row.group ? (
        <View style={t.groupAv}><PeopleIcon size={13} width={2} /></View>
      ) : (
        <View style={{ flexDirection: 'row' }}>
          {(row.people || []).map((p, i) => (
            <Initials key={`${p.name}${i}`} name={p.name} initials={p.initials} size={24} fontSize={11} rim={0.2} style={[t.av, i > 0 && { marginLeft: -8 }]} />
          ))}
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={t.name} numberOfLines={1} adjustsFontSizeToFit={pair} minimumFontScale={0.85}>{row.label}</Text>
        {row.note ? <Text style={t.note} numberOfLines={1}>{row.note}</Text> : null}
      </View>
    </View>
  );
}

// A dot's touch area is 36 pt wide whatever its face; the open one is on top.
function Dot({ x, y, top, label, selected, onPress, children }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!selected }}
      style={[t.dot, { left: x - 15, top: y - 18, zIndex: top ? 2 : 1 }]}
    >
      {children}
    </TouchableOpacity>
  );
}

function DotFace({ n, state, open }) {
  const done = state === 'approved' || state === 'sent';
  const color = state === 'red' ? FC.red : done ? FC.green : open ? FC.open : FC.idle;
  const size = open ? OPEN : state === 'red' || done ? 20 : 14;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
      {state === 'red' ? (
        <Text style={[t.n, { fontSize: open ? 16 : 12.5, color: '#FFFFFF' }]} allowFontScaling={false}>?</Text>
      ) : open ? (
        <Text style={t.n} allowFontScaling={false}>{n}</Text>
      ) : done ? <CheckIcon size={12} color={FC.onDot} /> : null}
    </View>
  );
}

const t = StyleSheet.create({
  title: { position: 'absolute', left: 15, top: 14, fontFamily: Fonts.regular, fontSize: 13, lineHeight: 18, letterSpacing: 0.9, color: Dome.fg2 },
  scale: { position: 'absolute', top: 32, fontFamily: Fonts.regular, fontSize: 13, lineHeight: 18, color: Dome.fg2 },
  track: { position: 'absolute', left: TRACK_X, top: 0 },
  edge: { position: 'absolute', top: 0, bottom: 0, width: EDGE },
  row: { position: 'absolute', left: 15, width: TRACK_X - 15 - 8, height: 36, flexDirection: 'row', alignItems: 'center', gap: 6 },
  av: { backgroundColor: '#1A1E27' },
  groupAv: { width: 24, height: 24, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)', backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  name: { fontFamily: Fonts.medium, fontSize: 14.5, lineHeight: 18, color: Dome.fg1 },
  note: { fontFamily: Fonts.regular, fontSize: 12.5, lineHeight: 16, color: Dome.fg2 },
  dot: { position: 'absolute', width: 30, height: 36, alignItems: 'center', justifyContent: 'center' },
  n: { fontFamily: Fonts.semiBold, fontSize: 14.5, color: FC.onDot },
  lock: { width: 22, height: 22, borderRadius: 11, borderWidth: 1, borderColor: 'rgba(255,255,255,0.7)', backgroundColor: '#14171D', alignItems: 'center', justifyContent: 'center' },
  lockOn: { borderColor: '#FFFFFF' },
  halo: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.3)', alignItems: 'center', justifyContent: 'center' },
});
