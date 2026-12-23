import { FLAG_COUNT } from './flags.js'; import { makeRng, hashSeed } from './rng.js';
// 가상 국가·도시 이름 생성. 실존 국가 이름과 겹치면 버린다.
const HEAD = ['벨', '카르', '아즈', '도르', '엘', '그라', '하르', '이스', '모르', '나르', '오르', '라벤', '실', '타르', '우르', '바르', '제르', '키르', '로스', '세', '트라', '비르', '에스', '팔', '루', '아르', '델', '코르', '마르', '녹', '솔', '크레', '브란', '유', '펜', '아스', '드라', '메르'];
const MID = ['', '', '로', '가', '마', '디', '레', '사', '토', '벨', '네', '리', '다', '바', '무', '카', '시'];
const TAIL = ['니아', '란', '도르', '디아', '잔', '모스', '리스', '비아', '덴', '곤', '리아', '스크', '린', '나르', '타니아', '웬', '트', '가르드', '몬트', '세아', '라스', '키아'];
const CITY = ['그라드', '하펜', '포트', '홀름', '부르크', '빌', '폴리스', '문', '강', '성', '바르', '델'];
const FORM = ['왕국', '공국', '연맹', '제국', '공화국', '연방', '대공국', '자유국'];
const REAL = new Set(('가나 가봉 가이아나 감비아 과테말라 그레나다 그리스 기니 나미비아 나우루 나이지리아 남아프리카 네덜란드 네팔 노르웨이 니제르 니카라과 대한민국 한국 조선 북한 덴마크 도미니카 독일 동티모르 ' +
  '라오스 라이베리아 라트비아 러시아 레바논 레소토 루마니아 룩셈부르크 르완다 리비아 리투아니아 리히텐슈타인 마다가스카르 말라위 말레이시아 말리 멕시코 모나코 모로코 모리셔스 모리타니 모잠비크 몬테네그로 몰도바 몰디브 몰타 몽골 미국 미얀마 ' +
  '바누아투 바레인 바베이도스 바티칸 바하마 방글라데시 베냉 베네수엘라 베트남 벨기에 벨라루스 벨리즈 보스니아 보츠와나 볼리비아 부룬디 부탄 불가리아 브라질 브루나이 사모아 산마리노 세네갈 세르비아 세이셸 소말리아 수단 수리남 스리랑카 ' +
  '스웨덴 스위스 스페인 슬로바키아 슬로베니아 시리아 시에라리온 싱가포르 아랍에미리트 아르메니아 아르헨티나 아이슬란드 아이티 아일랜드 아제르바이잔 아프가니스탄 안도라 알바니아 알제리 앙골라 에리트레아 에스와티니 에스토니아 에콰도르 에티오피아 ' +
  '엘살바도르 영국 예멘 오만 오스트레일리아 호주 오스트리아 온두라스 요르단 우간다 우루과이 우즈베키스탄 우크라이나 이라크 이란 이스라엘 이집트 이탈리아 인도 인도네시아 일본 자메이카 잠비아 조지아 중국 지부티 짐바브웨 차드 체코 칠레 ' +
  '카메룬 카자흐스탄 카타르 캄보디아 캐나다 케냐 코모로 코스타리카 코소보 코트디부아르 콜롬비아 콩고 쿠바 쿠웨이트 크로아티아 키르기스스탄 키리바시 키프로스 타이완 대만 타지키스탄 탄자니아 태국 터키 튀르키예 토고 통가 투르크메니스탄 투발루 튀니지 ' +
  '파나마 파라과이 파키스탄 팔라우 팔레스타인 페루 포르투갈 폴란드 프랑스 피지 핀란드 필리핀 헝가리 로마 페르시아 바빌로니아 아시리아 프로이센 오스만 잉글랜드 스코틀랜드 웨일스 마케도니아 알바니아 루리스탄 트란실바니아').split(' '));
