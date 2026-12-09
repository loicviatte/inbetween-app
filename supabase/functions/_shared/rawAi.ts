// class_inputs.raw_ai_json is readable by the lesson's dancer (and fed back to
// them by get-teacher-context). A couple lesson with a GUEST partner (a dancer
// with no account yet, "guest:<uuid>") must not hand the app dancer the guest's
// own points, nor the couple's shared points, which stay out of everyone's
// sight until the guest joins. Those parts go to class_input_private.raw_ai
// (server-only table, RLS with no policies); scoring reads both.

const GUEST_PREFIX = 'guest:'

export function isGuestId(v: unknown): boolean {
  return typeof v === 'string' && v.startsWith(GUEST_PREFIX)
}

/**
 * Split an extraction into what the dancer may read and what stays server-side.
 * private is null when there is nothing to hide.
 */
// deno-lint-ignore no-explicit-any
export function splitRawAi(parsed: any, opts: { guestCouple: boolean }): { pub: any; priv: any | null } {
  if (!parsed || typeof parsed !== 'object') return { pub: parsed, priv: null }
  const students: unknown[] = Array.isArray(parsed.students) ? parsed.students : []
  // deno-lint-ignore no-explicit-any
  const guestStudents = students.filter((s: any) => isGuestId(s?.student_id))
  // deno-lint-ignore no-explicit-any
  const accountStudents = students.filter((s: any) => !isGuestId(s?.student_id))
  const hideShared = opts.guestCouple
  if (guestStudents.length === 0 && !hideShared) return { pub: parsed, priv: null }

  const pub = { ...parsed, students: accountStudents }
  // deno-lint-ignore no-explicit-any
  const priv: any = { students: guestStudents }
  if (hideShared) {
    priv.shared_focus_points = Array.isArray(parsed.shared_focus_points) ? parsed.shared_focus_points : []
    if ('couple_shared_none_reason' in parsed) priv.couple_shared_none_reason = parsed.couple_shared_none_reason
    pub.shared_focus_points = []
    delete pub.couple_shared_none_reason
  }
  return { pub, priv }
}

/** The whole extraction again, for scoring and repairs. */
// deno-lint-ignore no-explicit-any
export function mergeRawAi(pub: any, priv: any | null | undefined): any {
  if (!priv || typeof priv !== 'object') return pub
  const base = pub && typeof pub === 'object' ? pub : {}
  const pubStudents: unknown[] = Array.isArray(base.students) ? base.students : []
  const privStudents: unknown[] = Array.isArray(priv.students) ? priv.students : []
  // deno-lint-ignore no-explicit-any
  const merged: any = { ...base, students: [...pubStudents, ...privStudents] }
  if (Array.isArray(priv.shared_focus_points)) merged.shared_focus_points = priv.shared_focus_points
  if ('couple_shared_none_reason' in priv) merged.couple_shared_none_reason = priv.couple_shared_none_reason
  return merged
}

/**
 * What a dancer may see of an extraction (get-teacher-context): their own
 * entry only — never a guest's, never a classmate's — and no shared block for
 * a couple lesson with a guest partner.
 */
// deno-lint-ignore no-explicit-any
export function rawAiForDancer(raw: any, dancerId: string, opts: { guestCouple: boolean }): any {
  if (!raw || typeof raw !== 'object') return raw
  const students: unknown[] = Array.isArray(raw.students) ? raw.students : []
  // deno-lint-ignore no-explicit-any
  const out: any = { ...raw, students: students.filter((s: any) => s?.student_id === dancerId) }
  if (opts.guestCouple) {
    out.shared_focus_points = []
    delete out.couple_shared_none_reason
  }
  return out
}
