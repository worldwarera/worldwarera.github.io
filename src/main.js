import { halves } from './squad.js';
import { createView } from './view.js';
import { LINES, atWar, resting, runs, bestSite, sitesOf, siteProblem, onTile, worksOf, buildProblem, held as taken, heldLeft, PINGS, friendsOf, createGame, command, step, remod, recalc, citiesOf, fighter, techProblem, itemCost, cityMax, TICK, MIN_NATIONS, MAX_NATIONS } from './sim.js';
import { applySnapshot, coast } from './sync.js';
import { runAI } from './ai.js';
import { hostRoom, joinRoom, fixedRoom, cleanCode, cleanName, cleanRoom, VERSION } from './net.js';
import { flagSvg } from './flags.js';
import { makeNations } from './names.js';
import { makeRng, hashSeed } from './rng.js';
import { maxHp, ERAS, UNITS, BUILDINGS, TECHS, SPEEDS, LEVELS as SKILL, LEVEL_KEYS, levelOf } from './data.js';
import { TERRAIN, RELIEF, FEATURE, RESOURCES, SIZES, TYPES, T, tileYield, edgeKey } from './mapgen.js';
import { createTutorial, enterStep, goalsOf, nowOf, tutorTick, STEPS } from './tutorial.js';
import { center, neighbors, distance, within, SQ3 } from './hex.js';
import { techHtml, techList, TREE_BACK } from './tree.js'; import { GOALS } from './plan.js';
import { buildText, guideHtml, resBenefit, perMin } from './guide.js';
import { mailOf } from './diplomacy.js';
import { keysHtml, keyAction, takeKey, waitingKey, stopWaiting, codeOf, actionOf, button, boxing } from './keys.js';
import { soundHtml, esc, icon, chances, controls, topHtml, politicsHtml, victoryHtml, helpHtml, cityHtml, unitsHtml, idleHtml, endHtml, spaceHtml, clock } from './ui.js';
import { firstCorps } from './corps.js';
import { face, corpsHtml, homeHtml, eventHtml, legionsHtml, roleAsk, corpsAsk, battleHtml, whyHtml, moodTag, riotLeft } from './warui.js';
import { foesOf, isRebel, prepLeft, closed as fenced } from './war.js'; import { moodOf, MOODS, rebelsOf } from './home.js';
import { createSound } from './sound.js';
import { playCinema } from './cinema.js'; import { STAGES } from './space.js';
import { diplomacyHtml, religionHtml, nationHtml, mineHtml, askHtml, askKey, spareAllOf, newFaith, peacePlan, newDeal, taxDeal, aidDeal, counterDeal, extendDeal, editDeal } from './envoy.js';

const store = (k, v) => { try { if (v === undefined) return localStorage[k] ?? ''; localStorage[k] = v; } catch { /* 저장소를 못 쓰면 기억하지 않는다 */ } return ''; };
const $ = id => document.getElementById(id), loud = k => { const n = parseInt(store(k), 10), old = { 0: 0, 1: 35 }[store('wweSound')] ?? 100; return n >= 0 && n <= 100 ? Math.round(n / 5) * 5 : old; }, sound = createSound({ sfx: loud('wweSfx'), bgm: loud('wweBgm') }), view = createView($('scene'), sound);
// mode: solo 혼자, host 방장(판정 담당), guest 참가자
let plots = null, mode = 'solo', room = null, fixed = '', G = null, me = 0, people = [], running = false, city = 0, hover = -1, mouse = null, last = performance.now(), simLast = last, acc = 0, sinceSync = 0, panel = '', armed = '', era = 0, fell = false, sel = [], epoch = 0;
const keys = new Set(), picked = () => [...new Set(sel.map(id => G.units.find(u => u.id === id)).map(u => u?.in ? G.units.find(s => s.id === u.in) : u))].filter(u => u && u.owner === me); // 배에 탄 유닛 대신 그 배를 고른 것으로 본다

// ---------- 메뉴 배경: 시대가 서로 다른 AI 국가들이 실제로 겨루는 경기 ----------
let tutor = null, demo = null, demoAt = 0, demoCity = 0;
function openDemo() {
  demo = createGame({ seed: newSeed(), size: 'normal', type: 'pangaea', speed: 'fast', players: 12 });
  demo.S.forEach((s, i) => { s.era = [7, 2, 5, 3, 6, 4, 1, 0][i % 8]; TECHS.forEach(t => t.era < s.era && s.techs.add(t.id)); s.gold = 300; remod(demo, i); });
  for (const c of demo.cities) { const s = demo.S[c.owner]; c.pop = 6 + s.era; for (let i = 0; i < 3; i++) step(demo); c.territory = within(demo.map, c.tile, 2).filter(t => demo.owner[t] < 0 || demo.owner[t] === c.owner); c.territory.forEach(t => demo.owner[t] = c.owner); for (const k of Object.keys(BUILDINGS).filter(k => s.techs.has(BUILDINGS[k].tech)).slice(-9 - s.era)) { const t = bestSite(demo, c, k); if (BUILDINGS[k].core) c.b.push(k); else if (t !== undefined) { c.b.push(k); c.at[k] = t; } } recalc(demo, c); }
  demo.cityRev++; view.load(demo, 0, true); demoCity = -1; demoAt = 0;
}
function demoFrame(dt) {
  demoAt -= dt; const caps = demo.cities.filter(c => c.capital); if (demoAt <= 0) { demoAt = 16; demoCity = (demoCity + 1) % caps.length; const o = center(demo.map, caps[demoCity].tile); Object.assign(view.cam, { x: o.x - 1.5, z: o.z, tx: o.x - 1.5, tz: o.z, dist: 15, tdist: 11.5 }); $('shade').animate([{ opacity: 1 }, { opacity: 0 }], 1400); }
  view.cam.tyaw += dt * 0.055; view.cam.yaw = view.cam.tyaw; view.frame(dt, {});
}

// ---------- 소리 ----------
for (const k of ['pointerdown', 'pointerup', 'click', 'keydown']) addEventListener(k, () => sound.unlock(), { capture: true, passive: true });
addEventListener('input', e => { const k = e.target.dataset?.vol; if (!k) return; const n = +e.target.value; sound.set(k, n); store(k === 'sfx' ? 'wweSfx' : 'wweBgm', String(n)); e.target.style.setProperty('--v', n + '%'); e.target.closest('.vol').querySelector('output').textContent = n + '%'; if (k === 'bgm') sound.preview(); });
addEventListener('change', e => { if (e.target.dataset?.vol === 'sfx') sound.play('click'); });
$('sound').onclick = () => { $('soundBody').innerHTML = soundHtml(sound); show('sounds'); };
$('menu').addEventListener('click', e => { const b = e.target.closest('button'); if (b && !b.disabled) sound.play('click'); });

