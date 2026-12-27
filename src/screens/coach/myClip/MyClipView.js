// DX-Coach-Clip — Coach ▸ Settings ▸ My clip (docs/design/clip-setup/src/DX-Coach-Clip.dc.html).
// Presentational: everything comes from props (La367Screen is the container).
// One scrolling column over the fixed Dome ground (.au-long: the ground stays,
// the content scrolls). Board motion: the status light's ckPulse (2.4 s
// ease-in-out, infinite) and the Technical info chevron (.2 s ease rotate when
// the <details> opens/closes — the rows themselves appear at once, like <details>).
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Rect, Circle } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { Ground, Surface, useAnim, useReducedMotion, kf, EASE, C, F } from '../clipSetup/kit';

const CLIP_IMG = require('../../../../assets/clip/2b0063aa727e670b00446b3584110dfa.webp');
const IMG_H = 228;
const IMG_W = (IMG_H * 720) / 1536; // height 228, width auto

const MUTED = '#b5b5b5';
const DIM = '#858890';
const DASH = '—';
const has = (v) => v !== null && v !== undefined && v !== '' && !(typeof v === 'number' && Number.isNaN(v));
const show = (v) => (has(v) ? String(v) : DASH);

// ── Icons (24-unit viewBoxes, stroke = currentColor) ──────────────────────
function Icon({ size, color = '#fff', width = 1.9, children }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round">
      {children}
    </Svg>
  );
}
const ICONS = {
  file: <><Path d="M6.5 3.5h8l4 4v11a2 2 0 0 1-2 2h-10a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z" /><Path d="M14.5 3.5v4h4" /></>,
  light: <><Circle cx="12" cy="12" r="3.2" /><Path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6L18 18M18 6l-1.4 1.4M7.4 16.6L6 18" /></>,
  plus: <Path d="M12 5v14M5 12h14" />,
  info: <><Circle cx="12" cy="12" r="8.5" /><Path d="M12 11v5M12 7.8v.2" /></>,
};

// ── Status light (.ck-led + ckPulse) ───────────────────────────────────────
// box-shadow 0 0 0 0→7px rgba(90,169,255,.55→0) (the ring) + a steady
// 0 0 10px 2px rgba(90,169,255,.8) glow.
const LED = { connected: '#5AA9FF', recording: '#FF4D4D', away: '#6b6f78' };
function StatusLed({ status }) {
  const color = LED[status] || LED.away;
  const live = status !== 'away';
  const v = useAnim(2.4, { loop: true, reduced: 0, run: live });
  const rm = useReducedMotion();
  return (
    <View style={{ width: 9, height: 9 }}>
      {live && rm === false ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute', left: 0, top: 0, width: 9, height: 9, borderRadius: 4.5, backgroundColor: color,
            opacity: kf(v, [[0, 0.55], [0.5, 0], [1, 0.55]], EASE.inOut),
            transform: [{ scale: kf(v, [[0, 1], [0.5, 23 / 9], [1, 1]], EASE.inOut) }],
          }}
        />
      ) : null}
      {live ? (
        // The steady glow (0 0 10px 2px): a 13 pt caster parked off to the side,
        // its shadow offset back under the dot — only the shadow shows.
        <View pointerEvents="none" style={{ position: 'absolute', left: -2 - 1000, top: -2, width: 13, height: 13, borderRadius: 6.5, backgroundColor: color, shadowColor: color, shadowOpacity: 0.8, shadowRadius: 5, shadowOffset: { width: 1000, height: 0 } }} />
      ) : null}
      <View style={{ width: 9, height: 9, borderRadius: 4.5, backgroundColor: color }} />
    </View>
  );
}

// ── Pieces ─────────────────────────────────────────────────────────────────
// .ck-hair: 1 px, margin 0 20, fades in/out at both ends.
function Hair() {
  return (
    <LinearGradient
      style={{ height: 1, marginHorizontal: 20 }}
      start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
      colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.16)', 'rgba(255,255,255,0.16)', 'rgba(255,255,255,0)']}
      locations={[0, 0.14, 0.86, 1]}
    />
  );
}

// .ck-ic: 40 pt circle #2a2e39, 1 px rgba(255,255,255,.14), 19 pt icon.
function RowIcon({ name }) {
  return (
    <View style={s.ic}>
      <Icon size={19}>{ICONS[name]}</Icon>
    </View>
  );
}

function Chevron({ down = false }) {
  return (
    <Icon size={16} color={DIM} width={2.2}>
      <Path d={down ? 'M6 9l6 6 6-6' : 'M9 6l6 6-6 6'} />
    </Icon>
  );
}

