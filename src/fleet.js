// 군단이 배로 건너기: 바닷가에 모이고, 쉬는 배를 빌려 나눠 타고, 앞바다에서 만나 함께 내린다. 같은 대륙의 적에게도 바다로 돌아갈 수 있다
// c.sea = 배를 탈지, c.sail = { step: 'muster'|'board'|'sail', goal: 가려는 칸, pick·port: 타는 땅과 바다, off·drop: 내리는 바다와 땅, ports: 그 바다로 배를 보낼 수 있는 도시들, need: 건널 유닛 수, cap: 모인 배의 자리, lack: 모자란 배, go: 있는 배로 출발, at }
// ship.fleet = 이 배를 쓰고 있는 군단, u.boat = 타기로 한 배, u.shore = 배에서 내린 목적지
import { neighbors, within, distance } from './hex.js';
import { landsOf } from './mapgen.js';
import { UNITS, health } from './data.js';
import { SEC, approach, atWar, buildProblem, canEnter, cargo, citiesOf, hostileAt, land, order, room, slips } from './sim.js';
import { send } from './squad.js';
import { mayPass } from './war.js';

export const NEAR = 7; // 목표에서 이만큼 가까우면 배를 타지 않고 걸어간다
const LED = 1200, SHIPS = ['battleship', 'frigate', 'galley'], still = u => !u.path.length && !u.progress && u.drop === undefined;
const wet = (G, p, t) => G.fog[p][t] && canEnter(G, p, 'galley', t), dry = (G, p, t) => G.fog[p][t] && canEnter(G, p, 'warrior', t) && !G.cityAt.get(t);
export const shipKind = (G, p, ports) => SHIPS.find(k => citiesOf(G, p).some(c => (!ports || ports.includes(c.id)) && !buildProblem(G, c, 'u:' + k))) ?? ''; // 지금 만들 수 있는 가장 큰 배

