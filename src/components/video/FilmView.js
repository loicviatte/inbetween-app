// Filming during a lesson (design page 14: P2, P3). 1080p at 60 pictures a
// second, five minutes at most. When this iPhone's microphone records the lesson,
// the camera leaves it alone (turning it on here would stop the lesson): the
// recorder keeps a copy of its sound meanwhile, laid under the film at the end.
import React, { useEffect, useRef, useState } from 'react';
import { Alert, Animated, Linking, Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Glass, GhostButton, useDomeTop } from '../dome';
import { ChevronLeft } from '../dome/icons';
import { Fonts } from '../../theme';
import ContinuousAudioRecorder from 'continuous-audio-recorder';
import { MAX_FILM_SEC, clock } from '../../services/video/videoLogic';
import { HAS_CAMERA, filmFolder } from '../../services/video/lessonVideos';
import { RED, RoundButton, VideoGround } from './pieces';

const BIT_RATE = 8; // Mbit/s in H.265: five minutes stay near 300 MB

// lessonTime: "18:50", kept running by the caller · onFilmed({ uri, durationSec,
// startedAt, hasSound })
export default function FilmView({ visible, onClose, ...rest }) {
  return (
    <Modal visible={visible} animationType="fade" presentationStyle="fullScreen" onRequestClose={onClose} statusBarTranslucent>
      <SafeAreaProvider>{visible ? (HAS_CAMERA ? <Film onClose={onClose} {...rest} /> : <FilmFrame onClose={onClose} {...rest} note="Update InBetween to film a lesson." />) : null}</SafeAreaProvider>
    </Modal>
  );
}

function Film({ onClose, lessonTime, micBusy, onFilmed }) {
  const { Camera, useCameraDevice, useCameraFormat } = require('react-native-vision-camera');
  const camera = useRef(null);
  const device = useCameraDevice('back');
  const format = useCameraFormat(device, [{ fps: 60 }, { videoResolution: { width: 1920, height: 1080 } }, { videoStabilizationMode: 'standard' }]);
  const [allowed, setAllowed] = useState(null); // null while asking
  const [sound, setSound] = useState(false);
  const [ready, setReady] = useState(false);
  const [since, setSince] = useState(null);
  const stopping = useRef(false);
  const starting = useRef(false);
  const [saving, setSaving] = useState(false);
  const taking = useRef(false);
  const drop = () => { if (taking.current) { taking.current = false; try { ContinuousAudioRecorder.cancelTake(); } catch { /* nothing to drop */ } } };

  async function finished(f, startedAt) {
    setSince(null);
    setSaving(true);
    let uri = f.path;
    let hasSound = sound;
    if (taking.current) {
      taking.current = false;
      const late = new Promise((r) => setTimeout(() => r(null), 30000));
      const full = await Promise.race([ContinuousAudioRecorder.finishTake(f.path, f.startedAt || 0), late]).catch((e) => { console.warn('[FilmView] sound:', e?.message); return null; });
      if (full) { uri = full; hasSound = true; }
    }
    await onFilmed({ uri, silentUri: uri === f.path ? null : f.path, durationSec: f.duration, startedAt, hasSound });
    setSaving(false);
  }

  useEffect(() => {
    (async () => {
      const cam = await Camera.requestCameraPermission();
      if (cam === 'granted' && !micBusy) setSound((await Camera.requestMicrophonePermission()) === 'granted');
      setAllowed(cam === 'granted');
    })().catch(() => setAllowed(false));
  }, [Camera, micBusy]);

  async function start() {
    if (!ready || since || starting.current) return;
    starting.current = true;
    const path = await filmFolder().catch(() => undefined);
    starting.current = false;
    if (!camera.current) return; // closed meanwhile
    const startedAt = Date.now();
    stopping.current = false;
    if (micBusy) { try { taking.current = ContinuousAudioRecorder.startTake(); } catch (e) { console.warn('[FilmView] take:', e?.message); } }
    camera.current.startRecording({
      path,
      fileType: 'mp4',
      videoCodec: 'h265',
      onRecordingFinished: (f) => { finished(f, startedAt); },
      onRecordingError: (e) => { drop(); setSince(null); console.warn('[FilmView]', e?.code, e?.message); Alert.alert('The video was not saved', 'The camera stopped. The lesson is still recording; try to film again.'); },
    });
    setSince(startedAt);
  }
  function stop() {
    if (!since || stopping.current) return;
    stopping.current = true;
    camera.current.stopRecording().catch((e) => { stopping.current = false; console.warn('[FilmView] stop:', e?.message); });
  }

  return (
    <FilmFrame
      onClose={onClose}
      lessonTime={lessonTime}
      since={since}
      onLimit={stop}
      onPress={since ? stop : start}
      disabled={!ready || saving}
      saving={saving}
      note={allowed === false ? 'InBetween cannot use the camera.' : allowed && !device ? 'No camera found.' : null}
      settings={allowed === false}
    >
      {allowed && device ? (
        <TapToFocus enabled={ready && device.supportsFocus} onFocus={(p) => camera.current?.focus(p).catch((e) => console.warn('[FilmView] focus:', e?.code, e?.message))}>
        <Camera
          ref={camera}
          style={StyleSheet.absoluteFill}
          device={device}
          format={format}
          fps={format ? Math.min(60, format.maxFps) : undefined}
          isActive
          video
          audio={sound}
          videoBitRate={BIT_RATE}
          videoStabilizationMode={format?.videoStabilizationModes?.includes('standard') ? 'standard' : 'off'}
          enableZoomGesture
          onInitialized={() => setReady(true)}
          onError={(e) => console.warn('[FilmView] camera:', e?.code, e?.message)}
        />
        </TapToFocus>
      ) : null}
    </FilmFrame>
  );
}

