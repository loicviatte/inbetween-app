// Live competition data (migrations 20261212a/c): reads the real tables and
// returns the SAME shapes as demo.js, so every screen works with either.
// Writes go through the checked RPCs; the AI parts through edge functions.
// Only used when data.js says the account is on live data.
import { supabase } from '../../services/supabase/client';
import { ROUNDS } from './demo';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ROUND_CODES = ['round_1', 'round_2', 'round_3', 'round_4', 'round_5', 'quarter_final', 'semi_final', 'final', 'did_not_dance'];
export const roundLabel = (code) => ROUNDS[ROUND_CODES.indexOf(code)] || '';
export const roundCode = (label) => ROUND_CODES[ROUNDS.indexOf(label)] || null;

const d = (iso) => new Date(`${iso}T12:00:00`);
export const dayLabel = (iso) => { const x = d(iso); return `${DAYS[x.getDay()]} ${x.getDate()} ${MONTHS[x.getMonth()]}`; };
const badge = (iso) => { const x = d(iso); return { day: String(x.getDate()), month: MONTHS[x.getMonth()] }; };
const todayIso = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
const daysBetween = (a, b) => Math.round((d(b) - d(a)) / 86400000);
const first = (name) => (name || '').trim().split(/\s+/)[0] || '';
const initialsOf = (name) => (name || '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
export function ordinal(n) {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
}
const placeText = (place, tied) => (place ? `${tied ? '=' : ''}${ordinal(Math.floor(place))}` : null);

async function me() {
  const { data } = await supabase.auth.getUser();
  return data?.user?.id || null;
}

function dateRange(days) {
  if (!days.length) return '';
  if (days.length === 1 || days[0] === days[days.length - 1]) return dayLabel(days[0]);
  return `${dayLabel(days[0])} – ${dayLabel(days[days.length - 1])}`;
}

// One competition row (with categories, dancers, my debriefs and results) → demo shape.
function shape(c, uid, names, debriefs, results) {
  const cats = [...(c.competition_categories || [])].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.position - b.position));
  const days = [...new Set(cats.map((k) => k.day))];
  const firstDay = days[0];
  const lastDay = days[days.length - 1];
  const mine = (c.competition_dancers || []).find((x) => x.user_id === uid);
  const past = lastDay ? lastDay < todayIso() : false;
  const myDebriefs = cats.map((k) => debriefs[k.id]).filter(Boolean);
  const finals = myDebriefs.filter((b) => b.round === 'final');
  const bestDebrief = [...myDebriefs].sort((a, b) => ROUND_CODES.indexOf(b.round) - ROUND_CODES.indexOf(a.round) || (a.place || 99) - (b.place || 99))[0];
  const bestResult = cats.map((k) => results[k.id]).filter(Boolean).sort((a, b) => (a.final_place || 99) - (b.final_place || 99))[0];
  const addedBy = c.added_by && c.added_by !== uid ? first(names[c.added_by]) : null;
  return {
    id: c.id,
    name: c.name,
    venue: c.venue,
    town: c.venue,
    dates: dateRange(days),
    firstDay: firstDay ? dayLabel(firstDay) : '',
    firstIso: firstDay,
    lastIso: lastDay,
    badge: firstDay ? badge(firstDay) : { day: '', month: '' },
    days: firstDay ? daysBetween(firstDay, lastDay) + 1 : 0,
    daysLeft: firstDay ? daysBetween(todayIso(), firstDay) : null,
    couple: cats.some((k) => k.partnering === 'couple'),
    addedBy,
    pending: !!mine && !mine.confirmed_at,
    past,
    categoryCount: cats.length,
    best: bestResult?.final_place ? placeText(bestResult.final_place, bestResult.final_place_tied) : bestDebrief?.place ? placeText(bestDebrief.place, bestDebrief.place_tied) : null,
    bestRound: bestDebrief ? roundLabel(bestDebrief.round) : null,
    finals: finals.length,
    marksAdded: cats.some((k) => results[k.id]),
    debriefed: cats.length > 0 && cats.every((k) => debriefs[k.id]),
    dancers: (c.competition_dancers || []).map((x) => ({ id: x.user_id, role: x.role, name: names[x.user_id] || '', first: first(names[x.user_id]) })),
    categories: cats.map((k, i) => ({
      id: k.id,
      name: [k.age_group, k.level, k.discipline === 'latin' ? 'Latin' : 'Ballroom'].filter(Boolean).join(' '),
      discipline: k.discipline === 'latin' ? 'Latin' : 'Ballroom',
      level: k.level,
      ageGroup: k.age_group,
      dancing: k.partnering,
      coupleId: k.couple_id,
      day: dayLabel(k.day),
      iso: k.day,
      dayIndex: daysBetween(firstDay, k.day) + 1,
      position: i,
      debrief: debriefs[k.id] ? {
        round: roundLabel(debriefs[k.id].round),
        place: debriefs[k.id].place,
        nCouples: debriefs[k.id].n_couples || null,
        tied: debriefs[k.id].place_tied,
        withdrew: debriefs[k.id].withdrew,
      } : null,
      result: results[k.id] || null,
    })),
  };
}

