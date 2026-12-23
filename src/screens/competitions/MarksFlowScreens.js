// Adding the judges' marks (CP-S-Marks-Add, -Loading, -Match, -Pick).
//   Add      one link, PDF or photo for the whole competition
//   Loading  the AI reads the document
//   Match    "Is this you?": one confirmation for all categories
//   Pick     the AI hesitates on one category: the dancer picks among look-alikes
// Nothing is saved until the dancer confirms. Wording: "Number 142", never
// "Couple 142" (decision 2026-12-12).
// Lot 2: demonstration only — no document is read, nothing is saved.
import React, { useEffect, useRef, useState } from 'react';
import { CommonActions } from '@react-navigation/native';
import { View, Text, ScrollView, TouchableOpacity, Animated, Easing, StyleSheet, AccessibilityInfo } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { DomeScreen, CoupleTone, GoldButton, GhostButton } from '../../components/dome';
import { CpHeader, CpCard, Field, IconLine, TextAction, BottomBar, BAR_SPACE, Lead } from '../../components/competitions/parts';
import { DocIcon, LockIcon, CheckIcon, ClockIcon, EditIcon } from '../../components/competitions/icons';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { DEMO_DEBRIEF_CATEGORIES, DEMO_NUMBER, DEMO_LOOKALIKES, DEMO_DANCER, DEMO_PARTNER } from '../../components/competitions/demo';
import { useCompetition, useCompetitionsMode, competitionsChanged } from '../../components/competitions/data';
import { findMarks, marksStatus, confirmMarks, uploadFile, sharedResults } from '../../components/competitions/live';
import { Dome, DomeType } from '../../theme/dome';
import { Fonts } from '../../theme';

const COMP = 'International Championships';
const N = DEMO_DEBRIEF_CATEGORIES.length;

