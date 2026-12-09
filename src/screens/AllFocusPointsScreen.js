// Every focus point the dancer can train (design DA-AllFocus): a pushed screen
// back to Train — how many are left to train, the Solo | Couple | Group tabs,
// then one feed per side: what is active now (a Dome card each, with its
// practice button), then what has been retired (rows in one card). A group
// lesson's focus points retire when the same coach's next group lesson goes
// live, so the Group side shows the latest lesson per coach, then the rest.
import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Fonts } from '../theme';
import { Dome, DomeText, DomeType } from '../theme/dome';
import {
  DomeBackground,
  DomeCard,
  Glass,
  BackPill,
  GhostButton,
  useDomeTop,
  TopSheen,
} from '../components/dome';
import { PlayIcon, ReplayIcon, ArrowUpRight, Caret } from '../components/dome/icons';
import {
  getAllFocusPointsBundle,
  getActiveSoloFocusPoints,
  getPastFocusPoints,
  getPastGroupFocusPoints,
  getSessionCountForFocus,
  startTrainingSession,
} from '../utils/algorithm';
import { getActiveSession } from '../storage/activeSession';
import { handleRunningSession } from '../utils/openFocusSession';
import { backLabelFor } from '../utils/backLabel';
import { isGuestCouple, canSeeCouplePoints } from '../utils/guestCouple';
import { SkeletonBox } from '../components/Skeleton';
import { StyleMenu, MENU_W } from '../components/StyleTitle';
import { dayLabel } from '../utils/dates';
import { categoryFromDances } from '../utils/danceCategory';
import { getPartnerState, keptCouplePointsCount, undoRedirectFocus } from '../services/couple/guestPartner';
import { takeRedirectToast, redirectToastText } from '../services/couple/redirectToast';
import RedirectToast from '../components/couple/session/RedirectToast';
import CoupleTeaserCard from '../components/couple/CoupleTeaserCard';
import InviteGuestSheet from '../components/couple/InviteGuestSheet';
import { getLessonReadiness } from '../storage/storage';
import { supabase } from '../services/supabase/client';
import { moreFocus } from '../services/focusLevels';
import { BonusTag, BonusFrame, LockCard } from '../components/morefocus/BonusBits';

const SIDE = Dome.side;
const BONE = 'rgba(255,255,255,0.08)';
const CACHE_KEY = '@cache_all_focus_v2:'; // suffixed by dance category ('all' | 'latin' | 'ballroom')

// The tier word that opens a card's meta line ("Important · Private · Sat 5 Jul").
const TIER = {
  critical:   { label: 'Critical',   color: Dome.danger },
  important:  { label: 'Important',  color: Dome.fg2 },
  supporting: { label: 'Supporting', color: Dome.fg2 },
};
const NO_TIER = { label: 'Focus', color: Dome.fg2 };

const STYLE_OPTIONS = [
  { key: 'all', label: 'All styles' },
  { key: 'latin', label: 'Latin' },
  { key: 'ballroom', label: 'Ballroom' },
];

const EMPTY = {
  solo:   'Log a private lesson to get your next focus points.',
  couple: 'Your shared focus points from couple lessons show up here.',
  group:  'Focus points from your last group lessons show up here.',
};

const GROUP_HEAD = { latin: 'Latin group', ballroom: 'Ballroom group' };

// Where a focus point comes from: "Private · Sat 5 Jul", "Latin group · Today".
function sourceOf(item, kind) {
  const cls = item.class_inputs;
  const when = cls?.created_at || item.created_at;
  let head = 'Private';
  if (kind === 'couple') head = 'Couple';
  if (kind === 'group') head = GROUP_HEAD[categoryFromDances(item.dance)] || 'Group';
  return [head, when ? dayLabel(when) : null].filter(Boolean).join(' · ');
}

// How many sessions an active point asks for, and how many are done. A retired
// one (or a side that doesn't count them) has no target.
function progressOf(item) {
  const target = Number.isFinite(item._target) && item._target > 0 ? item._target : 0;
  const done = target ? Math.min(item._done || 0, target) : 0;
  return { target, done, complete: target > 0 && done >= target };
}

