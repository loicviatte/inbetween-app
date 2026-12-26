import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Animated,
  Modal,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  useWindowDimensions,
  LayoutAnimation,
  UIManager,
  Alert,
  Image,
  Easing,
  AccessibilityInfo,
} from 'react-native';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, {
  Defs,
  LinearGradient as SvgLinearGradient,
  Stop,
  Circle as SvgCircle,
  Path as SvgPath,
  Rect as SvgRect,
  Line as SvgLine,
} from 'react-native-svg';
import { useFocusEffect } from '@react-navigation/native';
import { Fonts } from '../theme';
import { Dome, DomeType, DomeText } from '../theme/dome';
import { DomeBackground, Glass, DomeCard, BackPill, GoldButton, GhostButton, useDomeTop, TopSheen, CoupleTone } from '../components/dome';
import { PlayIcon } from '../components/dome/icons';
import { PlayGlyph } from '../components/video/pieces';
import { usePointVideos } from '../components/video/PointVideo';
import PointPlayer from '../components/video/PointPlayer';

// Sessions shorter than this don't count as a real practice — the prompt
// asks the user to keep training or cancel outright.
const MIN_SESSION_SECONDS = 180; // 3 minutes
import { getFocusPointById, getClassInputsForFocus, getLessonReadiness, getMyCoach, getUser } from '../storage/storage';
import { completeTrainingSession, getSessionLabel, startTrainingSession } from '../utils/algorithm';
import SessionDoneFlow from '../components/SessionDoneFlow';
import { categoryFromDances } from '../utils/danceCategory';
import { acquireCoupleLock, heartbeatCoupleLock, releaseCoupleLock, completeCoupleTrainingSession, getCoupleFocusPointById, getCoupleLock, getCoupleReadiness, getMyCouple } from '../storage/coupleStorage';
import { supabase } from '../services/supabase/client';
import { redirectFocus, getPartnerState } from '../services/couple/guestPartner';
import PairAvatars from '../components/couple/session/PairAvatars';
import NotForMeSheet from '../components/couple/session/NotForMeSheet';
import { postRedirectToast } from '../services/couple/redirectToast';
import { GUEST_LIVE } from '../services/couple/guestPartner';
import {
  setActiveSession,
  getActiveSession,
  clearActiveSession,
  getSessionTimeLeft,
  subscribeToActiveSession,
} from '../storage/activeSession';
import { backLabelFor } from '../utils/backLabel';
import { markTrainStale } from '../utils/trainRefresh';
import { OVERRUN_PROMPT_SEC, OVERRUN_ANSWER_SEC, TRAINED_STEP_MIN, isForgottenSession, maxTrainedMinutes, stepTrainedMinutes, withTrainedMinutes } from '../utils/forgottenSession';
import { dayLabel } from '../utils/dates';
import {
  startFocusPoint as laStartFocusPoint,
  updateFocusPoint as laUpdateFocusPoint,
  endFocusPoint as laEndFocusPoint,
} from 'live-activities';

import { AssistantSheet } from '../components/dome/AssistantSheet';

const DURATIONS = [5, 10, 15, 20, 25, 30, 45, 60, 90];

// ─── Couple lock heartbeat ───────────────────────────────────────────────────
// The couple lock goes stale after ~90 s without a heartbeat. It used to beat
// only inside the screen's 1 s ticker, which stops on blur (dancer leaves the
// screen with the chrono running) and on pause — so the partner saw the
// session vanish while it was still on. Tie it to the active session instead:
// it beats every 30 s for as long as a couple session is running, whichever
// screen is showing (also after an app relaunch restores the session), and
// stops once the session ends or its lock was released (end flow).
const COUPLE_HEARTBEAT_MS = 30 * 1000;
let _coupleBeat = null; // { coupleId, id }
function _syncCoupleHeartbeat(s) {
  const want = s && s.couple && s.coupleId && !s.lockReleased ? s.coupleId : null;
  if (_coupleBeat && _coupleBeat.coupleId === want) return;
  if (_coupleBeat) { clearInterval(_coupleBeat.id); _coupleBeat = null; }
  if (!want) return;
  _coupleBeat = { coupleId: want, id: setInterval(() => { heartbeatCoupleLock(want); }, COUPLE_HEARTBEAT_MS) };
}
subscribeToActiveSession(_syncCoupleHeartbeat);
_syncCoupleHeartbeat(getActiveSession());

// Seconds actually trained in a session: wall clock since start while it runs,
// frozen at the pause while paused. resumeSession shifts startedAt forward by
// the paused time, so a pause never counts as practice.
function practicedSeconds(s) {
  if (!s?.startedAt) return 0;
  if (s.pausedElapsed !== undefined) return s.pausedElapsed;
  if (s.pausedRemaining !== undefined) return Math.max(0, (s.duration || 0) * 60 - s.pausedRemaining);
  return Math.max(0, (Date.now() - s.startedAt) / 1000);
}
// The startedAt a save should report so its elapsed math lands on the time
// actually trained (pauses excluded, overtime kept).
function effectiveStartedAt(s) {
  if (!s?.startedAt) return null;
  if (s.completedAt) return s.startedAt; // forgotten timer: the day it really was
  return Date.now() - Math.round(practicedSeconds(s) * 1000);
}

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

