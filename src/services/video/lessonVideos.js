// Lesson videos: saving, sending and reading them (design page 14; tables of
// migration 20261226a_lesson_videos).
//
// A filmed video is kept on the phone first, then sent in the background: the
// studio's Wi-Fi is often bad, and the coach keeps teaching. Each one is a job
// in AsyncStorage until the server has its row and its files.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { NativeModules, Platform } from 'react-native';
import { supabase } from '../supabase/client';
import ContinuousAudioRecorder from 'continuous-audio-recorder';
import { clipAt, inOrder } from './videoLogic';

const JOBS = 'lessonVideos.jobs.v1';
const BUCKET = 'lesson-videos';
const COLS = 'id, coach_id, recording_id, class_input_id, kind, source_id, offset_sec, duration_sec, has_sound, path, thumb_path, audio_path, drawings, events, uploaded_at, created_at';
const KEEP_MS = 14 * 24 * 3600 * 1000; // a sent video stays on this phone two weeks

// Does this build have the camera (and, with it, the video player that leaves a
// running recording alone)? Builds before 1.10 don't: the app then only shows
// videos, and never while a lesson runs.
export const HAS_CAMERA = Platform.OS !== 'web' && !!NativeModules.CameraView;

const folder = () => `${FileSystem.documentDirectory}lesson-videos/`;
const local = (name) => (name ? `${folder()}${name}` : null);
const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
  const r = Math.floor(Math.random() * 16);
  return (c === 'x' ? r : (r % 4) + 8).toString(16);
});
function check({ data, error }) { if (error) throw error; return data; }
async function me() {
  const { data } = await supabase.auth.getSession();
  const id = data?.session?.user?.id;
  if (!id) throw new Error('Not signed in');
  return id;
}

