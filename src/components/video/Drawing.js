// Drawing on a video (design page 14): line, arrow, circle, free hand, angle.
// A shape: { t, c, p: [[x, y], …] } with points as fractions of the picture.
import React, { useMemo, useRef, useState } from 'react';
import { View, PanResponder, StyleSheet } from 'react-native';
import Svg, { Circle, Path, Text as SvgText } from 'react-native-svg';
import { angleBetween, putPoint, toPicture, toScreen } from '../../services/video/videoLogic';

export const COLORS = { gold: '#F0C24A', white: '#FFFFFF', red: '#FF6B5E' };
export const TOOLS = ['line', 'arrow', 'circle', 'free', 'angle'];
const far = ([ax, ay], [bx, by]) => Math.hypot(bx - ax, by - ay);

function Shape({ shape, rect }) {
  const color = COLORS[shape.c] || COLORS.gold;
  const pts = shape.p.map((p) => toScreen(rect, p));
  const line = { stroke: color, strokeWidth: 4, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' };
  const [a, b, c] = pts;
  if (!b) return null;
  if (shape.t === 'circle') return <Circle cx={a[0]} cy={a[1]} r={far(a, b)} {...line} />;
  if (shape.t === 'free') return <Path d={`M${pts.map((q) => q.map((n) => n.toFixed(1)).join(' ')).join('L')}`} {...line} />;
  if (shape.t === 'arrow') {
    const at = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const wing = (d) => `${b[0] - 20 * Math.cos(at + d)} ${b[1] - 20 * Math.sin(at + d)}`;
    return <Path d={`M${a.join(' ')}L${b.join(' ')}M${wing(0.5)}L${b.join(' ')}L${wing(-0.5)}`} {...line} />;
  }
  if (shape.t === 'angle' && c) {
    // a is the corner. The arc sits inside the two sides, its figure above it.
    const r = Math.min(46, far(a, b) * 0.6, far(a, c) * 0.6);
    const u = (q) => [(q[0] - a[0]) / (far(a, q) || 1), (q[1] - a[1]) / (far(a, q) || 1)];
    const [u1, u2] = [u(b), u(c)];
    const mid = [u1[0] + u2[0], u1[1] + u2[1]];
    const m = Math.hypot(...mid) || 1;
    const label = [a[0] + (mid[0] / m) * r * 0.62, a[1] + (mid[1] / m) * r * 0.62 + 6];
    const sweep = u1[0] * u2[1] - u1[1] * u2[0] > 0 ? 1 : 0;
    const text = { x: label[0], y: label[1], fontSize: 17, fontWeight: '700', textAnchor: 'middle' };
    return (
      <>
        <Path d={`M${b.join(' ')}L${a.join(' ')}L${c.join(' ')}`} {...line} />
        <Path d={`M${a[0] + u1[0] * r} ${a[1] + u1[1] * r}A${r} ${r} 0 0 ${sweep} ${a[0] + u2[0] * r} ${a[1] + u2[1] * r}`} {...line} />
        <SvgText {...text} stroke="#000000" strokeWidth={4} fill="#000000">{angleBetween(a, b, c)}°</SvgText>
        <SvgText {...text} fill={color}>{angleBetween(a, b, c)}°</SvgText>
      </>
    );
  }
  return <Path d={`M${a.join(' ')}L${b.join(' ')}`} {...line} />;
}

export function Shapes({ shapes, rect }) {
  if (!shapes?.length) return null;
  return <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} pointerEvents="none">{shapes.map((s, i) => <Shape key={i} shape={s} rect={rect} />)}</Svg>;
}

// The surface the finger draws on. An angle takes two strokes: the first gives
// the corner and one side, the second the other side.
// onShape(shape, strokes): strokes says how the finger went, timed by clock().
export default function DrawingPad({ tool, color, rect, onShape, clock }) {
  const [now, setNow] = useState(null);
  const live = useRef({});
  live.current = { tool, color, rect, onShape, now, clock };
  const path = useRef([]);
  const track = (q, i) => {
    const at = live.current.clock?.() ?? 0;
    const last = path.current[path.current.length - 1];
    if (i === 0) path.current = [];
    else if (last && last[3] === i && at - last[0] < 0.03) return; // thirty a second is plenty
    path.current.push([Math.round(at * 1000) / 1000, q[0], q[1], i]);
  };
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => {
      const { tool: t, color: c, rect: r, now: half } = live.current;
      const q = toPicture(r, e.nativeEvent.locationX, e.nativeEvent.locationY);
      if (t === 'angle' && half?.t === 'angle' && half.p.length === 2) { track(q, 2); setNow({ ...half, p: putPoint(t, half.p, q, 2) }); } else { track(q, 0); setNow({ t, c, p: [q] }); }
    },
    onPanResponderMove: (e) => {
      const { rect: r, now: s } = live.current;
      if (!s) return;
      const q = toPicture(r, e.nativeEvent.locationX, e.nativeEvent.locationY);
      const i = s.p.length === 3 && s.t !== 'free' ? 2 : 1;
      track(q, i);
      setNow((x) => (x ? { ...x, p: putPoint(x.t, x.p, q, i) } : x));
    },
    onPanResponderRelease: () => {
      const { now: s, rect: r, onShape: done } = live.current;
      const px = s?.p.map((q) => toScreen(r, q)) || [];
      const long = s?.t === 'free' ? px.length > 3 : px.length > 1 && far(px[0], px[px.length - 1]) > 12;
      if (!s || !long) { path.current = path.current.filter(([, , , i]) => i < 2); setNow(s?.t === 'angle' && s.p.length === 3 ? { ...s, p: s.p.slice(0, 2) } : null); return; }
      if (s.t === 'angle' && s.p.length < 3) return; // waits for its second side
      setNow(null);
      done(s, path.current);
    },
    onPanResponderTerminate: () => setNow(null),
  }), []);
  // Another tool drops a half-drawn angle.
  const shown = now && now.t === tool ? now : null;
  return (
    <View style={StyleSheet.absoluteFill} {...pan.panHandlers} accessibilityLabel="Draw on the video">
      <View style={StyleSheet.absoluteFill} pointerEvents="none">{shown ? <Shapes shapes={[shown]} rect={rect} /> : null}</View>
    </View>
  );
}
