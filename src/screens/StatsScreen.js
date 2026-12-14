import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
  Modal,
  TextInput,
  ActivityIndicator,
  ScrollView,
  Alert,
  RefreshControl,
} from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import TabHeader, { useIsParentAccount } from '../components/TabHeader';
import StyleTitle from '../components/StyleTitle';
import AccountSheet from '../components/AccountSheet';
import { useDomeTabBarSpace } from '../components/dome/DomeTabBar';
import { DomeBackground, DomeCard, Glass, BackPill, GoldButton, GhostButton, SectionHead, Initials, useDomeTop } from '../components/dome';
import Svg, { Circle, Path } from 'react-native-svg';
import { ArrowUpRight } from '../components/dome/icons';
import { Dome, DomeType, DomeText } from '../theme/dome';
import MaskedView from '@react-native-masked-view/masked-view';
import PullLogo, { usePullRefresh } from '../components/PullLogo';
import { categoryFromStyle } from '../utils/danceCategory';
import { isGuestCouple } from '../utils/guestCouple';
import { saveUserPreferences, getAccountUser, clearSubjectCache, invalidateCache } from '../storage/storage';
import { isGuardian, listChildren, setActiveChild } from '../storage/guardianStorage';
import { createChildAccount } from '../services/childAccount';
import { withdrawChild, getConsentCopy, sendPhoneCode, checkPhoneCode } from '../services/minorConsent';
import ProfileDashboard from '../components/ProfileDashboard';
import ChildPhoneCard from '../components/ChildPhoneCard';
import { logOutWithChecks } from '../services/logout';
import { HEALTH_CONSENT, healthConsentState, giveHealthConsent, withdrawHealthConsent } from '../services/healthConsent';
import ProfileSkeleton from '../components/ProfileSkeleton';
import StudioPicker from '../components/StudioPicker';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Fonts } from '../theme';
import {
  getUser,
  saveUserProfile,
  getMyCoach,
  linkToCoachByCode,
  unlinkCoach,
  linkToCoachByCodeForCategory,
  unlinkCoachForCategory,
  getMyCoachForCategory,
  getStudentProfileBundle,
} from '../storage/storage';
import { supabase } from '../services/supabase/client';
import QuestionDetailSheet from '../components/QuestionDetailSheet';
import BottomSheet from '../components/BottomSheet';
import PartnerSection, { NoPartnerRow, GuestPartnerRow, LinkedPartnerRow } from '../components/couple/PartnerSection';
import { DancePartnerSheet, AddGuestSheet, partnerCodeKind, PARTNER_CODE_HINT } from '../components/couple/GuestPartnerSheets';
import InviteGuestSheet from '../components/couple/InviteGuestSheet';
import { GUEST_LIVE, getPartnerState, addGuestPartner, normalizeInviteCode } from '../services/couple/guestPartner';
import { useProfile } from '../context/ProfileContext';
import {
  getMyCouple,
  getMyPartnerCode,
  requestPartnerByCode,
  getIncomingPartnerRequest,
  getOutgoingPartnerRequest,
  acceptPartnerRequest,
  validatePartner,
  declinePartnerRequest,
  cancelPartnerRequest,
  unpair,
  requestCoupleCoachByCode,
  proposeCoupleChange,
  respondCoupleChange,
  cancelCoupleChange,
} from '../storage/coupleStorage';
import { appVersionLine } from '../utils/appVersion';

// Stats content padding, and the soft fade where it meets the header.
const CONTENT_TOP = 0;
const CONTENT_BOTTOM = 30;
const EDGE_FADE = 14;
const AVATAR_KEY = '@profile_photo';
const PROFILE_CACHE_KEY = '@cache_profile';

