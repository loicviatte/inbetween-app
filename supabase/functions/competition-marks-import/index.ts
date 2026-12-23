// competition-marks-import
//
// The dancer sends the official results (a link or a PDF/photo) and confirms
// their lines; only then are the marks saved (spec rules 20, 21, 30-32).
// Caller: the dancer (user JWT), who must be a dancer of the competition.
//
// POST { action: 'find', competition_id, url?, source_path?, source_paths?, couple_number? }
//   One of url / source_path / source_paths (several files read as one document:
//   results are often one PDF per round). Files are in the private bucket
//   'competition-files' and must start with the caller's uid.
//   Creates a competition_imports row, reads the document with Claude (first:
//   categories, rounds, judges, every couple of the categories that could be
//   the dancer's; then the full marks of the likely lines), finds the dancer's
//   lines (by number when known, else by the names of the dancer and partner,
//   and the category), stores candidates + parsed data. Nothing is written to
//   competition_results (rule 21).
//   → { import_id, status: 'found' | 'not_found', candidates: [...], categories_found }
//   → { import_id, status: 'reading' } (202) when the document takes longer than
//     ~110 s: the work goes on and the row is updated; poll with 'status'.
//
// POST { action: 'find', competition_id, shared: true, couple_number? }
//   No document: the verified sheets of the same event (competitions.event_id) —
//   two dancers of two couples sent results that agree, see crossCheck — are
//   read for this dancer (up to 3, newest first). The import
//   row points to the sheet used (shared_from) and is confirmed as usual.
//   → same shape; 404 when nobody sent results for the event yet.
//
// POST { action: 'status', import_id } → same shape as 'find' (or 'failed' + error).
//
// POST { action: 'confirm', import_id, key, category_id }
//   or { action: 'confirm', import_id, picks: [{ key, category_id }, ...] }  (one confirmation for all categories)
//   Owner of the import only. For each pick: competition_results (replaced if the
//   category already had one), rounds, final dance places, marks with the judges'
//   names. Then status 'confirmed', a 'competition_marks_saved' notification to
//   the coach of that style, and competition-lesson-ideas is called per result
//   (fire-and-forget).
//   → { import_id, status: 'confirmed', saved: [{ category_id, result_id }] }

import { callAnthropic, createClient, type SupabaseClient } from '../_shared/aiLogger.ts'
import { coachForStyle, loadCoachLinks, styleOfDiscipline } from '../_shared/competitionCoach.ts'
import {
  buildResultRows,
  type Candidate,
  candidateKey,
  type DocCategory,
  type DocMarks,
  findCandidates,
  htmlToText,
  isFetchableUrl,
  linksToFollow,
  normNumber,
  type OurCategory,
  sheetsAgree,
  type Who,
} from './parse.ts'

const MODEL = 'claude-opus-5-5'
const BUCKET = 'competition-files'
const MAX_PAGE_BYTES = 3_000_000        // one HTML page
const MAX_PAGES = 10                    // the page + the tabs/frames followed
const MAX_TEXT_CHARS = 400_000          // all pages, as text (~100k tokens)
const MAX_FILE_BYTES = 20 * 1024 * 1024 // the bucket's own limit
const MAX_FILES = 10                    // one import: a PDF or a photo per round
const MAX_TOTAL_BYTES = 20 * 1024 * 1024 // all files together (the model request stays under its limit)
const FETCH_TIMEOUT_MS = 15_000
const MAX_MARK_LINES = 8                // lines whose full marks are read in 'find'
const WAIT_MS = 110_000                 // answer 'reading' after this, keep working
const DAILY_IMPORTS = 15                // per dancer, each one is two model reads

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

type Json = Record<string, unknown>
type Parsed = { version: 1; who: Who; categories: DocCategory[]; marks: Record<string, DocMarks> }
type FileSource =
  | { kind: 'pdf'; data: string }
  | { kind: 'image'; data: string; media_type: string }
type Source =
  | { kind: 'text'; text: string; url: string }
  | { kind: 'pdf'; data: string }
  | { kind: 'image'; data: string; media_type: string }
  | { kind: 'many'; parts: FileSource[] }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  const auth = req.headers.get('Authorization') ?? ''
  if (!auth.startsWith('Bearer ')) return json({ error: 'Unauthorized' }, 401)
  const sb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY)
  const { data: { user } } = await sb.auth.getUser(auth.slice(7))
  if (!user) return json({ error: 'Unauthorized' }, 401)

  let body: Json
  try { body = await req.json() } catch { return json({ error: 'Invalid JSON' }, 400) }
  try {
    switch (body.action) {
      case 'find': return await find(sb, user.id, body)
      case 'status': return await status(sb, user.id, body)
      case 'confirm': return await confirm(sb, user.id, body)
      default: return json({ error: 'Unknown action' }, 400)
    }
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status)
    console.error('[competition-marks-import]', e instanceof Error ? e.message : e)
    return json({ error: 'Something went wrong. Try again in a minute.' }, 500)
  }
})

// ─── find ───────────────────────────────────────────────────────────────────

