// 승리 목표에 맞는 기술 순서. 대기실의 가이드와 AI가 함께 쓴다
import { ERA_NEED, TECHS, TECH } from './data.js';

export const GOALS = {
  conquest: { name: '정복', icon: '⚔️', text: '강한 유닛과 생산을 먼저 엽니다' },
  science: { name: '과학', icon: '🔬', text: '도서관, 대학, 연구소와 마지막 시대의 기술을 서두릅니다' },
  culture: { name: '문화', icon: '🎵', text: '문화를 버는 건물과 금을 먼저 엽니다' },
  religion: { name: '종교', icon: '⭐', text: '신앙과 선교사, 교역로를 먼저 엽니다' },
};
// 시대마다 연구할 차례. 앞의 네 개로 다음 시대를 열고, 나머지는 필요할 때만 채운다
const ORDER = {
  conquest: 'stone fire taming ritual farming, bronze riding kingship masonry writing, ironwork engineering currency sailing philosophy, feudalism steel machinery guild theology, gunpowder banking navigation printing astronomy, rifling steam industry medicine enlighten, combustion massarmy flight electric ideology, nuclear rocketry computer massmedia globalism',
  science: 'fire farming ritual stone taming, writing masonry bronze kingship riding, philosophy currency engineering sailing ironwork, theology machinery guild feudalism steel, astronomy printing banking navigation gunpowder, enlighten medicine steam industry rifling, electric combustion flight ideology massarmy, computer rocketry nuclear massmedia globalism',
  culture: 'fire ritual farming stone taming, writing kingship masonry bronze riding, philosophy currency engineering ironwork sailing, theology guild machinery feudalism steel, printing banking astronomy navigation gunpowder, enlighten steam industry medicine rifling, electric ideology combustion flight massarmy, massmedia globalism computer nuclear rocketry',
  religion: 'fire ritual farming stone taming, writing kingship masonry bronze riding, philosophy currency sailing engineering ironwork, theology guild machinery feudalism steel, printing navigation banking astronomy gunpowder, enlighten medicine steam industry rifling, ideology electric flight combustion massarmy, globalism massmedia computer nuclear rocketry',
};
const LISTS = Object.fromEntries(Object.entries(ORDER).map(([k, v]) => [k, v.split(',').map(l => l.trim().split(' '))]));
export function techPlan(s, goal) { // 지금부터 연구할 기술의 순서
  const done = new Set(s.techs), out = [], add = id => { if (done.has(id)) return; for (const r of TECH[id].req) add(r); done.add(id); out.push(id); }; if (!LISTS[goal]) return out;
  for (let e = s.era; e < LISTS[goal].length; e++) for (const id of LISTS[goal][e]) { if (e < 7 && TECHS.filter(t => t.era === e && done.has(t.id)).length >= ERA_NEED) break; add(id); }
  return out;
}
