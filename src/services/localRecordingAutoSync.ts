// ───────────────────────────────────────────────────────────────────────
// Local-recording auto-sync orchestrator.
//
// Single source of truth for the "import DJI mic files → class_recordings"
// flow. Used by two surfaces:
//
//   1. The mic-sync flow (coach-initiated): surfaces a
//      confirmation Alert + per-file feedback.
//   2. DashboardScreen (auto-detect): silently kicks off as soon as the
//      app detects new files in the bookmarked DJI folder, with status
//      mirrored into the START CLASS button area.
//
// Confidence policy (Admin review gate):
//   - session.status === 'matched' AND match.confidence === 'high'
//       → admin_review_status = 'approved'
//       → focus points propagate automatically to the student.
//   - Anything else (greedy match, medium/low confidence, count mismatch,
//     errors) → admin_review_status = 'pending'
//       → file is STILL uploaded + transcribed, but focus points stay
//         held back on `inbetween-admin` until a human signs off.
//
// The function is intentionally callback-driven (onProgress) so the two
// surfaces can show different UX without forking the logic.
// ───────────────────────────────────────────────────────────────────────

import * as FileSystem from 'expo-file-system/legacy';
import { Directory, File } from 'expo-file-system';
import {
  purgeTmpImports,
  pickTmpDir,
  tmpCandidates,
  uriBasename,
  type PurgeFs,
  type PurgeReport,
} from './tmpPurgeCore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase/client';
import {
  parseDjiFileName,
  correctMicTimestamp,
  recordingStartsWithLesson,
  anchorFromLesson,
  anchorFromSetupTest,
  latestAnchor,
  MicClockAnchor,
  estimateWavDurationSec,
  isBareTimestampName,
  estimatePausedSec,
  matchFilesToClasses,
  groupMicFilesIntoSessions,
  matchSessionsToClasses,
  assignSessionsByDuration,
  MatchSession,
  MatchConfidence,
  MicFile,
  MicSession,
} from './localRecordingMatcher';
import * as DjiFiles from 'local-recording-files';

// ─── Types ───────────────────────────────────────────────────────────────

export interface PendingClassRow {
  id: string;
  lessonType: string | null;
  studentName: string | null;
  /** users.avatar_url — the evening reminder leads with the student's face. */
  studentAvatarUrl: string | null;
  startedAt: Date;
  endedAt: Date | null;
  durationSec: number;
  /**
   * Set when the coach answered "audio lost" on the evening reminder. Such a
   * class is STILL a matcher candidate (a file that shows up later must attach
   * to it, not land as an orphan) — it only drops out of the reminder
   * surfaces. See syncReminder.js / 20260721_sync_abandoned.sql.
   */
  abandonedAt: Date | null;
  /**
   * The server closed this class itself, hours after the app stopped talking
   * (migration 20260923): the coach never tapped Stop. `durationSec` is then
   * the moment the app died, not the end of the lesson — a floor, never the
   * real length. Such a class skips the <60s "Start/Stop misfire" filter and
   * its match is scored without trusting the duration.
   */
  durationUnknown: boolean;
}

export type AdminReviewStatus = 'approved' | 'pending';

/** One imported file (a chunk). A split recording has several, ordered. */
export interface SyncPartRef {
  fileName: string;
  relativePath: string;
  sizeBytes: number;
}

export interface SyncPair {
  classId: string;
  /**
   * Ordered parts of one continuous recording (DJI splits at ~30:50). Each
   * becomes a chunk (idx 0..N-1); the server stitches them via
   * composeTranscript. Single-file recordings have exactly one part.
   */
  parts: SyncPartRef[];
  /** DJI session index shared by the parts (first part). */
  index: number;
  startTimestamp: Date;
  confidence: MatchConfidence;
  /** Total duration across all parts. */
  actualDurationSec: number;
  /**
   * The lesson's own length, for the "your recording stopped before the
   * lesson did" check after the import. 0 when we don't know it (a class the
   * server closed — see durationUnknown), which is exactly when the gap would
   * be meaningless.
   */
  expectedDurationSec: number;
  /**
   * Seconds the recorder sat paused inside this recording (bare-timestamp
   * recorders only; 0 when none or unknown). Lets the import tell an
   * accidental pause apart from a dead battery.
   */
  pausedSec: number;
  studentName: string | null;
  /** Derived from confidence + session.status — auto-approved when sure. */
  adminReviewStatus: AdminReviewStatus;
}

/** A recording on the mic that matched no pending class (safety-net upload). */
export interface OrphanSessionRef {
  index: number;
  startTimestamp: Date;
  durationSec: number;
  parts: SyncPartRef[];
}

export interface AutoSyncResult {
  pairs: SyncPair[];
  status: MatchSession['status'] | 'no_folder' | 'no_candidates';
  totalFilesInFolder: number;
  errors: Array<{ classId: string; error: string }>;
  importedCount: number;
  /**
   * Safety net: recent recordings on the mic that couldn't be paired to a
   * pending class. Uploaded (transcoded) into `unmatched_recordings` so they
   * get OFF the mic and can be attached / troubleshot server-side without
   * recovering the physical mic from the coach.
   */
  unmatchedSessions?: OrphanSessionRef[];
  /** How many unmatched sessions were uploaded this run. */
  unmatchedUploaded?: number;
  /**
   * Recordings sitting on the mic that we refused to even consider because
   * their date lands outside every pending class's ±2-day window — i.e. the
   * mic's clock is badly off. Counted as recordings (DJI index), not files, so
   * the flow can say so instead of reporting a serene "Up to date".
   */
  unplaceableRecordings?: number;
  /**
   * Nothing on the mic fitted any waiting lesson's dates, so the mic's clock
   * is off (or changed since we last learned it): recordings were paired by
   * order and length instead, and every pairing is held for admin review.
   */
  clockOff?: boolean;
  /** True if a mic read timed out mid-import (receiver unplugged). */
  micDisconnected?: boolean;
  /** True if an upload failed for a network reason and items are held. */
  offline?: boolean;
  /**
   * Files fully prepared (copied off the mic + transcoded to m4a on disk) but
   * NOT yet uploaded because the network dropped. The provider holds these and
   * retries uploading them on reconnect — no re-copy / re-transcode needed.
   */
  offlinePending?: PreparedUpload[];
}

/** One part of a recording, already transcoded to m4a and sitting on disk. */
export interface PreparedM4aPart {
  /** Local file:// URI of the transcoded m4a in the app's cache. */
  m4aUri: string;
  /** Original DJI WAV filename (used for dedup + mic_file_names). */
  name: string;
  /** Original WAV byte size (for mic_file_size_bytes + summary). */
  sizeBytes: number;
}

/**
 * A recording that's been copied off the mic + transcoded, ready to upload.
 * Carries everything the upload step needs so it can run later (on reconnect)
 * without the mic. `kind` picks the destination: a class (pair) or the
 * unmatched safety-net table (orphan).
 */
export interface PreparedUpload {
  kind: 'pair' | 'orphan';
  /** "Recording 2/5" — for progress labels. */
  label: string;
  m4aParts: PreparedM4aPart[];
  /** Total original duration (for the completion summary). */
  durationSec: number;
  /** Total original WAV bytes (for the completion summary). */
  sizeBytes: number;
  // kind === 'pair'
  classId?: string;
  matched?: { confidence: MatchConfidence; actualDurationSec: number };
  adminReviewStatus?: AdminReviewStatus;
  // kind === 'orphan'
  session?: OrphanSessionRef;
}

export interface AutoSyncCallbacks {
  /** Called once we know how many files we'll import, before the first upload. */
  onPlanned?: (pairs: SyncPair[]) => void;
  /** Called before each pair starts uploading. idx is 0-based. */
  onPairStart?: (pair: SyncPair, idx: number, total: number) => void;
  /** Called after each pair finishes (success OR error). */
  onPairDone?: (pair: SyncPair, idx: number, total: number, err?: Error) => void;
  /**
   * Human-readable live status (copy/upload phase + byte %) for a UI label,
   * plus an optional overall 0..1 fraction across every part of every session
   * (matched pairs + unmatched uploads) to drive a progress bar.
   */
  onProgress?: (status: string, fraction?: number) => void;
  /**
   * Fires when a new recording (matched pair OR unmatched session) starts
   * importing, carrying its 1-based position across the WHOLE run and its
   * total byte size. Lets the UI show "Recording 7 of 12 · 128 MB" without
   * exposing raw DJI filenames.
   */
  onFile?: (info: { idx: number; total: number; sizeBytes: number }) => void;
}

export interface AutoSyncOptions extends AutoSyncCallbacks {
  /**
   * When true, ONLY auto-import pairs with `adminReviewStatus === 'approved'`
   * — pairs needing admin review are skipped (e.g. for the silent dashboard
   * trigger that doesn't want to upload ambiguous matches without user
   * acknowledgement). When false (default), every pair is uploaded.
   */
  onlyHighConfidence?: boolean;
  /**
   * Safety net: after importing matched pairs, also upload any recent mic
   * recording that matched NO class into `unmatched_recordings` (transcoded,
   * not transcribed). Only enabled for the foreground flow (UploadFlowModal)
   * where the coach sees a progress bar — kept off for the silent background
   * trigger to avoid surprise on-device transcoding.
   */
  uploadUnmatched?: boolean;
}

// ─── Error classification ────────────────────────────────────────────────
//
// Heuristic bucketing of a sync failure into the three UX-relevant kinds the
// v2 mic-sync flow renders distinctly. Pure string-matching (no NetInfo dep)
// — good enough to pick the right screen; the raw message is still shown.

export type SyncErrorKind = 'disconnect' | 'offline' | 'generic';

/**
 * `disconnect` — the mic's USB-C volume went away mid-import (bookmark still
 * resolves but the folder/file can't be read).
 * `offline`   — the upload leg failed for a network reason.
 * `generic`   — anything else.
 * Order matters: a read failure after unmount can superficially look generic,
 * so we test the disconnect/offline signatures first.
 */
export function classifySyncError(message?: string | null): SyncErrorKind {
  const m = (message ?? '').toLowerCase();
  if (!m) return 'generic';
  if (
    /unmount|not mounted|no such file|couldn.?t be read|couldn.?t read|no folder|folder access|e_no_folder|e_enumerate|enumerate|bookmark|resolve|volume|disconnect|nsfileread|cfurl|the file .* couldn|operation not permitted/.test(
      m,
    )
  ) {
    return 'disconnect';
  }
  if (
    /network|offline|internet|fetch failed|failed to fetch|timed ?out|timeout|enotfound|econnreset|econnrefused|unreachable|connection|could not connect|nsurlerror|socket|tls|dns|no address/.test(
      m,
    )
  ) {
    return 'offline';
  }
  return 'generic';
}

// ─── Helpers ─────────────────────────────────────────────────────────────

// WAV duration estimation lives in localRecordingMatcher.estimateWavDurationSec
// — it picks the byte rate from the filename format (DJI vs bare-timestamp
// recorder), so both mic types score correctly in the matcher.

/**
 * Count LOGICAL recordings (sessions) among raw mic-folder entries. The DJI mic
 * splits one continuous recording into multiple ~30-min parts that share an
 * index, so a raw parseable-file count over-reports (a 90-min class = 3 files =
 * 1 recording). Groups parts into sessions exactly like the sync pipeline does.
 * Used by the setup success screen so "Found N recordings" matches reality.
 */
