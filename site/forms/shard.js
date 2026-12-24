// The form "shard": the crust of the planet has burst, and its pieces drift away from the glowing core. Every place is one
// piece, cut out of the ball so that neighbours would still fit together. The most used are whole continents.
(window.FORMS ||= {}).shard = kit => {
'use strict';
const {gl, small, NOISE, SLOPE, HEAD, CAM, LIT, program, buffer, copies, apart, use, random, norm, dot} = kit, {sin, cos, sqrt, max, min, hypot, PI} = Math;
const cross = (a, b) => [a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]];
const reach = p => p.name ? .042 + .012*(p.luck ?? .5) + .085*p.size**2 : .03 + .05*p.luck; // how much of the crust a piece claims

/* ---------- core: molten, with islands of crust that swim on it ---------- */
const ground = `vec3 ground(vec3 d,vec2 f){vec3 w=warp(d*3.+uSeed,5),v=warp(d*13.+w*2.+uSeed.zxy,4);vec4 a=net((d+w*.16+v*.03)*6.+uSeed,1.),b=net((d+w*.1+v*.04)*17.+uSeed.zxy,1.);
 float hot=max(exp(-a.x*7.),exp(-b.x*9.)*.7);return vec3(SEA+.02+.22*(1.-hot)*(.4+.6*fbm(d*22.+v,5)),hot,fbm(d*7.+v*1.5+uSeed.yzx,5));}`;
const surface = NOISE + `void main(){vec3 D=normalize(d),N0=normalize(uM*D);vec4 a=texture(tA,D),b=texture(tB,D);vec3 N=normalize(uM*normalize(a.rgb*2.-1.));
 float px=length(fwidth(D)),n=vn(D*40.+vec3(0,uT*.05,0))*.6+vn(D*110.-uT*.07)*.4*(1.-smoothstep(.003,.009,px))+.0,hot=clamp(b.b*.8+(b.r-.42)*.9+(n-.5)*.45,0.,1.),h2=hot*hot;
 vec3 c=(uGlow[0]*hot*.7+uGlow[1]*h2*.4+uGlow[2]*h2*h2*.35)*(.85+.15*sin(uT*.6+b.r*20.))*uGlowK;c+=uPal[1]*(uFill*.4+sunTint(dot(N0,uSun))*max(dot(N,uSun),0.));
 o=vec4(c*mix(.75,1.1,smoothstep(.2,.9,dot(N0,normalize(uEye-w)))),1);}`;

/* ---------- pieces ---------- */
// aP: sideways, height, sideways from the middle of the piece; aE: distance to its edge, 0 top to 1 bottom; aD: middle; aL: lift, luck, importance (-1: no name)
const PIECE_V = HEAD + NOISE + CAM + `layout(location=0) in vec3 aP;layout(location=1) in vec2 aE;layout(location=2) in vec3 aD;layout(location=3) in vec3 aL;uniform float uT;out vec3 w,l,up;out vec2 at;flat out vec2 id;
void main(){vec3 T=normalize(cross(vec3(.02,1.,.01),aD)),B=cross(aD,T),q=normalize(aD+T*aP.x+B*aP.z);l=q;at=aE;id=aL.yz;
 float inland=smoothstep(.0,.035,aE.x)*(1.-step(.01,aE.y)),m=1.-abs(vn(q*21.+uSeed)*2.-1.);float h=aP.y+inland*(.026*m*m*vn(q*7.+uSeed.zxy)*2.+.006*vn(q*70.));
 float low=smoothstep(.8,.95,dot(uM*aD,normalize(uEye)))*smoothstep(1.8,1.5,length(uEye)),lift=mix(aL.x,min(aL.x,.15),low)+.004*sin(uT*.35+aL.y*40.), // nothing hits the visitor
  a=(aL.y-.5)*.34*smoothstep(.02,.12,lift)+.012*sin(uT*.21+aL.y*70.),s=sin(a),c=cos(a),g=aL.y*19.;
 vec3 x=T*cos(g)+B*sin(g),mid=aD*(1.+lift),r=q*(1.+lift+h)-mid;r=r*c+cross(x,r)*s+x*dot(x,r)*(1.-c); // every piece has tipped over a little
 up=uM*(q*c+cross(x,q)*s+x*dot(x,q)*(1.-c));w=uM*(mid+r);gl_Position=uVP*vec4(w,1);}`;
