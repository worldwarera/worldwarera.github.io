import { makeRng, hashSeed, fbm, noise2 } from './rng.js';
import { neighbors, within, distance } from './hex.js';

export const T = { OCEAN: 0, COAST: 1, LAKE: 2, GRASS: 3, PLAINS: 4, DESERT: 5, TUNDRA: 6, SNOW: 7 };
export const TERRAIN = [
  { name: '깊은 바다', yield: [1, 0, 0] }, { name: '얕은 바다', yield: [1, 0, 1] }, { name: '호수', yield: [2, 0, 1] },
  { name: '초원', yield: [2, 0, 0] }, { name: '평원', yield: [1, 1, 0] }, { name: '사막', yield: [0, 0, 0] },
  { name: '툰드라', yield: [1, 0, 0] }, { name: '설원', yield: [0, 0, 0] },
];
export const RELIEF = ['', '언덕', '산'];
export const FEATURE = [{ name: '', yield: [0, 0, 0] }, { name: '숲', yield: [0, 1, 0] }, { name: '밀림', yield: [1, 0, 0] }];
// era: 이 시대부터 보이는 자원 (0 = 처음부터)
export const RESOURCES = [null,
  { key: 'wheat', name: '밀', icon: '🌾', yield: [1, 0, 0], era: 0 }, { key: 'cattle', name: '소', icon: '🐄', yield: [1, 0, 0], era: 0 },
  { key: 'fish', name: '물고기', icon: '🐟', yield: [1, 0, 0], era: 0 }, { key: 'deer', name: '사슴', icon: '🦌', yield: [0, 1, 0], era: 0 },
  { key: 'horse', name: '말', icon: '🐎', yield: [0, 1, 1], era: 0 }, { key: 'stone', name: '돌', icon: '🪨', yield: [0, 1, 0], era: 0 },
  { key: 'iron', name: '철', icon: '⛏️', yield: [0, 1, 0], era: 0 }, { key: 'gold', name: '금광', icon: '🪙', yield: [0, 0, 2], era: 0 },
  { key: 'gem', name: '보석', icon: '💎', yield: [0, 0, 3], era: 0 }, { key: 'coal', name: '석탄', icon: '⚫', yield: [0, 2, 0], era: 5 },
  { key: 'oil', name: '석유', icon: '🛢️', yield: [0, 3, 0], era: 6 }];
const RES = Object.fromEntries(RESOURCES.map((r, i) => r && [r.key, i]).filter(Boolean));
export const SIZES = { large: { name: '보통', w: 96, h: 60 }, huge: { name: '큼', w: 116, h: 72 }, giant: { name: '매우 큼', w: 136, h: 84 }, titan: { name: '거대', w: 160, h: 100 } };
const SMALL = { w: 76, h: 48 }; // 튜토리얼과 첫 화면 배경에만 쓰는 작은 땅 ('normal')
// land: 큰 땅덩이 [가로 위치, 세로 위치, 가로 반지름, 세로 반지름] (-1~1), sea: 바다 비율, isles: 작은 섬 [넓이 1000칸마다 개수, 가장 작은 넓이, 가장 큰 넓이]
export const TYPES = { isles: '두 대륙과 섬들', trio: '두 대륙, 큰 섬, 작은 섬들', bigisle: '큰 섬 하나와 작은 섬들', archipelago: '여러 섬나라', continents: '두 대륙', pangaea: '하나의 대륙' };
const PLAN = {
  isles: { land: [[-0.54, 0, 0.36, 0.8], [0.54, 0, 0.36, 0.8]], sea: 0.64, isles: [4.6, 4, 22] },
  trio: { land: [[-0.62, -0.08, 0.3, 0.78], [0.62, 0.05, 0.3, 0.78], [0, 0.32, 0.2, 0.42]], sea: 0.64, isles: [4.2, 4, 18] },
  bigisle: { land: [[0, 0, 0.66, 0.68]], sea: 0.62, isles: [5.4, 4, 26] },
  archipelago: { land: [[-0.66, -0.5, 0.25, 0.36], [0, -0.55, 0.25, 0.32], [0.66, -0.48, 0.25, 0.36], [-0.64, 0.5, 0.25, 0.36], [0.02, 0.48, 0.27, 0.38], [0.66, 0.52, 0.25, 0.34]], sea: 0.64, isles: [4.6, 3, 16] },
};

