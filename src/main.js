import { createView } from './view.js';
import { createGame, command, step, coast, applySnapshot, cityRate, unitCost, foundProblem, TICK, UNITS, KINDS, MAX_NATIONS } from './sim.js';
import { runAI } from './ai.js';
import { hostRoom, joinRoom, cleanCode, cleanName, VERSION } from './net.js';
import { flagSvg } from './flags.js';
import { TERRAIN, RELIEF, FEATURE, RESOURCES, SIZES, TYPES, T, tileYield, edgeKey } from './mapgen.js';
import { center, neighbors, SQ3 } from './hex.js';

const $ = id => document.getElementById(id), esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const view = createView($('scene'));
// mode: solo 혼자, host 방장(판정 담당), guest 참가자
let mode = 'solo', room = null, G = null, me = 0, people = [], running = false, unit = 0, city = 0, hover = -1, mouse = null, last = performance.now(), simLast = last, acc = 0, sinceSync = 0, seenRev = '';
const keys = new Set();

// ---------- 메뉴 ----------
const newSeed = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 31]).join('');
for (const [k, v] of Object.entries(SIZES)) $('size').add(new Option(`${v.name} (${v.w}×${v.h})`, k, k === 'normal', k === 'normal'));
for (const [k, v] of Object.entries(TYPES)) $('type').add(new Option(v, k));
for (let i = 2; i <= MAX_NATIONS; i++) $('players').add(new Option(i + '개국', i, i === 6, i === 6));
try { $('name').value = localStorage.wweName ?? ''; } catch { /* 저장소를 못 쓰면 비워 둔다 */ }
const options = () => ({ seed: $('seed').value.trim().toUpperCase() || newSeed(), size: $('size').value, type: $('type').value, players: +$('players').value });
const myName = () => { const n = cleanName($('name').value); try { localStorage.wweName = $('name').value.trim(); } catch { /* 무시 */ } return n; };
function show(pane) { for (const p of ['home', 'setup', 'waiting']) $(p).hidden = p !== pane; $('menu').hidden = !pane; $('hud').hidden = !!pane; }
function home(message = '') { room?.close(); room = null; running = false; G = null; $('error').textContent = message; $('error').hidden = !message; show('home'); }
function openSetup(m) { mode = m; $('seed').value = newSeed(); $('roomBox').hidden = m !== 'host'; $('setupTitle').textContent = m === 'host' ? '방 만들기' : '혼자 하기'; $('go').disabled = m === 'host'; $('code').textContent = '·····'; $('people').innerHTML = ''; show('setup'); }
$('solo').onclick = () => { myName(); openSetup('solo'); };
$('host').onclick = () => {
  openSetup('host');
  room = hostRoom({ name: myName(), opts: options(), on: {
    code: c => { $('code').textContent = c; $('go').disabled = false; },
    lobby: (p, o) => { $('people').innerHTML = peopleHtml(p, 0, o.players); if (+$('players').value !== o.players) $('players').value = o.players; },
    people: (p, msg) => { people = p; if (msg) toast(msg); refresh(); },
    error: why => running ? toast(why) : home(why),
  } });
};
$('join').onsubmit = e => { e.preventDefault(); enter($('joinCode').value); };
function enter(raw) {
  const code = cleanCode(raw); if (code.length !== 5) { home('방 코드는 다섯 글자입니다.'); return; }
  mode = 'guest'; room?.close(); $('waitText').textContent = '방에 연결하는 중입니다'; $('waitPeople').innerHTML = ''; show('waiting');
  room = joinRoom({ code, name: myName(), on: { data: fromHost, error: home, wait: () => toast('연결이 끊겨 다시 들어가는 중입니다') } });
}
function fromHost(m) {
  if (m.t === 'lobby') { $('waitText').textContent = '방장이 시작하기를 기다리는 중입니다'; $('waitPeople').innerHTML = peopleHtml(m.people, m.you, m.opts.players); }
  else if (m.t === 'start') { const g = createGame(m.opts); for (let i = 0; i < g.fog[m.you].length; i++) g.fog[m.you][i] = Math.min(1, +m.fog[i] || 0); g.units = g.units.filter(u => u.owner === m.you); begin(g, m.you, m.people); }
  else if (!G) return;
  else if (m.t === 's') { applySnapshot(G, me, m); m.e?.forEach(toast); if (unit && !G.units.some(u => u.id === unit)) unit = 0; }
  else if (m.t === 'people') { people = m.people; seenRev = ''; } else if (m.t === 'msg') toast(m.m);
}
const peopleHtml = (p, you, total) => p.map((x, i) => `<li>${esc(x.name)}${i === 0 ? '<small>방장</small>' : ''}${i === you ? '<small>나</small>' : ''}</li>`).join('') + `<li class="ai">AI 국가 ${total - p.length}개</li>`;
$('reroll').onclick = () => { $('seed').value = newSeed(); room?.set?.(options()); };
for (const id of ['size', 'type', 'players', 'seed']) $(id).onchange = () => { if (mode === 'host') room?.set(options()); };
$('copy').onclick = async () => { const url = location.href.split('#')[0] + '#' + $('code').textContent; try { await navigator.clipboard.writeText(url); $('copy').textContent = '복사했습니다'; } catch { prompt('이 주소를 친구에게 보내세요', url); } setTimeout(() => { $('copy').textContent = '초대 주소 복사'; }, 2000); };
$('setup').onsubmit = e => { e.preventDefault(); if (mode === 'host') { room.set(options()); const r = room.start(); begin(r.G, 0, r.people); } else begin(createGame(options()), 0, [{ name: myName(), human: true }]); };
for (const b of document.querySelectorAll('.back')) b.onclick = () => home();
let quitArmed = 0; $('menuBtn').onclick = () => { if (Date.now() - quitArmed < 3000) { $('menuBtn').textContent = '나가기'; quitArmed = 0; home(); } else { quitArmed = Date.now(); $('menuBtn').textContent = '정말 나갈까요?'; setTimeout(() => { $('menuBtn').textContent = '나가기'; }, 3000); } };

