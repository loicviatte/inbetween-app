// The Summary tab of a student's lesson (board DL-ClassDetail): "The lesson"
// (intro + story), "Key points" (a paging carousel of cards), "Watch out for",
// the screen's own "Questions covered" (passed in as `questions`), then
// "Next lesson". Takes the shape summaryFrom() returns (lessonSummary.js).
import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Circle } from 'react-native-svg';
import { Fonts } from '../../theme';
import { Dome, DomeText } from '../../theme/dome';
import { DomeCard } from '../dome';

const CARD_W = 318;
const CARD_GAP = 10;
const PAGE = CARD_W + CARD_GAP;
const RED = '#FF6B5E';
const SHADOW_PAD = 30;

// ─── Key point icons (line icons, 24 grid, 1.7 stroke) ──────────────────────
const ICON_PATHS = {
  bounce: () => <Path d="M9 3v6l3 4-2 8M12 13l4 1" />,
  connection: () => (
    <>
      <Circle cx="12" cy="12" r="8.5" />
      <Path d="M15.5 8.5l-2 5-5 2 2-5z" />
    </>
  ),
  timing: () => (
    <>
      <Path d="M9 18V6l10-2v12" />
      <Circle cx="6.5" cy="18" r="2.5" />
      <Circle cx="16.5" cy="16" r="2.5" />
    </>
  ),
  body: () => (
    <>
      <Circle cx="12" cy="4.5" r="2" />
      <Path d="M12 7v6M7 9.5l5-1 5 1M12 13l-3 7M12 13l3 7" />
    </>
  ),
  // Two footprints.
  footwork: () => (
    <>
      <Path d="M7.5 4c1.6 0 2.5 1.8 2.5 4.2 0 2.1-.8 3.8-2.4 3.8S5 10.6 5 8.4C5 5.9 5.9 4 7.5 4z" />
      <Path d="M5.8 14.6l3.6-.4.3 2.6a1.8 1.8 0 0 1-3.6.4z" />
      <Path d="M16.5 8c1.6 0 2.5 1.8 2.5 4.2 0 2.1-.8 3.8-2.4 3.8S14 14.6 14 12.4C14 9.9 14.9 8 16.5 8z" />
      <Path d="M14.8 18.6l3.6-.4.3 2.6a1.8 1.8 0 0 1-3.6.4z" />
    </>
  ),
  // A figure with the arms open.
  arms: () => (
    <>
      <Circle cx="12" cy="5" r="2" />
      <Path d="M3 8.5l4.5 2.5H16.5L21 8.5M12 11v4M12 15l-2.5 5.5M12 15l2.5 5.5" />
    </>
  ),
  // A sound wave.
  musicality: () => <Path d="M3 12h2M7 8v8M11 5v14M15 9v6M19 11v2M21 12h0" />,
  // A plumb line through a standing figure.
  posture: () => (
    <>
      <Circle cx="12" cy="4.5" r="2" />
      <Path d="M12 7v13M9 20h6M8 10.5h8" />
    </>
  ),
  // A four-point spark.
  general: () => <Path d="M12 3.5l1.9 5.6 5.6 1.9-5.6 1.9L12 18.5l-1.9-5.6-5.6-1.9 5.6-1.9z" />,
};

export function KeyPointIcon({ kind, size = 18, color = Dome.fg1 }) {
  const draw = ICON_PATHS[kind] || ICON_PATHS.general;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
      {draw()}
    </Svg>
  );
}

// ─── Pieces ─────────────────────────────────────────────────────────────────
function SectionHead({ title, meta, first, aside }) {
  return (
    <View style={[st.head, first && { paddingTop: 22 }]}>
      <Text style={DomeText.h2} accessibilityRole="header">{title}</Text>
      {meta ? <Text style={DomeText.meta}>{meta}</Text> : null}
      {aside || null}
    </View>
  );
}

function Bar({ colors, style }) {
  return <LinearGradient colors={colors} style={[st.bar, style]} />;
}

function KeyPointCard({ point }) {
  return (
    <DomeCard tone="cool" style={st.kpCard} contentStyle={st.kpInner}>
      <View style={st.kpHead}>
        <View style={st.kpIcon}>
          <KeyPointIcon kind={point.kind} />
        </View>
        <Text style={st.kpTitle} numberOfLines={2}>{point.title}</Text>
      </View>
      {point.bullets.map((b, i) => (
        <View key={i} style={[st.kpRow, i > 0 && { marginTop: 10 }]}>
          <View style={st.kpDot} />
          <Text style={st.kpText}>{b}</Text>
        </View>
      ))}
      <View style={{ flex: 1 }} />
      {point.quote ? (
        <View style={st.quoteRow}>
          <Bar colors={[Dome.goldSoft, 'rgba(240,194,74,0.05)']} />
          <Text style={st.quoteText}>{`“${point.quote.replace(/^["“”]+|["“”]+$/g, '')}”`}</Text>
        </View>
      ) : null}
    </DomeCard>
  );
}

