// DO-Invite-Linked — a partner's invite code, for someone already signed in.
// Opened by useInviteClaim (StudentAppNavigator) or Links (a guest code typed
// in the partner sheet) as a full-screen modal, in one of three ways:
//   · { code }                 — an invite link opened in the app: the invite
//     landing (who invited you, what was kept) and "Join". Nothing is claimed
//     before "Join".
//   · { code, autoJoin: true } — a code the dancer already accepted while
//     signing up (the invite sign-up, the partner step, Sign in from the
//     landing): claimed straight away.
//   · { partnerName, myName, couplePoints } — already linked (dev previews).
// Once claimed: the two dancers joined by a gold line on the couple (violet)
// ground, the couple focus points that came with the claim, and "See them" →
// All focus points, Couple tab. An invite whose couple ended, or a used code,
// says so plainly ("This invite is no longer valid").
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Fonts } from '../../theme';
import { Dome, DomeType } from '../../theme/dome';
import { CoupleTone, DomeBackground, GoldButton, useDomeTop } from '../../components/dome';
import InviteLanding, { PairAvatars } from '../../components/onboarding/invite/InviteLanding';
import { initialsOf } from '../../components/onboarding/invite/inviteCheck';
import { supabase } from '../../services/supabase/client';
import {
  getInvitePreview, claimGuestInvite, clearPendingInvite, getPartnerState, isParentSession,
  normalizeInviteCode, INVITE_GONE,
} from '../../services/couple/guestPartner';

const firstOf = (name) => String(name || '').trim().split(/\s+/)[0] || '';

export default function InviteLinkedScreen({ navigation, route }) {
  const top = useDomeTop();
  const insets = useSafeAreaInsets();
  const params = route?.params || {};
  const code = params.code ? normalizeInviteCode(params.code) : '';
  // DEV ONLY — design review: { code, devPreview } shows the landing with that
  // preview (null → "no longer valid") and "Join" never reaches the server.
  const dev = __DEV__ && params.devPreview !== undefined;
  // 'loading' | 'confirm' | 'joining' | 'linked' | 'gone' | 'parent' | 'error'
  const [phase, setPhase] = useState(code ? 'loading' : 'linked');
  const [preview, setPreview] = useState(null);
  const [linked, setLinked] = useState({
    partnerName: params.partnerName || '', myName: params.myName || '', couplePoints: Number(params.couplePoints) || 0,
  });
  const [message, setMessage] = useState('');
  const [joinError, setJoinError] = useState('');
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  async function join(pv) {
    setJoinError('');
    setPhase('joining');
    if (dev) {
      setTimeout(() => {
        if (!alive.current) return;
        setLinked({ partnerName: pv?.inviter_first_name || '', myName: pv?.guest_first_name || '', couplePoints: pv?.couple_points || 0 });
        setPhase('linked');
      }, 600);
      return;
    }
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (isParentSession(session)) { await clearPendingInvite().catch(() => {}); if (alive.current) setPhase('parent'); return; }
      await claimGuestInvite(code);
      await clearPendingInvite().catch(() => {});
      const me = session?.user?.id;
      const partner = await getPartnerState().catch(() => null);
      // The partner's name: the couple as it now stands, else who the preview
      // said invited you — never the claimer's own name (the claim's first_name
      // is the guest's, i.e. yours).
      const partnerName = (partner?.kind === 'linked' && partner.partnerId !== me && partner.name) || pv?.inviter_first_name || '';
      if (!alive.current) return;
      setLinked({
        partnerName,
        myName: session?.user?.user_metadata?.name || pv?.guest_first_name || '',
        couplePoints: pv?.couple_points || 0,
      });
      setPhase('linked');
    } catch (e) {
      if (!alive.current) return;
      if (e?.code === 'INVITE_GONE' || e?.code === 'P0002') {
        await clearPendingInvite().catch(() => {});
        setMessage(e?.code === 'INVITE_GONE' ? INVITE_GONE : (e?.message || INVITE_GONE));
        setPhase('gone');
        return;
      }
      // A refused code (used, your own, already paired) is not kept for later.
      if (e?.code === 'P0001') await clearPendingInvite().catch(() => {});
      if (params.autoJoin) { setMessage(e?.message || 'Try again in a moment.'); setPhase('error'); return; }
      setJoinError(e?.message || 'Your invite code didn’t work. Try again in a moment.');
      setPhase('confirm');
    }
  }

  useEffect(() => {
    if (!code) return;
    if (dev) {
      const pv = params.devPreview;
      if (!pv) { setMessage(INVITE_GONE); setPhase('gone'); return; }
      setPreview(pv);
      if (params.autoJoin) join(pv); else setPhase('confirm');
      return;
    }
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (isParentSession(session)) { await clearPendingInvite().catch(() => {}); if (alive.current) setPhase('parent'); return; }
      let pv = null;
      try {
        // The counts are only readable before the claim (the preview is keyed
        // on an unused code).
        pv = await getInvitePreview(code);
      } catch (e) {
        if (!alive.current) return;
        if (params.autoJoin) { join(null); return; }
        setMessage(e?.message || 'We couldn’t check this invite. Try again in a moment.');
        setPhase('error');
        return;
      }
      if (!alive.current) return;
      if (!pv) {
        await clearPendingInvite().catch(() => {});
        setMessage(INVITE_GONE);
        setPhase('gone');
        return;
      }
      setPreview(pv);
      if (params.autoJoin) join(pv);
      else setPhase('confirm');
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  const close = () => navigation.goBack();

  if (phase === 'confirm' || (phase === 'joining' && !params.autoJoin)) {
    return (
      <CoupleTone>
        <View style={st.page}>
          <DomeBackground />
          <InviteLanding
            preview={preview}
            code={code}
            top={top}
            bottom={Math.max(44, insets.bottom + 10)}
            onJoin={() => join(preview)}
            onNotNow={close}
            joining={phase === 'joining'}
            joinError={joinError}
          />
        </View>
      </CoupleTone>
    );
  }

  if (phase !== 'linked') {
    const busy = phase === 'loading' || phase === 'joining';
    const title = phase === 'gone' ? 'This invite is no longer valid'
      : phase === 'parent' ? 'This invite is for a dancer'
        : phase === 'error' ? 'Your invite code didn’t work' : '';
    const para = phase === 'gone' ? 'Its couple ended, or the code was already used. Ask your partner to share a new one from InBetween.'
      : phase === 'parent' ? 'A parent’s account can’t join a couple. Your child joins with the code on their own account.'
        : message;
    return (
      <CoupleTone>
        <View style={st.page}>
          <DomeBackground />
          <View style={[st.frame, { paddingTop: top, paddingBottom: Math.max(44, insets.bottom + 10) }]}>
            <View style={st.body}>
              {busy ? <ActivityIndicator color={Dome.fg2} /> : (
                <>
                  <Text style={st.h1} accessibilityRole="header">{title}</Text>
                  {para ? <Text style={st.para}>{para}</Text> : null}
                </>
              )}
            </View>
            {!busy && (
              <View style={st.foot}>
                <GoldButton label="Close" onPress={close} height={58} full textStyle={st.goldT} />
              </View>
            )}
          </View>
        </View>
      </CoupleTone>
    );
  }

  const { partnerName, myName } = linked;
  const first = firstOf(partnerName) || 'your partner';
  const n = linked.couplePoints;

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
                <Text style={st.para}>{first === 'your partner' ? 'Your partner' : first} sees them now too.</Text>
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
