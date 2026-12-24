// The form "node": an artificial world. Hexagonal plates float around a core of light, with gaps between them. Every place
// is a node in this shell with rings and a beam above it. The most used are great gates that stand open to the bright inside.
(window.FORMS ||= {}).node = kit => {
'use strict';
const {gl, small, HEAD, NOISE, CAM, LIT, AIR, program, buffer, copies, apart, use, norm, dot} = kit, {sin, cos, sqrt, abs, max, hypot, floor, PI} = Math;
const cross = (a, b) => [a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]];
const DECK = .04; // height of the plates above the core
const mouth = p => p.size > .3 ? .015 + .036*p.size**1.6 : 0; // radius of an open gate, 0 for a closed node

/* ---------- core ---------- */
const ground = `vec3 ground(vec3 d,vec2 f){vec3 w=warp(d*3.+uSeed,5),v=warp(d*12.+w*3.+uSeed.zxy,4);float a=ridge(d*4.+w*1.6+uSeed.yzx,6),b=ridge(d*15.+v*2.+uSeed,5);return vec3(SEA+.02,clamp(a*.75+b*.4,0.,1.),fbm(d*6.+w*2.+uSeed.zyx,5));}`;
const surface = NOISE + `void main(){vec3 D=normalize(d);vec4 b=texture(tB,D);float a=uT*.02,q=texture(tB,vec3(D.x*cos(a)-D.z*sin(a),D.y,D.x*sin(a)+D.z*cos(a))).b,x=clamp(b.b*.55+q*.6+(b.r-.5)*.5,0.,1.),y=x*x;
 vec3 c=uGlow[0]*(.08+x*.45)+uGlow[1]*y*.34+uGlow[2]*y*y*y*.35;o=vec4(c*(.85+.15*sin(uT*.8+b.r*18.))*uGlowK*mix(.75,.5,smoothstep(1.5,3.,length(uEye))),1);}`;

// the direction a flat face looks to; seen edge-on there is none
const FACE = `vec3 face(vec3 w,vec3 other){vec3 n=cross(dFdx(w)*1e3,dFdy(w)*1e3);float l=length(n);return l>1e-9&&l<1e9?n/l:other;}
`;

/* ---------- plates ---------- */
const PLATE_V = HEAD + CAM + `layout(location=0) in vec3 aP;layout(location=1) in vec2 aE;layout(location=2) in vec3 aD;layout(location=3) in vec3 aL;uniform float uT; // sideways, height, sideways; 1 on the bevel, 1 at the bottom; middle; lift, luck, named
out vec3 w,up;out vec2 at,e;flat out vec3 id;
void main(){vec3 T=normalize(cross(vec3(.02,1.,.01),aD)),B=cross(aD,T);float lift=aL.x+.0016*sin(uT*.4+aL.y*40.);w=uM*(normalize(aD+T*aP.x+B*aP.z)*(1.+lift+aP.y));up=uM*aD;at=aP.xz;e=aE;id=aL;gl_Position=uVP*vec4(w,1);}`;
const PLATE_F = HEAD + NOISE + CAM + LIT + AIR + FACE + `in vec3 w,up;in vec2 at,e;flat in vec3 id;out vec4 o;uniform vec3 uPal[6],uGlow[3],uFill;uniform float uSunK,uT,uGlowK;
// distance to the border of the nearest small hexagon, and its number
vec3 hex(vec2 p){const vec2 s=vec2(1.,1.7320508);vec4 c=floor(vec4(p,p-vec2(.5,1.))/s.xyxy)+.5;vec4 h=vec4(p-c.xy*s,p-(c.zw+.5)*s);bool first=dot(h.xy,h.xy)<dot(h.zw,h.zw);vec2 q=abs(first?h.xy:h.zw);return vec3(.5-max(dot(q,s*.5),q.x),first?c.xy:c.zw+.5);}
void main(){vec3 v=w-uEye,U=normalize(up),N=face(w,U);float far=length(v),px=length(fwidth(at));v/=far;if(dot(N,v)>0.)N=-N;float top=smoothstep(.8,.97,dot(N,U)),mu=dot(U,uSun);
 float cs=cos(id.y*6.3),sn=sin(id.y*6.3);vec2 p=vec2(at.x*cs-at.y*sn,at.x*sn+at.y*cs);
 vec3 a=hex(p*130.),b=hex(p*430.);float near=1.-smoothstep(.0012,.004,px),fine=1.-smoothstep(.0004,.0013,px);float ha=hash(ivec3(a.yz*2.,int(id.y*999.))),hb=hash(ivec3(b.yz*2.,int(id.y*777.)));
 float line=(1.-smoothstep(.02,.07+px*130.,a.x))*near*top,groove=(1.-smoothstep(.03,.1+px*430.,b.x))*fine*top*step(.45,ha);
 vec3 g=mix(uPal[2],uPal[4],id.y)*(mix(1.,.65+.7*ha,near*top))*(1.-.55*line)*(1.-.4*groove)*(1.+(hb-.5)*.3*fine*top);g*=.8+.4*vn(w*uM*90.);
 N=normalize(mix(N,normalize(N+(vec3(ha,fract(ha*7.),fract(ha*13.))-.5)*.16),near*top));
 float ml=max(dot(N,normalize(MOON)),0.);vec3 H=normalize(normalize(MOON)-v),c=g*(sunTint(mu)*uSunK*max(dot(N,uSun),0.)+uFill*(.10+1.1*ml));
 c+=uFill*pow(max(dot(N,H),0.),34.)*(.25+.5*ha*near)*.6+uFill*pow(1.-max(dot(N,-v),0.),5.)*.35+sunTint(mu)*uSunK*pow(max(dot(N,normalize(uSun-v)),0.),60.)*.7;
 // light of the core on the sides, charge that runs along the seams, a few lit cells
 float run=vn(vec3(w*uM*7.)+vec3(0.,uT*.5,0.)),pulse=smoothstep(.55,.85,run),seam=e.x;
 c+=(uGlow[0]*.5+uGlow[1]*.25)*e.y*e.y*(1.-top)*uGlowK;c+=(uGlow[1]*(.10+.75*pulse)+uGlow[2]*pulse*.35)*smoothstep(.55,1.,seam)*(1.-smoothstep(.0,.25,e.y))*uGlowK*.55;
 float lamp=step(.975-.08*id.z,ha)*smoothstep(.10,.2,a.x)*near*top;c+=(uGlow[1]*.9+uGlow[2]*.25)*lamp*(.6+.4*sin(uT*1.3+ha*90.))*uGlowK;
 vec4 q=air(v,far,6);o=vec4(c*q.a+q.rgb,1);}`;

