// Answering a question a student asked while training (Dome artboard DX-Coach-Answer).
// A full-screen dark page that slides up: who asked and when, the question, the
// answer field, then Context (the focus point it came from and the lesson that
// set it) or History (what they've done about it since). "Send answer" sits at
// the foot throughout; tap the lesson and it slides in over the page.

import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, Pressable, StyleSheet, ActivityIndicator,
  Animated, Dimensions, ScrollView, Easing, Platform, Keyboard, Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import BottomSheet from '../BottomSheet';
import { replyToQuestion, dismissQuestion, getQuestionContext } from '../../storage/coachStorage';
import { LinearGradient } from 'expo-linear-gradient';
import { Fonts } from '../../theme';
import { Dome, DomeText } from '../../theme/dome';
import { DomeBackground, DomeCard, Glass, GoldButton, GhostButton, Segmented, useDomeTop } from '../dome';
import { ChevronLeft } from '../dome/icons';
import { dayLabel, daysAgo } from './LessonUI';

const SCREEN_H = Dimensions.get('window').height;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const TIER = { critical: 'Critical', important: 'Important', supporting: 'Supporting' };

// A question asked while training carries the focus it came from, as a tag
// FocusSessionScreen appends: "… [Focus: Staccato footwork]".
export function splitFocusTag(message) {
  const m = /\s*\[Focus:\s*([^\]]+)\]\s*$/i.exec(message || '');
  if (!m) return { text: (message || '').trim(), focusName: null };
  return { text: (message || '').slice(0, m.index).trim(), focusName: m[1].trim() };
}

function agoLabel(date) {
  const n = daysAgo(date);
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
}

function lessonKind(cls) {
  const t = cls?.lesson_type;
  return t === 'group' ? 'Group' : t === 'public' ? 'Public' : 'Private';
}

/**
 * Props: visible, question (coach_messages row), studentId, studentName,
 * focusPoints (what the caller already has, used if the lookup finds nothing),
 * reply + onReplyChange (the draft lives in the caller), onClose, onDone.
 *
 * `inPerson` is the version for during a lesson: the student is standing there,
 * so there's nothing to type — just the context and "I answered", which marks
 * it as covered (answered + onAnswered).
 */
