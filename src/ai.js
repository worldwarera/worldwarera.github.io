// AI 국가. 사람과 똑같이 자기 시야만 보고, 똑같은 명령으로만 움직인다. 나라마다 성격이 달라 노리는 승리도 다르다.
import { command, foundProblem, canEnter, citiesOf, atWar, power, buildProblem, itemCost, techProblem, polProblem, upgradeProblem, upgradeCost, upkeep, buyCost, coastal, hasResource, has, popCap, tradeSlots, SEC } from './sim.js';
import { UNITS, BUILDINGS, PROJECTS, GOVS, POLICIES, TECHS, TECH, unlocks } from './data.js';
import { tileYield, RESOURCES, isWater } from './mapgen.js';
import { neighbors, within, distance } from './hex.js';

const STYLES = [
  { name: 'war', atk: 3, army: 2, prod: 1.6, gold: 1, sci: 1, cul: 0.4, food: 1, rel: 0, aggr: 1 },
  { name: 'science', atk: 0.8, army: 0.6, prod: 1.3, gold: 1, sci: 3, cul: 0.7, food: 1.3, rel: 0.6, aggr: 0.3 },
  { name: 'culture', atk: 0.8, army: 0.6, prod: 1.1, gold: 1.1, sci: 1.3, cul: 3, food: 1.3, rel: 0.8, aggr: 0.2 },
  { name: 'trade', atk: 0.8, army: 0.7, prod: 1.2, gold: 2.4, sci: 1.4, cul: 1, food: 1.2, rel: 1.6, aggr: 0.25 },
];
const EVERY = 30;
export function runAI(G, isAI) {
  G.mind ??= G.nations.map(() => ({ style: STYLES[G.rng.int(STYLES.length)], next: {} }));
  for (let p = 0; p < G.nations.length; p++) if ((G.tick + p * 2) % EVERY === 0 && G.S[p].alive && !G.over && isAI(p)) think(G, p, G.mind[p]);
}
const every = (G, m, key, sec) => { if ((m.next[key] ?? 0) > G.tick) return false; m.next[key] = G.tick + sec * SEC * G.rng.range(0.85, 1.15); return true; };
const worth = (st, fx) => { let v = 0; for (const k in fx) v += fx[k] * ({ upkeep: -st.gold * 0.4, settler: -0.4, build: st.prod * 0.5, army: st.army * 0.6, wall: 0.4, heal: 0.2, growth: st.food * 0.6 }[k] ?? st[k] ?? 0.5); return v; };