/* ---------- rings and gates ---------- */
const RING_V = HEAD + CAM + `layout(location=0) in vec4 aP;layout(location=1) in vec3 aN;layout(location=2) in vec4 iA;layout(location=3) in vec4 iB; // corner: x, z, outwards 0 or 1, up 0 or 1; normal; place, height; inner radius, width, thickness, turning
uniform float uT;out vec3 w,up,n;out vec4 q;
void main(){vec3 D=normalize(iA.xyz),T=normalize(cross(vec3(.02,1.,.01),D)),B=cross(D,T);float a=uT*iB.w+iA.w*37.,c=cos(a),s=sin(a),r=iB.x+iB.y*aP.z;vec2 p=vec2(aP.x*c-aP.y*s,aP.x*s+aP.y*c)*r;
 float h=iA.w+iB.z*(aP.w-.5)+(iB.w!=0.?.002*sin(uT*.6+iA.w*90.):0.);w=uM*(D*(1.+h)+T*p.x+B*p.y);up=uM*D;n=uM*(T*(aN.x*c-aN.z*s)+B*(aN.x*s+aN.z*c)+D*aN.y);q=vec4(aP.zw,iB.w!=0.?1.:0.,iB.x);gl_Position=uVP*vec4(w,1);}`;
const RING_F = HEAD + NOISE + CAM + LIT + AIR + `in vec3 w,up,n;in vec4 q;out vec4 o;uniform vec3 uPal[6],uGlow[3],uFill;uniform float uSunK,uT,uGlowK;
void main(){vec3 v=w-uEye,U=normalize(up),N=normalize(n);float far=length(v);v/=far;if(dot(N,v)>0.)N=-N;float up1=dot(N,U),flat1=smoothstep(.7,.95,abs(up1)),inner=(1.-flat1)*(1.-step(.5,q.x)),mu=dot(U,uSun),ml=max(dot(N,normalize(MOON)),0.);
 vec3 P=w*uM,g=uPal[3]*(.7+.6*vn(P*160.)),H=normalize(normalize(MOON)-v),c=g*(sunTint(mu)*uSunK*max(dot(N,uSun),0.)+uFill*(.12+1.1*ml))+uFill*(pow(max(dot(N,H),0.),30.)*.6+pow(1.-max(dot(N,-v),0.),4.)*.4);
 float band=flat1*(smoothstep(.10,.02,q.x)*.9+smoothstep(.04,.0,abs(q.x-.82))*.35),below=max(-up1,0.);
 c+=((uGlow[0]*.6+uGlow[1]*.9+uGlow[2]*.35)*(inner*.75+band*.5)+uGlow[1]*g*below*2.5+uGlow[1]*.05*(1.-q.x)*flat1)*(.85+.15*sin(uT*1.4+q.w*300.))*uGlowK;
 vec4 a=air(v,far,6);o=vec4(mix(c*a.a+a.rgb,heaven(v),faded()),1);}`;

