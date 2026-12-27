// "Clip sync" Live Activity driver (sync spec 2026-12, boards DC-Sync-*).
// Starts as soon as a transfer starts (decision 2026-12-09), updates at most
// every SYNC_LA_MIN_UPDATE_MS, shows "done" then leaves the island after
// SYNC_DONE_LINGER_MS (lock screen: until swiped or SYNC_LOCK_LINGER_MS).
// One lesson at a time: "Syncing lesson", no "1 of 1" counter.
// Never starts while a lesson's recording activity runs (checked natively).
// Live Activities refused in iOS Settings → every call is a silent no-op.

import { startClipSync, updateClipSync, endClipSync } from 'live-activities';
import { activeClipSync, formatTimeLeft, subscribeLa367 } from './la367';
import { SYNC_LA_MIN_UPDATE_MS, SYNC_DONE_LINGER_MS, SYNC_LOCK_LINGER_MS } from '../constants/clipSync';

const LINK = 'inbetween://my-clip';
let running = null;      // recordingId the activity follows
let lastUpdate = 0;
let lastProgress = 0;
let started = false;

function syncingState(s) {
  const progress = Math.max(lastProgress, (s.percent || 0) / 100);
  lastProgress = progress;
  if (s.stage === 'outOfReach') {
    return { stage: 'away', progress, title: 'Clip out of reach', detail: 'Bring the clip closer, it resumes on its own', lockDetail: 'Bring the clip closer', link: LINK };
  }
  const left = formatTimeLeft(s.etaSec, { short: true });
  return {
    stage: 'syncing', progress,
    title: 'Syncing lesson',
    detail: [left, 'keep the clip nearby'].filter(Boolean).join(' · '),
    lockDetail: left || 'Keep the clip nearby',
    link: LINK,
  };
}

async function tick() {
  const s = await activeClipSync();
  const now = Date.now();
  if (s && s.stage !== 'failed' && s.stage !== 'waitingStop') {
    if (running !== s.recordingId) {
      running = s.recordingId; lastProgress = 0; lastUpdate = 0;
      started = !!(await startClipSync(syncingState(s)));
      lastUpdate = now;
      return;
    }
    if (started && now - lastUpdate >= SYNC_LA_MIN_UPDATE_MS) {
      lastUpdate = now;
      await updateClipSync(syncingState(s));
    }
    return;
  }
  if (s?.stage === 'waitingStop') return;
  if (running && started) {
    // Finished or failed: say which, for a short stay on the island.
    const done = s ? {
      stage: 'away', progress: lastProgress, title: 'Lesson not synced yet', detail: 'Open My clip to try again', lockDetail: 'Open My clip to try again', link: LINK,
    } : { stage: 'done', progress: 1, title: '1 lesson synced', detail: 'Focus points are on their way', lockDetail: 'Focus points are on their way', link: LINK };
    await updateClipSync(done);
    const rid = running;
    setTimeout(() => { if (running === rid || running === null) endClipSync({ ...done, lockLingerMs: SYNC_LOCK_LINGER_MS - SYNC_DONE_LINGER_MS }); }, SYNC_DONE_LINGER_MS);
  }
  running = null; started = false;
}

let inited = false;
export function initClipSyncActivity() {
  if (inited) return;
  inited = true;
  subscribeLa367(() => { tick().catch(() => {}); });
  setInterval(() => { tick().catch(() => {}); }, SYNC_LA_MIN_UPDATE_MS);
  tick().catch(() => {});
}
