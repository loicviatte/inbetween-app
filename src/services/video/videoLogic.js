// The rules of lesson videos (design page 14). Pure: no React, no network.

export const MAX_FILM_SEC = 300; // Loïc, 2026-12-24
export const SPEEDS = [1, 0.5, 0.25, 0.125];
export const FRAME = 1 / 60;

// 0:21 · 14:03 · 1:02:09
export function clock(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}

// The clip's files → the one that was recording when a film started, and where in
// it. A file's name is the clip's clock when it began (yyyyMMddHHmmss, local time);
// its MP3 is 4000 bytes a second. null: none was.
export function clipAt(files, startedAt) {
  for (const f of files) {
    const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(f.name || '');
    if (!m || !f.path || !f.size) continue;
    const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
    const guess = (startedAt - new Date(y, mo - 1, d, h, mi, s).getTime()) / 1000;
    if (guess > -5 && guess < f.size / 4000) return { path: f.path, guess };
  }
  return null;
}

// How long a video is: the player may not know yet, or never.
export const lengthOf = (player, known) => (Number.isFinite(player.duration) && player.duration > 0 ? player.duration : known || 0);

// ─── The moment of a focus point ─────────────────────────────────────────────
const BEFORE = 4; // seconds shown before the coach names the point
const LENGTH = 12;
const LATE = 25; // the coach often names a point just after filming it

// at: the point's second in the lesson · videos: [{ id, kind, offsetSec, durationSec }]
// → { videoId, start, end } | null
export function autoMoment(at, videos) {
  if (at == null) return null;
  let best = null;
  for (const v of videos) {
    if (v.kind !== 'video') continue;
    const t = at - v.offsetSec;
    if (t < 0 || t > v.durationSec + LATE) continue;
    const late = Math.max(0, t - v.durationSec);
    if (!best || late < best.late || (late === best.late && v.offsetSec > best.v.offsetSec)) best = { v, t, late };
  }
  if (!best) return null;
  const { v, t } = best;
  const length = Math.min(LENGTH, v.durationSec);
  const start = Math.max(0, Math.min(t - BEFORE, v.durationSec - length));
  return { videoId: v.id, start, end: start + length };
}

// What the coach set wins; a row without a video means "removed".
export function pointMoment(point, videos, saved) {
  const own = saved?.find((s) => point.rowIds.includes(s.pointId));
  if (own) return own.videoId && videos.some((v) => v.id === own.videoId) ? { videoId: own.videoId, start: own.start, end: own.end, own: true } : null;
  return autoMoment(point.offsetSec, videos);
}

// A film and the coach's comment over it (the latest one), whichever of the two
// is given. Either may be null: no comment, or its film was deleted.
export function filmAndDebrief(video, videos) {
  if (video.kind === 'debrief') return { film: videos.find((v) => v.kind === 'video' && v.id === video.sourceId) || null, debrief: video };
  const [debrief] = videos.filter((v) => v.kind === 'debrief' && v.sourceId === video.id).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return { film: video, debrief: debrief || null };
}

// ─── Debrief: a voice, and what the coach did on the screen meanwhile ────────
// events: [{ at, pos, on, r, d? }] in seconds of the voice. pos: the video's
// position then; on: playing; r: speed; d: the drawings, when they changed;
// s: how the finger drew the last of them, [[at, x, y, i], …] — i: which point of
// the shape it moved.
export function debriefAt(events, t, videoSec) {
  let e = events[0] || { at: 0, pos: 0, on: false, r: 1 };
  let shapes = [];
  let next = null; // the drawing under way
  for (const x of events) {
    if (x.at > t) { if (x.d) { next = x; break; } continue; }
    e = x;
    if (x.d) shapes = x.d;
  }
  const half = next && drawnSoFar(next, shapes.length, t);
  if (half) shapes = [...shapes, half];
  const pos = e.on ? e.pos + (t - e.at) * e.r : e.pos;
  return { pos: Math.max(0, Math.min(videoSec || Infinity, pos)), on: e.on && (!videoSec || pos < videoSec), rate: e.r, shapes };
}

// The shape of this event as it was at t, or null before the finger came down.
const GROW = 0.7; // seconds, for the debriefs made before the finger was kept
function drawnSoFar(event, before, t) {
  const shape = event.d[event.d.length - 1];
  if (event.d.length !== before + 1 || !shape) return null; // undone, cleared, hidden or shown again
  if (!event.s?.length) {
    const k = (t - (event.at - GROW)) / GROW;
    return k <= 0 ? null : { ...shape, p: grown(shape, k) };
  }
  if (event.s[0][0] > t) return null;
  return { ...shape, p: event.s.filter(([at]) => at <= t).reduce((p, [, x, y, i]) => putPoint(shape.t, p, [x, y], i), []) };
}
// The finger is at q. i: 0 starts a shape, 2 is the second side of an angle.
export function putPoint(type, p, q, i) {
  if (i === 0) return [q];
  return type === 'free' ? [...p, q] : [...p.slice(0, i), q];
}
function grown({ t: type, p }, k) {
  const to = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  if (type === 'free') return p.slice(0, Math.max(2, Math.ceil(p.length * k)));
  if (type === 'angle' && p[2]) return k < 0.5 ? [p[0], to(p[0], p[1], k * 2)] : [p[0], p[1], to(p[0], p[2], k * 2 - 1)];
  return [p[0], to(p[0], p[1], k)];
}

// ─── Drawings ────────────────────────────────────────────────────────────────
// Points are kept as fractions of the picture, so they land on the same spot of
// the dancer on every screen. rect: where the picture is on this screen.
export function pictureRect(boxW, boxH, ratio = 9 / 16) {
  // Portrait fills the screen; a picture wider than tall is shown whole.
  const fill = ratio < 1;
  const byWidth = { w: boxW, h: boxW / ratio };
  const byHeight = { w: boxH * ratio, h: boxH };
  const r = fill === (byWidth.h >= boxH) ? byWidth : byHeight;
  return { ...r, x: (boxW - r.w) / 2, y: (boxH - r.h) / 2 };
}
export const toPicture = (rect, x, y) => [round((x - rect.x) / rect.w), round((y - rect.y) / rect.h)];
export const toScreen = (rect, [x, y]) => [rect.x + x * rect.w, rect.y + y * rect.h];
const round = (n) => Math.round(n * 10000) / 10000;

export function angleBetween([vx, vy], [ax, ay], [bx, by]) {
  const d = Math.abs(Math.atan2(ay - vy, ax - vx) - Math.atan2(by - vy, bx - vx)) * (180 / Math.PI);
  return Math.round(d > 180 ? 360 - d : d);
}

// ─── The Videos page ─────────────────────────────────────────────────────────
export function byLesson(videos, filter = 'all') {
  const lessons = new Map();
  for (const v of videos) {
    if (filter !== 'all' && v.kind !== filter) continue;
    if (!lessons.has(v.classId)) lessons.set(v.classId, { classId: v.classId, title: v.lessonTitle, date: v.lessonDate, videos: [] });
    lessons.get(v.classId).videos.push(v);
  }
  for (const l of lessons.values()) l.videos.sort(inOrder);
  return [...lessons.values()].sort((a, b) => new Date(b.date) - new Date(a.date));
}
// By time in the lesson; a debrief right after the video it speaks over.
export const inOrder = (a, b) => a.offsetSec - b.offsetSec || (a.kind === b.kind ? 0 : a.kind === 'video' ? -1 : 1) || new Date(a.createdAt) - new Date(b.createdAt);
