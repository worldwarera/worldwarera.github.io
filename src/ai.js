// AI 국가. 사람과 똑같이 자기 시야만 보고, 똑같은 명령으로만 움직인다. 나라마다 성격이 달라 노리는 승리도 다르다.
import { LINES, command, foundProblem, canEnter, citiesOf, cityMax, wallOf, atWar, power, buildProblem, itemCost, techProblem, polProblem, upgradeProblem, upgradeCost, upkeep, cityKeep, buildKeep, friendsOf, buyCost, coastal, portOk, hasResource, has, popCap, tradeSlots, routeProblem, capLost, moveProblem, say, sayAll, SEC } from './sim.js';
import { TAX_MIN, taxOf, burden, masterOf, volunteerProblem, vowProblem, helpers, waitsFor, deciders, agrees, agitateProblem, agitateCost, stirProblem, stirCost, occupied, allyBloc, judge, counterOf, answer, sendOffer, offerProblem, warProblem, hostile, pleaProblem, revoltProblem, spareAll, resInfo, subjectsOf, emptySide, countRes, cleanDeal, payments, dealValue } from './diplomacy.js';
import { maxReligions, guarded, openTo, religionOf, foundReligionProblem, reformProblem, banned, banProblem, heretic, missionaryProblem, missionaryCost, feastProblem, feastCost, preach } from './religion.js';
import { health, might, UNITS, BUILDINGS, PROJECTS, GOVS, POLICIES, BELIEFS, TECHS, TECH, LEVELS, levelOf } from './data.js';
import { tileYield, RESOURCES, isWater, landsOf } from './mapgen.js';
import { neighbors, within, distance } from './hex.js';
import { packOf } from './squad.js';
import { techPlan } from './plan.js';
import { drive } from './corps.js';
import { joinFight } from './tactics.js';
import { clash, foesOf, isRebel, landReach, mayPass, speechProblem, speechCost } from './war.js';
import { EVENTS, ROLES, moodOf, sootheProblem, sootheCost } from './home.js';
import { feastGold } from './religion.js';
import { alarm, sameAlarm, selfLead, edges, strong, lead, danger, rivalOf, commonFoe } from './rival.js';

// 노리는 승리(aim)마다 아끼는 것이 다르다
const STYLES = [
  { aim: 'conquest', atk: 3, army: 2, prod: 1.6, gold: 1, sci: 1, cul: 0.4, food: 1, rel: 0, aggr: 1, faith: 0.5, spread: 0.1 },
  { aim: 'science', atk: 0.8, army: 0.6, prod: 1.3, gold: 1, sci: 3, cul: 0.7, food: 1.3, rel: 0.6, aggr: 0.3, faith: 0.4, spread: 0.1 },
  { aim: 'culture', atk: 0.8, army: 0.6, prod: 1.1, gold: 1.1, sci: 1.3, cul: 3, food: 1.3, rel: 0.8, aggr: 0.2, faith: 1, spread: 0.4 },
  { aim: 'religion', atk: 1, army: 0.8, prod: 1.2, gold: 1, sci: 1.2, cul: 1.4, food: 1.3, rel: 0.9, aggr: 0.3, faith: 3, spread: 2.5 },
];
const short = (G, p, k) => { const n = G.units.reduce((a, u) => a + (u.owner === p && u.kind === k), 0); return n > 0 && n % packOf(k) > 0; }; // 한 칸을 다 채우지 못한 종류
const TEMPER = [{}, { gold: 1.7, rel: 1.5 }, { aggr: 1.5, army: 1.2 }, { food: 1.2, aggr: 0.7 }], temper = (st, rng) => { const t = { ...st }, k = rng.pick(TEMPER); for (const q in k) t[q] *= k[q]; return t; }; // 같은 승리를 노려도 장사꾼, 싸움꾼, 조심스러운 나라가 있다
let bot = () => true; // 이 국가를 AI가 이끄는지
export function runAI(G, isAI) {
  bot = isAI;
  if (!G.mind) { const aims = G.rng.shuffle(G.nations.map((_, i) => i % STYLES.length)); G.mind = aims.map(k => ({ style: temper(STYLES[k], G.rng), next: {}, since: {}, rival: -1, prey: -1, told: {}, lv: LEVELS.hard })); } // 처음에 노릴 승리를 고르게 나눠 뽑는다. // 난이도는 결정하는 속도만 바꾼다
  for (let p = 0; p < G.mind.length; p++) { const m = G.mind[p]; if (G.tick % 20 === 0) { G.bots ??= new Set(); if (isAI(p)) G.bots.add(p); else G.bots.delete(p); } m.lv = LEVELS[levelOf(G.opts, p)]; if ((G.tick + p * 2) % m.lv.think === 0 && G.S[p].alive && !G.over && isAI(p)) think(G, p, m); }
}
const every = (G, m, key, sec) => { if ((m.next[key] ?? 0) > G.tick) return false; m.next[key] = G.tick + sec * m.lv.slow * SEC * G.rng.range(0.85, 1.15); return true; };
const ripe = (G, m, key, on, sec) => { if (!on) { delete m.since[key]; return false; } m.since[key] ??= G.tick; return G.tick - m.since[key] >= sec * SEC; }; // 고를 것이 생기고 나서 그만큼 망설였는지
const worth = (st, fx) => { let v = 0; for (const k in fx) v += fx[k] * ({ upkeep: -st.gold * 0.4, settler: -0.4, build: st.prod * 0.5, army: st.army * 0.6, wall: 0.4, heal: 0.2, growth: st.food * 0.6 }[k] ?? st[k] ?? 0.5); return v; };

