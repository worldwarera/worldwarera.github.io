// 전투 효과: 화살, 돌, 포탄, 로켓, 폭탄이 날아가고 불꽃과 연기가 인다. 무기가 움직이는 박자(rig.js)에 맞춰 나간다.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const along = g => g.rotateX(Math.PI / 2), cyl = (a, b, h, z = 0) => along(new THREE.CylinderGeometry(a, b, h, 5).translate(0, z, 0));
const GEO = { puff: new THREE.IcosahedronGeometry(0.1, 0), arrow: mergeGeometries([cyl(0.01, 0.01, 0.3), cyl(0, 0.026, 0.07, 0.17), cyl(0.03, 0.004, 0.05, -0.13)]), stone: new THREE.IcosahedronGeometry(0.075, 0), ball: new THREE.IcosahedronGeometry(0.045, 1), shell: mergeGeometries([cyl(0.03, 0.03, 0.1), cyl(0, 0.03, 0.06, 0.08)]), rocket: mergeGeometries([cyl(0.026, 0.026, 0.2), cyl(0, 0.026, 0.07, 0.13), cyl(0.026, 0.06, 0.05, -0.1)]), trace: cyl(0.012, 0.004, 0.3) };
const flat = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, toneMapped: false });
const MAT = { wood: flat('#5f4024'), stone: flat('#8b857b'), iron: flat('#2a2d31'), trace: flat('#ffe58a', 0.9), spark: flat('#fff1c4', 0.95), fire: flat('#ffab3d', 0.95), smoke: flat('#8d8880', 0.6), dust: flat('#b79f78', 0.7), splash: flat('#dff3fb', 0.75), gold: flat('#ffe58a', 0.9) };
// 무기: 모양, 색, 몇 발, 나가는 때(초), 날아가는 시간, 포물선 높이, 맞았을 때 효과, 발사 간격
const SHOT = {
  archer: ['arrow', 'wood', 3, 0.32, 0.42, 0.75, 'hit', 0.11], galley: ['arrow', 'wood', 4, 0.1, 0.42, 0.7, 'hit', 0.06], crossbow: ['arrow', 'wood', 3, 0.32, 0.26, 0.25, 'hit', 0.11], catapult: ['stone', 'stone', 1, 0.29, 0.8, 1.7, 'dust', 0],
  cannon: ['ball', 'iron', 1, 0.07, 0.38, 0.45, 'boom', 0], artillery: ['shell', 'iron', 1, 0.07, 0.6, 1.5, 'big', 0], rocket: ['rocket', 'iron', 3, 0.06, 0.7, 1.4, 'boom', 0.12], frigate: ['ball', 'iron', 4, 0.06, 0.4, 0.4, 'boom', 0.07], battleship: ['shell', 'iron', 4, 0.06, 0.6, 1.1, 'big', 0.04], bomber: ['shell', 'iron', 3, 0.85, 0.35, 0, 'big', 0.14],
  musketeer: ['trace', 'trace', 3, 0.07, 0.1, 0, 'hit', 0.11], rifleman: ['trace', 'trace', 3, 0.07, 0.09, 0, 'hit', 0.11], infantry: ['trace', 'trace', 6, 0.07, 0.08, 0, 'hit', 0.07], mech: ['trace', 'trace', 7, 0.05, 0.08, 0, 'hit', 0.06], tank: ['shell', 'iron', 1, 0.07, 0.14, 0.03, 'boom', 0], mbt: ['shell', 'iron', 1, 0.07, 0.11, 0.02, 'boom', 0],
};
const BY_KIND = { 1: SHOT.archer, 2: SHOT.artillery, 3: SHOT.rifleman };

