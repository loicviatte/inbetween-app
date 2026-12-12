// competition-plan
//
// Opens the preparation plans (spec rules 10-12, 16). Called once a day by
// pg_cron (job 'competition-open-plans', migration 20261212c), service role only.
//
// POST { action: 'open_due', dry_run?: boolean }
//   For every competition whose first category is still ahead and whose
//   preparation has opened for a CONFIRMED dancer (first day − the student's
//   prep days, competition_prep_days.days else competition_settings.default_prep_days,
//   is today or earlier), with no plan yet for (competition, student) and a
//   coach for the competition's style:
//     - 3-5 of the student's EXISTING focus points (active, past_candidate, or
//       past in the last 8 weeks, not deleted), the competition's dances first.
//       Ranked in code; Claude only picks and orders among the ranked candidates
//       and gives a one-line reason. It never writes a focus point.
//     - competition_plans (status 'waiting', opens_on, ends_on = last category
//       day) + competition_plan_points, and a 'competition_plan_ready'
//       notification to the coach. The plan goes to the coach, never the student.
//   Idempotent: unique (competition_id, student_id); a plan of any status
//   (refused, expired, stopped…) is never re-opened.
// → { today, due, opened: [...], skipped: [...] }
//
// Europe/London calendar day. Plans whose window opened on a day the job did
// not run still open later, as long as the competition is ahead.

import { callAnthropic, createClient } from '../_shared/aiLogger.ts'
import { coachForStyle, loadCoachLinks, styleOfDiscipline } from '../_shared/competitionCoach.ts'
import {
  acceptModelPick,
  addDays,
  type Discipline,
  disciplinesByWeight,
  type FocusPoint,
  pickPlan,
  planWindow,
  rankFocusPoints,
  type Ranked,
} from './rank.ts'

const MODEL = 'claude-opus-5-5'
const MAX_PREP_DAYS = 28            // competition_settings.default_prep_days ≤ 28, prep_days.days ≤ 21
const MAX_PLANS_PER_RUN = 40        // the rest open on the next run
const MODEL_CANDIDATES = 8          // ranked points shown to the model

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const sb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY)

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** The cron caller: the exact injected service key, or a legacy service-role
 *  JWT. verify_jwt stays ON for this function, so the gateway has already
 *  checked that JWT's signature before the role claim is read here. */
function isServiceCaller(authHeader: string): boolean {
  const m = authHeader.match(/^\s*Bearer\s+(.+)$/i)
  if (!m) return false
  const token = m[1].trim()
  if (SERVICE_ROLE_KEY && token === SERVICE_ROLE_KEY) return true
  const parts = token.split('.')
  if (parts.length !== 3) return false
  try {
    const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(payload + '='.repeat((4 - (payload.length % 4)) % 4)))?.role === 'service_role'
  } catch {
    return false
  }
}

const londonToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date())

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  if (!isServiceCaller(req.headers.get('Authorization') ?? '')) return json({ error: 'forbidden' }, 403)
  let body: { action?: string; dry_run?: boolean } = {}
  try { body = await req.json() } catch { /* empty body */ }
  if (body.action !== 'open_due') return json({ error: 'Unknown action' }, 400)
  try {
    return json(await openDue(body.dry_run === true))
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error('[competition-plan]', msg)
    return json({ error: msg }, 500)
  }
})

type Cat = { competition_id: string; discipline: Discipline; day: string }
type Due = {
  competition_id: string
  competition: string
  student_id: string
  coach_id: string
  disciplines: Discipline[]
  cats: Cat[]
  opens_on: string
  ends_on: string
}
type Skipped = { competition_id: string; student_id: string; reason: string }

