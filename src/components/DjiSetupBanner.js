// ─── DjiSetupBanner ─────────────────────────────────────────────────────
// The full-screen, dark one-time setup flow that walks the coach from powering
// on the mic to granting folder access — same visual language as
// MicSyncFlowModal.
//
// Steps: intro · poweron · test · plug · files → (pickFolder) → verifying
//        → success | error
//
// It used to also own a "SET UP" pill in the coach header. That pill is gone:
// the step now takes the dashboard's main button, where Start a lesson would
// be, so it cannot be missed and cannot be walked past. This component is
// mounted in the header purely as the flow's host and renders nothing until
// something opens it — the dashboard button, the evening reminder or the mic
// being plugged in, all through DjiSyncContext.micSetupRequest.
// ─────────────────────────────────────────────────────────────────────────

import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Modal,
  Animated,
  Easing,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, LinearGradient as SvgLinearGradient, RadialGradient, Stop, Circle, Path, Rect } from 'react-native-svg';
import { SafeAreaProvider, initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useIsFocused } from '@react-navigation/native';
import { Fonts } from '../theme';
import { Dome } from '../theme/dome';
import { DomeBackground, DomeCard, Glass, GoldButton, DOME_TOP } from './dome';
import { countMicSessions, saveSetupClockAnchor } from '../services/localRecordingAutoSync';
import { supabase } from '../services/supabase/client';
import * as DjiFiles from 'local-recording-files';
import { BrowseTabChip, NoNameChip } from './DjiFilesChips';
import { useDjiSync } from '../context/DjiSyncContext';

const MIC_FRONT = require('../../assets/dji-setup/dji-mic2.webp');
const MIC_SIDE_POWER = require('../../assets/dji-setup/dji_mic_2_side_power.png');
const MIC_SIDE_REC = require('../../assets/dji-setup/dji_mic_2-side.png');
const LOGO = require('../../assets/dji-setup/white_Logo_square_v1.png');

const RED_HI = '#E85555';
const CABLE_TRAVEL = 220; // how far the USB-C cable slides in from the left

// Which of the four step dots is lit (0 = none: intro, checks, results), and
// where the back button goes from each step.
const STEP_DOT = { intro: 0, poweron: 1, test: 2, plug: 3, files: 4, verifying: 4, success: 0, error: 0 };
const STEP_BACK = { poweron: 'intro', test: 'poweron', plug: 'test', files: 'plug' };

// A pulsing highlight ring anchored on a device button (left/top are % of
// the image container). One steady ring + one expanding "ping".
function PulseRing({ color, left, top, size = 50 }) {
  const ping = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(ping, {
        toValue: 1,
        duration: 2200,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [ping]);
  const scale = ping.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.9] });
  const opacity = ping.interpolate({ inputRange: [0, 1], outputRange: [0.85, 0] });
  return (
    <View
      pointerEvents="none"
      style={[s.markWrap, { left, top, width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2 }]}
    >
      <View style={[s.markRing, { borderColor: color, borderRadius: size / 2 }]} />
      <Animated.View
        style={[s.markRing, { borderColor: color, borderRadius: size / 2, transform: [{ scale }], opacity }]}
      />
    </View>
  );
}

