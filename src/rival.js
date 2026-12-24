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
export function rivalOf(G, p) { // p가 견제할 만큼 앞서가는 국가. 없으면 -1
  if (G.tick * G.speed < 480 * SEC) return -1; const d = dangers(G), live = G.nations.map(n => n.id).filter(i => G.S[i].alive && G.nations[i].rebel === undefined), mean = live.reduce((a, i) => a + d[i], 0) / live.length, s = G.S[p];
  const o = live.filter(i => i !== p && s.met.has(i) && !s.ally.has(i) && s.lord !== i && G.S[i].lord !== p && G.S[i].lord < 0).sort((a, b) => d[b] - d[a])[0]; return o !== undefined && d[o] > mean * 1.3 + 0.08 && d[o] > d[p] + 0.08 ? o : -1;
}
// 두 국가가 함께 맞서는 상대가 있는지
export const commonFoe = (G, a, b) => { const r = rivalOf(G, a); return r >= 0 && r === rivalOf(G, b) || [...G.S[a].war].some(o => G.S[b].war.has(o)); };
