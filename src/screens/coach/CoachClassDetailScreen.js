import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  TextInput,
  FlatList,
  Alert,
  Linking,
} from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path } from 'react-native-svg';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from '@react-navigation/native';
import { Fonts } from '../../theme';
import { Dome, DomeText } from '../../theme/dome';
import { DomeScreen, DomeCard, Glass, BackPill, Segmented, GoldButton, Initials } from '../../components/dome';
import { ArrowUpRight } from '../../components/dome/icons';
import { Pulse } from '../../components/GroupSwitchSkeleton';
import { coachHasFocusTab } from '../../services/lessons/focusTab';
import LessonSummary from '../../components/lessons/LessonSummary';
import { isSummaryEmpty, summaryFrom } from '../../components/lessons/lessonSummaryData';
import { GivenBy } from '../../components/coach/live/LiveLastLesson';
import CoachFocusTab from '../../components/lessons/focus/CoachFocusTab';
import { useCoachData } from '../../context/CoachDataContext';
import {
  getCoachClassDetail,
  setStudentAttendance,
  getMyStudents,
  getCoachUnlinkedNotes,
  linkNoteToClass,
  unlinkNoteFromClass,
} from '../../storage/coachStorage';

// ─── Coach ▸ a lesson (Dome: DC-LessonDetail, -Attendance, -Notes) ──────────
// The lesson's date, kind and length over its title, then three tabs:
// Summary (what was covered, its focus points), Attendance (who was there —
// the coach's mark beside each dancer's own reply) and Notes (the coach's
// notes tied to it).

const CHIP = 'rgba(255,255,255,0.10)';
const DANGER_TXT = '#FF6B5E';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad2 = (n) => String(n).padStart(2, '0');

// "Thu 26 Nov" (with the year when it isn't this one).
function formatDay(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const y = d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : '';
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}${y}`;
}

function relativeDate(iso) {
  const ts = new Date(iso).getTime();
  const days = Math.floor((Date.now() - ts) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  const d = new Date(ts);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

// "Yesterday at 18:42", "Thu 26 Nov at 09:10".
function noteWhen(iso) {
  const d = new Date(iso);
  const now = new Date();
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  const head = diff === 0 ? 'Today' : diff === 1 ? 'Yesterday' : formatDay(iso);
  return `${head} at ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

// The way back is named after where the coach came from.
function backLabelFor(navigation, route) {
  try {
    const st = navigation.getState?.();
    const idx = st?.routes?.findIndex((r) => r.key === route.key) ?? -1;
    const prev = idx > 0 ? st.routes[idx - 1] : null;
    if (!prev) return 'Back';
    if (prev.name === 'CoachMainTabs') {
      const tab = prev.state?.routes?.[prev.state.index ?? 0]?.name;
      return tab === 'STUDENTS' ? 'Students' : tab === 'DASHBOARD' ? 'Home' : 'Lessons';
    }
    return { StudentDetail: 'Student', CoupleDetail: 'Couple', Notifications: 'Notifications', ActionNeeded: 'Back' }[prev.name] || 'Back';
  } catch (_) {
    return 'Back';
  }
}