// Hardening: never let a hung Supabase call wedge load() forever. On the
// free-tier pooler a saturated/cold backend can leave a request pending
// indefinitely — without this, Promise.all never settles, the skeleton never
// clears, and we keep holding the connection (which worsens the saturation).
// Resolves to `fallback` after `ms` so every fetch settles no matter what.
const FETCH_TIMEOUT = 10000;
function withTimeout(promise, fallback, ms = FETCH_TIMEOUT) {
  return Promise.race([
    Promise.resolve(promise).catch(() => fallback),
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

// The Settings sheets' choices.
const STYLE_CHOICES = [
  { key: 'Latin', label: 'Latin', sub: 'Cha-cha, samba, rumba, paso doble, jive' },
  { key: 'Ballroom', label: 'Ballroom', sub: 'Waltz, tango, Viennese waltz, foxtrot, quickstep' },
  { key: 'Latin & Ballroom', label: 'Both', sub: 'Ten dance. Switch between them on any screen.' },
];
const GOAL_CHOICES = [60, 90, 120, 150, 180, 240];

// ─── Section title (Links / Settings) ─────────────────────────────────────────
function SecLabel({ text, right }) {
  return <SectionHead title={text} count={right || null} style={lk.sec} />;
}

// The designs' own line icons (19pt, 1.9 stroke) for the rows that have one.
function LineIcon({ d, children, size = 19, color = Dome.fg1, strokeWidth = 1.9 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      {d ? <Path d={d} /> : null}
      {children}
    </Svg>
  );
}
const ICONS = {
  style: <LineIcon d="M12 7.5v6M12 9.5l-4.5 2.5M12 9.5l4.5-2M12 13.5l-3.5 6.5M12 13.5l4 2.5v4"><Circle cx="12" cy="5" r="2" /></LineIcon>,
  bell: <LineIcon d="M6 9a6 6 0 1 1 12 0c0 6.5 2.5 8 2.5 8h-17S6 15.5 6 9ZM10 20.5a2.2 2.2 0 0 0 4 0" />,
  heart: <LineIcon d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z" />,
  partner: <LineIcon d="M3 19c.6-3.1 3-4.9 6-4.9s5.4 1.8 6 4.9M16 5.6a3.1 3.1 0 0 1 0 5.8M18 14.6c1.6.8 2.7 2.3 3 4.4"><Circle cx="9" cy="8.5" r="3.2" /></LineIcon>,
};
const initialsOf = (name) => (name || '').split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '·';

// The round "open" mark of the designs: an arrow on a faint disc.
function OpenMark({ chevron = false }) {
  return (
    <View style={lk.openMark} pointerEvents="none">
      {chevron
        ? <Ionicons name="chevron-forward" size={15} color={Dome.fg1} />
        : <ArrowUpRight size={12} />}
    </View>
  );
}

// One card holding a list of rows, a hairline between them. `inset` starts the
// line after a row's icon.
function Group({ children, inset = 20, style }) {
  const items = React.Children.toArray(children);
  return (
    <DomeCard tone="cool" style={[lk.group, style]} contentStyle={lk.groupIn}>
      {items.map((c, i) => (
        <React.Fragment key={c.key ?? i}>
          {i > 0 ? <View style={[lk.line, { marginLeft: inset, marginRight: inset === 20 ? 20 : 0 }]} /> : null}
          {c}
        </React.Fragment>
      ))}
    </DomeCard>
  );
}

// A person row of the Links view: avatar, name, a grey line, the open mark.
function LinkRow({ avatar, title, sub, muted, dot, linked, add, onPress, label }) {
  return (
    <TouchableOpacity
      style={lk.row}
      onPress={onPress}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={label || [title, sub].filter(Boolean).join('. ')}
    >
      {avatar}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[lk.name, muted && lk.nameMuted]} numberOfLines={2}>{title}</Text>
        {!!sub && <Text style={lk.sub} numberOfLines={2}>{sub}</Text>}
      </View>
      {dot ? <View style={lk.dot} /> : null}
      {add ? <LineIcon size={20} d="M12 5v14M5 12h14" /> : <OpenMark chevron={!linked} />}
    </TouchableOpacity>
  );
}

// The empty / pending avatar: a dark disc with a glyph.
function GlyphAvatar({ icon, node, text }) {
  return (
    <View style={lk.glyph}>
      {node || (icon ? <Ionicons name={icon} size={19} color={Dome.fg1} /> : <Text style={lk.glyphTxt}>{text}</Text>)}
    </View>
  );
}

// ─── Coach row inside the Links view (tappable → coach-link modal) ────────────
function CoachListRow({ category, coach, onPress }) {
  const isPending = !!coach?.pending;
  const muted = !coach || isPending;
  const name = isPending ? 'Waiting to accept…' : (coach?.name || 'Add teacher');
  return (
    <LinkRow
      avatar={muted ? <GlyphAvatar icon={isPending ? 'time-outline' : 'add'} /> : <GlyphAvatar text={initialsOf(coach?.name)} />}
      title={name}
      sub={`${category || 'Coach'} · Coach`}
      muted={muted}
      linked={!muted}
      add={!coach}
      onPress={onPress}
    />
  );
}

// ─── Old CoachSlot (for the edit-modal flow / single-style users) ────────────
function CoachSlot({ label, coach, code, onCodeChange, linking, linkError, onAdd, onUnlink }) {
  return (
    <View>
      {!!label && <Text style={coachStyles.slotLabel}>{label}</Text>}
      {coach ? (
        <View style={coachStyles.linkedRow}>
          <Initials name={coach.name} size={44} />
          <View style={coachStyles.coachInfo}>
            <Text style={coachStyles.coachName}>{coach.name}</Text>
            {coach.pending
              ? <Text style={coachStyles.coachStudio}>Waiting for {coach.name?.split(' ')[0] || 'coach'} to accept…</Text>
              : (!!coach.studio?.name && <Text style={coachStyles.coachStudio}>{coach.studio.name}</Text>)
            }
          </View>
          <TouchableOpacity
            onPress={onUnlink}
            activeOpacity={0.6}
            style={coachStyles.unlinkBtn}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${coach.name || 'coach'}`}
          >
            <Glass radius={18} shadow={false} style={coachStyles.unlinkIn}>
              <Ionicons name="close" size={18} color={Dome.fg1} />
            </Glass>
          </TouchableOpacity>
        </View>
      ) : (
        <View>
          <View style={coachStyles.inputRow}>
            <TextInput
              style={coachStyles.codeInput}
              value={code}
              onChangeText={onCodeChange}
              placeholder="Invite code"
              placeholderTextColor={Dome.muted}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={8} keyboardAppearance="dark" />
            <CodeGo disabled={!code?.trim() || linking} busy={linking} onPress={onAdd} />
          </View>
          {!!linkError && <Text style={coachStyles.linkError}>{linkError}</Text>}
        </View>
      )}
    </View>
  );
}

// The gold round "go" button beside a code field.
function CodeGo({ disabled, busy, onPress }) {
  return (
    <TouchableOpacity
      style={[coachStyles.addBtn, disabled && coachStyles.addBtnDisabled]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel="Send code"
    >
      {busy
        ? <ActivityIndicator color={Dome.onGold} size="small" />
        : <Ionicons name="arrow-forward" size={18} color={Dome.onGold} />
      }
    </TouchableOpacity>
  );
}

// ─── Partner row inside the Links view (tappable → partner modal) ─────────────
// While a request is in flight, the row reads as clearly *pending* (clock, not a
// "+"), with a label that names the exact stage — so a dancer can't mistake it
// for an "Add partner" affordance and kick off a second link. `actionNeeded`
// (someone asked you / your request was accepted and awaits your confirm) gets
// an accent dot since it's your move.
function PartnerListRow({ couple, incoming, outgoing, onPress }) {
  const paired = !!couple;
  const partnerName = couple?.partner?.name;
  const pending = !paired && (!!incoming || !!outgoing);
  // Your move = someone asked you (incoming pending) or your request was
  // accepted and awaits your confirm (outgoing awaiting_validation). Passive =
  // you already acted and are waiting on the other dancer.
  const actionNeeded = !paired && (incoming?.status === 'pending' || outgoing?.status === 'awaiting_validation');

  let name;
  if (paired) name = partnerName || 'Partner';
  else if (incoming?.status === 'awaiting_validation') name = `Waiting for ${(incoming.requesterName || 'partner').split(' ')[0]} to confirm…`;
  else if (incoming) name = `${(incoming.requesterName || 'Someone').split(' ')[0]} wants to pair`;
  else if (outgoing?.status === 'awaiting_validation') name = 'Confirm to pair';
  else if (outgoing) name = `Waiting for ${(outgoing.targetName || 'partner').split(' ')[0]}…`;
  else name = 'No partner yet';

  const sub = paired
    ? 'Partner'
    : pending
      ? (actionNeeded ? 'Partner · your turn' : 'Partner · pending')
      : 'Link a partner to train as a couple';

  return (
    <LinkRow
      avatar={paired
        ? <GlyphAvatar text={initialsOf(partnerName || 'P')} />
        : pending ? <GlyphAvatar icon="time-outline" /> : <GlyphAvatar node={ICONS.partner} />}
      title={name}
      sub={sub}
      muted={!paired && !pending}
      dot={actionNeeded}
      linked={paired}
      add={!paired && !pending}
      onPress={onPress}
    />
  );
}

// ─── Couple-coach row (Links ▸ Partnership) — one per style the couple dances.
// `coach` is { id, name } | null. RLS may hide the coach's name from a dancer,
// so a linked-but-nameless coach reads as "Linked"; tap opens the partner modal
// to designate / manage.
function CoupleCoachStatusRow({ category, coach, onPress }) {
  const linked = !!coach;
  const name = coach?.name || null;
  const display = linked ? (name || 'Linked') : 'Add couple coach';
  return (
    <LinkRow
      avatar={linked
        ? (name ? <GlyphAvatar text={initialsOf(name)} /> : <GlyphAvatar icon="checkmark" />)
        : <GlyphAvatar icon="add" />}
      title={display}
      sub={`${category} · Couple coach`}
      muted={!linked}
      linked={linked}
      onPress={onPress}
    />
  );
}

// ─── Couple-coach sheet body — designate / replace the couple coach for one
// style. Its own focused modal (not the partner/pairing sheet). Holds its own
// code-input state so the parent modal stays dumb.
function CoupleCoachSheet({ category, couple, onDesignate, onClose }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const label = category === 'latin' ? 'Latin' : 'Ballroom';
  const isLinked = category === 'latin' ? !!couple?.latinCoupleCoachId : !!couple?.ballroomCoupleCoachId;
  const linkedName = category === 'latin' ? couple?.latinCoupleCoach?.name : couple?.ballroomCoupleCoach?.name;

  async function submit() {
    if (!code.trim() || busy) return;
    setBusy(true);
    setErr('');
    try {
      await onDesignate(category, code);
      setCode('');
      onClose();
    } catch (e) {
      setErr(e.message || 'Could not send request.');
    }
    setBusy(false);
  }

  return (
    <>
      <Text style={em.title}>{label} couple coach</Text>
      {isLinked && (
        <View style={ccm.linkedRow}>
          <Ionicons name="checkmark-circle" size={18} color={Dome.success} />
          <Text style={ccm.linkedTxt} numberOfLines={1}>
            {linkedName ? `Linked · ${linkedName}` : 'Linked'}
          </Text>
        </View>
      )}
      <Text style={em.fieldLabel}>{isLinked ? 'Replace with another coach' : 'Coach invite code'}</Text>
      <View style={pm.inputRow}>
        <TextInput
          style={pm.input}
          value={code}
          onChangeText={(t) => setCode(t.toUpperCase())}
          placeholder="Coach code"
          placeholderTextColor={Dome.muted}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={8} keyboardAppearance="dark" />
        <TouchableOpacity
          style={[pm.addBtn, (!code.trim() || busy) && { opacity: 0.5 }]}
          disabled={!code.trim() || busy}
          onPress={submit}
          activeOpacity={0.85}
        >
          {busy ? <ActivityIndicator color={Dome.onGold} size="small" /> : <Ionicons name="arrow-forward" size={18} color={Dome.onGold} />}
        </TouchableOpacity>
      </View>
      {!!err && <Text style={pm.err}>{err}</Text>}
      <Text style={ccm.note}>Your partner's couple coach is shared — they'll see this change too.</Text>
    </>
  );
}

// ─── Couple change sheet — propose new dance types or leader. The change is
// staged and must be approved by the partner (announced here before sending).
function CoupleEditSheet({ mode, couple, myUserId, myName, partnerName, onPropose, onClose }) {
  const [doesLatin, setDoesLatin] = useState(!!couple?.doesLatin);
  const [doesBallroom, setDoesBallroom] = useState(!!couple?.doesBallroom);
  const [leaderId, setLeaderId] = useState(couple?.leaderUserId || myUserId);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const partnerId = couple?.partner?.id;
  const valid = mode === 'types' ? (doesLatin || doesBallroom) : !!leaderId;
  // Only a real change is worth sending — keep the button + approval notice
  // hidden until something actually differs from the current setup.
  const dirty = mode === 'types'
    ? (doesLatin !== !!couple?.doesLatin || doesBallroom !== !!couple?.doesBallroom)
    : (leaderId !== (couple?.leaderUserId || myUserId));
  const canSend = valid && dirty;

  async function submit() {
    if (!canSend || busy) return;
    setBusy(true);
    setErr('');
    try {
      await onPropose({
        doesLatin: mode === 'types' ? doesLatin : !!couple?.doesLatin,
        doesBallroom: mode === 'types' ? doesBallroom : !!couple?.doesBallroom,
        leaderId: mode === 'roles' ? leaderId : (couple?.leaderUserId || myUserId),
      });
      onClose();
    } catch (e) {
      setErr(e.message || 'Could not send for approval.');
    }
    setBusy(false);
  }

  const Chip = ({ active, label, onPress: op }) => (
    <TouchableOpacity onPress={op} activeOpacity={0.8} style={[pm.chip, active && pm.chipOn]}>
      <Text style={[pm.chipTxt, active && pm.chipTxtOn]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <>
      <Text style={em.title}>{mode === 'types' ? 'Dance types' : 'Who leads?'}</Text>
      {mode === 'types' ? (
        <View style={pm.chipRow}>
          <Chip active={doesLatin} label="Latin" onPress={() => setDoesLatin((v) => !v)} />
          <Chip active={doesBallroom} label="Ballroom" onPress={() => setDoesBallroom((v) => !v)} />
        </View>
      ) : (
        <View style={pm.chipRow}>
          <Chip active={leaderId === myUserId} label={myName} onPress={() => setLeaderId(myUserId)} />
          <Chip active={leaderId === partnerId} label={partnerName} onPress={() => setLeaderId(partnerId)} />
        </View>
      )}
      {canSend && (
        <View style={cc.notice}>
          <Ionicons name="information-circle-outline" size={16} color={Dome.gold} />
          <Text style={cc.noticeTxt}>{partnerName} must approve this before it takes effect.</Text>
        </View>
      )}
      {!!err && <Text style={pm.err}>{err}</Text>}
      <TouchableOpacity
        style={[pm.primaryBtn, { marginTop: canSend ? 0 : 14 }, (!canSend || busy) && { opacity: 0.5 }]}
        disabled={!canSend || busy}
        onPress={submit}
        activeOpacity={0.85}
      >
        {busy ? <ActivityIndicator color={Dome.onGold} size="small" /> : <Text style={pm.primaryTxt}>Send for approval</Text>}
      </TouchableOpacity>
    </>
  );
}

// ─── Couple change review sheet — the partner approves / declines a staged change.
function CoupleReviewSheet({ couple, partnerName, onRespond, onClose }) {
  const [busy, setBusy] = useState(false);
  const ch = couple?.pendingChange || {};
  const stylesLabel = [ch.does_latin && 'Latin', ch.does_ballroom && 'Ballroom'].filter(Boolean).join(' & ') || '—';
  const leaderIsPartner = ch.leader_user_id === couple?.partner?.id;
  const leaderLabel = leaderIsPartner ? `${partnerName} leads` : 'You lead';

  async function respond(accept) {
    if (busy) return;
    setBusy(true);
    try {
      await onRespond(accept);
      onClose();
    } catch (e) {
      Alert.alert('Error', e.message || 'Could not respond.');
    }
    setBusy(false);
  }

  return (
    <>
      <Text style={em.title}>{partnerName}'s proposed change</Text>
      <View style={cc.reviewCard}>
        <View style={cc.reviewLine}>
          <Text style={cc.reviewKey}>Dance types</Text>
          <Text style={cc.reviewVal}>{stylesLabel}</Text>
        </View>
        <View style={[cc.reviewLine, cc.reviewLineBorder]}>
          <Text style={cc.reviewKey}>Leader</Text>
          <Text style={cc.reviewVal}>{leaderLabel}</Text>
        </View>
      </View>
      <TouchableOpacity style={[pm.primaryBtn, busy && { opacity: 0.6 }]} disabled={busy} onPress={() => respond(true)} activeOpacity={0.85}>
        {busy ? <ActivityIndicator color={Dome.onGold} size="small" /> : <Text style={pm.primaryTxt}>Approve</Text>}
      </TouchableOpacity>
      <TouchableOpacity style={pm.linkBtn} disabled={busy} onPress={() => respond(false)} activeOpacity={0.7}>
        <Text style={pm.linkTxt}>Decline</Text>
      </TouchableOpacity>
    </>
  );
}

// A sibling only needs a name and a style to exist: the rest — level, studio,
// coach, focus points — arrives from their first recorded lesson, the same way
// it does for any student.
function AddChildModal({ visible, onClose, onCreated }) {
  // details → phone (number, then code) → permission. Same three steps a parent
  // goes through at sign-up: a child added here gets the same proof.
  const [step, setStep] = useState('details');
  const [name, setName] = useState('');
  const [style, setStyle] = useState('Latin');
  const [phone, setPhone] = useState('');
  const [smsId, setSmsId] = useState('');
  const [smsMasked, setSmsMasked] = useState('');
  const [code, setCode] = useState('');
  const [phoneToken, setPhoneToken] = useState('');
  const [copy, setCopy] = useState(null);
  const [checks, setChecks] = useState([false, false, false]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!visible) return;
    setStep('details'); setName(''); setStyle('Latin'); setPhone(''); setSmsId(''); setSmsMasked('');
    setCode(''); setPhoneToken(''); setCopy(null); setChecks([false, false, false]); setErr('');
  }, [visible]);

  const run = async (fn) => {
    setSaving(true); setErr('');
    try { await fn(); } catch (e) { setErr(e.message); } finally { setSaving(false); }
  };
  const phoneOk = /^\+[0-9]{8,15}$/.test(phone.replace(/[\s().-]/g, ''));

  const sendCode = () => run(async () => {
    const r = await sendPhoneCode(phone.trim());
    setSmsId(r.verificationId); setSmsMasked(r.maskedPhone); setCode('');
  });
  const verifyCode = () => run(async () => {
    const r = await checkPhoneCode(smsId, code);
    setPhoneToken(r.phoneToken);
    // the wording names the child, so it is fetched once the name is known
    setCopy(await getConsentCopy(name.trim(), null));
    setChecks([false, false, false]);
    setStep('consent');
  });
  const save = () => run(async () => {
    const res = await createChildAccount({
      childName: name.trim(), danceStyle: style, phoneToken,
      consent: { checks, termsVersion: copy?.termsVersion },
    });
    if (res.error) throw new Error(res.error);
    onCreated();
  });

  function back() {
    setErr('');
    if (step === 'consent') return setStep('phone');
    if (step === 'phone' && smsId && !phoneToken) { setSmsId(''); return setCode(''); }
    if (step === 'phone') return setStep('details');
    return onClose();
  }

  const allTicked = checks.every(Boolean);
  const cta = (label, onPress, enabled) => (
    <TouchableOpacity style={[ac.save, (!enabled || saving) && ac.saveOff]} onPress={onPress}
      disabled={!enabled || saving} activeOpacity={0.88}>
      <Text style={ac.saveT}>{saving ? 'One moment…' : label}</Text>
    </TouchableOpacity>
  );

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={ac.backdrop}>
        <View style={ac.sheet}>
          {step === 'details' && (
            <>
              <Text style={ac.title}>Add a child</Text>
              <Text style={ac.sub}>They get their own training, focus points and coach.</Text>
              <Text style={ac.label}>NAME</Text>
              <View style={ac.field}>
                <TextInput style={ac.input} value={name} onChangeText={setName} placeholder="Noah"
                  placeholderTextColor={Dome.muted} autoCapitalize="words" autoFocus keyboardAppearance="dark" />
              </View>
              <Text style={ac.label}>DANCE STYLE</Text>
              <View style={ac.styles}>
                {['Latin', 'Ballroom', 'Latin & Ballroom'].map((v) => (
                  <TouchableOpacity key={v} style={[ac.chip, style === v && ac.chipOn]} onPress={() => setStyle(v)}
                    activeOpacity={0.85} accessibilityRole="radio" accessibilityState={{ selected: style === v }}>
                    <Text style={[ac.chipT, style === v && ac.chipTOn]}>{v === 'Latin & Ballroom' ? 'Both' : v}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {cta('Continue', () => setStep('phone'), !!name.trim())}
            </>
          )}

          {step === 'phone' && !smsId && (
            <>
              <Text style={ac.title}>Your mobile number</Text>
              <Text style={ac.sub}>We’ll text you a code. The permission comes from you, so the number has to be yours.</Text>
              <Text style={ac.label}>MOBILE NUMBER</Text>
              <View style={ac.field}>
                <TextInput style={ac.input} value={phone} onChangeText={setPhone} placeholder="+44 7700 900123"
                  placeholderTextColor={Dome.muted} keyboardType="phone-pad" autoFocus keyboardAppearance="dark" />
              </View>
              {!!err && <Text style={ac.err}>{err}</Text>}
              {cta('Text me a code', sendCode, phoneOk)}
            </>
          )}

          {step === 'phone' && !!smsId && (
            <>
              <Text style={ac.title}>Enter the code</Text>
              <Text style={ac.sub}>Sent to {smsMasked}.</Text>
              <Text style={ac.label}>6-DIGIT CODE</Text>
              <View style={ac.field}>
                <TextInput style={ac.input} value={code} onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456" placeholderTextColor={Dome.muted} keyboardType="number-pad"
                  textContentType="oneTimeCode" autoFocus keyboardAppearance="dark" />
              </View>
              {!!err && <Text style={ac.err}>{err}</Text>}
              {cta('Verify', verifyCode, /^[0-9]{6}$/.test(code))}
              <TouchableOpacity onPress={sendCode} style={ac.cancel} activeOpacity={0.7} disabled={saving}>
                <Text style={ac.linkT}>Send a new code</Text>
              </TouchableOpacity>
            </>
          )}

          {step === 'consent' && copy && (
            <ScrollView style={ac.scroll} showsVerticalScrollIndicator={false}>
              <Text style={ac.title}>What happens</Text>
              {copy.copy.what.map((line) => (
                <View key={line} style={ac.bullet}><View style={ac.dot} /><Text style={ac.bulletT}>{line}</Text></View>
              ))}
              <Text style={[ac.label, ac.labelGap]}>YOUR PERMISSION</Text>
              {copy.copy.checks.map((line, i) => (
                <TouchableOpacity key={line} style={[ac.check, checks[i] && ac.checkOn]}
                  onPress={() => setChecks(checks.map((c, k) => (k === i ? !c : c)))}
                  activeOpacity={0.85} accessibilityRole="checkbox" accessibilityState={{ checked: checks[i] }}>
                  <View style={[ac.box, checks[i] && ac.boxOn]}>
                    {checks[i] ? <Ionicons name="checkmark" size={14} color={Dome.onGold} /> : null}
                  </View>
                  <Text style={ac.checkT}>{line}</Text>
                </TouchableOpacity>
              ))}
              {!!err && <Text style={ac.err}>{err}</Text>}
              {cta('Give permission and add', save, allTicked)}
            </ScrollView>
          )}

          <TouchableOpacity onPress={back} style={ac.cancel} activeOpacity={0.7}>
            <Text style={ac.cancelT}>{step === 'details' ? 'Cancel' : 'Back'}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

// A Settings row of the Dome design: icon disc, label, value, open mark.
function SettingRow({ icon, label, value, onPress, danger, accessibilityRole = 'button', accessibilityState, disabled, right }) {
  return (
    <TouchableOpacity
      style={set.row}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.7}
      accessibilityRole={accessibilityRole}
      accessibilityState={accessibilityState}
      accessibilityLabel={value ? `${label}: ${value}` : label}
    >
      {icon ? (
        <View style={set.icon}>
          {ICONS[icon] || <Ionicons name={icon} size={19} color={danger ? Dome.danger : Dome.fg1} />}
        </View>
      ) : null}
      <Text style={[set.label, danger && set.labelDanger]} numberOfLines={2}>{label}</Text>
      <View style={set.right}>
        {!!value && <Text style={set.value} numberOfLines={1}>{value}</Text>}
        {right || <OpenMark />}
      </View>
    </TouchableOpacity>
  );
}

// ─── Partner pairing modal — the full double-opt-in handshake ─────────────────
// States: enter code → outgoing pending → outgoing awaiting-validation (A
// confirms) ; incoming pending (B configures style+leader) ; paired (unpair).
function PartnerModal({
  visible, onClose, couple, incoming, outgoing, myUserId, myName,
  code, onCodeChange, linking, error, myCode,
  onRequest, onAccept, onValidate, onDecline, onCancel, onUnpair,
}) {
  const [doesLatin, setDoesLatin] = useState(true);
  const [doesBallroom, setDoesBallroom] = useState(false);
  const [leaderId, setLeaderId] = useState(null);

  const Chip = ({ active, label, onPress: op }) => (
    <TouchableOpacity onPress={op} activeOpacity={0.8} style={[pm.chip, active && pm.chipOn]}>
      <Text style={[pm.chipTxt, active && pm.chipTxtOn]}>{label}</Text>
    </TouchableOpacity>
  );

  let body;
  if (couple) {
    const pFirst = (couple.partner?.name || 'Partner').split(' ')[0];
    const styles = [couple.doesLatin && 'Latin', couple.doesBallroom && 'Ballroom'].filter(Boolean).join(' · ') || '—';
    body = (
      <View>
        <View style={pm.partnerRow}>
          <View style={pm.pAvatar}><Text style={pm.pAvatarTxt}>{(couple.partner?.name || 'P').slice(0, 2).toUpperCase()}</Text></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={pm.pName} numberOfLines={1}>{couple.partner?.name || 'Partner'}</Text>
            <Text style={pm.pMeta} numberOfLines={1}>{styles}  ·  {couple.iAmLeader ? 'You lead' : `${pFirst} leads`}</Text>
          </View>
        </View>
        <TouchableOpacity style={pm.dangerBtn} onPress={onUnpair} activeOpacity={0.85}>
          <Text style={pm.dangerTxt}>Unpair</Text>
        </TouchableOpacity>
        <Text style={pm.note}>Unpairing erases all couple progress for both of you.</Text>
      </View>
    );
  } else if (incoming && incoming.status === 'awaiting_validation') {
    // B already accepted + configured; now waiting on the requester (A) to
    // confirm. Without this branch B would see nothing once they've accepted.
    const pFirst = (incoming.requesterName || 'Partner').split(' ')[0];
    const styles = [incoming.proposedDoesLatin && 'Latin', incoming.proposedDoesBallroom && 'Ballroom'].filter(Boolean).join(' · ') || '—';
    const leads = incoming.proposedLeaderId === myUserId ? (myName || 'You') : pFirst;
    body = (
      <View>
        <Text style={pm.lead}>You accepted — waiting for <Text style={pm.bold}>{incoming.requesterName}</Text> to confirm.</Text>
        <Text style={pm.pMeta}>{styles}  ·  {leads} leads</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 16 }}>
          <ActivityIndicator size="small" color={Dome.fg2} />
          <Text style={[pm.pMeta, { marginLeft: 8 }]}>Waiting for {pFirst}’s confirmation…</Text>
        </View>
        <TouchableOpacity style={pm.linkBtn} onPress={onDecline} activeOpacity={0.7}><Text style={pm.linkTxt}>Cancel</Text></TouchableOpacity>
      </View>
    );
  } else if (incoming) {
    const pFirst = (incoming.requesterName || 'Partner').split(' ')[0];
    body = (
      <View>
        <Text style={pm.lead}><Text style={pm.bold}>{incoming.requesterName}</Text> wants to be your dance partner.</Text>
        <Text style={pm.fieldLabel}>Styles you dance together</Text>
        <View style={pm.chipRow}>
          <Chip active={doesLatin} label="Latin" onPress={() => setDoesLatin(v => !v)} />
          <Chip active={doesBallroom} label="Ballroom" onPress={() => setDoesBallroom(v => !v)} />
        </View>
        <Text style={pm.fieldLabel}>Who leads?</Text>
        <View style={pm.chipRow}>
          <Chip active={leaderId === myUserId} label={myName || 'You'} onPress={() => setLeaderId(myUserId)} />
          <Chip active={leaderId === incoming.requesterId} label={pFirst} onPress={() => setLeaderId(incoming.requesterId)} />
        </View>
        {!!error && <Text style={pm.err}>{error}</Text>}
        <TouchableOpacity
          style={[pm.primaryBtn, (linking || (!doesLatin && !doesBallroom) || !leaderId) && { opacity: 0.5 }]}
          disabled={linking || (!doesLatin && !doesBallroom) || !leaderId}
          onPress={() => onAccept({ doesLatin, doesBallroom, leaderId })} activeOpacity={0.85}>
          {linking ? <ActivityIndicator color={Dome.onGold} size="small" /> : <Text style={pm.primaryTxt}>Accept</Text>}
        </TouchableOpacity>
        <TouchableOpacity style={pm.linkBtn} onPress={onDecline} activeOpacity={0.7}><Text style={pm.linkTxt}>Decline</Text></TouchableOpacity>
      </View>
    );
  } else if (outgoing && outgoing.status === 'awaiting_validation') {
    // Final stage A sees: partner accepted + configured → A reviews and pairs.
    const pFirst = (outgoing.targetName || 'Partner').split(' ')[0];
    const iLead = outgoing.proposedLeaderId === myUserId;
    const styleList = [outgoing.proposedDoesLatin && 'Latin', outgoing.proposedDoesBallroom && 'Ballroom'].filter(Boolean);
    const pInitials = (outgoing.targetName || 'P').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
    body = (
      <View>
        <View style={pm.confirmHero}>
          <View style={pm.confirmAvatar}>
            {outgoing.targetAvatar
              ? <Image source={{ uri: outgoing.targetAvatar }} style={pm.confirmAvatarImg} />
              : <Text style={pm.pAvatarTxt}>{pInitials}</Text>}
          </View>
          <Text style={pm.confirmName} numberOfLines={1}>{outgoing.targetName}</Text>
          <Text style={pm.confirmSub}>accepted — review &amp; pair up</Text>
        </View>

        <View style={pm.summaryCard}>
          <View style={pm.summaryRow}>
            <Text style={pm.summaryLabel}>Styles</Text>
            <View style={pm.pillWrap}>
              {styleList.length ? styleList.map((s) => (
                <View key={s} style={pm.roPill}><Text style={pm.roPillTxt}>{s}</Text></View>
              )) : <Text style={pm.summaryVal}>—</Text>}
            </View>
          </View>
          <View style={pm.summaryDiv} />
          <View style={pm.summaryRow}>
            <Text style={pm.summaryLabel}>Lead</Text>
            <View style={pm.leadBadge}>
              <Ionicons name="star" size={11} color={Dome.gold} />
              <Text style={pm.leadTxt}>{iLead ? 'You lead' : `${pFirst} leads`}</Text>
            </View>
          </View>
        </View>

        {!!error && <Text style={pm.err}>{error}</Text>}
        <TouchableOpacity style={[pm.primaryBtn, linking && { opacity: 0.6 }]} disabled={linking} onPress={onValidate} activeOpacity={0.85}>
          {linking ? <ActivityIndicator color={Dome.onGold} size="small" /> : <Text style={pm.primaryTxt}>Confirm &amp; pair</Text>}
        </TouchableOpacity>
        <TouchableOpacity style={pm.linkBtn} onPress={onCancel} activeOpacity={0.7}><Text style={pm.linkTxt}>Not now</Text></TouchableOpacity>
      </View>
    );
  } else if (outgoing) {
    body = (
      <View>
        <Text style={pm.lead}>Waiting for <Text style={pm.bold}>{outgoing.targetName}</Text> to accept…</Text>
        <TouchableOpacity style={pm.linkBtn} onPress={onCancel} activeOpacity={0.7}><Text style={pm.linkTxt}>Cancel request</Text></TouchableOpacity>
      </View>
    );
  } else {
    body = (
      <View>
        <View style={pm.myCodeRow}>
          <Text style={pm.myCodeLabel}>YOUR CODE</Text>
          <Text style={pm.myCodeVal}>{myCode || '—'}</Text>
        </View>
        <Text style={pm.lead}>Enter your partner's invite code to pair up.</Text>
        <View style={pm.inputRow}>
          <TextInput style={pm.input} value={code} onChangeText={onCodeChange} placeholder="Invite code"
            placeholderTextColor={Dome.muted} autoCapitalize="characters" autoCorrect={false} maxLength={40} keyboardAppearance="dark" />
          <TouchableOpacity style={[pm.addBtn, (!code?.trim() || linking) && { opacity: 0.5 }]} disabled={!code?.trim() || linking}
            onPress={onRequest} activeOpacity={0.85}>
            {linking ? <ActivityIndicator color={Dome.onGold} size="small" /> : <Ionicons name="arrow-forward" size={18} color={Dome.onGold} />}
          </TouchableOpacity>
        </View>
        {!!error && <Text style={pm.err}>{error}</Text>}
      </View>
    );
  }

  return (
    <BottomSheet visible={visible} onClose={onClose} sheetStyle={em.sheet} avoidKeyboard dome>
      <View style={em.handle} />
      <Text style={em.title}>Dance partner</Text>
      {body}
      <TouchableOpacity style={[em.cancelBtn, { marginTop: 16 }]} onPress={onClose} activeOpacity={0.7}>
        <Text style={em.cancelBtnText}>Close</Text>
      </TouchableOpacity>
    </BottomSheet>
  );
}

export default function StatsScreen({ navigation, route }) {
  const domeTop = useDomeTop();
  const { setAvatarUri, setInitials, avatarUri, initials: profileInitials } = useProfile();
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const [isLoading, setIsLoading] = useState(true);
  const hasLoadedRef = useRef(false);
  const [user, setUser] = useState(null);
  const [activeTab, setActiveTab] = useState('stats'); // 'links' | 'stats' | 'settings' — default to Statistics on first mount
  // Which style the dashboard is showing. Seeded from the profile, then the
  // scope control drives it — it does NOT write back to the profile.
  const [dashCategory, setDashCategory] = useState(null);
  const lastTrainCatRef = useRef(null);
  // Solo | Couple scope of the Stats dashboard — lifted here so the header can
  // name the dancer, or the pair.
  const [dashMode, setDashMode] = useState('solo');
  // Pull to refresh: bumping the key makes the Stats dashboard refetch too.
  const [refreshing, setRefreshing] = useState(false);
  const [dashRefreshKey, setDashRefreshKey] = useState(0);
  const pull = usePullRefresh({
    refreshing,
    onRefresh: () => handleRefresh(),
    scrollToTop: () => contentScrollRef.current?.scrollTo({ y: 0, animated: true }),
  });
  const isParent = useIsParentAccount();
  const tabBarSpace = useDomeTabBarSpace();
  // Settings holds nothing a refresh would change: no pull there.
  const canPull = activeTab !== 'settings';
  const contentScrollRef = useRef(null);
  // A guardian account follows one child at a time; the rest of the app never
  // sees this, since getUserId() already resolves to whichever one is active.
  const [children, setChildren] = useState([]);
  // For a guardian, `user` is the child being followed — so "your account"
  // needs the signed-in row separately, or the parent would be shown their
  // child's name and the generated managed address.
  const [account, setAccount] = useState(null);
  const [addChild, setAddChild] = useState(false);
  const [withdrawing, setWithdrawing] = useState(null);
  // A partner-linking notification deep-links here with { tab: 'links' }; honor
  // it, then clear the param so a later manual subtab switch isn't overridden.
  useEffect(() => {
    const t = route?.params?.tab;
    if (t) {
      setActiveTab(t);
      navigation.setParams({ tab: undefined });
    }
  }, [route?.params?.tab]);
  // Train's first steps land on the sheet itself: { open: 'studio' | 'coach' }.
  // Held until the profile is in — which coach slot to open depends on it.
  useEffect(() => {
    const open = route?.params?.open;
    if (!open || isLoading) return undefined;
    const cat = route?.params?.category;
    navigation.setParams({ open: undefined, category: undefined });
    const t = setTimeout(() => {
      if (open === 'studio') openStudioModal();
      if (open === 'goal') openGoalModal();
      if (open === 'coach') {
        setCoachModal({ category: user?.dance_style === 'Latin & Ballroom' ? (cat === 'ballroom' ? 'ballroom' : 'latin') : null });
      }
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route?.params?.open, isLoading]);
  // Links and Settings are detours: leaving for another tab brings the tab
  // back to Stats. A screen pushed on top (a class, notifications) keeps the
  // view, so coming back from it lands where you were.
  useEffect(() => {
    const unsub = navigation.addListener('blur', () => {
      const st = navigation.getState?.();
      const current = st?.routes?.[st.index]?.name;
      if (current && current !== route?.name) setActiveTab('stats');
    });
    return unsub;
  }, [navigation, route?.name]);
  // Latest class awaiting admin validation — its focus points are RLS-hidden
  // until approved, so the readiness card must say so instead of implying the
  // student never logged a class.
  const [viewingQuestion, setViewingQuestion] = useState(null);
  const [profileModal, setProfileModal] = useState(null); // 'account' | 'style' | 'studio' | null
  const [accountOpen, setAccountOpen] = useState(false);
  const [editStudio, setEditStudio] = useState(null);
  const [editStyle, setEditStyle] = useState('');
  const [saving, setSaving] = useState(false);
  // The avatar lives in the profile context; this screen only pushes to it.
  const setPhotoUri = (uri) => setAvatarUri(uri);
  const [myCoach, setMyCoach] = useState(null);
  const [coachCode, setCoachCode] = useState('');
  const [coachLinking, setCoachLinking] = useState(false);
  const [coachLinkError, setCoachLinkError] = useState('');
  const [latinCoach, setLatinCoach] = useState(null);
  const [ballroomCoach, setBallroomCoach] = useState(null);
  const [latinCode, setLatinCode] = useState('');
  const [ballroomCode, setBallroomCode] = useState('');
  const [latinLinking, setLatinLinking] = useState(false);
  const [ballroomLinking, setBallroomLinking] = useState(false);
  const [latinLinkError, setLatinLinkError] = useState('');
  const [ballroomLinkError, setBallroomLinkError] = useState('');
  const [coachModal, setCoachModal] = useState(null); // { category: 'latin' | 'ballroom' | null }
  const [coupleCoachModal, setCoupleCoachModal] = useState(null); // { category: 'latin' | 'ballroom' }
  const [coupleEditModal, setCoupleEditModal] = useState(null); // 'types' | 'roles' | null
  const [coupleReviewVisible, setCoupleReviewVisible] = useState(false);
  // ── Couple / partner pairing ──
  const [couple, setCouple] = useState(null);
  const [partnerIncoming, setPartnerIncoming] = useState(null);
  const [partnerOutgoing, setPartnerOutgoing] = useState(null);
  const [partnerModalVisible, setPartnerModalVisible] = useState(false);
  const [editGoal, setEditGoal] = useState(60);
  const [partnerCode, setPartnerCode] = useState('');
  const [partnerLinking, setPartnerLinking] = useState(false);
  const [partnerError, setPartnerError] = useState('');
  const [myPartnerCode, setMyPartnerCode] = useState('');
  // A partner without the app, added as a guest (services/couple/guestPartner;
  // stays { kind: 'none' } until GUEST_LIVE).
  const [guestPartner, setGuestPartner] = useState(null); // { firstName, role, inviteCode, coupleId } | null
  const [guestAddOpen, setGuestAddOpen] = useState(false);
  const [guestBusy, setGuestBusy] = useState(false);
  const [guestError, setGuestError] = useState('');
  const [guestInviteOpen, setGuestInviteOpen] = useState(false);
  const [guestInviteGuest, setGuestInviteGuest] = useState(null); // the guest row's { firstName, inviteCode }

  async function loadGuestPartner() {
    try {
      const p = await getPartnerState();
      setGuestPartner(p?.kind === 'guest' ? p : null);
    } catch { /* keep what we show */ }
  }
  const coupleLooksGuest = isGuestCouple(couple);
  useEffect(() => { if (activeTab === 'links' || coupleLooksGuest) loadGuestPartner(); }, [activeTab, coupleLooksGuest]);

  async function handleAddGuest(firstName, role) {
    if (isParent) return; // the sheet is never offered to a parent's account
    setGuestBusy(true);
    setGuestError('');
    try {
      await addGuestPartner(firstName, role);
      await loadGuestPartner();
      setGuestAddOpen(false);
    } catch (e) {
      setGuestError(e?.message || 'Could not add your partner.');
    }
    setGuestBusy(false);
  }

  async function handleRefresh() {
    setRefreshing(true);
    invalidateCache();
    setDashRefreshKey((k) => k + 1);
    try { await load(); } catch {}
    setRefreshing(false);
  }

  async function load() {
    // ONE bundled RPC (get_student_profile) replaces ~15 parallel queries that
    // the free-tier pooler was serializing (measured 2→10s staircase). session
    // + avatar stay local. couple / partner requests keep the `undefined` =
    // "bundle failed, keep what we have" sentinel so a transient failure never
    // blanks the partnership.
    // Mirror Train's last-selected Latin/Ballroom style so readiness matches the
    // toggle (a 2-style dancer's Profile otherwise anchored on the most-recent
    // private of any style). null = single-style / unset.
    const trainCat = await AsyncStorage.getItem('train_category_filter').catch(() => null);
    const [bundle, { data: { session } }, savedPhoto] = await Promise.all([
      withTimeout(getStudentProfileBundle(null, trainCat), null),
      supabase.auth.getSession(),                          // local — no network hang
      AsyncStorage.getItem(AVATAR_KEY).catch(() => null),  // local
    ]);
    const ok = !!bundle;
    const b = bundle || {};
    const userData = b.user ?? null;
    const coachData = b.coachDefault ?? null;
    const latinCoachData = b.coachLatin ?? null;
    const ballroomCoachData = b.coachBallroom ?? null;
    const coupleData = ok ? (b.couple ?? null) : undefined;
    const incomingReq = ok ? (b.incomingRequest ?? null) : undefined;
    const outgoingReq = ok ? (b.outgoingRequest ?? null) : undefined;
    const myCode = b.inviteCode ?? '';

    // A cold/slow backend can return null on the very first load (before any
    // cache exists) → the hero would show "Your Name". Retry getUser once
    // before settling for the placeholder.
    let resolvedUser = userData;
    if (!resolvedUser && !user) {
      resolvedUser = await withTimeout(getUser(), null);
    }
    if (resolvedUser) setUser(resolvedUser); // don't blank a cached user on a failed fetch
    // A 2-style dancer's dashboard follows Train's style: seeded from it, and
    // moved again whenever Train's toggle changed since the last load (a pick
    // made here in between is kept until then).
    if ((resolvedUser || user)?.dance_style === 'Latin & Ballroom'
      && (trainCat === 'latin' || trainCat === 'ballroom') && trainCat !== lastTrainCatRef.current) {
      lastTrainCatRef.current = trainCat;
      setDashCategory(trainCat);
    }
    if (resolvedUser?.name) {
      const ini = resolvedUser.name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
      setInitials(ini);
      AsyncStorage.setItem('@profile_name', resolvedUser.name).catch(() => {});
    }
    const remoteAvatar = resolvedUser?.avatar_url
      ? `${resolvedUser.avatar_url}?t=${Math.floor(Date.now() / 60000)}`
      : null;
    const avatarToShow = remoteAvatar || savedPhoto || null;
    if (avatarToShow) {
      setPhotoUri(avatarToShow);
      if (remoteAvatar) await AsyncStorage.setItem(AVATAR_KEY, remoteAvatar).catch(() => {});
    }
    if (ok) {
      setMyCoach(coachData);
      setLatinCoach(latinCoachData);
      setBallroomCoach(ballroomCoachData);
    }
    // `undefined` = the fetch failed → keep whatever partnership we already
    // show (cache / prior load). Only `null` means "definitively unpaired".
    if (coupleData !== undefined) setCouple(coupleData);
    if (incomingReq !== undefined) setPartnerIncoming(incomingReq);
    if (outgoingReq !== undefined) setPartnerOutgoing(outgoingReq);
    setMyPartnerCode(myCode || '');
    // The bundle returns the raw invite_code; if it's never been generated,
    // lazily create it (the one write side-effect we kept out of the RPC).
    if (!myCode) getMyPartnerCode().then((c) => c && setMyPartnerCode(c)).catch(() => {});
    // Persist a stale-while-revalidate snapshot. Partnership is preserved across
    // a failed couple fetch so it shows instantly and never regresses to
    // "Add partner" on a transient blip.
    // Only persist a snapshot from a SUCCESSFUL bundle — writing the empty
    // stats/readiness/radar from a failed fetch would poison the next cold
    // reopen into the "log your next class" flash. On failure the prior cache
    // (already good) is left untouched.
    if (ok) {
      let prevCache = {};
      try { prevCache = JSON.parse((await AsyncStorage.getItem(PROFILE_CACHE_KEY)) || '{}') || {}; } catch {}
      AsyncStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify({
        user: resolvedUser ?? prevCache.user ?? null,
        myCoach: coachData ?? prevCache.myCoach ?? null,
        // A 2-style dancer's per-style coaches, so a cold reopen names them
        // at once (not "Add coach" until the bundle lands).
        latinCoach: latinCoachData,
        ballroomCoach: ballroomCoachData,
        couple: coupleData !== undefined ? coupleData : (prevCache.couple ?? null),
        // The avatar is cached too, so a cold reopen paints it instantly
        // instead of waiting on the (cold-start-slow) bundle.
        avatar: avatarToShow ?? prevCache.avatar ?? null,
      })).catch(() => {});
    }
  }

  useFocusEffect(useCallback(() => {
    const isFirst = !hasLoadedRef.current;
    if (isFirst) setIsLoading(true);
    const reveal = () => {
      fadeAnim.setValue(0);
      Animated.timing(fadeAnim, { toValue: 1, duration: 200, useNativeDriver: true }).start();
    };
    async function init() {
      let revealed = false;
      if (isFirst) {
        try {
          const raw = await AsyncStorage.getItem(PROFILE_CACHE_KEY);
          if (raw) {
            const c = JSON.parse(raw);
            setUser(c.user);
            setMyCoach(c.myCoach ?? null);
            // Paint the cached page on Train's style already (load() keeps it in step).
            if (c.user?.dance_style === 'Latin & Ballroom') {
              const tc = await AsyncStorage.getItem('train_category_filter').catch(() => null);
              if (tc === 'latin' || tc === 'ballroom') { lastTrainCatRef.current = tc; setDashCategory(tc); }
            }
            if (c.latinCoach !== undefined) setLatinCoach(c.latinCoach);
            if (c.ballroomCoach !== undefined) setBallroomCoach(c.ballroomCoach);
            if (c.avatar) setPhotoUri(c.avatar);            // photo instantly — don't wait on load()
            if (c.couple !== undefined) setCouple(c.couple); // show partnership instantly from cache
            setIsLoading(false);
            reveal(); // fade cached content in NOW — don't wait on the network
            revealed = true;
          }
        } catch {}
      }
      // Backstop: even if load() somehow hangs past the per-fetch timeouts,
      // never trap the user on the skeleton — reveal whatever loaded (cache or
      // empty) after 15s and let load() finish updating state in the background.
      try { await Promise.race([load(), new Promise((r) => setTimeout(r, 15000))]); } catch {}
      hasLoadedRef.current = true;
      setIsLoading(false);
      // No cache → the skeleton was showing; fade the real content in now.
      if (isFirst && !revealed) reveal();
    }
    init();
  }, []));

  // Account — name + profile photo + email (TabHeader "Edit" + Settings ▸ Account)
  const me = account || user;          // the account, falling back to self

  function openEdit() {
    setAccountOpen(true);
  }
  function openGoalModal() {
    setEditGoal(user?.weekly_goal_minutes ?? 60);
    setProfileModal('goal');
  }

  const loadChildren = useCallback(async () => {
    if (!(await isGuardian())) return;
    try {
      const [kids, acc] = await Promise.all([listChildren(), getAccountUser()]);
      setChildren(kids);
      setAccount(acc);
    } catch { /* not a guardian, or offline */ }
  }, []);
  useEffect(() => { loadChildren(); }, [loadChildren]);

  async function switchChild(childId) {
    const current = children.find((c) => c.active);
    if (current?.id === childId) return;
    // Paint the choice immediately; the reload below is what actually swaps the
    // data underneath every other screen.
    setChildren((prev) => prev.map((c) => ({ ...c, active: c.id === childId })));
    try {
      await setActiveChild(childId);
      await load();
    } catch (e) {
      setChildren((prev) => prev.map((c) => ({ ...c, active: c.id === current?.id })));
      Alert.alert('Could not switch', e.message || 'Try again in a moment.');
    }
  }

  // Withdrawal is a right, so it is one plain question — asked once because it
  // erases a child's whole record for good, never argued with or delayed.
  // Health-data permission — the account holder's own. Withdrawing it stops
  // their lessons being recorded from that moment (Start Class checks it); it
  // deletes nothing, because deleting is a different request with different
  // consequences, and conflating the two is how people lose data they meant to
  // keep. A parent doesn't see this row: they gave the permission for their
  // child in the minor consent, and take it back with the row above.
  const healthState = healthConsentState(user);

  function toggleHealthConsent() {
    if (!user?.id) return;
    if (healthState === 'withdrawn') {
      Alert.alert('Allow this again?', HEALTH_CONSENT, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'I consent',
          onPress: async () => {
            await giveHealthConsent(user.id);
            setUser((p) => ({
              ...p,
              health_data_consent_at: new Date().toISOString(),
              health_consent_withdrawn_at: null,
            }));
          },
        },
      ]);
      return;
    }
    Alert.alert(
      'Withdraw this permission?',
      'Your lessons stop being recorded from now on. What has already been recorded stays until you ask us to delete it — that is a separate request.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Withdraw',
          style: 'destructive',
          onPress: async () => {
            await withdrawHealthConsent(user.id);
            setUser((p) => ({ ...p, health_consent_withdrawn_at: new Date().toISOString() }));
          },
        },
      ],
    );
  }

  function confirmWithdraw(child) {
    Alert.alert(
      `Delete everything about ${child.name}?`,
      `This withdraws your permission, stops recording immediately and deletes all of ${child.name}’s data. It can’t be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Withdraw and delete', style: 'destructive', onPress: () => runWithdraw(child) },
      ],
    );
  }

  async function runWithdraw(child) {
    setWithdrawing(child.id);
    try {
      await withdrawChild(child.id);
      // Everything cached belonged to the child who no longer exists.
      clearSubjectCache();
      invalidateCache();
      await loadChildren();
      await load();
      Alert.alert('Deleted', `${child.name}’s data has been deleted and their coach has been told.`);
    } catch (e) {
      Alert.alert('Not deleted', e.message || 'Try again in a moment.');
    } finally {
      setWithdrawing(null);
    }
  }

  async function handleSaveGoal() {
    if (saving) return;
    setSaving(true);
    try {
      await saveUserPreferences({ weekly_goal_minutes: editGoal });
      setUser(prev => ({ ...prev, weekly_goal_minutes: editGoal }));
      setProfileModal(null);
    } catch {
      Alert.alert('Could not save', 'Your weekly goal was not changed. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  }

  // Optimistic: the switch moves at once and rolls back if the write fails.
  function openStyleModal() {
    setEditStyle(user?.dance_style || '');
    setProfileModal('style');
  }
  function openStudioModal() {
    setEditStudio(user?.studio || null);
    setProfileModal('studio');
  }

  async function handleSaveStyle() {
    if (saving) return;
    setSaving(true);
    const dance_style = editStyle;
    await saveUserProfile({ dance_style });
    setUser(prev => ({ ...prev, dance_style }));
    if (dance_style === 'Latin & Ballroom') {
      const [lc, bc] = await Promise.all([
        getMyCoachForCategory('latin'),
        getMyCoachForCategory('ballroom'),
      ]);
      setLatinCoach(lc);
      setBallroomCoach(bc);
    } else {
      const coach = await getMyCoach();
      setMyCoach(coach);
    }
    setSaving(false);
    setProfileModal(null);
  }

  function handleSaveStudio() {
    if (saving) return;
    const nextStudio = editStudio;
    const nextId = nextStudio?.id || null;
    const currentId = user?.studio?.id || user?.studio_id || null;
    const commit = async () => {
      setSaving(true);
      await saveUserProfile({ studio_id: nextId });
      setUser(prev => ({ ...prev, studio_id: nextId, studio: nextStudio }));
      setSaving(false);
      setProfileModal(null);
    };
    // Warn that switching studios drops access to the old studio's group classes.
    if (nextId !== currentId && user?.studio?.name) {
      Alert.alert(
        'Change studio?',
        `You'll lose access to ${user.studio.name}'s past and upcoming group lessons. Your new studio's lessons will show instead.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Change studio', style: 'destructive', onPress: commit },
        ],
      );
    } else {
      commit();
    }
  }

  // Confirms first (a code-paired child, a running focus session), then clears
  // everything tied to this account — see services/logout.js.
  function handleLogout() {
    logOutWithChecks({ resetProfile: () => { setAvatarUri(null); setInitials(null); } });
  }

  async function handleLinkCoach() {
    if (!coachCode.trim()) return;
    setCoachLinking(true);
    setCoachLinkError('');
    try {
      const { coach } = await linkToCoachByCode(coachCode);
      setMyCoach(coach);
      setCoachCode('');
      setCoachModal(null);
    } catch (e) {
      setCoachLinkError(e.message || 'Could not link coach.');
    }
    setCoachLinking(false);
  }

  function handleUnlinkCoach() {
    const coachName = myCoach?.name?.split(' ')[0] || 'your coach';
    Alert.alert(
      'Remove coach?',
      `Only the link is removed — ${coachName} loses access to your training. Your focus points and history stay, and any coach you link next will see the focus points you've worked on.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove', onPress: async () => {
            try {
              await unlinkCoach();
              setMyCoach(null);
              setCoachModal(null);
            } catch (e) {
              Alert.alert('Error', e.message || 'Could not remove coach.');
            }
          },
        },
      ],
    );
  }

  async function handleLinkCoachForCategory(category) {
    const code = category === 'latin' ? latinCode : ballroomCode;
    if (!code.trim()) return;
    const setLinking = category === 'latin' ? setLatinLinking : setBallroomLinking;
    const setLinkError = category === 'latin' ? setLatinLinkError : setBallroomLinkError;
    const setCode = category === 'latin' ? setLatinCode : setBallroomCode;
    const setCoach = category === 'latin' ? setLatinCoach : setBallroomCoach;
    setLinking(true);
    setLinkError('');
    try {
      const { coach } = await linkToCoachByCodeForCategory(code, category);
      setCoach(coach);
      setCode('');
      setCoachModal(null);
    } catch (e) {
      setLinkError(e.message || 'Could not link coach.');
    }
    setLinking(false);
  }

  function handleUnlinkCoachForCategory(category) {
    const coach = category === 'latin' ? latinCoach : ballroomCoach;
    const coachName = coach?.name?.split(' ')[0] || 'your coach';
    const label = category === 'latin' ? 'Latin' : 'Ballroom';
    Alert.alert(
      'Remove coach?',
      `Only the link is removed — ${coachName} (${label}) loses access to your training. Your focus points and history stay, and any coach you link next will see the focus points you've worked on.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove', onPress: async () => {
            try {
              await unlinkCoachForCategory(category);
              if (category === 'latin') setLatinCoach(null);
              else setBallroomCoach(null);
              setCoachModal(null);
            } catch (e) {
              Alert.alert('Error', e.message || 'Could not remove coach.');
            }
          },
        },
      ],
    );
  }

  // ── Partner pairing handlers ──
  // The partner field takes their 6-character app code (a pairing request) or
  // a guest invite (THEO-4K7Q2X: the invite landing, then "Join").
  async function handleRequestPartner(kindArg, codeArg) {
    if (!partnerCode.trim()) return;
    const kind = kindArg || partnerCodeKind(partnerCode);
    if (!kind) { setPartnerError(PARTNER_CODE_HINT); return; }
    if (kind === 'guest') {
      if (isParent) { setPartnerError('A parent’s account can’t join a couple. Your child joins with the code on their own account.'); return; }
      const code = codeArg || normalizeInviteCode(partnerCode);
      setPartnerError('');
      setPartnerModalVisible(false);
      setPartnerCode('');
      // After the sheet's Modal is gone: iOS drops a screen presented while a
      // Modal is still being dismissed.
      setTimeout(() => navigation.navigate('InviteLinked', { code }), 500);
      return;
    }
    setPartnerLinking(true);
    setPartnerError('');
    try {
      await requestPartnerByCode(codeArg || partnerCode.trim().toUpperCase());
      setPartnerCode('');
      setPartnerOutgoing(await getOutgoingPartnerRequest().catch(() => null));
    } catch (e) {
      setPartnerError(e.message || 'Could not send request.');
    }
    setPartnerLinking(false);
  }

  async function handleAcceptPartner(cfg) {
    if (!partnerIncoming) return;
    setPartnerLinking(true);
    setPartnerError('');
    try {
      await acceptPartnerRequest(partnerIncoming.id, cfg);
      setPartnerIncoming(await getIncomingPartnerRequest().catch(() => null));
      setPartnerModalVisible(false);
    } catch (e) {
      setPartnerError(e.message || 'Could not accept.');
    }
    setPartnerLinking(false);
  }

  async function handleValidatePartner() {
    if (!partnerOutgoing) return;
    setPartnerLinking(true);
    setPartnerError('');
    try {
      await validatePartner(partnerOutgoing.id);
      setCouple(await getMyCouple().catch(() => null));
      setPartnerOutgoing(null);
      setPartnerModalVisible(false);
    } catch (e) {
      setPartnerError(e.message || 'Could not pair.');
    }
    setPartnerLinking(false);
  }

  function handleUnpairPartner() {
    if (!couple) return;
    Alert.alert(
      'Unpair?',
      'All couple progress will be permanently lost for both of you.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unpair', style: 'destructive', onPress: async () => {
            try {
              await unpair(couple.coupleId);
              setCouple(null);
              setPartnerModalVisible(false);
            } catch (e) {
              Alert.alert('Error', e.message || 'Could not unpair.');
            }
          },
        },
      ],
    );
  }

  async function handleDeclinePartner() {
    if (!partnerIncoming) return;
    try { await declinePartnerRequest(partnerIncoming.id); } catch {}
    setPartnerIncoming(null);
    setPartnerModalVisible(false);
  }

  async function handleCancelPartner() {
    if (!partnerOutgoing) return;
    try { await cancelPartnerRequest(partnerOutgoing.id); } catch {}
    setPartnerOutgoing(null);
    setPartnerModalVisible(false);
  }

  async function handleDesignateCoupleCoach(category, code) {
    if (!couple) return;
    await requestCoupleCoachByCode(couple.coupleId, code, category);
    await refetchPartner();
  }

  // Propose a styles/leader change — staged until the partner approves. Throws
  // on failure so the sheet can surface the error.
  async function handleProposeCoupleChange(cfg) {
    if (!couple) return;
    await proposeCoupleChange(couple.coupleId, cfg);
    await refetchPartner();
  }

  async function handleRespondCoupleChange(accept) {
    if (!couple) return;
    await respondCoupleChange(couple.coupleId, accept);
    await refetchPartner();
  }

  async function handleCancelCoupleChange() {
    if (!couple) return;
    try {
      await cancelCoupleChange(couple.coupleId);
      await refetchPartner();
    } catch (e) {
      Alert.alert('Error', e.message || 'Could not cancel.');
    }
  }

  // Live-refresh the partner state (couple + incoming/outgoing requests).
  const refetchPartner = useCallback(async () => {
    const [c, inc, out] = await Promise.all([
      getMyCouple().catch(() => null),
      getIncomingPartnerRequest().catch(() => null),
      getOutgoingPartnerRequest().catch(() => null),
    ]);
    setCouple(c);
    setPartnerIncoming(inc);
    setPartnerOutgoing(out);
  }, []);

  // Realtime: both dancers see handshake changes live (no manual reload / no
  // push needed for the in-app flow). RLS scopes events to my own rows.
  useEffect(() => {
    const uid = user?.id;
    if (!uid) return;
    const channel = supabase
      .channel(`partner-${uid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'couple_requests' }, () => { refetchPartner(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'couples' }, () => { refetchPartner(); })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user?.id, refetchPartner]);

  const isDual = user?.dance_style === 'Latin & Ballroom';

  // A couple whose partner has no account (a guest) is not a linked partner:
  // no "Partner" row, no couple settings to propose to nobody — the guest row
  // with Invite. The bundle says so (couple.isGuest / couple.guest); a couple
  // without a partner id is one too.
  const guestCouple = coupleLooksGuest;
  const paired = !!couple && !guestCouple;





  // Partnership rectangle rows — dance types + leader/follower, plus pending state
  const myFirst = user?.name ? user.name.split(' ')[0] : 'You';
  const partnerFirst = guestCouple
    ? ((couple?.guest?.firstName || couple?.guest?.first_name || guestPartner?.firstName || '').split(' ')[0] || 'Partner')
    : (couple?.partner?.name ? couple.partner.name.split(' ')[0] : 'Partner');
  const stylesLabel = couple
    ? ([couple.doesLatin && 'Latin', couple.doesBallroom && 'Ballroom'].filter(Boolean).join(' & ') || '—')
    : '—';
  const rolesLabel = couple
    ? (couple.iAmLeader ? `You lead · ${partnerFirst} follows` : `${partnerFirst} leads · You follow`)
    : '—';
  const hasPendingChange = !!couple?.pendingChange;
  const pendingChangeMine = !!couple?.pendingChangeMine;

  // Header: the style the Stats dashboard shows, and whose training it is.
  const dashCat = dashCategory || categoryFromStyle(user?.dance_style) || 'latin';
  const meFirst = (user?.name || '').trim().split(/\s+/)[0] || '';
  const dancersLabel = dashMode === 'couple' && couple
    ? [meFirst, partnerFirst].filter(Boolean).join(' & ')
    : meFirst;
  const headerSub = isParent
    ? [dancersLabel, 'parent’s account'].filter(Boolean).join(' · ')
    : (dancersLabel || null);

  if (isLoading) {
    return <ProfileSkeleton />;
  }

  return (
    <View style={{ flex: 1, backgroundColor: Dome.bg }}>
      <DomeBackground />
      <SafeAreaView style={[styles.safe, { paddingTop: domeTop }]} edges={['left', 'right']}>
        <Animated.View style={{ flex: 1, opacity: fadeAnim }}>
          {/* Stats: the tab's top bar, whose Links and Settings buttons open the
              other two views (PROFILE { tab }). Links and Settings: a way back. */}
          <View style={styles.header}>
            {activeTab === 'stats' ? (
              <TabHeader
                navigation={navigation}
                dome
                lead={(
                  <StyleTitle
                    dark
                    label={dashCat === 'ballroom' ? 'Ballroom' : 'Latin'}
                    category={dashCat}
                    canSwitch={user?.dance_style === 'Latin & Ballroom'}
                    onSelect={setDashCategory}
                    sub={headerSub}
                  />
                )}
              />
            ) : (
              <View style={styles.backRow}>
                <BackPill label="Stats" onPress={() => setActiveTab('stats')} />
              </View>
            )}
          </View>

          {/* ── Per-tab scrollable content ── The cards dissolve as they slide
              under the header and behind the floating tab bar: a real alpha
              mask, since the page behind is a gradient, not a flat colour. */}
          {/* Pull to refresh draws the InBetween mark in the gap the pull opens,
              behind the content (iOS; Android keeps its native spinner). */}
          {pull.ios && canPull ? (
            <View style={styles.pullLogoAnchor} pointerEvents="none">
              <View style={styles.pullLogo}>
                <PullLogo ref={pull.logoRef} refreshing={refreshing} />
              </View>
            </View>
          ) : null}
          <MaskedView
            style={styles.content}
            maskElement={
              <View style={{ flex: 1 }}>
                <LinearGradient colors={['transparent', '#000']} style={{ height: EDGE_FADE }} />
                <View style={{ flex: 1, backgroundColor: '#000' }} />
                <LinearGradient
                  colors={['#000', 'rgba(0,0,0,0.5)', 'transparent']}
                  locations={[0, 0.55, 1]}
                  style={{ height: tabBarSpace + 34 }}
                />
              </View>
            }
          >
          <ScrollView
            ref={contentScrollRef}
            style={styles.content}
            contentContainerStyle={[styles.contentInner, { paddingTop: CONTENT_TOP, paddingBottom: CONTENT_BOTTOM + tabBarSpace }]}
            showsVerticalScrollIndicator={false}
            overScrollMode="never"
            {...(canPull ? pull.scrollProps : null)}
            refreshControl={pull.ios || !canPull ? undefined : (
              <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={Dome.gold} colors={[Dome.gold]} />
            )}
          >
            {activeTab === 'links' && (
              <View style={styles.tabBody}>
                <Text style={styles.pageTitle}>Your links</Text>

                <SecLabel text={isDual ? 'Coaches' : 'Coach'} />
                <Group inset={74}>
                  {isDual ? [
                    <CoachListRow
                      key="latin"
                      category="Latin"
                      coach={latinCoach}
                      onPress={() => setCoachModal({ category: 'latin' })}
                    />,
                    <CoachListRow
                      key="ballroom"
                      category="Ballroom"
                      coach={ballroomCoach}
                      onPress={() => setCoachModal({ category: 'ballroom' })}
                    />,
                  ] : (
                    <CoachListRow
                      category={user?.dance_style || 'Coach'}
                      coach={myCoach}
                      onPress={() => setCoachModal({ category: null })}
                    />
                  )}
                </Group>

                {(() => {
                  const pending = !couple && (!!partnerIncoming || !!partnerOutgoing);
                  const g = couple?.guest || {};
                  const guest = guestCouple
                    ? {
                      firstName: g.firstName || g.first_name || guestPartner?.firstName || (couple.partner?.name !== 'Partner' ? couple.partner?.name : null),
                      role: g.role || guestPartner?.role || null,
                      inviteCode: g.inviteCode || g.invite_code || guestPartner?.inviteCode || null,
                    }
                    : (!couple && !pending ? guestPartner : null);
                  const openPartner = () => { setPartnerError(''); setPartnerModalVisible(true); };
                  return (
                    <PartnerSection count={paired || guest ? 1 : 0}>
                      {paired ? (
                        <LinkedPartnerRow
                          name={couple.partner?.name}
                          since={couple.createdAt}
                          styles={[couple.doesLatin && 'Latin', couple.doesBallroom && 'Ballroom'].filter(Boolean).join(' & ')}
                          onPress={openPartner}
                        />
                      ) : pending ? (
                        <PartnerListRow
                          couple={null}
                          incoming={partnerIncoming}
                          outgoing={partnerOutgoing}
                          onPress={openPartner}
                        />
                      ) : guest ? (
                        <GuestPartnerRow
                          firstName={guest.firstName}
                          role={guest.role}
                          onInvite={() => { setGuestInviteGuest(guest); setGuestInviteOpen(true); }}
                        />
                      ) : (
                        <NoPartnerRow onPress={openPartner} />
                      )}
                    </PartnerSection>
                  );
                })()}

                {paired && (
                  <>
                    {hasPendingChange && pendingChangeMine && (
                      <View style={cc.waitBanner}>
                        <Ionicons name="time-outline" size={18} color={Dome.gold} />
                        <Text style={cc.waitTxt} numberOfLines={2}>Waiting for {partnerFirst} to approve your change.</Text>
                        <TouchableOpacity onPress={handleCancelCoupleChange} style={cc.waitCancelBtn} accessibilityRole="button">
                          <Text style={cc.waitCancel}>Cancel</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                    {hasPendingChange && !pendingChangeMine && (
                      <TouchableOpacity style={cc.reviewBanner} onPress={() => setCoupleReviewVisible(true)} activeOpacity={0.85} accessibilityRole="button">
                        <Ionicons name="people-circle-outline" size={20} color={Dome.blueSoft} />
                        <Text style={cc.reviewTxt} numberOfLines={2}>{partnerFirst} proposed a change</Text>
                        <View style={cc.reviewBtn}><Text style={cc.reviewBtnTxt}>Review</Text></View>
                      </TouchableOpacity>
                    )}

                    <Group inset={74} style={{ marginTop: 12 }}>
                      <SettingRow
                        icon="musical-notes-outline"
                        label="Dance types"
                        value={stylesLabel}
                        onPress={() => {
                          if (hasPendingChange) { Alert.alert('Change pending', 'A change is already awaiting approval. Resolve it first.'); return; }
                          setCoupleEditModal('types');
                        }}
                      />
                      <SettingRow
                        icon="swap-horizontal-outline"
                        label="Roles"
                        value={rolesLabel}
                        onPress={() => {
                          if (hasPendingChange) { Alert.alert('Change pending', 'A change is already awaiting approval. Resolve it first.'); return; }
                          setCoupleEditModal('roles');
                        }}
                      />
                    </Group>

                    {(couple.doesLatin || couple.doesBallroom) && (
                      <>
                        <SecLabel text="Couple coaches" />
                        <Group inset={74}>
                          {couple.doesLatin && (
                            <CoupleCoachStatusRow
                              category="Latin"
                              coach={couple.latinCoupleCoach}
                              onPress={() => setCoupleCoachModal({ category: 'latin' })}
                            />
                          )}
                          {couple.doesBallroom && (
                            <CoupleCoachStatusRow
                              category="Ballroom"
                              coach={couple.ballroomCoupleCoach}
                              onPress={() => setCoupleCoachModal({ category: 'ballroom' })}
                            />
                          )}
                        </Group>
                      </>
                    )}
                  </>
                )}
              </View>
            )}

            {activeTab === 'stats' && (
              <View>
                <ProfileDashboard
                  user={user}
                  category={dashCat}
                  mode={dashMode}
                  onChangeMode={setDashMode}
                  refreshKey={dashRefreshKey}
                  navigation={navigation}
                />
              </View>
            )}

            {activeTab === 'settings' && (
              <View style={styles.tabBody}>
                {/* Account — name, email and photo, the sheet the avatar opens. */}
                <TouchableOpacity
                  style={styles.account}
                  onPress={openEdit}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={`Account: ${me?.name || 'your account'}${me?.email ? `, ${me.email}` : ''}. Edit name, email and photo`}
                >
                  {avatarUri ? (
                    <Image source={{ uri: avatarUri }} style={styles.accountPhoto} />
                  ) : (
                    <Glass radius={30} style={styles.accountPhoto}>
                      <Text style={styles.accountInitials}>
                        {profileInitials || (me?.name || '').split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'ME'}
                      </Text>
                    </Glass>
                  )}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.accountName} numberOfLines={2}>{me?.name || 'Account'}</Text>
                    <Text style={styles.accountSub} numberOfLines={1}>
                      {me?.email || (account ? 'Your account — not your child’s' : 'Name, email and photo')}
                    </Text>
                    {account && me?.email ? <Text style={styles.accountSub} numberOfLines={1}>Your account — not your child’s</Text> : null}
                  </View>
                  <Glass radius={20} style={styles.editPill}>
                    <LineIcon size={15} strokeWidth={2} d="M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 3L8 18.5zM14.5 6l3 3" />
                    <Text style={styles.editPillTxt}>Edit</Text>
                  </Glass>
                </TouchableOpacity>

                {/* A parent account whose child wasn't created (sign-up cut short) can still add one. */}
                {isParent && children.length === 0 && (
                  <>
                    <SecLabel text="Your child" />
                    <Text style={styles.noChildText}>Your child’s profile isn’t set up yet. Add them to start following their training.</Text>
                    <GhostButton label="Add a child" icon="add" full onPress={() => setAddChild(true)} style={styles.addChildBtn} />
                  </>
                )}
                {children.length > 0 && (
                  <>
                    <SecLabel text={children.length > 1 ? 'Children' : 'Your child'} />
                    <Group inset={74}>
                      {children.map((c) => (
                        <SettingRow
                          key={c.id}
                          icon="person-outline"
                          label={c.name}
                          value={c.active ? 'Following' : c.danceStyle || ''}
                          onPress={() => switchChild(c.id)}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: c.active }}
                          right={(
                            <Ionicons name={c.active ? 'checkmark-circle' : 'ellipse-outline'}
                              size={22} color={c.active ? Dome.gold : Dome.muted} />
                          )}
                        />
                      ))}
                    </Group>
                    {/* Each child's own phone, right under whom you follow. */}
                    <View style={{ marginTop: 12 }}>
                      {children.map((c) => <ChildPhoneCard key={`phone-${c.id}`} child={c} />)}
                    </View>
                    <GhostButton label="Add a child" icon="add" full onPress={() => setAddChild(true)} style={styles.addChildBtn} />

                    {/* always here, never behind a menu: withdrawing is a right */}
                    <SecLabel text="Permission" />
                    <Group inset={74}>
                      {children.map((c) => (
                        <SettingRow
                          key={`withdraw-${c.id}`}
                          icon="trash-outline"
                          danger
                          label={withdrawing === c.id ? 'Deleting…' : 'Withdraw permission and delete all data'}
                          value={children.length > 1 ? c.name : null}
                          onPress={() => confirmWithdraw(c)}
                          disabled={withdrawing === c.id}
                          right={<View />}
                        />
                      ))}
                    </Group>
                  </>
                )}

                <Group inset={74} style={{ marginTop: 12 }}>
                  <SettingRow icon="style" label="Dance style" value={user?.dance_style} onPress={openStyleModal} />
                  <SettingRow icon="flag-outline" label="Weekly goal" value={`${user?.weekly_goal_minutes ?? 60} min`} onPress={openGoalModal} />
                  <SettingRow icon="business-outline" label="Dance studio" value={user?.studio?.name} onPress={openStudioModal} />
                </Group>

                <Group inset={74} style={{ marginTop: 12 }}>
                  <SettingRow
                    icon="bell"
                    label="Notifications"
                    value="From your coach, lessons, delivery"
                    onPress={() => navigation.navigate('NotificationSettings', { coachName: myCoach?.name || latinCoach?.name || ballroomCoach?.name || null })}
                  />
                  {!isParent && (
                    <SettingRow
                      icon="heart"
                      label="Health data in lessons"
                      value={healthState === 'withdrawn' ? 'Withdrawn' : healthState === 'given' ? 'Given' : 'Not given'}
                      onPress={toggleHealthConsent}
                    />
                  )}
                </Group>

                <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} activeOpacity={0.7} accessibilityRole="button">
                  <Text style={styles.logoutText}>Log out</Text>
                </TouchableOpacity>
                {/* Version, build and the OTA update in use: tells us what a phone runs. */}
                {appVersionLine() ? <Text style={styles.versionText} selectable>{appVersionLine()}</Text> : null}
              </View>
            )}
          </ScrollView>
          </MaskedView>

          {/* Account (photo, name, email) — the same sheet the header avatar opens. */}
          <AccountSheet
            dome
            visible={accountOpen}
            onClose={() => setAccountOpen(false)}
            onSaved={({ name }) => {
              if (account) setAccount((prev) => ({ ...prev, name }));
              else setUser((prev) => ({ ...prev, name }));
            }}
          />

          {/* Dance style / Weekly goal / Dance studio — one sheet, focused per mode */}
          <BottomSheet visible={!!profileModal} onClose={() => setProfileModal(null)} sheetStyle={em.sheet} avoidKeyboard dome>
                  <View style={em.handle} />

                  {profileModal === 'style' && (
                    <>
                      <Text style={em.h1}>Dance style</Text>
                      <Text style={em.lead}>Your focus points and stats follow the style you pick.</Text>
                      <View style={em.radios} accessibilityRole="radiogroup">
                        {STYLE_CHOICES.map((c) => {
                          const on = editStyle === c.key;
                          return (
                            <DomeCard
                              key={c.key}
                              tone={on ? 'warm' : 'cool'}
                              radius={26}
                              style={[em.radio, on && em.radioOn]}
                              contentStyle={em.radioIn}
                              onPress={() => setEditStyle(c.key)}
                              accessibilityRole="radio"
                              accessibilityLabel={`${c.label}. ${c.sub}${on ? '. Selected' : ''}`}
                            >
                              <View style={{ flex: 1 }}>
                                <Text style={em.radioLabel}>{c.label}</Text>
                                <Text style={em.radioSub}>{c.sub}</Text>
                              </View>
                              {on ? (
                                <View style={em.tickOn}><LineIcon size={13} color="#000000" strokeWidth={3.2} d="M5 12.5l4.5 4.5L19 7.5" /></View>
                              ) : (
                                <View style={em.tickOff} />
                              )}
                            </DomeCard>
                          );
                        })}
                      </View>
                      <GoldButton label={saving ? 'Saving…' : 'Save'} full height={58} onPress={handleSaveStyle} disabled={saving || !editStyle} />
                    </>
                  )}

                  {profileModal === 'goal' && (() => {
                    const less = [...GOAL_CHOICES].reverse().find((g) => g < editGoal);
                    const more = GOAL_CHOICES.find((g) => g > editGoal);
                    return (
                      <>
                        <Text style={em.h1}>Weekly goal</Text>
                        <Text style={em.lead}>The minutes you want to train each week.</Text>
                        <View style={em.stepper}>
                          <TouchableOpacity
                            onPress={() => less != null && setEditGoal(less)}
                            disabled={less == null}
                            activeOpacity={0.75}
                            accessibilityRole="button"
                            accessibilityLabel="Less"
                            style={less == null && { opacity: 0.35 }}
                          >
                            <Glass radius={30} style={em.stepBtn}><Text style={em.stepSign}>−</Text></Glass>
                          </TouchableOpacity>
                          <Text style={em.stepNum} allowFontScaling={false} accessibilityLiveRegion="polite">{editGoal}</Text>
                          <TouchableOpacity
                            onPress={() => more != null && setEditGoal(more)}
                            disabled={more == null}
                            activeOpacity={0.75}
                            accessibilityRole="button"
                            accessibilityLabel="More"
                            style={more == null && { opacity: 0.35 }}
                          >
                            <Glass radius={30} style={em.stepBtn}><Text style={em.stepSign}>+</Text></Glass>
                          </TouchableOpacity>
                        </View>
                        <Text style={em.stepUnit}>minutes a week</Text>
                        <GoldButton label={saving ? 'Saving…' : 'Save'} full height={58} onPress={handleSaveGoal} disabled={saving} style={{ marginTop: 32 }} />
                      </>
                    );
                  })()}

                  {profileModal === 'studio' && (
                    <>
                      <Text style={em.h1}>Dance studio</Text>
                      <Text style={em.lead}>
                        Changing your studio removes access to your current studio's group classes.
                      </Text>
                      <View style={[em.field, { marginTop: 22 }]}>
                        <Text style={em.fieldLabel}>Main studio</Text>
                        <StudioPicker value={editStudio} onChange={setEditStudio} dome />
                      </View>
                      <GoldButton label={saving ? 'Saving…' : 'Save'} full height={58} onPress={handleSaveStudio} disabled={saving} />
                    </>
                  )}

                  <TouchableOpacity style={em.cancelBtn} onPress={() => setProfileModal(null)} activeOpacity={0.7} accessibilityRole="button">
                    <Text style={em.cancelBtnText}>Cancel</Text>
                  </TouchableOpacity>
          </BottomSheet>

          {/* Coach Linking Modal — opens when tapping a teacher slot */}
          <BottomSheet visible={!!coachModal} onClose={() => setCoachModal(null)} sheetStyle={em.sheet} avoidKeyboard dome>
                  <View style={em.handle} />
                  <Text style={em.title}>
                    {coachModal?.category === 'latin' ? 'Latin Teacher'
                      : coachModal?.category === 'ballroom' ? 'Ballroom Teacher'
                      : 'Teacher'}
                  </Text>

                  {coachModal && (coachModal.category === null ? (
                    <CoachSlot
                      coach={myCoach}
                      code={coachCode}
                      onCodeChange={(t) => setCoachCode(t.toUpperCase())}
                      linking={coachLinking}
                      linkError={coachLinkError}
                      onAdd={handleLinkCoach}
                      onUnlink={handleUnlinkCoach}
                    />
                  ) : coachModal.category === 'latin' ? (
                    <CoachSlot
                      coach={latinCoach}
                      code={latinCode}
                      onCodeChange={(t) => setLatinCode(t.toUpperCase())}
                      linking={latinLinking}
                      linkError={latinLinkError}
                      onAdd={() => handleLinkCoachForCategory('latin')}
                      onUnlink={() => handleUnlinkCoachForCategory('latin')}
                    />
                  ) : (
                    <CoachSlot
                      coach={ballroomCoach}
                      code={ballroomCode}
                      onCodeChange={(t) => setBallroomCode(t.toUpperCase())}
                      linking={ballroomLinking}
                      linkError={ballroomLinkError}
                      onAdd={() => handleLinkCoachForCategory('ballroom')}
                      onUnlink={() => handleUnlinkCoachForCategory('ballroom')}
                    />
                  ))}

                  <TouchableOpacity style={[em.cancelBtn, { marginTop: 16 }]} onPress={() => setCoachModal(null)} activeOpacity={0.7}>
                    <Text style={em.cancelBtnText}>Close</Text>
                  </TouchableOpacity>
          </BottomSheet>

          {/* Couple-coach Modal — opens when tapping a couple-coach row */}
          <BottomSheet visible={!!coupleCoachModal} onClose={() => setCoupleCoachModal(null)} sheetStyle={em.sheet} avoidKeyboard dome>
                  <View style={em.handle} />
                  {coupleCoachModal && (
                    <CoupleCoachSheet
                      category={coupleCoachModal.category}
                      couple={couple}
                      onDesignate={handleDesignateCoupleCoach}
                      onClose={() => setCoupleCoachModal(null)}
                    />
                  )}
                  <TouchableOpacity style={[em.cancelBtn, { marginTop: 16 }]} onPress={() => setCoupleCoachModal(null)} activeOpacity={0.7}>
                    <Text style={em.cancelBtnText}>Close</Text>
                  </TouchableOpacity>
          </BottomSheet>

          {/* Couple change Modal — propose new dance types / leader (partner-approved) */}
          <BottomSheet visible={!!coupleEditModal} onClose={() => setCoupleEditModal(null)} sheetStyle={em.sheet} avoidKeyboard dome>
                  <View style={em.handle} />
                  {coupleEditModal && couple && (
                    <CoupleEditSheet
                      mode={coupleEditModal}
                      couple={couple}
                      myUserId={user?.id}
                      myName={myFirst}
                      partnerName={partnerFirst}
                      onPropose={handleProposeCoupleChange}
                      onClose={() => setCoupleEditModal(null)}
                    />
                  )}
                  <TouchableOpacity style={[em.cancelBtn, { marginTop: 8 }]} onPress={() => setCoupleEditModal(null)} activeOpacity={0.7}>
                    <Text style={em.cancelBtnText}>Cancel</Text>
                  </TouchableOpacity>
          </BottomSheet>

          {/* Couple change review Modal — partner approves / declines a staged change */}
          <BottomSheet visible={coupleReviewVisible} onClose={() => setCoupleReviewVisible(false)} sheetStyle={em.sheet} avoidKeyboard dome>
                  <View style={em.handle} />
                  {coupleReviewVisible && couple?.pendingChange && (
                    <CoupleReviewSheet
                      couple={couple}
                      partnerName={partnerFirst}
                      onRespond={handleRespondCoupleChange}
                      onClose={() => setCoupleReviewVisible(false)}
                    />
                  )}
                  <TouchableOpacity style={[em.cancelBtn, { marginTop: 8 }]} onPress={() => setCoupleReviewVisible(false)} activeOpacity={0.7}>
                    <Text style={em.cancelBtnText}>Close</Text>
                  </TouchableOpacity>
          </BottomSheet>

          {/* ── Partner: no partner yet → their code / your code / add a guest ── */}
          <DancePartnerSheet
            visible={partnerModalVisible && !couple && !partnerIncoming && !partnerOutgoing}
            onClose={() => setPartnerModalVisible(false)}
            code={partnerCode}
            onCodeChange={(t) => setPartnerCode(t.toUpperCase())}
            onRequest={handleRequestPartner}
            linking={partnerLinking}
            error={partnerError}
            myCode={myPartnerCode}
            // a parent's account never adds a guest (it would pair the parent)
            showGuest={GUEST_LIVE && !isParent}
            onAddGuest={() => {
              setPartnerModalVisible(false);
              setGuestError('');
              // After the first sheet's Modal is gone: iOS drops a Modal
              // presented while another is still being dismissed.
              setTimeout(() => setGuestAddOpen(true), 500);
            }}
          />
          <AddGuestSheet
            visible={guestAddOpen}
            onClose={() => setGuestAddOpen(false)}
            onAdd={handleAddGuest}
            busy={guestBusy}
            error={guestError}
          />
          <InviteGuestSheet
            visible={guestInviteOpen}
            onClose={() => setGuestInviteOpen(false)}
            firstName={(guestInviteGuest || guestPartner)?.firstName}
            inviteCode={(guestInviteGuest || guestPartner)?.inviteCode}
          />

          {/* ── Partner pairing modal (a request in flight, or paired) ── */}
          <PartnerModal
            visible={partnerModalVisible && (!!couple || !!partnerIncoming || !!partnerOutgoing)}
            onClose={() => setPartnerModalVisible(false)}
            couple={couple}
            incoming={partnerIncoming}
            outgoing={partnerOutgoing}
            myUserId={user?.id}
            myName={user?.name ? user.name.split(' ')[0] : 'You'}
            code={partnerCode}
            onCodeChange={(t) => setPartnerCode(t.toUpperCase())}
            linking={partnerLinking}
            error={partnerError}
            myCode={myPartnerCode}
            onRequest={handleRequestPartner}
            onAccept={handleAcceptPartner}
            onValidate={handleValidatePartner}
            onDecline={handleDeclinePartner}
            onCancel={handleCancelPartner}
            onUnpair={handleUnpairPartner}
          />

          {/* ── Add a child ── */}
          <AddChildModal
            visible={addChild}
            onClose={() => setAddChild(false)}
            onCreated={async () => { setAddChild(false); await loadChildren(); }}
          />

          {/* ── Question detail modal ── */}
          <Modal
            visible={!!viewingQuestion}
            transparent
            animationType="fade"
            onRequestClose={() => setViewingQuestion(null)}
          >
            {viewingQuestion && (
              <QuestionDetailSheet
                question={viewingQuestion}
                role="student"
                onClose={() => setViewingQuestion(null)}
              />
            )}
          </Modal>
        </Animated.View>
      </SafeAreaView>
    </View>
  );
}

// The dark sheet surface every sheet of this screen sits on.
const SHEET = {
  backgroundColor: Dome.glassBottom,
  borderTopLeftRadius: Dome.radiusCard,
  borderTopRightRadius: Dome.radiusCard,
  borderWidth: 1,
  borderBottomWidth: 0,
  borderColor: Dome.border,
};
// A dark text field.
const FIELD = {
  backgroundColor: Dome.ghostFill,
  borderWidth: 1,
  borderColor: Dome.border,
  borderRadius: 16,
};
// The gold pill (a solid stand-in for GoldButton where a spinner sits inside).
const GOLD_PILL = {
  backgroundColor: Dome.gold,
  borderRadius: 999,
  alignItems: 'center',
  justifyContent: 'center',
};

const ac = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', paddingHorizontal: 20 },
  sheet: { backgroundColor: Dome.glassBottom, borderRadius: Dome.radiusCard, borderWidth: 1, borderColor: Dome.border, padding: 22 },
  title: { fontFamily: Fonts.medium, fontSize: 24, lineHeight: 29, letterSpacing: -0.3, color: Dome.fg1 },
  sub: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2, marginTop: 6 },
  label: { fontFamily: Fonts.medium, fontSize: 13, letterSpacing: 0.6, color: Dome.fg2, marginTop: 20, marginBottom: 8 },
  field: { ...FIELD, height: 52, paddingHorizontal: 16, justifyContent: 'center' },
  input: { fontFamily: Fonts.regular, fontSize: 16, color: Dome.fg1, padding: 0 },
  styles: { flexDirection: 'row', gap: 8 },
  chip: { flex: 1, borderWidth: 1, borderColor: Dome.border, backgroundColor: Dome.ghostFill, borderRadius: 999, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  chipT: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  chipTOn: { fontFamily: Fonts.semiBold, color: '#000000' },
  err: { fontFamily: Fonts.medium, fontSize: 13.5, lineHeight: 18, color: Dome.danger, marginTop: 14 },
  save: { ...GOLD_PILL, marginTop: 22, height: 52 },
  saveOff: { opacity: 0.4 },
  saveT: { fontFamily: Fonts.semiBold, fontSize: 16, color: Dome.onGold },
  cancel: { marginTop: 10, alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
  cancelT: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  scroll: { maxHeight: 540 },
  labelGap: { marginTop: 22 },
  bullet: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 9,
    borderBottomWidth: 1, borderBottomColor: Dome.rowLine },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: Dome.gold, marginTop: 8 },
  bulletT: { flex: 1, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg1 },
  check: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, borderRadius: 16, borderWidth: 1,
    borderColor: Dome.border, backgroundColor: Dome.ghostFill, paddingVertical: 13, paddingHorizontal: 13, marginBottom: 8 },
  checkOn: { borderColor: Dome.gold, backgroundColor: Dome.goldWash },
  box: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: Dome.muted,
    alignItems: 'center', justifyContent: 'center', marginTop: 0 },
  boxOn: { backgroundColor: Dome.gold, borderColor: Dome.gold },
  checkT: { flex: 1, fontFamily: Fonts.regular, fontSize: 14.5, lineHeight: 20, color: Dome.fg1 },
  linkT: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.gold },
});

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  addChildBtn: { marginHorizontal: Dome.side, marginTop: 12 },
  noChildText: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2, paddingHorizontal: Dome.textSide, marginBottom: 2 },

  // The content starts right under the bar, as in the designs. Every view opens
  // with at least 18pt of padding, so at rest nothing sits in the top fade.
  header: {},
  backRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Dome.side, height: 44 },
  // Zero-height anchor under the header: the mark hangs in the pulled gap.
  pullLogoAnchor: { height: 0, zIndex: 0 },
  pullLogo: { position: 'absolute', top: 16, left: 0, right: 0, alignItems: 'center' },

  content: { flex: 1 },
  contentInner: {
    paddingTop: CONTENT_TOP,
    paddingBottom: CONTENT_BOTTOM,
    gap: 0,
  },

  // ── Tab body — content column inside the per-tab scroll ──
  tabBody: { paddingTop: 4 },
  pageTitle: { ...DomeText.h1, paddingHorizontal: Dome.textSide, paddingTop: 22 },

  // ── Settings ▸ account ──
  account: { flexDirection: 'row', alignItems: 'center', gap: 13, marginTop: 24, marginBottom: 10, marginLeft: Dome.textSide, marginRight: Dome.side, minHeight: 60 },
  accountPhoto: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  accountInitials: { fontFamily: Fonts.medium, fontSize: 20, color: Dome.fg1 },
  accountName: { fontFamily: Fonts.medium, fontSize: 23, lineHeight: 27, letterSpacing: -0.3, color: Dome.fg1 },
  accountSub: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, color: Dome.fg2, marginTop: 2 },
  editPill: { height: 40, paddingLeft: 11, paddingRight: 14, flexDirection: 'row', alignItems: 'center', gap: 6 },
  editPillTxt: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1 },

  // ── Logout — red outline pill at the end of the scroll ──
  logoutBtn: {
    marginHorizontal: Dome.side,
    marginTop: 28,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,107,94,0.05)',
    borderWidth: 1,
    borderColor: '#FF6B5E',
  },
  logoutText: { fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1 },
  versionText: { alignSelf: 'center', marginTop: 14, fontFamily: Fonts.regular, fontSize: 13, color: Dome.muted },
});

