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
import Svg, { Path, Rect } from 'react-native-svg';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import { Fonts } from '../theme';
import { Dome } from '../theme/dome';
import { DomeBackground, DomeCard, Glass, GlassIconButton, useDomeTop } from '../components/dome';
import { PlayIcon } from '../components/dome/icons';
import { getNoteById, saveNote, deleteNote, getClassInputs } from '../storage/storage';

import { useVideoPlayer, VideoView } from 'expo-video';

let ImagePicker = null;
try { ImagePicker = require('expo-image-picker'); } catch (_) {}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDate(ts) {
  const d = new Date(ts);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

// A clip's length in seconds, as m:ss on its tile.
function formatClipDuration(sec) {
  const m = Math.floor(sec / 60);
  const ss = String(sec % 60).padStart(2, '0');
  return `${m}:${ss}`;
}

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
  if (d.getFullYear() === now.getFullYear()) return `${MONTHS[d.getMonth()]} ${d.getDate()} at ${time}`;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

// ─── Icons drawn in the design (DX-Note) ─────────────────────────────────────

function StrokeIcon({ size = 18, color = Dome.fg1, width = 2, children }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round">
      {children}
    </Svg>
  );
}
const ChevronBack = () => <StrokeIcon size={18} width={2.2}><Path d="M15 5l-7 7 7 7" /></StrokeIcon>;
const TrashIcon = () => (
  <StrokeIcon size={19} width={1.9}>
    <Path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4l.8-12" />
  </StrokeIcon>
);
const CalendarIcon = () => (
  <StrokeIcon size={16} width={1.9}>
    <Rect x="3.5" y="5" width="17" height="15.5" rx="3.5" />
    <Path d="M3.5 10.5h17M8 3v4M16 3v4" />
  </StrokeIcon>
);
const PlusIcon = () => <StrokeIcon size={18}><Path d="M12 5v14M5 12h14" /></StrokeIcon>;
const LinkGlyph = ({ color }) => (
  <StrokeIcon size={18} color={color}><Path d="M10 16.5H7.5a4.5 4.5 0 0 1 0-9H10M14 7.5h2.5a4.5 4.5 0 0 1 0 9H14M8.5 12h7" /></StrokeIcon>
);

// ─── Video player modal ───────────────────────────────────────────────────────