// ---------- 메뉴 ----------
const paintKeys = () => { $('keysBody').innerHTML = touch ? `<dl class="keys">${controls(true)}</dl>` : keysHtml(); };
$('keys').onclick = () => { paintKeys(); show('controls'); $('controls').scrollTop = 0; }; $('keysBody').onclick = e => { const b = e.target.closest('[data-ui]'); if (b) { keyAction(b.dataset.ui.slice(4)); paintKeys(); } };
const newSeed = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 31]).join('');
const fill = (id, list, pick) => { for (const [k, v] of list) $(id).add(new Option(v, k, k === pick, k === pick)); };
fill('size', Object.entries(SIZES).map(([k, v]) => [k, `${v.name} (${v.w}×${v.h})`]), 'large'); fill('type', Object.entries(TYPES), 'isles'); fill('speed', Object.entries(SPEEDS).map(([k, v]) => [k, v[0]]), 'normal');
fill('level', Object.entries(SKILL).map(([k, v]) => [k, v.name]), 'normal'); fill('players', Array.from({ length: MAX_NATIONS - MIN_NATIONS + 1 }, (_, i) => [String(i + MIN_NATIONS), i + MIN_NATIONS + '개국']), '12');
$('name').value = store('wweName'); $('roomName').value = store('wweRoom');
const FIELDS = ['size', 'type', 'speed', 'players', 'level', 'ai', 'seed'], options = () => ({ seed: $('seed').value.trim().toUpperCase() || newSeed(), size: $('size').value, type: $('type').value, speed: $('speed').value, level: $('level').value, ai: $('ai').value, players: +$('players').value, look: mode === 'solo' && myLook ? String(myLook) : '' });
let myLook = 0; // 이름과 국기를 다시 뽑은 번호. 0이면 맵 번호가 정한 그대로
let guide = store('wweGuide'), guideOn = store('wweGuideOn') === '1'; if (!GOALS[guide]) guide = 'science'; const guiding = () => guideOn && !tutor ? guide : '';
function setGuide(on, goal = guide) { guideOn = on; guide = goal; store('wweGuideOn', on ? '1' : '0'); store('wweGuide', goal); }
function paintGuide() { $('guideBox').innerHTML = `<button type="button" class="sw ${guideOn ? 'on' : ''}" aria-pressed="${guideOn}" data-guide=""><span><b>기술 가이드</b><small>고른 승리에 맞는 기술을 추천합니다. 나에게만 보입니다</small></span><i>${guideOn ? '켜짐' : '꺼짐'}</i></button>${guideOn ? `<div class="picks">${Object.entries(GOALS).map(([k, g]) => `<button type="button" class="${k === guide ? 'on' : ''}" data-guide="${k}">${g.icon} ${g.name}</button>`).join('')}</div><p>${GOALS[guide].text}. 추천일 뿐이라 다른 기술도 마음대로 고를 수 있습니다.</p>` : ''}`; }
$('guideBox').onclick = e => { const b = e.target.closest('[data-guide]'); if (!b) return; if (b.dataset.guide) setGuide(true, b.dataset.guide); else setGuide(!guideOn); paintGuide(); };
const myName = () => { store('wweName', $('name').value.trim()); return cleanName($('name').value); };
function show(pane) { stopWaiting(); for (const p of ['home', 'lobby', 'waiting', 'controls', 'sounds']) $(p).hidden = p !== pane; $('menu').hidden = !pane; $('hud').hidden = !!pane; $('over').hidden = true; if (pane && !demo) openDemo(); }
function leave() { epoch++; lock?.release().catch(() => {}); lock = null; tutor = null; document.body.classList.remove('learning'); $('loading').hidden = true; room?.close(); room = null; running = false; G = null; later.clear(); why = null; fights = []; fightSig = ''; corpsView = { id: 0, mode: '' }; stack = -1; aiming = false; bannerQ = []; $('banner').hidden = true; $('news').innerHTML = $('react').innerHTML = ''; }
function home(message = '') { leave(); fixed = ''; $('error').textContent = message; $('error').hidden = !message; show('home'); }
let online = false, iAmReady = false; // 방이 열렸는지, 참가자인 내가 준비를 눌렀는지
function lobby(list, you, o) { // 대기실: 국가마다 깃발을 세운다
  const mine = mode !== 'guest', ns = makeNations(makeRng(hashSeed(o.seed + '/nations')), o.players, o.look); paintGuide(); for (const k of FIELDS) if ($(k).value !== String(o[k])) $(k).value = o[k]; $('rules').disabled = !mine;
  $('banners').innerHTML = ns.map((n, i) => `<li class="${list[i] ? 'human' : ''} ${i === you ? 'you' : ''}"><span class="cloth" style="--c:${n.color};--s:${n.sub}">${flagSvg(n)}</span><b>${n.name}</b><small>${list[i] ? esc(list[i].name) + (mode !== 'solo' && i === 0 ? ' (방장)' : i === you ? ' (나)' : '') : 'AI'}</small>${mode !== 'solo' && i > 0 && list[i] ? `<small class="rdy ${list[i].ready ? 'on' : ''}">${list[i].ready ? '준비 완료' : '준비 전'}</small>` : ''}${i === you ? '<button type="button" class="lookBtn" data-look>이름과 국기 바꾸기</button>' : ''}${list[i] ? '' : `<button type="button" class="lv ${levelOf(o, i)}" data-lv="${i}" ${mine ? 'title="누르면 이 국가의 난이도만 바뀝니다"' : 'disabled'}>${SKILL[levelOf(o, i)].name}</button>`}</li>`).join('');
  $('lobbyTitle').textContent = mode === 'solo' ? '혼자 하기' : fixed ? '고정방' : '친구와 하기'; $('fixedName').textContent = fixed; $('invite').hidden = mode === 'solo'; $('codeBox').hidden = !!fixed; const left = mode === 'solo' ? 0 : list.filter((x, i) => i && !x.ready).length; iAmReady = !mine && !!list[you]?.ready; $('go').hidden = !mine; $('go').disabled = mode === 'host' && (!online || left > 0); $('ready').hidden = mine; $('ready').textContent = iAmReady ? '준비 취소' : '준비'; $('ready').classList.toggle('main', !iAmReady); $('wait').hidden = mine && !left; $('wait').textContent = mine ? `${left}명이 아직 준비하지 않았습니다. 모두 준비하면 시작할 수 있습니다.` : !iAmReady ? '준비를 눌러야 게임을 시작할 수 있습니다.' : left ? `준비했습니다. 다른 참가자 ${left}명을 기다리는 중입니다.` : '모두 준비했습니다. 방장이 시작하기를 기다리는 중입니다.'; $('count').textContent = `사람 ${list.length}명, AI ${o.players - list.length}개국`; if ($('lobby').hidden) show('lobby');
}
const solo = () => lobby([{ name: myName(), human: true }], 0, options());
$('learn').onclick = () => { leave(); fixed = ''; mode = 'solo'; tutor = createTutorial(); begin(tutor.G, 0, [{ name: myName(), human: true }]); };
$('solo').onclick = () => { leave(); fixed = ''; mode = 'solo'; $('seed').value = newSeed(); solo(); };
const hostOn = {
  code: c => { if (!fixed) $('code').textContent = c; online = true; }, lobby: (p, o) => { people = p; lobby(p, 0, o); },
  people: (p, msg) => { people = p; if (msg) note(msg); }, error: why => running ? note(why) : home(why),
};
const guestOn = {
  data: fromHost, wait: () => note('연결이 끊겨 다시 들어가는 중입니다'),
  error: (why, gone) => { if (gone && fixed) regroup(why); else home(why); },
};
$('host').onclick = () => { leave(); fixed = ''; mode = 'host'; $('seed').value = newSeed(); online = false; $('code').textContent = '·····'; room = hostRoom({ look: myLook, name: myName(), opts: options(), on: hostOn }); };
const waiting = t => { $('waitText').textContent = t; show('waiting'); };
$('join').onsubmit = e => { e.preventDefault(); const code = cleanCode($('joinCode').value); if (code.length !== 5) { home('방 코드는 다섯 글자입니다.'); return; } leave(); fixed = ''; mode = 'guest'; waiting('방에 연결하는 중입니다'); room = joinRoom({ look: () => myLook, code, name: myName(), on: guestOn }); };
function enterFixed(name) {
  leave(); fixed = name; $('seed').value = newSeed(); online = false; waiting(`고정방 “${name}”에 들어가는 중입니다`);
  const fr = fixedRoom({ look: () => myLook, room: name, name: myName(), opts: options, hostOn, guestOn, onRole: r => { mode = r; } }); room = fr; for (const k of ['set', 'start', 'again', 'sync', 'isAI', 'cmd', 'look', 'ready']) fr[k] = (...a) => fr.now?.[k]?.(...a);
}
$('fixed').onsubmit = e => { e.preventDefault(); const n = cleanRoom($('roomName').value); if (!n) { home('고정방 이름을 적어 주세요.'); return; } store('wweRoom', n); enterFixed(n); };
function regroup(why) { // 고정방은 방장이 나가도 남은 사람들이 다시 모인다
  const name = fixed; leave(); fixed = name; waiting(`${why} 같은 방에 다시 모이는 중입니다`); const at = epoch; setTimeout(() => { if (at === epoch) enterFixed(name); }, 600 + Math.random() * 1800);
}
function fromHost(m) {
  if (m.t === 'lobby') { epoch++; running = false; G = null; people = m.people; lobby(m.people, m.you, m.opts); }
  else if (m.t === 'start') { const g = createGame(m.opts); for (let i = 0; i < g.fog[m.you].length; i++) g.fog[m.you][i] = Math.min(1, +m.fog[i] || 0); g.units = g.units.filter(u => u.owner === m.you); begin(g, m.you, m.people); }
  else if (!G) return;
  else if (m.t === 's') { applySnapshot(G, me, m); m.e?.forEach(note); }
  else if (m.t === 'people') people = m.people; else if (m.t === 'msg') note(m.m, true);
}
$('reroll').onclick = () => { $('seed').value = newSeed(); changed(); };
const changed = () => { if (mode === 'host') room?.set(options()); else if (mode === 'solo') solo(); };
for (const id of FIELDS) $(id).onchange = changed; $('level').onchange = () => { $('ai').value = ''; changed(); }; // 전체를 바꾸면 따로 정한 것은 지운다
$('banners').onclick = e => { if (e.target.closest('[data-look]')) { myLook = 1 + Math.floor(Math.random() * 999998); if (mode === 'solo') solo(); else room?.look(myLook); return; } const b = e.target.closest('[data-lv]'); if (!b || b.disabled) return; const i = +b.dataset.lv, l = $('ai').value.padEnd(MAX_NATIONS, '-').split(''); l[i] = (LEVEL_KEYS.indexOf(levelOf(options(), i)) + 1) % LEVEL_KEYS.length; $('ai').value = l.join(''); changed(); };
$('copy').onclick = async () => { const url = location.href.split('#')[0] + '#' + (fixed ? 'r=' + encodeURIComponent(fixed) : $('code').textContent); try { await navigator.clipboard.writeText(url); $('copy').textContent = '복사했습니다'; } catch { $('copy').textContent = url; } setTimeout(() => { $('copy').textContent = '초대 주소 복사'; }, 2500); };
$('lobby').onsubmit = e => { e.preventDefault(); if (mode === 'host') { room.set(options()); const r = room.start(); if (r) begin(r.G, 0, r.people); } else if (mode === 'solo') begin(createGame(options()), 0, [{ name: myName(), human: true }]); };
$('ready').onclick = () => room?.ready?.(!iAmReady);
for (const b of document.querySelectorAll('.back')) b.onclick = () => home();

function begin(game, player, list) {
  const again = running; running = false; G = game; me = player; people = list; demo = null; $('loading').hidden = false; $('menu').hidden = true; $('over').hidden = true;
  const at = ++epoch; setTimeout(() => { if (at === epoch) open3d(again); }, 60); // 안내 글이 먼저 보이게 한 박자 쉰다
}
let lock = null; async function awake() { try { if (running && !document.hidden) lock = await navigator.wakeLock?.request('screen'); } catch { /* 안 되는 기기 */ } } // 게임 중에는 휴대폰 화면이 꺼지지 않게
document.addEventListener('visibilitychange', () => { if (!document.hidden && running) awake(); });
function open3d(again) {
  if (mode !== 'guest' && !tutor) people.forEach((x, i) => { if (x?.human && G.tick === 0) firstCorps(G, i); });
  view.load(G, me); $('loading').hidden = true; show(null); running = true; acc = 0; simLast = performance.now(); sel = G.units.filter(u => u.owner === me).slice(0, 1).map(u => u.id); city = 0; hover = -1; era = G.S[me].era; fell = false; gaveUp = 0; reels = []; reel?.stop(); finale = 0; armed = ''; labelSig = ''; for (const x of pings) x.el.remove(); pings = []; $('log').innerHTML = $('news').innerHTML = $('react').innerHTML = ''; stack = -1; aiming = false; bannerQ = []; fresh = null; found = null;
  if (innerWidth < innerHeight) view.cam.tdist = 24; awake(); boxMode = false; mouse = null;
  if (tutor) { document.body.classList.add('learning'); panel = 'x'; setPanel(''); sel = []; enterStep(tutor, 0, ctx()); } else if (again) note('다시 연결됐습니다'); else { setPanel(store('wweSeen') || small() ? '' : 'help'); store('wweSeen', '1'); banner(G.nations[me].full, `수도 ${G.nations[me].capital}에서 시작합니다`); }
}
const act = c => { if (mode === 'guest') room.cmd(c); else { const why = command(G, me, c); if (why) note(why, true); } paintAt = 0; };

