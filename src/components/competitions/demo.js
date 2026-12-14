// Demonstration data for the competition screens, taken from the designs
// (canvas "Competitions", CP-*). Lot 1 is interface only: every competition
// screen reads from here until the real data is wired (spec-competitions v4).
// Nothing here is fetched or written.

export const DEMO_DANCER = { first: 'Alexandra', name: 'Alexandra Lund', initials: 'AL' };
export const DEMO_PARTNER = { first: 'Theo', name: 'Theo Lambert', initials: 'TL' };
export const DEMO_COACH = { first: 'Marius', name: 'Marius Iepure', initials: 'MI' };

// Categories: Latin or Ballroom (never both), a level, an age group, solo or
// couple, and their own day.
const UK_OPEN_CATEGORIES = [
  { id: 'uk-1', name: 'Amateur Rising Star Latin', discipline: 'Latin', level: 'Rising Star', ageGroup: 'Amateur', dancing: 'couple', day: 'Tue 19 Jan', dayIndex: 1 },
  { id: 'uk-2', name: 'Under 21 Latin', discipline: 'Latin', level: 'Rising Star', ageGroup: 'Under 21', dancing: 'couple', day: 'Thu 21 Jan', dayIndex: 3 },
];

export const DEMO_COMPETITIONS = {
  'uk-open': {
    id: 'uk-open',
    name: 'UK Open',
    venue: 'Bournemouth International Centre',
    town: 'Bournemouth',
    dates: 'Tue 19 – Thu 21 Jan',
    firstDay: 'Tue 19 Jan',
    badge: { day: '19', month: 'Jan' },
    days: 3,
    daysLeft: 12,
    couple: true,
    categories: UK_OPEN_CATEGORIES,
  },
  'northern-star': {
    id: 'northern-star',
    name: 'Northern Star',
    venue: 'Guild Hall, Preston',
    town: 'Preston',
    dates: 'Sat 30 Jan',
    firstDay: 'Sat 30 Jan',
    badge: { day: '30', month: 'Jan' },
    days: 1,
    daysLeft: 23,
    couple: false,
    categories: [
      { id: 'ns-1', name: 'Solo Latin · Under 21', discipline: 'Latin', level: 'Open', ageGroup: 'Under 21', dancing: 'solo', day: 'Sat 30 Jan', dayIndex: 1 },
    ],
  },
  'champions-tomorrow': {
    id: 'champions-tomorrow',
    name: 'Champions of Tomorrow',
    venue: 'Blackpool',
    town: 'Blackpool',
    dates: 'Sat 6 Mar',
    firstDay: 'Sat 6 Mar',
    badge: { day: '6', month: 'Mar' },
    days: 1,
    daysLeft: 59,
    couple: true,
    addedBy: 'Marius',
    pending: true,
    categories: [
      { id: 'ct-1', name: 'Under 21 Latin', discipline: 'Latin', level: 'Open', ageGroup: 'Under 21', dancing: 'couple', day: 'Sat 6 Mar', dayIndex: 1 },
    ],
  },
  'blackpool-festival': {
    id: 'blackpool-festival',
    name: 'Blackpool Dance Festival',
    venue: 'Winter Gardens',
    town: 'Winter Gardens',
    dates: 'Fri 21 – Thu 27 May',
    firstDay: 'Fri 21 May',
    badge: { day: '21', month: 'May' },
    days: 7,
    daysLeft: 134,
    couple: true,
    addedBy: 'Theo',
    categories: [
      { id: 'bf-1', name: 'Amateur Latin', discipline: 'Latin', level: 'Open', ageGroup: 'Amateur', dancing: 'couple', day: 'Mon 24 May', dayIndex: 4 },
    ],
  },
  international: {
    id: 'international',
    name: 'International Championships',
    venue: 'Brentwood Centre',
    town: 'Brentwood',
    dates: 'Tue 13 – Thu 15 Oct',
    firstDay: 'Tue 13 Oct',
    badge: { day: '13', month: 'Oct' },
    days: 3,
    past: true,
    couple: true,
    categoryCount: 7,
    best: '3rd',
    bestRound: 'Final',
    marksAdded: true,
    categories: [],
  },
  'kent-open': {
    id: 'kent-open',
    name: 'Kent Open',
    venue: 'Ashford',
    town: 'Ashford',
    dates: 'Sat 5 Sep',
    firstDay: 'Sat 5 Sep',
    badge: { day: '5', month: 'Sep' },
    days: 1,
    past: true,
    couple: true,
    categoryCount: 1,
    best: '5th',
    bestRound: 'Final',
    marksAdded: false,
    categories: [],
  },
};

