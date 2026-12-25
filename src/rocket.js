// 과학 승리의 로켓, 발사대, 인공위성, 착륙선, 이민선 모형. 지도 위의 발사대와 발사 장면이 함께 쓴다.
import { mergeGeometries, box, cyl, ball, bar, beam, orb } from './models.js';

const WHITE = '#eceff2', DARK = '#2b3036', STEEL = '#8d979f', GOLD = '#d9a83c', PANEL = '#24519c';
const ring = (n, f) => Array.from({ length: n }, (_, i) => f(Math.cos(i / n * Math.PI * 2), Math.sin(i / n * Math.PI * 2), i));
const nozzles = (n, r, w, y) => ring(n, (x, z) => cyl(w * 0.55, w, w * 1.7, 8, n > 1 ? x * r : 0, y, n > 1 ? z * r : 0, DARK));
const fins = (n, r, h, c) => ring(n, (x, z) => beam([x * r, 0.12, z * r], [x * (r + h * 0.55), 0.04, z * (r + h * 0.55)], 0.025, h, c));
// 아래에서 위로 네 토막. 만드는 동안 한 토막씩 올라간다. top은 로켓 전체의 높이
const DESIGN = [
  c => ({ top: 1.36, parts: [
    [...nozzles(1, 0, 0.075, 0.08), cyl(0.1, 0.1, 0.42, 14, 0, 0.36, 0, WHITE), ...fins(4, 0.1, 0.17, c)],
    [cyl(0.103, 0.103, 0.07, 14, 0, 0.6, 0, DARK), cyl(0.1, 0.1, 0.28, 14, 0, 0.77, 0, WHITE)],
    [cyl(0.103, 0.103, 0.06, 14, 0, 0.94, 0, c), cyl(0.12, 0.1, 0.05, 14, 0, 0.99, 0, WHITE), cyl(0.12, 0.12, 0.16, 14, 0, 1.09, 0, WHITE)],
    [cyl(0.055, 0.12, 0.13, 14, 0, 1.235, 0, c), cyl(0, 0.055, 0.07, 14, 0, 1.335, 0, c)]] }),
  c => ({ top: 1.92, parts: [
    [...nozzles(5, 0.11, 0.055, 0.07), cyl(0.17, 0.17, 0.58, 16, 0, 0.43, 0, WHITE), cyl(0.173, 0.173, 0.09, 16, 0, 0.24, 0, DARK), ...ring(4, (x, z) => box(0.05, 0.3, 0.05, x * 0.17, 0.42, z * 0.17, DARK)), ...fins(4, 0.17, 0.16, WHITE)],
    [cyl(0.173, 0.173, 0.06, 16, 0, 0.75, 0, DARK), cyl(0.17, 0.17, 0.4, 16, 0, 0.98, 0, WHITE), cyl(0.173, 0.173, 0.07, 16, 0, 1.02, 0, c)],
    [cyl(0.11, 0.17, 0.12, 16, 0, 1.24, 0, DARK), cyl(0.11, 0.11, 0.26, 16, 0, 1.43, 0, WHITE), cyl(0.113, 0.113, 0.05, 16, 0, 1.4, 0, c)],
    [cyl(0.05, 0.11, 0.14, 16, 0, 1.63, 0, STEEL), cyl(0.012, 0.012, 0.2, 6, 0, 1.8, 0, DARK), cyl(0, 0.022, 0.05, 6, 0, 1.9, 0, c)]] }),
  c => ({ top: 2.3, parts: [
    [...nozzles(6, 0.14, 0.06, 0.07), cyl(0.21, 0.21, 0.6, 18, 0, 0.45, 0, WHITE), ...ring(4, (x, z) => cyl(0.09, 0.09, 0.62, 12, x * 0.3, 0.44, z * 0.3, WHITE)), ...ring(4, (x, z) => cyl(0.05, 0.085, 0.1, 10, x * 0.3, 0.08, z * 0.3, DARK))],
    [cyl(0.213, 0.213, 0.09, 18, 0, 0.8, 0, c), cyl(0.21, 0.21, 0.44, 18, 0, 1.06, 0, WHITE), ...ring(4, (x, z) => cyl(0, 0.09, 0.2, 12, x * 0.3, 0.85, z * 0.3, c))],
    [cyl(0.213, 0.213, 0.06, 18, 0, 1.31, 0, DARK), cyl(0.21, 0.21, 0.42, 18, 0, 1.55, 0, WHITE), ...[1.45, 1.57, 1.69].flatMap(y => ring(10, (x, z) => orb(0.024, x * 0.205, y, z * 0.205, '#9fd8f2', 1, 1, 1, 0)))],
    [cyl(0.15, 0.21, 0.22, 18, 0, 1.87, 0, WHITE), cyl(0.06, 0.15, 0.2, 18, 0, 2.08, 0, c), cyl(0, 0.06, 0.12, 18, 0, 2.24, 0, c), ...ring(2, (x, z) => beam([x * 0.17, 1.86, z * 0.17], [x * 0.33, 1.78, z * 0.33], 0.02, 0.16, WHITE))]] }),
];
export const rocketTop = step => DESIGN[step]('#fff').top;
export const rocketStages = (step, color) => DESIGN[step](color).parts.map(p => mergeGeometries(p));
export const rocketWhole = (step, color) => mergeGeometries(DESIGN[step](color).parts.flat());
export function padGeometry(step) { // 발사대: 바닥, 받침, 붉은 철탑과 다리
  const h = rocketTop(step) + 0.12, x = [-0.36, -0.42, -0.62][step], w = 0.09, r = '#b8402a', out = [cyl(0.62, 0.68, 0.06, 12, 0, 0, 0, '#9a9ea0'), cyl(0.36, 0.38, 0.05, 12, 0, 0.045, 0, '#6e7478'), box(0.12, 0.03, 0.7, 0.1, 0.03, 0.35, '#55595c')];
  for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) out.push(beam([x + a * w, 0, b * w], [x + a * w, h, b * w], 0.022, 0.022, r));
  const n = Math.round(h / 0.22); for (let i = 1; i <= n; i++) { const y = h * i / n, q = h * (i - 1) / n, s = i % 2 ? 1 : -1; for (const k of [-1, 1]) out.push(beam([x - w, y, k * w], [x + w, y, k * w], 0.014, 0.014, r), beam([x - w * s, q, k * w], [x + w * s, y, k * w], 0.01, 0.01, r)); }
  for (const y of [0.45, 0.78]) out.push(beam([x, h * y, 0], [x * 0.35, h * y, 0], 0.03, 0.05, STEEL)); out.push(cyl(0.008, 0.008, 0.2, 5, x, h + 0.1, 0, DARK), ball(0.022, x, h + 0.2, 0, '#ff4a3a')); return mergeGeometries(out);
}
export const flameGeometry = () => mergeGeometries([cyl(0.1, 0, 0.55, 10, 0, -0.27, 0, '#ff8a1f'), cyl(0.06, 0, 0.34, 10, 0, -0.16, 0, '#fff2b8')]);
export const bodyGeometry = () => mergeGeometries([box(0.5, 0.62, 0.5, 0, 0, 0, GOLD), box(0.52, 0.08, 0.52, 0, 0.2, 0, DARK), cyl(0.32, 0.06, 0.16, 16, 0, 0.44, 0, WHITE), cyl(0.012, 0.012, 0.3, 6, 0, 0.62, 0, STEEL), ball(0.04, 0, 0.78, 0, '#ff5a45'), cyl(0.1, 0.15, 0.14, 10, 0, -0.38, 0, DARK)]);
export const wingGeometry = () => mergeGeometries([beam([0.24, 0, 0], [0.42, 0, 0], 0.04, 0.04, STEEL), ...[0, 1, 2].flatMap(i => [box(0.4, 0.02, 0.5, 0.64 + i * 0.43, 0, 0, PANEL), box(0.41, 0.012, 0.03, 0.64 + i * 0.43, 0.008, 0, '#a9c4ee'), box(0.02, 0.026, 0.52, 0.43 + i * 0.43, 0, 0, STEEL)])]); // 태양 전지판
export const landerGeometry = c => mergeGeometries([cyl(0.42, 0.46, 0.3, 8, 0, 0.42, 0, GOLD), cyl(0.25, 0.36, 0.34, 8, 0, 0.74, 0, WHITE), box(0.2, 0.2, 0.06, 0, 0.72, 0.29, DARK), cyl(0.1, 0.18, 0.12, 8, 0, 0.96, 0, STEEL), cyl(0.12, 0.2, 0.18, 10, 0, 0.2, 0, DARK), box(0.26, 0.12, 0.02, 0, 0.44, 0.44, c), ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].flatMap(([a, b]) => [bar([a * 0.28, 0.5, b * 0.28], [a * 0.62, 0.05, b * 0.62], 0.022, 0.022, STEEL), bar([a * 0.3, 0.3, b * 0.3], [a * 0.6, 0.07, b * 0.6], 0.014, 0.014, STEEL), cyl(0.1, 0.1, 0.03, 10, a * 0.62, 0.02, b * 0.62, GOLD)])]);
export const astronautGeometry = c => mergeGeometries([box(0.17, 0.2, 0.11, 0, 0.29, 0, WHITE), box(0.15, 0.18, 0.08, 0, 0.31, -0.09, '#cfd4d8'), orb(0.085, 0, 0.47, 0, WHITE), orb(0.066, 0, 0.47, 0.035, GOLD), box(0.07, 0.2, 0.08, -0.05, 0.1, 0, WHITE), box(0.07, 0.2, 0.08, 0.05, 0.1, 0, WHITE), box(0.172, 0.03, 0.112, 0, 0.25, 0, c), bar([0.09, 0.36, 0], [0.24, 0.42, 0.1], 0.03, 0.028, WHITE), bar([-0.09, 0.36, 0], [-0.16, 0.2, 0.05], 0.03, 0.028, WHITE)]);
export const arkGeometry = c => mergeGeometries([ // 우주 이민선. 앞은 +z
  ...[cyl(0.3, 0.3, 2.2, 14, 0, 0, 0, WHITE), cyl(0.05, 0.3, 0.5, 14, 0, 1.35, 0, c), cyl(0.31, 0.31, 0.16, 14, 0, 0.7, 0, c), cyl(0.31, 0.31, 0.1, 14, 0, -0.6, 0, DARK), cyl(0.42, 0.34, 0.4, 14, 0, -1.2, 0, STEEL), ...ring(6, (x, z) => cyl(0.06, 0.12, 0.22, 10, x * 0.27, -1.5, z * 0.27, DARK)), ...[-0.3, -0.05, 0.2, 0.45].flatMap(y => ring(12, (x, z) => orb(0.028, x * 0.295, y, z * 0.295, '#ffe9a8', 1, 1, 1, 0)))],
  ...[1, -1].flatMap(s => [box(1.1, 0.5, 0.03, s * 0.95, -0.85, 0, PANEL), box(1.12, 0.03, 0.04, s * 0.95, -0.85, 0, '#a9c4ee')])]).rotateX(Math.PI / 2);
export const wheelGeometry = () => mergeGeometries([...ring(24, (x, z, i) => { const a = (i + 1) / 24 * Math.PI * 2; return bar([x, z, 0], [Math.cos(a), Math.sin(a), 0], 0.12, 0.12, i % 6 < 3 ? '#dfe5e9' : '#b9c3ca', 7); }), ...ring(24, (x, z) => orb(0.035, x * 1.1, z * 1.1, 0, '#ffe9a8', 1, 1, 1, 0)), ...ring(4, (x, z) => bar([x * 0.28, z * 0.28, 0], [x, z, 0], 0.05, 0.05, STEEL))]); // 사람들이 사는 도는 고리