// The card's gold action, at DA-AllFocus's own padding (0 22 0 18) — the kit's
// GoldButton pads 19/24.
function GoldPill({ label, icon, onPress, disabled, accessibilityLabel }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      style={[c.goldWrap, disabled && { opacity: 0.45 }]}
    >
      <LinearGradient colors={[Dome.goldTop, Dome.gold]} style={c.gold}>
        <TopSheen radius={24} opacity={0.5} />
        {icon}
        <Text style={c.goldT} numberOfLines={1}>{label}</Text>
      </LinearGradient>
    </TouchableOpacity>
  );
}

// The Solo | Couple | Group tabs: a glass pill that hugs its tabs, the selected
// one white (DA-AllFocus).
function Tabs({ options, value, onChange }) {
  return (
    <Glass radius={24} style={s.seg} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <TouchableOpacity
            key={o.key}
            onPress={() => onChange(o.key)}
            activeOpacity={0.75}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={[s.segItem, on && s.segOn]}
          >
            <Text style={[s.segT, on && s.segTOn]} numberOfLines={1}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </Glass>
  );
}

function Head({ title, count }) {
  return (
    <View style={s.head}>
      <Text style={s.headT} numberOfLines={1}>{title}</Text>
      <Text style={s.headN}>{count}</Text>
    </View>
  );
}

// An active focus point: a warm card while it still asks for drills, a cool
// one once it's trained (then the button turns to "Again").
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

// meta: the line above the name, when the caller words it itself.
// bonus (More focus points): the "Bonus" word, a lighter border; quiet: a bonus
// card after the first one still to train — cool, its Start now outlined
// (DX-More-ListBonus).
const FocusCard = React.memo(function FocusCard({ item, kind, live, busy, disabled, onPractice, meta, bonus = false, quiet = false }) {
  const tier = TIER[item.tier] || NO_TIER;
  const { target, done, complete } = progressOf(item);
  const ghost = (complete || quiet) && !live;
  const label = live ? 'Resume' : complete && !live ? 'Again' : 'Start now';
  const spinner = <ActivityIndicator size="small" color={ghost ? Dome.fg1 : Dome.onGold} style={c.spin} />;

  return (
    <DomeCard tone={ghost ? 'cool' : 'warm'} style={c.card} contentStyle={c.inner}>
      {bonus ? <BonusFrame /> : null}
      {bonus ? <BonusTag /> : null}
      {meta ? (
        <Text style={c.meta} numberOfLines={1}>{meta}</Text>
      ) : (
        <Text style={c.meta} numberOfLines={1}>
          <Text style={{ color: tier.color }}>{tier.label}</Text>
          {` · ${sourceOf(item, kind)}`}
        </Text>
      )}
      <Text style={c.name} numberOfLines={2}>{item.name}</Text>
      {!!item.subtitle && (
        <Text style={c.cue} numberOfLines={2}>{item.subtitle}</Text>
      )}

      <View style={[c.foot, !target && c.footEnd]}>
        {target > 0 && (
          <View style={c.steps}>
            <View style={c.track}>
              {done > 0 && (
                <LinearGradient
                  colors={['rgba(232,181,48,0.10)', Dome.gold, Dome.goldSoft]}
                  locations={[0, 0.6, 1]}
                  start={{ x: 0, y: 0.5 }}
                  end={{ x: 1, y: 0.5 }}
                  style={[c.fill, { width: `${(done / target) * 100}%` }]}
                />
              )}
            </View>
            <Text style={[c.count, complete && c.countDone]} numberOfLines={1}>
              {complete ? `Trained · ${done} of ${target}` : `${done} of ${target} drilled`}
            </Text>
          </View>
        )}
        {ghost ? (
          <GhostButton
            label={label}
            icon={busy ? spinner : complete ? <ReplayIcon /> : <PlayIcon color={Dome.fg1} />}
            onPress={() => onPractice(item)}
            disabled={disabled}
            style={c.ghost}
            accessibilityLabel={`${label} ${bonus ? 'bonus focus point ' : ''}${item.name}${complete ? `, ${bonus ? 'bonus ' : ''}done, ${done} of ${target}` : ''}`}
          />
        ) : (
          <GoldPill
            label={label}
            icon={busy ? spinner : <PlayIcon />}
            onPress={() => onPractice(item)}
            disabled={disabled}
            accessibilityLabel={`${label} ${bonus ? 'bonus focus point ' : ''}${item.name}`}
          />
        )}
      </View>
    </DomeCard>
  );
}, (a, b) => sameProps(a, b, ['onPractice'], []));

