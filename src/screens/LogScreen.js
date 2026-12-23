import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import {
  Alert,
  View,
  Text,
  StyleSheet,
  SectionList,
  FlatList,
  ScrollView,
  TouchableOpacity,
  Animated,
  Modal,
  Switch,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  useWindowDimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Rect, Defs, Stop, LinearGradient as SvgLinear, RadialGradient } from 'react-native-svg';
import { useFocusEffect } from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Fonts } from '../theme';
import { Dome, DomeText, DomeType } from '../theme/dome';
import { DomeBackground, DomeCard, Glass, GlassIconButton, BackPill, GoldButton, useDomeTop, TopSheen } from '../components/dome';
import { ArrowUpRight } from '../components/dome/icons';
import { getClassInputs, getNotes, getUser, getLessonMinutes } from '../storage/storage';
import {
  getPendingClasses,
  addPendingClass,
  updatePendingClass,
  removePendingClass,
} from '../storage/pendingClasses';
import { getMyCouple } from '../storage/coupleStorage';
import { processClassDraft } from '../services/classSubmission';
import LogModal from '../components/LogModal';
import TabHeader, { useIsParentAccount } from '../components/TabHeader';
import StyleTitle from '../components/StyleTitle';
import { useDomeTabBarSpace } from '../components/dome/DomeTabBar';
import PullLogo, { usePullRefresh } from '../components/PullLogo';
import LogSkeleton from '../components/LogSkeleton';
import { dayLabel } from '../utils/dates';
import { lessonPrep } from '../components/lessons/lessonReadiness';
import NotReadySheet from '../components/lessons/NotReadySheet';
import { lessonFocusCount, isCoupleLessonItem, getCoupleLessonFocusCounts } from '../components/lessons/lessonFocusPoints';
import { CpSection, CpCard, Divider, DateBadge, Pill } from '../components/competitions/parts';
import { ChevronRightIcon } from '../components/competitions/icons';
import { useCalendarCompetitions } from '../components/competitions/data';

const LOG_CACHE_KEY = '@cache_log';
const SKIP_ADD_REMINDER_KEY = '@skip_add_class_reminder';

// ─── Lessons (Dome redesign: DL-Lessons-A, DL-Cal-A, DX-Notes, DX-Empty-Lessons)
const DAY_DIM = '#9A9DA6'; // calendar days without a lesson
const FIG_RULE = 'rgba(255,255,255,0.16)';
const CHIP = 'rgba(255,255,255,0.10)';

