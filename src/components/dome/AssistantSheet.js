// The app assistant (artboards DX-AI-Student(-Sheet/-Chat), DX-AI-Coach(-Sheet/
// -Chat)): a 60pt glass button bottom-right, beside the tab bar, opens a sheet
// that rises to half height (the opening line), slides up to full height (the
// suggestions), and becomes the chat. It knows the person: their focus points,
// readiness and lessons (dancers), their students and what needs them (coaches).
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, TextInput, ScrollView, TouchableOpacity, Modal, Animated, PanResponder, Easing,
  StyleSheet, Image, Keyboard, Platform, Alert, ActivityIndicator, useWindowDimensions, InteractionManager,
} from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import MaskedView from '@react-native-masked-view/masked-view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { DomeCard, Glass, GoldButton } from './index';
import { Dome } from '../../theme/dome';
import { Fonts } from '../../theme';
import { callClaudeChat } from '../../services/ai/anthropic';
import { loadStudentAssistant, loadCoachAssistant, splitRef, splitReply, splitAction, chatHistory } from '../../services/ai/assistantContext';
import {
  replyToQuestion, approveFocusPoint, editAndApproveFocusPoint, rejectPendingFocusPoint, approveAllPendingForStudent,
  markQuestionCovered, dismissQuestion, respondToCoachRequest,
} from '../../storage/coachStorage';
import { approveCoupleFocusPoint, rejectCoupleFocusPoint } from '../../storage/coupleStorage';
import { transcribeAudio } from '../../services/ai/transcribe';
import { supabase } from '../../services/supabase/client';
import { startTrainingSession } from '../../utils/algorithm';
import { getActiveSession } from '../../storage/activeSession';
import { useCoachData } from '../../context/CoachDataContext';

// A message's id: enough to key one vote per answer.
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const AI_MARK = require('../../../assets/ai-mark.png');
const EXTEND = 48; // the sheet runs this far below the screen: no bottom corners

// ─── The button ──────────────────────────────────────────────────────────
export function AssistantButton({ onPress, style }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel="Ask your AI coach assistant"
      style={style}
    >
      <Glass radius={30} style={st.btn}>
        <Image source={AI_MARK} style={st.btnImg} />
      </Glass>
    </TouchableOpacity>
  );
}

