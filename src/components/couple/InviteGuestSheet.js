// "Invite Theo" (DP-Couple-Invite): the guest partner's invite code, to share
// or copy. When the guest signs up with it (guestPartner.claimGuestInvite) the
// couple's focus points open to both of them.
import React, { useState } from 'react';
import { Text, TouchableOpacity, Share, StyleSheet } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import Svg, { Path } from 'react-native-svg';
import { Fonts } from '../../theme';
import { Dome, DomeType } from '../../theme/dome';
import { GoldButton } from '../dome';
import CoupleSheet, { cs } from './CoupleSheet';
import { inviteLink } from '../../services/couple/guestPartner';

function ShareIcon({ size = 18, color = Dome.onGold }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M12 15V4M8 7.5 12 3.5l4 4M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
    </Svg>
  );
}

export default function InviteGuestSheet({ visible, onClose, firstName, inviteCode }) {
  const [copied, setCopied] = useState(false);
  const name = firstName || 'your partner';
  const code = inviteCode || '';

  async function share() {
    if (!code) return;
    try {
      await Share.share({
        // The website's /invite page: the app opens on the invite if it is
        // installed, the store otherwise. The code too, for typing it in.
        message: `Join me on InBetween: we'll both see our couple focus points.\n\n${inviteLink(code)}\n\nOr sign up in the app and enter my code: ${code}`,
      });
    } catch { /* dismissed */ }
  }
  async function copy() {
    if (!code) return;
    try {
      await Clipboard.setStringAsync(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* ignore */ }
  }

  return (
    <CoupleSheet visible={visible} onClose={onClose} title={`Invite ${firstName || 'your partner'}`}>
      <Text style={is.body}>
        When {name} joins with this code, you both see your couple focus points. {firstName || 'Your partner'} also finds their own, and the lessons you already had together.
      </Text>
      <Text
        style={is.code}
        numberOfLines={1}
        adjustsFontSizeToFit
        selectable
        accessibilityLabel={`Invite code ${code.replace(/-/g, '').split('').join(' ')}`}
      >
        {code || '——'}
      </Text>
      <Text style={is.note}>Your own focus points stay private.</Text>
      <GoldButton
        label="Share the link"
        icon={<ShareIcon />}
        onPress={share}
        disabled={!code}
        height={58}
        full
        style={[is.share, cs.goldShadow]}
        textStyle={is.shareTxt}
      />
      <TouchableOpacity style={[cs.ghost, is.copy]} onPress={copy} disabled={!code} activeOpacity={0.7} accessibilityRole="button">
        <Text style={cs.ghostTxt}>{copied ? 'Copied' : 'Copy the code'}</Text>
      </TouchableOpacity>
    </CoupleSheet>
  );
}

const is = StyleSheet.create({
  body: { marginTop: 8, marginHorizontal: 14, textAlign: 'center', fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.link },
  code: { marginTop: 22, fontFamily: DomeType.numeric, fontSize: 30, lineHeight: 38, letterSpacing: 3, color: Dome.fg1, textAlign: 'center' },
  note: { marginTop: 6, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, textAlign: 'center' },
  share: { marginTop: 22 },
  shareTxt: { fontSize: 18 },
  copy: { marginTop: 10, height: 52, borderRadius: 26 },
});
