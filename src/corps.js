// 군단: 구성을 정해 두면 도시들이 모자란 유닛을 채우고, 공격·지키기·후퇴 명령만으로 함께 움직인다. 손으로 움직인 유닛은 다시 넣을 때까지 건드리지 않는다
// c = { id, n: 번호, want: { 종류: 수 }, order: 'stay'(놓아둔 자리에 대기)|'attack'|'back'|'hold'(도시 자동 방어), spot: 대기할 칸(-1이면 저마다 선 자리), call: 한 번만 만들기로 한 유닛 수, target, keep: 지킬 도시 번호(0이면 모든 도시에 나눠 섬), mix: 알아서 정하는 구성의 크기(도시마다 몇 기, 0이면 직접), sea: 배로 건너기, sail: 건너는 단계(fleet.js), fall: 후퇴 기준, siege: 포위, fill: 자동 보충, st: 움직임의 단계, ask }
import { neighbors, within, distance } from './hex.js';
import { isWater, landsOf } from './mapgen.js';
import { UNITS, health, maxHp } from './data.js';
import { SEC, LINES, atWar, broke, buildProblem, canEnter, citiesOf, fighter, findPath, has, hasResource, held, runs, say, upgradeCost, upgradeProblem } from './sim.js';
import { send, soldier, widen } from './squad.js';
import { clash, isRebel, mayPass, prepLeft, FALL } from './war.js';
import { cross, escort, release, shipKind, voyage, NEAR } from './fleet.js';

export const corpsMax = era => 2 + Math.floor(era / 2), CORPS_SIZE = 40, MIXES = { 2: '적게', 4: '보통', 7: '많이' }, FALLS = [0, 0.2, 0.3, 0.5];
export const joins = kind => UNITS[kind].str > 0 && kind !== 'scout'; // 군단에 들어가는 유닛: 육군, 배, 항공기
export const newer = (G, p, kind) => { let k = kind; for (let up = UNITS[k].up; up && has(G, p, UNITS[up].tech) && hasResource(G, p, UNITS[up].res); up = UNITS[k].up) k = up; return k; };
const role = k => { const d = UNITS[k]; return d.dom ?? (d.siege ? 'siege' : d.range ? 'shot' : k !== 'mech' && d.speed > 1.2 ? 'fast' : 'line'); };
const same = (kind, want) => { for (let k = kind; k; k = UNITS[k].up) if (k === want) return true; for (let k = want; k; k = UNITS[k].up) if (k === kind) return true; return false; }; // 개량하면 이어지는 유닛은 같은 자리로 센다
export const troops = (G, p, id) => G.units.filter(u => u.owner === p && u.corps === id && u.hp > 0);
export const isA = same;
export const missing = (G, p, c) => { const l = troops(G, p, c.id).slice(), out = {}, isA = c.mix ? (a, b) => role(a) === role(b) : same; for (const k in c.want) { let n = c.want[k]; for (let i = l.length - 1; i >= 0 && n > 0; i--) if (l[i].kind === k) { l.splice(i, 1); n--; } for (let i = l.length - 1; i >= 0 && n > 0; i--) if (isA(l[i].kind, k)) { l.splice(i, 1); n--; } if (n > 0) out[k] = n; } return out; };
export const recruits = (G, p) => Object.keys(UNITS).filter(k => joins(k) && has(G, p, UNITS[k].tech)); // 군단에 넣을 수 있는 유닛
export function recommend(G, p, c) { // 알아서 정하는 구성: 지금 만들 수 있는 가장 좋은 유닛을 알맞게 섞는다
  const ks = recruits(G, p).filter(k => hasResource(G, p, UNITS[k].res) && newer(G, p, k) === k), best = f => ks.filter(f).sort((a, b) => UNITS[b].str - UNITS[a].str)[0], n = Math.max(2, Math.min(36, citiesOf(G, p).length * c.mix)), guard = c.order === 'hold' && c.keep === 0;
  const line = best(k => role(k) === 'line') ?? best(k => !UNITS[k].dom), parts = [[best(k => role(k) === 'shot'), guard ? 0.35 : 0.25], [best(k => role(k) === 'siege'), guard ? 0 : 0.2], [best(k => role(k) === 'fast'), guard ? 0 : 0.15]], out = {}; let left = n; for (const [k, r] of parts) { const m = k ? Math.floor(n * r) : 0; if (m) { out[k] = m; left -= m; } } out[line] = (out[line] ?? 0) + left; return out;
}
const make = (G, s) => ({ id: G.nextId++, n: [1, 2, 3, 4, 5].find(n => !s.corps.some(c => c.n === n)) ?? 1, want: {}, order: 'stay', spot: -1, target: -1, keep: 0, mix: 0, sea: false, sail: null, fall: FALL, siege: false, fill: false, call: 0, st: {}, ask: '', no: {} });
export function firstCorps(G, p) { const s = G.S[p]; if (s.corps.length) return; s.corps.push(make(G, s)); } // 게임을 시작하면 빈 1군단이 있다. 구성은 직접 정한다

