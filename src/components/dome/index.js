// Dome kit — the building blocks of the dark redesign. Every redesigned screen
// is made of these, so a change of look happens here once.
//
//   DomeBackground  the page ground (black, blue haze left, gold glow top right)
//   Glass           the raised dark-glass surface (icon buttons, pills, bars)
//   DomeCard        a card: tone "cool" (blue light top-left) or "warm" (gold glow bottom-right)
//   GlassIconButton a 44pt round glass button with an icon and an optional badge
//   BackPill        the "‹ Lessons" back button at the top of a pushed screen
//   GoldButton      the one gold action of a view
//   GhostButton     the outlined secondary action
//   Segmented       a row of tabs in a glass pill, the selected one white
//   SectionHead     a section title with an optional link on the right
//   Initials        a small round avatar with initials
//   DomeScreen      background + safe area, the frame of every redesigned screen
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, useWindowDimensions, Keyboard, Platform } from 'react-native';
import Svg, { Defs, RadialGradient, LinearGradient as SvgLinear, Stop, Rect } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Dome, DomeText } from '../../theme/dome';
import { ChevronLeft } from './icons';
import { Fonts } from '../../theme';

// CSS 165deg, as expo-linear-gradient points.
const G165 = { start: { x: 0.37, y: 0 }, end: { x: 0.63, y: 1 } };

// ─── Couple mode ──────────────────────────────────────────────────────────────
// Couple screens (boards DP-Couple-*): the ground's blue haze and the cool
// cards' blue light turn violet. Wrap a screen in <CoupleTone> to switch it on;
// DomeBackground and DomeCard read it. Off everywhere else.
const CoupleToneContext = React.createContext(false);
export function CoupleTone({ on = true, children }) {
  return <CoupleToneContext.Provider value={!!on}>{children}</CoupleToneContext.Provider>;
}
export function useCoupleTone() { return React.useContext(CoupleToneContext); }

// ─── Background ───────────────────────────────────────────────────────────────
// Two radial lights over near-black, drawn once at screen size. `height` lets a
// long page keep the lights at the top rather than stretched over its length.
// Memoized (here and the faces below): these are SVG drawn on the main thread,
// and a parent re-render (a 1 s timer, typing, a swipe) used to redraw them all.
export const DomeBackground = React.memo(function DomeBackground({ style, height, couple }) {
  const { width, height: winH } = useWindowDimensions();
  const h = height || winH;
  const violet = useCoupleTone() || !!couple;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: violet ? '#06060c' : Dome.bg }, style]}>
      <Svg width={width} height={h} viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs>
          <RadialGradient id="domeBlue" gradientUnits="userSpaceOnUse" cx="8" cy="24" rx="150" ry="62" fx="8" fy="24">
            <Stop offset="0" stopColor={violet ? '#3b3478' : '#263c62'} stopOpacity="1" />
            <Stop offset="0.4" stopColor={violet ? '#201c47' : '#17243b'} stopOpacity="1" />
            <Stop offset="0.78" stopColor={violet ? '#201c47' : '#17243b'} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="domeGold" gradientUnits="userSpaceOnUse" cx="108" cy="2" rx="95" ry="48" fx="108" fy="2">
            <Stop offset="0" stopColor="#f0c24a" stopOpacity="0.5" />
            <Stop offset="0.32" stopColor="#e8b530" stopOpacity="0.2" />
            <Stop offset="0.66" stopColor="#e8b530" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill="url(#domeBlue)" />
        <Rect x="0" y="0" width="100" height="100" fill="url(#domeGold)" />
      </Svg>
    </View>
  );
});

// Where content starts under the status bar. The designs put the first row at
// 58pt (a Dynamic Island iPhone); phones with a taller safe area keep theirs.
export const DOME_TOP = 58;
export function useDomeTop() {
  const insets = useSafeAreaInsets();
  return Math.max(insets.top, DOME_TOP);
}

// The frame of a redesigned screen: the ground, then content from useDomeTop().
export function DomeScreen({ children, edges = ['top', 'left', 'right'], style }) {
  const top = useDomeTop();
  const rest = edges.filter((e) => e !== 'top');
  return (
    <View style={{ flex: 1, backgroundColor: Dome.bg }}>
      <DomeBackground />
      <SafeAreaView style={[{ flex: 1 }, edges.includes('top') && { paddingTop: top }, style]} edges={rest}>
        {children}
      </SafeAreaView>
    </View>
  );
}

