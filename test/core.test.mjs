import { mayPass, prepLeft, whyBattle, foesOf } from '../src/war.js';
import { TYPES as KINDS, SIZES as HOWMANY, troops, firstCorps, recruits } from '../src/corps.js';
import { frontOf, rowOf } from '../src/front.js';
import { EVENTS, fill, rebelsOf, moodWhy } from '../src/home.js';
import { citiesOf } from '../src/sim.js'; import { lane } from '../src/trade.js';
import { corpsHtml, homeHtml, eventHtml, roleAsk, legionsHtml } from '../src/warui.js';
import test from 'node:test'; import assert from 'node:assert/strict';
import { held, heldLeft, capNeed, cityMax, sitesOf, onTile, worksOf, cityKeep, upkeep, createGame as newGame, step, command, cleanOpts, techProblem, buildProblem, score, atWar, remod, recalc, MIN_NATIONS, SEC, updateFog, addUnit, canEnter, techPath, transferCity, indexUnits, findPath } from '../src/sim.js';
import { createTutorial, enterStep, goalsOf, tutorTick, STEPS } from '../src/tutorial.js';
import { coast, snapshotFor, applySnapshot } from '../src/sync.js';
import { nationHtml, religionHtml, diplomacyHtml, peacePlan, newDeal, askHtml } from '../src/envoy.js'; import { makePeace, hostile, warProblem, mailOf, peaceTerms, occupied, bind, setFree, judge, cleanDeal, canRestore } from '../src/diplomacy.js'; import { flagSvg } from '../src/flags.js'; import { techHtml, TREE_LINES, TREE_ROW, treeCol } from '../src/tree.js';
import { BELIEFS, might, keep, ERAS, TECHS, TECH, GOVS, POLICIES, UNITS, BUILDINGS, unlockList, CULTURE_GOAL } from '../src/data.js';
import { landsOf, generateMap, isPassable, isWater, T, RESOURCES, startScore, SIZES, TYPES } from '../src/mapgen.js';
import { center, tileAt, distance, neighbors, neighbor, cornerOffset, within } from '../src/hex.js';
import { runAI } from '../src/ai.js'; import { GOALS, techPlan } from '../src/plan.js'; import { rivalOf, commonFoe, alarm, sameAlarm } from '../src/rival.js'; import { extra, halves, packOf } from '../src/squad.js'; import { guideHtml } from '../src/guide.js'; import { cityHtml, topHtml } from '../src/ui.js'; import { makeNations, nationsOf, settleLooks } from '../src/names.js'; import { makeRng } from '../src/rng.js';

// 시험용 판: 도시마다 역할을 미리 정해 둔다. 역할이 없을 때는 따로 시험한다
const createGame = o => { const G = newGame(o); for (const c of G.cities) { c.role = 'work'; recalc(G, c); } return G; };

test('육각 좌표 왕복과 방향', () => {
  const g = { w: 20, h: 15 };
  for (let i = 0; i < 300; i++) { const c = center(g, i); assert.equal(tileAt(g, c.x, c.z), i); for (const n of neighbors(g, i)) assert.equal(distance(g, i, n), 1); }
  const c = center(g, 130);
  for (let d = 0; d < 6; d++) { const a = cornerOffset(d), b = cornerOffset(d + 1); assert.equal(tileAt(g, c.x + (a.x + b.x) * 0.6, c.z + (a.z + b.z) * 0.6), neighbor(g, 130, d)); }
});
test('모든 크기·종류·인원에서 공평한 맵이 나온다', () => {
  let worst = 1, minDist = 99, rivers = 0, count = 0;
  for (const size in SIZES) for (const type in TYPES) for (const players of [8, 12, 16]) for (let k = 0; k < 3; k++) {
    const m = generateMap({ seed: 's' + k, size, type, players }), sc = m.starts.map(s => startScore(m, s));
    assert.equal(new Set(m.starts).size, players);
    for (const s of m.starts) assert.ok(isPassable(m, s));
    worst = Math.min(worst, Math.min(...sc) / Math.max(...sc)); rivers += m.riverCount || 0; count++;
    for (const a of m.starts) for (const b of m.starts) if (a !== b) minDist = Math.min(minDist, distance(m, a, b));
  }
  console.log({ worst, minDist, riversPerMap: rivers / count });
  assert.ok(worst > 0.7); assert.ok(minDist >= 8);
});
const opt = (seed, players = 8, size = 'normal') => ({ seed, size, type: 'pangaea', speed: 'normal', players });
const grant = (G, p, era) => { for (const t of TECHS) if (t.era < era) G.S[p].techs.add(t.id); G.S[p].era = era; };
const run = (G, sec) => { for (let i = 0; i < sec * SEC; i++) step(G); };
test('같은 시드는 같은 게임', () => {
  const a = createGame(opt('abc')), b = createGame(opt('abc'));
  assert.deepEqual([a.map, a.units, a.cities, a.nations], [b.map, b.units, b.cities, b.nations]);
  assert.notDeepEqual(createGame(opt('abd')).nations.map(n => n.name), a.nations.map(n => n.name));
});
test('국가 이름과 깃발은 한 판 안에서 겹치지 않는다', () => { for (let i = 0; i < 300; i++) { const n = makeNations(makeRng(i), 16); assert.equal(new Set(n.map(x => x.name)).size, 16); assert.equal(new Set(n.map(x => x.color + x.flag)).size, 16); } });
test('국가는 적어도 8개', () => { assert.equal(cleanOpts({ seed: 'x', players: 2 }).players, MIN_NATIONS); assert.equal(MIN_NATIONS, 8); });
test('유닛은 실시간으로 이동하고 안개를 걷으며 남의 유닛은 못 움직인다', () => {
  const G = createGame(opt('move')), u = G.units[0], seen = G.fog[0].filter(Boolean).length; let far = -1; for (let i = 0; i < G.fog[0].length; i++) if (G.fog[0][i] && isPassable(G.map, i) && distance(G.map, i, u.tile) >= 3) far = i;
  assert.notEqual(command(G, 1, { t: 'move', unit: u.id, to: far }), ''); assert.equal(command(G, 0, { t: 'move', unit: u.id, to: far }), '');
  for (let i = 0; i < 20 * 90 && u.path.length; i++) step(G); assert.equal(u.tile, far); assert.ok(G.fog[0].filter(Boolean).length > seen);
});
test('조건이 안 되면 뒤 시대의 기술, 유닛, 정치를 쓸 수 없다', () => {
  const G = createGame(opt('era')), c = G.cities[0], s = G.S[0]; s.gold = 1e6;
  for (const t of TECHS) if (t.era > 0) assert.notEqual(techProblem(G, 0, t.id), '', t.id);
  assert.notEqual(command(G, 0, { t: 'gov', id: 'democracy' }), ''); assert.notEqual(command(G, 0, { t: 'research', tech: 'computer' }), ''); assert.notEqual(command(G, 0, { t: 'build', city: c.id, item: 'u:tank' }), '');
  for (const k in GOVS) if (GOVS[k].era > 0) assert.notEqual(command(G, 0, { t: 'gov', id: k }), '', k); for (const k in POLICIES) if (POLICIES[k].era > 0) assert.notEqual(command(G, 0, { t: 'policy', id: k }), '', k);
  let last = 0; for (let i = 0; i < 40 && s.era < 7; i++) { const t = TECHS.find(t => !techProblem(G, 0, t.id)); assert.ok(t.era <= s.era); command(G, 0, { t: 'research', tech: t.id }); s.sci = 1e6; run(G, 1); assert.ok(s.era - last <= 1); if (s.era > last) assert.ok(TECHS.filter(t => t.era === last && s.techs.has(t.id)).length >= 4); last = s.era; }
  assert.equal(s.era, 7);
});
test('표에 빈 곳이 없다', () => { for (const t of TECHS) { assert.ok(unlockList(t.id).length, t.id); for (const u of unlockList(t.id)) assert.ok(u.text && !/undefined/.test(u.text), t.id + u.name); for (const r of t.req) assert.ok(TECH[r].era <= t.era, t.id); } for (const T of [UNITS, BUILDINGS, GOVS, POLICIES]) for (const k in T) if (T[k].tech) assert.ok(TECH[T[k].tech], k); for (const k in UNITS) if (UNITS[k].up) assert.ok(UNITS[UNITS[k].up]); });
const war = (G, a, b) => { G.S[b].rel[a] = -50; const why = command(G, a, { t: 'war', to: b }); for (const s of G.S) s.prep = {}; return why; }; // 적대적인 사이로 만들고 전쟁을 선포한다
const link = (G, a, b) => { const c = G.cities.find(c => c.owner === a), t = G.cities.find(c => c.owner === b).territory.flatMap(t => neighbors(G.map, t)).find(t => G.owner[t] < 0); c.territory.push(t); G.owner[t] = a; }; // 국경을 맞댄다
const pair = seed => { const G = createGame(opt(seed)); G.S[0].met.add(1); G.S[1].met.add(0); return G; };
test('전쟁을 선포해야 싸우고 도시를 빼앗는다', () => {
  const G = pair('war'), c = G.cities[1], army = G.units.filter(u => u.owner === 0 && u.kind === 'warrior'); grant(G, 0, 7); for (let i = 0; i < 4; i++) G.units.push({ id: 9000 + i, kind: 'mbt', owner: 0, tile: neighbors(G.map, c.tile).find(t => isPassable(G.map, t)), path: [], progress: 0, hp: 340, cd: 0, last: -9999, hit: -9999 });
  updateFog(G, 0); run(G, 5); assert.equal(c.hp, cityMax(c)); assert.notEqual(command(G, 0, { t: 'move', units: [9000], to: c.tile }), '');
  assert.equal(war(G, 0, 1), ''); assert.ok(atWar(G, 1, 0)); command(G, 0, { t: 'move', units: [9000, 9001, 9002, 9003], to: c.tile }); run(G, 150); assert.equal(c.owner, 0); assert.equal(G.S[1].alive, false); assert.ok(!G.over);
});
test('정복, 과학, 문화 승리', () => {
  let G = pair('w1'); G.S[2].cul = CULTURE_GOAL; run(G, 2); assert.deepEqual(G.over, { p: 2, how: 'culture' });
  G = pair('w2'); G.cities.forEach((c, i) => { if (i < 5) c.owner = 0; }); run(G, 2); assert.deepEqual(G.over, { p: 0, how: 'conquest' });
  G = pair('w3'); grant(G, 0, 8); G.S[0].era = 7; for (const k of ['moon']) assert.notEqual(buildProblem(G, G.cities[0], 'p:' + k), ''); for (const k of ['satellite', 'moon', 'colony']) { assert.equal(command(G, 0, { t: 'build', city: G.cities[0].id, item: 'p:' + k }), ''); G.cities[0].bp = 1e6; run(G, 0.2); } assert.deepEqual(G.over, { p: 0, how: 'science' });
});
test('평화와 교역은 둘 다 원해야 이루어진다', () => {
  const G = pair('dip'); for (const p of [0, 1]) G.S[p].techs.add('writing'); link(G, 0, 1); assert.equal(command(G, 0, { t: 'trade', to: 1 }), ''); assert.equal(G.S[0].trade.size, 0); assert.equal(command(G, 1, { t: 'trade', to: 0 }), ''); assert.ok(G.S[0].trade.has(1));
  war(G, 0, 1); assert.equal(G.S[0].trade.size, 0); command(G, 1, { t: 'peace', to: 0 }); assert.ok(atWar(G, 0, 1)); command(G, 0, { t: 'peace', to: 1 }); assert.ok(!atWar(G, 0, 1));
});
test('AI만으로 10분: 도시를 넓히고 시대가 오르고 서로 만난다', () => {
  const G = createGame(opt('ai1', 10)); let worst = 0; for (let i = 0; i < 20 * 600; i++) { const t = performance.now(); step(G); runAI(G, () => true); worst = Math.max(worst, performance.now() - t); }
  console.log('도시', G.cities.length, '유닛', G.units.length, '시대', G.S.map(s => s.era).join(), '가장 느린 계산(ms)', worst.toFixed(1));
  assert.ok(G.cities.length > 20); assert.ok(G.S.every(s => !s.alive || s.era >= 1)); assert.ok(G.S.every(s => s.met.size)); for (const a of G.cities) for (const b of G.cities) if (a !== b) assert.ok(distance(G.map, a.tile, b.tile) >= 4);
});
test('참가자는 자기 시야의 것만 받고 방장과 같은 상태를 본다', () => {
  const H = createGame(opt('net')), C = createGame(opt('net')), sent = {}; let bytes = 0, n = 0;
  for (let i = 1; i <= 20 * 420; i++) {
    step(H); runAI(H, () => true);
    if (i % 4 === 0) { const s = JSON.parse(JSON.stringify(snapshotFor(H, 1, sent, n % 5 === 0))); bytes += JSON.stringify(s).length; n++; applySnapshot(C, 1, s); for (const [,, owner, tile] of s.u) assert.ok(owner === 1 || H.fog[1][tile] === 2); }
  }
  applySnapshot(C, 1, JSON.parse(JSON.stringify(snapshotFor(H, 1, sent, true)))); const a = H.S[1], b = C.S[1];
  assert.deepEqual(C.fog[1], H.fog[1]); assert.deepEqual(C.cities.map(c => [c.id, c.owner, c.pop]), H.cities.filter(c => H.known[1].has(c.id)).map(c => [c.id, c.owner, c.pop]));
  assert.deepEqual([[...b.techs], b.era, b.gov, b.pol, b.research, [...b.war].sort(), [...b.trade].sort(), [...b.met].sort()], [[...a.techs], a.era, a.gov, a.pol, a.research, [...a.war].sort(), [...a.trade].sort(), [...a.met].sort()]); for (const o of a.met) if (H.S[o].alive) assert.equal(C.S[o].score, score(H, o));
  for (const c of C.cities.filter(c => c.owner === 1)) { const h = H.cities.find(x => x.id === c.id); assert.deepEqual(c.queue, h.queue); assert.deepEqual(c.bq, h.bq); recalc(H, h); assert.ok(Math.abs(c.y.prod - h.y.prod) < 0.01); } console.log('평균 전송(byte)', Math.round(bytes / n), '초당', Math.round(bytes / n * 5));
});
test('잘못된 명령은 거절한다', () => {
  const G = createGame(cleanOpts({ seed: 'x', size: '__proto__', type: 'zzz', speed: 'constructor', players: 99 })), c = G.cities[0], w = G.units[1];
  for (const cmd of [null, 5, {}, { t: 'move' }, { t: 'move', unit: w.id, to: 1e9 }, { t: 'move', units: [w.id], to: 'a' }, { t: 'found', unit: w.id }, { t: 'build', city: c.id, item: 'u:tank' }, { t: 'build', city: c.id, item: 'u:__proto__' }, { t: 'build', city: c.id }, { t: 'cancel', city: c.id, at: 0 }, { t: 'research', tech: 'constructor' }, { t: 'gov', id: 'toString' }, { t: 'policy', id: '__proto__' }, { t: 'war', to: 1 }, { t: 'war', to: 0 }, { t: 'war', to: 'x' }, { t: 'gift', to: 99 }, { t: 'vote', to: 1 }, { t: 'buy', city: c.id }, { t: 'upgrade', unit: w.id }]) assert.notEqual(command(G, 0, cmd), '', JSON.stringify(cmd));
  for (let i = 0; i < 6; i++) assert.equal(command(G, 0, { t: 'build', city: c.id, item: 'u:scout' }), ''); assert.notEqual(command(G, 0, { t: 'build', city: c.id, item: 'u:scout' }), ''); assert.notEqual(command(G, 1, { t: 'build', city: c.id, item: 'u:scout' }), '');
});
test('튜토리얼은 순서대로 하면 끝까지 간다', () => {
  const T = createTutorial(), { G } = T, cam = { tx: 0, tz: 0, tdist: 15 }, x = { sel: [], city: 0, panel: '', cam }, me = f => G.units.filter(u => u.owner === 0 && f(u)), c = G.cities[0], ok = cmd => assert.equal(command(G, 0, cmd), '', JSON.stringify(cmd));
  const act = { '화면 움직이기': () => Object.assign(cam, { tx: 5, tdist: 20 }), '정찰병 보내기': () => { const s = me(u => u.kind === 'scout')[0]; x.sel = [s.id]; const to = G.fog[0].findIndex((f, i) => f && isPassable(G.map, i) && distance(G.map, i, s.tile) === 3); ok({ t: 'move', units: x.sel, to }); }, '첫 기술 연구하기': () => ok({ t: 'research', tech: 'fire' }), '개척자 만들기': () => (ok({ t: 'role', city: c.id, role: 'farm' }), ok({ t: 'build', city: c.id, item: 'u:settler' })),
    '두 번째 도시 세우기': () => { const s = me(u => u.kind === 'settler')[0]; ok({ t: 'move', units: [s.id], to: T.spot }); for (let i = 0; i < 1200 && s.tile !== T.spot; i++) step(G); ok({ t: 'found', unit: s.id }); }, '건물 짓기와 금 쓰기': () => { ok({ t: 'build', city: c.id, item: 'b:monument' }); ok({ t: 'buy', city: c.id, line: 'b' }); }, '다음 시대로 가기': () => ok({ t: 'research', tech: TECHS.find(t => !techProblem(G, 0, t.id)).id }), '정치 제도 바꾸기': () => ok({ t: 'gov', id: 'chiefdom' }),
    '종교 만들기': () => ok({ t: 'religion', id: 'harvest' }), '교역로 열기': () => ok({ t: 'offer', to: 1, pact: ['route'] }), '내 국가 살펴보기': () => { x.panel = 'mine'; goalsOf(T, x); x.panel = 'nat'; }, '받은 제안에 답하기': () => { step(G); tutorTick(T); const x = G.offers.find(x => x.to === 0); assert.ok(x); ok({ t: 'answer', id: x.id, yes: true }); }, '선교사 보내기': () => { ok({ t: 'missionary', city: G.cities.find(c => c.owner === 0).id }); ok({ t: 'move', unit: me(u => u.kind === 'missionary')[0].id, to: G.cities.find(c => c.id === T.foeCity).tile }); }, '군대 한꺼번에 고르기': () => { x.sel = me(u => u.kind === 'spearman').map(u => u.id); }, '전선배치': () => ok({ t: 'corps', do: 'order', id: G.S[0].corps[0].id, order: 'front', target: 1 }), '군단 만들기': () => { ok({ t: 'corps', do: 'new' }); ok({ t: 'corps', do: 'type', id: G.S[0].corps[0].id, type: 'def' }); ok({ t: 'corps', do: 'size', id: G.S[0].corps[0].id, n: 8 }); }, '도시 돌보기': () => { ok({ t: 'event', yes: true }); ok({ t: 'role', city: G.cities.find(c => c.owner === 0 && !c.role).id, role: 'farm' }); }, '군단 움직이기': () => ok({ t: 'corps', do: 'order', id: G.S[0].corps[0].id, order: 'stay', target: T.memo.post }), '배로 군대 옮기기': () => ok({ t: 'corps', do: 'sea', id: G.S[0].corps[0].id, on: true }), '전쟁 선포하기': () => ok({ t: 'war', to: 1 }), '도시 빼앗기': () => ok({ t: 'corps', do: 'order', id: G.S[0].corps[0].id, order: 'attack', target: T.foeCity }), '평화 맺기': () => ok({ t: 'peace', to: 1 }), '이기는 방법 네 가지': () => { x.panel = 'win'; } };
  STEPS.forEach((s, i) => { enterStep(T, i, x); assert.ok(s.text(T, G, x).length); if (!s.goals) return; assert.ok(!goalsOf(T, x).every(g => g[1]), s.title + ' 시작부터 끝나 있음'); act[s.title](); let n = 0; while (!goalsOf(T, x).every(g => g[1]) && n++ < 20 * 60) { step(G); tutorTick(T); } console.log(s.title, (n / 20).toFixed(0) + '초'); assert.ok(n < 20 * 60, s.title); });
});
test('튜토리얼은 모두 건너뛰어도 막히지 않는다', () => { const T = createTutorial(), x = { sel: [], city: 0, panel: '', cam: { tx: 0, tz: 0, tdist: 9 } }; STEPS.forEach((s, i) => { enterStep(T, i, x); for (let k = 0; k < 40; k++) { step(T.G); tutorTick(T); goalsOf(T, x); s.mark?.(T, T.G, x); s.text(T, T.G, x); s.text(T, T.G, { ...x, touch: true }); } }); assert.ok(!T.G.over); });

