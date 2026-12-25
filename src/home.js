// 내정: 도시의 민심과 역할, 반란, 나라의 사건
import { neighbors, within, distance } from './hex.js';
import { isWater, RESOURCES } from './mapgen.js';
import { UNITS, BUILDINGS, health } from './data.js';
import { SEC, addUnit, atWar, bordering, capOf, citiesOf, cityMax, cityStr, foodNeed, has, indexUnits, isCap, popCap, newState, recalc, remod, say, sayAll, spread, techCost, updateFog } from './sim.js';
import { beside, soldier } from './squad.js';
import { drive, engage } from './corps.js';
import { isRebel, sway } from './war.js';

// ---------- 민심 ----------
export const MOODS = ['불만', '보통', '만족'], moodOf = c => (c.joy ?? 0) >= 2 ? 2 : (c.joy ?? 0) <= -2 ? 0 : 1, ANGRY = 180, WARN = 120, CALM = 300, SOOTHE_WAIT = 300;
export const bearable = (G, p) => 4 + G.S[p].era; // 이 인구까지는 민심이 떨어지지 않는다. 시대가 오를 때마다 1명씩 늘어난다
export function moodWhy(G, c) { // 민심을 올리고 내리는 까닭들 [글, 점수]
  const s = G.S[c.owner], out = [], add = (t, v) => { if (Math.abs(v) >= 0.1) out.push([t, Math.round(v * 10) / 10]); }; let n = 0; for (const b of c.b) if (BUILDINGS[b].cul || BUILDINGS[b].faith) n++; add('문화·종교 건물', Math.min(1.8, n * 0.5));
  if (s.r >= 0 && c.r >= 0) add(c.r === s.r ? '국교를 믿음' : '국교와 다른 종교', c.r === s.r ? 1 : -1); add('도시 옆의 군대', Math.min(1.5, G.units.reduce((a, u) => a + (u.owner === c.owner && !u.in && soldier(u) && distance(G.map, u.tile, c.tile) <= 1), 0) * 0.5));
  add('특산 자원', Math.min(1.2, new Set(c.territory.map(t => G.map.resource[t]).filter(r => r && RESOURCES[r].era <= s.era)).size * 0.4)); add(`인구가 ${bearable(G, c.owner)}명보다 많음`, -Math.max(0, c.pop - bearable(G, c.owner)) * 0.31); add('도시가 많은 나라', -Math.min(1.5, Math.max(0, citiesOf(G, c.owner).length - 4) * 0.15)); if (!capOf(G, c.owner)) add('수도를 잃음', -1);
  if (c.home !== c.owner && c.took !== undefined) add('새로 차지한 땅', -3 * Math.max(0, 1 - (G.tick - c.took) / (420 * SEC))); add('낮은 전쟁 지지도', s.sup < 20 ? -2 : s.sup < 40 ? -1 : 0); if (s.feast) add('축제', 1.5); add('최근에 있었던 일', c.lift ?? 0); return out;
}
export const cheer = (c, v) => { c.lift = Math.max(-5, Math.min(5, (c.lift ?? 0) + v)); c.joy = Math.max(-6, Math.min(6, (c.joy ?? 0) + v)); };
const setMood = (c, v) => { c.lift = Math.max(0, c.lift ?? 0) + 1; c.joy = v; c.anger = 0; };
function moodTick(G, p, c) {
  const goal = moodWhy(G, c).reduce((a, x) => a + x[1], 0), was = moodOf(c); c.joy = (c.joy ?? 0) + Math.sign(goal - (c.joy ?? 0)) * Math.min(0.03, Math.abs(goal - (c.joy ?? 0))); if (c.lift) c.lift = Math.abs(c.lift) < 0.012 ? 0 : c.lift - Math.sign(c.lift) * 0.01;
  const now = moodOf(c); if (now < was && now === 0) say(G, p, `${c.name}의 민심이 불만으로 떨어졌습니다`); if (c.riot) return; if (now || (c.calm ?? -1) > G.tick || isCap(c)) { c.anger = Math.max(0, (c.anger ?? 0) - 2); return; }
  c.anger = (c.anger ?? 0) + 1; if (c.anger === WARN) say(G, p, `${c.name}: 1분 뒤에 반란이 일어납니다. 도시 옆에 군대를 두거나 내정 화면에서 달래세요`); if (c.anger >= ANGRY) revolt(G, p, c);
}
export const sootheCost = (G, p, c) => Math.round((30 * (1 + G.S[p].era) + c.pop * 4 * (1 + G.S[p].era * 0.6)) / 5) * 5;
export function sootheProblem(G, p, c) { const left = Math.ceil(((c.soothed ?? -1e9) + SOOTHE_WAIT * SEC - G.tick) / SEC); return c.owner !== p ? '내 도시가 아닙니다' : c.riot ? '이미 반란이 일어났습니다. 반란군을 물리쳐야 합니다' : moodOf(c) ? '불만인 도시만 달랠 수 있습니다' : left > 0 ? `${left}초 뒤에 다시 달랠 수 있습니다` : G.S[p].gold < sootheCost(G, p, c) ? `금 ${sootheCost(G, p, c)}이 필요합니다` : ''; }

