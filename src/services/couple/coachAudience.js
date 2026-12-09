// Who a couple lesson's focus point is for — the coach's side (board
// DC-Couple-Validate, "Who is each one for?").
//
// After a couple lesson the extraction pre-assigns every focus point to dancer
// A, dancer B or the couple, and flags the doubtful ones (needs_check). The
// coach checks the recipient in one tap and approves. If one dancer is a guest
// (no account), approving a point for the guest or for the couple takes it out
// of the coach's list for good: the coach never sees those once they are kept.
//
// AUDIENCE_LIVE stays false until the server side exists. While false nothing
// here touches the database: the loader returns no lesson (Action needed keeps
// its old list) and the write throws AUDIENCE_NOT_LIVE.
//
// ─── Server contract (to build) ──────────────────────────────────────────────
// 1. RPC coach_pending_couple_lessons() → jsonb array, oldest lesson first:
//    [{
//      class_input_id uuid, couple_id uuid, created_at timestamptz,
//      dance text | text[],
//      dancer_a: { user_id uuid, name text },
//      dancer_b: { user_id uuid | null, guest_id uuid | null, name text,
//                  role 'leader' | 'follower' | null },   -- guest when guest_id
//      points: [{
//        table 'focus_points' | 'couple_focus_points', id uuid,
//        audience 'a' | 'b' | 'couple',   -- where the row sits now
//        needs_check boolean, audience_confidence numeric | null,
//        student_flag 'unsure' | null,   -- the dancer's "?" (20261209e); always
//                                        -- null on couple_focus_points
//        name text, subtitle text | null, context text | null, drill text | null,
//        coach_review_deadline timestamptz | null
//      }]
//    }]
//    Only lessons the caller coaches (latin/ballroom_couple_coach_id), only
//    status 'pending_coach' rows of that class. Never a guest's point nor a
//    guest couple's shared point (those are kept, out of everyone's sight).
//    Built: migration 20261209c.
//
// 2. RPC coach_set_focus_audience(
//      p_table text,            -- 'focus_points' | 'couple_focus_points'
//      p_id uuid,
//      p_audience text,         -- 'a' | 'b' | 'couple'
//      p_approve boolean,       -- true: also approve it (status → active)
//      p_name text default null, p_subtitle text default null  -- coach's edit
//    ) returns jsonb { table text, id uuid, kept_for_guest boolean }
//    security definer; caller must coach the couple of the row's class.
//    Moves the row when the audience changes: focus_points (user_id A/B, or
//    guest_id for a guest) ↔ couple_focus_points (same columns as
//    student_redirect_focus's 'couple' branch); the old row is soft-deleted
//    (focus_points: is_deleted = true, status 'past'; couple_focus_points:
//    deleted). Clears needs_check. Returns where the row now lives.
import { supabase } from '../supabase/client';
import { GUEST_LIVE } from './guestPartner';

export const AUDIENCE_LIVE = true;

function notLive() {
  const e = new Error('Choosing who a focus point is for is not switched on yet.');
  e.code = 'AUDIENCE_NOT_LIVE';
  return e;
}

// Couple lessons waiting on the coach, shaped for CoupleValidateView:
//   { classInputId, coupleId, date, dance, a: {id, name}, b: {id, guestId, name, guest, role},
//     points: [{ key, table, id, audience, needsCheck, name, subtitle, context, drill }] }
export async function getPendingCoupleLessons() {
  if (!AUDIENCE_LIVE) return [];
  const { data, error } = await supabase.rpc('coach_pending_couple_lessons');
  if (error) throw error;
  return (data || []).map((l) => ({
    classInputId: l.class_input_id,
    coupleId: l.couple_id,
    date: l.created_at,
    dance: Array.isArray(l.dance) ? l.dance[0] : l.dance,
    a: { id: l.dancer_a?.user_id, name: l.dancer_a?.name || 'Dancer' },
    b: {
      id: l.dancer_b?.user_id || null,
      guestId: l.dancer_b?.guest_id || null,
      name: l.dancer_b?.name || 'Partner',
      guest: !!l.dancer_b?.guest_id,
      role: l.dancer_b?.role || null,
    },
    points: (l.points || []).map((p) => ({
      key: `${p.table}:${p.id}`,
      table: p.table,
      id: p.id,
      audience: p.audience,
      ownerAudience: p.audience, // who the row belongs to now (the chips change `audience`)
      needsCheck: !!p.needs_check,
      // The dancer said "not sure it's mine" (the "?"): it waits on the coach.
      studentFlag: p.student_flag || null,
      name: p.name,
      subtitle: p.subtitle,
      context: p.context,
      drill: p.drill,
    })),
  }));
}