const NO_POINTS = [];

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
        <TopSheen radius={height / 2} opacity={0.5} />
        {icon || null}
        <Text style={styles.goldBarText} numberOfLines={1}>{label}</Text>
      </LinearGradient>
    </TouchableOpacity>
  );
}

function AssistantButton({ onPress }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel="Ask your AI coach assistant"
      style={styles.asstBtn}
    >
      <Glass radius={30} style={styles.asstGlass}>
        <Image source={AI_MARK} style={styles.asstImg} />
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

// DF-Motion-Timer: tapping Pause/Resume swaps the main button — the new one
// arrives pressed (×0.92) and settles (230 ms) while its glyph grows in from
// ×0.6 and fades up (200 ms). Only after a pause/resume tap (`pop`), never on
// the session's first start.
function SessionControls({ paused, onPause, onResume, holdAnim, onHoldEnd, showAssistant, onAssistant, pop = false, reduceMotion = false }) {
  const [holding, setHolding] = useState(false);
  const dim = holding ? 0.35 : 1;
  const popAnim = useRef(new Animated.Value(pop && !reduceMotion ? 0 : 1)).current;
  useEffect(() => {
    if (!pop || reduceMotion) { popAnim.setValue(1); return undefined; }
    const a = Animated.timing(popAnim, { toValue: 1, duration: 230, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, []);
  const btnPop = { transform: [{ scale: popAnim.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }] };
  const glyphPop = {
    opacity: popAnim.interpolate({ inputRange: [0, 0.87, 1], outputRange: [0, 1, 1] }),
    transform: [{ scale: popAnim.interpolate({ inputRange: [0, 0.87, 1], outputRange: [0.6, 1, 1] }) }],
  };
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

        <Animated.View style={[{ opacity: dim }, btnPop]}>
          {paused ? (
            <TouchableOpacity onPress={onResume} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Resume" style={styles.ctlMainShadowGold}>
              <LinearGradient colors={[Dome.goldTop, Dome.gold]} style={[styles.ctlMain, { paddingLeft: 3 }]}>
                <TopSheen radius={42} opacity={0.5} />
                <Animated.View style={glyphPop}>
                  <Svg width={30} height={30} viewBox="0 0 24 24">
                    <SvgPath d="M8 5.2v13.6a1 1 0 0 0 1.5.86l11-6.8a1 1 0 0 0 0-1.72l-11-6.8A1 1 0 0 0 8 5.2Z" fill={Dome.onGold} />
                  </Svg>
                </Animated.View>
              </LinearGradient>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity onPress={onPause} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Pause" style={[styles.ctlMain, styles.ctlMainWhite]}>
              <Animated.View style={glyphPop}>
                <PauseGlyph size={28} color="#000000" />
              </Animated.View>
            </TouchableOpacity>
          )}
        </Animated.View>

        <View style={{ opacity: dim, width: 60, height: 60 }}>
          {showAssistant ? <AssistantButton onPress={onAssistant} /> : null}
        </View>
      </View>
    </View>
  );
}


// DF-Motion-Timer: the last digit of the time rolls up each second (the old
// one leaves upward, the new one rises in from below, 280 ms,
// cubic-bezier(.3,.7,.2,1)). A small child owns the animation so the screen
// re-renders no more than its usual once a second.
const ROLL_EASE = Easing.bezier(0.3, 0.7, 0.2, 1);
function RollingDigit({ digit, style, height, reduceMotion }) {
  const anim = useRef(new Animated.Value(1)).current;
  const lastRef = useRef(digit);
  const prevRef = useRef(null);
  if (lastRef.current !== digit) { prevRef.current = lastRef.current; lastRef.current = digit; }
  const mounted = useRef(false);
  useLayoutEffect(() => {
    if (!mounted.current) { mounted.current = true; return undefined; }
    if (reduceMotion) { anim.setValue(1); return undefined; }
    anim.setValue(0);
    const a = Animated.timing(anim, { toValue: 1, duration: 280, easing: ROLL_EASE, useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [digit]);
  return (
    <View style={{ height, overflow: 'hidden' }}>
      <Text style={[style, { opacity: 0 }]} allowFontScaling={false}>{digit}</Text>
      {prevRef.current !== null ? (
        <Animated.Text
          allowFontScaling={false}
          style={[style, styles.rollDigit, {
            opacity: anim.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 0, 0] }),
            transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [0, -height] }) }],
          }]}
        >{prevRef.current}</Animated.Text>
      ) : null}
      <Animated.Text
        allowFontScaling={false}
        style={[style, styles.rollDigit, {
          opacity: anim.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }),
          transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }) }],
        }]}
      >{digit}</Animated.Text>
    </View>
  );
}

