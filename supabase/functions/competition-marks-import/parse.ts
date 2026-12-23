// Pure helpers for competition-marks-import: places and ties, rounds, matching
// the dancer to a line of the results, and the rows written on confirmation.
// No I/O here, so it is tested on its own (parse_test.ts).
//
// Rule 30: competition → category (style, level, N couples) → round → dance →
// judge → cross (rounds before the final) or place (the final).
// Rule 31: a category is a DIRECT FINAL when it had no round before the final.
// Ties: a place is stored as a number (2.5 for "=2nd" shared by two couples) with
// a tied flag. A tie is never rounded.

import { canonicalDance } from '../_shared/dance.ts'

// ─── What the model reads from the document ─────────────────────────────────

export type DocJudge = { letter: string; name: string | null }
export type DocRound = {
  index: number
  name: string
  is_final: boolean
  dances: string[]
  couples_in_round: number | null
}
export type DocCouple = {
  number: string
  names: string
  /** The model's index of the last round this couple danced. */
  round_reached_index: number | null
  /** The place as published ("3", "2-3", "=2", "13-18"), null when none is shown. */
  place_text: string | null
}
export type DocCategory = {
  ref: string
  title: string
  discipline: 'latin' | 'standard' | 'other' | 'unknown'
  level: string
  age_group: string
  date: string | null
  judges: DocJudge[]
  rounds: DocRound[]
  couples: DocCouple[]
}

/** One couple's marks in one category (second read of the document). */
export type DocMarks = {
  ref: string
  number: string
  rounds: Array<{
    index: number
    dances: Array<{
      dance: string
      marks: Array<{ judge: string; crossed: boolean | null; place: number | null }>
    }>
  }>
  /** The final summary: this couple's place in each dance, as published. */
  final_dances: Array<{ dance: string; place_text: string | null }>
}

/** A category of the competition in InBetween. */
export type OurCategory = {
  id: string
  discipline: 'latin' | 'standard'
  level: string
  age_group: string
  day: string
  /** The number of couples the dancer gave in her debrief, if any: a strong hint. */
  n_couples?: number | null
}

// ─── Places and ties ────────────────────────────────────────────────────────

export type PlaceSpan = { low: number; high: number; eq: boolean }

/**
 * "3", "3rd", "=2", "=2nd", "2-3", "2–3", "13 - 18", "2.5" → a span.
 * "2.5" is read as the span 2-3 (the skating system's shared place).
 */
export function parsePlaceText(raw: string | number | null | undefined): PlaceSpan | null {
  if (raw === null || raw === undefined) return null
  const s = String(raw).trim().toLowerCase().replace(/(st|nd|rd|th)\b/g, '').replace(/\s+/g, '')
  if (!s) return null
  let m = s.match(/^(=)?(\d+)$/)
  if (m) {
    const n = Number(m[2])
    return n >= 1 ? { low: n, high: n, eq: !!m[1] } : null
  }
  m = s.match(/^=?(\d+)[-–—/](\d+)$/)
  if (m) {
    const a = Number(m[1])
    const b = Number(m[2])
    if (a < 1 || b < a) return null
    return { low: a, high: b, eq: a !== b }
  }
  m = s.match(/^(\d+)[.,](\d+)$/)
  if (m) {
    const v = Number(`${m[1]}.${m[2]}`)
    if (!(v >= 1)) return null
    if (Number.isInteger(v)) return { low: v, high: v, eq: false }
    // k couples sharing places low..high average to v: the smallest symmetric span.
    const low = Math.floor(v)
    const high = Math.round(2 * v - low)
    return { low, high, eq: true }
  }
  return null
}

export type Place = { place: number; tied: boolean }

/** A span on its own: the middle of the span, tied when it covers more than one place. */
export function placeOfSpan(span: PlaceSpan): Place {
  if (span.high > span.low) return { place: (span.low + span.high) / 2, tied: true }
  return { place: span.low, tied: span.eq }
}

/**
 * Places of every couple of a category. Two couples published with the same
 * single place ("2" and "2", or "=2" and "=2") share places 2-3 → 2.5 each.
 * A span ("2-3") is already explicit. Unreadable places are left out.
 */
