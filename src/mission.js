// 자동 전도: 플레이어는 전도 방침과 신앙을 쓸 곳만 정하고, 선교사를 부르고 보내는 일은 여기서 한다. 직접 부르거나 움직인 선교사(u.hand)는 건드리지 않는다
// s.pray = { way: 'hand'|'home'|'near'|'pick', to: [나라], use: 'preach'|'feast'|'both', next: 반반일 때 다음에 할 것 }
import { neighbors, within, distance } from './hex.js';
import { isWater, landsOf } from './mapgen.js';
import { UNITS, health } from './data.js';
import { SEC, atWar, canEnter, cargo, citiesOf, coastal, has, land, order, room, approach } from './sim.js';
import { banned, feastProblem, guarded, missionaryProblem, openTo, preach, reformProblem, reformCost, missionaryCost, feastCost, religionCommand, religionOf } from './religion.js';
import { isRebel } from './war.js';

export const WAYS = { hand: ['직접 하기', '선교사와 축제를 모두 직접 합니다'], home: ['우리 도시 먼저', '우리 도시가 모두 믿을 때까지 전도합니다'], near: ['가까운 나라로', '우리 도시부터 채우고 가까운 나라로 넓힙니다'], pick: ['나라 고르기', '고른 나라의 도시에 집중합니다'] };
export const USES = { preach: '전도', feast: '축제', both: '반반' };
export const prayOf = s => s.pray ?? { way: 'hand', to: [], use: 'preach', next: 'preach' };
const PER_CITY = 4, LED = 1200; // 한 도시에 함께 보내는 선교사 수, 플레이어가 움직인 배를 빌리지 않는 시간(틱, 60초)
export const faithOf = (G, p) => religionOf(G, p) >= 0 ? religionOf(G, p) : G.S[p].creed; // 퍼뜨릴 종교: 우리가 만든 종교, 없으면 국교
export const reserve = (G, p) => { const R = G.religions[religionOf(G, p)]; return R && R.b.length < 2 && has(G, p, 'theology') ? reformCost : 0; }; // 종교 개혁에 쓸 신앙은 남겨 둔다

export function prayCommand(G, p, cmd) {
  if (Array.isArray(cmd.units)) { const l = G.units.filter(u => u.owner === p && u.kind === 'missionary' && cmd.units.includes(u.id)); for (const u of l) u.hand = false; return l.length ? '' : '선교사를 고르세요'; }
  const s = G.S[p], a = structuredClone(prayOf(s));
  if (cmd.way !== undefined) { if (!Object.hasOwn(WAYS, cmd.way)) return '전도 방침을 고르세요'; a.way = cmd.way; }
  if (cmd.use !== undefined) { if (!Object.hasOwn(USES, cmd.use)) return '신앙을 쓸 곳을 고르세요'; a.use = cmd.use; }
  if (cmd.nation !== undefined) { const o = cmd.nation; if (!Number.isInteger(o) || o === p || !G.S[o]?.alive || !s.met.has(o) || isRebel(G, o)) return '만난 나라만 고를 수 있습니다'; a.to = a.to.includes(o) ? a.to.filter(x => x !== o) : [...a.to, o]; }
  s.pray = a; for (const u of G.units) if (u.owner === p && u.kind === 'missionary' && !u.hand && u.mission && !u.in) { u.mission = 0; u.path = u.path.slice(0, u.progress > 0 ? 1 : 0); } // 방침을 바꾸면 새로 고른다
  return '';
}
const willing = (G, p, r, c) => (c.r !== r || c.owner !== p && (c.f[r] ?? 0) < 70) && // 남의 도시는 곧 되돌아가지 않게 신자 70%까지 채운다
  G.known[p].has(c.id) && !isRebel(G, c.owner) && !c.riot && !guarded(G, c, r) && (c.owner === p || !atWar(G, p, c.owner) && !banned(G, c.owner, p, r));
