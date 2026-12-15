// competition-progress
//
// "My progress" and the reading of one competition (spec rules 46-52, 58).
// Every read uses the CALLER'S session: RLS (can_see_competition) decides who
// sees what — the dancer, the partner, the coach, the parent of a minor,
// admin. Feelings and words are never read here (rule 22b).
//
// POST { student_id, style: 'latin'|'standard', viewer?: 'student'|'coach'|'parent' }
//   → ProgressPayload (DEMO_PROGRESS shape) + { student_id, style, styleLabel,
//     partnerName }. viewer 'coach' (the caller must coach the student) adds
//     { coach: { toWatch, judgeApart, isolatedJudges, ideas: { count, from } } }.
// POST { action: 'reading', category_id, student_id? }
//   → the one-competition reading + judges table (DEMO_MARKS shape) for
//     MarksScreen; the coach also gets the category's isolated judges.
//
// viewer 'studio' is not served here: the studio reads competitions only through
// SECURITY DEFINER RPCs behind _studio_guard, which is not callable from an
// edge function on the member's behalf. A studio progress RPC is a follow-up.

import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2'
import {
  buildCoachExtras, buildProgress, categoriesFromRows, isolatedJudges, reading, settingsFromRow,
  type DbCategory, type DbRows, type Style,
} from '../_shared/competitionStats.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const UUID = /^[0-9a-f-]{36}$/i
const londonToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date())

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

async function must<T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>, what: string): Promise<T> {
  const { data, error } = await p
  if (error) throw new Error(`${what}: ${error.message}`)
  return (data ?? []) as T
}

/** Everything one dancer holds in a set of categories, read with the caller's session. */
async function loadRows(sb: SupabaseClient, categories: DbCategory[]): Promise<DbRows> {
  const catIds = categories.map((c) => c.id)
  const compIds = [...new Set(categories.map((c) => c.competition_id))]
  const empty: DbRows = { categories, competitionNames: {}, debriefs: [], results: [], rounds: [], dances: [], marks: [] }
  if (!catIds.length) return empty
  const [comps, debriefs, results] = await Promise.all([
    must<{ id: string; name: string }[]>(sb.from('competitions').select('id, name').in('id', compIds), 'competitions'),
    must<DbRows['debriefs']>(sb.from('competition_debriefs').select('category_id, user_id, round, place, place_tied, withdrew, n_couples').in('category_id', catIds), 'debriefs'),
    must<DbRows['results']>(sb.from('competition_results').select('id, category_id, n_couples, direct_final, final_place, final_place_tied').in('category_id', catIds), 'results'),
  ])
  const resIds = results.map((r) => r.id)
  const [rounds, dances, marks] = resIds.length
    ? await Promise.all([
      must<DbRows['rounds']>(sb.from('competition_result_rounds').select('result_id, round_index, round, couples_in_round, recalled').in('result_id', resIds), 'rounds'),
      must<DbRows['dances']>(sb.from('competition_result_dances').select('result_id, dance, place').in('result_id', resIds), 'dances'),
      must<DbRows['marks']>(sb.from('competition_marks').select('result_id, round_index, round, dance, judge_letter, judge_name, crossed, place').in('result_id', resIds), 'marks'),
    ])
    : [[], [], []]
  return {
    categories,
    competitionNames: Object.fromEntries(comps.map((c) => [c.id, c.name])),
    debriefs, results, rounds, dances, marks,
  }
}

async function isCoachOf(sb: SupabaseClient, student: string): Promise<boolean> {
  const { data, error } = await sb.rpc('coaches_student', { p_student: student })
  if (error) throw new Error(`coaches_student: ${error.message}`)
  return data === true
}

async function firstName(sb: SupabaseClient, id: string | null): Promise<string | null> {
  if (!id) return null
  const { data } = await sb.from('users').select('name').eq('id', id).maybeSingle()
  const name = (data?.name as string | undefined)?.trim()
  return name ? name.split(/\s+/)[0] : null
}

