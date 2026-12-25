// 게임 내용(시대, 기술, 유닛, 건물, 정치)을 모아 둔 표. 숫자 조절은 여기서 한다.
export const ERAS = ['원시', '고대', '고전', '중세', '르네상스', '근대', '세계대전', '현대'];
export const ERA_NEED = 4; // 시대마다 기술 5개 중 4개를 연구하면 다음 시대로 간다

// 기술: [키, 이름, 시대, 먼저 필요한 기술]
export const TECHS = [
  ['fire', '불 다루기', 0, ''], ['farming', '농경', 0, ''], ['taming', '목축', 0, ''], ['stone', '석기', 0, ''], ['ritual', '제사', 0, 'fire'],
  ['bronze', '청동기', 1, 'fire,stone'], ['writing', '문자', 1, 'ritual'], ['riding', '기마술', 1, 'taming'], ['masonry', '석공술', 1, 'stone'], ['kingship', '왕권', 1, 'ritual'],
  ['ironwork', '제철', 2, 'bronze'], ['currency', '화폐', 2, 'writing'], ['philosophy', '철학', 2, 'writing'], ['sailing', '항해술', 2, 'masonry'], ['engineering', '토목 공학', 2, 'masonry'],
  ['feudalism', '봉건 제도', 3, 'kingship,ironwork'], ['theology', '신학', 3, 'philosophy'], ['steel', '강철 제련', 3, 'ironwork,riding'], ['guild', '길드', 3, 'currency'], ['machinery', '기계', 3, 'engineering'],
  ['gunpowder', '화약', 4, 'steel'], ['printing', '인쇄술', 4, 'theology,machinery'], ['navigation', '원양 항해', 4, 'sailing'], ['banking', '은행업', 4, 'guild'], ['astronomy', '천문학', 4, 'philosophy'],
  ['steam', '증기 기관', 5, 'machinery'], ['industry', '산업화', 5, 'banking,steam'], ['rifling', '강선', 5, 'gunpowder'], ['enlighten', '계몽사상', 5, 'printing'], ['medicine', '근대 의학', 5, 'astronomy'],
  ['combustion', '내연 기관', 6, 'industry'], ['flight', '비행', 6, 'steam'], ['electric', '전기', 6, 'industry'], ['massarmy', '총력전', 6, 'rifling'], ['ideology', '이념', 6, 'enlighten'],
  ['computer', '컴퓨터', 7, 'electric'], ['rocketry', '로켓 공학', 7, 'flight'], ['nuclear', '원자력', 7, 'electric'], ['massmedia', '대중 매체', 7, 'electric,ideology'], ['globalism', '세계화', 7, 'ideology'],
].map(([id, name, era, req]) => ({ id, name, era, req: req ? req.split(',') : [] }));
export const TECH = Object.fromEntries(TECHS.map((t, i) => [t.id, Object.assign(t, { i })]));
export const TECH_COST = [30, 130, 460, 1250, 2900, 5000, 8000, 10500];

