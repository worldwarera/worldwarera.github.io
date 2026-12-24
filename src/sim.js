// 게임 규칙. 화면과 분리되어 있고, 방장 브라우저에서만 돌아간다. 참가자는 net 상태(sync.js)를 받아 보여 준다.
import { makeRng, hashSeed } from './rng.js';
import { generateMap, isWater, edgeKey, tileYield, SIZES, TYPES, RESOURCES, T } from './mapgen.js';
import { makeNations, makeCityName, dress } from './names.js';
import { neighbors, within, distance } from './hex.js';
import { packOf, send, gate, squadTick, settle, split } from './squad.js';
import { keep, maxHp, health, might, UNITS, KINDS, BUILDINGS, PROJECTS, GOVS, POLICIES, TECHS, TECH, TECH_COST, ERA_NEED, ERAS, BELIEFS, CULTURE_GOAL, SPEEDS, LEVELS } from './data.js';
import { diplomacyCommand, diplomacyTick, declare, taxOf, burden, subjectsOf, setFree } from './diplomacy.js';
import { clash, prepLeft, closed, mayPass, evict, retreats, battles, flankBonus, sway, tierOf, supportTick, speech, isRebel, guarded as fenced } from './war.js';
import { corpsCommand, corpsTick, engage } from './corps.js';
import { homeCommand, homeTick, moodOf, roleFx, rebelTook, rebelSlot, cheer } from './home.js';
import { prayCommand, prayTick } from './mission.js';
import { banTick, religionCommand, preach, missions, religionTick, tithe } from './religion.js';

export const TICK = 0.05, SEC = 20; // 한 번 계산 = 0.05초
export const CITY_GAP = 4, MIN_NATIONS = 8, MAX_NATIONS = 16, MAX_QUEUE = 6, RATE = 0.12, CHAOS = 20;

export function cleanOpts(o) {
  const pick = (t, k, d) => Object.hasOwn(t, k) ? k : d;
  return { seed: String(o.seed).slice(0, 16), size: pick(SIZES, o.size, 'large'), type: pick(TYPES, o.type, 'isles'), speed: pick(SPEEDS, o.speed, 'normal'), players: Math.min(MAX_NATIONS, Math.max(MIN_NATIONS, o.players | 0)), level: pick(LEVELS, o.level, 'normal'), look: String(o.look ?? '').replace(/[^0-9.]/g, '').slice(0, 120), ai: String(o.ai ?? '').replace(/[^0-3-]/g, '').slice(0, MAX_NATIONS) }; // ai: 국가마다 따로 정한 난이도(0~3), -는 기본값
}
export const newState = N => ({ alive: true, gold: 40, sci: 0, cul: 0, faith: 0, r: -1, creed: -1, maj: -1, creedAt: -1e9, snub: {}, allyEnd: {}, warned: {}, feast: 0, pinged: -99, research: null, techs: new Set(), era: 0, gov: 'tribe', pol: { eco: 'gather', mil: 'hunters', soc: 'elders' }, chaos: 0, project: 0, war: new Set(), trade: new Set(), ally: new Set(), lord: -1, tie: '', unrest: 0, tax: null, vows: [], revolt: -1, ban: false, pray: { way: 'hand', to: [], use: 'preach', next: 'preach' }, banAt: -1e9, move: null, moveAt: -1e9, base: null, rise: 0, cause: {}, imp: {}, gpm: 0, trib: {}, goal: null, rally: -1, act: {}, since: {}, prep: {}, pass: new Set(), sup: 50, speechAt: -1e9, corps: [], rel: Array(N).fill(10), met: new Set(), inc: { gold: 0, sci: 0, cul: 0, faith: 0 }, fx: {} });
export function createGame(opts) {
  const map = generateMap(opts), nations = makeNations(makeRng(hashSeed(opts.seed + '/nations')), opts.players, opts.look), N = nations.length;
  const G = { opts, map, nations, tick: 0, nextId: 1, cities: [], units: [], owner: new Int8Array(map.w * map.h).fill(-1), cityRev: 0, rng: makeRng(hashSeed(opts.seed + '/play')), speed: SPEEDS[opts.speed ?? 'normal'][1],
    fog: nations.map(() => new Uint8Array(map.w * map.h)), known: nations.map(() => new Set()), knownRev: nations.map(() => 0), events: nations.map(() => []), fx: [], at: new Map(), over: null, religions: [], relWin: null, offers: [], deals: [], pleas: [],
    S: nations.map((_, i) => { const s = newState(N); s.rel[i] = 0; return s; }) };
  nations.forEach((nation, i) => {
    remod(G, i); const tile = map.starts[i]; addCity(G, i, tile, nation.capital, true);
    const free = neighbors(map, tile).filter(t => !isWater(map, t) && map.relief[t] !== 2);
    addUnit(G, 'scout', i, free[0] ?? tile); addUnit(G, 'warrior', i, free[1] ?? tile);
  });
  indexUnits(G); nations.forEach((_, i) => updateFog(G, i));
  return G;
}
export function addUnit(G, kind, owner, tile) { const u = { id: G.nextId++, kind, owner, tile, path: [], progress: 0, hp: maxHp(kind), cd: 0, last: -9999, hit: -9999 }; G.units.push(u); return u; }
function addCity(G, owner, tile, name, capital = false) {
  const c = { id: G.nextId++, owner, home: owner, tile, name, capital, territory: [], queue: [], progress: 0, bq: [], bp: 0, pop: capital ? 2 : 1, food: 0, hp: 260, cd: 0, last: -9999, b: [], at: {}, y: null, f: [], r: -1 };
  G.cities.push(c); spread(G, c); recalc(G, c); return c;
}
export function spread(G, c) { // 인구가 늘면 영토가 넓어진다
  const r = c.pop >= 9 ? 3 : c.pop >= 3 ? 2 : 1; c.territory = c.territory.filter(t => G.owner[t] === c.owner); const own = new Set(c.territory);
  for (const t of within(G.map, c.tile, r)) if (G.owner[t] < 0) { G.owner[t] = c.owner; own.add(t); }
  c.territory = [...own]; G.cityRev++;
}
// ---------- 생산 줄 ----------
// 도시는 유닛 줄과 건물 줄을 따로 두고 동시에 만든다. 과학 계획은 건물 줄에 선다. q = 줄, p = 맨 앞의 것이 만들어진 정도
export const LINES = { u: { q: 'queue', p: 'progress' }, b: { q: 'bq', p: 'bp' } }, lineOf = key => key[0] === 'u' ? LINES.u : LINES.b, resting = c => !c.queue.length && !c.bq.length;
const stopWork = c => { for (const l of Object.values(LINES)) { c[l.q] = []; c[l.p] = 0; } };
// ---------- 건물 자리 ----------
// c.at[건물] = 그 건물이 서 있거나 지어질 칸. 한 칸에는 건물 하나만 선다. 성벽류(core)는 도시에 바로 지으므로 칸이 없다
export const onTile = (c, t) => Object.keys(c.at).find(k => c.at[k] === t);
export function siteProblem(G, c, id, t) {
  if (!Number.isInteger(t) || !c.territory.includes(t) || G.owner[t] !== c.owner) return `${c.name}의 영토 안에만 지을 수 있습니다`; if (G.cities.some(x => x.tile === t)) return '도시가 있는 칸입니다';
  const old = onTile(c, t); if (old) return `이미 ${BUILDINGS[old].name} 자리입니다. 먼저 없애야 합니다`; const sea = isWater(G.map, t);
  if (BUILDINGS[id].coast) return !sea ? '바다 칸에 지어야 합니다' : neighbors(G.map, t).some(n => !isWater(G.map, n)) ? '' : '땅과 맞닿은 바다 칸에 지어야 합니다'; return sea ? '물 위에는 지을 수 없습니다' : G.map.relief[t] === 2 ? '산에는 지을 수 없습니다' : '';
}
export const sitesOf = (G, c, id) => c.territory.filter(t => !siteProblem(G, c, id, t));
export function bestSite(G, c, id) { // 칸을 고르지 않으면 가깝고 자원이 없는 칸에 짓는다
  const v = t => { const y = tileYield(G.map, t, G.S[c.owner].era); return distance(G.map, t, c.tile) * 2 + y[0] + y[1] + y[2] + (G.map.resource[t] ? 6 : 0); }; return sitesOf(G, c, id).map(t => [v(t), t]).sort((a, b) => a[0] - b[0] || a[1] - b[1])[0]?.[1];
}
const clearSites = c => { for (const k of Object.keys(c.at)) if (!c.b.includes(k) && !c.bq.includes('b:' + k)) delete c.at[k]; }; // 짓지 않기로 한 자리를 비운다
// 짓고 있거나 지을 차례를 기다리는 건물들. k는 지어진 정도(0~1)
export const worksOf = (G, c) => c.bq.length ? c.bq.flatMap((q, i) => { const id = q.slice(2); return q[0] === 'b' && c.at[id] !== undefined ? [{ id, tile: c.at[id], k: i ? 0 : Math.min(1, c.bp / BUILDINGS[id].cost), wait: !!i }] : []; }) : c.work ? [c.work] : [];
// 도시를 둘러 짓고 있는 성벽류
export const ringOf = c => { const id = c.bq[0]?.slice(2); return c.bq[0]?.[0] === 'b' && BUILDINGS[id].core ? { id, k: Math.min(1, c.bp / BUILDINGS[id].cost) } : null; };
const cityById = (G, id) => G.cities.find(c => c.id === id);
export const citiesOf = (G, p) => G.cities.filter(c => c.owner === p);
export const has = (G, p, tech) => !tech || G.S[p].techs.has(tech);
export const atWar = (G, a, b) => a !== b && G.S[a].war.has(b);

