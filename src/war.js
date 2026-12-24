// 전쟁의 규칙: 닫힌 국경, 선전 포고 뒤의 준비 시간, 타일 경계에서 벌이는 전투와 물러나기, 전쟁 지지도
import { neighbors, within, distance } from './hex.js';
import { isWater } from './mapgen.js';
import { UNITS, health } from './data.js';
import { SEC, atWar, canEnter, foreignCity, citiesOf, cityStr, defense, indexUnits, remod, say } from './sim.js';
import { soldier, packOf, garrison } from './squad.js';

export const PREP = 60; // 선전 포고 뒤 싸울 수 없는 준비 시간(초)
export const isRebel = (G, p) => G.nations[p]?.rebel !== undefined; // 반란군이면 rebel에 원래 국가의 번호가 있다
export const prepLeft = (G, a, b) => atWar(G, a, b) ? Math.max(0, Math.ceil(((G.S[a].prep[b] ?? 0) - G.tick) / SEC)) : 0;
export const clash = (G, a, b) => atWar(G, a, b) && G.tick >= (G.S[a].prep[b] ?? 0); // 지금 서로 싸울 수 있는지
export const foesOf = (G, p) => [...G.S[p].war].filter(o => !isRebel(G, o)); // 반란군을 뺀 전쟁 상대

// ---------- 닫힌 국경 ----------
// 싸우는 육군과 항공기는 남의 땅에 들어가지 못한다. 동맹, 우리에게 속한 국가, 통행을 허락한 국가, 전투 중인 적의 땅은 지날 수 있다. 속한 국가는 종주국의 땅에 마음대로 들어가지 못한다
export function mayPass(G, p, o) {
  if (o < 0 || o === p || isRebel(G, o) || isRebel(G, p)) return true; const s = G.S[p], t = G.S[o]; if (!t.alive || clash(G, p, o)) return true; if (atWar(G, p, o)) return false;
  return s.ally.has(o) || t.lord === p || t.pass.has(p);
}
export const guarded = kind => UNITS[kind].str > 0 && kind !== 'scout' && UNITS[kind].dom !== 'sea'; // 국경을 넘지 못하는 유닛
export const closed = (G, u, t) => guarded(u.kind) && !mayPass(G, u.owner, G.owner[t]);
export function outside(G, p, kind, from, shut) { // shut의 땅을 벗어나 설 수 있는 가장 가까운 칸
  for (let r = 1; r <= 14; r++) { const l = within(G.map, from, r).filter(t => distance(G.map, t, from) === r && G.owner[t] !== shut && mayPass(G, p, G.owner[t]) && (UNITS[kind].dom === 'air' ? !isWater(G.map, t) : true) && canEnter(G, p, kind, t) && !foreignCity(G, p, t) && (G.at.get(t) ?? []).every(u => u.owner === p && u.kind === kind) && (G.at.get(t)?.length ?? 0) < packOf(kind)); if (l.length) return l.sort((a, b) => (G.owner[b] === p) - (G.owner[a] === p))[0]; }
  return G.cities.filter(c => c.owner === p).map(c => [distance(G.map, c.tile, from), c.tile]).sort((a, b) => a[0] - b[0])[0]?.[1] ?? -1;
}
export function landReach(G, p, foe = -1, via = -1) { // p의 도시에서 걸어서 닿는 칸들. 닫힌 국경은 막힌 것으로, foe와 via의 땅은 열린 것으로 본다
  const open = G.nations.map((_, o) => o === foe || o === via || mayPass(G, p, o) || atWar(G, p, o)), seen = new Set(citiesOf(G, p).map(c => c.tile)), q = [...seen]; for (let i = 0; i < q.length; i++) for (const t of neighbors(G.map, q[i])) if (!seen.has(t) && !isWater(G.map, t) && G.map.relief[t] !== 2 && (G.owner[t] < 0 || open[G.owner[t]])) { seen.add(t); if (!foreignCity(G, p, t)) q.push(t); } return seen;
}
export function expel(G, p, o) { // p의 군대를 o의 땅 밖으로 내보낸다
  indexUnits(G); let n = 0; for (const u of G.units) if (u.owner === p && !u.in && guarded(u.kind) && G.owner[u.tile] === o) { const t = outside(G, p, u.kind, u.tile, o); if (t < 0) continue; const l = G.at.get(u.tile), i = l?.indexOf(u) ?? -1; if (i >= 0) l.splice(i, 1); u.tile = t; G.at.set(t, [...(G.at.get(t) ?? []), u]); Object.assign(u, { path: [], progress: 0, plan: null, g: 0, board: 0 }); n++; }
  if (n) say(G, p, `${G.nations[o].name}의 땅에 있던 우리 유닛 ${n}기가 국경 밖으로 나왔습니다`); return n;
}
export function evict(G) { // 통행 허락이 끝났거나 땅 주인이 바뀌어 닫힌 땅에 남은 유닛을 내보낸다
  const set = new Set(); for (const u of G.units) if (!u.in && closed(G, u, u.tile)) set.add(u.owner + '/' + G.owner[u.tile]); for (const k of set) { const [p, o] = k.split('/').map(Number); expel(G, p, o); }
}

