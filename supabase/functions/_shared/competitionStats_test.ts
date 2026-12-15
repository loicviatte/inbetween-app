// deno test supabase/functions/_shared/competitionStats_test.ts
// Acceptance edge cases of spec-competitions.md (rules 30-58, v4).
import { assert, assertEquals } from 'jsr:@std/assert@1'
import {
  buildCoachExtras, buildProgress, computeTrends, danceGroups, danceStrengths, DEFAULT_SETTINGS, detectWithdrawal,
  effectivePlace, formatPlace, formatPlaceOf, groupByDay, headline, isDirectFinal, isEligible, isolatedJudges,
  isRecordEligible, journey, lessonIdeaCandidates, markersFor, ordinal, reading, relativeRank, seriesTrend, toSee,
  fallbackIdeaText,
  type CategoryResult, type DayPoint, type MarkRow, type StatsSettings, type Trends,
} from './competitionStats.ts'

const AS_OF = '2026-12-12'
const S = DEFAULT_SETTINGS
const ON: StatsSettings = { ...DEFAULT_SETTINGS, trendsEnabled: true }
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G']

let seq = 0
function cat(p: Partial<CategoryResult> & { day: string }): CategoryResult {
  seq++
  return {
    categoryId: `k${seq}`,
    competitionId: `comp-${p.day}`,
    competitionName: 'UK Open',
    style: 'latin',
    level: 'Intermediate',
    partnerKey: 'couple-1',
    resultId: `r${seq}`,
    nCouples: 12,
    ...p,
  }
}

/** Final marks: dance → each judge's place. */
function finalMarks(places: Record<string, number[]>, roundIndex = 2, names: Record<string, string> = {}): MarkRow[] {
  return Object.entries(places).flatMap(([dance, ps]) =>
    ps.map((place, i) => ({ roundIndex, round: 'Final', dance, judgeLetter: LETTERS[i], judgeName: names[LETTERS[i]] ?? null, place })))
}
/** Recall marks: dance → crosses (1/0) per judge. */
function recallMarks(crosses: Record<string, number[]>, roundIndex = 1, round = '1st round'): MarkRow[] {
  return Object.entries(crosses).flatMap(([dance, xs]) =>
    xs.map((x, i) => ({ roundIndex, round, dance, judgeLetter: LETTERS[i], crossed: !!x })))
}

/** A final reached after a first round (not a direct final). */
function final(day: string, place: number, n: number, p: Partial<CategoryResult> = {}): CategoryResult {
  return cat({
    day, round: 'final', nCouples: n, finalPlace: place,
    rounds: [
      { roundIndex: 1, round: '1st round', couplesInRound: n, recalled: true },
      { roundIndex: 2, round: 'Final', couplesInRound: Math.min(6, n), recalled: null },
    ],
    ...p,
  })
}
function directFinal(day: string, place: number, n: number, p: Partial<CategoryResult> = {}): CategoryResult {
  return cat({ day, round: 'final', nCouples: n, finalPlace: place, directFinal: true, rounds: [{ roundIndex: 1, round: 'Final', couplesInRound: n }], ...p })
}
function out(day: string, round: CategoryResult['round'], n: number, p: Partial<CategoryResult> = {}): CategoryResult {
  return cat({ day, round, nCouples: n, rounds: [{ roundIndex: 1, round: '1st round', couplesInRound: n, recalled: false }], ...p })
}

// ─── rule 47: places ─────────────────────────────────────────────────────────