function VideoPlayerModal({ uri, onClose }) {
  const player = useVideoPlayer(uri || null, (p) => {
    if (uri) p.play();
  });

  return (
    <Modal visible={!!uri} animationType="fade" transparent onRequestClose={onClose}>
      <View style={vm.overlay}>
        <GlassIconButton icon="close" label="Close video" onPress={onClose} style={vm.closeBtn} />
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

// ─── Class picker modal ───────────────────────────────────────────────────────

function ClassPickerModal({ visible, onClose, onSelect, currentId }) {
  const [inputs, setInputs] = useState([]);

  useEffect(() => {
    if (!visible) return;
    getClassInputs().then((ci) => { setInputs(ci); });
  }, [visible]);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={picker.overlay}>
        <View style={picker.sheet}>
          <View style={picker.handle} />
          <View style={picker.header}>
            <Text style={picker.title}>Link to a lesson</Text>
            <TouchableOpacity
              onPress={onClose}
              style={picker.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Ionicons name="close" size={20} color={Dome.fg2} />
            </TouchableOpacity>
          </View>
          {currentId && (
            <TouchableOpacity style={picker.unlinkBtn} onPress={() => onSelect(null)} activeOpacity={0.7}>
              <Text style={picker.unlinkText}>Remove link</Text>
            </TouchableOpacity>
          )}
          <FlatList
            data={inputs}
            keyExtractor={(i) => i.id}
            contentContainerStyle={{ paddingHorizontal: 22, paddingBottom: 20 }}
            renderItem={({ item }) => {
              const isSelected = item.id === currentId;
              return (
                <TouchableOpacity
                  style={[picker.item, isSelected && picker.itemSelected]}
                  onPress={() => onSelect(item.id)}
                  activeOpacity={0.7}
                >
                  <View style={picker.itemLeft}>
                    <Text style={picker.itemDate}>{formatDate(item.created_at)}</Text>
                    <Text style={picker.itemFocus} numberOfLines={1}>{item.title || 'Lesson'}</Text>
                    {item.practice_point_1 && <Text style={picker.itemText} numberOfLines={1}>{item.practice_point_1}</Text>}
                  </View>
                  {isSelected && <Ionicons name="checkmark" size={18} color={Dome.gold} />}
                </TouchableOpacity>
              );
            }}
          />
        </View>
      </View>
    </Modal>
  );
}

// ─── Main screen ──────────────────────────────────────────────────────────────

// The Add video / Link lesson row: 56pt buttons, 26pt off the bottom edge.
const BOTTOM_BAR_H = 82;

export default function NoteDetailScreen({ route, navigation }) {
  const { noteId, linked_class_input_id: initialLinkedId, backLabel } = route.params || {};
  const isNew = !noteId;
  const top = useDomeTop();
  const { width: winW } = useWindowDimensions();
  // Two clips side by side fill the 16pt gutters with a 10pt gap (design: flex 1 each).
  const tileW = Math.floor((winW - 32 - 10) / 2);

  const idRef = useRef(noteId || null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [video_clips, setVideoClips] = useState([]);
  const [linked_class_input_id, setLinkedClassInputId] = useState(initialLinkedId || null);
  const [linkedClass, setLinkedClass] = useState(null);
  const [noteDate, setNoteDate] = useState(null);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [playingVideoUri, setPlayingVideoUri] = useState(null);
  // FAB appears only while keyboard is open
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  const autoSaveTimer = useRef(null);
  const hasChanges = useRef(false);
  const inFlightSaveRef = useRef(null);
  const stateRef = useRef({ title, content, video_clips, linked_class_input_id });

  // Animated FAB — always above bottom bar + keyboard
  const fabBottom = useRef(new Animated.Value(BOTTOM_BAR_H + 16)).current;

  useEffect(() => {
    const onShow = (e) => {
      // endCoordinates.height is measured from the screen bottom (same origin as
      // absolute `bottom` values inside the SafeAreaView frame), so use it directly.
      const target = e.endCoordinates.height + BOTTOM_BAR_H + 16;
      fabBottom.setValue(target);
      setKeyboardVisible(true);
    };
    const onHide = () => {
      // Hide immediately — no downward animation that would cross the bottom bar.
      setKeyboardVisible(false);
    };
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s1 = Keyboard.addListener(showEvt, onShow);
    const s2 = Keyboard.addListener(hideEvt, onHide);
    return () => { s1.remove(); s2.remove(); };
  }, []);

  useEffect(() => {
    stateRef.current = { title, content, video_clips, linked_class_input_id };
  }, [title, content, video_clips, linked_class_input_id]);

  useEffect(() => {
    if (!isNew) {
      getNoteById(noteId).then((note) => {
        if (note) {
          setTitle(note.title || '');
          setContent(note.content || '');
          setVideoClips(note.video_clips || []);
          setLinkedClassInputId(note.linked_class_input_id || null);
          setNoteDate(note.updated_at || note.created_at || null);
        }
      });
    }
  }, [noteId, isNew]);

  useEffect(() => {
    if (!linked_class_input_id) { setLinkedClass(null); return; }
    getClassInputs().then((ci) => {
      const entry = ci.find((i) => i.id === linked_class_input_id);
      setLinkedClass(entry || null);
    });
  }, [linked_class_input_id]);

  async function persist(data) {
    // Serialize saves. Without this, the 800ms autosave can fire an INSERT
    // (idRef still null while it's in flight) and the focus-effect cleanup can
    // fire a SECOND INSERT before idRef is set → two duplicate notes. Chaining
    // on the in-flight save guarantees idRef is assigned first, so the next
    // call UPDATEs the same row instead of inserting a duplicate.
    if (inFlightSaveRef.current) {
      try { await inFlightSaveRef.current; } catch {}
    }
    const p = (async () => {
      const savedId = await saveNote({
        ...(idRef.current ? { id: idRef.current } : {}),
        title: data.title,
        content: data.content,
        video_clips: data.video_clips,
        linked_class_input_id: data.linked_class_input_id,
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
          if (idRef.current) await deleteNote(idRef.current);
          navigation.goBack();
        },
      },
    ]);
  }

  function handleLinkSelect(classId) {
    setLinkedClassInputId(classId);
    hasChanges.current = true;
    setPickerVisible(false);
    scheduleAutoSave();
  }

  // Check tapped → close keyboard + immediate save
  function handleSaveAndClose() {
    Keyboard.dismiss();
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    if (hasChanges.current) {
      persist(stateRef.current);
      hasChanges.current = false;
    }
  }

  return (
    <View style={styles.root}>
      <DomeBackground />
      <View style={[styles.safe, { paddingTop: top }]}>

        {/* ── Header ── */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={`Back to ${backLabel || 'Notes'}`}
            style={{ flexShrink: 1 }}
          >
            <Glass style={styles.backPill}>
              <ChevronBack />
              <Text style={styles.backTxt} numberOfLines={1}>{backLabel || 'Notes'}</Text>
            </Glass>
          </TouchableOpacity>
          <GlassIconButton
            label="Delete note"
            onPress={handleDelete}
            iconNode={<TrashIcon />}
          />
        </View>

        {/* ── Main content + bottom bar ── */}
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={0}
        >
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Date stamp */}
            {noteDate ? (
              <Text style={styles.dateStamp}>{formatNoteTimestamp(noteDate)}</Text>
            ) : null}

            {/* Linked lesson — a glass pill that opens it */}
            {linkedClass && (
              <View style={styles.classLinkedRow}>
                <TouchableOpacity
                  style={{ flexShrink: 1 }}
                  onPress={() => navigation.navigate('ClassDetail', { inputId: linkedClass.id })}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel={`Linked lesson: ${linkedClass.title || formatDate(linkedClass.created_at)}`}
                >
                  <Glass style={styles.classLinkedPill}>
                    <View style={styles.classLinkedIcon}>
                      <CalendarIcon />
                    </View>
                    <Text style={styles.classLinkedText} numberOfLines={1}>
                      {linkedClass.title || formatDate(linkedClass.created_at)}
                    </Text>
                  </Glass>
                </TouchableOpacity>
                {keyboardVisible && (
                  <TouchableOpacity
                    onPress={() => handleLinkSelect(null)}
                    style={styles.pillRemove}
                    accessibilityRole="button"
                    accessibilityLabel="Remove the linked lesson"
                  >
                    <Ionicons name="close-circle" size={20} color={Dome.fg2} />
                  </TouchableOpacity>
                )}
              </View>
            )}

            {/* Title */}
            <TextInput
              style={styles.titleInput}
              value={title}
              onChangeText={handleTitleChange}
              placeholder="Title"
              placeholderTextColor="rgba(255,255,255,0.28)"
              keyboardAppearance="dark"
              selectionColor={Dome.gold}
              returnKeyType="next"
              blurOnSubmit={false}
              maxLength={100}
              />

            {/* Video tiles — only when clips exist */}
            {video_clips.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.attachRow}
              >
                {video_clips.map((clip, i) => (
                  <DomeCard
                    key={i}
                    tone="cool"
                    radius={22}
                    style={[styles.videoTile, { width: tileW }]}
                    contentStyle={styles.videoTileInner}
                  >
                    <TouchableOpacity
                      style={styles.videoTileTap}
                      onPress={() => setPlayingVideoUri(clip.uri)}
                      onLongPress={() => removeClip(i)}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      accessibilityLabel={`Play ${clip.filename.split('/').pop()}`}
                    >
                      <View style={styles.videoPlay}>
                        <PlayIcon size={16} color={Dome.fg1} />
                      </View>
                      {clip.duration != null && (
                        <Text style={styles.videoDuration}>{formatClipDuration(clip.duration)}</Text>
                      )}
                    </TouchableOpacity>
                    {keyboardVisible && (
                      <TouchableOpacity
                        onPress={() => removeClip(i)}
                        style={styles.videoRemove}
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

            {/* Content — behind a fading rail */}
            <View style={styles.bodyRow}>
              <LinearGradient
                pointerEvents="none"
                colors={['rgba(255,255,255,0.75)', 'rgba(255,255,255,0.06)']}
                style={styles.bodyRail}
              />
              <TextInput
                style={styles.contentInput}
                value={content}
                onChangeText={handleContentChange}
                placeholder="Start writing…"
                placeholderTextColor="rgba(255,255,255,0.28)"
                keyboardAppearance="dark"
                selectionColor={Dome.gold}
                multiline
                textAlignVertical="top"
                autoFocus={isNew}
              />
            </View>
          </ScrollView>

          {/* Bottom actions — over a 130pt fade to the ground */}
          <View style={styles.bottomBar}>
            <LinearGradient
              pointerEvents="none"
              colors={['rgba(5,7,11,0)', 'rgba(5,7,11,0.9)', Dome.bg]}
              locations={[0, 0.66, 1]}
              style={styles.bottomFade}
            />
            <TouchableOpacity style={styles.bottomAction} onPress={pickVideo} activeOpacity={0.75} accessibilityRole="button">
              <Glass radius={28} style={styles.bottomGlass}>
                <PlusIcon />
                <Text style={styles.bottomActionText}>Add video</Text>
              </Glass>
            </TouchableOpacity>
            <TouchableOpacity style={styles.bottomAction} onPress={() => setPickerVisible(true)} activeOpacity={0.75} accessibilityRole="button">
              <Glass radius={28} style={styles.bottomGlass}>
                <LinkGlyph color={linked_class_input_id ? Dome.gold : Dome.fg1} />
                <Text style={styles.bottomActionText}>
                  {linked_class_input_id ? 'Lesson linked' : 'Link lesson'}
                </Text>
              </Glass>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>

        {/* ── Floating save button — appears when keyboard is open ── */}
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

        <ClassPickerModal
          visible={pickerVisible}
          onClose={() => setPickerVisible(false)}
          onSelect={handleLinkSelect}
          currentId={linked_class_input_id}
        />

        <VideoPlayerModal
          uri={playingVideoUri}
          onClose={() => setPlayingVideoUri(null)}
        />

      </View>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Dome.bg },
  safe: { flex: 1 },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: Dome.side,
    height: 44,
  },
  backPill: { height: 44, paddingLeft: 10, paddingRight: 16, flexDirection: 'row', alignItems: 'center', gap: 6 },
  backTxt: { fontFamily: Fonts.regular, fontSize: 15, color: Dome.fg1 },

  scrollContent: { paddingBottom: 40 },

  dateStamp: {
    fontFamily: Fonts.regular,
    fontSize: 13.5,
    lineHeight: 18,
    color: Dome.fg2,
    paddingHorizontal: Dome.textSide,
    paddingTop: 26,
  },

  classLinkedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Dome.side,
    paddingTop: 12,
  },
  classLinkedPill: {
    height: 44,
    borderRadius: 22,
    paddingLeft: 6,
    paddingRight: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  classLinkedIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.10)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  classLinkedText: {
    fontFamily: Fonts.regular,
    fontSize: 15,
    color: Dome.fg1,
    flexShrink: 1,
  },
  pillRemove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },

  titleInput: {
    fontFamily: Fonts.medium,
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.2,
    color: Dome.fg1,
    paddingHorizontal: Dome.textSide,
    paddingTop: 16,
    paddingBottom: 4,
  },

  attachRow: {
    paddingHorizontal: Dome.side,
    paddingTop: 16,
    paddingBottom: 4,
    gap: 10,
  },
  videoTile: { height: 134 }, // 132 + the 1pt rim top and bottom (CSS content-box border)
  videoTileInner: { flex: 1 },
  videoTileTap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  videoPlay: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoDuration: {
    position: 'absolute',
    right: 12,
    bottom: 10,
    fontFamily: Fonts.regular,
    fontSize: 13,
    color: Dome.fg1,
    fontVariant: ['tabular-nums'],
  },
  videoRemove: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },

  bodyRow: {
    flexDirection: 'row',
    gap: 16,
    marginTop: 26,
    marginHorizontal: Dome.side,
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  bodyRail: { width: 2, borderRadius: 1 },
  contentInput: {
    flex: 1,
    fontFamily: Fonts.regular,
    fontSize: 17,
    lineHeight: 25,
    color: Dome.fg1,
    paddingTop: 0,
    paddingBottom: 100,
    minHeight: 220,
  },

  // Floating save button — absolutely positioned in SafeAreaView, outside KAV
  fab: {
    position: 'absolute',
    right: 20,
    width: 52,
    height: 52,
    borderRadius: 26,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 12,
    elevation: 6,
  },
  fabTouchable: { flex: 1, borderRadius: 26 },
  fabFill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 26,
  },

  bottomBar: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: Dome.side,
    paddingBottom: 26,
  },
  // 130pt from the screen edge: the 82pt bar + 48pt above it.
  bottomFade: { position: 'absolute', left: 0, right: 0, top: -48, height: 130 },
  bottomAction: { flex: 1 },
  bottomGlass: {
    height: 56,
    shadowOpacity: 0.55,
    shadowRadius: 17,
    shadowOffset: { width: 0, height: 14 },
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  bottomActionText: {
    fontFamily: Fonts.medium,
    fontSize: 16,
    color: Dome.fg1,
  },
});

// ─── Video player modal styles ────────────────────────────────────────────────

const vm = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: '#000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtn: {
    position: 'absolute',
    top: 56,
    right: 16,
    zIndex: 10,
  },
  video: {
    width: '100%',
    height: 300,
  },
});

