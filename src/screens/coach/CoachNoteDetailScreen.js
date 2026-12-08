import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ScrollView,
  Modal,
  FlatList,
  Keyboard,
  Animated,
  AppState,
  useWindowDimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Rect } from 'react-native-svg';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from '@react-navigation/native';
import { Fonts } from '../../theme';
import { Dome, DomeText } from '../../theme/dome';
import { DomeScreen, DomeCard, Glass, GlassIconButton, BackPill, Initials } from '../../components/dome';
import { LinkIcon } from '../../components/dome/icons';
import {
  getCoachNoteById,
  saveCoachNote,
  deleteCoachNote,
  getMyStudents,
} from '../../storage/coachStorage';
import { supabase } from '../../services/supabase/client';

import { useVideoPlayer, VideoView } from 'expo-video';

let ImagePicker = null;
try { ImagePicker = require('expo-image-picker'); } catch (_) {}

// ─── Coach ▸ a note (Dome: DC-NoteDetail) ────────────────────────────────────
// When it was written, who and which lesson it's tied to, its videos, then the
// words beside a fading rule. Add video and Link student sit at the foot.
// Everything saves as it's typed.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CHIP = 'rgba(255,255,255,0.10)';

function formatNoteTimestamp(ts) {
  if (!ts) return null;
  const d = new Date(ts);
  const now = new Date();
  const hh = d.getHours().toString().padStart(2, '0');
  const mm = d.getMinutes().toString().padStart(2, '0');
  const time = `${hh}:${mm}`;
  if (d.toDateString() === now.toDateString()) return `Today at ${time}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return `Yesterday at ${time}`;
  if (d.getFullYear() === now.getFullYear()) return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} at ${time}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

const clipLength = (s) => (s == null ? null : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`);

// ─── Icons drawn in the design ───────────────────────────────────────────────
function TrashIcon() {
  return (
    <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={Dome.fg1} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4l.8-12" />
    </Svg>
  );
}
function LessonIcon() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={Dome.fg1} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Rect x="3.5" y="5" width="17" height="15.5" rx="3.5" />
      <Path d="M3.5 10.5h17M8 3v4M16 3v4" />
    </Svg>
  );
}
function PlayIcon() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24">
      <Path d="M7 4.6v14.8a1.2 1.2 0 0 0 1.82 1.03l12.2-7.4a1.2 1.2 0 0 0 0-2.06L8.82 3.57A1.2 1.2 0 0 0 7 4.6z" fill="#FFFFFF" />
    </Svg>
  );
}
function PlusIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={Dome.fg1} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

// ─── Video player modal ───────────────────────────────────────────────────────

function VideoPlayerModal({ uri, onClose }) {
  const player = useVideoPlayer(uri || null, (p) => {
    if (uri) p.play();
  });

  return (
    <Modal visible={!!uri} animationType="fade" transparent onRequestClose={onClose}>
      <View style={vm.overlay}>
        <GlassIconButton icon="close" iconSize={20} label="Close video" onPress={onClose} style={vm.closeBtn} />
        {uri ? (
          <VideoView
            player={player}
            style={vm.video}
            contentFit="contain"
            nativeControls
            allowsFullscreen
          />
        ) : null}
      </View>
    </Modal>
  );
}

// ─── Student picker modal ────────────────────────────────────────────────────

