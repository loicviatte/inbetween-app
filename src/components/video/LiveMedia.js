// The media page of a running lesson (design page 14, row 2): the lesson so far
// as a line that ends at "Now", its videos, and one gold Film button. Lies over
// the lesson view, which keeps the recording.
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, View, Text, ScrollView, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { DomeBackground, DomeCard, Glass } from '../dome';
import { Dome, DomeType } from '../../theme/dome';
import { Fonts } from '../../theme';
import { clock } from '../../services/video/videoLogic';
import { deleteVideo, noRoom, onVideosChanged, recordingVideos, saveDebrief, saveDrawings, saveFilm } from '../../services/video/lessonVideos';
import LessonHeader from '../lessons/focus/LessonHeader';
import { InfoPopup, Gold } from '../lessons/focus/sheets';
import { CameraIcon, RED, VideoTile } from './pieces';
import FilmView from './FilmView';
import VideoStudio from './VideoStudio';
import DebriefPlayer from './DebriefPlayer';

export function useRecordingVideos(recordingId) {
  const [videos, setVideos] = useState([]);
  const load = useCallback(() => recordingVideos(recordingId).then(setVideos).catch(() => {}), [recordingId]);
  useEffect(() => { load(); return onVideosChanged(load); }, [load]);
  return videos;
}

// seconds: the lesson's timer · source: "InBetween clip" · micBusy: this
// iPhone's microphone records the lesson
export default function LiveMedia({ recordingId, startedAt, seconds, source, micBusy, videos, name, kind, avatar, onBack, onEnd, top }) {
  const [filming, setFilming] = useState(false);
  const [open, setOpen] = useState(null);
  const [picked, setPicked] = useState(null); // { id, isNew }
  const [info, setInfo] = useState(null);

  async function filmed({ uri, silentUri, durationSec, startedAt: from, hasSound }) {
    try {
      const id = await saveFilm({ recordingId, offsetSec: (from - startedAt) / 1000, startedAt: from, uri, silentUri, durationSec, hasSound });
      setPicked({ id, isNew: true });
    } catch (e) {
      console.warn('[LiveMedia] save:', e?.message);
      const why = await noRoom() ? 'There is no room left on this iPhone.' : `Something went wrong (${e?.message || 'unknown'}).`;
      Alert.alert('The video was not saved', `${why} The lesson goes on.`);
    }
    setFilming(false);
  }
  const film = () => (recordingId ? setFilming(true) : setInfo({ title: 'One moment', body: 'The lesson is still being saved. Try again in a few seconds.' }));
  const watch = (video) => {
    if (video.kind === 'debrief' && micBusy) setInfo({ title: 'The iPhone is recording', body: 'You can listen to this one once the lesson has ended.' });
    else setOpen(video);
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <DomeBackground />
      <LiveMediaView top={top} name={name} kind={kind} avatar={avatar} onBack={onBack} seconds={seconds} source={source} videos={videos} picked={picked} onPick={(id) => setPicked({ id })} onOpen={watch} onFilm={film} onEnd={onEnd} />
      <FilmView visible={filming} onClose={() => setFilming(false)} lessonTime={clock(seconds)} micBusy={micBusy} onFilmed={filmed} />
      <VideoStudio
        video={open?.kind === 'video' ? open : null}
        micBusy={micBusy}
        onClose={() => setOpen(null)}
        onDrawings={(d) => saveDrawings(open.id, d).catch(() => {})}
        onDebrief={async (d) => { const id = await saveDebrief({ source: open, ...d }); setPicked({ id }); }}
        onDelete={async () => { try { await deleteVideo(open); setOpen(null); } catch { Alert.alert('Could not delete', 'Check your connection and try again.'); } }}
      />
      <DebriefPlayer video={open?.kind === 'debrief' ? open : null} onClose={() => setOpen(null)} onDelete={async () => { try { await deleteVideo(open); setOpen(null); } catch { Alert.alert('Could not delete', 'Check your connection and try again.'); } }} />
      <InfoPopup visible={!!info} title={info?.title} body={info?.body} onClose={() => setInfo(null)} />
    </View>
  );
}