async function find(sb: SupabaseClient, uid: string, body: Json): Promise<Response> {
  const competitionId = String(body.competition_id ?? '')
  if (!UUID.test(competitionId)) throw new HttpError(400, 'Which competition?')
  const shared = body.shared === true
  const url = !shared && typeof body.url === 'string' && body.url.trim() ? body.url.trim() : null
  const listed = Array.isArray(body.source_paths) ? (body.source_paths as unknown[]) : [body.source_path]
  const paths = shared ? [] : [...new Set(listed.filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim()))]
  if (!shared && !url === !paths.length) throw new HttpError(400, 'Send a link or a file.')
  if (paths.length > MAX_FILES) throw new HttpError(400, `Send ${MAX_FILES} files at most.`)
  if (url && !isFetchableUrl(url)) throw new HttpError(400, 'This link cannot be opened. Paste the address of the results page.')
  if (paths.some((p) => !p.startsWith(`${uid}/`) || p.includes('..'))) throw new HttpError(403, 'This file is not yours.')
  await assertDancer(sb, competitionId, uid)
  const { count } = await sb.from('competition_imports').select('id', { count: 'exact', head: true })
    .eq('user_id', uid).gte('created_at', new Date(Date.now() - 86_400_000).toISOString())
  if ((count ?? 0) >= DAILY_IMPORTS) throw new HttpError(429, 'You have sent a lot of results today. Try again tomorrow.')
  // Shared: the sheets other dancers of the same event already sent.
  const sheets = shared ? await sharedSheets(sb, competitionId) : []
  if (shared && !sheets.length) throw new HttpError(404, 'No results were sent for this competition yet.')

  const { data: row, error } = await sb.from('competition_imports')
    .insert({
      competition_id: competitionId, user_id: uid, status: 'reading',
      source_url: shared ? sheets[0].source_url : url,
      source_path: shared ? sheets[0].source_path : paths[0] ?? null,
      source_paths: shared ? sheets[0].source_paths : paths.length > 1 ? paths : null,
      shared_from: shared ? sheets[0].id : null,
    })
    .select('id').single()
  if (error) throw new Error(`import: ${error.message}`)
  const importId = row.id as string
  const givenNumber = typeof body.couple_number === 'string' || typeof body.couple_number === 'number'
    ? normNumber(body.couple_number as string) || null : null

  const work = shared
    ? runShared(sb, importId, competitionId, uid, sheets, givenNumber)
    : runFind(sb, importId, competitionId, uid, url, paths, givenNumber)
  const timer = new Promise<null>((r) => setTimeout(() => r(null), WAIT_MS))
  const done = await Promise.race([work, timer])
  if (done === null) {
    // deno-lint-ignore no-explicit-any
    ;(globalThis as any).EdgeRuntime?.waitUntil?.(work)
    return json({ import_id: importId, status: 'reading' }, 202)
  }
  return json(done, done.status === 'failed' ? 422 : 200)
}

type FindResult = { import_id: string; status: string; candidates?: PublicCandidate[]; categories_found?: number; error?: string }

async function runFind(
  sb: SupabaseClient, importId: string, competitionId: string, uid: string,
  url: string | null, paths: string[], givenNumber: string | null,
): Promise<FindResult> {
  const update = (patch: Json) =>
    sb.from('competition_imports').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', importId)
  try {
    const [ours, who, source] = await Promise.all([
      ourCategories(sb, competitionId, uid),
      whoIsLookedFor(sb, competitionId, uid, givenNumber),
      loadSource(sb, url, paths),
    ])
    const categories = await readCategories(sb, uid, source, ours, who)
    const candidates = findCandidates(categories, ours, who)
    const marks: Record<string, DocMarks> = {}
    const lines = pickLinesForMarks(candidates)
    if (lines.length) {
      for (const m of await readMarks(sb, uid, source, categories, lines)) marks[candidateKey(m.ref, m.number)] = m
    }
    const parsed: Parsed = { version: 1, who, categories, marks }
    const status = candidates.length ? 'found' : 'not_found'
    await update({ status, candidates, parsed, error: null })
    return { import_id: importId, status, candidates: candidates.map(publicCandidate), categories_found: categories.length }
  } catch (e) {
    const msg = e instanceof HttpError ? e.message : 'We could not read these results.'
    console.error('[competition-marks-import] find', importId, e instanceof Error ? e.message : e)
    await update({ status: 'failed', error: (e instanceof Error ? e.message : String(e)).slice(0, 500) })
    return { import_id: importId, status: 'failed', error: msg }
  }
}

// ─── shared sheets ──────────────────────────────────────────────────────────
// A sheet another dancer of the same event sent: read for this dancer without
// her uploading anything. What was already read is reused (the categories the
// first reader listed, the marks of lines already read); the document is read
// again only for what is missing (another level, another line).

type SharedSheet = { id: string; source_url: string | null; source_path: string | null; source_paths: string[] | null; parsed: Parsed | null }
const MAX_SHARED_SHEETS = 3

/** Verified sheets of the same event (two matching uploads, see crossCheck), newest first. */
async function sharedSheets(sb: SupabaseClient, competitionId: string): Promise<SharedSheet[]> {
  const { data: comp } = await sb.from('competitions').select('event_id').eq('id', competitionId).maybeSingle()
  if (!comp?.event_id) return []
  const { data: others } = await sb.from('competitions').select('id').eq('event_id', comp.event_id).neq('id', competitionId)
  const ids = (others ?? []).map((o) => o.id as string)
  if (!ids.length) return []
  const { data } = await sb.from('competition_imports')
    .select('id, status, source_url, source_path, source_paths, parsed, updated_at')
    .in('competition_id', ids).eq('status', 'confirmed').is('shared_from', null).not('verified_at', 'is', null)
    .order('updated_at', { ascending: false }).limit(20)
  const rows = ((data ?? []) as Array<SharedSheet & { status: string }>)
    .filter((r) => (r.source_url || r.source_path) && (r.parsed?.categories?.length ?? 0) > 0)
  // One per document (several dancers may have sent the same link).
  const seen = new Set<string>()
  const out: SharedSheet[] = []
  for (const r of rows) {
    const doc = r.source_url ?? pathsOf(r).join('|')
    if (seen.has(doc)) continue
    seen.add(doc)
    out.push({ id: r.id, source_url: r.source_url, source_path: r.source_path, source_paths: r.source_paths, parsed: r.parsed })
    if (out.length >= MAX_SHARED_SHEETS) break
  }
  return out
}

