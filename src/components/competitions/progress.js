// Progress pieces (CP-S-Progress, -Trends, CP-C-Progress, CP-S-Home-Idea).
//   JourneyChart  the stage reached at each competition; the place in a final;
//                 dot size by the category's size, hollow under 5 couples; a
//                 dotted line where the level changes
//   Markers       the level's markers: competitions, finals, best in a final
//                 (never a zero counter: a marker with nothing to show is left out)
//   DancesCard    strong point / in the average / to strengthen, ↑ for a rising
//                 dance — trends only (COMPETITION_TRENDS_ENABLED)
//   NextLessonIdeaCard  Home: a lesson idea the coach accepted
import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, { Defs, LinearGradient as SvgLinear, Stop, Line, Polyline, Circle, Text as SvgText } from 'react-native-svg';
import { CpCard, Divider } from './parts';
import { SparkleIcon, ChevronRightIcon } from './icons';
import { STAGES } from './demo';
import { Dome, DomeType } from '../../theme/dome';
import { DomeCard } from '../dome';
import { ArrowUpRight } from '../dome/icons';
import { Fonts } from '../../theme';

const W = 318;
const H = 190;
const ROW_Y = { Final: 22, Semi: 54, Quarter: 86, 'Round 2': 118, 'Round 1': 150 };

// Dot radius by the category's size; under 5 couples the dot is hollow.
function dotFor(couples) {
  if (couples < 5) return { r: 5, hollow: true };
  const c = Math.max(8, Math.min(24, couples));
  return { r: 4.5 + (2 * (c - 8)) / 16, hollow: false };
}

