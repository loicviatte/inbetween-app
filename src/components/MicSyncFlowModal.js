// ───────────────────────────────────────────────────────────────────────
// MicSyncFlowModal — the v2 full-screen DJI mic sync experience, in the Dome
// design (the same frame as the one-time setup, artboards DK-Clip*).
//
// Purely presentational: every bit of state comes from DjiSyncContext. The
// phase drives which screen shows:
//   waiting → Connect   syncing → Importing   done → Complete   error → Error
//
// It's mounted once at the coach-navigator level (inside DjiSyncProvider) so
// it overlays every coach screen. Visibility = context.flowOpen.
// ───────────────────────────────────────────────────────────────────────

import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Animated,
  Easing,
  ActivityIndicator,
} from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import Svg, { Circle, Defs, RadialGradient, Stop, Rect } from 'react-native-svg';
import { Fonts } from '../theme';
import { Dome, DomeType } from '../theme/dome';
import { DomeBackground, DomeCard, Glass, GoldButton, GhostButton, DOME_TOP } from './dome';
import { useDjiSync } from '../context/DjiSyncContext';
import { BrowseTabChip, NoNameChip } from './DjiFilesChips';

const MIC_IMG = require('../../assets/dji-setup/dji-mic2.webp');

const RED_SOFT = '#E89A8C';
const RING_C = 2 * Math.PI * 48; // circumference for the r=48 orbital ring

// ─── Formatters ─────────────────────────────────────────────────────────
function fmtSize(bytes) {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${Math.round(mb)} MB`;
}
function fmtRuntime(sec) {
  if (!sec || sec <= 0) return '0m';
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}`;
  return `${m} min`;
}
function fmtEta(sec) {
  if (sec == null) return null;
  if (sec < 60) return `~${Math.max(1, sec)}s left`;
  return `~${Math.round(sec / 60)} min left`;
}