// ─── Rim ──────────────────────────────────────────────────────────────────────
// The edge of glass and cards: a 1px border at 13% white, and inside it the
// 1px top highlight (CSS inset 0 1px 0 rgba(255,255,255,.16)); cards also get
// the 1px dark line at the bottom (inset 0 -1px 0 rgba(0,0,0,.5)).
// The 1px rim (rgba 255,.13) and the inset light along the top edge (CSS
// `inset 0 1px 0 rgba(255,255,255,.16)`; cards add a dark one at the bottom).
// The inset is an SVG stroke following the exact rounded shape and fading out
// down the sides — a top-only border bends wrongly on circles and pills.
export const Rim = React.memo(function Rim({ radius, bottom = false }) {
  return (
    <>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, k.rim, { borderRadius: radius }]} />
      <TopSheen radius={radius} inset={1} opacity={0.16} bottom={bottom} />
    </>
  );
});

// A 1px light along the top edge of any rounded shape (CSS `inset 0 1px 0
// rgba(255,255,255,a)`), drawn as an SVG stroke that follows the exact curve
// and fades out down the sides. Use it instead of `borderTopWidth` on rounded
// views — iOS draws a top-only border on a circle or pill as a flat segment.
// inset: how far inside the shape's edge (1 when sitting inside a 1px rim).
// bottom: also a dark line along the bottom (cards).
export const TopSheen = React.memo(function TopSheen({ radius, opacity = 0.16, inset = 0, bottom = false }) {
  const [size, setSize] = React.useState(null);
  const id = React.useMemo(() => `sheen${Math.random().toString(36).slice(2, 8)}`, []);
  const o = inset + 0.5;
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (!size || size.w !== width || size.h !== height) setSize({ w: width, h: height });
      }}
    >
      {size && size.w > 2 && size.h > 2 ? (
        <Svg width={size.w} height={size.h}>
          <Defs>
            <SvgLinear id={id} x1="0" y1="0" x2="0" y2={size.h} gradientUnits="userSpaceOnUse">
              {[
                <Stop key="a" offset="0" stopColor="#ffffff" stopOpacity={String(opacity)} />,
                <Stop key="b" offset={String(Math.min(0.5, 10 / size.h))} stopColor="#ffffff" stopOpacity="0" />,
                ...(bottom ? [
                  <Stop key="c" offset={String(Math.max(0.5, 1 - 10 / size.h))} stopColor="#000000" stopOpacity="0" />,
                  <Stop key="d" offset="1" stopColor="#000000" stopOpacity="0.5" />,
                ] : []),
              ]}
            </SvgLinear>
          </Defs>
          <Rect
            x={o} y={o}
            width={size.w - 2 * o} height={size.h - 2 * o}
            rx={Math.max(0, Math.min(radius, size.h / 2, size.w / 2) - o)}
            fill="none" stroke={`url(#${id})`} strokeWidth={1}
          />
        </Svg>
      ) : null}
    </View>
  );
});

// Whether the keyboard is up. A footer pinned above the keyboard drops its
// home-indicator padding while it is (the keyboard already covers that area).
export function useKeyboardShown() {
  const [shown, setShown] = React.useState(false);
  React.useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const a = Keyboard.addListener(showEvt, () => setShown(true));
    const b = Keyboard.addListener(hideEvt, () => setShown(false));
    return () => { a.remove(); b.remove(); };
  }, []);
  return shown;
}

// ─── Glass ────────────────────────────────────────────────────────────────────
const GlassFace = React.memo(function GlassFace({ radius }) {
  return (
    <>
      <LinearGradient
        colors={[Dome.glassTop, Dome.glassBottom]}
        {...G165}
        style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
      />
      <Rim radius={radius} />
    </>
  );
});

export function Glass({ style, children, radius = 22, shadow = true, ...rest }) {
  return (
    // An opaque base under the gradient: with nothing solid to trace, iOS drew
    // the shadow offscreen from the pixels on every frame the view moved.
    <View style={[{ borderRadius: radius }, shadow && sh.glass, shadow && { backgroundColor: Dome.glassBottom }, style]} {...rest}>
      <GlassFace radius={radius} />
      {children}
    </View>
  );
}

