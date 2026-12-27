// Coach ▸ Settings ▸ My clip — the LA367 clip at a glance, live while the screen is
// open (the engine stays connected): is it here, is it recording, battery,
// storage, lessons still on the clip, and the actions (test, sync, forget, log).
// Presentation = myClip/MyClipView (board DX-Coach-Clip). Not paired yet → a
// "Set up my clip" state that starts the setup flow (La367Pair).

import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Share } from 'react-native';
import * as La367 from 'la367-mic';
import { forgetLa367, retryLa367, getLa367Jobs, subscribeLa367, processLa367Jobs } from '../../services/la367';
import MyClipView, { SetupClipView } from './myClip/MyClipView';

const PHASE_TEXT = {
  connecting: 'Connecting to the clip…',
  ready: 'Waiting for the record switch',
  live: 'Receiving the lesson live',
  reconnecting: 'Clip out of reach, reconnecting',
  waitingStop: 'Slide the record switch down',
  recovering: 'Collecting audio',
  done: 'Audio complete and checked',
  noAudio: 'The clip recorded nothing',
  failed: 'Sending failed, will retry',
};

// "Today, 11:42" / "Yesterday, 11:42" / "3 Dec, 11:42".
function when(ms) {
  if (!ms) return null;
  const d = new Date(ms);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date()) - day(d)) / 86400000);
  if (diff === 0) return `Today, ${hm}`;
  if (diff === 1) return `Yesterday, ${hm}`;
  return `${d.getDate()} ${d.toLocaleString('en-GB', { month: 'short' })}, ${hm}`;
}

// Progress line for a lesson still on its way to InBetween.
function lessonSub(lesson, job) {
  if (lesson.phase === 'failed' || job?.stage === 'uploadFailed') return 'Sending failed, will retry';
  if (job?.stage === 'uploading') return 'Sending to InBetween…';
  if (lesson.phase === 'recovering') return `Collecting audio${lesson.progress != null ? ` · ${Math.round(lesson.progress * 100)}%` : ''}`;
  if (lesson.phase === 'done') return 'Sending to InBetween…';
  return PHASE_TEXT[lesson.phase] || 'Arriving on your phone';
}

export default function La367Screen({ navigation }) {
  const [state, setState] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [files, setFiles] = useState(null);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    try { setState(await La367.getState()); } catch {}
    try { setJobs(await getLa367Jobs()); } catch {}
    setLoaded(true);
  }, []);

  // Live while open: stay connected so the light, battery and storage are real.
  useEffect(() => {
    refresh();
    const unsub = subscribeLa367(refresh);
    const focus = navigation.addListener('focus', () => { refresh(); La367.watch(true).catch(() => {}); });
    const blur = navigation.addListener('blur', () => { La367.watch(false).catch(() => {}); });
    La367.watch(true).catch(() => {});
    return () => { unsub(); focus(); blur(); La367.watch(false).catch(() => {}); };
  }, [refresh, navigation]);

  // Once connected (and not recording), read the clip's file list once.
  useEffect(() => {
    if (!state?.connected || state?.micRecording || files) return;
    La367.probe().then((s) => setFiles(s?.files ?? null)).catch(() => {});
  }, [state?.connected, state?.micRecording, files]);

  function forget() {
    Alert.alert('Forget this clip?', 'InBetween stops using it on this phone. Nothing on the clip is deleted.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Forget', style: 'destructive', onPress: async () => { await forgetLa367(); setFiles(null); refresh(); } },
    ]);
  }

  async function shareLog() {
    try {
      const log = await La367.getLog();
      Share.share({ message: `${JSON.stringify({ state, jobs }, null, 2)}\n\n${log}` });
    } catch (e) { Alert.alert('Clip', e?.message || String(e)); }
  }

  function lightInfo() {
    Alert.alert('What the light means', [
      'Flashes red and blue, then blinks blue: switching on',
      'Steady blue: connected',
      'Flashes red every 5 s: recording',
      'Blinks red: charging',
    ].join('\n\n'));
  }

  const goBack = () => navigation.goBack();
  const paired = !!state?.paired;
  if (!La367.isAvailable || (loaded && !paired)) {
    return <SetupClipView onBack={goBack} onSetUp={() => navigation.navigate('La367Pair')} unavailable={!La367.isAvailable} />;
  }

  const connected = !!state?.connected;
  const recording = connected && !!state?.micRecording;
  const status = recording ? 'recording' : connected ? 'connected' : 'away';
  const clipShort = state?.serial ? state.serial.slice(-4) : null;
  const tail = recording ? 'recording' : connected ? 'ready to record' : 'switch it on and keep it near your phone';
  const statusLine = `Clip •••${clipShort || '—'} · ${tail}`;

  const battery = connected && state?.battery != null ? state.battery : null;
  const batteryHours = battery != null ? Math.round(battery / 11) : null;
  const freeGB = connected && state?.freeMB != null ? Math.round(state.freeMB / 1024) : null;
  const cardGB = state?.cardMB != null ? Math.round(state.cardMB / 1024) : null;
  const filesOnClip = files ? files.length : null;

  // A lesson still on its way (engine lesson with a job not yet sent) → its
  // progress + Sync now; otherwise the files just sit on the clip.
  const lesson = state?.lesson;
  const job = lesson ? jobs.find((j) => j.recordingId === lesson.id) : null;
  const pending = !!(lesson && job && job.stage !== 'uploaded' && job.stage !== 'deleted');
  const waiting = pending
    ? { count: 1 + (state?.parked?.length || 0), sub: lessonSub(lesson, job), canSync: true }
    : { count: filesOnClip, sub: filesOnClip ? `${filesOnClip} older recording${filesOnClip === 1 ? '' : 's'} on the clip` : 'Everything is in InBetween', canSync: false };
  const onSync = () => { (lesson?.phase === 'failed' ? retryLa367() : processLa367Jobs()).catch?.(() => {}); refresh(); };

  const lastUpload = jobs.reduce((m, j) => (j.uploadedAt && j.uploadedAt > m ? j.uploadedAt : m), 0);

  return (
    <MyClipView
      status={status}
      clipShort={clipShort}
      statusLine={statusLine}
      battery={battery}
      batteryHours={batteryHours}
      freeGB={freeGB}
      cardGB={cardGB}
      filesOnClip={filesOnClip}
      waiting={waiting}
      lightSub={connected ? 'Steady blue · connected' : 'Blinking blue · searching'}
      tech={{
        clipId: state?.serial || null,
        version: null, // the clip does not report its firmware version
        lastSync: when(lastUpload),
        sound: 'MP3 · 16 kHz · mono',
        bluetooth: connected ? 'Connected' : 'Not in range',
      }}
      onBack={goBack}
      onTest={() => navigation.navigate('La367Pair', { start: 'sound' })}
      onSync={onSync}
      onLight={lightInfo}
      onSetupAnother={() => navigation.navigate('La367Pair')}
      onShareTech={shareLog}
      onForget={forget}
      testDisabled={recording}
    />
  );
}