// ---------- 경제 ----------
// 도시 유지비: 인구에 비례하는 기본 유지비와, 한 도시에 건물이 많을수록 빠르게 느는 건물 유지비. 둘 다 금으로 낸다
// ---------- 수도 ----------
// capital 표시는 처음 수도에 남아 있어, 빼앗은 쪽에게는 정복의 증거가 된다. 제 나라가 쥐고 있을 때만 수도 노릇을 한다
export const isCap = c => c.capital && c.owner === c.home;
export const capOf = (G, p) => G.cities.find(c => c.owner === p && isCap(c));
export const capLost = (G, p) => !capOf(G, p) && G.cities.some(c => c.owner === p); // 수도를 빼앗겼는지
export const capName = (G, p) => (capOf(G, p) ?? G.cities.find(c => c.capital && c.home === p))?.name ?? G.nations[p].capital;
export const LOST_GOLD = 0.3, MOVE_TIME = 90, MOVE_WAIT = 600; // 수도를 잃으면 줄어드는 금, 천도에 걸리는 시간과 다시 할 때까지의 시간(초)
export function moveProblem(G, p, c) {
  const s = G.S[p]; if (!c || c.owner !== p) return '우리 도시가 아닙니다'; if (isCap(c)) return '이미 수도입니다'; if (s.war.size) return '전쟁 중에는 천도할 수 없습니다'; if (s.move) return '이미 천도하는 중입니다'; if (c.home !== p) return '우리가 세운 도시로만 천도할 수 있습니다';
  const left = Math.ceil((s.moveAt - G.tick) / SEC); return left > 0 ? `${Math.ceil(left / 60)}분 뒤에 다시 천도할 수 있습니다` : '';
}
function moveTick(G) { // 1초에 한 번
  G.S.forEach((s, p) => {
    if (!s.move) return; const c = G.cities.find(c => c.id === s.move.city); if (!s.alive || !c || c.owner !== p || s.war.size) { s.move = null; if (s.alive) say(G, p, s.war.size ? '전쟁이 일어나 천도를 멈췄습니다' : '천도할 도시를 잃었습니다'); return; }
    if (G.tick < s.move.end) return; const old = capOf(G, p); if (old) old.capital = false; c.capital = true; s.move = null; s.moveAt = G.tick + MOVE_WAIT * SEC; for (const x of citiesOf(G, p)) recalc(G, x); G.cityRev++; sayAll(G, `${G.nations[p].name}, ${c.name}(으)로 천도`);
  });
}
export const POP_KEEP = 0.225, B_KEEP = 0.075, buildKeep = n => B_KEEP * n * (n + 1), cityKeep = c => ({ pop: c.pop * POP_KEEP, b: isCap(c) ? 0 : buildKeep(c.b.length), sum: c.pop * POP_KEEP + (isCap(c) ? 0 : buildKeep(c.b.length)) }); // 수도의 건물은 유지비가 없다
export function remod(G, p) { const s = G.S[p], fx = {}; for (const src of [GOVS[s.gov].fx, ...Object.values(s.pol).map(k => POLICIES[k].fx), ...(G.religions[s.r]?.b ?? []).flatMap(k => [BELIEFS[k].fx, BELIEFS[k].bad]), s.feast ? { prod: 0.15, growth: 0.3, cul: 0.15 } : {}, s.rise ? { atk: 0.25, army: 0.2 } : {}, s.tie === 'protect' ? { wall: 0.2 } : {}, [{}, { raid: -0.1, army: -0.15 }, { raid: -0.2, army: -0.3, gold: -0.2 }][tierOf(s.sup)]]) for (const k in src) fx[k] = (fx[k] ?? 0) + src[k]; s.fx = fx; }
const fx = (G, p, k) => 1 + (G.S[p].fx[k] ?? 0);
export const popCap = c => 7 + c.b.reduce((s, b) => s + (BUILDINGS[b].cap ?? 0), 0);
export const foodNeed = pop => 14 + 8 * pop + pop * pop * 0.9;
export function recalc(G, c) {
  const { map } = G, s = G.S[c.owner], y = [2, 2, 1], sum = { food: 0, prod: 0, gold: 0, sci: 0, cul: 0, faith: 0 }, pct = { prod: 0, gold: 0, sci: 0, cul: 0 }; let sea = 0;
  for (const b of c.b) { const B = BUILDINGS[b]; for (const k in sum) sum[k] += B[k] ?? 0; for (const k in pct) pct[k] += (B[k + 'P'] ?? 0) / 100; sea += B.sea ?? 0; }
  const tiles = c.territory.filter(t => t !== c.tile).map(t => { const v = tileYield(map, t, s.era); if (sea && isWater(map, t)) { v[0] += sea; v[2] += sea; } return v; }).sort((a, b) => b[0] * 1.15 + b[1] * 1.1 + b[2] * 0.6 - a[0] * 1.15 - a[1] * 1.1 - a[2] * 0.6);
  for (const v of tiles.slice(0, c.pop)) for (let i = 0; i < 3; i++) y[i] += v[i];
  if (c === G.cities.find(x => x.owner === c.owner)) for (const r of RESOURCES) { const n = r && s.imp[r.key]; if (n) for (let i = 0; i < 3; i++) y[i] += r.yield[i] * n * (n > 0 ? 1.6 : 1); } // 사 온 자원은 으뜸 도시에 들어온다
  const cap = c.capital && c.owner === c.home ? 1 : 0, calm = s.chaos > 0 ? 0.5 : 1, mood = moodOf(c), glad = mood === 0 ? 0.8 : 1, farm = roleFx(c, 'farm'), study = roleFx(c, 'study'), work = (mood === 2 ? 1.1 : glad) * (c.boom > G.tick ? 1.25 : 1) * (c.halt > G.tick ? 0 : 1); // 민심, 도시 역할, 사건
  c.y = {
    food: (y[0] + sum.food + c.pop * 0.25 * Math.min(4, s.era)) * fx(G, c.owner, 'food') * farm - c.pop * 1.7,
    prod: (y[1] + sum.prod + cap * 2 + c.pop * 0.12 * s.era) * (1 + pct.prod) * fx(G, c.owner, 'prod') * calm * work,
    gold: (y[2] + sum.gold + cap * 3 + c.pop * 0.18) * (1 + pct.gold) * fx(G, c.owner, 'gold') * calm * (capLost(G, c.owner) ? 1 - LOST_GOLD : 1) * glad * roleFx(c, 'trade'),
    sci: (sum.sci + cap * 3 + c.pop * 0.7) * (1 + pct.sci) * fx(G, c.owner, 'sci') * calm * study,
    cul: (sum.cul + cap * 1 + c.pop * 0.1) * (1 + pct.cul) * fx(G, c.owner, 'cul') * calm * study,
    faith: (sum.faith + (has(G, c.owner, 'ritual') ? cap : 0) + (c.r >= 0 ? c.pop * 0.05 + (G.religions[c.r].holy === c.id ? 3 : 0) : 0)) * fx(G, c.owner, 'faith') * calm,
  };
}
export const runs = (G, p, c) => c.owner === p || G.S[c.owner].lord === p && G.S[c.owner].tie === 'colony'; // 도시를 부릴 수 있는 국가: 주인과, 식민지를 둔 종주국
// 종주국이 식민지에서 만드는 유닛은 이름표 끝에 그 국가의 번호가 붙는다 (u:종류:국가)
export const itemOf = key => { const [t, id, by] = String(key).split(':'); const table = t === 'u' ? UNITS : t === 'b' ? BUILDINGS : t === 'p' ? PROJECTS : null; return table && Object.hasOwn(table, id) ? { t, id, def: table[id], by: by === undefined ? -1 : +by } : null; };
export const hasResource = (G, p, key) => !key || G.S[p].imp[key] > 0 || G.cities.some(c => (c.owner === p || (G.S[c.owner].lord === p && G.S[c.owner].tie === 'colony')) && c.territory.some(t => RESOURCES[G.map.resource[t]]?.key === key && RESOURCES[G.map.resource[t]].era <= G.S[p].era));
const seaOf = (G, c) => c.territory.filter(t => G.map.terrain[t] === T.COAST || G.map.terrain[t] === T.OCEAN); // 영토 안의 바다 칸
export const portOk = (G, c) => coastal(G, c) || c.b.includes('harbor'); // 배를 만들 수 있는 도시
export const coastal = (G, c) => neighbors(G.map, c.tile).some(t => G.map.terrain[t] === T.COAST);
export function itemCost(G, p, key) {
  const { t, id, def } = itemOf(key), n = citiesOf(G, p).length;
  if (id === 'settler') return Math.round((def.cost + 14 * Math.max(0, n - 1)) * fx(G, p, 'settler'));
  return def.cost;
}
export const itemRate = (G, c, key) => { const { t, id } = itemOf(key); return (c.halt > G.tick ? 0 : Math.max(0.5, c.y.prod)) * RATE * G.speed * roleFx(c, t === 'u' ? 'army' : 'work') * (t === 'u' && id !== 'settler' ? fx(G, c.owner, 'army') : t === 'b' ? fx(G, c.owner, 'build') : 1); };
// 점령지: 빼앗은 상대와 아직 전쟁 중인 도시. 전쟁이 끝나거나 HOLD_TIME초를 지켜 우리 땅이 될 때까지 유닛을 만들 수 없다. 건물은 지을 수 있다
export const held = (G, c) => c.was !== undefined && c.was !== c.owner && G.S[c.was].alive && atWar(G, c.owner, c.was), HOLD_TIME = 180, heldLeft = (G, c) => held(G, c) ? Math.max(0, Math.ceil(HOLD_TIME - (G.tick - (c.took ?? G.tick)) / SEC)) : 0, HELD = '점령지에서는 우리 땅이 될 때까지 유닛을 만들 수 없습니다';
function settleHeld(G) { // 원래 주인이 정해진 시간 안에 되찾지 못한 점령지는 점령한 국가의 땅이 된다. 1초에 한 번
  for (const c of G.cities) { if (!held(G, c)) continue; c.took ??= G.tick; const left = heldLeft(G, c); if (left === 60) say(G, c.was, `${c.name}: 1분 안에 되찾지 못하면 ${G.nations[c.owner].name}의 땅이 됩니다`); if (left) continue; say(G, c.was, `${c.name}: 되찾지 못해 ${G.nations[c.owner].name}의 땅이 됐습니다`); say(G, c.owner, `${c.name}: 이제 우리 땅입니다. 유닛도 만들 수 있습니다`); c.was = undefined; G.cityRev++; }
}

