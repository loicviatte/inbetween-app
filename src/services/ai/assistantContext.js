// What the app assistant (DX-AI-Student / DX-AI-Coach) knows about the person
// using it: loaded when the sheet opens, turned into the system prompt, the
// opening line and the suggestion chips. Every call still goes through the
// ai-chat proxy (callClaudeChat), so no key ships in the app.
import { supabase } from '../supabase/client';
import {
  getTeacherContextForAI,
  getLessonReadiness,
  getTrainingSessionsThisWeek,
  getFocusPoints,
  getMyCoach,
} from '../../storage/storage';
import { getMyStudents, getPendingQuestions, getPendingFocusPoints, getPendingCoachRequests } from '../../storage/coachStorage';
import { getPendingCoupleFocusPoints } from '../../storage/coupleStorage';
import { getPendingCoupleLessons } from '../couple/coachAudience';
import { longDate } from '../../utils/dates';

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const word = (n) => WORDS[n] ?? String(n);
const first = (name) => (name || '').trim().split(/\s+/)[0] || '';
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const clip = (s, n) => (s && s.length > n ? `${s.slice(0, n)}…` : s || '');

// The tag the model may end an answer with, to point at what it used
// ([[L2]] a lesson, [[S3]] a student). Shown as the source chip.
const REF_RULE =
  'When your answer relies on one specific lesson or student listed above, end it with its tag ' +
  'on its own, exactly like [[L2]] or [[S3]], once, and never mention the tag otherwise.';

// The coach can answer a waiting question from the chat. The model only
// DRAFTS: the app shows the draft with a Send button, and nothing reaches the
// student until the coach taps it.
const REPLY_RULE =
  'The coach can answer a waiting question here. When the coach tells you what to answer, or asks you to ' +
  'draft an answer to one of the questions above, write the reply as the coach would say it to that student ' +
  '(first person, warm, short, in the language of the question) and put it, exactly once, at the very end of your ' +
  'message between [[REPLY Q1]] and [[/REPLY]] using that question\'s tag. Before the block, ask in one short ' +
  'sentence whether they want you to send it to the student, by first name. Never say it was sent: the coach ' +
  'sends it with a button. Only draft a reply for a question listed above, and only when the coach wants to answer it.';

// Everything else the coach can do from the chat. Same principle: the model
// proposes ONE action, the app shows it as a card, the coach confirms it.
const ACTION_RULE =
  'You can also propose an action the coach can confirm with one tap. Only when the coach asks for it (or clearly agrees ' +
  'to your suggestion), end your message with exactly one block, after one short sentence asking to confirm. Never say it is done. ' +
  'The blocks, using the tags listed above:\n' +
  '[[ACTION approve F1]][[/ACTION]] approve a focus point as it is.\n' +
  '[[ACTION edit F1]]{"name": "new title", "subtitle": "new one line cue"}[[/ACTION]] change it and approve it (keep a field out to leave it).\n' +
  '[[ACTION reject F1]]short reason for the student[[/ACTION]] decline it (the student is told, with the reason).\n' +
  '[[ACTION approve_all S1]][[/ACTION]] approve every focus point waiting for that student.\n' +
  '[[ACTION approve C1]][[/ACTION]] or [[ACTION reject C1]]reason[[/ACTION]] for a couple focus point.\n' +
  '[[ACTION covered Q1]][[/ACTION]] the question was answered in a lesson; [[ACTION dismiss Q1]][[/ACTION]] drop it without an answer.\n' +
  '[[ACTION accept R1]][[/ACTION]] or [[ACTION decline R1]][[/ACTION]] a student asking to link.\n' +
  'Only use tags listed above, one block per message.';

const VOICE =
  'Answer in the language the user writes in. Keep answers short: two to four sentences, plain text, ' +
  'no lists, no markdown, no emojis. Be warm and concrete. Never invent facts that are not in the context; ' +
  'if you do not know, say so simply. When a request is vague ("what did my coach say", "who should I check in with"), ' +
  'answer it straight away from the most recent and most relevant facts instead of asking which one. ' +
  'Never repeat your opening line: reply to what the user just wrote, even a simple hello.';

