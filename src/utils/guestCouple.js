// A couple whose partner is a guest (a first name, no account yet).
// The server flags it (`isGuest`); an older payload shows it as a partner with
// no id (getMyCouple's { id: null, name: 'Partner' }). A couple object that
// carries no partner at all (get_all_focus_points' { coupleId }) is not taken
// for a guest on that ground alone.
export function isGuestCouple(c) {
  if (!c) return false;
  if (c.isGuest === true) return true;
  return c.partner !== undefined && c.partner?.id == null;
}