// ─── Links rows + cards ───────────────────────────────────────────────────────
const lk = StyleSheet.create({
  group: { marginHorizontal: Dome.side },
  sec: { alignItems: 'baseline' },
  groupIn: { paddingVertical: 5 }, // 4 + the design's in-box 1px border
  line: { height: 1, backgroundColor: Dome.hairline },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 13, paddingLeft: 20, paddingRight: 16, minHeight: 67 },
  name: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  nameMuted: { color: Dome.fg1 },
  sub: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Dome.gold },
  glyph: { width: 40, height: 40, borderRadius: 20, backgroundColor: Dome.avatar, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  glyphTxt: { fontFamily: Fonts.medium, fontSize: 13, color: Dome.fg1 },
  openMark: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
});

// ─── Couple-coach sheet ───────────────────────────────────────────────────────
const ccm = StyleSheet.create({
  linkedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: 'rgba(127,183,126,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(127,183,126,0.35)',
    marginBottom: 16,
  },
  linkedTxt: { flex: 1, fontFamily: Fonts.medium, fontSize: 15, color: Dome.success },
  note: {
    fontFamily: Fonts.regular,
    fontSize: 13.5,
    color: Dome.fg2,
    marginTop: 12,
    lineHeight: 18,
  },
});

// ─── Couple config change (banners + review/notice) ───────────────────────────
const cc = StyleSheet.create({
  waitBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: Dome.side,
    marginTop: 12,
    paddingLeft: 16,
    paddingRight: 8,
    minHeight: 52,
    borderRadius: 20,
    backgroundColor: Dome.goldWash,
    borderWidth: 1,
    borderColor: 'rgba(240,194,74,0.35)',
  },
  waitTxt: { flex: 1, fontFamily: Fonts.regular, fontSize: 14, lineHeight: 19, color: Dome.fg1 },
  waitCancelBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  waitCancel: { fontFamily: Fonts.medium, fontSize: 14, color: Dome.gold },
  reviewBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: Dome.side,
    marginTop: 12,
    paddingLeft: 16,
    paddingRight: 8,
    minHeight: 56,
    borderRadius: 20,
    backgroundColor: 'rgba(74,106,154,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(127,151,187,0.40)',
  },
  reviewTxt: { flex: 1, fontFamily: Fonts.medium, fontSize: 14.5, color: Dome.fg1 },
  reviewBtn: {
    paddingHorizontal: 14,
    height: 36,
    justifyContent: 'center',
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
  },
  reviewBtnTxt: { fontFamily: Fonts.semiBold, fontSize: 14, color: '#000000' },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: Dome.goldWash,
    marginTop: 4,
    marginBottom: 14,
  },
  noticeTxt: { flex: 1, fontFamily: Fonts.regular, fontSize: 14, color: Dome.fg1, lineHeight: 19 },
  reviewCard: {
    borderWidth: 1,
    borderColor: Dome.border,
    backgroundColor: Dome.ghostFill,
    borderRadius: 20,
    paddingHorizontal: 16,
    marginBottom: 18,
  },
  reviewLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
  },
  reviewLineBorder: { borderTopWidth: 1, borderTopColor: Dome.rowLine },
  reviewKey: { fontFamily: Fonts.regular, fontSize: 14.5, color: Dome.fg2 },
  reviewVal: { fontFamily: Fonts.medium, fontSize: 15.5, color: Dome.fg1 },
});

