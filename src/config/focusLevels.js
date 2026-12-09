// "More focus points" — every number in one place. Mirrors the server's
// public.focus_level_config (migration 20261209d): change both together.
export const FOCUS_LEVELS = {
  BASE_MIN: 3,
  BASE_MAX: 5,
  CEILING_DEFAULT: 5,
  LEVEL_UP_STREAK: 3,      // lessons in a row…
  LEVEL_UP_PERCENT: 90,    // …at this percent or more → offer one more base point
  STEP_DOWN_STREAK: 3,     // lessons in a row with a base point never drilled → one less, silently
  MANUAL_BONUS: 2,         // bonus points in "I choose"
  PREPARE_AT_LEFT: 1,      // sessions left when the bonus is written in full
};

// The unlock motion (board DM-Motion-Bonus), in ms from the start.
export const BONUS_MOTION = {
  FADE_OUT: 700,           // the interface fades, only the number stays
  STROKE_STAGGER: 180,     // gold strokes arrive one by one
  STROKE_DRAW: 780,
  LAST_FILL: 1000,         // the last stroke fills while the number climbs to 100
  SHRINK: 520,             // strokes shrink to 1/n (half), then line up end to end (half)
  HOLD: 250,               // a quarter second of stillness
  IMPACT: 630,             // gold halo, number +8% and back, the gold "+"
  BONUS_TRACE: 400,        // each white bonus stroke, one after the other
  CARD_IN: 550,            // each bonus card arrives bigger, settles
  CARD_GAP: 500,
  TOTAL_TO_BUTTON: 9140,   // the button fully in, with 2 bonus points (BonusUnlockMotion's timeline)
  SHORT_SCREEN: 740,       // under this height: smaller dome, shorter cards, no "Later"
};