const GUNS = ['musketeer', 'rifleman', 'infantry', 'mech'];
export function createEffects(hear = () => {}) { // hear(소리, x, z, 몇 초 뒤)
  let list = []; const FULL = 160, spread = r => (Math.random() - 0.5) * r;
  const add = (root, geo, mat, o) => { if (list.length >= FULL) return; const m = new THREE.Mesh(GEO[geo], MAT[mat]); m.visible = false; root.add(m); list.push({ m, t: 0, wait: 0, life: 0.4, arc: 0, size: 1, ...o }); };
  const puff = (root, mat, x, y, z, size, life, wait = 0, rise = 0.25) => add(root, 'puff', mat, { a: [x, y, z], b: [x + spread(0.25 * size), y + rise, z + spread(0.25 * size)], life, wait, size, puff: true });
  function boom(root, x, y, z, k = 1) { hear('explosion', x, z); puff(root, 'spark', x, y, z, 1.7 * k, 0.16); puff(root, 'fire', x, y, z, 2.6 * k, 0.34, 0.03); for (let i = 0; i < 4; i++) puff(root, 'smoke', x + spread(0.4 * k), y + 0.05, z + spread(0.4 * k), (1.5 + Math.random()) * k, 0.9, 0.12 + i * 0.05, 0.55); }
  function impact(root, what, [x, y, z], water) {
    if (water && what !== 'hit') { for (let i = 0; i < 4; i++) puff(root, 'splash', x + spread(0.35), 0.05, z + spread(0.35), 1.6, 0.5, i * 0.03, 0.6); if (what === 'dust') return; }
    if (what === 'hit' || what === 'dust') hear('hit', x, z);
    if (what === 'hit') puff(root, 'spark', x, y, z, 0.7, 0.14); else if (what === 'dust') for (let i = 0; i < 5; i++) puff(root, 'dust', x + spread(0.4), y - 0.12, z + spread(0.4), 1.3 + Math.random(), 0.6, i * 0.03, 0.3); else boom(root, x, y, z, what === 'big' ? 1.35 : 1);
  }
  return {
    geometries: Object.values(GEO), boom,
    exhaust(root, x, y, z, k, wide) { for (let i = 0; i < k; i++) { const a = Math.random() * 6.3, r = wide ? 0.5 + Math.random() * 0.9 : 0.12; add(root, 'puff', i % 3 ? 'smoke' : 'fire', { a: [x, y, z], b: [x + Math.cos(a) * r, y + (wide ? 0.15 : -0.25), z + Math.sin(a) * r], life: wide ? 1.3 : 0.7, size: wide ? 2.6 : 1.5, puff: true }); } }, // 로켓이 뿜는 불과 연기
    clear() { list = []; },
    // from, to: 쏜 자리와 맞는 자리. 근접 무기는 맞붙은 자리에서 불꽃만 튄다
    attack(root, unit, kind, from, to, water) {
      const dx = to.x - from.x, dz = to.z - from.z, l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
      if (kind === 5) { for (let i = 0; i < 3; i++) add(root, 'puff', 'gold', { a: [from.x, from.y + 0.7, from.z], b: [to.x + spread(0.4), to.y + 0.3, to.z + spread(0.4)], life: 0.8, wait: 0.25 + i * 0.12, arc: 0.5, size: 0.55 }); return; }
      const s = SHOT[unit] ?? (unit === 'city' || unit === 'far' ? BY_KIND[kind] : null);
      if (!s) { for (let i = 0; i < 3; i += 2) { hear('swing', from.x, from.z, 0.12 + i * 0.13); hear('hit', to.x, to.z, 0.24 + i * 0.13); } for (let i = 0; i < 3; i++) { const k = 0.62 + spread(0.12); puff(root, 'spark', from.x + dx * k + spread(0.5), from.y + 0.42 + spread(0.15), from.z + dz * k + spread(0.5), 0.75, 0.16, 0.24 + i * 0.13, 0.03); } return; }
      const [geo, mat, n, wait, life, arc, hit, gap] = s, air = unit === 'bomber', h = unit === 'city' || unit === 'far' ? 0 : geo === 'stone' ? 0.6 : unit === 'rocket' ? 0.55 : 0.42;
      const shots = GUNS.includes(unit) || kind === 3 && !SHOT[unit] ? 'gun' : geo === 'arrow' || geo === 'stone' ? 'swing' : air ? '' : 'cannon'; if (shots) for (let i = 0; i < Math.min(n, 4); i++) hear(shots, from.x, from.z, wait + i * gap);
      for (let i = 0; i < n; i++) { const side = n > 1 ? (i % 3 - 1) * 0.26 : 0, bx = to.x + spread(0.3), bz = to.z + spread(0.3); add(root, geo, mat, { a: air ? [bx - ux * 0.25, to.y + 1.4, bz - uz * 0.25] : [from.x + ux * 0.4 + uz * side, from.y + h, from.z + uz * 0.4 - ux * side], b: [bx, to.y, bz], wait: wait + i * gap, life, arc, hit, water, spin: geo === 'stone', trail: geo === 'rocket' }); }
    },
    move(root, dt) {
      const live = []; for (const s of list) {
        if (s.wait > 0) { s.wait -= dt; live.push(s); continue; } s.m.visible = true; const old = s.t; s.t += dt / s.life; if (s.t >= 1) { root.remove(s.m); s.done = true; continue; } live.push(s);
        const at = k => [s.a[0] + (s.b[0] - s.a[0]) * k, s.a[1] + (s.b[1] - s.a[1]) * k + Math.sin(k * Math.PI) * s.arc, s.a[2] + (s.b[2] - s.a[2]) * k], p = at(s.t); s.m.position.set(...p);
        if (s.puff) s.m.scale.setScalar(s.size * Math.sin(Math.min(1, s.t * 0.95 + 0.2) * Math.PI) + 0.01); else if (s.spin) s.m.rotation.set(s.t * 9, s.t * 5, 0); else { s.m.scale.setScalar(s.size); if (s.hit) s.m.lookAt(...at(Math.min(1.02, s.t + 0.03))); }
        if (s.trail && (old * 12 | 0) !== (s.t * 12 | 0)) s.smoke = p;
      }
      const ended = list.filter(s => s.done && s.hit), smoky = list.filter(s => s.smoke); list = live; for (const s of ended) impact(root, s.hit, s.b, s.water); for (const s of smoky) { puff(root, 'smoke', ...s.smoke, 0.8, 0.5, 0, 0.1); s.smoke = null; }
    },
  };
}
