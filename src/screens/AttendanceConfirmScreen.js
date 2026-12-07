import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, Alert } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Fonts } from '../theme';
import { Dome, DomeText } from '../theme/dome';
import { DomeScreen, GoldButton, GhostButton } from '../components/dome';
import { respondToAttendance } from '../storage/storage';
import { locallyRespondedAttendance } from '../storage/attendanceState';

// The group glyph of DX-Attendance.
function GroupIcon({ size = 19, color = Dome.fg1 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Circle cx="9" cy="8.5" r="3.2" />
      <Path d="M3 19c.6-3.1 3-4.9 6-4.9s5.4 1.8 6 4.9M16 5.6a3.1 3.1 0 0 1 0 5.8M18 14.6c1.6.8 2.7 2.3 3 4.4" />
    </Svg>
  );
}

export default function AttendanceConfirmScreen({ navigation, route }) {
  const { classInputId, coachName, classDate } = route.params ?? {};
  const [responding, setResponding] = useState(false);
  const [done, setDone] = useState(false);
  const [answer, setAnswer] = useState(null);
  // The actions sit 44pt above the screen's foot (DX-Attendance).
  const insets = useSafeAreaInsets();
  const footPad = Math.max(44, insets.bottom + 10);

  async function respond(response) {
    setResponding(true);
    setAnswer(response);
    try {
      await respondToAttendance(classInputId, response);
      locallyRespondedAttendance.set(classInputId, response === 'yes');
      setDone(true);
      setTimeout(() => navigation.goBack(), 1200);
    } catch (e) {
      console.error('[AttendanceConfirm] error:', e);
      let msg = String(e?.message ?? e);
      try {
        if (e?.context) {
          const text = await e.context.clone().text();
          msg += `\n\n${e.context.status}: ${text}`;
        }
      } catch (_) {}
      Alert.alert('Error', msg);
      setResponding(false);
    }
  }

  return (
    <DomeScreen>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.iconWrap} accessible={false}>
          <GroupIcon />
        </View>
        <View style={s.copy}>
          {!!classDate && <Text style={DomeText.meta}>{classDate}</Text>}
          <Text style={[DomeText.h1, { letterSpacing: -0.4, marginTop: classDate ? 6 : 0 }]} accessibilityRole="header">
            Were you at {coachName ?? 'your coach'}’s group lesson?
          </Text>
          <Text style={s.sub}>Confirm to receive your focus points from this lesson.</Text>
        </View>
      </ScrollView>

      <View style={[s.actions, { paddingBottom: footPad }]}>
        {done ? (
          <View style={s.doneWrap} accessibilityLiveRegion="polite">
            <Ionicons name="checkmark-circle" size={20} color={Dome.success} />
            <Text style={s.doneText}>{answer === 'yes' ? 'Confirmed!' : 'Noted, no focus points for this lesson.'}</Text>
          </View>
        ) : (
          <>
            <GoldButton
              label="Yes, I was there"
              icon={responding && answer === 'yes' ? <ActivityIndicator color={Dome.onGold} /> : null}
              onPress={() => respond('yes')}
              disabled={responding}
              height={58}
              full
              textStyle={{ fontSize: 18 }}
            />
            <GhostButton
              label="No, I wasn’t"
              icon={responding && answer === 'no' ? <ActivityIndicator color={Dome.fg1} /> : null}
              onPress={() => respond('no')}
              disabled={responding}
              height={56}
              full
              style={{ marginTop: 16, borderColor: 'rgba(255,255,255,0.42)' }}
            />
          </>
        )}
      </View>
    </DomeScreen>
  );
}

const s = StyleSheet.create({
  content: {
    flexGrow: 1,
    paddingTop: 114,
    paddingBottom: 22,
  },
  iconWrap: {
    marginLeft: Dome.textSide,
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Dome.avatar,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: {
    paddingHorizontal: Dome.textSide,
    paddingTop: 26,
  },
  sub: {
    ...DomeText.body,
    color: Dome.fg2,
    marginTop: 10,
  },
  actions: {
    paddingHorizontal: Dome.side,
  },
  doneWrap: {
    minHeight: 58,
    borderRadius: 29,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 22,
    backgroundColor: 'rgba(127,183,126,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(127,183,126,0.35)',
  },
  doneText: {
    flexShrink: 1,
    fontFamily: Fonts.medium,
    fontSize: 16,
    color: Dome.fg1,
    textAlign: 'center',
  },
});