// Gently pulsing text — used for the live stage label so the coach reads it as
// "working" even while the % is frozen during the mic-read + transcode phases.
function PulseText({ children, style }) {
  const v = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(v, {
          toValue: 0.35,
          duration: 720,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(v, {
          toValue: 1,
          duration: 720,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    anim.start();
    return () => anim.stop();
  }, [v]);
  return <Animated.Text style={[style, { opacity: v }]}>{children}</Animated.Text>;
}

export default function MicSyncFlowModal() {
  const sync = useDjiSync();
  // Read insets from the app-level SafeAreaProvider (always measured/correct)
  // rather than a SafeAreaView INSIDE the <Modal>: the modal presents in a
  // separate native container whose inset measurement races to 0 on ~half of
  // opens, cropping the close button + bottom actions against the screen edge.
  const insets = useSafeAreaInsets();
  if (!sync) return null;

  const {
    flowOpen,
    phase,
    progressPct,
    fileIdx,
    fileTotal,
    fileSizeBytes,
    etaSec,
    stageLabel,
    imported,
    unmatched,
    pendingReview,
    awaitingAudioCount,
    unplaceable,
    cutShort,
    micSpace,
    lowMicSpace,
    summary,
    errorInfo,
    runInBackground,
    cancelFlow,
    retry,
    acknowledgeDone,
    micConnectedCheck,
    openGrantInstructions,
    pickFolderFromInstructions,
  } = sync;

  return (
    <FlowBody
      {...{
        insets, flowOpen, phase, progressPct, fileIdx, fileTotal, fileSizeBytes, etaSec, stageLabel, imported,
        unmatched, pendingReview, awaitingAudioCount, unplaceable, cutShort, micSpace, lowMicSpace, summary,
        errorInfo, runInBackground, cancelFlow, retry, acknowledgeDone, micConnectedCheck, openGrantInstructions,
        pickFolderFromInstructions,
      }}
    />
  );
}

// The four phases on one Dome page: a 48pt top bar (close · step dots), the
// hero and its copy, then the gold action with a 44pt line under it — the
// same frame as the one-time setup, so the two read as one flow.
const PHASE_DOT = { waiting: 1, granting: 1, syncing: 2, done: 3 };

function FlowBody({
  insets, flowOpen, phase, progressPct, fileIdx, fileTotal, fileSizeBytes, etaSec, stageLabel, imported, unmatched,
  pendingReview, awaitingAudioCount, unplaceable, cutShort, micSpace, lowMicSpace, summary, errorInfo,
  runInBackground, cancelFlow, retry, acknowledgeDone, micConnectedCheck, openGrantInstructions,
  pickFolderFromInstructions,
}) {
  // After a bit on the Connect screen with no auto-detection, surface a subtle
  // "Nothing happening?" link. Tapping it reveals "Is your mic connected?" +
  // the confirm button — so a coach who's slow to plug in isn't rushed into
  // re-granting folder access (and mis-picking a folder).
  const [helperVisible, setHelperVisible] = useState(false);
  const [micQuestionOpen, setMicQuestionOpen] = useState(false);
  useEffect(() => {
    if (phase !== 'waiting') {
      setHelperVisible(false);
      setMicQuestionOpen(false);
      return;
    }
    const t = setTimeout(() => setHelperVisible(true), 15000);
    return () => clearTimeout(t);
  }, [phase]);

  const dot = PHASE_DOT[phase] || 0;
  const isErr = phase === 'error';

  return (
    <Modal
      visible={flowOpen}
      animationType="slide"
      transparent={false}
      onRequestClose={cancelFlow}
      statusBarTranslucent
    >
      <View style={s.stage}>
        <DomeBackground />
        <View
          style={[
            s.safe,
            {
              paddingTop: Math.max(insets.top, DOME_TOP) - 4,
              paddingBottom: Math.max(insets.bottom, 34) + 6,
            },
          ]}
        >
          {/* Top bar: close · step dots */}
          <View style={s.topRow}>
            <View style={s.topSide}>
              <TouchableOpacity
                onPress={phase === 'syncing' ? runInBackground : cancelFlow}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel={phase === 'syncing' ? 'Run in background' : 'Close'}
              >
                <Glass radius={22} style={s.closeBtn}>
                  <Ionicons name={phase === 'syncing' ? 'chevron-down' : 'close'} size={19} color={Dome.fg1} />
                </Glass>
              </TouchableOpacity>
            </View>
            {dot > 0 ? (
              <View style={s.dots} accessibilityRole="image" accessibilityLabel={`Step ${dot} of 3`}>
                {[1, 2, 3].map((i) => <View key={i} style={[s.dot, i === dot && s.dotOn]} />)}
              </View>
            ) : <View />}
            <View style={s.topSide} />
          </View>

          {isErr ? (
            <View style={{ flex: 1 }}>
              <ErrorScreen
                errorInfo={errorInfo}
                fileIdx={fileIdx}
                fileTotal={fileTotal}
                onPrimary={errorInfo?.kind === 'no-access' ? openGrantInstructions : retry}
                onCancel={cancelFlow}
              />
            </View>
          ) : (
            <>
              <View style={{ flex: 1 }}>
                {phase === 'waiting' && <ConnectScreen />}
                {phase === 'granting' && <GrantInstructionsScreen />}
                {phase === 'syncing' && (
                  <ImportingScreen
                    progressPct={progressPct}
                    fileIdx={fileIdx}
                    fileTotal={fileTotal}
                    fileSizeBytes={fileSizeBytes}
                    etaSec={etaSec}
                    stageLabel={stageLabel}
                  />
                )}
                {phase === 'done' && (
                  // Complete is the one screen whose height varies: a summary row,
                  // and a maintenance notice when the mic needs something.
                  // Scrollable on a small phone when it doesn't fit.
                  <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }} showsVerticalScrollIndicator={false}>
                    <CompleteScreen
                      summary={summary}
                      imported={imported}
                      unmatched={unmatched}
                      pendingReview={pendingReview}
                      awaitingAudio={awaitingAudioCount}
                      unplaceable={unplaceable}
                      cutShort={cutShort}
                      micSpace={micSpace}
                      lowMicSpace={lowMicSpace}
                    />
                  </ScrollView>
                )}
              </View>

              {/* Bottom actions: the 58pt action, then a 44pt line */}
              <View style={s.bottom}>
                {phase === 'waiting' && (
                  <>
                    {micQuestionOpen ? (
                      <GoldButton
                        label="My mic is connected"
                        icon={<Ionicons name="hardware-chip-outline" size={18} color={Dome.onGold} />}
                        onPress={micConnectedCheck}
                        full
                        height={58}
                        style={s.cta}
                        textStyle={s.ctaT}
                      />
                    ) : (
                      <View style={s.status} accessibilityRole="progressbar">
                        <ActivityIndicator size="small" color={Dome.info} />
                        <Text style={s.statusT}>Waiting for your mic…</Text>
                      </View>
                    )}
                    {helperVisible && !micQuestionOpen ? (
                      <TouchableOpacity style={s.link} onPress={() => setMicQuestionOpen(true)} activeOpacity={0.6} accessibilityRole="button">
                        <Text style={s.linkT}>Nothing happening?</Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity style={s.link} onPress={cancelFlow} activeOpacity={0.6} accessibilityRole="button">
                        <Text style={s.linkT}>Cancel</Text>
                      </TouchableOpacity>
                    )}
                  </>
                )}
                {phase === 'granting' && (
                  <>
                    <GoldButton
                      label="Open Files"
                      icon={<Ionicons name="folder-open" size={17} color={Dome.onGold} />}
                      onPress={pickFolderFromInstructions}
                      full
                      height={58}
                      style={s.cta}
                      textStyle={s.ctaT}
                    />
                    <TouchableOpacity style={s.link} onPress={cancelFlow} activeOpacity={0.6} accessibilityRole="button">
                      <Text style={s.linkT}>Cancel</Text>
                    </TouchableOpacity>
                  </>
                )}
                {phase === 'syncing' && (
                  <>
                    <GhostButton label="Run in background" onPress={runInBackground} full height={58} textStyle={s.ghostT} style={s.ghost} />
                    <View style={s.link} />
                  </>
                )}
                {phase === 'done' && (
                  <>
                    <GoldButton label="Done" onPress={acknowledgeDone} full height={58} style={s.cta} textStyle={s.ctaT} />
                    <View style={s.link} />
                  </>
                )}
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

// The soft white light behind the hero (a 360pt radial, 7% white fading out
// by 65%, centred 40% down the 264pt stage).
function Halo() {
  return (
    <Svg pointerEvents="none" width={360} height={360} style={s.halo}>
      <Defs>
        <RadialGradient id="msHalo" cx="180" cy="180" r="180" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#ffffff" stopOpacity="0.07" />
          <Stop offset="0.65" stopColor="#ffffff" stopOpacity="0" />
        </RadialGradient>
      </Defs>
      <Rect x="0" y="0" width="360" height="360" fill="url(#msHalo)" />
    </Svg>
  );
}

// Eyebrow (with a status dot), title and body, left-aligned under the hero.
function Copy({ eyebrow, tone, title, children }) {
  const dotColor = tone === 'ok' ? Dome.success : tone === 'err' ? Dome.danger : Dome.gold;
  return (
    <View style={s.copy}>
      {!!eyebrow && (
        <View style={s.eyebrowRow}>
          <View style={[s.eyebrowDot, { backgroundColor: dotColor }]} />
          {typeof eyebrow === 'string' ? <Text style={s.eyebrow}>{eyebrow}</Text> : eyebrow}
        </View>
      )}
      <Text style={s.h1}>{title}</Text>
      {children ? <Text style={s.p}>{children}</Text> : null}
    </View>
  );
}

// ─── Mic image with an optional badge overlay ────────────────────────────
// `children` render BEHIND the mic (e.g. the orbital ring); `centerOverlay`
// renders IN FRONT of it, centered (e.g. the offline / no-access badge).
function MicArt({ children, dim, badge, badgeErr, badgeOk, centerOverlay, blur, compact }) {
  return (
    <View style={[s.hero, compact && { height: 212 }]}>
      <Halo />
      <View style={s.micHero}>
        {children}
        <Image
          source={MIC_IMG}
          style={[s.micImg, dim && { opacity: 0.55 }]}
          contentFit="contain"
          blurRadius={blur ? 6 : 0}
        />
        {centerOverlay && (
          <View style={s.centerOverlay} pointerEvents="none">
            {centerOverlay}
          </View>
        )}
        {badge && (
          <View style={[s.badge, badgeErr && s.badgeErr, badgeOk && s.badgeOk]}>{badge}</View>
        )}
      </View>
    </View>
  );
}

// ─── Connect (waiting) ───────────────────────────────────────────────────
function ConnectScreen() {
  const p1 = useRef(new Animated.Value(0)).current;
  const p2 = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const mk = (v, delay) =>
      Animated.loop(
        Animated.timing(v, {
          toValue: 1,
          duration: 2200,
          delay,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
      );
    const a = mk(p1, 0);
    const b = mk(p2, 750);
    a.start();
    b.start();
    return () => {
      a.stop();
      b.stop();
    };
  }, [p1, p2]);

  const ring = (v) => ({
    transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.62, 1.15] }) }],
    opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }),
  });

  return (
    <>
      <MicArt>
        <Animated.View style={[s.pulse, ring(p1)]} pointerEvents="none" />
        <Animated.View style={[s.pulse, ring(p2)]} pointerEvents="none" />
      </MicArt>
      <Copy eyebrow="Waiting for your mic" title="Plug in your receiver">
        Connect the USB-C receiver to your phone. We pick it up on our own.
      </Copy>
    </>
  );
}

