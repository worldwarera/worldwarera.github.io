// 군단: 구성을 정해 두면 도시들이 모자란 유닛을 채우고, 공격·지키기·후퇴 명령만으로 함께 움직인다. 손으로 움직인 유닛은 다시 넣을 때까지 건드리지 않는다
// c = { id, n: 번호, want: { 종류: 수 }, order: 'hold'|'attack'|'back', target, keep: 도시 번호, fall: 후퇴 기준, siege: 포위, fill: 자동 보충, st: 움직임의 단계, ask }
import { neighbors, within, distance } from './hex.js';
import { isWater } from './mapgen.js';
import { UNITS, health } from './data.js';
import { SEC, LINES, atWar, broke, buildProblem, canEnter, citiesOf, fighter, findPath, has, hasResource, held, say } from './sim.js';
import { send, soldier } from './squad.js';
import { clash, isRebel, prepLeft, FALL } from './war.js';

export const corpsMax = era => 1 + Math.floor(era / 2), CORPS_SIZE = 40, FALLS = [0, 0.2, 0.3, 0.5];
export const newer = (G, p, kind) => { let k = kind; for (let up = UNITS[k].up; up && has(G, p, UNITS[up].tech) && hasResource(G, p, UNITS[up].res); up = UNITS[k].up) k = up; return k; };
export const isA = (kind, want) => { for (let k = kind; k; k = UNITS[k].up) if (k === want) return true; for (let k = want; k; k = UNITS[k].up) if (k === kind) return true; return false; }; // 개량하면 이어지는 유닛은 같은 자리로 센다
export const troops = (G, p, id) => G.units.filter(u => u.owner === p && u.corps === id && u.hp > 0);
export const missing = (G, p, c) => { const l = troops(G, p, c.id).slice(), out = {}; for (const k in c.want) { let n = c.want[k]; for (let i = l.length - 1; i >= 0 && n > 0; i--) if (l[i].kind === k) { l.splice(i, 1); n--; } for (let i = l.length - 1; i >= 0 && n > 0; i--) if (isA(l[i].kind, k)) { l.splice(i, 1); n--; } if (n > 0) out[k] = n; } return out; };
export const recruits = (G, p) => Object.keys(UNITS).filter(k => fighter(k) && has(G, p, UNITS[k].tech)); // 군단에 넣을 수 있는 유닛
const make = (G, s) => ({ id: G.nextId++, n: [1, 2, 3, 4].find(n => !s.corps.some(c => c.n === n)) ?? 1, want: {}, order: 'hold', target: -1, keep: -1, fall: FALL, siege: false, fill: true, st: {}, ask: '', no: {} });

