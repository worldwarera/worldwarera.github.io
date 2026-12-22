import test from 'node:test'; import assert from 'node:assert/strict';
import { createGame, step, command, findPath } from '../src/sim.js';
import { generateMap, isPassable, startScore, SIZES, TYPES } from '../src/mapgen.js';
import { center, tileAt, distance, neighbors, neighbor, cornerOffset } from '../src/hex.js';
import { makeNations } from '../src/names.js'; import { makeRng } from '../src/rng.js';

test('육각 좌표 왕복과 방향', () => {
  const g = { w: 20, h: 15 };
  for (let i = 0; i < 300; i++) { const c = center(g, i); assert.equal(tileAt(g, c.x, c.z), i); for (const n of neighbors(g, i)) assert.equal(distance(g, i, n), 1); }
  const c = center(g, 130);
  for (let d = 0; d < 6; d++) { const a = cornerOffset(d), b = cornerOffset(d + 1); assert.equal(tileAt(g, c.x + (a.x + b.x) * 0.6, c.z + (a.z + b.z) * 0.6), neighbor(g, 130, d)); }
});
test('모든 크기·종류·인원에서 공평한 맵이 나온다', () => {
  let worst = 1, minDist = 99, rivers = 0, count = 0;
  for (const size in SIZES) for (const type in TYPES) for (const players of [2, 4, 6]) for (let k = 0; k < 8; k++) {
    const m = generateMap({ seed: 's' + k, size, type, players }), sc = m.starts.map(s => startScore(m, s));
    assert.equal(new Set(m.starts).size, players);
    for (const s of m.starts) assert.ok(isPassable(m, s));
    worst = Math.min(worst, Math.min(...sc) / Math.max(...sc)); rivers += m.riverCount || 0; count++;
    for (const a of m.starts) for (const b of m.starts) if (a !== b) minDist = Math.min(minDist, distance(m, a, b));
  }
  console.log({ worst, minDist, riversPerMap: rivers / count });
  assert.ok(worst > 0.7); assert.ok(minDist >= 8);
});
test('같은 시드는 같은 게임', () => {
  const o = { seed: 'abc', size: 'small', type: 'pangaea', players: 4 }, a = createGame(o), b = createGame(o);
  assert.deepEqual(a, b);
  assert.notDeepEqual(createGame({ ...o, seed: 'abd' }).nations.map(n => n.name), a.nations.map(n => n.name));
});
test('국가 이름은 한 판 안에서 겹치지 않는다', () => {
  for (let i = 0; i < 500; i++) assert.equal(new Set(makeNations(makeRng(i), 6).map(n => n.name)).size, 6);
  console.log(Array.from({ length: 5 }, (_, i) => makeNations(makeRng(i + 900), 4).map(n => n.full).join(', ')));
});
test('유닛은 실시간으로 이동하고 안개를 걷으며 남의 유닛은 못 움직인다', () => {
  const G = createGame({ seed: 'move', size: 'small', type: 'pangaea', players: 2 }), u = G.units[0];
  const seen = G.fog[0].filter(Boolean).length;
  assert.equal(command(G, 1, { t: 'move', unit: u.id, to: G.map.starts[1] }), false);
  assert.equal(command(G, 0, { t: 'move', unit: u.id, to: G.map.starts[1] }), true);
  for (let i = 0; i < 20 * 300 && u.path.length; i++) { step(G); assert.ok(isPassable(G.map, u.tile)); }
  assert.equal(u.tile, G.map.starts[1]); assert.ok(G.fog[0].filter(Boolean).length > seen);
});
