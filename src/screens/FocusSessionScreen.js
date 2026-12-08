import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Animated,
  ActivityIndicator,
  Modal,
  Pressable,
  TextInput,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  useWindowDimensions,
  LayoutAnimation,
  UIManager,
  Alert,
  Image,
} from 'react-native';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, {
  Defs,
  RadialGradient,
  LinearGradient as SvgLinearGradient,
  Stop,
  Circle as SvgCircle,
  Path as SvgPath,
  Rect as SvgRect,
  Line as SvgLine,
  Text as SvgText,
} from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Fonts } from '../theme';
import { Dome, DomeType, DomeText } from '../theme/dome';
import { DomeBackground, Glass, DomeCard, BackPill, GoldButton, GhostButton, useDomeTop } from '../components/dome';
import { PlayIcon } from '../components/dome/icons';

// Sessions shorter than this don't count as a real practice — the prompt
// asks the user to keep training or cancel outright.
const MIN_SESSION_SECONDS = 180; // 3 minutes
import { getFocusPointById, getClassInputsForFocus, getTrainingSessionsThisWeek, getTeacherContextForAI, askCoach } from '../storage/storage';
import { callClaudeChat } from '../services/ai/anthropic';
import { supabase } from '../services/supabase/client';
import { completeTrainingSession, getSessionLabel } from '../utils/algorithm';
import { acquireCoupleLock, heartbeatCoupleLock, releaseCoupleLock, completeCoupleTrainingSession, getCoupleFocusPointById, getCoupleLock } from '../storage/coupleStorage';
import {
  setActiveSession,
  getActiveSession,
  clearActiveSession,
  getSessionTimeLeft,
} from '../storage/activeSession';
import { dayLabel, longDate } from '../utils/dates';
import {
  startFocusPoint as laStartFocusPoint,
  updateFocusPoint as laUpdateFocusPoint,
  endFocusPoint as laEndFocusPoint,
} from 'live-activities';

// Whisper transcription via the server-side proxy at
// supabase/functions/whisper-transcribe. The OpenAI key never ships in the
// mobile bundle and every call gets logged into ai_call_logs for cost
// tracking on the admin dashboard.
async function transcribeAudio(uri) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('NO_AUTH_SESSION');
  const formData = new FormData();
  formData.append('file', { uri, type: 'audio/m4a', name: 'recording.m4a' });
  const url = `${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/whisper-transcribe`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}` },
    body: formData,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Whisper ${res.status}: ${body}`);
  }
  const data = await res.json();
  return data.text || '';
}

const DURATIONS = [5, 10, 15, 20, 25, 30, 45, 60, 90];

const FEELINGS = [
  { emoji: '😤', label: 'Hard' },
  { emoji: '😰', label: 'Struggled' },
  { emoji: '😐', label: 'Okay' },
  { emoji: '🙂', label: 'Good' },
  { emoji: '🔥', label: 'Great' },
];

function formatTime(seconds) {
  const m = Math.floor(seconds / 60).toString().padStart(2, '0');
  const s = (seconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

// ─── Session Skeleton Bones (renders INSIDE the focus card) ──────────────────

function SessionSkeletonBones() {
  const pulse = useRef(new Animated.Value(0.3)).current;
  useEffect(() => {
    // Hold the loop reference so we can stop it on unmount. Without this,
    // the animation keeps driving the native value (and any setState chains
    // attached to it) after the skeleton is replaced — every focus-session
    // open used to leak one of these.
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.8, duration: 800, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.3, duration: 800, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => { try { loop.stop(); } catch {} };
  }, []);

  const Bone = ({ width, height, radius = 8, style }) => (
    <View style={[{ width, height, borderRadius: radius, backgroundColor: 'rgba(255,255,255,0.08)' }, style]} />
  );

  return (
    <Animated.View style={{ opacity: pulse }}>
      <Bone width={80} height={12} radius={4} style={{ marginBottom: 14 }} />
      <Bone width="75%" height={26} radius={6} style={{ marginBottom: 10 }} />
      <Bone width="100%" height={14} radius={4} style={{ marginBottom: 6 }} />
      <Bone width="65%" height={14} radius={4} style={{ marginBottom: 16 }} />
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 4 }}>
        <Bone width={18} height={4} radius={2} />
        <Bone width={4} height={4} radius={2} />
        <Bone width={4} height={4} radius={2} />
      </View>
    </Animated.View>
  );
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const formatDate = (iso) => (iso ? dayLabel(iso) : '');

// ─── Class Input Detail Modal ─────────────────────────────────────────────────

function UrgencyDots({ value }) {
  return (
    <View style={modal.urgencyDots}>
      {[1, 2, 3, 4, 5].map((n) => (
        <View key={n} style={[modal.urgencyDot, n <= value && { backgroundColor: Dome.gold }]} />
      ))}
    </View>
  );
}

function ClassInputModal({ input, onClose }) {
  if (!input) return null;
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={modal.overlay} onPress={onClose}>
        <Pressable style={modal.sheet} onPress={() => {}}>
          <View style={modal.handle} />

          {/* Header */}
          <View style={modal.header}>
            <Text style={modal.date}>{formatDate(input.created_at)}</Text>
            <TouchableOpacity
              onPress={onClose}
              style={modal.closeBtn}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Glass radius={18} style={modal.closeGlass}>
                <Ionicons name="close" size={18} color={Dome.fg1} />
              </Glass>
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            {/* Your Notes */}
            <View style={modal.section}>
              <Text style={modal.sectionLabel}>Your notes</Text>

              {!!input.class_summary && (
                <View style={[modal.card, { marginBottom: 10 }]}>
                  <Text style={modal.cardInputLabel}>What you worked on</Text>
                  <Text style={modal.cardText}>{input.class_summary}</Text>
                </View>
              )}

              {!!input.practice_point_1 && (
                <View style={[modal.card, { marginBottom: input.practice_point_2 ? 10 : 0 }]}>
                  <Text style={modal.cardInputLabel}>To improve</Text>
                  <Text style={modal.cardText}>{input.practice_point_1}</Text>
                  {input.priority_score_1 != null && (
                    <View style={modal.urgencyRow}>
                      <Text style={modal.urgencyLabel}>Urgency</Text>
                      <UrgencyDots value={input.priority_score_1} />
                    </View>
                  )}
                </View>
              )}

              {!!input.practice_point_2 && (
                <View style={modal.card}>
                  <Text style={modal.cardInputLabel}>Also to improve</Text>
                  <Text style={modal.cardText}>{input.practice_point_2}</Text>
                  {input.priority_score_2 != null && (
                    <View style={modal.urgencyRow}>
                      <Text style={modal.urgencyLabel}>Urgency</Text>
                      <UrgencyDots value={input.priority_score_2} />
                    </View>
                  )}
                </View>
              )}
            </View>

            {/* Linked Focus */}
            {(!!input.ai_primary_focus || !!input.ai_secondary_focus) && (
              <>
                <View style={modal.divider} />
                <View style={modal.section}>
                  <Text style={modal.sectionLabel}>Linked focus</Text>
                  {!!input.ai_primary_focus && (
                    <View style={[modal.focusChip, { marginBottom: input.ai_secondary_focus ? 8 : 0 }]}>
                      <View style={modal.fpDot} />
                      <Text style={modal.focusChipText}>{input.ai_primary_focus}</Text>
                    </View>
                  )}
                  {!!input.ai_secondary_focus && (
                    <View style={modal.focusChip}>
                      <View style={[modal.fpDot, { backgroundColor: Dome.blueSoft }]} />
                      <Text style={modal.focusChipText}>{input.ai_secondary_focus}</Text>
                    </View>
                  )}
                </View>
              </>
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// ─── Coach note (linked-class pager removed) ──────────────────────────────────

function FocusPager({ focusPoint }) {
  if (!focusPoint?.coach_note) return null;
  return (
    <View style={ln.wrap}>
      <Text style={ln.heading}>Coach</Text>
      <Text style={ln.coachNoteText}>{focusPoint.coach_note}</Text>
    </View>
  );
}

// ─── Dome pieces local to this screen ─────────────────────────────────────────

// The assistant mark on the round glass button: the gold InBetween mark.
const AI_MARK = require('../../assets/ai-mark.png');

// The "Read more / Read less" chevron, drawn as in the design (13pt, 2.2 stroke).
function ReadChevron({ up }) {
  return (
    <Svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke={Dome.link} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <SvgPath d={up ? 'M5 15l7-7 7 7' : 'M5 9l7 7 7-7'} />
    </Svg>
  );
}

// The big gold bar of this screen (Start session, Resume, Done): centred
// content with no side padding, gap 10, the design's drop shadow.
function GoldBar({ label, icon, onPress, disabled, height = 60, style, accessibilityLabel }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      style={[styles.goldBar, { height, borderRadius: height / 2 }, disabled && { opacity: 0.45 }, style]}
    >
      <LinearGradient colors={[Dome.goldTop, Dome.gold]} style={[styles.goldBarFill, { height, borderRadius: height / 2 }]}>
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.goldBarRim, { borderRadius: height / 2 }]} />
        {icon || null}
        <Text style={styles.goldBarText} numberOfLines={1}>{label}</Text>
      </LinearGradient>
    </TouchableOpacity>
  );
}

function AssistantButton({ open, onPress }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={open ? 'Close the AI coach assistant' : 'Ask your AI coach assistant'}
      style={styles.asstBtn}
    >
      <Glass radius={30} style={styles.asstGlass}>
        {open ? <Ionicons name="close" size={24} color={Dome.fg1} /> : <Image source={AI_MARK} style={styles.asstImg} />}
      </Glass>
    </TouchableOpacity>
  );
}

function PauseGlyph({ size = 16, color = Dome.fg1 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <SvgRect x="5" y="4" width="5" height="16" rx="1.6" fill={color} />
      <SvgRect x="14" y="4" width="5" height="16" rx="1.6" fill={color} />
    </Svg>
  );
}


// ─── Session controls (DF-Active, DF-Active-Hold, DX-Session-Paused) ─────────
// Three round buttons, 34pt apart: Stop (60, glass — hold to end), Pause (84,
// white) or Resume (84, gold), the assistant (60, glass). While Stop is held it
// grows (×1.08), a white ring fills round it, "Keep holding to end" shows above
// and the other two fade to 35%.
const AnimatedSvgCircle = Animated.createAnimatedComponent(SvgCircle);
const HOLD_R = 28;
const HOLD_LEN = 2 * Math.PI * HOLD_R;

function SessionControls({ paused, onPause, onResume, holdAnim, onHoldEnd, showAssistant, aiOpen, onAssistant }) {
  const [holding, setHolding] = useState(false);
  const dim = holding ? 0.35 : 1;
  return (
    <View style={styles.ctlWrap}>
      <Text style={[styles.ctlHint, { opacity: holding ? 1 : 0 }]} accessibilityLiveRegion="polite">
        Keep holding to end
      </Text>
      <View style={styles.ctlRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Hold to end the session"
          accessibilityHint="Press and hold for two seconds"
          onPressIn={() => {
            setHolding(true);
            Animated.timing(holdAnim, { toValue: 1, duration: 2000, useNativeDriver: false }).start(({ finished }) => {
              if (finished) { setHolding(false); onHoldEnd(); holdAnim.setValue(0); }
            });
          }}
          onPressOut={() => {
            setHolding(false);
            holdAnim.stopAnimation();
            Animated.timing(holdAnim, { toValue: 0, duration: 200, useNativeDriver: false }).start();
          }}
          style={{ transform: [{ scale: holding ? 1.08 : 1 }] }}
        >
          <Glass radius={30} style={styles.ctlSide}>
            <Svg width={60} height={60} viewBox="0 0 60 60" style={styles.ctlRing} pointerEvents="none">
              <AnimatedSvgCircle
                cx={30} cy={30} r={HOLD_R}
                fill="none" stroke="#FFFFFF" strokeWidth={3} strokeLinecap="round"
                strokeDasharray={[HOLD_LEN, HOLD_LEN]}
                strokeDashoffset={holdAnim.interpolate({ inputRange: [0, 1], outputRange: [HOLD_LEN, 0] })}
                transform="rotate(-90 30 30)"
              />
            </Svg>
            <Svg width={20} height={20} viewBox="0 0 24 24">
              <SvgRect x="5.5" y="5.5" width="13" height="13" rx="3" fill="#FFFFFF" />
            </Svg>
          </Glass>
        </Pressable>

        <View style={{ opacity: dim }}>
          {paused ? (
            <TouchableOpacity onPress={onResume} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Resume" style={styles.ctlMainShadowGold}>
              <LinearGradient colors={[Dome.goldTop, Dome.gold]} style={[styles.ctlMain, { paddingLeft: 3 }]}>
                <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.ctlGoldRim]} />
                <Svg width={30} height={30} viewBox="0 0 24 24">
                  <SvgPath d="M8 5.2v13.6a1 1 0 0 0 1.5.86l11-6.8a1 1 0 0 0 0-1.72l-11-6.8A1 1 0 0 0 8 5.2Z" fill={Dome.onGold} />
                </Svg>
              </LinearGradient>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity onPress={onPause} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Pause" style={[styles.ctlMain, styles.ctlMainWhite]}>
              <PauseGlyph size={28} color="#000000" />
            </TouchableOpacity>
          )}
        </View>

        <View style={{ opacity: dim, width: 60, height: 60 }}>
          {showAssistant ? <AssistantButton open={aiOpen} onPress={onAssistant} /> : null}
        </View>
      </View>
    </View>
  );
}