export function demoCompetition(id) {
  return DEMO_COMPETITIONS[id] || DEMO_COMPETITIONS['uk-open'];
}

// The Competitions list (CP-S-List): coming up, then past.
export const DEMO_LIST = {
  upcoming: ['uk-open', 'champions-tomorrow', 'blackpool-festival'],
  past: ['international', 'kent-open'],
};

// The countdown card on Home, one per state (CP-S-Home-*).
//   far      a competition far ahead: quiet
//   prep     the preparation period: gold rim and figure
//   pending  added by the coach, not confirmed: "Review", no countdown
//   plan     an accepted plan: the plan replaces new focus points
export const DEMO_HOME_CARD = {
  far: { state: 'far', competitionId: 'uk-open', name: 'UK Open', sub: 'Tue 19 Jan · 1 more after', days: 47, label: 'UK Open in 47 days, Bournemouth, Tuesday 19 January. 1 more competition after. Open competitions' },
  prep: { state: 'prep', competitionId: 'uk-open', name: 'UK Open', sub: 'Preparation week · Tue 19 Jan', days: 6, label: 'UK Open in 6 days. Preparation week. Open the competition' },
  pending: { state: 'pending', competitionId: 'uk-open', name: 'UK Open', sub: 'From Marius · not confirmed', label: 'Marius added the UK Open for you. Review and confirm to start the countdown' },
  plan: { state: 'plan', competitionId: 'uk-open', name: 'UK Open', sub: 'Corrections kept until Fri 22 Jan', days: 5, label: 'UK Open in 5 days. Corrections kept until Friday 22 January. Open the competition' },
};

// An accepted plan (CP-S-Home-Plan): new focus points wait until after the
// last category; the plan's points take their place on Home.
export const DEMO_PLAN = {
  competitionId: 'uk-open',
  competitionName: 'UK Open',
  approvedBy: 'Marius',
  done: 1,
  total: 4,
};

// Notifications (CP-S-Notifications).
export const DEMO_NOTIFICATIONS = [
  { id: 'n1', group: 'Today', kind: 'coach_added', initials: 'MI', title: 'Marius added the UK Open for you', action: 'Review', time: '2h', unread: true, competitionId: 'uk-open' },
  { id: 'n2', group: 'Today', kind: 'marks_saved', icon: 'doc', title: 'Your International marks are saved', time: '5h', unread: true, competitionId: 'international' },
  { id: 'n3', group: 'Today', kind: 'debrief', icon: 'trophy', title: 'How did the International go? Add your result', time: '6h', unread: true, competitionId: 'international' },
  { id: 'n4', group: 'Yesterday', kind: 'partner_added', icon: 'people', title: 'Theo added the Blackpool Dance Festival for you both', time: 'Sat', unread: false, competitionId: 'blackpool-festival' },
  { id: 'n5', group: 'Yesterday', kind: 'plan_set', initials: 'MI', title: 'Marius set your UK Open plan', time: 'Sat', unread: false, competitionId: 'uk-open' },
];

// The calendar's month with a competition (CP-S-Calendar): October 2026, the
// International on the 13th to the 15th.
export const DEMO_CALENDAR = {
  competitions: [
    { id: 'international', name: 'International Championships', start: '2026-10-13', end: '2026-10-15', range: '13 – 15 Oct', meta: 'Brentwood · 3 days · 7 categories', result: '3rd · best result', badge: { day: '13', month: 'Oct' } },
  ],
};

// ─── After the competition (lot 2) ────────────────────────────────────────────
// Rounds offered in a debrief: only the round reached is asked; the place is
// optional and filled in later by the marks; no "number of couples" field
// (decision 2026-12-12).
export const ROUNDS = ['Round 1', 'Round 2', 'Round 3', 'Round 4', 'Round 5', 'Quarter-final', 'Semi-final', 'Final', 'Did not dance'];
export const FEELINGS = ['Rough', 'Shaky', 'OK', 'Good', 'Great'];