// ─── Icons drawn in the designs ─────────────────────────────────────────────
function ChevronDown({ up = false }) {
  return (
    <Svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke={Dome.link} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <Path d={up ? 'M5 15l7-7 7 7' : 'M5 9l7 7 7-7'} />
    </Svg>
  );
}
function PlusIcon({ size = 18, width = 2.2, color = Dome.fg1 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={width} strokeLinecap="round">
      <Path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

// ─── Mismatch / status helpers ──────────────────────────────────────────────

// Returns the meta line shown under each student's name. The student's
// reply gets the spotlight — the coach's mark is shown next to it on the
// explicit Present/Absent toggle.
function attendanceStatus(att) {
  const c = att.attendance || 'pending';
  const sr = att.studentResponse;
  const studentSaid = sr ? (sr.attended ? 'yes' : 'no') : null;

  // Mismatch (coach decided + student replied with the opposite answer)
  if (c !== 'pending' && studentSaid && c !== studentSaid) {
    return {
      kind: 'mismatch',
      meta: studentSaid === 'yes' ? 'Said present' : 'Said absent',
    };
  }

  if (!studentSaid) {
    return { kind: 'no-reply', meta: 'Awaiting reply' };
  }
  if (studentSaid === 'yes') {
    return { kind: 'said-yes', meta: 'Said present' };
  }
  return { kind: 'said-no', meta: 'Said absent' };
}

// ─── Present / Absent (the coach's mark) ────────────────────────────────────
//
// Two words in a dark pill; the coach's pick is white. The dancer's own
// reply, when the coach hasn't picked it, shows as a faint fill on its side.
// When `disabled` (private lessons) the pill is dimmed and taps are ignored.

function SegmentedToggle({ value, studentSaid, onChange, disabled, name }) {
  const onPick = (v) => { if (!disabled) onChange?.(v); };
  const cell = (v, label) => {
    const on = value === v;
    const hint = !on && studentSaid === v;
    return (
      <TouchableOpacity
        activeOpacity={disabled ? 1 : 0.75}
        onPress={() => onPick(v)}
        style={[seg.cell, on && seg.cellOn, hint && seg.cellHint]}
        accessibilityRole="button"
        accessibilityState={{ selected: on, disabled }}
        accessibilityLabel={`${label}${name ? `, ${name}` : ''}`}
        hitSlop={{ top: 4, bottom: 4 }}
      >
        <Text style={[seg.txt, on && seg.txtOn, hint && seg.txtHint]}>{label}</Text>
      </TouchableOpacity>
    );
  };
  return (
    <View style={[seg.outer, disabled && seg.outerDisabled]}>
      {cell('yes', 'Present')}
      {cell('no', 'Absent')}
    </View>
  );
}

const seg = StyleSheet.create({
  outer: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 42,
    borderRadius: 21,
    paddingHorizontal: 4,
    backgroundColor: 'rgba(0,0,0,0.32)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    flexShrink: 0,
  },
  outerDisabled: { opacity: 0.6 },
  cell: { height: 34, paddingHorizontal: 9, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  cellOn: { backgroundColor: '#FFFFFF', paddingHorizontal: 11 },
  cellHint: { backgroundColor: 'rgba(255,255,255,0.08)' },
  txt: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  txtOn: { fontFamily: Fonts.semiBold, color: '#000000' },
  txtHint: { color: Dome.link },
});

// ─── Attendance row ─────────────────────────────────────────────────────────

function AttendanceRow({ att, status, onSetCoach, busy }) {
  const isMismatch = status.kind === 'mismatch';
  return (
    <View style={rowS.row}>
      {att.photoUrl ? (
        <Image source={{ uri: att.photoUrl }} style={rowS.photo} />
      ) : (
        <Initials name={att.name} size={36} fontSize={11} rim={0.14} />
      )}

      <View style={rowS.body}>
        <Text style={rowS.name} numberOfLines={1}>{att.name}</Text>
        <Text style={[rowS.meta, isMismatch && { color: DANGER_TXT }]} numberOfLines={1}>
          {status.meta}
        </Text>
      </View>

      <SegmentedToggle
        value={att.attendance || 'pending'}
        studentSaid={
          att.studentResponse
            ? (att.studentResponse.attended ? 'yes' : 'no')
            : null
        }
        onChange={(v) => onSetCoach?.(att, v)}
        disabled={att.isPrivateOnly || busy}
        name={att.name}
      />

      {busy ? (
        <ActivityIndicator size="small" color={Dome.fg1} style={rowS.busy} />
      ) : null}
    </View>
  );
}

const rowS = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingLeft: 17,
    paddingRight: 13,
  },
  photo: { width: 36, height: 36, borderRadius: 18, backgroundColor: Dome.avatar },
  body: { flex: 1, minWidth: 0 },
  name: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  meta: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },
  busy: { position: 'absolute', left: 25, top: 22 },
});

// ─── Modals ─────────────────────────────────────────────────────────────────

function Sheet({ visible, title, onClose, children }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={picker.overlay}>
        <View style={[picker.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={picker.handle} />
          <View style={picker.header}>
            <Text style={picker.title}>{title}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} style={picker.close} accessibilityRole="button" accessibilityLabel="Close">
              <Ionicons name="close" size={20} color={Dome.fg2} />
            </TouchableOpacity>
          </View>
          {children}
        </View>
      </View>
    </Modal>
  );
}

function SearchField({ value, onChangeText, placeholder }) {
  return (
    <Glass radius={24} shadow={false} style={picker.searchWrap}>
      <Ionicons name="search" size={16} color={Dome.fg2} />
      <TextInput
        style={picker.searchInput}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={Dome.muted}
        autoCorrect={false}
        keyboardAppearance="dark"
      />
    </Glass>
  );
}

function StudentPickerModal({ visible, existingIds, onClose, onSelect }) {
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!visible) return;
    setLoading(true);
    getMyStudents()
      .then(s => setStudents(s || []))
      .catch(() => setStudents([]))
      .finally(() => setLoading(false));
  }, [visible]);

  const q = search.trim().toLowerCase();
  const remaining = students.filter(s => !existingIds.has(s.id));
  const filtered = q
    ? remaining.filter(s => (s.name || '').toLowerCase().includes(q))
    : remaining;

  return (
    <Sheet visible={visible} title="Add student to lesson" onClose={onClose}>
      <SearchField value={search} onChangeText={setSearch} placeholder="Search students…" />
      {loading ? (
        <View style={{ paddingVertical: 30, alignItems: 'center' }}>
          <ActivityIndicator color={Dome.gold} />
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={i => i.id}
          contentContainerStyle={{ paddingHorizontal: Dome.textSide, paddingBottom: 24 }}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => (
            <TouchableOpacity
              style={picker.item}
              onPress={() => onSelect(item)}
              activeOpacity={0.7}
            >
              {item.photoUrl ? (
                <Image source={{ uri: item.photoUrl }} style={picker.itemAvatar} />
              ) : (
                <Initials name={item.name || 'Student'} size={40} />
              )}
              <View style={{ flex: 1 }}>
                <Text style={picker.itemName}>{item.name || 'Student'}</Text>
                {item.danceStyle ? (
                  <Text style={picker.itemSub}>{item.danceStyle}</Text>
                ) : null}
              </View>
            </TouchableOpacity>
          )}
          ListEmptyComponent={
            <Text style={picker.empty}>
              {remaining.length === 0
                ? 'All your students are already on this lesson.'
                : 'No students match your search.'}
            </Text>
          }
        />
      )}
    </Sheet>
  );
}

