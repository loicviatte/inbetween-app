// Plays a debrief: the coach's voice leads, and the video does again what the
// coach did while speaking (play, pause, slow motion, drawings).
import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { VideoView, useVideoPlayer } from 'expo-video';
import { useAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { useDomeTop } from '../dome';
import { clock, debriefAt, lengthOf, pictureRect } from '../../services/video/videoLogic';
import { TrashIcon } from '../lessons/focus/icons';
import { Shapes } from './Drawing';
import { CloseIcon, FootShade, PauseGlyph, PlayGlyph, RED, RoundButton, VideoGround } from './pieces';
import { DeletePopup, Scrubber, v } from './VideoStudio';

export default function DebriefPlayer({ video, onClose, ...rest }) {
  return (
    <Modal visible={!!video} animationType="fade" presentationStyle="fullScreen" onRequestClose={onClose} statusBarTranslucent>
      <SafeAreaProvider>{video ? <Player key={video.id} video={video} onClose={onClose} {...rest} /> : null}</SafeAreaProvider>
    </Modal>
  );
}

// extra: what a caller adds over the picture.
export function Player({ video, onClose, onDelete, header, extra }) {
  const top = useDomeTop();
  const { width, height } = useWindowDimensions();
  const voice = useAudioPlayer(video.voiceUri || null, { updateInterval: 100 });
  const picture = useVideoPlayer(video.uri || null, (p) => { p.muted = true; p.loop = false; });
  const [state, setState] = useState({ t: 0, on: false, shapes: [], ratio: null });
  const [asking, setAsking] = useState(false);
  const held = useRef(null);
  useEffect(() => { setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {}); }, []);

  useEffect(() => {
    let begun = false;
    const id = setInterval(() => {
      // It starts by itself once both are there.
      if (!begun && voice.isLoaded) { begun = true; voice.play(); }
      const t = held.current ?? voice.currentTime ?? 0;
      const running = held.current == null && voice.playing;
      const want = debriefAt(video.events || [], t, lengthOf(picture, 0));
      const off = Math.abs((picture.currentTime || 0) - want.pos);
      if (running && want.on) {
        if (picture.playbackRate !== want.rate) picture.playbackRate = want.rate;
        if (off > 0.3) picture.currentTime = want.pos; // left behind: catch up
        if (!picture.playing) picture.play();
      } else {
        if (picture.playing) picture.pause();
        if (off > 0.02) picture.currentTime = want.pos;
      }
      const size = picture.videoTrack?.size;
      setState((s) => (s.t === t && s.on === voice.playing && s.shapes === want.shapes ? s : { t, on: voice.playing, shapes: want.shapes, ratio: size?.height ? size.width / size.height : s.ratio }));
    }, 50);
    return () => clearInterval(id);
  }, [voice, picture, video]);

  const length = lengthOf(voice, video.durationSec);
  const toggle = () => {
    if (voice.playing) { voice.pause(); return; }
    if (state.t >= length - 0.1) voice.seekTo(0);
    voice.play();
  };
  const was = useRef(false);
  const rect = pictureRect(width, height, state.ratio || 9 / 16);
  return (
    <View style={{ flex: 1, backgroundColor: '#05070b' }}>
      <VideoGround />
      {video.uri ? <VideoView player={picture} style={StyleSheet.absoluteFill} contentFit={rect.h >= height ? 'cover' : 'contain'} nativeControls={false} allowsPictureInPicture={false} /> : null}
      <FootShade height={200} />
      <Shapes shapes={state.shapes} rect={rect} />
      <View style={[v.top, { top: top + 4, justifyContent: 'flex-start', gap: 10 }]}><RoundButton label="Close" onPress={onClose}><CloseIcon /></RoundButton>{header || null}</View>
      {extra || null}
      <View style={[v.mid, { bottom: 142, height: 24 }]}><Text style={v.time} allowFontScaling={false}>{clock(state.t)} / {clock(length)}</Text></View>
      <View style={v.line}>
        <Scrubber
          time={state.t}
          length={length}
          label="Position in the debrief"
          onStart={() => { was.current = voice.playing; voice.pause(); }}
          onMove={(t) => { held.current = t; }}
          onEnd={async () => { const t = held.current; try { await voice.seekTo(t); } catch { /* gone */ } held.current = null; if (was.current) voice.play(); }}
        />
      </View>
      <View style={[v.foot, { justifyContent: 'center' }]}>
        <RoundButton fill="#FFFFFF" size={56} label={state.on ? 'Pause' : 'Play'} onPress={toggle}>{state.on ? <PauseGlyph size={24} /> : <PlayGlyph size={24} color="#000000" />}</RoundButton>
        {onDelete ? <RoundButton size={46} label="Delete this debrief" onPress={() => { voice.pause(); setAsking(true); }} style={{ position: 'absolute', right: 0 }}><TrashIcon size={18} color={RED} /></RoundButton> : null}
      </View>
      {onDelete ? <DeletePopup visible={asking} onClose={() => setAsking(false)} onDelete={async () => { await onDelete(); setAsking(false); }} /> : null}
    </View>
  );
}