test('종교: 창시, 전도, 종교 승리', () => {
  const G = createGame(opt('faith')), N = G.nations.length; G.S.forEach((s, i) => { grant(G, i, 1); G.S.forEach((_, j) => i !== j && s.met.add(j)); });
  assert.notEqual(command(G, 0, { t: 'religion', id: 'harvest' }), ''); G.S[0].faith = 5000; assert.notEqual(command(G, 0, { t: 'religion', id: '__proto__' }), ''); assert.equal(command(G, 0, { t: 'religion', id: 'harvest' }), ''); assert.notEqual(command(G, 0, { t: 'religion', id: 'zeal' }), '');
  assert.equal(G.S[0].r, 0); assert.equal(G.S[0].fx.food >= 0.12, true); const c = G.cities[0]; assert.notEqual(command(G, 0, { t: 'missionary', city: c.id }), ''); c.b.push('shrine'); assert.equal(command(G, 0, { t: 'missionary', city: c.id }), ''); assert.notEqual(command(G, 1, { t: 'missionary', city: c.id }), '');
  const u = G.units.at(-1), foe = G.cities[1]; u.tile = neighbors(G.map, foe.tile).find(t => isPassable(G.map, t)); G.known[0].add(foe.id); step(G); assert.equal(command(G, 0, { t: 'move', units: [u.id], to: foe.tile }), ''); run(G, 20); assert.equal(foe.r, 0); assert.ok(!G.units.includes(u));
  for (const o of G.cities) o.f = [100]; run(G, 6); assert.ok(G.relWin); run(G, 95); assert.ok(!G.over); run(G, 90); assert.deepEqual(G.over, { p: 0, how: 'religion' });
});
test('종교: 믿는 도시는 선교사 하나로 바뀌지 않고, 성지는 지키는 동안 바뀌지 않는다', () => {
  const G = createGame(opt('holy')); G.S.forEach((s, i) => { grant(G, i, 1); s.faith = 5000; G.S.forEach((_, j) => i !== j && s.met.add(j)); }); assert.equal(command(G, 0, { t: 'religion', id: 'harvest', icon: '🔥', stem: '없는말' }), ''); assert.equal(command(G, 1, { t: 'religion', id: 'zeal' }), '');
  const c = G.cities[0], holy = G.cities[1]; c.b.push('shrine'); G.known[0].add(holy.id).add(G.cities[2].id); const send = to => { assert.equal(command(G, 0, { t: 'missionary', city: c.id }), ''); const u = G.units.at(-1); u.tile = neighbors(G.map, to.tile).find(t => isPassable(G.map, t)); step(G); return command(G, 0, { t: 'move', units: [u.id], to: to.tile }); };
  assert.notEqual(send(holy), ''); const o = G.cities[2]; o.f = [0, 100]; run(G, 6); assert.equal(o.r, 1); assert.equal(command(G, 2, { t: 'creed', r: 1 }), ''); assert.notEqual(command(G, 2, { t: 'creed', r: -1 }), ''); assert.equal(send(o), ''); run(G, 25); assert.equal(o.r, 1); assert.ok(o.f[0] > 10 && o.f[0] < 50); assert.equal(holy.r, 1);
});
test('평화 협상: 조건을 고르면 그 조건대로 끝난다', () => {
  const G = pair('truce'); for (const p of [0, 1]) { grant(G, p, 3); G.S[p].gold = 300; } assert.equal(war(G, 0, 1), ''); run(G, 60); const plan = k => peacePlan(G, 0, newDeal(G, 0, 1), k); assert.deepEqual(plan('protect').pact, ['peace', 'protect']); assert.ok(plan('take').want.gold > 0); const { to, ...x } = plan('submit');
  assert.equal(command(G, 0, { t: 'offer', to, ...x }), ''); const o = G.offers.at(-1), html = askHtml(G, 1, false); for (const w of ['항복', '15%', '독립심', '도시와 유닛']) assert.ok(html.includes(w), w); assert.ok(peaceTerms(G, o, 0).join().includes('우리가')); assert.equal(command(G, 1, { t: 'answer', id: o.id, yes: true }), ''); assert.ok(!atWar(G, 0, 1)); assert.equal(G.S[0].lord, 1);
});
test('동맹은 세 나라까지', () => {
  const G = createGame(opt('bloc')); G.S.forEach((s, i) => { grant(G, i, 5); G.S.forEach((_, j) => i !== j && s.met.add(j)); }); const ally = (a, b) => { const why = command(G, a, { t: 'offer', to: b, pact: ['ally'] }); return why || command(G, b, { t: 'answer', id: G.offers.at(-1).id, yes: true }); };
  assert.equal(ally(0, 1), ''); assert.equal(ally(1, 2), ''); assert.notEqual(ally(2, 3), ''); assert.equal(ally(3, 4), ''); assert.notEqual(ally(0, 3), ''); assert.equal(ally(0, 2), '');
});
test('협상: 양을 정한 거래, 거절, 역제안, 협박', () => {
  const G = pair('deal'); for (const p of [0, 1]) { grant(G, p, 3); G.S[p].gold = 200; } const none = { t: 'offer', to: 1 };
  assert.notEqual(command(G, 0, none), ''); assert.notEqual(command(G, 0, { ...none, give: { gold: 1e5 } }), ''); assert.notEqual(command(G, 0, { ...none, give: { res: { oil: 3 } } }), '');
  G.map.resource[G.cities[0].territory.find(t => t !== G.cities[0].tile)] = 7; const n = (hasIron => G.cities[0].territory.filter(t => G.map.resource[t] === 7).length)();
  assert.equal(command(G, 0, { ...none, give: { res: { iron: 1 } }, want: { gold: 50, pg: 10 } }), ''); let x = G.offers[0]; assert.notEqual(command(G, 0, { t: 'answer', id: x.id, yes: true }), ''); assert.equal(command(G, 1, { t: 'offer', to: 0, re: x.id, want: { res: { iron: 1 } }, give: { gold: 30 } }), ''); assert.equal(G.offers.length, 1); x = G.offers[0]; assert.equal(x.turn, 1);
  const b = G.S[1].gold; assert.equal(command(G, 0, { t: 'answer', id: x.id, yes: true }), ''); assert.equal(G.S[1].gold, b - 30); assert.equal(G.S[1].imp.iron, 1); assert.equal(G.S[0].imp.iron, -1); assert.ok(n >= 1);
  const w = JSON.parse(JSON.stringify(snapshotFor(G, 1, {}))); assert.equal(w.d[1].length, 1); run(G, 301); assert.equal(G.deals.length, 0); assert.ok(!(G.S[1].imp.iron > 0));
  assert.equal(command(G, 0, { ...none, threat: true, want: { gold: 20 } }), ''); command(G, 1, { t: 'answer', id: G.offers.at(-1).id }); assert.ok(G.S[0].cause[1] > G.tick); assert.notEqual(command(G, 0, { ...none, threat: true, want: { gold: 20 } }), '');
});
test('협상: 한 번, 주기, 끊을 때까지, 연장, 어기기', () => {
  const G = pair('term'); G.noEvents = true; for (const p of [0, 1]) { grant(G, p, 3); G.S[p].gold = 5000; } const deal = more => { assert.equal(command(G, 0, { t: 'offer', to: 1, ...more }), ''); assert.equal(command(G, 1, { t: 'answer', id: G.offers.at(-1).id, yes: true }), ''); }, paid = sec => { const u = G.S[1].gold, base = G.S[1].inc.gold; let sum = 0, last = u; for (let i = 0; i < sec * SEC; i++) { step(G); if (G.S[1].gold - last > 50) sum++; last = G.S[1].gold; } return sum; };
  deal({ term: 0, give: { gold: 100, pg: 90, res: { wheat: 1 } } }); assert.equal(G.deals.length, 0); // 한 번에 끝나는 거래에는 주기가 없다
  const g = G.S[1].gold; deal({ term: 120, per: 30, give: { pg: 90 } }); assert.equal(G.S[1].gold, g + 90); assert.equal(paid(130), 3); assert.equal(G.deals.length, 0); // 모두 네 번
  deal({ term: -1, per: 60, give: { pg: 90 } }); assert.equal(paid(400), 6); const d = G.deals[0]; assert.ok(d); deal({ term: 600, per: 60, ext: d.id, give: { pg: 60 } }); assert.equal(G.deals.length, 1); assert.equal(G.deals[0].term, 600);
  const r = G.S[1].rel[0]; assert.notEqual(command(G, 2, { t: 'quitdeal', id: G.deals[0].id }), ''); assert.equal(command(G, 0, { t: 'quitdeal', id: G.deals[0].id }), ''); assert.ok(G.S[1].rel[0] < r - 20); assert.equal(G.deals.length, 0);
  deal({ term: -1, per: 30, give: { pg: 90 } }); G.S[0].gold = 0; G.S[0].inc.gold = 0; for (let i = 0; i < 31 * SEC && G.deals.length; i++) { G.S[0].gold = 0; step(G); } assert.equal(G.deals.length, 0); // 못 주면 깨진다
  assert.notEqual(command(G, 0, { t: 'offer', to: 1, ext: 12345, give: { gold: 1 } }), '');
});
test('섬이 있는 맵: 큰 땅은 바다로 나뉘고 작은 섬이 여럿이며, 항해술로 닿는 섬이 있다', () => {
  const need = { isles: 2, trio: 3, bigisle: 1, archipelago: 5 }; for (const type in need) for (const seed of ['i1', 'i2']) {
    const m = generateMap({ seed, size: 'normal', type, players: 8 }), lab = new Int32Array(m.terrain.length).fill(-1), flood = ok => { lab.fill(-1); const g = []; for (let i = 0; i < lab.length; i++) { if (lab[i] >= 0 || !ok(i)) continue; const q = [i]; lab[i] = g.length; for (let k = 0; k < q.length; k++) for (const n of neighbors(m, q[k])) if (lab[n] < 0 && ok(n)) { lab[n] = g.length; q.push(n); } g.push(q); } return g; };
    const land = flood(i => m.terrain[i] > 2), small = land.filter(g => g.length < 60); assert.ok(land.filter(g => g.length >= 60).length >= need[type], type + seed); assert.ok(small.length >= 8, type + seed + small.length); for (const g of small) assert.ok(g.some(t => m.resource[t]));
    flood(i => m.terrain[i] !== 0); const main = new Set(m.starts.map(s => lab[s])); assert.ok(small.filter(g => main.has(lab[g[0]])).length >= 3, type + seed);
  }
});
test('동맹, 보호국, 식민지, 독립', () => {
  const G = createGame(opt('ties')); G.S.forEach((s, i) => { grant(G, i, 5); G.S.forEach((_, j) => i !== j && s.met.add(j)); }); const deal = (a, b, pact, more = {}) => { assert.equal(command(G, a, { t: 'offer', to: b, pact, ...more }), ''); assert.equal(command(G, b, { t: 'answer', id: G.offers.at(-1).id, yes: true }), ''); };
  deal(0, 1, ['ally']); assert.notEqual(war(G, 0, 1), ''); assert.equal(war(G, 2, 1), ''); assert.ok(atWar(G, 0, 2)); // 동맹은 함께 싸운다
  command(G, 1, { t: 'peace', to: 2 }); command(G, 2, { t: 'peace', to: 1 }); assert.ok(atWar(G, 1, 2)); assert.equal(command(G, 0, { t: 'answer', id: G.offers.at(-1).id, yes: true }), ''); assert.ok(!atWar(G, 1, 2)); assert.ok(!atWar(G, 0, 2)); run(G, 91); assert.equal(war(G, 0, 2), ''); deal(0, 2, ['peace', 'protect']); assert.equal(G.S[2].lord, 0); assert.notEqual(war(G, 2, 3), '');
  const g = G.S[0].gold; run(G, 5); assert.ok(G.S[0].gold > g); for (let i = 0; i < 8; i++) G.units.push({ ...G.units[1], id: G.nextId++, owner: 0, kind: 'rifleman', path: [] }); assert.equal(command(G, 0, { t: 'colonize', to: 2 }), ''); assert.equal(G.S[2].tie, 'colony');
  assert.equal(war(G, 3, 2), ''); assert.ok(atWar(G, 0, 3)); assert.notEqual(command(G, 2, { t: 'independ' }), ''); G.S[2].unrest = 80; assert.equal(command(G, 2, { t: 'independ' }), ''); assert.equal(G.S[2].lord, -1); assert.ok(atWar(G, 0, 2));
  // 멸망한 국가의 도시를 되돌려 식민지로
  const c = G.cities[4]; G.S[4].alive = false; c.owner = 0; for (const t of c.territory) G.owner[t] = 0; assert.equal(command(G, 0, { t: 'restore', city: c.id }), ''); assert.ok(G.S[4].alive); assert.equal(c.owner, 4); assert.equal(G.S[4].lord, 0);
});
test('개척자는 인구가 줄어도 끝까지 만들어지고, 바로 완성해도 나온다', () => {
  const G = createGame(opt('settle')), c = G.cities[0], n = () => G.units.filter(u => u.owner === 0 && u.kind === 'settler').length, had = n(); c.pop = 2; assert.equal(command(G, 0, { t: 'build', city: c.id, item: 'u:settler' }), ''); assert.notEqual(command(G, 0, { t: 'build', city: c.id, item: 'u:settler' }), '');
  c.pop = 1; G.S[0].gold = 999; assert.equal(command(G, 0, { t: 'buy', city: c.id }), ''); run(G, 1); assert.equal(n(), had + 1); assert.equal(c.pop, 1);
});
test('유닛은 도시 안에 머물지 않고 옆에 서며, 집결지에는 한 부대로 모인다', () => {
  const G = createGame(opt('group')), c = G.cities[0], near = within(G.map, c.tile, 2).filter(t => t !== c.tile && isPassable(G.map, t)), ids = []; for (let i = 0; i < 5; i++) ids.push(addUnit(G, 'warrior', 0, near[i % near.length]).id); addUnit(G, 'scout', 0, near[0]); updateFog(G, 0);
  const of = () => G.units.filter(u => ids.includes(u.id)); assert.equal(command(G, 0, { t: 'move', units: ids, to: c.tile }), ''); run(G, 25); assert.ok(G.units.every(u => u.owner || u.tile !== c.tile)); assert.ok(of().every(u => distance(G.map, u.tile, c.tile) <= 2));
  assert.equal(command(G, 0, { t: 'gather', to: near[1], keep: true }), ''); run(G, 25); assert.ok(of().every(u => u.tile === near[1])); assert.equal(G.S[0].rally, near[1]); c.queue = ['u:warrior']; c.progress = 1e9; run(G, 25); { const l = G.units.filter(u => u.owner === 0 && u.kind === 'warrior'); assert.equal(l.filter(u => u.tile === near[1]).length, Math.min(10, l.length)); assert.ok(l.every(u => distance(G.map, u.tile, near[1]) <= 2)); } command(G, 0, { t: 'gather', to: -1 }); assert.equal(G.S[0].rally, -1);
});
test('항구는 영토에 바다가 있으면 짓고, 육군은 어떤 기술로도 스스로 바다를 건너지 못한다', () => {
  const G = createGame({ seed: 'port', size: 'normal', type: 'isles', players: 8 }), c = G.cities[0], sea = G.map.terrain.findIndex((t, i) => t === T.COAST && G.owner[i] < 0 && neighbors(G.map, i).some(n => !isWater(G.map, n))); grant(G, 0, 3); c.territory = c.territory.filter(t => !isWater(G.map, t)); assert.match(buildProblem(G, c, 'b:harbor'), /바다/); c.territory.push(sea); G.owner[sea] = 0; assert.equal(buildProblem(G, c, 'b:harbor'), '');
  c.b.push('harbor'); grant(G, 0, 8); run(G, 1); for (const k of ['warrior', 'cannon', 'mbt', 'settler', 'missionary']) for (const t of [sea, G.map.terrain.indexOf(T.OCEAN)]) assert.ok(!canEnter(G, 0, k, t)); G.fog[0].fill(1); const u = addUnit(G, 'warrior', 0, c.tile); indexUnits(G); assert.match(command(G, 0, { t: 'move', units: [u.id], to: sea }), /타야/); grant(G, 0, 3); assert.equal(buildProblem(G, c, 'u:galley'), ''); c.queue = ['u:galley']; c.progress = 1e9; run(G, 0.2); assert.equal(G.map.terrain[G.units.find(u => u.kind === 'galley').tile], T.COAST);
});
test('잠긴 기술을 고르면 필요한 기술부터 차례로 연구한다', () => {
  const G = createGame(opt('path')), s = G.S[0]; grant(G, 0, 0); s.era = 1; s.techs = new Set(TECHS.filter(t => t.era === 0).map(t => t.id)); const far = TECHS.find(t => t.era === 1 && t.req.some(r => !s.techs.has(r))) ?? TECHS.filter(t => t.era === 2).find(() => (s.era = 2)); const path = techPath(G, 0, far.id); assert.ok(path.length > 1);
  assert.equal(command(G, 0, { t: 'research', tech: far.id }), ''); for (const t of path) { assert.equal(s.research, t); s.sci = 1e9; run(G, 1); assert.ok(s.techs.has(t)); s.sci = 0; } assert.ok(!s.goal); assert.notEqual(command(G, 0, { t: 'research', tech: TECHS.find(t => t.era === 7).id }), '');
});
test('조건 없는 평화는 점령지를 돌려주고, 영토 할양은 그대로 둔다', () => {
  for (const back of [true, false]) { const G = createGame(opt('back')); G.S.forEach((s, i) => { grant(G, i, 4); G.S.forEach((_, j) => i !== j && s.met.add(j)); }); war(G, 0, 1); const home = G.cities.find(c => c.owner === 1), c = { ...structuredClone({ ...home, y: undefined }), id: 9999, capital: false, tile: home.territory[1], territory: [home.territory[1]], y: { ...home.y } }; home.territory = home.territory.filter(t => t !== c.tile); G.cities.push(c); run(G, 0.1); transferCity(G, c, 0); c.was = 1; assert.equal(occupied(G, 0, 1).length, 1);
    assert.match(peaceTerms(G, { from: 0, to: 1, pact: back ? ['peace'] : ['peace', 'cede'] }, 0).join(), back ? /돌려줍니다/ : /할양/); assert.equal(command(G, 0, { t: 'offer', to: 1, pact: back ? ['peace'] : ['peace', 'cede'] }), ''); assert.equal(command(G, 1, { t: 'answer', id: G.offers.at(-1).id, yes: true }), ''); assert.equal(c.owner, back ? 1 : 0); assert.equal(c.was, undefined); assert.ok(!atWar(G, 0, 1)); }
});
test('식민지는 이름, 색, 국기가 바뀌고 독립하면 돌아온다. 속한 국가도 활동할 수 있다', () => {
  const G = createGame(opt('dress')), n = G.nations[1], was = { ...n }, L = G.nations[0]; G.S.forEach((s, i) => { grant(G, i, 5); s.gold = 5000; G.S.forEach((_, j) => i !== j && s.met.add(j)); }); bind(G, 0, 1, 'protect'); assert.equal(n.name, was.name); assert.equal(n.color, was.color); assert.ok(n.canton);
  bind(G, 0, 1, 'colony'); assert.equal(n.name, `${L.name}령 ${was.name}`); assert.equal(n.color, L.color); assert.ok(n.canton); assert.ok(flagSvg(n).includes(was.color)); const u = G.S[1].unrest; assert.equal(command(G, 1, { t: 'agitate' }), ''); assert.ok(G.S[1].unrest > u); assert.notEqual(command(G, 1, { t: 'agitate' }), ''); assert.equal(command(G, 2, { t: 'stir', to: 1 }), '');
  assert.equal(command(G, 1, { t: 'offer', to: 0, pact: ['raise'] }), ''); assert.equal(command(G, 0, { t: 'answer', id: G.offers.at(-1).id, yes: true }), ''); assert.equal(G.S[1].tie, 'protect'); assert.equal(n.name, was.name); setFree(G, 1); assert.equal(n.color, was.color); assert.ok(!n.canton);
});
test('전쟁, 시대, 외교 반응은 따로 알린다', () => {
  const G = createGame(opt('news')); G.S.forEach((s, i) => { grant(G, i, 4); G.S.forEach((_, j) => i !== j && s.met.add(j)); }); G.events.forEach(e => e.length = 0); war(G, 0, 1); for (const p of [0, 1]) assert.ok(G.events[p].some(e => e.k === 'war')); assert.ok(!G.events[2].some(e => e.k === 'war'));
  link(G, 2, 3); command(G, 2, { t: 'offer', to: 3, pact: ['route'] }); command(G, 3, { t: 'answer', id: G.offers.at(-1).id }); const r = G.events[2].find(e => e.k === 'react'); assert.equal(r.mood, 'no'); assert.equal(r.o, 3); assert.ok(r.about);
});
test('싸우는 유닛은 도시에서 직접 못 뽑고, 1군단은 비어 있다가 구성을 고르면 채워지며, 옛 유닛은 새 유닛으로 바뀐다', () => {
  const G = createGame(opt('auto')), c = G.cities[0], s = G.S[0]; G.noEvents = true; grant(G, 0, 1); s.gold = 1e5; assert.match(command(G, 0, { t: 'build', city: c.id, item: 'u:warrior' }), /군단/); for (const k of ['settler', 'scout']) { c.pop = 3; assert.equal(command(G, 0, { t: 'build', city: c.id, item: 'u:' + k }), ''); } c.queue = [];
  const t = Array.from(G.map.terrain, (_, i) => i).find(i => isPassable(G.map, i) && G.owner[i] < 0 && landsOf(G)[i] === landsOf(G)[c.tile] && distance(G.map, i, c.tile) > 4 && distance(G.map, i, c.tile) < 8 && G.cities.every(x => distance(G.map, x.tile, i) > 4) && findPath(G, 0, 'scout', c.tile, i).length), u = addUnit(G, 'settler', 0, t); assert.equal(command(G, 0, { t: 'found', unit: u.id }), ''); const d = G.cities.at(-1);
  firstCorps(G, 0); const k = s.corps[0]; assert.equal(k.type, ''); assert.deepEqual(k.want, {}); run(G, 5); assert.equal(troops(G, 0, k.id).length, 0); assert.equal(k.order, 'stay'); assert.equal(k.fill, false); assert.equal(command(G, 0, { t: 'corps', do: 'size', id: k.id, n: 8 }), ''); assert.deepEqual(k.want, {}); assert.equal(command(G, 0, { t: 'corps', do: 'type', id: k.id, type: 'def' }), ''); assert.equal(Object.values(k.want).reduce((a, b) => a + b), 8); run(G, 5); assert.equal(c.queue.length, 0); assert.equal(command(G, 0, { t: 'corps', do: 'fill', id: k.id, on: true }), ''); assert.notEqual(command(G, 0, { t: 'corps', do: 'order', id: k.id, order: 'hold', target: 0 }), ''); for (let i = 0; i < 60; i++) { for (const x of [c, d]) x.progress = 1e5; run(G, 1.5); } const l = troops(G, 0, k.id); assert.ok(l.length >= 8 && l.length <= 10, l.length); assert.ok(l.every(u => ![c, d].some(x => x.tile === u.tile)));
  k.fill = false; for (const [x, [, , f]] of Object.entries(KINDS)) for (const n in HOWMANY) { assert.equal(command(G, 0, { t: 'corps', do: 'size', id: k.id, n: +n }), ''); assert.equal(command(G, 0, { t: 'corps', do: 'type', id: k.id, type: x }), ''); assert.equal(Object.values(k.want).reduce((a, b) => a + b), +n); assert.ok(f); }
  command(G, 0, { t: 'corps', do: 'type', id: k.id, type: 'def' }); s.techs.delete(UNITS.pikeman.tech); s.techs.add(UNITS.spearman.tech); assert.ok(recruits(G, 0).includes('spearman')); s.techs.add(UNITS.pikeman.tech); assert.ok(!recruits(G, 0).includes('spearman')); run(G, 6); assert.ok(!k.want.spearman); const h = corpsHtml(G, 0, { id: k.id, mode: 'edit' }, []); assert.match(h, /방어형/); assert.doesNotMatch(h, /물러나는 때|포위하고|undefined/); for (const o of [{ do: 'fall', v: 0.2 }, { do: 'siege', on: true }, { do: 'want', kind: 'warrior', n: 3 }, { do: 'type', type: 'x' }, { do: 'size', n: 9 }]) assert.notEqual(command(G, 0, { t: 'corps', id: k.id, ...o }), ''); assert.equal(command(G, 0, { t: 'corps', do: 'new' }), ''); assert.notEqual(command(G, 0, { t: 'corps', do: 'new' }), '');
});
test('군대 통행: 동맹은 서로, 종주국은 한쪽으로만, 나머지는 협상한 기한 동안', () => {
  const G = pair('pass'); grant(G, 0, 3); grant(G, 1, 3); const D = o => ({ t: 'offer', to: 1, want: { pass: true }, aterm: 300, ...o });
  G.S[0].ally.add(1); G.S[1].ally.add(0); G.S[0].allyEnd[1] = G.S[1].allyEnd[0] = 1e9; assert.ok(mayPass(G, 0, 1) && mayPass(G, 1, 0)); assert.match(command(G, 0, D()), /동맹/); G.S[0].ally.clear(); G.S[1].ally.clear();
  bind(G, 0, 1, 'colony'); assert.ok(mayPass(G, 0, 1)); assert.ok(!mayPass(G, 1, 0)); assert.equal(command(G, 1, { t: 'offer', to: 0, want: { pass: true }, aterm: 300 }), ''); assert.equal(command(G, 0, { t: 'answer', id: G.offers.at(-1).id, yes: true }), ''); assert.ok(mayPass(G, 1, 0)); setFree(G, 1); G.S[0].pass.clear(); G.S[0].passEnd = {};
  assert.ok(!mayPass(G, 0, 1)); assert.equal(command(G, 0, D()), ''); assert.equal(command(G, 1, { t: 'answer', id: G.offers.at(-1).id, yes: true }), ''); assert.ok(mayPass(G, 0, 1)); assert.ok(!mayPass(G, 1, 0)); const H = createGame(opt('pass')); applySnapshot(H, 0, structuredClone(snapshotFor(G, 0, {}))); assert.ok(mayPass(H, 0, 1)); assert.doesNotMatch(nationHtml(H, 0, 1, []), /undefined|NaN/);
  run(G, 301); assert.ok(!mayPass(G, 0, 1)); G.offers = []; assert.equal(command(G, 0, D()), ''); command(G, 1, { t: 'answer', id: G.offers.at(-1).id, yes: true }); const r = G.S[0].rel[1]; command(G, 1, { t: 'pass', to: 0, on: false }); assert.ok(!mayPass(G, 0, 1)); assert.ok(G.S[0].rel[1] < r - 15); G.S[1].rel[0] = -40; assert.ok(judge(G, 1, { ...cleanDeal(D()), from: 0, to: 1 }) < 0);
});
test('건물은 도시 영토의 고른 칸에 짓고, 한 칸에는 하나만 들어간다', () => {
  const G = createGame(opt('site')), c = G.cities[0], go = (id, at) => command(G, 0, { t: 'build', city: c.id, item: 'b:' + id, at }); G.S.forEach((s, i) => { grant(G, i, 3); s.gold = 1e5; }); run(G, 0.1);
  const free = sitesOf(G, c, 'monument'); assert.ok(free.length > 3); assert.ok(!free.includes(c.tile)); assert.ok(free.every(t => c.territory.includes(t) && isPassable(G.map, t)));
  for (const bad of [c.tile, G.owner.findIndex(o => o < 0), G.cities[1].tile, -1, 1e9, 1.5, 'x']) assert.notEqual(go('monument', bad), '', String(bad)); assert.equal(c.bq.length, 0); assert.deepEqual(c.at, {});
  const [a, b] = free; assert.equal(go('monument', a), ''); assert.equal(onTile(c, a), 'monument'); assert.notEqual(go('granary', a), ''); assert.equal(go('granary', b), ''); assert.equal(worksOf(G, c).length, 2);
  command(G, 0, { t: 'cancel', city: c.id, line: 'b', at: 1 }); assert.equal(onTile(c, b), undefined); c.bp = 1e9; run(G, 0.2); assert.ok(c.b.includes('monument')); assert.equal(c.at.monument, a); assert.notEqual(go('granary', a), '');
  assert.equal(command(G, 0, { t: 'raze', city: c.id, id: 'monument' }), ''); assert.equal(onTile(c, a), undefined); assert.equal(go('granary', a), ''); run(G, 1);
  const mine = snapshotFor(G, 0, {}), it = mine.c.find(r => r[0] === c.id); assert.ok(it); G.fog[1].fill(2); G.known[1].add(c.id); const other = snapshotFor(G, 1, {}); assert.ok(other.h?.length); assert.ok(JSON.stringify(other.h).includes('granary'));
  transferCity(G, c, 1); assert.equal(onTile(c, a), undefined); const far = sitesOf(G, c, 'monument'); assert.ok(far.includes(a));
});
test('도시마다 집결지를 정하면 새 유닛이 그곳으로 가고, 없으면 도시 옆에 나온다', () => {
  const G = createGame(opt('rally')), c = G.cities[0], to = within(G.map, c.tile, 2).find(t => distance(G.map, t, c.tile) === 2 && isPassable(G.map, t)), make = () => { c.queue = ['u:warrior']; c.progress = 1e9; run(G, 0.2); return G.units.at(-1); };
  assert.equal(distance(G.map, make().tile, c.tile), 1); assert.equal(command(G, 0, { t: 'rally', city: c.id, to }), ''); const u = make(); run(G, 20); assert.equal(u.tile, to); assert.notEqual(command(G, 0, { t: 'rally', city: G.cities[1].id, to }), ''); command(G, 0, { t: 'rally', city: c.id, to: -1 }); assert.equal(distance(G.map, make().tile, c.tile), 1);
});
test('기술표: 모든 기술이 자기 자리에 있고 선이 빠짐없이 이어진다', () => {
  const seen = new Set(); for (const t of TECHS) { const k = treeCol(t) + '/' + TREE_ROW[t.id]; assert.ok(TREE_ROW[t.id] >= 0 && !seen.has(k), t.id); seen.add(k); for (const r of t.req) assert.ok(treeCol(TECH[r]) < treeCol(t)); } assert.equal(TREE_LINES.length, TECHS.reduce((a, t) => a + t.req.length, 0)); assert.ok(TREE_LINES.every(l => !l.d.includes('NaN')));
});

