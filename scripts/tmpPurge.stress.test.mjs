// Stress tests for the mic-import tmp/ sweep (src/services/tmpPurgeCore.ts).
//
// Run with:  bash scripts/run-tmp-purge-tests.sh
//
// The sweep shipped in 1.8.3 freed nothing on a real phone and said nothing
// about it, because every step of it fails quietly. These tests drive the core
// through each of those failures — unreadable timestamps, a listing that
// throws, a delete that lies about succeeding, a scoped cache directory — and
// assert the two things that matter: it never throws, and it never touches a
// file that isn't ours.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  tmpCandidates,
  pickTmpDir,
  isOursInRoot,
  uriBasename,
  purgeTmpImports,
  formatPurgeReport,
} from '../.test-build/tmpPurgeCore.js';

const SUBDIR = 'inbetween-dji-import/';
const HOUR = 3600_000;
const NOW = 1_764_000_000_000;
const OPTS = { subdir: SUBDIR, staleMs: 2 * HOUR, nowMs: NOW };

const CONTAINER = 'file:///var/mobile/Containers/Data/Application/ABC-123';
const TMP = `${CONTAINER}/tmp/`;

/** A fake filesystem. `files` maps dirUri → entries; failures are injectable. */
function makeFs(files, fail = {}) {
  const removed = [];
  const dirs = new Map(Object.entries(files));
  return {
    removed,
    fs: {
      exists(dir) {
        if (fail.exists) throw new Error('exists blew up');
        return dirs.has(dir);
      },
      list(dir) {
        if (fail.list) throw new Error('list blew up');
        return (dirs.get(dir) ?? []).map((f) => ({
          uri: `${dir}${f.name}`,
          name: f.name,
          isFile: f.isDir !== true,
        }));
      },
      modifiedAt(uri) {
        if (fail.modifiedAt) throw new Error('mtime blew up');
        const f = find(dirs, uri);
        return f?.mtime ?? null;
      },
      size(uri) {
        if (fail.size) throw new Error('size blew up');
        const f = find(dirs, uri);
        return f?.size ?? null;
      },
      remove(uri) {
        if (fail.remove) throw new Error('remove blew up');
        if (fail.removeReturnsFalse) return false;
        removed.push(uri);
        return true;
      },
    },
  };
}

function find(dirs, uri) {
  for (const [dir, entries] of dirs) {
    for (const f of entries) if (`${dir}${f.name}` === uri) return f;
  }
  return null;
}

const old = (name, size) => ({ name, size, mtime: NOW - 48 * HOUR });
const fresh = (name, size) => ({ name, size, mtime: NOW - 60_000 });
const noTime = (name, size) => ({ name, size, mtime: null });

// ─── tmp/ derivation ────────────────────────────────────────────────────────

test('derives tmp/ from a plain cache directory', () => {
  const c = tmpCandidates(`${CONTAINER}/Library/Caches/`, null);
  assert.deepEqual(c, [{ uri: TMP, from: 'cache' }]);
});

test('derives tmp/ from a SCOPED cache directory (the 1.8.3 blind spot)', () => {
  // `endsWith('Library/Caches/')` returns null here, which is the most likely
  // reason the shipped sweep found nothing to do.
  const scoped = `${CONTAINER}/Library/Caches/ExponentExperienceData/%40anonymous%2Finbetween/`;
  assert.deepEqual(tmpCandidates(scoped, null), [{ uri: TMP, from: 'cache' }]);
});

test('falls back to the document directory when the cache one is unusable', () => {
  const c = tmpCandidates(null, `${CONTAINER}/Documents/`);
  assert.deepEqual(c, [{ uri: TMP, from: 'doc' }]);
});

test('dedupes two directories that resolve to the same container', () => {
  const c = tmpCandidates(`${CONTAINER}/Library/Caches/`, `${CONTAINER}/Documents/`);
  assert.equal(c.length, 1);
  assert.equal(c[0].uri, TMP);
});

