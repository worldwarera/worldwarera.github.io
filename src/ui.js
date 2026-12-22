// 화면 글자와 단추를 만드는 함수들. 상태를 읽어 HTML 글만 돌려준다.
// data-do = 게임 명령(JSON), data-ui = 화면 동작, data-arm = 두 번 눌러야 실행
import { ERAS, ERA_NEED, TECHS, TECH, UNITS, BUILDINGS, PROJECTS, GOVS, POLICIES, POLICY_KINDS, WIN, CULTURE_GOAL, FAITH_HOLD, fxText, unlockList } from './data.js';
import { held, cargo, room, rider, citiesOf, fighter, autoOf, broke, techProblem, techCost, eraProgress, polProblem, itemOf, itemCost, itemRate, buildProblem, buyCost, popCap, foodNeed, cityMax, cityStr, foundProblem, upgradeProblem, upgradeCost, tradeSlots, upkeep, power, score, atWar, has, hasResource, RATE, SEC, MAX_QUEUE } from './sim.js';
import { distance } from './hex.js';
import { packOf, garrison, soldier } from './squad.js';
import { kbd, keysHtml } from './keys.js';
import { cityFaith } from './envoy.js';
import { canRestore, GATE, revoltProblem } from './diplomacy.js';
import { winNeed, foundReligionProblem, reformProblem, creedProblem } from './religion.js';
import { RESOURCES } from './mapgen.js';
import { flagSvg } from './flags.js';
import { portrait } from './portrait.js';

export const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ART = {
  faith: '<path d="M8 1.500 9.700 6h4.800l-3.900 2.900 1.500 4.700L8 10.800l-4.100 2.800 1.500-4.700L1.500 6h4.800Z" fill="#fff3c4" stroke="#d8a13a" stroke-width="1.200"/>',
  food: '<path d="M8 15V6M8 9C4 9 3 6 3 4c3 0 5 1 5 5Zm0-2c0-4 2-5 5-5 0 3-1 5-5 5Z" fill="#a5cf62" stroke="#6d9a35"/>', prod: '<path d="m2 13 6-6 2 2-6 6Z" fill="#9a6d43"/><path d="M6 3h6l3 3-3 3-6-6Z" fill="#d3d7da"/>',
  gold: '<circle cx="8" cy="8" r="6" fill="#f0c04b" stroke="#a87a1f" stroke-width="1.4"/><path d="M8 5v6" stroke="#a87a1f" stroke-width="1.6"/>', sci: '<path d="M6 2h4M7 2v4l-4 7h10L9 6V2" fill="none" stroke="#a9dcf5" stroke-width="1.5"/><path d="M5 10h6l2 3H3Z" fill="#54b4e4"/>', cul: '<path d="M6 12V3l7-1v8" fill="none" stroke="#e2a5e6" stroke-width="1.6"/><circle cx="4.500" cy="12" r="2.200" fill="#cf79d6"/><circle cx="11.500" cy="10.500" r="2.200" fill="#cf79d6"/>',
};
export const icon = k => `<svg class="ico" viewBox="0 0 16 16" aria-hidden="true">${ART[k]}</svg>`;
const ro = w => { const f = (w.charCodeAt(w.length - 1) - 44032) % 28; return f === 0 || f === 8 ? '로' : '으로'; }; // 조사
const NAME = { food: '식량', prod: '생산', gold: '금', sci: '과학', cul: '문화', faith: '신앙' };
export const cmd = o => `data-do='${JSON.stringify(o)}'`; export const n0 = v => Math.round(v).toLocaleString('ko-KR'); const sign = v => (v >= 0 ? '+' : '−') + (Math.abs(v) < 10 ? Math.abs(v).toFixed(1) : n0(Math.abs(v)));
export const clock = s => s === Infinity || isNaN(s) ? '–' : s <= 0 ? '바로' : s >= 60 ? `${Math.floor(s / 60)}분 ${String(Math.floor(s % 60)).padStart(2, '0')}초` : `${Math.ceil(s)}초`;
export const bar = (v, cls = '') => `<span class="bar ${cls}"><i style="width:${Math.max(0, Math.min(100, v * 100)).toFixed(1)}%"></i></span>`;
export const pic = (kind, nation) => { const u = portrait(kind, nation); return u ? `<img src="${u}" alt="">` : ''; };

