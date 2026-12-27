// The coach's player (design page 14, row 3): draw on the picture, slow motion,
// picture by picture, speak over it, delete. Speaking keeps the voice and every
// gesture (play, pause, speed, scrub, drawings); the original stays untouched
// and the new "debrief" replays both together.
import React, { useEffect, useRef, useState } from 'react';
import { Alert, Modal, View, Text, TouchableOpacity, PanResponder, StyleSheet, useWindowDimensions } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { VideoView } from 'expo-video';
import { useAudioRecorder, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio';
import { Glass, useDomeTop } from '../dome';
import { Dome } from '../../theme/dome';
import { Fonts } from '../../theme';
import { SPEEDS, clock, pictureRect } from '../../services/video/videoLogic';
import { TrashIcon } from '../lessons/focus/icons';
import { CenterPopup, InfoPopup, Gold, TextLink } from '../lessons/focus/sheets';
import DrawingPad, { COLORS, Shapes, TOOLS } from './Drawing';
import { CloseIcon, FootShade, MicIcon, OutlinePill, PauseGlyph, PlayGlyph, RED, RoundButton, StepGlyph, ToolIcon, UndoIcon, VideoGround } from './pieces';
import { PencilIcon } from '../lessons/focus/icons';
import usePlayback from './usePlayback';

export const speedLabel = (r) => `${r}×`;

// The line under the video: drag it, or tap on it.
export function Scrubber({ time, length, onStart, onMove, onEnd, children, label = 'Position in the video' }) {
  const [w, setW] = useState(1);
  const live = useRef({});
  live.current = { w, length, onStart, onMove, onEnd };
  const pan = useRef(null);
  if (!pan.current) {
    const at = (e) => Math.max(0, Math.min(1, e.nativeEvent.locationX / live.current.w)) * (live.current.length || 0);
    const origin = { x: 0, t: 0 };
    pan.current = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => { origin.t = at(e); live.current.onStart?.(); live.current.onMove(origin.t); },
      onPanResponderMove: (e, g) => live.current.onMove(Math.max(0, Math.min(live.current.length, origin.t + (g.dx / live.current.w) * live.current.length))),
      onPanResponderRelease: () => live.current.onEnd?.(),
      onPanResponderTerminate: () => live.current.onEnd?.(),
    });
  }
  return (
    <View style={v.scrub} onLayout={(e) => setW(e.nativeEvent.layout.width)} {...pan.current.panHandlers} accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: clock(time) }}>
      <View style={v.track} pointerEvents="none">
        {children ? children(w) : <View style={[v.fill, { width: length ? `${Math.min(100, (time / length) * 100)}%` : 0 }]} />}
      </View>
    </View>
  );
}

// Back one picture · play · forward one picture
export function Transport({ playing, onToggle, onStep }) {
  return (
    <>
      <RoundButton outline size={46} label="One picture back" onPress={() => onStep(-1)}><StepGlyph back /></RoundButton>
      <RoundButton fill="#FFFFFF" size={56} label={playing ? 'Pause' : 'Play'} onPress={onToggle}>{playing ? <PauseGlyph size={24} /> : <PlayGlyph size={24} color="#000000" />}</RoundButton>
      <RoundButton outline size={46} label="One picture forward" onPress={() => onStep(1)}><StepGlyph /></RoundButton>
    </>
  );
}

export function Speeds({ value, onPick }) {
  return (
    <Glass radius={26} style={v.speeds}>
      {SPEEDS.map((r) => (
        <TouchableOpacity key={r} style={[v.speed, r === value && v.speedOn]} onPress={() => onPick(r)} accessibilityRole="button" accessibilityState={{ selected: r === value }}>
          <Text style={[v.speedT, r === value && { color: '#000000', fontFamily: Fonts.semiBold }]}>{speedLabel(r)}</Text>
        </TouchableOpacity>
      ))}
    </Glass>
  );
}

