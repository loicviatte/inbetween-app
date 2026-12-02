// Pure core of the mic-import tmp/ sweep — no imports, no expo, no globals.
//
// The 4.7 GB leak (see localRecordingAutoSync.ts' tmp/ note) was fixed in
// 1.8.3 by switching to the new File API, but the coach's app kept growing at
// exactly the rate of his imports: the sweep was silently doing nothing. Every
// step of it could fail quietly — the tmp/ path derivation could return null,
// the directory listing could throw, a file's modificationTime could come back
// null — and each one is swallowed so the sweep "succeeds" having freed zero
// bytes.
//
// So the logic lives here, behind a tiny filesystem port: it can be stress
// tested against every one of those failures (scripts/tmpPurge.stress.test.mjs),
// and it reports what it actually did so we can see it from the server instead
// of asking the coach to read his Settings app.

export type PurgeEntry = {
  /** Full file:// URI — taken from the platform entry, never rebuilt from the
   * name (a name with a space or a `#` would produce a broken URI). */
  uri: string;
  name: string;
  isFile: boolean;
};

/** Every call may be sync or async, and may throw — the core handles both. */
export type PurgeFs = {
  exists(dirUri: string): boolean | Promise<boolean>;
  list(dirUri: string): PurgeEntry[] | Promise<PurgeEntry[]>;
  /** Milliseconds since epoch, or null when it can't be read. */
  modifiedAt(fileUri: string): number | null | Promise<number | null>;
  /** Bytes, or null when it can't be read. */
  size(fileUri: string): number | null | Promise<number | null>;
  /** True when the file is gone afterwards. */
  remove(fileUri: string): boolean | Promise<boolean>;
};

export type PurgeReport = {
  /** The tmp/ directory we settled on, null when none of the candidates exist. */
  tmp: string | null;
  /** Which derivation produced it: 'cache' | 'doc' | 'given' | 'none'. */
  from: string;
  /** Files looked at across the import subdir and the tmp root. */
  scanned: number;
  deleted: number;
  /** Delete attempted and the file was still there (or threw). */
  failed: number;
  /** Bytes freed, counting only files we confirmed gone. */
  bytes: number;
  /** Bytes still sitting in tmp/ afterwards (import subdir + root, one level
   * deep). Non-zero here is the signal that something else is eating the disk. */
  left: number;
  /** A port threw where it shouldn't have — the sweep kept going. */
  errors: number;
};

export type PurgeOptions = {
  /** Name of the native module's staging subdir, with trailing slash. */
  subdir: string;
  /** Files younger than this are left alone (an import may be in flight). */
  staleMs: number;
  nowMs: number;
  /** Safety valve so a pathological directory can't lock the JS thread. */
  maxEntriesPerDir?: number;
};

const DEFAULT_MAX_ENTRIES = 5000;

/**
 * Derive the app container's tmp/ from a directory expo does expose.
 *
 * Both candidates are absolute `file://` URIs inside the same container, so
 * cutting at the first `/Library/` or `/Documents/` segment yields the
 * container root. Cutting at the segment (rather than requiring the URI to END
 * with `Library/Caches/`) is what makes this survive a scoped cache directory
 * such as `.../Library/Caches/ExponentExperienceData/<app>/`, which is the most
 * likely reason the 1.8.3 sweep found nothing to do.
 */
export function tmpCandidates(cacheUri?: string | null, documentUri?: string | null): Array<{ uri: string; from: string }> {
  const out: Array<{ uri: string; from: string }> = [];
  const push = (uri: string, from: string) => {
    if (!out.some((c) => c.uri === uri)) out.push({ uri, from });
  };

  for (const [uri, label] of [[cacheUri, 'cache'], [documentUri, 'doc']] as const) {
    if (typeof uri !== 'string' || !uri.startsWith('file://')) continue;
    for (const marker of ['/Library/', '/Documents/']) {
      const at = uri.indexOf(marker);
      if (at > 'file://'.length) {
        push(`${uri.slice(0, at)}/tmp/`, label);
        break;
      }
    }
  }
  return out;
}

/** First candidate that exists on disk. Never throws. */
export async function pickTmpDir(
  candidates: Array<{ uri: string; from: string }>,
  exists: PurgeFs['exists'],
): Promise<{ uri: string; from: string } | null> {
  for (const candidate of candidates) {
    try {
      if (await exists(candidate.uri)) return candidate;
    } catch {
      // Treat an unreadable candidate as absent and try the next one.
    }
  }
  return null;
}

/**
 * Last path segment of a file:// URI, percent-decoded.
 *
 * This is how an entry gets its name: expo-file-system 19's `File` has a `uri`
 * but no `name`, so reading `entry.name` yields undefined — and `undefined
 * .toLowerCase()` is what threw the 1.8.3 sweep out of the tmp root on its
 * first entry, before it could delete a single megabyte.
 */
