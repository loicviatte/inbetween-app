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
import { DomeBackground, DomeCard, Glass, GoldButton, GhostButton, SectionHead, useDomeTop } from '../components/dome';
import { ArrowUpRight } from '../components/dome/icons';
import { getChildQuestions, getUser, getQuestionFocus } from '../storage/storage';
import { openFocusSession } from '../utils/openFocusSession';
import { markQuestionsSeen } from '../storage/questionsSeen';
import { useIsParentAccount } from '../components/TabHeader';
import { dateLabel, dayLabel } from '../utils/dates';
import BottomSheet from '../components/BottomSheet';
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

function Thread({ q, asker }) {
  if (!q) return null;
  const { text, focus } = splitFocus(q.message);
  const outcome = outcomeOf(q);
  const coach = firstName(q.coach?.name) || 'The coach';
  const lessonDay = q.lesson?.created_at ? dateLabel(q.lesson.created_at) : null;
  const askedMeta = [`${asker === 'You' ? 'You asked' : `${asker} asked`} · ${dayLabel(q.created_at)}`, focus].filter(Boolean).join(' · ');
  return (
    <View style={s.thread}>
      <Text style={s.sheetEyebrow}>Question to {coach}</Text>
      <Text style={s.sheetMeta}>{askedMeta}</Text>
      <Text style={s.sheetTitle}>{text}</Text>

      {outcome === 'written' && (
        <DomeCard tone="warm" style={s.answerCard} contentStyle={s.answerIn}>
          <View style={s.answerWho}>
            <CoachAvatar name={q.coach?.name || coach} />
            <Text style={s.answerWhoT} numberOfLines={1}>{coach}{q.replied_at ? ` · ${dayLabel(q.replied_at)}` : ''}</Text>
          </View>
          <Text style={s.answerT}>{q.reply}</Text>
        </DomeCard>
      )}
      {outcome === 'lesson' && (
        <View style={s.note}>
          <Ionicons name="school-outline" size={16} color={Dome.gold} />
          <Text style={s.noteT}>
            {coach} answered it in person, in {lessonDay ? `the lesson of ${lessonDay}` : 'a lesson'}.
          </Text>
        </View>
      )}
      {outcome === 'closed' && (
        <View style={s.note}>
          <Ionicons name="close-circle-outline" size={16} color={Dome.fg2} />
          <Text style={s.noteT}>{coach} closed it without a written answer.</Text>
        </View>
      )}
      {outcome === 'waiting' && (
        <View style={s.note}>
          <Ionicons name="time-outline" size={16} color={Dome.fg2} />
          <Text style={s.noteT}>Waiting for {coach} to answer.</Text>
        </View>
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
  const [open, setOpen] = useState(null);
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

  // The focus point the open question was asked from, for the dancer to go
  // back to it (a parent only reads). Null until found, or when it's gone.
  const [openFocus, setOpenFocus] = useState(null);
  useEffect(() => {
    setOpenFocus(null);
    if (!open || isParent) return undefined;
    let alive = true;
    getQuestionFocus(open).then((f) => { if (alive) setOpenFocus(f); }).catch(() => {});
    return () => { alive = false; };
  }, [open, isParent]);

  function goToFocus() {
    const f = openFocus;
    setOpen(null);
    // The sheet is a modal: let it finish closing before the next screen pushes.
    if (f) setTimeout(() => openFocusSession(navigation, f.focusPointId, { coupleId: f.coupleId || undefined }), 300);
  }

  // Opened from a coach's reply: straight onto that question, once.
  useEffect(() => {
    if (!openId || !questions) return;
    const q = questions.find((x) => x.id === openId);
    if (q) setOpen(q);
    navigation.setParams({ openId: undefined });
  }, [openId, questions, navigation]);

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
                      {waiting.map((q, i) => <Row key={q.id} q={q} first={i === 0} onPress={() => setOpen(q)} />)}
                    </DomeCard>
                  </>
                )}
                {done.length > 0 && (
                  <>
                    <SectionHead title="Answered" count={done.length} style={s.sectionHead} />
                    <DomeCard tone="cool" style={s.card} contentStyle={s.cardIn}>
                      {done.map((q, i) => <Row key={q.id} q={q} first={i === 0} onPress={() => setOpen(q)} />)}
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

      <BottomSheet dome visible={!!open} onClose={() => setOpen(null)} sheetStyle={s.sheet} overlayColor="rgba(0,0,0,0.6)">
        <View style={s.handle} />
        <Thread q={open} asker={isParent ? (child || 'Your child') : 'You'} />
        {!!openFocus && (
          <GoldButton
            label="Open the focus point"
            icon="locate-outline"
            onPress={goToFocus}
            full
            height={52}
            style={s.toFocus}
          />
        )}
        <GhostButton
          label="Close"
          onPress={() => setOpen(null)}
          full
          height={52}
          style={[s.close, !!openFocus && s.closeAfterFocus]}
        />
      </BottomSheet>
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

  sheet: {
    backgroundColor: Dome.glassBottom,
    borderTopLeftRadius: Dome.radiusCard,
    borderTopRightRadius: Dome.radiusCard,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: Dome.border,
    borderTopColor: Dome.borderTop,
    paddingHorizontal: Dome.side,
    paddingTop: 10,
    paddingBottom: 34,
  },
  handle: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.22)', marginBottom: 18 },
  thread: { gap: 0 },
  sheetEyebrow: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.link, paddingHorizontal: 6 },
  sheetMeta: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2, paddingHorizontal: 6 },
  sheetTitle: { fontFamily: Fonts.medium, fontSize: 24, lineHeight: 30, letterSpacing: -0.2, color: Dome.fg1, marginTop: 8, paddingHorizontal: 6 },
  answerCard: { marginTop: 24 },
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
  toFocus: { marginTop: 24 },
  closeAfterFocus: { marginTop: 10 },
  close: { marginTop: 24 },
});
