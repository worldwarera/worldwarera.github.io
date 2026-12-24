// 부대: 같은 종류의 유닛이 한 칸에 뭉쳐 함께 움직이고 함께 싸운다. 한 칸에는 한 종류만, 크기에 따라 정한 수까지만 선다
// u.g = 같은 부대의 번호, u.plan = 다음에 갈 칸들(모일 곳, 싸울 자리, 노리는 곳), u.halt = 막혀서 멈춰 선 때
import { distance, within } from './hex.js';
import { isWater, landsOf } from './mapgen.js';
import { UNITS } from './data.js';
import { SEC, order, findPath, canEnter, hostileAt, foreignCity, homey, locked } from './sim.js';

export const soldier = u => UNITS[u.kind].str > 0 && u.kind !== 'scout'; // 정찰병, 개척자, 선교사는 어느 칸에나 함께 설 수 있다
export const packOf = kind => UNITS[kind].pack ?? 10;
export function beside(G, p, kind, tile) { // 도시에는 개척자와 정찰병만 머문다. 새 유닛이나 도시에 온 유닛이 설 바깥 칸. 자리가 없으면 도시 칸
  const id = landsOf(G), man = UNITS[kind].str > 0 && kind !== 'scout', l = t => (G.at.get(t) ?? []).filter(soldier); return within(G.map, tile, 3).filter(t => t !== tile && canEnter(G, p, kind, t) && (UNITS[kind].dom || id[t] === id[tile]) && !G.cityAt.get(t) && !hostileAt(G, p, t) && (!man || l(t).every(u => u.owner === p && u.kind === kind) && l(t).length < packOf(kind)))
    .sort((a, b) => distance(G.map, a, tile) - distance(G.map, b, tile) || (man ? l(b).length - l(a).length : 0))[0] ?? tile;
}
// 한 칸에서는 한 종류가 정한 수까지만 싸운다. 지나가거나 밀려서 넘치게 모인 유닛은 자리를 옮길 때까지 공격하지 못한다
export function extra(G, u) {
  if (!soldier(u) || UNITS[u.kind].dom) return false; const l = (G.at.get(u.tile) ?? []).filter(x => x.owner === u.owner && !x.in && x.hp > 0 && soldier(x) && !UNITS[x.kind].dom); if (l.length <= packOf(u.kind) && l.every(x => x.kind === u.kind)) return false;
  const n = new Map(); for (const x of l) n.set(x.kind, (n.get(x.kind) ?? 0) + (x.path.length ? 1 : 100)); const [keep] = [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]; if (u.kind !== keep) return true;
  return l.filter(x => x.kind === keep).sort((a, b) => !!a.path.length - !!b.path.length || a.id - b.id).indexOf(u) >= packOf(keep);
}
const standing = (G, u) => !u.path.length || G.tick - (u.halt ?? -99) < 3;

