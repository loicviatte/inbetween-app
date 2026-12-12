// All the dancer's competitions (CP-S-List): coming up, then past.
// With none yet (CP-S-List-Empty): a short line and "Add a competition".
// Demonstration data (components/competitions/demo). A past competition opens
// its marks, or the way to add them.
import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { DomeScreen, GlassIconButton, GoldButton } from '../../components/dome';
import {
  CpHeader, CpSection, CpCard, Divider, DateBadge, Days, Pill, BottomBar, Lead,
} from '../../components/competitions/parts';
import { PlusIcon, ChevronRightIcon, TrophyIcon } from '../../components/competitions/icons';
import { useMyCompetitions } from '../../components/competitions/data';
import { Dome } from '../../theme/dome';
import { Fonts } from '../../theme';

function plural(n, word) {
  if (n === 1) return `${n} ${word}`;
  return `${n} ${/[^aeiou]y$/.test(word) ? `${word.slice(0, -1)}ies` : `${word}s`}`;
}

function UpcomingRow({ comp, first, onPress }) {
  const meta = comp.pending
    ? `${comp.town} · ${plural(comp.categories.length, 'category')}`
    : `${comp.town} · ${plural(comp.days, 'day')}`;
  return (
    <TouchableOpacity style={l.row} onPress={onPress} activeOpacity={0.7} accessibilityRole="button"
      accessibilityLabel={comp.pending
        ? `${comp.name}, ${comp.badge.day} ${comp.badge.month}. Added by ${comp.addedBy}, confirm it`
        : `${comp.name}, ${comp.badge.day} ${comp.badge.month}, in ${comp.daysLeft} days`}
    >
      <DateBadge day={comp.badge.day} month={comp.badge.month} solid={first && !comp.pending} />
      <View style={l.text}>
        <Text style={l.name} numberOfLines={2}>{comp.name}</Text>
        <Text style={l.meta} numberOfLines={2}>{meta}</Text>
        {comp.pending ? (
          <View style={l.pills}><Pill kind="action" label={`Added by ${comp.addedBy} · confirm`} /></View>
        ) : null}
      </View>
      {comp.pending ? <ChevronRightIcon /> : <Days n={comp.daysLeft} />}
    </TouchableOpacity>
  );
}

function PastRow({ comp, onPress }) {
  // Best = the place if known, else the round reached; nothing yet = no result.
  const best = [comp.best, comp.bestRound].filter(Boolean).join(comp.categoryCount > 1 ? ', ' : ' · ');
  const meta = comp.categoryCount > 1
    ? `${plural(comp.categoryCount, 'category')}${best ? ` · best ${best}` : ''}`
    : best || comp.dates;
  const noResult = comp.debriefed === false;
  return (
    <TouchableOpacity style={l.row} onPress={onPress} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`${comp.name}, ${comp.badge.day} ${comp.badge.month}. ${meta}. ${comp.marksAdded ? 'Marks added' : 'Add your marks'}`}>
      <DateBadge day={comp.badge.day} month={comp.badge.month} />
      <View style={l.text}>
        <Text style={l.name} numberOfLines={2}>{comp.name}</Text>
        <Text style={l.meta} numberOfLines={2}>{meta}</Text>
        <View style={l.pills}>
          {noResult ? <Pill kind="action" label="Add your result" />
            : comp.marksAdded ? <Pill label="Marks added" /> : <Pill kind="action" label="Add your marks" />}
        </View>
      </View>
      <ChevronRightIcon />
    </TouchableOpacity>
  );
}

export default function CompetitionsScreen({ navigation, route }) {
  const { data, loading } = useMyCompetitions();
  const empty = !!route?.params?.empty || (!loading && data.list.upcoming.length + data.list.past.length === 0);
  const goBack = () => navigation?.goBack?.();
  const add = () => navigation?.navigate?.('CompetitionAdd');

  if (empty) {
    return (
      <DomeScreen>
        <CpHeader title="Competitions" onBack={goBack} />
        <ScrollView contentContainerStyle={l.emptyScroll} showsVerticalScrollIndicator={false}>
          <View style={l.emptyIcon}><TrophyIcon size={36} /></View>
          <Lead
            top={24}
            title="No competition yet"
            body="Add the next one you are dancing. You get a countdown, and Marius can build a plan for the last days."
          />
        </ScrollView>
        <BottomBar>
          <GoldButton full height={52} label="Add a competition" icon={<PlusIcon color={Dome.onGold} />} onPress={add} />
        </BottomBar>
      </DomeScreen>
    );
  }

  const upcoming = data.list.upcoming.map((id) => data.byId[id]);
  const past = data.list.past.map((id) => data.byId[id]);
  return (
    <DomeScreen>
      <ScrollView contentContainerStyle={l.scroll} showsVerticalScrollIndicator={false}>
        <CpHeader
          title="Competitions"
          onBack={goBack}
          right={<GlassIconButton iconNode={<PlusIcon size={20} />} onPress={add} label="Add a competition" />}
        />
        {upcoming.length > 0 ? <CpSection top={20} title="Coming up" right={upcoming.length} /> : null}
        {upcoming.length > 0 ? <CpCard>
          {upcoming.map((comp, i) => (
            <React.Fragment key={comp.id}>
              {i > 0 ? <Divider /> : null}
              <UpcomingRow
                comp={comp}
                first={i === 0}
                onPress={() => navigation?.navigate?.(comp.pending ? 'CompetitionConfirm' : 'CompetitionDetail', { id: comp.id })}
              />
            </React.Fragment>
          ))}
        </CpCard> : null}
        {past.length > 0 ? <CpSection title="Past" right={past.length} /> : null}
        {past.length > 0 ? <CpCard>
          {past.map((comp, i) => (
            <React.Fragment key={comp.id}>
              {i > 0 ? <Divider /> : null}
              <PastRow
                comp={comp}
                onPress={() => navigation?.navigate?.(
                  comp.debriefed === false ? 'CompetitionDebriefHub' : comp.marksAdded ? 'CompetitionMarks' : 'CompetitionMarksAdd',
                  { id: comp.id },
                )}
              />
            </React.Fragment>
          ))}
        </CpCard> : null}
      </ScrollView>
    </DomeScreen>
  );
}

const l = StyleSheet.create({
  scroll: { paddingBottom: 40 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingLeft: 16, paddingRight: 14, minHeight: 44 },
  text: { flex: 1, minWidth: 0 },
  name: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  meta: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  emptyScroll: { paddingTop: 150, paddingBottom: 160 },
  emptyIcon: { alignSelf: 'center', width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center', backgroundColor: Dome.glassBottom, borderWidth: 1, borderColor: Dome.border },
});
