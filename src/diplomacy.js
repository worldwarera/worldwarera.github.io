// 외교: 협상(주고받을 것을 정한 제안), 협박, 동맹, 보호국과 식민지, 독립. 규칙 계산은 방장 쪽에서만 돈다.
import { RESOURCES } from './mapgen.js';
import { TECH, ERAS, UNITS } from './data.js';
import { dress } from './names.js';
import { SEC, RATE, held, citiesOf, has, atWar, say, sayAll, remod, recalc, power, score, tradeSlots, routeIncome, addUnit, indexUnits, updateFog, transferCity, cityMax } from './sim.js';

export const OFFER_TIME = 60, ALLY_BLOC = 3, REVOLT = { protect: 30, colony: 50 }, TRIBUTE = { protect: 0.15, colony: 0.4 };
// 거래 기간(초): 0은 그 자리에서 끝, -1은 한쪽이 끊을 때까지. 주기(초)마다 정한 양을 주고받는다
export const TERMS = { 0: '한 번에', 120: '단기 2분', 300: '중기 5분', 600: '장기 10분', '-1': '끊을 때까지' }, PERS = { 30: '30초마다', 60: '1분마다', 120: '2분마다' };
// 동맹의 유효기한(초). -1은 한쪽이 깰 때까지
export const ALLY_TERMS = { 300: '5분', 600: '10분', 1200: '20분', '-1': '기한 없음' }, allyLasts = t => t < 0 ? '기한 없음' : `${t / 60}분 동안`;
export const lasts = t => t === 0 ? '' : t < 0 ? '끊을 때까지' : `${t / 60}분 동안`;
export const payments = x => x.term > 0 ? x.term / x.per : x.term < 0 ? 480 / x.per : 0; // 기간 없는 거래는 8분어치로 셈한다
const BASE = { pg: 'gold', ps: 'sci', pf: 'faith' };
export const TIE = { protect: '보호국', colony: '식민지' };
export const PACTS = { peace: '평화', route: '교역로', ally: '동맹', protect: '상대를 보호국으로', submit: '내가 보호국 되기', colony: '상대를 식민지로', free: '독립 인정', back: '점령한 땅 돌려주기', ease: '조공 낮추기', raise: '식민지를 보호국으로' };
// 협상에 올리려면 필요한 기술. 정치가 발전할수록 할 수 있는 일이 는다
export const GATE = { pg: 'currency', res: 'writing', map: 'writing', war: 'kingship', city: 'kingship', route: 'writing', ally: 'kingship', protect: 'kingship', submit: 'kingship', colony: 'navigation', free: 'kingship' };
const NUM = ['gold', 'sci', 'faith', 'pg', 'ps', 'pf'], NAME = { gold: '금', sci: '과학', faith: '신앙' };
export const resInfo = key => RESOURCES.find(r => r?.key === key);
export const army = (G, i) => G.S[i].pow ?? power(G, i); // 참가자 화면에서는 방장이 알려 준 값
export const subjectsOf = (G, p) => G.S.map((_, i) => i).filter(i => G.S[i].alive && G.S[i].lord === p);

// ---------- 자원 ----------
export function countRes(G, p) { // 영토 안에 있는 자원 수
  const out = {}; for (const c of G.cities) if (c.owner === p) for (const t of c.territory) { const r = RESOURCES[G.map.resource[t]]; if (r && r.era <= G.S[p].era) out[r.key] = (out[r.key] ?? 0) + 1; } return out;
}
const exported = (G, p, key) => G.deals.reduce((s, d) => s + (d.a === p ? d.give.res[key] ?? 0 : 0) + (d.b === p ? d.want.res[key] ?? 0 : 0), 0);
export const spare = (G, p, key) => G.guest && G.S[p].spare ? G.S[p].spare[key] ?? 0 : Math.max(0, (countRes(G, p)[key] ?? 0) - exported(G, p, key));
export function spareAll(G, p) { const c = countRes(G, p), o = {}; for (const k in c) { const n = c[k] - exported(G, p, k); if (n > 0) o[k] = n; } return o; }
export function refresh(G) { // 진행 중인 계약을 국가별로 더한다
  for (const s of G.S) { s.imp = {}; s.gpm = 0; }
  for (const d of G.deals) for (const [x, y, side] of [[d.a, d.b, d.give], [d.b, d.a, d.want]]) { for (const k in side.res) { G.S[x].imp[k] = (G.S[x].imp[k] ?? 0) - side.res[k]; G.S[y].imp[k] = (G.S[y].imp[k] ?? 0) + side.res[k]; } const flow = side.pg * 60 / d.per; G.S[x].gpm -= flow; G.S[y].gpm += flow; } // gpm: 1분에 오가는 금(화면에 보이는 값)
}

// 동맹으로 이어진 국가들 (자기 포함). 동맹의 동맹도 함께 센다
export function allyBloc(G, p) { const out = new Set([p]); for (const x of out) for (const y of G.S[x].ally) out.add(y); return out; }