const WIDE = 6; // 들판에서 스스로 싸우는 부대는 한 종류가 이보다 많을 때만 네다섯씩 나뉘어 여러 칸으로 넓게 싸운다. 적은 수는 흩어지지 않는다
function squads(list, wide = false) { // 이미 뭉쳐 있는 유닛을 먼저 살리고, 가까운 같은 종류로 빈자리를 채운다
  const out = [], kinds = new Map(); for (const u of list) kinds.set(u.kind, [...(kinds.get(u.kind) ?? []), u]);
  return G => { for (const [kind, all] of kinds) {
    const max = wide && !UNITS[kind].dom && all.length > WIDE ? Math.min(packOf(kind), Math.ceil(all.length / Math.ceil(all.length / 5))) : packOf(kind), tiles = new Map(); for (const u of all) tiles.set(u.tile, [...(tiles.get(u.tile) ?? []), u]); const heaps = [...tiles.values()].flatMap(l => { const r = []; for (let i = 0; i < l.length; i += max) r.push(l.slice(i, i + max)); return r; }).sort((a, b) => b.length - a.length || a[0].id - b[0].id);
    while (heaps.length) { const s = heaps.shift(), at = s[0].tile; while (s.length < max) { const near = heaps.filter(h => h.length < max).map(h => [distance(G.map, h[0].tile, at), h]).filter(x => x[0] <= 5).sort((a, b) => a[0] - b[0])[0]?.[1]; if (!near) break; s.push(near.shift()); if (!near.length) heaps.splice(heaps.indexOf(near), 1); } out.push(s); }
  } return out; };
}
export function crowds(G, p, skip = []) { // 칸마다 서 있거나 그리로 가고 있는 우리 부대
  const no = new Set(skip), m = new Map(); for (const u of G.units) if (u.owner === p && !u.in && !u.board && soldier(u) && !no.has(u)) add(m, u.plan?.length ? u.plan.length > 1 ? u.plan.at(-2) : u.goal : u.path.length && !standing(G, u) ? u.goal : u.tile, u.kind, 1); return m;
}
export const add = (m, t, kind, n) => { const o = m.get(t); if (!o) m.set(t, { kind, n }); else if (o.kind === kind) o.n += n; else o.kind = '*'; };
export const fits = (m, t, kind, n) => { const o = m.get(t); return !o || o.kind === kind && o.n + n <= packOf(kind); };
function open(G, p, kind, t, m, n) { const f = G.fog[p][t]; return fits(m, t, kind, n) && (!f || canEnter(G, p, kind, t)) && !foreignCity(G, p, t) && !(f === 2 && hostileAt(G, p, t)) && G.cityAt.get(t)?.owner !== p; }
const spotsNear = (G, p, kind, to, r, m, n) => { const dry = !UNITS[kind].dom && !isWater(G.map, to); return within(G.map, to, r).filter(t => open(G, p, kind, t, m, n) && !(dry && G.fog[p][t] && isWater(G.map, t))); };

