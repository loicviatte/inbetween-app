// A competition (CP-S-Detail couple · CP-S-Detail-Solo): the days to the first
// category under the arc, where and when, its categories, Edit, Delete.
// Delete (CP-S-Delete): the dancer deletes it directly after one confirmation;
// the coach is told and has nothing to approve (decision 2026-12-12).
// Lot 1: demonstration data (components/competitions/demo).
import React, { useState } from 'react';
import { View, ScrollView, StyleSheet } from 'react-native';
import { DomeScreen, CoupleTone, GhostButton } from '../../components/dome';
import {
  CpHeader, CpSection, CpCard, CategoryRow, Divider, IconLine, TextAction, DangerButton, CpSheet, Lead, CP,
} from '../../components/competitions/parts';
import CountdownArc from '../../components/competitions/CountdownArc';
import { PinIcon, CalendarIcon, PeopleIcon, EditIcon, TrashIcon } from '../../components/competitions/icons';
import { useCompetition, usePeople, competitionsChanged } from '../../components/competitions/data';
import { deleteCompetition } from '../../components/competitions/live';
import { Dome } from '../../theme/dome';

export function categoryDay(comp, cat) {
  return comp.days > 1 ? `${cat.day} · day ${cat.dayIndex}` : cat.day;
}

export default function CompetitionDetailScreen({ navigation, route }) {
  const { mode, comp } = useCompetition(route?.params?.id);
  const people = usePeople();
  const [askDelete, setAskDelete] = useState(!!route?.params?.askDelete);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const partner = people.partner?.first || 'Your partner';
  const coach = people.coach?.first || 'Your coach';
  const goBack = () => navigation?.goBack?.();
  const doDelete = async () => {
    if (mode !== 'live') { setAskDelete(false); goBack(); return; }
    setBusy(true); setError(null);
    try {
      await deleteCompetition(comp.id);
      competitionsChanged();
      setAskDelete(false);
      goBack();
    } catch (e) {
      setError('Could not delete it. Try again.');
    } finally { setBusy(false); }
  };
  if (!comp) return <DomeScreen><CpHeader title="Competition" onBack={goBack} /></DomeScreen>;

  return (
    <CoupleTone on={comp.couple}>
      <DomeScreen>
        <ScrollView contentContainerStyle={d.scroll} showsVerticalScrollIndicator={false}>
          <CpHeader title={comp.name} sub="Competition" onBack={goBack} />
          {comp.daysLeft != null ? <CountdownArc days={comp.daysLeft} /> : null}

          <View style={d.facts}>
            <IconLine icon={<PinIcon />}>{comp.venue}</IconLine>
            <IconLine icon={<CalendarIcon />}>{`${comp.dates} · ${comp.days} ${comp.days === 1 ? 'day' : 'days'}`}</IconLine>
          </View>

          <CpSection title="Categories" right={comp.categories.length} />
          <CpCard>
            {comp.categories.map((cat, i) => (
              <React.Fragment key={cat.id}>
                {i > 0 ? <Divider /> : null}
                <CategoryRow category={{ ...cat, dayLabel: categoryDay(comp, cat) }} partner={partner} />
              </React.Fragment>
            ))}
          </CpCard>

          {comp.couple ? (
            <IconLine small icon={<PeopleIcon />} style={d.note}>
              {`${partner} has it too. Couple categories are shared automatically.`}
            </IconLine>
          ) : null}

          <View style={d.actions}>
            <GhostButton
              full
              height={52}
              label="Edit"
              icon={<EditIcon />}
              onPress={() => navigation?.navigate?.('CompetitionAdd', { id: comp.id, edit: true })}
            />
            <TextAction
              label="Delete competition"
              color={CP.red}
              icon={<TrashIcon />}
              onPress={() => setAskDelete(true)}
            />
          </View>
        </ScrollView>

        <CpSheet visible={askDelete} onClose={() => setAskDelete(false)}>
          <Lead
            top={6}
            title={`Delete the ${comp.name}?`}
            body={comp.couple
              ? `It goes for ${partner} too, with its countdown and plan. ${coach} is told.`
              : `It goes with its countdown and plan. ${coach} is told.`}
          />
          <View style={d.sheetActions}>
            <DangerButton
              label="Delete"
              icon={<TrashIcon size={18} />}
              onPress={busy ? undefined : doDelete}
            />
            {error ? <IconLine small icon={null}>{error}</IconLine> : null}
            <TextAction label="Keep it" onPress={() => setAskDelete(false)} />
          </View>
        </CpSheet>
      </DomeScreen>
    </CoupleTone>
  );
}

const d = StyleSheet.create({
  scroll: { paddingBottom: 40 },
  facts: { paddingTop: 20, paddingHorizontal: Dome.textSide, gap: 8 },
  note: { paddingTop: 14, paddingHorizontal: Dome.textSide, gap: 10 },
  actions: { paddingTop: 18, paddingHorizontal: Dome.side, gap: 14 },
  sheetActions: { paddingTop: 22, paddingHorizontal: Dome.textSide, gap: 8 },
});
