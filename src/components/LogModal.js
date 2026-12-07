import React, { useState, useRef, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Alert,
  Animated,
  PanResponder,
} from 'react-native';
import Slider from '@react-native-community/slider';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Fonts } from '../theme';
import { Dome } from '../theme/dome';
import { GoldButton, GhostButton } from './dome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { supabase } from '../services/supabase/client';
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';

const LATIN_DANCES    = ['Cha Cha', 'Samba', 'Rumba', 'Paso Doble', 'Jive'];
const STANDARD_DANCES = ['Waltz', 'Tango', 'V. Waltz', 'Foxtrot', 'Quickstep'];

const DANCE_ABBR = {
  'Cha Cha':    'CCC',
  'Samba':      'S',
  'Rumba':      'R',
  'Paso Doble': 'PD',
  'Jive':       'J',
  'Waltz':      'W',
  'Tango':      'T',
  'V. Waltz':   'VW',
  'Foxtrot':    'F',
  'Quickstep':  'Q',
};

function getDancesForStyle(danceStyle) {
  const ds = (danceStyle || '').toLowerCase();
  if (ds.includes('latin') && !ds.includes('ballroom') && !ds.includes('standard')) return LATIN_DANCES;
  if ((ds.includes('ballroom') || ds.includes('standard')) && !ds.includes('latin')) return STANDARD_DANCES;
  return [...LATIN_DANCES, ...STANDARD_DANCES];
}

// ─── Whisper transcription ────────────────────────────────────────────────────

const WHISPER_PROMPT =
  'You are transcribing a personal voice note recorded by a DanceSport student after a private lesson. ' +
  'The student is summarising what they learned and what they need to practice. They may mention key points covered during the lesson, specific things to work on before the next class, and drills or exercises given by their coach. ' +
  'Your only job is to produce a clean, verbatim transcript. Do not summarise, interpret, rewrite, or restructure anything. ' +
  'Cleaning rules: Remove filler sounds: "uh", "uhh", "um", "mhh", "hmm", "err", and similar hesitation sounds. Remove only when they carry no meaning. Do not remove repeated words if the student clearly meant to repeat them. Do not add punctuation that was not implied by natural speech pauses. Do not capitalise words mid-sentence unless they are proper nouns or dance names. ' +
  'Domain rules: This is a DanceSport context — Latin and Ballroom. Always prefer DanceSport terminology over common English words when there is ambiguity. Accurately transcribe step names, technique terms, and coaching cues exactly as spoken. Preserve timing counts exactly as spoken (e.g. "one two three, cha-cha-cha, quick quick slow"). Do not autocorrect or normalise dance vocabulary. ' +
  'Latin dances: Cha Cha, Samba, Rumba, Paso Doble, Jive. Ballroom dances: Waltz, Tango, Viennese Waltz, Foxtrot, Quickstep. ' +
  'Common terms: Cuban motion, CBM, CBMP, frame, connection, contra body, line of dance, diagonal wall, centre, New York, Alemana, Fan, Natural Turn, Reverse Turn, spot turn, shoulder to shoulder. ' +
  'Output: plain text only, one paragraph per natural topic shift, no headers, no bullet points, no timestamps, no added commentary.';

// Whisper transcription via the server-side proxy at
// supabase/functions/whisper-transcribe. The OpenAI key stays server-side
// and every call lands in ai_call_logs for cost tracking.
async function transcribeAudio(uri) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('NO_AUTH_SESSION');
  const formData = new FormData();
  formData.append('file', { uri, type: 'audio/m4a', name: 'recording.m4a' });
  formData.append('prompt', WHISPER_PROMPT);
  const url = `${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/whisper-transcribe`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}` },
    body: formData,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Whisper ${res.status}: ${body}`);
  }
  const data = await res.json();
  return data.text || '';
}

// ─── Mic button ───────────────────────────────────────────────────────────────

function MicButton({ targetSetter }) {
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  async function startRecording() {
    try {
      const { granted } = await AudioModule.requestRecordingPermissionsAsync();
      if (!granted) {
        Alert.alert('Microphone permission denied', 'Go to Settings → InBetween → allow Microphone.');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setRecording(true);
    } catch (e) {
      console.warn('[MicButton] startRecording error:', e);
      Alert.alert('Recording error', e.message);
    }
  }

  async function stopRecording() {
    if (!recorder.isRecording) return;
    setRecording(false);
    setTranscribing(true);
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) throw new Error('No audio file recorded');
      const text = await transcribeAudio(uri);
      if (text) targetSetter((prev) => (prev ? prev + ' ' : '') + text);
    } catch (e) {
      console.warn('[MicButton] stopRecording error:', e);
      if (e.message === 'NO_AUTH_SESSION') {
        Alert.alert('Not signed in', 'Sign in to transcribe voice notes.');
      } else {
        Alert.alert('Transcription failed', e.message);
      }
    } finally {
      // Tear down the audio session so a 2nd tap of the mic on this screen
      // (or playback in another component) isn't blocked by a still-active
      // recording session. Without this, on iOS prepareToRecordAsync()
      // throws on the next attempt and the mic silently fails.
      try {
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
        });
      } catch {}
      setTranscribing(false);
    }
  }

  return (
    <TouchableOpacity
      style={[styles.micBtn, recording && styles.micBtnActive]}
      onPress={recording ? stopRecording : startRecording}
      activeOpacity={0.7}
      disabled={transcribing}
      accessibilityRole="button"
      accessibilityLabel={recording ? 'Stop recording' : 'Dictate'}
    >
      {transcribing
        ? <ActivityIndicator size="small" color={Dome.fg2} />
        : <Ionicons name={recording ? 'stop-circle' : 'mic'} size={18} color={recording ? Dome.danger : Dome.fg2} />
      }
    </TouchableOpacity>
  );
}