function NotePickerModal({ visible, onClose, onSelect, onCreateNew }) {
  const [items, setItems] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!visible) return;
    setLoading(true);
    getCoachUnlinkedNotes()
      .then(n => setItems(n || []))
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }, [visible]);

  const q = search.trim().toLowerCase();
  const filtered = q
    ? items.filter(n =>
        (n.title || '').toLowerCase().includes(q) ||
        (n.content || '').toLowerCase().includes(q),
      )
    : items;

  return (
    <Sheet visible={visible} title="Link a note to this lesson" onClose={onClose}>
      <View style={picker.createWrap}>
        <GoldButton full height={52} icon={<PlusIcon color={Dome.onGold} width={2.4} />} label="Create a new note" onPress={onCreateNew} />
      </View>
      <SearchField value={search} onChangeText={setSearch} placeholder="Search existing notes…" />
      {loading ? (
        <View style={{ paddingVertical: 30, alignItems: 'center' }}>
          <ActivityIndicator color={Dome.gold} />
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={i => i.id}
          contentContainerStyle={{ paddingHorizontal: Dome.textSide, paddingBottom: 24 }}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => (
            <TouchableOpacity
              style={picker.item}
              onPress={() => onSelect(item)}
              activeOpacity={0.7}
            >
              <View style={{ flex: 1 }}>
                <Text style={picker.itemName} numberOfLines={1}>
                  {item.title || 'Untitled'}
                </Text>
                {item.content ? (
                  <Text style={picker.itemSub} numberOfLines={2}>
                    {item.content}
                  </Text>
                ) : null}
                <Text style={[picker.itemSub, { color: Dome.muted, marginTop: 4 }]}>
                  {relativeDate(item.updated_at || item.created_at)}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={Dome.muted} />
            </TouchableOpacity>
          )}
          ListEmptyComponent={
            <Text style={picker.empty}>
              {items.length === 0
                ? 'No unlinked notes. Create a new one above.'
                : 'No notes match your search.'}
            </Text>
          }
        />
      )}
    </Sheet>
  );
}

// ─── Main screen ────────────────────────────────────────────────────────────

