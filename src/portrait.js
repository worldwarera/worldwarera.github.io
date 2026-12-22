// 유닛 초상화: 3D 모형을 작은 그림으로 한 번만 찍어 화면 단추에 쓴다.
import * as THREE from 'three';
import { unitGeometry } from './units.js';
const W = 112, H = 84, cache = new Map(); let r, scene, cam, mat;
function setup() {
  r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }); r.setSize(W, H, false); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.2;
  scene = new THREE.Scene(); scene.add(new THREE.HemisphereLight('#e6f0ff', '#7a6a50', 1.9)); const s = new THREE.DirectionalLight('#fff0d2', 3); s.position.set(2, 4, 3); scene.add(s);
  cam = new THREE.PerspectiveCamera(26, W / H, 0.1, 20); mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
}
export function portrait(kind, nation) {
  const key = kind + nation.color + nation.sub; if (cache.has(key)) return cache.get(key); let url = '';
  try {
    if (!r) setup(); const g = unitGeometry(kind, nation, true), m = new THREE.Mesh(g, mat); g.computeBoundingSphere(); const c = g.boundingSphere.center, d = g.boundingSphere.radius * 4.1;
    cam.position.set(c.x + d * 0.55, c.y + d * 0.42, c.z + d * 0.72); cam.lookAt(c.x, c.y - 0.02, c.z); scene.add(m); r.render(scene, cam); scene.remove(m); g.dispose(); url = r.domElement.toDataURL();
  } catch { /* 그림 없이 이름만 보인다 */ }
  cache.set(key, url); return url;
}
