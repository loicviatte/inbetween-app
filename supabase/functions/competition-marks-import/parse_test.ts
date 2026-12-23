// deno test supabase/functions/competition-marks-import/parse_test.ts
import { assert, assertEquals } from 'jsr:@std/assert@1'
import {
  buildResultRows,
  type DocCategory,
  type DocMarks,
  findCandidates,
  htmlToText,
  isDirectFinal,
  isFetchableUrl,
  linksToFollow,
  matchCategory,
  normaliseRounds,
  type OurCategory,
  parsePlaceText,
  placeLabel,
  resolvePlaces,
  sheetsAgree,
} from './parse.ts'

const OURS: OurCategory[] = [
  { id: 'cat-latin', discipline: 'latin', level: 'Amateur', age_group: 'Adult', day: '2027-01-19' },
  { id: 'cat-std', discipline: 'standard', level: 'Amateur', age_group: 'Adult', day: '2027-01-20' },
]

function latinCategory(over: Partial<DocCategory> = {}): DocCategory {
  return {
    ref: 'c1',
    title: 'Amateur Latin',
    discipline: 'latin',
    level: 'Amateur',
    age_group: 'Adult',
    date: '2027-01-19',
    judges: [{ letter: 'A', name: 'Jane Smith' }, { letter: 'B', name: null }, { letter: 'C', name: 'Ola Nord' }],
    rounds: [
      { index: 2, name: 'Semi-final', is_final: false, dances: ['Samba', 'Cha-cha'], couples_in_round: 12 },
      { index: 1, name: '1st round', is_final: false, dances: ['Samba', 'Cha-cha'], couples_in_round: 24 },
      { index: 3, name: 'Final', is_final: true, dances: ['Samba', 'Cha-cha'], couples_in_round: 6 },
    ],
    couples: [
      { number: '142', names: 'Theo Lambert & Alexandra Lund', round_reached_index: 3, place_text: '=2' },
      { number: '17', names: 'Max Brown & Ana Lee', round_reached_index: 3, place_text: '=2' },
      { number: '5', names: 'Ian Gray & Zoe Park', round_reached_index: 3, place_text: '1' },
      { number: '124', names: 'Theo Lamberti & Alexandra Lunde', round_reached_index: 1, place_text: '13-24' },
      { number: '214', names: 'Theo Lambert & Alexandra Lind', round_reached_index: 2, place_text: '7-12' },
    ],
    ...over,
  }
}

Deno.test('places: published forms and ties, never rounded', () => {
  assertEquals(parsePlaceText('3'), { low: 3, high: 3, eq: false })
  assertEquals(parsePlaceText('3rd'), { low: 3, high: 3, eq: false })
  assertEquals(parsePlaceText('=2nd'), { low: 2, high: 2, eq: true })
  assertEquals(parsePlaceText('2-3'), { low: 2, high: 3, eq: true })
  assertEquals(parsePlaceText('13th–18th'), { low: 13, high: 18, eq: true })
  assertEquals(parsePlaceText('2.5'), { low: 2, high: 3, eq: true })
  assertEquals(parsePlaceText('8,5'), { low: 8, high: 9, eq: true })
  assertEquals(parsePlaceText('x'), null)
  assertEquals(parsePlaceText(null), null)

  const p = resolvePlaces([
    { number: 'a', place_text: '1' },
    { number: 'b', place_text: '=2' },
    { number: 'c', place_text: '=2' },
    { number: 'd', place_text: '4' },
    { number: 'e', place_text: '5' },
    { number: 'f', place_text: '5' },
    { number: 'g', place_text: '5' },
    { number: 'h', place_text: '8-9' },
  ])
  assertEquals(p.get('a'), { place: 1, tied: false })
  assertEquals(p.get('b'), { place: 2.5, tied: true })
  assertEquals(p.get('c'), { place: 2.5, tied: true })
  assertEquals(p.get('d'), { place: 4, tied: false })
  assertEquals(p.get('f'), { place: 6, tied: true }) // three couples share 5-7
  assertEquals(p.get('h'), { place: 8.5, tied: true })
  assertEquals(placeLabel(p.get('b')!, '=2'), '=2nd')
  assertEquals(placeLabel(p.get('a')!), '1st')
  assertEquals(placeLabel({ place: 15.5, tied: true }, '13-18'), '13th-18th')
  assertEquals(placeLabel({ place: 11, tied: false }), '11th')
})

Deno.test('rounds: renumbered in dancing order, direct final detected', () => {
  const { rounds, indexMap } = normaliseRounds(latinCategory().rounds)
  assertEquals(rounds.map((r) => r.name), ['1st round', 'Semi-final', 'Final'])
  assertEquals(indexMap.get(2), 2)
  assertEquals(isDirectFinal(rounds), false)
  assertEquals(isDirectFinal([{ index: 1, name: 'Final', is_final: true, dances: [], couples_in_round: 5 }]), true)
  assertEquals(isDirectFinal([]), false)
})