export default function CoachClassDetailScreen({ route, navigation }) {
  const { classId } = route.params;
  const { refresh } = useCoachData();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('attendance'); // open on Attendance to match the spec
  const [busyStudentId, setBusyStudentId] = useState(null);
  const [studentPickerOpen, setStudentPickerOpen] = useState(false);
  const [notePickerOpen, setNotePickerOpen] = useState(false);

  const [focusTab, setFocusTab] = useState(false);
  const loadDetail = useCallback(async () => {
    try {
      const [detail, on] = await Promise.all([getCoachClassDetail(classId), coachHasFocusTab().catch(() => false)]);
      setFocusTab(on);
      setData(detail);
    } catch (err) {
      console.warn('[CoachClassDetail] load failed:', err);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [classId]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        if (active) await loadDetail();
      })();
      return () => {
        active = false;
      };
    }, [loadDetail]),
  );

  const cls = data?.class;
  const linkedNotes = data?.linkedNotes || [];
  const focusCount = data?.focusCount || 0;
  const isPrivate = !cls ? false : (cls.lesson_type === 'private' || cls.lesson_type == null);
  // A couple lesson is not a group lesson: the roster is the couple, both
  // dancers were there by definition (one alone would be a private lesson),
  // so it has no attendance at all — no tab, no "attended" count.
  const isCouple = cls?.lesson_type === 'couple';
  // The screen opens on Attendance; a couple lesson has none, so Summary.
  const tab = isCouple && activeTab === 'attendance' ? 'summary' : activeTab;

  const attendees = useMemo(() => {
    if (!data) return [];
    if (isPrivate && cls?.student && data.attendees.length === 0) {
      return [
        {
          ...cls.student,
          attendance: 'yes',
          studentResponse: null,
          isPrivateOnly: true,
        },
      ];
    }
    return data.attendees;
  }, [data, isPrivate, cls?.student]);

  // Pending edits to attendance. The toggle writes here, not to the server.
  // Map of studentId → 'yes' | 'no' | 'pending'. Cleared on successful save.
  const [pendingAttendance, setPendingAttendance] = useState({});
  const [savingAttendance, setSavingAttendance] = useState(false);

  const attendeesWithStatus = useMemo(
    () => attendees.map(att => {
      const override = pendingAttendance[att.id];
      const effective = override !== undefined
        ? { ...att, attendance: override }
        : att;
      return {
        att: effective,
        status: attendanceStatus(effective),
        hasUnsaved: override !== undefined,
      };
    }),
    [attendees, pendingAttendance],
  );

  const mismatchCount = attendeesWithStatus.filter(x => x.status.kind === 'mismatch').length;
  const yesCount = attendeesWithStatus.filter(x => x.att.attendance === 'yes').length;
  const totalCount = attendees.length;
  const pendingCount = Object.keys(pendingAttendance).length;

  // ── Mutations ─────────────────────────────────────────────────────────────

  // Coach picks Present or Absent on a row's segmented toggle. The change
  // accumulates in `pendingAttendance` — nothing hits the server until the
  // coach taps "Save changes" below. Tapping the already-active value
  // toggles back to pending. Overriding a student's reply still triggers
  // the destructive-action confirmation up front, but no FPs are deleted
  // until save.
  function handleSetCoach(att, value) {
    const current = att.attendance || 'pending';
    const next = current === value ? 'pending' : value;

    const studentSaid = att.studentResponse
      ? (att.studentResponse.attended ? 'yes' : 'no')
      : null;

    const overridingStudent =
      !!studentSaid && next !== 'pending' && next !== studentSaid;

    if (overridingStudent) {
      const studentLabel = studentSaid === 'yes' ? 'present' : 'absent';
      const newLabel = next === 'yes' ? 'present' : 'absent';
      const tail = next === 'no'
        ? ' On save, the focus points assigned to them from this lesson will be removed.'
        : '';
      Alert.alert(
        "Override student's reply?",
        `${att.name || 'This student'} said they were ${studentLabel}. Marking them ${newLabel} replaces their answer.${tail}`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Override',
            style: 'destructive',
            onPress: () => stagePending(att.id, next),
          },
        ],
      );
      return;
    }
    stagePending(att.id, next);
  }

  // Add (or clear) a pending entry. If the new value matches what's already
  // on the server, drop the entry — the coach un-did their own edit.
  function stagePending(studentId, value) {
    setPendingAttendance(prev => {
      const updated = { ...prev };
      const serverValue =
        data?.attendees.find(a => a.id === studentId)?.attendance || 'pending';
      if (serverValue === value) {
        delete updated[studentId];
      } else {
        updated[studentId] = value;
      }
      return updated;
    });
  }

  function handleDiscardChanges() {
    if (pendingCount === 0) return;
    Alert.alert(
      'Discard changes?',
      `You have ${pendingCount} unsaved change${pendingCount > 1 ? 's' : ''}.`,
      [
        { text: 'Keep editing', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => setPendingAttendance({}),
        },
      ],
    );
  }

  async function handleSaveChanges() {
    if (savingAttendance) return;
    const entries = Object.entries(pendingAttendance);
    if (entries.length === 0) return;
    setSavingAttendance(true);
    try {
      // Persist sequentially so we surface the first failure cleanly. Each
      // call also triggers the server-side FP cleanup when value === 'no'.
      for (const [studentId, value] of entries) {
        await setStudentAttendance(classId, studentId, value);
      }
      setPendingAttendance({});
      await loadDetail();
    } catch (err) {
      Alert.alert('Could not save', String(err?.message || err));
    } finally {
      setSavingAttendance(false);
    }
  }

  async function handleAddStudent(student) {
    setStudentPickerOpen(false);
    setBusyStudentId(student.id);
    // Reset any stale pending for this id; the server is now the truth.
    setPendingAttendance(prev => {
      if (prev[student.id] === undefined) return prev;
      const { [student.id]: _, ...rest } = prev;
      return rest;
    });
    try {
      await setStudentAttendance(classId, student.id, 'yes');
      await loadDetail();
    } catch (err) {
      Alert.alert('Could not add', String(err?.message || err));
    } finally {
      setBusyStudentId(null);
    }
  }

  async function handleLinkExistingNote(note) {
    setNotePickerOpen(false);
    try {
      await linkNoteToClass(note.id, classId);
      await loadDetail();
    } catch (err) {
      Alert.alert('Could not link note', String(err?.message || err));
    }
  }

  function handleCreateNoteForClass() {
    setNotePickerOpen(false);
    navigation.navigate('CoachNoteDetail', { linkedClassInputId: classId });
  }

  async function handleUnlinkNote(note) {
    Alert.alert('Unlink note', 'Remove this note from the lesson? The note itself stays.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Unlink',
        style: 'destructive',
        onPress: async () => {
          setData(prev =>
            prev
              ? { ...prev, linkedNotes: prev.linkedNotes.filter(n => n.id !== note.id) }
              : prev,
          );
          try {
            await unlinkNoteFromClass(note.id);
          } catch (err) {
            Alert.alert('Could not unlink', String(err?.message || err));
            await loadDetail();
          }
        },
      },
    ]);
  }

  // ── Render guards ────────────────────────────────────────────────────────

  const backLabel = backLabelFor(navigation, route);
  const back = <BackPill label={backLabel} onPress={() => navigation.goBack()} />;

  if (loading) {
    return (
      <DomeScreen>
        <View style={s.topBar}>{back}</View>
        <DetailBones />
      </DomeScreen>
    );
  }
  if (!data) {
    return (
      <DomeScreen>
        <View style={s.topBar}>{back}</View>
        <Text style={s.placeholder}>Lesson not found.</Text>
      </DomeScreen>
    );
  }

  // ── Header pieces ────────────────────────────────────────────────────────

  const isProcessing =
    cls.status === 'processing' || cls.status === 'pending' || cls.status === 'extracted';
  const title =
    cls.title ||
    cls.ai_primary_focus ||
    (cls.practice_point_1 || '').split(' ').slice(0, 6).join(' ') ||
    (isPrivate ? 'Private lesson' : isCouple ? 'Couple lesson' : 'Group lesson');

  // Who it was with (a private lesson's dancer, a couple's names) sits in the
  // line over the title with the date, the kind and the length.
  const withWhom = isPrivate
    ? (cls.student?.name || '')
    : isCouple
      ? attendees.map((a) => a.name).filter(Boolean).join(' & ')
      : '';
  const metaLine = [
    formatDay(cls.created_at),
    isPrivate ? 'Private' : isCouple ? 'Couple' : 'Group',
    withWhom || null,
    cls.durationMin != null ? `${cls.durationMin} min` : null,
    cls.recorded ? null : 'Manual input',
  ].filter(Boolean).join(' · ');

  const attendedLabel = totalCount > 0 ? `${yesCount}/${totalCount}` : (isPrivate ? '1/1' : null);

  const existingAttendeeIds = new Set(attendees.map(a => a.id));

  const tabs = [
    { key: 'summary', label: 'Summary', flex: 1 },
    ...(isCouple ? [] : [{ key: 'attendance', label: 'Attendance', badge: attendedLabel, flex: 1.4 }]),
    { key: 'notes', label: 'Notes', badge: linkedNotes.length > 0 ? String(linkedNotes.length) : null, flex: 0.9 },
  ];

  // The lesson's focus points (counted ones: not "other", not past). A
  // private lesson's open its dancer.
  const focusPoints = (cls.focus_points || []).filter(fp => !fp.is_other && fp.status !== 'past');
  const openStudent = isPrivate && cls.student_id
    ? () => navigation.navigate('StudentDetail', { studentId: cls.student_id, studentName: cls.student?.name })
    : null;

  // Notes: the "Note" button floats at the foot; the Save bar of the
  // attendance edits takes the foot when there are any.
  const footBottom = Math.max(insets.bottom - 8, 14);
  const bottomPad = footBottom + 60 + 38;

  // Design page 13: Summary / Focus points / Notes under a compact head;
  // attendance moves behind a button. For the coaches it is switched on for.
  if (focusTab) {
    return (
      <DomeScreen>
        <CoachFocusTab
          key={classId}
          navigation={navigation}
          detail={data}
          reload={loadDetail}
          onChanged={refresh}
          title={title}
          meta={[formatDay(cls.created_at), isPrivate ? 'Private' : isCouple ? 'Couple' : 'Group', !isPrivate && !isCouple ? null : cls.durationMin != null ? `${cls.durationMin} min` : null].filter(Boolean).join(' · ')}
          backLabel={backLabel}
          initialTab={isProcessing ? 'summary' : route.params?.tab}
          notesCount={linkedNotes.length}
        >
          {(shown, by) => (
            <>
              <ScrollView contentContainerStyle={{ paddingBottom: bottomPad }} style={{ marginTop: -14 }} showsVerticalScrollIndicator={false}>
                {shown === 'summary' && by && !isSummaryEmpty(summaryFrom(cls)) ? (
                  <LessonSummary summary={summaryFrom(cls)} aside={<GivenBy coachName={by.coachName} date={cls.created_at} />} />
                ) : shown === 'summary' ? (
                  <SummaryTab cls={cls} isProcessing={isProcessing} focusPoints={[]} focusCount={0} onOpenFocus={null} />
                ) : (
                  <NotesTab notes={linkedNotes} onOpen={(n) => navigation.navigate('CoachNoteDetail', { noteId: n.id })} onUnlink={handleUnlinkNote} />
                )}
              </ScrollView>
              {shown === 'notes' ? (
                <TouchableOpacity style={[s.noteBtn, { bottom: footBottom }]} onPress={() => setNotePickerOpen(true)} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="Add a note to this lesson">
                  <Glass radius={30} style={s.noteBtnIn}><PlusIcon /><Text style={s.noteBtnTxt}>Note</Text></Glass>
                </TouchableOpacity>
              ) : null}
            </>
          )}
        </CoachFocusTab>
        <NotePickerModal visible={notePickerOpen} onClose={() => setNotePickerOpen(false)} onSelect={handleLinkExistingNote} onCreateNew={handleCreateNoteForClass} />
      </DomeScreen>
    );
  }

  return (
    <DomeScreen>
      <ScrollView
        contentContainerStyle={{ paddingBottom: bottomPad }}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.topBar}>{back}</View>

        <View style={s.header}>
          <Text style={DomeText.meta}>{metaLine}</Text>
          <Text style={s.title} numberOfLines={3}>{title}</Text>
        </View>

        <View style={s.tabsWrap}>
          <Segmented options={tabs} value={tab} onChange={setActiveTab} />
        </View>

        {tab === 'summary' && (
          <SummaryTab
            cls={cls}
            isProcessing={isProcessing}
            focusPoints={focusPoints}
            focusCount={focusCount}
            onOpenFocus={openStudent}
          />
        )}
        {tab === 'attendance' && (
          <AttendanceTab
            attendeesWithStatus={attendeesWithStatus}
            busyStudentId={busyStudentId}
            onSetCoach={handleSetCoach}
            onAdd={() => setStudentPickerOpen(true)}
            isPrivate={isPrivate}
            mismatchCount={mismatchCount}
          />
        )}
        {tab === 'notes' && (
          <NotesTab
            notes={linkedNotes}
            onOpen={(n) => navigation.navigate('CoachNoteDetail', { noteId: n.id })}
            onUnlink={handleUnlinkNote}
          />
        )}
      </ScrollView>

      <LinearGradient
        colors={['rgba(5,7,11,0)', 'rgba(5,7,11,0.9)', Dome.bg]}
        locations={[0, 0.66, 1]}
        style={s.fade}
        pointerEvents="none"
      />

      {tab === 'attendance' && pendingCount > 0 ? (
        <SaveBar
          bottom={footBottom}
          count={pendingCount}
          saving={savingAttendance}
          onDiscard={handleDiscardChanges}
          onSave={handleSaveChanges}
        />
      ) : tab === 'notes' ? (
        <TouchableOpacity
          style={[s.noteBtn, { bottom: footBottom }]}
          onPress={() => setNotePickerOpen(true)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Add a note to this lesson"
        >
          <Glass radius={30} style={s.noteBtnIn}>
            <PlusIcon />
            <Text style={s.noteBtnTxt}>Note</Text>
          </Glass>
        </TouchableOpacity>
      ) : null}

      <StudentPickerModal
        visible={studentPickerOpen}
        existingIds={existingAttendeeIds}
        onClose={() => setStudentPickerOpen(false)}
        onSelect={handleAddStudent}
      />
      <NotePickerModal
        visible={notePickerOpen}
        onClose={() => setNotePickerOpen(false)}
        onSelect={handleLinkExistingNote}
        onCreateNew={handleCreateNoteForClass}
      />
    </DomeScreen>
  );
}