// The International's 7 categories, in the order they were danced. `round`,
// `place`, `feel` and `words` are what the dancer typed in the debrief.
export const DEMO_DEBRIEF_CATEGORIES = [
  { id: 'ic-1', name: 'Amateur Rising Star Latin', day: 'Tue 13 Oct', round: 'Final', place: 3, feel: 'Good', words: 'Legs felt heavy in the samba. Lost Theo in the rumba walks, then it clicked for the jive.' },
  { id: 'ic-2', name: 'Under 21 Latin', day: 'Tue 13 Oct', round: 'Round 1', place: 41, feel: 'Rough', words: '' },
  { id: 'ic-3', name: 'Amateur Latin', day: 'Wed 14 Oct', round: 'Semi-final', place: 12, feel: 'OK', words: '' },
  { id: 'ic-4', name: 'Under 23 Latin', day: 'Wed 14 Oct', round: 'Final', place: 6, feel: 'Great', words: '' },
  { id: 'ic-5', name: 'Amateur Rising Star Ballroom', day: 'Thu 15 Oct', round: 'Quarter-final', place: 19, feel: 'Shaky', words: '' },
  { id: 'ic-6', name: 'Under 21 Ballroom', day: 'Thu 15 Oct', round: 'Semi-final', place: 9, feel: 'Good', words: '' },
  { id: 'ic-7', name: 'Amateur Ballroom', day: 'Thu 15 Oct', round: 'Round 2', place: 27, feel: 'OK', words: '' },
];

// The debrief part-way through (CP-S-Debrief-Hub): the first filled in with a
// place, the second with its round only, the rest still to do.
export const DEMO_HUB_STATE = [
  { round: 'Final', place: 3, nCouples: 24 },
  { round: 'Round 1', place: null },
];

// A minor's solo debrief (CP-S-Debrief-Minor): her words are read by her coach
// and her parent, never by the studio.
export const DEMO_MINOR_DEBRIEF = {
  competitionName: 'Kent Open',
  category: { id: 'ko-1', name: 'Junior Latin', day: 'Sat 5 Sep', round: 'Round 1', place: null, feel: 'Shaky', words: 'I was nervous.' },
};

export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

// Marks found in the results (CP-S-Marks, -Recall, -Match, -Pick).
export const DEMO_NUMBER = 142;
export const DEMO_MARKS = {
  'ic-1': {
    kind: 'final',
    place: 3,
    round: 'Final',
    couples: 24,
    judges: ['A', 'B', 'C', 'D', 'E', 'F', 'G'],
    finalists: 6,
    bestDance: 'Rumba',
    toStrengthen: 'Paso Doble',
    dances: [
      { dance: 'Cha Cha', marks: [3, 3, 2, 4, 3, 3, 2], place: 3 },
      { dance: 'Samba', marks: [4, 3, 3, 4, 3, 5, 3], place: 3 },
      { dance: 'Rumba', marks: [2, 3, 2, 3, 2, 4, 3], place: 2 },
      { dance: 'Paso Doble', marks: [4, 4, 5, 3, 4, 4, 3], place: 4 },
      { dance: 'Jive', marks: [3, 3, 4, 3, 2, 3, 3], place: 3 },
    ],
  },
  'ic-2': {
    kind: 'recall',
    round: 'Round 1',
    couples: 58,
    judges: ['A', 'B', 'C', 'D', 'E', 'F', 'G'],
    cutoff: 14,
    dances: [
      { dance: 'Cha Cha', recalled: [0, 1, 0, 0, 0, 1, 0] },
      { dance: 'Samba', recalled: [0, 0, 0, 0, 1, 0, 0] },
      { dance: 'Rumba', recalled: [1, 1, 0, 0, 0, 1, 0] },
      { dance: 'Paso Doble', recalled: [0, 0, 0, 0, 0, 1, 0] },
      { dance: 'Jive', recalled: [0, 1, 0, 0, 1, 0, 0] },
    ],
  },
};

export const DEMO_LOOKALIKES = [
  { number: 142, names: 'Theo Lambert & Alexandra Lund', result: '3rd · Final' },
  { number: 124, names: 'Theo Lamberti & Alexandra Lunde', result: '17th · Quarter-final' },
  { number: 214, names: 'Theo Lambert & Alexandra Lind', result: '9th · Semi-final' },
];

