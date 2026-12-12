import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Animated, RefreshControl, BackHandler } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Rect, Circle } from 'react-native-svg';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Fonts } from '../../theme';
import { Dome, DomeText, DomeType } from '../../theme/dome';
import { DomeCard, Glass, GlassIconButton, BackPill, GoldButton, TopSheen } from '../../components/dome';
import { ArrowUpRight, ChevronLeft } from '../../components/dome/icons';
import { useDomeTabBarSpace } from '../../components/dome/DomeTabBar';
import { useCoachData } from '../../context/CoachDataContext';
import { useCoachTabView } from '../../context/CoachTabView';
import { getMyClasses } from '../../storage/coachStorage';
import { CompeteDiamond, MonthCompetitions } from '../../components/competitions/coach';
import { useCoachCompetitions } from '../../components/competitions/data';
import { categoryFromDances } from '../../utils/danceCategory';
import PullLogo, { usePullRefresh } from '../../components/PullLogo';
import useSlideSwap from '../../components/useSlideSwap';
import { Pulse, FadeIn } from '../../components/GroupSwitchSkeleton';

// ─── Coach ▸ Lessons (Dome: DC-CoachLessons, DX-Coach-Calendar, DX-Coach-Notes)
// Every lesson logged, month by month, filtered All / Group / Private. The
// notes and calendar buttons beside the filter turn the tab into the coach's
// notes or a month grid with the day's lessons under it. "Lessons ▾" in the
// header narrows it all to a style for a coach who teaches both. + starts a
// lesson (or, on the notes, a note).

const FIG_RULE = 'rgba(255,255,255,0.16)';
const CHIP = 'rgba(255,255,255,0.10)';
const AV_RIM = '#171a21';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DOW = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const KINDS = [['all', 'All'], ['group', 'Group'], ['private', 'Private']];

// ─── Class facts ─────────────────────────────────────────────────────────────

const isGroup = (c) => c.lesson_type === 'group' || c.lesson_type === 'public';
const kindLabel = (c) => (isGroup(c) ? 'Group' : c.lesson_type === 'couple' ? 'Couple' : 'Private');
const isProcessing = (c) => ['processing', 'pending', 'extracted'].includes(c.status);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const pad2 = (n) => String(n).padStart(2, '0');

function titleOf(c) {
  return c.title || c.ai_primary_focus || (isProcessing(c) ? 'Processing lesson…' : 'Untitled lesson');
}

// `dance` is "Rumba", "Cha Cha, Rumba" or a JSON list.
function dancesOf(c) {
  const raw = (c.dance || '').trim();
  if (!raw) return [];
  if (raw.startsWith('[')) {
    try { return JSON.parse(raw).map((d) => String(d).trim()).filter(Boolean); } catch { return []; }
  }
  return raw.split(',').map((d) => d.trim()).filter(Boolean);
}

// Latin or Ballroom: the dances when the class names them, otherwise the one
// style its students are coached in here. null (unknown) shows under both.
function styleOf(c, stylesByStudent) {
  const fromDances = categoryFromDances(dancesOf(c));
  if (fromDances) return fromDances;
  const styles = new Set();
  for (const s of c.students || []) for (const st of stylesByStudent[s.id] || []) styles.add(st);
  return styles.size === 1 ? [...styles][0] : null;
}

const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

function initialsOf(name) {
  const w = (name || '').trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] || '?') + (w[1]?.[0] || '')).toUpperCase();
}
const firstName = (name) => (name || '').trim().split(/\s+/)[0] || '';

// How far a lesson still processing is on its way (no real progress is known:
// it fills over the half hour processing usually takes).
function processingProgress(c) {
  const ms = Date.now() - new Date(c.created_at).getTime();
  return Math.max(0.08, Math.min(0.9, ms / (30 * 60 * 1000)));
}

// ─── Icons drawn in the designs ───────────────────────────────────────────────
function NotesIcon({ size = 20, color = Dome.fg1 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M6.5 3.5h8l4 4v11a2 2 0 0 1-2 2h-10a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z" />
      <Path d="M14.5 3.5v4h4M8.5 12.5h7M8.5 16.5h5" />
    </Svg>
  );
}
function CalendarIcon({ size = 20, color = Dome.fg1 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Rect x="3.5" y="4.5" width="17" height="16" rx="3" />
      <Path d="M3.5 9.5h17M8 13.5h.01M12 13.5h.01M16 13.5h.01M8 17h.01M12 17h.01" />
    </Svg>
  );
}
function PlusIcon({ size = 22, color = Dome.onGold }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M12 5v14M5 12h14" />
    </Svg>
  );
}
function ChevronRight({ size = 18, color = Dome.fg1 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M9 5l7 7-7 7" />
    </Svg>
  );
}
function GroupIcon() {
  return (
    <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={Dome.fg1} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Circle cx="9" cy="8.5" r="3.2" />
      <Path d="M3 19c.6-3.1 3-4.9 6-4.9s5.4 1.8 6 4.9M16 5.6a3.1 3.1 0 0 1 0 5.8M18 14.6c1.6.8 2.7 2.3 3 4.4" />
    </Svg>
  );
}
function ClipIcon() {
  return (
    <Svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke={Dome.link} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M8 5.5v13l11-6.5z" />
    </Svg>
  );
}

