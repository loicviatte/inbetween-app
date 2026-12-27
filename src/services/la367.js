// LA367 Bluetooth clip mic — app side (native engine: modules/la367-mic).
//
// Flow for a coach with a paired LA367:
//   Start class  → class_recordings row (phone records nothing) + engine.startLesson(recordingId).
//                  The coach presses the mic's own button; the engine streams it live to disk.
//   Stop class   → engine.stopLesson: waits for the mic's button stop if needed, then
//                  downloads only what the live stream missed and verifies the file.
//   Done         → this processor uploads the verified MP3 file(s) as the recording's
//                  chunks, marks it ready, kicks finalize-class, deletes the file(s)
//                  from the mic, and forgets the local copy.
// Jobs are persisted, so a killed app picks them up again at the next launch.
//
// Pairing: the app binds the mic with its own 6-digit code (0x03), kept in the
// coach's auth user_metadata (la367.code) so it survives a phone change.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as La367 from 'la367-mic';
import { supabase } from './supabase/client';
import { trackDiagnostic } from './analytics';
import { addClipSound } from './video/lessonVideos';
import { SYNC_ETA_MIN_SAMPLE_MS } from '../constants/clipSync';

const JOBS_KEY = 'la367.jobs.v1';
const LA367_EMAILS = new Set([
  'viatteloic@gmail.com', // David Yates — demo/test coach, first LA367 test 2026-12
  'fabiodangelo@hotmail.com', // Fabio D'Angelo — first coach with a clip, 2026-12-23
]);

/** Is the LA367 flow offered to this user (iOS build with the native module)? */
export function isLa367Enabled(user) {
  if (Platform.OS !== 'ios' || !La367.isAvailable) return false;
  const email = user?.email?.toLowerCase();
  return !!email && LA367_EMAILS.has(email);
}

/** Is a mic paired on this phone (native side)? */
export async function isLa367Paired() {
  try { return !!(await La367.getState())?.paired; } catch { return false; }
}

// Diagnostics: how the clip behaves with real coaches, read from user_events
// (event_type 'diagnostic', 180 characters max). Numbers only, never audio or names.
const short = (id) => String(id || '').slice(0, 8);
export function clipDiag(line) { trackDiagnostic(`clip_${line}`); }

function lessonDiag(job, lesson, state, upSec) {
  const f = lesson.files || [];
  const size = f.reduce((n, x) => n + (x.size || 0), 0);
  const live = f.reduce((n, x) => n + (x.liveBytes || 0), 0);
  const x = lesson.stats || {};
  clipDiag([
    `lesson id=${short(job.recordingId)}`,
    `app=${Math.round(((job.stoppedAt || Date.now()) - job.startedAt) / 60000)}m`,
    `audio=${Math.round(size / 4000 / 60)}m`,
    `live=${size ? Math.min(100, (100 * live) / size).toFixed(1) : 0}%`,
    `links=${x.links ?? '?'}`, `kills=${x.relaunches ?? '?'}`, `holes=${x.holes ?? '?'}`,
    `fetch=${Math.round((x.fetched || 0) / 1024)}kb`, `fix=${Math.round(x.recoverSec || 0)}s`,
    `up=${upSec}s`, `bat=${x.batteryStart ?? '?'}>${x.batteryEnd ?? '?'}`, `files=${f.length}`,
    `wait=${state?.parked?.length ?? 0}`,
  ].join(' '));
}

// ─── Pairing ────────────────────────────────────────────────────────────────

async function pairingCode() {
  const { data: { user } } = await supabase.auth.getUser();
  const existing = user?.user_metadata?.la367?.code;
  if (existing && /^\d{6}$/.test(existing)) return existing;
  return String(Math.floor(100000 + Math.random() * 900000));
}

/**
 * Bind the mic `id` (from La367.scan) to this coach. Throws an Error whose
 * message starts with BOUND_ELSEWHERE: when another app owns it (call again
 * with takeOver=true once the coach agreed).
 */
