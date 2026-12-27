// The video of a focus point, for the lesson pages (design page 14, row 5): the
// play button's data, the Video block of "Edit point", and what it opens — trim,
// another video, remove.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, View, Text, ScrollView, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { Dome } from '../../theme/dome';
import { Fonts } from '../../theme';
import { dayLabel } from '../../utils/dates';
import { byLesson, clock, filmAndDebrief, inOrder, pointMoment } from '../../services/video/videoLogic';
import { allVideos, lessonVideos, onVideosChanged, saveDebrief, saveDrawings, deleteVideo, savedMoments, saveMoment } from '../../services/video/lessonVideos';
import { FC } from '../lessons/focus/palette';
import { ChevronRight } from '../lessons/focus/icons';
import { FocusSheet, Gold, TextLink } from '../lessons/focus/sheets';
import { CameraIcon, VideoTile } from './pieces';
import PointPlayer, { TrimPlayer } from './PointPlayer';
import VideoStudio, { DeletePopup } from './VideoStudio';
import { Glass } from '../dome';
import { PeopleIcon } from '../lessons/focus/icons';

const AFTER_MODAL = 360; // iOS shows one full screen at a time

// Videos of a lesson and of its points.
// → { videos, of(point) → { video, moment, film, debrief } | null, reload }
export function usePointVideos(classId, points) {
  const [videos, setVideos] = useState([]);
  const [saved, setSaved] = useState([]);
  const ids = points.map((p) => p.key).join();
  const load = useCallback(async () => {
    if (!classId) return;
    try {
      const [v, m] = await Promise.all([lessonVideos(classId), savedMoments(points)]);
      // A point may show a video of another lesson: that lesson's come too, for
      // the comment that goes with a film.
      const all = m.some((x) => x.videoId && !v.some((y) => y.id === x.videoId)) ? await allVideos() : [];
      const lessons = all.filter((x) => m.some((y) => y.videoId === x.id)).map((x) => x.classId);
      setVideos([...v, ...all.filter((x) => x.classId !== classId && lessons.includes(x.classId))]);
      setSaved(m);
    } catch (e) { console.warn('[usePointVideos]', e?.message); }
  }, [classId, ids]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); return onVideosChanged(load); }, [load]);
  const of = useCallback((point) => {
    // Only this lesson's videos are matched by themselves.
    const own = saved.some((s) => point.rowIds.includes(s.pointId));
    const m = pointMoment(point, own ? videos : videos.filter((v) => v.classId === classId), saved);
    const video = m && videos.find((v) => v.id === m.videoId);
    return video ? { video, moment: { start: m.start, end: Math.min(m.end, video.durationSec) }, ...filmAndDebrief(video, videos) } : null;
  }, [videos, saved, classId]);
  return { videos: videos.filter((v) => v.classId === classId), of, reload: load };
}

// The camera count of a lesson, alone or with a group's attendance.
export function VideosButton({ count, onPress, attendance, onAttendance }) {
  if (!attendance) {
    return (
      <TouchableOpacity onPress={onPress} activeOpacity={0.75} accessibilityRole="button" accessibilityLabel={`${count} video${count === 1 ? '' : 's'}`}>
        <Glass radius={22} style={s.btn}><CameraIcon size={19} /><Text style={s.btnT}>{count}</Text></Glass>
      </TouchableOpacity>
    );
  }
  return (
    <Glass radius={22} style={[s.btn, { paddingHorizontal: 0, gap: 0 }]}>
      <TouchableOpacity style={s.half} onPress={onPress} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`${count} videos`}><CameraIcon size={18} /><Text style={s.btnT}>{count}</Text></TouchableOpacity>
      <View style={s.halfSep} />
      <TouchableOpacity style={s.half} onPress={onAttendance} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`Attendance, ${attendance}`}><PeopleIcon size={17} /><Text style={s.btnT}>{attendance}</Text></TouchableOpacity>
    </Glass>
  );
}