export function buildProblem(G, c, key, p = c.owner) {
  const it = itemOf(key), s = G.S[p]; if (!it) return '만들 수 없습니다'; const { t, id, def } = it; if (def.faith && t === 'u') return '신앙으로 부르는 유닛입니다';
  if (!has(G, p, def.tech)) return `${TECH[def.tech].name} 기술이 필요합니다`;
  if (t === 'u') { if (held(G, c)) return HELD; if (!hasResource(G, p, def.res)) return `${RESOURCES.find(r => r?.key === def.res).name} 자원이 없습니다. 영토에 넣거나 외교로 빌려 오세요`; if (def.dom === 'sea' && !portOk(G, c)) return '바닷가 도시나 항구가 있는 도시에서만 만들 수 있습니다'; if (id === 'settler' && c.pop - c.queue.filter(q => q === key).length < 2) return c.queue.includes(key) ? '인구가 더 늘어야 또 예약할 수 있습니다' : '인구가 2 이상이어야 합니다'; }
  if (t === 'b') { if (c.b.includes(id) || c.bq.includes(key)) return '이미 있습니다'; if (def.coast && !seaOf(G, c).length) return '도시 영토 안에 바다가 있어야 합니다'; if (!def.core && !sitesOf(G, c, id).length) return def.coast ? '영토 안에 땅과 맞닿은 빈 바다 칸이 없습니다' : '영토 안에 빈 칸이 없습니다. 인구를 늘려 땅을 넓히거나 다른 건물을 없애세요'; }
  if (t === 'p') { if (TECHS.some(x => x.era === ERAS.length - 1 && !s.techs.has(x.id))) return '현대 기술을 모두 연구해야 합니다'; if (s.project !== def.step) return s.project > def.step ? '이미 끝낸 계획입니다' : '앞 단계를 먼저 끝내야 합니다'; if (G.cities.some(o => o.owner === p && o.bq.includes(key))) return '이미 진행 중입니다'; }
  return '';
}
export const buyCost = (G, c, l = LINES.u) => c[l.q].length ? Math.ceil(Math.max(0, itemCost(G, c.owner, c[l.q][0]) - c[l.p]) * 3 + 15) : 0;
export const techProblem = (G, p, id) => { const t = Object.hasOwn(TECH, id) ? TECH[id] : null, s = G.S[p]; if (!t) return '없는 기술입니다'; if (s.techs.has(id)) return '이미 연구했습니다'; if (t.era > s.era) return `${ERAS[t.era]} 시대가 되어야 합니다`; const miss = t.req.filter(r => !s.techs.has(r)); return miss.length ? `먼저 필요: ${miss.map(r => TECH[r].name).join(', ')}` : ''; };
// 큰 나라는 기술 비용이 조금씩 비싸지고 도시마다 내는 문화는 줄어, 땅만 넓혀서 다 이기지는 못한다
export const techCost = (G, p, id) => Math.round(TECH_COST[TECH[id].era] * (1 + 0.045 * Math.max(0, citiesOf(G, p).length - 5)));
export const eraProgress = (G, p) => TECHS.filter(t => t.era === G.S[p].era && G.S[p].techs.has(t.id)).length;
export const polProblem = (G, p, def) => has(G, p, def.tech) ? '' : `${ERAS[def.era]} 시대의 ${TECH[def.tech].name} 기술이 필요합니다`;
export const FREE_UNITS = 12; // 유지비가 들지 않는 유닛 수. 싼 유닛부터 뺀다
export const upkeep = (G, p, home = capOf(G, p)?.tile ?? -1) => G.units.filter(u => u.owner === p && UNITS[u.kind].str && !(home >= 0 && u.tile === home && !u.in)).map(u => keep(u.kind)).sort((a, b) => a - b).slice(FREE_UNITS).reduce((a, b) => a + b, 0) * fx(G, p, 'upkeep');
export const power = (G, p) => G.units.reduce((s, u) => u.owner === p ? s + might(u.kind) * health(u) : s, 0) * fx(G, p, 'atk');
export const score = (G, p) => { const s = G.S[p], cs = citiesOf(G, p); return Math.round(cs.length * 6 + cs.reduce((a, c) => a + c.pop, 0) * 2 + s.techs.size * 5 + s.era * 12 + s.cul / 60); };
export const say = (G, p, text) => { if (G.events[p].length < 30) G.events[p].push(text); };
export const sayAll = (G, text) => G.nations.forEach((_, i) => say(G, i, text));

// 이 기술까지 가려면 차례로 연구해야 하는 기술들. 아직 열리지 않은 시대의 기술이면 null
export function techPath(G, p, id) {
  const s = G.S[p], out = []; if (!Object.hasOwn(TECH, id ?? '') || s.techs.has(id) || TECH[id].era > s.era) return null;
  const visit = t => { if (s.techs.has(t) || out.includes(t)) return; TECH[t].req.forEach(visit); out.push(t); }; visit(id); return out;
}
function learn(G, p, id) {
  const s = G.S[p]; s.techs.add(id); say(G, p, `연구 완료: ${TECH[id].name}`); if (s.research === id) s.research = null;
  while (s.era < ERAS.length - 1 && eraProgress(G, p) >= ERA_NEED) { s.era++; G.cityRev++; say(G, p, `${ERAS[s.era]} 시대가 열렸습니다`); const first = G.S.every((o, i) => i === p || o.era < s.era); G.nations.forEach((_, i) => { if (i !== p && G.S[i].met.has(p)) say(G, i, { k: 'era', p, era: s.era, first }); }); }
  if (!s.research && s.goal) { const path = techPath(G, p, s.goal); if (path?.length) s.research = path[0]; if (!path || path.length < 2) s.goal = null; } // 목표로 고른 기술까지 이어서 연구한다
}
export const ringed = (G, c) => { if (G.S[c.owner].war.size === 0) return false; const l = neighbors(G.map, c.tile).filter(t => !isWater(G.map, t) && G.map.relief[t] !== 2); return l.length > 0 && l.every(t => G.at.get(t)?.some(u => clash(G, c.owner, u.owner) && UNITS[u.kind].str && !(u.rout > G.tick))); }; // 걸어올 수 있는 모든 칸이 적으로 막히면 포위된 것이다. 회복과 유닛 생산이 멈춘다
function economy(G, p) { // 1초에 한 번
  const s = G.S[p], cs = citiesOf(G, p); if (!s.alive) return; if (s.chaos > 0) { s.chaos--; if (!s.chaos) say(G, p, '정치 혼란이 끝났습니다'); }
  const k = RATE * G.speed; if (s.feast && !--s.feast) { remod(G, p); say(G, p, '축제가 끝났습니다'); } let gold = 0, sci = 0, cul = 0, faith = 0;
  for (const c of cs) {
    recalc(G, c); gold += c.y.gold - cityKeep(c).sum; sci += c.y.sci; cul += c.y.cul; faith += c.y.faith;
    c.food += c.y.food * k * (c.y.food > 0 ? fx(G, p, 'growth') * (c.role === 'farm' ? 1.2 : 1) : 1);
    if (c.food < 0) { if (c.pop > 1) { c.pop--; c.food = foodNeed(c.pop) * 0.5; } else c.food = 0; }
    else if (c.food >= foodNeed(c.pop)) { if (c.pop < popCap(c)) { c.food = 0; c.pop++; spread(G, c); } else c.food = foodNeed(c.pop); }
    const top = cityMax(c); c.ring = ringed(G, c); if (c.hp < top && !c.ring) { if (G.tick - c.last > 8 * SEC) c.hp = Math.min(top, c.hp + top / 90); else if (!c.broke) c.hp = Math.min(top, c.hp + top / 600); } if (c.broke && c.hp > top * 0.2) { c.broke = false; say(G, p, `${c.name}의 방어를 다시 세웠습니다`); }
  }
  for (const o of s.trade) { const v = 2 + Math.min(s.era, G.S[o].era) * 1.6; gold += v; sci += v * 0.5; }
  const flock = tithe(G, p); gold += flock * 1.2; cul += flock * 0.8;
  cul /= 1 + 0.07 * Math.max(0, cs.length - 6); gold -= upkeep(G, p); const tax = taxOf(s), base = s.base = { gold: Math.max(0, gold * k), sci: sci * k, cul: cul * k, faith: faith * k }, net = {}; for (const q in base) { const due = tax ? base[q] * tax[q] / 100 : 0; net[q] = (s.trib[q] ?? 0) - due; if (due) G.S[s.lord].trib[q] = (G.S[s.lord].trib[q] ?? 0) + due; } s.trib = {}; for (const q in net) s[q] += net[q]; // 속한 국가는 번 것의 일부를 바친다
  s.inc = { gold: gold * k + net.gold + s.gpm / 60, sci: sci * k + net.sci, cul: cul * k + net.cul, faith: faith * k + net.faith }; s.faith += faith * k; s.gold += gold * k; s.cul += cul * k;
  if (s.gold < 0) { s.gold = 0; const u = G.units.filter(x => x.owner === p && UNITS[x.kind].str).sort((a, b) => keep(a.kind) - keep(b.kind))[0]; if (u && gold < 0 && G.tick % (15 * SEC) < SEC) { kill(G, u); say(G, p, `금이 모자라 유지비를 내지 못했습니다. ${UNITS[u.kind].name} 부대가 흩어졌습니다`); } }
  s.sci = Math.min(s.sci + sci * k, s.research ? Infinity : 200 + s.era * 120);
  if (s.research && s.sci >= techCost(G, p, s.research)) { s.sci -= techCost(G, p, s.research); learn(G, p, s.research); }
  for (let o = 0; o < G.nations.length; o++) if (o !== p) { // 호감도는 서서히 움직인다
    const goal = atWar(G, p, o) ? -80 : 10 + (s.ally.has(o) ? 45 : 0) + (s.lord === o ? (s.tie === 'colony' ? 5 : 28) - burden(taxOf(s)) * (s.tie === 'colony' ? 0.8 : 0.55) : G.S[o].lord === p ? 15 : 0) + (s.trade.has(o) ? 45 : 0) + ((G.S[o].fx.rel ?? 0) * 40) + (G.S[o].gov === s.gov && s.gov !== 'tribe' ? 12 : 0) + (s.r < 0 || G.S[o].r < 0 ? 0 : G.S[o].r === s.r ? 15 : s.pol.soc === 'tolerance' || G.S[o].pol.soc === 'tolerance' ? 0 : -10);
    s.rel[o] += Math.sign(goal - s.rel[o]) * Math.min(0.12, Math.abs(goal - s.rel[o]));
  }
}
// 교역로는 국경을 맞댄 국가끼리만 연다. 항해술이 있으면 우리 배가 그 나라 영토에 닿아 있을 때도 열 수 있다
export const bordering = (G, a, b) => G.cities.some(c => c.owner === a && c.territory.some(t => G.owner[t] === a && neighbors(G.map, t).some(n => G.owner[n] === b)));
export const docked = (G, a, b) => has(G, a, 'sailing') && G.units.some(u => u.owner === a && u.hp > 0 && UNITS[u.kind].dom === 'sea' && within(G.map, u.tile, 1).some(t => G.owner[t] === b));
export const routeProblem = (G, a, b) => bordering(G, a, b) || docked(G, a, b) || docked(G, b, a) ? '' : has(G, a, 'sailing') ? '국경을 맞대고 있지 않습니다. 우리 배를 그 나라 영토에 붙이면 교역로를 열 수 있습니다' : '국경을 맞댄 국가끼리만 교역로를 열 수 있습니다. 항해술을 연구하면 배로도 이을 수 있습니다';
export const routeIncome = (G, a, b) => (2 + Math.min(G.S[a].era, G.S[b].era) * 1.6) * RATE * G.speed * 60; // 교역로 하나가 1분에 버는 금. 과학은 그 절반
export const popOf = (G, p) => G.guest && G.S[p].popn !== undefined ? G.S[p].popn : G.cities.reduce((a, c) => a + (c.owner === p ? c.pop : 0), 0); // 참가자는 못 본 도시를 모르므로 방장이 준 값을 쓴다
export const tradeSlots = (G, p) => 1 + Math.ceil(G.S[p].era / 2); // 시대가 오르면 교역 상대를 늘릴 수 있다
export const cityMax = c => 260 + c.b.reduce((s, b) => s + (BUILDINGS[b].wall ?? 0) * 4, 0);
const TOWN = [5, 9, 21, 38, 52, 66, 82, 125]; // 시대마다 그 시대 보병과 비슷한 도시의 힘
export const cityStr = (G, c) => (TOWN[G.S[c.owner].era] + c.pop * 0.5 + (c.capital ? 4 : 0) + c.b.reduce((s, b) => s + (BUILDINGS[b].wall ?? 0), 0)) * fx(G, c.owner, 'wall');
// ---------- 도시 자동 생산 ----------
// c.auto = { units: 켜짐, kinds: 자동으로 만들 유닛, n: 유닛마다 만든 수 }
export const autoOf = c => c.auto ?? { units: false, kinds: [], n: {} };
export const latest = (G, p, kind) => { for (let up = UNITS[kind].up; up && has(G, p, UNITS[up].tech) && hasResource(G, p, UNITS[up].res); up = UNITS[kind].up) kind = up; return kind; }; // 더 좋은 유닛이 나오면 그것으로 바꿔 만든다
export const broke = (G, p) => G.S[p].gold < 15 && G.S[p].inc.gold < 0; // 금이 바닥나면 유닛 자동 생산을 쉰다
function autopilot(G, c) { // 만드는 것 하나와 다음 것 하나까지 채운다. 손으로 고른 것이 먼저 끝난 뒤에 이어진다
  const a = c.auto, p = c.owner; if (!a?.units) return;
  while (c.queue.length < 2 && !broke(G, p)) {
    a.kinds = [...new Set(a.kinds.map(k => latest(G, p, k)))]; const unit = a.kinds.filter(k => !buildProblem(G, c, 'u:' + k)).sort((x, y) => (a.n[x] ?? 0) - (a.n[y] ?? 0))[0] ?? null; // 덜 만든 것부터 만들면 1대 1이 된다
    if (!unit) return; a.n[unit] = (a.n[unit] ?? 0) + 1; c.queue.push('u:' + unit);
  }
}
function campNear(G, p, kind, tile) { // 식민지 도시 곁에서 우리 유닛이 설 빈칸
  const l = t => G.at.get(t) ?? []; return within(G.map, tile, 3).filter(t => t !== tile && canEnter(G, p, kind, t) && !G.cityAt.get(t) && l(t).every(u => u.owner === p && u.kind === kind) && l(t).length < packOf(kind)).sort((a, b) => distance(G.map, a, tile) - distance(G.map, b, tile))[0] ?? tile;
}
function finish(G, c, key) {
  const { t, id, def, by } = itemOf(key), p = by >= 0 && G.S[by].alive && runs(G, by, c) ? by : c.owner, guest = p !== c.owner;
  if (t === 'u') {
    const want = UNITS[id].dom === 'sea'; let spot = !want ? c.tile : (coastal(G, c) ? neighbors(G.map, c.tile) : seaOf(G, c).sort((a, b) => distance(G.map, a, c.tile) - distance(G.map, b, c.tile))).filter(n => G.map.terrain[n] === T.COAST).filter(n => !hostileAt(G, p, n)).sort((a, b) => (G.at.get(a)?.length ?? 0) - (G.at.get(b)?.length ?? 0))[0] ?? c.tile;
    if (guest && !want) spot = campNear(G, p, id, c.tile);
    if (id === 'settler') { c.pop = Math.max(1, c.pop - 1); } const u = addUnit(G, id, p, spot), at = c.rally >= 0 && !guest ? c.rally : fighter(id) ? G.S[p].rally : -1; if (at >= 0 && at !== spot) order(G, u, at); // 도시의 집결지, 없으면 나라 전체의 집결지로 간다
  } else if (t === 'b') { c.b.push(id); recalc(G, c); G.cityRev++; }
  else { G.S[p].project++; sayAll(G, `${G.nations[p].name}: ${def.name} 성공`); if (G.S[p].project >= Object.keys(PROJECTS).length) win(G, p, 'science'); }
  if (!(t === 'u' && c.auto?.units && c.auto.kinds.includes(id))) { say(G, p, `${c.name}: ${def.name} 완성`); if (guest) say(G, c.owner, `${c.name}: ${G.nations[p].name}의 ${def.name} 완성`); }
}
export function win(G, p, how) { if (!G.over) { G.over = { p, how }; G.nations.forEach((_, i) => { G.knownRev[i]++; }); } }

