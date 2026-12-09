// Text rules and output clean-up every focus point obeys, wherever it is
// written: yoda-extract (the lesson's points) and yoda-score (the bonus points
// written in full one session before the base is done). Moved here unchanged
// from yoda-extract so both prompts read the same words.

export const NO_HYPHEN_RULE = `

## CRITICAL STYLE RULE — NO HYPHENS
Never use hyphens, en dashes, or em dashes in any string value. Do not use "-", "–", or "—" anywhere — not in titles, subtitles, context, drills, class_summary, notes, reasoning, or any other text field. Replace with a space, a comma, or rephrase. Applies to every text field inside the JSON.`

export function stripHyphens(str: string): string {
  if (!str) return str
  return String(str)
    .replace(/[\u2010-\u2015\u2212\-]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ ([.,;:!?])/g, '$1')
    .trim()
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Recursively walk a parsed JSON object and strip hyphens from every string,
// except UUID values and any key ending in _id (to protect primary keys).
export function sanitizeStrings<T>(value: T, parentKey?: string): T {
  if (typeof value === 'string') {
    if (UUID_RE.test(value)) return value as unknown as T
    if (parentKey && /_id$|^id$/.test(parentKey)) return value as unknown as T
    return stripHyphens(value) as unknown as T
  }
  if (Array.isArray(value)) return value.map((v) => sanitizeStrings(v, parentKey)) as unknown as T
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = sanitizeStrings(v, k)
    }
    return out as unknown as T
  }
  return value
}

// Hard cap drill length to a gym-prescription style. We keep the first
// imperative sentence and at most one short reps/counts line. Anything
// beyond that is the model relapsing into explanation mode and we strip
// it before persisting. The display layer also chunks by newline.
export function trimDrill(raw: unknown): string | null {
  if (typeof raw !== 'string') return raw as null
  const cleaned = raw.replace(/\r/g, '').trim()
  if (!cleaned) return null
  // Split on existing line breaks first, then on sentence boundaries.
  const lines = cleaned
    .split(/\n+/)
    .flatMap((l) => l.split(/(?<=[.!?])\s+/))
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length === 0) return null
  const first = lines[0].slice(0, 140)
  // Pick a short trailing line that looks like reps / counts / time.
  const repsRegex = /^\d|reps?\b|sets?\b|seconds?\b|sec\b|minutes?\b|min\b|each (side|leg|arm)|hold/i
  const reps = lines.slice(1).find((l) => l.length <= 40 && repsRegex.test(l))
  return reps ? `${first}\n${reps}` : first
}

// Walk the extracted JSON and apply trimDrill to every "drill" field.
export function trimAllDrills(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(trimAllDrills)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = k === 'drill' ? trimDrill(v) : trimAllDrills(v)
    }
    return out
  }
  return value
}

// The field rules every focus point obeys — title length, subtitle length,
// drill shape, category. Held in one constant because two prompts need them:
// the main extraction below, and the couple second look, which produced a
// 64 character title the first time it ran without them.
export const FOCUS_POINT_FIELD_RULES = `## FOR EACH FOCUS POINT

### title
- 1 to 2 words maximum
- HARD LENGTH LIMIT: maximum 24 characters (it must fit 2 lines on a phone card)
- A mental tag the student can instantly recall
- Must not be ambiguous or plurivocal
- No hyphens
- Examples: "Hips Settle", "Back Connection", "Go Extreme"

### subtitle
- One short actionable instruction
- HARD LENGTH LIMIT: maximum 90 characters (it must fit 2 short lines on a phone card). One sentence, no list.
- Must be fully understandable without reading the context
- No hyphens
- Examples: "Hip settles on every weight transfer", "Connect through your back, not your shoulders", "Push movement to its limit, medium is not enough"

### context
- Written in second person ("you", "your") as if speaking directly to the student
- Explains the root cause, not the symptoms
- Symptoms can be mentioned to illustrate, but the focus must be on why the problem exists
- No hyphens

### dance
- Array of dance names this focus point applies to, based only on what the coach explicitly mentioned
- Use ONLY these exact spellings: "Cha Cha", "Samba", "Rumba", "Paso Doble", "Jive", "Waltz", "Tango", "Viennese Waltz", "Foxtrot", "Quickstep"
- Example: ["Rumba", "Cha Cha", "Samba"]

### drill
- A short, gym style exercise prescription the student can do alone. Think
  of how a strength coach writes a workout, NOT how a teacher explains a
  concept. All the explanation already lives in the "context" field, so do
  not repeat it here.
- HARD LENGTH LIMIT: maximum 25 words total in the drill field. If the
  coach's explicit instruction is longer than that, distill it to the
  bare action and reps. Long drills are a bug, not a feature.
- Format: ONE short imperative sentence (the action), optionally followed
  by a single line of reps or counts in this exact form: "3 sets of 8" or
  "30 seconds" or "10 reps each side". Never produce 3+ sentences. Never
  produce paragraphs. Never re-explain why.
- Based strictly on what the coach said explicitly. Do not invent a drill
  if the coach did not give one. Do not reformulate the correction as a
  drill.
- null if the coach gave no explicit exercise.

Good drill examples (target style):
  "Slow side step with weight transfer. 3 sets of 8."
  "Hip drop on the 4 count, walking pattern. 30 seconds."
  "Stand on one leg with arm frame held. Hold 20 seconds each side."

Bad drill examples (do NOT do this):
  Anything 3+ sentences. Anything that explains the concept. Anything
  with bullet points listing common mistakes. Anything starting with
  "First, ... Then, ... Finally, ...".

### category
Classify this focus point into exactly one of these five categories:
- "Stability" — balance, posture, frame, hold, weight distribution, hip position, grounding
- "Technicality" — footwork, steps, rotation, timing, lead/follow, CBM, alignment, rise/fall, swing/sway
- "Strength" — power, drive, energy, speed, force, endurance, push/pull
- "Creativity" — expression, artistry, performance, character, style, interpretation, emotion, presentation
- "Musicality" — rhythm, beat, tempo, phrasing, accent, musical interpretation, syncopation

Pick the best fit. Every focus point must have a category.

### Other fields
- timestamp: MM:SS when first addressed (from paragraph timestamps)
- mention_count: how many times this was addressed across the full lesson
- explicit_priority: true if coach used words like "most important", "above all", "focus on this", "before anything else"`