// 유닛: pack 한 칸에 뭉치는 최대 수(없으면 보병류로 10), str 전투력, hp 체력, rate 몇 초마다 때리는지, hit 한 번에 주는 피해의 배율, range 사거리(없으면 근접), dom 이동 영역(land/sea/air), siege 도시 공격 배율, res 필요한 자원, up 개량하면 되는 유닛
export const UNITS = {
  scout: { name: '정찰병', str: 4, hp: 60, rate: 2, hit: 0.8, speed: 1.25, sight: 3, cost: 12 },
  settler: { name: '개척자', str: 0, hp: 60, speed: 0.75, sight: 2, cost: 34 },
  warrior: { name: '전사', str: 8, hp: 90, rate: 1.8, hit: 0.9, speed: 0.8, sight: 2, cost: 16, up: 'swordsman' },
  archer: { name: '궁수', str: 9, hp: 80, rate: 1.6, hit: 1, range: 2, speed: 0.8, sight: 2, cost: 24, tech: 'taming', up: 'crossbow' },
  spearman: { name: '창병', str: 13, hp: 120, rate: 2.2, hit: 1.05, speed: 0.8, sight: 2, cost: 26, tech: 'bronze', up: 'pikeman' },
  horseman: { name: '기병', pack: 5, str: 15, hp: 115, rate: 1.5, hit: 0.85, speed: 1.4, sight: 3, cost: 36, tech: 'riding', res: 'horse', up: 'knight' },
  swordsman: { name: '검병', str: 21, hp: 125, rate: 1.6, hit: 0.95, speed: 0.8, sight: 2, cost: 42, tech: 'ironwork', res: 'iron', up: 'musketeer' },
  catapult: { name: '투석기', pack: 4, str: 14, hp: 80, rate: 4, hit: 2.3, range: 2, siege: 3, speed: 0.55, sight: 2, cost: 50, tech: 'engineering', up: 'cannon' },
  galley: { name: '갤리선', pack: 4, hold: 5, str: 19, hp: 160, rate: 2.6, hit: 1.2, range: 2, speed: 1.2, sight: 3, cost: 46, tech: 'sailing', dom: 'sea', up: 'frigate' },
  pikeman: { name: '장창병', str: 28, hp: 145, rate: 2.2, hit: 1.05, speed: 0.8, sight: 2, cost: 56, tech: 'feudalism', up: 'musketeer' },
  crossbow: { name: '석궁병', str: 24, hp: 110, rate: 2.6, hit: 1.65, range: 2, speed: 0.8, sight: 2, cost: 58, tech: 'machinery', up: 'musketeer' },
  knight: { name: '기사', pack: 5, str: 36, hp: 150, rate: 1.6, hit: 0.95, speed: 1.4, sight: 3, cost: 74, tech: 'steel', res: 'horse', up: 'cavalry' },
  musketeer: { name: '머스킷병', str: 42, hp: 130, rate: 3, hit: 1.5, speed: 0.8, sight: 2, cost: 86, tech: 'gunpowder', up: 'rifleman' },
  cannon: { name: '대포', pack: 4, str: 32, hp: 110, rate: 4, hit: 2, range: 2, siege: 3, speed: 0.6, sight: 2, cost: 100, tech: 'gunpowder', res: 'iron', up: 'artillery' },
  frigate: { name: '범선', pack: 3, hold: 10, str: 40, hp: 240, rate: 2.8, hit: 1.4, range: 2, siege: 1.5, speed: 1.3, sight: 3, cost: 110, tech: 'navigation', dom: 'sea', up: 'battleship' },
  rifleman: { name: '소총병', str: 58, hp: 140, rate: 2.2, hit: 1.1, speed: 0.85, sight: 2, cost: 130, tech: 'rifling', up: 'infantry' },
  cavalry: { name: '경기병', pack: 5, str: 55, hp: 160, rate: 1.5, hit: 0.85, speed: 1.5, sight: 3, cost: 135, tech: 'rifling', res: 'horse', up: 'tank' },
  infantry: { name: '보병', str: 78, hp: 165, rate: 1.4, hit: 0.75, speed: 0.95, sight: 2, cost: 180, tech: 'massarmy', up: 'mech' },
  artillery: { name: '야포', pack: 4, str: 62, hp: 140, rate: 4.4, hit: 2.2, range: 3, siege: 3, speed: 0.7, sight: 2, cost: 200, tech: 'massarmy', up: 'rocket' },
  tank: { name: '전차', pack: 5, str: 95, hp: 270, rate: 2.6, hit: 1.4, speed: 1.6, sight: 2, cost: 240, tech: 'combustion', res: 'oil', up: 'mbt' },
  bomber: { name: '폭격기', pack: 3, str: 80, hp: 160, rate: 4, hit: 2.2, range: 2, siege: 2, speed: 2.6, sight: 4, cost: 250, tech: 'flight', res: 'oil', dom: 'air' },
  battleship: { name: '전함', pack: 3, hold: 15, str: 95, hp: 520, rate: 4, hit: 2.1, range: 3, siege: 2, speed: 1.4, sight: 3, cost: 270, tech: 'combustion', res: 'coal', dom: 'sea' },
  mech: { name: '기계화 보병', pack: 5, str: 115, hp: 260, rate: 1.2, hit: 0.7, speed: 1.5, sight: 3, cost: 300, tech: 'computer' },
  rocket: { name: '로켓포', pack: 4, str: 95, hp: 185, rate: 5, hit: 2.8, range: 3, siege: 3, speed: 1.2, sight: 2, cost: 320, tech: 'rocketry' },
  mbt: { name: '현대 전차', pack: 5, str: 145, hp: 340, rate: 2.2, hit: 1.3, speed: 1.8, sight: 3, cost: 380, tech: 'computer', res: 'oil' },
  merchant: { name: '상선', str: 0, hp: 120, speed: 1.2, sight: 2, cost: 40, tech: 'sailing', dom: 'sea' }, // 교역로를 열면 저절로 나온다 (trade.js)
  missionary: { name: '선교사', str: 0, hp: 50, speed: 1.1, sight: 2, cost: 0, tech: 'ritual', faith: true }, // 신앙으로만 부른다
};
export const KINDS = Object.keys(UNITS);
export const maxHp = kind => UNITS[kind].hp, health = u => u.hp / UNITS[u.kind].hp; // health: 남은 체력의 비율 0~1
export const might = kind => { const d = UNITS[kind]; return d.str ? d.str * Math.sqrt(d.hp / 100 * d.hit * 2 / d.rate) : 0; }; // 체력과 공격 속도까지 넣은 실제 세기
const EASY = [0.35, 0.4, 0.5, 0.65, 0.8]; // 이른 시대의 유닛은 유지비가 이만큼만 든다
export const keep = kind => UNITS[kind].str ? UNITS[kind].cost ** 1.3 * 0.0136 * (EASY[TECH[UNITS[kind].tech]?.era ?? 0] ?? 1) : 0; // 유지비: 비싼 유닛일수록 많이 든다
export const statText = kind => { const d = UNITS[kind]; return `전투력 ${d.str}, 체력 ${d.hp}, ${d.rate}초마다 ${d.hit >= 1.3 ? '강하게 ' : d.hit <= 0.85 ? '약하게 ' : ''}공격${d.range ? `, 사거리 ${d.range}` : ''}`; };

