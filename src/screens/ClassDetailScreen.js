import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { AssistantButton, AssistantSheet } from '../components/dome/AssistantSheet';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  FlatList,
  Animated,
  Easing,
  AccessibilityInfo,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path } from 'react-native-svg';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Fonts } from '../theme';
import { Dome, DomeText } from '../theme/dome';
import { DomeScreen, DomeCard, Glass, BackPill, GhostButton, Initials, CoupleTone } from '../components/dome';
import { ArrowUpRight } from '../components/dome/icons';
import { getClassInputs, getNotesLinkedToClass, getNotes, saveNote, invalidateCache } from '../storage/storage';
import { getQuestionsCoveredInClass } from '../storage/coachStorage';
import { SkeletonBox } from '../components/Skeleton';
import { longDate, dayLabel } from '../utils/dates';
import LessonSummary from '../components/lessons/LessonSummary';
import { summaryFrom, isSummaryEmpty } from '../components/lessons/lessonSummaryData';
import { backLabelFor } from '../utils/backLabel';
import NotReadySheet from '../components/lessons/NotReadySheet';
import { lessonPrep } from '../components/lessons/lessonReadiness';
import { firstName, lessonHasFocusTab } from '../services/lessons/focusTab';
import { GivenBy } from '../components/coach/live/LiveLastLesson';
import { VideosButton, usePointVideos } from '../components/video/PointVideo';
import LessonHeader from '../components/lessons/focus/LessonHeader';
import StudentFocusTab, { useStudentLessonFocus } from '../components/lessons/focus/StudentFocusTab';
import { ownLessonFocusPoints, isCoupleLessonItem, getCoupleLessonFocusPoints } from '../components/lessons/lessonFocusPoints';

// Skeleton bones on the dark ground.
const BONE = 'rgba(255,255,255,0.08)';

// The heading's date reads like the rest of the app ("Tue 17 Nov").
const formatDate = (isoOrTs) => dayLabel(isoOrTs) || longDate(isoOrTs);

function isPrivateLesson(lessonType) {
  return lessonType !== 'group' && lessonType !== 'public';
}

const NO_POINTS = [];
const TIER_ORDER = { critical: 0, important: 1, supporting: 2 };

function sortFocusPoints(fps) {
  return [...fps]
    .sort((a, b) => (TIER_ORDER[a.tier] ?? 3) - (TIER_ORDER[b.tier] ?? 3));
}

function NotePicker({ visible, allNotes, linkedIds, onToggle, onDone }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onDone}>
      <View style={s.pickerOverlay}>
        <View style={[s.pickerSheet, { paddingBottom: Math.max(insets.bottom, 16) + 16 }]}>
          <View style={s.pickerHandle} />
          <View style={s.pickerHeader}>
            <Text style={s.pickerTitle}>Link a note</Text>
            <TouchableOpacity
              onPress={onDone}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              style={s.pickerDoneBtn}
            >
              <Text style={s.pickerDone}>Done</Text>
            </TouchableOpacity>
          </View>
          {allNotes.length === 0 ? (
            <Text style={s.pickerEmpty}>No notes yet. Create a note first.</Text>
          ) : (
            <FlatList
              data={allNotes}
              keyExtractor={(n) => n.id}
              contentContainerStyle={{ paddingHorizontal: Dome.textSide, paddingBottom: 16 }}
              renderItem={({ item }) => {
                const isLinked = linkedIds.includes(item.id);
                return (
                  <TouchableOpacity
                    style={s.pickerItem}
                    onPress={() => onToggle(item)}
                    activeOpacity={0.75}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: isLinked }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={s.pickerItemTitle} numberOfLines={1}>
                        {item.title || 'Untitled'}
                      </Text>
                      {item.content ? (
                        <Text style={s.pickerItemPreview} numberOfLines={1}>{item.content}</Text>
                      ) : null}
                    </View>
                    <View style={[s.pickerCheck, isLinked && s.pickerCheckActive]}>
                      {isLinked && <Ionicons name="checkmark" size={14} color={Dome.onGold} />}
                    </View>
                  </TouchableOpacity>
                );
              }}
            />
          )}
        </View>
      </View>
    </Modal>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────

