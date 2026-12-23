// 효과음. 지도에서 나는 소리는 화면 가운데에서 멀수록 작고, 왼쪽과 오른쪽도 구분된다.
import click from './sound/click.wav'; import tech from './sound/tech.mp3'; import complete from './sound/complete.mp3'; import slide from './sound/slide.mp3'; import gun from './sound/gun.mp3'; import explosion from './sound/explosion.mp3';
import war from './sound/war.mp3';
import hit1 from './sound/hit1.mp3'; import hit2 from './sound/hit2.mp3'; import hit3 from './sound/hit3.mp3';
import swing1 from './sound/swing1.wav'; import swing2 from './sound/swing2.wav'; import swing3 from './sound/swing3.wav'; import swing4 from './sound/swing4.wav'; import swing5 from './sound/swing5.wav'; import swing6 from './sound/swing6.wav'; import swing7 from './sound/swing7.wav';
import walk1 from './sound/walk1.wav'; import walk2 from './sound/walk2.wav'; import walk3 from './sound/walk3.wav';

// 소리마다: 파일들, 크기, 음높이 후보(반음), 같은 소리 사이의 최소 간격(초)
const SOUNDS = {
  click: [[click], 0.45, [-1.5, -0.75, 0, 0.75, 1.5], 0], tech: [[tech], 0.55, [0], 0], ping: [[complete], 0.6, [7], 0.3], complete: [[complete], 0.6, [0], 0], slide: [[slide], 1, [0], 0], // slide는 원래 음량 그대로
  // 여기부터는 단추, 기술 소리의 절반 크기로 줄였다 (우재 요청)
  swing: [[swing1, swing2, swing3, swing4, swing5, swing6, swing7], 0.15, [-1, 0, 1], 0.05], hit: [[hit1, hit2, hit3], 0.25, [-1, 0, 1], 0.06],
  gun: [[gun], 0.16, [-1.5, -0.5, 0, 1], 0.07], cannon: [[gun], 0.3, [-9, -8, -7], 0.08], explosion: [[explosion], 0.25, [-3, -1.5, 0, 1], 0.09], walk: [[walk1, walk2, walk3], 0.425, [-1, 0, 1], 0.11],
};
export const LEVELS = ['끔', '작게', '크게'], GAIN = [0, 0.35, 1], VOICES = 24;
// 전쟁 음악: 이음매가 들리지 않게 파일 앞에 끝부분 0.2초, 뒤에 첫부분 0.3초를 덧붙여 두고 가운데만 되풀이한다
const WAR_FROM = 0.2, WAR_LONG = 651323 / 44100;
const any = (list, not) => { const l = list.length > 1 ? list.filter(x => x !== not) : list; return l[Math.random() * l.length | 0]; }; // 바로 앞과 같은 것은 피한다

export function createSound(level = 2) {
  const Ctx = window.AudioContext ?? window.webkitAudioContext, bank = {}, last = {}; let ctx = null, out, raw, voices = 0, jingle = null, theme = null, tune = null; if (!Ctx) return { play() {}, music() {}, unlock() {}, level: 0, set() {}, stats: last };
  const decoder = new (window.OfflineAudioContext ?? window.webkitOfflineAudioContext)(1, 1, 44100);
  for (const [name, [files]] of Object.entries(SOUNDS)) files.forEach((f, i) => decoder.decodeAudioData(f.slice().buffer, b => { (bank[name] ??= [])[i] = b; }, () => {}));
  decoder.decodeAudioData(war.slice().buffer, b => { theme = b; }, () => {});
  const api = {
    level, stats: last,
    unlock() { // 브라우저는 한 번 누른 뒤에야 소리를 허락한다
      if (!ctx) { ctx = new Ctx(); out = ctx.createGain(); raw = ctx.createGain(); raw.gain.value = GAIN[api.level]; raw.connect(ctx.destination); const c = ctx.createDynamicsCompressor(); out.gain.value = GAIN[api.level]; out.connect(c); c.connect(ctx.destination); } if (ctx.state !== 'running') ctx.resume().catch(() => {});
    },
    set(n) { api.level = n; for (const o of ctx ? [out, raw] : []) o.gain.setTargetAtTime(GAIN[n], ctx.currentTime, 0.02); },
    get playing() { return !!tune; },
    music(on) { // 전쟁 중에만 원래 음량 그대로 되풀이하고, 끝나면 바로 멈춘다
      if (on === !!tune || on && (!theme || !ctx || ctx.state !== 'running')) return; if (!on) { tune.stop(); tune.disconnect(); tune = null; return; }
      tune = ctx.createBufferSource(); Object.assign(tune, { buffer: theme, loop: true, loopStart: WAR_FROM, loopEnd: WAR_FROM + WAR_LONG }); tune.connect(raw); tune.start(0, WAR_FROM);
    },
    // vol 0~1, pan -1~1, wait 초 뒤에
    play(name, vol = 1, pan = 0, wait = 0) {
      const list = bank[name]?.filter(Boolean), [, loud, tones, gap] = SOUNDS[name]; if (!ctx || !api.level || !list?.length || vol < 0.03 || gap && (voices >= VOICES || ctx.state !== 'running')) return;
      const l = last[name] ??= { at: -9, n: 0 }, at = ctx.currentTime + wait; if (gap && Math.abs(at - l.at) < gap) return; l.at = at; l.n++; l.tone = any(tones, l.tone); l.file = any(list, l.file);
      const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = l.file; s.playbackRate.value = 2 ** (l.tone / 12); g.gain.value = loud * vol; s.connect(g); let end = g; if (pan && ctx.createStereoPanner) { end = ctx.createStereoPanner(); end.pan.value = pan; g.connect(end); } end.connect(name === 'slide' ? raw : out); // 원래 음량 그대로 내는 소리는 압축기를 거치지 않는다
      if (name === 'tech') { if (jingle) { jingle.g.gain.setTargetAtTime(0, ctx.currentTime, 0.08); jingle.s.stop(ctx.currentTime + 0.5); } jingle = { s, g }; } // 기술을 바꿔 고르면 앞의 음악은 줄인다
      voices++; s.onended = () => { voices--; end.disconnect(); if (jingle?.s === s) jingle = null; }; s.start(at);
    },
  };
  return api;
}
