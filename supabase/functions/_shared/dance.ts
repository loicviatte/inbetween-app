// The ten dances, spelled the way the app spells them (src/utils/danceCategory.js
// and the readiness RPC compare on these exact strings). Anything that reaches a
// focus point or a style decision goes through here first.
//
// class_inputs.dance is TEXT (one dance, or a comma list on logged lessons);
// focus_points.dance is text[]; the model answers arrays of free strings
// ("Cha-cha", "cha cha cha", "Paso", "Slow Foxtrot"). Before this, a string was
// read as an array (crash on .some) and a "Cha-cha" focus counted as Ballroom.

export const LATIN_DANCES = ['Cha Cha', 'Samba', 'Rumba', 'Paso Doble', 'Jive'] as const
export const BALLROOM_DANCES = ['Waltz', 'Tango', 'Viennese Waltz', 'Foxtrot', 'Quickstep'] as const
export const ALL_DANCES: readonly string[] = [...LATIN_DANCES, ...BALLROOM_DANCES]

const KEY_TO_DANCE: Record<string, string> = {
  chacha: 'Cha Cha',
  chachacha: 'Cha Cha',
  samba: 'Samba',
  rumba: 'Rumba',
  pasodoble: 'Paso Doble',
  paso: 'Paso Doble',
  jive: 'Jive',
  waltz: 'Waltz',
  slowwaltz: 'Waltz',
  englishwaltz: 'Waltz',
  tango: 'Tango',
  viennesewaltz: 'Viennese Waltz',
  viennese: 'Viennese Waltz',
  vienneswaltz: 'Viennese Waltz',
  foxtrot: 'Foxtrot',
  slowfoxtrot: 'Foxtrot',
  slowfox: 'Foxtrot',
  quickstep: 'Quickstep',
}

function keyOf(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z]+/g, '')
}

/** The app's spelling of a dance, or null when it is none of the ten. */
export function canonicalDance(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  return KEY_TO_DANCE[keyOf(raw)] ?? null
}

/**
 * Any dance value (TEXT, comma list, array, null) → the app's spellings,
 * deduplicated, order kept. Unknown names are dropped unless keepUnknown
 * (then kept trimmed, as they were).
 */
export function toDanceList(raw: unknown, opts: { keepUnknown?: boolean } = {}): string[] {
  let items: unknown[]
  if (Array.isArray(raw)) items = raw
  else if (typeof raw === 'string') items = raw.split(',')
  else return []
  const out: string[] = []
  for (const it of items) {
    if (typeof it !== 'string' || !it.trim()) continue
    const c = canonicalDance(it) ?? (opts.keepUnknown ? it.trim() : null)
    if (c && !out.includes(c)) out.push(c)
  }
  return out
}

export function isLatinDance(name: unknown): boolean {
  const c = canonicalDance(name)
  return !!c && (LATIN_DANCES as readonly string[]).includes(c)
}

/** Normalise every "dance" array in an extraction (students' focus and other
 *  points, shared points), in place. Unknown names are dropped: an empty list
 *  then falls back to the lesson's dance / the coach's style at scoring. */
// deno-lint-ignore no-explicit-any
export function normalizeExtractionDances(parsed: any): void {
  if (!parsed || typeof parsed !== 'object') return
  // deno-lint-ignore no-explicit-any
  const fix = (list: any) => {
    if (!Array.isArray(list)) return
    for (const p of list) {
      if (p && typeof p === 'object' && 'dance' in p) p.dance = toDanceList(p.dance)
    }
  }
  for (const st of Array.isArray(parsed.students) ? parsed.students : []) {
    fix(st?.focus_points)
    fix(st?.other_focus_points)
  }
  fix(parsed.shared_focus_points)
}