// ---------- 도시 역할 ----------
export const ROLES = { farm: ['농업', '🌾', '식량과 성장 +20%'], work: ['공업', '⚒️', '건물 생산 +20%'], army: ['군사', '⚔️', '유닛 생산 +20%'], trade: ['상업', '💰', '금 +20%'], study: ['학문', '📚', '과학과 문화 +20%'] }, ROLE_WAIT = 180;
export const noRole = (G, c) => !c.role && !isRebel(G, c.owner), NO_ROLE = '먼저 도시 역할을 정하세요'; // 역할이 없는 도시는 아무것도 만들지 못한다
export const roleFx = (c, k) => !c.role ? 1 : c.role === k ? 1.2 : 0.9;

// ---------- 반란 ----------
// 한 국가의 반란군은 여러 도시에서 일어나도 한 세력이다. G.nations 뒤쪽에 자리를 만들어 유닛과 도시의 주인으로 쓴다
export function rebelSlot(G, p) {
  const old = G.nations.findIndex(n => n.rebel === p); if (old >= 0) return old; const id = G.nations.length, b = G.nations[p].base ?? G.nations[p];
  G.nations.push({ id, name: b.name + ' 반란군', full: b.name + ' 반란군', capital: '', color: '#34343c', sub: '#d9473b', flag: G.nations[p].flag, rebel: p }); G.S.push(Object.assign(newState(G.nations.length), { alive: false, sup: 50 })); G.fog.push(new Uint8Array(G.owner.length)); G.known.push(new Set()); G.knownRev.push(0); G.events.push([]);
  G.S.forEach((s, i) => { s.rel[id] = i === id ? 0 : -60; }); G.S[id].rel = G.S.map(() => -60); return id;
}
export const rebelsOf = (G, p) => { const i = G.nations.findIndex(n => n.rebel === p); return i >= 0 && G.S[i].alive ? i : -1; };
const levy = (G, p) => ['mech', 'infantry', 'rifleman', 'musketeer', 'pikeman', 'spearman', 'warrior'].find(k => has(G, p, UNITS[k].tech));
function raise(G, R, p, c, n) { const kind = levy(G, p); for (let i = 0; i < n; i++) { const t = beside(G, R, kind, c.tile); if (t === c.tile) break; const u = addUnit(G, kind, R, t); G.at.set(t, [...(G.at.get(t) ?? []), u]); } }
export function revolt(G, p, c) {
  const R = rebelSlot(G, p), s = G.S[R], first = !s.alive; if (first) { Object.assign(s, { alive: true, st: {}, since: {}, war: new Set() }); s.techs = new Set(G.S[p].techs); s.era = G.S[p].era; remod(G, R); } engage(G, p, R); c.riot = true; c.anger = 0; c.hp *= 0.6; raise(G, R, p, c, Math.min(8, 2 + Math.floor(c.pop / 3))); indexUnits(G); updateFog(G, R);
  say(G, p, { k: 'riot', o: R, city: c.id }); for (let i = 0; i < G.S.length; i++) if (i !== p && G.S[i].met.has(p)) say(G, i, `${G.nations[p].name}의 ${c.name}에서 반란`); if (G.tally) G.tally.riots = (G.tally.riots ?? 0) + 1;
}
function rebelTick(G, R) { // 2초에 한 번. 모든 반란군이 가장 약한 도시로 함께 간다
  const s = G.S[R], p = G.nations[R].rebel, P = G.S[p], us = G.units.filter(u => u.owner === R), towns = citiesOf(G, R); s.techs = new Set(P.techs); s.era = Math.max(s.era, P.era);
  if (!us.length && !towns.length) { quell(G, R, p); return; } if (!P.alive) return;
  for (const c of towns) if (G.tick - (c.took ?? 0) > 20 * SEC && G.tick - (c.levy ?? c.took ?? 0) > 50 * SEC && us.length < 4 + towns.length * 4) { c.levy = G.tick; raise(G, R, p, c, 1); }
  if (!us.length) return; const field = us.filter(u => !towns.some(c => c.tile === u.tile && !us.some(x => x !== u && x.tile === c.tile && x.id < u.id))), at = field[0] ?? us[0]; let T = G.cities.find(c => c.id === s.aimAt && c.owner === p);
  if (!T || G.tick - (s.pickAt ?? -1e9) > 60 * SEC) { const v = c => (cityStr(G, c) + 5) * (c.riot ? 0.4 : 1) * (0.3 + c.hp / cityMax(c)) + within(G.map, c.tile, 1).flatMap(t => G.at.get(t) ?? []).reduce((a, u) => a + (u.owner === p ? UNITS[u.kind].str * health(u) * 0.7 : 0), 0) + distance(G.map, c.tile, at.tile) * 1.5; T = citiesOf(G, p).filter(c => walk(G, at.tile, c.tile)).sort((a, b) => v(a) - v(b))[0]; if (T && T.id !== s.aimAt) s.st = { phase: 'storm', at: G.tick }; s.aimAt = T?.id ?? -1; s.pickAt = G.tick; }
  if (T && field.length) drive(G, R, field, { order: 'attack', target: T, rally: at.tile }, s.st ??= { phase: 'storm', at: G.tick });
}
const walk = (G, a, b) => { const seen = new Set([a]), q = [a]; for (let i = 0; i < q.length && i < 6000; i++) { if (q[i] === b) return true; for (const t of neighbors(G.map, q[i])) if (!seen.has(t) && !isWater(G.map, t) && G.map.relief[t] !== 2) { seen.add(t); q.push(t); } } return false; };
function quell(G, R, p) { // 반란군과 반란 도시가 모두 없어지면 끝난다
  G.S[R].alive = false; for (const s of G.S) s.war.delete(R); G.S[R].war.clear(); for (const c of G.cities) if (c.riot) { c.riot = false; if (c.owner !== p) continue; setMood(c, 0); c.calm = G.tick + CALM * SEC; c.pop = Math.max(1, c.pop - 1); recalc(G, c); } if (G.S[p].alive) { say(G, p, '반란이 끝났습니다. 도시들이 안정을 되찾았습니다'); sway(G, p, 3); } G.cityRev++;
}
export function rebelTook(G, R, c, from) { // 반란군이 빼앗은 도시: 원래 다른 국가의 것이면 그 국가로 돌아가고, 아니면 반란 도시가 된다. 돌려줄 국가의 번호, 없으면 -1
  c.riot = false; c.anger = 0; c.joy = 0; return c.home !== from && !isRebel(G, c.home) && G.S[c.home]?.alive ? c.home : -1;
}