const COMP_SELECT = 'id, name, venue, added_by, created_at, competition_categories(id, discipline, level, age_group, partnering, couple_id, day, position), competition_dancers(user_id, role, confirmed_at)';

// The competitions of one dancer (me by default), shaped, with lists.
export async function fetchCompetitions(dancerId) {
  const uid = await me();
  const who = dancerId || uid;
  if (!who) return { list: { upcoming: [], past: [] }, byId: {} };
  const { data: rows, error } = await supabase
    .from('competition_dancers').select(`competition_id, competitions(${COMP_SELECT})`).eq('user_id', who);
  if (error) throw error;
  const comps = (rows || []).map((r) => r.competitions).filter(Boolean);
  const catIds = comps.flatMap((c) => (c.competition_categories || []).map((k) => k.id));
  const userIds = [...new Set(comps.flatMap((c) => [c.added_by, ...(c.competition_dancers || []).map((x) => x.user_id)]).filter(Boolean))];
  const [deb, res, us] = await Promise.all([
    catIds.length ? supabase.from('competition_debriefs').select('*').in('category_id', catIds).eq('user_id', who) : { data: [] },
    catIds.length ? supabase.from('competition_results').select('*').in('category_id', catIds) : { data: [] },
    userIds.length ? supabase.from('users').select('id, name').in('id', userIds) : { data: [] },
  ]);
  const debriefs = Object.fromEntries((deb.data || []).map((b) => [b.category_id, b]));
  const results = Object.fromEntries((res.data || []).map((r) => [r.category_id, r]));
  const names = Object.fromEntries((us.data || []).map((u) => [u.id, u.name]));
  const byId = {};
  for (const c of comps) byId[c.id] = shape(c, who, names, debriefs, results);
  const all = Object.values(byId);
  const upcoming = all.filter((c) => !c.past).sort((a, b) => (a.firstIso < b.firstIso ? -1 : 1)).map((c) => c.id);
  const past = all.filter((c) => c.past).sort((a, b) => (a.firstIso > b.firstIso ? -1 : 1)).map((c) => c.id);
  return { list: { upcoming, past }, byId };
}

// Home: the nearest upcoming competition as a countdown card (rule 9).
export function homeCardFrom(data, prepDays = 7, plan = null) {
  const next = data.list.upcoming.map((id) => data.byId[id])[0];
  if (!next) {
    return { state: 'add', name: 'Competitions', sub: 'Add your next one: a countdown, and a plan from your coach', label: 'Competitions. Add your next competition' };
  }
  const more = data.list.upcoming.length - 1;
  if (next.pending) {
    return { state: 'pending', competitionId: next.id, name: next.name, sub: `From ${next.addedBy || 'your coach'} · not confirmed`, label: `${next.addedBy || 'Your coach'} added the ${next.name} for you. Review and confirm to start the countdown` };
  }
  const days = next.daysLeft;
  if (plan) {
    return { state: 'plan', competitionId: next.id, name: next.name, sub: `Corrections kept until ${dayLabel(plan.ends_on)}`, days, label: `${next.name} in ${days} days. Corrections kept until ${dayLabel(plan.ends_on)}. Open the competition` };
  }
  const prep = days <= prepDays;
  return {
    state: prep ? 'prep' : 'far',
    competitionId: next.id,
    name: next.name,
    sub: prep ? `Preparation week · ${next.firstDay}` : `${next.firstDay}${more > 0 ? ` · ${more} more after` : ''}`,
    days,
    label: `${next.name} in ${days} days, ${next.firstDay}. Open the competition`,
  };
}

