// 종교: 창시, 전파, 전도, 종교 승리. 규칙 계산은 방장 쪽에서만 돈다.
import { BELIEFS, FOUND_FAITH, FAITH_SHARE, FAITH_CITY, FAITH_HOLD, UNITS } from './data.js';
import { distance } from './hex.js';
import { sway } from './war.js';
import { beside } from './squad.js';
import { SEC, held, HELD, citiesOf, has, atWar, say, sayAll, remod, recalc, win, kill, order, addUnit, indexUnits, fell, shotOf } from './sim.js';

export const PRE = ['', '', '', '영원한 ', '고요한 ', '붉은 ', '푸른 ', '하얀 ', '검은 ', '잊힌 ', '깨어난 ', '거룩한 ', '떠도는 ', '숨은 ', '타오르는 ', '흐르는 ', '첫 번째 ', '마지막 ', '일곱 ', '위대한 '], STEM = ['여명', '별빛', '은하', '불꽃', '바람', '심연', '대지', '거목', '천둥', '백야', '샘물', '거울', '노을', '서리', '강물', '새벽', '구름', '모래', '등불', '메아리', '달빛', '햇살', '바다', '이슬', '숲', '안개', '눈꽃', '화산', '용암', '수정', '호박', '진주', '은빛', '황금', '청동', '무지개', '유성', '혜성', '북극성', '그믐', '보름달', '일식', '황혼', '한낮', '첫눈', '봄비', '소나기', '폭풍', '회오리', '파도', '산호', '갈대', '연꽃', '매화', '붉은꽃', '가시나무', '씨앗', '뿌리', '이삭', '포도', '사슴', '늑대', '흰까마귀', '고래', '나비', '불사조', '용', '거북', '왕관', '방패', '저울', '열쇠', '나침반', '돛', '종소리', '피리', '물레', '화로', '재', '연기', '꿈', '침묵', '기억', '약속', '숨결', '그림자', '눈물', '웃음', '이름', '문턱', '계단', '다리', '우물', '돌탑', '사막', '빙하', '동굴', '봉우리', '샛별'], FORM = ['교', '신앙', '교단', '의 길', '회', '성회', '의 서약', '의 빛', '의 집', '의 문', '의 목소리', '의 노래', '의 맹세', '의 제단', '형제단', '수도회', '숭배', '의 가르침'];
export const MARK = ['☀️', '🌙', '⭐', '🔥', '🌊', '🌳', '⚡', '🕊️', '👁️', '🌸', '🔔', '🐍', '🦅', '🐚', '🍃', '💠'];
export const maxReligions = G => Math.ceil(G.nations.filter(n => n.rebel === undefined).length * 0.6);
export const religionOf = (G, p) => G.religions.findIndex(r => r.p === p); // 이 국가가 만든 종교
export const missionaryCost = (G, p) => Math.round((36 + G.S[p].era * 30) * (1 + 0.15 * G.units.filter(u => u.owner === p && u.kind === 'missionary').length));
export const reformCost = 220, feastCost = (G, p) => Math.round(60 + G.S[p].era * 50 + citiesOf(G, p).reduce((a, c) => a + c.pop, 0) * 0.8), FEAST = 90;
export const CREED_WAIT = 120;
export const winNeed = G => Math.ceil(G.S.filter((s, i) => s.alive && G.nations[i].rebel === undefined).length * FAITH_SHARE);

