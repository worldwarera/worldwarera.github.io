import test from 'node:test'; import assert from 'node:assert/strict';
import { createGame, step, command, snapshotFor, applySnapshot, cleanOpts } from '../src/sim.js';
import { generateMap, isPassable, startScore, SIZES, TYPES } from '../src/mapgen.js';
import { center, tileAt, distance, neighbors, neighbor, cornerOffset } from '../src/hex.js';
import { runAI } from '../src/ai.js'; import { makeNations } from '../src/names.js'; import { makeRng } from '../src/rng.js';

test('육각 좌표 왕복과 방향', () => {
  const g = { w: 20, h: 15 };
  for (let i = 0; i < 300; i++) { const c = center(g, i); assert.equal(tileAt(g, c.x, c.z), i); for (const n of neighbors(g, i)) assert.equal(distance(g, i, n), 1); }
  const c = center(g, 130);
  for (let d = 0; d < 6; d++) { const a = cornerOffset(d), b = cornerOffset(d + 1); assert.equal(tileAt(g, c.x + (a.x + b.x) * 0.6, c.z + (a.z + b.z) * 0.6), neighbor(g, 130, d)); }
});
test('모든 크기·종류·인원에서 공평한 맵이 나온다', () => {
  let worst = 1, minDist = 99, rivers = 0, count = 0;
  for (const size in SIZES) for (const type in TYPES) for (const players of [2, 5, 8]) for (let k = 0; k < 8; k++) {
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
  assert.deepEqual([a.map, a.units, a.cities, a.nations], [b.map, b.units, b.cities, b.nations]);
  assert.notDeepEqual(createGame({ ...o, seed: 'abd' }).nations.map(n => n.name), a.nations.map(n => n.name));
});
test('국가 이름은 한 판 안에서 겹치지 않는다', () => {
  for (let i = 0; i < 500; i++) assert.equal(new Set(makeNations(makeRng(i), 8).map(n => n.name)).size, 8);
  console.log(Array.from({ length: 5 }, (_, i) => makeNations(makeRng(i + 900), 4).map(n => n.full).join(', ')));
});
test('유닛은 실시간으로 이동하고 안개를 걷으며 남의 유닛은 못 움직인다', () => {
  const G = createGame({ seed: 'move', size: 'small', type: 'pangaea', players: 2 }), u = G.units[0];
  const seen = G.fog[0].filter(Boolean).length;
  assert.notEqual(command(G, 1, { t: 'move', unit: u.id, to: G.map.starts[1] }), '');
  assert.equal(command(G, 0, { t: 'move', unit: u.id, to: G.map.starts[1] }), '');
  for (let i = 0; i < 20 * 300 && u.path.length; i++) { step(G); assert.ok(isPassable(G.map, u.tile)); }
  assert.equal(u.tile, G.map.starts[1]); assert.ok(G.fog[0].filter(Boolean).length > seen);
});

test('AI만으로 10분: 도시를 넓히고 서로를 발견한다', () => {
  let worstStep = 0;
  for (const seed of ['ai1', 'ai2', 'ai3']) {
    const G = createGame({ seed, size: 'normal', type: 'pangaea', players: 6 }), log = [];
    for (let i = 1; i <= 20 * 600; i++) { const t = performance.now(); step(G); runAI(G, () => true); worstStep = Math.max(worstStep, performance.now() - t); if (i % 2400 === 0) log.push(G.cities.length); }
    const per = G.nations.map((_, p) => G.cities.filter(c => c.owner === p).length), met = G.nations.map((_, p) => new Set(G.cities.filter(c => G.known[p].has(c.id)).map(c => c.owner)).size - 1);
    console.log(seed, '도시 수(2분마다)', log, '국가별', per, '발견', met, '유닛', G.units.length);
    assert.ok(per.every(n => n >= 2)); assert.ok(met.every(n => n >= 1));
    for (const a of G.cities) for (const b of G.cities) if (a !== b) assert.ok(distance(G.map, a.tile, b.tile) >= 4);
  }
  console.log('가장 느린 계산(ms)', worstStep.toFixed(1));
});
test('참가자는 자기 시야의 것만 받고 방장과 같은 상태를 본다', () => {
  const o = { seed: 'net', size: 'small', type: 'pangaea', players: 4 }, H = createGame(o), C = createGame(o); let rev, bytes = 0, n = 0;
  for (let i = 1; i <= 20 * 240; i++) {
    step(H); runAI(H, p => p !== 1);
    if (i === 10) assert.equal(command(H, 1, { t: 'build', city: H.cities[1].id, kind: 'settler' }), '');
    if (i % 4 === 0) { const s = JSON.parse(JSON.stringify(snapshotFor(H, 1, rev))); rev = s.r; bytes += JSON.stringify(s).length; n++; applySnapshot(C, 1, s); for (const [,, owner, tile] of s.u) assert.ok(owner === 1 || H.fog[1][tile] === 2); }
  }
  assert.deepEqual(C.fog[1], H.fog[1]); assert.deepEqual(C.cities.map(c => c.id), H.cities.filter(c => H.known[1].has(c.id)).map(c => c.id));
  assert.ok(H.units.some(u => u.owner === 1 && u.kind === 'settler')); console.log('평균 전송(byte)', Math.round(bytes / n));
});
test('잘못된 명령은 거절한다', () => {
  const G = createGame(cleanOpts({ seed: 'x', size: '__proto__', type: 'zzz', players: 99 })), c = G.cities[0], w = G.units[1];
  for (const cmd of [null, 5, {}, { t: 'move' }, { t: 'move', unit: w.id, to: 1e9 }, { t: 'move', unit: w.id, to: 'a' }, { t: 'found', unit: w.id }, { t: 'build', city: c.id, kind: 'tank' }, { t: 'cancel', city: c.id, at: 0 }]) assert.notEqual(command(G, 0, cmd), '');
  for (let i = 0; i < 5; i++) assert.equal(command(G, 0, { t: 'build', city: c.id, kind: 'scout' }), ''); assert.notEqual(command(G, 0, { t: 'build', city: c.id, kind: 'scout' }), '');
  assert.notEqual(command(G, 1, { t: 'build', city: c.id, kind: 'scout' }), '');
});