// Calendar rows (CP-S-Calendar).
export function calendarFrom(data) {
  return Object.values(data.byId).filter((c) => !c.pending && c.firstIso).map((c) => ({
    id: c.id, name: c.name, start: c.firstIso, end: c.lastIso, badge: c.badge,
    range: c.days > 1 ? `${c.badge.day} – ${d(c.lastIso).getDate()} ${MONTHS[d(c.lastIso).getMonth()]}` : `${c.badge.day} ${c.badge.month}`,
    meta: [c.town, c.days > 1 ? `${c.days} days` : null, `${c.categoryCount} ${c.categoryCount === 1 ? 'category' : 'categories'}`].filter(Boolean).join(' · '),
    result: c.best ? `${c.best} · best result` : null,
  }));
}

// ─── writes ──────────────────────────────────────────────────────────────────
// categories: [{ id?, discipline: 'Latin'|'Ballroom', level, ageGroup, dancing, iso, coupleId }]
const catJson = (cats) => cats.map((k) => ({
  ...(k.id && !String(k.id).startsWith('new-') ? { id: k.id } : {}),
  discipline: k.discipline === 'Latin' ? 'latin' : 'standard',
  level: k.level || '', age_group: k.ageGroup || '', partnering: k.dancing, couple_id: k.dancing === 'couple' ? k.coupleId || null : null,
  day: k.iso,
}));

export async function addCompetition({ forUserId, name, venue, categories, eventId }) {
  const uid = await me();
  const { data, error } = await supabase.rpc('competition_add', {
    p_for: forUserId || uid, p_name: name, p_venue: venue || '', p_categories: catJson(categories),
    ...(eventId ? { p_event: eventId } : {}),
  });
  if (error) throw error;
  return data;
}
export async function updateCompetition(id, { name, venue, categories }) {
  const { error } = await supabase.rpc('competition_update', { p_comp: id, p_name: name, p_venue: venue || '', p_categories: catJson(categories) });
  if (error) throw error;
}
export async function confirmCompetition(id) {
  const { error } = await supabase.rpc('competition_confirm', { p_comp: id });
  if (error) throw error;
}
export async function deleteCompetition(id) {
  const { error } = await supabase.rpc('competition_delete', { p_comp: id });
  if (error) throw error;
}
// feel: index in FEELINGS (0..4) or null
export async function saveDebrief(categoryId, { round, place, nCouples, tied, withdrew, feel, words, voicePath }) {
  const { error } = await supabase.rpc('competition_save_debrief', {
    p_category: categoryId, p_round: roundCode(round), p_place: place ? Number(place) : null, p_n_couples: nCouples ? Number(nCouples) : null, p_tied: !!tied,
    p_withdrew: !!withdrew, p_feel: feel == null ? null : feel + 1, p_words: words || null, p_voice_path: voicePath || null,
  });
  if (error) throw error;
}
export async function fetchFeelings(categoryIds, userId) {
  if (!categoryIds.length) return {};
  const { data } = await supabase.from('competition_feelings').select('*').in('category_id', categoryIds).eq('user_id', userId);
  return Object.fromEntries((data || []).map((f) => [f.category_id, f]));
}

// The dancer's couple (for couple categories).
export async function myCoupleId() {
  const uid = await me();
  const { data } = await supabase.from('couples').select('id').or(`user_a_id.eq.${uid},user_b_id.eq.${uid}`).is('unpaired_at', null).limit(1);
  return data?.[0]?.id || null;
}

// ─── coach ───────────────────────────────────────────────────────────────────
export async function fetchPrepDays(studentId) {
  const { data } = await supabase.from('competition_prep_days').select('days').eq('student_id', studentId).maybeSingle();
  if (data?.days) return data.days;
  const { data: s } = await supabase.from('competition_settings').select('default_prep_days').maybeSingle();
  return s?.default_prep_days || 7;
}
export async function setPrepDays(studentId, days) {
  const { error } = await supabase.rpc('coach_set_prep_days', { p_student: studentId, p_days: days });
  if (error) throw error;
}