test('동맹 유효기한: 정한 때에 끝나고, 연장할 수 있다', () => {
  const G = createGame(opt('term')); G.S.forEach((s, i) => { grant(G, i, 5); G.S.forEach((_, j) => i !== j && s.met.add(j)); });
  const ally = (a, b, aterm) => { const why = command(G, a, { t: 'offer', to: b, pact: ['ally'], aterm }); return why || command(G, b, { t: 'answer', id: G.offers.at(-1).id, yes: true }); };
  assert.equal(ally(0, 1, 300), ''); assert.equal(G.S[1].allyEnd[0], G.tick + 300 * 20); run(G, 60); assert.equal(ally(0, 1, 600), ''); assert.notEqual(ally(0, 1, 300), '');
  const end = G.S[0].allyEnd[1]; assert.ok(end > G.tick + 200 * 20); const rel = G.S[1].rel[0]; G.S[0].allyEnd[1] = G.S[1].allyEnd[0] = G.tick + 30 * 20; run(G, 5); assert.ok(G.S[0].ally.has(1)); assert.ok(G.events[0].some(t => String(t).includes('1분 뒤')));
  run(G, 30); assert.ok(!G.S[0].ally.has(1) && !G.S[1].ally.has(0)); assert.ok(G.S[1].rel[0] > rel - 25); assert.notEqual(war(G, 0, 1), '');
  G.S[0].allyEnd = {}; run(G, 91); assert.equal(ally(0, 1, -1), ''); assert.equal(G.S[0].allyEnd[1], G.tick + 600 * 20); // 기한 없는 동맹은 없다
});

test('점령지: 전쟁이 끝날 때까지 유닛은 못 만들고 건물은 짓는다', () => {
  for (const gone of [false, true]) {
    const G = createGame(opt('held')); G.S.forEach((s, i) => { grant(G, i, 4); s.faith = 5000; G.S.forEach((_, j) => i !== j && s.met.add(j)); }); war(G, 0, 1); const c = G.cities.find(c => c.owner === 1); if (!gone) { const x = G.cities.find(c => c.owner === 2); x.owner = 1; }
    transferCity(G, c, 0); c.was = 1; c.pop = 5; run(G, 2); assert.equal(c.was, 1); for (const k of ['warrior', 'settler', 'scout']) assert.match(command(G, 0, { t: 'build', city: c.id, item: 'u:' + k }), /점령지/);
    c.r = 0; c.b = ['shrine']; assert.match(command(G, 0, { t: 'missionary', city: c.id }), /점령지/); c.r = -1; assert.equal(command(G, 0, { t: 'build', city: c.id, item: 'b:monument' }), ''); c.bq = []; 
    if (gone) G.S[1].alive = false; else { assert.equal(command(G, 0, { t: 'offer', to: 1, pact: ['peace', 'cede'] }), ''); assert.equal(command(G, 1, { t: 'answer', id: G.offers.at(-1).id, yes: true }), ''); }
    run(G, 1.1); assert.equal(c.owner, 0); assert.equal(c.was, undefined); c.queue = []; assert.equal(command(G, 0, { t: 'build', city: c.id, item: 'u:scout' }), '');
  }
});

test('배에 육군을 태우고 바닷가에 내린다', () => {
  const G = createGame({ seed: 'ferry', size: 'large', type: 'isles', speed: 'normal', players: 8 }), { map } = G, coast = t => map.terrain[t] === 1, dry = t => isPassable(map, t); G.S.forEach((s, i) => grant(G, i, 3));
  for (const f of G.fog) f.fill(1); G.units = []; const near = t => neighbors(map, t).filter(dry);
  const start = map.terrain.findIndex((_, t) => coast(t) && near(t).length > 1 && G.owner[near(t)[0]] < 0), ship = addUnit(G, 'galley', 0, start), men = Array.from({ length: 6 }, () => addUnit(G, 'spearman', 0, near(start)[0])); indexUnits(G);
  assert.equal(command(G, 0, { t: 'load', units: [ship.id] }), ''); run(G, 1); assert.equal(men.filter(u => u.in === ship.id).length, 5); assert.notEqual(command(G, 0, { t: 'board', units: [men.find(u => !u.in).id] }), ''); assert.notEqual(command(G, 0, { t: 'move', units: [men.find(u => u.in).id], to: near(start)[1] }), '');
  const goal = map.terrain.findIndex((_, t) => dry(t) && G.owner[t] < 0 && distance(map, t, start) > 6 && distance(map, t, start) < 25 && neighbors(map, t).some(n => coast(n) && findPath(G, 0, 'galley', start, n).length)); assert.ok(goal >= 0);
  assert.equal(command(G, 0, { t: 'move', units: [ship.id], to: goal }), ''); run(G, 3); assert.ok(men.filter(u => u.in).every(u => u.tile === ship.tile)); run(G, 90); const out = men.filter(u => distance(map, u.tile, goal) <= 1); assert.equal(out.length, 5); assert.ok(men.every(u => !u.in)); assert.ok(UNITS.galley.hold < UNITS.frigate.hold && UNITS.frigate.hold < UNITS.battleship.hold);
  assert.equal(command(G, 0, { t: 'move', units: out.map(u => u.id), to: ship.tile }), ''); run(G, 12); assert.equal(men.filter(u => u.in).length, 5); const s = snapshotFor(G, 0, {}); assert.equal(s.u.filter(r => r[9] === ship.id).length, 5); G.fog[1].fill(2); assert.equal(snapshotFor(G, 1, {}).u.filter(r => r[2] === 0).length, 2);
  assert.equal(command(G, 0, { t: 'unload', units: [ship.id] }), ''); run(G, 3); assert.ok(men.every(u => !u.in && dry(u.tile))); command(G, 0, { t: 'load', units: [ship.id] }); run(G, 2); assert.ok(men.some(u => u.in)); assert.equal(command(G, 0, { t: 'disband', units: [ship.id] }), ''); assert.equal(G.units.length, 1);
});
test('보호국과 식민지는 협박으로만, 과학과 신앙은 거래하지 않는다', () => {
  const G = createGame(opt('threat')); G.S.forEach((s, i) => { grant(G, i, 5); Object.assign(s, { gold: 900, sci: 900, faith: 900 }); G.S.forEach((_, j) => i !== j && s.met.add(j)); });
  for (const pact of [['protect'], ['colony'], ['submit']]) assert.notEqual(command(G, 0, { t: 'offer', to: 1, pact }), '');
  assert.equal(command(G, 0, { t: 'offer', to: 1, pact: ['colony'], threat: true }), ''); assert.equal(command(G, 1, { t: 'answer', id: G.offers.at(-1).id, yes: true }), ''); assert.equal(G.S[1].tie, 'colony');
  assert.equal(command(G, 0, { t: 'offer', to: 2, pact: ['protect'], threat: true }), ''); assert.equal(command(G, 2, { t: 'answer', id: G.offers.at(-1).id, yes: true }), ''); assert.equal(G.S[2].tie, 'protect');
  assert.equal(command(G, 3, { t: 'offer', to: 4, give: { sci: 500, gold: 300 } }), ''); assert.equal(G.offers.at(-1).give.sci, 0); assert.notEqual(command(G, 3, { t: 'offer', to: 4, give: { faith: 50, pf: 5 } }), ''); assert.equal(command(G, 3, { t: 'offer', to: 4, give: { gold: 300 } }), ''); assert.ok(judge(G, 4, G.offers.at(-1)) > 0);
  const ids = G.units.filter(u => u.owner === 5).map(u => u.id), foe = G.units.find(u => u.owner === 6).id; assert.equal(command(G, 5, { t: 'disband', units: [...ids, foe] }), ''); assert.ok(!G.units.some(u => u.owner === 5)); assert.ok(G.units.some(u => u.id === foe));
});

