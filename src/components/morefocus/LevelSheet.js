// "More focus points" — the one-time sheet at Home open (boards DX-Level-Up,
// DX-Level-Down):
//   kind 'up'   (level_offer 'offered_up'): "Ready for a 4th focus point?"
//               Start with 4 / Stay at 3 → onAnswer(true | false).
//   kind 'down' (level_offer 'stepped_down'): there is no offer to step down,
//               the level already dropped; the sheet only says so, neutral,
//               with one "Got it" → onAnswer(true) (clears the note).
// count: the dancer's current base count (3..5).
import React, { useEffect, useRef } from 'react';
import { View, Text, Modal, Pressable, StyleSheet, TouchableOpacity, Animated, Easing, useWindowDimensions } from 'react-native';
import { DomeCard, GoldButton } from '../dome';
import { Dome } from '../../theme/dome';
import { Fonts } from '../../theme';
import { reduceMotion } from '../motion/studentMotion';

const ORD = { 2: '2nd', 3: '3rd', 4: '4th', 5: '5th', 6: '6th' };
const ordinal = (n) => ORD[n] || `${n}th`;

export default function LevelSheet({ visible, kind, count, onAnswer, onClose, busy = false }) {
  const { height: H } = useWindowDimensions();
  const y = useRef(new Animated.Value(H)).current;
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!visible) return;
    if (reduceMotion()) { y.setValue(0); fade.setValue(1); return; }
    y.setValue(H); fade.setValue(0);
    Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: 240, useNativeDriver: true }),
      Animated.timing(y, { toValue: 0, duration: 420, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: true }),
    ]).start();
  }, [visible, H, y, fade]);

  const up = kind === 'up';
  const n = Math.max(3, count || 3);
  const next = n + 1;
  // up: n white + the new one gold; down: n white + the one set aside, dim.
  const bars = up ? [...Array(n).fill('on'), 'gold'] : [...Array(n).fill('on'), 'off'];
  const title = up ? `Ready for a ${ordinal(next)} focus point?` : 'Busy weeks?';

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: fade }]}>
        <Pressable style={sh.backdrop} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
      </Animated.View>
      <Animated.View style={[sh.wrap, { transform: [{ translateY: y }] }]} pointerEvents="box-none">
        <DomeCard tone="cool" radius={34} style={sh.card} contentStyle={sh.inner}>
          <View accessibilityViewIsModal accessibilityLabel={title} style={{ alignItems: 'center', alignSelf: 'stretch' }}>
            <View style={sh.grab} />
            {/* The server's rule: 3 lessons in a row at 90% or more (level_up_percent). */}
            {up ? <Text style={sh.eyebrow} accessibilityLabel="3 lessons in a row at 90% or more">3 LESSONS IN A ROW AT 90%+</Text> : null}
            <Text style={[sh.title, up ? sh.titleUp : sh.titleDown]} accessibilityRole="header">{title}</Text>
            <View style={sh.bars} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {bars.map((t, i) => <View key={i} style={[sh.bar, t === 'gold' && sh.barGold, t === 'off' && sh.barOff]} />)}
            </View>
            <Text style={sh.body}>
              {up
                ? `You would start each lesson with ${next} instead of ${n}. You can go back whenever you want.`
                : `You’re back to ${n} focus points for now. The ${ordinal(next)} waits for you, nothing is lost.`}
            </Text>
            {up ? (
              <>
                <GoldButton label={`Start with ${next}`} onPress={() => onAnswer(true)} disabled={busy} height={58} full style={sh.first} textStyle={{ fontSize: 18 }} />
                <TouchableOpacity style={[sh.ghost, { height: 52, borderRadius: 26 }]} onPress={() => onAnswer(false)} disabled={busy} activeOpacity={0.7} accessibilityRole="button">
                  <Text style={sh.ghostT}>{`Stay at ${n}`}</Text>
                </TouchableOpacity>
              </>
            ) : (
              <TouchableOpacity style={[sh.ghost, sh.first, { height: 56, borderRadius: 28, marginTop: 22 }]} onPress={() => onAnswer(true)} disabled={busy} activeOpacity={0.7} accessibilityRole="button">
                <Text style={[sh.ghostT, { fontSize: 17 }]}>Got it</Text>
              </TouchableOpacity>
            )}
          </View>
        </DomeCard>
      </Animated.View>
    </Modal>
  );
}

const sh = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(3,5,9,0.62)' },
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  // The card's bottom corners sit under the screen edge.
  card: { marginBottom: -34, shadowColor: '#000', shadowOpacity: 0.6, shadowRadius: 30, shadowOffset: { width: 0, height: -24 } },
  inner: { paddingTop: 10, paddingHorizontal: 16, paddingBottom: 36 + 34, alignItems: 'center' },
  grab: { width: 38, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.3)' },
  eyebrow: { marginTop: 22, fontFamily: Fonts.regular, fontSize: 12.5, letterSpacing: 2.5, color: Dome.fg2, textAlign: 'center' },
  title: { marginHorizontal: 20, textAlign: 'center', fontFamily: Fonts.medium, color: Dome.fg1 },
  titleUp: { marginTop: 10, fontSize: 26, lineHeight: 32 },
  titleDown: { marginTop: 22, fontSize: 24, lineHeight: 30 },
  bars: { marginTop: 18, flexDirection: 'row', gap: 5 },
  bar: { width: 26, height: 5, borderRadius: 3, backgroundColor: '#FFFFFF' },
  barGold: { backgroundColor: Dome.gold },
  barOff: { backgroundColor: 'rgba(255,255,255,0.22)' },
  body: { marginTop: 16, marginHorizontal: 22, textAlign: 'center', fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.link },
  first: { marginTop: 22 },
  ghost: {
    alignSelf: 'stretch', marginTop: 10, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.04)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)',
  },
  ghostT: { fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1 },
});