// ---------- 이동 ----------
export const fighter = kind => UNITS[kind].str > 0 && kind !== 'scout' && !UNITS[kind].dom; // 땅에서 싸우는 유닛
export function foundProblem(G, player, tile) {
  if (isWater(G.map, tile) || G.map.relief[tile] === 2) return '이곳에는 도시를 세울 수 없습니다';
  if (G.owner[tile] >= 0 && G.owner[tile] !== player) return '다른 국가의 영토입니다';
  if (G.cities.some(c => distance(G.map, c.tile, tile) < CITY_GAP)) return `다른 도시와 ${CITY_GAP}칸 이상 떨어져야 합니다`;
  return '';
}
export function canEnter(G, p, kind, t) { // 지형만 본다. 육군은 배에 타야만 바다를 건넌다
  const { map } = G, dom = UNITS[kind].dom, s = G.S[p]; if (dom === 'air') return true; const terr = map.terrain[t];
  if (dom === 'sea') return terr === T.COAST || (terr === T.OCEAN && s.techs.has('navigation'));
  return terr > T.LAKE && map.relief[t] !== 2;
}
export const foreignCity = (G, p, t) => { const c = G.cityAt?.get(t); return c && c.owner !== p ? c : null; };
export function moveCost(G, kind, a, b) {
  const { map } = G; if (UNITS[kind].dom) return 1;
  return 1 + (map.relief[b] === 1 ? 0.7 : 0) + (map.feature[b] ? 0.6 : 0) + (map.rivers.has(edgeKey(a, b)) ? 0.8 : 0);
}
function push(h, item) { let i = h.push(item) - 1; while (i) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; [h[p], h[i]] = [h[i], h[p]]; i = p; } }
function pop(h) {
  const top = h[0], last = h.pop(); if (!h.length) return top; h[0] = last;
  for (let i = 0; ;) { let k = i * 2 + 1; if (k >= h.length) break; if (k + 1 < h.length && h[k + 1][0] < h[k][0]) k++; if (h[i][0] <= h[k][0]) break; [h[k], h[i]] = [h[i], h[k]]; i = k; }
  return top;
}
// 아직 가 보지 않은 타일은 지날 수 있다고 보고 길을 찾는다. 그래야 길찾기로 안개 속 지형이 새지 않는다.
let costBuf = new Float32Array(0), prevBuf = new Int32Array(0);
export function findPath(G, owner, kind, from, to) {
  const { map } = G, fog = G.fog[owner], n = fog.length; if (from === to || (fog[to] && !canEnter(G, owner, kind, to))) return [];
  if (costBuf.length !== n) { costBuf = new Float32Array(n); prevBuf = new Int32Array(n); } const cost = costBuf.fill(Infinity), prev = prevBuf, open = [], shut = fenced(kind) ? G.nations.map((_, o) => !mayPass(G, owner, o)) : null, bars = t => shut !== null && G.owner[t] >= 0 && shut[G.owner[t]], fights = UNITS[kind].str > 0 && kind !== 'scout'; cost[from] = 0; push(open, [0, from, 0]);
  while (open.length) {
    const [, cur, at] = pop(open);
    if (cur === to) { const path = []; for (let t = to; t !== from; t = prev[t]) path.push(t); return path.reverse(); }
    if (at > cost[cur] + 1e-4) continue;
    for (const t of neighbors(map, cur)) {
      if (fog[t] && (!canEnter(G, owner, kind, t) || bars(t) && G.owner[t] !== G.owner[cur] || (t !== to && UNITS[kind].dom !== 'air' && G.known[owner].has(foreignCity(G, owner, t)?.id)))) continue;
      const own = fights && t !== to && !G.cityAt?.has(t) ? G.at?.get(t) : null, c = cost[cur] + (fog[t] ? moveCost(G, kind, cur, t) : 1.3) + (own?.some(u => u.owner === owner && u.kind !== kind && UNITS[u.kind].str > 0 && u.kind !== 'scout' && !u.path.length) ? 3 : 0); // 다른 종류의 우리 부대가 서 있는 칸은 되도록 돌아간다
      if (c < cost[t] - 1e-5) { cost[t] = c; prev[t] = cur; push(open, [c + distance(map, t, to) * 0.9, t, c]); }
    }
  }
  return [];
}
export function indexUnits(G) { const m = G.at; m.clear(); for (const u of G.units) { if (u.in) continue; const l = m.get(u.tile); if (l) l.push(u); else m.set(u.tile, [u]); } G.cityAt = new Map(G.cities.map(c => [c.tile, c])); }
export function hostileAt(G, p, t) { const c = G.cityAt.get(t); if (c && clash(G, p, c.owner)) return c; const l = G.at.get(t); return l ? l.find(u => u.hp > 0 && clash(G, p, u.owner)) : undefined; }

