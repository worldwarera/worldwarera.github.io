// 전선: 군단이 상대 나라와 맞닿은 국경에 몇 무리로 늘어서서 막는다. 진격하면 그 나라의 도시를 가까운 곳부터 차례로 함께 공격한다
// c.foe = 맡은 상대 나라, c.push = 진격 중인지, c.st.posts = 무리마다 설 칸, u.post = 그 유닛이 설 칸
import { neighbors, within, distance } from './hex.js';
import { landsOf } from './mapgen.js';
import { UNITS } from './data.js';
import { SEC, atWar, canEnter } from './sim.js';
import { packOf, send, soldier, widen } from './squad.js';
import { clash } from './war.js';
import { joinFight } from './tactics.js';

const GAP = 10; // 사이에 빈 땅이 이만큼까지면 전선으로 본다
export function frontOf(G, p, o) { // 상대 땅을 마주 보는 우리 땅의 맨 앞 칸들. 땅으로 이어지지 않으면 빈 목록
  const { map } = G, fog = G.fog[p], far = new Map(), out = []; let now = []; for (let t = 0; t < G.owner.length; t++) if (G.owner[t] === o && fog[t] && canEnter(G, p, 'warrior', t)) { far.set(t, 0); now.push(t); }
  let low = Infinity; for (let d = 1; now.length && d <= GAP && d <= low + 2; d++) { const next = []; for (const t of now) for (const n of neighbors(map, t)) { if (far.has(n) || !fog[n] || !canEnter(G, p, 'warrior', n)) continue; far.set(n, d); if (G.owner[n] === p) { low = Math.min(low, d); if (!G.cityAt.get(n)) out.push(n); } else next.push(n); } now = next; }
  const forts = G.cities.filter(c => c.owner === o && G.known[p].has(c.id)), calm = out.filter(t => forts.every(c => distance(map, c.tile, t) > 2)); return calm.length ? calm : out; // 적 도시가 쏘는 자리는 피한다
}
export function rowOf(G, p, line) { // 실제로 설 칸들: 국경 칸의 바로 한 칸 뒤. 땅이 얇아 뒤 칸이 없는 곳은 국경 칸에 선다
  const L = new Set(line), ok = t => G.owner[t] === p && canEnter(G, p, 'warrior', t) && !G.cityAt.get(t), row = new Set(); for (const t of line) { const back = neighbors(G.map, t).filter(n => !L.has(n) && ok(n)); if (back.length) back.forEach(n => row.add(n)); else if (!neighbors(G.map, t).some(n => row.has(n))) row.add(t); } return [...row];
}
function spread(G, row, n) { // 국경을 따라 서로 가장 멀리 떨어지게 고른 칸들. 앞에서부터 몇 개를 잘라 써도 고르게 퍼져 있다
  const mid = row.map(t => [row.reduce((a, x) => a + distance(G.map, t, x), 0), t]).sort((a, b) => b[0] - a[0])[0][1], out = [mid], gap = new Map(row.map(t => [t, distance(G.map, t, mid)])); while (out.length < n) { const t = row.reduce((a, b) => gap.get(b) > gap.get(a) ? b : a); if (!gap.get(t)) break; out.push(t); for (const x of row) gap.set(x, Math.min(gap.get(x), distance(G.map, x, t))); } return out;
}
const idle = u => !u.path.length && !u.plan?.length, PAIR = 2;
function groups(l, room) { // 종류마다 몇 무리로 나눌지: 자리가 넉넉하면 두 기씩, 모자라면 한 무리를 키운다 [종류, 무리 수]
  const n = new Map(); for (const u of l) n.set(u.kind, (n.get(u.kind) ?? 0) + 1); for (let size = PAIR; ; size++) { const g = [...n].map(([k, c]) => [k, Math.ceil(c / Math.min(size, packOf(k)))]); let left = room - g.reduce((a, x) => a + x[1], 0); if (left < 0 && size < 10) continue;
    for (; left > 0; left--) { const x = g.reduce((a, b) => n.get(b[0]) / b[1] > n.get(a[0]) / a[1] ? b : a); if (n.get(x[0]) / x[1] <= PAIR) break; x[1]++; } // 남는 자리에는 가장 큰 무리를 더 나눠 세운다
    return g.sort((a, b) => !!UNITS[a[0]].range - !!UNITS[b[0]].range || b[1] - a[1]); }
}
function assign(G, l, posts, plan) { // 자리마다 한 종류씩, 가까이 있는 유닛부터 세운다
  let i = 0; for (const [kind, n] of plan) { const mine = posts.slice(i, i + n), all = l.filter(u => u.kind === kind); i += n; if (!mine.length) { for (const u of all) u.post = posts[u.id % posts.length]; continue; }
    const room = new Map(mine.map((t, j) => [t, Math.floor(all.length / mine.length) + (j < all.length % mine.length ? 1 : 0)])), pairs = all.flatMap(u => mine.map(t => [distance(G.map, u.tile, t) + (u.post === t ? -3 : 0), u, t])).sort((a, b) => a[0] - b[0] || a[1].id - b[1].id), done = new Set(); for (const [, u, t] of pairs) if (!done.has(u) && room.get(t) > 0) { u.post = t; room.set(t, room.get(t) - 1); done.add(u); } }
}
const shoots = u => UNITS[u.kind].range > 1 || UNITS[u.kind].dom === 'air';
function place(G, l, S) { // 앞줄(S.m)과 뒷줄(S.r)에 저마다 자리를 맡긴다
  const front = l.filter(u => !shoots(u)), men = front.length ? front : l, rest = front.length ? l.filter(shoots) : []; assign(G, men, S.m, groups(men, S.m.length)); if (rest.length) { const r = S.r.length ? S.r : S.m; assign(G, rest, r, groups(rest, r.length)); }
}
export function holdLine(G, p, all, c) { // 저마다 맡은 칸에 서 있다가, 전선 가까이나 우리 땅으로 들어온 적을 함께 몰아낸다
  const { map } = G, S = c.st, l = all.filter(u => !u.in && !u.board); if (!l.length) return; widen(G, p, l);
  if (!S.posts || G.tick >= (S.scan ?? 0)) {
    S.scan = G.tick + 6 * SEC; const id = landsOf(G), all = rowOf(G, p, frontOf(G, p, c.foe)), here = all.filter(t => l.some(u => id[u.tile] === id[t])), row = here.length ? here : all; if (!row.length) { S.posts = null; return; }
    const front = l.filter(u => !shoots(u)), men = front.length ? front : l, rest = front.length ? l.filter(shoots) : []; // 근접 유닛이 앞줄, 쏘는 유닛은 바로 뒷줄. 쏘는 유닛뿐이면 앞줄에 선다
    const lay = (list, spots) => { const plan = groups(list, spots.length); return [plan.map(x => x.join()).join('/'), () => spread(G, spots, Math.min(spots.length, plan.reduce((a, x) => a + x[1], 0)))]; }, [key, set] = lay(men, row), kind = rest.map(u => u.kind).sort().filter((k, n, a) => a[n - 1] !== k).join();
    const back = m => { const L = new Set(all), F = new Set(frontOf(G, p, c.foe)), one = m.flatMap(t => neighbors(map, t)).filter((t, n, a) => a.indexOf(t) === n && !F.has(t) && !L.has(t) && G.owner[t] === p && canEnter(G, p, 'warrior', t) && !G.cityAt.get(t)); if (one.length) return one; const free = row.filter(t => !m.includes(t)); return free.length ? free : row; };
    const moved = !S.posts || S.key !== key || S.m.some(t => !row.includes(t)) || S.wide !== row.length && !(G.tick < (S.keep ?? 0)), m = moved ? set() : S.m; let r = S.r ?? []; if (!rest.length) r = []; else { const spots = back(m), [k, pick] = lay(rest, spots); if (moved || S.rkey !== k + kind || !r.length || r.some(t => !spots.includes(t))) { r = pick(); S.rkey = k + kind; S.posts = null; } }
    if (moved || !S.posts || r !== S.r) { if (moved) { S.wide = row.length; S.keep = G.tick + 60 * SEC; } Object.assign(S, { key, m, r, posts: [...new Set([...m, ...r])] }); place(G, l, S); }
  }
  if (l.some(u => !S.posts.includes(u.post))) place(G, l, S);
  const near = t => Math.min(...S.posts.map(x => distance(map, x, t))), foes = []; for (const [t, x] of G.at) if (G.fog[p][t] === 2 && !G.cityAt.get(t) && near(t) <= (G.owner[t] === p ? 6 : 2) && x.some(o => soldier(o) && !UNITS[o.kind].dom && clash(G, p, o.owner))) foes.push(t);
  const busy = foes.length ? joinFight(G, p, l.filter(u => foes.some(t => distance(map, t, u.tile) <= 8)), foes) : new Set();
  for (const t of S.posts) { const go = l.filter(u => { if (u.post !== t || busy.has(u) || !idle(u) || u.tile === t) return false; if (distance(map, u.tile, t) <= 1) { if (G.tick - (u.fit ?? -1e9) < 8 * SEC) return false; u.fit = G.tick; } return true; }); if (go.length) send(G, go, t); }
}
export function nextGoal(G, p, c, l, reach) { // 진격할 다음 도시: 갈 수 있는 곳 가운데 가까운 곳
  const d = x => Math.min(...l.map(u => distance(G.map, u.tile, x.tile))); return G.cities.filter(x => x.owner === c.foe && G.known[p].has(x.id)).sort((a, b) => d(a) - d(b)).find(reach);
}