// ─── Card ─────────────────────────────────────────────────────────────────────
// tone "cool": a blue light from the top-left (lists, summaries, stat tiles).
// tone "warm": a gold glow from the bottom-right (focus points, the hero card).
// The card's look (gradient, light, rim), apart from its content so a content
// update doesn't redraw it.
const CardFace = React.memo(function CardFace({ tone, radius, violet }) {
  // Couple mode: the cool card's blue light turns violet (au-cool on DP-Couple-*).
  if (violet && tone !== 'warm') {
    return (
      <View style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]} pointerEvents="none">
        <LinearGradient colors={['#242432', '#171722', '#101018']} locations={[0, 0.55, 1]} {...G165} style={StyleSheet.absoluteFill} />
        <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" style={StyleSheet.absoluteFill}>
          <Defs>
            <RadialGradient id="cardViolet" gradientUnits="userSpaceOnUse" cx="0" cy="0" rx="120" ry="120" fx="0" fy="0">
              <Stop offset="0" stopColor="#7064be" stopOpacity="0.42" />
              <Stop offset="0.42" stopColor="#463c82" stopOpacity="0.14" />
              <Stop offset="0.7" stopColor="#463c82" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width="100" height="100" fill="url(#cardViolet)" />
        </Svg>
        <Rim radius={radius} bottom />
      </View>
    );
  }
  return (
  <View style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]} pointerEvents="none">
    <LinearGradient
      colors={tone === 'warm' ? ['#232733', Dome.cardMid, '#0f1116'] : [Dome.glassTop, Dome.cardMid, Dome.cardBottom]}
      locations={[0, 0.55, 1]}
      {...G165}
      style={StyleSheet.absoluteFill}
    />
    <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" style={StyleSheet.absoluteFill}>
      <Defs>
        {tone === 'warm' ? (
          <RadialGradient id="cardCool" gradientUnits="userSpaceOnUse" cx="0" cy="0" rx="90" ry="90" fx="0" fy="0">
            <Stop offset="0" stopColor="#4a6a9a" stopOpacity="0.22" />
            <Stop offset="0.6" stopColor="#4a6a9a" stopOpacity="0" />
          </RadialGradient>
        ) : (
          <RadialGradient id="cardCool" gradientUnits="userSpaceOnUse" cx="0" cy="0" rx="120" ry="120" fx="0" fy="0">
            <Stop offset="0" stopColor="#4a6a9a" stopOpacity="0.42" />
            <Stop offset="0.42" stopColor="#2e4670" stopOpacity="0.14" />
            <Stop offset="0.7" stopColor="#2e4670" stopOpacity="0" />
          </RadialGradient>
        )}
        <RadialGradient id="cardWarm" gradientUnits="userSpaceOnUse" cx="100" cy="100" rx="95" ry="120" fx="100" fy="100">
          <Stop offset="0" stopColor="#f0c24a" stopOpacity="0.30" />
          <Stop offset="0.38" stopColor="#e8b530" stopOpacity="0.10" />
          <Stop offset="0.66" stopColor="#e8b530" stopOpacity="0" />
        </RadialGradient>
      </Defs>
      <Rect x="0" y="0" width="100" height="100" fill="url(#cardCool)" />
      {tone === 'warm' ? <Rect x="0" y="0" width="100" height="100" fill="url(#cardWarm)" /> : null}
    </Svg>
    <Rim radius={radius} bottom />
  </View>
  );
});

export function DomeCard({ tone = 'cool', style, contentStyle, children, radius = Dome.radiusCard, onPress, accessibilityLabel, accessibilityRole, disabled, onLayout }) {
  // tone "couple": a violet card anywhere; a cool card turns violet in couple mode.
  const coupleMode = useCoupleTone();
  const violet = tone === 'couple' || (tone === 'cool' && coupleMode);
  const body = (
    <>
      <CardFace tone={tone === 'couple' ? 'cool' : tone} radius={radius} violet={violet} />
      <View style={contentStyle}>{children}</View>
    </>
  );
  const frame = [{ borderRadius: radius, backgroundColor: Dome.cardMid }, sh.card, style];
  if (onPress) {
    return (
      <TouchableOpacity
        style={frame}
        onLayout={onLayout}
        onPress={onPress}
        activeOpacity={0.85}
        disabled={disabled}
        accessibilityRole={accessibilityRole || 'button'}
        accessibilityLabel={accessibilityLabel}
      >
        {body}
      </TouchableOpacity>
    );
  }
  return <View style={frame} onLayout={onLayout} accessibilityLabel={accessibilityLabel}>{body}</View>;
}