export const isWater = (map, id) => map.terrain[id] <= T.LAKE;
export const isPassable = (map, id) => !isWater(map, id) && map.relief[id] !== 2;
export const edgeKey = (a, b) => a < b ? a + ',' + b : b + ',' + a;

export function tileYield(map, id, era = 99) {
  if (map.relief[id] === 2) return [0, 0, 0];
  const y = TERRAIN[map.terrain[id]].yield.slice(), f = FEATURE[map.feature[id]].yield, r = RESOURCES[map.resource[id]];
  if (map.relief[id] === 1) y[1]++;
  for (let i = 0; i < 3; i++) y[i] += f[i] + (r && r.era <= era ? r.yield[i] : 0);
  return y;
}
function components(map, test) {
  const label = new Int32Array(map.terrain.length).fill(-1), groups = [];
  for (let s = 0; s < label.length; s++) {
    if (label[s] >= 0 || !test(s)) continue;
    const g = [s]; label[s] = groups.length;
    for (let i = 0; i < g.length; i++) for (const n of neighbors(map, g[i])) if (label[n] < 0 && test(n)) { label[n] = groups.length; g.push(n); }
    groups.push(g);
  }
  return { label, groups };
}
export function generateMap({ seed, size = 'large', type = 'pangaea', players = 4 }) {
  // 시작 위치가 나오지 않는 맵은 시드를 조금 바꿔 다시 만든다
  for (let attempt = 0; attempt < 40; attempt++) {
    const map = build(hashSeed(seed + '#' + size + type + attempt), SIZES[size] ?? SMALL, type, players);
    if (map) return map;
  }
  throw new Error('맵을 만들지 못했습니다');
}
function build(s, { w, h }, type, players) {
  const n = w * h, rng = makeRng(s);
  const map = { w, h, seed: s, terrain: new Uint8Array(n), relief: new Uint8Array(n), feature: new Uint8Array(n), resource: new Uint8Array(n), rivers: new Set(), starts: [] };
  const height = new Float32Array(n), plan = PLAN[type], shift = plan ? plan.land.map(([a, b, c, d], i) => { const j = k => noise2(s + 700 + i * 9 + k, i * 3.7, k * 5.3) - 0.5; return [a + j(1) * 0.1, b + j(2) * 0.16, c * (1 + j(3) * 0.16), d * (1 + j(4) * 0.16)]; }) : [], flip = plan && noise2(s + 699, 1.5, 2.5) > 0.5 ? -1 : 1;
  const blobs = (u, v) => { let a = 9, b = 9; for (const [x, y, w, t] of shift) { const e = Math.hypot((u * flip - x) / w, (v - y) / t); if (e < a) { b = a; a = e; } else if (e < b) b = e; } return a * a * 0.6 + (b < 9 ? Math.max(0, 0.34 - (b - a)) * 1.5 : 0); }; // 땅덩이 사이에는 반드시 바다가 흐른다
  for (let id = 0; id < n; id++) {
    const c = id % w, r = (id - c) / w, x = c + 0.5 * (r & 1), u = x / w * 2 - 1, v = r / (h - 1) * 2 - 1;
    const wob = (fbm(s + 7, x * 0.09, r * 0.09, 2) - 0.5) * 0.3;
    const d = type === 'continents' ? Math.hypot((Math.abs(u + wob) - 0.5) / 0.46, v / 0.95) : Math.hypot(u / 0.9, v / 0.92);
    height[id] = fbm(s, x * 0.11, r * 0.13, 5) * (plan ? 0.95 : 1.25) - (plan ? blobs(u + wob * 0.35, v + wob * 0.5) : d * d * 0.62);
    if (c < 2 || r < 2 || c >= w - 2 || r >= h - 2) height[id] = -9;
  }
  const sea = Float32Array.from(height).sort()[Math.floor(n * (plan?.sea ?? (type === 'continents' ? 0.6 : 0.55)))]; if (plan) raiseIsles(map, makeRng(s + 41), height, sea, plan.isles);
  const land = []; for (let id = 0; id < n; id++) if (height[id] > sea) land.push(id);
  // 산맥과 언덕: 능선 노이즈의 상위 비율로 뽑아 맵마다 양이 일정하다
  const ridge = new Float32Array(n);
  for (const id of land) { const c = id % w, r = (id - c) / w, x = c + 0.5 * (r & 1); ridge[id] = 1 - Math.abs(fbm(s + 31, x * 0.12, r * 0.14, 3) * 2 - 1) * 2 + noise2(s + 57, x * 0.6, r * 0.6) * 0.45; }
  const order = land.slice().sort((a, b) => ridge[b] - ridge[a]);
  order.forEach((id, i) => { map.relief[id] = i < order.length * 0.085 ? 2 : i < order.length * 0.3 ? 1 : 0; });
  // 습도도 비율로 나눠 사막이 맵을 뒤덮는 판이 나오지 않게 한다
  const wetness = new Float32Array(n);
  for (const id of land) { const c = id % w, r = (id - c) / w; wetness[id] = fbm(s + 131, (c + 0.5 * (r & 1)) * 0.12, r * 0.12, 3); }
  const wetSort = land.map(id => wetness[id]).sort((a, b) => a - b), dry = wetSort[Math.floor(land.length * 0.16)], mid = wetSort[Math.floor(land.length * 0.52)];
  for (const id of land) {
    const c = id % w, r = (id - c) / w, x = c + 0.5 * (r & 1);
    const temp = 1 - Math.abs(r / (h - 1) * 2 - 1) + (fbm(s + 91, x * 0.1, r * 0.1, 2) - 0.5) * 0.3, wet = wetness[id];
    map.terrain[id] = temp < 0.13 ? T.SNOW : temp < 0.27 ? T.TUNDRA : wet < dry && temp > 0.4 ? T.DESERT : wet < mid ? T.PLAINS : T.GRASS;
    const t = map.terrain[id];
    if (map.relief[id] < 2 && t !== T.DESERT && t !== T.SNOW && noise2(s + 171, x * 0.45, r * 0.45) + wet * 0.6 > 0.92) map.feature[id] = temp > 0.78 && wet > mid ? 2 : 1;
  }
  const water = components(map, id => height[id] <= sea);
  for (const g of water.groups) { const lake = g.length < 12; for (const id of g) map.terrain[id] = lake ? T.LAKE : (plan ? within(map, id, 2) : neighbors(map, id)).some(k => height[k] > sea) ? T.COAST : T.OCEAN; } // 섬이 있는 맵은 얕은 바다가 넓어 항해술만으로 섬에 닿는다
  carveRivers(map, rng, height, land);
  placeResources(map, rng); if (plan) enrichIsles(map, rng);
  return placeStarts(map, rng, players) ? map : null;
}
// 큰 땅에서 조금 떨어진 바다에 작은 섬을 솟게 한다. 가까운 섬과 먼 섬이 섞이고, 몇 개씩 모여 있기도 하다
function raiseIsles(map, rng, height, sea, [rate, lo, hi]) {
  const n = map.w * map.h, land = id => height[id] > sea, edge = id => { const c = id % map.w, r = (id - c) / map.w; return c < 3 || r < 3 || c >= map.w - 3 || r >= map.h - 3; };
  let left = Math.round(n / 1000 * rate), near = null; const free = (id, gap) => !edge(id) && !within(map, id, gap).some(land);
  for (let tries = 0; tries < 6000 && left > 0; tries++) {
    const pool = near && rng.next() < 0.45 ? within(map, near, 7) : null, at = pool ? rng.pick(pool) : rng.int(n); if (!free(at, 3)) continue; if (!pool && rng.next() < 0.6 && !within(map, at, 6).some(land)) continue; // 절반 넘게는 육지에서 배로 금방 닿는 곳에
    const want = lo + Math.floor((hi - lo) * rng.next() ** 1.7), isle = [at], seen = new Set(isle); for (let k = 0; k < 200 && isle.length < want; k++) { const t = rng.pick(neighbors(map, rng.pick(isle))); if (!seen.has(t) && free(t, 2)) { seen.add(t); isle.push(t); } }
    if (isle.length < lo) continue; for (const t of isle) height[t] = sea + 0.06 + rng.next() * 0.1; near = at; left--;
  }
}
// 작은 섬에는 값진 자원을 두어 배를 타고 갈 이유를 만든다
function enrichIsles(map, rng) {
  const { groups } = components(map, id => !isWater(map, id)); for (const g of groups) {
    if (g.length >= 60) continue; const flat = rng.shuffle(g.filter(t => map.relief[t] !== 2)), rich = ['gem', 'gold', 'iron', 'oil', 'coal', 'gem', 'horse']; if (!flat.length) { map.relief[g[0]] = 1; flat.push(g[0]); }
    flat.slice(0, 1 + Math.round(g.length / 9)).forEach(t => { map.resource[t] = RES[rng.pick(rich)]; if (map.terrain[t] === T.SNOW || map.terrain[t] === T.DESERT) map.terrain[t] = T.PLAINS; });
    for (const t of rng.shuffle([...new Set(g.flatMap(t => neighbors(map, t)))].filter(t => map.terrain[t] === T.COAST)).slice(0, 2)) map.resource[t] = RES.fish;
  }
}
// 강은 타일 사이 변을 따라 흐른다. 꼭짓점 = 맞닿은 타일 셋.
function carveRivers(map, rng, height, land) {
  const tileH = id => isWater(map, id) ? -5 : height[id] + map.relief[id] * 0.35;
  const cornerH = c => (tileH(c[0]) + tileH(c[1]) + tileH(c[2])) / 3;
  const third = (a, b, not) => neighbors(map, a).find(x => x !== not && neighbors(map, b).includes(x));
  const used = new Set(), want = Math.round(land.length / 70);
  const sources = rng.shuffle(land.filter(id => map.relief[id] === 2));
  for (const src of sources) {
    if (map.riverCount >= want) break;
    const ns = neighbors(map, src), a = rng.pick(ns), b = third(src, a, -1);
    if (b === undefined) continue;
    let corner = [src, a, b], path = []; const seen = new Set([corner.slice().sort((x, y) => x - y).join()]);
    let ok = false;
    for (let step = 0; step < 40; step++) {
      if (corner.some(id => isWater(map, id))) { ok = true; break; }
      let best = null, bestH = Infinity;
      for (let i = 0; i < 3; i++) {
        const p = corner[i], q = corner[(i + 1) % 3], o = corner[(i + 2) % 3], t = third(p, q, o);
        if (t === undefined) continue;
        const next = [p, q, t], key = next.slice().sort((x, y) => x - y).join(), hh = cornerH(next);
        if (!seen.has(key) && hh < bestH) { bestH = hh; best = { next, key, edge: edgeKey(p, q) }; }
      }
      if (!best || bestH > cornerH(corner) + 0.12) break;
      if (used.has(best.key)) { path.push(best.edge); ok = true; break; } // 다른 강에 합류
      seen.add(best.key); path.push(best.edge); corner = best.next;
    }
    if (!ok || path.length < 4) continue;
    path.forEach(e => map.rivers.add(e)); seen.forEach(k => used.add(k));
    map.riverCount = (map.riverCount || 0) + 1;
  }
}
function placeResources(map, rng) {
  for (let id = 0; id < map.terrain.length; id++) {
    const t = map.terrain[id], rel = map.relief[id], f = map.feature[id];
    if (rel === 2 || t === T.OCEAN || rng.next() > (t === T.COAST ? 0.09 : 0.17)) continue;
    let pool;
    if (t <= T.LAKE) pool = ['fish'];
    else if (f === 1) pool = ['deer', 'deer', 'coal', 'iron'];
    else if (f === 2) pool = ['gem', 'oil', 'coal'];
    else if (rel === 1) pool = ['iron', 'iron', 'stone', 'coal', 'gold', 'gem'];
    else if (t === T.DESERT) pool = ['oil', 'oil', 'gold', 'stone'];
    else if (t >= T.TUNDRA) pool = ['deer', 'oil', 'iron'];
    else pool = t === T.GRASS ? ['cattle', 'wheat', 'horse', 'stone'] : ['wheat', 'wheat', 'horse', 'cattle', 'stone'];
    map.resource[id] = RES[rng.pick(pool)];
  }
}
export function startScore(map, id) {
  let sum = 0;
  for (const t of within(map, id, 2)) { const y = tileYield(map, t, 0); sum += (y[0] * 1.2 + y[1] * 1.2 + y[2] * 0.6) * (isPassable(map, t) ? 1 : 0.5); }
  return sum;
}
function placeStarts(map, rng, players) {
  const { groups } = components(map, id => isPassable(map, id));
  const big = groups.filter(g => g.length >= 90).sort((a, b) => b.length - a.length);
  if (!big.length) return false;
  const candidates = [];
  for (const g of big) for (const id of g) if (map.terrain[id] === T.GRASS || map.terrain[id] === T.PLAINS) candidates.push({ id, score: startScore(map, id) });
  candidates.sort((a, b) => b.score - a.score);
  const good = candidates.slice(0, Math.ceil(candidates.length * 0.6));
  if (good.length < players * 4) return false;
  let best = null, bestMin = -1;
  for (let tries = 0; tries < 12; tries++) {
    const chosen = [rng.pick(good).id]; let min = Infinity;
    while (chosen.length < players) {
      let far = null, farD = -1;
      for (const c of good) { const d = Math.min(...chosen.map(o => distance(map, o, c.id))); if (d > farD) { farD = d; far = c.id; } }
      chosen.push(far); min = Math.min(min, farD);
    }
    if (min > bestMin) { bestMin = min; best = chosen; }
  }
  if (bestMin < 8) return false;
  // 주변이 가난한 시작 위치에는 자원을 채워 격차를 줄인다
  const target = Math.max(...best.map(id => startScore(map, id))) * 0.9;
  for (const id of best) {
    map.feature[id] = 0; map.resource[id] = 0;
    const spots = rng.shuffle(within(map, id, 2).filter(t => t !== id && map.resource[t] === 0 && isPassable(map, t)));
    while (startScore(map, id) < target && spots.length) {
      const t = spots.pop(), dry = map.terrain[t] === T.DESERT || map.terrain[t] === T.SNOW;
      if (dry) map.terrain[t] = T.PLAINS;
      map.resource[t] = map.relief[t] === 1 ? RES.iron : map.feature[t] ? RES.deer : rng.next() < 0.5 ? RES.wheat : RES.cattle;
    }
  }
  map.starts = rng.shuffle(best);
  return true;
}

export function seasOf(G) { // 바닷가 칸마다 이어진 바다의 크기. 갇힌 작은 물에 배를 띄우지 않으려고 쓴다
  if (G.seas) return G.seas; const size = new Int32Array(G.map.terrain.length), seen = new Uint8Array(size.length); for (let i = 0; i < size.length; i++) { if (seen[i] || G.map.terrain[i] !== T.COAST) continue; const q = [i]; seen[i] = 1; for (let k = 0; k < q.length; k++) for (const t of neighbors(G.map, q[k])) if (!seen[t] && G.map.terrain[t] === T.COAST) { seen[t] = 1; q.push(t); } for (const t of q) size[t] = q.length; } return G.seas = size;
}
export function landsOf(G) { // 칸마다 어느 땅덩어리에 속하는지
  if (G.lands) return G.lands; const id = new Int32Array(G.map.terrain.length).fill(-1); let n = 0;
  for (let i = 0; i < id.length; i++) { if (id[i] >= 0 || isWater(G.map, i)) continue; const q = [i]; id[i] = n; for (let k = 0; k < q.length; k++) for (const t of neighbors(G.map, q[k])) if (id[t] < 0 && !isWater(G.map, t)) { id[t] = n; q.push(t); } n++; } return G.lands = id;
}