// ─── Pieces ──────────────────────────────────────────────────────────────────

// One figure over the list: a big Michroma number, its unit, a word under it.
function Figure({ value, unit, label, align = 'flex-start' }) {
  return (
    <View style={[fg.fig, { alignItems: align }]}>
      <View style={fg.row}>
        <Text style={fg.value} allowFontScaling={false}>{value}</Text>
        {unit ? <Text style={fg.unit} allowFontScaling={false}>{unit}</Text> : null}
      </View>
      <Text style={fg.label} numberOfLines={1}>{label}</Text>
    </View>
  );
}

// All | Group | Private in a glass pill, each tab as wide as its word.
function FilterTabs({ value, onChange }) {
  return (
    <Glass radius={24} style={ft.pill} accessibilityRole="tablist" accessibilityLabel="Filter lessons">
      {KINDS.map(([key, label]) => {
        const on = value === key;
        return (
          <TouchableOpacity
            key={key}
            style={[ft.tab, on && ft.tabOn]}
            onPress={() => onChange(key)}
            activeOpacity={0.7}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
          >
            <Text style={[ft.label, on && ft.labelOn]}>{label}</Text>
          </TouchableOpacity>
        );
      })}
    </Glass>
  );
}

// Who was there: two overlapping avatars and "+N".
function Who({ people, goldIds }) {
  if (!people.length) return null;
  const shown = people.slice(0, 2);
  const extra = people.length - shown.length;
  return (
    <View style={rw.who}>
      {shown.map((p, i) => (
        <View key={p.id} style={[rw.av, i > 0 && { marginLeft: -7 }]}>
          {p.photoUrl ? (
            <Image source={{ uri: p.photoUrl }} style={rw.avImg} />
          ) : goldIds.has(p.id) ? (
            <LinearGradient colors={[Dome.goldTop, Dome.gold]} style={rw.avGold}>
              <Text style={[rw.avTxt, { color: Dome.onGold }]} allowFontScaling={false}>{initialsOf(p.name)}</Text>
            </LinearGradient>
          ) : (
            <Text style={rw.avTxt} allowFontScaling={false}>{initialsOf(p.name)}</Text>
          )}
        </View>
      ))}
      {extra > 0 ? <Text style={rw.more}>+{extra}</Text> : null}
    </View>
  );
}

function ClassRow({ c, goldIds, onPress }) {
  const d = new Date(c.created_at);
  const n = c.students?.length || 0;
  const busy = isProcessing(c);
  const meta = [
    kindLabel(c),
    !busy && c.durationMin != null ? `${c.durationMin} min` : (n ? plural(n, 'student') : null),
  ].filter(Boolean).join(' · ');
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      style={rw.row}
      accessibilityRole="button"
      accessibilityLabel={`${kindLabel(c)} lesson, ${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}: ${titleOf(c)}. ${meta}`}
    >
      <View style={rw.date}>
        <Text style={rw.dateNum} allowFontScaling={false}>{d.getDate()}</Text>
        <Text style={rw.dateDay} allowFontScaling={false}>{DAYS[d.getDay()]}</Text>
      </View>
      <View style={rw.body}>
        <Text style={[rw.title, busy && { color: Dome.link }]} numberOfLines={2}>{titleOf(c)}</Text>
        <View style={rw.metaRow}>
          <Text style={rw.meta} numberOfLines={1}>{meta}</Text>
          <Who people={c.students || []} goldIds={goldIds} />
        </View>
        {busy ? (
          <View style={rw.track}>
            <LinearGradient
              colors={['rgba(240,194,74,0.15)', Dome.goldSoft]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={[rw.fill, { width: `${Math.round(processingProgress(c) * 100)}%` }]}
            />
          </View>
        ) : null}
      </View>
    </TouchableOpacity>
  );
}

// A month's lessons in one cool card, hairlines between them.
// Memo comparison for list rows: handlers are left out (they only capture the
// row's own data), arrays compare by their items.
function sameProps(a, b, ignore, arrays) {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((k) => {
    if (ignore.includes(k)) return true;
    if (arrays.includes(k) && Array.isArray(a[k]) && Array.isArray(b[k])) {
      return a[k].length === b[k].length && a[k].every((x, n) => x === b[k][n]);
    }
    return a[k] === b[k];
  });
}

const MonthCard = React.memo(function MonthCard({ list, goldIds, onOpen }) {
  return (
    <DomeCard tone="cool" style={rw.card} contentStyle={rw.cardIn}>
      {list.map((c, i) => (
        <View key={c.id}>
          {i > 0 ? <View style={rw.sep} /> : null}
          <ClassRow c={c} goldIds={goldIds} onPress={() => onOpen(c)} />
        </View>
      ))}
    </DomeCard>
  );
}, (a, b) => sameProps(a, b, ['onOpen'], ['list']));