// ─── Sub-components ─────────────────────────────────────────────────────────

// The lesson while it loads: its heading, the tabs and a summary, as bones.
const BONE = { backgroundColor: 'rgba(255,255,255,0.08)' };
function DetailBones() {
  return (
    <Pulse>
      <View style={s.header}>
        <View style={[BONE, { width: 170, height: 13, borderRadius: 4 }]} />
        <View style={[BONE, { width: '82%', height: 28, borderRadius: 6, marginTop: 10 }]} />
        <View style={[BONE, { width: '55%', height: 28, borderRadius: 6, marginTop: 6 }]} />
      </View>
      <View style={s.tabsWrap}>
        <View style={[BONE, { height: 48, borderRadius: 24 }]} />
      </View>
      <DomeCard tone="cool" style={[s.cardGutter, { marginTop: 16 }]} contentStyle={[s.summaryInner, { gap: 10, paddingBottom: 22 }]}>
        <View style={[BONE, { width: '100%', height: 13, borderRadius: 4 }]} />
        <View style={[BONE, { width: '95%', height: 13, borderRadius: 4 }]} />
        <View style={[BONE, { width: '88%', height: 13, borderRadius: 4 }]} />
        <View style={[BONE, { width: '70%', height: 13, borderRadius: 4 }]} />
      </DomeCard>
    </Pulse>
  );
}