// A retired focus point: one row of the Past card, still trainable.
function PastRow({ item, kind, first, live, busy, disabled, onPractice }) {
  const label = live ? 'Resume' : 'Again';
  return (
    <>
      {!first && <View style={c.rowLine} />}
      <TouchableOpacity
        style={[c.row, disabled && !busy && c.rowIdle]}
        activeOpacity={0.7}
        disabled={disabled}
        onPress={() => onPractice(item)}
        accessibilityRole="button"
        accessibilityLabel={`${label} ${item.name}, ${sourceOf(item, kind)}`}
      >
        <View style={c.rowText}>
          <Text style={c.rowName} numberOfLines={1}>{item.name}</Text>
          <Text style={c.rowMeta} numberOfLines={1}>{sourceOf(item, kind)}</Text>
        </View>
        <View style={c.rowGo}>
          {busy
            ? <ActivityIndicator size="small" color={Dome.fg1} style={c.spin} />
            : <ArrowUpRight size={12} />}
        </View>
      </TouchableOpacity>
    </>
  );
}

function FeedSkeleton() {
  return (
    <View style={s.skel}>
      <SkeletonBox width={90} height={14} borderRadius={4} style={s.skelMk} />
      {[0, 1, 2].map((i) => (
        <SkeletonBox key={i} width="100%" height={i === 0 ? 196 : 180} borderRadius={Dome.radiusCard} style={s.skelCard} />
      ))}
    </View>
  );
}