// ─── Icons (from the artboards) ──────────────────────────────────────────
const Ico = ({ children, size = 18, color = Dome.fg2 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">{children}</Svg>
);
const CopyIcon = (p) => <Ico {...p}><Rect x="8" y="8" width="11.5" height="11.5" rx="2.5" /><Path d="M16 5.5A1.5 1.5 0 0 0 14.5 4h-8A2.5 2.5 0 0 0 4 6.5v8A1.5 1.5 0 0 0 5.5 16" /></Ico>;
const UpIcon = ({ on, ...p }) => <Ico {...p} color={on ? Dome.fg1 : Dome.fg2}><Path d="M7 11v9H4v-9zM7 11l4-7.5a2 2 0 0 1 2.8 2L13 9.5h5.5a2 2 0 0 1 2 2.4l-1.3 6.5a2 2 0 0 1-2 1.6H7" /></Ico>;
const DownIcon = ({ on, ...p }) => <Ico {...p} color={on ? Dome.fg1 : Dome.fg2}><Path d="M17 13V4h3v9zM17 13l-4 7.5a2 2 0 0 1-2.8-2L11 14.5H5.5a2 2 0 0 1-2-2.4l1.3-6.5a2 2 0 0 1 2-1.6H17" /></Ico>;
const DocIcon = () => <Ico size={14} color={Dome.link}><Path d="M6.5 3.5h8l4 4v11a2 2 0 0 1-2 2h-10a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z" /><Path d="M14.5 3.5v4h4" /></Ico>;
const PlusIcon = () => <Ico size={22} color="#FFFFFF"><Path d="M12 5v14M5 12h14" /></Ico>;
const MicIcon = ({ color = Dome.link }) => <Ico size={20} color={color}><Rect x="9" y="3.5" width="6" height="11" rx="3" /><Path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" /></Ico>;
const SendIcon = () => <Ico size={20} color={Dome.onGold}><Path d="M12 19V5M6 11l6-6 6 6" /></Ico>;
const StopIcon = () => <Svg width={14} height={14} viewBox="0 0 14 14"><Rect x="1" y="1" width="12" height="12" rx="3" fill={Dome.onGold} /></Svg>;

// One assistant answer: its text, the source it used, copy · good · bad.
// A reply the assistant drafted for a student's question. Nothing is sent
// until the coach taps Send; the text can be edited first.
export function DraftReply({ draft, onSend, onDiscard, onEditFocus, onEditBlur }) {
  const [text, setText] = useState(draft.text);
  const tRef = useRef(null);
  const first = (draft.studentName || 'your student').split(' ')[0];
  if (draft.state === 'expired') return <Expired label={`Reply to ${first}`} />;
  if (draft.state === 'sent') {
    return (
      <View style={st.draftDone}>
        <Text style={st.draftDoneT}>Sent to {first} ✓</Text>
      </View>
    );
  }
  if (draft.state === 'discarded') return null;
  const busy = draft.state === 'sending';
  return (
    <DomeCard tone="cool" radius={22} contentStyle={st.draftIn}>
      <View style={st.draftHead}>
        <Text style={st.draftLabel}>Reply to {first}</Text>
        {!busy ? <Text style={st.draftHint}>Tap the text to edit</Text> : null}
      </View>
      {draft.question ? <Text style={st.draftQ} numberOfLines={2}>“{draft.question}”</Text> : null}
      <TextInput
        ref={tRef}
        style={st.draftText}
        value={text}
        onChangeText={setText}
        multiline
        editable={!busy}
        keyboardAppearance="dark"
        onFocus={() => onEditFocus?.(tRef)}
        onBlur={() => onEditBlur?.(tRef)}
        accessibilityLabel={`Reply to ${first}, editable`}
      />
      <View style={st.draftRow}>
        <TouchableOpacity onPress={onDiscard} disabled={busy} style={st.draftNo} accessibilityRole="button">
          <Text style={st.draftNoT}>Not now</Text>
        </TouchableOpacity>
        <GoldButton
          label={busy ? 'Sending…' : `Send to ${first}`}
          onPress={() => onSend(text.trim())}
          disabled={busy || !text.trim()}
          height={44}
          full
          style={{ flex: 1 }}
        />
      </View>
    </DomeCard>
  );
}

// A card from before the sheet was closed: the lists it pointed at were
// reloaded (and may have been handled elsewhere), so it can't be used any more.
function Expired({ label }) {
  return (
    <View style={st.expired} accessibilityLabel={`${label}, expired`}>
      <Text style={st.expiredT} numberOfLines={1}>{label} · Expired</Text>
    </View>
  );
}

// ─── Coach actions proposed by the assistant ─────────────────────────────────
// The model proposes [[ACTION verb TAG]] (assistantContext ACTION_RULE); this
// turns it into a card. Nothing happens until the coach taps the gold button.
const firstOf = (n) => (n || '').split(' ')[0] || 'your student';
export function buildAction(raw, targets) {
  if (!raw || !targets) return null;
  const t = targets[raw.ref];
  if (!t) return null;
  const v = raw.verb;
  const base = { ref: raw.ref, verb: v, target: t, state: 'ready' };
  if (t.type === 'focus' && v === 'approve') return { ...base, title: `Approve “${t.name}”`, sub: `For ${firstOf(t.studentName)}${t.subtitle ? ` · ${t.subtitle}` : ''}`, cta: 'Approve', done: `Approved for ${firstOf(t.studentName)}` };
  if (t.type === 'focus' && v === 'edit') {
    let f = {};
    try { f = JSON.parse(raw.body || '{}') || {}; } catch { f = {}; }
    return { ...base, title: `Change and approve for ${firstOf(t.studentName)}`, fields: { name: (f.name || t.name || '').toString(), subtitle: (f.subtitle ?? t.subtitle ?? '').toString() }, cta: 'Save and approve', done: `Approved for ${firstOf(t.studentName)}` };
  }
  if (t.type === 'focus' && v === 'reject') return { ...base, title: `Decline “${t.name}”`, sub: `${firstOf(t.studentName)} is told, with your reason.`, reason: raw.body || '', cta: 'Decline', done: 'Declined' };
  if (t.type === 'student' && v === 'approve_all') {
    const n = t.pendingCount || 0;
    if (!n) return null;
    return { ...base, title: `Approve ${n} focus point${n > 1 ? 's' : ''} for ${firstOf(t.studentName)}`, sub: 'Everything waiting for them, as it is.', cta: 'Approve all', done: `Approved for ${firstOf(t.studentName)}` };
  }
  if (t.type === 'coupleFocus' && v === 'approve') return { ...base, title: `Approve “${t.name}”`, sub: `For ${t.coupleName}${t.subtitle ? ` · ${t.subtitle}` : ''}`, cta: 'Approve', done: `Approved for ${t.coupleName}` };
  if (t.type === 'coupleFocus' && v === 'reject') return { ...base, title: `Decline “${t.name}”`, sub: `${t.coupleName} are told, with your reason.`, reason: raw.body || '', cta: 'Decline', done: 'Declined' };
  if (t.type === 'question' && v === 'covered') return { ...base, title: `Mark ${firstOf(t.studentName)}’s question as covered`, sub: `“${t.message}”`, cta: 'Mark as covered', done: 'Marked as covered' };
  if (t.type === 'question' && v === 'dismiss') return { ...base, title: `Drop ${firstOf(t.studentName)}’s question`, sub: `“${t.message}”`, cta: 'Drop it', done: 'Dropped' };
  if (t.type === 'request' && v === 'accept') return { ...base, title: `Accept ${t.studentName}`, sub: t.category ? `As your ${t.category} student` : 'As your student', cta: `Accept ${firstOf(t.studentName)}`, done: `${firstOf(t.studentName)} is linked` };
  if (t.type === 'request' && v === 'decline') return { ...base, title: `Decline ${t.studentName}’s request`, sub: 'They can ask again later.', cta: 'Decline', done: 'Declined' };
  return null;
}

export async function runAction(a) {
  const t = a.target;
  switch (`${t.type}:${a.verb}`) {
    case 'focus:approve': return approveFocusPoint(t.id);
    case 'focus:edit': {
      const upd = {};
      if (a.fields?.name?.trim()) upd.name = a.fields.name.trim();
      if (a.fields?.subtitle != null) upd.subtitle = a.fields.subtitle.trim();
      return editAndApproveFocusPoint(t.id, upd);
    }
    case 'focus:reject': return rejectPendingFocusPoint({ fpId: t.id, studentId: t.studentId, fpName: t.name, reason: a.reason || '' });
    case 'student:approve_all': {
      // The points the card counted, one by one (a couple lesson still waiting
      // for "who is each one for?" is left out). Older context: all of them.
      if (!Array.isArray(t.fpIds)) return approveAllPendingForStudent(t.id);
      const done = [];
      for (const id of t.fpIds) {
        try { await approveFocusPoint(id); done.push(id); } catch (e) { e.doneIds = done; throw e; }
      }
      return undefined;
    }
    case 'coupleFocus:approve': return approveCoupleFocusPoint(t.id);
    case 'coupleFocus:reject': return rejectCoupleFocusPoint({ fpId: t.id, coupleId: t.coupleId, fpName: t.name, reason: a.reason || '' });
    case 'question:covered': return markQuestionCovered(t.id);
    case 'question:dismiss': return dismissQuestion(t.id);
    case 'request:accept': return respondToCoachRequest(t.id, true);
    case 'request:decline': return respondToCoachRequest(t.id, false);
    default: throw new Error('unknown action');
  }
}

export function ActionCard({ action, onConfirm, onDiscard, onEditFocus, onEditBlur }) {
  const [fields, setFields] = useState(action.fields || null);
  const [reason, setReason] = useState(action.reason ?? null);
  const nameRef = useRef(null);
  const subRef = useRef(null);
  const reasonRef = useRef(null);
  if (action.state === 'expired') return <Expired label={action.title} />;
  if (action.state === 'done') {
    return <View style={st.draftDone}><Text style={st.draftDoneT}>{action.done} ✓</Text></View>;
  }
  if (action.state === 'discarded') return null;
  const busy = action.state === 'running';
  const editable = !!fields || reason != null;
  return (
    <DomeCard tone="cool" radius={22} contentStyle={st.draftIn}>
      <View style={st.draftHead}>
        <Text style={[st.draftLabel, { flex: 1 }]} numberOfLines={2}>{action.title}</Text>
        {editable && !busy ? <Text style={st.draftHint}>Tap to edit</Text> : null}
      </View>
      {action.sub ? <Text style={st.draftQ} numberOfLines={3}>{action.sub}</Text> : null}
      {fields ? (
        <>
          <TextInput ref={nameRef} style={[st.draftText, { minHeight: 0, fontFamily: Fonts.medium }]} value={fields.name} onChangeText={(name) => setFields((f) => ({ ...f, name }))} editable={!busy} keyboardAppearance="dark" onFocus={() => onEditFocus?.(nameRef)} onBlur={() => onEditBlur?.(nameRef)} accessibilityLabel="Focus point title" />
          <TextInput ref={subRef} style={st.draftText} value={fields.subtitle} onChangeText={(subtitle) => setFields((f) => ({ ...f, subtitle }))} multiline editable={!busy} keyboardAppearance="dark" onFocus={() => onEditFocus?.(subRef)} onBlur={() => onEditBlur?.(subRef)} accessibilityLabel="Focus point cue" />
        </>
      ) : null}
      {reason != null ? (
        <TextInput ref={reasonRef} style={st.draftText} value={reason} onChangeText={setReason} multiline editable={!busy} keyboardAppearance="dark" onFocus={() => onEditFocus?.(reasonRef)} onBlur={() => onEditBlur?.(reasonRef)} placeholder="Reason (optional)" placeholderTextColor={Dome.fg3} accessibilityLabel="Reason for the student" />
      ) : null}
      <View style={st.draftRow}>
        <TouchableOpacity onPress={onDiscard} disabled={busy} style={st.draftNo} accessibilityRole="button">
          <Text style={st.draftNoT}>Not now</Text>
        </TouchableOpacity>
        <GoldButton
          label={busy ? 'One moment…' : action.cta}
          onPress={() => onConfirm({ fields, reason })}
          disabled={busy || (fields && !fields.name?.trim())}
          height={44}
          full
          style={{ flex: 1 }}
        />
      </View>
    </DomeCard>
  );
}

function Answer({ msg, big, onSource, onCopy, onRate, onDraftSend, onDraftDiscard, onActionConfirm, onActionDiscard, onEditFocus, onEditBlur }) {
  return (
    <View style={{ gap: 12 }}>
      <Text style={big ? st.aBig : st.a}>{msg.content}</Text>
      {msg.draft ? <DraftReply draft={msg.draft} onSend={onDraftSend} onDiscard={onDraftDiscard} onEditFocus={onEditFocus} onEditBlur={onEditBlur} /> : null}
      {msg.action ? <ActionCard action={msg.action} onConfirm={onActionConfirm} onDiscard={onActionDiscard} onEditFocus={onEditFocus} onEditBlur={onEditBlur} /> : null}
      {msg.source ? (
        <TouchableOpacity style={st.source} onPress={() => onSource(msg.source)} activeOpacity={0.75} accessibilityRole="link">
          <DocIcon />
          <Text style={st.sourceT} numberOfLines={1}>{msg.source.label}</Text>
        </TouchableOpacity>
      ) : null}
      <View style={st.acts}>
        <TouchableOpacity style={st.act} onPress={onCopy} accessibilityRole="button" accessibilityLabel="Copy"><CopyIcon /></TouchableOpacity>
        <TouchableOpacity style={st.act} onPress={() => onRate('up')} accessibilityRole="button" accessibilityLabel="Good answer" accessibilityState={{ selected: msg.rate === 'up' }}><UpIcon on={msg.rate === 'up'} /></TouchableOpacity>
        <TouchableOpacity style={st.act} onPress={() => onRate('down')} accessibilityRole="button" accessibilityLabel="Bad answer" accessibilityState={{ selected: msg.rate === 'down' }}><DownIcon on={msg.rate === 'down'} /></TouchableOpacity>
      </View>
    </View>
  );
}

// Opened from a focus session: about that focus point first.
function withFocus(c, fp) {
  const first = (c.greeting.match(/^Hey ([^,]+),/) || [])[1] || 'there';
  const lines = [
    `Name: ${fp.name}`,
    fp.subtitle ? `In short: ${fp.subtitle}` : null,
    fp.context ? `From the lesson: ${fp.context}` : null,
    fp.coach_note ? `Coach note: ${fp.coach_note}` : null,
    fp.drill ? `Drill: ${fp.drill}` : null,
  ].filter(Boolean).join('\n');
  const greeting = `Hey ${first}, you're on ${fp.name}. Ask me anything about it: why it matters, how to drill it, what to feel for.`;
  return {
    ...c,
    greeting,
    system: `${c.system}\n\nTHE DANCER IS IN A FOCUS SESSION ON THIS FOCUS POINT RIGHT NOW. Questions are about it unless they say otherwise.\n${lines}\n\nYour opening line in this session was: "${greeting}"`,
    chips: [
      { label: 'Why this focus point?', action: 'ask' },
      { label: 'How should I drill it?', action: 'ask' },
      { label: 'What should I feel?', action: 'ask' },
    ],
    followChips: [{ label: 'Ask my coach', action: 'questions' }],
  };
}

// "Thinking…" with a light sweeping through the letters, on a loop (like the
// brand loader's glint): the text is the mask, a white band slides under it.
export function ShimmerText({ children, style }) {
  const [w, setW] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!w) return undefined;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(x, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.delay(250),
      Animated.timing(x, { toValue: 0, duration: 0, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [w, x]);
  const BAND = 56;
  const translateX = x.interpolate({ inputRange: [0, 1], outputRange: [-BAND, w + BAND] });
  return (
    <View accessible accessibilityLabel={String(children)}>
      {/* Measures the text once; the visible copy is the mask below. */}
      <Text style={[style, { position: 'absolute', opacity: 0 }]} onLayout={(e) => setW(e.nativeEvent.layout.width)}>{children}</Text>
      <MaskedView maskElement={<Text style={style}>{children}</Text>}>
        <View style={{ width: w || undefined, backgroundColor: Dome.fg2 }}>
          <Text style={[style, { opacity: 0 }]}>{children}</Text>
          <Animated.View style={{ position: 'absolute', top: 0, bottom: 0, width: BAND, transform: [{ translateX }] }}>
            <LinearGradient colors={['rgba(255,255,255,0)', '#FFFFFF', 'rgba(255,255,255,0)']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill} />
          </Animated.View>
        </View>
      </MaskedView>
    </View>
  );
}

// The word under the shimmer changes every 5 s, in a random order (never the
// same twice in a row), so a long wait still feels alive.
const THINKING_WORDS = ['Thinking', 'Looking', 'Digging', 'Assessing', 'Mulling', 'Pondering', 'Weighing', 'Connecting', 'Recalling', 'Sorting'];
function pickWord(prev) {
  const pool = THINKING_WORDS.filter((w) => w !== prev);
  return pool[Math.floor(Math.random() * pool.length)];
}
export function ThinkingLabel({ style }) {
  const [word, setWord] = useState(() => pickWord(null));
  useEffect(() => {
    const id = setInterval(() => setWord((w) => pickWord(w)), 5000);
    return () => clearInterval(id);
  }, []);
  return <ShimmerText key={word} style={style}>{`${word}…`}</ShimmerText>;
}

// The conversation. Memoized: typing in the field re-renders the sheet on every
// key, and a long conversation used to re-render with it.
const Messages = memo(function Messages({ msgs, sending, big, onSource, onRate, onDraft, onAction, onEditFocus, onEditBlur }) {
  return (
    <>
      {!msgs.length ? <ActivityIndicator color={Dome.gold} style={{ alignSelf: 'flex-start', marginTop: 4 }} /> : null}
      {msgs.map((m, i) => (m.role === 'user' ? (
        <View key={i} style={st.qWrap}><Text style={st.q}>{m.content}</Text></View>
      ) : (
        <Answer
          key={i}
          msg={m}
          big={big}
          onSource={onSource}
          onCopy={() => { Clipboard.setStringAsync(m.content).catch(() => {}); Haptics.selectionAsync().catch(() => {}); }}
          onRate={(r) => onRate(i, r)}
          onDraftSend={(text) => onDraft(i, 'send', text)}
          onDraftDiscard={() => onDraft(i, 'discard')}
          onActionConfirm={(edits) => onAction(i, 'confirm', edits)}
          onActionDiscard={() => onAction(i, 'discard')}
          onEditFocus={onEditFocus}
          onEditBlur={onEditBlur}
        />
      )))}
      {sending ? <ThinkingLabel style={st.typing} /> : null}
    </>
  );
});

// Cards still waiting for a tap become "Expired" (sent / done / dropped ones keep their state).
function expireCards(msgs) {
  return msgs.map((m) => {
    if (m.draft && m.draft.state === 'draft') return { ...m, draft: { ...m.draft, state: 'expired' } };
    if (m.action && m.action.state === 'ready') return { ...m, action: { ...m.action, state: 'expired' } };
    return m;
  });
}

// ─── The sheet ───────────────────────────────────────────────────────────
export function AssistantSheet({ visible, role, onClose, navigation, focus = null }) {
  const { height: H } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const TOP_FULL = Math.max(insets.top, 47) + 15; // 62 on a 390×844
  const TOP_HALF = Math.round(H * (430 / 844));

  const y = useRef(new Animated.Value(H)).current;
  const start = useRef(H);
  const [full, setFull] = useState(false);
  const [ctx, setCtx] = useState(null);
  const [msgs, setMsgs] = useState([]); // { role, content, source?, rate? }
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [kb, setKb] = useState(0);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const scrollRef = useRef(null);
  const inputRef = useRef(null);
  const contentRef = useRef(null);
  // Locks that hold between two fast taps (state updates land a render later).
  const sendingRef = useRef(false);
  const busyCards = useRef(new Set());
  const recordingRef = useRef(false);
  // The card field being edited, and the list's viewport, to keep it above the keyboard.
  const editingRef = useRef(null);
  const viewH = useRef(0);
  const viewY = useRef(0);
  // A coach's lists (Home, Students, Action needed) refresh after a write made
  // here. Only coaches have the provider: useCoachData throws for a dancer
  // (the context is still read on every render, so the hook order holds).
  let coachRefresh = null;
  try { coachRefresh = useCoachData().refresh; } catch { coachRefresh = null; }
  const refreshRef = useRef(null);
  refreshRef.current = role === 'coach' ? coachRefresh : null;
  const refreshCoach = () => { try { Promise.resolve(refreshRef.current?.()).catch(() => {}); } catch {} };

  // A recording never outlives the sheet: closing, hiding or unmounting stops
  // it and gives the audio session back.
  const stopRecorder = async () => {
    if (!recordingRef.current) return;
    recordingRef.current = false;
    setRecording(false);
    try { await recorder.stop(); } catch {}
    try { await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }); } catch {}
  };
  const stopRecorderRef = useRef(stopRecorder);
  stopRecorderRef.current = stopRecorder;

  // Where the sheet is: read from the value itself when a drag starts. (A
  // listener isn't enough: closing unmounts the Modal's view, which detaches
  // the value and drops its listeners, so after one close the sheet thought it
  // was still off screen and an upward drag read as "dragged low" → closed.)

  const snap = (to, cb) => {
    setFull(to === TOP_FULL);
    Animated.spring(y, { toValue: to, useNativeDriver: false, damping: 26, stiffness: 260, mass: 1 }).start(cb);
  };
  const close = () => {
    Keyboard.dismiss();
    stopRecorderRef.current();
    Animated.timing(y, { toValue: H, duration: 220, useNativeDriver: false }).start(() => onClose?.());
  };

  // Open: rise to half height and load (once per open) what it knows.
  useEffect(() => {
    if (!visible) return;
    // Cards from an earlier opening point at tags that are about to be
    // renumbered: expire them right away, not once the context has loaded.
    setMsgs(expireCards);
    y.setValue(H);
    setFull(false);
    snap(TOP_HALF);
    let alive = true;
    // Load once the sheet has risen: building the context (network + a long
    // prompt) on the JS thread mid-spring made the opening stutter.
    const task = InteractionManager.runAfterInteractions(async () => {
      try {
        let c = role === 'coach' ? await loadCoachAssistant() : await loadStudentAssistant();
        if (focus?.name) c = withFocus(c, focus);
        if (!alive) return;
        setCtx(c);
        // Reopened: the lists were reloaded and the tags renumbered, so the
        // cards from before can't be trusted any more. Their text stays.
        setMsgs((m) => (m.length ? expireCards(m) : [{ id: newId(), role: 'assistant', content: c.greeting, greeting: true }]));
      } catch {
        if (alive) setMsgs((m) => (m.length ? m : [{ role: 'assistant', content: 'Hi! Ask me anything about your dancing.', greeting: true }]));
      }
    });
    return () => { alive = false; task.cancel?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, role, focus?.id]);

  // The keyboard only matters while the sheet is open.
  useEffect(() => {
    if (!visible) { setKb(0); return undefined; }
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setKb(e.endCoordinates.height));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKb(0));
    return () => { show.remove(); hide.remove(); };
  }, [visible]);

  // Hidden (closed from outside) or gone: no recording left running.
  useEffect(() => {
    if (!visible) stopRecorderRef.current();
  }, [visible]);
  useEffect(() => () => { stopRecorderRef.current(); }, []);

  // Keeps the card field being edited above the keyboard: once the keyboard
  // is up the list is shorter, so it scrolls the field back into view.
  const reveal = useCallback(() => {
    const field = editingRef.current?.current;
    const content = contentRef.current;
    if (!field || !content || !viewH.current) return;
    try {
      field.measureLayout(content, (_x, fy, _w, fh) => {
        const top = viewY.current;
        const bottom = top + viewH.current;
        if (fy + fh + 16 > bottom) scrollRef.current?.scrollTo({ y: fy + fh + 16 - viewH.current, animated: true });
        else if (fy - 16 < top) scrollRef.current?.scrollTo({ y: Math.max(0, fy - 16), animated: true });
      }, () => {});
    } catch {}
  }, []);
  const onEditFocus = useCallback((ref) => {
    editingRef.current = ref;
    setTimeout(reveal, 120);
  }, [reveal]);
  const onEditBlur = useCallback((ref) => {
    if (editingRef.current === ref) editingRef.current = null;
  }, []);

  // Drags move the sheet: up to full, down to half, further down closes.
  //   handle — the grip and title: a drag moves it, a tap toggles half/full;
  //   veil   — the dimmed screen: a drag moves it too, only a tap closes
  //            (a swipe that starts above the sheet used to count as a tap).
  // While half open the messages are covered by a handle area too.
  const fullRef = useRef(false);
  useEffect(() => { fullRef.current = full; }, [full]);
  const makePan = (kind) => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 4,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { y.stopAnimation((v) => { start.current = v; }); },
    onPanResponderMove: (_, g) => { y.setValue(Math.max(TOP_FULL - 20, start.current + g.dy)); },
    onPanResponderRelease: (_, g) => settleRef.current(kind, g),
    onPanResponderTerminate: (_, g) => settleRef.current(kind, g),
  });
  function settle(kind, g) {
    const at = Math.max(TOP_FULL - 20, start.current + g.dy);
    if (Math.abs(g.dy) < 6 && Math.abs(g.vy) < 0.3) { // a tap
      if (kind === 'veil') close();
      else snap(at <= TOP_FULL + 10 ? TOP_HALF : TOP_FULL);
      return;
    }
    // Only a real downward drag closes (or a tap on the veil above): sliding up never does.
    if (g.dy > 40 && (g.vy > 1.1 || at > TOP_HALF + 90)) { close(); return; }
    if (g.vy < -0.3 || at < (TOP_FULL + TOP_HALF) / 2) snap(TOP_FULL);
    else { Keyboard.dismiss(); snap(TOP_HALF); }
  }
  const settleRef = useRef(settle);
  settleRef.current = settle;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pans = useMemo(() => ({ handle: makePan('handle'), veil: makePan('veil') }), [TOP_FULL, TOP_HALF, H]);

  const focusId = focus?.couple ? null : (focus?.id || null);
  const msgsRef = useRef(msgs);
  msgsRef.current = msgs;
  const chatting = msgs.some((m) => m.role === 'user');
  const chips = !ctx ? [] : chatting ? ctx.followChips : ctx.chips;

  async function send(text) {
    const q = (text ?? input).trim();
    if (!q || sending || sendingRef.current) return;
    sendingRef.current = true;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setInput('');
    if (!full) snap(TOP_FULL);
    const next = [...msgs, { role: 'user', content: q }];
    setMsgs(next);
    setSending(true);
    try {
      // The opening line lives in the system prompt: the API wants a user turn first.
      // A drafted reply goes back in the history (with its state), so "make it
      // shorter" or "send a different one" works on it.
      // chatHistory keeps the last 16 turns, starting on a question.
      const EXPIRED = '\n(This card expired when the assistant was reopened: its tags are out of date, use the lists above.)';
      const history = chatHistory(next.filter((m) => !m.greeting && !m.error).map((m) => {
        if (m.draft) return { role: m.role, content: `${m.content}\n[[REPLY ${m.draft.ref}]]${m.draft.text}[[/REPLY]]${m.draft.state === 'sent' ? '\n(The coach sent this reply.)' : m.draft.state === 'discarded' ? '\n(The coach did not send this reply.)' : m.draft.state === 'expired' ? EXPIRED : ''}` };
        if (m.action) return { role: m.role, content: `${m.content}\n[[ACTION ${m.action.verb} ${m.action.ref}]][[/ACTION]]${m.action.state === 'done' ? '\n(The coach confirmed it: done.)' : m.action.state === 'discarded' ? '\n(The coach did not do it.)' : m.action.state === 'expired' ? EXPIRED : ''}` };
        return { role: m.role, content: m.content };
      }), 16);
      const reply = await callClaudeChat(ctx?.system || 'You are the InBetween app assistant for dancers and coaches.', history, 600);
      // A coach's drafted reply to a student's question comes as [[REPLY Qn]]…[[/REPLY]].
      const { text: withoutDraft, reply: drafted } = splitReply(reply);
      const { text: answer, ref } = splitRef(withoutDraft);
      const target = drafted && ctx?.questions?.[drafted.ref];
      const draft = target ? { ref: drafted.ref, questionId: target.id, studentName: target.studentName, question: target.message, text: drafted.text, state: 'draft' } : null;
      // Any other coach action comes as [[ACTION verb TAG]] … [[/ACTION]].
      const { text: shown, action: rawAction } = splitAction(answer);
      const action = draft ? null : buildAction(rawAction, ctx?.targets);
      setMsgs((m) => [...m, { id: newId(), role: 'assistant', content: shown || answer || '…', question: q, source: ref && ctx?.refs?.[ref] ? ctx.refs[ref] : null, draft, action }]);
    } catch {
      setMsgs((m) => [...m, { role: 'assistant', content: 'I could not answer just now. Check your connection and try again.', error: true }]);
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  async function onChip(c) {
    if (c.action === 'ask') { send(c.label); return; }
    if (c.action === 'close') { close(); return; }
    if (c.action === 'questions') {
      close();
      navigation.navigate('AskCoach', { focusPointId: focus?.id || null, focusName: focus?.name || null, couple: !!focus?.couple });
      return;
    }
    if (c.action === 'validate') { close(); navigation.navigate('ActionNeeded'); return; }
    if (c.action === 'drill' && c.focusPointId) {
      if (getActiveSession()) { close(); return; }
      const sessionId = await startTrainingSession(c.focusPointId, null).catch(() => null);
      close();
      navigation.navigate('FocusSession', { focusPointId: c.focusPointId, sessionId, rank: 0, sessionCount: 0 });
    }
  }

  const onSource = useCallback((src) => {
    close();
    if (src.kind === 'lesson') navigation.navigate('ClassDetail', { inputId: src.id });
    else if (src.kind === 'student') navigation.navigate('StudentDetail', { studentId: src.id, studentName: src.name });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation]);

  // The coach's Send on a drafted reply: answers the student's question (they
  // get the usual "answered your question" notification). The only write the
  // assistant makes, and only on that tap.
  const onDraft = useCallback(async (i, what, text) => {
    const cur = msgsRef.current[i];
    if (!cur?.draft) return;
    // One write per card: a second tap before the first lands does nothing.
    if (busyCards.current.has(i) || cur.draft.state !== 'draft') return;
    const setDraft = (patch) => setMsgs((m) => m.map((x, k) => (k === i ? { ...x, draft: { ...x.draft, ...patch } } : x)));
    if (what === 'discard') { setDraft({ state: 'discarded' }); return; }
    busyCards.current.add(i);
    setDraft({ state: 'sending', text });
    try {
      const changed = await replyToQuestion(cur.draft.questionId, text);
      if (changed === false) {
        // Answered meanwhile (elsewhere, or on another device): nothing sent.
        setDraft({ state: 'expired' });
        refreshCoach();
        Alert.alert('Already answered', 'This question was answered in the meantime, so nothing was sent.');
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setDraft({ state: 'sent', text });
      refreshCoach();
      // Answered: it leaves the questions the assistant can still reply to.
      setCtx((c) => {
        if (!c?.questions) return c;
        const qs = { ...c.questions };
        delete qs[cur.draft.ref];
        return { ...c, questions: qs };
      });
    } catch {
      setDraft({ state: 'draft' });
      Alert.alert('Could not send', 'Check your connection and try again.');
    } finally {
      busyCards.current.delete(i);
    }
  }, []);

  // The coach confirms a proposed action: the one write, on that tap only.
  const onAction = useCallback(async (i, what, edits) => {
    const cur = msgsRef.current[i];
    if (!cur?.action) return;
    // One write per card: a second tap before the first lands does nothing.
    if (busyCards.current.has(i) || cur.action.state !== 'ready') return;
    const setAction = (patch) => setMsgs((m) => m.map((x, k) => (k === i ? { ...x, action: { ...x.action, ...patch } } : x)));
    if (what === 'discard') { setAction({ state: 'discarded' }); return; }
    busyCards.current.add(i);
    const a = { ...cur.action, fields: edits?.fields ?? cur.action.fields, reason: edits?.reason ?? cur.action.reason };
    setAction({ state: 'running' });
    try {
      const changed = await runAction(a);
      if (changed === false) {
        // Already handled elsewhere: nothing was changed.
        setAction({ state: 'expired' });
        refreshCoach();
        Alert.alert('Already done', 'This was handled in the meantime, so nothing changed.');
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setAction({ state: 'done' });
      refreshCoach();
      // Done: it leaves what the assistant can still act on.
      setCtx((c) => {
        if (!c?.targets) return c;
        const tg = { ...c.targets };
        delete tg[a.ref];
        if (a.verb === 'approve_all') {
          for (const [k, v] of Object.entries(tg)) if (v.type === 'focus' && v.studentId === a.target.id) delete tg[k];
        }
        return { ...c, targets: tg };
      });
    } catch (e) {
      // Approve all stopped half way: the card keeps only what is left.
      const doneIds = Array.isArray(e?.doneIds) ? e.doneIds : [];
      if (doneIds.length && Array.isArray(a.target?.fpIds)) {
        const left = a.target.fpIds.filter((id) => !doneIds.includes(id));
        const n = left.length;
        setAction({ state: 'ready', target: { ...a.target, fpIds: left, pendingCount: n }, title: `Approve ${n} focus point${n > 1 ? 's' : ''} for ${firstOf(a.target.studentName)}` });
        refreshCoach();
      } else {
        setAction({ state: 'ready' });
      }
      Alert.alert('Could not do it', 'Check your connection and try again.');
    } finally {
      busyCards.current.delete(i);
    }
  }, []);

  // A vote is kept with what was asked and answered (assistant_feedback): the
  // person's own assistant reads it back, the admin dashboard lists it.
  // Same thumb again withdraws it.
  const rate = useCallback((i, r) => {
    const cur = msgsRef.current[i];
    if (!cur) return;
    const msg = { ...cur, rate: cur.rate === r ? null : r };
    setMsgs((m) => m.map((x, j) => (j === i ? { ...x, rate: msg.rate } : x)));
    Haptics.selectionAsync().catch(() => {});
    if (!msg?.id) return;
    (async () => {
      try {
        const { data: auth } = await supabase.auth.getUser();
        const uid = auth?.user?.id;
        if (!uid) return;
        if (!msg.rate) {
          await supabase.from('assistant_feedback').delete().eq('user_id', uid).eq('message_id', msg.id);
          return;
        }
        await supabase.from('assistant_feedback').upsert({
          user_id: uid,
          message_id: msg.id,
          role,
          rating: msg.rate,
          question: msg.question ? String(msg.question).slice(0, 2000) : null,
          answer: String(msg.content).slice(0, 4000),
          focus_point_id: focusId || null,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'user_id,message_id' });
      } catch {}
    })();
  }, [role, focusId]);

  async function toggleMic() {
    if (transcribing) return;
    if (!recording) {
      try {
        const { granted } = await AudioModule.requestRecordingPermissionsAsync();
        if (!granted) { Alert.alert('Microphone permission denied', 'Go to Settings → InBetween → allow Microphone.'); return; }
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        recorder.record();
        recordingRef.current = true;
        setRecording(true);
      } catch (e) { Alert.alert('Recording error', e.message); }
      return;
    }
    recordingRef.current = false;
    setRecording(false);
    setTranscribing(true);
    try {
      await recorder.stop();
      const text = recorder.uri ? await transcribeAudio(recorder.uri) : '';
      if (text) setInput((p) => (p ? `${p} ` : '') + text);
    } catch {
      Alert.alert('Transcription failed', 'Please try again.');
    } finally {
      try { await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }); } catch {}
      setTranscribing(false);
    }
  }

  const veil = y.interpolate({ inputRange: [TOP_FULL, TOP_HALF, H], outputRange: [0.72, 0.5, 0], extrapolate: 'clamp' });
  const hasText = !!input.trim();

  return (
    <Modal visible={visible} transparent animationType="none" statusBarTranslucent onRequestClose={close}>
      <Animated.View
        style={[StyleSheet.absoluteFill, { backgroundColor: '#030509', opacity: veil }]}
        {...pans.veil.panHandlers}
        accessible
        accessibilityRole="button"
        accessibilityLabel="Close the assistant"
        onAccessibilityTap={close}
      />

      <Animated.View style={[st.sheetWrap, { top: y, bottom: -EXTEND }]} accessibilityViewIsModal>
        <DomeCard radius={34} style={st.sheet} contentStyle={{ flex: 1, paddingBottom: EXTEND }}>
          <View {...pans.handle.panHandlers}>
            <View style={st.handleRow} accessibilityRole="adjustable" accessibilityLabel={full ? 'Slide down to shrink the assistant' : 'Slide up to open the assistant full screen'}>
              <View style={st.handle} />
            </View>
            <View style={st.head}>
              <Image source={AI_MARK} style={st.headImg} />
              <Text style={st.headT}>Assistant</Text>
            </View>
          </View>

          <View style={{ flex: 1 }}>
            <ScrollView
              ref={scrollRef}
              style={{ flex: 1 }}
              scrollEnabled={full}
              contentContainerStyle={st.list}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              scrollEventThrottle={32}
              onScroll={(e) => { viewY.current = e.nativeEvent.contentOffset.y; }}
              onLayout={(e) => {
                viewH.current = e.nativeEvent.layout.height;
                // The keyboard came up and the list got shorter: keep the edited field in view.
                if (editingRef.current && kb) reveal();
              }}
              onContentSizeChange={() => { if (chatting && !editingRef.current) scrollRef.current?.scrollToEnd({ animated: true }); }}
            >
              <View ref={contentRef} collapsable={false} style={{ gap: 18 }}>
                <Messages msgs={msgs} sending={sending} big={!chatting} onSource={onSource} onRate={rate} onDraft={onDraft} onAction={onAction} onEditFocus={onEditFocus} onEditBlur={onEditBlur} />
              </View>
            </ScrollView>
            {/* Half open: the messages are a grab area — a drag moves the sheet, a tap opens it. */}
            {!full ? <View style={StyleSheet.absoluteFill} {...pans.handle.panHandlers} /> : null}
          </View>

          {full && chips.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={st.chips} keyboardShouldPersistTaps="handled">
              {chips.map((c) => (
                <TouchableOpacity key={c.label} style={st.chip} onPress={() => onChip(c)} activeOpacity={0.8} accessibilityRole="button">
                  <Text style={st.chipT}>{c.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          ) : null}

          <View style={[st.composer, { paddingBottom: kb ? kb + 12 : Math.max(insets.bottom, 16) }]}>
            <TouchableOpacity
              onPress={() => Alert.alert('Coming soon', 'Sending a photo, a video or a file to the assistant is coming soon.')}
              accessibilityRole="button"
              accessibilityLabel="Add a photo, video or file"
            >
              <Glass radius={28} shadow={false} style={st.plus}><PlusIcon /></Glass>
            </TouchableOpacity>
            <View style={st.field}>
              <TextInput
                ref={inputRef}
                style={st.input}
                value={input}
                onChangeText={setInput}
                placeholder={transcribing ? 'Listening back…' : recording ? 'Recording… tap to stop' : (ctx?.placeholder || (role === 'coach' ? 'Ask about your students' : 'Ask about your training'))}
                placeholderTextColor="#858890"
                selectionColor={Dome.gold}
                keyboardAppearance="dark"
                onFocus={() => { editingRef.current = null; if (!full) snap(TOP_FULL); }}
                returnKeyType="send"
                onSubmitEditing={() => send()}
                blurOnSubmit={false}
                multiline={false}
              />
              {/* While recording (or reading it back) the stop button stays, even with text typed. */}
              {hasText && !recording && !transcribing ? (
                <TouchableOpacity onPress={() => send()} disabled={sending} accessibilityRole="button" accessibilityLabel="Send" style={st.mic}>
                  <LinearGradient colors={[Dome.goldTop, Dome.gold]} style={[st.round, sending && { opacity: 0.4 }]}><SendIcon /></LinearGradient>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity onPress={toggleMic} accessibilityRole="button" accessibilityLabel={recording ? 'Stop recording' : 'Speak'} style={st.mic}>
                  {transcribing ? <ActivityIndicator color={Dome.link} />
                    : recording ? <LinearGradient colors={[Dome.goldTop, Dome.gold]} style={st.round}><StopIcon /></LinearGradient>
                    : <MicIcon />}
                </TouchableOpacity>
              )}
            </View>
          </View>
        </DomeCard>
      </Animated.View>
    </Modal>
  );
}

const st = StyleSheet.create({
  // No overflow clip here: it cut the button's own shadow (the glass face clips itself).
  btn: { width: 60, height: 60, alignItems: 'center', justifyContent: 'center', shadowOpacity: 0.55, shadowRadius: 17, shadowOffset: { width: 0, height: 14 } },
  btnImg: { width: 44, height: 44 },
  sheetWrap: { position: 'absolute', left: 0, right: 0 },
  sheet: { flex: 1, shadowColor: '#000', shadowOpacity: 0.6, shadowRadius: 30, shadowOffset: { width: 0, height: -24 } },
  handleRow: { height: 28, alignItems: 'center', justifyContent: 'center' },
  handle: { width: 44, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.34)' },
  head: { height: 44, paddingTop: 2, paddingLeft: 20, paddingRight: 16, flexDirection: 'row', alignItems: 'center', gap: 9 },
  headImg: { width: 30, height: 30 },
  headT: { fontFamily: Fonts.medium, fontSize: 17, color: Dome.fg1 },
  list: { paddingTop: 22, paddingHorizontal: 22, paddingBottom: 14, gap: 18 },
  aBig: { fontFamily: Fonts.regular, fontSize: 19, lineHeight: 28, color: Dome.fg1 },
  a: { fontFamily: Fonts.regular, fontSize: 17, lineHeight: 25, color: Dome.fg1 },
  draftIn: { padding: 16, gap: 10 },
  draftLabel: { fontFamily: Fonts.medium, fontSize: 13, color: Dome.fg2, letterSpacing: 0.2 },
  draftHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  draftHint: { fontFamily: Fonts.regular, fontSize: 12.5, color: Dome.fg3 || 'rgba(255,255,255,0.45)' },
  draftQ: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 20, color: Dome.fg2 },
  draftText: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: Dome.fg1, padding: 12, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', minHeight: 70, textAlignVertical: 'top' },
  draftRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 2 },
  draftNo: { height: 44, paddingHorizontal: 14, justifyContent: 'center' },
  draftNoT: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.fg2 },
  draftDone: { alignSelf: 'flex-start', height: 32, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(240,194,74,0.5)', justifyContent: 'center' },
  draftDoneT: { fontFamily: Fonts.medium, fontSize: 13, color: Dome.gold },
  expired: { alignSelf: 'flex-start', maxWidth: '100%', height: 32, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', justifyContent: 'center' },
  expiredT: { fontFamily: Fonts.medium, fontSize: 13, color: Dome.fg3 || 'rgba(255,255,255,0.45)' },
  qWrap: { alignSelf: 'flex-end', maxWidth: '78%', paddingVertical: 12, paddingHorizontal: 16, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderBottomLeftRadius: 22, borderBottomRightRadius: 6, backgroundColor: '#FFFFFF' },
  q: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 22, color: '#000000' },
  source: { alignSelf: 'flex-start', height: 32, paddingLeft: 10, paddingRight: 12, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)', flexDirection: 'row', alignItems: 'center', gap: 7, maxWidth: '100%' },
  sourceT: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.link },
  acts: { flexDirection: 'row', gap: 4, marginLeft: -10 },
  act: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  typing: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  chips: { paddingHorizontal: 16, gap: 8 },
  chip: { height: 46, paddingHorizontal: 18, borderRadius: 23, backgroundColor: '#FFFFFF', justifyContent: 'center' },
  chipT: { fontFamily: Fonts.medium, fontSize: 15, color: '#000000' },
  composer: { paddingTop: 12, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  plus: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  field: { flex: 1, height: 56, borderRadius: 28, paddingLeft: 20, paddingRight: 6, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(0,0,0,0.34)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  input: { flex: 1, height: 54, fontFamily: Fonts.regular, fontSize: 16, color: Dome.fg1, padding: 0 },
  mic: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