/* ---------- beams ---------- */
const BEAM_V = HEAD + CAM + `layout(location=0) in vec2 aP;layout(location=1) in vec4 iA;layout(location=2) in vec4 iB;out vec2 q;out float k,luck; // place, height; radius, strength, luck, height it starts at
void main(){q=aP;k=iB.y;luck=iB.z;vec3 D=normalize(iA.xyz),p=uM*D*(1.+iB.w+iA.w*(aP.y*.5+.5)),s=normalize(cross(uM*D,uEye-p));gl_Position=uVP*vec4(p+s*aP.x*iB.x*1.6,1);}`;
const BEAM_F = HEAD + NOISE + `in vec2 q;in float k,luck;out vec4 o;uniform vec3 uGlow[3];uniform float uT,uGlowK;
void main(){float x=q.x*q.x,h=clamp(q.y*.5+.5,0.,1.),flow=.75+.5*vn(vec3(q.x*2.5+luck*90.,h*5.-uT*.7,luck*7.));o=vec4((uGlow[2]*exp(-x*160.)*.42+uGlow[1]*exp(-x*22.)*.16+uGlow[0]*exp(-x*3.5)*.13*(1.-x))*flow*pow(1.-h,1.4)*(1.+1.5*exp(-h*9.))*smoothstep(1.,.8,abs(q.x))*k*uGlowK,0);}`;

/* ---------- geometry ---------- */
// Twenty triangles of an icosahedron, each cut into FINE x FINE smaller ones. Around every corner of those lies one hexagon (around twelve of them a pentagon).
const FINE = 20, cells = (() => {
  const t = (1 + sqrt(5))/2, v = [[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],[t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]].map(norm);
  const faces = [[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]];
  const known = new Map(), find = d => { const key = d.map(x => Math.round(x*1e4)).join(); if (!known.has(key)) known.set(key, {d, round: []}); return known.get(key); };
  for (const [a, b, c] of faces) {
    const at = (i, j) => find(norm([0, 1, 2].map(k => v[a][k]*(FINE - i - j) + v[b][k]*i + v[c][k]*j)));
    for (let i = 0; i < FINE; i++) for (let j = 0; j < FINE - i; j++) for (const three of [[at(i, j), at(i + 1, j), at(i, j + 1)], ...(i + j < FINE - 1 ? [[at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]] : [])]) {
      const mid = norm([0, 1, 2].map(k => three[0].d[k] + three[1].d[k] + three[2].d[k])); three.forEach(x => x.round.push(mid));
    }
  }
  return [...known.values()].map(({d, round}) => { // the corners in the plane that touches the ball, in order
    const T = norm(cross([.02, 1, .01], d)), B = cross(d, T); return {d, corners: round.map(m => [dot(m, T)/dot(m, d), dot(m, B)/dot(m, d)]).sort((p, q) => Math.atan2(p[1], p[0]) - Math.atan2(q[1], q[0]))};
  });
})();
const hexRing = (() => { // six straight pieces: inside, outside, above and below
  const o = [], at = i => [cos(i*PI/3), sin(i*PI/3)];
  for (let i = 0; i < 6; i++) {
    const a = at(i), b = at(i + 1), x = (a[0] + b[0])/1.732, z = (a[1] + b[1])/1.732;
    for (const [p, q, ...n] of [[[0, 0], [0, 1], -x, 0, -z], [[1, 1], [1, 0], x, 0, z], [[0, 1], [1, 1], 0, 1, 0], [[1, 0], [0, 0], 0, -1, 0]]) for (const [c, e] of [[a, p], [b, p], [b, q], [a, p], [b, q], [a, q]]) o.push(...c, ...e, ...n);
  }
  return buffer(new Float32Array(o));
})();
const plate = program(PLATE_V, PLATE_F), ring = program(RING_V, RING_F), beam = program(BEAM_V, BEAM_F); let shell, order = null, rings, beams;