// ---------- 나라의 사건 ----------
const minute = (G, p) => Math.max(20 * (1 + G.S[p].era), Math.round((G.S[p].inc.gold ?? 0) * 60 / 5) * 5), worst = (l, f) => l.slice().sort((a, b) => f(a) - f(b))[0], grow = (G, c, n) => { for (let i = 0; i < n; i++) if (c.pop < popCap(c)) { c.pop++; spread(G, c); } recalc(G, c); }, shrink = (G, c, n) => { c.pop = Math.max(1, c.pop - n); c.food = 0; recalc(G, c); };
const near = (G, p) => G.nations.filter(n => n.rebel === undefined && n.id !== p && G.S[n.id].alive && G.S[p].met.has(n.id)).map(n => n.id), pick = (G, l) => l.length ? l[Math.floor(G.rng.next() * l.length)] : undefined;
// fit: 지금 일어날 수 있으면 { city, o, cost }를 돌려준다. yes와 no는 [단추, 결과 설명, 실행]. ai: 나서는 쪽이 얼마나 좋은지
export const EVENTS = {
  bounty: { icon: '🌾', name: '풍년', fit: (G, p, cs) => { const c = pick(G, cs.filter(c => c.y.food > 3)); return c && { city: c.id, gain: minute(G, p) }; }, text: e => `${e.c.name}의 곡식 창고가 가득 찼습니다.`, yes: ['남은 곡식 팔기', e => `금 +${e.gain}`, (G, p, e) => { G.S[p].gold += e.gain; }], no: ['백성에게 나누기', e => `${e.c.name} 인구 +1, 민심이 조금 좋아짐`, (G, p, e) => { grow(G, e.c, 1); cheer(e.c, 0.8); }], ai: 0.5 },
  famine: { icon: '🥀', name: '흉년', fit: (G, p, cs) => { const c = pick(G, cs.filter(c => c.y.food < 1 && c.pop > 3)); return c && { city: c.id, cost: minute(G, p) }; }, text: e => `${e.c.name}에 비가 오지 않아 먹을 것이 모자랍니다. 금을 쓸지, 백성이 견디게 할지 정해야 합니다.`, yes: ['곡식 사 오기', () => '금을 쓰고 인구를 지킴', () => {}], no: ['배급 줄이기', e => `금을 아끼고 ${e.c.name} 인구 -1, 민심이 조금 나빠짐`, (G, p, e) => { shrink(G, e.c, 1); cheer(e.c, -0.8); }], ai: 0.7 },
  strike: { icon: '✊', name: '파업', fit: (G, p, cs) => { const c = pick(G, cs.filter(c => moodOf(c) === 0 && !c.riot)); return c && { city: c.id, cost: minute(G, p) }; }, text: e => `${e.c.name}의 일꾼들이 일을 멈추려 합니다.`, yes: ['요구 들어주기', e => `${e.c.name}의 민심이 한 단계 좋아짐`, (G, p, e) => cheer(e.c, 3)], no: ['버티기', e => `금을 아끼고 ${e.c.name}의 생산이 1분 동안 멈춤`, (G, p, e) => { e.c.halt = G.tick + 60 * SEC; recalc(G, e.c); }], ai: 0.8 },
  migrants: { icon: '🧳', name: '이민 행렬', fit: (G, p, cs) => { const joy = l => l.reduce((a, c) => a + (c.joy ?? 0), 0) / Math.max(1, l.length), o = near(G, p).find(o => bordering(G, p, o) && joy(citiesOf(G, o)) < joy(cs) - 0.5), room = cs.filter(c => c.pop < popCap(c)); return o !== undefined && room.length ? { o, list: room.sort((a, b) => a.pop - b.pop).slice(0, 2).map(c => c.id) } : null; }, text: (e, G) => `${G.nations[e.o].name}의 백성들이 살기 좋은 우리 땅으로 오고 싶어 합니다.`, yes: ['받아들이기', e => `${e.l.map(c => c.name).join(', ')} 인구 +1, 민심이 조금 나빠짐`, (G, p, e) => { for (const c of e.l) { grow(G, c, 1); cheer(c, -0.8); } }], no: ['고향으로 돌려보내기', (e, G) => `${G.nations[e.o].name}와의 사이 +12, 민심이 조금 좋아짐`.replace(/([가-힣])와의/, josa), (G, p, e) => { mind(G, e.o, p, 12); for (const c of e.l) cheer(c, 0.8); }], ai: 0.7 },
  plague: { icon: '🤒', name: '전염병', fit: (G, p, cs) => { const c = pick(G, cs.filter(c => c.pop > 10)); return c && { city: c.id, cost: minute(G, p) * 2 }; }, text: e => `사람이 많은 ${e.c.name}에 병이 퍼지고 있습니다. 무엇을 잃을지 골라야 합니다.`, yes: ['의원을 보내기', () => '금을 많이 쓰고 인구를 지킴', () => {}], no: ['도시 문 닫기', e => `금을 아끼고 ${e.c.name} 인구 -${e.c.b.includes('hospital') ? '1 (병원 덕분에 덜 줄어듦)' : 2}, 생산이 1분 동안 멈춤`, (G, p, e) => { e.c.halt = G.tick + 60 * SEC; shrink(G, e.c, e.c.b.includes('hospital') ? 1 : 2); }], ai: 0.6 },
  ore: { icon: '⛏️', name: '새 광맥', fit: (G, p, cs) => { const c = pick(G, cs.filter(c => c.territory.some(t => G.map.relief[t]))); return c && { city: c.id, cost: minute(G, p), gain: Math.round(minute(G, p) * 0.16) * 5 }; }, text: e => `${e.c.name} 근처의 산에서 새 광맥이 나왔습니다.`, yes: ['우리가 직접 캐기', e => `${e.c.name}의 생산 +25%, 5분 동안`, (G, p, e) => { e.c.boom = G.tick + 300 * SEC; }], no: ['캐는 권리 팔기', e => `금 +${e.gain}`, (G, p, e) => { G.S[p].gold += e.gain; }], ai: 0.6 },
  scholar: { icon: '🧙', name: '떠돌이 학자', fit: (G, p) => G.S[p].research ? { cost: minute(G, p) } : null, text: () => '이름난 학자가 우리나라에 머물고 싶어 합니다.', yes: ['연구소에 모시기', () => '지금 연구의 4분의 1을 바로 채움', (G, p) => { const s = G.S[p]; if (s.research) s.sci += techCost(G, p, s.research) * 0.25; }], no: ['학교에서 가르치게 하기', () => '과학 +8%, 4분 동안', (G, p) => boost(G, p, 'sci', 0.08, 240)], ai: 0.7 },
  artist: { icon: '🎨', name: '위대한 예술가', fit: (G, p, cs) => { const c = pick(G, cs.filter(c => c.b.some(b => BUILDINGS[b].cul))); return c && { city: c.id, cost: minute(G, p), gain: Math.max(10, Math.round((G.S[p].inc.cul ?? 0) * 180)) }; }, text: e => `${e.c.name}에 뛰어난 예술가가 나타났습니다.`, yes: ['후원하기', e => `문화 +${e.gain}`, (G, p, e) => { G.S[p].cul += e.gain; }], no: ['거리 공연 맡기기', e => `${e.c.name}의 민심이 좋아짐`, (G, p, e) => cheer(e.c, 1.5)], ai: 0.6 },
  creeds: { icon: '🕯️', name: '두 종교의 다툼', fit: (G, p, cs) => { const s = G.S[p], c = s.r >= 0 && pick(G, cs.filter(c => (c.f[s.r] ?? 0) > 5 && c.f.filter(v => v > 5).length > 1)); return c ? { city: c.id } : null; }, text: e => `${e.c.name}에서 서로 다른 종교를 믿는 사람들이 다툽니다.`, yes: ['국교 편들기', e => `${e.c.name}의 국교 믿음 +25, 민심이 조금 나빠짐`, (G, p, e) => { const r = G.S[p].r; if (r >= 0) e.c.f[r] = Math.min(100, (e.c.f[r] ?? 0) + 25); cheer(e.c, -1); }], no: ['화해시키기', e => `${e.c.name}의 민심이 좋아짐, 국교 믿음 -8`, (G, p, e) => { const r = G.S[p].r; if (r >= 0) e.c.f[r] = Math.max(0, (e.c.f[r] ?? 0) - 8); cheer(e.c, 1.5); }], ai: 0.5 },
  militia: { icon: '🛡️', name: '의용군', fit: (G, p) => { const s = G.S[p], c = capOf(G, p); return c && c.pop > 2 && s.sup >= 60 && [...s.war].some(o => !isRebel(G, o)) ? { city: c.id } : null; }, text: () => '백성들이 스스로 무기를 들고 나라를 지키겠다고 합니다.', yes: ['군대로 받기', e => `수도에 보병 3기, ${e.c.name} 인구 -1`, (G, p, e) => { const k = levy(G, p); for (let i = 0; i < 3; i++) { addUnit(G, k, p, beside(G, p, k, e.c.tile)); indexUnits(G); } indexUnits(G); shrink(G, e.c, 1); }], no: ['무기 만드는 일 맡기기', () => '유닛 생산 +20%, 4분 동안', (G, p) => boost(G, p, 'army', 0.2, 240)], ai: 0.7 },
  protest: { icon: '📢', name: '전쟁 반대 시위', fit: (G, p, cs) => { const s = G.S[p]; if (s.sup >= 40 || ![...s.war].some(o => !isRebel(G, o))) return null; const c = worst(cs.filter(c => !c.riot), c => c.joy ?? 0); return c ? { city: c.id, cost: minute(G, p) } : null; }, text: e => `${e.c.name}의 광장에 전쟁을 그만두라는 사람들이 모였습니다.`, yes: ['생활비 돕기', () => '전쟁 지지도 +15', (G, p) => sway(G, p, 15)], no: ['시위 막기', e => `금을 아끼고 전쟁 지지도 +5, ${e.c.name}의 민심이 한 단계 나빠짐`, (G, p, e) => { sway(G, p, 5); cheer(e.c, -3); }], ai: 0.8 },
  veterans: { icon: '🏡', name: '돌아온 병사들', fit: (G, p, cs) => { const s = G.S[p], c = worst(cs.filter(c => c.pop < popCap(c)), c => c.pop); return c && !s.war.size && G.tick - (s.warEnd ?? -1e9) < 240 * SEC ? { city: c.id, cost: minute(G, p) } : null; }, text: () => '전쟁이 끝나고 병사들이 고향으로 돌아왔습니다.', yes: ['정착 돕기', e => `${e.c.name} 인구 +2`, (G, p, e) => grow(G, e.c, 2)], no: ['교관으로 쓰기', () => '전투력 +6%, 5분 동안', (G, p) => boost(G, p, 'atk', 0.06, 300)], ai: 0.6 },
  border: { icon: '🚧', name: '국경 다툼', fit: (G, p) => { const o = pick(G, near(G, p).filter(o => !atWar(G, p, o) && bordering(G, p, o))); return o === undefined ? null : { o, cost: Math.ceil(minute(G, p) / 2) }; }, text: (e, G) => `${G.nations[e.o].name}와의 국경에서 백성들끼리 다툼이 났습니다.`.replace(/([가-힣])와의/, josa), yes: ['사과하고 물어 주기', (e, G) => `그 금을 ${G.nations[e.o].name}에 보냄, 사이 +15`, (G, p, e) => { G.S[e.o].gold += e.cost; mind(G, e.o, p, 15); }], no: ['우리 백성 편들기', () => '사이 -15, 전쟁 지지도 +8', (G, p, e) => { mind(G, e.o, p, -15); sway(G, p, 8); }], ai: 0.5 },
  aid: { icon: '🤝', name: '이웃의 재난', fit: (G, p) => { const o = near(G, p).find(o => !atWar(G, p, o) && G.tick - (G.S[o].hitAt ?? -1e9) < 180 * SEC); return o === undefined ? null : { o, cost: minute(G, p), gain: minute(G, p) }; }, text: (e, G) => `${G.nations[e.o].name}의 백성들이 재난으로 고생하고 있습니다.`, yes: ['도움 보내기', () => '사이 +25', (G, p, e) => { G.S[e.o].gold += e.cost; mind(G, e.o, p, 25); }], no: ['비싸게 팔기', e => `금 +${e.gain}, 사이 -12`, (G, p, e) => { G.S[p].gold += e.gain; mind(G, e.o, p, -12); }], ai: 0.4 },
  caravan: { icon: '🐫', name: '큰 상단', fit: (G, p, cs) => cs.length > 1 ? { gain: minute(G, p) } : null, text: () => '먼 곳에서 온 큰 상단이 우리 땅을 지나갑니다.', yes: ['시장 열어 주기', () => '금 +12%, 5분 동안', (G, p) => boost(G, p, 'gold', 0.12, 300)], no: ['지나가는 값 받기', e => `금 +${e.gain}을 바로 받음`, (G, p, e) => { G.S[p].gold += e.gain; }], ai: 0.6 },
  drill: { icon: '🎖️', name: '젊은이들의 일', fit: (G, p, cs) => cs.length > 1 ? {} : null, text: () => '일할 젊은이가 늘었습니다. 어디로 보낼지 정해야 합니다.', yes: ['군대에 보내기', () => '유닛 생산 +20%, 식량 -8%, 4분 동안', (G, p) => { boost(G, p, 'army', 0.2, 240); boost(G, p, 'food', -0.08, 240); }], no: ['밭에 보내기', () => '식량 +15%, 유닛 생산 -10%, 4분 동안', (G, p) => { boost(G, p, 'food', 0.15, 240); boost(G, p, 'army', -0.1, 240); }], ai: 0.5 },
  taxes: { icon: '🧾', name: '세금 논쟁', fit: (G, p, cs) => cs.length > 2 ? {} : null, text: () => '신하들이 세금을 두고 다툽니다.', yes: ['세금 올리기', () => '금 +15%, 4분 동안. 모든 도시의 민심이 나빠짐', (G, p) => { boost(G, p, 'gold', 0.15, 240); for (const c of citiesOf(G, p)) cheer(c, -1); }], no: ['세금 내리기', () => '금 -8%, 4분 동안. 모든 도시의 민심이 좋아짐', (G, p) => { boost(G, p, 'gold', -0.08, 240); for (const c of citiesOf(G, p)) cheer(c, 1.2); }], ai: 0.5 },
  workshop: { icon: '🛠️', name: '재주 많은 장인들', fit: (G, p, cs) => cs.length > 1 && G.S[p].era > 0 ? {} : null, text: () => '장인들이 새로운 방법을 찾아냈습니다. 어디에 쓸까요?', yes: ['건물 짓기에 쓰기', () => '건물 생산 +20%, 과학 -6%, 4분 동안', (G, p) => { boost(G, p, 'build', 0.2, 240); boost(G, p, 'sci', -0.06, 240); }], no: ['연구에 쓰기', () => '과학 +12%, 건물 생산 -10%, 4분 동안', (G, p) => { boost(G, p, 'sci', 0.12, 240); boost(G, p, 'build', -0.1, 240); }], ai: 0.5 },
  legend: { icon: '🎭', name: '오래된 영웅 이야기', fit: (G, p, cs) => cs.length > 1 && G.S[p].era > 0 ? { gain: Math.max(8, Math.round((G.S[p].inc.cul ?? 0) * 120)) } : null, text: () => '백성들이 나라를 세운 영웅의 이야기를 다시 부르고 있습니다.', yes: ['연극으로 만들기', e => `문화 +${e.gain}`, (G, p, e) => { G.S[p].cul += e.gain; }], no: ['군대에서 들려주기', () => '전투력 +5%, 4분 동안', (G, p) => boost(G, p, 'atk', 0.05, 240)], ai: 0.5 },
};
const josa = (m, c) => c + ((c.charCodeAt(0) - 44032) % 28 ? '과의' : '와의');
// 사건으로 얻은 나라 전체의 잠깐 효과. s.buff = [{ k: 효과, v: 비율, end }], 계산은 remod가 한다
export function boost(G, p, k, v, sec) { (G.S[p].buff ??= []).push({ k, v, end: G.tick + sec * SEC }); remod(G, p); }
const mind = (G, o, p, v) => { G.S[o].rel[p] = Math.max(-100, Math.min(100, G.S[o].rel[p] + v)); };
export const EVENT_TIME = 60, fill = (G, ev) => ({ ...ev, c: G.cities.find(c => c.id === ev.city), l: (ev.list ?? []).map(id => G.cities.find(c => c.id === id)).filter(Boolean) });
export const stale = (G, p, ev) => { const e = fill(G, ev); return ev.city !== undefined && e.c?.owner !== p || ev.list && e.l.some(c => c.owner !== p) || ev.list && !e.l.length || ev.o !== undefined && !G.S[ev.o].alive; };
export function choose(G, p, yes) {
  const s = G.S[p], ev = s.ev; if (!ev) return '이미 끝난 사건입니다'; const E = EVENTS[ev.id]; if (stale(G, p, ev)) { s.ev = null; return '이미 끝난 사건입니다'; } if (yes && ev.cost && s.gold < ev.cost) return `금 ${ev.cost}이 필요합니다`;
  s.ev = null; if (yes && ev.cost) s.gold -= ev.cost; E[yes ? 'yes' : 'no'][2](G, p, fill(G, ev)); if (['famine', 'plague'].includes(ev.id)) s.hitAt = G.tick; if (G.tally) { const t = (G.tally.ev ??= {}); t[ev.id] = (t[ev.id] ?? 0) + 1; } G.cityRev++; return '';
}
function eventTick(G, p, s, cs) {
  if (s.buff?.some(b => b.end <= G.tick)) { s.buff = s.buff.filter(b => b.end > G.tick); remod(G, p); }
  if (s.ev) { if (G.tick >= s.ev.end || stale(G, p, s.ev)) choose(G, p, false); return; } if (G.noEvents) return; s.evNext ??= Math.round((150 + G.rng.next() * 40) * SEC); if (G.tick < s.evNext) return; s.evNext = G.tick + Math.round((110 + G.rng.next() * 60) * SEC);
  const list = []; for (const id in EVENTS) { if (G.tick - (s.evLast?.[id] ?? -1e9) < 600 * SEC) continue; const f = EVENTS[id].fit(G, p, cs); if (f) list.push([id, f]); } if (!list.length) { s.evNext = G.tick + 30 * SEC; return; }
  const [id, f] = list[Math.floor(G.rng.next() * list.length)]; (s.evLast ??= {})[id] = G.tick; s.ev = { id, ...f, at: G.tick, end: G.tick + EVENT_TIME * SEC }; say(G, p, { k: 'event', id });
}

