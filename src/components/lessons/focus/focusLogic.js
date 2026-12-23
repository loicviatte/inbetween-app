// What the coach's button says and does. Pure: no React.

const ORDER = ['a', 'b', 'together', 'solo', 'group'];

// → { kind: 'none' | 'check' | 'approve' | 'send' | 'sent', ... }
export function coachStep(points, openIndex) {
  if (!points.length) return { kind: 'none' };
  const reds = points.filter((p) => p.state === 'red');
  const waiting = points.filter((p) => p.state === 'waiting');
  const open = points[openIndex] || points[0];

  // A red point holds back its own group.
  const redHere = reds.filter((p) => p.audience === open.audience);
  if (redHere.length && (open.state === 'red' || open.state === 'waiting')) {
    return { kind: 'check', n: redHere.length, first: waiting.length > 0, index: points.indexOf(redHere[0]) };
  }
  if (waiting.length) {
    const ready = (g) => !reds.some((p) => p.audience === g) && waiting.some((p) => p.audience === g);
    const group = ready(open.audience) ? open.audience : ORDER.find(ready);
    if (group) return { kind: 'approve', group, n: waiting.filter((p) => p.audience === group).length };
  }
  if (reds.length) return { kind: 'check', n: reds.length, first: waiting.length > 0, index: points.indexOf(reds[0]) };
  return { kind: points.every((p) => p.state === 'sent') ? 'sent' : 'send' };
}

export function approveLabel(step, { a, b, presentCount }) {
  const { group, n } = step;
  if (group === 'a') return `Approve ${n} for ${a.short}`;
  if (group === 'b') return `Approve ${n} for ${b.short}`;
  if (group === 'together') return `Approve ${n} together`;
  if (group === 'group' && presentCount) return `Approve ${n} for the ${presentCount} present`;
  return `Approve ${n} point${n === 1 ? '' : 's'}`;
}

// After an approval: the first point still to look at, group by group.
export function nextIndex(points) {
  for (const g of ORDER) {
    const i = points.findIndex((p) => p.audience === g && (p.state === 'waiting' || p.state === 'red'));
    if (i >= 0) return i;
  }
  return Math.max(0, points.length - 1);
}

// Where the tab opens: on the red point when only that is left, else on the
// first point to approve.
export function startIndex(points) {
  const wait = points.findIndex((p) => p.state === 'waiting');
  if (wait >= 0) return wait;
  return Math.max(0, points.findIndex((p) => p.state === 'red'));
}

// Who a lesson goes to: "Alexandra and Jian Jun". A guest gets nothing yet.
export function recipients(lesson, presentCount) {
  if (lesson.kind === 'group') {
    const n = presentCount || 0;
    return { text: n === 1 ? 'The student present' : `The ${n} students present`, sent: `the ${n} present`, many: n !== 1 };
  }
  const names = [lesson.a, lesson.b].filter((p) => p && !p.guest).map((p) => p.short);
  return { text: names.join(' and '), sent: names.join(' and '), many: names.length > 1 };
}
