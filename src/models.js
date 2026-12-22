// 3D 모형. 작은 기본 도형을 색칠해 합쳐서 만든다.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng } from './rng.js';

const paint = (g, color) => { g = g.index ? g.toNonIndexed() : g; const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g; };
const box = (w, h, d, x, y, z, c) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
const cyl = (a, b, h, s, x, y, z, c) => paint(new THREE.CylinderGeometry(a, b, h, s).translate(x, y, z), c);
const ball = (r, x, y, z, c, sy = 1) => paint(new THREE.IcosahedronGeometry(r, 0).scale(1, sy, 1).translate(x, y, z), c);
const animal = (body, head, extra = []) => mergeGeometries([box(0.2, 0.1, 0.09, 0, 0.13, 0, body), box(0.07, 0.08, 0.07, 0.13, 0.19, 0, head), ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, b]) => box(0.025, 0.09, 0.025, a * 0.075, 0.045, b * 0.03, body)), ...extra]);
const pole = (h, x = 0, z = 0) => cyl(0.014, 0.014, h, 5, x, h / 2, z, '#5a4634');
const wheel = (r, x, z, c = '#33291f', w = 0.03) => paint(new THREE.CylinderGeometry(r, r, w, 9).rotateX(Math.PI / 2).translate(x, r, z), c);
const rod = (l, r, x, y, z, tilt, c) => paint(new THREE.CylinderGeometry(r, r, l, 6).rotateZ(-Math.PI / 2 + tilt).translate(x, y, z), c);

export const MODELS = {
  pine: () => mergeGeometries([cyl(0.025, 0.035, 0.12, 5, 0, 0.06, 0, '#6b4a2e'), cyl(0, 0.15, 0.24, 6, 0, 0.22, 0, '#3c7440'), cyl(0, 0.11, 0.2, 6, 0, 0.36, 0, '#47834a')]),
  palm: () => mergeGeometries([cyl(0.025, 0.035, 0.24, 5, 0, 0.12, 0, '#6e5233'), ball(0.17, 0, 0.32, 0, '#2f8a3e', 0.65), ball(0.11, 0.1, 0.25, 0.06, '#3a9c48', 0.7)]),
  wheat: () => mergeGeometries(Array.from({ length: 12 }, (_, i) => cyl(0.022, 0.012, 0.17, 4, (i % 4 - 1.5) * 0.11, 0.085, ((i / 4 | 0) - 1) * 0.12, i % 2 ? '#e8bf4a' : '#d9a93a'))),
  cattle: () => mergeGeometries([animal('#f0e7dc', '#5b4030'), animal('#7a5238', '#4c3222').translate(-0.12, 0, 0.24)]),
  deer: () => mergeGeometries([animal('#a86f3f', '#8c5a31', [box(0.012, 0.09, 0.012, 0.12, 0.27, 0.025, '#e8d9bd'), box(0.012, 0.09, 0.012, 0.12, 0.27, -0.025, '#e8d9bd')])]),
  horse: () => mergeGeometries([animal('#5d3a23', '#442917', [box(0.05, 0.12, 0.04, 0.1, 0.2, 0, '#5d3a23')]), animal('#c9a578', '#a78255').translate(0.05, 0, -0.24)]),
  fish: () => mergeGeometries([0, 1, 2].map(i => paint(new THREE.ConeGeometry(0.045, 0.2, 5).rotateZ(-Math.PI / 2 - 0.5).translate(i * 0.2 - 0.2, 0.05, (i % 2) * 0.22 - 0.1), '#dbe7ee'))),
  stone: () => mergeGeometries([ball(0.13, 0, 0.07, 0, '#b9b4aa', 0.8), ball(0.09, 0.17, 0.05, 0.06, '#a39d92'), ball(0.07, -0.14, 0.04, 0.1, '#cac5bb')]),
  iron: () => mergeGeometries([ball(0.13, 0, 0.07, 0, '#6e5a52', 0.8), ball(0.08, 0.14, 0.06, 0.07, '#a2563a'), ball(0.07, -0.12, 0.05, 0.08, '#8d4a33')]),
  gold: () => mergeGeometries([ball(0.12, 0, 0.06, 0, '#7d7264', 0.8), ball(0.07, 0.1, 0.09, 0.05, '#f5c838'), ball(0.055, -0.08, 0.1, 0.06, '#ffd95a')]),
  coal: () => mergeGeometries([ball(0.14, 0, 0.07, 0, '#26262b', 0.7), ball(0.09, 0.15, 0.05, 0.07, '#17171a'), ball(0.08, -0.13, 0.05, 0.08, '#34343a')]),
  oil: () => mergeGeometries([cyl(0.16, 0.18, 0.02, 9, 0, 0.01, 0, '#141414'), box(0.03, 0.26, 0.03, 0, 0.13, 0, '#6b5a4a'), rod(0.3, 0.02, 0.02, 0.27, 0, 0.25, '#a34a32'), box(0.06, 0.09, 0.05, 0.16, 0.27, 0, '#a34a32')]),
  gem: () => mergeGeometries([[0, 0.3, 0, '#5ad1e8'], [0.1, 0.2, 0.06, '#8a6cf0'], [-0.09, 0.22, 0.05, '#43b7d8']].map(([x, h, z, c]) => cyl(0, 0.05, h, 5, x, h / 2, z, c))),
};