// ---------- 타일 경계의 전투 ----------
// 근접 유닛은 맞닿은 경계에서, 사거리가 있는 유닛은 뒤 칸에서 앞줄 너머로 싸운다. 앞 칸의 체력이 정한 만큼 떨어지면 전멸하기 전에 한 칸 물러난다
export const FALL = 0.3, REST = 12, FLANK = 0.15; // 기본 후퇴 기준, 물러난 뒤 싸우지 못하는 시간(초), 옆에서 돕는 부대 하나마다 오르는 공격
export const openSides = (G, t) => neighbors(G.map, t).filter(n => !isWater(G.map, n) && G.map.relief[n] !== 2).length;
export const narrow = (G, t) => openSides(G, t) <= 3; // 좁은 길목
const line = u => soldier(u) && !UNITS[u.kind].dom && u.hp > 0 && !u.in;
export function flankers(G, p, t) { // t를 함께 치고 있는 p쪽 근접 부대가 선 칸의 수
  let n = 0; for (const x of neighbors(G.map, t)) if (G.at.get(x)?.some(u => line(u) && !UNITS[u.kind].range && !(u.rout > G.tick) && (u.owner === p || atWarWith(G, u.owner, p, t)))) n++; return n;
}
const atWarWith = (G, a, p, t) => (G.S[p].ally.has(a) || G.S[a].lord === p || G.S[p].lord === a) && (G.at.get(t)?.some(u => clash(G, a, u.owner)) || G.cityAt.get(t) && clash(G, a, G.cityAt.get(t).owner));
export const flankBonus = (G, p, t) => narrow(G, t) ? 0 : FLANK * Math.min(2, Math.max(0, flankers(G, p, t) - 1));
export const fallAt = (G, u) => { const c = u.corps && !u.hand && G.S[u.owner].corps.find(c => c.id === u.corps); return c ? c.fall : FALL; };
function backTile(G, p, kind, n, tile, foes) { // 적에게서 멀어지는 옆 칸. 없으면 -1
  const near = t => Math.min(9, ...foes.map(f => distance(G.map, f, t))), home = citiesOf(G, p).map(c => c.tile), far = t => Math.min(60, ...home.map(h => distance(G.map, h, t)));
  return neighbors(G.map, tile).filter(t => { if (!canEnter(G, p, kind, t) || foreignCity(G, p, t) || !mayPass(G, p, G.owner[t]) || near(t) < 2) return false; const l = (G.at.get(t) ?? []).filter(line), c = G.cityAt.get(t); if (l.some(u => u.owner !== p)) return false; return c ? l.length + n <= garrison(G, p) : l.every(u => u.kind === kind) && l.length + n <= packOf(kind); })
    .sort((a, b) => near(b) - near(a) || (G.owner[b] === p) - (G.owner[a] === p) || far(a) - far(b))[0] ?? -1;
}
export function retreats(G) { // 0.25초에 한 번: 싸우는 칸마다 남은 체력을 재고, 기준보다 낮으면 물러난다
  const seen = G.lines ??= new Map(), by = new Map(); for (const u of G.units) if (line(u) && G.tick - u.hit < 3 * SEC && !(u.rout > G.tick && u.path.length)) { const k = u.owner + '/' + u.tile; const l = by.get(k); if (l) l.push(u); else by.set(k, [u]); }
  for (const [k, l] of by) {
    const e = seen.get(k), full = l.reduce((a, u) => a + UNITS[u.kind].hp, 0), now = l.reduce((a, u) => a + u.hp, 0); if (!e || G.tick - e.at > 8 * SEC) { seen.set(k, { base: full, at: G.tick }); if (e || now / full > 0.5) continue; } const x = seen.get(k); x.at = G.tick; x.base = Math.max(x.base, full);
    const u = l[0], p = u.owner; if (now / x.base >= fallAt(G, u) || G.cityAt.get(u.tile)?.owner === p) continue; const foes = []; for (const t of within(G.map, u.tile, 2)) if (G.at.get(t)?.some(o => line(o) && clash(G, p, o.owner) && !(o.rout > G.tick)) || t !== u.tile && G.cityAt.get(t) && clash(G, p, G.cityAt.get(t).owner) && !G.cityAt.get(t).broke) foes.push(t); if (!foes.length) continue;
    const close = foes.filter(t => distance(G.map, t, u.tile) === 1), to = backTile(G, p, u.kind, l.length, u.tile, close.length ? close : foes); if (to < 0) { if (neighbors(G.map, u.tile).some(t => canEnter(G, p, u.kind, t) && mayPass(G, p, G.owner[t]) && !foreignCity(G, p, t) && !(G.at.get(t) ?? []).some(o => clash(G, p, o.owner)) && G.at.get(t)?.length)) continue; for (const o of l) o.corner = G.tick + 3 * SEC; continue; }
    const g = Math.min(...l.map(o => o.id)), first = !(u.rout > G.tick); for (const o of l) Object.assign(o, { path: [to], goal: to, progress: 0, plan: null, g: l.length > 1 ? g : 0, rout: G.tick + REST * SEC, halt: undefined }); seen.set(p + '/' + to, { base: x.base, at: G.tick }); seen.delete(k);
    if (first) { sway(G, p, -0.6); const who = G.at.get(close[0] ?? foes[0])?.find(o => clash(G, p, o.owner))?.owner ?? G.cityAt.get(close[0] ?? foes[0])?.owner; if (who !== undefined) { sway(G, who, 0.6); G.tally && (G.tally.falls = (G.tally.falls ?? 0) + 1); } }
  }
  if (G.tick % (10 * SEC) === 0) for (const [k, e] of seen) if (G.tick - e.at > 10 * SEC) seen.delete(k);
}
// 화면에 보여 줄 전투 목록. 맞닿아 싸우는 두 칸을 묶고, 한 칸은 한 전투의 앞줄에만 선다
// { a, b: 두 앞 칸, p, q: 두 국가, k: p쪽이 우세한 정도(0~1), c: 도시 번호(도시 전투일 때) }
const sum = (G, l, foe) => l.reduce((v, u) => v + defense(G, u) * u.hp / 100 * UNITS[u.kind].hit / UNITS[u.kind].rate, 0) * (1 + flankBonus(G, l[0]?.owner ?? 0, foe));
export const sideOf = (G, p, foe) => { const l = []; for (const t of within(G.map, foe, 3)) for (const u of G.at.get(t) ?? []) if (u.owner === p && line(u) && !(u.rout > G.tick) && distance(G.map, t, foe) <= (UNITS[u.kind].range ?? 1)) l.push(u); return l; };
export function battles(G) {
  const hot = new Map(), out = [], used = new Set(); for (const u of G.units) if (line(u) && G.tick - u.last < 6 * SEC && !(u.rout > G.tick)) hot.set(u.tile, [...(hot.get(u.tile) ?? []), u]); const pairs = [];
  for (const [t, l] of hot) { const p = l[0].owner, reach = Math.max(...l.map(u => UNITS[u.kind].range ?? 1)); for (const x of within(G.map, t, reach)) { if (x === t) continue; const c = G.cityAt.get(x), foe = hot.get(x)?.find(u => clash(G, p, u.owner)), d = distance(G.map, t, x); if (c && clash(G, p, c.owner) && G.tick - c.last < 6 * SEC) pairs.push([d - 0.5, t, x, p, c.owner, c]); else if (foe && t < x) pairs.push([d, t, x, p, foe.owner, null]); } }
  const old = new Set((G.battles ?? []).map(b => b.a + '/' + b.b)); for (const x of pairs) if (old.has(x[1] + '/' + x[2])) x[0] -= 2; // 보이던 전투를 그대로 이어서 보여 준다
  pairs.sort((a, b) => a[0] - b[0] || hot.get(b[1]).length - hot.get(a[1]).length); for (const [, a, b, p, q, c] of pairs) { if (used.has(b) || used.has(a) || out.length > 40) continue; used.add(a); used.add(b); for (const [t, l] of hot) if (l[0].owner === p && distance(G.map, t, b) <= (UNITS[l[0].kind].range ?? 1)) used.add(t); else if (l[0].owner === q && distance(G.map, t, a) <= (UNITS[l[0].kind].range ?? 1)) used.add(t);
    const A = sum(G, sideOf(G, p, b), b), B = sum(G, sideOf(G, q, a), a) + (c && !c.broke ? cityStr(G, c) * 0.02 * c.hp / 100 : 0); out.push({ a, b, p, q, t: [...new Set([...sideOf(G, p, b), ...sideOf(G, q, a)].map(u => u.tile))], k: Math.round(A / (A + B + 0.01) * 100) / 100, ...(c ? { c: c.id } : {}) }); }
  return out;
}
// 전투 막대를 눌렀을 때 보여 줄 까닭
export function whyBattle(G, b) {
  const { map } = G, one = (p, own, foe) => { const l = sideOf(G, p, foe), kinds = {}; for (const u of l) kinds[u.kind] = (kinds[u.kind] ?? 0) + 1; const good = []; if (map.relief[own] === 1) good.push('언덕에서 싸움 +25%'); if (map.feature[own]) good.push('숲에서 싸움 +20%'); const f = flankBonus(G, p, foe), n = flankers(G, p, foe); if (f) good.push(`옆 칸에서 함께 공격 +${Math.round(f * 100)}%`); else if (n > 1 && narrow(G, foe)) good.push('좁은 길목이라 옆에서 돕지 못함'); if (G.S[p].sup < 40) good.push(`낮은 전쟁 지지도 ${G.S[p].sup < 20 ? '-20%' : '-10%'}`); if (l.some(u => u.corner > G.tick)) good.push('물러날 곳이 없어 피해 +50%'); return { p, kinds, hp: l.length ? l.reduce((a, u) => a + health(u), 0) / l.length : 0, good }; };
  return [one(b.p, b.a, b.b), one(b.q, b.b, b.a)];
}

