// The form "moonlet": every place is a small moon in the ring, each with its own craters and colour. The most used are real
// little moons that have swept a lane clean for themselves; unnamed ones are boulders. The camera flies just above the ring.
// In the space of the planet the ring lies in the plane y = 0.
(window.FORMS ||= {}).moonlet = kit => {
'use strict';
const cross = (a, b) => [a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]];
const {gl, small, HEAD, NOISE, SLOPE, CAM, LIT, GROUND, NOON, program, buffer, copies, use, cubes, random, norm, dot} = kit, {sin, cos, sqrt, min, max, abs, PI} = Math;
const IN = 1.13, OUT = 2.05, LANES = 8;
const radius = p => p.name ? .0065 + .008*(p.luck ?? .5)**2 + .04*p.size**2 : .003 + .005*p.luck**2;

/* ---------- the planet: calm bands, and the shadow of the ring ---------- */
// how much of the ring there is at a distance r from the centre: cover, and a number for its colour
const RING = `uniform vec2 uLane[${LANES}];
float line1(float r,float f,float fw){return mix(.5,vn(vec3(r*f,f,uSeed.x)),1.-smoothstep(.3,1.,fw*f));}
vec2 ringAt(float r,float fw){float a=line1(r,13.,fw)*.42+line1(r,41.,fw)*.26+line1(r,150.,fw)*.18+line1(r,620.,fw)*.14,x=(r-${IN})/${(OUT - IN).toFixed(2)};
 float cover=smoothstep(.12,.56,a)*.95*smoothstep(0.,.05,x)*smoothstep(1.,.96,x)*mix(.35,1.,smoothstep(.1,.24,x))*smoothstep(.012,.02,abs(r-1.68))*smoothstep(.003,.006,abs(r-1.93));
 for(int i=0;i<${LANES};i++)cover*=smoothstep(.75,1.15,abs(r-uLane[i].x)/uLane[i].y);
 return vec2(cover,line1(r,9.,fw)*.5+line1(r,77.,fw)*.5);}
`;
const surface = NOISE + SLOPE + RING + `
void main(){vec3 D=normalize(d),N0=normalize(uM*D),V=normalize(uEye-w),S=uSun*uM;vec4 a=texture(tA,D),b=texture(tB,D);float mu=dot(N0,uSun),px=length(fwidth(D));
 vec4 s=vec4(0);float q=60.,k=.5;for(int i=0;i<3;i++){float keep=1.-smoothstep(.2,.9,px*q);if(keep<=0.)break;s+=(nd(vec3(D.x,D.y*4.,D.z)*q+b.b*7.+vec3(uT*.02))-vec4(0,0,0,.5))*k*keep;q*=2.4;k*=.6;}
 vec3 n=normalize(a.rgb*2.-1.);n=normalize(n-(s.xyz-D*dot(s.xyz,D))*.10);vec3 N=normalize(uM*n),c=ramp(b.b+(b.a-.5)*.14+s.w*.10)*mix(.55,1.,smoothstep(1.5,3.,length(uEye))); // dusk below the ring, so that the moons stand out
 float t=-D.y/S.y,r=length(D+S*t),dark=t>0.&&r<${OUT}?ringAt(r,fwidth(r)).x*.75:0.; // the ring stands between here and the sun
 vec3 sun=sunTint(mu)*uSunK*(1.-dark);float ml=max(dot(N,normalize(MOON)),0.);
 o=vec4(c*sun*max(dot(N,uSun)*.85+.15,0.)+c*uFill*(.12+.95*ml*ml),1);}`;