// ─── Buttons ──────────────────────────────────────────────────────────────────
// tone "alert" (default): white pill, black figure — unread things (the bell).
// tone "count": dark glass pill with a light rim, white figure — a plain
// count on a button (Notes in Lessons).
export function Badge({ count, style, tone = 'alert' }) {
  if (!count) return null;
  const isCount = tone === 'count';
  return (
    <View style={[isCount ? k.badgeCount : k.badge, style]}>
      <Text style={isCount ? k.badgeCountTxt : k.badgeTxt} allowFontScaling={false}>
        {isCount ? (count > 99 ? '99+' : count) : (count > 9 ? '9+' : count)}
      </Text>
    </View>
  );
}

export function GlassIconButton({ icon, iconNode, size = 44, iconSize = 20, onPress, badge = 0, badgeTone = 'alert', label, style, disabled }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.75}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[{ width: size, height: size }, disabled && { opacity: 0.4 }, style]}
    >
      <Glass radius={size / 2} style={[k.center, { width: size, height: size }]}>
        {iconNode || <Ionicons name={icon} size={iconSize} color={Dome.fg1} />}
      </Glass>
      <Badge count={badge} tone={badgeTone} style={badgeTone === 'count' ? k.badgeCountPos : k.badgePos} />
    </TouchableOpacity>
  );
}

export function BackPill({ label = 'Back', onPress, style }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={`Back to ${label}`}
      hitSlop={{ top: 4, bottom: 4 }}
      style={[{ alignSelf: 'flex-start' }, style]}
    >
      <Glass style={k.back}>
        <ChevronLeft size={18} color={Dome.fg1} />
        <Text style={k.backTxt} numberOfLines={1}>{label}</Text>
      </Glass>
    </TouchableOpacity>
  );
}

// `maxScale`: optional cap on how far the label grows with the text size.
export function GoldButton({ label, icon, onPress, disabled, style, height = 48, full = false, textStyle, accessibilityLabel, maxScale }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      style={[{ height, borderRadius: height / 2, backgroundColor: Dome.gold }, full && { alignSelf: 'stretch' }, sh.gold, disabled && { opacity: 0.45 }, style]}
    >
      <LinearGradient
        colors={[Dome.goldTop, Dome.gold]}
        style={[k.btn, { height, borderRadius: height / 2 }, full && k.btnFull]}
      >
        <TopSheen radius={height / 2} opacity={0.5} />
        {typeof icon === 'string' ? <Ionicons name={icon} size={16} color={Dome.onGold} /> : icon || null}
        <Text style={[k.goldTxt, textStyle]} numberOfLines={1} maxFontSizeMultiplier={maxScale}>{label}</Text>
      </LinearGradient>
    </TouchableOpacity>
  );
}

export function GhostButton({ label, icon, onPress, disabled, style, height = 48, full = false, textStyle, accessibilityLabel }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      style={[k.btn, k.ghost, { height, borderRadius: height / 2 }, full && { alignSelf: 'stretch' }, full && k.btnFull, disabled && { opacity: 0.45 }, style]}
    >
      {typeof icon === 'string' ? <Ionicons name={icon} size={16} color={Dome.fg1} /> : icon || null}
      <Text style={[k.ghostTxt, textStyle]} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
}

// ─── Segmented tabs ───────────────────────────────────────────────────────────
// options: [{ key, label, badge?, flex? }] (flex: the tab's share of the width, 1 by default)
// softBadge: the selected tab's count in grey rather than black (design page 13).
export function Segmented({ options, value, onChange, style, height = 48, softBadge = false }) {
  const inner = height - 10;
  return (
    <Glass radius={height / 2} style={[k.seg, { height }, style]} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <TouchableOpacity
            key={o.key}
            onPress={() => onChange?.(o.key)}
            activeOpacity={0.75}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={[k.segItem, { height: inner, borderRadius: inner / 2 }, o.flex != null && { flex: o.flex }, on && k.segOn]}
          >
            <Text style={[k.segTxt, on && k.segTxtOn]} numberOfLines={1}>{o.label}</Text>
            {o.badge ? <Text style={[k.segBadge, softBadge && { color: Dome.fg3 }, on && { color: softBadge ? '#6A6A6A' : '#000' }]} numberOfLines={1}>{o.badge}</Text> : null}
          </TouchableOpacity>
        );
      })}
    </Glass>
  );
}