export function foundReligionProblem(G, p) {
  if (religionOf(G, p) >= 0) return '이미 종교를 만들었습니다'; if (!has(G, p, 'ritual')) return '제사 기술이 필요합니다';
  if (G.religions.length >= maxReligions(G)) return '더 만들 수 있는 종교가 없습니다'; if (G.S[p].faith < FOUND_FAITH) return `신앙 ${FOUND_FAITH}이 필요합니다`; return '';
}
// 국교: 어떤 종교를 따를지는 국가가 스스로 정한다. 교리의 효과는 국교에서만 받는다. -1은 무교
export function creedProblem(G, p, r) {
  const s = G.S[p]; if (r === s.creed) return '지금 따르고 있습니다'; if (r >= 0 && !citiesOf(G, p).some(c => c.r === r)) return '이 종교를 믿는 도시가 아직 없습니다';
  const left = Math.ceil((s.creedAt - G.tick) / SEC) + CREED_WAIT; return left > 0 ? `${left}초 뒤에 바꿀 수 있습니다` : '';
}
export function reformProblem(G, p) { const r = G.religions[religionOf(G, p)]; if (!r) return '먼저 종교를 만들어야 합니다'; if (r.b.length > 1) return '이미 개혁했습니다'; if (!has(G, p, 'theology')) return '신학 기술이 필요합니다'; if (G.S[p].faith < reformCost) return `신앙 ${reformCost}이 필요합니다`; return ''; }
export function missionaryProblem(G, p, c) { if (!c || c.owner !== p) return '내 도시가 아닙니다'; if (held(G, c)) return HELD; if (!(c.r >= 0)) return '종교를 믿는 도시여야 합니다'; if (!c.b.some(b => b === 'shrine' || b === 'temple' || b === 'cathedral')) return '성소나 신전이 필요합니다'; if (G.S[p].faith < missionaryCost(G, p)) return `신앙 ${missionaryCost(G, p)}이 필요합니다`; return ''; }
export const feastGold = (G, p) => Math.round(Math.max(70 * (1 + G.S[p].era), (G.S[p].inc.gold ?? 0) * 150) / 5) * 5; // 금으로 여는 축제
export function feastProblem(G, p, gold = false) { const s = G.S[p]; if (!gold && !(s.r >= 0)) return '먼저 국교를 정해야 합니다'; if (s.feast) return `축제가 ${s.feast}초 남았습니다`; if (gold ? s.gold < feastGold(G, p) : s.faith < feastCost(G, p)) return gold ? `금 ${feastGold(G, p)}이 필요합니다` : `신앙 ${feastCost(G, p)}이 필요합니다`; return ''; }

// 한 종교의 신자가 늘면 다른 종교와 무신자는 그만큼 준다. 값은 신자 비율(%)
export function convert(c, r, x) { const had = c.f[r] ?? 0, add = Math.min(100 - had, x), k = had >= 100 ? 1 : (100 - had - add) / (100 - had); for (let i = 0; i < c.f.length; i++) c.f[i] = (c.f[i] ?? 0) * k; while (c.f.length < r) c.f.push(0); c.f[r] = had + add; }
// 성지: 종교를 만든 국가가 그 도시를 지키며 믿는 동안에는 다른 종교로 바뀌지 않는다
export const guarded = (G, c, r) => G.religions.some((R, i) => i !== r && R.holy === c.id && R.p === c.owner && G.S[c.owner].creed === i);
// 새 종교를 얼마나 잘 받아들이는지 (0~1). 이미 믿는 종교가 있거나, 그것이 국교이거나, 국교 정책을 쓰면 잘 바뀌지 않는다
export function openTo(G, c, r) {
  if (c.r === r || G.S[c.owner].creed === r) return 1; if (guarded(G, c, r)) return 0; const s = G.S[c.owner];
  return (c.r >= 0 ? 0.6 : 1) * (c.r >= 0 && c.r === s.creed ? 0.7 : 1) * (s.creed >= 0 && s.pol.soc === 'statefaith' ? 0.6 : 1) * (c.r >= 0 && G.religions[c.r].holy === c.id ? 0.6 : 1);
}
export const PREACH = 20, PREACH_WAIT = 5; // 선교사가 한 번 전도할 때 느는 신자(%), 걸리는 시간(초)
// 종교를 만든 국가의 문명이 발전할수록 더 멀리 퍼진다
const reach = (G, p) => 1 + ['writing', 'theology', 'printing', 'massmedia'].reduce((a, t) => a + (has(G, p, t) ? 0.3 : 0), 0);
function settleCity(G, c) { const r = c.f.findIndex(v => v > 50); if (r === (c.r ?? -1)) return; c.r = r; G.cityRev++; if (r >= 0) say(G, c.owner, `${c.name}: ${G.religions[r].name} 믿음`); recalc(G, c); }