export function topHtml(G, me) {
  const s = G.S[me], n = G.nations[me], stat = (k, v, inc) => `<span class="stat" title="${NAME[k]}">${icon(k)}<b>${v}</b><small>${sign(inc * 60)}/분</small></span>`, done = eraProgress(G, me), t = s.research && TECH[s.research];
  return `<button class="who" data-ui="panel:mine" title="우리나라 정보와 자원">${flagSvg(n)}<div><b>${n.full}</b><small>${GOVS[s.gov].name}${s.chaos ? `, 혼란 ${s.chaos}초` : ''}</small></div></button>
  <div class="era"><b>${ERAS[s.era]} 시대</b><span class="pips" title="다음 시대까지 기술 ${ERA_NEED}개">${s.era < 7 ? Array.from({ length: ERA_NEED }, (_, i) => `<i class="${i < done ? 'on' : ''}"></i>`).join('') : ''}</span></div>
  ${stat('gold', n0(Math.floor(s.gold)), s.inc.gold)}${stat('sci', t ? '' : n0(Math.floor(s.sci)), s.inc.sci)}${stat('cul', n0(Math.floor(s.cul)), s.inc.cul)}${has(G, me, 'ritual') ? stat('faith', n0(Math.floor(s.faith)), s.inc.faith) : ''}
  <button class="study ${t ? '' : 'call'}" data-ui="panel:tech">${t ? `<span>${t.name}<small>${clock((techCost(G, me, t.id) - s.sci) / Math.max(1e-6, s.inc.sci))}</small></span>${bar(s.sci / techCost(G, me, t.id), 'sci')}` : '기술 고르기'}</button>`;
}
// 지금 새로 할 수 있는 일들. 단추 위의 빨간 숫자와 알림 소리에 쓴다. '!'로 시작하는 것은 끝낼 때까지 남고, 나머지는 화면을 열어 보면 사라진다
export function chances(G, me) {
  const s = G.S[me], keys = (o, tag) => Object.entries(o).filter(([, d]) => has(G, me, d.tech)).map(([k]) => tag + k), R = G.religions[s.maj]; if (!s.alive) return { tech: [], pol: [], rel: [], dip: [] };
  return { tech: s.research ? [] : TECHS.filter(t => !techProblem(G, me, t.id)).map(t => '!' + t.id), pol: [...keys(GOVS, 'g:'), ...keys(POLICIES, 'p:')],
    rel: [!foundReligionProblem(G, me) && 'found', !reformProblem(G, me) && 'reform', R && s.maj !== s.creed && !creedProblem(G, me, s.maj) && 'creed' + s.maj].filter(Boolean),
    dip: [...G.offers.filter(x => x.to === me).map(x => '!' + x.id), s.lord >= 0 && !revoltProblem(G, me) && 'free', ...Object.keys(GATE).filter(k => has(G, me, GATE[k])).map(k => 'k:' + k)].filter(Boolean) };
}
// 유닛을 만들 때 필요한 자원. 지금 가지고 있는지 색과 표시로 보여 준다
export const needRes = (G, me, key) => { const r = RESOURCES.find(r => r?.key === key), ok = hasResource(G, me, key); return `<span class="rq ${ok ? 'ok' : ''}">${r.icon} ${r.name} ${ok ? '✓ 있음' : r.era > G.S[me].era ? `✕ ${ERAS[r.era]} 시대부터` : '✕ 없음'}</span>`; };
export function politicsHtml(G, me) {
  const s = G.S[me], cost = 15 + s.era * 25, card = (k, d, on, act, extra) => { const why = on ? '' : polProblem(G, me, d) || extra; return `<button class="card ${on ? 'now' : why ? 'lock' : 'open'}" ${on || why ? 'disabled' : cmd(act)}><b>${d.name}</b><em>${d.text ?? fxText(d.fx)}</em><small>${on ? '시행 중' : why || ERAS[d.era] + ' 시대'}</small></button>`; };
  return `<p class="lead">제도를 바꾸면 20초 동안 혼란이 와서 산출이 절반이 됩니다.${s.chaos ? ` <b>혼란이 ${s.chaos}초 남았습니다.</b>` : ''}</p><h3>정치 제도</h3><div class="cards">${Object.entries(GOVS).map(([k, d]) => card(k, d, s.gov === k, { t: 'gov', id: k }, s.chaos ? '혼란이 끝난 뒤에 바꿀 수 있습니다' : '')).join('')}</div>
  <h3>정책 <small>바꿀 때마다 금 ${cost}</small></h3><div class="pol">${Object.entries(POLICY_KINDS).map(([kind, name]) => `<section><h4>${name}</h4>${Object.entries(POLICIES).filter(([, d]) => d.kind === kind).map(([k, d]) => card(k, d, s.pol[kind] === k, { t: 'policy', id: k }, s.gold < cost ? `금 ${cost}이 필요합니다` : '')).join('')}</section>`).join('')}</div>`;
}
const points = (G, i, me) => i === me || !G.guest ? score(G, i) : G.S[i].score ?? 0;
export function victoryHtml(G, me) {
  const s = G.S[me], N = G.nations, met = N.filter(n => n.id === me || s.met.has(n.id)).filter(n => G.S[n.id].alive), caps = i => G.cities.filter(c => c.capital && (c.owner === i || (G.S[c.owner].lord === i && G.S[c.owner].tie === 'colony')) && (i === me || G.known[me].has(c.id))).length, need = Math.floor(N.length * 0.6) + 1;
  const list = (val, max, text) => met.map(n => [n, val(n.id)]).sort((a, b) => b[1] - a[1]).filter(([n], i) => i < 3 || n.id === me).map(([n, v]) => `<div class="rank ${n.id === me ? 'me' : ''}">${flagSvg(n)}<span>${n.name}</span><small>${text(v)}</small>${bar(v / max)}</div>`).join('');
  return `<p class="lead">네 가지 중 하나만 먼저 이루면 이깁니다.</p><div class="wins">
  <section><h3>${WIN.conquest}</h3><p>수도 ${need}곳을 차지하거나(식민지의 수도도 셉니다), 남은 모든 국가를 거느립니다.</p>${list(caps, need, v => `수도 ${v}/${need}`)}</section>
  <section><h3>${WIN.science}</h3><p>현대 기술을 모두 연구한 뒤 도시에서 인공위성, 달 착륙, 우주 이민선을 차례로 완성합니다.</p>${list(i => G.S[i].project, 3, v => `${v}/3단계`)}</section>
  <section><h3>${WIN.culture}</h3><p>문화 ${n0(CULTURE_GOAL)}을 모으고 다른 모든 국가보다 15% 앞섭니다.</p>${list(i => G.S[i].cul, CULTURE_GOAL, n0)}</section>
  <section><h3>${WIN.religion}</h3><p>우리가 만든 종교를 ${winNeed(G)}개국이 ${FAITH_HOLD}초 동안 믿게 합니다. 도시 3분의 2 이상이 믿는 국가만 셉니다.</p>${G.relWin ? `<p><b>${G.religions[G.relWin.r].name}: ${clock((G.relWin.end - G.tick) / SEC)} 뒤 승리</b></p>` : ''}${G.religions.slice().sort((a, b) => b.n - a.n || b.c - a.c).filter((r, i) => i < 3 || r.p === me).map(r => `<div class="rank ${r.p === me ? 'me' : ''}"><span class="sm">${r.icon}</span><span>${r.name}</span><small>${r.n}/${winNeed(G)}개국</small>${bar(r.n / winNeed(G))}</div>`).join('') || '<p>아직 만들어진 종교가 없습니다.</p>'}</section></div>`;
}
export const controls = touch => touch ? '<dt>누르기</dt><dd>유닛, 도시 고르기</dd><dt>유닛을 고르고 땅 누르기</dt><dd>이동, 공격 (전쟁 중일 때)</dd><dt>유닛을 고르고 길게 누르기</dt><dd>내 도시나 유닛이 있는 칸으로 이동</dd><dt>유닛이 여럿 있는 칸 누르기</dt><dd>모두 고르기, 종류를 누르면 그 종류만</dd><dt>한 손가락 끌기</dt><dd>화면 이동</dd><dt>두 손가락</dt><dd>벌려서 확대, 돌려서 회전</dd><dt>여럿</dt><dd>누른 뒤 끌어서 유닛 여럿 고르기</dd><dt>군대</dt><dd>모든 군대 고르기</dd><dt>군대 모으기</dt><dd>싸우는 유닛을 한 칸에 모으기</dd><dt>쉬는 유닛</dt><dd>할 일이 없는 유닛 찾기</dd>'
  : keysHtml();