export function homeCommand(G, p, cmd) {
  const s = G.S[p]; if (cmd.t === 'event') return choose(G, p, cmd.yes === true); const c = G.cities.find(c => c.id === cmd.city); if (!c || c.owner !== p) return '내 도시가 아닙니다';
  if (cmd.t === 'soothe') { const why = sootheProblem(G, p, c); if (why) return why; s.gold -= sootheCost(G, p, c); c.soothed = G.tick; setMood(c, 0); recalc(G, c); return ''; }
  if (cmd.t === 'role') { const r = cmd.role || ''; if (!r) return '도시 역할은 비워 둘 수 없습니다'; if (!Object.hasOwn(ROLES, r)) return '없는 역할입니다'; if (r === c.role) return '이미 그 역할입니다'; const left = Math.ceil(((c.roleAt ?? -1e9) + ROLE_WAIT * SEC - G.tick) / SEC); if (left > 0) return `${left}초 뒤에 역할을 바꿀 수 있습니다`; c.role = r; c.roleAt = G.tick; recalc(G, c); return ''; }
  return '잘못된 명령입니다';
}
export function homeTick(G) { // 1초에 한 번
  for (let p = 0; p < G.S.length; p++) { const s = G.S[p]; if (!s.alive) continue; if (isRebel(G, p)) { if (G.tick % (2 * SEC) === 0) rebelTick(G, p); continue; } if (s.war.size) s.warEnd = G.tick; const cs = citiesOf(G, p); if (!cs.length) continue; for (const c of cs) moodTick(G, p, c); eventTick(G, p, s, cs); }
}
