// Stroke icons of the Focus points tab (design page 13).
import React from 'react';
import Svg, { Path, Circle, Rect } from 'react-native-svg';

function Stroke({ size, color, width = 1.9, children }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round">
      {children}
    </Svg>
  );
}
export const ClockIcon = ({ size = 14, color = '#B5B5B5' }) => (
  <Stroke size={size} color={color} width={2}><Circle cx="12" cy="12" r="9.5" /><Path d="M12 6.8V12l3.4 2" /></Stroke>
);
export const PencilIcon = ({ size = 19, color = '#FFFFFF' }) => (
  <Stroke size={size} color={color} width={2}><Path d="M4 20.2l1-4.4L16.6 4.2a1.9 1.9 0 0 1 2.7 0l.7.7a1.9 1.9 0 0 1 0 2.7L8.4 19.2z" /></Stroke>
);
export const DotsIcon = ({ size = 20, color = '#FFFFFF' }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
    <Circle cx="4.6" cy="12" r="2.3" /><Circle cx="12" cy="12" r="2.3" /><Circle cx="19.4" cy="12" r="2.3" />
  </Svg>
);
export const CheckIcon = ({ size = 12, color = '#141005', width = 3 }) => (
  <Stroke size={size} color={color} width={width}><Path d="M5 12.6l4.6 4.6L19 7.4" /></Stroke>
);
export const LockIcon = ({ size = 12, color = '#FFFFFF', width = 2 }) => (
  <Stroke size={size} color={color} width={width}><Rect x="5" y="10.5" width="14" height="10" rx="2.4" /><Path d="M8.2 10.5V7.6a3.8 3.8 0 0 1 7.6 0v2.9" /></Stroke>
);
export const PeopleIcon = ({ size = 18, color = '#FFFFFF', width = 1.8 }) => (
  <Stroke size={size} color={color} width={width}>
    <Circle cx="9" cy="8" r="3.6" /><Path d="M2.4 19.6c0-3.7 2.9-6 6.6-6s6.6 2.3 6.6 6" />
    <Path d="M15.6 4.7a3.6 3.6 0 0 1 0 6.6M18 14.2c2.2.8 3.6 2.7 3.6 5.4" />
  </Stroke>
);
export const TrashIcon = ({ size = 19, color = '#FF8F85' }) => (
  <Stroke size={size} color={color} width={1.9}><Path d="M4 6.5h16M9 6.5V4.2h6v2.3M6.2 6.5l.8 13.3h10l.8-13.3M10 10.5v5.4M14 10.5v5.4" /></Stroke>
);
export const ChevronRight = ({ size = 16, color = '#B5B5B5' }) => (
  <Stroke size={size} color={color} width={2.2}><Path d="M9 5l7 7-7 7" /></Stroke>
);
export const SearchIcon = ({ size = 18, color = '#B5B5B5' }) => (
  <Stroke size={size} color={color} width={2}><Circle cx="10.8" cy="10.8" r="6.8" /><Path d="M16 16l4.4 4.4" /></Stroke>
);
export const PlusIcon = ({ size = 18, color = '#FFFFFF', width = 2 }) => (
  <Stroke size={size} color={color} width={width}><Path d="M12 5v14M5 12h14" /></Stroke>
);