// ---------- 제안의 내용을 글로 ----------
const PAID = { pg: 'gold', ps: 'sci', pf: 'faith' }, fmt = v => Math.round(v).toLocaleString('ko-KR');
export function sideText(G, s, x, run = false) { // run: 이미 진행 중이면 기간을 다시 적지 않는다
  const out = Object.keys(NAME).filter(k => s[k]).map(k => `${NAME[k]} ${fmt(s[k])}`); for (const q in PAID) if (s[q]) out.push(`${PERS[x.per]} ${NAME[PAID[q]]} ${fmt(s[q])}${run ? '' : x.term > 0 ? ` (${x.term / x.per}번, 모두 ${fmt(s[q] * x.term / x.per)})` : ' (끊을 때까지)'}`);
  for (const k in s.res) out.push(`${resInfo(k).icon} ${resInfo(k).name} ${s.res[k]}개${run ? '' : ` (${lasts(x.term)})`}`);
  if (s.map) out.push('지도'); if (s.war !== null) out.push(`${G.nations[s.war].name} 상대로 함께 전쟁`); if (s.city !== null) out.push(`도시 ${G.cities.find(c => c.id === s.city)?.name ?? ''}${G.cities.find(c => c.id === s.city)?.pop ? ` (인구 ${G.cities.find(c => c.id === s.city).pop})` : ''}`); return out;
}
export const pactText = (G, x, me) => x.pact.filter(k => k !== 'back' || occupied(G, x.from, x.to).length).map(k => { const mine = x.from === me, o = mine ? x.to : x.from; return k === 'route' ? `교역로 열기 (두 나라 모두 1분마다 금 +${fmt(routeIncome(G, me, o))}, 과학 +${fmt(routeIncome(G, me, o) / 2)})` : k === 'ally' ? `${G.S[x.from].ally.has(x.to) ? '동맹 연장' : '동맹'} (${allyLasts(x.aterm)}, 시야를 함께 보고 공격받으면 함께 싸움)` : k === 'peace' ? '평화 (전쟁을 끝냄)' : k === 'free' ? '독립 인정' : k === 'back' ? '점령한 땅 돌려주기' : k === 'ease' ? '조공을 40%로 낮추기' : k === 'raise' ? '식민지를 보호국으로 올리기 (조공 40%에서 15%로, 이름과 국기도 되찾음)' : k === 'colony' ? mine ? '상대가 우리 식민지가 됨' : '우리가 상대의 식민지가 됨 (번 금의 40%를 바침)' : (k === 'submit') === mine ? '우리가 상대의 보호국이 됨 (번 금의 15%를 바치고 보호받음)' : '상대가 우리 보호국이 됨'; });
// 평화 협상은 전쟁에 얽힌 편끼리 한꺼번에 한다. 두 나라와, 상대편과 싸우고 있는 동맹국(동맹의 동맹까지), 그 모두에게 속한 보호국과 식민지
export function blocs(G, a, b) {
  const top = p => G.S[p].lord >= 0 ? G.S[p].lord : p, L = [new Set([top(a)]), new Set([top(b)])], foes = (x, B) => [...B].some(y => [x, ...subjectsOf(G, x)].some(i => [y, ...subjectsOf(G, y)].some(j => atWar(G, i, j))));
  if (atWar(G, a, b)) for (let more = true; more;) { more = false; for (const [A, B] of [L, [L[1], L[0]]]) for (const x of [...A]) for (const y of G.S[x].ally) if (!A.has(y) && !B.has(y) && G.S[y].alive && foes(y, B)) { A.add(y); more = true; } }
  return L.map((l, i) => [...new Set([[a, b][i], ...[...l].flatMap(x => [x, ...subjectsOf(G, x)])])]);
}
// 평화에 동의해야 하는 국가: 제안한 쪽을 뺀 양편의 모든 독립국. 보호국과 식민지는 종주국의 결정을 따른다
export const deciders = (G, x) => !x.pact.includes('peace') ? [x.to] : [x.to, ...blocs(G, x.from, x.to).flat().filter(i => i !== x.from && i !== x.to && G.S[i].lord < 0)];
export const waitsFor = (x, p) => (x.need ?? [x.to]).includes(p) && !x.ok?.includes(p), mailOf = (G, p) => G.offers.filter(x => waitsFor(x, p)).sort((a, b) => b.pact.includes('peace') - a.pact.includes('peace')); // 아직 p의 답을 기다리는 제안
// 이번 전쟁에서 점령된 도시들. 전쟁 전 주인은 c.was에 적혀 있다
export function occupied(G, a, b) { const [A, B] = blocs(G, a, b); return G.cities.filter(c => c.was !== undefined && (A.includes(c.owner) && B.includes(c.was) || B.includes(c.owner) && A.includes(c.was))); }
// 평화와 항복의 조건을 하나씩 풀어 쓴다. me가 보는 말로 적는다
export function peaceTerms(G, x, me) {
  if (me !== x.from && me !== x.to) return voteTerms(G, x, me);
  const o = x.from === me ? x.to : x.from, name = G.nations[o].name, P = k => x.pact.includes(k), out = [], sub = P('colony') ? (x.from === me ? o : me) : P('protect') ? (x.from === me ? o : me) : P('submit') ? (x.from === me ? me : o) : -1, tie = P('colony') ? 'colony' : 'protect', pct = Math.round(TRIBUTE[tie] * 100);
  if (P('peace')) out.push('전쟁이 바로 끝나고, 90초 동안 서로 전쟁을 선포할 수 없습니다', ...sidesText(G, x, me));
  if (P('peace')) { const list = occupied(G, x.from, x.to), who = (c, i) => `${c.name} (${i === me ? '우리' : G.nations[i].name} 땅${P('back') ? '으로' : '이 됨'})`; out.push(!list.length ? '점령된 도시가 없어 땅은 전쟁 전과 같습니다' : P('back') ? `점령한 도시를 전쟁 전 주인에게 돌려줍니다: ${list.map(c => who(c, c.was)).join(', ')}` : `점령한 도시는 돌려주지 않습니다(영토 할양): ${list.map(c => who(c, c.owner)).join(', ')}`); }
  if (sub < 0) return out;
  const mine = sub === me, who = mine ? '우리가' : `${name} 쪽이`, inc = !G.guest || mine ? Math.max(0, G.S[sub].inc.gold) * 60 * TRIBUTE[tie] : 0;
  out.push(`${mine ? `우리가 ${name}의 ${TIE[tie]}` : `${name}: 우리 ${TIE[tie]}`}${tie === 'colony' ? '가' : '이'} 됩니다`, `${who} 버는 금의 ${pct}%${tie === 'colony' ? `와 과학의 ${Math.round(pct * 0.6)}%` : ''}를 ${mine ? '바칩니다' : '우리에게 바칩니다'}${inc >= 1 ? ` (지금 기준 1분마다 금 약 ${fmt(inc)})` : ''}`, `${who} 스스로 전쟁을 선포할 수 없고, 맺고 있던 동맹은 깨집니다`);
  out.push(tie === 'colony' ? `${mine ? '우리 자원을 상대도 쓰고, 상대의' : '상대의 자원을 우리도 쓰고, 우리'} 전쟁에 함께 들어갑니다` : `${mine ? '우리가 공격받으면 상대가 함께 싸워 주고, 상대가 전쟁을 선포하면 우리도 함께 들어갑니다' : '상대가 공격받으면 우리가 함께 싸우고, 우리가 전쟁을 선포하면 상대도 함께 들어갑니다'}`, `도시와 유닛은 그대로 ${mine ? '우리 것입니다' : '상대의 것입니다'}`, `독립심이 ${REVOLT[tie]}을 넘으면 독립 전쟁을 일으킬 수 있습니다`); return out;
}
// 함께 전쟁을 끝내는 국가들
function sidesText(G, x, me) {
  const [A, B] = blocs(G, x.from, x.to), [us, them] = B.includes(me) ? [B, A] : [A, B], names = l => l.map(i => i === me ? '우리' : G.nations[i].name + (G.S[i].lord >= 0 ? `(${TIE[G.S[i].tie]})` : '')).join(', '), ask = (x.need ?? deciders(G, x)).filter(i => i !== x.to && i !== me); if (A.length + B.length < 3) return [];
  return [`함께 전쟁을 끝냅니다: ${names(us)} / 상대편 ${names(them)}`, ...(ask.length ? [`${ask.map(i => G.nations[i].name).join(', ')}도 모두 동의해야 합니다. 한 나라라도 거절하면 전쟁이 이어집니다`] : []), ...([...A, ...B].some(i => G.S[i].lord >= 0) ? ['보호국과 식민지는 종주국의 결정을 따릅니다'] : [])];
}
function voteTerms(G, x, me) { // 동의를 부탁받은 동맹국이 보는 조건
  const n = i => i === me ? '우리' : G.nations[i].name, P = k => x.pact.includes(k), list = occupied(G, x.from, x.to), sub = P('protect') || P('colony') ? [x.to, x.from] : P('submit') ? [x.from, x.to] : null;
  return ['우리 전쟁도 함께 끝나고, 90초 동안 서로 전쟁을 선포할 수 없습니다', ...sidesText(G, x, me), !list.length ? '점령된 도시가 없어 땅은 전쟁 전과 같습니다' : P('back') ? `점령한 도시를 전쟁 전 주인에게 돌려줍니다: ${list.map(c => `${c.name} (${n(c.was)} 땅으로)`).join(', ')}` : `점령한 도시는 돌려주지 않습니다(영토 할양): ${list.map(c => `${c.name} (${n(c.owner)} 땅이 됨)`).join(', ')}`,
    ...(sub ? [`${n(sub[0])}: ${n(sub[1])}의 ${TIE[P('colony') ? 'colony' : 'protect']}이 됨`.replace('식민지이', '식민지가')] : []), ...[[x.from, x.to, x.give], [x.to, x.from, x.want]].flatMap(([a, b, s]) => { const t = sideText(G, s, x); return t.length ? [`${n(a)}에서 ${n(b)}에게 주는 것: ${t.join(', ')}`] : []; })];
}
export const brief = (G, x, me) => { const g = sideText(G, x.from === me ? x.want : x.give, x), w = sideText(G, x.from === me ? x.give : x.want, x); return [...pactText(G, x, me), g.length ? `받는 것 ${g.join(', ')}` : '', w.length ? `주는 것 ${w.join(', ')}` : ''].filter(Boolean).join(' / '); };

