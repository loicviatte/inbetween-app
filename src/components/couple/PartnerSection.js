// The "Partner" section of the dancer's Links view:
//   · NoPartnerRow     (DP-Guest-Links-Empty) — "No partner yet · Add your dance partner"
//   · GuestPartnerRow  (DP-Guest-Links)       — a guest: "Theo guest · Leader · not on InBetween yet · Invite"
//   · LinkedPartnerRow (DP-Couple-Links)      — "Theo Lang · Linked since 2 Dec · Latin · shares your couple focus points"
// PartnerSection draws the head ("Partner", count) and the card holding a row.
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { Fonts } from '../../theme';
import { Dome } from '../../theme/dome';
import { DomeCard, SectionHead } from '../dome';
import { ArrowUpRight } from '../dome/icons';

const initialsOf = (name) => (name || '').split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '·';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "2 Dec"
export function sinceLabel(when) {
  const d = when ? new Date(when) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
const ROLE = { leader: 'Leader', follower: 'Follower' };

function PartnerGlyph() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={Dome.fg1} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Circle cx="9" cy="8" r="3.2" />
      <Path d="M3 19.5c.6-3.2 3-5 6-5s5.4 1.8 6 5M16 5.2a3.2 3.2 0 0 1 0 5.6M18.5 14.8c1.5.8 2.3 2.3 2.6 4.7" />
    </Svg>
  );
}

function Plus() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={Dome.fg1} strokeWidth={2} strokeLinecap="round">
      <Path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

// The 40pt disc on the left of a row; `dashed` for a guest (no account yet).
function Avatar({ children, dashed }) {
  return <View style={[ps.avatar, dashed && ps.avatarDashed]}>{children}</View>;
}

// The 30pt faint disc on the right.
function Mark({ children }) {
  return <View style={ps.mark} pointerEvents="none">{children}</View>;
}

function Row({ onPress, label, children }) {
  return (
    <TouchableOpacity style={ps.row} onPress={onPress} activeOpacity={0.75} accessibilityRole="button" accessibilityLabel={label}>
      {children}
    </TouchableOpacity>
  );
}

export function NoPartnerRow({ onPress }) {
  return (
    <Row onPress={onPress} label="No partner yet. Add your dance partner">
      <Avatar><PartnerGlyph /></Avatar>
      <View style={ps.text}>
        <Text style={ps.name} numberOfLines={1}>No partner yet</Text>
        <Text style={ps.sub} numberOfLines={2}>Add your dance partner</Text>
      </View>
      <Mark><Plus /></Mark>
    </Row>
  );
}

export function GuestPartnerRow({ firstName, role, onInvite, onPress }) {
  const name = firstName || 'Your partner';
  const sub = [ROLE[role], 'not on InBetween yet'].filter(Boolean).join(' · ');
  return (
    <Row onPress={onPress || onInvite} label={`${name}, guest. ${sub}`}>
      <Avatar dashed><Text style={ps.initials}>{(name[0] || '·').toUpperCase()}</Text></Avatar>
      <View style={ps.text}>
        <Text style={ps.name} numberOfLines={1}>
          {name}<Text style={ps.guest}>{'   '}guest</Text>
        </Text>
        <Text style={ps.sub} numberOfLines={2}>{sub}</Text>
      </View>
      <TouchableOpacity
        style={ps.invite}
        onPress={onInvite}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`Invite ${name}`}
        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
      >
        <Text style={ps.inviteTxt}>Invite</Text>
      </TouchableOpacity>
    </Row>
  );
}

// `styles`: e.g. 'Latin' or 'Latin & Ballroom'.
export function LinkedPartnerRow({ name, since, styles, onPress }) {
  const sub = [since ? `Linked since ${sinceLabel(since)}` : 'Linked', styles, 'shares your couple focus points']
    .filter(Boolean).join(' · ');
  return (
    <Row onPress={onPress} label={`${name || 'Partner'}. ${sub}`}>
      <Avatar><Text style={ps.initials}>{initialsOf(name || 'Partner')}</Text></Avatar>
      <View style={ps.text}>
        <Text style={ps.name} numberOfLines={2}>{name || 'Partner'}</Text>
        <Text style={ps.sub} numberOfLines={3}>{sub}</Text>
      </View>
      <Mark><ArrowUpRight size={12} /></Mark>
    </Row>
  );
}

export default function PartnerSection({ count = 0, children, style }) {
  return (
    <View style={style}>
      <SectionHead title="Partner" count={count} style={ps.head} />
      <DomeCard tone="cool" style={ps.card} contentStyle={ps.cardIn}>
        {children}
      </DomeCard>
    </View>
  );
}

const ps = StyleSheet.create({
  head: { alignItems: 'baseline' },
  card: { marginHorizontal: Dome.side },
  cardIn: { paddingVertical: 5 }, // 4 + the design's in-box 1px border
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 13, paddingLeft: 20, paddingRight: 16, minHeight: 67 },
  avatar: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: Dome.avatar,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center',
  },
  avatarDashed: { borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.45)' },
  initials: { fontFamily: Fonts.medium, fontSize: 14, color: Dome.fg1 },
  text: { flex: 1, minWidth: 0 },
  name: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  guest: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  sub: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },
  mark: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
  invite: {
    height: 36, borderRadius: 18, paddingHorizontal: 16, justifyContent: 'center',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)', backgroundColor: Dome.ghostFill,
  },
  inviteTxt: { fontFamily: Fonts.medium, fontSize: 14.5, color: Dome.fg1 },
});