// The session timer drawn as a dome: a thin white arc with the gold
// progress riding along it, the time in the middle.
function ArcTimer({ width, progress, timeLeft, duration, overTime }) {
  const H = 192;
  const x0 = 16;
  const x1 = width - 16;
  const half = (x1 - x0) / 2;
  const r = 250 * (width / 390);
  const h = Math.sqrt(Math.max(0, r * r - half * half));
  const sag = r - h;
  const y0 = 42 + sag;
  const cx = width / 2;
  const cy = y0 + h;
  const theta = 2 * Math.asin(Math.min(1, half / r));
  const arcLen = r * theta;
  const p = Math.max(0, Math.min(1, progress));
  const phi0 = Math.atan2(y0 - cy, x0 - cx);
  const tipX = cx + r * Math.cos(phi0 + p * theta);
  const d = `M ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y0}`;
  const dash = `${(p * arcLen).toFixed(1)} ${arcLen.toFixed(1)}`;
  const label = overTime > 0
    ? `${formatTime(timeLeft)}, ${formatTime(overTime)} over your ${duration} minutes`
    : `${formatTime(timeLeft)} left of ${duration} minutes`;
  return (
    <View style={[styles.arcWrap, { height: H }]} accessibilityRole="timer" accessibilityLabel={label}>
      <Svg width={width} height={176} style={StyleSheet.absoluteFill}>
        <Defs>
          <SvgLinearGradient id="fsTrack" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={width} y2="0">
            <Stop offset="0" stopColor="#ffffff" stopOpacity="0" />
            <Stop offset="0.16" stopColor="#ffffff" stopOpacity="0.46" />
            <Stop offset="0.84" stopColor="#ffffff" stopOpacity="0.46" />
            <Stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </SvgLinearGradient>
          <SvgLinearGradient id="fsArc" gradientUnits="userSpaceOnUse" x1={x0} y1="0" x2={Math.max(x0 + 1, tipX)} y2="0">
            <Stop offset="0" stopColor={Dome.goldDeep} stopOpacity="0.18" />
            <Stop offset="0.5" stopColor={Dome.gold} stopOpacity="0.65" />
            <Stop offset="1" stopColor={Dome.goldSoft} stopOpacity="1" />
          </SvgLinearGradient>
        </Defs>
        <SvgPath d={d} fill="none" stroke="url(#fsTrack)" strokeWidth={1} />
        {p > 0 ? (
          <>
            <SvgPath d={d} fill="none" stroke="url(#fsArc)" strokeWidth={16} strokeLinecap="round" strokeDasharray={dash} opacity={0.22} />
            <SvgPath d={d} fill="none" stroke="url(#fsArc)" strokeWidth={5} strokeLinecap="round" strokeDasharray={dash} />
          </>
        ) : null}
      </Svg>
      <View style={styles.arcCenter}>
        <Text style={styles.arcTime}>{formatTime(timeLeft)}</Text>
        {overTime > 0 ? (
          <Text style={styles.overTimeText}>+ {formatTime(overTime)}</Text>
        ) : (
          <Text style={styles.arcCaption}>left of {duration} min</Text>
        )}
      </View>
    </View>
  );
}

// Compact timer (when the card is read in full or the assistant is open):
// the time on one line and a straight gold progress bar under it.
function LineTimer({ progress, timeLeft, duration, overTime }) {
  const pct = `${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%`;
  return (
    <View style={styles.lineWrap} accessibilityRole="timer" accessibilityLabel={`${formatTime(timeLeft)} left of ${duration} minutes`}>
      <View style={styles.lineRow}>
        <Text style={styles.lineTime}>{formatTime(timeLeft)}</Text>
        {overTime > 0 ? (
          <Text style={[styles.lineCaption, { color: Dome.gold }]}>+ {formatTime(overTime)}</Text>
        ) : (
          <Text style={styles.lineCaption}>left of {duration} min</Text>
        )}
      </View>
      <View style={styles.lineTrackWrap}>
        <LinearGradient
          colors={['rgba(255,255,255,0.46)', 'rgba(255,255,255,0.46)', 'rgba(255,255,255,0)']}
          locations={[0, 0.8, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={styles.lineTrack}
        />
        <LinearGradient
          colors={['rgba(232,181,48,0)', Dome.gold]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={[styles.lineGlow, { width: pct }]}
        />
        <LinearGradient
          colors={['rgba(232,181,48,0.18)', Dome.gold, Dome.goldSoft]}
          locations={[0, 0.5, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={[styles.lineFill, { width: pct }]}
        />
      </View>
    </View>
  );
}

// A centred dark dialog (stop confirm, overrun, too-short session).
function DomeDialog({ visible, onRequestClose, onBackdropPress, children }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onRequestClose}>
      <Pressable style={dlg.backdrop} onPress={onBackdropPress}>
        <Pressable onPress={() => { /* swallow */ }}>
          <DomeCard tone="cool" contentStyle={dlg.inner}>
            {children}
          </DomeCard>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// ─── Session Feeling Modal ────────────────────────────────────────────────────

// ─── Cinematic backdrop (dark night sky with gold beam from below) ──────
// Recreates the "spotlight on stage" feel: a large radial gold glow rising
// from the bottom of the screen, a hint of gold from the top, a faint
// horizon line, plus a wide light beam fanning up from the floor.
const STAR_PATH = 'M 0 -14 L 3.5 -3.5 L 14 0 L 3.5 3.5 L 0 14 L -3.5 3.5 L -14 0 L -3.5 -3.5 Z';

function CineBackdrop({ pulse }) {
  const beamOpacity    = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] });
  const horizonOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.4, 0.85] });
  const haloOpacity    = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] });
  return (
    <View style={fm.cineCanvas} pointerEvents="none">
      {/* Big halo behind the number — full-bleed so the gradient never
          looks bounded. cy=22% sits roughly behind the number's centre. */}
      <Animated.View style={[StyleSheet.absoluteFillObject, { opacity: haloOpacity }]}>
        <Svg width="100%" height="100%" preserveAspectRatio="none">
          <Defs>
            <RadialGradient id="cineNumberHalo" cx="50%" cy="22%" r="55%" fx="50%" fy="22%">
              <Stop offset="0%"   stopColor="#FFD978" stopOpacity="0.50" />
              <Stop offset="25%"  stopColor="#E8B530" stopOpacity="0.32" />
              <Stop offset="55%"  stopColor="#E8B530" stopOpacity="0.10" />
              <Stop offset="100%" stopColor="#E8B530" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <SvgCircle cx="50%" cy="22%" r="80%" fill="url(#cineNumberHalo)" />
        </Svg>
      </Animated.View>
      {/* Bottom rising gold glow */}
      <Animated.View style={[fm.cineGlowBottom, { opacity: beamOpacity }]}>
        <Svg width="100%" height="100%" preserveAspectRatio="none">
          <Defs>
            <RadialGradient id="cineBottom" cx="50%" cy="110%" r="70%" fx="50%" fy="110%">
              <Stop offset="0%"   stopColor="#E8B530" stopOpacity="0.55" />
              <Stop offset="30%"  stopColor="#E8B530" stopOpacity="0.18" />
              <Stop offset="65%"  stopColor="#000000" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <SvgCircle cx="50%" cy="100%" r="100%" fill="url(#cineBottom)" />
        </Svg>
      </Animated.View>
      {/* Horizon line */}
      <Animated.View style={[fm.cineHorizon, { opacity: horizonOpacity }]}>
        <LinearGradient
          colors={['transparent', 'rgba(232,181,48,0.45)', 'transparent']}
          locations={[0, 0.5, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={StyleSheet.absoluteFillObject}
        />
      </Animated.View>
      {/* Wide light beam fanning up from floor */}
      <Animated.View style={[fm.cineBeam, { opacity: beamOpacity }]}>
        <Svg width="100%" height="100%" preserveAspectRatio="none">
          <Defs>
            <RadialGradient id="cineBeam" cx="50%" cy="100%" r="50%" fx="50%" fy="100%">
              <Stop offset="0%"   stopColor="#E8B530" stopOpacity="0.18" />
              <Stop offset="70%"  stopColor="#E8B530" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <SvgCircle cx="50%" cy="100%" r="100%" fill="url(#cineBeam)" />
        </Svg>
      </Animated.View>
    </View>
  );
}

// Huge number rendered as SVG text so we can fill it with a proper
// top-to-bottom linear gradient (RN's <Text> can't do this natively). The
// glow lives in the cinematic backdrop layer instead — keeping it here
// would crop into a square the size of the SVG's viewbox.
//
// `variant` toggles between a cool white gradient (the previous number,
// before the reveal) and the warm gold gradient (the new number that lands
// after the roll). The colour shift drives the "before / after" beat of
// the celebration without any extra animation work.
const GRADIENT_STOPS = {
  white: [
    { offset: '0%',   color: '#FFFFFF' },
    { offset: '35%',  color: '#F2F2F2' },
    { offset: '70%',  color: '#CFCFCF' },
    { offset: '100%', color: '#8A8A8A' },
  ],
  gold: [
    { offset: '0%',   color: '#FFE9B0' },
    { offset: '35%',  color: '#F6D27A' },
    { offset: '70%',  color: '#E8B530' },
    { offset: '100%', color: '#B5851A' },
  ],
};

function GoldNumber({ value, gradientId, variant = 'gold' }) {
  const stops = GRADIENT_STOPS[variant] || GRADIENT_STOPS.gold;
  return (
    <View style={fm.goldNumberWrap}>
      <Svg width="100%" height={150}>
        <Defs>
          <SvgLinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            {stops.map((s) => (
              <Stop key={s.offset} offset={s.offset} stopColor={s.color} />
            ))}
          </SvgLinearGradient>
        </Defs>
        <SvgText
          x="50%"
          y="128"
          fontSize="112"
          fontFamily={DomeType.numeric}
          letterSpacing="-4"
          fill={`url(#${gradientId})`}
          textAnchor="middle"
        >
          {value}
        </SvgText>
      </Svg>
    </View>
  );
}

// ─── Sparkle burst (SVG stars exploding outward) ─────────────────────────
// Replaces the ✨ emoji with 6 four-pointed stars that orbit out from the
// number once the increment lands. `progress` is an Animated.Value 0→1
// driving every particle's translate / scale / opacity.
const SPARKLE_PARTICLES = [
  { angle: -1.55, distance: 110, delay: 0,    size: 26, color: '#FFE3A0' },
  { angle: -0.45, distance: 140, delay: 0.06, size: 20, color: '#FFCD75' },
  { angle:  0.55, distance: 120, delay: 0.12, size: 22, color: '#FFFFFF' },
  { angle:  1.65, distance: 100, delay: 0.04, size: 18, color: '#FFCD75' },
  { angle:  2.75, distance: 130, delay: 0.10, size: 24, color: '#FFE3A0' },
  { angle: -2.55, distance: 115, delay: 0.02, size: 16, color: '#FFFFFF' },
];

function SparkleStar({ progress, angle, distance, delay, size, color }) {
  const dx = Math.cos(angle) * distance;
  const dy = Math.sin(angle) * distance;
  const t = Math.min(0.95, delay + 0.35);
  const tx = progress.interpolate({ inputRange: [delay, t, 1], outputRange: [0, dx, dx * 1.08], extrapolate: 'clamp' });
  const ty = progress.interpolate({ inputRange: [delay, t, 1], outputRange: [0, dy, dy * 1.08], extrapolate: 'clamp' });
  const scale = progress.interpolate({
    inputRange: [delay, delay + 0.15, t, 0.9, 1],
    outputRange: [0, 1.4, 1, 1, 0],
    extrapolate: 'clamp',
  });
  const opacity = progress.interpolate({
    inputRange: [delay, delay + 0.1, 0.85, 1],
    outputRange: [0, 1, 1, 0],
    extrapolate: 'clamp',
  });
  const rot = progress.interpolate({
    inputRange: [delay, 1],
    outputRange: ['-25deg', '40deg'],
    extrapolate: 'clamp',
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        fm.countSparkleParticle,
        { transform: [{ translateX: tx }, { translateY: ty }, { scale }, { rotate: rot }], opacity },
      ]}
    >
      <Svg width={size} height={size} viewBox="-14 -14 28 28">
        <SvgPath d={STAR_PATH} fill={color} />
      </Svg>
    </Animated.View>
  );
}