async function runShared(
  sb: SupabaseClient, importId: string, competitionId: string, uid: string,
  sheets: SharedSheet[], givenNumber: string | null,
): Promise<FindResult> {
  const update = (patch: Json) =>
    sb.from('competition_imports').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', importId)
  try {
    const [ours, who] = await Promise.all([ourCategories(sb, competitionId, uid), whoIsLookedFor(sb, competitionId, uid, givenNumber)])
    let last: { sheet: SharedSheet; categories: DocCategory[]; candidates: Candidate[]; marks: Record<string, DocMarks> } | null = null
    for (const sheet of sheets) {
      let source: Source | null = null
      const getSource = async () => (source ??= await loadSource(sb, sheet.source_url, pathsOf(sheet)))
      try {
        // What the first reader listed, when the dancer is in it; else read the document for her categories.
        let categories = sheet.parsed?.categories ?? []
        let candidates = findCandidates(categories, ours, who)
        if (!candidates.some((c) => c.best)) {
          categories = await readCategories(sb, uid, await getSource(), ours, who)
          candidates = findCandidates(categories, ours, who)
        }
        const marks: Record<string, DocMarks> = {}
        const known = sheet.parsed?.marks ?? {}
        const lines = pickLinesForMarks(candidates)
        const missing = lines.filter((l) => {
          const k = candidateKey(l.ref, l.number)
          if (known[k] && categories === sheet.parsed?.categories) { marks[k] = known[k]; return false }
          return true
        })
        if (missing.length) {
          for (const m of await readMarks(sb, uid, await getSource(), categories, missing)) marks[candidateKey(m.ref, m.number)] = m
        }
        last = { sheet, categories, candidates, marks }
        if (candidates.length) break
      } catch (e) {
        // A sheet whose file is gone (account erased) or unreadable: try the next one.
        console.error('[competition-marks-import] shared sheet', sheet.id, e instanceof Error ? e.message : e)
      }
    }
    if (!last) throw new HttpError(422, 'We could not read the results sent for this competition.')
    const parsed: Parsed = { version: 1, who, categories: last.categories, marks: last.marks }
    const status = last.candidates.length ? 'found' : 'not_found'
    await update({
      status, candidates: last.candidates, parsed, error: null,
      source_url: last.sheet.source_url, source_path: last.sheet.source_path, source_paths: last.sheet.source_paths, shared_from: last.sheet.id,
    })
    return { import_id: importId, status, candidates: last.candidates.map(publicCandidate), categories_found: last.categories.length }
  } catch (e) {
    const msg = e instanceof HttpError ? e.message : 'We could not read these results.'
    console.error('[competition-marks-import] shared', importId, e instanceof Error ? e.message : e)
    await update({ status: 'failed', error: (e instanceof Error ? e.message : String(e)).slice(0, 500) })
    return { import_id: importId, status: 'failed', error: msg }
  }
}

/** Every 'best' line, then the others, at most MAX_MARK_LINES. */
function pickLinesForMarks(c: Candidate[]): Array<{ ref: string; number: string }> {
  const out: Array<{ ref: string; number: string }> = []
  for (const x of [...c.filter((x) => x.best), ...c.filter((x) => !x.best)]) {
    if (out.length >= MAX_MARK_LINES) break
    if (!out.some((o) => o.ref === x.category_ref && o.number === x.couple_number)) out.push({ ref: x.category_ref, number: x.couple_number })
  }
  return out
}

type PublicCandidate = {
  key: string; couple_number: string; names: string; category: string; category_id: string | null
  place: number | null; place_tied: boolean; place_label: string | null; n_couples: number | null
  round_reached: string | null; reached_final: boolean; matched_by: string; best: boolean
}
const publicCandidate = (c: Candidate): PublicCandidate => ({
  key: c.key, couple_number: c.couple_number, names: c.names, category: c.category, category_id: c.category_id,
  place: c.place, place_tied: c.place_tied, place_label: c.place_label, n_couples: c.n_couples,
  round_reached: c.round_reached, reached_final: c.reached_final, matched_by: c.matched_by, best: c.best,
})

async function status(sb: SupabaseClient, uid: string, body: Json): Promise<Response> {
  const imp = await loadImport(sb, uid, body.import_id)
  return json({
    import_id: imp.id, status: imp.status,
    candidates: ((imp.candidates ?? []) as Candidate[]).map(publicCandidate),
    categories_found: (imp.parsed as Parsed | null)?.categories?.length ?? 0,
    ...(imp.status === 'failed' ? { error: 'We could not read these results.' } : {}),
  })
}

// ─── confirm ────────────────────────────────────────────────────────────────