// ─── Settings rows ────────────────────────────────────────────────────────────
const set = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 65,          // the rendered design row (40pt disc + 11 + 11, plus the line box)
    paddingVertical: 11,
    paddingLeft: 20,
    paddingRight: 16,
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Dome.avatar,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    flexShrink: 0,
    maxWidth: '72%',
    fontFamily: Fonts.regular,
    fontSize: 16,
    lineHeight: 21,
    color: Dome.fg1,
  },
  labelDanger: { color: Dome.danger, fontFamily: Fonts.medium },
  // The value takes the remaining width and ends in an ellipsis, as drawn.
  right: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 12 },
  value: {
    flexShrink: 1,
    textAlign: 'right',
    fontFamily: Fonts.regular,
    fontSize: 15,
    lineHeight: 20,
    color: Dome.fg2,
  },
});

const em = StyleSheet.create({
  sheet: {
    ...SHEET,
    paddingHorizontal: 22,
    paddingTop: 12,
    paddingBottom: 40,
  },
  handle: {
    width: 36, height: 4,
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 22,
  },
  title: {
    fontFamily: Fonts.medium,
    fontSize: 19,
    lineHeight: 24,
    color: Dome.fg1,
    marginBottom: 22,
    textAlign: 'center',
  },
  // A sheet that reads like a page of the designs: a big title, a grey line.
  h1: { ...DomeText.h1, letterSpacing: -0.4, marginTop: 4 },
  lead: { ...DomeText.bodySecondary, fontSize: 16, lineHeight: 23, marginTop: 10 },

  field: { marginBottom: 18 },
  fieldLabel: {
    fontFamily: Fonts.medium,
    fontSize: 13.5,
    color: Dome.fg2,
    marginBottom: 8,
  },

  // Dance style: radio cards.
  radios: { gap: 10, marginTop: 24, marginBottom: 22 },
  radio: { marginHorizontal: -6 },
  radioOn: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)' },
  radioIn: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 16, paddingLeft: 22, paddingRight: 18 },
  radioLabel: { fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1 },
  radioSub: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 19, color: Dome.fg2, marginTop: 3 },
  tickOn: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  tickOff: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: Dome.muted },

  // Weekly goal: − 60 +
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 18, marginTop: 44 },
  stepBtn: { width: 60, height: 60, alignItems: 'center', justifyContent: 'center' },
  stepNum: { minWidth: 96, textAlign: 'center', fontFamily: DomeType.numeric, fontSize: 80, lineHeight: 96, letterSpacing: -4, color: Dome.fg1 },
  stepSign: { fontFamily: DomeType.light, fontSize: 28, color: Dome.fg1 },
  stepUnit: { alignSelf: 'center', marginTop: 14, fontFamily: Fonts.regular, fontSize: 16, color: Dome.link },

  cancelBtn: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  cancelBtnText: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
});

