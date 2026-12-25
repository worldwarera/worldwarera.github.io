// 3D 화면. 게임 상태를 읽기만 하고 바꾸지 않는다.
import * as THREE from 'three';
import { unitGeometry, flagAt } from './units.js';
import { rigShader } from './rig.js';
import { createEffects } from './effects.js';
import { MODELS, cityGeometry, buildingParts, buildingGeometry, risingGeometry, siteGeometry, workerGeometry, craneGeometry } from './buildings.js';
import { mergeGeometries } from './models.js'; import { skinned } from './skin.js';
import { center, cornerOffset, neighbor, tileAt, SQ3 } from './hex.js';
import { T, RESOURCES, isWater, edgeKey } from './mapgen.js';
import { noise2, makeRng } from './rng.js';
import { UNITS, health } from './data.js'; import { worksOf, ringOf } from './sim.js';
import { flagCanvas } from './flags.js';
import { rocketStages, padGeometry, flameGeometry } from './rocket.js';

const COL = { [T.OCEAN]: '#27506b', [T.COAST]: '#c9b98a', [T.LAKE]: '#8fa27a', [T.GRASS]: '#6fa544', [T.PLAINS]: '#b5ab52', [T.DESERT]: '#e0c587', [T.TUNDRA]: '#a3a288', [T.SNOW]: '#eef3f6' };
const FOG_COLOR = '#1b2733';
const SUB = 4, VERTS = 6 * (SUB + 1) ** 2, CHUNK = 12, AREA = 24; // 화면 밖 조각은 그리지 않도록 지형과 소품을 나눠 담는다