// Plans waiting for my answer, with their points and names (CP-C-Todo, CP-C-Plan).
export async function fetchCoachPlans(status = 'waiting') {
  const uid = await me();
  const { data: plans } = await supabase.from('competition_plans')
    .select('id, competition_id, student_id, status, opens_on, ends_on, competitions(name, competition_categories(day)), competition_plan_points(position, focus_point_id, focus_points(id, name, subtitle, dance))')
    .eq('coach_id', uid).eq('status', status).order('ends_on');
  const ids = [...new Set((plans || []).map((p) => p.student_id))];
  const { data: us } = ids.length ? await supabase.from('users').select('id, name').in('id', ids) : { data: [] };
  const names = Object.fromEntries((us || []).map((u) => [u.id, u.name]));
  return (plans || []).map((p) => {
    const days = (p.competitions?.competition_categories || []).map((k) => k.day).sort();
    const firstDay = days[0] || p.ends_on;
    const left = daysBetween(todayIso(), firstDay);
    const resume = d(p.ends_on); resume.setDate(resume.getDate() + 1);
    return {
      competitionId: p.competition_id,
      daysLeft: left,
      date: dayLabel(firstDay),
      resumeOn: `${DAYS[resume.getDay()]} ${resume.getDate()} ${MONTHS[resume.getMonth()]}`,
      id: p.id,
      studentId: p.student_id,
      student: names[p.student_id] || '',
      initials: initialsOf(names[p.student_id]),
      competition: p.competitions?.name || '',
      sub: `${names[p.student_id] || ''} · ${p.competitions?.name || ''} in ${left} days`,
      answerBy: `Answer before ${dayLabel(firstDay)}`,
      answerDay: dayLabel(firstDay),
      points: `${(p.competition_plan_points || []).length} focus points`,
      items: [...(p.competition_plan_points || [])].sort((a, b) => a.position - b.position).map((x) => ({
        id: x.focus_point_id, name: x.focus_points?.name || '', note: x.focus_points?.subtitle || '', dance: (x.focus_points?.dance || []).join(', '),
      })),
    };
  });
}
export async function answerPlan(planId, accept, pointIds) {
  const { error } = await supabase.rpc('coach_answer_plan', { p_plan: planId, p_accept: accept, p_points: pointIds || [] });
  if (error) throw error;
}
// "Alexandra deleted the UK Open": unread competition_deleted notifications.
export async function fetchDeletedNotices() {
  const uid = await me();
  const { data } = await supabase.from('notifications').select('id, body, created_at, data')
    .eq('user_id', uid).eq('type', 'competition_deleted').eq('read', false).order('created_at', { ascending: false });
  return (data || []).map((n) => ({ id: n.id, initials: initialsOf(n.body), title: n.body, sub: 'Today', facts: ['Plan stopped', 'Focus points back to normal'] }));
}
export async function dismissNotice(id) {
  await supabase.from('notifications').update({ read: true }).eq('id', id);
}
// The coach's calendar: every competition I can see that is not mine.
export async function fetchCoachCalendar() {
  const uid = await me();
  const { data } = await supabase.from('competitions').select(`${COMP_SELECT}`);
  const comps = (data || []).filter((c) => !(c.competition_dancers || []).some((x) => x.user_id === uid));
  const ids = [...new Set(comps.flatMap((c) => (c.competition_dancers || []).map((x) => x.user_id)))];
  const { data: us } = ids.length ? await supabase.from('users').select('id, name').in('id', ids) : { data: [] };
  const names = Object.fromEntries((us || []).map((u) => [u.id, u.name]));
  return comps.map((c) => shape(c, null, names, {}, {})).filter((c) => c.firstIso).map((c) => ({
    id: c.id, name: c.name, start: c.firstIso, end: c.lastIso, badge: c.badge,
    meta: `${c.dates} · ${c.dancers.map((x) => x.name).join(', ')}`, students: c.dancers.length,
    studentId: c.dancers[0]?.id, studentName: c.dancers[0]?.name, past: c.past, pending: c.pending,
  }));
}
// Lesson ideas (rule 53).
export async function fetchIdeas() {
  const uid = await me();
  const { data } = await supabase.from('competition_lesson_ideas')
    .select('*, competition_results(category_id, competition_categories(level, age_group, discipline, competitions(name)))')
    .eq('coach_id', uid).eq('status', 'proposed').order('created_at', { ascending: false });
  const rows = data || [];
  const sids = [...new Set(rows.map((r) => r.student_id))];
  const fids = [...new Set(rows.flatMap((r) => r.focus_point_ids || []))];
  const [{ data: us }, { data: fps }] = await Promise.all([
    sids.length ? supabase.from('users').select('id, name').in('id', sids) : { data: [] },
    fids.length ? supabase.from('focus_points').select('id, name').in('id', fids) : { data: [] },
  ]);
  const name = (id) => (us || []).find((x) => x.id === id)?.name || '';
  const fp = (id) => (fps || []).find((x) => x.id === id)?.name;
  return rows.map((r) => {
    const k = r.competition_results?.competition_categories;
    const cat = k ? [k.age_group, k.level, k.discipline === 'latin' ? 'Latin' : 'Ballroom'].filter(Boolean).join(' ') : '';
    return {
      id: r.id, studentId: r.student_id, who: name(r.student_id), initials: initialsOf(name(r.student_id)),
      from: [k?.competitions?.name, cat].filter(Boolean).join(' · '),
      finding: r.finding, idea: r.idea, short: r.short,
      linked: (r.focus_point_ids || []).map(fp).filter(Boolean),
    };
  });
}
export async function answerIdea(id, status, idea, short) {
  const { error } = await supabase.rpc('coach_answer_lesson_idea', { p_idea: id, p_status: status, p_idea_text: idea || null, p_short: short || null });
  if (error) throw error;
}
// The student's idea for Home (rule 56).
export async function fetchMyNextIdea() {
  const uid = await me();
  const { data } = await supabase.from('competition_lesson_ideas').select('id, short, idea').eq('student_id', uid).eq('status', 'added')
    .order('answered_at', { ascending: false }).limit(1);
  return data?.[0] || null;
}
// My accepted plan, if any, for Home.
export async function fetchMyPlan() {
  const uid = await me();
  const { data } = await supabase.from('competition_plans')
    .select('id, competition_id, ends_on, coach_id, competitions(name), competition_plan_points(focus_point_id, done_at)')
    .eq('student_id', uid).eq('status', 'accepted').gte('ends_on', todayIso()).order('ends_on').limit(1);
  const p = data?.[0];
  if (!p) return null;
  const { data: c } = await supabase.from('users').select('name').eq('id', p.coach_id).maybeSingle();
  const pts = p.competition_plan_points || [];
  return {
    id: p.id, ends_on: p.ends_on, competitionId: p.competition_id, competitionName: p.competitions?.name || '',
    approvedBy: first(c?.name), total: pts.length, done: pts.filter((x) => x.done_at).length, pointIds: pts.map((x) => x.focus_point_id),
  };
}

