// Claims a partner's invite code once a student is signed in.
//
// The code waits on the phone (guestPartner.savePendingInvite) from wherever it
// was entered — the invite link, the onboarding code screen, the "Dancing solo
// or as a couple" step, the under-18 path while a parent approves, or Sign in
// from the invite. The first time the student app mounts with a session, the
// code is claimed once and DO-Invite-Linked opens over the app. A refused code
// shows the server's message (and guestPartner drops it).
//
// An invite link opened while already signed in is handled here too: the code
// is kept and claimed the same way.
//
// Everything is off while GUEST_LIVE is false.
import { useEffect, useRef } from 'react';
import { Alert, Linking } from 'react-native';
import { supabase } from '../../services/supabase/client';
import {
  GUEST_LIVE, getPendingInvite, getInvitePreview, claimPendingInvite, getPartnerState,
  savePendingInvite, inviteCodeFromUrl,
} from '../../services/couple/guestPartner';

export default function useInviteClaim(navigation) {
  const running = useRef(false);

  useEffect(() => {
    if (!GUEST_LIVE) return undefined;
    let alive = true;

    async function claim() {
      if (running.current) return;
      running.current = true;
      try {
        const code = await getPendingInvite();
        if (!code) return;
        // The counts are only readable before the claim (the preview is keyed
        // on an unused code).
        const preview = await getInvitePreview(code).catch(() => null);
        const res = await claimPendingInvite();
        if (!res || !alive) return;
        const partner = await getPartnerState().catch(() => null);
        const { data: { session } } = await supabase.auth.getSession();
        navigation.navigate('InviteLinked', {
          partnerName: (partner?.kind === 'linked' && partner.name) || preview?.inviter_first_name || res.first_name || '',
          myName: session?.user?.user_metadata?.name || preview?.guest_first_name || '',
          couplePoints: preview?.couple_points || 0,
        });
      } catch (e) {
        if (alive) Alert.alert('Your invite code didn’t work', e?.message || 'Try again in a moment.');
      } finally {
        running.current = false;
      }
    }

    claim();
    const sub = Linking.addEventListener('url', ({ url }) => {
      const code = inviteCodeFromUrl(url);
      if (code) savePendingInvite(code).then(claim).catch(() => {});
    });
    return () => { alive = false; sub.remove(); };
  }, [navigation]);
}