// 건물: 더하는 값(food prod gold sci cul faith)과 비율(%). cap 최대 인구, wall 도시 방어 단계(FORT), core 칸 없이 도시에 바로 지음
export const FORT = [{ str: 1, hp: 240, pow: 1, n: 1, range: 2 }, { str: 1.25, hp: 280, pow: 1.2, n: 2, range: 2 }, { str: 1.5, hp: 350, pow: 1.3, n: 3, range: 3 }]; // 도시의 방어: 그냥 도시, 성벽, 요새. str 힘의 배율(방어와 공격 모두), hp 내구, pow 공격 배율, n 한 번에 쏘는 적의 수, range 사거리
export const BUILDINGS = {
  granary: { name: '곡물 창고', cost: 34, tech: 'farming', food: 3, text: '식량 +3' },
  quarry: { name: '채석장', cost: 32, tech: 'stone', prod: 2, text: '생산 +2' },
  monument: { name: '기념비', cost: 26, tech: 'fire', cul: 2, text: '문화 +2' },
  walls: { name: '성벽', cost: 50, tech: 'masonry', wall: 1, core: true, text: '도시 방어 +25%, 한 번에 적 2기를 공격. 시대가 올라도 함께 강해짐' },
  library: { name: '도서관', cost: 50, tech: 'writing', sci: 2, sciP: 25, text: '과학 +2, +25%' },
  shrine: { name: '성소', cost: 24, tech: 'ritual', faith: 2, text: '신앙 +2' },
  temple: { name: '신전', cost: 46, tech: 'ritual', cul: 3, faith: 2, text: '문화 +3, 신앙 +2' },
  market: { name: '시장', cost: 64, tech: 'currency', gold: 3, goldP: 15, text: '금 +3, +15%' },
  aqueduct: { name: '수도교', cost: 80, tech: 'engineering', cap: 7, text: '최대 인구 +7' },
  harbor: { name: '항구', cost: 70, tech: 'sailing', sea: 1, coast: true, text: '바다 칸마다 식량과 금 +1. 바닷가가 아닌 도시에서도 배를 만듦. 영토에 바다가 있어야 함' },
  workshop: { name: '작업장', cost: 90, tech: 'guild', prod: 3, prodP: 20, text: '생산 +3, +20%' },
  monastery: { name: '수도원', cost: 95, tech: 'theology', sci: 3, faith: 3, text: '과학 +3, 신앙 +3' },
  cathedral: { name: '대성당', cost: 120, tech: 'theology', cul: 6, faith: 4, text: '문화 +6, 신앙 +4' },
  university: { name: '대학', cost: 160, tech: 'printing', sci: 4, sciP: 35, text: '과학 +4, +35%' },
  bank: { name: '은행', cost: 170, tech: 'banking', gold: 5, goldP: 20, text: '금 +5, +20%' },
  theater: { name: '오페라 극장', cost: 180, tech: 'astronomy', cul: 9, culP: 20, text: '문화 +9, +20%' },
  station: { name: '기차역', cost: 220, tech: 'steam', prod: 4, gold: 5, text: '생산 +4, 금 +5' },
  factory: { name: '공장', cost: 260, tech: 'industry', prod: 7, prodP: 40, text: '생산 +7, +40%' },
  hospital: { name: '병원', cost: 260, tech: 'medicine', cap: 9, food: 4, text: '최대 인구 +9, 식량 +4' },
  bunker: { name: '요새', cost: 240, tech: 'massarmy', wall: 2, core: true, text: '도시 방어 +50%, 3칸 안의 적 3기를 한 번에 공격' },
  power: { name: '발전소', cost: 380, tech: 'electric', prod: 8, prodP: 40, text: '생산 +8, +40%' },
  museum: { name: '박물관', cost: 340, tech: 'ideology', cul: 14, culP: 30, text: '문화 +14, +30%' },
  lab: { name: '연구소', cost: 460, tech: 'computer', sci: 12, sciP: 50, text: '과학 +12, +50%' },
  reactor: { name: '원자력 발전소', cost: 520, tech: 'nuclear', prod: 14, prodP: 40, text: '생산 +14, +40%' },
  broadcast: { name: '방송국', cost: 460, tech: 'massmedia', cul: 22, culP: 40, text: '문화 +22, +40%' },
};
// 과학 승리 계획: 현대 기술 5개 가운데 4개를 연구한 뒤 차례로 완성한다
export const SPACE_NEED = 4;
export const PROJECTS = {
  satellite: { name: '인공위성 발사', cost: 720, step: 0 }, moon: { name: '달 착륙', cost: 1040, step: 1 }, colony: { name: '우주 이민선', cost: 1440, step: 2 },
};

