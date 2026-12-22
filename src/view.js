// 3D 화면. 게임 상태를 읽기만 하고 바꾸지 않는다.
import * as THREE from 'three';
import { MODELS, unitGeometry, cityGeometry, flagAt } from './models.js';
import { center, cornerOffset, neighbor, tileAt, SQ3 } from './hex.js';
import { T, RESOURCES, isWater, edgeKey } from './mapgen.js';
import { noise2, makeRng } from './rng.js';
import { UNITS } from './data.js';
import { flagCanvas } from './flags.js';

const COL = { [T.OCEAN]: '#27506b', [T.COAST]: '#c9b98a', [T.LAKE]: '#8fa27a', [T.GRASS]: '#6fa544', [T.PLAINS]: '#b5ab52', [T.DESERT]: '#e0c587', [T.TUNDRA]: '#a3a288', [T.SNOW]: '#eef3f6' };
const FOG_COLOR = '#1b2733';
const SUB = 4, CHUNK = 12, AREA = 24; // 화면 밖 조각은 그리지 않도록 지형과 소품을 나눠 담는다

export function createView(canvas) {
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
  let G, me, root, fogTex, fogNow, heights, unitViews = new Map(), rings, hoverRing, pathLine, disposables = [], flagMats, borderMats, borders, flags, cityViews, geoms, cityRev, knownRev, propMat, propAt, cleared, hidden, reveal = null, lastFx = 0;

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
    let pos = [], col = []; const chunks = new Map(), c0 = new THREE.Color(), c1 = new THREE.Color(), rock = new THREE.Color('#857b70'), snow = new THREE.Color('#f4f7fa'), seabed = new THREE.Color('#2f6f86');
    const colors = Object.fromEntries(Object.entries(COL).map(([k, v]) => [k, new THREE.Color(v)]));
    for (let id = 0; id < n; id++) {
      const key = (id % map.w / CHUNK | 0) + ',' + ((id / map.w | 0) / CHUNK | 0); if (!chunks.has(key)) chunks.set(key, [[], []]); [pos, col] = chunks.get(key);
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
      for (let k = 0; k < 6; k++) {
        const v = []; for (let i = 0; i <= SUB; i++) { v[i] = []; for (let j = 0; i + j <= SUB; j++) v[i][j] = vert(k, i, j); }
        for (let i = 0; i < SUB; i++) for (let j = 0; i + j < SUB; j++) { tri(v[i][j], v[i + 1][j], v[i][j + 1]); if (i + j < SUB - 1) tri(v[i + 1][j], v[i + 1][j + 1], v[i][j + 1]); }
      }
    }
    const ground = lambert({ vertexColors: true }, { grid: true });
    for (const [p, c] of chunks.values()) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.computeVertexNormals(); const m = new THREE.Mesh(g, ground); m.receiveShadow = m.castShadow = true; root.add(m); }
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
  function buildProps() {
    const { map } = G, rng = makeRng(map.seed + 77), lists = {}, tiles = {};
    const put = (id, key, x, y, z, s, r) => { (tiles[key] ??= []).push(id); (lists[key] ??= []).push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r), new THREE.Vector3(s, s, s))); };
    for (let id = 0; id < map.terrain.length; id++) {
      const o = center(map, id), res = RESOURCES[map.resource[id]], shown = !!res;
      if (map.feature[id]) for (let i = 0; i < 9; i++) {
        const a = i * 2.4 + rng.next(), d = Math.sqrt((i + 0.6) / 9) * 0.74; if (d < 0.38 || (shown && Math.sin(a) > 0.2 && d < 0.6)) continue; // 가운데는 유닛 자리
        const dx = Math.cos(a) * d, dz = Math.sin(a) * d; put(id, map.feature[id] === 2 ? 'palm' : 'pine', o.x + dx, groundAt(id, dx, dz) - 0.02, o.z + dz, rng.range(0.8, 1.25), rng.next() * 6);
      }
      if (shown) { const dx = isWater(map, id) ? 0 : 0.1, dz = isWater(map, id) ? 0 : 0.48; put(id, res.key, o.x + dx, isWater(map, id) ? 0 : groundAt(id, dx, dz), o.z + dz, 1, rng.range(-0.5, 0.5)); }
    }
    propAt = new Map(); cleared = new Set(); hidden = [];
    for (const key in lists) {
      const g = MODELS[key](), groups = new Map(), era = RESOURCES.find(r => r?.key === key)?.era ?? 0; tiles[key].forEach((id, i) => { const a = (id % map.w / AREA | 0) + ',' + ((id / map.w | 0) / AREA | 0); if (!groups.has(a)) groups.set(a, []); groups.get(a).push(i); });
      for (const list of groups.values()) {
        const m = new THREE.InstancedMesh(g, propMat, list.length); list.forEach((n, i) => { m.setMatrixAt(i, lists[key][n]); const id = tiles[key][n]; if (!propAt.has(id)) propAt.set(id, []); propAt.get(id).push([m, i]); });
        m.computeBoundingSphere(); m.castShadow = m.receiveShadow = true; if (era) { m.visible = false; hidden.push([era, m]); } root.add(m);
      }
    }
  }
  // 깃발은 국가별 도안을 그대로 그린 천. 항상 보는 쪽을 향한다.
  function makeFlag(owner, width, top) {
    let g = geoms.get('flag' + width); if (!g) { g = new THREE.PlaneGeometry(width, width * 2 / 3, 8, 1).translate(width / 2, 0, 0); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) / width * 6) * width * 0.05); geoms.set('flag' + width, g); }
    const m = new THREE.Mesh(g, flagMats[owner]); m.position.y = top - width / 3; flags.add(m); return m;
  }
  function buildFlagMaterials() {
    flagMats = G.nations.map(n => { const t = new THREE.CanvasTexture(flagCanvas(n)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return fogged(new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide, toneMapped: false })); });
  }
  function hideProps(tile) { // 도시가 들어선 칸의 나무와 자원 모형을 치운다
    if (cleared.has(tile)) return; cleared.add(tile); const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const [m, i] of propAt.get(tile) ?? []) { m.setMatrixAt(i, zero); m.instanceMatrix.needsUpdate = true; }
  }
  // 바뀐 도시와 국경만 다시 만든다
  function buildCities() {
    cityRev = G.cityRev; knownRev = G.knownRev[me]; const alive = new Set(), tiles = G.nations.map(() => []);
    for (const c of G.cities) {
      if (!knows(c)) continue; alive.add(c.id); tiles[c.owner].push(...c.territory); hideProps(c.tile);
      const era = G.S[c.owner].era, sig = [c.owner, era, Math.min(16, c.pop), c.b.includes('walls'), c.b.includes('bunker')].join(), old = cityViews.get(c.id); if (old?.sig === sig) continue; if (old) dropCity(old);
      const o = center(G.map, c.tile), m = new THREE.Mesh(cityGeometry(c, G.nations[c.owner], era), propMat); m.position.set(o.x, groundY(c.tile), o.z); m.castShadow = m.receiveShadow = true; const f = makeFlag(c.owner, 0.46, 1.14); m.add(f); root.add(m); cityViews.set(c.id, { m, f, sig });
    }
    for (const [id, v] of cityViews) if (!alive.has(id)) { dropCity(v); cityViews.delete(id); }
    tiles.forEach((t, i) => { const sig = t.length + ':' + t.reduce((a, x) => (a * 31 + x) | 0, 7), old = borders[i]; if (old?.sig === sig) return; if (old?.m) { root.remove(old.m); old.m.geometry.dispose(); } borders[i] = { sig, m: t.length ? buildBorder(t, G.nations[i].color) : null }; });
    for (const [era, m] of hidden) m.visible = reveal || G.S[me].era >= era;
  }
  function dropCity(v) { root.remove(v.m); flags.delete(v.f); v.m.geometry.dispose(); }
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
  function newUnitView(u, afloat) {
    const kind = afloat ? 'boat' : u.kind, m = new THREE.Mesh(unitGeom(kind, u.owner), propMat), at = flagAt(kind); m.scale.setScalar(1.65); m.castShadow = true;
    const f = at ? makeFlag(u.owner, 0.24, at[1]) : null; if (f) { f.position.x = at[0]; f.position.z = at[2]; m.add(f); }
    const bar = new THREE.Group(); bar.add(new THREE.Mesh(barGeo, barMats[0]), new THREE.Mesh(barGeo, barMats[1])); bar.children[0].scale.set(0.5, 0.055, 1); bar.children[1].position.z = 0.002; bar.children.forEach((x, i) => { x.renderOrder = 6 + i; }); root.add(bar); root.add(m);
    return { m, f, bar, kind, hp: u.hp };
  }
  function dropUnit(v) { root.remove(v.m, v.bar); if (v.f) flags.delete(v.f); }

  // ---------- 전투 효과 ----------
  const shots = [], puffGeo = new THREE.IcosahedronGeometry(0.1, 0), barGeo = new THREE.PlaneGeometry(1, 1);
  const puffMats = ['#fff1c4', '#ffb347', '#8d8880'].map(color => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, toneMapped: false }));
  const barMats = ['#1a1410', '#7fd35a', '#f0b13c', '#e2503a'].map(color => new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, toneMapped: false }));
  function addShot([, from, to, kind]) {
    if (shots.length > 60 || (!sees(from) && !sees(to))) return; const a = center(G.map, from), b = center(G.map, to), lift = 0.5, m = new THREE.Mesh(puffGeo, puffMats[kind === 0 || kind === 1 ? 0 : 1]); m.scale.setScalar(kind >= 2 ? 0.8 : 0.45);
    shots.push({ m, t: 0, life: kind === 1 || kind === 2 ? 0.45 : 0.16, a: [a.x, groundY(from) + lift, a.z], b: [b.x, groundY(to) + 0.35, b.z], arc: kind === 1 ? 0.8 : kind === 2 ? 0.45 : 0.05, kind }); root.add(m);
  }
  function moveShots(dt) {
    for (let i = shots.length - 1; i >= 0; i--) {
      const s = shots[i]; s.t += dt / s.life; if (s.t >= 1) { if (s.kind === 9 || s.kind === undefined) { root.remove(s.m); shots.splice(i, 1); continue; } s.t = 0; s.life = s.kind >= 2 ? 0.5 : 0.25; s.big = s.kind >= 2 ? 3.2 : 1.6; s.a = s.b; s.arc = s.kind >= 2 ? 0.25 : 0; s.kind = 9; s.m.material = puffMats[s.big > 2 ? 1 : 0]; }
      const k = s.t; s.m.position.set(s.a[0] + (s.b[0] - s.a[0]) * k, s.a[1] + (s.b[1] - s.a[1]) * k + (s.kind === 9 ? s.arc * k : Math.sin(k * Math.PI) * s.arc), s.a[2] + (s.b[2] - s.a[2]) * k); if (s.kind === 9) { s.m.scale.setScalar(s.big * Math.sin(Math.min(1, k * 1.1 + 0.15) * Math.PI)); if (s.big > 2 && k > 0.5) s.m.material = puffMats[2]; }
    }
  }
  function ring(color, inner, outer, opacity) {
    const m = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 6, 1, Math.PI / 6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, side: THREE.DoubleSide }));
    m.renderOrder = 5; m.visible = false; return m;
  }

  // all: 모든 곳을 보여 준다(메뉴 배경)
  function load(game, player, all = false) {
    if (root) { scene.remove(root); root.traverse(o => o.geometry && !shared.has(o.geometry) && o.geometry.dispose()); for (const g of geoms.values()) g.dispose(); disposables.forEach(m => { m.map?.dispose(); m.dispose(); }); fogTex.dispose(); }
    disposables = []; unitViews = new Map(); geoms = new Map(); cityViews = new Map(); borders = []; borderMats = {}; shots.length = 0; G = game; me = player; reveal = all ? new Uint8Array(G.owner.length).fill(2) : null; lastFx = G.tick; root = new THREE.Group(); scene.add(root);
    const { map } = G; fogNow = new Float32Array(map.w * map.h);
    fogTex = new THREE.DataTexture(fogNow, map.w, map.h, THREE.RedFormat, THREE.FloatType); fogTex.needsUpdate = true;
    U.uFog.value = fogTex; U.uGrid.value.set(map.w, map.h); U.uLines.value = all ? 0.25 : 1; flags = new Set(); propMat = lambert({ vertexColors: true });
    buildFlagMaterials(); buildTerrain(); buildRivers(); buildProps(); buildCities();
    rings = []; hoverRing = ring('#ffffff', 0.9, 0.97, 0.55);
    pathLine = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: '#fff4c2', size: 7, sizeAttenuation: false, depthTest: false, transparent: true })); pathLine.renderOrder = 5; pathLine.frustumCulled = false;
    root.add(hoverRing, pathLine);
    const home = center(map, G.map.starts[me]);
    Object.assign(cam, { x: home.x, z: home.z, tx: home.x, tz: home.z, dist: all ? 24 : 26, tdist: all ? 24 : 15, yaw: 0, tyaw: 0 });
  }
  const shared = new Set([puffGeo, barGeo]);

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
    const a = center(G.map, u.tile), ya = groundY(u.tile);
    if (!u.path.length || !u.progress) return { x: a.x, y: ya, z: a.z, dir: null };
    const b = center(G.map, u.path[0]), t = u.progress; return { x: a.x + (b.x - a.x) * t, y: ya + (groundY(u.path[0]) - ya) * t, z: a.z + (b.z - a.z) * t, dir: Math.atan2(b.x - a.x, b.z - a.z) };
  }
  function frame(dt, { selected = [], hover = -1 }) {
    U.uTime.value += dt;
    const fog = fogOf(), k = 1 - Math.exp(-dt * 7); let changed = false;
    for (let i = 0; i < fog.length; i++) { const d = fog[i] / 2 - fogNow[i]; if (d) { fogNow[i] = Math.abs(d) < 0.004 ? fog[i] / 2 : fogNow[i] + d * k; changed = true; } }
    if (changed) fogTex.needsUpdate = true;
    const e = 1 - Math.exp(-dt * 11); cam.x += (cam.tx - cam.x) * e; cam.z += (cam.tz - cam.z) * e; cam.dist += (cam.tdist - cam.dist) * e; cam.yaw += (cam.tyaw - cam.yaw) * e;
    const pitch = THREE.MathUtils.mapLinear(cam.dist, 6, 55, 0.72, 1.12), flat = Math.cos(pitch) * cam.dist;
    camera.position.set(cam.x + Math.sin(cam.yaw) * flat, Math.sin(pitch) * cam.dist, cam.z + Math.cos(cam.yaw) * flat); camera.lookAt(cam.x, 0, cam.z); camera.updateMatrixWorld();
    const s = Math.min(48, cam.dist * 1.15), sx = Math.round(cam.x), sz = Math.round(cam.z);
    sun.position.set(sx - 22, 34, sz - 14); sun.target.position.set(sx, 0, sz);
    if (Math.abs(sun.shadow.camera.right - s) > 1.5) { Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 110 }); sun.shadow.camera.updateProjectionMatrix(); }
    if (cityRev !== G.cityRev || knownRev !== G.knownRev[me]) buildCities();
    for (const f of G.fx) if (f[0] > lastFx) addShot(f); if (G.fx.length) lastFx = Math.max(lastFx, G.fx.at(-1)[0]); moveShots(dt);
    const alive = new Set(), crowd = new Map(), sel = new Set(selected), cityTiles = new Set(G.cities.map(c => c.tile)); let ringN = 0;
    for (const u of G.units) {
      alive.add(u.id); const seen = u.owner === me && !reveal || sees(u.tile); let v = unitViews.get(u.id); if (!v && !seen) continue;
      const afloat = !UNITS[u.kind].dom && isWater(G.map, u.tile); if (v && v.kind !== (afloat ? 'boat' : u.kind)) { const r = v.m.rotation.y; dropUnit(v); v = newUnitView(u, afloat); v.m.rotation.y = r; unitViews.set(u.id, v); } if (!v) unitViews.set(u.id, v = newUnitView(u, afloat));
      const m = v.m; m.visible = seen; v.bar.visible = false; if (!seen) continue;
      const p = unitPose(u), still = p.dir === null, n = still ? crowd.get(u.tile) ?? 0 : 0; if (still) crowd.set(u.tile, n + 1);
      const inCity = still && cityTiles.has(u.tile), a = n * 2.1 + 0.9, off = inCity ? 0.62 : n ? 0.42 : 0; // 겹친 유닛은 둘레로 벌려 세운다
      if (u.hp < v.hp - 0.5) v.hit = 0.25; v.hp = u.hp; v.hit = Math.max(0, (v.hit ?? 0) - dt); const shake = v.hit ? Math.sin(v.hit * 70) * 0.05 : 0, x = p.x + Math.cos(a) * off + shake, z = p.z + Math.sin(a) * off;
      m.position.set(x, p.y + (still || UNITS[u.kind].dom || afloat ? 0 : Math.abs(Math.sin(U.uTime.value * 9)) * 0.05), z); if (UNITS[u.kind].dom === 'air') m.position.y += Math.sin(U.uTime.value * 2 + u.id) * 0.05;
      let d = p.dir; if (still && u.last !== undefined && v.face !== undefined) d = v.face; if (d !== null) { d -= m.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); m.rotation.y += d * Math.min(1, dt * 10); }
      if (u.hp < 99 || sel.has(u.id)) { v.bar.visible = true; const h = Math.max(0.02, u.hp / 100), g = v.bar.children[1]; g.material = barMats[h > 0.6 ? 1 : h > 0.3 ? 2 : 3]; g.scale.set(0.48 * h, 0.038, 1); g.position.x = -0.24 * (1 - h); v.bar.position.set(x, m.position.y + (UNITS[u.kind].dom === 'air' ? 1.95 : 0.82), z); v.bar.quaternion.copy(camera.quaternion); v.bar.scale.setScalar(Math.max(1, cam.dist / 16)); }
      if (sel.has(u.id)) { let r = rings[ringN]; if (!r) { rings.push(r = ring('#fff4c2', 0.84, 0.95, 0.95)); root.add(r); } ringN++; r.visible = true; r.position.set(x, p.y + 0.06, z); r.scale.setScalar(0.6 + Math.sin(U.uTime.value * 4) * 0.02); }
    }
    for (let i = ringN; i < rings.length; i++) rings[i].visible = false;
    for (const [id, v] of unitViews) if (!alive.has(id)) { dropUnit(v); unitViews.delete(id); }
    for (const f of flags) f.rotation.y = cam.yaw - f.parent.rotation.y;
    const su = selected.length ? G.units.find(u => u.id === selected[0]) : null; pathLine.visible = !!su && su.path.length > 0;
    if (pathLine.visible) { pathLine.geometry.dispose(); pathLine.geometry = new THREE.BufferGeometry().setFromPoints(su.path.map(t => { const c = center(G.map, t); return new THREE.Vector3(c.x, (fog[t] ? groundY(t) : 0) + 0.1, c.z); })); }
    hoverRing.visible = hover >= 0; if (hover >= 0) { const c = center(G.map, hover); hoverRing.position.set(c.x, (fog[hover] ? Math.min(0.7, groundY(hover)) : 0) + 0.05, c.z); }
    renderer.render(scene, camera);
  }
  function resize() { renderer.setSize(innerWidth, innerHeight, false); canvas.style.height = innerHeight + 'px'; camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
  resize();
  return {
    load, frame, pick, unitAt, project, resize, cam, unitPose, groundY, renderer,
    toggleGrid: () => (U.uLines.value = U.uLines.value ? 0 : 1),
    clampCam() { const { map } = G; cam.tx = THREE.MathUtils.clamp(cam.tx, 0, map.w * SQ3); cam.tz = THREE.MathUtils.clamp(cam.tz, 0, map.h * 1.5); cam.tdist = THREE.MathUtils.clamp(cam.tdist, 6, 62); },
  };
}