// ─── Coach side (lot 3) ───────────────────────────────────────────────────────
export const DEMO_COACH_STUDENT = {
  id: 'dev-alexandra',
  name: 'Alexandra Lund',
  first: 'Alexandra',
  initials: 'AL',
  sub: 'Latin · with Theo',
  pronoun: 'Her',
  prepDays: 7,
  // The one card on the student's page, under the focus points (CP-C-Student).
  next: { competitionId: 'uk-open', name: 'UK Open', badge: { day: '19', month: 'Jan' }, daysLeft: 7, status: 'Plan waiting for you', action: true },
  upcoming: [
    { id: 'uk-open', name: 'UK Open', badge: { day: '19', month: 'Jan' }, meta: 'Bournemouth · 3 days · 2 categories', pill: 'Plan waiting for you', action: true, first: true },
    { id: 'blackpool-festival', name: 'Blackpool Dance Festival', badge: { day: '21', month: 'May' }, meta: '129 days · 3 categories' },
  ],
  results: [
    { id: 'international', name: 'International Championships', badge: { day: '13', month: 'Oct' }, meta: '7 categories · best 3rd, Final' },
    { id: 'kent-open', name: 'Kent Open', badge: { day: '5', month: 'Sep' }, meta: '1 category · 5th, Final' },
  ],
};

// The preparation plan InBetween suggests from the coach's own corrections
// (CP-C-Plan). The dancer sees nothing until the coach accepts; with no
// answer the plan is not used; accepted, new focus points wait until after
// the last category (decisions 2026-12-12).
export const DEMO_PLAN_POINTS = [
  { id: 'pp-1', name: 'Hip action in rumba walks', meta: 'From Tue 5 Jan · practised 1 of 3 times', dance: 'Rumba' },
  { id: 'pp-2', name: 'Stay Left', meta: 'From Tue 17 Nov · not practised yet', dance: 'Samba' },
  { id: 'pp-3', name: 'Knee Bounce', meta: 'From Tue 17 Nov · done, good to repeat', dance: 'Samba' },
  { id: 'pp-4', name: 'Finish the leg line', meta: 'From Tue 29 Dec · practised 2 of 3 times', dance: 'Cha Cha' },
];
export const DEMO_PLAN_META = { competition: 'UK Open', date: 'Tue 19 Jan', daysLeft: 7, answerBy: 'Tue 19 Jan', resumeOn: 'Fri 22 Jan' };

// Several students in one competition (CP-C-Plans).
export const DEMO_PLANS = [
  { id: 'pl-1', initials: 'AL', who: 'Alexandra & Theo', meta: 'Latin · 4 focus points', points: ['Hip action in rumba walks', 'Stay Left', 'Knee Bounce', 'Finish the leg line'] },
  { id: 'pl-2', initials: 'PR', who: 'Priya Raman', meta: 'Latin, solo · 3 focus points', points: ['Spot the turn in the spiral', 'Weight forward in cha cha locks', 'Arms finish on the beat'] },
  { id: 'pl-3', initials: 'DS', who: 'Daniel & Sara', meta: 'Ballroom · 4 focus points', points: ['Keep the frame wide in the natural turn', 'Heel lead on the feather step', 'Head left through the pivot', 'Rise later in waltz'] },
  { id: 'pl-4', initials: 'NT', who: 'Nina & Tom', meta: 'Latin · 3 focus points', points: ['Jive kicks from the knee', 'Hold the connection in the fan', 'Samba bounce through the voltas'] },
];

// The coach's to-dos (CP-C-Todo, CP-C-Deleted).
export const DEMO_PLAN_TODO = { initials: 'AL', student: 'Alexandra Lund', sub: 'Alexandra Lund · UK Open in 7 days', answerBy: 'Answer before Tue 19 Jan', points: '4 focus points' };
export const DEMO_DELETED = { initials: 'AL', title: 'Alexandra deleted the UK Open', sub: 'Today · it is gone for Theo too', facts: ['Plan stopped', 'Focus points back to normal'] };

// All students' competitions (CP-C-List).
export const DEMO_COACH_LIST = [
  { month: 'January', rows: [
    { id: 'c1', name: 'UK Open', badge: { day: '19', month: 'Jan' }, meta: 'Alexandra & Theo · 7 days', pill: 'Plan waiting for you', action: true, solid: true },
    { id: 'c2', name: 'UK Open', badge: { day: '19', month: 'Jan' }, meta: 'Priya Raman · 7 days · solo', pill: 'Following her plan', solid: true },
    { id: 'c3', name: 'Northern Star', badge: { day: '30', month: 'Jan' }, meta: 'Chloé Fontaine · 18 days', pill: 'Waiting for her to confirm' },
  ] },
  { month: 'February', rows: [
    { id: 'c4', name: 'Surrey Open', badge: { day: '6', month: 'Feb' }, meta: 'Daniel & Sara · 25 days' },
    { id: 'c5', name: 'Champions of Tomorrow', badge: { day: '20', month: 'Feb' }, meta: 'Nina & Tom · 39 days', pill: 'Tom has no account' },
  ] },
  { month: 'May', rows: [
    { id: 'c6', name: 'Blackpool Dance Festival', badge: { day: '21', month: 'May' }, meta: 'Alexandra & Theo · 129 days', pill: 'Lasts 7 days' },
  ] },
];
export const DEMO_COACH_RESULTS = [
  { id: 'r1', name: 'International Championships', badge: { day: '13', month: 'Oct' }, meta: 'Alexandra & Theo · best 3rd, Final' },
];