// Icons drawn in the designs.
function ChevronDown({ size = 13, up = false }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={Dome.link} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <Path d={up ? 'M5 15l7-7 7 7' : 'M5 9l7 7 7-7'} />
    </Svg>
  );
}
function PlusIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={Dome.fg1} strokeWidth={2.2} strokeLinecap="round">
      <Path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

// A question the coach covered: tap to read the reply, when there is one.
function QuestionRow({ q }) {
  const [open, setOpen] = useState(false);
  const reply = (q.reply || '').trim();
  return (
    <TouchableOpacity
      style={s.questionRow}
      onPress={() => setOpen((v) => !v)}
      disabled={!reply}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityState={{ expanded: open, disabled: !reply }}
    >
      <View style={s.questionHead}>
        <Text style={s.questionText}>{q.message}</Text>
        {reply ? <ChevronDown size={14} up={open} /> : null}
      </View>
      {open && reply ? <Text style={s.questionReply}>{reply}</Text> : null}
    </TouchableOpacity>
  );
}

// Summary / Focus points / Notes — the glass pill of DL-ClassDetail, with the
// design's widths (the middle tab carries the longest label).
// DL-Motion-Tabs: the white pill slides (left + width, 320 ms,
// cubic-bezier(.3,.8,.2,1)) to the tapped tab; it carries a black copy of the
// labels that counter-slides, so the label under it reads black at every
// frame. Until every tab is measured the selected tab draws its own pill.
const TAB_FLEX = { summary: 1, focus: 1.35, notes: 0.9 };
const PILL_EASE = Easing.bezier(0.3, 0.8, 0.2, 1);
function TabLabel({ o, on, soft }) {
  return (
    <Text style={[s.tabText, on && s.tabTextOn]} numberOfLines={1}>
      {o.label}
      {o.badge != null ? (
        <Text style={[s.tabBadge, on && { color: soft ? '#6A6A6A' : '#000000' }]}>{` ${o.badge}`}</Text>
      ) : null}
    </Text>
  );
}
function LessonTabs({ options, value, onChange, reduceMotion, softBadge }) {
  const [frames, setFrames] = useState({});
  const index = Math.max(0, options.findIndex((o) => o.key === value));
  const pos = useRef(new Animated.Value(index)).current;
  const shownRef = useRef(index);
  const measured = options.every((o) => frames[o.key]);
  useEffect(() => {
    if (shownRef.current === index) return undefined;
    shownRef.current = index;
    if (reduceMotion || !measured) { pos.setValue(index); return undefined; }
    const a = Animated.timing(pos, { toValue: index, duration: 320, easing: PILL_EASE, useNativeDriver: false });
    a.start();
    return () => a.stop();
  }, [index]);
  const onTabLayout = (key) => (e) => {
    const { x, y, width, height } = e.nativeEvent.layout;
    setFrames((f) => {
      const o = f[key];
      if (o && o.x === x && o.y === y && o.w === width && o.h === height) return f;
      return { ...f, [key]: { x, y, w: width, h: height } };
    });
  };
  let pill = null;
  if (measured) {
    const range = options.map((_, i) => i);
    const xs = options.map((o) => frames[o.key].x);
    const ws = options.map((o) => frames[o.key].w);
    const single = options.length < 2;
    const left = single ? xs[0] : pos.interpolate({ inputRange: range, outputRange: xs, extrapolate: 'clamp' });
    const width = single ? ws[0] : pos.interpolate({ inputRange: range, outputRange: ws, extrapolate: 'clamp' });
    const innerLeft = single ? -xs[0] : pos.interpolate({ inputRange: range, outputRange: xs.map((x) => -x), extrapolate: 'clamp' });
    const f0 = frames[options[0].key];
    pill = (
      <Animated.View pointerEvents="none" style={[s.tabPill, { top: f0.y, height: f0.h, left, width }]}>
        <Animated.View style={{ position: 'absolute', top: 0, left: innerLeft }}>
          {options.map((o) => {
            const f = frames[o.key];
            return (
              <View key={o.key} style={[s.tab, { position: 'absolute', top: 0, left: f.x, width: f.w, height: f.h }]}>
                <TabLabel o={o} on soft={softBadge} />
              </View>
            );
          })}
        </Animated.View>
      </Animated.View>
    );
  }
  return (
    <Glass radius={24} style={s.tabs} accessibilityRole="tablist" accessibilityLabel="Lesson sections">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <TouchableOpacity
            key={o.key}
            onPress={() => onChange(o.key)}
            onLayout={onTabLayout(o.key)}
            activeOpacity={0.75}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={[s.tab, { flex: TAB_FLEX[o.key] || 1 }, on && !measured && s.tabOn]}
          >
            <TabLabel o={o} on={on && !measured} soft={softBadge} />
          </TouchableOpacity>
        );
      })}
      {pill}
    </Glass>
  );
}