export function LiveMediaView({ top, name, kind, avatar, onBack, seconds, source, videos, picked, onPick, onOpen, onFilm, onEnd }) {
  const { width } = useWindowDimensions();
  const tile = (width - 32 - 20) / 3;
  const films = videos.filter((v) => v.kind === 'video');
  const debriefs = videos.filter((v) => v.kind === 'debrief');
  const grid = (list) => (
    <View style={m.grid}>
      {list.map((v) => <VideoTile key={v.id} video={v} at={clock(v.offsetSec)} width={tile} wide selected={picked?.id === v.id} tag={picked?.id === v.id && picked.isNew ? 'New' : null} onPress={() => onOpen(v)} />)}
    </View>
  );
  return (
    <View style={{ flex: 1, paddingTop: top }}>
      <LessonHeader title={name} meta={kind} onBack={onBack} backLabel="the lesson" right={avatar} />
      <ScrollView contentContainerStyle={{ paddingBottom: 130 }} showsVerticalScrollIndicator={false}>
        <Text style={m.timer} allowFontScaling={false} accessibilityRole="timer">{clock(seconds).padStart(5, '0')}</Text>
        <View style={m.source}><View style={m.dot} /><Text style={m.sourceT} numberOfLines={1}>{source}</Text></View>
        <DomeCard tone="cool" radius={26} style={{ marginHorizontal: Dome.side, marginTop: 24 }} contentStyle={m.so}>
          <View style={m.soHead}>
            <Text style={m.soT}>LESSON SO FAR</Text>
            <Text style={m.soN}>{films.length ? `${films.length} video${films.length === 1 ? '' : 's'}` : 'No video yet'}</Text>
          </View>
          <SoFar seconds={seconds} films={films} picked={picked?.id} onPick={onPick} width={width - 32 - 40} />
          <View style={m.soHead}><Text style={m.soL}>Start</Text><Text style={[m.soL, { color: '#FFFFFF' }]}>Now</Text></View>
        </DomeCard>
        {films.length ? <><Head title="Videos" n={films.length} />{grid(films)}</> : null}
        {debriefs.length ? <><Head title="Debrief" n={debriefs.length} />{grid(debriefs)}</> : null}
      </ScrollView>
      <View style={m.foot} pointerEvents="box-none">
        <Glass radius={38} style={m.bar}>
          <Gold label="Film" height={56} icon={<CameraIcon size={20} color={Dome.onGold} width={2.1} />} onPress={onFilm} style={{ flex: 1, alignSelf: 'center' }} textStyle={{ fontSize: 17 }} />
          <TouchableOpacity style={m.end} onPress={onEnd} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="End lesson"><Text style={m.endT}>End</Text></TouchableOpacity>
        </Glass>
      </View>
    </View>
  );
}

const Head = ({ title, n }) => <View style={m.head}><Text style={m.headT} accessibilityRole="header">{title}</Text><Text style={m.headN}>{n}</Text></View>;

function SoFar({ seconds, films, picked, onPick, width }) {
  const end = width - 9;
  // Side by side when two were filmed close together, never past "Now".
  const xs = films.map((v) => (Math.min(v.offsetSec, seconds) / Math.max(1, seconds)) * (end - 14));
  for (let i = 1; i < xs.length; i += 1) xs[i] = Math.max(xs[i], xs[i - 1] + 28);
  for (let i = xs.length - 1, max = end - 34; i >= 0; i -= 1, max -= 28) xs[i] = Math.min(xs[i], max);
  return (
    <View style={{ height: 40, marginTop: 3, marginBottom: -8, justifyContent: 'center' }}>
      <View style={[m.line, { left: 4, width: end - 4 }]} />
      {films.map((v, i) => (
        <TouchableOpacity key={v.id} onPress={() => onPick(v.id)} hitSlop={{ top: 6, bottom: 6 }} style={[m.pin, { left: Math.max(0, xs[i]) }, picked === v.id && m.pinOn]} accessibilityRole="button" accessibilityLabel={`Video at ${clock(v.offsetSec)}`} accessibilityState={{ selected: picked === v.id }}>
          <CameraIcon size={13} color={picked === v.id ? '#141005' : '#FFFFFF'} width={2.2} />
        </TouchableOpacity>
      ))}
      <View style={[m.nowHalo, { left: end - 10 }]}><View style={m.now} /></View>
    </View>
  );
}

const m = StyleSheet.create({
  timer: { alignSelf: 'center', marginTop: 26, fontFamily: DomeType.numeric, fontSize: 58, lineHeight: 78, letterSpacing: -2, color: Dome.fg1, fontVariant: ['tabular-nums'] },
  source: { flexDirection: 'row', alignSelf: 'center', alignItems: 'center', gap: 8, marginTop: 7, marginHorizontal: 30 },
  sourceT: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 14.5, lineHeight: 19, color: '#C4C6CC' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: RED },
  so: { paddingHorizontal: 17, paddingTop: 16, paddingBottom: 12 },
  soHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  soT: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 18, letterSpacing: 0.9, color: Dome.fg2 },
  soN: { fontFamily: Fonts.regular, fontSize: 14.5, lineHeight: 18, color: '#C4C6CC' },
  soL: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 18, color: Dome.fg2 },
  line: { position: 'absolute', height: 1.2, backgroundColor: 'rgba(255,255,255,0.75)' },
  pin: { position: 'absolute', width: 26, height: 26, borderRadius: 13, borderWidth: 1.2, borderColor: 'rgba(255,255,255,0.8)', backgroundColor: '#14171D', alignItems: 'center', justifyContent: 'center' },
  pinOn: { backgroundColor: Dome.gold, borderColor: Dome.gold },
  nowHalo: { position: 'absolute', width: 20, height: 20, borderRadius: 10, backgroundColor: 'rgba(255,107,94,0.32)', alignItems: 'center', justifyContent: 'center' },
  now: { width: 12, height: 12, borderRadius: 6, backgroundColor: RED },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: 9, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 9 },
  headT: { fontFamily: Fonts.medium, fontSize: 18, lineHeight: 23, color: Dome.fg1 },
  headN: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginHorizontal: Dome.side },
  foot: { position: 'absolute', left: 16, right: 16, bottom: 26 },
  bar: { height: 76, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10 },
  end: { height: 56, paddingHorizontal: 24, borderRadius: 28, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  endT: { fontFamily: Fonts.semiBold, fontSize: 17, color: '#000000' },
});
