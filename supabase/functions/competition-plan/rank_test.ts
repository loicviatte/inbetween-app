// deno test supabase/functions/competition-plan/rank_test.ts
import { assertEquals } from 'jsr:@std/assert@1'
import { acceptModelPick, disciplinesByWeight, type FocusPoint, pickPlan, planWindow, rankFocusPoints } from './rank.ts'
import { coachForStyle } from '../_shared/competitionCoach.ts'

const TODAY = '2027-01-12'
const fp = (id: string, over: Partial<FocusPoint> = {}): FocusPoint => ({
  id,
  name: id,
  subtitle: null,
  dance: ['Rumba'],
  status: 'active',
  tier: 'important',
  created_at: '2027-01-05T10:00:00Z',
  last_mentioned_at: null,
  ...over,
})

Deno.test('window: opens prep days before the first category, runs to the last', () => {
  assertEquals(planWindow('2027-01-19', '2027-01-21', 7, TODAY), { opens_on: '2027-01-12', ends_on: '2027-01-21', due: true })
  assertEquals(planWindow('2027-01-19', '2027-01-21', 7, '2027-01-11').due, false)
  assertEquals(planWindow('2027-01-19', '2027-01-21', 7, '2027-01-19').due, false) // competition day: too late
  assertEquals(planWindow('2027-01-19', '2027-01-19', 21, TODAY).due, true) // opened earlier, missed run → still opens
})

Deno.test('disciplines: most categories first', () => {
  assertEquals(disciplinesByWeight([
    { discipline: 'standard', day: '2027-01-19' },
    { discipline: 'latin', day: '2027-01-20' },
    { discipline: 'latin', day: '2027-01-21' },
  ]), ['latin', 'standard'])
})

Deno.test('ranking: dance of the competition first, other style left out, old past points left out', () => {
  const r = rankFocusPoints([
    fp('no-dance', { dance: [] }),
    fp('rumba'),
    fp('waltz', { dance: ['Waltz'] }),
    fp('old-past', { status: 'past', created_at: '2026-09-01T00:00:00Z' }),
    fp('recent-past', { status: 'past', dance: ['cha-cha'] }),
    fp('pending', { status: 'pending_coach' }),
    fp('critical-old', { tier: 'critical', created_at: '2026-10-01T00:00:00Z', last_mentioned_at: '2027-01-10T00:00:00Z' }),
  ], ['latin'], TODAY)
  const ids = r.map((x) => x.id)
  assertEquals(ids.includes('waltz'), false)
  assertEquals(ids.includes('old-past'), false)
  assertEquals(ids.includes('pending'), false)
  assertEquals(ids[0], 'critical-old') // recently mentioned critical Latin point
  assertEquals(r.find((x) => x.id === 'recent-past')!.dances, ['Cha Cha'])
  assertEquals(r.find((x) => x.id === 'no-dance')!.dance_match, null)
  assertEquals(ids.at(-1), 'no-dance')
})

Deno.test('pick: 3 to 5 points', () => {
  const ranked = rankFocusPoints(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => fp(id)), ['latin'], TODAY)
  assertEquals(pickPlan(ranked).length, 5)
  assertEquals(pickPlan(ranked.slice(0, 2)).length, 2)
})

Deno.test('model pick: only real candidates, 3-5, no duplicates', () => {
  const ranked = rankFocusPoints(['a', 'b', 'c', 'd'].map((id) => fp(id)), ['latin'], TODAY)
  assertEquals(acceptModelPick(ranked, [{ id: 'b', reason: 'x' }, { id: 'a', reason: 'y' }, { id: 'c', reason: 'z' }])?.map((p) => p.point.id), ['b', 'a', 'c'])
  assertEquals(acceptModelPick(ranked, [{ id: 'b', reason: '' }, { id: 'made-up', reason: '' }, { id: 'c', reason: '' }]), null)
  assertEquals(acceptModelPick(ranked, [{ id: 'b', reason: '' }, { id: 'b', reason: '' }, { id: 'c', reason: '' }]), null)
  assertEquals(acceptModelPick(ranked, [{ id: 'b', reason: '' }]), null)
  assertEquals(acceptModelPick(ranked.slice(0, 2), [{ id: 'a', reason: '' }, { id: 'b', reason: '' }])?.length, 2)
})

Deno.test('coach: direct link, then the category, then the only uncategorised coach', () => {
  assertEquals(coachForStyle({ latin_coach_id: 'L', ballroom_coach_id: null, requests: [{ coach_id: 'R', category: 'latin' }] }, 'latin'), 'L')
  assertEquals(coachForStyle({ latin_coach_id: null, ballroom_coach_id: null, requests: [{ coach_id: 'R', category: 'ballroom' }] }, 'ballroom'), 'R')
  assertEquals(coachForStyle({ latin_coach_id: null, ballroom_coach_id: null, requests: [{ coach_id: 'R', category: 'ballroom' }] }, 'latin'), null)
  assertEquals(coachForStyle({ latin_coach_id: null, ballroom_coach_id: null, requests: [{ coach_id: 'X', category: null }] }, 'latin'), 'X')
  assertEquals(coachForStyle({ latin_coach_id: null, ballroom_coach_id: null, requests: [{ coach_id: 'X', category: null }, { coach_id: 'Y', category: null }] }, 'latin'), null)
})