// ---------- 전쟁 지지도 ----------
export const tierOf = v => v < 20 ? 2 : v < 40 ? 1 : 0; // 0 괜찮음, 1 낮음, 2 매우 낮음
export function sway(G, p, v) { const s = G.S[p]; if (!s?.alive || isRebel(G, p)) return; const t = tierOf(s.sup); s.sup = Math.max(0, Math.min(100, s.sup + v)); if (tierOf(s.sup) !== t) { remod(G, p); if (tierOf(s.sup) > t) say(G, p, `전쟁 지지도가 ${tierOf(s.sup) === 2 ? '매우 낮습니다. 공격과 생산이 크게 줄어듭니다' : '낮아졌습니다. 공격과 유닛 생산이 줄어듭니다'}`); } }
export const speechCost = (G, p) => Math.round(Math.max(40 * (1 + G.S[p].era), (G.S[p].inc.gold ?? 0) * 75) / 5) * 5, SPEECH = 15, SPEECH_WAIT = 90;
export function speechProblem(G, p) { const s = G.S[p], left = Math.ceil((s.speechAt - G.tick) / SEC); return s.sup >= 100 ? '지지도가 이미 가득합니다' : left > 0 ? `${left}초 뒤에 다시 연설할 수 있습니다` : s.gold < speechCost(G, p) ? `금 ${speechCost(G, p)}이 필요합니다` : ''; }
export function speech(G, p) { const why = speechProblem(G, p), s = G.S[p]; if (why) return why; s.gold -= speechCost(G, p); s.speechAt = G.tick + SPEECH_WAIT * SEC; sway(G, p, SPEECH); return ''; }
export function supportTick(G) { // 1초에 한 번
  G.S.forEach((s, p) => {
    if (!s.alive || isRebel(G, p)) return; const foes = foesOf(G, p); if (!foes.length) { if (Math.abs(s.sup - 50) > 0.2) sway(G, p, Math.sign(50 - s.sup) / 6); return; }
    const long = Math.max(...foes.map(o => G.tick - (s.since[o] ?? G.tick))) / SEC; let v = 0; if (long > 300) v -= 1 / 15; if (foes.length > 1) v -= Math.min(3, foes.length - 1) / 20; if (v) sway(G, p, v);
  });
}
