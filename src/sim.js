// 게임 규칙. 화면과 분리되어 있고, 방장 브라우저에서만 돌아간다. 참가자는 snapshotFor로 받은 상태를 보여 준다.
import { makeRng, hashSeed } from './rng.js';
import { generateMap, isPassable, edgeKey, tileYield, SIZES, TYPES } from './mapgen.js';
import { makeNations, makeCityName } from './names.js';
import { neighbors, within, distance } from './hex.js';

export const TICK = 0.05; // 초
export const KINDS = ['scout', 'warrior', 'settler'];
export const UNITS = {
  scout: { name: '정찰병', speed: 1.25, sight: 3, cost: 10 },
  warrior: { name: '전사', speed: 0.8, sight: 2, cost: 15 },
  settler: { name: '개척자', speed: 0.7, sight: 2, cost: 30 },
};
export const CITY_GAP = 4, MAX_NATIONS = 8, MAX_QUEUE = 5;

export function cleanOpts(o) {
  return { seed: String(o.seed).slice(0, 16), size: Object.hasOwn(SIZES, o.size) ? o.size : 'normal', type: Object.hasOwn(TYPES, o.type) ? o.type : 'pangaea', players: Math.min(MAX_NATIONS, Math.max(2, o.players | 0)) };
}
export function createGame(opts) {
  const map = generateMap(opts), nations = makeNations(makeRng(hashSeed(opts.seed + '/nations')), opts.players);
  const G = { opts, map, nations, tick: 0, nextId: 1, cities: [], units: [], owner: new Int8Array(map.w * map.h).fill(-1), cityRev: 0, rng: makeRng(hashSeed(opts.seed + '/play')),
    fog: nations.map(() => new Uint8Array(map.w * map.h)), known: nations.map(() => new Set()), knownRev: nations.map(() => 0), events: nations.map(() => []) };
  nations.forEach((nation, i) => {
    const tile = map.starts[i]; addCity(G, i, tile, nation.capital, true);
    const free = neighbors(map, tile).filter(t => isPassable(map, t));
    addUnit(G, 'scout', i, free[0] ?? tile); addUnit(G, 'warrior', i, free[1] ?? tile);
  });
  nations.forEach((_, i) => updateFog(G, i));
  return G;
}
function addUnit(G, kind, owner, tile) { const u = { id: G.nextId++, kind, owner, tile, path: [], progress: 0 }; G.units.push(u); return u; }
function addCity(G, owner, tile, name, capital = false) {
  const territory = within(G.map, tile, 1).filter(t => G.owner[t] < 0); territory.forEach(t => { G.owner[t] = owner; });
  const c = { id: G.nextId++, owner, tile, name, capital, territory, queue: [], progress: 0 }; G.cities.push(c); G.cityRev++; return c;
}
export const unitCost = (G, owner, kind) => UNITS[kind].cost + (kind === 'settler' ? 15 * (G.cities.filter(c => c.owner === owner).length - 1) : 0);
// 초당 생산력. 기본값과 식량도 조금 반영해서 망치가 없는 땅에서 시작해도 뒤처지지 않는다
export const cityRate = (G, c) => 0.055 * c.territory.reduce((s, t) => { const y = tileYield(G.map, t, 0); return s + y[1] + y[0] * 0.3; }, c.capital ? 4 : 2.5);
export function foundProblem(G, player, tile) {
  if (!isPassable(G.map, tile)) return '이곳에는 도시를 세울 수 없습니다';
  if (G.owner[tile] >= 0 && G.owner[tile] !== player) return '다른 국가의 영토입니다';
  if (G.cities.some(c => distance(G.map, c.tile, tile) < CITY_GAP)) return `다른 도시와 ${CITY_GAP}칸 이상 떨어져야 합니다`;
  return '';
}
export function moveCost(map, a, b) {
  return 1 + (map.relief[b] === 1 ? 0.7 : 0) + (map.feature[b] ? 0.6 : 0) + (map.rivers.has(edgeKey(a, b)) ? 0.8 : 0);
}
function push(h, item) { let i = h.push(item) - 1; while (i) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; [h[p], h[i]] = [h[i], h[p]]; i = p; } }
function pop(h) {
  const top = h[0], last = h.pop(); if (!h.length) return top; h[0] = last;
  for (let i = 0; ;) { let k = i * 2 + 1; if (k >= h.length) break; if (k + 1 < h.length && h[k + 1][0] < h[k][0]) k++; if (h[i][0] <= h[k][0]) break; [h[k], h[i]] = [h[i], h[k]]; i = k; }
  return top;
}
// 아직 가 보지 않은 타일은 지날 수 있다고 보고 길을 찾는다. 그래야 길찾기로 안개 속 지형이 새지 않는다.
export function findPath(G, owner, from, to) {
  const { map } = G, fog = G.fog[owner];
  if (from === to || (fog[to] && !isPassable(map, to))) return [];
  const n = fog.length, cost = new Float32Array(n).fill(Infinity), prev = new Int32Array(n), open = []; cost[from] = 0; push(open, [0, from, 0]);
  while (open.length) {
    const [, cur, at] = pop(open);
    if (cur === to) { const path = []; for (let t = to; t !== from; t = prev[t]) path.push(t); return path.reverse(); }
    if (at > cost[cur] + 1e-4) continue;
    for (const t of neighbors(map, cur)) {
      if (fog[t] && !isPassable(map, t)) continue;
      const c = cost[cur] + (fog[t] ? moveCost(map, cur, t) : 1.3);
      if (c < cost[t] - 1e-5) { cost[t] = c; prev[t] = cur; push(open, [c + distance(map, t, to), t, c]); }
    }
  }
  return [];
}
// 모든 조작은 명령으로 들어온다. player는 보낸 사람의 국가 번호. 돌려주는 글은 실패 이유이고, 빈 글이면 성공.
export function command(G, player, cmd) {
  if (!cmd || typeof cmd !== 'object') return '잘못된 명령입니다';
  if (cmd.t === 'move' || cmd.t === 'found') {
    const u = G.units.find(x => x.id === cmd.unit); if (!u || u.owner !== player) return '내 유닛이 아닙니다';
    if (cmd.t === 'found') {
      if (u.kind !== 'settler') return '개척자만 도시를 세울 수 있습니다';
      if (u.progress > 0) return '멈춘 뒤에 세울 수 있습니다';
      const why = foundProblem(G, player, u.tile); if (why) return why;
      const names = new Set(G.cities.map(c => c.name)); let name; do name = makeCityName(G.rng); while (names.has(name));
      G.units.splice(G.units.indexOf(u), 1); addCity(G, player, u.tile, name); updateAll(G); return '';
    }
    if (!Number.isInteger(cmd.to) || cmd.to < 0 || cmd.to >= G.map.terrain.length) return '그곳으로는 갈 수 없습니다';
    // 이동 중이면 지금 가던 칸까지는 마저 간 뒤 새 길로 간다
    const moving = u.progress > 0 && u.path.length, from = moving ? u.path[0] : u.tile, path = findPath(G, player, from, cmd.to);
    if (!path.length && from !== cmd.to) return '그곳으로는 갈 수 없습니다';
    u.path = moving ? [from, ...path] : path; u.goal = cmd.to; return '';
  }
  if (cmd.t === 'build' || cmd.t === 'cancel') {
    const c = G.cities.find(x => x.id === cmd.city); if (!c || c.owner !== player) return '내 도시가 아닙니다';
    if (cmd.t === 'cancel') { if (!Number.isInteger(cmd.at) || cmd.at < 0 || cmd.at >= c.queue.length) return '취소할 것이 없습니다'; c.queue.splice(cmd.at, 1); if (cmd.at === 0) c.progress = 0; return ''; }
    if (!KINDS.includes(cmd.kind)) return '만들 수 없습니다'; if (c.queue.length >= MAX_QUEUE) return `생산 예약은 ${MAX_QUEUE}개까지입니다`;
    c.queue.push(cmd.kind); return '';
  }
  return '잘못된 명령입니다';
}
export function step(G) {
  G.tick++; const dirty = new Set();
  for (const u of G.units) {
    if (!u.path.length) continue;
    const next = u.path[0];
    if (!isPassable(G.map, next)) { u.progress = 0; u.path = findPath(G, u.owner, u.tile, u.goal); continue; } // 안개 속 장애물을 만났다
    u.progress += TICK * UNITS[u.kind].speed / moveCost(G.map, u.tile, next);
    if (u.progress >= 1) { u.tile = next; u.path.shift(); u.progress = 0; dirty.add(u.owner); }
  }
  for (const c of G.cities) {
    if (!c.queue.length) continue;
    c.progress += cityRate(G, c) * TICK; const kind = c.queue[0];
    if (c.progress >= unitCost(G, c.owner, kind)) {
      const spot = neighbors(G.map, c.tile).filter(t => isPassable(G.map, t)).sort((a, b) => crowd(G, a) - crowd(G, b))[0] ?? c.tile;
      addUnit(G, kind, c.owner, spot); c.queue.shift(); c.progress = 0; dirty.add(c.owner); G.events[c.owner].push(`${c.name}: ${UNITS[kind].name} 완성`);
    }
  }
  for (const p of dirty) updateFog(G, p);
  return dirty;
}
const crowd = (G, t) => G.units.reduce((s, u) => s + (u.tile === t), 0);
function updateAll(G) { G.nations.forEach((_, i) => updateFog(G, i)); }
// 0 미탐사, 1 탐사했지만 지금은 안 보임, 2 보임
export function updateFog(G, player) {
  const fog = G.fog[player]; for (let i = 0; i < fog.length; i++) if (fog[i] === 2) fog[i] = 1;
  const see = (tile, r) => { for (const t of within(G.map, tile, r + (G.map.relief[tile] === 1 ? 1 : 0))) fog[t] = 2; };
  for (const c of G.cities) if (c.owner === player) see(c.tile, 3);
  for (const u of G.units) if (u.owner === player) see(u.tile, UNITS[u.kind].sight);
  const known = G.known[player];
  for (const c of G.cities) if (!known.has(c.id) && fog[c.tile] === 2) { known.add(c.id); G.knownRev[player]++; }
}

