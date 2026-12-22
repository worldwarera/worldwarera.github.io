// 튜토리얼: 진짜 규칙으로 도는 연습 게임에 단계별 안내를 얹는다. 다른 국가는 스스로 움직이지 않는다.
import { createGame, command, addUnit, citiesOf, foundProblem, findPath, eraProgress, itemCost, techCost, atWar, updateFog, TICK } from './sim.js';
import { within, distance } from './hex.js';
import { isPassable, tileYield } from './mapgen.js';
import { UNITS } from './data.js';
import { answer, judge, counterOf, sendOffer } from './diplomacy.js';

export const FOE = 1; // 외교와 전투를 연습할 이웃 국가
const mine = G => citiesOf(G, 0), units = (G, f) => G.units.filter(u => u.owner === 0 && f(u)), army = G => units(G, u => UNITS[u.kind].str && u.kind !== 'scout'), settler = G => units(G, u => u.kind === 'settler')[0];
const scout = G => units(G, u => u.kind === 'scout')[0], target = (T, G) => G.cities.find(c => c.id === T.foeCity), foeName = G => G.nations[FOE].name;
const eul = w => `<b>${w}</b>${(w.charCodeAt(w.length - 1) - 44032) % 28 ? '을' : '를'}`; // 조사

export function createTutorial() {
  const G = createGame({ seed: 'TUTORIAL', size: 'normal', type: 'pangaea', speed: 'normal', players: 8 }), { map } = G, home = G.map.starts[0], T = { at: 0, G, memo: {}, wait: 0 };
  const reach = t => !foundProblem(G, 0, t) && isPassable(map, t) && findPath({ ...G, fog: [new Uint8Array(map.w * map.h).fill(1)] }, 0, 'warrior', home, t).length, rich = t => within(map, t, 1).reduce((s, x) => { const y = tileYield(map, x, 0); return s + y[0] + y[1] + y[2] * 0.5; }, 0);
  const near = r => within(map, home, r).filter(t => distance(map, home, t) >= 4 && reach(t)).sort((a, b) => rich(b) - rich(a));
  T.spot = near(4)[0]; const far = near(7).filter(t => distance(map, t, T.spot) >= 6 && distance(map, home, t) >= 5).sort((a, b) => distance(map, home, a) - distance(map, home, b))[0];
  const s = addUnit(G, 'settler', FOE, far); command(G, FOE, { t: 'found', unit: s.id }); T.foeCity = G.cities.at(-1).id; T.start = scout(G).tile;
  return T;
}
const meet = G => { G.S[0].met.add(FOE); G.S[FOE].met.add(0); }, know = (T, G) => { meet(G); const c = target(T, G); G.known[0].add(c.id); for (const t of within(G.map, c.tile, 1)) G.fog[0][t] ||= 1; G.knownRev[0]++; };
function reinforce(T, G, n) { // 수도와 상대 도시 사이에 지원군을 세운다
  const c = target(T, G), home = mine(G)[0].tile, spots = within(G.map, home, 3).filter(t => t !== home && isPassable(G.map, t) && (G.owner[t] === 0 || G.owner[t] < 0) && !G.units.some(u => u.tile === t)).sort((a, b) => distance(G.map, a, c.tile) - distance(G.map, b, c.tile));
  for (let i = 0; i < n; i++) addUnit(G, 'spearman', 0, spots[i] ?? home); updateFog(G, 0);
}

