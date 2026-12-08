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
//        name text, subtitle text | null, context text | null, drill text | null,
//        coach_review_deadline timestamptz | null
//      }]
//    }]
//    Only lessons the caller coaches (latin/ballroom_couple_coach_id), only
//    status 'pending_coach' rows of that class. It is the ONE place a coach
//    reads a guest's pending point (focus_points.guest_id, RLS hides it
//    otherwise), and only until it is approved.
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

export const AUDIENCE_LIVE = false;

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
      needsCheck: !!p.needs_check,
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
