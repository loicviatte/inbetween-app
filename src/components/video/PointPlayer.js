// A focus point's video (design page 14, rows 5 and 6): it opens on the moment;
// "Full video" shows the rest. The dancer has no drawing tools, voice or bin.
// Trim is the same picture with two handles.
import React, { useRef, useState } from 'react';
import { Modal, PanResponder, View, Text, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { VideoView } from 'expo-video';
import { Glass, useDomeTop } from '../dome';
import { Dome, DomeType } from '../../theme/dome';
import { Fonts } from '../../theme';
import { clock, pictureRect } from '../../services/video/videoLogic';
import { FC } from '../lessons/focus/palette';
import { PencilIcon } from '../lessons/focus/icons';
import { Gold } from '../lessons/focus/sheets';
import { Shapes } from './Drawing';
import { CloseIcon, FootShade, MicIcon, OutlinePill, PauseGlyph, PlayGlyph, RoundButton, VideoGround } from './pieces';
import { Scrubber, Speeds, Transport, speedLabel, v } from './VideoStudio';
import { Player as Debrief } from './DebriefPlayer';
import usePlayback from './usePlayback';

// The number and name of the point, beside the close button.
export function PointName({ n, name }) {
  return (
    <Glass radius={22} style={t.name}>
      {n != null ? <View style={t.n}><Text style={t.nT} allowFontScaling={false}>{n}</Text></View> : null}
      <Text style={t.nameT} numberOfLines={1}>{name}</Text>
    </Glass>
  );
}

// open: { video, moment: { start, end }, n, name, film?, debrief? } | null.
// onStudio(video): the coach's pencil and Speak open the full player.
export default function PointPlayer({ open, onClose, ...rest }) {
  return (
    <Modal visible={!!open} animationType="fade" presentationStyle="fullScreen" onRequestClose={onClose} statusBarTranslucent>
      <SafeAreaProvider>{open ? <PointWatch key={open.video.id} {...open} onClose={onClose} {...rest} /> : null}</SafeAreaProvider>
    </Modal>
  );
}

// Both choices in view, the one playing filled: a lone button read as something
// still to press.
function CommentChoice({ on, onChange }) {
  const part = (label, value, icon) => {
    const color = on === value ? '#000000' : '#FFFFFF';
    return (
      <TouchableOpacity style={[t.choice, on === value && t.choiceOn]} onPress={() => onChange(value)} activeOpacity={0.8} accessibilityRole="radio" accessibilityState={{ checked: on === value }} accessibilityLabel={label}>
        {icon ? <MicIcon size={15} color={color} /> : null}
        <Text style={[t.choiceT, { color }]}>{label}</Text>
      </TouchableOpacity>
    );
  };
  return <View style={t.choices} accessibilityRole="radiogroup">{part("Coach's comment", true, true)}{part('Video only', false)}</View>;
}

// The film alone, or with the coach's comment (voice and drawings) over it: it
// opens on what the coach chose for the point, and whoever watches can switch.
export function PointWatch({ video, moment, film, debrief, n, name, onClose, onStudio, muted }) {
  const [spoken, setSpoken] = useState(video.kind === 'debrief');
  const extra = film && debrief ? <CommentChoice on={spoken} onChange={setSpoken} /> : null;
  if (spoken) return <Debrief video={debrief || video} onClose={onClose} header={<PointName n={n} name={name} />} extra={extra} />;
  const shown = film || video;
  return <Watch video={shown} moment={shown.id === video.id ? moment : { start: 0, end: shown.durationSec }} n={n} name={name} onClose={onClose} onStudio={onStudio} muted={muted} extra={extra} />;
}

export function Watch({ video, moment, n, name, onClose, onStudio, muted, extra, autoPlay = true }) {
  const top = useDomeTop();
  const { width, height } = useWindowDimensions();
  const [full, setFull] = useState(false);
  const [speeds, setSpeeds] = useState(false);
  const pb = usePlayback(video.uri, { muted, range: full ? null : moment, durationSec: video.durationSec, autoPlay });
  const rect = pictureRect(width, height, pb.ratio || 9 / 16);
  const was = useRef(false);
  const span = moment.end - moment.start;
  const pc = (x) => `${Math.max(0, Math.min(100, (x / (pb.length || 1)) * 100))}%`;
  return (
    <View style={{ flex: 1, backgroundColor: '#05070b' }}>
      <VideoGround />
      {video.uri ? <VideoView player={pb.player} style={StyleSheet.absoluteFill} contentFit={rect.h >= height ? 'cover' : 'contain'} nativeControls={false} allowsPictureInPicture={false} /> : null}
      <FootShade />
      <Shapes shapes={video.drawings} rect={rect} />
      <View style={[v.top, { top: top + 4, gap: 10, justifyContent: 'flex-start' }]}>
        <RoundButton label="Close" onPress={onClose}><CloseIcon /></RoundButton>
        <PointName n={n} name={name} />
      </View>
      {extra || null}
      {onStudio ? <RoundButton size={52} label="Draw on this video" onPress={() => { pb.pause(); onStudio(video); }} style={{ position: 'absolute', right: 16, bottom: 226 }}><PencilIcon size={19} /></RoundButton> : null}
      <View style={v.mid}>
        {speeds ? <Speeds value={pb.rate} onPick={(r) => { pb.setRate(r); setSpeeds(false); }} /> : (
          <>
            <Text style={v.time} allowFontScaling={false}>{full ? `${clock(pb.time)} / ${clock(pb.length)}` : `${clock(pb.time - moment.start)} / ${clock(span)}`}</Text>
            <OutlinePill on={full} label={full ? 'Only the moment' : 'Full video'} onPress={() => { const next = !full; setFull(next); if (!next && (pb.time < moment.start || pb.time > moment.end)) pb.player.currentTime = moment.start; }}>
              <Text style={[v.midT, full && { color: '#000000' }]}>Full video</Text>
              <Text style={[v.midT, { fontSize: 13.5 }, full && { color: '#000000' }]} allowFontScaling={false}>{clock(pb.length)}</Text>
            </OutlinePill>
            <OutlinePill on={pb.rate !== 1} label={`Speed ${speedLabel(pb.rate)}`} style={{ width: 76, paddingHorizontal: 4 }} onPress={() => setSpeeds(true)}>
              <Text style={[v.midT, pb.rate !== 1 && { color: '#000000', fontFamily: Fonts.semiBold }]}>{speedLabel(pb.rate)}</Text>
            </OutlinePill>
          </>
        )}
      </View>
      <View style={v.line}>
        <Scrubber time={pb.time} length={pb.length} onStart={() => { was.current = pb.playing; pb.scrub.start(); }} onMove={pb.scrub.move} onEnd={() => { pb.scrub.end(); if (was.current) pb.play(); }}>
          {() => (
            <>
              <View style={[t.part, { backgroundColor: '#C9A33F', left: pc(moment.start), width: pc(span) }]} />
              <View style={[t.part, { backgroundColor: '#FFFFFF', left: full ? 0 : pc(moment.start), width: pc(full ? pb.time : pb.time - moment.start) }]} />
            </>
          )}
        </Scrubber>
      </View>
      <View style={[v.foot, !onStudio && { justifyContent: 'center' }]}>
        {onStudio ? <Gold label="Speak" icon={<MicIcon size={17} color={Dome.onGold} />} height={48} onPress={() => { pb.pause(); onStudio(video); }} style={v.speakW} textStyle={{ fontSize: 16 }} /> : null}
        <Transport playing={pb.playing} onToggle={pb.toggle} onStep={pb.step} />
      </View>
    </View>
  );
}

// ─── Trim ────────────────────────────────────────────────────────────────────
export function TrimPlayer({ open, onClose, onDone }) {
  return (
    <Modal visible={!!open} animationType="fade" presentationStyle="fullScreen" onRequestClose={onClose} statusBarTranslucent>
      <SafeAreaProvider>{open ? <Trim {...open} onClose={onClose} onDone={onDone} /> : null}</SafeAreaProvider>
    </Modal>
  );
}

const LEAST = 1; // seconds
export function Trim({ video, moment, onClose, onDone }) {
  const top = useDomeTop();
  const { width, height } = useWindowDimensions();
  const [range, setRange] = useState({ start: moment.start, end: moment.end });
  const pb = usePlayback(video.uri, { range, durationSec: video.durationSec });
  const length = pb.length || video.durationSec;
  const rect = pictureRect(width, height, pb.ratio || 9 / 16);
  const line = width - 32;
  const x = (sec) => (sec / length) * line;
  const live = useRef({});
  live.current = { range, length, line, pb };
  const handle = (side) => {
    const from = { v: 0 };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { live.current.pb.pause(); from.v = live.current.range[side]; },
      onPanResponderMove: (_e, g) => {
        const { range: r, length: L, line: w, pb: p } = live.current;
        const to = from.v + (g.dx / w) * L;
        const next = side === 'start' ? { ...r, start: Math.max(0, Math.min(r.end - LEAST, to)) } : { ...r, end: Math.min(L, Math.max(r.start + LEAST, to)) };
        setRange(next);
        p.player.currentTime = next[side];
      },
    });
  };
  const pans = useRef(null);
  if (!pans.current) pans.current = { start: handle('start'), end: handle('end') };
  return (
    <View style={{ flex: 1, backgroundColor: '#05070b' }}>
      <VideoGround />
      {video.uri ? <VideoView player={pb.player} style={StyleSheet.absoluteFill} contentFit={rect.h >= height ? 'cover' : 'contain'} nativeControls={false} allowsPictureInPicture={false} /> : null}
      <FootShade />
      <View style={[v.top, { top: top + 4, alignItems: 'center' }]}>
        <RoundButton label="Close without changing" onPress={onClose}><CloseIcon /></RoundButton>
        <Text style={t.trimT}>Trim the moment</Text>
        <Gold label="Done" full={false} height={44} onPress={() => { pb.pause(); onDone(range); }} style={{ minWidth: 74 }} textStyle={{ fontSize: 16 }} />
      </View>
      <View style={t.kept}><Text style={t.keptN} allowFontScaling={false}>{clock(range.end - range.start)}</Text><Text style={t.keptT}>kept</Text><View style={{ flex: 1 }} /><Text style={t.keptT}>of {clock(length)}</Text></View>
      <View style={t.trim}>
        <View style={v.track} />
        <View style={[t.keep, { left: x(range.start), width: x(range.end - range.start) }]} />
        {['start', 'end'].map((side) => (
          <View key={side} style={[t.grip, { left: x(range[side]) - 22 }]} {...pans.current[side].panHandlers} accessibilityRole="adjustable" accessibilityLabel={side === 'start' ? 'Start of the moment' : 'End of the moment'} accessibilityValue={{ text: clock(range[side]) }}><View style={t.gripIn} /></View>
        ))}
      </View>
      <TouchableOpacity style={t.play} onPress={pb.toggle} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={pb.playing ? 'Pause' : 'Play the moment'}>{pb.playing ? <PauseGlyph size={24} /> : <PlayGlyph size={24} color="#000000" />}</TouchableOpacity>
    </View>
  );
}