const replies = (T, G) => { for (const x of G.offers.filter(x => x.to === FOE && G.tick - x.at > 30)) { const v = judge(G, FOE, x), c = counterOf(G, FOE, x, v); if (v >= 0 || x.pact.includes('route') || x.pact.includes('peace')) answer(G, FOE, x.id, true); else if (!c || sendOffer(G, FOE, 0, { ...c, re: x.id }, x.turn + 1)) answer(G, FOE, x.id, false); } }; // 이웃 나라는 제안에 답만 한다
// ctx: 화면 쪽 상태 { sel: 고른 유닛들, city, panel, cam, touch, armed, deal }
// 단계: text = 설명, after = 해낸 뒤에 보여 줄 설명(있으면 '다음'을 기다린다), goals = 직접 해낼 일(없으면 '다음'으로 넘어간다)
// now = 바로 지금 할 일 하나. 화면은 이것을 '지금 할 일' 글과 큰 화살표로 보여 준다
//   { press: [[단추 선택자, 말], ...] } 화면에 있는 첫 단추를 가리킨다  { tile, say } 땅의 칸을 가리킨다  { wait } 기다리면 된다  { gesture, say } 손짓을 보여 준다
const press = (...list) => ({ press: list }), at = (tile, say) => ({ tile, say }), wait = say => ({ wait: say });
const NAMES = { tech: '기술', pol: '정치', dip: '외교', rel: '종교', win: '승리' }, open = p => press([`#tabs [data-ui="panel:${p}"]`, `<b>${NAMES[p]}</b> 단추를 눌러요`]);
const L = x => x.touch ? '눌러요' : '왼쪽 클릭해요', R = x => x.touch ? '눌러요' : '<b>오른쪽</b> 클릭해요';
const pickUnit = (G, x, u, name) => at(u.tile, x.city && G.cities.some(c => c.id === x.city && c.tile === u.tile) ? `도시와 같은 칸이에요. 한 번 더 ${L(x)}` : `${eul(name)} ${L(x)}`);
const capital = (G, x, say) => at(mine(G)[0].tile, say ?? `수도를 ${L(x)}`), pickArmy = (T, G, x) => x.touch ? press(['#tools [data-ui="army"]', '<b>군대</b> 단추를 눌러요']) : at(army(G).at(-1)?.tile, '키보드에서 <kbd>F</kbd> 키를 눌러요');
function trail(T, G) { // 정찰병이 가 볼 만한, 밝은 땅 끝의 칸
  const s = scout(G); if (!s) return null; const home = mine(G)[0].tile;
  return within(G.map, s.tile, 3).filter(t => distance(G.map, t, s.tile) === 3 && G.fog[0][t] && isPassable(G.map, t) && !G.units.some(u => u.tile === t) && findPath(G, 0, 'scout', s.tile, t).length).sort((a, b) => distance(G.map, b, home) - distance(G.map, a, home))[0] ?? null;
}
export const STEPS = [
  { title: '튜토리얼에 온 걸 환영해요', text: () => ['여러분은 작은 나라의 지도자예요. 도시를 키우고, 기술을 연구하고, 다른 나라와 거래하거나 싸워서 이기는 게임이에요.', '여기서는 다른 나라가 먼저 공격하지 않아요. 천천히 눌러 보세요.', '무엇을 할지는 언제나 <b>지금 할 일</b>에 나오고, 누를 곳은 <b>빨간 화살표</b>가 가리켜요.'] },
  { title: '화면 움직이기', text: (T, G, x) => ['세계는 넓어요. 화면을 움직여서 우리 땅 주변을 둘러봐요.', ...(x.touch ? [] : ['키보드 <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd>로도 움직일 수 있어요.']), '길을 잃으면 ' + (x.touch ? '<b>수도</b> 단추를' : '<kbd>스페이스</kbd> 키를') + ' 누르세요. 우리 수도로 돌아와요.'],
    enter: (T, G, x) => { T.memo.cam = { ...x.cam }; T.memo.pan = T.memo.zoom = false; }, now: (T, G, x) => !T.memo.pan ? { gesture: 'drag', say: x.touch ? '한 손가락으로 땅을 끌어요' : '마우스 <b>왼쪽 버튼</b>을 누른 채 땅을 끌어요' } : { gesture: 'zoom', say: x.touch ? '두 손가락을 벌리거나 오므려요' : '마우스 휠을 굴려요' },
    goals: (T, G, x) => { const c = T.memo.cam; T.memo.pan ||= Math.hypot(x.cam.tx - c.tx, x.cam.tz - c.tz) > 2; T.memo.zoom ||= Math.abs(x.cam.tdist - c.tdist) > 1; return [['화면 끌어서 움직이기', T.memo.pan], ['가까이 보거나 멀리 보기', T.memo.zoom]]; } },
  { title: '정찰병 보내기', text: (T, G, x) => ['어두운 곳은 아직 가 보지 않은 땅이에요. 정찰병은 빨라서 길을 밝히기에 좋아요.', `유닛은 모두 똑같이 움직여요. 먼저 유닛을 <b>${x.touch ? '눌러서' : '왼쪽 클릭으로'}</b> 고르고, 갈 곳을 <b>${x.touch ? '눌러요' : '오른쪽 클릭해요'}</b>.`],
    enter: (T, G) => { T.start = scout(G)?.tile; T.memo.trail = trail(T, G); }, now: (T, G, x) => { const s = scout(G); return !s ? null : s.path.length || distance(G.map, s.tile, T.start) >= 2 ? wait('정찰병이 가고 있어요. 도착할 때까지 봐요') : !x.sel.includes(s.id) ? pickUnit(G, x, s, '정찰병') : T.memo.trail === null ? { say: `갈 곳을 ${R(x)}` } : at(T.memo.trail, `여기를 ${R(x)}`); },
    goals: (T, G, x) => { const s = scout(G); T.memo.sel ||= !s || x.sel.includes(s.id); return [['정찰병 고르기', T.memo.sel], ['두 칸 넘게 보내기', !s || distance(G.map, s.tile, T.start) >= 2]]; } },
  { title: '땅과 다섯 가지 자원', text: (T, G, x) => ['도시는 주변 땅에서 다섯 가지를 모아요.', '<b>식량</b>: 모이면 인구가 늘어요.<br><b>생산</b>: 높을수록 유닛과 건물이 빨리 나와요.<br><b>금</b>: 물건을 바로 사거나 거래해요.<br><b>과학</b>: 새 기술을 연구해요.<br><b>문화</b>: 많이 모으면 문화로 이겨요.', `금, 과학, 문화는 맨 위에 늘 보여요. ${x.touch ? '아무것도 고르지 않고 땅을 누르면' : '땅에 마우스를 올리면'} 그 칸에서 나오는 것도 볼 수 있어요.`], show: '.stat', showSay: '우리가 모은 금, 과학, 문화예요' },
  { title: '첫 기술 연구하기', text: () => ['기술을 연구하면 새 유닛, 건물, 정치 제도가 열려요. 연구는 과학이 쌓이면 저절로 끝나요.', '한 번에 하나씩 연구해요. 첫 기술은 <b>불 다루기</b>로 해요.'], after: () => ['<b>불 다루기</b>를 배웠어요. 이제 정치 제도를 바꿀 수 있어요.', '연구가 비어 있으면 과학이 놀아요. 진짜 게임에서는 끝날 때마다 다음 기술을 골라 주세요.'], fast: true,
    now: (T, G, x) => G.S[0].research ? wait('연구하고 있어요. 몇 초만 기다려요') : x.panel !== 'tech' ? open('tech') : press([`[data-do*='"tech":"fire"']`, '<b>불 다루기</b>를 눌러요'], ['.tech.open', '이 기술을 눌러요']), goals: (T, G) => [['기술 하나 연구하기', G.S[0].techs.size > 0]] },
  { title: '개척자 만들기', text: () => ['도시에서 유닛과 건물을 만들어요. 도시를 누르면 만들 수 있는 것이 목록으로 나와요.', '<b>개척자</b>는 새 도시를 세우는 유닛이에요. 도시가 많을수록 나라가 빨리 커져요.'], close: true,
    now: (T, G, x) => mine(G).some(c => c.queue.includes('u:settler')) ? wait('개척자를 만들고 있어요. 몇 초만 기다려요') : !x.city ? capital(G, x) : press([`#city [data-do*='u:settler']`, '<b>개척자</b>를 눌러요']), goals: (T, G) => [['개척자 만들기', !!settler(G) || mine(G).length > 1]] },
  { title: '두 번째 도시 세우기', text: (T, G, x) => ['물과 자원이 가까운 땅이 좋아요. 이번에는 좋은 자리를 골라 두었어요.', '도시끼리는 네 칸 넘게 떨어져야 해요.' + (x.touch ? '' : ' 도시 세우기는 <kbd>B</kbd> 키로도 돼요.')], after: () => ['두 번째 도시가 생겼어요! 색이 칠해진 선 안쪽이 우리 땅이에요.', '도시마다 따로 유닛과 건물을 만들 수 있어요. <b>쉬는 중</b>이라고 뜬 도시는 할 일이 없는 도시예요.'], tick: (T, G) => { if (!settler(G) && mine(G).length < 2) addUnit(G, 'settler', 0, mine(G)[0].tile); },
    now: (T, G, x) => { const s = settler(G); return !s ? null : s.path.length ? wait('개척자가 걸어가고 있어요. 도착할 때까지 기다려요') : !x.sel.includes(s.id) ? pickUnit(G, x, s, '개척자') : s.tile !== T.spot ? at(T.spot, `여기를 ${R(x)}`) : press([`#bottom [data-do*='"found"']`, '<b>도시 세우기</b>를 눌러요']); }, goals: (T, G) => [['새 도시 세우기', mine(G).length > 1]] },
  { title: '건물 짓기와 금 쓰기', text: () => ['건물은 도시를 계속 좋게 만들어요. 예를 들어 <b>기념비</b>는 문화를 늘려 줘요.', '시간이 지나면 저절로 지어지지만, 금을 내면 <b>바로 완성</b>할 수 있어요.'], after: () => ['건물이 완성됐어요. 지은 건물은 지도 위 도시에도 나타나요.', '인구가 늘면 도시의 땅도 저절로 넓어져요. 금은 급할 때 쓰려고 조금 남겨 두는 게 좋아요.'], slow: true, enter: (T, G) => { G.S[0].techs.add('fire'); G.S[0].gold = Math.max(G.S[0].gold, 260); },
    now: (T, G, x) => { const c = mine(G).find(c => c.id === x.city); return !c ? capital(G, x) : c.queue[0]?.startsWith('b:') ? press([`#city [data-do*='"buy"']`, '<b>바로 완성</b>을 눌러요'], ['#city .cur', '다 지어질 때까지 기다려요']) : press([`#city [data-do*='b:monument']`, '<b>기념비</b>를 눌러요'], [`#city [data-do*='b:']`, '이 건물을 눌러요']); }, goals: (T, G) => [['건물 하나 완성하기', mine(G).some(c => c.b.length)]] },
  { title: '다음 시대로 가기', text: () => ['시대는 원시부터 현대까지 8개예요. 시대가 바뀌면 더 센 유닛과 새 건물이 나와요.', '지금 시대의 기술 <b>5개 중 4개</b>를 연구하면 다음 시대가 열려요. 3개는 미리 채워 두었으니 하나만 더 연구해요.'], after: () => ['<b>고대 시대</b>가 열렸어요! 맨 위의 시대 이름 아래 작은 칸에서 다음 시대까지 얼마나 남았는지 볼 수 있어요.', '새 유닛은 새 시대의 기술을 연구하면 나와요.'], fast: true,
    enter: (T, G) => { const s = G.S[0]; for (const id of ['fire', 'farming', 'stone', 'ritual', 'taming']) if (s.era === 0 && eraProgress(G, 0) < 3) s.techs.add(id); if (s.techs.has(s.research)) s.research = null; }, now: (T, G, x) => G.S[0].research ? wait('연구하고 있어요. 몇 초만 기다려요') : x.panel !== 'tech' ? open('tech') : press(['.tech.open', '이 기술을 눌러요']), goals: (T, G) => [['고대 시대 열기', G.S[0].era > 0]] },
  { title: '정치 제도 바꾸기', text: () => ['정치 제도마다 좋아지는 것이 달라요. 지금은 <b>부족 사회</b>이고, 시대가 지나면 군주제, 민주주의 같은 제도가 열려요.', '이번에는 <b>족장제</b>로 바꿔요.'], after: () => ['제도를 바꿨어요. 바꾼 뒤 20초 동안은 나라가 어수선해서 버는 양이 줄어요. 너무 자주 바꾸지 마세요.', '같은 화면 아래쪽의 <b>정책</b>은 금을 내고 골라요. 경제, 군사, 사회에서 하나씩 고를 수 있어요.'], enter: (T, G) => G.S[0].techs.add('fire'),
    now: (T, G, x) => x.panel !== 'pol' ? open('pol') : press([`[data-do*='chiefdom']`, '<b>족장제</b>를 눌러요']), goals: (T, G) => [['제도 바꾸기', G.S[0].gov !== 'tribe']] },
  { title: '종교 만들기', text: () => ['성소와 신전을 지으면 <b>신앙</b>이 쌓이고, 신앙이 모이면 우리만의 종교를 만들 수 있어요. 이번에는 채워 두었어요.', '<b>교리</b>는 종교가 주는 좋은 효과예요. 마음에 드는 것을 하나 골라요.'], after: () => ['우리 종교가 생겼어요! 종교는 가까운 도시로 조금씩 저절로 퍼져요.', '많은 나라가 우리 종교를 믿으면 종교로 이길 수 있어요.'], enter: (T, G) => { const s = G.S[0]; s.techs.add('fire'); s.techs.add('ritual'); s.faith = Math.max(s.faith, 60); },
    now: (T, G, x) => x.panel !== 'rel' ? open('rel') : press([`#panel [data-do*='"religion"']`, '마음에 드는 <b>교리</b>를 눌러요']), goals: (T, G) => [['종교 만들기', G.religions.some(r => r.p === 0)]] },
  { title: '교역로 열기', text: (T, G) => [`이웃 나라 ${eul(foeName(G))} 만났어요. 협상에서는 <b>줄 것</b>과 <b>받을 것</b>을 원하는 만큼 고를 수 있어요.`, '<b>거래 기간</b>에서는 한 번에 끝낼지, 1분마다 나눠서 오래 할지 정해요.', '이번에는 둘 다 금과 과학을 더 버는 <b>교역로</b>를 제안해요.'], after: (T, G) => [`${foeName(G)}에서 받아들였어요! 이제 두 나라 모두 금과 과학을 더 벌어요.`, '상대에게 손해인 제안은 거절당해요. 보내기 전에 창 아래의 <b>상대의 생각</b>을 보면 받아 줄지 알 수 있어요.'], enter: (T, G) => { know(T, G); for (const p of [0, FOE]) G.S[p].techs.add('writing'); }, tick: replies,
    now: (T, G, x) => G.offers.some(o => o.from === 0 && o.to === FOE) ? wait('상대가 생각하고 있어요. 답을 기다려요') : x.panel !== 'dip' ? open('dip') : x.deal?.pact.includes('route') ? press(['#panel [data-ui="dl:send"]', '<b>제안 보내기</b>를 눌러요']) : x.deal ? press(['#panel [data-ui="dl:pact:route"]', '<b>교역로</b>를 눌러요']) : press([`#panel [data-ui="deal:${FOE}"]`, `<b>협상</b>을 눌러요`]), goals: (T, G) => [['교역로 열기', G.S[0].trade.size > 0 || atWar(G, 0, FOE)]] },
  { title: '받은 제안에 답하기', text: (T, G) => [`이번에는 ${foeName(G)}에서 먼저 거래를 제안했어요. 무엇을 주고받는지 읽고 골라요.`, '<b>수락</b>: 그대로 받아들여요.<br><b>역제안</b>: 양을 바꿔서 다시 보내요.<br><b>거절</b>: 받지 않아요.', '정답은 없어요. 마음대로 골라 보세요.'], after: () => ['잘 답했어요. 오래 가는 거래는 외교 화면의 <b>진행 중인 거래</b>에 보여요. 거기서 연장하거나 끊을 수 있어요.', '약속을 중간에 끊으면 상대가 싫어해요.'], enter: (T, G) => { know(T, G); T.memo.sent = 0; T.memo.replied = false; },
    tick: (T, G) => { replies(T, G); if (T.memo.replied || atWar(G, 0, FOE)) { T.memo.replied = true; return; } const x = G.offers.find(x => x.from === FOE && x.to === 0); if (x) T.memo.end = x.end; else if (T.memo.sent && G.tick < T.memo.end) T.memo.replied = true; else { for (const p of [0, FOE]) { G.S[p].gold = Math.max(G.S[p].gold, 120); G.S[p].techs.add('writing'); G.S[p].techs.add('currency'); } T.memo.sent = !sendOffer(G, FOE, 0, { term: 300, per: 60, give: { pg: 20 }, want: { gold: 60 } }); T.memo.end = Infinity; } },
    now: (T, G, x) => x.panel !== 'dip' ? open('dip') : x.deal ? press(['#panel [data-ui="dl:send"]', '양을 바꾸고 <b>보내기</b>를 눌러요'], ['#panel .terms', '주고받을 양을 바꿔 보세요']) : press(['#panel .mail:not(.run) .btns', '셋 중 하나를 눌러요']), goals: (T, G) => [['제안에 답하기', !!T.memo.replied]] },
  { title: '선교사 보내기', text: () => ['종교는 저절로 퍼지지만, <b>선교사</b>를 보내면 훨씬 빨라요.', '선교사는 신앙을 써서 불러요. 다른 나라 도시로 보내면 그곳 사람들에게 우리 종교를 알려요.'], after: (T, G) => [`${target(T, G).name}에 우리 종교가 퍼지기 시작했어요. 도시 이름 옆의 작은 그림이 그 도시가 가장 많이 믿는 종교예요.`, '선교사는 여러 번 전도할 수 있고, 횟수를 다 쓰면 사라져요.'], close: true, enter: (T, G) => { know(T, G); const c = mine(G)[0]; if (!c.b.includes('shrine')) { c.b.push('shrine'); G.cityRev++; } if (!G.religions.length) { G.S[0].techs.add('ritual'); G.S[0].faith = 60; command(G, 0, { t: 'religion', id: 'harvest' }); } G.S[0].faith = Math.max(G.S[0].faith, 90); },
    tick: (T, G) => { if (!units(G, u => u.kind === 'missionary').length) G.S[0].faith = Math.max(G.S[0].faith, 90); }, now: (T, G, x) => { const u = units(G, u => u.kind === 'missionary')[0]; return !u ? x.panel !== 'rel' ? open('rel') : press([`#panel [data-do*='"missionary"']`, '<b>선교사 부르기</b>를 눌러요']) : u.path.length || u.mission ? wait('선교사가 가고 있어요. 도착할 때까지 기다려요') : !x.sel.includes(u.id) ? pickUnit(G, x, u, '선교사') : at(target(T, G).tile, `이 도시를 ${R(x)}`); },
    goals: (T, G) => { T.memo.monk ||= units(G, u => u.kind === 'missionary').length > 0; return [['선교사 부르기', !!T.memo.monk], ['이웃 도시에 전도하기', (target(T, G).f[0] ?? 0) >= 20 || target(T, G).owner === 0 || atWar(G, 0, FOE)]]; } },
  { title: '동맹, 협박, 보호국, 식민지', text: () => ['외교 화면에서는 이런 일도 할 수 있어요.', '<b>동맹</b>: 서로 본 땅을 함께 보고, 공격받으면 같이 싸워요.<br><b>협박</b>: 우리가 훨씬 세면 금을 내놓으라고 할 수 있어요.<br><b>보호국</b>: 번 금의 일부를 바치고, 대신 큰 나라가 지켜 줘요.<br><b>식민지</b>: 더 많이 바치고 자원도 나눠요.<br><b>독립</b>: 너무 많이 걷으면 독립 전쟁이 일어나요. 조공을 낮추면 잠잠해져요.'], close: true },
  { title: '군대 한꺼번에 고르기', text: (T, G, x) => ['이제 전투를 배워요. <b>창병 다섯 부대</b>를 보내 드렸어요. 하나씩 고르면 오래 걸리니 한꺼번에 골라요.', x.touch ? '일부만 고르고 싶으면 <b>여럿</b>을 누르고 땅을 끌어요. 상자 안의 유닛이 골라져요.' : '일부만 고르고 싶으면 <kbd>Shift</kbd>를 누른 채 끌어요. 상자 안의 유닛이 골라져요.'], close: true, enter: (T, G) => reinforce(T, G, 5), now: pickArmy, goals: (T, G, x) => [['유닛 세 부대 넘게 고르기', army(G).filter(u => x.sel.includes(u.id)).length >= 3]] },
  { title: '전쟁 선포하기', text: (T, G) => ['전쟁을 선포해야 다른 나라를 공격할 수 있어요. 선포하면 교역이 끊기고, 다른 나라들도 우리를 덜 좋아해요.', '실수로 누르지 않게 <b>두 번</b> 눌러야 해요. 연습이니 걱정하지 마세요.'], enter: (T, G) => know(T, G),
    now: (T, G, x) => x.panel !== 'dip' ? open('dip') : x.deal ? press(['[data-ui="dl:back"]', '먼저 뒤로 가요']) : press([`[data-do='{"t":"war","to":${FOE}}']`, x.armed === 'war' + FOE ? '<b>한 번 더</b> 눌러요' : '<b>전쟁 선포</b>를 눌러요']), goals: (T, G) => [['전쟁 선포하기', atWar(G, 0, FOE)]] },
  { title: '도시 빼앗기', text: (T, G, x) => ['군대를 적의 도시로 보내면 가까이 가서 저절로 싸워요. 도시의 체력이 다 떨어지면 우리 것이 돼요.', '궁수와 대포는 멀리서 쏴요. 도시에 들어가는 일은 창병처럼 가까이에서 싸우는 유닛이 해요.'], after: (T, G) => [`${eul(target(T, G).name)} 차지했어요! 이제 깃발도 우리 것으로 바뀌었어요.`, '여러 부대가 함께 가야 덜 다쳐요. 다친 유닛은 우리 땅에서 쉬면 체력이 돌아와요.'], close: true,
    enter: (T, G) => { know(T, G); if (!atWar(G, 0, FOE)) command(G, 0, { t: 'war', to: FOE }); }, tick: (T, G) => { const c = target(T, G); if (c.owner !== 0) { c.hp = Math.min(c.hp, 170); if (army(G).length < 3) reinforce(T, G, 3); } },
    now: (T, G, x) => { const a = army(G), c = target(T, G), going = a.filter(u => u.path.length || distance(G.map, u.tile, c.tile) <= 1).length; return going >= 3 ? wait('군대가 가서 싸우고 있어요. 도시를 차지할 때까지 봐요') : a.filter(u => x.sel.includes(u.id)).length < Math.min(3, a.length) ? pickArmy(T, G, x) : at(c.tile, `이 도시를 ${R(x)}`); }, goals: (T, G) => [['도시 차지하기', target(T, G).owner === 0]] },
  { title: '평화 맺기', text: (T, G) => ['싸움을 멈추려면 상대에게 평화를 제안해요. 상대가 받아들이면 전쟁이 끝나요.', '이기고 있을 때는 금을 달라고 할 수도 있어요.'], after: () => ['전쟁이 끝났어요. 다시 거래하고 교역로를 열 수 있어요.', '전쟁이 길어지면 유닛도 금도 많이 잃어요. 목표를 이루면 평화를 맺는 게 좋아요.'], enter: know, tick: replies,
    now: (T, G, x) => G.offers.some(o => o.from === 0 && o.to === FOE) ? wait('상대가 생각하고 있어요. 답을 기다려요') : x.panel !== 'dip' ? open('dip') : x.deal ? press(['[data-ui="dl:back"]', '먼저 뒤로 가요']) : press([`[data-do='{"t":"peace","to":${FOE}}']`, '<b>평화 제안</b>을 눌러요']), goals: (T, G) => [['평화 맺기', !atWar(G, 0, FOE)]] },
  { title: '이기는 방법 다섯 가지', text: () => ['하나만 먼저 이루면 이겨요.', '<b>정복</b>: 다른 나라의 수도를 많이 차지해요.<br><b>과학</b>: 현대 기술을 모두 연구하고 우주 계획 세 가지를 끝내요.<br><b>문화</b>: 문화를 가장 많이 모아요.<br><b>종교</b>: 많은 나라가 우리 종교를 믿게 해요.<br><b>외교</b>: 국제 회의에서 두 번 연속 절반 넘는 표를 얻어요.'], after: () => ['여기서 누가 앞서는지 언제나 볼 수 있어요.', '처음에는 하나를 정해서 밀고 가는 게 쉬워요. 싸움이 싫으면 과학이나 문화를 골라 보세요.'], now: () => open('win'), goals: (T, G, x) => { T.memo.win ||= x.panel === 'win'; return [['승리 화면 열어 보기', T.memo.win]]; } },
  { title: '알아 두면 좋은 것', text: (T, G, x) => ['<b>개량</b>: 새 기술을 얻으면 옛 유닛을 금으로 새 유닛으로 바꿔요.<br><b>특별한 자원</b>: 기병은 말, 전차는 석유가 우리 땅에 있어야 해요.<br><b>바다</b>: 항해술을 연구하면 유닛이 배를 타고 얕은 바다를 건너요.<br><b>유지비</b>: 유닛이 너무 많으면 금이 줄어요.<br><b>쉬는 유닛</b>: ' + (x.touch ? '<b>쉬는 유닛</b> 단추가' : '<kbd>Tab</kbd> 키가') + ' 할 일이 없는 유닛을 찾아 줘요.'], close: true },
  { title: '튜토리얼을 마쳤어요', text: () => ['이제 진짜 게임을 할 준비가 됐어요. <b>처음 5분</b>은 이렇게 해 보세요.', '1. 정찰병을 보내서 주변을 밝혀요.<br>2. 기술을 하나 골라 연구해요.<br>3. 개척자를 만들어 도시를 두세 개 세워요.<br>4. 창병을 만들어 도시를 지켜요. 진짜 게임의 AI 나라들은 먼저 공격하기도 해요.', '헷갈리면 <b>?</b>를 누르세요. 친구와는 <b>고정방</b>에서 만나면 편해요.'], last: true },
];
export function enterStep(T, i, x) { T.at = i; T.wait = 0; T.done = false; for (const k of ['sel', 'win', 'monk']) T.memo[k] = false; STEPS[i].enter?.(T, T.G, x); }
export const nowOf = (T, x) => STEPS[T.at].now?.(T, T.G, x) ?? null;
export const goalsOf = (T, x) => STEPS[T.at].goals?.(T, T.G, x) ?? null;
// 연습이 지루하지 않게 생산과 연구를 빠르게 돌린다. 규칙 계산 한 번마다 부른다
export function tutorTick(T) {
  const { G } = T, st = STEPS[T.at], s = G.S[0]; st.tick?.(T, G);
  for (const c of mine(G)) if (c.queue.length) c.progress += itemCost(G, 0, c.queue[0]) / (st.slow ? 25 : 7) * TICK;
  if (st.fast && s.research) s.sci += techCost(G, 0, s.research) / 7 * TICK;
}
