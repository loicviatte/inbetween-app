import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, Share, Alert } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import Svg, { Path, Rect } from 'react-native-svg';
import { Fonts } from '../theme';
import { Dome } from '../theme/dome';
import { DomeCard, Glass, GoldButton, GhostButton, Initials } from './dome';
import { SheetSurface, sheetFrame, SHEET_OVERLAY } from './FocusPointEditSheet';
import { useCoachData } from '../context/CoachDataContext';
import { getOrCreateInviteCode, getStudentLink, setStudentLink } from '../storage/coachStorage';
import { getMyCouples, setCoupleLink } from '../storage/coupleStorage';
import { isAwaitingVerification } from '../utils/studentLock';
import { getMyCoachCard, getCoachObserved } from '../storage/coachCardStorage';
import BottomSheet from './BottomSheet';
import CoachCardModal from './CoachCardModal';

// Coach ▸ Students ▸ Links (the header's link button), in Dome (DX-Coach-Invite):
// "Add a student" — the invite code with Copy / Share (and the coach card) —
// then every student and couple linked to them, each with Edit: what they
// dance, the styles this coach coaches them in (changeable), and removing them.

const STYLE_NAMES = { latin: 'Latin', ballroom: 'Ballroom' };
const STYLE_KEYS = ['latin', 'ballroom'];
const stylesLabel = (keys) => STYLE_KEYS.filter((k) => keys.includes(k)).map((k) => STYLE_NAMES[k]).join(' & ');
const firstOf = (name) => (name || '').trim().split(/\s+/)[0] || '';
// users.dance_style → the styles danced ('Latin & Ballroom', or unset, is both).
const dancesOf = (danceStyle) => (danceStyle === 'Latin' ? ['latin'] : danceStyle === 'Ballroom' ? ['ballroom'] : STYLE_KEYS);

function initialsOf(name) {
  return (name || '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'C';
}

// One linked student or couple: initials, the name, what they're coached in, Edit.
function LinkRow({ initials, role, name, muted, first, onPress }) {
  return (
    <View>
      {!first ? <View style={row.line} /> : null}
      <TouchableOpacity style={row.card} onPress={onPress} activeOpacity={0.7} accessibilityRole="button"
        accessibilityLabel={`${name}, ${role}. Edit`}>
        <Initials initials={initials} size={40} fontSize={13} rim={0.14} style={muted && { opacity: 0.5 }} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[row.name, muted && row.nameMuted]} numberOfLines={1}>{name}</Text>
          <Text style={row.role} numberOfLines={1}>{role}</Text>
        </View>
        <Text style={row.editT}>Edit</Text>
      </TouchableOpacity>
    </View>
  );
}

function SectionHead({ title, count }) {
  return (
    <View style={row.sh}>
      <Text style={row.shT}>{title}</Text>
      {count != null ? <Text style={row.shN}>{count}</Text> : null}
    </View>
  );
}

function CopyIcon() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Rect x="8" y="8" width="11.5" height="11.5" rx="2.5" />
      <Path d="M15.5 8V6.5A2.5 2.5 0 0 0 13 4H6.5A2.5 2.5 0 0 0 4 6.5V13a2.5 2.5 0 0 0 2.5 2.5H8" />
    </Svg>
  );
}
function ShareIcon() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M12 15V4M8 7.5L12 3.5l4 4M7 11H6a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-1" />
    </Svg>
  );
}
function PillButton({ label, icon, onPress, disabled }) {
  return (
    <TouchableOpacity onPress={onPress} disabled={disabled} activeOpacity={0.75} accessibilityRole="button" accessibilityLabel={label}
      style={disabled && { opacity: 0.4 }}>
      <Glass radius={22} style={[row.pill, icon ? null : { paddingLeft: 18 }]}>
        {icon}
        <Text style={row.pillT}>{label}</Text>
      </Glass>
    </TouchableOpacity>
  );
}

