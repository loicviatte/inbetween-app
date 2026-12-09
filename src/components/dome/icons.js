// Stroke icons drawn in the Dome designs (where Ionicons has no close match).
import React from 'react';
import Svg, { Path, Circle } from 'react-native-svg';

export function LinkIcon({ size = 20, color = '#FFFFFF' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M10 16.5H7.5a4.5 4.5 0 0 1 0-9H10M14 7.5h2.5a4.5 4.5 0 0 1 0 9H14M8.5 12h7" />
    </Svg>
  );
}

export function SlidersIcon({ size = 20, color = '#FFFFFF' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round">
      <Path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1" />
      <Circle cx="15" cy="7" r="2" />
      <Circle cx="9" cy="12" r="2" />
      <Circle cx="17" cy="17" r="2" />
    </Svg>
  );
}

export function BellIcon({ size = 19, color = '#FFFFFF' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M6 9a6 6 0 1 1 12 0c0 6.5 2.5 8 2.5 8h-17S6 15.5 6 9Z" />
      <Path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
    </Svg>
  );
}

export function PlayIcon({ size = 14, color = '#141005' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M7 4.6v14.8a1.2 1.2 0 0 0 1.82 1.03l12.2-7.4a1.2 1.2 0 0 0 0-2.06L8.82 3.57A1.2 1.2 0 0 0 7 4.6z" fill={color} />
    </Svg>
  );
}

export function ReplayIcon({ size = 15, color = '#FFFFFF' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M4 12a8 8 0 1 0 2.6-5.9" />
      <Path d="M4 4.5v4.2h4.2" />
    </Svg>
  );
}

export function ArrowUpRight({ size = 13, color = '#FFFFFF' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M7 17L17 7M9 7h8v8" />
    </Svg>
  );
}

export function Caret({ size = 9, color = '#FFFFFF' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 12 12" fill={color}>
      <Path d="M1.5 3.5h9L6 9.5z" />
    </Svg>
  );
}

export function ChevronLeft({ size = 18, color = '#FFFFFF' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M15 5l-7 7 7 7" />
    </Svg>
  );
}