export function resolvePlaces(rows: Array<{ number: string; place_text: string | null }>): Map<string, Place> {
  const spans = new Map<string, PlaceSpan>()
  for (const r of rows) {
    const s = parsePlaceText(r.place_text)
    if (s) spans.set(r.number, s)
  }
  const singles = new Map<number, number>() // low → couples published with that single place
  for (const s of spans.values()) if (s.low === s.high) singles.set(s.low, (singles.get(s.low) ?? 0) + 1)
  const out = new Map<string, Place>()
  for (const [num, s] of spans) {
    if (s.low === s.high) {
      const k = singles.get(s.low) ?? 1
      if (k > 1) out.set(num, { place: s.low + (k - 1) / 2, tied: true })
      else out.set(num, { place: s.low, tied: s.eq })
    } else {
      out.set(num, placeOfSpan(s))
    }
  }
  return out
}

/** "=2nd", "3rd", "13th-18th" for display (rule 47: never "2.5th"). */
export function placeLabel(p: Place | null, text?: string | null): string | null {
  if (!p) return null
  const ord = (n: number) => {
    const t = n % 100
    if (t >= 11 && t <= 13) return `${n}th`
    return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`
  }
  if (!p.tied) return ord(p.place)
  const span = parsePlaceText(text ?? null)
  if (span && span.high - span.low >= 2) return `${ord(span.low)}-${ord(span.high)}`
  return `=${ord(Math.floor(p.place))}`
}

// ─── Rounds ─────────────────────────────────────────────────────────────────

/**
 * Rounds in dancing order, renumbered 1..n, the final last. Returns the rounds
 * and a map from the model's index to ours.
 */
export function normaliseRounds(rounds: DocRound[]): { rounds: DocRound[]; indexMap: Map<number, number> } {
  const sorted = [...rounds].sort((a, b) => {
    if (a.is_final !== b.is_final) return a.is_final ? 1 : -1
    return a.index - b.index
  })
  const indexMap = new Map<number, number>()
  const out = sorted.map((r, i) => {
    indexMap.set(r.index, i + 1)
    return { ...r, index: i + 1 }
  })
  return { rounds: out, indexMap }
}

/** Rule 31: a final with no round before it. */
export function isDirectFinal(rounds: DocRound[]): boolean {
  return rounds.length > 0 && rounds.every((r) => r.is_final)
}

// ─── Names ──────────────────────────────────────────────────────────────────

const NAME_STOP = new Set(['and', 'und', 'et', 'y', 'e', 'mr', 'mrs', 'ms', 'miss'])

export function nameTokens(s: string | null | undefined): string[] {
  if (!s) return []
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z]+/g, ' ')
    .split(' ')
    .filter((t) => t.length >= 2 && !NAME_STOP.has(t))
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]
    dp[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j]
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = tmp
    }
  }
  return dp[b.length]
}

/** How much of one person's name is in the couple's names: 0..1. */
export function personScore(person: string, couple: string): number {
  const p = nameTokens(person)
  const c = nameTokens(couple)
  if (p.length === 0 || c.length === 0) return 0
  let sum = 0
  for (const t of p) {
    if (c.includes(t)) sum += 1
    else if (t.length >= 5 && c.some((x) => x.length >= 5 && editDistance(t, x) <= 1)) sum += 0.6
  }
  return Math.min(1, sum / p.length)
}

/** The couple's names against the dancer (and partner, when known): 0..1. */
export function coupleNameScore(couple: string, dancer: string, partner?: string | null): number {
  const d = personScore(dancer, couple)
  if (!partner) return d
  const p = personScore(partner, couple)
  return 0.6 * d + 0.4 * p
}

export function normNumber(s: string | number | null | undefined): string {
  return String(s ?? '').trim().replace(/^#|^no\.?\s*/i, '').replace(/^0+(?=\d)/, '')
}

// ─── Categories ─────────────────────────────────────────────────────────────

function tokenOverlap(a: string, b: string): number {
  const ta = new Set(nameTokensLoose(a))
  let n = 0
  for (const t of nameTokensLoose(b)) if (ta.has(t)) n++
  return n
}
function nameTokensLoose(s: string): string[] {
  return s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter((t) => t.length >= 2)
}

/** Our category a category of the document most likely is, or null. */
export function matchCategory(doc: DocCategory, ours: OurCategory[]): { id: string; score: number } | null {
  let best: { id: string; score: number } | null = null
  for (const o of ours) {
    if ((doc.discipline === 'latin' || doc.discipline === 'standard') && doc.discipline !== o.discipline) continue
    if (doc.discipline === 'other') continue
    let s = 0
    if (doc.discipline === o.discipline) s += 2
    if (doc.date && o.day) s += doc.date === o.day ? 3 : -2
    const text = `${doc.title} ${doc.level} ${doc.age_group}`
    s += Math.min(2, tokenOverlap(text, o.level))
    s += Math.min(2, tokenOverlap(text, o.age_group))
    // Her debrief said how many couples danced: a sheet with another count is
    // another category (Westminster Cup 2026: Intermediate 1 couple, Prechamp 2).
    const n = nCouples(doc)
    if (o.n_couples && n) s += o.n_couples === n ? 1.5 : -1.5
    if (!best || s > best.score) best = { id: o.id, score: s }
  }
  return best && best.score >= 1 ? best : null
}

// ─── Candidates ─────────────────────────────────────────────────────────────

export type Candidate = {
  key: string
  category_ref: string
  category_id: string | null
  couple_number: string
  names: string
  category: string
  place: number | null
  place_tied: boolean
  place_label: string | null
  n_couples: number | null
  round_reached: string | null
  reached_final: boolean
  matched_by: 'number' | 'names' | 'both'
  score: number
  /** The line we would save without asking: clearly ahead of the others. */
  best: boolean
}

export type Who = { number?: string | null; dancer: string; partner?: string | null }

export const candidateKey = (ref: string, number: string) => `${ref}#${normNumber(number)}`

export function nCouples(cat: DocCategory): number | null {
  const firstRound = normaliseRounds(cat.rounds).rounds[0]
  const fromRounds = firstRound?.couples_in_round ?? null
  const listed = cat.couples.length
  return Math.max(fromRounds ?? 0, listed) || null
}

/** The round a couple reached, in our numbering. */
export function roundReached(cat: DocCategory, c: DocCouple): DocRound | null {
  const { rounds, indexMap } = normaliseRounds(cat.rounds)
  if (c.round_reached_index === null) return null
  const i = indexMap.get(c.round_reached_index)
  return i ? rounds[i - 1] : null
}

/**
 * Lines of the document that could be the dancer, best first. By number when
 * the dancer gave one (or when one line matches the names clearly, its number
 * is then looked for in the other categories), else by names. Only lines of a
 * category that matches one of ours. At most `perCategory` per category.
 */
export function findCandidates(docs: DocCategory[], ours: OurCategory[], who: Who, perCategory = 3): Candidate[] {
  const given = who.number ? normNumber(who.number) : null
  const mapped = docs.map((d) => ({ doc: d, cat: matchCategory(d, ours) })).filter((x) => x.cat)

  // No number given: one clear name match lends its number to the other categories.
  let inferred: string | null = null
  if (!given) {
    // Only a near-exact line, alone of its kind in its category, lends its number.
    let top = 0
    let close = 0
    for (const { doc } of mapped) {
      let inCat = 0
      for (const c of doc.couples) {
        const s = coupleNameScore(c.names, who.dancer, who.partner)
        if (s >= 0.85) inCat++
        if (s > top) { top = s; inferred = normNumber(c.number) }
      }
      close = Math.max(close, inCat)
    }
    if (top < 0.98 || close > 1) inferred = null
  }

  const out: Candidate[] = []
  for (const { doc, cat } of mapped) {
    const places = resolvePlaces(doc.couples)
    const n = nCouples(doc)
    const scored: Candidate[] = []
    for (const c of doc.couples) {
      const num = normNumber(c.number)
      const ns = coupleNameScore(c.names, who.dancer, who.partner)
      const byGiven = !!given && num === given
      const byInferred = !!inferred && num === inferred
      if (!byGiven && !byInferred && ns < 0.5) continue
      const base = byGiven ? 2 : byInferred ? 1 : 0
      const score = Math.round((base + ns) * 1000) / 1000
      const reached = roundReached(doc, c)
      const p = places.get(c.number) ?? null
      scored.push({
        key: candidateKey(doc.ref, c.number),
        category_ref: doc.ref,
        category_id: cat!.id,
        couple_number: num,
        names: c.names,
        category: doc.title,
        place: p?.place ?? null,
        place_tied: p?.tied ?? false,
        place_label: placeLabel(p, c.place_text),
        n_couples: n,
        round_reached: reached?.name ?? null,
        reached_final: !!reached?.is_final,
        matched_by: byGiven || byInferred ? (ns >= 0.5 ? 'both' : 'number') : 'names',
        score,
        best: false,
      })
    }
    scored.sort((a, b) => b.score - a.score)
    const kept = scored.slice(0, perCategory)
    if (kept.length && (kept.length === 1 || kept[0].score - kept[1].score >= 0.3) && kept[0].score >= 0.8) kept[0].best = true
    out.push(...kept)
  }
  // Best first: lines we are sure of, then by score, then by the category's date order.
  return out.sort((a, b) => Number(b.best) - Number(a.best) || b.score - a.score)
}

// ─── Rows written on confirmation ───────────────────────────────────────────

export type ResultRows = {
  result: {
    category_id: string
    couple_number: string
    n_couples: number | null
    direct_final: boolean
    final_place: number | null
    final_place_tied: boolean
  }
  rounds: Array<{ round_index: number; round: string; couples_in_round: number | null; recalled: boolean | null }>
  dances: Array<{ dance: string; place: number | null }>
  marks: Array<{
    round: string
    round_index: number
    dance: string
    judge_letter: string
    judge_name: string | null
    crossed: boolean | null
    place: number | null
  }>
}

const danceName = (d: string) => canonicalDance(d) ?? d.trim()

/**
 * The rows for one confirmed line. Rounds up to the one the couple reached
 * (recalled = went through to the next one). Dance places and final_place only
 * for a finalist. Marks keep the judge's name when the document lists it.
 */
export function buildResultRows(doc: DocCategory, couple: DocCouple, marks: DocMarks | null, categoryId: string): ResultRows {
  const { rounds, indexMap } = normaliseRounds(doc.rounds)
  const reached = roundReached(doc, couple)
  const reachedIndex = reached?.index ?? (marks ? Math.max(0, ...marks.rounds.map((r) => indexMap.get(r.index) ?? 0)) : 0)
  const reachedFinal = !!rounds[reachedIndex - 1]?.is_final
  const places = resolvePlaces(doc.couples)
  const p = reachedFinal ? places.get(couple.number) ?? null : null

  const outRounds = rounds
    .filter((r) => r.index <= reachedIndex)
    .map((r) => ({
      round_index: r.index,
      round: r.name,
      couples_in_round: r.couples_in_round,
      recalled: r.is_final ? null : r.index < reachedIndex,
    }))

  const judgeName = new Map(doc.judges.map((j) => [j.letter.trim().toUpperCase(), j.name?.trim() || null]))
  const outMarks: ResultRows['marks'] = []
  const seen = new Set<string>()
  for (const r of marks?.rounds ?? []) {
    const idx = indexMap.get(r.index)
    if (!idx || idx > reachedIndex) continue
    const round = rounds[idx - 1]
    for (const d of r.dances) {
      const dance = danceName(d.dance)
      for (const mk of d.marks) {
        const letter = mk.judge.trim().toUpperCase()
        if (!letter) continue
        const k = `${idx}|${dance}|${letter}`
        if (seen.has(k)) continue
        seen.add(k)
        outMarks.push({
          round: round.name,
          round_index: idx,
          dance,
          judge_letter: letter,
          judge_name: judgeName.get(letter) ?? null,
          crossed: round.is_final ? null : mk.crossed ?? false,
          place: round.is_final ? (typeof mk.place === 'number' && mk.place >= 1 ? mk.place : null) : null,
        })
      }
    }
  }

  const outDances: ResultRows['dances'] = []
  if (reachedFinal) {
    const seenD = new Set<string>()
    for (const d of marks?.final_dances ?? []) {
      const dance = danceName(d.dance)
      if (seenD.has(dance)) continue
      seenD.add(dance)
      const span = parsePlaceText(d.place_text)
      outDances.push({ dance, place: span ? placeOfSpan(span).place : null })
    }
  }

  return {
    result: {
      category_id: categoryId,
      couple_number: normNumber(couple.number),
      n_couples: nCouples(doc),
      direct_final: isDirectFinal(rounds),
      final_place: p?.place ?? null,
      final_place_tied: p?.tied ?? false,
    },
    rounds: outRounds,
    dances: outDances,
    marks: outMarks,
  }
}

// ─── HTML → text ────────────────────────────────────────────────────────────

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ndash: '–', mdash: '—' }

/** A results page as plain text that keeps its tables readable (cells split by " | "). */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|head)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(td|th)>/gi, ' | ')
    .replace(/<(br|\/tr|\/p|\/div|\/li|\/h[1-6]|\/table|\/caption)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
        return Number.isFinite(code) ? String.fromCodePoint(code) : ' '
      }
      return ENTITIES[e.toLowerCase()] ?? m
    })
    .replace(/[ \t\f\v ]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Same-site links of a page (frames first), absolute, deduplicated. */
export function extractLinks(html: string, base: string): Array<{ href: string; text: string; frame: boolean }> {
  const out: Array<{ href: string; text: string; frame: boolean }> = []
  const seen = new Set<string>()
  let baseUrl: URL
  try { baseUrl = new URL(base) } catch { return out }
  const add = (raw: string, text: string, frame: boolean) => {
    try {
      const u = new URL(raw.replace(/&amp;/g, '&'), baseUrl)
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return
      if (u.host !== baseUrl.host) return
      u.hash = ''
      const href = u.toString()
      if (seen.has(href) || href === baseUrl.toString()) return
      seen.add(href)
      out.push({ href, text: htmlToText(text).slice(0, 120), frame })
    } catch { /* not a URL */ }
  }
  for (const m of html.matchAll(/<i?frame\b[^>]*\bsrc\s*=\s*["']?([^"'\s>]+)/gi)) add(m[1], '', true)
  for (const m of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']?([^"'\s>]+)[^>]*>([\s\S]*?)<\/a>/gi)) add(m[1], m[2], false)
  return out
}

const TAB_HINT = /mark|adjud|judg|wertung|particip|teilnehm|starter|final|round|runde|summary|result|ergebn|latin|standard|ballroom|category|event/i

/** Links worth following from a results page: frames always, tabs when the page itself is thin. */
export function linksToFollow(html: string, base: string, pageTextLength: number, cap = 10): string[] {
  const links = extractLinks(html, base)
  const frames = links.filter((l) => l.frame).map((l) => l.href)
  const path = (h: string) => { const u = new URL(h); return u.pathname + u.search }
  const tabs = links.filter((l) => !l.frame && (TAB_HINT.test(l.text) || TAB_HINT.test(path(l.href)))).map((l) => l.href)
  const want = pageTextLength < 6000 || frames.length > 0 ? [...frames, ...tabs] : frames
  return want.slice(0, cap)
}

/** http(s) only, no local or private address written in the URL. */
export function isFetchableUrl(raw: string): boolean {
  let u: URL
  try { u = new URL(raw) } catch { return false }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false
  if (u.username || u.password) return false
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return false
  if (!h.includes('.') && !h.includes(':')) return false
  const v4 = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/)
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])]
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224) return false
  }
  if (h.includes(':')) return false // IPv6 literals: refuse rather than classify
  return true
}