/* ---------- moons ---------- */
const MOON_V = HEAD + NOISE + SLOPE + CAM + `layout(location=0) in vec3 aP;layout(location=1) in vec4 iA;layout(location=2) in vec4 iB; // centre, radius; luck, how round, turns, colour
uniform float uT,uNoon;uniform vec2 uView;out vec3 l,n,w;flat out vec4 id;flat out mat3 turn;flat out float gone;
// By day a moon that would touch the name, the line below it or the theme switch is not there: 1 = gone. a and b are corners of a box on the screen, 0 to 1 from below left
float touch(vec4 m,vec2 a,vec2 b){vec2 lo=smoothstep(a-.03,a,m.xy+m.zw),hi=smoothstep(b+.03,b,m.xy-m.zw);return lo.x*lo.y*hi.x*hi.y;}
float away(vec4 c,float r){float tall=uView.y/uView.x;if(uNoon<.5||c.w<=0.)return 0.;vec4 m=vec4(c.xy/c.w*.5+.5,vec2(length(vec3(uVP[0].x,uVP[1].x,uVP[2].x)),length(vec3(uVP[0].y,uVP[1].y,uVP[2].y)))*r*.6/c.w);
 float g=tall>1.?touch(m,vec2(0,.81),vec2(1)):max(max(touch(m,vec2(0,.8),vec2(.74,1)),touch(m,vec2(0,.71),vec2(.42,1))),touch(m,vec2(.82,.91),vec2(1)));return step(.35,g*smoothstep(2.6,1.6,length(uEye)));}
void main(){vec3 q=normalize(aP),e=normalize(vec3(sin(iB.x*40.),1.4,cos(iB.x*70.)));float a=iB.x*6.3+uT*iB.z,c=cos(a),s=sin(a),k=1.-c;
 mat3 R=mat3(c+e.x*e.x*k,e.y*e.x*k+e.z*s,e.z*e.x*k-e.y*s,e.x*e.y*k-e.z*s,c+e.y*e.y*k,e.z*e.y*k+e.x*s,e.x*e.z*k+e.y*s,e.y*e.z*k-e.x*s,c+e.z*e.z*k);
 vec4 f=nd(q*1.25+iB.x*50.)-vec4(0,0,0,.5),g=nd(q*2.9+iB.x*90.)-vec4(0,0,0,.5);float rough=1.-iB.y; // small ones are potatoes
 vec3 form=mix(vec3(1.),vec3(1.25,.82,.93),rough);float r=1.+rough*(f.w*1.1+g.w*.4);vec3 sl=(f.xyz*1.1*1.25+g.xyz*.4*2.9)*rough;
 n=normalize((q-(sl-q*dot(sl,q))/r)/form);l=q;id=vec4(iB.xy,iB.w,iA.w);turn=uM*R;w=uM*iA.xyz+turn*(q*r*form)*iA.w;gl_Position=uVP*vec4(w,1);gone=away(uVP*vec4(uM*iA.xyz,1),iA.w);}`;
const MOON_F = HEAD + NOISE + SLOPE + CAM + LIT + NOON + RING + `in vec3 l,n,w;flat in vec4 id;flat in mat3 turn;flat in float gone;out vec4 o;uniform vec3 uFill,uMoons[6],uShine;uniform float uSunK;
// craters: slope of the ground, and a little light for their rims
vec4 craters(vec3 p,float some){ivec3 i=ivec3(floor(p-.5));vec4 s=vec4(0);
 for(int k=0;k<8;k++){ivec3 c=i+ivec3(k&1,k>>1&1,k>>2);vec3 h=hash3(c);if(h.z>some)continue;vec3 r=p-(vec3(c)+.32+.36*hash3(c+57));float R=.12+.33*h.x*h.x,q=length(r)/R;if(q>1.6)continue;
  float rim=exp(-sq((q-1.)/.2)),bowl=smoothstep(1.,.82,q)*smoothstep(.0,.5,q);s+=vec4(r/(q*R+1e-4)*(bowl*1.15-rim*(q-1.)*5.),rim*.6-smoothstep(1.,.6,q)*.35);}return s;}
void main(){if(gone>.5)discard;vec3 L=normalize(l),v=w-uEye,U=normalize(w);float far=length(v),px=length(fwidth(L));v/=far;
 vec4 s=vec4(0);vec3 z=L*2.1+id.x*70.;float f=1.,a=1.; // from great craters to small ones, as far as a pixel can show them
 for(int i=0;i<4;i++){float keep=1.-smoothstep(.12,.45,px*2.1*f);if(keep<=0.)break;s+=craters(z*f+float(i)*7.,.75)*a*keep;f*=2.15;a*=.78;}
 vec4 fine=nd(L*23.+id.x*9.)-vec4(0,0,0,.5);s.xyz+=fine.xyz*.22*(1.-smoothstep(.02,.06,px));
 vec3 m=normalize(n-(s.xyz-n*dot(s.xyz,n))*.62),N=normalize(turn*m);
 float sea=smoothstep(.46,.62,vn(L*1.7+id.x*30.)*.7+vn(L*5.+id.x*3.)*.3);vec3 g=uMoons[int(id.z)];g*=mix(1.12,.5,sea*id.y)*(1.+s.w*.55+fine.w*.5);
 float sd=dot(w,uSun),sh=sd>0.?1.:smoothstep(.985,1.02,length(w-uSun*sd)); // shadow of the planet
 vec3 P=w*uM,S=uSun*uM;float t=-P.y/S.y,r=length(P+S*t);if(t>id.w&&r<${OUT})sh*=1.-.6*ringAt(r,.004).x;
 vec3 c=g*(uDay*uSunK*1.5*max(dot(N,uSun),0.)*sh+uFill*(.035+1.05*max(dot(N,normalize(MOON)),0.))+uShine*max(dot(N,-U)*.7+.3,0.)*max(dot(U,uSun)+.35,0.));
 o=vec4(uView.y>uView.x?mix(c,heaven(v),faded()*.9):c,1);}`; // on a phone the first moon reaches up to the text: only its top gets pale

