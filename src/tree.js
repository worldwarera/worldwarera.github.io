// 기술표: 왼쪽에서 오른쪽으로 이어지는 나무. 선이 엇갈리지 않게 자리를 미리 정해 두었다.
import { ERAS, ERA_NEED, TECHS, TECH, unlockList } from './data.js';
import { buildText, perMin } from './guide.js';
import { techProblem, techPath, techCost, eraProgress } from './sim.js';
import { GOALS, techPlan } from './plan.js';
import { cmd, clock, n0, bar, pic, needRes } from './ui.js';

// 줄 번호. '기술>칸'은 그 칸을 지나가기만 하는 선이 다닐 줄(0.5는 줄 사이)
const ROW = { fire: 3, farming: 4, taming: 0, stone: 1, ritual: 3, 'fire>1': 2.5, 'stone>1': 1, 'taming>1': 0, bronze: 2, writing: 4, riding: 0, masonry: 1, kingship: 3, ironwork: 2, currency: 4, philosophy: 3, sailing: 0, engineering: 1, 'kingship>3': 2.5, 'riding>3': -0.5,
  feudalism: 2, theology: 3, steel: 0, guild: 4, machinery: 1, 'sailing>4': 0.5, 'philosophy>4': 3.5, gunpowder: 0, printing: 2, navigation: 1, banking: 4, astronomy: 3, 'machinery>5': 1.5, steam: 1, rifling: 0, enlighten: 2, medicine: 3, 'banking>6': 3.5,
  industry: 3, 'steam>7': 1, 'rifling>7': 0, 'enlighten>7': 2, combustion: 4, flight: 1, electric: 3, massarmy: 0, ideology: 2, computer: 3, rocketry: 0, nuclear: 4, massmedia: 2, globalism: 1 };
const FIRST = [0, 2, 3, 4, 5, 6, 8, 9, 10], W = 178, H = 58, GAP = 48, PITCH = 74, TOP = 42, LEFT = 14; // 시대마다 첫 칸, 카드 크기, 간격
const colOf = t => FIRST[t.era] + (t.id === 'ritual' || t.id === 'industry' ? 1 : 0), X = c => LEFT + c * (W + GAP), Y = r => TOP + r * PITCH + H / 2;
export const TREE_W = X(9) + W + LEFT, TREE_H = TOP + 4 * PITCH + H + 8;
// 선 하나: 앞 기술의 오른쪽 끝에서 다음 기술의 왼쪽 끝까지
const LINES = TECHS.flatMap(t => t.req.map(r => {
  const a = colOf(TECH[r]), b = colOf(t); let y = Y(ROW[r]), d = `M${X(a) + W} ${y}`;
  for (let c = a + 1; c <= b; c++) { const to = Y(c === b ? ROW[t.id] : ROW[`${r}>${c}`]), x0 = X(c) - GAP, x1 = X(c), m = GAP / 2; d += ` C${x0 + m} ${y} ${x1 - m} ${to} ${x1} ${to}`; if (c < b) d += ` H${x1 + W}`; y = to; }
  return { from: r, to: t.id, d };
}));
export const TREE_LINES = LINES, TREE_ROW = ROW, treeCol = colOf;
const before = id => { const out = new Set(), visit = t => { for (const r of TECH[t].req) if (!out.has(r)) { out.add(r); visit(r); } }; visit(id); return out; };