function Frame({ navigation, children, bar, sub = COMP, couple = true }) {
  return (
    <CoupleTone on={couple}>
      <DomeScreen>
        <ScrollView contentContainerStyle={{ paddingBottom: BAR_SPACE + 10 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets showsVerticalScrollIndicator={false}>
          <CpHeader title="Add your marks" sub={sub} onBack={() => navigation?.goBack?.()} />
          {children}
        </ScrollView>
        {bar ? <BottomBar>{bar}</BottomBar> : null}
      </DomeScreen>
    </CoupleTone>
  );
}

export function MarksAddScreen({ navigation, route }) {
  const id = route?.params?.id;
  const { mode, comp } = useCompetition(id);
  const isLive = mode === 'live';
  const [link, setLink] = useState('');
  const [number, setNumber] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const n = isLive ? comp?.categoryCount || 0 : N;
  // Two dancers of the same competition (two couples) sent results that match:
  // her number is enough. She can still send her own (another sheet, a better one).
  const [shared, setShared] = useState(0);
  const [ownSheet, setOwnSheet] = useState(false);
  useEffect(() => {
    if (!isLive || !id) return undefined;
    let off = false;
    sharedResults(id).then((k) => { if (!off) setShared(k); });
    return () => { off = true; };
  }, [isLive, id]);
  const useShared = shared > 0 && !ownSheet;
  // The number on her back: results sheets often print numbers, not names.
  const coupleNumber = number.trim() || undefined;
  const findShared = () => {
    setError(null);
    navigation?.navigate?.('CompetitionMarksLoading', { id, shared: true, coupleNumber });
  };
  const findLink = () => {
    if (!isLive) { navigation?.navigate?.('CompetitionMarksLoading'); return; }
    const url = link.trim();
    if (!/^https?:\/\//i.test(url)) { setError('Paste the full link, starting with https://'); return; }
    setError(null);
    navigation?.navigate?.('CompetitionMarksLoading', { id, url, coupleNumber });
  };
  // Several PDFs at once: results are often one PDF per round (3 rounds, a
  // semi-final and a final = 5 PDFs). They are read together, as one document.
  const MAX_FILES = 10;
  const sendPdf = async () => {
    if (!isLive) { navigation?.navigate?.('CompetitionMarksLoading'); return; }
    try {
      const r = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true, multiple: true });
      if (r.canceled || !r.assets?.length) return;
      if (r.assets.length > MAX_FILES) { setError(`Send ${MAX_FILES} PDFs at most.`); return; }
      setBusy(true); setError(null);
      const paths = [];
      for (const a of r.assets) paths.push(await uploadFile(a.uri, 'pdf', 'application/pdf'));
      navigation?.navigate?.('CompetitionMarksLoading', { id, sourcePaths: paths, coupleNumber });
    } catch (e) {
      setError('Could not send the PDFs. Try again.');
    } finally { setBusy(false); }
  };
  // A photo of the results (a screenshot, the board at the venue). Saved as a
  // JPEG; the reader takes images up to 5 MB once encoded, so ~3.7 MB here.
  // Sent as octet-stream: the bucket allows it, and the server reads the type
  // from the file's extension.
  const sendPhoto = async () => {
    if (!isLive) { navigation?.navigate?.('CompetitionMarksLoading'); return; }
    try {
      const r = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'], allowsEditing: false, quality: 0.6, allowsMultipleSelection: true, selectionLimit: MAX_FILES, orderedSelection: true,
      });
      if (r.canceled || !r.assets?.length) return;
      if (r.assets.some((a) => a.fileSize && a.fileSize > 3_700_000)) { setError('A photo is too large. Send a screenshot of it instead.'); return; }
      setBusy(true); setError(null);
      const paths = [];
      for (const a of r.assets.slice(0, MAX_FILES)) {
        // Android may keep a screenshot as PNG: the extension must match the bytes.
        const mime = (a.mimeType || '').toLowerCase();
        const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
        paths.push(await uploadFile(a.uri, ext, 'application/octet-stream'));
      }
      navigation?.navigate?.('CompetitionMarksLoading', { id, sourcePaths: paths, coupleNumber });
    } catch (e) {
      setError('Could not send the photos. Try again.');
    } finally { setBusy(false); }
  };
  return (
    <Frame
      navigation={navigation}
      sub={isLive ? comp?.name : COMP}
      couple={isLive ? !!comp?.couple : true}
      bar={<GoldButton full height={52} label="Find my marks" onPress={busy ? undefined : useShared ? findShared : findLink} />}
    >
      {useShared ? (
        <>
          <Lead
            top={28}
            title="The results are already here"
            body={`Two dancers of this competition sent results that match. Give the number on your back and we find your marks in all ${n} ${n === 1 ? 'category' : 'categories'}. We ask you before saving anything.`}
          />
          <View style={m.block}>
            <Field label="Your number" value={number} onChangeText={(t) => setNumber(t.replace(/[^0-9]/g, '').slice(0, 5))} placeholder="142" keyboardType="number-pad" hint="Leave empty if not sure: we look for your name." />
            <TextAction label="Send the results myself" onPress={() => setOwnSheet(true)} />
          </View>
        </>
      ) : (
      <>
      <Lead
        top={28}
        title="Where are the results?"
        body={`Paste the link to the results page, or send the PDFs or photos. One link covers all ${n} ${n === 1 ? 'category' : 'categories'}. We find your lines and ask you before saving anything.`}
      />
      <View style={m.block}>
        {isLive ? (
          <Field label="Your number" value={number} onChangeText={(t) => setNumber(t.replace(/[^0-9]/g, '').slice(0, 5))} placeholder="142" keyboardType="number-pad" hint="The number on your back. Leave empty if not sure." />
        ) : null}
        <Field label="Results link" value={link} onChangeText={setLink} placeholder="https://" keyboardType="url" />
        <View style={m.or}>
          <View style={m.orLine} />
          <Text style={m.orTxt}>or</Text>
          <View style={m.orLine} />
        </View>
        <View style={m.files}>
          <GhostButton full height={52} label={busy ? 'Sending…' : 'Send PDFs'} icon={<DocIcon size={18} />} onPress={busy ? undefined : sendPdf} />
          <GhostButton full height={52} label={busy ? 'Sending…' : 'Send photos'} icon={<DocIcon size={18} />} onPress={busy ? undefined : sendPhoto} />
          <Text style={m.filesHint}>One per round is fine: pick them all at once (up to 10).</Text>
        </View>
        {error ? <Text style={m.error}>{error}</Text> : null}
      </View>
      </>
      )}
      {isLive ? (
        <View style={{ paddingTop: 18 }}>
          <TextAction label="Edit competition" icon={<EditIcon size={16} color={Dome.link} />} onPress={() => navigation?.navigate?.('CompetitionAdd', { id, edit: true })} />
        </View>
      ) : null}
    </Frame>
  );
}