export default function QuestionSheet({
  visible, question, studentId, studentName, focusPoints, reply, onReplyChange, onClose, onDone,
  inPerson, answered, onAnswered,
}) {
  const insets = useSafeAreaInsets();
  const top = useDomeTop();
  const [sending, setSending] = useState(false);
  const [tab, setTab] = useState('ctx');
  const [ctx, setCtx] = useState(null); // null while loading
  const lessonX = useRef(new Animated.Value(1)).current; // 1 = off to the right
  const [lessonOpen, setLessonOpen] = useState(false);

  // The caller clears the question as it closes; hold the last one so the sheet
  // has something to show while it slides away.
  const lastQuestion = useRef(null);
  if (question) lastQuestion.current = question;
  const shown = question || lastQuestion.current;

  const { text: questionText, focusName } = splitFocusTag(shown?.message);

  // The page covers the screen; a keyboard sliding in shrinks it to what's
  // left above the keys, and the reply stays where it is.
  const [kb, setKb] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillChangeFrame' : 'keyboardDidShow',
      (e) => setKb(e?.endCoordinates?.height || 0),
    );
    const hide = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setKb(0),
    );
    return () => { show.remove(); hide.remove(); };
  }, []);
  const sheetH = Math.max(280, SCREEN_H - kb);
  const footPad = kb > 0 ? 8 : Math.max(insets.bottom, 44);

  useEffect(() => {
    if (!visible || !question) { setCtx(null); return undefined; }
    setTab('ctx');
    closeLesson(false);
    if (!focusName) { setCtx({ focus: null, lesson: null, lessonFocuses: [], history: [], done: 0, target: 0 }); return undefined; }
    let alive = true;
    setCtx(null);
    getQuestionContext(studentId, focusName)
      .then((c) => {
        if (!alive) return;
        // Nothing found by name (renamed since?) — fall back to what the caller has.
        if (c && !c.focus) {
          const local = (focusPoints || []).find((f) => (f.name || '').trim().toLowerCase() === focusName.toLowerCase());
          if (local) c = { ...c, focus: local };
        }
        setCtx(c);
      })
      .catch(() => { if (alive) setCtx({ focus: null, lesson: null, lessonFocuses: [], history: [], done: 0, target: 0 }); });
    return () => { alive = false; };
  }, [visible, question?.id, focusName, studentId]);

  function openLesson() {
    setLessonOpen(true);
    Animated.timing(lessonX, { toValue: 0, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }
  function closeLesson(animate = true) {
    if (!animate) { lessonX.setValue(1); setLessonOpen(false); return; }
    Animated.timing(lessonX, { toValue: 1, duration: 260, easing: Easing.in(Easing.cubic), useNativeDriver: true })
      .start(({ finished }) => { if (finished) setLessonOpen(false); });
  }

  // One write at a time; a failed one keeps the sheet (and the typed answer)
  // and says so. A question already answered elsewhere just leaves the list.
  const writingRef = useRef(false);
  async function handleReply() {
    if (!reply.trim() || !shown || writingRef.current) return;
    writingRef.current = true;
    setSending(true);
    try {
      await replyToQuestion(shown.id, reply.trim());
    } catch (e) {
      Alert.alert('Not sent', 'Check your connection and try again. Your answer is still here.');
      return;
    } finally {
      writingRef.current = false;
      setSending(false);
    }
    onReplyChange('');
    onDone();
  }

  async function handleDismiss() {
    if (!shown || writingRef.current) return;
    writingRef.current = true;
    try {
      await dismissQuestion(shown.id);
    } catch (e) {
      Alert.alert('Could not dismiss', 'Check your connection and try again.');
      return;
    } finally {
      writingRef.current = false;
    }
    onDone();
  }

  if (!shown) return null;

  const focus = ctx?.focus || null;
  const lesson = ctx?.lesson || null;
  const history = ctx?.history || [];
  const who = (studentName || '').trim().split(/\s+/)[0] || 'Your student';

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      avoidKeyboard
      overlayColor="rgba(0,0,0,0.6)"
      sheetStyle={[qs.sheet, { height: sheetH }]}
    >
      <DomeBackground height={SCREEN_H} />
      <View style={[qs.top, { marginTop: top }]}>
        <TouchableOpacity onPress={onClose} activeOpacity={0.75} accessibilityRole="button" accessibilityLabel="Back">
          <Glass radius={22} style={qs.back}><ChevronLeft size={18} color={Dome.fg1} /></Glass>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 22 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={qs.head}>
          <Text style={qs.meta}>
            {[(studentName || '').trim() || who, agoLabel(shown.created_at), focusName].filter(Boolean).join(' · ')}
          </Text>
          <Text style={qs.title}>{questionText || shown.message}</Text>
        </View>

        {!inPerson && (
          <>
            <View style={qs.fld}>
              <TextInput
                style={qs.input}
                value={reply}
                onChangeText={onReplyChange}
                placeholder="Type your answer…"
                placeholderTextColor={Dome.fg3}
                multiline
                maxLength={500}
                textAlignVertical="top"
                selectionColor={Dome.gold}
                keyboardAppearance="dark"
              />
            </View>
            <View style={qs.tools}>
              <TouchableOpacity onPress={handleDismiss} activeOpacity={0.75} accessibilityRole="button">
                <Glass radius={22} style={qs.tool}>
                  <Ionicons name="people-outline" size={17} color={Dome.fg1} />
                  <Text style={qs.toolT}>I'll explain in person</Text>
                </Glass>
              </TouchableOpacity>
            </View>
          </>
        )}

        {!!focusName && (
          <Segmented
            options={[{ key: 'ctx', label: 'Context' }, { key: 'hist', label: 'History' }]}
            value={tab}
            onChange={setTab}
            height={44}
            style={qs.tabs}
          />
        )}

        {!focusName ? (
          <Text style={qs.plain}>Asked on its own, without a focus point.</Text>
        ) : ctx == null ? (
          <View style={qs.loading}><ActivityIndicator color={Dome.gold} /></View>
        ) : tab === 'ctx' ? (
          <View style={qs.pane}>
            <DomeCard tone="warm" contentStyle={qs.blk}>
              <View style={qs.blkR1}>
                <View style={qs.dot} />
                <Text style={qs.blkName} numberOfLines={2}>{focus?.name || focusName}</Text>
                {!!focus?.tier && <Text style={qs.blkTier}>{TIER[focus.tier] || 'Focus'}</Text>}
              </View>
              {!!focus?.subtitle && <Text style={qs.blkP}>{focus.subtitle}</Text>}
              <Text style={qs.mini}>
                {ctx.done > 0
                  ? <><Text style={qs.miniB}>{ctx.done} of {ctx.target}</Text> sessions done</>
                  : 'No practice yet'}
              </Text>
            </DomeCard>

            {!!lesson && (
              <DomeCard tone="cool" onPress={openLesson} contentStyle={qs.lrow}>
                <View style={qs.dt}>
                  <Text style={qs.dtN}>{new Date(lesson.created_at).getDate()}</Text>
                  <Text style={qs.dtM}>{MONTHS[new Date(lesson.created_at).getMonth()]}</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <Text style={qs.lrowT} numberOfLines={2}>{lesson.title || lesson.dance || 'The lesson it was set in'}</Text>
                  <Text style={qs.lrowS} numberOfLines={1}>
                    {lessonKind(lesson)}{lesson.durationMin ? ` · ${lesson.durationMin} min` : ''}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={14} color={Dome.fg3} />
              </DomeCard>
            )}

            {!focus && <Text style={qs.plainIn}>“{focusName}” isn’t on their plan any more.</Text>}
          </View>
        ) : (
          <View style={qs.pane}>
            {history.length === 0 && !lesson ? (
              <Text style={qs.plainIn}>Nothing logged on this focus point yet.</Text>
            ) : (
              <DomeCard tone="cool" contentStyle={qs.histIn}>
                {history.map((h, i) => (
                  <View key={h.id} style={qs.hr}>
                    <View style={qs.ln}>
                      <View style={[qs.seg, i === 0 && qs.segOff]} />
                      <View style={qs.lnDot} />
                      <View style={qs.seg} />
                    </View>
                    <View style={qs.hrBody}>
                      <Text style={qs.hrLabel}>{dayLabel(h.date)}</Text>
                      <Text style={qs.hrT}>Practised alone</Text>
                      {!!h.minutes && <Text style={qs.hrS}>{h.minutes} min</Text>}
                    </View>
                  </View>
                ))}
                {!!lesson && (
                  <Pressable onPress={openLesson} style={({ pressed }) => [qs.hr, pressed && { opacity: 0.7 }]} accessibilityRole="button">
                    <View style={qs.ln}>
                      <View style={[qs.seg, history.length === 0 && qs.segOff]} />
                      <View style={qs.lnHalo}><View style={qs.lnDotSet} /></View>
                      <View style={[qs.seg, qs.segOff]} />
                    </View>
                    <View style={[qs.hrBody, { paddingBottom: 6 }]}>
                      <Text style={[qs.hrLabel, { color: Dome.gold }]}>{dayLabel(lesson.created_at)} · set here</Text>
                      <Text style={qs.hrTSet}>{lesson.title || lesson.dance || 'The lesson'}</Text>
                      <Text style={qs.hrS}>
                        {lessonKind(lesson)}{lesson.durationMin ? ` · ${lesson.durationMin} min` : ''}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={14} color={Dome.fg3} style={{ alignSelf: 'center' }} />
                  </Pressable>
                )}
              </DomeCard>
            )}
          </View>
        )}
      </ScrollView>

      <View style={[qs.rep, { paddingBottom: footPad }]}>
        <LinearGradient pointerEvents="none" colors={['rgba(5,7,11,0)', Dome.bg]} style={qs.repFade} />
        {inPerson ? (
          answered ? (
            <GhostButton
              label="Answered"
              icon={<Ionicons name="checkmark" size={18} color={Dome.success} />}
              onPress={() => { onAnswered?.(); }}
              height={58}
              full
              textStyle={qs.ctaT}
              accessibilityLabel="Answered"
            />
          ) : (
            <GoldButton
              label="I answered"
              icon={<Ionicons name="checkmark" size={18} color={Dome.onGold} />}
              onPress={() => { onAnswered?.(); onClose?.(); }}
              height={58}
              full
              style={qs.cta}
              textStyle={qs.ctaT}
            />
          )
        ) : (
          <GoldButton
            label={sending ? 'Sending…' : 'Send answer'}
            icon={sending ? <ActivityIndicator color={Dome.onGold} size="small" /> : null}
            onPress={handleReply}
            disabled={sending || !reply.trim()}
            height={58}
            full
            style={qs.cta}
            textStyle={qs.ctaT}
            accessibilityLabel="Send the reply"
          />
        )}
      </View>

      {/* The lesson, over the page — back returns to the reply untouched. */}
      {lessonOpen && !!lesson && (
        <Animated.View
          style={[
            qs.lesson,
            { transform: [{ translateX: lessonX.interpolate({ inputRange: [0, 1], outputRange: [0, Dimensions.get('window').width] }) }] },
          ]}
        >
          <DomeBackground height={SCREEN_H} />
          <View style={[qs.lbar, { marginTop: top }]}>
            <TouchableOpacity onPress={() => closeLesson()} activeOpacity={0.75}
              accessibilityRole="button" accessibilityLabel="Back to the question">
              <Glass radius={22} style={qs.back}><ChevronLeft size={18} color={Dome.fg1} /></Glass>
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={qs.lbody} showsVerticalScrollIndicator={false}>
            <Text style={[qs.meta, { paddingHorizontal: 6 }]}>
              {lessonKind(lesson)} · {dayLabel(lesson.created_at)}{lesson.durationMin ? ` · ${lesson.durationMin} min` : ''}
            </Text>
            <Text style={[qs.title, { marginBottom: 14, paddingHorizontal: 6 }]}>{lesson.title || lesson.dance || 'The lesson'}</Text>
            <DomeCard tone="cool" style={qs.lsecCard} contentStyle={qs.lsec}>
              <Text style={qs.lsecH}>What we worked on</Text>
              <Text style={qs.lsecP}>{lesson.class_summary || 'No summary was written for this lesson.'}</Text>
            </DomeCard>
            {(ctx?.lessonFocuses || []).length > 0 && (
              <DomeCard tone="cool" style={qs.lsecCard} contentStyle={qs.lsec}>
                <Text style={qs.lsecH}>Focus points set that day</Text>
                {ctx.lessonFocuses.map((f, i) => (
                  <View key={f.id} style={[qs.fp2, i > 0 && qs.fp2Line]}>
                    <View style={qs.dot} />
                    <Text style={qs.fp2T} numberOfLines={1}>{f.name}</Text>
                    {!!f.tier && <Text style={qs.fp2Tier}>{TIER[f.tier] || 'Focus'}</Text>}
                  </View>
                ))}
              </DomeCard>
            )}
            {!!lesson.ai_primary_focus && (
              <DomeCard tone="cool" style={qs.lsecCard} contentStyle={qs.lsec}>
                <Text style={qs.lsecH}>The main thread</Text>
                <Text style={qs.lsecP}>{lesson.ai_primary_focus}</Text>
              </DomeCard>
            )}
          </ScrollView>
        </Animated.View>
      )}
    </BottomSheet>
  );
}