export default function AllFocusPointsScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const top = useDomeTop();
  // Open on the same Latin/Ballroom style the user is viewing in Train. Train
  // passes its active `category` ('latin' | 'ballroom' | null) as a route param;
  // null (single-style or no filter) maps to 'all'.
  const trainCategory = route?.params?.category;
  const initialFilter =
    trainCategory === 'latin' ? 'latin' : trainCategory === 'ballroom' ? 'ballroom' : 'all';

  const [loading, setLoading] = useState(true);
  const [danceStyle, setDanceStyle] = useState(null);
  const [couple, setCouple] = useState(null);
  // Train's "See all" opens on the side (Solo | Couple) the user was viewing.
  const [tab, setTab] = useState(['couple', 'group'].includes(route?.params?.tab) ? route.params.tab : 'solo'); // 'solo' | 'couple' | 'group'
  const [filter, setFilter] = useState(initialFilter); // 'all' | 'latin' | 'ballroom'
  const [solo, setSolo] = useState([]);
  const [couplePts, setCouplePts] = useState([]);
  const [group, setGroup] = useState([]);
  const [startingId, setStartingId] = useState(null);
  // Retired focus points — still trainable, listed under the active ones on
  // the Solo and Group sides. Fetched apart from the bundle, so with their own
  // loading flag: the warm cache flips `loading` in ms, long before they land.
  const [past, setPast] = useState([]);
  const [pastGroup, setPastGroup] = useState([]);
  const [pastLoading, setPastLoading] = useState(true);
  const [styleMenu, setStyleMenu] = useState(null);
  const styleBtnRef = useRef(null);

  // Train deep-links here with view:'past' when a lesson under review leaves
  // the dancer nothing active: land on the retired ones, once.
  const scrollRef = useRef(null);
  const wantPast = useRef(route?.params?.view === 'past');
  const [pastAt, setPastAt] = useState(null);
  // A guest partner (no account yet): the couple's focus points stay hidden —
  // the Couple side shows only how many wait, and the way to invite them.
  const [guest, setGuest] = useState(null); // { firstName, role, inviteCode, kept } | null
  const [inviteOpen, setInviteOpen] = useState(false);
  // DP-NotForMe-Done: back from a session whose "?" sent the point away — it
  // leaves the list at once (before the reload lands) and a toast offers Undo.
  const [redirected, setRedirected] = useState(null); // { focusPointId, name, choice, … } | null
  const [toastOn, setToastOn] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [reload, setReload] = useState(0);
  // More focus points (Solo side): the readiness' cycle — the bonus unlocked
  // (full rows, fetched by id) or how many still wait locked. A server
  // without the feature has neither: the list reads as before.
  const [moreR, setMoreR] = useState(null);
  const [bonusRows, setBonusRows] = useState([]);
  // DEV only (src/dev/DevMoreFocus): the screen's data handed in, nothing fetched.
  const preview = __DEV__ ? route?.params?.preview : null;

  useFocusEffect(useCallback(() => {
    const r = takeRedirectToast();
    if (r) { setRedirected(r); setToastOn(true); }
  }, []));

  async function handleUndo() {
    if (!redirected || undoing) return;
    setUndoing(true);
    try {
      await undoRedirectFocus(redirected.focusPointId);
      setRedirected(null);
      setToastOn(false);
      setReload((n) => n + 1); // the point comes back
    } catch {
      // Leave the toast up: the dancer can try again.
    } finally {
      setUndoing(false);
    }
  }

  useFocusEffect(useCallback(() => {
    let alive = true;
    (async () => {
      try {
        const p = await getPartnerState();
        if (p?.kind !== 'guest') { if (alive) setGuest(null); return; }
        const kept = await keptCouplePointsCount(p.coupleId);
        if (alive) setGuest({ firstName: p.firstName, role: p.role, inviteCode: p.inviteCode, kept });
      } catch { if (alive) setGuest(null); }
    })();
    return () => { alive = false; };
  }, []));

  useFocusEffect(useCallback(() => {
    let active = true;
    let freshPainted = false; // fresh network result already on screen → don't let the cache clobber it
    const cat = filter === 'all' ? null : filter;
    const key = CACHE_KEY + (cat || 'all');

    if (preview) {
      setSolo(preview.solo || []);
      setCouplePts([]);
      setGroup([]);
      setCouple(null);
      setDanceStyle(preview.danceStyle ?? null);
      setPast(preview.past || []);
      setPastGroup([]);
      setPastLoading(false);
      setMoreR(preview.readiness || null);
      setBonusRows(preview.bonusRows || []);
      setLoading(false);
      return () => { active = false; };
    }

    // The cycle's bonus / locked count (read only; nothing without a cycle).
    getLessonReadiness(null, cat).then(async (r) => {
      if (!active) return;
      setMoreR(r || null);
      const m = moreFocus(r);
      if (!m.plus || !m.bonus.length) { setBonusRows([]); return; }
      const ids = m.bonus.map((x) => x.focusPointId);
      const { data } = await supabase.from('focus_points').select('*').in('id', ids);
      if (!active) return;
      const byId = new Map((data || []).map((row) => [row.id, row]));
      setBonusRows(m.bonus.map((x) => byId.get(x.focusPointId) || { id: x.focusPointId, name: x.name }));
    }).catch(() => { if (active) { setMoreR(null); setBonusRows([]); } });

    const apply = (b) => {
      setSolo(b.solo || []);
      setCouplePts(b.couple_pts || []);
      setGroup(b.group || []);
      setCouple(b.couple ?? null);        // { coupleId } | null — gates the Couple tab
      setDanceStyle(b.danceStyle ?? null);
    };

    // 1) Instant paint from the per-category cache (no skeleton on a warm cache).
    //    Cache miss → skeleton until the single RPC lands.
    AsyncStorage.getItem(key).then((raw) => {
      if (!active || freshPainted) return;
      if (raw) {
        try { apply(JSON.parse(raw)); setLoading(false); return; } catch {}
      }
      setLoading(true);
    }).catch(() => {});

    // 2) ONE round-trip — get_all_focus_points returns solo + couple_pts + group
    //    (category-scoped) + couple meta + dance_style.
    // Drop the previous category's retired rows so a style switch can't paint
    // stale content while the new query is in flight.
    setPast([]);
    setPastGroup([]);
    setPastLoading(true);

    getAllFocusPointsBundle(cat).then(async (b) => {
      if (!active) return;
      if (b) {
        freshPainted = true;
        apply(b);
        AsyncStorage.setItem(key, JSON.stringify(b)).catch(() => {});
        // The bundle's `solo` array is the last private's readiness CHECKLIST —
        // it INNER JOINs get_lesson_readiness, so it comes back EMPTY whenever
        // readiness collapses (newest lesson awaiting admin approval → its focus
        // points are RLS-hidden). The student still has active focus points;
        // fall back to them so they stay reachable.
        if (!(b.solo || []).length) {
          try {
            const fallback = await getActiveSoloFocusPoints(cat);
            if (active && fallback.length) setSolo(fallback);
          } catch { /* keep the empty list */ }
        }
      }
      setLoading(false);
    }).catch(() => { if (active) setLoading(false); });

    // 3) Retired focus points — separate light queries (the bundle RPC only
    //    returns active ones). Never block the first paint.
    Promise.all([
      getPastFocusPoints(cat).catch(() => []),
      getPastGroupFocusPoints(cat).catch(() => []),
    ]).then(([solo, group]) => {
      if (!active) return;
      setPast(solo || []);
      setPastGroup(group || []);
      setPastLoading(false);
    });

    return () => { active = false; };
  }, [filter, reload]));

  // ── Derived ──
  // Train knows whether the dancer's styles and their couple's add up to both.
  const showDanceFilter = danceStyle === 'Latin & Ballroom' || !!route?.params?.canSwitch;
  const tabs = [{ key: 'solo', label: 'Solo' }];
  // A guest partner: the bundle may still report the couple (flagged isGuest),
  // but its shared points are hidden — the Couple side is the teaser + invite,
  // never an empty list. Without the guest's details, no Couple tab.
  const guestPartner = !!guest || isGuestCouple(couple);
  const linkedCouple = couple && !guestPartner && canSeeCouplePoints(couple) ? couple : null;
  const guestTeaser = guestPartner && guest?.kept > 0 ? guest : null;
  if (linkedCouple || guestTeaser) tabs.push({ key: 'couple', label: 'Couple' });
  tabs.push({ key: 'group', label: 'Group' });
  const activeTab = (tab === 'couple' && !linkedCouple && !guestTeaser) ? 'solo' : tab;
  const goneId = redirected?.focusPointId || null;
  const sideList = activeTab === 'solo' ? solo : activeTab === 'couple' ? (linkedCouple ? couplePts : []) : group;
  const list = goneId ? sideList.filter((x) => x.id !== goneId) : sideList;
  // Couple focus points have no retired list here: that side shows its active set.
  const pastList = activeTab === 'solo' ? past : activeTab === 'group' ? pastGroup : [];
  const styleLabel = STYLE_OPTIONS.find((o) => o.key === filter)?.label || 'All styles';
  const liveId = getActiveSession()?.focusPointId || null;
  const more = moreFocus(activeTab === 'solo' ? moreR : null);
  const bonusList = more.plus
    ? bonusRows.filter((x) => x.id !== goneId).map((x) => {
      const b = more.bonus.find((y) => y.focusPointId === x.id);
      return { ...x, _target: b?.target ?? 2, _done: b?.done ?? 0 };
    })
    : [];
  const firstOpenBonus = bonusList.find((x) => !progressOf(x).complete)?.id;

  useEffect(() => {
    if (!wantPast.current || loading || pastLoading || activeTab !== 'solo') return;
    if (!pastList.length) { wantPast.current = false; return; }
    if (pastAt == null) return;
    wantPast.current = false;
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ y: Math.max(0, pastAt - 6), animated: true }));
  }, [loading, pastLoading, activeTab, pastAt, pastList.length]);

  function openStyles() {
    styleBtnRef.current?.measureInWindow((x, y, w, h) => setStyleMenu({ x: x + w - MENU_W, y: y + h + 8 }));
  }

  // ── Practice launch ──
  async function handlePractice(item) {
    if (startingId || !item?.id) return;

    // A session is already running: its own point resumes it, any other says
    // to finish it first (the same everywhere — utils/openFocusSession).
    if (handleRunningSession(navigation, item.id)) return;

    setStartingId(item.id);
    try {
      const sessionId = await startTrainingSession(item.id, null);
      if (activeTab === 'couple' && linkedCouple) {
        // Couple FP: pass the full row + couple params, exactly like the Train
        // couple card — acquireCoupleLock inside FocusSession is the atomic gate.
        navigation.navigate('FocusSession', {
          focusPointId: item.id,
          focusPointData: item,
          sessionId,
          rank: 0,
          sessionCount: 0,
          couple: true,
          coupleId: linkedCouple.coupleId,
        });
      } else {
        const count = await getSessionCountForFocus(item.id);
        // A bonus point opens as one ("Bonus focus"), like from Train.
        const isBonus = Array.isArray(bonusRows) && bonusRows.some((r) => r.id === item.id);
        navigation.navigate('FocusSession', {
          focusPointId: item.id,
          sessionId,
          rank: isBonus ? -1 : 0,
          sessionCount: count,
          ...(isBonus ? { bonus: true } : {}),
        });
      }
    } finally {
      setStartingId(null);
    }
  }

  const rowProps = (item) => ({
    item,
    kind: activeTab,
    live: item.id === liveId,
    busy: item.id === startingId,
    disabled: !!startingId,
    onPractice: handlePractice,
  });

  // The hero: what is still left to train on this side, beside the counts.
  const left = list.filter((item) => !progressOf(item).complete).length;
  // With the bonus unlocked, the hero counts the bonus still to train.
  const bonusLeft = bonusList.filter((item) => !progressOf(item).complete).length;
  const heroN = bonusList.length ? bonusLeft : left;
  const hasPast = activeTab !== 'couple';

  const topBar = (
    <View style={s.top}>
      <BackPill label={backLabelFor(navigation, route, 'Train')} onPress={() => navigation.goBack()} />
      {showDanceFilter && (
        <TouchableOpacity
          ref={styleBtnRef}
          onPress={openStyles}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={`Style: ${styleLabel}. Change style`}
        >
          <Glass style={s.style}>
            <Text style={s.styleT} numberOfLines={1}>{styleLabel}</Text>
            <Caret />
          </Glass>
        </TouchableOpacity>
      )}
    </View>
  );

  return (
    <View style={s.page}>
      <DomeBackground />
      {loading ? (
        <View style={[s.flex, { paddingTop: top }]}>
          {topBar}
          <FeedSkeleton />
        </View>
      ) : (
        <ScrollView
          ref={scrollRef}
          style={s.flex}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingTop: top, paddingBottom: Math.max(124, insets.bottom + 30) }}
        >
          {topBar}
          <View
            style={s.hero}
            accessible
            accessibilityLabel={`${heroN} ${bonusList.length ? 'bonus' : 'focus points'} left to train, ${list.length} active${hasPast ? `, ${pastList.length} past` : ''}`}
          >
            <View>
              <Text style={s.heroN}>{heroN}</Text>
              <Text style={s.heroL}>{bonusList.length ? 'bonus to train' : 'left to train'}</Text>
            </View>
            <View style={s.tally}>
              <View style={s.tallyRow}>
                <Text style={s.tallyN}>{list.length}</Text>
                <Text style={s.tallyL}>active</Text>
              </View>
              {hasPast && (
                <>
                  <View style={s.tallyLine} />
                  <View style={s.tallyRow}>
                    <Text style={s.tallyN}>{pastLoading ? '–' : pastList.length}</Text>
                    <Text style={s.tallyL}>past</Text>
                  </View>
                </>
              )}
            </View>
          </View>

          <View style={s.tabsRow}>
            <Tabs options={tabs} value={activeTab} onChange={setTab} />
          </View>

          {bonusList.length > 0 && (
            <>
              <Head title="Bonus" count={bonusList.length} />
              <View style={s.cards}>
                {bonusList.map((item) => {
                  const when = item.class_inputs?.created_at || item.created_at;
                  return (
                    <FocusCard
                      key={item.id}
                      {...rowProps(item)}
                      bonus
                      quiet={item.id !== firstOpenBonus}
                      meta={when ? dayLabel(when) : 'Bonus'}
                    />
                  );
                })}
              </View>
            </>
          )}

          <Head title="Active" count={list.length} />
          {activeTab === 'couple' && guestTeaser ? (
            <CoupleTeaserCard
              count={guestTeaser.kept}
              firstName={guestTeaser.firstName}
              onInvite={() => setInviteOpen(true)}
              style={list.length ? s.teaser : null}
            />
          ) : null}
          {activeTab === 'couple' && guestTeaser && !list.length ? null : list.length ? (
            <View style={s.cards}>
              {list.map((item) => <FocusCard key={item.id} {...rowProps(item)} />)}
            </View>
          ) : (
            <Text style={s.none}>{EMPTY[activeTab]}</Text>
          )}
          {more.lockedCount > 0 && !more.plus ? (
            <LockCard lockedCount={more.lockedCount} baseCount={more.baseCount || list.length} />
          ) : null}

          {pastList.length > 0 && (
            <View onLayout={(e) => setPastAt(e.nativeEvent.layout.y)}>
              <Head title="Past" count={pastList.length} />
            </View>
          )}
          {pastList.length > 0 && (
            <DomeCard tone="cool" style={s.pastCard} contentStyle={s.pastInner}>
              {pastList.map((item, i) => <PastRow key={item.id} {...rowProps(item)} first={i === 0} />)}
            </DomeCard>
          )}
        </ScrollView>
      )}

      {/* The page fades into the ground under the home indicator (DA-AllFocus). */}
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(5,7,11,0)', 'rgba(5,7,11,0.9)', Dome.bg]}
        locations={[0, 0.7, 1]}
        style={s.bottomFade}
      />

      <InviteGuestSheet
        visible={inviteOpen}
        onClose={() => setInviteOpen(false)}
        firstName={guest?.firstName}
        role={guest?.role}
        inviteCode={guest?.inviteCode}
      />

      <RedirectToast
        visible={toastOn && !!redirected}
        text={redirected ? redirectToastText(redirected) : ''}
        onUndo={handleUndo}
        undoing={undoing}
        onHide={() => setToastOn(false)}
      />

      <StyleMenu
        at={styleMenu}
        options={STYLE_OPTIONS}
        value={filter}
        onSelect={setFilter}
        onClose={() => setStyleMenu(null)}
      />
    </View>
  );
}

