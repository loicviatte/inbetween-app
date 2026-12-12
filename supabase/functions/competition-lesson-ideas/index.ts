// competition-lesson-ideas
//
// Lesson ideas for the coach from ONE category's confirmed marks (spec rules
// 53-55). Called by competition-marks-import once the dancer confirmed the
// marks, service role only.
//
// POST { result_id }
//   1. The facts come from competitionStats (lessonIdeaCandidates): a dance
//      clearly under the others (strength <= -0.20), an isolated judge, or low
//      in every dance; nothing when nothing stands out. Never two categories
//      compared, never a trend.
//   2. For each confirmed dancer of the competition, the coach of the style
//      (users.latin_coach_id / ballroom_coach_id, else the accepted
//      coach_requests row). One set of ideas per coach (a couple with one
//      coach gets one set, for the owner first).
//   3. The student's active focus points of that dance are linked.
//   4. Claude only WORDS the finding / idea / short line in English from the
//      computed facts (it never invents a figure); the wording falls back to
//      plain templates when the model is not available.
//   5. 1-3 rows in competition_lesson_ideas + a 'competition_lesson_ideas'
//      notification for the coach.
//   Idempotent per result_id: once ideas exist for a result, nothing is added.
// → { result_id, created: n, coaches: [...], skipped?: reason }

import { callAnthropic, createClient } from '../_shared/aiLogger.ts'
import { coachForStyle, loadCoachLinks, styleOfDiscipline } from '../_shared/competitionCoach.ts'
import { canonicalDance } from '../_shared/dance.ts'
import {
  categoriesFromRows, fallbackIdeaText, lessonIdeaCandidates,
  type DbCategory, type DbRows, type IdeaCandidate,
} from '../_shared/competitionStats.ts'

const MODEL = 'claude-opus-5-5'
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const sb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY)

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** The service key itself, or a JWT whose role is service_role (the gateway verifies the signature: keep verify_jwt on). */
function isServiceCaller(authHeader: string): boolean {
  const m = authHeader.match(/^\s*Bearer\s+(.+)$/i)
  if (!m) return false
  const token = m[1].trim()
  if (SERVICE_ROLE_KEY && token === SERVICE_ROLE_KEY) return true
  const parts = token.split('.')
  if (parts.length !== 3) return false
  try {
    let payload = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    if (payload.length % 4) payload += '='.repeat(4 - (payload.length % 4))
    return JSON.parse(atob(payload))?.role === 'service_role'
  } catch {
    return false
  }
}

async function must<T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>, what: string): Promise<T> {
  const { data, error } = await p
  if (error) throw new Error(`${what}: ${error.message}`)
  return (data ?? []) as T
}

// ─── wording ─────────────────────────────────────────────────────────────────

const WORDING_SCHEMA = {
  type: 'object',
  properties: {
    ideas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          index: { type: 'integer', description: 'The index of the fact set this card words, from 0.' },
          finding: { type: 'string', description: 'One or two sentences: what the marks of THIS competition show, with the given figures only.' },
          idea: { type: 'string', description: 'One sentence: a concrete thing to do in the next lesson.' },
          short: { type: 'string', description: 'The idea in at most 6 words, shown to the dancer ("Paso doble in full, at the end").' },
        },
        required: ['index', 'finding', 'idea', 'short'],
        additionalProperties: false,
      },
    },
  },
  required: ['ideas'],
  additionalProperties: false,
}