// ─── Class picker styles ──────────────────────────────────────────────────────

const picker = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: Dome.glassBottom,
    borderTopLeftRadius: Dome.radiusCard,
    borderTopRightRadius: Dome.radiusCard,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: Dome.border,
    borderTopColor: Dome.borderTop,
    maxHeight: '75%',
    paddingBottom: 32,
  },
  handle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.22)',
    marginTop: 10,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingLeft: 22,
    paddingRight: 10,
    paddingTop: 8,
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: Dome.rowLine,
  },
  title: { fontFamily: Fonts.medium, fontSize: 17, color: Dome.fg1 },
  closeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  unlinkBtn: {
    marginHorizontal: 22,
    marginTop: 12,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(208,106,90,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(208,106,90,0.32)',
    borderRadius: 22,
  },
  unlinkText: { fontFamily: Fonts.medium, fontSize: 15, color: Dome.danger },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Dome.rowLine,
    gap: 10,
  },
  itemSelected: { opacity: 1 },
  itemLeft: { flex: 1 },
  itemDate: { fontFamily: Fonts.regular, fontSize: 13, color: Dome.fg2, marginBottom: 3 },
  itemFocus: { fontFamily: Fonts.medium, fontSize: 16, color: Dome.fg1, marginBottom: 2 },
  itemText: { fontFamily: Fonts.regular, fontSize: 13.5, color: Dome.fg2 },
});