export function countMicSessions(
  entries: Array<{ name: string; sizeBytes: number }>,
): number {
  const micFiles: MicFile[] = [];
  for (const entry of entries) {
    const meta = parseDjiFileName(entry.name);
    if (!meta) continue;
    micFiles.push({
      fileName: entry.name,
      index: meta.index,
      timestamp: meta.timestamp,
      durationSec: estimateWavDurationSec(entry.name as string, entry.sizeBytes),
      sizeBytes: entry.sizeBytes,
      uri: '',
    });
  }
  return groupMicFilesIntoSessions(micFiles).length;
}

/**
 * Minimum duration we'll consider as a "real" recording, applied
 * symmetrically to BOTH mic files AND pending class_recordings rows:
 *
 *   - Files shorter than this are filtered out at the candidates
 *     stage in planAutoSync (test recordings, accidental REC starts).
 *   - Pending classes shorter than this are filtered out in
 *     fetchPendingUploads (the coach tapped Start then Stop within a
 *     few seconds without recording anything real).
 *
 * The symmetry matters: without it, an accidental 6-second class
 * stays in the pending pool forever, inflates count, forces every
 * sync into count_mismatch → admin review. With it, both ends of the
 * matcher only see legitimate items, so 1 real class + 1 real file =
 * clean count match → auto-approved.
 *
 * 60s threshold is conservative: real coaching sessions are >30min,
 * almost never under a few min. A coach who genuinely needs a sub-60s
 * recording can still attach it via the manual picker in
 * the coach-initiated flow, which bypasses this filter.
 */
const MIN_VALID_DURATION_SEC = 60;

// Safety-net window: how recent (by mic timestamp) a file must be to be
// uploaded as an "unmatched" recording when it can't be paired. Bounds the
// net to recent failed imports rather than vacuuming the mic's whole history.
const ORPHAN_RECENCY_DAYS = 14;

// After upload, the small m4a is kept on-device for a few days as a local
// backup (the big WAV is deleted right away — its original lives on the DJI
// mic). We move it out of tmp (which iOS purges unpredictably) into this
// cache subfolder, and purgeExpiredM4aBackups() deletes anything older than
// the retention window. cacheDirectory means iOS may reclaim it sooner under
// storage pressure — that's an acceptable upper-bound-only guarantee.
const M4A_BACKUP_DIR = `${FileSystem.cacheDirectory ?? ''}dji-m4a-backup/`;
const M4A_BACKUP_RETENTION_MS = 3 * 24 * 60 * 60 * 1000; // 3 days

// Where transcoded m4a live between the PREPARE and UPLOAD phases (and while an
// upload is held waiting for the network to come back). Cache survives
// backgrounding; lost on app kill (then the file re-prepares next launch).
const PREPARE_DIR = `${FileSystem.cacheDirectory ?? ''}dji-prepared/`;
// A prepared m4a normally lives in PREPARE_DIR for seconds (until its upload
// commits and it's retired to backup) — or minutes while an offline hold
// retries. Anything older than this window is a leftover from a hard failure or
// an app kill (the in-memory hold that referenced it is gone), safe to sweep.
// Comfortably longer than any single continuous offline hold so an active
// retry's freshly-written file is never reclaimed out from under it.
const PREPARE_STALE_MS = 24 * 60 * 60 * 1000; // 1 day

// ─── tmp/ file ops: why these exist ──────────────────────────────────────
// The native module writes the copied mic WAV and the transcoded m4a into the
// app container's tmp/ (FileManager.temporaryDirectory). expo-file-system's
// LEGACY deleteAsync/moveAsync check write permission on the UNRESOLVED parent
// path `<file>/..`; outside document/cache/applicationSupport that falls
// through to FileManager.isWritableFile("<file>/.."), which is always false for
// a regular file (ENOTDIR). So every legacy delete/move of a tmp file threw —
// and each call site swallowed it — leaving every imported WAV on disk forever
// (4.5 GB on a beta coach's phone before this was found). iOS only reclaims
// tmp/ under storage pressure, so it just grows.
//
// The new File API validates the URL itself instead of a `..` parent, so it
// works in tmp as well as in cache. These two helpers are the only way this
// module should delete or move a recording file.

/** Delete a file wherever it lives. True when it's gone (or never existed). */
function deleteFileAnywhere(uri: string): boolean {
  try {
    const file = new File(uri);
    if (!file.exists) return true;
    file.delete();
    return true;
  } catch {
    return false;
  }
}

/** Move a file wherever it lives, overwriting the destination. */
function moveFileAnywhere(fromUri: string, toUri: string): boolean {
  try {
    const dest = new File(toUri);
    if (dest.exists) {
      try { dest.delete(); } catch { /* let move fail instead */ }
    }
    new File(fromUri).move(dest);
    return true;
  } catch {
    return false;
  }
}

// Where the native module stages mic copies. expo exposes no constant for the
// container's tmp/, so it is derived from the directories it does expose — see
// tmpCandidates(), which tries both and tolerates a scoped cache path.
function tmpDirCandidates(): Array<{ uri: string; from: string }> {
  return tmpCandidates(FileSystem.cacheDirectory, FileSystem.documentDirectory);
}

/**
 * The expo side of the sweep: the new File/Directory API first (it is the only
 * one whose permission check passes in tmp/), each call falling back to the
 * legacy module so one unsupported getter can't hide a leak.
 *
 * Note `name`: File has no `name` property in expo-file-system 19.0.21, so the
 * 1.8.3 sweep read `undefined` and threw out of the whole tmp-root pass on its
 * first entry. It is taken from the URI here instead.
 */
const expoPurgeFs: PurgeFs = {
  exists(dirUri) {
    try {
      return new Directory(dirUri).exists;
    } catch {
      return false;
    }
  },

  list(dirUri) {
    return new Directory(dirUri).list().map((entry) => ({
      uri: entry.uri,
      name: uriBasename(entry.uri),
      // A directory's URI carries a trailing slash — belt and braces around
      // the instanceof, which is what actually distinguishes the two.
      isFile: entry instanceof File && !entry.uri.endsWith('/'),
    }));
  },

  async modifiedAt(fileUri) {
    try {
      // New API: milliseconds since epoch.
      const ms = new File(fileUri).modificationTime;
      if (typeof ms === 'number' && Number.isFinite(ms)) return ms;
    } catch { /* fall through to legacy */ }
    try {
      // Legacy getInfoAsync has no permission check and reports SECONDS.
      const info = await FileSystem.getInfoAsync(fileUri);
      if (info.exists && typeof info.modificationTime === 'number') {
        return info.modificationTime * 1000;
      }
    } catch { /* unreadable */ }
    return null;
  },

  async size(fileUri) {
    try {
      const bytes = new File(fileUri).size;
      if (typeof bytes === 'number' && Number.isFinite(bytes) && bytes > 0) return bytes;
    } catch { /* fall through to legacy */ }
    try {
      const info = await FileSystem.getInfoAsync(fileUri);
      if (info.exists && typeof info.size === 'number') return info.size;
    } catch { /* unreadable */ }
    return null;
  },

  async remove(fileUri) {
    if (deleteFileAnywhere(fileUri)) return true;
    try {
      await FileSystem.deleteAsync(fileUri, { idempotent: true });
    } catch { /* legacy throws on tmp/ — the check below is what decides */ }
    try {
      return !new File(fileUri).exists;
    } catch {
      return false;
    }
  },
};

// Must match `inbetween-dji-import` in LocalRecordingFilesModule.swift.
const TMP_IMPORT_SUBDIR = 'inbetween-dji-import/';
// A WAV copy + transcode takes minutes at worst, and the sweep only runs at
// provider mount (nothing in flight). Two hours is far past any live file.
const TMP_LEAK_STALE_MS = 2 * 60 * 60 * 1000;

function deriveAdminReviewStatus(
  sessionStatus: MatchSession['status'],
  confidence: MatchConfidence,
): AdminReviewStatus {
  // Two layers must agree for auto-approval:
  //   1. Counts lined up exactly (1:1 chronological pairing — no greedy
  //      guesswork that could attach the wrong file).
  //   2. Duration ratio is in the tight high-confidence band (±15%).
  //
  // Anything else lands in the admin queue so a human can look before
  // focus points reach the student.
  if (sessionStatus === 'matched' && confidence === 'high') return 'approved';
  return 'pending';
}

// ─── Data fetch ──────────────────────────────────────────────────────────

export async function fetchPendingUploads(userId: string): Promise<PendingClassRow[]> {
  const { data, error } = await supabase
    .from('class_recordings')
    .select(
      'id, lesson_type, student_id, started_at, ended_at, sync_abandoned_at, meta, users:student_id(name, avatar_url)',
    )
    .eq('user_id', userId)
    .eq('local_recording_mode', true)
    .is('mic_file_name', null)
    .not('ended_at', 'is', null)
    .order('started_at', { ascending: false })
    .limit(50);

  if (error) throw error;

  return (data ?? [])
    .map((row: any) => {
      const startedAt = new Date(row.started_at);
      const endedAt = row.ended_at ? new Date(row.ended_at) : null;
      const durationSec = endedAt ? Math.round((+endedAt - +startedAt) / 1000) : 0;
      return {
        id: row.id,
        lessonType: row.lesson_type,
        studentName: row.users?.name ?? null,
        studentAvatarUrl: row.users?.avatar_url ?? null,
        startedAt,
        endedAt,
        durationSec,
        abandonedAt: row.sync_abandoned_at ? new Date(row.sync_abandoned_at) : null,
        durationUnknown: row.meta?.duration_unknown === true,
      };
    })
    // Symmetric with the file-side <60s filter in planAutoSync: a
    // class that ran for under MIN_VALID_DURATION_SEC isn't a real
    // class — coach probably tapped Start/Stop in quick succession by
    // accident. Filtering here keeps the dashboard pending count
    // clean AND keeps count-mismatch logic from being polluted by
    // ghost classes. The class row stays in the DB for forensics.
    // A class the server closed has no real length — it still taught a lesson.
    .filter((p) => p.durationUnknown || p.durationSec >= MIN_VALID_DURATION_SEC);
}

/**
 * "Audio lost" escape hatch from the evening reminder (see syncReminder.js).
 *
 * Marks classes as abandoned so the nightly push and the full-screen reminder
 * stop asking for audio that no longer exists. Deliberately NOT a delete and
 * NOT a status change: the rows stay in the matcher's candidate pool, so if
 * the file turns up on the mic later it still attaches to the right class.
 *
 * The `mic_file_name IS NULL` guard makes it a no-op on a class whose audio
 * landed between the reminder rendering and the coach tapping — we never want
 * to stamp "lost" on a recording that actually arrived.
 */
export async function abandonPendingUploads(
  recordingIds: string[],
  reason: string = 'audio_lost',
): Promise<void> {
  if (!recordingIds.length) return;
  const { error } = await supabase
    .from('class_recordings')
    .update({
      sync_abandoned_at: new Date().toISOString(),
      sync_abandoned_reason: reason,
    })
    .in('id', recordingIds)
    .is('mic_file_name', null);
  if (error) throw error;
}

