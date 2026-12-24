// The form "mine": the world is a lump of rock, not a ball, and every place is a mine in it. The more it is used, the wider the pit
// and the more towers stand round the glowing shaft. Some mines hold a smaller rock on a long cable and dig there as well.
(window.FORMS ||= {}).mine = kit => {
'use strict';
const {gl, small, HEAD, NOISE, CAM, LIT, program, buffer, copies, use, cubes, norm, dot} = kit, {sin, cos, floor, max, PI} = Math;

/* ---------- ground: runs once, while the planet is baked ---------- */
// spots of the world: two humps on the horizon and a dent below the visitor. Returns height, glow of the shaft, how close a mine is
const ground = `
float hump(vec3 d,vec4 s){float r=distance(d,s.xyz)/s.w;return exp(-r*r);}
float pits(vec3 d){return craters(d*2.6+uSeed.yzx,.45)*.20+craters(d*6.1+uSeed,.4)*.10+craters(d*15.+uSeed.zxy,.42)*.036;}
vec3 ground(vec3 d,vec2 f){vec3 w=warp(d*1.6+uSeed,4),v=warp(d*24.+uSeed.zxy,3);
 float h=(.27+1.05*(fbm(d*1.25+w*.5+uSeed,3)-.5))*(1.-hump(d,uSpot[2]))+.07*hump(d,uSpot[2])+.24*hump(d,uSpot[0])+.20*hump(d,uSpot[1]); // the lump itself
 h+=.13*(1.-.5*hump(d,uSpot[2]))*(ridge(d*2.4+w+uSeed.zxy,6)-.35)+.035*ridge(d*13.+w*2.+uSeed,5)+pits(normalize(d+w*.03));                 // ridges, dents, old craters
 float glow=0.,busy=0.;
 for(int i=0;i<8;i++){Place p;if(!place(d,i,p))break;if(!p.named)continue;
  float R=p.reach*.8;vec3 o=(d-p.d)/R+v*.10*smoothstep(.1,.6,distance(d,p.d)/R),side=normalize(cross(p.d,vec3(.3,1.,.2)));float r=length(o);if(r>1.25)continue;
  // terraces: a road winds down in a spiral
  float turn=atan(dot(o,cross(p.d,side)),dot(o,side))/6.2832,n=p.size>.1?5.:3.,x=clamp((r-.16)/.56,0.,1.)*n+turn,i1=floor(x),step1=clamp((i1+smoothstep(.55,.95,x-i1))/n,0.,1.);
  float depth=R*(.32+.10*p.luck)/uRelief,heap=exp(-sq((r-.84)*6.))*(.4+1.1*vn(normalize(o)*3.+p.luck*40.));
  float shaft=smoothstep(.17,.11,r);
  h+=-depth*(1.-step1)*smoothstep(.80,.70,r)+(.13*heap*R-shaft*R*.30)/uRelief;
  glow=max(glow,smoothstep(.19,.10,r));busy=max(busy,smoothstep(1.1,.25,r)*(.5+.5*p.size));}
 // 256 steps of height are few for a world this rugged: a grain hides them. It is the same for all three samples of the slope
 float grain=hash(ivec3(gl_FragCoord.xy*.5,7))-.5;
 return vec3(SEA+clamp(h,.004,.49)+grain/255.,glow,busy);}`;

/* ---------- surface ---------- */
const surface = NOISE + `
vec3 bend(vec3 N,vec3 p,float t){vec3 a=dFdx(p),b=dFdy(p),r=cross(b,N),s=cross(N,a);float k=dot(a,r); // a fine relief t bends the normal
 return normalize(abs(k)*N-sign(k)*(dFdx(t)*r+dFdy(t)*s));}
// as lit() in planet.js, with longer steps and a wider margin, because heights are coarser here
float reach(vec3 D,float h,vec3 L){vec3 p=D*(1.+h+.0032);float s=1.,t=.009*(.75+.5*grain());
 for(int i=0;i<13;i++){vec3 q=p+L*t;float r=length(q);if(r>1.+RELIEF*.5)break;s=min(s,.6+(r-1.-high(q,1.+float(i)*.25))/t*11.);if(s<=0.)return 0.;t*=1.33;}
 return smoothstep(0.,1.,s);}
void main(){vec3 D=normalize(d);vec4 a=texture(tA,D),b=texture(tB,D);float px=length(fwidth(D)),up=high(D,1.),close=smoothstep(.0018,.0004,px),f=b.a-.5;
 vec3 n0=normalize(a.rgb*2.-1.),V=normalize(uEye-w),S=uSun*uM,M=normalize(MOON)*uM,P=D*(1.+high(D,4.));
 // gravel and small craters, too fine for the textures
 float stone=ridge(P*120.+uSeed,4),grit=vn(D*1100.),dent=0.;
 if(close>0.)for(int k=0;k<2;k++){vec3 q=P*(k==0?95.:230.)+uSeed,i=floor(q);float r=length(fract(q)-.5+(vec3(h1(i),h1(i+3.),h1(i+7.))-.5)*.4)/(.16+.16*h1(i+11.));dent+=step(.45,h1(i+5.))*(exp(-pow((r-1.)*3.,2.))*.5-smoothstep(1.,.5,r))*(k==0?1.:.45);}
 float relief=(stone*.0016+grit*.00022+dent*.0011*(1.-.8*b.r))*close;vec3 N=bend(normalize(uM*n0),w,relief);
 float bare=smoothstep(.30,.65,1.-dot(n0,D)+f*.4)*(1.-.7*b.r),tone=fbm(D*3.4+uSeed.yzx,4);
 vec3 g=mix(ramp(.34+f*1.0+(tone-.5)*1.1+stone*.16),mix(uPal[0],uPal[2],stone),bare*.75);g=mix(g,vec3(.23,.14,.08)*(.6+b.a),smoothstep(.52,.66,tone+f*.3)*.65); // rust
 g*=1.-.45*b.r*smoothstep(.2,.7,b.a);
 float open=smoothstep(-.05,.02,up-high(D,5.))*.6+smoothstep(-.12,.05,up-high(D,7.))*.4,ml=max(dot(N,uM*M),0.);ml*=.18+.82*reach(D,up,M);
 float sun=max(dot(N,uSun),0.);if(sun>0.)sun*=reach(D,up,S);
 vec3 c=g*(uDay*uSunK*sun+uFill*(.22*open+1.0*ml*(.3+.7*ml)*(.4+.6*open)));
 // light out of the shafts, on the terraces around them, and rows of lamps
 float near=textureLod(tB,D,4.).b+textureLod(tB,D,5.5).b*1.6,k=b.b;
 c+=(g+.03)*uLamp*(near*2.8+b.r*b.r*(.22+.5*smoothstep(.05,.3,1.-dot(n0,D))))*(.5+.5*stone);
 vec3 q=P*430.,i=floor(q),e=fract(q)-.5;c+=uLamp*b.r*step(.955,h1(i+5.))*exp(-dot(e,e)*46.)*(1.-smoothstep(.4,1.6,px*430.))*3.;
 float heat=k*k*(.45+.5*vn(D*300.+vec3(0,uT*.12,0)))*(1.+.06*sin(uT*.8+dot(D,vec3(40,23,31))));c+=mix(uGlow[1],uGlow[2],heat*.7)*heat*uGlowK+uLamp*b.r*.05*smoothstep(.3,1.5,px*430.);
 o=vec4(c,1);}`;

/* ---------- towers, cranes and bridges: every beam runs from one point to another ---------- */
// iD: foot of the whole thing, iA and iB: ends of the beam (aside, up, ahead), in planet radii; iB.w is its thickness, iA.w > 0 a cabin with windows
const BEAM_V = HEAD + CAM + `layout(location=0) in vec3 aP;layout(location=1) in vec4 iD;layout(location=2) in vec4 iA;layout(location=3) in vec4 iB;uniform samplerCube tA;out vec3 w,l;flat out float cabin,luck;
void main(){vec3 D=normalize(iD.xyz),t=normalize(cross(vec3(.02,1,.01),D)),b=cross(D,t),foot=D*(1.+RELIEF*(textureLod(tA,D,2.).a-SEA)+iD.w);
 vec3 A=foot+t*iA.x+D*iA.y+b*iA.z,B=foot+t*iB.x+D*iB.y+b*iB.z,y=B-A,x=normalize(cross(y,abs(dot(normalize(y),D))>.9?t:D)),z=normalize(cross(x,y));
 cabin=iA.w;luck=fract(dot(iD.xyz,vec3(371,173,97))+iA.x*900.);l=vec3(aP.x*iB.w,aP.y*length(y),aP.z*iB.w);w=uM*(A+y*aP.y+(x*aP.x+z*aP.z)*iB.w);gl_Position=uVP*vec4(w,1);}`;
const BEAM_F = HEAD + CAM + LIT + `in vec3 w,l;flat in float cabin,luck;out vec4 o;uniform vec3 uFill,uLamp,uWall;uniform float uSunK;
float h1(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
void main(){vec3 N=normalize(cross(dFdx(w),dFdy(w)));if(dot(N,uEye-w)<0.)N=-N;
 vec3 c=uWall*(uDay*uSunK*max(dot(N,uSun),0.)*smoothstep(-.1,.2,dot(normalize(w),uSun))+uFill*(.14+.9*max(dot(N,normalize(MOON)),0.))+uLamp*.30);
 if(cabin>0.){vec2 g=vec2(l.x+l.z,l.y)/.0014,i=floor(g),f=fract(g),e=fwidth(g);float on=step(.45,h1(i+luck*77.))*smoothstep(.15,.25,f.x)*smoothstep(.85,.75,f.x)*smoothstep(.25,.35,f.y)*smoothstep(.8,.7,f.y);c+=uLamp*mix(on*1.6,.35,smoothstep(.4,1.2,max(e.x,e.y)));}
 o=vec4(c,1);}`;
// lamps: iB is the place above the foot and a size; negative ones are red and swell slowly
const LAMP_V = HEAD + CAM + `layout(location=0) in vec2 aP;layout(location=1) in vec4 iD;layout(location=2) in vec4 iB;uniform samplerCube tA;uniform vec2 uRes;uniform float uT;uniform vec3 uLamp;out vec2 q;out vec3 c;
void main(){vec3 D=normalize(iD.xyz),t=normalize(cross(vec3(.02,1,.01),D)),b=cross(D,t);vec4 p=uVP*vec4(uM*(D*(1.+RELIEF*(textureLod(tA,D,2.).a-SEA)+iD.w+iB.y)+t*iB.x+b*iB.z),1);
 q=aP;c=iB.w<0.?vec3(1.,.05,.02)*(.35+.65*pow(.5+.5*sin(uT*1.1+dot(iD.xyz,vec3(90))),3.)):uLamp;float r=max(abs(iB.w)*uRes.y*1.2/p.w,1.6)*2.6;c*=smoothstep(4.2,.6,p.w)*1.5;p.xy+=aP*r/uRes*p.w;p.z-=.0009*p.w;gl_Position=p;}`;
const LAMP_F = HEAD + `in vec2 q;in vec3 c;out vec4 o;uniform float uGlowK;void main(){float r=dot(q,q);o=vec4(c*(exp(-r*30.)*3.+exp(-r*5.)*.35*(1.-min(r,1.)))*uGlowK,0);}`;

/* ---------- the smaller rocks ---------- */
const ROCK_V = HEAD + NOISE + CAM + `layout(location=0) in vec3 aP;layout(location=1) in vec4 iD;layout(location=2) in vec2 iB;out vec3 w,l;out vec3 n;
void main(){vec3 D=normalize(iD.xyz),t=normalize(cross(vec3(.02,1,.01),D)),b=cross(D,t),k=vec3(iB.y*90.,iB.y*31.,iB.y*57.);
 vec3 p=aP*(1.+1.25*(vn(aP*1.15+k)-.5)+.62*(vn(aP*2.7+k)-.5)+.22*(vn(aP*7.+k)-.5));l=aP*2.2+k;n=uM*(t*p.x+D*p.y+b*p.z);w=uM*D*iD.w+n*iB.x;gl_Position=uVP*vec4(w,1);}`;
const ROCK_F = HEAD + NOISE + CAM + LIT + `in vec3 w,l,n;out vec4 o;uniform vec3 uFill,uPal[6],uLamp;uniform float uSunK;
void main(){vec3 N=normalize(cross(dFdx(w),dFdy(w)));if(dot(N,uEye-w)<0.)N=-N;float f=ridge(l*2.2,5),e=vn(l*9.);N=normalize(N*.7+normalize(n)*.5+(vec3(vn(l*6.),vn(l*6.+9.),vn(l*6.+21.))-.5)*1.1);
 vec3 g=mix(uPal[1],uPal[3],f*.8+e*.3-.1);float pit=smoothstep(.70,.80,vn(l*1.6+4.));g*=1.-.7*pit;
 float side=dot(w,uSun),sh=side>0.?1.:smoothstep(1.02,1.12,length(w-uSun*side));o=vec4(g*(uDay*uSunK*max(dot(N,uSun),0.)*sh+uFill*(.10+1.*pow(max(dot(N,normalize(MOON)),0.),2.)))+uLamp*pit*pit*.8,1);}`;

const beam = program(BEAM_V, BEAM_F), lamp = program(LAMP_V, LAMP_F), rock = program(ROCK_V, ROCK_F);
const box = buffer(new Float32Array((() => { const o = [], face = (a, b, c, d) => [a, b, c, a, c, d].forEach(p => o.push(...p)), h = .5; // a box from y = 0 to 1
  face([h,0,h],[h,0,-h],[h,1,-h],[h,1,h]); face([-h,0,-h],[-h,0,h],[-h,1,h],[-h,1,-h]); face([-h,0,h],[h,0,h],[h,1,h],[-h,1,h]); face([h,0,-h],[-h,0,-h],[-h,1,-h],[h,1,-h]); face([-h,1,h],[h,1,h],[h,1,-h],[-h,1,-h]); return o; })()));
const spark = buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
const N = small ? 8 : 14, lump = (() => { // a ball of triangles, cut from the six sides of a cube
  const o = [], at = (f, x, y) => { const [a, b] = [x, y].map(k => Math.tan((k/N*2 - 1)*PI/4)); return norm([[1,-b,-a],[-1,-b,a],[a,1,b],[a,-1,-b],[a,-b,1],[-a,-b,-1]][f]); };
  for (let f = 0; f < 6; f++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) o.push(...at(f,x,y), ...at(f,x,y+1), ...at(f,x+1,y), ...at(f,x+1,y), ...at(f,x,y+1), ...at(f,x+1,y+1)); return buffer(new Float32Array(o)); })();

let beams, lamps, rocks;
function build(places, rnd) {
  const bars = [], lights = [], lumps = [], {uRelief} = kit.world.u;
  for (const p of places) {
    const ground = max(0, kit.heightAt(p.d))*uRelief; p.foot = ground; p.top = ground + .012; if (!p.name) continue;
    const R = p.reach*.8, size = p.size, turn = rnd()*6.3, depth = -R*.34; // the anchor lies at the bottom of the shaft
    const bar = (a, b, thick, cabin = 0) => bars.push(...p.d, .3*R, ...a, cabin, ...b, thick), light = (a, r) => lights.push(...p.d, .3*R, ...a, r);
    const tower = (x, z, foot, tall, wide, thick) => { // four legs, rings and braces
      const at = (i, h) => { const a = i*PI/2 + turn, r = wide*(1 - .82*h)*.71; return [x + cos(a)*r, foot + tall*h, z + sin(a)*r]; };
      for (let i = 0; i < 4; i++) { bar(at(i, 0), at(i, 1), thick); for (const [h, k] of [[.12, .38], [.38, .60], [.60, .80]]) { bar(at(i, k), at(i + 1, k), thick*.6); bar(at(i, h), at(i + 1, k), thick*.5); } }
      bar([x, foot + tall*.97, z], [x, foot + tall*1.16, z], thick*.7); light([x, foot + tall*1.17, z], -.0011); light([x, foot + tall*.8, z], .0011); };
    const crane = (a, tall, arm) => { // stands on the rim and reaches over the pit
      const x = cos(a), z = sin(a), r = R*.80, foot = -depth*.6, top = foot + tall, out = r - arm;
      bar([x*r, foot, z*r], [x*r, top, z*r], .0022); bar([x*(r + arm*.35), top, z*(r + arm*.35)], [x*out, top + tall*.10, z*out], .0015); bar([x*r, top + tall*.32, z*r], [x*out, top + tall*.12, z*out], .0007); bar([x*r, top, z*r], [x*r, top + tall*.32, z*r], .0014);
      bar([x*(r + arm*.35), top - .003, z*(r + arm*.35)], [x*(r + arm*.35), top + .003, z*(r + arm*.35)], .0045); bar([x*out, top + tall*.1, z*out], [x*out, foot*.4, z*out], .0005); light([x*out, top + tall*.1, z*out], .0010); light([x*r, top + tall*.33, z*r], -.0009); };
    const cabin = (a, r, h, w) => { const x = cos(a)*r, z = sin(a)*r, foot = -depth*.62; bar([x, foot - .004, z], [x, foot + h, z], w, 1); if (rnd() < .4) light([x, foot + h + .001, z], .0009); };
    const tall = size > .1 ? .034 + .040*size : .016 + .010*p.luck; tower(0, 0, -.002, tall, tall*.52, size > .1 ? .0017 : .0010); p.top = ground + tall*1.1;
    if (size > .1) { for (let i = 0, n = 1 + floor(size*3); i < n; i++) crane(turn + i*6.283/n + rnd(), .016 + .016*size, R*.45);
      for (let i = 0, n = floor((4 + size*12)*(small ? .6 : 1)); i < n; i++) cabin(rnd()*6.3, R*(.86 + .24*rnd()), .003 + .007*rnd(), .0035 + .003*rnd()); }
    else cabin(turn, R*.95, .003 + .002*rnd(), .0035);
    // a few keep a smaller rock on a cable, never close to where the visitor starts
    if (size > .1 && lumps.length < 6*(small ? 6 : 12) && dot(p.d, places[0].d) < cos(.55) && ground < .16) {
      const r = .020 + .026*rnd(), up = 1.17 + r + .03*rnd(); lumps.push(...p.d, up, r, rnd());
      bar([0, tall, 0], [0, up - 1 - ground - r*.6, 0], .0007); light([r*.6, up - 1 - ground + r*.95, 0], -.0012); light([-r*.7, up - 1 - ground + r*.4, r*.6], .0014); light([r*.3, up - 1 - ground - r*.7, r*.7], .0014); }
  }
  beams = copies(box, [3], bars, [4, 4, 4]); lamps = copies(spark, [2], lights, [4, 4]); rocks = copies(lump, [3], lumps, [4, 2]);
}
return {
  sites: {reach: p => p.name ? p.size ? .070 + .075*p.size : .034 + .014*p.luck : 0, gap: p => .066 + .115*p.size, small: named => named},
  ground, surface, build, links: {beacon: .5},
  solid() {
    cubes(use(beam)); gl.bindVertexArray(beams.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, beams.n);
    if (rocks.n) { use(rock); gl.uniform3f(rock.u.uSeed, 3, 5, 7); gl.bindVertexArray(rocks.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 36*N*N, rocks.n); }
  },
  glow(time) {
    const u = use(lamp), [W, H] = kit.size; cubes(u); gl.uniform1f(u.uT, time); gl.uniform2f(u.uRes, W, H); gl.bindVertexArray(lamps.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, lamps.n);
  },
};
};