async function confirm(sb: SupabaseClient, uid: string, body: Json): Promise<Response> {
  const imp = await loadImport(sb, uid, body.import_id)
  if (!['found', 'not_found', 'confirmed'].includes(imp.status)) throw new HttpError(409, 'These results are not read yet.')
  const parsed = imp.parsed as Parsed | null
  if (!parsed?.categories?.length) throw new HttpError(409, 'No results were found in this document.')

  const raw = Array.isArray(body.picks) ? body.picks : [{ key: body.key, category_id: body.category_id }]
  const picks = (raw as Json[]).map((p) => ({ key: String(p?.key ?? ''), category_id: String(p?.category_id ?? '') }))
  if (picks.length === 0 || picks.some((p) => !p.key || !UUID.test(p.category_id))) throw new HttpError(400, 'Choose your line.')
  if (new Set(picks.map((p) => p.category_id)).size !== picks.length) throw new HttpError(400, 'One line per category.')

  const ours = await ourCategories(sb, imp.competition_id)
  const lines = picks.map((p) => {
    const cat = ours.find((o) => o.id === p.category_id)
    if (!cat) throw new HttpError(400, 'This category is not part of the competition.')
    const [ref, num] = splitKey(p.key)
    const doc = parsed.categories.find((c) => c.ref === ref)
    const couple = doc?.couples.find((c) => normNumber(c.number) === num)
    if (!doc || !couple) throw new HttpError(400, 'This line is not in the results.')
    return { pick: p, cat, doc, couple, key: candidateKey(ref, num) }
  })

  // Marks not read yet (a line picked among the others): read them now.
  const missing = lines.filter((l) => !parsed.marks[l.key])
  if (missing.length) {
    const source = await loadSource(sb, imp.source_url, pathsOf(imp))
    const got = await readMarks(sb, uid, source, parsed.categories,
      missing.map((l) => ({ ref: l.doc.ref, number: normNumber(l.couple.number) })))
    for (const m of got) parsed.marks[candidateKey(m.ref, m.number)] = m
  }

  const saved: Array<{ category_id: string; result_id: string; discipline: string }> = []
  for (const l of lines) {
    const rows = buildResultRows(l.doc, l.couple, parsed.marks[l.key] ?? null, l.cat.id)
    const { data: res, error } = await sb.from('competition_results').upsert({
      ...rows.result,
      source_url: imp.source_url, source_path: imp.source_path,
      confirmed_by: uid, confirmed_at: new Date().toISOString(),
    }, { onConflict: 'category_id' }).select('id').single()
    if (error) throw new Error(`result: ${error.message}`)
    const rid = res.id as string
    // Re-confirming replaces the category's rows.
    for (const t of ['competition_marks', 'competition_result_rounds', 'competition_result_dances']) {
      const { error: de } = await sb.from(t).delete().eq('result_id', rid)
      if (de) throw new Error(`${t}: ${de.message}`)
    }
    const inserts: Array<[string, Json[]]> = [
      ['competition_result_rounds', rows.rounds.map((r) => ({ ...r, result_id: rid }))],
      ['competition_result_dances', rows.dances.map((r) => ({ ...r, result_id: rid }))],
      ['competition_marks', rows.marks.map((r) => ({ ...r, result_id: rid }))],
    ]
    for (const [t, data] of inserts) {
      if (!data.length) continue
      const { error: ie } = await sb.from(t).insert(data)
      if (ie) throw new Error(`${t}: ${ie.message}`)
    }
    saved.push({ category_id: l.cat.id, result_id: rid, discipline: l.cat.discipline })
  }

  await sb.from('competition_imports').update({
    status: 'confirmed', chosen: picks.map((p) => p.key).join(','), parsed, updated_at: new Date().toISOString(),
  }).eq('id', imp.id)

  await notifyCoaches(sb, uid, imp.competition_id, saved)
  for (const s of saved) kickLessonIdeas(s.result_id)
  try { await crossCheck(sb, uid, imp, parsed) } catch (e) {
    console.error('[competition-marks-import] cross-check', imp.id, e instanceof Error ? e.message : e)
  }

  return json({ import_id: imp.id, status: 'confirmed', saved: saved.map(({ category_id, result_id }) => ({ category_id, result_id })) })
}

// Two matching uploads (decision 2026-12-15): a sheet is shared with the other
// dancers of the event only once a dancer of another couple sent her own
// results, confirmed her line, and the two sheets agree (sheetsAgree, or the
// same results link). Both sheets are then marked verified.
async function crossCheck(sb: SupabaseClient, uid: string, imp: ImportRow, parsed: Parsed) {
  if (imp.shared_from) return                       // read from a shared sheet: not an upload
  const { data: comp } = await sb.from('competitions').select('event_id').eq('id', imp.competition_id).maybeSingle()
  if (!comp?.event_id) return
  const { data: comps } = await sb.from('competitions').select('id').eq('event_id', comp.event_id).neq('id', imp.competition_id)
  const ids = (comps ?? []).map((c) => c.id as string)
  if (!ids.length) return
  // Her partner(s): the same couple is one dancer here.
  const { data: couples } = await sb.from('couples').select('user_a_id, user_b_id').or(`user_a_id.eq.${uid},user_b_id.eq.${uid}`)
  const same = new Set<string>([uid])
  for (const c of couples ?? []) { if (c.user_a_id) same.add(c.user_a_id); if (c.user_b_id) same.add(c.user_b_id) }
  const { data: others } = await sb.from('competition_imports')
    .select('id, user_id, source_url, parsed').in('competition_id', ids)
    .eq('status', 'confirmed').is('shared_from', null).limit(50)
  const agreeing = ((others ?? []) as Array<{ id: string; user_id: string; source_url: string | null; parsed: Parsed | null }>)
    .filter((o) => !same.has(o.user_id))
    .filter((o) => (imp.source_url && o.source_url === imp.source_url) || sheetsAgree(parsed.categories, o.parsed?.categories ?? []))
  if (!agreeing.length) return
  await sb.from('competition_imports').update({ verified_at: new Date().toISOString() })
    .in('id', [imp.id, ...agreeing.map((o) => o.id)]).is('verified_at', null)
}

