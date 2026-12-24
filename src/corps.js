// 군단: 구성을 정해 두면 도시들이 모자란 유닛을 채우고, 이동·공격·후퇴 명령만으로 함께 움직인다. 손으로 움직인 유닛은 다시 넣을 때까지 건드리지 않는다
// c = { id, n: 번호, type: 종류(TYPES), size: 크기, want: { 종류: 수 }(종류와 크기로 게임이 정한다), order: 'stay'(놓아둔 자리에 대기)|'attack'|'front'(front.js)|'back', spot: 대기할 칸(-1이면 저마다 선 자리), call: 한 번만 만들기로 한 유닛 수, target, foe·push: 전선, sea: 배로 건너기, sail: 건너는 단계(fleet.js), fill: 자동 보충, st: 움직임의 단계, ask }
import { neighbors, within, distance } from './hex.js';
import { isWater, landsOf } from './mapgen.js';
import { UNITS, health, maxHp } from './data.js';
import { SEC, LINES, atWar, broke, buildProblem, canEnter, citiesOf, fighter, findPath, has, hasResource, held, runs, say, upgradeCost, upgradeProblem } from './sim.js';
import { send, soldier, widen } from './squad.js';
import { clash, isRebel, mayPass, prepLeft } from './war.js';
import { joinFight } from './tactics.js';
import { rebelsOf } from './home.js';
import { frontOf, holdLine, nextGoal } from './front.js';
import { cross, escort, release, shipKind, voyage, NEAR } from './fleet.js';

export const corpsMax = era => 2 + Math.floor(era / 2), CORPS_SIZE = 40, SIZES = { 8: '작게', 16: '보통', 30: '크게' };
export const TYPES = { // 이름, 하는 일, 나누는 비율. 남는 자리는 앞줄의 보병이 채운다
  atk: ['공격형', '공성 유닛이 많아 도시를 잘 빼앗음', { siege: 0.3, shot: 0.15, fast: 0.1, air: 0.1 }], def: ['방어형', '튼튼한 앞줄과 쏘는 유닛으로 막음', { shot: 0.35, siege: 0.1 }],
  fast: ['기동형', '빠른 유닛으로 급히 달려감', { fast: 0.6, shot: 0.15, air: 0.1 }], sea: ['해군', '바다에서 싸우고 군대를 태움', null] };
export const joins = kind => UNITS[kind].str > 0 && kind !== 'scout'; // 군단에 들어가는 유닛: 육군, 배, 항공기
export const newer = (G, p, kind) => { let k = kind; for (let up = UNITS[k].up; up && has(G, p, UNITS[up].tech) && hasResource(G, p, UNITS[up].res); up = UNITS[k].up) k = up; return k; };
const role = k => { const d = UNITS[k]; return d.dom ?? (d.siege ? 'siege' : d.range ? 'shot' : k !== 'mech' && d.speed > 1.2 ? 'fast' : 'line'); };
export const troops = (G, p, id) => G.units.filter(u => u.owner === p && u.corps === id && u.hp > 0);
export const missing = (G, p, c) => { const l = troops(G, p, c.id).slice(), out = {}, isA = (a, b) => role(a) === role(b); for (const k in c.want) { let n = c.want[k]; for (let i = l.length - 1; i >= 0 && n > 0; i--) if (l[i].kind === k) { l.splice(i, 1); n--; } for (let i = l.length - 1; i >= 0 && n > 0; i--) if (isA(l[i].kind, k)) { l.splice(i, 1); n--; } if (n > 0) out[k] = n; } return out; };
export const recruits = (G, p) => Object.keys(UNITS).filter(k => joins(k) && has(G, p, UNITS[k].tech) && newer(G, p, k) === k); // 군단이 만들 수 있는 유닛. 개량할 수 있게 된 옛 유닛은 뺀다
export function recommend(G, p, c, size = c.size) { // 종류와 크기에 맞는 구성: 지금 만들 수 있는 가장 좋은 유닛을 알맞게 섞는다. 더 좋은 유닛이 나오면 저절로 바뀐다
  const parts = TYPES[c.type]?.[2], out = {}, ks = recruits(G, p).filter(k => hasResource(G, p, UNITS[k].res)), best = f => ks.filter(f).sort((a, b) => UNITS[b].str - UNITS[a].str)[0]; if (c.type === 'sea') { const k = best(k => role(k) === 'sea'); if (k) out[k] = Math.ceil(size / 3); return out; } if (!parts) return out;
  let left = size; for (const r in parts) { const k = best(k => role(k) === r), m = k ? Math.round(size * parts[r]) : 0; if (m) { out[k] = m; left -= m; } } const line = best(k => role(k) === 'line') ?? best(k => !UNITS[k].dom); out[line] = (out[line] ?? 0) + left; return out;
}
const make = (G, s) => ({ id: G.nextId++, n: [1, 2, 3, 4, 5].find(n => !s.corps.some(c => c.n === n)) ?? 1, want: {}, order: 'stay', spot: -1, target: -1, foe: -1, push: false, type: '', size: 16, sea: false, sail: null, fill: false, call: 0, st: {}, ask: '' });
export function firstCorps(G, p) { const s = G.S[p]; if (s.corps.length) return; s.corps.push(make(G, s)); } // 게임을 시작하면 빈 1군단이 있다. 구성은 직접 정한다