// ─── Grant access (guided folder-pick instructions) ─────────────────────
function GrantInstructionsScreen() {
  return (
    <>
      <Copy eyebrow="One-time setup" title="Point us to your mic">Tap Open Files, then:</Copy>
      <DomeCard tone="cool" style={s.listCard} contentStyle={s.listCardIn}>
        <View style={s.row}>
          <Text style={s.rowN}>1</Text>
          <View style={s.rowBody}>
            <Text style={s.rowT}>Tap Browse at the bottom</Text>
            <View style={s.chip}><BrowseTabChip /></View>
          </View>
        </View>
        <View style={[s.row, s.rowLine]}>
          <Text style={s.rowN}>2</Text>
          <View style={s.rowBody}>
            <Text style={s.rowT}>Tap NO NAME under Locations</Text>
            <View style={s.chip}><NoNameChip /></View>
            <Text style={s.rowS}>If NO NAME isn’t there, make sure the mic is on.</Text>
          </View>
        </View>
        <View style={[s.row, s.rowLine]}>
          <Text style={s.rowN}>3</Text>
          <View style={s.rowBody}>
            <Text style={s.rowT}>Tap Open at the top right</Text>
          </View>
        </View>
      </DomeCard>
    </>
  );
}

// ─── Importing (syncing) ─────────────────────────────────────────────────
function ImportingScreen({ progressPct, fileIdx, fileTotal, fileSizeBytes, etaSec, stageLabel }) {
  const dash = `${(Math.max(0, Math.min(100, progressPct)) / 100) * RING_C} ${RING_C}`;
  const eta = fmtEta(etaSec);
  return (
    <>
      <MicArt>
        <View style={s.orbit} pointerEvents="none">
          <Svg viewBox="0 0 100 100" width="100%" height="100%" style={{ transform: [{ rotate: '-90deg' }] }}>
            <Circle cx="50" cy="50" r="48" stroke="rgba(255,255,255,0.12)" strokeWidth="0.6" fill="none" />
            <Circle
              cx="50"
              cy="50"
              r="48"
              stroke={Dome.gold}
              strokeWidth="1.2"
              fill="none"
              strokeLinecap="round"
              strokeDasharray={dash}
            />
          </Svg>
        </View>
      </MicArt>
      <View style={s.copy}>
        <View style={s.eyebrowRow}>
          <View style={[s.eyebrowDot, { backgroundColor: Dome.gold }]} />
          <PulseText style={s.eyebrow}>{stageLabel || 'Preparing…'}</PulseText>
        </View>
        <View style={s.bigRow}>
          <Text style={s.bigNum} allowFontScaling={false}>{Math.round(progressPct)}</Text>
          <Text style={s.bigNumPct}>%</Text>
        </View>
        <View style={s.thinBar}>
          <View style={[s.thinBarFill, { width: `${Math.max(3, progressPct)}%` }]} />
        </View>
        <View style={s.detailsRow}>
          <Text style={s.detailsText}>
            {fileTotal > 0 ? (
              <>
                <Text style={s.detailsB}>{fileIdx}</Text> of {fileTotal}
              </>
            ) : (
              'Preparing…'
            )}
          </Text>
          {eta ? <Text style={s.detailsText}>{eta}</Text> : null}
        </View>
      </View>
      {fileTotal > 0 && (
        <View style={s.list}>
          <View style={s.row}>
            <View style={s.rowIcon}><Ionicons name="arrow-down" size={15} color={Dome.gold} /></View>
            <View style={s.rowBody}>
              <Text style={s.rowT}>Recording {fileIdx} of {fileTotal}</Text>
              <Text style={s.rowS}>{fmtSize(fileSizeBytes)}</Text>
            </View>
          </View>
        </View>
      )}
    </>
  );
}

