import { isLatinDance, toDanceList } from './dance.ts'

export type Tier = 'critical' | 'important' | 'supporting'
export type FocusStatus = 'active' | 'past_candidate' | 'past'
export type Rating = 'hard' | 'struggled' | 'okay' | 'good' | 'great'

export interface FocusPoint {
  id: string
  student_id: string
  name?: string
  tier: Tier
  status: FocusStatus
  base_score: number
  practice_count: number
  coach_signal: number
  reactivated: boolean
  last_exposed_at: Date | null
  last_mentioned_at: Date | null
  lessons_since_mentioned: number
  train_target: number
  created_at: Date
}

export interface PracticeLog {
  focus_point_id: string
  duration_minutes: number
  rating: Rating
}

export const STARTING_SCORES: Record<Tier, number> = {
  critical: 10,
  important: 7,
  supporting: 5,
}

// Per-tier base train target = how many sessions to "train" a focus point.
// This is now the source of truth for the X/N progress (tier itself is just a
// display rank). It is STORED per focus point (focus_points.train_target) and
// grows by REDO_INCREMENT each time a focus must be redone (carry-over/merge).
export const TRAIN_TARGET_BY_TIER: Record<Tier, number> = {
  critical: 3,
  important: 2,
  supporting: 2,
}
export const REDO_INCREMENT = 2

// How many days a coach-pending merge_request waits before it escalates to the
// student. The only score/lifecycle constant still in use — everything else
// (priority weights, coach-signal deltas, reactivation, past-candidate
// thresholds) is gone: tier is a target-count rank only now.
export const MERGE_NOTIFY_STUDENT_DAYS = 7

// Display rank for reconciliation: critical outranks important outranks
// supporting. Used to decide which focus survives when a student has >3.
export const RECONCILE_TIER_RANK: Record<string, number> = {
  critical: 0,
  important: 1,
  supporting: 2,
}

// Reconciliation is PER dance category — a 2-style dancer keeps up to 3 Latin
// AND up to 3 Ballroom, they must never be mixed into one bucket. Mirrors the
// client's danceCategory.js: untagged focuses (no dance) belong to BOTH styles.
// Any dance value (TEXT, comma list, array) is read through toDanceList, so a
// "Cha-cha" or a class_inputs.dance string lands in the right style.
export function categoryFromDance(dance: unknown): 'latin' | 'ballroom' | null {
  const d = toDanceList(dance, { keepUnknown: true })
  if (d.length === 0) return null
  return d.some((x) => isLatinDance(x)) ? 'latin' : 'ballroom'
}

export function focusInCategory(dance: unknown, category: 'latin' | 'ballroom' | null): boolean {
  if (!category) return true
  const d = toDanceList(dance, { keepUnknown: true })
  if (d.length === 0) return true // untagged → counts in both styles
  const isLatin = d.some((x) => isLatinDance(x))
  return category === 'latin' ? isLatin : !isLatin
}

export function applyPracticeLog(focus: FocusPoint, _log: PracticeLog): FocusPoint {
  // Practice only advances the X/N train count. Tier is target-count only now:
  // a practice log must NOT move base_score nor trigger any lifecycle transition
  // — the focus point stays active until the coach validates or the student archives.
  return {
    ...focus,
    practice_count: focus.practice_count + 1,
  }
}

export function applyMerge(existing: FocusPoint): FocusPoint {
  // Re-mention of the same focus point (coach re-addressed it in a new class):
  // KEEP the train count (practice_count is NOT reset) and grow the target by
  // REDO_INCREMENT — it must be redone, so e.g. 3/3 → 3/5. No score, no decay.
  return {
    ...existing,
    train_target: existing.train_target + REDO_INCREMENT,
    last_mentioned_at: new Date(),
  }
}

/** Map a DB row to the FocusPoint interface */
export function dbRowToFocusPoint(row: any): FocusPoint {
  return {
    id: row.id,
    student_id: row.user_id,
    name: row.name,
    tier: row.tier as Tier,
    status: row.status as FocusStatus,
    base_score: row.base_score ?? 5,
    practice_count: row.practice_count ?? 0,
    coach_signal: row.coach_signal ?? 0,
    reactivated: row.reactivated ?? false,
    last_exposed_at: row.last_exposed_at ? new Date(row.last_exposed_at) : null,
    last_mentioned_at: row.last_mentioned_at ? new Date(row.last_mentioned_at) : null,
    lessons_since_mentioned: row.lessons_since_mentioned ?? 0,
    train_target: row.train_target ?? TRAIN_TARGET_BY_TIER[row.tier as Tier] ?? 2,
    created_at: new Date(row.created_at),
  }
}

/** Extract DB-updatable fields from a FocusPoint */
export function focusPointToDbUpdate(fp: FocusPoint): Record<string, unknown> {
  return {
    status: fp.status,
    base_score: fp.base_score,
    practice_count: fp.practice_count,
    coach_signal: fp.coach_signal,
    reactivated: fp.reactivated,
    last_exposed_at: fp.last_exposed_at?.toISOString() ?? null,
    last_mentioned_at: fp.last_mentioned_at?.toISOString() ?? null,
    lessons_since_mentioned: fp.lessons_since_mentioned,
    train_target: fp.train_target,
  }
}