function enlist(G, p, c, all = false) { const m = missing(G, p, c); for (const k in m) for (const u of G.units) { if (m[k] <= 0) break; if (u.owner === p && !u.corps && (all || !u.hand) && joins(u.kind) && role(u.kind) === role(k)) { u.corps = c.id; u.hand = false; m[k]--; } } return m; } // 어느 군단에도 없는 유닛으로 빈자리를 채우고, 그래도 모자란 수를 돌려준다. all이면 따로 움직이던 유닛도 넣는다
export function corpsCommand(G, p, cmd) {
  const s = G.S[p], c = s.corps.find(c => c.id === cmd.id), mine = Array.isArray(cmd.units) ? cmd.units.slice(0, 200).map(id => G.units.find(u => u.id === id && u.owner === p)).filter(u => u && joins(u.kind)) : [];
  if (cmd.do === 'new') { if (s.corps.length >= corpsMax(s.era)) return s.corps.length >= 5 ? '군단은 다섯까지 둘 수 있습니다' : '시대가 더 올라야 군단을 또 만들 수 있습니다'; s.corps.push(make(G, s)); return ''; }
  if (!c) return '없는 군단입니다';
  switch (cmd.do) {
    case 'drop': release(G, c.id); s.corps = s.corps.filter(x => x !== c); for (const u of troops(G, p, c.id)) u.corps = 0; return '';
    case 'type': if (!Object.hasOwn(TYPES, cmd.type)) return '잘못된 명령입니다'; if (cmd.type === 'sea' && !recruits(G, p).some(k => role(k) === 'sea')) return '항해술을 연구해야 해군을 만들 수 있습니다'; c.type = cmd.type; c.call = 0; c.want = recommend(G, p, c); enlist(G, p, c, true); return '';
    case 'size': if (!Object.hasOwn(SIZES, cmd.n)) return '잘못된 명령입니다'; c.size = +cmd.n; c.call = 0; c.want = recommend(G, p, c); enlist(G, p, c, true); return '';
    case 'sea': if (cmd.on === true && !has(G, p, 'sailing')) return '배를 타려면 항해술을 연구해야 합니다'; c.sea = cmd.on === true; if (!c.sea && c.sail?.step === 'muster') { release(G, c.id); c.sail = null; } return '';
    case 'sail': if (c.sail?.step !== 'muster') return '배를 기다리는 중이 아닙니다'; if (!c.sail.cap) return '아직 탈 수 있는 배가 없습니다'; c.sail.go = true; return '';
    case 'push': { if (c.order !== 'front') return '먼저 전선배치를 하세요'; if (cmd.on !== true) { Object.assign(c, { push: false, target: -1, st: {} }); return ''; } if (!atWar(G, p, c.foe)) return '먼저 전쟁을 선포해야 합니다'; const l = troops(G, p, c.id).filter(u => !UNITS[u.kind].dom); if (!l.length) return '군단에 유닛이 없습니다'; const t = goalOf(G, p, c, l); if (!t) return `갈 수 있는 적 도시를 모릅니다. 정찰하거나 '배로 건너기'를 켜세요`; for (const u of troops(G, p, c.id)) u.hand = false; Object.assign(c, { push: true, target: t.id, st: { at: G.tick } }); return ''; }
    case 'fill': c.fill = cmd.on === true; c.call = 0; return '';
    case 'call': { const n = Object.values(missing(G, p, c)).reduce((a, b) => a + b, 0); if (cmd.on === false) { c.call = 0; return ''; } if (!n) return '모자란 유닛이 없습니다'; c.call = n; return ''; } // 자동 보충을 끈 채로 지금 모자란 만큼만 한 번 만든다
    case 'join': { if (!mine.length) return '군단에 넣을 유닛이 없습니다'; const free = CORPS_SIZE - troops(G, p, c.id).length; let n = 0; for (const u of mine) { if (u.corps !== c.id && n >= free) break; if (u.corps !== c.id) n++; u.corps = c.id; u.hand = false; } return ''; }
    case 'order': { const all = () => { c.foe = -1; c.push = false; for (const u of troops(G, p, c.id)) u.hand = false; }, free = () => { const l = troops(G, p, c.id).filter(u => !u.in && !u.board && !UNITS[u.kind].dom); for (const u of l) u.free = G.tick + 15 * SEC; return l; }; // free: 싸우던 유닛도 바로 빠져나온다. 군단에 내린 명령은 따로 움직이던 유닛도 함께 따른다
      if (cmd.order === 'quell' || cmd.order === 'attack' && G.cities.some(x => x.id === cmd.target && (x.owner === p && x.riot || G.nations[x.owner].rebel === p))) { // 우리나라의 반란군을 찾아다니며 모두 물리친다
        const R = rebelsOf(G, p), l = troops(G, p, c.id); if (R < 0) return '지금은 반란군이 없습니다'; if (!l.length) return '군단에 유닛이 없습니다'; const x = prey(G, p, c, R, chief(l)), no = x && l.some(u => !UNITS[u.kind].dom) ? wayProblem(G, p, c, x) : ''; if (no) return no; engage(G, p, R); all(); Object.assign(c, { order: 'quell', target: -1, spot: -1, st: { at: G.tick }, ask: '' }); return '';
      }
      if (cmd.order === 'attack') { const t = G.cities.find(x => x.id === cmd.target && G.known[p].has(x.id)); if (!t || t.owner === p) return '공격할 도시를 고르세요'; if (!atWar(G, p, t.owner) && !isRebel(G, t.owner)) return '먼저 전쟁을 선포해야 합니다'; if (!troops(G, p, c.id).length) return '군단에 유닛이 없습니다'; const no = troops(G, p, c.id).every(u => UNITS[u.kind].dom) ? '' : wayProblem(G, p, c, t); if (no) return no; if (isRebel(G, t.owner)) engage(G, p, t.owner); all(); Object.assign(c, { order: 'attack', target: t.id, st: { at: G.tick }, ask: '' }); return ''; }
      if (cmd.order === 'stay') {
        const l = troops(G, p, c.id); if (cmd.target === undefined) { c.foe = -1; c.push = false; for (const u of l) if (!u.in && !u.progress) { u.path = []; u.plan = null; } Object.assign(c, { order: 'stay', spot: chief(l) ?? -1, target: -1, st: {}, ask: '' }); return ''; }
        const t = cmd.target; if (!Number.isInteger(t) || t < 0 || t >= G.owner.length || G.fog[p][t] && !canEnter(G, p, l.length && l.every(u => UNITS[u.kind].dom === 'sea') ? 'galley' : 'warrior', t)) return '그곳에는 군단을 둘 수 없습니다'; const f = G.cityAt.get(t); if (f && f.owner !== p && G.known[p].has(f.id)) return '다른 국가의 도시에는 머물 수 없습니다';
        if (G.fog[p][t] && G.owner[t] >= 0 && !mayPass(G, p, G.owner[t]) && !atWar(G, p, G.owner[t])) return `${G.nations[G.owner[t]].name}의 국경이 닫혀 있습니다. 군대 통행을 협상하세요`; const road = roads(G, p, c)(t), no = !road?.ok && l.some(u => !UNITS[u.kind].dom) ? wayProblem(G, p, c, { tile: t }, road) : ''; if (no) return no;
        all(); free(); Object.assign(c, { order: 'stay', spot: t, target: -1, st: { go: true }, ask: '' }); return '';
      }
      if (cmd.order === 'front') { // 한 나라와 맞닿은 국경을 맡긴다. 평화로울 때도 늘어서 있을 수 있다
        const o = cmd.target; if (!Number.isInteger(o) || o === p || !G.S[o]?.alive || !G.S[p].met.has(o)) return '전선배치할 국가를 고르세요'; const l = troops(G, p, c.id).filter(u => !UNITS[u.kind].dom); if (!l.length) return '군단에 육군이 없습니다'; const f = frontOf(G, p, o); if (!f.length) return `${G.nations[o].name}: 땅으로 마주 보는 국경이 없습니다`;
        const id = landsOf(G), no = l.some(u => id[u.tile] !== id[f[0]]) ? wayProblem(G, p, c, { tile: f[0] }) : ''; if (no) return no; all(); Object.assign(c, { order: 'front', foe: o, spot: -1, target: -1, st: {}, ask: '' }); return '';
      }
      if (cmd.order === 'back') { all(); Object.assign(c, { order: 'back', target: -1, st: { at: G.tick }, ask: '' }); const l = free(), id = landsOf(G); for (const x of new Set(l.map(u => id[u.tile]))) { const g = l.filter(u => id[u.tile] === x), to = citiesOf(G, p).filter(c => id[c.tile] === x).sort((a, b) => distance(G.map, a.tile, g[0].tile) - distance(G.map, b.tile, g[0].tile))[0]; if (to) send(G, g, to.tile); } return ''; } return '잘못된 명령입니다';
    }
    case 'skip': c.ask = ''; return '';
  }
  return '잘못된 명령입니다';
}
export function engage(G, a, b) { for (const [x, y] of [[a, b], [b, a]]) if (!G.S[x].war.has(y)) { G.S[x].war.add(y); G.S[x].since[y] = G.tick; delete G.S[x].prep[y]; } } // 반란군과는 선포 없이 바로 싸운다
const chief = l => { const n = new Map(); for (const u of l) if (!u.in && !UNITS[u.kind].dom) n.set(u.tile, (n.get(u.tile) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0]; }; // 가장 많은 유닛이 모인 칸
export function roads(G, p, c) { // 군단이 걸어서 갈 수 있는지 한 번에 재 둔다. 칸을 물으면 { ok, by: 길을 막은 나라들 }, 바다로 나뉘었으면 null. 아직 모르는 땅은 이어졌다고 본다
  const from = chief(troops(G, p, c.id)) ?? citiesOf(G, p)[0]?.tile; if (from === undefined) return () => null; const n = G.owner.length, cost = new Uint16Array(n).fill(65535), prev = new Int32Array(n).fill(-1), lost = troops(G, p, c.id).some(u => u.lost), shut = G.nations.map((_, o) => !lost && !mayPass(G, p, o) && !atWar(G, p, o)); cost[from] = 0; let now = [from];
  for (let k = 0; now.length; k++) { const next = []; for (let i = 0; i < now.length; i++) { const t = now[i]; if (cost[t] !== k || G.cityAt.get(t) && G.cityAt.get(t).owner !== p && t !== from) continue; for (const x of neighbors(G.map, t)) { if (G.fog[p][x] && (isWater(G.map, x) || G.map.relief[x] === 2)) continue; const v = k + (G.fog[p][x] && G.owner[x] >= 0 && shut[G.owner[x]] ? 1 : 0); if (v < cost[x]) { cost[x] = v; prev[x] = t; (v === k ? now : next).push(x); } } } now = next; }
  return to => { if (cost[to] === 65535) return null; const by = new Set(); if (cost[to]) for (let t = to; t >= 0; t = prev[t]) if (G.fog[p][t] && G.owner[t] >= 0 && shut[G.owner[t]]) by.add(G.owner[t]); return { ok: !by.size, by: [...by] }; };
}
export function wayProblem(G, p, c, t, road = roads(G, p, c)(t.tile)) { // 이 군단이 그 도시까지 갈 수 없는 까닭
  const l = troops(G, p, c.id).filter(u => !UNITS[u.kind].dom), near = l.length && l.filter(u => !u.in && distance(G.map, u.tile, t.tile) <= NEAR).length >= l.length * 0.6; if (near && road?.ok) return '';
  if (c.sea) return voyage(G, p, l, t.tile) ? '' : `그곳으로 가는 바닷길을 모릅니다. 바다를 더 둘러보거나 '배로 건너기'를 끄세요`;
  return !road ? `바다 건너에 있습니다. '배로 건너기'를 켜세요` : road.ok ? '' : `${road.by.map(o => G.nations[o].name).join(', ')}의 국경에 막혀 있습니다. 군대 통행을 협상하거나 '배로 건너기'를 켜세요`;
}
const goalOf = (G, p, c, l) => { const road = roads(G, p, c); return nextGoal(G, p, c, l, x => !wayProblem(G, p, c, x, road(x.tile))); };
function advance(G, p, c, men) { // 진격: 도시를 차지하면 다음 도시로 간다. 갈 곳이 없으면 전선배치로 돌아간다
  const T = G.cities.find(x => x.id === c.target), halt = why => { Object.assign(c, { push: false, target: -1, st: {} }); say(G, p, `${c.n}군단: ${why}. 국경을 지킵니다`); return null; }; if (!atWar(G, p, c.foe)) return halt('싸움이 끝났습니다'); if (!men.length) return halt('모두 쓰러졌습니다');
  if (T?.owner === c.foe) return T; const n = goalOf(G, p, c, men); if (!n) return halt('더 갈 수 있는 적 도시가 없습니다'); if (T?.owner === p) say(G, p, `${c.n}군단: ${T.name} 차지, 다음은 ${n.name}`); c.target = n.id; c.st = { at: G.tick }; return n;
}
// ---------- 함께 움직이기: 모이기 → 도시 앞까지 가기 → 공격. AI 국가와 반란군도 같은 길을 쓴다 ----------
const idle = u => !u.path.length && !u.plan?.length, able = (G, u) => !u.in && !u.board;
const rested = l => { // 한 칸에 뭉친 유닛은 평균 체력으로 함께 쉬고 함께 돌아온다. 한 기씩 떨어져 나가지 않는다
  const by = new Map(); for (const u of l) { const k = u.in ? 'u' + u.id : u.tile + u.kind; by.set(k, [...(by.get(k) ?? []), u]); } const out = new Set();
  for (const g of by.values()) { const h = g.reduce((a, u) => a + health(u), 0) / g.length, was = g.filter(u => u.mend).length * 2 >= g.length, mend = was ? h <= 0.85 : h < 0.45; for (const u of g) { u.mend = mend; if (!mend) out.add(u); } } return out;
};
const touching = (G, p, u) => neighbors(G.map, u.tile).some(t => { const c = G.cityAt.get(t); return c && clash(G, p, c.owner) || G.at.get(t)?.some(o => clash(G, p, o.owner) && UNITS[o.kind].str); });
export const nearCity = (G, p, tile) => citiesOf(G, p).map(c => [distance(G.map, c.tile, tile), c]).sort((a, b) => a[0] - b[0])[0]?.[1];
function heal(G, p, list) { // 다친 유닛은 가까운 우리 도시로 물러나 쉰다
  const by = new Map(), id = landsOf(G); for (const u of list) if (idle(u) && G.owner[u.tile] !== p) { const c = citiesOf(G, p).filter(c => UNITS[u.kind].dom || id[c.tile] === id[u.tile]).sort((a, b) => distance(G.map, a.tile, u.tile) - distance(G.map, b.tile, u.tile))[0]; if (c && distance(G.map, u.tile, c.tile) > 2) by.set(c.tile, [...(by.get(c.tile) ?? []), u]); } for (const [t, l] of by) send(G, l, t);
}
export function drive(G, p, all, job, st) {
  const { map } = G, list = all.filter(u => able(G, u)); if (!list.length) return; widen(G, p, list); let ok = list; if (job.order !== 'attack') { const good = rested(list); ok = list.filter(u => good.has(u)); heal(G, p, list.filter(u => !good.has(u) && !touching(G, p, u))); if (!ok.length) return; } // 공격할 때는 다쳐도 물러나지 않고 끝까지 싸운다
  const foes = []; for (const [t, l] of G.at) if (G.fog[p][t] === 2) { const o = l.find(o => soldier(o) && !UNITS[o.kind].dom && clash(G, p, o.owner)); if (o && !G.cityAt.get(t)) foes.push(t); }
  const town = job.target && clash(G, p, job.target.owner) ? job.target.tile : -1, chase = (l, r) => { // 적 가까이 온 유닛들은 함께 싸울 자리를 맡고, 나머지는 하던 일을 한다
    const F = [...foes, ...(town >= 0 && st.phase === 'storm' ? [town] : [])].filter(t => l.some(u => distance(map, t, u.tile) <= r)); if (!F.length) return l; const did = joinFight(G, p, l.filter(u => F.some(t => distance(map, t, u.tile) <= r + 3)), F); return l.filter(u => !did.has(u)); };
  if (job.order !== 'attack') { // AI가 모이는 동안: 우리 땅에 들어온 적을 쫓아내고, 없으면 가까운 도시 둘레에 선다
    const base = nearCity(G, p, ok[0].tile); if (!base) return; let rest = ok;
    if (job.order === 'hold') { const inside = foes.filter(t => citiesOf(G, p).some(c => distance(map, c.tile, t) <= 3) && distance(map, t, base.tile) <= 12).sort((a, b) => distance(map, a, base.tile) - distance(map, b, base.tile))[0]; if (inside !== undefined) { const did = joinFight(G, p, ok, foes.filter(t => distance(map, t, inside) <= 2)), go = ok.filter(u => !did.has(u) && idle(u) && distance(map, u.tile, inside) > (UNITS[u.kind].range ?? 1)); if (go.length) send(G, go, inside); return; } }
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
  const field = chase(ok, 4), far = field.filter(u => d(u) > 9 && distance(map, u.tile, home) <= 5), hold = far.length && far.length < Math.min(4, ok.length) && late < 400 ? new Set(far) : new Set(); // 뒤늦게 온 유닛은 몇 기 모여서 간다
  const l = field.filter(u => !hold.has(u) && d(u) > (UNITS[u.kind].range ?? 1) && idle(u)); if (l.length) send(G, l, T.tile);
}
function prey(G, p, c, R, base) { // 진압할 다음 상대: 가까운 반란군 유닛이나 반란 도시. 걸어서 닿는 곳부터 고른다
  const id = landsOf(G), far = x => distance(G.map, x.tile, base) + (id[x.tile] === id[base] ? 0 : 1000) + (x.kind ? 0 : 2), T = citiesOf(G, R).find(x => x.id === c.target), l = [...G.units.filter(u => u.owner === R && !u.in), ...citiesOf(G, R)]; if (!l.length || base === undefined) return null;
  const x = l.reduce((a, b) => far(b) < far(a) ? b : a); return T && !(x.kind && far(x) <= 5) ? T : x;
}
function hunt(G, p, all, tile, R) { // 흩어진 반란군을 쫓아가 싸운다
  const { map } = G, l = all.filter(u => able(G, u)); if (!l.length) return; widen(G, p, l); const foes = [...new Set(G.units.filter(u => u.owner === R && !u.in && !G.cityAt.get(u.tile) && G.fog[p][u.tile] === 2).map(u => u.tile))], did = foes.length ? joinFight(G, p, l.filter(u => foes.some(t => distance(map, t, u.tile) <= 6)), foes) : new Set();
  const go = l.filter(u => !did.has(u) && distance(map, u.tile, tile) > 1 && (idle(u) || distance(map, u.goal, tile) > 3)); if (go.length) send(G, go, tile);
}
function station(G, p, all, c) { // 대기: 놓아둔 자리를 지킨다. 그 둘레로 들어온 적과만 싸우고, 멀리 있는 유닛은 그 자리로 온다
  const { map } = G, l = all.filter(u => able(G, u)), at = c.spot; if (!l.length) return; widen(G, p, l); if (at < 0) return;
  const foes = []; for (const t of within(map, at, 3)) if (G.fog[p][t] === 2 && !G.cityAt.get(t) && G.at.get(t)?.some(o => soldier(o) && !UNITS[o.kind].dom && clash(G, p, o.owner))) foes.push(t);
  if (foes.length) { joinFight(G, p, l.filter(u => distance(map, u.tile, at) <= 6), foes); return; }
  const go = c.st.go; if (!go && G.tick < (c.st.next ?? 0)) return; c.st.go = false; c.st.next = G.tick + 3 * SEC; const id = landsOf(G), far = l.filter(u => (go || idle(u) && distance(map, u.tile, at) > 4) && (UNITS[u.kind].dom ? UNITS[u.kind].dom === 'air' || isWater(map, at) && !u.fleet : id[u.tile] === id[at])); if (far.length) send(G, far, at);
}
function renew(G, p) { // 금이 넉넉하면 군단의 낡은 유닛을 하나씩 새 유닛으로 바꾼다
  const s = G.S[p], on = new Set(s.corps.filter(c => c.fill).map(c => c.id)), u = G.units.find(u => u.owner === p && on.has(u.corps) && !u.in && G.tick - u.hit > 5 * SEC && UNITS[u.kind].up && s.gold > upgradeCost(u) * 1.5 + 60 * (s.era + 1) && !upgradeProblem(G, u)); if (!u) return; s.gold -= upgradeCost(u); const left = health(u); u.kind = UNITS[u.kind].up; u.hp = left * maxHp(u.kind);
}
export function corpsTick(G) { // 1초에 한 번
  G.S.forEach((s, p) => {
    if (!s.alive || !s.corps.length) return; const cities = citiesOf(G, p); if (!cities.length) return; const short = {}, add = (k, n) => { short[k] = (short[k] ?? 0) + n; };
    for (const c of s.corps) { if (c.type && (G.tick / SEC + c.id) % 5 === 0) c.want = recommend(G, p, c); const m = enlist(G, p, c); const lack = Object.values(m).reduce((a, b) => a + b, 0); if (c.call) c.call = Math.min(c.call, lack); let room = Math.min(CORPS_SIZE - troops(G, p, c.id).length, !c.fill ? c.call : Math.ceil(Object.values(c.want).reduce((a, b) => a + b, 0) * 1.25) - troops(G, p, c.id).length); for (const k in m) { const n = Math.min(m[k], room); if (n > 0) { add(k, n); room -= n; } } if (c.sail?.lack > 0 && c.sail.ports && !broke(G, p)) { /* 배로 건너라고 했으면 자동 보충을 꺼도 모자란 배는 만든다 */ const k = shipKind(G, p, c.sail.ports), docks = cities.filter(x => c.sail.ports.includes(x.id)); let n = c.sail.lack - docks.reduce((n, x) => n + x.queue.filter(q => q === 'u:' + k).length, 0); if (k) for (const x of docks) if (n > 0 && x.queue.length < 2 && !x.queue.includes('u:' + k) && !buildProblem(G, x, 'u:' + k)) { x.queue.push('u:' + k); n--; } } }
    const works = [...cities, ...G.cities.filter(c => c.owner !== p && runs(G, p, c))], key = (c, k) => c.owner === p ? 'u:' + k : `u:${k}:${p}`; for (const k in short) for (const c of works) short[k] -= c.queue.filter(q => q === key(c, k)).length;
    if (!broke(G, p)) for (const c of works.filter(c => c.queue.length < (c.owner === p ? 1 : 2) && !c.ring && !held(G, c)).sort((a, b) => (b.owner === p) - (a.owner === p) || (b.role === 'army') - (a.role === 'army') || b.y.prod - a.y.prod)) { const k = Object.keys(short).filter(k => short[k] > 0 && !buildProblem(G, c, 'u:' + k, p)).sort((a, b) => short[b] - short[a])[0]; if (!k) continue; c.queue.push(key(c, k)); short[k]--; }
    if (G.tick % (2 * SEC) === 0) renew(G, p); const id = landsOf(G);
    for (const c of s.corps) {
      const l = troops(G, p, c.id).filter(u => !u.hand), by = d => l.filter(u => UNITS[u.kind].dom === d), men = by(undefined), air = by('air'); let T = c.order === 'attack' ? G.cities.find(x => x.id === c.target) : null;
      if (c.order === 'front') { if (!G.S[c.foe]?.alive) { say(G, p, `${c.n}군단: 상대 국가가 사라져 그 자리에 머뭅니다`); Object.assign(c, { order: 'stay', spot: chief(men) ?? -1, foe: -1, push: false, target: -1, st: {} }); } else if (c.push) T = advance(G, p, c, men); }
      let mob = -1; const R = c.order === 'quell' ? rebelsOf(G, p) : -1; if (c.order === 'quell') { // 반란 진압
        const x = R >= 0 ? prey(G, p, c, R, chief(men)) : null; if (R < 0) { say(G, p, `${c.n}군단: 반란군을 모두 물리쳤습니다. 다음 명령을 기다립니다`); Object.assign(c, { order: 'stay', spot: chief(men) ?? -1, target: -1, st: {} }); }
        else if (x?.kind) { mob = x.tile; if (c.target >= 0) Object.assign(c, { target: -1, st: { at: G.tick } }); } else if (x) { T = x; if (c.target !== x.id) Object.assign(c, { target: x.id, st: { at: G.tick } }); } }
      if (c.order === 'attack' && (!T || !atWar(G, p, T.owner))) { const won = T?.owner === p; Object.assign(c, { order: 'stay', spot: won ? T.tile : chief(men) ?? -1, target: -1, st: {}, ask: won && s.war.size ? 'next' : '' }); T = null; if (won) say(G, p, `${c.n}군단: 목표를 차지했습니다. 다음 명령을 기다립니다`); }
      const stay = c.order === 'stay', line = c.order === 'front' && !c.push, post = stay ? c.spot : line ? c.st.posts?.[0] ?? -1 : mob; const base = chief(men), aboard = men.find(u => u.in), homeless = base !== undefined && !cities.some(x => id[x.tile] === id[base]);
      const goal = T?.tile ?? (post >= 0 ? post : aboard || homeless && !stay ? nearCity(G, p, aboard?.tile ?? base).tile : -1), ride = goal >= 0 && (aboard || c.sea && men.some(u => T ? u.shore !== goal && distance(G.map, u.tile, goal) > NEAR : id[u.tile] !== id[goal]));
      let here = men; if (ride) { here = cross(G, p, c, men, goal, !!T && prepLeft(G, p, T.owner) > 0, T ? NEAR : Infinity); if (c.sail?.step === 'sail') c.st.rally = c.sail.drop; } else if (c.sail) { release(G, c.id); c.sail = null; }
      escort(G, p, by('sea'), T, !!T && prepLeft(G, p, T.owner) > 0); if (T && ride && !here.length) continue; const list = [...here, ...air]; if (!list.length) continue;
      if (stay) station(G, p, list, c); else if (mob >= 0) hunt(G, p, list, mob, R); else if (line) holdLine(G, p, list, c); else drive(G, p, list, { order: T ? 'attack' : c.order, target: T, rally: T && id[c.st.rally] === id[T.tile] ? c.st.rally : undefined }, c.st);
    }
  });
}