function begin(game, player, list) {
  const again = G && running; G = game; me = player; people = list; view.load(G, me); running = true; acc = 0; simLast = performance.now(); seenRev = '';
  unit = G.units.find(u => u.owner === me)?.id ?? 0; city = 0; hover = -1; show(null); $('seedShow').textContent = '시드 ' + G.opts.seed; const n = G.nations[me];
  $('me').innerHTML = flagSvg(n) + `<div><b>${n.full}</b><small>수도 ${n.capital}</small></div>`; if (again) toast('다시 연결됐습니다');
}
const act = c => { if (mode === 'guest') room.cmd(c); else { const why = command(G, me, c); if (why) toast(why); } seenRev = ''; };

// ---------- 화면 정보 ----------
function refresh() {
  if (!G) return; const known = G.cities.filter(c => G.known[me].has(c.id)), met = G.nations.filter(n => n.id !== me && known.some(c => c.owner === n.id)), num = i => known.filter(c => c.owner === i).length;
  $('nations').innerHTML = `<h2>발견한 국가 ${met.length} / ${G.nations.length - 1}</h2>` + (met.length ? met.map(n => `<div class="nat">${flagSvg(n)}<span>${n.full}<small>${people[n.id]?.human ? esc(people[n.id].name) : 'AI'}, 도시 ${num(n.id)}곳</small></span></div>`).join('') : '<p>정찰병을 보내 다른 국가를 찾아보세요.</p>');
  $('explored').textContent = `도시 ${num(me)}곳, 탐사 ${Math.floor(G.fog[me].reduce((s, f) => s + (f > 0), 0) / G.fog[me].length * 100)}%`;
  $('labels').innerHTML = known.map(c => `<button class="label" data-c="${c.id}" style="--c:${G.nations[c.owner].color}" ${c.owner === me ? '' : 'disabled'}>${flagSvg(G.nations[c.owner])}<span>${c.capital ? '★ ' : ''}${esc(c.name)}</span>${c.owner === me ? '<i></i>' : ''}</button>`).join('');
  labels = known.map(c => ({ c: c.id, el: $('labels').querySelector(`[data-c="${c.id}"]`) })); drawMini();
}
let labels = [], panelHtml = '';
$('labels').onclick = e => { const b = e.target.closest('.label'); if (b) { city = +b.dataset.c; unit = 0; } };
function panel() {
  const mine = G.units.filter(u => u.owner === me), u = mine.find(x => x.id === unit), c = G.cities.find(x => x.id === city && x.owner === me); let h = '';
  if (u) {
    const why = u.kind === 'settler' ? foundProblem(G, me, u.tile) : '';
    h = `<b>${UNITS[u.kind].name}</b><small>${u.path.length ? '이동 중' : '대기 중'}</small>` + (u.kind === 'settler' ? `<button data-a="found" ${why || u.path.length ? 'disabled' : ''}>도시 세우기 <kbd>B</kbd></button>${why && !u.path.length ? `<small>${why}</small>` : ''}` : '');
  } else if (c) {
    const rate = cityRate(G, c), eta = k => Math.ceil(unitCost(G, me, k) / rate), left = c.queue.length ? Math.max(0, Math.ceil((unitCost(G, me, c.queue[0]) - c.progress) / rate)) : 0;
    h = `<b>${esc(c.name)}</b><small>생산력 ${(rate * 60).toFixed(0)} / 분</small>` + KINDS.map(k => `<button data-a="build" data-k="${k}">${UNITS[k].name}<small>${eta(k)}초</small></button>`).join('') +
      `<div class="queue">${c.queue.length ? c.queue.map((k, i) => `<button data-a="cancel" data-i="${i}" title="누르면 취소">${UNITS[k].name}${i ? '' : ` ${left}초`} ✕</button>`).join('') : '<small>생산할 유닛을 고르세요</small>'}</div>`;
  } else h = '<small>유닛이나 도시를 클릭하세요</small>';
  h = `<div class="sel">${h}</div><div class="chips">` + mine.slice(0, 9).map((x, i) => `<button data-u="${x.id}" class="${x.id === unit ? 'on' : ''}"><kbd>${i + 1}</kbd>${UNITS[x.kind].name}${x.path.length ? '' : '<small>대기</small>'}</button>`).join('') + (mine.length > 9 ? `<small>외 ${mine.length - 9}</small>` : '') + '</div>';
  if (h !== panelHtml) $('panel').innerHTML = panelHtml = h;
}
// 내용이 자주 바뀌므로 누르는 순간(pointerdown)에 처리해야 클릭이 씹히지 않는다
$('panel').onpointerdown = e => {
  const b = e.target.closest('button'); if (!b || b.disabled || e.button) return; e.preventDefault(); const d = b.dataset;
  if (d.u) focusUnit(+d.u); else if (d.a === 'found') act({ t: 'found', unit }); else if (d.a === 'build') act({ t: 'build', city, kind: d.k }); else if (d.a === 'cancel') act({ t: 'cancel', city, at: +d.i });
};
$('panel').onkeydown = e => { if (e.code === 'Enter') { e.target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); } };
function look(tile) { const o = center(G.map, tile); view.cam.tx = o.x; view.cam.tz = o.z; }
function focusUnit(id) { unit = id; city = 0; look(G.units.find(u => u.id === id).tile); }