export function uriBasename(uri: string): string {
  if (typeof uri !== 'string') return '';
  const path = uri.split(/[?#]/)[0];
  const last = path.split('/').filter(Boolean).pop() ?? '';
  try {
    return decodeURIComponent(last);
  } catch {
    // A lone '%' is not valid percent-encoding — keep the raw segment.
    return last;
  }
}

/**
 * Does this file in the tmp ROOT belong to us?
 *
 * The root is shared with iOS and any library that writes a temp file, so we
 * only ever touch the two shapes we create: the transcoder's `<uuid>.m4a`, and
 * a stray `DJI_*.WAV` that landed outside the staging subdir. Anything else is
 * counted toward `left` and left alone.
 */
export function isOursInRoot(name: string): boolean {
  const lower = name.toLowerCase();
  if (lower.endsWith('.m4a')) return true;
  return lower.startsWith('dji_') && (lower.endsWith('.wav') || lower.endsWith('.wav.part'));
}

type SweepTotals = Pick<PurgeReport, 'scanned' | 'deleted' | 'failed' | 'bytes' | 'left' | 'errors'>;

async function sweepDir(
  fs: PurgeFs,
  dirUri: string,
  ours: (name: string) => boolean,
  /** In our own subdir an unreadable timestamp must not save the file: that is
   * precisely how a leak hides. In the shared root it must — we'd rather keep
   * a stranger's file than delete it. */
  deleteWhenAgeUnknown: boolean,
  opts: PurgeOptions,
  totals: SweepTotals,
): Promise<void> {
  let entries: PurgeEntry[];
  try {
    if (!(await fs.exists(dirUri))) return;
    entries = (await fs.list(dirUri)) ?? [];
  } catch {
    totals.errors += 1;
    return;
  }

  const limit = opts.maxEntriesPerDir ?? DEFAULT_MAX_ENTRIES;
  let seen = 0;

  for (const entry of entries) {
    if (seen >= limit) {
      totals.errors += 1;
      return;
    }
    if (!entry || !entry.isFile || typeof entry.uri !== 'string') continue;
    seen += 1;
    totals.scanned += 1;

    let bytes = 0;
    try {
      bytes = (await fs.size(entry.uri)) ?? 0;
    } catch {
      totals.errors += 1;
    }

    if (!ours(entry.name ?? '')) {
      totals.left += bytes;
      continue;
    }

    let age: number | null = null;
    try {
      const mtime = await fs.modifiedAt(entry.uri);
      age = typeof mtime === 'number' && Number.isFinite(mtime) ? opts.nowMs - mtime : null;
    } catch {
      totals.errors += 1;
    }

    const tooYoung = age !== null && age < opts.staleMs;
    const blind = age === null && !deleteWhenAgeUnknown;
    if (tooYoung || blind) {
      totals.left += bytes;
      continue;
    }

    let gone = false;
    try {
      gone = (await fs.remove(entry.uri)) === true;
    } catch {
      totals.errors += 1;
    }

    if (gone) {
      totals.deleted += 1;
      totals.bytes += bytes;
    } else {
      totals.failed += 1;
      totals.left += bytes;
    }
  }
}

/**
 * Sweep the mic-import leftovers out of the container's tmp/.
 *
 * Deletes everything stale in the native module's staging subdir (it is ours
 * end to end: the WAV's original still lives on the mic and the m4a is already
 * in Supabase Storage), plus our own transcoder output in the tmp root. Never
 * throws — the caller gets a report instead.
 */
export async function purgeTmpImports(
  fs: PurgeFs,
  candidates: Array<{ uri: string; from: string }>,
  opts: PurgeOptions,
): Promise<PurgeReport> {
  const totals: SweepTotals = { scanned: 0, deleted: 0, failed: 0, bytes: 0, left: 0, errors: 0 };
  const picked = await pickTmpDir(candidates, fs.exists);
  if (!picked) {
    return { tmp: null, from: 'none', ...totals };
  }

  await sweepDir(fs, `${picked.uri}${opts.subdir}`, () => true, true, opts, totals);
  await sweepDir(fs, picked.uri, isOursInRoot, false, opts, totals);

  return { tmp: picked.uri, from: picked.from, ...totals };
}

/**
 * One short line for the telemetry row — `screen_name` is a text column and
 * this has to stay readable in a SQL result. Bytes become whole megabytes.
 */
export function formatPurgeReport(r: PurgeReport): string {
  const mb = (n: number) => Math.round(n / 1048576);
  return [
    `src=${r.from}`,
    `scan=${r.scanned}`,
    `del=${r.deleted}`,
    `fail=${r.failed}`,
    `freed=${mb(r.bytes)}mb`,
    `left=${mb(r.left)}mb`,
    `err=${r.errors}`,
  ].join(' ');
}