// ---------- 유닛 ----------
// 모두 +z 쪽을 앞으로 본다. 깃대 위치는 flagAt.
function man(x, z, coat, hat = '#e8b98c', arm = '', trim = '#4a3a2c') {
  const g = [cyl(0.05, 0.075, 0.2, 6, x, 0.14, z, coat), ball(0.05, x, 0.29, z, '#e8b98c'), box(0.03, 0.06, 0.03, x - 0.025, 0.03, z, trim), box(0.03, 0.06, 0.03, x + 0.025, 0.03, z, trim)];
  if (hat === 'helm') g.push(cyl(0.02, 0.058, 0.06, 7, x, 0.325, z, '#aeb6bd')); else if (hat === 'steel') g.push(cyl(0.045, 0.07, 0.04, 8, x, 0.325, z, '#5d6b4a')); else if (hat === 'tricorn') g.push(cyl(0.05, 0.085, 0.035, 3, x, 0.33, z, '#2b2622')); else if (hat === 'shako') g.push(cyl(0.05, 0.045, 0.09, 7, x, 0.355, z, '#23232b')); else if (hat === 'hood') g.push(cyl(0.03, 0.09, 0.05, 6, x, 0.34, z, '#4d6b3a'));
  const a = x + 0.085; if (arm === 'spear') g.push(cyl(0.01, 0.01, 0.46, 4, a, 0.23, z, '#6b4a2e'), cyl(0, 0.022, 0.06, 4, a, 0.48, z, '#cfd6db')); if (arm === 'pike') g.push(cyl(0.01, 0.01, 0.66, 4, a, 0.33, z, '#6b4a2e'), cyl(0, 0.024, 0.09, 4, a, 0.7, z, '#dfe5ea'));
  if (arm === 'club') g.push(cyl(0.028, 0.012, 0.22, 5, a, 0.24, z, '#5b3f26')); if (arm === 'sword') g.push(box(0.016, 0.26, 0.03, a, 0.28, z + 0.02, '#dfe5ea'), box(0.02, 0.016, 0.08, a, 0.16, z + 0.02, '#c79a3a')); if (arm === 'bow') g.push(paint(new THREE.TorusGeometry(0.11, 0.01, 4, 7, Math.PI).rotateZ(-Math.PI / 2).rotateY(-Math.PI / 2).translate(a, 0.2, z), '#7a5230'));
  if (arm === 'xbow') g.push(box(0.02, 0.02, 0.17, a, 0.2, z + 0.06, '#6b4a2e'), box(0.17, 0.016, 0.02, a, 0.21, z + 0.12, '#8f969c')); if (arm === 'gun') g.push(paint(new THREE.BoxGeometry(0.018, 0.022, 0.3).rotateX(-0.5).translate(a, 0.24, z + 0.05), '#4a3424'));
  return g;
}
const shield = (x, z, c) => paint(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 8).rotateX(Math.PI / 2).translate(x - 0.05, 0.16, z + 0.075), c);
const squad = (coat, sub, hat, arm, sh) => [[0, 0.12], [-0.18, -0.06], [0.18, -0.06]].flatMap(([x, z]) => [...man(x, z, coat, hat, arm), ...(sh ? [shield(x, z, sub)] : [])]);
function rider(x, z, horse, coat, hat, arm) {
  return [box(0.1, 0.11, 0.27, x, 0.17, z, horse), box(0.06, 0.14, 0.07, x, 0.27, z + 0.14, horse), box(0.055, 0.06, 0.12, x, 0.33, z + 0.18, horse), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => box(0.026, 0.13, 0.026, x + a * 0.033, 0.065, z + b * 0.1, horse)), ...man(x, z - 0.02, coat, hat, arm).slice(0, 2).map(g => g.translate(0, 0.13, 0)), ...man(x, z - 0.02, coat, hat, arm).slice(4).map(g => g.translate(0, 0.13, 0))];
}
const tankBody = (c, dark, big) => [box(0.3, 0.09, 0.44, 0, 0.12, 0, c), box(0.09, 0.11, 0.48, -0.17, 0.07, 0, dark), box(0.09, 0.11, 0.48, 0.17, 0.07, 0, dark), box(0.2, 0.08 * big, 0.2, 0, 0.2, -0.03, c), paint(new THREE.CylinderGeometry(0.018 * big, 0.018 * big, 0.32, 6).rotateX(Math.PI / 2).translate(0, 0.21, 0.2), dark)];
const mix = (a, b, t) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();
const UNIT = {
  scout: (c, s) => man(0, 0, c, 'hood', 'spear'), settler: (c, s) => [...man(-0.14, 0.08, c), ...man(0.02, 0.14, s), box(0.17, 0.09, 0.26, 0.12, 0.13, -0.06, '#8a5f3a'), paint(new THREE.CylinderGeometry(0.095, 0.095, 0.24, 7, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).translate(0.12, 0.17, -0.06), '#efe5cf'), wheel(0.06, 0.02, -0.12).rotateY(0), wheel(0.06, 0.22, -0.12)],
  warrior: (c, s) => squad(c, s, '', 'club', true), archer: (c, s) => squad(c, s, 'hood', 'bow'), spearman: (c, s) => squad(c, s, 'helm', 'spear', true), swordsman: (c, s) => squad(c, s, 'helm', 'sword', true), pikeman: (c, s) => squad(c, s, 'helm', 'pike'), crossbow: (c, s) => squad(c, s, 'helm', 'xbow'),
  musketeer: (c, s) => squad(c, s, 'tricorn', 'gun'), rifleman: (c, s) => squad(c, s, 'shako', 'gun'), infantry: (c, s) => squad(mix(c, '#5d6b4a', 0.55), s, 'steel', 'gun'),
  horseman: (c, s) => [...rider(-0.12, 0, '#6d4629', c, '', 'spear'), ...rider(0.14, -0.08, '#a37a4e', c, '', 'spear')], knight: (c, s) => [...rider(-0.12, 0, '#d8d2c6', c, 'helm', 'pike'), ...rider(0.14, -0.08, '#4a3626', c, 'helm', 'pike')], cavalry: (c, s) => [...rider(-0.12, 0, '#4a3626', c, 'shako', 'sword'), ...rider(0.14, -0.08, '#6d4629', c, 'shako', 'sword')],
  catapult: (c, s) => [box(0.2, 0.05, 0.36, 0, 0.1, 0, '#7a5230'), wheel(0.07, -0.12, 0.12).translate(0, 0, 0), wheel(0.07, 0.12, 0.12), wheel(0.07, -0.12, -0.12), wheel(0.07, 0.12, -0.12), box(0.03, 0.24, 0.03, 0, 0.2, 0.05, '#5b3f26'), paint(new THREE.BoxGeometry(0.03, 0.03, 0.36).rotateX(0.6).translate(0, 0.28, -0.05), '#8a5f3a'), ball(0.06, 0, 0.38, -0.2, '#9a948a'), ...man(-0.22, -0.05, c)],
  cannon: (c, s) => [paint(new THREE.CylinderGeometry(0.035, 0.05, 0.36, 8).rotateX(Math.PI / 2 - 0.15).translate(0, 0.17, 0.06), '#3a3d42'), box(0.08, 0.05, 0.3, 0, 0.1, -0.08, '#6b4a2e'), wheel(0.1, 0, 0.09).rotateY(Math.PI / 2), wheel(0.1, 0, -0.09).rotateY(Math.PI / 2), ...man(-0.2, -0.1, c, 'tricorn'), ...man(0.2, -0.12, c, 'tricorn')],
  artillery: (c, s) => [paint(new THREE.CylinderGeometry(0.025, 0.04, 0.5, 8).rotateX(Math.PI / 2 - 0.4).translate(0, 0.24, 0.12), '#4c5340'), box(0.28, 0.16, 0.02, 0, 0.17, 0.02, '#5d6b4a'), box(0.05, 0.04, 0.34, 0, 0.06, -0.16, '#4c5340'), wheel(0.09, 0, 0.13).rotateY(Math.PI / 2), wheel(0.09, 0, -0.13).rotateY(Math.PI / 2), ...man(-0.22, -0.12, mix(c, '#5d6b4a', 0.5), 'steel')],
  tank: (c, s) => [...tankBody(mix(c, '#6a7050', 0.6), '#33362c', 1), box(0.06, 0.015, 0.2, 0, 0.245, -0.03, c)], mbt: (c, s) => [...tankBody(mix(c, '#8d8a6d', 0.55), '#2c2e2a', 1.35), box(0.24, 0.05, 0.26, 0, 0.23, -0.05, c)],
  mech: (c, s) => [box(0.24, 0.14, 0.42, 0, 0.16, 0, mix(c, '#77806a', 0.55)), box(0.12, 0.06, 0.12, 0, 0.26, 0, c), rod(0.2, 0.01, 0, 0.27, 0.12, 0, '#2c2e2a').rotateY(0), ...[-0.14, 0, 0.14].flatMap(z => [wheel(0.055, z, 0.12).rotateY(Math.PI / 2), wheel(0.055, z, -0.12).rotateY(Math.PI / 2)]), ...man(-0.24, 0.05, mix(c, '#77806a', 0.5), 'steel', 'gun')],
  rocket: (c, s) => [box(0.2, 0.08, 0.44, 0, 0.12, 0, '#5f6650'), box(0.18, 0.1, 0.1, 0, 0.2, 0.17, mix(c, '#5f6650', 0.4)), ...[-0.06, 0, 0.06].flatMap(x => [0.2, 0.26].map(y => paint(new THREE.CylinderGeometry(0.024, 0.024, 0.32, 6).rotateX(Math.PI / 2 - 0.45).translate(x, y + 0.04, -0.08), y > 0.22 ? s : '#d6d8d0'))), ...[-0.14, 0.14].flatMap(z => [wheel(0.055, z, 0.1).rotateY(Math.PI / 2), wheel(0.055, z, -0.1).rotateY(Math.PI / 2)])],
  bomber: (c, s) => [paint(new THREE.CylinderGeometry(0.03, 0.055, 0.56, 8).rotateX(-Math.PI / 2).translate(0, 0.9, 0), mix(c, '#8b9196', 0.4)), box(0.86, 0.018, 0.14, 0, 0.91, 0.05, mix(c, '#8b9196', 0.25)), box(0.3, 0.015, 0.08, 0, 0.91, -0.25, c), box(0.015, 0.12, 0.09, 0, 0.97, -0.25, c), ...[-0.24, 0.24].flatMap(x => [paint(new THREE.CylinderGeometry(0.03, 0.03, 0.14, 7).rotateX(Math.PI / 2).translate(x, 0.9, 0.12), '#4a4e52'), box(0.16, 0.012, 0.01, x, 0.9, 0.2, '#22252a')]), ball(0.04, 0, 0.945, 0.14, '#bfe3f2')],
  frigate: (c, s) => ship(c, s, false), battleship: (c, s) => [hull('#6d757c', 0.72, 0.17), box(0.12, 0.12, 0.2, 0, 0.2, 0, '#9aa2a8'), box(0.08, 0.14, 0.08, 0, 0.32, 0.02, '#b7bdc2'), cyl(0.03, 0.035, 0.14, 7, 0, 0.3, -0.12, c), ...[0.22, -0.24].flatMap(z => [box(0.1, 0.05, 0.1, 0, 0.17, z, '#7f878d'), ...[-0.025, 0.025].map(x => paint(new THREE.CylinderGeometry(0.01, 0.01, 0.18, 5).rotateX(Math.PI / 2).translate(x, 0.18, z + Math.sign(z) * 0.1), '#3a3f44'))])],
};
function hull(color, l, w) { const s = new THREE.Shape(); s.moveTo(-w / 2, -l / 2); s.lineTo(w / 2, -l / 2); s.lineTo(w / 2, l * 0.2); s.lineTo(0, l / 2); s.lineTo(-w / 2, l * 0.2); return paint(new THREE.ExtrudeGeometry(s, { depth: 0.13, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, 0.13, 0), color); }
function ship(c, s, small) { return [hull('#7a5230', small ? 0.46 : 0.66, small ? 0.17 : 0.2), box(0.02, small ? 0.4 : 0.55, 0.02, 0, small ? 0.3 : 0.38, 0, '#5b3f26'), box(small ? 0.24 : 0.3, small ? 0.2 : 0.17, 0.015, 0, 0.34, 0.02, '#f3ead6'), ...(small ? [] : [box(0.22, 0.13, 0.015, 0, 0.53, 0.02, '#f3ead6'), box(0.02, 0.4, 0.02, 0, 0.3, -0.2, '#5b3f26'), box(0.22, 0.18, 0.015, 0, 0.36, -0.18, c)]), box(small ? 0.24 : 0.3, 0.03, 0.017, 0, 0.34, 0.022, c)]; }
const POLE = { settler: [-0.05, 0.6, -0.2], tank: [0.1, 0.5, -0.18], mbt: [0.1, 0.52, -0.18], mech: [0.08, 0.5, -0.18], rocket: [0.08, 0.55, 0.12], bomber: null, frigate: [0, 0.82, -0.2], battleship: [0, 0.56, -0.3], boat: [0, 0.62, 0] };
export const flagAt = kind => POLE[kind] === undefined ? [0, 0.72, -0.16] : POLE[kind];
export function unitGeometry(kind, nat, bare = false) { const f = bare ? null : flagAt(kind), parts = (kind === 'boat' ? ship(nat.color, nat.sub, true) : UNIT[kind](nat.color, nat.sub)); if (f) parts.push(pole(f[1], f[0], f[2])); return mergeGeometries(parts); }

// ---------- 도시: 시대와 인구에 따라 모습이 바뀐다 ----------
export function cityGeometry(c, nat, era) {
  const rng = makeRng(c.tile + 5), n = Math.min(15, 4 + Math.floor(c.pop * 0.7)), parts = [cyl(0.7, 0.74, 0.05, 6, 0, 0, 0, era >= 5 ? '#8d8a85' : '#b9a27a')], tall = 1 + Math.min(1, c.pop / 20);
  const house = (x, z, s, i) => {
    if (era === 0) parts.push(cyl(0, s * 0.75, s * 1.15, 6, x, 0.02 + s * 0.57, z, i % 3 ? '#b08a52' : '#96713f'));
    else if (era <= 2) parts.push(box(s, s * 0.8, s, x, 0.02 + s * 0.4, z, '#ead9b8'), paint(new THREE.ConeGeometry(s * 0.95, s * 0.6, 4).rotateY(Math.PI / 4).translate(x, 0.02 + s * 1.1, z), i % 3 ? '#b5673f' : nat.color));
    else if (era <= 4) parts.push(box(s, s * 1.2, s, x, 0.02 + s * 0.6, z, i % 2 ? '#e6dcc8' : '#cdb693'), paint(new THREE.ConeGeometry(s * 0.95, s * 1.05, 4).rotateY(Math.PI / 4).translate(x, 0.02 + s * 1.7, z), i % 3 ? '#8a4632' : nat.color));
    else if (era <= 6) { const h = s * (1.4 + rng.next() * 1.3) * tall; parts.push(box(s * 1.05, h, s * 1.05, x, 0.02 + h / 2, z, i % 3 ? '#a5674c' : '#b9ada0'), box(s * 1.1, 0.02, s * 1.1, x, 0.03 + h, z, i % 3 ? '#5a4d45' : nat.color)); if (i % 4 === 1) parts.push(cyl(0.018, 0.026, h + 0.2, 6, x + s * 0.3, h / 2 + 0.1, z, '#6b4a3c')); }
    else { const h = s * (1.6 + rng.next() * 3.2) * tall; parts.push(box(s, h, s, x, 0.02 + h / 2, z, i % 2 ? '#8fb4c9' : '#c9d3da'), box(s * 0.6, 0.03, s * 0.6, x, 0.035 + h, z, i % 3 ? '#e8edf0' : nat.color)); }
  };
  for (let i = 0; i < n; i++) { const inner = i < 5, a = i * 2.4 + 0.3, d = inner ? 0.27 : 0.53; house(Math.cos(a) * d, Math.sin(a) * d, rng.range(0.12, 0.17), i); }
  if (era === 0) parts.push(cyl(0, 0.17, 0.3, 6, 0, 0.17, 0, nat.color)); else if (era <= 4) parts.push(box(0.22, 0.32, 0.22, 0, 0.18, 0, '#f2e6cc'), paint(new THREE.ConeGeometry(0.21, 0.22, 4).rotateY(Math.PI / 4).translate(0, 0.45, 0), nat.color)); else parts.push(box(0.22, 0.42, 0.22, 0, 0.23, 0, '#e9e4d8'), cyl(0.09, 0.11, 0.09, 8, 0, 0.48, 0, nat.color));
  if (c.b.includes('walls') || c.b.includes('bunker')) for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + Math.PI / 6, m = a + Math.PI / 6, col = c.b.includes('bunker') ? '#77797a' : '#a99f8d'; parts.push(cyl(0.06, 0.07, 0.24, 6, Math.cos(a) * 0.72, 0.12, Math.sin(a) * 0.72, col), paint(new THREE.BoxGeometry(0.72, 0.15, 0.05).rotateY(-m + Math.PI / 2).translate(Math.cos(m) * 0.625, 0.08, Math.sin(m) * 0.625), col)); }
  if (c.capital) parts.push(ball(0.05, 0, era >= 5 ? 0.57 : 0.6, 0, '#f0c14b'));
  parts.push(pole(1.15)); return mergeGeometries(parts);
}
export { mergeGeometries };