function march(G, squad, plan) { // 흩어져 있으면 먼저 한 칸에 모인 뒤 함께 간다
  let ok = 0; const g = Math.min(...squad.map(u => u.id)), seen = new Map();
  for (const u of squad) { let steps = plan.slice(), go = false; const from = u.progress ? -1 : u.tile, twin = seen.get(from); if (twin) { go = true; steps = twin.steps; Object.assign(u, { board: 0, drop: undefined, path: twin.path.slice(), goal: twin.goal }); } else while (steps.length && !(go = order(G, u, steps[0]))) steps.shift(); if (go) { if (from >= 0) seen.set(from, { steps, path: u.path.slice(), goal: u.goal }); ok++; u.g = squad.length > 1 ? g : 0; u.plan = steps.slice(1); u.late = G.tick; } } return ok;
}
export function send(G, list, to) { // 부대로 나눠 저마다 다른 칸으로 보낸다. 적을 노리면 둘레에 자리를 잡고 싸운다
  const p = list[0].owner, { map } = G, foe = (G.fog[p][to] === 2 || G.known[p].has(G.cityAt.get(to)?.id)) && hostileAt(G, p, to), home = G.cityAt.get(to)?.owner === p; let ok = 0;
  const army = list.filter(soldier); for (const u of list) if (!soldier(u) && order(G, u, to)) ok++; if (!army.length) return ok;
  const ways = new Map(), door = (kind, here, r) => { // 걸어가는 길이 싸울 거리에 처음 닿는 칸. 직선으로 가까운 칸을 고르면 산이나 물 때문에 도시를 빙 돌아가게 된다
    if (distance(map, here, to) <= r) return here; const k = here + kind; if (!ways.has(k)) ways.set(k, findPath(G, p, kind, here, to)); return ways.get(k).find(t => distance(map, t, to) <= r) ?? here; };
  const m = crowds(G, p, army), far = s => distance(map, s[0].tile, to), wide = !!foe && !G.cityAt.get(to) && army.every(u => u.corps ? !u.hand : G.bots?.has(p) || G.nations[p].rebel !== undefined), all = squads(army, wide)(G).sort((a, b) => far(a) - far(b));
  for (const s of all) {
    const kind = s[0].kind, d = UNITS[kind], n = s.length, spread = Math.max(...s.map(u => distance(map, u.tile, s[0].tile))); let meet = [];
    if (spread) { const best = s.map(u => u.tile).sort((a, b) => Math.max(...s.map(u => distance(map, u.tile, a))) - Math.max(...s.map(u => distance(map, u.tile, b))) || distance(map, a, to) - distance(map, b, to))[0]; if (distance(map, best, to) > spread) meet = [best]; }
    if (foe) {
      const r = d.range ?? 1, here = s[0].tile, first = door(kind, meet[0] ?? here, r), wet = t => !d.dom && G.fog[p][t] && isWater(map, t) ? 4 : 0, spots = within(map, to, r).filter(t => t !== to && open(G, p, kind, t, m, n)).sort((a, b) => distance(map, a, first) + wet(a) - distance(map, b, first) - wet(b) || distance(map, a, here) - distance(map, b, here) || distance(map, b, to) - distance(map, a, to)); if (wide) spots.sort((a, b) => m.has(a) - m.has(b)); // 빈 칸부터 채워 앞줄을 넓힌다
      let sent = 0; for (const t of spots.slice(0, 8)) if ((sent = march(G, s, [...meet, t, ...(d.range || d.dom ? [] : [to])])) && s.some(u => (u.plan?.at(d.range || d.dom ? -1 : -2) ?? u.goal) === t || u.tile === t)) { add(m, t, kind, n); break; } else sent = 0;
      if (!sent && !d.dom) for (const t of spotsNear(G, p, kind, to, 4, m, n).sort((a, b) => distance(map, a, first) - distance(map, b, first)).slice(0, 6)) if (t === here || (sent = march(G, s, [...meet, t]))) { add(m, t, kind, n); sent ||= 1; break; } // 둘레가 꽉 찼으면 뒤 칸에서 차례를 기다린다
      if (!sent && d.dom !== 'sea') sent = march(G, s, [...meet, to]); ok += sent; continue;
    }
    let sent = 0; for (const t of (d.dom === 'sea' && G.fog[p][to] && !isWater(map, to) && !home ? [] : spotsNear(G, p, kind, to, 4, m, s.length)).slice(0, 10)) if ((sent = march(G, s, [...meet, t]))) { add(m, t, kind, s.length); break; } ok += sent;
  }
  return ok;
}
// 뭉친 부대에서 고른 유닛(반)을 옆 칸으로 떼어 낸다. halves는 화면과 규칙이 함께 쓰는 반 고르기: 칸과 종류마다 절반(홀수면 적은 쪽)
export function halves(list) { const by = new Map(); for (const u of list) if (soldier(u) && !u.in) { const k = u.tile + u.kind; by.set(k, [...(by.get(k) ?? []), u]); } return [...by.values()].flatMap(l => l.slice(Math.ceil(l.length / 2))); }
export function split(G, list) {
  const by = new Map(); let ok = 0; for (const u of list) if (soldier(u) && !u.in) { const k = u.tile + u.kind; by.set(k, [...(by.get(k) ?? []), u]); }
  for (const s of by.values()) { const { kind, tile, owner: p } = s[0], m = crowds(G, p, s), near = spotsNear(G, p, kind, tile, 3, m, s.length).filter(t => t !== tile).sort((a, b) => distance(G.map, a, tile) - distance(G.map, b, tile) || !!m.get(a) - !!m.get(b)); for (const u of s) { u.mission = 0; u.hunt = 0; } for (const t of near.slice(0, 12)) { const n = march(G, s, [t]); if (n) { ok += n; break; } } }
  return ok ? '' : '옆에 나눠 설 빈 칸이 없습니다';
}
export function widen(G, p, list) { // 한 칸에 뭉쳐 싸우는 부대에서 뒤에 있는 유닛을 옆의 빈 칸으로 보내 앞줄을 넓힌다
  const by = new Map(); for (const u of list) if (soldier(u) && !u.in && !UNITS[u.kind].dom && !u.path.length) { const k = u.tile + u.kind; by.set(k, [...(by.get(k) ?? []), u]); }
  for (const s of by.values()) { if (s.length <= WIDE || G.cityAt.get(s[0].tile)?.owner === p) continue; const { kind, tile } = s[0], r = UNITS[kind].range ?? 1, foes = within(G.map, tile, r).filter(t => t !== tile && !G.cityAt.get(t) && G.fog[p][t] === 2 && hostileAt(G, p, t)); if (!foes.length) continue;
    const go = s.sort((a, b) => a.id - b.id).slice(Math.ceil(s.length / 2)), m = crowds(G, p, go), t = within(G.map, tile, 2).filter(t => !m.has(t) && open(G, p, kind, t, m, go.length) && !isWater(G.map, t) && foes.some(f => distance(G.map, f, t) <= r)).sort((a, b) => distance(G.map, a, tile) - distance(G.map, b, tile))[0]; if (t !== undefined && march(G, go, [t])) for (const u of go) u.wide = G.tick; }
}
const mates = (G, u) => u.g ? G.units.filter(x => x.g === u.g && x.tile === u.tile && !x.in && x.goal === u.goal) : [u];
function jam(G, u, next) { // 앞 부대가 아직 비켜 주지 않은 칸에는 들어가지 않고 한 줄로 기다린다. 같은 종류가 줄지어 갈 때만 그렇고, 서 있는 부대나 다른 종류는 그냥 지나간다
  if (G.cityAt.get(next)?.owner === u.owner) return false; const all = new Set([...(G.at.get(next) ?? []), ...(G.into.get(next) ?? [])]); if (!all.size) return false; let n = 0;
  for (const x of all) if (x.owner === u.owner && x !== u && x.kind === u.kind && !x.in && x.path.length && soldier(x) && !(u.g && x.g === u.g) && (x.tile === next ? x.progress < 0.3 && x.path[0] !== u.tile : x.progress > 0 && x.path[0] === next)) n++;
  if (!n || n + mates(G, u).length <= packOf(u.kind)) return false; if (G.tick - (u.seen ?? -99) > 5) u.stuck = G.tick; u.seen = G.tick; return G.tick - u.stuck < 15 * SEC;
}
export const gate = (G, u, next) => soldier(u) && !u.board && u.drop === undefined && (berth(G, u, next) || pinch(G, u, next) || jam(G, u, next));
function pinch(G, u, next) { // 적과 맞닿아 멈추게 될 칸에 다른 부대가 있으면 그 위로 지나가지 않는다. 지나가다 붙잡혀 한 칸에 겹겹이 쌓이기 때문이다
  if (u.path.length === 1 || G.cityAt.get(next)) return false; const all = [...(G.at.get(next) ?? []), ...(G.into.get(next) ?? [])].filter(x => x.owner === u.owner && soldier(x) && !(u.g && x.g === u.g) && !(x.tile === next && x.progress > 0)); if (!all.length || all.every(x => x.kind === u.kind) && new Set(all).size + mates(G, u).length <= packOf(u.kind) || !locked(G, u, next)) return false;
  if (G.tick - (u.seen ?? -99) > 5) u.stuck = G.tick; u.seen = u.halt = G.tick; if (G.tick - u.stuck > 3 * SEC) for (const x of mates(G, u)) { x.path = []; x.plan = null; x.seen = -99; } return true; // 3초 기다려도 막혀 있으면 멈추고 다른 자리를 찾는다
}
function berth(G, u, next) { // 다른 부대가 서 있는 칸에는 멈춰 서지 않는다. true면 이번에는 들어가지 않는다
  const last = u.path.length === 1, foe = !last && hostileAt(G, u.owner, u.path[1]); if (!last && !foe) return false;
  const there = (G.at.get(next) ?? []).filter(x => x.owner === u.owner && soldier(x) && (!u.g || x.g !== u.g) && standing(G, x)), team = mates(G, u);
  if (G.cityAt.get(next)?.owner !== u.owner && (!there.length || there.every(x => x.kind === u.kind) && there.length + team.length <= packOf(u.kind))) return false; // 우리 도시는 지나가기만 하고 멈추지 않는다
  u.halt = G.tick; if ((G.tick + u.id) % 10) return true; // 가끔 다른 자리를 찾아본다
  const m = crowds(G, u.owner, team), aim = foe ? u.path[1] : next, spot = (foe ? within(G.map, aim, 1).filter(t => open(G, u.owner, u.kind, t, m, team.length) && !(isWater(G.map, t) && !UNITS[u.kind].dom)) : spotsNear(G, u.owner, u.kind, aim, 4, m, team.length)).sort((a, b) => distance(G.map, a, aim) - distance(G.map, b, aim) || distance(G.map, a, u.tile) - distance(G.map, b, u.tile))[0];
  if (spot === undefined) { if (!foe) for (const x of team) { x.path = []; x.plan = null; } return true; }
  if (spot === u.tile && !foe) { for (const x of team) { x.path = []; x.plan = null; } return true; } const rest = foe ? [aim] : u.plan ?? []; march(G, team, [spot, ...rest]); return true;
}
export function squadTick(G) { // 부대가 다 모이면 다음 칸으로 함께 떠난다
  const by = new Map(); for (const u of G.units) if (u.plan?.length && !u.in) { const k = (u.g || 'u' + u.id) + '/' + u.plan.length; by.set(k, [...(by.get(k) ?? []), u]); }
  for (const l of by.values()) { const here = l.filter(u => !u.path.length); if (!here.length || here.length < l.length && G.tick - Math.max(...l.map(u => u.late ?? 0)) < 25 * SEC) continue; const { g } = here[0]; for (const u of here) { const [to, ...rest] = u.plan; if (order(G, u, to)) { u.g = g; u.plan = rest; u.late = G.tick; } } }
}
export function settle(G) { // 1초에 한 번: 한 칸에 너무 많거나 종류가 섞여 서 있으면 옆 칸으로 나눠 선다
  for (const [t, l] of [...G.at]) {
    const c = G.cityAt.get(t); if (l.length < 2 && !c) continue; if (c) for (const u of l) if (!soldier(u) && !homey(u.kind) && u.owner === c.owner && !u.path.length && !u.board) { const x = beside(G, u.owner, u.kind, t); if (x !== t) order(G, u, x); } for (const p of new Set(l.map(u => u.owner))) {
      const idle = l.filter(u => u.owner === p && u.hp > 0 && soldier(u) && !u.board && (!u.path.length && (!u.plan?.length || G.tick - (u.late ?? 0) > 3 * SEC) || u.path.length && !u.progress && hostileAt(G, p, u.path[0]))); if (idle.length < 2 && c?.owner !== p) continue; const kinds = new Map(); for (const u of idle) kinds.set(u.kind, [...(kinds.get(u.kind) ?? []), u]); let out = [];
      if (c?.owner === p) out = idle;
      else { const [keep, ...rest] = [...kinds.values()].map(l => l.sort((a, b) => !!a.path.length - !!b.path.length || (a.g || a.id) - (b.g || b.id) || a.id - b.id)).sort((a, b) => b.length - a.length || a[0].id - b[0].id); out = [...keep.slice(packOf(keep[0].kind)), ...rest.flat()]; }
      if (!out.length) continue; const m = crowds(G, p, out); for (const s of squads(out)(G)) for (const x of [...spotsNear(G, p, s[0].kind, t, 4, m, s.length), ...spotsNear(G, p, s[0].kind, t, 7, m, s.length)].slice(0, 12)) if (x !== t && march(G, s, [x])) { for (const u of s) u.free = Math.max(u.free ?? 0, G.tick + 5 * SEC); add(m, x, s[0].kind, s.length); break; } // 싸우는 중이라도 붙잡히지 않고 자리를 비운다
    }
  }
}