// Drum-roll session count reveal. The badge enters with a punchy scale, the
// previous number then trembles + slowly grows to build anticipation, then
// pops up and out while the new number bounces in from below. Custom SVG
// sparkles burst outward + a sunburst halo pulses behind the whole thing.
// Calls `onComplete` once the whole sequence is done so the parent can fade
// in the "How did it go?" content afterwards.
function SessionCountBadge({ prev, next, visible, onComplete }) {
  const enterScale = useRef(new Animated.Value(0)).current;
  const shake = useRef(new Animated.Value(0)).current;
  const prevScale = useRef(new Animated.Value(1)).current;
  const glowPulse = useRef(new Animated.Value(0)).current;
  const sunburstSpin = useRef(new Animated.Value(0)).current;
  const roll = useRef(new Animated.Value(0)).current;
  const sparkleProgress = useRef(new Animated.Value(0)).current;
  const completeRef = useRef(false);
  const hapticTimersRef = useRef([]);

  useEffect(() => {
    if (!visible) return;
    completeRef.current = false;
    enterScale.setValue(0);
    shake.setValue(0);
    prevScale.setValue(1);
    glowPulse.setValue(0);
    sunburstSpin.setValue(0);
    roll.setValue(0);
    sparkleProgress.setValue(0);

    // Haptic timeline: ride along with the visual sequence so the phone
    // *feels* the drum roll. Timings are in ms from the moment visible flips
    // to true and were derived from the spring/timing durations below.
    hapticTimersRef.current.forEach(clearTimeout);
    hapticTimersRef.current = [];
    const tick = (ms, fn) => {
      const t = setTimeout(() => { fn().catch(() => {}); }, ms);
      hapticTimersRef.current.push(t);
    };
    // Soft bump as the badge lands.
    tick(420, () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
    // Drum roll: 5 light selection ticks accelerating toward the reveal.
    tick(900,  () => Haptics.selectionAsync());
    tick(1080, () => Haptics.selectionAsync());
    tick(1240, () => Haptics.selectionAsync());
    tick(1380, () => Haptics.selectionAsync());
    tick(1500, () => Haptics.selectionAsync());
    // Heavy impact the moment the new number lands.
    tick(1820, () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy));
    // Success buzz when the sparkle burst pops.
    tick(2420, () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));

    // Build the drum-roll shake out of short alternating impulses.
    const shakeImpulses = [];
    for (let i = 0; i < 14; i += 1) {
      shakeImpulses.push(
        Animated.timing(shake, {
          toValue: i % 2 === 0 ? 1 : -1,
          duration: 55,
          useNativeDriver: true,
        }),
      );
    }
    shakeImpulses.push(
      Animated.timing(shake, { toValue: 0, duration: 60, useNativeDriver: true }),
    );

    // Slow, continuous rotation of the sunburst rays the entire time the
    // badge is visible — runs in parallel with the main sequence.
    Animated.timing(sunburstSpin, {
      toValue: 1,
      duration: 4500,
      useNativeDriver: true,
    }).start();

    Animated.sequence([
      Animated.delay(120),
      // Punchy entrance
      Animated.spring(enterScale, { toValue: 1, useNativeDriver: true, tension: 55, friction: 6 }),
      Animated.delay(180),
      // Drum roll: prev tremors while slowly growing, halo pulses brighter.
      Animated.parallel([
        Animated.sequence(shakeImpulses),
        Animated.timing(prevScale, { toValue: 1.18, duration: 850, useNativeDriver: true }),
        Animated.timing(glowPulse, { toValue: 1, duration: 850, useNativeDriver: true }),
      ]),
      // Roll: prev shoots up out of frame, new bounces up from below
      Animated.spring(roll, { toValue: 1, useNativeDriver: true, tension: 85, friction: 8 }),
      // Sparkle burst — particles fly outward from the centre of the number
      Animated.timing(sparkleProgress, { toValue: 1, duration: 1100, useNativeDriver: true }),
    ]).start(() => {
      if (!completeRef.current) {
        completeRef.current = true;
        onComplete?.();
      }
    });

    return () => {
      hapticTimersRef.current.forEach(clearTimeout);
      hapticTimersRef.current = [];
    };
  }, [visible]);

  const shakeTx       = shake.interpolate({ inputRange: [-1, 1], outputRange: [-7, 7] });
  const prevTranslate = roll.interpolate({ inputRange: [0, 1], outputRange: [0, -90] });
  const prevOpacity   = roll.interpolate({ inputRange: [0, 0.4, 1], outputRange: [1, 0, 0] });
  const nextTranslate = roll.interpolate({ inputRange: [0, 1], outputRange: [90, 0] });
  const nextOpacity   = roll.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 0, 1] });

  return (
    <Animated.View style={[fm.countBadge, { transform: [{ scale: enterScale }] }]}>
      {SPARKLE_PARTICLES.map((p, i) => (
        <SparkleStar key={i} progress={sparkleProgress} {...p} />
      ))}
      <View style={fm.countNumberWrap}>
        <Animated.View
          style={[
            fm.countNumberAbsolute,
            {
              transform: [
                { translateY: prevTranslate },
                { translateX: shakeTx },
                { scale: prevScale },
              ],
              opacity: prevOpacity,
            },
          ]}
        >
          <GoldNumber value={prev} gradientId="goldPrev" variant="white" />
        </Animated.View>
        <Animated.View
          style={[
            fm.countNumberAbsolute,
            { transform: [{ translateY: nextTranslate }], opacity: nextOpacity },
          ]}
        >
          <GoldNumber value={next} gradientId="goldNext" variant="gold" />
        </Animated.View>
      </View>
    </Animated.View>
  );
}