// 정치 제도와 정책의 효과: 값은 비율(0.1 = +10%). atk 전투력, growth 인구 증가, upkeep 유지비, settler 개척자 비용, build 건물 생산, army 유닛 생산, wall 도시 방어, rel 다른 국가의 호감
export const EFFECTS = { food: '식량', prod: '생산', gold: '금', sci: '과학', cul: '문화', atk: '전투력', growth: '인구 증가', upkeep: '유닛 유지비', settler: '개척자 비용', build: '건물 생산', army: '유닛 생산', wall: '도시 방어', heal: '회복 속도', rel: '외교 호감', faith: '신앙', spread: '전도 효과' };
export const GOVS = {
  tribe: { name: '부족 사회', era: 0, fx: {}, text: '모든 국가의 출발점' },
  chiefdom: { name: '족장제', tech: 'fire', fx: { army: 0.15, growth: 0.1 } },
  theocracy: { name: '신권 정치', tech: 'ritual', fx: { faith: 0.5, cul: 0.15, wall: 0.15, sci: -0.05 } },
  monarchy: { name: '군주제', tech: 'kingship', fx: { gold: 0.15, wall: 0.2, food: 0.05 } },
  oligarchy: { name: '과두제', tech: 'bronze', fx: { atk: 0.08, prod: 0.08 } },
  republic: { name: '고전 공화정', tech: 'philosophy', fx: { sci: 0.15, cul: 0.1, gold: 0.1, army: -0.1 } },
  empire: { name: '제정', tech: 'ironwork', fx: { atk: 0.1, settler: -0.25, prod: 0.08 } },
  feudal: { name: '봉건제', tech: 'feudalism', fx: { upkeep: -0.4, wall: 0.3, food: 0.1, sci: -0.05 } },
  merchant: { name: '상인 공화국', tech: 'guild', fx: { gold: 0.35, rel: 0.2, army: -0.1 } },
  absolute: { name: '절대 왕정', tech: 'gunpowder', fx: { prod: 0.15, army: 0.2, gold: 0.1, cul: -0.05 } },
  constitutional: { name: '입헌 군주제', tech: 'printing', fx: { cul: 0.2, gold: 0.15, sci: 0.1 } },
  democracy: { name: '민주주의', tech: 'enlighten', fx: { sci: 0.25, gold: 0.2, cul: 0.15, rel: 0.2, army: -0.15 } },
  military: { name: '군사 독재', tech: 'rifling', fx: { atk: 0.15, army: 0.3, upkeep: -0.25, cul: -0.15, rel: -0.2 } },
  communism: { name: '공산주의', tech: 'ideology', fx: { prod: 0.35, food: 0.1, build: 0.15, gold: -0.15 } },
  totalitarian: { name: '전체주의', tech: 'massarmy', fx: { atk: 0.2, army: 0.4, wall: 0.2, sci: -0.1, rel: -0.4 } },
  socialdem: { name: '사회 민주주의', tech: 'globalism', fx: { growth: 0.3, food: 0.15, cul: 0.3, sci: 0.2, rel: 0.3 } },
  technocracy: { name: '기술 관료제', tech: 'computer', fx: { sci: 0.45, prod: 0.2, cul: -0.1 } },
};
export const POLICY_KINDS = { eco: '경제', mil: '군사', soc: '사회' };
export const POLICIES = {
  gather: { name: '수렵과 채집', kind: 'eco', era: 0, fx: { food: 0.05 } }, barter: { name: '물물교환', kind: 'eco', tech: 'writing', fx: { gold: 0.15 } }, manor: { name: '장원 경제', kind: 'eco', tech: 'feudalism', fx: { food: 0.15, prod: 0.05 } }, mercantile: { name: '중상주의', kind: 'eco', tech: 'banking', fx: { gold: 0.3, rel: -0.1 } }, freemarket: { name: '자유 시장', kind: 'eco', tech: 'industry', fx: { gold: 0.3, sci: 0.1 } }, planned: { name: '계획 경제', kind: 'eco', tech: 'ideology', fx: { prod: 0.3, gold: -0.1 } }, green: { name: '지속 가능 경제', kind: 'eco', tech: 'globalism', fx: { food: 0.2, prod: 0.15, gold: 0.15 } },
  hunters: { name: '사냥꾼 무리', kind: 'mil', era: 0, fx: { army: 0.05 } }, levy: { name: '징집', kind: 'mil', tech: 'kingship', fx: { army: 0.2, food: -0.05 } }, chivalry: { name: '기사도', kind: 'mil', tech: 'steel', fx: { atk: 0.1, heal: 0.5 } }, standing: { name: '상비군', kind: 'mil', tech: 'gunpowder', fx: { atk: 0.1, wall: 0.15 } }, conscript: { name: '국민 개병제', kind: 'mil', tech: 'massarmy', fx: { army: 0.4, upkeep: -0.2 } }, peacekeep: { name: '평화 유지군', kind: 'mil', tech: 'globalism', fx: { wall: 0.3, rel: 0.3, heal: 1 } }, volunteer: { name: '직업 군인제', kind: 'mil', tech: 'computer', fx: { atk: 0.2, upkeep: 0.2 } },
  elders: { name: '장로 회의', kind: 'soc', era: 0, fx: { cul: 0.05 } }, slavery: { name: '신분제', kind: 'soc', tech: 'bronze', fx: { prod: 0.15, cul: -0.1 } }, academy: { name: '학당', kind: 'soc', tech: 'philosophy', fx: { sci: 0.15 } }, statefaith: { name: '국교', kind: 'soc', tech: 'theology', fx: { faith: 0.3, spread: 0.25, cul: 0.15 } }, tolerance: { name: '종교의 자유', kind: 'soc', tech: 'printing', fx: { sci: 0.12, rel: 0.2 } }, education: { name: '의무 교육', kind: 'soc', tech: 'enlighten', fx: { sci: 0.3 } }, suffrage: { name: '보통 선거', kind: 'soc', tech: 'ideology', fx: { cul: 0.25, growth: 0.15 } }, welfare: { name: '복지 국가', kind: 'soc', tech: 'massmedia', fx: { growth: 0.4, food: 0.1, gold: -0.1 } },
};
for (const k in GOVS) if (GOVS[k].tech) GOVS[k].era = TECH[GOVS[k].tech].era;
for (const k in POLICIES) if (POLICIES[k].tech) POLICIES[k].era = TECH[POLICIES[k].tech].era;
export const fxText = fx => Object.entries(fx).map(([k, v]) => `${EFFECTS[k]} ${v > 0 ? '+' : '−'}${Math.round(Math.abs(v) * 100)}%`).join(', ');

