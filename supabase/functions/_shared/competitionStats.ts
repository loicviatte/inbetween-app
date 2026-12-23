// Competition statistics (spec-competitions.md, rules 30-58, version 4).
//
// Pure: no I/O, no clock (the caller passes `asOf`). Every sentence is English
// and never negative: the app never comments a bad result (rule 19b). The
// payload shapes follow the demo data the screens were built on
// (src/components/competitions/demo.js: DEMO_PROGRESS, DEMO_COACH_PROGRESS,
// DEMO_MARKS), so the screens switch from demo to real data without layout
// changes.
//
// Units (rules 33-35)
//   series   one partner (couple id, or solo) in one style. A partner change
//            starts a new series; the old one stays in the history.
//   day      every category of one day and one style is one point; dance gaps
//            are computed inside each category first, then averaged over the
//            day. Two categories of the same day are never compared.
//   eligible N >= 5 couples and no confirmed withdrawal (scores, dances,
//            trends, the sentence); N >= 6 for records (best place).
//
// Trends, arrows and dance groups (rules 39-45) are computed only when
// settings.trendsEnabled; the sigmas always come from settings.

import { canonicalDance, LATIN_DANCES, BALLROOM_DANCES } from './dance.ts'

// ─── types ───────────────────────────────────────────────────────────────────

export type Style = 'latin' | 'standard'
export type RoundCode =
  | 'round_1' | 'round_2' | 'round_3' | 'round_4' | 'round_5'
  | 'quarter_final' | 'semi_final' | 'final' | 'did_not_dance'

/** competition_marks: a cross (rounds before the final) or a place (final). */
export interface MarkRow {
  roundIndex: number
  round: string
  dance: string
  judgeLetter: string
  judgeName?: string | null
  crossed?: boolean | null
  place?: number | null
}

/** competition_result_rounds. */
export interface RoundRow {
  roundIndex: number
  round: string
  couplesInRound?: number | null
  recalled?: boolean | null
}

/** competition_result_dances: the couple's place per dance in the final. */
export interface DanceRow {
  dance: string
  place: number | null
}

/** One category held by one dancer: category + debrief + imported result. */
export interface CategoryResult {
  categoryId: string
  competitionId: string
  competitionName: string
  day: string // YYYY-MM-DD
  style: Style
  level: string
  /** Series key: the couple id, or 'solo'. */
  partnerKey: string
  // debrief (competition_debriefs)
  round?: RoundCode | null
  debriefPlace?: number | null
  debriefPlaceTied?: boolean
  /** Confirmed withdrawal: history only, out of every calculation (rule 36). */
  withdrew?: boolean
  // imported result (competition_results + rounds + dances + marks)
  resultId?: string | null
  nCouples?: number | null
  directFinal?: boolean
  finalPlace?: number | null
  finalPlaceTied?: boolean
  rounds?: RoundRow[]
  dances?: DanceRow[]
  marks?: MarkRow[]
}

export interface StatsSettings {
  trendsEnabled: boolean
  sigmaR: number
  sigmaDance: number
  sigmaGroup: number
}

/** Starting values (rules 39, 43). The live values come from competition_settings. */
export const DEFAULT_SETTINGS: StatsSettings = {
  trendsEnabled: false,
  sigmaR: 0.23,
  sigmaDance: 0.15,
  sigmaGroup: 0.18,
}

export interface Figure {
  value: string
  unit: string | null
  caption: string
}

export type HeadlineKind =
  | 'level_up' | 'win' | 'win_streak' | 'first_final' | 'final_streak' | 'trend'
  | 'final' | 'season_best' | 'judges' | 'rounds' | 'neutral'

export interface Headline {
  kind: HeadlineKind
  text: string
  figure: Figure
}

// ─── constants ───────────────────────────────────────────────────────────────

export const MIN_ELIGIBLE_N = 5
export const MIN_RECORD_N = 6
export const DAYS_FOR_TRENDS = 4
const Z_ON = 2.5
const Z_OFF = 2
const WEAK_DANCE = -0.2
const MONTH = 30.4375 // days
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const LADDER: RoundCode[] = ['round_1', 'round_2', 'round_3', 'round_4', 'round_5', 'quarter_final', 'semi_final', 'final']

// The journey chart (src/components/competitions/progress.js): x in the
// viewBox 62..318, months labelled under the points.
export const JOURNEY_X0 = 86
export const JOURNEY_X1 = 290

// ─── small helpers ───────────────────────────────────────────────────────────

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`)
const monthsBetween = (a: string, b: string) => (dayMs(b) - dayMs(a)) / 86400000 / MONTH
const monthIdx = (d: string) => Number(d.slice(5, 7)) - 1
const normLevel = (l: string) => (l ?? '').trim().toLowerCase()
const danceName = (raw: string) => canonicalDance(raw) ?? (raw ?? '').trim()
const lowerDance = (d: string) => d.toLowerCase()

/** "the UK Open" — never "the The …". */
export function theName(name: string): string {
  return /^the\s/i.test(name) ? name : `the ${name}`
}

/** "cha cha and samba", "a, b and c". */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`
}

/** Rule 47: "4th", a tie "=2nd" (never "1.5th" or "8.5th"). */
export function formatPlace(place: number, tied = false): string {
  const whole = Math.floor(place)
  return tied || whole !== place ? `=${ordinal(whole)}` : ordinal(whole)
}