export function JourneyChart({ data }) {
  const [w, setW] = useState(0);
  const pts = data.points.map((p) => ({ ...p, y: ROW_Y[p.stage] }));
  const label = `Stage reached at each competition: ${pts.map((p) => `${p.stage}${p.place ? ` ${p.place}` : ''}`).join(', ')}`;
  return (
    <CpCard contentStyle={j.card}>
      <View onLayout={(e) => setW(e.nativeEvent.layout.width)} accessible accessibilityRole="image" accessibilityLabel={label}>
        {w > 0 ? (
          <Svg width={w} height={(w * H) / W} viewBox={`0 -6 ${W} ${H + 6}`}>
            <Defs>
              <SvgLinear id="jLine" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor="#f0c24a" stopOpacity="0.15" />
                <Stop offset="1" stopColor="#f9df9b" stopOpacity="1" />
              </SvgLinear>
            </Defs>
            {STAGES.map((st) => (
              <React.Fragment key={st}>
                <SvgText x="0" y={ROW_Y[st] + 4} fontSize="11.5" fill="#a0a3ab" fontFamily={Fonts.regular}>{st}</SvgText>
                <Line x1="62" y1={ROW_Y[st]} x2={W} y2={ROW_Y[st]} stroke="rgba(255,255,255,0.08)" strokeWidth={1} />
              </React.Fragment>
            ))}
            {data.months.map(([m, x]) => (
              <SvgText key={m} x={x} y="184" fontSize="11.5" fill="#a0a3ab" textAnchor="middle" fontFamily={Fonts.regular}>{m}</SvgText>
            ))}
            {data.levelChange ? (
              <>
                <Line x1={data.levelChange.x} y1="6" x2={data.levelChange.x} y2="160" stroke="rgba(255,255,255,0.35)" strokeWidth={1} strokeDasharray={[2, 4]} />
                <SvgText x={data.levelChange.x + 5} y="160" fontSize="11" fill="#d6d6d6" fontFamily={Fonts.regular}>{data.levelChange.label}</SvgText>
              </>
            ) : null}
            <Polyline points={pts.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="url(#jLine)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
            {pts.map((p) => {
              const d = dotFor(p.couples);
              return (
                <React.Fragment key={p.x}>
                  <Circle cx={p.x} cy={p.y} r={d.r} fill={d.hollow ? '#0c0f16' : '#ffffff'} stroke="#ffffff" strokeWidth={d.hollow ? 1.5 : 0} />
                  {p.place ? (
                    <SvgText x={p.x} y={p.y - 10} fontSize="12" fontWeight="500" fill="#ffffff" textAnchor="middle" fontFamily={Fonts.medium}>{p.place}</SvgText>
                  ) : null}
                </React.Fragment>
              );
            })}
          </Svg>
        ) : null}
      </View>
      <View style={j.legend}>
        <View style={j.legendItem}><View style={[j.dot, { width: 12, height: 12, borderRadius: 6 }]} /><Text style={j.legendTxt}>Big category</Text></View>
        <View style={j.legendItem}><View style={[j.dot, { width: 7, height: 7, borderRadius: 4 }]} /><Text style={j.legendTxt}>Small</Text></View>
        <View style={j.legendItem}><View style={j.hollow} /><Text style={j.legendTxt}>Under 5 couples</Text></View>
      </View>
    </CpCard>
  );
}

export function Markers({ m }) {
  const cells = [
    m.competitions ? { n: String(m.competitions), label: m.competitions === 1 ? 'competition' : 'competitions' } : null,
    m.finals ? { n: String(m.finals), label: m.finals === 1 ? 'final' : 'finals' } : null,
    m.best ? { n: m.best, of: m.of ? `of ${m.of}` : null, label: 'best in a final' } : null,
  ].filter(Boolean);
  return (
    <CpCard contentStyle={j.markers}>
      {cells.map((c, i) => (
        <React.Fragment key={c.label}>
          {i > 0 ? <View style={j.rule} /> : null}
          <View style={j.cell} accessible accessibilityLabel={`${c.n}${c.of ? ` ${c.of}` : ''} ${c.label}`}>
            <View style={j.cellTop}>
              <Text style={j.cellN} allowFontScaling={false}>{c.n}</Text>
              {c.of ? <Text style={j.cellOf}>{c.of}</Text> : null}
            </View>
            <Text style={j.cellLabel} numberOfLines={2}>{c.label}</Text>
          </View>
        </React.Fragment>
      ))}
    </CpCard>
  );
}

export function DancesCard({ d }) {
  const groups = [['Strong point', d.strong], ['In the average', d.average], ['To strengthen', d.strengthen]].filter(([, l]) => l?.length);
  return (
    <CpCard>
      {groups.map(([title, list], i) => (
        <React.Fragment key={title}>
          {i > 0 ? <Divider /> : null}
          <View style={j.group}>
            <Text style={j.groupTitle}>{title}</Text>
            <View style={j.groupRow}>
              {list.map((dance) => (
                <Text key={dance} style={j.dance}>
                  {dance}
                  {d.rising?.includes(dance) ? <Text style={j.up}> ↑</Text> : null}
                </Text>
              ))}
            </View>
          </View>
        </React.Fragment>
      ))}
    </CpCard>
  );
}

export function NextLessonIdeaCard({ idea, onPress, style }) {
  if (!idea) return null;
  return (
    <CpCard style={[{ marginTop: 14 }, style]} contentStyle={j.idea} onPress={onPress} accessibilityLabel={`At your next lesson: ${idea.short}`}>
      <View style={j.ideaIcon}><SparkleIcon size={19} color={Dome.fg1} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={j.ideaTitle} numberOfLines={1}>At your next lesson</Text>
        <Text style={j.ideaSub} numberOfLines={2}>{idea.short}</Text>
      </View>
      <ChevronRightIcon />
    </CpCard>
  );
}

const j = StyleSheet.create({
  card: { paddingTop: 22, paddingBottom: 18, paddingLeft: 20, paddingRight: 18 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 6, marginTop: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  legendTxt: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.link },
  dot: { backgroundColor: '#FFFFFF' },
  hollow: { width: 10, height: 10, borderRadius: 5, borderWidth: 1.5, borderColor: '#FFFFFF' },
  markers: { flexDirection: 'row', alignItems: 'stretch', paddingVertical: 18, paddingHorizontal: 8 },
  rule: { width: 1, backgroundColor: 'rgba(255,255,255,0.10)' },
  cell: { flex: 1, minWidth: 0, alignItems: 'center', paddingHorizontal: 4 },
  cellTop: { flexDirection: 'row', alignItems: 'baseline', gap: 5 },
  cellN: { fontFamily: Fonts.regular, fontSize: 24, lineHeight: 30, color: Dome.fg1 },
  cellOf: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  cellLabel: { marginTop: 2, fontFamily: Fonts.regular, fontSize: 14, color: Dome.fg2, textAlign: 'center' },
  group: { paddingVertical: 14, paddingHorizontal: 20 },
  groupTitle: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  groupRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 4, marginTop: 4 },
  dance: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 22, color: Dome.fg1 },
  up: { color: Dome.gold },
  idea: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7, paddingLeft: 12, paddingRight: 16 },
  ideaIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
  ideaTitle: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 20, color: Dome.fg1 },
  ideaSub: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 17, color: Dome.fg2 },
});