export async function pairLa367(id, takeOver = false) {
  const code = await pairingCode();
  let state;
  try {
    state = await La367.pair(id, code, takeOver);
    clipDiag(`pair ok takeover=${takeOver ? 1 : 0} bat=${state?.battery ?? '?'} files=${state?.files?.length ?? '?'} free=${state?.freeMB ?? '?'}mb`);
  } catch (e) {
    clipDiag(`pair fail takeover=${takeOver ? 1 : 0} ${String(e?.message || e).slice(0, 90)}`);
    throw e;
  }
  try {
    await supabase.auth.updateUser({
      data: { la367: { code, peripheralId: id, serial: state?.serial ?? null, pairedAt: new Date().toISOString() } },
    });
  } catch (err) {
    console.warn('[la367] saving the pairing code failed:', err?.message);
  }
  return state;
}

export async function forgetLa367() {
  await La367.forget();
}

// ─── Lesson jobs ────────────────────────────────────────────────────────────

async function readJobs() {
  try { return JSON.parse((await AsyncStorage.getItem(JOBS_KEY)) || '[]'); } catch { return []; }
}
async function writeJobs(jobs) {
  try { await AsyncStorage.setItem(JOBS_KEY, JSON.stringify(jobs)); } catch {}
}
async function patchJob(recordingId, patch) {
  const jobs = await readJobs();
  const i = jobs.findIndex((j) => j.recordingId === recordingId);
  if (i < 0) return null;
  jobs[i] = { ...jobs[i], ...patch };
  await writeJobs(jobs);
  notify();
  return jobs[i];
}
async function dropJob(recordingId) {
  await writeJobs((await readJobs()).filter((j) => j.recordingId !== recordingId));
  notify();
}

export async function getLa367Jobs() { return readJobs(); }

// Small pub/sub for the banner.
const listeners = new Set();
function notify() { listeners.forEach((cb) => { try { cb(); } catch {} }); }
export function subscribeLa367(cb) {
  listeners.add(cb);
  const sub = La367.addStateListener(() => cb());
  return () => { listeners.delete(cb); try { sub?.remove(); } catch {} };
}

/** Class started in the app: the engine connects and streams whatever the mic records. */
export async function la367StartLesson(recordingId, userId) {
  const jobs = (await readJobs()).filter((j) => j.recordingId !== recordingId);
  jobs.push({ recordingId, userId, stage: 'recording', startedAt: Date.now() });
  await writeJobs(jobs);
  notify();
  await La367.startLesson(recordingId);
}

/** Class stopped in the app. */
export async function la367StopLesson(recordingId) {
  await patchJob(recordingId, { stage: 'stopped', stoppedAt: Date.now() });
  await La367.stopLesson(recordingId);
  processLa367Jobs();
}

/** Discard (the coach cancelled the class): forget the job, keep the mic untouched. */
export async function la367DiscardLesson(recordingId) {
  await dropJob(recordingId);
  try { await La367.stopLesson(recordingId); await La367.clearLesson(recordingId); } catch {}
}

export async function retryLa367() {
  await La367.retry();
  processLa367Jobs();
}

// ─── Upload processor ───────────────────────────────────────────────────────

let processing = false;

// Upload progress per recording (0…1), read by the sync page / Live Activity.
const uploadProgress = {};
export function getUploadProgress(recordingId) { return uploadProgress[recordingId] ?? 0; }