// ---------- 명령: 모든 조작은 여기로 들어온다. 빈 글이면 성공 ----------
export function command(G, p, cmd) {
  const s = G.S[p]; if (!cmd || typeof cmd !== 'object') return '잘못된 명령입니다'; if (G.over) return '게임이 끝났습니다'; if (!s?.alive) return '멸망한 국가입니다';
  const mine = id => { const u = G.units.find(x => x.id === id); return u && u.owner === p ? u : null; }, other = o => Number.isInteger(o) && o !== p && G.S[o]?.alive && s.met.has(o);
  switch (cmd.t) {
    case 'move': {
      const list = (Array.isArray(cmd.units) ? cmd.units.slice(0, 60) : [cmd.unit]).map(mine).filter(u => u && !u.in); if (!list.length) return '움직일 수 있는 내 유닛이 아닙니다';
      if (!Number.isInteger(cmd.to) || cmd.to < 0 || cmd.to >= G.map.terrain.length) return '그곳으로는 갈 수 없습니다';
      for (const u of list) steer(G, u);
      const flock = list.every(u => u.kind === 'missionary') && G.cities.find(c => c.tile === cmd.to && G.known[p].has(c.id)); if (flock && (flock.owner !== p || list.some(u => (flock.f[u.r] ?? 0) < 90))) { const why = list.map(u => preach(G, u, flock)); return why.includes('') ? '' : why[0]; }
      for (const u of list) { u.mission = 0; u.hunt = 0; if (fighter(u.kind)) u.hand = true; } const wild = foreignCity(G, p, cmd.to); if (wild && isRebel(G, wild.owner) && G.known[p].has(wild.id) && list.some(u => UNITS[u.kind].str)) engage(G, p, wild.owner); const wet = isWater(G.map, cmd.to) && G.fog[p][cmd.to], decks = wet ? G.units.filter(u => u.owner === p && UNITS[u.kind].hold && u.tile === cmd.to && !list.includes(u) && room(G, u) > 0) : [], foot = list.filter(rider);
      if (decks.length && foot.length) { const why = boardAll(G, foot, decks), rest = list.filter(u => !foot.includes(u)); for (const u of rest) order(G, u, cmd.to); return rest.length ? '' : why; } // 우리 배를 누르면 그 배에 탄다
      const c = foreignCity(G, p, cmd.to); if (c && G.known[p].has(c.id) && !clash(G, p, c.owner)) { // 선교사를 태운 배는 평화로운 도시 옆에도 선교사만 내려 준다
        const arks = list.filter(u => UNITS[u.kind].hold && cargo(G, u).some(x => x.kind === 'missionary')); if (arks.length) { const why = arks.map(s => land(G, s, cmd.to)); return why.includes('') ? '' : why[0]; } const wait = prepLeft(G, p, c.owner); return wait ? `준비 시간이 ${wait}초 남았습니다. 그 뒤에 공격할 수 있습니다` : '전쟁 중이 아닌 국가의 도시에는 들어갈 수 없습니다'; }
      if (G.fog[p][cmd.to] && list.every(u => closed(G, u, cmd.to))) { const o = G.owner[cmd.to], wait = prepLeft(G, p, o); return wait ? `준비 시간이 ${wait}초 남았습니다. 그 뒤에 들어갈 수 있습니다` : `${G.nations[o].name}의 국경이 닫혀 있습니다. 전쟁 중이거나 통행을 허락받아야 들어갈 수 있습니다`; }
      const full = wet || !G.fog[p][cmd.to] ? [] : list.filter(u => UNITS[u.kind].hold && cargo(G, u).length); if (full.length) { let why = '', ok = 0; for (const s of full) { const w = land(G, s, cmd.to); if (w) why = w; else ok++; } const rest = list.filter(u => !full.includes(u)); return rest.length && command(G, p, { t: 'move', units: rest.map(u => u.id), to: cmd.to }) === '' || ok ? '' : why; } // 유닛을 태운 배에게 땅을 가리키면 가서 내린다
      const ok = send(G, list, cmd.to);
      return ok ? '' : G.map.relief[cmd.to] !== 2 && list.some(u => !UNITS[u.kind].dom) ? '걸어서는 갈 수 없는 곳입니다. 바다는 갤리선, 범선, 전함에 타야 건널 수 있습니다' : '그곳으로는 갈 수 없습니다';
    }
    case 'gather': { // 싸우는 유닛을 한 칸에 모두 모은다. keep이면 새로 만드는 유닛도 그리로 간다
      if (cmd.to === -1) { s.rally = -1; return ''; } if (!Number.isInteger(cmd.to) || cmd.to < 0 || cmd.to >= G.map.terrain.length) return '그곳에는 모을 수 없습니다'; if (G.fog[p][cmd.to] && !canEnter(G, p, 'warrior', cmd.to)) return '그곳에는 모을 수 없습니다'; const c = foreignCity(G, p, cmd.to); if (c && G.known[p].has(c.id)) return '다른 국가의 도시에는 모을 수 없습니다';
      const list = Array.isArray(cmd.units) ? cmd.units.slice(0, 200).map(mine).filter(u => u && !UNITS[u.kind].dom) : G.units.filter(u => u.owner === p && !u.in && fighter(u.kind)); if (cmd.keep) s.rally = cmd.to; for (const u of list) { u.mission = 0; u.hunt = 0; } const ok = list.length ? send(G, list, cmd.to) : 0; return ok || cmd.keep ? '' : '모을 유닛이 없습니다';
    }
    case 'auto': { // 자동 생산 켜고 끄기: what = units | builds, 또는 kind = 자동으로 만들 유닛
      const c = cityById(G, cmd.city); if (!c || c.owner !== p) return '내 도시가 아닙니다'; const a = c.auto ??= structuredClone(autoOf(c)), on = cmd.on === true;
      if (cmd.kind !== undefined) { if (!Object.hasOwn(UNITS, cmd.kind) || UNITS[cmd.kind].faith) return '자동으로 만들 수 없는 유닛입니다'; if (on && !has(G, p, UNITS[cmd.kind].tech)) return '아직 만들 수 없는 유닛입니다'; a.kinds = a.kinds.filter(k => k !== cmd.kind); if (on) { a.kinds.push(cmd.kind); a.units = true; } a.n = {}; for (const q of c.queue) if (q[0] === 'u') a.n[q.slice(2)] = (a.n[q.slice(2)] ?? 0) + 1; if (!a.kinds.length) a.units = false; }
      else if (cmd.what === 'units') a.units = on; else return '잘못된 명령입니다'; autopilot(G, c); return '';
    }
    case 'rally': { // 도시마다 따로 정하는 집결지
      const c = cityById(G, cmd.city); if (!c || c.owner !== p) return '내 도시가 아닙니다'; if (cmd.to === -1) { c.rally = -1; return ''; } if (!Number.isInteger(cmd.to) || cmd.to < 0 || cmd.to >= G.map.terrain.length || G.fog[p][cmd.to] && G.map.relief[cmd.to] === 2) return '그곳에는 모을 수 없습니다';
      const o = foreignCity(G, p, cmd.to); if (o && G.known[p].has(o.id)) return '다른 국가의 도시에는 모을 수 없습니다'; c.rally = cmd.to === c.tile ? -1 : cmd.to; return '';
    }
    case 'split': { const list = (Array.isArray(cmd.units) ? cmd.units.slice(0, 200) : []).map(mine).filter(u => u && fighter(u.kind)); return list.length ? split(G, list) : '나눌 유닛이 없습니다'; }
    case 'stop': { for (const id of (Array.isArray(cmd.units) ? cmd.units.slice(0, 60) : [])) { const u = mine(id); if (u) { steer(G, u); u.mission = 0; u.hunt = 0; u.board = 0; u.drop = undefined; u.g = 0; u.plan = null; } if (u) u.path = u.progress > 0 ? u.path.slice(0, 1) : []; } return ''; }
    case 'found': {
      const u = mine(cmd.unit); if (!u) return '내 유닛이 아닙니다'; if (u.kind !== 'settler') return '개척자만 도시를 세울 수 있습니다'; if (u.progress > 0) return '멈춘 뒤에 세울 수 있습니다';
      const why = foundProblem(G, p, u.tile); if (why) return why; const names = new Set(G.cities.map(c => c.name)); let name; do name = makeCityName(G.rng); while (names.has(name));
      G.units.splice(G.units.indexOf(u), 1); addCity(G, p, u.tile, name); indexUnits(G); G.nations.forEach((_, i) => updateFog(G, i)); return '';
    }
    case 'build': { const c = cityById(G, cmd.city), it = itemOf(cmd.item), mine = c?.owner === p; if (!c || !runs(G, p, c)) return '내 도시가 아닙니다'; if (!it) return '만들 수 없습니다'; if (!mine && it.t === 'p') return '과학 계획은 우리 도시에서만 할 수 있습니다'; const key = `${it.t}:${it.id}${!mine && it.t === 'u' ? ':' + p : ''}`; const line = c[lineOf(key).q]; if (line.length >= MAX_QUEUE) return `예약은 ${MAX_QUEUE}개까지입니다`; const why = buildProblem(G, c, key, p); if (why) return why; if (it.t === 'b' && !it.def.core) { const { id } = it, at = cmd.at ?? bestSite(G, c, id), no = siteProblem(G, c, id, at); if (no) return no; c.at[id] = at; } if (mine) line.push(key); else { line.splice(Math.min(1, line.length), 0, key); say(G, c.owner, `${G.nations[p].name}에서 ${c.name}에 ${it.def.name} 생산을 맡겼습니다`); } return ''; }
    case 'cancel': { const c = cityById(G, cmd.city); if (!c || !runs(G, p, c)) return '내 도시가 아닙니다'; const l = cmd.line === 'b' ? LINES.b : LINES.u; if (!Number.isInteger(cmd.at) || cmd.at < 0 || cmd.at >= c[l.q].length) return '취소할 것이 없습니다'; c[l.q].splice(cmd.at, 1); clearSites(c); if (!cmd.at) c[l.p] = 0; return ''; }
    case 'buy': { const c = cityById(G, cmd.city); if (!c || !runs(G, p, c)) return '내 도시가 아닙니다'; const l = cmd.line === 'b' ? LINES.b : LINES.u; if (!c[l.q].length) return '먼저 만들 것을 고르세요'; if (itemOf(c[l.q][0]).t === 'p') return '과학 계획은 금으로 살 수 없습니다'; const g = buyCost(G, c, l); if (s.gold < g) return `금이 ${Math.ceil(g - s.gold)} 모자랍니다`; s.gold -= g; c[l.p] = 1e9; return ''; }
    case 'research': { const why = techProblem(G, p, cmd.tech); if (!why) { s.research = cmd.tech; s.goal = null; return ''; } const path = techPath(G, p, cmd.tech); if (!path) return why; s.research = path[0]; s.goal = cmd.tech; return ''; }
    case 'gov': { if (!Object.hasOwn(GOVS, cmd.id)) return '없는 제도입니다'; if (s.gov === cmd.id) return '이미 이 제도입니다'; if (s.chaos > 0) return '정치 혼란이 끝난 뒤에 바꿀 수 있습니다'; const why = polProblem(G, p, GOVS[cmd.id]); if (why) return why; s.gov = cmd.id; s.chaos = CHAOS; remod(G, p); G.nations.forEach((_, i) => { if (i !== p && G.S[i].met.has(p)) say(G, i, `${G.nations[p].name}: ${GOVS[cmd.id].name} 채택`); }); return ''; }
    case 'policy': { if (!Object.hasOwn(POLICIES, cmd.id)) return '없는 정책입니다'; const d = POLICIES[cmd.id]; if (s.pol[d.kind] === cmd.id) return '이미 시행 중입니다'; const why = polProblem(G, p, d); if (why) return why; const g = 15 + s.era * 25; if (s.gold < g) return `정책을 바꾸려면 금 ${g}이 필요합니다`; s.gold -= g; s.pol[d.kind] = cmd.id; remod(G, p); return ''; }
    case 'giveup': giveUp(G, p); return '';
    case 'capital': { const c = cityById(G, cmd.city), why = moveProblem(G, p, c); if (why) return why; s.move = { city: c.id, end: G.tick + MOVE_TIME * SEC }; say(G, p, `${c.name}(으)로 천도를 시작했습니다. ${MOVE_TIME}초 걸립니다`); return ''; }
    case 'staycap': { if (!s.move) return '천도하는 중이 아닙니다'; s.move = null; return ''; }
    case 'raze': { const c = cityById(G, cmd.city); if (!c || !runs(G, p, c)) return '내 도시가 아닙니다'; if (!c.b.includes(cmd.id)) return '없는 건물입니다'; if (held(G, c)) return '점령지의 건물은 우리 땅이 된 뒤에 없앨 수 있습니다'; c.b = c.b.filter(b => b !== cmd.id); clearSites(c); c.hp = Math.min(c.hp, cityMax(c)); recalc(G, c); G.cityRev++; return ''; }
    case 'speech': return speech(G, p);
    case 'corps': return corpsCommand(G, p, cmd);
    case 'soothe': case 'role': case 'event': return homeCommand(G, p, cmd);
    case 'pass': { const o = cmd.to; if (!other(o) || isRebel(G, o)) return '만난 적 있는 국가에만 할 수 있습니다'; if (cmd.on) { if (atWar(G, p, o)) return '전쟁 중인 국가에는 허락할 수 없습니다'; s.pass.add(o); say(G, o, `${G.nations[p].name}에서 우리 군대의 통행을 허락했습니다`); } else if (s.pass.delete(o)) say(G, o, `${G.nations[p].name}에서 통행 허락을 거두었습니다`); return ''; }
    case 'ping': return ping(G, p, cmd);
    case 'offer': case 'answer': case 'quitdeal': case 'trade': case 'peace': case 'war': case 'plead': case 'pleano': case 'breakally': case 'release': case 'colonize': case 'tax': case 'volunteer': case 'vow': case 'independ': case 'restore': case 'agitate': case 'stir': return diplomacyCommand(G, p, cmd, other);
    case 'upgrade': { const u = mine(cmd.unit); if (!u) return '내 유닛이 아닙니다'; const why = upgradeProblem(G, u); if (why) return why; s.gold -= upgradeCost(u); const left = health(u); u.kind = UNITS[u.kind].up; u.hp = left * maxHp(u.kind); return ''; }
    case 'religion': case 'ban': case 'creed': case 'reform': case 'missionary': case 'feast': { const why = religionCommand(G, p, cmd); if (!why && cmd.t === 'missionary') G.units.at(-1).hand = true; return why; } // 직접 부른 선교사는 자동으로 움직이지 않는다
    case 'pray': return prayCommand(G, p, cmd);
    case 'board': { // 고른 육군을 가까운 우리 배에 태운다
      const list = (Array.isArray(cmd.units) ? cmd.units.slice(0, 200) : []).map(mine).filter(u => u && rider(u)); if (!list.length) return '태울 수 있는 유닛이 없습니다'; for (const u of list) steer(G, u);
      const near = G.units.filter(u => u.owner === p && UNITS[u.kind].hold && room(G, u) > 0 && distance(G.map, u.tile, list[0].tile) <= 8).sort((a, b) => distance(G.map, a.tile, list[0].tile) - distance(G.map, b.tile, list[0].tile)); return near.length ? boardAll(G, list, near) : '가까운 곳에 자리가 있는 배가 없습니다';
    }
    case 'load': { // 고른 배가 둘레의 육군을 태운다
      const ships = (Array.isArray(cmd.units) ? cmd.units.slice(0, 60) : []).map(mine).filter(u => u && UNITS[u.kind].hold); if (!ships.length) return '배를 고르세요'; for (const u of ships) steer(G, u);
      const list = G.units.filter(u => u.owner === p && rider(u) && (fighter(u.kind) || u.kind === 'missionary') && !u.board && ships.some(s => distance(G.map, s.tile, u.tile) <= 5)); return list.length ? boardAll(G, list, ships) : '다섯 칸 안에 태울 육군이나 선교사가 없습니다';
    }
    case 'unload': { let why = '배를 고르세요', ok = 0; for (const s of (Array.isArray(cmd.units) ? cmd.units.slice(0, 60) : []).map(mine)) if (s && UNITS[s.kind].hold) { steer(G, s); const w = s.progress > 0 ? '배가 멈춘 뒤에 내릴 수 있습니다' : unload(G, s); if (w) why = w; else ok++; } return ok ? '' : why; }
    case 'disband': { const list = (Array.isArray(cmd.units) ? cmd.units.slice(0, 200) : [cmd.unit]).map(mine).filter(Boolean); if (!list.length) return '내 유닛이 아닙니다'; for (const u of list) if (u.hp > 0) kill(G, u); return ''; }
  }
  return '잘못된 명령입니다';
}
const steer = (G, u) => { if (u.kind === 'missionary') u.hand = true; else if (UNITS[u.kind].hold) { u.led = G.tick; u.base = undefined; } }; // 직접 움직인 선교사와 배는 자동 전도가 건드리지 않는다
export const upgradeCost = u => Math.round((UNITS[UNITS[u.kind].up].cost - UNITS[u.kind].cost) * 1.1 + 10);
export function upgradeProblem(G, u) { const up = UNITS[u.kind].up, s = G.S[u.owner]; if (!up) return '더 개량할 수 없습니다'; if (!has(G, u.owner, UNITS[up].tech)) return `${TECH[UNITS[up].tech].name} 기술이 필요합니다`; if (G.owner[u.tile] !== u.owner) return '내 영토 안에서만 개량할 수 있습니다'; if (!hasResource(G, u.owner, UNITS[up].res)) return `${RESOURCES.find(r => r?.key === UNITS[up].res).name} 자원이 필요합니다`; if (s.gold < upgradeCost(u)) return `금 ${upgradeCost(u)}이 필요합니다`; return ''; }
// ---------- 핑: 동맹국, 종주국, 보호국, 식민지에게 지도의 한 곳을 가리켜 보인다 ----------
export const PINGS = { atk: ['여기를 공격', '⚔️'], def: ['여기를 지켜 줘', '🛡️'], go: ['여기로 모여', '🚩'], warn: ['조심', '⚠️'] };
export const friendsOf = (G, p) => { const s = G.S[p]; return G.S.map((_, i) => i).filter(i => i !== p && G.S[i].alive && (s.ally.has(i) || s.lord === i || G.S[i].lord === p)); };
function ping(G, p, cmd) {
  const s = G.S[p], { to, kind } = cmd, list = friendsOf(G, p); if (!Object.hasOwn(PINGS, kind) || !Number.isInteger(to) || to < 0 || to >= G.map.terrain.length) return '잘못된 핑입니다';
  if (!list.length) return '동맹국이나 종주국, 보호국, 식민지가 있어야 핑을 보낼 수 있습니다'; if (G.tick - s.pinged < SEC) return '핑은 1초에 한 번만 보낼 수 있습니다';
  s.pinged = G.tick; G.pings = [...(G.pings ?? []).filter(x => x.at > G.tick - 180 * SEC), { p, to, kind, at: G.tick }].slice(-40); for (const i of [p, ...list]) say(G, i, { k: 'ping', p, to, kind }); return '';
}
// ---------- 배에 태우고 내리기 ----------
// u.in = 타고 있는 배의 번호, u.board = 타러 가는 배, u.drop = 배가 유닛을 내릴 칸. 탄 유닛은 배와 함께 움직이고 싸우지 않는다
export const cargo = (G, ship) => G.units.filter(u => u.in === ship.id), room = (G, ship) => (UNITS[ship.kind].hold ?? 0) - cargo(G, ship).length;
export const rider = u => !UNITS[u.kind].dom && !u.in; // 태울 수 있는 유닛
const shoreOf = (G, p, ship) => neighbors(G.map, ship.tile).filter(t => canEnter(G, p, 'warrior', t) && (mayPass(G, p, G.owner[t]) || !cargo(G, ship).some(u => fenced(u.kind))) && !foreignCity(G, p, t) && !hostileAt(G, p, t));
function embark(G, u, ship) { u.in = ship.id; u.board = 0; u.g = 0; u.plan = null; u.mission = 0; u.path = []; u.progress = 0; u.tile = ship.tile; }
export function approach(G, u, ship) { // 배 옆까지 걸어가서 탄다
  if (distance(G.map, u.tile, ship.tile) <= 1) { embark(G, u, ship); return true; }
  for (const t of [...shoreOf(G, u.owner, ship), ship.tile].sort((a, b) => distance(G.map, a, u.tile) - distance(G.map, b, u.tile))) if (order(G, u, t)) { u.mission = 0; u.board = ship.id; return true; } return false;
}
function boardAll(G, list, ships) { // 가까운 유닛부터 자리가 있는 배에 나눠 태운다
  let ok = 0; const left = new Set(list.filter(rider)); if (!left.size) return '태울 수 있는 유닛이 없습니다'; if (!ships.some(s => room(G, s) > 0)) return '배에 자리가 없습니다';
  for (const s of ships) { let n = room(G, s); for (const u of [...left].sort((a, b) => distance(G.map, a.tile, s.tile) - distance(G.map, b.tile, s.tile))) { if (n < 1) break; if (approach(G, u, s)) { n--; ok++; left.delete(u); } } }
  return ok ? '' : '배를 육지 옆에 대야 탈 수 있습니다';
}
function unload(G, ship, to = -1) { // 배에서 내려 to로 간다. to가 없으면 옆 땅에 나눠 선다
  const p = ship.owner, city = to >= 0 ? foreignCity(G, p, to) : null, calm = city && !clash(G, p, city.owner), l = cargo(G, ship).filter(u => !calm || u.kind === 'missionary'), shore = shoreOf(G, p, ship); let ok = 0; if (!l.length) return '태운 유닛이 없습니다'; if (!shore.length) return '배를 육지 옆에 대야 내릴 수 있습니다';
  if (to >= 0) shore.sort((a, b) => distance(G.map, a, to) - distance(G.map, b, to));
  for (const u of l.sort((a, b) => a.kind.localeCompare(b.kind))) { u.in = 0; u.tile = shore[Math.floor(ok++ / 10) % shore.length]; u.path = []; u.progress = 0; } indexUnits(G); const monks = city ? l.filter(u => u.kind === 'missionary') : [], rest = l.filter(u => !monks.includes(u)); for (const u of monks) preach(G, u, city); if (to >= 0 && rest.length) send(G, rest, to); settle(G); return '';
}
export function land(G, ship, to) { // 내릴 곳에서 가장 가까운 바다로 가서 내린다
  const { map } = G, p = ship.owner, shores = within(map, to, 8).filter(t => isWater(map, t) && G.fog[p][t] && canEnter(G, p, ship.kind, t) && neighbors(map, t).some(n => G.fog[p][n] && canEnter(G, p, 'warrior', n) && !foreignCity(G, p, n))).sort((a, b) => distance(map, a, to) - distance(map, b, to) || distance(map, a, ship.tile) - distance(map, b, ship.tile));
  if (shores[0] !== undefined && !ship.progress && distance(map, ship.tile, to) <= distance(map, shores[0], to) && shoreOf(G, p, ship).length) return unload(G, ship, to);
  for (const t of shores.slice(0, 6)) if (order(G, ship, t)) { ship.drop = to; return ''; } return '그 근처에는 배를 댈 바다가 없습니다';
}
function ferry(G) { // 타러 가는 유닛과 내리러 가는 배를 돌본다
  for (const u of G.units.slice()) {
    if (u.board) { const s = G.units.find(x => x.id === u.board); if (!s || s.owner !== u.owner || room(G, s) < 1) { u.board = 0; u.path = u.path.slice(0, u.progress ? 1 : 0); } else if (distance(G.map, u.tile, s.tile) <= 1) embark(G, u, s); else if (!u.path.length && !approach(G, u, s)) { u.board = 0; say(G, u.owner, '배에 닿을 수 없습니다. 배를 육지 옆에 대 주세요'); } }
    if (u.drop !== undefined && !u.path.length) { const to = u.drop; u.drop = undefined; const why = u.tile === u.goal ? unload(G, u, to) : ''; if (why) say(G, u.owner, why); }
  }
}
export function order(G, u, to) {
  if (u.in) return false; u.board = 0; u.drop = undefined; u.g = 0; u.plan = null;
  // 이동 중이면 지금 가던 칸까지는 마저 간 뒤 새 길로 간다
  const moving = u.progress > 0 && u.path.length, from = moving ? u.path[0] : u.tile, path = findPath(G, u.owner, u.kind, from, to); if (!path.length && from !== to) return false;
  u.path = moving ? [from, ...path] : path; u.goal = to; return true;
}