// ─── Complete (done) ─────────────────────────────────────────────────────
function CompleteScreen({
  summary,
  imported,
  unmatched,
  pendingReview = 0,
  awaitingAudio = 0,
  unplaceable = 0,
  cutShort = null,
  micSpace = null,
  lowMicSpace = false,
}) {
  const files = summary?.files ?? imported + unmatched;
  const noneNew = files === 0;
  // "Up to date." would be a lie while lessons are still missing their audio:
  // the mic read fine, it simply held nothing for them. Say that instead — a
  // coach who reads "all done" here stops looking for a recording that the app
  // still needs.
  const stranded = noneNew && awaitingAudio > 0;
  const one = awaitingAudio === 1;
  // …and recordings ARE on the mic, but none fits: not their dates (a mic
  // clock that's off is learned and corrected for, so it never gets here
  // alone), and not their length either. Most often another mic's card.
  const oneOff = unplaceable === 1;
  // Priority tail: an admin-review hold is the most important caveat (those
  // recordings are NOT live for the student yet), then unmatched, else the
  // default. Prevents "Ready to tag them" implying immediate use.
  const tail =
    pendingReview > 0
      ? ` ${pendingReview} held for review before ${pendingReview === 1 ? 'it goes' : 'they go'} live.`
      : unmatched > 0
        ? ` ${unmatched} couldn't be matched to a lesson — saved for review.`
        : ' Ready when you are to tag them.';
  return (
    <>
      <MicArt
        compact={!!(cutShort || lowMicSpace) && !noneNew}
        badgeOk={!stranded}
        badge={
          stranded ? (
            <Ionicons name="time" size={17} color={Dome.onGold} />
          ) : (
            <Ionicons name="checkmark" size={18} color={Dome.bg} />
          )
        }
      >
        <View style={s.orbit} pointerEvents="none">
          <Svg viewBox="0 0 100 100" width="100%" height="100%" style={{ transform: [{ rotate: '-90deg' }] }}>
            <Circle cx="50" cy="50" r="48" stroke="rgba(255,255,255,0.12)" strokeWidth="0.6" fill="none" />
            <Circle cx="50" cy="50" r="48" stroke={stranded ? Dome.gold : Dome.success} strokeWidth="1.2" fill="none" strokeLinecap="round" />
          </Svg>
        </View>
      </MicArt>
      <Copy
        tone={stranded ? 'gold' : 'ok'}
        eyebrow={stranded ? 'Nothing new' : 'All done'}
        title={stranded ? 'Still waiting' : noneNew ? 'Up to date' : 'Synced'}
      >
        {stranded
          ? unplaceable > 0
            ? `${awaitingAudio} ${one ? 'lesson is' : 'lessons are'} still waiting, and the ${unplaceable === 1 ? 'recording' : `${unplaceable} recordings`} on the mic ${oneOff ? "doesn't" : "don't"} match ${one ? 'its' : 'their'} length. Check the mic is the one you taught with.`
            : `Nothing new on the mic, and ${awaitingAudio} ${one ? 'lesson is' : 'lessons are'} still waiting for ${one ? 'its' : 'their'} audio. Check the mic is the one you taught with — ${one ? "its file isn't" : "their files aren't"} on it yet.`
          : noneNew
            ? "Nothing new on the mic — everything's already imported."
            : `${files} ${files === 1 ? 'recording' : 'recordings'} landed safely.${tail}`}
      </Copy>
      {(cutShort || lowMicSpace) && (
        <DomeCard tone="warm" style={s.noticeCard} contentStyle={s.notice}>
          <Ionicons
            name={cutShort ? (cutShort.cause === 'pause' ? 'pause-circle-outline' : 'battery-dead-outline') : 'save-outline'}
            size={18}
            color={Dome.gold}
            style={s.noticeIc}
          />
          <Text style={s.noticeTxt}>
            {cutShort?.cause === 'pause' ? (
              <>
                <Text style={s.noticeStrong}>
                  {cutShort.count > 1
                    ? `${cutShort.count} recordings were paused`
                    : `Your mic was paused for ${fmtRuntime(cutShort.worstGapSec)}`}
                </Text>
                {cutShort.count > 1
                  ? ` — up to ${fmtRuntime(cutShort.worstGapSec)} of a lesson wasn't recorded. Check the tape over the mic's button is still in place.`
                  : " during the lesson, so that part wasn't recorded. Check the tape over the mic's button is still in place."}
              </>
            ) : cutShort ? (
              <>
                <Text style={s.noticeStrong}>
                  {cutShort.count > 1
                    ? `${cutShort.count} recordings stop early`
                    : `Your recording stops ${fmtRuntime(cutShort.worstGapSec)} short`}
                </Text>
                {cutShort.count > 1
                  ? ` — up to ${fmtRuntime(cutShort.worstGapSec)} missing from the end of a lesson. Charge the mic before your next lesson, and check REC stays on.`
                  : ' of the end of its lesson. Charge the mic before your next lesson, and check REC stays on.'}
              </>
            ) : (
              <>
                <Text style={s.noticeStrong}>
                  Mic almost full — about {fmtRuntime(micSpace?.secondsLeft)} left
                </Text>
                . Imported recordings are deleted from it, so syncing after each
                lesson keeps the space clear.
              </>
            )}
          </Text>
        </DomeCard>
      )}
      {!noneNew && summary && (
        <View style={s.summaryRow}>
          {[
            [summary.files, summary.files === 1 ? 'file' : 'files'],
            [fmtRuntime(summary.runtimeSec), 'runtime'],
            [fmtSize(summary.sizeBytes), 'size'],
          ].map(([n, label]) => (
            <DomeCard key={label} tone="cool" style={s.summaryCard} contentStyle={s.summaryIn}>
              <Text style={s.summaryN} numberOfLines={1} adjustsFontSizeToFit>{n}</Text>
              <Text style={s.summaryL}>{label}</Text>
            </DomeCard>
          ))}
        </View>
      )}
      <View style={s.spacer} />
    </>
  );
}

