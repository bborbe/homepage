// The form "city": every place is a group of towers with lit windows, and roads lead to its neighbours.
// Worlds without ground (`floats` in worlds.js) carry each group on a platform.
(window.FORMS ||= {}).city = kit => {
'use strict';
const {gl, HEAD, CAM, LIT, NOON, program, buffer, copies, use, cubes, heightAt, norm, dot, mix} = kit, {sin, cos, sqrt, max, min, floor, PI} = Math;

/* ---------- shaders ---------- */
// The same boxes are drawn a second time by day, laid flat on the ground away from the sun: their shadows (CAST)
const TOWER_V = cast => HEAD + CAM + (cast ? '\n#define CAST\n' : '') + `layout(location=0) in vec3 aP;layout(location=1) in vec3 aN;layout(location=2) in vec4 iP;layout(location=3) in vec4 iS;
uniform samplerCube tA;uniform float uLift,uNoon;out vec3 n,w,l,sz;out float id;
void main(){vec3 D=normalize(iP.xyz);float slab=iS.z<0.?mix(1.,.4,smoothstep(1.5,3.,length(uEye))):1.; /* platforms shrink from afar */ vec3 t=normalize(cross(vec3(.02,1,.01),D)),b=cross(D,t);float s=sin(iS.w),c=cos(iS.w);vec3 T=t*c+b*s,B=b*c-t*s;
 float r=1.+uLift+RELIEF*(max(textureLod(tA,D,1.).a,SEA)-SEA);
 vec3 p=D*(r-.002)+(T*aP.x*iS.x+B*aP.z*iS.y)*slab+D*aP.y*(iS.z+.002)*mix(1.,.4,uNoon*smoothstep(1.5,3.,length(uEye))); // by day towers seen from afar would stand out like thorns
#ifdef CAST
 vec3 S=uSun*uM;float up=max(dot(p,D)-r,0.);p=normalize(p-S*up/max(dot(S,D),.16));p*=1.+uLift+RELIEF*(max(textureLod(tA,p,1.).a,SEA)-SEA);
#endif
 n=uM*(T*aN.x+B*aN.z+D*aN.y);w=uM*p;l=vec3(abs(aN.x)>.5?aP.z*iS.y:aP.x*iS.x,aP.y*iS.z,aN.y);sz=iS.xyz;id=iP.w;gl_Position=uVP*vec4(w,1);
#ifdef CAST
 gl_Position.z-=.0008*gl_Position.w;
#endif
}`;
const SHADOW_F = HEAD + CAM + `in vec3 w;out vec4 o;void main(){o=vec4(.02,.04,.08,.55*smoothstep(-.02,.14,dot(normalize(w),uSun)));}`;
const TOWER_F = HEAD + CAM + LIT + NOON + `in vec3 n,w,l,sz;in float id;out vec4 o;uniform float uOver;uniform vec3 uWall,uWin,uWin2,uBase,uHaze,uRim,uSkylight;
float h1(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
void main(){vec3 N=normalize(n),U=normalize(w),V=normalize(uEye-w);float mu=dot(U,uSun);
 vec3 al=uWall;vec3 c=al*sunTint(mu)*3.*max(dot(N,uSun),0.);
 float ml=max(dot(N,normalize(MOON)),0.);c+=al*vec3(.3,.55,1.)*(.12+.75*ml);
 float rim=pow(1.-max(dot(N,V),0.),3.);c+=uRim*rim*.35*smoothstep(-.5,.05,mu);
 float night=1.-smoothstep(-.1,.14,mu),pane=0.;
 if(l.z<.5){vec2 g=vec2(l.x/.00115,l.y/.00135);vec2 i=floor(g),f=fract(g);vec2 fw=fwidth(g);float aa=clamp(1.25-1.1*max(fw.x,fw.y),0.,1.);
  float on=step(.58,h1(i+id*91.7));float box=smoothstep(.12,.25,f.x)*smoothstep(.88,.75,f.x)*smoothstep(.15,.3,f.y)*smoothstep(.85,.7,f.y);
  float win=mix(.07,on*box,aa);pane=mix(.4,box,aa);if(uOver>.5)win*=.75;
  c+=win*mix(uWin,uWin2,step(.8,h1(vec2(id,i.y))))*1.15*(night*.95+.05);
  c+=uBase*exp(-l.y/.0035)*.5*night;}
 if(uNoon>.5){ // by day: stone in many shades, dark panes that mirror the sky, less light between the houses
  float glass=step(.68,h1(vec2(id,13.)))*step(.012,sz.z),far=smoothstep(1.4,2.8,length(uEye));pane=max(pane,glass*.8);
  vec3 stone=uWall*mix(vec3(1.),vec3(.92,.62,.42),h1(vec2(id,3.)))*(.55+.5*h1(vec2(id,7.)));if(l.z>.5)stone=mix(stone*.8,mix(vec3(.45,.17,.09),vec3(.2,.34,.24),step(.6,h1(vec2(id,5.)))),step(.55,h1(vec2(id,11.)))*step(sz.z,.02));float open=mix(.35,1.,smoothstep(0.,.02,l.y));
  c=mix(stone,uWin,pane*.75)*(sunTint(mu)*2.7*max(dot(N,uSun),0.)+uSkylight*open*(.75+.4*dot(N,U)));
  c+=pane*heaven(reflect(-V,N))*(.06+.22*glass+.6*pow(1.-max(dot(N,V),0.),3.));c=mix(c,vec3(.17,.17,.11)*(sunTint(mu)*2.7*max(mu,0.)+uSkylight),far*.6);}
 float a=1.;if(uOver>.5){float f=1.-max(dot(U,V),0.);a=max(smoothstep(1.016,1.032,length(w)),smoothstep(.62,.86,f));c=mix(c,uHaze,.42*smoothstep(.45,1.,f));}
 o=vec4(c,a);}`;

const ROAD_V = HEAD + CAM + `layout(location=0) in vec2 aP;layout(location=1) in vec4 iA;layout(location=2) in vec4 iB;uniform samplerCube tA;uniform vec2 uRes;uniform float uW,uLift;
out float t,e,len,ph;out vec3 w;
vec3 at(float t){vec3 a=iA.xyz,b=iB.xyz;vec3 s=normalize(cross(a,b));vec3 d=normalize(mix(a,b,t)+s*sin(t*3.1416)*iB.w*.12+s*sin(t*12.6)*iB.w*.015);
 return uM*d*(1.0012+uLift+RELIEF*(max(textureLod(tA,d,1.).a,SEA)-SEA));}
void main(){t=aP.x;e=aP.y;ph=iA.w;len=length(iA.xyz-iB.xyz);w=at(t);vec4 p=uVP*vec4(w,1),q=uVP*vec4(at(t+.02),1);
 vec2 k=normalize((q.xy/q.w-p.xy/p.w)*uRes+1e-5);p.xy+=vec2(-k.y,k.x)/uRes*2.*e*uW*p.w;p.z-=.0006*p.w;gl_Position=p;}`;
const ROAD_F = HEAD + CAM + `in float t,e,len,ph;in vec3 w;out vec4 o;uniform float uT;uniform vec3 uRoad,uPulse;
void main(){vec3 U=normalize(w);float night=1.-smoothstep(-.1,.1,dot(U,uSun)),face=smoothstep(.0,.25,dot(U,normalize(uEye-w)));
 float x=exp(-e*e*5.);float s=fract(t*len*9.-uT*.11*(ph>.5?1.:-1.)+ph*7.);float pulse=exp(-pow((s-.5)*len*9.*3.2,2.)*2.2/(len*len*12.+.2));
 o=vec4((uRoad+uPulse*pulse*1.5)*x*night*face,0);}`;

/* ---------- geometry ---------- */
const box = (() => { // open-bottomed box, position and normal
  const o = [], face = (n, a, b, c, d) => [a, b, c, a, c, d].forEach(p => o.push(...p, ...n)), h = .5;
  face([1,0,0], [h,0,h], [h,0,-h], [h,1,-h], [h,1,h]); face([-1,0,0], [-h,0,-h], [-h,0,h], [-h,1,h], [-h,1,-h]);
  face([0,0,1], [-h,0,h], [h,0,h], [h,1,h], [-h,1,h]); face([0,0,-1], [h,0,-h], [-h,0,-h], [-h,1,-h], [h,1,-h]);
  face([0,1,0], [-h,1,h], [h,1,h], [h,1,-h], [-h,1,-h]); return buffer(new Float32Array(o));
})();
const SEG = 14, strip = buffer(new Float32Array(Array.from({length: (SEG+1)*2}, (_, i) => [(i >> 1)/SEG, i % 2 ? 1 : -1]).flat()));
let towers, roads;
function build(cities, rnd) {
  const tw = [], {world} = kit;
  for (const c of cities) {
    const big = c.w > .5, size = c.size ?? .2, n = big ? 12 + floor(rnd()*14 + size*size*74) : 3 + floor(rnd()*6), spread = (big ? .027 + .025*size : .013) * (world.floats ? .62 : 1);
    if (world.floats) for (let i = 0, k = big ? 6 : 4; i < k; i++) { const z = big ? .038 + c.w*.026 : .02; tw.push(...c.d, .5, z, z*Math.tan(PI/2/k), -.0035, i*PI/k + c.w*9); }
    for (let i = 0; i < n; i++) {
      const g = sqrt(-2*Math.log(1 - rnd()*.95)) * spread * .55, a = rnd()*2*PI;
      const e = norm([c.d[2], .001, -c.d[0]]), k = [c.d[1]*e[2]-c.d[2]*e[1], c.d[2]*e[0]-c.d[0]*e[2], c.d[0]*e[1]-c.d[1]*e[0]];
      const d = norm([0,1,2].map(j => c.d[j] + (e[j]*cos(a) + k[j]*sin(a))*g)); if (!world.floats && heightAt(d) < .002) continue;
      const tall = Math.exp(-((g/spread)**2)*2.2), h = big ? .006 + (.034 + .034*size)*tall*(.2 + rnd()**1.7) : .003 + rnd()*.008;
      const w = .0024 + rnd()*.0026 + h*.045, q = .7 + rnd()*.5, r = rnd()*.4 + c.w*9, id = rnd();
      if (h > .024) { tw.push(...d, id, w, w*q, h*.62, r, ...d, id, w*.72, w*q*.72, h*.86, r, ...d, id, w*.42, w*q*.42, h, r, ...d, .5, w*.06, w*.06, h*1.16, r); }
      else tw.push(...d, id, w, w*q, h, r);
      c.top = max(c.top, c.foot + h);
    }
  }
  towers = copies(box, [3, 3], tw, [4, 4]);
  // roads: every city to its nearest neighbours, over land. A road is left out when a third city lies between the two,
  // which leaves no triangles: a calm web instead of a net
  const rd = [], seen = new Set();
  cities.forEach((c, i) => {
    cities.map((o, j) => [dot(c.d, o.d), j]).filter(([, j]) => j !== i).sort((a, b) => b[0] - a[0]).slice(0, 3).forEach(([k, j]) => {
      const id = min(i, j) + '-' + max(i, j); if (seen.has(id) || k < cos(.3)) return; seen.add(id);
      if (cities.some(t => t !== c && t !== cities[j] && dot(t.d, c.d) > k && dot(t.d, cities[j].d) > k)) return;
      const o = cities[j]; let wet = 0;
      for (let s = 1; s < 10; s++) if (!world.floats && heightAt(norm([0,1,2].map(a => mix(c.d[a], o.d[a], s/10)))) < 0) wet++;
      if (wet < 3) rd.push(...c.d, rnd(), ...o.d, (rnd() - .5) * Math.acos(min(k, 1)) * 1.2);
    });
  });
  roads = copies(strip, [2], rd, [4, 4]);
}

const tower = program(TOWER_V(false), TOWER_F), road = program(ROAD_V, ROAD_F);
function stand(over) { const u = use(tower); cubes(u); gl.uniform1f(u.uOver, over); gl.bindVertexArray(towers.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, towers.n); }
let shadow = null;
function shade() { // every part of the ground gets dark once, however many shadows meet there: the stencil remembers
  const u = use(shadow ||= program(TOWER_V(true), SHADOW_F)); cubes(u);
  gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 1); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
  gl.bindVertexArray(towers.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, towers.n);
  gl.disable(gl.STENCIL_TEST); gl.disable(gl.BLEND); gl.depthMask(true);
}
return {
  sites: {small: named => kit.world.floats ? named + 150 : max(460, named + 220)},
  build,
  solid() { if (kit.light) shade(); stand(0); },
  glow(time) {
    if (kit.light) return; // the lamps are off
    const u = use(road), [W, H] = kit.size; cubes(u); gl.uniform2f(u.uRes, W, H); gl.uniform1f(u.uT, time); gl.uniform1f(u.uW, max(1.1, H / 620) * mix(1, .6, kit.cam.s));
    gl.bindVertexArray(roads.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SEG+1)*2, roads.n);
  },
  over() { stand(1); }, // tower tops stand in front of the air behind them
};
};
