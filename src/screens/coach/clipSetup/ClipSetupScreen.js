// Set up your clip — canvas "InBetween App Screens", coach page, row
// "Clip setup v3 (premium motion, LA367)" = boards DK-Clip1…7 + DK-ClipErr-*
// (copies + reference renders in docs/design/clip-setup/).
//
// This file is the FLOW: which screen shows, and the real LA367 work behind it
// (Bluetooth permission, scan, pairing, sound check). Each screen's look lives in
// ./screens/*.js, built pixel-for-pixel from the boards and driven only by props.
//
// DEV preview (App.js): route.params.preview = { preview:'clip', screen, data }
// renders one screen with fake data — no account, no mic.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import * as La367 from 'la367-mic';
import { clipDiag, pairLa367 } from '../../../services/la367';
import Intro from './screens/Intro';
import Bluetooth from './screens/Bluetooth';
import PowerOn from './screens/PowerOn';
import Choose from './screens/Choose';
import Linking_ from './screens/Linking';
import SoundCheck from './screens/SoundCheck';
import Ready from './screens/Ready';
import ErrBluetoothOff from './screens/ErrBluetoothOff';
import ErrLinkedElsewhere from './screens/ErrLinkedElsewhere';
import ErrNotFound from './screens/ErrNotFound';
import ErrTooQuiet from './screens/ErrTooQuiet';

const SUPPORT_EMAIL = 'hello@useinbetween.com';

// MP3 global_gain → 0…1 voice level. Calibrated on the LA367 (see the
// "sound check: gain …" lines of the technical log); tune here.
const GAIN_FLOOR = 120;
const GAIN_SPAN = 70;
export function levelFromGain(gain) {
  if (!gain) return 0;
  return Math.max(0, Math.min(1, (gain - GAIN_FLOOR) / GAIN_SPAN));
}
export function zoneOf(level) {
  if (level < 0.3) return 'quiet';
  if (level > 0.85) return 'loud';
  return 'good';
}

// Fake data for the DEV preview, matching the boards.
const PREVIEW = {
  choose: {
    clips: [
      { id: 'a', short: '0193', sub: 'Moved just now · 82%', yours: true },
      { id: 'b', short: '0207', sub: 'Nearby' },
      { id: 'c', short: '0154', sub: 'Linked to another coach', disabled: true },
    ],
    selectedId: 'a',
  },
  linking: {
    rows: [
      { key: 'link', title: 'Linked to your account', state: 'done' },
      { key: 'clock', title: 'Clock set', state: 'done' },
      { key: 'space', title: 'Checking free space', state: 'doing' },
      { key: 'battery', title: 'Checking battery', state: 'todo', value: '82%' },
    ],
    done: false,
  },
  sound: { level: 0.62, zone: 'good', listening: true, recording: true, canContinue: true, chip: 'Listening' },
};

function clipShort(id) { return (id || '').replace(/-/g, '').slice(-4).toUpperCase(); }