// ---------- 제안 ----------
const int = (v, max) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
export function cleanSide(x) { // 과학과 신앙은 사고팔 수 없다
  const o = { gold: int(x?.gold, 1e6), sci: 0, faith: 0, pg: int(x?.pg, 1e5), ps: 0, pf: 0, res: {}, map: !!x?.map, war: Number.isInteger(x?.war) ? x.war : null, city: Number.isInteger(x?.city) ? x.city : null };
  for (const r of RESOURCES) if (r && x?.res && typeof x.res === 'object' && Object.hasOwn(x.res, r.key)) { const n = int(x.res[r.key], 99); if (n) o.res[r.key] = n; } return o;
}
export const cleanDeal = d => {
  const x = { ...cleanTerms(d), term: Object.hasOwn(TERMS, d.term) ? +d.term : 300, per: Object.hasOwn(PERS, d.per) ? +d.per : 60, aterm: Object.hasOwn(ALLY_TERMS, d.aterm) ? +d.aterm : 600, ext: Number.isInteger(d.ext) ? d.ext : null }; if (x.per > x.term && x.term > 0) x.per = x.term;
  if (!x.term) for (const s of [x.give, x.want]) { s.pg = s.ps = s.pf = 0; s.res = {}; } return x; // 한 번에 끝나는 거래에는 주기와 빌려주기가 없다
};
const cleanTerms = d => ({ give: cleanSide(d.give), want: cleanSide(d.want), pact: Object.keys(PACTS).filter(k => Array.isArray(d.pact) && d.pact.includes(k)), threat: !!d.threat });
export const emptySide = s => !NUM.some(k => s[k]) && !Object.keys(s.res).length && !s.map && s.war === null && s.city === null;
export const lasting = d => [d.give, d.want].some(s => s.pg || s.ps || s.pf || Object.keys(s.res).length);
export const lent = (d, p, key) => !d ? 0 : (d.a === p ? d.give.res[key] ?? 0 : 0) + (d.b === p ? d.want.res[key] ?? 0 : 0); // 이 거래로 이미 빌려준 양
function sideProblem(G, x, y, s, who, old) { // x가 y에게 준다
  const S = G.S[x], me = who === x;
  for (const q in BASE) { const k = BASE[q]; if (s[k] + s[q] > (S[k] ?? 0) + 1) return `${me ? '우리' : '상대'}의 ${NAME[k]}이 모자랍니다`; }
  for (const k in s.res) if (spare(G, x, k) + lent(old, x, k) < s.res[k]) return `${me ? '우리' : '상대'}에게 ${resInfo(k).name} 자원이 모자랍니다`;
  if (s.war !== null) { if (!G.S[s.war]?.alive || s.war === x || s.war === y) return '함께 싸울 상대가 잘못됐습니다'; if (atWar(G, x, s.war)) return '이미 그 국가와 전쟁 중입니다'; if (S.ally.has(s.war)) return `${G.nations[s.war].name}: 동맹국입니다`; if (S.lord >= 0) return '종주국이 있으면 스스로 전쟁을 시작할 수 없습니다'; if (G.S[s.war].lord === x) return '속한 국가와는 싸울 수 없습니다'; }
  if (s.city !== null) { const c = G.cities.find(c => c.id === s.city); if (!c || c.owner !== x) return '넘길 수 없는 도시입니다'; if (c.capital && c.home === x) return '수도는 넘길 수 없습니다'; if (citiesOf(G, x).length < 2) return '마지막 도시는 넘길 수 없습니다'; }
  return '';
}
export function gateProblem(G, p, d) { // 제안하는 쪽의 기술만 본다
  for (const s of [d.give, d.want]) for (const k in GATE) if ((k === 'res' ? Object.keys(s.res).length : k in s && s[k] !== null && s[k]) && !has(G, p, GATE[k])) return `${TECH[GATE[k]].name} 기술이 필요합니다`;
  for (const k of d.pact) if (!has(G, p, GATE[k])) return `${PACTS[k]}: ${TECH[GATE[k]].name} 기술이 필요합니다`; return '';
}
export function offerProblem(G, from, to, d, who = from) {
  const a = G.S[from], b = G.S[to], P = k => d.pact.includes(k), war = atWar(G, from, to), old = d.ext !== null && d.ext !== undefined ? G.deals.find(q => q.id === d.ext) : null;
  if (d.ext !== null && d.ext !== undefined && !(old && [old.a, old.b].includes(from) && [old.a, old.b].includes(to))) return '이미 끝난 거래입니다';
  if (emptySide(d.give) && emptySide(d.want) && !d.pact.length) return '주고받을 것을 고르세요';
  if (d.threat && (!emptySide(d.give) || war)) return war ? '이미 전쟁 중입니다' : '협박할 때는 줄 것을 넣을 수 없습니다'; if (d.threat && (a.ally.has(to) || a.lord === to || b.lord === from)) return '동맹국이나 속한 국가는 협박할 수 없습니다';
  if (war && !P('peace')) return '전쟁 중에는 평화를 함께 제안해야 합니다'; if (P('peace') && !war) return '전쟁 중이 아닙니다';
  if (P('peace') && (a.lord >= 0 && b.lord !== from && a.lord !== to || b.lord >= 0 && b.lord !== from)) return a.lord >= 0 ? '평화 협상은 우리 종주국이 합니다' : `평화 협상은 종주국인 ${G.nations[b.lord].name}에 제안해야 합니다`;
  if (P('route')) { if (a.trade.has(to)) return '이미 교역로가 있습니다'; if (a.trade.size >= tradeSlots(G, from)) return `${from === who ? '우리' : '상대'}의 교역로 자리가 없습니다`; if (b.trade.size >= tradeSlots(G, to)) return `${to === who ? '우리' : '상대'}의 교역로 자리가 없습니다`; }
  if (P('ally')) { if (a.ally.has(to) && !(a.allyEnd[to] < 1e12)) return '이미 기한 없는 동맹입니다'; if (a.ally.has(to) && d.aterm > 0 && G.tick + d.aterm * SEC < a.allyEnd[to]) return '지금 남은 기한보다 짧습니다'; if (a.lord >= 0 || b.lord >= 0) return '종주국이 있으면 동맹을 맺을 수 없습니다'; if (new Set([...allyBloc(G, from), ...allyBloc(G, to)]).size > ALLY_BLOC) return `한 동맹에는 ${ALLY_BLOC}개국까지만 들어갈 수 있습니다`; }
  if (P('back') && !P('peace')) return '전쟁을 끝낼 때만 할 수 있습니다';
  if (P('ease') || P('raise')) { const t = a.lord === to ? a : b.lord === from ? b : null; if (!t) return '종주국과 속한 국가 사이에서만 할 수 있습니다'; if (P('ease') && t.ease) return '이미 조공이 낮춰져 있습니다'; if (P('raise') && t.tie !== 'colony') return '식민지가 아닙니다'; }
  const ties = ['protect', 'submit', 'colony', 'free'].filter(P); if (ties.length > 1 || (ties.length && P('ally'))) return '함께 맺을 수 없는 약속입니다';
  if (P('protect') || P('colony')) { if (a.lord >= 0) return '종주국이 있는 국가는 다른 국가를 거느릴 수 없습니다'; if (b.lord >= 0 && b.lord !== from) return '이미 다른 국가에 속해 있습니다'; if (P('protect') && b.lord === from) return '이미 우리에게 속해 있습니다'; if (P('colony') && b.tie === 'colony') return '이미 식민지입니다'; }
  if (P('colony') && !d.threat) return '식민지로 삼으려면 협박해야 합니다'; if ((P('protect') || P('submit')) && !P('peace') && !d.threat) return '보호국으로 삼으려면 협박해야 합니다'; if (P('submit') && d.threat) return '협박할 때는 할 수 없습니다';
  if (P('submit')) { if (a.lord >= 0) return '이미 종주국이 있습니다'; if (b.lord >= 0) return '상대에게 종주국이 있습니다'; }
  if (P('free') && a.lord !== to && b.lord !== from) return '종주국과 속한 국가 사이에서만 할 수 있습니다';
  return sideProblem(G, from, to, d.give, who, old) || sideProblem(G, to, from, d.want, who, old);
}
export function sendOffer(G, p, o, raw, turn = 0) {
  const d = cleanDeal(raw), why = gateProblem(G, p, d) || offerProblem(G, p, o, d); if (why) return why;
  if (d.threat && (G.S[p].scared?.[o] ?? 0) > G.tick) return `${Math.ceil((G.S[p].scared[o] - G.tick) / SEC)}초 뒤에 다시 협박할 수 있습니다`; if (d.threat) (G.S[p].scared ??= {})[o] = G.tick + 180 * SEC;
  G.offers = G.offers.filter(x => !(x.from === p && x.to === o || x.id === raw.re)); G.offers.push({ id: G.nextId++, from: p, to: o, ...d, turn, at: G.tick, end: G.tick + OFFER_TIME * SEC, ok: [] }); const x = G.offers.at(-1); x.need = deciders(G, x);
  for (const i of x.need) if (i !== o) say(G, i, `${G.nations[p].name}, ${G.nations[o].name} 평화 협상에 우리의 동의가 필요합니다`);
  if (turn) say(G, o, react(G, G.offers.at(-1), p, 'maybe', '그 조건은 아쉽습니다. 이렇게 하면 어떻습니까?'));
  say(G, o, `${G.nations[p].name}의 ${turn ? '역제안' : d.threat ? '협박' : '제안'}: ${brief(G, G.offers.at(-1), o)}`); return '';
}
export function answer(G, p, id, yes) {
  const x = G.offers.find(x => x.id === id && waitsFor(x, p)); if (!x) return '이미 끝난 제안입니다';
  if (!yes) { if (p === x.to) refuse(G, x); else veto(G, x, p); return ''; } const why = offerProblem(G, x.from, x.to, x, p === x.to ? p : x.from); if (why) return why; (x.ok ??= []).push(p);
  const left = x.need.filter(i => !x.ok.includes(i)); if (left.length) { x.end = Math.max(x.end, G.tick + 30 * SEC); for (const i of [x.from, ...x.need]) if (i !== p) say(G, i, `${G.nations[p].name}: 평화에 동의했습니다. 아직 답하지 않은 국가: ${left.map(i => G.nations[i].name).join(', ')}`); return ''; }
  G.offers = G.offers.filter(o => o !== x); seal(G, x); return '';
}
function veto(G, x, p, late = false) { // 동맹 가운데 한 나라라도 거절하면 평화가 이루어지지 않는다
  G.offers = G.offers.filter(o => o !== x); for (const i of [x.from, ...x.need]) if (i !== p) say(G, i, react(G, null, p, 'no', `${late ? '평화 협상에 답하지 않았습니다' : '이 평화에는 동의할 수 없습니다'}. ${G.nations[x.from].name}, ${G.nations[x.to].name} 사이의 전쟁이 이어집니다`));
}
function refuse(G, x, late = false) {
  const n = G.S[x.from].snub; n[x.to] = Math.min(5, (n[x.to] ?? 0) + 1); // 거절당할수록 AI는 더 뜸하게 제안한다
  G.offers = G.offers.filter(o => o !== x); if (!late || G.S[x.to].alive) say(G, x.from, react(G, x, x.to, 'no', x.threat ? '협박에 굴하지 않겠습니다' : late ? '제안에 답하지 않았습니다' : x.pact.includes('peace') ? '아직 싸움을 멈출 생각이 없습니다' : x.pact.includes('ally') ? '아직 동맹을 맺을 사이가 아닙니다' : '그 조건으로는 받아들일 수 없습니다'));
  if (x.threat) { G.S[x.from].cause[x.to] = G.tick + 180 * SEC; G.S[x.to].rel[x.from] = Math.max(-100, G.S[x.to].rel[x.from] - 20); say(G, x.from, `3분 동안 ${G.nations[x.to].name}에 전쟁을 걸어도 다른 국가들이 비난하지 않습니다`); }
}
// 내 외교에 대한 상대의 반응. 화면에 따로 크게 띄운다
const YES = { colony: '어쩔 수 없군요. 식민지가 되겠습니다', protect: '보호를 받아들이겠습니다', submit: '항복을 받아들이겠습니다', peace: '이제 싸움을 끝냅시다', ally: '기꺼이 동맹이 되겠습니다. 함께 갑시다', route: '좋습니다. 교역로를 열겠습니다', free: '독립에 합의합니다', raise: '이제 보호국으로 대하겠습니다', ease: '조공을 낮추는 데 합의합니다' };
export const react = (G, x, o, mood, text) => ({ k: 'react', o, mood, text, about: x ? brief(G, x, x.from === o ? x.to : x.from) : '', rel: Math.round(G.S[o].rel[x ? x.from === o ? x.to : x.from : 0] ?? 0) });
function seal(G, x) { // 합의한 것을 모두 실행한다
  G.S[x.from].snub[x.to] = 0;
  const { from: a, to: b, give, want, pact } = x, A = G.S[a], B = G.S[b], e = Math.min(A.era, B.era) + 1;
  if (pact.includes('peace')) { const list = occupied(G, a, b), sides = blocs(G, a, b); for (const c of list) { const to = c.was; if (pact.includes('back') && G.S[to].alive) transferCity(G, c, to); c.was = undefined; } if (list.length) G.cityRev++; endWar(G, ...sides); }
  if (pact.includes('ease')) (A.lord === b ? A : B).ease = true; if (pact.includes('raise')) { const t = A.lord === b ? A : B; t.tie = 'protect'; t.unrest = Math.max(0, t.unrest - 25); remod(G, A.lord === b ? a : b); dress(G); }
  for (const [p, o, s] of [[a, b, give], [b, a, want]]) {
    for (const k of ['gold', 'sci', 'faith']) { G.S[p][k] -= s[k]; G.S[o][k] += s[k]; } if (s.map) { const f = G.fog[p], g = G.fog[o]; for (let i = 0; i < f.length; i++) if (f[i] && !g[i]) g[i] = 1; for (const c of G.cities) if (G.known[p].has(c.id)) G.known[o].add(c.id); G.knownRev[o]++; }
    if (s.city !== null) transferCity(G, G.cities.find(c => c.id === s.city), o); if (s.war !== null) declare(G, p, s.war);
  }
  if (x.ext !== null) G.deals = G.deals.filter(d => d.id !== x.ext); // 조건을 바꾼 거래가 옛 거래를 대신한다
  if (lasting(x)) { const d = { id: G.nextId++, a, b, give, want, term: x.term, per: x.per, next: G.tick, end: x.term < 0 ? 1e12 : G.tick + x.term * SEC }; G.deals.push(d); pay(G, d); } refresh(G);
  if (pact.includes('route')) { A.trade.add(b); B.trade.add(a); } if (pact.includes('ally')) { const more = A.ally.has(b); A.allyEnd[b] = B.allyEnd[a] = x.aterm < 0 ? 1e12 : G.tick + x.aterm * SEC; A.warned[b] = B.warned[a] = false; A.ally.add(b); B.ally.add(a); updateFog(G, a); updateFog(G, b); tellAll(G, `${G.nations[a].name}, ${G.nations[b].name} 동맹${more ? ' 연장' : ''}`, a, b); }
  if (pact.includes('free')) setFree(G, A.lord === b ? a : b, '독립 인정'); if (pact.includes('protect')) bind(G, a, b, 'protect'); if (pact.includes('submit')) bind(G, b, a, 'protect'); if (pact.includes('colony')) bind(G, a, b, 'colony');
  const w = (p, s) => s.gold + s.sci + s.faith + (s.pg + s.ps + s.pf) * payments(x) * 0.9 + Object.values(s.res).reduce((t, n) => t + n * 40 * e * span(x.term), 0) + (s.city !== null ? 400 : 0), like = (p, o, v) => { G.S[p].rel[o] = Math.max(-100, Math.min(100, G.S[p].rel[o] + v)); }; // 후하게 줄수록 호감이 오른다
  if (x.threat) { like(b, a, -25); say(G, a, react(G, x, b, 'yes', '협박에 굴복했습니다. 요구를 들어주겠습니다')); } else { const g = w(a, give), h = w(b, want); like(b, a, 4 + Math.max(-4, Math.min(16, (g - h) / (12 * e)))); like(a, b, 4 + Math.max(-4, Math.min(16, (h - g) / (12 * e)))); for (const [l, u, v] of [[a, b, g - h], [b, a, h - g]]) if (G.S[u].lord === l && v > 0) G.S[u].unrest = Math.max(0, G.S[u].unrest - Math.min(20, v / (8 * e))); say(G, a, react(G, x, b, 'yes', YES[pact.find(k => YES[k])] ?? '좋은 거래입니다. 받아들이겠습니다')); }
}
function pay(G, d) { // 정한 때마다 서로 준다. 어느 한쪽이 못 주면 거래가 깨진다
  const sides = [[d.a, d.b, d.give], [d.b, d.a, d.want]], poor = sides.find(([x, , s]) => Object.keys(BASE).some(q => s[q] > G.S[x][BASE[q]] + 1));
  if (poor) { const [x, y] = poor; G.S[y].rel[x] = Math.max(-100, G.S[y].rel[x] - 12); dropDeals(G, q => q === d); say(G, x, `${G.nations[y].name}에 줄 것이 모자라 거래가 깨졌습니다`); say(G, y, `${G.nations[x].name}에서 약속한 것을 주지 못해 거래가 깨졌습니다`); return; }
  for (const [x, y, s] of sides) for (const q in BASE) { const k = BASE[q]; G.S[x][k] = Math.max(0, G.S[x][k] - s[q]); G.S[y][k] += s[q]; } d.next += d.per * SEC;
}
export function quitDeal(G, p, id) { // 거래를 스스로 끊는다. 기간을 정한 거래를 어기면 신뢰를 크게 잃는다
  const d = G.deals.find(x => x.id === id && (x.a === p || x.b === p)); if (!d) return '이미 끝난 거래입니다'; const o = d.a === p ? d.b : d.a, broke = d.term > 0; G.S[o].rel[p] = Math.max(-100, G.S[o].rel[p] - (broke ? 25 : 4));
  if (broke) G.S.forEach((s, i) => { if (i !== p && i !== o && s.met.has(p)) s.rel[p] = Math.max(-100, s.rel[p] - 4); }); dropDeals(G, q => q === d); say(G, o, `${G.nations[p].name}에서 거래를 ${broke ? '어기고 ' : ''}끊었습니다`); say(G, p, `${G.nations[o].name}: 거래를 끊었습니다`); return '';
}
const tellAll = (G, text, ...must) => G.nations.forEach((_, i) => { if (must.includes(i) || must.some(m => G.S[i].met.has(m))) say(G, i, text); });

