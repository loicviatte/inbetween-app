// After the lesson · syncing (board DX-Coach-Sync).
// Presentational: the coach's "your lesson is being processed" view, shown by
// StartClassScreen once a lesson ends (and by the DevCoachSync preview).
//
//   who      "Chloé Fontaine · 46 min · today"
//   percent  0..100, the big number and the bar
//   steps    [{ key, title, sub?, state: 'done' | 'current' | 'todo' }]
//   note     the footnote under the card
//   onHome   "Back to home"
//
// deriveSyncProgress() turns the screen's real state into percent + steps.
import React, { useEffect, useRef } from 'react';
import { View, Text, ScrollView, Animated, Easing, StyleSheet, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Dome, DomeType } from '../../../theme/dome';
import { Fonts } from '../../../theme';
import { DomeBackground, DomeCard, GoldButton, useDomeTop } from '../../dome';

// ─── Progress from the screen's state ──────────────────────────────────────
// Four equal steps, 25 % each; the current step adds its own fraction when
// one is known (parts sent while the recording uploads).
//   mode 'local'   the clip mic holds the audio: the lesson is saved, the
//                  recording arrives when the coach syncs the mic.
//   mode 'server'  phone chunks upload to Storage, the server writes it down.
//   mode 'device'  legacy: the phone sends the audio for transcription itself.
// parts / partsLeft: chunks of this recording, and those not uploaded yet.
export function deriveSyncProgress({ mode, mins, bytes, parts = 0, partsLeft = 0 }) {
  const size = bytes > 0 ? `${Math.max(1, Math.round(bytes / 1048576))} MB` : null;
  const received = [`${mins} min`, size].filter(Boolean).join(' · ');
  // Transcription runs at a fraction of real time: ~1 min per 15 min of audio.
  const eta = Math.max(1, Math.round(mins / 15));
  const etaSub = `About ${eta} minute${eta === 1 ? '' : 's'} left`;
  const finding = { key: 'find', title: 'Finding your corrections', state: 'todo' };
  const preparing = { key: 'prep', title: 'Preparing your focus points', state: 'todo' };

  if (mode === 'local') {
    return {
      percent: 25,
      steps: [
        { key: 'rec', title: 'Lesson saved', sub: `${mins} min`, state: 'done' },
        { key: 'clip', title: 'Waiting for your clip', sub: 'Sync your mic when you can', state: 'current' },
        finding,
        preparing,
      ],
      note: 'Sync your mic when you can: the audio is matched to this lesson and its focus points follow.',
    };
  }

  const uploading = mode === 'server' && parts > 0 && partsLeft > 0;
  if (uploading) {
    const sent = parts - partsLeft;
    return {
      percent: Math.round((sent / parts) * 25),
      steps: [
        { key: 'rec', title: 'Sending your recording', sub: `${sent} of ${parts} part${parts === 1 ? '' : 's'} sent`, state: 'current' },
        { key: 'write', title: 'Writing it down', state: 'todo' },
        finding,
        preparing,
      ],
      // The parts leave from this phone: closing the app stalls them.
      note: 'Keep the app open until every part is sent. We’ll notify you when it’s ready.',
    };
  }

  return {
    percent: 25,
    steps: [
      { key: 'rec', title: 'Recording received', sub: received, state: 'done' },
      { key: 'write', title: 'Writing it down', sub: etaSub, state: 'current' },
      finding,
      preparing,
    ],
    // 'device': this phone does the transcription itself, so it has to stay
    // open; on the server the coach is free to go.
    note: mode === 'device'
      ? 'Keep the app open while it’s written down — it happens on this phone. We’ll notify you when it’s ready.'
      : 'You can close the app. We’ll notify you when it’s ready.',
  };
}

// ─── Pieces ────────────────────────────────────────────────────────────────
function DoneTick() {
  return (
    <View style={s.tickOn}>
      <Svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="#000000" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M5 12.5l4.5 4.5L19 7.5" />
      </Svg>
    </View>
  );
}

function Spinner() {
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(spin, {
      toValue: 1, duration: 1100, easing: Easing.linear, useNativeDriver: true,
    }));
    loop.start();
    return () => loop.stop();
  }, [spin]);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  return <Animated.View style={[s.spin, { transform: [{ rotate }] }]} />;
}