// A ring that turns while the document is read, with the document inside.
function ReadingRing() {
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let loop;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) return;
      loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 1600, easing: Easing.linear, useNativeDriver: true }));
      loop.start();
    }).catch(() => {});
    return () => loop?.stop();
  }, [spin]);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const r = 58;
  const len = 2 * Math.PI * r;
  return (
    <View style={m.ring} accessibilityRole="progressbar" accessibilityLabel="Reading the results">
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ rotate }] }]}>
        <Svg width={124} height={124} viewBox="0 0 124 124">
          <Circle cx="62" cy="62" r={r} stroke="rgba(255,255,255,0.12)" strokeWidth={4} fill="none" />
          <Circle cx="62" cy="62" r={r} stroke={Dome.gold} strokeWidth={4} fill="none" strokeLinecap="round" strokeDasharray={[len * 0.62, len]} />
        </Svg>
      </Animated.View>
      <DocIcon size={30} />
    </View>
  );
}

export function MarksLoadingScreen({ navigation, route }) {
  const params = route?.params || {};
  const { mode, comp } = useCompetition(params.id);
  const isLive = mode === 'live';
  // Demo: moves on to the match after a moment (`hold` keeps it, for review).
  const hold = !!params.hold;
  const [failed, setFailed] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [retryNumber, setRetryNumber] = useState('');
  useEffect(() => {
    if (isLive) return undefined;
    if (hold) return undefined;
    const t = setTimeout(() => navigation?.replace?.('CompetitionMarksMatch'), 2600);
    return () => clearTimeout(t);
  }, [hold, navigation, isLive]);
  // Live: ask the server to read the document; poll while it is still reading.
  useEffect(() => {
    if (!isLive) return undefined;
    let off = false;
    let timer;
    const done = (r) => {
      if (off) return;
      if (r.status === 'found' && r.candidates?.length) {
        const bests = r.candidates.filter((c) => c.best);
        const allMatched = bests.length > 0 && new Set(bests.map((c) => c.category_id)).size === bests.length;
        navigation?.replace?.(allMatched ? 'CompetitionMarksMatch' : 'CompetitionMarksPick', { id: params.id, importId: r.import_id, candidates: r.candidates });
      } else {
        setNotFound(r.status !== 'failed');
        setFailed(r.status === 'failed' ? 'We could not read this document.' : params.shared ? 'We could not find you in the results other dancers sent.' : 'We could not find your lines in this document.');
      }
    };
    const poll = (importId, started) => {
      timer = setTimeout(async () => {
        try {
          const r = await marksStatus(importId);
          if (r.status === 'reading' && Date.now() - started < 5 * 60 * 1000) poll(importId, started);
          else if (r.status === 'reading') setFailed('This is taking too long. Try again later.');
          else done(r);
        } catch (e) { if (!off) setFailed('We could not read this document.'); }
      }, 5000);
    };
    findMarks(params.id, { url: params.url, sourcePath: params.sourcePath, sourcePaths: params.sourcePaths, coupleNumber: params.coupleNumber, shared: !!params.shared })
      .then((r) => (r.status === 'reading' ? poll(r.import_id, Date.now()) : done(r)))
      .catch(() => { if (!off) setFailed('We could not read this document.'); });
    return () => { off = true; clearTimeout(timer); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLive, params.id, params.url, params.sourcePath, (params.sourcePaths || []).join('|'), params.coupleNumber, params.shared]);
  const n = isLive ? comp?.categoryCount || 0 : N;
  const steps = [
    { done: true, label: 'Document opened' },
    { done: !isLive, label: isLive ? 'Finding your categories' : `${N} categories found` },
    { done: false, label: 'Finding your lines' },
  ];
  if (failed) {
    return (
      <Frame navigation={navigation} sub={comp?.name} couple={!!comp?.couple} bar={<GoldButton full height={52} label="Try another link, PDF or photo" onPress={() => navigation?.goBack?.()} />}>
        <Lead top={60} title="No marks saved" body={`${failed} Nothing was saved.`} />
        {notFound ? (
          // Sheets often print numbers only: with her number we can find her line.
          <View style={m.block}>
            <Field
              label="Your number"
              value={retryNumber}
              onChangeText={(t) => setRetryNumber(t.replace(/[^0-9]/g, '').slice(0, 5))}
              placeholder={params.coupleNumber || '142'}
              keyboardType="number-pad"
              hint={params.coupleNumber ? `We looked for number ${params.coupleNumber}. Check the number on your back.` : 'Results often show numbers, not names. Give us the number on your back and we look again.'}
            />
            <GhostButton
              full
              height={52}
              label={retryNumber ? `Look for number ${retryNumber}` : 'Look for my number'}
              onPress={retryNumber ? () => navigation?.replace?.('CompetitionMarksLoading', { id: params.id, url: params.url, sourcePath: params.sourcePath, sourcePaths: params.sourcePaths, shared: params.shared, coupleNumber: retryNumber }) : undefined}
            />
          </View>
        ) : null}
      </Frame>
    );
  }
  return (
    <Frame navigation={navigation} sub={isLive ? comp?.name : COMP} couple={isLive ? !!comp?.couple : true} bar={<TextAction label="Cancel" onPress={() => navigation?.goBack?.()} />}>
      <View style={m.loading}>
        <ReadingRing />
        <Lead top={40} title="Reading the results" body={isLive ? `Looking for you in your ${n} ${n === 1 ? 'category' : 'categories'}. This can take a minute.` : `Looking for number ${DEMO_NUMBER} in your ${N} categories. This takes a few seconds.`} />
        <View style={m.steps}>
          {steps.map((s) => (
            <View key={s.label} style={m.step}>
              {s.done ? <CheckIcon /> : <ClockIcon />}
              <Text style={[m.stepTxt, !s.done && { color: Dome.fg2 }]}>{s.label}</Text>
            </View>
          ))}
        </View>
      </View>
    </Frame>
  );
}

// Live: save the confirmed lines, then open the marks.
function useSave(navigation, id, importId) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const save = async (picks) => {
    setBusy(true); setError(null);
    try {
      await confirmMarks(importId, picks);
      competitionsChanged();
      // Everything after the competitions list leaves the stack (the debrief
      // she already did, add / loading / match): back from the marks returns
      // to the list of competitions (Alexandra, 2026-12-15).
      // Opened from Home (no list in the stack): the list goes in under the marks.
      const st = navigation?.getState?.();
      const list = st?.routes?.findIndex?.((r) => r.name === 'Competitions') ?? -1;
      const first = st?.routes?.findIndex?.((r) => /^Competition[A-Z]/.test(r.name)) ?? -1;
      const at = list >= 0 ? list + 1 : first;
      if (at > 0) {
        const routes = [...st.routes.slice(0, at), ...(list >= 0 ? [] : [{ name: 'Competitions' }]), { name: 'CompetitionMarks', params: { id } }];
        navigation.dispatch(CommonActions.reset({ ...st, routes, index: routes.length - 1 }));
      } else navigation?.navigate?.('CompetitionMarks', { id });
    } catch (e) { setError('Could not save your marks. Try again.'); }
    finally { setBusy(false); }
  };
  return { busy, error, save };
}