// ---------- 전쟁과 평화 ----------
function setWar(G, a, b) { if (a === b || atWar(G, a, b)) return; for (const [x, y] of [[a, b], [b, a]]) { const s = G.S[x]; s.war.add(y); s.trade.delete(y); s.ally.delete(y); s.since[y] = G.tick; s.met.add(y); say(G, x, { k: 'war', o: y, by: a }); } G.offers = G.offers.filter(o => !(o.from === a && o.to === b || o.from === b && o.to === a)); dropDeals(G, d => d.a === a && d.b === b || d.a === b && d.b === a); G.S[b].rel[a] = Math.min(G.S[b].rel[a], -50); G.S[a].rel[b] = Math.min(G.S[a].rel[b], -20); }
export function warProblem(G, p, o) {
  const s = G.S[p]; if (atWar(G, p, o)) return '이미 전쟁 중입니다'; if (s.ally.has(o)) return '먼저 동맹을 깨야 합니다'; if (s.lord >= 0) return s.lord === o ? '독립을 선언해야 합니다' : '종주국이 있으면 스스로 전쟁을 시작할 수 없습니다'; if (G.S[o].lord === p) return '속한 국가와는 싸울 수 없습니다';
  if (s.since[o] !== undefined && G.tick - s.since[o] < 90 * SEC) return '평화를 맺은 지 얼마 되지 않았습니다'; return '';
}
export function declare(G, a, b) { // 양쪽의 속한 국가와 지키는 쪽 동맹국이 함께 싸운다
  const name = i => G.nations[i].name, just = (G.S[a].cause[b] ?? 0) > G.tick, lord = G.S[b].lord, off = [a, ...subjectsOf(G, a)], def = new Set([b]); if (lord >= 0) def.add(lord); for (const i of [...def]) { for (const x of G.S[i].ally) def.add(x); for (const x of subjectsOf(G, i)) def.add(x); }
  for (const x of off) for (const y of def) if (!off.includes(y) && !G.S[a].ally.has(y) && G.S[x].lord !== y && G.S[y].lord !== x) { const fresh = !atWar(G, x, y); setWar(G, x, y); if (fresh && x !== a && y !== b) { say(G, x, `⚔ ${name(y)}과의 전쟁에 들어갔습니다`.replace(/([가-힣])과의/, (m, c) => c + ((c.charCodeAt(0) - 44032) % 28 ? '과의' : '와의'))); say(G, y, `⚔ ${name(b)}${y === b ? '' : '을 도와'} ${name(x)} 상대로 전쟁에 들어갔습니다`.replace(/([가-힣])을 도와/, (m, c) => c + ((c.charCodeAt(0) - 44032) % 28 ? '을 도와' : '를 도와'))); } }
  G.nations.forEach((_, i) => { if (i === a || i === b) return; if (G.S[i].met.has(a) && !just) G.S[i].rel[a] = Math.max(-100, G.S[i].rel[a] - 8); if (G.S[i].met.has(a) || G.S[i].met.has(b)) say(G, i, `${name(a)}, ${name(b)} 전쟁 시작`); });
}
export const makePeace = (G, a, b) => endWar(G, [a, ...subjectsOf(G, a)], [b, ...subjectsOf(G, b)]);
function endWar(G, A, B) {
  for (const p of A) for (const q of B) if (atWar(G, p, q)) for (const [x, y] of [[p, q], [q, p]]) { const s = G.S[x]; s.war.delete(y); s.since[y] = G.tick; s.rel[y] = Math.max(s.rel[y], -25); say(G, x, { k: 'peace', o: y }); }
}
function dropDeals(G, test, text = '') { const gone = G.deals.filter(test); if (!gone.length) return; G.deals = G.deals.filter(d => !gone.includes(d)); refresh(G); if (text) for (const d of gone) { say(G, d.a, `${G.nations[d.b].name}: ${text}`); say(G, d.b, `${G.nations[d.a].name}: ${text}`); } }

