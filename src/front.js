// 전선: 군단이 상대 나라와 맞닿은 국경에 몇 무리로 늘어서서 막는다. 진격하면 그 나라의 도시를 가까운 곳부터 차례로 함께 공격한다
// c.foe = 맡은 상대 나라, c.push = 진격 중인지, c.st.posts = 무리마다 설 칸, u.post = 그 유닛이 설 칸
import { neighbors, within, distance } from './hex.js';
import { isWater } from './mapgen.js';
import { UNITS, health } from './data.js';
import { SEC, atWar, canEnter } from './sim.js';
import { send, soldier, widen } from './squad.js';
import { clash } from './war.js';

const GAP = 10, GROUP = 5, POSTS = 7; // 사이에 빈 땅이 이만큼까지면 전선으로 본다, 한 무리의 크기, 무리는 많아야 일곱
export function frontOf(G, p, o) { // 상대 땅을 마주 보는 우리 땅의 맨 앞 칸들. 땅으로 이어지지 않으면 빈 목록
  const { map } = G, fog = G.fog[p], far = new Map(), out = []; let now = []; for (let t = 0; t < G.owner.length; t++) if (G.owner[t] === o && fog[t] && canEnter(G, p, 'warrior', t)) { far.set(t, 0); now.push(t); }
  let low = Infinity; for (let d = 1; now.length && d <= GAP && d <= low + 2; d++) { const next = []; for (const t of now) for (const n of neighbors(map, t)) { if (far.has(n) || !fog[n] || !canEnter(G, p, 'warrior', n)) continue; far.set(n, d); if (G.owner[n] === p) { low = Math.min(low, d); if (!G.cityAt.get(n)) out.push(n); } else next.push(n); } now = next; }
  const forts = G.cities.filter(c => c.owner === o && G.known[p].has(c.id)), calm = out.filter(t => forts.every(c => distance(map, c.tile, t) > 3)); return calm.length ? calm : out; // 적 도시가 쏘는 자리는 피한다
}
function spread(G, line, n) { // 전선을 따라 고르게 떨어진 칸들
  const mid = line.map(t => [line.reduce((a, x) => a + distance(G.map, t, x), 0), t]).sort((a, b) => a[0] - b[0])[0][1], out = [mid]; if (n < 2) return out;
  const gap = t => Math.min(...out.map(x => distance(G.map, x, t))); if (n === 2 || n > 3) out.pop(), out.push(line.slice().sort((a, b) => distance(G.map, b, mid) - distance(G.map, a, mid))[0]);
  while (out.length < n) { const t = line.slice().sort((a, b) => gap(b) - gap(a))[0]; if (gap(t) < 2) break; out.push(t); } return out;
}
const idle = u => !u.path.length && !u.plan?.length, back = u => !!UNITS[u.kind].range;
function assign(G, p, l, posts) { // 종류마다 무리에 고르게 나눈다. 이미 가까이 있는 무리부터 넣는다
  for (const f of [u => !back(u), back]) { const all = l.filter(f), room = new Map(posts.map((t, i) => [t, Math.floor(all.length / posts.length) + (i < all.length % posts.length ? 1 : 0)])); for (const u of all.sort((a, b) => a.tile - b.tile || a.id - b.id)) { const t = posts.filter(t => room.get(t) > 0).sort((a, b) => distance(G.map, a, u.tile) - distance(G.map, b, u.tile))[0]; u.post = t; room.set(t, room.get(t) - 1); } }
}
const rear = (G, p, t, o) => { const near = n => Math.min(9, ...within(G.map, n, 3).filter(x => G.owner[x] === o).map(x => distance(G.map, x, n))); return neighbors(G.map, t).filter(n => G.owner[n] === p && canEnter(G, p, 'warrior', n) && !G.cityAt.get(n)).sort((a, b) => near(b) - near(a))[0] ?? t; };
export function holdLine(G, p, all, c) { // 저마다 맡은 칸에 서 있다가, 전선 가까이나 우리 땅으로 들어온 적을 함께 몰아낸다
  const { map } = G, S = c.st, l = all.filter(u => !u.in && !u.board && !(u.rout > G.tick)); if (!l.length) return; widen(G, p, l);
  if (!S.posts || G.tick >= (S.scan ?? 0)) { S.scan = G.tick + 6 * SEC; const line = frontOf(G, p, c.foe), n = Math.max(1, Math.min(POSTS, Math.round(l.length / GROUP))); if (!line.length) { S.posts = null; return; } if (!S.posts || S.posts.some(t => !line.includes(t)) || S.n !== n) { S.n = n; S.posts = spread(G, line, n); for (const u of l) u.post = -1; } }
  if (l.some(u => !S.posts.includes(u.post))) assign(G, p, l, S.posts);
  const near = t => Math.min(...S.posts.map(x => distance(map, x, t))), foes = []; for (const [t, x] of G.at) if (G.fog[p][t] === 2 && !G.cityAt.get(t) && near(t) <= (G.owner[t] === p ? 6 : 2) && x.some(o => soldier(o) && !UNITS[o.kind].dom && clash(G, p, o.owner) && !(o.rout > G.tick))) foes.push(t);
  const busy = new Set(); if (foes.length) { const by = new Map(); for (const u of l) { const t = foes.slice().sort((a, b) => distance(map, a, u.tile) - distance(map, b, u.tile))[0], d = distance(map, t, u.tile); if (d > 8 || health(u) < 0.4 && d > 2) continue; busy.add(u); if (d > (UNITS[u.kind].range ?? 1) && (u.aim2 !== t || idle(u))) { u.aim2 = t; by.set(t, [...(by.get(t) ?? []), u]); } } for (const [t, x] of by) send(G, x, t); }
  for (const t of S.posts) { const at = rear(G, p, t, c.foe), go = l.filter(u => u.post === t && !busy.has(u) && idle(u) && distance(map, u.tile, t) > 2); for (const [x, to] of [[go.filter(u => !back(u)), t], [go.filter(back), at]]) if (x.length) send(G, x, to); }
}
export function nextGoal(G, p, c, l, reach) { // 진격할 다음 도시: 갈 수 있는 곳 가운데 가까운 곳
  const d = x => Math.min(...l.map(u => distance(G.map, u.tile, x.tile))); return G.cities.filter(x => x.owner === c.foe && G.known[p].has(x.id)).sort((a, b) => d(a) - d(b)).find(reach);
}