const qs = StyleSheet.create({
  sheet: { backgroundColor: Dome.bg, overflow: 'hidden' },
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Dome.side, height: 44 },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },

  head: { paddingHorizontal: Dome.textSide, paddingTop: 28 }, // the meta line's CSS box is 2pt taller than its 18 line
  meta: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  title: { fontFamily: Fonts.medium, fontSize: 24, lineHeight: 30, letterSpacing: -0.2, color: Dome.fg1, marginTop: 8 },

  fld: {
    marginTop: 22, marginHorizontal: Dome.side, minHeight: 160, borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.30)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)',
    paddingVertical: 16, paddingHorizontal: 18,
  },
  input: {
    flex: 1, minHeight: 126, maxHeight: 260, padding: 0,
    fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: Dome.fg1,
  },
  tools: { flexDirection: 'row', gap: 8, paddingTop: 14, paddingHorizontal: Dome.side },
  tool: { height: 44, paddingLeft: 14, paddingRight: 18, flexDirection: 'row', alignItems: 'center', gap: 8 },
  toolT: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1 },

  tabs: { marginHorizontal: Dome.side, marginTop: 26 },
  pane: { paddingHorizontal: Dome.side, paddingTop: 12, gap: 10 },
  loading: { paddingVertical: 34, alignItems: 'center' },
  plain: { ...DomeText.bodySecondary, paddingHorizontal: Dome.textSide, paddingTop: 26 },
  plainIn: { ...DomeText.bodySecondary, paddingHorizontal: 6, paddingTop: 4 },

  blk: { paddingTop: 17, paddingBottom: 17, paddingLeft: 21, paddingRight: 19, gap: 8 },
  blkR1: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: Dome.gold },
  blkName: { flex: 1, minWidth: 0, fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1 },
  blkTier: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.gold },
  blkP: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2 },
  mini: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  miniB: { fontFamily: Fonts.medium, color: Dome.fg1 },

  lrow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 15, paddingLeft: 17, paddingRight: 17 },
  dt: { width: 44, height: 44, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  dtN: { fontFamily: Fonts.medium, fontSize: 17, lineHeight: 19, color: Dome.fg1 },
  dtM: { fontFamily: Fonts.regular, fontSize: 11, color: Dome.fg2 },
  lrowT: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  lrowS: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },

  histIn: { paddingTop: 15, paddingBottom: 9, paddingLeft: 17, paddingRight: 17 },
  hr: { flexDirection: 'row', gap: 13 },
  ln: { width: 20, alignItems: 'center' },
  seg: { width: 1, flex: 1, backgroundColor: 'rgba(255,255,255,0.16)' },
  segOff: { backgroundColor: 'transparent' },
  lnDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Dome.gold, marginVertical: 5 },
  lnHalo: { width: 17, height: 17, borderRadius: 8.5, backgroundColor: 'rgba(240,194,74,0.18)', alignItems: 'center', justifyContent: 'center', marginVertical: 2 },
  lnDotSet: { width: 11, height: 11, borderRadius: 5.5, backgroundColor: Dome.gold },
  hrBody: { flex: 1, minWidth: 0, gap: 2, paddingTop: 1, paddingBottom: 15 },
  hrLabel: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.fg2 },
  hrT: { fontFamily: Fonts.medium, fontSize: 15, lineHeight: 20, color: Dome.fg1 },
  hrTSet: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  hrS: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.fg2 },

  rep: { paddingHorizontal: Dome.side },
  repFade: { position: 'absolute', left: 0, right: 0, top: -22, height: 22 },
  cta: { shadowOpacity: 0.45, shadowRadius: 15, shadowOffset: { width: 0, height: 14 } },
  ctaT: { fontSize: 18, letterSpacing: 0 },

  lesson: { ...StyleSheet.absoluteFillObject, backgroundColor: Dome.bg },
  lbar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Dome.side, height: 44 },
  lbody: { paddingHorizontal: Dome.side, paddingTop: 26, paddingBottom: 60 },
  lsecCard: { marginBottom: 10 },
  lsec: { paddingTop: 17, paddingBottom: 17, paddingHorizontal: 19, gap: 8 },
  lsecH: { fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1 },
  lsecP: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 22, color: Dome.link },
  fp2: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9 },
  fp2Line: { borderTopWidth: 1, borderTopColor: Dome.hairline },
  fp2T: { flex: 1, minWidth: 0, fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1 },
  fp2Tier: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.fg2 },
});