// ─── Two sheets agree ───────────────────────────────────────────────────────
// A sheet is shared with the other dancers of an event only once two dancers
// (two couples) each sent results that tell the same story. Two sheets agree
// when at least one category is in both (mostly the same couple numbers, at
// least 2 and up to 3 in common) and no category in both gives a couple two
// different places.

function normPlace(s: string | null | undefined): string | null {
  const t = String(s ?? '').toLowerCase().replace(/\s+/g, '').replace(/^=/, '').replace(/(st|nd|rd|th)$/, '')
  return t || null
}

export function sheetsAgree(a: DocCategory[], b: DocCategory[]): boolean {
  const places = (c: DocCategory) => new Map(c.couples.map((x) => [normNumber(x.number), normPlace(x.place_text)] as const).filter(([n]) => n))
  let matched = 0
  for (const ca of a) {
    const pa = places(ca)
    if (pa.size < 2) continue
    for (const cb of b) {
      const pb = places(cb)
      if (pb.size < 2) continue
      const common = [...pa.keys()].filter((k) => pb.has(k))
      const union = new Set([...pa.keys(), ...pb.keys()]).size
      if (common.length < 2 || common.length / union < 0.6) continue
      for (const k of common) {
        const x = pa.get(k)
        const y = pb.get(k)
        if (x && y && x !== y) return false
      }
      if (common.length >= Math.min(3, pa.size, pb.size)) matched++
    }
  }
  return matched > 0
}