test('같은 유닛은 한 칸에 뭉쳐 다니고, 도시를 칠 때도 흩어지지 않는다', () => {
  const G = createGame({ seed: 'squad', size: 'large', type: 'pangaea', speed: 'normal', players: 8 }), { map } = G; G.S.forEach((s, i) => { grant(G, i, 6); G.S.forEach((_, j) => i !== j && s.met.add(j)); }); G.units = []; G.fog[0].fill(1); G.S[0].gold = 1e6; G.S[1].pass.add(0);
  const foe = G.cities[1], dry = within(map, foe.tile, 7).filter(t => isPassable(map, t) && !G.cityAt.get(t) && distance(map, t, foe.tile) >= 4 && findPath(G, 0, 'tank', t, foe.tile).length), base = dry[0]; assert.ok(base !== undefined);
  const spots = within(map, base, 2).filter(t => isPassable(map, t) && !G.cityAt.get(t)), tanks = Array.from({ length: 7 }, (_, i) => addUnit(G, 'tank', 0, spots[i % spots.length])), guns = [0, 1].map(i => addUnit(G, 'artillery', 0, spots[i])), all = [...tanks, ...guns]; indexUnits(G);
  const heaps = () => { const m = new Map(); for (const u of G.units.filter(u => u.owner === 0 && !G.cityAt.get(u.tile))) m.set(u.tile, [...(m.get(u.tile) ?? []), u.kind]); return [...m.values()]; }, clean = () => heaps().every(l => new Set(l).size === 1 && l.length <= (UNITS[l[0]].pack ?? 10));
  assert.equal(command(G, 0, { t: 'move', units: all.map(u => u.id), to: base }), ''); run(G, 30); assert.ok(clean()); assert.deepEqual(heaps().filter(l => l[0] === 'tank').map(l => l.length).sort(), [2, 5]); assert.equal(heaps().filter(l => l[0] === 'artillery').length, 1);
  const men = [0, 1, 2, 3].map(() => addUnit(G, 'rifleman', 0, guns[0].tile)), full = tanks.find(u => tanks.filter(x => x.tile === u.tile).length === 5).tile; run(G, 15); assert.ok(clean()); assert.equal(command(G, 0, { t: 'move', units: men.map(u => u.id), to: full }), ''); run(G, 20); assert.ok(clean()); assert.ok(men.every(u => u.tile === men[0].tile && u.tile !== full && distance(map, u.tile, full) <= 2)); assert.equal(tanks.filter(u => u.tile === full).length, 5); // 전차 부대가 있는 칸에 소총병은 겹쳐 서지 못한다
  assert.equal(war(G, 0, 1), ''); G.known[0].add(foe.id); foe.b.push('walls'); assert.equal(command(G, 0, { t: 'move', units: all.map(u => u.id), to: foe.tile }), ''); let fought = 0;
  for (let i = 0; i < 200 * SEC && foe.owner === 1; i++) { foe.hp = Math.max(foe.hp, i < 45 * SEC ? 120 : 0); step(G); for (const u of G.units) if (u.owner === 0) u.hp = 100; const near = tanks.filter(u => u.last === G.tick && distance(map, u.tile, foe.tile) === 1); if (near.length) { fought++; assert.ok(new Set(tanks.filter(u => distance(map, u.tile, foe.tile) === 1 && !u.progress).map(u => u.tile)).size <= 2); } }
  assert.ok(fought > 0); assert.equal(foe.owner, 0); run(G, 10); assert.ok(clean()); assert.ok(G.units.every(u => u.tile !== foe.tile)); assert.ok(G.units.filter(u => u.owner === 0 && distance(map, u.tile, foe.tile) === 1).length > 1);
});
test('AI 국가는 바다 건너 적에게 군대를 배에 태워 보낸다', () => {
  const G = createGame({ seed: 'landing', size: 'large', type: 'isles', speed: 'normal', players: 12 }), { map } = G, id = new Int32Array(map.terrain.length).fill(-1); let k = 0;
  for (let i = 0; i < id.length; i++) if (id[i] < 0 && !isWater(map, i)) { const q = [i]; id[i] = k; for (let j = 0; j < q.length; j++) for (const t of neighbors(map, q[j])) if (id[t] < 0 && !isWater(map, t)) { id[t] = k; q.push(t); } k++; }
  const wet = c => neighbors(map, c.tile).some(t => map.terrain[t] === T.COAST), pair = G.cities.flatMap(a => G.cities.filter(b => id[a.tile] !== id[b.tile] && wet(a)).map(b => [distance(map, a.tile, b.tile), a, b])).sort((a, b) => a[0] - b[0])[0]; assert.ok(pair); const [, a, b] = pair, p = a.owner, o = b.owner;
  G.S.forEach((s, i) => grant(G, i, 5)); G.fog[p].fill(1); G.known[p].add(b.id); G.S[p].met.add(o); G.S[o].met.add(p); G.S[p].war.add(o); G.S[o].war.add(p); G.S[p].since[o] = G.S[o].since[p] = 0; G.S[p].gold = 1e5; a.b.push('harbor');
  const dock = neighbors(map, a.tile).find(t => map.terrain[t] === T.COAST), men = Array.from({ length: 7 }, () => addUnit(G, 'rifleman', p, a.tile)); for (let i = 0; i < 2; i++) addUnit(G, 'frigate', p, dock); indexUnits(G); const rode = new Set(), landed = new Set();
  for (let i = 0; i < 300 * SEC && landed.size < 3; i++) { step(G); runAI(G, q => q === p); for (const u of men) { if (u.in) rode.add(u.id); if (rode.has(u.id) && !u.in && id[u.tile] === id[b.tile]) landed.add(u.id); } }
  assert.ok(rode.size >= 3, '탄 수 ' + rode.size); assert.ok(landed.size >= 3, '내린 수 ' + landed.size);
});
test('종류가 다른 유닛을 도시로 보내면 도시 둘레의 칸에 종류마다 나눠 선다', () => {
  const G = createGame(opt('mixed')), c = G.cities[0]; grant(G, 0, 6); G.S[0].gold = 1e6; G.units = []; G.fog[0].fill(1); const near = neighbors(G.map, c.tile).filter(t => isPassable(G.map, t) && !isWater(G.map, t));
  const kinds = ['tank', 'tank', 'rifleman', 'rifleman', 'rifleman', 'artillery', 'archer', 'cavalry'], l = kinds.map((k, i) => addUnit(G, k, 0, near[i % near.length])); G.S[0].era = 6; indexUnits(G);
  assert.equal(command(G, 0, { t: 'move', units: l.map(u => u.id), to: c.tile }), ''); run(G, 60); assert.ok(l.every(u => u.tile !== c.tile && distance(G.map, u.tile, c.tile) <= 3)); for (const a of l) for (const b of l) if (a.tile === b.tile) assert.equal(a.kind, b.kind);
});
const plain = G => G.cities.forEach(c => { c.capital = false; }); // 수도의 유지비 면제를 빼고 잰다
test('유닛마다 체력과 공격 속도가 다르고, 비싼 유닛일수록 유지비가 많이 든다', () => {
  const army = Object.keys(UNITS).filter(k => UNITS[k].str); assert.ok(army.every(k => UNITS[k].hp > 0 && UNITS[k].rate > 0 && UNITS[k].hit > 0)); assert.ok(new Set(army.map(k => UNITS[k].hp)).size > 15); assert.ok(new Set(army.map(k => UNITS[k].rate)).size > 7);
  for (const k of army) { const up = UNITS[k].up; if (up) { assert.ok(might(up) > might(k), k); assert.ok(keep(up) > keep(k), k); } }
  const G = createGame(opt('health')), c = G.cities[0]; plain(G); grant(G, 0, 6); G.units = []; G.S[0].gold = 1e6; G.fog[0].fill(1); const u = addUnit(G, 'cavalry', 0, c.tile); assert.equal(u.hp, UNITS.cavalry.hp); u.hp /= 2; indexUnits(G);
  run(G, 5); const was = u.hp; run(G, 30); assert.ok(u.hp > was && u.hp <= UNITS.cavalry.hp); run(G, 60); assert.equal(u.hp, UNITS.cavalry.hp);
  u.kind = 'rifleman'; u.hp = UNITS.rifleman.hp / 2; if (command(G, 0, { t: 'upgrade', unit: u.id }) === '') assert.ok(Math.abs(u.hp - UNITS.infantry.hp / 2) < 1e-6);
  G.units = []; for (let i = 0; i < 12; i++) addUnit(G, 'warrior', 0, c.tile); assert.equal(upkeep(G, 0), 0); addUnit(G, 'mbt', 0, c.tile); const a = upkeep(G, 0); G.units.pop(); addUnit(G, 'warrior', 0, c.tile); assert.ok(a > upkeep(G, 0) * 20);
});
test('도시 유지비는 인구에 비례하고, 한 도시에 건물이 많을수록 빠르게 는다', () => {
  const G = createGame(opt('keep')), c = (plain(G), G.cities[0]), all = Object.keys(BUILDINGS), at = n => { c.b = all.slice(0, n); return cityKeep(c).b; }; assert.ok(at(1) > 0); assert.ok(at(5) > at(1) * 5); assert.ok(at(10) > at(5) * 2); c.b = []; c.pop = 4; const p = cityKeep(c).pop; c.pop = 8; assert.ok(Math.abs(cityKeep(c).pop - p * 2) < 1e-9);
  grant(G, 0, 3); const net = b => { c.b = b; run(G, 1); return G.S[0].inc.gold; }, none = net([]), some = net(['walls', 'monument', 'shrine', 'granary', 'quarry']); assert.ok(some < none); recalc(G, c);
  const html = cityHtml(G, 0, c); assert.match(html, /유지비 <b>−/); assert.match(html, /건물 5개/); assert.match(guideHtml(G, 0), /건물 유지비/); assert.equal(command(G, 0, { t: 'raze', city: c.id, id: 'walls' }), ''); assert.equal(c.b.length, 4); assert.notEqual(command(G, 1, { t: 'raze', city: c.id, id: 'quarry' }), '');
  G.S[0].research = 'gunpowder'; G.S[0].sci = 1234; assert.match(topHtml(G, 0), /1,234/);
});
test('여러 부대가 함께 가도 한 칸에 정한 수보다 많이 쌓이지 않는다', () => {
  const G = createGame({ ...opt('squad'), size: 'large' }), { map } = G, c = G.cities[0]; grant(G, 0, 6); G.units = []; G.fog[0].fill(1); const l = Array.from({ length: 30 }, () => addUnit(G, 'cavalry', 0, c.tile)); indexUnits(G);
  const to = within(map, c.tile, 8).filter(t => isPassable(map, t) && distance(map, t, c.tile) >= 7 && findPath(G, 0, 'cavalry', c.tile, t).length)[0]; assert.equal(command(G, 0, { t: 'move', units: l.map(u => u.id), to }), ''); let long = 0;
  for (let i = 0; i < 100 * SEC; i++) { step(G); const n = new Map(); for (const u of l) if (!G.cityAt.get(u.tile)) n.set(u.tile, (n.get(u.tile) ?? 0) + 1); if (Math.max(0, ...n.values()) > packOf('cavalry') * 2) long++; } assert.ok(long < SEC, '넘친 시간 ' + long); const end = new Map(); for (const u of l) end.set(u.tile, (end.get(u.tile) ?? 0) + 1); assert.ok([...end].every(([t, n]) => t === c.tile || n <= packOf('cavalry')));
});
test('평화 협상은 동맹이 모두 동의해야 이루어지고, 보호국과 식민지는 종주국을 따른다', () => {
  const start = () => { const G = createGame(opt('bloc')); G.S.forEach((s, i) => { grant(G, i, 5); G.S.forEach((_, j) => i !== j && s.met.add(j)); }); bind(G, 1, 3, 'protect'); bind(G, 0, 4, 'colony'); for (const [a, b] of [[1, 2], [0, 5]]) { G.S[a].ally.add(b); G.S[b].ally.add(a); G.S[a].allyEnd[b] = G.S[b].allyEnd[a] = 1e12; } assert.equal(war(G, 0, 1), ''); assert.equal(war(G, 5, 2), ''); return G; };
  let G = start(); for (const [a, b] of [[0, 1], [0, 2], [0, 3], [4, 1], [4, 2], [5, 2], [5, 1]]) assert.ok(atWar(G, a, b), a + ' ' + b);
  assert.notEqual(command(G, 3, { t: 'offer', to: 0, pact: ['peace'] }), ''); assert.equal(command(G, 0, { t: 'offer', to: 1, pact: ['peace'] }), ''); let x = G.offers.at(-1); assert.deepEqual([...x.need].sort(), [1, 2, 5]); assert.equal(mailOf(G, 3).length, 0); assert.equal(mailOf(G, 2).length, 1); assert.match(askHtml(G, 2, false), /동의/); assert.ok(snapshotFor(G, 5, {}).d[0].some(o => o.id === x.id));
  for (const p of [1, 5]) assert.equal(command(G, p, { t: 'answer', id: x.id, yes: true }), ''); assert.ok(atWar(G, 0, 1)); assert.equal(mailOf(G, 1).length, 0); assert.equal(command(G, 2, { t: 'answer', id: x.id, yes: true }), ''); assert.ok(G.S.every(s => !s.war.size));
  G = start(); command(G, 0, { t: 'offer', to: 1, pact: ['peace'] }); x = G.offers.at(-1); command(G, 1, { t: 'answer', id: x.id, yes: true }); command(G, 2, { t: 'answer', id: x.id }); assert.equal(G.offers.length, 0); assert.ok(atWar(G, 0, 1) && atWar(G, 4, 3));
  command(G, 0, { t: 'offer', to: 1, pact: ['peace'] }); x = G.offers.at(-1); for (const p of [1, 5]) command(G, p, { t: 'answer', id: x.id, yes: true }); run(G, 95); assert.equal(G.offers.length, 0); assert.ok(atWar(G, 0, 1)); // 끝까지 답하지 않으면 거절한 것과 같다
});
test('핑은 동맹국, 종주국, 보호국, 식민지에게만 보인다', () => {
  const G = createGame(opt('ping')); G.S.forEach((s, i) => { grant(G, i, 5); G.S.forEach((_, j) => i !== j && s.met.add(j)); }); const got = p => G.events[p].filter(e => e.k === 'ping').length; assert.notEqual(command(G, 0, { t: 'ping', to: 5, kind: 'atk' }), '');
  G.S[0].ally.add(1); G.S[1].ally.add(0); G.S[0].allyEnd[1] = G.S[1].allyEnd[0] = 1e12; bind(G, 0, 2, 'colony'); assert.equal(command(G, 0, { t: 'ping', to: 5, kind: 'atk' }), ''); assert.deepEqual([0, 1, 2, 3].map(got), [1, 1, 1, 0]); assert.notEqual(command(G, 0, { t: 'ping', to: 5, kind: 'atk' }), ''); run(G, 1.1); assert.equal(command(G, 2, { t: 'ping', to: 9, kind: 'def' }), ''); assert.deepEqual([0, 1, 2].map(got), [2, 1, 2]);
  assert.notEqual(command(G, 1, { t: 'ping', to: -4, kind: 'atk' }), ''); assert.notEqual(command(G, 1, { t: 'ping', to: 4, kind: 'constructor' }), '');
});

const world = seed => { const G = createGame(opt(seed)); G.S.forEach((s, i) => { grant(G, i, 5); Object.assign(s, { gold: 2000, sci: 0 }); G.S.forEach((_, j) => i !== j && s.met.add(j)); }); return G; }, agree = (G, a, b, d) => command(G, a, { t: 'offer', to: b, ...d }) || command(G, b, { t: 'answer', id: G.offers.at(-1).id, yes: true });
test('평화 협상: 할양과 식민지는 따로 정하고 함께 요구할 수 있다. 할양이 없으면 땅은 돌아간다', () => {
  for (const cede of [true, false]) { const G = world('cede'); war(G, 0, 1); const home = G.cities.find(c => c.owner === 1), c = { ...home, at: {}, y: { ...home.y }, id: 9999, capital: false, tile: home.territory[1], territory: [home.territory[1]], b: [], queue: [], bq: [] }; home.territory = home.territory.filter(t => t !== c.tile); G.cities.push(c); run(G, 0.1); transferCity(G, c, 0); c.was = 1;
    assert.equal(agree(G, 0, 1, { pact: ['peace', 'colony', ...(cede ? ['cede'] : [])] }), ''); assert.equal(c.owner, cede ? 0 : 1); assert.equal(G.S[1].lord, 0); assert.equal(G.S[1].tie, 'colony'); assert.ok(!atWar(G, 0, 1)); }
  const G = world('cede'); assert.notEqual(command(G, 0, { t: 'offer', to: 1, pact: ['colony'] }), ''); assert.notEqual(command(G, 0, { t: 'offer', to: 1, pact: ['cede'] }), '');
});
test('조공: 종주국이 종류와 양을 정하고, 속한 국가는 줄여 달라고 제안한다', () => {
  const G = world('tax'), T = (gold, sci, cul = 0, faith = 0, res = {}) => ({ gold, sci, cul, faith, res }); bind(G, 0, 1, 'colony'); assert.notEqual(command(G, 2, { t: 'tax', to: 1, tax: T(10, 0) }), ''); assert.notEqual(command(G, 0, { t: 'tax', to: 1, tax: T(90, 0) }), ''); assert.notEqual(command(G, 0, { t: 'tax', to: 1 }), '');
  G.map.resource[G.cities[1].territory.find(t => t !== G.cities[1].tile)] = 7; assert.equal(command(G, 0, { t: 'tax', to: 1, tax: T(0, 50, 20, 10, { iron: 1 }) }), ''); assert.equal(G.S[0].imp.iron, 1); assert.equal(G.S[1].imp.iron, -1); run(G, 3); const b = G.S[1].base; assert.ok(Math.abs(G.S[1].inc.sci - b.sci * 0.5) < 1e-6); assert.ok(Math.abs(G.S[1].inc.cul - b.cul * 0.8) < 1e-6);
  assert.notEqual(agree(G, 1, 0, { pact: ['ease'], tax: T(60, 50) }), ''); assert.notEqual(command(G, 1, { t: 'offer', to: 0, pact: ['ease'] }), ''); assert.equal(agree(G, 1, 0, { pact: ['ease'], tax: T(0, 10) }), ''); assert.deepEqual(G.S[1].tax, T(0, 10)); assert.ok(!(G.S[0].imp.iron > 0));
  const w = JSON.parse(JSON.stringify(snapshotFor(G, 0, {}))); assert.equal(w.n[1][10], 'colony'); assert.ok(JSON.stringify(w.n[1]).includes('"sci":10')); setFree(G, 1); assert.equal(G.S[1].tax, null);
  const grow = t => { const G = world('tax'); bind(G, 0, 1, 'colony'); G.S[1].tax = t; const u = G.S[1].unrest; run(G, 60); return G.S[1].unrest - u; }; assert.ok(grow(T(70, 70)) > grow(T(20, 0)) * 3);
});
test('독립 지원: 자금, 의용군, 함께 싸우겠다는 약속', () => {
  const G = world('aid'); bind(G, 0, 1, 'colony'); const g = G.S[1].gold, u = G.S[1].unrest; assert.equal(command(G, 2, { t: 'stir', to: 1, gold: 800 }), ''); assert.equal(G.S[1].gold, g + 800); assert.ok(G.S[1].unrest >= u + 12); assert.notEqual(command(G, 0, { t: 'stir', to: 1 }), '');
  for (let i = 0; i < 4; i++) addUnit(G, 'musketeer' in UNITS ? 'musketeer' : 'spearman', 2, G.cities[2].tile); run(G, 6); const kind = G.units.at(-1).kind, n = p => G.units.filter(u => u.owner === p && u.kind === kind).length, a = n(2), b = n(1); assert.notEqual(command(G, 2, { t: 'volunteer', to: 1, kinds: { [kind]: 7 } }), ''); assert.notEqual(command(G, 2, { t: 'volunteer', to: 1, kinds: { __proto__: 1 } }), ''); assert.equal(command(G, 2, { t: 'volunteer', to: 1, kinds: { [kind]: 3 } }), ''); assert.equal(n(2), a - 3); assert.equal(n(1), b + 3);
  assert.equal(command(G, 2, { t: 'vow', to: 1 }), ''); G.S[1].unrest = 45; assert.equal(command(G, 1, { t: 'independ' }), ''); assert.ok(atWar(G, 1, 0) && atWar(G, 2, 0)); assert.equal(G.S[1].revolt, 0); run(G, 61); assert.equal(command(G, 3, { t: 'stir', to: 1 }), ''); assert.equal(command(G, 3, { t: 'vow', to: 1 }), ''); assert.ok(atWar(G, 3, 0));
});
test('종주국은 식민지 도시에서 유닛과 건물을 직접 만든다', () => {
  const G = world('run'), c = G.cities.find(c => c.owner === 1); assert.notEqual(command(G, 0, { t: 'build', city: c.id, item: 'u:scout' }), ''); bind(G, 0, 1, 'protect'); assert.notEqual(command(G, 0, { t: 'build', city: c.id, item: 'u:scout' }), ''); bind(G, 0, 1, 'colony'); c.pop = 3;
  assert.equal(command(G, 1, { t: 'build', city: c.id, item: 'u:settler:0' }), ''); assert.equal(c.queue[0], 'u:settler'); assert.equal(command(G, 0, { t: 'build', city: c.id, item: 'u:scout' }), ''); assert.equal(c.queue[1], 'u:scout:0'); const n = p => G.units.filter(u => u.owner === p && u.kind === 'scout').length, a = n(0), b = n(1);
  const g0 = G.S[0].gold; c.progress = 1e9; run(G, 0.2); assert.equal(command(G, 0, { t: 'buy', city: c.id }), ''); assert.ok(G.S[0].gold < g0); run(G, 0.2); assert.equal(n(0), a + 1); assert.equal(n(1), b); assert.notEqual(G.units.at(-1).tile, c.tile);
  const at = sitesOf(G, c, 'monument')[0]; assert.equal(command(G, 0, { t: 'build', city: c.id, item: 'b:monument', at }), ''); c.bp = 1e9; run(G, 0.2); assert.ok(c.b.includes('monument')); assert.ok(snapshotFor(G, 0, {}).q.some(q => q[0] === c.id)); assert.ok(!snapshotFor(G, 2, {}).q.some(q => q[0] === c.id));
  command(G, 0, { t: 'build', city: c.id, item: 'u:scout' }); setFree(G, 1); c.progress = 1e9; run(G, 0.2); assert.equal(n(0), a + 1); assert.equal(n(1), b + 1);
});
test('협박: 속한 국가를 넘기거나 독립시키기, 동맹 깨기', () => {
  const G = world('press'); bind(G, 1, 2, 'colony'); bind(G, 1, 3, 'protect'); G.S[2].tax = { gold: 10, sci: 0, cul: 0, faith: 0, res: {} }; for (const [a, b] of [[1, 4]]) { G.S[a].ally.add(b); G.S[b].ally.add(a); G.S[a].allyEnd[b] = G.S[b].allyEnd[a] = G.tick + 1e5; }
  assert.notEqual(command(G, 0, { t: 'offer', to: 1, threat: true, want: { sub: 5 } }), ''); assert.notEqual(command(G, 0, { t: 'offer', to: 1, threat: true, want: { part: 5 } }), ''); assert.equal(agree(G, 0, 1, { threat: true, want: { sub: 2, rid: 3, part: 4 } }), '');
  assert.equal(G.S[2].lord, 0); assert.equal(G.S[2].tie, 'colony'); assert.equal(G.S[2].tax.gold, 10); assert.equal(G.S[3].lord, -1); assert.ok(!G.S[1].ally.has(4) && !G.S[4].ally.has(1));
  for (const x of [{ want: { sub: '__proto__', part: -2, rid: 1.5 } }]) assert.notEqual(command(G, 0, { t: 'offer', to: 5, threat: true, ...x }), '');
});