// ---------- 전투 ----------
export function kill(G, u) { if (UNITS[u.kind].hold) for (const x of cargo(G, u)) kill(G, x); u.hp = 0; // 배가 가라앉으면 탄 유닛도 잃는다
  const i = G.units.indexOf(u); if (i >= 0) G.units.splice(i, 1); const l = G.at.get(u.tile), k = l ? l.indexOf(u) : -1; if (k >= 0) l.splice(k, 1); }
export function defense(G, u) {
  const d = UNITS[u.kind], { map } = G; let v = (d.str || 2) * (d.range ? 0.65 : 1) * fx(G, u.owner, 'atk');
  if (!d.dom) v *= 1 + (map.relief[u.tile] === 1 ? 0.25 : 0) + (map.feature[u.tile] ? 0.2 : 0) + (!u.path.length ? 0.1 : 0); return v;
}
export const shotOf = d => d.range ? (d.tech && TECH[d.tech].era >= 4 ? 2 : 1) : TECH[d.tech]?.era >= 4 ? 3 : 0; // 공격 모습의 종류
export const fell = (G, u) => { G.fx.push([G.tick, u.tile, u.tile, 9, u.id]); kill(G, u); }; // 싸우다 쓰러짐: 화면에서 쓰러지는 모습을 보여 준다
const hurt = (G, a, d) => Math.min(60, Math.max(2, 11 * Math.pow(a / d, 1.3))) * G.rng.range(0.88, 1.12);
export const DRAG = { unit: 0.4, city: 0.16 }; // 전투가 너무 빨리 끝나지 않게 피해에 곱한다
function lost(G, u) { if (UNITS[u.kind].str) sway(G, u.owner, -Math.min(0.5, 5 / (G.units.reduce((n, x) => n + (x.owner === u.owner), 0) + 6))); const s = G.S[u.owner]; if (G.tick - (s.lostAt ?? -999) > 6 * SEC) { s.lostAt = G.tick; say(G, u.owner, `${UNITS[u.kind].name} 부대를 잃었습니다`); } }
function strike(G, u, foe) {
  const d = UNITS[u.kind], city = foe.pop !== undefined, str = d.str * fx(G, u.owner, 'atk') * fx(G, u.owner, 'raid') * (0.55 + 0.45 * health(u)) * (city ? 1 : 1 + flankBonus(G, u.owner, foe.tile)), wound = o => { o.hit = G.tick; return DRAG.unit * (o.corner > G.tick ? 1.5 : 1); }; u.last = u.hit = G.tick; foe.last = G.tick; u.cd = Math.round(d.rate * SEC) - 1;
  G.fx.push([G.tick, u.tile, foe.tile, shotOf(d), u.id]);
  if (city) { // 도시: 먼저 방어를 무너뜨린다. 무너진 도시에는 근접 유닛이 들어가 주둔군과 싸운다
    foe.hp -= hurt(G, str * (d.siege ?? (d.range ? 0.6 : 0.8)), cityStr(G, foe)) * d.hit * DRAG.city * (foe.ring ? 1.25 : 1) * (foe.riot && isRebel(G, u.owner) ? 2.5 : 1); if (foe.hp > 0) return; foe.hp = 1; if (!foe.broke) { foe.broke = true; say(G, foe.owner, `${foe.name}의 방어가 무너졌습니다`); say(G, u.owner, `${foe.name}의 방어를 무너뜨렸습니다. 근접 유닛이 들어가면 점령합니다`); }
  } else {
    foe.hp -= hurt(G, str, defense(G, foe)) * d.hit * wound(foe); if (foe.hp <= 0) { fell(G, foe); lost(G, foe); }
    if (d.siege) for (const o of (G.at.get(foe.tile) ?? []).filter(o => o !== foe && clash(G, u.owner, o.owner)).slice(0, 3)) { o.hp -= hurt(G, str * 0.5, defense(G, o)) * d.hit * wound(o); if (o.hp <= 0) { fell(G, o); lost(G, o); } }
  }
}
function hand(G, c, p) { const from = c.owner; if (c.capital && c.home === p && G.cities.some(x => x !== c && x.owner === p && isCap(x))) c.capital = false; // 천도한 뒤에 되찾은 옛 수도는 보통 도시가 된다
   if (c.was === p) c.was = undefined; for (const t of c.territory) if (G.owner[t] === from) G.owner[t] = p; c.owner = p; stopWork(c); clearSites(c); c.auto = undefined; c.rally = -1; }