const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DOW = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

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
function Chevron({ dir, color }) {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <Path d={dir === 'back' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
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

// ─── Helpers ──────────────────────────────────────────────────────────────────
function isPrivateLesson(lessonType) {
  // 'group' or 'public' = group; everything else (private or null/legacy) = private
  return lessonType !== 'group' && lessonType !== 'public';
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const pad2 = (n) => String(n).padStart(2, '0');
const monthKey = (d) => `${d.getFullYear()}-${d.getMonth()}`;

// Days between the item's calendar day and today (0 = today, 1 = yesterday).
function daysAgo(iso) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const d = new Date(iso);
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((today - day) / 86400000);
}

function lessonTitle(item) {
  return item.title
    || item.ai_primary_focus
    || (item.practice_point_1 || '').split(' ').slice(0, 6).join(' ')
    || 'Untitled lesson';
}

// Month sections, newest first: [{ key, title, data }]
function byMonth(items, dateField) {
  const map = new Map();
  for (const it of items) {
    const d = new Date(it[dateField] || it.created_at);
    const key = monthKey(d);
    if (!map.has(key)) map.set(key, { key, title: `${MONTH_FULL[d.getMonth()]} ${d.getFullYear()}`, data: [] });
    map.get(key).data.push(it);
  }
  return Array.from(map.values());
}

// What a lesson row says under its title — or, while it isn't ready, why.
// Focus points not ready (components/lessons/lessonReadiness):
//   being written down / extracted → "Focus points on the way" (DL-Lessons-A, DL-Cal-A)
//   waiting for the coach          → greyed, "Focus points coming soon" (DL-Lessons-Pending)
function lessonStatus(item) {
  if (item._failed) return { text: 'Didn’t save — tap to try again', tone: 'danger' };
  if (item._localPending) return { text: 'Saving…', tone: 'muted' };
  if (item.status === 'error' || item.status === 'failed') {
    return { text: 'Couldn’t be analysed — your coach can ask us to run it again', tone: 'danger' };
  }
  const prep = lessonPrep(item);
  if (prep === 'processing') {
    const day = 24 * 3600 * 1000;
    if (Date.now() - new Date(item.created_at).getTime() > day) {
      return { text: 'Taking longer than usual to analyse', tone: 'muted' };
    }
    return { text: 'Focus points on the way', tone: 'way' };
  }
  if (prep === 'review') return { text: 'Focus points coming soon', tone: 'soon' };
  return null;
}

function lessonMeta(item, minutes) {
  const parts = [isCoupleLessonItem(item) ? 'Private couple lesson' : isPrivateLesson(item.lesson_type) ? 'Private' : 'Group'];
  if (minutes) parts.push(`${minutes} min`);
  parts.push(item._corrections > 0 ? plural(item._corrections, 'correction') : 'no corrections');
  return parts.join(' · ');
}


// ─── Pieces ───────────────────────────────────────────────────────────────────
// One season figure: a big Michroma number, its unit, a word under it.
function SeasonFigure({ value, unit, label, align = 'flex-start' }) {
  return (
    <View style={[st.fig, { alignItems: align }]}>
      <View style={st.figRow}>
        <Text style={st.value} allowFontScaling={false}>{value}</Text>
        {unit ? <Text style={st.unit} allowFontScaling={false}>{unit}</Text> : null}
      </View>
      <Text style={st.label} numberOfLines={1}>{label}</Text>
    </View>
  );
}

// All | Group | Private in a glass pill, each tab as wide as its word.
function FilterTabs({ value, onChange }) {
  return (
    <Glass radius={24} style={ft.pill} accessibilityRole="tablist" accessibilityLabel="Filter lessons">
      {[['all', 'All'], ['group', 'Group'], ['private', 'Private']].map(([key, label]) => {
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

function DateCol({ iso, dim }) {
  const d = new Date(iso);
  const ago = daysAgo(iso);
  return (
    <View style={rw.date}>
      <Text style={[rw.dateNum, dim && rw.dimText]} allowFontScaling={false}>{pad2(d.getDate())}</Text>
      <Text style={[rw.dateDay, dim && rw.dimFaint]} allowFontScaling={false}>
        {ago === 0 ? 'Today' : ago === 1 ? 'Yest' : WEEKDAY_SHORT[d.getDay()]}
      </Text>
    </View>
  );
}

// How far a lesson is on its way to ready (focus points on the way).
function pendingProgress(item) {
  const start = new Date(item.created_at).getTime();
  const end = new Date(item._pendingDeadline).getTime();
  if (!(end > start)) return null;
  return Math.max(0.04, Math.min(1, (Date.now() - start) / (end - start)));
}

// One lesson in a month card.
function LessonRow({ item, minutes, onPress }) {
  const status = lessonStatus(item);
  const text = status ? status.text : lessonMeta(item, minutes);
  const progress = item._pendingDeadline && (status?.tone === 'way' || status?.tone === 'soon') ? pendingProgress(item) : null;
  const dim = status?.tone === 'soon'; // waiting for the coach: the row is greyed
  return (
    <TouchableOpacity
      style={[rw.row, item._localPending && !item._failed && { opacity: 0.6 }]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`${lessonTitle(item)}. ${text}`}
    >
      <DateCol iso={item.created_at} dim={dim} />
      <View style={rw.body}>
        <Text style={[rw.title, dim && rw.dimText]} numberOfLines={2}>{lessonTitle(item)}</Text>
        <Text
          style={[rw.meta, status?.tone === 'danger' && { color: Dome.danger }, status?.tone === 'way' && { color: Dome.link }, dim && rw.dimText]}
          numberOfLines={1}
        >
          {text}
        </Text>
        {progress != null ? (
          <View style={rw.track}>
            <LinearGradient
              colors={['rgba(240,194,74,0.15)', Dome.goldSoft]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={[rw.fill, { width: `${Math.round(progress * 100)}%` }]}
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

const LessonCard = React.memo(function LessonCard({ rows, minutesById, onOpen }) {
  return (
    <DomeCard tone="cool" style={rw.card} contentStyle={rw.cardIn}>
      {rows.map((l, i) => (
        <View key={l.id}>
          {i > 0 ? <View style={rw.sep} /> : null}
          <LessonRow item={l} minutes={minutesById[l.id]} onPress={() => onOpen(l)} />
        </View>
      ))}
    </DomeCard>
  );
}, (a, b) => sameProps(a, b, ['onOpen'], ['rows']));

const noteDate = (iso) => dayLabel(iso);

function NoteCard({ item, lessonTitleOf, onPress }) {
  const linked = item.linked_class_input_id ? lessonTitleOf(item.linked_class_input_id) : null;
  const body = (item.content || '').trim();
  const clips = (item.video_clips || []).length;
  const head = item.title || body || 'Untitled note';
  const meta = [noteDate(item.updated_at || item.created_at), linked].filter(Boolean).join(' · ');
  return (
    <DomeCard tone="cool" style={nt.card} contentStyle={nt.cardIn} onPress={onPress} accessibilityLabel={`${head}. ${meta}`}>
      <View style={nt.cardBody}>
        <Text style={nt.title} numberOfLines={2}>{head}</Text>
        {item.title && body ? <Text style={nt.body} numberOfLines={2}>{body}</Text> : null}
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
      <View style={nt.chev}>
        <ArrowUpRight size={12} />
      </View>
    </DomeCard>
  );
}

function MonthMarker({ title, count, noun = 'lesson' }) {
  return (
    <View style={rw.marker}>
      <Text style={DomeText.h2} numberOfLines={1}>{title}</Text>
      <Text style={DomeText.meta}>{plural(count, noun)}</Text>
    </View>
  );
}

// The empty state: a glass medallion, a title, a line, and (when it helps) one
// gold action.
// The empty state (DX-Empty-Lessons): a title and a line, centred; the one gold
// action, when it helps, sits at the foot.
function EmptyState({ title, body, action, style }) {
  return (
    <View style={[s.empty, style]}>
      <View style={s.emptyMid}>
        <Text style={s.emptyTitle}>{title}</Text>
        {body ? <Text style={s.emptyBody}>{body}</Text> : null}
      </View>
      {action ? <View style={s.emptyFoot}>{action}</View> : null}
    </View>
  );
}

// ─── Calendar ─────────────────────────────────────────────────────────────────
// The month card grows out of the calendar button: its top-right corner rises
// into a tab around the button (DL-Cal-A). Drawn as one path at screen width.
const CAL_TAB = 60; // the tab's height above the card body
const CAL_ROW = 44;
const CAL_KEY = 31; // the Lesson / Competition key under the days
function calendarShape(w, h) {
  return `M 28 ${CAL_TAB} L ${w - 62} ${CAL_TAB} A 14 14 0 0 0 ${w - 48} ${CAL_TAB - 14} L ${w - 48} 24 `
    + `A 24 24 0 0 1 ${w} 24 L ${w} ${h - 28} A 28 28 0 0 1 ${w - 28} ${h} L 28 ${h} `
    + `A 28 28 0 0 1 0 ${h - 28} L 0 ${CAL_TAB + 28} A 28 28 0 0 1 28 ${CAL_TAB} Z`;
}

// `comps` (competitions, CP-S-Calendar): a competition day is a square, a
// lesson stays round; a month with one gets the Lesson / Competition key.
function LessonCalendar({ month, canPrev, canNext, onPrev, onNext, lessons, day, onDay, comps = [] }) {
  const { width: winW } = useWindowDimensions();
  const year = month.getFullYear();
  const m = month.getMonth();
  const daysIn = new Date(year, m + 1, 0).getDate();
  const lead = (new Date(year, m, 1).getDay() + 6) % 7; // Monday first
  const now = new Date();
  const isThisMonth = now.getFullYear() === year && now.getMonth() === m;

  const byDay = new Map();
  for (const l of lessons) {
    const d = new Date(l.created_at).getDate();
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(l);
  }
  const cells = [...Array(lead).fill(null), ...Array.from({ length: daysIn }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const compDays = new Map();
  for (const c of comps) {
    for (let t = new Date(`${c.start}T12:00:00`); t <= new Date(`${c.end}T12:00:00`); t.setDate(t.getDate() + 1)) {
      if (t.getFullYear() === year && t.getMonth() === m) compDays.set(t.getDate(), c);
    }
  }
  const withKey = compDays.size > 0;

  const w = winW - Dome.side * 2;
  const h = CAL_TAB + 8 + 44 + 22 + (cells.length / 7) * CAL_ROW + 12 + (withKey ? CAL_KEY : 0);
  const path = calendarShape(w, h);

  return (
    <View style={[cal.wrap, { height: h }]}>
      <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
        <Defs>
          <SvgLinear id="calFill" x1="0.37" y1="0" x2="0.63" y2="1">
            <Stop offset="0" stopColor={Dome.glassTop} />
            <Stop offset="0.55" stopColor={Dome.cardMid} />
            <Stop offset="1" stopColor={Dome.cardBottom} />
          </SvgLinear>
          <RadialGradient id="calCool" gradientUnits="userSpaceOnUse" cx="0" cy="0" rx={w * 1.2} ry={h * 1.2} fx="0" fy="0">
            <Stop offset="0" stopColor="#4a6a9a" stopOpacity="0.42" />
            <Stop offset="0.42" stopColor="#2e4670" stopOpacity="0.14" />
            <Stop offset="0.7" stopColor="#000000" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Path d={path} fill="url(#calFill)" />
        <Path d={path} fill="url(#calCool)" stroke={FIG_RULE} strokeWidth={1} />
      </Svg>

      <View style={cal.body}>
        <View style={cal.head}>
          <Text style={[DomeText.h2, { flex: 1 }]} numberOfLines={1}>{MONTH_FULL[m]} {year}</Text>
          <TouchableOpacity style={cal.nav} onPress={onPrev} disabled={!canPrev} accessibilityRole="button" accessibilityLabel="Previous month" accessibilityState={{ disabled: !canPrev }}>
            <Chevron dir="back" color={canPrev ? Dome.fg1 : DAY_DIM} />
          </TouchableOpacity>
          <TouchableOpacity style={cal.nav} onPress={onNext} disabled={!canNext} accessibilityRole="button" accessibilityLabel="Next month" accessibilityState={{ disabled: !canNext }}>
            <Chevron dir="forward" color={canNext ? Dome.fg1 : DAY_DIM} />
          </TouchableOpacity>
        </View>

        <View style={cal.grid}>
          {DOW.map((d, i) => (
            <Text key={`h${i}`} style={cal.dowTxt}>{d}</Text>
          ))}
          {cells.map((d, i) => {
            if (d == null) return <View key={`e${i}`} style={cal.cellSlot} />;
            const items = byDay.get(d) || [];
            const has = items.length > 0;
            const priv = items.some((l) => isPrivateLesson(l.lesson_type));
            const on = day === d;
            const today = isThisMonth && d === now.getDate();
            const comp = compDays.get(d);
            if (comp && !has) {
              return (
                <View key={d} style={cal.cellSlot} accessible accessibilityLabel={`${MONTH_FULL[m]} ${d}, ${comp.name}`}>
                  <View style={[cal.cell, cal.cellComp]}>
                    <Text style={[cal.cellNum, cal.cellNumHas]} allowFontScaling={false}>{d}</Text>
                  </View>
                </View>
              );
            }
            return (
              <View key={d} style={cal.cellSlot}>
                <TouchableOpacity
                  style={[cal.cell, has && !on && cal.cellHas, today && cal.cellToday, on && cal.cellOn]}
                  disabled={!has}
                  onPress={() => onDay(on ? null : d)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on, disabled: !has }}
                  accessibilityLabel={`${MONTH_FULL[m]} ${d}${has ? `, ${plural(items.length, 'lesson')}` : ''}`}
                  hitSlop={{ top: 5, bottom: 5, left: 2, right: 2 }}
                >
                  <Text style={[cal.cellNum, today && cal.cellNumToday, (has || on) && cal.cellNumHas]} allowFontScaling={false}>{d}</Text>
                  {has ? <View style={[cal.dot, { backgroundColor: priv ? Dome.blueSoft : Dome.gold }]} /> : null}
                </TouchableOpacity>
              </View>
            );
          })}
        </View>
        {withKey ? (
          <View style={cal.compKey}>
            <View style={cal.keyItem}><View style={cal.keyLesson} /><Text style={cal.compKeyTxt}>Lesson</Text></View>
            <View style={cal.keyItem}><View style={cal.keyComp} /><Text style={cal.compKeyTxt}>Competition</Text></View>
          </View>
        ) : null}
      </View>
    </View>
  );
}

// Under the calendar: how many, the dot key, or back to the whole month.
function CalendarListHead({ title, day, onWhole, noKey = false }) {
  return (
    <View style={cal.listHead}>
      <Text style={[DomeText.h2, { flex: 1 }]} numberOfLines={1}>{title}</Text>
      {day != null ? (
        <TouchableOpacity onPress={onWhole} hitSlop={{ top: 12, bottom: 12, left: 12, right: 8 }} accessibilityRole="button">
          <Text style={DomeText.link}>Show whole month</Text>
        </TouchableOpacity>
      ) : noKey ? null : (
        <View style={cal.key}>
          <View style={cal.keyItem}><View style={[cal.keyDot, { backgroundColor: Dome.gold }]} /><Text style={cal.keyTxt}>Group</Text></View>
          <View style={cal.keyItem}><View style={[cal.keyDot, { backgroundColor: Dome.blueSoft }]} /><Text style={cal.keyTxt}>Private</Text></View>
        </View>
      )}
    </View>
  );
}

// ─── Main screen ──────────────────────────────────────────────────────────────
// `preview` (DEV only, src/dev/DevPending): { inputs, notes?, minutesById?,
// dancer?, view?, notReadyId? } handed in instead of fetched — nothing is
// loaded or written.
export default function LogScreen({ navigation, preview: previewProp }) {
  const preview = __DEV__ ? (previewProp || null) : null; // ignored in release builds
  const [inputs, setInputs] = useState([]);
  const [notes, setNotes] = useState([]);
  const [pending, setPending] = useState([]);
  const [minutesById, setMinutesById] = useState({});
  const [coupleCorrections, setCoupleCorrections] = useState({}); // couple lessons: { classInputId: count }
  // Header: the dancer (the child, on a parent's account) and their partner.
  const [dancer, setDancer] = useState(null);
  const [partnerName, setPartnerName] = useState(null);
  const isParent = useIsParentAccount();
  // Lessons' foot button sits above the floating tab bar.
  const tabBarSpace = useDomeTabBarSpace();
  const domeTop = useDomeTop();

  const [view, setView] = useState(preview?.view || 'list'); // 'list' | 'calendar' | 'notes'
  const [notReady, setNotReady] = useState(null);    // the lesson whose "Not ready yet" sheet is up
  const [filter, setFilter] = useState('all');       // 'all' | 'group' | 'private'
  // Competition days: a preview hands them in; otherwise early access only.
  const liveCalComps = useCalendarCompetitions();
  const [calMonth, setCalMonth] = useState(() => { const n = preview?.month ? new Date(preview.month) : new Date(); return new Date(n.getFullYear(), n.getMonth(), 1); });
  const [calDay, setCalDay] = useState(null);
  const [noteQuery, setNoteQuery] = useState('');

  const [modalVisible, setModalVisible] = useState(false);
  const [reminderVisible, setReminderVisible] = useState(false);
  const [dontRemind, setDontRemind] = useState(false);
  const [retryDraft, setRetryDraft] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const hasLoadedRef = useRef(false);
  const processingIdsRef = useRef(new Set());
  const fadeAnim = useRef(new Animated.Value(0)).current;

  // Pull to refresh on whichever view is showing: the InBetween mark in the gap
  // the pull opens (iOS; Android keeps its native spinner).
  const viewScrollRef = useRef(null);
  const pull = usePullRefresh({
    refreshing,
    onRefresh: () => handleRefresh(),
    scrollToTop: () => {
      const r = viewScrollRef.current;
      if (r?.scrollTo) r.scrollTo({ y: 0, animated: true });
      else r?.getScrollResponder?.()?.scrollTo({ y: 0, animated: true });
    },
  });

  // Paint the header at once from Train's caches; load() refreshes them.
  useEffect(() => {
    if (preview) return;
    AsyncStorage.multiGet(['@cache_home', '@cache_home_couple'])
      .then(([[, home], [, couple]]) => {
        const u = home && JSON.parse(home)?.user;
        if (u) setDancer((d) => d || u);
        const p = couple && JSON.parse(couple)?.couple?.partner?.name;
        if (p) setPartnerName((n) => n || p);
      })
      .catch(() => {});
  }, []);

  async function load() {
    const [allInputs, allNotes, pendingList] = await Promise.all([
      getClassInputs(),
      getNotes(),
      getPendingClasses(),
    ]);
    setInputs(allInputs);
    setNotes(allNotes);
    setPending(pendingList);
    AsyncStorage.setItem(LOG_CACHE_KEY, JSON.stringify({ inputs: allInputs, notes: allNotes })).catch(() => {});

    // Secondary, non-blocking: durations, couple corrections, header names.
    getLessonMinutes(allInputs.map((i) => i.id)).then(setMinutesById).catch(() => {});
    const coupleIds = allInputs.filter(isCoupleLessonItem).map((i) => i.id);
    if (coupleIds.length) {
      getCoupleLessonFocusCounts(coupleIds).then(setCoupleCorrections).catch(() => {});
    }
    getUser().then((u) => { if (u) setDancer(u); }).catch(() => {});
    getMyCouple().then((c) => setPartnerName(c?.partner?.name || null)).catch(() => {});
  }

  function draftToDisplayItem(draft) {
    return {
      id: draft._pendingId,
      created_at: draft.createdAt,
      practice_point_1: draft.practicePoint1,
      practice_point_2: draft.showSecond ? draft.practicePoint2 : null,
      teacher_name: draft.teacherName || null,
      lesson_type: draft.lessonType || null,
      dance: draft.selectedDances?.length ? draft.selectedDances.join(', ') : null,
      title: (draft.practicePoint1 || '').split(' ').slice(0, 6).join(' '),
      _localPending: true,
      _failed: !!draft._failed,
      _draft: draft,
    };
  }

  function startProcessing(draft) {
    processClassDraft(draft)
      .then(async () => {
        await removePendingClass(draft._pendingId);
        await load();
      })
      .catch(async (err) => {
        console.warn('[LogScreen] class submit failed:', err);
        await updatePendingClass(draft._pendingId, { _failed: true });
        const list = await getPendingClasses();
        setPending(list);
      });
  }

  async function handleModalSubmit(draft) {
    if (retryDraft) {
      await removePendingClass(retryDraft._pendingId);
    }
    const clean = { ...draft, _failed: false };
    await addPendingClass(clean);
    const list = await getPendingClasses();
    setPending(list);
    setModalVisible(false);
    setRetryDraft(null);
    startProcessing(clean);
  }

  function handleRetry(draft) {
    setRetryDraft(draft);
    setModalVisible(true);
  }

  function handleModalClose() {
    setModalVisible(false);
    setRetryDraft(null);
  }

  async function handleRefresh() {
    setRefreshing(true);
    try { await load(); } catch {}
    setRefreshing(false);
  }

  useFocusEffect(useCallback(() => {
    const isFirst = !hasLoadedRef.current;
    if (isFirst) setIsLoading(true);
    const reveal = () => {
      fadeAnim.setValue(0);
      Animated.timing(fadeAnim, { toValue: 1, duration: 200, useNativeDriver: true }).start();
    };
    async function init() {
      if (preview) {
        setInputs(preview.inputs || []);
        setNotes(preview.notes || []);
        setMinutesById(preview.minutesById || {});
        setDancer(preview.dancer || null);
        setIsLoading(false);
        reveal();
        const nr = preview.notReadyId && (preview.inputs || []).find((i) => i.id === preview.notReadyId);
        if (nr) setTimeout(() => setNotReady(nr), 300);
        return;
      }
      let revealed = false;
      if (isFirst) {
        try {
          const raw = await AsyncStorage.getItem(LOG_CACHE_KEY);
          if (raw) {
            const { inputs: ci, notes: cn } = JSON.parse(raw);
            setInputs(ci || []);
            setNotes(cn || []);
            setIsLoading(false);
            reveal(); // fade cached content in NOW — don't wait on the network
            revealed = true;
          }
        } catch {}
      }
      try { await load(); } catch {}
      hasLoadedRef.current = true;
      setIsLoading(false);
      if (isFirst) {
        if (!revealed) reveal(); // no cache: skeleton was showing, fade in after load
        try {
          const orphans = await getPendingClasses();
          orphans.filter((d) => !d._failed && !processingIdsRef.current.has(d._pendingId))
            .forEach((d) => {
              processingIdsRef.current.add(d._pendingId);
              startProcessing(d);
            });
        } catch {}
      }
    }
    init();
  }, []));

  async function handleLogLesson() {
    const skip = await AsyncStorage.getItem(SKIP_ADD_REMINDER_KEY);
    if (skip === 'true') {
      setModalVisible(true);
    } else {
      setDontRemind(false);
      setReminderVisible(true);
    }
  }

  // The switch writes as it's flipped: leaving by Cancel or the backdrop has to
  // honour it too, not just "Log it myself anyway".
  function rememberDontRemind(on) {
    setDontRemind(on);
    AsyncStorage.setItem(SKIP_ADD_REMINDER_KEY, on ? 'true' : 'false').catch(() => {});
  }

  function handleReminderContinue() {
    setReminderVisible(false);
    setModalVisible(true);
  }

  // A lesson that isn't ready says why instead of opening an empty summary.
  function openLesson(item) {
    if (item._failed) { handleRetry(item._draft); return; }
    if (item._localPending) {
      Alert.alert('Saving lesson', 'Your lesson is being processed. It will appear fully in a moment.', [{ text: 'OK' }]);
      return;
    }
    // Focus points not there yet: "Not ready yet" (DL-Lessons-NotReady).
    if (lessonPrep(item)) { setNotReady(item); return; }
    navigation.navigate('ClassDetail', { inputId: item.id });
  }

  // ─── Data for the views ────────────────────────────────────────────────────
  const lessons = useMemo(() => {
    const merged = [...pending.map(draftToDisplayItem), ...inputs]
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    return merged.map((l) => ({
      ...l,
      // One count everywhere (lessonFocusPoints.js): own points ready for the
      // dancer + a couple lesson's shared points.
      _corrections: lessonFocusCount(l, coupleCorrections),
    }));
  }, [pending, inputs, coupleCorrections]); // eslint-disable-line react-hooks/exhaustive-deps

  const recorded = lessons.filter((l) => !l._localPending);
  const totalCorrections = recorded.reduce((n, l) => n + l._corrections, 0);
  const floorMinutes = recorded.reduce((n, l) => n + (minutesById[l.id] || 0), 0);
  const floor = floorMinutes >= 60
    ? { value: String(Math.round(floorMinutes / 60)), unit: 'h' }
    : { value: String(floorMinutes), unit: floorMinutes ? 'm' : '' };

  const inFilter = (l) => filter === 'all' || (filter === 'private') === isPrivateLesson(l.lesson_type);
  const filtered = lessons.filter(inFilter);
  const sections = byMonth(filtered, 'created_at');

  // Calendar: from the first lesson's month to this month.
  const firstLesson = recorded[recorded.length - 1];
  const firstMonth = firstLesson
    ? new Date(new Date(firstLesson.created_at).getFullYear(), new Date(firstLesson.created_at).getMonth(), 1)
    : calMonth;
  const nowMonth = (() => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), 1); })();
  const monthLessons = filtered.filter((l) => monthKey(new Date(l.created_at)) === monthKey(calMonth));
  // Competitions in the month shown.
  const monthComps = (preview?.competitions || liveCalComps).filter((c) => {
    const a = new Date(`${c.start}T12:00:00`);
    const b = new Date(`${c.end}T12:00:00`);
    const first = new Date(calMonth.getFullYear(), calMonth.getMonth(), 1);
    const last = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 0, 23);
    return a <= last && b >= first;
  });
  const q = noteQuery.trim().toLowerCase();
  const shownNotes = q
    ? notes.filter((n) => `${n.title || ''} ${n.content || ''}`.toLowerCase().includes(q))
    : notes;
  const lessonTitleOf = (id) => {
    const l = inputs.find((i) => i.id === id);
    return l ? lessonTitle(l) : null;
  };

  const countLabel = view === 'calendar'
    ? `${plural(monthLessons.length, 'lesson')} in ${MONTH_FULL[calMonth.getMonth()]}`
    : plural(filtered.length, 'lesson');

  // Header: the dancer's style(s) — Lessons lists every style, so it names them
  // rather than offering a switch — and who, since when.
  const dancerStyle = dancer?.dance_style || '';
  const styleLabel = dancerStyle.includes('Latin') && dancerStyle.includes('Ballroom') ? 'Latin & Ballroom'
    : dancerStyle.includes('Ballroom') ? 'Ballroom'
    : dancerStyle.includes('Latin') ? 'Latin'
    : 'Lessons';
  const first = (name) => (name || '').trim().split(/\s+/)[0] || '';
  const dancers = [first(dancer?.name), first(partnerName)].filter(Boolean).join(' & ');
  const since = firstLesson
    ? `since ${MONTH_FULL[new Date(firstLesson.created_at).getMonth()]} ${new Date(firstLesson.created_at).getFullYear()}`
    : null;
  const headerSub = [dancers, isParent ? 'parent’s account' : since].filter(Boolean).join(' · ') || null;

  if (isLoading) {
    return <LogSkeleton />;
  }

  // Figures + filter row head the lessons and the calendar and scroll with them,
  // so a pull opens the gap — and shows the mark — above them. The row sits
  // above the calendar card so its button stays on the card's raised tab.
  const calendarOn = view === 'calendar';
  const pageHead = (
    <View style={s.pageHead}>
      {recorded.length > 0 ? (
        <View
          style={s.figures}
          accessible
          accessibilityLabel={`${plural(recorded.length, 'lesson')}, ${plural(totalCorrections, 'correction')}, ${floor.value}${floor.unit} on the floor`}
        >
          <SeasonFigure value={String(recorded.length)} label={recorded.length === 1 ? 'lesson' : 'lessons'} />
          <View style={st.rule} />
          <SeasonFigure value={String(totalCorrections)} label={totalCorrections === 1 ? 'correction' : 'corrections'} align="center" />
          <View style={st.rule} />
          <SeasonFigure value={floor.value} unit={floor.unit} label="on the floor" align="flex-end" />
        </View>
      ) : null}
      <View style={s.filterRow}>
        <FilterTabs value={filter} onChange={(f) => { setFilter(f); setCalDay(null); }} />
        <View style={s.filterBtns}>
          <GlassIconButton
            size={48}
            iconNode={<NotesIcon />}
            label={`Notes, ${plural(notes.length, 'note')}`}
            badge={notes.length}
            badgeTone="count"
            onPress={() => setView(view === 'notes' ? 'list' : 'notes')}
          />
          {calendarOn ? (
            <TouchableOpacity
              style={s.calOn}
              onPress={() => { setCalDay(null); setView('list'); }}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Calendar view"
              accessibilityState={{ selected: true }}
            >
              <CalendarIcon />
            </TouchableOpacity>
          ) : (
            <GlassIconButton
              size={48}
              iconNode={<CalendarIcon />}
              label="Calendar view"
              onPress={() => { setCalDay(null); setView('calendar'); }}
            />
          )}
        </View>
      </View>
    </View>
  );

  const pullLogo = pull.ios ? (
    <View pointerEvents="none" style={s.pullLogo}>
      <PullLogo ref={pull.logoRef} refreshing={refreshing} />
    </View>
  ) : null;

  // Each month is one card: the list renders a month per item.
  const monthCards = sections.map((sec) => ({ key: sec.key, title: sec.title, count: sec.data.length, data: [{ id: sec.key, rows: sec.data }] }));
  const calShown = calDay == null ? monthLessons : monthLessons.filter((l) => new Date(l.created_at).getDate() === calDay);
  const noCoach = !!dancer && !dancer.latin_coach_id && !dancer.ballroom_coach_id;

  const notesCount = notes.length;
  const notesVideos = notes.reduce((n, x) => n + (x.video_clips || []).length, 0);
  const notesLinked = notes.filter((x) => x.linked_class_input_id).length;
  const notesHead = (
    <View style={nt.head} accessible accessibilityLabel={`${plural(notesCount, 'note')}, ${plural(notesVideos, 'video')}, ${notesLinked} linked`}>
      <View style={{ flexShrink: 1 }}>
        <Text style={nt.bigNum} allowFontScaling={false}>{notesCount}</Text>
        <Text style={nt.bigLabel}>{notesCount === 1 ? 'note' : 'notes'}</Text>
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
  );

  return (
    <View style={{ flex: 1, backgroundColor: Dome.bg }}>
      <DomeBackground />
      <View style={[s.safe, { paddingTop: domeTop }]}>
        {/* Lists run under the floating tab bar and fade out over it; Notes keeps
            its foot (search + Note) above the bar. */}
        <Animated.View style={{ flex: 1, opacity: fadeAnim, paddingBottom: view === 'notes' ? tabBarSpace : 0 }}>
          {view === 'notes' ? (
            <View style={s.backRow}>
              <BackPill label="Lessons" onPress={() => setView('list')} />
            </View>
          ) : (
            <TabHeader
              navigation={navigation}
              dome
              lead={<StyleTitle dark label={styleLabel} sub={headerSub} />}
            />
          )}

          {/* On Notes the search field sits at the foot: lift it over the keyboard. */}
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' && view === 'notes' ? 'padding' : undefined}
          >
          <View style={{ flex: 1 }}>
            {pullLogo}
            {view === 'list' && lessons.length === 0 && filter === 'all' ? (
              // No lesson at all (DX-Empty-Lessons): the words centred, the one
              // action at the foot. The filter row stays only to reach notes.
              <ScrollView
                key="empty"
                ref={viewScrollRef}
                contentContainerStyle={{ flexGrow: 1, paddingBottom: tabBarSpace }}
                showsVerticalScrollIndicator={false}
                {...pull.scrollProps}
              >
                {notes.length > 0 ? pageHead : null}
                <EmptyState
                  style={{ flex: 1 }}
                  title="No lessons yet"
                  body="Your first lesson shows up here as soon as your coach records it."
                  action={noCoach ? (
                    <GoldButton
                      full
                      height={58}
                      label="Link your coach"
                      textStyle={{ fontSize: 18 }}
                      onPress={() => navigation.navigate('PROFILE', { tab: 'links' })}
                    />
                  ) : null}
                />
              </ScrollView>
            ) : view === 'list' ? (
              <SectionList
                key="list"
                ref={viewScrollRef}
                sections={monthCards}
                keyExtractor={(item) => item.id}
                stickySectionHeadersEnabled={false}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={[s.feed, { paddingBottom: tabBarSpace + 24 }]}
                ListHeaderComponent={pageHead}
                renderSectionHeader={({ section }) => (
                  <MonthMarker title={section.title} count={section.count} />
                )}
                renderItem={({ item }) => (
                  <LessonCard rows={item.rows} minutesById={minutesById} onOpen={openLesson} />
                )}
                ListEmptyComponent={(
                  <EmptyState
                    style={s.emptyInList}
                    title={`No ${filter} lessons yet`}
                    body="Your first lesson shows up here as soon as your coach records it."
                  />
                )}
                {...pull.scrollProps}
                refreshing={pull.ios ? undefined : refreshing}
                onRefresh={pull.ios ? undefined : handleRefresh}
              />
            ) : view === 'calendar' ? (
              <ScrollView
                key="calendar"
                ref={viewScrollRef}
                contentContainerStyle={[s.calScroll, { paddingBottom: tabBarSpace + 24 }]}
                showsVerticalScrollIndicator={false}
                {...pull.scrollProps}
              >
                {pageHead}
                <LessonCalendar
                  month={calMonth}
                  canPrev={calMonth > firstMonth}
                  canNext={calMonth < nowMonth}
                  onPrev={() => { setCalDay(null); setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1)); }}
                  onNext={() => { setCalDay(null); setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1)); }}
                  lessons={monthLessons}
                  day={calDay}
                  onDay={setCalDay}
                  comps={monthComps}
                />
                {monthComps.length > 0 && calDay == null ? (
                  <>
                    <CpSection top={34} title={monthComps.length === 1 ? 'Competition' : 'Competitions'} right={monthComps.length === 1 ? monthComps[0].range : monthComps.length} />
                    <CpCard>
                      {monthComps.map((c, i) => (
                        <React.Fragment key={c.id}>
                          {i > 0 ? <Divider /> : null}
                          <View style={s.compRow} accessible accessibilityLabel={`${c.name}. ${c.meta}. ${c.result || ''}`}>
                            <DateBadge day={c.badge.day} month={c.badge.month} />
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={s.compName} numberOfLines={2}>{c.name}</Text>
                              <Text style={s.compMeta} numberOfLines={2}>{c.meta}</Text>
                              {c.result ? <View style={{ flexDirection: 'row', marginTop: 8 }}><Pill label={c.result} /></View> : null}
                            </View>
                            <ChevronRightIcon />
                          </View>
                        </React.Fragment>
                      ))}
                    </CpCard>
                  </>
                ) : null}
                <CalendarListHead
                  noKey={monthComps.length > 0}
                  title={calDay == null ? countLabel : `${MONTH_FULL[calMonth.getMonth()]} ${calDay} · ${plural(calShown.length, 'lesson')}`}
                  day={calDay}
                  onWhole={() => setCalDay(null)}
                />
                {calShown.length === 0 ? (
                  <Text style={cal.empty}>
                    Nothing logged {calDay == null ? `in ${MONTH_FULL[calMonth.getMonth()]}` : `on ${MONTH_FULL[calMonth.getMonth()]} ${calDay}`}. Tap a marked day to see its lesson.
                  </Text>
                ) : (
                  <LessonCard rows={calShown} minutesById={minutesById} onOpen={openLesson} />
                )}
              </ScrollView>
            ) : (
              <FlatList
                key="notes"
                ref={viewScrollRef}
                data={shownNotes}
                keyExtractor={(item) => item.id}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={s.notesFeed}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                ListHeaderComponent={notesCount > 0 ? notesHead : null}
                renderItem={({ item }) => (
                  <NoteCard
                    item={item}
                    lessonTitleOf={lessonTitleOf}
                    onPress={() => navigation.navigate('NoteDetail', { noteId: item.id })}
                  />
                )}
                ListEmptyComponent={q ? (
                  <Text style={nt.none}>No note matches “{noteQuery.trim()}”.</Text>
                ) : (
                  <EmptyState
                    style={s.emptyInList}
                    title="No notes yet"
                    body="Write down what you want to remember from a lesson or a practice."
                  />
                )}
                {...pull.scrollProps}
                refreshing={pull.ios ? undefined : refreshing}
                onRefresh={pull.ios ? undefined : handleRefresh}
              />
            )}
          </View>

          {view === 'notes' ? (
            <View style={nt.foot}>
              <LinearGradient
                colors={['rgba(5,7,11,0)', 'rgba(5,7,11,0.9)', Dome.bg]}
                locations={[0, 0.45, 1]}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
              />
              <Glass radius={30} style={nt.search}>
                <Ionicons name="search" size={16} color={Dome.fg2} />
                <TextInput
                  style={nt.searchInput}
                  value={noteQuery}
                  onChangeText={setNoteQuery}
                  placeholder="Search notes"
                  placeholderTextColor={Dome.muted}
                  clearButtonMode="while-editing"
                  returnKeyType="search"
                  keyboardAppearance="dark"
                />
              </Glass>
              <GoldButton
                height={60}
                icon={<View style={{ marginLeft: 1 }}><PlusIcon size={18} /></View>}
                label="Note"
                accessibilityLabel="Write a note"
                style={nt.newNote}
                onPress={() => navigation.navigate('NoteDetail', {})}
              />
            </View>
          ) : null}
          </KeyboardAvoidingView>

          {/* The list fades out above the floating tab bar. */}
          {view !== 'notes' ? (
            <LinearGradient
              colors={['rgba(5,7,11,0)', 'rgba(5,7,11,0.92)', Dome.bg]}
              locations={[0, 0.62, 1]}
              style={[s.fade, { height: 140 }]}
              pointerEvents="none"
            />
          ) : null}

          {/* Log a lesson: a round gold + over the tab bar's right end. */}
          {view !== 'notes' ? (
            <TouchableOpacity
              style={[s.fab, { bottom: tabBarSpace }]}
              onPress={handleLogLesson}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Log a lesson"
            >
              <LinearGradient colors={[Dome.goldTop, Dome.gold]} style={s.fabFill}>
                <TopSheen radius={28} opacity={0.5} />
                <PlusIcon />
              </LinearGradient>
            </TouchableOpacity>
          ) : null}

          <NotReadySheet
            visible={!!notReady}
            onClose={() => setNotReady(null)}
            lessonTitle={notReady ? lessonTitle(notReady) : null}
          />

          <LogModal
            visible={modalVisible}
            onClose={handleModalClose}
            onSubmitted={handleModalSubmit}
            initialDraft={retryDraft}
          />

          <Modal visible={reminderVisible} transparent animationType="fade" onRequestClose={() => setReminderVisible(false)}>
            <TouchableOpacity style={s.reminderOverlay} activeOpacity={1} onPress={() => setReminderVisible(false)}>
              <TouchableOpacity style={s.reminderSheet} activeOpacity={1} onPress={() => {}}>
                <Glass radius={28} style={s.reminderIconWrap}>
                  <Ionicons name="information-circle-outline" size={28} color={Dome.fg1} />
                </Glass>
                <Text style={s.reminderTitle}>Lessons are added automatically</Text>
                <Text style={s.reminderBody}>
                  Your coach records lessons directly from their sessions. Only log a lesson yourself if your coach is not on InBetween yet.
                </Text>
                <TouchableOpacity
                  style={s.reminderToggleRow}
                  onPress={() => rememberDontRemind(!dontRemind)}
                  activeOpacity={0.7}
                >
                  <Text style={s.reminderToggleLabel}>Don't remind me again</Text>
                  <Switch
                    value={dontRemind}
                    onValueChange={rememberDontRemind}
                    trackColor={{ false: 'rgba(255,255,255,0.16)', true: Dome.gold }}
                    thumbColor="#fff"
                    ios_backgroundColor="rgba(255,255,255,0.16)"
                  />
                </TouchableOpacity>
                <GoldButton full height={52} label="Log it myself anyway" onPress={handleReminderContinue} />
                <TouchableOpacity onPress={() => setReminderVisible(false)} activeOpacity={0.7} style={s.reminderCancelBtn} accessibilityRole="button">
                  <Text style={s.reminderCancel}>Cancel</Text>
                </TouchableOpacity>
              </TouchableOpacity>
            </TouchableOpacity>
          </Modal>
        </Animated.View>
      </View>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  backRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Dome.side, height: 44 },
  // zIndex: the filter row stays above the calendar card, whose tab rises
  // round the calendar button.
  pageHead: { zIndex: 2 },
  figures: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 34, paddingBottom: 6, paddingHorizontal: 26 },
  filterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingTop: 24, paddingHorizontal: Dome.side },
  filterBtns: { flexDirection: 'row', gap: 8 },
  calOn: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  // Bottom room so the last row clears the round + button.
  feed: { paddingBottom: 96 },
  calScroll: { paddingBottom: 96 },
  compRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingLeft: 16, paddingRight: 14, minHeight: 44 },
  compName: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  compMeta: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },
  notesFeed: { paddingTop: 0, paddingBottom: 16 },
  pullLogo: { position: 'absolute', top: 14, left: 0, right: 0, alignItems: 'center' },
  empty: { alignSelf: 'stretch' },
  emptyInList: { paddingTop: 32 },
  emptyMid: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 34 },
  emptyTitle: { fontFamily: Fonts.medium, fontSize: 26, lineHeight: 32, letterSpacing: -0.3, color: Dome.fg1, textAlign: 'center', marginTop: 24 },
  emptyBody: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: Dome.fg2, textAlign: 'center', marginTop: 8 },
  // The action clears the round + that floats over the tab bar's right end.
  emptyFoot: { paddingHorizontal: Dome.side, paddingBottom: 70 },

  fade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  fab: {
    position: 'absolute',
    right: 18,
    width: 56,
    height: 56,
    borderRadius: 28,
    shadowColor: '#000',
    shadowOpacity: 0.55,
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 12,
    elevation: 8,
  },
  fabFill: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  fabRim: { ...StyleSheet.absoluteFillObject, borderRadius: 28, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.5)' },

  reminderOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 },
  reminderSheet: { width: '100%', backgroundColor: Dome.glassBottom, borderRadius: Dome.radiusCard, borderWidth: 1, borderColor: Dome.border, padding: 24, alignItems: 'center' },
  reminderIconWrap: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  reminderTitle: { fontFamily: Fonts.medium, fontSize: 20, lineHeight: 25, color: Dome.fg1, textAlign: 'center', marginBottom: 8 },
  reminderBody: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2, textAlign: 'center', marginBottom: 16 },
  reminderToggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', alignSelf: 'stretch', minHeight: 48, marginBottom: 12 },
  reminderToggleLabel: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1 },
  reminderCancelBtn: { marginTop: 6, minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
  reminderCancel: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
});