function splitKey(key: string): [string, string] {
  const i = key.lastIndexOf('#')
  return i > 0 ? [key.slice(0, i), normNumber(key.slice(i + 1))] : ['', '']
}

async function notifyCoaches(sb: SupabaseClient, uid: string, competitionId: string, saved: Array<{ result_id: string; category_id: string; discipline: string }>) {
  try {
    const [links, { data: me }, { data: comp }] = await Promise.all([
      loadCoachLinks(sb, [uid]),
      sb.from('users').select('name').eq('id', uid).maybeSingle(),
      sb.from('competitions').select('name').eq('id', competitionId).maybeSingle(),
    ])
    const byCoach = new Map<string, typeof saved>()
    for (const s of saved) {
      const coach = coachForStyle(links.get(uid), styleOfDiscipline(s.discipline))
      if (coach && coach !== uid) byCoach.set(coach, [...(byCoach.get(coach) ?? []), s])
    }
    const who = (me?.name ?? '').trim() || 'Your student'
    const rows = [...byCoach].map(([coach, list]) => ({
      user_id: coach,
      type: 'competition_marks_saved',
      title: 'Competition marks',
      body: `${who} added the marks for the ${comp?.name ?? 'competition'}`,
      data: { competition_id: competitionId, student_id: uid, result_ids: list.map((s) => s.result_id), category_ids: list.map((s) => s.category_id) },
    }))
    if (rows.length) {
      const { error } = await sb.from('notifications').insert(rows)
      if (error) console.warn('[competition-marks-import] notify', error.message)
    }
  } catch (e) {
    console.warn('[competition-marks-import] notify', e instanceof Error ? e.message : e)
  }
}