// ─── Jobs ────────────────────────────────────────────────────────────────────
// { row, files: [{ name, path, type, sent }], inserted, done, at, startedAt: when the
// film began · moved: { from, to }, the film's file replaced on the server too }
let jobs = null;
let lock = Promise.resolve();
const listeners = new Set();
export function onVideosChanged(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const changed = () => listeners.forEach((fn) => fn());

async function load() {
  if (!jobs) { try { jobs = JSON.parse(await AsyncStorage.getItem(JOBS)) || []; } catch { jobs = []; } }
  return jobs;
}
// Reads and writes one after the other, or two saves would lose one.
function edit(fn) {
  lock = lock.then(async () => { jobs = fn(await load()); await AsyncStorage.setItem(JOBS, JSON.stringify(jobs)); }).catch((e) => console.warn('[lessonVideos] jobs:', e?.message));
  return lock;
}
const patchJob = (id, p) => edit((all) => all.map((j) => (j.row.id === id ? { ...j, ...p } : j)));

// Where the camera writes: the app's own folder, so a film is safe as it is made.
export async function filmFolder() {
  await FileSystem.makeDirectoryAsync(folder(), { intermediates: true }).catch(() => {});
  return folder();
}

async function keep(from, name) {
  await filmFolder();
  const uri = from.startsWith('file://') || from.startsWith('/') === false ? from : `file://${from}`;
  try {
    await FileSystem.moveAsync({ from: uri, to: local(name) });
  } catch (e) {
    // iOS refuses to move out of its temporary folder (expo-file-system asks
    // whether "file.mp4/.." is writable); reading from there is allowed.
    console.warn('[lessonVideos] move:', e?.message);
    await FileSystem.copyAsync({ from: uri, to: local(name) });
    FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
  }
}

// film: { uri, silentUri, durationSec, hasSound } from the camera (silentUri: the
// film before its sound was added, no longer needed). Resolves once it is safe
// on the phone; it is sent on its own.
export async function saveFilm({ recordingId, offsetSec, startedAt, uri, silentUri, durationSec, hasSound }) {
  const coach = await me();
  const id = uuid();
  const ext = /\.mov$/i.test(uri) ? 'mov' : 'mp4';
  await keep(uri, `${id}.${ext}`);
  if (silentUri) FileSystem.deleteAsync(silentUri, { idempotent: true }).catch(() => {});
  const files = [{ name: `${id}.${ext}`, path: `${coach}/${id}.${ext}`, type: ext === 'mov' ? 'video/quicktime' : 'video/mp4' }];
  try {
    const thumb = await require('expo-video-thumbnails').getThumbnailAsync(local(`${id}.${ext}`), { time: Math.min(500, durationSec * 500), quality: 0.6 });
    await keep(thumb.uri, `${id}.jpg`);
    files.push({ name: `${id}.jpg`, path: `${coach}/${id}.jpg`, type: 'image/jpeg' });
  } catch (e) { console.warn('[lessonVideos] thumbnail:', e?.message); }
  const row = {
    id, coach_id: coach, recording_id: recordingId, kind: 'video', offset_sec: Math.max(0, Math.round(offsetSec)), duration_sec: Math.round(durationSec * 10) / 10,
    has_sound: !!hasSound, path: files[0].path, thumb_path: files[1]?.path || null, drawings: [], created_at: new Date().toISOString(),
  };
  await edit((all) => [...all, { row, files, startedAt, inserted: false, done: false, at: Date.now() }]);
  changed();
  sendVideos();
  return id;
}

// Under 500 MB free, a film may not fit.
export async function noRoom() {
  try { return (await FileSystem.getFreeDiskStorageAsync()) < 500e6; } catch { return false; }
}

// The coach's voice over a video. The original stays as it is.
export async function saveDebrief({ source, voiceUri, durationSec, events }) {
  const coach = await me();
  const id = uuid();
  await keep(voiceUri, `${id}.m4a`);
  const file = { name: `${id}.m4a`, path: `${coach}/${id}.m4a`, type: 'audio/mp4' };
  const row = {
    id, coach_id: coach, recording_id: source.recordingId, class_input_id: source.recordingId ? undefined : source.classId, kind: 'debrief', source_id: source.id,
    offset_sec: source.offsetSec, duration_sec: Math.round(durationSec * 10) / 10, has_sound: true, path: source.path, thumb_path: source.thumbPath,
    audio_path: file.path, events, drawings: [], created_at: new Date().toISOString(),
  };
  await edit((all) => [...all, { row, files: [file], inserted: false, done: false, at: Date.now() }]);
  changed();
  sendVideos();
  return id;
}

let sending = false;
// Sends what is waiting. Called after a save, at launch, and when the app comes
// back: anything that failed is simply tried again then.
export async function sendVideos() {
  if (sending) return;
  sending = true;
  try {
    const mine = await me();
    for (const { row: { id } } of [...await load()]) {
      const job = (await load()).find((j) => j.row.id === id);
      if (!job || job.done || job.row.coach_id !== mine) continue;
      try {
        if (!job.inserted) {
          const { error } = await supabase.from('lesson_videos').insert(job.row);
          if (error && error.code !== '23505') throw error; // already there: a retry
          await patchJob(id, { inserted: true });
        }
        for (const f of job.files) {
          if (f.sent) continue;
          await sendFile(f);
          f.sent = true;
          await patchJob(id, { files: job.files });
        }
        check(await supabase.from('lesson_videos').update({ uploaded_at: new Date().toISOString() }).eq('id', id));
        if (job.moved) {
          // The film, and the debriefs that play it; then the old file can go.
          const { from, to } = job.moved;
          check(await supabase.from('lesson_videos').update({ path: to, has_sound: true }).eq('path', from));
          await supabase.storage.from(BUCKET).remove([from]).catch(() => {});
        }
        await patchJob(id, { done: true, moved: null });
        changed();
      } catch (e) {
        console.warn('[lessonVideos] send:', e?.message);
      }
    }
    // Room on the phone: sent, and old enough not to be watched from here.
    for (const j of (await load()).filter((x) => x.done && Date.now() - x.at > KEEP_MS)) {
      for (const f of j.files) await FileSystem.deleteAsync(local(f.name), { idempotent: true }).catch(() => {});
      await edit((all) => all.filter((x) => x.row.id !== j.row.id));
    }
  } catch { /* signed out */ } finally { sending = false; }
}

// The lesson was recorded by the clip, and its files are here, complete: each film
// of that lesson gets the clip's sound instead of this iPhone's, which was across
// the room. files: [{ name, path, size }]. Never throws; a film that does not
// clearly match keeps the sound it has. log(line): one line a film, no content.
export async function addClipSound(recordingId, files, log = () => {}) {
  try {
    const films = (await load()).filter((j) => j.row.recording_id === recordingId && j.row.kind === 'video' && j.startedAt && !j.clip);
    if (!films.length) return;
    for (let i = 0; i < 120 && sending; i += 1) await new Promise((r) => setTimeout(r, 1000));
    if (sending) return;
    sending = true;
    try {
      for (const { row: { id }, startedAt } of films) {
        const at = clipAt(files, startedAt);
        const job = (await load()).find((j) => j.row.id === id);
        const film = job?.files.find((f) => f.type.startsWith('video/'));
        if (!film || !at) { log(`${id.slice(0, 8)} not during the recording`); continue; }
        const late = new Promise((r) => setTimeout(() => r({ uri: '', note: 'too slow' }), 60000));
        const got = await Promise.race([ContinuousAudioRecorder.layClipSound(local(film.name), at.path, at.guess), late]).catch((e) => ({ uri: '', note: e?.message }));
        if (!got) return; // a build without it
        log(`${id.slice(0, 8)} ${got.uri ? 'ok' : 'kept'} ${got.note || ''}`);
        if (!got.uri) { await patchJob(id, { clip: true }); continue; }
        const from = film.path;
        const name = `${id}-clip.mp4`;
        const to = `${from.slice(0, from.lastIndexOf('/') + 1)}${name}`;
        await keep(got.uri, name);
        await edit((all) => all.map((j) => ({
          ...j,
          // A debrief not sent yet plays this film too.
          row: j.row.path === from ? { ...j.row, path: to, ...(j.row.id === id ? { has_sound: true } : {}) } : j.row,
          ...(j.row.id === id ? { clip: true, done: false, moved: { from, to }, files: j.files.map((f) => (f.path === from ? { name, path: to, type: 'video/mp4', sent: false } : f)) } : {}),
        })));
        await FileSystem.deleteAsync(local(film.name), { idempotent: true }).catch(() => {});
      }
    } finally { sending = false; }
    changed();
    sendVideos();
  } catch (e) { console.warn('[lessonVideos] clip sound:', e?.message); }
}

async function sendFile(f) {
  const { data: { session } } = await supabase.auth.getSession();
  const res = await FileSystem.createUploadTask(`${process.env.EXPO_PUBLIC_SUPABASE_URL}/storage/v1/object/${BUCKET}/${f.path}`, local(f.name), {
    httpMethod: 'POST',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    sessionType: FileSystem.FileSystemSessionType.BACKGROUND, // goes on when the coach leaves the app
    headers: { Authorization: `Bearer ${session?.access_token}`, 'Content-Type': f.type, 'x-upsert': 'true' },
  }).uploadAsync();
  if (!res || res.status < 200 || res.status >= 300) throw new Error(`upload ${res?.status}: ${(res?.body || '').slice(0, 160)}`);
}

// ─── Reading ─────────────────────────────────────────────────────────────────
const links = new Map(); // path → { url, until }
async function signed(paths) {
  const now = Date.now();
  const need = [...new Set(paths.filter(Boolean))].filter((p) => !(links.get(p)?.until > now));
  if (need.length) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(need, 6 * 3600);
    for (const d of data || []) if (d.signedUrl) links.set(d.path, { url: d.signedUrl, until: now + 5 * 3600 * 1000 });
  }
  return (p) => links.get(p)?.url || null;
}