// Season figures
const st = StyleSheet.create({
  fig: { minWidth: 0, flexShrink: 1 },
  figRow: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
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

// Notes
const nt = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, paddingTop: 30, paddingBottom: 6, paddingLeft: Dome.textSide, paddingRight: 24, marginBottom: 22 },
  // A tall line box (no clipping), pulled back to the design's 76pt.
  bigNum: { fontFamily: DomeType.numeric, fontSize: 84, lineHeight: 108, marginVertical: -16, letterSpacing: -4, color: Dome.fg1, transform: [{ translateY: 6 }] },
  bigLabel: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, letterSpacing: 0.3, color: Dome.fg2, marginTop: 4, marginLeft: 5 },
  side: { gap: 10, paddingBottom: 2 },
  sideRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'flex-end', gap: 8, transform: [{ translateY: 2 }] },
  sideNum: { fontFamily: Fonts.medium, fontSize: 26, lineHeight: 30, color: Dome.fg1 },
  sideLabel: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  sideRule: { height: 1, backgroundColor: FIG_RULE },
  card: { marginHorizontal: Dome.side, marginBottom: 10 },
  cardIn: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 18, paddingBottom: 16, paddingLeft: 22, paddingRight: 16 },
  cardBody: { flex: 1, minWidth: 0 },
  title: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 22, color: Dome.fg1 },
  body: { fontFamily: Fonts.regular, fontSize: 14.5, lineHeight: 20, color: Dome.fg2, marginTop: 4 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  meta: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  clips: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 },
  clipsTxt: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.link },
  chev: { width: 30, height: 30, borderRadius: 15, backgroundColor: CHIP, alignItems: 'center', justifyContent: 'center' },
  none: { paddingTop: 30, paddingHorizontal: Dome.textSide, textAlign: 'center', fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: Dome.side, paddingTop: 14, paddingBottom: 14 },
  search: { flex: 1, minWidth: 0, height: 60, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 20 },
  searchInput: { flex: 1, minWidth: 0, height: 60, fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1, paddingVertical: 0 },
  newNote: { flexShrink: 0 },
});