// Set who a point is for (and approve it, when `approve`). `name`/`subtitle`
// carry the coach's edit, if any. Resolves to { table, id, kept_for_guest }.
export async function setFocusAudience({ table, id, audience, approve = false, name = null, subtitle = null }) {
  if (!AUDIENCE_LIVE) throw notLive();
  if (table !== 'focus_points' && table !== 'couple_focus_points') throw new Error(`Unknown table ${table}`);
  if (!['a', 'b', 'couple'].includes(audience)) throw new Error(`Unknown audience ${audience}`);
  const { data, error } = await supabase.rpc('coach_set_focus_audience', {
    p_table: table,
    p_id: id,
    p_audience: audience,
    p_approve: !!approve,
    p_name: name,
    p_subtitle: subtitle,
  });
  if (error) throw error;
  return data;
}

// ─── Couples the coach makes, and the guest couple's page (boards DC-Couple-New,
// DC-Couple-Guest-Detail, DC-Couple-Guest-More) ─────────────────────────────
//
// Product rule: when one dancer is a GUEST, the coach never sees the couple's
// focus points nor the guest's own points (the extraction still writes them,
// RLS keeps them from the coach). The page shows the app dancer's own points,
// their own practice, and the points the app dancer marked "I'm not sure this
// is for me" (student_redirect_focus 'unsure'), which wait for the coach to say
// who they are for. Sending one to the guest or the couple takes it out of the
// coach's view for good (coach_set_focus_audience above, p_approve true).
//
// ─── Server contract (to build) ──────────────────────────────────────────────
// 3. RPC coach_create_guest_couple(
//      p_student uuid,          -- one of the caller's students
//      p_first_name text,       -- the guest's first name (1..40 chars, trimmed)
//      p_role text              -- the GUEST's role: 'leader' | 'follower'
//    ) returns jsonb { couple_id uuid, guest_id uuid }   -- no invite code
//    (20261209e): the student shares it from their app (my_guest_invite_code).
//    security definer; caller must coach p_student (coach_students row, any
//    style); the student must have no open couple (unpaired_at is null).
//    Creates guest_dancers (as add_guest_partner does, same invite code) +
//    couples (user_a_id = p_student, guest_id, does_<style> and
//    <style>_couple_coach_id = caller for the style(s) the caller coaches the
//    student in). The student can then invite the guest from their app.
//
// 4. RPC coach_create_couple(p_student_a uuid, p_student_b uuid)
//      returns jsonb { couple_id uuid, pending boolean }
//    No coach flow links two students today (couples are made by the dancers:
//    requestPartnerByCode; coach_set_couple_link only edits an existing couple).
//    Intended: caller coaches both; creates a couples row with the caller as
//    couple coach for the shared style(s), pending until both dancers accept
//    (the respond_couple_change path), so no one is paired without consent.
//
// 5. RPC coach_couple_guest_detail(p_couple uuid) → jsonb | null
//    null when the couple has no guest (both dancers have accounts → the
//    existing couple page). Caller must coach the couple. Otherwise:
//    {
//      couple_id uuid, category 'latin' | 'ballroom', lessons_count int,
//      dancer_a: { user_id uuid, name text, role 'leader' | 'follower' | null },
//      guest:    { guest_id uuid, first_name text, role 'leader' | 'follower' | null },
//      counts:   { to_validate int, questions int, duplicates int },   -- dancer A's, as on their student page
//      waiting:  [{                     -- dancer A's 'unsure' points, oldest first
//        table 'focus_points', id uuid, name text, subtitle text | null,
//        context text | null, drill text | null,
//        class_input_id uuid | null, lesson_date timestamptz | null,
//        lesson_kind 'couple' | 'private' | null, category text | null, dance text | null
//      }],
//      dancer_points: [{ id uuid, name text, done int, target int }],  -- A's active, not waiting
//      practice: [{ id uuid, completed_at timestamptz, focus_name text,
//                   duration_minutes int | null }],  -- A's sessions on A's OWN points only
//      last_lesson: { class_input_id uuid, date timestamptz, title text,
//                     corrections int } | null       -- the last couple lesson
//    }
//    It returns NO couple_focus_points row and NO guest point, ever.
function guestNotLive() {
  const e = new Error('Guest partners are not switched on yet.');
  e.code = 'GUEST_NOT_LIVE';
  return e;
}

