// 게임 규칙. 화면과 완전히 분리되어 있어 2단계에서 방장 브라우저가 그대로 돌릴 수 있다.
import { makeRng, hashSeed } from './rng.js';
import { generateMap, isPassable, edgeKey, tileYield } from './mapgen.js';
import { makeNations } from './names.js';
import { neighbors, within, distance } from './hex.js';

export const TICK = 0.05; // 초
export const UNITS = { scout: { name: '정찰병', speed: 1.25, sight: 3 }, warrior: { name: '전사', speed: 0.8, sight: 2 } };

export function createGame(opts) {
  const map = generateMap(opts), nations = makeNations(makeRng(hashSeed(opts.seed + '/nations')), opts.players);
  const G = { opts, map, nations, tick: 0, nextId: 1, cities: [], units: [], fog: nations.map(() => new Uint8Array(map.w * map.h)) };
  nations.forEach((nation, i) => {
    const tile = map.starts[i];
    G.cities.push({ id: G.nextId++, owner: i, tile, name: nation.capital, capital: true, territory: within(map, tile, 1) });
    const free = neighbors(map, tile).filter(t => isPassable(map, t));
    addUnit(G, 'scout', i, free[0] ?? tile); addUnit(G, 'warrior', i, free[1] ?? tile);
  });
  nations.forEach((_, i) => updateFog(G, i));
  return G;
}
function addUnit(G, kind, owner, tile) { G.units.push({ id: G.nextId++, kind, owner, tile, path: [], progress: 0 }); }

export function moveCost(map, a, b) {
  return 1 + (map.relief[b] === 1 ? 0.7 : 0) + (map.feature[b] ? 0.6 : 0) + (map.rivers.has(edgeKey(a, b)) ? 0.8 : 0);
}
// 아직 가 보지 않은 타일은 지날 수 있다고 보고 길을 찾는다. 그래야 길찾기로 안개 속 지형이 새지 않는다.
export function findPath(G, owner, from, to) {
  const { map } = G, fog = G.fog[owner];
  if (from === to || (fog[to] && !isPassable(map, to))) return [];
  const cost = new Map([[from, 0]]), prev = new Map(), open = [[0, from]];
  while (open.length) {
    let k = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[k][0]) k = i;
    const [, cur] = open.splice(k, 1)[0];
    if (cur === to) { const path = []; for (let t = to; t !== from; t = prev.get(t)) path.push(t); return path.reverse(); }
    for (const n of neighbors(map, cur)) {
      if (fog[n] && !isPassable(map, n)) continue;
      const c = cost.get(cur) + (fog[n] ? moveCost(map, cur, n) : 1.3);
      if (c < (cost.get(n) ?? Infinity)) { cost.set(n, c); prev.set(n, cur); open.push([c + distance(map, n, to), n]); }
    }
  }
  return [];
}
// 모든 조작은 명령으로 들어온다. player는 보낸 사람의 국가 번호.
export function command(G, player, cmd) {
  if (cmd.t !== 'move') return false;
  const u = G.units.find(x => x.id === cmd.unit);
  if (!u || u.owner !== player || !Number.isInteger(cmd.to) || cmd.to < 0 || cmd.to >= G.map.terrain.length) return false;
  // 이동 중이면 지금 가던 칸까지는 마저 간 뒤 새 길로 간다
  const moving = u.progress > 0 && u.path.length, from = moving ? u.path[0] : u.tile;
  const path = findPath(G, player, from, cmd.to);
  if (!path.length && from !== cmd.to) return false;
  u.path = moving ? [from, ...path] : path; u.goal = cmd.to;
  return true;
}
export function step(G) {
  G.tick++; const dirty = new Set();
  for (const u of G.units) {
    if (!u.path.length) continue;
    const next = u.path[0];
    if (!isPassable(G.map, next)) { // 안개 속 장애물을 만났다: 다시 길을 찾는다
      u.progress = 0; u.path = findPath(G, u.owner, u.tile, u.goal); continue;
    }
    u.progress += TICK * UNITS[u.kind].speed / moveCost(G.map, u.tile, next);
    if (u.progress >= 1) { u.tile = next; u.path.shift(); u.progress = 0; dirty.add(u.owner); }
  }
  for (const p of dirty) updateFog(G, p);
  return dirty;
}
// 0 미탐사, 1 탐사했지만 지금은 안 보임, 2 보임
export function updateFog(G, player) {
  const fog = G.fog[player]; for (let i = 0; i < fog.length; i++) if (fog[i] === 2) fog[i] = 1;
  const see = (tile, r) => { for (const t of within(G.map, tile, r + (G.map.relief[tile] === 1 ? 1 : 0))) fog[t] = 2; };
  for (const c of G.cities) if (c.owner === player) see(c.tile, 3);
  for (const u of G.units) if (u.owner === player) see(u.tile, UNITS[u.kind].sight);
}
export { tileYield };