test('포교금지령: 켜면 우리 군대가 이교도 선교사를 처형하고, 그 종교를 믿는 국가의 호감이 떨어진다', () => {
  const make = ban => { const G = world('ban'); for (const s of G.S) s.faith = 5000; assert.equal(command(G, 1, { t: 'religion', id: 'harvest' }), ''); assert.equal(command(G, 0, { t: 'religion', id: 'zeal' }), ''); G.S[2].creed = G.S[2].r = 0; G.cities.find(c => c.owner === 2).f = [100]; run(G, 6); const c = G.cities[0]; G.units = []; const spot = neighbors(G.map, c.tile).filter(t => isPassable(G.map, t)), g = addUnit(G, 'spearman', 0, c.tile), u = addUnit(G, 'missionary', 1, spot[0]); u.n = 3; u.r = 0; indexUnits(G); if (ban) assert.equal(command(G, 0, { t: 'ban', on: true }), ''); return { G, c, g, u, spot }; };
  let { G, u, c } = make(true); const r1 = G.S[1].rel[0], r2 = G.S[2].rel[0], r3 = G.S[3].rel[0]; assert.equal(snapshotFor(G, 1, {}).n[0][26], 1); run(G, 4); assert.ok(!G.units.includes(u)); assert.ok(G.S[1].rel[0] < r1 - 25); assert.ok(G.S[2].rel[0] < r2 - 10); assert.ok(G.S[3].rel[0] > r3 - 2); assert.notEqual(command(G, 0, { t: 'ban', on: false }), ''); run(G, 30); assert.equal(command(G, 0, { t: 'ban', on: false }), ''); assert.ok(!G.S[0].ban);
  ({ G, u } = make(false)); run(G, 6); assert.ok(G.units.includes(u)); ({ G, u } = make(true)); u.r = 1; run(G, 4); assert.ok(G.units.includes(u)); // 꺼져 있거나 우리 국교를 전하면 건드리지 않는다
  ({ G, u, c } = make(true)); const far = c.territory.concat(within(G.map, c.tile, 3)).find(t => distance(G.map, t, c.tile) === 3 && isPassable(G.map, t) && findPath(G, 0, 'spearman', c.tile, t).length); G.owner[far] = 0; u.tile = far; indexUnits(G); run(G, 25); assert.ok(!G.units.includes(u)); run(G, 25); assert.ok(distance(G.map, G.units.find(x => x.owner === 0).tile, c.tile) <= 1); // 쫓아가서 처형하고 돌아온다
});
test('모든 교리에는 좋은 점과 대가가 함께 있다', () => {
  for (const [k, b] of Object.entries(BELIEFS)) { assert.ok(Object.values(b.fx).every(v => v > 0) && Object.values(b.bad).length && Object.values(b.bad).every(v => v < 0), k); assert.ok(Object.keys(b.bad).every(x => !(x in b.fx)), k); }
  const G = createGame(opt('price')); grant(G, 0, 1); G.S[0].faith = 5000; assert.equal(command(G, 0, { t: 'religion', id: 'harvest' }), ''); assert.ok(G.S[0].fx.food > 0 && G.S[0].fx.prod < 0);
});
test('성벽과 요새는 칸을 고르지 않고 도시에 바로 짓는다', () => {
  const G = world('ring'), c = G.cities[0]; grant(G, 0, 7); G.S[0].techs.add('massarmy'); const before = JSON.stringify(c.at); assert.equal(command(G, 0, { t: 'build', city: c.id, item: 'b:walls' }), ''); assert.equal(JSON.stringify(c.at), before); G.S[0].gold = 9999; const str = cityMax(c); assert.equal(command(G, 0, { t: 'buy', city: c.id, line: 'b' }), ''); run(G, 2); assert.ok(c.b.includes('walls')); assert.ok(cityMax(c) > str); assert.equal(c.at.walls, undefined);
  c.territory = [c.tile]; assert.equal(command(G, 0, { t: 'build', city: c.id, item: 'b:bunker' }), ''); assert.match(cityHtml(G, 0, c), /지은 건물/); // 빈 칸이 없어도 된다
});
test('전쟁은 적대적인 사이에서만 선포한다', () => {
  const G = world('mood'); G.S[1].rel[0] = G.S[0].rel[1] = 10; assert.match(command(G, 0, { t: 'war', to: 1 }), /적대적/); assert.notEqual(command(G, 0, { t: 'denounce', to: 1 }), ''); G.S[1].rel[0] = -11; assert.equal(command(G, 0, { t: 'war', to: 1 }), ''); assert.ok(atWar(G, 0, 1));
  G.S[2].rel[0] = 60; assert.equal(command(G, 0, { t: 'offer', to: 2, threat: true, want: { gold: 500 } }), ''); command(G, 2, { t: 'answer', id: G.offers.at(-1).id, yes: false }); assert.equal(command(G, 0, { t: 'war', to: 2 }), ''); // 거절당한 협박은 바로 적대적이 된다
});
test('교역로는 국경이나 바닷길로 이어진 국가와만 열고, 바닷길에는 상선 한 척이 저절로 오간다', () => {
  let G, a, b; for (const seed of ['r1', 'r2', 'r3', 'r4', 'r5']) { G = createGame({ ...opt(seed), type: 'isles' }); G.noEvents = true; G.S.forEach((s, i) => { grant(G, i, 5); s.gold = 9000; G.S.forEach((_, j) => i !== j && s.met.add(j)); }); for (const c of G.cities) { if (!c.b.includes('harbor')) c.b.push('harbor'); recalc(G, c); } [a, b] = G.S.flatMap((_, a) => G.S.map((_, b) => [a, b])).find(([a, b]) => a !== b && lane(G, a, b)?.length > 3) ?? []; if (b !== undefined) break; } assert.ok(b !== undefined);
  const offer = () => command(G, a, { t: 'offer', to: b, pact: ['route'] }), only = l => { for (const s of [a, b]) l ? G.S[s].techs.add('sailing') : G.S[s].techs.delete('sailing'); G.lanes = new Map(); };
  only(false); assert.match(offer(), /국경/); only(true); assert.equal(offer(), ''); assert.equal(command(G, b, { t: 'answer', id: G.offers.at(-1).id, yes: true }), ''); assert.ok(G.S[a].trade.has(b));
  const ships = () => G.units.filter(u => u.kind === 'merchant'); run(G, 4); assert.equal(ships().length, 1); const [u] = ships(), was = u.tile; run(G, 25); assert.equal(ships().length, 1); assert.ok(u.tile !== was); assert.match(buildProblem(G, G.cities.find(c => c.owner === a), 'u:merchant'), /./);
  G.S[a].trade.delete(b); G.S[b].trade.delete(a); run(G, 4); assert.equal(ships().length, 0);
  const H = world('sea'); link(H, 0, 1); assert.equal(command(H, 0, { t: 'offer', to: 1, pact: ['route'] }), ''); // 국경이 닿으면 배가 없어도 된다
});
test('AI는 협박의 대가로 푼돈을 받고 물러나지 않는다', () => {
  const G = createGame(opt('cheap')); G.noEvents = true; for (const p of [0, 1]) { grant(G, p, 4); G.S[p].gold = 3000; G.S[p].met.add(1 - p); } const cap = G.cities.find(c => c.owner === 1); for (let i = 0; i < 12; i++) addUnit(G, 'swordsman', 1, cap.tile); indexUnits(G);
  const ask = want => { G.offers = []; G.S[1].scared = {}; G.S[0].rel[1] = G.S[1].rel[0] = 0; const why = command(G, 1, { t: 'offer', to: 0, threat: true, ...want }); assert.equal(why, ''); return G.offers.at(-1); }, back = (x, gold) => { assert.equal(command(G, 0, { t: 'offer', to: 1, re: x.id, give: { gold } }), ''); return judge(G, 1, G.offers.at(-1)); };
  for (const want of [{ want: { gold: 400 } }, { pact: ['protect'] }]) { for (const gold of [10, 100]) assert.ok(back(ask(want), gold) < 0, JSON.stringify(want) + gold); assert.ok(back(ask(want), 2500) >= 0); }
  let x = ask({ want: { gold: 400 } }); back(x, 10); x = G.offers.at(-1); assert.equal(command(G, 1, { t: 'offer', to: 0, re: x.id, want: { gold: 300 } }), ''); assert.ok(back(G.offers.at(-1), 20) < 0); // 흥정이 이어져도 처음 요구를 잊지 않는다
});
test('사건은 어느 쪽을 골라도 무언가 달라지고, 잠깐 효과는 시간이 지나면 끝난다', () => {
  const G = world('choice'); run(G, 1); for (const id in EVENTS) for (const k of ['yes', 'no']) assert.ok(EVENTS[id][k][1](fill(G, { id, city: G.cities[0].id, o: 1, gain: 50, cost: 50, list: [G.cities[0].id] }), G).length > 3, id + k);
  G.noEvents = true; const s = G.S[0], look = () => JSON.stringify([Math.round(s.gold), Math.round(s.sci), Math.round(s.cul), Math.round(s.faith), s.buff, G.units.length, G.S.map(x => x.rel.map(Math.round)), s.sup, G.cities.map(c => [c.pop, c.joy, c.boom, c.halt, c.f])]), base = structuredClone({ ...G, rng: 0, at: 0 });
  for (const id of ['caravan', 'drill', 'taxes', 'workshop', 'legend']) for (const yes of [true, false]) { const old = look(); s.ev = { id, gain: 50, cost: 0, at: G.tick, end: G.tick + 1200 }; assert.equal(command(G, 0, { t: 'event', yes }), ''); assert.notEqual(look(), old, id + yes); }
  assert.ok(s.buff.length); assert.ok(base); run(G, 302); assert.equal(s.buff.length, 0);
});
test('과학 승리: 준비와 발사를 모든 국가가 보고, 세 번째가 끝나면 이긴다', () => {
  const G = world('space'); G.noEvents = true; const c = G.cities.find(c => c.owner === 0), far = 4; for (const t of TECHS) G.S[0].techs.add(t.id); G.S[0].era = 7; for (const s of G.S) s.met.clear(); command(G, 0, { t: 'role', city: c.id, role: 'work' });
  for (const [i, id] of ['satellite', 'moon', 'colony'].entries()) {
    for (const l of G.events) l.length = 0; assert.equal(command(G, 0, { t: 'build', city: c.id, item: 'p:' + id }), ''); run(G, 2); assert.equal(G.space[0].p, 0); assert.equal(G.space[0].n, i); assert.ok(G.space[0].k >= 0 && G.space[0].left > 0); assert.ok(c.territory.includes(G.space[0].tile) && G.space[0].tile !== c.tile);
    const snap = JSON.parse(JSON.stringify(snapshotFor(G, far, {}, true))); assert.equal(snap.v[2][0].p, 0); assert.ok(G.events[far].some(e => e.k === 'space' && e.step === i)); c.bp = 1e6; run(G, 1); assert.ok(G.events[far].some(e => e.k === 'launch' && e.step === i)); assert.equal(G.S[0].project, i + 1);
  }
  assert.deepEqual(G.over, { p: 0, how: 'science' });
});
const dock = (G, n, not) => isWater(G.map, n) && neighbors(G.map, n).some(x => x !== not && isPassable(G.map, x) && G.owner[x] < 0); // 배를 대고 내릴 땅이 있는 바다
test('배는 선교사를 태우고, 평화로운 다른 나라 도시 옆에 내려 전도한다', () => {
  for (const kind of ['galley', 'frigate', 'battleship']) {
    const G = world('monk'); G.S[0].faith = 5000; assert.equal(command(G, 0, { t: 'religion', id: 'zeal' }), ''); const city = G.cities.find(c => c.owner === 1), shore = G.map.terrain.map((_, t) => t).filter(t => isPassable(G.map, t) && G.owner[t] < 0 && !G.cityAt.has(t) && neighbors(G.map, t).some(n => dock(G, n, t)) && distance(G.map, t, city.tile) > 2)[0], sea = neighbors(G.map, shore).find(n => dock(G, n, shore)); G.map.terrain[sea] = 1;
    G.cityAt.delete(city.tile); city.tile = shore; G.cityAt.set(shore, city); G.known[0].add(city.id); G.units = []; const ship = addUnit(G, kind, 0, sea), monk = addUnit(G, 'missionary', 0, sea), man = addUnit(G, 'warrior', 0, sea); monk.n = 3; monk.r = 0; monk.in = man.in = ship.id; indexUnits(G); updateFog(G, 0); const before = city.f[0] ?? 0;
    const why = command(G, 0, { t: 'move', units: [ship.id], to: shore }); assert.equal(why, '', kind); run(G, 25); assert.ok((city.f[0] ?? 0) > before + 5, kind); assert.equal(man.in, ship.id); // 군인은 평화로운 도시 옆에 내리지 않는다
  }
});
test('이름과 국기 다시 뽑기는 그 자리의 국가만 바꾼다', () => {
  const a = createGame(opt('look')).nations, b = createGame({ ...opt('look'), look: '3.0.0.0' }).nations; assert.notEqual(a[0].name, b[0].name); assert.equal(new Set(b.map(n => n.name)).size, 8); assert.equal(new Set(b.map(n => n.color + n.flag)).size, 8); assert.deepEqual(createGame({ ...opt('look'), look: '3.0.0.0' }).nations, b);
});
test('가이드가 고른 기술 순서는 앞 기술부터 이어지고, 목표마다 다르다', () => {
  const firsts = Object.keys(GOALS).map(g => { const G = createGame(opt('plan')), s = G.S[0], plan = techPlan(s, g), have = new Set(s.techs); assert.ok(plan.length > 8); for (const id of plan) { assert.ok(TECH[id].req.every(r => have.has(r)), g + id); have.add(id); } return plan.slice(0, 20).join(); }); assert.equal(new Set(firsts).size, 4);
});
test('수도의 건물과 수도에 있는 유닛은 유지비가 없고, 수도를 빼앗기면 금이 준다', () => {
  const G = world('cap'), c = G.cities[0]; c.b = Object.keys(BUILDINGS).slice(0, 6); assert.equal(cityKeep(c).b, 0); G.units = []; const by = neighbors(G.map, c.tile)[0]; for (let i = 0; i < 16; i++) addUnit(G, 'mbt', 0, by); assert.equal(upkeep(G, 0), 0); for (let i = 0; i < 16; i++) addUnit(G, 'mbt', 0, by); const near = upkeep(G, 0); assert.ok(near > 0); for (const u of G.units) u.tile = c.tile + 40; assert.ok(upkeep(G, 0) > near);
  const d = { ...structuredClone(c), id: 7777, capital: false, tile: c.tile + 40, b: [], name: '둘째' }; G.cities.push(d); recalc(G, d); const was = d.y.gold; assert.ok(cityKeep({ ...d, b: c.b }).b > 0); transferCity(G, c, 1); recalc(G, d); assert.ok(d.y.gold < was);
  assert.equal(war(G, 0, 1), ''); assert.notEqual(command(G, 0, { t: 'capital', city: d.id }), ''); G.S[0].war.clear(); G.S[1].war.clear(); assert.equal(command(G, 0, { t: 'capital', city: d.id }), ''); run(G, 60); assert.equal(d.capital, false); run(G, 32); assert.equal(d.capital, true); assert.ok(d.y.gold >= was); assert.notEqual(command(G, 0, { t: 'capital', city: d.id }), '');
});
test('천도하다가 전쟁이 나면 멈춘다', () => {
  const G = world('cap2'), c = G.cities[0], d = { ...structuredClone(c), id: 7777, capital: false, tile: c.tile + 40, b: [] }; G.cities.push(d); assert.equal(command(G, 0, { t: 'capital', city: d.id }), ''); war(G, 1, 0); run(G, 95); assert.equal(c.capital, true); assert.equal(d.capital, false);
});
test('속한 국가는 다른 국가에 독립 지원을 부탁한다', () => {
  const G = world('plea'); assert.notEqual(command(G, 1, { t: 'plead', to: 2 }), ''); bind(G, 0, 1, 'protect'); assert.notEqual(command(G, 1, { t: 'plead', to: 0 }), ''); assert.equal(command(G, 1, { t: 'plead', to: 2 }), ''); assert.notEqual(command(G, 1, { t: 'plead', to: 2 }), ''); assert.equal(G.pleas.length, 1); assert.match(askHtml(G, 2, false), /독립을 도와주세요/); assert.equal(snapshotFor(G, 0, {}).d[2].length, 0); assert.equal(snapshotFor(G, 2, {}).d[2].length, 1);
  assert.equal(command(G, 2, { t: 'vow', to: 1 }), ''); assert.equal(G.pleas.length, 0); assert.equal(command(G, 1, { t: 'plead', to: 3 }), ''); assert.equal(command(G, 3, { t: 'pleano', to: 1 }), ''); assert.equal(G.pleas.length, 0); run(G, 121); assert.equal(command(G, 1, { t: 'plead', to: 3 }), ''); setFree(G, 1); run(G, 2); assert.equal(G.pleas.length, 0);
});
test('AI는 처음에 승리 목표를 고르게 나눠 갖고, 앞서가는 나라를 견제한다', () => {
  const G = createGame(opt('aims')); step(G); runAI(G, () => true); const n = {}; for (const m of G.mind) n[m.style.aim] = (n[m.style.aim] ?? 0) + 1; assert.deepEqual(n, { conquest: 2, science: 2, culture: 2, religion: 2 });
  for (const s of G.S) for (let i = 0; i < 8; i++) if (G.S[i] !== s) s.met.add(i); G.tick = 500 * SEC; G.S[3].cul = CULTURE_GOAL * 0.8; assert.equal(rivalOf(G, 1), 3); assert.equal(rivalOf(G, 3), -1); assert.ok(commonFoe(G, 1, 2));
});
test('승리가 눈앞인 국가가 나오면 AI는 손을 끊고, 서로의 싸움을 멈추고, 함께 친다', () => {
  const G = world('alarm'); G.noEvents = true; G.prepTime = 0; G.tick = 700 * SEC; for (const s of G.S) { s.sup = 80; s.rel.fill(20); s.gold = 3000; } assert.equal(alarm(G, 1), null);
  const caps = G.nations.map(n => G.cities.find(c => c.owner === n.id)); for (const c of caps) { G.known.forEach(k => k.add(c.id)); for (let i = 0; i < 14; i++) addUnit(G, 'musketeer', c.owner, c.tile); } indexUnits(G);
  G.S[0].project = 2; G.tick += SEC; const a = alarm(G, 1); assert.equal(a.i, 0); assert.equal(a.how, 'science'); assert.ok(a.u > 0.7); assert.equal(alarm(G, 0), null); assert.ok(sameAlarm(G, 1, 2)); assert.ok(!sameAlarm(G, 0, 1));
  G.S[1].ally.add(0); G.S[0].ally.add(1); G.S[1].allyEnd[0] = G.S[0].allyEnd[1] = G.tick + 9e5; const deal = { term: 0, per: 60, turn: 0, aterm: 600, pact: [], give: { gold: 200, sci: 0, faith: 0, pg: 0, ps: 0, pf: 0, res: {}, map: false, pass: false, war: null, city: null, sub: null, rid: null, part: null } }; deal.want = { ...deal.give, gold: 0 };
  const from = p => judge(G, 2, { ...deal, from: p, to: 2 }); assert.ok(from(0) < 0); assert.ok(from(3) > 0); // 돈을 줘도 선두의 거래는 받지 않는다
  war(G, 2, 3); const calm = judge(G, 3, { ...deal, give: deal.want, pact: ['peace'], from: 2, to: 3 }); assert.ok(calm > 0); // 함께 막을 국가와는 바로 평화를 맺는다
  for (let i = 0; i < 90 * SEC && !(G.S[0].war.size > 1); i++) { step(G); runAI(G, p => p !== 0); } assert.ok(!G.S[1].ally.has(0)); assert.ok(G.S[0].war.size > 1, [...G.S[0].war].join());
});
test('항복하면 바로 멸망하고 지도 전체를 관전한다', () => {
  const G = world('giveup'), n = G.nations.length, c = G.cities.find(c => c.owner === 0), at = c.tile, need = capNeed(G); assert.equal(command(G, 0, { t: 'giveup' }), ''); assert.equal(G.S[0].alive, false); assert.ok(!G.units.some(u => u.owner === 0)); assert.ok(!G.cities.includes(c)); assert.equal(G.owner[at], -1); assert.ok(capNeed(G) <= need); assert.ok(G.fog[0].every(v => v === 2)); assert.equal(G.known[0].size, G.cities.length); assert.notEqual(command(G, 0, { t: 'giveup' }), '');
  const d = G.cities.find(c => c.owner === 1); war(G, 2, 1); command(G, 1, { t: 'giveup' }); assert.equal(d.owner, 2); const e = G.cities.find(c => c.owner === 3); bind(G, 4, 3, 'protect'); command(G, 3, { t: 'giveup' }); assert.equal(e.owner, 4); run(G, 5); assert.ok(!G.over);
  const H = createGame(opt('giveup')), snap = snapshotFor(G, 0, {}); applySnapshot(H, 0, structuredClone(snap)); assert.equal(H.S[0].alive, false); assert.equal(H.S[0].quit, true); assert.equal(H.cities.length, G.cities.length); assert.equal(H.units.length, G.units.filter(u => !u.in).length); assert.equal(capNeed(H), capNeed(G)); assert.match(topHtml(H, 0), /관전 중/);
  for (const p of [2, 4, 5, 6]) command(G, p, { t: 'giveup' }); run(G, 2); assert.equal(G.over?.p, 7); assert.equal(n, 8);
});
test('AI 사이에서 한 나라가 항복해도 게임이 이어진다', () => { const G = createGame(opt('aiquit')); for (let i = 0; i < 260 * SEC; i++) { step(G); runAI(G, () => true); if (i === 120 * SEC) command(G, 0, { t: 'giveup' }); if (i === 180 * SEC) command(G, 1, { t: 'giveup' }); } assert.ok(!G.over); });
test('협박에 역제안을 보내도 적대적인 사이가 되고, 받아들여지면 풀린다', () => {
  for (const yes of [false, true]) { const G = world('counter' + yes); G.S[1].rel[0] = 20; assert.equal(command(G, 0, { t: 'offer', to: 1, threat: true, want: { gold: 300 } }), ''); const x = G.offers.at(-1); assert.equal(command(G, 1, { t: 'offer', to: 0, re: x.id, give: { gold: 50 } }), ''); assert.equal(G.offers.length, 1); assert.ok(hostile(G, 0, 1)); assert.equal(warProblem(G, 0, 1), '');
    assert.equal(command(G, 0, { t: 'answer', id: G.offers[0].id, yes }), ''); assert.equal(hostile(G, 0, 1), !yes); }
});
test('보호국의 외교 화면 위쪽에 독립 지원 요청이 보인다', () => {
  const G = world('pleaui'), html = p => diplomacyHtml(G, p, [], '', null); assert.doesNotMatch(html(1), /독립 지원 요청/); for (const k of ['protect', 'colony']) { bind(G, 0, 1, k); assert.match(html(1), /class="pleas"><button data-do/); assert.ok(html(1).indexOf('class="pleas"') < html(1).indexOf('국가 순위')); }
});
test('가이드는 다음에 할 기술 2개만 추천한다', () => { const G = createGame(opt('two')); assert.equal(techHtml(G, 0, '', false, 'science').match(/class="rec"/g).length, 2); });
test('여럿이 다시 뽑아도 방금 바꾼 사람의 국가만 바뀌고, 서로 겹치지 않는다', () => {
  const rng = makeRng(7), show = n => [n.name, n.full, n.capital, n.color, n.flag].join(); for (const players of [8, 12, 16]) { const o = { seed: 'many' + players, players }; let looks = Array(8).fill(0), was = nationsOf({ ...o, look: looks.join('.') });
    for (let k = 0; k < 150; k++) { const i = rng.int(8); looks[i] = 1 + rng.int(999997); looks = settleLooks(o, looks, i); const now = nationsOf({ ...o, look: looks.join('.') }); now.forEach((n, j) => { if (j !== i) assert.equal(show(n), show(was[j])); }); assert.notEqual(now[i].name, was[i].name); for (const f of [n => n.name[0], n => n.color, n => n.flag]) assert.equal(new Set(now.map(f)).size, players); was = now; } }
});
test('원래 주인이 3분 안에 되찾지 못한 점령지는 점령한 국가의 땅이 된다', () => {
  const G = world('hold'), c = G.cities[1]; war(G, 0, 1); G.cities.push({ ...structuredClone(c), id: 8888, capital: false, tile: c.tile + 30, b: [], territory: [] }); G.S.forEach((s, i) => { if (i > 1) s.war.clear(); }); G.units = []; transferCity(G, c, 0); c.was = 1; c.took = G.tick; run(G, 170); assert.ok(held(G, c)); assert.match(command(G, 0, { t: 'build', city: c.id, item: 'u:warrior' }), /점령지/); const H = createGame(opt('hold')); applySnapshot(H, 1, structuredClone(snapshotFor(G, 1, {}))); assert.equal(heldLeft(H, H.cities.find(x => x.id === c.id) ?? c), heldLeft(G, c));
  run(G, 12); assert.equal(held(G, c), false); assert.equal(c.was, undefined); assert.equal(occupied(G, 0, 1).length, 0); assert.equal(c.owner, 0); assert.doesNotMatch(command(G, 0, { t: 'build', city: c.id, item: 'u:warrior' }), /점령지/);
});
test('참가자 화면에서도 근접 유닛은 적 도시 앞에 멈춰서 싸운다', () => {
  const G = world('ram'), H = createGame(opt('ram')), c = G.cities[1]; G.fog[0].fill(1); G.known[0].add(c.id); war(G, 0, 1); const at = within(G.map, c.tile, 3).find(t => distance(G.map, t, c.tile) === 3 && findPath(G, 0, 'warrior', t, c.tile).length === 3), us = Array.from({ length: 5 }, () => addUnit(G, 'warrior', 0, at)); indexUnits(G); command(G, 0, { t: 'move', units: us.map(u => u.id), to: c.tile }); let rammed = 0, near = 0; const sent = {};
  for (let i = 0; i < 40 * SEC; i++) { c.hp = 200; for (const u of us) u.hp = 90; step(G); if (i % 4 === 0) applySnapshot(H, 0, structuredClone(snapshotFor(G, 0, sent))); coast(H, 0, 0.05); for (const u of H.units) if (us.some(x => x.id === u.id) && u.path[0] === c.tile) { near++; rammed = Math.max(rammed, u.progress); } }
  assert.ok(near > 1000); assert.equal(rammed, 0);
});
test('뭉친 유닛을 반으로 나누면 절반이 옆 칸에 따로 서고, 다시 합쳐지지 않는다', () => {
  const G = world('split'), at = within(G.map, G.cities[0].tile, 4).find(t => distance(G.map, t, G.cities[0].tile) === 4 && isPassable(G.map, t) && neighbors(G.map, t).filter(n => isPassable(G.map, n)).length > 3); for (const [kind, n] of [['spearman', 7], ['cavalry', 4]]) { G.units = []; const us = Array.from({ length: n }, () => addUnit(G, kind, 0, at)); indexUnits(G); updateFog(G, 0); const half = halves(us); assert.equal(half.length, Math.floor(n / 2));
    assert.equal(command(G, 0, { t: 'split', units: half.map(u => u.id) }), ''); run(G, 25); const where = new Set(half.map(u => u.tile)); assert.equal(where.size, 1); assert.ok(!where.has(at)); assert.ok(us.filter(u => !half.includes(u)).every(u => u.tile === at)); }
  const inn = [addUnit(G, 'spearman', 0, at)];
  assert.notEqual(command(G, 0, { t: 'split', units: [] }), ''); assert.notEqual(command(G, 1, { t: 'split', units: inn.map(u => u.id) }), '');
});