export function DeletePopup({ visible, title = 'Delete this video?', body = 'It cannot be brought back.', action = 'Delete', onDelete, onClose, busy }) {
  return (
    <CenterPopup visible={visible} onClose={onClose} title={title} body={body} width={318} lift={42}>
      <TouchableOpacity style={v.delete} onPress={onDelete} disabled={busy} activeOpacity={0.85} accessibilityRole="button"><Text style={v.deleteT}>{action}</Text></TouchableOpacity>
      <TextLink label="Keep" onPress={onClose} style={{ marginTop: 5, marginBottom: -12 }} />
    </CenterPopup>
  );
}

// video: from services/video/lessonVideos · micBusy: this iPhone's microphone is
// recording the lesson (video muted, no speaking) · onDebrief({ voiceUri,
// durationSec, events }) · onDrawings(shapes) · onDelete(). initial: previews.
export default function VideoStudio({ video, onClose, ...rest }) {
  return (
    <Modal visible={!!video} animationType="fade" presentationStyle="fullScreen" onRequestClose={onClose} statusBarTranslucent>
      <SafeAreaProvider>{video ? <Studio key={video.id} video={video} onClose={onClose} {...rest} /> : null}</SafeAreaProvider>
    </Modal>
  );
}

export function Studio({ video, micBusy, onClose, onDrawings, onDebrief, onDelete, initial = {} }) {
  const top = useDomeTop();
  const { width, height } = useWindowDimensions();
  const [speaking, setSpeaking] = useState(initial.speaking || null); // null | 'on' | 'paused'
  const pb = usePlayback(video.uri, { muted: micBusy || !!speaking, durationSec: video.durationSec });
  const rect = pictureRect(width, height, pb.ratio || 9 / 16);
  const [shapes, setShapes] = useState(video.drawings || []);
  const [shown, setShown] = useState(true); // the "Debrief" switch
  const [tools, setTools] = useState(!!initial.tools);
  const [tool, setTool] = useState(initial.tool || 'arrow');
  const [color, setColor] = useState('gold');
  const [colors, setColors] = useState(!!initial.colors);
  const [speeds, setSpeeds] = useState(!!initial.speeds);
  const [asking, setAsking] = useState(!!initial.asking);
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);

  // ── Drawings ──
  const change = (next, strokes) => { setShapes(next); note({ d: next, ...(strokes ? { s: strokes } : {}) }); onDrawings?.(next); };
  const openTools = () => { pb.pause(); note({ on: false }); setShown(true); setTools(true); setSpeeds(false); };

  // ── Speaking: the voice, and what happens on the screen meanwhile ──
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const tape = useRef(null); // { events, before, since }
  const [voice, setVoice] = useState(initial.voice || 0);
  const voiceAt = () => { const t = tape.current; return t ? t.before + (t.since ? (Date.now() - t.since) / 1000 : 0) : 0; };
  // One gesture on the tape: where the video is, whether it plays, how fast.
  function note(more = {}) {
    if (!tape.current) return;
    tape.current.events.push({ at: Math.round(voiceAt() * 1000) / 1000, pos: Math.round((pb.player.currentTime || 0) * 1000) / 1000, on: !!pb.player.playing, r: pb.rate, ...more });
  }
  useEffect(() => {
    if (speaking !== 'on' || initial.speaking) return undefined;
    const id = setInterval(() => setVoice(voiceAt()), 250);
    return () => clearInterval(id);
  }, [speaking]); // eslint-disable-line react-hooks/exhaustive-deps

  async function speak() {
    if (micBusy) { setInfo({ title: 'The iPhone is recording', body: 'Its microphone is taken by the lesson. You can speak over this video once it has ended.' }); return; }
    if (busy) return;
    setBusy(true);
    try {
      pb.pause();
      const { granted } = await requestRecordingPermissionsAsync();
      if (!granted) { setInfo({ title: 'Microphone off', body: 'Turn it on for InBetween in the iPhone’s Settings to speak over a video.' }); return; }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      tape.current = { events: [], before: 0, since: Date.now() };
      note({ on: false, d: shown ? shapes : [] });
      setVoice(0);
      setSpeeds(false);
      setSpeaking('on');
    } catch (e) {
      console.warn('[VideoStudio] speak:', e?.message);
      Alert.alert('Could not start', 'The microphone did not start. Try again.');
    } finally { setBusy(false); }
  }
  // Pausing the voice stops the video too: nothing happens on the tape.
  function pauseVoice() {
    pb.pause();
    note({ on: false });
    tape.current.before = voiceAt();
    tape.current.since = null;
    recorder.pause();
    setSpeaking('paused');
  }
  function resumeVoice() {
    recorder.record();
    tape.current.since = Date.now();
    note({ on: false });
    setSpeaking('on');
  }
  async function stopVoice(keep = true) {
    const t = tape.current;
    const length = voiceAt();
    pb.pause();
    tape.current = null;
    try { await recorder.stop(); } catch (e) { console.warn('[VideoStudio] stop:', e?.message); }
    setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    setSpeaking(null);
    if (!keep || !t || length < 1) return; // a tap by mistake
    setBusy(true);
    try {
      // The file can come a moment after the recorder stops.
      for (let i = 0; i < 20 && !(recorder.uri || recorder.getStatus?.().url); i += 1) await new Promise((r) => setTimeout(r, 100));
      const voiceUri = recorder.uri || recorder.getStatus?.().url;
      if (!voiceUri) throw new Error('no voice file');
      await onDebrief({ voiceUri, durationSec: length, events: t.events });
      onClose();
    } catch (e) {
      console.warn('[VideoStudio] save:', e?.message);
      Alert.alert('Could not save', 'Your voice was not saved. Try again.');
    } finally { setBusy(false); }
  }
  // Leaving in the middle of a sentence must not leave the microphone on.
  useEffect(() => () => {
    if (!tape.current) return;
    tape.current = null;
    recorder.stop().catch(() => {});
    setAudioModeAsync({ allowsRecording: false }).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const wasOn = useRef(false);
  const toggle = () => { const on = !pb.player.playing; if (on) { setTools(false); pb.play(); } else pb.pause(); note({ on }); };
  const step = (n) => { const pos = pb.step(n); note({ on: false, pos }); };
  const pick = (r) => { pb.setRate(r); note({ r }); setSpeeds(false); };
  const flip = () => { const next = !shown; setShown(next); if (!next) setTools(false); note({ d: next ? shapes : [] }); };

  const paused = speaking === 'paused';
  return (
    <View style={{ flex: 1, backgroundColor: '#05070b' }}>
      <VideoGround />
      {video.uri ? <VideoView player={pb.player} style={StyleSheet.absoluteFill} contentFit={rect.h >= height ? 'cover' : 'contain'} nativeControls={false} allowsPictureInPicture={false} /> : null}
      <FootShade />
      {shown ? <Shapes shapes={shapes} rect={rect} /> : null}
      {tools && !paused ? <DrawingPad tool={tool} color={color} rect={rect} clock={voiceAt} onShape={(x, strokes) => change([...shapes, x], strokes)} /> : null}

      {speaking ? (
        <View style={[v.voice, { top: top + 2 }, paused && v.voicePaused]}>
          <Text style={[v.voiceN, paused && { color: '#FFFFFF' }]} allowFontScaling={false}>{clock(voice)}</Text>
          <Text style={[v.voiceT, paused && { color: '#FFFFFF' }]} numberOfLines={1}>{paused ? 'Paused' : 'Voice + screen'}</Text>
          <TouchableOpacity style={[v.voiceB, paused && { backgroundColor: '#FFFFFF' }]} onPress={paused ? resumeVoice : pauseVoice} accessibilityRole="button">
            <MicIcon size={17} color={paused ? '#000000' : '#FFFFFF'} />
            <Text style={[v.voiceBT, paused && { color: '#000000' }]}>{paused ? 'Resume' : 'Pause'}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={[v.top, { top: top + 4 }]}>
          <RoundButton label="Close" onPress={onClose}><CloseIcon /></RoundButton>
          <TouchableOpacity onPress={flip} activeOpacity={0.85} accessibilityRole="switch" accessibilityState={{ checked: shown }} accessibilityLabel="Debrief: show the drawings">
            <Glass radius={22} style={v.switch}>
              <Text style={v.switchT}>Debrief</Text>
              <View style={[v.sw, shown && v.swOn]}><View style={[v.knob, shown ? { right: 2, backgroundColor: '#05070b' } : { left: 2, backgroundColor: '#FFFFFF' }]} /></View>
            </Glass>
          </TouchableOpacity>
        </View>
      )}

      {tools ? (
        <Glass radius={26} style={[v.tools, { bottom: 226 }]}>
          {TOOLS.map((t) => (
            <TouchableOpacity key={t} style={[v.tool, t === tool && { backgroundColor: '#FFFFFF' }]} onPress={() => { setTool(t); setColors(false); }} accessibilityRole="button" accessibilityLabel={{ line: 'Line', arrow: 'Arrow', circle: 'Circle', free: 'Free hand', angle: 'Angle' }[t]} accessibilityState={{ selected: t === tool }}>
              <ToolIcon tool={t} color={t === tool ? '#000000' : '#FFFFFF'} />
            </TouchableOpacity>
          ))}
          <View style={v.toolSep} />
          <TouchableOpacity style={v.tool} onPress={() => setColors((x) => !x)} accessibilityRole="button" accessibilityLabel="Colour"><View style={[v.dot, { backgroundColor: COLORS[color] }]} /></TouchableOpacity>
          <View style={v.toolSep} />
          <TouchableOpacity style={v.tool} onPress={() => { setTools(false); setColors(false); }} accessibilityRole="button" accessibilityLabel="Close the drawing tools"><CloseIcon /></TouchableOpacity>
        </Glass>
      ) : (
        <RoundButton size={52} label="Draw" onPress={openTools} style={{ position: 'absolute', right: 16, bottom: 226 }}><PencilIcon size={19} /></RoundButton>
      )}
      {tools && colors ? (
        <Glass radius={26} style={v.colors}>
          {Object.keys(COLORS).map((c) => (
            <TouchableOpacity key={c} style={v.colorB} onPress={() => { setColor(c); setColors(false); }} accessibilityRole="button" accessibilityLabel={c}><View style={[v.dot, { backgroundColor: COLORS[c], borderColor: c === color ? '#FFFFFF' : 'rgba(255,255,255,0.35)' }]} /></TouchableOpacity>
          ))}
        </Glass>
      ) : null}

      <View style={v.mid} pointerEvents="box-none">
        {speeds ? <Speeds value={pb.rate} onPick={pick} /> : (
          <>
            <Text style={v.time} allowFontScaling={false}>{clock(pb.time)} / {clock(pb.length)}</Text>
            {tools ? (
              <>
                <OutlinePill label="Undo the last drawing" onPress={() => shapes.length && change(shapes.slice(0, -1))}><UndoIcon /><Text style={v.midT}>Undo</Text></OutlinePill>
                <OutlinePill label="Clear every drawing" onPress={() => shapes.length && change([])}><TrashIcon size={16} color={RED} /><Text style={[v.midT, { color: '#FF8F85' }]}>Clear</Text></OutlinePill>
              </>
            ) : null}
            <OutlinePill label={`Speed ${speedLabel(pb.rate)}`} on={pb.rate !== 1} style={{ width: 76, paddingHorizontal: 4 }} onPress={() => { setSpeeds(true); setTools(false); }}>
              <Text style={[v.midT, pb.rate !== 1 && { color: '#000000', fontFamily: Fonts.semiBold }]}>{speedLabel(pb.rate)}</Text>
            </OutlinePill>
          </>
        )}
      </View>

      <View style={v.line}>
        <Scrubber
          time={pb.time}
          length={pb.length}
          onStart={() => { wasOn.current = pb.player.playing; pb.scrub.start(); note({ on: false }); }}
          onMove={(t) => { pb.scrub.move(t); note({ on: false, pos: t }); }}
          onEnd={() => { pb.scrub.end(); if (wasOn.current) { pb.play(); note({ on: true }); } }}
        />
      </View>

      <View style={v.foot}>
        {speaking ? (
          <TouchableOpacity style={[v.speak, { backgroundColor: RED }]} onPress={() => stopVoice(true)} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Stop and save"><View style={v.square} /><Text style={v.speakT}>Stop</Text></TouchableOpacity>
        ) : (
          <Gold label="Speak" icon={<MicIcon size={17} color={Dome.onGold} />} height={48} onPress={speak} disabled={busy} style={v.speakW} textStyle={{ fontSize: 16 }} accessibilityLabel="Speak over this video" />
        )}
        <Transport playing={pb.playing} onToggle={toggle} onStep={step} />
        <View style={{ flex: 1 }} />
        {speaking ? null : <RoundButton size={46} label="Delete this video" onPress={() => { pb.pause(); setAsking(true); }}><TrashIcon size={18} color={RED} /></RoundButton>}
      </View>
      {speaking === 'on' ? <View pointerEvents="none" style={v.frame} /> : null}

      <DeletePopup visible={asking} busy={busy} onClose={() => setAsking(false)} onDelete={async () => { setBusy(true); try { await onDelete(); } finally { setBusy(false); setAsking(false); } }} />
      <InfoPopup visible={!!info} title={info?.title} body={info?.body} onClose={() => setInfo(null)} />
    </View>
  );
}

export const v = StyleSheet.create({
  top: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between' },
  switch: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 15, paddingRight: 8 },
  switchT: { fontFamily: Fonts.regular, fontSize: 15.5, color: '#FFFFFF' },
  sw: { width: 42, height: 26, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.22)' },
  swOn: { backgroundColor: '#FFFFFF' },
  knob: { position: 'absolute', top: 2, width: 22, height: 22, borderRadius: 11 },

  voice: { position: 'absolute', left: 16, right: 16, height: 52, borderRadius: 26, backgroundColor: RED, borderWidth: 1, borderColor: RED, flexDirection: 'row', alignItems: 'center', gap: 11, paddingLeft: 16, paddingRight: 4 },
  voicePaused: { backgroundColor: 'rgba(120,40,40,0.55)' },
  voiceN: { fontFamily: Fonts.medium, fontSize: 16.5, color: Dome.onGold, fontVariant: ['tabular-nums'] },
  voiceT: { flex: 1, fontFamily: Fonts.regular, fontSize: 15.5, color: Dome.onGold },
  voiceB: { height: 44, borderRadius: 22, backgroundColor: 'rgba(20,8,8,0.88)', flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 14 },
  voiceBT: { fontFamily: Fonts.semiBold, fontSize: 15.5, color: '#FFFFFF' },
  frame: { ...StyleSheet.absoluteFillObject, borderWidth: 4, borderColor: RED },

  tools: { position: 'absolute', right: 16, width: 52, paddingVertical: 6, alignItems: 'center', gap: 4 },
  tool: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  toolSep: { width: 26, height: 1, backgroundColor: 'rgba(255,255,255,0.16)', marginVertical: 2 },
  dot: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: '#FFFFFF' },
  colors: { position: 'absolute', right: 80, bottom: 282, height: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6 },
  colorB: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },

  mid: { position: 'absolute', left: 16, right: 16, bottom: 160, height: 46, flexDirection: 'row', alignItems: 'center', gap: 8 },
  time: { flex: 1, fontFamily: Fonts.regular, fontSize: 14.5, color: '#E9EAEE', fontVariant: ['tabular-nums'] },
  midT: { fontFamily: Fonts.regular, fontSize: 15.5, color: '#FFFFFF' },
  speeds: { flex: 1, height: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 5 },
  speed: { flex: 1, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  speedOn: { backgroundColor: '#FFFFFF' },
  speedT: { fontFamily: Fonts.regular, fontSize: 15, color: '#FFFFFF' },

  line: { position: 'absolute', left: 16, right: 16, bottom: 108 },
  scrub: { height: 38, justifyContent: 'center' },
  track: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.24)', overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: '#FFFFFF' },

  foot: { position: 'absolute', left: 16, right: 16, bottom: 37, height: 58, flexDirection: 'row', alignItems: 'center', gap: 8 },
  speak: { height: 48, minWidth: 104, borderRadius: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 17 },
  speakW: { width: 104, alignSelf: 'center' },
  speakT: { fontFamily: Fonts.semiBold, fontSize: 16, color: Dome.onGold },
  square: { width: 14, height: 14, borderRadius: 3.5, backgroundColor: Dome.onGold },

  delete: { height: 50, borderRadius: 25, backgroundColor: RED, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  deleteT: { fontFamily: Fonts.semiBold, fontSize: 16.5, color: '#FFFFFF' },
});
