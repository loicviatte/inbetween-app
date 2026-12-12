// A competition the coach added for the dancer (CP-S-Confirm). It is not the
// official entry: the dancer checks it and confirms; the countdown and the
// preparation start only then. Wording: "Marius added …", never "entered".
// "Something is wrong, tell Marius" opens a screen not designed yet.
// Lot 1: demonstration data, nothing is saved.
import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { DomeScreen, CoupleTone, GoldButton } from '../../components/dome';
import {
  CpHeader, CpCard, CategoryRow, Divider, IconLine, TextAction, BottomBar, BAR_SPACE, Lead,
} from '../../components/competitions/parts';
import { PinIcon, CalendarIcon, PeopleIcon } from '../../components/competitions/icons';
import { useCompetition, usePeople, competitionsChanged } from '../../components/competitions/data';
import { confirmCompetition } from '../../components/competitions/live';
import { Dome } from '../../theme/dome';
import { Fonts } from '../../theme';

export default function ConfirmCompetitionScreen({ navigation, route }) {
  const { mode, comp } = useCompetition(route?.params?.id || 'uk-open');
  const people = usePeople();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const goBack = () => navigation?.goBack?.();
  if (!comp) return <DomeScreen><CpHeader title="Confirm" onBack={goBack} /></DomeScreen>;
  // Who added it: the competition's adder (live), else my coach.
  const adder = comp.addedBy || people.coach?.first || 'Your coach';
  const coach = { first: adder, initials: adder.slice(0, 2).toUpperCase() };
  const partner = people.partner?.first || 'Your partner';
  const confirm = async () => {
    if (mode !== 'live') { goBack(); return; }
    setBusy(true); setError(null);
    try { await confirmCompetition(comp.id); competitionsChanged(); goBack(); }
    catch (e) { setError('Could not confirm it. Try again.'); }
    finally { setBusy(false); }
  };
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
          {error ? <Text style={k.error}>{error}</Text> : null}
          <GoldButton full height={52} label="Confirm" onPress={busy ? undefined : confirm} />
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
  error: { fontFamily: Fonts.regular, fontSize: 13.5, color: '#FF8F80', textAlign: 'center' },
});
