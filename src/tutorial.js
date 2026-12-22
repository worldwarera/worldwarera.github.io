// 튜토리얼: 진짜 규칙으로 도는 연습 게임에 단계별 안내를 얹는다. 다른 국가는 스스로 움직이지 않는다.
import { createGame, command, addUnit, citiesOf, foundProblem, findPath, eraProgress, itemCost, techCost, atWar, updateFog, TICK } from './sim.js';
import { within, distance } from './hex.js';
import { isPassable, tileYield } from './mapgen.js';
import { UNITS } from './data.js';
import { answer, judge, counterOf, sendOffer } from './diplomacy.js';

export const FOE = 1; // 외교와 전투를 연습할 이웃 국가
const mine = G => citiesOf(G, 0), units = (G, f) => G.units.filter(u => u.owner === 0 && f(u)), army = G => units(G, u => UNITS[u.kind].str && u.kind !== 'scout'), settler = G => units(G, u => u.kind === 'settler')[0];
const scout = G => units(G, u => u.kind === 'scout')[0], target = (T, G) => G.cities.find(c => c.id === T.foeCity), tab = p => `[data-ui="panel:${p}"]`, foeName = G => G.nations[FOE].name;
const openCity = [(T, G) => `[data-ui="city:${mine(G)[0].id}"]`];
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
// ctx: 화면 쪽 상태 { sel: 고른 유닛들, city, panel, cam }
// goals가 있으면 직접 해내야 넘어가고, 없으면 '다음'을 눌러 넘어간다. hold는 해낸 뒤에도 '다음'을 기다린다. point는 빛낼 단추(앞쪽 우선), mark는 화살표를 띄울 칸
export const STEPS = [
  { title: '튜토리얼에 온 걸 환영해요', text: () => ['작은 나라 하나를 직접 움직이며 배워요. 10분쯤 걸려요.', '여기서는 다른 나라가 먼저 공격하지 않으니 마음 편히 눌러 보세요.', '<b>반짝이는 단추</b>와 <b>노란 화살표</b>를 따라가면 돼요.'] },
  { title: '화면 움직이기', text: (T, G, x) => x.touch ? ['땅을 <b>한 손가락으로 끌면</b> 화면이 움직여요.', '<b>두 손가락</b>을 벌리거나 오므리면 가까이, 멀리 볼 수 있어요.'] : ['땅을 <b>왼쪽 버튼으로 끌면</b> 화면이 움직여요. W A S D 키도 돼요.', '<b>마우스 휠</b>로 가까이, 멀리 볼 수 있어요.'],
    enter: (T, G, x) => { T.memo.cam = { ...x.cam }; T.memo.pan = T.memo.zoom = false; }, goals: (T, G, x) => { const c = T.memo.cam; T.memo.pan ||= Math.hypot(x.cam.tx - c.tx, x.cam.tz - c.tz) > 2; T.memo.zoom ||= Math.abs(x.cam.tdist - c.tdist) > 1; return [['화면을 끌어서 움직이기', T.memo.pan], [x.touch ? '두 손가락으로 확대하거나 축소하기' : '휠로 확대하거나 축소하기', T.memo.zoom]]; } },
  { title: '정찰병 보내기', text: (T, G, x) => ['어두운 곳은 아직 가 보지 않은 땅이에요.', x.touch ? '유닛을 <b>눌러서</b> 고르고, 갈 곳을 <b>한 번 더 눌러요</b>. 밝은 땅 가장자리로 보내 보세요.' : '유닛을 <b>왼쪽 클릭</b>해서 고르고, 갈 곳을 <b>오른쪽 클릭</b>해요. 밝은 땅 가장자리로 보내 보세요.'],
    enter: (T, G) => { T.start = scout(G)?.tile; }, mark: (T, G) => scout(G)?.tile, goals: (T, G, x) => { const s = scout(G); T.memo.sel ||= !s || x.sel.includes(s.id); return [['정찰병 고르기', T.memo.sel], ['두 칸 넘게 보내기', !s || distance(G.map, s.tile, T.start) >= 2]]; } },
  { title: '땅과 다섯 가지 자원', text: (T, G, x) => [`${x.touch ? '아무것도 고르지 않고 땅을 누르면' : '땅에 마우스를 올리면'} 그 칸에서 나오는 것이 보여요. 도시는 주변 땅에서 이것을 모아요.`, '<b>식량</b>이 모이면 인구가 늘고, <b>생산</b>이 높으면 유닛과 건물이 빨리 나와요.', '<b>금</b>은 물건을 바로 사는 데, <b>과학</b>은 기술 연구에 써요. <b>문화</b>를 많이 모으면 문화 승리에 가까워져요.', '금, 과학, 문화는 맨 위에 보여요.'], point: ['.stat'] },
  { title: '첫 기술 연구하기', text: () => ['기술을 연구하면 새 유닛, 건물, 정치 제도가 열려요.', '위쪽 <b>기술</b>을 열고 <b>불 다루기</b>를 골라요.'], fast: true, point: [`[data-do*='"tech":"fire"']`, tab('tech')], goals: (T, G) => [['기술 하나 연구하기', G.S[0].techs.size > 0]] },
  { title: '개척자 만들기', text: () => ['도시에서는 유닛과 건물을 만들어요. <b>수도를 누르고</b> 목록에서 <b>개척자</b>를 눌러요.', '개척자는 새 도시를 세우는 유닛이에요.'], close: true, point: [`#city [data-do*='u:settler']`, ...openCity], mark: (T, G, x) => x.city ? null : mine(G)[0].tile, goals: (T, G) => [['개척자 만들기', !!settler(G) || mine(G).length > 1]] },
  { title: '두 번째 도시 세우기', text: (T, G, x) => [`개척자를 고르고 <b>노란 화살표가 있는 칸</b>을 ${x.touch ? '눌러요' : '오른쪽 클릭해요'}.`, `도착하면 아래의 <b>도시 세우기</b>를 ${x.touch ? '눌러요' : '누르거나 B 키를 눌러요'}. 도시끼리는 4칸 넘게 떨어져야 해요.`], tick: (T, G) => { if (!settler(G) && mine(G).length < 2) addUnit(G, 'settler', 0, mine(G)[0].tile); },
    point: [`#bottom [data-do*='"found"']`], mark: (T, G, x) => { const s = settler(G); return !s ? null : x.sel.includes(s.id) ? s.tile === T.spot ? null : T.spot : s.tile; }, goals: (T, G) => [['새 도시 세우기', mine(G).length > 1]] },
  { title: '건물 짓기와 금 쓰기', text: () => ['건물은 도시를 계속 좋게 만들어요. 도시를 골라 <b>기념비</b> 같은 건물을 눌러요.', '기다려도 되지만, 금이 있으면 <b>바로 완성</b>을 눌러 바로 끝낼 수 있어요.', '인구가 늘면 도시의 땅도 저절로 넓어져요.'], slow: true, enter: (T, G) => { G.S[0].techs.add('fire'); G.S[0].gold = Math.max(G.S[0].gold, 260); }, point: [`#city [data-do*='"buy"']`, `#city [data-do*='b:']`, ...openCity], goals: (T, G) => [['건물 하나 완성하기', mine(G).some(c => c.b.length)]] },
  { title: '다음 시대로 가기', text: () => ['시대는 원시부터 현대까지 8개예요. 지금 시대의 기술 <b>5개 중 4개</b>를 연구하면 다음 시대가 열려요.', '3개는 채워 두었어요. <b>기술</b>에서 하나만 더 연구해 보세요.'], fast: true,
    enter: (T, G) => { const s = G.S[0]; for (const id of ['fire', 'farming', 'stone', 'ritual', 'taming']) if (s.era === 0 && eraProgress(G, 0) < 3) s.techs.add(id); if (s.techs.has(s.research)) s.research = null; }, point: ['.tech.open', tab('tech')], goals: (T, G) => [['고대 시대 열기', G.S[0].era > 0]] },
  { title: '정치 제도 바꾸기', text: () => ['제도마다 좋아지는 것이 달라요. 시대가 지나면 군주제, 민주주의 같은 제도가 열려요.', '<b>정치</b>를 열고 <b>족장제</b>를 골라요. 바꾼 뒤 20초 동안은 혼란이 와서 버는 양이 줄어요.', '아래쪽의 <b>정책</b>은 금을 내고 바꿔요.'], enter: (T, G) => G.S[0].techs.add('fire'), point: [`[data-do*='chiefdom']`, tab('pol')], goals: (T, G) => [['제도 바꾸기', G.S[0].gov !== 'tribe']] },
  { title: '종교 만들기', text: () => ['<b>신앙</b>을 모으면 우리만의 종교를 만들 수 있어요. 성소와 신전을 지으면 신앙이 쌓여요. 이번에는 채워 두었어요.', '<b>종교</b>를 열고 마음에 드는 <b>교리</b>를 골라요. 종교를 믿는 나라는 모두 교리의 효과를 받아요.'], enter: (T, G) => { const s = G.S[0]; s.techs.add('fire'); s.techs.add('ritual'); s.faith = Math.max(s.faith, 60); }, point: [`#panel [data-do*='"religion"']`, tab('rel')], goals: (T, G) => [['종교 만들기', G.religions.some(r => r.p === 0)]] },
  { title: '교역로 열기', text: (T, G) => [`이웃 나라 ${eul(foeName(G))} 만났어요. <b>외교</b>를 열고 <b>${foeName(G)}</b>의 <b>협상</b>을 눌러요.`, '줄 것과 받을 것을 원하는 만큼 고를 수 있어요. 위쪽의 <b>거래 기간</b>에서 한 번에 끝낼지, 1분마다처럼 나눠서 오래 할지도 정해요.', '이번에는 약속에서 <b>교역로</b>를 고르고 <b>제안 보내기</b>를 눌러요.', '교역로가 있으면 둘 다 금과 과학을 더 벌어요.'], enter: (T, G) => { know(T, G); for (const p of [0, FOE]) G.S[p].techs.add('writing'); }, tick: replies,
    point: ['#panel [data-ui="dl:send"]', '#panel [data-ui="dl:pact:route"]', `#panel [data-ui="deal:${FOE}"]`, tab('dip')], goals: (T, G) => [['교역로 열기', G.S[0].trade.size > 0 || atWar(G, 0, FOE)]] },
  { title: '받은 제안에 답하기', text: (T, G) => [`이번에는 ${foeName(G)}에서 거래를 제안했어요. <b>외교</b>를 열어 보세요.`, '<b>수락</b>하거나 <b>거절</b>할 수 있고, <b>역제안</b>을 누르면 양을 바꿔 다시 보낼 수 있어요. 마음대로 해 보세요.', '오래 가는 거래는 <b>진행 중인 거래</b>에 보여요. 거기서 연장하거나 끊을 수 있어요.'], enter: (T, G) => { know(T, G); T.memo.sent = 0; T.memo.replied = false; },
    tick: (T, G) => { replies(T, G); if (T.memo.replied || atWar(G, 0, FOE)) { T.memo.replied = true; return; } const x = G.offers.find(x => x.from === FOE && x.to === 0); if (x) T.memo.end = x.end; else if (T.memo.sent && G.tick < T.memo.end) T.memo.replied = true; else { for (const p of [0, FOE]) { G.S[p].gold = Math.max(G.S[p].gold, 120); G.S[p].techs.add('writing'); G.S[p].techs.add('currency'); } T.memo.sent = !sendOffer(G, FOE, 0, { term: 300, per: 60, give: { pg: 20 }, want: { gold: 60 } }); T.memo.end = Infinity; } }, point: [`#panel .mail .main`, tab('dip')], goals: (T, G) => [['제안에 답하기', !!T.memo.replied]] },
  { title: '선교사 보내기', text: (T, G, x) => ['종교는 가까운 도시로 저절로 퍼지지만, <b>선교사</b>를 보내면 훨씬 빨라요.', `<b>종교</b>에서 <b>선교사 부르기</b>를 누르고, 선교사를 골라 화살표가 있는 ${eul(target(T, G).name)} ${x.touch ? '눌러요' : '오른쪽 클릭해요'}.`], close: true, enter: (T, G) => { know(T, G); const c = mine(G)[0]; if (!c.b.includes('shrine')) { c.b.push('shrine'); G.cityRev++; } if (!G.religions.length) { G.S[0].techs.add('ritual'); G.S[0].faith = 60; command(G, 0, { t: 'religion', id: 'harvest' }); } G.S[0].faith = Math.max(G.S[0].faith, 90); },
    tick: (T, G) => { if (!units(G, u => u.kind === 'missionary').length) G.S[0].faith = Math.max(G.S[0].faith, 90); }, point: [(T, G) => units(G, u => u.kind === 'missionary').length ? '#none' : `#panel [data-do*='"missionary"']`, (T, G) => units(G, u => u.kind === 'missionary').length ? '#none' : tab('rel')], mark: (T, G, x) => { const u = units(G, u => u.kind === 'missionary')[0]; return !u ? null : x.sel.includes(u.id) ? target(T, G).tile : u.tile; },
    goals: (T, G) => { T.memo.monk ||= units(G, u => u.kind === 'missionary').length > 0; return [['선교사 부르기', !!T.memo.monk], ['이웃 도시에 전도하기', (target(T, G).f[0] ?? 0) >= 20 || target(T, G).owner === 0 || atWar(G, 0, FOE)]]; } },
  { title: '동맹, 협박, 보호국, 식민지', text: () => ['<b>동맹</b>: 서로의 시야를 함께 보고, 한쪽이 공격받으면 함께 싸워요.', '<b>협박</b>: 힘이 훨씬 세면 금이나 보호국이 되라고 요구할 수 있어요.', '<b>보호국</b>: 번 금의 일부를 바치는 대신 종주국이 지켜 줘요. <b>식민지</b>는 더 많이 바치고 자원도 나눠요.', '<b>독립</b>: 속한 나라의 독립심이 커지면 독립 전쟁을 일으켜요. 조공을 낮추면 독립심이 줄어요.', '모두 <b>외교</b> 화면에서 할 수 있어요.'], close: true },
  { title: '군대 한꺼번에 고르기', text: (T, G, x) => ['전투를 배울 차례예요. <b>창병 다섯 부대</b>를 보내 드렸어요.', x.touch ? '<b>군대</b>를 누르면 모든 군대를 골라요. <b>여럿</b>을 누르고 땅을 끌면 상자 안의 유닛만 골라요.' : '<b>Shift를 누른 채 끌면</b> 상자 안의 유닛을 한꺼번에 골라요. <b>F</b> 키는 모든 군대를 골라요.'], point: ['#tools [data-ui="army"]'], close: true, enter: (T, G) => reinforce(T, G, 5), mark: (T, G, x) => x.sel.length >= 3 ? null : army(G).at(-1)?.tile, goals: (T, G, x) => [['유닛 세 부대 넘게 고르기', army(G).filter(u => x.sel.includes(u.id)).length >= 3]] },
  { title: '전쟁 선포하기', text: (T, G) => ['전쟁을 선포해야 싸울 수 있어요. 선포하면 교역이 끊기고 다른 나라들도 나를 덜 좋아해요.', `<b>외교</b>에서 <b>${foeName(G)}</b>의 <b>전쟁 선포</b>를 <b>두 번</b> 눌러요. 연습이니 괜찮아요.`], enter: (T, G) => know(T, G), point: [`[data-do='{"t":"war","to":${FOE}}']`, tab('dip')], goals: (T, G) => [['전쟁 선포하기', atWar(G, 0, FOE)]] },
  { title: '도시 빼앗기', text: (T, G, x) => [`${x.touch ? '<b>군대</b>를 눌러 고르고' : '군대를 고르고(F 키)'} 화살표가 있는 ${eul(target(T, G).name)} ${x.touch ? '눌러요' : '오른쪽 클릭해요'}. 가까이 가면 저절로 싸워요.`, '도시의 체력이 다 떨어지면 차지해요. 궁수나 대포는 멀리서 쏘지만, 도시에 들어가는 것은 가까이에서 싸우는 유닛만 할 수 있어요.'], close: true,
    enter: (T, G) => { know(T, G); if (!atWar(G, 0, FOE)) command(G, 0, { t: 'war', to: FOE }); }, tick: (T, G) => { const c = target(T, G); if (c.owner !== 0) { c.hp = Math.min(c.hp, 170); if (army(G).length < 3) reinforce(T, G, 3); } }, mark: (T, G) => target(T, G).tile, goals: (T, G) => [['도시 차지하기', target(T, G).owner === 0]] },
  { title: '평화 맺기', text: (T, G) => ['싸움을 멈추려면 평화를 제안해요. 상대가 받아들이면 전쟁이 끝나요.', `<b>외교</b>에서 <b>${foeName(G)}</b>에 <b>평화 제안</b>을 눌러요.`], enter: know, tick: replies, point: [`[data-do='{"t":"peace","to":${FOE}}']`, tab('dip')], goals: (T, G) => [['평화 맺기', !atWar(G, 0, FOE)]] },
  { title: '이기는 방법 다섯 가지', text: () => ['<b>정복</b>: 다른 나라의 수도를 많이 차지해요.', '<b>과학</b>: 현대 기술을 모두 연구하고 우주 계획 세 가지를 끝내요.', '<b>문화</b>: 문화를 가장 많이 모아요.', '<b>종교</b>: 우리 종교를 많은 나라가 믿게 해요.', '<b>외교</b>: 국제 회의 투표에서 두 번 연속 과반을 얻어요.', '<b>승리</b>를 열면 누가 앞서는지 볼 수 있어요. 다 봤으면 다음을 누르세요.'], hold: true, point: [tab('win')], goals: (T, G, x) => { T.memo.win ||= x.panel === 'win'; return [['승리 화면 열어 보기', T.memo.win]]; } },
  { title: '알아 두면 좋은 것', text: (T, G, x) => ['<b>개량</b>: 새 기술을 얻으면 옛 유닛을 금으로 새 유닛으로 바꿀 수 있어요.', '<b>특별한 자원</b>: 기병은 말, 전차는 석유처럼 영토 안에 자원이 있어야 하는 유닛이 있어요.', '<b>바다</b>: 항해술을 연구하면 유닛이 배를 타고 얕은 바다를 건너요.', '<b>유지비</b>: 유닛이 너무 많으면 금이 줄어요.', '<b>쉬는 중</b>이라고 뜬 도시는 만들 것을 정해 주세요. ' + (x.touch ? '<b>쉬는 유닛</b>은 할 일이 없는 유닛을 찾아 줘요.' : 'Tab 키는 쉬는 유닛을 찾아 줘요.')], close: true },
  { title: '튜토리얼을 마쳤어요', text: () => ['이제 진짜 게임을 할 준비가 됐어요. 진짜 게임에서는 AI 나라들도 땅을 넓히고 전쟁을 걸어 와요. 수도에 군대를 조금 남겨 두세요.', '조작이 헷갈리면 위쪽 <b>?</b>를 누르세요.', '처음에는 <b>혼자 하기</b>로 한 판 해 보고, 친구와는 <b>고정방</b>에서 만나면 편해요.'], last: true },
];
export function enterStep(T, i, x) { T.at = i; T.wait = 0; for (const k of ['sel', 'win', 'monk']) T.memo[k] = false; STEPS[i].enter?.(T, T.G, x); }
export const goalsOf = (T, x) => STEPS[T.at].goals?.(T, T.G, x) ?? null;
// 연습이 지루하지 않게 생산과 연구를 빠르게 돌린다. 규칙 계산 한 번마다 부른다
export function tutorTick(T) {
  const { G } = T, st = STEPS[T.at], s = G.S[0]; st.tick?.(T, G);
  for (const c of mine(G)) if (c.queue.length) c.progress += itemCost(G, 0, c.queue[0]) / (st.slow ? 25 : 7) * TICK;
  if (st.fast && s.research) s.sci += techCost(G, 0, s.research) / 7 * TICK;
}