// 종교: 창시할 때 교리 하나, 신학을 연구한 뒤 하나 더 고른다. 이 종교를 믿는 모든 국가가 효과(fx)와 대가(bad)를 함께 받는다
export const BELIEFS = {
  harvest: { name: '풍요', fx: { food: 0.12 }, bad: { prod: -0.08 } }, diligence: { name: '근면', fx: { prod: 0.1 }, bad: { growth: -0.18 } }, pilgrim: { name: '순례', fx: { gold: 0.15 }, bad: { wall: -0.18 } }, wisdom: { name: '깨달음', fx: { sci: 0.12 }, bad: { atk: -0.06 } }, sacredart: { name: '성스러운 예술', fx: { cul: 0.18 }, bad: { gold: -0.1 } },
  charity: { name: '자선', fx: { growth: 0.25 }, bad: { gold: -0.12 } }, holywar: { name: '성전', fx: { atk: 0.08, army: 0.08 }, bad: { rel: -0.4, sci: -0.05 } }, guardian: { name: '수호', fx: { wall: 0.2, heal: 0.5 }, bad: { build: -0.15 } }, zeal: { name: '열정', fx: { spread: 0.35, faith: 0.15 }, bad: { sci: -0.1 } }, harmony: { name: '화합', fx: { rel: 0.3, faith: 0.1 }, bad: { army: -0.15 } },
};
// AI 난이도: 자원과 규칙은 모두 같다. 마음을 정하는 데 걸리는 시간이 다르고, 쉬움은 땅과 군대도 덜 욕심낸다
// towns: 도시를 몇 개까지 세울지, army: 군대를 얼마나 갖추려 하는지, bold: 전쟁과 협박을 얼마나 쉽게 하는지, spend: 금으로 바로 완성하는 일이 얼마나 잦은지
// think: 몇 틱마다 생각하는지, tech/build/faith: 고를 것이 생긴 뒤 망설이는 시간(초), slow: 정치, 외교, 구매를 살피는 간격의 배수
export const LEVELS = { easy: { name: '쉬움', think: 90, tech: 45, build: 40, faith: 120, slow: 2.5, towns: 5, army: 0.6, bold: 0.5, spend: 0.35 }, normal: { name: '보통', think: 45, tech: 10, build: 7, faith: 40, slow: 1.4 }, hard: { name: '어려움', think: 30, tech: 3, build: 2, faith: 15, slow: 1 }, expert: { name: '매우 어려움', think: 20, tech: 0, build: 0, faith: 0, slow: 0.7 } }, LEVEL_KEYS = Object.keys(LEVELS);
export const levelOf = (opts, p) => LEVEL_KEYS[opts?.ai?.[p]] ?? (Object.hasOwn(LEVELS, opts?.level ?? '') ? opts.level : 'normal');
export const FOUND_FAITH = 45, FAITH_SHARE = 0.8, FAITH_CITY = 2 / 3, FAITH_HOLD = 180; // 종교 승리: 살아 있는 국가의 80%가, 저마다 도시 3분의 2 넘게 180초 동안 믿는다

