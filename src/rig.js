// 유닛 움직임. 모형의 점마다 "어느 축으로 어떻게 움직이는 부품인지"를 적어 두고 그래픽 카드에서 돌린다.
// 모형 하나가 한 번에 그려지므로 다리, 바퀴, 무기를 따로 만들 때보다 훨씬 가볍다.
import * as THREE from 'three';

// 부품 종류. aRig = [종류, k, m, w], aPiv = 회전축이 지나는 점
export const R = {
  STILL: 0,
  LEG: 1, //    다리: k 걸음 차례, m 걸음 빠르기, w 흔드는 폭. 중간에서 무릎이 굽는다
  WHEEL: 2, //  바퀴: m 반지름. 간 거리만큼 구른다
  SWING: 3, //  휘두르는 팔과 무기: k 세기 (음수면 들어 올리기만 한다)
  LEVEL: 4, //  세워 든 창: 싸울 때 앞으로 눕히고 찌른다
  AIM: 5, //    겨누는 무기: k 쉬는 각도, m 시위를 당기는 정도, w 1 화살, 2 총구 불꽃
  RECOIL: 6, // 포신: k 뒤로 밀리는 거리
  THROW: 7, //  투석기 팔: w 1이면 던진 뒤 사라지는 돌
  SPIN: 8, //   프로펠러
  FLASH: 9, //  포구 불꽃: k 늦게 터지는 시간
  TREAD: 10, // 무한궤도: k 칸 간격, 양수면 앞으로 음수면 뒤로
  ROW: 11, //   노: k 왼쪽 -1, 오른쪽 1
  SWAY: 12, //  꼬리
};
// 묶음 종류. aGrp = [x, z, 종류, 차례(0~1)]
export const GROUP = { NONE: 0, FOOT: 1, SHOOTER: 2, HORSE: 3, WAGON: 4, GUN: 5, POLE: 6 };

const each = (list, fn) => { for (const g of list) fn(g, g.attributes.position.count); return list; };
const fill = (g, n, name, v) => { const a = new Float32Array(n * v.length); for (let i = 0; i < n; i++) a.set(v, i * v.length); g.setAttribute(name, new THREE.BufferAttribute(a, v.length)); };
export const rig = (type, pivot, list, k = 0, m = 0, w = 0) => each([list].flat(9), (g, n) => { fill(g, n, 'aRig', [type, k, m, w]); fill(g, n, 'aPiv', pivot); });
export const put = (list, x, y, z) => each([list].flat(9), g => { g.translate(x, y, z); const p = g.attributes.aPiv; if (p) for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + x, p.getY(i) + y, p.getZ(i) + z); });
export const group = (list, type, x, z, phase = 0) => each(put(list, x, 0, z), (g, n) => fill(g, n, 'aGrp', [x, z, type, phase]));
export const finish = list => each([list].flat(9), (g, n) => { if (!g.attributes.aRig) rig(R.STILL, [0, 0, 0], g); if (!g.attributes.aGrp) fill(g, n, 'aGrp', [0, 0, 0, 0]); });