Deno.test('category matching: discipline is a hard rule, date and level help', () => {
  assertEquals(matchCategory(latinCategory(), OURS)?.id, 'cat-latin')
  assertEquals(matchCategory(latinCategory({ discipline: 'standard', title: 'Amateur Ballroom', date: '2027-01-20' }), OURS)?.id, 'cat-std')
  assertEquals(matchCategory(latinCategory({ discipline: 'other', title: 'Showdance' }), OURS), null)
})

Deno.test('matching by number beats look-alike names', () => {
  const c = findCandidates([latinCategory()], OURS, { number: '142', dancer: 'Alexandra Lund', partner: 'Theo Lambert' })
  assertEquals(c[0].couple_number, '142')
  assertEquals(c[0].matched_by, 'both')
  assertEquals(c[0].best, true)
  assertEquals(c[0].place, 2.5)
  assertEquals(c[0].place_tied, true)
  assertEquals(c[0].place_label, '=2nd')
  assertEquals(c[0].n_couples, 24)
  assertEquals(c[0].round_reached, 'Final')
  assertEquals(c[0].category_id, 'cat-latin')
})

Deno.test('matching by names only: several look-alikes, none saved without asking', () => {
  const c = findCandidates([latinCategory()], OURS, { dancer: 'Alexandra Lund', partner: 'Theo Lambert' })
  // The exact names win and lend their number; the look-alikes stay as choices.
  assertEquals(c[0].couple_number, '142')
  assert(c.length >= 2)
  assert(c.some((x) => x.couple_number === '124'))
  assert(c.some((x) => x.couple_number === '214'))
  assertEquals(c.filter((x) => x.best).length <= 1, true)
})

Deno.test('matching by names only: two equally close lines → no best', () => {
  const doc = latinCategory({
    couples: [
      { number: '10', names: 'Alexandra Lund & Theo Lamberti', round_reached_index: 1, place_text: '13-24' },
      { number: '11', names: 'Alexandra Lunde & Theo Lambert', round_reached_index: 1, place_text: '13-24' },
    ],
  })
  const c = findCandidates([doc], OURS, { dancer: 'Alexandra Lund', partner: 'Theo Lambert' })
  assertEquals(c.length, 2)
  assertEquals(c.some((x) => x.best), false)
})

Deno.test('number given but the names are someone else: still a candidate, by number', () => {
  const c = findCandidates([latinCategory()], OURS, { number: '5', dancer: 'Alexandra Lund' })
  assertEquals(c[0].couple_number, '5')
  assertEquals(c[0].matched_by, 'number')
})

Deno.test('no matching category → no candidate', () => {
  const c = findCandidates([latinCategory({ discipline: 'standard', title: 'Ballroom', date: '2027-03-01' })],
    [OURS[0]], { number: '142', dancer: 'Alexandra Lund' })
  assertEquals(c, [])
})

Deno.test('rows: finalist with a tie, crosses before the final, judge names kept', () => {
  const doc = latinCategory()
  const marks: DocMarks = {
    ref: 'c1',
    number: '142',
    rounds: [
      { index: 1, dances: [{ dance: 'Samba', marks: [{ judge: 'A', crossed: true, place: null }, { judge: 'b', crossed: false, place: null }] }] },
      { index: 3, dances: [{ dance: 'Cha-cha', marks: [{ judge: 'A', crossed: null, place: 2 }, { judge: 'C', crossed: null, place: 3 }] }] },
    ],
    final_dances: [{ dance: 'Cha-cha', place_text: '2-3' }, { dance: 'Samba', place_text: '2' }],
  }
  const rows = buildResultRows(doc, doc.couples[0], marks, 'cat-latin')
  assertEquals(rows.result.direct_final, false)
  assertEquals(rows.result.final_place, 2.5)
  assertEquals(rows.result.final_place_tied, true)
  assertEquals(rows.result.n_couples, 24)
  assertEquals(rows.rounds.map((r) => [r.round_index, r.recalled]), [[1, true], [2, true], [3, null]])
  assertEquals(rows.dances, [{ dance: 'Cha Cha', place: 2.5 }, { dance: 'Samba', place: 2 }])
  const a1 = rows.marks.find((m) => m.round_index === 1 && m.judge_letter === 'A')!
  assertEquals([a1.crossed, a1.place, a1.judge_name, a1.dance], [true, null, 'Jane Smith', 'Samba'])
  const b1 = rows.marks.find((m) => m.judge_letter === 'B')!
  assertEquals([b1.crossed, b1.judge_name], [false, null])
  const fin = rows.marks.find((m) => m.round_index === 3 && m.judge_letter === 'C')!
  assertEquals([fin.crossed, fin.place, fin.dance], [null, 3, 'Cha Cha'])
})

