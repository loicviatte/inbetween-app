// ───────────────────────────────────────────────────────────────────────
// la367-mic — JS wrapper for the Kinghal LA367 Bluetooth clip mic engine
// (modules/la367-mic/ios/LA367Engine.swift).
//
// The mic records to its own card. During a lesson the native engine keeps a
// Bluetooth link, writes the live stream to disk, reconnects on its own (even
// screen-locked), and after the mic stops it downloads only the bytes the live
// stream missed and verifies the file (size + MP3 frame chain). JS then uploads
// the verified file(s) and asks the engine to delete them from the mic.
// iOS only; every call is a no-op / null on other platforms.
// ───────────────────────────────────────────────────────────────────────

import { requireOptionalNativeModule, EventSubscription } from 'expo-modules-core';
import { Platform } from 'react-native';

export type La367Phase =
  | 'connecting' | 'ready' | 'live' | 'reconnecting' | 'waitingStop'
  | 'recovering' | 'outOfReach' | 'done' | 'noAudio' | 'failed';

export type La367LessonFile = {
  name: string;
  size: number | null;
  liveBytes: number;
  complete: boolean;
  path: string | null;
  sha: string | null;
};

export type La367Lesson = {
  id: string;
  phase: La367Phase;
  stopRequested: boolean;
  startedAt: number;
  error: string | null;
  progress: number | null;
  deletedFromMic: boolean;
  files: La367LessonFile[];
  /** How it went (diagnostics). */
  stats?: {
    links: number; relaunches: number; holes: number; fetched: number;
    recoverSec: number; batteryStart: number | null; batteryEnd: number | null;
  };
};

export type La367State = {
  paired: boolean;
  peripheralId: string | null;
  connected: boolean;
  micRecording: boolean;
  battery: number | null;
  freeMB: number | null;
  /** Card size in MB (status bytes 2–3). */
  cardMB: number | null;
  serial: string | null;
  lesson: La367Lesson | null;
  /** Ids of earlier lessons still waiting for their audio (back-to-back lessons). */
  parked?: string[];
  /** Sound check in progress (onboarding). */
  /** Sound check in progress: gain/peak = MP3 global_gain (≈ loudness, 0–255). */
  test: { bytes: number; streaming: boolean; lastPacketMsAgo: number | null; file: string | null; gain: number; peak: number } | null;
  /** on | off | denied | unsupported | unknown (unknown until Bluetooth was first used). */
  bluetooth: 'on' | 'off' | 'denied' | 'unsupported' | 'unknown';
  files?: Array<{ name: string; size: number }>;
};

const Native: any = Platform.OS === 'ios' ? requireOptionalNativeModule('La367Mic') : null;

export const isAvailable = !!Native;

export async function getState(): Promise<La367State | null> {
  return Native ? Native.getState() : null;
}
/** Keep the clip connected while a screen needs its live state (counted). */
export async function watch(on: boolean): Promise<void> { if (Native) await Native.watch(on); }
/** Re-read battery / storage / REC on the live link. */
export async function refreshStatus(): Promise<void> { if (Native) await Native.refreshStatus(); }
/** Ask iOS for Bluetooth (prompt the first time). */
export async function requestBluetooth(): Promise<'on' | 'off' | 'denied' | 'unsupported' | 'unknown'> {
  return Native ? Native.requestBluetooth() : 'unsupported';
}
export async function scan(seconds = 6): Promise<Array<{ id: string; name: string; rssi: number | null }>> {
  return Native ? Native.scan(seconds) : [];
}
/** Throws an Error whose message starts with "BOUND_ELSEWHERE:" when the mic is
 *  bound to another app and takeOver is false. */
export async function pair(id: string, code: string, takeOver = false): Promise<La367State> {
  if (!Native) throw new Error('LA367 is only available on iPhone.');
  return Native.pair(id, code, takeOver);
}
export async function probe(): Promise<La367State | null> {
  return Native ? Native.probe() : null;
}
export async function forget(): Promise<void> { if (Native) await Native.forget(); }
/** Sound check: stream what the clip records (press its button), no lesson. */
export async function startTest(): Promise<void> { if (Native) await Native.startTest(); }
/** End the sound check; a test file is verified then deleted from the clip. */
export async function stopTest(): Promise<{ bytes: number; deleted: boolean; stillRecording?: boolean; file?: string }> {
  return Native ? Native.stopTest() : { bytes: 0, deleted: false };
}
export async function startLesson(id: string): Promise<void> { if (Native) await Native.startLesson(id); }
export async function stopLesson(id: string): Promise<void> { if (Native) await Native.stopLesson(id); }
export async function retry(): Promise<void> { if (Native) await Native.retry(); }
export async function deleteFromMic(id: string): Promise<boolean> { return Native ? Native.deleteFromMic(id) : false; }
export async function clearLesson(id: string): Promise<void> { if (Native) await Native.clearLesson(id); }
export async function getLog(): Promise<string> { return Native ? Native.getLog() : ''; }

export function addStateListener(cb: (s: La367State) => void): EventSubscription | null {
  return Native ? Native.addListener('onState', cb) : null;
}
export function addLogListener(cb: (e: { line: string }) => void): EventSubscription | null {
  return Native ? Native.addListener('onLog', cb) : null;
}
export function addDeviceListener(cb: (d: { id: string; name: string; rssi: number }) => void): EventSubscription | null {
  return Native ? Native.addListener('onDevice', cb) : null;
}
