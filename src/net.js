// 온라인 연결(PeerJS). 방을 만든 사람의 브라우저가 서버 역할을 한다.
import { settleLooks } from './names.js';
import { Peer } from 'peerjs';
import { command, cleanOpts, createGame } from './sim.js';
import { snapshotFor } from './sync.js';

export const VERSION = '0.25.0', MAX_HUMANS = 8;
const PREFIX = 'worldwarera-', DEAD_MS = 30000, QUIET_MS = 20000; // 이만큼 소식이 없으면 끊긴 것으로 본다. 방장은 참가자보다 더 오래 기다린다
const SIGNAL = ['network', 'server-error', 'socket-error', 'socket-closed', 'disconnected']; // 연결 서버만 끊긴 경우. 이미 이어진 친구와는 계속 통한다
const STUN = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];
function peerOptions() { // ?peer=호스트:포트 는 개발용 연결 서버
  const local = new URLSearchParams(location.search).get('peer'), o = { config: { iceServers: STUN } };
  if (local && /^(localhost|127\.0\.0\.1):\d+$/.test(local)) { const [host, port] = local.split(':'); Object.assign(o, { host, port: +port, path: '/', secure: false, config: { iceServers: [] } }); }
  return o;
}
export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
export const cleanCode = s => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
// 고정방: 같은 이름이면 같은 방. 이름을 그대로 쓰지 않고 섞은 값으로 방 주소를 만든다
export const cleanRoom = s => String(s ?? '').replace(/[\u0000-\u001f<>&"'#]/g, '').trim().slice(0, 16);
const fixedId = n => { let a = 0x811c9dc5, b = 0x9e3779b9; for (const ch of n.toLowerCase()) { const c = ch.codePointAt(0); a = Math.imul(a ^ c, 16777619) >>> 0; b = Math.imul(b ^ c, 2246822519) >>> 0; } return PREFIX + 'r-' + a.toString(36) + b.toString(36); };
export const cleanName = s => String(s ?? '').replace(/[\u0000-\u001f<>&"']/g, '').trim().slice(0, 12) || '이름 없음';
const cleanLook = n => Number.isInteger(n) && n > 0 && n < 1e6 ? n : 0; // 이름과 국기를 다시 뽑은 번호
// 새로고침해도 같은 사람으로 알아보기 위한 표. 탭마다 다르다.
const token = () => { try { return sessionStorage.wweToken ??= newCode() + newCode() + newCode(); } catch { return newCode() + newCode() + newCode(); } };
const ERR = { 'peer-unavailable': '그 코드의 방이 없습니다. 코드를 다시 확인해 주세요.', network: '연결 서버에 닿지 못했습니다. 인터넷 연결을 확인해 주세요.', 'browser-incompatible': '이 브라우저에서는 온라인을 쓸 수 없습니다.' };
const errText = e => ERR[e.type] || '연결하지 못했습니다. 잠시 뒤 다시 해 주세요. (' + e.type + ')';

export function hostRoom({ name, opts, on, fixed = '', onTaken, look = 0 }) {
  const seats = [{ name: cleanName(name), token: null, conn: null, human: true, look }]; // 순서가 곧 국가 번호
  let G = null, code = newCode(), peer, closed = false, opened = false, settings = cleanOpts(opts), tries = 0, synced = Date.now();
  const send = (s, m) => { if (s.conn?.open) try { s.conn.send(m); } catch { /* 끊긴 연결은 아래에서 정리된다 */ } };
  const people = () => seats.map(s => ({ name: s.name, human: s.human, ready: s === seats[0] || !!s.ready }));
  const looks = (last = -1) => { settleLooks(settings, seats.map(s => s.look || 0), last).forEach((v, i) => { seats[i].look = v; }); settings.look = seats.map(s => s.look).join('.'); }; // last: 방금 이름과 국기를 바꾼 자리
  const lobby = last => { looks(last); seats.forEach((s, i) => send(s, { t: 'lobby', people: people(), you: i, opts: settings })); on.lobby(people(), settings); };
  const begin = s => { const i = seats.indexOf(s); s.sent = {}; send(s, { t: 'start', opts: G.opts, you: i, people: people(), fog: Array.from(G.fog[i]).join('') }); };
  const drop = (conn, quiet) => {
    const s = seats.find(x => x.conn === conn); if (!s) return; s.conn = null;
    if (G) { s.human = false; seats.forEach(x => send(x, { t: 'people', people: people() })); on.people(people(), quiet ? '' : `${s.name} 님의 연결이 끊겨 AI가 이어받았습니다`); }
    else { seats.splice(seats.indexOf(s), 1); lobby(); }
  };
  function hello(conn, m) {
    const no = why => { try { conn.send({ t: 'no', why }); } catch { /* 이미 닫힘 */ } setTimeout(() => conn.close(), 500); };
    if (m.v !== VERSION) return no('게임 버전이 서로 다릅니다. 둘 다 새로고침해 주세요.');
    const id = String(m.token ?? '').slice(0, 40), mine = id && seats.find(s => s.token === id);
    if (mine) { const old = mine.conn; mine.conn = conn; mine.seen = Date.now(); mine.human = true; if (old && old !== conn) { try { old.send({ t: 'no', why: '다른 창에서 같은 자리에 들어왔습니다.' }); } catch { /* 이미 끊긴 연결 */ } setTimeout(() => old.close(), 500); } if (G) { begin(mine); seats.forEach(x => send(x, { t: 'people', people: people() })); on.people(people(), `${mine.name} 님이 돌아왔습니다`); } else lobby(); return; }
    if (seats.some(s => s.conn === conn)) return;
    if (G) return no('이미 게임이 시작된 방입니다.');
    if (seats.length >= Math.min(MAX_HUMANS, settings.players)) return no('방이 가득 찼습니다.');
    seats.push({ name: cleanName(m.name), token: id, conn, human: true, seen: Date.now(), look: cleanLook(m.look) }); lobby(seats.length - 1);
  }
  function open() {
    peer = new Peer(fixed ? fixedId(fixed) : PREFIX + code, peerOptions());
    peer.on('open', () => { if (!closed) { if (opened) return; opened = true; on.code(fixed || code); lobby(); } });
    peer.on('disconnected', () => { if (!closed) setTimeout(() => { if (!closed && !peer.destroyed && peer.disconnected) peer.reconnect(); }, 1500); });
    peer.on('connection', conn => {
      conn.on('data', m => {
        if (!m || typeof m !== 'object') return; const s = seats.find(x => x.conn === conn); if (s) s.seen = Date.now(); if (m.t === 'ping') { if (conn.open) conn.send({ t: 'pong' }); return; } // 대기실에서는 보낼 소식이 없으므로 대답이라도 해야 참가자가 끊긴 줄 알지 않는다
        if (m.t === 'hello') hello(conn, m);
        else if (m.t === 'look' && s && !G) { s.look = cleanLook(m.look); lobby(seats.indexOf(s)); }
        else if (m.t === 'ready' && s && !G) { s.ready = m.on === true; lobby(); }
        else if (m.t === 'cmd' && s && G) { const why = command(G, seats.indexOf(s), m.c); s.force = true; if (why) send(s, { t: 'msg', m: why }); }
      });
      conn.on('close', () => drop(conn)); conn.on('error', () => drop(conn));
    });
    peer.on('error', e => { if (closed || opened && [...SIGNAL, 'unavailable-id'].includes(e.type)) return; if (e.type === 'unavailable-id' && fixed) { if (G) return; closed = true; peer.destroy(); onTaken(); } else if (e.type === 'unavailable-id' && tries++ < 5) { peer.destroy(); code = newCode(); open(); } else if (!['peer-unavailable', 'webrtc'].includes(e.type)) on.error(errText(e)); });
  }
  open();
  return {
    set(o) { settings = cleanOpts(o); settings.players = Math.max(settings.players, seats.length); lobby(); },
    look(n) { seats[0].look = cleanLook(n); lobby(0); },
    start() { if (!people().every(x => x.ready)) return null; looks(); // 참가자가 모두 준비해야 시작한다
      G = createGame(settings); seats.forEach(s => s.conn && begin(s)); return { G, people: people() }; },
    again() { G = null; for (let i = seats.length - 1; i > 0; i--) if (!seats[i].conn) seats.splice(i, 1); seats.forEach(s => { s.human = true; s.ready = false; }); lobby(); }, // 같은 사람들과 대기실로
    isAI: p => !seats[p]?.human,
    sync() { // 0.2초마다
      const now = Date.now(); if (now - synced > 3000) for (const s of seats) s.seen = now; synced = now; // 방장 컴퓨터가 잠깐 멈췄다면 참가자 탓이 아니다
      for (const s of seats) {
        if (!s.conn) continue; if (now - s.seen > DEAD_MS) { const c = s.conn; drop(c); c.close(); continue; }
        if (!G || !s.conn.open || (s.conn.dataChannel?.bufferedAmount ?? 0) > 200000) continue; // 밀려 있으면 이번 상태는 건너뛴다
        const i = seats.indexOf(s), full = s.force || (s.n = (s.n ?? 0) + 1) % 5 === 1, snap = snapshotFor(G, i, s.sent, full); s.force = false; if (G.events[i].length) { snap.e = G.events[i]; G.events[i] = []; } send(s, snap);
      }
    },
    close() { closed = true; seats.forEach(s => send(s, { t: 'bye' })); setTimeout(() => peer.destroy(), 300); },
  };
}

export function joinRoom({ code, name, on, fixed = '', onMissing, look = () => 0 }) {
  let peer, conn, closed = false, joined = false, last = Date.now(), beat = last, retry = 0, timer;
  const fail = (why, gone = false) => { if (!closed) { stop(); on.error(why, gone); } }; // gone: 방장이 사라진 경우
  const stop = () => { closed = true; clearInterval(timer); setTimeout(() => peer?.destroy(), 100); };
  function connect() {
    peer?.destroy(); const p = peer = new Peer(peerOptions()); last = Date.now();
    p.on('open', () => {
      if (closed || p !== peer) return; const c = conn = p.connect(fixed ? fixedId(fixed) : PREFIX + code, { reliable: true });
      c.on('open', () => { last = Date.now(); c.send({ t: 'hello', v: VERSION, name: cleanName(name), token: token(), look: look() }); });
      c.on('data', m => {
        if (closed || c !== conn || !m) return; last = Date.now(); retry = 0; if (m.t === 'pong') return; joined = true;
        if (m.t === 'no') fail(m.why); else if (m.t === 'bye') fail('방장이 방을 나갔습니다.', true);
        else on.data(m);
      });
      c.on('close', () => { if (c === conn) lost(); });
    });
    p.on('error', e => { if (closed || p !== peer || conn?.open && SIGNAL.includes(e.type)) return; if (joined) { if (fixed && e.type === 'peer-unavailable') fail('방장과 연결이 끊겼습니다.', true); else lost(); } else if (e.type === 'peer-unavailable' && onMissing) { stop(); onMissing(); } else fail(errText(e)); });
  }
  function lost() { // 한 번 들어간 방에서 끊기면 몇 번 다시 들어가 본다
    if (closed) return; if (!joined) return fail('방장과 연결이 끊겼습니다.', true); if (retry >= (fixed ? 3 : 6)) return fail('방장과 연결이 끊겼습니다.', true);
    conn = null; retry++; on.wait(); last = Date.now(); setTimeout(() => { if (!closed) connect(); }, 1500);
  }
  timer = setInterval(() => { const now = Date.now(); if (now - beat > 5000) last = now; beat = now; // 지도를 펼치느라 화면이 멈췄거나 다른 탭에 있었다면 그동안은 세지 않는다
    if (conn?.open) try { conn.send({ t: 'ping' }); } catch { /* 다음 확인에서 처리 */ } if (now - last > QUIET_MS) joined ? lost() : fail('방에 연결하지 못했습니다. 서로 다른 인터넷에서는 막히는 경우가 있습니다. 한쪽이 휴대폰 핫스팟 같은 다른 인터넷으로 바꿔 다시 해 보세요.'); }, 2000);
  connect();
  return { ready(on) { if (conn?.open) conn.send({ t: 'ready', on }); }, look(n) { if (conn?.open) conn.send({ t: 'look', look: n }); }, cmd(c) { if (conn?.open) conn.send({ t: 'cmd', c }); }, close: stop };
}

// 고정방 들어가기: 먼저 온 사람이 방장이 되고, 나중에 온 사람은 그 방에 들어간다
export function fixedRoom({ room, name, opts, hostOn, guestOn, onRole, look }) {
  let now = null, dead = false, tries = 0;
  const host = () => { if (dead) return; onRole('host'); now = hostRoom({ name, opts: opts(), on: hostOn, fixed: room, onTaken: guest, look: look() }); };
  const guest = () => { if (dead) return; onRole('guest'); now = joinRoom({ code: '', name, on: guestOn, fixed: room, look, onMissing: () => { if (++tries < 6) setTimeout(host, 500 + Math.random() * 900); else guestOn.error('고정방에 들어가지 못했습니다. 잠시 뒤 다시 해 주세요.'); } }); };
  host();
  return { get now() { return now; }, close() { dead = true; now?.close(); } };
}
