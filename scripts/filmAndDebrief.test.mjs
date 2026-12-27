// node scripts/filmAndDebrief.test.mjs
import assert from 'node:assert';
import { filmAndDebrief } from '../src/services/video/videoLogic.js';

const film = { id: 'f', kind: 'video' };
const old = { id: 'd1', kind: 'debrief', sourceId: 'f', createdAt: '2026-12-26T10:00:00Z' };
const last = { id: 'd2', kind: 'debrief', sourceId: 'f', createdAt: '2026-12-26T11:00:00Z' };
const other = { id: 'd3', kind: 'debrief', sourceId: 'x', createdAt: '2026-12-27T11:00:00Z' };
const all = [film, old, last, other];

assert.deepEqual(filmAndDebrief(film, all), { film, debrief: last }); // the latest comment
assert.deepEqual(filmAndDebrief(old, all), { film, debrief: old }); // the one the coach chose
assert.deepEqual(filmAndDebrief(film, [film, other]), { film, debrief: null });
assert.deepEqual(filmAndDebrief(other, all), { film: null, debrief: other }); // its film is gone
console.log('filmAndDebrief: ok');