function FocusCard({ index, total, focus, label }) {
  const head = label ? `${label} · focus ${index + 1}` : `Focus ${index + 1}`;
  return (
    <DomeCard
      tone={!label && index === 0 ? 'warm' : 'cool'}
      style={s.cardGutter}
      contentStyle={s.focusCardInner}
      accessibilityLabel={`${label ? `${label}, focus` : 'Focus'} ${index + 1} of ${total}: ${focus.name}${focus.subtitle ? `. ${focus.subtitle}` : ''}`}
    >
      <Text style={DomeText.meta}>{head}</Text>
      <Text style={s.focusTitle} numberOfLines={2}>{focus.name}</Text>
      {!!focus.subtitle && (
        <Text style={s.focusBody} numberOfLines={2}>{focus.subtitle}</Text>
      )}
    </DomeCard>
  );
}

function LinkedNoteCard({ note, onPress }) {
  return (
    <DomeCard
      tone="cool"
      style={s.cardGutter}
      contentStyle={s.noteCardInner}
      onPress={onPress}
      accessibilityLabel={`Your note: ${note.title || 'Untitled'}`}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        {note.title && note.content ? (
          <Text style={s.noteHead} numberOfLines={1}>{note.title}</Text>
        ) : null}
        <Text style={s.noteBody} numberOfLines={4}>{note.content || note.title || 'Untitled'}</Text>
        <Text style={s.noteMeta} numberOfLines={1}>
          {['Your note', dayLabel(note.updated_at || note.created_at)].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <View style={s.noteArrow}>
        <ArrowUpRight size={12} color={Dome.fg1} />
      </View>
    </DomeCard>
  );
}

// A tab with its own frame fades in once it is on screen: started any earlier,
// the native driver has no view to animate and it could stay invisible.
function FadeIn({ off, children }) {
  const v = useRef(new Animated.Value(off ? 1 : 0)).current;
  useEffect(() => {
    if (off) return undefined;
    const a = Animated.timing(v, { toValue: 1, duration: 220, easing: Easing.out(Easing.quad), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <Animated.View style={{ flex: 1, opacity: v }}>{children}</Animated.View>;
}

// ─── Main screen ──────────────────────────────────────────────────────

export default function ClassDetailScreen({ route, navigation }) {
  // `preview` (DEV only, src/dev/DevCoupleHome): { item, pair, questions, notes }
  // handed in whole — nothing is fetched.
  // Ignored in release builds.
  const { inputId } = route.params || {};
  const preview = __DEV__ ? (route.params?.preview || null) : null;
  const insets = useSafeAreaInsets();
  const [item, setItem] = useState(null);
  const [linkedNotes, setLinkedNotes] = useState([]);
  const [allNotes, setAllNotes] = useState([]);
  const [activeTab, setActiveTab] = useState('summary');
  const [pickerVisible, setPickerVisible] = useState(false);
  const [asking, setAsking] = useState(false);
  const [coveredQuestions, setCoveredQuestions] = useState([]);
  // A couple lesson's shared points ("Together").
  const [sharedPoints, setSharedPoints] = useState([]);
  // The lesson isn't in the list (deleted, or not visible to this dancer).
  const [notFound, setNotFound] = useState(false);
  // Its focus points aren't ready yet: the "Not ready yet" sheet, then back.
  const [notReady, setNotReady] = useState(false);

  // DL-Motion-Tabs: the new tab's content fades in (220 ms ease-out) as the
  // pill slides; Reduce Motion switches at once.
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
  }, []);
  const tabFade = useRef(new Animated.Value(1)).current;
  function changeTab(key) {
    if (key === activeTab) return;
    setActiveTab(key);
    if (reduceMotion) { tabFade.setValue(1); return; }
    tabFade.setValue(0);
    Animated.timing(tabFade, { toValue: 1, duration: 220, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }

  async function load() {
    if (preview) {
      setItem(preview.item || null);
      setLinkedNotes(preview.notes || []);
      setAllNotes(preview.notes || []);
      setCoveredQuestions(preview.questions || []);
      setSharedPoints(preview.shared || []);
      return;
    }
    try {
      const [inputs, notes, linked, covered] = await Promise.all([
        getClassInputs(), getNotes(), getNotesLinkedToClass(inputId),
        getQuestionsCoveredInClass(inputId).catch(() => []),
      ]);
      let found = (inputs || []).find((i) => i.id === inputId);
      // Opened from a notification for a lesson newer than the 60 s list
      // cache: fetch the list again once before giving up.
      if (!found) {
        invalidateCache('classInputs');
        const fresh = await getClassInputs().catch(() => []);
        found = (fresh || []).find((i) => i.id === inputId);
      }
      setLinkedNotes(linked || []);
      setAllNotes(notes || []);
      setCoveredQuestions(covered || []);
      if (!found) { setNotFound(true); return; }
      setNotFound(false);
      setFocusTab(await lessonHasFocusTab(found.id).catch(() => false));
      setItem(found);
      if (lessonPrep(found)) setNotReady(true);
      if (isCoupleLessonItem(found)) {
        getCoupleLessonFocusPoints(found.id).then(setSharedPoints).catch(() => {});
      }
    } catch {
      if (!itemRef.current) setNotFound(true);
    }
  }
  const itemRef = useRef(null);
  itemRef.current = item;

  // Design page 13: the timeline and cards, when the lesson's coach has them.
  const [focusTab, setFocusTab] = useState(false);
  const live = focusTab && !preview;
  const lessonFocus = useStudentLessonFocus(item, live);
  const pv = usePointVideos(live ? item?.id : null, lessonFocus.lesson?.points || NO_POINTS);

  // On every focus: a note added from here (NoteDetail) shows at once.
  useFocusEffect(useCallback(() => { load(); }, [inputId])); // eslint-disable-line react-hooks/exhaustive-deps

  function handleToggleNote(note) {
    if (preview) return;
    const isLinked = note.linked_class_input_id === inputId;
    const updated = { ...note, linked_class_input_id: isLinked ? null : inputId };
    if (isLinked) {
      setLinkedNotes((prev) => prev.filter((n) => n.id !== note.id));
    } else {
      setLinkedNotes((prev) => [...prev, updated]);
    }
    setAllNotes((prev) => prev.map((n) => (n.id === note.id ? updated : n)));
    saveNote(updated);
  }

  const backLabel = backLabelFor(navigation, route);
  // The note button floats at the foot, where the tab bar sits on the tabs.
  const footBottom = Math.max(insets.bottom - 8, 14);
  const bottomPad = footBottom + 60 + 38;

  if (!item && notFound) {
    return (
      <DomeScreen>
        <View style={s.topBar}>
          <BackPill label={backLabel} onPress={() => navigation.goBack()} />
        </View>
        <Text style={s.placeholder}>This lesson isn't available any more.</Text>
      </DomeScreen>
    );
  }

  if (!item) {
    return (
      <DomeScreen>
        <View style={s.topBar}>
          <BackPill label={backLabel} onPress={() => navigation.goBack()} />
        </View>

        <View style={s.header}>
          <SkeletonBox width={170} height={13} borderRadius={4} style={{ backgroundColor: BONE }} />
          <SkeletonBox width="82%" height={28} borderRadius={6} style={{ backgroundColor: BONE, marginTop: 10 }} />
          <SkeletonBox width="55%" height={28} borderRadius={6} style={{ backgroundColor: BONE, marginTop: 6 }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 14 }}>
            <SkeletonBox width={28} height={28} borderRadius={14} style={{ backgroundColor: BONE }} />
            <SkeletonBox width={130} height={13} borderRadius={4} style={{ backgroundColor: BONE }} />
          </View>
        </View>

        <View style={s.tabsWrap}>
          <SkeletonBox width="100%" height={48} borderRadius={24} style={{ backgroundColor: BONE }} />
        </View>

        <DomeCard tone="cool" style={[s.cardGutter, { marginTop: 16 }]} contentStyle={[s.summaryInner, { gap: 10, paddingBottom: 22 }]}>
          <SkeletonBox width="100%" height={13} borderRadius={4} style={{ backgroundColor: BONE }} />
          <SkeletonBox width="95%" height={13} borderRadius={4} style={{ backgroundColor: BONE }} />
          <SkeletonBox width="88%" height={13} borderRadius={4} style={{ backgroundColor: BONE }} />
          <SkeletonBox width="70%" height={13} borderRadius={4} style={{ backgroundColor: BONE }} />
        </DomeCard>
      </DomeScreen>
    );
  }

  const linkedIds = linkedNotes.map((n) => n.id);
  const title = item.title || item.ai_primary_focus || 'Lesson';
  const isRecorded = !!item.transcript;
  const teacherDisplay = item.teacher_name || item._teacher_fallback || null;
  // Same filter as the Lessons list and Train (lessonFocusPoints.js), so the
  // count on the tab matches theirs: own points + the pair's shared ones.
  const focusPoints = sortFocusPoints(ownLessonFocusPoints(item));
  const together = sortFocusPoints(sharedPoints);
  const focusTotal = focusPoints.length + together.length;
  const isCoupleLesson = isCoupleLessonItem(item);
  const lessonTypeLabel = item.lesson_type
    ? (isCoupleLesson
        ? 'Private couple lesson'
        : isPrivateLesson(item.lesson_type) ? 'Private' : 'Group')
    : null;
  // Board DL-ClassDetail: a couple lesson reads "Tue 17 Nov · Private couple lesson".
  const metaLine = [
    formatDate(item.created_at),
    lessonTypeLabel,
    isCoupleLesson ? null : (isRecorded ? 'Recorded' : 'Manual input'),
  ].filter(Boolean).join(' · ');
  const lessonSummary = summaryFrom(item);
  const liveCount = lessonFocus.lesson ? lessonFocus.lesson.points.length : focusTotal;
  const tabsOf = (n) => [
    { key: 'summary', label: 'Summary' },
    { key: 'focus', label: 'Focus points', badge: n > 0 ? n : null },
    { key: 'notes', label: 'Notes', badge: linkedNotes.length > 0 ? linkedNotes.length : null },
  ];
  const liveHead = live ? (
    <>
      <LessonHeader
        title={title}
        coachName={firstName(teacherDisplay)}
        right={pv.videos.length ? <VideosButton count={pv.videos.length} onPress={() => navigation.navigate('Videos', { classId: item.id, couple: isCoupleLesson })} /> : null}
        meta={pv.videos.length ? null : [
          formatDate(item.created_at),
          isCoupleLesson ? 'Couple' : isPrivateLesson(item.lesson_type) ? 'Private' : 'Group',
          lessonFocus.lesson?.durationMin && isPrivateLesson(item.lesson_type) ? `${lessonFocus.lesson.durationMin} min` : null,
        ].filter(Boolean).join(' · ')}
        backLabel={backLabel}
        onBack={() => navigation.goBack()}
      />
      <View style={{ paddingHorizontal: Dome.side, paddingTop: 15, paddingBottom: 14 }}>
        <LessonTabs softBadge value={activeTab} onChange={changeTab} reduceMotion={reduceMotion} options={tabsOf(liveCount)} />
      </View>
    </>
  ) : null;
  if (live && activeTab === 'focus') {
    return (
      <CoupleTone on={isCoupleLesson}>
        <DomeScreen>
          {liveHead}
          <FadeIn off={reduceMotion}>
            <StudentFocusTab pv={pv} focus={lessonFocus} coachName={firstName(teacherDisplay)} />
          </FadeIn>
          <NotReadySheet visible={notReady} lessonTitle={title} onClose={() => { setNotReady(false); navigation.goBack(); }} />
        </DomeScreen>
      </CoupleTone>
    );
  }

  return (
    <CoupleTone on={isCoupleLesson}>
    <DomeScreen>
      {liveHead}
      <ScrollView
        contentContainerStyle={{ paddingBottom: bottomPad }}
        showsVerticalScrollIndicator={false}
        style={live ? { marginTop: -14 } : null}
      >
        {live ? null : (
        <>
        {/* ── Back ── */}
        <View style={s.topBar}>
          <BackPill label={backLabel} onPress={() => navigation.goBack()} />
        </View>

        {/* ── Heading: date · type · source, title, coach ── */}
        <View style={s.header}>
          <Text style={DomeText.meta}>{metaLine}</Text>
          <Text style={[DomeText.h1, { marginTop: 6 }]} numberOfLines={3}>{title}</Text>
          {!!teacherDisplay && (
            <View style={s.teacherRow}>
              <Initials name={teacherDisplay} size={28} />
              <Text style={s.teacherText} numberOfLines={1} ellipsizeMode="tail">
                with {teacherDisplay}
              </Text>
            </View>
          )}
        </View>

        {/* ── Tabs (Summary / Focus points / Notes) ── */}
        <View style={s.tabsWrap}>
          <LessonTabs
            value={activeTab}
            onChange={changeTab}
            reduceMotion={reduceMotion}
            options={tabsOf(focusTotal)}
          />
        </View>
        </>
        )}

        <Animated.View style={{ opacity: tabFade }}>
        {/* ── Summary tab ── */}
        {activeTab === 'summary' && (
          <>
            {isSummaryEmpty(lessonSummary) && coveredQuestions.length === 0 ? (
              <Text style={s.placeholder}>No summary yet for this lesson.</Text>
            ) : (
              <LessonSummary
                summary={lessonSummary}
                aside={live && pv.videos.length ? <GivenBy coachName={firstName(teacherDisplay)} date={item.created_at} /> : null}
                questions={coveredQuestions.length > 0 ? (
                  <>
                    <View style={s.sectionHead}>
                      <Text style={DomeText.h2}>Questions covered</Text>
                      <Text style={DomeText.meta}>{coveredQuestions.length}</Text>
                    </View>
                    <DomeCard tone="cool" style={s.cardGutter} contentStyle={{ paddingVertical: 5 }}>
                      {coveredQuestions.map((q, i) => (
                        <View key={q.id}>
                          {i > 0 && <View style={s.rowLine} />}
                          <QuestionRow q={q} />
                        </View>
                      ))}
                    </DomeCard>
                  </>
                ) : null}
              />
            )}
          </>
        )}

        {/* ── Focus points tab ── */}
        {activeTab === 'focus' && (
          <>
            {focusPoints.length > 0 ? (
              <View style={s.list}>
                {focusPoints.map((fp, idx) => (
                  <FocusCard key={fp.id || idx} index={idx} total={focusPoints.length} focus={fp} />
                ))}
              </View>
            ) : together.length === 0 ? (
              <Text style={s.placeholder}>No focus points extracted from this lesson.</Text>
            ) : null}
            {together.length > 0 ? (
              <>
                <View style={[s.sectionHead, focusPoints.length === 0 && { paddingTop: 16 }]}>
                  <Text style={DomeText.h2}>Together</Text>
                  <Text style={DomeText.meta}>{together.length}</Text>
                </View>
                <View style={{ gap: 10 }}>
                  {together.map((fp, idx) => (
                    <FocusCard key={fp.id || idx} index={idx} total={together.length} focus={fp} label="Together" />
                  ))}
                </View>
              </>
            ) : null}
          </>
        )}

        {/* ── Notes tab ── */}
        {activeTab === 'notes' && (
          <>
            {linkedNotes.length === 0 ? (
              <DomeCard tone="cool" style={[s.cardGutter, { marginTop: 16 }]} contentStyle={s.emptyNotesInner}>
                <Text style={s.noteTitle}>No notes linked</Text>
                <Text style={[DomeText.bodySecondary, { marginTop: 4 }]}>Tie a saved note to this lesson.</Text>
                <GhostButton
                  label="Link a note"
                  icon="add"
                  onPress={() => setPickerVisible(true)}
                  style={{ alignSelf: 'flex-start', marginTop: 16 }}
                />
              </DomeCard>
            ) : (
              <View style={s.list}>
                {linkedNotes.map((note) => (
                  <LinkedNoteCard
                    key={note.id}
                    note={note}
                    onPress={() => navigation.navigate('NoteDetail', { noteId: note.id, backLabel: title })}
                  />
                ))}
                <GhostButton
                  label="Link another note"
                  icon="add"
                  onPress={() => setPickerVisible(true)}
                  style={{ alignSelf: 'flex-start', marginLeft: Dome.side, marginTop: 6 }}
                />
              </View>
            )}
          </>
        )}
        </Animated.View>
      </ScrollView>

      {/* The page fades out under the foot's note button. */}
      <LinearGradient
        colors={['rgba(5,7,11,0)', 'rgba(5,7,11,0.9)', Dome.bg]}
        locations={[0, 0.7, 1]}
        style={s.fade}
        pointerEvents="none"
      />
      <TouchableOpacity
        style={[s.noteBtn, { bottom: footBottom }]}
        onPress={() => navigation.navigate('NoteDetail', { linked_class_input_id: inputId, backLabel: title })}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel="Add a note to this lesson"
      >
        <Glass radius={30} style={s.noteBtnIn}>
          <PlusIcon />
          <Text style={s.noteBtnTxt}>Note</Text>
        </Glass>
      </TouchableOpacity>
      {/* The assistant, bottom right (board DL-ClassDetail). */}
      <AssistantButton style={[s.ai, { bottom: footBottom }]} onPress={() => setAsking(true)} />
      <AssistantSheet visible={asking} role="student" navigation={navigation} onClose={() => setAsking(false)} />

      <NotReadySheet
        visible={notReady}
        lessonTitle={title}
        onClose={() => { setNotReady(false); navigation.goBack(); }}
      />

      <NotePicker
        visible={pickerVisible}
        allNotes={allNotes}
        linkedIds={linkedIds}
        onToggle={handleToggleNote}
        onDone={() => setPickerVisible(false)}
      />
    </DomeScreen>
    </CoupleTone>
  );
}

const s = StyleSheet.create({
  // ── Top bar / heading ───────────────────────────────────
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Dome.side,
    height: 44,
  },
  header: {
    paddingHorizontal: Dome.textSide,
    paddingTop: 26,
  },
  teacherRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginTop: 12,
  },
  teacherText: {
    flexShrink: 1,
    fontFamily: Fonts.regular,
    fontSize: 15,
    color: Dome.link,
  },

  // ── Tabs ────────────────────────────────────────────────
  tabsWrap: {
    paddingHorizontal: Dome.side,
    paddingTop: 26,
  },
  tabs: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 5,
    gap: 2,
  },
  tab: {
    height: 38,
    borderRadius: 19,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 0,
  },
  tabOn: { backgroundColor: '#FFFFFF' },
  tabPill: { position: 'absolute', borderRadius: 19, backgroundColor: '#FFFFFF', overflow: 'hidden' },
  tabText: {
    fontFamily: Fonts.regular,
    fontSize: 15,
    color: Dome.link,
  },
  tabTextOn: {
    fontFamily: Fonts.semiBold,
    color: '#000000',
  },
  tabBadge: {
    fontFamily: Fonts.medium,
    fontSize: 15,
    color: Dome.fg1,
  },

  // ── Cards ───────────────────────────────────────────────
  cardGutter: { marginHorizontal: Dome.side },
  list: { gap: 10, marginTop: 16 },
  summaryInner: {
    paddingTop: 20,
    paddingHorizontal: 22,
    paddingBottom: 8,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: Dome.textSide,
    paddingTop: 30,
    paddingBottom: 10,
  },
  questionRow: {
    minHeight: 44,
    justifyContent: 'center',
    paddingVertical: 15,
    paddingLeft: 22,
    paddingRight: 20,
  },
  questionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  questionReply: {
    ...DomeText.bodySecondary,
    marginTop: 8,
  },
  questionText: {
    flex: 1,
    minWidth: 0,
    fontFamily: Fonts.regular,
    fontSize: 16,
    lineHeight: 21,
    color: Dome.fg1,
  },
  rowLine: {
    height: 1,
    marginLeft: 22,
    backgroundColor: Dome.hairline,
  },

  // ── Focus point cards ──────────────────────────────────
  focusCardInner: {
    paddingTop: 20,
    paddingBottom: 18,
    paddingLeft: 22,
    paddingRight: 18,
  },
  focusTitle: {
    ...DomeText.cardTitle,
    marginTop: 4,
  },
  focusBody: {
    ...DomeText.bodySecondary,
    marginTop: 6,
    paddingRight: 6,
  },

  // ── Linked notes ────────────────────────────────────────
  noteCardInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingTop: 20,
    paddingBottom: 18,
    paddingLeft: 22,
    paddingRight: 16,
  },
  noteTitle: {
    fontFamily: Fonts.medium,
    fontSize: 17,
    lineHeight: 22,
    color: Dome.fg1,
  },
  noteHead: {
    fontFamily: Fonts.medium,
    fontSize: 16,
    lineHeight: 23,
    color: Dome.fg1,
  },
  noteBody: {
    ...DomeText.body,
  },
  noteMeta: {
    ...DomeText.meta,
    marginTop: 8,
  },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 120 },
  noteBtn: { position: 'absolute', left: Dome.side, height: 60 },
  ai: { position: 'absolute', right: 16 },
  noteBtnIn: {
    height: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingLeft: 20,
    paddingRight: 24,
    shadowOpacity: 0.55,
    shadowRadius: 17,
    shadowOffset: { width: 0, height: 14 },
  },
  noteBtnTxt: { fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1 },
  noteArrow: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(255,255,255,0.10)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  emptyNotesInner: {
    paddingTop: 20,
    paddingBottom: 20,
    paddingHorizontal: 22,
  },

  // ── Note picker sheet (dark) ────────────────────────────
  pickerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  pickerSheet: {
    backgroundColor: Dome.glassBottom,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: Dome.border,
    maxHeight: '75%',
  },
  pickerHandle: {
    width: 36,
    height: 4,
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 10,
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: Dome.textSide,
    paddingRight: 12,
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: Dome.rowLine,
  },
  pickerTitle: {
    ...DomeText.h2,
  },
  pickerDoneBtn: {
    minHeight: 44,
    paddingHorizontal: 10,
    justifyContent: 'center',
  },
  pickerDone: {
    fontFamily: Fonts.semiBold,
    fontSize: 16,
    color: Dome.gold,
  },
  pickerEmpty: {
    ...DomeText.bodySecondary,
    textAlign: 'center',
    paddingTop: 32,
    paddingHorizontal: Dome.textSide,
  },
  pickerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 60,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Dome.rowLine,
    gap: 12,
  },
  pickerItemTitle: {
    fontFamily: Fonts.medium,
    fontSize: 16,
    color: Dome.fg1,
    marginBottom: 2,
  },
  pickerItemPreview: {
    ...DomeText.small,
  },
  pickerCheck: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.32)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerCheckActive: {
    backgroundColor: Dome.gold,
    borderColor: Dome.gold,
  },

  placeholder: {
    ...DomeText.bodySecondary,
    textAlign: 'center',
    paddingVertical: 32,
    paddingHorizontal: Dome.textSide,
  },
});
