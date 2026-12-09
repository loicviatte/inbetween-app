// "More focus points" — the strokes of Train's dome (boards DM-Rings-1/2/3,
// DX-More-Home4/5). One gold stroke per BASE focus point (3, 4 or 5), outermost
// = first; at 100% with the bonus unlocked the base strokes merge into ONE gold
// stroke cut into as many segments, with one white stroke per bonus point above
// it (more than 2 bonus points: one white stroke, segmented).
// Each row: { r, w (stroke), g (glow stroke), color 'gold'|'white', glow
// (glow opacity), segs: [{done,target}|null, …] } — radii in the 390 design.

// Radii and widths per number of strokes (the boards' own values).
const GEOM = {
  3: { r: [250, 228, 206], w: 5, g: 16 },
  4: { r: [250, 235, 220, 205], w: 4.2, g: 15.2 },
  5: { r: [250, 238, 226, 214, 202], w: 3.6, g: 14.6 },
};

// Today's dome (no cycle): up to 3 arcs, exactly as before.
export function legacyRings(arcs) {
  const shown = arcs.length ? arcs.slice(0, 3) : [null, null, null];
  return shown.map((a, i) => ({ r: GEOM[3].r[i], w: 5, g: 16, color: 'gold', glow: 0.55, segs: [a] }));
}

// base: [{done,target}] for the cycle's base points; bonus: [{done,target}].
export function cycleRings({ base, baseCount, plus, bonus }) {
  if (!plus || !bonus.length) {
    const n = Math.max(3, Math.min(5, baseCount || base.length || 3));
    const G = GEOM[n];
    return G.r.map((r, i) => ({ r, w: G.w, g: G.g, color: 'gold', glow: n === 3 ? 0.55 : 0.5, segs: [base[i] || null] }));
  }
  const white = bonus.length <= 2 ? bonus.map((b) => [b]) : [bonus];
  const radii = GEOM[3].r.slice(3 - (white.length + 1));
  const full = { done: 1, target: 1 };
  const baseSegs = Array.from({ length: Math.max(1, baseCount || base.length) }, (_, i) => base[i] || full);
  return [
    ...white.map((segs, i) => ({ r: radii[i], w: 4, g: 14, color: 'white', glow: 0.35, segs })),
    { r: radii[white.length], w: 5, g: 16, color: 'gold', glow: 0.5, segs: baseSegs },
  ];
}

// What a ring set draws, as a string (the dome's memo key).
export function ringsKey(rows) {
  return rows.map((x) => `${x.r}:${x.color}:${x.segs.map((s) => (s ? `${s.done}/${s.target}` : '-')).join('|')}`).join(',');
}