function enlist(G, p, c, all = false) { const m = missing(G, p, c); for (const k in m) for (const u of G.units) { if (m[k] <= 0) break; if (u.owner === p && !u.corps && (all || !u.hand) && isA(u.kind, k)) { u.corps = c.id; u.hand = false; m[k]--; } } return m; } // 어느 군단에도 없는 유닛으로 빈자리를 채우고, 그래도 모자란 수를 돌려준다. all이면 따로 움직이던 유닛도 넣는다
export function corpsCommand(G, p, cmd) {
  const s = G.S[p], c = s.corps.find(c => c.id === cmd.id), mine = Array.isArray(cmd.units) ? cmd.units.slice(0, 200).map(id => G.units.find(u => u.id === id && u.owner === p)).filter(u => u && fighter(u.kind)) : [];
  if (cmd.do === 'new') { if (s.corps.length >= corpsMax(s.era)) return s.corps.length >= 4 ? '군단은 넷까지 둘 수 있습니다' : '시대가 더 올라야 군단을 또 만들 수 있습니다'; s.corps.push(make(G, s)); return ''; }
  if (cmd.do === 'leave') { for (const u of mine) { u.corps = 0; u.hand = true; } return mine.length ? '' : '군단에서 뺄 유닛이 없습니다'; }
  if (!c) return '없는 군단입니다';
  switch (cmd.do) {
    case 'drop': s.corps = s.corps.filter(x => x !== c); for (const u of troops(G, p, c.id)) u.corps = 0; return '';
    case 'want': { if (!Object.hasOwn(UNITS, cmd.kind) || !fighter(cmd.kind)) return '군단에 넣을 수 없는 유닛입니다'; const n = Math.max(0, Math.min(30, cmd.n | 0)), rest = Object.entries(c.want).reduce((a, [k, v]) => a + (k === cmd.kind ? 0 : v), 0); if (n && !has(G, p, UNITS[cmd.kind].tech)) return '아직 만들 수 없는 유닛입니다'; if (n + rest > CORPS_SIZE) return `한 군단은 ${CORPS_SIZE}기까지입니다`; if (n) c.want[cmd.kind] = n; else delete c.want[cmd.kind]; enlist(G, p, c, true); return ''; }
    case 'fall': if (!FALLS.includes(cmd.v)) return '잘못된 명령입니다'; c.fall = cmd.v; return '';
    case 'siege': c.siege = cmd.on === true; return '';
    case 'fill': c.fill = cmd.on === true; return '';
    case 'join': { if (!mine.length) return '군단에 넣을 유닛이 없습니다'; const free = CORPS_SIZE - troops(G, p, c.id).length; let n = 0; for (const u of mine) { if (u.corps !== c.id && n >= free) break; if (u.corps !== c.id) n++; u.corps = c.id; u.hand = false; } return ''; }
    case 'order': {
      if (cmd.order === 'attack') { const t = G.cities.find(x => x.id === cmd.target && G.known[p].has(x.id)); if (!t || t.owner === p) return '공격할 도시를 고르세요'; if (!atWar(G, p, t.owner) && !isRebel(G, t.owner)) return '먼저 전쟁을 선포해야 합니다'; if (!troops(G, p, c.id).length) return '군단에 유닛이 없습니다'; if (!walkable(G, p, c, t)) return '걸어서 갈 수 없는 도시입니다. 배로 직접 옮긴 뒤 군단으로 되돌리세요'; if (isRebel(G, t.owner)) engage(G, p, t.owner); Object.assign(c, { order: 'attack', target: t.id, st: { at: G.tick }, ask: '' }); return ''; }
      if (cmd.order === 'hold') { const k = cmd.target === undefined || cmd.target === -1 ? -1 : G.cities.find(x => x.id === cmd.target && x.owner === p)?.id; if (k === undefined) return '우리 도시만 지킬 수 있습니다'; Object.assign(c, { order: 'hold', keep: k, target: -1, st: { at: G.tick }, ask: '' }); return ''; }
      if (cmd.order === 'back') { Object.assign(c, { order: 'back', target: -1, st: { at: G.tick }, ask: '' }); return ''; } return '잘못된 명령입니다';
    }
    case 'renew': { if (cmd.yes) for (const [a, b] of upgrades(G, p, c)) { c.want[b] = Math.min(30, (c.want[b] ?? 0) + c.want[a]); delete c.want[a]; } else for (const [a, b] of upgrades(G, p, c)) (c.no ??= {})[a + b] = 1; c.ask = c.ask === 'new' ? '' : c.ask; return ''; }
    case 'skip': c.ask = ''; return '';
  }
  return '잘못된 명령입니다';
}
export function engage(G, a, b) { for (const [x, y] of [[a, b], [b, a]]) if (!G.S[x].war.has(y)) { G.S[x].war.add(y); G.S[x].since[y] = G.tick; delete G.S[x].prep[y]; } } // 반란군과는 선포 없이 바로 싸운다
export const upgrades = (G, p, c) => Object.keys(c.want).map(k => [k, newer(G, p, k)]).filter(([a, b]) => a !== b && !c.no?.[a + b]); // 더 좋은 유닛으로 바꿀 수 있는 자리
function walkable(G, p, c, t) { const u = troops(G, p, c.id).find(u => !u.in && !u.hand) ?? troops(G, p, c.id)[0]; return !!u && (distance(G.map, u.tile, t.tile) <= 1 || reach(G, p, u.tile, t.tile)); }
const reach = (G, p, a, b) => { // 땅으로 이어져 있는지. 아직 모르는 땅은 이어졌다고 본다
  const seen = new Set([a]), q = [a]; for (let i = 0; i < q.length; i++) { if (q[i] === b) return true; for (const t of neighbors(G.map, q[i])) if (!seen.has(t) && (!G.fog[p][t] || !isWater(G.map, t) && G.map.relief[t] !== 2)) { seen.add(t); q.push(t); } } return false; };

