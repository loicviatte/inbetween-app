// Small pieces every video screen uses (design page 14).
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, Path, Circle, RadialGradient, Rect, Stop } from 'react-native-svg';
import { Dome } from '../../theme/dome';
import { Fonts } from '../../theme';
import { Glass } from '../dome';
import { clock } from '../../services/video/videoLogic';

export const RED = '#FF6B5E';

// ─── Icons ───────────────────────────────────────────────────────────────────
function Line({ size, color, width = 1.9, children }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round">{children}</Svg>;
}
export const CameraIcon = ({ size = 20, color = '#FFFFFF', width }) => <Line size={size} color={color} width={width}><Rect x="2.5" y="6" width="13" height="12" rx="3" /><Path d="M15.5 10.8l5-2.8v8l-5-2.8z" /></Line>;
export const MicIcon = ({ size = 16, color = '#FFFFFF', width = 2 }) => <Line size={size} color={color} width={width}><Rect x="9" y="3" width="6" height="11" rx="3" /><Path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" /></Line>;
export const FilterIcon = ({ size = 18, color = '#FFFFFF' }) => <Line size={size} color={color} width={2}><Path d="M4 7h16M7 12h10M10 17h4" /></Line>;
export const UndoIcon = ({ size = 16, color = '#FFFFFF' }) => <Line size={size} color={color} width={2}><Path d="M4 11a8 8 0 1 1 2.4 6.6M4 5v6h6" /></Line>;
export const CloseIcon = ({ size = 18, color = '#FFFFFF' }) => <Line size={size} color={color} width={2.1}><Path d="M6 6l12 12M18 6L6 18" /></Line>;
export const PlayGlyph = ({ size = 16, color = '#FFFFFF' }) => <Svg width={size} height={size} viewBox="0 0 24 24"><Path d="M7.5 4.8v14.4a1 1 0 0 0 1.5.86l12-7.2a1 1 0 0 0 0-1.72L9 3.94a1 1 0 0 0-1.5.86z" fill={color} /></Svg>;
export const PauseGlyph = ({ size = 20, color = '#000000' }) => <Svg width={size} height={size} viewBox="0 0 24 24"><Rect x="6" y="5" width="4" height="14" rx="1.2" fill={color} /><Rect x="14" y="5" width="4" height="14" rx="1.2" fill={color} /></Svg>;
const TOOL_PATHS = {
  line: <Path d="M5 19L19 5" />,
  arrow: <Path d="M5 19L18.5 5.5M9 5h10v10" />,
  circle: <Circle cx="12" cy="12" r="7" />,
  free: <Path d="M3 15c2-5 4-6 5-3s2 4 4 1 3-5 5-3 2 2 4 0" />,
  angle: <Path d="M17 4L5 19h15M11.5 11.2c2.6 1.4 4 4.2 3.8 7.8" />,
};
export const ToolIcon = ({ tool, size = 21, color = '#FFFFFF' }) => <Line size={size} color={color} width={2}>{TOOL_PATHS[tool]}</Line>;

// ‹1 and 1›: one picture back, one forward.
export const StepGlyph = ({ back }) => (
  <View style={{ flexDirection: back ? 'row' : 'row-reverse', alignItems: 'center', gap: 1 }}>
    <Line size={14} color="#FFFFFF" width={2.4}><Path d={back ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} /></Line>
    <Text style={{ fontFamily: Fonts.semiBold, fontSize: 11.5, color: '#FFFFFF' }} allowFontScaling={false}>1</Text>
  </View>
);

// ─── The dark ground of the camera and the player ────────────────────────────
export function VideoGround() {
  const { width, height } = useWindowDimensions();
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#12161F' }]}>
      <Svg width={width} height={height}>
        <Defs><RadialGradient id="vg" cx="50%" cy="42%" rx="95%" ry="58%"><Stop offset="0" stopColor="#3B4A66" /><Stop offset="1" stopColor="#12161F" stopOpacity="0" /></RadialGradient></Defs>
        <Rect width={width} height={height} fill="url(#vg)" />
      </Svg>
    </View>
  );
}
export function FootShade({ height = 260 }) {
  return <LinearGradient pointerEvents="none" colors={['rgba(5,7,11,0)', 'rgba(5,7,11,0.82)', '#05070b']} locations={[0, 0.5, 1]} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height }} />;
}

