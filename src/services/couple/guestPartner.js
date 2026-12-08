// A couple where one dancer has no account: the "guest" partner.
// Server side: migration 20261209a (guest_dancers, add_guest_partner,
// claim_guest_invite, student_redirect_focus, kept_couple_points_count).
//
// GUEST_LIVE stays false until that migration is applied in prod: the screens
// are built against this module and switch to the real calls in one place.
// (While false, the calls throw a clear error instead of hitting missing RPCs.)
import { supabase } from '../supabase/client';

export const GUEST_LIVE = false;

function notLive() {
  const e = new Error('Guest partners are not switched on yet.');
  e.code = 'GUEST_NOT_LIVE';
  return e;
}

// What the dancer's "Partner" section shows.
//   { kind: 'none' }
//   { kind: 'guest',  coupleId, guestId, firstName, role, inviteCode }
//   { kind: 'linked', coupleId, partnerId, name, since }
export async function getPartnerState() {
  if (!GUEST_LIVE) return { kind: 'none' };
  const { data: { session } } = await supabase.auth.getSession();
  const me = session?.user?.id;
  if (!me) return { kind: 'none' };
  const { data: c } = await supabase
    .from('couples')
    .select('id, user_a_id, user_b_id, guest_id, created_at')
    .or(`user_a_id.eq.${me},user_b_id.eq.${me}`)
    .is('unpaired_at', null)
    .maybeSingle();
  if (!c) return { kind: 'none' };
  if (c.guest_id) {
    const { data: g } = await supabase
      .from('guest_dancers').select('id, first_name, role, invite_code').eq('id', c.guest_id).maybeSingle();
    return { kind: 'guest', coupleId: c.id, guestId: c.guest_id, firstName: g?.first_name || 'Your partner', role: g?.role || null, inviteCode: g?.invite_code || null };
  }
  const partnerId = c.user_a_id === me ? c.user_b_id : c.user_a_id;
  const { data: p } = await supabase.from('users').select('id, name').eq('id', partnerId).maybeSingle();
  return { kind: 'linked', coupleId: c.id, partnerId, name: p?.name || 'Your partner', since: c.created_at };
}

// "Add your partner": first name + 'leader' | 'follower'.
export async function addGuestPartner(firstName, role) {
  if (!GUEST_LIVE) throw notLive();
  const { data, error } = await supabase.rpc('add_guest_partner', { p_first_name: firstName, p_role: role });
  if (error) throw error;
  return data; // { guest_id, couple_id, invite_code }
}

// The guest signs up and enters the code their partner shared.
export async function claimGuestInvite(code) {
  if (!GUEST_LIVE) throw notLive();
  const { data, error } = await supabase.rpc('claim_guest_invite', { p_code: code });
  if (error) throw error;
  return data; // { couple_id, first_name }
}

// The "?" on a focus point: 'partner' | 'couple' | 'unsure'.
export async function redirectFocus(focusPointId, choice) {
  if (!GUEST_LIVE) throw notLive();
  const { error } = await supabase.rpc('student_redirect_focus', { p_focus: focusPointId, p_choice: choice });
  if (error) throw error;
}

// The toast's "Undo" after a redirect: the point comes back to the dancer, as
// it was before the "?" (server: student_undo_redirect, only the dancer who
// redirected it, only while nobody acted on it since).
export async function undoRedirectFocus(focusPointId) {
  if (!GUEST_LIVE) throw notLive();
  const { error } = await supabase.rpc('student_undo_redirect', { p_focus: focusPointId });
  if (error) throw error;
}

// The teaser: how many couple points wait for the guest (a number only).
export async function keptCouplePointsCount(coupleId) {
  if (!GUEST_LIVE || !coupleId) return 0;
  const { data, error } = await supabase.rpc('kept_couple_points_count', { p_couple: coupleId });
  if (error) return 0;
  return data || 0;
}
