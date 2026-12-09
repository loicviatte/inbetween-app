// DEV ONLY — couple previews, group "links". See DevCouple.js.
// params.show:
//   'empty'  DP-Guest-Links-Empty   'sheet'  DP-Guest-Sheet   'add'    DP-Guest-Add
//   'guest'  DP-Guest-Links         'linked' DP-Couple-Links
//   'teaser' DP-Couple-Teaser       'invite' DP-Couple-Invite
// The surrounding screens are copies with mock data (no network).
import React from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Fonts } from '../theme';
import { Dome, DomeText } from '../theme/dome';
import { DomeBackground, DomeCard, BackPill, SectionHead, Glass, useDomeTop } from '../components/dome';
import { ArrowUpRight, Caret } from '../components/dome/icons';
import PartnerSection, { NoPartnerRow, GuestPartnerRow, LinkedPartnerRow } from '../components/couple/PartnerSection';
import { DancePartnerSheet, AddGuestSheet } from '../components/couple/GuestPartnerSheets';
import InviteGuestSheet from '../components/couple/InviteGuestSheet';
import CoupleTeaserCard from '../components/couple/CoupleTeaserCard';
import { AllFocusTabs, AllFocusHead, allFocusStyles as af } from '../screens/AllFocusPointsScreen';

const GUEST = { firstName: 'Theo', role: 'leader', inviteCode: 'THEO-4K7Q' };
const noop = () => {};

function Ghost({ label, d }) {
  return (
    <TouchableOpacity style={k.ghost} activeOpacity={0.7}>
      <Svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round"><Path d={d} /></Svg>
      <Text style={k.ghostTxt}>{label}</Text>
    </TouchableOpacity>
  );
}

function LinksPage({ show }) {
  const top = useDomeTop();
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: top, paddingBottom: 60 }}>
      <View style={k.topBar}><BackPill label="Back" onPress={noop} /></View>
      <Text style={k.h1}>Your links</Text>
      <SectionHead title="Coach" count={1} style={{ alignItems: 'baseline' }} />
      <DomeCard tone="cool" style={k.card} contentStyle={{ paddingVertical: 5 }}>
        <View style={k.row}>
          <View style={k.avatar}><Text style={k.ini}>MI</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={k.name}>Marius Iepure</Text>
            <Text style={k.sub}>Linked since 12 Nov · Bellini</Text>
          </View>
          <View style={k.mark}><ArrowUpRight size={12} /></View>
        </View>
      </DomeCard>
      <PartnerSection count={show === 'guest' || show === 'linked' ? 1 : 0}>
        {show === 'guest' ? <GuestPartnerRow {...GUEST} onInvite={noop} />
          : show === 'linked' ? <LinkedPartnerRow name="Theo Lang" since="2026-12-02T10:00:00Z" styles="Latin" onPress={noop} />
            : <NoPartnerRow onPress={noop} />}
      </PartnerSection>
      <View style={k.btns}>
        <Ghost label="Add another coach" d="M12 5v14M5 12h14" />
        <Ghost label="Share your invite link" d="M12 15V4M8 8l4-4 4 4M5 13v5.5a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5V13" />
      </View>
    </ScrollView>
  );
}

function TeaserPage() {
  const top = useDomeTop();
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: top, paddingBottom: 124 }}>
      <View style={af.top}>
        <BackPill label="Train" onPress={noop} />
        <Glass style={af.style}><Text style={af.styleT}>Latin</Text><Caret /></Glass>
      </View>
      <View style={af.hero}>
        <View>
          <Text style={af.heroN}>0</Text>
          <Text style={af.heroL}>left to train</Text>
        </View>
        <View style={af.tally}>
          <View style={af.tallyRow}><Text style={af.tallyN}>0</Text><Text style={af.tallyL}>active</Text></View>
        </View>
      </View>
      <View style={af.tabsRow}>
        <AllFocusTabs options={[{ key: 'solo', label: 'Solo' }, { key: 'couple', label: 'Couple' }, { key: 'group', label: 'Group' }]} value="couple" onChange={noop} />
      </View>
      <AllFocusHead title="Active" count={0} />
      <CoupleTeaserCard count={2} firstName="Theo" onInvite={noop} />
    </ScrollView>
  );
}

export default function DevCoupleLinks({ route }) {
  const show = route?.params?.show || 'empty';
  const teaser = show === 'teaser' || show === 'invite';
  return (
    <View style={{ flex: 1, backgroundColor: Dome.bg }}>
      <DomeBackground />
      {teaser ? <TeaserPage /> : <LinksPage show={show} />}
      {show === 'sheet' && <DancePartnerSheet
        visible
        onClose={noop}
        code=""
        onCodeChange={noop}
        onRequest={noop}
        myCode="19DQX6"
        showGuest
        onAddGuest={noop}
      />}
      {show === 'add' && <AddGuestSheet visible onClose={noop} onAdd={noop} initialName="Theo" />}
      {show === 'invite' && <InviteGuestSheet visible onClose={noop} {...GUEST} />}
    </View>
  );
}

const k = StyleSheet.create({
  topBar: { height: 44, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center' },
  h1: { ...DomeText.h1, paddingTop: 26, paddingHorizontal: 22 },
  card: { marginHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 13, paddingLeft: 20, paddingRight: 16, minHeight: 67 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: Dome.avatar, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  ini: { fontFamily: Fonts.medium, fontSize: 13, color: '#fff' },
  name: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: '#fff' },
  sub: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },
  mark: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
  btns: { gap: 10, paddingTop: 26, paddingHorizontal: 16 },
  ghost: { height: 56, borderRadius: 28, backgroundColor: Dome.ghostFill, borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  ghostTxt: { fontFamily: Fonts.medium, fontSize: 16, color: '#fff' },
});
