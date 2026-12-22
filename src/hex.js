// 육각형 격자(꼭짓점이 위, 홀수 행이 반 칸 오른쪽). 타일 번호 = row * w + col, 반지름 1.
export const SQ3 = Math.sqrt(3);
const EVEN = [[1, 0], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1]];
const ODD = [[1, 0], [1, 1], [0, 1], [-1, 0], [0, -1], [1, -1]];
// 방향 순서: 동, 남동, 남서, 서, 북서, 북동. 꼭짓점 k는 방향 k-1과 k 사이에 있다.
export function neighbor(grid, id, dir) {
  const c = id % grid.w, r = (id - c) / grid.w, d = (r & 1 ? ODD : EVEN)[dir];
  const nc = c + d[0], nr = r + d[1];
  return nc < 0 || nr < 0 || nc >= grid.w || nr >= grid.h ? -1 : nr * grid.w + nc;
}
// 이웃과 반경 목록은 매우 자주 쓰므로 맵마다 한 번만 계산해 둔다
const caches = new WeakMap();
const cacheOf = grid => { let c = caches.get(grid); if (!c) caches.set(grid, c = { near: [], ring: [] }); return c; };
export function neighbors(grid, id) { const c = cacheOf(grid).near; return c[id] ??= findNeighbors(grid, id); }
function findNeighbors(grid, id) {
  const out = [];
  for (let d = 0; d < 6; d++) { const n = neighbor(grid, id, d); if (n >= 0) out.push(n); }
  return out;
}
export function center(grid, id) {
  const c = id % grid.w, r = (id - c) / grid.w;
  return { x: SQ3 * (c + 0.5 * (r & 1)), z: 1.5 * r };
}
export function cornerOffset(k) {
  const a = Math.PI / 3 * k - Math.PI / 6;
  return { x: Math.cos(a), z: Math.sin(a) };
}
function axial(grid, id) {
  const c = id % grid.w, r = (id - c) / grid.w;
  return { q: c - (r - (r & 1)) / 2, r };
}
export function distance(grid, a, b) {
  const A = axial(grid, a), B = axial(grid, b), dq = A.q - B.q, dr = A.r - B.r;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}
export function tileAt(grid, x, z) {
  const qf = x / SQ3 - z / 3, rf = z * 2 / 3, sf = -qf - rf;
  let q = Math.round(qf), r = Math.round(rf); const s = Math.round(sf);
  const dq = Math.abs(q - qf), dr = Math.abs(r - rf), ds = Math.abs(s - sf);
  if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
  const c = q + (r - (r & 1)) / 2;
  return c < 0 || r < 0 || c >= grid.w || r >= grid.h ? -1 : r * grid.w + c;
}
// 가까운 칸부터 차례로 들어 있다. 돌려받은 목록을 고치면 안 된다.
export function within(grid, id, radius) { const c = cacheOf(grid).ring[radius] ??= []; return c[id] ??= findWithin(grid, id, radius); }
function findWithin(grid, id, radius) {
  const c = id % grid.w, r = (id - c) / grid.w, out = [];
  for (let y = Math.max(0, r - radius); y <= Math.min(grid.h - 1, r + radius); y++)
    for (let x = Math.max(0, c - radius); x <= Math.min(grid.w - 1, c + radius); x++) {
      const t = y * grid.w + x;
      if (distance(grid, id, t) <= radius) out.push(t);
    }
  return out.sort((a, b) => distance(grid, id, a) - distance(grid, id, b));
}