const MINI = { [T.OCEAN]: '#1f4d68', [T.COAST]: '#3b86a6', [T.LAKE]: '#4b9dbd', [T.GRASS]: '#6fa544', [T.PLAINS]: '#b5ab52', [T.DESERT]: '#e0c587', [T.TUNDRA]: '#a3a288', [T.SNOW]: '#eef3f6' };
function drawMini() {
  const { map } = G, c = $('mini'), s = 4, fog = G.fog[me]; c.width = map.w * s + 2; c.height = map.h * s; const g = c.getContext('2d'); g.fillStyle = '#141d27'; g.fillRect(0, 0, c.width, c.height);
  const at = id => [id % map.w * s + ((id / map.w | 0) & 1) * 2, (id / map.w | 0) * s];
  fog.forEach((f, id) => { if (!f) return; const [x, y] = at(id); g.globalAlpha = f === 2 ? 1 : 0.6; g.fillStyle = map.relief[id] === 2 ? '#7b7269' : MINI[map.terrain[id]]; g.fillRect(x, y, s, s); }); g.globalAlpha = 1;
  const cities = G.cities.filter(x => G.known[me].has(x.id));
  g.globalAlpha = 0.75; for (const x of cities) { g.fillStyle = G.nations[x.owner].color; for (const t of x.territory) if (fog[t]) g.fillRect(...at(t), s, s); } g.globalAlpha = 1;
  const mark = (tile, r, owner) => { const [x, y] = at(tile); g.fillStyle = '#fff'; g.fillRect(x - r / 2 + 1, y - r / 2 + 1, r + 2, r + 2); g.fillStyle = G.nations[owner].color; g.fillRect(x - r / 2 + 2, y - r / 2 + 2, r, r); };
  for (const x of cities) mark(x.tile, x.capital ? 7 : 5, x.owner); for (const u of G.units) if (u.owner === me || fog[u.tile] === 2) mark(u.tile, 2, u.owner);
}
const miniGo = e => { const r = $('mini').getBoundingClientRect(); view.cam.tx = (e.clientX - r.left) / r.width * G.map.w * SQ3; view.cam.tz = (e.clientY - r.top) / r.height * G.map.h * 1.5; };
$('mini').onpointerdown = e => { $('mini').setPointerCapture(e.pointerId); miniGo(e); }; $('mini').onpointermove = e => { if (e.buttons) miniGo(e); };