function StepIcon({ state }) {
  if (state === 'done') return <DoneTick />;
  if (state === 'current') return <Spinner />;
  return <View style={s.tickOff} />;
}

function ProgressBar({ percent }) {
  const v = useRef(new Animated.Value(percent / 100)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: Math.max(0, Math.min(1, percent / 100)), duration: 600, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [percent, v]);
  return (
    <View style={s.track}>
      <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: 'left', transform: [{ scaleX: v }] }]}>
        <LinearGradient
          colors={['rgba(232,181,48,0.10)', Dome.gold, Dome.goldSoft]}
          locations={[0, 0.6, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    </View>
  );
}

// ─── The view ──────────────────────────────────────────────────────────────
export default function LessonSyncView({ who, percent = 0, steps = [], note, onHome }) {
  const top = useDomeTop();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const bottom = Math.max(insets.bottom, 34) + 10;
  const pct = Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <View style={s.page}>
      <DomeBackground height={height} />
      <ScrollView
        style={s.flex}
        contentContainerStyle={{ paddingTop: top + 44, paddingBottom: 22 }}
        showsVerticalScrollIndicator={false}
      >
        {!!who && <Text style={s.who} numberOfLines={1}>{who}</Text>}
        <View style={s.head} accessible accessibilityLabel={`${pct} percent of your lesson processed`}>
          <View style={s.numRow}>
            <Text style={s.num} allowFontScaling={false}>{pct}</Text>
            <Text style={s.pctSign} allowFontScaling={false}>%</Text>
          </View>
          <Text style={s.headSub}>of your lesson processed</Text>
        </View>
        <ProgressBar percent={pct} />
        <DomeCard tone="cool" style={s.card} contentStyle={s.cardIn}>
          {steps.map((st, i) => (
            <React.Fragment key={st.key || i}>
              {i > 0 && <View style={s.sep} />}
              <View style={s.row}>
                <StepIcon state={st.state} />
                <View style={s.flex}>
                  <Text style={st.state === 'todo' ? s.titleOff : s.title} numberOfLines={2}>{st.title}</Text>
                  {!!st.sub && st.state !== 'todo' && <Text style={s.sub} numberOfLines={1}>{st.sub}</Text>}
                </View>
              </View>
            </React.Fragment>
          ))}
        </DomeCard>
        {!!note && <Text style={s.note}>{note}</Text>}
      </ScrollView>
      {!!onHome && (
        <View style={[s.foot, { paddingBottom: bottom }]}>
          <GoldButton label="Back to home" onPress={onHome} height={58} full textStyle={s.btnTxt} />
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: Dome.bg },
  flex: { flex: 1 },
  who: { paddingTop: 28, paddingHorizontal: 22, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  head: { paddingTop: 10, paddingBottom: 6, paddingLeft: 22, paddingRight: 24, alignItems: 'flex-start' },
  numRow: { flexDirection: 'row', alignItems: 'flex-end' },
  num: { fontFamily: DomeType.numeric, fontSize: 84, lineHeight: 104, letterSpacing: -4, color: Dome.fg1, marginTop: -7, marginBottom: -21 },
  pctSign: { fontFamily: Fonts.regular, fontSize: 22, lineHeight: 26, color: Dome.link, marginLeft: 8, marginBottom: -5 },
  headSub: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, letterSpacing: 0.3, color: Dome.fg2, marginTop: 9, marginLeft: 5 },
  track: { marginTop: 22, marginHorizontal: 22, height: 2, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' },
  card: { marginTop: 24, marginHorizontal: Dome.side },
  cardIn: { paddingVertical: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 13, paddingBottom: 13, paddingLeft: 20, paddingRight: 18 },
  sep: { height: 1, marginLeft: 58, backgroundColor: Dome.hairline },
  title: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 20, color: Dome.fg1 },
  titleOff: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 20, color: Dome.fg2 },
  sub: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },
  tickOn: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center' },
  tickOff: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: Dome.muted },
  spin: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: 'rgba(255,255,255,0.2)', borderTopColor: Dome.gold },
  note: { marginTop: 14, marginHorizontal: 22, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 19, color: Dome.fg2 },
  foot: { paddingHorizontal: Dome.side },
  btnTxt: { fontSize: 18 },
});
