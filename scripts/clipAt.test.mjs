// node scripts/clipAt.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../src/services/video/videoLogic.js', import.meta.url), 'utf8');
const { clipAt } = await import(`data:text/javascript,${encodeURIComponent(src)}`);
const files = [{ name: '20261226191321', path: '/a.mp3', size: 548962 }, { name: '20261226191700', path: '/b.mp3', size: 400000 }];
const at = (h, m, s) => new Date(2026, 11, 26, h, m, s).getTime();
assert.deepEqual(clipAt(files, at(19, 13, 42)), { path: '/a.mp3', guess: 21 });
assert.equal(clipAt(files, at(19, 17, 30)).path, '/b.mp3', 'the switch was slid down and up again');
assert.equal(clipAt(files, at(19, 16, 0)), null, 'between the two');
assert.equal(clipAt(files, at(19, 13, 0)), null, 'before the clip recorded');
assert.equal(clipAt([{ name: 'x', path: '/x', size: 9 }, { name: '20261226191321', size: 9 }], at(19, 13, 22)), null);
console.log('clipAt: all passed');
