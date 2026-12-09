// Ask the coach a question (artboard DX-Ask): "Ask Marius", the focus point it
// is about as a chip, the question in a soft well, "Record instead" to dictate
// it, and the gold Send. Opened from the assistant ("Ask Marius a question",
// "Ask my coach") and from an answer ("Ask a follow-up").
// Params: focusPointId, focusName, couple, followUpOf (the question answered).
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, ScrollView, TouchableOpacity, StyleSheet, Alert, ActivityIndicator, Keyboard, KeyboardAvoidingView, Platform } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { DomeBackground, Glass, GlassIconButton, GoldButton, useDomeTop, useKeyboardShown } from '../components/dome';
import { ChevronLeft } from '../components/dome/icons';
import { Dome } from '../theme/dome';
import { Fonts } from '../theme';
import { askCoach, getQuestionCoach } from '../storage/storage';
import { transcribeAudio } from '../services/ai/transcribe';

function MicIcon({ recording }) {
  if (recording) {
    return <Svg width={17} height={17} viewBox="0 0 24 24"><Rect x="6" y="6" width="12" height="12" rx="3" fill={Dome.gold} /></Svg>;
  }
  return (
    <Svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Rect x="9" y="3.5" width="6" height="11" rx="3" />
      <Path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" />
    </Svg>
  );
}

export default function AskCoachScreen({ navigation, route }) {
  const { focusPointId = null, focusName = null, couple = false, followUpOf = null, category = null } = route?.params || {};
  const top = useDomeTop();
  const kbShown = useKeyboardShown();
  const [coach, setCoach] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const inputRef = useRef(null);
  const recordingRef = useRef(false);
  recordingRef.current = recording;

  // The coach this question goes to (the focus point's style picks it).
  useEffect(() => {
    getQuestionCoach(focusPointId, { couple, category })
      .then((c) => setCoach((c?.name || '').trim().split(/\s+/)[0] || ''))
      .catch(() => {});
  }, [focusPointId, couple, category]);

  // Leaving while recording (Back, swipe back): stop the microphone — it kept
  // recording, and the audio session stayed in record mode, after the screen
  // was gone.
  function stopMic() {
    if (!recordingRef.current) return;
    recordingRef.current = false;
    try { const p = recorder.stop(); if (p?.catch) p.catch(() => {}); } catch {}
    setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
  }
  useEffect(() => {
    const unsub = navigation.addListener('beforeRemove', stopMic);
    return () => { unsub(); stopMic(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation]);

  async function toggleRecord() {
    if (transcribing) return;
    if (!recording) {
      try {
        const { granted } = await AudioModule.requestRecordingPermissionsAsync();
        if (!granted) { Alert.alert('Microphone permission denied', 'Go to Settings → InBetween → allow Microphone.'); return; }
        Keyboard.dismiss();
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        recorder.record();
        setRecording(true);
      } catch (e) { Alert.alert('Recording error', e.message); }
      return;
    }
    setRecording(false);
    setTranscribing(true);
    try {
      await recorder.stop();
      const said = recorder.uri ? await transcribeAudio(recorder.uri) : '';
      if (said) setText((p) => (p ? `${p} ` : '') + said);
    } catch {
      Alert.alert('Transcription failed', 'Please try again, or type your question.');
    } finally {
      try { await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }); } catch {}
      setTranscribing(false);
    }
  }

  async function send() {
    const q = text.trim();
    if (!q || sending) return;
    setSending(true);
    try {
      // The focus point rides at the end, as the questions list reads it back.
      const message = focusName ? `${q} [Focus: ${focusName}]` : q;
      await askCoach(message, 'clarification', focusPointId, { couple, category });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      // Back to the list if it is under us (a follow-up), else in this
      // screen's place — the sent form doesn't stay underneath ("Sending…").
      const st = navigation.getState?.();
      const under = st && st.index > 0 ? st.routes[st.index - 1] : null;
      if (under?.name === 'ChildQuestions') navigation.goBack();
      else navigation.replace('ChildQuestions');
    } catch (e) {
      setSending(false);
      Alert.alert('Could not send', e?.message?.includes('No coach') ? 'Add your coach first.' : 'Please check your connection and try again.');
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: Dome.bg }}>
      <DomeBackground />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, paddingTop: top, paddingBottom: kbShown ? 12 : 44 }}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 22 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={st.topRow}>
            <GlassIconButton label="Back" iconNode={<ChevronLeft />} onPress={() => navigation.goBack()} />
          </View>
          <View style={st.head}>
            <Text style={st.h1}>{coach ? `Ask ${coach}` : 'Ask your coach'}</Text>
            <Text style={st.sub}>You get an answer before your next lesson.</Text>
          </View>

          {focusName ? (
            <View style={st.chips}>
              <Glass radius={20} shadow={false} style={st.chip}>
                <Text style={st.chipT} numberOfLines={1}>{followUpOf ? 'Follow-up' : 'About'} · {focusName}</Text>
              </Glass>
            </View>
          ) : <View style={{ height: 20 }} />}

          <TouchableOpacity activeOpacity={1} onPress={() => inputRef.current?.focus()} style={st.well}>
            <TextInput
              ref={inputRef}
              style={st.input}
              value={text}
              onChangeText={setText}
              multiline
              autoFocus
              placeholder={transcribing ? 'Listening back…' : recording ? 'Recording… tap to stop' : 'What would you like to ask?'}
              placeholderTextColor="#858890"
              selectionColor={Dome.gold}
              textAlignVertical="top"
              keyboardAppearance="dark"
            />
          </TouchableOpacity>

          <View style={st.row}>
            <TouchableOpacity onPress={toggleRecord} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={recording ? 'Stop recording' : 'Record instead'}>
              <Glass radius={22} shadow={false} style={st.record}>
                {transcribing ? <ActivityIndicator size="small" color={Dome.link} /> : <MicIcon recording={recording} />}
                <Text style={st.recordT}>{transcribing ? 'Writing it down…' : recording ? 'Stop recording' : 'Record instead'}</Text>
              </Glass>
            </TouchableOpacity>
          </View>
        </ScrollView>

        <View style={{ paddingHorizontal: 16, marginBottom: kbShown ? 12 : 0 }}>
          <GoldButton
            label={sending ? 'Sending…' : 'Send'}
            onPress={send}
            disabled={!text.trim() || sending}
            height={58}
            full
            textStyle={{ fontSize: 18 }}
          />
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const st = StyleSheet.create({
  topRow: { height: 44, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center' },
  head: { paddingTop: 26, paddingHorizontal: 22 },
  h1: { fontFamily: Fonts.medium, fontSize: 29, lineHeight: 34, letterSpacing: -0.4, color: Dome.fg1 },
  sub: { marginTop: 10, fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: Dome.fg2 },
  chips: { flexDirection: 'row', gap: 8, paddingTop: 20, paddingBottom: 14, paddingHorizontal: 16 },
  chip: { height: 40, paddingHorizontal: 14, justifyContent: 'center', maxWidth: '100%' },
  chipT: { fontFamily: Fonts.regular, fontSize: 14.5, color: Dome.fg1 },
  well: { marginHorizontal: 16, minHeight: 170, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.30)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', paddingVertical: 16, paddingHorizontal: 18 },
  input: { minHeight: 136, fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: Dome.fg1, padding: 0 },
  row: { flexDirection: 'row', gap: 8, paddingTop: 14, paddingHorizontal: 16 },
  record: { height: 44, paddingLeft: 14, paddingRight: 18, flexDirection: 'row', alignItems: 'center', gap: 8 },
  recordT: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1 },
});