// ─── Cards ────────────────────────────────────────────────────────────────────
const c = StyleSheet.create({
  card: { marginHorizontal: SIDE },
  // +1 on every side: the design's 1px card border sits outside its padding.
  inner: { paddingTop: 21, paddingBottom: 19, paddingLeft: 23, paddingRight: 19 },
  meta: DomeText.meta,
  name: { ...DomeText.cardTitle, marginTop: 4 },
  cue: { ...DomeText.bodySecondary, marginTop: 6, paddingRight: 6 },

  foot: { marginTop: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  footEnd: { justifyContent: 'flex-end' },
  steps: { flexShrink: 1, minWidth: 0, gap: 9 },
  track: { width: 92, height: 2, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.16)', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 1 },
  count: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.link, fontVariant: ['tabular-nums'] },
  countDone: { color: Dome.fg2 },
  spin: { width: 14, height: 14, transform: [{ scale: 0.7 }] },

  goldWrap: {
    height: 48, borderRadius: 24, flexShrink: 0,
    shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 1, shadowOffset: { width: 0, height: 1 },
  },
  gold: { height: 48, borderRadius: 24, paddingLeft: 18, paddingRight: 22, flexDirection: 'row', alignItems: 'center', gap: 9 },
  goldRim: { ...StyleSheet.absoluteFillObject, borderRadius: 24, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.5)' },
  goldT: { fontFamily: Fonts.semiBold, fontSize: 16, color: Dome.onGold },
  ghost: { paddingLeft: 17, paddingRight: 20, borderColor: 'rgba(255,255,255,0.42)', flexShrink: 0 },

  rowLine: { height: 1, marginLeft: 22, backgroundColor: Dome.hairline },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 44, paddingVertical: 14, paddingLeft: 22, paddingRight: 16 },
  rowIdle: { opacity: 0.5 },
  rowText: { flex: 1, minWidth: 0 },
  rowName: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  rowMeta: { ...DomeText.meta, marginTop: 3 },
  rowGo: {
    width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)',
    alignItems: 'center', justifyContent: 'center',
  },
});

