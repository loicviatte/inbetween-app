// DEV ONLY — the coach's "after the lesson · syncing" view (board DX-Coach-Sync),
// fed mock props (DevCouple group 'sync'). params.show:
//   'sync'    the board: 62 %, writing it down
//   'upload'  derived from state: phone recording still uploading
//   'local'   derived from state: clip mic, waiting for the sync
import React from 'react';
import LessonSyncView, { deriveSyncProgress } from '../components/coach/sync/LessonSyncView';

export default function DevCoachSync({ route }) {
  const show = route?.params?.show || 'sync';
  const noop = () => {};
  if (show === 'upload' || show === 'local') {
    const p = deriveSyncProgress(show === 'local'
      ? { mode: 'local', mins: 46 }
      : { mode: 'server', mins: 46, parts: 5, partsLeft: 2 });
    return <LessonSyncView who="Chloé Fontaine · 46 min · today" {...p} onHome={noop} />;
  }
  const base = deriveSyncProgress({ mode: 'server', mins: 46, bytes: 21 * 1048576 });
  const steps = base.steps.map((st) => (st.key === 'rec' ? { ...st, title: 'Recording received from your clip' } : st));
  return <LessonSyncView who="Chloé Fontaine · 46 min · today" percent={62} steps={steps} note={base.note} onHome={noop} />;
}