export function transferCity(G, c, p) { for (const o of (G.at.get(c.tile) ?? []).slice()) if (o.owner !== p) { const t = G.cities.find(x => x.owner === o.owner && x !== c)?.tile; if (t === undefined) kill(G, o); else { o.tile = t; o.path = []; o.progress = 0; } } hand(G, c, p); spread(G, c); recalc(G, c); indexUnits(G); G.nations.forEach((_, i) => updateFog(G, i)); }
function capture(G, u, c) {
  const from = c.owner, p = u.owner; for (const o of (G.at.get(c.tile) ?? []).slice()) if (o.owner !== p) fell(G, o);
  const was = c.was; hand(G, c, p); if (was !== p) c.was = was !== undefined && atWar(G, p, was) ? was : from; c.took = G.tick; c.pop = Math.max(1, Math.ceil(c.pop / 2)); stopWork(c); c.food = 0; c.hp = Math.round(cityMax(c) * 0.35); c.broke = false; c.last = G.tick; sway(G, from, c.capital && c.home === from ? -20 : -8); sway(G, p, was === p ? 10 : 8); c.b = c.b.filter(b => b !== 'walls' && b !== 'bunker'); clearSites(c);
  u.tile = c.tile; u.path = []; u.progress = 0; u.plan = null; u.g = 0; spread(G, c); recalc(G, c); indexUnits(G); G.nations.forEach((_, i) => { updateFog(G, i); }); sayAll(G, `${G.nations[p].name}, ${G.nations[from].name}의 ${c.name} 점령`); c.riot = false; c.anger = 0; c.role = ''; if (isRebel(G, from)) { c.was = undefined; c.joy = -1; } if (c.capital && c.home === from && citiesOf(G, from).length) say(G, from, `수도 ${c.name}을(를) 빼앗겨 금 생산이 30% 줄었습니다`);
  if (isRebel(G, p)) { c.was = undefined; const back = rebelTook(G, p, c, from); if (back >= 0) { transferCity(G, c, back); c.was = undefined; c.hp = Math.max(c.hp, cityMax(c) * 0.5); sayAll(G, `${c.name}, 반란으로 ${G.nations[back].name}에 돌아감`); } }
  if (!isRebel(G, from) && !citiesOf(G, from).length) fall(G, from, p);
}
export const realCount = G => G.nations.reduce((n, x) => n + (x.rebel === undefined), 0); // 반란군을 뺀 국가의 수
export const capNeed = G => Math.floor((realCount(G) - (G.razed ?? 0)) * 0.6) + 1; // 정복 승리에 필요한 수도의 수. 사라진 수도는 빼고 센다
// 항복: 전쟁 중이면 도시마다 가장 가까운 적국이, 종주국이 있으면 종주국이 갖는다. 둘 다 없으면 도시가 사라지고 빈 땅이 된다
function giveUp(G, p) {
  const s = G.S[p], foes = [...s.war].filter(o => !isRebel(G, o) && citiesOf(G, o).length), lord = s.lord; s.quit = true; sayAll(G, `${G.nations[p].full} 항복`); for (const u of G.units.filter(u => u.owner === p)) kill(G, u);
  const near = (o, c) => Math.min(...citiesOf(G, o).map(x => distance(G.map, x.tile, c.tile))), heirs = citiesOf(G, p).map(c => [c, held(G, c) ? c.was : foes.length ? foes.map(o => [near(o, c), o]).sort((a, b) => a[0] - b[0])[0][1] : lord]);
  for (const [c, o] of heirs) if (o >= 0) { transferCity(G, c, o); c.was = undefined; } else { for (const t of c.territory) if (G.owner[t] === p) G.owner[t] = -1; G.cities = G.cities.filter(x => x !== c); for (const k of G.known) k.delete(c.id); }
  for (const c of G.cities) if (c.was === p) c.was = undefined; G.razed = realCount(G) - new Set(G.cities.filter(c => c.capital).map(c => c.home)).size; indexUnits(G); G.cityRev++; fall(G, p); G.nations.forEach((_, i) => updateFog(G, i));
}
function fall(G, p, by) {
  const s = G.S[p]; s.alive = false; for (const u of G.units.filter(u => u.owner === p)) kill(G, u); G.S.forEach((o, i) => { o.war.delete(p); o.trade.delete(p); o.ally.delete(p); }); for (const x of subjectsOf(G, p)) setFree(G, x); s.war.clear(); s.trade.clear(); s.ally.clear(); s.lord = -1; s.tie = ''; dress(G);
  sayAll(G, `${G.nations[p].full} 멸망`);
}
function rest(G, u) { const max = maxHp(u.kind); if (u.hp < max && G.tick - u.last > 6 * SEC && G.tick % SEC === u.id % SEC) u.hp = Math.min(max, u.hp + max * (G.owner[u.tile] === u.owner ? 0.015 : 0.005) * fx(G, u.owner, 'heal')); } // 싸우지 않으면 회복한다
function fight(G) {
  for (const u of G.units.slice()) {
    if (u.hp <= 0 || u.in) continue; if (u.rout > G.tick) { rest(G, u); continue; } if (u.cd > 0) { u.cd--; continue; } const s = G.S[u.owner], d = UNITS[u.kind]; if (!s.war.size || !d.str) { rest(G, u); continue; }
    let foe = null, best = -1; const aim = u.path.length ? u.goal : -1;
    for (const t of within(G.map, u.tile, d.range ?? 1)) {
      if (G.fog[u.owner][t] !== 2) continue; const c = G.cityAt.get(t), melee = !d.range;
      if (c && clash(G, u.owner, c.owner) && !c.broke) { const v = 40 + (t === aim ? 100 : 0) + (d.siege ? 50 : 0); if (v > best) { best = v; foe = c; } continue; }
      if (c?.broke && melee && !d.dom && clash(G, u.owner, c.owner) && !G.at.get(t)?.some(o => o.hp > 0 && !o.in && UNITS[o.kind].str && o.owner !== u.owner && clash(G, u.owner, o.owner))) { capture(G, u, c); foe = null; best = 1e9; break; }
      for (const o of G.at.get(t) ?? []) if (o.hp > 0 && clash(G, u.owner, o.owner)) { const od = UNITS[o.kind].dom; if (melee && od === 'air') continue; if (melee && (d.dom === 'sea') !== isWater(G.map, t)) continue; const v = 60 - health(o) * 6 + (u.id * 31 + o.id * 17) % 12 + (t === aim ? 100 : 0) + (UNITS[o.kind].str ? 0 : -20); if (v > best) { best = v; foe = o; } }
    }
    if (foe) strike(G, u, foe);
    else rest(G, u);
  }
  for (const c of G.cities) {
    if (c.cd > 0) { c.cd--; continue; } if (!G.S[c.owner].war.size || c.broke) continue;
    for (const t of within(G.map, c.tile, 2)) { const o = G.at.get(t)?.find(x => x.hp > 0 && clash(G, c.owner, x.owner) && !(c.riot && isRebel(G, x.owner))); if (!o) continue; c.cd = 2.5 * SEC; o.last = o.hit = c.last = G.tick; G.fx.push([G.tick, c.tile, o.tile, G.S[c.owner].era >= 4 ? 2 : 1]); o.hp -= hurt(G, cityStr(G, c) * 0.8, defense(G, o)) * (1 + G.S[c.owner].era * 0.05) * 0.45; if (o.hp <= 0) { fell(G, o); lost(G, o); } break; }
  }
}