// ─── More focus points (migration 20261209d) ─────────────────────────────────
// Every number mirrors public.focus_level_config / src/config/focusLevels.js.
// The code runs before AND after the migration: anything that needs its
// columns or tables checks hasFocusLevels() first and falls back to the old
// behaviour (3 per style, no cycle, no bonus) when they are not there yet.
export const BASE_MIN = 3
export const BASE_MAX = 5
export const BASE_DEFAULT = 3

export function clampBase(n: unknown): number {
  const v = typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : BASE_DEFAULT
  return Math.max(BASE_MIN, Math.min(BASE_MAX, v))
}

/** A lesson's style from its dances; the coach's registered style when the
 *  lesson names none; null when neither says (then any setting matches). */
export function styleFromDance(
  dance: unknown,
  coachStyle?: string | null,
): 'latin' | 'ballroom' | null {
  const fromDance = categoryFromDance(dance)
  if (fromDance) return fromDance
  const cs = (coachStyle ?? '').trim().toLowerCase()
  if (cs === 'latin') return 'latin'
  if (cs === 'ballroom' || cs === 'standard') return 'ballroom'
  return null
}

// Probe once per isolate: true is cached for good, false for a minute (the
// migration can land while an isolate is warm).
let focusLevelsProbe: { ok: boolean; at: number } | null = null
export async function hasFocusLevels(supabase: any): Promise<boolean> {
  if (focusLevelsProbe && (focusLevelsProbe.ok || Date.now() - focusLevelsProbe.at < 60_000)) {
    return focusLevelsProbe.ok
  }
  let ok = false
  try {
    const [a, b] = await Promise.all([
      supabase.from('focus_points').select('focus_role, focus_rank').limit(1),
      supabase.from('focus_cycles').select('id').limit(1),
    ])
    ok = !a.error && !b.error
  } catch {
    ok = false
  }
  focusLevelsProbe = { ok, at: Date.now() }
  return ok
}

/** The dancer's base count for a style: the current cycle's base_count in that
 *  style (or an untagged cycle) — the newest by LESSON date (lesson_at), not
 *  by when it was scored: a lesson scored late never becomes "current".
 *  Default 3. Never throws. */
export async function currentBaseCount(
  supabase: any,
  userId: string,
  category: 'latin' | 'ballroom' | null,
  levels?: boolean,
): Promise<number> {
  if (!(levels ?? await hasFocusLevels(supabase))) return BASE_DEFAULT
  try {
    let q = supabase
      .from('focus_cycles')
      .select('base_count')
      .eq('user_id', userId)
      .order('lesson_at', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(1)
    if (category) q = q.or(`category.eq.${category},category.is.null`)
    const { data, error } = await q
    if (error || !data?.[0]) return BASE_DEFAULT
    return clampBase(data[0].base_count)
  } catch {
    return BASE_DEFAULT
  }
}

// ─── Reconciliation auto-resolve (18h publish) ────────────────────────────────
// When the new focuses auto-publish and a student is left with more than their
// base count (3 by default, 3..5 with "More focus points") of active,
// non-group private focuses IN A DANCE CATEGORY because a "not yet" carry-over
// (is_held=true) was never reconciled, the carry-over WINS by default: drop the
// lowest-ranked NEW (non-held) focuses down to the cap, keeping the carry-over(s).
// PER CATEGORY — a 2-style dancer can hold N Latin + N Ballroom. Bonus points
// (focus_role='bonus') never count toward the cap and are never dropped here.
// Mirrors the coach's ReconcileFocusSheet default. Returns how many were dropped.
export async function autoResolveCarryover(supabase: any, studentId: string): Promise<number> {
  const levels = await hasFocusLevels(supabase)
  const { data: rows } = await supabase
    .from('focus_points')
    .select(levels ? 'id, tier, is_held, created_at, dance, focus_role' : 'id, tier, is_held, created_at, dance')
    .eq('user_id', studentId)
    .eq('status', 'active')
    .eq('is_other', false)
    .eq('is_deleted', false)
    .or('group_fp.is.null,group_fp.eq.false')

  const all = ((rows ?? []) as any[]).filter((f) => f.focus_role !== 'bonus')
  const droppedIds = new Set<string>()

  for (const category of ['latin', 'ballroom'] as const) {
    const cap = await currentBaseCount(supabase, studentId, category, levels)
    const fps = all.filter((f) => !droppedIds.has(f.id) && focusInCategory(f.dance, category))
    if (fps.length <= cap) continue
    const carried = fps.filter((f) => f.is_held === true)
    if (carried.length === 0) continue // over the cap without a carry-over is not an auto case
    const fresh = fps.filter((f) => f.is_held !== true)
    if (fresh.length === 0) continue

    // Keep all carry-overs (capped) + the highest-ranked fresh up to the cap
    // total; drop the lowest-ranked fresh (supporting first, then newest).
    const keepFresh = Math.max(0, cap - carried.length)
    const dropIds = [...fresh]
      .sort((a, b) =>
        (RECONCILE_TIER_RANK[b.tier] ?? 2) - (RECONCILE_TIER_RANK[a.tier] ?? 2)
        || new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, fresh.length - keepFresh)
      .map((f) => f.id)
    for (const id of dropIds) droppedIds.add(id)
  }

  if (droppedIds.size === 0) return 0
  await supabase
    .from('focus_points')
    .update({ status: 'past' })
    .in('id', [...droppedIds])
  return droppedIds.size
}
