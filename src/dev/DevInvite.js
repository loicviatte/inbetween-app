// DEV ONLY — couple previews, group "invite": signing up with a partner's
// invite code (boards DO-Invite-*). See DevCouple.js. params.show:
//   'landing'    DO-Invite-Landing          'minor'  DO-Invite-Minor (the sheet)
//   'register'   DO-Invite-Register         'linked' DO-Invite-Linked
//   'code'       "I have a code" entry (no board)
//   'solocouple' "Dancing solo or as a couple" step (no board)
//   'welcome'    the welcome with its "I have a code" link
// The onboarding ones are the real OnboardingScreen opened on that step (its
// devStep hook) with sample answers; nothing reaches a server (inviteCheck's
// dev preview answers THEO-… codes).
import React, { useMemo } from 'react';
import OnboardingScreen from '../screens/OnboardingScreen';
import InviteLinkedScreen from '../screens/invite/InviteLinkedScreen';
import { DEV_INVITE_PREVIEW } from '../components/onboarding/invite/inviteCheck';

const STEP = {
  landing: 'inviteLanding', minor: 'inviteLanding', register: 'inviteRegister',
  code: 'inviteCode', solocouple: 'partner', welcome: 'welcome',
};
const CODE = 'THEO-4K7Q2X';

export default function DevInvite({ navigation, route }) {
  const show = route?.params?.show || 'landing';
  const params = useMemo(() => {
    if (show === 'linked') return { partnerName: 'Alexandra Lukey', myName: 'Theo Lang', couplePoints: 2 };
    const invite = ['landing', 'minor', 'register'].includes(show);
    return {
      devInvite: true,
      devStep: STEP[show] || 'inviteLanding',
      devA: {
        ...(invite ? {
          guestCode: CODE, invitePreview: DEV_INVITE_PREVIEW, inviteFrom: 'link', fromInvite: true,
          inviteSheet: show === 'minor',
        } : {}),
        ...(show === 'code' ? { guestCode: 'THEO-4K7Q2X' } : {}),
        ...(show === 'register' ? {
          name: 'Theo Lang', email: 'theo.lang@mail.com', password: 'dancing-2026', acctChecks: [true, true, true],
        } : {}),
        ...(show === 'solocouple' ? { partnerMode: 'couple', partnerCode: CODE } : {}),
      },
    };
  }, [show]);
  if (show === 'linked') return <InviteLinkedScreen navigation={navigation} route={{ params }} />;
  return <OnboardingScreen key={show} navigation={navigation} route={{ params }} />;
}