function MonthMarker({ title, count }) {
  return (
    <View style={rw.marker}>
      <Text style={DomeText.h2} numberOfLines={1}>{title}</Text>
      <Text style={DomeText.meta}>{count}</Text>
    </View>
  );
}

// A lesson of the picked day: who (or the group), when, what kind.
function DayRow({ c, onPress }) {
  const d = new Date(c.created_at);
  const people = c.students || [];
  const group = isGroup(c);
  const who = group ? titleOf(c)
    : c.lesson_type === 'couple' && people.length > 1 ? people.slice(0, 2).map((p) => firstName(p.name)).join(' & ')
    : people[0]?.name || titleOf(c);
  const meta = [
    `${pad2(d.getHours())}:${pad2(d.getMinutes())}`,
    kindLabel(c),
    isProcessing(c) ? 'Processing' : c.durationMin != null ? `${c.durationMin} min` : null,
    group && people.length ? plural(people.length, 'student') : null,
  ].filter(Boolean).join(' · ');
  const one = !group && people.length === 1 ? people[0] : null;
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.7} style={dr.row} accessibilityRole="button" accessibilityLabel={`${who}. ${meta}`}>
      <View style={dr.av}>
        {one?.photoUrl ? (
          <Image source={{ uri: one.photoUrl }} style={dr.avImg} />
        ) : group ? (
          <GroupIcon />
        ) : (
          <Text style={dr.avTxt} allowFontScaling={false}>
            {c.lesson_type === 'couple' && people.length > 1 ? people.slice(0, 2).map((p) => (p.name || '?')[0].toUpperCase()).join('') : initialsOf(people[0]?.name)}
          </Text>
        )}
      </View>
      <View style={dr.body}>
        <Text style={dr.title} numberOfLines={2}>{who}</Text>
        <Text style={dr.meta} numberOfLines={1}>{meta}</Text>
      </View>
      <View style={dr.chip}><ArrowUpRight size={12} /></View>
    </TouchableOpacity>
  );
}

function NoteCard({ note, onPress }) {
  const d = new Date(note.updated_at || note.created_at);
  const now = new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const when = sameDay(d, now) ? 'Today' : sameDay(d, yesterday) ? 'Yesterday'
    : `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}${d.getFullYear() !== now.getFullYear() ? ` ${d.getFullYear()}` : ''}`;
  const clips = note.video_clips?.length || 0;
  const link = [note.linkedStudent?.name, note.linkedClass?.title].filter(Boolean).join(' · ');
  const body = (note.content || '').trim();
  const head = note.title || body || 'Untitled note';
  const meta = [when, link].filter(Boolean).join(' · ');
  return (
    <DomeCard tone="cool" style={nt.card} contentStyle={nt.cardIn} onPress={onPress} accessibilityLabel={`${head}. ${meta}`}>
      <View style={nt.cardBody}>
        <Text style={[nt.title, !note.title && !body && { color: Dome.fg2 }]} numberOfLines={2}>{head}</Text>
        {note.title && body ? <Text style={nt.body} numberOfLines={2}>{body}</Text> : null}
        <View style={nt.metaRow}>
          <Text style={nt.meta} numberOfLines={1}>{meta}</Text>
          {clips > 0 ? (
            <View style={nt.clips}>
              <ClipIcon />
              <Text style={nt.clipsTxt}>{clips}</Text>
            </View>
          ) : null}
        </View>
      </View>
      <View style={nt.chip}><ArrowUpRight size={12} /></View>
    </DomeCard>
  );
}

function Empty({ text }) {
  return <Text style={s.empty}>{text}</Text>;
}

const BONE = { backgroundColor: 'rgba(255,255,255,0.08)' };
function ListBones() {
  return (
    <Pulse>
      {[3, 2].map((count, k) => (
        <View key={k}>
          <View style={rw.marker}>
            <View style={[BONE, { width: 90, height: 14, borderRadius: 5 }]} />
            <View style={[BONE, { width: 60, height: 12, borderRadius: 5 }]} />
          </View>
          <DomeCard tone="cool" style={rw.card} contentStyle={rw.cardIn}>
            {Array.from({ length: count }).map((_, i) => (
              <View key={i}>
                {i > 0 ? <View style={rw.sep} /> : null}
                <View style={rw.row}>
                  <View style={[BONE, { width: 40, height: 40, borderRadius: 10 }]} />
                  <View style={{ flex: 1, gap: 9 }}>
                    <View style={[BONE, { width: i % 2 ? '58%' : '76%', height: 15, borderRadius: 5 }]} />
                    <View style={[BONE, { width: '45%', height: 12, borderRadius: 5 }]} />
                  </View>
                </View>
              </View>
            ))}
          </DomeCard>
        </View>
      ))}
    </Pulse>
  );
}

