// Coach ▸ Settings (Dome redesign, artboard DN-Settings-Coach) — the student's
// Stats ▸ Settings, for a coach: the same cards, rows and sheets. Account (photo, name, email), what they teach and
// where, notification delivery, and log out.

import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, Alert } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Path, Circle } from 'react-native-svg';
import { Fonts } from '../../theme';
import { Dome, DomeText } from '../../theme/dome';
import { DomeBackground, DomeCard, Glass, BackPill, GoldButton, useDomeTop } from '../../components/dome';
import { ArrowUpRight } from '../../components/dome/icons';
import { useCoachData } from '../../context/CoachDataContext';
import { useDjiSync } from '../../context/DjiSyncContext';
import { saveUserProfile } from '../../storage/storage';
import { changeCoachStudio, getMyStudioSharing, setMyStudioSharing } from '../../storage/coachStorage';
import { getMyCouples } from '../../storage/coupleStorage';
import HoldToConfirm from '../../components/HoldToConfirm';
import { logOutCoachWithChecks } from '../../services/logout';
import AccountSheet from '../../components/AccountSheet';
import BottomSheet from '../../components/BottomSheet';
import StudioPicker from '../../components/StudioPicker';
import { HEALTH_CONSENT, healthConsentState, giveHealthConsent, withdrawHealthConsent } from '../../services/healthConsent';
import { isLa367Enabled } from '../../services/la367';
import { supabase } from '../../services/supabase/client';

// The app's version, under Log out: version, build and the OTA update in use.
import { appVersionLine } from '../../utils/appVersion';

// The style sheet's choices (as Stats ▸ Settings).
// What the studio's dashboard (www.useinbetween.com/studio) sees of your students.
const SHARING_CHOICES = [
  {
    key: 'private',
    label: 'Numbers only',
    sub: 'Your studio sees how many students you have and how they are doing overall. No names, no lesson dates.',
  },
  {
    key: 'shares_details',
    label: 'Names and progress',
    sub: 'Your studio sees each student’s name, readiness, lessons and the topics you work on. Never recordings, transcripts or your notes.',
  },
];
const SHARING_LABEL = { private: 'Numbers only', shares_details: 'Names and progress' };

const STYLE_CHOICES = [
  { key: 'Latin', label: 'Latin', sub: 'Cha-cha, samba, rumba, paso doble, jive' },
  { key: 'Ballroom', label: 'Ballroom', sub: 'Waltz, tango, Viennese waltz, foxtrot, quickstep' },
  { key: 'Latin & Ballroom', label: 'Both', sub: 'Ten dance. Switch between them on any screen.' },
];

