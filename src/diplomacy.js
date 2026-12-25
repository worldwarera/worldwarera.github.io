// 외교: 협상(주고받을 것을 정한 제안), 협박, 동맹, 보호국과 식민지, 독립. 규칙 계산은 방장 쪽에서만 돈다.
import { alarm, commonFoe, rivalOf, sameAlarm } from './rival.js';
import { RESOURCES } from './mapgen.js';
import { TECH, ERAS, UNITS } from './data.js';
import { dress } from './names.js';
import { distance, within } from './hex.js';
import { beside } from './squad.js';
import { roads } from './corps.js';
import { PREP, LEAVE, expel, foesOf } from './war.js';
import { bordering, SEC, RATE, held, runs, citiesOf, has, fighter, atWar, say, sayAll, remod, recalc, power, score, tradeSlots, routeProblem, routeIncome, addUnit, indexUnits, updateFog, transferCity, cityMax } from './sim.js';

export const OFFER_TIME = 60, ALLY_BLOC = 3, REVOLT = { protect: 30, colony: 50 }
// 조공: 버는 금, 과학, 문화, 신앙의 몇 %와 자원 몇 개를 바칠지 종주국이 직접 정한다. 무거울수록 독립심이 빨리 자란다
export const TAX = { protect: { gold: 15, sci: 0, cul: 0, faith: 0, res: {} }, colony: { gold: 40, sci: 25, cul: 0, faith: 0, res: {} } }, TAX_MAX = { protect: 40, colony: 70 }, TAX_KIND = { gold: '금', sci: '과학', cul: '문화', faith: '신앙' };
export const taxOf = s => s.lord < 0 ? null : s.tax ?? TAX[s.tie], burden = t => t.gold + t.sci * 0.8 + t.cul * 0.5 + t.faith * 0.4 + Object.values(t.res).reduce((a, n) => a + n * 6, 0);
export function cleanTax(t) { if (!t || typeof t !== 'object') return null; const o = { res: {} }; for (const k in TAX_KIND) o[k] = int(t[k], 100); for (const r of RESOURCES) if (r && t.res && typeof t.res === 'object' && Object.hasOwn(t.res, r.key)) { const n = int(t.res[r.key], 9); if (n) o.res[r.key] = n; } return o; }
export const taxText = t => [...Object.keys(TAX_KIND).filter(k => t[k]).map(k => `번 ${TAX_KIND[k]}의 ${t[k]}%`), ...Object.keys(t.res).map(k => `${resInfo(k).icon} ${resInfo(k).name} ${t.res[k]}개`)].join(', ') || '없음';
export const TAX_MIN = 5; // 가장 가벼운 조공: 버는 금의 5%만큼. 아무것도 바치지 않는 조공은 없다
const paid = (G, sub, t) => { const b = G.S[sub].base, own = G.guest && G.S[sub].own ? G.S[sub].own : countRes(G, sub), res = {}, kinds = {}; for (const k in TAX_KIND) kinds[k] = !b || !Object.values(b).some(v => v > 0) || b[k] > 0 ? t[k] : 0; for (const k in t.res) { const n = Math.min(t.res[k], own[k] ?? 0); if (n) res[k] = n; } return burden({ ...kinds, res }); }; // 벌지 않는 것과 갖고 있지 않은 자원은 세지 않는다
export const taxProblem = (G, sub, t, tie = G.S[sub].tie) => !t ? '조공을 정하세요' : Object.keys(TAX_KIND).some(k => t[k] > TAX_MAX[tie]) ? `${TIE[tie]}의 조공은 ${TAX_MAX[tie]}%까지입니다` : paid(G, sub, t) < TAX_MIN ? `조공이 너무 적습니다. 적어도 버는 금의 ${TAX_MIN}%만큼은 바쳐야 합니다` : '';
// 거래 기간(초): 0은 그 자리에서 끝, -1은 한쪽이 끊을 때까지. 주기(초)마다 정한 양을 주고받는다
export const TERMS = { 0: '한 번에', 120: '단기 2분', 300: '중기 5분', 600: '장기 10분', '-1': '끊을 때까지' }, PERS = { 30: '30초마다', 60: '1분마다', 120: '2분마다' };
// 동맹의 유효기한(초)
export const ALLY_TERMS = { 300: '5분', 600: '10분', 1200: '20분' }, allyLasts = t => `${t / 60}분 동안`;
export const lasts = t => t === 0 ? '' : t < 0 ? '끊을 때까지' : `${t / 60}분 동안`;
export const payments = x => x.term > 0 ? x.term / x.per : x.term < 0 ? 480 / x.per : 0; // 기간 없는 거래는 8분어치로 셈한다
const BASE = { pg: 'gold', ps: 'sci', pf: 'faith' };
export const TIE = { protect: '보호국', colony: '식민지' };
export const PACTS = { peace: '평화', route: '교역로', ally: '동맹', protect: '상대를 보호국으로', submit: '내가 보호국 되기', colony: '상대를 식민지로', serve: '우리가 식민지 되기', cede: '점령한 땅을 우리 땅으로', yield: '점령당한 땅을 넘겨주기', free: '독립 인정', ease: '조공 줄이기', raise: '식민지를 보호국으로' };
// 협상에 올리려면 필요한 기술. 정치가 발전할수록 할 수 있는 일이 는다
export const GATE = { pg: 'currency', res: 'writing', map: 'writing', war: 'kingship', city: 'kingship', route: 'writing', pass: 'writing', ally: 'kingship', protect: 'kingship', submit: 'kingship', colony: 'navigation', free: 'kingship' };
const NUM = ['gold', 'sci', 'faith', 'pg', 'ps', 'pf'], NAME = { gold: '금', sci: '과학', faith: '신앙' };
export const resInfo = key => RESOURCES.find(r => r?.key === key);
export const army = (G, i) => G.S[i].pow ?? power(G, i); // 참가자 화면에서는 방장이 알려 준 값
export const subjectsOf = (G, p) => G.S.map((_, i) => i).filter(i => G.S[i].alive && G.S[i].lord === p);

// ---------- 자원 ----------
export function countRes(G, p) { // 영토 안에 있는 자원 수
  const out = {}; for (const c of G.cities) if (c.owner === p) for (const t of c.territory) { const r = RESOURCES[G.map.resource[t]]; if (r && r.era <= G.S[p].era) out[r.key] = (out[r.key] ?? 0) + 1; } return out;
}
export const taxRes = (G, p, key, n = G.S[p].tax?.res[key] ?? 0) => n ? Math.max(0, Math.min(n, (countRes(G, p)[key] ?? 0) - exported(G, p, key))) : 0; // 실제로 바칠 수 있는 자원 수
const exported = (G, p, key) => G.deals.reduce((s, d) => s + (d.a === p ? d.give.res[key] ?? 0 : 0) + (d.b === p ? d.want.res[key] ?? 0 : 0), 0);
export const spare = (G, p, key) => G.guest && G.S[p].spare ? G.S[p].spare[key] ?? 0 : Math.max(0, (countRes(G, p)[key] ?? 0) - exported(G, p, key) - taxRes(G, p, key));
export function spareAll(G, p) { const c = countRes(G, p), o = {}; for (const k in c) { const n = c[k] - exported(G, p, k) - taxRes(G, p, k); if (n > 0) o[k] = n; } return o; }
export function refresh(G) { // 진행 중인 계약을 국가별로 더한다
  for (const s of G.S) { s.imp = {}; s.gpm = 0; }
  for (const d of G.deals) for (const [x, y, side] of [[d.a, d.b, d.give], [d.b, d.a, d.want]]) { for (const k in side.res) { G.S[x].imp[k] = (G.S[x].imp[k] ?? 0) - side.res[k]; G.S[y].imp[k] = (G.S[y].imp[k] ?? 0) + side.res[k]; } const flow = side.pg * 60 / d.per; G.S[x].gpm -= flow; G.S[y].gpm += flow; } // gpm: 1분에 오가는 금(화면에 보이는 값)
  G.S.forEach((s, p) => { if (s.lord >= 0 && s.tax) for (const k in s.tax.res) { const n = taxRes(G, p, k); if (n) { s.imp[k] = (s.imp[k] ?? 0) - n; G.S[s.lord].imp[k] = (G.S[s.lord].imp[k] ?? 0) + n; } } }); // 조공으로 바치는 자원
}

// 동맹으로 이어진 국가들 (자기 포함). 동맹의 동맹도 함께 센다
export function allyBloc(G, p) { const out = new Set([p]); for (const x of out) for (const y of G.S[x].ally) out.add(y); return out; }

