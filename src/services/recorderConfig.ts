// ───────────────────────────────────────────────────────────────────────
// recorderConfig — keeps a bare-timestamp voice recorder (drive "VOICE",
// files RECORD/YYYYMMDDHHMMSS.WAV) set up the way the import needs it.
//
// The recorder has no app and no radio: its only control surface is a plain
// FACTORY.TXT at the drive root, read by the firmware when the drive is
// unplugged. So every time the mic is plugged in and the sync has settled we
// rewrite it:
//   - DATE:/TIME: → now. The recorder's clock resets whenever its battery
//     drains (we've seen it 6 months off); this puts it back every sync.
//     Verified on the real device (2026-12-15): the firmware applies the
//     file when the cable is PULLED (a software eject applies nothing), keeps
//     only hours and minutes (seconds → 00), and the clock then runs normally
//     while the recorder is off. So we write the nearest minute, and the
//     clock ends up behind by however long the coach waited before
//     unplugging — seconds to minutes, fine for ordering lessons.
//   - The settings the import depends on, pinned so a coach fiddling with
//     the file (or a factory reset) can't silently break matching:
//       VOR:0       voice activation off — otherwise silences are cut out
//                   and the audio no longer lines up with the lesson
//       BIT RATE:4  16 kHz mono 16-bit = the 32 000 B/s the duration
//                   estimate in localRecordingMatcher assumes
//       SECTION:300 one file per lesson (splits only after 5 h)
//       TIMER:0     no timed recording starting on its own
//   - The audio tuning the device came with, which measured clean on real
//     lessons (median −17 dBFS, no clipping to speak of): DENOISE 15, AGC 28,
//     GAIN 5.
//
// Only lines already present are touched, value only; comments, spacing and
// CRLFs stay byte-identical. A file that doesn't look like this recorder's
// (no DATE:/TIME: lines) is left alone.
// ───────────────────────────────────────────────────────────────────────

import * as DjiFiles from 'local-recording-files';

const PINNED: Array<[key: string, value: string]> = [
  ['VOR', '0'],
  ['DENOISE', '15'],
  ['AGC', '28'],
  ['BIT RATE', '4'],
  ['GAIN', '5'],
  ['SECTION', '(300)'],
  ['TIMER', '0'],
];

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Replace the value of `KEY:` at the start of a line, keeping the rest. */
function setValue(text: string, key: string, value: string): string {
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Value = everything up to the first tab/space run (the comment follows).
  const re = new RegExp(`^(${esc}:)[^\\t\\r\\n ]*`, 'm');
  return text.replace(re, `$1${value}`);
}

/**
 * Pure: the FACTORY.TXT to write for `now`, or null when `text` isn't a
 * recorder config we recognise. Exported for tests.
 */
export function patchRecorderConfig(text: string, now: Date): string | null {
  if (!/^DATE:/m.test(text) || !/^TIME:/m.test(text)) return null;
  let out = text;
  for (const [k, v] of PINNED) {
    if (new RegExp(`^${k}:`, 'm').test(out)) out = setValue(out, k, v);
  }
  // The firmware drops the seconds, so round to the nearest minute (date
  // included — 23:59:45 becomes tomorrow 00:00).
  const t = new Date(Math.round(+now / 60_000) * 60_000);
  out = setValue(out, 'DATE', `${t.getFullYear()}-${pad2(t.getMonth() + 1)}-${pad2(t.getDate())}`);
  out = setValue(out, 'TIME', `${pad2(t.getHours())}:${pad2(t.getMinutes())}:00`);
  return out;
}

/**
 * Best-effort: if the plugged-in mic is a FACTORY.TXT recorder, set its clock
 * to now and pin its settings. Never throws. Returns true when written.
 */
export async function syncRecorderConfig(): Promise<boolean> {
  try {
    const text = await DjiFiles.readRecorderConfig();
    if (!text) return false;
    const next = patchRecorderConfig(text, new Date());
    if (!next) return false;
    return await DjiFiles.writeRecorderConfig(next);
  } catch (err: any) {
    console.warn('[recorderConfig] could not update FACTORY.TXT:', err?.message ?? err);
    return false;
  }
}