// Rows → videos, with a file on this phone rather than the network when it has one.
async function toVideos(rows) {
  const here = new Map((await load()).flatMap((j) => j.files.map((f) => [f.path, local(f.name)])));
  const away = rows.filter((r) => r.uploaded_at).flatMap((r) => [r.path, r.thumb_path, r.audio_path]).filter((p) => p && !here.has(p));
  const link = await signed(away);
  const uri = (p) => (p ? here.get(p) || link(p) : null);
  return rows.map((r) => ({
    id: r.id, kind: r.kind, recordingId: r.recording_id || null, classId: r.class_input_id || null, sourceId: r.source_id || null, coachId: r.coach_id,
    offsetSec: r.offset_sec, durationSec: Number(r.duration_sec), hasSound: r.has_sound, path: r.path, thumbPath: r.thumb_path,
    uri: uri(r.path), thumbUri: uri(r.thumb_path), voiceUri: uri(r.audio_path), audioPath: r.audio_path,
    drawings: r.drawings || [], events: r.events || null, createdAt: r.created_at, sent: !!r.uploaded_at,
  })).sort(inOrder);
}
// What only this phone knows yet goes with what the server says.
async function withJobs(rows, belongs) {
  const known = new Set(rows.map((r) => r.id));
  return [...rows, ...(await load()).filter((j) => !j.inserted && !known.has(j.row.id) && belongs(j.row)).map((j) => j.row)];
}