test('keeps both candidates when the containers differ', () => {
  const other = 'file:///var/mobile/Containers/Data/Application/ZZZ-999';
  const c = tmpCandidates(`${CONTAINER}/Library/Caches/`, `${other}/Documents/`);
  assert.deepEqual(c.map((x) => x.from), ['cache', 'doc']);
});

test('yields nothing for null, empty, non-file and marker-less paths', () => {
  assert.deepEqual(tmpCandidates(null, undefined), []);
  assert.deepEqual(tmpCandidates('', ''), []);
  assert.deepEqual(tmpCandidates('content://media/external/file', null), []);
  assert.deepEqual(tmpCandidates('file:///var/data/elsewhere/', null), []);
  assert.deepEqual(tmpCandidates('file:///Library/Caches/', null), [], 'no container root');
  assert.deepEqual(tmpCandidates(42, {}), []);
});

test('picks the first candidate that exists, and survives one that throws', async () => {
  const seen = [];
  const exists = (uri) => {
    seen.push(uri);
    if (uri.includes('ZZZ')) throw new Error('nope');
    return uri === TMP;
  };
  const picked = await pickTmpDir(
    [{ uri: 'file:///var/.../ZZZ/tmp/', from: 'cache' }, { uri: TMP, from: 'doc' }],
    exists,
  );
  assert.deepEqual(picked, { uri: TMP, from: 'doc' });
  assert.equal(seen.length, 2);
});

test('returns null when no candidate exists', async () => {
  assert.equal(await pickTmpDir([{ uri: TMP, from: 'cache' }], () => false), null);
  assert.equal(await pickTmpDir([], () => true), null);
});

// ─── what counts as ours in the shared tmp root ─────────────────────────────

test('only our own shapes are ours in the tmp root', () => {
  for (const name of ['A1B2.m4a', 'a1b2.M4A', 'DJI_14_20261127_035228.WAV', 'dji_14.wav.part']) {
    assert.equal(isOursInRoot(name), true, name);
  }
  for (const name of ['CFNetworkDownload_x.tmp', 'snapshot.png', 'other.wav', 'notes.txt', '']) {
    assert.equal(isOursInRoot(name), false, name);
  }
});

// ─── naming: where the 1.8.3 sweep actually died ────────────────────────────

test('a name is read from the URI, since expo File has no .name', () => {
  const base = `${TMP}${SUBDIR}`;
  assert.equal(uriBasename(`${base}DJI_14_20261127_035228.WAV`), 'DJI_14_20261127_035228.WAV');
  assert.equal(uriBasename(`${base}my%20mic%20file.wav`), 'my mic file.wav');
  assert.equal(uriBasename(`${base}100%.m4a`), '100%.m4a', 'invalid escape keeps the raw segment');
  assert.equal(uriBasename(`${TMP}sub/`), 'sub', 'trailing slash');
  assert.equal(uriBasename(TMP), 'tmp');
  assert.equal(uriBasename(''), '');
  assert.equal(uriBasename(undefined), '');
  assert.equal(uriBasename(`${base}a.m4a?x=1#y`), 'a.m4a');
});

test('a never-ours name cannot be smuggled past the root filter', () => {
  // The root filter runs on the decoded name, so an encoded extension must
  // still be judged on what it decodes to.
  assert.equal(isOursInRoot(uriBasename(`${TMP}evil%2Em4a`)), true);
  assert.equal(isOursInRoot(uriBasename(`${TMP}photo.m4a.png`)), false);
  assert.equal(isOursInRoot(uriBasename(`${TMP}DJI_x.wav.tmp`)), false);
});

// ─── the happy path ─────────────────────────────────────────────────────────