async function openDue(dryRun: boolean) {
  const today = londonToday()
  const skipped: Skipped[] = []

  // Competitions with a category in the reach of any preparation.
  const { data: near, error: e0 } = await sb.from('competition_categories')
    .select('competition_id').gt('day', today).lte('day', addDays(today, MAX_PREP_DAYS))
  if (e0) throw new Error(`categories: ${e0.message}`)
  const compIds = [...new Set((near ?? []).map((r) => r.competition_id as string))]
  if (compIds.length === 0) return { today, due: 0, opened: [], skipped }

  const [cats, comps, dancers, plans, settings] = await Promise.all([
    sb.from('competition_categories').select('competition_id, discipline, day').in('competition_id', compIds),
    sb.from('competitions').select('id, name').in('id', compIds),
    sb.from('competition_dancers').select('competition_id, user_id').in('competition_id', compIds).not('confirmed_at', 'is', null),
    sb.from('competition_plans').select('competition_id, student_id').in('competition_id', compIds),
    sb.from('competition_settings').select('default_prep_days').maybeSingle(),
  ])
  for (const r of [cats, comps, dancers, plans, settings]) if (r.error) throw new Error(r.error.message)

  const catsByComp = new Map<string, Cat[]>()
  for (const c of (cats.data ?? []) as Cat[]) catsByComp.set(c.competition_id, [...(catsByComp.get(c.competition_id) ?? []), c])
  const compName = new Map((comps.data ?? []).map((c) => [c.id as string, c.name as string]))
  const hasPlan = new Set((plans.data ?? []).map((p) => `${p.competition_id}|${p.student_id}`))
  const defaultDays = Number(settings.data?.default_prep_days ?? 7)

  const studentIds = [...new Set((dancers.data ?? []).map((d) => d.user_id as string))]
  if (studentIds.length === 0) return { today, dry_run: dryRun, due: 0, opened: [], skipped }
  const [prep, links] = await Promise.all([
    sb.from('competition_prep_days').select('student_id, days').in('student_id', studentIds),
    loadCoachLinks(sb, studentIds),
  ])
  if (prep.error) throw new Error(`prep days: ${prep.error.message}`)
  const prepDays = new Map((prep.data ?? []).map((p) => [p.student_id as string, Number(p.days)]))

  const due: Due[] = []
  for (const d of dancers.data ?? []) {
    const compId = d.competition_id as string
    const student = d.user_id as string
    const cs = catsByComp.get(compId) ?? []
    if (cs.length === 0 || hasPlan.has(`${compId}|${student}`)) continue
    const days = cs.map((c) => c.day).sort()
    const w = planWindow(days[0], days[days.length - 1], prepDays.get(student) ?? defaultDays, today)
    if (!w.due) continue
    // The coach of the competition's main style; the other style's coach if that one has none.
    const disciplines = disciplinesByWeight(cs)
    let coach: string | null = null
    let coachDisciplines: Discipline[] = []
    for (const disc of disciplines) {
      coach = coachForStyle(links.get(student), styleOfDiscipline(disc))
      if (coach) {
        // Every discipline this coach answers for in this competition.
        coachDisciplines = disciplines.filter((x) => coachForStyle(links.get(student), styleOfDiscipline(x)) === coach)
        break
      }
    }
    if (!coach) {
      skipped.push({ competition_id: compId, student_id: student, reason: 'no_coach' })
      continue
    }
    due.push({
      competition_id: compId, competition: compName.get(compId) ?? 'competition', student_id: student,
      coach_id: coach, disciplines: coachDisciplines, cats: cs, opens_on: w.opens_on, ends_on: w.ends_on,
    })
  }

  const names = new Map<string, string>()
  if (due.length) {
    const { data } = await sb.from('users').select('id, name').in('id', [...new Set(due.map((d) => d.student_id))])
    for (const u of data ?? []) names.set(u.id, (u.name ?? '').trim())
  }

  const opened: unknown[] = []
  for (const d of due.slice(0, MAX_PLANS_PER_RUN)) {
    try {
      const r = await openOne(d, names.get(d.student_id) || 'your student', today, dryRun)
      if (typeof r.skipped === 'string') skipped.push({ competition_id: d.competition_id, student_id: d.student_id, reason: r.skipped })
      else opened.push(r)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      console.error('[competition-plan] open', d.competition_id, d.student_id, msg)
      skipped.push({ competition_id: d.competition_id, student_id: d.student_id, reason: `error: ${msg}` })
    }
  }
  for (const d of due.slice(MAX_PLANS_PER_RUN)) {
    skipped.push({ competition_id: d.competition_id, student_id: d.student_id, reason: 'next_run' })
  }
  return { today, dry_run: dryRun, due: due.length, opened, skipped }
}