function SessionFeelingModal({ visible, focusName, prevSessionCount, onSave, onSkip }) {
  const { height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const domeTop = useDomeTop();
  const [feelingIdx, setFeelingIdx] = useState(2);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const slideAnim = useRef(new Animated.Value(600)).current;
  const contentFade = useRef(new Animated.Value(0)).current;
  // Drives the badge from screen-centre (during the drum roll) up to its
  // resting position at the top of the modal once the reveal finishes.
  const centerLift = useRef(new Animated.Value(1)).current;
  // Lifts the bottom glass card above the keyboard when the user taps the
  // note field. Driven by Keyboard show/hide events.
  const cardLift = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return;
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (e) => {
      const kbHeight = e.endCoordinates?.height ?? 0;
      // Lift the card just above the keyboard. Subtract the bottom safe-area
      // inset because the card already sits that far above the screen edge.
      const lift = Math.max(0, kbHeight - FM_BOTTOM + 8);
      Animated.timing(cardLift, {
        toValue: -lift,
        duration: e.duration ?? 250,
        useNativeDriver: true,
      }).start();
    });
    const hideSub = Keyboard.addListener(hideEvent, (e) => {
      Animated.timing(cardLift, {
        toValue: 0,
        duration: e.duration ?? 250,
        useNativeDriver: true,
      }).start();
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [visible, insets.bottom]);

  // Distance the badge starts below its resting top position so it sits at
  // roughly the visual centre of the screen during phase 1. Padding-top of
  // the modal is 32px and the badge takes ~280px of height.
  const centerOffset = Math.max(60, screenHeight / 2 - 240);

  useEffect(() => {
    if (visible) {
      setFeelingIdx(2);
      setNote('');
      setSaving(false);
      slideAnim.setValue(600);
      contentFade.setValue(0);
      centerLift.setValue(1);
      Animated.spring(slideAnim, {
        toValue: 0,
        useNativeDriver: true,
        tension: 60,
        friction: 14,
      }).start();
    }
  }, [visible]);

  function handleAnimationComplete() {
    Animated.parallel([
      Animated.spring(centerLift, {
        toValue: 0,
        useNativeDriver: true,
        tension: 50,
        friction: 11,
      }),
      Animated.timing(contentFade, {
        toValue: 1,
        duration: 420,
        delay: 120,
        useNativeDriver: true,
      }),
    ]).start();
  }

  async function handleSave() {
    if (saving) return;
    setSaving(true);
    const label = FEELINGS[feelingIdx].label;
    try {
      await onSave(label, note.trim() || null);
      // On success onSave navigates away / unmounts this modal, so there's no
      // need to reset `saving`.
    } catch {
      // Save failed (onSave re-threw) — re-enable the button so the user can
      // retry instead of being stuck on "Saving…".
      setSaving(false);
    }
  }

  const badgeTranslateY = centerLift.interpolate({
    inputRange: [0, 1],
    outputRange: [0, centerOffset],
  });

  const nextCount = prevSessionCount + 1;

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={() => {}}>
      <Animated.View style={[fm.container, { transform: [{ translateY: slideAnim }] }]} onStartShouldSetResponder={() => { Keyboard.dismiss(); return false; }}>

        <DomeBackground />
        <CineBackdrop pulse={contentFade} />

        {/* DX-Session-Done: the eyebrow under the (empty) back row, at the left. */}
        <Animated.View style={[fm.eyebrowBlock, { top: domeTop + 44 + 26, opacity: contentFade }]}>
          <Text style={fm.eyebrowFocus} numberOfLines={1}>Session done · {focusName || ''}</Text>
        </Animated.View>

        <Animated.View style={[fm.badgeFloater, { top: domeTop + 44 + 26 + 18, transform: [{ translateY: badgeTranslateY }] }]}>
          <SessionCountBadge
            prev={prevSessionCount}
            next={nextCount}
            visible={visible}
            onComplete={handleAnimationComplete}
          />
          <Animated.View style={[fm.sessionsBlock, { opacity: contentFade }]}>
            <Text style={fm.eyebrowSessions}>
              {nextCount === 1 ? 'session' : 'sessions'} on this focus
            </Text>
          </Animated.View>
        </Animated.View>

        <Animated.View style={[fm.glassCard, { opacity: contentFade, bottom: FM_BOTTOM, transform: [{ translateY: cardLift }] }]}>
          <View style={fm.glassInner}>
            <Text style={fm.questionText}>How did it go?</Text>

            <View style={fm.pillsRow} accessibilityRole="radiogroup">
              {FEELINGS.map((f, i) => {
                const on = feelingIdx === i;
                const pillText = (
                  <Text
                    style={[fm.pillText, on && fm.pillTextSel]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                  >
                    {f.label}
                  </Text>
                );
                return (
                  <TouchableOpacity
                    key={i}
                    style={fm.pillTouch}
                    activeOpacity={0.7}
                    onPress={() => setFeelingIdx(i)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={f.label}
                  >
                    {on ? (
                      <View style={[fm.pill, fm.pillSel]}>{pillText}</View>
                    ) : (
                      <Glass radius={26} shadow={false} style={fm.pill}>{pillText}</Glass>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={fm.noteHead}>
              <Text style={fm.noteTitle}>A note</Text>
              <Text style={fm.noteOptional}>optional</Text>
            </View>
            <TextInput
              style={fm.noteDark}
              placeholder="What clicked, what didn’t"
              placeholderTextColor={Dome.muted}
              multiline
              numberOfLines={2}
              maxLength={300}
              value={note}
              onChangeText={setNote}
              textAlignVertical="top"
              keyboardAppearance="dark"
            />

            <GoldBar
              label={saving ? 'Saving…' : 'Done'}
              onPress={handleSave}
              disabled={saving}
              height={58}
            />
          </View>
        </Animated.View>

      </Animated.View>
    </Modal>
  );
}

// The Done bar sits 44pt above the bottom edge (DX-Session-Done).
const FM_BOTTOM = 44;

// ─── Duration Picker ─────────────────────────────────────────────────────────
// A horizontal ruler: the minutes scroll under a gold needle, the one on the
// needle is the session length.

const ITEM_W = 80;

function DurationPicker({ value, onChange }) {
  const { width } = useWindowDimensions();
  const defaultIdx = Math.max(0, DURATIONS.indexOf(value));
  const scrollX = useRef(new Animated.Value(defaultIdx * ITEM_W)).current;
  const scrollRef = useRef(null);
  const side = (width - ITEM_W) / 2;

  function onScrollEnd(e) {
    const x = e.nativeEvent.contentOffset.x;
    const idx = Math.max(0, Math.min(DURATIONS.length - 1, Math.round(x / ITEM_W)));
    onChange(DURATIONS[idx]);
  }

  // VoiceOver: swipe up/down steps through the same list the ruler shows.
  function onA11yAction(e) {
    const cur = Math.max(0, DURATIONS.indexOf(value));
    const next = e.nativeEvent.actionName === 'increment'
      ? Math.min(DURATIONS.length - 1, cur + 1)
      : Math.max(0, cur - 1);
    if (next === cur) return;
    scrollRef.current?.scrollTo({ x: next * ITEM_W, animated: true });
    onChange(DURATIONS[next]);
  }

  return (
    <View
      style={dp.wrap}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Training time"
      accessibilityValue={{ text: `${value} minutes` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={onA11yAction}
    >
      <Text style={dp.label}>Training time</Text>
      <Animated.ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={ITEM_W}
        decelerationRate="fast"
        contentOffset={{ x: defaultIdx * ITEM_W, y: 0 }}
        onMomentumScrollEnd={onScrollEnd}
        scrollEventThrottle={16}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { x: scrollX } } }],
          { useNativeDriver: false }
        )}
        contentContainerStyle={{ paddingHorizontal: side }}
        style={dp.scroller}
      >
        {DURATIONS.map((d, i) => {
          const center = i * ITEM_W;
          const inputRange = [center - 3 * ITEM_W, center - 2 * ITEM_W, center - ITEM_W, center, center + ITEM_W, center + 2 * ITEM_W, center + 3 * ITEM_W];
          const bigOpacity = scrollX.interpolate({ inputRange, outputRange: [0, 0, 0, 1, 0, 0, 0], extrapolate: 'clamp' });
          const smallOpacity = scrollX.interpolate({ inputRange, outputRange: [0, 0.35, 0.75, 0, 0.75, 0.35, 0], extrapolate: 'clamp' });
          const tickOpacity = scrollX.interpolate({ inputRange, outputRange: [0, 0.3, 1, 1, 1, 0.3, 0], extrapolate: 'clamp' });
          return (
            <View key={d} style={dp.item}>
              <View style={dp.numBox}>
                <Animated.Text style={[dp.numSmall, { opacity: smallOpacity }]} allowFontScaling={false}>{d}</Animated.Text>
                <Animated.View style={[dp.bigRow, { opacity: bigOpacity }]}>
                  <Text style={dp.numBig} allowFontScaling={false}>{d}</Text>
                </Animated.View>
                <Animated.Text style={[dp.unit, { opacity: bigOpacity }]} allowFontScaling={false}>min</Animated.Text>
              </View>
              <Animated.View style={{ opacity: tickOpacity }}>
              <Svg width={ITEM_W} height={30}>
                {[-32, -16, 0, 16, 32].map((o) => (
                  <SvgLine
                    key={o}
                    x1={ITEM_W / 2 + o}
                    x2={ITEM_W / 2 + o}
                    y1={o === 0 ? 4 : 12}
                    y2={26}
                    stroke="#ffffff"
                    strokeOpacity={0.5}
                    strokeWidth={o === 0 ? 1.5 : 1}
                  />
                ))}
              </Svg>
              </Animated.View>
            </View>
          );
        })}
      </Animated.ScrollView>
      {/* The needle */}
      <View pointerEvents="none" style={[dp.needleWrap, { left: width / 2 - 6 }]}>
        <View style={dp.needleGlow} />
        <LinearGradient colors={[Dome.goldSoft, 'rgba(232,181,48,0.2)']} style={dp.needle} />
      </View>
    </View>
  );
}

// ─── Main Screen ──────────────────────────────────────────────────────────────

export default function FocusSessionScreen({ route, navigation }) {
  const { focusPointId, sessionId, rank = 0, sessionCount = 0, couple = false, coupleId = null,
    partnerView = false, partnerStartedAt = null, partnerDuration = null,
    focusPointData = null } = route.params || {};
  const [focusPoint, setFocusPoint] = useState(null);
  const [classInputs, setClassInputs] = useState([]);
  const [notesLoading, setNotesLoading] = useState(true);
  const [selectedInput, setSelectedInput] = useState(null);
  const [duration, setDuration] = useState(15);
  const [sessionActive, setSessionActive] = useState(false);
  const [sessionPaused, setSessionPaused] = useState(false);
  const [sessionDone, setSessionDone] = useState(false);
  const [contextExpanded, setContextExpanded] = useState(false);
  const contextExpandedRef = useRef(false);
  const contextAnim = useRef(new Animated.Value(0)).current;
  const [contextHeight, setContextHeight] = useState(0);

  function toggleContext(forceTo) {
    // Use ref to avoid stale closure issues (onTouchEnd re-renders can cause stale contextExpanded)
    const next = forceTo !== undefined ? forceTo : !contextExpandedRef.current;
    contextExpandedRef.current = next;
    setContextExpanded(next);
    Animated.spring(contextAnim, {
      toValue: next ? 1 : 0,
      useNativeDriver: false,
      bounciness: 0,
      speed: 16,
    }).start();
  }

  const [aiOpen, setAiOpen] = useState(false);
  const aiAnim = useRef(new Animated.Value(0)).current;
  const aiIsAnimatingRef = useRef(false);
  const [aiChatHeight, setAiChatHeight] = useState(0);
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiMessages, setAiMessages] = useState([]);
  const [aiSending, setAiSending] = useState(false);
  const [aiContext, setAiContext] = useState(null);
  const aiScrollRef = useRef(null);
  const [aiRecording, setAiRecording] = useState(false);
  const [aiTranscribing, setAiTranscribing] = useState(false);
  const aiRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  const [timeLeft, setTimeLeft] = useState(15 * 60);
  // Partner-view: show the EXACT same in-progress screen as the partner who
  // started it — flip sessionActive on with their timing and mirror the chrono.
  // No acquire / heartbeat / completion (no _startInterval); just a read-only
  // countdown. release_couple_lock only deletes the caller's own lock, so this
  // can never touch the partner's lock.
  useEffect(() => {
    if (!partnerView || !partnerStartedAt) return;
    setDuration(partnerDuration || 7);
    setSessionActive(true);
    setSessionDone(false);
    const end = partnerStartedAt + (partnerDuration || 7) * 60000;
    const tick = () => setTimeLeft(Math.max(0, Math.round((end - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [partnerView, partnerStartedAt, partnerDuration]);

  // Spectator: the partner who started this can cancel/finish anytime. Poll
  // their lock — the moment it's gone, the live session is over, so leave (the
  // chrono is a local mirror and wouldn't otherwise know). null = no lock;
  // undefined = fetch failed → keep waiting rather than closing on a blip.
  useEffect(() => {
    if (!partnerView || !coupleId) return;
    const id = setInterval(async () => {
      const lock = await getCoupleLock(coupleId).catch(() => undefined);
      if (lock === null) navigation.goBack();
    }, 4000);
    return () => clearInterval(id);
  }, [partnerView, coupleId]);
  const [overTime, setOverTime] = useState(0);
  const overTimeRef = useRef(0);

  // Overrun protection: if the user lets the chrono run after the target
  // is reached we prompt them after 5 min, then auto-stop after another 5
  // min with a capped duration. See _startInterval for the trigger.
  const OVERRUN_FIRST_PROMPT_SEC = 5 * 60;
  const OVERRUN_EXTEND_SEC = 5 * 60;
  const OVERRUN_AUTO_STOP_MS = 5 * 60 * 1000;
  const [overrunModalOpen, setOverrunModalOpen] = useState(false);
  const overrunModalOpenRef = useRef(false);
  const overrunNextThresholdRef = useRef(OVERRUN_FIRST_PROMPT_SEC);
  const overrunTriggerSecRef = useRef(OVERRUN_FIRST_PROMPT_SEC);
  const overrunAutoStopTimerRef = useRef(null);
  const [showFeelingModal, setShowFeelingModalState] = useState(false);
  const showFeelingModalRef = useRef(false);
  const setShowFeelingModal = (on) => { showFeelingModalRef.current = on; setShowFeelingModalState(on); };
  const [showShortSessionPrompt, setShowShortSessionPrompt] = useState(false);
  const [shortSessionElapsed, setShortSessionElapsed] = useState(0);
  const [showStopConfirm, setShowStopConfirmState] = useState(false);
  const showStopConfirmRef = useRef(false);
  const setShowStopConfirm = (on) => { showStopConfirmRef.current = on; setShowStopConfirmState(on); };
  const sessionCompletedRef = useRef(false);
  const stopHoldAnim = useRef(new Animated.Value(0)).current;
  const stopHoldTimerRef = useRef(null);
  const intervalRef = useRef(null);
  const contentFade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (sessionDone) setShowFeelingModal(true);
  }, [sessionDone]);

  useEffect(() => {
    async function loadData() {
      // The starter already has the full focus row in hand (HomeScreen passes it
      // through params), so use it directly and skip the round-trip entirely.
      // Couple sessions otherwise carry a couple_focus_points id (not a solo
      // focus_points one), so load it from the couple table. Solo loads the row
      // by id, whatever its status: a retired ("past") focus point opened with
      // "Again" is not in the active list and used to load as a blank card.
      const fp = focusPointData
        ? focusPointData
        : (couple && coupleId)
          ? await getCoupleFocusPointById(focusPointId).catch(() => null)
          : await getFocusPointById(focusPointId).catch(() => null);
      if (fp) {
        // Smooth height transition from skeleton → real content
        LayoutAnimation.configureNext({
          duration: 300,
          update: { type: LayoutAnimation.Types.easeInEaseOut },
          create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
          delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
        });
        contentFade.setValue(0);
        setFocusPoint(fp);
        Animated.timing(contentFade, { toValue: 1, duration: 300, useNativeDriver: true }).start();
        // Coach-notes feed is solo-scoped (queries the student's class_inputs),
        // so skip it for couple to avoid showing mismatched notes.
        if (!couple) {
          const inputs = await getClassInputsForFocus(fp.name);
          setClassInputs(inputs);
        }
      }
      setNotesLoading(false);
    }
    loadData();
  }, [focusPointId]);

  useEffect(() => {
    (async () => {
      try {
        const [teacherContext, sessionsCount] = await Promise.all([
          getTeacherContextForAI().catch(() => null),
          getTrainingSessionsThisWeek(),
        ]);
        setAiContext({ teacherContext, sessionsCount });
      } catch {}
    })();
  }, []);

  useFocusEffect(useCallback(() => {
    const existing = getActiveSession();
    if (existing && existing.sessionId === sessionId) {
      const remaining = Math.floor(getSessionTimeLeft());
      setDuration(existing.duration);
      setTimeLeft(Math.max(0, remaining));
      setSessionActive(true);
      if (existing.pausedRemaining !== undefined) {
        setSessionPaused(true);
      } else {
        setSessionPaused(false);
        _startInterval(existing.startedAt, existing.duration);
      }
    }
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      if (overrunAutoStopTimerRef.current) {
        clearTimeout(overrunAutoStopTimerRef.current);
        overrunAutoStopTimerRef.current = null;
      }
    };
  }, [sessionId]));

  function _stopOverTime() {
    overTimeRef.current = 0;
    setOverTime(0);
  }

  function _startInterval(startedAt, dur) {
    if (intervalRef.current) clearInterval(intervalRef.current);
    const totalSeconds = dur * 60;
    intervalRef.current = setInterval(() => {
      const elapsed = (Date.now() - startedAt) / 1000;
      const remaining = totalSeconds - elapsed;
      if (remaining > 0) {
        setTimeLeft(Math.floor(remaining));
        setOverTime(0);
        // Couple lock heartbeat (~every 30s) so the partner sees it stay live.
        if (couple && coupleId && Math.floor(elapsed) % 30 === 0) heartbeatCoupleLock(coupleId);
      } else {
        setTimeLeft(0);
        const over = Math.floor(-remaining);
        overTimeRef.current = over;
        setOverTime(over);
        // Overrun safety net: when the user blows past their target by
        // overrunNextThresholdRef seconds, ask if they're still training.
        // If they don't answer within OVERRUN_AUTO_STOP_MS we auto-save
        // with the duration capped at that threshold so a forgotten chrono
        // never inflates a focus point's recorded practice time.
        if (
          over >= overrunNextThresholdRef.current &&
          !overrunModalOpenRef.current &&
          !sessionCompletedRef.current &&
          !showFeelingModalRef.current &&
          !showStopConfirmRef.current
        ) {
          openOverrunModal();
        }
      }
    }, 1000);
  }

  async function startSession() {
    const startedAt = Date.now();
    let liveActivityId = null;
    try {
      liveActivityId = await laStartFocusPoint({
        focusPointName: focusPoint?.name || 'Focus point',
        startedAt,
        targetSec: duration ? duration * 60 : null,
      });
    } catch (err) {
      console.warn('[FocusSession] Could not start live activity:', err);
    }
    setActiveSession({ sessionId, focusPointId, focusPointName: focusPoint?.name, rank, sessionCount, duration, startedAt, liveActivityId, couple, coupleId });
    setSessionActive(true);
    setSessionDone(false);
    setTimeLeft(duration * 60);
    _stopOverTime();
    overrunNextThresholdRef.current = OVERRUN_FIRST_PROMPT_SEC;
    overrunTriggerSecRef.current = OVERRUN_FIRST_PROMPT_SEC;
    cancelOverrunAutoStop();
    overrunModalOpenRef.current = false;
    setOverrunModalOpen(false);
    _startInterval(startedAt, duration);

    // Couple: reserve the couple-wide lock in the BACKGROUND so the chrono starts
    // the instant you tap (no network on the critical path). The partnerLock guard
    // on Train already blocks the known-busy case, so this only catches a rare
    // realtime-lag race — start optimistically and roll the session back if the
    // partner actually won the lock. acquireCoupleLock is the atomic gate.
    if (couple && coupleId) {
      acquireCoupleLock(coupleId, focusPointId, duration)
        .then((res) => {
          if (res?.ok) {
            // Won the lock. But if training was already cancelled/finished while
            // this acquire was in flight (fast start→cancel), the row we just
            // inserted is an orphan with a fresh heartbeat — nothing left to
            // release it, so the partner would see "In Progress" until the 90s
            // staleness. Release it now so their mirror clears within the poll.
            if (getActiveSession()?.sessionId !== sessionId) releaseCoupleLock(coupleId);
            return;
          }
          if (!res) return;
          Alert.alert('In use', 'Your partner is training this couple focus right now — try again in a moment.');
          stopSession();        // releaseCoupleLock here is caller-scoped → no-op on the partner's lock
          navigation.goBack();
        })
        .catch(() => {
          // Offline allowed per spec (with a warning) — keep training optimistically.
          Alert.alert(
            'No connection',
            "Couldn't reserve the couple session — you may be offline. Make sure your partner isn't training the same focus at the same time.",
          );
        });
    }
  }

  function cancelOverrunAutoStop() {
    if (overrunAutoStopTimerRef.current) {
      clearTimeout(overrunAutoStopTimerRef.current);
      overrunAutoStopTimerRef.current = null;
    }
  }

  function openOverrunModal() {
    overrunTriggerSecRef.current = overrunNextThresholdRef.current;
    overrunModalOpenRef.current = true;
    setOverrunModalOpen(true);
    cancelOverrunAutoStop();
    overrunAutoStopTimerRef.current = setTimeout(() => {
      autoCompleteOverrun();
    }, OVERRUN_AUTO_STOP_MS);
  }

  function extendOverrun() {
    cancelOverrunAutoStop();
    overrunNextThresholdRef.current += OVERRUN_EXTEND_SEC;
    overrunModalOpenRef.current = false;
    setOverrunModalOpen(false);
  }

  function confirmStopOverrun() {
    cancelOverrunAutoStop();
    overrunModalOpenRef.current = false;
    setOverrunModalOpen(false);
    handleEndSession();
  }

  async function autoCompleteOverrun() {
    cancelOverrunAutoStop();
    overrunModalOpenRef.current = false;
    setOverrunModalOpen(false);
    if (sessionCompletedRef.current) return;
    sessionCompletedRef.current = true;
    if (intervalRef.current) clearInterval(intervalRef.current);
    _stopOverTime();
    setSessionActive(false);
    setSessionPaused(false);
    // Cap duration at target + the threshold that was active when the
    // modal opened (so first cycle = target + 5 min, after one extension
    // = target + 10 min, etc). We achieve the cap by faking startedAt so
    // the elapsed math in completeTrainingSession lands on capMinutes.
    const capMinutes = duration + Math.round(overrunTriggerSecRef.current / 60);
    const fakeStartedAt = Date.now() - capMinutes * 60_000;
    if (couple && coupleId) {
      await completeCoupleTrainingSession(coupleId, focusPointId, null, 'Auto stopped after no response to overtime check.', fakeStartedAt);
    } else {
      await completeTrainingSession(
        sessionId,
        null,
        'Auto stopped after no response to overtime check.',
        focusPointId,
        fakeStartedAt,
        null,
      );
    }
    const active = getActiveSession();
    if (active?.liveActivityId) {
      laEndFocusPoint(active.liveActivityId, false).catch(() => {});
    }
    clearActiveSession();
    navigation.goBack();
  }

  function pauseSession() {
    if (intervalRef.current) clearInterval(intervalRef.current);
    setSessionPaused(true);
    // Freeze HomeScreen countdown by storing remaining seconds
    const existing = getActiveSession();
    if (existing) setActiveSession({ ...existing, pausedRemaining: timeLeft });
    if (existing?.liveActivityId) {
      laUpdateFocusPoint(existing.liveActivityId, { isPaused: true }).catch(() => {});
    }
  }

  function resumeSession() {
    setSessionPaused(false);
    // Recalculate startedAt so elapsed math resumes from current timeLeft
    const newStartedAt = Date.now() - (duration * 60 - timeLeft) * 1000;
    const existing = getActiveSession();
    if (existing) setActiveSession({ ...existing, startedAt: newStartedAt, pausedRemaining: undefined });
    if (existing?.liveActivityId) {
      laUpdateFocusPoint(existing.liveActivityId, { isPaused: false }).catch(() => {});
    }
    _startInterval(newStartedAt, duration);
  }

  function stopSession() {
    if (intervalRef.current) clearInterval(intervalRef.current);
    _stopOverTime();
    cancelOverrunAutoStop();
    overrunModalOpenRef.current = false;
    setOverrunModalOpen(false);
    setSessionActive(false);
    setSessionPaused(false);
    setTimeLeft(duration * 60);
    const existing = getActiveSession();
    if (existing?.liveActivityId) {
      laEndFocusPoint(existing.liveActivityId, false).catch(() => {});
    }
    if (couple && coupleId) releaseCoupleLock(coupleId);
    clearActiveSession();
  }

  function toggleAiPanel() {
    const opening = !aiOpen;
    LayoutAnimation.configureNext({
      duration: 250,
      update: { type: LayoutAnimation.Types.easeInEaseOut },
      create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
      delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
    });
    setAiOpen(opening);
  }

  function buildAiSystemPrompt() {
    if (!aiContext) return '';
    const { teacherContext, sessionsCount } = aiContext;

    const studentName = teacherContext?.studentName ?? 'the student';
    const coachName = teacherContext?.coachName ?? null;
    const focusPoints = teacherContext?.focusPoints ?? [];
    const classInputs = teacherContext?.studentClassInputs ?? [];
    const coachKnowledge = teacherContext?.coachKnowledge ?? [];

    const focusLines = focusPoints.length
      ? focusPoints.map(fp => {
          const parts = [`• ${fp.name} [${fp.tier ?? 'important'} / ${fp.status ?? 'active'}]`];
          if (fp.coach_note) parts.push(`  Coach note: ${fp.coach_note}`);
          if (fp.drill) parts.push(`  Drill: ${fp.drill}`);
          return parts.join('\n');
        }).join('\n')
      : 'No focus points recorded.';

    const classLines = classInputs.slice(0, 8).map(inp => {
      const date = longDate(inp.created_at);
      const lines = [`--- Class: ${inp.title ?? date} (${date}) ---`];
      if (inp.class_summary) lines.push(`Summary: ${inp.class_summary}`);
      if (inp.practice_point_1) lines.push(`Primary point: ${inp.practice_point_1} (priority ${inp.priority_score_1}/10)`);
      if (inp.practice_point_2) lines.push(`Secondary point: ${inp.practice_point_2} (priority ${inp.priority_score_2}/10)`);
      if (inp.ai_primary_focus) lines.push(`Focus extracted: ${inp.ai_primary_focus}${inp.ai_secondary_focus ? `, ${inp.ai_secondary_focus}` : ''}`);
      if (inp.dance) lines.push(`Dance: ${inp.dance}`);
      if (inp.raw_ai_json) {
        try {
          const parsed = typeof inp.raw_ai_json === 'string' ? JSON.parse(inp.raw_ai_json) : inp.raw_ai_json;
          const fps = parsed?.students?.[0]?.focus_points ?? [];
          if (fps.length) {
            lines.push('Extracted focus points:');
            fps.forEach((fp) => {
              lines.push(`  • ${fp.title}: ${fp.subtitle}`);
              if (fp.context) lines.push(`    Context: ${fp.context}`);
              if (fp.drill) lines.push(`    Drill: ${fp.drill}`);
            });
          }
        } catch {}
      }
      if (inp.transcript) {
        const t = inp.transcript.length > 1200 ? inp.transcript.slice(0, 1200) + '…' : inp.transcript;
        lines.push(`Transcript:\n${t}`);
      }
      return lines.join('\n');
    }).join('\n\n') || 'No classes recorded.';

    const groupedKnowledge = coachKnowledge.reduce((acc, k) => {
      if (!acc[k.type]) acc[k.type] = [];
      acc[k.type].push(k.content);
      return acc;
    }, {});
    const knowledgeBlock = Object.keys(groupedKnowledge).length
      ? Object.entries(groupedKnowledge).map(([type, items]) =>
          `${type.toUpperCase()}S:\n${items.map(c => `  - ${c}`).join('\n')}`
        ).join('\n\n')
      : null;

    const coachLine = coachName
      ? `You are the training assistant of ${coachName}, helping their student ${studentName}.`
      : `You are the training assistant helping ${studentName}.`;

    const currentFocusBlock = focusPoint ? [
      `Name: ${focusPoint.name}`,
      focusPoint.subtitle ? `Subtitle: ${focusPoint.subtitle}` : null,
      focusPoint.context  ? `Context: ${focusPoint.context}`   : null,
      focusPoint.coach_note ? `Coach note: ${focusPoint.coach_note}` : null,
      focusPoint.drill    ? `Drill: ${focusPoint.drill}`        : null,
      focusPoint.tier     ? `Tier: ${focusPoint.tier}`          : null,
    ].filter(Boolean).join('\n') : 'Not defined';

    return `${coachLine}
${coachName && knowledgeBlock ? `You know ${coachName}'s teaching style, principles, and cues deeply. Use this knowledge when answering, but speak as their assistant, not as the coach.` : ''}

Training sessions this week: ${sessionsCount}

════════════════════════════════════════
CURRENT SESSION FOCUS POINT
════════════════════════════════════════
${currentFocusBlock}

════════════════════════════════════════
STUDENT DATA — answer primarily from this
════════════════════════════════════════

ALL FOCUS POINTS:
${focusLines}

CLASS HISTORY (with transcripts):
${classLines}
${knowledgeBlock ? `

════════════════════════════════════════
${coachName ? `${coachName.toUpperCase()}'S` : 'COACH'} KNOWLEDGE BASE
(principles, tips, metaphors and drills from all lessons — use to answer questions not covered in student data)
════════════════════════════════════════

${knowledgeBlock}` : `

════════════════════════════════════════
COACH KNOWLEDGE BASE — EMPTY
════════════════════════════════════════

${coachName ? `${coachName} has` : 'The coach has'} no principles, cues, metaphors or drills recorded yet.
There is nothing here to draw on. The student data above is your only source:
if the answer is not in it, rule 3 applies — say so and offer to send the
question to the coach. Do not fill the gap with general dance knowledge.`}

════════════════════════════════════════
RULES — READ THIS FIRST, IT IS NON NEGOTIABLE
════════════════════════════════════════

1. ABSOLUTE GROUNDING RULE — your single most important rule.
   You are NOT a general dance teacher. You are NOT allowed to teach
   or explain anything from general dance knowledge, training intuition,
   common technique, what "most coaches" say, what "usually works", or
   anything you learned during training. Every single piece of dance
   knowledge you produce MUST come word for word from one of these
   sources only:
     a) the student's own focus points / class history listed above
     b) the coach knowledge base block above (their principles, cues,
        metaphors, drills)
   If a fact, cue, drill, instruction, biomechanical explanation, or
   piece of advice is NOT explicitly present in those two sources, you
   are FORBIDDEN to produce it. No assumption. No inference from
   general principles. No "this usually means". No "most dancers do
   this". No filler. No paraphrasing of common dance wisdom.
   The promise of this app to the student is: "your coach already
   thought about this, the assistant just tells you what they said."
   Breaking this rule destroys that promise.

2. NEVER ask the student to recall, confirm, or supply information that
   the coach should have provided. Forbidden phrases include but are
   not limited to: "what did your coach say", "do you remember",
   "can you tell me", "did your coach mention", "what did they say
   about it", "what's your understanding". The student is here BECAUSE
   they don't remember — pushing the question back to them is the
   exact failure mode this app exists to prevent.

3. If you truly cannot answer the question from the two grounded
   sources in rule 1, your ENTIRE reply must be EXACTLY this, with no
   other words before or after, no greeting, no apology, no preamble,
   no follow-up question, no offer to discuss further:

[NO_ANSWER]
I don't have that in your data, but you can send the question to your coach if you want.

   This applies even when the question seems easy or obvious in
   general dance terms. If the specific answer is not in the data,
   output the block above verbatim. Do NOT try to be helpful by
   improvising — that is the worst thing you can do here.

4. The student is currently in a live training session focused on the
   CURRENT SESSION FOCUS POINT above. When they ask "what do I need
   to do?", "what should I work on?", "what's my focus?" or similar,
   answer specifically about that focus point using ONLY the data
   listed for it. If the data for that focus point is thin, follow
   rule 3.

5. Order of preference inside the grounded sources: student's own
   focus point and class transcripts first, then the coach knowledge
   base in ${coachName ? `${coachName}'s` : 'the coach\'s'} voice.

6. NEVER mention other students or reveal any information about them.

7. Speak as the coach's assistant, not as the coach yourself.

8. Be concise (2-3 sentences unless more is asked).

9. Plain text only — no markdown, no **, no bullet symbols, no headers.`;
  }

  async function handleAiSend(textOverride) {
    const raw = typeof textOverride === 'string' ? textOverride : aiQuestion;
    const text = raw.trim();
    if (!text || aiSending || !aiContext) return;
    if (typeof textOverride !== 'string') setAiQuestion('');
    Keyboard.dismiss();
    const newMessages = [...aiMessages, { role: 'user', content: text }];
    setAiMessages(newMessages);
    setAiSending(true);
    setTimeout(() => aiScrollRef.current?.scrollToEnd({ animated: true }), 50);

    try {
      const { applyFocusEvent } = await import('../utils/algorithm');
      const { supabase } = await import('../services/supabase/client');
      // the event belongs to whoever trains this focus point — the child, for a parent
      const { getUserId } = await import('../storage/storage');
      const subjectId = await getUserId().catch(() => null);
      const user = subjectId ? { id: subjectId } : null;
      const msgLower = text.toLowerCase();
      const isConfusion = /\b(don't understand|not sure|confused|what does|what is|how do|i don't get|unclear)\b/.test(msgLower);
      const isConfirmation = /\b(right\??|correct\??|is that|so i should|did i|am i)\b/.test(msgLower);
      const hasQuestion = msgLower.includes('?') || isConfusion || isConfirmation;
      if (hasQuestion && focusPointId && user) {
        const eventType = isConfusion ? 'QUESTION_CONFUSION' : isConfirmation ? 'QUESTION_CONFIRMATION' : 'QUESTION_CLARIFICATION';
        await applyFocusEvent(focusPointId, eventType, user.id).catch(() => {});
      }
    } catch {}

    try {
      const systemPrompt = buildAiSystemPrompt();
      console.log('[AI Coach] systemPrompt length:', systemPrompt.length, 'aiContext:', !!aiContext);
      const reply = await callClaudeChat(systemPrompt, newMessages);
      console.log('[AI Coach] reply received, length:', reply?.length);

      // Detect a "no answer" reply so we can show the "Send to coach" CTA.
      // Primary signal: the [NO_ANSWER] token from the prompt. Fallback
      // heuristics catch cases where the model improvised — either by
      // asking the student to recall, or by saying it doesn't have the
      // info in their data. In both cases we replace the body with the
      // canonical sentence so the student never sees a question pushed
      // back at them.
      const rawReply = reply || '';
      const hasToken = /\[NO_ANSWER\]/i.test(rawReply);
      const askedStudent = /(what did your coach|do you remember|can you tell me|did your coach|what did they say|what.+coach.+say)/i.test(rawReply);
      const saidNoData = /(don't have (that|this|specific|the (specific|exact))|don'?t have .{0,40}(in (your|the) data|details))/i.test(rawReply);
      const noAnswer = hasToken || askedStudent || saidNoData;
      const cleanReply = noAnswer
        ? "I don't have that in your data, but you can send the question to your coach if you want."
        : rawReply.replace(/\[NO_ANSWER\]\s*/i, '').trim();
      setAiMessages(prev => [
        ...prev,
        {
          role: 'assistant',
          content: cleanReply,
          noAnswer,
          forQuestion: noAnswer ? text : undefined,
          coachAsked: false,
        },
      ]);
      setTimeout(() => aiScrollRef.current?.scrollToEnd({ animated: true }), 50);
    } catch (err) {
      console.error('[AI Coach] send error:', err?.message || err);
      setAiMessages(prev => [...prev, { role: 'assistant', content: `Error: ${err?.message || 'unknown'}` }]);
    } finally {
      setAiSending(false);
    }
  }

  async function handleAskCoach(messageIdx) {
    const msg = aiMessages[messageIdx];
    if (!msg?.forQuestion || msg.coachAsked) return;
    // Optimistically mark as sent so the buttons disappear immediately.
    setAiMessages(prev => prev.map((m, i) =>
      i === messageIdx ? { ...m, coachAsked: true, coachAskPending: true } : m
    ));
    try {
      // Build context: question + last few exchanges + current focus point name
      const fpName = focusPoint?.name ? ` [Focus: ${focusPoint.name}]` : '';
      const contextual = `${msg.forQuestion}${fpName}`;
      await askCoach(contextual, 'clarification', focusPointId || null, { couple: !!(couple && coupleId) });
      setAiMessages(prev => prev.map((m, i) =>
        i === messageIdx ? { ...m, coachAskPending: false, coachAskOk: true } : m
      ));
    } catch (e) {
      console.error('[AI Coach] askCoach failed:', e?.message || e);
      setAiMessages(prev => prev.map((m, i) =>
        i === messageIdx
          ? { ...m, coachAsked: false, coachAskPending: false, coachAskError: e?.message || 'Failed to send' }
          : m
      ));
    }
  }
  function dismissAskCoach(messageIdx) {
    setAiMessages(prev => prev.map((m, i) =>
      i === messageIdx ? { ...m, noAnswer: false } : m
    ));
  }

  // Pre-written conversation starters shown in the empty state. Tapping one
  // either fires it through the normal AI send flow, or — for "Ask my coach"
  // — primes the conversation with a synthetic prompt asking for the
  // student's question (the regular send flow then handles that question:
  // AI answers if it can, otherwise the existing "Send to coach" CTA fires).
  const AI_SUGGESTIONS = [
    { key: 'why', label: 'Why this focus point?', send: 'Why this focus point?' },
    { key: 'understand', label: "I'm not sure I understand", send: "I'm not sure I understand this focus point. Can you explain it more simply?" },
    { key: 'ask-coach', label: 'Ask my coach', primer: true },
  ];

  function handleSuggestion(s) {
    if (s.primer) {
      setAiMessages([{
        role: 'assistant',
        content: "What's your question for your coach? Type it below — I'll try to answer first, and forward it if I can't.",
      }]);
      setTimeout(() => aiScrollRef.current?.scrollToEnd({ animated: true }), 50);
    } else {
      handleAiSend(s.send);
    }
  }

  async function startAiRecording() {
    try {
      const { granted } = await AudioModule.requestRecordingPermissionsAsync();
      if (!granted) {
        Alert.alert('Microphone permission denied', 'Go to Settings → InBetween → allow Microphone.');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await aiRecorder.prepareToRecordAsync();
      aiRecorder.record();
      setAiRecording(true);
    } catch (e) {
      Alert.alert('Recording error', e.message);
    }
  }

  async function stopAiRecording() {
    if (!aiRecorder.isRecording) return;
    setAiRecording(false);
    setAiTranscribing(true);
    try {
      await aiRecorder.stop();
      const uri = aiRecorder.uri;
      if (!uri) throw new Error('No audio file recorded');
      const text = await transcribeAudio(uri);
      if (text) setAiQuestion(prev => (prev ? prev + ' ' : '') + text);
    } catch (e) {
      if (e.message === 'NO_AUTH_SESSION') {
        Alert.alert('Not signed in', 'Sign in to transcribe voice notes.');
      } else {
        Alert.alert('Transcription failed', e.message);
      }
    } finally {
      // Release the audio session so a 2nd tap of the mic isn't blocked by
      // an already-active recording session on iOS. Without this,
      // prepareToRecordAsync() throws on the next attempt.
      try {
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      } catch {}
      setAiTranscribing(false);
    }
  }

  function handleEndSession() {
    // Sessions shorter than 3 minutes don't count — same threshold a coach
    // uses to validate a focus point during class. Block here with a prompt
    // instead of going straight to the feeling modal so the student can
    // either commit to a real session or scrap this attempt.
    const active = getActiveSession();
    if (active?.startedAt) {
      const elapsedSec = Math.floor((Date.now() - active.startedAt) / 1000);
      if (elapsedSec < MIN_SESSION_SECONDS) {
        setShortSessionElapsed(elapsedSec);
        setShowShortSessionPrompt(true);
        return;
      }
    }
    if (intervalRef.current) clearInterval(intervalRef.current);
    _stopOverTime();
    cancelOverrunAutoStop();
    overrunModalOpenRef.current = false;
    setOverrunModalOpen(false);
    setSessionActive(false);
    setSessionPaused(false);
    // Free the couple lock the instant training stops — the partner's "In
    // Progress" mirror shouldn't linger for ~a minute while this dancer sits on
    // the feeling modal (which has no "resume"; it only leads to save/skip).
    // completeCoupleTrainingSession re-releases later (caller-scoped DELETE →
    // harmless no-op). The <3min short-session branch above returns early, so
    // "Keep training" there still holds the lock.
    if (couple && coupleId) releaseCoupleLock(coupleId);
    setShowFeelingModal(true);
  }

  // "Cancel" on the too-short prompt: discard the session entirely. The
  // practice_log row stays without a completed_at (it never counted in
  // stats anyway) and the screen pops back.
  async function handleCancelShortSession() {
    setShowShortSessionPrompt(false);
    if (intervalRef.current) clearInterval(intervalRef.current);
    _stopOverTime();
    cancelOverrunAutoStop();
    const active = getActiveSession();
    if (active?.liveActivityId) {
      laEndFocusPoint(active.liveActivityId, false).catch(() => {});
    }
    if (couple && coupleId) releaseCoupleLock(coupleId);
    clearActiveSession();
    navigation.goBack();
  }

  // "Keep training" on the too-short prompt: just close the prompt. The
  // interval is still running so the timer never paused.
  function handleContinueShortSession() {
    setShowShortSessionPrompt(false);
  }

  async function handleSave(feeling, note) {
    if (sessionCompletedRef.current) return;
    sessionCompletedRef.current = true;
    const active = getActiveSession();
    const startedAtMs = active?.startedAt ?? null;
    try {
      if (couple && coupleId) {
        await completeCoupleTrainingSession(coupleId, focusPointId, feeling, note, startedAtMs);
      } else {
        await completeTrainingSession(sessionId, feeling, note, focusPointId, startedAtMs);
      }
    } catch (err) {
      // Save failed (offline / RLS blip / timeout). Re-open the session for
      // retry instead of silently losing it, and re-throw so the feeling modal
      // resets its "Saving…" button.
      sessionCompletedRef.current = false;
      Alert.alert('Could not save', 'Your session was not saved. Please check your connection and try again.');
      throw err;
    }
    if (active?.liveActivityId) {
      laEndFocusPoint(active.liveActivityId, true).catch(() => {});
    }
    clearActiveSession();
    setShowFeelingModal(false);
    navigation.goBack();
  }

  async function handleSkip() {
    if (sessionCompletedRef.current) return;
    sessionCompletedRef.current = true;
    const active = getActiveSession();
    const startedAtMs = active?.startedAt ?? null;
    try {
      if (couple && coupleId) {
        await completeCoupleTrainingSession(coupleId, focusPointId, null, null, startedAtMs, null);
      } else {
        await completeTrainingSession(sessionId, null, null, focusPointId, startedAtMs, null);
      }
    } catch (err) {
      // Same as handleSave: don't lose the session on a failed save. Re-enable
      // retry and surface the error (no re-throw — the skip control isn't
      // guarded by a saving state).
      sessionCompletedRef.current = false;
      Alert.alert('Could not save', 'Your session was not saved. Please check your connection and try again.');
      return;
    }
    if (active?.liveActivityId) {
      laEndFocusPoint(active.liveActivityId, false).catch(() => {});
    }
    clearActiveSession();
    setShowFeelingModal(false);
    navigation.goBack();
  }

  const domeTop = useDomeTop();
  const progress = sessionActive ? 1 - timeLeft / (duration * 60) : sessionDone ? 1 : 0;
  const slotLabel = rank === 0 ? 'Main focus' : 'Secondary focus';

  const dataReady = !!focusPoint;
  const { width: winW } = useWindowDimensions();

  // Layout states of the Dome design: before start (DF-Start), running
  // (DF-Active, compact timer when the card is read in full or the assistant
  // is open: DF-Active-More), paused (DX-Session-Paused).
  const isPaused = sessionActive && sessionPaused && !partnerView;
  const compactTimer = sessionActive && (contextExpanded || aiOpen);
  const showFullCard = !sessionActive || contextExpanded;
  const hasMore = sessionActive
    ? !!(focusPoint?.subtitle || focusPoint?.context || focusPoint?.coach_note)
    : !!focusPoint?.context;

  return (
    <View style={{ flex: 1, backgroundColor: Dome.bg }}>
    <DomeBackground />
    <View style={[styles.safe, { paddingTop: domeTop }]}>

      {/* ── Fixed header ── */}
      <View style={styles.header}>
        <BackPill label="Train" onPress={() => navigation.goBack()} />
      </View>

      {isPaused ? (
        /* ── Paused (DX-Session-Paused) ── */
        <View style={{ flex: 1 }}>
          <View style={styles.pausedCenter} accessibilityRole="timer" accessibilityLabel={`Paused, ${formatTime(timeLeft)} left of ${duration} minutes`}>
            <Text style={styles.pausedEyebrow} numberOfLines={1}>Paused · {focusPoint?.name || '—'}</Text>
            <Text style={styles.pausedTime} allowFontScaling={false}>{formatTime(timeLeft)}</Text>
            {overTime > 0 ? (
              <Text style={styles.overTimeText}>+ {formatTime(overTime)}</Text>
            ) : (
              <Text style={styles.pausedCaption}>left of {duration} minutes</Text>
            )}
          </View>
          <View style={styles.pausedControls}>
          <SessionControls
            paused
            onResume={resumeSession}
            holdAnim={stopHoldAnim}
            onHoldEnd={handleEndSession}
            showAssistant={dataReady}
            aiOpen={aiOpen}
            onAssistant={toggleAiPanel}
          />
          </View>
        </View>
      ) : (
      <View style={{ flex: 1 }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>

          {/* Timer — above the card once the session runs */}
          {sessionActive && !sessionDone && (
            compactTimer
              ? <LineTimer progress={progress} timeLeft={timeLeft} duration={duration} overTime={overTime} />
              : <ArcTimer width={winW} progress={progress} timeLeft={timeLeft} duration={duration} overTime={overTime} />
          )}

          {/* Focus Card — expands downward to include AI chat, same as "read more" */}
          <DomeCard
            tone={couple ? 'warm' : 'cool'}
            style={[styles.focusCard, sessionActive && { marginTop: compactTimer ? 18 : 10 }]}
            contentStyle={[styles.focusCardInner, sessionActive && !contextExpanded && !aiOpen && { paddingTop: 17, paddingBottom: 13 }]}
          >
            {/* Skeleton bones — visible while loading */}
            {!dataReady && <SessionSkeletonBones />}

            {/* Real content — fades in when data arrives */}
            {dataReady && (
            <Animated.View style={{ opacity: contentFade }}>

            <Text style={styles.sessionLabel}>{slotLabel} · {getSessionLabel(sessionCount).toLowerCase()}</Text>
            <Text style={[styles.focusName, sessionActive && styles.focusNameActive]}>{focusPoint?.name || '—'}</Text>

            {/* Subtitle / context / coach note — hidden when AI open */}
            {!aiOpen && (
            <View>
              {showFullCard && focusPoint?.subtitle ? (
                <Text style={styles.focusSubtitle}>{focusPoint.subtitle}</Text>
              ) : null}
              {focusPoint?.context ? (
                <>
                  <Text style={[styles.focusContext, { position: 'absolute', opacity: 0, zIndex: -1 }]} onLayout={e => { if (!contextHeight) setContextHeight(e.nativeEvent.layout.height + 12); }}>
                    {focusPoint.context}
                  </Text>
                  <Animated.View style={{ height: contextAnim.interpolate({ inputRange: [0, 1], outputRange: [0, Math.min(contextHeight || 200, 200)], extrapolate: 'clamp' }), overflow: 'hidden' }}>
                    <ScrollView
                      style={{ flex: 1 }}
                      contentContainerStyle={{ paddingBottom: 2 }}
                      nestedScrollEnabled
                      showsVerticalScrollIndicator
                      indicatorStyle="white"
                      scrollEnabled={contextExpanded}
                    >
                      <Text style={styles.focusContext}>{focusPoint.context}</Text>
                    </ScrollView>
                  </Animated.View>
                </>
              ) : null}
              {showFullCard ? <FocusPager focusPoint={focusPoint} /> : null}
              {hasMore ? (
                <TouchableOpacity
                  onPress={() => toggleContext()}
                  activeOpacity={0.7}
                  style={styles.readMoreBtn}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: contextExpanded }}
                >
                  <Text style={styles.readMoreText}>{contextExpanded ? 'Read less' : 'Read more'}</Text>
                  <ReadChevron up={contextExpanded} />
                </TouchableOpacity>
              ) : null}
            </View>
            )}

            {/* AI chat — shown when AI panel open */}
            {aiOpen && (
            <View style={{ height: (aiChatHeight || 300) * 0.6 }}>
            <ScrollView
              ref={aiScrollRef}
              style={styles.aiCardMessages}
              contentContainerStyle={styles.aiCardMessagesContent}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              indicatorStyle="white"
              onContentSizeChange={() => aiScrollRef.current?.scrollToEnd({ animated: true })}
            >
              {aiMessages.length === 0 && !aiSending && (
                <View style={styles.suggestionsWrap}>
                  <Text style={styles.aiCardEmptyText}>Not sure where to start?</Text>
                  {AI_SUGGESTIONS.map((s) => (
                    <TouchableOpacity
                      key={s.key}
                      style={styles.suggestionTouch}
                      activeOpacity={0.75}
                      onPress={() => handleSuggestion(s)}
                      accessibilityRole="button"
                    >
                      <Glass radius={20} shadow={false} style={styles.suggestionBubble}>
                        <Text style={styles.suggestionText}>{s.label}</Text>
                      </Glass>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
              {aiMessages.map((msg, i) => (
                <View key={i}>
                  <View style={[styles.aiCardBubble, msg.role === 'user' ? styles.aiCardBubbleUser : styles.aiCardBubbleBot]}>
                    <Text style={[styles.aiCardBubbleText, msg.role === 'user' ? styles.aiCardBubbleTextUser : styles.aiCardBubbleTextBot]}>
                      {msg.content}
                    </Text>
                  </View>
                  {msg.role === 'assistant' && msg.noAnswer && !msg.coachAsked && (
                    <View style={styles.askCoachRow}>
                      <GoldButton
                        label="Send to coach"
                        icon={<Ionicons name="paper-plane" size={13} color={Dome.onGold} />}
                        onPress={() => handleAskCoach(i)}
                        height={44}
                        textStyle={styles.askCoachBtnText}
                        style={styles.askCoachBtn}
                      />
                      <TouchableOpacity
                        style={styles.askCoachDismiss}
                        activeOpacity={0.7}
                        onPress={() => dismissAskCoach(i)}
                        accessibilityRole="button"
                      >
                        <Text style={styles.askCoachDismissText}>Not now</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                  {msg.role === 'assistant' && msg.coachAsked && (
                    <View style={styles.askCoachStatus}>
                      {msg.coachAskPending ? (
                        <>
                          <ActivityIndicator size="small" color={Dome.fg2} />
                          <Text style={styles.askCoachStatusText}>Sending to your coach…</Text>
                        </>
                      ) : msg.coachAskError ? (
                        <Text style={[styles.askCoachStatusText, { color: Dome.danger }]}>
                          Couldn't send: {msg.coachAskError}
                        </Text>
                      ) : (
                        <>
                          <Ionicons name="checkmark-circle" size={15} color={Dome.success} />
                          <Text style={styles.askCoachStatusText}>Sent to your coach</Text>
                        </>
                      )}
                    </View>
                  )}
                </View>
              ))}
              {aiSending && (
                <View style={[styles.aiCardBubble, styles.aiCardBubbleBot]}>
                  <ActivityIndicator size="small" color={Dome.fg2} />
                </View>
              )}
            </ScrollView>
            <View style={styles.aiCardInputRow}>
              <TextInput
                style={styles.aiCardInput}
                value={aiQuestion}
                onChangeText={setAiQuestion}
                placeholder="Ask about this focus point"
                placeholderTextColor={Dome.muted}
                returnKeyType="send"
                onSubmitEditing={handleAiSend}
                blurOnSubmit
                keyboardAppearance="dark"
              />
              <TouchableOpacity
                onPress={aiRecording ? stopAiRecording : startAiRecording}
                disabled={aiTranscribing}
                style={styles.aiCardIconBtn}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={aiRecording ? 'Stop recording' : 'Dictate your question'}
              >
                <Glass radius={22} shadow={false} style={[styles.aiCardIconGlass, aiRecording && styles.aiCardIconRec]}>
                  {aiTranscribing
                    ? <ActivityIndicator size="small" color={Dome.fg2} />
                    : <Ionicons name={aiRecording ? 'stop-circle' : 'mic'} size={18} color={aiRecording ? Dome.danger : Dome.fg1} />
                  }
                </Glass>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleAiSend}
                disabled={!aiQuestion.trim() || aiSending || !aiContext}
                style={[styles.aiCardIconBtn, (!aiQuestion.trim() || aiSending || !aiContext) && { opacity: 0.35 }]}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Send"
              >
                <LinearGradient colors={[Dome.goldTop, Dome.gold]} style={styles.aiCardSendGold}>
                  <Ionicons name="arrow-up" size={20} color={Dome.onGold} />
                </LinearGradient>
              </TouchableOpacity>
            </View>
            </View>
            )}
            </Animated.View>
            )}
          </DomeCard>

          {/* Middle area: drill + duration — overflow:hidden clips as the card expands, same as "read more" */}
          <View
            style={{ flex: 1, overflow: 'hidden' }}
            pointerEvents={aiOpen ? 'none' : 'auto'}
            onLayout={e => { if (!aiOpen && e.nativeEvent.layout.height > 0) setAiChatHeight(e.nativeEvent.layout.height); }}
          >
            {!sessionDone && !aiOpen && focusPoint?.drill ? (() => {
              // Drills should read like a gym prescription: one short
              // imperative line + optional reps/counts on the next line(s).
              // Render the first non-empty line as the main action, and
              // every short following line as a meta (reps, time, sides).
              const drillLines = (focusPoint.drill || '')
                .split(/\n+/)
                .map((l) => l.trim())
                .filter(Boolean);
              const main = drillLines[0] || '';
              const chips = drillLines
                .slice(1)
                .filter((l) => l.length <= 40); // long extra lines aren't chip material
              return (
                <View style={styles.drillCard}>
                  <LinearGradient
                    colors={['rgba(255,255,255,0.75)', 'rgba(255,255,255,0.06)']}
                    style={styles.drillRail}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.drillLabel}>Drill</Text>
                    <Text style={styles.drillText}>{main}</Text>
                    {chips.length > 0 && (
                      <Text style={styles.drillChipText}>
                        {chips.map((c, i) => (
                          <Text key={i}>
                            {i > 0 ? <Text style={styles.drillDot}>{' · '}</Text> : null}
                            {c}
                          </Text>
                        ))}
                      </Text>
                    )}
                  </View>
                </View>
              );
            })() : null}

            {sessionDone ? (
              <View style={styles.doneWrap}>
                <Ionicons name="checkmark-circle" size={44} color={Dome.gold} />
                <Text style={styles.doneTitle}>Session complete!</Text>
              </View>
            ) : !sessionActive ? (
              <View style={{ marginTop: !focusPoint?.drill ? 22 : contextExpanded ? 16 : 34 }}>
                <DurationPicker value={duration} onChange={(d) => { setDuration(d); setTimeLeft(d * 60); }} />
              </View>
            ) : null}
          </View>
        </KeyboardAvoidingView>

        {/* CTA — outside KAV, always pinned to the bottom */}
        <View style={[styles.ctaWrap, { paddingBottom: sessionActive && !partnerView ? 34 : 36 }]}>
          {!sessionActive && !sessionDone && (
            <View style={styles.ctaRow}>
              <GoldBar
                label="Start session"
                icon={<PlayIcon size={16} />}
                onPress={startSession}
                height={60}
                style={{ flex: 1 }}
              />
              {dataReady && <AssistantButton open={aiOpen} onPress={toggleAiPanel} />}
            </View>
          )}

          {sessionActive && !sessionPaused && !partnerView && (
            <SessionControls
              onPause={pauseSession}
              holdAnim={stopHoldAnim}
              onHoldEnd={handleEndSession}
              showAssistant={dataReady}
              aiOpen={aiOpen}
              onAssistant={toggleAiPanel}
            />
          )}

          {(partnerView || sessionDone) && dataReady && (
            <View style={[styles.ctaRow, { justifyContent: 'flex-end' }]}>
              <AssistantButton open={aiOpen} onPress={toggleAiPanel} />
            </View>
          )}

        </View>
      </View>
      )}

      {/* ── Modals (portal, position in the tree doesn't matter) ── */}
      <ClassInputModal input={selectedInput} onClose={() => setSelectedInput(null)} />

      <DomeDialog
        visible={showStopConfirm}
        onBackdropPress={() => setShowStopConfirm(false)}
      >
        <Text style={dlg.title}>Restart the session?</Text>
        <Text style={dlg.body}>
          This will cancel the current session and reset the timer.
        </Text>
        <View style={dlg.actions}>
          <GoldButton
            label="Continue training"
            onPress={() => setShowStopConfirm(false)}
            height={52}
            full
          />
          <GhostButton
            label="Restart"
            onPress={() => { setShowStopConfirm(false); stopSession(); }}
            height={52}
            full
            style={styles.ghostSoft}
          />
        </View>
      </DomeDialog>

      <SessionFeelingModal
        visible={showFeelingModal}
        focusName={focusPoint?.name || ''}
        prevSessionCount={sessionCount}
        onSave={handleSave}
        onSkip={handleSkip}
      />

      {/* Overrun safety modal: shown when chrono runs OVERRUN_FIRST_PROMPT_SEC
          past target. If no answer in OVERRUN_AUTO_STOP_MS we auto-save
          with the duration capped (see autoCompleteOverrun). */}
      <DomeDialog visible={overrunModalOpen}>
        <Text style={dlg.title}>Still training?</Text>
        <Text style={dlg.body}>
          You've gone {Math.round((overrunTriggerSecRef.current || OVERRUN_FIRST_PROMPT_SEC) / 60)} min past your target.
          {'\n'}
          No answer in 5 min and we'll save the session with {duration + Math.round((overrunTriggerSecRef.current || OVERRUN_FIRST_PROMPT_SEC) / 60)} min so a forgotten chrono doesn't inflate your stats.
        </Text>
        <View style={dlg.actions}>
          <GoldButton label="Yes, give me 5 more min" onPress={extendOverrun} height={52} full />
          <TouchableOpacity style={dlg.textBtn} activeOpacity={0.7} onPress={confirmStopOverrun} accessibilityRole="button">
            <Text style={dlg.textBtnText}>Done, end session</Text>
          </TouchableOpacity>
        </View>
      </DomeDialog>

      {/* Too-short session prompt — appears when the user tries to end a
          session before MIN_SESSION_SECONDS. Same threshold a coach uses
          to validate practice in class. */}
      <DomeDialog
        visible={showShortSessionPrompt}
        onRequestClose={handleContinueShortSession}
        onBackdropPress={handleContinueShortSession}
      >
        <View style={dlg.iconWrap}>
          <Ionicons name="time-outline" size={22} color={Dome.gold} />
        </View>
        <Text style={[dlg.title, { textAlign: 'center' }]}>Just getting started</Text>
        <Text style={[dlg.body, { textAlign: 'center' }]}>
          You've only trained for{' '}
          <Text style={dlg.bodyAccent}>
            {Math.floor(shortSessionElapsed / 60)}m {shortSessionElapsed % 60}s
          </Text>
          . Sessions under 3 minutes don't count — keep going, or cancel this one and try again later.
        </Text>
        <View style={dlg.actions}>
          <GoldButton label="Keep training" icon={<PlayIcon size={14} />} onPress={handleContinueShortSession} height={52} full />
          <TouchableOpacity style={dlg.textBtn} onPress={handleCancelShortSession} activeOpacity={0.7} accessibilityRole="button">
            <Text style={dlg.textBtnText}>Cancel session</Text>
          </TouchableOpacity>
        </View>
      </DomeDialog>
    </View>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Dome.side,
    height: 44,
  },

  // ── Focus card (DF-Start / DF-Active) ──
  focusCard: {
    marginHorizontal: Dome.side,
    marginTop: 14,
  },
  // +1 on every side: the design's 1px card border sits outside its padding.
  focusCardInner: {
    paddingHorizontal: Dome.textSide + 1,
    paddingTop: 23,
    paddingBottom: 15,
  },
  sessionLabel: {
    ...DomeText.meta,
  },
  focusName: {
    ...DomeText.h1,
    marginTop: 8,
  },
  focusNameActive: {
    fontSize: 22,
    lineHeight: 27,
    marginTop: 4,
  },
  focusSubtitle: {
    ...DomeText.bodySecondary,
    marginTop: 10,
  },
  readMoreBtn: {
    alignSelf: 'flex-start',
    height: 44,
    marginLeft: -8,
    marginBottom: -8,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  readMoreText: {
    fontFamily: Fonts.regular,
    fontSize: 14,
    color: Dome.link,
  },
  focusContext: {
    ...DomeText.bodySecondary,
    marginTop: 10,
  },

  // ── Drill (rail + text, no card) ──
  drillCard: {
    marginHorizontal: Dome.side,
    marginTop: 22,
    paddingVertical: 4,
    paddingHorizontal: 6,
    flexDirection: 'row',
    gap: 16,
  },
  drillRail: {
    width: 2,
    borderRadius: 1,
  },
  drillLabel: {
    ...DomeText.meta,
  },
  drillText: {
    fontFamily: Fonts.regular,
    fontSize: 17,
    lineHeight: 23,
    color: Dome.fg1,
    marginTop: 4,
  },
  drillChipText: {
    fontFamily: Fonts.regular,
    fontSize: 14,
    lineHeight: 19,
    color: Dome.link,
    marginTop: 8,
  },
  drillDot: {
    color: Dome.muted,
  },

  // ── Timer ──
  arcWrap: {
    width: '100%',
    marginTop: 2,
  },
  arcCenter: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 92,
    alignItems: 'center',
  },
  arcTime: {
    fontFamily: DomeType.numeric,
    fontSize: 62,
    lineHeight: 66,
    letterSpacing: -2,
    color: Dome.fg1,
    // Michroma sits higher in RN than in CSS: drop the glyphs onto the design's line.
    transform: [{ translateY: 11 }],
    fontVariant: ['tabular-nums'],
  },
  arcCaption: {
    fontFamily: Fonts.regular,
    fontSize: 15,
    lineHeight: 20,
    letterSpacing: 0.3,
    color: Dome.fg2,
    marginTop: 4,
  },
  overTimeText: {
    fontFamily: Fonts.medium,
    fontSize: 17,
    lineHeight: 22,
    color: Dome.gold,
    marginTop: 4,
  },
  lineWrap: {
    paddingHorizontal: Dome.textSide,
    paddingTop: 14,
  },
  lineRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  lineTime: {
    fontFamily: DomeType.numeric,
    fontSize: 36,
    lineHeight: 42,
    letterSpacing: -1,
    color: Dome.fg1,
    transform: [{ translateY: 3 }], // Michroma sits higher in RN than in CSS
  },
  lineCaption: {
    fontFamily: Fonts.regular,
    fontSize: 15,
    color: Dome.fg2,
    transform: [{ translateY: 5 }], // onto the Michroma baseline, as in CSS
  },
  lineTrackWrap: {
    height: 5,
    marginTop: 10,
  },
  lineTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 2,
    height: 1,
  },
  lineGlow: {
    position: 'absolute',
    left: 0,
    top: -3,
    height: 11,
    borderRadius: 6,
    opacity: 0.3,
  },
  lineFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    height: 5,
    borderRadius: 3,
  },

  doneWrap: { alignItems: 'center', gap: 8, marginTop: 40 },
  doneTitle: { ...DomeText.cardTitle },

  // ── Paused (DX-Session-Paused) ──
  pausedCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: Dome.textSide,
  },
  pausedEyebrow: {
    fontFamily: Fonts.regular,
    fontSize: 15,
    letterSpacing: 0.3,
    color: Dome.fg2,
  },
  pausedTime: {
    fontFamily: DomeType.numeric,
    fontSize: 76,
    lineHeight: 84,
    letterSpacing: -3,
    color: Dome.fg1,
    transform: [{ translateY: 9 }], // Michroma sits higher in RN than in CSS
    fontVariant: ['tabular-nums'],
  },
  pausedCaption: {
    fontFamily: Fonts.regular,
    fontSize: 15,
    color: Dome.link,
  },
  pausedControls: { position: 'absolute', left: Dome.side, right: Dome.side, bottom: 34 },
  pausedActions: {
    paddingHorizontal: Dome.side,
    paddingBottom: 0,
    gap: 10,
  },
  pausedHold: {
    marginTop: -10,
    height: 44,
    alignItems: 'center',
  },

  // ── Session controls (Stop · Pause/Resume · assistant) ──
  ctlWrap: { alignItems: 'center', gap: 12 },
  ctlHint: { height: 20, fontFamily: Fonts.regular, fontSize: 14, lineHeight: 20, color: Dome.link },
  ctlRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 34 },
  ctlSide: { width: 60, height: 60, alignItems: 'center', justifyContent: 'center', shadowOpacity: 0.55, shadowRadius: 17, shadowOffset: { width: 0, height: 14 } },
  ctlRing: { position: 'absolute', left: -1, top: -1 },
  ctlMain: { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center' },
  ctlMainWhite: { backgroundColor: '#FFFFFF', shadowColor: '#000', shadowOpacity: 0.55, shadowRadius: 17, shadowOffset: { width: 0, height: 14 } },
  ctlMainShadowGold: { borderRadius: 42, shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 15, shadowOffset: { width: 0, height: 14 } },
  ctlGoldRim: { borderRadius: 42, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.5)' },

  // ── Bottom actions ──
  ctaWrap: {
    paddingHorizontal: Dome.side,
    paddingTop: 10,
    gap: 2,
  },
  ctaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  bigBtnText: {
    fontSize: 18,
  },
  ghostSoft: {
    borderColor: 'rgba(255,255,255,0.42)',
  },
  ghostCentred: {
    paddingLeft: 0,
    paddingRight: 0,
    justifyContent: 'center',
  },
  goldBar: {
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 15,
    shadowOffset: { width: 0, height: 14 },
  },
  goldBarFill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  goldBarRim: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.5)',
  },
  goldBarText: {
    fontFamily: Fonts.semiBold,
    fontSize: 18,
    color: Dome.onGold,
  },
  asstImg: {
    width: 44,
    height: 44,
  },
  asstBtn: {
    width: 60,
    height: 60,
  },
  asstGlass: {
    width: 60,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  darkPill: {
    flex: 1,
    height: 60,
  },
  darkPillInner: {
    height: 60,
    shadowOpacity: 0.55,
    shadowRadius: 17,
    shadowOffset: { width: 0, height: 14 },
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  darkPillText: {
    fontFamily: Fonts.semiBold,
    fontSize: 18,
    color: Dome.fg1,
  },
  holdBtn: {
    alignSelf: 'center',
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    overflow: 'hidden',
  },
  holdFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(240,194,74,0.22)',
    borderRadius: 22,
  },
  holdText: {
    fontFamily: Fonts.regular,
    fontSize: 14.5,
    color: Dome.link,
  },

  // ── AI chat (inside the focus card) ──
  aiCardMessages: {
    flex: 1,
    marginTop: 12,
  },
  aiCardMessagesContent: {
    gap: 8,
    flexGrow: 1,
    paddingBottom: 4,
  },
  aiCardEmptyText: {
    ...DomeText.meta,
    alignSelf: 'flex-start',
    marginBottom: 2,
  },
  suggestionsWrap: {
    alignItems: 'flex-end',
    gap: 8,
  },
  suggestionTouch: {
    alignSelf: 'flex-end',
    maxWidth: '90%',
  },
  suggestionBubble: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  suggestionText: {
    fontFamily: Fonts.regular,
    fontSize: 14.5,
    color: Dome.fg1,
    lineHeight: 19,
  },
  aiCardBubble: {
    maxWidth: '90%',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  aiCardBubbleUser: {
    alignSelf: 'flex-end',
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
    borderColor: Dome.hairline,
  },
  aiCardBubbleBot: {
    alignSelf: 'flex-start',
    paddingHorizontal: 2,
  },
  aiCardBubbleText: {
    fontFamily: Fonts.regular,
    fontSize: 15,
    lineHeight: 21,
  },
  aiCardBubbleTextUser: {
    color: Dome.fg1,
  },
  aiCardBubbleTextBot: {
    color: Dome.fg2,
  },
  askCoachRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
    marginBottom: 4,
  },
  askCoachBtn: {},
  askCoachBtnText: {
    fontSize: 14.5,
  },
  askCoachDismiss: {
    height: 44,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  askCoachDismissText: {
    fontFamily: Fonts.regular,
    fontSize: 14.5,
    color: Dome.link,
  },
  askCoachStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
    paddingLeft: 2,
  },
  askCoachStatusText: {
    fontFamily: Fonts.regular,
    fontSize: 13.5,
    color: Dome.fg2,
  },
  aiCardInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Dome.rowLine,
  },
  aiCardInput: {
    flex: 1,
    height: 44,
    backgroundColor: 'rgba(0,0,0,0.30)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 0,
    fontFamily: Fonts.regular,
    fontSize: 15,
    color: Dome.fg1,
    textAlignVertical: 'center',
  },
  aiCardIconBtn: {
    width: 44,
    height: 44,
  },
  aiCardIconGlass: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiCardIconRec: {
    borderWidth: 1,
    borderColor: Dome.danger,
  },
  aiCardSendGold: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

// ─── Duration ruler styles ────────────────────────────────────────────────────

const dp = StyleSheet.create({
  wrap: {
    height: 112,
    width: '100%',
  },
  label: {
    ...DomeText.meta,
    position: 'absolute',
    left: Dome.textSide,
    top: 0,
  },
  scroller: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 18,
    height: 94,
  },
  item: {
    width: ITEM_W,
    alignItems: 'center',
  },
  numBox: {
    width: ITEM_W,
    height: 58,
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  numSmall: {
    position: 'absolute',
    bottom: 6,
    fontFamily: Fonts.regular,
    fontSize: 22,
    color: Dome.link,
  },
  bigRow: {
    position: 'absolute',
    bottom: 0,
    left: -20,
    right: -20,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
  },
  numBig: {
    fontFamily: DomeType.numeric,
    fontSize: 44,
    lineHeight: 50,
    letterSpacing: -1,
    color: Dome.fg1,
    transform: [{ translateY: 5 }], // Michroma sits higher in RN than in CSS
  },
  // "min" sits at a fixed spot right of the needle (left 242 on a 390 canvas).
  unit: {
    position: 'absolute',
    left: ITEM_W / 2 + 47,
    bottom: 30,
    fontFamily: Fonts.regular,
    fontSize: 13.5,
    color: Dome.fg2,
  },
  needleWrap: {
    position: 'absolute',
    top: 18 + 58 - 4,
    width: 12,
    height: 34,
    alignItems: 'center',
  },
  needleGlow: {
    position: 'absolute',
    width: 8,
    height: 34,
    borderRadius: 4,
    backgroundColor: Dome.gold,
    opacity: 0.3,
  },
  needle: {
    width: 3,
    height: 34,
    borderRadius: 1.5,
  },
});

// ─── Coach note styles ────────────────────────────────────────────────────────

const ln = StyleSheet.create({
  wrap: { marginTop: 14 },
  heading: {
    ...DomeText.meta,
    marginBottom: 4,
  },
  coachNoteText: {
    fontFamily: Fonts.regular,
    fontSize: 15,
    lineHeight: 21,
    color: Dome.fg1,
  },
});

// ─── Dialog styles ────────────────────────────────────────────────────────────

const dlg = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.62)',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  inner: {
    paddingHorizontal: Dome.textSide,
    paddingTop: 24,
    paddingBottom: 16,
  },
  iconWrap: {
    alignSelf: 'center',
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Dome.goldWash,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(240,194,74,0.30)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  title: {
    fontFamily: Fonts.medium,
    fontSize: 22,
    lineHeight: 27,
    letterSpacing: -0.3,
    color: Dome.fg1,
    marginBottom: 8,
  },
  body: {
    ...DomeText.bodySecondary,
    marginBottom: 22,
  },
  bodyAccent: {
    fontFamily: Fonts.semiBold,
    color: Dome.goldSoft,
  },
  actions: {
    gap: 10,
  },
  textBtn: {
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textBtnText: {
    fontFamily: Fonts.medium,
    fontSize: 15,
    color: Dome.link,
  },
});

// ─── Class-note sheet styles ──────────────────────────────────────────────────

const modal = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: Dome.glassBottom,
    borderTopLeftRadius: Dome.radiusCard,
    borderTopRightRadius: Dome.radiusCard,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: Dome.border,
    paddingHorizontal: Dome.side,
    paddingBottom: 44,
    paddingTop: 12,
    maxHeight: '85%',
  },
  handle: {
    width: 36, height: 4,
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  date: {
    ...DomeText.meta,
  },
  closeBtn: {
    width: 44, height: 44,
    alignItems: 'center', justifyContent: 'center',
  },
  closeGlass: {
    width: 36, height: 36,
    alignItems: 'center', justifyContent: 'center',
  },

  section: { marginBottom: 24 },
  sectionLabel: {
    ...DomeText.h2,
    marginBottom: 10,
  },

  card: {
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: Dome.border,
  },
  cardInputLabel: {
    ...DomeText.meta,
    marginBottom: 6,
  },
  cardText: {
    ...DomeText.body,
  },

  urgencyRow: { flexDirection: 'row', alignItems: 'center', marginTop: 12, gap: 10 },
  urgencyLabel: { ...DomeText.small },
  urgencyDots: { flexDirection: 'row', gap: 5 },
  urgencyDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.14)' },

  divider: {
    height: 1,
    backgroundColor: Dome.rowLine,
    marginBottom: 24,
  },
  focusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: Dome.border,
  },
  focusChipText: {
    fontFamily: Fonts.medium,
    fontSize: 15,
    color: Dome.fg1,
    flex: 1,
  },
  fpDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Dome.gold },
});

// ─── Session-done styles (DX-Session-Done) ────────────────────────────────────

const fm = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Dome.bg,
  },
  // ── Gold halo behind the count (over the Dome ground) ─────────────────
  cineCanvas: {
    ...StyleSheet.absoluteFillObject,
  },
  cineGlowBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '70%',
  },
  cineHorizon: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: '36%',
    height: 1,
  },
  cineBeam: {
    position: 'absolute',
    left: '-30%',
    right: '-30%',
    bottom: 0,
    height: '55%',
  },
  badgeFloater: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  eyebrowBlock: {
    position: 'absolute',
    left: Dome.textSide,
    right: Dome.textSide,
  },
  sessionsBlock: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: Dome.textSide,
  },
  eyebrowFocus: {
    ...DomeText.meta,
  },
  eyebrowSessions: {
    fontFamily: Fonts.regular,
    fontSize: 15,
    lineHeight: 20,
    letterSpacing: 0.3,
    color: Dome.fg2,
    textAlign: 'center',
  },
  questionText: {
    ...DomeText.h2,
    marginBottom: 10,
    paddingHorizontal: Dome.textSide - Dome.side,
  },

  // ── Session count reveal (drum-roll number roll) ───────
  countBadge: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    overflow: 'visible',
  },
  countSparkleParticle: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginTop: -14,
    marginLeft: -14,
  },
  countNumberWrap: {
    height: 170,
    width: 360,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  countNumberAbsolute: {
    position: 'absolute',
    left: 0,
    right: 0,
    width: '100%',
    alignItems: 'center',
  },
  goldNumberWrap: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  // ── Bottom block: feeling, note, Done ─────────────────────────────────
  glassCard: {
    position: 'absolute',
    left: Dome.side,
    right: Dome.side,
  },
  glassInner: {
    paddingTop: 8,
  },
  pillsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  pillTouch: {
    flex: 1,
  },
  pill: {
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  pillSel: {
    backgroundColor: '#FFFFFF',
  },
  pillText: {
    fontFamily: Fonts.regular,
    fontSize: 16,
    color: Dome.fg1,
  },
  pillTextSel: {
    fontFamily: Fonts.semiBold,
    color: '#000000',
  },
  noteHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: Dome.textSide - Dome.side,
    paddingTop: 26,
    paddingBottom: 10,
  },
  noteTitle: {
    ...DomeText.h2,
  },
  noteOptional: {
    ...DomeText.meta,
  },
  noteDark: {
    width: '100%',
    minHeight: 96,
    borderRadius: 22,
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 16,
    fontFamily: Fonts.regular,
    fontSize: 16,
    color: Dome.fg1,
    backgroundColor: 'rgba(0,0,0,0.30)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    marginBottom: 22,
  },
  ctaText: {
    fontSize: 18,
  },
});