function StudentPickerModal({ visible, onClose, onSelect, currentId }) {
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState('');
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (!visible) return;
    getMyStudents().then((s) => setStudents(s || [])).catch(() => setStudents([]));
  }, [visible]);

  const q = search.trim().toLowerCase();
  const filtered = q
    ? students.filter((s) => (s.name || '').toLowerCase().includes(q))
    : students;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={picker.overlay}>
        <View style={[picker.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={picker.handle} />
          <View style={picker.header}>
            <Text style={picker.title}>Link to student</Text>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} style={picker.close} accessibilityRole="button" accessibilityLabel="Close">
              <Ionicons name="close" size={20} color={Dome.fg2} />
            </TouchableOpacity>
          </View>

          <Glass radius={24} shadow={false} style={picker.searchWrap}>
            <Ionicons name="search" size={16} color={Dome.fg2} />
            <TextInput
              style={picker.searchInput}
              value={search}
              onChangeText={setSearch}
              placeholder="Search students…"
              placeholderTextColor={Dome.muted}
              autoCorrect={false}
              keyboardAppearance="dark"
            />
          </Glass>

          {currentId && (
            <TouchableOpacity style={picker.unlinkBtn} onPress={() => onSelect(null)} activeOpacity={0.7} accessibilityRole="button">
              <Text style={picker.unlinkText}>Remove link</Text>
            </TouchableOpacity>
          )}

          <FlatList
            data={filtered}
            keyExtractor={(i) => i.id}
            contentContainerStyle={{ paddingHorizontal: Dome.textSide, paddingBottom: 24 }}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => {
              const isSelected = item.id === currentId;
              return (
                <TouchableOpacity
                  style={picker.item}
                  onPress={() => onSelect({ id: item.id, name: item.name, photoUrl: item.photoUrl })}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                >
                  {item.photoUrl ? (
                    <Image source={{ uri: item.photoUrl }} style={picker.itemAvatar} />
                  ) : (
                    <Initials name={item.name || 'Student'} size={40} />
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={picker.itemName}>{item.name || 'Student'}</Text>
                    {item.danceStyle ? (
                      <Text style={picker.itemSub}>{item.danceStyle}</Text>
                    ) : null}
                  </View>
                  {isSelected && <Ionicons name="checkmark" size={18} color={Dome.gold} />}
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={
              <Text style={picker.empty}>No students found.</Text>
            }
          />
        </View>
      </View>
    </Modal>
  );
}

// ─── Main screen ──────────────────────────────────────────────────────────────

const BOTTOM_BAR_H = 70; // the foot's buttons and their gap

export default function CoachNoteDetailScreen({ route, navigation }) {
  const { noteId, linkedClassInputId } = route.params || {};
  const isNew = !noteId;

  const idRef = useRef(noteId || null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [video_clips, setVideoClips] = useState([]);
  const [linkedStudent, setLinkedStudent] = useState(null); // { id, name, photoUrl }
  const [linkedClass, setLinkedClass] = useState(
    linkedClassInputId ? { id: linkedClassInputId } : null,
  );
  const [noteDate, setNoteDate] = useState(null);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [playingVideoUri, setPlayingVideoUri] = useState(null);
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  const autoSaveTimer = useRef(null);
  const hasChanges = useRef(!!linkedClassInputId);
  const stateRef = useRef({ title, content, video_clips, linkedStudent, linkedClass });

  const fabBottom = useRef(new Animated.Value(BOTTOM_BAR_H + 16)).current;

  useEffect(() => {
    const onShow = (e) => {
      const target = e.endCoordinates.height + BOTTOM_BAR_H + 16;
      fabBottom.setValue(target);
      setKeyboardVisible(true);
    };
    const onHide = () => setKeyboardVisible(false);
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s1 = Keyboard.addListener(showEvt, onShow);
    const s2 = Keyboard.addListener(hideEvt, onHide);
    return () => { s1.remove(); s2.remove(); };
  }, []);

  useEffect(() => {
    stateRef.current = { title, content, video_clips, linkedStudent, linkedClass };
  }, [title, content, video_clips, linkedStudent, linkedClass]);

  useEffect(() => {
    if (!isNew) {
      getCoachNoteById(noteId).then((note) => {
        if (note) {
          setTitle(note.title || '');
          setContent(note.content || '');
          setVideoClips(note.video_clips || []);
          setLinkedStudent(note.linkedStudent || null);
          setLinkedClass(note.linkedClass || null);
          setNoteDate(note.updated_at || note.created_at || null);
        }
      });
    }
  }, [noteId, isNew]);

  // Hydrate the linked-class title when arriving from class detail with an
  // id but no title — keeps the badge readable instead of "Linked to class".
  useEffect(() => {
    if (!linkedClass?.id || linkedClass?.title) return;
    let active = true;
    supabase
      .from('class_inputs')
      .select('id, title, ai_primary_focus, lesson_type, created_at')
      .eq('id', linkedClass.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!active || !data) return;
        setLinkedClass({
          id: data.id,
          title: data.title || data.ai_primary_focus || 'Lesson',
          lessonType: data.lesson_type || null,
          createdAt: data.created_at,
        });
      });
    return () => {
      active = false;
    };
  }, [linkedClass?.id, linkedClass?.title]);

  // Saves run one after another: an autosave still inserting when the next save
  // starts would otherwise insert the note a second time (idRef not set yet).
  const inFlightSaveRef = useRef(null);
  async function persist(data) {
    if (inFlightSaveRef.current) {
      try { await inFlightSaveRef.current; } catch {}
    }
    const p = (async () => {
      const savedId = await saveCoachNote({
        ...(idRef.current ? { id: idRef.current } : {}),
        title: data.title,
        content: data.content,
        video_clips: data.video_clips,
        linked_student_id: data.linkedStudent?.id || null,
        linked_class_input_id: data.linkedClass?.id || null,
      });
      if (!idRef.current && savedId) idRef.current = savedId;
    })();
    inFlightSaveRef.current = p;
    try {
      await p;
    } finally {
      if (inFlightSaveRef.current === p) inFlightSaveRef.current = null;
    }
  }

  function scheduleAutoSave() {
    hasChanges.current = true;
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = setTimeout(() => { persist(stateRef.current); }, 800);
  }

  function handleTitleChange(text) { setTitle(text); scheduleAutoSave(); }
  function handleContentChange(text) { setContent(text); scheduleAutoSave(); }

  useFocusEffect(
    useCallback(() => {
      return () => {
        if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
        if (hasChanges.current) persist(stateRef.current);
      };
    }, [])
  );

  // Leaving the app (or it being killed from the background) inside the 800 ms
  // autosave wait would lose the last words: save as it goes to the background.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active' || !hasChanges.current) return;
      if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
      persist(stateRef.current);
    });
    return () => sub.remove();
  }, []);

  async function pickVideo() {
    if (!ImagePicker) {
      Alert.alert('Not available', 'Video picking is not available in this environment.');
      return;
    }
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission needed', 'Please allow access to your photo library.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Videos,
      allowsEditing: false,
      quality: 1,
    });
    if (!result.canceled && result.assets?.length > 0) {
      const asset = result.assets[0];
      const clip = {
        uri: asset.uri,
        filename: asset.fileName || asset.uri.split('/').pop(),
        duration: asset.duration ? Math.round(asset.duration) : null,
      };
      const updated = [...stateRef.current.video_clips, clip];
      setVideoClips(updated);
      scheduleAutoSave();
    }
  }

  function removeClip(index) {
    Alert.alert('Remove clip', 'Remove this video from the note?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove', style: 'destructive',
        onPress: () => {
          const updated = stateRef.current.video_clips.filter((_, i) => i !== index);
          setVideoClips(updated);
          scheduleAutoSave();
        },
      },
    ]);
  }

  function handleDelete() {
    Alert.alert('Delete note', 'Are you sure you want to delete this note?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
          hasChanges.current = false;
          if (idRef.current) await deleteCoachNote(idRef.current);
          navigation.goBack();
        },
      },
    ]);
  }

  function handleLinkSelect(student) {
    setLinkedStudent(student);
    hasChanges.current = true;
    setPickerVisible(false);
    scheduleAutoSave();
  }

  function handleSaveAndClose() {
    Keyboard.dismiss();
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    if (hasChanges.current) {
      persist(stateRef.current);
      hasChanges.current = false;
    }
  }


  const insets = useSafeAreaInsets();
  const { width: winW } = useWindowDimensions();
  const footBottom = Math.max(insets.bottom - 8, 14);
  // One clip fills the row; more scroll sideways, two to a screen.
  const tileW = video_clips.length > 1 ? (winW - Dome.side * 2 - 10) / 2 : winW - Dome.side * 2;

  return (
    <DomeScreen>
      {/* Header */}
      <View style={styles.header}>
        <BackPill label="Notes" onPress={() => navigation.goBack()} />
        <GlassIconButton iconNode={<TrashIcon />} label="Delete note" onPress={handleDelete} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={0}
      >
        {/* Inner frame: the KAV pads its bottom, and the foot is positioned in
            this view so it rides above the keyboard. */}
        <View style={{ flex: 1 }}>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: footBottom + 56 + 38 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {noteDate ? (
            <Text style={styles.dateStamp}>{formatNoteTimestamp(noteDate)}</Text>
          ) : null}

          {/* Who and which lesson it's tied to */}
          {(linkedStudent || linkedClass) ? (
            <View style={styles.chips}>
              {linkedStudent ? (
                <TouchableOpacity
                  onPress={() => setPickerVisible(true)}
                  activeOpacity={0.75}
                  style={styles.chipTouch}
                  accessibilityRole="button"
                  accessibilityLabel={`Linked to ${linkedStudent.name}. Change`}
                >
                  <Glass radius={22} style={styles.chip}>
                    {linkedStudent.photoUrl ? (
                      <Image source={{ uri: linkedStudent.photoUrl }} style={styles.chipAv} />
                    ) : (
                      <Initials name={linkedStudent.name} size={32} fontSize={11} rim={0.14} />
                    )}
                    <Text style={styles.chipTxt} numberOfLines={1}>{linkedStudent.name}</Text>
                  </Glass>
                </TouchableOpacity>
              ) : null}
              {linkedClass ? (
                <TouchableOpacity
                  onPress={() => {
                    if (linkedClass.id) {
                      navigation.navigate('CoachClassDetail', { classId: linkedClass.id });
                    }
                  }}
                  activeOpacity={0.75}
                  style={styles.chipTouch}
                  accessibilityRole="button"
                  accessibilityLabel={`Linked to ${linkedClass.title || 'a lesson'}. Open it`}
                >
                  <Glass radius={22} style={[styles.chip, { paddingRight: 8 }]}>
                    <View style={styles.chipIcon}><LessonIcon /></View>
                    <Text style={styles.chipTxt} numberOfLines={1}>{linkedClass.title || 'Lesson'}</Text>
                    <TouchableOpacity
                      onPress={() => {
                        setLinkedClass(null);
                        hasChanges.current = true;
                        scheduleAutoSave();
                      }}
                      hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
                      accessibilityRole="button"
                      accessibilityLabel="Unlink the lesson"
                    >
                      <Ionicons name="close-circle" size={16} color={Dome.fg2} />
                    </TouchableOpacity>
                  </Glass>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}

          {/* Video clips: tap to play, long-press to remove */}
          {video_clips.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              scrollEnabled={video_clips.length > 2}
              contentContainerStyle={styles.clips}
            >
              {video_clips.map((clip, i) => (
                <DomeCard
                  key={i}
                  tone="cool"
                  radius={22}
                  style={{ width: tileW, height: 132 }}
                  contentStyle={styles.clipIn}
                >
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={`Play ${clip.filename?.split('/').pop() || 'video'}`}
                    style={StyleSheet.absoluteFill}
                    onPress={() => setPlayingVideoUri(clip.uri)}
                    onLongPress={() => removeClip(i)}
                    activeOpacity={0.85}
                  />
                  <View style={styles.play} pointerEvents="none"><PlayIcon /></View>
                  {clip.duration != null ? (
                    <Text style={styles.clipLen} pointerEvents="none">{clipLength(clip.duration)}</Text>
                  ) : null}
                  {keyboardVisible && (
                    <TouchableOpacity
                      onPress={() => removeClip(i)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      style={styles.clipRemove}
                      accessibilityRole="button"
                      accessibilityLabel="Remove this video"
                    >
                      <Ionicons name="close-circle" size={20} color={Dome.fg1} />
                    </TouchableOpacity>
                  )}
                </DomeCard>
              ))}
            </ScrollView>
          )}

          {/* The words, beside a fading rule */}
          <View style={styles.body}>
            <LinearGradient colors={['rgba(255,255,255,0.75)', 'rgba(255,255,255,0.06)']} style={styles.rule} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <TextInput
                style={styles.titleInput}
                value={title}
                onChangeText={handleTitleChange}
                placeholder="Title"
                placeholderTextColor={Dome.muted}
                returnKeyType="next"
                blurOnSubmit={false}
                maxLength={100}
                keyboardAppearance="dark"
                selectionColor={Dome.gold}
              />
              <TextInput
                style={styles.contentInput}
                value={content}
                onChangeText={handleContentChange}
                placeholder="Start writing…"
                placeholderTextColor={Dome.muted}
                multiline
                scrollEnabled={false}
                textAlignVertical="top"
                autoFocus={isNew}
                keyboardAppearance="dark"
                selectionColor={Dome.gold}
              />
            </View>
          </View>
        </ScrollView>

        {/* Foot: add a video, link a student */}
        <LinearGradient
          colors={['rgba(5,7,11,0)', 'rgba(5,7,11,0.9)', Dome.bg]}
          locations={[0, 0.66, 1]}
          style={[styles.fade, { height: footBottom + 104 }]}
          pointerEvents="none"
        />
        <View style={[styles.foot, { bottom: keyboardVisible ? 12 : footBottom }]}>
          <TouchableOpacity style={styles.footBtn} onPress={pickVideo} activeOpacity={0.8} accessibilityRole="button">
            <Glass radius={28} style={styles.footBtnIn}>
              <PlusIcon />
              <Text style={styles.footBtnTxt}>Add video</Text>
            </Glass>
          </TouchableOpacity>
          <TouchableOpacity style={styles.footBtn} onPress={() => setPickerVisible(true)} activeOpacity={0.8} accessibilityRole="button">
            <Glass radius={28} style={styles.footBtnIn}>
              <LinkIcon size={18} color={linkedStudent ? Dome.gold : Dome.fg1} />
              <Text style={[styles.footBtnTxt, linkedStudent && { color: Dome.gold }]}>
                {linkedStudent ? 'Student linked' : 'Link student'}
              </Text>
            </Glass>
          </TouchableOpacity>
        </View>
        </View>
      </KeyboardAvoidingView>

      {keyboardVisible && (
        <Animated.View style={[styles.fab, { bottom: fabBottom }]}>
          <TouchableOpacity
            style={styles.fabTouchable}
            onPress={handleSaveAndClose}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Done"
          >
            <LinearGradient colors={[Dome.goldTop, Dome.gold]} style={styles.fabFill}>
              <Ionicons name="checkmark-sharp" size={22} color={Dome.onGold} />
            </LinearGradient>
          </TouchableOpacity>
        </Animated.View>
      )}

      <StudentPickerModal
        visible={pickerVisible}
        onClose={() => setPickerVisible(false)}
        onSelect={handleLinkSelect}
        currentId={linkedStudent?.id || null}
      />

      <VideoPlayerModal
        uri={playingVideoUri}
        onClose={() => setPlayingVideoUri(null)}
      />
    </DomeScreen>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Dome.side,
    height: 44,
  },

  scrollContent: { paddingBottom: 120 },

  dateStamp: { ...DomeText.meta, paddingHorizontal: Dome.textSide, paddingTop: 26 },

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: Dome.side, paddingTop: 12 },
  chipTouch: { maxWidth: '100%', minWidth: 0 },
  chip: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 9, paddingLeft: 6, paddingRight: 16, minWidth: 0 },
  chipAv: { width: 32, height: 32, borderRadius: 16, backgroundColor: Dome.avatar },
  chipIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: CHIP, alignItems: 'center', justifyContent: 'center' },
  chipTxt: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1 },

  clips: { gap: 10, paddingHorizontal: Dome.side, paddingTop: 16 },
  clipIn: { flex: 1, height: 132, alignItems: 'center', justifyContent: 'center' },
  play: { width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  clipLen: { position: 'absolute', right: 12, bottom: 10, fontFamily: Fonts.regular, fontSize: 13, color: Dome.fg1, fontVariant: ['tabular-nums'] },
  clipRemove: { position: 'absolute', top: 10, right: 10 },

  body: { flexDirection: 'row', gap: 16, marginTop: 26, marginHorizontal: Dome.side, paddingVertical: 4, paddingHorizontal: 6 },
  rule: { width: 2, borderRadius: 1 },
  titleInput: {
    fontFamily: Fonts.medium, fontSize: 17, lineHeight: 25, color: Dome.fg1,
    padding: 0, paddingTop: 0, paddingBottom: 0,
  },
  contentInput: {
    fontFamily: Fonts.regular, fontSize: 17, lineHeight: 25, color: Dome.fg1,
    padding: 0, paddingTop: 0, marginTop: 14, minHeight: 200,
  },

  fade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  foot: { position: 'absolute', left: Dome.side, right: Dome.side, flexDirection: 'row', gap: 10 },
  footBtn: {
    flex: 1, height: 56, borderRadius: 28,
    shadowColor: '#000', shadowOpacity: 0.55, shadowRadius: 17, shadowOffset: { width: 0, height: 14 },
  },
  footBtnIn: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, paddingHorizontal: 12 },
  footBtnTxt: { fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1 },

  fab: {
    position: 'absolute',
    right: 20,
    width: 52, height: 52,
    borderRadius: 26,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 10,
    elevation: 6,
  },
  fabTouchable: { flex: 1, borderRadius: 26 },
  fabFill: { flex: 1, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
});