const PIECE_F = HEAD + NOISE + SLOPE + CAM + LIT + kit.NOON + `in vec3 w,l,up;in vec2 at;flat in vec2 id;out vec4 o;uniform vec3 uPal[6],uGlow[3],uFill,uHaze;uniform float uSunK,uGlowK,uT;
void main(){float gone=faded();if(gone>.98)discard;vec2 e=clamp(at,0.,1.);vec3 U=normalize(up),v=w-uEye; // at the edge of a tiny triangle at can lie far outside
 float far=length(v),px=length(fwidth(l));v/=far;vec3 F=normalize(cross(dFdx(w),dFdy(w)));if(dot(F,v)>0.)F=-F;
 float top=1.-smoothstep(.0,.06,e.y),edge=e.x,named=step(0.,id.y);vec3 z=l+U*e.y*.02;
 vec4 s=vec4(0);float f=95.,k=.5;for(int i=0;i<4;i++){float keep=1.-smoothstep(.2,.9,px*f);if(keep<=0.)break;vec4 n=nd(z*f+uSeed);float a=n.w*2.-1.;s+=vec4(n.xyz*2.*sign(a),abs(a)-.4)*k*keep;f*=2.2;k*=.62;}
 vec3 bump=uM*s.xyz,N=mix(F,normalize(mix(F,U,.35)),top);N=normalize(N-(bump-N*dot(bump,N))*mix(.35,.5,top));
 float patches=vn(l*11.+uSeed)*.6+vn(l*31.)*.4,mu=dot(normalize(w),uSun);
 vec3 rock=mix(uPal[2],uPal[4],smoothstep(.3,.75,patches+s.w*.5));rock=mix(rock,uPal[5],smoothstep(.55,.9,patches+s.w*.7)*.5);
 float layer=e.y*11.+vn(l*24.)*1.8;vec3 wall=mix(uPal[1],uPal[3],vn(vec3(floor(layer),id.x*9.,2.)))*(.6+.6*smoothstep(.0,.25,fract(layer)));rock=mix(wall,rock,top)*(1.+s.w*.7);
 vec3 sun=sunTint(mu+.12)*uSunK;float ml=max(dot(N,normalize(MOON)),0.);
 vec3 c=rock*(sun*max(dot(N,uSun),0.)+uFill*(.10+1.15*ml)*mix(.6,1.,top));
 float below=max(dot(N,-normalize(w))*.6+.4,0.),glow=smoothstep(.3,1.,e.y);c+=rock*uGlow[1]*below*mix(.04,.5,smoothstep(0.,1.,e.y)); // the core lights the sides
 // broken edges are still hot, and so is the underside
 float crack=1.-abs(vn(z*46.+s.xyz*.05)*2.-1.),rim=exp(-edge*mix(520.,300.,named))*top,vein=smoothstep(.86,1.,crack)*exp(-edge*60.)*top;
 float heat=glow*glow*(.2+.8*smoothstep(.35,.8,vn(z*30.)+s.w*.6))+rim*(.35+.4*named)*(.15+1.5*smoothstep(.38,.75,vn(l*26.+3.)*.7+crack*.3))+vein*.45*named;heat*=.88+.12*sin(uT*.8+id.x*40.);
 c+=(uGlow[0]*heat*.8+uGlow[1]*heat*heat*.45+uGlow[2]*heat*heat*heat*.2)*uGlowK;
 o=vec4(mix(mix(c,heaven(v),gone),uHaze*2.2,.55*(1.-exp(-max(far-.25,0.)*.55))*smoothstep(3.,1.6,length(uEye))),1);}`;