export default function CoachSettingsScreen({ navigation, route }) {
  const { user, students, refresh } = useCoachData();
  const djiPhase = useDjiSync()?.phase;
  const top = useDomeTop();
  const [accountOpen, setAccountOpen] = useState(false);
  const [sheet, setSheet] = useState(null);          // 'style' | 'studio' | 'studioConfirm' | 'sharing' | null
  const [editStyle, setEditStyle] = useState('');
  const [editStudio, setEditStudio] = useState(null);
  const [saving, setSaving] = useState(false);

  const [couplesCount, setCouplesCount] = useState(null); // null until read
  const [studioError, setStudioError] = useState('');
  // LA367 Bluetooth mic (test accounts only): read from the auth user (email + metadata).
  const [authUser, setAuthUser] = useState(null);
  useEffect(() => { supabase.auth.getUser().then(({ data }) => setAuthUser(data?.user ?? null), () => {}); }, []);
  const la367On = isLa367Enabled(authUser);

  // The studio dashboard's view of this coach: read on open and after a studio change.
  const [sharing, setSharing] = useState(null);
  const [editSharing, setEditSharing] = useState('private');
  const [sharingError, setSharingError] = useState('');
  const studioId = user?.studio?.id || null;
  useEffect(() => {
    let live = true;
    if (!studioId) { setSharing(null); return undefined; }
    getMyStudioSharing().then((v) => { if (live) setSharing(v); }).catch(() => {});
    return () => { live = false; };
  }, [studioId]);
  function openSharing() {
    setEditSharing(sharing || 'private');
    setSharingError('');
    setSheet('sharing');
  }
  async function saveSharing() {
    if (saving) return;
    if (editSharing === (sharing || 'private')) { setSheet(null); return; }
    setSaving(true);
    setSharingError('');
    try {
      setSharing(await setMyStudioSharing(editSharing));
      setSheet(null);
    } catch (e) {
      setSharingError(e.message || 'Nothing was changed. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  }

  // The coach's own health-data permission. Withdrawing it stops them starting
  // a lesson at all — their voice is on every recording they make — and deletes
  // nothing: deletion is a separate request.
  const healthState = healthConsentState(user);
  function toggleHealthConsent() {
    if (!user?.id) return;
    if (healthState === 'withdrawn') {
      Alert.alert('Allow this again?', HEALTH_CONSENT, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'I consent', onPress: async () => { await giveHealthConsent(user.id); refresh(); } },
      ]);
      return;
    }
    Alert.alert(
      'Withdraw this permission?',
      'You stop being able to record lessons from now on. What has already been recorded stays until you ask us to delete it — that is a separate request.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Withdraw', style: 'destructive', onPress: async () => { await withdrawHealthConsent(user.id); refresh(); } },
      ],
    );
  }

  function openStyle() { setEditStyle(user?.dance_style || ''); setSheet('style'); }
  function openStudio() {
    setEditStudio(user?.studio || null);
    setStudioError('');
    setSheet('studio');
    setCouplesCount(null);
    getMyCouples().then((c) => setCouplesCount((c || []).length)).catch(() => {});
  }

  // Changing studio ends the links with current students and couples, so it
  // asks first (hold 3 s); with nobody linked it just saves. Couples not read
  // yet count as maybe linked.
  const linkedCount = students.length + (couplesCount ?? 1);
  function saveStudio() {
    const next = editStudio?.id || null;
    if (next === (user?.studio?.id || null)) { setSheet(null); return; }
    if (linkedCount === 0) { confirmStudio(); return; }
    setStudioError('');
    setSheet('studioConfirm');
  }
  async function confirmStudio() {
    if (saving) return;
    setSaving(true);
    setStudioError('');
    try {
      await changeCoachStudio(editStudio?.id || null);
      await refresh();
      setSheet(null);
    } catch (e) {
      setStudioError(e.message || 'Nothing was changed. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  }
  // Home's "Add your studio" lands straight on the studio sheet.
  useEffect(() => {
    if (route?.params?.open !== 'studio') return undefined;
    navigation.setParams({ open: undefined });
    const t = setTimeout(openStudio, 350); // once the screen has slid in
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route?.params?.open]);

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const linkedLabel = couplesCount == null
    ? 'current students and couples'
    : [
      students.length ? plural(students.length, 'student') : null,
      couplesCount ? plural(couplesCount, 'couple') : null,
    ].filter(Boolean).join(' and ');

  async function save(patch) {
    if (saving) return;
    setSaving(true);
    try {
      await saveUserProfile(patch);
      await refresh();
      setSheet(null);
    } catch {
      Alert.alert('Could not save', 'Nothing was changed. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  }

  const initial = (user?.name || '').trim()[0]?.toUpperCase() || 'C';
  const version = appVersionLine();

  return (
    <View style={{ flex: 1, backgroundColor: Dome.bg }}>
      <DomeBackground />
      <View style={{ flex: 1, paddingTop: top }}>
        <View style={st.topRow}>
          <BackPill label="Back" onPress={() => navigation.goBack()} />
        </View>

        <ScrollView contentContainerStyle={st.scroll} showsVerticalScrollIndicator={false}>
          {/* Account — name, email and photo, the sheet the avatar opens. */}
          <TouchableOpacity
            style={st.account}
            onPress={() => setAccountOpen(true)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`Account: ${user?.name || 'your account'}${user?.email ? `, ${user.email}` : ''}. Edit name, email and photo`}
          >
            {user?.avatar_url ? (
              <Image source={{ uri: user.avatar_url }} style={st.accountPhoto} />
            ) : (
              <Glass radius={30} style={st.accountPhoto}>
                <Text style={st.accountInitial}>{initial}</Text>
              </Glass>
            )}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={st.accountName} numberOfLines={2}>{user?.name || 'Account'}</Text>
              <Text style={st.accountSub} numberOfLines={1}>{user?.email || 'Name, email and photo'}</Text>
            </View>
            <Glass radius={20} style={st.editPill}>
              <LineIcon size={15} strokeWidth={2} d="M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 3L8 18.5zM14.5 6l3 3" />
              <Text style={st.editPillTxt}>Edit</Text>
            </Glass>
          </TouchableOpacity>

          <Group>
            <SettingRow icon="style" label="Dance style" value={user?.dance_style} onPress={openStyle} />
            <SettingRow icon="studio" label="Dance studio" value={user?.studio?.name} onPress={openStudio} />
            {studioId ? (
              <SettingRow icon="eye" label="Studio dashboard" value={SHARING_LABEL[sharing] || SHARING_LABEL.private} onPress={openSharing} />
            ) : null}
          </Group>

          <Group>
            <SettingRow icon="bell" label="Notifications" value="Delivery and quiet hours"
              onPress={() => navigation.navigate('NotificationSettings', { coach: true })} />
            {la367On ? (
              <SettingRow icon="mic" label="My clip" value={authUser?.user_metadata?.la367 ? 'Set up' : 'Not set up'}
                onPress={() => navigation.navigate('La367')} />
            ) : null}
            <SettingRow
              icon="heart"
              label="Health data in lessons"
              value={healthState === 'withdrawn' ? 'Withdrawn' : healthState === 'given' ? 'Given' : 'Not given'}
              onPress={toggleHealthConsent}
            />
          </Group>

          <View style={{ flex: 1, minHeight: 28 }} />
          <TouchableOpacity
            style={st.logoutBtn}
            onPress={() => logOutCoachWithChecks({ djiUploading: djiPhase === 'syncing' })}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <Text style={st.logoutText}>Log out</Text>
          </TouchableOpacity>
          {version ? <Text style={st.version} selectable>{version}</Text> : null}
        </ScrollView>
      </View>

      <AccountSheet dome visible={accountOpen} onClose={() => { setAccountOpen(false); refresh(); }} onSaved={() => refresh()} />

      <BottomSheet visible={!!sheet} onClose={() => setSheet(null)} sheetStyle={em.sheet} avoidKeyboard dome>
        <View style={em.handle} />
        {sheet === 'style' && (
          <>
            <Text style={em.h1}>Dance style</Text>
            <Text style={em.lead}>Your students’ numbers follow the style you pick.</Text>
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
            <GoldButton label={saving ? 'Saving…' : 'Save'} full height={58} onPress={() => save({ dance_style: editStyle })} disabled={saving || !editStyle} />
          </>
        )}
        {sheet === 'studio' && (
          <>
            <Text style={em.h1}>Dance studio</Text>
            <Text style={em.lead}>Your studio decides which group lessons and students you see.</Text>
            <View style={[em.field, { marginTop: 22 }]}>
              <Text style={em.fieldLabel}>Main studio</Text>
              <StudioPicker value={editStudio} onChange={setEditStudio} allowCreate dome />
            </View>
            {!!studioError && <Text style={em.error}>{studioError}</Text>}
            <GoldButton label={saving ? 'Saving…' : 'Save'} full height={58} onPress={saveStudio} disabled={saving} />
          </>
        )}
        {sheet === 'sharing' && (
          <>
            <Text style={em.h1}>Studio dashboard</Text>
            <Text style={em.lead}>
              {user?.studio?.name || 'Your studio'} can follow how the studio is doing. You choose what it sees of your students.
            </Text>
            <View style={em.radios} accessibilityRole="radiogroup">
              {SHARING_CHOICES.map((c) => {
                const on = editSharing === c.key;
                return (
                  <DomeCard
                    key={c.key}
                    tone={on ? 'warm' : 'cool'}
                    radius={26}
                    style={[em.radio, on && em.radioOn]}
                    contentStyle={em.radioIn}
                    onPress={() => setEditSharing(c.key)}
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
            <Text style={[em.holdHint, { marginTop: -8, marginBottom: 18 }]}>Change it at any time. Moving to another studio sets it back to Numbers only.</Text>
            {!!sharingError && <Text style={em.error}>{sharingError}</Text>}
            <GoldButton label={saving ? 'Saving…' : 'Save'} full height={58} onPress={saveSharing} disabled={saving} />
          </>
        )}
        {sheet === 'studioConfirm' && (
          <>
            <Text style={em.h1}>Change studio?</Text>
            <Text style={[em.lead, { marginBottom: 22 }]}>
              Moving to {editStudio?.name || 'no studio'} removes your links with your {linkedLabel}.
              They’ll need your invite code to link to you again.
            </Text>
            {!!studioError && <Text style={em.error}>{studioError}</Text>}
            <HoldToConfirm
              label="Hold to change studio"
              busyLabel="Changing studio…"
              busy={saving}
              onConfirm={confirmStudio}
            />
            <Text style={em.holdHint}>Press and hold for 3 seconds.</Text>
          </>
        )}
        <TouchableOpacity style={em.cancelBtn} onPress={() => setSheet(null)} activeOpacity={0.7} accessibilityRole="button">
          <Text style={em.cancelBtnText}>Cancel</Text>
        </TouchableOpacity>
      </BottomSheet>
    </View>
  );
}

// The designs' own line icons (19pt, 1.9 stroke).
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
  studio: <LineIcon d="M4.2 10.4L12 3.8l7.8 6.6v8.3a1.6 1.6 0 0 1-1.6 1.6H5.8a1.6 1.6 0 0 1-1.6-1.6zM9.5 20.3v-5.6h5v5.6" />,
  bell: <LineIcon d="M6 9a6 6 0 1 1 12 0c0 6.5 2.5 8 2.5 8h-17S6 15.5 6 9ZM10 20.5a2.2 2.2 0 0 0 4 0" />,
  mic: <LineIcon d="M12 3.5a2.8 2.8 0 0 1 2.8 2.8v5.4a2.8 2.8 0 0 1-5.6 0V6.3A2.8 2.8 0 0 1 12 3.5zM6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3.5" />,
  eye: <LineIcon d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"><Circle cx="12" cy="12" r="2.8" /></LineIcon>,
  heart: <LineIcon d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z" />,
};

// One card of rows, a hairline between them starting after the icon.
function Group({ children }) {
  const items = React.Children.toArray(children);
  return (
    <DomeCard tone="cool" style={st.group} contentStyle={st.groupIn}>
      {items.map((c, i) => (
        <React.Fragment key={c.key ?? i}>
          {i > 0 ? <View style={st.line} /> : null}
          {c}
        </React.Fragment>
      ))}
    </DomeCard>
  );
}

// A row: icon disc, label, value, the round open mark.
function SettingRow({ icon, label, value, onPress }) {
  return (
    <TouchableOpacity
      style={st.row}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}: ${value}` : label}
    >
      <View style={st.icon}>{ICONS[icon]}</View>
      <Text style={st.label} numberOfLines={2}>{label}</Text>
      <View style={st.right}>
        {!!value && <Text style={st.value} numberOfLines={1}>{value}</Text>}
        <View style={st.openMark}><ArrowUpRight size={12} /></View>
      </View>
    </TouchableOpacity>
  );
}

const st = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Dome.side, height: 44 },
  scroll: { flexGrow: 1, paddingBottom: 50 },

  account: { flexDirection: 'row', alignItems: 'center', gap: 13, marginTop: 28, marginBottom: 11, marginLeft: Dome.textSide, marginRight: Dome.side, minHeight: 60 },
  accountPhoto: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  accountInitial: { fontFamily: Fonts.medium, fontSize: 20, color: Dome.fg1 },
  accountName: { fontFamily: Fonts.medium, fontSize: 23, lineHeight: 27, letterSpacing: -0.3, color: Dome.fg1, transform: [{ translateY: 1.5 }] },
  accountSub: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, color: Dome.fg2, marginTop: 2 },
  editPill: { height: 40, paddingLeft: 11, paddingRight: 14, flexDirection: 'row', alignItems: 'center', gap: 6 },
  editPillTxt: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1 },

  group: { marginHorizontal: Dome.side, marginTop: 12 },
  groupIn: { paddingTop: 3.85, paddingBottom: 5.75 }, // measured against the render
  line: { height: 1, marginLeft: 74, backgroundColor: Dome.hairline },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 65.7, paddingVertical: 11, paddingLeft: 20, paddingRight: 16 },
  icon: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: Dome.avatar,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center',
  },
  label: { flexShrink: 0, maxWidth: '72%', fontFamily: Fonts.regular, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  right: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 12 },
  value: { flexShrink: 1, textAlign: 'right', fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20, color: Dome.fg2 },
  openMark: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },

  logoutBtn: {
    marginHorizontal: Dome.side, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,107,94,0.05)', borderWidth: 1, borderColor: '#FF6B5E',
  },
  logoutText: { fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1 },
  version: { alignSelf: 'center', marginTop: 14, fontFamily: Fonts.regular, fontSize: 13, color: Dome.muted },
});

// The dark sheets of Stats ▸ Settings.
const em = StyleSheet.create({
  sheet: {
    backgroundColor: Dome.glassBottom,
    borderTopLeftRadius: Dome.radiusCard, borderTopRightRadius: Dome.radiusCard,
    borderWidth: 1, borderBottomWidth: 0, borderColor: Dome.border,
    paddingHorizontal: 22, paddingTop: 12, paddingBottom: 40,
  },
  handle: { width: 36, height: 4, backgroundColor: 'rgba(255,255,255,0.22)', borderRadius: 2, alignSelf: 'center', marginBottom: 22 },
  h1: { ...DomeText.h1, letterSpacing: -0.4, marginTop: 4 },
  lead: { ...DomeText.bodySecondary, fontSize: 16, lineHeight: 23, marginTop: 10 },
  field: { marginBottom: 18 },
  fieldLabel: { fontFamily: Fonts.medium, fontSize: 13.5, color: Dome.fg2, marginBottom: 8 },
  radios: { gap: 10, marginTop: 24, marginBottom: 22 },
  radio: { marginHorizontal: -6 },
  radioOn: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)' },
  radioIn: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 16, paddingLeft: 22, paddingRight: 18 },
  radioLabel: { fontFamily: Fonts.medium, fontSize: 17, lineHeight: 22, color: Dome.fg1 },
  radioSub: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 19, color: Dome.fg2, marginTop: 3 },
  tickOn: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  tickOff: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: Dome.muted },
  holdHint: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.fg3, textAlign: 'center', marginTop: 10 },
  error: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.danger, textAlign: 'center', marginBottom: 12 },
  cancelBtn: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  cancelBtnText: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.link },
});
