// After the lesson, LA367 clip (sync spec 2026-12, boards DX-Coach-Sync /
// DX-Coach-Sync-Long). Two phases:
//   1. the recording comes from the clip (Bluetooth) and goes up to the server:
//      big % "of your recording received", "Receiving the recording from your
//      clip · 46 min · about 4 minutes left"; after SLOW_SYNC_NOTICE_MS of
//      transfer the "This one takes a few minutes" card. Never "You can close
//      the app" here.
//   2. received: "Recording received from your clip · 46 min · 21 MB", the
//      server's processing simulated by steps (as for the DJI flow), and
//      "You can close the app. We'll notify you when it's ready."
// Leaving the page never stops anything: the transfer lives in the native engine.

import React, { useEffect, useRef, useState } from 'react';
import * as La367 from 'la367-mic';
import LessonSyncView from './LessonSyncView';
import { clipSyncStatus, formatTimeLeft, getLa367Jobs, subscribeLa367 } from '../../../services/la367';
import { SLOW_SYNC_NOTICE_MS } from '../../../constants/clipSync';

const finding = { key: 'find', title: 'Finding your corrections', state: 'todo' };
const preparing = { key: 'prep', title: 'Preparing your focus points', state: 'todo' };
const writing = { key: 'write', title: 'Writing it down', state: 'todo' };

export function la367SyncModel(status, { mins, receivedAt, now, slow, preview }) {
  const recvSub = [`${mins} min`, status.sizeBytes ? `${Math.max(1, Math.round(status.sizeBytes / 1048576))} MB` : null].filter(Boolean).join(' · ');
  if (status.stage !== 'received') {
    const left = formatTimeLeft(status.etaSec);
    let first = { key: 'rec', title: 'Receiving the recording from your clip', sub: [`${mins} min`, left].filter(Boolean).join(' · '), state: 'current' };
    if (status.stage === 'outOfReach') first = { key: 'rec', title: 'Clip out of reach', sub: 'Bring the clip closer, it resumes on its own', state: 'current' };
    if (status.stage === 'waitingStop') first = { key: 'rec', title: 'Slide the record switch down', sub: 'The clip is still recording', state: 'current' };
    if (status.stage === 'failed') first = { key: 'rec', title: 'Some audio is still on the clip', sub: 'Open My clip to try again near the clip', state: 'current' };
    return {
      percent: status.percent,
      headSub: 'of your recording received',
      steps: [first, writing, finding, preparing],
      notice: slow,
      note: null,
    };
  }
  // Phase 2: simulated by steps, ~1 min of processing per 15 min of audio.
  const total = Math.max(60, (mins * 60) / 15) * 1000;
  const f = Math.min(0.95, Math.max(0, (now - (receivedAt || now)) / total));
  const p = preview?.percent ?? Math.round(f * 100);
  const state = (lo, hi) => (p >= hi ? 'done' : p >= lo ? 'current' : 'todo');
  const etaMin = Math.max(1, Math.ceil(((1 - f) * total) / 60000));
  return {
    percent: p,
    headSub: 'of your lesson processed',
    steps: [
      { key: 'rec', title: 'Recording received from your clip', sub: recvSub, state: 'done' },
      { ...writing, state: state(0, 75), sub: `About ${etaMin} minute${etaMin === 1 ? '' : 's'} left` },
      { ...finding, state: state(75, 90) },
      { ...preparing, state: state(90, 100) },
    ],
    notice: false,
    note: 'You can close the app. We’ll notify you when it’s ready.',
  };
}

export default function La367SyncPage({ recordingId, who, mins, onHome, preview }) {
  const [status, setStatus] = useState(preview?.status || { stage: 'receiving', percent: 0, etaSec: null });
  const [now, setNow] = useState(Date.now());
  const [slow, setSlow] = useState(!!preview?.slow);
  const receivedAt = useRef(null);

  useEffect(() => {
    if (preview) return undefined;
    let alive = true;
    const read = async () => {
      const [st, jobs] = await Promise.all([La367.getState().catch(() => null), getLa367Jobs()]);
      if (alive) setStatus(clipSyncStatus(st, jobs, recordingId));
    };
    read();
    const unsub = subscribeLa367(read);
    const t = setInterval(() => { read(); setNow(Date.now()); }, 1000);
    return () => { alive = false; unsub(); clearInterval(t); };
  }, [recordingId, preview]);

  // The 10 s clock starts with the transfer (not with the page); once shown,
  // the card stays until phase 1 ends.
  useEffect(() => {
    if (preview || status.stage === 'received') return;
    if (!slow && status.startedAt && now - status.startedAt >= SLOW_SYNC_NOTICE_MS) setSlow(true);
  }, [now, status, slow, preview]);
  if (status.stage === 'received' && !receivedAt.current) receivedAt.current = Date.now();

  const m = la367SyncModel(status, { mins, receivedAt: receivedAt.current, now, slow: slow && status.stage !== 'received', preview });
  return (
    <LessonSyncView
      who={who}
      percent={m.percent}
      headSub={m.headSub}
      steps={m.steps}
      notice={m.notice}
      note={m.note}
      onHome={onHome}
    />
  );
}