// ---------- 진행 ----------
// 스스로 움직이는 부대는 맞붙은 적을 두고 다른 데로 가지 않는다. 직접 움직인 유닛은 언제든 뺄 수 있다
const locked = (G, u) => (u.corps ? !u.hand : isRebel(G, u.owner) || !!G.bots?.has(u.owner)) && !(u.rout > G.tick) && !UNITS[u.kind].dom && G.S[u.owner].war.size > 0 && within(G.map, u.tile, UNITS[u.kind].range ?? 1).some(t => t !== u.tile && G.fog[u.owner][t] === 2 && G.at.get(t)?.some(o => UNITS[o.kind].str && !UNITS[o.kind].dom && !o.in && !(o.rout > G.tick) && clash(G, u.owner, o.owner)));
export function step(G) {
  if (G.over) return new Set(); G.tick++; const dirty = new Set(), heads = new Map(), into = G.into = new Map(), enter = (u, t) => { const l = into.get(t); if (l) l.push(u); else into.set(t, [u]); }; indexUnits(G); for (const u of G.units) if (u.progress > 0 && u.path.length && !u.in) enter(u, u.path[0]); // into: 그 칸으로 들어서는 중인 유닛
  for (const u of G.units) {
    const boss = u.g && u.path.length ? heads.get(u.g + '/' + u.tile) : null; if (boss && boss.goal === u.goal) { if (u.tile !== boss.u.tile) { dirty.add(u.owner); if (UNITS[u.kind].hold) for (const x of cargo(G, u)) x.tile = boss.u.tile; } u.tile = boss.u.tile; u.path = boss.u.path.slice(); u.progress = boss.u.progress; u.halt = boss.u.halt; u.plan = boss.u.plan?.slice(); u.goal = boss.u.goal; continue; } // 같은 부대는 맨 앞 유닛과 똑같이 움직인다
    if (!u.path.length) continue; if (!u.progress && G.tick - u.last < 2 * SEC && locked(G, u)) { u.path = []; u.plan = null; continue; } if (u.g) heads.set(u.g + '/' + u.tile, { u, goal: u.goal }); const next = u.path[0]; if (!u.progress && gate(G, u, next)) continue;
    if (!canEnter(G, u.owner, u.kind, next) || (foreignCity(G, u.owner, next) && UNITS[u.kind].dom !== 'air' && !clash(G, u.owner, G.cityAt.get(next).owner)) || closed(G, u, next) && G.owner[next] !== G.owner[u.tile]) { u.progress = 0; u.path = next === u.goal ? [] : findPath(G, u.owner, u.kind, u.tile, u.goal); if (u.path[0] === next) u.path = []; continue; }
    const d = UNITS[u.kind];
    if (G.S[u.owner].war.size && d.dom !== 'air') { if (hostileAt(G, u.owner, next)) { u.progress = 0; u.halt = G.tick; if (!d.str) u.path = []; continue; } if (d.range && G.tick - u.last < 3 * SEC && G.cityAt.get(u.goal) && distance(G.map, u.tile, u.goal) <= d.range) { u.progress = 0; u.path = []; continue; } } // 적이 막고 있으면 싸운다
    if (!u.progress) enter(u, next); u.progress += TICK * d.speed * G.speed ** 0.5 * 0.85 / moveCost(G, u.kind, u.tile, next);
    if (u.progress >= 1) { u.tile = next; u.path.shift(); u.progress = 0; dirty.add(u.owner); if (d.hold) for (const x of cargo(G, u)) x.tile = next; }
  }
  for (const p of [...dirty]) { for (const a of G.S[p].ally) dirty.add(a); if (G.S[p].lord >= 0) dirty.add(G.S[p].lord); }
  if (G.tick % 4 === 0) { ferry(G); squadTick(G); } if (dirty.size || G.tick % 4 === 0) indexUnits(G);
  fight(G); if (G.tick % 5 === 0) retreats(G); if (G.tick % 10 === 0) G.battles = battles(G);
  for (const c of G.cities) {
    if (c.auto && c.queue.length < 2 && (G.tick + c.id) % 5 === 0) autopilot(G, c);
    for (const l of Object.values(LINES)) { const key = c[l.q][0]; if (!key || c.ring && l === LINES.u) continue; c[l.p] += itemRate(G, c, key) * TICK; if (c[l.p] >= itemCost(G, c.owner, key)) { c[l.q].shift(); c[l.p] = 0; finish(G, c, key); dirty.add(c.owner); } }
  }
  for (let p = 0; p < G.nations.length; p++) if ((G.tick + p) % SEC === 0) { if (isRebel(G, p)) { if (G.S[p].alive) for (const c of citiesOf(G, p)) { recalc(G, c); if (G.tick - c.last > 8 * SEC) c.hp = Math.min(cityMax(c), c.hp + cityMax(c) / 90); if (c.hp > cityMax(c) * 0.2) c.broke = false; } } else economy(G, p); }
  for (const p of dirty) if (G.S[p].alive) updateFog(G, p);
  if (G.tick % SEC === 0) { settle(G); if (G.tick % (2 * SEC) === 0) evict(G); supportTick(G); diplomacyTick(G); moveTick(G); settleHeld(G); corpsTick(G); homeTick(G); G.S.forEach((s, p) => { if (!s.alive && !isRebel(G, p)) updateFog(G, p); }); check(G); banTick(G); prayTick(G); missions(G); if (G.tick % (5 * SEC) === 0 && !G.over) religionTick(G); while (G.fx.length && G.fx[0][0] < G.tick - 2 * SEC) G.fx.shift(); }
  return dirty;
}
function check(G) {
  const live = G.S.map((_, i) => i).filter(i => G.S[i].alive && !isRebel(G, i)); const boss = live.find(p => live.every(o => o === p || G.S[o].lord === p)); if (boss !== undefined) return win(G, boss, 'conquest'); const holds = (p, c) => c.owner === p || (G.S[c.owner].lord === p && G.S[c.owner].tie === 'colony');
  const caps = G.cities.filter(c => c.capital); for (const p of live) if (new Set(caps.filter(c => holds(p, c)).map(c => c.home)).size >= capNeed(G)) return win(G, p, 'conquest');
  for (const p of live) if (G.S[p].cul >= CULTURE_GOAL && live.every(o => o === p || G.S[p].cul >= G.S[o].cul * 1.15)) return win(G, p, 'culture');
}
// 0 미탐사, 1 탐사했지만 지금은 안 보임, 2 보임
export function updateFog(G, p) {
  const fog = G.fog[p]; if (G.S?.[p]?.alive === false) { if (isRebel(G, p)) return; // 멸망한 뒤에는 지도 전체를 지켜본다
    fog.fill(2); if (G.guest) return; for (const c of G.cities) if (!G.known[p].has(c.id)) { G.known[p].add(c.id); G.knownRev[p]++; } G.nations.forEach((_, i) => { if (i !== p) G.S[p].met.add(i); }); return;
  }
  for (let i = 0; i < fog.length; i++) if (fog[i] === 2) fog[i] = 1;
  const see = (tile, r) => { for (const t of within(G.map, tile, r + (G.map.relief[tile] === 1 ? 1 : 0))) fog[t] = 2; };
  const S = G.S?.[p], ours = o => o === p || !!S && (S.ally.has(o) || G.S[o].lord === p); // 동맹국과 속한 국가의 시야를 함께 본다
  for (const c of G.cities) if (ours(c.owner)) { see(c.tile, 3); if (c.pop >= 9) see(c.tile, 4); }
  for (const u of G.units) if (ours(u.owner)) see(u.tile, UNITS[u.kind].sight);
  const known = G.known[p], met = G.S?.[p]?.met, greet = o => { if (o !== p && !isRebel(G, o) && !isRebel(G, p) && !met.has(o) && !G.guest) { met.add(o); G.S[o].met.add(p); say(G, p, `${G.nations[o].full}을 만났습니다`.replace(/([가-힣])을/, (m, ch) => ch + ((ch.charCodeAt(0) - 44032) % 28 ? '을' : '를'))); G.knownRev[p]++; G.knownRev[o]++; } };
  for (const c of G.cities) if (fog[c.tile] === 2) { if (!known.has(c.id)) { known.add(c.id); G.knownRev[p]++; } if (met) greet(c.owner); }
  if (met) for (const u of G.units) if (u.owner !== p && fog[u.tile] === 2) greet(u.owner);
}
export { KINDS };
