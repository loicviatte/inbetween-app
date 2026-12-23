// Stroke icons of the competition screens (canvas "Competitions", CP-*),
// drawn as in the designs: 24-unit box, 1.8 stroke, round caps.
import React from 'react';
import Svg, { Path, Circle, Rect } from 'react-native-svg';

function Stroke({ size, color, width = 1.8, children }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round">
      {children}
    </Svg>
  );
}

export function TrophyIcon({ size = 19, color = '#FFFFFF' }) {
  return <Stroke size={size} color={color}><Path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4" /></Stroke>;
}

export function PinIcon({ size = 17, color = '#B5B5B5' }) {
  return (
    <Stroke size={size} color={color}>
      <Path d="M12 21s6.5-5.6 6.5-11a6.5 6.5 0 0 0-13 0c0 5.4 6.5 11 6.5 11z" />
      <Circle cx="12" cy="10" r="2.4" />
    </Stroke>
  );
}

export function CalendarIcon({ size = 17, color = '#B5B5B5' }) {
  return (
    <Stroke size={size} color={color}>
      <Rect x="3.5" y="5" width="17" height="15.5" rx="3.5" />
      <Path d="M3.5 10.5h17M8 3v4M16 3v4" />
    </Stroke>
  );
}

export function PeopleIcon({ size = 17, color = '#B5B5B5' }) {
  return (
    <Stroke size={size} color={color}>
      <Circle cx="9" cy="8.5" r="3.4" />
      <Path d="M2.8 19.5c.6-3.3 3.1-5.2 6.2-5.2s5.6 1.9 6.2 5.2M16 5.4a3.3 3.3 0 0 1 0 6.2M18.2 14.8c1.7.8 2.8 2.4 3.1 4.7" />
    </Stroke>
  );
}

export function EditIcon({ size = 18, color = '#FFFFFF' }) {
  return <Stroke size={size} color={color}><Path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" /></Stroke>;
}

export function TrashIcon({ size = 17, color = '#FF8F80' }) {
  return <Stroke size={size} color={color}><Path d="M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7M10 11v5M14 11v5" /></Stroke>;
}

export function PlusIcon({ size = 18, color = '#FFFFFF' }) {
  return <Stroke size={size} color={color}><Path d="M12 5v14M5 12h14" /></Stroke>;
}

export function CloseIcon({ size = 20, color = '#FFFFFF' }) {
  return <Stroke size={size} color={color}><Path d="M6 6l12 12M18 6L6 18" /></Stroke>;
}

export function BackIcon({ size = 18, color = '#FFFFFF' }) {
  return <Stroke size={size} color={color} width={2.2}><Path d="M15 5l-7 7 7 7" /></Stroke>;
}

export function ChevronRightIcon({ size = 18, color = '#B5B5B5' }) {
  return <Stroke size={size} color={color}><Path d="M9 5l7 7-7 7" /></Stroke>;
}

export function DocIcon({ size = 19, color = '#FFFFFF' }) {
  return <Stroke size={size} color={color}><Path d="M7 3.5h7l4 4V20.5H7zM14 3.5v4h4M9.5 13h5M9.5 16.5h5" /></Stroke>;
}

export function MicIcon({ size = 20, color = '#FFFFFF' }) {
  return (
    <Stroke size={size} color={color}>
      <Rect x="9" y="3.5" width="6" height="11" rx="3" />
      <Path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
    </Stroke>
  );
}

export function LockIcon({ size = 17, color = '#B5B5B5' }) {
  return (
    <Stroke size={size} color={color}>
      <Rect x="5.5" y="10.5" width="13" height="9.5" rx="2.5" />
      <Path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
    </Stroke>
  );
}

export function InfoIcon({ size = 17, color = '#B5B5B5' }) {
  return (
    <Stroke size={size} color={color}>
      <Circle cx="12" cy="12" r="8.5" />
      <Path d="M12 11v5M12 8h.01" />
    </Stroke>
  );
}

export function CheckIcon({ size = 17, color = '#FFFFFF' }) {
  return <Stroke size={size} color={color} width={2.2}><Path d="M5 12.5l4.5 4.5L19 7.5" /></Stroke>;
}

export function ClockIcon({ size = 17, color = '#B5B5B5' }) {
  return (
    <Stroke size={size} color={color}>
      <Circle cx="12" cy="12" r="8.5" />
      <Path d="M12 7.5V12l3 2" />
    </Stroke>
  );
}

export function ArrowUpRightIcon({ size = 16, color = '#FFFFFF' }) {
  return <Stroke size={size} color={color} width={2}><Path d="M8 16L16 8M9.5 8H16v6.5" /></Stroke>;
}

export function SparkleIcon({ size = 17, color = '#B5B5B5' }) {
  return <Stroke size={size} color={color}><Path d="M12 3.5l1.9 5.6 5.6 1.9-5.6 1.9L12 18.5l-1.9-5.6-5.6-1.9 5.6-1.9z" /></Stroke>;
}

export function HandleIcon({ size = 18, color = '#B5B5B5' }) {
  return <Stroke size={size} color={color}><Path d="M5 9.5h14M5 14.5h14" /></Stroke>;
}

export function PlayIcon({ size = 16, color = '#FFFFFF' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M7 4.6v14.8a1.2 1.2 0 0 0 1.82 1.03l12.2-7.4a1.2 1.2 0 0 0 0-2.06L8.82 3.57A1.2 1.2 0 0 0 7 4.6z" fill={color} />
    </Svg>
  );
}

export function MinusIcon({ size = 20, color = '#FFFFFF' }) {
  return <Stroke size={size} color={color}><Path d="M5 12h14" /></Stroke>;
}
