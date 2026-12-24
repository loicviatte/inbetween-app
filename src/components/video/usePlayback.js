// One way to drive a video, whoever watches it: play, scrub, step a picture,
// slow down, and keep to a moment. Reads the player a few times a second rather
// than on events, so the line moves evenly at every speed.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useVideoPlayer } from 'expo-video';
import { FRAME, lengthOf } from '../../services/video/videoLogic';

const TICK = 60;

// range: { start, end } keeps playback inside a moment (null: the whole video).
export default function usePlayback(uri, { muted = false, range = null, durationSec = 0, autoPlay = false } = {}) {
  const player = useVideoPlayer(uri || null, (p) => {
    p.loop = false;
    p.muted = muted;
    p.preservesPitch = true;
    if (range) p.currentTime = range.start;
    if (autoPlay) p.play();
  });
  const [state, setState] = useState({ time: range?.start || 0, playing: false, ratio: null, length: durationSec });
  const [rate, setRateState] = useState(1);
  const held = useRef(null); // the time under the finger while scrubbing
  const live = useRef({});
  live.current = { range, rate };

  useEffect(() => { player.muted = muted; }, [player, muted]);

  useEffect(() => {
    let placed = false;
    const id = setInterval(() => {
      const { range: r } = live.current;
      // What was asked for before the file was open can be lost: ask again once.
      if (!placed && player.duration > 0) {
        placed = true;
        if (r && player.currentTime < r.start - 0.05) player.currentTime = r.start;
        if (autoPlay && !player.playing) player.play();
      }
      let time = held.current ?? player.currentTime ?? 0;
      let playing = !!player.playing;
      const length = lengthOf(player, durationSec);
      const end = r ? Math.min(r.end, length || r.end) : length;
      if (playing && end && time >= end - 0.03) { player.pause(); playing = false; time = Math.min(time, end); }
      const size = player.videoTrack?.size;
      const ratio = size?.width > 0 && size?.height > 0 ? size.width / size.height : null;
      setState((s) => (Math.abs(s.time - time) < 0.004 && s.playing === playing && s.length === length && s.ratio === ratio ? s : { time, playing, length, ratio }));
    }, TICK);
    return () => clearInterval(id);
  }, [player, durationSec, autoPlay]);

  const seek = useCallback((t) => {
    const { range: r } = live.current;
    const lo = r ? r.start : 0;
    const whole = lengthOf(player, durationSec) || t;
    const hi = r ? Math.min(r.end, whole) : whole;
    const to = Math.max(lo, Math.min(hi, t));
    player.currentTime = to;
    setState((s) => ({ ...s, time: to }));
    return to;
  }, [player, durationSec]);

  const play = useCallback(() => {
    const { range: r, rate: v } = live.current;
    const length = lengthOf(player, durationSec);
    const end = r ? Math.min(r.end, length || r.end) : length;
    if ((end && player.currentTime >= end - 0.05) || (r && player.currentTime < r.start - 0.05)) player.currentTime = r ? r.start : 0; // from the start
    player.playbackRate = v;
    player.play();
  }, [player, durationSec]);
  const pause = useCallback(() => player.pause(), [player]);

  return {
    player,
    ...state,
    rate,
    play,
    pause,
    toggle: () => (player.playing ? pause() : play()),
    seek,
    // One picture back or forward, always on a still.
    step: (n) => { player.pause(); return seek(player.currentTime + n * FRAME); },
    setRate: (r) => { setRateState(r); player.playbackRate = r; },
    // The finger on the line: the picture follows, playback waits.
    scrub: { start: () => { held.current = player.currentTime; player.pause(); }, move: (t) => { held.current = seek(t); }, end: () => { held.current = null; } },
  };
}
