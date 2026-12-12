// A competition the coach added for the dancer (CP-S-Confirm). It is not the
// official entry: the dancer checks it and confirms; the countdown and the
// preparation start only then. Wording: "Marius added …", never "entered".
// "Something is wrong, tell Marius" opens a screen not designed yet.
// Lot 1: demonstration data, nothing is saved.
import React from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { DomeScreen, CoupleTone, GoldButton } from '../../components/dome';
import {
  CpHeader, CpCard, CategoryRow, Divider, IconLine, TextAction, BottomBar, BAR_SPACE, Lead,
} from '../../components/competitions/parts';
import { PinIcon, CalendarIcon, PeopleIcon } from '../../components/competitions/icons';
import { demoCompetition, DEMO_PARTNER, DEMO_COACH } from '../../components/competitions/demo';
import { Dome } from '../../theme/dome';
import { Fonts } from '../../theme';

export default function ConfirmCompetitionScreen({ navigation, route }) {
  const comp = demoCompetition(route?.params?.id || 'uk-open');
  const coach = DEMO_COACH;
  const partner = DEMO_PARTNER.first;
  const goBack = () => navigation?.goBack?.();
  const the = /^the /i.test(comp.name) ? comp.name : `the ${comp.name}`;

  return (
    <CoupleTone on={comp.couple}>
      <DomeScreen>
        <ScrollView contentContainerStyle={{ paddingBottom: BAR_SPACE + 20 }} showsVerticalScrollIndicator={false}>
          <CpHeader title="Confirm" onBack={goBack} />
          <View style={k.avatarWrap}>
            <View style={k.avatar}><Text style={k.avatarTxt}>{coach.initials}</Text></View>
          </View>
          <Lead
            title={`${coach.first} added ${the} for you`}
            body="This is not your official entry. Check it is right, then confirm. The countdown and the preparation only start once you do."
          />
          <View style={{ height: 22 }} />
          <CpCard>
            <View style={k.facts}>
              <IconLine icon={<PinIcon />}>{comp.venue}</IconLine>
              <IconLine icon={<CalendarIcon />}>{comp.dates}</IconLine>
            </View>
            {comp.categories.map((cat, i) => (
              <React.Fragment key={cat.id}>
                {i > 0 ? <Divider /> : null}
                <CategoryRow category={{ ...cat, dayLabel: cat.day }} partner={partner} />
              </React.Fragment>
            ))}
          </CpCard>
          {comp.couple ? (
            <IconLine small icon={<PeopleIcon />} style={k.note}>{`Once you confirm, ${partner} gets it too.`}</IconLine>
          ) : null}
        </ScrollView>
        <BottomBar>
          <GoldButton full height={52} label="Confirm" onPress={goBack} />
          <TextAction label={`Something is wrong, tell ${coach.first}`} onPress={() => {}} />
        </BottomBar>
      </DomeScreen>
    </CoupleTone>
  );
}

const k = StyleSheet.create({
  avatarWrap: { alignItems: 'center', paddingTop: 26 },
  avatar: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: Dome.glassBottom, borderWidth: 1, borderColor: Dome.border },
  avatarTxt: { fontFamily: Fonts.medium, fontSize: 14, color: Dome.fg1 },
  facts: { paddingTop: 18, paddingHorizontal: 20, paddingBottom: 6, gap: 8 },
  note: { paddingTop: 14, paddingHorizontal: Dome.textSide, gap: 10 },
});