const SYSTEM = `You write lesson-idea cards for a ballroom and Latin dance coach, from one competition's official marks.
You are given fact sets already computed from the marks. For each fact set, write one card: a finding, an idea, and a short line.

Rules:
- Use only the facts and figures given. Never invent a place, a number of judges, a dance or a name. Write places as given ("4th", "=2nd").
- The finding is about THIS competition only. Never describe it as a trend, a progression or a habit ("always", "keeps", "again" are not allowed).
- Kinds: weak_dance → work that dance (for example the dance in full at the end of the lesson, as in a final). isolated_judge → how the dance reads from the edge of the floor: image, entrance, energy, presentation. general_basics → general basics shared by every dance (posture, timing, connection).
- Never compare two categories of the same day, never mention endurance between categories.
- Respectful and neutral about the dancers: describe the marks, never judge the people. Call them "they".
- British English, plain words, no markdown, no emoji. Dances in lower case inside a sentence ("the paso doble"), capitalised at the start.
- The short line is at most 6 words and reads as "At your next lesson: <short>".`

async function wordIdeas(candidates: IdeaCandidate[], studentId: string): Promise<{ finding: string; idea: string; short: string }[]> {
  const fallback = candidates.map(fallbackIdeaText)
  try {
    const res = await callAnthropic(
      {
        model: MODEL,
        max_tokens: 4000,
        system: SYSTEM,
        messages: [{
          role: 'user',
          content: `Fact sets (JSON):\n${JSON.stringify(candidates.map((c, i) => ({ index: i, kind: c.kind, dance: c.dance, ...c.facts })))}`,
        }],
        output_config: { effort: 'low', format: { type: 'json_schema', schema: WORDING_SCHEMA } },
        fallbacks: 'default',
        betas: ['server-side-fallback-2026-07-01'],
      },
      { supabase: sb, function_name: 'competition-lesson-ideas', context: 'competition_lesson_ideas', user_id: studentId },
    )
    if (res.stop_reason !== 'end_turn') return fallback
    const text = res.content?.find((b) => b.type === 'text')?.text ?? ''
    const parsed = JSON.parse(text) as { ideas: { index: number; finding: string; idea: string; short: string }[] }
    return candidates.map((_, i) => {
      const w = parsed.ideas.find((x) => x.index === i)
      const ok = w && w.finding.trim() && w.idea.trim() && w.short.trim() && w.short.length <= 60
      return ok ? { finding: w.finding.trim(), idea: w.idea.trim(), short: w.short.trim() } : fallback[i]
    })
  } catch (e) {
    console.warn('[competition-lesson-ideas] wording', e instanceof Error ? e.message : e)
    return fallback
  }
}

// ─── main ────────────────────────────────────────────────────────────────────