/** competition-lesson-ideas, fire-and-forget (it may not be deployed yet). Plain fetch: functions.invoke broke once on a key change. */
function kickLessonIdeas(resultId: string) {
  const p = fetch(`${SUPABASE_URL}/functions/v1/competition-lesson-ideas`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SERVICE_ROLE_KEY}`, apikey: SERVICE_ROLE_KEY },
    body: JSON.stringify({ result_id: resultId }),
  }).then(async (r) => {
    if (!r.ok) console.warn('[competition-marks-import] lesson ideas', r.status, (await r.text()).slice(0, 200))
  }).catch((e) => console.warn('[competition-marks-import] lesson ideas', e instanceof Error ? e.message : e))
  // deno-lint-ignore no-explicit-any
  ;(globalThis as any).EdgeRuntime?.waitUntil?.(p)
}

// ─── Data ───────────────────────────────────────────────────────────────────

async function assertDancer(sb: SupabaseClient, competitionId: string, uid: string) {
  const { data } = await sb.from('competition_dancers').select('user_id')
    .eq('competition_id', competitionId).eq('user_id', uid).maybeSingle()
  if (!data) throw new HttpError(403, 'This is not your competition.')
}

type ImportRow = {
  id: string; competition_id: string; user_id: string; status: string
  source_url: string | null; source_path: string | null; source_paths: string[] | null; candidates: unknown; parsed: unknown; shared_from: string | null
}
async function loadImport(sb: SupabaseClient, uid: string, id: unknown): Promise<ImportRow> {
  if (typeof id !== 'string' || !UUID.test(id)) throw new HttpError(400, 'Which import?')
  const { data } = await sb.from('competition_imports')
    .select('id, competition_id, user_id, status, source_url, source_path, source_paths, candidates, parsed, shared_from').eq('id', id).maybeSingle()
  if (!data || data.user_id !== uid) throw new HttpError(404, 'Not found.')
  await assertDancer(sb, data.competition_id, uid)   // still a dancer of it
  return data as ImportRow
}

async function ourCategories(sb: SupabaseClient, competitionId: string, uid?: string): Promise<OurCategory[]> {
  const { data, error } = await sb.from('competition_categories')
    .select('id, discipline, level, age_group, day').eq('competition_id', competitionId).order('position')
  if (error) throw new Error(`categories: ${error.message}`)
  const cats = (data ?? []) as OurCategory[]
  if (uid && cats.length) {
    // Her debrief's number of couples helps tell two categories of one day apart.
    const { data: deb } = await sb.from('competition_debriefs').select('category_id, n_couples')
      .eq('user_id', uid).in('category_id', cats.map((c) => c.id))
    for (const c of cats) c.n_couples = (deb ?? []).find((d) => d.category_id === c.id)?.n_couples ?? null
  }
  return cats
}

/** The dancer's name, the partner's (couple of a couple category, else the active couple), and a known number. */
async function whoIsLookedFor(sb: SupabaseClient, competitionId: string, uid: string, givenNumber: string | null): Promise<Who> {
  const { data: me } = await sb.from('users').select('name').eq('id', uid).maybeSingle()
  const { data: cats } = await sb.from('competition_categories').select('id, couple_id').eq('competition_id', competitionId)
  const coupleIds = [...new Set((cats ?? []).map((c) => c.couple_id).filter(Boolean))] as string[]
  let couple: { user_a_id: string | null; user_b_id: string | null; guest_id: string | null } | null = null
  if (coupleIds.length) {
    const { data } = await sb.from('couples').select('user_a_id, user_b_id, guest_id').in('id', coupleIds)
    couple = (data ?? []).find((c) => c.user_a_id === uid || c.user_b_id === uid) ?? null
  }
  if (!couple) {
    const { data } = await sb.from('couples').select('user_a_id, user_b_id, guest_id')
      .or(`user_a_id.eq.${uid},user_b_id.eq.${uid}`).is('unpaired_at', null).limit(1)
    couple = data?.[0] ?? null
  }
  let partner: string | null = null
  if (couple) {
    const other = couple.user_a_id === uid ? couple.user_b_id : couple.user_a_id
    if (other) {
      const { data } = await sb.from('users').select('name').eq('id', other).maybeSingle()
      partner = (data?.name ?? '').trim() || null
    } else if (couple.guest_id) {
      const { data } = await sb.from('guest_dancers').select('first_name').eq('id', couple.guest_id).maybeSingle()
      partner = (data?.first_name ?? '').trim() || null
    }
  }
  let number = givenNumber
  if (!number && cats?.length) {
    // A number already confirmed in this competition (another category, or the partner).
    const { data } = await sb.from('competition_results').select('couple_number')
      .in('category_id', cats.map((c) => c.id)).not('couple_number', 'is', null).limit(1)
    number = data?.[0]?.couple_number ? normNumber(data[0].couple_number) : null
  }
  return { number, dancer: (me?.name ?? '').trim(), partner }
}

// ─── The document ───────────────────────────────────────────────────────────

/** The files of an import: source_paths when several, else source_path. */
function pathsOf(r: { source_path: string | null; source_paths?: string[] | null }): string[] {
  return r.source_paths?.length ? r.source_paths : r.source_path ? [r.source_path] : []
}

async function loadSource(sb: SupabaseClient, url: string | null, paths: string[]): Promise<Source> {
  if (paths.length > 1) {
    const files = await Promise.all(paths.map((p) => downloadFile(sb, p)))
    if (files.reduce((n, f) => n + f.bytes.length, 0) > MAX_TOTAL_BYTES) {
      throw new HttpError(413, 'These files are too large together (20 MB at most). Send fewer, or smaller ones.')
    }
    return { kind: 'many', parts: files.map((f) => fileSource(f.path, f.bytes, f.type)) }
  }
  if (paths.length === 1) {
    const f = await downloadFile(sb, paths[0])
    return fileSource(f.path, f.bytes, f.type)
  }
  return await fetchPages(url!)
}

async function downloadFile(sb: SupabaseClient, path: string): Promise<{ path: string; bytes: Uint8Array; type: string }> {
  const { data, error } = await sb.storage.from(BUCKET).download(path)
  if (error || !data) throw new HttpError(404, 'The file could not be opened. Send it again.')
  if (data.size > MAX_FILE_BYTES) throw new HttpError(413, 'This file is too large (20 MB at most).')
  return { path, bytes: new Uint8Array(await data.arrayBuffer()), type: (data.type || '').toLowerCase() }
}

function fileSource(path: string, bytes: Uint8Array, type: string): FileSource {
  const b64 = toBase64(bytes)
  const ext = path.toLowerCase().split('.').pop() ?? ''
  if (type === 'application/pdf' || ext === 'pdf' || isPdf(bytes)) return { kind: 'pdf', data: b64 }
  const media = ext === 'png' || type === 'image/png' ? 'image/png'
    : ext === 'webp' || type === 'image/webp' ? 'image/webp'
    : ext === 'jpg' || ext === 'jpeg' || type === 'image/jpeg' ? 'image/jpeg' : null
  if (media) return { kind: 'image', data: b64, media_type: media }
  throw new HttpError(415, 'Send the results as a PDF or a photo.')
}

const isPdf = (b: Uint8Array) => b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46

function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

async function fetchCapped(url: string): Promise<{ type: string; bytes: Uint8Array } | null> {
  if (!isFetchableUrl(url)) return null
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS)
  try {
    const res = await fetch(url, { signal: ctrl.signal, redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; results-reader)' } })
    if (!res.ok || !res.body || !isFetchableUrl(res.url || url)) return null
    const chunks: Uint8Array[] = []
    let n = 0
    const reader = res.body.getReader()
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      n += value.length
      if (n > MAX_FILE_BYTES) { await reader.cancel(); return null }
      chunks.push(value)
    }
    const bytes = new Uint8Array(n)
    let o = 0
    for (const c of chunks) { bytes.set(c, o); o += c.length }
    return { type: (res.headers.get('content-type') ?? '').toLowerCase(), bytes }
  } catch {
    return null
  } finally {
    clearTimeout(t)
  }
}

/** The results page as text, with its frames and, when the page is thin, its result tabs (same site). A linked PDF is read as a PDF. */
async function fetchPages(url: string): Promise<Source> {
  const first = await fetchCapped(url)
  if (!first) throw new HttpError(422, 'This page could not be opened. Check the link, or send the PDF.')
  if (first.type.includes('pdf') || isPdf(first.bytes)) return { kind: 'pdf', data: toBase64(first.bytes) }
  if (first.bytes.length > MAX_PAGE_BYTES) throw new HttpError(413, 'This page is too large. Open the results of your category and paste that link.')
  const html = decode(first.bytes, first.type)
  let text = `# ${url}\n${htmlToText(html)}`
  for (const link of linksToFollow(html, url, text.length).slice(0, MAX_PAGES - 1)) {
    if (text.length >= MAX_TEXT_CHARS) break
    const page = await fetchCapped(link)
    if (!page || page.bytes.length > MAX_PAGE_BYTES || page.type.includes('pdf')) continue
    text += `\n\n# ${link}\n${htmlToText(decode(page.bytes, page.type))}`
  }
  if (text.length > MAX_TEXT_CHARS) {
    throw new HttpError(413, 'This page holds too many results. Open the results of your category and paste that link.')
  }
  if (text.length < 200) throw new HttpError(422, 'There are no results on this page. Paste the link of the results page, or send the PDF.')
  return { kind: 'text', text, url }
}

