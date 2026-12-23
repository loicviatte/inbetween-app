// Pure helpers for competition-plan: when a preparation opens, and which of the
// student's existing focus points go into the plan (rules 10-12). No I/O.
//
// The plan is made ONLY of focus points the student already has. Ranking is
// deterministic: dance of the competition's discipline first, then tier, status
// and how recently the point came up. The model may only pick and order among
// the ranked candidates (index.ts); this ranking is the fallback.

import { BALLROOM_DANCES, LATIN_DANCES, toDanceList } from '../_shared/dance.ts'

export type Discipline = 'latin' | 'standard'

// ─── Dates (YYYY-MM-DD, UTC arithmetic) ─────────────────────────────────────

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / 86_400_000)
}

/**
 * The preparation of a competition for one student: it opens `prepDays` before
 * the first category and the plan runs to the last category. Due when it has
 * opened (today or earlier) and the competition is still ahead.
 */
export function planWindow(firstDay: string, lastDay: string, prepDays: number, today: string) {
  const opens_on = addDays(firstDay, -prepDays)
  return { opens_on, ends_on: lastDay, due: opens_on <= today && today < firstDay }
}

/** Disciplines of the competition, most categories first (ties: earliest day). */
export function disciplinesByWeight(cats: Array<{ discipline: Discipline; day: string }>): Discipline[] {
  const w = new Map<Discipline, { n: number; first: string }>()
  for (const c of cats) {
    const x = w.get(c.discipline) ?? { n: 0, first: c.day }
    x.n++
    if (c.day < x.first) x.first = c.day
    w.set(c.discipline, x)
  }
  return [...w.entries()].sort((a, b) => b[1].n - a[1].n || a[1].first.localeCompare(b[1].first)).map(([d]) => d)
}

// ─── Focus points ───────────────────────────────────────────────────────────

export type FocusPoint = {
  id: string
  name: string
  subtitle: string | null
  dance: unknown
  status: string
  tier: string | null
  created_at: string
  last_mentioned_at: string | null
}

export type Ranked = FocusPoint & {
  score: number
  dances: string[]
  /** true: one of its dances is danced at the competition; null: no dance on the point. */
  dance_match: boolean | null
  last_seen: string
}

const PLAN_STATUSES = new Set(['active', 'past_candidate', 'past'])
const TIER_SCORE: Record<string, number> = { critical: 2, important: 1, supporting: 0 }
const STATUS_SCORE: Record<string, number> = { active: 1.5, past_candidate: 1, past: 0 }

/**
 * Candidates for the plan, best first. Kept: active and past_candidate points,
 * and past points that came up in the last `lookbackDays`. Left out: points
 * whose dances all belong to the other style.
 */
export function rankFocusPoints(fps: FocusPoint[], disciplines: Discipline[], today: string, lookbackDays = 56): Ranked[] {
  const compDances = new Set<string>([
    ...(disciplines.includes('latin') ? LATIN_DANCES : []),
    ...(disciplines.includes('standard') ? BALLROOM_DANCES : []),
  ])
  const out: Ranked[] = []
  for (const fp of fps) {
    if (!PLAN_STATUSES.has(fp.status)) continue
    const dances = toDanceList(fp.dance)
    const match = dances.length ? dances.some((d) => compDances.has(d)) : null
    if (match === false) continue
    const last_seen = [fp.created_at, fp.last_mentioned_at].filter((x): x is string => !!x).sort().pop() ?? fp.created_at
    const age = Math.max(0, daysBetween(last_seen, today))
    if (fp.status === 'past' && age > lookbackDays) continue
    const score = (match ? 3 : 0) + (TIER_SCORE[fp.tier ?? ''] ?? 0) + (STATUS_SCORE[fp.status] ?? 0) +
      2 * Math.max(0, 1 - age / lookbackDays)
    out.push({ ...fp, dances, dance_match: match, last_seen, score: Math.round(score * 1000) / 1000 })
  }
  return out.sort((a, b) => b.score - a.score || b.last_seen.localeCompare(a.last_seen))
}

/** 3 to 5 points: the top 3, then up to 5 while a point is at least half as strong as the best. */
export function pickPlan(ranked: Ranked[], min = 3, max = 5): Ranked[] {
  const out: Ranked[] = []
  for (const r of ranked) {
    if (out.length >= max) break
    if (out.length >= min && r.score < ranked[0].score * 0.5) break
    out.push(r)
  }
  return out
}

/**
 * The model's choice, kept only if it is made of candidates (no invented
 * point, no duplicate) and has 3-5 points (or every candidate when fewer).
 */
export function acceptModelPick(
  candidates: Ranked[],
  picked: Array<{ id: string; reason: string }>,
  min = 3,
  max = 5,
): Array<{ point: Ranked; reason: string }> | null {
  const byId = new Map(candidates.map((c) => [c.id, c]))
  const out: Array<{ point: Ranked; reason: string }> = []
  for (const p of picked) {
    const point = byId.get(p.id)
    if (!point || out.some((o) => o.point.id === p.id)) return null
    out.push({ point, reason: (p.reason ?? '').trim().slice(0, 160) })
  }
  const need = Math.min(min, candidates.length)
  if (out.length < need || out.length > max) return null
  return out
}