function SaveBar({ bottom, count, saving, onDiscard, onSave }) {
  return (
    <View style={[s.saveBar, { bottom }]} pointerEvents="box-none">
      <Glass radius={30} style={s.saveBarPill}>
        <View style={s.saveBarText}>
          <Text style={s.saveBarCount} numberOfLines={1}>
            {count} unsaved change{count > 1 ? 's' : ''}
          </Text>
          <Text style={s.saveBarHint} numberOfLines={1}>Tap save to apply.</Text>
        </View>
        <TouchableOpacity
          onPress={onDiscard}
          disabled={saving}
          activeOpacity={0.7}
          style={s.saveBarDiscard}
          accessibilityRole="button"
        >
          <Text style={s.saveBarDiscardText}>Discard</Text>
        </TouchableOpacity>
        {saving ? (
          <View style={s.saveBarBusy}><ActivityIndicator size="small" color={Dome.onGold} /></View>
        ) : (
          <GoldButton height={44} label="Save" onPress={onSave} style={{ flexShrink: 0 }} textStyle={{ fontSize: 15 }} />
        )}
      </Glass>
    </View>
  );
}

function SectionHeadRow({ title, count }) {
  return (
    <View style={s.sectionHead}>
      <Text style={DomeText.h2} numberOfLines={1}>{title}</Text>
      {count != null ? <Text style={DomeText.meta}>{count}</Text> : null}
    </View>
  );
}

// One line in a list card: a title, and the arrow chip when it opens something.
function ListRow({ text, onPress }) {
  const body = (
    <>
      <Text style={s.listRowTxt} numberOfLines={onPress ? 1 : 3}>{text}</Text>
      {onPress ? <View style={s.chip}><ArrowUpRight size={12} /></View> : null}
    </>
  );
  return onPress ? (
    <TouchableOpacity style={s.listRow} onPress={onPress} activeOpacity={0.7} accessibilityRole="button">{body}</TouchableOpacity>
  ) : (
    <View style={s.listRow}>{body}</View>
  );
}

function ListCard({ items, onPress }) {
  return (
    <DomeCard tone="cool" style={s.cardGutter} contentStyle={s.listCardIn}>
      {items.map((t, i) => (
        <View key={`${i}-${t}`}>
          {i > 0 ? <View style={s.listSep} /> : null}
          <ListRow text={t} onPress={onPress} />
        </View>
      ))}
    </DomeCard>
  );
}