// ─── Taste ─────────────────────────────────────────────────────────────

// The person's own taste, from their 👍 / 👎 (assistant_feedback): their most
// recent liked and disliked answers, read back so each one shapes their
// assistant over time — the length, tone and kind of answer that works for them.
async function loadTaste(userId) {
  if (!userId) return '';
  try {
    const { data } = await supabase
      .from('assistant_feedback')
      .select('rating, question, answer, updated_at')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(30);
    const rows = data || [];
    const pick = (r) => rows.filter((x) => x.rating === r).slice(0, 5)
      .map((x) => `• Q: ${clip(x.question || '(their opening)', 160)}\n  A: ${clip(x.answer, 320)}`).join('\n');
    const up = pick('up');
    const down = pick('down');
    if (!up && !down) return '';
    return `\nHOW THIS PERSON LIKES THEIR ANSWERS (from their own 👍 / 👎 — follow it)
${up ? `Answers they liked:\n${up}\n` : ''}${down ? `Answers they disliked:\n${down}\n` : ''}Match what they liked (length, tone, how concrete, how it is built) and avoid what they disliked. Do not mention these votes.\n`;
  } catch {
    return '';
  }
}

// ─── Student ──────────────────────────────────────────────────────────────

// What the dancer's own session can read directly: their name, focus points,
// coach and latest lessons. Fills in when get-teacher-context has nothing.
async function loadStudentDirect(userId) {
  if (!userId) return {};
  const [{ data: me }, focusPoints, coach, { data: lessons }] = await Promise.all([
    supabase.from('users').select('name').eq('id', userId).maybeSingle(),
    getFocusPoints().catch(() => []),
    getMyCoach().catch(() => null),
    supabase
      .from('class_inputs')
      .select('id, created_at, title, class_summary, raw_ai_json, transcript, dance, teacher_name, lesson_type')
      .or(`user_id.eq.${userId},student_id.eq.${userId},student_ids.cs.{${userId}}`)
      .not('is_deleted', 'is', true)
      .order('created_at', { ascending: false })
      .limit(6),
  ]);
  return {
    studentName: me?.name || '',
    coachName: coach?.name || null,
    focusPoints: focusPoints || [],
    studentClassInputs: lessons || [],
  };
}