// The session timer drawn as a dome: a thin white arc with the gold
// progress riding along it (a glowing dot on its tip), the time in the middle.
function ArcTimer({ width, progress, timeLeft, duration, overTime, reduceMotion }) {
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
  const tipY = cy + r * Math.sin(phi0 + p * theta);
  const timeStr = formatTime(timeLeft);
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
      {p > 0 ? (
        <View pointerEvents="none" style={[styles.arcDot, { left: tipX - 5, top: tipY - 5 }]} />
      ) : null}
      <View style={styles.arcCenter}>
        <View style={styles.arcTimeRow}>
          <Text style={[styles.arcTime, styles.arcTimeFlat]} allowFontScaling={false}>{timeStr.slice(0, -1)}</Text>
          <RollingDigit digit={timeStr.slice(-1)} style={[styles.arcTime, styles.arcTimeFlat]} height={66} reduceMotion={reduceMotion} />
        </View>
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

function StepButton({ icon, label, disabled, onPress }) {
  return (
    <TouchableOpacity
      style={[dlg.stepBtn, disabled && { opacity: 0.35 }]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons name={icon} size={22} color={Dome.gold} />
    </TouchableOpacity>
  );
}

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
          { useNativeDriver: true } // opacities only: computed natively, not per frame on JS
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
  // sessionCount: sessions already done on this point (null = unknown → the
  // card shows no "Nth session"); rank: its slot on Train (-1 = past the
  // slots); bonus: an unlocked bonus point (More focus points).
  const { focusPointId, sessionId, rank = 0, sessionCount = 0, bonus = false, couple = false, coupleId = null,
    partnerView = false, partnerStartedAt = null, partnerDuration = null,
    focusPointData = null } = route.params || {};
  // DEV ONLY (src/dev/DevCoupleSession): render a state with sample names and
  // no network — { state: 'start'|'active'|'sheet', me, partner, coach,
  // fromCouple, duration, timeLeft }. Ignored in release builds.
  const preview = __DEV__ ? (route.params?.preview || null) : null;
  const [focusPoint, setFocusPoint] = useState(null);
  const [classInputs, setClassInputs] = useState([]);
  const [notesLoading, setNotesLoading] = useState(true);
  const [selectedInput, setSelectedInput] = useState(null);
  const [duration, setDuration] = useState(preview?.duration || 15);
  const [sessionActive, setSessionActive] = useState(false);
  const [watching, setWatching] = useState(null);
  const watchPoint = useMemo(() => (focusPoint?.id && !preview ? {
    key: focusPoint.id, rowIds: [focusPoint.id], table: focusPoint.couple_id ? 'couple_focus_points' : 'focus_points', offsetSec: focusPoint.lesson_offset_sec ?? null,
  } : null), [focusPoint, preview]);
  const pointVideos = usePointVideos(watchPoint ? focusPoint.class_input_id : null, watchPoint ? [watchPoint] : NO_POINTS);
  const watchedWhileOn = useRef(false);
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

  // The app assistant (the same sheet as on the tabs), told about this focus point.
  const [asking, setAsking] = useState(false);

  // DF-Motion-Timer: Reduce Motion skips every timer animation; a pause/resume
  // tap cross-fades the running and paused layouts (250 ms) and pops the new
  // main button (SessionControls `pop`). Not on the first start.
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
  }, []);
  const pauseToggledRef = useRef(false);
  const pauseFade = useRef(new Animated.Value(1)).current;
  function fadeLayoutIn() {
    pauseToggledRef.current = true;
    if (reduceMotion) { pauseFade.setValue(1); return; }
    pauseFade.setValue(0);
    Animated.timing(pauseFade, { toValue: 1, duration: 250, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }

  const [timeLeft, setTimeLeft] = useState(preview?.timeLeft ?? (preview?.duration || 15) * 60);

  // DEV ONLY: the running layout (DP-Couple-Active) without a real session.
  useEffect(() => {
    if (preview?.state === 'active') setSessionActive(true);
  }, []);

  // The pair, for a couple session ("Couple focus · with Theo", AL TL) and for
  // the "?" sheet ("It's for Theo"). First names / full names, read only.
  const [pair, setPair] = useState(preview ? { me: preview.me || '', partner: preview.partner || '' } : null);
  // The dancer's own focus point came from a couple lesson → the "?" (Not for me).
  const [fromCoupleLesson, setFromCoupleLesson] = useState(!!preview?.fromCouple);
  // The couple that lesson was for: the "?" names that couple's partner, and
  // drops "It's for <partner>" when the dancer is no longer in it.
  const [lessonCoupleId, setLessonCoupleId] = useState(null);
  const [notForMeOpen, setNotForMeOpen] = useState(preview?.state === 'sheet');
  useEffect(() => {
    if (preview || !(couple || fromCoupleLesson)) return undefined;
    let alive = true;
    (async () => {
      try {
        const [me, ps] = await Promise.all([
          getUser().catch(() => null),
          getPartnerState().catch(() => ({ kind: 'none' })),
        ]);
        let partner = ps?.kind === 'guest' ? ps.firstName : ps?.kind === 'linked' ? ps.name : '';
        let coupleNow = ps?.kind === 'guest' || ps?.kind === 'linked' ? ps.coupleId || null : null;
        if (!partner || !coupleNow) {
          const c = await getMyCouple().catch(() => null);
          if (!partner) partner = c?.partner?.name && c.partner.name !== 'Partner' ? c.partner.name : '';
          if (!coupleNow) coupleNow = c?.coupleId || null;
        }
        if (alive) setPair({ me: me?.name || '', partner: partner || '', coupleId: coupleNow });
      } catch { /* labels fall back to plain copy */ }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [couple, fromCoupleLesson]);
  const partnerFirst = (pair?.partner || '').trim().split(/\s+/)[0] || '';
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
  const OVERRUN_FIRST_PROMPT_SEC = OVERRUN_PROMPT_SEC;
  const OVERRUN_EXTEND_SEC = 5 * 60;
  const OVERRUN_AUTO_STOP_MS = OVERRUN_ANSWER_SEC * 1000;
  const [overrunModalOpen, setOverrunModalOpen] = useState(false);
  const overrunModalOpenRef = useRef(false);
  const overrunNextThresholdRef = useRef(OVERRUN_FIRST_PROMPT_SEC);
  const overrunTriggerSecRef = useRef(OVERRUN_FIRST_PROMPT_SEC);
  const overrunAutoStopTimerRef = useRef(null);
  // Forgotten timer (see utils/forgottenSession): { minutes, max } while we ask
  // "How long did you train?".
  const [forgotten, setForgottenState] = useState(null);
  const forgottenRef = useRef(null);
  const setForgotten = (v) => { forgottenRef.current = v; setForgottenState(v); };
  const [showFeelingModal, setShowFeelingModalState] = useState(false);
  // The end of the session (SessionDoneFlow): minutes trained, and the
  // readiness before / after this session (undefined while it loads).
  const [doneMinutes, setDoneMinutes] = useState(0);
  const [doneMoment, setDoneMoment] = useState(undefined);
  const [coachFirst, setCoachFirst] = useState('');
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
  const startingRef = useRef(false);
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
        // Smooth height transition from skeleton → real content — only when it
        // was fetched: with the row in the params this runs on mount, and would
        // animate every layout of the commit mid push-transition.
        if (!focusPointData) LayoutAnimation.configureNext({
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
          // The "?" shows only on a point that came from a couple lesson: one
          // read of its source class (the point itself is the dancer's own —
          // getFocusPointById filters on user_id).
          const clsId = fp.source_class_input_id || fp.class_input_id;
          if (clsId && !partnerView && !preview) {
            supabase.from('class_inputs').select('lesson_type, couple_id').eq('id', clsId).maybeSingle()
              .then(({ data }) => {
                if (data?.lesson_type === 'couple' || data?.couple_id) {
                  setLessonCoupleId(data.couple_id || null);
                  setFromCoupleLesson(true);
                }
              })
              .catch(() => {});
          }
          const inputs = preview ? [] : await getClassInputsForFocus(fp.name).catch(() => []);
          setClassInputs(inputs);
        }
      }
      setNotesLoading(false);
    }
    loadData();
  }, [focusPointId]);

  useFocusEffect(useCallback(() => {
    const existing = getActiveSession();
    if (existing && existing.sessionId === sessionId) {
      const remaining = Math.floor(getSessionTimeLeft());
      setDuration(existing.duration);
      overrunNextThresholdRef.current = existing.overrunNextSec || OVERRUN_FIRST_PROMPT_SEC;
      setTimeLeft(Math.max(0, remaining));
      setSessionActive(true);
      if (existing.pausedRemaining !== undefined) {
        setSessionPaused(true);
        // Paused in overtime: the clock reads 00:00 + the overtime it had.
        const over = Math.max(0, Math.floor(practicedSeconds(existing) - existing.duration * 60));
        overTimeRef.current = over;
        setOverTime(over);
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
          !forgottenRef.current &&
          !sessionCompletedRef.current &&
          !showFeelingModalRef.current &&
          !showStopConfirmRef.current
        ) {
          if (!askIfForgotten()) openOverrunModal();
        }
      }
    }, 1000);
  }

  async function startSession() {
    // One start per session: a double tap used to await the Live Activity
    // twice and start two of them (and two intervals).
    if (startingRef.current || (sessionId && getActiveSession()?.sessionId === sessionId)) return;
    startingRef.current = true;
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
    setActiveSession({ sessionId, focusPointId, focusPointName: focusPoint?.name, rank, sessionCount, bonus, duration, startedAt, liveActivityId, couple, coupleId });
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
    // Kept with the session: leaving the screen must not forget the yes.
    const s = getActiveSession();
    if (s) setActiveSession({ ...s, overrunNextSec: overrunNextThresholdRef.current });
    overrunModalOpenRef.current = false;
    setOverrunModalOpen(false);
  }

  function confirmStopOverrun() {
    cancelOverrunAutoStop();
    overrunModalOpenRef.current = false;
    setOverrunModalOpen(false);
    handleEndSession();
  }

  // The timer ran on long after the check would have ended the session: don't
  // trust the clock, ask. True when the question is now on screen.
  function askIfForgotten() {
    const s = getActiveSession();
    const trained = practicedSeconds(s);
    if (!isForgottenSession(s, trained)) return false;
    // The training is over: free the partner now, not after the answer.
    if (couple && coupleId && !s.lockReleased) {
      releaseCoupleLock(coupleId);
      setActiveSession({ ...s, lockReleased: true });
    }
    const max = maxTrainedMinutes(trained);
    setForgotten({ minutes: Math.min(s.duration || duration, max), max });
    return true;
  }

  function confirmForgotten() {
    const s = getActiveSession();
    const answer = forgottenRef.current;
    setForgotten(null);
    if (!s || !answer) return;
    setActiveSession(withTrainedMinutes(s, answer.minutes));
    handleEndSession();
  }

  function discardForgotten() {
    setForgotten(null);
    handleCancelShortSession();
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
    // From the real start: a phone locked for two days answers two days late.
    const fakeStartedAt = getActiveSession()?.startedAt || Date.now() - capMinutes * 60_000;
    const cappedEnd = fakeStartedAt + capMinutes * 60_000;
    if (couple && coupleId) {
      await completeCoupleTrainingSession(coupleId, focusPointId, null, 'Auto stopped after no response to overtime check.', fakeStartedAt, null, cappedEnd);
    } else {
      await completeTrainingSession(
        sessionId,
        null,
        'Auto stopped after no response to overtime check.',
        focusPointId,
        fakeStartedAt,
        null,
        cappedEnd,
      );
    }
    const active = getActiveSession();
    if (active?.liveActivityId) {
      laEndFocusPoint(active.liveActivityId, false).catch(() => {});
    }
    clearActiveSession();
    markTrainStale();
    navigation.goBack();
  }

  function pauseSession() {
    if (intervalRef.current) clearInterval(intervalRef.current);
    fadeLayoutIn();
    setSessionPaused(true);
    // Freeze HomeScreen countdown by storing remaining seconds, and the time
    // trained so far (it keeps any overtime, which timeLeft = 0 would lose).
    const existing = getActiveSession();
    if (existing) {
      const pausedElapsed = Math.max(0, (Date.now() - existing.startedAt) / 1000);
      setActiveSession({ ...existing, pausedRemaining: timeLeft, pausedElapsed });
    }
    if (existing?.liveActivityId) {
      laUpdateFocusPoint(existing.liveActivityId, { isPaused: true }).catch(() => {});
    }
  }

  function resumeSession() {
    fadeLayoutIn();
    setSessionPaused(false);
    // Shift startedAt forward by the paused time so elapsed math resumes where
    // it stopped — overtime included (timeLeft is 0 in overtime).
    const existing = getActiveSession();
    const trained = existing ? practicedSeconds(existing) : duration * 60 - timeLeft;
    const newStartedAt = Date.now() - Math.round(trained * 1000);
    if (existing) setActiveSession({ ...existing, startedAt: newStartedAt, pausedRemaining: undefined, pausedElapsed: undefined });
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
    startingRef.current = false;
  }

  // The coach of this point's style (a 2-style dancer has one per style).
  const fpDances = Array.isArray(focusPoint?.dance) ? focusPoint.dance : focusPoint?.dance ? [focusPoint.dance] : [];
  const fpCategory = categoryFromDances(fpDances);
  useEffect(() => {
    if (preview) { setCoachFirst(preview.coach || ''); return; }
    getMyCoach(fpCategory).then((c) => setCoachFirst((c?.name || '').trim().split(/\s+/)[0] || '')).catch(() => {});
  }, [fpCategory]);

  // "?" → Confirm: hand the point to the partner, the couple, or the coach.
  // It is no longer the dancer's, so the screen closes.
  async function handleRedirect(choice) {
    try {
      await redirectFocus(focusPointId, choice);
    } catch (err) {
      Alert.alert(
        'Could not save',
        err?.code === 'GUEST_NOT_LIVE'
          ? "This isn't switched on yet. Your focus point stays as it is."
          : 'Please check your connection and try again.',
      );
      return;
    }
    markTrainStale(); // the point leaves Train now, not after its 60 s cache
    // The list it goes back to shows "<Name> is now Theo's · Undo" (DP-NotForMe-Done).
    postRedirectToast({ focusPointId, name: focusPoint?.name, choice, partnerFirst, coachFirst });
    setNotForMeOpen(false);
    navigation.goBack();
  }

  // When the end flow opens: how long it was, and what it did to readiness.
  // The session isn't saved yet, so the readiness read now is the "before";
  // the "after" counts this session on its focus point (up to its target).
  useEffect(() => {
    if (!showFeelingModal) { setDoneMoment(undefined); return undefined; }
    const act = getActiveSession();
    setDoneMinutes(Math.max(1, Math.round((act ? practicedSeconds(act) : duration * 60 - timeLeft + (overTimeRef.current || 0)) / 60)));
    let alive = true;
    (async () => {
      try {
        const dances = Array.isArray(focusPoint?.dance) ? focusPoint.dance : focusPoint?.dance ? [focusPoint.dance] : [];
        const category = categoryFromDances(dances);
        const r = couple && coupleId
          ? await getCoupleReadiness(coupleId, category)
          : await getLessonReadiness(null, category);
        const focuses = r?.focuses || [];
        const mine = focuses.find((f) => f.focusPointId === focusPointId);
        // A bonus point (More focus points): the base stays at 100+%, the
        // bonus share advances. None of these keys on an older server.
        const bonusPt = !mine && r?.plus && Array.isArray(r.bonus) ? r.bonus.find((b) => b.focusPointId === focusPointId) : null;
        if (bonusPt && bonusPt.target > 0) {
          const bT = r.bonus.reduce((n, b) => n + (b.target || 0), 0);
          const bD = r.bonus.reduce((n, b) => n + Math.min(b.done || 0, b.target || 0), 0);
          const g = (bonusPt.done || 0) < bonusPt.target ? 1 : 0;
          if (alive) {
            setDoneMoment({
              before: 100, after: 100,
              done: Math.min(bonusPt.target, (bonusPt.done || 0) + 1), target: bonusPt.target,
              bonus: { from: bT ? bD / bT : 0, to: bT ? (bD + g) / bT : 0 },
            });
          }
          return;
        }
        if (!mine || !(mine.target > 0)) { if (alive) setDoneMoment(null); return; }
        const sumT = focuses.reduce((n, f) => n + (f.target || 0), 0);
        const sumD = focuses.reduce((n, f) => n + Math.min(f.done || 0, f.target || 0), 0);
        const gain = (mine.done || 0) < mine.target ? 1 : 0;
        const before = sumT ? (sumD / sumT) * 100 : 0;
        const after = sumT ? ((sumD + gain) / sumT) * 100 : 0;
        if (alive) setDoneMoment({ before, after, done: Math.min(mine.target, (mine.done || 0) + 1), target: mine.target });
      } catch {
        if (alive) setDoneMoment(null);
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showFeelingModal]);

  // "Train once more": save this one, then a fresh session on the same point.
  async function handleAgain(feeling, note) {
    await handleSave(feeling, note, { stay: true });
    const nextId = await startTrainingSession(focusPointId, null).catch(() => null);
    navigation.replace('FocusSession', {
      focusPointId, sessionId: nextId, rank, bonus, sessionCount: sessionCount == null ? null : sessionCount + 1, focusPointData: focusPoint,
    });
  }

  function handleEndSession() {
    // Sessions shorter than 3 minutes don't count — same threshold a coach
    // uses to validate a focus point during class. Block here with a prompt
    // instead of going straight to the feeling modal so the student can
    // either commit to a real session or scrap this attempt.
    const active = getActiveSession();
    if (active?.startedAt) {
      // Time trained — a pause doesn't count.
      const elapsedSec = Math.floor(practicedSeconds(active));
      if (elapsedSec < MIN_SESSION_SECONDS) {
        setShortSessionElapsed(elapsedSec);
        setShowShortSessionPrompt(true);
        return;
      }
      if (askIfForgotten()) return;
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
    if (couple && coupleId) {
      releaseCoupleLock(coupleId);
      const a = getActiveSession();
      if (a) setActiveSession({ ...a, lockReleased: true }); // stops the heartbeat
    }
    // Freeze the time trained at the end, so the save (after the feeling
    // modal, however long it stays open) records the session, not the wait.
    const ended = getActiveSession();
    if (ended && ended.pausedElapsed === undefined) {
      setActiveSession({ ...ended, pausedElapsed: practicedSeconds(ended) });
    }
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

  async function handleSave(feeling, note, { stay = false } = {}) {
    if (sessionCompletedRef.current) return;
    sessionCompletedRef.current = true;
    const active = getActiveSession();
    // Pauses (and the time spent on the end flow) aren't practice.
    const startedAtMs = effectiveStartedAt(active);
    try {
      if (couple && coupleId) {
        await completeCoupleTrainingSession(coupleId, focusPointId, feeling, note, startedAtMs, null, active?.completedAt);
      } else {
        await completeTrainingSession(sessionId, feeling, note, focusPointId, startedAtMs, null, active?.completedAt);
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
    markTrainStale(); // readiness / drills moved: Train refetches on return
    if (stay) return;
    setShowFeelingModal(false);
    navigation.goBack();
  }

  const domeTop = useDomeTop();
  const progress = sessionActive ? 1 - timeLeft / (duration * 60) : sessionDone ? 1 : 0;
  const slotLabel = couple ? 'Couple focus' : bonus ? 'Bonus focus' : rank === 0 ? 'Main focus' : 'Secondary focus';
  // DP-Couple-Active: while a couple session runs, the card names the partner
  // and shows the pair's initials.
  const withPartner = couple && sessionActive && !!partnerFirst;
  const cardLabel = withPartner
    ? `Couple focus · with ${partnerFirst}`
    : sessionCount == null ? slotLabel : `${slotLabel} · ${getSessionLabel(sessionCount).toLowerCase()}`;
  // DP-NotForMe-Start: the "?" on the start of the dancer's own point from a couple lesson.
  // Hidden in the live app until the guest-partner backend is on (GUEST_LIVE); the dev preview shows it.
  const showNotForMe = (GUEST_LIVE || !!preview) && !couple && !partnerView && fromCoupleLesson && !sessionActive && !sessionDone;

  const dataReady = !!focusPoint;
  const { width: winW } = useWindowDimensions();

  // Layout states of the Dome design: before start (DF-Start), running
  // (DF-Active, compact timer when the card is read in full or the assistant
  // is open: DF-Active-More), paused (DX-Session-Paused).
  const isPaused = sessionActive && sessionPaused && !partnerView;
  // The moment filmed for this point (design page 14): "Watch", before and during
  // the session. Watching stops the clock, closing starts it again.
  const watchable = !sessionDone && !partnerView && watchPoint ? pointVideos.of(watchPoint) : null;
  const watch = () => {
    if (!watchable) return;
    watchedWhileOn.current = sessionActive && !sessionPaused;
    if (watchedWhileOn.current) pauseSession();
    setWatching({ ...watchable, n: null, name: focusPoint?.name });
  };
  const watched = () => { setWatching(null); if (watchedWhileOn.current) { watchedWhileOn.current = false; resumeSession(); } };
  const compactTimer = sessionActive && contextExpanded;
  const showFullCard = !sessionActive || contextExpanded;
  const hasMore = sessionActive
    ? !!(focusPoint?.subtitle || focusPoint?.context || focusPoint?.coach_note)
    : !!focusPoint?.context;

  return (
    <CoupleTone on={!!couple}>
    <View style={{ flex: 1, backgroundColor: Dome.bg }}>
    <DomeBackground />
    <View style={[styles.safe, { paddingTop: domeTop }]}>

      {/* ── Fixed header ── */}
      <View style={styles.header}>
        <BackPill label={backLabelFor(navigation, route)} onPress={() => navigation.goBack()} />
      </View>

      {isPaused ? (
        /* ── Paused (DX-Session-Paused) ── */
        <Animated.View style={{ flex: 1, opacity: pauseFade }}>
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
            onAssistant={() => setAsking(true)}
            pop={pauseToggledRef.current}
            reduceMotion={reduceMotion}
          />
          </View>
        </Animated.View>
      ) : (
      <Animated.View style={{ flex: 1, opacity: pauseFade }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>

          {/* Timer — above the card once the session runs */}
          {sessionActive && !sessionDone && (
            compactTimer
              ? <LineTimer progress={progress} timeLeft={timeLeft} duration={duration} overTime={overTime} />
              : <ArcTimer width={winW} progress={progress} timeLeft={timeLeft} duration={duration} overTime={overTime} reduceMotion={reduceMotion} />
          )}

          {/* Focus Card — expands downward to include AI chat, same as "read more" */}
          <DomeCard
            tone="cool"
            style={[styles.focusCard, sessionActive && { marginTop: compactTimer ? 18 : 10 }]}
            contentStyle={[styles.focusCardInner, sessionActive && !contextExpanded && { paddingTop: 17, paddingBottom: 13 }]}
          >
            {/* Skeleton bones — visible while loading */}
            {!dataReady && <SessionSkeletonBones />}

            {/* Real content — fades in when data arrives */}
            {dataReady && (
            <Animated.View style={{ opacity: contentFade }}>

            {withPartner ? (
              <View style={styles.labelRow}>
                <Text style={[styles.sessionLabel, { flex: 1 }]} numberOfLines={1}>{cardLabel}</Text>
                <PairAvatars me={pair?.me} partner={pair?.partner} size={24} />
              </View>
            ) : (
              <Text style={[styles.sessionLabel, showNotForMe && { paddingRight: 30 }]}>{cardLabel}</Text>
            )}
            <Text style={[styles.focusName, sessionActive && styles.focusNameActive]}>{focusPoint?.name || '—'}</Text>

            {/* Subtitle / context / coach note */}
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
              {watchable ? (
                <TouchableOpacity style={[styles.watchBtn, hasMore ? styles.watchBeside : null]} onPress={watch} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="Watch the video of this focus point">
                  <View style={styles.watchDot}><PlayGlyph size={14} color="#000000" /></View>
                  <Text style={styles.watchText}>Watch</Text>
                </TouchableOpacity>
              ) : null}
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

            </Animated.View>
            )}
            {showNotForMe ? (
              <TouchableOpacity
                onPress={() => setNotForMeOpen(true)}
                activeOpacity={0.7}
                style={styles.notForMeBtn}
                accessibilityRole="button"
                accessibilityLabel="Not for me?"
                accessibilityHint="Say who this focus point is really for"
              >
                <View style={styles.notForMeRing}>
                  <Text style={styles.notForMeText} allowFontScaling={false}>?</Text>
                </View>
              </TouchableOpacity>
            ) : null}
          </DomeCard>

          {/* Middle area: drill + duration — overflow:hidden clips as the card expands, same as "read more" */}
          <View
            style={{ flex: 1, overflow: 'hidden' }}
          >
            {!sessionDone && focusPoint?.drill ? (() => {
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
              // DP-Couple-Start: a couple drill is danced together.
              if (couple && !chips.some((c) => /partner/i.test(c))) chips.push('With partner');
              return (
                <View style={[styles.drillCard, couple && !sessionActive && { marginTop: 16 }, { flexShrink: 1, overflow: 'hidden' }]}>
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
              // Always sits at the bottom, right above Start session, however
              // long the focus point and drill above it are.
              <View style={{ marginTop: 'auto', paddingTop: 16, paddingBottom: 13, flexShrink: 0 }}>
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
                disabled={!dataReady}
                height={60}
                style={{ flex: 1 }}
              />
              {dataReady && <AssistantButton onPress={() => setAsking(true)} />}
            </View>
          )}

          {sessionActive && !sessionPaused && !partnerView && (
            <SessionControls
              onPause={pauseSession}
              holdAnim={stopHoldAnim}
              onHoldEnd={handleEndSession}
              showAssistant={dataReady}
              onAssistant={() => setAsking(true)}
              pop={pauseToggledRef.current}
              reduceMotion={reduceMotion}
            />
          )}

          {(partnerView || sessionDone) && dataReady && (
            <View style={[styles.ctaRow, { justifyContent: 'flex-end' }]}>
              <AssistantButton onPress={() => setAsking(true)} />
            </View>
          )}

        </View>
      </Animated.View>
      )}

      {/* ── Modals (portal, position in the tree doesn't matter) ── */}
      <AssistantSheet
        visible={asking}
        role="student"
        navigation={navigation}
        focus={focusPoint ? { ...focusPoint, couple: !!(couple && coupleId) } : null}
        onClose={() => setAsking(false)}
      />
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

      <SessionDoneFlow
        visible={showFeelingModal}
        focusName={focusPoint?.name || ''}
        minutes={doneMinutes}
        moment={doneMoment}
        coachFirst={coachFirst}
        onSave={handleSave}
        onAgain={couple ? null : handleAgain}
        pair={couple && partnerFirst ? { me: pair?.me || '', partner: pair?.partner || '', partnerFirst } : null}
        couple={!!couple}
      />

      <PointPlayer open={watching} onClose={watched} />
      <NotForMeSheet
        visible={notForMeOpen}
        partnerFirst={partnerFirst}
        partnerAvailable={!lessonCoupleId || !pair || pair.coupleId === undefined || pair.coupleId === lessonCoupleId}
        coachFirst={coachFirst}
        onConfirm={handleRedirect}
        onClose={() => setNotForMeOpen(false)}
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

      {/* Forgotten timer: no backdrop dismiss, the session needs an answer. */}
      <DomeDialog visible={!!forgotten}>
        <Text style={[dlg.title, { textAlign: 'center' }]}>How long did you train?</Text>
        <Text style={[dlg.body, { textAlign: 'center' }]}>
          Your timer kept running after your {duration} min. Set the time you really trained.
        </Text>
        <View style={dlg.stepper}>
          <StepButton icon="remove" label="Less time" disabled={!forgotten || forgotten.minutes <= TRAINED_STEP_MIN} onPress={() => setForgotten({ ...forgotten, minutes: stepTrainedMinutes(forgotten.minutes, -1, forgotten.max) })} />
          <Text style={dlg.stepValue} accessibilityLiveRegion="polite">{forgotten?.minutes ?? duration} min</Text>
          <StepButton icon="add" label="More time" disabled={!forgotten || forgotten.minutes >= forgotten.max} onPress={() => setForgotten({ ...forgotten, minutes: stepTrainedMinutes(forgotten.minutes, 1, forgotten.max) })} />
        </View>
        <View style={dlg.actions}>
          <GoldButton label="Save this time" onPress={confirmForgotten} height={52} full />
          <TouchableOpacity style={dlg.textBtn} activeOpacity={0.7} onPress={discardForgotten} accessibilityRole="button">
            <Text style={dlg.textBtnText}>I didn't train</Text>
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
    </CoupleTone>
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
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  // DP-NotForMe-Start: a 28pt ring in a 44pt target, 8pt in from the card's corner.
  notForMeBtn: {
    position: 'absolute',
    top: 9,
    right: 9,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notForMeRing: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  notForMeText: {
    fontFamily: Fonts.medium,
    fontSize: 15,
    lineHeight: 19,
    color: Dome.fg1,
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
  watchBtn: { alignSelf: 'flex-end', height: 44, marginTop: 8, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', backgroundColor: 'rgba(255,255,255,0.09)', flexDirection: 'row', alignItems: 'center', gap: 9, paddingLeft: 7, paddingRight: 16, zIndex: 2 },
  watchBeside: { position: 'absolute', right: -5, bottom: 0 },
  watchDot: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  watchText: { fontFamily: Fonts.medium, fontSize: 15.5, color: Dome.fg1 },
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
  // The time is a row (minutes + the rolling last digit): the Michroma drop
  // moves to the row so the digit's clip box stays on the line box.
  arcTimeRow: { flexDirection: 'row', transform: [{ translateY: 11 }] },
  arcTimeFlat: { transform: [] },
  rollDigit: { position: 'absolute', left: 0, right: 0, top: 0, textAlign: 'center' },
  arcDot: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#FFF3CF',
    shadowColor: '#F9DF9B',
    shadowOpacity: 0.8,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 0 },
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
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 22,
  },
  stepBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Dome.goldWash,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(240,194,74,0.30)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValue: {
    fontFamily: Fonts.medium,
    fontSize: 34,
    lineHeight: 42,
    color: Dome.fg1,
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