function SummaryTab({ cls, isProcessing, focusPoints, focusCount, onOpenFocus }) {
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const hasSummary = !!cls.class_summary;
  const practice = [cls.practice_point_1, cls.practice_point_2].filter(Boolean);
  const areas = [cls.ai_primary_focus, cls.ai_secondary_focus].filter(Boolean);

  if (!hasSummary && practice.length === 0 && areas.length === 0 && focusPoints.length === 0) {
    // A class that failed, or has sat "processing" for a day, says so and
    // gives a way to get it run again — instead of waiting forever.
    const failed = cls.status === 'error' || cls.status === 'failed';
    const stuck = isProcessing && Date.now() - new Date(cls.created_at).getTime() > 24 * 3600 * 1000;
    if (failed || stuck) {
      const mail = `mailto:hello@useinbetween.com?subject=${encodeURIComponent('Lesson not processed')}&body=${encodeURIComponent(`Lesson ${cls.id}`)}`;
      return (
        <DomeCard tone="cool" style={[s.cardGutter, { marginTop: 16 }]} contentStyle={s.summaryInner}>
          <Text style={DomeText.body}>
            {failed
              ? 'We couldn’t process this lesson. Its recording is kept: write to us and we’ll run it again.'
              : 'This lesson is taking much longer than usual to process. Write to us and we’ll look at it.'}
          </Text>
          <TouchableOpacity onPress={() => Linking.openURL(mail).catch(() => {})} activeOpacity={0.6} style={s.readMore} accessibilityRole="link">
            <Text style={[s.readMoreText, { color: Dome.gold }]}>Contact us</Text>
          </TouchableOpacity>
        </DomeCard>
      );
    }
    return (
      <Text style={s.placeholder}>
        {isProcessing
          ? 'The lesson is still being processed. The summary appears once transcription completes.'
          : 'No summary yet for this lesson.'}
      </Text>
    );
  }

  return (
    <>
      {hasSummary ? (
        <DomeCard tone="cool" style={[s.cardGutter, { marginTop: 16 }]} contentStyle={s.summaryInner}>
          {/* Measured once in full: a summary over four lines folds. */}
          {!long && !open ? (
            <Text
              style={[DomeText.body, s.measure]}
              onTextLayout={(e) => { if (e.nativeEvent.lines.length > 4) setLong(true); }}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              {cls.class_summary}
            </Text>
          ) : null}
          <Text style={DomeText.body} numberOfLines={open ? undefined : 4}>{cls.class_summary}</Text>
          {long ? (
            <TouchableOpacity
              onPress={() => setOpen((v) => !v)}
              activeOpacity={0.6}
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
              style={s.readMore}
            >
              <Text style={s.readMoreText}>{open ? 'Show less' : 'Read more'}</Text>
              <ChevronDown up={open} />
            </TouchableOpacity>
          ) : (
            <View style={{ height: 14 }} />
          )}
        </DomeCard>
      ) : null}

      {focusPoints.length > 0 ? (
        <>
          <SectionHeadRow title="Focus points" count={focusCount} />
          <ListCard items={focusPoints.map((fp) => fp.name)} onPress={onOpenFocus} />
        </>
      ) : areas.length > 0 ? (
        <>
          <SectionHeadRow title="Focus areas" count={areas.length} />
          <ListCard items={areas} />
        </>
      ) : null}

      {practice.length > 0 ? (
        <>
          <SectionHeadRow title="Practice points" count={practice.length} />
          <ListCard items={practice} />
        </>
      ) : null}
    </>
  );
}

function AttendanceTab({
  attendeesWithStatus,
  busyStudentId,
  onSetCoach,
  onAdd,
  isPrivate,
  mismatchCount,
}) {
  // A private lesson's roster is the one booked student: nobody to add.
  const lockedRoster = isPrivate;
  const addBtn = (
    <TouchableOpacity style={s.addBtn} onPress={onAdd} activeOpacity={0.75} accessibilityRole="button">
      <PlusIcon size={17} />
      <Text style={s.addBtnTxt}>Add student</Text>
    </TouchableOpacity>
  );
  if (attendeesWithStatus.length === 0) {
    return (
      <>
        <Text style={s.placeholder}>No students recorded for this lesson yet.</Text>
        {!lockedRoster && addBtn}
      </>
    );
  }

  return (
    <>
      <DomeCard tone="cool" style={[s.cardGutter, { marginTop: 16 }]} contentStyle={s.attCardIn}>
        {attendeesWithStatus.map(({ att, status }, i) => (
          <View key={att.id}>
            {i > 0 ? <View style={s.attSep} /> : null}
            <AttendanceRow
              att={att}
              status={status}
              onSetCoach={onSetCoach}
              busy={busyStudentId === att.id}
            />
          </View>
        ))}
      </DomeCard>

      {isPrivate ? (
        <Text style={s.attHint}>Private lesson — attendance is locked to the booked student.</Text>
      ) : mismatchCount > 0 ? (
        <Text style={s.attHint}>
          In red: your mark disagrees with what the dancer said.
        </Text>
      ) : null}

      {!lockedRoster && addBtn}
    </>
  );
}

function NotesTab({ notes, onOpen, onUnlink }) {
  if (notes.length === 0) {
    return <Text style={s.placeholder}>No notes linked to this lesson yet.</Text>;
  }
  return (
    <View style={s.notes}>
      {notes.map(note => {
        const clips = note.video_clips?.length || 0;
        const text = note.title || note.content || 'Untitled';
        const meta = [
          noteWhen(note.updated_at || note.created_at),
          clips ? `${clips} video${clips === 1 ? '' : 's'}` : null,
        ].filter(Boolean).join(' · ');
        return (
          <DomeCard
            key={note.id}
            tone="cool"
            style={s.cardGutter}
            contentStyle={s.noteCardIn}
            onPress={() => onOpen(note)}
            accessibilityLabel={`${text}. ${meta}`}
          >
            <View style={s.noteBody}>
              <Text style={s.noteText} numberOfLines={3}>{text}</Text>
              <View style={s.noteMetaRow}>
                {note.linkedStudent ? (
                  note.linkedStudent.photoUrl ? (
                    <Image source={{ uri: note.linkedStudent.photoUrl }} style={s.noteAv} />
                  ) : (
                    <Initials name={note.linkedStudent.name} size={24} fontSize={11} rim={0.14} />
                  )
                ) : null}
                <Text style={s.noteMeta} numberOfLines={1}>{meta}</Text>
              </View>
            </View>
            {/* Unlink: the note stays, only its tie to this lesson goes. */}
            <TouchableOpacity
              onPress={() => onUnlink(note)}
              style={s.chip}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Unlink this note from the lesson"
            >
              <Ionicons name="unlink-outline" size={14} color={Dome.fg1} />
            </TouchableOpacity>
          </DomeCard>
        );
      })}
    </View>
  );
}