// uAnim = [간 거리, 걷는 정도 0~1, 때린 뒤 지난 초, 싸울 태세 0~1], uFall 쓰러진 정도 0~1
const HEAD = `
attribute vec4 aRig; attribute vec3 aPiv; attribute vec4 aGrp; uniform vec4 uAnim; uniform float uFall; uniform float uClock;
vec3 rx(vec3 v, float a){ float s=sin(a), c=cos(a); return vec3(v.x, c*v.y-s*v.z, s*v.y+c*v.z); }
vec3 rz(vec3 v, float a){ float s=sin(a), c=cos(a); return vec3(c*v.x-s*v.y, s*v.x+c*v.y, v.z); }
float hump(float t, float a, float b, float c, float d){ return smoothstep(a,b,t)*(1.0-smoothstep(c,d,t)); }
vec3 pose(vec3 p){
  float ty=aRig.x+0.5, k=aRig.y, m=aRig.z, w=aRig.w, ph=aGrp.w*6.2832, go=uAnim.y, d=uAnim.x, en=uAnim.w, t=uAnim.z-aGrp.w*0.25; vec3 q=p-aPiv; float on=1.0;
  if(ty<1.0){}
  else if(ty<2.0){ float s=d*m+ph+k, kn=aPiv.y*0.5; if(q.y<-kn){ q.y+=kn; q=rx(q,max(0.0,cos(s))*1.2*go); q.y-=kn; } q=rx(q,-sin(s)*w*go); }
  else if(ty<3.0) q=rx(q,d/m);
  else if(ty<4.0){ if(k<0.0) q=rx(q,k*hump(t,0.0,0.25,0.6,1.0)); else { float a=-0.45*en; a=mix(a,-1.75,smoothstep(0.0,0.16,t)); a=mix(a,0.75,smoothstep(0.17,0.29,t)); a=mix(a,-0.45*en,smoothstep(0.42,0.8,t)); q=rx(q,a*k); } }
  else if(ty<5.0){ q=rx(q,1.42*en); q.z+=0.11*hump(t,0.12,0.24,0.3,0.6)-0.05*hump(t,0.0,0.1,0.12,0.22); }
  else if(ty<6.0){ float dr=hump(t,0.0,0.26,0.31,0.34); q.z-=m*dr; if(w>1.5) on=step(0.05,t)*step(t,0.15); else if(w>0.5) on=1.0-step(0.32,t)*step(t,1.0); q=rx(q,k*(1.0-max(en,hump(t,-0.1,0.05,0.7,1.1)))); }
  else if(ty<7.0) q.z-=k*hump(t,0.05,0.09,0.12,0.55);
  else if(ty<8.0){ float a=1.35*hump(t,0.12,0.3,0.7,1.7); if(w>0.5) on=1.0-step(0.29,t)*step(t,1.65); q=rx(q,a); }
  else if(ty<9.0) q=rz(q,uClock*26.0);
  else if(ty<10.0) on=step(0.05+k,t)*step(t,0.17+k)*1.2;
  else if(ty<11.0) q.z+=sign(k)*mod(d,abs(k))-k*0.5;
  else if(ty<12.0){ float s=d*7.0; q=rz(q,k*(0.1+0.22*sin(s))*go); q.z+=(abs(q.x)*0.7)*cos(s)*go; }
  else q=rx(rz(q,sin(uClock*2.2+ph)*0.25),0.35*go+sin(uClock*3.0+ph)*0.08);
  p=aPiv+q*on;
  float g=aGrp.z+0.5, hit=hump(t,0.02,0.2,0.3,0.7); vec3 o=vec3(aGrp.x,0.0,aGrp.y);
  if(g<1.0){}
  else if(g<3.0){ p.y+=abs(sin(d*13.0+ph))*0.02*go; if(g<2.0) p.z+=0.06*hit; else p.z-=0.018*hump(t,0.05,0.08,0.1,0.4); if(uFall>0.0){ float f=smoothstep(aGrp.w*0.3,0.55+aGrp.w*0.45,uFall); p=o+rx(p-o,-1.5*f*f); p.y+=0.03*f; } }
  else if(g<4.0){ float s=d*9.0+ph; o.y=0.16; p=o+rx(p-o,(sin(s)*0.09*go)-0.2*hump(t,0.0,0.12,0.16,0.4)); p.y+=(0.5+0.5*sin(s+1.2))*0.035*go; p.z+=0.08*hit; if(uFall>0.0){ o.y=0.04; p=o+rz(p-o,1.45*smoothstep(aGrp.w*0.3,0.6+aGrp.w*0.4,uFall)); } }
  else if(g>6.0) p=o+rx(p-o,-1.5*uFall*uFall);
  else { p.y+=sin(d*42.0+p.z*3.0)*0.0035*go; if(g>5.0) p.z-=0.07*hump(t,0.05,0.1,0.14,0.8); }
  return p;
}`;
export function rigShader(sh, uniforms) {
  Object.assign(sh.uniforms, uniforms);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + HEAD).replace('#include <begin_vertex>', 'vec3 transformed = pose(position);');
}
