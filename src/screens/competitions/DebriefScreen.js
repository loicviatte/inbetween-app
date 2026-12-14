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
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, useWindowDimensions } from 'react-native';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { DomeScreen, CoupleTone, GoldButton } from '../../components/dome';
import {
  CpHeader, CategoryNav, RoundGrid, FeelRow, WordsField, Field, IconLine, BottomBar, BAR_SPACE, TextAction,
} from '../../components/competitions/parts';
import { useCompetition, usePeople, competitionsChanged } from '../../components/competitions/data';
import { saveDebrief, fetchFeelings, uploadFile } from '../../components/competitions/live';
import { supabase } from '../../services/supabase/client';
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
  return { round: hub.round, place: hub.place ? String(hub.place) : '', nCouples: hub.nCouples ? String(hub.nCouples) : '', feel: cat.feel, words: cat.words };
}

// A live category's saved answers (nothing pre-filled beyond what she typed).
function liveInitial(cat, feelings) {
  const b = cat?.debrief;
  const f = feelings?.[cat?.id];
  return {
    round: b?.round || null, place: b?.place ? String(b.place) : '', nCouples: b?.nCouples ? String(b.nCouples) : '', withdrew: !!b?.withdrew,
    feel: f?.feel ? FEELINGS[f.feel - 1] : null, words: f?.words || '', voicePath: f?.voice_path || null,
  };
}