// ---------- 종주국과 속한 국가 ----------
export function bind(G, lord, sub, tie) {
  const s = G.S[sub], up = s.lord === lord; for (const x of subjectsOf(G, sub)) setFree(G, x); makePeace(G, lord, sub); for (const e of [...s.war]) if (!G.S[lord].war.has(e)) makePeace(G, sub, e);
  for (const o of s.ally) G.S[o].ally.delete(sub); s.ally.clear(); Object.assign(s, { lord, tie, unrest: tie === 'colony' ? (up ? 30 : 20) : 0, ease: false }); for (const e of G.S[lord].war) if (tie === 'colony') setWar(G, sub, e);
  const old = G.nations[sub].name; dress(G); updateFog(G, lord); sayAll(G, `${old}, ${G.nations[lord].name}의 ${TIE[tie]}${tie === 'colony' ? '' : '이'} 됨`);
}
export function setFree(G, sub, how = '') { const s = G.S[sub], l = s.lord; if (l < 0) return; Object.assign(s, { lord: -1, tie: '', unrest: 0, ease: false }); dress(G); if (how) { s.rel[l] = Math.min(100, s.rel[l] + 40); s.since[l] = G.tick; } sayAll(G, `${G.nations[sub].name}, ${G.nations[l].name}에서 독립`); }
export function revoltProblem(G, p) { const s = G.S[p]; if (s.lord < 0) return '종주국이 없습니다'; return s.unrest < REVOLT[s.tie] ? `독립심이 ${REVOLT[s.tie]}을 넘어야 합니다 (지금 ${Math.floor(s.unrest)})` : ''; }
// 속한 국가의 활동: 독립 운동으로 독립심을 키운다. 다른 국가도 금을 보내 도울 수 있다
export const ACT_WAIT = 60, agitateCost = (G, p) => 25 * (1 + G.S[p].era), stirCost = (G, p) => 60 * (1 + G.S[p].era);
const waiting = (G, p, k) => { const t = Math.ceil(((G.S[p].act?.[k] ?? 0) - G.tick) / SEC); return t > 0 ? `${t}초 뒤에 할 수 있습니다` : ''; };
export function agitateProblem(G, p) { const s = G.S[p]; return s.lord < 0 ? '종주국이 없습니다' : waiting(G, p, 'agitate') || (s.gold < agitateCost(G, p) ? `금 ${agitateCost(G, p)}이 필요합니다` : ''); }
export function stirProblem(G, p, o) { const t = G.S[o]; return t.lord < 0 || t.lord === p || o === p || G.S[p].lord === t.lord ? '도울 수 없는 국가입니다' : waiting(G, p, 'stir' + o) || (G.S[p].gold < stirCost(G, p) ? `금 ${stirCost(G, p)}이 필요합니다` : ''); }
export const canRestore = (G, p, c) => c.owner === p && c.home !== p && !G.S[c.home].alive && G.S[p].lord < 0 && has(G, p, GATE.colony) && citiesOf(G, p).length > 1;