async function progress(sb: SupabaseClient, uid: string, body: { student_id?: string; style?: string; viewer?: string }) {
  const student = body.student_id ?? uid
  const style = body.style as Style
  if (!UUID.test(student) || (style !== 'latin' && style !== 'standard')) throw new HttpError(400, 'student_id and style (latin or standard) are needed.')
  const viewer = body.viewer ?? (student === uid ? 'student' : 'parent')
  if (viewer === 'studio') throw new HttpError(400, 'The studio view is not available here yet.')
  if (viewer === 'coach' && !(await isCoachOf(sb, student))) throw new HttpError(403, 'Only the student\'s coach sees this view.')

  // Confirmed competitions only: one waiting for the dancer's confirmation has no result (rule 5).
  const held = await must<{ competition_id: string }[]>(
    sb.from('competition_dancers').select('competition_id').eq('user_id', student).not('confirmed_at', 'is', null),
    'competition_dancers',
  )
  const compIds = held.map((h) => h.competition_id)
  const categories = compIds.length
    ? await must<DbCategory[]>(
      sb.from('competition_categories').select('id, competition_id, discipline, level, couple_id, day').in('competition_id', compIds).eq('discipline', style),
      'categories',
    )
    : []
  const [rows, settingsRow] = await Promise.all([
    loadRows(sb, categories),
    sb.from('competition_settings').select('trends_enabled, sigma_r, sigma_dance, sigma_group').maybeSingle().then((r) => r.data),
  ])
  const asOf = londonToday()
  const settings = settingsFromRow(settingsRow)
  const cats = categoriesFromRows(rows, student, asOf)
  const payload = buildProgress(cats, { style, settings, asOf })

  // the partner of the current series ("With Theo"), when they have an account
  let partnerName: string | null = null
  const key = cats.sort((a, b) => b.day.localeCompare(a.day))[0]?.partnerKey
  if (key && key !== 'solo') {
    const { data: couple } = await sb.from('couples').select('user_a_id, user_b_id').eq('id', key).maybeSingle()
    const other = couple ? (couple.user_a_id === student ? couple.user_b_id : couple.user_a_id) : null
    partnerName = await firstName(sb, other as string | null)
  }

  const base = { student_id: student, style, styleLabel: style === 'latin' ? 'Latin' : 'Ballroom', partnerName, ...payload }
  if (viewer !== 'coach') return base

  const extras = buildCoachExtras(cats, { style, settings, asOf })
  const ideas = await must<{ id: string; result_id: string; created_at: string }[]>(
    sb.from('competition_lesson_ideas').select('id, result_id, created_at').eq('student_id', student).eq('coach_id', uid)
      .eq('status', 'proposed').order('created_at', { ascending: false }),
    'competition_lesson_ideas',
  )
  const latest = ideas[0] ? cats.find((c) => c.resultId === ideas[0].result_id) : null
  return {
    ...base,
    who: await firstName(sb, student),
    coach: {
      toWatch: extras.toWatch,
      judgeApart: extras.judgeApart,
      isolatedJudges: extras.isolatedJudges,
      ideas: { count: ideas.length, from: latest ? `From the ${latest.competitionName} marks` : null },
    },
  }
}

async function readOne(sb: SupabaseClient, uid: string, body: { category_id?: string; student_id?: string }) {
  if (!UUID.test(body.category_id ?? '')) throw new HttpError(400, 'category_id is needed.')
  const { data: k, error } = await sb.from('competition_categories')
    .select('id, competition_id, discipline, level, age_group, partnering, couple_id, day').eq('id', body.category_id!).maybeSingle()
  if (error) throw new Error(`category: ${error.message}`)
  if (!k) throw new HttpError(404, 'Competition not found.')
  const dancer = body.student_id && UUID.test(body.student_id) ? body.student_id : uid
  const rows = await loadRows(sb, [k as DbCategory])
  const cat = categoriesFromRows(rows, dancer)[0]
  if (!cat) throw new HttpError(404, 'No result for this category yet.')
  const { data: res } = await sb.from('competition_results').select('couple_number').eq('category_id', k.id).maybeSingle()
  const coach = dancer !== uid && (await isCoachOf(sb, dancer))
  return {
    competition: { id: k.competition_id, name: cat.competitionName },
    category: { id: k.id, discipline: k.discipline, level: k.level, ageGroup: k.age_group, partnering: k.partnering, day: k.day },
    number: res?.couple_number ?? null,
    reading: reading(cat),
    ...(coach ? { isolatedJudges: isolatedJudges(cat) } : {}),
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  const authHeader = req.headers.get('Authorization') ?? ''
  if (!authHeader.startsWith('Bearer ')) return json({ error: 'Unauthorized' }, 401)

  let body: { action?: string; student_id?: string; style?: string; viewer?: string; category_id?: string }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Invalid JSON' }, 400)
  }

  // The caller's own session: the database decides what they may read.
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  })
  const { data: { user } } = await sb.auth.getUser(authHeader.slice(7))
  if (!user) return json({ error: 'Unauthorized' }, 401)

  try {
    if (body.action === 'reading') return json(await readOne(sb, user.id, body))
    return json(await progress(sb, user.id, body))
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status)
    console.error('[competition-progress]', e instanceof Error ? e.message : e)
    return json({ error: 'Your progress could not load just now. Try again in a minute.' }, 500)
  }
})
