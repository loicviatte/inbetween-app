// DO-Invite-Landing — "Opening the invite link": the two dancers, who invited
// you, what the coach already kept for you, the code; then create the account,
// the under-18 way, or sign in. DO-Invite-Minor is its sheet: a parent approves
// first, and the invite waits on this phone meanwhile.
//
// A count row whose number is 0 is left out (a "0 lessons together" reads as
// an error, not as an invitation); with all three at 0 the card goes and the
// line under the title says only who links you.
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Fonts } from '../../../theme';
import { Dome, DomeType } from '../../../theme/dome';
import { DomeCard, GoldButton, GlassIconButton } from '../../dome';
import { ChevronLeft } from '../../dome/icons';
import CoupleSheet, { cs } from '../../couple/CoupleSheet';
import { initialsOf } from './inviteCheck';

// The pair: the inviter solid, you (not on the app yet) dashed — or both solid
// and a gold line once linked (DO-Invite-Linked).
export function PairAvatars({ left, right, linked = false, style }) {
  return (
    <View style={[p.pair, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={p.av}><Text style={p.avT} allowFontScaling={false}>{left}</Text></View>
      {linked ? (
        <LinearGradient colors={['rgba(249,223,155,0.2)', Dome.goldSoft, 'rgba(249,223,155,0.2)']}
          start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={p.joinGold} />
      ) : (
          <LinearGradient colors={['rgba(255,255,255,0.5)', 'rgba(255,255,255,0.15)']}
            start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={p.join} />
      )}
      <View style={[p.av, !linked && p.avGuest]}><Text style={p.avT} allowFontScaling={false}>{right}</Text></View>
    </View>
  );
}

const plural = (n, one, many) => (n === 1 ? one : many);

// onJoin: the same landing for someone already signed in (an invite link
// opened in the app, or a guest code typed in Links): "Join" + "Not now"
// instead of the account actions. Nothing is claimed before "Join".
export default function InviteLanding({
  preview, code, top, bottom,
  onCreate, onMinor, onSignIn, onBack,
  onJoin, onNotNow, joining = false, joinError = '',
  sheetOpen, onCloseSheet, onParentCode, onParentLink,
}) {
  const inviter = preview?.inviter_first_name || 'Your partner';
  const coach = preview?.coach_first_name;
  const rows = [
    { n: preview?.lessons_together || 0, t: plural(preview?.lessons_together, 'lesson together', 'lessons together') },
    { n: preview?.couple_points || 0, t: plural(preview?.couple_points, 'couple focus point', 'couple focus points') },
    { n: preview?.own_points || 0, t: plural(preview?.own_points, 'focus point of your own', 'focus points of your own') },
  ].filter((r) => r.n > 0);
  const sub = rows.length
    ? `You dance together. Here is what ${coach || 'your coach'} already kept for you.`
    : `You dance together. Your account links you to ${inviter}.`;

  return (
    <View style={[p.page, { paddingTop: top, paddingBottom: bottom }]}>
      <View style={p.body}>
        <PairAvatars left={initialsOf(preview?.inviter_first_name)} right={initialsOf(preview?.guest_first_name)} style={p.pairAt} />
        <Text style={p.h1} accessibilityRole="header">{inviter} invited you</Text>
        <Text style={p.sub}>{sub}</Text>
        {rows.length ? (
          <DomeCard radius={28} style={p.card} contentStyle={p.cardIn}>
            {rows.map((r, i) => (
              <React.Fragment key={r.t}>
                {i > 0 && <View style={p.sep} />}
                <View style={p.row} accessible accessibilityLabel={`${r.n} ${r.t}`}>
                  <Text style={p.rowN} allowFontScaling={false}>{r.n}</Text>
                  <Text style={p.rowT}>{r.t}</Text>
                </View>
              </React.Fragment>
            ))}
          </DomeCard>
        ) : null}
        <View style={p.code} accessible accessibilityLabel={`Invite code ${code}`}>
          <Text style={p.codeL}>Invite code</Text>
          <Text style={p.codeV} allowFontScaling={false}>{code}</Text>
        </View>
      </View>

      {/* the board hides the actions while the sheet is up */}
      {onJoin ? (
        <View style={p.foot}>
          {joinError ? <Text style={p.joinErr} accessibilityLiveRegion="polite">{joinError}</Text> : null}
          <GoldButton label={joining ? 'Joining…' : 'Join'} onPress={() => !joining && onJoin()} disabled={joining}
            height={58} full textStyle={p.goldT} />
          <TouchableOpacity style={[cs.ghost, p.ghost]} onPress={onNotNow} disabled={joining} activeOpacity={0.7} accessibilityRole="button">
            <Text style={cs.ghostTxt}>Not now</Text>
          </TouchableOpacity>
        </View>
      ) : (
      <View style={[p.foot, sheetOpen && { opacity: 0 }]} pointerEvents={sheetOpen ? 'none' : 'auto'}>
        <GoldButton label="Create my account" onPress={onCreate} height={58} full textStyle={p.goldT} />
        <TouchableOpacity style={[cs.ghost, p.ghost]} onPress={onMinor} activeOpacity={0.7} accessibilityRole="button">
          <Text style={cs.ghostTxt}>I’m under 18</Text>
        </TouchableOpacity>
        <View style={p.signRow}>
          <Text style={p.signQ}>Already have an account?</Text>
          <TouchableOpacity onPress={onSignIn} style={p.signBtn} accessibilityRole="button" hitSlop={{ top: 0, bottom: 0, left: 6, right: 10 }}>
            <Text style={p.signL}>Sign in</Text>
          </TouchableOpacity>
        </View>
      </View>
      )}

      {/* only when the code was typed in the app: the link itself opens here */}
      {onBack ? (
        <View style={[p.back, { top }]}>
          <GlassIconButton iconNode={<ChevronLeft size={18} color={Dome.fg1} />} onPress={onBack} label="Back" />
        </View>
      ) : null}

      <CoupleSheet visible={!!sheetOpen} onClose={onCloseSheet} title="A parent approves first">
        <Text style={p.sheetP}>Your parent opens InBetween and gives you a code. {inviter}’s invite waits for you.</Text>
        <GoldButton label="I have a code from my parent" onPress={onParentCode} height={58} full
          style={p.sheetGold} textStyle={p.goldT} />
        <TouchableOpacity style={[cs.ghost, p.sheetGhost]} onPress={onParentLink} activeOpacity={0.7} accessibilityRole="button">
          <Text style={cs.ghostTxt}>Send the link to my parent</Text>
        </TouchableOpacity>
      </CoupleSheet>
    </View>
  );
}

const p = StyleSheet.create({
  page: { flex: 1 },
  body: { flex: 1, minHeight: 0 },
  pairAt: { marginTop: 54 },
  pair: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  av: {
    width: 64, height: 64, borderRadius: 32, backgroundColor: Dome.avatar,
    borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center',
  },
  avGuest: { borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.5)' },
  avT: { fontFamily: Fonts.medium, fontSize: 21, color: Dome.fg1 },
  join: { width: 34, height: 1 },
  joinGold: { width: 34, height: 2 },
  h1: {
    marginTop: 30, marginHorizontal: 26, textAlign: 'center',
    fontFamily: Fonts.medium, fontSize: 32, lineHeight: 38, letterSpacing: -0.4, color: Dome.fg1,
  },
  sub: {
    marginTop: 10, marginHorizontal: 34, textAlign: 'center',
    fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: Dome.fg2,
  },
  card: { marginTop: 28, marginHorizontal: Dome.side },
  cardIn: { paddingVertical: 5 },
  row: { flexDirection: 'row', alignItems: 'baseline', gap: 14, paddingVertical: 13, paddingHorizontal: 20 },
  rowN: { width: 30, fontFamily: DomeType.numeric, fontSize: 20, color: Dome.fg1 },
  rowT: { flex: 1, fontFamily: Fonts.regular, fontSize: 16, lineHeight: 21, color: Dome.link },
  sep: { height: 1, marginLeft: 64, backgroundColor: Dome.hairline },
  code: { marginTop: 18, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 10 },
  codeL: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  codeV: { fontFamily: DomeType.numeric, fontSize: 13, letterSpacing: 1.5, color: Dome.fg1 },

  foot: { paddingHorizontal: Dome.side, gap: 6 },
  goldT: { fontSize: 18 },
  ghost: { height: 52, borderRadius: 26, marginTop: 4 },
  joinErr: { marginBottom: 8, textAlign: 'center', fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.danger },
  signRow: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  signQ: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  signBtn: { height: 44, justifyContent: 'center' },
  signL: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.fg1 },
  back: { position: 'absolute', left: 16, height: 44, justifyContent: 'center' },

  sheetP: {
    marginTop: 8, marginHorizontal: 18, textAlign: 'center',
    fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.link,
  },
  sheetGold: { marginTop: 24 },
  sheetGhost: { height: 52, borderRadius: 26, marginTop: 10 },
});
