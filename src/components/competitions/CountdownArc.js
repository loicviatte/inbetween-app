// The gold arc at the top of a competition screen, over one big figure.
//   CountdownArc  the days to the first category (CP-S-Detail)
//   ArcFigure     any figure: "2 of 7 / categories filled in" (CP-S-Debrief-Hub),
//                 "3rd" (CP-S-Marks), "9 marks" (CP-S-Marks-Recall)
// `fraction` draws only that share of the arc in gold (progress); the rest is
// the faint guide. Scales with the width it is given.
import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, { Defs, LinearGradient as SvgLinear, Stop, Path, Filter, FeGaussianBlur } from 'react-native-svg';
import { Dome, DomeType } from '../../theme/dome';
import { Fonts } from '../../theme';

const ARC = 'M 16 112 A 228 228 0 0 1 374 112';
// Length of that arc in its own units: radius 228 over a 358-wide chord.
const ARC_LEN = 2 * 228 * Math.asin(179 / 228);

export const ArcFigure = React.memo(function ArcFigure({ value, unit, caption, fraction = 1, label }) {
  const [w, setW] = useState(0);
  // The unit sits 8pt after the figure without moving it off centre.
  const [unitW, setUnitW] = useState(0);
  const k = w / 390;
  const f = Math.max(0, Math.min(1, fraction));
  const dash = f < 1 ? [ARC_LEN * f, ARC_LEN] : undefined;
  return (
    <View style={a.wrap} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 ? (
        <Svg width={w} height={150 * k} viewBox="0 0 390 150" style={a.svg}>
          <Defs>
            <SvgLinear id="cpGuide" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="390" y2="0">
              <Stop offset="0" stopColor="#ffffff" stopOpacity="0" />
              <Stop offset="0.16" stopColor="#ffffff" stopOpacity="0.46" />
              <Stop offset="0.84" stopColor="#ffffff" stopOpacity="0.46" />
              <Stop offset="1" stopColor="#ffffff" stopOpacity="0" />
            </SvgLinear>
            <SvgLinear id="cpGold" gradientUnits="userSpaceOnUse" x1="16" y1="0" x2="374" y2="0">
              <Stop offset="0" stopColor="#e8b530" stopOpacity="0.18" />
              <Stop offset="0.5" stopColor="#f0c24a" stopOpacity="0.65" />
              <Stop offset="1" stopColor="#f9df9b" stopOpacity="1" />
            </SvgLinear>
            <Filter id="cpSoft" filterUnits="userSpaceOnUse" x="-30" y="-30" width="450" height="230">
              <FeGaussianBlur stdDeviation="6" />
            </Filter>
          </Defs>
          <Path d={ARC} fill="none" stroke="url(#cpGuide)" strokeWidth={1} />
          {f > 0 ? (
            <>
              <Path d={ARC} fill="none" stroke="url(#cpGold)" strokeWidth={16} strokeLinecap="round" strokeDasharray={dash} filter="url(#cpSoft)" opacity={0.55} />
              <Path d={ARC} fill="none" stroke="url(#cpGold)" strokeWidth={5} strokeLinecap="round" strokeDasharray={dash} />
            </>
          ) : null}
        </Svg>
      ) : null}
      <View style={[a.figure, { paddingTop: w * 0.146, paddingBottom: w * 0.025 }]}>
        <View style={[a.row, unit ? { marginRight: -(8 + unitW) } : null]} accessible accessibilityLabel={label || [value, unit, caption].filter(Boolean).join(' ')}>
          <Text style={a.num} allowFontScaling={false}>{value}</Text>
          {unit ? <Text style={a.unit} allowFontScaling={false} onLayout={(e) => setUnitW(e.nativeEvent.layout.width)}>{unit}</Text> : null}
        </View>
        {caption ? <Text style={a.caption} maxFontSizeMultiplier={1.25}>{caption}</Text> : null}
      </View>
    </View>
  );
});

export default function CountdownArc({ days, caption = 'to your first category' }) {
  return <ArcFigure value={days} unit={days === 1 ? 'day' : 'days'} caption={caption} label={`${days} days ${caption}`} />;
}

const a = StyleSheet.create({
  wrap: { width: '100%', marginTop: 2 },
  svg: { position: 'absolute', left: 0, top: 0 },
  figure: { alignItems: 'center' },
  num: { fontFamily: DomeType.numeric, fontSize: 58, lineHeight: 64, letterSpacing: -2.5, color: Dome.fg1, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'baseline' },
  unit: { marginLeft: 8, fontFamily: Fonts.regular, fontSize: 20, color: Dome.link },
  caption: { marginTop: 4, paddingHorizontal: 24, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, letterSpacing: 0.3, color: Dome.fg2, textAlign: 'center' },
});