export function createView(canvas, sound) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const phone = matchMedia('(pointer: coarse)').matches; // 휴대폰은 조금 가볍게 그린다
  renderer.setPixelRatio(Math.min(devicePixelRatio, phone ? 1.6 : 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(FOG_COLOR);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 300);
  scene.add(new THREE.HemisphereLight('#dcecff', '#8a7a5c', 1.5));
  const sun = new THREE.DirectionalLight('#fff0d2', 2.9);
  sun.castShadow = true; sun.shadow.mapSize.setScalar(phone ? 1024 : 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);

  const U = { uFog: { value: null }, uGrid: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 }, uLines: { value: 1 }, uFogColor: { value: new THREE.Color(FOG_COLOR) } };
  const cam = { x: 0, z: 0, dist: 17, yaw: 0, tx: 0, tz: 0, tdist: 17, tyaw: 0 };
  let G, me, root, fogTex, fogNow, heights, unitViews = new Map(), rings, hoverRing, pathLine, rallyLine, rallyRing, rallyKey = '', disposables = [], flagMats, borderMats, borders, flags, cityViews, geoms, cityRev, knownRev, propMat, propAt, cleared, hidden, reveal = null, lastFx = 0;

  // 모든 재질에 같은 안개 처리를 넣는다: 픽셀의 월드 좌표 → 육각 타일 → 시야 값
  function fogged(material, { grid = false, water = false, rig = null, tex = false } = {}) {
    material.onBeforeCompile = sh => {
      if (rig) rigShader(sh, rig); if (tex) skinned(sh);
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
    material.customProgramCacheKey = () => 'fog' + grid + water + !!rig + tex;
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
    // 타일마다 꼭짓점 높이를 적어 둔다. 유닛, 건물, 소품은 모두 이 표(surf)로 실제 땅 위에 선다
    const ys = new Float32Array(n * VERTS), slot = new Int32Array(n), town = new Map(), chunks = new Map(), c0 = new THREE.Color(), c1 = new THREE.Color(), rock = new THREE.Color('#857b70'), snow = new THREE.Color('#f4f7fa'), seabed = new THREE.Color('#2f6f86');
    const colors = Object.fromEntries(Object.entries(COL).map(([k, v]) => [k, new THREE.Color(v)]));
    const keyOf = id => (id % map.w / CHUNK | 0) + ',' + ((id / map.w | 0) / CHUNK | 0), townColor = new THREE.Color();
    function shape(id, pos, col) { // 타일 하나의 삼각형을 만들어 넣는다
      const town_ = town.get(id); if (town_) townColor.set(town_); const o = center(map, id), t = map.terrain[id], rel = map.relief[id], ch = [0, 1, 2, 3, 4, 5].map(k => cornerH(id, k));
      const vert = (k, i, j) => { // 중심에서 꼭짓점 k로 i칸, k+1로 j칸
        const a = i / SUB, b = j / SUB, e = a + b, p = cornerOffset(k), q = cornerOffset(k + 1), x = o.x + p.x * a + q.x * b, z = o.z + p.z * a + q.z * b;
        const edge = e ? (ch[k] * a + ch[(k + 1) % 6] * b) / e : 0, s = THREE.MathUtils.smoothstep(e, 0.4, 1);
        let y = base[id] * (1 - s) + edge * s;
        const inner = 1 - e;
        if (town_) { const top = base[id] + (rel ? 0.13 : 0.03); y = e > 0.8 ? edge : top - (rel ? 0.05 : 0.01) * e / 0.75; } // 도시 터는 평평하게 고른다
        else if (rel === 2) y += Math.pow(inner, 0.85) * (0.75 + noise2(map.seed, x * 2.6, z * 2.6) * 0.95);
        else if (rel === 1) y += (0.12 + noise2(map.seed + 5, o.x * 1.9, o.z * 1.9) * 0.2 + noise2(map.seed + 6, x * 3, z * 3) * 0.07) * (1 - THREE.MathUtils.smoothstep(e, 0.45, 1)); // 위가 넓고 둥근 언덕
        else if (t > T.LAKE) y += inner * noise2(map.seed + 9, x * 2, z * 2) * 0.05;
        ys[id * VERTS + (k * (SUB + 1) + i) * (SUB + 1) + j] = y; return [x, y, z, e];
      };
      const tri = (A, B, C) => { const paved = town_ && A[3] + B[3] + C[3] < 2.3;
        const x = (A[0] + B[0] + C[0]) / 3, y = (A[1] + B[1] + C[1]) / 3, z = (A[2] + B[2] + C[2]) / 3;
        c0.copy(colors[t]);
        if (t <= T.LAKE) c0.lerp(seabed, THREE.MathUtils.clamp(-y * 2, 0, 1)); else if (y < 0.05) c0.lerp(colors[T.COAST], 0.7);
        if (rel === 2) { c0.lerp(rock, THREE.MathUtils.smoothstep(y, 0.5, 0.8)); c0.lerp(snow, THREE.MathUtils.smoothstep(y, t >= T.TUNDRA ? 0.8 : 1.2, t >= T.TUNDRA ? 1 : 1.4)); }
        else if (rel === 1) c0.lerp(rock, THREE.MathUtils.smoothstep(y, 0.4, 1.1) * 0.55);
        if (paved) c0.lerp(townColor, 0.8);
        c1.copy(c0).multiplyScalar(0.9 + noise2(map.seed + 3, x * 3.1, z * 3.1) * 0.2);
        for (const v of [A, C, B]) { pos.push(v[0], v[1], v[2]); col.push(c1.r, c1.g, c1.b); }
      };
      for (let k = 0; k < 6; k++) {
        const v = []; for (let i = 0; i <= SUB; i++) { v[i] = []; for (let j = 0; i + j <= SUB; j++) v[i][j] = vert(k, i, j); }
        for (let i = 0; i < SUB; i++) for (let j = 0; i + j < SUB; j++) { tri(v[i][j], v[i + 1][j], v[i][j + 1]); if (i + j < SUB - 1) tri(v[i + 1][j], v[i + 1][j + 1], v[i][j + 1]); }
      }
    }
    for (let id = 0; id < n; id++) { const key = keyOf(id); if (!chunks.has(key)) chunks.set(key, { p: [], c: [] }); const t = chunks.get(key); slot[id] = t.p.length; shape(id, t.p, t.c); }
    // 도시가 생기거나 시대가 바뀌면 그 타일만 다시 빚는다
    const level = (id, color) => {
      if (town.get(id) === color) return; town.set(id, color); const p = [], c = [], g = chunks.get(keyOf(id)).g; shape(id, p, c);
      const nx = [], a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(); for (let i = 0; i < p.length; i += 9) { a.set(p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]); b.set(p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]); d.crossVectors(a, b).normalize(); for (let q = 0; q < 3; q++) nx.push(d.x, d.y, d.z); }
      for (const [k, v] of [['position', p], ['color', c], ['normal', nx]]) { g.attributes[k].array.set(v, slot[id]); g.attributes[k].needsUpdate = true; }
    };
    heights = { base, cornerH, ys, level };
    const ground = lambert({ vertexColors: true }, { grid: true });
    for (const t of chunks.values()) { const { p, c } = t; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.computeVertexNormals(); t.g = g; const m = new THREE.Mesh(g, ground); m.receiveShadow = m.castShadow = true; root.add(m); }
    const W = map.w * SQ3 + 60, H = map.h * 1.5 + 60, wg = new THREE.PlaneGeometry(W, H).rotateX(-Math.PI / 2).translate(map.w * SQ3 / 2, 0, map.h * 0.75);
    const water = new THREE.Mesh(wg, fogged(new THREE.MeshLambertMaterial({ color: '#2b86ad', transparent: true, opacity: 0.72 }), { water: true, grid: true })); water.receiveShadow = true; root.add(water);
  }
  const groundY = id => isWater(G.map, id) ? 0 : heights.ys[id * VERTS]; // 타일 가운데의 높이
  function surf(x, z) { // 화면에 그려진 땅 표면의 높이. 물속이면 음수
    const { map } = G, id = tileAt(map, x, z); if (id < 0) return 0; const o = center(map, id), dx = x - o.x, dz = z - o.z;
    for (let k = 0; k < 6; k++) {
      const p = cornerOffset(k), q = cornerOffset(k + 1), det = p.x * q.z - p.z * q.x, a = (dx * q.z - dz * q.x) / det * SUB, b = (p.x * dz - p.z * dx) / det * SUB; if (a < -1e-6 || b < -1e-6) continue;
      let i = Math.min(SUB - 1, Math.max(0, a | 0)), j = Math.min(SUB - 1, Math.max(0, b | 0)); if (i + j > SUB - 1) { if (i > j) i = SUB - 1 - j; else j = SUB - 1 - i; }
      const y = (m, n) => heights.ys[id * VERTS + (k * (SUB + 1) + m) * (SUB + 1) + n], u = Math.min(1, a - i), v = Math.min(1, b - j);
      return u + v <= 1 || i + j >= SUB - 1 ? y(i, j) + (y(i + 1, j) - y(i, j)) * u + (y(i, j + 1) - y(i, j)) * v : y(i + 1, j + 1) + (y(i, j + 1) - y(i + 1, j + 1)) * (1 - u) + (y(i + 1, j) - y(i + 1, j + 1)) * (1 - v);
    }
    return groundY(id);
  }
  // 넓이가 있는 물건을 비탈에 맞춰 기울일 때 쓰는 기울기
  const slope = (x, z, r) => [(surf(x + r, z) - surf(x - r, z)) / (2 * r), (surf(x, z + r) - surf(x, z - r)) / (2 * r)];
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
  function buildProps() {
    const { map } = G, rng = makeRng(map.seed + 77), lists = {}, tiles = {}, marks = {};
    const up = new THREE.Vector3(0, 1, 0), tilt = new THREE.Vector3();
    const put = (id, key, x, y, z, s, r, lean) => { const q = new THREE.Quaternion().setFromAxisAngle(up, r); if (lean) q.premultiply(new THREE.Quaternion().setFromUnitVectors(up, tilt.set(-lean[0], 1, -lean[1]).normalize())); (tiles[key] ??= []).push(id); (lists[key] ??= []).push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s))); };
    for (let id = 0; id < map.terrain.length; id++) {
      const o = center(map, id), res = RESOURCES[map.resource[id]], shown = !!res;
      if (map.feature[id]) for (let i = 0; i < 9; i++) {
        const a = i * 2.4 + rng.next(), d = Math.sqrt((i + 0.6) / 9) * 0.74; if (d < 0.38 || (shown && Math.sin(a) > 0.1)) continue; // 가운데는 유닛 자리
        const dx = Math.cos(a) * d, dz = Math.sin(a) * d; put(id, map.feature[id] === 2 ? 'palm' : 'pine', o.x + dx, surf(o.x + dx, o.z + dz) - 0.03, o.z + dz, rng.range(0.8, 1.25), rng.next() * 6);
      }
      if (shown) { const wet = isWater(map, id), x = o.x, z = o.z + (wet ? 0 : 0.5); put(id, res.key, x, wet ? 0 : surf(x, z) - 0.01, z, 1, wet ? rng.next() * 6 : rng.range(-0.25, 0.25), wet ? null : slope(x, z, 0.2)); (marks[res.key] ??= []).push([id, x, (wet ? 0 : surf(x, z)) + 0.62, z]); }
    }
    propAt = new Map(); cleared = new Map(); hidden = [];
    for (const key in lists) {
      const g = MODELS[key](); g.attributes.aTex.array.fill(0); const groups = new Map(), era = RESOURCES.find(r => r?.key === key)?.era ?? 0; tiles[key].forEach((id, i) => { const a = (id % map.w / AREA | 0) + ',' + ((id / map.w | 0) / AREA | 0); if (!groups.has(a)) groups.set(a, []); groups.get(a).push(i); });
      for (const list of groups.values()) {
        const m = new THREE.InstancedMesh(g, propMat, list.length); list.forEach((n, i) => { m.setMatrixAt(i, lists[key][n]); const id = tiles[key][n]; if (!propAt.has(id)) propAt.set(id, []); propAt.get(id).push([m, i, key]); });
        m.computeBoundingSphere(); m.castShadow = m.receiveShadow = true; if (era) { m.visible = false; hidden.push([era, m]); } root.add(m);
      }
    }
    buildMarks(marks);
  }
  // 자원 위에 떠 있는 둥근 그림표
  let markMats = [];
  function buildMarks(marks) {
    markMats = [];
    for (const key in marks) {
      const list = marks[key], res = RESOURCES.find(r => r?.key === key), cv = document.createElement('canvas'); cv.width = cv.height = 96; const c = cv.getContext('2d');
      c.fillStyle = '#2a2018'; c.beginPath(); c.arc(48, 48, 46, 0, 7); c.fill(); c.fillStyle = '#f4e6c4'; c.beginPath(); c.arc(48, 48, 40, 0, 7); c.fill(); c.font = '50px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(res.icon, 48, 52);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(list.flatMap(m => m.slice(1)), 3));
      const m = new THREE.Points(g, fogged(new THREE.PointsMaterial({ map: t, size: 0.36, alphaTest: 0.5, toneMapped: false }))); m.renderOrder = 3; root.add(m); markMats.push(m.material); if (res.era) { m.visible = false; hidden.push([res.era, m]); }
      list.forEach((q, i) => { if (!propAt.has(q[0])) propAt.set(q[0], []); propAt.get(q[0]).push([m, i]); });
    }
  }
  // 깃발은 국가별 도안을 그대로 그린 천. 항상 보는 쪽을 향한다.
  function makeFlag(owner, width, top) {
    let g = geoms.get('flag' + width); if (!g) { g = new THREE.PlaneGeometry(width, width * 2 / 3, 8, 1).translate(width / 2, 0, 0); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) / width * 6) * width * 0.05); geoms.set('flag' + width, g); }
    const m = new THREE.Mesh(g, flagMats[owner]); m.position.y = top - width / 3; m.userData.owner = owner; flags.add(m); return m;
  }
  function buildFlagMaterials() {
    flagMats = G.nations.map(n => { const t = new THREE.CanvasTexture(flagCanvas(n)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return fogged(new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide, toneMapped: false })); });
  }
  let dressRev = 0;
  function redress() { // 식민지나 보호국이 되거나 독립하면 깃발, 유닛, 도시, 국경의 색이 바뀐다
    dressRev = G.dressRev ?? 0; const old = flagMats; buildFlagMaterials(); for (const f of flags) f.material = flagMats[f.userData.owner]; old.forEach(m => { m.map?.dispose(); m.dispose(); });
    for (const k of [...geoms.keys()]) if (!k.startsWith('flag')) geoms.delete(k); for (const v of unitViews.values()) dropUnit(v); unitViews.clear(); cityRev = -1;
  }
  const TREES = new Set(['pine', 'palm']);
  function clearTrees(tiles) { // 건물이 선 칸은 나무만 베고 자원은 남긴다. 건물을 없애면 나무가 돌아온다
    const zero = new THREE.Matrix4().makeScale(0, 0, 0), old = new THREE.Matrix4();
    for (const t of tiles) if (!cleared.has(t)) { const cut = []; cleared.set(t, cut); for (const [m, i, key] of propAt.get(t) ?? []) if (TREES.has(key)) { m.getMatrixAt(i, old); cut.push([m, i, old.clone()]); m.setMatrixAt(i, zero); m.instanceMatrix.needsUpdate = true; } }
    for (const [t, cut] of cleared) if (cut && !tiles.has(t)) { cleared.delete(t); for (const [m, i, was] of cut) { m.setMatrixAt(i, was); m.instanceMatrix.needsUpdate = true; } }
  }
  function hideProps(tile) { // 도시가 들어선 칸의 나무와 자원 모형을 치운다
    if (cleared.has(tile) && !cleared.get(tile)) return; cleared.set(tile, null); const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const [m, i] of propAt.get(tile) ?? []) { if (m.isPoints) { m.geometry.attributes.position.setY(i, -99); m.geometry.attributes.position.needsUpdate = true; } else { m.setMatrixAt(i, zero); m.instanceMatrix.needsUpdate = true; } }
  }
  // 바뀐 도시와 국경만 다시 만든다
  let ringRev = ''; const ringNow = c => { const r = c.owner === me || reveal ? ringOf(c) : null; return r && { id: r.id, k: Math.max(1, Math.ceil(r.k * 5)) / 5 }; }, ringSig = c => { const r = ringNow(c); return r ? c.id + r.id + r.k : ''; }; // 성벽은 다섯 단계로 올라간다
  function buildCities() {
    cityRev = G.cityRev; knownRev = G.knownRev[me]; const alive = new Set(), tiles = G.nations.map(() => []);
    for (const c of G.cities) {
      if (!knows(c)) continue; alive.add(c.id); tiles[c.owner].push(...c.territory); hideProps(c.tile);
      const era = G.S[c.owner].era, ring = ringNow(c), sig = [ring?.id, ring?.k, c.capital, c.owner, G.nations[c.owner].color, era, Math.min(16, c.pop), c.b, Object.values(c.at), G.nations[G.religions[c.r]?.p]?.color].join(), old = cityViews.get(c.id); if (old?.sig === sig) continue; if (old) dropCity(old);
      const o = center(G.map, c.tile); heights.level(c.tile, era >= 6 ? '#87888a' : era >= 4 ? '#a59a88' : '#b59c70'); const top = groundY(c.tile), nat = G.nations[c.owner], faith = G.nations[G.religions[c.r]?.p]?.color;
      const m = new THREE.Mesh(cityGeometry(c, nat, era, (x, z) => surf(o.x + x, o.z + z) - top, ring), propMat); m.position.set(o.x, top, o.z); m.castShadow = m.receiveShadow = true; const f = makeFlag(c.owner, 0.46, 1.14); m.add(f); root.add(m);
      const parts = c.b.filter(b => c.at[b] !== undefined).flatMap(b => { const q = center(G.map, c.at[b]), s = stand(c.at[b], b); return buildingParts(b, nat, era, faith).map(g => g.rotateY(s.r).translate(q.x - o.x, s.y - top, q.z - o.z)); }), land = parts.length ? new THREE.Mesh(mergeGeometries(parts), propMat) : null; if (land) { land.position.copy(m.position); land.castShadow = land.receiveShadow = true; root.add(land); }
      cityViews.set(c.id, { m, f, sig, land });
    }
    for (const [id, v] of cityViews) if (!alive.has(id)) { dropCity(v); cityViews.delete(id); }
    tiles.forEach((t, i) => { const sig = G.nations[i].color + t.length + ':' + t.reduce((a, x) => (a * 31 + x) | 0, 7), old = borders[i]; if (old?.sig === sig) return; if (old?.m) { root.remove(old.m); old.m.geometry.dispose(); } borders[i] = { sig, m: t.length ? buildBorder(t, G.nations[i].color) : null }; });
    for (const [era, m] of hidden) m.visible = reveal || G.S[me].era >= era;
  }
  // 건물 터의 높이와 방향. 땅에서는 터 네 귀퉁이 가운데 가장 높은 곳에 맞추고, 항구는 땅을 등지고 바다를 본다
  function stand(tile, id) {
    const o = center(G.map, tile); if (id !== 'harbor') return { y: Math.max(...[[0, -0.27], [-0.44, -0.56], [0.44, -0.56], [-0.44, 0.02], [0.44, 0.02]].map(([x, z]) => surf(o.x + x, o.z + z))) + 0.012, r: 0 };
    const k = [0, 1, 2, 3, 4, 5].find(k => { const t = neighbor(G.map, tile, k); return t >= 0 && !isWater(G.map, t); }), w = k === undefined ? null : center(G.map, neighbor(G.map, tile, k)); return { y: 0, r: w ? Math.atan2(o.x - w.x, o.z - w.z) : 0 };
  }
  function dropCity(v) { root.remove(v.m); flags.delete(v.f); v.m.geometry.dispose(); if (v.land) { root.remove(v.land); v.land.geometry.dispose(); } }

  // ---------- 공사장: 터를 잡고, 비계를 세우고, 건물이 아래에서 위로 올라간다 ----------
  let works = new Map(), worker = {}, crane = null, treeSig = '';
  function dropWork(v) { root.remove(v.g); v.geo.forEach(g => g.dispose()); }
  function moveWorks() {
    const alive = new Set(), used = [];
    for (const c of G.cities) {
      if (!knows(c)) continue; for (const b of c.b) if (c.at[b] !== undefined) used.push(c.at[b]);
      for (const w of worksOf(G, c)) {
        if (c.owner !== me && !reveal && (w.wait || !sees(w.tile))) continue; const key = c.id + w.id, nat = G.nations[c.owner], sig = [w.tile, w.wait, nat.color].join(); alive.add(key); used.push(w.tile); let v = works.get(key); if (v && v.sig !== sig) { dropWork(v); v = null; }
        if (!v) {
          const o = center(G.map, w.tile), s = stand(w.tile, w.id), sea = w.id === 'harbor', g = new THREE.Group(), rise = risingGeometry(w.id, nat, G.S[c.owner].era, G.nations[G.religions[c.r]?.p]?.color), geo = [rise, siteGeometry(rise.userData.top, w.wait, sea)], mesh = new THREE.Mesh(rise, propMat), frame = new THREE.Mesh(geo[1], propMat); g.position.set(o.x, s.y, o.z); g.rotation.y = s.r; for (const m of [mesh, frame]) { m.castShadow = m.receiveShadow = true; g.add(m); } v = { g, geo, rise, mesh, sig, men: [], k: -1 };
          if (!w.wait) {
            const at = sea ? [[-0.3, 0.3], [0.32, 0.25]] : [[-0.42, 0.14], [0.2, 0.15], [0.43, -0.2]]; for (const [i, [x, z]] of at.entries()) { const m = new THREE.Mesh(worker[nat.color] ??= workerGeometry(nat.color), propMat); m.position.set(x, sea ? 0.09 : 0, z); m.rotation.y = i * 2.1 + (x > 0 ? 2.4 : 0.4); m.scale.setScalar(1.25); m.castShadow = true; g.add(m); v.men.push(m); }
            const arm = new THREE.Mesh(crane ??= craneGeometry(), propMat); arm.position.set(sea ? 0.3 : -0.42, Math.min(1, rise.userData.top + 0.22), sea ? -0.3 : -0.55); arm.castShadow = true; g.add(arm); v.arm = arm; const pole = new THREE.Mesh(worker.pole ??= new THREE.CylinderGeometry(0.014, 0.02, 1, 6).translate(0, 0.5, 0), worker.mat ??= lambert({ color: '#c4482c' })); pole.position.set(arm.position.x, 0, arm.position.z); pole.scale.y = arm.position.y; g.add(pole);
            const bar = v.bar = new THREE.Group(); bar.add(new THREE.Mesh(barGeo, barMats[0]), new THREE.Mesh(barGeo, barMats[2])); bar.children[0].scale.set(0.8, 0.09, 1); bar.children[1].position.z = 0.002; bar.children.forEach((x, i) => { x.renderOrder = 6 + i; }); bar.position.y = rise.userData.top + 0.42; g.add(bar);
          }
          root.add(g); works.set(key, v);
        }
        const k = w.wait ? 0 : Math.max(0.03, w.k); if (k !== v.k) { v.k = k; v.rise.setDrawRange(0, w.wait ? 0 : v.rise.userData.upTo(k)); }
        if (v.bar) { v.bar.quaternion.copy(v.g.quaternion).invert().multiply(camera.quaternion); const h = Math.max(0.02, w.k), q = v.bar.children[1]; q.scale.set(0.76 * h, 0.055, 1); q.position.x = -0.38 * (1 - h); }
        const t = U.uTime.value; v.men.forEach((m, i) => { m.rotation.x = Math.max(0, Math.sin(t * 7 + i * 1.9)) * 0.45; m.position.y = (w.id === 'harbor' ? 0.09 : 0) + Math.max(0, Math.sin(t * 7 + i * 1.9 + 2)) * 0.018; }); if (v.arm) v.arm.rotation.y = Math.sin(t * 0.5) * 0.7 - 0.7;
      }
    }
    for (const [k, v] of works) if (!alive.has(k)) { dropWork(v); works.delete(k); } const sig = used.join(); if (sig !== treeSig) { treeSig = sig; clearTrees(new Set(used)); }
  }
  // 과학 승리의 발사대: 계획이 나아갈수록 로켓이 한 토막씩 올라가고, 끝나면 날아오른다
  let pads = new Map(), flights = [];
  function padAt(step, tile, color) {
    const g = new THREE.Group(), geo = [padGeometry(step), ...rocketStages(step, color)], ship = new THREE.Group(), o = center(G.map, tile); geo.forEach((x, i) => { const m = new THREE.Mesh(x, propMat); m.castShadow = m.receiveShadow = true; (i ? ship : g).add(m); });
    ship.position.y = 0.05; g.add(ship); g.position.set(o.x, Math.max(0, groundY(tile)) + 0.04, o.z); g.rotation.y = 0.5; g.scale.setScalar(1.15); hideProps(tile); root.add(g); return { g, geo, ship };
  }
  const dropPad = v => { root.remove(v.g); v.geo.forEach(x => x.dispose()); };
  function movePads(dt) {
    const alive = new Set(); for (const s of G.space ?? []) {
      if (s.tile < 0 || s.k < 0 || !(reveal || s.p === me || sees(s.tile))) continue; const key = [s.p, s.n, s.tile].join(); alive.add(key); let v = pads.get(key); if (!v) pads.set(key, v = padAt(s.n, s.tile, G.nations[s.p].color));
      const n = 1 + Math.floor(s.k * 4); v.ship.children.forEach((m, i) => { m.visible = i < n; const want = i === n - 1 && s.k < 1 ? Math.max(0, 0.35 - (s.k * 4 % 1) * 0.7) : 0; m.position.y += (want - m.position.y) * Math.min(1, dt * 4); });
    }
    for (const [k, v] of pads) if (!alive.has(k)) { dropPad(v); pads.delete(k); }
    flights = flights.filter(f => {
      f.t += dt; const u = Math.max(0, f.t - 1.6), y = 0.5 * u * u + 0.12 * u ** 3, p = f.v.g.position; f.v.ship.position.y = 0.05 + y; f.v.ship.position.x = f.t > 0.6 && u < 1 ? (Math.random() - 0.5) * 0.02 : 0; f.fire.visible = f.t > 0.5; f.fire.scale.set(f.fat, (0.7 + Math.random() * 0.5) * Math.min(1.8, f.t), f.fat);
      if ((f.puff += dt) > 0.07 && y < 30) { f.puff = 0; if (f.t > 0.4 && y < 2) effects.exhaust(root, p.x, p.y + 0.12, p.z, 3, true); if (y > 0.3) effects.exhaust(root, p.x, p.y + y * 1.15 - 0.2, p.z, 2, false); } if (f.t > 0.5 && !f.loud) { f.loud = true; hear('explosion', p.x, p.z); }
      if (f.t < 9) return true; dropPad(f.v); f.fire.geometry.dispose(); return false;
    });
  }
  function launch({ p, step, tile }) {
    if (tile < 0 || !(reveal || p === me || sees(tile))) return; for (const [k, v] of pads) if (k === [p, step, tile].join()) { dropPad(v); pads.delete(k); }
    const v = padAt(step, tile, G.nations[p].color), fire = new THREE.Mesh(flameGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })); fire.position.y = 0.06; v.ship.add(fire); disposables.push(fire.material); flights.push({ v, fire, t: 0, puff: 0, fat: [0.8, 1.6, 2.2][step] });
  }
  // 건물 자리를 고르는 동안: 지을 수 있는 칸은 초록, 막힌 칸은 빨강. 가리킨 칸에는 지을 건물이 비쳐 보인다
  let plots = null, plotSig = '';
  function showPlots(p, hover) {
    const sig = p ? p.id + p.city + p.ok.join() : ''; if (sig !== plotSig) {
      plotSig = sig; if (plots) { root.remove(plots.g); plots.geo.forEach(g => g.dispose()); plots = null; }
      if (p) {
        const fan = tiles => { const pos = []; for (const id of tiles) { const o = center(G.map, id), y = Math.max(0, groundY(id)) + 0.06; for (let k = 0; k < 6; k++) { const a = cornerOffset(k), b = cornerOffset(k + 1), ya = Math.max(0, heights.cornerH(id, k)) + 0.06, yb = Math.max(0, heights.cornerH(id, (k + 1) % 6)) + 0.06; pos.push(o.x, y, o.z, o.x + a.x * 0.9, ya, o.z + a.z * 0.9, o.x + b.x * 0.9, yb, o.z + b.z * 0.9); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return g; };
        const mat = (color, opacity) => (worker[color] ??= new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthTest: false, side: THREE.DoubleSide, toneMapped: false })), geo = [fan(p.ok), fan(p.no), buildingGeometry(p.id, G.nations[me], G.S[me].era)], g = new THREE.Group(); geo.slice(0, 2).forEach((x, i) => { const m = new THREE.Mesh(x, i ? mat('#e2402c', 0.3) : mat('#5fe05a', 0.42)); m.renderOrder = 4; m.frustumCulled = false; g.add(m); });
        const ghost = new THREE.Mesh(geo[2], worker.ghost ??= new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, transparent: true, opacity: 0.85 })); ghost.visible = false; g.add(ghost); root.add(g); plots = { g, geo, ghost };
      }
    }
    if (!plots) return; const on = p.ok.includes(hover); plots.ghost.visible = on; if (on) { const o = center(G.map, hover), s = stand(hover, p.id); plots.ghost.position.set(o.x, s.y, o.z); plots.ghost.rotation.y = s.r; }
  }
  function buildBorder(tiles, color) { // 영토 바깥 변에만 띠를 두른다
    const { map } = G, set = new Set(tiles), pos = [];
    for (const id of tiles) for (let k = 0; k < 6; k++) {
      if (set.has(neighbor(map, id, k))) continue;
      const o = center(map, id), p = cornerOffset(k), q = cornerOffset(k + 1), ya = Math.max(0, heights.cornerH(id, k)) + 0.05, yb = Math.max(0, heights.cornerH(id, (k + 1) % 6)) + 0.05, v = (c, y, s) => [o.x + c.x * s, y, o.z + c.z * s];
      const A = v(p, ya, 0.99), B = v(q, yb, 0.99), C = v(p, ya, 0.88), D = v(q, yb, 0.88); pos.push(...A, ...B, ...C, ...B, ...D, ...C);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
    const mat = borderMats[color] ??= fogged(new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })), m = new THREE.Mesh(g, mat); root.add(m); return m;
  }
  const knows = c => reveal || G.known[me].has(c.id), sees = t => reveal || fogOf()[t] === 2, fogOf = () => reveal ?? G.fog[me];
  const unitGeom = (kind, owner) => { const k = kind + owner; let g = geoms.get(k); if (!g) geoms.set(k, g = unitGeometry(kind, G.nations[owner])); return g; };
  // 유닛마다 움직임 값이 다르므로 재질도 하나씩 갖는다. 다 쓴 재질은 다시 쓴다
  let kits = [];
  function takeKit() {
    const k = kits.pop(); if (k) { k.anim.set(0, 0, 99, 0); k.fall.value = 0; return k; }
    const anim = new THREE.Vector4(0, 0, 99, 0), fall = { value: 0 }, u = { uAnim: { value: anim }, uFall: fall, uClock: U.uTime }, depth = new THREE.MeshDepthMaterial(); depth.onBeforeCompile = sh => rigShader(sh, u); depth.customProgramCacheKey = () => 'rig'; disposables.push(depth);
    return { mat: lambert({ vertexColors: true }, { rig: u }), depth, anim, fall };
  }
  function newUnitView(u, afloat, old) {
    const kind = afloat ? 'boat' : u.kind, kit = takeKit(), m = new THREE.Mesh(unitGeom(kind, u.owner), kit.mat), at = flagAt(kind); m.customDepthMaterial = kit.depth; m.scale.setScalar(1.65); m.rotation.order = 'YXZ'; m.castShadow = true;
    const f = at ? makeFlag(u.owner, 0.24, at[1]) : null; if (f) { f.position.x = at[0]; f.position.z = at[2]; m.add(f); }
    const bar = new THREE.Group(); bar.add(new THREE.Mesh(barGeo, barMats[0]), new THREE.Mesh(barGeo, barMats[1])); bar.children[0].scale.set(0.5, 0.055, 1); bar.children[1].position.z = 0.002; bar.children.forEach((x, i) => { x.renderOrder = 6 + i; }); root.add(bar); root.add(m);
    if (old) m.rotation.y = old.m.rotation.y; return { m, f, bar, kit, kind, hp: u.hp, dist: old?.dist ?? 0, go: old?.go ?? 0, atk: old?.atk ?? 99, eng: 0, adv: 0, aim: old?.aim ?? null };
  }
  const tags = new Map(); // 몇 기가 뭉쳤는지 알려 주는 표. 나라 색 바탕에 ×3처럼 쓴다
  function tagMat(owner, n) {
    const color = G.nations[owner].color, key = color + n; let m = tags.get(key); if (m) return m; const cv = document.createElement('canvas'); cv.width = 128; cv.height = 72; const c = cv.getContext('2d');
    c.fillStyle = '#1a1410'; c.beginPath(); c.roundRect(2, 2, 124, 68, 18); c.fill(); c.fillStyle = color; c.beginPath(); c.roundRect(8, 8, 112, 56, 13); c.fill(); c.font = '900 50px "Black Han Sans", "Arial Black", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = 10; c.strokeStyle = '#1a1410'; c.strokeText('×' + n, 64, 39); c.fillStyle = '#fff8e6'; c.fillText('×' + n, 64, 39);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; m = new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true, toneMapped: false }); tags.set(key, m); disposables.push(t, m); return m;
  }
  // 뭉친 유닛의 대형: 앞을 보고 줄지어 선다 [옆, 앞]
  const FORM = [[], [[0, 0]], [[-0.5, 0], [0.5, 0]], [[0, 0.5], [-0.55, -0.4], [0.55, -0.4]], [[-0.5, 0.5], [0.5, 0.5], [-0.5, -0.5], [0.5, -0.5]], [[0, 0], [-0.75, 0.6], [0.75, 0.6], [-0.75, -0.6], [0.75, -0.6]], [[-0.8, 0.5], [0, 0.5], [0.8, 0.5], [-0.8, -0.5], [0, -0.5], [0.8, -0.5]],
    ...[[2, 3, 2], [3, 2, 3], [3, 3, 3], [3, 4, 3]].map(rows => rows.flatMap((n, r) => Array.from({ length: n }, (_, i) => [(i - (n - 1) / 2) * 0.85, (1 - r) * 0.95])))];
  function dropUnit(v) { root.remove(v.m, v.bar); if (v.tag) root.remove(v.tag); if (v.f) flags.delete(v.f); kits.push(v.kit); }

  // ---------- 전투 ----------
  const barGeo = new THREE.PlaneGeometry(1, 1), barMats = ['#1a1410', '#7fd35a', '#f0b13c', '#e2503a'].map(color => new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, toneMapped: false })), effects = createEffects(hear);
  function hear(name, x, z, wait = 0) { // 보고 있는 곳에서 멀거나 높이 올라가 있으면 작게 들린다
    if (reveal) return; const d = Math.hypot(x - cam.x, z - cam.z), far = Math.max(0, 1 - d / (cam.dist * 0.9 + 4)), p = project(x, 0.3, z); if (far && p) sound?.play(name, far * Math.min(1, 14 / cam.dist), Math.max(-0.7, Math.min(0.7, (p.x / innerWidth - 0.5) * 1.4)), wait);
  }
  let stepAt = 0;
  let doomed = new Set(), corpses = [];
  // 근접 부대는 적 쪽으로 다가가 맞붙는다(타일 가운데에서 나아가는 거리)
  const REACH = kind => { const d = UNITS[kind]; return !d || d.range || d.dom ? 0 : ['musketeer', 'rifleman', 'infantry', 'mech'].includes(kind) ? 0.16 : ['tank', 'mbt'].includes(kind) ? 0.2 : ['pikeman', 'spearman'].includes(kind) ? 0.36 : 0.5; };
  function onFx([, from, to, kind, id]) {
    if (kind === 9) { doomed.add(id); return; } if (!sees(from) && !sees(to)) return;
    const from_ = center(G.map, from); for (const o of G.units.filter(u => u.tile === to)) { const w = unitViews.get(o.id); if (w && w.atk > 2.5) { w.aim = from_; w.guard = 2.5; } } // 맞는 쪽도 돌아서 맞선다
    const v = unitViews.get(id), b = center(G.map, to), land = isWater(G.map, to), y1 = Math.max(0, groundY(to)) + 0.3;
    if (v) { const p = v.m.position; v.aim = { x: b.x, z: b.z }; v.atk = 0; effects.attack(root, v.kind, kind, { x: p.x, y: p.y, z: p.z }, { x: b.x, y: y1, z: b.z }, land); }
    else { const a = center(G.map, from); effects.attack(root, G.cityAt?.has(from) || !id ? 'city' : 'far', kind, { x: a.x, y: groundY(from) + 0.75, z: a.z }, { x: b.x, y: y1, z: b.z }, land); }
  }
  function moveCorpses(dt) { // 쓰러진 부대는 잠깐 남았다가 가라앉는다
    for (let i = corpses.length - 1; i >= 0; i--) {
      const c = corpses[i], { m, kit } = c.v, was = c.t; c.t += dt; if (c.t < 0) continue; if (c.t > 2.6) { dropUnit(c.v); corpses.splice(i, 1); continue; }
      if (c.sea) { m.rotation.z = Math.min(0.9, c.t * 0.5); m.rotation.x = Math.min(0.4, c.t * 0.25); m.position.y = c.y - c.t * c.t * 0.16; } else if (c.air) { m.rotation.x = 0.6; m.rotation.z += dt * 2; m.position.y = Math.max(-1.4, c.y - c.t * c.t * 1.8); } else { kit.fall.value = Math.min(1, c.t / 0.9); if (c.hull) { m.rotation.z = Math.min(0.16, c.t * 0.5); } if (c.t > 1.7) m.position.y = c.y - (c.t - 1.7) * 0.5; }
      if (was <= 0 && (c.hull || c.sea || c.air)) effects.boom(root, m.position.x, m.position.y + 0.3 + (c.air ? 1.4 : 0), m.position.z, 1.3); kit.anim.z += dt; kit.anim.y = 0;
    }
  }
  function dashes(from, to) { // 도시에서 집결지까지 땅을 따라가는 붉은 점선
    const a = center(G.map, from), b = center(G.map, to), long = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.round(long / 0.62)), dx = (b.x - a.x) / long, dz = (b.z - a.z) / long, w = 0.085, pos = [], idx = [], y = (x, z) => Math.max(0, surf(x, z)) + 0.1;
    for (let i = 0; i < n; i++) { const p = [(i + 0.12) * long / n, (i + 0.7) * long / n], k = pos.length / 3; for (const s of p) for (const e of [-w, w]) { const x = a.x + dx * s - dz * e, z = a.z + dz * s + dx * e; pos.push(x, y(x, z), z); } idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    rallyLine.geometry.dispose(); rallyLine.geometry = new THREE.BufferGeometry(); rallyLine.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); rallyLine.geometry.setIndex(idx);
  }
  function ring(color, inner, outer, opacity) {
    const m = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 6, 1, Math.PI / 6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, side: THREE.DoubleSide }));
    m.renderOrder = 5; m.visible = false; return m;
  }

  // all: 모든 곳을 보여 준다(메뉴 배경)
  function load(game, player, all = false) {
    if (root) { scene.remove(root); root.traverse(o => o.geometry && !shared.has(o.geometry) && o.geometry.dispose()); for (const g of geoms.values()) g.dispose(); disposables.forEach(m => { m.map?.dispose(); m.dispose(); }); fogTex.dispose(); }
    disposables = []; unitViews = new Map(); geoms = new Map(); cityViews = new Map(); borders = []; borderMats = {}; kits = []; corpses = []; doomed = new Set(); effects.clear(); G = game; me = player; reveal = all ? new Uint8Array(G.owner.length).fill(2) : null; lastFx = G.tick; root = new THREE.Group(); scene.add(root);
    const { map } = G; fogNow = new Float32Array(map.w * map.h);
    fogTex = new THREE.DataTexture(fogNow, map.w, map.h, THREE.RedFormat, THREE.FloatType); fogTex.needsUpdate = true;
    U.uFog.value = fogTex; U.uGrid.value.set(map.w, map.h); U.uLines.value = all ? 0.25 : 1; flags = new Set(); propMat = lambert({ vertexColors: true }, { tex: true }); works = new Map(); worker = {}; crane = null; treeSig = plotSig = ''; plots = null; pads = new Map(); flights = [];
    dressRev = G.dressRev ?? 0; buildFlagMaterials(); buildTerrain(); buildRivers(); buildProps(); buildCities();
    rings = []; hoverRing = ring('#ffffff', 0.9, 0.97, 0.55);
    pathLine = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: '#fff4c2', size: 7, sizeAttenuation: false, depthTest: false, transparent: true })); pathLine.renderOrder = 5; pathLine.frustumCulled = false;
    rallyLine = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: '#ff2a1c', depthTest: false, transparent: true, side: THREE.DoubleSide })); rallyLine.renderOrder = 6; rallyLine.frustumCulled = false; rallyLine.visible = false; rallyKey = ''; rallyRing = ring('#ff2a1c', 0.78, 0.95, 0.95);
    root.add(hoverRing, pathLine, rallyLine, rallyRing);
    const home = center(map, G.map.starts[me]);
    Object.assign(cam, { x: home.x, z: home.z, tx: home.x, tz: home.z, dist: all ? 24 : 26, tdist: all ? 24 : 15, yaw: 0, tyaw: 0 });
  }
  const shared = new Set([barGeo, ...effects.geometries]);

  const v3 = new THREE.Vector3(), ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const unitAt = id => unitViews.get(id)?.m.position;
  function pick(px, py) { // 화면 좌표 → 타일. 타일 높이를 반영해 몇 번 다시 맞춘다
    ndc.set(px / innerWidth * 2 - 1, 1 - py / innerHeight * 2); ray.setFromCamera(ndc, camera);
    const { origin: o, direction: d } = ray.ray; if (d.y >= -0.01) return -1;
    let y = 0.2, id = -1;
    for (let i = 0; i < 3; i++) { const t = (y - o.y) / d.y; id = tileAt(G.map, o.x + d.x * t, o.z + d.z * t); if (id < 0) return -1; y = fogOf()[id] ? Math.min(0.7, groundY(id)) : 0; }
    return id;
  }
  function project(x, y, z) { v3.set(x, y, z).project(camera); return v3.z > 1 ? null : { x: (v3.x + 1) / 2 * innerWidth, y: (1 - v3.y) / 2 * innerHeight }; }
  function unitPose(u) {
    const a = center(G.map, u.tile), dom = UNITS[u.kind].dom, wetA = isWater(G.map, u.tile), stand = (x, z) => dom === 'sea' ? 0 : Math.max(-0.1, surf(x, z));
    if (!u.path.length || !u.progress) return { x: a.x, y: dom === 'air' || wetA ? groundY(u.tile) : stand(a.x, a.z), z: a.z, dir: null, afloat: !dom && wetA };
    const b = center(G.map, u.path[0]), t = u.progress, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, dir = Math.atan2(b.x - a.x, b.z - a.z), wetB = isWater(G.map, u.path[0]);
    if (dom === 'air') return { x, y: groundY(u.tile) + (groundY(u.path[0]) - groundY(u.tile)) * t, z, dir, afloat: false };
    // 배는 뱃머리가 땅에 닿는 물가에서 사람으로, 사람은 물가에서 배로 바뀐다
    const lean = wetA === wetB ? 0 : wetA ? 0.24 : -0.24, afloat = !dom && (wetA && wetB || (wetA || wetB) && surf(x + Math.sin(dir) * lean, z + Math.cos(dir) * lean) < 0);
    return { x, y: afloat ? 0 : stand(x, z), z, dir, afloat };
  }
  function frame(dt, { selected = [], hover = -1, rally = null, place = null }) {
    U.uTime.value += dt;
    const fog = fogOf(), k = 1 - Math.exp(-dt * 7); let changed = false;
    for (let i = 0; i < fog.length; i++) { const d = fog[i] / 2 - fogNow[i]; if (d) { fogNow[i] = Math.abs(d) < 0.004 ? fog[i] / 2 : fogNow[i] + d * k; changed = true; } }
    if (changed) fogTex.needsUpdate = true;
    const e = 1 - Math.exp(-dt * 11); cam.x += (cam.tx - cam.x) * e; cam.z += (cam.tz - cam.z) * e; cam.dist += (cam.tdist - cam.dist) * e; cam.yaw += (cam.tyaw - cam.yaw) * e;
    const pitch = THREE.MathUtils.mapLinear(cam.dist, 6, 55, 0.72, 1.12), flat = Math.cos(pitch) * cam.dist;
    camera.position.set(cam.x + Math.sin(cam.yaw) * flat, Math.sin(pitch) * cam.dist, cam.z + Math.cos(cam.yaw) * flat); camera.lookAt(cam.x, 0, cam.z); camera.updateMatrixWorld();
    for (const m of markMats) m.size = THREE.MathUtils.clamp(cam.dist * 0.034, 0.36, 1.1); // 멀리서도 읽히게
    const s = Math.min(48, cam.dist * 1.15), sx = Math.round(cam.x), sz = Math.round(cam.z);
    sun.position.set(sx - 22, 34, sz - 14); sun.target.position.set(sx, 0, sz);
    if (Math.abs(sun.shadow.camera.right - s) > 1.5) { Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 110 }); sun.shadow.camera.updateProjectionMatrix(); }
    if (dressRev !== (G.dressRev ?? 0)) redress();
    const walled = G.cities.map(ringSig).join(); if (cityRev !== G.cityRev || knownRev !== G.knownRev[me] || walled !== ringRev) { ringRev = walled; buildCities(); } moveWorks(); movePads(dt); showPlots(place, hover);
    for (const f of G.fx) if (f[0] > lastFx) onFx(f); if (G.fx.length) lastFx = Math.max(lastFx, G.fx.at(-1)[0]); effects.move(root, dt); moveCorpses(dt);
    const alive = new Set(), crowd = new Map(), sel = new Set(selected), cityTiles = new Set(G.cities.map(c => c.tile)), hot = new Set((G.battles ?? []).flatMap(b => b.t ?? [])); let ringN = 0, walk = { d: Infinity }; const teams = new Map(), keyOf = u => `${u.tile}/${u.progress ? u.path[0] ?? -1 : -1}/${u.owner}/${u.kind}`;
    for (const u of G.units) if (!u.in) { const k = keyOf(u), t = teams.get(k); if (t) { t.n++; t.hp += health(u); t.sel ||= sel.has(u.id); } else teams.set(k, { n: 1, hp: health(u), sel: sel.has(u.id), i: 0, dir: 0, spot: -1 }); }
    for (const u of G.units) {
      if (u.in) continue; alive.add(u.id); const seen = u.owner === me && !reveal || sees(u.tile); let v = unitViews.get(u.id); if (!v && !seen) continue;
      const p = unitPose(u), { afloat } = p; if (v && v.kind !== (afloat ? 'boat' : u.kind)) { const old = v; dropUnit(v); v = newUnitView(u, afloat, old); unitViews.set(u.id, v); } if (!v) unitViews.set(u.id, v = newUnitView(u, afloat));
      const m = v.m; m.visible = seen; v.bar.visible = false; if (v.tag) v.tag.visible = false; const team = teams.get(keyOf(u)), nth = team.i++; if (!seen) continue;
      const still = p.dir === null, inCity = still && cityTiles.has(u.tile), each = inCity || nth === 0; if (still && each) { team.spot = crowd.get(u.tile) ?? 0; crowd.set(u.tile, team.spot + 1); }
      const n = still ? team.spot : 0, many = inCity ? 1 : team.n, a = inCity ? Math.PI / 2 + (n % 6) * Math.PI / 3 : n * 2.1 + 0.9, off = inCity ? 0.8 : n ? 0.42 : 0; // 겹친 유닛은 둘레로 벌려 세운다
      if (u.hp < v.hp - 0.5) v.hit = 0.25; v.hp = u.hp; v.hit = Math.max(0, (v.hit ?? 0) - dt); v.atk += dt; const shake = v.hit ? Math.sin(v.hit * 70) * 0.035 : 0, dom = UNITS[u.kind].dom, foot = !dom && !afloat, ease = r => 1 - Math.exp(-dt * r);
      if (!still) v.aim = null; v.guard = Math.max(0, (v.guard ?? 0) - dt); const ready = still && v.aim && (v.atk < Math.max(3.2, (UNITS[u.kind].rate ?? 0) + 1.2) || v.guard > 0), ax = v.aim ? v.aim.x - p.x : 0, az = v.aim ? v.aim.z - p.z : 0, al = Math.hypot(ax, az) || 1; v.eng += ((ready ? 1 : 0) - v.eng) * ease(9);
      v.adv += ((ready && !inCity && foot && al < 2.2 ? REACH(u.kind) : 0) - v.adv) * ease(6); if (v.aim) { v.ux = ax / al; v.uz = az / al; }
      if (nth === 0) team.dir = m.rotation.y; const slot = many > 1 ? FORM[Math.min(10, many)][nth % Math.min(10, many)] : FORM[1][0], gap = !foot ? 0.62 : UNITS[u.kind].pack ? 0.52 : 0.42, sx_ = slot[0] * gap, sz_ = slot[1] * gap, fresh = v.fx === undefined, tx = Math.cos(team.dir) * sx_ + Math.sin(team.dir) * sz_, tz = -Math.sin(team.dir) * sx_ + Math.cos(team.dir) * sz_; v.fx = fresh ? tx : v.fx + (tx - v.fx) * ease(6); v.fz = fresh ? tz : v.fz + (tz - v.fz) * ease(6);
      const cx = p.x + Math.cos(a) * off, cz = p.z + Math.sin(a) * off; let x = cx + v.fx + shake + (v.ux ?? 0) * v.adv, z = cz + v.fz + (v.uz ?? 0) * v.adv, d = p.dir, bank = 0; if ((off || many > 1 || v.adv > 0.01) && foot) p.y = Math.max(-0.1, surf(x, z));
      if (ready) d = Math.atan2(ax, az) - (v.kind === 'frigate' || v.kind === 'galley' ? Math.PI / 2 : 0); // 옆에 대포가 달린 배는 옆구리를 보인다
      if (dom === 'air' && v.aim && v.atk < 2.4) { const w = v.atk / 2.4 * Math.PI * 2, far = al * 0.55, sx = az / al, sz = -ax / al, f = far * (1 - Math.cos(w)), g = Math.sin(w) * far * 0.6, df = Math.sin(w), dg = Math.cos(w) * 0.6; x += ax / al * f + sx * g; z += az / al * f + sz * g; d = Math.atan2(ax / al * df + sx * dg, az / al * df + sz * dg); bank = 0.45; } // 폭격기는 한 바퀴 돌아온다
      const size = many > 1 ? dom || afloat ? 1.1 : UNITS[u.kind].pack ? 1.05 : many > 6 ? 1.05 : 1.2 : inCity && !dom ? 1.25 : 1.65; if (m.scale.x !== size) m.scale.setScalar(size); if (v.f) v.f.visible = many < 2 || nth === 0;
      let lx = 0, lz = 0; const roll = dom === 'sea' || afloat ? 1 : 0; if (foot) { const [gx, gz] = slope(x, z, 0.22), sy = Math.sin(m.rotation.y), cy = Math.cos(m.rotation.y); lx = -Math.atan(gx * sy + gz * cy); lz = Math.atan(gx * cy - gz * sy); } else if (roll) { lx = Math.sin(U.uTime.value * 1.3 + u.id) * 0.035; lz = Math.sin(U.uTime.value * 1.7 + u.id * 2) * 0.05; } else lz = -bank; // 비탈에서는 땅을 따라 기울고, 물 위에서는 흔들린다
      const lim = v => THREE.MathUtils.clamp(v, -0.5, 0.5), stiff = foot && UNITS[u.kind].speed < 1 && !UNITS[u.kind].siege ? 0.45 : 1; m.rotation.x += (lim(lx) * stiff - m.rotation.x) * ease(12); m.rotation.z += (lim(lz) * stiff - m.rotation.z) * ease(dom === 'air' ? 4 : 12);
      const step_ = v.x === undefined ? 0 : Math.hypot(x - v.x, z - v.z); if (step_ < 0.8) v.dist += step_ / size; v.go += ((!still || step_ > dt * 0.15 ? 1 : 0) - v.go) * ease(10); v.x = x; v.z = z; if (foot && v.go > 0.5) { const d = Math.hypot(x - cam.x, z - cam.z); if (d < walk.d) walk = { d, x, z }; } v.kit.anim.set(v.dist, v.go, v.atk * Math.max(1, 1.6 / (UNITS[u.kind].rate || 2)), v.eng); // 빨리 때리는 유닛은 동작도 빠르다
     
      m.position.set(x, p.y, z); if (dom === 'air') m.position.y += Math.sin(U.uTime.value * 2 + u.id) * 0.05;
      if (d !== null) { d -= m.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); m.rotation.y += d * ease(dom === 'sea' ? 5 : 11); }
      const hp = many > 1 ? team.hp / many : health(u), lift = dom === 'air' ? 1.95 : 0.82, zoom = Math.max(1, cam.dist / 16); if (many > 1 && nth === 0) { const tm = tagMat(u.owner, many); if (!v.tag) root.add(v.tag = new THREE.Sprite(tm)); v.tag.material = tm; v.tag.renderOrder = 8; v.tag.visible = true; v.tag.position.set(cx, p.y + lift + 0.3 * zoom, cz); v.tag.scale.set(0.5 * zoom, 0.28 * zoom, 1); }
      if ((hp < 0.99 && !hot.has(u.tile) || (many > 1 ? team.sel : sel.has(u.id))) && (many < 2 || nth === 0)) { v.bar.visible = true; const h = Math.max(0.02, hp), g = v.bar.children[1]; g.material = barMats[h > 0.6 ? 1 : h > 0.3 ? 2 : 3]; g.scale.set(0.48 * h, 0.038, 1); g.position.x = -0.24 * (1 - h); many > 1 ? v.bar.position.set(cx, p.y + lift, cz) : v.bar.position.set(x, m.position.y + lift, z); v.bar.quaternion.copy(camera.quaternion); v.bar.scale.setScalar(zoom); }
      if (many > 1 ? team.sel && nth === 0 : sel.has(u.id)) { let r = rings[ringN]; if (!r) { rings.push(r = ring('#fff4c2', 0.84, 0.95, 0.95)); root.add(r); } ringN++; r.visible = true; r.position.set(many > 1 ? cx : x, p.y + 0.06, many > 1 ? cz : z); r.scale.setScalar((many > 1 ? 0.95 : 0.6) + Math.sin(U.uTime.value * 4) * 0.02); }
    }
    for (let i = ringN; i < rings.length; i++) rings[i].visible = false;
    for (const [id, v] of unitViews) if (!alive.has(id)) {
      unitViews.delete(id); if (!doomed.has(id) || !v.m.visible || corpses.length > 40) { dropUnit(v); continue; }
      const dom = v.kind === 'boat' ? 'sea' : UNITS[v.kind].dom; root.remove(v.bar); if (v.tag) root.remove(v.tag); if (v.f) { v.m.remove(v.f); flags.delete(v.f); v.f = null; } corpses.push({ v, t: -0.25, y: v.m.position.y, sea: dom === 'sea', air: dom === 'air', hull: ['catapult', 'cannon', 'artillery', 'tank', 'mbt', 'mech', 'rocket', 'settler'].includes(v.kind) });
    }
    doomed.clear(); if (walk.d < Infinity && U.uTime.value > stepAt) { stepAt = U.uTime.value + 0.36; hear('walk', walk.x, walk.z); } // 걷는 소리는 가장 가까운 부대 하나만
    for (const f of flags) f.rotation.y = cam.yaw - f.parent.rotation.y;
    const su = selected.length ? G.units.find(u => u.id === selected[0]) : null; pathLine.visible = !!su && su.path.length > 0;
    if (pathLine.visible) { pathLine.geometry.dispose(); pathLine.geometry = new THREE.BufferGeometry().setFromPoints(su.path.map(t => { const c = center(G.map, t); return new THREE.Vector3(c.x, (fog[t] ? groundY(t) : 0) + 0.1, c.z); })); }
    rallyLine.visible = rallyRing.visible = !!rally; if (rally) { const key = rally.join(); if (key !== rallyKey) { rallyKey = key; dashes(...rally); const c = center(G.map, rally[1]); rallyRing.position.set(c.x, Math.max(0, groundY(rally[1])) + 0.08, c.z); } }
    hoverRing.visible = hover >= 0; if (hover >= 0) { const c = center(G.map, hover); hoverRing.position.set(c.x, (fog[hover] ? Math.min(0.7, groundY(hover)) : 0) + 0.05, c.z); }
    renderer.render(scene, camera);
  }
  function resize() { renderer.setSize(innerWidth, innerHeight, false); canvas.style.height = innerHeight + 'px'; camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
  resize();
  return {
    load, frame, launch, pick, unitAt, project, resize, cam, unitPose, groundY, renderer,
    toggleGrid: () => (U.uLines.value = U.uLines.value ? 0 : 1),
    clampCam() { const { map } = G; cam.tx = THREE.MathUtils.clamp(cam.tx, 0, map.w * SQ3); cam.tz = THREE.MathUtils.clamp(cam.tz, 0, map.h * 1.5); cam.tdist = THREE.MathUtils.clamp(cam.tdist, 6, 62); },
  };
}