// ---------- 화면 정보 ----------
let soundPane = ''; // 막대를 끄는 동안 다시 그려지지 않게, 창을 열 때 한 번만 만든다
const PANELS = { tech: ['기술', () => small() ? techTree ? TREE_BACK + techHtml(G, me, looked, true, guiding()) : techList(G, me, techEra, looked, guiding()) : techHtml(G, me, looked, touch, guiding())], pol: ['정치', () => politicsHtml(G, me)], army: ['군단', () => corpsHtml(G, me, corpsView, picked())], home: ['내정', () => homeHtml(G, me)], dip: ['외교', () => diplomacyHtml(G, me, people, armed, deal)], rel: ['종교', () => religionHtml(G, me, faithNow())], mine: ['내 국가', () => mineHtml(G, me, armed, !!tutor)], nat: ['국가 정보', () => nationHtml(G, me, nat, people)], win: ['승리 조건', () => victoryHtml(G, me)], help: ['도움말', () => helpHtml(touch)], sound: ['효과음과 BGM', () => soundPane], guide: ['수치와 자원', () => guideHtml(G, me)] };
let corpsView = { id: 0, mode: '' }, why = null, fights = [], fightSig = ''; // 펼쳐 본 군단, 까닭을 보고 있는 전투, 지도 위의 전투 막대
let deal = null, faith = null, nat = 0, later = new Set(); // 만들고 있는 협상, 만들고 있는 종교, 보고 있는 국가, 나중에 보기로 한 알림
function faithNow() { const own = G.religions.find(r => r.p === me); if (!faith || faith.G !== G || faith.own !== own) faith = Object.assign(newFaith(G), { G, own }); if (!own && G.religions.some(r => r.icon === faith.icon || r.stem === faith.stem)) faith = Object.assign(newFaith(G), { id: faith.id, G, own }); return faith; }
function setPanel(p) { if (p === 'sound') soundPane = soundHtml(sound); deal = null; stack = -1; aiming = false; panel = panel === p ? '' : p; $('panel').hidden = !panel; $('panel').className = panel ? 'p-' + panel : ''; if (panel === 'tech') { looked = ''; techEra = -1; } document.body.classList.toggle('paneling', !!panel); for (const b of $('tabs').children) b.classList.toggle('on', b.dataset.ui === 'panel:' + panel); if (panel) { $('panelTitle').textContent = PANELS[panel][0]; put('panelBody', PANELS[panel][1]()); $('panelBody').scrollTop = 0; if (panel === 'tech') $('panelBody').querySelector('.node.focus')?.scrollIntoView({ inline: 'center', block: 'nearest' }); $('panelBody').scrollTop = 0; } }
const shown = {};
function put(id, html) { // 바뀐 때만 고쳐 쓰고, 스크롤과 초점은 그대로 둔다
  if (shown[id] === html) return; const el = $(id), rolls = () => el.querySelectorAll('[data-keep],.tree,.techinfo,.faces,.eras'), was = [...rolls()].map(k => [k.className, k.scrollLeft, k.scrollTop]), f = el.contains(document.activeElement) ? document.activeElement : null, tag = f && (f.dataset.do ? `[data-do='${f.dataset.do}']` : f.dataset.ui ? `[data-ui="${f.dataset.ui}"]` : '');
  shown[id] = html; el.innerHTML = html; [...rolls()].forEach((k, i) => { if (was[i]?.[0] === k.className) { k.scrollLeft = was[i][1]; k.scrollTop = was[i][2]; } }); // 고쳐 쓴 뒤에도 가로와 세로로 밀어 둔 자리를 지킨다
  if (tag) el.querySelector(tag)?.focus({ preventScroll: true });
}
// ---------- 튜토리얼 ----------
const ctx = () => ({ legion: aiming?.go ? aiming.corps : 0, sel, city, placing: aiming?.id ? plots : null, panel, cam: view.cam, touch, armed, deal, faith, stack, looked, small: small() });
const NEXT = '[data-ui="tutorNext"]', seen = q => [...document.querySelectorAll(q)].find(e => !e.disabled && e.offsetParent);
let aim = null, aimKey = '', lostAt = 0, stepAt = 0; // 지금 화살표로 가리킬 곳: { q: 선택자 } 단추, { tile } 땅, { gesture } 손짓
function go(i) { if (i >= STEPS.length) return; if (STEPS[i].close) setPanel(''); city = 0; enterStep(tutor, i, ctx()); aimKey = ''; stepAt = performance.now(); $('tutor').scrollTop = 0; const t = nowOf(tutor, ctx())?.tile; if (t >= 0) look(t); paintAt = 0; }
function paintTutor(now) {
  $('tutor').hidden = !tutor; if (!tutor) { aim = null; return; } const st = STEPS[tutor.at], goals = goalsOf(tutor, ctx()); if (!tutor.done && goals?.every(g => g[1])) { tutor.done = true; stepAt = now; $('tutor').scrollTop = 0; } const { done } = tutor;
  if (done && !st.after && !tutor.wait) tutor.wait = now + 1300; if (tutor.wait && now > tutor.wait) { go(tutor.at + 1); return; }
  const d = done || !goals ? null : nowOf(tutor, ctx()), hit = d?.press?.find(([q]) => seen(q)), say = d?.wait ?? d?.say ?? (hit ?? d?.press?.[0])?.[1] ?? '', read = !goals || done && st.after, last = read && !st.last ? '다 읽었으면 <b>다음</b>을 눌러요' : '';
  put('tutor', `<header><small>튜토리얼 ${tutor.at + 1}/${STEPS.length}</small><span class="bar"><i style="width:${(tutor.at + 1) / STEPS.length * 100}%"></i></span></header><h2 class="${done ? 'good' : ''}">${done ? '잘했어요!' : st.title}</h2>${(done && st.after ? st.after : st.text)(tutor, G, ctx()).map(t => `<p>${t}</p>`).join('')}${goals?.length > 1 && !done ? `<ul>${goals.map(([t, ok]) => `<li class="${ok ? 'ok' : ''}">${t}</li>`).join('')}</ul>` : ''}${say || last ? `<div class="todo ${d?.wait ? 'wait' : ''}"><small>${d?.wait ? '잠깐 기다려요' : '지금 할 일'}</small><span>${say || last}</span></div>` : ''}<div class="btns">${st.last ? '<button class="main" data-ui="tutorSolo">혼자 하기로 시작</button><button data-ui="quit">메뉴로</button>' : read ? '<button class="main" data-ui="tutorNext">다음</button>' : done ? '' : '<button class="skip" data-ui="tutorNext">건너뛰기</button>'}</div>`);
  document.body.style.setProperty('--th', $('tutor').offsetHeight + 'px');
  aim = hit ? { q: hit[0], say } : d?.tile >= 0 ? { tile: d.tile, say } : d?.gesture ? { gesture: d.gesture, say } : read && !st.last ? { q: NEXT, say: '다 읽었으면 여기', soft: true, ...(now - stepAt < 7000 && st.show ? { show: st.show, showSay: st.showSay } : {}) } : null;
  const cover = aim && !aim.gesture && !aim.soft && covered(aim); if (cover) aim = { q: cover, say: '먼저 이 창을 닫아요' };
  const key = aim ? tutor.at + (aim.q ?? '') + (aim.tile ?? '') : ''; if (key !== aimKey) { aimKey = key; lostAt = 0; if (aim?.q && !aim.soft) seen(aim.q)?.scrollIntoView({ block: 'center', inline: 'nearest' }); else if (aim?.tile >= 0 && !onView(aim.tile)) (city ? lookCity : look)(aim.tile); }
  else if (aim?.soft) { if (now - stepAt > 7000) { stepAt = -Infinity; if (clipped(seen(NEXT))) seen(NEXT).scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } } // 긴 설명은 읽을 시간을 준 뒤에 단추를 보여 준다
  else if (aim?.q && clipped(seen(aim.q))) { lostAt ||= now; if (now - lostAt > 2500) { lostAt = 0; seen(aim.q).scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' }); } } else lostAt = 0; // 목록을 밀어서 놓치면 다시 데려온다
}
const spotOf = t => { const o = center(G.map, t); return view.project(o.x, view.groundY(t), o.z); };
const free = () => { const wide = innerWidth > 820, side = innerHeight <= 500 && innerWidth > innerHeight, t = $('tutor').getBoundingClientRect(); if (city && !wide && !side) return { l: 24, r: innerWidth - 24, t: t.bottom + 12, b: $('city').getBoundingClientRect().top - 24 }; return { l: wide || side ? t.right + 24 : 24, r: innerWidth - (touch ? 110 : 40), t: wide || side ? 130 : t.bottom + 110, b: innerHeight - (side ? 40 : 130) }; }; // 안내 카드에 가리지 않는 땅
const onView = t => { const p = spotOf(t), f = free(); return p && p.x > f.l && p.x < f.r && p.y > f.t && p.y < f.b; };
function clipped(e) { const r = e.getBoundingClientRect(); for (let p = e.parentElement; p && p !== $('hud'); p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflow)) { const o = p.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; if (x < o.left || x > o.right || y < o.top || y > o.bottom) return true; } return false; }
function covered(a) { // 눌러야 할 곳이 다른 창에 가려져 있으면 그 창의 닫기 단추
  const e = a.q && seen(a.q), r = e?.getBoundingClientRect(), p = e ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : spotOf(a.tile); if (!p) return ''; const top = document.elementFromPoint(p.x, p.y); if (!top) return panel && !e ? '[data-ui="closePanel"]' : '';
  if (panel && !$('panel').contains(e) && ($('panel').contains(top) || !e)) return '[data-ui="closePanel"]'; return city && !$('city').contains(e) && $('city').contains(top) ? '[data-ui="close"]' : '';
}
function placeAim() { // 화살표와 테두리는 매 순간 따라다닌다
  const box = $('spot'), el = $('aim'), hide = () => { box.hidden = el.hidden = true; }; if (!aim || !tutor || !$('over').hidden) return hide(); const W = innerWidth, H = innerHeight; let r, side, say = aim.say, cls = '';
  if (aim.gesture) { const f = free(); box.hidden = true; r = { left: (f.l + f.r) / 2, right: (f.l + f.r) / 2, top: (f.t + f.b) / 2, bottom: (f.t + f.b) / 2 }; side = aim.gesture; }
  else if (aim.tile >= 0) {
    const p = spotOf(aim.tile), f = free(), x = p ? Math.max(f.l, Math.min(f.r, p.x)) : W / 2, y = p ? Math.max(f.t - 40, Math.min(f.b + 40, p.y)) : f.b, off = !p || Math.hypot(p.x - x, p.y - y) > 30, o = center(G.map, aim.tile), q = view.project(o.x + SQ3 / 2, view.groundY(aim.tile), o.z), w = p && q ? Math.max(34, Math.hypot(q.x - p.x, q.y - p.y) * 2) : 0;
    if (off) { r = { left: x, right: x, top: y, bottom: y }; side = !p || Math.abs(p.y - y) >= Math.abs(p.x - x) ? p && p.y < y ? 'below' : 'above' : p.x < x ? 'right' : 'left'; say = '이쪽이에요. 화면을 움직여요'; box.hidden = true; }
    else { r = { left: p.x - w / 2, right: p.x + w / 2, top: p.y - w * 0.32, bottom: p.y + w * 0.32 }; side = 'above'; cls = 'ground'; }
  } else {
    const e = seen(aim.show ?? aim.q), all = aim.show ? [...document.querySelectorAll(aim.show)].filter(e => e.offsetParent).map(e => e.getBoundingClientRect()) : e && !clipped(e) ? [e.getBoundingClientRect()] : []; if (!all.length) return hide();
    r = { left: Math.min(...all.map(a => a.left)) - 5, right: Math.max(...all.map(a => a.right)) + 5, top: Math.min(...all.map(a => a.top)) - 5, bottom: Math.max(...all.map(a => a.bottom)) + 5 }; say = aim.showSay ?? say; cls = aim.soft ? 'soft' : 'dim';
    const room = { below: H - r.bottom > 135, above: r.top > 135, right: W - r.right > 270, left: r.left > 270 }; side = (aim.show ? ['right'] : $('city').contains(e) || $('tools').contains(e) || aim.soft ? ['right', 'left', 'above', 'below'] : ['below', 'above', 'right', 'left']).find(k => room[k]) ?? (aim.show ? 'right' : 'above');
  }
  if (cls) { box.hidden = false; box.className = cls; Object.assign(box.style, { left: r.left + 'px', top: r.top + 'px', width: r.right - r.left + 'px', height: r.bottom - r.top + 'px' }); }
  if (aim.show && innerWidth <= 820) { el.hidden = true; return; } el.hidden = false; el.className = side; if (el.dataset.say !== say) { el.dataset.say = say; el.lastElementChild.innerHTML = say; } el.lastElementChild.hidden = !say;
  const x = side === 'right' ? r.right : side === 'left' ? r.left : (r.left + r.right) / 2, y = side === 'below' ? r.bottom : side === 'above' ? r.top : (r.top + r.bottom) / 2, w = el.lastElementChild.offsetWidth / 2 + 8; el.style.transform = `translate(${x}px,${y}px)`; el.style.setProperty('--dx', (side === 'right' || side === 'left' ? 0 : Math.max(w - x, Math.min(W - w - x, 0))) + 'px');
}
let towns = null, townsOf = null; // 이미 있던 도시들. 새로 세운 내 도시를 알아채려고 기억한다
function hearTowns() { const old = townsOf === G ? towns : null; townsOf = G; towns = new Set(old ?? []); let mine = false; for (const c of G.cities) { if (old && !old.has(c.id) && c.owner === me) mine = true; towns.add(c.id); } if (mine) sound.play('tech'); }
let studying = null; // 연구하던 기술이 끝난 순간을 알아챈다
let fresh = null; // 새로 할 수 있게 된 일을 알아채서 소리를 내고, 단추 위에 빨간 숫자를 띄운다
function paintBadges() {
  const now = chances(G, me), all = Object.entries(now).flatMap(([t, l]) => l.map(k => t + k)); if (fresh?.G !== G) fresh = { G, known: new Set(all), seen: new Set(all) }; if (panel in now) for (const k of now[panel]) fresh.seen.add(panel + k);
  let added = false; for (const k of all) if (!fresh.known.has(k)) { fresh.known.add(k); added = true; } for (const k of [...fresh.known]) if (!all.includes(k)) { fresh.known.delete(k); fresh.seen.delete(k); }
  for (const b of $('tabs').children) { const p = b.dataset.ui.split(':')[1], n = now[p]?.filter(k => k[0] === '!' || !fresh.seen.has(p + k)).length ?? 0; let i = b.querySelector('.badge'); if (!n) { i?.remove(); continue; } if (!i) { i = document.createElement('i'); i.className = 'badge'; b.append(i); } if (i.textContent !== String(n)) i.textContent = n; }
  return added;
}
let cityTab = 'u', techTree = false; // 휴대폰: 도시 창에서 보는 쪽, 기술을 이어진 그림으로 볼지
let techEra = -1; // 휴대폰 기술 목록에서 보고 있는 시대. -1이면 지금 시대
const small = () => innerWidth <= 820 || innerHeight <= 500; // 휴대폰 크기 화면. shell.html의 '휴대폰' 조건과 같아야 한다
let looked = ''; // 기술표에서 자세히 보고 있는 기술. 마우스를 올리면 바뀐다
$('panelBody').addEventListener('pointerover', e => { if (panel !== 'tech' || e.pointerType === 'touch') return; const id = e.target.closest('.node')?.dataset.t; if (id && id !== looked) { looked = id; paintAt = 0; } });
function hearTech() { const S = G.S[me], done = studying?.G === G && S.techs.has(studying.id) && S.research !== studying.id; if (paintBadges() || done) sound.play('complete'); studying = { G, id: S.research }; }
let gaveUp = 0; // 나가기로 항복한 때
let monk = -1; // 새로 부른 선교사를 바로 고르려고 기억해 둔 번호
let dressed = 0, labels = [], labelSig = '', paintAt = 0, miniAt = 0;
function paint(now) {
  if (G.dressRev !== dressed) { dressed = G.dressRev; labelSig = ''; } hearTowns(); hearTech();
  if (monk >= 0) { const u = G.units.find(u => u.kind === 'missionary' && u.owner === me && u.id > monk); if (u) { sel = [u.id]; monk = -1; } }
  put('legions', G.S[me].alive ? legionsHtml(G, me, aiming?.go ? aiming.corps : 0) : ''); if (stack >= 0 && !(unitsAt(stack).some(u => sel.includes(u.id)))) stack = -1; sel = picked().map(u => u.id); const c = G.cities.find(x => x.id === city && runs(G, me, x) && x.y), list = picked(), S = G.S[me]; if (!c) city = 0; if (aiming?.id && (!c || c.id !== aiming.city || buildProblem(G, c, 'b:' + aiming.id, me))) aiming = false; if (site && !(c && site in c.at)) site = ''; plots = plotsOf();
  put('top', topHtml(G, me, guiding())); if (panel) { put('panelBody', PANELS[panel][1]()); } $('city').hidden = !c; if (c) put('city', cityHtml(G, me, c, aiming, armed, site, small() ? site ? 'b' : cityTab : '')); put('bottom', list.length ? unitsHtml(G, me, list, armed, stack >= 0 ? unitsAt(stack) : []) : idleHtml(G, me)); { const over = small() ? innerHeight - $('bottom').getBoundingClientRect().top + 6 + 'px' : ''; $('legions').style.bottom = over; $('tools').style.bottom = !tutor && !city && innerWidth < innerHeight ? over : ''; } // 휴대폰에서는 아래 창 바로 위에 둔다
  const mail = mailOf(G, me), ask = !tutor && !panel && S.alive && !G.over ? mail.length ? askHtml(G, me) : eventHtml(G, me) || !city && roleAsk(G, me) || corpsAsk(G, me) || askHtml(G, me, later.has(askKey(G, me))) : ''; paintWar(); $('ask').hidden = !ask; put('ask', ask); { const h = panel || !G.space?.length ? '' : spaceHtml(G, me, small() ? 1 : 2); $('space').hidden = !h; put('space', h); document.body.classList.toggle('racing', !!h); }
  const spot = c ? c.rally ?? -1 : S.rally; flagAt = spot; line = c && spot >= 0 && spot !== c.tile ? [c.tile, spot] : null; const team = friendsOf(G, me).length > 0; $('pingBtn').hidden = $('pingTool').hidden = !team; $('pingBtn').style.bottom = $('map').offsetHeight + 24 + 'px'; if (aiming === 'ping' && !team) aiming = false; $('gather').hidden = !aiming; $('rally').hidden = !(spot >= 0); document.body.classList.toggle('aiming', !!aiming); document.body.classList.toggle('striking', !!aiming?.corps && !aiming.go); document.body.classList.toggle('placing', !!aiming?.id); if (aiming?.id) put('gatherText', `<b>${BUILDINGS[aiming.id].name}: 지을 칸을 ${touch ? '누르세요' : '클릭하세요'}</b><small>초록색 칸에 지을 수 있습니다</small>`); else if (typeof aiming === 'number') put('gatherText', `<b>${esc(G.cities.find(x => x.id === aiming)?.name ?? '')}에서 만든 유닛이 모일 칸을 ${touch ? '누르세요' : '클릭하세요'}</b>`); else if (aiming?.go) put('gatherText', `<b>${S.corps.find(x => x.id === aiming.corps)?.n ?? ''}군단이 갈 곳을 ${touch ? '누르세요' : '클릭하세요'}</b><small>적 도시를 ${touch ? '누르면' : '클릭하면'} 공격합니다</small>`); else if (aiming?.corps) put('gatherText', `<b>${S.corps.find(x => x.id === aiming.corps)?.n ?? ''}군단이 공격할 도시를 ${touch ? '누르세요' : '클릭하세요'}</b><small>빛나는 이름표가 공격할 수 있는 도시입니다</small>`); else if (aiming === 'ping') put('gatherText', `<b>동맹에게 보일 칸을 ${touch ? '누르세요' : '클릭하세요'}</b><span class="pk">${Object.entries(PINGS).map(([k, [t, i]]) => `<button class="${pingKind === k ? 'on' : ''}" data-ui="pingkind:${k}">${i} ${t}</button>`).join('')}</span>`); else if (aiming) put('gatherText', `<b>${gatherers().length ? `고른 유닛 ${gatherers().length}개를` : '싸우는 유닛을 모두'} 모을 칸을 ${touch ? '누르세요' : '클릭하세요'}</b>${gatherers().length ? '' : '<small>새로 만드는 유닛도 그곳으로 모입니다</small>'}`);
  const alert = mail.length > 0; $('dipBtn').classList.toggle('alert', !!alert);
  const known = G.cities.filter(x => G.known[me].has(x.id)), sig = known.map(x => [x.id, G.nations[x.owner].name, x.pop, x.r, taken(G, x), !!x.riot, !!x.broke, !!x.ring, x.owner === me && moodOf(x), x.owner === me && !x.role, x.owner === me && !!riotLeft(x)].join()).join('/');
  if (sig !== labelSig) { labelSig = sig; $('labels').innerHTML = known.map(x => `<button class="label" tabindex="-1" data-ui="${runs(G, me, x) ? 'city:' + x.id : 'nat:' + x.owner}" data-city="${x.id}" style="--c:${G.nations[x.owner].color}"><u>${x.pop}</u>${flagSvg(G.nations[x.owner])}<span><b>${G.nations[x.owner].name}</b>${x.capital ? '★ ' : ''}${esc(x.name)}${G.religions[x.r] ? ' ' + G.religions[x.r].icon : ''}${taken(G, x) ? ` <em>점령지 ${clock(heldLeft(G, x))}</em>` : ''}${x.riot ? ' <em class="rage">반란</em>' : x.broke ? ' <em class="rage">방어 무너짐</em>' : x.ring ? ' <em class="rage">포위됨</em>' : x.owner === me && riotLeft(x) ? ` <em class="rage" data-anger>반란까지 ${clock(riotLeft(x))}</em>` : ''}${x.owner === me && !x.role ? ' <small class="need">역할 정하기</small>' : ''}${x.owner === me && !taken(G, x) ? `<i class="mood m${moodOf(x)}" title="민심: ${MOODS[moodOf(x)]}">${face(x)}</i>` : ''}</span><i></i><s></s></button>`).join(''); labels = known.map((x, i) => ({ id: x.id, tile: x.tile, el: $('labels').children[i] })); }
  const by = new Map(known.map(x => [x.id, x]));
  for (const l of labels) { const x = by.get(l.id); if (!x) continue; const mine = x.owner === me, line = x.bq.length ? LINES.b : LINES.u, key = mine && x[line.q][0]; l.el.children[3].style.width = key ? Math.min(100, x[line.p] / itemCost(G, me, key) * 100) + '%' : '0'; const rage = l.el.querySelector('[data-anger]'); if (rage) { const v = `반란까지 ${clock(riotLeft(x))}`; if (rage.textContent !== v) rage.textContent = v; } const em = l.el.querySelector('em:not(.rage)'); if (em) { const v = `점령지 ${clock(heldLeft(G, x))}`; if (em.textContent !== v) em.textContent = v; } l.el.classList.toggle('theirs', !runs(G, me, x)); l.el.classList.toggle('idle', mine && resting(x)); const max = mine ? cityMax(x) : Math.max(260, cityMax(x)); l.el.children[4].style.width = x.hp < max - 1 ? Math.max(3, x.hp / max * 100) + '%' : '0'; l.el.classList.toggle('foe', G.S[me].war.has(x.owner)); }
  document.body.classList.toggle('picked', !!sel.length); document.body.classList.toggle('watching', !S.alive); $('boxBtn').classList.toggle('on', boxMode); $('dropBtn').hidden = !sel.length; document.body.classList.toggle('citying', !!c);
  paintTutor(now); if (!G) return;
  if (now - miniAt > 500) { miniAt = now; drawMini(); }
  if (S.era > era) { era = S.era; banner(ERAS[era] + ' 시대', '새로운 기술과 제도를 쓸 수 있습니다'); }
  if (!S.alive && !fell) { fell = true; banner(S.quit ? '항복' : '멸망', `${S.quit ? '' : '모든 도시를 잃었습니다. '}이제 지도 전체를 보며 관전합니다`); setPanel(''); sel = []; city = 0; aiming = false; }
  if (G.over?.how === 'science' && !finale) { finale = 1; reels = []; reel?.stop(); setPanel(''); showReel({ p: G.over.p, step: STAGES.length - 1, end: true }); }
  if (G.over && $('over').hidden && !(reel && finale === 1)) { finale = 2; $('over').innerHTML = endHtml(G, me, people, mode); $('over').hidden = false; setPanel(''); }
}
function paintWar() { // 지도 위의 전투 막대, 준비 시간, 전투의 까닭
  const l = (G.battles ?? []).filter(b => G.fog[me][b.a] === 2 || G.fog[me][b.b] === 2), s = l.map(b => b.a + '-' + b.b + '-' + b.p).join(); if (s !== fightSig) { fightSig = s; $('battles').innerHTML = l.map((b, i) => `<button class="fightbar ${b.p === me || b.q === me ? 'ours' : ''}" tabindex="-1" data-ui="fight:${i}"></button>`).join(''); fights = l.map((b, i) => ({ b, el: $('battles').children[i], html: '' })); }
  fights.forEach((f, i) => { f.b = l[i]; const h = battleHtml(G, me, f.b); if (h !== f.html) f.el.innerHTML = f.html = h; });
  if (why) { const b = l.find(b => b.a === why.a && b.b === why.b) ?? l.find(b => [b.a, b.b].some(t => t === why.a || t === why.b)); if (b) { why = { a: b.a, b: b.b, seen: performance.now() }; put('why', whyHtml(G, me, b)); } else if (performance.now() - why.seen > 4000) why = null; } $('why').hidden = !why || !!panel || !!city; document.body.classList.toggle('whying', !$('why').hidden);
  const wait = G.S[me].alive ? foesOf(G, me).map(o => [o, prepLeft(G, me, o)]).filter(x => x[1]) : []; $('prep').hidden = !wait.length || !!panel; put('prep', wait.map(([o, n]) => `<button data-ui="panel:army">${flagSvg(G.nations[o])}<b>${G.nations[o].name}</b> 전쟁 준비 <b class="call">${n}초</b></button>`).join(''));
}
function seeFight(i) { // 앞줄과 뒷줄이 모두 보이게 화면을 맞춘다
  const f = fights[i]; if (!f) return; const a = center(G.map, f.b.a), b = center(G.map, f.b.b), tall = innerWidth < innerHeight; why = { a: f.b.a, b: f.b.b, seen: performance.now() }; view.cam.tx = (a.x + b.x) / 2; view.cam.tz = (a.z + b.z) / 2 + (tall ? 1.5 : 0); view.cam.tdist = tall ? 19 : 12; city = 0; if (panel) setPanel('');
}
let pings = [], pingKind = 'atk', line = null; // 지도에 떠 있는 핑, 찍을 핑의 종류, 붉은 점선으로 이을 도시와 집결지
let legion = 0, flagAt = -1, stack = -1, aiming = false; // aiming이 숫자면 그 번호 도시의 집결지를, { city, id }면 건물 지을 칸을 고르는 중
let site = ''; // 도시 창에서 자세히 보는 건물
function plotsOf() { // 건물을 지을 수 있는 칸과 막힌 칸
  if (!aiming?.id) return null; const c = G.cities.find(x => x.id === aiming.city && runs(G, me, x)); if (!c) return null; const ok = sitesOf(G, c, aiming.id); return { ...aiming, ok, no: c.territory.filter(t => t !== c.tile && !ok.includes(t)) };
}
// // 유닛 목록을 띄운 칸, 군대를 모을 곳을 고르는 중인지
const unitsAt = t => G.units.filter(x => x.owner === me && !x.in && (x.progress > 0.5 ? x.path[0] : x.tile) === t), gatherers = () => { const l = picked().filter(u => fighter(u.kind)); return l.length > 1 ? l : []; };
let found = null; // 찾아 준 자원의 자리
function findRes(key) { // 본 적 있는 땅에서 가장 가까운 자원을 보여 주고, 빌려줄 수 있는 국가도 알려 준다
  const r = RESOURCES.find(r => r?.key === key), home = citiesOf(G, me)[0]; if (!home) return; const all = [], { map } = G; for (let i = 0; i < map.resource.length; i++) if (RESOURCES[map.resource[i]]?.key === key && G.fog[me][i] && G.owner[i] !== me) all.push(i);
  const near = t => Math.min(...citiesOf(G, me).map(c => distance(map, c.tile, t))), free = all.filter(t => G.owner[t] < 0).sort((a, b) => near(a) - near(b)), t = free[0] ?? all.sort((a, b) => near(a) - near(b))[0], who = G.nations.filter(n => n.id !== me && G.S[me].met.has(n.id) && G.S[n.id].alive && spareAllOf(G, n.id)[key] > 0).map(n => n.name), lend = who.length ? ` 빌려줄 수 있는 국가: ${who.slice(0, 3).join(', ')}.` : '';
  setPanel(''); city = 0; if (t !== undefined) { look(t); found = { t, until: performance.now() + 15000 }; $('found').textContent = `${r.icon} ${r.name}`; }
  card('react', `<span class="sym">${r.icon}</span><div><b>${t === undefined ? `아직 찾은 ${r.name} 자원이 없습니다` : `가장 가까운 ${r.name} 자원입니다`}</b><p>${t === undefined ? '정찰병으로 더 넓은 땅을 살펴보세요.' : G.owner[t] < 0 ? '이 땅 가까이에 도시를 세우면 쓸 수 있습니다.' : `${G.nations[G.owner[t]].name}의 땅입니다. 외교로 빌려 올 수 있습니다.`}${lend}</p></div>`, '#e8b84e', 12000, 2);
}
function showPing(e) { // 화면 밖이면 가장자리에 붙어 있고, 누르면 그곳으로 간다
  const n = G.nations[e.p], [text, sign] = PINGS[e.kind], el = document.createElement('button'); el.type = 'button'; el.className = 'pin ' + e.kind; el.dataset.ui = 'look:' + e.to; el.innerHTML = `<i><b>${sign}</b></i><span>${flagSvg(n)}${e.p === me ? '우리' : esc(n.name)}: ${text}</span>`; $('hud').append(el);
  for (const x of pings.filter(x => x.p === e.p)) x.el.remove(); pings = pings.filter(x => x.p !== e.p); pings.push({ p: e.p, to: e.to, el, until: performance.now() + 10000 }); sound.play('ping'); miniAt = 0;
}
const rebelAt = (t, r = 0) => G.units.some(u => !u.in && G.nations[u.owner].rebel === me && distance(G.map, u.tile, t) <= r) || G.cities.some(c => c.riot && c.owner === me && distance(G.map, c.tile, t) <= r); // 누른 곳에 우리나라의 반란군이 있는지
const quell = (id, tile) => { act({ t: 'corps', do: 'order', id, order: 'quell' }); mark(tile); navigator.vibrate?.(20); };
function strike(c, tile = c?.tile ?? -1) { const { corps } = aiming; if ((!c || c.owner === me) && tile >= 0 && rebelAt(tile, 1)) { aiming = false; quell(corps, tile); return; } if (!c || c.owner === me || !G.known[me].has(c.id)) { note('공격할 적 도시를 고르세요', true); return; } if (!atWar(G, me, c.owner) && G.nations[c.owner].rebel === undefined) { note(`${G.nations[c.owner].name}: 먼저 전쟁을 선포해야 합니다`, true); return; } act({ t: 'corps', do: 'order', id: corps, order: 'attack', target: c.id }); aiming = false; mark(c.tile); navigator.vibrate?.(20); }
// 군단 단추: 누르면 그 군단을 고르고 갈 곳을 기다린다. 땅을 누르면 이동, 적 도시를 누르면 공격
function callLegion(id) {
  const l = G.units.filter(u => u.owner === me && u.corps === id && !u.in), again = aiming?.go && aiming.corps === id; if (!G.S[me].corps.some(c => c.id === id)) return;
  if (!l.length && !G.units.some(u => u.owner === me && u.corps === id)) { corpsView = { id, mode: 'edit' }; if (panel !== 'army') setPanel('army'); note('비어 있는 군단입니다. 구성을 정하고 만들기를 누르세요'); return; }
  if (panel) setPanel(''); city = 0; stack = -1; sel = l.map(u => u.id); legion = id; if (again && l.length) { const by = new Map(); for (const u of l) by.set(u.tile, (by.get(u.tile) ?? 0) + 1); look([...by].sort((a, b) => b[1] - a[1])[0][0]); } aiming = { corps: id, go: true };
}
function legionGo(id, tile) {
  const f = G.cities.find(c => c.tile === tile && c.owner !== me && G.known[me].has(c.id)); if (f && !atWar(G, me, f.owner) && G.nations[f.owner].rebel === undefined) { note(`${G.nations[f.owner].name}: 먼저 전쟁을 선포해야 합니다`, true); return; }
  if (!f && rebelAt(tile)) { quell(id, tile); return; }
  act(f ? { t: 'corps', do: 'order', id, order: 'attack', target: f.id } : { t: 'corps', do: 'order', id, order: 'stay', target: tile }); mark(tile); navigator.vibrate?.(20);
}
function sendTo(tile) { // 고른 유닛을 보낸다. 군단 단추로 고른 채면 군단 전체의 명령이 된다
  const l = legion ? G.units.filter(u => u.owner === me && u.corps === legion && !u.in) : []; if (l.length && l.length === sel.length && l.every(u => sel.includes(u.id))) { legionGo(legion, tile); return; } legion = 0; act({ t: 'move', units: sel, to: tile }); mark(tile);
}
function gatherAt(id) { if (aiming?.go) { const c = aiming.corps; aiming = false; legionGo(c, id); return; } if (aiming?.corps) { strike(G.cities.filter(c => distance(G.map, c.tile, id) <= 1).sort((a, b) => distance(G.map, a.tile, id) - distance(G.map, b.tile, id))[0], id); return; } if (aiming?.id) { const c = G.cities.find(x => x.id === aiming.city), why = siteProblem(G, c, aiming.id, id); if (why) { note(why, true); return; } act({ t: 'build', city: c.id, item: 'b:' + aiming.id, at: id }); site = ''; aiming = false; plots = null; mark(id); navigator.vibrate?.(20); return; } if (aiming === 'ping') { act({ t: 'ping', to: id, kind: pingKind }); aiming = false; return; } if (typeof aiming === 'number') { act({ t: 'rally', city: aiming, to: id }); aiming = false; mark(id); return; } aiming = false; const l = gatherers(), c = { t: 'gather', to: id }; if (l.length) c.units = l.map(u => u.id); else c.keep = true; act(c); mark(id); navigator.vibrate?.(20); }
function card(box, html, color, ms, max) { const d = document.createElement('div'); d.style.setProperty('--c', color); d.innerHTML = html; $(box).append(d); while ($(box).children.length > max) $(box).firstChild.remove(); setTimeout(() => d.remove(), ms); }
// 과학 계획이 끝나면 모든 국가의 화면에 발사 장면을 튼다. 누르면 커지고, 언제든 닫을 수 있다. 이민선은 화면 가득 보여 준 뒤 결과로 넘어간다
let reel = null, reels = [], finale = 0; const REEL = [['로켓이 땅을 떠납니다', '인공위성이 지구를 돌기 시작합니다'], ['달로 가는 로켓이 떠납니다', '달에 내려 국기를 세웁니다'], ['사람들을 태운 이민선이 떠납니다', '새로운 별을 향해 나아갑니다']];
function showReel(e) {
  if (reel) { reels.push(e); return; } const n = G.nations[e.p], box = $('cine'); box.className = e.end ? 'big' : ''; box.hidden = false; box.innerHTML = `<canvas></canvas><header>${flagSvg(n)}<div><b>${esc(n.name)}</b><h3>${STAGES[e.step].name}</h3></div><button type="button">${e.end ? '건너뛰기' : '✕'}</button></header><p></p>`;
  const p = box.querySelector('p'), over = () => { clearInterval(tick); reel = null; box.hidden = true; box.innerHTML = ''; paintAt = 0; if (reels.length && running && !G.over) showReel(reels.shift()); }, tick = setInterval(() => { p.textContent = REEL[e.step][reel?.t > 6.2 ? 1 : 0]; }, 200); p.textContent = REEL[e.step][0];
  try { reel = playCinema(box.querySelector('canvas'), { step: e.step, nation: n, phone: small(), end: over }); } catch { over(); return; }
  sound.play('explosion', 0.5, 0, 0.6); box.querySelector('button').onclick = x => { x.stopPropagation(); reel?.stop(); }; box.onclick = () => { if (!e.end) box.classList.toggle('big'); };
}
function news(e) { // 글 한 줄로는 놓치기 쉬운 소식
  if (e.k === 'event') { sound.play('complete'); paintAt = 0; return; }
  const n = G.nations[e.o ?? e.p]; if (!n) return;
  if (e.k === 'space') { const d = STAGES[e.step]; banner(d.name, `${e.p === me ? '우리가' : n.name + '에서'} ${josa2(d.name)} 준비합니다 (과학 승리 ${e.step + 1}/${STAGES.length}단계)${e.step === STAGES.length - 1 && e.p !== me ? '. 끝나기 전에 막아야 합니다' : ''}`, e.p === me ? '' : 'warn', flagSvg(n)); return; }
  if (e.k === 'launch') { view.launch(e); if (!G.over && e.step < STAGES.length - 1) { sound.play('complete'); showReel(e); } return; }
  if (e.k === 'war') { const mine = e.by === me, last = bannerQ.at(-1); if (last?.foes) { last.foes.push(n.name); return; } bannerQ.push({ foes: [n.name], mine, direct: e.by === e.o, flag: flagSvg(n) }); nextBanner(); }
  else if (e.k === 'peace') { const last = bannerQ.at(-1); if (last?.calm) { last.calm.push(n.name); return; } bannerQ.push({ calm: [n.name], flag: flagSvg(n) }); nextBanner(); }
  else if (e.k === 'ping') showPing(e);
  else if (e.k === 'riot') { const c = G.cities.find(x => x.id === e.city); banner('반란', `${c ? c.name + '에서 ' : ''}반란이 일어났습니다. 군단으로 공격해 모두 물리치세요`, 'warn', flagSvg(n)); if (c) look(c.tile); }
  else if (e.k === 'era') { const gap = e.era - G.S[me].era; card('news', `${flagSvg(n)}<div><b>${esc(n.name)}</b><h3>${ERAS[e.era]} 시대 진입</h3><small>${e.first ? '세계에서 가장 먼저 도달했습니다' : gap > 0 ? `우리보다 ${gap}시대 앞섭니다` : gap === 0 ? '우리와 같은 시대입니다' : `우리보다 ${-gap}시대 뒤입니다`}</small></div>`, n.color, 14000, 3); }
  else if (e.k === 'react') { const word = { yes: '받아들임', no: '거절', maybe: '역제안' }[e.mood]; card('react', `${flagSvg(n)}<div><b>${esc(n.name)}의 반응</b> <span class="mk">${e.mood === 'sorry' ? '거절' : e.about || e.mood === 'maybe' ? word : e.mood === 'yes' ? '고마워함' : '화를 냄'}</span><p>“${esc(e.text)}”</p>${e.about ? `<small>우리가 낸 제안: ${esc(e.about)}</small>` : ''}</div>`, n.color, 9000, 2); $('react').lastChild.className = e.mood; }
}
const josa2 = w => w + ((w.charCodeAt(w.length - 1) - 44032) % 28 ? '을' : '를'), josa = w => (w.charCodeAt(w.length - 1) - 44032) % 28 ? '과의' : '와의';
function note(text, bad = false) { if (typeof text === 'object') { if (text) news(text); return; } const d = document.createElement('p'); d.textContent = text; if (bad) d.className = 'bad'; $('log').append(d); while ($('log').children.length > 7) $('log').firstChild.remove(); setTimeout(() => d.remove(), bad ? 4000 : 11000); }
let bannerT = 0, bannerQ = []; function banner(big, small, cls = '', flags = '') { bannerQ.push({ big, small, cls, flags }); nextBanner(); }
function nextBanner() { // 슬라이드가 겹치면 차례로 보여 준다. 동맹까지 한꺼번에 얽힌 전쟁은 하나로 모은다
  if (bannerT || !bannerQ.length) return; if ((bannerQ[0].foes || bannerQ[0].calm) && !bannerQ[0].wait) { bannerQ[0].wait = true; bannerT = setTimeout(() => { bannerT = 0; nextBanner(); }, 250); return; }
  const b = bannerQ.shift(); if (b.calm) { const f = b.calm, who = f.length > 2 ? `${f[0]} 외 ${f.length - 1}개국` : f.join(', '); Object.assign(b, { big: '평화', cls: 'calm', flags: flagSvg(G.nations[me]) + b.flag, small: `${who}${josa(who)} 전쟁이 끝났습니다. 5분 동안 서로의 땅을 지나갈 수 있습니다` }); }
  if (b.foes) { const f = b.foes, who = f.length > 2 ? `${f[0]} 외 ${f.length - 1}개국` : f.join(', '); Object.assign(b, { big: '전쟁 발발', cls: 'warn', flags: flagSvg(G.nations[me]) + '<b>VS</b>' + b.flag, small: b.mine ? `${who}에 전쟁을 선포했습니다` : b.direct ? `${who}에서 우리에게 전쟁을 선포했습니다` : `동맹이나 종주국을 따라 ${who}${josa(who)} 전쟁에 들어갑니다` }); }
  sound.play('slide'); const el = $('banner'); el.className = b.cls; el.innerHTML = `${b.flags ? `<div class="fl">${b.flags}</div>` : ''}<h1>${esc(b.big)}</h1><p>${esc(b.small)}</p>`; el.hidden = true; void el.offsetWidth; el.hidden = false; document.body.classList.add('sliding'); bannerT = setTimeout(() => { bannerT = 0; $('banner').hidden = true; document.body.classList.remove('sliding'); nextBanner(); }, 3600);
}

// 내용이 자주 바뀌므로 누르는 순간(pointerdown)에 처리해야 클릭이 씹히지 않는다. 키보드로 누르면 detail이 0인 click이 온다
let armT; function press(b) {
  sound.play(b.dataset.do?.includes('"t":"research"') ? 'tech' : 'click');
  const d = b.dataset; if (d.arm && armed !== d.arm) { armed = d.arm; clearTimeout(armT); armT = setTimeout(() => { armed = ''; paintAt = 0; }, 3000); paintAt = 0; return; } armed = '';
  if (aiming?.go && d.city) { gatherAt(G.cities.find(c => c.id === +d.city).tile); return; }
  if (aiming?.corps && d.city) { strike(G.cities.find(c => c.id === +d.city)); return; }
  if (d.do) { const c = JSON.parse(d.do); if (c.t === 'missionary') { const at = G.cities.find(x => x.id === c.city)?.tile; monk = Math.max(0, ...G.units.map(u => u.id)); setPanel(''); city = 0; if (at !== undefined) look(at); } act(c); if (c.t === 'corps' && c.do === 'order') { corpsView = { id: 0, mode: '' }; G.S[me].corps.filter(x => x.id === c.id && x.ask).length && act({ t: 'corps', do: 'skip', id: c.id }); } if (c.t === 'corps' && c.do === 'new' && mode !== 'guest') corpsView = { id: G.S[me].corps.at(-1)?.id ?? 0, mode: 'edit' }; return; } const [a, v] = (d.ui ?? '').split(':');
  if (a === 'key') { keyAction(v); b.blur(); } else if (a === 'renew') { if (panel !== 'dip') setPanel('dip'); deal = { ...newDeal(G, me, +v), pact: ['ally'] }; $('panelBody').scrollTop = 0; }
  if (a === 'tax' || a === 'aid') { if (panel !== 'dip') setPanel('dip'); deal = a === 'tax' ? taxDeal(G, me, +v) : aidDeal(G, me, +v); $('panelBody').scrollTop = 0; } else if (a === 'run') { const c = G.cities.find(c => c.owner === +v && c.capital && G.known[me].has(c.id)) ?? G.cities.find(c => c.owner === +v && G.known[me].has(c.id)); if (c) { setPanel(''); city = c.id; sel = []; lookCity(c.tile); } else note('아직 그 나라의 도시를 찾지 못했습니다', true); }
  if (a === 'extend') { const x = G.deals.find(x => x.id === +v); if (x) { deal = extendDeal(x, me); $('panelBody').scrollTop = 0; } }
  else if (a === 'deal' || a === 'threat' || a === 'counter') { if (panel !== 'dip') setPanel('dip'); const x = a === 'counter' && G.offers.find(x => x.id === +v); deal = a === 'counter' ? x ? x.pact.length === 1 && x.pact[0] === 'ease' ? taxDeal(G, me, G.S[me].lord === x.from ? me : x.from, x.id, x.tax) : counterDeal(x) : null : newDeal(G, me, +v, a === 'threat'); $('panelBody').scrollTop = 0; }
  else if (a === 'dl' && deal) { const [, ...q] = d.ui.split(':'); if (q[0] === 'back') deal = null; else if (q[0] === 'plan') peacePlan(G, me, deal, q[1], people[deal.to]?.human); else if (q[0] === 'send' && deal.mode === 'aid') { act(q[1] === 'gold' ? { t: 'stir', to: deal.to, gold: deal.gold } : q[1] === 'units' ? { t: 'volunteer', to: deal.to, kinds: deal.kinds } : { t: 'vow', to: deal.to }); deal.kinds = {}; } else if (q[0] === 'send' && deal.mode === 'tax') { act(G.S[deal.sub].lord === me && !deal.re ? { t: 'tax', to: deal.sub, tax: deal.tax } : { t: 'offer', to: deal.to, pact: ['ease'], tax: deal.tax, ...(deal.re ? { re: deal.re } : {}) }); deal = null; } else if (q[0] === 'send') { const { to, ...x } = deal; act({ t: 'offer', to, ...x }); deal = null; } else editDeal(G, me, deal, ['pact', 'term', 'per', 'aterm', 'tax', 'aid'].includes(q[0]) ? q : ['side', ...q]); }
  else if (a === 'nat') { if (+v === me) { if (panel !== 'mine') setPanel('mine'); } else { nat = +v; if (panel !== 'nat') setPanel('nat'); $('panelBody').scrollTop = 0; } } else if (a === 'later') later.add(v); else if (a === 'space') { const c = G.cities.find(c => c.id === G.space?.find(s => s.p === +v)?.city && G.known[me].has(c.id)); if (c) look(c.tile); else setPanel('win'); }
  else if (a === 'rf') { const f = faithNow(), [, k, x] = d.ui.split(':'); if (k === 'name') { const n = newFaith(G, f); f.stem = n.stem; f.pre = n.pre; f.form = n.form; } else f[k] = x; }
  else if (a === 'panel') setPanel(v); else if (a === 'why') { why = null; } else if (a === 'fight') seeFight(+v);
  else if (a === 'legion') callLegion(+v);
  else if (a === 'caim') { setPanel(''); city = 0; sel = []; aiming = { corps: +v }; const l = G.units.filter(u => u.owner === me && u.corps === +v), from = l[0]?.tile ?? citiesOf(G, me)[0]?.tile, near = G.cities.filter(c => G.known[me].has(c.id) && atWar(G, me, c.owner)).sort((x, y) => distance(G.map, x.tile, from) - distance(G.map, y.tile, from))[0] ?? G.units.find(u => G.nations[u.owner].rebel === me); if (near) lookCity(near.tile); }
  else if (a === 'askpass') { if (panel !== 'dip') setPanel('dip'); deal = newDeal(G, me, +v); deal.want.pass = true; $('panelBody').scrollTop = 0; }
  else if (a === 'cv') { const [, k, id] = d.ui.split(':'); if (k === 'look') { const l = G.units.filter(u => u.owner === me && u.corps === +id && !u.in); if (l.length) { setPanel(''); sel = l.map(u => u.id); city = 0; const by = new Map(); for (const u of l) by.set(u.tile, (by.get(u.tile) ?? 0) + 1); look([...by].sort((a, b) => b[1] - a[1])[0][0]); } } else { corpsView = corpsView.id === +id && corpsView.mode === k && panel === 'army' ? { id: 0, mode: '' } : { id: +id, mode: k }; if (panel !== 'army') setPanel('army'); } } else if (a === 'closePanel') setPanel(''); else if (a === 'close') { city = 0; aiming = false; } else if (a === 'city') { if (panel) setPanel(''); city = +v; sel = []; lookCity(G.cities.find(c => c.id === city).tile); }
  else if (a === 'pk') { const l = unitsAt(city ? G.cities.find(x => x.id === city).tile : stack), [, k, one] = d.ui.split(':'); if (k) { const m = k === 'all' ? l : l.filter(u => u.kind === k); sel = (one ? m.slice(0, 1) : m).map(u => u.id); if (city) { stack = l[0]?.tile ?? -1; } city = 0; } }
  else if (a === 'ct') { cityTab = v; site = ''; $('city').querySelector('.scroll')?.scrollTo(0, 0); } else if (a === 'tv') { techTree = v === '1'; looked = ''; } else if (a === 'tl' && small() && !techTree) { looked = v; techEra = TECHS.find(t => t.id === v).era; setTimeout(() => document.querySelector(`.tk[data-t="${v}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 250); } else if (a === 'te') { techEra = +v; looked = ''; $('panelBody').scrollTop = 0; } else if (a === 'tc' && small() && !techTree) looked = looked === v ? '' : v; else if (a === 'tc') { looked = v; if (!touch && !techProblem(G, me, v)) { sound.play('tech'); act({ t: 'research', tech: v }); } } else if (a === 'tl') { looked = v; paintAt = 0; setTimeout(() => document.querySelector(`.node[data-t="${v}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }), 250); }
  else if (a === 'ping') { const on = aiming !== 'ping'; if (panel) setPanel(''); city = 0; stack = -1; aiming = on ? 'ping' : false; } else if (a === 'pingkind') pingKind = v; else if (a === 'look') look(+v);
  else if (a === 'place') { const [, , id] = d.ui.split(':'), c = G.cities.find(x => x.id === +v); if (aiming?.id === id) aiming = false; else { aiming = { city: +v, id }; site = ''; const far = Math.max(...c.territory.map(t => distance(G.map, t, c.tile))); view.cam.tdist = Math.min(Math.max(view.cam.tdist, 9), 9 + far * 4); small() ? look(c.tile) : lookCity(c.tile); } plots = plotsOf(); }
  else if (a === 'guide') setGuide(!!v, v || guide);
  else if (a === 'site') { const [, , id] = d.ui.split(':'), c = G.cities.find(x => x.id === +v); site = id; lookCity(c.at[id] ?? c.tile); $('city').querySelector('.scroll')?.scrollTo(0, 0); }
  else if (a === 'cityrally') aiming = aiming === +v ? false : +v;
  else if (a === 'find') findRes(v);
  else if (a === 'gather' && (aiming?.id || aiming?.corps)) aiming = false;
  else if (a === 'gather') { const on = !aiming; if (panel) setPanel(''); city = 0; stack = -1; aiming = on; } else if (a === 'unrally') act(city ? { t: 'rally', city, to: -1 } : { t: 'gather', to: -1 }); else if (a === 'kind') sel = picked().filter(u => u.kind === v).map(u => u.id);
  else if (a === 'split') halve(); else if (a === 'stop') act({ t: 'stop', units: sel }); else if (a === 'upgrade') for (const u of picked().filter(u => u.kind === v)) act({ t: 'upgrade', unit: u.id });
  else if (a === 'army') pickArmy(); else if (a === 'idle') nextIdle(); else if (a === 'home') goHome(); else if (a === 'box') boxMode = !boxMode; else if (a === 'drop') { sel = []; mouse = null; } else if (a === 'full') { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => note('전체 화면을 쓸 수 없습니다', true)); }
  else if (a === 'tutorNext') go(tutor.at + 1); else if (a === 'tutorSolo') $('solo').onclick(); else if (a === 'quit') home(); else if (a === 'again') { if (mode === 'host') { running = false; G = null; $('seed').value = newSeed(); room.set(options()); room.again(); } else { leave(); mode = 'solo'; $('seed').value = newSeed(); solo(); } } else if (a === 'menu') { // 살아 있으면 먼저 항복하고 관전한다. 관전 중에 다시 눌러야 나간다. 방장과 연결이 끊겨 항복이 전해지지 않으면 그냥 나갈 수 있다
    const stay = !tutor && !G.over && G.S[me].alive && !(gaveUp && performance.now() - gaveUp > 2500), closes = mode === 'host' && !G.over && people.some((x, i) => i !== me && x?.human);
    if (b.dataset.sure) { delete b.dataset.sure; b.textContent = '나가기'; if (stay) { act({ t: 'giveup' }); gaveUp ||= performance.now(); } else home(); } else { b.dataset.sure = '1'; b.textContent = stay ? '관전할까요?' : '정말 나갈까요?'; if (stay) note('한 번 더 누르면 항복하고 관전합니다. 관전 중에 나가기를 누르면 메뉴로 나갑니다'); else if (closes) note('방장이 나가면 방이 닫혀 친구들의 게임도 끝납니다', true); setTimeout(() => { delete b.dataset.sure; b.textContent = '나가기'; }, 3000); } }
  paintAt = 0;
}
let held = null, stillAt = 0, fingerAt = -1e9; // fingerAt: 손가락을 뗀 때. 뒤따라오는 click이 새로 그려진 단추를 또 누르지 않게 한다
 const still = () => { stillAt = performance.now() + 350; }; // 목록을 미는 동안에는 화면을 고쳐 쓰지 않는다
addEventListener('touchstart', () => { stillAt = performance.now() + 1500; }, { passive: true }); addEventListener('touchmove', still, { passive: true }); for (const k of ['touchend', 'touchcancel', 'pointerup', 'pointercancel']) addEventListener(k, () => { stillAt = 0; }, { capture: true, passive: true }); // 누른 단추가 새로 그려져 사라지면 touchend가 여기까지 오지 않으므로 pointerup도 함께 듣는다
 addEventListener('scroll', still, { capture: true, passive: true });
for (const id of ['hud', 'over']) { const f = e => { const b = e.target.closest('button'); if (b && !b.disabled && (b.dataset.ui || b.dataset.do)) { e.preventDefault(); press(b); } }; $(id).addEventListener('pointerdown', e => { if (e.pointerType === 'touch') held = { x: e.clientX, y: e.clientY }; else if (!e.button) f(e); });
  $(id).addEventListener('pointerup', e => { if (e.pointerType !== 'touch' || !held) return; const near = Math.hypot(e.clientX - held.x, e.clientY - held.y) < 12; held = null; stillAt = 0; fingerAt = performance.now(); if (near) { f(e); paintAt = 0; } }); $(id).addEventListener('pointercancel', () => { held = null; }); // 손가락은 떼는 순간에 누른 것으로 본다. 그래야 목록을 밀어 넘길 수 있다
  $(id).addEventListener('click', e => { if (!e.detail && performance.now() - fingerAt > 800) f(e); }); }
function lookCity(tile) { look(tile); if (innerWidth <= 820 && innerWidth < innerHeight) pan(0, view.cam.tdist * 0.13); } // 세로 휴대폰에서는 도시 창 위로 보이게
function look(tile) { const o = center(G.map, tile); view.cam.tx = o.x; view.cam.tz = o.z; }

const MINI = { [T.OCEAN]: '#1f4d68', [T.COAST]: '#3b86a6', [T.LAKE]: '#4b9dbd', [T.GRASS]: '#6fa544', [T.PLAINS]: '#b5ab52', [T.DESERT]: '#e0c587', [T.TUNDRA]: '#a3a288', [T.SNOW]: '#eef3f6' };
function drawMini() {
  const { map } = G, c = $('mini'), s = 4, fog = G.fog[me], w = map.w * s + 2, h = map.h * s; if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } const g = c.getContext('2d'); g.globalAlpha = 1; g.fillStyle = '#10181f'; g.fillRect(0, 0, w, h);
  const at = id => [id % map.w * s + ((id / map.w | 0) & 1) * 2, (id / map.w | 0) * s];
  fog.forEach((f, id) => { if (!f) return; const [x, y] = at(id); g.globalAlpha = f === 2 ? 1 : 0.6; g.fillStyle = map.relief[id] === 2 ? '#7b7269' : MINI[map.terrain[id]]; g.fillRect(x, y, s, s); });
  const cities = G.cities.filter(x => G.known[me].has(x.id)); g.globalAlpha = 0.75; for (const x of cities) { g.fillStyle = G.nations[x.owner].color; for (const t of x.territory) if (fog[t]) g.fillRect(...at(t), s, s); } g.globalAlpha = 1;
  const mark = (tile, r, owner) => { const [x, y] = at(tile); g.fillStyle = '#fff'; g.fillRect(x - r / 2 + 1, y - r / 2 + 1, r + 2, r + 2); g.fillStyle = G.nations[owner].color; g.fillRect(x - r / 2 + 2, y - r / 2 + 2, r, r); };
  for (const x of cities) mark(x.tile, x.capital ? 7 : 5, x.owner); for (const u of G.units) if (u.owner === me || fog[u.tile] === 2) mark(u.tile, 2, u.owner);
  for (const x of pings) { const [a, b] = at(x.to), r = 9 + (performance.now() / 500 | 0) % 2 * 5; g.lineWidth = 3; g.strokeStyle = '#ff3b28'; g.beginPath(); g.arc(a + 2, b + 2, r, 0, 7); g.stroke(); g.lineWidth = 1; g.strokeStyle = '#fff'; g.beginPath(); g.arc(a + 2, b + 2, r + 2, 0, 7); g.stroke(); }
}
const miniGo = e => { const r = $('mini').getBoundingClientRect(); view.cam.tx = (e.clientX - r.left) / r.width * G.map.w * SQ3; view.cam.tz = (e.clientY - r.top) / r.height * G.map.h * 1.5; };
$('mini').onpointerdown = e => { $('mini').setPointerCapture(e.pointerId); miniGo(e); }; $('mini').onpointermove = e => { if (e.buttons) miniGo(e); };

function tooltip() {
  const tip = $('tip'); if (hover < 0 || !mouse) { tip.hidden = true; return; }
  const { map } = G, id = hover; tip.hidden = false; let h;
  if (!G.fog[me][id]) h = '<b>미탐사 지역</b>';
  else {
    const y = tileYield(map, id, G.S[me].era), res = RESOURCES[map.resource[id]], c = G.cities.find(x => x.tile === id && G.known[me].has(x.id)), host = G.cities.find(x => G.known[me].has(x.id) && onTile(x, id)), bid = host && onTile(host, id), done = host?.b.includes(bid), work = host && !done && worksOf(G, host).find(w => w.id === bid && (runs(G, me, host) || !w.wait)), own = G.owner[id], river = neighbors(map, id).some(n => map.rivers.has(edgeKey(id, n))), us = G.fog[me][id] === 2 ? G.units.filter(u => u.tile === id && (!u.in || u.owner === me)) : [];
    h = `${c ? `<em>${G.nations[c.owner].name}의 ${c.capital ? '수도' : '도시'} ${esc(c.name)}</em>` : own >= 0 && G.S[me].met.has(own) ? `<em>${G.nations[own].name} 영토</em>` : ''}${done || work ? `<b>${BUILDINGS[bid].name}</b><small>${esc(host.name)}. ${done ? buildText(BUILDINGS[bid], perMin(G)) : work.wait ? '지을 차례를 기다리는 중' : `짓는 중 ${Math.floor(work.k * 100)}%`}</small>` : ''}${us.slice(0, 4).map(u => `<span class="u" style="--c:${G.nations[u.owner].color}">${UNITS[u.kind].name} <small>${G.nations[u.owner].name}, 체력 ${Math.ceil(u.hp)}/${maxHp(u.kind)}</small></span>`).join('')}<b>${[TERRAIN[map.terrain[id]].name, RELIEF[map.relief[id]], FEATURE[map.feature[id]].name].filter(Boolean).join(' · ')}</b>${river ? '<small>강가</small>' : ''}${res && res.era <= G.S[me].era ? `<div>${res.icon} <b>${res.name}</b> <small>${resBenefit(G, res)}</small></div>` : ''}<div class="y">${['food', 'prod', 'gold'].map((k, i) => `${icon(k)}${Math.round(y[i] * perMin(G))}`).join(' ')} <small>1분마다</small></div>${map.relief[id] === 2 ? '<small>지나갈 수 없음</small>' : own >= 0 && own !== me && fenced(G, { kind: 'warrior', owner: me }, id) ? '<small>국경이 닫혀 있어 싸우는 유닛은 못 들어감</small>' : ''}`;
  }
  put('tip', h); tip.style.transform = `translate(${Math.min(mouse.x + 18, innerWidth - 230)}px,${Math.min(mouse.y + 18, innerHeight - 170)}px)`;
}

// ---------- 조작 ----------
const cv = $('scene'); let drag = null;
// 손가락: 한 손가락 끌기 = 화면 이동, 두 손가락 = 확대와 회전, 누르기 = 고르기 / 고른 유닛 보내기
let touch = matchMedia('(pointer: coarse)').matches, boxMode = false, pinch = null; const fingers = new Map();
const setTouch = () => { touch = true; document.body.classList.add('touch'); }; if (touch) setTouch();
addEventListener('pointerdown', e => { if (e.pointerType === 'touch' && !touch) setTouch(); }, true);
const spread = () => { const [a, b] = [...fingers.values()]; return { d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), a: Math.atan2(b.y - a.y, b.x - a.x), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
function pinchMove() {
  const n = spread(), p = pinch; view.cam.tdist *= p.d / n.d; let t = n.a - p.a; t = Math.atan2(Math.sin(t), Math.cos(t)); p.turn += t; if (Math.abs(p.turn) > 0.2) p.on = true; if (p.on) view.cam.tyaw += t;
  dragPan(n.x - p.x, n.y - p.y); Object.assign(p, n);
}
const lift = e => { fingers.delete(e.pointerId); if (fingers.size < 2) pinch = null; };
function tap(id, x, y) { // 손가락으로 누른 칸: 내 유닛이나 도시면 고르고, 아니면 고른 유닛을 보낸다
  stack = -1;   const own = G.units.some(u => u.owner === me && (u.progress > 0.5 ? u.path[0] : u.tile) === id) || G.cities.some(c => c.tile === id && c.owner === me);
  const flock = sel.length && picked().every(u => u.kind === 'missionary') && G.cities.some(c => c.tile === id && c.owner === me && picked().some(u => c.r !== u.r)); if (sel.length && (!own || flock)) { mouse = null; sendTo(id); return; } mouse = own ? null : { x, y }; if (!own) city = 0; pickTile(id);
}
function order(id) { if (sel.length) { sound.play('click'); mouse = null; sendTo(id); navigator.vibrate?.(20); } }
cv.oncontextmenu = e => e.preventDefault();
cv.onpointerdown = e => { if (!running) return; cv.setPointerCapture(e.pointerId); const finger = e.pointerType === 'touch';
  if (finger) { fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); clearTimeout(drag?.hold); $('box').style.display = 'none'; if (fingers.size > 1) { drag = null; if (fingers.size === 2) pinch = { ...spread(), turn: 0, on: false }; return; } }
  drag = { finger,  x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, b: button(e), moved: 0, box: button(e) === 0 && boxing(e) || finger && boxMode };
  if (finger && !boxMode) { const d = drag, id = view.pick(d.x, d.y); d.hold = setTimeout(() => { if (drag === d && d.moved < 10 && id >= 0) { drag = null; order(id); } }, 550); } // 길게 누르면 내 도시나 유닛이 있는 칸으로도 보낸다
};
cv.onpointermove = e => {
  if (e.pointerType === 'touch') { const f = fingers.get(e.pointerId); if (f) { f.x = e.clientX; f.y = e.clientY; } if (pinch) { if (fingers.size === 2) pinchMove(); return; } } else mouse = { x: e.clientX, y: e.clientY };
  if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.moved += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY;
  if (drag.moved < (drag.finger ? 10 : 5)) return; if (drag.finger) mouse = null;
  if (drag.box) Object.assign($('box').style, { display: 'block', left: Math.min(drag.x0, drag.x) + 'px', top: Math.min(drag.y0, drag.y) + 'px', width: Math.abs(drag.x - drag.x0) + 'px', height: Math.abs(drag.y - drag.y0) + 'px' });
  else if (drag.b === 2) view.cam.tyaw -= dx * 0.006; else dragPan(dx, dy);
};
cv.onpointercancel = e => { lift(e); clearTimeout(drag?.hold); drag = null; $('box').style.display = 'none'; };
cv.onpointerup = e => {
  lift(e); clearTimeout(drag?.hold); const d = drag; drag = null; $('box').style.display = 'none'; if (!d || !running) return; paintAt = 0;
  if (d.box && d.moved >= 5) { const [l, r] = [d.x0, d.x].sort((a, b) => a - b), [t, b] = [d.y0, d.y].sort((a, b) => a - b), got = G.units.filter(u => { if (u.owner !== me || u.in) return false; const o = view.unitAt(u.id), p = o && view.project(o.x, o.y + 0.3, o.z); return p && p.x >= l && p.x <= r && p.y >= t && p.y <= b; }), army = got.filter(u => UNITS[u.kind].str && u.kind !== 'scout'); sel = (army.length ? army : got).map(u => u.id); city = 0; boxMode = false; return; }
  if (d.moved >= (d.finger ? 10 : 5)) return; const id = view.pick(e.clientX, e.clientY); if (id < 0) return; sound.play('click'); if (aiming) { if (d.b === 2 && !aiming.go) aiming = false; else gatherAt(id); return; }
  if (d.b === 2) { if (sel.length) sendTo(id); return; } if (d.b) return; if (d.finger && !d.box) { tap(id, e.clientX, e.clientY); return; }
  const here = unitsAt(id);
  if (d.box) { const ids = here.map(u => u.id); sel = ids.every(i => sel.includes(i)) ? sel.filter(i => !ids.includes(i)) : [...new Set([...sel, ...ids])]; city = 0; return; }
  pickTile(id); const again = twice.id === id && e.timeStamp - twice.t < 350; twice = again ? { id: -1, t: 0 } : { id, t: e.timeStamp }; if (again) pickAlike();
}; let twice = { id: -1, t: 0 };
function pickTile(id) { // 한 번 누르면 그 칸의 유닛을 모두 고른다. 도시는 도시 창에 안의 유닛이 함께 나오고, 다시 누르면 유닛을 모두 고른다
  const here = unitsAt(id), c = G.cities.find(x => x.tile === id && runs(G, me, x)), open = c && !(city === c.id && here.length), b = !c && !here.length ? G.cities.find(x => runs(G, me, x) && onTile(x, id)) : null; site = b ? onTile(b, id) : ''; if (b) { city = b.id; sel = []; stack = -1; $('city').querySelector('.scroll')?.scrollTo(0, 0); return; } city = open ? c.id : 0; sel = open ? [] : here.map(u => u.id); stack = here.length > 1 && !open ? id : -1;
}
function pickAlike() { const u = picked()[0]; if (u) sel = G.units.filter(x => x.owner === me && !x.in && x.kind === u.kind && distance(G.map, x.tile, u.tile) < 9).map(x => x.id); }
cv.onpointerleave = e => { if (e.pointerType !== 'touch') mouse = null; };
cv.addEventListener('wheel', e => { e.preventDefault(); if (running) view.cam.tdist *= Math.exp(Math.sign(e.deltaY) * 0.13); }, { passive: false });
function mark(tile) { const o = center(G.map, tile), p = view.project(o.x, view.groundY(tile), o.z); if (!p) return; const d = document.createElement('i'); d.className = 'ping' + (G.cities.some(c => c.tile === tile && G.S[me].war.has(c.owner)) || G.units.some(u => u.tile === tile && G.S[me].war.has(u.owner)) ? ' foe' : ''); d.style.left = p.x + 'px'; d.style.top = p.y + 'px'; $('hud').append(d); setTimeout(() => d.remove(), 500); }
const dragPan = (dx, dy) => { const k = view.cam.dist * 0.72 / innerHeight; pan(-dx * k, -dy * k * 1.28); }; // 땅이 손끝을 그대로 따라오게
function pan(x, z) { const c = Math.cos(view.cam.tyaw), s = Math.sin(view.cam.tyaw); view.cam.tx += x * c + z * s; view.cam.tz += z * c - x * s; }
function pickArmy() { stack = -1; sel = G.units.filter(u => u.owner === me && !u.in && UNITS[u.kind].str && u.kind !== 'scout').map(u => u.id); city = 0; }
function nextIdle() { stack = -1; const idle = G.units.filter(u => u.owner === me && !u.in && !u.path.length), u = idle[(idle.findIndex(x => x.id === sel[0]) + 1) % idle.length]; if (u) { sel = [u.id]; city = 0; look(u.tile); } }
function halve() { const half = halves(picked()).map(u => u.id); if (!half.length) { note('한 칸에 둘 이상 뭉친 유닛을 먼저 고르세요', true); return; } act({ t: 'split', units: half }); sel = half; stack = -1; } // 떼어 낸 반을 골라 두어 바로 다른 곳으로 보낼 수 있게 한다
function goHome() { stack = -1; const c = citiesOf(G, me).find(x => x.capital) ?? citiesOf(G, me)[0]; if (c) { lookCity(c.tile); city = c.id; sel = []; } }
const DO = { found: () => { const u = picked().find(x => x.kind === 'settler'); if (u) act({ t: 'found', unit: u.id }); }, army: pickArmy, gather: () => press({ dataset: { ui: 'gather' } }), split: halve, idle: nextIdle, home: goHome, grid: () => view.toggleGrid(), ping: () => friendsOf(G, me).length ? press({ dataset: { ui: 'ping' } }) : note('동맹국이나 종주국, 보호국, 식민지가 있어야 핑을 보낼 수 있습니다', true) };
addEventListener('keydown', e => { // 조작키 설정에서 새 키를 기다리는 중이면 그 키는 게임에 쓰지 않는다
  if (!waitingKey()) { if (e.code === 'Escape' && !($('controls').hidden && $('sounds').hidden)) show('home'); return; } e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) { takeKey(e.code); paintKeys(); paintAt = 0; }
}, true);
addEventListener('keydown', e => {
  if (!running || e.target.matches('input,select') || e.ctrlKey || e.metaKey || e.altKey) return; keys.add(e.code); paintAt = 0;
  if (e.code === 'Escape') { if (aiming || stack >= 0) { aiming = false; stack = -1; } else if (panel) setPanel(''); else { city = 0; sel = []; } return; }
  const num = /^Digit([1-5])$/.exec(e.code)?.[1], a = actionOf(e.code); if (!a && num) { const c = G.S[me].corps.find(c => c.n === +num); if (c && G.S[me].alive) callLegion(c.id); return; } if (!a || e.code === 'Space' && e.target.matches('button')) return; e.preventDefault(); const tab = DO[a] ? '' : a.replace('2', ''); if (PANELS[tab]) setPanel(tab); else DO[a]?.(); // 군대 고르기(army)와 군단 창(army2)처럼 이름이 비슷한 것은 하는 일이 먼저다
});
addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => keys.clear()); addEventListener('resize', view.resize);
addEventListener('beforeunload', e => { if (running && mode === 'host' && people.filter(p => p.human).length > 1) e.preventDefault(); });
addEventListener('pagehide', () => room?.close()); // 창을 닫으면 친구들에게 바로 알린다

// ---------- 진행 ----------
// 규칙 계산은 화면 그리기와 따로 돈다. 방장이 다른 탭을 봐도 게임이 멈추지 않게 워커 시계를 쓴다.
const fighting = () => running && !!G && !G.over && G.S[me].alive && (foesOf(G, me).some(o => G.S[o].alive) || rebelsOf(G, me) >= 0); // 내가 전쟁 중일 때만 전쟁 음악이 나온다
function simTick() {
  const now = performance.now(), dt = Math.min(1, (now - simLast) / 1000); simLast = now; sound.music(fighting());
  if (mode === 'host' && room && (sinceSync += dt) >= 0.2) { sinceSync = 0; room.sync(); }
  if (demo && !running && !document.hidden) { for (let i = 0; i < 2; i++) { step(demo); runAI(demo, () => true); } if (demo.over) openDemo(); return; }
  if (!running || mode === 'guest') return;
  acc += dt; while (acc >= TICK) { acc -= TICK; step(G); if (tutor) tutorTick(tutor); else runAI(G, mode === 'host' ? p => room.isAI(p) : p => p !== me); }
  G.events[me].splice(0).forEach(t => note(t));
}
try { new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),50)'], { type: 'text/javascript' }))).onmessage = simTick; } catch { setInterval(simTick, 50); }
function loop(now) {
  requestAnimationFrame(loop); const dt = Math.min(0.1, (now - last) / 1000); last = now; if (!running) { if (demo) demoFrame(dt); return; }
  if (mode === 'guest') coast(G, me, dt);
  if (now - paintAt > 200 && now > stillAt) { paintAt = now; paint(now); }
  const on = (id, arrow) => keys.has(codeOf(id)) || arrow && !actionOf(arrow) && keys.has(arrow) ? 1 : 0, v = view.cam.dist * 0.95 * dt;
  pan((on('right', 'ArrowRight') - on('left', 'ArrowLeft')) * v, (on('down', 'ArrowDown') - on('up', 'ArrowUp')) * v); view.cam.tyaw += (on('turnL') - on('turnR')) * dt * 1.8; view.clampCam();
  hover = mouse && !drag ? view.pick(mouse.x, mouse.y) : -1;
  view.frame(dt, { selected: sel, hover, rally: line, place: aiming?.id ? plots : null }); tooltip();
  const far = view.cam.dist > 40; for (const { tile, el } of labels) { const o = center(G.map, tile), p = view.project(o.x, view.groundY(tile) + 1.35, o.z), off = !p || p.x < -120 || p.y < -20 || p.x > innerWidth + 120 || p.y > innerHeight + 60; if (el.hidden !== off) el.hidden = off; if (!off) el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-100%) scale(${far ? 0.8 : 1})`; }
  const small = view.cam.dist > 30; for (const { b, el } of fights) { const p1 = center(G.map, b.a), p2 = center(G.map, b.b), p = view.project((p1.x + p2.x) / 2, Math.max(view.groundY(b.a), view.groundY(b.b)) + (b.c ? 0.2 : 0.5), (p1.z + p2.z) / 2), off = !p || p.x < -60 || p.y < 40 || p.x > innerWidth + 60 || p.y > innerHeight + 20; if (el.hidden !== off) el.hidden = off; if (!off) el.style.transform = `translate(${p.x.toFixed(1)}px,${(p.y + (b.c && !small ? 24 : 0)).toFixed(1)}px) translate(-50%,-50%)`; el.classList.toggle('tiny', small); }
  const low = innerWidth < innerHeight && innerWidth <= 820 && city ? innerHeight * 0.54 - 47 : innerHeight, pin = (el, t, h, keep) => { if (el.hidden) return; const o = center(G.map, t), p = view.project(o.x, view.groundY(t) + h, o.z), w = el.offsetWidth / 2 + 6, tall = el.offsetHeight; el.style.transform = p && (keep || p.x > 0 && p.x < innerWidth && p.y > 50 && p.y < innerHeight) ? `translate(${Math.max(w, Math.min(innerWidth - w, p.x))}px,${Math.max(60, Math.min(low - tall - 10, p.y))}px) translateX(-50%)` : 'translate(-999px,0)'; }; pin($('rally'), flagAt, 1); $('found').hidden = !(found && now < found.until); if (!$('found').hidden) pin($('found'), found.t, 0.9);
  for (const x of pings) { if (now > x.until) { x.el.remove(); continue; } const o = center(G.map, x.to), p = view.project(o.x, view.groundY(x.to) + 0.2, o.z), W = innerWidth, H = innerHeight, q = p ?? { x: W / 2, y: H }, w = x.el.offsetWidth / 2 + 8, px = Math.max(w, Math.min(W - w, q.x)), py = Math.max(130, Math.min(low - (low < H || touch && W > H ? 0 : $('bottom').offsetHeight) - 24, q.y)); x.el.classList.toggle('off', px !== q.x && Math.abs(px - q.x) > w || py !== q.y); x.el.style.transform = `translate(${px}px,${py}px) translate(-50%,-100%)`; } pings = pings.filter(x => now <= x.until);
  placeAim(); const w = view.cam.dist * 1.25; Object.assign($('eye').style, { left: (view.cam.x / (G.map.w * SQ3) * 100) + '%', top: (view.cam.z / (G.map.h * 1.5) * 100) + '%', width: (w / (G.map.w * SQ3) * 100) + '%', height: (w * 0.6 / (G.map.h * 1.5) * 100) + '%' });
}
requestAnimationFrame(loop);
const hash = location.hash; if (hash.startsWith('#r=')) { try { $('roomName').value = cleanRoom(decodeURIComponent(hash.slice(3))); $('fixed').classList.add('call'); } catch { /* 잘못된 주소 */ } } else if (cleanCode(hash).length === 5) { $('joinCode').value = cleanCode(hash); $('join').classList.add('call'); }
if (!document.fullscreenEnabled) $('fullBtn').remove(); document.addEventListener('gesturestart', e => e.preventDefault()); $('hud').oncontextmenu = e => e.preventDefault();
$('version').textContent = VERSION; show('home');
window.__wwe = { sound, cmd: (p, c) => command(G, p, c), get G() { return G; }, get me() { return me; }, get mode() { return mode; }, get tutor() { return tutor; }, get sel() { return sel; }, set sel(v) { sel = v; }, view, act, step, runAI }; // 자동 검사용
