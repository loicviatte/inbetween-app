// Add a competition (CP-S-Add): its name, where, then one or more categories,
// each with its own day. A category (CP-S-Add-Category, in a sheet): Latin or
// Ballroom (one or the other, never both), level, age group, couple or solo,
// its day. Couple categories reach the partner without him having to accept.
// The coach adds one for a student (CP-C-Add, params { forStudent: true }): she
// gets a notification and confirms; her partner gets it once she does.
// Demonstration data, nothing is saved.
import React, { useEffect, useState } from 'react';
import { View, ScrollView, TouchableOpacity, Text, StyleSheet, Platform, Alert } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { DomeScreen, CoupleTone, GoldButton, Initials } from '../../components/dome';
import {
  CpHeader, CpSection, CpCard, CategoryRow, Divider, IconLine, Field, Choice, TextAction, BottomBar, BAR_SPACE, CpSheet,
} from '../../components/competitions/parts';
import { PeopleIcon, EditIcon, PlusIcon, ChevronRightIcon, CheckIcon } from '../../components/competitions/icons';
import { demoCompetition, DEMO_COACH_STUDENT } from '../../components/competitions/demo';
import { useCompetition, useCompetitionsMode, usePeople, competitionsChanged } from '../../components/competitions/data';
import { addCompetition, updateCompetition, myCoupleId, dayLabel, searchEvents } from '../../components/competitions/live';
import { Dome } from '../../theme/dome';
import { Fonts } from '../../theme';

const NEW_CATEGORY = { discipline: 'Latin', level: '', ageGroup: '', dancing: 'couple', day: '', iso: null };
const toIso = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
let newId = 0;