// ─── Screen ───────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: Dome.bg },
  flex: { flex: 1 },

  top: {
    height: 44, paddingHorizontal: SIDE,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  style: { height: 44, paddingLeft: 16, paddingRight: 14, flexDirection: 'row', alignItems: 'center', gap: 7 },
  styleT: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1 },

  hero: {
    flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16,
    paddingTop: 30, paddingBottom: 6, paddingLeft: Dome.textSide, paddingRight: 24,
  },
  heroN: { fontFamily: DomeType.numeric, fontSize: 84, lineHeight: 100, marginTop: -4, marginBottom: -20, letterSpacing: -4, color: Dome.fg1 },
  heroL: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, letterSpacing: 0.3, color: Dome.fg2, marginTop: 4, marginLeft: 5 },
  tally: { gap: 10, paddingBottom: 0 },
  tallyRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'flex-end', gap: 8 },
  tallyN: { fontFamily: Fonts.medium, fontSize: 26, lineHeight: 30, color: Dome.fg1, fontVariant: ['tabular-nums'] },
  tallyL: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  tallyLine: { height: 1, backgroundColor: 'rgba(255,255,255,0.16)' },

  tabsRow: { flexDirection: 'row', paddingTop: 24, paddingHorizontal: SIDE },
  seg: { height: 48, paddingHorizontal: 5, flexDirection: 'row', alignItems: 'center', gap: 2 },
  segItem: { height: 38, borderRadius: 19, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: '#FFFFFF', paddingHorizontal: 20 },
  segT: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  segTOn: { fontFamily: Fonts.semiBold, color: '#000000' },

  head: {
    flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between',
    paddingTop: 26, paddingBottom: 10, paddingHorizontal: Dome.textSide,
  },
  headT: { fontFamily: Fonts.medium, fontSize: 17, color: Dome.fg1 },
  headN: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  cards: { gap: 10 },
  teaser: { marginBottom: 10 },
  none: { ...DomeText.bodySecondary, marginHorizontal: Dome.textSide },

  pastCard: { marginHorizontal: SIDE },
  pastInner: { paddingVertical: 6, paddingHorizontal: 1 },

  bottomFade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 120 },

  skel: { paddingHorizontal: SIDE, paddingTop: 30 },
  skelMk: { marginBottom: 14, marginLeft: 6, backgroundColor: BONE },
  skelCard: { marginBottom: 10, backgroundColor: BONE },
});

// The dev previews (src/dev/DevCoupleLinks) compose the screen from its parts.
export { Tabs as AllFocusTabs, Head as AllFocusHead, FocusCard as AllFocusCard, s as allFocusStyles };
