// A lesson's Summary, as the student's lesson detail draws it (board DL-ClassDetail):
//   { version: 1, intro, story,
//     key_points: [{ kind, title, bullets: [string], quote }],
//     watch_out: [{ mistake, fix }],
//     next_lesson }
// New lessons carry it whole in class_inputs.summary_json (written by the
// server). Older ones only have the class_summary text yoda-extract writes:
//   overview paragraph, blank line, "Topics covered:" + "• " bullets, then
//   optional "Drills:", "Watch out:", "Next session focus:" sections.
// summaryFrom() returns the structured shape either way; empty parts are
// empty strings / arrays / null, so the screen can hide them.
// (Named …Data.js: macOS is case-insensitive, so it can't sit next to
// LessonSummary.js as lessonSummary.js.)

export const KEY_POINT_KINDS = [
  'bounce', 'connection', 'timing', 'body', 'footwork', 'arms', 'musicality', 'posture', 'general',
];
const MAX_BULLETS = 5;

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const strList = (v) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);

const EMPTY = { version: 1, intro: '', story: '', key_points: [], watch_out: [], next_lesson: null };

// summary_json may arrive as an object (jsonb) or as a string.
function readJson(raw) {
  let v = raw;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { return null; }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const keyPoints = (Array.isArray(v.key_points) ? v.key_points : [])
    .map((k) => ({
      kind: KEY_POINT_KINDS.includes(k?.kind) ? k.kind : 'general',
      title: str(k?.title),
      bullets: strList(k?.bullets).slice(0, MAX_BULLETS),
      quote: str(k?.quote) || null,
    }))
    .filter((k) => k.title && (k.bullets.length > 0 || k.quote));
  const watchOut = (Array.isArray(v.watch_out) ? v.watch_out : [])
    .map((w) => (typeof w === 'string' ? { mistake: str(w), fix: '' } : { mistake: str(w?.mistake), fix: str(w?.fix) }))
    .filter((w) => w.mistake);
  const out = {
    version: 1,
    intro: str(v.intro),
    story: str(v.story),
    key_points: keyPoints,
    watch_out: watchOut,
    next_lesson: str(v.next_lesson) || null,
  };
  return isSummaryEmpty(out) ? null : out;
}

// First sentence / the rest. A sentence ends at . ! or ? followed by a space
// and a capital (or an opening quote / bracket).
function splitFirstSentence(text) {
  const m = /^([\s\S]+?[.!?])\s+(?=[A-Z"“‘(])/.exec(text);
  if (!m) return [text, ''];
  return [m[1].trim(), text.slice(m[0].length).trim()];
}

const words = (t) => t.split(/\s+/).filter(Boolean).length;

// "Stepping in front of him in the pivot, instead of staying on his left."
//   → mistake "Stepping in front of him in the pivot," + fix "instead of …".
// Split at the first sentence end, else at the first comma — only when both
// halves read as phrases (3+ words); otherwise the whole line is the mistake.
function splitWatchOut(line) {
  const [first, rest] = splitFirstSentence(line);
  if (rest && words(first) >= 3 && words(rest) >= 3) return { mistake: first, fix: rest };
  const c = line.indexOf(',');
  if (c > 0) {
    const a = line.slice(0, c + 1).trim();
    const b = line.slice(c + 1).trim();
    if (words(a) >= 3 && words(b) >= 3) return { mistake: a, fix: b };
  }
  return { mistake: line, fix: '' };
}

const HEADERS = [
  ['topics', /^topics covered\s*:?\s*$/i],
  ['drills', /^drills?\s*:?\s*$/i],
  ['watch', /^watch[\s-]?out( for)?\s*:?\s*$/i],
  ['next', /^next (session|lesson)( focus)?\s*:?\s*$/i],
  ['overview', /^overview\s*:?\s*$/i],
];
const BULLET = /^\s*(?:[•\-*·]|\d+[.)])\s+/;

function parseLegacy(text) {
  const t = str(text);
  if (!t) return null;
  const sections = { overview: [], topics: [], drills: [], watch: [], next: [] };
  let cur = 'overview';
  for (const raw of t.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const head = HEADERS.find(([, re]) => re.test(line));
    if (head) { cur = head[0]; continue; }
    if (cur === 'overview') {
      sections.overview.push(line.replace(BULLET, ''));
    } else if (BULLET.test(line)) {
      sections[cur].push(line.replace(BULLET, '').trim());
    } else if (sections[cur].length) {
      // A wrapped bullet: glue it to the one before.
      sections[cur][sections[cur].length - 1] += ` ${line}`;
    } else {
      sections[cur].push(line);
    }
  }

  const overview = sections.overview.join(' ').replace(/\s+/g, ' ').trim();
  const [intro, story] = overview ? splitFirstSentence(overview) : ['', ''];

  // Topics covered → "What you worked on" (+ "More from the lesson" past 4).
  const keyPoints = [];
  for (let i = 0; i < sections.topics.length; i += MAX_BULLETS) {
    keyPoints.push({
      kind: 'general',
      title: i === 0 ? 'What you worked on' : 'More from the lesson',
      bullets: sections.topics.slice(i, i + MAX_BULLETS),
      quote: null,
    });
  }
  if (sections.drills.length) {
    keyPoints.push({ kind: 'general', title: 'Drills', bullets: sections.drills.slice(0, MAX_BULLETS), quote: null });
  }

  return {
    version: 1,
    intro,
    story,
    key_points: keyPoints,
    watch_out: sections.watch.map(splitWatchOut).filter((w) => w.mistake),
    next_lesson: sections.next[0] || null,
  };
}

export function isSummaryEmpty(sum) {
  return !sum || !(sum.intro || sum.story || sum.key_points.length || sum.watch_out.length || sum.next_lesson);
}

// summary_json when it is valid, else the parsed class_summary text.
export function summaryFrom(item) {
  if (!item) return EMPTY;
  return readJson(item.summary_json) || parseLegacy(item.class_summary) || EMPTY;
}