// ─── Buttons over a video ────────────────────────────────────────────────────
export function RoundButton({ size = 44, onPress, label, children, outline, fill, style, disabled }) {
  const face = [p.round, { width: size, height: size, borderRadius: size / 2 }];
  return (
    <TouchableOpacity onPress={onPress} disabled={disabled} activeOpacity={0.75} accessibilityRole="button" accessibilityLabel={label} hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }} style={style}>
      {fill ? <View style={[face, { backgroundColor: fill }]}>{children}</View>
        : outline ? <View style={[face, p.outline]}>{children}</View>
          : <Glass radius={size / 2} style={face}>{children}</Glass>}
    </TouchableOpacity>
  );
}
export function OutlinePill({ onPress, label, children, on, style, height = 44 }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.75} accessibilityRole="button" accessibilityLabel={label} style={[p.pill, p.outline, { height, borderRadius: height / 2 }, on && p.pillOn, style]}>
      {children}
    </TouchableOpacity>
  );
}

// ─── A video in a list ───────────────────────────────────────────────────────
// at: "6:12" during the lesson, "6 min" after it. tag: "New" / "Current". wide:
// the lower tile of the lesson running. bare: only the picture.
export function VideoTile({ video, at, width, onPress, selected, tag, wide, bare }) {
  const h = Math.round(width * (bare ? 0.7 : wide ? 0.857 : 0.99));
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.8} accessibilityRole="button" accessibilityState={{ selected: !!selected }} accessibilityLabel={`${video.kind === 'debrief' ? 'Debrief' : 'Video'} at ${at}, ${clock(video.durationSec)} long${video.sent === false ? ', being sent' : ''}`}>
      <View style={[p.tile, { width, height: h }, selected && p.tileOn]}>
        {video.thumbUri ? <Image source={{ uri: video.thumbUri }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <LinearGradient colors={['#34435E', '#1B2130', '#12151D']} start={{ x: 0.2, y: 0 }} end={{ x: 0.7, y: 1 }} style={StyleSheet.absoluteFill} />}
        <LinearGradient colors={['rgba(5,7,11,0)', 'rgba(5,7,11,0.7)']} style={p.tileShade} />
        <View style={p.tilePlay}><PlayGlyph size={14} /></View>
        {tag ? <View style={p.tag}><Text style={p.tagT} allowFontScaling={false}>{tag}</Text></View> : null}
        {video.kind === 'debrief' ? <View style={p.mic}><MicIcon size={14} /></View> : null}
        {bare ? null : <><Text style={[p.tileT, { left: 9 }]} allowFontScaling={false}>{at}</Text>
        <Text style={[p.tileT, { right: 9 }]} allowFontScaling={false}>{clock(video.durationSec)}</Text></>}
      </View>
    </TouchableOpacity>
  );
}

const p = StyleSheet.create({
  round: { alignItems: 'center', justifyContent: 'center' },
  outline: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)', backgroundColor: 'rgba(12,15,21,0.45)' },
  pill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 13 },
  pillOn: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  tile: { borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', backgroundColor: '#1B2130', alignItems: 'center', justifyContent: 'center' },
  tileOn: { borderWidth: 2.5, borderColor: Dome.gold },
  tileShade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 44 },
  tilePlay: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.55)', backgroundColor: 'rgba(12,15,21,0.6)', alignItems: 'center', justifyContent: 'center' },
  tileT: { position: 'absolute', bottom: 7, fontFamily: Fonts.medium, fontSize: 13, lineHeight: 17, color: '#FFFFFF' },
  tag: { position: 'absolute', left: 8, top: 8, height: 20, borderRadius: 10, paddingHorizontal: 8, backgroundColor: '#FFFFFF', justifyContent: 'center' },
  tagT: { fontFamily: Fonts.semiBold, fontSize: 12, color: '#000000' },
  mic: { position: 'absolute', right: 7, top: 7, width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(12,15,21,0.72)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' },
});