// .ck-row: padding 14 16 14 18, gap 14.
function CkRow({ icon, title, sub, trailing, onPress, label }) {
  const body = (pressed) => (
    <View style={[s.row, pressed && { opacity: 0.7 }]}>
      <RowIcon name={icon} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.rowTitle}>{title}</Text>
        <Text style={s.rowSub}>{sub}</Text>
      </View>
      {trailing}
    </View>
  );
  if (!onPress) return body(false);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label || title}>
      {({ pressed }) => body(pressed)}
    </Pressable>
  );
}

// .au-card.au-cool list card (padding 4 0 inside its 1 px border).
function Card({ style, children }) {
  return (
    <Surface fill="cool" shadow="card" radius={28} insetBottom="rgba(0,0,0,0.5)" style={style} innerStyle={{ paddingVertical: 5 }}>
      {children}
    </Surface>
  );
}

// BATTERY / STORAGE tile.
function Tile({ label, value, unit, unitGap, fill, gold, sub, side }) {
  const pct = has(fill) ? Math.max(0, Math.min(100, fill)) : 0;
  return (
    <View style={[s.tile, side === 'l' ? { paddingRight: 18 } : { paddingLeft: 18 }]}>
      <Text style={s.lab}>{label}</Text>
      {/* iOS sets Michroma high in its 40 pt line box; CSS centres it (half-leading) → nudge down. */}
      <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: unitGap, paddingTop: 1, transform: [{ translateY: 5.8 }] }}>
        <Text style={s.num}>{value}</Text>
        <Text style={s.unit} numberOfLines={1}>{unit}</Text>
      </View>
      <View style={s.track}>
        {!has(fill) ? null : gold ? (
          <View style={[s.fillWrap, { width: `${pct}%`, shadowColor: '#f0c24a', shadowOpacity: 0.55, shadowRadius: 5, shadowOffset: { width: 0, height: 0 } }]}>
            <LinearGradient style={StyleSheet.absoluteFill} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} colors={['rgba(240,194,74,0.25)', '#f0c24a']} />
          </View>
        ) : (
          <View style={[s.fillWrap, { width: `${pct}%`, backgroundColor: '#ffffff' }]} />
        )}
      </View>
      <Text style={s.tileSub}>{sub}</Text>
    </View>
  );
}

function KV({ k, v }) {
  return (
    <>
      <Hair />
      <View style={s.kv}>
        <Text style={s.k}>{k}</Text>
        <Text style={s.v}>{show(v)}</Text>
      </View>
    </>
  );
}

// <details class="ck-det">: tap the summary row to open; chevron .2 s ease.
function TechCard({ tech = {}, onShareTech, initialOpen = false }) {
  const [open, setOpen] = useState(initialOpen);
  const rot = useRef(new Animated.Value(0)).current;
  const rm = useReducedMotion();
  useEffect(() => {
    if (rm) { rot.setValue(open ? 1 : 0); return; }
    Animated.timing(rot, { toValue: open ? 1 : 0, duration: 200, easing: EASE.ease, useNativeDriver: true }).start();
  }, [open, rm, rot]);
  return (
    <Card style={{ marginTop: 12, marginHorizontal: 16 }}>
      <CkRow
        icon="info"
        title="Technical info"
        sub="Clip ID, version, signal"
        label="Technical info"
        onPress={() => setOpen((o) => !o)}
        trailing={(
          <Animated.View style={{ transform: [{ rotate: rot.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }] }}>
            <Chevron down />
          </Animated.View>
        )}
      />
      {open ? (
        <View style={{ paddingBottom: 14 }}>
          <KV k="Clip ID" v={tech.clipId} />
          <KV k="Version" v={tech.version} />
          <KV k="Last sync" v={tech.lastSync} />
          <KV k="Sound" v={tech.sound} />
          <KV k="Bluetooth" v={tech.bluetooth} />
          <Pressable onPress={onShareTech} accessibilityRole="button" style={({ pressed }) => [s.share, pressed && { opacity: 0.7 }]}>
            <Icon size={16} width={2}>
              <Path d="M12 15V4M8 7.5L12 3.5l4 4" />
              <Path d="M5.5 12v6a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-6" />
            </Icon>
            <Text style={s.shareT}>Share technical info</Text>
          </Pressable>
        </View>
      ) : null}
    </Card>
  );
}

// "Settings" back pill: .au-glass, 44 tall, padding 0 16 0 10, gap 6.
function BackPill({ onPress }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Back to Settings" style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}>
      <Surface fill="glass" shadow="glass" radius={22} style={{ height: 44 }} innerStyle={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 10, paddingRight: 16 }}>
        <Icon size={18} width={2.2}><Path d="M15 5l-7 7 7 7" /></Icon>
        <Text style={s.back}>Settings</Text>
      </Surface>
    </Pressable>
  );
}

// Board top padding is 58: the 54 pt status bar + 4.
function useTop() {
  const insets = useSafeAreaInsets();
  return Math.max(insets.top, 54) + 4;
}