// ─── edge functions ──────────────────────────────────────────────────────────
async function invoke(fn, body) {
  const { data: s } = await supabase.auth.getSession();
  const token = s?.session?.access_token;
  const url = `${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/${fn}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', apikey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
  return json;
}
export const fetchProgress = (studentId, style, viewer) => invoke('competition-progress', { student_id: studentId, style, viewer });
export const fetchReading = (categoryId) => invoke('competition-progress', { action: 'reading', category_id: categoryId });
// sourcePaths: several files read as one document (one PDF per round).
export const findMarks = (competitionId, { url, sourcePath, sourcePaths, coupleNumber, shared }) => invoke('competition-marks-import', shared
  ? { action: 'find', competition_id: competitionId, shared: true, couple_number: coupleNumber || undefined }
  : sourcePaths?.length > 1
    ? { action: 'find', competition_id: competitionId, source_paths: sourcePaths, couple_number: coupleNumber || undefined }
    : { action: 'find', competition_id: competitionId, url, source_path: sourcePath || sourcePaths?.[0], couple_number: coupleNumber || undefined });

// The same competition, added by other dancers: suggestions while typing its name.
// [{ id, name, venue, firstDay, lastDay, hasResults }]
export async function searchEvents(q) {
  if (String(q || '').trim().length < 3) return [];
  const { data, error } = await supabase.rpc('competition_event_search', { p_q: q });
  if (error) throw error;
  return (data || []).map((e) => ({
    id: e.id, name: e.name, venue: e.venue || '', firstDay: e.first_day, lastDay: e.last_day, hasResults: !!e.has_results,
    when: e.first_day ? dateRange([e.first_day, e.last_day || e.first_day]) : '',
  }));
}
// How many verified result sheets (two matching uploads) the same event has (0 when none).
export async function sharedResults(competitionId) {
  const { data, error } = await supabase.rpc('competition_shared_results', { p_comp: competitionId });
  if (error) return 0;
  return data || 0;
}
// picks: [{ key, category_id }] — one confirmation for every category (rule 21).
export const confirmMarks = (importId, picks) => invoke('competition-marks-import', { action: 'confirm', import_id: importId, picks });
export const marksStatus = (importId) => invoke('competition-marks-import', { action: 'status', import_id: importId });

// Upload a voice note or a result PDF to the private bucket, under my id.
export async function uploadFile(localUri, ext, contentType) {
  const uid = await me();
  // Several files go up one after the other: a random tail keeps their names apart.
  const path = `${uid}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const body = await (await fetch(localUri)).arrayBuffer();
  const { error } = await supabase.storage.from('competition-files').upload(path, body, { contentType, upsert: false });
  if (error) throw error;
  return path;
}