/* ---------- ring ---------- */
const RING_V = HEAD + CAM + `layout(location=0) in vec2 aP;out vec3 p,w;void main(){float a=aP.x*6.2831853;p=vec3(cos(a),0,sin(a))*mix(${(IN - .01).toFixed(2)},${(OUT + .01).toFixed(2)},aP.y);w=uM*p;gl_Position=uVP*vec4(w,1);}`;
const RING_F = HEAD + NOISE + CAM + LIT + NOON + RING + `in vec3 p,w;out vec4 o;uniform vec3 uIce[3],uFill;uniform vec2 uRes;uniform float uSunK;
void main(){float r=length(p),fw=fwidth(r),a=atan(p.z,p.x);vec2 k=ringAt(r,fw);vec3 V=normalize(uEye-w),S=uSun*uM,n=uM[1];
 // close up the ring is made of lumps of ice, drawn out by their motion
 float px=length(fwidth(p)),near=1.-smoothstep(.0012,.005,px),g=vn(vec3(r*900.,a*170.,1.))*.6+vn(vec3(r*2300.,a*600.,2.))*.4,clump=vn(vec3(r*60.,a*16.,3.));
 float cover=k.x*mix(1.,smoothstep(.12,.6,g*.7+k.x*.35)*1.15,near)*(.75+.5*clump);
 float s=dot(w,uSun),sh=s>0.?1.:smoothstep(.985,1.02,length(w-uSun*s)),e=dot(n,V)*dot(n,uSun),slant=abs(dot(n,uSun));
 vec3 c=mix(mix(uIce[0],uIce[1],smoothstep(.2,.5,k.y)),uIce[2],smoothstep(.5,.8,k.y))*(1.+(g-.5)*near);
 float ahead=pow(max(dot(-V,uSun),0.),6.),light=(e>0.?.35+.9*slant:(.2+.6*slant)*(1.-.6*k.x))*.8+ahead*.4;
 c*=uDay*uSunK*light*sh+uFill*.16;
 vec2 at=gl_FragCoord.xy/uRes;float low=smoothstep(2.6,1.6,length(uEye)),title=smoothstep(.78,.6,at.x)*smoothstep(.68,.82,at.y)*low; // calm behind the name
 float graze=smoothstep(.02,.10,length(uEye-w));o=vec4(c*(1.-.75*title),clamp(cover*mix(1.,1.35,1.-abs(dot(n,V))),0.,.96)*graze*(1.-faded()));}`;
// a moon's shadow on the ring: a disc in its plane, drawn out away from the sun
const DARK_V = HEAD + CAM + `layout(location=0) in vec2 aP;layout(location=1) in vec4 iA;out vec2 q;out vec3 p;
void main(){vec3 S=uSun*uM;q=aP;float y=abs(S.y)<.05?.05*sign(S.y+1e-6):S.y,t=iA.y/y;vec3 c=iA.xyz-S*t;vec2 e=normalize(S.xz+1e-6),x=vec2(-e.y,e.x),z=(e*aP.x*min(1./abs(y),7.)+x*aP.y)*iA.w*1.25;
 p=vec3(c.x+z.x,0.,c.z+z.y);if(t<-iA.w/abs(y))p=vec3(0);gl_Position=uVP*vec4(uM*p,1);gl_Position.z-=.0004*gl_Position.w;}`;
