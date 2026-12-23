// 국기 도안. 화면 표시(SVG)와 3D 깃발(캔버스)이 같은 도형을 쓰므로 항상 똑같이 보인다. 크기 30×20.
const ART = [
  [['poly', 0, 7, 30, 7, 30, 13, 0, 13]],
  [['poly', 0, 0, 10, 0, 10, 20, 0, 20]],
  [['circle', 15, 10, 5]],
  [['poly', 0, 0, 14, 10, 0, 20]],
  [['poly', 0, 20, 30, 0, 30, 7, 10, 20]],
  [['poly', 12, 0, 18, 0, 18, 7, 30, 7, 30, 13, 18, 13, 18, 20, 12, 20, 12, 13, 0, 13, 0, 7, 12, 7]],
  [['poly', 0, 0, 15, 0, 15, 10, 30, 10, 30, 20, 15, 20, 15, 10, 0, 10]],
  [['poly', 0, 0, 30, 0, 30, 4, 0, 4], ['poly', 0, 16, 30, 16, 30, 20, 0, 20]],
  [['poly', 0, 0, 30, 0, 0, 20]],
  [['poly', 10, 0, 20, 0, 20, 20, 10, 20]],
  [['poly', 15, 2, 27, 10, 15, 18, 3, 10]],
  [['poly', 0, 0, 5, 0, 15, 7, 25, 0, 30, 0, 30, 3, 20, 10, 30, 17, 30, 20, 25, 20, 15, 13, 5, 20, 0, 20, 0, 17, 10, 10, 0, 3]],
  [['poly', 0, 0, 30, 0, 30, 10, 0, 10]],
  [['circle', 9, 10, 4], ['poly', 18, 0, 22, 0, 22, 20, 18, 20]],
  [['poly', 15, 3, 17, 8, 22, 8, 18, 11.5, 19.5, 17, 15, 13.6, 10.5, 17, 12, 11.5, 8, 8, 13, 8]],
  [['poly', 0, 20, 15, 6, 30, 20]],
  [['poly', 0, 0, 6, 0, 6, 20, 0, 20], ['poly', 24, 0, 30, 0, 30, 20, 24, 20]],
  [['poly', 0, 5, 30, 5, 30, 8, 0, 8], ['poly', 0, 12, 30, 12, 30, 15, 0, 15]],
  [['circle', 7, 10, 3], ['circle', 15, 10, 3], ['circle', 23, 10, 3]],
  [['poly', 0, 0, 12, 0, 12, 10, 0, 10], ['circle', 22, 14, 3]],
  [['poly', 0, 0, 15, 10, 30, 0, 30, 7, 15, 17, 0, 7]],
  [['poly', 0, 0, 10, 0, 20, 20, 10, 20]],
  [['poly', 11, 4, 19, 4, 19, 11, 15, 16, 11, 11]],
  [['poly', 0, 14, 30, 14, 30, 20, 0, 20], ['circle', 15, 7, 4]],
  [['poly', 0, 4, 12, 10, 0, 16], ['poly', 30, 4, 18, 10, 30, 16]],
  [['poly', 0, 0, 15, 0, 15, 20, 0, 20], ['poly', 21, 6, 26, 10, 21, 14, 18, 10]],
];
export const FLAG_COUNT = ART.length;
const clothSvg = n => `<rect width="30" height="20" fill="${n.color}"/>` + ART[n.flag].map(([k, ...v]) => k === 'circle' ? `<circle cx="${v[0]}" cy="${v[1]}" r="${v[2]}" fill="${n.sub}"/>` : `<polygon points="${v.join(' ')}" fill="${n.sub}"/>`).join('');
// 식민지와 보호국은 왼쪽 위에 종주국 국기(canton)를 작게 넣는다
export function flagSvg(n) {
  const c = n.canton;
  return `<svg class="flag" viewBox="0 0 30 20" aria-hidden="true">${clothSvg(n.cloth ?? n)}${c ? `<g transform="scale(.5)">${clothSvg(c)}</g>` : ''}</svg>`;
}
export function flagCanvas(n, scale = 8) {
  const c = document.createElement('canvas'); c.width = 30 * scale; c.height = 20 * scale;
  const g = c.getContext('2d'); g.scale(scale, scale); const box = (color, ...r) => { g.fillStyle = color; g.fillRect(...r); };
  const cloth = n => { box(n.color, 0, 0, 30, 20); g.fillStyle = n.sub; for (const [k, ...v] of ART[n.flag]) { g.beginPath(); if (k === 'circle') g.arc(v[0], v[1], v[2], 0, 7); else for (let i = 0; i < v.length; i += 2) g.lineTo(v[i], v[i + 1]); g.fill(); } };
  cloth(n.cloth ?? n); if (n.canton) { g.save(); g.scale(0.5, 0.5); cloth(n.canton); g.restore(); }
  return c;
}