// The link, editable: what they dance (their own setting), the styles this coach
// coaches them in, and removing them. A style someone else coaches can't be taken.
function LinkEditSheet({ target, onClose, onDone }) {
  const last = useRef(target);
  if (target) last.current = target;
  const t = target || last.current; // keeps the sheet filled while it closes
  const key = t ? `${t.kind}:${t.id}` : null;
  // The styles ticked, for this link; a newly opened link starts from what's saved.
  const [choice, setChoice] = useState({ key: null, list: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setError(''); setBusy(false); }, [key]);
  // Closed: forget the ticks, so reopening shows what's saved now.
  const open = !!target;
  useEffect(() => { if (!open) setChoice({ key: null, list: [] }); }, [open]);

  if (!t) return null;
  const picked = choice.key === key ? choice.list : t.linked;
  const setPicked = (fn) => setChoice({ key, list: fn(picked) });
  const couple = t.kind === 'couple';
  // A student can be coached in a style they don't dance yet (it's added to
  // their dances); a couple only in what they dance — both partners agree on that.
  const shown = couple ? STYLE_KEYS.filter((k) => t.dances.includes(k) || t.linked.includes(k)) : STYLE_KEYS;
  const newDances = couple ? [] : picked.filter((k) => !t.dances.includes(k));
  const changed = stylesLabel(picked) !== stylesLabel(t.linked);
  const taken = shown.filter((k) => !picked.includes(k) && t.taken?.[k]);
  const save = (latin, ballroom) => (couple ? setCoupleLink : setStudentLink)(t.id, { latin, ballroom });

  async function onSave() {
    if (busy || !changed || picked.length === 0) return;
    setBusy(true); setError('');
    try {
      await save(picked.includes('latin'), picked.includes('ballroom'));
      onDone();
    } catch (e) {
      setError(e.message || 'Could not save. Try again.');
      setBusy(false);
    }
  }

  function onRemove() {
    Alert.alert(
      `Remove ${t.first}?`,
      couple
        ? `You won’t be ${t.first}’s couple coach anymore. They can pick you again from their app.`
        : `${t.first} won’t be linked to you anymore. They can link again with your invite code.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove', style: 'destructive', onPress: async () => {
            setBusy(true); setError('');
            try {
              await save(false, false);
              onDone();
            } catch (e) {
              setError(e.message || 'Could not remove. Try again.');
              setBusy(false);
            }
          },
        },
      ],
    );
  }

  return (
    <BottomSheet visible={!!target} onClose={onClose} sheetStyle={em.sheet} overlayColor={SHEET_OVERLAY}>
      <SheetSurface />
      <View style={em.handle} />
      <Text style={em.title} numberOfLines={1}>{t.name}</Text>

      <View style={ed.field}>
        <Text style={ed.label}>{couple ? 'They dance' : 'Dances'}</Text>
        <Text style={ed.value}>{stylesLabel(t.dances) || 'Not set'}</Text>
      </View>

      <View style={ed.field}>
        <Text style={ed.label}>{couple ? 'You’re their couple coach in' : 'You coach them in'}</Text>
        <View style={ed.pillRow}>
          {shown.map((k) => {
            const on = picked.includes(k);
            const locked = !on && !!t.taken?.[k];
            return (
              <TouchableOpacity
                key={k}
                style={[ed.pill, on && ed.pillOn, locked && { opacity: 0.4 }]}
                disabled={locked || busy}
                onPress={() => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]))}
                activeOpacity={0.75}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on, disabled: locked }}
              >
                {on && <Ionicons name="checkmark" size={15} color="#000000" />}
                <Text style={[ed.pillT, on && ed.pillTOn]}>{STYLE_NAMES[k]}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {taken.map((k) => (
          <Text key={k} style={ed.hint}>{t.first} {couple ? 'have' : 'has'} another {STYLE_NAMES[k]} {couple ? 'couple ' : ''}coach.</Text>
        ))}
        {newDances.length > 0 && (
          <Text style={ed.hint}>{stylesLabel(newDances)} will be added to {t.first}’s dances.</Text>
        )}
        {picked.length === 0 && <Text style={ed.hint}>Keep at least one style, or remove {t.first} below.</Text>}
      </View>

      {!!error && <Text style={ed.err}>{error}</Text>}

      <GoldButton
        label={busy ? 'Saving…' : 'Save'}
        onPress={onSave}
        disabled={!changed || picked.length === 0 || busy}
        height={58}
        full
        textStyle={{ fontSize: 18 }}
      />
      <TouchableOpacity style={ed.remove} onPress={onRemove} disabled={busy} activeOpacity={0.7}>
        <Text style={ed.removeT}>Remove {t.first}</Text>
      </TouchableOpacity>
      <TouchableOpacity style={em.cancelBtn} onPress={onClose} activeOpacity={0.7}>
        <Text style={em.cancelBtnText}>Cancel</Text>
      </TouchableOpacity>
    </BottomSheet>
  );
}

export default function CoachLinksView({ bottomSpace = 0, topSpace = 0 }) {
  const { user, students, refresh } = useCoachData();
  const [couples, setCouples] = useState(null); // null while loading
  const [edit, setEdit] = useState(null);       // the link being edited
  const [code, setCode] = useState(null);       // null while loading, '' if it couldn't be read
  const [card, setCard] = useState(null);
  const [observed, setObserved] = useState(null);
  const [codeOpen, setCodeOpen] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef(null);

  useEffect(() => {
    let alive = true;
    getOrCreateInviteCode().then((c) => { if (alive) setCode(c || ''); }).catch(() => { if (alive) setCode(''); });
    getMyCoachCard().then((c) => { if (alive) setCard(c); }).catch(() => {});
    getCoachObserved().then((o) => { if (alive) setObserved(o); }).catch(() => {});
    getMyCouples().then((c) => { if (alive) setCouples(c || []); }).catch(() => { if (alive) setCouples([]); });
    return () => { alive = false; clearTimeout(copiedTimer.current); };
  }, []);

  function editStudent(s) {
    const dances = dancesOf(s.danceStyle);
    // A legacy link with no style counts as everything they dance.
    setEdit({ kind: 'student', id: s.id, name: s.name || 'Student', first: firstOf(s.name) || 'this student',
      dances, linked: s.coachStyles?.length ? s.coachStyles : dances, taken: null });
    // Who holds each style's slot — a style another coach has can't be added.
    getStudentLink(s.id).then((u) => {
      if (!u) return;
      setEdit((e) => (e?.kind === 'student' && e.id === s.id ? {
        ...e,
        dances: dancesOf(u.dance_style),
        taken: {
          latin: !!u.latin_coach_id && u.latin_coach_id !== user?.id,
          ballroom: !!u.ballroom_coach_id && u.ballroom_coach_id !== user?.id,
        },
      } : e));
    }).catch(() => {});
  }

  function editCouple(c) {
    const a = firstOf(c.dancerA?.name) || 'Dancer';
    const b = firstOf(c.dancerB?.name) || 'Dancer';
    setEdit({
      kind: 'couple', id: c.coupleId, name: `${c.dancerA?.name || a} & ${c.dancerB?.name || b}`, first: `${a} & ${b}`,
      dances: [c.doesLatin && 'latin', c.doesBallroom && 'ballroom'].filter(Boolean),
      linked: coupleStyles(c),
      taken: {
        latin: !!c.latinCoupleCoachId && c.latinCoupleCoachId !== user?.id,
        ballroom: !!c.ballroomCoupleCoachId && c.ballroomCoupleCoachId !== user?.id,
      },
    });
  }

  async function onEdited() {
    setEdit(null);
    await Promise.all([
      refresh(),
      getMyCouples().then((c) => setCouples(c || [])).catch(() => {}),
    ]);
  }

  async function copy() {
    if (!code) return;
    await Clipboard.setStringAsync(code);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setCopied(true);
    clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 2000);
  }

  async function share() {
    if (!code) return;
    const first = user?.name ? user.name.split(' ')[0] : 'your coach';
    try {
      await Share.share({
        message: `Join me on InBetween — I'll send your focus points after every lesson.\n\nUse my invite code: ${code}`,
        title: `Connect with ${first} on InBetween`,
      });
    } catch (err) {
      Alert.alert('Could not share', String(err?.message || err));
    }
  }

  const byName = (a, b) => (a.name || '').localeCompare(b.name || '');
  const linkedStudents = [...students].sort(byName);
  const linkedCouples = [...(couples || [])].sort(byName);
  const coupleStyles = (c) => [
    c.latinCoupleCoachId === user?.id && 'latin',
    c.ballroomCoupleCoachId === user?.id && 'ballroom',
  ].filter(Boolean);

  return (
    <View style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={{ paddingTop: topSpace, paddingBottom: bottomSpace + 24 }}
          showsVerticalScrollIndicator={false}
        >
          <View style={row.head}>
            <Text style={row.h1} accessibilityRole="header">Add a student</Text>
            <Text style={row.lead}>Send your invite code. They join in a minute and their lessons with you start landing in their app.</Text>
          </View>

          <DomeCard tone="warm" style={row.invite} contentStyle={row.inviteIn}>
            <TouchableOpacity onPress={() => setCodeOpen(true)} activeOpacity={0.7} accessibilityRole="button"
              accessibilityLabel={code ? `Invite code ${code.split('').join(' ')}` : 'Invite code'}>
              <Text style={row.inviteL}>Your invite code</Text>
              <Text style={[row.code, !code && { color: Dome.muted }]} numberOfLines={1}>
                {code == null ? 'Loading…' : code || 'Unavailable'}
              </Text>
            </TouchableOpacity>
            <View style={row.pills}>
              <PillButton label={copied ? 'Copied' : 'Copy'} icon={copied ? <Ionicons name="checkmark" size={16} color={Dome.success} /> : <CopyIcon />} onPress={copy} disabled={!code} />
              <PillButton label="Share" icon={<ShareIcon />} onPress={share} disabled={!code} />
              {!!card && <PillButton label="Coach card" onPress={() => setCardOpen(true)} />}
            </View>
          </DomeCard>

          <SectionHead title="Students" count={linkedStudents.length} />
          {linkedStudents.length === 0 ? (
            <Text style={row.note}>No students yet — share your code to get your first connection.</Text>
          ) : (
            <DomeCard style={row.list} contentStyle={row.listIn}>
              {linkedStudents.map((s, i) => {
                const waiting = isAwaitingVerification(s);
                return (
                  <LinkRow
                    key={s.id}
                    first={i === 0}
                    initials={initialsOf(s.name)}
                    role={waiting ? 'Awaiting verification' : `${stylesLabel(s.coachStyles || []) || 'Coached'} · Student`}
                    name={s.name || 'Student'}
                    muted={waiting}
                    onPress={() => editStudent(s)}
                  />
                );
              })}
            </DomeCard>
          )}

          <SectionHead title="Couples" count={couples == null ? null : linkedCouples.length} />
          {couples == null ? null : linkedCouples.length === 0 ? (
            <Text style={row.note}>No couples yet. When a couple picks you as their couple coach, they’ll appear here.</Text>
          ) : (
            <DomeCard style={row.list} contentStyle={row.listIn}>
              {linkedCouples.map((c, i) => (
                <LinkRow
                  key={c.coupleId}
                  first={i === 0}
                  initials={`${c.dancerA?.name?.[0] || '?'}${c.dancerB?.name?.[0] || '?'}`.toUpperCase()}
                  role={`${stylesLabel(coupleStyles(c)) || 'Coached'} · Couple`}
                  name={`${c.dancerA?.name || 'Dancer'} & ${c.dancerB?.name || 'Dancer'}`}
                  onPress={() => editCouple(c)}
                />
              ))}
            </DomeCard>
          )}
        </ScrollView>

      {/* The code, big, with Share and Copy. */}
      <BottomSheet visible={codeOpen} onClose={() => setCodeOpen(false)} sheetStyle={em.sheet} overlayColor={SHEET_OVERLAY}>
        <SheetSurface />
        <View style={em.handle} />
        <Text style={em.title}>Your invite code</Text>
        <Text style={em.code} selectable numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>{code || '——'}</Text>
        <Text style={em.note}>
          Students enter this code in their app to connect with you and get their focus points after every class.
        </Text>
        <GoldButton label="Share with a student" icon={<Ionicons name="share-outline" size={17} color={Dome.onGold} />}
          onPress={share} disabled={!code} height={58} full textStyle={{ fontSize: 18 }} />
        <GhostButton label={copied ? 'Copied' : 'Copy code'} icon={copied ? <Ionicons name="checkmark" size={16} color={Dome.success} /> : <CopyIcon />}
          onPress={copy} disabled={!code} height={56} full style={{ marginTop: 10, borderColor: 'rgba(255,255,255,0.42)' }} />
        <TouchableOpacity style={em.cancelBtn} onPress={() => setCodeOpen(false)} activeOpacity={0.7}>
          <Text style={em.cancelBtnText}>Close</Text>
        </TouchableOpacity>
      </BottomSheet>

      <LinkEditSheet target={edit} onClose={() => setEdit(null)} onDone={onEdited} />

      <CoachCardModal visible={cardOpen} onClose={() => setCardOpen(false)} name={user?.name} card={card} observed={observed} />
    </View>
  );
}