export async function recordingVideos(recordingId) {
  if (!recordingId) return [];
  const { data } = await supabase.from('lesson_videos').select(COLS).eq('recording_id', recordingId).is('deleted_at', null).then((r) => r, () => ({ data: [] }));
  return toVideos(await withJobs(data || [], (r) => r.recording_id === recordingId));
}
export async function lessonVideos(classId) {
  const { data, error } = await supabase.from('lesson_videos').select(COLS).eq('class_input_id', classId).is('deleted_at', null);
  if (error) return []; // no table yet: no videos
  return toVideos(data || []);
}

// Every video of the lessons with someone. Dancer: all they can see. Coach:
// { studentId } · { coupleId } · { group: true }.
export async function allVideos(scope = null) {
  const rows = check(await supabase.from('lesson_videos').select(COLS).is('deleted_at', null).not('class_input_id', 'is', null).order('created_at', { ascending: false }).limit(400)) || [];
  const ids = [...new Set(rows.map((r) => r.class_input_id))];
  if (!ids.length) return [];
  const lessons = check(await supabase.from('class_inputs').select('id, title, created_at, lesson_type, student_id, couple_id').in('id', ids)) || [];
  let couples = [];
  if (scope?.studentId) couples = (check(await supabase.from('couples').select('id').or(`user_a_id.eq.${scope.studentId},user_b_id.eq.${scope.studentId}`)) || []).map((c) => c.id);
  const mine = new Map(lessons.filter((l) => (!scope ? true
    : scope.group ? l.lesson_type === 'group' || l.lesson_type === 'public'
      : scope.coupleId ? l.couple_id === scope.coupleId
        : l.student_id === scope.studentId || couples.includes(l.couple_id))).map((l) => [l.id, l]));
  const videos = await toVideos(rows.filter((r) => mine.has(r.class_input_id)));
  return videos.map((v) => ({ ...v, lessonTitle: mine.get(v.classId).title || 'Lesson', lessonDate: mine.get(v.classId).created_at }));
}

// ─── Changing ────────────────────────────────────────────────────────────────
export async function saveDrawings(id, drawings) {
  await edit((all) => all.map((j) => (j.row.id === id ? { ...j, row: { ...j.row, drawings } } : j)));
  check(await supabase.from('lesson_videos').update({ drawings }).eq('id', id));
}

export async function deleteVideo(video) {
  const job = (await load()).find((j) => j.row.id === video.id);
  if (!job || job.inserted) check(await supabase.from('lesson_videos').update({ deleted_at: new Date().toISOString() }).eq('id', video.id));
  // A debrief plays the original's file: that one stays while a debrief needs it.
  const own = video.kind === 'debrief' ? [video.audioPath] : [video.path, video.thumbPath];
  const { data } = await supabase.from('lesson_videos').select('id').eq('path', video.path).is('deleted_at', null).then((r) => r, () => ({ data: [{}] }));
  const free = video.kind === 'debrief' || !(data || []).length;
  await edit((all) => all.filter((j) => j.row.id !== video.id || !free));
  if (free) {
    await supabase.storage.from(BUCKET).remove(own.filter(Boolean)).catch(() => {});
    for (const f of job?.files || []) await FileSystem.deleteAsync(local(f.name), { idempotent: true }).catch(() => {});
  } else if (job) await patchJob(video.id, { done: true, inserted: true });
  changed();
}

// ─── The video of a focus point ──────────────────────────────────────────────
const fkOf = (table) => (table === 'couple_focus_points' ? 'couple_focus_point_id' : 'focus_point_id');

// → [{ pointId, videoId | null, start, end }] for these points
export async function savedMoments(points) {
  const ask = async (table) => {
    const ids = points.filter((p) => p.table === table).flatMap((p) => p.rowIds);
    if (!ids.length) return [];
    const { data } = await supabase.from('focus_videos').select(`${fkOf(table)}, video_id, start_sec, end_sec`).in(fkOf(table), ids);
    return (data || []).map((r) => ({ pointId: r[fkOf(table)], videoId: r.video_id, start: Number(r.start_sec), end: Number(r.end_sec) }));
  };
  return [...await ask('focus_points'), ...await ask('couple_focus_points')];
}

// moment: { videoId, start, end } | null to remove the video from the point.
export async function saveMoment(point, moment) {
  const coach = await me();
  const fk = fkOf(point.table);
  check(await supabase.from('focus_videos').upsert(point.rowIds.map((id) => ({
    coach_id: coach, [fk]: id, video_id: moment?.videoId || null, start_sec: moment ? moment.start : null, end_sec: moment ? moment.end : null, updated_at: new Date().toISOString(),
  })), { onConflict: fk }));
}