// Inside "Edit point". value: { video, moment } | null
export function VideoBlock({ value, onTrim, onChange, onRemove }) {
  if (!value) {
    return (
      <View style={{ marginBottom: 14 }}>
        <Text style={s.label}>Video</Text>
        <TouchableOpacity style={[s.block, s.add]} onPress={onChange} activeOpacity={0.75} accessibilityRole="button"><CameraIcon size={19} /><Text style={s.addT}>Choose a video</Text></TouchableOpacity>
      </View>
    );
  }
  const { video, moment } = value;
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={s.label}>Video</Text>
      <View style={s.block}>
        <View style={s.blockTop}>
          <View pointerEvents="none"><VideoTile video={{ ...video, durationSec: 0 }} at="" width={86} bare /></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.blockT}>{video.kind === 'debrief' ? 'Debrief' : 'The moment'}</Text>
            <Text style={s.blockS} numberOfLines={1}>{clock(moment.end - moment.start)} · filmed at {Math.floor(video.offsetSec / 60)} min</Text>
          </View>
        </View>
        <View style={s.actions}>
          {/* A debrief is a whole: the voice has a beginning and an end. */}
          {video.kind === 'video' ? <><Action label="Trim" onPress={onTrim} /><View style={s.actionSep} /></> : null}
          <Action label="Change" onPress={onChange} />
          <View style={s.actionSep} />
          <Action label="Remove" red onPress={onRemove} />
        </View>
      </View>
    </View>
  );
}
const Action = ({ label, red, onPress }) => <TouchableOpacity style={s.action} onPress={onPress} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`${label} the video`}><Text style={[s.actionT, red && { color: FC.redText }]}>{label}</Text></TouchableOpacity>;