// 'Latin' / 'Ballroom' from the profile; both when 'Latin & Ballroom' or unset.
export function stylesOf(danceStyle) {
  const ds = String(danceStyle || '').toLowerCase();
  if (ds === 'latin') return ['Latin'];
  if (ds === 'ballroom' || ds === 'standard') return ['Ballroom'];
  return ['Latin', 'Ballroom'];
}

// My partner and my coach (first names) for the screens' sentences.
export async function fetchMyPeople() {
  const uid = await me();
  const { data: u } = await supabase.from('users').select('name, dance_style, latin_coach_id, ballroom_coach_id, health_consent_withdrawn_at').eq('id', uid).maybeSingle();
  const { data: c } = await supabase.from('couples').select('user_a_id, user_b_id').or(`user_a_id.eq.${uid},user_b_id.eq.${uid}`).is('unpaired_at', null).limit(1);
  const partnerId = c?.[0] ? (c[0].user_a_id === uid ? c[0].user_b_id : c[0].user_a_id) : null;
  const ids = [u?.latin_coach_id, u?.ballroom_coach_id, partnerId].filter(Boolean);
  const { data: us } = ids.length ? await supabase.from('users').select('id, name').in('id', ids) : { data: [] };
  const name = (id) => (us || []).find((x) => x.id === id)?.name || '';
  const coachName = name(u?.latin_coach_id) || name(u?.ballroom_coach_id);
  // A parent link: 'full' (a child's profile) or 'focus_only' (a 16-17 year
  // old with their own account: the parent sees places and rounds, not words).
  const { data: gl } = await supabase.from('guardians').select('access').eq('child_id', uid);
  const links = gl || [];
  return {
    minor: links.some((x) => x.access !== 'focus_only'),
    teen: links.length > 0 && links.every((x) => x.access === 'focus_only'),
    healthWithdrawn: !!u?.health_consent_withdrawn_at,
    // The styles she dances (profile): only these are offered in competitions.
    styles: stylesOf(u?.dance_style),
    me: { name: u?.name || '', first: first(u?.name), initials: initialsOf(u?.name) },
    partner: partnerId ? { id: partnerId, name: name(partnerId), first: first(name(partnerId)), initials: initialsOf(name(partnerId)) } : null,
    coach: coachName ? { name: coachName, first: first(coachName), initials: initialsOf(coachName) } : null,
  };
}

// A student's focus points the coach can add to a plan (active ones).
export async function fetchStudentFocusPoints(studentId) {
  const { data } = await supabase.from('focus_points').select('id, name, subtitle, dance')
    .eq('user_id', studentId).eq('status', 'active').eq('is_deleted', false).order('created_at', { ascending: false }).limit(40);
  return (data || []).map((f) => ({ id: f.id, name: f.name, note: f.subtitle || '', dance: (f.dance || []).join(', ') }));
}