// ---------- 제안의 내용을 글로 ----------
const PAID = { pg: 'gold', ps: 'sci', pf: 'faith' }, fmt = v => Math.round(v).toLocaleString('ko-KR');
export function sideText(G, s, x, run = false) { // run: 이미 진행 중이면 기간을 다시 적지 않는다
  const out = Object.keys(NAME).filter(k => s[k]).map(k => `${NAME[k]} ${fmt(s[k])}`); for (const q in PAID) if (s[q]) out.push(`${PERS[x.per]} ${NAME[PAID[q]]} ${fmt(s[q])}${run ? '' : x.term > 0 ? ` (${x.term / x.per}번, 모두 ${fmt(s[q] * x.term / x.per)})` : ' (끊을 때까지)'}`);
  for (const k in s.res) out.push(`${resInfo(k).icon} ${resInfo(k).name} ${s.res[k]}개${run ? '' : ` (${lasts(x.term)})`}`);
  if (s.pass) out.push(`군대 통행 허락 (${allyLasts(x.aterm)})`); if (s.map) out.push('지도'); if (s.war !== null) out.push(`${G.nations[s.war].name} 상대로 함께 전쟁`); if (s.city !== null) out.push(`도시 ${G.cities.find(c => c.id === s.city)?.name ?? ''}${G.cities.find(c => c.id === s.city)?.pop ? ` (인구 ${G.cities.find(c => c.id === s.city).pop})` : ''}`);
  if (s.sub !== null) out.push(`${TIE[G.S[s.sub].tie] ?? '속한 국가'} ${G.nations[s.sub].name} 넘기기`); if (s.rid !== null) out.push(`${TIE[G.S[s.rid].tie] ?? '속한 국가'} ${G.nations[s.rid].name} 독립시키기`); if (s.part !== null) out.push(s.part < 0 ? '맺고 있는 동맹 모두 깨기' : `${G.nations[s.part].name}와 맺은 동맹 깨기`.replace(/([가-힣])와 맺은/, (m, c) => c + ((c.charCodeAt(0) - 44032) % 28 ? '과 맺은' : '와 맺은'))); return out;
}
export const pactText = (G, x, me) => x.pact.map(k => { const mine = x.from === me, o = mine ? x.to : x.from; return k === 'route' ? `교역로 열기 (두 나라 모두 1분마다 금 +${fmt(routeIncome(G, me, o))}, 과학 +${fmt(routeIncome(G, me, o) / 2)})` : k === 'ally' ? `${G.S[x.from].ally.has(x.to) ? '동맹 연장' : '동맹'} (${allyLasts(x.aterm)}, 시야를 함께 보고 공격받으면 함께 싸움)` : k === 'peace' ? '평화 (전쟁을 끝냄)' : k === 'free' ? '독립 인정' : k === 'cede' || k === 'yield' ? (k === 'cede') === mine ? '점령한 땅은 우리 땅이 됨' : '점령당한 땅은 상대의 땅이 됨' : k === 'ease' ? `조공 줄이기 (이렇게 바꿈: ${taxText(x.tax ?? TAX.protect)})` : k === 'raise' ? '식민지를 보호국으로 올리기 (조공이 줄고, 이름과 국기도 되찾음)' : k === 'colony' || k === 'serve' ? (k === 'colony') === mine ? '상대가 우리 식민지가 됨' : `우리가 상대의 식민지가 됨 (조공: ${taxText(TAX.colony)})` : (k === 'submit') === mine ? `우리가 상대의 보호국이 됨 (조공: ${taxText(TAX.protect)}, 보호받음)` : '상대가 우리 보호국이 됨'; });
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
// 평화가 되면 점령된 도시를 지금 주인이 갖는지. 할양을 정하지 않았으면 전쟁 전 주인에게 돌아간다
export const kept = (G, x, c) => x.pact.includes(blocs(G, x.from, x.to)[0].includes(c.owner) ? 'cede' : 'yield');
function landText(G, x, n) { const list = occupied(G, x.from, x.to), stay = list.filter(c => kept(G, x, c)), back = list.filter(c => !kept(G, x, c)); return !list.length ? ['점령된 도시가 없어 땅은 전쟁 전과 같습니다'] : [...(stay.length ? [`점령한 도시를 그대로 갖습니다(영토 할양): ${stay.map(c => `${c.name} (${n(c.owner)} 땅이 됨)`).join(', ')}`] : []), ...(back.length ? [`점령한 도시를 전쟁 전 주인에게 돌려줍니다: ${back.map(c => `${c.name} (${n(c.was)} 땅으로)`).join(', ')}`] : [])]; }
// 평화와 항복의 조건을 하나씩 풀어 쓴다. me가 보는 말로 적는다
export function peaceTerms(G, x, me) {
  if (me !== x.from && me !== x.to) return voteTerms(G, x, me);
  const o = x.from === me ? x.to : x.from, name = G.nations[o].name, P = k => x.pact.includes(k), out = [], sub = P('colony') || P('protect') ? (x.from === me ? o : me) : P('submit') || P('serve') ? (x.from === me ? me : o) : -1, tie = P('colony') || P('serve') ? 'colony' : 'protect';
  if (P('peace')) out.push('전쟁이 바로 끝나고, 90초 동안 서로 전쟁을 선포할 수 없습니다', ...sidesText(G, x, me));
  if (P('peace')) out.push(...landText(G, x, i => i === me ? '우리' : G.nations[i].name));
  if (sub < 0) return out;
  const mine = sub === me, who = mine ? '우리가' : `${name} 쪽이`, inc = !G.guest || mine ? Math.max(0, G.S[sub].inc.gold) * 60 * TAX[tie].gold / 100 : 0;
  out.push(`${mine ? `우리가 ${name}의 ${TIE[tie]}` : `${name}: 우리 ${TIE[tie]}`}${tie === 'colony' ? '가' : '이'} 됩니다`, `조공을 ${mine ? '바칩니다' : '우리에게 바칩니다'}: ${taxText(TAX[tie])}${inc >= 1 ? ` (지금 기준 1분마다 금 약 ${fmt(inc)})` : ''}. 종류와 양은 종주국이 바꿀 수 있습니다`, `${who} 스스로 전쟁을 선포할 수 없고, 맺고 있던 동맹은 깨집니다`);
  out.push(tie === 'colony' ? `${mine ? '우리 자원을 상대도 쓰고, 상대의' : '상대의 자원을 우리도 쓰고, 우리'} 전쟁에 함께 들어갑니다` : `${mine ? '우리가 공격받으면 상대가 함께 싸워 주고, 상대가 전쟁을 선포하면 우리도 함께 들어갑니다' : '상대가 공격받으면 우리가 함께 싸우고, 우리가 전쟁을 선포하면 상대도 함께 들어갑니다'}`, `도시와 유닛은 그대로 ${mine ? '우리 것입니다' : '상대의 것입니다'}`, `독립심이 ${REVOLT[tie]}을 넘으면 독립 전쟁을 일으킬 수 있습니다`); return out;
}
// 함께 전쟁을 끝내는 국가들
function sidesText(G, x, me) {
  const [A, B] = blocs(G, x.from, x.to), [us, them] = B.includes(me) ? [B, A] : [A, B], names = l => l.map(i => i === me ? '우리' : G.nations[i].name + (G.S[i].lord >= 0 ? `(${TIE[G.S[i].tie]})` : '')).join(', '), ask = (x.need ?? deciders(G, x)).filter(i => i !== x.to && i !== me); if (A.length + B.length < 3) return [];
  return [`함께 전쟁을 끝냅니다: ${names(us)} / 상대편 ${names(them)}`, ...(ask.length ? [`${ask.map(i => G.nations[i].name).join(', ')}도 모두 동의해야 합니다. 한 나라라도 거절하면 전쟁이 이어집니다`] : []), ...([...A, ...B].some(i => G.S[i].lord >= 0) ? ['보호국과 식민지는 종주국의 결정을 따릅니다'] : [])];
}
function voteTerms(G, x, me) { // 동의를 부탁받은 동맹국이 보는 조건
  const n = i => i === me ? '우리' : G.nations[i].name, P = k => x.pact.includes(k), sub = P('protect') || P('colony') ? [x.to, x.from] : P('submit') || P('serve') ? [x.from, x.to] : null;
  return ['우리 전쟁도 함께 끝나고, 90초 동안 서로 전쟁을 선포할 수 없습니다', ...sidesText(G, x, me), ...landText(G, x, n),
    ...(sub ? [`${n(sub[0])}: ${n(sub[1])}의 ${TIE[P('colony') || P('serve') ? 'colony' : 'protect']}이 됨`.replace('식민지이', '식민지가')] : []), ...[[x.from, x.to, x.give], [x.to, x.from, x.want]].flatMap(([a, b, s]) => { const t = sideText(G, s, x); return t.length ? [`${n(a)}에서 ${n(b)}에게 주는 것: ${t.join(', ')}`] : []; })];
}
export const brief = (G, x, me) => { const g = sideText(G, x.from === me ? x.want : x.give, x), w = sideText(G, x.from === me ? x.give : x.want, x); return [...pactText(G, x, me), g.length ? `받는 것 ${g.join(', ')}` : '', w.length ? `주는 것 ${w.join(', ')}` : ''].filter(Boolean).join(' / '); };

