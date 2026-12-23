// 모형을 만드는 기본 도형. 작은 도형을 색칠해 합쳐서 쓴다(유닛은 units.js, 건물은 buildings.js).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 무늬: 색을 보고 재료를 정한다. 0 민무늬, 1 벽돌, 2 돌, 3 나무판, 4 기와, 5 유리창. 실제 무늬는 view.js의 셰이더가 그린다
const texOf = c => { const h = {}; c.getHSL(h, THREE.SRGBColorSpace); const deg = h.h * 360; if (deg > 185 && deg < 215 && h.l > 0.6 && h.s > 0.3) return 5; if (h.s < 0.22 && h.l > 0.3 && h.l < 0.96) return 2; if (deg > 22 && deg < 58 && h.l > 0.68 && h.l < 0.96) return 2; if (deg <= 20 && h.s > 0.25 && h.s < 0.65 && h.l > 0.28 && h.l < 0.62) return 1; return deg > 20 && deg < 48 && h.l > 0.18 && h.l <= 0.68 && h.s < 0.7 ? 3 : 0; };
function skin(g, tex) { // 면이 바라보는 쪽에 맞춰 무늬 좌표를 붙인다
  const p = g.attributes.position.array, n = p.length / 3, uv = new Float32Array(n * 2);
  for (let i = 0; i < p.length; i += 9) {
    const ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2], bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2], nx = Math.abs(ay * bz - az * by), ny = Math.abs(az * bx - ax * bz), nz = Math.abs(ax * by - ay * bx), top = ny > nx * 1.6 && ny > nz * 1.6;
    for (let k = 0; k < 3; k++) { const q = i + k * 3, o = (i / 3 + k) * 2; uv[o] = nx > nz && !top ? p[q + 2] : p[q]; uv[o + 1] = top ? p[q + 2] : p[q + 1]; }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('aTex', new THREE.BufferAttribute(new Float32Array(n).fill(tex), 1)); return g;
}
const paint = (g, color, tex) => { g = g.index ? g.toNonIndexed() : g; const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return skin(g, tex ?? texOf(c)); };
const box = (w, h, d, x, y, z, c) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
const cyl = (a, b, h, s, x, y, z, c) => paint(new THREE.CylinderGeometry(a, b, h, s).translate(x, y, z), c);
const ball = (r, x, y, z, c, sy = 1) => paint(new THREE.IcosahedronGeometry(r, 0).scale(1, sy, 1).translate(x, y, z), c);
const pole = (h, x = 0, z = 0) => cyl(0.014, 0.014, h, 5, x, h / 2, z, '#5a4634');
const wheel = (r, x, z, c = '#33291f', w = 0.03) => paint(new THREE.CylinderGeometry(r, r, w, 9).rotateX(Math.PI / 2).translate(x, r, z), c);
const rod = (l, r, x, y, z, tilt, c) => paint(new THREE.CylinderGeometry(r, r, l, 6).rotateZ(-Math.PI / 2 + tilt).translate(x, y, z), c);

// 두 점을 잇는 막대. bar는 둥근 막대(굵기 ra → rb), beam은 네모 막대(가로 w, 두께 h)
const UP = new THREE.Vector3(0, 1, 0), between = (g, a, b) => { const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), l = d.length(); return g(l).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize())).translate(...A.addScaledVector(d, 0.5)); };
const bar = (a, b, ra, rb, c, s = 6) => paint(between(l => new THREE.CylinderGeometry(rb, ra, l, s), a, b), c);
const beam = (a, b, w, h, c) => paint(between(l => new THREE.BoxGeometry(w, l, h), a, b), c);
const orb = (r, x, y, z, c, sx = 1, sy = 1, sz = 1, detail = 1) => paint(new THREE.IcosahedronGeometry(r, detail).scale(sx, sy, sz).translate(x, y, z), c);
const mix = (a, b, t) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();

export { mergeGeometries, paint, skin, box, cyl, ball, pole, wheel, rod, bar, beam, orb, mix };
