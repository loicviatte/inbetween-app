// The student's app, locked: a coach indicated this student may be under 18
// and they came without a parent. Three ways out — the coach looks again,
// InBetween checks a proof of age, or a parent approves. AgeCheckGate shows
// this instead of the app and lifts it on its own once the account unlocks.
// It never says which coach, or anything the coach wrote.

import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, ScrollView, KeyboardAvoidingView, Platform, ActivityIndicator, AppState,
} from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Circle } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { Fonts } from '../theme';
import { Dome } from '../theme/dome';
import { DomeBackground, DomeCard, Glass, GlassIconButton, GoldButton, GhostButton, useDomeTop } from '../components/dome';
import { ArrowUpRight, ChevronLeft } from '../components/dome/icons';
import { supabase } from '../services/supabase/client';
import { clearPushToken } from '../services/notifications';
import { clearUserCaches } from '../storage/userCaches';
import PhoneField, { TextField } from '../components/PhoneField';
import { DEFAULT_COUNTRY, toE164 } from '../utils/phone';
import {
  getAgeCheckStatus, requestCoachReview, submitProofOfAge, inviteParentForMe, resendParentInvite,
} from '../services/ageCheck';
import { markFirstScreenReady } from '../utils/firstPaint';

const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const haptic = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

// devStage: DEV-only design review (rendered from RegisterScreen): opens that
// stage and never calls the server.
export default function AgeCheckScreen({ devStage } = {}) {
  const dev = __DEV__ && devStage ? devStage : null;
  const [stage, setStage] = useState(dev || 'loading');   // loading | choose | proof | proofPreview | parentForm | parentSent
  const [photo, setPhoto] = useState(null);         // { uri, base64, mimeType, fromCamera } before it's sent
  const [info, setInfo] = useState(null);
  const [parent, setParent] = useState({ first: '', email: '', phone: '', country: DEFAULT_COUNTRY });
  const [busy, setBusy] = useState(null);           // which action is running
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await getAgeCheckStatus();
      setInfo(r);
      return r;
    } catch { return null; }
  }, []);

  useEffect(() => {
    markFirstScreenReady();   // this is the first screen: let the launch logo go
    if (dev) return undefined;
    load().then(() => setStage('choose'));
    const t = setInterval(load, 15000);
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') load(); });
    return () => { clearInterval(t); sub.remove(); };
  }, [load, dev]);

  function go(next) { haptic(); setError(''); setNote(''); setStage(next); }

  async function askCoach() {
    if (busy) return;
    haptic();
    setBusy('coach'); setError(''); setNote('');
    try {
      await requestCoachReview();
      await load();
      setNote('Your coach has been asked to take another look.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  // Take or pick the photo, then look at it before it goes anywhere.
  async function pickProof(fromCamera) {
    if (busy) return;
    haptic();
    setError(''); setNote('');
    const perm = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (perm.status !== 'granted') {
      setError(fromCamera ? 'Allow camera access in Settings to take the photo.' : 'Allow photo access in Settings to choose the photo.');
      return;
    }
    const opts = { mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.7, base64: true, exif: false };
    const result = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (result.canceled || !result.assets?.[0]?.base64) return;
    const a = result.assets[0];
    setPhoto({ uri: a.uri, base64: a.base64, mimeType: a.mimeType || 'image/jpeg', fromCamera });
    setStage('proofPreview');
  }

  async function sendProof() {
    if (busy || !photo) return;
    haptic();
    setBusy('proof'); setError(''); setNote('');
    try {
      await submitProofOfAge({ base64: photo.base64, mimeType: photo.mimeType });
      setPhoto(null);
      await load();
      setStage('choose');
      setNote('Sent. We’ll check it shortly, then delete it.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function inviteParent() {
    if (busy) return;
    const phone = toE164(parent.country, parent.phone);
    if (!parent.first.trim()) return setError('Add your parent’s first name.');
    if (!EMAIL_OK.test(parent.email.trim())) return setError('That email doesn’t look right.');
    if (!/^\+[0-9]{8,15}$/.test(phone)) return setError('Check the mobile number.');
    setBusy('parent'); setError(''); setNote('');
    try {
      await inviteParentForMe({ parentFirstName: parent.first.trim(), parentEmail: parent.email.trim(), parentPhone: phone });
      await load();
      setStage('parentSent');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function resend() {
    if (busy) return;
    setBusy('resend'); setError(''); setNote('');
    try {
      await resendParentInvite();
      await load();
      setNote('Sent again.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function logOut() {
    haptic();
    const { data: { session } } = await supabase.auth.getSession();
    await clearPushToken(session?.user?.id);
    await clearUserCaches();
    await supabase.auth.signOut({ scope: 'local' });
  }

  const domeTop = useDomeTop();

  if (stage === 'loading') {
    return (
      <View style={[styles.page, styles.center]}>
        <DomeBackground />
        <ActivityIndicator color={Dome.fg1} />
      </View>
    );
  }

  const invite = info?.invite;
  const coachDesc = info?.coachReview === 'pending' ? 'Asked · waiting for your coach' : 'They’ll take another look.';
  // One proof only: once it's sent, the option just says where it stands.
  const proofSent = !!info?.proofReview;
  const proofDesc = info?.proofReview === 'pending' ? 'Sent · we’re checking it'
    : info?.proofReview === 'rejected' ? 'Checked · we’ve emailed you about it'
    : 'Only your date of birth is needed.';
  const parentDesc = invite ? `Invitation sent to ${invite.parentFirstName || 'your parent'}` : 'A parent approves your account.';

  const back = () => { setPhoto(null); go(stage === 'proofPreview' ? 'proof' : 'choose'); };
  const showCoach = info?.coachReview !== 'rejected';

  return (
    <View style={styles.page}>
      <DomeBackground />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={[styles.kv, { paddingTop: domeTop }]}>
        {/* KeyboardAvoidingView owns its paddingBottom: the 44pt sits inside. */}
        <View style={styles.col}>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollIn} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {stage === 'choose' ? (
              <>
                <View style={styles.topBar} />
                <View style={styles.medalWrap}>
                  <Glass radius={32} style={styles.medal}>
                    <Svg width={28} height={28} viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
                      <Path d="M12 3l7.5 2.8v5.4c0 4.6-3.1 8.1-7.5 9.8-4.4-1.7-7.5-5.2-7.5-9.8V5.8z" />
                      <Path d="M9 12l2.2 2.2L15.2 10" />
                    </Svg>
                  </Glass>
                </View>
              </>
            ) : (
              <View style={styles.topBar}>
                <GlassIconButton iconNode={<ChevronLeft size={18} color={Dome.fg1} />} label="Back" onPress={back} />
              </View>
            )}

            {stage === 'choose' && (
              <>
                <View style={styles.head}>
                  <Text style={styles.h1}>We need to confirm your age</Text>
                  <Text style={styles.sub}>Our safety checks flagged that you may be under 18.</Text>
                </View>
                <DomeCard tone="cool" style={styles.card} contentStyle={styles.cardIn}>
                  {/* Once the coach has looked again and kept their answer, only the
                      other two ways are left. */}
                  {showCoach && (
                    <Option
                      title="Ask your coach to review"
                      desc={coachDesc}
                      waiting={info?.coachReview === 'pending'}
                      busy={busy === 'coach'}
                      onPress={info?.coachReview === 'pending' ? undefined : askCoach}
                    />
                  )}
                  {showCoach && <View style={styles.rowLine} />}
                  <Option
                    title="Send us proof of age"
                    desc={proofDesc}
                    waiting={proofSent}
                    onPress={proofSent ? undefined : () => go('proof')}
                  />
                  <View style={styles.rowLine} />
                  <Option
                    title="I’m under 18"
                    desc={parentDesc}
                    waiting={!!invite}
                    onPress={() => go(invite ? 'parentSent' : 'parentForm')}
                  />
                </DomeCard>
              </>
            )}

            {stage === 'proof' && (
              <>
                <View style={styles.head}>
                  <Text style={styles.h1}>Send proof of age</Text>
                  <Text style={styles.sub}>A passport, ID card or driving licence. We read your date of birth and delete the picture.</Text>
                </View>
                <View style={styles.tiles}>
                  <Tile icon="camera" title="Take a photo" desc="Use your camera" onPress={() => pickProof(true)} disabled={!!busy} />
                  <Tile icon="file" title="Choose a file" desc="From your phone" onPress={() => pickProof(false)} disabled={!!busy} />
                </View>
                <Text style={styles.note}>Checked by a person, usually within a day.</Text>
              </>
            )}

            {stage === 'proofPreview' && photo && (
              <>
                <View style={styles.head}>
                  <Text style={styles.h1}>Can you read your date of birth?</Text>
                  <Text style={styles.sub}>Check it’s sharp and nothing else you’d rather keep private is showing.</Text>
                </View>
                <View style={styles.previewWrap}>
                  <Image source={{ uri: photo.uri }} style={styles.preview} contentFit="contain" accessibilityLabel="Your photo" />
                </View>
              </>
            )}

            {stage === 'parentForm' && (
              <>
                <View style={styles.head}>
                  <Text style={styles.h1}>Who’s your parent or guardian?</Text>
                  <Text style={styles.sub}>We’ll email them a link and text them a code. Once they approve, your account unlocks.</Text>
                </View>
                <View style={styles.fields}>
                  <TextField dome label="Parent’s first name" value={parent.first} onChange={(t) => setParent({ ...parent, first: t })}
                    placeholder="Sarah" autoCapitalize="words" />
                  <TextField dome label="Parent’s email" value={parent.email} onChange={(t) => setParent({ ...parent, email: t })}
                    placeholder="sarah@email.com" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" />
                  <PhoneField dome label="Parent’s mobile number" country={parent.country}
                    onCountry={(iso) => setParent({ ...parent, country: iso })}
                    value={parent.phone} onChange={(t) => setParent({ ...parent, phone: t })} />
                </View>
              </>
            )}

            {stage === 'parentSent' && (
              <>
                <View style={styles.head}>
                  <Text style={styles.h1}>Invitation sent to {invite?.parentFirstName || 'your parent'}</Text>
                  <Text style={styles.sub}>
                    We emailed <Text style={styles.strong}>{invite?.maskedEmail}</Text>{invite?.maskedPhone ? ' and texted them' : ''}. Once they approve, your account unlocks by itself.
                  </Text>
                </View>
                {invite?.status === 'expired' && <Text style={styles.err}>This invitation has expired. Send it again.</Text>}
                <View style={styles.acts}>
                  <GhostButton label={busy === 'resend' ? 'Sending…' : 'Send it again'} onPress={resend} height={44} />
                  <GhostButton label="Correct their details" onPress={() => go('parentForm')} height={44} />
                </View>
              </>
            )}

            {!!note && <Text style={styles.note}>{note}</Text>}
            {!!error && <Text style={styles.err}>{error}</Text>}
          </ScrollView>
          <ScrollFade />

          <View style={styles.foot}>
            {stage === 'proof' && (
              // The picker opens from the tiles; Send waits for a photo.
              <Cta label="Send" disabled onPress={() => {}} />
            )}
            {stage === 'proofPreview' && (
              <>
                <Cta label="Send" onPress={sendProof} disabled={!!busy} loading={busy === 'proof'} />
                <TouchableOpacity style={styles.link} onPress={() => pickProof(!!photo?.fromCamera)} disabled={!!busy} accessibilityRole="button">
                  <Text style={styles.linkT}>{photo?.fromCamera ? 'Retake' : 'Choose another'}</Text>
                </TouchableOpacity>
              </>
            )}
            {stage === 'parentForm' && (
              <Cta label="Send invitation" onPress={inviteParent} disabled={!!busy} loading={busy === 'parent'} />
            )}
            {stage === 'choose' && (
              <TouchableOpacity style={styles.link} onPress={logOut} accessibilityRole="button">
                <Text style={styles.linkT}>Log out</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

// A row of the choices card (DO-AgeCheck): title, line under it, ↗ in a round.
function Option({ title, desc, onPress, busy, waiting }) {
  return (
    <TouchableOpacity style={styles.option} onPress={onPress} disabled={!onPress || busy}
      activeOpacity={0.7} accessibilityRole="button">
      <View style={styles.optionBody}>
        <Text style={styles.optionT}>{title}</Text>
        <Text style={[styles.optionD, waiting && styles.optionDWaiting]}>{desc}</Text>
      </View>
      {busy ? (
        <View style={styles.go}><ActivityIndicator size="small" color={Dome.fg1} /></View>
      ) : (
        <View style={[styles.go, !onPress && styles.goOff]}><ArrowUpRight size={12} color={Dome.fg1} /></View>
      )}
    </TouchableOpacity>
  );
}

// DX-ProofAge's half-width choice card: an icon round, a title, a line.
function Tile({ icon, title, desc, onPress, disabled }) {
  return (
    <DomeCard tone="cool" radius={26} style={styles.tile} contentStyle={styles.tileIn} onPress={onPress} disabled={disabled} accessibilityLabel={title}>
      <View style={styles.tileIcon}>
        <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
          {icon === 'camera' ? (
            <>
              <Path d="M4 8.5h3l1.5-2.5h7L17 8.5h3v10H4z" />
              <Circle cx="12" cy="13" r="3.2" />
            </>
          ) : (
            <>
              <Path d="M6.5 3.5h8l4 4v11a2 2 0 0 1-2 2h-10a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z" />
              <Path d="M14.5 3.5v4h4" />
            </>
          )}
        </Svg>
      </View>
      <View>
        <Text style={styles.tileT}>{title}</Text>
        <Text style={styles.tileD}>{desc}</Text>
      </View>
    </DomeCard>
  );
}

// The one gold action at the foot (58pt, 18pt label).
function Cta({ label, onPress, disabled, loading }) {
  return (
    <View style={styles.ctaShadow}>
      <GoldButton
        label={loading ? '' : label}
        icon={loading ? <ActivityIndicator color={Dome.onGold} /> : null}
        onPress={onPress}
        disabled={disabled}
        height={58}
        full
        textStyle={styles.ctaText}
        accessibilityLabel={label}
      />
    </View>
  );
}

// The artboards fade the last 22pt of the scrolling area into the ground.
function ScrollFade() {
  return (
    <View pointerEvents="none" style={styles.fadeWrap}>
      <LinearGradient colors={['rgba(5,7,11,0)', Dome.bg]} style={styles.fade} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Dome.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  kv: { flex: 1 },
  col: { flex: 1, paddingBottom: 44 },
  scroll: { flex: 1 },
  scrollIn: { flexGrow: 1, paddingBottom: 22 },
  fadeWrap: { height: 0, zIndex: 2 },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 22 },

  topBar: { height: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: Dome.side },
  medalWrap: { paddingTop: 60, paddingHorizontal: Dome.textSide },
  medal: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center' },

  head: { paddingTop: 26, paddingHorizontal: Dome.textSide },
  h1: { fontFamily: Fonts.medium, fontSize: 29, lineHeight: 34, letterSpacing: -0.4, color: Dome.fg1 },
  sub: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 23, color: Dome.fg2, marginTop: 10 },
  strong: { fontFamily: Fonts.medium, color: Dome.fg1 },

  card: { marginTop: 24, marginHorizontal: Dome.side },
  cardIn: { paddingVertical: 5 },
  rowLine: { height: 1, marginLeft: 23, backgroundColor: Dome.hairline },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 15, paddingLeft: 23, paddingRight: 17 },
  optionBody: { flex: 1, minWidth: 0 },
  optionT: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  optionD: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, marginTop: 2 },
  optionDWaiting: { fontFamily: Fonts.medium, color: Dome.gold },
  go: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
  goOff: { opacity: 0.35 },

  tiles: { flexDirection: 'row', gap: 10, paddingTop: 26, paddingHorizontal: Dome.side },
  tile: { flex: 1 },
  tileIn: { paddingVertical: 19, paddingHorizontal: 17, gap: 14, alignItems: 'flex-start' },
  tileIcon: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: Dome.avatar,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center',
  },
  tileT: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 20, color: Dome.fg1 },
  tileD: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 17, color: Dome.fg2, marginTop: 2 },

  previewWrap: { paddingTop: 24, paddingHorizontal: Dome.side },
  preview: { width: '100%', height: 300, borderRadius: 26, backgroundColor: '#000000' },
  fields: { gap: 16, paddingTop: 28, paddingHorizontal: Dome.side },
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingTop: 24, paddingHorizontal: Dome.side },

  note: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 19, color: Dome.fg2, marginTop: 14, marginHorizontal: Dome.textSide },
  err: { fontFamily: Fonts.medium, fontSize: 13.5, lineHeight: 19, color: Dome.danger, marginTop: 14, marginHorizontal: Dome.textSide },

  foot: { gap: 6, paddingHorizontal: Dome.side },
  ctaShadow: { borderRadius: 29, shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 15, shadowOffset: { width: 0, height: 14 } },
  ctaText: { fontSize: 18, letterSpacing: 0 },
  link: { height: 44, alignItems: 'center', justifyContent: 'center' },
  linkT: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.fg1 },
});