function walk(G, p, from, max = 60) { // 걸어서 닿는 칸들과 걸음 수. 닫힌 국경은 지나지 못한다
  const m = new Map([[from, 0]]), q = [from]; for (let i = 0; i < q.length; i++) { const d = m.get(q[i]); if (d >= max) continue; for (const t of neighbors(G.map, q[i])) if (!m.has(t) && G.fog[p][t] && canEnter(G, p, 'warrior', t) && !(G.cityAt.get(t) && G.cityAt.get(t).owner !== p) && (G.owner[t] < 0 || mayPass(G, p, G.owner[t]) || atWar(G, p, G.owner[t]))) { m.set(t, d + 1); q.push(t); } } return m;
}
function landings(G, p, goal, bad) { // 내릴 만한 땅과 그 옆 바다
  const near = walk(G, p, goal, 12), own = G.owner[goal] === p, out = [];
  for (const t of within(G.map, goal, own ? 9 : 6)) { const d = distance(G.map, t, goal); if (!own && d < 2 || bad?.includes(t) || !near.has(t) || !dry(G, p, t) || hostileAt(G, p, t) || G.owner[t] >= 0 && !mayPass(G, p, G.owner[t]) && !atWar(G, p, G.owner[t])) continue; const w = neighbors(G.map, t).find(n => wet(G, p, n)); if (w !== undefined) out.push([Math.abs(near.get(t) - 3), w, t]); }
  return out.sort((a, b) => a[0] - b[0]);
}
function sea(G, p, goal, bad) { // 내릴 바다에서부터 배로 갈 수 있는 모든 칸까지의 거리와, 그때 내릴 곳
  const m = new Map(), q = []; for (const [, w, t] of landings(G, p, goal, bad)) if (!m.has(w)) { m.set(w, { d: 0, off: w, drop: t }); q.push(w); }
  for (let i = 0; i < q.length; i++) { const x = m.get(q[i]); for (const n of neighbors(G.map, q[i])) if (!m.has(n) && wet(G, p, n)) { m.set(n, { d: x.d + 1, off: x.off, drop: x.drop }); q.push(n); } } return m;
}
export function voyage(G, p, list, goal, bad) { // 어디서 타고 어디에 내릴지. 길이 없으면 null
  const ways = sea(G, p, goal, bad), aboard = list.find(u => u.in); if (!ways.size) return null; const foot = list.filter(u => !u.in && !UNITS[u.kind].dom);
  if (!foot.length) { const w = aboard && ways.get(aboard.tile); return w ? { pick: aboard.tile, port: aboard.tile, off: w.off, drop: w.drop } : null; }
  const n = new Map(); for (const u of foot) n.set(u.tile, (n.get(u.tile) ?? 0) + 1); const from = [...n].sort((a, b) => b[1] - a[1])[0][0], spots = walk(G, p, from);
  let best = null, low = Infinity; for (const [t, far] of spots) { if (!dry(G, p, t) || G.owner[t] !== p && far > 8) continue; for (const w of neighbors(G.map, t)) { const x = ways.get(w); if (!x) continue; const v = far + x.d * 0.6; if (v < low) { low = v; best = { pick: t, port: w, off: x.off, drop: x.drop }; } } } if (best) best.ports = citiesOf(G, p).filter(c => slips(G, c).some(t => ways.has(t))).map(c => c.id); return best;
}
const docks = (G, p, port, side) => { const id = landsOf(G); return within(G.map, port, 3).filter(t => wet(G, p, t) && neighbors(G.map, t).some(n => id[n] === id[side] && dry(G, p, n) && !hostileAt(G, p, n))).sort((a, b) => distance(G.map, a, port) - distance(G.map, b, port)); };
export const release = (G, id) => { for (const s of G.units) if (s.fleet === id) s.fleet = 0; }; // 빌린 배를 돌려준다
function claim(G, p, c, need, port) { // 쉬는 배를 빌린다. 우리 군단의 배, 가까운 배부터
  const all = G.units.filter(u => u.owner === p && UNITS[u.kind].hold), mine = all.filter(u => u.fleet === c.id); let cap = mine.reduce((n, s) => n + room(G, s), 0);
  const busy = s => s.corps && s.corps !== c.id && G.S[p].corps.some(x => x.id === s.corps && (x.order === 'attack' || x.push || x.sail));
  for (const s of all.filter(s => !s.fleet && !busy(s) && still(s) && health(s) > 0.4 && !cargo(G, s).length && !G.units.some(u => u.board === s.id) && G.tick - (s.led ?? -1e9) > LED && !(s.far > G.tick)).sort((a, b) => (b.corps === c.id) - (a.corps === c.id) || distance(G.map, a.tile, port) - distance(G.map, b.tile, port))) {
    if (cap >= need) break; const from = s.tile; if (from !== port && !order(G, s, port)) { s.far = G.tick + 30 * SEC; continue; } s.fleet = c.id; if (s.corps !== c.id) s.base ??= from; mine.push(s); cap += room(G, s);
  } return mine;
}
const berth = (G, ships, spots) => { ships.forEach((s, i) => { const t = spots[i % Math.max(1, spots.length)]; if (t !== undefined && still(s) && s.tile !== t) order(G, s, t); }); }, at = (G, s, t) => distance(G.map, s.tile, t) <= 4 && still(s);