// ─── Screen ──────────────────────────────────────────────────────────────────

// `preview` (DEV only, src/dev/DevCompetitions): { classes, view, month: {y, m},
// day, competitions } handed in instead of fetched.
export default function CoachClassesScreen({ navigation, preview: previewProp }) {
  const preview = __DEV__ ? (previewProp || null) : null;
  const { notes, students, refresh } = useCoachData();
  const { classesView: view, setClassesView, classesStyle: style } = useCoachTabView();
  // Competitions of the coach's students (CP-C-Calendar): none until the data
  // is wired, so the calendar is unchanged today.
  const liveCompetitions = useCoachCompetitions();
  const competitions = preview?.competitions || liveCompetitions;
  useEffect(() => { if (preview?.view) setClassesView(preview.view); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const tabBarSpace = useDomeTabBarSpace();
  const insets = useSafeAreaInsets();

  const [classes, setClasses] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [kind, setKind] = useState('all');
  const [refreshing, setRefreshing] = useState(false);

  // Fresh on every visit: a class recorded elsewhere shows up when the coach comes back.
  const load = useCallback(async () => {
    if (preview) { setClasses(preview.classes || []); setLoaded(true); return; }
    try { setClasses(await getMyClasses()); } catch {}
    setLoaded(true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const scrollRef = useRef(null);
  const onRefresh = async () => {
    setRefreshing(true);
    try { await Promise.all([load(), refresh()]); } catch {}
    setRefreshing(false);
  };
  const pull = usePullRefresh({
    refreshing,
    onRefresh,
    scrollToTop: () => scrollRef.current?.scrollTo({ y: 0, animated: true }),
  });


  // The style each student is coached in here, and who's on track (gold initials).
  const stylesByStudent = useMemo(() => Object.fromEntries(students.map((s) => [s.id, s.coachStyles || []])), [students]);
  const goldIds = useMemo(() => new Set(students.filter((s) => s.status === 'on_track').map((s) => s.id)), [students]);

  const inStyle = useMemo(() => (
    style === 'all' ? classes : classes.filter((c) => {
      const cat = styleOf(c, stylesByStudent);
      return cat == null || cat === style;
    })
  ), [classes, style, stylesByStudent]);
  const filtered = useMemo(() => (
    kind === 'all' ? inStyle : inStyle.filter((c) => (kind === 'group') === isGroup(c))
  ), [inStyle, kind]);

  // The figures: lessons, students taught, hours on the floor (the style picked).
  const figures = useMemo(() => {
    const who = new Set();
    let minutes = 0;
    for (const c of inStyle) {
      for (const s of c.students || []) who.add(s.id);
      minutes += c.durationMin || 0;
    }
    const floor = minutes >= 60
      ? { value: String(Math.round(minutes / 60)), unit: 'h' }
      : { value: String(minutes), unit: minutes ? 'm' : '' };
    return { lessons: inStyle.length, students: who.size, floor };
  }, [inStyle]);

  // All / Group / Private slide like the other tabs' toggles.
  const [shownKind, kindSlide] = useSlideSwap(kind, KINDS.map(([k]) => k));
  const shownList = shownKind === kind ? filtered
    : (shownKind === 'all' ? inStyle : inStyle.filter((c) => (shownKind === 'group') === isGroup(c)));

  // ── List: month by month ──
  const months = useMemo(() => {
    const out = [];
    const thisYear = new Date().getFullYear();
    for (const c of shownList) {
      const d = new Date(c.created_at);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      if (!out.length || out[out.length - 1].key !== key) {
        out.push({ key, label: MONTHS[d.getMonth()] + (d.getFullYear() !== thisYear ? ` ${d.getFullYear()}` : ''), list: [] });
      }
      out[out.length - 1].list.push(c);
    }
    return out;
  }, [shownList]);

  // ── Calendar ──
  const now = new Date();
  const [month, setMonth] = useState(preview?.month || { y: now.getFullYear(), m: now.getMonth() });
  const [day, setDay] = useState(preview?.day ?? null);
  // The days of this month a student competes on, and those competitions.
  const monthComps = useMemo(() => competitions.filter((c) => {
    const a = new Date(`${c.start}T12:00:00`);
    const b = new Date(`${c.end}T12:00:00`);
    return a <= new Date(month.y, month.m + 1, 0, 23) && b >= new Date(month.y, month.m, 1);
  }), [competitions, month]);
  const compDays = useMemo(() => {
    const set = new Set();
    for (const c of monthComps) {
      for (let t = new Date(`${c.start}T12:00:00`); t <= new Date(`${c.end}T12:00:00`); t.setDate(t.getDate() + 1)) {
        if (t.getFullYear() === month.y && t.getMonth() === month.m) set.add(t.getDate());
      }
    }
    return set;
  }, [monthComps, month]);
  const earliest = useMemo(() => {
    const last = classes[classes.length - 1]; // newest first
    const d = last ? new Date(last.created_at) : now;
    return { y: d.getFullYear(), m: d.getMonth() };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classes]);
  const monthIndex = (x) => x.y * 12 + x.m;
  const canPrev = monthIndex(month) > monthIndex(earliest);
  const canNext = monthIndex(month) < monthIndex({ y: now.getFullYear(), m: now.getMonth() });
  const stepMonth = (by) => {
    const i = monthIndex(month) + by;
    setMonth({ y: Math.floor(i / 12), m: i % 12 });
    setDay(null);
  };
  const monthClasses = useMemo(() => filtered.filter((c) => {
    const d = new Date(c.created_at);
    return d.getFullYear() === month.y && d.getMonth() === month.m;
  }), [filtered, month]);
  const byDay = useMemo(() => {
    const map = {};
    for (const c of monthClasses) {
      const n = new Date(c.created_at).getDate();
      map[n] = (map[n] || 0) + 1;
    }
    return map;
  }, [monthClasses]);
  const dayClasses = day == null ? monthClasses : monthClasses.filter((c) => new Date(c.created_at).getDate() === day);
  const lead = (new Date(month.y, month.m, 1).getDay() + 6) % 7;
  const daysIn = new Date(month.y, month.m + 1, 0).getDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: daysIn }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const goToday = () => {
    setMonth({ y: now.getFullYear(), m: now.getMonth() });
    const t = now.getDate();
    const hasToday = filtered.some((c) => sameDay(new Date(c.created_at), now));
    setDay(hasToday ? t : null);
  };
  const dayTitle = day == null
    ? `${MONTHS[month.m]}${month.y !== now.getFullYear() ? ` ${month.y}` : ''}`
    : (() => { const d = new Date(month.y, month.m, day); return `${DAYS[d.getDay()]} ${day} ${MONTHS[month.m].slice(0, 3)}`; })();

  // ── Notes ──
  const notesVideos = notes.reduce((n, x) => n + (x.video_clips?.length || 0), 0);
  const notesLinked = notes.filter((x) => x.linkedStudent || x.linkedClass).length;

  // Back to the top whenever what's listed changes.
  useEffect(() => { scrollRef.current?.scrollTo({ y: 0, animated: false }); }, [view, shownKind, style, month, day]);

  const openClass = (c) => navigation.navigate('CoachClassDetail', { classId: c.id });
  const onAdd = () => (view === 'notes' ? navigation.navigate('CoachNoteDetail', {}) : navigation.navigate('StartClass'));
  const back = () => { setDay(null); setClassesView('list'); };

  // Android back on the full-page Calendar / Notes returns to the list (a
  // picked day first goes back to its month), never out of the app.
  const backRef = useRef(null);
  backRef.current = () => {
    if (view === 'list') return false;
    if (view === 'cal' && day != null) { setDay(null); return true; }
    back();
    return true;
  };
  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => backRef.current?.() ?? false);
    return () => sub.remove();
  }, []));

  const pullLogo = pull.ios ? (
    <View pointerEvents="none" style={s.pullLogo}>
      <PullLogo ref={pull.logoRef} refreshing={refreshing} />
    </View>
  ) : null;

  const backRow = (right) => (
    <View style={s.backRow}>
      <BackPill label="Lessons" onPress={back} />
      {right}
    </View>
  );

  let content;
  if (view === 'notes') {
    content = (
      <>
        {backRow(null)}
        <View style={nt.head} accessible accessibilityLabel={`${plural(notes.length, 'note')}, ${plural(notesVideos, 'video')}, ${notesLinked} linked`}>
          <View style={{ flexShrink: 1 }}>
            <Text style={nt.bigNum} allowFontScaling={false}>{notes.length}</Text>
            <Text style={nt.bigLabel}>{notes.length === 1 ? 'note' : 'notes'}</Text>
          </View>
          <View style={nt.side}>
            <View style={nt.sideRow}>
              <Text style={nt.sideNum} allowFontScaling={false}>{notesVideos}</Text>
              <Text style={nt.sideLabel}>{notesVideos === 1 ? 'video' : 'videos'}</Text>
            </View>
            <View style={nt.sideRule} />
            <View style={nt.sideRow}>
              <Text style={nt.sideNum} allowFontScaling={false}>{notesLinked}</Text>
              <Text style={nt.sideLabel}>linked</Text>
            </View>
          </View>
        </View>
        {notes.length === 0 ? (
          <Empty text="No notes yet. Tap Note to write your first one." />
        ) : (
          <FadeIn style={nt.list}>
            {notes.map((n) => (
              <NoteCard key={n.id} note={n} onPress={() => navigation.navigate('CoachNoteDetail', { noteId: n.id })} />
            ))}
          </FadeIn>
        )}
      </>
    );
  } else if (view === 'cal') {
    content = (
      <>
        {backRow(
          <Glass radius={22} style={cl.todayWrap}>
            <TouchableOpacity style={cl.today} onPress={goToday} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Today">
              <Text style={cl.todayTxt}>Today</Text>
            </TouchableOpacity>
          </Glass>,
        )}
        <View style={cl.head}>
          <Text style={cl.month} numberOfLines={1}>
            {MONTHS[month.m]}{month.y !== now.getFullYear() ? <Text style={{ color: Dome.fg2 }}> {month.y}</Text> : null}
          </Text>
          <View style={cl.navs}>
            <GlassIconButton iconNode={<ChevronLeft size={18} />} label="Previous month" onPress={() => stepMonth(-1)} disabled={!canPrev} />
            <GlassIconButton iconNode={<ChevronRight size={18} />} label="Next month" onPress={() => stepMonth(1)} disabled={!canNext} />
          </View>
        </View>
        <DomeCard tone="cool" style={cl.card} contentStyle={cl.cardIn}>
          <View style={cl.grid}>
            {DOW.map((d, i) => <Text key={`h${i}`} style={cl.dow} allowFontScaling={false}>{d}</Text>)}
            {cells.map((n, i) => {
              if (n == null) return <View key={`e${i}`} style={cl.slot} />;
              const count = byDay[n] || 0;
              const on = day === n;
              // Days gone by read grey (their dots too); today and after, white with gold dots.
              const past = new Date(month.y, month.m, n) < new Date(now.getFullYear(), now.getMonth(), now.getDate());
              return (
                <View key={n} style={cl.slot}>
                  <TouchableOpacity
                    disabled={!count}
                    onPress={() => setDay(on ? null : n)}
                    activeOpacity={0.75}
                    style={[cl.cell, on && cl.cellOn]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on, disabled: !count }}
                    accessibilityLabel={`${n} ${MONTHS[month.m]}, ${plural(count, 'lesson')}`}
                  >
                    <Text style={[cl.num, !past && cl.numHas, on && cl.numOn]} allowFontScaling={false}>{n}</Text>
                    <View style={cl.dots}>
                      {Array.from({ length: Math.min(count, 3) }).map((_, k) => (
                        <View key={k} style={[cl.dot, past && { backgroundColor: Dome.muted }, on && { backgroundColor: '#000000' }]} />
                      ))}
                      {compDays.has(n) ? <View style={cl.diamond}><CompeteDiamond color={on ? '#000000' : '#FFFFFF'} /></View> : null}
                    </View>
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
          {monthComps.length > 0 ? (
            <View style={cl.key}>
              <View style={cl.keyItem}><View style={cl.dot} /><Text style={cl.keyTxt}>Lesson</Text></View>
              <View style={cl.keyItem}><CompeteDiamond /><Text style={cl.keyTxt}>A student competes</Text></View>
            </View>
          ) : null}
        </DomeCard>
        <MonthMarker title={dayTitle} count={plural(dayClasses.length, 'lesson')} />
        {!loaded ? (
          <ListBones />
        ) : dayClasses.length === 0 ? (
          <Empty text={day != null ? `Nothing logged on ${MONTHS[month.m]} ${day}.` : `Nothing logged in ${MONTHS[month.m]}.`} />
        ) : (
          <DomeCard tone="cool" style={rw.card} contentStyle={dr.cardIn}>
            {dayClasses.map((c, i) => (
              <View key={c.id}>
                {i > 0 ? <View style={dr.sep} /> : null}
                <DayRow c={c} onPress={() => openClass(c)} />
              </View>
            ))}
          </DomeCard>
        )}
        <MonthCompetitions month={MONTHS[month.m]} comps={monthComps} />
      </>
    );
  } else {
    content = (
      <>
        {loaded && classes.length > 0 ? (
          <View
            style={fg.figures}
            accessible
            accessibilityLabel={`${plural(figures.lessons, 'lesson')}, ${plural(figures.students, 'student')}, ${figures.floor.value}${figures.floor.unit} teaching`}
          >
            <Figure value={String(figures.lessons)} label={figures.lessons === 1 ? 'lesson' : 'lessons'} />
            <View style={fg.rule} />
            <Figure value={String(figures.students)} label={figures.students === 1 ? 'student coached' : 'students coached'} align="center" />
            <View style={fg.rule} />
            <Figure value={figures.floor.value} unit={figures.floor.unit} label="teaching" align="flex-end" />
          </View>
        ) : null}
        <View style={s.filterRow}>
          <FilterTabs value={kind} onChange={setKind} />
          <View style={s.filterBtns}>
            <GlassIconButton
              size={48}
              iconNode={<NotesIcon />}
              label={`Notes, ${notes.length} saved`}
              badge={notes.length}
              badgeTone="count"
              onPress={() => setClassesView('notes')}
            />
            <GlassIconButton
              size={48}
              iconNode={<CalendarIcon />}
              label="Calendar view"
              onPress={() => { setDay(null); setClassesView('cal'); }}
            />
          </View>
        </View>
        {!loaded ? (
          <ListBones />
        ) : (
          <Animated.View style={kindSlide}>
            {months.length === 0 ? (
              <Empty text={classes.length === 0 ? 'No lessons yet. Tap + to start recording one.' : 'No lesson matches this filter.'} />
            ) : (
              <FadeIn>
                {months.map((mo) => (
                  <View key={mo.key}>
                    <MonthMarker title={mo.label} count={plural(mo.list.length, 'lesson')} />
                    <MonthCard list={mo.list} goldIds={goldIds} onOpen={openClass} />
                  </View>
                ))}
              </FadeIn>
            )}
          </Animated.View>
        )}
      </>
    );
  }

  // The list runs under the floating tab bar; the notes and the calendar are
  // full screen (no tab bar) and keep their foot for the Note button.
  const footRoom = view === 'list' ? tabBarSpace + 24 : view === 'notes' ? 120 : 110;
  const noteBottom = Math.max(insets.bottom - 8, 14);

  return (
    <View style={s.root}>
      {pullLogo}
      <ScrollView
        key={view}
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: footRoom }}
        showsVerticalScrollIndicator={false}
        {...pull.scrollProps}
        refreshControl={pull.ios ? undefined : <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Dome.fg2} />}
      >
        {content}
      </ScrollView>

      {/* The list fades out above the floating bar. */}
      <LinearGradient
        colors={['rgba(5,7,11,0)', view === 'list' ? 'rgba(5,7,11,0.92)' : 'rgba(5,7,11,0.9)', Dome.bg]}
        locations={[0, view === 'list' ? 0.62 : 0.66, 1]}
        style={[s.fade, { height: view === 'list' ? 140 : 130 }]}
        pointerEvents="none"
      />

      {view === 'notes' ? (
        <GoldButton
          height={60}
          icon={<View style={{ marginLeft: 1 }}><PlusIcon size={18} /></View>}
          label="Note"
          accessibilityLabel="Add a note"
          style={[s.newNote, { bottom: noteBottom }]}
          onPress={onAdd}
        />
      ) : view === 'list' ? (
        <TouchableOpacity
          style={[s.fab, { bottom: tabBarSpace }]}
          onPress={onAdd}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Start a lesson"
        >
          <LinearGradient colors={[Dome.goldTop, Dome.gold]} style={s.fabFill}>
            <TopSheen radius={28} opacity={0.5} />
            <PlusIcon />
          </LinearGradient>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  // Transparent: the navigator draws one Dome ground behind the bar and the tabs.
  root: { flex: 1 },
  pullLogo: { position: 'absolute', top: 14, left: 0, right: 0, alignItems: 'center' },
  backRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Dome.side, height: 44 },
  filterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingTop: 24, paddingHorizontal: Dome.side, zIndex: 2 },
  filterBtns: { flexDirection: 'row', gap: 8 },
  empty: { paddingTop: 24, paddingHorizontal: Dome.textSide, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2 },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  fab: {
    position: 'absolute', right: 18, width: 56, height: 56, borderRadius: 28,
    shadowColor: '#000', shadowOpacity: 0.55, shadowOffset: { width: 0, height: 10 }, shadowRadius: 12, elevation: 8,
  },
  fabFill: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  fabRim: { ...StyleSheet.absoluteFillObject, borderRadius: 28, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.5)' },
  newNote: {
    position: 'absolute', left: Dome.side,
    shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 15, shadowOffset: { width: 0, height: 14 },
  },
});

