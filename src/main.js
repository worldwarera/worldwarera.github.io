import { createView } from './view.js';
import { createGame, command, step, TICK, UNITS } from './sim.js';
import { TERRAIN, RELIEF, FEATURE, RESOURCES, SIZES, TYPES, T, tileYield, edgeKey } from './mapgen.js';
import { center, neighbors, SQ3 } from './hex.js';

const $ = id => document.getElementById(id), ME = 0;
const view = createView($('scene'));
let G = null, selected = 0, hover = -1, acc = 0, last = performance.now(), mouse = null, running = false;
const keys = new Set();

const newSeed = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 31]).join('');
for (const [k, v] of Object.entries(SIZES)) $('size').add(new Option(`${v.name} (${v.w}×${v.h})`, k, k === 'normal', k === 'normal'));
for (const [k, v] of Object.entries(TYPES)) $('type').add(new Option(v, k));
$('seed').value = newSeed();
$('reroll').onclick = () => { $('seed').value = newSeed(); };
$('setup').onsubmit = e => { e.preventDefault(); start({ seed: $('seed').value.trim().toUpperCase() || newSeed(), size: $('size').value, type: $('type').value, players: +$('players').value }); };
$('menuBtn').onclick = () => { running = false; $('menu').hidden = false; $('hud').hidden = true; $('seed').value = newSeed(); };

function flag(n) {
  const a = n.color, b = n.sub;
  const art = [`<rect y="7" width="30" height="6" fill="${b}"/>`, `<rect width="10" height="20" fill="${b}"/>`, `<circle cx="15" cy="10" r="5" fill="${b}"/>`, `<path d="M0 0L14 10L0 20Z" fill="${b}"/>`, `<path d="M0 20L30 0V7L10 20Z" fill="${b}"/>`, `<path d="M12 0h6v7h12v6H18v7h-6v-7H0V7h12Z" fill="${b}"/>`][n.flag];
  return `<svg class="flag" viewBox="0 0 30 20" aria-hidden="true"><rect width="30" height="20" fill="${a}"/>${art}</svg>`;
}
function start(opts) {
  G = createGame(opts); view.load(G, ME); running = true; acc = 0; selected = G.units.find(u => u.owner === ME).id; hover = -1;
  $('menu').hidden = true; $('hud').hidden = false; $('seedShow').textContent = '시드 ' + opts.seed;
  $('me').innerHTML = flag(G.nations[ME]) + `<div><b>${G.nations[ME].full}</b><small>수도 ${G.nations[ME].capital}</small></div>`;
  $('labels').innerHTML = G.cities.map(c => `<div class="label" data-c="${c.id}" hidden style="--c:${G.nations[c.owner].color}">${flag(G.nations[c.owner])}<span>${c.name}</span></div>`).join('');
  refresh(); location.hash = '';
}
// 시야가 바뀔 때만 다시 그리는 것들
function refresh() {
  const met = G.nations.filter(n => n.id !== ME && G.fog[ME][G.cities.find(c => c.owner === n.id).tile]);
  $('nations').innerHTML = `<h2>발견한 국가 ${met.length} / ${G.nations.length - 1}</h2>` + (met.length ? met.map(n => `<div class="nat">${flag(n)}<span>${n.full}</span></div>`).join('') : '<p>정찰병을 보내 다른 국가를 찾아보세요.</p>');
  const seen = G.fog[ME].reduce((s, f) => s + (f > 0), 0); $('explored').textContent = `탐사 ${Math.floor(seen / G.fog[ME].length * 100)}%`;
  drawMini(); unitPanel();
}
function unitPanel() {
  $('units').innerHTML = G.units.filter(u => u.owner === ME).map((u, i) => `<button data-u="${u.id}" class="${u.id === selected ? 'on' : ''}"><kbd>${i + 1}</kbd>${UNITS[u.kind].name}<small>${u.path.length ? '이동 중' : '대기'}</small></button>`).join('');
}
$('units').onclick = e => { const b = e.target.closest('button'); if (b) focusUnit(+b.dataset.u); };
function focusUnit(id) { selected = id; const p = view.unitPose(G.units.find(u => u.id === id)); view.cam.tx = p.x; view.cam.tz = p.z; unitPanel(); }

const MINI = { [T.OCEAN]: '#1f4d68', [T.COAST]: '#3b86a6', [T.LAKE]: '#4b9dbd', [T.GRASS]: '#6fa544', [T.PLAINS]: '#b5ab52', [T.DESERT]: '#e0c587', [T.TUNDRA]: '#a3a288', [T.SNOW]: '#eef3f6' };
function drawMini() {
  const { map } = G, c = $('mini'), s = 4; c.width = map.w * s + 2; c.height = map.h * s; const g = c.getContext('2d'); g.fillStyle = '#141d27'; g.fillRect(0, 0, c.width, c.height);
  G.fog[ME].forEach((f, id) => { if (!f) return; const x = id % map.w, y = id / map.w | 0; g.globalAlpha = f === 2 ? 1 : 0.6; g.fillStyle = map.relief[id] === 2 ? '#7b7269' : MINI[map.terrain[id]]; g.fillRect(x * s + (y & 1) * 2, y * s, s, s); });
  g.globalAlpha = 1;
  for (const x of [...G.cities, ...G.units]) { if (x.owner !== ME && !(x.name ? G.fog[ME][x.tile] : G.fog[ME][x.tile] === 2)) continue; const r = x.name ? 7 : 4; g.fillStyle = '#fff'; g.fillRect(x.tile % map.w * s - r / 2 + 1, (x.tile / map.w | 0) * s - r / 2 + 1, r + 2, r + 2); g.fillStyle = G.nations[x.owner].color; g.fillRect(x.tile % map.w * s - r / 2 + 2, (x.tile / map.w | 0) * s - r / 2 + 2, r, r); }
}
const miniGo = e => { const r = $('mini').getBoundingClientRect(); view.cam.tx = (e.clientX - r.left) / r.width * G.map.w * SQ3; view.cam.tz = (e.clientY - r.top) / r.height * G.map.h * 1.5; };
$('mini').onpointerdown = e => { $('mini').setPointerCapture(e.pointerId); miniGo(e); }; $('mini').onpointermove = e => { if (e.buttons) miniGo(e); };