const t = StyleSheet.create({
  name: { flex: 1, height: 44, flexDirection: 'row', alignItems: 'center', gap: 9, paddingLeft: 10, paddingRight: 16 },
  n: { width: 26, height: 26, borderRadius: 13, backgroundColor: FC.green, alignItems: 'center', justifyContent: 'center' },
  nT: { fontFamily: Fonts.semiBold, fontSize: 14, color: FC.onDot },
  nameT: { flex: 1, fontFamily: Fonts.medium, fontSize: 15.5, color: '#FFFFFF' },
  choices: { position: 'absolute', left: 16, bottom: 230, height: 44, flexDirection: 'row', padding: 3, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)', backgroundColor: 'rgba(12,15,21,0.6)' },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 13, borderRadius: 19 },
  choiceOn: { backgroundColor: '#FFFFFF' },
  choiceT: { fontFamily: Fonts.medium, fontSize: 14.5 },
  part: { position: 'absolute', top: 0, bottom: 0 },
  trimT: { fontFamily: Fonts.medium, fontSize: 17, color: '#FFFFFF' },
  kept: { position: 'absolute', left: 16, right: 16, bottom: 193, flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  keptN: { fontFamily: DomeType.numeric, fontSize: 21, lineHeight: 32, color: '#FFFFFF' },
  keptT: { fontFamily: Fonts.regular, fontSize: 14.5, color: '#E9EAEE' },
  trim: { position: 'absolute', left: 16, right: 16, bottom: 122, height: 44, justifyContent: 'center' },
  keep: { position: 'absolute', height: 7, top: 18.5, backgroundColor: '#FFFFFF' },
  grip: { position: 'absolute', top: 0, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  gripIn: { width: 12, height: 34, borderRadius: 5, backgroundColor: Dome.gold },
  play: { position: 'absolute', alignSelf: 'center', bottom: 42, width: 56, height: 56, borderRadius: 28, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
});
