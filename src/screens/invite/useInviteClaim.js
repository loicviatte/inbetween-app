// A partner's invite code, once a student is signed in.
//
// Two ways in, never a silent claim:
//   · A code the dancer already accepted while signing up waits on the phone
//     (guestPartner.savePendingInvite: the invite sign-up, the "Dancing solo
//     or as a couple" step, the under-18 path while a parent approves, Sign in
//     from the invite landing). The first time the student app mounts with a
//     session, DO-Invite-Linked opens over the app and claims it there
//     ({ code, autoJoin }).
//   · An invite link opened while already signed in — warm (the 'url' event)
//     or cold (Linking.getInitialURL) — opens the invite landing with "Join"
//     ({ code }): nothing is claimed before the dancer taps it.
// A partner's own app code given at the partner step (6 characters) sends the
// partner request here, once signed in.
//
// A parent's account never claims (the claim would act on the parent).
// Everything is off while GUEST_LIVE is false.
import { useEffect } from 'react';
import { Alert, Linking } from 'react-native';
import { supabase } from '../../services/supabase/client';
import { requestPartnerByCode } from '../../storage/coupleStorage';
import {
  GUEST_LIVE, getPendingInvite, clearPendingInvite, inviteCodeFromUrl, isParentSession,
  getPendingPartnerCode, clearPendingPartnerCode,
} from '../../services/couple/guestPartner';

// Per app run: getInitialURL keeps returning the launch link, and MainTabs
// remounts (sign-out → sign-in), so the launch link is read once — and a code
// already handled through the pending path is not opened a second time.
let initialUrlRead = false;
const handled = new Set();

export default function useInviteClaim(navigation) {
  useEffect(() => {
    if (!GUEST_LIVE) return undefined;
    let alive = true;

    async function isParent() {
      const { data: { session } } = await supabase.auth.getSession();
      return isParentSession(session);
    }

    async function runPending() {
      const code = await getPendingInvite();
      if (code && alive) {
        handled.add(code);
        if (await isParent()) {
          await clearPendingInvite().catch(() => {});
          Alert.alert('This invite is for a dancer', 'A parent’s account can’t join a couple. Your child joins with the code on their own account.');
        } else {
          navigation.navigate('InviteLinked', { code, autoJoin: true });
        }
      }
      const appCode = await getPendingPartnerCode();
      if (appCode && alive) {
        await clearPendingPartnerCode().catch(() => {});
        if (await isParent()) return;
        try {
          await requestPartnerByCode(appCode);
          Alert.alert('Partner request sent', 'Your partner confirms it in InBetween, then you train as a couple.');
        } catch (e) {
          Alert.alert('Your partner’s code didn’t work', `${e?.message || 'Try again in a moment.'} You can add your partner from Stats ▸ Links.`);
        }
      }
    }

    function openLink(url, launch) {
      const code = inviteCodeFromUrl(url);
      if (!code || !alive) return;
      if (launch && handled.has(code)) return;
      handled.add(code);
      navigation.navigate('InviteLinked', { code });
    }

    (async () => {
      try { await runPending(); } catch { /* the landing reports its own errors */ }
      if (initialUrlRead || !alive) return;
      initialUrlRead = true;
      const url = await Linking.getInitialURL().catch(() => null);
      openLink(url, true);
    })();
    const sub = Linking.addEventListener('url', ({ url }) => openLink(url, false));
    return () => { alive = false; sub.remove(); };
  }, [navigation]);
}