// Figures
const fg = StyleSheet.create({
  figures: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 30, paddingHorizontal: 26 },
  fig: { minWidth: 0, flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  // Michroma draws high in its line on iOS: nudge the digits onto the design's baseline.
  value: { fontFamily: DomeType.numeric, fontSize: 38, lineHeight: 44, letterSpacing: -1.5, color: Dome.fg1, transform: [{ translateY: 6 }] },
  unit: { fontFamily: Fonts.regular, fontSize: 18, color: Dome.link },
  label: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 19, letterSpacing: 0.28, color: Dome.fg2, marginTop: 2 },
  rule: { width: 1, height: 46, backgroundColor: FIG_RULE },
});

// All | Group | Private
const ft = StyleSheet.create({
  pill: { height: 48, flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 5, flexShrink: 1 },
  tab: { height: 38, paddingHorizontal: 18, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: '#FFFFFF', paddingHorizontal: 20 },
  label: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  labelOn: { fontFamily: Fonts.semiBold, color: '#000000' },
});

// Month markers and lesson rows
const rw = StyleSheet.create({
  marker: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, paddingTop: 26, paddingBottom: 10, paddingHorizontal: Dome.textSide },
  card: { marginHorizontal: Dome.side },
  cardIn: { paddingVertical: 6 },
  sep: { height: 1, marginLeft: 77, backgroundColor: Dome.hairline },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 15, paddingLeft: 21, paddingRight: 17, minHeight: 44 },
  date: { width: 40, alignItems: 'center' },
  dateNum: { fontFamily: Fonts.medium, fontSize: 22, lineHeight: 25, color: Dome.fg1, fontVariant: ['tabular-nums'] },
  dateDay: { fontFamily: Fonts.regular, fontSize: 12, lineHeight: 15, color: Dome.fg2 },
  body: { flex: 1, minWidth: 0 },
  title: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 5 },
  meta: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  who: { flexDirection: 'row', alignItems: 'center', flexShrink: 0 },
  av: {
    width: 26, height: 26, borderRadius: 13, backgroundColor: Dome.avatar, borderWidth: 1.5, borderColor: AV_RIM,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
  },
  avImg: { width: 23, height: 23, borderRadius: 11.5 },
  avGold: { width: 23, height: 23, borderRadius: 11.5, alignItems: 'center', justifyContent: 'center' },
  avTxt: { fontFamily: Fonts.medium, fontSize: 11, color: Dome.fg1 },
  more: { marginLeft: 5, fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  track: { marginTop: 9, height: 2, borderRadius: 1, backgroundColor: FIG_RULE, overflow: 'hidden' },
  fill: { height: 2, borderRadius: 1 },
});

