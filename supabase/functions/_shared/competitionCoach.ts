// Which coach answers for a student in a style (competitions).
// Competition discipline 'latin' ↔ coach style 'latin', 'standard' ↔ 'ballroom'.
// The direct link on users (latin_coach_id / ballroom_coach_id) wins; then an
// accepted coach_requests row of that category; then the only accepted coach
// with no category. Anything else: no coach (no plan, no notification).

import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2'

export type CoachStyle = 'latin' | 'ballroom'
export type CoachLinks = {
  latin_coach_id: string | null
  ballroom_coach_id: string | null
  requests: Array<{ coach_id: string; category: string | null }>
}

export const styleOfDiscipline = (d: string): CoachStyle => (d === 'standard' ? 'ballroom' : 'latin')

export function coachForStyle(l: CoachLinks | undefined, style: CoachStyle): string | null {
  if (!l) return null
  const direct = style === 'latin' ? l.latin_coach_id : l.ballroom_coach_id
  if (direct) return direct
  const byCat = l.requests.find((r) => r.category === style)
  if (byCat) return byCat.coach_id
  const loose = [...new Set(l.requests.filter((r) => !r.category).map((r) => r.coach_id))]
  return loose.length === 1 ? loose[0] : null
}

/** Coach links of several students (service-role client). */
export async function loadCoachLinks(sb: SupabaseClient, studentIds: string[]): Promise<Map<string, CoachLinks>> {
  const out = new Map<string, CoachLinks>()
  if (studentIds.length === 0) return out
  const [{ data: users, error: e1 }, { data: reqs, error: e2 }] = await Promise.all([
    sb.from('users').select('id, latin_coach_id, ballroom_coach_id').in('id', studentIds),
    sb.from('coach_requests').select('student_id, coach_id, category').in('student_id', studentIds).eq('status', 'accepted'),
  ])
  if (e1) throw new Error(`users: ${e1.message}`)
  if (e2) throw new Error(`coach_requests: ${e2.message}`)
  for (const u of users ?? []) {
    out.set(u.id, { latin_coach_id: u.latin_coach_id ?? null, ballroom_coach_id: u.ballroom_coach_id ?? null, requests: [] })
  }
  for (const r of reqs ?? []) {
    const l = out.get(r.student_id) ?? { latin_coach_id: null, ballroom_coach_id: null, requests: [] }
    l.requests.push({ coach_id: r.coach_id, category: r.category ?? null })
    out.set(r.student_id, l)
  }
  return out
}