async function uploadFile(localPath, storagePath, onProgress) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not signed in');
  const url = `${process.env.EXPO_PUBLIC_SUPABASE_URL}/storage/v1/object/class-audio/${storagePath}`;
  // The class-audio bucket refuses audio/mpeg; octet-stream is allowed and
  // AssemblyAI reads the MP3 from its bytes (verified 2026-11-17).
  // BACKGROUND session: iOS keeps sending if the coach leaves the app.
  const task = FileSystem.createUploadTask(url, `file://${localPath}`, {
    httpMethod: 'PUT',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    sessionType: FileSystem.FileSystemSessionType.BACKGROUND,
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/octet-stream',
      'x-upsert': 'true',
    },
  }, (p) => {
    const total = p?.totalBytesExpectedToSend || 0;
    if (total > 0) onProgress?.(Math.min(1, (p.totalBytesSent || 0) / total));
  });
  const res = await task.uploadAsync();
  if (!res) throw new Error('Storage upload cancelled');
  if (res.status < 200 || res.status >= 300) throw new Error(`Storage upload ${res.status}: ${(res.body || '').slice(0, 200)}`);
}

async function kickFinalize(recordingId) {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    await fetch(`${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/finalize-class`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
      body: JSON.stringify({ recording_id: recordingId }),
    });
  } catch {}
}

async function uploadLesson(job, lesson) {
  const files = lesson.files.filter((f) => f.complete && f.path);
  if (files.length === 0 || files.length !== lesson.files.length) throw new Error('not every file is verified');
  await patchJob(job.recordingId, { stage: 'uploading' });
  const upStart = Date.now();
  const totalBytes0 = files.reduce((n, f) => n + (f.size || 0), 0) || 1;
  let sentBefore = 0;
  for (let idx = 0; idx < files.length; idx++) {
    const storagePath = `${job.userId}/${job.recordingId}/${idx}.mp3`;
    const fsize = files[idx].size || 0;
    await uploadFile(files[idx].path, storagePath, (frac) => {
      uploadProgress[job.recordingId] = (sentBefore + frac * fsize) / totalBytes0;
      notify();
    });
    sentBefore += fsize;
    uploadProgress[job.recordingId] = sentBefore / totalBytes0;
    const { error } = await supabase.from('class_recording_chunks').upsert({
      recording_id: job.recordingId,
      idx,
      storage_path: storagePath,
      status: 'uploaded',
      duration_ms: Math.round(((files[idx].size || 0) / 4000) * 1000),
    });
    if (error) throw error;
  }
  const totalBytes = files.reduce((s, f) => s + (f.size || 0), 0);
  const { data: existing } = await supabase.from('class_recordings').select('meta').eq('id', job.recordingId).maybeSingle();
  const meta = {
    ...((existing?.meta) || {}),
    capture: 'la367',
    mic_file_names: files.map((f) => f.name),
    la367: files.map((f) => ({ name: f.name, size: f.size, live_bytes: f.liveBytes, sha256: f.sha })),
  };
  const { error: updErr } = await supabase.from('class_recordings').update({
    status: 'ready',
    expected_chunks: files.length,
    audio_folder: `${job.userId}/${job.recordingId}/`,
    ended_at: new Date(job.stoppedAt || Date.now()).toISOString(),
    last_heartbeat_at: new Date().toISOString(),
    mic_file_name: files[0].name,
    mic_file_size_bytes: totalBytes,
    mic_file_duration_sec: Math.round(totalBytes / 4000),
    file_imported_at: new Date().toISOString(),
    meta,
  }).eq('id', job.recordingId);
  if (updErr) throw updErr;
  await kickFinalize(job.recordingId);
  uploadProgress[job.recordingId] = 1;
  lessonDiag(job, lesson, await La367.getState().catch(() => null), Math.round((Date.now() - upStart) / 1000));
  await patchJob(job.recordingId, {
    stage: 'uploaded', uploadedAt: Date.now(),
    sizeBytes: totalBytes, durationSec: Math.round(totalBytes / 4000),
  });
  try { await AsyncStorage.setItem('la367.lastSyncAt', String(Date.now())); } catch {}
}

/**
 * Move every finished lesson forward: upload → delete from mic → forget.
 * Safe to call any time (startup, foreground, state events).
 */
