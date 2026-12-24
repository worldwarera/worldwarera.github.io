// 수치와 자원이 하는 일을 설명하는 화면. ui.js와 같은 규칙으로 HTML 글만 만든다
import { CULTURE_GOAL, FOUND_FAITH, UNITS, BUILDINGS, ERAS } from './data.js';
import { RATE, has, hasResource, citiesOf, popCap, upkeep, cityKeep } from './sim.js';
import { RESOURCES } from './mapgen.js';
import { countRes } from './diplomacy.js';
import { icon, n0 } from './ui.js';

export const perMin = G => RATE * G.speed * 60; // 땅과 건물의 수치 1이 1분에 버는 양
export const STAT = {
  food: { name: '식량', short: '모이면 인구가 늘어납니다', does: ['다 모이면 그 도시의 <b>인구가 1 늘어납니다</b>. 인구가 늘면 더 많은 땅에서 일해 생산과 금이 늘고, 과학, 금, 문화도 조금씩 더 나옵니다.', '인구가 3명, 9명이 되면 도시의 <b>땅이 넓어지고</b>, 도시 방어도 강해집니다.', '0보다 작으면 인구가 줄어듭니다. 도시마다 따로 모으고 다른 도시와 나누지 않습니다.'], more: '초원, 밀, 소, 물고기가 있는 땅과 곡물 창고. 인구가 최대라면 수도교, 병원' },
  prod: { name: '생산', short: '높을수록 유닛과 건물이 빨리 나옵니다', does: ['그 도시가 <b>유닛과 건물을 만드는 속도</b>입니다. 생산이 두 배면 시간이 절반으로 줄어듭니다.', '과학 승리에 필요한 우주 계획도 생산으로 만듭니다.', '모아 두거나 다른 도시로 옮길 수 없습니다.'], more: '언덕, 숲, 돌, 철, 석탄이 있는 땅과 채석장, 작업장, 공장' },
  gold: { name: '금', short: '바로 완성, 개량, 거래, 유지비에 씁니다', does: ['만들던 것을 <b>바로 완성</b>하고, 옛 유닛을 <b>개량</b>하고, 정책을 바꾸고, 다른 국가와 거래합니다.', '도시와 유닛의 <b>유지비</b>가 1분마다 빠져나갑니다. 이른 시대의 유닛은 유지비가 적습니다. 금이 바닥나면 유닛이 하나씩 흩어집니다.'], more: '바닷가, 금광, 보석이 있는 땅과 시장, 은행, 교역로' },
  sci: { name: '과학', short: '모이면 연구하는 기술이 완성됩니다', does: ['고른 기술의 값만큼 모이면 <b>기술이 완성</b>되고 그만큼 줄어듭니다. 기술은 새 유닛, 건물, 정치 제도를 엽니다.', '시대마다 기술 4개를 끝내면 <b>다음 시대</b>로 갑니다. 현대 기술도 4개를 끝내면 과학 승리에 도전합니다.'], more: '인구, 도서관, 대학, 연구소, 교역로' },
  cul: { name: '문화', short: '많이 모으면 문화로 이깁니다', does: [`${CULTURE_GOAL.toLocaleString('ko-KR')}을 모으고 다른 모든 국가보다 15% 앞서면 <b>문화 승리</b>입니다. 쓰는 곳 없이 계속 쌓이고, 점수도 올립니다.`], more: '기념비, 신전, 대성당, 극장, 박물관' },
  faith: { name: '신앙', short: '종교를 만들고 선교사를 부르는 데 씁니다', does: [`${FOUND_FAITH}을 모으면 <b>종교를 만들</b> 수 있습니다. 그 뒤에는 선교사 부르기, 교리 더하기, 축제에 씁니다.`, '우리 종교를 많은 나라가 믿으면 <b>종교 승리</b>입니다.'], more: '성소, 신전, 수도원, 대성당' },
};
const KEYS = ['food', 'prod', 'gold'], usersOf = key => Object.values(UNITS).filter(u => u.res === key).map(u => u.name);
export const yieldText = (G, y) => y.map((v, i) => v ? `${STAT[KEYS[i]].name} +${n0(v * perMin(G))}` : '').filter(Boolean).join(', ');
export const resBenefit = (G, r) => `1분마다 ${yieldText(G, r.yield)}${usersOf(r.key).length ? `. ${usersOf(r.key).join(', ')}을 만드는 데 필요`.replace(/([가-힣])을 만/, (m, c) => c + ((c.charCodeAt(0) - 44032) % 28 ? '을 만' : '를 만')) : ''}`;
// 건물의 효과를 화면의 다른 수치와 똑같이 1분 단위로 적는다
export function buildText(d, k) {
  const add = Object.keys(STAT).flatMap(q => [d[q] ? `${STAT[q].name} +${n0(d[q] * k)}/분` : '', d[q + 'P'] ? `${STAT[q].name} +${d[q + 'P']}%` : '']).filter(Boolean); if (d.cap) add.unshift(`최대 인구 +${d.cap}`); if (d.sea) add.push(`바다 칸마다 식량과 금 +${n0(d.sea * k)}/분`); return [...add, ...(add.length && !d.sea ? [] : [d.text])].join(', ');
}
export function moneyHtml(G, me) { // 금이 어디서 들어오고 어디로 나가는지
  const s = G.S[me], k = perMin(G), cs = citiesOf(G, me), town = cs.reduce((n, c) => n + (c.y?.gold ?? 0), 0) * k, pop = cs.reduce((n, c) => n + cityKeep(c).pop, 0) * k, b = cs.reduce((n, c) => n + cityKeep(c).b, 0) * k, army = upkeep(G, me) * k, net = s.inc.gold * 60, rest = net - s.gpm - town + pop + b + army, row = (t, v, small = '') => `<tr><td>${t}${small ? ` <small>${small}</small>` : ''}</td><td class="${v < 0 ? 'lose' : 'good'}">${Math.abs(v) < 0.5 ? '' : v < 0 ? '−' : '+'}${n0(Math.abs(v))}</td></tr>`;
  return `<h3>금 살림 <small>1분마다</small></h3><table class="tbl money">${row(`도시 ${cs.length}곳에서 버는 금`, town)}${Math.abs(rest) >= 1 ? row('교역로, 종교, 조공', rest) : ''}${s.gpm ? row('다른 국가와의 거래', s.gpm) : ''}${row('도시 기본 유지비', -pop, '인구가 많을수록 늘어남')}${row('건물 유지비', -b, '한 도시에 많이 지을수록 빠르게 늘어남. 수도는 면제')}${row('유닛 유지비', -army, '비싼 유닛일수록 많이 듦. 수도에 머물면 면제')}<tr class="sum"><td><b>남는 금</b></td><td class="${net < 0 ? 'lose' : 'good'}"><b>${net < 0 ? '−' : '+'}${n0(Math.abs(net))}</b></td></tr></table>`;
}
export function guideHtml(G, me) {
  const s = G.S[me], k = perMin(G), cs = citiesOf(G, me), own = countRes(G, me), sum = q => cs.reduce((n, c) => n + (c.y?.[q] ?? 0), 0) * k, full = cs.filter(c => c.pop >= popCap(c)).length;
  const now = { food: `모든 도시를 합쳐 1분마다 ${n0(sum('food'))}${full ? `. 인구가 최대인 도시 ${full}곳` : ''}`, prod: `모든 도시를 합쳐 1분마다 ${n0(sum('prod'))}`, ...Object.fromEntries(['gold', 'sci', 'cul', 'faith'].map(q => [q, `지금 ${n0(Math.floor(s[q]))}, 1분마다 ${s.inc[q] < 0 ? '−' : '+'}${n0(Math.abs(s.inc[q] * 60))}`])) };
  return `<p class="lead">식량과 생산은 도시마다 따로 쓰고, 금, 과학, 문화, 신앙은 나라 전체가 함께 모읍니다.</p><div class="guide">${Object.entries(STAT).map(([q, d]) => `<section><h3>${icon(q)} ${d.name}</h3><small>${now[q]}</small>${d.does.map(t => `<p>${t}</p>`).join('')}<p class="lead">늘리는 방법: ${d.more}</p></section>`).join('')}</div>
  ${moneyHtml(G, me)}
  <h3>자원은 어디에 쓰나요?</h3><p>자원 그림이 있는 땅이 <b>우리 영토 안</b>에 들어오면 두 가지가 좋아집니다. 첫째, 그 땅에서 일하는 인구가 표의 양을 더 벌어 옵니다. 둘째, <b>말, 철, 석탄, 석유</b>가 있으면 특별한 유닛을 만들 수 있습니다. 하나만 있어도 몇 기든 만들고, 써도 줄어들지 않습니다.</p><p>남는 자원은 협상에서 빌려주고 금을 받을 수 있고, 없는 자원은 빌려 올 수 있습니다.</p>
  <div class="wide"><table class="tbl"><tr><th>자원</th><th>1분마다 더 버는 양</th><th>만들 수 있는 유닛</th><th>우리 땅</th><th></th></tr>${RESOURCES.filter(Boolean).map(r => { const lock = r.era > s.era, us = usersOf(r.key), lent = (s.imp[r.key] ?? 0) > 0; return `<tr class="${lock ? 'dim' : ''}"><td>${r.icon} ${r.name}</td><td>${yieldText(G, r.yield)}</td><td>${us.length ? us.join(', ') : '–'}</td><td>${lock ? `${ERAS[r.era]} 시대부터 보임` : `${own[r.key] ?? 0}개${lent ? `, 빌려 온 것 ${s.imp[r.key]}개` : ''}`}</td><td>${lock || hasResource(G, me, r.key) ? '' : `<button data-ui="find:${r.key}">찾기</button>`}</td></tr>`; }).join('')}</table></div>`;
}
