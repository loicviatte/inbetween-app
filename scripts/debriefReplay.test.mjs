// node scripts/debriefReplay.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../src/services/video/videoLogic.js', import.meta.url), 'utf8');
const { debriefAt, putPoint } = await import(`data:text/javascript,${encodeURIComponent(src)}`);
const line = { t: 'line', c: 'gold', p: [[0, 0], [1, 1]] };
const start = { at: 0, pos: 3, on: false, r: 1, d: [] };
const at = (events, t) => debriefAt(events, t, 20).shapes;

// The finger comes down at 2 s and leaves at 4 s.
const drawn = [start, { at: 4, pos: 3, on: false, r: 1, d: [line], s: [[2, 0, 0, 0], [3, 0.5, 0.5, 1], [3.9, 1, 1, 1]] }, { at: 6, pos: 3, on: false, r: 1, d: [] }];
assert.deepEqual(at(drawn, 1.9), [], 'nothing before the finger');
assert.deepEqual(at(drawn, 3.2)[0].p, [[0, 0], [0.5, 0.5]], 'half way');
assert.equal(at(drawn, 3.2)[0].c, 'gold');
assert.deepEqual(at(drawn, 4), [line], 'done');
assert.deepEqual(at(drawn, 5.9), [line], 'cleared at once, not undrawn');
assert.deepEqual(at(drawn, 6), []);

// A second drawing leaves the first one alone; play and pause in between.
const two = [...drawn.slice(0, 2), { at: 5, pos: 3, on: true, r: 0.5 }, { at: 7, pos: 4, on: false, r: 0.5 }, { at: 9, pos: 4, on: false, r: 0.5, d: [line, { ...line, c: 'red' }], s: [[8, 0, 0, 0], [8.5, 0.2, 0, 1]] }];
assert.equal(at(two, 6).length, 1);
assert.deepEqual(at(two, 8.6).map((s) => s.c), ['gold', 'red']);
assert.equal(debriefAt(two, 6, 20).pos, 3.5, 'the video still follows');

// An angle: one side, then the other. The first side waits on the screen.
const angle = { t: 'angle', c: 'gold', p: [[0, 0], [1, 0], [0, 1]] };
const a = [start, { at: 5, pos: 3, on: false, r: 1, d: [angle], s: [[1, 0, 0, 0], [2, 1, 0, 1], [4, 0.1, 0.1, 2], [4.5, 0, 1, 2]] }];
assert.deepEqual(at(a, 3)[0].p, [[0, 0], [1, 0]]);
assert.deepEqual(at(a, 4.1)[0].p, [[0, 0], [1, 0], [0.1, 0.1]]);
assert.deepEqual(putPoint('free', [[0, 0]], [1, 1], 1), [[0, 0], [1, 1]]);

// Made before the finger was kept: each shape grows over its last 0.7 s.
const old = [start, { at: 4, pos: 3, on: false, r: 1, d: [line] }];
assert.deepEqual(at(old, 3.2), []);
assert.ok(Math.abs(at(old, 3.65)[0].p[1][0] - 0.5) < 1e-9);
assert.deepEqual(at([{ ...start, d: [line] }], 0), [line], 'already there at the start');
console.log('debriefReplay: all passed');