const DEDUP_PAGE = 1000;

function isMissingTableError(err: any): boolean {
  const code = err?.code;
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    /relation .* does not exist|could not find the table/i.test(err?.message ?? '')
  );
}

async function fetchImportedFilenames(userId: string): Promise<Set<string>> {
  // Dedup by EXACT filename (e.g. "DJI_03_20260514_123159.WAV"), not by
  // mic_file_index. The mic's index counter restarts at 1 whenever it gets
  // reformatted, which would otherwise make every "new" file appear < the max
  // we'd already imported and get silently filtered out. The filename includes
  // a precise mic-RTC timestamp so collisions across reformats are vanishingly
  // unlikely. Failed/discarded rows are excluded so a stuck upload doesn't
  // permanently block re-syncing the same file.
  //
  // We PAGINATE (not a fixed .limit) — a coach with >500 lifetime imports would
  // otherwise get a truncated, non-deterministic dedup set and re-import the
  // filenames that fell outside the cap. A failed read throws (an empty/partial
  // Set derived from a failure would drive mass re-upload).
  const names = new Set<string>();

  for (let from = 0; ; from += DEDUP_PAGE) {
    const { data, error } = await supabase
      .from('class_recordings')
      .select('mic_file_name, meta')
      .eq('user_id', userId)
      .eq('local_recording_mode', true)
      .not('mic_file_name', 'is', null)
      .not('status', 'in', '(failed,discarded)')
      .order('id', { ascending: true })
      .range(from, from + DEDUP_PAGE - 1);
    if (error) throw error;
    const batch = (data ?? []) as any[];
    for (const r of batch) {
      if (r.mic_file_name) names.add(r.mic_file_name as string);
      // A split recording stores every part's filename in meta.mic_file_names
      // (mic_file_name only holds the first part) — collect them all.
      const partNames = r.meta?.mic_file_names;
      if (Array.isArray(partNames)) {
        for (const n of partNames) if (typeof n === 'string') names.add(n);
      }
    }
    if (batch.length < DEDUP_PAGE) break;
  }

  // Also dedup against files already uploaded via the unmatched safety net.
  // Table may not exist on older deployments — that specific error is a no-op;
  // any other error means an incomplete dedup set → throw.
  for (let from = 0; ; from += DEDUP_PAGE) {
    const { data: orphans, error: orphansError } = await supabase
      .from('unmatched_recordings')
      .select('part_filenames')
      .eq('user_id', userId)
      .neq('status', 'discarded')
      .order('id', { ascending: true })
      .range(from, from + DEDUP_PAGE - 1);
    if (orphansError) {
      if (isMissingTableError(orphansError)) break;
      throw orphansError;
    }
    const batch = (orphans ?? []) as any[];
    for (const r of batch) {
      const parts = r.part_filenames;
      if (Array.isArray(parts)) {
        for (const n of parts) if (typeof n === 'string') names.add(n);
      }
    }
    if (batch.length < DEDUP_PAGE) break;
  }

  return names;
}

// ─── Upload ──────────────────────────────────────────────────────────────

async function uploadFileToStorage(
  localUri: string,
  storagePath: string,
  onProgress?: (fraction: number) => void,
  contentType: string = 'audio/wav',
): Promise<void> {
  // Use expo-file-system's BINARY_CONTENT upload — RN fetch+blob+supabase
  // upload silently produces a 0-byte object on iOS for file:// URIs.
  // See uploadWorker.js for the legacy-pipeline analogue.
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not signed in');

  const url = `${process.env.EXPO_PUBLIC_SUPABASE_URL}/storage/v1/object/class-audio/${storagePath}`;
  const options = {
    httpMethod: 'PUT' as const,
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': contentType,
      'x-upsert': 'true',
    },
  };
  // createUploadTask streams byte progress via the callback; uploadAsync()
  // resolves the same { status, body } shape as the plain upload.
  let lastProgressAt = Date.now();
  let allBytesSentAt = 0; // when the final byte hit the wire (0 = not yet)
  let stallTimer: ReturnType<typeof setInterval> | undefined;
  const task = FileSystem.createUploadTask(url, localUri, options, (p: any) => {
    lastProgressAt = Date.now();
    const total = p?.totalBytesExpectedToSend ?? 0;
    const sent = p?.totalBytesSent ?? 0;
    if (onProgress && total > 0) {
      onProgress(Math.min(1, sent / total));
    }
    // Mark when every byte is on the wire. After this the only wait is the
    // SERVER forming its response, which the watchdog bounds with a SEPARATE,
    // longer ack timeout (not the short no-progress stall) — so a slow ack isn't
    // misread as a lost connection (false offline) while STILL capping a hung/
    // half-open socket that never acks. Fully clearing the watchdog here (an
    // earlier bug) let such a socket hang the upload — and the whole offline
    // retry loop — forever.
    if (total > 0 && sent >= total && !allBytesSentAt) {
      allBytesSentAt = Date.now();
    }
  });

  // If the connection drops MID-upload, the in-flight request does NOT error —
  // it hangs until the OS socket timeout (can be minutes), freezing the bar.
  // Two-phase watchdog, both cancel + reject with a network error so the caller
  // holds the file offline and retries once we're back online:
  //   • mid-transfer: no byte progress for UPLOAD_STALL_MS ⇒ lost connection.
  //   • after all bytes sent: bound the server-ack wait to ACK_TIMEOUT_MS.
  const UPLOAD_STALL_MS = 15_000;
  const ACK_TIMEOUT_MS = 60_000;
  const uploadPromise = task.uploadAsync();
  // Keep it handled — cancelAsync() below can make it reject after we've raced away.
  uploadPromise.catch(() => {});
  const stallGuard = new Promise<never>((_, reject) => {
    stallTimer = setInterval(() => {
      const now = Date.now();
      const stalled = allBytesSentAt
        ? now - allBytesSentAt > ACK_TIMEOUT_MS
        : now - lastProgressAt > UPLOAD_STALL_MS;
      if (stalled) {
        try { task.cancelAsync?.(); } catch {}
        reject(new Error('E_UPLOAD_STALL: network stalled mid-upload — connection lost'));
      }
    }, 3000);
  });

  try {
    const upRes = await Promise.race([uploadPromise, stallGuard]);
    if (!upRes || upRes.status < 200 || upRes.status >= 300) {
      const body = upRes?.body ?? '';
      // Storage refused the object for its size. It arrives as an HTTP 400
      // carrying a 413 body, and the raw JSON means nothing to a coach — say
      // what happened and what it means for their recording, which is still
      // sitting untouched on the mic. (Seen 2026-09-23: every full 30:50 mic
      // part transcodes to ~52.3 MB against a 50 MiB bucket ceiling, so the
      // longest ones tipped over. The ceiling is now 200 MB.)
      if (upRes?.status === 413 || /entitytoolarge|maximum allowed size|payload too large/i.test(body)) {
        throw new Error(
          'E_TOO_LARGE: this recording is too large for the server to accept. It stays on the mic — nothing is lost.',
        );
      }
      throw new Error(`Storage upload ${upRes?.status}: ${body.slice(0, 200)}`);
    }
  } finally {
    if (stallTimer) clearInterval(stallTimer);
  }
}

/**
 * Attach one continuous recording — possibly split across several DJI files —
 * to a pending class. Each part is uploaded as an ordered chunk (0.wav,
 * 1.wav, …) and `expected_chunks` is set to the part count, so finalize-class
 * + the AssemblyAI webhook transcribe every part and composeTranscript
 * stitches them into one timeline. A single-file recording is just the
 * one-part case.
 */
