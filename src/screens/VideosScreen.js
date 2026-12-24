// Every video of the lessons with someone, grouped by lesson (design page 14,
// row 4). It opens on the lesson one came from. Coach and dancer alike; what a
// dancer can see is the server's answer.
// params: { classId?, name?, scope?, coach? } — see lessonVideos.allVideos.
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Alert, Modal, Pressable, View, Text, ScrollView, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { CoupleTone, DomeScreen, Glass, GlassIconButton } from '../components/dome';
import { ChevronLeft } from '../components/dome/icons';
import { Dome, DomeText } from '../theme/dome';
import { Fonts } from '../theme';
import { dayLabel } from '../utils/dates';
import { Pulse } from '../components/GroupSwitchSkeleton';
import { byLesson } from '../services/video/videoLogic';
import { allVideos, deleteVideo, saveDebrief, saveDrawings } from '../services/video/lessonVideos';
import { CheckIcon, ChevronRight } from '../components/lessons/focus/icons';
import { FilterIcon, VideoTile } from '../components/video/pieces';
import VideoStudio from '../components/video/VideoStudio';
import DebriefPlayer from '../components/video/DebriefPlayer';
import PointPlayer from '../components/video/PointPlayer';

const FILTERS = [['all', 'All'], ['video', 'Videos'], ['debrief', 'Debrief']];

export default function VideosScreen({ route, navigation }) {
  const { classId, name, scope, coach, couple } = route.params || {};
  const [videos, setVideos] = useState(null);
  const [open, setOpen] = useState(null);
  const load = useCallback(() => allVideos(scope || null).then(setVideos).catch((e) => { console.warn('[Videos]', e?.message); setVideos((x) => x || []); }), [scope]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const remove = async () => { try { await deleteVideo(open); setOpen(null); load(); } catch { Alert.alert('Could not delete', 'Check your connection and try again.'); } };
  const film = open?.kind === 'video' ? open : null;
  return (
    <CoupleTone on={!!couple && !coach}>
      <VideosView
        name={name}
        videos={videos}
        here={classId}
        onBack={() => navigation.goBack()}
        onOpen={setOpen}
        onLesson={(id) => (id === classId ? navigation.goBack() : navigation.push(coach ? 'CoachClassDetail' : 'ClassDetail', coach ? { classId: id, tab: 'summary' } : { inputId: id }))}
      />
      {coach ? (
        <VideoStudio
          video={film}
          onClose={() => { setOpen(null); load(); }}
          onDrawings={(d) => saveDrawings(open.id, d).catch(() => {})}
          onDebrief={(d) => saveDebrief({ source: open, ...d })}
          onDelete={remove}
        />
      ) : <PointPlayer open={film ? { video: film, moment: { start: 0, end: film.durationSec }, name: film.lessonTitle } : null} onClose={() => setOpen(null)} />}
      <DebriefPlayer video={open?.kind === 'debrief' ? open : null} onClose={() => setOpen(null)} onDelete={coach ? remove : null} />
    </CoupleTone>
  );
}

// videos: null while loading. here: the lesson one came from.
export function VideosView({ name, videos, here, onBack, onOpen, onLesson, initialFilter = 'all', initialMenu = false }) {
  const { width } = useWindowDimensions();
  const [filter, setFilter] = useState(initialFilter);
  const [menu, setMenu] = useState(initialMenu);
  const lessons = useMemo(() => byLesson(videos || [], filter), [videos, filter]);
  const scroller = useRef(null);
  const placed = useRef(false);
  const tile = (width - 32 - 18) / 3;
  return (
    <DomeScreen>
      <View style={s.bar}>
        <GlassIconButton iconNode={<ChevronLeft size={18} />} onPress={onBack} label="Back" />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.title} accessibilityRole="header">Videos</Text>
          {name ? <Text style={s.sub} numberOfLines={1}>{name}</Text> : null}
        </View>
        {filter === 'all' ? <GlassIconButton iconNode={<FilterIcon />} onPress={() => setMenu(true)} label="Filter the videos" /> : (
          <TouchableOpacity style={s.on} onPress={() => setMenu(true)} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={`Filter: ${FILTERS.find(([k]) => k === filter)[1]}`}>
            <FilterIcon color="#000000" /><Text style={s.onT}>{FILTERS.find(([k]) => k === filter)[1]}</Text>
          </TouchableOpacity>
        )}
      </View>
      {!videos ? <Pulse><View style={s.bones}>{[0, 1, 2].map((i) => <View key={i} style={[s.bone, { width: tile, height: tile * 0.98 }]} />)}</View></Pulse> : (
        <ScrollView ref={scroller} contentContainerStyle={{ paddingBottom: 60 }} showsVerticalScrollIndicator={false}>
          {lessons.map((l) => (
            <View
              key={l.classId}
              onLayout={(e) => {
                if (l.classId !== here || placed.current) return;
                placed.current = true;
                scroller.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y), animated: false });
              }}
            >
              <TouchableOpacity style={s.lesson} onPress={() => onLesson(l.classId)} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`${l.title}, ${dayLabel(l.date)}`}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.lessonT} numberOfLines={1}>{l.title}</Text>
                  <Text style={s.sub}>{dayLabel(l.date)}</Text>
                </View>
                {l.classId === here ? <View style={s.this}><Text style={s.thisT}>This lesson</Text></View> : null}
                <ChevronRight size={17} />
              </TouchableOpacity>
              <View style={s.grid}>{l.videos.map((x) => <VideoTile key={x.id} video={x} at={`${Math.floor(x.offsetSec / 60)} min`} width={tile} onPress={() => onOpen(x)} />)}</View>
            </View>
          ))}
          {!lessons.length ? <Text style={s.empty}>{filter === 'debrief' ? 'No debrief yet.' : 'No videos yet.'}</Text> : null}
        </ScrollView>
      )}
      <Modal visible={menu} transparent animationType="fade" onRequestClose={() => setMenu(false)} statusBarTranslucent>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(3,5,9,0.45)' }} onPress={() => setMenu(false)} accessibilityLabel="Close">
          <View style={s.menu}>
            {FILTERS.map(([k, label]) => (
              <TouchableOpacity key={k} style={s.menuRow} onPress={() => { setFilter(k); setMenu(false); }} accessibilityRole="radio" accessibilityState={{ checked: k === filter }}>
                <Text style={s.menuT}>{label}</Text>{k === filter ? <CheckIcon size={17} color="#FFFFFF" width={2.4} /> : null}
              </TouchableOpacity>
            ))}
          </View>
        </Pressable>
      </Modal>
    </DomeScreen>
  );
}