function tooltip() {
  const tip = $('tip'); if (hover < 0 || !mouse) { tip.hidden = true; return; }
  const { map } = G, id = hover; tip.hidden = false;
  if (!G.fog[me][id]) tip.innerHTML = '<b>미탐사 지역</b>';
  else {
    const y = tileYield(map, id, 0), res = RESOURCES[map.resource[id]], c = G.cities.find(x => x.tile === id && G.known[me].has(x.id)), river = neighbors(map, id).some(n => map.rivers.has(edgeKey(id, n)));
    const name = [TERRAIN[map.terrain[id]].name, RELIEF[map.relief[id]], FEATURE[map.feature[id]].name].filter(Boolean).join(' · ');
    tip.innerHTML = `${c ? `<em>${G.nations[c.owner].name}의 ${c.capital ? '수도' : '도시'} ${esc(c.name)}</em>` : ''}<b>${name}</b>${river ? '<small>강가</small>' : ''}${res && res.era === 0 ? `<div>${res.icon} ${res.name}</div>` : ''}<div class="y">🌾 ${y[0]} &nbsp; 🔨 ${y[1]} &nbsp; 🪙 ${y[2]}</div>${map.relief[id] === 2 ? '<small>지나갈 수 없음</small>' : ''}`;
  }
  tip.style.transform = `translate(${Math.min(mouse.x + 18, innerWidth - 210)}px,${Math.min(mouse.y + 18, innerHeight - 130)}px)`;
}

// ---------- 조작 ----------
const cv = $('scene'); let drag = null;
cv.oncontextmenu = e => e.preventDefault();
cv.onpointerdown = e => { if (!running) return; cv.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, b: e.button, moved: 0 }; };
cv.onpointermove = e => {
  mouse = { x: e.clientX, y: e.clientY };
  if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.moved += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY;
  if (drag.moved < 5) return;
  if (drag.b === 2) view.cam.tyaw -= dx * 0.006; else pan(-dx * view.cam.dist * 0.00105, -dy * view.cam.dist * 0.00135);
};
cv.onpointerup = e => {
  const d = drag; drag = null; if (!d || d.moved >= 5 || !running) return;
  const id = view.pick(e.clientX, e.clientY); if (id < 0) return;
  if (d.b === 2) { if (unit) act({ t: 'move', unit, to: id }); }
  else if (d.b === 0) { // 같은 칸을 다시 누르면 유닛들, 도시 순서로 돌아가며 고른다
    const list = [...G.units.filter(x => x.owner === me && (x.progress > 0.5 ? x.path[0] : x.tile) === id).map(x => ({ unit: x.id })), ...G.cities.filter(c => c.tile === id && c.owner === me).map(c => ({ city: c.id }))];
    const i = list.findIndex(x => x.unit ? x.unit === unit : x.city === city), next = list[(i + 1) % list.length]; unit = next?.unit ?? 0; city = next?.city ?? 0;
  }
};
cv.onpointerleave = () => { mouse = null; };
cv.addEventListener('wheel', e => { e.preventDefault(); view.cam.tdist *= Math.exp(Math.sign(e.deltaY) * 0.13); }, { passive: false });
function pan(x, z) { const c = Math.cos(view.cam.tyaw), s = Math.sin(view.cam.tyaw); view.cam.tx += x * c + z * s; view.cam.tz += z * c - x * s; }
addEventListener('keydown', e => {
  if (!running || e.target.matches('input,select')) return; keys.add(e.code);
  if (e.code === 'KeyG') view.toggleGrid();
  if (e.code === 'KeyB' && unit) act({ t: 'found', unit });
  if (e.code === 'Space') { e.preventDefault(); const c = G.cities.find(x => x.owner === me && x.capital); if (c) { look(c.tile); city = c.id; unit = 0; } }
  const u = /^Digit[1-9]$/.test(e.code) && G.units.filter(x => x.owner === me)[+e.code[5] - 1]; if (u) focusUnit(u.id);
});
addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => keys.clear()); addEventListener('resize', view.resize);
addEventListener('beforeunload', e => { if (running && mode === 'host' && people.filter(p => p.human).length > 1) e.preventDefault(); });
let toastT; function toast(m) { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { $('toast').hidden = true; }, 2600); }