// ─── Stats page widget (CP-S-Stats-Widget, 17c) ──────────────────────────────
// Opens My progress. Shown only once a competition has a result: the caller
// renders it only when there is a summary. The best result, where it was, a
// small journey line (stage reached at each competition, the last one larger)
// and the count of competitions and finals.
const SPARK_Y = { Final: 8, Semi: 20, Quarter: 32, 'Round 2': 44, 'Round 1': 54 };

function Spark({ points }) {
  const n = points.length;
  const xs = points.map((_, i) => (n === 1 ? 120 : 8 + (112 * i) / (n - 1)));
  const pts = points.map((p, i) => ({ x: xs[i], y: SPARK_Y[p.stage] ?? 54, last: i === n - 1, big: (p.couples || 0) >= 20 }));
  return (
    <View style={w.spark}><Svg width="100%" height="100%" viewBox="0 0 128 54" style={{ overflow: 'visible' }}>
      <Defs>
        <SvgLinear id="cpSpark" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#f0c24a" stopOpacity="0.15" />
          <Stop offset="1" stopColor="#f9df9b" stopOpacity="1" />
        </SvgLinear>
      </Defs>
      <Line x1="0" y1="8" x2="128" y2="8" stroke="rgba(255,255,255,0.10)" strokeWidth="1" strokeDasharray="2 4" />
      {n > 1 ? (
        <Polyline points={pts.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="url(#cpSpark)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      ) : null}
      {pts.map((p, i) => <Circle key={i} cx={p.x} cy={p.y} r={p.last ? 5 : p.big ? 4 : 3.5} fill="#ffffff" />)}
    </Svg></View>
  );
}

export function CompetitionsWidget({ summary, onPress }) {
  if (!summary) return null;
  const { figure, points, count, finals } = summary;
  const foot = `${count} competition${count === 1 ? '' : 's'}${finals ? ` · ${finals} final${finals === 1 ? '' : 's'}` : ''}`;
  return (
    <DomeCard
      tone="cool"
      style={w.card}
      contentStyle={w.in}
      onPress={onPress}
      accessibilityLabel={`Competitions. ${figure.caption}, ${figure.value}${figure.unit ? ` ${figure.unit}` : ''}. ${foot}. Open my progress`}
    >
      <View style={w.top}>
        <View style={w.left}>
          <View style={w.fig}>
            <Text style={w.num} maxFontSizeMultiplier={1.3}>{figure.value}</Text>
            {figure.unit ? <Text style={w.unit} maxFontSizeMultiplier={1.4}>{figure.unit}</Text> : null}
          </View>
          <Text style={w.cap} numberOfLines={3} maxFontSizeMultiplier={1.5}>{figure.caption}</Text>
        </View>
        <Spark points={points} />
      </View>
      <View style={w.foot}>
        <Text style={w.footTxt} numberOfLines={2}>{foot}</Text>
        <View style={w.open} pointerEvents="none"><ArrowUpRight size={12} /></View>
      </View>
    </DomeCard>
  );
}

const w = StyleSheet.create({
  card: { marginHorizontal: Dome.side },
  in: { paddingTop: 16, paddingRight: 14, paddingBottom: 14, paddingLeft: 20 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14 },
  left: { flex: 1, minWidth: 150 },
  // 128 x 54 as drawn; narrower screens shrink it before the words.
  spark: { flexBasis: 128, flexShrink: 1, minWidth: 72, aspectRatio: 128 / 54 },
  fig: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 7 },
  num: { fontFamily: DomeType.numeric, fontSize: 34, lineHeight: 38, letterSpacing: -1.5, color: Dome.fg1 },
  unit: { fontFamily: Fonts.regular, fontSize: 16, color: '#d6d6d6' },
  cap: { marginTop: 4, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, color: Dome.fg1 },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 12 },
  open: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
  footTxt: { flex: 1, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
});
