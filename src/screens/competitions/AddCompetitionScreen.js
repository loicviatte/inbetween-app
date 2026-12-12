// Add a competition (CP-S-Add): its name, where, then one or more categories,
// each with its own day. A category (CP-S-Add-Category, in a sheet): Latin or
// Ballroom (one or the other, never both), level, age group, couple or solo,
// its day. Couple categories reach the partner without him having to accept.
// The coach adds one for a student (CP-C-Add, params { forStudent: true }): she
// gets a notification and confirms; her partner gets it once she does.
// Demonstration data, nothing is saved.
import React, { useState } from 'react';
import { View, ScrollView, TouchableOpacity, Text, StyleSheet } from 'react-native';
import { DomeScreen, CoupleTone, GoldButton, Initials } from '../../components/dome';
import {
  CpHeader, CpSection, CpCard, CategoryRow, Divider, IconLine, Field, Choice, TextAction, BottomBar, BAR_SPACE, CpSheet,
} from '../../components/competitions/parts';
import { PeopleIcon, EditIcon, PlusIcon, ChevronRightIcon } from '../../components/competitions/icons';
import { demoCompetition, DEMO_PARTNER, DEMO_COACH_STUDENT } from '../../components/competitions/demo';
import { Dome } from '../../theme/dome';
import { Fonts } from '../../theme';

const NEW_CATEGORY = { discipline: 'Latin', level: '', ageGroup: '', dancing: 'couple', day: '' };

export default function AddCompetitionScreen({ navigation, route }) {
  const params = route?.params || {};
  const comp = demoCompetition(params.id || 'uk-open');
  const editing = !!params.edit;
  const forStudent = params.forStudent ? DEMO_COACH_STUDENT : null;
  const partner = DEMO_PARTNER.first;
  const [name, setName] = useState(comp.name);
  const [where, setWhere] = useState(comp.venue);
  const [categories] = useState(comp.categories);
  // The sheet: null, or the category being written.
  const [draft, setDraft] = useState(params.category ? { ...comp.categories[1] } : null);
  const goBack = () => navigation?.goBack?.();
  const couple = categories.some((c) => c.dancing === 'couple');
  const set = (k) => (v) => setDraft((d) => ({ ...d, [k]: v }));

  return (
    <CoupleTone on={couple && !forStudent}>
      <DomeScreen>
        <ScrollView contentContainerStyle={{ paddingBottom: draft ? 40 : BAR_SPACE }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <CpHeader title={editing ? comp.name : 'Add a competition'} onBack={goBack} backLabel="Close" />
          {forStudent ? (
            <>
              <CpSection top={18} title="For" />
              <CpCard contentStyle={f.forRow} onPress={() => {}} accessibilityLabel={`For ${forStudent.name}, ${forStudent.sub}. Change`}>
                <Initials initials={forStudent.initials} size={40} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={f.forName} numberOfLines={2}>{forStudent.name}</Text>
                  <Text style={f.forSub} numberOfLines={2}>{forStudent.sub}</Text>
                </View>
                <ChevronRightIcon />
              </CpCard>
            </>
          ) : null}
          <View style={f.fields}>
            <Field label="Competition" value={name} onChangeText={setName} placeholder="UK Open" />
            <Field label="Where" value={where} onChangeText={setWhere} placeholder="Venue or town" />
          </View>

          <CpSection title="Categories" right="each one has its own day" />
          <CpCard>
            {categories.map((cat, i) => (
              <React.Fragment key={cat.id}>
                {i > 0 ? <Divider /> : null}
                <CategoryRow
                  category={{ ...cat, dayLabel: cat.day }}
                  partner={partner}
                  onPress={() => setDraft({ ...cat })}
                  trailing={<EditIcon color={Dome.fg2} />}
                />
              </React.Fragment>
            ))}
            <Divider />
            <TouchableOpacity style={f.addRow} onPress={() => setDraft({ ...NEW_CATEGORY })} activeOpacity={0.7} accessibilityRole="button">
              <PlusIcon />
              <Text style={f.addTxt}>Add a category</Text>
            </TouchableOpacity>
          </CpCard>

          {forStudent && !draft ? (
            <IconLine small icon={<PeopleIcon />} style={f.note}>
              {`${forStudent.first} gets a notification and has to confirm. ${partner} gets it once she does. Until then, no countdown and no plan.`}
            </IconLine>
          ) : couple && !draft ? (
            <IconLine small icon={<PeopleIcon />} style={f.note}>
              {`${partner} gets it too, for the couple categories. No need for him to accept.`}
            </IconLine>
          ) : null}
        </ScrollView>

        {!draft ? (
          <BottomBar>
            <GoldButton full height={52} label={editing ? 'Save' : forStudent ? `Add for ${forStudent.first}` : 'Add competition'} onPress={goBack} />
          </BottomBar>
        ) : null}

        <CpSheet visible={!!draft} onClose={() => setDraft(null)} title="Category" avoidKeyboard>
          {draft ? (
            <View style={f.sheetBody}>
              <Choice label="Discipline" options={['Latin', 'Ballroom']} value={draft.discipline} onChange={set('discipline')} />
              <Field label="Level" value={draft.level} onChangeText={set('level')} placeholder="Novice, Rising Star, Open…" />
              <Field label="Age group" value={draft.ageGroup} onChangeText={set('ageGroup')} placeholder="Juvenile, Junior, Under 21, Amateur…" />
              <Choice
                label="Dancing"
                options={['Couple', 'Solo']}
                value={draft.dancing === 'solo' ? 'Solo' : 'Couple'}
                onChange={(v) => set('dancing')(v.toLowerCase())}
              />
              <Field label="Day" value={draft.day} onChangeText={set('day')} placeholder="Pick a day" />
              <View style={{ height: 4 }} />
              <GoldButton full height={52} label="Save category" onPress={() => setDraft(null)} />
              <TextAction label="Save and add another" onPress={() => setDraft({ ...NEW_CATEGORY })} />
            </View>
          ) : null}
        </CpSheet>
      </DomeScreen>
    </CoupleTone>
  );
}

const f = StyleSheet.create({
  fields: { paddingTop: 20, paddingHorizontal: Dome.side, gap: 14 },
  forRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingLeft: 20, paddingRight: 14 },
  forName: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  forSub: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 20 },
  addTxt: { fontFamily: Fonts.regular, fontSize: 16, color: Dome.fg1 },
  note: { paddingTop: 16, paddingHorizontal: Dome.textSide, gap: 10 },
  sheetBody: { paddingTop: 8, paddingHorizontal: Dome.textSide, gap: 16 },
});