function tooltip() {
  const tip = $('tip'); if (hover < 0 || !mouse) { tip.hidden = true; return; }
  const { map } = G, id = hover; tip.hidden = false;
  if (!G.fog[ME][id]) tip.innerHTML = '<b>미탐사 지역</b>';
  else {
    const y = tileYield(map, id, 0), res = RESOURCES[map.resource[id]], city = G.cities.find(c => c.tile === id), river = neighbors(map, id).some(n => map.rivers.has(edgeKey(id, n)));
    const name = [TERRAIN[map.terrain[id]].name, RELIEF[map.relief[id]], FEATURE[map.feature[id]].name].filter(Boolean).join(' · ');
    tip.innerHTML = `${city ? `<em>${G.nations[city.owner].name}의 수도 ${city.name}</em>` : ''}<b>${name}</b>${river ? '<small>강가</small>' : ''}${res && res.era === 0 ? `<div>${res.icon} ${res.name}</div>` : ''}<div class="y">🌾 ${y[0]} &nbsp; 🔨 ${y[1]} &nbsp; 🪙 ${y[2]}</div>${map.relief[id] === 2 ? '<small>지나갈 수 없음</small>' : ''}`;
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
  if (d.b === 2) { if (selected && !command(G, ME, { t: 'move', unit: selected, to: id })) toast('그곳으로는 갈 수 없습니다'); unitPanel(); }
  else if (d.b === 0) { const u = G.units.filter(x => x.owner === ME && (x.tile === id || (x.progress > 0.5 && x.path[0] === id))), i = u.findIndex(x => x.id === selected); selected = u.length ? u[(i + 1) % u.length].id : 0; unitPanel(); }
};
cv.onpointerleave = () => { mouse = null; };
cv.addEventListener('wheel', e => { e.preventDefault(); view.cam.tdist *= Math.exp(Math.sign(e.deltaY) * 0.13); }, { passive: false });
function pan(x, z) { const c = Math.cos(view.cam.tyaw), s = Math.sin(view.cam.tyaw); view.cam.tx += x * c + z * s; view.cam.tz += z * c - x * s; }
addEventListener('keydown', e => {
  if (!running || e.target.matches('input,select')) return; keys.add(e.code);
  if (e.code === 'KeyG') view.toggleGrid();
  if (e.code === 'Space') { e.preventDefault(); const c = center(G.map, G.cities[ME].tile); view.cam.tx = c.x; view.cam.tz = c.z; }
  const u = /^Digit[1-9]$/.test(e.code) && G.units.filter(x => x.owner === ME)[+e.code[5] - 1]; if (u) focusUnit(u.id);
});
addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => keys.clear()); addEventListener('resize', view.resize);
let toastT; function toast(m) { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { $('toast').hidden = true; }, 1800); }

function loop(now) {
  requestAnimationFrame(loop); const dt = Math.min(0.1, (now - last) / 1000); last = now; if (!running) return;
  acc += dt; let dirty = false; const moving = G.units.filter(u => u.owner === ME && u.path.length).length;
  while (acc >= TICK) { acc -= TICK; if (step(G).has(ME)) dirty = true; }
  if (dirty) refresh(); else if (moving !== G.units.filter(u => u.owner === ME && u.path.length).length) unitPanel();
  const has = (...k) => k.some(x => keys.has(x)) ? 1 : 0, v = view.cam.dist * 0.95 * dt;
  pan((has('KeyD', 'ArrowRight') - has('KeyA', 'ArrowLeft')) * v, (has('KeyS', 'ArrowDown') - has('KeyW', 'ArrowUp')) * v); view.cam.tyaw += (has('KeyQ') - has('KeyE')) * dt * 1.8; view.clampCam();
  hover = mouse && !drag ? view.pick(mouse.x, mouse.y) : -1;
  view.frame(dt, { selected, hover }); tooltip();
  for (const c of G.cities) { const el = $('labels').querySelector(`[data-c="${c.id}"]`), o = center(G.map, c.tile), p = G.fog[ME][c.tile] ? view.project(o.x, view.groundY(c.tile) + 1.25, o.z) : null; el.hidden = !p; if (p) el.style.transform = `translate(${p.x}px,${p.y}px) translate(-50%,-100%)`; }
}
requestAnimationFrame(loop);
window.__wwe = { get G() { return G; }, view, start, refresh }; // 자동 검사용