// ─── Section head ─────────────────────────────────────────────────────────────
// top: the space above the title (26 in most artboards; Train's is 24).
export function SectionHead({ title, link, onLink, count, style, top = 26 }) {
  return (
    <View style={[k.section, { paddingTop: top }, style]}>
      <Text style={DomeText.h2} numberOfLines={1}>{title}</Text>
      {link ? (
        <TouchableOpacity onPress={onLink} activeOpacity={0.6} hitSlop={{ top: 12, bottom: 12, left: 12, right: 8 }} accessibilityRole="button">
          <Text style={DomeText.link}>{link}</Text>
        </TouchableOpacity>
      ) : count != null ? (
        <Text style={DomeText.meta}>{count}</Text>
      ) : null}
    </View>
  );
}

// ─── Avatar ───────────────────────────────────────────────────────────────────
// The designs' initials: 11.5pt at 28, 11 at 32, 13 at 40 (else ~0.36 × size);
// `fontSize` overrides. `rim`: the white ring's opacity (0 for none).
const INITIALS_FS = { 24: 10, 28: 11.5, 32: 11, 40: 13, 44: 14 };
export function Initials({ name, initials, size = 28, gold = false, style, fontSize, rim = 0.16 }) {
  const fs = fontSize || INITIALS_FS[size] || Math.round(size * 0.36 * 2) / 2;
  const txt = initials || (name || '').split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '·';
  if (gold) {
    return (
      <LinearGradient colors={[Dome.goldTop, Dome.gold]} style={[k.center, { width: size, height: size, borderRadius: size / 2 }, style]}>
        <Text style={[k.initials, { fontSize: fs, color: Dome.onGold }]}>{txt}</Text>
      </LinearGradient>
    );
  }
  return (
    <View style={[k.center, k.initialsBox, { width: size, height: size, borderRadius: size / 2, borderColor: `rgba(255,255,255,${rim})`, borderWidth: rim ? 1 : 0 }, style]}>
      <Text style={[k.initials, { fontSize: fs }]}>{txt}</Text>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const sh = StyleSheet.create({
  glass: { shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 10, shadowOffset: { width: 0, height: 8 }, elevation: 4 },
  card: { shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 17, shadowOffset: { width: 0, height: 14 }, elevation: 8 },
  gold: { shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 1, shadowOffset: { width: 0, height: 1 } },
});

const k = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  rim: { borderWidth: 1, borderColor: Dome.border },
  rimIn: { position: 'absolute', top: 1, left: 1, right: 1, bottom: 1, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.16)' },
  rimInBottom: { borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.5)' },
  badge: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  badgeTxt: { fontFamily: Fonts.semiBold, fontSize: 11, color: '#000000' },
  badgePos: { position: 'absolute', top: -3, right: -3 },
  badgeCount: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: '#14171D', borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)', alignItems: 'center', justifyContent: 'center' },
  badgeCountTxt: { fontFamily: Fonts.medium, fontSize: 11.5, color: '#FFFFFF' },
  badgeCountPos: { position: 'absolute', top: -4, right: -4 },
  back: { height: 44, paddingLeft: 10, paddingRight: 16, flexDirection: 'row', alignItems: 'center', gap: 6 },
  backTxt: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1 },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingLeft: 19, paddingRight: 24 },
  // A full-width button centres its label: even sides, not the 19/24 of a pill.
  btnFull: { justifyContent: 'center', paddingLeft: 16, paddingRight: 16 },
  goldTxt: { fontFamily: Fonts.semiBold, fontSize: 16, letterSpacing: 0.1, color: Dome.onGold },
  ghost: { backgroundColor: Dome.ghostFill, borderWidth: 1, borderColor: Dome.ghostBorder },
  ghostTxt: { fontFamily: Fonts.medium, fontSize: 16, letterSpacing: 0.1, color: Dome.fg1 },
  seg: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, gap: 2 },
  segItem: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6.5, paddingHorizontal: 10 },
  segOn: { backgroundColor: '#FFFFFF' },
  segTxt: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  segTxtOn: { fontFamily: Fonts.semiBold, color: '#000000' },
  segBadge: { fontFamily: Fonts.medium, fontSize: 15, color: '#FFFFFF' },
  section: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Dome.textSide, paddingBottom: 10, gap: 12 },
  initialsBox: { backgroundColor: Dome.avatar, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  initials: { fontFamily: Fonts.medium, color: '#FFFFFF' },
});