test('frees the staging subdir and our m4a, and leaves everything else', async () => {
  const { fs, removed } = makeFs({
    [TMP]: [
      old('UUID-1.m4a', 50 * 1048576),
      old('CFNetworkDownload_a.tmp', 7 * 1048576),
      fresh('UUID-2.m4a', 9 * 1048576),
    ],
    [`${TMP}${SUBDIR}`]: [
      old('DJI_14_1.WAV', 500 * 1048576),
      old('DJI_14_2.WAV', 500 * 1048576),
      fresh('DJI_15_1.WAV', 300 * 1048576),
    ],
  });

  const r = await purgeTmpImports(fs, [{ uri: TMP, from: 'cache' }], OPTS);

  assert.equal(r.tmp, TMP);
  assert.equal(r.from, 'cache');
  assert.equal(r.scanned, 6);
  assert.equal(r.deleted, 3);
  assert.equal(r.failed, 0);
  assert.equal(r.errors, 0);
  assert.equal(r.bytes, 1050 * 1048576);
  assert.equal(r.left, (7 + 9 + 300) * 1048576, 'stranger + fresh files are accounted, not deleted');
  assert.deepEqual(removed.map((u) => u.split('/').pop()).sort(), ['DJI_14_1.WAV', 'DJI_14_2.WAV', 'UUID-1.m4a']);
});

test('reports nothing to do when tmp/ cannot be found at all', async () => {
  const { fs, removed } = makeFs({});
  const r = await purgeTmpImports(fs, [{ uri: TMP, from: 'cache' }], OPTS);
  assert.deepEqual(r, { tmp: null, from: 'none', scanned: 0, deleted: 0, failed: 0, bytes: 0, left: 0, errors: 0 });
  assert.deepEqual(removed, []);
});

test('sweeps the root even when the staging subdir is gone', async () => {
  const { fs, removed } = makeFs({ [TMP]: [old('UUID-1.m4a', 1048576)] });
  const r = await purgeTmpImports(fs, [{ uri: TMP, from: 'cache' }], OPTS);
  assert.equal(r.deleted, 1);
  assert.equal(r.errors, 0);
  assert.equal(removed.length, 1);
});

// ─── every quiet failure, one at a time ─────────────────────────────────────

test('an unreadable timestamp does NOT save a file in our own subdir', async () => {
  // This is the leak-hiding case: skip-when-unknown means a phone whose
  // modificationTime throws keeps every WAV forever and reports success.
  const { fs, removed } = makeFs({
    [`${TMP}${SUBDIR}`]: [noTime('DJI_14_1.WAV', 800 * 1048576)],
    [TMP]: [],
  });
  const r = await purgeTmpImports(fs, [{ uri: TMP, from: 'cache' }], OPTS);
  assert.equal(r.deleted, 1);
  assert.equal(r.bytes, 800 * 1048576);
  assert.equal(removed.length, 1);
});

test('an unreadable timestamp DOES save a file in the shared root', async () => {
  const { fs, removed } = makeFs({ [TMP]: [noTime('UUID-1.m4a', 4 * 1048576)] });
  const r = await purgeTmpImports(fs, [{ uri: TMP, from: 'cache' }], OPTS);
  assert.equal(r.deleted, 0);
  assert.equal(r.left, 4 * 1048576);
  assert.deepEqual(removed, []);
});

test('modifiedAt throwing is counted and still frees our subdir', async () => {
  const { fs, removed } = makeFs(
    { [`${TMP}${SUBDIR}`]: [old('DJI_14_1.WAV', 1048576)], [TMP]: [old('UUID.m4a', 1048576)] },
    { modifiedAt: true },
  );
  const r = await purgeTmpImports(fs, [{ uri: TMP, from: 'cache' }], OPTS);
  assert.equal(r.errors, 2, 'one per file');
  assert.equal(r.deleted, 1, 'subdir only — the root stays conservative');
  assert.equal(removed.length, 1);
});

test('a listing that throws is reported, never thrown', async () => {
  const { fs } = makeFs({ [TMP]: [], [`${TMP}${SUBDIR}`]: [] }, { list: true });
  const r = await purgeTmpImports(fs, [{ uri: TMP, from: 'cache' }], OPTS);
  assert.equal(r.errors, 2);
  assert.equal(r.deleted, 0);
});

test('size throwing still deletes, it just cannot count the bytes', async () => {
  const { fs, removed } = makeFs({ [`${TMP}${SUBDIR}`]: [old('DJI_14_1.WAV', 1048576)], [TMP]: [] }, { size: true });
  const r = await purgeTmpImports(fs, [{ uri: TMP, from: 'cache' }], OPTS);
  assert.equal(r.deleted, 1);
  assert.equal(r.bytes, 0);
  assert.equal(r.errors, 1);
  assert.equal(removed.length, 1);
});

