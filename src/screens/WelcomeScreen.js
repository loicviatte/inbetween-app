// Welcome — the previous entry of the signed-out flow (kept registered;
// Onboarding opens on its own welcome now). Dome (DO-Welcome): the mark and
// wordmark, the promise, three lines, then a single CTA into registration.

import React, { useState } from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Fonts } from '../theme';
import { Dome } from '../theme/dome';
import { DomeBackground, GoldButton, useDomeTop } from '../components/dome';

const AI_MARK = require('../../assets/ai-mark.png');

const VALUE_PROPS = [
  'Focus points from every lesson',
  'Train solo or as a couple',
  'Walk into your private ready',
];

export default function WelcomeScreen({ navigation }) {
  const top = useDomeTop();
  // The artboard's spacers are 7% and 19% of the content area's height
  // (its scroll box less its 22pt bottom padding).
  const [areaH, setAreaH] = useState(634);

  return (
    <View style={styles.page}>
      <DomeBackground />
      <View style={[styles.frame, { paddingTop: top }]}>
        <View style={styles.area} onLayout={(e) => setAreaH(e.nativeEvent.layout.height)}>
          <View style={{ height: Math.max(16, (areaH - 22) * 0.07) }} />
          <View style={styles.brand}>
            <Image source={AI_MARK} style={styles.logo} resizeMode="contain" />
            <Text style={styles.wordmark}>InBetween</Text>
          </View>
          <View style={{ height: Math.max(24, (areaH - 22) * 0.19) }} />
          <Text style={styles.h1}>Where the progress happens.</Text>
          <View style={styles.valueList}>
            {VALUE_PROPS.map((line) => (
              <View key={line} style={styles.valueRow}>
                <LinearGradient
                  colors={['rgba(240,194,74,0.15)', Dome.goldSoft]}
                  start={{ x: 0, y: 0.5 }}
                  end={{ x: 1, y: 0.5 }}
                  style={styles.dash}
                />
                <Text style={styles.valueText}>{line}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.foot}>
          <GoldButton
            label="Create account"
            onPress={() => navigation.navigate('Onboarding')}
            height={58}
            full
            textStyle={styles.goldTxt}
          />
          <View style={styles.linkRow}>
            <Text style={styles.linkMuted}>Already have an account?</Text>
            <TouchableOpacity
              style={styles.linkHit}
              onPress={() => navigation.navigate('Login')}
              activeOpacity={0.7}
              accessibilityRole="button"
            >
              <Text style={styles.linkBold}>Sign in</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Dome.bg },
  frame: { flex: 1 },
  area: { flex: 1, overflow: 'hidden' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 22 },
  logo: { width: 56, height: 56 },
  wordmark: { fontFamily: Fonts.medium, fontSize: 24, letterSpacing: -0.3, color: Dome.fg1 },
  h1: { fontFamily: Fonts.medium, fontSize: 38, lineHeight: 43, letterSpacing: -0.6, color: Dome.fg1, paddingHorizontal: 22, transform: [{ translateY: 2 }] },
  valueList: { gap: 10, marginTop: 24, paddingHorizontal: 22 },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  dash: { width: 22, height: 2, borderRadius: 1 },
  valueText: { fontFamily: Fonts.regular, fontSize: 17, lineHeight: 23, color: Dome.fg1 },

  foot: { paddingHorizontal: 16, paddingBottom: 44, gap: 6 },
  goldTxt: { fontSize: 18 },
  linkRow: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  linkHit: { height: 44, justifyContent: 'center' },
  linkMuted: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  linkBold: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.fg1 },
});