// Calendar
const cl = StyleSheet.create({
  todayWrap: { height: 44 },
  today: { height: 44, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  todayTxt: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 24, paddingLeft: Dome.textSide, paddingRight: Dome.side },
  month: { flexShrink: 1, fontFamily: Fonts.medium, fontSize: 29, lineHeight: 37, letterSpacing: -0.3, color: Dome.fg1 },
  navs: { flexDirection: 'row', gap: 8 },
  card: { marginTop: 16, marginHorizontal: Dome.side },
  cardIn: { paddingTop: 17, paddingBottom: 13, paddingHorizontal: 13 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 2 },
  dow: { width: `${100 / 7}%`, textAlign: 'center', fontFamily: Fonts.regular, fontSize: 12.5, lineHeight: 16, color: Dome.muted },
  slot: { width: `${100 / 7}%`, height: 46 },
  cell: { height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', gap: 4 },
  cellOn: { backgroundColor: '#FFFFFF' },
  num: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 20, color: Dome.fg2, fontVariant: ['tabular-nums'] },
  numHas: { color: Dome.fg1 },
  numOn: { fontFamily: Fonts.semiBold, color: '#000000' },
  dots: { flexDirection: 'row', gap: 3, height: 4 },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: Dome.gold },
  diamond: { height: 4, justifyContent: 'center', alignItems: 'center', width: 8 },
  key: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 6, paddingTop: 14, paddingHorizontal: 10 },
  keyItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  keyTxt: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
});

