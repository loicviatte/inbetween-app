// The questions a dancer asked their coach while training, from Train's header:
// the ones still waiting first, and — tap one — the exchange as it happened.
// The dancer reads their own answers here; a parent account sees their child's,
// read only (the child and the coach talk). A coach's reply notification opens
// straight onto its question (route param openId).
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, RefreshControl } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { useFocusEffect } from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Fonts } from '../theme';
import { Dome, DomeType, DomeText } from '../theme/dome';
import { DomeBackground, DomeCard, Glass, SectionHead, useDomeTop } from '../components/dome';
import { ArrowUpRight } from '../components/dome/icons';
import { getChildQuestions, getUser, getQuestionFocus } from '../storage/storage';
import { openFocusSession } from '../utils/openFocusSession';
import { markQuestionsSeen } from '../storage/questionsSeen';
import { useIsParentAccount } from '../components/TabHeader';
import { dateLabel, dayLabel } from '../utils/dates';
import { LinearGradient } from 'expo-linear-gradient';
import { AssistantButton, AssistantSheet } from '../components/dome/AssistantSheet';
import { Pulse, Bone } from '../components/GroupSwitchSkeleton';

const BONE = { backgroundColor: 'rgba(255,255,255,0.08)' };

// The session screen appends the focus point it was asked from: "… [Focus: X]".
function splitFocus(message) {
  const m = /\s*\[Focus:\s*([^\]]+)\]\s*$/i.exec(message || '');
  return m ? { text: message.slice(0, m.index).trim(), focus: m[1].trim() } : { text: (message || '').trim(), focus: null };
}

// The back chevron drawn in DO-ChildQuestions.
function ChevronBack() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={Dome.fg1} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M15 5l-7 7 7 7" />
    </Svg>
  );
}

// The coach's 32pt avatar on the answer (DX-Answer: 11pt initials, 0.14 rim).
function CoachAvatar({ name }) {
  const txt = (name || '').split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '·';
  return (
    <View style={s.avatar}>
      <Text style={s.avatarT} allowFontScaling={false}>{txt}</Text>
    </View>
  );
}

const firstName = (name) => (name || '').trim().split(/\s+/)[0] || '';

// What became of a question: a written answer, one given in a lesson, closed
// without one, or still waiting.
function outcomeOf(q) {
  if (q.status === 'replied' && q.covered_class_input_id) return 'lesson';
  if (q.status === 'replied' && q.reply === 'Covered in your last lesson.') return 'lesson';
  if (q.status === 'replied' && q.reply) return 'written';
  if (q.status === 'dismissed') return 'closed';
  return 'waiting';
}

