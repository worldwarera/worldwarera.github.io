// AI 국가. 사람과 똑같이 자기 시야(안개)만 보고, 똑같은 명령으로만 움직인다.
import { command, foundProblem, UNITS } from './sim.js';
import { isPassable, tileYield, RESOURCES } from './mapgen.js';
import { neighbors, within, distance } from './hex.js';

const EVERY = 20; // 1초에 한 번 생각한다
export function runAI(G, isAI) {
  for (let p = 0; p < G.nations.length; p++) if (isAI(p) && (G.tick + p * 3) % EVERY === 0) think(G, p);
}
function think(G, p) {
  const { map, rng } = G, fog = G.fog[p], units = G.units.filter(u => u.owner === p), cities = G.cities.filter(c => c.owner === p), count = k => units.filter(u => u.kind === k).length;
  // 생산: 정찰병 하나, 도시마다 수비병 하나, 나머지는 개척자
  const queued = k => cities.reduce((s, c) => s + c.queue.filter(q => q === k).length, 0);
  let sites = null; const bestSites = () => sites ??= findSites(G, p, cities);
  for (const c of cities) {
    if (c.queue.length) continue;
    const settlers = count('settler') + queued('settler'), kind = count('scout') + queued('scout') < 1 && G.tick < 20 * 600 ? 'scout' : count('warrior') + queued('warrior') < cities.length ? 'warrior'
      : settlers < 2 && bestSites().length > settlers ? 'settler' : count('warrior') + queued('warrior') < cities.length * 2 ? 'warrior' : null;
    if (kind) command(G, p, { t: 'build', city: c.id, kind });
  }
  const claimed = new Set();
  for (const u of units) {
    if (u.kind === 'settler') {
      if (u.progress > 0) continue;
      if (u.site === u.tile && !foundProblem(G, p, u.tile)) { command(G, p, { t: 'found', unit: u.id }); continue; }
      if (u.path.length && u.site !== undefined && !foundProblem(G, p, u.site)) { claimed.add(u.site); continue; }
      const s = bestSites().filter(x => ![...claimed].some(t => distance(map, t, x.id) < 4)).map(x => ({ id: x.id, v: x.score - distance(map, x.id, u.tile) * 0.9 })).sort((a, b) => b.v - a.v);
      for (const x of s.slice(0, 3)) { u.site = x.id; if (x.id === u.tile || !command(G, p, { t: 'move', unit: u.id, to: x.id })) { claimed.add(x.id); break; } u.site = undefined; }
    } else if (u.path.length) continue;
    else if (u.kind === 'scout') { const to = frontier(G, p, u.tile); if (to >= 0) command(G, p, { t: 'move', unit: u.id, to }); }
    else {
      // 전사: 수비병이 없는 도시로 가고, 남으면 영토 주변을 순찰한다
      const bare = cities.find(c => !units.some(o => o.kind === 'warrior' && o !== u && (o.tile === c.tile || o.guard === c.id)));
      if (u.guard === undefined && bare) u.guard = bare.id;
      const home = cities.find(c => c.id === u.guard);
      if (home) { if (u.tile !== home.tile) command(G, p, { t: 'move', unit: u.id, to: home.tile }); }
      else if (rng.next() < 0.15 && cities.length) { const near = within(map, rng.pick(cities).tile, 4).filter(t => fog[t] && isPassable(map, t)); if (near.length) command(G, p, { t: 'move', unit: u.id, to: rng.pick(near) }); }
    }
  }
}
function findSites(G, p, cities) {
  const { map } = G, fog = G.fog[p], out = [], reach = reachable(G, p, cities[0]?.tile ?? 0);
  for (const id of reach) {
    if (foundProblem(G, p, id)) continue;
    const home = Math.min(...cities.map(c => distance(map, c.tile, id))); if (home > 12) continue;
    let score = -home * 0.5;
    for (const t of within(map, id, 1)) { if (!fog[t] || G.owner[t] >= 0) continue; const y = tileYield(map, t, 0), r = RESOURCES[map.resource[t]]; score += y[0] + y[1] * 1.3 + y[2] * 0.6 + (r && r.era === 0 ? 1 : 0); }
    if (score > 4) out.push({ id, score });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 40);
}
function reachable(G, p, from) {
  const fog = G.fog[p], seen = new Uint8Array(fog.length), list = [from]; seen[from] = 1;
  for (let i = 0; i < list.length; i++) for (const n of neighbors(G.map, list[i])) if (!seen[n] && fog[n] && isPassable(G.map, n)) { seen[n] = 1; list.push(n); }
  return list;
}
// 가까운 순서로 보면서, 아직 모르는 땅과 맞닿은 칸을 찾는다
function frontier(G, p, from) {
  const found = [];
  for (const t of reachable(G, p, from)) if (t !== from && neighbors(G.map, t).some(n => !G.fog[p][n])) { found.push(t); if (found.length >= 6) break; }
  return found.length ? G.rng.pick(found) : -1;
}