test('a delete that quietly fails is counted as failed, not deleted', async () => {
  const { fs } = makeFs(
    { [`${TMP}${SUBDIR}`]: [old('DJI_14_1.WAV', 700 * 1048576)], [TMP]: [] },
    { removeReturnsFalse: true },
  );
  const r = await purgeTmpImports(fs, [{ uri: TMP, from: 'cache' }], OPTS);
  assert.equal(r.deleted, 0);
  assert.equal(r.failed, 1);
  assert.equal(r.bytes, 0);
  assert.equal(r.left, 700 * 1048576, 'the bytes are still on the phone, so they are reported as left');
});

test('a delete that throws is counted as both an error and a failure', async () => {
  const { fs } = makeFs({ [`${TMP}${SUBDIR}`]: [old('DJI_14_1.WAV', 1048576)], [TMP]: [] }, { remove: true });
  const r = await purgeTmpImports(fs, [{ uri: TMP, from: 'cache' }], OPTS);
  assert.equal(r.failed, 1);
  assert.equal(r.errors, 1);
});

test('exists throwing everywhere ends in a clean "nothing found"', async () => {
  const { fs } = makeFs({ [TMP]: [old('UUID.m4a', 1048576)] }, { exists: true });
  const r = await purgeTmpImports(fs, [{ uri: TMP, from: 'cache' }], OPTS);
  assert.equal(r.tmp, null);
  assert.equal(r.from, 'none');
});

test('directories and malformed entries in the listing are ignored', async () => {
  const fs = {
    exists: (d) => d === TMP,
    list: () => [
      { uri: `${TMP}sub/`, name: 'sub', isFile: false },
      null,
      { name: 'no-uri.m4a', isFile: true },
      { uri: 42, name: 'bad-uri.m4a', isFile: true },
    ],
    modifiedAt: () => NOW - 48 * HOUR,
    size: () => 1048576,
    remove: () => true,
  };
  const r = await purgeTmpImports(fs, [{ uri: TMP, from: 'cache' }], OPTS);
  assert.equal(r.scanned, 0);
  assert.equal(r.deleted, 0);
  assert.equal(r.errors, 0);
});

test('a pathological directory is capped instead of locking the thread', async () => {
  const many = Array.from({ length: 4000 }, (_, i) => old(`DJI_${i}.WAV`, 1024));
  const { fs } = makeFs({ [`${TMP}${SUBDIR}`]: many, [TMP]: [] });
  const r = await purgeTmpImports(fs, [{ uri: TMP, from: 'cache' }], { ...OPTS, maxEntriesPerDir: 100 });
  assert.equal(r.scanned, 100);
  assert.equal(r.deleted, 100);
  assert.equal(r.errors, 1, 'the cap is reported so we know the sweep was cut short');
});

test('works the same when every port is async', async () => {
  const { fs, removed } = makeFs({ [`${TMP}${SUBDIR}`]: [old('DJI_14_1.WAV', 1048576)], [TMP]: [] });
  const async_ = Object.fromEntries(
    Object.entries(fs).map(([k, fn]) => [k, async (...a) => fn(...a)]),
  );
  const r = await purgeTmpImports(async_, [{ uri: TMP, from: 'cache' }], OPTS);
  assert.equal(r.deleted, 1);
  assert.equal(removed.length, 1);
});

test('a port that rejects is handled like one that throws', async () => {
  const fs = {
    exists: async (d) => d === TMP,
    list: async () => [{ uri: `${TMP}UUID.m4a`, name: 'UUID.m4a', isFile: true }],
    modifiedAt: async () => { throw new Error('async boom'); },
    size: async () => { throw new Error('async boom'); },
    remove: async () => { throw new Error('async boom'); },
  };
  const r = await purgeTmpImports(fs, [{ uri: TMP, from: 'cache' }], OPTS);
  assert.ok(r.errors >= 2);
  assert.equal(r.deleted, 0);
});