function decode(bytes: Uint8Array, type: string): string {
  const cs = type.match(/charset=([\w-]+)/)?.[1] ?? 'utf-8'
  try { return new TextDecoder(cs).decode(bytes) } catch { return new TextDecoder().decode(bytes) }
}

/** The document block, cached: both reads of the same document share it. */
/** The document as content blocks; several files: one block each, cached once (after the last). */
function documentBlocks(s: Source): Json[] {
  if (s.kind !== 'many') return [documentBlock(s)]
  const blocks = s.parts.map((p) => {
    const { cache_control: _c, ...b } = documentBlock(p) as Json & { cache_control?: unknown }
    return b
  })
  blocks[blocks.length - 1] = { ...blocks[blocks.length - 1], cache_control: { type: 'ephemeral' } }
  return blocks
}

function documentBlock(s: Exclude<Source, { kind: 'many' }>): Json {
  const cache_control = { type: 'ephemeral' }
  if (s.kind === 'pdf') return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: s.data }, cache_control }
  if (s.kind === 'image') return { type: 'image', source: { type: 'base64', media_type: s.media_type, data: s.data }, cache_control }
  return { type: 'document', source: { type: 'text', media_type: 'text/plain', data: s.text }, title: s.url, cache_control }
}

// ─── Claude ─────────────────────────────────────────────────────────────────

// Same system prompt for both reads, so the document stays in the prompt cache.
const SYSTEM = `You read official dancesport results (ballroom/standard and Latin) — a results web page given as text, a PDF, or a photo of a results sheet — and copy what they say into JSON.

Copy, never guess:
- Only what the document shows. Missing information is null or an empty list. Never invent a couple, a number, a judge or a mark.
- Couple numbers (start numbers) exactly as printed.
- Places exactly as published, as text. A tie is written as the shared span ("2-3"), or as published ("=2", "2.5"). Never round a tie.
- Judges (adjudicators) by their letter as printed (A, B, C…). If the document lists the judges' names, give each name; otherwise name is null.
- Dances by their name as printed (Cha Cha, Samba, Rumba, Paso Doble, Jive, Waltz, Tango, Viennese Waltz, Foxtrot, Quickstep…).
- Rounds in the order they were danced: index 1 is the first round; the final is the last round. A category whose only round is the final is a direct final.
- Before the final, a judge either gives a couple a cross (recall mark) or not. In the final, each judge gives each couple a place in each dance.`

const CATEGORIES_SCHEMA = {
  type: 'object',
  properties: {
    is_results: { type: 'boolean', description: 'False when the document holds no dancesport results.' },
    categories: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          ref: { type: 'string', description: 'A short id you choose: c1, c2…' },
          title: { type: 'string', description: 'The category as published, e.g. "Amateur Latin" or "Under 21 Ballroom".' },
          discipline: { type: 'string', enum: ['latin', 'standard', 'other', 'unknown'], description: 'standard = ballroom.' },
          level: { type: 'string', description: 'e.g. Amateur, Pre-Champ, Novice, Rising Star, Pro-Am; empty if none.' },
          age_group: { type: 'string', description: 'e.g. Adult, Under 21, Juvenile, Senior; empty if none.' },
          date: { anyOf: [{ type: 'string', description: 'YYYY-MM-DD' }, { type: 'null' }] },
          judges: {
            type: 'array',
            items: {
              type: 'object',
              properties: { letter: { type: 'string' }, name: { anyOf: [{ type: 'string' }, { type: 'null' }] } },
              required: ['letter', 'name'],
              additionalProperties: false,
            },
          },
          rounds: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                index: { type: 'integer' },
                name: { type: 'string', description: 'As published: "1st round", "Quarter-final", "Semi-final", "Final".' },
                is_final: { type: 'boolean' },
                dances: { type: 'array', items: { type: 'string' } },
                couples_in_round: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
              },
              required: ['index', 'name', 'is_final', 'dances', 'couples_in_round'],
              additionalProperties: false,
            },
          },
          couples: {
            type: 'array',
            description: 'Every couple (or solo dancer) of the category.',
            items: {
              type: 'object',
              properties: {
                number: { type: 'string' },
                names: { type: 'string', description: 'The names as printed, both partners.' },
                round_reached_index: { anyOf: [{ type: 'integer' }, { type: 'null' }], description: 'Index of the last round this couple danced.' },
                place_text: { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'The overall place as published ("3", "2-3", "13-18").' },
              },
              required: ['number', 'names', 'round_reached_index', 'place_text'],
              additionalProperties: false,
            },
          },
        },
        required: ['ref', 'title', 'discipline', 'level', 'age_group', 'date', 'judges', 'rounds', 'couples'],
        additionalProperties: false,
      },
    },
  },
  required: ['is_results', 'categories'],
  additionalProperties: false,
}