function Row({ q, first, onPress }) {
  const { text, focus } = splitFocus(q.message);
  const outcome = outcomeOf(q);
  const answered = outcome === 'written' || outcome === 'lesson';
  const meta = [`Asked ${dayLabel(q.created_at)}`, focus].filter(Boolean).join(' · ');
  return (
    <>
      {!first && <View style={s.rowSep} />}
      <Pressable
        style={({ pressed }) => [s.row, !answered && s.rowWaiting, pressed && { backgroundColor: 'rgba(255,255,255,0.04)' }]}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${text}. ${answered ? 'Answered' : outcome === 'closed' ? 'Closed' : 'Waiting for an answer'}`}
      >
        <View style={s.body}>
          <Text style={[s.q, !answered && outcome === 'waiting' && s.qWaiting]} numberOfLines={3}>{text}</Text>
          <Text style={s.meta} numberOfLines={1}>{meta}</Text>
        </View>
        {answered ? (
          <View style={s.replied}>
            <ArrowUpRight size={12} />
          </View>
        ) : (
          <View style={s.statePill}>
            <Text style={s.state}>{outcome === 'closed' ? 'Closed' : 'Waiting'}</Text>
          </View>
        )}
      </Pressable>
    </>
  );
}

function TouchableBack({ label, onPress }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`Back to ${label}`} style={({ pressed }) => pressed && { opacity: 0.75 }}>
      <Glass style={s.backPill}>
        <ChevronBack />
        <Text style={s.backTxt} numberOfLines={1}>{label}</Text>
      </Glass>
    </Pressable>
  );
}

// One question and what became of it (artboard DX-Answer): who asked and when,
// the question as the title, the coach's answer in a warm card, then "Was that
// clear?" — Yes, or a follow-up question about the same focus point.
// Params: question, asker ('You' or the child's name), readOnly (a parent).
export function QuestionAnswerScreen({ navigation, route }) {
  const { question: q, asker = 'You', readOnly = false } = route?.params || {};
  const top = useDomeTop();
  const [asking, setAsking] = useState(false);
  const [focus, setFocus] = useState(null);
  useEffect(() => {
    if (!q || readOnly) return undefined;
    let alive = true;
    getQuestionFocus(q).then((f) => { if (alive) setFocus(f); }).catch(() => {});
    return () => { alive = false; };
  }, [q, readOnly]);
  if (!q) return null;

  const { text, focus: focusName } = splitFocus(q.message);
  const outcome = outcomeOf(q);
  const coach = firstName(q.coach?.name) || 'The coach';
  const lessonDay = q.lesson?.created_at ? dateLabel(q.lesson.created_at) : null;
  const meta = [`${asker === 'You' ? 'You asked' : `${asker} asked`} · ${dayLabel(q.created_at)}`, focusName].filter(Boolean).join(' · ');

  return (
    <View style={s.page}>
      <DomeBackground />
      <ScrollView contentContainerStyle={{ paddingTop: top, paddingBottom: 130 }} showsVerticalScrollIndicator={false}>
        <View style={s.top}>
          <TouchableBack label="Questions" onPress={() => navigation.goBack()} />
        </View>
        <View style={s.aHead}>
          <Text
            style={s.aMeta}
            onPress={focus ? () => openFocusSession(navigation, focus.focusPointId, { coupleId: focus.coupleId || undefined }) : undefined}
            accessibilityRole={focus ? 'link' : 'text'}
          >
            {meta}
          </Text>
          <Text style={s.aTitle}>{text}</Text>
        </View>

        {outcome === 'written' && (
          <DomeCard tone="warm" radius={28} style={s.aCard} contentStyle={s.answerIn}>
            <View style={s.answerWho}>
              <CoachAvatar name={q.coach?.name || coach} />
              <Text style={s.answerWhoT} numberOfLines={1}>{coach}{q.replied_at ? ` · ${dayLabel(q.replied_at)}` : ''}</Text>
            </View>
            <Text style={s.answerT}>{q.reply}</Text>
          </DomeCard>
        )}
        {outcome === 'lesson' && (
          <View style={[s.note, s.aNote]}>
            <Ionicons name="school-outline" size={16} color={Dome.gold} />
            <Text style={s.noteT}>{coach} answered it in person, in {lessonDay ? `the lesson of ${lessonDay}` : 'a lesson'}.</Text>
          </View>
        )}
        {outcome === 'closed' && (
          <View style={[s.note, s.aNote]}>
            <Ionicons name="close-circle-outline" size={16} color={Dome.fg2} />
            <Text style={s.noteT}>{coach} closed it without a written answer.</Text>
          </View>
        )}
        {outcome === 'waiting' && (
          <View style={[s.note, s.aNote]}>
            <Ionicons name="time-outline" size={16} color={Dome.fg2} />
            <Text style={s.noteT}>Waiting for {coach} to answer.</Text>
          </View>
        )}

        {!readOnly && (outcome === 'written' || outcome === 'lesson') && (
          <>
            <View style={s.clearHead}><Text style={s.clearT}>Was that clear?</Text></View>
            <View style={s.clearRow}>
              <Pressable style={({ pressed }) => [s.yes, pressed && { opacity: 0.85 }]} onPress={() => navigation.goBack()} accessibilityRole="button">
                <Text style={s.yesT}>Yes</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [{ flex: 1.6 }, pressed && { opacity: 0.85 }]}
                onPress={() => navigation.navigate('AskCoach', {
                  focusPointId: focus?.focusPointId || null,
                  focusName: focusName || null,
                  couple: !!focus?.coupleId,
                  followUpOf: q.id,
                })}
                accessibilityRole="button"
              >
                <Glass radius={26} style={s.follow}><Text style={s.followT}>Ask a follow-up</Text></Glass>
              </Pressable>
            </View>
          </>
        )}
      </ScrollView>

      {/* The page fades out under the assistant button. */}
      <LinearGradient pointerEvents="none" colors={['rgba(5,7,11,0)', 'rgba(5,7,11,0.9)', '#05070b']} locations={[0, 0.66, 1]} style={s.fade} />
      {!readOnly && (
        <>
          <AssistantButton style={s.ai} onPress={() => setAsking(true)} />
          <AssistantSheet visible={asking} role="student" navigation={navigation} onClose={() => setAsking(false)} />
        </>
      )}
    </View>
  );
}

export default function ChildQuestionsScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const top = useDomeTop();
  const isParent = useIsParentAccount();
  const openId = route?.params?.openId ?? null;
  // Where Back goes: Train's header, or the Notifications list (a coach's reply).
  const [backLabel] = useState(() => (route?.params && 'openId' in route.params ? 'Notifications' : 'Train'));
  const [questions, setQuestions] = useState(null); // null while loading
  const [failed, setFailed] = useState(false);
  const [child, setChild] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [qs, u] = await Promise.all([getChildQuestions(), getUser().catch(() => null)]);
      setQuestions(qs);
      setChild(firstName(u?.name));
      setFailed(false);
    } catch {
      setFailed(true);
      setQuestions((prev) => prev || []);
    }
  }, []);

  // Opening the screen reads the answers: the badge on Train's button clears.
  useFocusEffect(useCallback(() => { load(); markQuestionsSeen(); }, [load]));

  // Opened from a coach's reply: straight onto that question, once.
  useEffect(() => {
    if (!openId || !questions) return;
    const q = questions.find((x) => x.id === openId);
    if (q) openQuestion(q);
    navigation.setParams({ openId: undefined });
  }, [openId, questions, navigation]);

  function openQuestion(q) {
    navigation.navigate('QuestionAnswer', { question: q, asker: isParent ? (child || 'Your child') : 'You', readOnly: isParent });
  }

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  const waiting = (questions || []).filter((q) => outcomeOf(q) === 'waiting');
  const done = (questions || []).filter((q) => outcomeOf(q) !== 'waiting');
  const coach = firstName(questions?.find((q) => q.coach?.name)?.coach?.name);

  const answeredCount = done.filter((q) => { const o = outcomeOf(q); return o === 'written' || o === 'lesson'; }).length;
  const total = (questions || []).length;
  const who = isParent
    ? (child ? `${child} and ${coach || 'their coach'}` : 'Your child and their coach')
    : `You and ${coach || 'your coach'}`;

  return (
    <View style={s.page}>
      <DomeBackground />
      <SafeAreaView style={{ flex: 1, paddingTop: top }} edges={['left', 'right']}>
        <View style={s.top}>
          <TouchableBack label={backLabel} onPress={() => navigation.goBack()} />
        </View>

        {questions === null ? (
          <Pulse style={s.list}>
            <View style={s.hero}>
              <View style={{ gap: 10 }}>
                <Bone w={64} h={70} r={12} style={BONE} />
                <Bone w={140} h={12} r={4} style={BONE} />
              </View>
            </View>
            <View style={s.skHead}><Bone w={150} h={12} r={4} style={BONE} /></View>
            <View style={s.skCard}>
              {[0, 1, 2].map((i) => (
                <View key={i} style={[s.row, { paddingVertical: 18 }]}>
                  <View style={[s.body, { gap: 8 }]}>
                    <Bone w={i % 2 ? '70%' : '86%'} h={13} r={4} style={BONE} />
                    <Bone w="40%" h={10} r={4} style={BONE} />
                  </View>
                </View>
              ))}
            </View>
          </Pulse>
        ) : (
          <ScrollView
            contentContainerStyle={[s.list, { paddingBottom: insets.bottom + 40 }]}
            showsVerticalScrollIndicator={false}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={Dome.fg2} />}
          >
            {questions.length === 0 ? (
              <View style={s.empty}>
                <View style={s.emptyIcon}><Ionicons name="chatbubbles-outline" size={22} color={Dome.gold} /></View>
                <Text style={s.emptyT}>{failed ? 'Couldn’t load the questions' : 'No questions yet'}</Text>
                <Text style={s.emptyB}>
                  {failed
                    ? 'Check your connection and pull to try again.'
                    : isParent
                      ? `When ${child || 'your child'} asks ${coach || 'their coach'} something while training, it shows up here with the answer.`
                      : `When you ask ${coach || 'your coach'} something while training, it shows up here with the answer.`}
                </Text>
              </View>
            ) : (
              <>
                {/* Hero: how many still wait, against answered and asked */}
                <View style={s.hero}>
                  <View style={{ flexShrink: 1 }}>
                    <Text style={s.heroN} allowFontScaling={false}>{waiting.length}</Text>
                    <Text style={s.heroL} numberOfLines={2}>waiting for {coach || 'your coach'}</Text>
                  </View>
                  <View style={s.heroSide}>
                    <View style={s.heroStat}>
                      <Text style={s.heroStatN}>{answeredCount}</Text>
                      <Text style={s.heroStatL}>answered</Text>
                    </View>
                    <View style={s.heroLine} />
                    <View style={s.heroStat}>
                      <Text style={s.heroStatN}>{total}</Text>
                      <Text style={s.heroStatL}>asked</Text>
                    </View>
                  </View>
                </View>
                <Text style={s.who} numberOfLines={1}>{who}</Text>

                {waiting.length > 0 && (
                  <>
                    <SectionHead title="Waiting for an answer" count={waiting.length} style={s.sectionHead} />
                    <DomeCard tone="cool" style={s.card} contentStyle={s.cardIn}>
                      {waiting.map((q, i) => <Row key={q.id} q={q} first={i === 0} onPress={() => openQuestion(q)} />)}
                    </DomeCard>
                  </>
                )}
                {done.length > 0 && (
                  <>
                    <SectionHead title="Answered" count={done.length} style={s.sectionHead} />
                    <DomeCard tone="cool" style={s.card} contentStyle={s.cardIn}>
                      {done.map((q, i) => <Row key={q.id} q={q} first={i === 0} onPress={() => openQuestion(q)} />)}
                    </DomeCard>
                  </>
                )}
                {isParent && (
                  <Text style={s.foot}>You can read these; only {child || 'your child'} and {coach || 'the coach'} write them.</Text>
                )}
              </>
            )}
          </ScrollView>
        )}
      </SafeAreaView>

    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: Dome.bg },
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Dome.side, height: 44 },
  backPill: { height: 44, paddingLeft: 10, paddingRight: 16, flexDirection: 'row', alignItems: 'center', gap: 6 },
  backTxt: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1 },

  list: { paddingTop: 0 },
  hero: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 16,
    paddingTop: 30,
    paddingLeft: Dome.textSide,
    paddingRight: 24,
    paddingBottom: 6,
  },
  heroN: { fontFamily: DomeType.numeric, fontSize: 84, lineHeight: 96, marginBottom: -20, letterSpacing: -4, color: Dome.fg1 },
  heroL: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, letterSpacing: 0.3, color: Dome.fg2, marginTop: 4, marginLeft: 5 },
  heroSide: { gap: 10, paddingBottom: 2, minWidth: 110 },
  heroStat: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'flex-end', gap: 8 },
  heroStatN: { fontFamily: Fonts.medium, fontSize: 26, lineHeight: 30, color: Dome.fg1 },
  heroStatL: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  heroLine: { height: 1, backgroundColor: 'rgba(255,255,255,0.16)' },
  who: { ...DomeText.meta, paddingHorizontal: Dome.textSide + 5, paddingTop: 10 },

  // The design's h2 is 17px at line-height normal (21.4) against the kit's 22.
  sectionHead: { paddingTop: 26, paddingBottom: 9.4 },
  card: { marginHorizontal: Dome.side },
  cardIn: { paddingVertical: 5 }, // 4pt + the card's 1pt rim (a CSS border adds to the box)
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingLeft: 22, paddingRight: 16, minHeight: 56 },
  rowWaiting: { paddingRight: 18 },
  rowSep: { height: 1, marginLeft: 22, backgroundColor: Dome.hairline },
  body: { flex: 1, minWidth: 0, gap: 3 },
  q: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  qWaiting: { fontFamily: Fonts.medium },
  meta: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  replied: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
  statePill: { height: 26, paddingHorizontal: 10, borderRadius: 13, borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)', justifyContent: 'center' },
  state: { fontFamily: Fonts.regular, fontSize: 12.5, color: Dome.link },
  foot: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 18, color: Dome.fg2, textAlign: 'center', paddingTop: 18, paddingHorizontal: 32 },

  skHead: { paddingHorizontal: Dome.textSide, paddingTop: 30, paddingBottom: 14 },
  skCard: { marginHorizontal: Dome.side, borderRadius: Dome.radiusCard, borderWidth: 1, borderColor: Dome.rowLine, paddingVertical: 4 },

  empty: { paddingTop: 80, paddingHorizontal: 32, alignItems: 'center', gap: 8 },
  emptyIcon: { width: 52, height: 52, borderRadius: 26, backgroundColor: Dome.goldWash, borderWidth: 1, borderColor: 'rgba(240,194,74,0.3)', alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  emptyT: { ...DomeText.h2, textAlign: 'center' },
  emptyB: { ...DomeText.bodySecondary, textAlign: 'center' },

  answerIn: { paddingTop: 19, paddingBottom: 19, paddingLeft: 23, paddingRight: 21 }, // + the 1pt rim
  avatar: { width: 32, height: 32, borderRadius: 16, backgroundColor: Dome.avatar, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  avatarT: { fontFamily: Fonts.medium, fontSize: 11, color: Dome.fg1 },
  answerWho: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  answerWhoT: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 14, color: Dome.link },
  answerT: { ...DomeText.body, marginTop: 12 },
  note: {
    marginTop: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: Dome.rowLine,
    borderRadius: 18,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  noteT: { flex: 1, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg1 },

  // DX-Answer
  aHead: { paddingTop: 26, paddingHorizontal: 22 },
  aMeta: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  aTitle: { marginTop: 8, fontFamily: Fonts.medium, fontSize: 24, lineHeight: 30, letterSpacing: -0.2, color: Dome.fg1 },
  aCard: { marginTop: 24, marginHorizontal: 16 },
  aNote: { marginHorizontal: 16 },
  clearHead: { paddingTop: 26, paddingBottom: 10, paddingHorizontal: 22 },
  clearT: { fontFamily: Fonts.medium, fontSize: 17, color: Dome.fg1 },
  clearRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16 },
  yes: { flex: 1, height: 52, borderRadius: 26, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  yesT: { fontFamily: Fonts.semiBold, fontSize: 16, color: '#000000' },
  follow: { height: 52, alignItems: 'center', justifyContent: 'center' },
  followT: { fontFamily: Fonts.regular, fontSize: 16, color: Dome.fg1 },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 130 },
  ai: { position: 'absolute', right: 16, bottom: 26 },
});
