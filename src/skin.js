// 건물 무늬: 벽돌, 돌, 나무판, 기와, 유리창을 셰이더로 그린다. aTex는 재료 번호(models.js), uv는 면에 맞춘 좌표
export function skinned(sh) {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aTex; varying vec3 vSkin;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkin = vec3(uv, aTex);');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
    varying vec3 vSkin;
    float grain(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    // size: 한 장의 크기, gap: 줄눈 굵기, shift: 한 줄 걸러 어긋나는 정도. x = 줄눈, y = 장마다 다른 값
    vec2 tiles(vec2 p, vec2 size, float gap, float shift){ vec2 q = p / size; float row = floor(q.y); q.x += mod(row, 2.0) * shift; vec2 id = floor(q), f = fract(q), e = min(f, 1.0 - f) * size, w = fwidth(p) * 0.75 + 1e-5;
      float line = 1.0 - min(smoothstep(gap - w.x, gap + w.x, e.x), smoothstep(gap - w.y, gap + w.y, e.y)); return vec2(line, grain(id)); }`)
    .replace('#include <color_fragment>', `#include <color_fragment>
    { float kind = floor(vSkin.z + 0.5); vec2 p = vSkin.xy; vec3 base = diffuseColor.rgb; float px = max(fwidth(p.x), fwidth(p.y));
      if (kind == 1.0) { vec2 t = tiles(p, vec2(0.042, 0.018), 0.0017, 0.5); float a = 1.0 - smoothstep(0.004, 0.013, px); base *= mix(1.0, 0.8 + 0.4 * t.y, a); base = mix(base, vec3(0.62, 0.55, 0.47), t.x * a * 0.75); }
      else if (kind == 2.0) { vec2 t = tiles(p, vec2(0.066, 0.036), 0.0016, 0.5); float a = 1.0 - smoothstep(0.007, 0.022, px); base *= mix(1.0, 0.88 + 0.2 * t.y, a); base *= 1.0 - t.x * a * 0.42; }
      else if (kind == 3.0) { vec2 t = tiles(p, vec2(0.022, 0.31), 0.0011, 0.37); float a = 1.0 - smoothstep(0.004, 0.013, px); base *= mix(1.0, 0.78 + 0.4 * t.y + 0.1 * sin(p.y * 190.0 + t.y * 20.0), a); base *= 1.0 - t.x * a * 0.55; }
      else if (kind == 4.0) { float a = 1.0 - smoothstep(0.004, 0.014, px); vec2 q = p / vec2(0.026, 0.024); q.x += mod(floor(q.y), 2.0) * 0.5; vec2 f = fract(q); float lap = smoothstep(0.0, 0.35, f.y) * (1.0 - 0.35 * smoothstep(0.55, 1.0, abs(f.x * 2.0 - 1.0))); base *= mix(1.0, (0.62 + 0.5 * lap) * (0.9 + 0.2 * grain(floor(q))), a); }
      else if (kind == 5.0) { vec2 t = tiles(p, vec2(0.036, 0.04), 0.0022, 0.0); float a = 1.0 - smoothstep(0.005, 0.017, px); base *= mix(1.0, 0.75 + 0.45 * t.y, a); base = mix(base, vec3(0.88, 0.92, 0.94), t.x * a * 0.8); }
      diffuseColor.rgb = base; }`);
}