// ─── the boundary that decides whether a live import survives ───────────────

test('staleness is exclusive at the boundary — a file exactly at the cutoff goes', async () => {
  const at = { name: 'DJI_a.WAV', size: 10, mtime: NOW - 2 * HOUR };
  const justUnder = { name: 'DJI_b.WAV', size: 10, mtime: NOW - 2 * HOUR + 1 };
  const { fs, removed } = makeFs({ [`${TMP}${SUBDIR}`]: [at, justUnder], [TMP]: [] });
  const r = await purgeTmpImports(fs, [{ uri: TMP, from: 'cache' }], OPTS);
  assert.equal(r.deleted, 1);
  assert.deepEqual(removed.map((u) => u.split('/').pop()), ['DJI_a.WAV']);
});

test('a file dated in the future is never deleted', async () => {
  // A mic with a wrong clock, or a container restored from a backup.
  const { fs, removed } = makeFs({
    [`${TMP}${SUBDIR}`]: [{ name: 'DJI_a.WAV', size: 10, mtime: NOW + 10 * 24 * HOUR }],
    [TMP]: [],
  });
  const r = await purgeTmpImports(fs, [{ uri: TMP, from: 'cache' }], OPTS);
  assert.equal(r.deleted, 0);
  assert.deepEqual(removed, []);
});

// ─── fuzz: the invariants must hold whatever the phone does ─────────────────

test('fuzz — never throws, never touches a file that is not ours', async () => {
  let seed = 20261202;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
  const strangers = ['CFNetworkDownload_1.tmp', 'snapshot.png', 'other.wav', 'x.sqlite'];

  for (let round = 0; round < 300; round += 1) {
    const mk = (n) => Array.from({ length: n }, () => {
      const name = pick([...strangers, 'UUID-x.m4a', 'DJI_1.WAV', 'DJI_1.wav.part', 'README']);
      return {
        name,
        size: Math.floor(rnd() * 2 ** 31),
        mtime: pick([NOW - 48 * HOUR, NOW - 60_000, null, NOW + HOUR, Number.NaN, 0]),
      };
    });

    const dirs = {};
    if (rnd() > 0.1) dirs[TMP] = mk(Math.floor(rnd() * 12));
    if (rnd() > 0.2) dirs[`${TMP}${SUBDIR}`] = mk(Math.floor(rnd() * 12));

    const flaky = {
      list: rnd() > 0.9,
      size: rnd() > 0.9,
      modifiedAt: rnd() > 0.9,
      remove: rnd() > 0.9,
      removeReturnsFalse: rnd() > 0.85,
    };
    const { fs, removed } = makeFs(dirs, flaky);

    const r = await purgeTmpImports(fs, [{ uri: TMP, from: 'cache' }], OPTS);

    assert.ok(r.deleted + r.failed <= r.scanned, 'accounting stays within what was scanned');
    assert.ok(r.bytes >= 0 && r.left >= 0 && r.errors >= 0);
    assert.ok(Number.isFinite(r.bytes) && Number.isFinite(r.left));
    assert.equal(removed.length, r.deleted);
    for (const uri of removed) {
      const name = uri.split('/').pop();
      const inSubdir = uri.startsWith(`${TMP}${SUBDIR}`);
      assert.ok(inSubdir || isOursInRoot(name), `root sweep removed a stranger: ${uri}`);
      assert.ok(!strangers.includes(name) || inSubdir, `stranger deleted from the root: ${name}`);
    }
    assert.ok(formatPurgeReport(r).length < 120, 'telemetry line stays short');
  }
});

test('the telemetry line says what happened in one glance', () => {
  const line = formatPurgeReport({
    tmp: TMP, from: 'cache', scanned: 9, deleted: 7, failed: 1,
    bytes: 4_700_000_000, left: 120 * 1048576, errors: 0,
  });
  assert.equal(line, 'src=cache scan=9 del=7 fail=1 freed=4482mb left=120mb err=0');
});