export default function DebriefScreen({ navigation, route }) {
  const params = route?.params || {};
  const { mode, comp } = useCompetition(params.id);
  const isLive = mode === 'live';
  const people = usePeople();
  const liveCats = isLive ? comp?.categories || [] : null;
  // Live: a solo competition of a minor shows the solo header; demo: params.minor.
  const minor = isLive ? !!people.minor : !!params.minor;
  const soloLive = isLive && liveCats.length === 1;
  const cats = isLive ? liveCats : DEMO_DEBRIEF_CATEGORIES;
  const [index, setIndex] = useState(Math.max(0, Math.min(Math.max(cats.length - 1, 0), params.index || 0)));
  const [feelings, setFeelings] = useState(null);
  const indexRef = useRef(index);
  indexRef.current = index;
  const start = isLive ? liveInitial(cats[index], feelings) : minor
    ? { round: DEMO_MINOR_DEBRIEF.category.round, place: '', nCouples: '', feel: DEMO_MINOR_DEBRIEF.category.feel, words: DEMO_MINOR_DEBRIEF.category.words }
    : initialFor(index);
  const [form, setForm] = useState(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [mic, setMic] = useState(null); // null | 'recording' | 'saving'
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const go = (i) => { setIndex(i); setForm(isLive ? liveInitial(cats[i], feelings) : initialFor(i)); };
  const coach = people.coach?.first || 'your coach';
  const partner = people.partner?.first || 'your partner';

  // Live: load the feelings already saved (their own table), once the categories are known.
  const catKey = isLive ? liveCats.map((c) => c.id).join(',') : '';
  // The categories arrive after the first render: open the one she tapped.
  const startIndex = Math.max(0, Math.min(Math.max(liveCats ? liveCats.length - 1 : 0, 0), params.index || 0));
  useEffect(() => {
    if (!isLive || !catKey) return;
    setIndex(startIndex);
    setForm(liveInitial(liveCats[startIndex], null));
    supabase.auth.getUser().then(({ data }) => fetchFeelings(catKey.split(','), data?.user?.id)).then((f) => {
      setFeelings(f);
      setForm(liveInitial(liveCats[indexRef.current], f));
    }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLive, catKey]);

  // Voice note (rule 19: words or a voice note): tap to record, tap to stop.
  const onMic = async () => {
    if (!isLive) return;
    try {
      if (mic === 'recording') {
        setMic('saving');
        await recorder.stop();
        const path = await uploadFile(recorder.uri, 'm4a', 'audio/m4a');
        set('voicePath')(path);
        setMic(null);
      } else if (!mic) {
        const { granted } = await AudioModule.requestRecordingPermissionsAsync();
        if (!granted) { setError('Allow the microphone to record a voice note.'); return; }
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        recorder.record();
        setMic('recording');
      }
    } catch (e) {
      setMic(null);
      setError('Could not save the voice note.');
    } finally {
      if (mic === 'recording') { try { await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }); } catch {} }
    }
  };
  // With a large text size the button keeps to "Save and next" (the next
  // category's name is under the arrows once it opens). Every hook stays
  // above the early return below: live data arrives after the first render.
  const { fontScale } = useWindowDimensions();
  if (isLive && !cats.length) return <DomeScreen><CpHeader title="How did it go?" onBack={() => navigation?.goBack?.()} /></DomeScreen>;

  const last = index === cats.length - 1;
  const next = cats[index + 1];
  const onSave = async () => {
    if (form.place && form.nCouples && Number(form.place) > Number(form.nCouples)) {
      setError(`Your place can’t be more than ${form.nCouples}.`);
      return;
    }
    if (isLive) {
      setBusy(true); setError(null);
      try {
        await saveDebrief(cats[index].id, {
          round: form.withdrew ? (form.round || 'Did not dance') : form.round, place: form.place, nCouples: form.nCouples, withdrew: form.withdrew,
          feel: form.feel ? FEELINGS.indexOf(form.feel) : null, words: noWords ? null : form.words, voicePath: noWords ? null : form.voicePath,
        });
        competitionsChanged();
      } catch (e) {
        setError('Could not save. Check your connection and try again.');
        setBusy(false);
        return;
      }
      setBusy(false);
      if (last || soloLive) navigation?.navigate?.('CompetitionDebriefDone', { id: comp.id });
      else go(index + 1);
      return;
    }
    if (minor || last) navigation?.navigate?.('CompetitionDebriefDone');
    else go(index + 1);
  };
  const thisCouple = isLive ? cats[index]?.dancing === 'couple' : !minor;

  // Health consent withdrawn (policy, section 3): no words, no voice note.
  const noWords = isLive && !!people.healthWithdrawn;
  let note;
  if (isLive && people.teen) {
    note = `Place and round are seen by ${coach}, your parent and your studio. How it felt${noWords ? '' : ' and your words'} are yours: only ${coach} reads ${noWords ? 'it' : 'them'}.`;
  } else if (minor) {
    note = `Place and round are seen by ${coach}, your parent and your studio. How it felt and your words: only ${coach} and your parent read them.`;
  } else if (index === 0 || isLive) {
    note = thisCouple
      ? `Place and round are saved for ${partner} too, and seen by ${coach} and your studio. How it felt and your words are yours: only ${coach} reads them.`
      : `Place and round are seen by ${coach} and your studio. How it felt and your words are yours: only ${coach} reads them.`;
  } else {
    note = `Only ${coach} reads how it felt and your words.`;
  }

  return (
    <CoupleTone on={thisCouple}>
      <DomeScreen>
        <ScrollView contentContainerStyle={{ paddingBottom: BAR_SPACE + 10 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets showsVerticalScrollIndicator={false}>
          <CpHeader
            title="How did it go?"
            sub={isLive ? comp.name : minor ? DEMO_MINOR_DEBRIEF.competitionName : 'International Championships'}
            onBack={() => navigation?.goBack?.()}
            backLabel="All categories"
          />
          {(isLive && soloLive) || (!isLive && minor) ? (
            <View style={d.solo}>
              <Text style={d.soloCaption}>{isLive ? `${cats[0].day}${cats[0].dancing === 'solo' ? ' · solo' : ''}` : `${DEMO_MINOR_DEBRIEF.category.day} · solo`}</Text>
              <Text style={d.soloName} numberOfLines={2}>{isLive ? cats[0].name : DEMO_MINOR_DEBRIEF.category.name}</Text>
            </View>
          ) : (
            <CategoryNav
              index={index}
              count={cats.length}
              name={cats[index].name}
              onPrev={() => go(index - 1)}
              onNext={() => go(index + 1)}
              onAll={() => navigation?.navigate?.('CompetitionDebriefHub', isLive ? { id: comp.id } : undefined)}
            />
          )}
          <View style={d.form}>
            <RoundGrid label="Round you reached" options={ROUNDS} value={form.round} onChange={set('round')} />
            {isLive ? (
              <TextAction
                label={form.withdrew ? 'You withdrew from this category · undo' : 'I withdrew'}
                onPress={() => set('withdrew')(!form.withdrew)}
              />
            ) : null}
            <View style={d.placeBlock}>
              <View style={d.placeRow}>
                <View style={d.placeCell}>
                  <Field
                    label="Your place"
                    value={form.place}
                    onChangeText={(t) => set('place')(t.replace(/[^0-9]/g, ''))}
                    placeholder="—"
                    keyboardType="number-pad"
                  />
                </View>
                <View style={d.placeCell}>
                  <Field
                    label="Out of"
                    value={form.nCouples}
                    onChangeText={(t) => set('nCouples')(t.replace(/[^0-9]/g, ''))}
                    placeholder="—"
                    keyboardType="number-pad"
                  />
                </View>
              </View>
              <Text style={d.hint}>Leave empty if not sure.</Text>
            </View>
            <FeelRow label="How did it feel?" options={FEELINGS} value={form.feel} onChange={set('feel')} />
            {noWords ? null : <WordsField
              label="A few words (optional)"
              value={form.words}
              onChangeText={set('words')}
              placeholder="What worked, what did not"
              onMic={onMic}
              micState={mic}
              micNote={mic === 'recording' ? 'Recording… tap the mic to stop.' : mic === 'saving' ? 'Saving the voice note…' : form.voicePath ? 'Voice note added.' : null}
            />}
            {error ? <Text style={d.error}>{error}</Text> : null}
          </View>
          <IconLine small icon={<LockIcon />} style={d.note}>{note}</IconLine>
        </ScrollView>
        <BottomBar>
          <GoldButton
            full
            height={52}
            label={minor || last || soloLive ? 'Save' : fontScale > 1.3 ? 'Save and next' : `Save and next: ${next.name}`}
            onPress={busy || mic ? undefined : onSave}
            disabled={!form.round && !form.withdrew}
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
  error: { fontFamily: Fonts.regular, fontSize: 13.5, color: '#FF8F80' },
  placeBlock: { gap: 8 },
  placeRow: { flexDirection: 'row', gap: 12 },
  placeCell: { flex: 1, minWidth: 0 },
  hint: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 19, color: Dome.fg2 },
});