async function run(resultId: string) {
  const existing = await must<{ id: string }[]>(sb.from('competition_lesson_ideas').select('id').eq('result_id', resultId).limit(1), 'ideas')
  if (existing.length) return { result_id: resultId, created: 0, coaches: [], skipped: 'already_done' }

  const { data: result, error: e1 } = await sb.from('competition_results').select('id, category_id').eq('id', resultId).maybeSingle()
  if (e1) throw new Error(`result: ${e1.message}`)
  if (!result) return { result_id: resultId, created: 0, coaches: [], skipped: 'no_result' }
  const { data: k, error: e2 } = await sb.from('competition_categories')
    .select('id, competition_id, discipline, level, couple_id, day').eq('id', result.category_id).maybeSingle()
  if (e2 || !k) throw new Error(`category: ${e2?.message ?? 'missing'}`)
  const category = k as DbCategory

  const [comp, dancers, debriefs, results, rounds, dances, marks] = await Promise.all([
    sb.from('competitions').select('id, name').eq('id', category.competition_id).maybeSingle().then((r) => r.data),
    must<{ user_id: string; role: string }[]>(sb.from('competition_dancers').select('user_id, role')
      .eq('competition_id', category.competition_id).not('confirmed_at', 'is', null), 'dancers'),
    must<DbRows['debriefs']>(sb.from('competition_debriefs').select('category_id, user_id, round, place, place_tied, withdrew').eq('category_id', category.id), 'debriefs'),
    must<DbRows['results']>(sb.from('competition_results').select('id, category_id, n_couples, direct_final, final_place, final_place_tied').eq('id', resultId), 'results'),
    must<DbRows['rounds']>(sb.from('competition_result_rounds').select('result_id, round_index, round, couples_in_round, recalled').eq('result_id', resultId), 'rounds'),
    must<DbRows['dances']>(sb.from('competition_result_dances').select('result_id, dance, place').eq('result_id', resultId), 'dances'),
    must<DbRows['marks']>(sb.from('competition_marks').select('result_id, round_index, round, dance, judge_letter, judge_name, crossed, place').eq('result_id', resultId), 'marks'),
  ])
  const rows: DbRows = {
    categories: [category], competitionNames: { [category.competition_id]: comp?.name ?? 'Competition' },
    debriefs, results, rounds, dances, marks,
  }

  // owner first; one set of ideas per coach
  const ordered = [...dancers].sort((a, b) => (a.role === 'owner' ? -1 : 1) - (b.role === 'owner' ? -1 : 1))
  const links = await loadCoachLinks(sb, ordered.map((d) => d.user_id))
  const perCoach = new Map<string, string>() // coach → student
  for (const d of ordered) {
    const coach = coachForStyle(links.get(d.user_id), styleOfDiscipline(category.discipline))
    if (coach && !perCoach.has(coach)) perCoach.set(coach, d.user_id)
  }
  if (!perCoach.size) return { result_id: resultId, created: 0, coaches: [], skipped: 'no_coach' }

  let created = 0
  const coaches: string[] = []
  for (const [coach, student] of perCoach) {
    const cat = categoriesFromRows(rows, student)[0]
    if (!cat) continue
    const candidates = lessonIdeaCandidates(cat)
    if (!candidates.length) continue // nothing stands out: no idea (rule 54)

    // the student's active focus points of each dance (focus_points.dance is text[], app spellings)
    const fps = await must<{ id: string; dance: string[] | null }[]>(
      sb.from('focus_points').select('id, dance').eq('user_id', student).eq('status', 'active').eq('is_deleted', false),
      'focus_points',
    )
    const linked = (dance: string | null) =>
      dance ? fps.filter((f) => (f.dance ?? []).some((d) => canonicalDance(d) === dance)).map((f) => f.id).slice(0, 3) : []

    const words = await wordIdeas(candidates, student)
    const ideaRows = candidates.map((c, i) => ({
      result_id: resultId, student_id: student, coach_id: coach, kind: c.kind,
      finding: words[i].finding, idea: words[i].idea, short: words[i].short,
      focus_point_ids: linked(c.dance),
    }))
    const { error } = await sb.from('competition_lesson_ideas').insert(ideaRows)
    if (error) throw new Error(`insert ideas: ${error.message}`)
    created += ideaRows.length
    coaches.push(coach)

    const { data: u } = await sb.from('users').select('name').eq('id', student).maybeSingle()
    const first = ((u?.name as string | undefined) ?? '').trim().split(/\s+/)[0] || 'Your student'
    const n = ideaRows.length
    const { error: nErr } = await sb.from('notifications').insert({
      user_id: coach,
      type: 'competition_lesson_ideas',
      title: 'Lesson ideas',
      body: `${n} lesson idea${n === 1 ? '' : 's'} from ${first}'s ${comp?.name ?? 'competition'} marks`,
      data: { result_id: resultId, student_id: student, competition_id: category.competition_id, category_id: category.id },
    })
    if (nErr) console.warn('[competition-lesson-ideas] notify', nErr.message)
  }
  return { result_id: resultId, created, coaches }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  if (!isServiceCaller(req.headers.get('Authorization') ?? '')) return json({ error: 'forbidden' }, 403)
  let body: { result_id?: string } = {}
  try { body = await req.json() } catch { /* empty body */ }
  if (!/^[0-9a-f-]{36}$/i.test(body.result_id ?? '')) return json({ error: 'result_id is needed' }, 400)
  try {
    return json(await run(body.result_id!))
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error('[competition-lesson-ideas]', msg)
    return json({ error: msg }, 500)
  }
})