const nearest = d => cells.reduce((best, c) => dot(c.d, d) > dot(best.d, d) ? c : best);
// Every place moves to the middle of a plate, no two to the same.
function arrange(places) {
  apart(places, (p, q) => .04 + (mouth(p) + mouth(q))*2.3 + (mouth(p) || mouth(q) ? .02 : 0));
  const taken = new Set(); for (const p of [...places].sort((a, b) => (b.size || 0) - (a.size || 0))) { const c = cells.filter(c => dot(c.d, p.d) > .985 && !taken.has(c)).reduce((best, c) => !best || dot(c.d, p.d) > dot(best.d, p.d) ? c : best, null) || nearest(p.d); taken.add(c); p.d = c.d; }
}
function build(places, rnd) {
  const verts = [], index = [], hoops = [], rays = [], gates = places.filter(p => p.name && mouth(p)), nodes = new Map(places.map(p => [p.d, p]));
  const wave = d => sin(dot(d, [7.1, 3.3, -5.2])) + sin(dot(d, [-4.3, 8.9, 6.1])) + sin(dot(d, [11.7, -9.2, 3.8]))*.6;
  for (const {d, corners} of cells) {
    const p = nodes.get(d), luck = rnd(); if (gates.some(g => hypot(...g.d.map((x, k) => x - d[k])) < mouth(g)*1.45 + .012)) continue; if (!p && (luck < .05 || wave(d) > 2.05)) continue; // some are missing
    const lift = DECK + floor(wave(d)*2.2)*.0028 + (luck > .8 ? .004 : 0) + (p?.name ? .010 + .008*p.luck : 0), first = verts.length/11, n = corners.length, tight = p?.name ? .80 : .90 + .03*luck;
    const put = (x, h, y, bevel, low) => verts.push(x, h, y, bevel, low, ...d, lift, luck, p?.name ? 1 : 0);
    put(0, 0, 0, 0, 0); for (const [k, h, b, low] of [[tight*.9, 0, 0, 0], [tight*.9, 0, .4, 0], [tight, -.0035, 1, 0], [tight*.97, -.016, 1, .7], [tight*.8, -.022, 1, 1]]) corners.forEach(([x, y]) => put(x*k, h, y*k, b, low));
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; index.push(first, first + 1 + i, first + 1 + j); for (const r of [1, 2, 3]) { const a = first + 1 + r*n + i, b = first + 1 + r*n + j; index.push(a, a + n, b, b, a + n, b + n); } }
    if (p) p.deck = p.foot = lift;
  }
  for (const p of places) {
    if (!p.name) continue; const open = mouth(p), hoop = (h, r, w, t, turn) => hoops.push(...p.d, h, r, w, t, turn);
    if (open) { // a gate: a heavy frame, then rings that float above it, smaller and smaller
      hoop(DECK - .004, open, open*.55 + .014, .022, 0); hoop(DECK + .010, open*1.02, .007 + open*.12, .010, 0); const n = 2 + Math.round(p.size*3), high = .03 + .10*p.size**1.4;
      for (let i = 1; i <= n; i++) hoop(DECK + .012 + high*i/n, open*(1.08 - .62*i/n), .0035 + open*.10*(1 - i/n*.5), .004, (i % 2 ? .22 : -.16)/i**.3);
      rays.push(...p.d, .10 + .30*p.size, open*1.15, .55 + .35*p.size, p.luck, .0); p.top = DECK + .035;
    } else { // a node: one or two rings over its plate
      const r = .009 + .008*p.luck; hoop(p.deck + .003, r, .004, .005, 0); if (p.luck > .35) hoop(p.deck + .012 + .012*p.luck, r*.8, .0025, .0025, .3); rays.push(...p.d, .035 + .05*p.luck, r*.8, .6, p.luck, p.deck); p.top = p.deck + .02;
    }
  }
  shell = copies(verts, [3, 2, 3, 3], [0], [1]); if (order) gl.deleteBuffer(order); gl.bindVertexArray(shell.vao); order = buffer(new Uint32Array(index), gl.ELEMENT_ARRAY_BUFFER); gl.bindVertexArray(null); shell.count = index.length;
  rings = copies(hexRing, [4, 3], hoops, [4, 4]); beams = copies([-1, -1, 1, -1, -1, 1, 1, 1], [2], rays, [4, 4]);
}
return {
  sites: {gap: p => .062 + .07*(p.size > .3 ? p.size : 0), small: named => named, arrange}, ground, surface, build,
  solid(time) {
    let u = use(plate); gl.uniform1f(u.uT, time); gl.bindVertexArray(shell.vao); gl.drawElementsInstanced(gl.TRIANGLES, shell.count, gl.UNSIGNED_INT, 0, 1);
    u = use(ring); gl.uniform1f(u.uT, time); gl.bindVertexArray(rings.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 144, rings.n);
  },
  glow(time) { const u = use(beam); gl.uniform1f(u.uT, time); gl.bindVertexArray(beams.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, beams.n); },
  links: {beacon: .4},
};
};