const STATUS_TEXT = { connected: 'Connected', recording: 'Recording', away: 'Not in range' };

export default function MyClipView({
  status = 'connected', statusLine, battery, batteryHours, freeGB, cardGB, filesOnClip,
  waiting = {}, lightSub, tech, onBack, onTest, onSync, onLight, onSetupAnother, onShareTech, onForget,
  testDisabled = false, scrollToEnd = false, techOpen = false,
}) {
  const top = useTop();
  const { height: H } = useWindowDimensions();
  const ref = useRef(null);
  const bat = has(battery) ? Math.round(battery) : null;
  const free = has(freeGB) ? freeGB : null;
  const used = has(cardGB) && cardGB > 0 && free != null ? ((cardGB - free) / cardGB) * 100 : null;
  const n = has(waiting.count) ? waiting.count : null;

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Ground />
      <ScrollView
        ref={ref}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: top, paddingBottom: 44, minHeight: H }}
        showsVerticalScrollIndicator={false}
        onContentSizeChange={() => { if (scrollToEnd) ref.current?.scrollToEnd({ animated: false }); }}
      >
        {/* Top bar */}
        <View style={s.bar}>
          <BackPill onPress={onBack} />
          <Text style={s.title}>My clip</Text>
        </View>

        {/* The clip */}
        <View style={{ height: 268 }} accessibilityRole="image" accessibilityLabel="InBetween clip">
          <Image source={CLIP_IMG} style={{ position: 'absolute', top: 26, left: '50%', marginLeft: -IMG_W / 2, width: IMG_W, height: IMG_H, opacity: status === 'away' ? 0.55 : 1 }} contentFit="fill" transition={0} />
        </View>

        {/* Status */}
        <View style={{ alignItems: 'center', marginTop: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <StatusLed status={status} />
            <Text style={s.status}>{STATUS_TEXT[status] || STATUS_TEXT.away}</Text>
          </View>
          <Text style={s.statusLine}>{show(statusLine)}</Text>
        </View>

        {/* Battery | Storage */}
        <View style={s.tiles}>
          <Tile
            side="l" label="Battery" value={bat != null ? String(bat) : DASH} unit="%" unitGap={4}
            fill={bat} gold
            sub={has(batteryHours) ? `About ${batteryHours} h of recording` : `About ${DASH} h of recording`}
          />
          <LinearGradient
            style={{ width: 1, alignSelf: 'stretch' }}
            colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.18)', 'rgba(255,255,255,0.18)', 'rgba(255,255,255,0)']}
            locations={[0, 0.3, 0.7, 1]}
          />
          <Tile
            side="r" label="Storage" value={free != null ? String(free) : DASH} unit="GB free" unitGap={6}
            fill={used}
            sub={`of ${show(cardGB)} GB · ${show(filesOnClip)} lessons on it`}
          />
        </View>

        {/* Test the mic */}
        <Pressable onPress={testDisabled ? undefined : onTest} disabled={testDisabled} accessibilityRole="button" accessibilityState={{ disabled: testDisabled }} style={{ marginTop: 26, marginHorizontal: 16 }}>
          {({ pressed }) => (
            <View style={{ opacity: testDisabled ? 0.4 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] }}>
              <Surface fill="gold" shadow="gold" radius={999} border={null} insetTop="rgba(255,255,255,0.5)" style={{ height: 58 }} innerStyle={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                <Icon size={20} color={C.ink} width={2}>
                  <Rect x="9" y="3.5" width="6" height="11" rx="3" />
                  <Path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" />
                </Icon>
                <Text style={s.cta}>Test the mic</Text>
                {pressed ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.08)' }]} /> : null}
              </Surface>
            </View>
          )}
        </Pressable>

        {/* Lessons / light / another clip */}
        <Card style={{ marginTop: 22, marginHorizontal: 16 }}>
          <CkRow
            icon="file"
            title={waiting.canSync ? `${n != null ? n : DASH} lesson${n === 1 ? '' : 's'} waiting` : 'Nothing waiting'}
            sub={show(waiting.sub)}
            onPress={waiting.canSync ? onSync : undefined}
            trailing={waiting.canSync ? (
              <View style={s.pill}><Text style={s.pillT}>Sync now</Text></View>
            ) : null}
          />
          <Hair />
          <CkRow icon="light" title="What the light means" sub={show(lightSub)} onPress={onLight} trailing={<Chevron />} />
          <Hair />
          <CkRow icon="plus" title="Set up another clip" sub="Replace this one or add a spare" onPress={onSetupAnother} trailing={<Chevron />} />
        </Card>

        <TechCard tech={tech} onShareTech={onShareTech} initialOpen={techOpen} />

        {/* Forget */}
        <Pressable onPress={onForget} accessibilityRole="button" style={({ pressed }) => [s.forget, pressed && { opacity: 0.7 }]}>
          <Text style={s.forgetT}>Forget this clip</Text>
        </Pressable>
        <Text style={s.note}>Lessons already on your phone stay. The clip can then be linked to another coach.</Text>
      </ScrollView>
    </View>
  );
}