// 한 번에 한 걸음씩 돌본다. list = 군단의 육군, goal = 목표 칸, wait = 전쟁 준비 시간이 남았는지. 이미 건넌 유닛을 돌려준다
export function cross(G, p, c, list, goal, wait, close = NEAR) {
  const { map } = G, id = landsOf(G); for (const u of list) { if (u.in) u.shore = -1; else if (id[u.tile] === id[goal] && (u.shore === -1 || distance(map, u.tile, goal) <= close)) u.shore = goal; }
  const here = list.filter(u => u.shore === goal), rest = list.filter(u => u.shore !== goal); if (!rest.length) { if (c.sail) { release(G, c.id); c.sail = null; } return here; }
  let S = c.sail; if (!S || S.goal !== goal || S.none && G.tick - S.at > 10 * SEC) { const v = voyage(G, p, rest, goal, S?.goal === goal ? S.bad : null); S = c.sail = { goal, at: G.tick, bad: S?.goal === goal ? S.bad : [], go: false, need: rest.length, cap: 0, lack: 0, ...(v ? { ...v, step: rest.some(u => u.in) ? 'sail' : 'muster' } : { none: true }) }; if (S.step === 'sail') for (const u of rest) { const s = u.in && G.units.find(x => x.id === u.in); if (s) s.fleet = c.id; } }
  if (S.none) return here; const late = (G.tick - S.at) / SEC, to = step => { S.step = step; S.at = G.tick; }, foot = rest.filter(u => !u.in);
  if (S.step === 'muster') {
    const go = foot.filter(u => still(u) && !u.board && !u.plan?.length && distance(map, u.tile, S.pick) > 3); if (go.length) send(G, go, S.pick); const ships = claim(G, p, c, foot.length, S.port); berth(G, ships, docks(G, p, S.port, S.pick));
    const lone = !foot.length && G.units.find(s => rest.some(u => u.in === s.id) && still(s) && G.tick - (s.led ?? -1e9) > LED); if (lone) { lone.fleet = c.id; to('sail'); return here; } const near = foot.filter(u => distance(map, u.tile, S.pick) <= 5).sort((a, b) => distance(map, a.tile, S.pick) - distance(map, b.tile, S.pick)), all = ships.reduce((n, s) => n + room(G, s), 0), ready = ships.filter(s => at(G, s, S.port)), cap = ready.reduce((n, s) => n + room(G, s), 0), kind = shipKind(G, p, S.ports);
    S.need = foot.length; S.cap = all; S.lack = Math.ceil(Math.max(0, foot.length - all) / (UNITS[kind || 'galley'].hold)); if (!cap || !near.length || here.length && foot.length < 4 && late < 60) return here;
    const full = cap >= foot.length && (near.length >= foot.length * 0.8 || late > 70), part = S.go && (near.length >= Math.min(cap, foot.length) * 0.8 || late > 40) && ready.length === ships.length; if (!full && !part) return here;
    const left = near.slice(); for (const s of ready) for (const u of left.splice(0, room(G, s))) u.boat = s.id; for (const u of left) u.boat = 0; to('board'); return here;
  }
  if (S.step === 'board') {
    const out = foot.filter(u => u.boat), ship = u => G.units.find(s => s.id === u.boat && s.fleet === c.id); for (const u of out) if (!u.board && still(u)) { const s = ship(u); if (!s || !approach(G, u, s)) u.boat = 0; } const on = rest.some(u => u.in);
    if (!out.length || late > 35) { for (const u of out) { u.boat = 0; if (u.board) { u.board = 0; u.path = u.path.slice(0, u.progress > 0 ? 1 : 0); } } to(on ? 'sail' : 'muster'); } return here;
  }
  const ships = G.units.filter(s => s.fleet === c.id && cargo(G, s).length); if (!ships.length) { S.go = false; to('muster'); return here; } // 다 내렸다. 남은 유닛이 있으면 배가 다시 태우러 간다
  const meet = ships.filter(s => distance(map, s.tile, S.off) <= 4); if (wait || meet.length < ships.length && late < 120) { berth(G, ships.filter(s => distance(map, s.tile, S.off) > 3), docks(G, p, S.off, S.drop)); return here; }
  let bad = 0; for (const s of meet) if (still(s) && land(G, s, S.drop)) bad++; if (bad) S.tries = (S.tries ?? 0) + 1; if (S.tries > 5) { S.bad.push(S.drop); const v = voyage(G, p, ships.flatMap(s => cargo(G, s)), goal, S.bad); if (v) Object.assign(S, v, { tries: 0, at: G.tick }); else S.bad = []; } return here;
}
export function escort(G, p, list, T, wait) { // 군단에 든 배: 태울 일이 없으면 바닷가 목표를 포격하거나, 우리 도시에 다가온 적 배를 쫓는다
  const free = list.filter(s => !s.fleet && still(s) && !s.plan?.length && !cargo(G, s).length); if (!free.length) return; const hurt = free.filter(s => health(s) < 0.4), ok = free.filter(s => !hurt.includes(s));
  const home = u => citiesOf(G, p).map(c => c.tile).sort((a, b) => distance(G.map, a, u.tile) - distance(G.map, b, u.tile)).slice(0, 4).map(t => within(G.map, t, 3).find(n => wet(G, p, n))).find(t => t !== undefined); for (const s of hurt) { const t = home(s); if (t !== undefined && distance(G.map, s.tile, t) > 2) order(G, s, t); }
  if (!ok.length) return; if (T && !wait) { const go = ok.filter(s => { const r = UNITS[s.kind].range; return distance(G.map, s.tile, T.tile) > r && within(G.map, T.tile, r).some(t => wet(G, p, t)); }); if (go.length) send(G, go, T.tile); return; }
  let foe; for (const [t, l] of G.at) if (G.fog[p][t] === 2 && wet(G, p, t) && l[0].owner !== p && hostileAt(G, p, t) && citiesOf(G, p).some(c => distance(G.map, c.tile, t) <= 5)) { foe = t; break; } if (foe !== undefined) { const go = ok.filter(s => distance(G.map, s.tile, foe) > UNITS[s.kind].range && distance(G.map, s.tile, foe) < 16); if (go.length) send(G, go, foe); }
}