export const WIN = { conquest: '정복 승리', science: '과학 승리', culture: '문화 승리', religion: '종교 승리' };
export const CULTURE_GOAL = 80000, SPEEDS = { fast: ['빠름', 1.5], normal: ['보통', 1], slow: ['느림', 0.7] };
// 기술 하나가 열어 주는 것들의 이름

// 기술 화면에 쓰는 설명: 이 기술로 무엇이 열리고 그것이 무엇을 하는지. pic은 유닛 그림
const RES_NAME = { horse: '말', iron: '철', coal: '석탄', oil: '석유' }, SPECIAL = {
  writing: [['교역로', '국경을 맞댄 두 나라 모두 금과 과학을 법니다'], ['자원, 지도 거래', '협상에서 주고받을 수 있습니다']], currency: [['나눠서 내는 거래', '정한 때마다 금을 주고받습니다']],
  kingship: [['동맹', '유효기한을 정해 함께 보고 함께 지킵니다. 세 나라까지'], ['보호국', '협박하거나 평화 협상에서 요구해 보호국으로 둡니다'], ['도시 넘기기, 함께 전쟁', '협상에서 요구할 수 있습니다']],
  ritual: [['종교 만들기', '신앙을 모아 교리를 골라 만듭니다. 교리마다 좋은 점과 대가가 있습니다'], ['포교금지령', '우리 군대가 영토에 들어온 다른 종교의 선교사를 처형합니다']], theology: [['종교 개혁', '우리 종교에 교리를 하나 더합니다']],
  sailing: [['먼 나라와 교역로', '두 나라 가운데 한쪽에 항해술과 항구(또는 바닷가 도시)가 있으면 국경이 떨어져 있어도 열 수 있습니다. 상선은 저절로 나옵니다'], ['바다 건너기', '육군과 개척자, 선교사는 배에 타야만 바다를 건넙니다. 갤리선 한 척에 5기까지 탑니다']], navigation: [['먼바다 건너기', '배가 깊은 바다로도 나갑니다. 범선 한 척에 10기까지 탑니다'], ['식민지', '협박하거나 평화 협상에서 요구해 식민지로 삼고, 그 도시에서 직접 만듭니다']],
};
function role(u) { // 유닛이 무엇을 잘하는지 한마디로
  if (u.faith) return '신앙으로 불러 다른 도시에 종교를 전합니다'; if (u === UNITS.merchant) return '먼 나라와 교역로를 열면 저절로 나와 두 나라를 오갑니다. 따로 만들지 않습니다'; const w = u.dom === 'sea' ? `바다에서 싸우고 육군 ${u.hold}부대를 태우는 배` : u.dom === 'air' ? '하늘을 나는 빠른 폭격' : u.siege > 1 ? '도시를 부수는 데 아주 강함' : u.range ? '멀리서 공격' : u.speed >= 1.4 ? '아주 빠르게 움직임' : '앞에서 싸우고 도시를 빼앗음';
  return `${w}. ${u.str ? statText(Object.keys(UNITS).find(k => UNITS[k] === u)) : `체력 ${u.hp}`}${u.res ? `, ${RES_NAME[u.res]} 필요` : ''}`;
}
export function unlockList(id, text = d => d.text) {
  const out = [], add = (kind, name, text, pic, res) => out.push({ kind, name, text, pic, res }), from = t => Object.entries(t).filter(([, v]) => v.tech === id);
  for (const [k, u] of from(UNITS)) add('유닛', u.name, role(u), k, u.res); for (const [, b] of from(BUILDINGS)) add('건물', b.name, `도시에 짓습니다. ${text(b)}`); for (const [name, text] of SPECIAL[id] ?? []) add('새 기능', name, text);
  for (const [, g] of from(GOVS)) add('정치 제도', g.name, fxText(g.fx)); for (const [, p] of from(POLICIES)) add(`${POLICY_KINDS[p.kind]} 정책`, p.name, fxText(p.fx)); return out;
}