export async function attachSessionToClass(args: {
  classId: string;
  userId: string;
  /** Ordered parts (chunk 0..N-1). */
  parts: Array<{ uri: string; name: string; size: number }>;
  matched: { confidence: MatchConfidence; actualDurationSec: number };
  adminReviewStatus: AdminReviewStatus;
  /** Per-part progress: (1-based index, total, 0..1 fraction, phase). */
  onUploadProgress?: (
    partIndex: number,
    partCount: number,
    fraction: number,
    phase?: 'compressing' | 'uploading',
  ) => void;
}): Promise<void> {
  const { classId, userId, parts, matched, adminReviewStatus, onUploadProgress } = args;
  if (parts.length === 0) throw new Error('attachSessionToClass: no parts to upload');

  // Compress each part on-device, then upload it as its own chunk, in order.
  for (let idx = 0; idx < parts.length; idx++) {
    // DJI WAV parts are ~266 MB — over Supabase's 50 MB free-tier cap and
    // heavy on mobile. Transcode to AAC/m4a (~10-30 MB) before upload;
    // AssemblyAI transcribes m4a identically (same format as the live path).
    onUploadProgress?.(idx + 1, parts.length, 0, 'compressing');
    const m4aUri = await DjiFiles.transcodeToM4A(parts[idx].uri);
    const storagePath = `${userId}/${classId}/${idx}.m4a`;
    await uploadFileToStorage(
      m4aUri,
      storagePath,
      (frac) => onUploadProgress?.(idx + 1, parts.length, frac, 'uploading'),
      'audio/mp4',
    );
    const { error: chunkErr } = await supabase
      .from('class_recording_chunks')
      .upsert({
        recording_id: classId,
        idx,
        storage_path: storagePath,
        status: 'uploaded',
      });
    if (chunkErr) throw chunkErr;

    // Delete the WAV right away — it's huge and disposable (a cache copy of a
    // file that still lives on the DJI mic, the real backup).
    deleteFileAnywhere(parts[idx].uri);
    // Keep the small m4a on-device as a short-lived local backup: move it out
    // of tmp into the cache backup folder; purgeExpiredM4aBackups() deletes it
    // after the retention window. Best-effort — if the move fails it stays in
    // tmp, where purgeLeakedTmpImports() picks it up at the next mount.
    try { await FileSystem.makeDirectoryAsync(M4A_BACKUP_DIR, { intermediates: true }); } catch {}
    moveFileAnywhere(m4aUri, `${M4A_BACKUP_DIR}${classId}_${idx}.m4a`);
  }

  // Drop any stale chunk rows left by an earlier, LARGER import of this class.
  // Chunks are keyed by (recording_id, idx) and only ever upserted, never
  // deleted, while expected_chunks is re-set to the current part count. If a
  // re-import produces fewer parts, a leftover higher-idx chunk would otherwise
  // survive — and finalize gates on chunk COUNT, not idx completeness — so a
  // stale part could be transcribed into the final transcript.
  {
    const { error: pruneErr } = await supabase
      .from('class_recording_chunks')
      .delete()
      .eq('recording_id', classId)
      .gte('idx', parts.length);
    if (pruneErr) throw pruneErr;
  }

  const first = parts[0];
  const djiMeta = parseDjiFileName(first.name);
  const totalSizeBytes = parts.reduce((sum, p) => sum + (p.size || 0), 0);
  const partNames = parts.map((p) => p.name);

  // Preserve the existing meta (event log) while recording every part's
  // filename for dedup — fetchImportedFilenames reads meta.mic_file_names.
  const { data: existing } = await supabase
    .from('class_recordings')
    .select('meta')
    .eq('id', classId)
    .maybeSingle();
  const mergedMeta = { ...((existing?.meta as Record<string, unknown>) ?? {}), mic_file_names: partNames };

  const { error: updErr } = await supabase
    .from('class_recordings')
    .update({
      status: 'ready',
      expected_chunks: parts.length,
      audio_folder: `${userId}/${classId}/`,
      last_heartbeat_at: new Date().toISOString(),
      // mic_file_name holds the first part (back-compat / display); the full
      // list lives in meta.mic_file_names.
      mic_file_name: first.name,
      mic_file_index: djiMeta?.index ?? null,
      mic_file_timestamp: djiMeta?.timestamp?.toISOString() ?? null,
      mic_file_duration_sec: matched.actualDurationSec,
      mic_file_size_bytes: totalSizeBytes,
      file_imported_at: new Date().toISOString(),
      match_confidence: matched.confidence,
      admin_review_status: adminReviewStatus,
      // If we auto-approved, also stamp the timestamp so the admin
      // dashboard can show "auto-approved at …" alongside human-approved.
      admin_reviewed_at: adminReviewStatus === 'approved'
        ? new Date().toISOString()
        : null,
      meta: mergedMeta,
    })
    .eq('id', classId);
  if (updErr) throw updErr;

  // Best-effort kick of finalize-class. The cron picks up stragglers.
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const url = `${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/finalize-class`;
    fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session?.access_token ?? ''}`,
      },
      body: JSON.stringify({ recording_id: classId }),
    }).catch(() => {});
  } catch {
    /* finalize-class is fire-and-forget */
  }
}

/**
 * Single-file convenience wrapper around attachSessionToClass. Kept for the
 * manual single-pick path and any caller that already has one file.
 */
export async function attachFileToClass(args: {
  classId: string;
  userId: string;
  file: { uri: string; name: string; size: number };
  matched: { confidence: MatchConfidence; actualDurationSec: number };
  adminReviewStatus: AdminReviewStatus;
}): Promise<void> {
  const { classId, userId, file, matched, adminReviewStatus } = args;
  return attachSessionToClass({ classId, userId, parts: [file], matched, adminReviewStatus });
}

/**
 * Sweep the on-device m4a backup folder, deleting any file older than the
 * retention window (3 days). The uploaded audio already lives in Supabase
 * Storage, so these are pure local backups — safe to drop once stale. Call
 * this on a surface the coach opens regularly (the upload screen). No-ops if
 * the folder doesn't exist yet. Best-effort: never throws.
 */
export async function purgeExpiredM4aBackups(): Promise<void> {
  try {
    const info = await FileSystem.getInfoAsync(M4A_BACKUP_DIR);
    if (!info.exists) return;
    const names = await FileSystem.readDirectoryAsync(M4A_BACKUP_DIR);
    const now = Date.now();
    for (const name of names) {
      const path = `${M4A_BACKUP_DIR}${name}`;
      try {
        const fi = await FileSystem.getInfoAsync(path);
        // expo-file-system reports modificationTime in seconds since epoch.
        const ageMs = fi.exists && fi.modificationTime
          ? now - fi.modificationTime * 1000
          : Infinity;
        if (ageMs > M4A_BACKUP_RETENTION_MS) {
          await FileSystem.deleteAsync(path, { idempotent: true });
        }
      } catch { /* skip this file */ }
    }
  } catch { /* best-effort */ }
}

/**
 * Sweep the PREPARE_DIR staging folder. Prepared m4a are retired to the backup
 * folder on a successful upload; any file left here past PREPARE_STALE_MS is a
 * leftover from a hard failure, a failed retire-move, or an app kill (the
 * in-memory offline hold that referenced it no longer exists), so it will never
 * be uploaded and is safe to delete. Best-effort: never throws. Call alongside
 * purgeExpiredM4aBackups() on a surface the coach opens regularly.
 */
export async function purgeExpiredPreparedFiles(): Promise<void> {
  try {
    const info = await FileSystem.getInfoAsync(PREPARE_DIR);
    if (!info.exists) return;
    const names = await FileSystem.readDirectoryAsync(PREPARE_DIR);
    const now = Date.now();
    for (const name of names) {
      const path = `${PREPARE_DIR}${name}`;
      try {
        const fi = await FileSystem.getInfoAsync(path);
        const ageMs = fi.exists && fi.modificationTime
          ? now - fi.modificationTime * 1000
          : Infinity;
        if (ageMs > PREPARE_STALE_MS) {
          await FileSystem.deleteAsync(path, { idempotent: true });
        }
      } catch { /* skip this file */ }
    }
  } catch { /* best-effort */ }
}

/**
 * Sweep the mic-import staging files the legacy delete/move silently failed to
 * clean (see the tmp/ note above): the copied WAV (and any .part) under
 * tmp/inbetween-dji-import/, plus the transcoded m4a AVAssetExportSession
 * writes under a UUID name in the tmp ROOT. Both are post-upload leftovers —
 * the WAV's original still lives on the mic, the m4a is already in Supabase
 * Storage. Call at provider mount alongside the other two sweeps, where
 * nothing is in flight. Best-effort: never throws.
 */
export async function purgeLeakedTmpImports(): Promise<PurgeReport> {
  return purgeTmpImports(expoPurgeFs, tmpDirCandidates(), {
    subdir: TMP_IMPORT_SUBDIR,
    staleMs: TMP_LEAK_STALE_MS,
    nowMs: Date.now(),
  });
}

/**
 * Measure the directories the app can fill up, for the diagnostic line.
 *
 * `Directory.size` is a recursive byte count, so this is one native call per
 * root rather than a walk. Read-only: it deletes nothing. It exists because
 * the tmp/ sweep can only report on tmp/ — if a coach's app is still
 * gigabytes after a clean sweep, this says where they are instead of leaving
 * us to guess (documentDirectory's per-class recording folders, in
 * particular, are never cleaned up by anything today).
 */
export async function measureStorage(): Promise<string> {
  const mb = (bytes: number | null | undefined) =>
    typeof bytes === 'number' && Number.isFinite(bytes) ? Math.round(bytes / 1048576) : -1;

  const sizeOf = (uri: string | null | undefined): number | null => {
    if (!uri) return null;
    try {
      const dir = new Directory(uri);
      return dir.exists ? dir.size : 0;
    } catch {
      return null;
    }
  };

  const doc = FileSystem.documentDirectory;
  const tmp = (await pickTmpDir(tmpDirCandidates(), (uri) => {
    try {
      return new Directory(uri).exists;
    } catch {
      return false;
    }
  }))?.uri;

  // The per-class folders the phone recorder writes, which nothing purges.
  let coachClass = 0;
  try {
    if (doc) {
      for (const entry of new Directory(doc).list()) {
        if (!uriBasename(entry.uri).startsWith('coach-class-')) continue;
        const bytes = sizeOf(entry.uri);
        if (bytes) coachClass += bytes;
      }
    }
  } catch { /* best-effort */ }

  return [
    `doc=${mb(sizeOf(doc))}mb`,
    `cache=${mb(sizeOf(FileSystem.cacheDirectory))}mb`,
    `tmp=${mb(sizeOf(tmp))}mb`,
    `classdirs=${mb(coachClass)}mb`,
  ].join(' ');
}

// ─── Orphan → class reconciliation ───────────────────────────────────────
// An orphan (unmatched_recordings) is created when a mic file matched no PENDING
// class at sync time; its filenames then enter the dedup set, so if the class
// appears LATER (coach synced before ending it), the mic file can never re-match
// and the class stays pending forever, focus points never released. This
// resolves that by matching an already-uploaded orphan to a pending class on
// duration + date and ATTACHING it (chunks point at the orphan's m4a — no
// re-upload). Always admin_review_status='pending' — a duration match with no
// mic re-read is a guess, so a human confirms before focus points go live.

async function kickFinalizeClass(classId: string): Promise<void> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const url = `${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/finalize-class`;
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
      body: JSON.stringify({ recording_id: classId }),
    }).catch(() => {});
  } catch { /* fire-and-forget */ }
}

// Idempotent orphan write: upsert on the natural key so a lost-ACK retry is a
// no-op, not a duplicate row. If the unique constraint isn't present yet (a
// client OTA that landed before the migration), Postgres raises 42P10 on the
// ON CONFLICT — fall back to a plain insert so the recording still gets off the
// mic (a rare duplicate beats a stuck upload). Once the migration is live the
// upsert path dedups as intended.
async function insertOrphanRow(row: Record<string, unknown>): Promise<void> {
  const { error } = await supabase.from('unmatched_recordings').upsert(row, {
    onConflict: 'user_id,dji_index,mic_timestamp',
    ignoreDuplicates: true,
  });
  if (!error) return;
  if ((error as any).code === '42P10') {
    const { error: insErr } = await supabase.from('unmatched_recordings').insert(row);
    if (insErr) throw insErr;
    return;
  }
  throw error;
}

async function attachOrphanToClass(
  _userId: string,
  cls: PendingClassRow,
  orphan: any,
): Promise<boolean> {
  // The attach touches 3 tables (chunks, class, orphan) and must be ATOMIC +
  // concurrency-safe against a racing mic-match or a second device. Doing it as
  // separate client statements is neither (an earlier client-side version left
  // a class pointing at the wrong orphan's audio when a guard failed AFTER the
  // chunk delete). Delegate the whole thing to a single transactional RPC with
  // row locks: it re-checks the orphan is still 'uploaded' and the class is
  // still pending (mic_file_name IS NULL) under lock and rolls the entire
  // transaction back otherwise — so no partial/wrong-audio state is possible.
  const { data, error } = await supabase.rpc('reconcile_attach_orphan', {
    p_orphan_id: orphan.id,
    p_class_id: cls.id,
  });
  if (error) throw error;
  if (data !== true) return false; // orphan already claimed / class no longer pending
  await kickFinalizeClass(cls.id);
  return true;
}

/**
 * Attach already-uploaded orphans to pending classes they plausibly belong to.
 * Returns the set of class IDs that got an orphan attached (the caller drops
 * them from the working set so they're not also matched against the mic).
 */
async function reconcileOrphansToClasses(
  userId: string,
  pendingClasses: PendingClassRow[],
): Promise<Set<string>> {
  const reconciled = new Set<string>();
  if (pendingClasses.length === 0) return reconciled;

  const { data: orphans, error } = await supabase
    .from('unmatched_recordings')
    .select('id, dji_index, mic_timestamp, duration_sec, size_bytes, part_filenames, storage_paths')
    .eq('user_id', userId)
    .eq('status', 'uploaded');
  if (error) {
    if (isMissingTableError(error)) return reconciled;
    throw error;
  }
  if (!orphans || orphans.length === 0) return reconciled;

  const DAY_MS = 24 * 60 * 60 * 1000;
  const RECONCILE_DATE_TOLERANCE_DAYS = 2; // same window planAutoSync admits files by
  const used = new Set<string>();
  // Oldest class first — deterministic, and pairs the earliest orphan to the
  // earliest class when several are duration-close.
  const classes = [...pendingClasses].sort((a, b) => +a.startedAt - +b.startedAt);
  for (const cls of classes) {
    const expected = cls.durationUnknown ? 0 : cls.durationSec;
    let best: any = null;
    let bestScore = Infinity;
    for (const o of orphans) {
      if (used.has(o.id)) continue;
      if (!o.duration_sec || !o.mic_timestamp) continue;
      if (!Array.isArray(o.storage_paths) || o.storage_paths.length === 0) continue;
      let score: number;
      if (cls.durationUnknown) {
        // A lesson the coach never stopped has no length to compare, only its
        // start. The orphan's stamp is on the real clock (the mic's offset is
        // corrected before upload), so a recording that began with the lesson
        // is that lesson's. Typically: synced while the lesson was still open,
        // so the file went up as an orphan, then the lesson was closed.
        const start = new Date(o.mic_timestamp);
        if (!recordingStartsWithLesson(start, cls.startedAt)) continue;
        score = Math.abs(+start - +cls.startedAt);
      } else {
        if (!expected) continue;
        const ratio = o.duration_sec / expected;
        if (ratio < 0.5 || ratio > 1.5) continue; // ±50% (matcher's medium band)
        const oDay = Math.floor(Date.parse(o.mic_timestamp) / DAY_MS);
        const cDay = Math.floor(+cls.startedAt / DAY_MS);
        if (Math.abs(oDay - cDay) > RECONCILE_DATE_TOLERANCE_DAYS) continue;
        score = Math.abs(ratio - 1);
      }
      if (score < bestScore) { bestScore = score; best = o; }
    }
    if (!best) continue;
    // Reserve this orphan for the rest of THIS run regardless of outcome — a
    // lost claim or a failed attach shouldn't let the same orphan be tried for
    // another class in the same pass; the next run re-evaluates from fresh DB
    // state (a reverted claim is back to 'uploaded' and re-selectable then).
    used.add(best.id);
    try {
      const attached = await attachOrphanToClass(userId, cls, best);
      if (attached) reconciled.add(cls.id);
    } catch (err) {
      console.warn('[autoSync] orphan reconcile failed for class', cls.id, err);
    }
  }
  return reconciled;
}

// ─── Lessons the coach never stopped ─────────────────────────────────────
// The server closes them after six hours without a sign of life (migration
// 20260923). A sync can know sooner: a recording on the mic that began with
// the lesson means the lesson is over. Closed the same way — the end is when
// that recording stopped, and the length stays unknown for matching, so the
// pairing lands in admin review.

const NEVER_STOPPED_MIN_AGE_MS = 10 * 60 * 1000;
const NEVER_STOPPED_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

async function closeNeverStoppedLessons(
  userId: string,
  sessions: MicSession[],
  knownIds: Set<string>,
): Promise<PendingClassRow[]> {
  if (sessions.length === 0) return [];
  const now = Date.now();
  const { data, error } = await supabase
    .from('class_recordings')
    .select('id, lesson_type, started_at, meta, users:student_id(name, avatar_url)')
    .eq('user_id', userId)
    .eq('local_recording_mode', true)
    .eq('status', 'recording')
    .is('ended_at', null)
    .is('mic_file_name', null)
    .gt('started_at', new Date(now - NEVER_STOPPED_MAX_AGE_MS).toISOString())
    .lt('started_at', new Date(now - NEVER_STOPPED_MIN_AGE_MS).toISOString())
    .order('started_at', { ascending: true })
    .limit(20);
  if (error) throw error;

  const closed: PendingClassRow[] = [];
  const used = new Set<MicSession>();
  for (const row of (data ?? []) as any[]) {
    if (knownIds.has(row.id)) continue;
    const startedAt = new Date(row.started_at);
    let session: MicSession | null = null;
    for (const s of sessions) {
      if (used.has(s) || !recordingStartsWithLesson(s.startTimestamp, startedAt)) continue;
      if (!session || Math.abs(+s.startTimestamp - +startedAt) < Math.abs(+session.startTimestamp - +startedAt)) {
        session = s;
      }
    }
    if (!session) continue;
    used.add(session);
    const endedAt = new Date(Math.max(+startedAt, +session.startTimestamp + session.durationSec * 1000));
    const { error: upErr } = await supabase
      .from('class_recordings')
      .update({
        ended_at: endedAt.toISOString(),
        meta: {
          ...(row.meta ?? {}),
          auto_closed_at: new Date().toISOString(),
          auto_closed_reason: 'closed at sync: never stopped, its recording was on the mic',
          duration_unknown: true,
        },
      })
      .eq('id', row.id)
      .eq('status', 'recording')
      .is('ended_at', null)
      .is('mic_file_name', null);
    if (upErr) {
      console.warn('[autoSync] could not close never-stopped lesson', row.id, upErr.message);
      continue;
    }
    closed.push({
      id: row.id,
      lessonType: row.lesson_type,
      studentName: row.users?.name ?? null,
      studentAvatarUrl: row.users?.avatar_url ?? null,
      startedAt,
      endedAt,
      durationSec: Math.round((+endedAt - +startedAt) / 1000),
      abandonedAt: null,
      durationUnknown: true,
    });
  }
  return closed;
}

// ─── Planning: figure out what to import without uploading yet ──────────

/**
 * Inspect the mic folder + DB state and return the proposed import pairs.
 * Does NOT upload anything — caller decides whether to proceed.
 *
 * Returns status === 'no_folder' if the folder bookmark isn't granted
 * (caller should kick off pickFolder via DjiFiles directly).
 */
// ─── The mic's clock ─────────────────────────────────────────────────────
// How far off the mic's clock is (see "The mic's clock" in
// localRecordingMatcher). The setup test's anchor lives on the phone; lesson
// anchors are read back from the lessons themselves — a trusted lesson's first
// file name and its start are both already stored, so nothing new is kept.

const SETUP_ANCHOR_KEY = 'micClockAnchor.v1:';

/** From the setup wizard: the test just recorded, read off the mic. */
export async function saveSetupClockAnchor(
  userId: string,
  entries: Array<{ name: string; sizeBytes: number }>,
  recordedAt: number,
): Promise<MicClockAnchor | null> {
  const anchor = anchorFromSetupTest(entries, recordedAt);
  if (!anchor) return null;
  try {
    await AsyncStorage.setItem(SETUP_ANCHOR_KEY + userId, JSON.stringify(anchor));
  } catch {}
  return anchor;
}

/** mic time − real time for this coach's mic, in ms (0 when unknown). */
export async function fetchMicClockOffsetMs(userId: string): Promise<number> {
  let setup: MicClockAnchor | null = null;
  try {
    const raw = await AsyncStorage.getItem(SETUP_ANCHOR_KEY + userId);
    setup = raw ? JSON.parse(raw) : null;
  } catch {}

  let lesson: MicClockAnchor | null = null;
  try {
    // The latest lesson whose audio was trusted: auto-approved, or confirmed
    // by the admin (which is how a clock change gets learned).
    const { data } = await supabase
      .from('class_recordings')
      .select('mic_file_name, started_at')
      .eq('user_id', userId)
      .eq('local_recording_mode', true)
      .eq('admin_review_status', 'approved')
      .not('mic_file_name', 'is', null)
      .order('started_at', { ascending: false })
      .limit(1);
    const r = data?.[0];
    if (r?.mic_file_name && r.started_at) {
      const startedAt = new Date(r.started_at);
      lesson = anchorFromLesson(r.mic_file_name, startedAt, +startedAt);
    }
  } catch {}

  return latestAnchor([setup, lesson])?.offsetMs ?? 0;
}

export async function planAutoSync(
  userId: string,
  pendingClasses: PendingClassRow[],
): Promise<AutoSyncResult> {
  if (!DjiFiles.hasFolder()) {
    return {
      pairs: [],
      status: 'no_folder',
      totalFilesInFolder: 0,
      errors: [],
      importedCount: 0,
    };
  }

  // First resolve any already-uploaded orphans to these pending classes (reuse
  // the audio, no re-upload). Reconciled classes drop out of the working set so
  // a mic file can't ALSO get matched to a class we just attached an orphan to.
  let reconciledIds = new Set<string>();
  try {
    reconciledIds = await reconcileOrphansToClasses(userId, pendingClasses);
  } catch (err) {
    console.warn('[autoSync] orphan reconciliation failed (non-fatal):', err);
  }
  const workingClasses: PendingClassRow[] = pendingClasses.filter((p) => !reconciledIds.has(p.id));

  const allEntries = await DjiFiles.listFiles();
  const importedFilenames = await fetchImportedFilenames(userId);

  // Mic-as-queue sweep: any file already durably uploaded (its name is in the
  // imported set, which is only written AFTER every chunk landed in Supabase
  // Storage) is deleted from the mic. This is the single cleanup path — it
  // retro-cleans files uploaded before this feature existed, and catches
  // whatever an earlier run couldn't delete (offline hold, mic unplugged,
  // builds predating the native deleteFile, where it's a safe no-op).
  // Best-effort: a leftover is invisible to matching anyway (name dedup).
  if (DjiFiles.canDeleteFiles?.()) {
    for (const entry of allEntries as any[]) {
      if (!importedFilenames.has(entry.name)) continue;
      if (!parseDjiFileName(entry.name)) continue; // only touch files we manage
      try {
        await DjiFiles.deleteFile(entry.relativePath ?? entry.name);
      } catch (err: any) {
        console.warn('[autoSync] mic cleanup failed for', entry.name, err?.message ?? err);
      }
    }
  }

  // File times are put on the real clock first: the mic's own stamp minus how
  // far off we learned its clock is (0 until we know — see fetchMicClockOffsetMs).
  // Already-imported files are skipped (dedup by exact filename — the index
  // counter restarts on reformat). NOTE: we do NOT drop short files here — a
  // split recording can end in a short tail part (e.g. a 28s 3rd chunk of a
  // 62-min class) that must stay with its session. The <60s filter is applied
  // per SESSION below.
  const offsetMs = await fetchMicClockOffsetMs(userId);
  type Candidate = { entry: any; timestamp: Date; index: number; bare: boolean };
  const fileCandidates: Candidate[] = [];
  for (const entry of allEntries as any[]) {
    const meta = parseDjiFileName(entry.name);
    if (!meta) continue;
    if (importedFilenames.has(entry.name)) continue;
    const bare = isBareTimestampName(entry.name);
    const timestamp = bare ? meta.timestamp : correctMicTimestamp(meta.timestamp, offsetMs);
    fileCandidates.push({ entry, timestamp, index: meta.index, bare });
  }

  // name→relativePath (what DjiFiles.copyFileToCache needs; MicFile itself
  // doesn't carry it).
  const relPathByName = new Map<string, string>();
  // Stitch split parts into continuous recording sessions, then drop
  // sessions too short to be a real class (symmetric with the pending-class
  // <60s filter — the short tail part survives because we sum the session).
  const sessionsOf = (list: Candidate[]): MicSession[] => groupMicFilesIntoSessions(
    list.map(({ entry, timestamp, index }): MicFile => {
      relPathByName.set(entry.name as string, (entry.relativePath ?? entry.name) as string);
      return {
        fileName: entry.name as string,
        index,
        timestamp,
        durationSec: estimateWavDurationSec(entry.name as string, entry.sizeBytes),
        sizeBytes: entry.sizeBytes as number,
        uri: '',
        pausedSec: estimatePausedSec(entry.name, entry.sizeBytes, entry.modificationDate) ?? 0,
      };
    }),
  ).filter((s) => s.durationSec >= MIN_VALID_DURATION_SEC);

  // A lesson the coach never stopped is still open, so it isn't waiting for
  // audio yet — its recording would go up as an orphan. When a recording on
  // the mic began with it, the lesson is over (the mic only reaches the phone
  // once it has stopped recording): close it here and give it that recording.
  // Bare-timestamp recorders are left out — their clock can't place anything.
  try {
    const closed = await closeNeverStoppedLessons(
      userId,
      sessionsOf(fileCandidates.filter((c) => !c.bare)),
      new Set(pendingClasses.map((p) => p.id)),
    );
    workingClasses.push(...closed);
  } catch (err) {
    console.warn('[autoSync] closing never-stopped lessons failed (non-fatal):', err);
  }

  // Acceptable file dates: each pending class's date ± a couple of days.
  // The DJI mic's RTC is frequently unset/wrong (we've seen it a full day
  // off), and parseDjiFileName builds the timestamp in local time, so a tz
  // shift can nudge the UTC date by one. Chronological ORDER still drives
  // the real matching — this window only excludes ancient files on the mic,
  // while tolerating the clock drift that used to surface as "No new
  // recordings" even though the right files were sitting right there.
  const DATE_TOLERANCE_DAYS = 2;
  const acceptableDates = new Set<string>();
  for (const p of workingClasses) {
    const base = new Date(Date.UTC(
      p.startedAt.getUTCFullYear(),
      p.startedAt.getUTCMonth(),
      p.startedAt.getUTCDate(),
    ));
    for (let d = -DATE_TOLERANCE_DAYS; d <= DATE_TOLERANCE_DAYS; d++) {
      const dt = new Date(base);
      dt.setUTCDate(dt.getUTCDate() + d);
      acceptableDates.add(dt.toISOString().slice(0, 10));
    }
  }

  // Bare-timestamp recorders skip the date window: their RTC can be months
  // off (resets when the battery drains), so absolute dates are noise. The
  // mic-as-queue sweep above keeps their folder to pending-only, and the
  // per-session <60s filter + chronological ORDER still guard the matching.
  const inWindow: Candidate[] = [];
  const outOfWindow: Candidate[] = [];
  for (const c of fileCandidates) {
    if (!c.bare && !acceptableDates.has(c.timestamp.toISOString().slice(0, 10))) outOfWindow.push(c);
    else inWindow.push(c);
  }

  let sessions = sessionsOf(inWindow);
  // Recordings the date window throws out — the coach is told about these
  // rather than left with "Up to date" while their audio sits on the mic.
  const unplaceable = sessionsOf(outOfWindow).length;

  // Lessons are waiting and the mic holds recordings of a lesson's length, but
  // not one fits their dates: the mic's clock is off — never set, reset by a
  // flat battery, or changed since we last learned it. The mic only holds what
  // hasn't been imported (the sweep above deletes the rest), so pair them by
  // order and length anyway — the most plausible guess — and hold every
  // pairing for the admin. A confirmed pairing becomes the anchor the next
  // sync corrects with, so the clock is relearned after one review.
  let clockOff = false;
  if (sessions.length === 0 && unplaceable > 0 && workingClasses.length > 0) {
    clockOff = true;
    sessions = sessionsOf([...inWindow, ...outOfWindow]);
  }

  if (sessions.length === 0) {
    return {
      pairs: [],
      status: 'no_candidates',
      totalFilesInFolder: allEntries.length,
      unplaceableRecordings: unplaceable,
      errors: [],
      importedCount: 0,
    };
  }

  const classesForMatcher = workingClasses.map((p) => ({
    id: p.id,
    startedAt: p.startedAt,
    // A class the coach never stopped was closed by the server at its last
    // heartbeat (migration 20260923), so its ended_at is NOT the end of the
    // lesson. Hand the matcher a null rather than a length we don't know: it
    // then pairs by chronological position and flags the match for review,
    // instead of rejecting the real file for being "far from expected".
    endedAt: p.durationUnknown ? null : p.endedAt,
    studentName: p.studentName,
  }));

  const sessionToParts = (session: MicSession): SyncPartRef[] =>
    session.parts.map((p) => ({
      fileName: p.fileName,
      relativePath: relPathByName.get(p.fileName) ?? p.fileName,
      sizeBytes: p.sizeBytes,
    }));

  // Resolve match pairs. Two paths:
  //   - status === 'matched': trust the 1:1 chronological pairing
  //   - status === 'count_mismatch': greedy duration scoring (no wall-clock
  //     gate — RTC drift makes absolute time unreliable). Always lands in
  //     admin review since the pairing decision was made under uncertainty.
  const result = matchSessionsToClasses(classesForMatcher, sessions);
  const pairs: SyncPair[] = [];

  if (result.status === 'matched') {
    for (const m of result.matches) {
      const cls = workingClasses.find((p) => p.id === m.class.id);
      // Paired without dates: a length that doesn't fit is no guess at all, and
      // a length that does still goes to the admin.
      if (clockOff && m.confidence === 'low') continue;
      let adminReviewStatus = deriveAdminReviewStatus(result.status, m.confidence);
      if (clockOff) adminReviewStatus = 'pending';
      // Auto-approval ALSO requires the paired file's date to be plausibly near
      // the class date. Equal session/class counts force a positional 1:1
      // pairing even when the sets are actually mis-aligned — a class with no
      // file plus a stray orphan gives equal counts, and a duration coincidence
      // would otherwise auto-release focus points to the WRONG student. We reuse
      // the SAME ±DATE_TOLERANCE_DAYS *calendar-date* window the candidate gate
      // admits files by, so a legitimate high-RTC-drift match that was admitted
      // is never over-held — only a pair whose date lands outside that window
      // (a genuine mis-alignment) drops to admin review instead of auto-approve.
      if (adminReviewStatus === 'approved' && cls?.startedAt) {
        const DAY_MS = 24 * 60 * 60 * 1000;
        const utcDay = (d: Date) =>
          Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / DAY_MS);
        const dayGap = Math.abs(utcDay(m.session.startTimestamp) - utcDay(cls.startedAt));
        if (!(dayGap <= DATE_TOLERANCE_DAYS)) {
          adminReviewStatus = 'pending';
        }
      }
      pairs.push({
        classId: m.class.id,
        parts: sessionToParts(m.session),
        index: m.session.index,
        startTimestamp: m.session.startTimestamp,
        confidence: m.confidence,
        actualDurationSec: m.actualDurationSec,
        expectedDurationSec: m.expectedDurationSec,
        pausedSec: m.session.pausedSec ?? 0,
        studentName: cls?.studentName ?? null,
        adminReviewStatus,
      });
    }
  } else if (result.status === 'count_mismatch') {
    // Different number of sessions vs classes: assign each class the
    // closest-duration session (absolute wall-clock ignored — DJI RTC drift
    // makes timestamps unreliable). The pure, unit-tested selection logic and
    // its rationale live in assignSessionsByDuration.
    for (const { class: cls, session } of assignSessionsByDuration(classesForMatcher, sessions)) {
      const scored = matchSessionsToClasses([cls], [session]);
      const m = scored.matches[0];
      if (!m) continue;
      if (clockOff && m.confidence === 'low') continue;
      const pendingRow = workingClasses.find((p) => p.id === cls.id);
      pairs.push({
        classId: cls.id,
        parts: sessionToParts(session),
        index: session.index,
        startTimestamp: session.startTimestamp,
        confidence: m.confidence,
        actualDurationSec: m.actualDurationSec,
        expectedDurationSec: m.expectedDurationSec,
        pausedSec: session.pausedSec ?? 0,
        studentName: pendingRow?.studentName ?? null,
        // count_mismatch path is always pending review — the pairing was a guess.
        adminReviewStatus: 'pending',
      });
    }
  }

  return {
    pairs,
    status: result.status,
    totalFilesInFolder: allEntries.length,
    // In clock-off mode the "unplaceable" recordings are the ones placed —
    // unless their lengths matched no lesson either.
    unplaceableRecordings: clockOff && pairs.length > 0 ? 0 : unplaceable,
    clockOff,
    errors: [],
    importedCount: 0,
  };
}

// ─── Safety net: unmatched recordings ────────────────────────────────────

/**
 * Find recent (≤ ORPHAN_RECENCY_DAYS) DJI recordings on the mic that aren't
 * already imported (as a class chunk or a prior unmatched upload) and aren't
 * in `excludeFilenames` (files about to be imported as matched pairs this
 * run). Grouped into sessions (split parts stitched) and filtered to
 * ≥ MIN_VALID_DURATION_SEC. These are the "couldn't pair it to a class"
 * leftovers we still want off the mic.
 */
export async function scanUnmatchedSessions(
  userId: string,
  excludeFilenames: Set<string> = new Set(),
): Promise<OrphanSessionRef[]> {
  if (!DjiFiles.hasFolder?.()) return [];
  const allEntries = await DjiFiles.listFiles();
  const imported = await fetchImportedFilenames(userId);
  const cutoffMs = Date.now() - ORPHAN_RECENCY_DAYS * 24 * 60 * 60 * 1000;
  const offsetMs = await fetchMicClockOffsetMs(userId);

  const relPathByName = new Map<string, string>();
  const micFiles: MicFile[] = [];
  for (const entry of allEntries as any[]) {
    const meta = parseDjiFileName(entry.name);
    if (!meta) continue;
    if (imported.has(entry.name)) continue;
    if (excludeFilenames.has(entry.name)) continue;
    // Same RTC caveat as planAutoSync: a bare-timestamp recorder's file dates
    // can be months off, so the orphan recency cutoff would wrongly mark every
    // file "ancient". Their folder is queue-swept instead.
    const bare = isBareTimestampName(entry.name);
    const timestamp = bare ? meta.timestamp : correctMicTimestamp(meta.timestamp, offsetMs);
    if (!bare && +timestamp < cutoffMs) continue;
    relPathByName.set(entry.name as string, (entry.relativePath ?? entry.name) as string);
    micFiles.push({
      fileName: entry.name as string,
      index: meta.index,
      timestamp,
      durationSec: estimateWavDurationSec(entry.name as string, entry.sizeBytes),
      sizeBytes: entry.sizeBytes as number,
      uri: '',
    });
  }

  return groupMicFilesIntoSessions(micFiles)
    .filter((s) => s.durationSec >= MIN_VALID_DURATION_SEC)
    .map((s) => ({
      index: s.index,
      startTimestamp: s.startTimestamp,
      durationSec: s.durationSec,
      parts: s.parts.map((p) => ({
        fileName: p.fileName,
        relativePath: relPathByName.get(p.fileName) ?? p.fileName,
        sizeBytes: p.sizeBytes,
      })),
    }));
}

/**
 * Transcode + upload one unmatched session's parts as m4a chunks and record
 * it in `unmatched_recordings`. NO class link and NO transcription kicked off
 * — it just gets the audio off the mic + into storage/DB for a later attach.
 */
export async function uploadUnmatchedSession(args: {
  userId: string;
  session: OrphanSessionRef;
  /** Ordered parts, already copied to the app cache. */
  parts: Array<{ uri: string; name: string; size: number }>;
  onPartProgress?: (
    partIndex: number,
    partCount: number,
    fraction: number,
    phase: 'compressing' | 'uploading',
  ) => void;
}): Promise<void> {
  const { userId, session, parts, onPartProgress } = args;
  if (parts.length === 0) throw new Error('uploadUnmatchedSession: no parts');

  const tsCompact = session.startTimestamp
    .toISOString()
    .replace(/[-:.TZ]/g, '')
    .slice(0, 14);
  const folder = `unmatched/${session.index}_${tsCompact}`;
  const storagePaths: string[] = [];

  for (let idx = 0; idx < parts.length; idx++) {
    onPartProgress?.(idx + 1, parts.length, 0, 'compressing');
    const m4aUri = await DjiFiles.transcodeToM4A(parts[idx].uri);
    const storagePath = `${userId}/${folder}/${idx}.m4a`;
    await uploadFileToStorage(
      m4aUri,
      storagePath,
      (frac) => onPartProgress?.(idx + 1, parts.length, frac, 'uploading'),
      'audio/mp4',
    );
    storagePaths.push(storagePath);
    deleteFileAnywhere(parts[idx].uri);
    try { await FileSystem.makeDirectoryAsync(M4A_BACKUP_DIR, { intermediates: true }); } catch {}
    moveFileAnywhere(m4aUri, `${M4A_BACKUP_DIR}unmatched_${session.index}_${idx}.m4a`);
  }

  // Idempotent on the natural key — a lost-ACK retry re-runs this whole
  // function and must not create a duplicate row (see insertOrphanRow).
  await insertOrphanRow({
    user_id: userId,
    dji_index: session.index,
    mic_timestamp: session.startTimestamp.toISOString(),
    duration_sec: session.durationSec,
    size_bytes: parts.reduce((n, p) => n + (p.size || 0), 0),
    part_filenames: parts.map((p) => p.name),
    storage_paths: storagePaths,
    status: 'uploaded',
  });
}

// ─── Upload a prepared (already-transcoded) recording ────────────────────
//
// These take m4a already on disk and ONLY talk to the network + DB — no mic,
// no transcode. Split out from attach/uploadUnmatchedSession so the two-phase
// engine (and the offline-retry path) can upload without re-preparing.

async function uploadPreparedPair(
  userId: string,
  item: PreparedUpload,
  onPartProgress?: (partIndex: number, partCount: number, fraction: number) => void,
): Promise<void> {
  const classId = item.classId as string;
  const { m4aParts, matched } = item;
  for (let idx = 0; idx < m4aParts.length; idx++) {
    const storagePath = `${userId}/${classId}/${idx}.m4a`;
    // Upload straight from PREPARE_DIR and leave the file there. Re-uploading a
    // chunk is idempotent (x-upsert), so if a LATER part fails mid-item and the
    // whole item is retried, every part's m4a is still readable at its original
    // path. We only retire them to backup once the whole item commits (below).
    await uploadFileToStorage(
      m4aParts[idx].m4aUri,
      storagePath,
      (frac) => onPartProgress?.(idx + 1, m4aParts.length, frac),
      'audio/mp4',
    );
    const { error: chunkErr } = await supabase
      .from('class_recording_chunks')
      .upsert({ recording_id: classId, idx, storage_path: storagePath, status: 'uploaded' });
    if (chunkErr) throw chunkErr;
  }

  // Drop stale chunk rows from an earlier, larger import of this class (see the
  // matching prune in attachSessionToClass) so a shrunk re-import can't leave a
  // leftover higher-idx chunk that finalize would fold into the transcript.
  {
    const { error: pruneErr } = await supabase
      .from('class_recording_chunks')
      .delete()
      .eq('recording_id', classId)
      .gte('idx', m4aParts.length);
    if (pruneErr) throw pruneErr;
  }

  const first = m4aParts[0];
  const djiMeta = parseDjiFileName(first.name);
  const totalSizeBytes = m4aParts.reduce((sum, p) => sum + (p.sizeBytes || 0), 0);
  const partNames = m4aParts.map((p) => p.name);
  const { data: existing } = await supabase
    .from('class_recordings')
    .select('meta')
    .eq('id', classId)
    .maybeSingle();
  const mergedMeta = { ...((existing?.meta as Record<string, unknown>) ?? {}), mic_file_names: partNames };

  const { error: updErr } = await supabase
    .from('class_recordings')
    .update({
      status: 'ready',
      expected_chunks: m4aParts.length,
      audio_folder: `${userId}/${classId}/`,
      last_heartbeat_at: new Date().toISOString(),
      mic_file_name: first.name,
      mic_file_index: djiMeta?.index ?? null,
      mic_file_timestamp: djiMeta?.timestamp?.toISOString() ?? null,
      mic_file_duration_sec: matched?.actualDurationSec ?? item.durationSec,
      mic_file_size_bytes: totalSizeBytes,
      file_imported_at: new Date().toISOString(),
      match_confidence: matched?.confidence,
      admin_review_status: item.adminReviewStatus,
      admin_reviewed_at: item.adminReviewStatus === 'approved' ? new Date().toISOString() : null,
      meta: mergedMeta,
    })
    .eq('id', classId);
  if (updErr) throw updErr;

  // Whole item committed — retire the prepared m4a to the short-lived backup.
  for (let idx = 0; idx < m4aParts.length; idx++) {
    try { await FileSystem.makeDirectoryAsync(M4A_BACKUP_DIR, { intermediates: true }); } catch {}
    // Leaves it in the prepare dir on failure; the purge sweeps it later.
    moveFileAnywhere(m4aParts[idx].m4aUri, `${M4A_BACKUP_DIR}${classId}_${idx}.m4a`);
  }

  // Best-effort kick of finalize-class. The cron picks up stragglers.
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const url = `${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/finalize-class`;
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
      body: JSON.stringify({ recording_id: classId }),
    }).catch(() => {});
  } catch { /* fire-and-forget */ }
}

async function uploadPreparedOrphan(
  userId: string,
  item: PreparedUpload,
  onPartProgress?: (partIndex: number, partCount: number, fraction: number) => void,
): Promise<void> {
  const session = item.session as OrphanSessionRef;
  const { m4aParts } = item;
  const tsCompact = session.startTimestamp.toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const folder = `unmatched/${session.index}_${tsCompact}`;
  const storagePaths: string[] = [];
  for (let idx = 0; idx < m4aParts.length; idx++) {
    const storagePath = `${userId}/${folder}/${idx}.m4a`;
    // Upload from PREPARE_DIR, leave the file there until the whole item's DB
    // row commits (below) so a mid-item retry can re-read every part.
    await uploadFileToStorage(
      m4aParts[idx].m4aUri,
      storagePath,
      (frac) => onPartProgress?.(idx + 1, m4aParts.length, frac),
      'audio/mp4',
    );
    storagePaths.push(storagePath);
  }
  // Idempotent on the natural key — a lost-ACK retry re-runs the whole function
  // and must not create a duplicate row (see insertOrphanRow).
  await insertOrphanRow({
    user_id: userId,
    dji_index: session.index,
    mic_timestamp: session.startTimestamp.toISOString(),
    duration_sec: session.durationSec,
    size_bytes: m4aParts.reduce((n, p) => n + (p.sizeBytes || 0), 0),
    part_filenames: m4aParts.map((p) => p.name),
    storage_paths: storagePaths,
    status: 'uploaded',
  });

  // Committed — retire the prepared m4a to the short-lived backup.
  for (let idx = 0; idx < m4aParts.length; idx++) {
    try { await FileSystem.makeDirectoryAsync(M4A_BACKUP_DIR, { intermediates: true }); } catch {}
    // Leaves it in the prepare dir on failure; the purge sweeps it later.
    moveFileAnywhere(m4aParts[idx].m4aUri, `${M4A_BACKUP_DIR}unmatched_${session.index}_${idx}.m4a`);
  }
}

/**
 * Upload a list of already-prepared recordings. Stops at the first NETWORK
 * failure and returns the not-yet-uploaded remainder in `stillPending` so the
 * caller (offline retry) can pick up from there. Non-network per-item failures
 * are recorded and skipped. Emits onFile / onProgress like executeAutoSync.
 */
export async function uploadPreparedItems(
  userId: string,
  items: PreparedUpload[],
  opts: {
    onFile?: (info: { idx: number; total: number; sizeBytes: number }) => void;
    onProgress?: (status: string, fraction?: number) => void;
  } = {},
): Promise<{
  imported: number;
  unmatchedUploaded: number;
  offline: boolean;
  stillPending: PreparedUpload[];
  errors: Array<{ classId: string; error: string }>;
}> {
  let imported = 0;
  let unmatchedUploaded = 0;
  let offline = false;
  const stillPending: PreparedUpload[] = [];
  const errors: Array<{ classId: string; error: string }> = [];
  const total = items.length;
  const partsTotal = items.reduce((n, it) => n + it.m4aParts.length, 0);
  let basePartsDone = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (offline) {
      stillPending.push(item);
      basePartsDone += item.m4aParts.length;
      continue;
    }
    opts.onFile?.({ idx: i + 1, total, sizeBytes: item.sizeBytes });
    const onPart = (partIdx: number, partCount: number, frac: number) =>
      opts.onProgress?.(
        `${item.label} · uploading part ${partIdx}/${partCount} · ${Math.round(frac * 100)}%`,
        partsTotal > 0 ? Math.min(1, (basePartsDone + (partIdx - 1) + frac) / partsTotal) : 0,
      );
    try {
      if (item.kind === 'pair') {
        await uploadPreparedPair(userId, item, onPart);
        imported += 1;
      } else {
        await uploadPreparedOrphan(userId, item, onPart);
        unmatchedUploaded += 1;
      }
    } catch (err: any) {
      const msg = err?.message ?? String(err);
      if (classifySyncError(msg) === 'offline') {
        offline = true;
        stillPending.push(item);
      } else {
        console.warn(`[autoSync] prepared upload failed: ${msg}`);
        errors.push({ classId: item.classId ?? `unmatched:${item.session?.index}`, error: msg });
      }
    }
    basePartsDone += item.m4aParts.length;
  }
  return { imported, unmatchedUploaded, offline, stillPending, errors };
}

// ─── Execute: prepare (copy + transcode) then upload the planned pairs ────

export async function executeAutoSync(
  userId: string,
  plan: AutoSyncResult,
  opts: AutoSyncOptions = {},
): Promise<AutoSyncResult> {
  const pairsToImport = opts.onlyHighConfidence
    ? plan.pairs.filter((p) => p.adminReviewStatus === 'approved')
    : plan.pairs;

  opts.onPlanned?.(pairsToImport);

  // Safety net (foreground only): recordings on the mic that matched no class.
  // Exclude EVERY matched filename — even pairs skipped under onlyHighConfidence
  // belong to a class and must not also be orphaned.
  let orphanSessions: OrphanSessionRef[] = [];
  if (opts.uploadUnmatched) {
    const matchedNames = new Set<string>(
      plan.pairs.flatMap((p) => p.parts.map((x) => x.fileName)),
    );
    try {
      orphanSessions = await scanUnmatchedSessions(userId, matchedNames);
    } catch (err: any) {
      console.warn('[autoSync] orphan scan failed:', err?.message ?? err);
    }
  }

  const errors: Array<{ classId: string; error: string }> = [];
  let imported = 0;
  let unmatchedUploaded = 0;
  const total = pairsToImport.length;
  // 1-based position denominator spanning matched pairs + orphan uploads, so
  // the UI's "N of M" matches the same run the progress bar reports.
  const combinedTotal = pairsToImport.length + orphanSessions.length;
  const sumPartBytes = (parts: Array<{ sizeBytes: number }>) =>
    parts.reduce((n, p) => n + (p.sizeBytes || 0), 0);

  // Overall progress across every part of every session (pairs + orphans), so
  // the coach sees one continuous 0→100% bar.
  const totalParts =
    pairsToImport.reduce((n, p) => n + p.parts.length, 0) +
    orphanSessions.reduce((n, s) => n + s.parts.length, 0);
  let basePartsDone = 0;
  const emit = (label: string, withinFrac: number) =>
    opts.onProgress?.(
      label,
      totalParts > 0 ? Math.min(1, (basePartsDone + withinFrac) / totalParts) : 0,
    );

  // A receiver unplugged mid-import makes the native security-scoped read hang
  // with no error — the progress bar just freezes. Bound each mic read so a
  // vanished mic surfaces as a disconnect (caught below) instead of hanging.
  let micDisconnected = false;
  const COPY_TIMEOUT_MS = 60_000;
  const copyFromMic = async (relativePath: string): Promise<string> => {
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        // Ask the native side to abort the chunked read so it can release the
        // security scope early. Best-effort: it only lands promptly if the file
        // provider is still returning reads — a fully-dead volume can block
        // in-kernel until iOS gives up. This 60s timeout is the hard backstop.
        try { DjiFiles.cancelCopy?.(); } catch {}
        reject(new Error('E_MIC_TIMEOUT: mic read timed out — receiver likely unplugged'));
      }, COPY_TIMEOUT_MS);
    });
    try {
      return (await Promise.race([DjiFiles.copyFileToCache(relativePath), timeout])) as string;
    } finally {
      clearTimeout(timer!);
    }
  };

  // Bound the transcode too — AVAssetExportSession can hang on a corrupt or
  // partially-copied WAV, which would otherwise freeze the whole sync in
  // "compressing" forever with no error.
  const TRANSCODE_TIMEOUT_MS = 90_000;
  const transcodeWithTimeout = async (wavUri: string): Promise<string> => {
    let timer: ReturnType<typeof setTimeout>;
    let timedOut = false;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        // Stop AVAssetExportSession from encoding a result we've abandoned.
        try { DjiFiles.cancelTranscode?.(); } catch {}
        reject(new Error('E_TRANSCODE: compression stalled — the recording may be corrupt'));
      }, TRANSCODE_TIMEOUT_MS);
    });
    const native = DjiFiles.transcodeToM4A(wavUri);
    // Late-arrival cleanup: if cancelExport() lost the race and the export still
    // finished AFTER our timeout already rejected, JS never consumes this path —
    // delete it so the m4a doesn't orphan in the native temp dir. The second
    // handler swallows a late rejection so it isn't an unhandled promise.
    native.then(
      (path: string) => {
        if (timedOut && path) deleteFileAnywhere(path);
      },
      () => {},
    );
    try {
      return (await Promise.race([native, timeout])) as string;
    } finally {
      clearTimeout(timer!);
    }
  };

  let offline = false;
  const offlinePending: PreparedUpload[] = [];

  // PREPARE one recording: copy each part off the mic + transcode to m4a in a
  // stable cache dir (so it survives a wait for the network). Throws (and flips
  // micDisconnected) if a mic read times out — reading only touches the mic.
  const prepareParts = async (
    parts: SyncPartRef[],
    labelPrefix: string,
  ): Promise<PreparedM4aPart[]> => {
    const out: PreparedM4aPart[] = [];
    try {
      for (let p = 0; p < parts.length; p++) {
        emit(`${labelPrefix} · reading part ${p + 1}/${parts.length}…`, p);
        let wavUri: string;
        try {
          wavUri = await copyFromMic(parts[p].relativePath);
        } catch (copyErr) {
          micDisconnected = true;
          throw copyErr;
        }
        emit(`${labelPrefix} · compressing part ${p + 1}/${parts.length}…`, p);
        // Always free the ~266 MB copied WAV, even if the transcode times out or
        // throws — its original still lives on the mic, so the cache copy is pure
        // scratch. Without the finally it would leak on every E_TRANSCODE.
        let m4aTmp: string;
        try {
          m4aTmp = await transcodeWithTimeout(wavUri);
        } finally {
          deleteFileAnywhere(wavUri);
        }
        // Guard against a transcode that reports success but produced an empty /
        // near-empty m4a — a subtly-corrupt WAV that AVFoundation opens with no
        // readable audio can still export .completed. Uploading it would
        // transcribe silence into the class. A real ≥60s recording is hundreds
        // of KB, so anything under a few KB is broken → fail the part (the WAV is
        // already freed; a later sync re-copies the original from the mic).
        const outInfo = await FileSystem.getInfoAsync(m4aTmp);
        if (!outInfo.exists || outInfo.size < 4096) {
          deleteFileAnywhere(m4aTmp);
          throw new Error('E_TRANSCODE_EMPTY');
        }
        let m4aUri = m4aTmp;
        try { await FileSystem.makeDirectoryAsync(PREPARE_DIR, { intermediates: true }); } catch {}
        const staged = `${PREPARE_DIR}${parts[p].fileName}_${p}.m4a`;
        if (moveFileAnywhere(m4aTmp, staged)) m4aUri = staged;
        out.push({ m4aUri, name: parts[p].fileName, sizeBytes: parts[p].sizeBytes });
      }
      return out;
    } catch (err) {
      // A later part failed (e.g. mic unplugged mid-session): the earlier parts'
      // m4a are already staged in PREPARE_DIR but this whole recording won't
      // upload. Delete them so they don't strand until the periodic sweep.
      for (const part of out) {
        deleteFileAnywhere(part.m4aUri);
      }
      throw err;
    }
  };

  // ── Matched pairs: PREPARE (copy+transcode) then UPLOAD, holding on a
  //    network drop so we can retry the upload later without re-preparing. ──
  for (let i = 0; i < pairsToImport.length; i++) {
    const pair = pairsToImport[i];
    const label = `Recording ${i + 1}/${combinedTotal}`;
    opts.onPairStart?.(pair, i, total);
    opts.onFile?.({ idx: i + 1, total: combinedTotal, sizeBytes: sumPartBytes(pair.parts) });

    let m4aParts: PreparedM4aPart[];
    try {
      m4aParts = await prepareParts(pair.parts, label);
    } catch (err: any) {
      const msg = err?.message ?? String(err);
      console.warn(`[autoSync] prepare failed for class ${pair.classId}: ${msg}`);
      errors.push({ classId: pair.classId, error: msg });
      opts.onPairDone?.(pair, i, total, err instanceof Error ? err : new Error(msg));
      basePartsDone += pair.parts.length;
      if (micDisconnected) break;
      continue;
    }

    const item: PreparedUpload = {
      kind: 'pair',
      label,
      m4aParts,
      durationSec: pair.actualDurationSec,
      sizeBytes: sumPartBytes(pair.parts),
      classId: pair.classId,
      matched: { confidence: pair.confidence, actualDurationSec: pair.actualDurationSec },
      adminReviewStatus: pair.adminReviewStatus,
    };

    if (offline) {
      offlinePending.push(item); // network already down — prepared, upload later
      opts.onPairDone?.(pair, i, total);
      basePartsDone += pair.parts.length;
      continue;
    }
    try {
      await uploadPreparedPair(userId, item, (partIdx, partCount, frac) =>
        emit(`${label} · uploading part ${partIdx}/${partCount} · ${Math.round(frac * 100)}%`, (partIdx - 1) + frac),
      );
      imported += 1;
      opts.onPairDone?.(pair, i, total);
    } catch (err: any) {
      const msg = err?.message ?? String(err);
      if (classifySyncError(msg) === 'offline') {
        offline = true;
        offlinePending.push(item);
      } else {
        console.warn(`[autoSync] upload failed for class ${pair.classId}: ${msg}`);
        errors.push({ classId: pair.classId, error: msg });
        opts.onPairDone?.(pair, i, total, err instanceof Error ? err : new Error(msg));
      }
    }
    basePartsDone += pair.parts.length;
  }

  // ── Safety-net orphans: same PREPARE → UPLOAD → hold flow ──
  for (let j = 0; j < orphanSessions.length; j++) {
    if (micDisconnected) break;
    const session = orphanSessions[j];
    const label = `Recording ${pairsToImport.length + j + 1}/${combinedTotal}`;
    opts.onFile?.({
      idx: pairsToImport.length + j + 1,
      total: combinedTotal,
      sizeBytes: sumPartBytes(session.parts),
    });

    let m4aParts: PreparedM4aPart[];
    try {
      m4aParts = await prepareParts(session.parts, label);
    } catch (err: any) {
      const msg = err?.message ?? String(err);
      console.warn(`[autoSync] prepare failed (unmatched idx ${session.index}): ${msg}`);
      errors.push({ classId: `unmatched:${session.index}`, error: msg });
      basePartsDone += session.parts.length;
      if (micDisconnected) break;
      continue;
    }

    const item: PreparedUpload = {
      kind: 'orphan',
      label,
      m4aParts,
      durationSec: session.durationSec,
      sizeBytes: sumPartBytes(session.parts),
      session,
    };

    if (offline) {
      offlinePending.push(item);
      basePartsDone += session.parts.length;
      continue;
    }
    try {
      await uploadPreparedOrphan(userId, item, (partIdx, partCount, frac) =>
        emit(`${label} · uploading part ${partIdx}/${partCount} · ${Math.round(frac * 100)}%`, (partIdx - 1) + frac),
      );
      unmatchedUploaded += 1;
    } catch (err: any) {
      const msg = err?.message ?? String(err);
      if (classifySyncError(msg) === 'offline') {
        offline = true;
        offlinePending.push(item);
      } else {
        console.warn(`[autoSync] unmatched upload failed (idx ${session.index}): ${msg}`);
        errors.push({ classId: `unmatched:${session.index}`, error: msg });
      }
    }
    basePartsDone += session.parts.length;
  }

  return {
    ...plan,
    pairs: pairsToImport,
    errors,
    importedCount: imported,
    unmatchedSessions: orphanSessions,
    unmatchedUploaded,
    micDisconnected,
    offline,
    offlinePending,
  };
}

// ─── One-shot convenience: plan + execute ───────────────────────────────

export async function runAutoSync(
  userId: string,
  opts: AutoSyncOptions = {},
): Promise<AutoSyncResult> {
  const pending = await fetchPendingUploads(userId);
  if (pending.length === 0) {
    return {
      pairs: [],
      status: 'no_pending_classes',
      totalFilesInFolder: 0,
      errors: [],
      importedCount: 0,
    };
  }
  const plan = await planAutoSync(userId, pending);
  if (plan.status === 'no_folder' || plan.status === 'no_candidates' || plan.pairs.length === 0) {
    return plan;
  }
  return executeAutoSync(userId, plan, opts);
}