// The picked day's lessons
const dr = StyleSheet.create({
  cardIn: { paddingVertical: 5 },
  sep: { height: 1, marginLeft: 75, backgroundColor: Dome.hairline },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 13, paddingLeft: 21, paddingRight: 17, minHeight: 44 },
  av: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: Dome.avatar, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
  },
  avImg: { width: 38, height: 38, borderRadius: 19 },
  avTxt: { fontFamily: Fonts.medium, fontSize: 13, color: Dome.fg1 },
  body: { flex: 1, minWidth: 0 },
  title: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  meta: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },
  chip: { width: 30, height: 30, borderRadius: 15, backgroundColor: CHIP, alignItems: 'center', justifyContent: 'center' },
});

// Notes
const nt = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, paddingTop: 30, paddingBottom: 6, paddingLeft: Dome.textSide, paddingRight: 24 },
  // A tall line box (no clipping), pulled back to the design's 76pt.
  bigNum: { fontFamily: DomeType.numeric, fontSize: 84, lineHeight: 108, marginVertical: -16, letterSpacing: -4, color: Dome.fg1, transform: [{ translateY: 6 }] },
  bigLabel: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, letterSpacing: 0.3, color: Dome.fg2, marginTop: 4, marginLeft: 5 },
  side: { gap: 10, paddingBottom: 2 },
  sideRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'flex-end', gap: 8, transform: [{ translateY: 2 }] },
  sideNum: { fontFamily: Fonts.medium, fontSize: 26, lineHeight: 30, color: Dome.fg1 },
  sideLabel: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  sideRule: { height: 1, backgroundColor: FIG_RULE },
  list: { marginTop: 22, gap: 10 },
  card: { marginHorizontal: Dome.side },
  cardIn: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 19, paddingBottom: 17, paddingLeft: 23, paddingRight: 17 },
  cardBody: { flex: 1, minWidth: 0 },
  title: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 22, color: Dome.fg1 },
  body: { fontFamily: Fonts.regular, fontSize: 14.5, lineHeight: 20, color: Dome.fg2, marginTop: 4 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  meta: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  clips: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 },
  clipsTxt: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.link },
  chip: { width: 30, height: 30, borderRadius: 15, backgroundColor: CHIP, alignItems: 'center', justifyContent: 'center' },
});