export function diplomacyCommand(G, p, cmd, other) {
  const s = G.S[p], o = cmd.to; if (cmd.t === 'answer') return answer(G, p, cmd.id, !!cmd.yes); if (cmd.t === 'quitdeal') return quitDeal(G, p, cmd.id);
  if (cmd.t === 'independ') { const why = revoltProblem(G, p); if (why) return why; const l = s.lord; setFree(G, p); setWar(G, p, l); s.rise = 180; remod(G, p); s.cause[l] = G.tick + 600 * SEC; tellAll(G, `${G.nations[p].name}: 독립 전쟁 시작`, p, l); return ''; }
  if (cmd.t === 'agitate') { const why = agitateProblem(G, p); if (why) return why; const l = s.lord; s.gold -= agitateCost(G, p); (s.act ??= {}).agitate = G.tick + ACT_WAIT * SEC; s.unrest = Math.min(100, s.unrest + 10); G.S[l].rel[p] = Math.max(-100, G.S[l].rel[p] - 6); say(G, l, `${G.nations[p].name}에서 독립 운동이 벌어졌습니다`); say(G, p, `독립 운동을 벌였습니다. 독립심 ${Math.floor(s.unrest)}`); return ''; }
  if (cmd.t === 'restore') {
    const c = G.cities.find(x => x.id === cmd.city); if (!c || !canRestore(G, p, c)) return '멸망한 국가의 도시에만 할 수 있습니다'; const h = c.home, H = G.S[h]; H.alive = true; H.met.add(p); s.met.add(h); H.gold = 80 + s.era * 60; H.research = null; H.lord = -1;
    transferCity(G, c, h); c.hp = cityMax(c); const kind = Object.keys(UNITS).filter(k => UNITS[k].str && !UNITS[k].dom && !UNITS[k].res && k !== 'scout' && !UNITS[k].siege && has(G, h, UNITS[k].tech)).sort((a, b) => UNITS[b].str - UNITS[a].str)[0]; for (let i = 0; i < 2; i++) addUnit(G, kind, h, c.tile); indexUnits(G); bind(G, p, h, 'colony'); updateFog(G, h); return '';
  }
  if (!other(o)) return '만난 적 있는 국가에만 할 수 있습니다';
  switch (cmd.t) {
    case 'offer': { const old = G.offers.find(x => x.id === cmd.re && x.from === o && x.to === p); return sendOffer(G, p, o, cmd, old ? old.turn + 1 : 0); }
    case 'trade': case 'peace': { const k = cmd.t === 'trade' ? 'route' : 'peace', back = G.offers.find(x => x.from === o && x.to === p && waitsFor(x, p) && x.pact.every(q => q === k || q === 'back') && x.pact.includes(k) && emptySide(x.want)); return back ? answer(G, p, back.id, true) : sendOffer(G, p, o, { pact: k === 'peace' ? ['peace', 'back'] : [k] }); }
    case 'war': { const why = warProblem(G, p, o); if (why) return why; declare(G, p, o); return ''; }
    case 'breakally': if (!s.ally.has(o)) return '동맹이 아닙니다'; s.ally.delete(o); G.S[o].ally.delete(p); s.since[o] = G.S[o].since[p] = G.tick; G.S[o].rel[p] = Math.max(-100, G.S[o].rel[p] - 40); say(G, o, `${G.nations[p].name}에서 동맹을 깼습니다`); say(G, p, react(G, null, o, 'no', '동맹을 깨다니, 잊지 않겠습니다')); return '';
    case 'release': if (G.S[o].lord !== p) return '우리에게 속한 국가가 아닙니다'; setFree(G, o, '독립 인정'); say(G, p, react(G, null, o, 'yes', '독립을 인정해 주어 고맙습니다')); return '';
    case 'colonize': { const t = G.S[o]; if (t.lord !== p || t.tie !== 'protect') return '우리 보호국만 식민지로 만들 수 있습니다'; if (!has(G, p, GATE.colony)) return `${TECH[GATE.colony].name} 기술이 필요합니다`; if (army(G, p) < army(G, o) * 2) return '군사력이 두 배는 되어야 합니다'; t.rel[p] = Math.max(-100, t.rel[p] - 40); bind(G, p, o, 'colony'); return ''; }
    case 'ease': if (G.S[o].lord !== p) return '우리에게 속한 국가가 아닙니다'; G.S[o].ease = !G.S[o].ease; say(G, p, react(G, null, o, G.S[o].ease ? 'yes' : 'no', G.S[o].ease ? '조공을 낮춰 주어 고맙습니다' : '조공이 다시 무거워졌습니다')); return '';
    case 'stir': { const why = stirProblem(G, p, o); if (why) return why; const t = G.S[o], l = t.lord; s.gold -= stirCost(G, p); (s.act ??= {})['stir' + o] = G.tick + ACT_WAIT * SEC; t.unrest = Math.min(100, t.unrest + 12); t.rel[p] = Math.min(100, t.rel[p] + 8); say(G, o, `${G.nations[p].name}에서 우리의 독립 운동을 도왔습니다`); say(G, p, react(G, null, o, 'yes', '도움에 감사합니다. 독립의 날이 가까워졌습니다')); if (G.rng.next() < 0.4) { G.S[l].rel[p] = Math.max(-100, G.S[l].rel[p] - 25); G.S[l].cause[p] = G.tick + 180 * SEC; say(G, l, `${G.nations[p].name}에서 ${G.nations[o].name}의 독립 운동을 몰래 도운 것이 드러났습니다`); say(G, p, react(G, null, l, 'no', '우리 땅의 독립 운동을 도운 것을 알고 있습니다')); } return ''; }
  }
  return '잘못된 명령입니다';
}
function allyTick(G) { // 기한이 다 된 동맹은 조용히 끝난다. 사이는 나빠지지 않고, 바로 공격할 수도 없다
  G.S.forEach((s, p) => { for (const o of [...s.ally]) { if (o < p) continue; const O = G.S[o], left = s.allyEnd[o] - G.tick, both = t => { say(G, p, t(G.nations[o].name)); say(G, o, t(G.nations[p].name)); };
    if (left <= 0) { s.ally.delete(o); O.ally.delete(p); s.since[o] = O.since[p] = G.tick; both(n => `${n}: 동맹 기한이 끝났습니다`); } else if (left < 60 * SEC && !s.warned[o]) { s.warned[o] = true; both(n => `${n}: 동맹이 1분 뒤에 끝납니다. 외교 화면에서 연장할 수 있습니다`); } } });
}
export function diplomacyTick(G) { // 1초에 한 번
  for (const x of G.offers.slice()) {
    if (x.pact.includes('peace') && !atWar(G, x.from, x.to) && G.S[x.from].alive && G.S[x.to].alive) { G.offers = G.offers.filter(o => o !== x); continue; } // 다른 협상으로 전쟁이 이미 끝났다
    if (G.tick >= x.end || !G.S[x.from].alive || !G.S[x.to].alive) { const quiet = x.need?.find(i => !x.ok.includes(i)); if (x.ok?.includes(x.to) && quiet !== undefined && G.S[x.from].alive) veto(G, x, quiet, true); else refuse(G, x, true); continue; }
    if (!x.pact.includes('peace')) continue; x.need = deciders(G, x); if (x.need.every(i => x.ok.includes(i)) && !offerProblem(G, x.from, x.to, x)) { G.offers = G.offers.filter(o => o !== x); seal(G, x); } // 그사이 동맹이 바뀌었을 수 있다
  }
  for (const c of G.cities) if (c.was !== undefined && !held(G, c)) { c.was = undefined; G.cityRev++; } // 전쟁이 끝났으면 더는 점령지가 아니다
  allyTick(G); dropDeals(G, d => !G.S[d.a].alive || !G.S[d.b].alive); dropDeals(G, d => G.tick >= d.end, '거래 기간이 끝났습니다'); for (const d of G.deals.slice()) { if (G.tick >= d.next) pay(G, d); if (d.term >= 300 && !d.warned && d.end - G.tick < 40 * SEC) { d.warned = true; for (const [x, y] of [[d.a, d.b], [d.b, d.a]]) say(G, x, `${G.nations[y].name}와의 거래가 곧 끝납니다. 외교 화면에서 연장할 수 있습니다`.replace(/([가-힣])와의/, (m, c) => c + ((c.charCodeAt(0) - 44032) % 28 ? '과의' : '와의'))); } }
  if (G.tick % (5 * SEC) === 0 && G.deals.length) { const c = G.S.map((_, i) => null), over = (p, res) => { c[p] ??= countRes(G, p); return Object.keys(res).some(k => (c[p][k] ?? 0) < exported(G, p, k)); }; dropDeals(G, d => over(d.a, d.give.res) || over(d.b, d.want.res), '줄 자원이 없어져 거래가 끊겼습니다'); }
  G.S.forEach((s, p) => {
    if (!s.alive) return; if (s.rise && !--s.rise) remod(G, p); if (s.lord < 0) return; if (!G.S[s.lord].alive) { setFree(G, p); return; }
    const grow = (s.tie === 'colony' ? 0.13 : 0.03) * (s.rel[s.lord] < 0 ? 1.4 : 1) * (army(G, p) > army(G, s.lord) * 0.5 ? 1.5 : 1) - (s.ease ? 0.11 : 0) - (s.r >= 0 && s.r === G.S[s.lord].r ? 0.02 : 0), was = s.unrest; s.unrest = Math.max(0, Math.min(100, s.unrest + grow * G.speed)); if (was < REVOLT[s.tie] && s.unrest >= REVOLT[s.tie]) { say(G, p, '이제 독립을 선언할 수 있습니다'); say(G, s.lord, `${G.nations[p].name}의 독립심이 커졌습니다`); }
  });
}
export const tribute = s => s.lord < 0 ? 0 : TRIBUTE[s.tie] * (s.ease ? 0.4 : 1);