function think(G, p, m) {
  const { map, rng } = G, s = G.S[p], st = m.style, fog = G.fog[p], units = G.units.filter(u => u.owner === p), cities = citiesOf(G, p), do_ = c => command(G, p, c) === '';
  if (!cities.length) return;
  if (!s.research) {
    const list = TECHS.filter(t => !techProblem(G, p, t.id)); // 지난 시대에 남긴 기술보다 지금 시대를 먼저
    if (list.length) { const val = t => { let v = t.era * 2 + rng.next(); for (const k in BUILDINGS) if (BUILDINGS[k].tech === t.id) { const b = BUILDINGS[k]; v += ((b.prod ?? 0) * st.prod + (b.gold ?? 0) * st.gold + (b.sci ?? 0) * st.sci * 1.5 + (b.cul ?? 0) * st.cul * 0.6 + (b.food ?? 0) * st.food + (b.cap ?? 0) * 0.6) / (3 + t.era * 2); } for (const k in UNITS) if (UNITS[k].tech === t.id) v += st.army * 0.35 * (s.war.size ? 2 : 1); return v; }; do_({ t: 'research', tech: list.map(t => [val(t), t.id]).sort((a, b) => b[0] - a[0])[0][1] }); }
  }
  if (every(G, m, 'politics', 25)) {
    if (!s.chaos) { const now = worth(st, GOVS[s.gov].fx) + GOVS[s.gov].era * 0.06, best = Object.keys(GOVS).filter(k => !polProblem(G, p, GOVS[k])).map(k => [worth(st, GOVS[k].fx) + GOVS[k].era * 0.06, k]).sort((a, b) => b[0] - a[0])[0]; if (best[1] !== s.gov && best[0] > now + 0.12) do_({ t: 'gov', id: best[1] }); }
    for (const kind of ['eco', 'mil', 'soc']) { const best = Object.keys(POLICIES).filter(k => POLICIES[k].kind === kind && !polProblem(G, p, POLICIES[k])).map(k => [worth(st, POLICIES[k].fx), k]).sort((a, b) => b[0] - a[0])[0]; if (best[1] !== s.pol[kind] && best[0] > worth(st, POLICIES[s.pol[kind]].fx) + 0.05) do_({ t: 'policy', id: best[1] }); }
  }
  diplomacy(G, p, m, do_);
  const army = units.filter(u => UNITS[u.kind].str && u.kind !== 'scout'), war = s.war.size > 0;
  produce(G, p, m, units, army, cities, do_);

  // 개량
  if (every(G, m, 'upgrade', 6)) for (const u of army) if (!upgradeProblem(G, u) && s.gold > upgradeCost(u) + (war ? 0 : 40)) { do_({ t: 'upgrade', unit: u.id }); break; }

  // 위협: 우리 도시 근처의 적
  const foes = war ? G.units.filter(u => atWar(G, p, u.owner) && fog[u.tile] === 2 && u.kind !== 'scout') : [];
  const threat = foes.map(u => ({ u, d: Math.min(...cities.map(c => distance(map, c.tile, u.tile))) })).filter(x => x.d <= 3).sort((a, b) => a.d - b.d).map(x => x.u);
  const claimed = new Set(); let front = null;
  if (war) front = pickFront(G, p, cities, army, m); else { m.front = null; m.go = false; }
  const guards = new Map(); for (const u of army) if (u.guard !== undefined) { if (cities.some(c => c.id === u.guard) && !guards.has(u.guard)) guards.set(u.guard, u); else u.guard = undefined; }
  for (const c of cities) if (!guards.has(c.id)) { const u = army.filter(x => x.guard === undefined && !UNITS[x.kind].dom).sort((a, b) => distance(map, a.tile, c.tile) - distance(map, b.tile, c.tile))[0]; if (u) { u.guard = c.id; guards.set(c.id, u); } }
  const field = army.filter(u => u.guard === undefined);
  if (front) { // 모였다가 함께 나아간다
    const rally = cities.map(c => [distance(map, c.tile, front.tile), c.tile]).sort((a, b) => a[0] - b[0])[0][1], near = field.filter(u => distance(map, u.tile, rally) <= 4 || distance(map, u.tile, front.tile) <= 4).length;
    if (!m.go && near >= Math.max(3, Math.min(9, field.length * 0.6))) m.go = true; if (m.go && field.length < 2) m.go = false; m.rally = rally;
  }
  let paths = 0;
  for (const u of units) {
    if (u.kind === 'settler') { settle(G, p, m, u, cities, claimed, do_); continue; }
    if (u.kind === 'scout') { if (!u.path.length && paths++ < 6) { const to = frontier(G, p, u); if (to >= 0) do_({ t: 'move', unit: u.id, to }); else if (s.era >= 3) do_({ t: 'disband', unit: u.id }); } continue; }
    const home = u.guard !== undefined && cities.find(c => c.id === u.guard), foe = threat.filter(f => distance(map, f.tile, u.tile) <= (home ? 2 : 8)).sort((a, b) => distance(map, a.tile, u.tile) - distance(map, b.tile, u.tile))[0];
    if (foe && distance(map, foe.tile, u.tile) > (UNITS[u.kind].range ?? 1) && (!home || G.at.get(home.tile)?.length > 1) && paths++ < 12) { if (u.goal !== foe.tile || !u.path.length) do_({ t: 'move', unit: u.id, to: foe.tile }); continue; }
    if (foe) continue;
    if (home) { if (u.tile !== home.tile && !u.path.length && paths++ < 12) do_({ t: 'move', unit: u.id, to: home.tile }); continue; }
    if (front) {
      const to = u.hp < 35 && distance(map, u.tile, front.tile) > 1 ? m.rally : m.go ? front.tile : m.rally, d = distance(map, u.tile, to), stop = m.go && to === front.tile ? UNITS[u.kind].range ?? 1 : 2;
      if (d > stop && (u.goal !== to || !u.path.length) && paths++ < 14) do_({ t: 'move', unit: u.id, to }); continue;
    }
    if (!u.path.length && rng.next() < 0.04 && paths++ < 6) { const near = within(map, rng.pick(cities).tile, 3).filter(t => fog[t] && canEnter(G, p, u.kind, t) && (UNITS[u.kind].dom || !isWater(map, t)) && G.owner[t] === p); if (near.length) do_({ t: 'move', unit: u.id, to: rng.pick(near) }); }
  }
}
function produce(G, p, m, units, army, cities, do_) {
  const s = G.S[p], st = m.style, war = s.war.size > 0, count = k => units.filter(u => u.kind === k).length + cities.reduce((a, c) => a + c.queue.filter(q => q === 'u:' + k).length, 0);
  const queuedArmy = cities.reduce((a, c) => a + c.queue.filter(q => q[0] === 'u' && !['u:settler', 'u:scout'].includes(q)).length, 0), have = army.length + queuedArmy;
  const want = cities.length * (0.8 + st.army * 0.45 + (war ? 1.2 : 0)) + 1, rich = s.inc.gold > 0 || s.gold > 150; let sites = null;
  for (const c of cities) {
    if (c.queue.length) continue; const can = k => !buildProblem(G, c, k); let pick = null;
    if (have < cities.length && can('u:warrior')) pick = bestUnit(G, c, st);
    else if (count('scout') < 1 && G.tick < 600 * SEC && s.era < 2) pick = 'u:scout';
    else if (!war && count('settler') < 1 + (cities.length > 3) && c.pop >= 2 && cities.length < 12 && (sites ??= findSites(G, p, cities)).length > count('settler')) pick = 'u:settler';
    if (!pick) for (const k in PROJECTS) if (can('p:' + k) && c === cities.slice().sort((a, b) => b.y.prod - a.y.prod)[0]) pick = 'p:' + k;
    if (!pick) {
      const opts = Object.keys(BUILDINGS).filter(k => can('b:' + k)).map(k => { const b = BUILDINGS[k], big = 0.6 + c.pop * 0.09; return ['b:' + k, ((b.food ?? 0) * st.food * 1.3 + ((b.prod ?? 0) + (b.prodP ?? 0) / 100 * c.y.prod) * st.prod * 1.4 + ((b.gold ?? 0) + (b.goldP ?? 0) / 100 * c.y.gold) * st.gold + ((b.sci ?? 0) + (b.sciP ?? 0) / 100 * c.y.sci) * st.sci * 1.4 + ((b.cul ?? 0) + (b.culP ?? 0) / 100 * c.y.cul) * st.cul * 0.8 + (b.cap && c.pop >= popCap(c) - 1 ? 9 : 0) + (b.wall ? (war ? 5 : 0.8) : 0) + (b.sea ? c.territory.filter(t => isWater(G.map, t)).length * 0.7 : 0)) * big / b.cost]; });
      if (have < want && rich) opts.push([bestUnit(G, c, st), 0.045 * st.army * (war ? 3 : 1) * (1 - have / want * 0.6)]);
      opts.sort((a, b) => b[1] - a[1]); if (opts.length && opts[0][1] > 0.002) pick = opts[0][0]; else if (rich && have < want * 1.3) pick = bestUnit(G, c, st);
    }
    if (pick) do_({ t: 'build', city: c.id, item: pick });
  }
  if (every(G, m, 'buy', 6)) for (let i = 0; i < 4; i++) { const c = cities.filter(x => x.queue.length && x.queue[0][0] !== 'p' && x.progress > 0 && x.progress < 1e8).sort((a, b) => (war ? (b.queue[0][0] === 'u') - (a.queue[0][0] === 'u') : 0) || buyCost(G, a) - buyCost(G, b))[0]; if (c && s.gold > buyCost(G, c) + (war ? 10 : 60 + s.era * 40)) do_({ t: 'buy', city: c.id }); else break; }
}
function bestUnit(G, c, st) {
  const p = c.owner, list = Object.keys(UNITS).filter(k => UNITS[k].str && k !== 'scout' && UNITS[k].dom !== 'sea' && !buildProblem(G, c, 'u:' + k)).filter(k => { const up = UNITS[k].up; return !(up && !buildProblem(G, c, 'u:' + up)); });
  const w = list.map(k => [k, UNITS[k].str * (UNITS[k].siege ? (G.S[p].war.size ? 1.3 : 0.6) : UNITS[k].range ? 1.1 : 1) * G.rng.range(0.6, 1.2)]); return 'u:' + (w.sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'warrior');
}
function diplomacy(G, p, m, do_) {
  const s = G.S[p], st = m.style, met = [...s.met].filter(o => G.S[o].alive), mine = power(G, p);
  for (const o of [...s.offers]) { const t = (G.tick - s.since[o]) / SEC; if (t > 60 && (power(G, o) > mine * 0.8 || G.rng.next() < 0.03 + t / 9000)) do_({ t: 'peace', to: o }); }
  for (const o of [...s.tradeOffers]) if (s.rel[o] > -15 && has(G, p, 'writing')) do_({ t: 'trade', to: o });
  if (G.vote && s.vote === null && G.tick > G.vote.end - 25 * SEC) { // 정말 가까운 나라가 있으면 그 나라를, 아니면 자기를 뽑는다
    const best = met.map(o => [s.rel[o], o]).sort((a, b) => b[0] - a[0])[0]; do_({ t: 'vote', to: best && best[0] > 62 ? best[1] : p }); }
  if (!every(G, m, 'diplomacy', 12)) return;
  for (const o of met) if (!s.war.has(o) && !s.trade.has(o) && s.trade.size < tradeSlots(G, p) && has(G, p, 'writing') && s.rel[o] > 0 && !G.S[o].tradeOffers.has(p) && G.rng.next() < 0.1 + st.rel * 0.25) { do_({ t: 'trade', to: o }); break; }
  if (st.rel > 1 && s.gold > 260 + s.era * 90 && met.length) do_({ t: 'gift', to: G.rng.pick(met) });
  for (const o of s.war) { const t = (G.tick - s.since[o]) / SEC; if (t > 150 && !G.S[o].offers.has(p) && (mine < power(G, o) * 0.8 || t > 300)) do_({ t: 'peace', to: o }); }
  // 전쟁은 초반 6분이 지나고, 힘이 앞서고, 사이가 나쁜 이웃이 있을 때만 고민한다
  if (s.war.size) m.next.war = G.tick + 240 * SEC; if (s.war.size || (m.next.war ?? 0) > G.tick || G.tick * G.speed < 540 * SEC || s.chaos) return; const cities = citiesOf(G, p);
  for (const o of met) {
    const near = G.cities.filter(c => c.owner === o && G.known[p].has(c.id)); if (!near.length) continue; const d = Math.min(...near.map(c => Math.min(...cities.map(x => distance(G.map, x.tile, c.tile))))); if (d > 11) continue;
    const ratio = mine / (power(G, o) + 8); if (ratio > 1.4 && s.rel[o] < 45 && G.rng.next() < st.aggr * 0.03 * Math.min(2.5, ratio) * (s.rel[o] < 0 ? 1.6 : 1)) { do_({ t: 'war', to: o }); return; }
  }
}
function pickFront(G, p, cities, army, m) {
  const old = m.front && G.cities.find(c => c.id === m.front); if (old && atWar(G, p, old.owner)) return old; m.go = false;
  const land = new Set(reachable(G, p, cities[0].tile)); const list = G.cities.filter(c => atWar(G, p, c.owner) && G.known[p].has(c.id)).map(c => [Math.min(...cities.map(x => distance(G.map, x.tile, c.tile))) + (neighbors(G.map, c.tile).some(t => land.has(t)) ? 0 : 30) + (c.b.includes('walls') ? 2 : 0), c]).filter(x => x[0] < 30 || has(G, p, 'sailing')).sort((a, b) => a[0] - b[0]);
  m.front = list[0]?.[1].id ?? null; return list[0]?.[1] ?? null;
}
function settle(G, p, m, u, cities, claimed, do_) {
  if (u.progress > 0) return; const { map } = G;
  if (u.site === u.tile && do_({ t: 'found', unit: u.id })) return;
  if (u.path.length && u.site !== undefined && !foundProblem(G, p, u.site)) { claimed.add(u.site); return; }
  const s = findSites(G, p, cities).filter(x => ![...claimed].some(t => distance(map, t, x.id) < 4)).map(x => ({ id: x.id, v: x.score - distance(map, x.id, u.tile) * 0.9 })).sort((a, b) => b.v - a.v);
  for (const x of s.slice(0, 3)) { u.site = x.id; if (x.id === u.tile || do_({ t: 'move', unit: u.id, to: x.id })) { claimed.add(x.id); return; } u.site = undefined; }
  if (!s.length && (u.idle = (u.idle ?? 0) + 1) > 40) do_({ t: 'disband', unit: u.id });
}
function findSites(G, p, cities) {
  const { map } = G, fog = G.fog[p], out = [];
  for (const id of reachable(G, p, cities[0].tile)) {
    if (isWater(map, id) || foundProblem(G, p, id)) continue; const home = Math.min(...cities.map(c => distance(map, c.tile, id))); if (home > 10) continue;
    let score = -home * 0.6; for (const t of within(map, id, 2)) { if (!fog[t] || G.owner[t] >= 0) continue; const y = tileYield(map, t, 0), r = RESOURCES[map.resource[t]]; score += (y[0] + y[1] * 1.3 + y[2] * 0.6 + (r && r.era === 0 ? 1 : 0)) * 0.45; }
    if (score > 4) out.push({ id, score });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 30);
}
function reachable(G, p, from) {
  const fog = G.fog[p], seen = new Uint8Array(fog.length), list = [from]; seen[from] = 1;
  for (let i = 0; i < list.length; i++) for (const n of neighbors(G.map, list[i])) if (!seen[n] && fog[n] && canEnter(G, p, 'warrior', n)) { seen[n] = 1; list.push(n); }
  return list;
}
function frontier(G, p, u) { // 가까운 순서로 보면서, 아직 모르는 땅과 맞닿은 칸을 찾는다
  const found = []; for (const t of reachable(G, p, u.tile)) if (t !== u.tile && G.owner[t] !== p && neighbors(G.map, t).some(n => !G.fog[p][n])) { found.push(t); if (found.length >= 6) break; }
  return found.length ? G.rng.pick(found) : -1;
}
