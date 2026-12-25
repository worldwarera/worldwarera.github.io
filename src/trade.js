// 바닷길 교역: 항해술과 항구가 있으면 배를 따로 만들지 않아도 상선이 저절로 떠서 먼 나라와 교역로를 잇는다
import { neighbors } from './hex.js';
import { SEC, addUnit, bordering, canEnter, citiesOf, has, kill, portOk, say, slips } from './sim.js';

const REST = 60; // 상선이 가라앉은 뒤 새 상선이 나올 때까지 걸리는 초
// a의 항구에서 b의 영토에 닿는 바다까지 가장 짧은 뱃길. 없으면 null. 여러 곳에서 자주 물으므로 10초 동안 기억한다
export function lane(G, a, b) {
  if (!has(G, a, 'sailing')) return null; const memo = G.lanes ??= new Map(), key = a * 1000 + b, old = memo.get(key); if (old && G.tick - old.at < 10 * SEC && G.tick >= old.at) return old.path;
  const from = new Map(), queue = []; for (const c of citiesOf(G, a)) if (portOk(G, c)) for (const t of slips(G, c)) if (!from.has(t) && canEnter(G, a, 'merchant', t)) { from.set(t, -1); queue.push(t); }
  let path = null; for (let i = 0; i < queue.length && !path; i++) {
    const t = queue[i]; if (G.owner[t] === b || neighbors(G.map, t).some(n => G.owner[n] === b)) { path = []; for (let x = t; x >= 0; x = from.get(x)) path.unshift(x); break; }
    for (const n of neighbors(G.map, t)) if (!from.has(n) && canEnter(G, a, 'merchant', n)) { from.set(n, t); queue.push(n); }
  }
  memo.set(key, { at: G.tick, path }); return path;
}
export const seaRoute = (G, a, b) => lane(G, a, b) ?? lane(G, b, a);
const sail = (u, path) => { u.path = path.slice(1); u.goal = path.at(-1); u.progress = 0; };
export function tradeTick(G) { // 2초에 한 번. 국경이 닿지 않은 교역로마다 상선 한 척이 두 나라를 오간다
  const live = new Set(); for (const u of G.units) if (u.kind === 'merchant') live.add(u);
  G.S.forEach((s, a) => { for (const b of s.trade) {
    if (a > b || bordering(G, a, b)) continue; const key = a + ':' + b, ship = [...live].find(u => u.mate === key);
    if (ship) { live.delete(ship); if (!ship.path.length) { if (ship.tile === ship.lane[0]) sail(ship, ship.lane); else if (ship.tile === ship.lane.at(-1)) sail(ship, ship.lane.slice().reverse()); else kill(G, ship); } continue; }
    const wait = (G.docks ??= {})[key]; if (wait > G.tick) continue; const own = lane(G, a, b) ? a : b, path = own === a ? lane(G, a, b) : lane(G, b, a); G.docks[key] = G.tick + REST * SEC; if (!path) continue;
    const u = addUnit(G, 'merchant', own, path[0]); u.mate = key; u.lane = path; say(G, own, `${G.nations[own === a ? b : a].name}까지 오갈 상선이 항구에서 떠났습니다`);
  } });
  for (const u of live) kill(G, u); // 교역로가 끊기면 상선도 사라진다
}
