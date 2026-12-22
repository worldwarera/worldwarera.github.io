// 방장 → 참가자 상태 전달. 그 국가가 알 수 있는 것만 보낸다.
import { updateFog, remod, recalc, moveCost, canEnter, score, itemRate, itemCost, SEC } from './sim.js';
import { UNITS, KINDS } from './data.js';
const r1 = v => Math.round(v * 10) / 10, STATES = ['era', 'gov', 'chaos', 'project', 'research', 'vote'];

// sent: 이 참가자에게 마지막으로 보낸 것의 기록. full이면 느린 정보(돈, 기술, 외교)까지 담는다
export function snapshotFor(G, p, sent, full = true) {
  const fog = G.fog[p], S = G.S[p], rev = G.knownRev[p] + '/' + G.cityRev, s = { t: 's', k: G.tick };
  s.u = G.units.filter(u => u.owner === p || fog[u.tile] === 2).map(u => [u.id, KINDS.indexOf(u.kind), u.owner, u.tile, Math.round(u.progress * 1000), u.owner === p ? u.path : u.progress ? u.path.slice(0, 1) : [], Math.ceil(u.hp)]);
  s.h = G.cities.filter(c => G.known[p].has(c.id) && (c.owner === p || fog[c.tile] === 2)).map(c => [c.id, Math.ceil(c.hp)]);
  s.f = G.fx.filter(f => f[0] > (sent.fx ?? 0) && (fog[f[1]] === 2 || fog[f[2]] === 2)); sent.fx = G.tick;
  if (sent.rev !== rev) { sent.rev = rev; full = true; s.c = G.cities.filter(c => G.known[p].has(c.id)).map(c => [c.id, c.owner, c.home, c.tile, c.name, +c.capital, c.territory, c.pop, c.owner === p ? c.b : c.b.filter(b => b === 'walls' || b === 'bunker')]); }
  if (full) {
    s.q = G.cities.filter(c => c.owner === p).map(c => [c.id, c.queue, r1(c.progress), r1(c.food)]);
    s.m = { gold: r1(S.gold), sci: r1(S.sci), cul: r1(S.cul), inc: S.inc, pol: S.pol, techs: [...S.techs], offers: [...S.offers], tradeOffers: [...S.tradeOffers], trade: [...S.trade], since: S.since };
    for (const k of STATES) s.m[k] = S[k];
    s.n = G.S.map((o, i) => i === p || S.met.has(i) ? [+o.alive, o.era, o.gov, score(G, i), Math.round(o.rel[p] ?? 0), Math.round(o.cul), o.project, [...o.war], G.S[i].tradeOffers.has(p) ? 1 : 0, o.offers.has(p) ? 1 : 0] : [+o.alive]);
    s.v = [G.vote, G.nextVote, G.leader ?? null]; if (G.over) s.o = G.over;
  }
  return s;
}
export function applySnapshot(G, me, s) {
  G.guest = true; const old = new Map(G.units.map(u => [u.id, u])), S = G.S[me];
  G.units = s.u.map(([id, k, owner, tile, prog, path, hp]) => {
    const u = { id, kind: KINDS[k], owner, tile, path, progress: prog / 1000, hp }, o = old.get(id);
    if (o && path.length && o.tile === tile && o.path[0] === path[0] && Math.abs(o.progress - u.progress) < 0.35) u.progress = o.progress + (u.progress - o.progress) * 0.3; // 부드럽게 맞춘다
    return u;
  });
  if (s.m) { const { techs, offers, tradeOffers, trade, ...rest } = s.m; Object.assign(S, rest, { techs: new Set(techs), offers: new Set(offers), tradeOffers: new Set(tradeOffers), trade: new Set(trade) }); remod(G, me); }
  if (s.n) s.n.forEach((n, i) => { const o = G.S[i]; o.alive = !!n[0]; if (n.length < 2) return; if (i !== me) { S.met.add(i); o.met.add(me); } [, o.era, o.gov, o.score] = n; o.rel[me] = n[4]; o.cul = n[5]; o.project = n[6]; o.war = new Set(n[7]); if (i !== me) { n[8] ? o.tradeOffers.add(me) : o.tradeOffers.delete(me); n[9] ? o.offers.add(me) : o.offers.delete(me); } });
  if (s.c) {
    const q = new Map(G.cities.map(c => [c.id, c])); G.cities = s.c.map(([id, owner, home, tile, name, capital, territory, pop, b]) => ({ queue: [], progress: 0, food: 0, hp: 260, last: 0, ...q.get(id), id, owner, home, tile, name, capital: !!capital, territory, pop, b }));
    G.owner.fill(-1); for (const c of G.cities) for (const t of c.territory) G.owner[t] = c.owner; G.known[me] = new Set(G.cities.map(c => c.id)); G.cityRev++; G.cityAt = new Map(G.cities.map(c => [c.tile, c]));
  }
  const by = new Map(G.cities.map(c => [c.id, c])); for (const [id, hp] of s.h) { const c = by.get(id); if (c) c.hp = hp; }
  if (s.q) for (const [id, queue, progress, food] of s.q) { const c = by.get(id); if (c) { Object.assign(c, { queue, progress, food }); recalc(G, c); } }
  if (s.v) [G.vote, G.nextVote, G.leader] = s.v; if (s.o) G.over = s.o;
  G.fx.push(...s.f); G.tick = s.k; while (G.fx.length && G.fx[0][0] < G.tick - 2 * SEC) G.fx.shift(); updateFog(G, me);
}
// 참가자 화면: 다음 상태가 올 때까지 움직임을 이어서 그린다
export function coast(G, me, dt) {
  for (const u of G.units) if (u.path.length && canEnter(G, u.owner === me ? me : u.owner, UNITS[u.kind].dom ? u.kind : 'warrior', u.path[0]) | (u.owner !== me)) u.progress = Math.min(0.999, u.progress + dt * UNITS[u.kind].speed * G.speed ** 0.5 * 0.85 / moveCost(G, u.kind, u.tile, u.path[0]));
  for (const c of G.cities) if (c.owner === me && c.queue.length && c.y) c.progress = Math.min(itemCost(G, me, c.queue[0]), c.progress + itemRate(G, c, c.queue[0]) * dt);
}