function KeyPoints({ points }) {
  const [page, setPage] = useState(0);
  const n = points.length;
  function onScroll(e) {
    const p = Math.max(0, Math.min(n - 1, Math.round(e.nativeEvent.contentOffset.x / PAGE)));
    if (p !== page) setPage(p);
  }
  return (
    <>
      <SectionHead title="Key points" meta={n > 1 ? `${page + 1} of ${n}` : null} />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={PAGE}
        decelerationRate="fast"
        disableIntervalMomentum
        style={st.kpScroll}
        contentContainerStyle={st.kpTrack}
        onScroll={onScroll}
        scrollEventThrottle={32}
        scrollEnabled={n > 1}
      >
        {points.map((p, i) => <KeyPointCard key={i} point={p} />)}
      </ScrollView>
      {n > 1 ? (
        <View style={st.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {points.map((_, i) => <View key={i} style={[st.dot, i === page && st.dotOn]} />)}
        </View>
      ) : null}
    </>
  );
}

// ─── Summary ────────────────────────────────────────────────────────────────
// aside: who gave it and when, beside "The lesson" (design page 14).
export default function LessonSummary({ summary, questions = null, aside = null }) {
  const { intro, story, key_points: keyPoints, watch_out: watchOut, next_lesson: nextLesson } = summary;
  return (
    <View>
      {intro || story ? (
        <>
          <SectionHead title="The lesson" first aside={aside} />
          <DomeCard tone="cool" style={st.gutter} contentStyle={st.lessonInner}>
            {intro ? <Text style={DomeText.body}>{intro}</Text> : null}
            {story ? <Text style={[st.story, intro && { marginTop: 10 }]}>{story}</Text> : null}
          </DomeCard>
        </>
      ) : null}

      {keyPoints.length > 0 ? <KeyPoints points={keyPoints} /> : null}

      {watchOut.length > 0 ? (
        <>
          <SectionHead title="Watch out for" />
          <DomeCard tone="cool" style={st.gutter} contentStyle={st.watchInner}>
            {watchOut.map((w, i) => (
              <View key={i} style={[st.watchRow, i > 0 && { marginTop: 14 }]}>
                <View style={st.redDot} />
                <Text style={st.watchText}>
                  <Text style={st.watchMistake}>{w.mistake}</Text>
                  {w.fix ? ` ${w.fix}` : ''}
                </Text>
              </View>
            ))}
          </DomeCard>
        </>
      ) : null}

      {questions}

      {nextLesson ? (
        <>
          <SectionHead title="Next lesson" />
          <View style={st.nextRow}>
            <Bar colors={['rgba(255,255,255,0.75)', 'rgba(255,255,255,0.06)']} />
            <Text style={st.nextText}>{nextLesson}</Text>
          </View>
        </>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  head: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: Dome.textSide,
    paddingTop: 30,
    paddingBottom: 10,
  },
  gutter: { marginHorizontal: Dome.side },
  lessonInner: { paddingVertical: 20, paddingHorizontal: 22 },
  story: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 22, color: Dome.fg2 },

  // Room for the cards' drop shadow, which the horizontal ScrollView would clip.
  kpScroll: { marginTop: -SHADOW_PAD, marginBottom: -SHADOW_PAD },
  kpTrack: { paddingHorizontal: Dome.side, paddingVertical: SHADOW_PAD, gap: CARD_GAP, alignItems: 'stretch' },
  kpCard: { width: CARD_W },
  kpInner: { flex: 1, paddingTop: 18, paddingHorizontal: 20, paddingBottom: 20 },
  kpHead: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  kpIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  kpTitle: { flex: 1, fontFamily: Fonts.medium, fontSize: 19, lineHeight: 24, color: Dome.fg1 },
  kpRow: { flexDirection: 'row', gap: 12 },
  kpDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: Dome.muted, marginTop: 9, flexShrink: 0 },
  kpText: { flex: 1, fontFamily: Fonts.medium, fontSize: 15.5, lineHeight: 22, color: Dome.fg1 },
  quoteRow: { flexDirection: 'row', gap: 12, marginTop: 14 },
  quoteText: { flex: 1, fontFamily: Fonts.medium, fontSize: 16, lineHeight: 22, color: Dome.fg1 },
  bar: { width: 2, borderRadius: 1, flexShrink: 0 },

  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, paddingTop: 12 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: Dome.muted },
  dotOn: { width: 18, backgroundColor: Dome.fg1 },

  watchInner: { paddingTop: 20, paddingBottom: 20, paddingLeft: 20, paddingRight: 22 },
  watchRow: { flexDirection: 'row', gap: 12 },
  redDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: RED, marginTop: 8, flexShrink: 0 },
  watchText: { flex: 1, fontFamily: Fonts.regular, fontSize: 15.5, lineHeight: 22, color: Dome.fg2 },
  watchMistake: { fontFamily: Fonts.medium, color: Dome.fg1 },

  nextRow: { flexDirection: 'row', gap: 16, marginHorizontal: Dome.side, paddingVertical: 4, paddingHorizontal: 6 },
  nextText: { flex: 1, fontFamily: Fonts.regular, fontSize: 17, lineHeight: 24, color: Dome.fg1 },
});