export default function AddCompetitionScreen({ navigation, route }) {
  const params = route?.params || {};
  const mode = useCompetitionsMode();
  const isLive = mode === 'live';
  const editing = !!params.edit;
  const { comp: liveComp } = useCompetition(params.id);
  // Demo: the mockup's UK Open. Live: the competition being edited, or a blank one.
  const comp = isLive ? (editing ? liveComp : null) : demoCompetition(params.id || 'uk-open');
  // The coach adds for a student: params.forStudent = { id, name, first, initials, sub } (demo: true).
  const forStudent = params.forStudent ? (params.forStudent === true ? DEMO_COACH_STUDENT : params.forStudent) : null;
  const people = usePeople();
  const partner = people.partner?.first || 'Your partner';
  // Her styles (profile): a Latin-only dancer is not asked Latin or Ballroom.
  // A coach adding for a student keeps both.
  const styles = forStudent ? ['Latin', 'Ballroom'] : people.styles || ['Latin', 'Ballroom'];
  const [name, setName] = useState(comp?.name || '');
  // The same competition, added by other dancers (live, adding only): picking
  // it shares the results one of them sends. Matched on the name typed; the
  // suggestion shows the days and the venue so she can tell them apart.
  const [event, setEvent] = useState(null);
  const [suggestions, setSuggestions] = useState([]);
  const suggesting = isLive && !editing;
  useEffect(() => {
    if (!suggesting || event) { setSuggestions([]); return undefined; }
    const q = name.trim();
    if (q.length < 3) { setSuggestions([]); return undefined; }
    let off = false;
    const t = setTimeout(() => {
      searchEvents(q).then((list) => { if (!off) setSuggestions(list); }).catch(() => { if (!off) setSuggestions([]); });
    }, 300);
    return () => { off = true; clearTimeout(t); };
  }, [name, event, suggesting]);
  const pickEvent = (e) => {
    setEvent(e);
    setName(e.name);
    if (!where.trim() && e.venue) setWhere(e.venue);
    setSuggestions([]);
  };
  const onName = (t) => {
    setName(t);
    if (event && t.trim() !== event.name) setEvent(null);
  };
  // A new category starts on the event's day when the event has one day.
  const fresh = () => ({
    ...NEW_CATEGORY,
    discipline: styles[0],
    ...(event?.firstDay && event.firstDay === event.lastDay ? { iso: event.firstDay, day: dayLabel(event.firstDay) } : {}),
  });
  const [where, setWhere] = useState(comp?.venue || '');
  const [categories, setCategories] = useState(comp?.categories || []);
  const [loaded, setLoaded] = useState(!!comp);
  useEffect(() => {
    if (!loaded && comp) { setName(comp.name); setWhere(comp.venue); setCategories(comp.categories); setLoaded(true); }
  }, [comp, loaded]);
  // The sheet: null, or the category being written.
  const [draft, setDraft] = useState(params.category && comp ? { ...comp.categories[1] } : null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const goBack = () => navigation?.goBack?.();
  const couple = categories.some((c) => c.dancing === 'couple');
  const set = (k) => (v) => setDraft((d) => ({ ...d, [k]: v }));

  // Keep the category: replace it if it exists, else append.
  const keepDraft = (andNew) => {
    if (!draft) return;
    if (isLive && (!draft.iso || !draft.level.trim())) { setError('Add the level and the day.'); return; }
    setError(null);
    const cat = { ...draft, id: draft.id || `new-${++newId}`, name: [draft.ageGroup, draft.level, draft.discipline].filter(Boolean).join(' ') };
    setCategories((list) => (list.some((c) => c.id === cat.id) ? list.map((c) => (c.id === cat.id ? cat : c)) : [...list, cat]));
    setDraft(andNew ? fresh() : null);
  };

  const save = async () => {
    if (!isLive) { goBack(); return; }
    if (name.trim().length < 2) { setError('Name the competition.'); return; }
    if (!categories.length) { setError('Add at least one category.'); return; }
    setBusy(true); setError(null);
    try {
      const coupleId = categories.some((c) => c.dancing === 'couple') && !forStudent ? await myCoupleId() : null;
      const cats = categories.map((c) => ({ ...c, coupleId: c.coupleId || coupleId }));
      if (editing) await updateCompetition(comp.id, { name: name.trim(), venue: where.trim(), categories: cats });
      else {
        const id = await addCompetition({ forUserId: forStudent?.id, name: name.trim(), venue: where.trim(), categories: cats, eventId: event?.id });
        competitionsChanged();
        // Added afterwards (every day already past): straight to her results
        // and how it felt. Not for a coach adding for a student: the debrief is hers.
        const t = new Date();
        const today = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
        if (id && !forStudent && cats.every((c) => c.iso && c.iso < today)) {
          Alert.alert(
            'This competition is over',
            'Add your results and how it felt, while you remember.',
            [
              { text: 'Later', style: 'cancel', onPress: goBack },
              { text: 'Add my results', onPress: () => navigation?.replace?.('CompetitionDebriefHub', { id }) },
            ],
            { cancelable: false },
          );
          return;
        }
      }
      competitionsChanged();
      goBack();
    } catch (e) {
      setError('Could not save it. Check your connection and try again.');
    } finally { setBusy(false); }
  };

  return (
    <CoupleTone on={couple && !forStudent}>
      <DomeScreen>
        <ScrollView contentContainerStyle={{ paddingBottom: draft ? 40 : BAR_SPACE }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets showsVerticalScrollIndicator={false}>
          <CpHeader title={editing && comp ? comp.name : 'Add a competition'} onBack={goBack} backLabel="Close" />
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
            <Field label="Competition" value={name} onChangeText={onName} placeholder="UK Open" />
            {suggestions.length ? (
              <View>
                <Text style={f.sugLabel}>Is it one of these?</Text>
                <CpCard style={{ marginHorizontal: 0 }}>
                  {suggestions.map((e, i) => (
                    <React.Fragment key={e.id}>
                      {i > 0 ? <Divider /> : null}
                      <TouchableOpacity
                        style={f.sugRow}
                        onPress={() => pickEvent(e)}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel={`${e.name}, ${[e.when, e.venue].filter(Boolean).join(', ')}`}
                      >
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={f.sugName} numberOfLines={2}>{e.name}</Text>
                          <Text style={f.sugSub} numberOfLines={2}>{[e.when, e.venue, e.hasResults ? 'results in' : null].filter(Boolean).join(' · ')}</Text>
                        </View>
                        <ChevronRightIcon />
                      </TouchableOpacity>
                    </React.Fragment>
                  ))}
                </CpCard>
              </View>
            ) : null}
            {event ? (
              <View>
                <IconLine small icon={<CheckIcon color={Dome.fg2} />}>
                  {`The same competition as other dancers${event.when ? ` (${event.when})` : ''}. Once two of you have sent matching results, the others only give their number.`}
                </IconLine>
                <TextAction label="Not this one" onPress={() => setEvent(null)} />
              </View>
            ) : null}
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
            <TouchableOpacity style={f.addRow} onPress={() => setDraft(fresh())} activeOpacity={0.7} accessibilityRole="button">
              <PlusIcon />
              <Text style={f.addTxt}>Add a category</Text>
            </TouchableOpacity>
          </CpCard>

          {error && !draft ? <Text style={f.error}>{error}</Text> : null}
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
            <GoldButton full height={52} label={editing ? 'Save' : forStudent ? `Add for ${forStudent.first}` : 'Add competition'} onPress={busy ? undefined : save} />
          </BottomBar>
        ) : null}

        <CpSheet visible={!!draft} onClose={() => setDraft(null)} title="Category" avoidKeyboard>
          {draft ? (
            <View style={f.sheetBody}>
              {styles.length > 1 || draft.discipline !== styles[0] ? (
                <Choice label="Discipline" options={['Latin', 'Ballroom']} value={draft.discipline} onChange={set('discipline')} />
              ) : null}
              <Field label="Level" value={draft.level} onChangeText={set('level')} placeholder="Novice, Rising Star, Open…" />
              <Field label="Age group" value={draft.ageGroup} onChangeText={set('ageGroup')} placeholder="Juvenile, Junior, Under 21, Amateur…" />
              <Choice
                label="Dancing"
                options={['Couple', 'Solo']}
                value={draft.dancing === 'solo' ? 'Solo' : 'Couple'}
                onChange={(v) => set('dancing')(v.toLowerCase())}
              />
              <View>
                <Text style={f.dayLabel}>Day</Text>
                <TouchableOpacity style={f.dayBtn} onPress={() => setPicking((p) => !p)} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`Day, ${draft.day || 'pick a day'}`}>
                  <Text style={[f.dayTxt, !draft.day && { color: Dome.fg3 }]}>{draft.day || 'Pick a day'}</Text>
                </TouchableOpacity>
                {picking ? (
                  <DateTimePicker
                    value={draft.iso ? new Date(`${draft.iso}T12:00:00`) : new Date()}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'inline' : 'default'}
                    themeVariant="dark"
                    accentColor={Dome.gold}
                    onChange={(e, dt) => {
                      if (Platform.OS !== 'ios') setPicking(false);
                      if (dt && e?.type !== 'dismissed') { const iso = toIso(dt); setDraft((x) => ({ ...x, iso, day: dayLabel(iso) })); if (Platform.OS === 'ios') setPicking(false); }
                    }}
                  />
                ) : null}
              </View>
              {error ? <Text style={[f.error, { paddingHorizontal: 0, paddingTop: 0 }]}>{error}</Text> : null}
              <View style={{ height: 4 }} />
              <GoldButton full height={52} label="Save category" onPress={() => keepDraft(false)} />
              <TextAction label="Save and add another" onPress={() => keepDraft(true)} />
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
  dayLabel: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2, marginBottom: 8 },
  dayBtn: { minHeight: 52, borderRadius: 16, paddingHorizontal: 16, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.32)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  dayTxt: { fontFamily: Fonts.regular, fontSize: 16, color: Dome.fg1 },
  error: { fontFamily: Fonts.regular, fontSize: 13.5, color: '#FF8F80', paddingHorizontal: Dome.textSide, paddingTop: 10 },
  sugLabel: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2, marginBottom: 8 },
  sugRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 10, paddingLeft: 20, paddingRight: 14 },
  sugName: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  sugSub: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },
});
