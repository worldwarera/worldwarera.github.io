// 방장 → 참가자 상태 전달. 그 국가가 알 수 있는 것만 보낸다.
import { LINES, runs, worksOf, popOf, updateFog, remod, recalc, moveCost, canEnter, score, itemRate, itemCost, SEC } from './sim.js';
import { spareAll, countRes, army } from './diplomacy.js';
import { dress } from './names.js';
import { UNITS, KINDS } from './data.js';
import { rebelSlot } from './home.js';
const r1 = v => Math.round(v * 10) / 10, STATES = ['era', 'gov', 'chaos', 'project', 'research', 'r', 'feast', 'lord', 'tie', 'unrest', 'tax', 'vows', 'revolt', 'quit', 'ban', 'banAt', 'pray', 'move', 'moveAt', 'base', 'creed', 'maj', 'creedAt', 'rise', 'cause', 'imp', 'gpm', 'goal', 'rally', 'act', 'allyEnd', 'sup', 'speechAt', 'prep', 'passEnd', 'corps', 'ev'];

// sent: 이 참가자에게 마지막으로 보낸 것의 기록. full이면 느린 정보(돈, 기술, 외교)까지 담는다
export function snapshotFor(G, p, sent, full = true) {
  const fog = G.fog[p], S = G.S[p], rev = G.knownRev[p] + '/' + G.cityRev, s = { t: 's', k: G.tick };
  s.u = G.units.filter(u => u.owner === p || !u.in && fog[u.tile] === 2).map(u => [u.id, KINDS.indexOf(u.kind), u.owner, u.tile, !u.progress && u.path.length && G.tick - (u.halt ?? -99) < 4 ? -1 : Math.round(u.progress * 1000), u.owner === p ? u.path : u.progress ? u.path.slice(0, 1) : [], Math.ceil(u.hp), ...(u.owner === p && (u.n || u.in || u.corps || u.rout > G.tick) ? [u.n ?? 0, u.r ?? -1, u.in || 0, u.corps || 0, u.hand ? 1 : 0, u.rout > G.tick ? u.rout : 0] : [])]);
  s.b = (G.battles ?? []).filter(b => fog[b.a] === 2 || fog[b.b] === 2); s.z = G.cities.filter(c => (c.broke || c.ring || c.riot) && G.known[p].has(c.id)).map(c => [c.id, (c.broke ? 1 : 0) | (c.ring ? 2 : 0) | (c.riot ? 4 : 0)]); // 무너진 도시, 포위된 도시, 반란이 일어난 도시
  s.h = G.cities.filter(c => G.known[p].has(c.id) && (c.owner === p || fog[c.tile] === 2)).map(c => { const w = c.owner !== p && worksOf(G, c)[0]; return w && !w.wait && fog[w.tile] === 2 ? [c.id, Math.ceil(c.hp), w.id, w.tile, Math.round(w.k * 100)] : [c.id, Math.ceil(c.hp)]; }); // 남의 도시는 짓고 있는 건물 하나만 보인다
  s.f = G.fx.filter(f => f[0] > (sent.fx ?? 0) && (fog[f[1]] === 2 || fog[f[2]] === 2)); sent.fx = G.tick;
  if (sent.rev !== rev) { sent.rev = rev; full = true; s.c = G.cities.filter(c => G.known[p].has(c.id)).map(c => [c.id, c.owner, c.home, c.tile, c.name, +c.capital, c.territory, c.pop, c.b, c.r ?? -1, c.was ?? -1, c.took ?? 0, Object.fromEntries(Object.entries(c.at).filter(([k]) => c.owner === p || c.b.includes(k)))]); }
  if (full) {
    s.q = G.cities.filter(c => runs(G, p, c)).map(c => [c.id, c.queue, r1(c.progress), r1(c.food), c.rally ?? -1, c.at, c.owner === p ? 0 : c.y, c.bq, r1(c.bp), c.owner === p ? [c.role ?? '', c.roleAt, Math.round((c.joy ?? 0) * 100) / 100, r1(c.lift ?? 0), c.anger ?? 0, c.soothed, c.calm, c.boom, c.halt] : 0]);
    s.w = G.nations.filter(n => n.rebel !== undefined).map(n => n.rebel);
    s.m = { gold: r1(S.gold), sci: r1(S.sci), cul: r1(S.cul), faith: r1(S.faith), inc: S.inc, pol: S.pol, techs: [...S.techs], ally: [...S.ally], trade: [...S.trade], since: S.since, pass: [...S.pass] };
    for (const k of STATES) s.m[k] = S[k]; s.m.rel = S.rel.map(Math.round);
    s.n = G.S.map((o, i) => i === p || S.met.has(i) ? [+o.alive, o.era, o.gov, score(G, i), Math.round(o.rel[p] ?? 0), Math.round(o.cul), o.project, [...o.war], o.r, o.lord, o.tie, Math.round(o.unrest), o.tax, [...o.ally], [...o.trade], Math.floor(o.gold), Math.round(army(G, i)), spareAll(G, i), Math.floor(o.sci), Math.floor(o.faith), o.rel.map(Math.round), popOf(G, i), o.vows, o.revolt, o.lord === p ? o.base : null, o.lord === p ? countRes(G, i) : null, +o.ban, +o.pass.has(p), o.passEnd[p] ?? 0] : [+o.alive]);
    s.v = [G.relWin, G.razed ?? 0]; s.d = [G.offers.filter(o => o.from === p || o.to === p || o.need?.includes(p)), G.deals.filter(d => d.a === p || d.b === p), (G.pleas ?? []).filter(x => x.to === p || x.from === p)]; s.g = [G.religions, G.cities.filter(c => c.f.length && G.known[p].has(c.id)).map(c => [c.id, ...c.f.map(Math.round)])]; if (G.over) s.o = G.over;
  }
  return s;
}
export function applySnapshot(G, me, s) {
  G.guest = true; for (const p of s.w ?? []) rebelSlot(G, p); if (s.b) G.battles = s.b; if (s.g) G.religions = s.g[0]; const old = new Map(G.units.map(u => [u.id, u])), S = G.S[me];
  G.units = s.u.map(([id, k, owner, tile, prog, path, hp, n, r, aboard, corps, hand, rout]) => {
    const u = { id, kind: KINDS[k], owner, tile, path, progress: Math.max(0, prog) / 1000, still: prog < 0, hp, n, r, in: aboard || 0, corps: corps || 0, hand: !!hand, rout: rout || 0 }, o = old.get(id);
    if (o && !u.still && path.length && o.tile === tile && o.path[0] === path[0] && Math.abs(o.progress - u.progress) < 0.35) u.progress = o.progress + (u.progress - o.progress) * 0.3; // 부드럽게 맞춘다
    return u;
  });
  G.at = new Map(); for (const u of G.units) if (!u.in) { const l = G.at.get(u.tile); if (l) l.push(u); else G.at.set(u.tile, [u]); }
  if (s.m) { const { techs, ally, trade, pass, ...rest } = s.m; Object.assign(S, rest, { techs: new Set(techs), ally: new Set(ally), trade: new Set(trade), pass: new Set(pass) }); remod(G, me); }
  if (s.n) s.n.forEach((n, i) => { const o = G.S[i]; o.alive = !!n[0]; if (n.length < 2) return; if (i !== me) { S.met.add(i); o.met.add(me); } [, o.era, o.gov, o.score] = n; o.rel[me] = n[4]; o.cul = n[5]; o.project = n[6]; o.war = new Set(n[7]); if (i !== me) { [o.r, o.lord, o.tie, o.unrest, o.tax] = n.slice(8); o.ally = new Set(n[13]); o.trade = new Set(n[14]); [o.gold, o.pow, o.spare, o.sci, o.faith, o.rel, o.popn, o.vows, o.revolt, o.base, o.own, o.ban] = n.slice(15); o.pass = new Set(n[27] ? [me] : []); o.passEnd = n[28] ? { [me]: n[28] } : {}; } });
  if (s.n) dress(G);
  if (s.c) {
    const q = new Map(G.cities.map(c => [c.id, c])); G.cities = s.c.map(([id, owner, home, tile, name, capital, territory, pop, b, r, was, took, at]) => ({ queue: [], progress: 0, bq: [], bp: 0, food: 0, hp: 260, last: 0, f: [], ...q.get(id), id, owner, home, tile, name, capital: !!capital, territory, pop, b, at, r, was: was < 0 ? undefined : was, took }));
    G.owner.fill(-1); for (const c of G.cities) for (const t of c.territory) G.owner[t] = c.owner; G.known[me] = new Set(G.cities.map(c => c.id)); G.cityRev++; G.cityAt = new Map(G.cities.map(c => [c.tile, c]));
  }
  const by = new Map(G.cities.map(c => [c.id, c])); for (const c of G.cities) { c.work = null; c.broke = c.ring = c.riot = false; } for (const [id, f] of s.z ?? []) { const c = by.get(id); if (c) { c.broke = !!(f & 1); c.ring = !!(f & 2); c.riot = !!(f & 4); } } for (const [id, hp, w, tile, k] of s.h) { const c = by.get(id); if (!c) continue; c.hp = hp; if (w) c.work = { id: w, tile, k: k / 100, wait: false }; }
  if (s.q) for (const [id, queue, progress, food, rally, at, y, bq, bp, own] of s.q) { const c = by.get(id); if (c) { Object.assign(c, { queue, progress, food, rally, at, bq, bp }); if (own) [c.role, c.roleAt, c.joy, c.lift, c.anger, c.soothed, c.calm, c.boom, c.halt] = own.map(v => v ?? undefined); if (y) c.y = y; else recalc(G, c); } }
  if (s.d) [G.offers, G.deals, G.pleas] = s.d; if (s.v) [G.relWin, G.razed] = s.v; if (s.g) for (const [id, ...f] of s.g[1]) { const c = by.get(id); if (c) c.f = f; } if (s.o) G.over = s.o;
  G.fx.push(...s.f); G.tick = s.k; while (G.fx.length && G.fx[0][0] < G.tick - 2 * SEC) G.fx.shift(); updateFog(G, me);
}
// 참가자 화면: 다음 상태가 올 때까지 움직임을 이어서 그린다
export function coast(G, me, dt) {
  const foe = t => { const c = G.cityAt?.get(t); return c && c.owner !== me && G.S[me].war.has(c.owner); }; // 적의 도시 앞에서는 멈춰서 싸운다. 방장이 막혔다고 알린 유닛(still)도 앞으로 밀지 않는다
  for (const u of G.units) if (u.path.length && !u.still && !(u.owner === me && UNITS[u.kind].dom !== 'air' && foe(u.path[0])) && canEnter(G, u.owner === me ? me : u.owner, UNITS[u.kind].dom ? u.kind : 'warrior', u.path[0]) | (u.owner !== me)) u.progress = Math.min(0.999, u.progress + dt * UNITS[u.kind].speed * G.speed ** 0.5 * 0.85 / moveCost(G, u.kind, u.tile, u.path[0]));
  for (const c of G.cities) if (c.owner === me && c.y) for (const l of Object.values(LINES)) { const key = c[l.q][0]; if (key) c[l.p] = Math.min(itemCost(G, me, key), c[l.p] + itemRate(G, c, key) * dt); }
}
