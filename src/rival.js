// 누가 승리에 가까운지 재고, 너무 앞서가는 국가를 가려낸다. AI의 견제와 동맹 판단에 쓴다
import { CULTURE_GOAL } from './data.js';
import { SEC, capNeed } from './sim.js';
import { army } from './diplomacy.js';
import { winNeed } from './religion.js';

export function progress(G, i) { // 네 가지 승리에 얼마나 다가갔는지(0~1)
  const s = G.S[i], homes = new Set(G.cities.filter(c => c.capital && c.home !== i && (c.owner === i || G.S[c.owner].lord === i && G.S[c.owner].tie === 'colony')).map(c => c.home)), R = G.religions.findIndex(r => r.p === i);
  return { conquest: Math.min(1, homes.size / capNeed(G)), science: s.era / 7 * 0.55 + s.project * 0.15, culture: Math.min(1, s.cul / CULTURE_GOAL), religion: R < 0 ? 0 : G.relWin?.r === R ? 1 : Math.min(0.9, (G.religions[R].n ?? 0) / Math.max(1, winNeed(G))) };
}
export const lead = (G, i) => Object.entries(progress(G, i)).sort((a, b) => b[1] - a[1])[0]; // 가장 앞선 승리와 그 정도
// 다른 국가들의 평균보다 얼마나 앞섰는지. 시대처럼 모두가 함께 오르는 값에 속지 않는다
export function edges(G, i) { const live = G.nations.map(n => n.id).filter(o => G.S[o].alive && G.nations[o].rebel === undefined).map(o => progress(G, o)), me = progress(G, i); for (const k in me) me[k] -= live.reduce((a, x) => a + x[k], 0) / live.length; return me; }
export const strong = (G, i) => Object.entries(edges(G, i)).sort((a, b) => b[1] - a[1])[0][0]; // 남보다 가장 앞선 승리
const memo = new WeakMap();
function dangers(G) { // 2초마다 다시 잰다
  const at = Math.floor(G.tick / (2 * SEC)), old = memo.get(G); if (old?.at === at) return old.d; const live = G.nations.map(n => n.id).filter(i => G.S[i].alive && G.nations[i].rebel === undefined), top = Math.max(1, ...live.map(i => army(G, i))), d = G.nations.map((_, i) => live.includes(i) ? lead(G, i)[1] + 0.35 * army(G, i) / top : 0);
  memo.set(G, { at, d }); return d;
}
export const danger = (G, i) => dangers(G)[i];
// 승리가 눈앞인 국가. u는 급한 정도(0.4부터 견제할 만하고 1이면 곧 끝난다), how는 막아야 할 승리
export function closing(G, i) {
  const s = G.S[i], out = [], add = (u, how) => { if (u >= 0.4) out.push({ i, u: Math.min(1, u), how }); }, others = G.S.filter((o, k) => k !== i && o.alive && G.nations[k].rebel === undefined);
  const plan = G.space?.find(x => x.p === i); if (s.project || plan?.k >= 0) add(0.4 + 0.6 * (s.project + Math.max(0, plan?.k ?? 0)) / 3, 'science');
  const c = s.cul / CULTURE_GOAL, left = (CULTURE_GOAL - s.cul) / Math.max(0.01, s.inc.cul ?? 0); if (c > 0.5 && left < 1500) add((0.4 + (c - 0.5) * 1.2 + (left < 300 ? 0.2 : 0)) * (others.some(o => o.cul * 1.15 > s.cul) ? 0.7 : 1), 'culture'); // 바짝 쫓는 국가가 있으면 아직 이기지 못한다. 도시를 잃어 25분 안에 못 모을 만큼 느려지면 놓아 준다
  const caps = new Set(G.cities.filter(c => c.capital && (c.owner === i || G.S[c.owner].lord === i && G.S[c.owner].tie === 'colony')).map(c => c.home)).size, need = capNeed(G) - caps; if (caps > 1 && need < 3) add(need < 2 ? 0.85 : caps > 2 ? 0.55 : 0, 'conquest');
  const R = G.religions.findIndex(r => r.p === i), n = R < 0 ? 0 : (G.religions[R].n ?? 0) / Math.max(1, winNeed(G)); add(G.relWin?.r === R && R >= 0 ? 1 : n > 0.5 ? 0.4 + (n - 0.5) * 1.1 : 0, 'religion');
  return out.sort((a, b) => b.u - a.u)[0] ?? null;
}
const bells = new WeakMap();
function leaders(G) { const at = Math.floor(G.tick / SEC), old = bells.get(G); if (old?.at === at) return old.l; const l = G.nations.filter(n => n.rebel === undefined && G.S[n.id].alive).map(n => closing(G, n.id)).filter(Boolean).sort((a, b) => b.u - a.u); bells.set(G, { at, l }); return l; }
export const alarm = (G, p) => leaders(G).find(a => a.i !== p && G.S[p].met.has(a.i) && G.S[a.i].lord !== p) ?? null; // p가 지금 막아야 할 국가
export const selfLead = (G, p) => leaders(G).find(a => a.i === p)?.u ?? 0;
export const sameAlarm = (G, a, b) => { const x = alarm(G, a), y = alarm(G, b); return !!x && x.i === y?.i && x.i !== a && x.i !== b; };
export function rivalOf(G, p) { // p가 견제할 만큼 앞서가는 국가. 없으면 -1
  const a = alarm(G, p); if (a) return a.i;
  if (G.tick * G.speed < 480 * SEC) return -1; const d = dangers(G), live = G.nations.map(n => n.id).filter(i => G.S[i].alive && G.nations[i].rebel === undefined), mean = live.reduce((a, i) => a + d[i], 0) / live.length, s = G.S[p];
  const o = live.filter(i => i !== p && s.met.has(i) && !s.ally.has(i) && s.lord !== i && G.S[i].lord !== p && G.S[i].lord < 0).sort((a, b) => d[b] - d[a])[0]; return o !== undefined && d[o] > mean * 1.3 + 0.08 && d[o] > d[p] + 0.08 ? o : -1;
}
// 두 국가가 함께 맞서는 상대가 있는지
export const commonFoe = (G, a, b) => { const r = rivalOf(G, a); return r >= 0 && r === rivalOf(G, b) || [...G.S[a].war].some(o => G.S[b].war.has(o)); };