// ---------- 방장 → 참가자 상태 전달: 그 국가가 볼 수 있는 것만 보낸다 ----------
export function snapshotFor(G, player, sentRev) {
  const fog = G.fog[player], s = { t: 's', k: G.tick, r: G.knownRev[player] };
  s.u = G.units.filter(u => u.owner === player || fog[u.tile] === 2).map(u => [u.id, KINDS.indexOf(u.kind), u.owner, u.tile, Math.round(u.progress * 1000), u.owner === player ? u.path : u.progress ? u.path.slice(0, 1) : []]);
  s.p = G.cities.filter(c => c.owner === player).map(c => [c.id, c.queue, Math.round(c.progress * 100) / 100]);
  if (sentRev !== s.r) s.c = G.cities.filter(c => G.known[player].has(c.id)).map(c => ({ id: c.id, owner: c.owner, tile: c.tile, name: c.name, capital: c.capital, territory: c.territory }));
  return s;
}
export function applySnapshot(G, me, s) {
  const old = new Map(G.units.map(u => [u.id, u]));
  G.units = s.u.map(([id, k, owner, tile, prog, path]) => {
    const u = { id, kind: KINDS[k], owner, tile, path, progress: prog / 1000 }, o = old.get(id);
    if (o && path.length && o.tile === tile && o.path[0] === path[0] && Math.abs(o.progress - u.progress) < 0.35) u.progress = o.progress + (u.progress - o.progress) * 0.3; // 부드럽게 맞춘다
    return u;
  });
  if (s.c) { const q = new Map(G.cities.map(c => [c.id, c])); G.cities = s.c.map(c => ({ ...c, queue: q.get(c.id)?.queue ?? [], progress: q.get(c.id)?.progress ?? 0 })); G.owner.fill(-1); for (const c of G.cities) for (const t of c.territory) G.owner[t] = c.owner; G.known[me] = new Set(G.cities.map(c => c.id)); G.cityRev++; G.knownRev[me] = s.r; }
  for (const [id, queue, progress] of s.p) { const c = G.cities.find(x => x.id === id); if (c) { c.queue = queue; c.progress = progress; } }
  G.tick = s.k; updateFog(G, me);
}
// 참가자 화면: 다음 상태가 올 때까지 움직임을 이어서 그린다
export function coast(G, me, dt) {
  for (const u of G.units) if (u.path.length && isPassable(G.map, u.path[0])) u.progress = Math.min(0.999, u.progress + dt * UNITS[u.kind].speed / moveCost(G.map, u.tile, u.path[0]));
  for (const c of G.cities) if (c.owner === me && c.queue.length) c.progress = Math.min(unitCost(G, me, c.queue[0]), c.progress + cityRate(G, c) * dt);
}