// ---------- 제안 ----------
const int = (v, max) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
const whom = v => Number.isInteger(v) && v >= 0 && v < 99 ? v : null;
export function cleanSide(x) { // 과학과 신앙은 사고팔 수 없다
  const o = { gold: int(x?.gold, 1e6), sci: 0, faith: 0, pg: int(x?.pg, 1e5), ps: 0, pf: 0, res: {}, map: !!x?.map, pass: x?.pass === true, war: Number.isInteger(x?.war) ? x.war : null, city: Number.isInteger(x?.city) ? x.city : null, sub: whom(x?.sub), rid: whom(x?.rid), part: x?.part === -1 ? -1 : whom(x?.part) };
  for (const r of RESOURCES) if (r && x?.res && typeof x.res === 'object' && Object.hasOwn(x.res, r.key)) { const n = int(x.res[r.key], 99); if (n) o.res[r.key] = n; } return o;
}
export const cleanDeal = d => {
  const x = { ...cleanTerms(d), term: Object.hasOwn(TERMS, d.term) ? +d.term : 300, per: Object.hasOwn(PERS, d.per) ? +d.per : 60, aterm: Object.hasOwn(ALLY_TERMS, d.aterm) ? +d.aterm : 600, ext: Number.isInteger(d.ext) ? d.ext : null }; if (x.per > x.term && x.term > 0) x.per = x.term;
  if (!x.term) for (const s of [x.give, x.want]) { s.pg = s.ps = s.pf = 0; s.res = {}; } return x; // 한 번에 끝나는 거래에는 주기와 빌려주기가 없다
};
const cleanTerms = d => ({ give: cleanSide(d.give), want: cleanSide(d.want), pact: Object.keys(PACTS).filter(k => Array.isArray(d.pact) && d.pact.includes(k)), threat: !!d.threat, tax: Array.isArray(d.pact) && d.pact.includes('ease') ? cleanTax(d.tax) : null });
export const emptySide = s => !NUM.some(k => s[k]) && !Object.keys(s.res).length && !s.map && !s.pass && s.war === null && s.city === null && s.sub === null && s.rid === null && s.part === null;
export const lasting = d => [d.give, d.want].some(s => s.pg || s.ps || s.pf || Object.keys(s.res).length);
export const lent = (d, p, key) => !d ? 0 : (d.a === p ? d.give.res[key] ?? 0 : 0) + (d.b === p ? d.want.res[key] ?? 0 : 0); // 이 거래로 이미 빌려준 양
// 군대 통행: x가 y의 군대에게 땅을 열어 준다. s.passEnd[y]는 약속한 통행이 끝나는 때(조건 없이 연 것이면 없음)
export function passProblem(G, x, y, end) {
  const s = G.S[x]; if (atWar(G, x, y)) return '전쟁 중에는 군대 통행을 허락할 수 없습니다'; if (s.ally.has(y)) return '동맹국끼리는 이미 서로 지나갈 수 있습니다'; if (s.lord === y) return '종주국의 군대는 이미 지나갈 수 있습니다';
  return !s.pass.has(y) ? '' : !s.passEnd[y] ? '이미 군대 통행을 허락했습니다' : end < s.passEnd[y] ? '지금 남은 통행 기한보다 짧습니다' : '';
}
export function passCommand(G, p, o, on) { // 조건 없이 열어 주거나, 거둔다. 약속한 기한 전에 거두면 사이가 나빠진다
  const s = G.S[p], left = (s.passEnd[o] ?? 0) > G.tick;
  if (on) { if (atWar(G, p, o)) return '전쟁 중인 국가에는 허락할 수 없습니다'; s.pass.add(o); delete s.passEnd[o]; say(G, o, `${G.nations[p].name}에서 우리 군대의 통행을 허락했습니다`); return ''; }
  if (!s.pass.delete(o)) return ''; delete s.passEnd[o]; if (left) G.S[o].rel[p] = Math.max(-100, G.S[o].rel[p] - 20); say(G, o, `${G.nations[p].name}에서 ${left ? '약속을 어기고 ' : ''}통행 허락을 거두었습니다`); return '';
}
function sideProblem(G, x, y, s, who, old, term) { // x가 y에게 준다
  const S = G.S[x], me = who === x;
  for (const q in BASE) { const k = BASE[q]; if (s[k] + s[q] > (S[k] ?? 0) + 1) return `${me ? '우리' : '상대'}의 ${NAME[k]}이 모자랍니다`; }
  for (const k in s.res) if (spare(G, x, k) + lent(old, x, k) < s.res[k]) return `${me ? '우리' : '상대'}에게 ${resInfo(k).name} 자원이 모자랍니다`;
  if (s.pass) { const why = passProblem(G, x, y, G.tick + (term ?? 600) * SEC); if (why) return why; }
  if (s.war !== null) { if (!G.S[s.war]?.alive || s.war === x || s.war === y) return '함께 싸울 상대가 잘못됐습니다'; if (atWar(G, x, s.war)) return '이미 그 국가와 전쟁 중입니다'; if (!hostile(G, x, s.war)) return `${G.nations[x].name}, ${G.nations[s.war].name}: 적대적인 사이가 아니라서 전쟁을 선포할 수 없습니다`; if (S.ally.has(s.war)) return `${G.nations[s.war].name}: 동맹국입니다`; if (S.lord >= 0) return '종주국이 있으면 스스로 전쟁을 시작할 수 없습니다'; if (G.S[s.war].lord === x) return '속한 국가와는 싸울 수 없습니다'; }
  if (s.city !== null) { const c = G.cities.find(c => c.id === s.city); if (!c || c.owner !== x) return '넘길 수 없는 도시입니다'; if (c.capital && c.home === x) return '수도는 넘길 수 없습니다'; if (citiesOf(G, x).length < 2) return '마지막 도시는 넘길 수 없습니다'; }
  for (const k of ['sub', 'rid']) if (s[k] !== null) { if (!G.S[s[k]]?.alive || G.S[s[k]].lord !== x) return `${me ? '우리' : '상대'}에게 속한 국가가 아닙니다`; if (k === 'sub' && G.S[y].lord >= 0) return '종주국이 있는 국가는 다른 국가를 거느릴 수 없습니다'; if (k === 'rid' && s.sub === s.rid) return '넘기기와 독립시키기는 함께 할 수 없습니다'; }
  if (s.sub !== null && foesOf(G, s.sub).length) return `${G.nations[s.sub].name}: 전쟁 중이라 넘길 수 없습니다`;
  if (s.part !== null) { if (s.part === y) return '우리와 맺은 동맹은 동맹 깨기로 끝낼 수 있습니다'; if (s.part < 0 ? ![...S.ally].some(i => i !== y) : !S.ally.has(s.part)) return `${me ? '우리' : '상대'}가 맺은 동맹이 아닙니다`; }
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
  if (P('route')) { if (a.trade.has(to)) return '이미 교역로가 있습니다'; const far = routeProblem(G, from, to); if (far) return far; if (a.trade.size >= tradeSlots(G, from)) return `${from === who ? '우리' : '상대'}의 교역로 자리가 없습니다`; if (b.trade.size >= tradeSlots(G, to)) return `${to === who ? '우리' : '상대'}의 교역로 자리가 없습니다`; }
  if (P('ally')) { if (a.ally.has(to) && G.tick + d.aterm * SEC < a.allyEnd[to]) return '지금 남은 기한보다 짧습니다'; if (a.lord >= 0 || b.lord >= 0) return '종주국이 있으면 동맹을 맺을 수 없습니다'; if (new Set([...allyBloc(G, from), ...allyBloc(G, to)]).size > ALLY_BLOC) return `한 동맹에는 ${ALLY_BLOC}개국까지만 들어갈 수 있습니다`; }
  const busy = (i, but = []) => foesOf(G, i).find(o => !but.includes(o)), fights = (i, o) => `${i === who ? '우리가' : `${G.nations[i].name}:`} ${G.nations[o].name} 상대로 전쟁 중이라 맺을 수 없습니다`; // 전쟁 중에 새 동맹이나 종주국 뒤로 숨지 못한다
  if (P('ally') && !a.ally.has(to)) for (const i of [from, to]) { const o = busy(i); if (o !== undefined) return fights(i, o); }
  if (P('protect') || P('colony') || P('submit') || P('serve')) { const [l, t] = P('protect') || P('colony') ? [from, to] : [to, from]; if (G.S[t].lord !== l) { const o = busy(t, war ? blocs(G, l, t)[0] : []) ?? (war ? undefined : busy(l)); if (o !== undefined) return fights(busy(t, war ? blocs(G, l, t)[0] : []) === undefined ? l : t, o); } }
  if ((P('cede') || P('yield')) && !P('peace')) return '전쟁을 끝낼 때만 할 수 있습니다';
  if (P('ease') || P('raise')) { const t = a.lord === to ? a : b.lord === from ? b : null; if (!t) return '종주국과 속한 국가 사이에서만 할 수 있습니다'; if (P('ease')) { const why = taxProblem(G, a.lord === to ? from : to, d.tax); if (why) return why; if (burden(d.tax) >= burden(taxOf(t))) return '지금보다 줄어든 조공을 정하세요'; } if (P('raise') && t.tie !== 'colony') return '식민지가 아닙니다'; }
  const ties = ['protect', 'submit', 'colony', 'serve', 'free'].filter(P); if (ties.length > 1 || (ties.length && P('ally'))) return '함께 맺을 수 없는 약속입니다';
  if (P('protect') || P('colony')) { if (a.lord >= 0) return '종주국이 있는 국가는 다른 국가를 거느릴 수 없습니다'; if (b.lord >= 0 && b.lord !== from) return '이미 다른 국가에 속해 있습니다'; if (P('protect') && b.lord === from) return '이미 우리에게 속해 있습니다'; if (P('colony') && b.tie === 'colony') return '이미 식민지입니다'; }
  if (ties[0] && !P('free') && !P('peace') && !d.threat) return '보호국이나 식민지로 삼으려면 협박하거나 전쟁에서 이겨야 합니다'; if ((P('submit') || P('serve')) && d.threat) return '협박할 때는 할 수 없습니다';
  if (P('submit') || P('serve')) { if (a.lord >= 0) return '이미 종주국이 있습니다'; if (b.lord >= 0) return '상대에게 종주국이 있습니다'; }
  if (P('free') && a.lord !== to && b.lord !== from) return '종주국과 속한 국가 사이에서만 할 수 있습니다';
  return sideProblem(G, from, to, d.give, who, old, d.aterm) || sideProblem(G, to, from, d.want, who, old, d.aterm);
}
export function sendOffer(G, p, o, raw, turn = 0) {
  const d = cleanDeal(raw), why = gateProblem(G, p, d) || offerProblem(G, p, o, d); if (why) return why;
  if (d.threat && (G.S[p].scared?.[o] ?? 0) > G.tick) return `${Math.ceil((G.S[p].scared[o] - G.tick) / SEC)}초 뒤에 다시 협박할 수 있습니다`; if (d.threat) (G.S[p].scared ??= {})[o] = G.tick + 180 * SEC;
  const prev = G.offers.find(q => q.id === raw.re && [q.from, q.to].includes(p) && [q.from, q.to].includes(o)), bully = G.offers.find(x => x.id === raw.re && x.threat && x.from === o && x.to === p); G.offers = G.offers.filter(x => !(x.from === p && x.to === o || x.id === raw.re)); G.offers.push({ id: G.nextId++, from: p, to: o, ...d, turn, at: G.tick, end: G.tick + OFFER_TIME * SEC, ok: [] }); const x = G.offers.at(-1); x.need = deciders(G, x); if (prev?.ask) x.ask = prev.ask; // 값을 여러 번 주고받아도 처음 요구는 잊지 않는다
  if (bully) { x.ask = { by: o, want: bully.want, pact: bully.pact, calm: G.S[p].rel[o] }; defy(G, bully); say(G, p, `협박을 들어주지 않아 ${G.nations[o].name}, 우리는 적대적인 사이가 됐습니다. 역제안이 받아들여지면 풀립니다`); }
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
  G.offers = G.offers.filter(o => o !== x); if (!late || G.S[x.to].alive) say(G, x.from, react(G, x, x.to, 'no', x.threat ? '협박에 굴하지 않겠습니다' : !late && !x.pact.includes('peace') && alarm(G, x.to)?.i === x.from ? '승리를 눈앞에 둔 국가와는 손잡지 않겠습니다' : x.ask?.by === x.to && !late ? '그 정도로는 물러나지 않겠습니다' : late ? '제안에 답하지 않았습니다' : x.pact.includes('peace') ? '아직 싸움을 멈출 생각이 없습니다' : x.pact.includes('ally') ? '아직 동맹을 맺을 사이가 아닙니다' : '그 조건으로는 받아들일 수 없습니다'));
  if (x.threat) defy(G, x);
}
function defy(G, x) { // 협박을 거절하거나 역제안으로 맞서면 바로 적대적인 사이가 된다
  G.S[x.from].cause[x.to] = G.tick + 180 * SEC; G.S[x.to].rel[x.from] = Math.max(-100, Math.min(HOSTILE - 15, G.S[x.to].rel[x.from] - 20)); say(G, x.from, `3분 동안 ${G.nations[x.to].name}에 전쟁을 걸어도 다른 국가들이 비난하지 않습니다`);
}
// 내 외교에 대한 상대의 반응. 화면에 따로 크게 띄운다
const YES = { colony: '어쩔 수 없군요. 식민지가 되겠습니다', serve: '식민지로 받아들이겠습니다', protect: '보호를 받아들이겠습니다', submit: '항복을 받아들이겠습니다', peace: '이제 싸움을 끝냅시다', ally: '기꺼이 동맹이 되겠습니다. 함께 갑시다', route: '좋습니다. 교역로를 열겠습니다', free: '독립에 합의합니다', raise: '이제 보호국으로 대하겠습니다', ease: '조공을 낮추는 데 합의합니다' };
export const react = (G, x, o, mood, text) => ({ k: 'react', o, mood, text, about: x ? brief(G, x, x.from === o ? x.to : x.from) : '', rel: Math.round(G.S[o].rel[x ? x.from === o ? x.to : x.from : 0] ?? 0) });
function seal(G, x) { // 합의한 것을 모두 실행한다
  G.S[x.from].snub[x.to] = 0;
  const { from: a, to: b, give, want, pact } = x, A = G.S[a], B = G.S[b], e = Math.min(A.era, B.era) + 1;
  if (pact.includes('peace')) { const list = occupied(G, a, b).map(c => [c, kept(G, x, c)]), sides = blocs(G, a, b); for (const [c, stay] of list) { const to = c.was; if (!stay && G.S[to].alive) transferCity(G, c, to); c.was = undefined; } if (list.length) G.cityRev++; endWar(G, ...sides); }
  if (pact.includes('ease')) setTax(G, A.lord === b ? a : b, x.tax); if (pact.includes('raise')) { const t = A.lord === b ? A : B; t.tie = 'protect'; if (burden(t.tax) > burden(TAX.protect)) t.tax = structuredClone(TAX.protect); t.unrest = Math.max(0, t.unrest - 25); remod(G, A.lord === b ? a : b); dress(G); }
  for (const [p, o, s] of [[a, b, give], [b, a, want]]) {
    for (const k of ['gold', 'sci', 'faith']) { G.S[p][k] -= s[k]; G.S[o][k] += s[k]; } if (s.map) { const f = G.fog[p], g = G.fog[o]; for (let i = 0; i < f.length; i++) if (f[i] && !g[i]) g[i] = 1; for (const c of G.cities) if (G.known[p].has(c.id)) G.known[o].add(c.id); G.knownRev[o]++; }
    if (s.pass) { G.S[p].pass.add(o); G.S[p].passEnd[o] = G.tick + x.aterm * SEC; say(G, o, `${G.nations[p].name}의 땅을 ${allyLasts(x.aterm)} 지나갈 수 있습니다`); say(G, p, `${G.nations[o].name}의 군대가 우리 땅을 ${allyLasts(x.aterm)} 지나갑니다`); }
    if (s.city !== null) transferCity(G, G.cities.find(c => c.id === s.city), o); if (s.war !== null) declare(G, p, s.war);
    if (s.sub !== null) { const t = G.S[s.sub], old = structuredClone({ tax: t.tax, unrest: t.unrest }); setFree(G, s.sub); bind(G, o, s.sub, t.was); Object.assign(t, old); t.rel[p] = Math.max(-100, t.rel[p] - 20); } if (s.rid !== null) { setFree(G, s.rid, '독립 인정'); G.S[s.rid].rel[o] = Math.min(100, G.S[s.rid].rel[o] + 30); }
    if (s.part !== null) for (const i of [...G.S[p].ally]) if (i !== o && (s.part < 0 || i === s.part)) { unally(G, p, i, 15); say(G, i, `${G.nations[p].name}에서 동맹을 깼습니다. ${G.nations[o].name}의 요구 때문입니다`); say(G, p, `${G.nations[i].name}: 동맹이 끝났습니다`); }
  }
  if (x.ext !== null) G.deals = G.deals.filter(d => d.id !== x.ext); // 조건을 바꾼 거래가 옛 거래를 대신한다
  if (lasting(x)) { const d = { id: G.nextId++, a, b, give, want, term: x.term, per: x.per, next: G.tick, end: x.term < 0 ? 1e12 : G.tick + x.term * SEC }; G.deals.push(d); pay(G, d); } refresh(G);
  if (pact.includes('route')) { A.trade.add(b); B.trade.add(a); } if (pact.includes('ally')) { const more = A.ally.has(b); A.allyEnd[b] = B.allyEnd[a] = G.tick + x.aterm * SEC; A.warned[b] = B.warned[a] = false; A.ally.add(b); B.ally.add(a); updateFog(G, a); updateFog(G, b); tellAll(G, `${G.nations[a].name}, ${G.nations[b].name} 동맹${more ? ' 연장' : ''}`, a, b); }
  if (pact.includes('free')) setFree(G, A.lord === b ? a : b, '독립 인정'); if (pact.includes('protect')) bind(G, a, b, 'protect'); if (pact.includes('submit')) bind(G, b, a, 'protect'); if (pact.includes('colony')) bind(G, a, b, 'colony'); if (pact.includes('serve')) bind(G, b, a, 'colony');
  const w = (p, s) => s.gold + s.sci + s.faith + (s.pg + s.ps + s.pf) * payments(x) * 0.9 + Object.values(s.res).reduce((t, n) => t + n * 40 * e * span(x.term), 0) + (s.city !== null ? 400 : 0), like = (p, o, v) => { G.S[p].rel[o] = Math.max(-100, Math.min(100, G.S[p].rel[o] + v)); }; // 후하게 줄수록 호감이 오른다
  if (x.ask) { const by = x.ask.by, him = by === a ? b : a; G.S[him].rel[by] = Math.max(G.S[him].rel[by], x.ask.calm); delete G.S[by].cause[him]; } // 협박에 맞선 역제안이 받아들여지면 풀린다
  if (x.threat) { const r = B.rel[a]; like(b, a, -25); if (r >= HOSTILE) B.rel[a] = Math.max(HOSTILE, B.rel[a]); /* 요구를 들어준 것만으로는 적대적이 되지 않는다 */ say(G, a, react(G, x, b, 'yes', '협박에 굴복했습니다. 요구를 들어주겠습니다')); } else { const g = w(a, give), h = w(b, want); like(b, a, 4 + Math.max(-4, Math.min(16, (g - h) / (12 * e)))); like(a, b, 4 + Math.max(-4, Math.min(16, (h - g) / (12 * e)))); for (const [l, u, v] of [[a, b, g - h], [b, a, h - g]]) if (G.S[u].lord === l && v > 0) G.S[u].unrest = Math.max(0, G.S[u].unrest - Math.min(20, v / (8 * e))); say(G, a, react(G, x, b, 'yes', YES[pact.find(k => YES[k])] ?? '좋은 거래입니다. 받아들이겠습니다')); }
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
function setWar(G, a, b) { if (a === b || atWar(G, a, b)) return; for (const [x, y] of [[a, b], [b, a]]) { const s = G.S[x]; s.war.add(y); s.trade.delete(y); s.ally.delete(y); s.since[y] = G.tick; s.prep[y] = G.tick + (G.prepTime ?? PREP) * SEC; s.pass.delete(y); delete s.passEnd[y]; if (s.leave) delete s.leave[y]; s.met.add(y); say(G, x, { k: 'war', o: y, by: a }); } expel(G, a, b); expel(G, b, a); G.S[a].sup = Math.min(G.S[a].sup, 50); G.S[b].sup = Math.max(G.S[b].sup, 70); remod(G, a); remod(G, b); G.offers = G.offers.filter(o => !(o.from === a && o.to === b || o.from === b && o.to === a)); dropDeals(G, d => d.a === a && d.b === b || d.a === b && d.b === a); G.S[b].rel[a] = Math.min(G.S[b].rel[a], -50); G.S[a].rel[b] = Math.min(G.S[a].rel[b], -20); }
export const HOSTILE = -10; // 이보다 낮으면 적대적. 전쟁은 적대적인 사이에서만 선포한다
export const hostile = (G, a, b) => Math.round(Math.min(G.S[a].rel[b] ?? 0, G.S[b].rel[a] ?? 0)) < HOSTILE;
export function warProblem(G, p, o, loose = false) { // loose: 적대적인 사이인지는 따지지 않는다
  const s = G.S[p]; if (atWar(G, p, o)) return '이미 전쟁 중입니다'; if (s.ally.has(o)) return '먼저 동맹을 깨야 합니다'; if (s.lord >= 0) return s.lord === o ? '독립을 선언해야 합니다' : '종주국이 있으면 스스로 전쟁을 시작할 수 없습니다'; if (G.S[o].lord === p) return '속한 국가와는 싸울 수 없습니다';
  if (s.since[o] !== undefined && G.tick - s.since[o] < 90 * SEC) return '평화를 맺은 지 얼마 되지 않았습니다'; return loose || hostile(G, p, o) ? '' : '적대적인 사이에서만 전쟁을 선포할 수 있습니다';
}
export function declare(G, a, b) { // 양쪽의 속한 국가와 지키는 쪽 동맹국이 함께 싸운다
  const name = i => G.nations[i].name, just = (G.S[a].cause[b] ?? 0) > G.tick, lord = G.S[b].lord, off = [a, ...subjectsOf(G, a)], def = new Set([b]); if (lord >= 0) def.add(lord); for (const i of [...def]) { for (const x of G.S[i].ally) def.add(x); for (const x of subjectsOf(G, i)) def.add(x); }
  for (const x of off) for (const y of def) if (!off.includes(y) && !G.S[a].ally.has(y) && G.S[x].lord !== y && G.S[y].lord !== x) { const fresh = !atWar(G, x, y); setWar(G, x, y); if (fresh && x !== a && y !== b) { say(G, x, `⚔ ${name(y)}과의 전쟁에 들어갔습니다`.replace(/([가-힣])과의/, (m, c) => c + ((c.charCodeAt(0) - 44032) % 28 ? '과의' : '와의'))); say(G, y, `⚔ ${name(b)}${y === b ? '' : '을 도와'} ${name(x)} 상대로 전쟁에 들어갔습니다`.replace(/([가-힣])을 도와/, (m, c) => c + ((c.charCodeAt(0) - 44032) % 28 ? '을 도와' : '를 도와'))); } }
  G.nations.forEach((_, i) => { if (i === a || i === b) return; if (G.S[i].met.has(a) && !just) G.S[i].rel[a] = Math.max(-100, G.S[i].rel[a] - 8); if (G.S[i].met.has(a) || G.S[i].met.has(b)) say(G, i, `${name(a)}, ${name(b)} 전쟁 시작`); });
}
// 전쟁을 선포한 뒤 적의 도시로 가는 길을 다른 국가의 국경이 막고 있으면, 그 국가들에 군대 통행을 저절로 부탁한다
export function askWay(G, p, foe) {
  const road = roads(G, p, { id: -1 }), ways = G.cities.filter(c => c.owner === foe && G.known[p].has(c.id)).map(c => road(c.tile)).filter(Boolean).sort((a, b) => a.by.length - b.by.length); if (!ways.length || ways[0].ok) return [];
  for (const o of ways[0].by) { const n = G.nations[o].name, why = G.offers.some(x => x.from === p && x.to === o) ? '이미 보낸 제안의 답을 기다리는 중입니다' : sendOffer(G, p, o, { want: { pass: true }, aterm: 600 }); say(G, p, why ? `${n}의 국경이 길을 막고 있습니다. 통행을 부탁하지 못했습니다: ${why}` : `${n}의 국경이 길을 막고 있어 군대 통행 10분을 부탁했습니다`); } return ways[0].by;
}
export const makePeace = (G, a, b) => endWar(G, [a, ...subjectsOf(G, a)], [b, ...subjectsOf(G, b)]);
function endWar(G, A, B) {
  for (const p of A) for (const q of B) if (atWar(G, p, q)) for (const [x, y] of [[p, q], [q, p]]) { const s = G.S[x]; s.war.delete(y); (s.leave ??= {})[y] = G.tick + LEAVE * SEC; s.since[y] = G.tick; s.rel[y] = Math.max(s.rel[y], -25); say(G, x, { k: 'peace', o: y }); }
}
function dropDeals(G, test, text = '') { const gone = G.deals.filter(test); if (!gone.length) return; G.deals = G.deals.filter(d => !gone.includes(d)); refresh(G); if (text) for (const d of gone) { say(G, d.a, `${G.nations[d.b].name}: ${text}`); say(G, d.b, `${G.nations[d.a].name}: ${text}`); } }

// ---------- 종주국과 속한 국가 ----------
export function bind(G, lord, sub, tie) {
  const s = G.S[sub], up = s.lord === lord; for (const x of subjectsOf(G, sub)) setFree(G, x); makePeace(G, lord, sub); for (const e of [...s.war]) if (!G.S[lord].war.has(e)) makePeace(G, sub, e);
  for (const o of s.ally) G.S[o].ally.delete(sub); s.ally.clear(); Object.assign(s, { lord, tie, unrest: tie === 'colony' ? (up ? 30 : 20) : 0, tax: structuredClone(TAX[tie]) }); say(G, sub, '외교 화면에서 다른 국가에 독립 지원을 요청할 수 있습니다'); refresh(G); for (const e of G.S[lord].war) if (tie === 'colony') setWar(G, sub, e);
  const old = G.nations[sub].name; dress(G); updateFog(G, lord); sayAll(G, `${old}, ${G.nations[lord].name}의 ${TIE[tie]}${tie === 'colony' ? '' : '이'} 됨`);
}
export function setFree(G, sub, how = '') { const s = G.S[sub], l = s.lord; if (l < 0) return; s.was = s.tie; Object.assign(s, { lord: -1, tie: '', unrest: 0, tax: null, vows: [] }); refresh(G); dress(G); if (how) { s.rel[l] = Math.min(100, s.rel[l] + 40); s.since[l] = G.tick; } sayAll(G, `${G.nations[sub].name}, ${G.nations[l].name}에서 독립`); }
export function revoltProblem(G, p) { const s = G.S[p]; if (s.lord < 0) return '종주국이 없습니다'; const need = revoltNeed(G, p); return s.unrest < need ? `독립심이 ${need}을 넘어야 합니다 (지금 ${Math.floor(s.unrest)})` : ''; }
export const revoltNeed = (G, p) => REVOLT[G.S[p].tie] - 8 * Math.min(2, G.S[p].vows?.length ?? 0); // 함께 싸워 줄 국가가 있으면 더 빨리 일어설 수 있다
export function setTax(G, sub, t) { const s = G.S[sub], d = burden(t) - burden(taxOf(s)); s.tax = structuredClone(t); s.rel[s.lord] = Math.max(-100, Math.min(100, s.rel[s.lord] - (d > 0 ? Math.min(25, d * 0.5) : Math.max(-20, d * 0.3)))); s.unrest = Math.max(0, Math.min(100, s.unrest + (d > 0 ? d * 0.12 : d * 0.2))); refresh(G); }
function unally(G, a, b, cold) { G.S[a].ally.delete(b); G.S[b].ally.delete(a); G.S[a].since[b] = G.S[b].since[a] = G.tick; G.S[b].rel[a] = Math.max(-100, G.S[b].rel[a] - cold); }
// 속한 국가의 활동: 독립 운동으로 독립심을 키운다. 다른 국가도 금을 보내 도울 수 있다
export const ACT_WAIT = 60, agitateCost = (G, p) => 25 * (1 + G.S[p].era), stirCost = (G, p) => 60 * (1 + G.S[p].era);
const waiting = (G, p, k) => { const t = Math.ceil(((G.S[p].act?.[k] ?? 0) - G.tick) / SEC); return t > 0 ? `${t}초 뒤에 할 수 있습니다` : ''; };
export function agitateProblem(G, p) { const s = G.S[p]; return s.lord < 0 ? '종주국이 없습니다' : waiting(G, p, 'agitate') || (s.gold < agitateCost(G, p) ? `금 ${agitateCost(G, p)}이 필요합니다` : ''); }
// 독립 지원: 속한 국가이거나 독립 전쟁 중인 국가를 돕는다. 자금은 그 나라 금고로, 의용군은 그 나라 군대로 들어간다
export const masterOf = (G, o) => G.S[o].lord >= 0 ? G.S[o].lord : G.S[o].revolt ?? -1, VOLUNTEERS = 6;
const aidProblem = (G, p, o) => { const l = masterOf(G, o); return l < 0 || l === p || o === p || G.S[p].lord === l || !G.S[o].alive ? '도울 수 없는 국가입니다' : ''; };
export function stirProblem(G, p, o, gold = stirCost(G, p)) { return aidProblem(G, p, o) || waiting(G, p, 'stir' + o) || (gold < stirCost(G, p) / 2 ? `적어도 금 ${stirCost(G, p) / 2}을 보내야 합니다` : G.S[p].gold < gold ? `금 ${n0(gold)}이 필요합니다` : ''); }
export const stirGain = (G, p, gold) => Math.max(4, Math.min(24, Math.round(12 * gold / stirCost(G, p)))); // 보낸 금만큼 독립심이 오른다
export const helpers = (G, p) => G.units.filter(u => u.owner === p && !u.in && fighter(u.kind) && G.tick - u.last > 100);
export function volunteerProblem(G, p, o, kinds) { const why = aidProblem(G, p, o) || waiting(G, p, 'vol' + o); if (why) return why; const l = helpers(G, p); let n = 0; for (const k in kinds) { n += kinds[k]; if (l.filter(u => u.kind === k).length < kinds[k]) return `보낼 수 있는 ${UNITS[k].name} 수가 모자랍니다`; } return !n ? '보낼 유닛을 고르세요' : n > VOLUNTEERS ? `한 번에 ${VOLUNTEERS}기까지 보낼 수 있습니다` : ''; }
export function vowProblem(G, p, o) { const s = G.S[p], l = masterOf(G, o); return aidProblem(G, p, o) || (s.lord >= 0 ? '종주국이 있으면 할 수 없습니다' : s.ally.has(l) ? '그 종주국과 동맹입니다' : !has(G, p, GATE.war) ? `${TECH[GATE.war].name} 기술이 필요합니다` : G.S[o].lord < 0 ? warProblem(G, p, l, true) : ''); }
// 속한 국가가 다른 국가에 독립을 도와 달라고 부탁한다. G.pleas = { id, from, to, at, end }
export const PLEA_WAIT = 120;
export function pleaProblem(G, p, o) {
  const l = masterOf(G, p); if (l < 0) return '종주국이 있는 국가만 부탁할 수 있습니다'; if (o === l) return '종주국에는 부탁할 수 없습니다'; if (G.S[o].lord >= 0) return '종주국이 있는 국가는 도울 수 없습니다'; if (G.S[o].ally.has(l)) return '종주국의 동맹입니다';
  return (G.pleas ?? []).some(x => x.from === p && x.to === o) ? '답을 기다리는 중입니다' : waiting(G, p, 'plea' + o);
}
const answered = (G, p, o) => { G.pleas = (G.pleas ?? []).filter(x => !(x.from === o && x.to === p)); }; // p가 o를 도왔으면 부탁은 끝난다
const n0 = v => Math.round(v).toLocaleString('ko-KR');
function exposed(G, p, o, l, chance) { if (G.rng.next() >= chance) return; G.S[l].rel[p] = Math.max(-100, G.S[l].rel[p] - 25); G.S[l].cause[p] = G.tick + 180 * SEC; say(G, l, `${G.nations[p].name}에서 ${G.nations[o].name}의 독립 운동을 몰래 도운 것이 드러났습니다`); say(G, p, react(G, null, l, 'no', '우리 땅의 독립 운동을 도운 것을 알고 있습니다')); }
function campOf(G, o, kind) { const c = G.cities.find(c => c.owner === o && c.capital) ?? G.cities.find(c => c.owner === o); return c ? beside(G, o, kind, c.tile) : -1; } // 의용군이 들어갈 칸: 수도 옆
export const canRestore = (G, p, c) => c.owner === p && c.home !== p && !G.S[c.home].alive && !G.S[c.home].quit && !(G.bots && !G.bots.has(c.home)) && G.S[p].lord < 0 && has(G, p, GATE.colony) && citiesOf(G, p).length > 1;

export function diplomacyCommand(G, p, cmd, other) {
  const s = G.S[p], o = cmd.to; if (cmd.t === 'answer') return answer(G, p, cmd.id, !!cmd.yes); if (cmd.t === 'quitdeal') return quitDeal(G, p, cmd.id);
  if (cmd.t === 'independ') { const why = revoltProblem(G, p); if (why) return why; const l = s.lord, vows = s.vows ?? []; setFree(G, p); setWar(G, p, l); s.revolt = l; s.rise = 180; remod(G, p); s.cause[l] = G.tick + 600 * SEC; tellAll(G, `${G.nations[p].name}: 독립 전쟁 시작`, p, l);
    for (const v of vows) { if (!G.S[v].alive || v === l) continue; const why = G.S[v].lord >= 0 ? '종주국이 생겼습니다' : warProblem(G, v, l, true); if (why) { if (!atWar(G, v, l)) { say(G, p, `${G.nations[v].name}: 함께 싸우기로 한 약속을 지키지 못했습니다`); say(G, v, `${G.nations[p].name}의 독립 전쟁에 함께하지 못했습니다. ${why}`); } continue; } G.S[v].cause[l] = G.tick + 60 * SEC; declare(G, v, l); say(G, p, react(G, null, v, 'yes', '약속대로 함께 싸우겠습니다')); } return ''; }
  if (cmd.t === 'agitate') { const why = agitateProblem(G, p); if (why) return why; const l = s.lord; s.gold -= agitateCost(G, p); (s.act ??= {}).agitate = G.tick + ACT_WAIT * SEC; s.unrest = Math.min(100, s.unrest + 10); G.S[l].rel[p] = Math.max(-100, G.S[l].rel[p] - 6); say(G, l, `${G.nations[p].name}에서 독립 운동이 벌어졌습니다`); say(G, p, `독립 운동을 벌였습니다. 독립심 ${Math.floor(s.unrest)}`); return ''; }
  if (cmd.t === 'restore') {
    const c = G.cities.find(x => x.id === cmd.city); if (!c || !canRestore(G, p, c)) return '멸망한 AI 국가의 도시에만 할 수 있습니다'; const h = c.home, H = G.S[h]; H.alive = true; H.met.add(p); s.met.add(h); H.gold = 80 + s.era * 60; H.research = null; H.lord = -1;
    transferCity(G, c, h); c.hp = cityMax(c); const kind = Object.keys(UNITS).filter(k => UNITS[k].str && !UNITS[k].dom && !UNITS[k].res && k !== 'scout' && !UNITS[k].siege && has(G, h, UNITS[k].tech)).sort((a, b) => UNITS[b].str - UNITS[a].str)[0]; for (let i = 0; i < 2; i++) { addUnit(G, kind, h, beside(G, h, kind, c.tile)); indexUnits(G); } bind(G, p, h, 'colony'); updateFog(G, h); return '';
  }
  if (!other(o)) return '만난 적 있는 국가에만 할 수 있습니다';
  switch (cmd.t) {
    case 'offer': { const old = G.offers.find(x => x.id === cmd.re && x.from === o && x.to === p); return sendOffer(G, p, o, cmd, old ? old.turn + 1 : 0); }
    case 'trade': case 'peace': { const k = cmd.t === 'trade' ? 'route' : 'peace', back = G.offers.find(x => x.from === o && x.to === p && waitsFor(x, p) && x.pact.every(q => q === k) && x.pact.includes(k) && emptySide(x.want)); return back ? answer(G, p, back.id, true) : sendOffer(G, p, o, { pact: [k] }); }
    case 'plead': { const why = pleaProblem(G, p, o); if (why) return why; const l = masterOf(G, p); (G.pleas ??= []).push({ id: G.nextId++, from: p, to: o, at: G.tick, end: G.tick + 60 * SEC }); (s.act ??= {})['plea' + o] = G.tick + PLEA_WAIT * SEC; say(G, o, `${G.nations[p].name}에서 독립을 도와 달라고 부탁했습니다`);
      if (G.rng.next() < 0.25) { G.S[l].rel[p] = Math.max(-100, G.S[l].rel[p] - 12); say(G, l, `${G.nations[p].name}에서 ${G.nations[o].name}에 몰래 독립 지원을 부탁한 것이 드러났습니다`); say(G, p, '독립 지원을 부탁한 것을 종주국이 알아챘습니다'); } return ''; }
    case 'pleano': { if (!(G.pleas ?? []).some(x => x.from === o && x.to === p)) return '이미 끝난 부탁입니다'; answered(G, p, o); say(G, o, react(G, null, p, 'sorry', '사정은 안타깝지만 지금은 도울 수 없습니다')); return ''; }
    case 'war': { const why = warProblem(G, p, o); if (why) return why; declare(G, p, o); if (!G.bots?.has(p)) askWay(G, p, o); return ''; }
    case 'breakally': if (!s.ally.has(o)) return '동맹이 아닙니다'; unally(G, p, o, 40); say(G, o, `${G.nations[p].name}에서 동맹을 깼습니다`); say(G, p, react(G, null, o, 'no', '동맹을 깨다니, 잊지 않겠습니다')); return '';
    case 'release': if (G.S[o].lord !== p) return '우리에게 속한 국가가 아닙니다'; setFree(G, o, '독립 인정'); say(G, p, react(G, null, o, 'yes', '독립을 인정해 주어 고맙습니다')); return '';
    case 'colonize': { const t = G.S[o]; if (t.lord !== p || t.tie !== 'protect') return '우리 보호국만 식민지로 만들 수 있습니다'; if (!has(G, p, GATE.colony)) return `${TECH[GATE.colony].name} 기술이 필요합니다`; if (army(G, p) < army(G, o) * 2) return '군사력이 두 배는 되어야 합니다'; t.rel[p] = Math.max(-100, t.rel[p] - 40); bind(G, p, o, 'colony'); return ''; }
    case 'tax': { const t = G.S[o], x = cleanTax(cmd.tax); if (t.lord !== p) return '우리에게 속한 국가가 아닙니다'; const why = taxProblem(G, o, x) || waiting(G, p, 'tax' + o); if (why) return why; const d = burden(x) - burden(taxOf(t)); if (JSON.stringify(x) === JSON.stringify(cleanTax(taxOf(t)))) return '지금과 같은 조공입니다'; (s.act ??= {})['tax' + o] = G.tick + 20 * SEC; setTax(G, o, x); say(G, o, `${G.nations[p].name}에서 조공을 바꿨습니다: ${taxText(x)}`); say(G, p, react(G, null, o, d <= 0 ? 'yes' : 'no', d <= 0 ? '조공을 낮춰 주어 고맙습니다' : '조공이 너무 무겁습니다. 백성들이 가만있지 않을 것입니다')); return ''; }
    case 'stir': { const gold = cmd.gold === undefined ? stirCost(G, p) : int(cmd.gold, 1e6), why = stirProblem(G, p, o, gold); if (why) return why; answered(G, p, o); const t = G.S[o], l = masterOf(G, o), up = stirGain(G, p, gold); s.gold -= gold; t.gold += gold; (s.act ??= {})['stir' + o] = G.tick + ACT_WAIT * SEC; if (t.lord >= 0) t.unrest = Math.min(100, t.unrest + up); t.rel[p] = Math.min(100, t.rel[p] + 8); say(G, o, `${G.nations[p].name}에서 독립 자금 ${n0(gold)}을 보냈습니다`); say(G, p, react(G, null, o, 'yes', '도움에 감사합니다. 독립의 날이 가까워졌습니다')); exposed(G, p, o, l, 0.4); return ''; }
    case 'volunteer': { // 의용군: 우리 유닛을 그 나라에 넘겨준다
      const kinds = {}; for (const k in cmd.kinds ?? {}) if (Object.hasOwn(UNITS, k)) { const n = int(cmd.kinds[k], 99); if (n) kinds[k] = n; } const why = volunteerProblem(G, p, o, kinds); if (why) return why; const home = G.cities.find(c => c.owner === o); if (!home) return '보낼 곳이 없습니다'; answered(G, p, o); const t = G.S[o], l = masterOf(G, o); let n = 0;
      for (const k in kinds) for (const u of helpers(G, p).filter(u => u.kind === k).sort((a, b) => distance(G.map, a.tile, home.tile) - distance(G.map, b.tile, home.tile)).slice(0, kinds[k])) { G.units.splice(G.units.indexOf(u), 1); const v = addUnit(G, k, o, campOf(G, o, k)); v.hp = u.hp; n++; }
      indexUnits(G); updateFog(G, p); updateFog(G, o); (s.act ??= {})['vol' + o] = G.tick + ACT_WAIT * SEC; if (t.lord >= 0) t.unrest = Math.min(100, t.unrest + n * 3); t.rel[p] = Math.min(100, t.rel[p] + 4 * n); const list = Object.entries(kinds).map(([k, n]) => `${UNITS[k].name} ${n}기`).join(', '); say(G, o, `${G.nations[p].name}에서 의용군을 보냈습니다: ${list}`); say(G, p, react(G, null, o, 'yes', '의용군과 함께 싸우겠습니다')); exposed(G, p, o, l, 0.6); return ''; }
    case 'vow': { // 독립 전쟁이 나면 함께 싸우겠다는 약속. 이미 전쟁 중이면 바로 참전한다
      const t = G.S[o], l = masterOf(G, o), on = t.vows?.includes(p); if (on) { t.vows = t.vows.filter(i => i !== p); t.rel[p] = Math.max(-100, t.rel[p] - 15); say(G, o, `${G.nations[p].name}에서 함께 싸우겠다는 약속을 거두었습니다`); return ''; } const why = vowProblem(G, p, o); if (why) return why; answered(G, p, o); t.rel[p] = Math.min(100, t.rel[p] + 20);
      if (t.lord < 0) { declare(G, p, l); say(G, o, react(G, null, p, 'yes', '독립 전쟁에 함께하겠습니다')); return ''; } (t.vows ??= []).push(p); t.unrest = Math.min(100, t.unrest + 6); say(G, o, react(G, null, p, 'yes', '독립을 선언하면 바로 함께 싸우겠습니다')); say(G, p, `${G.nations[o].name}의 독립 전쟁이 시작되면 우리도 함께 싸웁니다`); return ''; }
  }
  return '잘못된 명령입니다';
}
function passTick(G) { // 약속한 통행 기한이 끝나면 국경을 다시 닫는다
  G.S.forEach((s, p) => { for (const k in s.passEnd) { const o = +k, left = s.passEnd[k] - G.tick; if (left <= 0 || !G.S[o].alive) { delete s.passEnd[k]; s.pass.delete(o); if (G.S[o].alive) { say(G, o, `${G.nations[p].name}: 군대 통행 기한이 끝났습니다`); say(G, p, `${G.nations[o].name}: 군대 통행 기한이 끝났습니다`); } } else if (left <= 60 * SEC && left > 59 * SEC) say(G, o, `${G.nations[p].name}: 군대 통행이 1분 뒤에 끝납니다. 외교 화면에서 늘릴 수 있습니다`); } });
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
  if (G.pleas?.length) for (const x of G.pleas.slice()) if (G.tick >= x.end || !G.S[x.from].alive || !G.S[x.to].alive || masterOf(G, x.from) < 0) { G.pleas = G.pleas.filter(q => q !== x); if (G.tick >= x.end && G.S[x.from].alive) say(G, x.from, react(G, null, x.to, 'sorry', '독립을 도와 달라는 부탁에 답하지 않았습니다')); }
  allyTick(G); passTick(G); dropDeals(G, d => !G.S[d.a].alive || !G.S[d.b].alive); dropDeals(G, d => G.tick >= d.end, '거래 기간이 끝났습니다'); for (const d of G.deals.slice()) { if (G.tick >= d.next) pay(G, d); if (d.term >= 300 && !d.warned && d.end - G.tick < 40 * SEC) { d.warned = true; for (const [x, y] of [[d.a, d.b], [d.b, d.a]]) say(G, x, `${G.nations[y].name}와의 거래가 곧 끝납니다. 외교 화면에서 연장할 수 있습니다`.replace(/([가-힣])와의/, (m, c) => c + ((c.charCodeAt(0) - 44032) % 28 ? '과의' : '와의'))); } }
  if (G.tick % (5 * SEC) === 0 && G.S.some(s => s.tax && Object.keys(s.tax.res).length)) refresh(G);
  if (G.tick % (5 * SEC) === 0 && G.deals.length) { const c = G.S.map((_, i) => null), over = (p, res) => { c[p] ??= countRes(G, p); return Object.keys(res).some(k => (c[p][k] ?? 0) < exported(G, p, k)); }; dropDeals(G, d => over(d.a, d.give.res) || over(d.b, d.want.res), '줄 자원이 없어져 거래가 끊겼습니다'); }
  G.S.forEach((s, p) => {
    if (!s.alive) return; if (s.rise && !--s.rise) remod(G, p); if (s.revolt >= 0 && !atWar(G, p, s.revolt)) s.revolt = -1; if (s.lord < 0) return; if (!G.S[s.lord].alive) { setFree(G, p); return; }
    if (s.vows?.length) s.vows = s.vows.filter(v => G.S[v].alive && !G.S[v].ally.has(s.lord) && G.S[v].lord < 0);
    const grow = (0.01 + 0.00028 * burden(taxOf(s)) ** 1.5) * (s.rel[s.lord] < 0 ? 1.4 : 1) * (army(G, p) > army(G, s.lord) * 0.5 ? 1.5 : 1) - (s.r >= 0 && s.r === G.S[s.lord].r ? 0.02 : 0), was = s.unrest; s.unrest = Math.max(0, Math.min(100, s.unrest + grow * G.speed)); const need = revoltNeed(G, p); if (was < need && s.unrest >= need) { say(G, p, '이제 독립을 선언할 수 있습니다'); say(G, s.lord, `${G.nations[p].name}의 독립심이 커졌습니다`); }
  });
}

// ---------- AI의 셈: 이 제안이 얼마나 이득인지 금으로 따진다 ----------
const span = term => ((term < 0 ? 480 : term) / 300) ** 0.9; // 오래 빌려줄수록 값지다
const era1 = (G, p) => 1 + G.S[p].era, sum = y => y[0] + y[1] + y[2];
const fighting = (G, p) => G.S[p].war.size > 0;
function passCost(G, p, o, t) { // 우리 땅을 열어 주는 부담. 사이가 나쁘거나, 우리 편을 치러 가는 군대라면 거의 거절한다
  const s = G.S[p], r = s.rel[o]; if (r < -15 || [...G.S[o].war].some(w => s.ally.has(w) || s.lord === w || G.S[w].lord === p)) return 400; const pal = [...G.S[o].war].some(w => s.rel[w] >= 40 && s.rel[w] > r); return (r >= 45 ? 5 : 45 - r * 0.6) * (t / 600) ** 0.6 + (pal ? 120 : 0);
}
function sideValue(G, p, o, s, get, x) { // p가 받으면 get
  const e = era1(G, p); let v = s.gold + s.sci * 1.2 + s.faith * 0.8 + (s.pg + s.ps * 1.2 + s.pf * 0.8) * payments(x) * 0.88; if (s.map) v += 20 * e; if (s.pass) v += get ? (fighting(G, p) ? 60 : 15) * e : passCost(G, p, o, x.aterm ?? 600) * e; if (s.war !== null) v += (get ? (atWar(G, p, s.war) ? 220 : 40) : 160 + Math.max(-60, 200 * (army(G, s.war) / (army(G, p) + 8) - 0.7))) * e;
  if (s.city !== null) { const c = G.cities.find(c => c.id === s.city); v += c ? (get ? 260 : 900) * e + c.pop * 40 * e : 0; }
  if (s.sub !== null) v += get ? 320 * e : 520 * e * (1 - G.S[s.sub].unrest / 180); if (s.rid !== null) v += get ? 40 * e : 380 * e * (1 - G.S[s.rid].unrest / 130); if (s.part !== null) for (const i of G.S[get ? o : p].ally) if (i !== (get ? p : o) && (s.part < 0 || s.part === i)) v += get ? 50 * e : (110 + Math.max(0, G.S[p].rel[i]) * 2) * e;
  for (const k in s.res) { const r = resInfo(k), one = sum(r.yield) * 22 * (0.6 + e * 0.4), war = Object.values(UNITS).some(u => u.res === k && has(G, p, u.tech)); v += one * s.res[k] * (get ? 1.3 : 1) * span(x.term) + (war && (get ? !hasAny(G, p, k) : spare(G, p, k) - s.res[k] < 1) ? 70 * e : 0); } return v;
}
const hasAny = (G, p, k) => (countRes(G, p)[k] ?? 0) + (G.S[p].imp[k] ?? 0) > 0;
const perMin = (G, i) => Math.max(0, (G.S[i].inc?.gold ?? 0) * 60);
// 협박한 쪽 p가 처음 요구한 것의 값. 돈으로 때우려는 역제안은 이 값과 견준다
export function askWorth(G, p, o, ask) {
  const e = era1(G, p), t = G.S[o]; let v = sideValue(G, p, o, ask.want, true, { term: 0, per: 60 }); if (ask.pact.includes('protect') || ask.pact.includes('colony')) { const colony = ask.pact.includes('colony'), tax = TAX[colony ? 'colony' : 'protect']; v += perMin(G, o) * 10 * tax.gold / 100 + (t.inc?.sci ?? 0) * 600 * tax.sci / 100 + (colony ? 420 : 260) * e; } return v;
}
// 두 나라가 정말 부딪히면 어느 쪽이 센지. 동맹의 힘을 보태고, 이미 다른 전쟁에 묶인 힘은 덜어 낸다
export function muscle(G, p, o) {
  const force = (i, foe) => (army(G, i) + [...G.S[i].ally].filter(a => a !== foe && G.S[a].alive).reduce((n, a) => n + army(G, a) * 0.5, 0) + (G.S[i].lord >= 0 && G.S[i].lord !== foe ? army(G, G.S[i].lord) * 0.6 : 0)) * (foesOf(G, i).some(f => f !== foe) ? 0.7 : 1); return (force(p, o) + 5) / (force(o, p) + 8);
}
export function judge(G, p, x) { // p: 제안을 받은 쪽
  const o = x.from, s = G.S[p], e = era1(G, p), rel = s.rel[o], P = k => x.pact.includes(k), ratio = (army(G, o) + 5) / (army(G, p) + 8), war = atWar(G, p, o), t = (G.tick - (s.since[o] ?? 0)) / SEC; let v = sideValue(G, p, o, x.give, true, x) - sideValue(G, p, o, x.want, false, x); const paid = Math.max(0, sideValue(G, p, o, x.give, true, x)); // 친하다고 거저 주지는 않는다. 받는 값의 15%까지만 깎아 주고, 사이가 나쁘면 값을 더 부른다
  v += rel >= 0 ? Math.min(rel * 0.35 * e, paid * 0.15 + 4 * e) : Math.max(-30, rel) * 0.5 * e; if (x.give.pg > 0 && x.give.pg * 60 / x.per > perMin(G, o) * 0.8 + G.S[o].gold / Math.max(1, x.term > 0 ? x.term / 60 : 8)) v -= x.give.pg * payments(x) * 0.5; /* 갚지 못할 약속은 깎아서 본다 */ if (!x.threat && !war && (hostile(G, p, o) || rivalOf(G, p) === o)) v -= sideValue(G, p, o, x.want, false, x) * 0.4; // 우리를 노리는 나라를 키워 주지 않는다
  if (x.ask?.by === p) { const power = muscle(G, p, o), share = Math.max(0.5, Math.min(1, 0.5 + (power - 1.2) * 0.22)) * (foesOf(G, p).length ? 0.75 : 1); v -= Math.max(30 * e, askWorth(G, p, o, x.ask) * share); } // 힘이 셀수록 처음 요구에 가까운 값을 받아야 물러난다
  if (P('ease') || P('raise')) { const u = s.lord === o ? null : G.S[o].unrest; if (P('ease')) { const t = u === null ? s : G.S[o], cut = x.tax ? burden(taxOf(t)) - burden(x.tax) : 0; v += u === null ? cut * 4 * e : e * (-1.7 * cut + 90 * u / REVOLT[t.tie] + Math.max(0, rel - 15)); } if (P('raise')) v += u === null ? 250 * e : e * (-210 + 240 * u / 70 + Math.max(0, rel - 15)); }
  if (P('peace')) for (const c of occupied(G, p, o)) { const ours = c.was === p || G.S[c.was].lord === p, w = (200 + c.pop * 12) * e; v += !kept(G, x, c) ? ours ? w : -w * 0.8 : ours ? -w * 0.45 : w * 0.45; } // 점령지를 돌려받는지, 내주는지
  if (P('peace')) v += t < 150 ? -300 * e : (ratio > 0.8 ? 70 * e * Math.min(3, ratio) : 90 * e * (Math.min(1.6, t / 380) - 1)) + (s.sup < 40 ? (40 - s.sup) * 3 * e : 0); if (P('route')) v += rel < -15 ? -400 * e : 45 * e; const bell = alarm(G, p), joint = sameAlarm(G, p, o), bond = P('ally') && commonFoe(G, p, o) ? joint ? 60 : 25 : 0; if (rivalOf(G, p) === o && !war && !x.threat) v -= (bell ? 500 : 60) * e; if (P('peace') && bell) v += joint ? 450 * e : bell.i === o && ratio < 6 ? -700 * e : 0; if (bell && x.want.war === bell.i && !s.war.has(bell.i)) v += 260 * e; /* 승리가 눈앞인 국가를 막는 일이면 다툼을 멈추고 함께 싸운다 */ // 함께 맞설 상대가 있으면 동맹을 더 쉽게 맺고, 너무 앞서가는 국가와는 거래를 꺼린다
  if (P('ally')) v += rel < (x.aterm > 600 ? 55 : 35) - bond ? -500 * e : (rel + bond - 40) * 5 * e + (ratio > 0.6 ? 40 * e : -40 * e);
  const yield_ = colony => { const danger = war || [...s.war].some(w => army(G, w) > army(G, p) * 1.4); return (ratio > 2.2 && (danger || x.threat) ? 160 * (ratio - 2.2) : ratio > 4 && rel > 20 ? -100 : -1200) * e - (colony ? 420 * e : 0); };
  if (P('protect')) v += yield_(false); if (P('colony')) v += s.lord === o ? -300 * e : yield_(true); if (P('submit')) v += 200 * e; if (P('serve')) v += 320 * e; if (P('free')) v += s.lord === o ? 400 * e : -420 * e * (1 - G.S[o].unrest / 140);
  if (x.threat) { const m = muscle(G, o, p), far = !bordering(G, p, o) && !G.units.some(u => u.owner === o && UNITS[u.kind].hold); v += m > 1.4 ? Math.min(3, m - 1.4) * 110 * e * (far ? 0.4 : 1) : -200 * e; } return v; // 동맹까지 셈하고, 쳐들어올 길이 없는 나라의 협박은 덜 무서워한다
}
// 동맹의 평화에 동의할지: 우리 도시를 잃은 채로는 거절하고, 크게 이기고 있으면 조금 더 싸우려 한다
export function agrees(G, p, x) {
  const [A, B] = blocs(G, x.from, x.to), foe = A.includes(p) ? B : A, bell = alarm(G, p); if (bell && foe.includes(bell.i) && army(G, bell.i) < army(G, p) * 6) return false; const own = [p, ...subjectsOf(G, p)], list = occupied(G, x.from, x.to); if (list.some(c => own.includes(c.was) && kept(G, x, c))) return false;
  const gains = list.filter(c => own.includes(c.owner) && !kept(G, x, c)).length, long = Math.max(0, ...foe.filter(f => atWar(G, p, f)).map(f => (G.tick - (G.S[p].since[f] ?? 0)) / SEC)); return !(gains && army(G, p) > foe.reduce((n, f) => n + army(G, f), 0) * 1.5 && long < 240);
}
export const FLIP = { protect: 'submit', submit: 'protect', colony: 'serve', serve: 'colony', cede: 'yield', yield: 'cede' };
export function counterOf(G, p, x, v) { // 모자란 만큼 금을 더 달라고 하거나, 줄 금을 깎는다
  if (x.pact.includes('ease') && x.pact.length === 1 && G.S[x.from].lord === p && x.tax && x.turn < 2 && emptySide(x.want)) { const now = taxOf(G.S[x.from]), tax = { res: {} }; for (const k in TAX_KIND) tax[k] = Math.round((now[k] + x.tax[k]) / 10) * 5; for (const k in now.res) { const n = Math.ceil((now.res[k] + (x.tax.res[k] ?? 0)) / 2); if (n) tax.res[k] = n; } const y = { ...x, tax }; if (burden(tax) < burden(now) && judge(G, p, y) >= 0) return { term: x.term, per: x.per, aterm: x.aterm, ext: null, give: cleanSide(x.want), want: cleanSide(x.give), pact: ['ease'], tax }; } // 반쯤 낮추자고 한다
  if (x.turn > 2 || v < -260 * era1(G, p) || x.threat && !x.want.gold) return null; const give = structuredClone(x.want), want = structuredClone(x.give); let { term, per } = x, miss = Math.ceil(-v * 1.08 / 5) * 5; const cut = Math.min(give.gold, miss); give.gold -= cut; miss -= cut; if (miss > 0) { if (x.threat) return null; const g = Math.min(miss, Math.floor((G.S[x.from].gold - want.gold) / 5) * 5); if (g > 0) { want.gold += g; miss -= g; } }
  if (miss > 5) { if (!has(G, p, GATE.pg) || miss / 4.4 > 40 * era1(G, p)) return null; if (!term) { term = 300; per = 60; } const each = Math.ceil(miss / (payments({ term, per }) * 0.88) / 5) * 5; if (each + want.gold + want.pg > G.S[x.from].gold) return null; want.pg += each; } const d = { term, per, aterm: x.aterm, ext: x.ext, give, want, tax: x.tax, pact: x.pact.map(k => FLIP[k] ?? k) }; return x.threat && x.pact.length || (emptySide(give) && emptySide(want) && !d.pact.length) ? null : d;
}
const ONCE = { gold: 0, sci: 0, faith: 0, map: false, pass: false, war: null, city: null, sub: null, rid: null, part: null };
export const dealValue = (G, p, d) => { const a = d.a === p, o = a ? d.b : d.a, x = { term: d.term, per: d.per }; return sideValue(G, p, o, { ...(a ? d.want : d.give), ...ONCE }, true, x) - sideValue(G, p, o, { ...(a ? d.give : d.want), ...ONCE }, false, x); }; // 계속되는 거래가 지금도 이득인지