// Tap the picture: the camera focuses and sets the light there, and the square
// shows where. It wraps the camera rather than lie over it, so that pinching to
// zoom still reaches it. The camera goes back to focusing by itself when the
// picture changes.
export function TapToFocus({ enabled, onFocus, children }) {
  const [at, setAt] = useState(null);
  const shown = useRef(new Animated.Value(0)).current;
  const tap = useRef(null);
  const scale = shown.interpolate({ inputRange: [0, 1], outputRange: [1.35, 1] });
  function release(e) {
    const from = tap.current;
    tap.current = null;
    const { pageX: x, pageY: y } = e.nativeEvent;
    if (!enabled || !from || Math.hypot(x - from.x, y - from.y) > 12) return;
    onFocus({ x, y });
    setAt({ x, y });
    shown.stopAnimation();
    shown.setValue(0);
    Animated.sequence([
      Animated.timing(shown, { toValue: 1, duration: 180, useNativeDriver: true }),
      Animated.delay(1100),
      Animated.timing(shown, { toValue: 0, duration: 300, useNativeDriver: true }),
    ]).start(({ finished }) => finished && setAt(null));
  }
  return (
    <View
      style={StyleSheet.absoluteFill}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => { tap.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY }; }}
      onResponderMove={(e) => { if (e.nativeEvent.touches?.length > 1) tap.current = null; }}
      onResponderTerminate={() => { tap.current = null; }}
      onResponderRelease={release}
    >
      {children}
      {at ? <Animated.View pointerEvents="none" style={[f.focus, { left: at.x - 44, top: at.y - 44, opacity: shown, transform: [{ scale }] }]} /> : null}
    </View>
  );
}

// What lies over the picture. since: filming started then (null: ready to).
export function FilmFrame({ children, onClose, lessonTime, since, onLimit, onPress, disabled, saving, note, settings }) {
  const top = useDomeTop();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!since) return undefined;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [since]);
  const sec = since ? Math.max(0, (now - since) / 1000) : 0;
  useEffect(() => { if (sec >= MAX_FILM_SEC) onLimit?.(); }, [sec >= MAX_FILM_SEC]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View style={{ flex: 1, backgroundColor: '#05070b' }}>
      <VideoGround />
      {children}
      <View style={[f.top, { top: top + 4 }]}>
        <RoundButton label="Back to the videos" onPress={onClose} disabled={!!since || saving}><ChevronLeft size={18} /></RoundButton>
        <Glass radius={22} style={f.lesson}><View style={f.dot} /><Text style={f.lessonT} allowFontScaling={false}>{lessonTime}</Text></Glass>
      </View>
      {since ? <View style={[f.count, { top: top + 64 }]}><View style={[f.dot, { backgroundColor: '#FFFFFF' }]} /><Text style={f.countT} allowFontScaling={false}>{clock(sec)}</Text></View> : null}
      {saving ? <View style={[f.count, f.saving, { top: top + 64 }]}><Text style={[f.countT, { color: '#FFFFFF' }]}>Saving…</Text></View> : null}
      {note ? (
        <View style={f.note}><Text style={f.noteT}>{note}</Text>{settings ? <GhostButton label="Open Settings" onPress={() => Linking.openSettings()} /> : null}</View>
      ) : (
        <>
          <TouchableOpacity style={f.shutter} onPress={onPress} disabled={disabled} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={since ? 'Stop filming' : 'Start filming'}>
            <View style={since ? f.stop : f.start} />
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}

const f = StyleSheet.create({
  top: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between' },
  lesson: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 16 },
  lessonT: { fontFamily: Fonts.medium, fontSize: 16, color: '#FFFFFF', fontVariant: ['tabular-nums'] },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: RED },
  count: { position: 'absolute', alignSelf: 'center', height: 34, borderRadius: 17, backgroundColor: RED, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 },
  countT: { fontFamily: Fonts.semiBold, fontSize: 15.5, color: '#FFFFFF', fontVariant: ['tabular-nums'] },
  saving: { backgroundColor: 'rgba(20,24,34,0.88)' },
  focus: { position: 'absolute', width: 88, height: 88, borderRadius: 14, borderWidth: 1.2, borderColor: 'rgba(255,255,255,0.75)' },
  shutter: { position: 'absolute', alignSelf: 'center', bottom: 44, width: 80, height: 80, borderRadius: 40, borderWidth: 4, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  start: { width: 64, height: 64, borderRadius: 32, backgroundColor: RED },
  stop: { width: 30, height: 30, borderRadius: 8, backgroundColor: RED },
  note: { position: 'absolute', left: 40, right: 40, top: '42%', alignItems: 'center', gap: 18 },
  noteT: { fontFamily: Fonts.regular, fontSize: 17, lineHeight: 24, color: '#FFFFFF', textAlign: 'center' },
});