export async function processLa367Jobs() {
  if (processing || !La367.isAvailable) return;
  processing = true;
  try {
    const jobs = await readJobs();
    if (jobs.length === 0) return;
    const state = await La367.getState();
    const lesson = state?.lesson;
    for (const job of jobs) {
      if (!lesson || lesson.id !== job.recordingId) {
        // Set aside behind a newer lesson: its turn comes once that one is done.
        if (state?.parked?.includes(job.recordingId)) continue;
        // The engine no longer knows this lesson.
        if (job.stage === 'uploaded' || job.stage === 'deleted') await dropJob(job.recordingId);
        continue;
      }
      if (lesson.phase === 'noAudio') {
        clipDiag(`noaudio id=${short(job.recordingId)}`);
        await supabase.from('class_recordings')
          .update({ status: 'failed', error: 'LA367: the mic recorded nothing during this lesson' })
          .eq('id', job.recordingId);
        await La367.clearLesson(job.recordingId);
        await dropJob(job.recordingId);
        continue;
      }
      if (lesson.phase !== 'done') continue;
      try {
        if (job.stage === 'recording' || job.stage === 'stopped' || job.stage === 'uploading' || job.stage === 'uploadFailed') {
          await uploadLesson(job, lesson);
          job.stage = 'uploaded';
        }
        if (job.stage === 'uploaded') {
          // Before the recording leaves this phone: its sound for the lesson's films.
          await addClipSound(job.recordingId, lesson.files, (line) => clipDiag(`film ${line}`));
          const deleted = await La367.deleteFromMic(job.recordingId).catch((e) => {
            console.warn('[la367] delete from mic failed:', e?.message);
            return false;
          });
          clipDiag(`delete id=${short(job.recordingId)} ok=${deleted ? 1 : 0}`);
          if (deleted) {
            await La367.clearLesson(job.recordingId);
            await dropJob(job.recordingId);
          } else {
            await patchJob(job.recordingId, { stage: 'uploaded', deleteError: 'The file stays on the mic; it will be deleted next time.' });
          }
        }
      } catch (err) {
        console.warn('[la367] upload failed:', err?.message);
        clipDiag(`upload_fail id=${short(job.recordingId)} ${String(err?.message || err).slice(0, 100)}`);
        await patchJob(job.recordingId, { stage: 'uploadFailed', error: err?.message || String(err) });
      }
    }
  } finally {
    processing = false;
  }
}

let started = false;
/** Call once when a coach session starts: keeps jobs moving on state changes. */
export function initLa367() {
  if (started || !La367.isAvailable) return;
  started = true;
  let lastSeen = '';
  La367.addStateListener((s) => {
    const p = s?.lesson?.phase;
    const seen = `${s?.lesson?.id}:${p}`;
    if (seen !== lastSeen) {
      lastSeen = seen;
      if (p === 'failed' || p === 'outOfReach') clipDiag(`${p} id=${short(s.lesson.id)} bat=${s.battery ?? '?'} ${String(s.lesson.error || '').slice(0, 90)}`);
    }
    if (p === 'done' || p === 'noAudio') processLa367Jobs();
  });
  processLa367Jobs();
  // "Sending failed, will retry": once at each launch. The engine does not take a
  // failed lesson up again by itself.
  La367.getState().then((s) => { if (s?.lesson?.phase === 'failed') return retryLa367(); return null; }).catch(() => {});
}


// ─── Clip sync state (one lesson at a time) ─────────────────────────────────
// Phase 1 = the recording travels clip → phone → server ("receiving"); phase 2
// = the server processes it. Readable from any screen (sync page, home icon,
// My clip, Live Activity). The time left is computed from the progress really
// measured during this transfer (no constant), smoothed, and only after
// SYNC_ETA_MIN_SAMPLE_MS of measure.
const track = {}; // recordingId → { startedAt, samples: [[t, p]], rate, eta }

function phaseOne(st, job) {
  const lp = st?.lesson?.phase;
  const recov = st?.lesson?.progress ?? 0;
  const up = job ? getUploadProgress(job.recordingId) : 0;
  // 90 % for the clip → phone part, 10 % for the upload.
  const frac = job?.stage === 'uploaded' ? 1 : (lp === 'done' ? 0.9 + 0.1 * up : 0.9 * recov);
  return { frac, lp };
}