// Which of her categories a category of the sheet goes to. The reader guesses;
// she can change it (Westminster Cup 2026: a "Pre-Amateur" sheet was put in
// Intermediate when it was her Prechamp).
function CategoryChoice({ sheet, categories, value, onChange }) {
  if (!categories?.length) return null;
  return (
    <View style={m.choose} accessibilityRole="radiogroup" accessibilityLabel={`Results for ${sheet}: which of your categories?`}>
      <Text style={m.chooseCap}>{`On the sheet: ${sheet}`}</Text>
      <Text style={m.chooseQ}>Which of your categories is it?</Text>
      <View style={m.chooseRow}>
        {categories.map((k) => {
          const on = k.id === value;
          return (
            <TouchableOpacity key={k.id} onPress={() => onChange(k.id)} activeOpacity={0.75} accessibilityRole="radio" accessibilityState={{ selected: on }} style={[m.chip, on ? m.chipOn : m.chipOff]}>
              <Text style={[m.chipTxt, on && m.chipTxtOn]}>{k.name}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

export function MarksMatchScreen({ navigation, route }) {
  const params = route?.params || {};
  const mode = useCompetitionsMode();
  const isLive = mode === 'live';
  const { comp } = useCompetition(params.id);
  const bests = isLive ? (params.candidates || []).filter((c) => c.best) : [];
  const number = isLive ? bests[0]?.couple_number || '' : DEMO_NUMBER;
  const names = isLive ? bests[0]?.names || '' : `${DEMO_PARTNER.name} & ${DEMO_DANCER.name}`;
  const n = isLive ? comp?.categoryCount || bests.length : N;
  const found = isLive ? bests.length : N;
  const { busy, error, save } = useSave(navigation, params.id, params.importId);
  const [chosen, setChosen] = useState({});
  const catOf = (c) => chosen[c.key] || c.category_id;
  const [clash, setClash] = useState(null);
  const yes = () => {
    if (!isLive) { navigation?.navigate?.('CompetitionMarks'); return; }
    const picks = bests.map((c) => ({ key: c.key, category_id: catOf(c) }));
    if (picks.some((p) => !p.category_id)) { setClash('Choose the category for each result.'); return; }
    if (new Set(picks.map((p) => p.category_id)).size !== picks.length) { setClash('Two results can’t go to the same category.'); return; }
    setClash(null);
    save(picks);
  };
  const sub = found === n ? `Found in all ${n} of your categories` : `Found in ${found} of your ${n} categories`;
  return (
    <Frame
      navigation={navigation}
      sub={isLive ? comp?.name : COMP}
      couple={isLive ? !!comp?.couple : true}
      bar={(
        <>
          <GoldButton full height={52} label="Yes, save my marks" onPress={busy ? undefined : yes} />
          <TextAction label="Not me, show other lines" onPress={() => navigation?.navigate?.('CompetitionMarksPick', isLive ? params : undefined)} />
        </>
      )}
    >
      <Lead top={28} title="Is this you?" />
      <CpCard tone="warm" style={{ marginTop: 22 }} contentStyle={m.match} accessibilityLabel={`Number ${number}, ${names}. ${sub}`}>
        <Text style={m.matchCap}>NUMBER</Text>
        <Text style={m.matchNum} allowFontScaling={false}>{number}</Text>
        <Text style={m.matchNames}>{names}</Text>
        <Text style={m.matchSub}>{sub}</Text>
      </CpCard>
      {isLive ? bests.map((c) => (
        <CategoryChoice key={c.key} sheet={c.category} categories={comp?.categories} value={catOf(c)} onChange={(cid) => setChosen((x) => ({ ...x, [c.key]: cid }))} />
      )) : null}
      <IconLine small icon={<LockIcon />} style={m.note}>Nothing is saved until you confirm.</IconLine>
      {clash || error ? <Text style={[m.error, { paddingHorizontal: Dome.textSide }]}>{clash || error}</Text> : null}
    </Frame>
  );
}

export function MarksPickScreen({ navigation, route }) {
  const params = route?.params || {};
  const mode = useCompetitionsMode();
  const isLive = mode === 'live';
  const { comp } = useCompetition(params.id);
  const [picked, setPicked] = useState(0);
  const [pickedCat, setPickedCat] = useState({});
  const { busy, error, save } = useSave(navigation, params.id, params.importId);
  // Live: every candidate line, one is chosen (a category at a time).
  const cands = isLive ? params.candidates || [] : [];
  const lines = isLive
    ? cands.map((c) => ({ number: c.couple_number || '—', names: c.names, result: [c.place_label, c.round_reached].filter(Boolean).join(' · '), category: c.category, key: c.key, category_id: c.category_id }))
    : DEMO_LOOKALIKES;
  const cat = isLive ? lines[picked]?.category || '' : DEMO_DEBRIEF_CATEGORIES[0].name;
  const choose = () => {
    if (!isLive) { navigation?.navigate?.('CompetitionMarks'); return; }
    const l = lines[picked];
    const cid = l ? pickedCat[l.key] || l.category_id : null;
    if (l && cid) save([{ key: l.key, category_id: cid }]);
  };
  return (
    <Frame
      navigation={navigation}
      sub={isLive ? comp?.name : COMP}
      couple={isLive ? !!comp?.couple : true}
      bar={(
        <>
          <GoldButton full height={52} label="This is me" onPress={busy ? undefined : choose} disabled={!lines.length} />
          <TextAction label="None of these" onPress={() => navigation?.goBack?.()} />
        </>
      )}
    >
      <Lead
        top={28}
        title="Which one is you?"
        body={isLive ? `${lines.length} ${lines.length === 1 ? 'line could' : 'lines could'} be yours. Nothing is saved until you choose.` : `In ${cat}, ${DEMO_LOOKALIKES.length} lines could be yours. Your ${N - 1} other categories matched.`}
      />
      {error ? <Text style={[m.error, { paddingHorizontal: Dome.textSide, paddingTop: 10 }]}>{error}</Text> : null}
      <View style={m.picks} accessibilityRole="radiogroup">
        {lines.map((l, i) => {
          const on = i === picked;
          return (
            <CpCard
              key={l.key || l.number}
              style={{ marginHorizontal: 0 }}
              outline={on ? '#FFFFFF' : null}
              onPress={() => setPicked(i)}
              contentStyle={m.pick}
              accessibilityLabel={`Number ${l.number}, ${l.names}, ${l.result}${on ? ', selected' : ''}`}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={m.pickCap} numberOfLines={2}>{`Number ${l.number} · ${l.category || cat}`}</Text>
                <Text style={m.pickNames}>{l.names}</Text>
                <Text style={m.pickRes}>{l.result}</Text>
              </View>
              <View style={[m.radio, on && m.radioOn]}>{on ? <View style={m.radioDot} /> : null}</View>
            </CpCard>
          );
        })}
      </View>
      {isLive && lines[picked] ? (
        <CategoryChoice
          sheet={lines[picked].category}
          categories={comp?.categories}
          value={pickedCat[lines[picked].key] || lines[picked].category_id}
          onChange={(cid) => setPickedCat((x) => ({ ...x, [lines[picked].key]: cid }))}
        />
      ) : null}
    </Frame>
  );
}

const m = StyleSheet.create({
  block: { paddingTop: 26, paddingHorizontal: Dome.side, gap: 18 },
  or: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  files: { gap: 10 },
  filesHint: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 18, color: Dome.fg2, textAlign: 'center' },
  orLine: { flex: 1, height: 1, backgroundColor: 'rgba(255,255,255,0.13)' },
  orTxt: { fontFamily: Fonts.regular, fontSize: 14, color: Dome.fg2 },
  loading: { paddingTop: 110, alignItems: 'stretch' },
  ring: { alignSelf: 'center', width: 124, height: 124, alignItems: 'center', justifyContent: 'center' },
  steps: { alignSelf: 'center', marginTop: 26, gap: 12 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  stepTxt: { fontFamily: Fonts.regular, fontSize: 16, color: Dome.link },
  match: { alignItems: 'center', paddingVertical: 26, paddingHorizontal: 20 },
  matchCap: { fontFamily: Fonts.regular, fontSize: 13, letterSpacing: 1.5, color: Dome.fg2 },
  matchNum: { marginTop: 4, fontFamily: DomeType.numeric, fontSize: 52, lineHeight: 62, letterSpacing: -2, color: Dome.fg1 },
  matchNames: { marginTop: 6, fontFamily: Fonts.medium, fontSize: 18, lineHeight: 23, color: Dome.fg1, textAlign: 'center' },
  matchSub: { marginTop: 6, fontFamily: Fonts.regular, fontSize: 15, color: Dome.link, textAlign: 'center' },
  note: { paddingTop: 16, paddingHorizontal: Dome.textSide, gap: 10 },
  choose: { paddingTop: 22, paddingHorizontal: Dome.side, gap: 8 },
  chooseCap: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  chooseQ: { fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1 },
  chooseRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 4 },
  chip: { minHeight: 44, paddingHorizontal: 16, paddingVertical: 6, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  chipOff: { backgroundColor: 'rgba(255,255,255,0.04)', borderColor: 'rgba(255,255,255,0.2)' },
  chipTxt: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  chipTxtOn: { fontFamily: Fonts.medium, color: '#000000' },
  picks: { paddingTop: 22, paddingHorizontal: Dome.side, gap: 12 },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 18, paddingLeft: 20, paddingRight: 18 },
  pickCap: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  pickNames: { marginTop: 3, fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1 },
  pickRes: { marginTop: 4, fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  radio: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.5)', alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderWidth: 2.5, borderColor: '#FFFFFF' },
  radioDot: { width: 13, height: 13, borderRadius: 7, backgroundColor: '#FFFFFF' },
  error: { fontFamily: Fonts.regular, fontSize: 13.5, color: '#FF8F80' },
});