const MARKS_SCHEMA = {
  type: 'object',
  properties: {
    results: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          ref: { type: 'string' },
          number: { type: 'string' },
          rounds: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                index: { type: 'integer', description: 'The round index from the category list.' },
                dances: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      dance: { type: 'string' },
                      marks: {
                        type: 'array',
                        description: 'One entry per judge of the round.',
                        items: {
                          type: 'object',
                          properties: {
                            judge: { type: 'string', description: 'The judge letter.' },
                            crossed: { anyOf: [{ type: 'boolean' }, { type: 'null' }], description: 'Before the final: did this judge give a cross. Null in the final.' },
                            place: { anyOf: [{ type: 'integer' }, { type: 'null' }], description: 'In the final: the place this judge gave. Null before the final.' },
                          },
                          required: ['judge', 'crossed', 'place'],
                          additionalProperties: false,
                        },
                      },
                    },
                    required: ['dance', 'marks'],
                    additionalProperties: false,
                  },
                },
              },
              required: ['index', 'dances'],
              additionalProperties: false,
            },
          },
          final_dances: {
            type: 'array',
            description: 'From the final summary ("Final mark" table): the place of this couple in each dance. Empty if it did not reach the final.',
            items: {
              type: 'object',
              properties: { dance: { type: 'string' }, place_text: { anyOf: [{ type: 'string' }, { type: 'null' }] } },
              required: ['dance', 'place_text'],
              additionalProperties: false,
            },
          },
        },
        required: ['ref', 'number', 'rounds', 'final_dances'],
        additionalProperties: false,
      },
    },
  },
  required: ['results'],
  additionalProperties: false,
}

async function ask<T>(sb: SupabaseClient, uid: string, source: Source, task: string, schema: Json, context: string, maxTokens: number): Promise<T> {
  const res = await callAnthropic(
    {
      model: MODEL,
      max_tokens: maxTokens,
      system: SYSTEM,
      messages: [{ role: 'user', content: [...documentBlocks(source), { type: 'text', text: task }] }],
      output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
      fallbacks: 'default',
      betas: ['server-side-fallback-2026-07-01'],
    },
    { supabase: sb, function_name: 'competition-marks-import', context, user_id: uid },
  )
  if (res.stop_reason === 'refusal') throw new HttpError(422, 'These results could not be read.')
  if (res.stop_reason === 'max_tokens') {
    throw new HttpError(413, 'These results are too long to read in one go. Send the results of your category only.')
  }
  const text = res.content?.find((b) => b.type === 'text')?.text ?? ''
  return JSON.parse(text) as T
}

async function readCategories(sb: SupabaseClient, uid: string, source: Source, ours: OurCategory[], who: Who): Promise<DocCategory[]> {
  const task = `The dancer's categories at this competition, in InBetween:
${JSON.stringify(ours.map((o) => ({ discipline: o.discipline, level: o.level, age_group: o.age_group, date: o.day })))}
The dancer: ${JSON.stringify({ name: who.dancer, partner: who.partner ?? null, number: who.number ?? null })}

List the categories of the document that could be one of the dancer's categories, with their judges, rounds and EVERY couple (number, names, last round reached, place). Leave out categories that clearly cannot be theirs (the other discipline, another age group or level). If you are unsure, include the category.`
  const out = await ask<{ is_results: boolean; categories: DocCategory[] }>(sb, uid, source, task, CATEGORIES_SCHEMA, 'marks_categories', 32000)
  if (!out.is_results) throw new HttpError(422, 'There are no results in this document. Check the link or the file.')
  // Refs must be unique for keys.
  const seen = new Set<string>()
  return (out.categories ?? []).map((c, i) => {
    const ref = c.ref && !seen.has(c.ref) && !c.ref.includes('#') ? c.ref : `c${i + 1}`
    seen.add(ref)
    return { ...c, ref }
  })
}

async function readMarks(
  sb: SupabaseClient, uid: string, source: Source, cats: DocCategory[], lines: Array<{ ref: string; number: string }>,
): Promise<DocMarks[]> {
  const refs = new Set(lines.map((l) => l.ref))
  const outline = cats.filter((c) => refs.has(c.ref)).map((c) => ({
    ref: c.ref, title: c.title, date: c.date, judges: c.judges.map((j) => j.letter),
    rounds: c.rounds.map((r) => ({ index: r.index, name: r.name, is_final: r.is_final, dances: r.dances })),
  }))
  const task = `These categories were found in the document (use the same refs and round indexes):
${JSON.stringify(outline)}

Give the judges' marks of these couples, in every round they danced: ${JSON.stringify(lines)}
Before the final: for each dance, each judge of the round and whether that judge gave the couple a cross. In the final: for each dance, the place each judge gave, and the couple's place in each dance from the final summary.`
  const out = await ask<{ results: DocMarks[] }>(sb, uid, source, task, MARKS_SCHEMA, 'marks_lines', 32000)
  const wanted = new Set(lines.map((l) => candidateKey(l.ref, l.number)))
  return (out.results ?? []).filter((m) => wanted.has(candidateKey(m.ref, m.number)))
}