const s = StyleSheet.create({
  bar: { height: 44, marginHorizontal: Dome.side, marginBottom: 6, flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontFamily: Fonts.medium, fontSize: 18.5, lineHeight: 23, color: Dome.fg1 },
  sub: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 18, color: Dome.fg2 },
  on: { height: 44, borderRadius: 22, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
  onT: { fontFamily: Fonts.semiBold, fontSize: 15.5, color: '#000000' },
  lesson: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingLeft: 20, paddingRight: 20, paddingTop: 15, paddingBottom: 10 },
  lessonT: { fontFamily: Fonts.medium, fontSize: 18, lineHeight: 23, color: Dome.fg1 },
  this: { height: 26, borderRadius: 13, backgroundColor: Dome.gold, paddingHorizontal: 11, justifyContent: 'center' },
  thisT: { fontFamily: Fonts.medium, fontSize: 13.5, color: Dome.onGold },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginHorizontal: Dome.side, marginBottom: 7 },
  empty: { ...DomeText.bodySecondary, textAlign: 'center', paddingVertical: 40, paddingHorizontal: Dome.textSide },
  bones: { flexDirection: 'row', gap: 9, marginHorizontal: Dome.side, marginTop: 66 },
  bone: { borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.08)' },
  menu: { position: 'absolute', top: 112, right: 16, width: 192, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', backgroundColor: '#1D212C', paddingVertical: 7 },
  menuRow: { height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 17 },
  menuT: { fontFamily: Fonts.regular, fontSize: 16.5, color: Dome.fg1 },
});