// videos: this lesson's · currentId. onUse(video)
export function ChooseVideoSheet({ visible, videos, currentId, scope, classId, onUse, onClose, initialPick = null }) {
  const { width, height } = useWindowDimensions();
  const [pick, setPick] = useState(initialPick);
  const [others, setOthers] = useState(null); // lessons, once asked for
  useEffect(() => { if (visible) { setPick(initialPick); setOthers(null); } }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const tile = (width - 42 - 18) / 3;
  const grid = (list) => <View style={s.grid}>{list.map((v) => <VideoTile key={v.id} video={v} at={`${Math.floor(v.offsetSec / 60)} min`} width={tile} selected={pick === v.id} tag={v.id === currentId ? 'Current' : null} onPress={() => setPick(v.id)} />)}</View>;
  const all = [...videos, ...(others || []).flatMap((l) => l.videos)];
  const chosen = all.find((v) => v.id === pick);
  const more = () => allVideos(scope || null).then((x) => setOthers(byLesson(x.filter((v) => v.classId !== classId)))).catch(() => Alert.alert('Could not load', 'Check your connection and try again.'));
  return (
    <FocusSheet visible={visible} onClose={onClose} title="Choose a video">
      <ScrollView style={{ flexGrow: 0, flexShrink: 1, maxHeight: height * 0.56 }} showsVerticalScrollIndicator={false}>
        <Text style={[s.label, { marginTop: 10 }]}>This lesson</Text>
        {videos.length ? grid([...videos].sort(inOrder)) : <Text style={s.none}>No video in this lesson.</Text>}
        {others ? (others.length ? others.map((l) => (
          <View key={l.classId}><Text style={[s.label, { marginTop: 18 }]} numberOfLines={1}>{l.title} · {dayLabel(l.date)}</Text>{grid(l.videos)}</View>
        )) : <Text style={s.none}>No video in another lesson.</Text>) : (
          <TouchableOpacity style={s.more} onPress={more} activeOpacity={0.7} accessibilityRole="button"><Text style={s.moreT}>From another lesson</Text><ChevronRight size={17} /></TouchableOpacity>
        )}
      </ScrollView>
      <Gold label="Use this video" disabled={!chosen || chosen.id === currentId} onPress={() => onUse(chosen)} style={{ marginTop: 10 }} />
      <TextLink label="Cancel" onPress={onClose} />
    </FocusSheet>
  );
}

// Everything a lesson page opens for its points' videos.
// ref-like handle: { play(point, n), edit: { trim, change, remove } }
export function usePointVideoActions({ classId, scope, pv, coach }) {
  const [playing, setPlaying] = useState(null);
  const [studio, setStudio] = useState(null);
  const [trimming, setTrimming] = useState(null); // { point, video, moment }
  const [choosing, setChoosing] = useState(null); // point
  const [removing, setRemoving] = useState(null); // point
  const later = useRef([]);
  useEffect(() => () => later.current.forEach(clearTimeout), []);
  const soon = (fn) => later.current.push(setTimeout(fn, AFTER_MODAL));
  const save = async (point, moment) => {
    try { await saveMoment(point, moment); await pv.reload(); } catch (e) { console.warn('[pointVideo]', e?.message); Alert.alert('Could not save', 'Check your connection and try again.'); }
  };
  const current = choosing ? pv.of(choosing) : null;
  const node = (
    <>
      <PointPlayer open={playing} onClose={() => setPlaying(null)} onStudio={coach ? (video) => { setPlaying(null); soon(() => setStudio(video)); } : null} />
      {coach ? (
        <>
          <VideoStudio
            video={studio}
            onClose={() => { setStudio(null); pv.reload(); }}
            onDrawings={(d) => saveDrawings(studio.id, d).catch(() => {})}
            onDebrief={(d) => saveDebrief({ source: studio, ...d })}
            onDelete={async () => { try { await deleteVideo(studio); setStudio(null); } catch { Alert.alert('Could not delete', 'Check your connection and try again.'); } }}
          />
          <TrimPlayer open={trimming} onClose={() => setTrimming(null)} onDone={(r) => { const { point, video } = trimming; setTrimming(null); save(point, { videoId: video.id, ...r }); }} />
          <ChooseVideoSheet
            visible={!!choosing}
            videos={pv.videos}
            classId={classId}
            scope={scope}
            currentId={current?.video.id}
            onClose={() => setChoosing(null)}
            onUse={(video) => { const point = choosing; setChoosing(null); save(point, { videoId: video.id, start: 0, end: video.durationSec }); }}
          />
          <DeletePopup visible={!!removing} title="Remove from this point?" body="The video stays in the lesson." action="Remove" onClose={() => setRemoving(null)} onDelete={() => { const point = removing; setRemoving(null); save(point, null); }} />
        </>
      ) : null}
    </>
  );
  return useMemo(() => ({
    node,
    play: (point, n) => { const x = pv.of(point); if (x) setPlaying({ ...x, n, name: point.name }); },
    // From inside the edit sheet: it closes first.
    trim: (point) => { const x = pv.of(point); if (x) soon(() => setTrimming({ point, ...x })); },
    change: (point) => soon(() => setChoosing(point)),
    remove: (point) => soon(() => setRemoving(point)),
  }), [node]); // eslint-disable-line react-hooks/exhaustive-deps
}

const s = StyleSheet.create({
  btn: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 },
  btnT: { fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1 },
  half: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 13 },
  halfSep: { width: 1, height: 22, backgroundColor: 'rgba(255,255,255,0.2)' },
  label: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 18, color: Dome.fg2, marginBottom: 8 },
  block: { borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', backgroundColor: 'rgba(5,7,11,0.3)', overflow: 'hidden' },
  blockTop: { flexDirection: 'row', alignItems: 'center', gap: 13, padding: 9 },
  blockT: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 20, color: Dome.fg1 },
  blockS: { fontFamily: Fonts.regular, fontSize: 13.5, lineHeight: 18, color: Dome.fg2 },
  actions: { height: 48, flexDirection: 'row', borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.14)' },
  action: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  actionSep: { width: 1, backgroundColor: 'rgba(255,255,255,0.14)' },
  actionT: { fontFamily: Fonts.medium, fontSize: 15.5, color: Dome.fg1 },
  add: { height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  addT: { fontFamily: Fonts.regular, fontSize: 16, color: Dome.fg1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  more: { height: 62, marginTop: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  moreT: { fontFamily: Fonts.regular, fontSize: 16.5, color: Dome.fg1 },
  none: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg2, paddingVertical: 14 },
});
