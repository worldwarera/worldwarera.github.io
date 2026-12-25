// 과학 승리 계획의 진행 상황. 방장이 1초마다 정리하고 모든 국가가 똑같이 본다.
import { distance } from './hex.js';
import { PROJECTS } from './data.js';
import { isPassable } from './mapgen.js';
import { itemOf, itemCost, itemRate } from './sim.js';
import { isRebel } from './war.js';

export const STAGES = Object.values(PROJECTS).sort((a, b) => a.step - b.step);
const busy = (G, c) => itemOf(c.bq[0] ?? '')?.t === 'p';
const free = (G, c, t) => t !== c.tile && isPassable(G.map, t) && !Object.values(c.at).includes(t) && !G.cityAt.has(t);
function padOf(G, c) { // 발사대가 설 칸: 도시 가까이의 빈 땅
  const p = (G.pads ??= {})[c.id]; if (p !== undefined && c.territory.includes(p) && free(G, c, p)) return p;
  const rank = t => distance(G.map, t, c.tile) * 4 + G.map.relief[t] * 3 + (G.map.feature?.[t] ? 1 : 0);
  return G.pads[c.id] = c.territory.filter(t => free(G, c, t)).sort((a, b) => rank(a) - rank(b) || a - b)[0] ?? -1;
}
export const tellAll = (G, e) => { for (const l of G.events) l.push(e); }; // 놓치면 안 되는 소식이라 글이 밀려 있어도 넣는다
export function spaceTick(G) {
  const said = G.spaceSaid ??= {}, list = [];
  G.S.forEach((s, p) => {
    if (!s.alive || isRebel(G, p)) return; const c = G.cities.filter(c => c.owner === p && busy(G, c)).sort((a, b) => b.bp - a.bp)[0]; if (!c && !s.project) return;
    const key = c?.bq[0], cost = key && itemCost(G, p, key), tile = c ? padOf(G, c) : -1;
    list.push({ p, n: s.project, k: c ? Math.min(1, Math.round(c.bp / cost * 1000) / 1000) : -1, left: c ? Math.ceil((cost - c.bp) / itemRate(G, c, key)) : -1, tile, city: c?.id ?? 0 });
    if (c && !said[p + ':' + s.project]) { said[p + ':' + s.project] = 1; tellAll(G, { k: 'space', p, step: s.project, city: c.name }); }
  });
  G.space = list.sort((a, b) => b.n + Math.max(0, b.k) - a.n - Math.max(0, a.k));
}
export function launched(G, p, step, c) { tellAll(G, { k: 'launch', p, step, tile: padOf(G, c), city: c.name }); }