// Can the coach make couples from the app (the "New couple" sheet)?
export const COACH_COUPLES_LIVE = GUEST_LIVE && AUDIENCE_LIVE;

// "New couple" · A guest. role = the guest's role. → { coupleId, guestId }
// (the coach never gets the invite code — 20261209e).
export async function coachCreateGuestCouple({ studentId, firstName, role }) {
  if (!GUEST_LIVE) throw guestNotLive();
  const name = (firstName || '').trim();
  if (!studentId || !name) throw new Error('A student and a first name are needed.');
  if (role !== 'leader' && role !== 'follower') throw new Error(`Unknown role ${role}`);
  const { data, error } = await supabase.rpc('coach_create_guest_couple', {
    p_student: studentId, p_first_name: name, p_role: role,
  });
  if (error) throw error;
  return { coupleId: data?.couple_id, guestId: data?.guest_id };
}

// "New couple" · A student. → { coupleId, pending, requestId, existing }
// existing: the same request was already open (a retry) — nothing new sent.
export async function coachCreateStudentCouple({ studentAId, studentBId }) {
  if (!AUDIENCE_LIVE) throw notLive();
  if (!studentAId || !studentBId || studentAId === studentBId) throw new Error('Pick two different students.');
  const { data, error } = await supabase.rpc('coach_create_couple', { p_student_a: studentAId, p_student_b: studentBId });
  if (error) throw error;
  return { coupleId: data?.couple_id, pending: !!data?.pending, requestId: data?.request_id || null, existing: !!data?.existing };
}

// The guest couple's page, shaped for CoupleGuestDetailView; null while off or
// when both dancers have accounts.
export async function getCoupleGuestDetail(coupleId) {
  if (!AUDIENCE_LIVE || !GUEST_LIVE || !coupleId) return null;
  const { data: g, error } = await supabase.rpc('coach_couple_guest_detail', { p_couple: coupleId });
  if (error) throw error;
  if (!g || !g.guest) return null;
  return {
    coupleId: g.couple_id,
    category: g.category || null,
    lessonsCount: g.lessons_count ?? null,
    a: { id: g.dancer_a?.user_id, name: g.dancer_a?.name || 'Dancer', role: g.dancer_a?.role || null },
    b: { id: null, guestId: g.guest.guest_id, name: g.guest.first_name || 'Partner', guest: true, role: g.guest.role || null },
    counts: {
      toValidate: g.counts?.to_validate ?? 0,
      questions: g.counts?.questions ?? 0,
      duplicates: g.counts?.duplicates ?? 0,
    },
    waiting: (g.waiting || []).map((p) => ({
      key: `${p.table}:${p.id}`,
      table: p.table,
      id: p.id,
      name: p.name,
      subtitle: p.subtitle,
      context: p.context,
      drill: p.drill,
      classInputId: p.class_input_id || null,
      lessonDate: p.lesson_date || null,
      lessonKind: p.lesson_kind || null,
      category: p.category || null,
      dance: p.dance || null,
    })),
    dancerPoints: (g.dancer_points || []).map((f) => ({ id: f.id, name: f.name, done: f.done ?? 0, target: f.target ?? 0 })),
    practice: (g.practice || []).map((x) => ({
      id: x.id, completedAt: x.completed_at, focusName: x.focus_name, durationMinutes: x.duration_minutes,
    })),
    lastLesson: g.last_lesson
      ? { classInputId: g.last_lesson.class_input_id, date: g.last_lesson.date, title: g.last_lesson.title, corrections: g.last_lesson.corrections ?? 0 }
      : null,
  };
}