// ─── Styles ─────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Dome.side, height: 44 },
  header: { paddingHorizontal: Dome.textSide, paddingTop: 26 },
  title: { ...DomeText.h1, marginTop: 6 },
  tabsWrap: { paddingHorizontal: Dome.side, paddingTop: 24 },
  cardGutter: { marginHorizontal: Dome.side },

  summaryInner: { paddingTop: 21, paddingHorizontal: 23, paddingBottom: 9 },
  measure: { position: 'absolute', opacity: 0, left: 23, right: 23, top: 21 },
  readMore: {
    alignSelf: 'flex-start', height: 44, marginLeft: -8, paddingHorizontal: 8,
    flexDirection: 'row', alignItems: 'center', gap: 5,
  },
  readMoreText: { fontFamily: Fonts.regular, fontSize: 14, color: Dome.link },
  sectionHead: {
    flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10,
    paddingHorizontal: Dome.textSide, paddingTop: 26, paddingBottom: 10,
  },
  listCardIn: { paddingVertical: 5 },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingLeft: 23, paddingRight: 17, minHeight: 58 },
  listRowTxt: { flex: 1, fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  listSep: { height: 1, marginLeft: 23, backgroundColor: Dome.hairline },
  chip: { width: 30, height: 30, borderRadius: 15, backgroundColor: CHIP, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },

  attCardIn: { paddingVertical: 5 },
  attSep: { height: 1, marginLeft: 75, backgroundColor: Dome.hairline },
  attHint: { ...DomeText.small, paddingHorizontal: Dome.textSide, paddingTop: 12 },
  addBtn: {
    marginTop: 14, marginHorizontal: Dome.side, height: 56, borderRadius: 28,
    backgroundColor: Dome.ghostFill, borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9,
  },
  addBtnTxt: { fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1 },

  notes: { gap: 10, marginTop: 16 },
  noteCardIn: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 19, paddingBottom: 17, paddingLeft: 23, paddingRight: 17 },
  noteBody: { flex: 1, minWidth: 0 },
  noteText: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: Dome.fg1 },
  noteMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 9 },
  noteAv: { width: 24, height: 24, borderRadius: 12, backgroundColor: Dome.avatar },
  noteMeta: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },

  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 130 },
  noteBtn: {
    position: 'absolute', left: Dome.side, height: 60, borderRadius: 30,
    shadowColor: '#000', shadowOpacity: 0.55, shadowRadius: 17, shadowOffset: { width: 0, height: 14 },
  },
  noteBtnIn: { height: 60, flexDirection: 'row', alignItems: 'center', gap: 9, paddingLeft: 20, paddingRight: 24 },
  noteBtnTxt: { fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1 },

  saveBar: { position: 'absolute', left: Dome.side, right: Dome.side },
  saveBarPill: { height: 60, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 20, paddingRight: 8 },
  saveBarText: { flex: 1, minWidth: 0 },
  saveBarCount: { fontFamily: Fonts.medium, fontSize: 15, lineHeight: 19, color: Dome.fg1 },
  saveBarHint: { fontFamily: Fonts.regular, fontSize: 12.5, lineHeight: 16, color: Dome.fg2 },
  saveBarDiscard: { height: 44, paddingHorizontal: 10, justifyContent: 'center' },
  saveBarDiscardText: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  saveBarBusy: { width: 84, height: 44, borderRadius: 22, backgroundColor: Dome.gold, alignItems: 'center', justifyContent: 'center' },

  placeholder: {
    ...DomeText.bodySecondary,
    textAlign: 'center',
    paddingVertical: 32,
    paddingHorizontal: Dome.textSide,
  },
});

const picker = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: Dome.glassBottom,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: Dome.border,
    maxHeight: '80%',
  },
  handle: { width: 36, height: 4, backgroundColor: 'rgba(255,255,255,0.22)', borderRadius: 2, alignSelf: 'center', marginTop: 10, marginBottom: 6 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: Dome.textSide, paddingRight: 12 },
  title: { ...DomeText.h2, flexShrink: 1 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  createWrap: { paddingHorizontal: Dome.side, paddingTop: 8 },
  searchWrap: {
    flexDirection: 'row', alignItems: 'center', gap: 9, height: 48,
    marginHorizontal: Dome.side, marginTop: 10, marginBottom: 6, paddingHorizontal: 16,
  },
  searchInput: { flex: 1, height: 48, fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1, paddingVertical: 0 },
  item: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: Dome.rowLine,
  },
  itemAvatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: Dome.avatar },
  itemName: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  itemSub: { ...DomeText.small, marginTop: 2 },
  empty: { ...DomeText.bodySecondary, textAlign: 'center', paddingTop: 28 },
});