Deno.test('rule 47: ordinals', () => {
  assertEquals([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st'])
})

Deno.test('rule 47: a tie is "=2nd", never 1.5th or 8.5th; always with the size', () => {
  assertEquals(formatPlace(2.5), '=2nd')
  assertEquals(formatPlace(2, true), '=2nd')
  assertEquals(formatPlace(8.5), '=8th')
  assertEquals(formatPlaceOf(4, 5), '4th of 5')
  assertEquals(formatPlaceOf(1.5, 7, true), '=1st of 7')
})

// ─── scores, eligibility ─────────────────────────────────────────────────────

Deno.test('rule 37: R in a final, and the middle of the eliminated band', () => {
  assertEquals(relativeRank(final('2026-10-01', 4, 7)), 0.5)
  const semi = cat({
    day: '2026-10-01', round: 'semi_final', nCouples: 24,
    rounds: [
      { roundIndex: 1, round: '1st round', couplesInRound: 24, recalled: true },
      { roundIndex: 2, round: 'Semi-final', couplesInRound: 12, recalled: false },
      { roundIndex: 3, round: 'Final', couplesInRound: 7 },
    ],
  })
  assertEquals(effectivePlace(semi), 10) // places 8..12 → 10
  assertEquals(relativeRank(semi), (24 - 10) / 23)
})

Deno.test('rule 35: eligibility N>=5, records N>=6, withdrawal out', () => {
  assertEquals(isEligible(final('2026-10-01', 1, 4)), false)
  assertEquals(isEligible(final('2026-10-01', 1, 5)), true)
  assertEquals(isRecordEligible(final('2026-10-01', 1, 5)), false)
  assertEquals(isRecordEligible(final('2026-10-01', 1, 6)), true)
  assertEquals(isEligible(final('2026-10-01', 1, 9, { withdrew: true })), false)
  assertEquals(isEligible(cat({ day: '2026-10-01', resultId: null, nCouples: null, round: 'final' })), false)
})

Deno.test('rule 38: dance strength, final and before the final', () => {
  const f = final('2026-10-01', 3, 12, { dances: [{ dance: 'Cha Cha', place: 2 }, { dance: 'Samba', place: 4 }, { dance: 'Rumba', place: 3 }] })
  const s = danceStrengths(f) // finalists 6, mean 3
  assertEquals(s.get('Cha Cha'), 0.2)
  assertEquals(s.get('Samba'), -0.2)
  const r = out('2026-10-01', 'round_1', 30, { marks: recallMarks({ 'Cha Cha': [1, 1, 1, 1], Samba: [0, 0, 0, 0] }) })
  const rs = danceStrengths(r)
  assertEquals(rs.get('Cha Cha'), 0.5)
  assertEquals(rs.get('Samba'), -0.5)
})

// ─── acceptance edge cases ───────────────────────────────────────────────────

Deno.test('edge: direct final is detected and never counts as a first final', () => {
  const d = directFinal('2026-11-07', 2, 6)
  assert(isDirectFinal(d))
  assert(!isDirectFinal(final('2026-11-07', 2, 12)))
  const h = headline([d], { style: 'latin', settings: S, asOf: AS_OF })
  assertEquals(h?.kind, 'season_best') // 6b, not 3 (first final) nor 6a
  assertEquals(h?.text, 'Your best result of the season: 2nd of 6')
  assertEquals(markersFor([d], 'Intermediate', AS_OF).finals, null) // finals exclude direct finals
})

Deno.test('edge: ties are written "=2nd of 7"', () => {
  const c = final('2026-11-07', 2.5, 7, { finalPlaceTied: true })
  const earlier = final('2026-10-03', 5, 9)
  const h = headline([earlier, c], { style: 'latin', settings: S, asOf: AS_OF })
  assertEquals(h?.text, 'Final at the UK Open, =2nd of 7')
  assertEquals(h?.figure.value, '=2nd')
  assert(!h?.text.includes('.5'))
})

Deno.test('edge: a category of 1 couple is history only (hollow point, no R, neutral sentence)', () => {
  const c = final('2026-11-07', 1, 1)
  assertEquals(relativeRank(c), null)
  assertEquals(isEligible(c), false)
  const j = journey([c], 'latin')
  assertEquals(j.points[0].hollow, true)
  assertEquals(j.points[0].x, 188)
  const h = headline([c], { style: 'latin', settings: S, asOf: AS_OF })
  assertEquals(h?.kind, 'neutral') // a "win" in a category of 1 is never announced
  assertEquals(h?.text, '1 competition this season')
})

Deno.test('edge: several categories the same day are one point, R averaged within category first', () => {
  const a = final('2026-11-07', 2, 7, { competitionId: 'x' }) // R = 5/6
  const b = out('2026-11-07', 'round_1', 20, { competitionId: 'x', debriefPlace: 15, rounds: [] }) // R = 5/19
  const days = groupByDay([a, b], 'latin')
  assertEquals(days.length, 1)
  assertEquals(days[0].r, ((5 / 6) + (5 / 19)) / 2)
  assertEquals(journey([a, b], 'latin').points.length, 1)
  assertEquals(journey([a, b], 'latin').points[0].stage, 'Final')
  assertEquals(markersFor([a, b], 'Intermediate', AS_OF).competitions, 1)
})

Deno.test('edge: level up is announced', () => {
  const prev = final('2026-10-03', 3, 9)
  const up = out('2026-11-07', 'round_1', 15, { level: 'Pre-Champ', competitionName: 'Kent Open' })
  const h = headline([prev, up], { style: 'latin', settings: S, asOf: AS_OF })
  assertEquals(h?.kind, 'level_up')
  assertEquals(h?.text, 'You moved up to Pre-Champ')
})

Deno.test('edge: level down is never announced', () => {
  const prev = final('2026-10-03', 3, 9, { level: 'Pre-Champ' })
  const earlierInter = final('2026-09-12', 4, 8)
  const down = final('2026-11-07', 4, 8)
  const h = headline([earlierInter, prev, down], { style: 'latin', settings: S, asOf: AS_OF })
  assert(h?.kind !== 'level_up')
  assertEquals(h?.text, 'Final at the UK Open, 4th of 8')
})

Deno.test('edge: a partner change starts a new series (first final with the new partner)', () => {
  const old = final('2026-09-12', 2, 10, { partnerKey: 'couple-old' })
  const nw = final('2026-11-07', 4, 10, { partnerKey: 'couple-new' })
  const h = headline([old, nw], { style: 'latin', settings: S, asOf: AS_OF })
  assertEquals(h?.text, 'Your first final in Intermediate')
  const j = journey([old, nw], 'latin')
  assertEquals(j.changes[0].kind, 'partner')
  assertEquals(j.levelChange?.label, 'New partner')
})

Deno.test('edge: always last — neutral sentence, no zero counters, no withdrawal suggested', () => {
  const cats = ['2026-09-12', '2026-10-03', '2026-11-07'].map((d) => out(d, 'round_1', 20))
  const h = headline(cats, { style: 'latin', settings: S, asOf: AS_OF })
  assertEquals(h?.text, '3 competitions this season')
  const m = markersFor(cats, 'Intermediate', AS_OF)
  assertEquals(m, { competitions: 3, finals: null, wins: null, best: null, of: null })
  const lastEverywhere = final('2026-11-07', 6, 6, { marks: finalMarks({ 'Cha Cha': [6, 6, 6], Samba: [6, 6, 6], Rumba: [6, 6, 6] }) })
  assertEquals(detectWithdrawal(lastEverywhere).suggest, false)
})

Deno.test('edge: wins everything — wins in a row, win markers', () => {
  const cats = ['2026-09-12', '2026-10-03', '2026-11-07'].map((d) => final(d, 1, 8))
  const h = headline(cats, { style: 'latin', settings: S, asOf: AS_OF })
  assertEquals(h?.text, '3 wins in a row in Intermediate')
  assertEquals(h?.figure, { value: '3', unit: 'wins in a row', caption: 'In Intermediate' })
  const m = markersFor(cats, 'Intermediate', AS_OF)
  assertEquals(m.wins, 3)
  assertEquals(m.best, '1st')
  assertEquals(m.of, 8)
})

// ─── rule 46, each branch ────────────────────────────────────────────────────

Deno.test('rule 46.2: one win (a tie for 1st counts)', () => {
  const prev = final('2026-10-03', 3, 8)
  const win = final('2026-11-07', 1.5, 8, { finalPlaceTied: true })
  const h = headline([prev, win], { style: 'latin', settings: S, asOf: AS_OF })
  assertEquals(h?.text, 'Win in Intermediate at the UK Open')
  assertEquals(h?.figure.value, '=1st')
  assertEquals(h?.figure.unit, 'of 8')
})

Deno.test('rule 46.3: first final, but not after an earlier direct final at that level', () => {
  const first = final('2026-11-07', 3, 8)
  assertEquals(headline([out('2026-10-03', 'round_1', 20), first], { style: 'latin', settings: S, asOf: AS_OF })?.text, 'Your first final in Intermediate')
  const h = headline([directFinal('2026-10-03', 4, 5), first], { style: 'latin', settings: S, asOf: AS_OF })
  assertEquals(h?.text, 'Final at the UK Open, 3rd of 8')
})

Deno.test('rule 46.4: finals in a row, direct finals neither count nor break', () => {
  const cats = [
    final('2026-08-01', 4, 8), final('2026-09-12', 3, 8),
    directFinal('2026-10-03', 4, 5), final('2026-11-07', 5, 9),
  ]
  const h = headline(cats, { style: 'latin', settings: S, asOf: AS_OF })
  assertEquals(h?.text, '3 finals in a row in Intermediate')
})

Deno.test('rule 46.5: a rising trend, only when trends are on', () => {
  const cats = [final('2026-10-03', 3, 8), out('2026-11-07', 'round_1', 20)]
  const trends: Trends = {
    r: { dir: null, since: null, months: 0, z: null, slope: 0.1 },
    dances: { Jive: { dir: 'up', since: '2026-07-10', months: 4, z: 3, slope: 0.1 } },
    rising: ['Jive'],
    toWatch: null,
  }
  const on = headline(cats, { style: 'latin', settings: ON, asOf: AS_OF, trends })
  assertEquals(on?.text, 'Your jive has been improving for 4 months')
  assertEquals(on?.figure, { value: '4', unit: 'months', caption: 'Your jive has been improving' })
  const off = headline(cats, { style: 'latin', settings: S, asOf: AS_OF, trends })
  assert(off?.kind !== 'trend')
})

Deno.test('rule 46.6c: 2 judges placed you 3rd in samba — never one judge', () => {
  const better = final('2026-10-03', 1, 8, { level: 'Intermediate', competitionName: 'Kent Open' })
  // last competition: a direct final, not the season best; samba place 5, judges A and B 3rd
  const marks = finalMarks({ 'Cha Cha': [5, 5, 5, 5, 5], Samba: [3, 3, 5, 6, 6] }, 1)
  const last = directFinal('2026-11-07', 5, 7, { dances: [{ dance: 'Cha Cha', place: 5 }, { dance: 'Samba', place: 5 }], marks })
  const h = headline([better, last], { style: 'latin', settings: S, asOf: AS_OF })
  assertEquals(h?.text, '2 judges placed you 3rd in samba')
  const oneJudge = directFinal('2026-11-07', 5, 7, { dances: [{ dance: 'Samba', place: 5 }, { dance: 'Cha Cha', place: 5 }], marks: finalMarks({ 'Cha Cha': [5, 5, 5], Samba: [3, 5, 6] }, 1) })
  assert(headline([better, oneJudge], { style: 'latin', settings: S, asOf: AS_OF })?.kind !== 'judges')
})

Deno.test('rule 46.6c: no judge fact when a judge placed the couple last in that dance', () => {
  const better = final('2026-10-03', 1, 8)
  const last = directFinal('2026-11-07', 5, 7, { dances: [{ dance: 'Samba', place: 5 }], marks: finalMarks({ Samba: [3, 3, 7, 5, 5] }, 1) })
  assert(headline([better, last], { style: 'latin', settings: S, asOf: AS_OF })?.kind !== 'judges')
})

Deno.test('rule 46.6d: rounds passed, only above the median of the 4 previous competitions', () => {
  const prev = ['2026-06-06', '2026-07-04', '2026-08-01', '2026-09-12'].map((d) => out(d, 'round_2', 30, {
    rounds: [{ roundIndex: 1, round: '1st round', couplesInRound: 30, recalled: true }, { roundIndex: 2, round: '2nd round', couplesInRound: 24, recalled: false }],
  }))
  const big = cat({
    day: '2026-11-07', round: 'semi_final', nCouples: 40, competitionName: 'Blackpool Dance Festival', competitionId: 'bdf',
    rounds: [
      { roundIndex: 1, round: '1st round', couplesInRound: 40, recalled: true },
      { roundIndex: 2, round: '2nd round', couplesInRound: 30, recalled: true },
      { roundIndex: 3, round: 'Quarter-final', couplesInRound: 24, recalled: true },
      { roundIndex: 4, round: 'Semi-final', couplesInRound: 12, recalled: false },
    ],
  })
  assertEquals(headline([...prev, big], { style: 'latin', settings: S, asOf: AS_OF })?.text, '3 rounds passed at the Blackpool Dance Festival')
  // only 3 previous competitions: no rounds fact
  assertEquals(headline([...prev.slice(1), big], { style: 'latin', settings: S, asOf: AS_OF })?.kind, 'neutral')
})

Deno.test('rule 46.7: neutral sentence counts like the markers, finals only when >= 1', () => {
  const cats = [
    final('2026-09-12', 3, 8), final('2026-10-03', 4, 8),
    out('2026-10-17', 'round_1', 20), out('2026-11-07', 'round_1', 20), out('2026-11-28', 'round_1', 20),
  ]
  const h = headline(cats, { style: 'latin', settings: S, asOf: AS_OF })
  assertEquals(h?.text, '5 competitions this season · 2 finals')
  assertEquals(h?.figure, { value: '5', unit: 'competitions', caption: 'This season · 2 finals' })
  assertEquals(markersFor(cats, 'Intermediate', AS_OF).competitions, 5)
})

Deno.test('rule 49: zero counters are omitted, best place only from finals with N>=6', () => {
  const m = markersFor([final('2026-11-07', 2, 5)], 'Intermediate', AS_OF)
  assertEquals(m, { competitions: 1, finals: 1, wins: null, best: null, of: null })
  for (const v of Object.values(m)) assert(v !== 0)
})

// ─── rule 36: withdrawal ─────────────────────────────────────────────────────

Deno.test('rule 36: withdrawal suggested; confirmed withdrawal excluded but kept in the history', () => {
  const c = final('2026-11-07', 6, 6, {
    marks: finalMarks({ 'Cha Cha': [2, 2, 3], Samba: [2, 3, 2], Rumba: [6, 6, 6], 'Paso Doble': [6, 6, 6], Jive: [6, 6, 6] }),
  })
  assertEquals(detectWithdrawal(c), { suggest: true, fromDance: 'Rumba' })
  const small = final('2026-11-07', 2, 2, { rounds: [{ roundIndex: 2, round: 'Final', couplesInRound: 2 }], marks: finalMarks({ 'Cha Cha': [1, 1], Samba: [2, 2] }) })
  assertEquals(detectWithdrawal(small).suggest, false) // N < 3
  const w = { ...c, withdrew: true }
  assertEquals(isEligible(w), false)
  assertEquals(markersFor([w], 'Intermediate', AS_OF).competitions, null)
  assertEquals(journey([w], 'latin').points.length, 1)
})

// ─── rule 51: the reading of one competition ─────────────────────────────────

Deno.test('rule 51: ties named together, "To strengthen", place with size', () => {
  const c = final('2026-11-07', 4, 5, {
    rounds: [{ roundIndex: 2, round: 'Final', couplesInRound: 5 }],
    dances: [{ dance: 'Cha Cha', place: 2 }, { dance: 'Samba', place: 2 }, { dance: 'Rumba', place: 4 }, { dance: 'Paso Doble', place: 3 }, { dance: 'Jive', place: 3 }],
  })
  const r = reading(c)!
  assertEquals(r.kind, 'final')
  assertEquals(r.lines.place, '4th of 5')
  assertEquals(r.bestDance, 'Cha Cha and Samba')
  assertEquals(r.toStrengthen, 'Rumba')
  assertEquals(r.lines.sameLevel, null)
})

Deno.test('rule 51: "Dances at the same level that day" when nothing stands out', () => {
  const c = final('2026-11-07', 3, 8, { dances: [{ dance: 'Cha Cha', place: 3 }, { dance: 'Samba', place: 4 }, { dance: 'Rumba', place: 3 }, { dance: 'Jive', place: 4 }] })
  const r = reading(c)!
  assertEquals(r.bestDance, null)
  assertEquals(r.toStrengthen, null)
  assertEquals(r.lines.sameLevel, 'Dances at the same level that day')
})

Deno.test('rule 51: a dance is never both best and to strengthen; judges table shape', () => {
  const c = final('2026-11-07', 2, 6, {
    marks: finalMarks({ 'Cha Cha': [1, 1, 2], Samba: [3, 3, 4] }),
    dances: [{ dance: 'Cha Cha', place: 1 }, { dance: 'Samba', place: 3 }],
  })
  const r = reading(c)!
  assertEquals(r.bestDance, 'Cha Cha')
  assertEquals(r.toStrengthen, 'Samba')
  assert(r.kind === 'final')
  if (r.kind === 'final') {
    assertEquals(r.judges, ['A', 'B', 'C'])
    assertEquals(r.dances[0], { dance: 'Cha Cha', marks: [1, 1, 2], place: 1, placeText: '1st' })
  }
})

Deno.test('rule 51: before the final, judges who recalled the couple', () => {
  const c = out('2026-11-07', 'round_1', 58, {
    debriefPlace: 41,
    marks: recallMarks({ 'Cha Cha': [0, 1, 0, 0], Samba: [0, 0, 0, 0], Rumba: [1, 1, 1, 0], Jive: [0, 1, 0, 0] }),
  })
  const r = reading(c)!
  assertEquals(r.kind, 'recall')
  if (r.kind === 'recall') {
    assertEquals(r.dances.find((d) => d.dance === 'Rumba')?.recalled, [1, 1, 1, 0])
    assertEquals(r.bestDance, 'Rumba')
    assertEquals(r.lines.place, '41st of 58')
  }
})

// ─── rule 52: isolated judge ─────────────────────────────────────────────────

Deno.test('rule 52: one isolated judge, by name', () => {
  const c = final('2026-11-07', 2, 12, {
    competitionName: 'Surrey Open', style: 'standard',
    marks: finalMarks({ Tango: [1, 2, 1, 2, 6, 1, 2] }, 2, { E: 'Ruth Whitcombe' }),
  })
  const js = isolatedJudges(c)
  assertEquals(js.length, 1)
  assertEquals(js[0].text, 'Surrey Open, Tango: Ruth Whitcombe placed them 6th, the others 1st or 2nd')
})

Deno.test('rule 52: no isolated judge with two outliers or a 3-place gap', () => {
  assertEquals(isolatedJudges(final('2026-11-07', 2, 12, { marks: finalMarks({ Tango: [1, 2, 1, 6, 6, 1, 2] }) })).length, 0)
  assertEquals(isolatedJudges(final('2026-11-07', 2, 12, { marks: finalMarks({ Tango: [1, 2, 1, 2, 5, 1, 2] }) })).length, 0)
  assertEquals(isolatedJudges(final('2026-11-07', 2, 12, { marks: finalMarks({ Tango: [2, 2, 2, 2, 5, 2, 2] }) })).length, 0)
  assertEquals(isolatedJudges(final('2026-11-07', 2, 12, { marks: finalMarks({ Tango: [1, 4, 1, 2, 6, 1, 2] }) })).length, 0)
})

// ─── trends (rules 39-42) ────────────────────────────────────────────────────

const monthly = ['2026-06-06', '2026-07-06', '2026-08-06', '2026-09-06', '2026-10-06', '2026-11-06']
function dayPoints(rs: number[], jive: number[], level: (i: number) => string = () => 'Intermediate'): DayPoint[] {
  return rs.map((r, i) => ({ day: monthly[i], partnerKey: 'couple-1', level: level(i), categories: [], r, strengths: new Map([['Jive', jive[i]], ['Samba', -jive[i]]]) }))
}

Deno.test('rule 40: an arrow needs z >= 2.5 at two new points and 4 eligible days', () => {
  const pts = monthly.map((day, i) => ({ day, y: (20 - (19 - 3 * i)) / 19 }))
  const t = seriesTrend(pts, 0.1)
  assertEquals(t.dir, 'up')
  assertEquals(seriesTrend(pts.slice(0, 3), 0.1).dir, null) // 3 days only
  assertEquals(seriesTrend(pts, 0.23).dir, null) // z under 2.5 with the starting sigma
})

Deno.test('rule 40: guard-rail — a dance ↑ needs the R slope not negative', () => {
  const up = [0, 0.15, 0.3, 0.45, 0.6, 0.75]
  const rising = computeTrends(dayPoints([0.5, 0.5, 0.52, 0.53, 0.55, 0.56], up), ON, AS_OF)
  assertEquals(rising.rising, ['Jive'])
  const falling = computeTrends(dayPoints([0.6, 0.58, 0.55, 0.53, 0.5, 0.48], up), ON, AS_OF)
  assertEquals(falling.rising, [])
  // Samba mirrors Jive: never "to watch" while another dance is rising (rule 42)
  assertEquals(rising.toWatch, null)
})

Deno.test('rule 39/41: R restarts at a level change; arrows vanish after 3 months', () => {
  const t = computeTrends(dayPoints([0.1, 0.3, 0.5, 0.2, 0.3, 0.4], [0, 0, 0, 0, 0, 0], (i) => (i < 3 ? 'Intermediate' : 'Pre-Champ')), ON, AS_OF)
  assertEquals(t.r.since, monthly[3])
  const stale = computeTrends(dayPoints([0, 0.1, 0.2, 0.3, 0.4, 0.5], [0, 0.1, 0.2, 0.3, 0.4, 0.5]), ON, '2027-04-01')
  assertEquals(stale.rising, [])
})

Deno.test('rule 42: "to watch" for the coach when R goes down', () => {
  const t = computeTrends(dayPoints([0.9, 0.75, 0.6, 0.45, 0.3, 0.15], [0, 0, 0, 0, 0, 0]), { ...ON, sigmaR: 0.1 }, AS_OF)
  assertEquals(t.r.dir, 'down')
  assertEquals(t.toWatch, 'Overall results going down since June')
})

// ─── dance groups (rules 43-45) ──────────────────────────────────────────────

Deno.test('rules 43-45: groups, never a ranking; "No dance stands out yet"; nothing without marks', () => {
  const days = ['2026-09-05', '2026-09-26', '2026-10-17', '2026-11-07']
  const weakJive = days.map((d) => final(d, 3, 10, {
    dances: [{ dance: 'Cha Cha', place: 2 }, { dance: 'Samba', place: 3 }, { dance: 'Rumba', place: 3 }, { dance: 'Jive', place: 5 }],
  }))
  const g = danceGroups(weakJive, 'latin', 'couple-1', ON, AS_OF)!
  assertEquals(g.strengthen, ['Jive'])
  assertEquals(g.note, null)
  const flat = days.map((d) => final(d, 3, 10, { dances: [{ dance: 'Cha Cha', place: 3 }, { dance: 'Samba', place: 3 }] }))
  assertEquals(danceGroups(flat, 'latin', 'couple-1', ON, AS_OF)?.note, 'No dance stands out yet')
  assertEquals(danceGroups(days.map((d) => out(d, 'round_1', 20)), 'latin', 'couple-1', ON, AS_OF), null)
  // fewer than 4 eligible days: nothing classed
  const three = danceGroups(weakJive.slice(1), 'latin', 'couple-1', ON, AS_OF)!
  assertEquals(three.strengthen, [])
})

// ─── rule 50, rule 48 ────────────────────────────────────────────────────────

Deno.test('rule 50: "N more competitions", per style; categories under 5 couples', () => {
  const two = [final('2026-10-03', 3, 8), final('2026-11-07', 3, 8)]
  assertEquals(toSee(two, 'latin'), { toSee: 2, text: '2 more competitions to see your progress' })
  assertEquals(toSee([...two, final('2026-11-21', 3, 8)], 'latin').text, '1 more competition to see your progress')
  assertEquals(toSee(two, 'standard').toSee, 4)
  assertEquals(toSee([final('2026-11-07', 1, 3)], 'latin').text, 'Your progress will show with categories of at least 5 couples')
})

Deno.test('rule 48: journey x on the months axis, place in a final, level change line', () => {
  const cats = [out('2026-05-02', 'round_2', 16), final('2026-07-04', 2, 4), final('2026-10-13', 3, 24, { level: 'Rising Star' })]
  const j = journey(cats, 'latin')
  assertEquals(j.points.map((p) => p.x), [86, j.points[1].x, 290])
  assertEquals(j.points.map((p) => p.stage), ['Round 2', 'Final', 'Final'])
  assertEquals(j.points[2].place, '3rd')
  assertEquals(j.points[1].hollow, true)
  assertEquals(j.months.map((m) => m[0]), ['May', 'Jul', 'Oct'])
  assertEquals(j.levelChange?.label, 'Rising Star')
})

// ─── lesson ideas (rule 54) ──────────────────────────────────────────────────

Deno.test('rule 54: weak dance, isolated judge, general basics, nothing', () => {
  const weak = final('2026-11-07', 3, 24, {
    competitionName: 'International Championships',
    dances: [{ dance: 'Cha Cha', place: 2 }, { dance: 'Samba', place: 3 }, { dance: 'Rumba', place: 2 }, { dance: 'Paso Doble', place: 5 }, { dance: 'Jive', place: 3 }],
    marks: finalMarks({ 'Paso Doble': [4, 4, 4, 5, 5] }),
  })
  const c1 = lessonIdeaCandidates(weak)
  assertEquals(c1[0].kind, 'weak_dance')
  assertEquals(c1[0].dance, 'Paso Doble')
  assertEquals(c1[0].facts.best_dance, 'Cha Cha')
  assert(fallbackIdeaText(c1[0]).finding.startsWith('Paso Doble was their lowest dance at the International Championships'))

  const judge = final('2026-11-07', 2, 12, { style: 'standard', marks: finalMarks({ Tango: [1, 2, 1, 2, 6, 1, 2], Waltz: [2, 2, 2, 2, 2, 2, 2] }) })
  assertEquals(lessonIdeaCandidates(judge).map((c) => c.kind), ['isolated_judge'])

  const low = out('2026-11-07', 'round_1', 40, { marks: recallMarks({ 'Cha Cha': [0, 0, 1], Samba: [0, 1, 0], Rumba: [1, 0, 0] }) })
  assertEquals(lessonIdeaCandidates(low).map((c) => c.kind), ['general_basics'])

  const even = final('2026-11-07', 3, 12, { dances: [{ dance: 'Cha Cha', place: 3 }, { dance: 'Samba', place: 3 }] })
  assertEquals(lessonIdeaCandidates(even), [])
  assertEquals(lessonIdeaCandidates({ ...weak, nCouples: 4 }), []) // not eligible
})

// ─── payload ─────────────────────────────────────────────────────────────────

Deno.test('payload: DEMO_PROGRESS keys, trends off by default; coach extras', () => {
  const cats = [
    final('2026-09-12', 5, 19, { competitionName: 'Kent Open', competitionId: 'kent' }),
    final('2026-10-13', 3, 24, {
      competitionName: 'International Championships', competitionId: 'intl', style: 'latin',
      marks: finalMarks({ Rumba: [2, 2, 2, 2, 6, 2, 2] }, 2, { E: 'Ruth Whitcombe' }),
    }),
  ]
  const p = buildProgress(cats, { style: 'latin', asOf: AS_OF })
  for (const k of ['figure', 'trendFigure', 'months', 'points', 'levelChange', 'level', 'markers', 'toSee', 'dances', 'competitions', 'total']) assert(k in p, k)
  assertEquals(p.figure, { value: '3rd', unit: 'of 24', caption: 'Final at the International Championships' })
  assertEquals(p.dances, null)
  assertEquals(p.competitions[0].meta, 'Oct · 3rd of 24 · Final')
  assertEquals(p.competitions[0].badge, { day: '13', month: 'Oct' })
  assertEquals(p.total, 2)
  assertEquals(p.markers, { competitions: 2, finals: 2, wins: null, best: '3rd', of: 24 })
  const x = buildCoachExtras(cats, { style: 'latin', asOf: AS_OF })
  assertEquals(x.toWatch, null)
  assertEquals(x.judgeApart, 'International Championships, Rumba: Ruth Whitcombe placed them 6th, the others 2nd')
})

// ─── database mapping ────────────────────────────────────────────────────────

Deno.test('rows: upcoming and "did not dance" left out, numeric strings read, settings defaults', async () => {
  const { categoriesFromRows, settingsFromRow } = await import('./competitionStats.ts')
  const rows = {
    categories: [
      { id: 'a', competition_id: 'c', discipline: 'latin', level: 'Intermediate', couple_id: 'cp', day: '2026-11-07' },
      { id: 'b', competition_id: 'c', discipline: 'standard', level: 'Intermediate', couple_id: null, day: '2026-11-08' },
      { id: 'z', competition_id: 'c', discipline: 'latin', level: 'Intermediate', couple_id: 'cp', day: '2027-01-19' },
    ],
    competitionNames: { c: 'UK Open' },
    debriefs: [
      { category_id: 'a', user_id: 'me', round: 'final', place: null, place_tied: false, withdrew: false },
      { category_id: 'b', user_id: 'me', round: 'did_not_dance', place: null, place_tied: false, withdrew: false },
      { category_id: 'z', user_id: 'me', round: 'final', place: 1, place_tied: false, withdrew: false },
    ],
    results: [{ id: 'r', category_id: 'a', n_couples: 7, direct_final: false, final_place: '2.5', final_place_tied: true }],
    rounds: [], dances: [{ result_id: 'r', dance: 'Cha-cha', place: '2' }], marks: [],
  }
  const cats = categoriesFromRows(rows, 'me', AS_OF)
  assertEquals(cats.length, 1)
  assertEquals(cats[0].finalPlace, 2.5)
  assertEquals(cats[0].partnerKey, 'cp')
  assertEquals(cats[0].competitionName, 'UK Open')
  assertEquals(settingsFromRow(null), DEFAULT_SETTINGS)
  assertEquals(settingsFromRow({ trends_enabled: true, sigma_r: '0.3' }).sigmaR, 0.3)
})

Deno.test('rows: a sheet of the final alone — her debrief count wins, not a direct final (Stars of the Future)', async () => {
  const { categoriesFromRows } = await import('./competitionStats.ts')
  const marks = ['Cha Cha', 'Samba', 'Rumba'].flatMap((dance) => ['A', 'B', 'C'].map((j) => ({
    result_id: 'r', round_index: 1, round: 'Final', dance, judge_letter: j, judge_name: null, crossed: null, place: 6,
  })))
  const rows = {
    categories: [{ id: 'a', competition_id: 'c', discipline: 'latin', level: 'Intermediate', couple_id: null, day: '2026-06-06' }],
    competitionNames: { c: 'Stars of the Future' },
    debriefs: [{ category_id: 'a', user_id: 'me', round: 'final', place: 6, place_tied: false, withdrew: false, n_couples: 9 }],
    results: [{ id: 'r', category_id: 'a', n_couples: 6, direct_final: true, final_place: '6', final_place_tied: false }],
    rounds: [{ result_id: 'r', round_index: 1, round: 'Final', couples_in_round: 6, recalled: null }],
    dances: [], marks,
  }
  const [c] = categoriesFromRows(rows, 'me', AS_OF)
  assertEquals(c.nCouples, 9)
  assertEquals(c.directFinal, false)
  assertEquals(isDirectFinal(c), false)
  const r = reading(c)
  assertEquals(r?.couples, 9)
  assertEquals(r?.kind === 'final' ? r.finalists : null, 6)
})
