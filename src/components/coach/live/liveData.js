// The points a coach checks during a lesson (design page 14). Pure: no React.

// checks: the readiness focuses [{ focusPointId, name, tier, done, target }]
// details: the same points with their text [{ id, name, subtitle, drill }]
// sessions: training since that lesson [{ id, date, minutes, focusPointId, focusName }]
// → [{ id, name, subtitle, drill, minutes, ratio, trained, sessions }]
export function livePoints(checks, details, sessions) {
  return (checks || []).map((c) => {
    const text = (details || []).find((d) => d.id === c.focusPointId) || {};
    // Couple sessions only carry the point's name.
    const mine = (sessions || []).filter((s) => (s.focusPointId ? s.focusPointId === c.focusPointId : s.focusName === c.name));
    const minutes = mine.reduce((n, s) => n + (s.minutes || 0), 0);
    const done = c.done || 0;
    return {
      id: c.focusPointId,
      name: c.name,
      subtitle: text.subtitle || null,
      drill: text.drill || null,
      minutes,
      trained: done > 0 || mine.length > 0,
      ratio: c.target ? Math.max(0, Math.min(1, done / c.target)) : done > 0 ? 1 : 0,
      sessions: mine,
    };
  });
}

// verdicts: { [pointId]: 'good' | 'not_yet' | null }
export const undecided = (points, verdicts) => points.filter((p) => !verdicts[p.id]).length;
