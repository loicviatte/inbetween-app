// A couple whose partner is a guest (a first name, no account yet).
// The server flags it: get_student_profile.couple and get_all_focus_points.couple
// carry `isGuest` (20261209e), get_student_profile also `guest` and
// `partner.isGuest`. Those keys win when present. Only an older payload falls
// back to a partner with no id (getMyCouple's { id: null, name: 'Partner' }).
// A couple object that carries no partner at all (get_all_focus_points'
// { coupleId }) is not taken for a guest on that ground alone.
export function isGuestCouple(c) {
  if (!c) return false;
  if (typeof c.isGuest === 'boolean') return c.isGuest;
  if (typeof c.partner?.isGuest === 'boolean') return c.partner.isGuest;
  if (c.guest) return true;
  return c.partner !== undefined && c.partner?.id == null;
}

// May the dancer see the couple's shared points? get_all_focus_points.couple
// says so (`canSeePoints`, false while a guest dances in it); an older payload
// without the key: not for a guest couple.
export function canSeeCouplePoints(c) {
  if (!c) return false;
  if (typeof c.canSeePoints === 'boolean') return c.canSeePoints;
  return !isGuestCouple(c);
}