export const helpHtml = touch => `<div class="help"><section><h3>처음에 할 일</h3><ol><li>위쪽 가운데에서 연구할 기술을 고릅니다.</li><li>수도를 눌러 전사와 개척자를 만듭니다.</li><li>정찰병으로 땅과 다른 국가를 찾습니다.</li><li>개척자를 좋은 땅으로 보내 도시를 세웁니다.</li></ol></section>
  <section><h3>조작</h3>${touch ? `<dl class="keys">${controls(true)}</dl>` : controls(false)}</section></div>`;

const byKind = us => { const m = new Map(); for (const u of us) m.set(u.kind, [...(m.get(u.kind) ?? []), u]); return m; };
export function cityHtml(G, me, c, us = [], rallying = false) {
  const taken = held(G, c), auto = autoOf(c), sw = (what, title, text) => `<button class="sw ${auto[what] ? 'on' : ''}" aria-pressed="${auto[what]}" ${cmd({ t: 'auto', city: c.id, what, on: !auto[what] })}><span><b>${title}</b><small>${text}</small></span><i>${auto[what] ? '켜짐' : '꺼짐'}</i></button>`;
  const autoHtml = `<div class="autos">${sw('units', '유닛 자동 생산', taken ? '점령지라서 쉬는 중' : !auto.kinds.length ? '아래 유닛 옆의 자동을 누르세요' : auto.units && broke(G, me) ? '금이 모자라 쉬는 중' : auto.kinds.map(k => UNITS[k].name).join(' 1 : ') + (auto.kinds.length > 1 ? ' 1' : ''))}${sw('builds', '건물 자동 건설', '지을 수 있는 건물을 차례로 예약')}
    <div class="ral"><span><b>집결지</b><small>${c.rally >= 0 ? '새 유닛이 정한 곳으로 갑니다' : '새 유닛이 도시 안에 머뭅니다'}</small></span><button class="${rallying ? 'on' : ''}" data-ui="cityrally:${c.id}">${c.rally >= 0 ? '바꾸기' : '정하기'}</button>${c.rally >= 0 ? `<button ${cmd({ t: 'rally', city: c.id, to: -1 })}>없애기</button>` : ''}</div></div>`;
  const inside = us.length ? `<h4>도시 안의 군대 ${us.filter(soldier).length}/${garrison(G, me)} <small>시대가 오르면 더 머물 수 있음</small></h4><div class="inside"><button data-ui="pk:all">모두</button>${[...byKind(us)].map(([k, l]) => `<span><button data-ui="pk:${k}">${pic(k, G.nations[me])}<b>${UNITS[k].name}${l.length > 1 ? ` ×${l.length}` : ''}</b></button>${l.length > 1 ? `<button data-ui="pk:${k}:1">하나만</button>` : ''}</span>`).join('')}</div>` : '';
  const y = c.y, k = RATE * G.speed, cap = popCap(c), key = c.queue[0], left = key ? (itemCost(G, me, key) - c.progress) / itemRate(G, c, key) : 0, grow = c.pop >= cap ? '최대' : y.food > 0 ? clock((foodNeed(c.pop) - c.food) / (y.food * k)) : '멈춤';
  const item = (key, def, sub) => { const why = c.queue.length >= MAX_QUEUE ? `예약은 ${MAX_QUEUE}개까지입니다` : buildProblem(G, c, key), t = key[0], res = def.res, lack = res && !hasResource(G, me, res), r = lack && RESOURCES.find(q => q?.key === res), row = `<button class="item" ${why ? 'disabled' : cmd({ t: 'build', city: c.id, item: key })}>${t === 'u' ? pic(key.slice(2), G.nations[me]) : ''}<span><b>${def.name}</b>${res ? ' ' + needRes(G, me, res) : ''}<em>${why || sub}</em></span><small>${clock(itemCost(G, me, key) / itemRate(G, c, key))}</small></button>`; return lack && r.era <= G.S[me].era ? `<div class="lack">${row}<button data-ui="find:${res}">${r.icon} ${r.name} 찾기</button></div>` : row; };
  const units = Object.entries(UNITS).filter(([, d]) => !d.faith && has(G, me, d.tech) && !(d.up && has(G, me, UNITS[d.up].tech) && hasResource(G, me, UNITS[d.up].res))).map(([id, d]) => `<div class="unitrow">${item('u:' + id, d, id === 'settler' ? '새 도시를 세움' : `전투력 ${d.str}${d.range ? `, 사거리 ${d.range}` : ''}${soldier({ kind: id }) ? `, 한 칸에 ${packOf(id)}` : ''}`)}<button class="autok ${auto.kinds.includes(id) ? 'on' : ''}" aria-pressed="${auto.kinds.includes(id)}" title="이 유닛을 계속 자동으로 만들기" ${cmd({ t: 'auto', city: c.id, kind: id, on: !auto.kinds.includes(id) })}>자동<small>${auto.kinds.includes(id) ? '켜짐' : '꺼짐'}</small></button></div>`);
  const blds = Object.entries(BUILDINGS).filter(([id, d]) => has(G, me, d.tech) && !c.b.includes(id) && !c.queue.includes('b:' + id)).map(([id, d]) => item('b:' + id, d, d.text)), proj = Object.entries(PROJECTS).filter(([, d]) => G.S[me].era === 7 && G.S[me].project <= d.step).map(([id, d]) => item('p:' + id, d, '과학 승리 계획'));
  return `<header><h2>${c.capital ? '★ ' : ''}${esc(c.name)}</h2><button data-ui="close" aria-label="닫기">✕</button></header>
  <div class="ys">${['food', 'prod', 'gold', 'sci', 'cul', ...(y.faith ? ['faith'] : [])].map(k => `<span title="${NAME[k]}">${icon(k)}${sign(y[k])}</span>`).join('')}</div>
  <div class="facts"><span>인구 <b>${c.pop}</b>/${cap}</span><span>다음 인구 <b>${grow}</b></span><span>방어 <b>${n0(cityStr(G, c))}</b></span><span>내구 <b>${n0(Math.max(0, c.hp))}</b>/${cityMax(c)}</span></div>
  <div class="queue">${key ? `<div class="cur"><span>${itemOf(key).def.name} <small>${clock(left)}</small></span>${itemOf(key).t === 'p' ? '' : `<button ${G.S[me].gold < buyCost(G, c) ? 'disabled' : cmd({ t: 'buy', city: c.id })}>${icon('gold')}${n0(buyCost(G, c))} 바로 완성</button>`}<button ${cmd({ t: 'cancel', city: c.id, at: 0 })} aria-label="취소">✕</button>${bar(c.progress / itemCost(G, me, key))}</div>${c.queue.slice(1).map((q, i) => `<button ${cmd({ t: 'cancel', city: c.id, at: i + 1 })} title="누르면 취소">${itemOf(q).def.name} ✕</button>`).join('')}` : '<p class="call">만들 것을 고르세요</p>'}</div>
  <div class="scroll" data-keep="city">${inside}${autoHtml}${canRestore(G, me, c) ? `<button class="item" ${cmd({ t: 'restore', city: c.id })}><span><b>${G.nations[c.home].name} 되살리기</b><em>이 도시를 돌려주고 우리 식민지로 삼음</em></span></button>` : ''}${taken ? `<p class="taken"><b>${G.nations[c.was].name}에서 빼앗은 점령지</b>전쟁이 끝나고 우리 땅으로 정해질 때까지 유닛을 만들 수 없습니다. 건물은 지을 수 있습니다.</p>` : ''}${proj.length ? '<h4>과학 계획</h4>' + proj.join('') : ''}${taken ? '' : `<h4>유닛</h4>${units.join('')}`}${blds.length ? '<h4>건물</h4>' + blds.join('') : ''}${cityFaith(G, me, c)}${c.b.length ? `<h4>지은 건물</h4><p>${c.b.map(b => BUILDINGS[b].name).join(', ')}</p>` : ''}</div>`;
}
function boatHtml(G, me, list) { // 배: 태운 유닛과 태우기, 내리기. 육군: 가까운 배에 타기
  const ships = list.filter(u => UNITS[u.kind].hold); if (ships.length) { const l = ships.flatMap(s => cargo(G, s)), max = ships.reduce((n, s) => n + UNITS[s.kind].hold, 0), ids = ships.map(s => s.id); return `<small class="hold">태운 육군 <b>${l.length}/${max}</b>${l.length ? ': ' + [...byKind(l)].map(([k, us]) => UNITS[k].name + (us.length > 1 ? ' ' + us.length : '')).join(', ') + '. 땅을 가리키면 가서 내립니다' : ''}</small>${l.length < max ? `<button ${cmd({ t: 'load', units: ids })}>가까운 육군 태우기</button>` : ''}${l.length ? `<button ${cmd({ t: 'unload', units: ids })}>여기에 내리기</button>` : ''}`; }
  const foot = list.filter(rider); return foot.length && G.units.some(s => s.owner === me && UNITS[s.kind].hold && distance(G.map, s.tile, foot[0].tile) <= 8 && room(G, s) > 0) ? `<button ${cmd({ t: 'board', units: foot.map(u => u.id) })}>배에 타기</button>` : '';
}
// here: 누른 칸에 함께 있는 유닛 전부. 있으면 그 칸의 종류를 모두 보여 주고, 고른 것을 밝힌다
export function unitsHtml(G, me, list, armed, here = []) {
  const kinds = new Map(); for (const u of list) kinds.set(u.kind, [...(kinds.get(u.kind) ?? []), u]); const u = list[0], one = list.length === 1, d = UNITS[u.kind], why = one && u.kind === 'settler' ? foundProblem(G, me, u.tile) : '';
  const ups = [...kinds].filter(([k, us]) => UNITS[k].up && has(G, me, UNITS[UNITS[k].up].tech)).map(([k, us]) => { const p = us.map(x => upgradeProblem(G, x)), ok = p.some(x => !x); return !ok && !one ? '' : `<button ${ok ? `data-ui="upgrade:${k}"` : 'disabled'}>${UNITS[UNITS[k].up].name}${ro(UNITS[UNITS[k].up].name)} 개량 <small>${ok ? icon('gold') + upgradeCost(us[0]) : p[0]}</small></button>`; });
  const all = here.length ? byKind(here) : kinds, tag = here.length ? 'pk' : 'kind';
  return `<div class="faces ${all.size > 4 ? 'many' : ''}">${here.length > 1 && list.length < here.length ? '<button class="all" data-ui="pk:all">모두</button>' : ''}${[...all].map(([k, us]) => { const n = kinds.get(k)?.length ?? 0; return `<span class="fc ${here.length && n ? 'on' : ''}"><button data-ui="${tag}:${k}" title="${UNITS[k].name}만 고르기">${pic(k, G.nations[me])}<b>${UNITS[k].name}${us.length > 1 ? ` ×${us.length}` : ''}</b>${bar(us.reduce((s, x) => s + x.hp, 0) / us.length / 100, 'hp')}</button>${here.length && us.length > 1 ? `<button class="one" data-ui="pk:${k}:1">하나만</button>` : ''}</span>`; }).join('')}</div>
  <div class="info">${one ? `<span>${d.str ? `전투력 <b>${d.str}</b>${d.range ? `, 사거리 <b>${d.range}</b>` : ''}` : u.kind === 'missionary' ? `${G.religions[u.r]?.icon ?? ''} ${G.religions[u.r]?.name ?? ''}, 전도 <b>${u.n}</b>번 남음. 도시를 누르면 전도` : '전투 불가'}, 체력 <b>${Math.ceil(u.hp)}</b></span>` : `<span>유닛 <b>${list.length}</b>개${kinds.size === 1 && soldier(u) ? `, 한 칸에 <b>${packOf(u.kind)}</b>개까지 뭉침` : ''}</span>`}<div class="btns">${one && u.kind === 'settler' ? `<button class="main" ${why || u.path.length ? 'disabled' : cmd({ t: 'found', unit: u.id })}>도시 세우기 ${kbd('found')}</button>${why ? `<small>${why}</small>` : ''}` : ''}${list.some(x => x.path.length) ? '<button data-ui="stop">멈추기</button>' : ''}${boatHtml(G, me, list)}${list.length > 1 && list.some(x => fighter(x.kind)) ? `<button data-ui="gather">한곳에 모으기 ${kbd('gather')}</button>` : ''}${ups.join('')}${one ? `<button data-arm="kill${u.id}" ${cmd({ t: 'disband', unit: u.id })}>${armed === 'kill' + u.id ? '정말 해산할까요?' : '해산'}</button>` : `<button data-arm="killall" ${cmd({ t: 'disband', units: list.map(x => x.id) })}>${armed === 'killall' ? `유닛 ${list.length}개를 정말 해산할까요?` : '모두 해산'}</button>`}</div></div>`;
}
export const idleHtml = (G, me) => { const n = G.units.filter(u => u.owner === me), idle = citiesOf(G, me).filter(c => !c.queue.length); return `<div class="info">${idle.length ? `<div class="btns"><small>쉬는 도시</small>${idle.slice(0, 5).map(c => `<button data-ui="city:${c.id}">${esc(c.name)}</button>`).join('')}${idle.length > 5 ? `<small>외 ${idle.length - 5}곳</small>` : ''}</div>` : `<span>유닛 ${n.length}개, 군사력 ${n0(power(G, me))}, 유지비 ${(upkeep(G, me) * RATE * G.speed * 60).toFixed(0)}/분</span>`}${n.filter(u => fighter(u.kind)).length > 1 ? `<div class="btns"><button data-ui="gather">군대 모으기 ${kbd('gather')}</button></div>` : ''}</div>`; };
export function endHtml(G, me, people, mode) {
  const w = G.over, n = G.nations[w.p], rows = G.nations.map(x => [x, G.S[x.id].alive ? points(G, x.id, me) : 0]).sort((a, b) => (b[0].id === w.p) - (a[0].id === w.p) || b[1] - a[1]).filter(([x]) => x.id === me || G.S[me].met.has(x.id)).slice(0, 8);
  return `<div class="end ${w.p === me ? 'won' : ''}">${flagSvg(n)}<h1>${w.p === me ? '승리' : '패배'}</h1><p><b>${n.full}</b>, ${WIN[w.how]}</p><ol>${rows.map(([x, v]) => `<li class="${x.id === me ? 'me' : ''}">${flagSvg(x)}<span>${x.name}${people[x.id]?.human ? ` <small>${esc(people[x.id].name)}</small>` : ''}</span><b>${G.S[x.id].alive ? v + '점' : '멸망'}</b></li>`).join('')}</ol><div class="btns">${mode === 'guest' ? '<small>방장이 다시 시작하기를 기다리거나 나갈 수 있습니다.</small>' : '<button class="main" data-ui="again">대기실로 돌아가기</button>'}<button data-ui="quit">나가기</button></div></div>`;
}