/**
 * The sync status of a lesson's recording:
 *  { stage: 'waitingStop'|'receiving'|'outOfReach'|'uploading'|'received'|'failed'|'none',
 *    percent (phase 1, 0–100), startedAt (transfer start, ms), etaSec|null, sizeBytes, durationSec }
 */
export function clipSyncStatus(st, jobs, recordingId) {
  const job = (jobs || []).find((j) => j.recordingId === recordingId) || null;
  const lesson = st?.lesson?.id === recordingId ? st.lesson : null;
  if (!job && !lesson) return { stage: 'received', percent: 100, etaSec: null };
  const { frac, lp } = phaseOne(lesson ? st : null, job);
  let stage = 'receiving';
  if (job?.stage === 'uploaded' || job?.stage === 'deleted') stage = 'received';
  else if (lp === 'failed' || lp === 'noAudio') stage = 'failed';
  else if (lp === 'waitingStop') stage = 'waitingStop';
  else if (lp === 'outOfReach' || (lp === 'reconnecting' && lesson?.stopRequested)) stage = 'outOfReach';
  else if (lp === 'done') stage = 'uploading';
  const percent = Math.round(frac * 100);

  // transfer clock + measured rate
  const t = Date.now();
  const tr = track[recordingId] || (track[recordingId] = { startedAt: null, samples: [], rate: null });
  if (!tr.startedAt && (stage === 'receiving' || stage === 'uploading' || stage === 'outOfReach') && lp !== 'connecting') tr.startedAt = t;
  let etaSec = null;
  if (tr.startedAt && stage !== 'outOfReach' && stage !== 'received') {
    tr.samples.push([t, frac]);
    while (tr.samples.length > 2 && t - tr.samples[0][0] > 60000) tr.samples.shift();
    if (t - tr.startedAt >= SYNC_ETA_MIN_SAMPLE_MS && tr.samples.length >= 2) {
      const [t0, p0] = tr.samples[0];
      const r = (frac - p0) / Math.max(1, (t - t0) / 1000); // fraction per second
      if (r > 0) tr.rate = tr.rate == null ? r : tr.rate * 0.7 + r * 0.3;
      if (tr.rate > 0) etaSec = Math.max(0, (1 - frac) / tr.rate);
    }
  }
  const f = lesson?.files || [];
  const sizeBytes = job?.sizeBytes ?? f.reduce((n, x) => n + (x.size || 0), 0);
  return {
    stage, percent, startedAt: tr.startedAt, etaSec,
    sizeBytes, durationSec: sizeBytes ? Math.round(sizeBytes / 4000) : null,
  };
}

/** Any lesson still in phase 1 (for the home icon / Live Activity). */
export async function activeClipSync() {
  const [st, jobs] = await Promise.all([La367.getState().catch(() => null), readJobs()]);
  const rid = st?.lesson?.id || jobs.find((j) => j.stage !== 'uploaded' && j.stage !== 'deleted')?.recordingId;
  if (!rid) return null;
  const s2 = clipSyncStatus(st, jobs, rid);
  return s2.stage === 'received' ? null : { recordingId: rid, ...s2 };
}

/** "about 4 minutes left" — 10 min steps above an hour, minutes below. */
export function formatTimeLeft(etaSec, { short = false } = {}) {
  if (etaSec == null) return null;
  if (etaSec < 60) return 'Less than a minute left';
  const min = Math.ceil(etaSec / 60);
  if (min >= 60) {
    const tens = Math.ceil(min / 10) * 10;
    const h = Math.floor(tens / 60), m = tens % 60;
    return `About ${h} h${m ? ` ${m}` : ''} left`;
  }
  return short ? `About ${min} min left` : `about ${min} minute${min === 1 ? '' : 's'} left`;
}