const vm = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: '#000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtn: { position: 'absolute', top: 58, right: Dome.side, zIndex: 10 },
  video: { width: '100%', height: 300 },
});

const picker = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: Dome.glassBottom,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: Dome.border,
    maxHeight: '80%',
  },
  handle: { width: 36, height: 4, backgroundColor: 'rgba(255,255,255,0.22)', borderRadius: 2, alignSelf: 'center', marginTop: 10, marginBottom: 6 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingLeft: Dome.textSide, paddingRight: 12 },
  title: { ...DomeText.h2 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  searchWrap: {
    flexDirection: 'row', alignItems: 'center', gap: 9, height: 48,
    marginHorizontal: Dome.side, marginTop: 6, paddingHorizontal: 16,
  },
  searchInput: { flex: 1, height: 48, fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1, paddingVertical: 0 },
  unlinkBtn: {
    marginHorizontal: Dome.side, marginTop: 10, height: 44, borderRadius: 22,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: 'rgba(208,106,90,0.5)', backgroundColor: 'rgba(208,106,90,0.10)',
  },
  unlinkText: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.danger },
  item: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: Dome.rowLine,
  },
  itemAvatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: Dome.avatar },
  itemName: { fontFamily: Fonts.medium, fontSize: 16, lineHeight: 21, color: Dome.fg1 },
  itemSub: { ...DomeText.small, marginTop: 2 },
  empty: { ...DomeText.bodySecondary, textAlign: 'center', paddingVertical: 30 },
});
