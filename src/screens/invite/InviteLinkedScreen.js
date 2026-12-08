// DO-Invite-Linked — after a waiting invite code is claimed at sign-in: the
// two dancers joined by a gold line on the couple (violet) ground, the couple
// focus points that came with the claim, and "See them" → All focus points,
// Couple tab. Opened by useInviteClaim (StudentAppNavigator) as a full-screen
// modal; params { partnerName, myName, couplePoints }.
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Fonts } from '../../theme';
import { Dome, DomeType } from '../../theme/dome';
import { CoupleTone, DomeBackground, GoldButton, useDomeTop } from '../../components/dome';
import { PairAvatars } from '../../components/onboarding/invite/InviteLanding';
import { initialsOf } from '../../components/onboarding/invite/inviteCheck';

export default function InviteLinkedScreen({ navigation, route }) {
  const top = useDomeTop();
  const insets = useSafeAreaInsets();
  const { partnerName, myName, couplePoints = 0 } = route?.params || {};
  const first = String(partnerName || '').trim().split(/\s+/)[0] || 'your partner';
  const n = Number(couplePoints) || 0;

  function seeThem() {
    if (n > 0) navigation.replace('AllFocusPoints', { tab: 'couple' });
    else navigation.goBack();
  }

  return (
    <CoupleTone>
      <View style={st.page}>
        <DomeBackground />
        <View style={[st.frame, { paddingTop: top, paddingBottom: Math.max(44, insets.bottom + 10) }]}>
          <View style={st.body}>
            <PairAvatars left={initialsOf(partnerName)} right={initialsOf(myName)} linked />
            <Text style={st.h1} accessibilityRole="header">You and {first} are linked</Text>
            {n > 0 ? (
              <>
                <View style={st.count} accessible accessibilityLabel={`${n} couple focus point${n === 1 ? '' : 's'} unlocked`}>
                  <Text style={st.countN} allowFontScaling={false}>{n}</Text>
                  <Text style={st.countL}>couple focus point{n === 1 ? '' : 's'} unlocked</Text>
                </View>
                <Text style={st.para}>{first} sees them now too.</Text>
              </>
            ) : (
              <Text style={st.para}>Your couple focus points land here for both of you after your next lesson together.</Text>
            )}
          </View>
          <View style={st.foot}>
            <GoldButton label={n > 0 ? 'See them' : 'Continue'} onPress={seeThem} height={58} full textStyle={st.goldT} />
          </View>
        </View>
      </View>
    </CoupleTone>
  );
}

const st = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#06060c' },
  frame: { flex: 1 },
  body: { flex: 1, minHeight: 0, justifyContent: 'center' },
  h1: {
    marginTop: 30, marginHorizontal: 26, textAlign: 'center',
    fontFamily: Fonts.medium, fontSize: 32, lineHeight: 38, letterSpacing: -0.4, color: Dome.fg1,
  },
  count: { marginTop: 34, alignItems: 'center' },
  // Michroma sits ~15pt high in an 84pt iOS line: the glyph is moved, not the box
  countN: { fontFamily: DomeType.numeric, fontSize: 84, lineHeight: 84, letterSpacing: -4, color: Dome.fg1, includeFontPadding: false, transform: [{ translateY: 15 }] },
  countL: { marginTop: 6, fontFamily: Fonts.regular, fontSize: 15, letterSpacing: 0.3, color: Dome.fg2 },
  para: {
    marginTop: 26, marginHorizontal: 40, textAlign: 'center',
    fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2,
  },
  foot: { paddingHorizontal: Dome.side, paddingBottom: 44 },
  goldT: { fontSize: 18 },
});