// The coach's calendar month with a student competing (CP-C-Calendar).
export const DEMO_COACH_CALENDAR = {
  competitions: [
    { id: 'kwo', name: 'Kent Winter Open', start: '2026-12-12', end: '2026-12-13', badge: { day: '12', month: 'Dec' }, meta: 'Sat 12 – Sun 13 Dec · Daniel & Sara, Priya Raman', students: 2 },
  ],
};

// ─── Progress and lesson ideas (lot 4) ────────────────────────────────────────
// The journey: the stage reached at each competition (y), place shown in a
// final, dot size by the category's size, hollow under 5 couples, a dotted
// line where the level changes. Latin and Ballroom are always apart.
export const STAGES = ['Final', 'Semi', 'Quarter', 'Round 2', 'Round 1'];
export const DEMO_PROGRESS = {
  Latin: {
    figure: { value: '3rd', unit: 'of 24', caption: 'Final at the International Championships' },
    trendFigure: { value: '4', unit: 'months', caption: 'Your jive has been improving' },
    months: [['May', 86], ['Jun', 128], ['Jul', 166], ['Sep', 236], ['Oct', 290]],
    points: [
      { x: 86, stage: 'Round 2', couples: 16 },
      { x: 128, stage: 'Quarter', couples: 22 },
      { x: 166, stage: 'Final', couples: 4, place: '2nd' },
      { x: 236, stage: 'Final', couples: 10, place: '5th' },
      { x: 290, stage: 'Final', couples: 24, place: '3rd' },
    ],
    levelChange: { x: 204, label: 'Rising Star' },
    level: 'Amateur Rising Star',
    markers: { competitions: 2, finals: 2, best: '3rd', of: 24 },
    toSee: 2,
    dances: { strong: ['Rumba'], average: ['Cha Cha', 'Samba', 'Jive'], rising: ['Jive'], strengthen: ['Paso Doble'] },
    competitions: [
      { id: 'international', name: 'International Championships', badge: { day: '13', month: 'Oct' }, meta: 'Oct · 3rd of 24 · Final' },
      { id: 'kent-open', name: 'Kent Open', badge: { day: '5', month: 'Sep' }, meta: 'Sep · 5th of 19 · Final' },
    ],
    total: 5,
  },
  Ballroom: {
    // Same pattern as Latin (best result, where): the sentence's real rules
    // come with spec rule 46.
    figure: { value: '9th', unit: 'of 29', caption: 'Semi-final at the International Championships' },
    trendFigure: { value: '2', unit: 'months', caption: 'Your waltz has been improving' },
    months: [['Sep', 120], ['Oct', 250]],
    points: [
      { x: 120, stage: 'Round 2', couples: 51 },
      { x: 250, stage: 'Semi', couples: 29 },
    ],
    levelChange: null,
    level: 'Amateur',
    markers: { competitions: 2, finals: 0, best: null, of: null },
    toSee: 3,
    dances: { strong: ['Waltz'], average: ['Tango', 'Slow Foxtrot'], rising: ['Waltz'], strengthen: ['Quickstep'] },
    competitions: [
      { id: 'international', name: 'International Championships', badge: { day: '13', month: 'Oct' }, meta: 'Oct · Semi-final' },
    ],
    total: 2,
  },
};

// The coach's view of a couple's progress (CP-C-Progress).
export const DEMO_COACH_PROGRESS = {
  who: 'Daniel & Sara',
  initials: 'DS',
  style: 'Ballroom',
  figure: { value: '2nd', unit: 'of 12', caption: 'Their best result of the season' },
  months: [['May', 86], ['Jun', 128], ['Jul', 166], ['Sep', 236], ['Oct', 290]],
  points: [
    { x: 86, stage: 'Semi', couples: 14 },
    { x: 128, stage: 'Final', couples: 20, place: '4th' },
    { x: 166, stage: 'Final', couples: 12, place: '2nd' },
    { x: 236, stage: 'Semi', couples: 18 },
    { x: 290, stage: 'Quarter', couples: 24 },
  ],
  levelChange: null,
  level: 'Intermediate',
  markers: { competitions: 6, finals: 2, best: '2nd', of: 12 },
  dances: { strong: ['Waltz'], average: ['Tango', 'Viennese Waltz', 'Slow Foxtrot'], rising: [], strengthen: ['Quickstep'] },
  toWatch: 'Overall results going down since September',
  judgeApart: 'Surrey Open, Tango: Ruth Whitcombe placed them 6th, the others 1st or 2nd',
  ideas: { count: 2, from: 'From the Surrey Open marks' },
};