export async function loadStudentAssistant() {
  const me = await supabase.auth.getUser().then(({ data }) => data?.user || null).catch(() => null);
  const [server, direct, readiness, sessionsThisWeek, taste] = await Promise.all([
    getTeacherContextForAI().catch(() => null),
    loadStudentDirect(me?.id).catch(() => ({})),
    getLessonReadiness().catch(() => null),
    getTrainingSessionsThisWeek().catch(() => 0),
    loadTaste(me?.id),
  ]);
  const pick = (k) => (Array.isArray(server?.[k]) ? (server[k].length ? server[k] : direct[k]) : (server?.[k] || direct[k]));
  const ctx = {
    studentName: pick('studentName'),
    coachName: pick('coachName'),
    focusPoints: pick('focusPoints') || [],
    studentClassInputs: pick('studentClassInputs') || [],
    coachKnowledge: server?.coachKnowledge || [],
  };

  const name = ctx?.studentName || '';
  const firstName = first(name);
  const coachFirst = first(ctx?.coachName) || 'your coach';
  const focuses = readiness?.focuses || [];
  const left = focuses.filter((f) => (f.done || 0) < (f.target || 0));
  const next = left[0] || null;

  // Lessons, newest first, tagged L1… for the source chip.
  const lessons = [...(ctx?.studentClassInputs || [])]
    .filter((c) => c?.id)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(0, 6)
    .map((c, i) => ({ ref: `L${i + 1}`, id: c.id, date: c.created_at, raw: c }));

  const fpLines = (ctx?.focusPoints || []).map((fp) => {
    const r = focuses.find((f) => f.focusPointId === fp.id);
    const bits = [`• ${fp.name}${fp.subtitle ? `: ${fp.subtitle}` : ''}`];
    if (r) bits.push(`(trained ${r.done} of ${r.target} times since the last lesson)`);
    if (fp.context) bits.push(`\n  From the lesson: ${clip(fp.context, 300)}`);
    if (fp.coach_note) bits.push(`\n  Coach note: ${fp.coach_note}`);
    if (fp.drill) bits.push(`\n  Drill: ${fp.drill}`);
    return bits.join(' ');
  }).join('\n') || 'No focus points yet.';

  const lessonLines = lessons.map(({ ref, raw }) => {
    const out = [`[${ref}] ${raw.lesson_type || 'private'} lesson, ${longDate(raw.created_at)}${raw.dance ? `, ${raw.dance}` : ''}${raw.teacher_name ? `, with ${raw.teacher_name}` : ''}`];
    if (raw.class_summary) out.push(`Summary: ${clip(raw.class_summary, 600)}`);
    try {
      const parsed = typeof raw.raw_ai_json === 'string' ? JSON.parse(raw.raw_ai_json) : raw.raw_ai_json;
      // A couple or group lesson has one entry per dancer: only this dancer's
      // corrections (never the partner's, nor a guest partner's kept ones).
      const studs = parsed?.students || [];
      const mine = studs.find((x) => x?.student_id && x.student_id === me?.id) || (studs.length === 1 ? studs[0] : null);
      const fps = mine?.focus_points ?? [];
      fps.forEach((fp) => out.push(`Correction: ${fp.title}: ${fp.subtitle || ''}${fp.context ? ` (${clip(fp.context, 200)})` : ''}`));
    } catch {}
    if (raw.transcript) out.push(`Transcript extract: ${clip(raw.transcript, 900)}`);
    return out.join('\n');
  }).join('\n\n') || 'No lessons recorded yet.';

  const knowledge = (ctx?.coachKnowledge || []).slice(0, 30).map((k) => `• ${k.content}`).join('\n');

  const greeting = !next
    ? `Hey ${firstName || 'there'}, ${focuses.length ? 'you trained every focus point since your last lesson. Nice work.' : 'no focus points yet. Ask me anything about your training.'} What would you like to look at?`
    : left.length === 1
      ? `Hey ${firstName || 'there'}, one focus point left before your next lesson: ${next.name}. Five minutes would do it. How are you feeling about it tonight?`
      : `Hey ${firstName || 'there'}, ${word(left.length)} focus points left before your next lesson, starting with ${next.name}. Five minutes would do it. How are you feeling about it tonight?`;

  const system = `You are the InBetween assistant inside the InBetween app, helping ${name || 'a dancer'} between their dance lessons${ctx?.coachName ? ` with their coach ${ctx.coachName}` : ''}. Speak as the app's assistant, never as the coach.
InBetween turns each lesson into a few focus points (corrections from the coach). The dancer trains them in short timed focus sessions; readiness is how much of their plan they trained since their last lesson.

TODAY: ${longDate(new Date().toISOString())}
READINESS: ${readiness ? `${readiness.percent}% ready, ${left.length} focus point${left.length === 1 ? '' : 's'} left before the next lesson` : 'unknown'}
SESSIONS IN THE LAST 7 DAYS: ${sessionsThisWeek}

FOCUS POINTS
${fpLines}

LESSONS (newest first)
${lessonLines}
${knowledge ? `\nHOW ${coachFirst.toUpperCase()} TEACHES\n${knowledge}\n` : ''}
You opened the conversation with: "${greeting}"

${taste}
${VOICE}
${REF_RULE}`;

  const chips = [];
  if (next) chips.push({ label: 'Start the 5-minute drill', action: 'drill', focusPointId: next.focusPointId });
  if (lessons.length) chips.push({ label: `Remind me what ${coachFirst} said`, action: 'ask' });
  chips.push({ label: 'Not tonight', action: 'close' });
  const followChips = [];
  if (next) followChips.push({ label: 'Start the 5-minute drill', action: 'drill', focusPointId: next.focusPointId });
  if (ctx?.coachName) followChips.push({ label: `Ask ${coachFirst} a question`, action: 'questions' });

  return {
    role: 'student',
    greeting,
    system,
    placeholder: 'Ask about your training',
    chips,
    followChips,
    refs: Object.fromEntries(lessons.map((l) => [l.ref, { kind: 'lesson', id: l.id, label: `From your lesson · ${shortDay(l.date)}` }])),
    userId: me?.id || null,
  };
}