// DX-Coach-Invite (cards +1 for the kit's rim).
const row = StyleSheet.create({
  head: { paddingTop: 26, paddingHorizontal: 22 },
  h1: { fontFamily: Fonts.medium, fontSize: 29, lineHeight: 34, letterSpacing: -0.3, color: Dome.fg1 },
  lead: { marginTop: 10, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, color: Dome.link },
  invite: { marginTop: 22, marginHorizontal: 16 },
  inviteIn: { paddingTop: 19, paddingRight: 19, paddingBottom: 19, paddingLeft: 23, gap: 14 },
  inviteL: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  code: { marginTop: 2, fontFamily: Fonts.medium, fontSize: 22, lineHeight: 27, letterSpacing: 2, color: Dome.fg1 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 14, paddingRight: 18 },
  pillT: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1 },
  sh: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingTop: 26, paddingHorizontal: 22, paddingBottom: 10 },
  shT: { fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1 },
  shN: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
  list: { marginHorizontal: 16 },
  listIn: { paddingVertical: 5 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 13, paddingLeft: 21, paddingRight: 17 },
  line: { height: 1, marginLeft: 75, backgroundColor: 'rgba(255,255,255,0.10)' },
  name: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  nameMuted: { color: Dome.muted },
  role: { marginTop: 2, fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  editT: { fontFamily: Fonts.regular, fontSize: 14, color: Dome.link },
  note: { paddingHorizontal: 22, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2 },
});

