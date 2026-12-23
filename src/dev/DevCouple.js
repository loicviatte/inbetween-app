// DEV ONLY — previews of the couple / guest-partner pieces (boards DP-*, DC-Couple-*)
// for review screenshots on a logged-out simulator. params: { group, show }.
//   group 'links'   → ./DevCoupleLinks    (partner section, guest sheets, invite, teaser)
//   group 'session' → ./DevCoupleSession  (focus session with partner, "?" sheet, done)
//   group 'home'    → ./DevCoupleHome     (Home couple card, couple lesson detail)
//   group 'coach'   → ./DevCoupleCoach    (coach "Who is each one for?")
import React from 'react';
import { View, Text } from 'react-native';

const GROUPS = {
  links: () => require('./DevCoupleLinks').default,
  session: () => require('./DevCoupleSession').default,
  home: () => require('./DevCoupleHome').default,
  coach: () => require('./DevCoupleCoach').default,
  pending: () => require('./DevPending').default,
  sync: () => require('./DevCoachSync').default,
  invite: () => require('./DevInvite').default,
  motion: () => require('./DevBonusMotion').default,
  more: () => require('./DevMoreFocus').default,
  morecoach: () => require('./DevMoreFocusCoach').default,
  comp: () => require('./DevCompetitions').default,
};

export default function DevCouple(props) {
  const group = props.route?.params?.group;
  let C = null;
  try { C = GROUPS[group]?.(); } catch { C = null; }
  if (!C) return <View style={{ flex: 1, backgroundColor: '#05070b', justifyContent: 'center' }}><Text style={{ color: '#fff', textAlign: 'center' }}>No preview for {String(group)}</Text></View>;
  return <C {...props} />;
}