// ─── Error ───────────────────────────────────────────────────────────────
// The mic behind a scrim, and a sheet: what happened, what it means, the
// detail, then the one action and Cancel.
function ErrorScreen({ errorInfo, fileIdx, fileTotal, onPrimary, onCancel }) {
  const kind = errorInfo?.kind ?? 'generic';
  const remaining = fileTotal > 0 ? Math.max(0, fileTotal - fileIdx) : 0;

  const heading =
    kind === 'disconnect'
      ? 'Mic disconnected'
      : kind === 'offline'
      ? 'No internet connection'
      : kind === 'no-access'
      ? 'Mic access needed'
      : "We couldn't finish";
  const eyebrow =
    kind === 'disconnect'
      ? 'Sync interrupted'
      : kind === 'offline'
      ? 'Offline'
      : kind === 'no-access'
      ? 'Access lost'
      : 'Something went wrong';
  const body =
    kind === 'disconnect'
      ? 'We saved what we imported so far. Reconnect the receiver and pick up where we left off.'
      : kind === 'offline'
      ? "Your recordings are copied and ready — they'll upload automatically as soon as you're back online."
      : kind === 'no-access'
      ? 'Make sure your mic is plugged in, then tap Grant access and pick NO NAME in the Files screen.'
      : "An unexpected error stopped the import. Your existing files weren't touched.";
  const detail =
    kind === 'disconnect'
      ? fileTotal > 0
        ? `${fileIdx} of ${fileTotal} imported before disconnect. ${remaining} remaining.`
        : 'The mic was unplugged mid-import.'
      : kind === 'offline'
      ? "Nothing's lost. Keep the app open and we'll finish the moment the connection returns."
      : kind === 'no-access'
      ? errorInfo?.message || 'Your saved folder link expired or was from an earlier install.'
      : errorInfo?.message || 'Import failed unexpectedly.';
  const code =
    kind === 'disconnect'
      ? 'USB-C link lost'
      : kind === 'offline'
      ? 'Network unreachable'
      : kind === 'no-access'
      ? 'Folder access lost'
      : 'Import failed';
  const action =
    kind === 'no-access' ? 'Grant access' : kind === 'disconnect' ? 'Retry sync' : 'Try again';
  const actionIcon = kind === 'no-access' ? 'folder-open' : 'refresh';

  // offline + no-access show a centered badge over a dimmed mic instead of the
  // red orbital arc.
  const centerBadge = kind === 'offline' ? 'cloud-offline-outline' : kind === 'no-access' ? 'folder-open-outline' : null;
  const dimMic = kind === 'offline' || kind === 'no-access';

  return (
    <>
      <MicArt
        dim={dimMic}
        blur
        badgeErr
        badge={
          centerBadge ? null : (
            <Ionicons name={kind === 'disconnect' ? 'close' : 'alert'} size={16} color="#fff" />
          )
        }
        centerOverlay={
          centerBadge ? (
            <View style={s.centerBadgeCircle}>
              <Ionicons name={centerBadge} size={26} color={RED_SOFT} />
            </View>
          ) : null
        }
      >
        {!centerBadge && (
          <View style={s.orbit} pointerEvents="none">
            <Svg viewBox="0 0 100 100" width="100%" height="100%" style={{ transform: [{ rotate: '-90deg' }] }}>
              <Circle cx="50" cy="50" r="48" stroke="rgba(255,255,255,0.12)" strokeWidth="0.6" fill="none" />
              <Circle
                cx="50"
                cy="50"
                r="48"
                stroke={Dome.danger}
                strokeWidth="1.2"
                fill="none"
                strokeLinecap="round"
                strokeDasharray={`${0.44 * RING_C} ${RING_C}`}
              />
            </Svg>
          </View>
        )}
      </MicArt>
      {/* Dims everything behind the sheet, the top bar's band included */}
      <View style={s.scrim} pointerEvents="none" />
      <View style={s.spacer} />
      <DomeCard tone="cool" radius={34} style={s.errSheet} contentStyle={s.errIn}>
        <View style={s.errHead}>
          <View style={s.eyebrowRow}>
            <View style={[s.eyebrowDot, { backgroundColor: Dome.danger }]} />
            <Text style={s.eyebrow}>{eyebrow}</Text>
          </View>
          <Text style={s.errH}>{heading}</Text>
          <Text style={s.errP}>{body}</Text>
        </View>
        <View style={s.list}>
          <View style={s.row}>
            <View style={s.rowIcon}><Ionicons name="information-circle-outline" size={18} color={RED_SOFT} /></View>
            <View style={s.rowBody}>
              <Text style={s.rowT}>{code}</Text>
              <Text style={s.rowS}>{detail}</Text>
            </View>
          </View>
        </View>
        <View style={s.errAct}>
          <GoldButton
            label={action}
            icon={<Ionicons name={actionIcon} size={17} color={Dome.onGold} />}
            onPress={onPrimary}
            full
            height={58}
            style={s.cta}
            textStyle={s.ctaT}
          />
          <TouchableOpacity style={s.link} onPress={onCancel} activeOpacity={0.6} accessibilityRole="button">
            <Text style={s.linkT}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </DomeCard>
    </>
  );
}