export function techHtml(G, me, look, touch, guide = '') {
  const s = G.S[me], need = ERA_NEED - eraProgress(G, me), goal = s.goal && techPath(G, me, s.goal), focus = TECH[look] ? look : s.research ?? techPlan(s, guide).find(t => !techProblem(G, me, t)) ?? TECHS.find(t => !techProblem(G, me, t.id))?.id ?? 'fire', chain = before(focus).add(focus);
  const state = t => s.techs.has(t.id) ? 'done' : s.research === t.id ? 'now' : !techProblem(G, me, t.id) ? 'open' : t.era > s.era ? 'far' : 'lock', left = t => clock((techCost(G, me, t.id) - s.sci) / Math.max(1e-6, s.inc.sci)), cost = t => techCost(G, me, t.id);
  const plan = techPlan(s, guide).filter(t => t !== s.research).slice(0, 2), nodes = TECHS.map(t => { const st = state(t), icons = unlockList(t.id).filter(u => u.pic).slice(0, 2), lack = t.req.filter(r => !s.techs.has(r)).length, order = goal ? goal.indexOf(t.id) + 1 : 0, tip = plan.indexOf(t.id) + 1;
    return `<button data-t="${t.id}" data-ui="tc:${t.id}" class="node ${st} ${t.id === focus ? 'focus' : chain.has(t.id) ? 'chain' : ''} ${tip ? 'tip' : ''}" style="left:${X(colOf(t))}px;top:${Y(ROW[t.id]) - H / 2}px"><span><b>${t.name}</b><small>${{ done: '✓ 연구 완료', now: '연구 중 ' + left(t), open: '연구 가능 ' + left(t), far: `${ERAS[t.era]} 시대부터`, lock: `앞 기술 ${lack}개 필요` }[st]}</small></span>${icons.map(u => pic(u.pic, G.nations[me])).join('')}${order ? `<i class="ord">${order}</i>` : ''}${tip ? `<i class="rec">추천 ${tip}</i>` : ''}${st === 'now' ? bar(s.sci / cost(t), 'sci') : ''}</button>`; }).join('');
  const rank = l => chain.has(l.from) && chain.has(l.to) ? 2 : s.techs.has(l.from) ? 1 : 0, lines = LINES.slice().sort((a, b) => rank(a) - rank(b)).map(l => `<path d="${l.d}" class="${rank(l) === 2 ? 'hot' : s.techs.has(l.to) ? 'done' : s.techs.has(l.from) ? 'ready' : ''}"/>`).join('');
  const bands = ERAS.map((era, e) => { const x = X(FIRST[e]) - GAP / 2, w = (FIRST[e + 1] - FIRST[e]) * (W + GAP), n = TECHS.filter(t => t.era === e && s.techs.has(t.id)).length; return `<div class="band ${e === s.era ? 'here' : e > s.era ? 'far' : ''}" style="left:${e ? x : 0}px;width:${e ? w : w - GAP / 2 + LEFT}px"><h3>${e > s.era ? '🔒 ' : ''}${era}</h3><small>${n}/5</small></div>`; }).join('');
  const t = TECH[focus], st = state(t), path = st === 'lock' ? techPath(G, me, focus) : null, next = TECHS.filter(x => x.req.includes(focus)), chips = (list, mark) => list.map(x => `<button class="rq ${s.techs.has(x.id) ? 'ok' : mark ? '' : 'nx'}" data-ui="tl:${x.id}">${mark ? s.techs.has(x.id) ? '✓ ' : '✕ ' : ''}${x.name}</button>`).join('');
  const go = st === 'open' ? `<button class="main techgo" ${cmd({ t: 'research', tech: focus })}>연구하기</button>` : path ? `<button class="main techgo" ${cmd({ t: 'research', tech: focus })}>${path.length}개 차례로 연구</button>` : `<p class="${st === 'done' ? 'good' : 'call'}">${st === 'done' ? '연구 완료' : st === 'now' ? '연구 중' : `${ERAS[t.era]} 시대가 열려야 합니다`}</p>`;
  return `<div class="techtop"><span>${s.era < 7 ? `<b>${ERAS[s.era]} 시대</b> 기술을 <b class="call">${need}개</b> 더 연구하면 ${ERAS[s.era + 1]} 시대가 열립니다` : '모든 시대가 열렸습니다'}${goal?.length ? `. 목표: <b class="call">${TECH[s.goal].name}</b>` : ''}</span>${GOALS[guide] ? `<span class="call">${GOALS[guide].icon} ${GOALS[guide].name} 승리 가이드: 다음에 연구하면 좋은 기술 2개를 보여 줍니다. 다른 기술을 골라도 됩니다 <button data-ui="guide:">가이드 끄기</button></span>` : ''}<span class="legend"><i class="c1"></i>연구 가능<i class="c2"></i>연구 중<i class="c3"></i>완료<i class="c4"></i>잠김</span></div>
  <div class="techwrap"><div class="tree"><div class="canvas" style="width:${TREE_W}px;height:${TREE_H}px">${bands}<svg width="${TREE_W}" height="${TREE_H}" aria-hidden="true">${lines}</svg>${nodes}</div></div>
  <div class="techinfo i-${focus}"><div class="tihead"><h3>${t.name}</h3><small>${ERAS[t.era]} 시대, 과학 ${n0(cost(t))}</small>${go}${touch || st !== 'open' ? '' : '<small>표에서 바로 눌러도 연구합니다</small>'}</div>
    <div class="tireq">${t.req.length ? `<div><small>먼저 필요</small>${chips(t.req.map(r => TECH[r]), true)}</div>` : '<div><small>먼저 필요한 기술 없음</small></div>'}${next.length ? `<div><small>다음 기술</small>${chips(next, false)}</div>` : ''}${path && path.length > 1 ? `<div><small>차례</small><b>${path.map(x => TECH[x].name).join(' → ')}</b></div>` : ''}</div>
    <div class="tiun">${unlockList(focus, d => buildText(d, perMin(G))).map(u => `<span class="un">${u.pic ? pic(u.pic, G.nations[me]) : ''}<span><i>${u.kind}</i> <b>${u.name}</b>${u.res ? ` <span class="rqs">${needRes(G, me, u.res)}</span>` : ''}<em>${u.text}</em></span></span>`).join('')}</div></div></div>`;
}

