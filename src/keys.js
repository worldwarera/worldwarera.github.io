// 조작키: 어떤 키가 무슨 일을 하는지 한곳에 모아 두고, 바꾼 것은 이 브라우저에 기억한다
const LIST = [
  ['화면 움직이기', [['up', '위로', 'KeyW'], ['down', '아래로', 'KeyS'], ['left', '왼쪽으로', 'KeyA'], ['right', '오른쪽으로', 'KeyD'], ['turnL', '왼쪽으로 돌리기', 'KeyQ'], ['turnR', '오른쪽으로 돌리기', 'KeyE'], ['home', '수도로 이동', 'Space'], ['grid', '칸 테두리 켜고 끄기', 'KeyL']]],
  ['유닛', [['found', '도시 세우기 (개척자)', 'KeyB'], ['army', '모든 군대 고르기', 'KeyF'], ['gather', '군대 모으기', 'KeyG'], ['split', '반으로 나누기', 'KeyX'], ['idle', '쉬는 유닛 찾기', 'Tab'], ['ping', '동맹에게 핑 찍기', 'KeyZ']]],
  ['창 열기', [['tech', '기술', 'KeyT'], ['pol', '정치', 'KeyP'], ['home2', '내정', 'KeyI'], ['army2', '군단', 'KeyO'], ['dip', '외교', 'KeyN'], ['rel', '종교', 'KeyR'], ['win', '승리 조건', 'KeyV'], ['mine', '내 국가', 'KeyC'], ['help', '도움말', 'KeyH']]],
];
const ALL = LIST.flatMap(g => g[1]), NAME = Object.fromEntries(ALL.map(([id, n]) => [id, n])), MODS = ['Shift', 'Ctrl', 'Alt'], PROP = { Shift: 'shiftKey', Ctrl: 'ctrlKey', Alt: 'altKey' };
const fresh = () => ({ keys: Object.fromEntries(ALL.map(([id, , c]) => [id, c])), swap: false, mod: 'Shift' });
const banned = c => !/^[A-Z][A-Za-z0-9]{1,24}$/.test(c) || /^(Escape|Enter|NumpadEnter|F\d+|CapsLock|Shift.*|Control.*|Alt.*|Meta.*|OS.*|Lang.*|ContextMenu|PrintScreen|Unidentified)$/.test(c);
const read = () => { // 저장된 값이 망가졌거나 겹치면 처음 키로 돌아간다
  const s = fresh(); try { const x = JSON.parse(localStorage.wweKeys ?? '{}'), k = { ...s.keys }; for (const id in k) if (typeof x.keys?.[id] === 'string' && !banned(x.keys[id])) k[id] = x.keys[id]; for (const id in k) if (x.keys && x.keys[id] === undefined && Object.keys(k).some(o => o !== id && k[o] === k[id])) k[id] = [...'IOJKMUYL'].map(c => 'Key' + c).find(c => !Object.values(k).includes(c)) ?? k[id]; /* 새로 생긴 기능의 처음 키를 이미 쓰고 있으면 빈 키를 준다 */ if (new Set(Object.values(k)).size === ALL.length) s.keys = k; s.swap = x.swap === true; if (MODS.includes(x.mod)) s.mod = x.mod; } catch { /* 처음 키를 쓴다 */ } return s;
};
let now = read(), waiting = '', message = '';
const save = () => { try { localStorage.wweKeys = JSON.stringify(now); } catch { /* 저장소를 못 쓰면 이번에만 쓴다 */ } };

export const codeOf = id => now.keys[id], actionOf = code => Object.keys(now.keys).find(id => now.keys[id] === code);
const WORD = { Space: '스페이스', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/' };
const label = c => WORD[c] ?? c.replace(/^Key|^Digit/, '').replace(/^Numpad/, '숫자판 ');
export const kbd = id => `<kbd>${label(now.keys[id])}</kbd>`;
export const pickClick = () => now.swap ? '오른쪽' : '왼쪽', goClick = () => now.swap ? '왼쪽' : '오른쪽', boxKey = () => now.mod;
export const button = e => now.swap && e.pointerType !== 'touch' && e.button !== 1 ? 2 - e.button : e.button; // 0 = 고르기, 2 = 이동과 공격
export const boxing = e => e[PROP[now.mod]];

export const waitingKey = () => !!waiting, stopWaiting = () => { waiting = message = ''; };
export function keyAction(what) { // 설정 화면의 단추
  message = ''; if (what === 'reset') { now = fresh(); waiting = ''; message = '모두 처음 키로 되돌렸습니다'; } else if (what === 'swap') { now.swap = !now.swap; waiting = ''; } else if (what === 'mod') { now.mod = MODS[(MODS.indexOf(now.mod) + 1) % MODS.length]; waiting = ''; } else if (NAME[what]) { waiting = waiting === what ? '' : what; return; } save();
}
export function takeKey(code) { // 기다리던 키가 눌렸다. 다른 일에 쓰던 키면 둘을 맞바꾼다
  if (code === 'Escape') { stopWaiting(); return; } if (banned(code)) { message = '그 키는 쓸 수 없습니다. 다른 키를 눌러 주세요'; return; }
  const other = actionOf(code), old = now.keys[waiting]; if (other && other !== waiting) { now.keys[other] = old; message = `이미 쓰던 키라서 맞바꿨습니다. ‘${NAME[other]}’ 키는 이제 ${label(old)}입니다`; } else message = ''; now.keys[waiting] = code; waiting = ''; save();
}
const row = (name, id, text, on = false) => `<div class="kb"><span>${name}</span><button type="button" class="${on ? 'wait' : ''}" data-ui="key:${id}">${text}</button></div>`, fixed = (name, text) => `<div class="kb"><span>${name}</span><small>${text}</small></div>`;
export const keysHtml = () => `<p class="kbnote">${message || (waiting ? `‘${NAME[waiting]}’에 쓸 키를 누르세요. Esc를 누르면 그만둡니다` : '바꾸고 싶은 키를 누른 다음 새 키를 누르세요')}</p><div class="kbs"><section><h3>마우스</h3>${row('유닛, 도시 고르기', 'swap', pickClick() + ' 클릭')}${row('이동, 공격', 'swap', goClick() + ' 클릭')}${row('유닛 여럿 고르기', 'mod', boxKey() + ' + 끌기')}${fixed('가까운 같은 종류 모두 고르기', '더블 클릭')}${fixed('화면 이동', '끌기, 화살표 키')}${fixed('확대', '휠')}${fixed('창 닫기, 고르기 취소', 'Esc')}</section>${LIST.map(([t, l]) => `<section><h3>${t}</h3>${l.map(([id, n]) => row(n, id, waiting === id ? '키를 누르세요' : label(now.keys[id]), waiting === id)).join('')}</section>`).join('')}</div><button type="button" class="kbreset" data-ui="key:reset">모두 처음 키로</button>`;