// Lesson ideas (CP-C-Ideas): each from one competition's marks — a finding
// with its figures, the focus points it links to, the idea. Never a trend.
export const DEMO_IDEAS = [
  {
    id: 'idea-1', initials: 'AL', who: 'Alexandra & Theo', from: 'International · Rising Star Latin',
    finding: 'Paso doble was their lowest dance: 4th, against 2nd in rumba. The judges were split: 3 placed them 4th, 2 placed them 5th.',
    linked: ['Stay Left', 'Finish the leg line'],
    idea: 'Dance the paso doble in full at the end of the lesson, as in a final.',
    short: 'Paso doble in full, at the end',
  },
  {
    id: 'idea-2', initials: 'DS', who: 'Daniel & Sara', from: 'Surrey Open · Intermediate Ballroom',
    finding: 'In tango, one judge placed them 6th. The six others placed them 1st or 2nd.',
    linked: ['Head left through the pivot'],
    idea: 'Work on how the tango reads from the edge of the floor: entrance, energy, presentation.',
    short: 'Tango from the edge of the floor',
  },
];

// ─── Stats page widget (17c) ─────────────────────────────────────────────────
export const DEMO_STATS_SUMMARY = {
  scope: 'Latin · with Theo',
  figure: DEMO_PROGRESS.Latin.figure,
  points: DEMO_PROGRESS.Latin.points,
  count: DEMO_PROGRESS.Latin.total,
  finals: 2,
};

// The Stats dashboard's numbers in the 17c mockup (dev preview only).
export const DEMO_STATS_DASHBOARD = {
  readiness: {
    focuses: [
      { focusPointId: 'kb', name: 'Knee Bounce', tier: 'critical', done: 3, target: 3 },
      { focusPointId: 'sl', name: 'Stay Left', tier: 'important', done: 0, target: 2 },
      { focusPointId: 'rc', name: 'Rib Cage Travel', tier: 'important', done: 2, target: 2 },
    ],
  },
  trend: [28, 40, 34, 52, 46, 60, 54, 68, 76, 38].map((minutes, i) => ({ week: `2026-10-${String(5 + i).padStart(2, '0')}`, minutes, sessions: 2, focusPoints: 2 })),
  momentum: { score: 71, band: 'Building', acutePerWeek: 3 },
  streakWeeks: 10,
  weeksTrained: 10,
  trendWeeks: 10,
  dances: [{ name: 'Rumba', sessions: 12 }, { name: 'Cha Cha', sessions: 9 }, { name: 'Samba', sessions: 6 }, { name: 'Jive', sessions: 4 }],
  totalDanceSessions: 31,
  lessonCount: 14,
  lastLesson: null,
};

// ─── Parent of a minor (CP-P-Parent, 16) ─────────────────────────────────────
// Read only: the child's competitions, results and words. The studio sees
// places and rounds only (12 December decisions).
export const DEMO_PARENT = {
  child: 'Mia',
  initials: 'ML',
  style: 'Latin',
  coach: 'Marius',
  countdown: { days: 12, caption: 'to the UK Open' },
  upcoming: [
    { id: 'uk-open', name: 'UK Open', badge: { day: '19', month: 'Jan' }, meta: 'Tue 19 Jan · Junior Latin, solo', confirmed: true },
    { id: 'blackpool', name: 'Blackpool Dance Festival', badge: { day: '21', month: 'May' }, meta: 'Winter Gardens · Junior Latin' },
  ],
  results: [
    { id: 'international', name: 'International Championships', badge: { day: '13', month: 'Oct' }, meta: 'Junior Latin · Semi-final', place: '9th' },
    { id: 'kent-open', name: 'Kent Open', badge: { day: '5', month: 'Sep' }, meta: 'Junior Latin · Round 1', place: '22nd', words: 'I was nervous.' },
  ],
};