const DARK_F = HEAD + NOISE + CAM + NOON + RING + `in vec2 q;in vec3 p;out vec4 o;void main(){float r=dot(q,q);if(r>1.)discard;o=vec4(0,0,0,ringAt(length(p),.003).x*.85*smoothstep(1.,.45,r)*(1.-faded()));}`;

/* ---------- geometry ---------- */
const ball = level => { // an icosahedron, every triangle cut into four `level` times
  const t = (1 + sqrt(5))/2, v = [[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],[t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]].map(norm);
  let f = [[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]].map(i => i.map(k => v[k]));
  const half = (a, b) => norm(a.map((x, i) => x + b[i]));
  for (let i = 0; i < level; i++) f = f.flatMap(([a, b, c]) => { const d = half(a, b), e = half(b, c), g = half(c, a); return [[a, d, g], [d, b, e], [g, e, c], [d, e, g]]; });
  return {mesh: buffer(new Float32Array(f.flat(2))), n: f.length*3};
};
const balls = [ball(small ? 3 : 4), ball(small ? 2 : 3), ball(1)], moon = program(MOON_V, MOON_F), ring = program(RING_V, RING_F), dark = program(DARK_V, DARK_F);
const SIDES = 720, band = buffer(new Float32Array(Array.from({length: (SIDES + 1)*2}, (_, i) => [(i >> 1)/SIDES, i & 1]).flat()));
let crowds, belt, shades, lanes = new Float32Array(LANES*2), start = [1.25, 0], facing = [0, 0, 1];