test('유닛 줄과 건물 줄은 따로 예약되고 동시에 만들어진다', () => {
  const G = createGame(opt('lines')), c = G.cities[0], n = () => G.units.filter(u => u.owner === 0 && u.kind === 'warrior').length; grant(G, 0, 2); G.bots = new Set([0]); /* 싸우는 유닛은 AI만 직접 예약한다 */ G.S[0].gold = 1e5; const go = item => command(G, 0, { t: 'build', city: c.id, item });
  for (let i = 0; i < 6; i++) assert.equal(go('u:warrior'), ''); assert.match(go('u:warrior'), /예약/); assert.equal(go('b:monument'), ''); assert.equal(go('b:walls'), ''); assert.deepEqual([c.queue.length, c.bq.length], [6, 2]);
  run(G, 1); assert.ok(c.progress > 0 && c.bp > 0); const H = createGame(opt('lines')); applySnapshot(H, 0, structuredClone(snapshotFor(G, 0, {}))); const h = H.cities.find(x => x.id === c.id); assert.deepEqual(h.bq, c.bq); assert.ok(Math.abs(h.bp - c.bp) < 0.1);
  const p = c.progress, w = n(); assert.equal(command(G, 0, { t: 'buy', city: c.id, line: 'b' }), ''); run(G, 0.1); assert.deepEqual(c.b, ['monument']); assert.equal(n(), w); assert.ok(c.progress >= p); assert.equal(command(G, 0, { t: 'buy', city: c.id, line: 'u' }), ''); run(G, 0.1); assert.equal(n(), w + 1); assert.deepEqual(c.bq, ['b:walls']);
  assert.equal(command(G, 0, { t: 'cancel', city: c.id, line: 'b', at: 0 }), ''); assert.equal(c.bq.length, 0); assert.equal(c.bp, 0); assert.equal(c.queue.length, 5); assert.notEqual(command(G, 0, { t: 'cancel', city: c.id, line: 'b', at: 0 }), ''); assert.equal(go('b:walls'), ''); transferCity(G, c, 1); assert.deepEqual([c.queue.length, c.bq.length], [0, 0]);
});

test('협박을 들어주면 사이는 나빠져도 적대적이 되지는 않는다. 이미 적대적이면 그대로다', () => {
  for (const [r, bad] of [[10, false], [-5, false], [60, false], [-30, true]]) {
    const G = world('yield'); G.S[1].gold = 500; G.S[1].rel[0] = r; G.S[0].rel[1] = 10; assert.equal(command(G, 0, { t: 'offer', to: 1, threat: true, want: { gold: 50 } }), ''); assert.equal(command(G, 1, { t: 'answer', id: G.offers.at(-1).id, yes: true }), '');
    assert.ok(G.S[1].rel[0] < r); assert.equal(hostile(G, 0, 1), bad, String(r)); if (!bad) assert.notEqual(command(G, 0, { t: 'war', to: 1 }), '');
  }
});

// ---------- 전쟁과 내정 개편 ----------
const flat = (G, n = 1) => { const m = G.map, ok = t => isPassable(m, t) && G.owner[t] < 0 && !G.cityAt.get(t); return m.terrain.findIndex((_, t) => ok(t) && within(m, t, 2).every(ok) && within(m, t, 2).length === 19); };
test('닫힌 국경: 평화로울 때는 못 들어가고, 허락하면 들어가고, 선포하면 밖으로 나와 60초를 기다린다', () => {
  const G = pair('gate'), t = G.cities[1].territory.find(t => t !== G.cities[1].tile && isPassable(G.map, t)), u = addUnit(G, 'warrior', 0, t); indexUnits(G); run(G, 3); assert.notEqual(G.owner[u.tile], 1); assert.equal(command(G, 1, { t: 'pass', to: 0, on: true }), ''); assert.ok(mayPass(G, 0, 1)); u.tile = t; indexUnits(G); run(G, 3); assert.equal(u.tile, t);
  G.S[1].rel[0] = -50; assert.equal(command(G, 0, { t: 'war', to: 1 }), ''); assert.notEqual(G.owner[u.tile], 1); assert.equal(prepLeft(G, 0, 1), 60); assert.ok(!mayPass(G, 0, 1)); run(G, 61); assert.equal(prepLeft(G, 0, 1), 0); assert.ok(mayPass(G, 0, 1)); assert.equal(Math.round(G.S[0].sup) <= 50, true); assert.ok(G.S[1].sup > 60);
});
test('경계 전투: 밀린 부대도 물러나지 않고 끝까지 싸우다 쓰러지고, 막대와 까닭이 나온다', () => {
  const G = pair('line'), a = flat(G), b = neighbors(G.map, a)[0]; G.units = []; war(G, 0, 1); const A = Array.from({ length: 8 }, () => addUnit(G, 'swordsman', 0, a)), B = Array.from({ length: 5 }, () => addUnit(G, 'warrior', 1, b)); indexUnits(G); updateFog(G, 0); updateFog(G, 1); command(G, 0, { t: 'move', units: A.map(u => u.id), to: b }); let bar = null, fled = 0;
  for (let i = 0; i < 120 * SEC && B.some(u => u.hp > 0); i++) { step(G); if (G.battles?.length) { bar = G.battles[0]; const w = whyBattle(G, bar); assert.equal(w.length, 2); } fled += B.filter(u => u.hp > 0 && u.tile !== b).length; } assert.ok(bar); assert.equal(fled, 0); assert.ok(B.every(u => u.hp <= 0));
  G.fog[0].fill(2); const H = createGame(opt('line')); applySnapshot(H, 0, structuredClone(snapshotFor(G, 0, {}))); assert.equal(H.tick, G.tick); assert.equal(H.battles.length, G.battles.length);
});
test('군단: 구성을 정하면 도시가 채우고, 직접 움직인 유닛은 복귀할 때까지 두고, 공격 명령으로 도시를 빼앗는다', () => {
  const G = createGame({ seed: 'corps', size: 'normal', type: 'pangaea', speed: 'normal', players: 8 }); G.noEvents = true; const s = G.S[0], c = G.cities[0]; s.techs.add(UNITS.spearman.tech); for (const [i, x] of G.S.entries()) if (i) G.S[i].met.add(0), s.met.add(i); grant(G, 0, 1); s.gold = 5000; const id = () => s.corps[0].id, C = o => command(G, 0, { t: 'corps', id: s.corps[0]?.id, ...o });
  assert.equal(C({ do: 'new' }), ''); assert.notEqual(command(G, 0, { t: 'corps', do: 'new' }), '-'); s.corps[0].want = { spearman: 4 }; assert.equal(C({ do: 'call' }), ''); run(G, 2); assert.ok(c.queue.includes('u:spearman')); for (let i = 0; i < 6; i++) { c.progress = 1e5; run(G, 2); } assert.equal(troops(G, 0, id()).length, 4);
  const u = troops(G, 0, id())[0], to = neighbors(G.map, u.tile).find(t => isPassable(G.map, t)); assert.equal(command(G, 0, { t: 'move', units: [u.id], to }), ''); assert.ok(u.hand); assert.equal(C({ do: 'join', units: [u.id] }), ''); assert.ok(!u.hand);
  G.fog.forEach(f => f.fill(1)); const near = G.cities.filter(x => x.owner).map(x => [findPath(G, 0, 'scout', c.tile, x.tile).length || 999, x]).sort((a, b) => a[0] - b[0])[0], T = near[1]; G.known[0].add(T.id); assert.notEqual(C({ do: 'order', order: 'attack', target: T.id }), ''); war(G, 0, T.owner); for (let i = 0; i < 8; i++) { const x = addUnit(G, 'swordsman', 0, neighbors(G.map, c.tile).find(t => isPassable(G.map, t))); x.corps = id(); } G.units = G.units.filter(x => x.owner !== T.owner); indexUnits(G);
  assert.equal(C({ do: 'order', order: 'attack', target: T.id }), ''); for (let i = 0; i < 400 * SEC && T.owner; i++) { G.owner.forEach((o, t) => { if (o > 0 && o !== T.owner) G.owner[t] = -1; }); step(G); } assert.equal(T.owner, 0, near[0] + '칸'); run(G, 2); assert.equal(s.corps[0].order, 'stay'); assert.equal(s.corps[0].spot, T.tile);
});
test('민심: 불만이 3분 이어지면 반란이 나고, 두 도시의 반란군은 한 편이며, 모두 물리치면 끝난다', () => {
  const G = pair('riot'); G.noEvents = true; const base = G.cities[0], far = Array.from(G.map.terrain, (_, t) => t).filter(t => isPassable(G.map, t) && G.owner[t] < 0 && distance(G.map, t, base.tile) > 4 && distance(G.map, t, base.tile) < 12 && G.cities.every(c => distance(G.map, c.tile, t) > 5)), t1 = far[0], t2 = far.find(t => distance(G.map, t, t1) > 5); for (const t of [t1, t2]) { const u = addUnit(G, 'settler', 0, t); assert.equal(command(G, 0, { t: 'found', unit: u.id }), ''); } const [x, y] = G.cities.filter(c => c.owner === 0 && c !== base); G.units = []; indexUnits(G);
  const mad = () => { for (const c of [x, y]) { c.pop = 8; if (!c.riot) { c.joy = -5; c.lift = -5; } } }; for (let i = 0; i < 170; i++) { mad(); run(G, 1); } assert.ok(!x.riot && !y.riot); for (let i = 0; i < 15; i++) { mad(); run(G, 1); } assert.ok(x.riot && y.riot); const R = rebelsOf(G, 0); assert.ok(R > 0); assert.equal(G.nations.filter(n => n.rebel === 0).length, 1); assert.ok(G.units.filter(u => u.owner === R).length >= 2); assert.ok(atWar(G, 0, R)); assert.equal(foesOf(G, 0).length, 0);
  G.units = G.units.filter(u => u.owner !== R); indexUnits(G); run(G, 3); assert.ok(x.owner === 0 || x.owner === R); assert.equal(rebelsOf(G, 0), x.owner === R || y.owner === R ? R : -1); assert.ok(!x.riot);
});
test('역할, 달래기, 연설, 사건', () => {
  const G = pair('care'); G.noEvents = true; const c = G.cities[0], s = G.S[0]; c.role = ''; s.gold = 5000; run(G, 1); const sci = c.y.sci, food = c.y.food; assert.equal(command(G, 0, { t: 'role', city: c.id, role: 'study' }), ''); assert.ok(c.y.sci > sci); assert.ok(c.y.food < food || food <= 0); assert.notEqual(command(G, 0, { t: 'role', city: c.id, role: 'farm' }), ''); assert.notEqual(command(G, 1, { t: 'role', city: c.id, role: 'farm' }), '');
  assert.notEqual(command(G, 0, { t: 'soothe', city: c.id }), ''); c.joy = -5; c.lift = -5; assert.equal(command(G, 0, { t: 'soothe', city: c.id }), ''); assert.ok(c.joy > -2); s.sup = 30; const g = s.gold; assert.equal(command(G, 0, { t: 'speech' }), ''); assert.equal(s.sup, 45); assert.ok(s.gold < g); assert.notEqual(command(G, 0, { t: 'speech' }), '');
  for (const id in EVENTS) for (const yes of [true, false]) { const H = pair('ev' + id); grant(H, 0, 3); const S = H.S[0]; S.gold = 900; S.faith = 200; const cs = citiesOf(H, 0); run(H, 1); const f = EVENTS[id].fit(H, 0, cs); if (!f) continue; S.ev = { id, ...f, at: H.tick, end: H.tick + 1200 }; for (const t of [EVENTS[id].text, EVENTS[id].yes[1], EVENTS[id].no[1]]) assert.doesNotMatch(t({ ...fill(H, S.ev) }, H), /undefined|NaN/); assert.ok(eventHtml(H, 0).length > 50); assert.equal(command(H, 0, { t: 'event', yes }), '', id); assert.equal(S.ev, null); run(H, 2); }
});
test('군단과 내정 화면이 모든 국가와 시대에서 그려지고, 참가자에게도 같은 내용이 간다', () => {
  const G = createGame(opt('screens', 8)); for (let i = 0; i < 6000; i++) { step(G); runAI(G, () => true); } for (let p = 0; p < 8; p++) { grant(G, p, p); command(G, p, { t: 'corps', do: 'new' }); command(G, p, { t: 'corps', do: 'type', id: G.S[p].corps[0]?.id, type: 'atk' }); run(G, 1); const H = createGame(opt('screens', 8)); applySnapshot(H, p, structuredClone(snapshotFor(G, p, {}))); for (const g of [G, H]) for (const mode of ['', 'edit', 'attack', 'front']) { const h = corpsHtml(g, p, { id: g.S[p].corps[0]?.id, mode }, []) + homeHtml(g, p); assert.doesNotMatch(h, /undefined|NaN/); } assert.equal(H.S[p].corps.length, G.S[p].corps.length); assert.equal(H.S[p].sup, G.S[p].sup); }
});