function think(G, p, m) {
  const { map, rng } = G, s = G.S[p], st = m.style, fog = G.fog[p], units = G.units.filter(u => u.owner === p), cities = citiesOf(G, p), do_ = c => command(G, p, c) === '';
  if (!cities.length) return;
  if (ripe(G, m, 'tech', !s.research, m.lv.tech)) {
    const list = TECHS.filter(t => !techProblem(G, p, t.id)); // 지난 시대에 남긴 기술보다 지금 시대를 먼저
    if (list.length) { const plan = techPlan(s, st.aim), val = t => { let v = t.era * 2 + rng.next(); for (const k in BUILDINGS) if (BUILDINGS[k].tech === t.id) { const b = BUILDINGS[k]; v += ((b.prod ?? 0) * st.prod + (b.gold ?? 0) * st.gold + (b.sci ?? 0) * st.sci * 1.5 + (b.cul ?? 0) * st.cul * 0.6 + (b.faith ?? 0) * st.faith * 0.6 + (b.food ?? 0) * st.food + (b.cap ?? 0) * 0.6) / (3 + t.era * 2); } for (const k in UNITS) if (UNITS[k].tech === t.id) v += st.army * 0.35 * (s.war.size ? 2 : 1); const at = plan.indexOf(t.id); return v + (at < 0 ? 0 : Math.max(0, 5 - at)); }; do_({ t: 'research', tech: list.map(t => [val(t), t.id]).sort((a, b) => b[0] - a[0])[0][1] }); }
  }
  if (every(G, m, 'politics', 25)) {
    if (!s.chaos) { const now = worth(st, GOVS[s.gov].fx) + GOVS[s.gov].era * 0.06, best = Object.keys(GOVS).filter(k => !polProblem(G, p, GOVS[k])).map(k => [worth(st, GOVS[k].fx) + GOVS[k].era * 0.06, k]).sort((a, b) => b[0] - a[0])[0]; if (best[1] !== s.gov && best[0] > now + 0.12) do_({ t: 'gov', id: best[1] }); }
    for (const kind of ['eco', 'mil', 'soc']) { const best = Object.keys(POLICIES).filter(k => POLICIES[k].kind === kind && !polProblem(G, p, POLICIES[k])).map(k => [worth(st, POLICIES[k].fx), k]).sort((a, b) => b[0] - a[0])[0]; if (best[1] !== s.pol[kind] && best[0] > worth(st, POLICIES[s.pol[kind]].fx) + 0.05) do_({ t: 'policy', id: best[1] }); }
  }
  if (every(G, m, 'scheme', 12)) scheme(G, p, m, cities, do_); if (every(G, m, 'strike', 5)) restrain(G, p, m, cities, do_); diplomacy(G, p, m, do_); if (every(G, m, 'religion', 4)) religion(G, p, m, units, cities, do_);
  const army = units.filter(u => UNITS[u.kind].str && u.kind !== 'scout'), war = s.war.size > 0;
  produce(G, p, m, units, army, cities, do_);

  // 개량
  if (every(G, m, 'thrift', 5) && s.gold < 15 && s.inc.gold < 0) { const u = army.filter(u => !u.in && G.tick - u.last > 10 * SEC).sort((a, b) => UNITS[a.kind].str - UNITS[b.kind].str)[0]; if (u) do_({ t: 'disband', unit: u.id }); } // 빚을 지면서 군대를 공짜로 거느리지 않는다
  if (every(G, m, 'upgrade', 6)) for (const u of army) if (!upgradeProblem(G, u) && s.gold > upgradeCost(u) + (war ? 0 : 40)) { do_({ t: 'upgrade', unit: u.id }); break; }

  // 위협: 우리 도시 근처의 적
  const foes = war ? G.units.filter(u => atWar(G, p, u.owner) && fog[u.tile] === 2 && u.kind !== 'scout') : [];
  const threat = foes.map(u => ({ u, d: Math.min(...cities.map(c => distance(map, c.tile, u.tile))) })).filter(x => x.d <= 3).sort((a, b) => a.d - b.d).map(x => x.u);
  const claimed = new Set(); let front = null;
  if (war) front = pickFront(G, p, cities, army, m); else { m.front = null; m.go = false; }
  const guards = m.guards = new Map(); for (const u of army) if (u.guard !== undefined) { if (cities.some(c => c.id === u.guard && !(war && wallOf(c))) && !guards.has(u.guard)) guards.set(u.guard, u); else u.guard = undefined; }
  for (const c of cities) if (!guards.has(c.id) && !(war && wallOf(c))) { /* 전쟁 중에는 성벽 있는 도시가 스스로 지키고 군대는 앞으로 나간다 */ const u = army.filter(x => x.guard === undefined && !UNITS[x.kind].dom && !x.in && lands(G)[x.tile] === lands(G)[c.tile]).sort((a, b) => distance(map, a.tile, c.tile) - distance(map, b.tile, c.tile))[0]; if (u) { u.guard = c.id; guards.set(c.id, u); } }
  const field = army.filter(u => u.guard === undefined && UNITS[u.kind].dom !== 'sea'), id = lands(G), walks = (u, t) => !!UNITS[u.kind].dom || id[u.tile] === id[t]; // 배 없이 걸어갈 수 있는지
  if (every(G, m, 'home', 3)) homeland(G, p, m, cities, do_);
  if (front) { // 모였다가 함께 나아간다
    const rally = cities.map(c => [distance(map, c.tile, front.tile), c.tile]).sort((a, b) => a[0] - b[0])[0][1], near = field.filter(u => distance(map, u.tile, rally) <= 5 || distance(map, u.tile, front.tile) <= 4).length;
    if (!m.go && near >= Math.max(3, Math.min(9 + wallOf(front) * 4, field.length * 0.6)) && clash(G, p, front.owner)) m.go = true; if (m.go && field.length < 2) m.go = false; m.rally = rally; if (m.driven !== front.id) { m.driven = front.id; m.drv = { at: G.tick }; }
  }
  const trips = new Map(), go = (u, to) => { u.aim = to; trips.set(to, [...(trips.get(to) ?? []), u.id]); }, idle = u => !u.path.length && !u.plan?.length; // 같은 곳으로 가는 유닛은 한 번에 명령해서 부대로 뭉친다
  const ships = army.filter(u => UNITS[u.kind].dom === 'sea'), busy = front ? sail(G, p, m, front, field, ships, cities, go, idle, do_) : (m.sail = null, new Set()); for (const x of taxi(G, p, m, units, ships, cities, idle, do_)) busy.add(x); for (const x of merchant(G, p, m, ships, busy, idle, do_)) busy.add(x);
  let paths = 0; const strikers = [], watch = [];
  for (const u of units) {
    if (u.in || busy.has(u.id)) continue;
    if (u.kind === 'settler') { settle(G, p, m, u, cities, claimed, do_); continue; }
    if (u.kind === 'missionary') continue;
    if (UNITS[u.kind].dom === 'sea') { if (paths < 40 && patrol(G, p, u, front, foes, cities, go, idle, do_)) paths++; continue; }
    if (u.kind === 'scout') { if (!u.path.length && paths++ < 6) { const to = frontier(G, p, u); if (to >= 0) do_({ t: 'move', unit: u.id, to }); else if (s.era >= 3) do_({ t: 'disband', unit: u.id }); } continue; }
    const home = u.guard !== undefined && cities.find(c => c.id === u.guard), foe = threat.filter(f => distance(map, f.tile, u.tile) <= (home ? 2 : 8) && walks(u, f.tile)).sort((a, b) => distance(map, a.tile, u.tile) - distance(map, b.tile, u.tile))[0];
    if (foe) { watch.push(u); if (distance(map, foe.tile, u.tile) > 6 && idle(u) && paths++ < 40) go(u, foe.tile); continue; }
    if (home) { if (distance(map, u.tile, home.tile) > 2 && idle(u) && paths++ < 40) go(u, home.tile); continue; }
    if (front) {
      if (UNITS[u.kind].dom !== 'air' && walks(u, front.tile)) { strikers.push(u); continue; }
      const to = m.go && walks(u, front.tile) || distance(map, u.tile, front.tile) <= 1 ? front.tile : m.rally; if (!walks(u, to)) continue; const d = distance(map, u.tile, to), stop = m.go && to === front.tile ? UNITS[u.kind].range ?? 1 : 5; // 도시에 다 들어가지 못하면 둘레에 선다
      if (d > stop && (u.aim !== to || idle(u)) && paths++ < 40) go(u, to); continue;
    }
    if (idle(u) && rng.next() < 0.03 && paths++ < 6) { const near = within(map, rng.pick(cities).tile, 3).filter(t => fog[t] && canEnter(G, p, u.kind, t) && (UNITS[u.kind].dom || !isWater(map, t)) && G.owner[t] === p && walks(u, t)); if (near.length) { const to = rng.pick(near); for (const x of field) if (x.tile === u.tile && x.kind === u.kind && idle(x)) go(x, to); } }
  }
  for (const [to, ids] of trips) do_({ t: 'move', units: ids, to });
  if (watch.length) joinFight(G, p, watch.filter(u => threat.some(f => distance(map, f.tile, u.tile) <= 6)), [...new Set(threat.map(f => f.tile))]);
  if (strikers.length) drive(G, p, strikers, { order: strikers.length > 1 || m.drv.phase === 'storm' ? 'attack' : 'hold', target: front }, m.drv);
}
function homeland(G, p, m, cities, do_) { // 내정: 사건에 답하고, 불만인 도시를 달래고, 도시 역할을 정한다
  const s = G.S[p], st = m.style, war = foesOf(G, p).length; if (s.ev && G.tick - s.ev.at > (3 + s.ev.at % 5) * m.lv.slow * SEC) { const E = EVENTS[s.ev.id], rich = !s.ev.cost || s.gold > s.ev.cost * 1.3; if (!do_({ t: 'event', yes: rich && G.rng.next() < E.ai })) do_({ t: 'event', yes: false }); }
  for (const c of cities) if ((c.anger ?? 0) > 30 && !sootheProblem(G, p, c) && s.gold > sootheCost(G, p, c) * 1.1) do_({ t: 'soothe', city: c.id });
  if (war && s.sup < 42 && !speechProblem(G, p) && s.gold > speechCost(G, p) * 1.3) do_({ t: 'speech' }); const sad = cities.filter(c => moodOf(c) === 0).length; if (!s.feast && sad > 1 && sad >= cities.length * 0.3 && s.gold > feastGold(G, p) * 1.5) do_({ t: 'feast', gold: true });
  if (every(G, m, 'roles', 45) || cities.some(c => !c.role)) for (const c of cities) { const r = c.pop < 5 ? 'farm' : war && st.aim === 'conquest' ? 'army' : s.inc.gold < 1 ? 'trade' : st.aim === 'science' || st.aim === 'culture' ? c.id % 3 ? 'study' : 'work' : c.id % 3 ? 'work' : 'trade'; if (r !== c.role) do_({ t: 'role', city: c.id, role: r }); }
  if (every(G, m, 'pass', 40)) for (const o of s.met) if (G.S[o].alive && !atWar(G, p, o)) { const on = s.pass.has(o); if (!on && s.rel[o] >= 45 && o !== m.rival) do_({ t: 'pass', to: o, on: true }); else if (on && s.rel[o] < 15) do_({ t: 'pass', to: o, on: false }); }
}
const lands = landsOf;
function sail(G, p, m, front, field, ships, cities, go, idle, do_) { // 바다 건너로 쳐들어갈 때는 항구에 모여 배에 타고, 적의 바닷가에 함께 내린다
  const { map } = G, id = lands(G), there = id[front.tile], busy = new Set(), home = field.filter(u => !u.in && !isWater(map, u.tile) && id[u.tile] !== there && health(u) >= 0.35), near = c => distance(map, c.tile, front.tile);
  const base = cities.some(c => id[c.tile] === there); if (!base) for (const u of field) if (!u.in && id[u.tile] === there) { busy.add(u.id); const d = distance(map, u.tile, front.tile); if (d > (UNITS[u.kind].range ?? 1) && (u.aim !== front.tile || idle(u))) go(u, front.tile); } // 이미 건너간 군대는 바로 나아간다
  if (base && home.length < 4) { m.sail = null; return busy; } m.over = G.tick; if ((m.rest ?? 0) > G.tick) return busy; // 건너편에 도시가 있어도 군대는 배로 보낸다
  const S = m.sail ??= { at: G.tick, go: false, port: null, ships: [] }, port = cities.find(c => c.id === S.port) ?? cities.filter(c => coastal(G, c)).map(c => [near(c) - 3 * Math.min(4, home.filter(u => id[u.tile] === id[c.tile]).length), c]).sort((a, b) => a[0] - b[0])[0]?.[1];
  const aboard = s => field.filter(u => u.in === s.id).length, load = l => l.reduce((n, s) => n + aboard(s), 0); let fleet = ships.filter(s => S.ships.includes(s.id)); if (!port) { m.sail = null; return busy; } S.port = port.id;
  const men = home.filter(u => id[u.tile] === id[port.tile]).sort((a, b) => distance(map, a.tile, port.tile) - distance(map, b.tile, port.tile)), hold = l => l.reduce((n, s) => n + UNITS[s.kind].hold, 0), fail = () => { m.sail = null; m.rest = G.tick + 60 * SEC; };
  if (!S.go) for (const s of ships.filter(s => health(s) >= 0.5 && !fleet.includes(s)).sort((a, b) => aboard(b) - aboard(a) || distance(map, a.tile, port.tile) - distance(map, b.tile, port.tile))) if (aboard(s) || fleet.length < 5 && hold(fleet) < men.length) fleet.push(s);
  S.ships = fleet.map(s => s.id); if (!fleet.length) { if (G.tick - S.at > 120 * SEC || !portOk(G, port) || !has(G, p, 'sailing')) fail(); else for (const u of men) { busy.add(u.id); if (distance(map, u.tile, port.tile) > 5 && (u.aim !== port.tile || idle(u))) go(u, port.tile); } return busy; } for (const s of fleet) busy.add(s.id);
  if (S.go) { const full = fleet.filter(aboard); if (!full.length) { m.sail = null; return busy; } if (G.tick - S.at > 240 * SEC) { for (const s of full) do_({ t: 'unload', units: [s.id] }); fail(); return busy; } const rest = full.filter(s => idle(s) && s.drop === undefined); if (rest.length && !do_({ t: 'move', units: rest.map(s => s.id), to: front.tile }) && G.tick - S.at > 20 * SEC) { for (const s of rest) do_({ t: 'move', units: [s.id], to: port.tile }); fail(); } return busy; }
  const crew = men.slice(0, hold(fleet) - load(fleet)); for (const u of crew) { busy.add(u.id); if (!u.board && distance(map, u.tile, port.tile) > 3 && (u.aim !== port.tile || idle(u))) go(u, port.tile); }
  for (const s of fleet) { const d = distance(map, s.tile, port.tile); if (d > 2 && (s.aim !== port.tile || idle(s))) { const dock = within(map, port.tile, 2).filter(t => isWater(map, t) && canEnter(G, p, s.kind, t) && neighbors(map, t).some(n => id[n] === id[port.tile])).sort((a, b) => distance(map, a, port.tile) - distance(map, b, port.tile))[0]; if (dock === undefined) { fail(); return busy; } if (do_({ t: 'move', units: [s.id], to: dock })) s.aim = port.tile; } }
  const ready = fleet.filter(s => idle(s) && distance(map, s.tile, port.tile) <= 5), hands = crew.filter(u => !u.board && distance(map, u.tile, port.tile) <= 5); if (ready.length && hands.length && every(G, m, 'board', 3)) do_({ t: 'board', units: hands.map(u => u.id) });
  const n = load(fleet), t = (G.tick - S.at) / SEC; if (n >= Math.max(3, Math.min(hold(fleet), n + men.length) * 0.75) || n > 1 && t > 80) { S.go = true; S.at = G.tick; S.ships = fleet.filter(aboard).map(s => s.id); m.go = true; } else if (t > 140) fail(); return busy;
}
// 교역로를 열 만한 상대. 사이가 좋은 순서
const partners = (G, p, list) => { const s = G.S[p]; return !has(G, p, 'writing') || s.trade.size >= tradeSlots(G, p) ? [] : list.filter(o => G.S[o].alive && !atWar(G, p, o) && !s.trade.has(o) && s.rel[o] > 0 && G.S[o].trade.size < tradeSlots(G, o)).sort((a, b) => s.rel[b] - s.rel[a]); };
// 국경이 닿지 않는 나라로 쉬는 배를 보내 교역로를 연다. m.trade = { ship, to, at, asked }
function merchant(G, p, m, ships, busy, idle, do_) {
  let T = m.trade; const ship = T && ships.find(s => s.id === T.ship); if (T && (!ship || busy.has(T.ship) || G.S[p].trade.has(T.to) || atWar(G, p, T.to) || G.tick - T.at > 180 * SEC)) T = m.trade = null;
  if (!T) {
    if (!has(G, p, 'sailing') || !every(G, m, 'merchant', 40)) return []; const far = partners(G, p, [...G.S[p].met]).filter(o => routeProblem(G, p, o)); m.wantShip = far.length > 0; const free = ships.filter(s => !busy.has(s.id) && idle(s) && health(s) > 0.4 && !G.units.some(x => x.in === s.id)); if (!far.length || !free.length) return [];
    for (const o of far.slice(0, 3)) { const spots = new Set(); for (const c of G.cities) if (c.owner === o && G.known[p].has(c.id)) for (const t of c.territory) for (const n of within(G.map, t, 1)) if (isWater(G.map, n) && G.fog[p][n]) spots.add(n); const s = free[0], to = [...spots].filter(t => canEnter(G, p, s.kind, t)).sort((a, b) => distance(G.map, a, s.tile) - distance(G.map, b, s.tile))[0]; if (to !== undefined && do_({ t: 'move', units: [s.id], to })) { m.trade = { ship: s.id, to: o, at: G.tick, asked: false }; return [s.id]; } } return [];
  }
  if (!T.asked && !routeProblem(G, p, T.to)) { T.asked = true; T.at = G.tick - 150 * SEC; do_({ t: 'offer', to: T.to, pact: ['route'] }); } else if (!T.asked && idle(ship)) m.trade = null; return [ship.id];
}
// 개척자와 선교사를 바다 건너로 태워 나른다. u.over = 가려는 칸, m.taxi = { ship, who, to, dock: 배를 댈 도시, at }
function taxi(G, p, m, units, ships, cities, idle, do_) {
  const { map } = G, id = lands(G); let T = m.taxi; const ship = T && ships.find(s => s.id === T.ship), who = T && units.find(u => u.id === T.who); if (T && (!ship || !who)) T = m.taxi = null;
  if (!T) {
    const u = units.find(u => u.over >= 0 && !u.in), free = ships.filter(s => !m.sail?.ships.includes(s.id) && idle(s) && health(s) > 0.4 && !G.units.some(x => x.in === s.id)); if (!u || !free.length || (m.noTaxi ?? 0) > G.tick) return [];
    const port = cities.filter(c => coastal(G, c) && id[c.tile] === id[u.tile]).sort((a, b) => distance(map, a.tile, u.tile) - distance(map, b.tile, u.tile))[0]; if (!port) { m.noTaxi = G.tick + 30 * SEC; return []; }
    const s = free.sort((a, b) => distance(map, a.tile, port.tile) - distance(map, b.tile, port.tile))[0]; T = m.taxi = { ship: s.id, who: u.id, to: u.over, dock: port.tile, at: G.tick }; do_({ t: 'move', units: [u.id], to: port.tile }); return [s.id, u.id];
  }
  const end = () => { who.over = undefined; m.taxi = null; m.noTaxi = G.tick + 20 * SEC; }, near = distance(map, ship.tile, T.dock) <= 2;
  if (G.tick - T.at > 240 * SEC) { if (who.in) do_({ t: 'unload', units: [ship.id] }); end(); return [ship.id]; }
  if (who.in) { T.went ??= G.tick; if (idle(ship) && ship.drop === undefined && !do_({ t: 'move', units: [ship.id], to: T.to })) { do_({ t: 'unload', units: [ship.id] }); if (!who.in) end(); } return [ship.id, who.id]; }
  if (T.went) { if (who.kind === 'settler') who.site = T.to; do_({ t: 'move', units: [who.id], to: T.to }); end(); return [ship.id]; } // 내렸다. 여기서부터는 걸어간다
  if (!near) { if (idle(ship)) { const spot = within(map, T.dock, 2).filter(t => isWater(map, t) && canEnter(G, p, ship.kind, t) && neighbors(map, t).some(n => id[n] === id[T.dock])).sort((a, b) => distance(map, a, T.dock) - distance(map, b, T.dock))[0]; if (spot === undefined || !do_({ t: 'move', units: [ship.id], to: spot })) end(); } }
  else if (idle(ship) && !who.board) { if (distance(map, who.tile, T.dock) <= 3 && idle(who)) do_({ t: 'board', units: [who.id] }); else if (idle(who)) do_({ t: 'move', units: [who.id], to: T.dock }); }
  return [ship.id, who.id];
}
// ---------- 큰 그림: 노릴 승리를 다시 따지고, 앞서가는 국가를 견제하고, 탐나는 이웃을 고른다 ----------
const WHY = { conquest: '너무 많은 수도를 차지했습니다', science: '기술이 너무 앞서 있습니다', culture: '문화가 너무 앞서 있습니다', religion: '종교가 너무 널리 퍼졌습니다' };
const NEAR = { conquest: '정복 승리', science: '과학 승리', culture: '문화 승리', religion: '종교 승리' };
// 누군가 승리에 가까우면: 손을 끊고, 다른 다툼을 멈추고, 같은 걱정을 하는 국가들과 힘을 합쳐 친다
function restrain(G, p, m, cities, do_) {
  const s = G.S[p], A = m.alarm = alarm(G, p); if (!A) { m.bell = null; return; } if (m.bell?.i !== A.i) m.bell = { i: A.i, at: G.tick }; const o = A.i, s2 = G.S[o], ahead = selfLead(G, p) > A.u + 0.1; // 우리가 더 앞서 있으면 우리 승리를 먼저 챙긴다
  if (s.lord === o) return; if (s.ally.has(o) && A.u >= 0.5) do_({ t: 'breakally', to: o }); if (s.pass.has(o)) do_({ t: 'pass', to: o, on: false }); for (const d of G.deals.slice()) if (d.a === p && d.b === o || d.b === p && d.a === o) do_({ t: 'quitdeal', id: d.id });
  s.rel[o] = Math.max(-60, Math.min(s.rel[o], s.rel[o] - 4 - A.u * 8)); if (A.how === 'religion' && !s.ban && s.creed >= 0 && !banProblem(G, p)) do_({ t: 'ban', on: true });
  for (const x of s.met) if (x !== o && G.S[x].alive && !atWar(G, p, x) && sameAlarm(G, p, x)) { if (s.rel[x] < 30) s.rel[x] += 2; if (s.rel[x] > -10 && !s.pass.has(x) && bot(x)) do_({ t: 'pass', to: x, on: true }); } // 함께 막는 국가끼리는 길을 열어 준다
  if (atWar(G, p, o) || s.lord >= 0 || s.chaos || s.sup < 35 && A.u < 0.6 || warProblem(G, p, o)) return;
  const goal = G.cities.filter(c => c.owner === o && G.known[p].has(c.id)), land = landReach(G, p, o); if (!goal.length || !has(G, p, 'sailing') && !goal.some(c => land.has(c.tile)) || Math.min(...goal.map(c => Math.min(...cities.map(x => distance(G.map, x.tile, c.tile))))) > 32) return;
  const men = G.units.filter(u => u.owner === p && UNITS[u.kind].str && !UNITS[u.kind].dom && u.kind !== 'scout').length; if (men < 5 + s.era) { m.arm = G.tick + 90 * SEC; if (A.u < 0.85 || men < 4) return; }
  const live = [...s.met].filter(x => x !== o && G.S[x].alive && !s2.ally.has(x) && G.S[x].lord !== o), on = live.filter(x => atWar(G, x, o)).reduce((a, x) => a + power(G, x), 0), soon = live.filter(x => !atWar(G, x, o) && bot(x) && G.S[x].lord < 0 && !G.S[x].war.size && G.mind[x].alarm?.i === o).reduce((a, x) => a + power(G, x), 0);
  const side = [o, ...s2.ally].filter(x => x !== p).reduce((a, x) => a + power(G, x) * (x === o ? 1 : 0.6), 0), mine = power(G, p), need = (A.u > 0.85 ? 0.4 : A.u > 0.6 ? 0.75 : 1) * (ahead ? 1.4 : 1) / Math.sqrt(m.lv.bold ?? 1); if (on > side * (A.u < 0.8 ? 1.4 : 2.2) || A.u < 0.85 && (G.tick - m.bell.at < 45 * SEC || G.rng.next() > 0.1 + A.u * 0.3)) return; // 이미 넉넉히 막고 있으면 우리 일을 한다
  if (mine + on + soon * 0.7 >= side * need && do_({ t: 'war', to: o })) sayAll(G, `${G.nations[p].name}: ${G.nations[o].name}의 ${NEAR[A.how]}를 막으려고 전쟁을 선포했습니다`);
}
function scheme(G, p, m, cities, do_) {
  const s = G.S[p], st = m.style, met = [...s.met].filter(o => G.S[o].alive), mine = power(G, p);
  if (capLost(G, p) && !s.war.size) { const c = cities.filter(c => !moveProblem(G, p, c)).sort((a, b) => b.pop - a.pop)[0]; if (c) do_({ t: 'capital', city: c.id }); }
  if (G.tick > 900 * SEC && every(G, m, 'aim', 90)) { // 처음 목표가 막혔거나 다른 승리가 훨씬 가까우면 바꾼다
    const now = edges(G, p), k = strong(G, p), v = now[k], stuck = st.aim === 'religion' && religionOf(G, p) < 0 && G.religions.length >= maxReligions(G) || st.aim === 'conquest' && s.lord >= 0; if (k !== st.aim && v > now[st.aim] + (stuck ? 0 : 0.25) && !(k === 'religion' && religionOf(G, p) < 0)) m.style = temper(STYLES.find(x => x.aim === k), G.rng);
  }
  m.fear = met.some(o => hostile(G, p, o) && !s.ally.has(o) && power(G, o) > mine * 1.2 && G.S[o].lord !== p); m.rival = rivalOf(G, p);
  const near = o => Math.min(99, ...G.cities.filter(c => c.owner === o && G.known[p].has(c.id)).map(c => Math.min(...cities.map(x => distance(G.map, x.tile, c.tile)))));
  if (m.prey >= 0 && (!G.S[m.prey].alive || s.ally.has(m.prey) || G.S[m.prey].lord >= 0 || power(G, m.prey) > mine)) m.prey = -1; // 정복을 노리는 나라는 약한 이웃 하나를 탐낸다
  if (st.aim === 'conquest' && s.lord < 0 && m.prey < 0 && G.tick * G.speed > 540 * SEC && every(G, m, 'prey', 120)) m.prey = met.filter(o => !s.ally.has(o) && G.S[o].lord < 0 && mine > power(G, o) * 1.3).map(o => [near(o) + power(G, o) / (mine + 1) * 6, o]).filter(x => x[0] < 14).sort((a, b) => a[0] - b[0])[0]?.[1] ?? -1;
  for (const [o, floor, why] of [[m.rival, m.rival < 0 ? 0 : danger(G, m.rival) > 1 ? -50 : near(m.rival) < 20 ? -30 : -5, 'rival'], [m.prey, -28, 'prey']]) { // 속마음이 서서히 나빠진다. 상대에게도 까닭을 알린다
    if (o < 0 || atWar(G, p, o) || s.lord >= 0) continue; if (s.rel[o] > floor) s.rel[o] = Math.max(floor, s.rel[o] - 5);
    if (s.rel[o] < 5 && (m.told[o] ?? -1e9) < G.tick - 420 * SEC) { m.told[o] = G.tick; say(G, o, `${G.nations[p].name}에서 우리를 ${why === 'rival' ? `견제하기 시작했습니다. ${m.alarm?.i === o ? NEAR[m.alarm.how] + '가 눈앞이기 때문입니다' : WHY[strong(G, o)]}` : '적대하기 시작했습니다. 우리 땅을 탐내고 있습니다'}`); }
  }
}
function religion(G, p, m, units, cities, do_) {
  const s = G.S[p], st = m.style, r = religionOf(G, p), rank = Object.keys(BELIEFS).map(k => [worth(st, BELIEFS[k].fx) + worth(st, BELIEFS[k].bad) - G.religions.filter(R => R.b.includes(k)).length * 0.7 + G.rng.next() * 0.1, k]).sort((a, b) => b[0] - a[0]).map(x => x[1]);
  const majority = s.maj >= 0 && s.maj !== s.r ? s.maj : -1; if (r >= 0 && s.r !== r) do_({ t: 'creed', r }); else if (r < 0 && s.creed >= 0 && G.religions[s.creed].p === m.rival && lead(G, m.rival)[0] === 'religion') do_({ t: 'creed', r: -1 }); else if (r < 0 && majority >= 0 && G.religions[majority].p !== m.rival && st.faith >= 0.5 && G.religions[majority].b.reduce((n, k) => n + worth(st, BELIEFS[k].fx) + worth(st, BELIEFS[k].bad), 0) > 0) do_({ t: 'creed', r: majority });
  // 신앙을 아끼는 나라만 종교를 만들고, 나머지는 퍼져 온 종교를 받아들이거나 무교로 남는다
  if (r < 0) { const few = G.religions.length < 2, want = st.faith >= (few ? 0.5 : 1) && s.r < 0 && G.religions.length < Math.max(2, Math.round(G.nations.length / 3)) && !foundReligionProblem(G, p); if (ripe(G, m, 'found', want, m.lv.faith + (st.faith < 1 ? 150 : st.faith < 2 ? 60 : 0)) && do_({ t: 'religion', id: rank[0] })) return; } else if (!reformProblem(G, p)) do_({ t: 'reform', id: rank.find(k => !G.religions[r].b.includes(k)) });
  const mine = units.filter(u => u.kind === 'missionary'), busy = c => mine.filter(u => u.mission === c.id).length; let goals = [];
  if (r >= 0) goals = G.cities.filter(c => G.known[p].has(c.id) && c.r !== r && !atWar(G, p, c.owner) && busy(c) < 3 && !guarded(G, c, r) && !banned(G, c.owner, p, r));
  if (s.creed >= 0 && !banProblem(G, p)) { const foes = G.units.filter(u => heretic(G, p, u) && G.owner[u.tile] === p && s.rel[u.owner] < 35).length; if (!s.ban && foes && (st.aggr + (r >= 0 ? 0.7 : 0) >= 0.95 || m.rival >= 0 && lead(G, m.rival)[0] === 'religion') && G.rng.next() < 0.12 || s.ban && G.rng.next() < 0.004) do_({ t: 'ban', on: !s.ban }); } // 싸움을 즐기고 자기 종교를 아끼는 나라는 남의 선교사를 막는다
  const value = (c, tile) => distance(G.map, c.tile, tile) + (c.owner === p ? -8 : 0) + (G.S[c.owner].r === r ? 14 : 0) - (c.f[r] ?? 0) * 0.12 + (1 - openTo(G, c, r)) * 10;
  const risky = u => u.path.some(t => G.owner[t] >= 0 && banned(G, G.owner[t], p, u.r)), halt = u => { do_({ t: 'stop', units: [u.id] }); return false; }; for (const u of mine) if (u.mission && risky(u)) halt(u); // 포교금지령이 내린 땅은 지나가지 않는다
  for (const u of mine) if (!u.mission && !u.path.length) { const list = goals.filter(c => u.r === r).sort((a, b) => value(a, u.tile) - value(b, u.tile)).slice(0, 4); if (u.in || u.over >= 0) { u.idle = (u.idle ?? 0) + 0.3; } else if (!list.some(c => lands(G)[c.tile] === lands(G)[u.tile] && preach(G, u, c) === '' && (!risky(u) || halt(u)))) { u.idle = (u.idle ?? 0) + 1; const far = has(G, p, 'sailing') && list.find(c => lands(G)[c.tile] !== lands(G)[u.tile]); if (far) u.over = far.tile; } if (u.idle > 40) do_({ t: 'disband', unit: u.id }); }
  if (goals.length && mine.length < 1 + st.spread * 2 + s.era * 0.8) { const from = cities.filter(c => c.r === r && !missionaryProblem(G, p, c)).sort((a, b) => Math.min(...goals.map(g => value(g, a.tile))) - Math.min(...goals.map(g => value(g, b.tile))))[0]; if (from) { do_({ t: 'missionary', city: from.id }); return; } }
  if (!feastProblem(G, p) && (r < 0 || !goals.length || s.faith > feastCost(G, p) + missionaryCost(G, p) * 2)) do_({ t: 'feast' });
}
function produce(G, p, m, units, army, cities, do_) {
  const s = G.S[p], st = m.style, war = s.war.size > 0, count = k => units.filter(u => u.kind === k).length + cities.reduce((a, c) => a + c.queue.filter(q => q === 'u:' + k).length, 0);
  const queuedArmy = cities.reduce((a, c) => a + c.queue.filter(q => q[0] === 'u' && !['u:settler', 'u:scout'].includes(q)).length, 0), have = army.length + queuedArmy;
  const want = (m.lv.army ?? 1) * cities.length * (0.8 + st.army * 0.45 + (war ? 1.2 : 0) + (s.inc.gold > 0 ? Math.min(2, s.gold / 2500) : 0) + (m.fear ? 0.8 : 0) + (m.prey >= 0 || m.rival >= 0 ? 0.7 : 0) + (st.aim === 'conquest' ? 0.6 : 0) + (m.alarm ? m.alarm.u : 0) + selfLead(G, p) * 0.8 + ((m.arm ?? 0) > G.tick ? 1.2 : 0)) + 1, rich = s.inc.gold > 0 || s.gold > 150; let sites = null;
  for (const c of cities) {
    if (!ripe(G, m, 'c' + c.id, !c.queue.length, m.lv.build)) continue; const can = k => !buildProblem(G, c, k); let pick = null; // 유닛 줄
    if ((have < cities.length || !wallOf(c) && !m.guards?.has(c.id) && !within(G.map, c.tile, 2).some(t => G.at.get(t)?.some(u => u.owner === p && UNITS[u.kind].str && u.kind !== 'scout'))) && can('u:warrior')) pick = bestUnit(G, c, st);
    else if (can('u:scout') && count('scout') < 1 && G.tick < 600 * SEC && s.era < 2) pick = 'u:scout';
    else if (!war && can('u:settler') && count('settler') < 1 + (cities.length > 3) && c.pop >= 2 && cities.length < (m.lv.towns ?? 12) && (sites ??= allSites(G, p, m, cities, units)).length > count('settler')) pick = 'u:settler';
    if (!pick) { const opts = [];
      if (have < want && rich && can('u:warrior')) opts.push([bestUnit(G, c, st), 0.045 * st.army * (war ? 3 : 1) * (1 - have / want * 0.6)]);
      const ship = portOk(G, c) && ['battleship', 'frigate', 'galley'].find(k => can('u:' + k)); if (ship && rich) { const ships = army.filter(u => UNITS[u.kind].dom === 'sea').length + cities.reduce((a, x) => a + x.queue.filter(q => UNITS[q.slice(2)]?.dom === 'sea').length, 0), goal = cities.filter(x => coastal(G, x)).length * (G.opts.type === 'pangaea' ? 0.15 : 0.35) * (0.7 + st.army * 0.3) * (war ? 1.5 : 1) + (G.tick - (m.over ?? -1e9) < 60 * SEC ? 2 : 0) + (units.some(u => u.over >= 0) || m.wantShip ? 1 : 0); if (ships < goal) opts.push(['u:' + ship, 0.05 * (1 - ships / goal * 0.6) * (war ? 2 : 1) * (G.tick - (m.over ?? -1e9) < 60 * SEC && ships < 2 || ships < 1 && units.some(u => u.over >= 0) ? 4 : 1)]); }
      opts.sort((a, b) => b[1] - a[1]); if (opts.length) pick = opts[0][0]; else if (rich && have < want * 1.3 && c.bq.length === 0 && c.b.length > 4 && can('u:warrior')) pick = bestUnit(G, c, st);
    }
    if (pick) do_({ t: 'build', city: c.id, item: pick });
  }
  for (const c of cities) { // 건물 줄. 과학 계획도 여기서 한다
    if (!ripe(G, m, 'b' + c.id, !c.bq.length, m.lv.build)) continue; const can = k => !buildProblem(G, c, k); let pick = null;
    for (const k in PROJECTS) if (can('p:' + k) && c === cities.slice().sort((a, b) => b.y.prod - a.y.prod)[0]) pick = 'p:' + k;
    if (!pick) {
      const opts = Object.keys(BUILDINGS).filter(k => can('b:' + k)).map(k => { const b = BUILDINGS[k], big = 0.6 + c.pop * 0.09; return ['b:' + k, ((b.food ?? 0) * st.food * 1.3 + ((b.prod ?? 0) + (b.prodP ?? 0) / 100 * c.y.prod) * st.prod * 1.4 + ((b.gold ?? 0) + (b.goldP ?? 0) / 100 * c.y.gold) * st.gold + ((b.sci ?? 0) + (b.sciP ?? 0) / 100 * c.y.sci) * st.sci * 1.4 + ((b.cul ?? 0) + (b.culP ?? 0) / 100 * c.y.cul) * st.cul * 0.8 + (b.faith ?? 0) * st.faith * (s.r >= 0 || religionOf(G, p) >= 0 ? 1 : 1.4) + (b.cap && c.pop >= popCap(c) - 1 ? 9 : 0) + (b.wall ? (war ? 8 : 1.6) : 0) + (b.sea ? c.territory.filter(t => isWater(G.map, t)).length * 0.7 : 0) - (buildKeep(c.b.length + 1) - buildKeep(c.b.length)) * (s.inc.gold < 0 ? 4 : st.gold * 0.6)) * big / b.cost + (b.sea && !cities.some(x => portOk(G, x) || x.bq.includes('b:' + k)) ? 0.07 : 0)]; }); // 배를 만들 도시가 하나는 있어야 한다
      opts.sort((a, b) => b[1] - a[1]); if (opts.length && opts[0][1] > 0.002) pick = opts[0][0];
    }
    if (pick) do_({ t: 'build', city: c.id, item: pick });
  }
  if (every(G, m, 'buy', 6) && G.rng.next() < (m.lv.spend ?? 1)) for (let i = 0; i < 4; i++) {
    const [best] = cities.flatMap(c => Object.entries(LINES).filter(([, l]) => c[l.q].length && c[l.q][0][0] !== 'p' && c[l.p] > 0 && c[l.p] < 1e8).map(([line, l]) => ({ c, line, g: buyCost(G, c, l) }))).sort((a, b) => (war ? (b.line === 'u') - (a.line === 'u') : 0) || a.g - b.g);
    if (best && s.gold > best.g + (war ? 10 : 60 + s.era * 40)) do_({ t: 'buy', city: best.c.id, line: best.line }); else break;
  }
}
function bestUnit(G, c, st) {
  const p = c.owner, siege = ['rocket', 'artillery', 'cannon', 'catapult'].find(k => !buildProblem(G, c, 'u:' + k)), all = G.units.filter(u => u.owner === p && UNITS[u.kind].str && !UNITS[u.kind].dom); if (siege && all.length > 9 && all.filter(u => UNITS[u.kind].siege).length < all.length * 0.16) return 'u:' + siege; // 도시를 치려면 공성 무기가 있어야 한다
  const list = Object.keys(UNITS).filter(k => UNITS[k].str && k !== 'scout' && UNITS[k].dom !== 'sea' && !buildProblem(G, c, 'u:' + k)).filter(k => { const up = UNITS[k].up; return !(up && !buildProblem(G, c, 'u:' + up)); });
  const w = list.map(k => [k, might(k) * (UNITS[k].siege ? (G.S[p].war.size ? 1.3 : 0.6) : UNITS[k].range ? 1.1 : 1) * (short(G, p, k) ? 1.25 : 1) * G.rng.range(0.6, 1.2)]); return 'u:' + (w.sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'warrior');
}
function diplomacy(G, p, m, do_) {
  const s = G.S[p], st = m.style, met = [...s.met].filter(o => G.S[o].alive), mine = power(G, p), e = 1 + s.era, wealth = Math.max(0, s.gold - 30 * e);
  for (const x of G.offers.filter(x => x.to === p && waitsFor(x, p) && G.tick - x.at > (2 + x.id % 3) * m.lv.slow * SEC)) { // 받은 제안: 이득이면 수락, 조금 모자라면 역제안, 아니면 거절
    const v = offerProblem(G, x.from, p, x) ? -1e9 : judge(G, p, x); if (v >= 0) { do_({ t: 'answer', id: x.id, yes: true }); continue; }
    const c = v > -1e8 && counterOf(G, p, x, v); const fair = c && (x.ask?.by === p || judge(G, x.from, { ...cleanDeal(c), from: p, to: x.from, turn: x.turn + 1 }) >= -25 * e); if (!fair || sendOffer(G, p, x.from, { ...c, re: x.id }, x.turn + 1)) do_({ t: 'answer', id: x.id });
  }
  for (const x of G.offers.filter(x => x.to !== p && waitsFor(x, p) && G.tick - x.at > (3 + x.id % 4) * m.lv.slow * SEC)) do_({ t: 'answer', id: x.id, yes: agrees(G, p, x) }); // 동맹이 맺으려는 평화에 동의할지
  if (every(G, m, 'deals', 20)) for (const d of G.deals.slice()) if ((d.a === p || d.b === p) && d.term < 0) { const o = d.a === p ? d.b : d.a; if (s.rel[o] < -30 || dealValue(G, p, d) < -90 * e) do_({ t: 'quitdeal', id: d.id }); } // 끝이 없는 거래는 손해가 되면 끊는다
  for (const x of (G.pleas ?? []).filter(x => x.to === p && G.tick - x.at > (4 + x.id % 4) * m.lv.slow * SEC)) { // 독립을 도와 달라는 부탁: 종주국이 미울수록, 이길 만할수록 크게 돕는다
    const l = masterOf(G, x.from), v = l < 0 ? -99 : 5 - s.rel[l] * 0.7 + s.rel[x.from] * 0.5 + (m.rival === l ? 40 : 0) - Math.max(0, power(G, l) / (mine + 1) - 1) * 25, kinds = {}; if (v > 8 && army_(G, p) > 7) for (const u of helpers(G, p).slice(0, v > 25 ? 4 : 2)) kinds[u.kind] = (kinds[u.kind] ?? 0) + 1;
    if (!(v > 22 && mine + power(G, x.from) > power(G, l) && do_({ t: 'vow', to: x.from })) && !(v > 8 && do_({ t: 'volunteer', to: x.from, kinds })) && !(v > 0 && s.gold > stirCost(G, p) * 2 && do_({ t: 'stir', to: x.from, gold: stirCost(G, p) }))) do_({ t: 'pleano', to: x.from });
  }
  if (!every(G, m, 'diplomacy', 12)) return; const asked = m.asked ??= {}, free = met.filter(o => (asked[o] ?? 0) + (s.snub[o] ?? 0) * 60 * SEC < G.tick && !G.offers.some(x => x.from === p && x.to === o || x.from === o && x.to === p) && G.offers.filter(x => x.to === o).length < 2);
  const ask = (o, d, wait = 100) => { asked[o] = G.tick + wait * SEC; const x = sensible(G, p, o, d, wealth); return !!x && sendOffer(G, p, o, x) === ''; };
  if (s.lord >= 0 && !agitateProblem(G, p) && s.gold > agitateCost(G, p) * 3 && s.rel[s.lord] < 20 && G.rng.next() < 0.1 + st.aggr * 0.15) do_({ t: 'agitate' });
  if (s.lord >= 0 && free.includes(s.lord) && !G.S[s.lord].war.has(p) && G.rng.next() < 0.15) { const k = s.tie === 'colony' && s.unrest > 40 ? 'raise' : burden(taxOf(s)) > 12 ? 'ease' : ''; if (k && ask(s.lord, { pact: [k], tax: lighter(taxOf(s)) }, 180)) return; }
  if (s.lord < 0 && G.rng.next() < 0.03) { const t = met.find(o => G.S[o].lord >= 0 && G.S[o].lord !== p && s.rel[G.S[o].lord] < -20 && !stirProblem(G, p, o)); if (t !== undefined && s.gold > stirCost(G, p) * 4) do_({ t: 'stir', to: t, gold: Math.min(stirCost(G, p) * 2, Math.floor(s.gold / 4)) }); }
  if (s.lord < 0 && G.rng.next() < 0.05) { // 미워하는 종주국의 속한 국가에 의용군을 보내거나, 함께 싸우겠다고 약속한다
    const o = met.find(o => { const l = masterOf(G, o); return l >= 0 && l !== p && s.rel[l] < -25 && !s.ally.has(l); }); if (o !== undefined) { const l = masterOf(G, o), kinds = {}; if (army_(G, p) > 8) for (const u of helpers(G, p).slice(0, 2)) kinds[u.kind] = (kinds[u.kind] ?? 0) + 1; if (!G.S[o].vows?.includes(p) && mine + power(G, o) > power(G, l) * 1.2 && !vowProblem(G, p, o)) do_({ t: 'vow', to: o }); else if (!volunteerProblem(G, p, o, kinds)) do_({ t: 'volunteer', to: o, kinds }); }
  }
  if (masterOf(G, p) >= 0 && (s.unrest > 25 || s.lord < 0) && G.rng.next() < 0.2) { const l = masterOf(G, p), o = met.filter(o => !pleaProblem(G, p, o)).sort((a, b) => s.rel[b] - G.S[b].rel[l] - s.rel[a] + G.S[a].rel[l])[0]; if (o !== undefined) do_({ t: 'plead', to: o }); } // 종주국과 사이가 나쁜 국가부터 도움을 청한다
  if (s.lord >= 0) { const l = s.lord; if (!revoltProblem(G, p) && (mine + (s.vows ?? []).reduce((a, v) => a + power(G, v), 0) > power(G, l) * 0.4 || G.S[l].war.size) && G.rng.next() < (m.alarm?.i === l ? 0.5 : 0.12)) { do_({ t: 'independ' }); return; } if (s.unrest > 40 && free.includes(l) && s.gold > 260 * e) { ask(l, { pact: ['free'], give: { gold: Math.floor(s.gold * 0.8) } }, 200); return; } }
  for (const o of subjectsOf(G, p)) { const t = G.S[o]; if (t.unrest > 30 && burden(taxOf(t)) > 14 && G.rng.next() < (st.aggr < 1 ? 0.5 : 0.12)) do_({ t: 'tax', to: o, tax: lighter(taxOf(t)) }); if (t.tie === 'protect' && st.aggr >= 1 && G.rng.next() < 0.02) do_({ t: 'colonize', to: o }); }
  for (const o of foesOf(G, p)) { // 싸움을 끝내는 길: 비기면 평화, 크게 이기면 보호국이나 배상금, 크게 지면 배상금을 낸다
    const t = (G.tick - s.since[o]) / SEC, him = power(G, o); if (!free.includes(o)) continue; if (m.alarm && o !== m.alarm.i && sameAlarm(G, p, o) && ask(o, { pact: ['peace'] }, 30)) break; if (t < 160 || m.alarm?.i === o && mine > him * 0.3) continue; const goal = G.cities.find(c => c.id === m.front && c.owner === o); if (goal && t < 480 && mine > him * 0.8 && goal.hp < cityMax(goal) * 0.75 && G.units.filter(u => u.owner === p && !u.in && distance(G.map, u.tile, goal.tile) <= 3).length >= 6) continue; // 곧 무너질 도시 앞에서는 멈추지 않는다
    if (him > mine * 2.6 && m.alarm?.i !== o && has(G, p, 'kingship') && s.lord < 0 && G.S[o].lord < 0 && t > 170) { ask(o, { pact: ['peace', 'submit'] }, 60); break; }
    if (mine > him * 2.4 && has(G, p, 'kingship') && G.S[o].lord < 0 && s.lord < 0 && t > 240) { const won = occupied(G, p, o).some(c => c.owner === p); ask(o, { pact: ['peace', has(G, p, 'navigation') && mine > him * 4.5 ? 'colony' : 'protect', ...(won && st.aggr >= 1 ? ['cede'] : [])] }, 60); break; }
    if (mine < him * 0.75 || t > 420 || s.sup < 25 && t > 200 || m.rival >= 0 && m.rival !== o && t > 260) { const won = occupied(G, p, o).filter(c => c.owner === p).length; ask(o, { pact: won && mine > him ? ['peace', 'cede'] : ['peace'], give: { gold: mine < him * 0.6 ? Math.floor(wealth * 0.4) : 0 } }, 60); break; }
  }
  if (has(G, p, 'writing') && s.war.size && every(G, m, 'way', 40)) { // 적에게 가는 길이 남의 국경에 막혔으면 그 나라에 통행을 부탁한다
    const goals = G.cities.filter(c => foesOf(G, p).includes(c.owner) && G.known[p].has(c.id)), open = goals.length && landReach(G, p), via = !goals.length || goals.some(c => open.has(c.tile)) ? undefined : free.find(o => !atWar(G, p, o) && !mayPass(G, p, o) && s.rel[o] > -15 && (r => goals.some(c => r.has(c.tile)))(landReach(G, p, -1, o))); if (via !== undefined && ask(via, { want: { pass: true }, aterm: 600 }, 120)) return;
  }
  const terms = o => s.rel[o] > 45 && G.rng.next() < 0.3 ? { term: -1, per: 60 } : s.rel[o] > 25 ? { term: 600, per: 60 } : s.rel[o] > 0 ? { term: 300, per: 60 } : { term: 120, per: 30 }; // 믿는 사이일수록 길게 맺는다
  const calm = free.filter(o => !s.war.has(o) && o !== m.rival); if (calm.length) { // 견제하는 상대와는 거래하지 않는다
    const o = calm.slice().sort((a, b) => s.rel[b] - s.rel[a] + (G.rng.next() - 0.5) * 60)[0], O = G.S[o], my = spareAll(G, p), his = spareAll(G, o), got = countRes(G, p), theirs = countRes(G, o);
    const strategic = k => Object.values(UNITS).some(u => u.res === k && has(G, p, u.tech)), need = Object.keys(his).filter(k => !got[k] && !(s.imp[k] > 0)).sort((a, b) => strategic(b) - strategic(a)), extra = Object.keys(my).filter(k => my[k] > 1 && !theirs[k] && !(O.imp[k] > 0));
    const old = calm.find(o => s.ally.has(o) && s.allyEnd[o] - G.tick < 60 * SEC && s.rel[o] > 40); // 사이가 좋은 동맹은 끝나기 전에 늘리자고 한다
    const mate = partners(G, p, calm).find(o => !routeProblem(G, p, o));
    if (old !== undefined && !(danger(G, old) > danger(G, p) + 0.3 && lead(G, old)[1] > 0.7) && ask(old, { pact: ['ally'], aterm: s.rel[old] > 65 ? 1200 : 600 }, 70)) return;
    const pal = has(G, p, 'kingship') && s.lord < 0 && (!s.ally.size || m.alarm) ? calm.filter(x => !s.ally.has(x) && G.S[x].lord < 0 && s.rel[x] > (m.alarm ? -15 : 12) && x !== m.prey && commonFoe(G, p, x) && allyBloc(G, p).size + allyBloc(G, x).size <= 3).sort((a, b) => power(G, b) + s.rel[b] - power(G, a) - s.rel[a])[0] : undefined; // 같은 상대를 견제하는 국가와 손을 잡는다
    const aide = m.alarm && atWar(G, p, m.alarm.i) && met.filter(x => atWar(G, x, m.alarm.i)).reduce((a, x) => a + power(G, x), mine) < power(G, m.alarm.i) * 1.4 ? calm.find(x => !atWar(G, x, m.alarm.i) && !G.S[x].ally.has(m.alarm.i) && G.S[x].lord < 0) : undefined; if (aide !== undefined && ask(aide, { want: { war: m.alarm.i } }, 150)) return; // 함께 싸우자고 부탁한다
    if (pal !== undefined && G.rng.next() < (m.alarm ? 1 : 0.5) && ask(pal, { pact: ['ally'], aterm: 600 }, 120)) return;
    if (has(G, p, 'kingship') && s.rel[o] > 52 && G.S.filter(x => x.alive && x.ally.size).length < G.S.filter(x => x.alive).length / 2 - 1 && allyBloc(G, p).size + allyBloc(G, o).size <= 3 && O.lord < 0 && s.lord < 0 && !s.ally.has(o) && G.rng.next() < 0.12 * st.rel + 0.03) ask(o, { pact: ['ally'], aterm: s.rel[o] > 65 ? 1200 : 600 }, 200);
    else if (mate !== undefined && G.rng.next() < 0.25 + st.rel * 0.25) ask(mate, { pact: ['route'] });
    else if (has(G, p, 'writing') && need.length && G.rng.next() < 0.5) { const k = need[0], n = Math.min(his[k], strategic(k) ? 1 : 2), d = { ...terms(o), want: { res: { [k]: n } }, give: { res: extra[0] ? { [extra[0]]: 1 } : {}, gold: 0 } }, v = judge(G, o, { ...cleanDeal(d), from: p, to: o }), pay = Math.ceil(Math.max(0, -v) * 1.1 / 5) * 5; if (pay < wealth * 0.5) { d.give.gold = pay; ask(o, d, 150); } }
    else if (has(G, p, 'writing') && extra.length && O.gold > 60 * e && G.rng.next() < 0.5) { const k = extra[0], n = Math.min(3, my[k] - 1); const t = terms(o), price = resInfo(k).yield.reduce((a, b) => a + b) * 20 * (0.6 + e * 0.4) * n * (t.term < 0 ? 1.6 : t.term / 300), slow = has(G, p, 'currency') && G.rng.next() < 0.6, each = Math.max(5, Math.round(price / payments(t) / 5) * 5); ask(o, { ...t, give: { res: { [k]: n } }, want: slow ? { pg: Math.min(each, Math.floor(O.gold * 0.5)) } : { gold: Math.min(Math.floor(O.gold * 0.5), Math.round(price / 5) * 5) } }, 150); }
    if (s.lord < 0 && G.tick * G.speed > 600 * SEC && G.rng.next() < st.aggr * 0.05) { // 센 나라는 남의 속한 국가를 내놓으라고 하거나, 자기를 겨눈 동맹을 깨라고 한다
      const o = calm.find(o => !s.ally.has(o) && G.S[o].lord < 0 && s.rel[o] < 30 && mine > power(G, o) * 2.2 && (subjectsOf(G, o).length || G.S[o].ally.size)); if (o !== undefined) { const sub = subjectsOf(G, o)[0]; if (ask(o, { threat: true, want: sub !== undefined ? mine > power(G, o) * 3.2 ? { sub } : { rid: sub } : { part: -1 } }, 240)) return; }
    }
    const prey = calm.filter(o => s.lord < 0 && !s.ally.has(o) && G.S[o].lord < 0 && mine > power(G, o) * 1.9 && s.rel[o] < 30 && G.tick * G.speed > 420 * SEC); if (prey.length && G.rng.next() < st.aggr * 0.12 * (m.lv.bold ?? 1)) { const o = G.rng.pick(prey), big = mine > power(G, o) * 3.2 && has(G, p, 'kingship'); ask(o, big ? { threat: true, pact: [has(G, p, 'navigation') && mine > power(G, o) * 5 ? 'colony' : 'protect'] } : { threat: true, want: { gold: Math.max(20, Math.floor(G.S[o].gold * 0.35 / 5) * 5) } }, 240); }
  }
  // 전쟁은 초반 6분이 지나고, 힘이 앞서고, 사이가 나쁜 이웃이 있을 때만 고민한다. 협박을 무시한 나라는 더 쉽게 노린다
  if (foesOf(G, p).length) m.next.war = G.tick + 150 * SEC; if (s.lord >= 0 || s.war.size || s.sup < 35 || (m.next.war ?? 0) > G.tick || G.tick * G.speed < 540 * SEC || s.chaos) return; const cities = citiesOf(G, p);
  for (const o of met) {
    if (warProblem(G, p, o)) continue; const near = G.cities.filter(c => c.owner === o && G.known[p].has(c.id)); if (!near.length) continue; const d = Math.min(...near.map(c => Math.min(...cities.map(x => distance(G.map, x.tile, c.tile))))); if (d > 13) continue; const walk = near.some(c => landReach(G, p, o).has(c.tile)); if (!walk && (!has(G, p, 'sailing') || near.some(c => cities.some(x => lands(G)[x.tile] === lands(G)[c.tile])))) continue; // 남의 닫힌 국경에 막혀 걸어갈 수 없는 상대와는 싸우지 않는다
    if (G.units.filter(u => u.owner === p && u.guard === undefined && UNITS[u.kind].str && !UNITS[u.kind].dom && u.kind !== 'scout').length < 10 + s.era) { m.arm = G.tick + 90 * SEC; continue; }
    const side = [o, ...G.S[o].ally, ...(G.S[o].lord >= 0 ? [G.S[o].lord] : [])].filter(x => !s.ally.has(x)).reduce((a, x) => a + power(G, x) * (x === o ? 1 : 0.6), 0), gang = met.filter(x => x !== o && atWar(G, x, o)).reduce((a, x) => a + power(G, x) * 0.5, 0), ratio = (mine + gang) / (side + 8), keen = o === m.rival ? 4 : o === m.prey ? 3 : 1, just = (s.cause[o] ?? 0) > G.tick; // 우리 상대와 이미 싸우는 국가, 상대의 동맹국까지 셈에 넣는다
    if (ratio > (o === m.rival ? 1.1 : 1.3) / (m.lv.bold ? 0.85 : 1) && !(m.fear && keen < 2 && ratio < 2.2) && G.rng.next() < (m.lv.bold ?? 1) * Math.max(st.aggr, keen > 3 ? 0.5 : 0) * 0.09 * keen * (just ? 5 : 1) * (s.r >= 0 && G.S[o].r === s.r ? 0.25 : 1) * Math.min(2.5, ratio) * (s.rel[o] < 0 ? 1.6 : 1)) { do_({ t: 'war', to: o }); return; }
  }
}
const lighter = t => { const x = { ...Object.fromEntries(['gold', 'sci', 'cul', 'faith'].map(k => [k, Math.floor(t[k] / 10) * 5])), res: {} }; if (burden(x) < TAX_MIN) x.gold = TAX_MIN; return x; }, army_ = (G, p) => G.units.filter(u => u.owner === p && UNITS[u.kind].str).length;
// 상대가 받을 만한 제안으로 다듬는다. 달라는 것을 줄이고, 우리에게 남는 장사일 때만 금을 얹는다. 그래도 거절당할 것 같으면 보내지 않는다
export function sensible(G, p, o, raw, wealth) {
  const d = cleanDeal(raw), e = 1 + G.S[p].era, view = () => ({ ...d, from: p, to: o, turn: 0 }); if (offerProblem(G, p, o, view())) return null; let v = judge(G, o, view()); if (v >= 0 && !d.pact.includes('peace')) return d;
  const ok = v >= 0 && deciders(G, view()).every(i => i === o || !bot(i) || agrees(G, i, view())); if (ok) return d;
  if (d.pact.includes('peace') && d.pact.length > 1) { const next = d.pact.includes('colony') ? d.pact.map(k => k === 'colony' ? 'protect' : k) : d.pact.includes('cede') && d.pact.length > 2 ? d.pact.filter(k => k !== 'cede') : ['peace']; return sensible(G, p, o, { pact: next, give: raw.give }, wealth); } // 땅을 넘기라는 조건이 안 통하면 전쟁 전으로 돌리자고 한다
  if (d.want.gold) { d.want.gold = Math.max(0, Math.floor((d.want.gold + v * 1.1) / 5) * 5); if (d.threat && d.want.gold < 20) return null; v = judge(G, o, view()); }
  while (v < 0 && d.want.pg > 5) { d.want.pg -= 5; v = judge(G, o, view()); }
  if (v < 0 && !d.threat && wealth > 0) { d.give.gold += Math.min(Math.floor(wealth * 0.5), Math.ceil(-v * 1.1 / 5) * 5); v = judge(G, o, view()); }
  if (v < 0 || offerProblem(G, p, o, view()) || d.pact.includes('peace') && deciders(G, view()).some(i => i !== o && bot(i) && !agrees(G, i, view()))) return null; if (d.threat || d.pact.some(k => k !== 'route' && k !== 'ally')) return d;
  return judge(G, p, { ...d, give: d.want, want: d.give, from: o, to: p, turn: 0 }) >= 0 ? d : null;
}
const cities_ = (G, p) => G.cities.reduce((n, c) => n + (c.owner === p), 0);
function pickFront(G, p, cities, army, m) {
  const call = (G.pings ?? []).filter(x => x.kind === 'atk' && G.tick - x.at < 120 * SEC && friendsOf(G, p).includes(x.p)).at(-1), asked = call && call.at !== m.heard && G.cities.find(c => atWar(G, p, c.owner) && G.known[p].has(c.id) && distance(G.map, c.tile, call.to) <= 2); // 우리 편이 공격하자고 가리킨 도시
  if (asked) { m.heard = call.at; if (m.front !== asked.id) { m.front = asked.id; m.go = false; } return asked; }
  const old = m.front && G.cities.find(c => c.id === m.front); const stuck = old && atWar(G, p, old.owner) && every(G, m, 'front', 45) && !landReach(G, p).has(old.tile); const top = m.alarm && atWar(G, p, m.alarm.i) ? m.alarm : null, heart = c => !top || c.owner !== top.i ? 0 : 8 + (top.how === 'science' ? c.id === G.space?.find(x => x.p === top.i)?.city ? 12 : 0 : top.how === 'conquest' ? c.capital && c.home !== top.i ? 9 : 0 : c.capital ? 5 : 0); if (old && atWar(G, p, old.owner) && !stuck && !(top && old.owner !== top.i)) return old; m.go = false;
  const land = landReach(G, p); const list = G.cities.filter(c => atWar(G, p, c.owner) && G.known[p].has(c.id)).map(c => [Math.min(...cities.map(x => distance(G.map, x.tile, c.tile))) + (land.has(c.tile) ? 0 : 30) + (c.b.includes('walls') ? 2 : 0) - (m.style.aim === 'conquest' && c.capital ? 5 : 0) - (c.was === p ? 5 : 0) - heart(c), c]).filter(x => x[0] < 30 || has(G, p, 'sailing')).sort((a, b) => a[0] - b[0]);
  m.front = list[0]?.[1].id ?? null; return list[0]?.[1] ?? null;
}
function patrol(G, p, u, front, foes, cities, go, idle, do_) { // 배: 보이는 적 배를 쫓고, 전쟁 중이면 바닷가 적 도시를 포격하고, 평소에는 우리 바다를 돈다
  const { map } = G; if (idle(u) && G.units.some(x => x.in === u.id) && !do_({ t: 'unload', units: [u.id] })) { const c = cities.filter(c => coastal(G, c)).sort((a, b) => distance(map, a.tile, u.tile) - distance(map, b.tile, u.tile))[0]; return !!c && do_({ t: 'move', units: [u.id], to: c.tile }); } const r = UNITS[u.kind].range, sea = (tile, near) => within(map, tile, near).filter(t => isWater(map, t) && G.fog[p][t] && canEnter(G, p, u.kind, t)), close = (a, b) => distance(map, a.tile, u.tile) - distance(map, b.tile, u.tile);
  const foe = foes.filter(f => isWater(map, f.tile) && distance(map, f.tile, u.tile) <= 9).sort(close)[0], town = !foe && G.cities.filter(c => atWar(G, p, c.owner) && G.known[p].has(c.id) && sea(c.tile, r).length).sort((a, b) => (b.id === front?.id) - (a.id === front?.id) || close(a, b))[0], goal = health(u) < 0.35 ? null : foe ?? town;
  if (goal) { if (distance(map, goal.tile, u.tile) <= r) return false; if (!sea(goal.tile, r).length || u.aim === goal.tile && !idle(u)) return false; go(u, goal.tile); return true; }
  if (!idle(u)) return false; if (!front && !G.units.some(x => x.owner === p && x.kind === u.kind && x.id < u.id) && G.rng.next() < 0.3) { const to = frontier(G, p, u); if (to >= 0) return do_({ t: 'move', units: [u.id], to }); } // 한 척은 바다를 돌며 새 땅을 찾는다
  if (G.rng.next() > 0.05) return false; const ports = cities.filter(c => coastal(G, c)); if (!ports.length) return false; const spots = sea(G.rng.pick(ports).tile, 4); if (!spots.length) return false; const to = G.rng.pick(spots); for (const x of G.units) if (x.owner === p && x.tile === u.tile && x.kind === u.kind && !x.in) go(x, to); return true;
}
function settle(G, p, m, u, cities, claimed, do_) {
  if (u.progress > 0) return; const { map } = G;
  if (u.site === u.tile && do_({ t: 'found', unit: u.id })) return;
  if (u.path.length && u.site !== undefined && !foundProblem(G, p, u.site)) { claimed.add(u.site); return; }
  if (u.over >= 0 && foundProblem(G, p, u.over)) u.over = undefined; const s = findSites(G, p, cities, u.tile).filter(x => ![...claimed].some(t => distance(map, t, x.id) < 4)).map(x => ({ id: x.id, v: x.score - distance(map, x.id, u.tile) * 0.9 })).sort((a, b) => b.v - a.v);
  for (const x of s.slice(0, 3)) { u.site = x.id; if (x.id === u.tile || do_({ t: 'move', unit: u.id, to: x.id })) { claimed.add(x.id); return; } u.site = undefined; }
  if (!s.length && !(u.over >= 0)) u.over = overseas(G, p, m, cities, u.tile).find(x => ![...claimed].some(t => distance(map, t, x.id) < 4))?.id; if (u.over >= 0) claimed.add(u.over); // 바다 건너로 갈 배를 기다린다
  if (!s.length && (u.idle = (u.idle ?? 0) + 1) > (u.over >= 0 ? 400 : 40)) do_({ t: 'disband', unit: u.id });
}
const allSites = (G, p, m, cities, units) => { const l = findSites(G, p, cities, cities[0].tile); return l.length || !has(G, p, 'sailing') ? l : overseas(G, p, m, cities, cities[0].tile).slice(0, 2); };
function overseas(G, p, m, cities, from) { // 배를 타야 갈 수 있는 도시 자리. 온 땅을 훑으므로 10초에 한 번만 센다
  if (!has(G, p, 'sailing')) return []; if (G.tick >= (m.seaAt ?? 0)) { m.seaAt = G.tick + 10 * SEC; const id = lands(G); m.sites = findSites(G, p, cities, -1, t => id[t] !== id[from] && within(G.map, t, 6).some(n => G.map.terrain[n] === 1 && G.fog[p][n])); } return m.sites;
}
function findSites(G, p, cities, from, test = () => true) {
  const { map } = G, fog = G.fog[p], out = [];
  for (const id of from < 0 ? fog.keys() : reachable(G, p, from)) {
    if (from < 0 && (!fog[id] || !canEnter(G, p, 'settler', id) || !test(id))) continue;
    if (isWater(map, id) || foundProblem(G, p, id)) continue; const home = Math.min(...cities.map(c => distance(map, c.tile, id))); if (home > (has(G, p, 'sailing') ? 15 : 10)) continue;
    let score = -home * 0.6; for (const t of within(map, id, 2)) { if (!fog[t] || G.owner[t] >= 0) continue; const y = tileYield(map, t, 0), r = RESOURCES[map.resource[t]]; score += (y[0] + y[1] * 1.3 + y[2] * 0.6 + (r && r.era === 0 ? 1 : 0)) * 0.45; }
    if (score > 4) out.push({ id, score });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 30);
}
function reachable(G, p, from, kind = 'warrior') {
  const fog = G.fog[p], seen = new Uint8Array(fog.length), list = [from]; seen[from] = 1;
  for (let i = 0; i < list.length; i++) for (const n of neighbors(G.map, list[i])) if (!seen[n] && fog[n] && canEnter(G, p, kind, n)) { seen[n] = 1; list.push(n); }
  return list;
}
function frontier(G, p, u) { // 가까운 순서로 보면서, 아직 모르는 땅과 맞닿은 칸을 찾는다
  const found = []; for (const t of reachable(G, p, u.tile, u.kind)) if (t !== u.tile && G.owner[t] !== p && neighbors(G.map, t).some(n => !G.fog[p][n])) { found.push(t); if (found.length >= 6) break; }
  return found.length ? G.rng.pick(found) : -1;
}