const sight = (cam, x, y, far) => { const v = norm([0, 1, 2].map(i => cam.F[i] + cam.R[i]*(x*2 - 1)*cam.lens[0] + cam.U[i]*(1 - y*2)*cam.lens[1])); return cam.eye.map((e, i) => e + v[i]*far); }; // what is seen at a point of the screen
// The first place floats before the visitor, a little to the right. The ring turns so that its part of the ring is there.
function front(cam) {
  const up = norm(kit.world.pole), p = kit.size[0] > kit.size[1] ? sight(cam, .64, .57, .24) : sight(cam, .5, .45, .3), y = dot(p, up), flat = p.map((x, i) => x - up[i]*y);
  start = [Math.hypot(...flat), y]; return facing = norm(flat);
}
// Spread the places over the ring, none inside another. The first fifty, which are the first place, those linked with it and
// the most used, stand where the opening view has room for them: right of the links and below the name, near and far.
function arrange(places) {
  const rnd = random(places.length*31 + 7), done = [], first = places[0]; if (!first) return;
  const {cam} = kit, wide = kit.size[0] > kit.size[1], up = norm(kit.world.pole), aside = cross(up, facing), middle = Math.atan2(first.d[2], first.d[0]);
  const round = (a, R, y) => [cos(a)*R, y, sin(a)*R];
  const inView = r => { // a point on the screen, then a distance
    const sx = wide ? .37 + rnd()*.6 : .06 + rnd()*.9, top = wide ? sx > .78 ? .04 : .2 : .26, sy = top + rnd()*((wide ? sx > .7 ? .72 : .97 : .56) - top), far = .1 + 5*r + rnd()**1.3*.9, p = sight(cam, sx, sy, far);
    const m = r/far*.5; if (sy - m/cam.lens[1] < top - .04 || wide && sx - m/cam.lens[0] < .32) return null; // it would touch the name or the links
    const y = dot(p, up), x = dot(p, facing), z = dot(p, aside), R = Math.hypot(x, z); return y > -.03 && y < .26 && R > (y > .05 ? 1.09 : IN) && R < OUT ? round(middle - Math.atan2(z, x), R, y) : null;
  };
  // the first moon stays in sight: nothing between it and the visitor
  const sky = ([x, y, z]) => { const a = middle - Math.atan2(z, x), R = Math.hypot(x, z); return [0, 1, 2].map(i => up[i]*y + (facing[i]*cos(a) + aside[i]*sin(a))*R - cam.eye[i]); };
  const mine = sky(round(middle, ...start)), away = Math.hypot(...mine), hides = (at, r) => { const v = sky(at), far = Math.hypot(...v); return far < away + .05 && Math.acos(min(1, dot(v, mine)/far/away)) < 1.15*(r/far + radius(first)/away); };
  places.forEach((p, i) => {
    const r = radius(p), far = p.name ? .2 + PI*(i/places.length*1.3)**1.7 : PI; let at;
    for (let k = 0; k < 1500; k++) {
      const next = !i ? round(middle, ...start) : i < 50 && k < 1200 ? inView(r) : round(middle + (rnd()*2 - 1)*far, IN + .04 + (OUT - IN - .1)*rnd()**.8, p.size > .5 ? (rnd() - .4)*.09 : rnd()**2*.24 - .04);
      if (!next || i && k < 1400 && hides(next, r)) continue; at = next; if (done.every(([q, s]) => Math.hypot(q[0] - at[0], q[1] - at[1], q[2] - at[2]) > (r + s)*1.4 + .012)) break;
    }
    done.push([at, r]); p.far = Math.hypot(...at); p.d = norm(at);
  });
}
function build(places, rnd) {
  const rows = [[], [], []], dusk = [], w = kit.world; lanes.fill(1);
  const add = (at, r, luck, round) => { rows[r > .02 ? 0 : r > .0055 ? 1 : 2].push(...at, r, luck, round, (rnd() - .5)*(round > .8 ? .05 : .5), Math.floor(rnd()*5.99)); if (r > .008) dusk.push(...at, r); };
  for (const p of places) { const r = radius(p), far = p.far ?? 1.5; add(p.d.map(x => x*far), r, p.luck, p.name ? min(1, .35 + p.size) : .1); p.foot = far - 1; p.top = far - 1; // links and label end in its middle: from here, up is mostly towards the visitor
  }
  [...places].filter(p => p.name).sort((a, b) => b.size - a.size).slice(0, LANES).forEach((p, i) => lanes.set([Math.hypot(p.d[0], p.d[2])*p.far, radius(p)*.4], i*2));
  const middle = Math.atan2(places[0]?.d[2] ?? 0, places[0]?.d[0] ?? 1); // most of the gravel where the visitor is
  for (let i = 0, n = small ? 900 : 3200; i < n; i++) {
    const a = middle + (i % 4 ? (rnd() + rnd() - 1)*1.1 : rnd()*2*PI), R = IN + .02 + (OUT - IN - .04)*rnd()**1.6, y = (rnd() + rnd() + rnd() - 1.5)*.02;
    if ([0, 1, 2, 3, 4, 5, 6, 7].some(k => abs(R - lanes[k*2]) < lanes[k*2 + 1])) continue; add([cos(a)*R, y, sin(a)*R], .0006 + .0032*rnd()**4, rnd(), .05);
  }
  crowds = balls.map((b, i) => ({...copies(b.mesh, [3], rows[i], [4, 4]), corners: b.n})); belt = copies(band, [2], [0], [1]); shades = copies([-1, -1, 1, -1, -1, 1, 1, 1], [2], dusk, [4]);
}
const lane = u => { gl.uniform2fv(u['uLane[0]'], lanes); if (u.uSeed) gl.uniform3f(u.uSeed, 7.3, 1.9, 4.1); };

return {
  sites: {small: named => named + 60, arrange}, orbit: true, front, surface, build,
  solid(time) {
    const u = use(moon); lane(u); gl.uniform1f(u.uT, time); gl.uniform3fv(u['uMoons[0]'], kit.world.moons);
    for (const c of crowds) { gl.bindVertexArray(c.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, c.corners, c.n); }
  },
  over() {
    let u = use(ring); lane(u); gl.uniform2f(u.uRes, ...kit.size); gl.bindVertexArray(belt.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SIDES + 1)*2, 1);
    u = use(dark); lane(u); gl.bindVertexArray(shades.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, shades.n);
  },
  links: {beacon: .35, path: `vec3 route(vec3 a,vec3 b,float t,float th,float ph){ // over the ring, from moon to moon
 float x=dot(normalize(a),normalize(b)),w=acos(clamp(x,-1.,1.)),s=max(sin(w),1e-3);vec3 d=normalize((sin((1.-t)*w)*normalize(a)+sin(t*w)*normalize(b))/s);
 return d*mix(length(a),length(b),t)+vec3(0,1,0)*t*(1.-t)*(.10+.5*min(w,1.2)*(.4+.6*ph))*mix(1.,.4,uRest);}`},
};
};