// The link sheet's fields.
const ed = StyleSheet.create({
  field: { marginBottom: 18 },
  label: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, paddingLeft: 4, marginBottom: 6 },
  value: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1, paddingLeft: 4 },
  pillRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 6, height: 44, paddingHorizontal: 18, borderRadius: 22,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', backgroundColor: 'rgba(255,255,255,0.04)',
  },
  pillOn: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  pillT: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
  pillTOn: { fontFamily: Fonts.semiBold, color: '#000000' },
  hint: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 19, color: Dome.fg2, marginTop: 8, paddingLeft: 4 },
  err: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 19, color: Dome.danger, textAlign: 'center', marginBottom: 12 },
  remove: { height: 48, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  removeT: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.danger },
});

// The sheets (DC-Approval surface).
const em = StyleSheet.create({
  sheet: { ...sheetFrame, paddingHorizontal: 20 },
  handle: { width: 40, height: 4, backgroundColor: 'rgba(255,255,255,0.3)', borderRadius: 2, alignSelf: 'center', marginBottom: 18 },
  title: { fontFamily: Fonts.medium, fontSize: 18, lineHeight: 22, color: Dome.fg1, marginBottom: 18, textAlign: 'center' },
  code: { fontFamily: Fonts.medium, fontSize: 38, letterSpacing: 5, color: Dome.fg1, textAlign: 'center' },
  note: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21, color: Dome.fg2, textAlign: 'center', marginTop: 10, marginBottom: 22 },
  cancelBtn: { height: 44, alignItems: 'center', justifyContent: 'center', marginTop: 6, marginBottom: -14 },
  cancelBtnText: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
});
