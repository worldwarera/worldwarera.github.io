// 맞붙기: 적 가까이 온 부대마다 싸울 자리를 하나씩 맡긴다. 앞이 막혀 있으면 기다리지 않고, 걸어서 닿는 다른 자리로 돌아가 함께 싸운다
// 근접 유닛은 적과 맞닿은 빈 칸으로, 쏘는 유닛은 적과 닿지 않으면서 사거리가 닿는 칸으로 간다. 앞자리를 차지한 쏘는 유닛은 뒤로 비켜 준다
import { neighbors, within, distance } from './hex.js';
import { isWater } from './mapgen.js';
import { UNITS } from './data.js';
import { SEC, canEnter, foreignCity, hostileAt, moveCost } from './sim.js';
import { add, crowds, fits, soldier } from './squad.js';
import { clash, mayPass } from './war.js';

const FAR = 11, still = u => !u.progress && !u.path.length; // 이만큼 걸어서 닿는 자리까지만 찾는다
function reach(G, p, kind, from) { // 적을 피해 걸어서 닿는 칸들과 걸리는 품
  const m = new Map([[from, { c: 0, by: -1 }]]), q = [from];
  const shut = t => t !== from && G.at.get(t)?.some(u => u.owner === p && soldier(u) && !u.in && still(u)) && neighbors(G.map, t).some(n => G.fog[p][n] === 2 && hostileAt(G, p, n)); // 적과 맞닿은 우리 부대 위로는 지나가지 않는다
  for (let i = 0; i < q.length; i++) { const t = q[i], a = m.get(t).c; if (shut(t)) continue; for (const n of neighbors(G.map, t)) { const c = a + moveCost(G, kind, t, n), old = m.get(n); if (c > FAR || old && old.c <= c + 1e-6 || !canEnter(G, p, kind, n) || foreignCity(G, p, n) || G.owner[n] >= 0 && G.owner[n] !== G.owner[t] && !mayPass(G, p, G.owner[n]) || G.fog[p][n] === 2 && hostileAt(G, p, n)) continue; m.set(n, { c, by: t }); q.push(n); } }
  return m;
}
function go(G, S, way, to) { // 찾은 길 그대로 함께 간다
  const path = []; for (let t = to; way.get(t).by >= 0; t = way.get(t).by) path.push(t); path.reverse(); const g = Math.min(...S.map(u => u.id));
  for (const u of S) Object.assign(u, { path: u.progress > 0 ? [u.path[0], ...path] : path.slice(), goal: to, plan: null, board: 0, drop: undefined, halt: undefined, g: S.length > 1 ? g : 0, late: G.tick });
}
const leave = (m, S) => { const u = S[0], t = u.plan?.length ? u.plan.length > 1 ? u.plan.at(-2) : u.goal : u.path.length ? u.goal : u.tile, o = m.get(t); if (o?.kind === u.kind && (o.n -= S.length) <= 0) m.delete(t); return t; }; // 이 부대가 맡아 둔 자리를 비운다
// list의 유닛이 foes(적이 있는 칸들)와 싸우게 한다. 할 일을 맡은 유닛들을 돌려준다
export function joinFight(G, p, list, foes) {
  const { map } = G, done = new Set(), F = foes.filter(t => hostileAt(G, p, t)); if (!F.length) return done; const by = new Map();
  for (const u of list) if (soldier(u) && UNITS[u.kind].dom !== 'sea' && !u.in && !u.board) { const k = (u.progress > 0 ? 'm' + u.path[0] + '/' + u.tile : u.tile) + u.kind; by.set(k, [...(by.get(k) ?? []), u]); }
  const near = t => Math.min(...F.map(f => distance(map, f, t))), at = S => S[0].progress > 0 ? S[0].path[0] : S[0].tile, reachOf = S => UNITS[S[0].kind].range ?? 1, all = [...by.values()].sort((a, b) => (reachOf(a) > 1) - (reachOf(b) > 1) || near(at(a)) - near(at(b))), m = crowds(G, p, []);
  const soft = new Set(F.filter(t => { const l = G.at.get(t)?.filter(o => clash(G, p, o.owner)) ?? []; return !G.cityAt.get(t) && l.length && l.every(o => UNITS[o.kind].range); })), town = new Set(F.filter(t => G.cityAt.get(t))), hot = t => neighbors(map, t).some(n => G.fog[p][n] === 2 && !town.has(n) && G.at.get(n)?.some(o => UNITS[o.kind].str && !UNITS[o.kind].dom && clash(G, p, o.owner))); // 적의 근접 부대가 닿는 칸
  const dry = (S, t) => UNITS[S[0].kind].dom || !isWater(map, t), spots = (S, way, r) => { const out = []; for (const [t, { c }] of way) { if (!dry(S, t) || G.cityAt.get(t) || !fits(m, t, S[0].kind, S.length)) continue; const d = near(t); if (d > r || d < 1) continue; let v = c;
    if (r > 1) v += (hot(t) ? 5 : 0) + (d < r ? 1.5 : 0); else { const n = neighbors(map, t); if (n.some(x => soft.has(x))) v -= 1.5; v -= Math.min(2, n.filter(x => F.includes(x) && neighbors(map, x).some(y => y !== t && G.at.get(y)?.some(o => o.owner === p && !UNITS[o.kind].range))).length); if (n.some(x => town.has(x) && G.cityAt.get(x).broke)) v -= 4; else if (!n.some(x => F.includes(x) && !town.has(x)) && m.get(t)) v -= 1.5; } /* 뒤의 궁수를 노리고, 우리 편이 이미 치고 있는 적을 옆에서 함께 치고, 무너진 도시로 먼저 들어가고, 도시만 칠 때는 뭉친다 */ if (map.relief[t] === 1 || map.feature[t]) v -= 0.4; out.push([v, t]); } return out.sort((a, b) => a[0] - b[0]); };
  const back = (S, wide) => { // 쏘는 부대가 앞자리를 비켜 준다
    if (S.some(u => u.stepped > G.tick)) return false; const r = reachOf(S), way = reach(G, p, S[0].kind, S[0].tile), had = leave(m, S), t = spots(S, way, r).find(([, t]) => t !== S[0].tile && way.get(t).c <= 4 && !hot(t) && (!wide || near(t) > 1))?.[1]; if (t === undefined) { add(m, had, S[0].kind, S.length); return false; } go(G, S, way, t); for (const u of S) { u.free = G.tick + 4 * SEC; u.stepped = G.tick + 10 * SEC; } add(m, t, S[0].kind, S.length); return true; };
  for (const S of all) {
    const u = S[0], r = reachOf(S), here = at(S), d = near(here), take = () => { for (const x of S) done.add(x); };
    if (!u.progress && d <= r) { if (r > 1 && u.kind && !UNITS[u.kind].dom && hot(here) && all.some(X => reachOf(X) === 1 && distance(map, at(X), here) <= 3)) { take(); if (back(S, false)) continue; } take(); if (u.path.length && (r > 1 || !F.includes(u.path[0]))) for (const x of S) { x.path = []; x.plan = null; } continue; } // 이미 싸우고 있다
    if (u.path.length && !u.plan?.length && u.goal >= 0 && near(u.goal) <= r && near(u.goal) >= 1 && !G.cityAt.get(u.goal) && !u.path.some(t => G.fog[p][t] === 2 && hostileAt(G, p, t)) && G.tick - (u.halt ?? -99) > 5) { take(); continue; } // 맡은 자리로 가는 중
    const way = reach(G, p, u.kind, here), had = leave(m, S); let best = spots(S, way, r)[0];
    if (!best && r === 1) { // 빈자리가 없으면 앞자리에 선 우리 쏘는 부대와 자리를 바꾼다
      const X = all.filter(X => reachOf(X) > 1 && still(X[0]) && near(X[0].tile) === 1 && way.has(X[0].tile)).sort((a, b) => way.get(a[0].tile).c - way.get(b[0].tile).c).find(X => back(X, true)); if (X && fits(m, X[0].tile, u.kind, S.length)) best = [0, X[0].tile];
    }
    if (best) { const t = best[1]; if (t !== u.tile || u.progress) go(G, S, way, t); add(m, t, u.kind, S.length); take(); } else { add(m, had, u.kind, S.length); if (d <= 2) { take(); if (u.path.length && !u.progress) for (const x of S) { x.path = []; x.plan = null; } } }
  }
  return done;
}