// Month markers and rows
const rw = StyleSheet.create({
  marker: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, paddingTop: 26, paddingBottom: 10, paddingHorizontal: Dome.textSide },
  card: { marginHorizontal: Dome.side },
  cardIn: { paddingVertical: 5 },
  sep: { height: 1, marginLeft: 76, backgroundColor: Dome.hairline },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 15, paddingHorizontal: 20, minHeight: 44 },
  date: { width: 40, alignItems: 'center' },
  dateNum: { fontFamily: Fonts.medium, fontSize: 22, lineHeight: 25, color: Dome.fg1, fontVariant: ['tabular-nums'] },
  dateDay: { fontFamily: Fonts.regular, fontSize: 12, lineHeight: 15, color: Dome.fg2 },
  body: { flex: 1, minWidth: 0 },
  title: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  meta: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 3 },
  track: { marginTop: 9, height: 2, borderRadius: 1, backgroundColor: FIG_RULE, overflow: 'hidden' },
  fill: { height: 2, borderRadius: 1 },
  // A lesson waiting for its focus points (DL-Lessons-Pending).
  dimText: { color: Dome.muted },
  dimFaint: { color: '#6C6F77' },
});

// Calendar
const cal = StyleSheet.create({
  wrap: { marginTop: -48, marginHorizontal: Dome.side, shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 11, shadowOffset: { width: 0, height: 14 } },
  body: { position: 'absolute', left: 0, right: 0, top: CAL_TAB, paddingTop: 8, paddingBottom: 12, paddingLeft: 20, paddingRight: 14 },
  head: { flexDirection: 'row', alignItems: 'center', height: 44, marginRight: -12 },
  nav: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginLeft: -6 },
  dowTxt: { width: `${100 / 7}%`, height: 22, lineHeight: 22, textAlign: 'center', fontFamily: Fonts.regular, fontSize: 12, color: Dome.fg2 },
  cellSlot: { width: `${100 / 7}%`, height: CAL_ROW, alignItems: 'center', justifyContent: 'center' },
  cell: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  cellHas: { backgroundColor: 'rgba(255,255,255,0.16)' },
  cellToday: { borderWidth: 1.5, borderColor: Dome.fg2 },
  cellNumToday: { color: Dome.fg1 },
  cellOn: { borderWidth: 1.5, borderColor: Dome.gold },
  cellNum: { fontFamily: Fonts.regular, fontSize: 15, color: DAY_DIM, fontVariant: ['tabular-nums'] },
  cellNumHas: { fontFamily: Fonts.medium, color: Dome.fg1 },
  dot: { position: 'absolute', bottom: 4, width: 4, height: 4, borderRadius: 2 },
  cellComp: { borderRadius: 10, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.75)' },
  compKey: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 6, paddingTop: 12, paddingBottom: 2 },
  keyLesson: { width: 12, height: 12, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.3)' },
  keyComp: { width: 12, height: 12, borderRadius: 4, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.75)' },
  compKeyTxt: { fontFamily: Fonts.regular, fontSize: 12.5, color: Dome.fg2 },
  listHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 24, paddingBottom: 10, paddingHorizontal: Dome.textSide },
  key: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  keyItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  keyDot: { width: 6, height: 6, borderRadius: 3 },
  keyTxt: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.fg2 },
  empty: { paddingTop: 4, paddingHorizontal: Dome.textSide, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2 },
});