export function religionCommand(G, p, cmd) {
  const s = G.S[p], belief = Object.hasOwn(BELIEFS, cmd.id ?? '') ? cmd.id : '';
  if (cmd.t === 'religion') {
    if (!belief) return '교리를 고르세요'; const why = foundReligionProblem(G, p); if (why) return why; const used = new Set(G.religions.map(r => r.icon)), stems = new Set(G.religions.map(r => r.stem)), free = STEM.filter(x => !stems.has(x)), stem = free.includes(cmd.stem) ? cmd.stem : G.rng.pick(free), marks = MARK.filter(x => !used.has(x)), holy = citiesOf(G, p).sort((a, b) => b.capital - a.capital || b.pop - a.pop)[0];
    s.faith -= FOUND_FAITH; const r = G.religions.push({ p, stem, name: (PRE.includes(cmd.pre) ? cmd.pre : G.rng.pick(PRE)) + stem + (FORM.includes(cmd.form) ? cmd.form : G.rng.pick(FORM)), icon: marks.includes(cmd.icon) ? cmd.icon : G.rng.pick(marks), b: [belief], holy: holy.id, n: 0, c: 0 }) - 1;
    for (const c of citiesOf(G, p)) { convert(c, r, c === holy ? 100 : 60); settleCity(G, c); } s.creed = r; tally(G); sayAll(G, `${G.nations[p].name}: ${G.religions[r].icon} ${G.religions[r].name} 창시`); return '';
  }
  if (cmd.t === 'creed') { const r = Number.isInteger(cmd.r) && G.religions[cmd.r] ? cmd.r : cmd.r === -1 ? -1 : null; if (r === null) return '종교를 고르세요'; const why = creedProblem(G, p, r); if (why) return why; s.creed = r; s.creedAt = G.tick; tally(G); return ''; }
  if (cmd.t === 'ban') { const why = banProblem(G, p); if (why) return why; s.ban = !!cmd.on; s.banAt = G.tick; if (!s.ban) for (const u of G.units) if (u.owner === p) u.hunt = 0; G.nations.forEach((_, i) => { if (i !== p && G.S[i].met.has(p)) say(G, i, `${G.nations[p].name}: 포교금지령을 ${s.ban ? '내렸습니다' : '거두었습니다'}`); }); return ''; }
  if (cmd.t === 'reform') { if (!belief) return '교리를 고르세요'; const why = reformProblem(G, p); if (why) return why; const r = G.religions[religionOf(G, p)]; if (r.b.includes(belief)) return '이미 고른 교리입니다'; s.faith -= reformCost; r.b.push(belief); G.nations.forEach((_, i) => remod(G, i)); sayAll(G, `${r.name}: 새 교리 ${BELIEFS[belief].name}`); return ''; }
  if (cmd.t === 'missionary') { const c = G.cities.find(x => x.id === cmd.city), why = missionaryProblem(G, p, c); if (why) return why; s.faith -= missionaryCost(G, p); const u = addUnit(G, 'missionary', p, beside(G, p, 'missionary', c.tile)); u.n = 3; u.r = c.r; indexUnits(G); return ''; }
  if (cmd.t === 'feast') { const gold = cmd.gold === true, why = feastProblem(G, p, gold); if (why) return why; if (gold) s.gold -= feastGold(G, p); else s.faith -= feastCost(G, p); s.feast = FEAST; sway(G, p, 8); remod(G, p); return ''; }
  return '잘못된 명령입니다';
}
// ---------- 포교금지령: 켜 두면 우리 군대가 영토에 들어온 다른 종교의 선교사를 처형한다 ----------
export const BAN_WAIT = 30, BAN_REL = 12, BAN_OWNER = 20, BAN_REACH = 8; // 바꾸는 간격(초), 그 종교를 믿는 국가와 선교사를 보낸 국가의 호감 하락, 군대가 쫓아가는 거리
export function banProblem(G, p) { if (!has(G, p, 'ritual')) return '제사 기술이 필요합니다'; const left = Math.ceil((G.S[p].banAt - G.tick) / SEC) + BAN_WAIT; return left > 0 ? `${left}초 뒤에 바꿀 수 있습니다` : ''; }
export const heretic = (G, p, u) => u.kind === 'missionary' && u.owner !== p && u.r !== G.S[p].creed; // 국교와 다른 종교를 전하는 남의 선교사
export const banned = (G, p, owner, r) => G.S[p].ban && owner !== p && r !== G.S[p].creed;
export function banTick(G) { // 1초에 한 번
  G.S.forEach((s, p) => {
    if (!s.ban || !s.alive) return; const prey = G.units.filter(u => u.hp > 0 && !u.in && G.owner[u.tile] === p && heretic(G, p, u)), ours = G.units.filter(u => u.owner === p && u.hp > 0 && !u.in && UNITS[u.kind].str), guards = ours.filter(u => G.owner[u.tile] === p);
    for (const m of prey) {
      const near = guards.map(u => [distance(G.map, u.tile, m.tile), u]).sort((a, b) => a[0] - b[0] || a[1].id - b[1].id), hit = near.find(([d, u]) => d <= (UNITS[u.kind].range ?? 1))?.[1];
      if (hit) { G.fx.push([G.tick, hit.tile, m.tile, shotOf(UNITS[hit.kind]), hit.id]); hit.last = m.last = G.tick; if (hit.path.length && hit.hunt === m.id) hit.path = hit.progress > 0 ? hit.path.slice(0, 1) : []; m.hp -= 34; if (m.hp <= 0) execute(G, p, m); continue; }
      if (guards.some(u => u.hunt === m.id && u.path.length)) continue; // 가까이 없으면 쉬고 있는 부대 하나가 쫓아간다
      const go = near.find(([d, u]) => d <= BAN_REACH && !UNITS[u.kind].dom && (u.hunt === m.id || !u.path.length && !u.hunt) && G.tick - u.last > 5 * SEC)?.[1]; if (go) { go.post ??= go.tile; go.hunt = m.id; if (!order(G, go, m.tile)) go.hunt = 0; }
    }
    for (const u of ours) if (u.hunt && !prey.some(m => m.id === u.hunt && m.hp > 0)) { u.hunt = 0; const back = u.post; u.post = undefined; if (back !== undefined && back !== u.tile && G.owner[back] === p) order(G, u, back); } else if (!u.hunt) u.post = undefined; // 끝나면 있던 자리로 돌아간다
  });
}
function execute(G, p, m) {
  const R = G.religions[m.r], cold = (i, v) => { G.S[i].rel[p] = Math.max(-100, G.S[i].rel[p] - v); }; let n = 0; fell(G, m); cold(m.owner, BAN_OWNER);
  G.S.forEach((o, i) => { if (i === p || !o.alive || o.r !== m.r) return; n++; cold(i, BAN_REL); if (i !== m.owner) say(G, i, `${G.nations[p].name}에서 ${R.icon} ${R.name} 선교사를 처형했습니다`); });
  say(G, m.owner, `${G.nations[p].name}의 포교금지령으로 우리 선교사가 처형됐습니다`); say(G, p, `${G.nations[m.owner].name}에서 온 ${R.icon} ${R.name} 선교사를 처형했습니다. 이 종교를 믿는 ${n}개국의 호감 −${BAN_REL}`);
}
export function preach(G, u, c) { // 도시 옆까지 가서 전도한다
  if (atWar(G, u.owner, c.owner)) return '전쟁 중인 국가에는 전도할 수 없습니다'; if (guarded(G, c, u.r)) return '성지는 그 종교를 만든 국가가 지키는 동안 바뀌지 않습니다'; if ((c.f[u.r] ?? 0) >= 90) return '이미 모두 이 종교를 믿습니다';
  if (distance(G.map, u.tile, c.tile) > 1) { if (!order(G, u, c.tile)) return '걸어서는 갈 수 없는 곳입니다. 바다 건너는 배에 태워 보내세요'; if (c.owner !== u.owner && u.path.at(-1) === c.tile) u.path.pop(); }
  if (banned(G, c.owner, u.owner, u.r) && G.S[u.owner].met.has(c.owner) && u.mission !== c.id) say(G, u.owner, `${G.nations[c.owner].name}: 포교금지령이 내려져 있습니다. 선교사가 처형될 수 있습니다`); u.mission = c.id; return '';
}
export function missions(G) { // 1초에 한 번
  for (const u of G.units.slice()) {
    if (u.kind !== 'missionary' || !u.mission) continue; const c = G.cities.find(x => x.id === u.mission); if (!c || atWar(G, u.owner, c.owner) || guarded(G, c, u.r)) { u.mission = 0; continue; }
    if (u.path.length) continue; if (distance(G.map, u.tile, c.tile) > 1) { u.mission = 0; continue; }
    u.wait = (u.wait ?? 0) + 1; if (u.wait < PREACH_WAIT) continue; u.wait = 0;
    convert(c, u.r, (c.owner === u.owner ? 1.5 : 1) * PREACH * openTo(G, c, u.r) * (1 + (G.S[u.owner].fx.spread ?? 0))); u.n--; G.fx.push([G.tick, u.tile, c.tile, 5, u.id]); const old = c.r; settleCity(G, c);
    if (c.owner !== u.owner) { G.S[u.owner].met.add(c.owner); if (u.hand || G.bots?.has(u.owner)) say(G, u.owner, `${c.name}에 전도했습니다. 신자 ${Math.round(c.f[u.r])}%`); if (old !== c.r) say(G, c.owner, `${G.nations[u.owner].name}의 선교사가 ${c.name}의 믿음을 바꿨습니다`); }
    if (u.n <= 0) kill(G, u); else if (c.f[u.r] >= 90) u.mission = 0;
  }
}
export function religionTick(G) { // 5초에 한 번: 가까운 도시와 교역 상대에게 저절로 퍼진다
  if (!G.religions.length) return; const from = G.cities.filter(c => c.r >= 0).map(c => { const R = G.religions[c.r]; return { c, r: c.r, v: 0.5 * G.speed * reach(G, R.p) * (R.holy === c.id ? 2 : 1) * (1 + c.b.reduce((a, b) => a + ({ shrine: 0.2, temple: 0.4, monastery: 0.3, cathedral: 0.6 }[b] ?? 0), 0)) * (1 + (G.S[c.owner].fx.spread ?? 0)) }; });
  for (const { c, r, v } of from) for (const o of G.cities) { if (o === c) continue; const d = distance(G.map, c.tile, o.tile), same = o.owner === c.owner, x = (d <= 9 ? v * (1 - d / 11) * (same ? 1.6 : 0.55) : 0) + (o.capital && G.S[c.owner].trade.has(o.owner) && c.capital ? v * 0.6 : 0); const k = x > 0 ? openTo(G, o, r) : 0; if (k) convert(o, r, x * k); }
  for (const c of G.cities) if (c.r >= 0 && c.r === G.S[c.owner].creed && c.f[c.r] < 100) convert(c, c.r, 0.8 * G.speed); // 국교를 믿는 도시는 조금씩 믿음을 되찾는다
  for (const c of G.cities) settleCity(G, c); tally(G); judge(G);
}
export function tally(G) { // 종교 승리는 도시 3분의 2 이상이 믿는 국가 수로 센다. 국교(s.r)는 국가가 고른 종교고, 믿는 도시가 모두 사라지면 없어진다
  for (const r of G.religions) r.n = r.c = 0;
  G.S.forEach((s, p) => { if (!s.alive) return; const cs = citiesOf(G, p), n = G.religions.map(() => 0); for (const c of cs) if (c.r >= 0) { n[c.r]++; G.religions[c.r].c++; } const r = n.findIndex(v => v > cs.length / 2); if (r >= 0 && n[r] >= cs.length * FAITH_CITY) G.religions[r].n++; if (r !== s.maj) { s.maj = r; if (r >= 0 && G.religions[r].p !== p && G.S[G.religions[r].p].met.has(p)) say(G, G.religions[r].p, `${G.nations[p].name}: 도시 절반이 우리 종교 ${G.religions[r].icon} ${G.religions[r].name} 믿음`); if (r >= 0 && r !== s.creed) say(G, p, `도시 절반이 ${G.religions[r].icon} ${G.religions[r].name} 믿음. 종교 화면에서 국교로 정할 수 있습니다`); }
    if (s.creed >= 0 && !n[s.creed]) { say(G, p, `${G.religions[s.creed].name}: 믿는 도시가 없어 무교가 됐습니다`); s.creed = -1; } if (s.creed !== s.r) { s.r = s.creed; remod(G, p); say(G, p, s.r >= 0 ? `국교: ${G.religions[s.r].icon} ${G.religions[s.r].name}` : '이제 무교 국가입니다'); } });
}
function judge(G) {
  const need = winNeed(G), r = G.religions.findIndex((x, i) => G.S[x.p].alive && G.S[x.p].r === i && x.n >= need), w = G.relWin;
  if (r < 0) { if (w) { G.relWin = null; sayAll(G, `${G.religions[w.r].name}의 종교 승리가 막혔습니다`); } return; }
  if (!w || w.r !== r) { G.relWin = { r, end: G.tick + FAITH_HOLD * SEC }; sayAll(G, `${G.nations[G.religions[r].p].name}의 ${G.religions[r].name}, ${G.religions[r].n}개국이 믿음. ${FAITH_HOLD}초 유지하면 종교 승리`); }
  else if (G.tick >= w.end) win(G, G.religions[r].p, 'religion');
}
export const tithe = (G, p) => { const r = religionOf(G, p); return r < 0 ? 0 : G.cities.filter(c => c.r === r && c.owner !== p).length; }; // 다른 국가의 신자 도시