test('시대가 오르면 큰 도시의 민심이 덜 떨어진다', () => {
  const G = createGame({ seed: 'MOOD', size: 'small', type: 'continents', players: 8, speed: 'normal' }), c = citiesOf(G, 0)[0] ?? (command(G, 0, { t: 'found', unit: G.units.find(u => u.owner === 0 && u.kind === 'settler').id }), citiesOf(G, 0)[0]), loss = era => { G.S[0].era = era; c.pop = 14; return moodWhy(G, c).find(([t]) => t.startsWith('인구가'))?.[1] ?? 0; };
  assert.equal(loss(0), -3.1); assert.equal(loss(6), -1.2); assert.equal(BUILDINGS.market.goldP, 15); assert.equal(BUILDINGS.bank.goldP, 20);
});

test('전도 방침: 정해 두면 선교사가 알아서 움직이고, 직접 움직인 선교사는 그대로 둔다', () => {
  const G = createGame({ seed: 'PRAY', size: 'small', type: 'pangaea', players: 8, speed: 'normal' }), s = G.S[0]; if (!citiesOf(G, 0).length) command(G, 0, { t: 'found', unit: G.units.find(u => u.owner === 0 && u.kind === 'settler').id });
  const home = citiesOf(G, 0)[0], run = n => { for (let i = 0; i < n * SEC; i++) step(G); }, monks = () => G.units.filter(u => u.owner === 0 && u.kind === 'missionary'); s.techs.add('ritual'); home.b.push('shrine'); s.faith = 60;
  assert.equal(command(G, 0, { t: 'religion', id: 'harvest' }), ''); s.faith = 400; run(5); assert.equal(monks().length, 0, '처음에는 꺼져 있다');
  const near = G.cities.filter(c => c.owner > 0).sort((a, b) => distance(G.map, a.tile, home.tile) - distance(G.map, b.tile, home.tile))[0], o = near.owner; s.met.add(o); G.S[o].met.add(0); G.known[0].add(near.id); near.f = [0]; near.r = -1;
  assert.notEqual(command(G, 0, { t: 'pray', way: 'nope' }), ''); assert.notEqual(command(G, 0, { t: 'pray', nation: 0 }), ''); assert.equal(command(G, 0, { t: 'pray', way: 'pick', nation: o }), '');
  run(6); assert.ok(monks().length > 0 && monks().every(u => !u.hand), '스스로 선교사를 부른다'); assert.ok(monks().some(u => u.mission === near.id), '고른 나라로 간다');
  const u = monks()[0]; command(G, 0, { t: 'stop', units: [u.id] }); assert.ok(u.hand); run(4); assert.ok(!u.mission && !u.path.length, '직접 멈춘 선교사는 그대로 있다'); assert.equal(command(G, 0, { t: 'pray', units: [u.id] }), ''); assert.ok(!u.hand);
  G.S[o].ban = true; run(3); assert.ok(monks().every(u => u.mission !== near.id), '포교금지령이 내린 나라에는 가지 않는다'); assert.match(religionHtml(G, 0, {}), /나라 고르기.*전도할 나라.*신앙 쓰는 곳/s);
  command(G, 0, { t: 'pray', way: 'home', use: 'feast' }); s.faith = 2000; run(3); assert.ok(s.feast > 0, '축제를 스스로 연다');
  const sent = {}, S = snapshotFor(G, 0, sent); assert.deepEqual(JSON.parse(JSON.stringify(S)).m.pray.way, 'home');
});

test('조공: 아무것도 바치지 않는 조공은 제안도, 정하기도, 수락도 할 수 없다', () => {
  const T = (gold, faith = 0, res = {}) => ({ gold, sci: 0, cul: 0, faith, res }); for (const tie of ['protect', 'colony']) {
    const G = world('zero' + tie); bind(G, 0, 1, tie); run(G, 3); G.S[1].base.faith = 0; G.S[1].unrest = 100; const old = JSON.stringify(G.S[1].tax);
    for (const x of [T(0), T(0, 40), T(0, 0, { uranium: 9 }), { res: {} }]) { assert.notEqual(command(G, 1, { t: 'offer', to: 0, pact: ['ease'], tax: x }), ''); assert.notEqual(command(G, 0, { t: 'tax', to: 1, tax: x }), ''); }
    assert.equal(JSON.stringify(G.S[1].tax), old); assert.match(diplomacyHtml(G, 1, [], '', { mode: 'tax', to: 0, sub: 1, re: null, tax: T(0) }), /조공이 너무 적습니다/); assert.equal(agree(G, 1, 0, { pact: ['ease'], tax: T(5) }), ''); assert.equal(G.S[1].tax.gold, 5);
  }
});
test('군단은 배로 바다를 건너 함께 내려 도시를 빼앗고, 배가 모자라면 몇 척인지 알린다', () => {
  const G = createGame({ seed: 's8', size: 'normal', type: 'isles', speed: 'normal', players: 8 }), s = G.S[0], c = G.cities[0], id = landsOf(G); G.noEvents = true; G.S.forEach((_, i) => grant(G, i, 3)); s.gold = 5000; G.fog[0].fill(1); const T = G.cities.filter(x => id[x.tile] !== id[c.tile]).sort((a, b) => distance(G.map, a.tile, c.tile) - distance(G.map, b.tile, c.tile))[0]; G.known[0].add(T.id); s.met.add(T.owner); G.S[T.owner].met.add(0);
  const C = o => command(G, 0, { t: 'corps', id: s.corps[0]?.id, ...o }); C({ do: 'new' }); const k = s.corps[0]; k.want = { pikeman: 12 }; for (let i = 0; i < 12; i++) addUnit(G, 'pikeman', 0, c.tile).corps = k.id; indexUnits(G); war(G, 0, T.owner);
  assert.match(C({ do: 'order', order: 'attack', target: T.id }), /배로 건너기/); assert.equal(C({ do: 'sea', on: true }), ''); assert.equal(C({ do: 'order', order: 'attack', target: T.id }), ''); run(G, 2); assert.equal(k.sail.step, 'muster'); assert.equal(k.sail.lack, 3); assert.match(corpsHtml(G, 0, { id: 0, mode: '' }, []), /배 3척 더 필요/);
  const wet = within(G.map, c.tile, 9).filter(t => G.map.terrain[t] === 1 && findPath(G, 0, 'galley', t, k.sail.port).length)[0]; for (let i = 0; i < 3; i++) addUnit(G, 'galley', 0, wet); indexUnits(G); let most = 0; for (let i = 0; i < 300 && T.owner; i++) { run(G, 1); most = Math.max(most, G.units.filter(u => u.in).length); } assert.equal(T.owner, 0); assert.equal(most, 12); run(G, 2); assert.ok(G.units.every(u => !u.fleet)); assert.equal(k.sail, null);
});

test('도시 역할은 필수: 정하기 전에는 아무것도 못 만들고, 비울 수 없고, AI는 바로 정한다', () => {
  const G = newGame(opt('must')), c = G.cities[0]; G.noEvents = true; assert.ok(G.units.every(u => u.kind === 'scout')); // 처음에는 정찰병뿐이다
  assert.match(cityHtml(G, 0, c), /도시 역할 정하기/); assert.match(roleAsk(G, 0), /역할을 정하세요/); for (const item of ['u:scout', 'b:monument']) assert.match(command(G, 0, { t: 'build', city: c.id, item }), /역할/); run(G, 20); assert.equal(c.queue.length, 0); // 군단도 이 도시에서는 못 만든다
  assert.equal(command(G, 0, { t: 'role', city: c.id, role: 'army' }), ''); assert.equal(command(G, 0, { t: 'build', city: c.id, item: 'u:scout' }), ''); assert.equal(roleAsk(G, 0), ''); assert.doesNotMatch(cityHtml(G, 0, c), /도시 역할 정하기/); c.roleAt = -1e9; assert.match(command(G, 0, { t: 'role', city: c.id, role: '' }), /비워/); assert.equal(c.role, 'army');
  for (let i = 0; i < 400; i++) { step(G); runAI(G, p => p > 0); } assert.ok(G.cities.filter(x => x.owner > 0).every(x => x.role));
});

test('멸망한 플레이어의 국가는 AI가 되살리지 않는다', () => {
  const G = pair('dead'), c = G.cities.find(c => c.owner === 1); grant(G, 0, 6); G.S.forEach(s => { s.techs = new Set(TECHS.map(t => t.id)); }); G.cities.push({ ...structuredClone(c), id: 7777, home: 0, capital: false, tile: c.tile + 20, b: [], territory: [] }); transferCity(G, c, 0); G.cities.at(-1).owner = 0; G.S[1].alive = false; G.bots = new Set([1]); assert.ok(canRestore(G, 0, c)); G.bots = new Set(); assert.equal(canRestore(G, 0, c), false); assert.notEqual(command(G, 0, { t: 'restore', city: c.id }), ''); assert.equal(G.S[1].alive, false);
});
test('같은 국가의 유닛은 서 있는 칸을 지나가고, 군단은 여러 칸으로 넓게 싸운다', () => {
  const G = world('wide'), c = G.cities[0], ok = t => isPassable(G.map, t) && !isWater(G.map, t) && !G.cityAt.get(t); let line; for (let t = 0; t < G.owner.length && !line; t++) if (ok(t)) for (let d = 0; d < 6 && !line; d++) { const l = [t]; while (l.length < 5) { const n = neighbor(G.map, l.at(-1), d); if (n === undefined || n < 0 || !ok(n) || G.map.relief[n] || G.map.feature[n]) break; l.push(n); } if (l.length === 5) line = l; } G.units = []; G.fog[0].fill(1);
  addUnit(G, 'archer', 0, line[2]); for (let i = 0; i < 5; i++) addUnit(G, 'archer', 0, line[2]); const u = addUnit(G, 'warrior', 0, line[0]); indexUnits(G); assert.equal(command(G, 0, { t: 'move', units: [u.id], to: line[4] }), ''); const seen = new Set(); for (let i = 0; i < 900 && u.tile !== line[4]; i++) { step(G); seen.add(u.tile); } assert.equal(u.tile, line[4]); assert.ok(seen.has(line[2]));
});