// 휴대폰에서 쓰는 기술 목록. 나무는 좁은 화면에서 가로세로로 밀어야 해서, 시대마다 한 줄씩 늘어놓고 바로 연구할 수 있게 한다
export const TREE_BACK = '<p class="tknote"><button data-ui="tv:0">← 목록으로 보기</button> 밀어서 움직이고, 기술을 누르면 아래에 나옵니다</p>';
export function techList(G, me, era, look, guide = '') {
  const s = G.S[me], at = ERAS[era] ? era : s.era, need = ERA_NEED - eraProgress(G, me), plan = techPlan(s, guide).filter(t => t !== s.research).slice(0, 2), left = id => clock((techCost(G, me, id) - s.sci) / Math.max(1e-6, s.inc.sci));
  const chips = ERAS.map((name, e) => `<button data-ui="te:${e}" class="${e === at ? 'on' : ''}">${e > s.era ? '🔒 ' : ''}${name} <small>${TECHS.filter(t => t.era === e && s.techs.has(t.id)).length}/${TECHS.filter(t => t.era === e).length}</small></button>`).join('');
  const rank = t => s.research === t.id ? 0 : s.techs.has(t.id) ? 3 : techProblem(G, me, t.id) ? 2 : 1;
  const cards = TECHS.filter(t => t.era === at).sort((a, b) => rank(a) - rank(b)).map(t => {
    const st = ['now', 'open', t.era > s.era ? 'far' : 'lock', 'done'][rank(t)], wide = look === t.id, gives = unlockList(t.id, d => buildText(d, perMin(G))), lack = t.req.filter(r => !s.techs.has(r)), path = st === 'lock' ? techPath(G, me, t.id) : null, tip = plan.indexOf(t.id) + 1, next = TECHS.filter(x => x.req.includes(t.id));
    const go = st === 'open' || path ? `<button class="main techgo" ${cmd({ t: 'research', tech: t.id })}>${path ? `${path.length}개<br>차례로` : '연구하기'}</button>` : `<b class="tkst">${{ now: '연구 중', done: '✓ 완료', far: '🔒 잠김', lock: '🔒 잠김' }[st]}</b>`;
    return `<article class="tk ${st}" data-t="${t.id}"><button class="tkname" data-ui="tc:${t.id}" aria-expanded="${wide}"><b>${t.name}</b>${tip ? `<i class="rec">추천 ${tip}</i>` : ''} <small>${st === 'done' ? '' : st === 'far' ? `${ERAS[t.era]} 시대부터` : `과학 ${n0(techCost(G, me, t.id))}, ${left(t.id)}`}</small><em>${gives.map(u => u.name).join(', ')}</em><i class="more">${wide ? '접기 ▴' : '자세히 ▾'}</i></button>${go}${t.req.length || next.length ? `<div class="link">${t.req.length ? `<span>${t.req.map(r => `<button class="rq ${s.techs.has(r) ? 'ok' : ''}" data-ui="tl:${r}">${s.techs.has(r) ? '✓ ' : ''}${TECH[r].name}</button>`).join('')}</span><i>→</i>` : ''}<b>${t.name}</b>${next.length ? `<i>→</i><span>${next.map(x => `<button class="rq nx" data-ui="tl:${x.id}">${x.name}</button>`).join('')}</span>` : ''}</div>` : ''}${st === 'now' ? bar(s.sci / techCost(G, me, t.id), 'sci') : ''}${wide ? `<div class="tiun">${gives.map(u => `<span class="un">${u.pic ? pic(u.pic, G.nations[me]) : ''}<span><i>${u.kind}</i> <b>${u.name}</b>${u.res ? ` <span class="rqs">${needRes(G, me, u.res)}</span>` : ''}<em>${u.text}</em></span></span>`).join('')}</div>` : ''}</article>`; }).join('');
  return `<div class="eras">${chips}</div><p class="tknote"><button data-ui="tv:1">이어진 그림으로 보기</button> ${s.era < 7 ? `<b>${ERAS[s.era]} 시대</b> 기술을 <b class="call">${need}개</b> 더 연구하면 ${ERAS[s.era + 1]} 시대가 열립니다` : '모든 시대가 열렸습니다'}${s.goal ? `. 목표: <b class="call">${TECH[s.goal].name}</b>` : ''}${GOALS[guide] ? ` <button data-ui="guide:">${GOALS[guide].name} 승리 가이드 끄기</button>` : ''}</p><div class="tks">${cards}</div>`;
}
