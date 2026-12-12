// One category of the debrief (CP-S-Debrief, -Bad, -Minor).
// Only the round reached is needed; the place is optional (the marks fill it
// in later); how it felt and a few words are the dancer's own. Previous / next
// arrows, a segment bar and "Save and next: <category>" move through the
// categories — no tabs (decision 2026-12-12).
// A bad result gets the same screen as any other: the app adds no comment and
// pre-fills nothing. Every variant says who reads what:
//   adult   place, round, marks: partner, coach, studio · feeling, words: coach only
//   minor   place, round: coach, parent, studio · feeling, words: coach and parent
// params: { index } (International, 0-6) or { minor: true } (Kent Open, solo).
// Lot 2: demonstration data, nothing is saved.
import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, useWindowDimensions } from 'react-native';
import { DomeScreen, CoupleTone, GoldButton } from '../../components/dome';
import {
  CpHeader, CategoryNav, RoundGrid, FeelRow, WordsField, Field, IconLine, BottomBar, BAR_SPACE,
} from '../../components/competitions/parts';
import { LockIcon } from '../../components/competitions/icons';
import {
  DEMO_DEBRIEF_CATEGORIES, DEMO_HUB_STATE, DEMO_MINOR_DEBRIEF, DEMO_PARTNER, DEMO_COACH, ROUNDS, FEELINGS,
} from '../../components/competitions/demo';
import { Dome } from '../../theme/dome';
import { Fonts } from '../../theme';

function initialFor(index) {
  const cat = DEMO_DEBRIEF_CATEGORIES[index];
  const hub = DEMO_HUB_STATE[index];
  // Only what the dancer already typed: nothing is pre-filled for her.
  if (!hub) return { round: null, place: '', feel: null, words: '' };
  return { round: hub.round, place: hub.place ? String(hub.place) : '', feel: cat.feel, words: cat.words };
}

export default function DebriefScreen({ navigation, route }) {
  const params = route?.params || {};
  const minor = !!params.minor;
  const cats = DEMO_DEBRIEF_CATEGORIES;
  const [index, setIndex] = useState(Math.max(0, Math.min(cats.length - 1, params.index || 0)));
  const start = minor
    ? { round: DEMO_MINOR_DEBRIEF.category.round, place: '', feel: DEMO_MINOR_DEBRIEF.category.feel, words: DEMO_MINOR_DEBRIEF.category.words }
    : initialFor(index);
  const [form, setForm] = useState(start);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const go = (i) => { setIndex(i); setForm(initialFor(i)); };
  const coach = DEMO_COACH.first;
  const partner = DEMO_PARTNER.first;

  // With a large text size the button keeps to "Save and next" (the next
  // category's name is under the arrows once it opens).
  const { fontScale } = useWindowDimensions();
  const last = index === cats.length - 1;
  const next = cats[index + 1];
  const onSave = () => {
    if (minor || last) navigation?.navigate?.('CompetitionDebriefDone');
    else go(index + 1);
  };

  let note;
  if (minor) {
    note = `Place and round are seen by ${coach}, your parent and your studio. How it felt and your words: only ${coach} and your parent read them.`;
  } else if (index === 0) {
    note = `Place and round are saved for ${partner} too, and seen by ${coach} and your studio. How it felt and your words are yours: only ${coach} reads them.`;
  } else {
    note = `Only ${coach} reads how it felt and your words.`;
  }

  return (
    <CoupleTone on={!minor}>
      <DomeScreen>
        <ScrollView contentContainerStyle={{ paddingBottom: BAR_SPACE + 10 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <CpHeader
            title="How did it go?"
            sub={minor ? DEMO_MINOR_DEBRIEF.competitionName : 'International Championships'}
            onBack={() => navigation?.goBack?.()}
            backLabel="All categories"
          />
          {minor ? (
            <View style={d.solo}>
              <Text style={d.soloCaption}>{DEMO_MINOR_DEBRIEF.category.day} · solo</Text>
              <Text style={d.soloName} numberOfLines={2}>{DEMO_MINOR_DEBRIEF.category.name}</Text>
            </View>
          ) : (
            <CategoryNav
              index={index}
              count={cats.length}
              name={cats[index].name}
              onPrev={() => go(index - 1)}
              onNext={() => go(index + 1)}
              onAll={() => navigation?.navigate?.('CompetitionDebriefHub')}
            />
          )}
          <View style={d.form}>
            <RoundGrid label="Round you reached" options={ROUNDS} value={form.round} onChange={set('round')} />
            <Field
              label="Your place"
              value={form.place}
              onChangeText={(t) => set('place')(t.replace(/[^0-9]/g, ''))}
              placeholder="—"
              keyboardType="number-pad"
              hint="Only if you know it. Your marks fill it in later."
            />
            <FeelRow label="How did it feel?" options={FEELINGS} value={form.feel} onChange={set('feel')} />
            <WordsField label="A few words (optional)" value={form.words} onChangeText={set('words')} placeholder="What worked, what did not" onMic={() => {}} />
          </View>
          <IconLine small icon={<LockIcon />} style={d.note}>{note}</IconLine>
        </ScrollView>
        <BottomBar>
          <GoldButton
            full
            height={52}
            label={minor || last ? 'Save' : fontScale > 1.3 ? 'Save and next' : `Save and next: ${next.name}`}
            onPress={onSave}
            disabled={!form.round}
            maxScale={1.5}
          />
        </BottomBar>
      </DomeScreen>
    </CoupleTone>
  );
}

const d = StyleSheet.create({
  solo: { marginTop: 22, alignItems: 'center', paddingHorizontal: Dome.textSide },
  soloCaption: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 16, color: Dome.fg2 },
  soloName: { fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1, textAlign: 'center' },
  form: { paddingTop: 20, paddingHorizontal: Dome.side, gap: 18 },
  note: { paddingTop: 14, paddingHorizontal: Dome.textSide, gap: 10 },
});