// ─── Input with embedded mic ──────────────────────────────────────────────────

function VoiceInput({ value, onChangeText, placeholder, numberOfLines = 3, style }) {
  return (
    <View style={[styles.voiceInputWrap, style]}>
      <TextInput
        style={[styles.filledInput, { paddingRight: 44 }]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={Dome.muted}
        multiline
        numberOfLines={numberOfLines}
        textAlignVertical="top"
      />
      <View style={styles.micOverlay}>
        <MicButton targetSetter={onChangeText} />
      </View>
    </View>
  );
}

// ─── Urgency slider ───────────────────────────────────────────────────────────

function urgencyColor(v) {
  if (v <= 2) return '#A8D5A2';
  if (v <= 4) return '#F4D03F';
  if (v <= 6) return '#F0A500';
  if (v <= 8) return '#E87C3E';
  return '#E84040';
}

function UrgencySlider({ value, onChange }) {
  return (
    <View style={styles.sliderWrap}>
      <Slider
        style={styles.slider}
        minimumValue={1}
        maximumValue={10}
        step={1}
        value={value}
        onValueChange={onChange}
        minimumTrackTintColor={urgencyColor(value)}
        maximumTrackTintColor="rgba(255,255,255,0.16)"
        thumbTintColor={urgencyColor(value)}
      />
    </View>
  );
}

// ─── Date button ──────────────────────────────────────────────────────────────

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDateLabel(date) {
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return 'Today';
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return `${MONTHS_SHORT[date.getMonth()]} ${date.getDate()}`;
}

// ─── Pill toggle (Private / Group) ───────────────────────────────────────────

function PillToggle({ options, value, onChange }) {
  return (
    <View style={styles.pillToggleRow}>
      {options.map((opt) => (
        <TouchableOpacity
          key={opt.value}
          style={[styles.pillToggleItem, value === opt.value && styles.pillToggleItemActive]}
          onPress={() => onChange(opt.value)}
          activeOpacity={0.7}
        >
          <Text style={[styles.pillToggleText, value === opt.value && styles.pillToggleTextActive]}>
            {opt.label}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

// ─── Dance selector (multi-select) ───────────────────────────────────────────

function DanceSelector({ dances, values, onChange }) {
  function toggle(d) {
    if (values.includes(d)) onChange(values.filter(x => x !== d));
    else onChange([...values, d]);
  }
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.danceScroll}
      contentContainerStyle={styles.danceScrollContent}
    >
      {dances.map((d) => {
        const active = values.includes(d);
        return (
          <TouchableOpacity
            key={d}
            style={[styles.dancePill, active && styles.dancePillActive]}
            onPress={() => toggle(d)}
            activeOpacity={0.7}
          >
            <Text style={[styles.dancePillText, active && styles.dancePillTextActive]}>{d}</Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

// ─── Main modal ───────────────────────────────────────────────────────────────

export default function LogModal({ visible, onClose, onSubmitted, initialDraft }) {
  // Content fields
  const [step, setStep]                     = useState(1);
  const [class_summary, setClassSummary]          = useState('');
  const [practicePoint1, setPracticePoint1] = useState('');
  const [priorityScore1, setPriorityScore1] = useState(5);
  const [showDrill, setShowDrill]           = useState(false);
  const [drill, setDrill]                   = useState('');
  const [showSecond, setShowSecond]         = useState(false);
  const [practicePoint2, setPracticePoint2] = useState('');
  const [priorityScore2, setPriorityScore2] = useState(5);
  const [showDrill2, setShowDrill2]         = useState(false);
  const [drill2, setDrill2]                 = useState('');

  // Class metadata
  const [lessonType, setLessonType]           = useState('private');
  const [selectedDances, setSelectedDances]   = useState([]);
  const [teacherName, setTeacherName]         = useState('');
  const [teacherEditing, setTeacherEditing]   = useState(false);
  const [teacherSuggestions, setTeacherSuggestions] = useState([]);
  const searchTimeout = useRef(null);

  // Profile-loaded
  const [linkedCoachName, setLinkedCoachName] = useState(null);
  const [availableDances, setAvailableDances] = useState([...LATIN_DANCES, ...STANDARD_DANCES]);

  // Date / UI
  const [classDate, setClassDate]           = useState(new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [submitting, setSubmitting]         = useState(false);
  const [error, setError]                   = useState('');
  const [hasScrolled, setHasScrolled]       = useState(false);

  // Clear any pending teacher search on unmount
  useEffect(() => {
    return () => { if (searchTimeout.current) clearTimeout(searchTimeout.current); };
  }, []);

  // Load user profile once when modal opens. The async chain has multiple
  // awaits — if the user dismisses the modal before they all resolve, the
  // setState calls below would land on an unmounted (or now-hidden) modal
  // and stomp on a freshly-opened one. The `cancelled` guard short-circuits
  // them.
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    (async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (cancelled || !user) return;

        const { data: profile, error: profileErr } = await supabase
          .from('users')
          .select('dance_style, latin_coach_id, ballroom_coach_id, latinCoach:latin_coach_id(name), ballroomCoach:ballroom_coach_id(name)')
          .eq('id', user.id)
          .single();
        if (cancelled) return;

        if (profileErr) console.warn('[LogModal] profile fetch error:', profileErr.message);

        setAvailableDances(getDancesForStyle(profile?.dance_style));

        const latinName =
          (Array.isArray(profile?.latinCoach) ? profile.latinCoach[0]?.name : profile?.latinCoach?.name) || null;
        const ballroomName =
          (Array.isArray(profile?.ballroomCoach) ? profile.ballroomCoach[0]?.name : profile?.ballroomCoach?.name) || null;

        let defaultCoachName = null;
        const { data: lastClass } = await supabase
          .from('class_inputs')
          .select('dance')
          .eq('user_id', user.id)
          .not('is_deleted', 'is', true)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (cancelled) return;

        if (lastClass?.dance?.length > 0) {
          const lastWasLatin = lastClass.dance.some(d => LATIN_DANCES.includes(d));
          defaultCoachName = lastWasLatin ? ballroomName : latinName;
        }
        defaultCoachName = defaultCoachName ?? latinName ?? ballroomName;

        if (!cancelled && defaultCoachName) {
          setLinkedCoachName(defaultCoachName);
          setTeacherName(defaultCoachName);
          setTeacherEditing(false);
        }
      } catch (e) {
        if (!cancelled) console.warn('[LogModal] profile load error:', e);
      }
    })();
    return () => { cancelled = true; };
  }, [visible]);

  // Pre-fill form state when retrying a failed draft
  useEffect(() => {
    if (!visible || !initialDraft) return;
    setClassSummary(initialDraft.class_summary || '');
    setPracticePoint1(initialDraft.practicePoint1 || '');
    setPriorityScore1(initialDraft.priorityScore1 ?? 5);
    setShowDrill(!!initialDraft.showDrill);
    setDrill(initialDraft.drill || '');
    setShowSecond(!!initialDraft.showSecond);
    setPracticePoint2(initialDraft.practicePoint2 || '');
    setPriorityScore2(initialDraft.priorityScore2 ?? 5);
    setShowDrill2(!!initialDraft.showDrill2);
    setDrill2(initialDraft.drill2 || '');
    setLessonType(initialDraft.lessonType || 'private');
    setSelectedDances(initialDraft.selectedDances || []);
    if (initialDraft.teacherName) {
      setTeacherName(initialDraft.teacherName);
      setTeacherEditing(false);
    }
    if (initialDraft.createdAt) setClassDate(new Date(initialDraft.createdAt));
  }, [visible, initialDraft]);

  const translateY  = useRef(new Animated.Value(0)).current;
  const scrollViewRef = useRef(null);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => g.dy > 5 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_, g) => { if (g.dy > 0) translateY.setValue(g.dy); },
      onPanResponderRelease: (_, g) => {
        if (g.dy > 120 || g.vy > 0.5) {
          Animated.timing(translateY, { toValue: 800, duration: 200, useNativeDriver: true }).start(() => {
            translateY.setValue(0);
            handleClose();
          });
        } else {
          Animated.spring(translateY, { toValue: 0, useNativeDriver: true }).start();
        }
      },
    })
  ).current;

  // Slide the sheet up on open (the Modal's "fade" handles the backdrop).
  // translateY is otherwise driven by the drag-to-dismiss panResponder.
  useEffect(() => {
    if (visible) {
      translateY.setValue(800);
      Animated.timing(translateY, { toValue: 0, duration: 320, useNativeDriver: true }).start();
    }
  }, [visible]);

  const hasInput = class_summary.trim().length > 0 || practicePoint1.trim().length > 0 || practicePoint2.trim().length > 0;

  function reset() {
    setStep(1);
    setClassSummary('');
    setPracticePoint1('');
    setPriorityScore1(5);
    setShowDrill(false);
    setDrill('');
    setShowSecond(false);
    setPracticePoint2('');
    setPriorityScore2(5);
    setShowDrill2(false);
    setDrill2('');
    setLessonType('private');
    setSelectedDances([]);
    setTeacherName(linkedCoachName || '');
    setTeacherEditing(!linkedCoachName);
    setTeacherSuggestions([]);
    setClassDate(new Date());
    setHasScrolled(false);
    setShowDatePicker(false);
    setSubmitting(false);
    setError('');
  }

  function handleClose() {
    if (hasInput) {
      Alert.alert(
        'Discard changes?',
        'You have unsaved data. If you leave, it will be lost.',
        [
          { text: 'Keep editing', style: 'cancel' },
          { text: 'Discard', style: 'destructive', onPress: () => { reset(); onClose(); } },
        ]
      );
    } else {
      reset();
      onClose();
    }
  }

  function handleNext() {
    if (!practicePoint1.trim()) {
      setError('Please describe what you worked on.');
      return;
    }
    setError('');
    setStep(2);
  }

  function handleSubmit() {
    setError('');
    const now = new Date(classDate);
    const current = new Date();
    now.setHours(current.getHours(), current.getMinutes(), current.getSeconds(), 0);
    const createdAt = now.toISOString();

    const draft = {
      _pendingId:
        initialDraft?._pendingId ||
        `pending_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      class_summary,
      practicePoint1,
      priorityScore1,
      showDrill,
      drill,
      showSecond,
      practicePoint2,
      priorityScore2,
      showDrill2,
      drill2,
      lessonType,
      selectedDances,
      teacherName,
      createdAt,
    };

    reset();
    onSubmitted(draft);
  }

  function handleTeacherChange(text) {
    setTeacherName(text);
    // Stay in edit mode while typing. teacherEditing starts false, so without
    // this the first keystroke makes teacherName non-empty while editing is
    // still false → the `!teacherEditing && teacherName` chip condition fires
    // and commits the single letter as a "teacher" chip.
    setTeacherEditing(true);
    setTeacherSuggestions([]);
    if (searchTimeout.current) clearTimeout(searchTimeout.current);
    if (!text.trim() || text.trim().length < 2) return;
    searchTimeout.current = setTimeout(async () => {
      try {
        const { data } = await supabase
          .from('coach_directory')
          .select('id, name')
          .ilike('name', `%${text.trim()}%`)
          .limit(5);
        setTeacherSuggestions(data || []);
      } catch {}
    }, 300);
  }

  // A teacher outside the app (Amy, who teaches Sadie and Sanna Latin) is not in
  // the list, and a typed name used to stay loose text — nothing said it would
  // be kept, so dancers took it for refused and left the coach pre-filled.
  // The typed name is offered as a choice of its own, and Done keeps it too.
  const typedTeacher = teacherName.trim();
  const useTypedTeacher = teacherEditing && typedTeacher.length >= 2 &&
    !teacherSuggestions.some((s) => (s.name || '').trim().toLowerCase() === typedTeacher.toLowerCase());

  function selectSuggestion(name) {
    setTeacherName(name);
    setTeacherSuggestions([]);
    setTeacherEditing(false);
  }

  function confirmRemoveDrill(value, onConfirm) {
    if (value.trim()) {
      const preview = value.trim();
      Alert.alert(
        'Remove drill?',
        `Are you sure you want to delete "${preview.slice(0, 60)}${preview.length > 60 ? '…' : ''}"?`,
        [
          { text: 'Keep it', style: 'cancel' },
          { text: 'Delete', style: 'destructive', onPress: onConfirm },
        ]
      );
    } else {
      onConfirm();
    }
  }

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={handleClose}>
      <View style={styles.overlay}>
        <KeyboardAvoidingView behavior="padding" style={styles.kvContainer}>
          <Animated.View style={[styles.sheet, { transform: [{ translateY }] }]}>

            {/* ── Header ─────────────────────────────────────────── */}
            <View style={styles.sheetHeader} {...panResponder.panHandlers}>
              <View style={styles.handle} />
              <View style={styles.headerRow}>
                <View>
                  <Text style={styles.headerTitle}>Log a lesson</Text>
                  <Text style={styles.headerStep}>Step {step} of 2</Text>
                </View>
                <TouchableOpacity onPress={handleClose} style={styles.closeBtn} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityRole="button" accessibilityLabel="Close">
                  <Ionicons name="close" size={20} color={Dome.fg1} />
                </TouchableOpacity>
              </View>
            </View>

            <ScrollView
              ref={scrollViewRef}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.body}
              showsVerticalScrollIndicator={false}
              scrollEventThrottle={16}
              onScroll={e => { if (!hasScrolled && e.nativeEvent.contentOffset.y > 60) setHasScrolled(true); }}
              style={{ flex: 1 }}
            >
              {step === 1 ? (
                <>
                  {/* ── Class details ─────────────────────────────── */}
                  <Text style={styles.sectionTitle}>Lesson details</Text>
                  <View style={styles.metaCard}>

                    {/* Type */}
                    <View style={styles.metaRow}>
                      <Text style={styles.metaLabel}>Type</Text>
                      <PillToggle
                        options={[
                          { label: 'Private', value: 'private' },
                          { label: 'Group', value: 'group' },
                        ]}
                        value={lessonType}
                        onChange={setLessonType}
                      />
                    </View>

                    <View style={styles.metaDivider} />

                    {/* Teacher */}
                    <View>
                      <View style={styles.metaRow}>
                        <Text style={styles.metaLabel} numberOfLines={1}>Teacher</Text>
                        {!teacherEditing && teacherName ? (
                          <View style={styles.teacherChip}>
                            <Text style={styles.teacherChipText}>{teacherName}</Text>
                            <TouchableOpacity
                              onPress={() => { setTeacherName(''); setTeacherEditing(true); setTeacherSuggestions([]); }}
                              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                              style={styles.teacherClear}
                            >
                              <Text style={styles.teacherClearText}>✕</Text>
                            </TouchableOpacity>
                          </View>
                        ) : (
                          <View style={styles.teacherInputWrap}>
                            <TextInput
                              style={styles.teacherInput}
                              value={teacherName}
                              onChangeText={handleTeacherChange}
                              onBlur={() => setTimeout(() => setTeacherSuggestions([]), 150)}
                              onSubmitEditing={() => { if (teacherName.trim()) selectSuggestion(teacherName.trim()); }}
                              placeholder="Search or type a name…"
                              placeholderTextColor={Dome.muted}
                              returnKeyType="done"
                              autoFocus={teacherEditing}
                            />
                          </View>
                        )}
                      </View>
                      {teacherEditing && (teacherSuggestions.length > 0 || useTypedTeacher) && (
                        <View style={styles.suggestionBox}>
                          {teacherSuggestions.map((s) => (
                            <TouchableOpacity
                              key={s.id}
                              style={styles.suggestionItem}
                              onPress={() => selectSuggestion(s.name)}
                              activeOpacity={0.7}
                            >
                              <Text style={styles.suggestionText}>{s.name}</Text>
                            </TouchableOpacity>
                          ))}
                          {useTypedTeacher && (
                            <TouchableOpacity
                              style={styles.suggestionItem}
                              onPress={() => selectSuggestion(typedTeacher)}
                              activeOpacity={0.7}
                            >
                              <Text style={styles.suggestionText}>Use “{typedTeacher}”</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      )}
                    </View>

                    <View style={styles.metaDivider} />

                    {/* Dance */}
                    <View>
                      <View style={[styles.metaRow, { marginBottom: 10 }]}>
                        <Text style={styles.metaLabel}>Dance</Text>
                        {selectedDances.length > 0
                          ? <Text style={styles.metaValueSelected}>{selectedDances.map(d => DANCE_ABBR[d] ?? d).join(' · ')}</Text>
                          : <Text style={styles.metaValuePlaceholder}>Optional</Text>
                        }
                      </View>
                      <DanceSelector
                        dances={availableDances}
                        values={selectedDances}
                        onChange={setSelectedDances}
                      />
                    </View>
                  </View>

                  {/* ── Class Summary ─────────────────────────────── */}
                  <Text style={styles.sectionTitleBold}>Lesson summary</Text>
                  <VoiceInput
                    value={class_summary}
                    onChangeText={setClassSummary}
                    placeholder="What did you work on in this lesson?"
                  />

                  {/* ── Focus 1 ───────────────────────────────────── */}
                  <View style={styles.focusHeader}>
                    <View style={styles.focusBadge}><Text style={styles.focusBadgeText}>01</Text></View>
                    <Text style={styles.focusTitle}>Focus point</Text>
                  </View>
                  <VoiceInput
                    value={practicePoint1}
                    onChangeText={setPracticePoint1}
                    placeholder="What do you need to work on?"
                  />
                  <View style={styles.urgencyRow}>
                    <Text style={styles.urgencyLabel}>Urgency</Text>
                    <Text style={styles.urgencyBadge}>{priorityScore1}/10</Text>
                  </View>
                  <UrgencySlider value={priorityScore1} onChange={setPriorityScore1} />

                  {showDrill ? (
                    <>
                      <View style={styles.removableHeader}>
                        <Text style={styles.removableLabel}>Drill</Text>
                        <TouchableOpacity
                          onPress={() => confirmRemoveDrill(drill, () => { setShowDrill(false); setDrill(''); })}
                          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        >
                          <Text style={styles.removableX}>− Remove</Text>
                        </TouchableOpacity>
                      </View>
                      <VoiceInput
                        value={drill}
                        onChangeText={setDrill}
                        placeholder="Describe the drill…"
                        numberOfLines={2}
                        style={{ marginBottom: 4 }}
                      />
                    </>
                  ) : (
                    <TouchableOpacity style={styles.addLink} onPress={() => setShowDrill(true)} activeOpacity={0.6}>
                      <Text style={styles.addLinkText}>+ Add a drill</Text>
                    </TouchableOpacity>
                  )}

                  {/* ── Focus 2 ───────────────────────────────────── */}
                  {showSecond ? (
                    <>
                      <View style={[styles.focusHeader, { marginTop: 8 }]}>
                        <View style={styles.focusBadge}><Text style={styles.focusBadgeText}>02</Text></View>
                        <Text style={styles.focusTitle}>Second focus point</Text>
                        <TouchableOpacity
                          style={styles.removeBlock}
                          onPress={() => {
                            const hasContent = practicePoint2.trim() || drill2.trim();
                            if (hasContent) {
                              const preview = practicePoint2.trim() || drill2.trim();
                              Alert.alert(
                                'Remove second focus?',
                                `Are you sure you want to delete "${preview.slice(0, 60)}${preview.length > 60 ? '…' : ''}"?`,
                                [
                                  { text: 'Keep it', style: 'cancel' },
                                  { text: 'Delete', style: 'destructive', onPress: () => { setShowSecond(false); setPracticePoint2(''); setPriorityScore2(5); setShowDrill2(false); setDrill2(''); } },
                                ]
                              );
                            } else {
                              setShowSecond(false);
                              setPracticePoint2('');
                              setPriorityScore2(5);
                              setShowDrill2(false);
                              setDrill2('');
                            }
                          }}
                          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        >
                          <Text style={styles.removableX}>− Remove</Text>
                        </TouchableOpacity>
                      </View>
                      <VoiceInput
                        value={practicePoint2}
                        onChangeText={setPracticePoint2}
                        placeholder="What else do you need to work on?"
                      />
                      <View style={styles.urgencyRow}>
                        <Text style={styles.urgencyLabel}>Urgency</Text>
                        <Text style={styles.urgencyBadge}>{priorityScore2}/10</Text>
                      </View>
                      <UrgencySlider value={priorityScore2} onChange={setPriorityScore2} />

                      {showDrill2 ? (
                        <>
                          <View style={styles.removableHeader}>
                            <Text style={styles.removableLabel}>Drill</Text>
                            <TouchableOpacity
                              onPress={() => confirmRemoveDrill(drill2, () => { setShowDrill2(false); setDrill2(''); })}
                              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                            >
                              <Text style={styles.removableX}>− Remove</Text>
                            </TouchableOpacity>
                          </View>
                          <VoiceInput
                            value={drill2}
                            onChangeText={setDrill2}
                            placeholder="Describe the drill…"
                            numberOfLines={2}
                            style={{ marginBottom: 4 }}
                          />
                        </>
                      ) : (
                        <TouchableOpacity style={styles.addLink} onPress={() => setShowDrill2(true)} activeOpacity={0.6}>
                          <Text style={styles.addLinkText}>+ Add a drill</Text>
                        </TouchableOpacity>
                      )}
                    </>
                  ) : (
                    <TouchableOpacity style={[styles.addLink, { marginTop: 4 }]} onPress={() => setShowSecond(true)} activeOpacity={0.6}>
                      <Text style={styles.addLinkText}>+ Add a second focus point</Text>
                    </TouchableOpacity>
                  )}

                  {/* ── Date ──────────────────────────────────────── */}
                  <View style={styles.dateSeparator} />
                  <TouchableOpacity style={styles.dateBtn} onPress={() => setShowDatePicker(!showDatePicker)} activeOpacity={0.75}>
                    <Text style={styles.dateBtnLabel}>Lesson date</Text>
                    <View style={styles.dateBtnRight}>
                      <Text style={styles.dateBtnValue}>{formatDateLabel(classDate)}</Text>
                      <Ionicons name={showDatePicker ? 'chevron-up' : 'chevron-down'} size={15} color={Dome.fg2} />
                    </View>
                  </TouchableOpacity>
                  {showDatePicker && (
                    <DateTimePicker
                      value={classDate}
                      mode="date"
                      display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                      maximumDate={new Date()}
                      themeVariant="dark"
                      textColor={Dome.fg1}
                      onChange={(_, date) => {
                        if (date) setClassDate(date);
                        if (Platform.OS !== 'ios') setShowDatePicker(false);
                      }}
                      style={styles.datePicker}
                    />
                  )}

                  <View style={{ height: 100 }} />
                </>
              ) : (
                <>
                  {/* ── Review ────────────────────────────────────── */}
                  <Text style={styles.sectionTitle}>Looks good?</Text>

                  {/* Meta row */}
                  <View style={styles.reviewMetaBar}>
                    <View style={styles.reviewMetaChip}>
                      <Text style={styles.reviewMetaChipText}>{lessonType === 'private' ? 'Private' : 'Group'}</Text>
                    </View>
                    {teacherName.trim() ? (
                      <View style={styles.reviewMetaChip}>
                        <Text style={styles.reviewMetaChipText}>{teacherName.trim()}</Text>
                      </View>
                    ) : null}
                    {selectedDances.map(d => (
                      <View key={d} style={styles.reviewMetaChip}>
                        <Text style={styles.reviewMetaChipText}>{d}</Text>
                      </View>
                    ))}
                    <View style={styles.reviewMetaChip}>
                      <Text style={styles.reviewMetaChipText}>{formatDateLabel(classDate)}</Text>
                    </View>
                  </View>

                  {class_summary.trim() ? (
                    <View style={styles.reviewBlock}>
                      <Text style={styles.reviewBlockLabel}>Summary</Text>
                      <Text style={styles.reviewBlockText}>{class_summary}</Text>
                    </View>
                  ) : null}

                  <View style={styles.reviewBlock}>
                    <View style={styles.reviewBlockHeader}>
                      <View style={styles.focusBadge}>
                        <Text style={styles.focusBadgeText}>01</Text>
                      </View>
                      <Text style={styles.reviewBlockLabel}>Focus · urgency {priorityScore1}/10</Text>
                    </View>
                    <Text style={styles.reviewBlockText}>{practicePoint1}</Text>
                    {showDrill && drill.trim() ? (
                      <View style={styles.reviewDrillRow}>
                        <Text style={styles.reviewDrillLabel}>Drill</Text>
                        <Text style={styles.reviewDrillText}>{drill}</Text>
                      </View>
                    ) : null}
                  </View>

                  {showSecond && practicePoint2.trim() ? (
                    <View style={styles.reviewBlock}>
                      <View style={styles.reviewBlockHeader}>
                        <View style={styles.focusBadge}>
                          <Text style={styles.focusBadgeText}>02</Text>
                        </View>
                        <Text style={styles.reviewBlockLabel}>Focus · urgency {priorityScore2}/10</Text>
                      </View>
                      <Text style={styles.reviewBlockText}>{practicePoint2}</Text>
                      {showDrill2 && drill2.trim() ? (
                        <View style={styles.reviewDrillRow}>
                          <Text style={styles.reviewDrillLabel}>Drill</Text>
                          <Text style={styles.reviewDrillText}>{drill2}</Text>
                        </View>
                      ) : null}
                    </View>
                  ) : null}

                  {!!error && <Text style={styles.error}>{error}</Text>}

                  <GoldButton
                    full
                    height={56}
                    style={{ marginTop: 24 }}
                    label={submitting ? 'Generating…' : 'Save lesson'}
                    icon={submitting ? <ActivityIndicator color={Dome.onGold} /> : null}
                    onPress={handleSubmit}
                    disabled={submitting}
                  />

                  <TouchableOpacity onPress={() => setStep(1)} style={styles.backBtn} activeOpacity={0.7} accessibilityRole="button">
                    <Ionicons name="chevron-back" size={15} color={Dome.link} />
                    <Text style={styles.backBtnText}>Edit</Text>
                  </TouchableOpacity>
                </>
              )}
            </ScrollView>

            {/* ── Fixed bottom button (step 1 only) ──────────── */}
            {step === 1 && (
              <View style={styles.fixedBottom}>
                {!!error && <Text style={styles.errorAboveBtn}>{error}</Text>}
                {hasScrolled ? (
                  <GoldButton full height={56} label="Continue" onPress={handleNext} />
                ) : (
                  <GhostButton
                    full
                    height={56}
                    label="Scroll down"
                    icon="arrow-down"
                    onPress={() => scrollViewRef.current?.scrollToEnd({ animated: true })}
                  />
                )}
              </View>
            )}

          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

// Dark sheet in the Dome language: glass surface, glass inputs, gold primary.
const INPUT_BG = 'rgba(255,255,255,0.05)';
const CHIP_BG = 'rgba(255,255,255,0.08)';

const styles = StyleSheet.create({
  // ── Shell ─────────────────────────────────────────────
  overlay:     { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  kvContainer: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: Dome.glassBottom,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: Dome.border,
    borderTopColor: Dome.borderTop,
    height: '92%',
    paddingBottom: 0,
    overflow: 'hidden',
  },

  // ── Header ────────────────────────────────────────────
  sheetHeader: {
    alignItems: 'center',
    paddingTop: 12,
    paddingHorizontal: Dome.textSide,
    paddingBottom: 16,
  },
  handle: {
    width: 36, height: 4,
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderRadius: 2, marginBottom: 16,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    width: '100%',
  },
  headerTitle: {
    fontFamily: Fonts.medium,
    fontSize: 24,
    lineHeight: 29,
    color: Dome.fg1,
    letterSpacing: -0.3,
  },
  headerStep: {
    fontFamily: Fonts.regular,
    fontSize: 13.5,
    color: Dome.fg2,
    marginTop: 3,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    marginTop: -6,
    marginRight: -6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: CHIP_BG,
    borderWidth: 1,
    borderColor: Dome.border,
  },

  body: { paddingHorizontal: Dome.side, paddingTop: 4, paddingBottom: 24 },

  // ── Section title ──────────────────────────────────────
  sectionTitle: {
    fontFamily: Fonts.medium,
    fontSize: 17,
    lineHeight: 22,
    color: Dome.fg1,
    marginBottom: 10,
    marginTop: 18,
    paddingHorizontal: 6,
  },
  sectionTitleBold: {
    fontFamily: Fonts.medium,
    fontSize: 17,
    lineHeight: 22,
    color: Dome.fg1,
    marginBottom: 10,
    marginTop: 24,
    paddingHorizontal: 6,
  },

  // ── Meta card ──────────────────────────────────────────
  metaCard: {
    backgroundColor: Dome.cardMid,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Dome.border,
    borderTopColor: Dome.borderTop,
    paddingHorizontal: 18,
    paddingVertical: 2,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    minHeight: 56,
  },
  metaLabel: {
    fontFamily: Fonts.medium,
    fontSize: 16,
    color: Dome.fg1,
    width: 84,
  },
  metaValuePlaceholder: {
    fontFamily: Fonts.regular,
    fontSize: 14,
    color: Dome.muted,
  },
  metaValueSelected: {
    fontFamily: Fonts.medium,
    fontSize: 14,
    color: Dome.fg1,
    flexShrink: 1,
    textAlign: 'right',
  },
  metaDivider: { height: 1, backgroundColor: Dome.rowLine, marginHorizontal: -18 },

  // ── Pill toggle ────────────────────────────────────────
  pillToggleRow: {
    flexDirection: 'row',
    backgroundColor: CHIP_BG,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: Dome.border,
    padding: 3,
    gap: 2,
  },
  pillToggleItem: {
    paddingHorizontal: 16,
    height: 36,
    justifyContent: 'center',
    borderRadius: 18,
  },
  pillToggleItemActive: { backgroundColor: '#FFFFFF' },
  pillToggleText:       { fontFamily: Fonts.regular, fontSize: 14, color: Dome.link },
  pillToggleTextActive: { fontFamily: Fonts.semiBold, color: '#000000' },

  // ── Teacher ────────────────────────────────────────────
  teacherChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: CHIP_BG,
    borderWidth: 1,
    borderColor: Dome.border,
    borderRadius: 20,
    paddingLeft: 14,
    paddingRight: 10,
    height: 36,
    gap: 8,
    flexShrink: 1,
  },
  teacherChipText:  { fontFamily: Fonts.medium, fontSize: 14, color: Dome.fg1, flexShrink: 1 },
  teacherClear:     { opacity: 0.7 },
  teacherClearText: { fontSize: 11, color: Dome.fg1, fontFamily: Fonts.semiBold },
  teacherInputWrap: {
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.4)',
    minWidth: 160,
    flexShrink: 1,
  },
  teacherInput: {
    fontFamily: Fonts.regular,
    fontSize: 15,
    color: Dome.fg1,
    paddingVertical: 6,
    paddingHorizontal: 2,
    textAlign: 'right',
  },
  suggestionBox: {
    backgroundColor: Dome.glassTop,
    borderRadius: 18,
    marginTop: 2,
    marginBottom: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Dome.border,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 14,
    elevation: 6,
  },
  suggestionItem: {
    paddingHorizontal: 16,
    minHeight: 46,
    justifyContent: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Dome.rowLine,
  },
  suggestionText: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1 },

  // ── Dance selector ─────────────────────────────────────
  danceScroll:        { marginHorizontal: -18 },
  danceScrollContent: { paddingHorizontal: 18, gap: 8, paddingBottom: 16 },
  dancePill: {
    paddingHorizontal: 16,
    height: 38,
    justifyContent: 'center',
    borderRadius: 19,
    backgroundColor: CHIP_BG,
    borderWidth: 1,
    borderColor: Dome.border,
  },
  dancePillActive:     { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  dancePillText:       { fontFamily: Fonts.regular, fontSize: 14, color: Dome.link },
  dancePillTextActive: { color: '#000000', fontFamily: Fonts.semiBold },

  // ── Focus block ────────────────────────────────────────
  focusHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 24,
    marginBottom: 10,
    paddingHorizontal: 6,
  },
  focusBadge: {
    width: 26, height: 26, borderRadius: 13,
    backgroundColor: Dome.goldWash,
    borderWidth: 1,
    borderColor: 'rgba(240,194,74,0.45)',
    alignItems: 'center', justifyContent: 'center',
  },
  focusBadgeText: {
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    color: Dome.gold,
    letterSpacing: 0.3,
  },
  focusTitle: {
    fontFamily: Fonts.medium,
    fontSize: 17,
    color: Dome.fg1,
  },

  // ── Voice input ────────────────────────────────────────
  voiceInputWrap: {
    position: 'relative',
    marginBottom: 12,
  },
  micOverlay: {
    position: 'absolute',
    top: 6,
    right: 6,
    zIndex: 1,
  },

  // ── Inputs ─────────────────────────────────────────────
  filledInput: {
    flex: 1,
    backgroundColor: INPUT_BG,
    borderRadius: 20,
    padding: 16,
    fontFamily: Fonts.regular,
    fontSize: 16,
    color: Dome.fg1,
    textAlignVertical: 'top',
    minHeight: 96,
    borderWidth: 1,
    borderColor: Dome.border,
    lineHeight: 22,
  },
  micBtn:       { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  micBtnActive: { backgroundColor: 'rgba(208,106,90,0.16)' },

  // ── Urgency ────────────────────────────────────────────
  urgencyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
    marginTop: 4,
    paddingHorizontal: 6,
  },
  urgencyLabel: {
    fontFamily: Fonts.regular,
    fontSize: 14,
    color: Dome.fg2,
  },
  urgencyBadge: {
    fontFamily: Fonts.semiBold,
    fontSize: 13,
    color: Dome.fg1,
    backgroundColor: CHIP_BG,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    overflow: 'hidden',
  },
  sliderWrap:   { marginBottom: 12 },
  slider:       { width: '100%', height: 40 },

  // ── Removable section header ───────────────────────────
  removableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
    marginTop: 4,
    paddingHorizontal: 6,
  },
  removableLabel: {
    fontFamily: Fonts.medium,
    fontSize: 14,
    color: Dome.fg2,
  },
  removeBlock: {
    marginLeft: 'auto',
  },
  removableX: {
    fontFamily: Fonts.regular,
    fontSize: 14,
    color: Dome.danger,
  },

  // ── Add link ───────────────────────────────────────────
  addLink: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 6,
    marginBottom: 4,
  },
  addLinkText: {
    fontFamily: Fonts.medium,
    fontSize: 15,
    color: Dome.gold,
  },

  // ── Date ───────────────────────────────────────────────
  dateSeparator: { height: 1, backgroundColor: Dome.rowLine, marginVertical: 20 },
  dateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: INPUT_BG,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: Dome.border,
    paddingHorizontal: 20,
    minHeight: 56,
  },
  dateBtnLabel: { fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1 },
  dateBtnRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dateBtnValue: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  datePicker:   { width: '100%' },

  // ── Review ─────────────────────────────────────────────
  reviewMetaBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
  reviewMetaChip: {
    backgroundColor: CHIP_BG,
    borderWidth: 1,
    borderColor: Dome.border,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  reviewMetaChipText: {
    fontFamily: Fonts.regular,
    fontSize: 14,
    color: Dome.fg1,
  },
  reviewBlock: {
    backgroundColor: Dome.cardMid,
    borderRadius: 24,
    padding: 18,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: Dome.border,
    borderTopColor: Dome.borderTop,
  },
  reviewBlockHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  reviewBlockLabel: {
    fontFamily: Fonts.regular,
    fontSize: 13.5,
    color: Dome.fg2,
  },
  reviewBlockText: {
    fontFamily: Fonts.regular,
    fontSize: 16,
    color: Dome.fg1,
    lineHeight: 23,
  },
  reviewDrillRow: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: Dome.rowLine,
  },
  reviewDrillLabel: {
    fontFamily: Fonts.medium,
    fontSize: 13.5,
    color: Dome.fg2,
    marginBottom: 4,
  },
  reviewDrillText: {
    fontFamily: Fonts.regular,
    fontSize: 15,
    color: Dome.fg1,
    lineHeight: 21,
  },

  // ── Fixed bottom bar ───────────────────────────────────
  fixedBottom: {
    paddingHorizontal: Dome.side,
    paddingTop: 12,
    paddingBottom: 28,
    backgroundColor: Dome.glassBottom,
    borderTopWidth: 1,
    borderTopColor: Dome.rowLine,
  },

  // ── Actions ────────────────────────────────────────────
  backBtn:     { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, alignSelf: 'center', minHeight: 44, paddingHorizontal: 12, marginTop: 8 },
  backBtnText: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  error:          { color: Dome.danger, fontSize: 14, fontFamily: Fonts.regular, marginTop: 8 },
  errorAboveBtn:  { color: Dome.danger, fontSize: 14, fontFamily: Fonts.medium, textAlign: 'center', marginBottom: 8 },
});
