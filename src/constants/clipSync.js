// Clip sync (LA367): every threshold and duration of the clip icon, the
// after-lesson page and the "Clip sync" Live Activity, in one place.

export const LOW_BATTERY_PERCENT = 15;       // icon turns red at or below
export const SLOW_SYNC_NOTICE_MS = 10000;    // "This one takes a few minutes" after this much transfer
export const SYNC_SPINNER_PERIOD_MS = 1100;  // one turn of the sync ring
export const SYNC_DONE_LINGER_MS = 4000;     // "synced" stays on the Dynamic Island
export const SYNC_LOCK_LINGER_MS = 900000;   // …and on the lock screen (15 min) unless swiped away
export const SYNC_ETA_MIN_SAMPLE_MS = 15000; // no time-left estimate before this much measured transfer
export const SYNC_LA_MIN_UPDATE_MS = 3000;   // Live Activity updates at most this often during a transfer