export function goalsOf(G, p) { // 지금 전도할 도시들
  const a = prayOf(G.S[p]), r = faithOf(G, p); if (a.way === 'hand' || r < 0) return []; const all = G.cities.filter(c => willing(G, p, r, c)), home = all.filter(c => c.owner === p);
  return a.way === 'pick' ? all.filter(c => a.to.includes(c.owner)) : a.way === 'home' || home.length ? home : all.filter(c => c.owner !== p);
}
export function prayNote(G, p) { // 화면에 보여 주는 지금 상태 한 줄
  const s = G.S[p], a = prayOf(s), r = faithOf(G, p); if (a.way === 'hand') return ''; if (r < 0) return '먼저 종교를 만들거나 국교를 정해야 합니다';
  if (a.use !== 'preach' && feastProblem(G, p) === '먼저 국교를 정해야 합니다') return '축제를 열려면 먼저 국교를 정해야 합니다'; const keep = reserve(G, p) ? `. 종교 개혁에 쓸 신앙 ${reformCost}은 남겨 둡니다` : ''; if (a.use === 'feast') return '신앙이 모이면 축제를 엽니다' + keep;
  if (a.way === 'pick') { if (!a.to.length) return '전도할 나라를 고르세요'; if (!goalsOf(G, p).length) return '고른 나라에 지금 전도할 수 있는 도시가 없습니다. 아직 못 찾았거나, 이미 믿거나, 전쟁 중이거나, 포교금지령이 내렸습니다'; }
  const n = goalsOf(G, p).length, own = G.units.filter(u => u.owner === p && u.kind === 'missionary' && !u.hand).length; if (!n) return a.way === 'home' ? '우리 도시가 모두 믿습니다' : '지금 전도할 수 있는 도시가 없습니다';
  if (!own && !citiesOf(G, p).some(c => c.r === r && c.b.some(b => b === 'shrine' || b === 'temple' || b === 'cathedral'))) return '이 종교를 믿는 우리 도시에 성소나 신전이 있어야 선교사를 부를 수 있습니다'; const id = landsOf(G), ours = new Set(citiesOf(G, p).map(c => id[c.tile])); if (!goalsOf(G, p).some(c => ours.has(id[c.tile]))) { if (s.war.size) return '남은 도시가 모두 바다 건너에 있습니다. 전쟁이 끝나야 배를 빌립니다'; if (!G.units.some(u => u.owner === p && UNITS[u.kind].hold)) return '남은 도시가 모두 바다 건너에 있습니다. 배를 만들어 두면 태워 보냅니다'; }
  return `전도할 도시 ${n}곳, 움직이는 선교사 ${own}명${keep}`;
}
const idle = u => !u.path.length && !u.progress && u.drop === undefined;
const halt = u => { u.mission = 0; u.path = u.path.slice(0, u.progress > 0 ? 1 : 0); };
function sails(G, ship, c) { const why = land(G, ship, c.tile); ship.path = []; ship.drop = undefined; return !why || why === '태운 유닛이 없습니다'; } // 배가 그 도시 앞까지 갈 수 있는지 길만 찾아 본다
function guide(G, p, r, u, goals, busy, ships) { // 선교사 한 명
  const id = landsOf(G), risky = () => u.path.some(t => G.owner[t] >= 0 && banned(G, G.owner[t], p, u.r)), worth = (c, at) => distance(G.map, c.tile, at) + (G.S[c.owner].r === r ? 14 : 0) - (c.f[r] ?? 0) * 0.3 + (1 - openTo(G, c, r)) * 14 - (busy.has(c.id) ? 4 : 0); // 한 곳씩 힘을 모아야 믿음이 바뀐다. 조금씩 나누면 곧 되돌아간다
  const list = goals.filter(c => (busy.get(c.id) ?? 0) < PER_CITY && !((u.skip?.[c.id] ?? 0) > G.tick)).sort((a, b) => worth(a, u.tile) - worth(b, u.tile)), miss = c => { (u.skip ??= {})[c.id] = G.tick + 60 * SEC; }, take = c => busy.set(c.id, (busy.get(c.id) ?? 0) + 1);
  if (u.in) { // 배 위: 배가 쉬고 있으면 다음 도시 앞으로 간다
    const ship = G.units.find(x => x.id === u.in); if (!ship || !idle(ship) || G.tick - (ship.led ?? -1e9) < LED) return; const late = G.units.filter(x => x.board === ship.id && !x.hand); if (late.length && G.tick - (ship.since ??= G.tick) < 25 * SEC) return; ship.since = undefined; for (const x of late) { x.board = 0; halt(x); } // 함께 탈 선교사를 잠깐 기다렸다가 떠난다
    for (const c of list.slice(0, 3)) { if (!land(G, ship, c.tile)) { take(c); return; } miss(c); } const h = citiesOf(G, p).sort((a, b) => distance(G.map, a.tile, ship.tile) - distance(G.map, b.tile, ship.tile))[0]; if (h) land(G, ship, h.tile); return;
  }
  if (u.mission) { const c = G.cities.find(x => x.id === u.mission); if (!c || !willing(G, p, r, c) || risky()) halt(u); return; }
  if (u.board || !idle(u) || (u.rest ?? 0) > G.tick) return;
  const go = l => { for (const c of l.filter(c => id[c.tile] === id[u.tile]).slice(0, 3)) { if (!preach(G, u, c)) { if (!risky()) { take(c); return true; } halt(u); } miss(c); } return false; }, help = () => prayOf(G.S[p]).way === 'pick' && go(G.cities.filter(c => c.owner === p && willing(G, p, r, c) && !((u.skip?.[c.id] ?? 0) > G.tick))); // 고른 나라에 갈 길이 없으면 믿음을 잃은 우리 도시라도 돕는다
  if (go(list)) return;
  const far = list.filter(c => id[c.tile] !== id[u.tile]).slice(0, 3); if (far.length && !G.S[p].war.size && ships.length) { // 바다 건너: 쉬는 배를 빌린다. 전쟁 중에는 빌리지 않는다
    const { map } = G, ship = ships.slice().sort((a, b) => distance(map, a.tile, u.tile) - distance(map, b.tile, u.tile))[0], by = neighbors(map, ship.tile).some(t => id[t] === id[u.tile]); u.rest = G.tick + 5 * SEC; if (!far.some(c => sails(G, ship, c) || miss(c))) { if (!help()) u.rest = G.tick + 20 * SEC; return; } const coming = G.units.filter(x => x.board === ship.id).length;
    if (by && room(G, ship) > coming && approach(G, u, ship)) { ship.base ??= ship.tile; if (room(G, ship) <= coming + 1) ships.splice(ships.indexOf(ship), 1); return; } ships.splice(ships.indexOf(ship), 1); if (by) return;
    const port = citiesOf(G, p).filter(c => coastal(G, c) && id[c.tile] === id[u.tile]).sort((a, b) => distance(map, a.tile, u.tile) - distance(map, b.tile, u.tile))[0], near = port && within(map, port.tile, 2).filter(t => isWater(map, t) && canEnter(G, p, ship.kind, t) && neighbors(map, t).some(n => id[n] === id[u.tile])).sort((a, b) => distance(map, a, ship.tile) - distance(map, b, ship.tile));
    for (const t of (near ?? []).slice(0, 3)) { const from = ship.tile; if (order(G, ship, t)) { ship.base ??= from; return; } } return;
  }
  if (help()) return; if (G.owner[u.tile] !== p) { const h = citiesOf(G, p).filter(c => id[c.tile] === id[u.tile]).sort((a, b) => distance(G.map, a.tile, u.tile) - distance(G.map, b.tile, u.tile))[0]; if (h && !order(G, u, h.tile)) u.rest = G.tick + 20 * SEC; } // 할 일이 없으면 우리 땅으로 돌아온다
}
function spend(G, p, r, a, goals, monks) { // 신앙 쓰기
  const s = G.S[p], keep = reserve(G, p), cost = missionaryCost(G, p), feast = () => !feastProblem(G, p) && s.faith >= feastCost(G, p) + keep && !religionCommand(G, p, { t: 'feast' });
  const call = () => { if (s.faith < cost + keep || monks.length >= Math.min(2 + s.era + Math.floor(s.faith / cost / 4), 12, goals.length * PER_CITY)) return false; const id = landsOf(G), far = c => Math.min(...goals.map(g => distance(G.map, g.tile, c.tile) + (id[g.tile] === id[c.tile] ? 0 : 20))), from = citiesOf(G, p).filter(c => c.r === r && !missionaryProblem(G, p, c)).sort((x, y) => far(x) - far(y))[0]; if (!from || religionCommand(G, p, { t: 'missionary', city: from.id })) return false; G.units.at(-1).hand = false; return true; };
  if (a.use === 'preach') { if (goals.length) call(); return; } if (a.use === 'feast') { feast(); return; }
  if (a.next === 'feast' || !goals.length) { if (feast()) a.next = 'preach'; else if (goals.length && s.faith >= feastCost(G, p) + cost + keep) call(); } else if (call()) a.next = 'feast';
}
export function prayTick(G) { // 1초에 한 번
  G.S.forEach((s, p) => {
    if (!s.alive || G.bots?.has(p)) return; const a = prayOf(s); for (const x of G.units) if (x.base !== undefined && !x.fleet && x.owner === p && idle(x) && !cargo(G, x).length && !G.units.some(u => u.board === x.id)) { if (x.tile === x.base) x.base = undefined; else if ((x.wait = (x.wait ?? 0) + 1) > 15) { x.wait = 0; const to = x.base; x.base = undefined; order(G, x, to); } } else if (x.base !== undefined && x.owner === p) x.wait = 0; // 빌린 배는 있던 자리로 돌려보낸다
    if (a.way === 'hand') return; const r = faithOf(G, p); if (r < 0) return; const goals = goalsOf(G, p), monks = G.units.filter(u => u.owner === p && u.kind === 'missionary' && !u.hand && u.r === r), busy = new Map(); for (const u of G.units) if (u.owner === p && u.mission) busy.set(u.mission, (busy.get(u.mission) ?? 0) + 1);
    const ships = monks.length && has(G, p, 'sailing') ? G.units.filter(u => u.owner === p && UNITS[u.kind].hold && idle(u) && !u.fleet && !G.S[p].corps.some(c => c.id === u.corps && (c.order === 'attack' || c.push || c.sail)) && room(G, u) > 0 && !cargo(G, u).some(x => x.kind !== 'missionary') && health(u) > 0.4 && G.tick - (u.led ?? -1e9) > LED) : [];
    for (const u of monks) if ((G.tick / SEC + u.id) % 2 < 1) guide(G, p, r, u, goals, busy, ships); if (a.use !== 'preach' || goals.length) spend(G, p, r, a, goals, monks);
  });
}