// Not paired: a centred "Set up my clip" state on the same ground.
export function SetupClipView({ onBack, onSetUp, unavailable = false }) {
  const top = useTop();
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Ground />
      <View style={{ flex: 1, paddingTop: top, paddingBottom: 44 }}>
        <View style={s.bar}>
          <BackPill onPress={onBack} />
          <Text style={s.title}>My clip</Text>
        </View>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 }}>
          <Image source={CLIP_IMG} style={{ width: IMG_W * 0.8, height: IMG_H * 0.8, opacity: 0.55 }} contentFit="fill" transition={0} />
          <Text style={[s.status, { marginTop: 24 }]}>No clip yet</Text>
          <Text style={[s.statusLine, { textAlign: 'center' }]}>
            {unavailable ? 'This build does not include the clip module.' : 'Set it up once, then it sends your lessons on its own.'}
          </Text>
        </View>
        {unavailable ? null : (
          <Pressable onPress={onSetUp} accessibilityRole="button" style={{ marginHorizontal: 16 }}>
            {({ pressed }) => (
              <View style={{ transform: [{ scale: pressed ? 0.985 : 1 }] }}>
                <Surface fill="gold" shadow="gold" radius={999} border={null} insetTop="rgba(255,255,255,0.5)" style={{ height: 58 }} innerStyle={{ alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={s.cta}>Set up my clip</Text>
                </Surface>
              </View>
            )}
          </Pressable>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  bar: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  back: { fontFamily: F.regular, fontSize: 15, color: '#fff' },
  title: { fontFamily: F.regular, fontSize: 15, color: MUTED, paddingRight: 6 },
  status: { fontFamily: F.medium, fontSize: 22, lineHeight: 28, color: '#fff' },
  statusLine: { fontFamily: F.regular, fontSize: 14.5, lineHeight: 18, color: MUTED, marginTop: 6 },
  tiles: { flexDirection: 'row', marginTop: 22, marginHorizontal: 22 },
  tile: { flex: 1, minWidth: 0, gap: 10 },
  lab: { fontFamily: F.regular, fontSize: 11.5, lineHeight: 15, letterSpacing: 1.61, color: DIM, textTransform: 'uppercase' },
  num: { fontFamily: F.num, fontSize: 38, lineHeight: 40, letterSpacing: -1.5, color: '#fff' },
  unit: { fontFamily: F.regular, fontSize: 18, color: '#d6d6d6' },
  track: { height: 2, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.14)' },
  fillWrap: { position: 'absolute', left: 0, top: 0, height: 2, minWidth: 6, borderRadius: 2, overflow: 'visible' },
  tileSub: { fontFamily: F.regular, fontSize: 13.5, lineHeight: 18, color: MUTED },
  cta: { fontFamily: F.medium, fontSize: 17, color: C.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 14, paddingBottom: 14, paddingLeft: 18, paddingRight: 16 },
  ic: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#2a2e39', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontFamily: F.medium, fontSize: 16, lineHeight: 21, color: '#fff' },
  rowSub: { fontFamily: F.regular, fontSize: 13.5, lineHeight: 18, color: MUTED, marginTop: 2 },
  pill: { height: 34, paddingHorizontal: 14, borderRadius: 17, backgroundColor: '#fff', justifyContent: 'center' },
  pillT: { fontFamily: F.medium, fontSize: 14, color: '#000' },
  kv: { flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 11, paddingHorizontal: 22 },
  k: { fontFamily: F.regular, fontSize: 14, lineHeight: 17.6, color: MUTED, flexShrink: 0 },
  v: { fontFamily: F.regular, fontSize: 14, lineHeight: 17.6, color: '#fff', textAlign: 'right', flexShrink: 1, fontVariant: ['tabular-nums'] },
  share: { marginTop: 12, marginHorizontal: 16, height: 48, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  shareT: { fontFamily: F.medium, fontSize: 15, color: '#fff' },
  forget: { marginTop: 26, marginHorizontal: 16, height: 54, borderRadius: 27, borderWidth: 1, borderColor: 'rgba(255,107,94,0.45)', alignItems: 'center', justifyContent: 'center' },
  forgetT: { fontFamily: F.medium, fontSize: 16, color: '#ff8f80' },
  note: { marginTop: 10, marginHorizontal: 28, textAlign: 'center', fontFamily: F.regular, fontSize: 13, lineHeight: 18, color: DIM },
});