const coachStyles = StyleSheet.create({
  slotLabel: {
    fontFamily: Fonts.medium,
    fontSize: 13.5,
    color: Dome.fg2,
    marginBottom: 10,
  },

  linkedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  coachInfo: { flex: 1 },
  coachName: {
    fontFamily: Fonts.medium,
    fontSize: 17,
    color: Dome.fg1,
  },
  coachStudio: {
    fontFamily: Fonts.regular,
    fontSize: 14,
    color: Dome.fg2,
    marginTop: 2,
  },
  unlinkBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  unlinkIn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },

  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  codeInput: {
    ...FIELD,
    flex: 1,
    height: 52,
    paddingHorizontal: 16,
    fontFamily: Fonts.medium,
    fontSize: 16,
    color: Dome.fg1,
    letterSpacing: 2,
  },
  addBtn: { ...GOLD_PILL, width: 52, height: 52, borderRadius: 26 },
  addBtnDisabled: { opacity: 0.4 },
  linkError: {
    fontFamily: Fonts.regular,
    fontSize: 13.5,
    color: Dome.danger,
    marginTop: 8,
  },
});

// ─── Partner pairing modal styles ─────────────────────────────────────────────
const pm = StyleSheet.create({
  lead: { fontFamily: Fonts.regular, fontSize: 15.5, color: Dome.fg2, lineHeight: 22, marginBottom: 14 },
  bold: { fontFamily: Fonts.medium, color: Dome.fg1 },
  fieldLabel: { fontFamily: Fonts.medium, fontSize: 13.5, color: Dome.fg2, marginBottom: 8, marginTop: 4 },
  chipRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  chip: { flex: 1, minHeight: 46, borderRadius: 23, borderWidth: 1, borderColor: Dome.border, alignItems: 'center', justifyContent: 'center', backgroundColor: Dome.ghostFill },
  chipOn: { borderColor: '#FFFFFF', backgroundColor: '#FFFFFF' },
  chipTxt: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  chipTxtOn: { fontFamily: Fonts.semiBold, color: '#000000' },
  inputRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  input: { ...FIELD, flex: 1, height: 52, paddingHorizontal: 16, fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1, letterSpacing: 1 },
  addBtn: { ...GOLD_PILL, width: 52, height: 52, borderRadius: 26 },
  err: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.danger, marginTop: 10 },
  primaryBtn: { ...GOLD_PILL, height: 54, marginTop: 4 },
  primaryTxt: { fontFamily: Fonts.semiBold, fontSize: 16, color: Dome.onGold },
  linkBtn: { alignItems: 'center', justifyContent: 'center', minHeight: 44, marginTop: 4 },
  linkTxt: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  partnerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 18 },
  pAvatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: Dome.avatar, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  pAvatarTxt: { fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1 },
  pName: { fontFamily: Fonts.medium, fontSize: 18, color: Dome.fg1 },
  pMeta: { fontFamily: Fonts.regular, fontSize: 14, color: Dome.fg2, marginTop: 3 },
  dangerBtn: { height: 54, borderRadius: 27, borderWidth: 1, borderColor: '#FF6B5E', backgroundColor: 'rgba(255,107,94,0.05)', alignItems: 'center', justifyContent: 'center' },
  dangerTxt: { fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1 },
  note: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2, textAlign: 'center', marginTop: 10 },
  myCodeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: Dome.ghostFill, borderWidth: 1, borderColor: Dome.border, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 14, marginBottom: 16 },
  myCodeLabel: { fontFamily: Fonts.regular, fontSize: 14, color: Dome.fg2 },
  myCodeVal: { fontFamily: Fonts.semiBold, fontSize: 20, letterSpacing: 2, color: Dome.fg1 },
  // Final-validation ("Confirm & pair") hero + setup summary card.
  confirmHero: { alignItems: 'center', marginBottom: 18, marginTop: 2 },
  confirmAvatar: { width: 64, height: 64, borderRadius: 32, backgroundColor: Dome.avatar, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', marginBottom: 10 },
  confirmAvatarImg: { width: 64, height: 64, borderRadius: 32 },
  confirmName: { fontFamily: Fonts.medium, fontSize: 20, color: Dome.fg1, maxWidth: '90%' },
  confirmSub: { fontFamily: Fonts.regular, fontSize: 14, color: Dome.fg2, marginTop: 3 },
  summaryCard: { backgroundColor: Dome.ghostFill, borderWidth: 1, borderColor: Dome.border, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 2, marginBottom: 16 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 13 },
  summaryLabel: { fontFamily: Fonts.regular, fontSize: 14.5, color: Dome.fg2 },
  summaryVal: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.fg1 },
  summaryDiv: { height: 1, backgroundColor: Dome.rowLine },
  pillWrap: { flexDirection: 'row', gap: 6 },
  roPill: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, backgroundColor: 'rgba(127,151,187,0.18)' },
  roPillTxt: { fontFamily: Fonts.medium, fontSize: 14, color: Dome.fg1 },
  leadBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, backgroundColor: Dome.goldWash },
  leadTxt: { fontFamily: Fonts.medium, fontSize: 14, color: Dome.gold },
});