async function openOne(d: Due, studentName: string, today: string, dryRun: boolean): Promise<{ skipped?: string } & Record<string, unknown>> {
  const { data: fps, error } = await sb.from('focus_points')
    .select('id, name, subtitle, dance, status, tier, created_at, last_mentioned_at')
    .eq('user_id', d.student_id).eq('is_deleted', false)
    .in('status', ['active', 'past_candidate', 'past'])
    .order('created_at', { ascending: false }).limit(300)
  if (error) throw new Error(`focus points: ${error.message}`)

  const ranked = rankFocusPoints((fps ?? []) as FocusPoint[], d.disciplines, today)
  if (ranked.length === 0) return { skipped: 'no_focus_points' }

  let chosen: Array<{ point: Ranked; reason: string }> | null = null
  let by: 'model' | 'ranking' = 'ranking'
  if (ranked.length > 3) {
    chosen = await askModel(d, ranked.slice(0, MODEL_CANDIDATES))
    if (chosen) by = 'model'
  }
  if (!chosen) chosen = pickPlan(ranked).map((point) => ({ point, reason: '' }))

  const summary = {
    competition_id: d.competition_id, competition: d.competition, student_id: d.student_id, coach_id: d.coach_id,
    opens_on: d.opens_on, ends_on: d.ends_on, chosen_by: by,
    points: chosen.map((c) => ({ id: c.point.id, name: c.point.name, dances: c.point.dances, reason: c.reason })),
  }
  if (dryRun) return { ...summary, plan_id: null }

  const { data: plan, error: e1 } = await sb.from('competition_plans').insert({
    competition_id: d.competition_id, student_id: d.student_id, coach_id: d.coach_id,
    status: 'waiting', opens_on: d.opens_on, ends_on: d.ends_on,
  }).select('id').single()
  if (e1) {
    if (e1.code === '23505') return { skipped: 'exists' }   // another run got there first
    throw new Error(`plan: ${e1.message}`)
  }
  const { error: e2 } = await sb.from('competition_plan_points')
    .insert(chosen.map((c, i) => ({ plan_id: plan.id, focus_point_id: c.point.id, position: i + 1 })))
  if (e2) {
    await sb.from('competition_plans').delete().eq('id', plan.id)   // never leave an empty plan behind
    throw new Error(`plan points: ${e2.message}`)
  }
  const { error: e3 } = await sb.from('notifications').insert({
    user_id: d.coach_id,
    type: 'competition_plan_ready',
    title: 'Competition plan',
    body: `Plan for ${studentName}'s ${d.competition} to answer`,
    data: { plan_id: plan.id, competition_id: d.competition_id, student_id: d.student_id },
  })
  if (e3) console.warn('[competition-plan] notification', plan.id, e3.message)
  return { ...summary, plan_id: plan.id }
}

// ─── The model: pick and order among the ranked candidates ──────────────────

const PICK_SCHEMA = {
  type: 'object',
  properties: {
    points: {
      type: 'array',
      description: '3 to 5 of the candidates, in the order to work on them.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'The id of a candidate, copied exactly.' },
          reason: { type: 'string', description: 'One short line for the coach: why this point matters for this competition.' },
        },
        required: ['id', 'reason'],
        additionalProperties: false,
      },
    },
  },
  required: ['points'],
  additionalProperties: false,
}

const PICK_SYSTEM = `You help a dance coach prepare a student for a competition. You get the competition's categories and a list of the student's existing focus points (corrections from recent lessons), already ranked. Choose 3 to 5 of them for the last days before the competition and put them in the order the student should work on them.

Rules:
- Only use ids from the list. Never invent, merge or rename a focus point.
- Prefer points on the dances danced at this competition, the most important ones, and the ones from the latest lessons.
- Prefer points that show on the floor (posture, timing, connection, presentation) over long technical rebuilds.
- Each reason is one short line for the coach, in British English, no markdown.`

async function askModel(d: Due, candidates: Ranked[]): Promise<Array<{ point: Ranked; reason: string }> | null> {
  const input = {
    competition: d.competition,
    categories: d.cats.map((c) => ({ discipline: c.discipline, day: c.day })),
    focus_points: candidates.map((c) => ({
      id: c.id, name: c.name, detail: c.subtitle, dances: c.dances, tier: c.tier, status: c.status,
      last_lesson: c.last_seen.slice(0, 10),
    })),
  }
  try {
    const res = await callAnthropic(
      {
        model: MODEL,
        max_tokens: 4000,
        system: PICK_SYSTEM,
        messages: [{ role: 'user', content: JSON.stringify(input) }],
        output_config: { effort: 'low', format: { type: 'json_schema', schema: PICK_SCHEMA } },
        fallbacks: 'default',
        betas: ['server-side-fallback-2026-07-01'],
      },
      { supabase: sb, function_name: 'competition-plan', context: 'plan_pick', user_id: d.student_id },
    )
    if (res.stop_reason !== 'end_turn') return null
    const text = res.content?.find((b) => b.type === 'text')?.text ?? ''
    const parsed = JSON.parse(text) as { points?: Array<{ id: string; reason: string }> }
    return acceptModelPick(candidates, parsed.points ?? [])
  } catch (e) {
    console.warn('[competition-plan] model pick failed, using the ranking:', e instanceof Error ? e.message : e)
    return null
  }
}