test('군단은 놓아둔 자리에 머물고, 지도의 칸으로 옮기며, 만들기는 모자란 만큼 한 번만 한다', () => {
  const G = createGame({ seed: 'corps', size: 'normal', type: 'pangaea', speed: 'normal', players: 8 }); G.noEvents = true; const s = G.S[0], c = G.cities[0], C = o => command(G, 0, { t: 'corps', id: s.corps[0]?.id, ...o }); G.units = []; grant(G, 0, 1); s.gold = 5000; G.fog[0].fill(1); G.owner.forEach((o, t) => { if (o > 0) G.owner[t] = -1; }); C({ do: 'new' }); const k = s.corps[0];
  const far = within(G.map, c.tile, 9).find(t => distance(G.map, t, c.tile) === 8 && isPassable(G.map, t) && !isWater(G.map, t) && findPath(G, 0, 'warrior', c.tile, t).length < 14 && findPath(G, 0, 'warrior', c.tile, t).length); k.want = { warrior: 3 }; assert.equal(C({ do: 'call' }), ''); assert.equal(k.call, 3); for (let i = 0; i < 5; i++) { run(G, 2); c.progress = 1e5; } run(G, 2); assert.equal(troops(G, 0, k.id).length, 3); assert.equal(k.call, 0); assert.equal(c.queue.length, 0); assert.notEqual(C({ do: 'call' }), '');
  assert.equal(C({ do: 'order', order: 'stay', target: far }), ''); run(G, 90); assert.ok(troops(G, 0, k.id).every(u => distance(G.map, u.tile, far) <= 4)); const at = troops(G, 0, k.id).map(u => u.tile).join(); run(G, 40); assert.equal(troops(G, 0, k.id).map(u => u.tile).join(), at); // 도시로 돌아가지 않는다
  const late = addUnit(G, 'warrior', 0, c.tile); late.corps = k.id; run(G, 90); assert.ok(distance(G.map, late.tile, far) <= 4); G.units = G.units.filter(u => u !== late); run(G, 5); assert.equal(c.queue.length, 0); assert.match(corpsHtml(G, 0, { id: 0, mode: '' }, []), /대기 중/); assert.match(legionsHtml(G, 0, 0), /1군단.*3기 대기/); assert.notEqual(C({ do: 'order', order: 'stay', target: -5 }), '');
});
test('도시를 공격하는 적은 수의 군단은 흩어지지 않고 한 칸에 뭉쳐 싸운다', () => {
  const G = createGame({ seed: 'corps', size: 'normal', type: 'pangaea', speed: 'normal', players: 8 }); G.noEvents = true; const s = G.S[0], c = G.cities[0], C = o => command(G, 0, { t: 'corps', id: s.corps[0]?.id, ...o }); G.S.forEach((x, i) => { if (i) { x.met.add(0); s.met.add(i); } }); grant(G, 0, 1); G.fog[0].fill(1);
  const T = G.cities.filter(x => x.owner).map(x => [findPath(G, 0, 'scout', c.tile, x.tile).length || 999, x]).sort((a, b) => a[0] - b[0])[0][1]; G.known[0].add(T.id); war(G, 0, T.owner); G.units = []; G.owner.forEach((o, t) => { if (o > 0 && o !== T.owner) G.owner[t] = -1; });
  C({ do: 'new' }); const k = s.corps[0]; for (let i = 0; i < 5; i++) addUnit(G, 'swordsman', 0, c.tile).corps = k.id; indexUnits(G); assert.equal(C({ do: 'order', order: 'attack', target: T.id }), '');
  let near = 0, apart = 0; for (let i = 0; i < 400 * SEC && T.owner; i++) { G.owner.forEach((o, t) => { if (o > 0 && o !== T.owner) G.owner[t] = -1; }); step(G); const l = troops(G, 0, k.id); if (T.owner && l.some(u => distance(G.map, u.tile, T.tile) === 1)) { near++; if (new Set(l.map(u => u.tile)).size > 1) apart++; } }
  assert.ok(near > 200, '도시에 닿음 ' + near); assert.ok(apart < near * 0.05, `흩어짐 ${apart}/${near}`);
});
test('후퇴를 누르면 싸우던 군단도 바로 빠져나와 도시로 돌아온다', () => {
  const G = createGame({ seed: 'b1', size: 'small', type: 'pangaea', speed: 'normal', players: 8 }), c = G.cities[0]; G.noEvents = true; G.units = []; G.owner.forEach((o, t) => { if (o > 0) G.owner[t] = -1; }); G.S[0].war.add(1); G.S[1].war.add(0); G.fog[0].fill(1); G.fog[1].fill(1); command(G, 0, { t: 'corps', do: 'new' }); const k = G.S[0].corps[0], ok = t => isPassable(G.map, t) && !isWater(G.map, t);
  const a = within(G.map, c.tile, 6).find(t => distance(G.map, t, c.tile) === 6 && ok(t) && findPath(G, 0, 'warrior', c.tile, t).length), b = neighbors(G.map, a).filter(ok).sort((x, y) => distance(G.map, y, c.tile) - distance(G.map, x, c.tile))[0]; for (let i = 0; i < 6; i++) { addUnit(G, 'swordsman', 0, a).corps = k.id; addUnit(G, 'swordsman', 1, b); } indexUnits(G); updateFog(G, 0); updateFog(G, 1); command(G, 0, { t: 'corps', do: 'order', id: k.id, order: 'stay', target: a }); run(G, 20); const n = troops(G, 0, k.id); assert.ok(n.some(u => u.hp < UNITS.swordsman.hp)); assert.ok(n.some(u => distance(G.map, u.tile, c.tile) > 3)); // 그대로 두면 물러나지 않는다
  assert.equal(command(G, 0, { t: 'corps', do: 'order', id: k.id, order: 'back' }), ''); run(G, 40); const l = troops(G, 0, k.id); assert.ok(l.length); assert.ok(l.every(u => distance(G.map, u.tile, c.tile) <= 3));
});
test('튜토리얼에서 도시를 공격하면 도시를 돌아가지 않고 길이 닿는 칸에서 바로 공격한다', () => {
  const T = createTutorial(), G = T.G, x = { sel: [], panel: '' }, last = STEPS.findIndex(s => s.title === '도시 빼앗기'); for (let i = 0; i <= last; i++) { enterStep(T, i, x); run(G, 2); } run(G, 9); const c = G.cities.find(c => c.id === T.foeCity), k = G.S[0].corps[0], l = troops(G, 0, k.id), door = findPath(G, 0, 'spearman', l[0].tile, c.tile).find(t => distance(G.map, t, c.tile) === 1);
  assert.equal(command(G, 0, { t: 'corps', do: 'order', id: k.id, order: 'attack', target: c.id }), ''); const ring = new Set(); for (let i = 0; i < 120 * SEC && c.owner; i++) { step(G); for (const u of troops(G, 0, k.id)) if (c.owner && UNITS[u.kind].range === undefined && distance(G.map, u.tile, c.tile) === 1) ring.add(u.tile); } assert.equal(c.owner, 0); assert.deepEqual([...ring], [door]);
});
test('성벽과 요새를 지으면 도시가 더 세게, 더 많은 적을 쏜다', () => {
  const hits = walls => { const G = world('fire'), c = G.cities[0]; war(G, 1, 0); G.fog.forEach(f => f.fill(1)); G.units = []; c.b = walls; const at = within(G.map, c.tile, 2).filter(t => distance(G.map, t, c.tile) === 2 && isPassable(G.map, t) && !isWater(G.map, t) && !G.cityAt.get(t))[0], l = Array.from({ length: 4 }, () => addUnit(G, 'knight', 1, at)); G.owner[at] = -1; indexUnits(G); for (let i = 0; i < 20; i++) step(G); return l.map(u => u.hp).filter(h => h < UNITS.knight.hp).map(h => UNITS.knight.hp - h); };
  const none = hits([]), wall = hits(['walls']), fort = hits(['walls', 'bunker']), avg = l => l.reduce((a, b) => a + b, 0) / l.length; assert.deepEqual([none.length, wall.length, fort.length], [1, 2, 3]); assert.ok(avg(wall) > avg(none) && avg(fort) > avg(wall));
});
test('전선을 맡은 군단은 국경에 늘어서서 막고, 진격하면 도시를 차례로 빼앗고, 멈추면 전선으로 돌아온다', () => {
  const G = createGame({ seed: 'corps', size: 'normal', type: 'pangaea', speed: 'normal', players: 8 }), s = G.S[0]; G.noEvents = true; G.units = []; G.S.forEach((x, i) => { grant(G, i, 2); if (i) { x.met.add(0); s.met.add(i); } }); G.fog[0].fill(1);
  const [n, A, B] = G.cities.filter(x => x.owner).map(b => [findPath(G, 0, 'scout', G.cities[0].tile, b.tile).length || 999, G.cities[0], b]).sort((a, b) => a[0] - b[0])[0], o = B.owner; assert.ok(n < 40); G.known[0].add(B.id); G.owner.forEach((_, t) => { const x = distance(G.map, t, A.tile), y = distance(G.map, t, B.tile); G.owner[t] = Math.min(x, y) <= n / 2 ? x <= y ? 0 : o : -1; });
  const C = x => command(G, 0, { t: 'corps', id: s.corps[0]?.id, ...x }); C({ do: 'new' }); const k = s.corps[0]; assert.notEqual(C({ do: 'order', order: 'front', target: o }), ''); for (let i = 0; i < 20; i++) addUnit(G, i % 3 ? 'swordsman' : 'archer', 0, A.tile).corps = k.id; indexUnits(G); for (const t of [0, -1, 99, 'x']) assert.notEqual(C({ do: 'order', order: 'front', target: t }), ''); assert.notEqual(C({ do: 'push', on: true }), '');
  assert.equal(C({ do: 'order', order: 'front', target: o }), ''); s.gold = 1e5; run(G, 90); const l = troops(G, 0, k.id), line = frontOf(G, 0, o); assert.ok(line.length > 3); assert.ok(k.st.posts.length > 2); assert.ok(l.every(u => G.owner[u.tile] === 0 && line.some(t => distance(G.map, t, u.tile) <= 2))); assert.equal(new Set(l.map(u => u.post)).size, k.st.posts.length); run(G, 30); const now = l.map(u => [u, u.tile, u.post]); run(G, 60); assert.ok(now.every(([u, t, post]) => u.tile === t || u.post !== post)); assert.ok(l.every(u => distance(G.map, u.tile, u.post) <= 2)); // 제자리에 있는다
  assert.match(C({ do: 'push', on: true }), /전쟁/); war(G, 0, o); const foe = addUnit(G, 'warrior', o, neighbors(G.map, k.st.posts[0]).find(t => isPassable(G.map, t) && !G.at.get(t)?.length)); indexUnits(G); run(G, 60); assert.ok(!G.units.includes(foe)); // 넘어온 적을 몰아낸다
  assert.match(legionsHtml(G, 0, 0), /전선.*진격/); assert.match(corpsHtml(G, 0, { id: k.id, mode: 'front' }, []), new RegExp(G.nations[o].name)); assert.equal(C({ do: 'push', on: true }), ''); assert.equal(k.target, B.id); run(G, 5); assert.equal(C({ do: 'push', on: false }), ''); assert.equal(k.order, 'front'); C({ do: 'push', on: true }); for (let i = 0; i < 300 && B.owner; i++) run(G, 1); assert.equal(B.owner, 0); run(G, 3); assert.equal(k.push, false);
});
test('근접 유닛은 앞자리가 막히면 기다리지 않고 돌아가서 함께 싸운다', () => {
  for (const front of ['swordsman', 'archer']) {
    const G = createGame({ seed: 'b1', size: 'small', type: 'pangaea', speed: 'normal', players: 8 }), { map } = G, ok = t => isPassable(map, t) && !isWater(map, t); G.noEvents = true; G.units = []; G.owner.fill(-1); G.S[0].war.add(1); G.S[1].war.add(0); G.fog[0].fill(1); G.fog[1].fill(1);
    const a = map.terrain.findIndex((_, t) => G.cities.every(c => distance(map, c.tile, t) > 6) && within(map, t, 3).every(ok)), b = neighbors(map, a)[0], tail = neighbors(map, a)[3], end = neighbors(map, b)[0]; command(G, 0, { t: 'corps', do: 'new' }); const k = G.S[0].corps[0];
    for (let i = 0; i < 4; i++) { addUnit(G, front, 0, a).corps = k.id; addUnit(G, 'swordsman', 0, tail).corps = k.id; addUnit(G, 'warrior', 1, b).hp = 9999; addUnit(G, 'archer', 1, end); } indexUnits(G); updateFog(G, 0); updateFog(G, 1); command(G, 0, { t: 'corps', do: 'order', id: k.id, order: 'stay', target: a });
    const back = G.units.filter(u => u.owner === 0 && u.tile === tail); let when = 0; for (let i = 0; i < 40 && !when; i++) { run(G, 1); if (back.every(u => neighbors(map, u.tile).some(t => G.at.get(t)?.some(o => o.owner === 1)))) when = i + 1; } assert.ok(when && when <= 25, `${front} 뒤의 부대가 ${when}초 만에 붙음`); assert.ok(G.units.some(u => u.owner === 1 && u.kind === 'warrior')); // 앞의 적이 죽기 전에 이미 싸운다
  }
});
test('전쟁 중에는 새 동맹도, 다른 국가의 보호국이 되는 것도 안 되고, 싸우는 상대에게 굴복하는 것은 된다', () => {
  const G = world('hide'); G.S.forEach((s, i) => { grant(G, i, 5); G.S.forEach((_, j) => { if (i !== j) s.met.add(j); }); }); war(G, 0, 1); const deal = (from, to, pact) => command(G, from, { t: 'offer', to, pact });
  for (const p of ['protect', 'submit', 'serve', 'colony']) { assert.match(deal(1, 2, [p]), /전쟁 중/); assert.match(deal(2, 1, [p]), /전쟁 중/); } assert.match(deal(1, 2, ['ally']), /전쟁 중/); assert.match(deal(2, 0, ['ally']), /전쟁 중/); assert.ok(atWar(G, 0, 1)); assert.doesNotMatch(deal(1, 0, ['submit', 'peace']), /전쟁 중/); assert.doesNotMatch(deal(2, 3, ['ally']), /전쟁 중/);
});
const corridor = seed => { // 0의 땅과 1의 땅 사이를 2의 땅이 통째로 막는다
  const G = createGame({ seed, size: 'normal', type: 'pangaea', speed: 'normal', players: 8 }); G.noEvents = true; G.units = []; G.S.forEach((s, i) => { grant(G, i, 3); G.S.forEach((_, j) => { if (i !== j) s.met.add(j); }); }); G.fog.forEach(f => f.fill(1)); const id = landsOf(G), A = G.cities[0], B = G.cities.find(c => c.owner && id[c.tile] === id[A.tile]); G.known[0].add(B.id);
  G.owner.forEach((_, t) => { G.owner[t] = distance(G.map, t, A.tile) <= 2 ? 0 : distance(G.map, t, B.tile) <= 1 ? B.owner : -1; }); const o = G.cities.find(c => c.owner && c !== B).owner; G.owner.forEach((x, t) => { if (x < 0 && !G.cityAt.get(t)) G.owner[t] = o; }); return { G, A, B, o };
};
test('전쟁을 선포하면 길을 막은 국가에 군대 통행을 저절로 부탁한다', () => {
  const { G, B, o } = corridor('way'); G.S[0].rel[B.owner] = G.S[B.owner].rel[0] = -100; G.S[0].gold = 0; assert.equal(warProblem(G, 0, B.owner), ''); assert.equal(command(G, 0, { t: 'war', to: B.owner }), ''); const x = G.offers.find(x => x.from === 0 && x.to === o); assert.ok(x?.want.pass); assert.equal(x.aterm, 600);
  assert.equal(command(G, o, { t: 'answer', id: x.id, yes: true }), ''); assert.ok(mayPass(G, 0, o));
  const H = corridor('way'); H.G.S[H.o].pass.add(0); H.G.S[0].rel[H.B.owner] = H.G.S[H.B.owner].rel[0] = -100; command(H.G, 0, { t: 'war', to: H.B.owner }); assert.ok(!H.G.offers.some(x => x.from === 0)); // 이미 지나갈 수 있으면 부탁하지 않는다
});
test('평화가 되면 5분 동안 서로의 땅을 지나고, 갇힌 유닛은 언제든 우리 땅으로 걸어 나온다', () => {
  const { G, A, B } = corridor('home'), o = B.owner; war(G, 0, o); G.owner.forEach((x, t) => { if (x !== 0) G.owner[t] = o; }); const at = findPath(G, 0, 'swordsman', A.tile, B.tile).find(t => distance(G.map, t, A.tile) === 7), u = addUnit(G, 'swordsman', 0, at); indexUnits(G); makePeace(G, 0, o); assert.ok(mayPass(G, 0, o)); assert.ok(mayPass(G, o, 0)); run(G, 5); assert.equal(u.tile, at);
  const to = neighbors(G.map, at).find(t => canEnter(G, 0, 'swordsman', t)); command(G, 0, { t: 'move', units: [u.id], to }); run(G, 20); assert.equal(u.tile, to); const saw = snapshotFor(G, 0, {}, true); assert.ok(JSON.stringify(saw).includes('leave'));
  for (const t of within(G.map, u.tile, 1)) G.owner[t] = -1; G.S[0].leave[o] = G.S[o].leave[0] = G.tick; run(G, 6); assert.ok(!mayPass(G, 0, o)); assert.ok(u.lost); command(G, 0, { t: 'move', units: [u.id], to: neighbors(G.map, A.tile).find(t => canEnter(G, 0, 'swordsman', t)) }); run(G, 120); assert.equal(G.owner[u.tile], 0); assert.ok(!u.lost);
});
test('이른 시대 유닛은 유지비가 싸고, 빚을 진 AI는 군대를 줄인다', () => {
  assert.ok(keep('swordsman') < 0.51 * UNITS.swordsman.cost ** 1.3 * 0.0136); assert.ok(Math.abs(keep('tank') - UNITS.tank.cost ** 1.3 * 0.0136) < 0.3 * keep('tank'));
  const G = world('debt'); G.units = []; for (let i = 0; i < 70; i++) addUnit(G, 'swordsman', 1, G.cities.find(c => c.owner === 1).tile); indexUnits(G); G.S[1].gold = 0; for (let i = 0; i < 90 * SEC; i++) { runAI(G, p => p === 1); step(G); } assert.ok(G.units.filter(u => u.owner === 1 && u.kind === 'swordsman').length < 65);
});
test('수도에서 멀다는 까닭으로는 민심이 나빠지지 않는다', () => {
  const G = world('distance'), a = G.cities[0], b = G.cities.map(c => c).sort((x, y) => distance(G.map, y.tile, a.tile) - distance(G.map, x.tile, a.tile))[0]; transferCity(G, b, 0); assert.ok(distance(G.map, a.tile, b.tile) > 12); assert.ok(!moodWhy(G, b).some(([t]) => /거리|멀/.test(t)));
});
test('반란군은 전쟁 상대라 군단으로 공격할 수 있고, 반란군과 빼앗긴 도시를 모두 정리하고 멈춘다', () => {
  for (const taken of [false, true]) {
    const G = createGame({ seed: 'r1', size: 'small', type: 'pangaea', speed: 'normal', players: 8 }), { map } = G, A = G.cities[0]; G.noEvents = true; grant(G, 0, 2);
    const at = Array.from(map.terrain, (_, t) => t).find(t => distance(map, t, A.tile) === 6 && !isWater(map, t) && isPassable(map, t) && G.owner[t] < 0 && findPath(G, 0, 'scout', A.tile, t).length && G.cities.every(c => distance(map, c.tile, t) > 4)); command(G, 0, { t: 'found', unit: addUnit(G, 'settler', 0, at).id }); const c = G.cities.at(-1); Object.assign(c, { pop: 9, role: 'work', joy: -6, lift: -5 });
    G.units = []; command(G, 0, { t: 'corps', do: 'new' }); const k = G.S[0].corps[0], C = o => command(G, 0, { t: 'corps', do: 'order', id: k.id, ...o }); for (let i = 0; i < 8; i++) addUnit(G, i % 3 ? 'swordsman' : 'archer', 0, A.tile).corps = k.id; indexUnits(G); run(G, 1); assert.match(C({ order: 'quell' }), /반란군이 없습니다/);
    c.anger = 1e4; Object.assign(c, { joy: -6, lift: -5 }); run(G, 2); assert.ok(rebelsOf(G, 0) >= 0); for (let i = 0; i < 200 && taken && c.owner === 0; i++) run(G, 1); assert.match(corpsHtml(G, 0, { id: k.id, mode: 'attack' }, []), /전투 중.*"order":"quell"/s);
    assert.equal(C(taken ? { order: 'quell' } : { order: 'attack', target: c.id }), ''); assert.equal(k.order, 'quell'); assert.match(legionsHtml(G, 0, 0), /공격/); for (let i = 0; i < 180 && rebelsOf(G, 0) >= 0; i++) run(G, 1); assert.ok(rebelsOf(G, 0) < 0); assert.equal(c.owner, 0); run(G, 2); assert.equal(k.order, 'stay');
  }
});
test('정복 승리는 수도 절반, 과학 승리는 현대 기술 4개와 우주 계획 세 가지면 된다', () => {
  let G = world('half'); const n = G.nations.length; assert.equal(capNeed(G), n / 2); G.cities.forEach((c, i) => { if (i && i < n / 2 - 1) c.owner = 0; }); run(G, 2); assert.ok(!G.over); G.cities[n / 2 - 1].owner = 0; run(G, 2); assert.deepEqual(G.over, { p: 0, how: 'conquest' });
  G = world('space'); const s = G.S[0], c = G.cities[0], last = TECHS.filter(t => t.era === 7); grant(G, 0, 7); for (const t of last.slice(0, 3)) s.techs.add(t.id); assert.match(buildProblem(G, c, 'p:satellite'), /4개/); s.techs.add(last[3].id);
  for (const k of ['satellite', 'moon', 'colony']) { assert.equal(buildProblem(G, c, 'p:' + k), ''); assert.equal(command(G, 0, { t: 'build', city: c.id, item: 'p:' + k }), ''); for (let i = 0; i < 20 && c.bq.length; i++) { c.bp = 1e6; run(G, 1); } } assert.deepEqual(G.over, { p: 0, how: 'science' });
});
test('한 칸에 넘치게 겹친 유닛은 공격하지 못하고, 싸우는 중에도 옆 칸으로 나뉜다', () => {
  for (const ai of [false, true]) {
    const G = createGame({ seed: 'b1', size: 'small', type: 'pangaea', speed: 'normal', players: 8 }), { map } = G, ok = t => isPassable(map, t) && !isWater(map, t); G.noEvents = true; G.units = []; G.owner.fill(-1); G.S[0].war.add(1); G.S[1].war.add(0); G.fog[0].fill(1); G.fog[1].fill(1); if (ai) G.bots = new Set([0]);
    const a = map.terrain.findIndex((_, t) => G.cities.every(c => distance(map, c.tile, t) > 6) && within(map, t, 3).every(ok)), b = neighbors(map, a)[0], l = []; for (let i = 0; i < 17; i++) l.push(addUnit(G, 'tank', 0, a)); for (let i = 0; i < 5; i++) addUnit(G, 'mbt', 1, b).hp = 9999; indexUnits(G); updateFog(G, 0); updateFog(G, 1);
    assert.equal(l.filter(u => !extra(G, u)).length, packOf('tank')); run(G, 1); assert.ok(l.filter(u => u.last > 0).length <= packOf('tank')); run(G, 14); const n = new Map(); for (const u of G.units) if (u.owner === 0 && !u.path.length) n.set(u.tile, (n.get(u.tile) ?? 0) + 1); assert.ok(Math.max(...n.values()) <= packOf('tank'), JSON.stringify([...n]));
  }
});
test('전선배치: 근접은 국경 바로 한 칸 뒤에 나뉘어 서고, 원거리는 근접의 바로 뒤에 선다', () => {
  for (const seed of ['f1', 'f2', 'f4']) {
    const G = createGame({ seed, size: 'normal', type: 'pangaea', speed: 'normal', players: 8 }), { map } = G, s = G.S[0], A = G.cities[0]; G.noEvents = true; G.units = []; G.S.forEach((x, i) => { grant(G, i, 3); x.gold = 1e5; if (i) { x.met.add(0); s.met.add(i); } }); G.fog[0].fill(1);
    const B = G.cities.filter(x => x.owner).map(b => [findPath(G, 0, 'scout', A.tile, b.tile).length || 999, b]).sort((a, b) => a[0] - b[0])[0][1], o = B.owner; G.known[0].add(B.id); G.owner.forEach((_, t) => { const x = distance(map, t, A.tile), y = distance(map, t, B.tile); G.owner[t] = Math.min(x, y) <= 7 ? x <= y ? 0 : o : -1; });
    command(G, 0, { t: 'corps', do: 'new' }); const k = s.corps[0]; for (let i = 0; i < 16; i++) addUnit(G, ['swordsman', 'archer', 'horseman'][i % 3], 0, A.tile).corps = k.id; indexUnits(G); assert.equal(command(G, 0, { t: 'corps', do: 'order', id: k.id, order: 'front', target: o }), ''); run(G, 90);
    const l = troops(G, 0, k.id), line = frontOf(G, 0, o), row = rowOf(G, 0, line), at = new Map(); for (const u of l) at.set(u.tile, [...(at.get(u.tile) ?? []), u.kind]); const men = l.filter(u => u.kind !== 'archer'), bows = l.filter(u => u.kind === 'archer'), deep = t => Math.min(...line.map(x => distance(map, x, t))); assert.ok(men.every(u => row.includes(u.tile) && deep(u.tile) === 1)); assert.ok(bows.every(u => deep(u.tile) === 2 && men.some(x => distance(map, x.tile, u.tile) === 1))); assert.ok(at.size >= Math.min(row.length - 1, 6)); assert.ok([...at.values()].every(x => new Set(x).size === 1 && x.length <= 4)); assert.ok(row.every(t => [...at.keys()].some(x => distance(map, x, t) <= 1)));
  }
});
test('배는 군단이 아니라 도시에서 직접 뽑고, 정찰병과 개척자는 도시 안에서 나와 머문다', () => {
  const G = world('dock'), c = G.cities.find(c => neighbors(G.map, c.tile).some(t => G.map.terrain[t] === T.COAST)), out = k => { c.queue = []; assert.equal(command(G, 0, { t: 'build', city: c.id, item: 'u:' + k }), ''); c.progress = 1e9; run(G, 0.2); return G.units.at(-1); }; c.owner = 0; c.pop = 5; indexUnits(G); assert.ok(!KINDS.sea); assert.ok(!recruits(G, 0).some(k => UNITS[k].dom === 'sea'));
  for (const k of ['scout', 'settler']) { const u = out(k); assert.equal(u.tile, c.tile); run(G, 10); assert.equal(u.tile, c.tile); const to = neighbors(G.map, c.tile).find(t => canEnter(G, 0, k, t)); command(G, 0, { t: 'move', units: [u.id], to }); run(G, 8); assert.equal(u.tile, to); command(G, 0, { t: 'move', units: [u.id], to: c.tile }); run(G, 12); assert.equal(u.tile, c.tile); }
  assert.match(cityHtml(G, 0, c), /u:(galley|frigate|battleship)/); const n = c, ship = Object.keys(UNITS).find(k => UNITS[k].dom === 'sea' && !buildProblem(G, n, 'u:' + k)); const u = out(ship); assert.ok(isWater(G.map, u.tile)); assert.ok(!u.corps); command(G, 0, { t: 'corps', do: 'new' }); command(G, 0, { t: 'corps', do: 'join', id: G.S[0].corps[0].id, units: [u.id] }); assert.ok(!u.corps);
});
test('쉬움 AI는 자원은 같지만 도시와 군대를 보통보다 훨씬 적게 갖춘다', () => {
  const at = lv => { const G = createGame({ ...opt('lv'), players: 8, ai: Array(8).fill(lv) }); for (let i = 0; i < 660 * SEC; i++) { step(G); runAI(G, () => true); } return [G.cities.length, G.units.filter(u => UNITS[u.kind].str && u.kind !== 'scout').length]; }; const [ec, ea] = at(0), [nc, na] = at(1); assert.ok(ec < nc * 0.85, `도시 ${ec}/${nc}`); assert.ok(ea < na * 0.75, `병력 ${ea}/${na}`);
});
test('휴대폰 기술 화면도 이어진 그림이다: 모든 기술과 선이 나오고, 시대 단추와 연구하기 단추가 있다', async () => {
  const { techHtml, TREE_LINES } = await import('../src/tree.js'), G = createGame(opt('tl')), html = techHtml(G, 0, 'fire', true, '', true); for (const t of TECHS) assert.ok(html.includes(`class="node`) && html.includes(`data-t="${t.id}"`), t.id);
  assert.equal(html.split('<path ').length - 1, TREE_LINES.length); for (let e = 0; e < 8; e++) assert.ok(html.includes(`data-ui="te:${e}"`) && html.includes(`data-era="${e}"`)); assert.ok(html.includes('"tech":"fire"')); assert.ok(!techHtml(G, 0, 'fire', false).includes('data-ui="te:'));
});