/** Rule 47: a place always carries the category's size: "4th of 5". */
export function formatPlaceOf(place: number, n: number, tied = false): string {
  return `${formatPlace(place, tied)} of ${n}`
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`
}

function danceOrder(style: Style): readonly string[] {
  return style === 'latin' ? LATIN_DANCES : BALLROOM_DANCES
}
function sortDances(names: string[], style: Style): string[] {
  const order = danceOrder(style)
  const rank = (d: string) => (order.indexOf(d) === -1 ? 99 : order.indexOf(d))
  return [...names].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
}

// ─── levels ──────────────────────────────────────────────────────────────────

/**
 * A rank for free-text levels, to tell a move up from a move down (rule 46.1).
 * null when unknown: an unknown change restarts the R series but is never
 * announced.
 */
export function levelRank(level: string): number | null {
  const l = normLevel(level)
  if (!l) return null
  if (/newcomer|beginner|debutant|social/.test(l)) return 1
  if (/novice/.test(l)) return 2
  if (/pre[\s-]?champ/.test(l)) return 4
  if (/intermediate|\binter\b/.test(l)) return 3
  if (/rising\s*star/.test(l)) return 5
  if (/professional|\bpro\b/.test(l)) return 7
  if (/champ|open|amateur/.test(l)) return 6
  return null
}

// ─── one category ────────────────────────────────────────────────────────────

/** Round code from a published round name ("1st round", "Semi-final", "Final"). */
export function parseRound(text: string, index: number): RoundCode {
  const t = (text ?? '').toLowerCase()
  if (/semi|1\/2/.test(t)) return 'semi_final'
  if (/quarter|1\/4/.test(t)) return 'quarter_final'
  if (/final/.test(t)) return 'final'
  const n = Math.max(1, Math.min(5, index))
  return `round_${n}` as RoundCode
}

/** The stage reached: the debrief's round, else read from the marks. */
export function stageReached(c: CategoryResult): RoundCode | null {
  if (c.round) return c.round
  if (c.finalPlace != null || c.directFinal) return 'final'
  const rows = c.rounds?.length ? c.rounds : (c.marks ?? []).map((m) => ({ roundIndex: m.roundIndex, round: m.round }))
  if (!rows.length) return null
  const last = rows.reduce((a, b) => (b.roundIndex > a.roundIndex ? b : a))
  return parseRound(last.round, last.roundIndex)
}

export function reachedFinal(c: CategoryResult): boolean {
  return stageReached(c) === 'final'
}

export function stageLabel(r: RoundCode | null): string {
  switch (r) {
    case 'final': return 'Final'
    case 'semi_final': return 'Semi-final'
    case 'quarter_final': return 'Quarter-final'
    case 'did_not_dance': return 'Did not dance'
    case null: return ''
    default: return `Round ${String(r).slice(6)}`
  }
}

/** The journey chart's rows: Final, Semi, Quarter, Round 2, Round 1 (rounds 2-5 share "Round 2"). */
export function journeyStage(r: RoundCode | null): 'Final' | 'Semi' | 'Quarter' | 'Round 2' | 'Round 1' | null {
  switch (r) {
    case 'final': return 'Final'
    case 'semi_final': return 'Semi'
    case 'quarter_final': return 'Quarter'
    case 'round_1': return 'Round 1'
    case 'round_2': case 'round_3': case 'round_4': case 'round_5': return 'Round 2'
    default: return null
  }
}

function stageRank(r: RoundCode | null): number {
  return r ? LADDER.indexOf(r) : -1
}

/** Rule 31: no round before the final. */
export function isDirectFinal(c: CategoryResult): boolean {
  if (c.directFinal) return true
  const idx = new Set([...(c.rounds ?? []).map((r) => r.roundIndex), ...(c.marks ?? []).map((m) => m.roundIndex)])
  if (!(reachedFinal(c) && idx.size === 1 && c.resultId != null && (c.rounds?.length ?? 0) + (c.marks?.length ?? 0) > 0)) return false
  // Only the final was sent, but the category had more couples than the final.
  const inFinal = (c.rounds ?? []).find((r) => [...idx][0] === r.roundIndex)?.couplesInRound ?? null
  return !(inFinal != null && c.nCouples != null && c.nCouples > inFinal)
}

/** Couples in the final. */
export function finalistsOf(c: CategoryResult): number | null {
  const fr = finalRound(c)
  const row = c.rounds?.find((r) => r.roundIndex === fr)
  if (row?.couplesInRound) return row.couplesInRound
  const places = (c.marks ?? []).filter((m) => m.roundIndex === fr && m.place != null).map((m) => m.place as number)
  if (places.length) return Math.max(...places, ...(c.dances ?? []).map((d) => d.place ?? 0))
  if (isDirectFinal(c) && c.nCouples) return c.nCouples
  return null
}

function finalRound(c: CategoryResult): number | null {
  const idx = (c.marks ?? []).filter((m) => m.place != null).map((m) => m.roundIndex)
  if (idx.length) return Math.max(...idx)
  const fr = (c.rounds ?? []).find((r) => parseRound(r.round, r.roundIndex) === 'final')
  return fr ? fr.roundIndex : null
}

/**
 * The place used for R (rule 37). A final: the final place. Eliminated before
 * the final: the middle of the band of couples eliminated at that round.
 */
export function effectivePlace(c: CategoryResult): number | null {
  if (c.finalPlace != null) return c.finalPlace
  const n = c.nCouples ?? null
  const rows = [...(c.rounds ?? [])].sort((a, b) => a.roundIndex - b.roundIndex)
  if (rows.length && !reachedFinal(c)) {
    // the round the couple went out in (rows may also list later rounds)
    const stage = stageReached(c)
    const last = rows.find((r) => parseRound(r.round, r.roundIndex) === stage) ?? rows.find((r) => r.recalled === false) ?? rows[rows.length - 1]
    const inRound = last.couplesInRound ?? (rows.length === 1 ? n : null)
    if (inRound) {
      // couples who went on: the next round's size when imported, else the
      // published place, else about half the round (usual recall)
      const next = (c.rounds ?? []).find((r) => r.roundIndex === last.roundIndex + 1)?.couplesInRound
      if (next && next < inRound) return (next + 1 + inRound) / 2
      if (c.debriefPlace != null) return c.debriefPlace
      const went = Math.max(1, Math.round(inRound / 2))
      return (went + 1 + inRound) / 2
    }
  }
  if (c.debriefPlace != null) return c.debriefPlace
  return null
}

/** Rule 37: R = (N - place) / (N - 1). */
export function relativeRank(c: CategoryResult): number | null {
  const n = c.nCouples
  const p = effectivePlace(c)
  if (!n || n < 2 || p == null) return null
  return Math.max(0, Math.min(1, (n - p) / (n - 1)))
}

/** Rule 35: N >= 5, an imported result, no confirmed withdrawal. */
export function isEligible(c: CategoryResult): boolean {
  return !c.withdrew && c.resultId != null && (c.nCouples ?? 0) >= MIN_ELIGIBLE_N
}
/** Rule 35: records need N >= 6. */
export function isRecordEligible(c: CategoryResult): boolean {
  return isEligible(c) && (c.nCouples ?? 0) >= MIN_RECORD_N
}

/** The couple's place in each dance of the final: the "Final mark" table, else the judges' median. */
export function finalDancePlaces(c: CategoryResult): Map<string, number> {
  const out = new Map<string, number>()
  for (const d of c.dances ?? []) if (d.place != null) out.set(danceName(d.dance), d.place)
  const fr = finalRound(c)
  if (fr == null) return out
  const by = new Map<string, number[]>()
  for (const m of c.marks ?? []) {
    if (m.roundIndex !== fr || m.place == null) continue
    const d = danceName(m.dance)
    by.set(d, [...(by.get(d) ?? []), m.place])
  }
  for (const [d, ps] of by) if (!out.has(d)) out.set(d, median(ps))
  return out
}

/** Judges' marks in one round, per dance → [{letter, name, value}]. */
function roundMarks(c: CategoryResult, roundIndex: number) {
  const by = new Map<string, MarkRow[]>()
  for (const m of c.marks ?? []) {
    if (m.roundIndex !== roundIndex) continue
    const d = danceName(m.dance)
    by.set(d, [...(by.get(d) ?? []), m])
  }
  return by
}

function lastMarkedRound(c: CategoryResult): number | null {
  const idx = (c.marks ?? []).map((m) => m.roundIndex)
  return idx.length ? Math.max(...idx) : null
}

/**
 * Rule 38, the strength of each dance against the couple's other dances in
 * this category (about -1..+1):
 *   final       (mean of the couple's dance places - place in the dance) / (finalists - 1)
 *   pre-final   share of judges who crossed the couple in the dance - mean share over the round's dances
 * Pre-final uses the last round the couple danced.
 */
export function danceStrengths(c: CategoryResult): Map<string, number> {
  const out = new Map<string, number>()
  if (reachedFinal(c)) {
    const places = finalDancePlaces(c)
    const k = finalistsOf(c)
    if (places.size >= 2 && k && k > 1) {
      const avg = mean([...places.values()])
      for (const [d, p] of places) out.set(d, (avg - p) / (k - 1))
      return out
    }
  }
  const r = lastMarkedRound(c)
  if (r == null) return out
  const by = roundMarks(c, r)
  const share = new Map<string, number>()
  for (const [d, ms] of by) {
    const crosses = ms.filter((m) => m.crossed != null)
    if (crosses.length) share.set(d, crosses.filter((m) => m.crossed).length / crosses.length)
  }
  if (share.size < 2) return out
  const avg = mean([...share.values()])
  for (const [d, s] of share) out.set(d, s - avg)
  return out
}

/** Rounds passed in this category (rule 46.6d), when the rounds are known. */
export function roundsPassed(c: CategoryResult): number | null {
  const rows = c.rounds ?? []
  if (rows.length) {
    if (rows.some((r) => r.recalled != null)) return rows.filter((r) => r.recalled).length
    return rows.length - 1
  }
  const idx = new Set((c.marks ?? []).map((m) => m.roundIndex))
  return idx.size ? idx.size - 1 : null
}

// ─── withdrawal (rule 36) ────────────────────────────────────────────────────

/**
 * Suggest "Withdrew?" only if, from one dance on, every judge placed the
 * couple last in that dance and every later one, while before it the couple
 * was on average at least 2 places better, with at least 3 couples. A couple
 * already last everywhere: only the dancer's own word counts (no suggestion).
 */
export function detectWithdrawal(c: CategoryResult): { suggest: boolean; fromDance: string | null } {
  const none = { suggest: false, fromDance: null }
  const fr = finalRound(c)
  const last = finalistsOf(c)
  if (fr == null || !last || last < 3) return none
  const by = roundMarks(c, fr)
  const dances = sortDances([...by.keys()], c.style)
  if (dances.length < 2) return none
  const allLast = (d: string) => (by.get(d) ?? []).every((m) => m.place === last) && (by.get(d) ?? []).length > 0
  for (let k = 1; k < dances.length; k++) {
    if (!dances.slice(k).every(allLast)) continue
    const before = dances.slice(0, k).flatMap((d) => (by.get(d) ?? []).map((m) => m.place as number))
    if (before.length && mean(before) <= last - 2) return { suggest: true, fromDance: dances[k] }
  }
  return none
}

// ─── days and series (rules 33, 34) ──────────────────────────────────────────

export interface DayPoint {
  day: string
  partnerKey: string
  /** The level of the day's largest category (R series restarts on a change). */
  level: string
  categories: CategoryResult[]
  /** Mean of the day's category R (within-category first, rule 34). */
  r: number | null
  /** Per dance, the mean over the day's categories of the within-category strength. */
  strengths: Map<string, number>
}

/** Eligible categories of one style grouped by day (one point per day). */
export function groupByDay(cats: CategoryResult[], style: Style, partnerKey?: string): DayPoint[] {
  const by = new Map<string, CategoryResult[]>()
  for (const c of cats) {
    if (c.style !== style || !isEligible(c)) continue
    if (partnerKey != null && c.partnerKey !== partnerKey) continue
    const key = `${c.day}|${c.partnerKey}`
    by.set(key, [...(by.get(key) ?? []), c])
  }
  const out: DayPoint[] = []
  for (const list of by.values()) {
    const rs = list.map(relativeRank).filter((x): x is number => x != null)
    const acc = new Map<string, number[]>()
    for (const c of list) for (const [d, s] of danceStrengths(c)) acc.set(d, [...(acc.get(d) ?? []), s])
    const strengths = new Map<string, number>()
    for (const [d, xs] of acc) strengths.set(d, mean(xs))
    const main = list.reduce((a, b) => ((b.nCouples ?? 0) > (a.nCouples ?? 0) ? b : a))
    out.push({ day: list[0].day, partnerKey: list[0].partnerKey, level: main.level, categories: list, r: rs.length ? mean(rs) : null, strengths })
  }
  return out.sort((a, b) => a.day.localeCompare(b.day))
}

/** The current series of a style: the partner of the most recent category. */
export function currentSeries(cats: CategoryResult[], style: Style): string | null {
  const list = cats.filter((c) => c.style === style).sort((a, b) => b.day.localeCompare(a.day))
  return list[0]?.partnerKey ?? null
}

// ─── trends (rules 39-42) ────────────────────────────────────────────────────

/** Least-squares slope (per month) and z = b * sqrt(Sxx) / sigma. */
export function trendZ(points: { day: string; y: number }[], sigma: number): { b: number; z: number } | null {
  if (points.length < 3) return null
  const t = points.map((p) => monthsBetween(points[0].day, p.day))
  const y = points.map((p) => p.y)
  const tm = mean(t)
  const ym = mean(y)
  const sxx = t.reduce((a, x) => a + (x - tm) ** 2, 0)
  if (sxx <= 0) return null
  const b = t.reduce((a, x, i) => a + (x - tm) * (y[i] - ym), 0) / sxx
  return { b, z: (b * Math.sqrt(sxx)) / sigma }
}

export interface TrendState {
  dir: 'up' | 'down' | null
  /** First day of the 6-month window at the last point. */
  since: string | null
  months: number
  z: number | null
  slope: number | null
}

/**
 * Scan a series point by point (each new point is one evaluation): an arrow
 * comes on when z >= 2.5 at a new point and at the previous new point, with at
 * least 4 eligible days; it goes away as soon as |z| < 2 (no past-tense line).
 */
export function seriesTrend(points: { day: string; y: number }[], sigma: number): TrendState {
  const evalAt = (i: number) => {
    const from = points[i].day
    const win = points.slice(0, i + 1).filter((p) => monthsBetween(p.day, from) <= 6 + 1e-9)
    return { win, tz: trendZ(win, sigma) }
  }
  let dir: 'up' | 'down' | null = null
  let prevZ: number | null = null
  let last: ReturnType<typeof evalAt> | null = null
  for (let i = 0; i < points.length; i++) {
    const e = evalAt(i)
    last = e
    const z = e.tz?.z ?? null
    const enough = i + 1 >= DAYS_FOR_TRENDS
    if (dir === 'up' && (z == null || z < Z_OFF)) dir = null
    if (dir === 'down' && (z == null || z > -Z_OFF)) dir = null
    if (!dir && enough && z != null && prevZ != null) {
      if (z >= Z_ON && prevZ >= Z_ON) dir = 'up'
      else if (z <= -Z_ON && prevZ <= -Z_ON) dir = 'down'
    }
    prevZ = z
  }
  if (!last || !points.length) return { dir: null, since: null, months: 0, z: null, slope: null }
  const since = last.win[0]?.day ?? null
  return {
    dir,
    since,
    months: since ? Math.max(1, Math.round(monthsBetween(since, points[points.length - 1].day))) : 0,
    z: last.tz?.z ?? null,
    slope: last.tz?.b ?? null,
  }
}

export interface Trends {
  r: TrendState
  dances: Record<string, TrendState>
  /** Dances with a ↑ that passes the R guard-rail (rule 40). */
  rising: string[]
  /** Coach only (rule 42). */
  toWatch: string | null
}

/** Rules 39-42 on the eligible days of one series. Arrows vanish after 3 months without a new point. */
export function computeTrends(days: DayPoint[], settings: StatsSettings, asOf: string): Trends {
  const empty: Trends = { r: { dir: null, since: null, months: 0, z: null, slope: null }, dances: {}, rising: [], toWatch: null }
  if (!days.length || monthsBetween(days[days.length - 1].day, asOf) > 3) return empty
  // R restarts at each level change
  let start = 0
  for (let i = 1; i < days.length; i++) if (normLevel(days[i].level) !== normLevel(days[i - 1].level)) start = i
  const rPts = days.slice(start).filter((d) => d.r != null).map((d) => ({ day: d.day, y: d.r as number }))
  const r = seriesTrend(rPts, settings.sigmaR)
  // dance series continue across levels
  const names = new Set<string>()
  for (const d of days) for (const k of d.strengths.keys()) names.add(k)
  const dances: Record<string, TrendState> = {}
  for (const name of names) {
    const pts = days.filter((d) => d.strengths.has(name)).map((d) => ({ day: d.day, y: d.strengths.get(name) as number }))
    const t = seriesTrend(pts, settings.sigmaDance)
    // guard-rail: a dance ↑ needs the R slope not negative, a ↓ not positive
    if (t.dir === 'up' && !(r.slope != null && r.slope >= 0)) t.dir = null
    if (t.dir === 'down' && !(r.slope != null && r.slope <= 0)) t.dir = null
    dances[name] = t
  }
  const rising = Object.entries(dances).filter(([, t]) => t.dir === 'up').sort((a, b) => (b[1].z ?? 0) - (a[1].z ?? 0)).map(([d]) => d)
  let toWatch: string | null = null
  if (r.dir === 'down' && r.since) toWatch = `Overall results going down since ${MONTHS_LONG[monthIdx(r.since)]}`
  else if (!rising.length) {
    const down = Object.entries(dances).filter(([, t]) => t.dir === 'down').sort((a, b) => (a[1].z ?? 0) - (b[1].z ?? 0))[0]
    if (down && down[1].since) toWatch = `${down[0]} going down since ${MONTHS_LONG[monthIdx(down[1].since)]}`
  }
  return { r, dances, rising, toWatch }
}

// ─── dance groups (rules 43-45) ──────────────────────────────────────────────

export interface DanceGroups {
  strong: string[]
  average: string[]
  rising: string[]
  strengthen: string[]
  /** "No dance stands out yet", or null. */
  note: string | null
}

/**
 * Last 4 months; per dance z_d = mean strength * sqrt(n_d) / sigma (n_d =
 * categories where it was danced). >= 2.5 strong point, <= -2.5 to strengthen.
 * At least 2 categories per dance and 4 eligible days. Never a ranking.
 * null when there are no detailed marks at all.
 */
export function danceGroups(cats: CategoryResult[], style: Style, partnerKey: string | null, settings: StatsSettings, asOf: string, rising: string[] = []): DanceGroups | null {
  const series = cats.filter((c) => c.style === style && isEligible(c) && (partnerKey == null || c.partnerKey === partnerKey))
  if (!series.some((c) => (c.marks?.length ?? 0) > 0 || (c.dances?.length ?? 0) > 0)) return null
  const recent = series.filter((c) => monthsBetween(c.day, asOf) <= 4 + 1e-9 && c.day <= asOf)
  const days = new Set(series.map((c) => c.day))
  const acc = new Map<string, number[]>()
  for (const c of recent) for (const [d, s] of danceStrengths(c)) acc.set(d, [...(acc.get(d) ?? []), s])
  const g: DanceGroups = { strong: [], average: [], rising: [], strengthen: [], note: null }
  if (days.size >= DAYS_FOR_TRENDS) {
    for (const [d, xs] of acc) {
      if (xs.length < 2) continue
      const z = (mean(xs) * Math.sqrt(xs.length)) / settings.sigmaGroup
      if (z >= Z_ON) g.strong.push(d)
      else if (z <= -Z_ON) g.strengthen.push(d)
      else g.average.push(d)
    }
  }
  g.strong = sortDances(g.strong, style)
  g.average = sortDances(g.average, style)
  g.strengthen = sortDances(g.strengthen, style)
  g.rising = sortDances(rising.filter((d) => [...g.strong, ...g.average, ...g.strengthen].includes(d)), style)
  if (!g.strong.length && !g.strengthen.length) g.note = 'No dance stands out yet'
  return g
}

// ─── the season, markers (rule 49) ───────────────────────────────────────────

/** The dance season starts on 1 September. */
export function seasonStart(asOf: string): string {
  const y = Number(asOf.slice(0, 4))
  return monthIdx(asOf) >= 8 ? `${y}-09-01` : `${y - 1}-09-01`
}

function isWin(c: CategoryResult): boolean {
  return c.finalPlace != null && Math.floor(c.finalPlace) === 1
}
function isNonDirectFinal(c: CategoryResult): boolean {
  return reachedFinal(c) && !isDirectFinal(c)
}

export interface Markers {
  competitions: number | null
  finals: number | null
  wins: number | null
  best: string | null
  of: number | null
}

/**
 * Rule 49, at one level, this season, eligible categories: competitions (days),
 * finals (not direct, days), wins (days), best place in a final (N >= 6). A
 * zero counter is null: never "0 finals".
 */
export function markersFor(cats: CategoryResult[], level: string, asOf: string): Markers {
  const from = seasonStart(asOf)
  const at = cats.filter((c) => isEligible(c) && normLevel(c.level) === normLevel(level) && c.day >= from && c.day <= asOf)
  const days = (f: (c: CategoryResult) => boolean) => new Set(at.filter(f).map((c) => c.day)).size
  const competitions = days(() => true)
  const finals = days(isNonDirectFinal)
  const wins = days(isWin)
  let best: CategoryResult | null = null
  for (const c of at) {
    if (!isRecordEligible(c) || !reachedFinal(c) || c.finalPlace == null) continue
    if (!best || (relativeRank(c) ?? -1) > (relativeRank(best) ?? -1)) best = c
  }
  return {
    competitions: competitions || null,
    finals: finals || null,
    wins: wins || null,
    best: best ? formatPlace(best.finalPlace as number, best.finalPlaceTied) : null,
    of: best ? (best.nCouples as number) : null,
  }
}

// ─── the headline sentence (rule 46) ─────────────────────────────────────────

interface CompGroup { competitionId: string; name: string; first: string; last: string; cats: CategoryResult[] }

function byCompetition(cats: CategoryResult[]): CompGroup[] {
  const m = new Map<string, CompGroup>()
  for (const c of cats) {
    const g = m.get(c.competitionId) ?? { competitionId: c.competitionId, name: c.competitionName, first: c.day, last: c.day, cats: [] }
    g.cats.push(c)
    if (c.day < g.first) g.first = c.day
    if (c.day > g.last) g.last = c.day
    m.set(c.competitionId, g)
  }
  return [...m.values()].sort((a, b) => b.last.localeCompare(a.last) || b.first.localeCompare(a.first))
}

function topLevelCat(list: CategoryResult[]): CategoryResult | null {
  let best: CategoryResult | null = null
  for (const c of list) {
    const r = levelRank(c.level)
    if (r == null) continue
    if (!best || r > (levelRank(best.level) as number)) best = c
  }
  return best
}

function bestByR(list: CategoryResult[]): CategoryResult {
  return list.reduce((a, b) => ((relativeRank(b) ?? -1) > (relativeRank(a) ?? -1) ? b : a))
}

/** Consecutive days at a level, newest first, where `hit` held; `skip` days neither count nor break. */
function streakAtLevel(series: CategoryResult[], level: string, hit: (c: CategoryResult) => boolean, skip?: (list: CategoryResult[]) => boolean): number {
  const at = series.filter((c) => normLevel(c.level) === normLevel(level))
  const days = [...new Set(at.map((c) => c.day))].sort().reverse()
  let n = 0
  for (const d of days) {
    const list = at.filter((c) => c.day === d)
    if (skip?.(list)) continue
    if (list.some(hit)) n++
    else break
  }
  return n
}

export interface HeadlineOptions {
  style: Style
  settings: StatsSettings
  asOf: string
  /** Trend results for priority 5 (only used when settings.trendsEnabled). */
  trends?: Trends | null
}

/**
 * Rule 46: the first that applies, never negative, counted per level and on
 * eligible categories only (N >= 5) of the current series (same partner, same
 * style). null when the style has no category at all.
 */
export function headline(cats: CategoryResult[], opts: HeadlineOptions): Headline | null {
  const { style, asOf } = opts
  const key = currentSeries(cats, style)
  if (key == null) return null
  const all = cats.filter((c) => c.style === style && c.partnerKey === key && !c.withdrew)
  const series = all.filter(isEligible)
  const comps = byCompetition(series)
  const lastComp = comps[0]

  if (lastComp) {
    const lastCats = lastComp.cats
    const prev = comps.slice(1)
    const at = theName(lastComp.name)

    // 1. moved up a level (a move down is never announced)
    const top = topLevelCat(lastCats)
    const prevTop = prev.length ? topLevelCat(prev[0].cats) : null
    if (top && prevTop && (levelRank(top.level) as number) > (levelRank(prevTop.level) as number)) {
      return { kind: 'level_up', text: `You moved up to ${top.level}`, figure: { value: top.level, unit: null, caption: `You moved up to ${top.level}` } }
    }

    // 2. a win; several days in a row at that level
    const wins = lastCats.filter(isWin)
    if (wins.length) {
      const w = topLevelCat(wins) ?? wins[0]
      const n = streakAtLevel(series, w.level, isWin)
      if (n >= 2) {
        return { kind: 'win_streak', text: `${n} wins in a row in ${w.level}`, figure: { value: String(n), unit: 'wins in a row', caption: `In ${w.level}` } }
      }
      return {
        kind: 'win',
        text: `Win in ${w.level} at ${at}`,
        figure: { value: formatPlace(w.finalPlace as number, w.finalPlaceTied), unit: `of ${w.nCouples}`, caption: `Win in ${w.level} at ${at}` },
      }
    }

    // 3. first final at a level (not a direct final; never a final there before, direct or not)
    const finals = lastCats.filter(isNonDirectFinal)
    for (const f of [...finals].sort((a, b) => (levelRank(b.level) ?? 0) - (levelRank(a.level) ?? 0))) {
      const before = all.some((c) => c.competitionId !== lastComp.competitionId && c.day <= lastComp.last && normLevel(c.level) === normLevel(f.level) && reachedFinal(c))
      if (!before) {
        const place = f.finalPlace != null ? formatPlace(f.finalPlace, f.finalPlaceTied) : 'Final'
        return { kind: 'first_final', text: `Your first final in ${f.level}`, figure: { value: place, unit: f.finalPlace != null ? `of ${f.nCouples}` : null, caption: `Your first final in ${f.level}` } }
      }
    }

    // 4. finals in a row (>= 3 days, not direct finals: a day of direct finals only is skipped)
    for (const f of finals) {
      const n = streakAtLevel(series, f.level, isNonDirectFinal, (list) => list.every((c) => reachedFinal(c) && isDirectFinal(c)))
      if (n >= 3) {
        return { kind: 'final_streak', text: `${n} finals in a row in ${f.level}`, figure: { value: String(n), unit: 'finals in a row', caption: `In ${f.level}` } }
      }
    }

    // 5. a rising trend (trends switched on only)
    if (opts.settings.trendsEnabled && opts.trends) {
      const t = opts.trends
      const d = t.rising[0]
      if (d) {
        const months = t.dances[d].months
        const caption = `Your ${lowerDance(d)} has been improving`
        return { kind: 'trend', text: `${caption} for ${plural(months, 'month', 'months')}`, figure: { value: String(months), unit: months === 1 ? 'month' : 'months', caption } }
      }
      if (t.r.dir === 'up') {
        const months = t.r.months
        const caption = 'Your results have been improving'
        return { kind: 'trend', text: `${caption} for ${plural(months, 'month', 'months')}`, figure: { value: String(months), unit: months === 1 ? 'month' : 'months', caption } }
      }
    }

    // 6. one fact of the last competition
    // a. a final (not direct)
    if (finals.length) {
      const f = bestByR(finals)
      if (f.finalPlace != null) {
        const p = formatPlace(f.finalPlace, f.finalPlaceTied)
        return { kind: 'final', text: `Final at ${at}, ${p} of ${f.nCouples}`, figure: { value: p, unit: `of ${f.nCouples}`, caption: `Final at ${at}` } }
      }
    }
    // b. best result of the season at this level and style (best R among finals N >= 6)
    const from = seasonStart(asOf)
    const recordFinals = lastCats.filter((c) => isRecordEligible(c) && reachedFinal(c) && c.finalPlace != null)
    for (const f of recordFinals.length ? [bestByR(recordFinals)] : []) {
      const season = series.filter((c) => c.day >= from && normLevel(c.level) === normLevel(f.level) && isRecordEligible(c) && reachedFinal(c) && c.finalPlace != null)
      const r = relativeRank(f) ?? -1
      if (season.every((c) => (relativeRank(c) ?? -1) <= r)) {
        const p = formatPlace(f.finalPlace as number, f.finalPlaceTied)
        return { kind: 'season_best', text: `Your best result of the season: ${p} of ${f.nCouples}`, figure: { value: p, unit: `of ${f.nCouples}`, caption: 'Your best result of the season' } }
      }
    }
    // c. at least 2 judges placed the couple 2+ places better than its place in a dance, none last
    let judgeFact: { n: number; worst: number; mixed: boolean; dance: string } | null = null
    for (const c of lastCats) {
      const fr = finalRound(c)
      const last = finalistsOf(c)
      if (fr == null || !last) continue
      const places = finalDancePlaces(c)
      for (const [d, ms] of roundMarks(c, fr)) {
        const dp = places.get(d)
        if (dp == null || ms.some((m) => m.place === last)) continue
        const good = ms.filter((m) => m.place != null && (m.place as number) <= dp - 2).map((m) => m.place as number)
        if (good.length < 2) continue
        const cand = { n: good.length, worst: Math.max(...good), mixed: new Set(good).size > 1, dance: d }
        if (!judgeFact || cand.n > judgeFact.n || (cand.n === judgeFact.n && cand.worst < judgeFact.worst)) judgeFact = cand
      }
    }
    if (judgeFact) {
      const placed = `${ordinal(judgeFact.worst)}${judgeFact.mixed ? ' or better' : ''}`
      const caption = `placed you ${placed} in ${lowerDance(judgeFact.dance)}`
      return { kind: 'judges', text: `${judgeFact.n} judges ${caption}`, figure: { value: String(judgeFact.n), unit: 'judges', caption } }
    }
    // d. rounds passed, only if more than the median of the 4 previous competitions
    const passedOf = (g: CompGroup) => {
      const xs = g.cats.map(roundsPassed).filter((x): x is number => x != null)
      return xs.length ? Math.max(...xs) : null
    }
    const now = passedOf(lastComp)
    const before = prev.map(passedOf).filter((x): x is number => x != null).slice(0, 4)
    if (now != null && now > 0 && before.length === 4 && now > median(before)) {
      const unit = now === 1 ? 'round passed' : 'rounds passed'
      return { kind: 'rounds', text: `${now} ${unit} at ${at}`, figure: { value: String(now), unit, caption: `At ${at}` } }
    }
  }

  // 7. neutral, counted exactly as the markers (current level, this season)
  return neutralHeadline(cats, style, key, asOf)
}

function neutralHeadline(cats: CategoryResult[], style: Style, key: string, asOf: string): Headline {
  const all = cats.filter((c) => c.style === style && c.partnerKey === key)
  const level = currentLevel(all) ?? ''
  const m = markersFor(all, level, asOf)
  let n = m.competitions ?? 0
  if (!n) {
    // nothing eligible yet: count the days danced this season (never "0 competitions")
    const from = seasonStart(asOf)
    n = new Set(all.filter((c) => c.day >= from && c.day <= asOf).map((c) => c.day)).size || new Set(all.map((c) => c.day)).size
  }
  const finals = m.finals ? ` · ${plural(m.finals, 'final', 'finals')}` : ''
  return {
    kind: 'neutral',
    text: `${plural(n, 'competition', 'competitions')} this season${finals}`,
    figure: { value: String(n), unit: n === 1 ? 'competition' : 'competitions', caption: `This season${finals}` },
  }
}

/** The level of the most recent eligible category (else the most recent one). */
export function currentLevel(list: CategoryResult[]): string | null {
  const sorted = [...list].sort((a, b) => b.day.localeCompare(a.day))
  return (sorted.find(isEligible) ?? sorted[0])?.level ?? null
}

// ─── the journey (rule 48) and "N more competitions" (rule 50) ───────────────

export interface JourneyPoint {
  x: number
  stage: 'Final' | 'Semi' | 'Quarter' | 'Round 2' | 'Round 1'
  couples: number
  place?: string
  day: string
  categoryId: string
  hollow: boolean
  directFinal: boolean
}
export interface Journey {
  months: [string, number][]
  points: JourneyPoint[]
  levelChange: { x: number; label: string } | null
  changes: { x: number; label: string; kind: 'level' | 'partner' }[]
}

/**
 * One point per day (several categories that day: the furthest stage, then the
 * best R). x along the months axis of the chart; dot size by N, hollow under
 * 5 couples; a line where the level or the partner changes. Withdrawals stay
 * in the history with the stage they reached.
 */
export function journey(cats: CategoryResult[], style: Style): Journey {
  const byDay = new Map<string, CategoryResult>()
  for (const c of cats) {
    if (c.style !== style) continue
    const st = journeyStage(stageReached(c))
    if (!st) continue
    const cur = byDay.get(c.day)
    if (!cur) { byDay.set(c.day, c); continue }
    const a = stageRank(stageReached(c)), b = stageRank(stageReached(cur))
    if (a > b || (a === b && (relativeRank(c) ?? -1) > (relativeRank(cur) ?? -1))) byDay.set(c.day, c)
  }
  const list = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day))
  const t0 = list.length ? dayMs(list[0].day) : 0
  const t1 = list.length ? dayMs(list[list.length - 1].day) : 0
  const xOf = (d: string) => (t1 === t0 ? (JOURNEY_X0 + JOURNEY_X1) / 2 : JOURNEY_X0 + ((dayMs(d) - t0) / (t1 - t0)) * (JOURNEY_X1 - JOURNEY_X0))
  const r1 = (x: number) => Math.round(x * 10) / 10
  const points: JourneyPoint[] = list.map((c) => {
    const p: JourneyPoint = {
      x: r1(xOf(c.day)),
      stage: journeyStage(stageReached(c)) as JourneyPoint['stage'],
      couples: c.nCouples ?? 0,
      day: c.day,
      categoryId: c.categoryId,
      hollow: (c.nCouples ?? 0) < MIN_ELIGIBLE_N,
      directFinal: isDirectFinal(c),
    }
    if (reachedFinal(c) && c.finalPlace != null) p.place = formatPlace(c.finalPlace, c.finalPlaceTied)
    return p
  })
  const months: [string, number][] = []
  let lastKey = ''
  let lastX = -Infinity
  for (const p of points) {
    const key = p.day.slice(0, 7)
    if (key === lastKey || p.x - lastX < 26) continue
    months.push([MONTHS_SHORT[monthIdx(p.day)], p.x])
    lastKey = key
    lastX = p.x
  }
  const changes: Journey['changes'] = []
  for (let i = 1; i < list.length; i++) {
    const x = r1((points[i - 1].x + points[i].x) / 2)
    if (list[i].partnerKey !== list[i - 1].partnerKey) changes.push({ x, label: 'New partner', kind: 'partner' })
    else if (normLevel(list[i].level) !== normLevel(list[i - 1].level)) changes.push({ x, label: list[i].level, kind: 'level' })
  }
  const lc = changes[changes.length - 1]
  return { months, points, levelChange: lc ? { x: lc.x, label: lc.label } : null, changes }
}

/**
 * Rule 50: eligible days still needed (per style) before trends and dance
 * groups; or, when every category so far had fewer than 5 couples, the
 * dedicated line. Both null once there are 4 eligible days.
 */
export function toSee(cats: CategoryResult[], style: Style): { toSee: number | null; text: string | null } {
  const mine = cats.filter((c) => c.style === style)
  const eligibleDays = new Set(mine.filter(isEligible).map((c) => c.day)).size
  if (eligibleDays >= DAYS_FOR_TRENDS) return { toSee: null, text: null }
  const imported = mine.filter((c) => !c.withdrew && c.resultId != null)
  if (!eligibleDays && imported.length && imported.every((c) => (c.nCouples ?? 0) < MIN_ELIGIBLE_N)) {
    return { toSee: null, text: 'Your progress will show with categories of at least 5 couples' }
  }
  const n = DAYS_FOR_TRENDS - eligibleDays
  return { toSee: n, text: `${plural(n, 'more competition', 'more competitions')} to see your progress` }
}

// ─── one competition: the reading (rule 51) ──────────────────────────────────

export interface ReadingFinal {
  kind: 'final'
  place: number | null
  placeText: string | null
  round: string
  couples: number | null
  judges: string[]
  judgeNames: Record<string, string>
  finalists: number | null
  bestDance: string | null
  toStrengthen: string | null
  dances: { dance: string; marks: (number | null)[]; place: number | null; placeText: string | null }[]
  lines: ReadingLines
  withdrawal: { suggest: boolean; fromDance: string | null }
}
export interface ReadingRecall {
  kind: 'recall'
  place: number | null
  placeText: string | null
  round: string
  couples: number | null
  judges: string[]
  judgeNames: Record<string, string>
  /** Marks needed to go through: not in the imported format, null. */
  cutoff: number | null
  bestDance: string | null
  toStrengthen: string | null
  dances: { dance: string; recalled: number[] }[]
  lines: ReadingLines
  withdrawal: { suggest: boolean; fromDance: string | null }
}
export interface ReadingLines {
  place: string | null
  best: string | null
  toStrengthen: string | null
  /** "Dances at the same level that day" when no dance stands out. */
  sameLevel: string | null
}

/**
 * Pick the dances named in the reading: a dance is named only when it is at
 * least `gap` from the mean of the other dances; ties are named together; one
 * dance is never both best and to strengthen. `lowIsBetter` for places.
 */
export function standouts(values: Map<string, number>, lowIsBetter: boolean, gap = 1, style?: Style): { best: string[]; weak: string[] } {
  const names = [...values.keys()]
  if (names.length < 2) return { best: [], weak: [] }
  const sign = lowIsBetter ? 1 : -1
  const better: string[] = []
  const worse: string[] = []
  for (const d of names) {
    const others = names.filter((o) => o !== d).map((o) => values.get(o) as number)
    const diff = sign * (mean(others) - (values.get(d) as number)) // > 0: better than the others
    if (diff >= gap - 1e-9) better.push(d)
    else if (diff <= -gap + 1e-9) worse.push(d)
  }
  const pick = (list: string[], wantBest: boolean) => {
    if (!list.length) return []
    const vals = list.map((d) => sign * (values.get(d) as number))
    const target = wantBest ? Math.min(...vals) : Math.max(...vals)
    const out = list.filter((d) => sign * (values.get(d) as number) === target)
    return style ? sortDances(out, style) : out
  }
  const best = pick(better, true)
  const weak = pick(worse, false).filter((d) => !best.includes(d))
  return { best, weak }
}

/** Rule 51 + the judges table (MarksScreen, DEMO_MARKS shape). */
export function reading(c: CategoryResult): ReadingFinal | ReadingRecall | null {
  if (!c.resultId && !(c.marks?.length)) return null
  const n = c.nCouples ?? null
  const fr = reachedFinal(c) ? finalRound(c) : null
  const placeNum = c.finalPlace ?? c.debriefPlace ?? null
  const tied = c.finalPlace != null ? !!c.finalPlaceTied : !!c.debriefPlaceTied
  const placeText = placeNum != null ? (n ? formatPlaceOf(placeNum, n, tied) : formatPlace(placeNum, tied)) : null
  const withdrawal = detectWithdrawal(c)

  const judgesOf = (round: number) => {
    const letters = [...new Set((c.marks ?? []).filter((m) => m.roundIndex === round).map((m) => m.judgeLetter))].sort()
    const names: Record<string, string> = {}
    for (const m of c.marks ?? []) if (m.roundIndex === round && m.judgeName) names[m.judgeLetter] = m.judgeName
    return { letters, names }
  }
  const linesOf = (best: string[], weak: string[]): ReadingLines => ({
    place: placeText,
    best: best.length ? joinNames(best) : null,
    toStrengthen: weak.length ? joinNames(weak) : null,
    sameLevel: !best.length && !weak.length ? 'Dances at the same level that day' : null,
  })

  if (fr != null || (reachedFinal(c) && (c.dances?.length ?? 0) > 0)) {
    const round = fr ?? 0
    const { letters, names } = judgesOf(round)
    const places = finalDancePlaces(c)
    const by = roundMarks(c, round)
    const dances = sortDances([...new Set([...places.keys(), ...by.keys()])], c.style).map((d) => {
      const ms = by.get(d) ?? []
      const p = places.get(d) ?? null
      return { dance: d, marks: letters.map((l) => ms.find((m) => m.judgeLetter === l)?.place ?? null), place: p, placeText: p != null ? formatPlace(p) : null }
    })
    const { best, weak } = standouts(places, true, 1, c.style)
    return {
      kind: 'final', place: placeNum, placeText, round: 'Final', couples: n, judges: letters, judgeNames: names,
      finalists: finalistsOf(c), bestDance: best.length ? joinNames(best) : null, toStrengthen: weak.length ? joinNames(weak) : null,
      dances, lines: linesOf(best, weak), withdrawal,
    }
  }

  const round = lastMarkedRound(c)
  if (round == null) {
    return {
      kind: 'recall', place: placeNum, placeText, round: stageLabel(stageReached(c)), couples: n, judges: [], judgeNames: {}, cutoff: null,
      bestDance: null, toStrengthen: null, dances: [], lines: linesOf([], []), withdrawal,
    }
  }
  const { letters, names } = judgesOf(round)
  const by = roundMarks(c, round)
  const crosses = new Map<string, number>()
  const dances = sortDances([...by.keys()], c.style).map((d) => {
    const ms = by.get(d) ?? []
    const recalled = letters.map((l) => (ms.find((m) => m.judgeLetter === l)?.crossed ? 1 : 0))
    crosses.set(d, recalled.reduce((a: number, b: number) => a + b, 0))
    return { dance: d, recalled }
  })
  // before the final the unit is one judge's cross instead of one place
  const { best, weak } = standouts(crosses, false, 1, c.style)
  const markRound = (c.marks ?? []).find((m) => m.roundIndex === round)
  return {
    kind: 'recall', place: placeNum, placeText, round: stageLabel(stageReached(c)) || stageLabel(parseRound(markRound?.round ?? '', round)),
    couples: n, judges: letters, judgeNames: names, cutoff: null,
    bestDance: best.length ? joinNames(best) : null, toStrengthen: weak.length ? joinNames(weak) : null,
    dances, lines: linesOf(best, weak), withdrawal,
  }
}

// ─── isolated judge (rule 52, coach only) ────────────────────────────────────

export interface IsolatedJudge {
  dance: string
  judge: string // the name when imported, else the letter
  judgeLetter: string
  place: number
  others: number[]
  text: string
}

/**
 * Exactly one judge 4+ places from the judges' median place in a dance, every
 * other judge within ±1. Final marks only (crosses carry no place).
 */
export function isolatedJudges(c: CategoryResult): IsolatedJudge[] {
  const fr = finalRound(c)
  if (fr == null) return []
  const out: IsolatedJudge[] = []
  for (const [d, ms] of roundMarks(c, fr)) {
    const placed = ms.filter((m) => m.place != null)
    if (placed.length < 3) continue
    const med = median(placed.map((m) => m.place as number))
    const far = placed.filter((m) => Math.abs((m.place as number) - med) >= 4)
    const rest = placed.filter((m) => !far.includes(m))
    if (far.length !== 1 || !rest.every((m) => Math.abs((m.place as number) - med) <= 1)) continue
    const j = far[0]
    const others = [...new Set(rest.map((m) => m.place as number))].sort((a, b) => a - b)
    const othersText = others.length === 1 ? ordinal(others[0]) : `${others.slice(0, -1).map(ordinal).join(', ')} or ${ordinal(others[others.length - 1])}`
    const who = j.judgeName || `Judge ${j.judgeLetter}`
    out.push({
      dance: d, judge: who, judgeLetter: j.judgeLetter, place: j.place as number, others,
      text: `${c.competitionName}, ${d}: ${who} placed them ${ordinal(j.place as number)}, the others ${othersText}`,
    })
  }
  return sortDances(out.map((o) => o.dance), c.style).map((d) => out.find((o) => o.dance === d) as IsolatedJudge)
}

// ─── lesson ideas (rules 53-55) ──────────────────────────────────────────────

export type IdeaKind = 'weak_dance' | 'isolated_judge' | 'general_basics'
export interface IdeaCandidate {
  kind: IdeaKind
  dance: string | null
  /** The figures of this competition only: never a trend. */
  facts: Record<string, unknown>
}

/**
 * Rule 54, from one category's marks: a dance clearly under the others
 * (strength <= -0.20) → work that dance; an isolated judge → image, energy,
 * presentation; low in every dance → general basics. Nothing when nothing
 * stands out. Never two categories compared (rule 34). At most 3.
 */
export function lessonIdeaCandidates(c: CategoryResult): IdeaCandidate[] {
  if (!isEligible(c)) return []
  const out: IdeaCandidate[] = []
  const strengths = danceStrengths(c)
  const final = reachedFinal(c) && finalRound(c) != null
  const places = final ? finalDancePlaces(c) : new Map<string, number>()
  const base = {
    competition: c.competitionName, level: c.level, style: c.style === 'latin' ? 'Latin' : 'Ballroom',
    stage: stageLabel(stageReached(c)), couples: c.nCouples,
    place: c.finalPlace != null ? formatPlaceOf(c.finalPlace, c.nCouples as number, c.finalPlaceTied) : null,
  }
  const weak = [...strengths.entries()].filter(([, s]) => s <= WEAK_DANCE + 1e-9).sort((a, b) => a[1] - b[1]).slice(0, 2)
  for (const [d, s] of weak) {
    const facts: Record<string, unknown> = { ...base, dance: d, strength: Math.round(s * 100) / 100 }
    if (final) {
      const fr = finalRound(c) as number
      const best = [...places.entries()].sort((a, b) => a[1] - b[1])[0]
      facts.dance_place = places.has(d) ? formatPlace(places.get(d) as number) : null
      facts.best_dance = best && best[0] !== d ? best[0] : null
      facts.best_dance_place = best && best[0] !== d ? formatPlace(best[1]) : null
      const spread = new Map<number, number>()
      for (const m of roundMarks(c, fr).get(d) ?? []) if (m.place != null) spread.set(m.place, (spread.get(m.place) ?? 0) + 1)
      facts.judges_split = [...spread.entries()].sort((a, b) => a[0] - b[0]).map(([p, k]) => `${k} placed them ${ordinal(p)}`)
      facts.finalists = finalistsOf(c)
    } else {
      const r = lastMarkedRound(c) as number
      const by = roundMarks(c, r)
      const count = (x: string) => (by.get(x) ?? []).filter((m) => m.crossed).length
      const judges = (by.get(d) ?? []).length
      const best = [...by.keys()].sort((a, b) => count(b) - count(a))[0]
      facts.round = stageLabel(parseRound((by.get(d) ?? [])[0]?.round ?? '', r))
      facts.marks_in_dance = `${count(d)} of ${judges} judges`
      facts.best_dance = best !== d ? best : null
      facts.best_dance_marks = best !== d ? `${count(best)} of ${(by.get(best) ?? []).length} judges` : null
    }
    out.push({ kind: 'weak_dance', dance: d, facts })
  }
  for (const j of isolatedJudges(c)) {
    if (out.length >= 3) break
    out.push({ kind: 'isolated_judge', dance: j.dance, facts: { ...base, dance: j.dance, judge: j.judge, judge_place: ordinal(j.place), other_judges: j.others.map(ordinal) } })
  }
  if (!weak.length && out.length < 3) {
    let low = false
    if (final) {
      const k = finalistsOf(c)
      low = !!k && places.size >= 2 && [...places.values()].every((p) => p > (2 * k) / 3)
    } else {
      const r = lastMarkedRound(c)
      if (r != null) {
        const by = roundMarks(c, r)
        const shares = [...by.values()].map((ms) => ms.filter((m) => m.crossed).length / Math.max(1, ms.length))
        low = shares.length >= 2 && shares.every((s) => s <= 1 / 3)
      }
    }
    if (low) out.push({ kind: 'general_basics', dance: null, facts: { ...base } })
  }
  return out.slice(0, 3)
}

/** Plain English wording when the model is not available (figures only, never a trend). */
export function fallbackIdeaText(c: IdeaCandidate): { finding: string; idea: string; short: string } {
  const f = c.facts as Record<string, string | number | null | string[]>
  const at = theName(String(f.competition))
  if (c.kind === 'weak_dance') {
    const d = String(c.dance)
    const lead = `${d} was their lowest dance at ${at}`
    const vs = f.dance_place && f.best_dance ? ` (${f.dance_place}, against ${f.best_dance_place} in ${lowerDance(String(f.best_dance))})` : f.marks_in_dance ? ` (${f.marks_in_dance}${f.best_dance ? `, against ${f.best_dance_marks} in ${lowerDance(String(f.best_dance))}` : ''})` : ''
    const split = Array.isArray(f.judges_split) && f.judges_split.length > 1 ? ` The judges were split: ${joinNames(f.judges_split as string[])}.` : ''
    return {
      finding: `${lead}${vs}.${split}`,
      idea: `Dance the ${lowerDance(d)} in full at the end of the lesson, as in a final.`,
      short: `${d} in full, at the end`,
    }
  }
  if (c.kind === 'isolated_judge') {
    const others = (f.other_judges as string[]) ?? []
    return {
      finding: `In ${lowerDance(String(c.dance))}, one judge placed them ${f.judge_place}. The others placed them ${others.length > 1 ? `${others.slice(0, -1).join(', ')} or ${others[others.length - 1]}` : others[0]}.`,
      idea: `Work on how the ${lowerDance(String(c.dance))} reads from the edge of the floor: entrance, energy, presentation.`,
      short: `${c.dance} from the edge of the floor`,
    }
  }
  return {
    finding: `At ${at}, no single dance stood apart: the marks were close in every dance.`,
    idea: 'Spend the lesson on general basics shared by every dance: posture, timing and connection.',
    short: 'General basics in every dance',
  }
}

// ─── the progress payload (DEMO_PROGRESS / DEMO_COACH_PROGRESS shape) ────────

export interface ProgressCompetitionRow {
  id: string
  categoryId: string
  name: string
  badge: { day: string; month: string }
  meta: string
}

export interface ProgressPayload {
  style: Style
  figure: Figure | null
  /** The screen reads it when trends are on: the same rule-46 headline (priority 5 included when on). */
  trendFigure: Figure | null
  headline: { kind: HeadlineKind; text: string } | null
  months: [string, number][]
  points: JourneyPoint[]
  levelChange: { x: number; label: string } | null
  changes: Journey['changes']
  level: string | null
  markers: Markers
  toSee: number | null
  toSeeText: string | null
  trendsEnabled: boolean
  /** null when trends are off or there are no detailed marks. */
  dances: DanceGroups | null
  competitions: ProgressCompetitionRow[]
  total: number
  finals: number
}

export interface CoachExtras {
  /** Rule 42, only with trends on. */
  toWatch: string | null
  /** The latest isolated judge in this style (rule 52). */
  judgeApart: string | null
  isolatedJudges: (IsolatedJudge & { competitionId: string; categoryId: string; day: string })[]
}

function competitionRows(cats: CategoryResult[], style: Style): { rows: ProgressCompetitionRow[]; total: number } {
  const groups = byCompetition(cats.filter((c) => c.style === style))
  const rows = groups.map((g) => {
    const best = g.cats.reduce((a, b) => {
      const sa = stageRank(stageReached(a)), sb = stageRank(stageReached(b))
      return sb > sa || (sb === sa && (relativeRank(b) ?? -1) > (relativeRank(a) ?? -1)) ? b : a
    })
    const parts = [MONTHS_SHORT[monthIdx(g.first)]]
    const place = best.finalPlace ?? best.debriefPlace ?? null
    if (place != null && best.nCouples) parts.push(formatPlaceOf(place, best.nCouples, best.finalPlace != null ? best.finalPlaceTied : best.debriefPlaceTied))
    const st = stageLabel(stageReached(best))
    if (st) parts.push(st)
    return {
      id: g.competitionId,
      categoryId: best.categoryId,
      name: g.name,
      badge: { day: String(Number(g.first.slice(8, 10))), month: MONTHS_SHORT[monthIdx(g.first)] },
      meta: parts.join(' · '),
    }
  })
  return { rows: rows.slice(0, 3), total: groups.length }
}

export interface ProgressOptions {
  style: Style
  settings?: StatsSettings
  asOf: string
}

/** "My progress" for one style (student, studio, parent: the same screen, rule 58). */
export function buildProgress(cats: CategoryResult[], opts: ProgressOptions): ProgressPayload {
  const settings = opts.settings ?? DEFAULT_SETTINGS
  const { style, asOf } = opts
  const key = currentSeries(cats, style)
  const series = key == null ? [] : cats.filter((c) => c.style === style && c.partnerKey === key)
  const days = key == null ? [] : groupByDay(cats, style, key)
  const trends = settings.trendsEnabled ? computeTrends(days, settings, asOf) : null
  const h = headline(cats, { style, settings, asOf, trends })
  const j = journey(cats, style)
  const level = currentLevel(series)
  const markers = level != null ? markersFor(series, level, asOf) : { competitions: null, finals: null, wins: null, best: null, of: null }
  const ts = toSee(cats, style)
  const comp = competitionRows(cats, style)
  return {
    style,
    figure: h?.figure ?? null,
    trendFigure: h?.figure ?? null,
    headline: h ? { kind: h.kind, text: h.text } : null,
    months: j.months,
    points: j.points,
    levelChange: j.levelChange,
    changes: j.changes,
    level,
    markers,
    toSee: ts.toSee,
    toSeeText: ts.text,
    trendsEnabled: settings.trendsEnabled,
    dances: settings.trendsEnabled ? danceGroups(cats, style, key, settings, asOf, trends?.rising ?? []) : null,
    competitions: comp.rows,
    total: comp.total,
    finals: markers.finals ?? 0,
  }
}

/** What only the coach sees (rule 58): to watch (trends on), the isolated judge. */
export function buildCoachExtras(cats: CategoryResult[], opts: ProgressOptions): CoachExtras {
  const settings = opts.settings ?? DEFAULT_SETTINGS
  const key = currentSeries(cats, opts.style)
  let toWatch: string | null = null
  if (settings.trendsEnabled && key != null) toWatch = computeTrends(groupByDay(cats, opts.style, key), settings, opts.asOf).toWatch
  const judges = cats
    .filter((c) => c.style === opts.style && !c.withdrew)
    .sort((a, b) => b.day.localeCompare(a.day))
    .flatMap((c) => isolatedJudges(c).map((j) => ({ ...j, competitionId: c.competitionId, categoryId: c.categoryId, day: c.day })))
  return { toWatch, judgeApart: judges[0]?.text ?? null, isolatedJudges: judges }
}

// ─── database rows → CategoryResult (pure mapping) ───────────────────────────

export interface DbCategory { id: string; competition_id: string; discipline: string; level: string | null; couple_id: string | null; day: string }
export interface DbDebrief { category_id: string; user_id: string; round: string; place: number | null; place_tied: boolean | null; withdrew: boolean | null; n_couples?: number | null }
export interface DbResult { id: string; category_id: string; n_couples: number | null; direct_final: boolean | null; final_place: number | string | null; final_place_tied: boolean | null }
export interface DbRound { result_id: string; round_index: number; round: string; couples_in_round: number | null; recalled: boolean | null }
export interface DbDance { result_id: string; dance: string; place: number | string | null }
export interface DbMark { result_id: string; round_index: number; round: string; dance: string; judge_letter: string; judge_name: string | null; crossed: boolean | null; place: number | string | null }
export interface DbRows {
  categories: DbCategory[]
  competitionNames: Record<string, string>
  debriefs: DbDebrief[]
  results: DbResult[]
  rounds: DbRound[]
  dances: DbDance[]
  marks: DbMark[]
}

const num = (v: number | string | null | undefined): number | null => (v == null || v === '' ? null : Number(v))

/**
 * One dancer's categories with a debrief or an imported result, up to asOf
 * (upcoming categories and "did not dance" without marks are left out). The
 * withdrawal is the dancer's own debrief, else any debrief of the category.
 */
export function categoriesFromRows(rows: DbRows, dancerId: string, asOf?: string): CategoryResult[] {
  const out: CategoryResult[] = []
  for (const k of rows.categories) {
    if (asOf && k.day > asOf) continue
    const deb = rows.debriefs.find((d) => d.category_id === k.id && d.user_id === dancerId) ?? rows.debriefs.find((d) => d.category_id === k.id)
    const res = rows.results.find((r) => r.category_id === k.id) ?? null
    if (!deb && !res) continue
    if (deb?.round === 'did_not_dance' && !res) continue
    // A sheet of the final alone counts the finalists only: the dancer's own
    // count of the category (her debrief) wins when larger, and then the final
    // was not a direct final.
    const sheetN = res?.n_couples ?? null
    const debN = deb?.n_couples ?? null
    const moreThanSheet = debN != null && sheetN != null && debN > sheetN
    out.push({
      categoryId: k.id,
      competitionId: k.competition_id,
      competitionName: rows.competitionNames[k.competition_id] ?? 'Competition',
      day: k.day,
      style: k.discipline === 'standard' ? 'standard' : 'latin',
      level: k.level ?? '',
      partnerKey: k.couple_id ?? 'solo',
      round: deb && deb.round !== 'did_not_dance' ? (deb.round as RoundCode) : null,
      debriefPlace: deb?.place ?? null,
      debriefPlaceTied: !!deb?.place_tied,
      withdrew: !!deb?.withdrew,
      resultId: res?.id ?? null,
      nCouples: moreThanSheet ? debN : sheetN ?? (res ? debN : null),
      directFinal: !!res?.direct_final && !moreThanSheet,
      finalPlace: num(res?.final_place),
      finalPlaceTied: !!res?.final_place_tied,
      rounds: res ? rows.rounds.filter((r) => r.result_id === res.id).map((r) => ({ roundIndex: r.round_index, round: r.round, couplesInRound: r.couples_in_round, recalled: r.recalled })) : [],
      dances: res ? rows.dances.filter((d) => d.result_id === res.id).map((d) => ({ dance: d.dance, place: num(d.place) })) : [],
      marks: res
        ? rows.marks.filter((m) => m.result_id === res.id).map((m) => ({
          roundIndex: m.round_index, round: m.round, dance: m.dance, judgeLetter: m.judge_letter, judgeName: m.judge_name, crossed: m.crossed, place: num(m.place),
        }))
        : [],
    })
  }
  return out
}

/** competition_settings row → StatsSettings (defaults for anything missing). */
export function settingsFromRow(row: { trends_enabled?: boolean | null; sigma_r?: number | string | null; sigma_dance?: number | string | null; sigma_group?: number | string | null } | null | undefined): StatsSettings {
  return {
    trendsEnabled: !!row?.trends_enabled,
    sigmaR: num(row?.sigma_r) ?? DEFAULT_SETTINGS.sigmaR,
    sigmaDance: num(row?.sigma_dance) ?? DEFAULT_SETTINGS.sigmaDance,
    sigmaGroup: num(row?.sigma_group) ?? DEFAULT_SETTINGS.sigmaGroup,
  }
}
