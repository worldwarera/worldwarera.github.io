// 온라인 연결(PeerJS). 방을 만든 사람의 브라우저가 서버 역할을 한다.
import { Peer } from 'peerjs';
import { command, snapshotFor, cleanOpts, createGame } from './sim.js';

export const VERSION = '0.2.0', MAX_HUMANS = 6;
const PREFIX = 'worldwarera-', DEAD_MS = 15000;
const STUN = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];
function peerOptions() { // ?peer=호스트:포트 는 개발용 연결 서버
  const local = new URLSearchParams(location.search).get('peer'), o = { config: { iceServers: STUN } };
  if (local && /^(localhost|127\.0\.0\.1):\d+$/.test(local)) { const [host, port] = local.split(':'); Object.assign(o, { host, port: +port, path: '/', secure: false, config: { iceServers: [] } }); }
  return o;
}
export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
export const cleanCode = s => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
export const cleanName = s => String(s ?? '').replace(/[\u0000-\u001f<>&"']/g, '').trim().slice(0, 12) || '이름 없음';
// 새로고침해도 같은 사람으로 알아보기 위한 표. 탭마다 다르다.
const token = () => { try { return sessionStorage.wweToken ??= newCode() + newCode() + newCode(); } catch { return newCode() + newCode() + newCode(); } };
const ERR = { 'peer-unavailable': '그 코드의 방이 없습니다. 코드를 다시 확인해 주세요.', network: '연결 서버에 닿지 못했습니다. 인터넷 연결을 확인해 주세요.', 'browser-incompatible': '이 브라우저에서는 온라인을 쓸 수 없습니다.' };
const errText = e => ERR[e.type] || '연결하지 못했습니다. 잠시 뒤 다시 해 주세요. (' + e.type + ')';

export function hostRoom({ name, opts, on }) {
  const seats = [{ name: cleanName(name), token: null, conn: null, human: true }]; // 순서가 곧 국가 번호
  let G = null, code = newCode(), peer, closed = false, settings = cleanOpts(opts), tries = 0;
  const send = (s, m) => { if (s.conn?.open) try { s.conn.send(m); } catch { /* 끊긴 연결은 아래에서 정리된다 */ } };
  const people = () => seats.map(s => ({ name: s.name, human: s.human }));
  const lobby = () => { seats.forEach((s, i) => send(s, { t: 'lobby', people: people(), you: i, opts: settings })); on.lobby(people(), settings); };
  const begin = s => { const i = seats.indexOf(s); s.rev = undefined; send(s, { t: 'start', opts: G.opts, you: i, people: people(), fog: Array.from(G.fog[i]).join('') }); };
  const drop = (conn, quiet) => {
    const s = seats.find(x => x.conn === conn); if (!s) return; s.conn = null;
    if (G) { s.human = false; seats.forEach(x => send(x, { t: 'people', people: people() })); on.people(people(), quiet ? '' : `${s.name} 님의 연결이 끊겨 AI가 이어받았습니다`); }
    else { seats.splice(seats.indexOf(s), 1); lobby(); }
  };
  function hello(conn, m) {
    const no = why => { try { conn.send({ t: 'no', why }); } catch { /* 이미 닫힘 */ } setTimeout(() => conn.close(), 500); };
    if (m.v !== VERSION) return no('게임 버전이 서로 다릅니다. 둘 다 새로고침해 주세요.');
    const id = String(m.token ?? '').slice(0, 40), mine = id && seats.find(s => s.token === id);
    if (mine) { const old = mine.conn; mine.conn = conn; mine.seen = Date.now(); mine.human = true; if (old && old !== conn) old.close(); if (G) { begin(mine); seats.forEach(x => send(x, { t: 'people', people: people() })); on.people(people(), `${mine.name} 님이 돌아왔습니다`); } else lobby(); return; }
    if (seats.some(s => s.conn === conn)) return;
    if (G) return no('이미 게임이 시작된 방입니다.');
    if (seats.length >= Math.min(MAX_HUMANS, settings.players)) return no('방이 가득 찼습니다.');
    seats.push({ name: cleanName(m.name), token: id, conn, human: true, seen: Date.now() }); lobby();
  }
  function open() {
    peer = new Peer(PREFIX + code, peerOptions());
    peer.on('open', () => { if (!closed) { on.code(code); lobby(); } });
    peer.on('disconnected', () => { if (!closed) setTimeout(() => { if (!closed && !peer.destroyed && peer.disconnected) peer.reconnect(); }, 1500); });
    peer.on('connection', conn => {
      conn.on('data', m => {
        if (!m || typeof m !== 'object') return; const s = seats.find(x => x.conn === conn); if (s) s.seen = Date.now();
        if (m.t === 'hello') hello(conn, m);
        else if (m.t === 'cmd' && s && G) { const why = command(G, seats.indexOf(s), m.c); if (why) send(s, { t: 'msg', m: why }); }
      });
      conn.on('close', () => drop(conn)); conn.on('error', () => drop(conn));
    });
    peer.on('error', e => { if (closed) return; if (e.type === 'unavailable-id' && tries++ < 5) { peer.destroy(); code = newCode(); open(); } else if (!['peer-unavailable', 'webrtc'].includes(e.type)) on.error(errText(e)); });
  }
  open();
  return {
    set(o) { settings = cleanOpts(o); settings.players = Math.max(settings.players, seats.length); lobby(); },
    start() { G = createGame(settings); seats.forEach(s => s.conn && begin(s)); return { G, people: people() }; },
    isAI: p => !seats[p]?.human,
    sync() { // 0.2초마다
      const now = Date.now();
      for (const s of seats) {
        if (!s.conn) continue; if (now - s.seen > DEAD_MS) { const c = s.conn; drop(c); c.close(); continue; }
        if (!G || !s.conn.open || (s.conn.dataChannel?.bufferedAmount ?? 0) > 200000) continue; // 밀려 있으면 이번 상태는 건너뛴다
        const i = seats.indexOf(s), snap = snapshotFor(G, i, s.rev); if (G.events[i].length) { snap.e = G.events[i]; G.events[i] = []; } s.rev = snap.r; send(s, snap);
      }
    },
    close() { closed = true; seats.forEach(s => send(s, { t: 'bye' })); setTimeout(() => peer.destroy(), 300); },
  };
}

export function joinRoom({ code, name, on }) {
  let peer, conn, closed = false, started = false, last = Date.now(), retry = 0, timer;
  const fail = why => { if (!closed) { stop(); on.error(why); } };
  const stop = () => { closed = true; clearInterval(timer); setTimeout(() => peer?.destroy(), 100); };
  function connect() {
    peer?.destroy(); const p = peer = new Peer(peerOptions()); last = Date.now();
    p.on('open', () => {
      if (closed || p !== peer) return; const c = conn = p.connect(PREFIX + code, { reliable: true });
      c.on('open', () => { last = Date.now(); c.send({ t: 'hello', v: VERSION, name: cleanName(name), token: token() }); });
      c.on('data', m => {
        if (closed || c !== conn || !m) return; last = Date.now(); retry = 0;
        if (m.t === 'no') fail(m.why); else if (m.t === 'bye') fail('방장이 게임을 끝냈습니다.');
        else { if (m.t === 'start') started = true; on.data(m); }
      });
      c.on('close', () => { if (c === conn) lost(); });
    });
    p.on('error', e => { if (closed || p !== peer) return; if (started) lost(); else fail(errText(e)); });
  }
  function lost() { // 게임 중에 끊기면 몇 번 다시 들어가 본다
    if (closed) return; if (!started) return fail('방장과 연결이 끊겼습니다.'); if (retry >= 6) return fail('방장과 연결이 끊겼습니다.');
    conn = null; retry++; on.wait(); last = Date.now(); setTimeout(() => { if (!closed) connect(); }, 1500);
  }
  timer = setInterval(() => { if (conn?.open) try { conn.send({ t: 'ping' }); } catch { /* 다음 확인에서 처리 */ } if (Date.now() - last > (started ? 10000 : 20000)) started ? lost() : fail('방에 연결하지 못했습니다. 서로 다른 인터넷에서는 막히는 경우가 있습니다. 한쪽이 휴대폰 핫스팟 같은 다른 인터넷으로 바꿔 다시 해 보세요.'); }, 2000);
  connect();
  return { cmd(c) { if (conn?.open) conn.send({ t: 'cmd', c }); }, close: stop };
}