function enlist(G, p, c, all = false) { const m = missing(G, p, c); for (const k in m) for (const u of G.units) { if (m[k] <= 0) break; if (u.owner === p && !u.corps && (all || !u.hand) && joins(u.kind) && (c.mix ? role(u.kind) === role(k) : same(u.kind, k))) { u.corps = c.id; u.hand = false; m[k]--; } } return m; } // 어느 군단에도 없는 유닛으로 빈자리를 채우고, 그래도 모자란 수를 돌려준다. all이면 따로 움직이던 유닛도 넣는다
export function corpsCommand(G, p, cmd) {
  const s = G.S[p], c = s.corps.find(c => c.id === cmd.id), mine = Array.isArray(cmd.units) ? cmd.units.slice(0, 200).map(id => G.units.find(u => u.id === id && u.owner === p)).filter(u => u && joins(u.kind)) : [];
  if (cmd.do === 'new') { if (s.corps.length >= corpsMax(s.era)) return s.corps.length >= 5 ? '군단은 다섯까지 둘 수 있습니다' : '시대가 더 올라야 군단을 또 만들 수 있습니다'; s.corps.push(make(G, s)); return ''; }
  if (!c) return '없는 군단입니다';
  switch (cmd.do) {
    case 'drop': release(G, c.id); s.corps = s.corps.filter(x => x !== c); for (const u of troops(G, p, c.id)) u.corps = 0; return '';
    case 'want': { if (!Object.hasOwn(UNITS, cmd.kind) || !joins(cmd.kind)) return '군단에 넣을 수 없는 유닛입니다'; const n = Math.max(0, Math.min(30, cmd.n | 0)), rest = Object.entries(c.want).reduce((a, [k, v]) => a + (k === cmd.kind ? 0 : v), 0); if (n && !has(G, p, UNITS[cmd.kind].tech)) return '아직 만들 수 없는 유닛입니다'; if (n + rest > CORPS_SIZE) return `한 군단은 ${CORPS_SIZE}기까지입니다`; if (n) c.want[cmd.kind] = n; else delete c.want[cmd.kind]; c.mix = 0; enlist(G, p, c, true); return ''; }
    case 'mix': if (!Object.hasOwn(MIXES, cmd.n)) return '잘못된 명령입니다'; c.mix = +cmd.n; c.ask = c.ask === 'new' ? '' : c.ask; c.want = recommend(G, p, c); enlist(G, p, c); return '';
    case 'sea': if (cmd.on === true && !has(G, p, 'sailing')) return '배를 타려면 항해술을 연구해야 합니다'; c.sea = cmd.on === true; if (!c.sea && c.sail?.step === 'muster') { release(G, c.id); c.sail = null; } return '';
    case 'sail': if (c.sail?.step !== 'muster') return '배를 기다리는 중이 아닙니다'; if (!c.sail.cap) return '아직 탈 수 있는 배가 없습니다'; c.sail.go = true; return '';
    case 'fall': if (!FALLS.includes(cmd.v)) return '잘못된 명령입니다'; c.fall = cmd.v; return '';
    case 'siege': c.siege = cmd.on === true; return '';
    case 'fill': c.fill = cmd.on === true; c.call = 0; return '';
    case 'call': { const n = Object.values(missing(G, p, c)).reduce((a, b) => a + b, 0); if (cmd.on === false) { c.call = 0; return ''; } if (!n) return '모자란 유닛이 없습니다'; c.call = n; return ''; } // 자동 보충을 끈 채로 지금 모자란 만큼만 한 번 만든다
    case 'join': { if (!mine.length) return '군단에 넣을 유닛이 없습니다'; const free = CORPS_SIZE - troops(G, p, c.id).length; let n = 0; for (const u of mine) { if (u.corps !== c.id && n >= free) break; if (u.corps !== c.id) n++; u.corps = c.id; u.hand = false; } return ''; }
    case 'order': { const all = () => { for (const u of troops(G, p, c.id)) u.hand = false; }; // 군단에 내린 명령은 따로 움직이던 유닛도 함께 따른다
      if (cmd.order === 'attack') { const t = G.cities.find(x => x.id === cmd.target && G.known[p].has(x.id)); if (!t || t.owner === p) return '공격할 도시를 고르세요'; if (!atWar(G, p, t.owner) && !isRebel(G, t.owner)) return '먼저 전쟁을 선포해야 합니다'; if (!troops(G, p, c.id).length) return '군단에 유닛이 없습니다'; const no = wayProblem(G, p, c, t); if (no) return no; if (isRebel(G, t.owner)) engage(G, p, t.owner); all(); Object.assign(c, { order: 'attack', target: t.id, st: { at: G.tick }, ask: '' }); return ''; }
      if (cmd.order === 'hold') { const k = cmd.target === undefined || cmd.target === 0 ? 0 : G.cities.find(x => x.id === cmd.target && x.owner === p)?.id; if (k === undefined) return '우리 도시만 지킬 수 있습니다'; Object.assign(c, { order: 'hold', keep: k, target: -1, st: { at: G.tick }, ask: '' }); return ''; }
      if (cmd.order === 'stay') {
        const l = troops(G, p, c.id); if (cmd.target === undefined) { for (const u of l) if (!u.in && !u.progress) { u.path = []; u.plan = null; } Object.assign(c, { order: 'stay', spot: chief(l) ?? -1, keep: 0, target: -1, st: {}, ask: '' }); return ''; }
        const t = cmd.target; if (!Number.isInteger(t) || t < 0 || t >= G.owner.length || G.fog[p][t] && !canEnter(G, p, 'warrior', t)) return '그곳에는 군단을 둘 수 없습니다'; const f = G.cityAt.get(t); if (f && f.owner !== p && G.known[p].has(f.id)) return '다른 국가의 도시에는 머물 수 없습니다';
        if (G.fog[p][t] && G.owner[t] >= 0 && !mayPass(G, p, G.owner[t]) && !atWar(G, p, G.owner[t])) return `${G.nations[G.owner[t]].name}의 국경이 닫혀 있습니다. 군대 통행을 협상하세요`; const road = roads(G, p, c)(t), no = !road?.ok && l.some(u => !UNITS[u.kind].dom) ? wayProblem(G, p, c, { tile: t }, road) : ''; if (no) return no;
        all(); Object.assign(c, { order: 'stay', spot: t, keep: 0, target: -1, st: { go: true }, ask: '' }); return '';
      }
      if (cmd.order === 'back') { all(); Object.assign(c, { order: 'back', target: -1, st: { at: G.tick }, ask: '' }); return ''; } return '잘못된 명령입니다';
    }
    case 'renew': { if (cmd.yes) for (const [a, b] of upgrades(G, p, c)) { c.want[b] = Math.min(30, (c.want[b] ?? 0) + c.want[a]); delete c.want[a]; } else for (const [a, b] of upgrades(G, p, c)) (c.no ??= {})[a + b] = 1; c.ask = c.ask === 'new' ? '' : c.ask; return ''; }
    case 'skip': c.ask = ''; return '';
  }
  return '잘못된 명령입니다';
}
export function engage(G, a, b) { for (const [x, y] of [[a, b], [b, a]]) if (!G.S[x].war.has(y)) { G.S[x].war.add(y); G.S[x].since[y] = G.tick; delete G.S[x].prep[y]; } } // 반란군과는 선포 없이 바로 싸운다
export const upgrades = (G, p, c) => Object.keys(c.want).map(k => [k, newer(G, p, k)]).filter(([a, b]) => a !== b && !c.no?.[a + b]); // 더 좋은 유닛으로 바꿀 수 있는 자리
const chief = l => { const n = new Map(); for (const u of l) if (!u.in && !UNITS[u.kind].dom) n.set(u.tile, (n.get(u.tile) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0]; }; // 가장 많은 유닛이 모인 칸
export function roads(G, p, c) { // 군단이 걸어서 갈 수 있는지 한 번에 재 둔다. 칸을 물으면 { ok, by: 길을 막은 나라들 }, 바다로 나뉘었으면 null. 아직 모르는 땅은 이어졌다고 본다
  const from = chief(troops(G, p, c.id)) ?? citiesOf(G, p)[0]?.tile; if (from === undefined) return () => null; const n = G.owner.length, cost = new Uint16Array(n).fill(65535), prev = new Int32Array(n).fill(-1), shut = G.nations.map((_, o) => !mayPass(G, p, o) && !atWar(G, p, o)); cost[from] = 0; let now = [from];
  for (let k = 0; now.length; k++) { const next = []; for (let i = 0; i < now.length; i++) { const t = now[i]; if (cost[t] !== k || G.cityAt.get(t) && G.cityAt.get(t).owner !== p && t !== from) continue; for (const x of neighbors(G.map, t)) { if (G.fog[p][x] && (isWater(G.map, x) || G.map.relief[x] === 2)) continue; const v = k + (G.fog[p][x] && G.owner[x] >= 0 && shut[G.owner[x]] ? 1 : 0); if (v < cost[x]) { cost[x] = v; prev[x] = t; (v === k ? now : next).push(x); } } } now = next; }
  return to => { if (cost[to] === 65535) return null; const by = new Set(); if (cost[to]) for (let t = to; t >= 0; t = prev[t]) if (G.fog[p][t] && G.owner[t] >= 0 && shut[G.owner[t]]) by.add(G.owner[t]); return { ok: !by.size, by: [...by] }; };
}
export function wayProblem(G, p, c, t, road = roads(G, p, c)(t.tile)) { // 이 군단이 그 도시까지 갈 수 없는 까닭
  const l = troops(G, p, c.id).filter(u => !UNITS[u.kind].dom), near = l.length && l.filter(u => !u.in && distance(G.map, u.tile, t.tile) <= NEAR).length >= l.length * 0.6; if (near && road?.ok) return '';
  if (c.sea) return voyage(G, p, l, t.tile) ? '' : `그곳으로 가는 바닷길을 모릅니다. 바다를 더 둘러보거나 '배로 건너기'를 끄세요`;
  return !road ? `바다 건너에 있습니다. '배로 건너기'를 켜세요` : road.ok ? '' : `${road.by.map(o => G.nations[o].name).join(', ')}의 국경에 막혀 있습니다. 군대 통행을 협상하거나 '배로 건너기'를 켜세요`;
}

// ---------- 함께 움직이기: 모이기 → 도시 앞까지 가기 → 공격. AI 국가와 반란군도 같은 길을 쓴다 ----------
const idle = u => !u.path.length && !u.plan?.length, able = (G, u) => !u.in && !u.board && !(u.rout > G.tick);
const rested = (l, low = 0.45) => { // 한 칸에 뭉친 유닛은 평균 체력으로 함께 쉬고 함께 돌아온다. 한 기씩 떨어져 나가지 않는다
  const by = new Map(); for (const u of l) { const k = u.in ? 'u' + u.id : u.tile + u.kind; by.set(k, [...(by.get(k) ?? []), u]); } const out = new Set();
  for (const g of by.values()) { const h = g.reduce((a, u) => a + health(u), 0) / g.length, was = g.filter(u => u.mend).length * 2 >= g.length, mend = was ? h <= 0.85 : h < low; for (const u of g) { u.mend = mend; if (!mend) out.add(u); } } return out;
};
const touching = (G, p, u) => neighbors(G.map, u.tile).some(t => { const c = G.cityAt.get(t); return c && clash(G, p, c.owner) || G.at.get(t)?.some(o => clash(G, p, o.owner) && UNITS[o.kind].str); });
export const nearCity = (G, p, tile) => citiesOf(G, p).map(c => [distance(G.map, c.tile, tile), c]).sort((a, b) => a[0] - b[0])[0]?.[1];
function heal(G, p, list) { // 다친 유닛은 가까운 우리 도시로 물러나 쉰다
  const by = new Map(), id = landsOf(G); for (const u of list) if (idle(u) && G.owner[u.tile] !== p) { const c = citiesOf(G, p).filter(c => UNITS[u.kind].dom || id[c.tile] === id[u.tile]).sort((a, b) => distance(G.map, a.tile, u.tile) - distance(G.map, b.tile, u.tile))[0]; if (c && distance(G.map, u.tile, c.tile) > 2) by.set(c.tile, [...(by.get(c.tile) ?? []), u]); } for (const [t, l] of by) send(G, l, t);
}
export function drive(G, p, all, job, st) {
  const { map } = G, list = all.filter(u => able(G, u)); if (!list.length) return; widen(G, p, list); const good = rested(list, job.order === 'attack' ? FALL + 0.02 : 0.45), ok = list.filter(u => good.has(u) || job.rough), hurt = list.filter(u => !ok.includes(u) && !touching(G, p, u)); if (!job.rough) heal(G, p, hurt); if (!ok.length) return;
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
// 나눠 지키기: 국경과 적에 가까운 도시, 수도, 민심이 나쁜 도시에 더 많이 선다. 적이 들어오면 가까운 유닛부터 필요한 만큼 모인다
function guard(G, p, all, st) {
  const { map } = G, id = landsOf(G), cities = citiesOf(G, p), l = all.filter(u => able(G, u)); widen(G, p, l); const good = rested(l), ok = l.filter(u => good.has(u)), bad = []; heal(G, p, l.filter(u => !ok.includes(u) && !touching(G, p, u)));
  for (const [t, us] of G.at) if (G.fog[p][t] === 2 && cities.some(c => distance(map, c.tile, t) <= 3)) { const n = us.filter(u => soldier(u) && !UNITS[u.kind].dom && clash(G, p, u.owner) && !(u.rout > G.tick)).length; if (n) bad.push([t, n]); }
  const gone = new Set(); for (const [t, n] of bad.sort((a, b) => b[1] - a[1])) { const go = ok.filter(u => !gone.has(u) && id[u.tile] === id[t] && distance(map, u.tile, t) <= 14).sort((a, b) => distance(map, a.tile, t) - distance(map, b.tile, t)).slice(0, Math.ceil(n * 1.6) + 1); for (const u of go) gone.add(u); const far = go.filter(u => distance(map, u.tile, t) > (UNITS[u.kind].range ?? 1) && (u.aim2 !== t || idle(u))); for (const u of far) u.aim2 = t; if (far.length) send(G, far, t); }
  if (G.tick < (st.next ?? 0)) return; st.next = G.tick + 3 * SEC;
  const foes = G.cities.filter(c => c.owner !== p && G.known[p].has(c.id) && !G.S[p].ally.has(c.owner) && G.S[c.owner].lord !== p), weight = c => 1 + (c.capital ? 0.6 : 0) + ((c.anger ?? 0) > 0 ? 0.6 : 0) + Math.max(0, ...foes.map(f => { const d = distance(map, f.tile, c.tile); return d > 16 ? 0 : (atWar(G, p, f.owner) ? 3 : 0.8) * (1 - d / 18); }));
  for (const land of new Set(ok.map(u => id[u.tile]))) { // 배 없이 갈 수 있는 도시끼리 나눈다
    const cs = cities.filter(c => id[c.tile] === land), us = ok.filter(u => id[u.tile] === land && !gone.has(u)); if (!cs.length || !us.length) continue; const w = cs.map(weight), sum = w.reduce((a, b) => a + b, 0), quota = new Map(cs.map((c, i) => [c.id, us.length * w[i] / sum])), n = new Map(cs.map(c => [c.id, 0])), loose = [];
    for (const u of us) { const q = quota.get(u.post); if (q !== undefined && n.get(u.post) < Math.ceil(q)) n.set(u.post, n.get(u.post) + 1); else loose.push(u); }
    for (const u of loose) { const c = cs.slice().sort((a, b) => (quota.get(b.id) - n.get(b.id)) - (quota.get(a.id) - n.get(a.id)) || distance(map, a.tile, u.tile) - distance(map, b.tile, u.tile))[0]; u.post = c.id; n.set(c.id, n.get(c.id) + 1); }
    for (const c of cs) { const go = us.filter(u => u.post === c.id && idle(u) && distance(map, u.tile, c.tile) > 2); if (go.length) send(G, go, c.tile); }
  }
}
function station(G, p, all, c) { // 대기: 놓아둔 자리를 지킨다. 그 둘레로 들어온 적과만 싸우고, 멀리 있는 유닛은 그 자리로 온다
  const { map } = G, l = all.filter(u => able(G, u)), at = c.spot; if (!l.length) return; widen(G, p, l); if (at < 0) return;
  const foes = []; for (const t of within(map, at, 3)) if (G.fog[p][t] === 2 && !G.cityAt.get(t) && G.at.get(t)?.some(o => soldier(o) && !UNITS[o.kind].dom && clash(G, p, o.owner) && !(o.rout > G.tick))) foes.push(t);
  if (foes.length) { const by = new Map(); for (const u of l) if (distance(map, u.tile, at) <= 6) { const t = foes.slice().sort((a, b) => distance(map, a, u.tile) - distance(map, b, u.tile))[0]; if (distance(map, t, u.tile) > (UNITS[u.kind].range ?? 1) && (u.aim2 !== t || idle(u))) { u.aim2 = t; by.set(t, [...(by.get(t) ?? []), u]); } } for (const [t, x] of by) send(G, x, t); return; }
  const go = c.st.go; if (!go && G.tick < (c.st.next ?? 0)) return; c.st.go = false; c.st.next = G.tick + 3 * SEC; const id = landsOf(G), far = l.filter(u => (go || idle(u) && distance(map, u.tile, at) > 4) && (UNITS[u.kind].dom ? UNITS[u.kind].dom === 'air' : id[u.tile] === id[at])); if (far.length) send(G, far, at);
}
function renew(G, p) { // 금이 넉넉하면 군단의 낡은 유닛을 하나씩 새 유닛으로 바꾼다
  const s = G.S[p], on = new Set(s.corps.filter(c => c.fill).map(c => c.id)), u = G.units.find(u => u.owner === p && on.has(u.corps) && !u.in && G.tick - u.hit > 5 * SEC && UNITS[u.kind].up && s.gold > upgradeCost(u) * 1.5 + 60 * (s.era + 1) && !upgradeProblem(G, u)); if (!u) return; s.gold -= upgradeCost(u); const left = health(u); u.kind = UNITS[u.kind].up; u.hp = left * maxHp(u.kind);
}
export function corpsTick(G) { // 1초에 한 번
  G.S.forEach((s, p) => {
    if (!s.alive || !s.corps.length) return; const cities = citiesOf(G, p); if (!cities.length) return; const short = {}, add = (k, n) => { short[k] = (short[k] ?? 0) + n; };
    for (const c of s.corps) { if (c.mix && (G.tick / SEC + c.id) % 5 === 0) c.want = recommend(G, p, c); const m = enlist(G, p, c); const lack = Object.values(m).reduce((a, b) => a + b, 0); if (c.call) c.call = Math.min(c.call, lack); let room = !c.fill ? c.call : c.mix ? Math.ceil(Object.values(c.want).reduce((a, b) => a + b, 0) * 1.25) - troops(G, p, c.id).length : 99; for (const k in m) { const n = Math.min(m[k], room); if (n > 0) { add(k, n); room -= n; } } if (c.sail?.lack > 0 && c.sail.ports && !broke(G, p)) { /* 배로 건너라고 했으면 자동 보충을 꺼도 모자란 배는 만든다 */ const k = shipKind(G, p, c.sail.ports), docks = cities.filter(x => c.sail.ports.includes(x.id)); let n = c.sail.lack - docks.reduce((n, x) => n + x.queue.filter(q => q === 'u:' + k).length, 0); if (k) for (const x of docks) if (n > 0 && x.queue.length < 2 && !x.queue.includes('u:' + k) && !buildProblem(G, x, 'u:' + k)) { x.queue.push('u:' + k); n--; } } }
    const works = [...cities, ...G.cities.filter(c => c.owner !== p && runs(G, p, c))], key = (c, k) => c.owner === p ? 'u:' + k : `u:${k}:${p}`; for (const k in short) for (const c of works) short[k] -= c.queue.filter(q => q === key(c, k)).length;
    if (!broke(G, p)) for (const c of works.filter(c => c.queue.length < (c.owner === p ? 1 : 2) && !c.ring && !held(G, c)).sort((a, b) => (b.owner === p) - (a.owner === p) || (b.role === 'army') - (a.role === 'army') || b.y.prod - a.y.prod)) { const k = Object.keys(short).filter(k => short[k] > 0 && !buildProblem(G, c, 'u:' + k, p)).sort((a, b) => short[b] - short[a])[0]; if (!k) continue; c.queue.push(key(c, k)); short[k]--; }
    if (G.tick % (2 * SEC) === 0) renew(G, p); const id = landsOf(G);
    for (const c of s.corps) {
      if (!c.ask && !c.mix && upgrades(G, p, c).length) { c.ask = 'new'; say(G, p, `${c.n}군단: 새 유닛으로 구성을 바꿀 수 있습니다`); } else if (c.ask === 'new' && (c.mix || !upgrades(G, p, c).length)) c.ask = '';
      const l = troops(G, p, c.id).filter(u => !u.hand), by = d => l.filter(u => UNITS[u.kind].dom === d), men = by(undefined), air = by('air'); let T = c.order === 'attack' ? G.cities.find(x => x.id === c.target) : null;
      if (c.order === 'attack' && (!T || !atWar(G, p, T.owner))) { const won = T?.owner === p; Object.assign(c, { order: 'stay', spot: won ? T.tile : chief(men) ?? -1, keep: 0, target: -1, st: {}, ask: won && s.war.size ? 'next' : '' }); T = null; if (won) say(G, p, `${c.n}군단: 목표를 차지했습니다. 다음 명령을 기다립니다`); }
      const stay = c.order === 'stay', post = stay ? c.spot : -1; if (c.order === 'hold' && c.keep && !cities.some(x => x.id === c.keep)) c.keep = 0; const K = c.order === 'hold' && c.keep ? cities.find(x => x.id === c.keep) : null, base = chief(men), aboard = men.find(u => u.in), homeless = base !== undefined && !cities.some(x => id[x.tile] === id[base]);
      const goal = T?.tile ?? K?.tile ?? (post >= 0 ? post : aboard || homeless && !stay ? nearCity(G, p, aboard?.tile ?? base).tile : -1), ride = goal >= 0 && (aboard || c.sea && men.some(u => T ? u.shore !== goal && distance(G.map, u.tile, goal) > NEAR : id[u.tile] !== id[goal]));
      let here = men; if (ride) { here = cross(G, p, c, men, goal, !!T && prepLeft(G, p, T.owner) > 0, T ? NEAR : Infinity); if (c.sail?.step === 'sail') c.st.rally = c.sail.drop; } else if (c.sail) { release(G, c.id); c.sail = null; }
      escort(G, p, by('sea'), T, !!T && prepLeft(G, p, T.owner) > 0); if (T && ride && !here.length) continue; const list = [...here, ...air]; if (!list.length) continue;
      if (stay) station(G, p, list, c); else if (c.order === 'hold' && !K) guard(G, p, list, c.st); else drive(G, p, list, { order: c.order, target: T, siege: c.siege, keep: K ?? undefined, rally: T && id[c.st.rally] === id[T.tile] ? c.st.rally : undefined }, c.st);
    }
  });
}