// ---------- AI의 셈: 이 제안이 얼마나 이득인지 금으로 따진다 ----------
const span = term => ((term < 0 ? 480 : term) / 300) ** 0.9; // 오래 빌려줄수록 값지다
const era1 = (G, p) => 1 + G.S[p].era, sum = y => y[0] + y[1] + y[2];
function sideValue(G, p, o, s, get, x) { // p가 받으면 get
  const e = era1(G, p); let v = s.gold + s.sci * 1.2 + s.faith * 0.8 + (s.pg + s.ps * 1.2 + s.pf * 0.8) * payments(x) * 0.88; if (s.map) v += 20 * e; if (s.war !== null) v += (get ? (atWar(G, p, s.war) ? 220 : 40) : 160 + Math.max(-60, 200 * (army(G, s.war) / (army(G, p) + 8) - 0.7))) * e;
  if (s.city !== null) { const c = G.cities.find(c => c.id === s.city); v += c ? (get ? 260 : 900) * e + c.pop * 40 * e : 0; }
  for (const k in s.res) { const r = resInfo(k), one = sum(r.yield) * 22 * (0.6 + e * 0.4), war = Object.values(UNITS).some(u => u.res === k && has(G, p, u.tech)); v += one * s.res[k] * (get ? 1.3 : 1) * span(x.term) + (war && (get ? !hasAny(G, p, k) : spare(G, p, k) - s.res[k] < 1) ? 70 * e : 0); } return v;
}
const hasAny = (G, p, k) => (countRes(G, p)[k] ?? 0) + (G.S[p].imp[k] ?? 0) > 0;
export function judge(G, p, x) { // p: 제안을 받은 쪽
  const o = x.from, s = G.S[p], e = era1(G, p), rel = s.rel[o], P = k => x.pact.includes(k), ratio = (army(G, o) + 5) / (army(G, p) + 8), war = atWar(G, p, o), t = (G.tick - (s.since[o] ?? 0)) / SEC; let v = sideValue(G, p, o, x.give, true, x) - sideValue(G, p, o, x.want, false, x) + Math.max(-30, rel) * 0.35 * e;
  if (P('ease') || P('raise')) { const u = s.lord === o ? null : G.S[o].unrest; if (P('ease')) v += u === null ? 150 * e : e * (-60 + 90 * u / REVOLT[G.S[o].tie] + Math.max(0, rel - 15)); if (P('raise')) v += u === null ? 250 * e : e * (-210 + 240 * u / 70 + Math.max(0, rel - 15)); }
  if (P('peace')) for (const c of occupied(G, p, o)) { const ours = c.was === p || G.S[c.was].lord === p, w = (200 + c.pop * 12) * e; v += P('back') ? ours ? w : -w * 0.8 : ours ? -w * 0.45 : w * 0.45; } // 점령지를 돌려받는지, 내주는지
  if (P('peace')) v += t < 45 ? -300 * e : ratio > 0.8 ? 70 * e * Math.min(3, ratio) : 90 * e * (Math.min(1.6, t / 280) - 1); if (P('route')) v += rel < -15 ? -400 * e : 45 * e; if (P('ally')) v += rel < (x.aterm < 0 || x.aterm > 600 ? 55 : 35) ? -500 * e : (rel - 40) * 5 * e + (ratio > 0.6 ? 40 * e : -40 * e);
  const yield_ = colony => { const danger = war || [...s.war].some(w => army(G, w) > army(G, p) * 1.4); return (ratio > 2.2 && (danger || x.threat) ? 160 * (ratio - 2.2) : ratio > 4 && rel > 20 ? -100 : -1200) * e - (colony ? 420 * e : 0); };
  if (P('protect')) v += yield_(false); if (P('colony')) v += s.lord === o ? -300 * e : yield_(true); if (P('submit')) v += 200 * e; if (P('free')) v += s.lord === o ? 400 * e : -420 * e * (1 - G.S[o].unrest / 140);
  if (x.threat) v += ratio > 1.4 ? Math.min(3, ratio - 1.4) * 110 * e : -200 * e; return v;
}
// 동맹의 평화에 동의할지: 우리 도시를 잃은 채로는 거절하고, 크게 이기고 있으면 조금 더 싸우려 한다
export function agrees(G, p, x) {
  const [A, B] = blocs(G, x.from, x.to), foe = A.includes(p) ? B : A, own = [p, ...subjectsOf(G, p)], back = x.pact.includes('back'); if (!back && occupied(G, x.from, x.to).some(c => own.includes(c.was))) return false;
  const gains = occupied(G, x.from, x.to).filter(c => own.includes(c.owner)).length, long = Math.max(0, ...foe.filter(f => atWar(G, p, f)).map(f => (G.tick - (G.S[p].since[f] ?? 0)) / SEC)); return !(back && gains && army(G, p) > foe.reduce((n, f) => n + army(G, f), 0) * 1.5 && long < 240);
}
export function counterOf(G, p, x, v) { // 모자란 만큼 금을 더 달라고 하거나, 줄 금을 깎는다
  if (x.turn > 2 || v < -260 * era1(G, p) || x.threat && !x.want.gold) return null; const give = structuredClone(x.want), want = structuredClone(x.give); let { term, per } = x, miss = Math.ceil(-v * 1.08 / 5) * 5; const cut = Math.min(give.gold, miss); give.gold -= cut; miss -= cut; if (miss > 0) { if (x.threat) return null; const g = Math.min(miss, Math.floor((G.S[x.from].gold - want.gold) / 5) * 5); if (g > 0) { want.gold += g; miss -= g; } }
  if (miss > 5) { if (!has(G, p, GATE.pg) || miss / 4.4 > 40 * era1(G, p)) return null; if (!term) { term = 300; per = 60; } const each = Math.ceil(miss / (payments({ term, per }) * 0.88) / 5) * 5; if (each + want.gold + want.pg > G.S[x.from].gold) return null; want.pg += each; } const d = { term, per, aterm: x.aterm, ext: x.ext, give, want, pact: x.pact.map(k => ({ protect: 'submit', submit: 'protect' }[k] ?? k)) }; return x.pact.includes('colony') || (emptySide(give) && emptySide(want) && !d.pact.length) ? null : d;
}
export const dealValue = (G, p, d) => { const a = d.a === p, o = a ? d.b : d.a, x = { term: d.term, per: d.per }; return sideValue(G, p, o, { ...(a ? d.want : d.give), gold: 0, sci: 0, faith: 0, map: false, war: null, city: null }, true, x) - sideValue(G, p, o, { ...(a ? d.give : d.want), gold: 0, sci: 0, faith: 0, map: false, war: null, city: null }, false, x); }; // 계속되는 거래가 지금도 이득인지