/* ---------- geometry ---------- */
// The part of the ball that is closer to one place than to all others; `reach` moves the borders. Points on the plane that touches the ball there.
function cell(i, places) {
  const p = places[i], d = p.d, T = norm(cross([.02, 1, .01], d)), B = cross(d, T), wide = .3; let poly = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(q => q.map(x => x*wide));
  places.forEach((o, j) => {
    if (j === i || dot(o.d, d) < .8 || !poly.length) return; const n = d.map((x, k) => x/cos(p.claim) - o.d[k]/cos(o.claim)), a = dot(n, T), b = dot(n, B), c = dot(n, d), side = q => q[0]*a + q[1]*b + c;
    poly = poly.flatMap((q, k) => { const r = poly[(k + 1) % poly.length], x = side(q), y = side(r), cut = x*y < 0 ? [q.map((v, m) => v + (r[m] - v)*x/(x - y))] : []; return x >= 0 ? [q, ...cut] : cut; });
  });
  return poly;
}
const rocks = {verts: [], index: []};
// One piece: a ragged outline, rings of points inwards for the ground, and down along the broken sides to a point below.
function carve(d, outline, thick, lift, luck, size, rnd) {
  const {verts, index} = rocks, mid = outline.reduce((a, q) => [a[0] + q[0]/outline.length, a[1] + q[1]/outline.length], [0, 0]), long = max(...outline.map(q => hypot(q[0] - mid[0], q[1] - mid[1])));
  const step = max(long*.05, .0035)*(small ? 1.8 : 1); let bay = 0; // the edge wanders in bays, with small teeth on top
  const line = outline.flatMap((q, i) => {
    const r = outline[(i + 1) % outline.length], len = hypot(r[0] - q[0], r[1] - q[1]), n = Math.ceil(len/step);
    return Array.from({length: n}, (_, k) => { const t = k/n; bay = bay*.72 + (rnd() - .5)*1.5; const off = (bay + (rnd() - .5)*.7)*step; return [q[0] + (r[0] - q[0])*t + off*(r[1] - q[1])/len, q[1] + (r[1] - q[1])*t - off*(r[0] - q[0])/len]; });
  });
  const n = line.length; if (n < 3) return; const inside = long > .05 ? [1, .97, .9, .8, .68, .54, .4, .25, .12, 0] : long > .012 ? [1, .92, .7, .4, 0] : [1, 0];
  const down = long > .012 ? [[.99, .10], [.93, .3], [.86, .52], [.66, .78], [.36, .95], [0, 1]] : [[.8, .5], [0, 1]], rows = [...inside.map(t => [t, 0]).reverse(), ...down];
  const first = verts.length/11, wob = line.map(() => .82 + .3*rnd());
  rows.forEach(([t, h], r) => line.forEach((q, i) => {
    const k = h ? t*(h > .95 ? 1 : wob[(i + r*3) % n]*.4 + .62) : t, x = mid[0] + (q[0] - mid[0])*k, y = mid[1] + (q[1] - mid[1])*k; // the middle of the piece stays where it is
    verts.push(x, -thick*(h && h < .95 ? h*(.8 + .4*wob[(i*5 + r) % n]) : h), y, (1 - t)*hypot(q[0] - mid[0], q[1] - mid[1]), h, ...d, lift, luck, size);
    if (r) { const a = first + (r - 1)*n + i, b = first + (r - 1)*n + (i + 1) % n; index.push(a, a + n, b, b, a + n, b + n); }
  }));
}
const piece = program(PIECE_V, PIECE_F); let shape, order = null;
function build(places, rnd) {
  const d = places[0]?.d || [0, 0, 1], blast = norm(d.map((x, i) => .5*x + .8*cross([0, 1, 0], d)[i] + [0, .3, 0][i])); // here the planet has burst open: beside the first place
  rocks.verts = []; rocks.index = []; for (const p of places) p.claim = reach(p);
  places.forEach((p, i) => {
    const near = max(0, dot(p.d, blast)), lift = i ? .06 + .26*near**3*(.6 + .8*p.luck) + (p.name ? .035*p.size : 0) + .10*p.luck**4 : .13; // the first is not far from the visitor
    const line = cell(i, places).map(q => { const r = hypot(...q); return q.map(x => x*max(.5, 1 - (.004 + .004*p.luck + .012*near)/max(r, .012))); });
    p.foot = lift; p.top = lift + .012 + .02*(p.size || 0); if (line.length > 2) carve(p.d, line, .028 + .035*(p.name ? p.size : 0) + .018*p.luck, lift, p.luck, p.name ? p.size : -1, rnd);
  });
  for (let i = 0, n = small ? 350 : 1100; i < n; i++) { // splinters between them and further out
    const z = rnd()*2 - 1, a = rnd()*2*PI, s = sqrt(1 - z*z), v = [s*cos(a), z, s*sin(a)], c = i % 3 ? norm(v.map((x, k) => x*.75 + blast[k])) : v, r = .0015 + .0075*rnd()**4, k = 4 + Math.floor(rnd()*3), turn = rnd()*6;
    carve(c, Array.from({length: k}, (_, j) => { const t = turn + j/k*2*PI, q = r*(.6 + .7*rnd()); return [cos(t)*q*1.5, sin(t)*q]; }), r*(.8 + rnd()), .04 + (i % 3 ? .55 : .2)*rnd()**1.5, rnd(), -1, rnd);
  }
  shape = copies(rocks.verts, [3, 2, 3, 3], [0], [1]); if (order) gl.deleteBuffer(order); gl.bindVertexArray(shape.vao); order = buffer(new Uint32Array(rocks.index), gl.ELEMENT_ARRAY_BUFFER); gl.bindVertexArray(null); shape.count = rocks.index.length;
}
// the first piece floats at the height of 1.16 radii: which direction is that, right of the links or in the gap above them?
function front(cam) {
  const [x, y] = kit.size[0] > kit.size[1] ? [.24, -.2] : [.1, .08], v = norm([0, 1, 2].map(i => cam.F[i] + cam.R[i]*x*cam.lens[0] + cam.U[i]*y*cam.lens[1])), k = dot(cam.eye, v);
  const t = -k - sqrt(max(k*k - dot(cam.eye, cam.eye) + 1.16**2, 0)); return norm(cam.eye.map((e, i) => e + v[i]*t));
}
return {
  front,
  sites: {gap: p => .066 + .07*p.size**2, small: named => named + 210, smallGap: .085, cluster: [.3, .5], arrange: places => apart(places, (p, q) => (reach(p) + reach(q))*.92)}, ground, surface, build,
  solid(time) {
    const u = use(piece); gl.uniform1f(u.uT, time); gl.uniform3f(u.uSeed, 3.1, 7.7, 5.3);
    gl.bindVertexArray(shape.vao); gl.drawElementsInstanced(gl.TRIANGLES, shape.count, gl.UNSIGNED_INT, 0, 1);
  },
  // the vertex shader does the same: near the visitor pieces stay low
  foot(p) {
    const eye = kit.cam.eye, far = hypot(...eye), ease = (a, b, x) => { const t = min(max((x - a)/(b - a), 0), 1); return t*t*(3 - 2*t); };
    const low = ease(.8, .95, dot(kit.turned(p.d), eye)/far)*ease(1.8, 1.5, far); return p.foot + (min(p.foot, .15) - p.foot)*low;
  },
  links: {beacon: .5, path: `vec3 route(vec3 a,vec3 b,float t,float th,float ph){ // from piece to piece, over the gaps
 float x=dot(normalize(a),normalize(b)),w=acos(clamp(x,-1.,1.)),s=max(sin(w),1e-3);vec3 d=(sin((1.-t)*w)*normalize(a)+sin(t*w)*normalize(b))/s;
 return normalize(d)*(mix(length(a),length(b),t)+.012+min(w*(.12+.12*ph),.17)*mix(1.,.5,uRest)*4.*t*(1.-t));}`},
};
};
