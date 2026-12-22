// 3D 화면. 게임 상태를 읽기만 하고 바꾸지 않는다.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { center, cornerOffset, neighbor, tileAt, SQ3 } from './hex.js';
import { T, RESOURCES, isWater, edgeKey } from './mapgen.js';
import { noise2, makeRng } from './rng.js';
import { flagCanvas } from './flags.js';

const COL = { [T.OCEAN]: '#27506b', [T.COAST]: '#c9b98a', [T.LAKE]: '#8fa27a', [T.GRASS]: '#6fa544', [T.PLAINS]: '#b5ab52', [T.DESERT]: '#e0c587', [T.TUNDRA]: '#a3a288', [T.SNOW]: '#eef3f6' };
const POLES = { scout: [-0.13, 0.6, 0], warrior: [0, 0.7, -0.16], settler: [-0.05, 0.6, -0.1] };
const FOG_COLOR = '#1b2733';
const SUB = 4;

export function createView(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(FOG_COLOR);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 300);
  scene.add(new THREE.HemisphereLight('#dcecff', '#8a7a5c', 1.5));
  const sun = new THREE.DirectionalLight('#fff0d2', 2.9);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);

  const U = { uFog: { value: null }, uGrid: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 }, uLines: { value: 1 }, uFogColor: { value: new THREE.Color(FOG_COLOR) } };
  const cam = { x: 0, z: 0, dist: 17, yaw: 0, tx: 0, tz: 0, tdist: 17, tyaw: 0 };
  let G, me, root, fogTex, fogNow, heights, unitViews = new Map(), selectRing, hoverRing, pathLine, disposables = [], flagMats, borderMats, flags, cityGroup, cityRev, knownRev, propMat, propAt, cleared;

  // 모든 재질에 같은 안개 처리를 넣는다: 픽셀의 월드 좌표 → 육각 타일 → 시야 값
  function fogged(material, { grid = false, water = false } = {}) {
    material.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec4 wP = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wP = instanceMatrix * wP;
          #endif
          vW = (modelMatrix * wP).xyz;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
          varying vec3 vW; uniform sampler2D uFog; uniform vec2 uGrid; uniform float uTime; uniform float uLines; uniform vec3 uFogColor;
          vec3 hexInfo(vec2 p){ // xy = 열, 행 / z = 변까지 거리
            vec2 f = vec2(p.x/1.7320508 - p.y/3.0, p.y*2.0/3.0); vec3 c = vec3(f.x, -f.x-f.y, f.y), r = floor(c+0.5), d = abs(r-c);
            if(d.x>d.y&&d.x>d.z) r.x=-r.y-r.z; else if(d.y<=d.z) r.z=-r.x-r.y;
            float row=r.z, col=r.x+(row-mod(row,2.0))*0.5;
            vec2 o = abs(p-vec2(1.7320508*(r.x+row*0.5),1.5*row));
            return vec3(col,row,0.8660254-max(o.x,o.x*0.5+o.y*0.8660254)); }`)
        .replace('#include <opaque_fragment>', `
          ${water ? `float w1=sin(vW.x*4.6+uTime*0.9+sin(vW.z*1.7+uTime*0.6)*1.3), w2=sin(vW.z*7.0-uTime*0.8+sin(vW.x*1.3)*1.6);
            outgoingLight += vec3(0.03,0.05,0.055)*smoothstep(1.3,1.98,w1+w2);` : ''}
          #include <opaque_fragment>
          vec3 hx = hexInfo(vW.xz); float seen = 0.0;
          if(hx.x>=0.0&&hx.y>=0.0&&hx.x<uGrid.x&&hx.y<uGrid.y) seen = texelFetch(uFog, ivec2(hx.xy+0.5), 0).r;
          float lineK = smoothstep(0.035,0.0,hx.z)*uLines;
          ${grid ? 'gl_FragColor.rgb *= 1.0-0.30*lineK;' : ''}
          float explored = clamp(seen*2.0,0.0,1.0), visible = clamp(seen*2.0-1.0,0.0,1.0);
          vec3 dim = mix(vec3(dot(gl_FragColor.rgb,vec3(0.3,0.59,0.11))), gl_FragColor.rgb, 0.45)*0.42;
          gl_FragColor.rgb = mix(dim, gl_FragColor.rgb, visible);
          ${grid || water ? 'gl_FragColor.rgb = mix(uFogColor*(1.0+0.35*lineK), gl_FragColor.rgb, explored); gl_FragColor.a = mix(1.0, gl_FragColor.a, explored);' : 'if(explored<0.5) discard;'}`);
    };
    material.customProgramCacheKey = () => 'fog' + grid + water;
    disposables.push(material);
    return material;
  }
  const lambert = (opts, f) => fogged(new THREE.MeshLambertMaterial({ flatShading: true, ...opts }), f);

  // ---------- 지형 ----------
  function buildTerrain() {
    const { map } = G, n = map.w * map.h, base = new Float32Array(n);
    for (let i = 0; i < n; i++) base[i] = map.terrain[i] === T.OCEAN ? -0.9 : map.terrain[i] === T.COAST ? -0.42 : map.terrain[i] === T.LAKE ? -0.3 : [0.2, 0.42, 0.62][map.relief[i]];
    const cornerH = (id, k) => { // 꼭짓점 높이 = 맞닿은 타일 셋의 평균이라 이웃 타일과 틈이 없다
      let s = base[id], c = 1, wet = 0;
      const a = neighbor(map, id, (k + 5) % 6), b = neighbor(map, id, k % 6);
      if (a >= 0) { s += base[a]; c++; if (map.rivers.has(edgeKey(id, a))) wet = 1; }
      if (b >= 0) { s += base[b]; c++; if (map.rivers.has(edgeKey(id, b))) wet = 1; }
      if (a >= 0 && b >= 0 && map.rivers.has(edgeKey(a, b))) wet = 1;
      return s / c - wet * 0.07;
    };
    heights = { base, cornerH };
    const pos = [], col = [], c0 = new THREE.Color(), c1 = new THREE.Color(), rock = new THREE.Color('#857b70'), snow = new THREE.Color('#f4f7fa'), seabed = new THREE.Color('#2f6f86');
    const colors = Object.fromEntries(Object.entries(COL).map(([k, v]) => [k, new THREE.Color(v)]));
    for (let id = 0; id < n; id++) {
      const o = center(map, id), t = map.terrain[id], rel = map.relief[id], ch = [0, 1, 2, 3, 4, 5].map(k => cornerH(id, k));
      const vert = (k, i, j) => { // 중심에서 꼭짓점 k로 i칸, k+1로 j칸
        const a = i / SUB, b = j / SUB, e = a + b, p = cornerOffset(k), q = cornerOffset(k + 1), x = o.x + p.x * a + q.x * b, z = o.z + p.z * a + q.z * b;
        const edge = e ? (ch[k] * a + ch[(k + 1) % 6] * b) / e : 0, s = THREE.MathUtils.smoothstep(e, 0.4, 1);
        let y = base[id] * (1 - s) + edge * s;
        const inner = 1 - e;
        if (rel === 2) y += Math.pow(inner, 0.85) * (0.75 + noise2(map.seed, x * 2.6, z * 2.6) * 0.95);
        else if (rel === 1) y += Math.sin(Math.min(1, inner * 1.5) * Math.PI / 2) * (0.04 + noise2(map.seed + 5, x * 1.9, z * 1.9) * 0.42);
        else if (t > T.LAKE) y += inner * noise2(map.seed + 9, x * 2, z * 2) * 0.05;
        return [x, y, z, e];
      };
      const tri = (A, B, C) => {
        const x = (A[0] + B[0] + C[0]) / 3, y = (A[1] + B[1] + C[1]) / 3, z = (A[2] + B[2] + C[2]) / 3;
        c0.copy(colors[t]);
        if (t <= T.LAKE) c0.lerp(seabed, THREE.MathUtils.clamp(-y * 2, 0, 1)); else if (y < 0.05) c0.lerp(colors[T.COAST], 0.7);
        if (rel === 2) { c0.lerp(rock, THREE.MathUtils.smoothstep(y, 0.5, 0.8)); c0.lerp(snow, THREE.MathUtils.smoothstep(y, t >= T.TUNDRA ? 0.8 : 1.2, t >= T.TUNDRA ? 1 : 1.4)); }
        else if (rel === 1) c0.lerp(rock, THREE.MathUtils.smoothstep(y, 0.4, 1.1) * 0.55);
        c1.copy(c0).multiplyScalar(0.9 + noise2(map.seed + 3, x * 3.1, z * 3.1) * 0.2);
        for (const v of [A, C, B]) { pos.push(v[0], v[1], v[2]); col.push(c1.r, c1.g, c1.b); }
      };
      for (let k = 0; k < 6; k++) for (let i = 0; i < SUB; i++) for (let j = 0; i + j < SUB; j++) {
        tri(vert(k, i, j), vert(k, i + 1, j), vert(k, i, j + 1));
        if (i + j < SUB - 1) tri(vert(k, i + 1, j), vert(k, i + 1, j + 1), vert(k, i, j + 1));
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
    const m = new THREE.Mesh(g, lambert({ vertexColors: true }, { grid: true })); m.receiveShadow = m.castShadow = true; root.add(m);
    const W = map.w * SQ3 + 60, H = map.h * 1.5 + 60, wg = new THREE.PlaneGeometry(W, H).rotateX(-Math.PI / 2).translate(map.w * SQ3 / 2, 0, map.h * 0.75);
    const water = new THREE.Mesh(wg, fogged(new THREE.MeshLambertMaterial({ color: '#2b86ad', transparent: true, opacity: 0.72 }), { water: true, grid: true })); water.receiveShadow = true; root.add(water);
  }
  function groundY(id) { // 타일 가운데의 높이
    const { map } = G, o = center(map, id), rel = map.relief[id];
    if (isWater(map, id)) return 0;
    return heights.base[id] + (rel === 1 ? 0.04 + noise2(map.seed + 5, o.x * 1.9, o.z * 1.9) * 0.42 : rel === 0 ? noise2(map.seed + 9, o.x * 2, o.z * 2) * 0.05 : 1.1);
  }
  function groundAt(id, dx, dz) { // 가운데에서 조금 벗어난 곳의 대략적인 높이(소품용)
    const { map } = G, o = center(map, id), x = o.x + dx, z = o.z + dz, e = Math.min(1, Math.hypot(dx, dz) / 0.92), rel = map.relief[id];
    let edge = 0, sum = 0;
    for (let k = 0; k < 6; k++) { const c = cornerOffset(k), w = Math.max(0, c.x * dx + c.z * dz) ** 4 + 1e-6; edge += heights.cornerH(id, k) * w; sum += w; }
    const s = THREE.MathUtils.smoothstep(e, 0.4, 1), y = heights.base[id] * (1 - s) + edge / sum * s, inner = 1 - e;
    return y + (rel === 1 ? Math.sin(Math.min(1, inner * 1.5) * Math.PI / 2) * (0.04 + noise2(map.seed + 5, x * 1.9, z * 1.9) * 0.42) : inner * 0.02);
  }
  function buildRivers() {
    const { map } = G, pos = [], w = 0.085, lift = 0.022;
    const dot = (x, y, z) => { for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3, b = a + Math.PI / 3; pos.push(x, y, z, x + Math.cos(b) * w, y, z + Math.sin(b) * w, x + Math.cos(a) * w, y, z + Math.sin(a) * w); } };
    for (const e of map.rivers) {
      const [a, b] = e.split(',').map(Number); let k = 0; while (neighbor(map, a, k) !== b) k++;
      const o = center(map, a), p = cornerOffset(k), q = cornerOffset(k + 1), ya = heights.cornerH(a, k) + lift, yb = heights.cornerH(a, (k + 1) % 6) + lift;
      const A = [o.x + p.x, ya, o.z + p.z], B = [o.x + q.x, yb, o.z + q.z], dx = B[0] - A[0], dz = B[2] - A[2], l = Math.hypot(dx, dz), nx = -dz / l * w, nz = dx / l * w;
      const v = (P, s) => [P[0] + nx * s, P[1], P[2] + nz * s];
      pos.push(...v(A, 1), ...v(B, 1), ...v(A, -1), ...v(B, 1), ...v(B, -1), ...v(A, -1)); dot(...A); dot(...B);
    }
    if (!pos.length) return;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
    const m = new THREE.Mesh(g, fogged(new THREE.MeshLambertMaterial({ color: '#3f9cc4', side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))); m.receiveShadow = true; root.add(m);
  }

  // ---------- 소품 ----------
  const paint = (g, color) => { g = g.index ? g.toNonIndexed() : g; const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g; };
  const box = (w, h, d, x, y, z, c) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
  const cyl = (a, b, h, s, x, y, z, c) => paint(new THREE.CylinderGeometry(a, b, h, s).translate(x, y, z), c);
  const ball = (r, x, y, z, c, sy = 1) => paint(new THREE.IcosahedronGeometry(r, 0).scale(1, sy, 1).translate(x, y, z), c);
  const animal = (body, head, extra = []) => mergeGeometries([box(0.2, 0.1, 0.09, 0, 0.13, 0, body), box(0.07, 0.08, 0.07, 0.13, 0.19, 0, head), ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, b]) => box(0.025, 0.09, 0.025, a * 0.075, 0.045, b * 0.03, body)), ...extra]);
  const MODELS = {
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
    gem: () => mergeGeometries([[0, 0.3, 0, '#5ad1e8'], [0.1, 0.2, 0.06, '#8a6cf0'], [-0.09, 0.22, 0.05, '#43b7d8']].map(([x, h, z, c]) => cyl(0, 0.05, h, 5, x, h / 2, z, c))),
  };
  function buildProps() {
    const { map } = G, rng = makeRng(map.seed + 77), lists = {}, tiles = {};
    const put = (id, key, x, y, z, s, r) => { (tiles[key] ??= []).push(id); (lists[key] ??= []).push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r), new THREE.Vector3(s, s, s))); };
    for (let id = 0; id < map.terrain.length; id++) {
      const o = center(map, id), res = RESOURCES[map.resource[id]], shown = res && res.era === 0;
      if (map.feature[id]) for (let i = 0; i < 9; i++) {
        const a = i * 2.4 + rng.next(), d = Math.sqrt((i + 0.6) / 9) * 0.74; if (d < 0.38 || (shown && Math.sin(a) > 0.2 && d < 0.6)) continue; // 가운데는 유닛 자리
        const dx = Math.cos(a) * d, dz = Math.sin(a) * d; put(id, map.feature[id] === 2 ? 'palm' : 'pine', o.x + dx, groundAt(id, dx, dz) - 0.02, o.z + dz, rng.range(0.8, 1.25), rng.next() * 6);
      }
      if (shown) { const dx = isWater(map, id) ? 0 : 0.1, dz = isWater(map, id) ? 0 : 0.48; put(id, res.key, o.x + dx, isWater(map, id) ? 0 : groundAt(id, dx, dz), o.z + dz, 1, rng.range(-0.5, 0.5)); }
    }
    propAt = new Map(); cleared = new Set();
    for (const key in lists) {
      const g = MODELS[key](), m = new THREE.InstancedMesh(g, propMat, lists[key].length); lists[key].forEach((x, i) => { m.setMatrixAt(i, x); const id = tiles[key][i]; if (!propAt.has(id)) propAt.set(id, []); propAt.get(id).push([m, i]); });
      m.castShadow = m.receiveShadow = true; m.frustumCulled = false; root.add(m);
    }
  }
  const pole = h => cyl(0.014, 0.014, h, 5, 0, h / 2, 0, '#5a4634');
  // 깃발은 국가별 도안을 그대로 그린 천. 항상 보는 쪽을 향한다.
  function makeFlag(owner, width, top) {
    const g = new THREE.PlaneGeometry(width, width * 2 / 3, 8, 1).translate(width / 2, 0, 0), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) / width * 6) * width * 0.05);
    const m = new THREE.Mesh(g, flagMats[owner]); m.position.y = top - width / 3; flags.add(m); return m;
  }
  function buildFlagMaterials() {
    flagMats = G.nations.map(n => { const t = new THREE.CanvasTexture(flagCanvas(n)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return fogged(new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide, toneMapped: false })); });
  }
  function hideProps(tile) { // 도시가 들어선 칸의 나무와 자원 모형을 치운다
    if (cleared.has(tile)) return; cleared.add(tile); const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const [m, i] of propAt.get(tile) ?? []) { m.setMatrixAt(i, zero); m.instanceMatrix.needsUpdate = true; }
  }
  function buildCities() {
    if (cityGroup) { cityGroup.traverse(o => { flags.delete(o); o.geometry?.dispose(); }); root.remove(cityGroup); }
    cityGroup = new THREE.Group(); root.add(cityGroup); cityRev = G.cityRev; knownRev = G.knownRev[me];
    for (const c of G.cities) {
      if (!G.known[me].has(c.id)) continue; hideProps(c.tile);
      const nat = G.nations[c.owner], parts = [], o = center(G.map, c.tile), rng = makeRng(c.tile + 5), n = c.capital ? 9 : 6, big = c.capital ? 1 : 0.8;
      parts.push(cyl(0.6, 0.64, 0.05, 6, 0, 0.0, 0, '#b9a27a'));
      for (let i = 0; i < n; i++) {
        const a = i * Math.PI * 2 / n + 0.2, d = 0.42, s = rng.range(0.12, 0.17), x = Math.cos(a) * d, z = Math.sin(a) * d;
        parts.push(box(s, s * 0.8, s, x, 0.02 + s * 0.4, z, '#ead9b8'), paint(new THREE.ConeGeometry(s * 0.95, s * 0.75, 4).rotateY(Math.PI / 4).translate(x, 0.02 + s * 1.17, z), i % 3 ? '#b5673f' : nat.color));
      }
      parts.push(box(0.26 * big, 0.24 * big, 0.26 * big, 0, 0.02 + 0.12 * big, 0, '#f2e6cc'), paint(new THREE.ConeGeometry(0.25 * big, 0.2 * big, 4).rotateY(Math.PI / 4).translate(0, 0.02 + 0.34 * big, 0), nat.color), pole(1.05));
      const m = new THREE.Mesh(mergeGeometries(parts), propMat); m.position.set(o.x, groundY(c.tile), o.z); m.castShadow = m.receiveShadow = true; m.add(makeFlag(c.owner, 0.46, 1.04)); cityGroup.add(m);
    }
    G.nations.forEach((nat, i) => { const t = G.cities.filter(c => c.owner === i && G.known[me].has(c.id)).flatMap(c => c.territory); if (t.length) buildBorder(t, nat.color); });
  }
  function buildBorder(tiles, color) { // 영토 바깥 변에만 띠를 두른다
    const { map } = G, set = new Set(tiles), pos = [];
    for (const id of tiles) for (let k = 0; k < 6; k++) {
      if (set.has(neighbor(map, id, k))) continue;
      const o = center(map, id), p = cornerOffset(k), q = cornerOffset(k + 1), ya = Math.max(0, heights.cornerH(id, k)) + 0.05, yb = Math.max(0, heights.cornerH(id, (k + 1) % 6)) + 0.05, v = (c, y, s) => [o.x + c.x * s, y, o.z + c.z * s];
      const A = v(p, ya, 0.99), B = v(q, yb, 0.99), C = v(p, ya, 0.89), D = v(q, yb, 0.89); pos.push(...A, ...B, ...C, ...B, ...D, ...C);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
    const mat = borderMats[color] ??= fogged(new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); cityGroup.add(new THREE.Mesh(g, mat));
  }
  function unitGeometry(kind, nat) {
    const man = (x, z) => [cyl(0.05, 0.075, 0.2, 6, x, 0.14, z, nat.color), ball(0.05, x, 0.29, z, '#e8b98c'), box(0.03, 0.06, 0.03, x - 0.025, 0.03, z, '#4a3a2c'), box(0.03, 0.06, 0.03, x + 0.025, 0.03, z, '#4a3a2c')];
    if (kind === 'scout') return mergeGeometries([...man(0, 0), cyl(0.012, 0.012, 0.42, 4, 0.1, 0.21, 0, '#6b4a2e'), cyl(0.03, 0.09, 0.05, 6, 0, 0.34, 0, '#4d6b3a'), pole(0.6).translate(-0.13, 0, 0)]);
    const squad = [[0, 0.1], [-0.18, -0.06], [0.18, -0.06]].flatMap(([x, z]) => [...man(x, z), cyl(0.01, 0.01, 0.44, 4, x + 0.085, 0.22, z, '#6b4a2e'), cyl(0, 0.022, 0.06, 4, x + 0.085, 0.46, z, '#cfd6db'), paint(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 8).rotateX(Math.PI / 2).translate(x - 0.05, 0.16, z + 0.075), nat.sub)]);
    if (kind === 'settler') return mergeGeometries([...man(-0.14, 0.08), ...man(0.02, 0.14), box(0.26, 0.09, 0.17, 0.12, 0.13, -0.08, '#8a5f3a'), paint(new THREE.CylinderGeometry(0.095, 0.095, 0.24, 7, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateY(Math.PI / 2).translate(0.12, 0.17, -0.08), '#efe5cf'), ...[[0.03, 0.02], [0.21, 0.02], [0.03, -0.18], [0.21, -0.18]].map(([x, z]) => paint(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 8).rotateX(Math.PI / 2).translate(x, 0.06, z), '#4a3422')), pole(0.6).translate(-0.05, 0, -0.1)]);
    return mergeGeometries([...squad, pole(0.7).translate(0, 0, -0.16)]);
  }
  function ring(color, inner, outer, opacity) {
    const m = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 6, 1, Math.PI / 6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, side: THREE.DoubleSide }));
    m.renderOrder = 5; m.visible = false; return m;
  }

  function load(game, player) {
    if (root) { scene.remove(root); root.traverse(o => o.geometry?.dispose()); disposables.forEach(m => { m.map?.dispose(); m.dispose(); }); fogTex.dispose(); }
    disposables = []; unitViews = new Map(); G = game; me = player; root = new THREE.Group(); scene.add(root);
    const { map } = G; fogNow = new Float32Array(map.w * map.h);
    fogTex = new THREE.DataTexture(fogNow, map.w, map.h, THREE.RedFormat, THREE.FloatType); fogTex.needsUpdate = true;
    U.uFog.value = fogTex; U.uGrid.value.set(map.w, map.h);
    borderMats = {}; flags = new Set(); cityGroup = null; propMat = lambert({ vertexColors: true });
    buildFlagMaterials(); buildTerrain(); buildRivers(); buildProps(); buildCities();
    selectRing = ring('#fff4c2', 0.84, 0.95, 0.95); hoverRing = ring('#ffffff', 0.9, 0.97, 0.55);
    pathLine = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: '#fff4c2', size: 7, sizeAttenuation: false, depthTest: false, transparent: true })); pathLine.renderOrder = 5; pathLine.frustumCulled = false;
    root.add(selectRing, hoverRing, pathLine);
    const home = center(map, G.map.starts[me]);
    Object.assign(cam, { x: home.x, z: home.z, tx: home.x, tz: home.z, dist: 26, tdist: 15, yaw: 0, tyaw: 0 });
  }

  const v3 = new THREE.Vector3(), ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const unitAt = id => unitViews.get(id)?.position;
  function pick(px, py) { // 화면 좌표 → 타일. 타일 높이를 반영해 몇 번 다시 맞춘다
    ndc.set(px / innerWidth * 2 - 1, 1 - py / innerHeight * 2); ray.setFromCamera(ndc, camera);
    const { origin: o, direction: d } = ray.ray; if (d.y >= -0.01) return -1;
    let y = 0.2, id = -1;
    for (let i = 0; i < 3; i++) { const t = (y - o.y) / d.y; id = tileAt(G.map, o.x + d.x * t, o.z + d.z * t); if (id < 0) return -1; y = G.fog[me][id] ? Math.min(0.7, groundY(id)) : 0; }
    return id;
  }
  function project(x, y, z) { v3.set(x, y, z).project(camera); return v3.z > 1 ? null : { x: (v3.x + 1) / 2 * innerWidth, y: (1 - v3.y) / 2 * innerHeight }; }
  function unitPose(u) {
    const a = center(G.map, u.tile), ya = groundY(u.tile);
    if (!u.path.length || !u.progress) return { x: a.x, y: ya, z: a.z, dir: null };
    const b = center(G.map, u.path[0]), t = u.progress; return { x: a.x + (b.x - a.x) * t, y: ya + (groundY(u.path[0]) - ya) * t, z: a.z + (b.z - a.z) * t, dir: Math.atan2(b.x - a.x, b.z - a.z) };
  }
  function frame(dt, { selected, hover }) {
    U.uTime.value += dt;
    const fog = G.fog[me], k = 1 - Math.exp(-dt * 7); let changed = false;
    for (let i = 0; i < fog.length; i++) { const d = fog[i] / 2 - fogNow[i]; if (d) { fogNow[i] = Math.abs(d) < 0.004 ? fog[i] / 2 : fogNow[i] + d * k; changed = true; } }
    if (changed) fogTex.needsUpdate = true;
    const e = 1 - Math.exp(-dt * 11); cam.x += (cam.tx - cam.x) * e; cam.z += (cam.tz - cam.z) * e; cam.dist += (cam.tdist - cam.dist) * e; cam.yaw += (cam.tyaw - cam.yaw) * e;
    const pitch = THREE.MathUtils.mapLinear(cam.dist, 6, 55, 0.72, 1.12), flat = Math.cos(pitch) * cam.dist;
    camera.position.set(cam.x + Math.sin(cam.yaw) * flat, Math.sin(pitch) * cam.dist, cam.z + Math.cos(cam.yaw) * flat); camera.lookAt(cam.x, 0, cam.z); camera.updateMatrixWorld();
    const s = Math.min(48, cam.dist * 1.15), sx = Math.round(cam.x), sz = Math.round(cam.z);
    sun.position.set(sx - 22, 34, sz - 14); sun.target.position.set(sx, 0, sz);
    if (Math.abs(sun.shadow.camera.right - s) > 1.5) { Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 110 }); sun.shadow.camera.updateProjectionMatrix(); }
    if (cityRev !== G.cityRev || knownRev !== G.knownRev[me]) buildCities();
    const alive = new Set(), crowd = new Map();
    for (const u of G.units) {
      alive.add(u.id); let m = unitViews.get(u.id);
      if (!m) {
        m = new THREE.Mesh(unitGeometry(u.kind, G.nations[u.owner]), propMat); m.scale.setScalar(1.65); m.castShadow = true; const [x, top, z] = POLES[u.kind], f = makeFlag(u.owner, 0.24, top); f.position.x = x; f.position.z = z; m.add(f); m.userData.flag = f; root.add(m); unitViews.set(u.id, m);
      }
      const p = unitPose(u), still = p.dir === null, k = still ? crowd.get(u.tile) ?? 0 : 0; if (still) crowd.set(u.tile, k + 1);
      const inCity = still && G.cities.some(c => c.tile === u.tile), a = k * 2.1 + 0.9, off = inCity ? 0.62 : k ? 0.42 : 0; // 겹친 유닛은 둘레로 벌려 세운다
      m.visible = u.owner === me || fog[u.tile] === 2; m.position.set(p.x + Math.cos(a) * off, p.y + (still ? 0 : Math.abs(Math.sin(U.uTime.value * 9)) * 0.05), p.z + Math.sin(a) * off);
      if (!still) { let d = p.dir - m.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); m.rotation.y += d * Math.min(1, dt * 10); }
    }
    for (const [id, m] of unitViews) if (!alive.has(id)) { root.remove(m); flags.delete(m.userData.flag); m.geometry.dispose(); m.userData.flag.geometry.dispose(); unitViews.delete(id); }
    for (const f of flags) f.rotation.y = cam.yaw - f.parent.rotation.y;
    const su = G.units.find(u => u.id === selected); selectRing.visible = !!su;
    if (su) { const p = unitViews.get(su.id).position; selectRing.position.set(p.x, p.y + 0.06, p.z); selectRing.scale.setScalar(0.72 + Math.sin(U.uTime.value * 4) * 0.02); }
    pathLine.visible = !!su && su.path.length > 0;
    if (pathLine.visible) pathLine.geometry.setFromPoints(su.path.map(t => { const c = center(G.map, t); return new THREE.Vector3(c.x, (fog[t] ? groundY(t) : 0) + 0.1, c.z); }));
    hoverRing.visible = hover >= 0; if (hover >= 0) { const c = center(G.map, hover); hoverRing.position.set(c.x, (fog[hover] ? Math.min(0.7, groundY(hover)) : 0) + 0.05, c.z); }
    renderer.render(scene, camera);
  }
  function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
  resize();
  return {
    load, frame, pick, unitAt, project, resize, cam, unitPose, groundY, renderer,
    toggleGrid: () => (U.uLines.value = U.uLines.value ? 0 : 1),
    clampCam() { const { map } = G; cam.tx = THREE.MathUtils.clamp(cam.tx, 0, map.w * SQ3); cam.tz = THREE.MathUtils.clamp(cam.tz, 0, map.h * 1.5); cam.tdist = THREE.MathUtils.clamp(cam.tdist, 6, 55); },
  };
}
