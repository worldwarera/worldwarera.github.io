// 모형을 만드는 기본 도형. 작은 도형을 색칠해 합쳐서 쓴다(유닛은 units.js, 건물은 buildings.js).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const paint = (g, color) => { g = g.index ? g.toNonIndexed() : g; const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g; };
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

export { mergeGeometries, paint, box, cyl, ball, pole, wheel, rod, bar, beam, orb, mix };