// Intro hero: DJI mic tile ↔ InBetween tile with a dashed link + a small
// "file" gliding across (simplified vs the CSS particle stream).
function IntroLink() {
  const fly = useRef(new Animated.Value(0)).current;
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!w) return; // wait for onLayout — else the glide range is [0,0] (frozen)
    fly.setValue(0);
    const loop = Animated.loop(
      Animated.timing(fly, { toValue: 1, duration: 2800, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [fly, w]);
  const tx = fly.interpolate({ inputRange: [0, 1], outputRange: [0, Math.max(0, w - 18)] });
  const op = fly.interpolate({ inputRange: [0, 0.12, 0.85, 1], outputRange: [0, 1, 1, 0] });
  return (
    <View style={s.introLink}>
      <View style={s.introSide}>
        <View style={s.introTileMic}>
          <Image source={MIC_FRONT} style={s.introMicImg} contentFit="contain" />
        </View>
        <Text style={s.introLabel}>DJI mic</Text>
      </View>

      <View style={s.introFlow} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        <View style={s.introDash} />
        <Animated.View style={[s.introFile, { opacity: op, transform: [{ translateX: tx }] }]}>
          <Ionicons name="document-text" size={9} color={Dome.onGold} />
        </Animated.View>
      </View>

      <View style={s.introSide}>
        <View style={s.introTileApp}>
          <Image source={LOGO} style={s.introLogoImg} contentFit="contain" />
        </View>
        <Text style={s.introLabel}>InBetween</Text>
      </View>
    </View>
  );
}

// Success hero: a gold-lit ring that pops in with a check.
function SuccessHero() {
  const pop = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(pop, { toValue: 1, friction: 5, tension: 70, useNativeDriver: true }).start();
  }, [pop]);
  const scale = pop.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] });
  return (
    <Animated.View style={[s.doneHero, { transform: [{ scale }], opacity: pop }]}>
      <Svg width={132} height={132} viewBox="0 0 132 132">
        <Defs>
          <SvgLinearGradient id="dsG" x1="0" y1="1" x2="1" y2="0">
            <Stop offset="0" stopColor="#e8b530" stopOpacity="0.05" />
            <Stop offset="1" stopColor="#f9df9b" />
          </SvgLinearGradient>
        </Defs>
        <Circle cx="66" cy="66" r="62" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
        <Circle cx="66" cy="66" r="62" fill="none" stroke="url(#dsG)" strokeWidth="3" strokeLinecap="round" />
        <Path d="M44 68l15 15 30-33" fill="none" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </Animated.View>
  );
}

// USB-C cable that glides in from the left of the screen and docks at the mic,
// on a gentle loop (slide in → hold → invisibly reset → repeat).
function CableAnim() {
  const slide = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(slide, { toValue: 1, duration: 1300, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.delay(1100),
      ]),
      { resetBeforeIteration: true },
    );
    loop.start();
    return () => loop.stop();
  }, [slide]);
  const tx = slide.interpolate({ inputRange: [0, 1], outputRange: [-CABLE_TRAVEL, 0] });
  const op = slide.interpolate({ inputRange: [0, 0.08, 1], outputRange: [0, 1, 1] });
  return (
    <Animated.View style={[s.cableTrack, { opacity: op, transform: [{ translateX: tx }] }]} pointerEvents="none">
      <View style={s.cableWire} />
      <View style={s.cablePlug}>
        <View style={s.cablePlugTip} />
      </View>
    </Animated.View>
  );
}

// Small light iOS nav-bar preview (‹ Back · NO NAME · OPEN) for the "tap Open" step.
function OpenNavPreview() {
  return (
    <View style={s.navBar}>
      <Text style={s.navBack}>‹ Back</Text>
      <Text style={s.navTitle} numberOfLines={1}>NO NAME</Text>
      <View style={s.navOpen}>
        <Text style={s.navOpenTxt}>OPEN</Text>
      </View>
    </View>
  );
}

