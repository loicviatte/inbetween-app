// Dome — the dark redesign (canvas "InBetween App Screens", pages "Redesign · … (chosen)").
// One place for its colours, type and surfaces, so every redesigned screen
// reads as the same app. Components that draw these live in components/dome/.
import { Fonts } from './index';

export const Dome = {
  // Ground: near-black with a blue haze on the left and a gold glow top right
  // (DomeBackground paints it).
  bg: '#05070b',

  // Text
  fg1: '#FFFFFF',
  fg2: '#B5B5B5', // secondary copy, meta
  fg3: '#8A8A8A', // captions on plain black
  link: '#D6D6D6', // "See all", "Read more", inactive tab icons
  muted: '#858890', // empty ticks, idle dots, rails

  // Brand
  gold: '#F0C24A',
  goldTop: '#F6D273', // top of the gold button's gradient
  goldDeep: '#E8B530',
  goldSoft: '#F9DF9B',
  goldWash: 'rgba(240,194,74,0.14)',
  onGold: '#141005',
  blue: '#4A6A9A',
  blueSoft: '#7F97BB',

  // Status (always with a word)
  success: '#7FB77E',
  warning: '#D68A3C',
  danger: '#D06A5A',
  info: '#6FA8C8',

  // Surfaces
  glassTop: '#222631',
  glassBottom: '#14171D',
  cardMid: '#161920',
  cardBottom: '#101217',
  avatar: '#2A2E39',
  hairline: 'rgba(255,255,255,0.10)',
  border: 'rgba(255,255,255,0.13)',
  borderTop: 'rgba(255,255,255,0.26)', // the 1px top highlight of glass and cards
  ghostBorder: 'rgba(255,255,255,0.62)',
  ghostFill: 'rgba(255,255,255,0.04)',
  rowLine: 'rgba(255,255,255,0.08)',

  // Shapes
  radiusCard: 28,
  radiusPill: 999,
  side: 16, // screen gutter for cards
  textSide: 22, // gutter for titles and section heads
};

// Type: Outfit for words, Michroma for the big numbers.
export const DomeType = {
  numeric: 'Michroma-Regular',
  light: 'Outfit-Light',
  regular: Fonts.regular,
  medium: Fonts.medium,
  semiBold: Fonts.semiBold,
  bold: Fonts.bold,
};

// Ready-made text styles, named after their role in the designs.
export const DomeText = {
  h1: { fontFamily: Fonts.medium, fontSize: 29, lineHeight: 34, letterSpacing: -0.3, color: Dome.fg1 },
  h2: { fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1 },
  cardTitle: { fontFamily: Fonts.medium, fontSize: 22, lineHeight: 27, color: Dome.fg1 },
  body: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: Dome.fg1 },
  bodySecondary: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2 },
  meta: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  small: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 17, color: Dome.fg2 },
  link: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  number: { fontFamily: 'Michroma-Regular', color: Dome.fg1 },
};