export const COLORS = [
  { main: '#e4572e', sub: '#fff1d6' }, { main: '#2e86de', sub: '#f4f7fb' }, { main: '#f2b134', sub: '#3b2a1a' },
  { main: '#8e44ad', sub: '#f6e9ff' }, { main: '#17a589', sub: '#fdf6e3' }, { main: '#e06c9f', sub: '#33202b' },
  { main: '#5d6d7e', sub: '#ffd166' }, { main: '#7a4a2b', sub: '#d8f0c0' },
  { main: '#c0392b', sub: '#ffe08a' }, { main: '#1f3a6e', sub: '#ff9f43' }, { main: '#3c7a35', sub: '#ffffff' }, { main: '#f0e6d2', sub: '#b03a5b' },
  { main: '#2c2c34', sub: '#e4572e' }, { main: '#7fd1e8', sub: '#1b3a57' }, { main: '#a3c43a', sub: '#37421a' }, { main: '#d98ae0', sub: '#4b1f5c' },
];
const isReal = name => [...REAL].some(r => name === r || (r.length > 2 && name.includes(r)));
function word(rng, tails) {
  for (;;) {
    const name = rng.pick(HEAD) + rng.pick(MID) + rng.pick(tails);
    if (name.length >= 3 && name.length <= 5 && !isReal(name) && !/(.)\1/.test(name)) return name;
  }
}
// 종주국이 생기면 겉모습이 바뀐다. 식민지: 'OO령' 이름, 종주국 색, 국기 왼쪽 위에 종주국 국기. 보호국: 이름과 색은 그대로, 국기는 식민지와 같은 방식
export function dress(G) {
  let changed = false; const base = G.nations.map(n => n.base ??= { name: n.name, full: n.full, color: n.color, sub: n.sub, flag: n.flag });
  G.nations.forEach((n, i) => {
    const s = G.S[i], lord = s.alive && s.lord >= 0 ? s.lord : -1, sig = lord < 0 ? '' : s.tie + lord; if ((n.sig ?? '') === sig) return; n.sig = sig; changed = true; const b = base[i], L = base[lord], colony = lord >= 0 && s.tie === 'colony';
    Object.assign(n, { name: colony ? `${L.name}령 ${b.name}` : b.name, full: colony ? `${L.name}령 ${b.name}` : b.full, color: colony ? L.color : b.color, sub: colony ? L.sub : b.sub, cloth: b, canton: L ?? null });
  });
  if (changed) { G.dressRev = (G.dressRev ?? 0) + 1; G.cityRev++; } return changed;
}
export const makeCityName = rng => word(rng, CITY);
// look: 이름과 국기를 다시 뽑은 국가의 번호들('0.4821.0'). 번호가 같으면 언제나 같은 국가가 나온다
export function makeNations(rng, count, look = '') {
  const heads = new Set(), out = [], flags = rng.shuffle([...Array(FLAG_COUNT).keys()]); // 도안도 서로 겹치지 않게
  while (out.length < count) {
    const name = word(rng, TAIL);
    if (heads.has(name[0])) continue; // 첫 글자가 겹치지 않아야 서로 헷갈리지 않는다
    heads.add(name[0]);
    out.push({ id: out.length, name, full: name + ' ' + rng.pick(FORM), capital: word(rng, CITY), color: COLORS[out.length].main, sub: COLORS[out.length].sub, flag: flags[out.length] });
  }
  // 다시 뽑은 자리는 처음 뽑힌 국가들만 보고 정한다. 다른 사람이 무엇을 다시 뽑았는지에 따라 달라지면 안 된다
  const first = out.map(n => ({ ...n }));
  look.split('.').slice(0, count).forEach((v, i) => {
    if (!+v) return; const r = makeRng(hashSeed('look/' + v)), rest = first.filter((_, k) => k !== i); let name; do name = word(r, TAIL); while (rest.some(o => o.name[0] === name[0]));
    const c = r.pick(COLORS.filter(c => !rest.some(o => o.color === c.main))), arts = [...Array(FLAG_COUNT).keys()].filter(f => !rest.some(o => o.flag === f)); Object.assign(out[i], { name, full: name + ' ' + r.pick(FORM), capital: word(r, CITY), color: c.main, sub: c.sub, flag: r.pick(arts) });
  });
  return out;
}
export const nationsOf = o => makeNations(makeRng(hashSeed(o.seed + '/nations')), o.players, o.look);
// 다시 뽑은 자리끼리 이름 첫 글자, 색, 도안이 겹치면 last 자리(방금 바꾼 사람)의 번호를 다음으로 넘긴다. 다른 자리는 그대로 둔다
export function settleLooks(o, looks, last = -1) {
  const out = looks.slice(), order = looks.map((_, i) => i).filter(i => i !== last); if (last >= 0 && last < looks.length) order.push(last); const done = [];
  for (const i of order) { for (let n = 0; out[i] && n < 500; n++) { const ns = nationsOf({ ...o, look: out.join('.') }), a = ns[i]; if (!done.some(k => ns[k].name[0] === a.name[0] || ns[k].color === a.color || ns[k].flag === a.flag)) break; out[i] = out[i] % 999998 + 1; } done.push(i); }
  return out;
}
