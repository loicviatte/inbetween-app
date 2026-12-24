// Where each dot sits on the lesson timeline. Pure: no React.

const GAP = 18; // the least between two dots on different lines
const GAP_SAME_LINE = 28; // on one line, room for the open dot beside its neighbour
const FITS = 6; // up to this many, a lesson fits without scrolling
const BUSY_STEP = 38; // over it, the line grows by this much a point

// items: [{ key, row, offsetSec }] · room: the width between the first and last
// possible dot. Returns { x: { [key]: number }, width } — width grows past the
// room when the lesson is busy (the timeline then scrolls sideways).
// Without times (a lesson typed by hand) the dots spread evenly.
export function layoutTimeline(items, durationMin, room) {
  const timed = items.length > 0 && items.every((i) => i.offsetSec != null);
  const sorted = items.map((i, n) => ({ ...i, n })).sort((a, b) => (timed ? a.offsetSec - b.offsetSec : 0) || a.n - b.n);
  const last = timed ? sorted[sorted.length - 1].offsetSec : 0;
  // Length unknown: leave some line after the last point.
  const total = Math.max(durationMin ? durationMin * 60 : last * 1.15, last, 1);
  const width = sorted.length > FITS ? Math.max(room, BUSY_STEP * (sorted.length - 1)) : room;
  const xs = sorted.map((i, n) => (timed ? i.offsetSec / total : (n + 1) / (sorted.length + 1)) * width);

  // Dots too close are nudged apart: to the right, then back from the end.
  const gap = (n) => (sorted[n].row === sorted[n - 1].row ? GAP_SAME_LINE : GAP);
  for (let n = 1; n < xs.length; n += 1) xs[n] = Math.max(xs[n], xs[n - 1] + gap(n));
  if (xs.length && xs[xs.length - 1] > width) {
    xs[xs.length - 1] = width;
    for (let n = xs.length - 2; n >= 0; n -= 1) xs[n] = Math.min(xs[n], xs[n + 1] - gap(n + 1));
  }
  return { x: Object.fromEntries(sorted.map((i, n) => [i.key, xs[n]])), width };
}