// ─── Coach ────────────────────────────────────────────────────────────────

export async function loadCoachAssistant() {
  const { data: auth } = await supabase.auth.getUser();
  const coachId = auth?.user?.id || null;
  const [students, questions, meRow, taste, pendingFpsAll, pendingCoupleAll, linkReqs, coupleLessons] = await Promise.all([
    getMyStudents().catch(() => []),
    getPendingQuestions().catch(() => []),
    coachId
      ? supabase.from('users').select('name, dance_style').eq('id', coachId).maybeSingle().then((r) => r.data).catch(() => null)
      : null,
    loadTaste(coachId),
    getPendingFocusPoints().catch(() => []),
    getPendingCoupleFocusPoints().catch(() => []),
    getPendingCoachRequests().catch(() => []),
    // Couple lessons whose points still wait for "who is each one for?"
    // (Action needed): their points are not the assistant's to approve.
    getPendingCoupleLessons().catch(() => []),
  ]);
  const waitingClass = new Set((coupleLessons || []).map((l) => l.classInputId).filter(Boolean));
  const waitingPoint = new Set((coupleLessons || []).flatMap((l) => (l.points || []).map((p) => p.id)).filter(Boolean));
  const notWaiting = (f) => !waitingPoint.has(f.id) && !(f.source_class_input_id && waitingClass.has(f.source_class_input_id));
  const pendingFps = (pendingFpsAll || []).filter(notWaiting);
  const pendingCouple = (pendingCoupleAll || []).filter(notWaiting);
  const coupleWaitingCount = (coupleLessons || []).length;

  const firstName = first(meRow?.name);
  const list = (students || []).map((s, i) => ({ ...s, ref: `S${i + 1}` }));
  const toValidate = list.filter((s) => s.pendingFocusCount > 0);
  const fpCount = toValidate.reduce((n, s) => n + s.pendingFocusCount, 0);
  const qCount = (questions || []).length;
  const total = fpCount + qCount;

  const days = (iso) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) : null);
  const studentLines = list.map((s) => {
    const practice = s.lastActiveDate ? `last practised ${days(s.lastActiveDate)} days ago` : 'never practised yet';
    const lesson = s.lastClassDate ? `last lesson ${days(s.lastClassDate)} days ago` : 'no lesson yet';
    const bits = [`[${s.ref}] ${s.name}`, practice, lesson, `${s.activeFocuses} active focus points`, `overall ${s.global}/100`];
    if (s.pendingFocusCount) bits.push(`${s.pendingFocusCount} focus point${s.pendingFocusCount > 1 ? 's' : ''} waiting for validation`);
    if (s.pendingQuestions) bits.push(`${s.pendingQuestions} question${s.pendingQuestions > 1 ? 's' : ''} waiting`);
    return bits.join(', ');
  }).join('\n') || 'No students yet.';
  const qList = (questions || []).map((q, i) => ({ ...q, ref: `Q${i + 1}` }));
  // What the coach can act on from the chat, each with a tag the model uses in
  // an [[ACTION …]] block (see ACTION_RULE).
  const nameOf = Object.fromEntries(list.map((s) => [s.id, s.name]));
  const fpList = (pendingFps || []).slice(0, 30).map((f, i) => ({ ...f, ref: `F${i + 1}`, studentName: nameOf[f.user_id] || 'A student' }));
  const cfpList = (pendingCouple || []).slice(0, 20).map((f, i) => ({ ...f, ref: `C${i + 1}` }));
  const reqList = (linkReqs || []).map((r, i) => ({ ...r, ref: `R${i + 1}` }));
  const studentRef = Object.fromEntries(list.map((s) => [s.id, s.ref]));
  const fpLines = fpList.map((f) => `[${f.ref}] for ${f.studentName} [${studentRef[f.user_id] || '?'}]: "${clip(f.name, 60)}"${f.subtitle ? ` — ${clip(f.subtitle, 140)}` : ''}${f.group_fp ? ' (group lesson)' : ''}`).join('\n');
  const cfpLines = cfpList.map((f) => `[${f.ref}] for the couple ${f.coupleName}: "${clip(f.name, 60)}"${f.subtitle ? ` — ${clip(f.subtitle, 140)}` : ''}`).join('\n');
  const reqLines = reqList.map((r) => `[${r.ref}] ${r.name} asks to be your ${r.category ? `${r.category} ` : ''}student`).join('\n');
  const questionLines = qList.map((q) => `[${q.ref}] ${q.studentName}: "${clip(q.message, 240)}"`).join('\n');
  const coupleWaitLine = coupleWaitingCount
    ? `\nCOUPLE LESSONS WAITING: ${word(coupleWaitingCount)} couple lesson${coupleWaitingCount > 1 ? 's' : ''} need the coach to choose who each focus point is for. That is done in Action needed, not here: never propose an action on them.\n`
    : '';

  const parts = [];
  if (fpCount) parts.push(`${word(fpCount)} focus point${fpCount > 1 ? 's' : ''} to validate${toValidate.length === 1 ? ` for ${first(toValidate[0].name)}` : ''}`);
  if (qCount) parts.push(`${word(qCount)} question${qCount > 1 ? 's' : ''}`);
  const greeting = total
    ? `Hey ${firstName || 'there'}, ${word(total)} thing${total > 1 ? 's' : ''} need${total > 1 ? '' : 's'} you today: ${parts.join(' and ')}. Where do you want to start?`
    : `Hey ${firstName || 'there'}, nothing needs you right now. Ask me anything about your students.`;

  const system = `You are the InBetween assistant inside the InBetween app, helping ${meRow?.name || 'a dance coach'}${meRow?.dance_style ? ` (${meRow.dance_style} coach)` : ''} follow their students between lessons.
InBetween turns each lesson into a few focus points per student. Students train them in short timed sessions at home; the coach validates new focus points and answers students' questions.

TODAY: ${longDate(new Date().toISOString())}

STUDENTS
${studentLines}
${questionLines ? `\nQUESTIONS WAITING FOR AN ANSWER\n${questionLines}\n` : ''}${fpLines ? `\nFOCUS POINTS WAITING FOR YOUR VALIDATION\n${fpLines}\n` : ''}${cfpLines ? `\nCOUPLE FOCUS POINTS WAITING FOR YOUR VALIDATION\n${cfpLines}\n` : ''}${reqLines ? `\nSTUDENTS ASKING TO LINK WITH YOU\n${reqLines}\n` : ''}${coupleWaitLine}
You opened the conversation with: "${greeting}"

${taste}
${VOICE}
${REF_RULE}
${qList.length ? REPLY_RULE : ''}
${ACTION_RULE}`;

  const chips = [];
  if (toValidate.length) chips.push({ label: toValidate.length === 1 ? `Validate ${first(toValidate[0].name)}’s focus point${fpCount > 1 ? 's' : ''}` : 'Validate focus points', action: 'validate' });
  if (list.length) chips.push({ label: 'Who should I check in with?', action: 'ask' });
  chips.push({ label: 'Later', action: 'close' });
  const followChips = [];
  if (toValidate.length || qCount) followChips.push({ label: toValidate.length ? chips[0].label : 'Answer the questions', action: 'validate' });

  return {
    role: 'coach',
    greeting,
    system,
    placeholder: 'Ask about your students',
    chips,
    followChips,
    refs: Object.fromEntries(list.map((s) => [s.ref, { kind: 'student', id: s.id, name: s.name, label: `${s.name}` }])),
    // Questions the coach can answer from the chat: [[REPLY Q1]] … [[/REPLY]].
    questions: Object.fromEntries(qList.map((q) => [q.ref, { id: q.id, studentName: q.studentName, message: q.message }])),
    // Everything an [[ACTION …]] can point at, by tag.
    targets: {
      ...Object.fromEntries(qList.map((q) => [q.ref, { type: 'question', id: q.id, studentName: q.studentName, message: q.message }])),
      ...Object.fromEntries(fpList.map((f) => [f.ref, { type: 'focus', id: f.id, studentId: f.user_id, studentName: f.studentName, name: f.name, subtitle: f.subtitle || '' }])),
      ...Object.fromEntries(cfpList.map((f) => [f.ref, { type: 'coupleFocus', id: f.id, coupleId: f.couple_id, coupleName: f.coupleName, name: f.name, subtitle: f.subtitle || '' }])),
      ...Object.fromEntries(reqList.map((r) => [r.ref, { type: 'request', id: r.id, studentName: r.name, category: r.category || null }])),
      // Approve all: every point waiting for that student (the full list, not
      // the 30 shown above), by id, so the card's count is what gets approved.
      ...Object.fromEntries(list.map((s) => {
        // "Not sure it's mine" points need a decision of their own: never in approve all.
        const ids = pendingFps.filter((f) => f.user_id === s.id && f.student_flag !== 'unsure').map((f) => f.id);
        return [s.ref, { type: 'student', id: s.id, studentName: s.name, pendingCount: ids.length, fpIds: ids }];
      })),
    },
    userId: coachId,
  };
}