// ---------- 진행 ----------
// 규칙 계산은 화면 그리기와 따로 돈다. 방장이 다른 탭을 봐도 게임이 멈추지 않게 워커 시계를 쓴다.
function simTick() {
  const now = performance.now(), dt = Math.min(1, (now - simLast) / 1000); simLast = now; 
  if (mode === 'host' && room && (sinceSync += dt) >= 0.2) { sinceSync = 0; room.sync(); }
  if (!running || mode === 'guest') return;
  acc += dt; while (acc >= TICK) { acc -= TICK; step(G); runAI(G, mode === 'host' ? room.isAI : p => p !== me); }
  if (G.events[me].length) toast(G.events[me].splice(0).at(-1));
}
try { new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),50)'], { type: 'text/javascript' }))).onmessage = simTick; } catch { setInterval(simTick, 50); }
let panelAt = 0;
function loop(now) {
  requestAnimationFrame(loop); const dt = Math.min(0.1, (now - last) / 1000); last = now; if (!running) return;
  if (mode === 'guest') coast(G, me, dt);
  if (now - panelAt > 150) {
    panelAt = now; if (unit && !G.units.some(u => u.id === unit)) unit = 0; panel();
    const rev = G.knownRev[me] + '/' + G.cityRev + '/' + G.units.filter(u => u.owner === me || G.fog[me][u.tile] === 2).reduce((s, u) => (s * 31 + u.tile) | 0, 7); if (rev !== seenRev) { seenRev = rev; refresh(); }
    for (const l of labels) { const c = G.cities.find(x => x.id === l.c), bar = l.el.querySelector('i'); if (bar && c) { bar.style.width = c.queue.length ? Math.min(100, c.progress / unitCost(G, me, c.queue[0]) * 100) + '%' : '0'; l.el.classList.toggle('idle', !c.queue.length); } }
  }
  const has = (...k) => k.some(x => keys.has(x)) ? 1 : 0, v = view.cam.dist * 0.95 * dt;
  pan((has('KeyD', 'ArrowRight') - has('KeyA', 'ArrowLeft')) * v, (has('KeyS', 'ArrowDown') - has('KeyW', 'ArrowUp')) * v); view.cam.tyaw += (has('KeyQ') - has('KeyE')) * dt * 1.8; view.clampCam();
  hover = mouse && !drag ? view.pick(mouse.x, mouse.y) : -1;
  view.frame(dt, { selected: unit, hover }); tooltip();
  for (const { c: id, el } of labels) { const c = G.cities.find(x => x.id === id); if (!c) continue; const o = center(G.map, c.tile), p = view.project(o.x, view.groundY(c.tile) + 1.35, o.z); el.hidden = !p; if (p) el.style.transform = `translate(${p.x}px,${p.y}px) translate(-50%,-100%)`; }
}
requestAnimationFrame(loop);
if (cleanCode(location.hash).length === 5) $('joinCode').value = cleanCode(location.hash);
$('version').textContent = VERSION; show('home');
window.__wwe = { get G() { return G; }, get me() { return me; }, view, act }; // 자동 검사용