Deno.test('rows: knocked out in the semi-final → no final place, last round not recalled', () => {
  const doc = latinCategory()
  const rows = buildResultRows(doc, doc.couples[4], null, 'cat-latin')
  assertEquals(rows.result.final_place, null)
  assertEquals(rows.result.final_place_tied, false)
  assertEquals(rows.rounds.map((r) => r.recalled), [true, false])
  assertEquals(rows.dances, [])
})

Deno.test('rows: direct final', () => {
  const doc = latinCategory({
    rounds: [{ index: 1, name: 'Final', is_final: true, dances: ['Jive'], couples_in_round: 4 }],
    couples: [
      { number: '9', names: 'A B', round_reached_index: 1, place_text: '1' },
      { number: '8', names: 'C D', round_reached_index: 1, place_text: '2' },
    ],
  })
  const rows = buildResultRows(doc, doc.couples[1], null, 'cat-latin')
  assertEquals(rows.result.direct_final, true)
  assertEquals(rows.result.final_place, 2)
  assertEquals(rows.result.n_couples, 4)
})

Deno.test('html: tables stay readable, tabs followed only when the page is thin', () => {
  const html = '<html><head><title>x</title></head><body><script>bad()</script><table><tr><th>No</th><th>Couple</th></tr>' +
    '<tr><td>142</td><td>Theo &amp; Alexandra</td></tr></table><a href="marks.htm">Marks</a> <a href="/about">About</a>' +
    '<a href="https://other.site/x">Final</a></body></html>'
  const text = htmlToText(html)
  assert(text.includes('142 | Theo & Alexandra |'))
  assert(!text.includes('bad()'))
  assertEquals(linksToFollow(html, 'https://results.example.com/comp/index.htm', text.length),
    ['https://results.example.com/comp/marks.htm'])
  assertEquals(linksToFollow(html, 'https://results.example.com/comp/index.htm', 50_000), [])
})

Deno.test('urls: no local or private addresses', () => {
  assert(isFetchableUrl('https://www.dancesportinfo.net/Competition/1'))
  assert(!isFetchableUrl('http://localhost:54321/x'))
  assert(!isFetchableUrl('http://169.254.169.254/latest'))
  assert(!isFetchableUrl('http://10.0.0.1/'))
  assert(!isFetchableUrl('file:///etc/passwd'))
  assert(!isFetchableUrl('http://[::1]/'))
})

Deno.test('category matching: the debrief count of couples breaks a tie', () => {
  // Level names differ from one competition to the next: no level rules, the
  // dancer confirms the category. Her debrief's count still helps the guess.
  const doc = latinCategory({ title: 'Adult Open Latin', level: 'Open', age_group: 'Adult', date: null,
    couples: [{ names: '', number: '13', place_text: '1', round_reached_index: 1 }, { names: '', number: '61', place_text: '2', round_reached_index: 1 }],
    rounds: [{ name: 'Final', index: 1, dances: ['Cha Cha Cha', 'Samba', 'Rumba', 'Jive'], is_final: true, couples_in_round: 2 }] })
  const same: OurCategory[] = [
    { id: 'a', discipline: 'latin', level: 'Open', age_group: 'Adult', day: '2026-12-13', n_couples: 1 },
    { id: 'b', discipline: 'latin', level: 'Open', age_group: 'Adult', day: '2026-12-13', n_couples: 2 },
  ]
  assertEquals(matchCategory(doc, same)?.id, 'b')
})

// ─── sheetsAgree ────────────────────────────────────────────────────────────
const sheet = (couples: Array<[string, string | null]>, ref = 'c1'): DocCategory => ({
  ref, title: 'Pre-Champ Latin', discipline: 'latin', level: '', age_group: '', date: null, judges: [], rounds: [],
  couples: couples.map(([number, place]) => ({ number, names: '', round_reached_index: null, place_text: place })),
})

Deno.test('sheetsAgree: same category, same places → agree', () => {
  const a = [sheet([['13', '1'], ['61', '2'], ['40', '3'], ['22', null]])]
  const b = [sheet([['013', '1st'], ['61', '=2'], ['40', '3'], ['7', null]])]
  assert(sheetsAgree(a, b))
})

Deno.test('sheetsAgree: one couple placed differently → no', () => {
  const a = [sheet([['13', '1'], ['61', '2'], ['40', '3']])]
  const b = [sheet([['13', '2'], ['61', '1'], ['40', '3']])]
  assert(!sheetsAgree(a, b))
})

Deno.test('sheetsAgree: different categories, or a one-couple category → no', () => {
  assert(!sheetsAgree([sheet([['13', '1'], ['61', '2'], ['40', '3']])], [sheet([['101', '1'], ['102', '2'], ['103', '3']])]))
  assert(!sheetsAgree([sheet([['13', '1']])], [sheet([['13', '1']])]))
})