// ---------- 함께 움직이기: 모이기 → 도시 앞까지 가기 → 공격. AI 국가와 반란군도 같은 길을 쓴다 ----------
const idle = u => !u.path.length && !u.plan?.length, able = (G, u) => !u.in && !u.board && !(u.rout > G.tick);
const fresh = u => { if (u.mend) { if (health(u) > 0.85) u.mend = false; } else if (health(u) < 0.45) u.mend = true; return !u.mend; };
const touching = (G, p, u) => neighbors(G.map, u.tile).some(t => { const c = G.cityAt.get(t); return c && clash(G, p, c.owner) || G.at.get(t)?.some(o => clash(G, p, o.owner) && UNITS[o.kind].str); });
export const nearCity = (G, p, tile) => citiesOf(G, p).map(c => [distance(G.map, c.tile, tile), c]).sort((a, b) => a[0] - b[0])[0]?.[1];
function heal(G, p, list) { // 다친 유닛은 가까운 우리 도시로 물러나 쉰다
  const by = new Map(); for (const u of list) if (idle(u) && G.owner[u.tile] !== p) { const c = nearCity(G, p, u.tile); if (c && distance(G.map, u.tile, c.tile) > 2) by.set(c.tile, [...(by.get(c.tile) ?? []), u]); } for (const [t, l] of by) send(G, l, t);
}
export function drive(G, p, all, job, st) {
  const { map } = G, list = all.filter(u => able(G, u)); if (!list.length) return; const ok = list.filter(u => fresh(u) || job.rough), hurt = list.filter(u => !ok.includes(u) && !touching(G, p, u)); if (!job.rough) heal(G, p, hurt); if (!ok.length) return;
  const foes = []; for (const [t, l] of G.at) if (G.fog[p][t] === 2) { const o = l.find(o => soldier(o) && !UNITS[o.kind].dom && clash(G, p, o.owner) && !(o.rout > G.tick)); if (o && !G.cityAt.get(t)) foes.push(t); }
  const near = (u, r) => foes.filter(t => distance(map, t, u.tile) <= r).sort((a, b) => distance(map, a, u.tile) - distance(map, b, u.tile))[0], chase = (l, r) => { const by = new Map(), rest = []; for (const u of l) { const t = near(u, r); if (t === undefined || UNITS[u.kind].siege && !UNITS[u.kind].range) rest.push(u); else if (distance(map, t, u.tile) > (UNITS[u.kind].range ?? 1) && (u.aim2 !== t || idle(u))) { by.set(t, [...(by.get(t) ?? []), u]); u.aim2 = t; } } for (const [t, x] of by) send(G, x, t); return rest; };
  if (job.order !== 'attack') { // 지키기: 우리 땅에 들어온 적을 쫓아내고, 없으면 맡은 도시 둘레에 선다
    const base = job.keep ?? nearCity(G, p, ok[0].tile); if (!base) return; let rest = ok;
    if (job.order === 'hold') { const inside = foes.filter(t => citiesOf(G, p).some(c => distance(map, c.tile, t) <= 3) && distance(map, t, base.tile) <= 12).sort((a, b) => distance(map, a, base.tile) - distance(map, b, base.tile))[0]; if (inside !== undefined) { const go = ok.filter(u => distance(map, u.tile, inside) > (UNITS[u.kind].range ?? 1) && (u.aim2 !== inside || idle(u))); for (const u of go) u.aim2 = inside; if (go.length) send(G, go, inside); return; } }
    rest = rest.filter(u => idle(u) && distance(map, u.tile, base.tile) > 3); if (rest.length) send(G, rest, base.tile); return;
  }
  const T = job.target, d = u => distance(map, u.tile, T.tile), wait = prepLeft(G, p, T.owner), home = job.rally ?? nearCity(G, p, T.tile)?.tile ?? ok[0].tile; st.at ??= G.tick; st.phase ??= 'gather'; const to = ph => { st.phase = ph; st.at = G.tick; };
  const part = (t, r) => ok.filter(u => distance(map, u.tile, t) <= r).length / ok.length, late = (G.tick - st.at) / SEC;
  if (st.phase === 'gather') {
    if (!wait && (ok.filter(u => d(u) <= 5).length / ok.length >= 0.7 || part(home, 4) >= 0.8 || late > 25 && part(home, 5) >= 0.4 || late > 60)) { const path = d({ tile: home }) > 7 ? findPath(G, p, 'warrior', home, T.tile) : []; st.stage = path.length > 7 ? path[path.length - 5] : -1; to(st.stage >= 0 && part(T.tile, 6) < 0.6 ? 'march' : 'storm'); }
    else { const l = ok.filter(u => idle(u) && distance(map, u.tile, home) > 4 && d(u) > 3); if (l.length) send(G, l, home); chase(ok, 2); return; }
  }
  if (st.phase === 'march') { if (part(st.stage, 3) >= 0.75 || late > 70) to('storm'); else { const rest = chase(ok, 2), l = rest.filter(u => idle(u) && distance(map, u.tile, st.stage) > 3 && d(u) > 4); if (l.length) send(G, l, st.stage); return; } }
  if (wait) { to('gather'); return; }
  const field = chase(ok, 2), far = field.filter(u => d(u) > 9 && distance(map, u.tile, home) <= 5), hold = far.length && far.length < Math.min(4, ok.length) && late < 400 ? new Set(far) : new Set(); // 뒤늦게 온 유닛은 몇 기 모여서 간다
  const l = field.filter(u => !hold.has(u) && d(u) > (UNITS[u.kind].range ?? 1) && idle(u)); if (l.length) send(G, l, T.tile);
  if (job.siege && G.tick % (4 * SEC) < SEC) { const ring = neighbors(map, T.tile).filter(t => canEnter(G, p, 'warrior', t)), empty = ring.find(t => !G.at.get(t)?.length); if (empty !== undefined) { const big = ring.map(t => (G.at.get(t) ?? []).filter(u => ok.includes(u) && idle(u) && !UNITS[u.kind].range)).sort((a, b) => b.length - a.length)[0]; if (big?.length > 1) send(G, big.slice(Math.ceil(big.length / 2)), empty); } }
}
export function corpsTick(G) { // 1초에 한 번
  G.S.forEach((s, p) => {
    if (!s.alive || !s.corps.length) return; const cities = citiesOf(G, p); if (!cities.length) return; const short = {};
    for (const c of s.corps) { const m = enlist(G, p, c); if (c.fill) for (const k in m) short[k] = (short[k] ?? 0) + m[k]; }
    for (const k in short) for (const c of cities) short[k] -= c.queue.filter(q => q === 'u:' + k).length;
    if (!broke(G, p)) for (const c of cities.filter(c => !c.queue.length && !c.ring && !held(G, c)).sort((a, b) => (b.role === 'army') - (a.role === 'army') || b.y.prod - a.y.prod)) { const k = Object.keys(short).filter(k => short[k] > 0 && !buildProblem(G, c, 'u:' + k)).sort((a, b) => short[b] - short[a])[0]; if (!k) continue; c.queue.push('u:' + k); short[k]--; }
    for (const c of s.corps) {
      if (!c.ask && upgrades(G, p, c).length) { c.ask = 'new'; say(G, p, `${c.n}군단: 새 유닛으로 구성을 바꿀 수 있습니다`); } else if (c.ask === 'new' && !upgrades(G, p, c).length) c.ask = '';
      const l = troops(G, p, c.id).filter(u => !u.hand); let T = c.order === 'attack' ? G.cities.find(x => x.id === c.target) : null;
      if (c.order === 'attack' && (!T || !atWar(G, p, T.owner))) { const won = T?.owner === p; Object.assign(c, { order: 'hold', keep: won ? T.id : -1, target: -1, st: {}, ask: won && s.war.size ? 'next' : '' }); T = null; if (won) say(G, p, `${c.n}군단: 목표를 차지했습니다. 다음 명령을 기다립니다`); }
      drive(G, p, l, { order: c.order, target: T, siege: c.siege, keep: cities.find(x => x.id === c.keep) }, c.st);
    }
  });
}