const s = StyleSheet.create({
  stage: { flex: 1, backgroundColor: Dome.bg },
  safe: { flex: 1 },

  topRow: { height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Dome.side, zIndex: 6 },
  topSide: { width: 56, height: 44, justifyContent: 'center' },
  closeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.4)' },
  dotOn: { width: 20, backgroundColor: Dome.goldDeep },

  // Hero: the 264pt stage, its halo, the mic in a 200pt frame
  hero: { height: 264, alignItems: 'center', justifyContent: 'center', flexShrink: 1000, minHeight: 150 },
  halo: { position: 'absolute', left: '50%', top: '40%', marginLeft: -180, marginTop: -180 },
  micHero: { width: 200, height: 200, alignItems: 'center', justifyContent: 'center' },
  micImg: { width: 150, height: 150 },
  orbit: { position: 'absolute', width: 200, height: 200 },
  pulse: {
    position: 'absolute',
    width: 200,
    height: 200,
    borderRadius: 100,
    borderWidth: 1,
    borderColor: 'rgba(240,194,74,0.35)',
  },
  badge: {
    position: 'absolute',
    top: 22,
    right: 22,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Dome.gold,
    borderWidth: 3,
    borderColor: Dome.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeErr: { backgroundColor: Dome.danger },
  badgeOk: { backgroundColor: Dome.success },
  // Fills the mic frame and centers whatever it holds, ON TOP of the (dimmed)
  // mic — used for the offline / no-access badge.
  centerOverlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  centerBadgeCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(208,106,90,0.20)',
    borderWidth: 1,
    borderColor: 'rgba(208,106,90,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Copy
  copy: { paddingTop: 8, paddingHorizontal: Dome.textSide, gap: 8 },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  eyebrowDot: { width: 6, height: 6, borderRadius: 3 },
  eyebrow: { fontFamily: Fonts.regular, fontSize: 13.5, letterSpacing: 0.27, color: Dome.fg2 },
  h1: { fontFamily: Fonts.medium, fontSize: 29, lineHeight: 34, letterSpacing: -0.3, color: Dome.fg1 },
  p: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 24, color: Dome.fg2, marginTop: 4 },
  spacer: { flexGrow: 1, flexShrink: 0, flexBasis: 24 },

  // Lists: a DomeCard (instructions) or a sunk box (details)
  listCard: { marginTop: 24, marginHorizontal: Dome.side },
  listCardIn: { paddingVertical: 1 },
  list: {
    marginTop: 20, marginHorizontal: Dome.side, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.26)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 15, paddingLeft: 20, paddingRight: 18 },
  rowLine: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.10)' },
  rowN: { width: 18, fontFamily: Fonts.medium, fontSize: 18, color: Dome.fg1 },
  rowIcon: { width: 18, alignItems: 'center' },
  rowBody: { flex: 1, minWidth: 0, gap: 2 },
  rowT: { fontFamily: Fonts.medium, fontSize: 16, letterSpacing: -0.2, color: Dome.fg1 },
  rowS: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 20, color: Dome.fg2 },
  chip: { marginTop: 8, marginBottom: 2 },

  // Importing
  bigRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 2 },
  bigNum: { fontFamily: DomeType.numeric, fontSize: 60, lineHeight: 80, marginVertical: -10, letterSpacing: -2.5, color: Dome.fg1 },
  bigNumPct: { fontFamily: Fonts.regular, fontSize: 22, color: Dome.fg2, marginTop: 8, marginLeft: 6 },
  thinBar: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden', marginTop: 14 },
  thinBarFill: { height: '100%', borderRadius: 2, backgroundColor: Dome.gold },
  detailsRow: { flexDirection: 'row', justifyContent: 'space-between' },
  detailsText: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  detailsB: { fontFamily: Fonts.medium, color: Dome.fg1 },

  // Mic maintenance, said once and only when true: a recording that stopped
  // before its lesson did, or a card with almost no room left.
  noticeCard: { marginTop: 20, marginHorizontal: Dome.side },
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 16, paddingLeft: 19, paddingRight: 19 },
  noticeIc: { marginTop: 1 },
  noticeTxt: { flex: 1, fontFamily: Fonts.regular, fontSize: 14, lineHeight: 20, color: Dome.fg2 },
  noticeStrong: { fontFamily: Fonts.medium, color: Dome.fg1 },

  summaryRow: { flexDirection: 'row', gap: 10, paddingHorizontal: Dome.side, marginTop: 20 },
  summaryCard: { flex: 1, height: 92 },
  summaryIn: { flex: 1, justifyContent: 'space-between', paddingVertical: 17, paddingHorizontal: 17 },
  summaryN: { fontFamily: Fonts.medium, fontSize: 24, lineHeight: 30, color: Dome.fg1 },
  summaryL: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 19, color: Dome.fg2 },

  // Error sheet
  scrim: { position: 'absolute', left: 0, right: 0, top: -200, bottom: 0, backgroundColor: 'rgba(5,7,11,0.45)' },
  errSheet: { marginHorizontal: 8 },
  errIn: { paddingTop: 29, paddingBottom: 9 }, // + the card's 1pt rim
  errHead: { paddingHorizontal: 24, gap: 12 },
  errH: { fontFamily: Fonts.medium, fontSize: 26, lineHeight: 31, letterSpacing: -0.3, color: Dome.fg1 },
  errP: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 24, color: Dome.fg2 },
  errAct: { paddingTop: 24, paddingHorizontal: Dome.side, gap: 4 },

  // Bottom
  bottom: { paddingHorizontal: Dome.side, gap: 4 },
  cta: { shadowOpacity: 0.45, shadowRadius: 15, shadowOffset: { width: 0, height: 14 } },
  ctaT: { fontSize: 18, letterSpacing: 0 },
  ghost: { borderColor: 'rgba(255,255,255,0.42)' },
  ghostT: { fontSize: 18, letterSpacing: 0 },
  link: { height: 44, alignItems: 'center', justifyContent: 'center' },
  linkT: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.link },
  status: { height: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  statusT: { fontFamily: Fonts.medium, fontSize: 16, color: 'rgba(255,255,255,0.85)' },
});