export default function ClipSetupScreen({ navigation, route }) {
  const preview = route?.params?.preview;
  // route.params.start: open on a given step (My clip ▸ Test the mic → 'sound').
  const [screen, setScreen] = useState(preview?.screen || route?.params?.start || 'intro');
  const [clips, setClips] = useState([]);          // [{ id, name, rssi }]
  const [selectedId, setSelectedId] = useState(null);
  const [linkRows, setLinkRows] = useState(null);
  const [linkDone, setLinkDone] = useState(false);
  const [engine, setEngine] = useState(null);
  const [soundOk, setSoundOk] = useState(false);
  const [stoppingTest, setStoppingTest] = useState(false);
  const scanRun = useRef(0);
  const goodSince = useRef(null);
  const listenSince = useRef(null);
  const testOn = useRef(false);

  // Diagnostics: which step each real coach reaches, and where they get stuck.
  const peakGain = useRef(0);
  useEffect(() => {
    if (preview) return;
    clipDiag(`setup ${screen}${screen === 'ready' || screen === 'errQuiet' ? ` peak=${Math.round(peakGain.current)}` : ''}`);
  }, [screen, preview]);

  const later = useCallback(() => navigation.goBack(), [navigation]);
  const contact = useCallback(() => Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('My InBetween clip')}`).catch(() => {}), []);

  // ── Bluetooth ──────────────────────────────────────────────────────────
  async function continueBluetooth() {
    const st = await La367.requestBluetooth();
    setScreen(st === 'on' ? 'power' : 'errBluetooth');
  }
  async function startSetup() {
    const s = await La367.getState().catch(() => null);
    // Never asked yet → explain first; already allowed → straight to the clip.
    if (s?.bluetooth === 'on') setScreen('power');
    else if (s?.bluetooth === 'off' || s?.bluetooth === 'denied') setScreen('errBluetooth');
    else setScreen('bluetooth');
  }

  // ── Find: scan until clips show up, then a short extra listen for others ─
  const scan = useCallback(async () => {
    const run = ++scanRun.current;
    setClips([]);
    const seen = {};
    const started = Date.now();
    let firstAt = null;
    try {
      while (run === scanRun.current) {
        const list = await La367.scan(3);
        if (run !== scanRun.current) return;
        list.forEach((d) => { seen[d.id] = { ...seen[d.id], ...d }; });
        const all = Object.values(seen).sort((a, b) => (b.rssi ?? -999) - (a.rssi ?? -999));
        if (all.length && !firstAt) firstAt = Date.now();
        if (firstAt && Date.now() - firstAt >= 2500) {
          setClips(all);
          setSelectedId(all[0].id);
          setScreen('choose');
          return;
        }
        if (Date.now() - started > 30000) { setScreen('errNotFound'); return; }
      }
    } catch {
      if (run === scanRun.current) setScreen('errBluetooth');
    }
  }, []);
  useEffect(() => {
    if (preview || screen !== 'power') return undefined;
    scan();
    return () => { scanRun.current++; };
  }, [screen, scan, preview]);

  // ── Link: pair, then tick the rows with what the clip told us ────────────
  async function link(takeOver = false) {
    const id = selectedId;
    if (!id) return;
    setScreen('linking');
    setLinkDone(false);
    setLinkRows([
      { key: 'link', title: 'Linked to your account', state: 'doing' },
      { key: 'clock', title: 'Clock set', state: 'todo' },
      { key: 'space', title: 'Checking free space', state: 'todo' },
      { key: 'battery', title: 'Checking battery', state: 'todo' },
    ]);
    try {
      const st = await pairLa367(id, takeOver);
      const gb = st?.freeMB != null ? `${Math.round(st.freeMB / 1024)} GB free` : undefined;
      const bat = st?.battery != null ? `${st.battery}%` : undefined;
      const steps = [
        { key: 'link', title: 'Linked to your account', state: 'done' },
        { key: 'clock', title: 'Clock set', state: 'done' },
        { key: 'space', title: 'Checking free space', state: 'done', value: gb },
        { key: 'battery', title: 'Checking battery', state: 'done', value: bat },
      ];
      // Reveal one row at a time (the board's rhythm), all already true.
      for (let i = 0; i < steps.length; i++) {
        setLinkRows(steps.map((r, j) => (j < i ? r : j === i ? { ...r, state: 'doing' } : { ...r, state: 'todo', value: undefined })));
        await new Promise((r) => setTimeout(r, 550));
      }
      setLinkRows(steps);
      setLinkDone(true);
    } catch (e) {
      const msg = e?.message || String(e);
      setScreen(msg.startsWith('BOUND_ELSEWHERE:') ? 'errLinked' : 'errNotFound');
    }
  }

  // ── Sound check: stream what the clip records, read the voice level ──────
  useEffect(() => {
    if (preview || screen !== 'sound') return undefined;
    testOn.current = true;
    setSoundOk(false);
    goodSince.current = null;
    listenSince.current = null;
    La367.startTest().catch(() => {});
    const sub = La367.addStateListener((s) => setEngine(s));
    return () => {
      try { sub?.remove(); } catch {}
      if (testOn.current) { testOn.current = false; La367.stopTest().catch(() => {}); }
    };
  }, [screen, preview]);

  const test = engine?.test;
  const listening = !!test && test.lastPacketMsAgo != null && test.lastPacketMsAgo < 1500;
  const recording = !!engine?.micRecording;
  if (test?.peak > peakGain.current) peakGain.current = test.peak;
  const level = listening ? levelFromGain(test?.gain) : 0;
  const zone = listening ? zoneOf(level) : 'none';

  useEffect(() => {
    if (preview || screen !== 'sound') return;
    const now = Date.now();
    if (listening && !listenSince.current) listenSince.current = now;
    if (listening && zone !== 'quiet') {
      if (!goodSince.current) goodSince.current = now;
      if (now - goodSince.current > 1500) setSoundOk(true);
    } else {
      goodSince.current = null;
    }
    // Listening for 8 s and still too quiet → help screen.
    if (!soundOk && listenSince.current && now - listenSince.current > 8000 && zone === 'quiet') {
      listenSince.current = null;
      setScreen('errQuiet');
    }
  }, [engine, listening, zone, soundOk, screen, preview]);

  // Continue: the coach slides the switch down; once the clip stops, the little
  // test file is verified and deleted from it, then Ready.
  useEffect(() => {
    if (!stoppingTest || recording) return;
    (async () => {
      testOn.current = false;
      await La367.stopTest().catch(() => {});
      setStoppingTest(false);
      setScreen('ready');
    })();
  }, [stoppingTest, recording]);
  function finishSound() {
    if (recording) { setStoppingTest(true); return; }
    testOn.current = false;
    La367.stopTest().catch(() => {});
    setScreen('ready');
  }
  function skipSound() {
    testOn.current = false;
    La367.stopTest().catch(() => {});
    setScreen('ready');
  }

  const chip = stoppingTest && recording ? 'Slide down to finish'
    : !recording ? 'Not recording'
    : listening ? 'Listening' : 'Connecting…';

  useEffect(() => {
    if (screen === 'ready' && route?.params?.start === 'sound' && !preview) navigation.goBack();
  }, [screen]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── render ─────────────────────────────────────────────────────────────
  const p = preview?.data || {};
  const back = (to) => () => setScreen(to);
  let body = null;
  switch (screen) {
    case 'intro':
      body = <Intro onBack={later} onLater={later} onSetUp={preview ? () => {} : startSetup} {...p} />;
      break;
    case 'bluetooth':
      body = <Bluetooth onBack={back('intro')} onLater={later} onContinue={continueBluetooth} onDenied={() => setScreen('errBluetooth')} {...p} />;
      break;
    case 'power':
      body = <PowerOn onBack={back('intro')} onLater={later} searching onNothing={() => setScreen('errNotFound')} {...p} />;
      break;
    case 'choose': {
      const list = preview ? PREVIEW.choose.clips : clips.map((c, i) => ({
        id: c.id,
        short: clipShort(c.id),
        sub: i === 0 ? 'Closest to your phone' : 'Nearby',
        yours: c.id === selectedId,
      }));
      body = (
        <Choose
          onBack={back('power')}
          onLater={later}
          clips={list}
          selectedId={preview ? PREVIEW.choose.selectedId : selectedId}
          onSelect={(id) => setSelectedId(id)}
          onUse={() => link(false)}
          onNotListed={() => setScreen('errNotFound')}
          {...p}
        />
      );
      break;
    }
    case 'linking':
      body = (
        <Linking_
          rows={preview ? PREVIEW.linking.rows : (linkRows || [])}
          done={preview ? PREVIEW.linking.done : linkDone}
          onContinue={() => setScreen('sound')}
          {...p}
        />
      );
      break;
    case 'sound':
      body = (
        <SoundCheck
          onBack={back('choose')}
          onLater={later}
          {...(preview ? PREVIEW.sound : { level, zone, listening, recording, stopping: stoppingTest, canContinue: soundOk, chip, busy: stoppingTest && !recording })}
          onContinue={finishSound}
          {...p}
        />
      );
      break;
    case 'ready':
      body = route?.params?.start === 'sound'
        ? null // a re-test from My clip: go straight back there
        : <Ready onStart={() => navigation.navigate('StartClass')} onLater={later} {...p} />;
      break;
    case 'errBluetooth':
      body = <ErrBluetoothOff onOpenSettings={() => Linking.openSettings().catch(() => {})} onNotNow={later} {...p} />;
      break;
    case 'errLinked':
      body = <ErrLinkedElsewhere onChooseAnother={back('power')} onContact={contact} onMoveHere={() => link(true)} {...p} />;
      break;
    case 'errNotFound':
      body = <ErrNotFound onTryAgain={back('power')} onContact={contact} onBack={back('intro')} {...p} />;
      break;
    case 'errQuiet':
      body = <ErrTooQuiet onTryAgain={back('sound')} onSkip={skipSound} {...p} />;
      break;
    default:
      body = null;
  }
  return <View style={{ flex: 1, backgroundColor: '#05070b' }}>{body}</View>;
}