export default function DjiSetupBanner() {
  const [modalOpen, setModalOpen] = useState(false);
  const [step, setStep] = useState('intro');
  // displayStep lags `step` during the out→in transition so the content that
  // animates out is the OLD screen, then we swap and animate the new one in.
  const [displayStep, setDisplayStep] = useState('intro');
  const [foundCount, setFoundCount] = useState(0);
  const dismissedRef = useRef(false);
  const pickingRef = useRef(false); // a folder pick is in flight
  // When the coach tapped RECORDED: the test's end on the mic's clock against
  // this moment on the phone's tells us how far off the mic's clock is.
  const testRecordedAtRef = useRef(null);
  const sync = useDjiSync(); // sibling provider — to refresh its pill after grant
  const isFocused = useIsFocused();
  const trans = useRef(new Animated.Value(1)).current; // 1 = shown, 0 = hidden

  // Content cross-transition: fade+lift the current screen OUT, swap to the new
  // step, then animate it IN. Keeps in AND out smooth between every step.
  useEffect(() => {
    if (step === displayStep) return;
    Animated.timing(trans, {
      toValue: 0,
      duration: 150,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (!finished) return;
      setDisplayStep(step);
      Animated.timing(trans, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    });
  }, [step, displayStep, trans]);

  function handleBannerTap() {
    dismissedRef.current = false;
    setStep('intro');
    setDisplayStep('intro');
    trans.setValue(1);
    setModalOpen(true);
  }

  // Opens the wizard on request — the evening reminder's "Set up the mic" (a
  // coach who never configured the mic needs the whole wizard, not just the
  // folder picker) and the mic being plugged in (DjiSyncContext's route
  // monitor). Guarded on 0 so mounting doesn't count as a request; guarded on
  // focus because the tab navigator keeps a banner mounted per visited tab and
  // all of them see the same request — without this they'd each stack a modal.
  // Acknowledging it keeps a standing request from re-opening later.
  useEffect(() => {
    if (!sync?.micSetupRequest) return;
    if (!isFocused) return;
    sync?.ackMicSetupRequest?.();
    handleBannerTap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sync?.micSetupRequest, isFocused]);

  // Report visibility so the evening reminder stands down while this is up —
  // and comes back the moment the coach closes it without finishing.
  useEffect(() => {
    sync?.setMicSetupOpen?.(modalOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalOpen]);

  function dismissModal() {
    dismissedRef.current = true;
    pickingRef.current = false;
    setModalOpen(false);
    setTimeout(() => setStep('intro'), 250);
  }

  // Test step → RECORDED: the moment is kept to learn the mic's clock once
  // the folder is read (see saveSetupClockAnchor).
  function markTestRecorded() {
    testRecordedAtRef.current = Date.now();
    setStep('plug');
  }

  // Files step → fire the iOS folder picker, then verify the pick holds DJI
  // recordings (else the error step + retry). Guards: pickingRef blocks a
  // double-tap starting a second picker; dismissedRef is checked after EVERY
  // await so a stale continuation can't clear a just-granted bookmark or flip
  // the flow after the coach closed it. The provider's folder flag is refreshed
  // only once the folder is verified to actually contain DJI files (no
  // false→true→false churn).
  async function handleOpenPicker() {
    if (pickingRef.current) return;
    pickingRef.current = true;
    try {
      const folderName = await DjiFiles.pickFolder();
      if (dismissedRef.current) return; // closed while the picker was up
      if (!folderName) return; // cancelled — stay on files

      setStep('verifying');
      let djiCount = 0;
      try {
        const entries = await DjiFiles.listFiles();
        // Count logical recordings (sessions), not raw file-parts — a split
        // recording is several files sharing an index but is ONE recording.
        djiCount = countMicSessions(entries);
        const recordedAt = testRecordedAtRef.current;
        if (recordedAt && djiCount > 0) {
          testRecordedAtRef.current = null;
          supabase.auth.getSession().then(({ data }) => {
            const uid = data?.session?.user?.id;
            if (uid) saveSetupClockAnchor(uid, entries, recordedAt);
          }).catch(() => {});
        }
      } catch {
        /* listFiles can fail right after pick — treat as 0 */
      }
      if (dismissedRef.current) return; // closed during verifying

      if (djiCount === 0) {
        try {
          DjiFiles.clearFolder?.();
        } catch {}
        setStep('error');
      } else {
        // The bookmark is set and verified — the provider is the only holder of
        // that flag now, and re-reading it is what turns the dashboard's SET UP
        // button back into Start a lesson.
        sync?.refreshFolderAccess?.();
        sync?.refreshPending?.(); // …with the right count on it
        setFoundCount(djiCount);
        setStep('success');
      }
    } catch (err) {
      if (dismissedRef.current) return;
      console.warn('[DjiSetupBanner] pickFolder failed:', err);
      setStep('error');
    } finally {
      pickingRef.current = false;
    }
  }

  // Nothing of its own in the header — the flow is all there is.
  if (!modalOpen) return null;

  const dot = STEP_DOT[displayStep] ?? 0;
  const backTo = STEP_BACK[displayStep];
  const showBack = displayStep === 'intro' || !!backTo;
  const showLater = displayStep !== 'success' && displayStep !== 'verifying' && displayStep !== 'error';
  const isErr = displayStep === 'error';
  const fade = { opacity: trans, transform: [{ translateY: trans.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] };

  return (
    <>
      <Modal visible={modalOpen} animationType="slide" transparent={false} onRequestClose={dismissModal} statusBarTranslucent>
        {/* A RN Modal renders into its own native window that does NOT inherit
            the host app's SafeAreaProvider — so the ambient insets read 0 at the
            bottom and the CTA gets clipped by the home indicator. A nested
            provider re-measures against the modal's own window. */}
        <SafeAreaProvider initialMetrics={initialWindowMetrics}>
          <View style={s.stage}>
            <DomeBackground />
            <ModalSafe>
              {/* Top bar: back · step dots · Later */}
              <View style={s.top}>
                <View style={s.topSide}>
                  {showBack && (
                    <TouchableOpacity
                      onPress={() => (backTo ? setStep(backTo) : dismissModal())}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      accessibilityLabel="Back"
                    >
                      <Glass radius={22} style={s.back}>
                        <Ionicons name="chevron-back" size={18} color={Dome.fg1} />
                      </Glass>
                    </TouchableOpacity>
                  )}
                </View>
                {dot > 0 ? (
                  <View style={s.dots} accessibilityRole="image" accessibilityLabel={`Step ${dot} of 4`}>
                    {[1, 2, 3, 4].map((i) => <View key={i} style={[s.dot, i === dot && s.dotOn]} />)}
                  </View>
                ) : <View />}
                <View style={[s.topSide, { alignItems: 'flex-end' }]}>
                  {showLater && (
                    <TouchableOpacity onPress={dismissModal} activeOpacity={0.6} style={s.later} accessibilityRole="button">
                      <Text style={s.laterT}>Later</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              {isErr ? (
                <Animated.View style={[{ flex: 1 }, { opacity: trans }]}>
                  <View style={s.hero}>
                    <Halo />
                    <Image source={MIC_FRONT} style={s.micFrontImg} contentFit="contain" blurRadius={6} />
                  </View>
                  {/* Dims everything behind the sheet, the top bar's band included */}
                  <View style={s.scrim} pointerEvents="none" />
                  <View style={s.spacer} />
                  <DomeCard tone="cool" radius={34} style={s.errSheet} contentStyle={s.errIn}>
                    <View style={s.errHead}>
                      <Text style={s.errH}>Couldn’t find DJI files</Text>
                      <Text style={s.p}>That folder has no DJI recordings. Try these, then try again.</Text>
                    </View>
                    <View style={s.list}>
                      <ListRow n="1" title="Turn the mic on" sub="Long-press the power button until the green light is on." />
                      <ListRow n="2" title="Pick NO NAME" sub="At the root of your mic, not a sub-folder." line />
                    </View>
                    <View style={s.errAct}>
                      <GoldButton label="Try again" onPress={() => setStep('files')} full height={58} style={s.cta} textStyle={s.ctaT} />
                      <TouchableOpacity onPress={dismissModal} activeOpacity={0.6} style={s.link} accessibilityRole="button">
                        <Text style={s.linkT}>Cancel</Text>
                      </TouchableOpacity>
                    </View>
                  </DomeCard>
                </Animated.View>
              ) : (
                <>
                  {/* Hero + copy (cross-fades between steps) */}
                  <Animated.View style={[{ flex: 1 }, fade]}>
                    {renderStep(displayStep, foundCount)}
                    <View style={s.spacer} />
                  </Animated.View>

                  {/* Bottom actions */}
                  <Animated.View style={[s.bottom, { opacity: trans }]}>
                    {renderBottom(displayStep, { dismissModal, setStep, handleOpenPicker, markTestRecorded })}
                  </Animated.View>
                </>
              )}
            </ModalSafe>
          </View>
        </SafeAreaProvider>
      </Modal>
    </>
  );
}

// Both the ambient app-provider insets AND the modal's own nested-provider
// insets come back bottom:0 in this Modal on-device, so the CTA gets clipped by
// the home indicator. The reliable source is `initialWindowMetrics.insets` —
// the real window insets captured natively at app init; the setup Modal is
// always full-screen, so those ARE the correct device insets. Take the max of
// all three so we never under-pad. The design's top bar starts 4pt above the
// Dome content line (58), its foot 40pt above the bottom.
function ModalSafe({ children }) {
  const insets = useSafeAreaInsets();
  const win = initialWindowMetrics?.insets;
  const padTop = Math.max(insets.top, win?.top ?? 0, DOME_TOP) - 4;
  const padBottom = Math.max(insets.bottom, win?.bottom ?? 0, 34) + 6;
  // paddingBottom on this flex parent wasn't reliably reserving space on-device,
  // so lift the CTA with an explicit spacer View in the column flow instead.
  return (
    <View style={[s.safe, { paddingTop: padTop }]}>
      {children}
      <View style={{ height: padBottom }} />
    </View>
  );
}

// ─── Step hero + copy ────────────────────────────────────────────────────
// The soft white light behind the hero (CSS: a 360pt radial, 7% white fading
// out by 65%, centred 40% down the 264pt stage).
function Halo() {
  return (
    <Svg pointerEvents="none" width={360} height={360} style={s.halo}>
      <Defs>
        <RadialGradient id="dsHalo" cx="180" cy="180" r="180" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#ffffff" stopOpacity="0.07" />
          <Stop offset="0.65" stopColor="#ffffff" stopOpacity="0" />
        </RadialGradient>
      </Defs>
      <Rect x="0" y="0" width="360" height="360" fill="url(#dsHalo)" />
    </Svg>
  );
}

// A labelled pointer on the hero (CSS .hx-call): a white dot on the part,
// a hairline, then the name and what to do. `left` runs it to the left.
// x/y: the dot's centre in the 264pt hero, whose width is the screen's.
function Callout({ x, y, len, title, sub, left }) {
  const { width } = useWindowDimensions();
  const pos = left ? { right: width - x - 3 } : { left: x - 3 };
  return (
    <View pointerEvents="none" style={[s.call, pos, { top: y - 16 }, left && { flexDirection: 'row-reverse' }]}>
      <View style={s.callRing}><View style={s.callDot} /></View>
      <LinearGradient
        colors={left ? ['rgba(255,255,255,0.2)', 'rgba(255,255,255,0.7)'] : ['rgba(255,255,255,0.7)', 'rgba(255,255,255,0.2)']}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
        style={{ width: len, height: 1 }}
      />
      <View style={left && { alignItems: 'flex-end' }}>
        <Text style={s.callB}>{title}</Text>
        <Text style={s.callS}>{sub}</Text>
      </View>
    </View>
  );
}

function Copy({ eyebrow, title, children }) {
  return (
    <View style={s.copy}>
      {!!eyebrow && <Text style={s.eyebrow}>{eyebrow}</Text>}
      <Text style={s.h1}>{title}</Text>
      {children ? <Text style={s.p}>{children}</Text> : null}
    </View>
  );
}

// A status light, as the device shows it.
function LedDot({ color }) {
  return (
    <View style={s.ledBox}>
      <View style={[s.led, { backgroundColor: color, shadowColor: color }]} />
    </View>
  );
}

function ListRow({ n, title, sub, line, children }) {
  return (
    <View style={[s.row, line && s.rowLine]}>
      {typeof n === 'string' ? <Text style={s.rowN}>{n}</Text> : n}
      <View style={s.rowBody}>
        <Text style={s.rowT}>{title}</Text>
        {!!sub && <Text style={s.rowS}>{sub}</Text>}
        {children}
      </View>
    </View>
  );
}

function renderStep(step, foundCount) {
  switch (step) {
    case 'intro':
      return (
        <>
          <View style={s.hero}>
            <Halo />
            <IntroLink />
          </View>
          <Copy title="One-time setup">
            Link your <Text style={s.strong}>DJI mic</Text> to <Text style={s.strong}>InBetween</Text>. Then every
            plug-in syncs your recordings on its own. It takes about a minute.
          </Copy>
        </>
      );

    case 'poweron':
      return (
        <>
          <View style={s.hero}>
            <Halo />
            <View style={s.micStage}>
              <View style={s.powerImgWrap}>
                <Image source={MIC_SIDE_POWER} style={s.micImg} contentFit="contain" />
                <PulseRing color={Dome.gold} left="38%" top="52%" size={48} />
              </View>
            </View>
            <Callout left x={118} y={139} len={16} title="Power" sub="Long-press" />
          </View>
          <Copy title="Turn on your mic">
            Long-press the <Text style={s.strong}>power button</Text> until the green light is on.
          </Copy>
        </>
      );

    case 'test':
      return (
        <>
          <View style={s.hero}>
            <Halo />
            <View style={s.micStage}>
              <Image source={MIC_SIDE_REC} style={s.micImg} contentFit="contain" />
              <PulseRing color={RED_HI} left="50%" top="61%" size={40} />
            </View>
            <Callout x={223} y={161} len={16} title="REC" sub="Short-press" />
          </View>
          <Copy title="Record a quick test">
            Short-press <Text style={s.strong}>REC</Text>: the <Text style={s.strong}>red light</Text> turns on. Count
            to three, then short-press <Text style={s.strong}>REC</Text> again to stop.
          </Copy>
        </>
      );

    case 'plug':
      return (
        <>
          <View style={s.hero}>
            <Halo />
            <View style={s.micStage}>
              <Image source={MIC_FRONT} style={s.micFrontImg} contentFit="contain" />
              <CableAnim />
            </View>
          </View>
          <Copy title="Plug in your mic">
            Connect the receiver to your iPhone with <Text style={s.strong}>{'USB‑C'}</Text>.
          </Copy>
        </>
      );

    case 'files':
      return (
        <>
          <Copy title="Three taps in Files">Tap Open Files, then:</Copy>
          <DomeCard tone="cool" style={s.listCard} contentStyle={s.listCardIn}>
            <ListRow n="1" title="Tap Browse at the bottom">
              <View style={s.chip}><BrowseTabChip /></View>
            </ListRow>
            <ListRow n="2" title="Tap NO NAME under Locations" line>
              <View style={s.chip}><NoNameChip /></View>
            </ListRow>
            <ListRow n="3" title="Tap Open at the top right" line>
              <View style={s.chip}><OpenNavPreview /></View>
            </ListRow>
          </DomeCard>
        </>
      );

    case 'verifying':
      return (
        <>
          <View style={s.hero}>
            <Halo />
            <Image source={MIC_FRONT} style={s.micFrontImg} contentFit="contain" />
          </View>
          <Copy title="Checking your mic">
            Reading the recordings to make sure everything’s wired up.
          </Copy>
        </>
      );

    case 'success':
      return (
        <>
          <View style={s.hero}>
            <Halo />
            <SuccessHero />
          </View>
          <Copy eyebrow="All set" title="Ready when you are">
            {foundCount > 0 ? (
              <>
                Found <Text style={s.strong}>{foundCount} recording{foundCount === 1 ? '' : 's'}</Text> on your mic.
                Plug in after each class and new ones sync on their own.
              </>
            ) : (
              <>Plug your mic in after each lesson and your recordings sync on their own.</>
            )}
          </Copy>
          <DomeCard tone="cool" style={s.listCard} contentStyle={s.listCardIn}>
            <ListRow n={<LedDot color="#FF4D4D" />} title="Press REC to record" sub="The red light stays on." />
            <ListRow n="↓" title="Press REC again to stop" sub="Saved on the mic." line />
            <ListRow n={<LedDot color="#5AA9FF" />} title="After class, plug it in" sub="Your lessons sync on their own." line />
          </DomeCard>
        </>
      );

    default:
      return null;
  }
}

// ─── Step bottom actions ─────────────────────────────────────────────────
// The gold action, then a 44pt line under it (a link, a hint, or empty) so
// the button sits at the same height on every step.
function Foot({ label, onPress, icon, under }) {
  return (
    <View style={s.foot}>
      <GoldButton label={label} icon={icon} onPress={onPress} full height={58} style={s.cta} textStyle={s.ctaT} />
      <View style={s.link}>{under || null}</View>
    </View>
  );
}

function renderBottom(step, { dismissModal, setStep, handleOpenPicker, markTestRecorded }) {
  switch (step) {
    case 'intro':
      return <Foot label="Set up" onPress={() => setStep('poweron')} />;
    case 'poweron':
      return <Foot label="It’s on" onPress={() => setStep('test')} />;
    case 'test':
      return <Foot label="Recorded" onPress={markTestRecorded} />;
    case 'plug':
      return <Foot label="Continue" onPress={() => setStep('files')} />;
    case 'files':
      return (
        <Foot
          label="Open Files"
          icon={<Ionicons name="folder-open" size={17} color={Dome.onGold} />}
          onPress={handleOpenPicker}
          under={<Text style={s.hint} numberOfLines={2}>If NO NAME isn’t there, make sure the mic is on.</Text>}
        />
      );
    case 'success':
      return <Foot label="Open dashboard" onPress={dismissModal} />;
    case 'verifying':
      return (
        <View style={s.foot}>
          <View style={s.status} accessibilityRole="progressbar">
            <ActivityIndicator size="small" color={Dome.info} />
            <Text style={s.statusT}>Reading your recordings…</Text>
          </View>
          <View style={s.link} />
        </View>
      );
    default:
      return null;
  }
}

const s = StyleSheet.create({
  // ─── Full-screen flow ───────────────────────────────────────────────
  stage: { flex: 1, backgroundColor: Dome.bg },
  safe: { flex: 1 },
  // CSS flex: 1 1 24px; min-height: 12px — it gives way only after the hero has.
  spacer: { flexGrow: 1, flexShrink: 0, flexBasis: 24 },

  top: { height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Dome.side, zIndex: 6 },
  topSide: { width: 56, height: 44, justifyContent: 'center' },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.4)' },
  dotOn: { width: 20, backgroundColor: Dome.goldDeep },
  later: { minWidth: 44, height: 44, alignItems: 'flex-end', justifyContent: 'center' },
  laterT: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.link },

  // Hero: 264pt stage with a soft white halo, image centred
  hero: { height: 264, alignItems: 'center', justifyContent: 'center', flexShrink: 1000, minHeight: 150, overflow: 'hidden' },
  halo: { position: 'absolute', left: '50%', top: '40%', marginLeft: -180, marginTop: -180 },
  call: { position: 'absolute', height: 32, flexDirection: 'row', alignItems: 'center', gap: 8, zIndex: 2 },
  callRing: { width: 12, height: 12, borderRadius: 6, margin: -3, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' },
  callDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#FFFFFF' },
  callB: { fontFamily: Fonts.semiBold, fontSize: 13, lineHeight: 16, letterSpacing: 0.26, color: Dome.fg1 },
  callS: { fontFamily: Fonts.regular, fontSize: 12.5, lineHeight: 16, color: Dome.fg2, marginTop: 1 },
  scrim: { position: 'absolute', left: 0, right: 0, top: -200, bottom: 0, backgroundColor: 'rgba(5,7,11,0.45)' },

  // Copy
  copy: { paddingTop: 8, paddingHorizontal: Dome.textSide, gap: 8 },
  eyebrow: { fontFamily: Fonts.regular, fontSize: 13.5, letterSpacing: 0.27, color: Dome.fg2 },
  h1: { fontFamily: Fonts.medium, fontSize: 29, lineHeight: 34, letterSpacing: -0.3, color: Dome.fg1 },
  p: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 24, color: Dome.fg2, marginTop: 4 },
  strong: { fontFamily: Fonts.medium, color: Dome.fg1 },

  // Mic hero
  micStage: { width: 264, height: 264, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  micImg: { width: '100%', height: '100%' },
  // Power-on: a larger image that overflows the stage (so the copy below
  // keeps its position) with the pulse ring anchored to the enlarged frame.
  powerImgWrap: {
    position: 'absolute', width: 360, height: 360, left: '50%', top: '50%', marginLeft: -180, marginTop: -180,
    alignItems: 'center', justifyContent: 'center',
  },
  micFrontImg: { width: 185, height: 185 },
  markWrap: { position: 'absolute' },
  markRing: { ...StyleSheet.absoluteFillObject, borderWidth: 1.5 },
  // USB-C cable: a track that overflows the stage to the left; the wire trails
  // off toward the screen edge and the metal plug docks at the mic's left side.
  cableTrack: {
    position: 'absolute', top: '50%', marginTop: -13, left: -150, right: 218, height: 26,
    flexDirection: 'row', alignItems: 'center',
  },
  cableWire: { flex: 1, height: 8, backgroundColor: '#2b2e36', borderRadius: 4 },
  cablePlug: {
    width: 42, height: 24, borderRadius: 5, backgroundColor: '#cfd1d6',
    shadowColor: Dome.gold, shadowOpacity: 0.45, shadowRadius: 10, shadowOffset: { width: 0, height: 0 },
  },
  cablePlugTip: { position: 'absolute', right: -8, top: 6, width: 9, height: 12, borderRadius: 2, backgroundColor: '#b8bac0' },

  // Intro link hero: DJI mic ↔ InBetween
  introLink: { flexDirection: 'row', alignItems: 'center', gap: 6, width: 300 },
  introSide: { alignItems: 'center', gap: 10 },
  introTileMic: { width: 96, height: 96, alignItems: 'center', justifyContent: 'center' },
  introMicImg: { width: '100%', height: '100%' },
  introTileApp: {
    width: 96, height: 96, borderRadius: 28, backgroundColor: Dome.cardMid,
    borderWidth: 1, borderColor: Dome.border, borderTopColor: Dome.borderTop,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
  },
  introLogoImg: { width: '70%', height: '70%' },
  introLabel: { fontFamily: Fonts.semiBold, fontSize: 13, lineHeight: 16, letterSpacing: 0.26, color: Dome.fg1 },
  introFlow: { flex: 1, height: 40, justifyContent: 'center', marginTop: -26, position: 'relative' },
  introDash: { height: 1, backgroundColor: 'rgba(255,255,255,0.4)', borderRadius: 1 },
  introFile: {
    position: 'absolute', top: '50%', marginTop: -10, left: 0, width: 18, height: 20, borderRadius: 4,
    backgroundColor: Dome.goldSoft, alignItems: 'center', justifyContent: 'center',
  },

  // Numbered list (files step + error sheet)
  listCard: { marginTop: 24, marginHorizontal: Dome.side },
  listCardIn: { paddingVertical: 1 },
  list: {
    marginTop: 20, marginHorizontal: Dome.side, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.26)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 15, paddingLeft: 20, paddingRight: 18 },
  rowLine: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.10)' },
  ledBox: { width: 18, alignItems: 'center' },
  led: { width: 8, height: 8, borderRadius: 4, shadowOpacity: 1, shadowRadius: 5, shadowOffset: { width: 0, height: 0 } },
  rowN: { width: 18, fontFamily: Fonts.medium, fontSize: 18, color: Dome.fg1 },
  rowBody: { flex: 1, minWidth: 0, gap: 2 },
  rowT: { fontFamily: Fonts.medium, fontSize: 16, letterSpacing: -0.2, color: Dome.fg1 },
  rowS: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 20, color: Dome.fg2 },
  chip: { marginTop: 8 },

  // Light iOS nav-bar preview (tap Open)
  navBar: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#F6F6F8', borderRadius: 10,
    borderWidth: 1, borderColor: '#E6E6EA', paddingVertical: 7, paddingHorizontal: 12, gap: 8,
  },
  navBack: { fontFamily: Fonts.medium, fontSize: 12, color: '#007AFF' },
  navTitle: { flex: 1, textAlign: 'center', fontFamily: Fonts.semiBold, fontSize: 12, color: '#000' },
  navOpen: { backgroundColor: '#007AFF', borderRadius: 13, paddingVertical: 4, paddingHorizontal: 13 },
  navOpenTxt: { fontFamily: Fonts.semiBold, fontSize: 11, letterSpacing: 0.4, color: '#fff' },

  // Success ring
  doneHero: { width: 132, height: 132, alignItems: 'center', justifyContent: 'center' },

  // Error sheet
  errSheet: { marginHorizontal: 8, zIndex: 5 },
  errIn: { paddingTop: 29, paddingBottom: 9 }, // + the card's 1pt rim
  errHead: { paddingHorizontal: 24, gap: 12 },
  errH: { fontFamily: Fonts.medium, fontSize: 26, lineHeight: 31, letterSpacing: -0.3, color: Dome.fg1 },
  errAct: { paddingTop: 24, paddingHorizontal: Dome.side, gap: 4 },

  // Bottom
  bottom: { paddingHorizontal: Dome.side },
  foot: { gap: 4 },
  cta: { shadowOpacity: 0.45, shadowRadius: 15, shadowOffset: { width: 0, height: 14 } },
  ctaT: { fontSize: 18, letterSpacing: 0 },
  link: { height: 44, alignItems: 'center', justifyContent: 'center' },
  linkT: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.link },
  hint: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2, textAlign: 'center', paddingHorizontal: 12 },
  status: { height: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  statusT: { fontFamily: Fonts.medium, fontSize: 16, color: 'rgba(255,255,255,0.85)' },
});