// The conversation as the API wants it: at most `max` turns, starting on a
// user turn (a slice can begin on an answer → 400), and never two turns of
// the same role in a row (a dropped error answer leaves two questions).
// Input: [{ role, content }] already stripped of the greeting and errors.
// chatHistory:start
export function chatHistory(turns, max = 16) {
  let out = (turns || []).filter((t) => t && (t.role === 'user' || t.role === 'assistant') && String(t.content ?? '').trim());
  out = out.slice(-max);
  while (out.length && out[0].role !== 'user') out = out.slice(1);
  const merged = [];
  for (const t of out) {
    const last = merged[merged.length - 1];
    if (last && last.role === t.role) last.content = `${last.content}\n\n${t.content}`;
    else merged.push({ role: t.role, content: String(t.content) });
  }
  return merged;
}
// chatHistory:end

// "Tue 17 Nov"
function shortDay(iso) {
  const d = new Date(iso);
  const W = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${W[d.getDay()]} ${d.getDate()} ${M[d.getMonth()]}`;
}

// Pull the trailing [[L2]] / [[S3]] tag out of an answer.
// Pulls a drafted reply out of the model's answer:
//   { text, reply: { ref: 'Q1', text } | null }
export function splitReply(text) {
  const m = /\[\[\s*REPLY\s+(Q\d+)\s*\]\]([\s\S]*?)\[\[\s*\/\s*REPLY\s*\]\]/i.exec(text || '');
  if (!m) return { text: text || '', reply: null };
  const draft = m[2].replace(/\*\*(.+?)\*\*/g, '$1').trim();
  return { text: (text || '').replace(m[0], '').trim(), reply: draft ? { ref: m[1].toUpperCase(), text: draft } : null };
}

// Pulls a proposed action out of the model's answer:
//   { text, action: { verb, ref, body } | null }
const VERBS = new Set(['approve', 'edit', 'reject', 'approve_all', 'covered', 'dismiss', 'accept', 'decline']);
export function splitAction(text) {
  const m = /\[\[\s*ACTION\s+([a-z_]+)\s+([A-Z]\d+)\s*\]\]([\s\S]*?)\[\[\s*\/\s*ACTION\s*\]\]/i.exec(text || '');
  if (!m) return { text: text || '', action: null };
  const verb = m[1].toLowerCase();
  const rest = (text || '').replace(m[0], '').trim();
  if (!VERBS.has(verb)) return { text: rest, action: null };
  return { text: rest, action: { verb, ref: m[2].toUpperCase(), body: m[3].trim() } };
}

export function splitRef(text) {
  const m = /\[\[\s*([LS]\d+)\s*\]\]/.exec(text || '');
  const clean = (text || '')
    .replace(/\[\[\s*[LS]\d+\s*\]\]/g, '')
    .replace(/\*\*(.+?)\*\*/g, '$1') // the model sometimes bolds in markdown
    .replace(/^#+\s*/gm, '')
    .trim();
  return { text: cap(clean), ref: m ? m[1] : null };
}
