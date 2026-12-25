// The form "eruption": the ground is a boiling star, and every place is an eruption on it. Plasma rises from a dark spot and
// falls back in loops or as a fountain, the higher the more the place is used. Small places are only little flames.
(window.FORMS ||= {}).eruption = kit => {
'use strict';
const {gl, small, HEAD, NOISE, CAM, FSQ, program, copies, use, norm} = kit, {sin, cos, min, max, round, floor, PI} = Math;

/* ---------- gas: a block of noise, made once ---------- */
// It repeats every eight cells in all directions. Red: bright cells with dim lanes between them, green: clouds, blue: threads, alpha: slow swells
const BLOCK = small ? 64 : 128;
const GAS = HEAD + NOISE + `in vec2 uv;out vec4 o;uniform float uZ;
ivec3 wrap(ivec3 c,int n){return c&(n-1);} // n is a power of two, and % is not defined for negative numbers
vec3 knot(ivec3 c,int n,int s){return hash3(wrap(c,n)+s);}
float slope(vec3 p,int n,int s){ivec3 c=ivec3(floor(p));vec3 f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.);float v[8];
 for(int i=0;i<8;i++){ivec3 k=ivec3(i&1,i>>1&1,i>>2);v[i]=dot(knot(c+k,n,s)*2.-1.,f-vec3(k));}
 return mix(mix(mix(v[0],v[1],u.x),mix(v[2],v[3],u.x),u.y),mix(mix(v[4],v[5],u.x),mix(v[6],v[7],u.x),u.y),u.z);}
// bright in the middle of a cell and dimmer towards the next one, without an edge: neighbours melt into each other
float cells(vec3 p,int n,int s){ivec3 c=ivec3(floor(p));vec3 f=fract(p);float sum=0.,light=0.;
 for(int z=-1;z<2;z++)for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){ivec3 k=ivec3(x,y,z);vec3 r=vec3(k)+knot(c+k,n,s)-f;float g=exp(-13.*dot(r,r));sum+=g;light+=g*hash(wrap(c+k,n)+s+5);}
 return (1.-smoothstep(.03,.45,-log(max(sum,1e-6))/13.))*(.62+.38*light/max(sum,1e-6));}
void main(){vec3 p=vec3(uv,uZ)*8.;
 vec3 w=vec3(slope(p,8,11),slope(p,8,23),slope(p,8,37))*.55;
 float cell=cells(p+w,8,3)*(.72+.28*cells(p*2.+w*1.4,16,7))*1.12;
 float cloud=0.,thread=0.,amp=.5,on=1.;for(int i=0;i<4;i++){int n=8<<i;float g=slope(p*float(1<<i)+w*.6,n,41+i*7),r=1.-min(abs(slope(p*float(1<<i)+w,n,83+i*9))*2.4,1.);cloud+=g*amp*1.25;thread+=r*r*amp*on;on=clamp(r*1.5,0.,1.);amp*=.52;}
 o=vec4(cell,clamp(.5+cloud,0.,1.),clamp(thread,0.,1.),clamp(.5+slope(p*.5,4,61)*.95+slope(p+w,8,67)*.3,0.,1.));}`;
const brewer = program(FSQ, GAS); let gas = null; // if this fails, planet.js still has Earth
function brew() {
  const p = brewer, f = gl.createFramebuffer(); gas = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + 5); gl.bindTexture(gl.TEXTURE_3D, gas);
  gl.texStorage3D(gl.TEXTURE_3D, Math.log2(BLOCK) + 1, gl.RGBA8, BLOCK, BLOCK, BLOCK); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, BLOCK, BLOCK); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.useProgram(p.p); gl.bindVertexArray(kit.empty);
  for (let z = 0; z < BLOCK; z++) { gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gas, 0, z); gl.uniform1f(p.u.uZ, (z + .5)/BLOCK); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f); gl.deleteProgram(p.p); gl.generateMipmap(gl.TEXTURE_3D); gl.activeTexture(gl.TEXTURE0);
}
const pour = u => { gl.activeTexture(gl.TEXTURE0 + 5); gl.bindTexture(gl.TEXTURE_3D, gas); gl.uniform1i(u.tGas, 5); };

/* ---------- ground: runs once, while the planet is baked ---------- */
// returns height, how hot (.5 = as usual, less in long dark filaments), how deep in a dark spot
const ground = `
vec3 ground(vec3 d,vec2 f){
 vec3 w=warp(d*2.2+uSeed,5),v=warp(d*17.+uSeed.yzx,4);float spot=0.,rim=0.;
 for(int i=0;i<8;i++){Place p;if(!place(d,i,p))break;if(!p.named)continue;
  vec3 o=(d-p.d)/p.reach;float r=length(o);vec3 a=o/max(r,.01);
  float bend=r*.6+p.luck*70.,hair=mix(.5,vn(a*13.+bend+v)*.5+vn(a*29.+bend*1.7+v*2.)*.5,smoothstep(.1,.5,r)),wave=(v.x+v.y)*.55; // fine rays from the middle outwards
  float dark=1.-smoothstep(.22,.60,r+wave+(hair-.5)*.20),shade=(1.-smoothstep(.70,1.08,r+wave*.7+(hair-.5)*.22))*(.74+.52*(1.-hair));
  spot=max(spot,min(shade*.42+dark*.58,1.)*mix(.6,1.,smoothstep(.05,.5,p.size)));rim=max(rim,exp(-sq(r/1.2))*(1.-smoothstep(.9,1.4,r))*(.2+1.2*hair)*(1.-dark));}
 float path=fbm(d*1.5+w*1.1+uSeed.zxy,5)-.5,some=smoothstep(.52,.62,vn(d*2.3+uSeed.yxz+4.)),wide=.006+.012*vn(d*9.+uSeed);
 float line=some*exp(-sq((path+(v.x*.05))/wide));
 return vec3(SEA+.08-spot*.05,clamp(.5+rim*.4-line*.45*(1.-spot),0.,1.),spot);}`;

/* ---------- surface ---------- */
// Glowing gas at five sizes at once (phones: four), each stirred by the one before. Each is a cut through the block along a ball that slowly grows, so that cells rise, drift, merge and vanish.
// Two such balls take turns, and each starts anew somewhere else while it cannot be seen: nothing is ever stretched far, and nothing repeats.
const surface = NOISE + `
uniform highp sampler3D tGas;uniform vec4 uBurst[3];uniform float uAge[3]; // flares: place and strength, seconds since they began
vec4 cut(vec3 p,vec3 flow,float size,float rise,float a,float n){return texture(tGas,((p+flow*(a-.5))*(size+rise*(a-.5))+uSeed)*.125+fract(n*vec3(.296,.641,.464)));}
vec4 gas(vec3 p,vec3 flow,float size,float rise,float turn){float t=uT/turn,a=fract(t),b=fract(t+.5),k=abs(a*2.-1.);
 return .5+(mix(cut(p,flow,size,rise,a,floor(t)),cut(p,flow,size,rise,b,floor(t+.5)+.5),k)-.5)/sqrt(k*k+(1.-k)*(1.-k));}
const mat3 T1=mat3(.36,.48,-.80,-.80,.60,.00,.48,.64,.60),T2=mat3(.60,.00,.80,.48,.80,-.36,-.64,.60,.48);
void main(){vec3 D=normalize(d),E=uEye*uM,L=normalize(E-D);float NV=max(dot(D,L),0.);
 vec4 big=gas(T2*D,vec3(0),4.5,2.,44.);vec3 w=(big.gab-.5)*T2;w-=D*dot(D,w);
 vec3 q=D+w*.07;vec4 mid=gas(T1*q,T1*cross(D,w)*.10,17.,2.2,17.);vec3 v=transpose(T1)*(mid.gab-.5);v-=D*dot(D,v);
 q+=v*.016;vec4 net=gas(T2*q,T2*cross(D,v)*.03,52.,2.2,9.);vec3 z=transpose(T2)*(net.gab-.5);
 q+=z*.004;vec4 fine=gas(q,vec3(0),165.,2.,5.);float near=1.-smoothstep(.0005,.0014,length(fwidth(D))),tiny=${small ? '.55' : 'near>0.?gas(T1*(q+(fine.gab-.5)*.0015),vec3(0),430.,1.8,3.6).r:.55'};
 vec4 b=texture(tB,normalize(D+w*.02+v*.012+z*.002)),up=texture(tB,normalize(D+w*.03+v*.016+L*.008/max(NV,.3)));float den=texture(tD,D).r;
 float act=smoothstep(.1,.8,den)*(.4+.6*smoothstep(.35,.65,big.g));
 float afar=smoothstep(1.5,3.2,length(uEye)),hot=.645-.03*afar+(big.g-.5)*(.92+.4*afar)+(mid.g-.5)*.42+(net.g-.5)*.20;
 float cell=.40*mid.r+.60*mix(net.r,.70,.75*smoothstep(.42,.66,mid.g));hot*=.50+.74*mix(.66,cell,.35+.65*smoothstep(.25,.6,hot));hot+=((fine.r-.55)*.26+(tiny-.55)*.17*near)*smoothstep(-.1,.4,hot);
 hot+=act*(.03+.52*net.b*mid.b)+sq(mid.b)*.18*smoothstep(.45,.7,big.a);
 hot*=1.-1.15*max(.5-up.b,0.);hot+=max(b.b-.5,0.)*.35;
 hot=.5*(hot+sqrt(hot*hot+.07));hot*=1.-.78*smoothstep(.02,1.,b.r)*(1.15-.15*b.r);
 float over=max(hot-.66,0.);hot=min(hot,.66)+over/(1.+1.7*over);vec3 c=ramp(hot)*uSelf*uGlowK*(.40+1.0*hot*hot)*(.74+.30*net.r+.24*mix(fine.r,tiny,.4*near));
 for(int i=0;i<3;i++){vec3 r=D+v*.02-uBurst[i].xyz;float m=dot(r,r),f=uBurst[i].w;f*=exp(-m*600.)*(.1+1.6*net.b*mid.b)+exp(-m*1900.)*(.25+2.2*net.b);f=max(f,0.);c+=ramp(.45+.55*f)*f*(.4+.8*hot)*1.7*uSelf*uGlowK;c*=1.+.35*exp(-sq((sqrt(m)-uAge[i]*.035)/.012))*exp(-uAge[i]*.5)*smoothstep(0.,.8,uAge[i]);}
 c*=1.+.3*afar;float edge=1.-NV;c*=mix(vec3(1),vec3(.66,.38,.22),edge*edge);
 o=vec4(c,1);}`;

/* ---------- plasma ---------- */
// One strand is a ribbon from foot to foot, and the block of gas draws a bundle of threads on it.
// iA: place, height; iB: both feet in the plane of the ground; iC: width, phase, brightness, kind: 0 fountain, 1 loop, 2 prominence (its place is a number in uArch)
const ARCHES = 8, BURSTS = 3;
const STRAND_V = HEAD + CAM + `layout(location=0) in vec2 aP;layout(location=1) in vec4 iA;layout(location=2) in vec4 iB;layout(location=3) in vec4 iC;
uniform float uT,uPx;uniform vec4 uArch[${ARCHES}],uBurst[${BURSTS}];out float t,e,h;flat out vec4 k;
vec3 D;float high,open;
vec3 at(float t){vec3 x=normalize(cross(vec3(.02,1.,.01),D)),y=cross(D,x);float s=sin(t*3.14159),ph=iC.y*6.283;
 vec2 g=mix(iB.xy,iB.zw,.5-.5*cos(t*3.14159)*(1.+open*s));g+=vec2(sin(uT*.23+ph),cos(uT*.19+ph*2.))*.07*high*s*s;
 if(iC.w>1.5)g+=vec2(sin(t*9.+ph*5.+uT*.11),sin(t*7.-ph*3.-uT*.09))*.10*high*s;
 float up=high*pow(max(s,0.),.8)*(1.+.07*sin(uT*.31+ph*3.)+(iC.w>1.5?.13*sin(t*8.+ph*4.-uT*.13):0.));return uM*normalize(D+x*g.x+y*g.y)*(1.002+up);}
void main(){t=aP.x;e=aP.y;k=iC;h=sin(t*3.14159);D=iA.xyz;high=iA.w;open=iC.w>.5?.4:0.;
 if(iC.w>1.5){vec4 a=uArch[int(iA.x)];D=a.xyz;float s=a.w;high*=smoothstep(0.,.45,s)*(1.-.75*smoothstep(.62,1.,s));k.z*=smoothstep(0.,.12,s)*smoothstep(1.,.72,s);}
 for(int i=0;i<${BURSTS};i++){vec3 r=D-uBurst[i].xyz;k.z*=1.+.9*uBurst[i].w*exp(-dot(r,r)*900.);}
 vec3 w=at(t),dir=at(min(t+.01,1.))-at(max(t-.01,0.));
 float far=length(uEye-w),wide=iC.x*(.35+.65*h);vec3 side=normalize(cross(dir,uEye-w))*max(wide,uPx*far);k.z*=clamp(wide/(uPx*far),.25,1.)*(1.+(iC.w>1.5?.3:2.6*smoothstep(.01,.03,iA.w))*smoothstep(1.4,2.4,far));
 if(iC.w>1.5)k.z*=smoothstep(.45,.8,far);
 gl_Position=uVP*vec4(w+side*e,1);}`;
const STRAND_F = HEAD + `in float t,e,h;flat in vec4 k;out vec4 o;uniform float uT,uGlowK;uniform vec3 uHalo[3];uniform highp sampler3D tGas;
void main(){float q=clamp(t,0.,1.),way=k.y>.5?1.:-1.,big=step(1.5,k.w),H=clamp(h,0.,1.),rim=max(1.-e*e,0.);
 float torn=(texture(tGas,vec3(q*mix(.22,.40,big),k.y*9.1,uT*.012)).a-.5)*mix(1.2,2.4,big)*H,x=e*mix(.8,1.1,big)+torn;
 vec4 a=texture(tGas,vec3(x*.30+k.y,q*mix(.16,.42,big)-way*uT*.013,k.y*7.3+uT*.009)),b=texture(tGas,vec3(x*.17-k.y,q*mix(.62,.8,big)-way*uT*.045,k.y*3.7+uT*.012));
 float line=smoothstep(.18,.85,a.b)*(.25+1.25*smoothstep(.38,.72,b.g)),mist=smoothstep(.36,.85,b.g),foot=exp(-min(q,1.-q)*13.);
 float v=(line*1.15+mist*mix(.07,.2,big)+foot*.22)*k.z*mix(rim,rim*rim,.6)*smoothstep(0.,.03,q)*smoothstep(1.,.97,q);
 vec3 thin=mix(uHalo[0],uHalo[1],clamp(v*1.1,0.,1.))*v*.36+uHalo[2]*v*v*.085,cool=uHalo[0]*vec3(.9,.62,.5)*v*(.10+.55*line)+uHalo[1]*v*v*.16;
 o=vec4(mix(thin,cool,big)*uGlowK,clamp(v*mix(.36,.62,big),0.,.75));}`;

const STEPS = small ? 24 : 40, ribbon = Array.from({length: (STEPS + 1)*2}, (_, i) => [(i >> 1)/STEPS, i % 2 ? 1 : -1]).flat();
const strand = program(STRAND_V, STRAND_F); let strands;
function build(places, rnd) {
  if (!gas) brew();
  const rows = [], add = (d, high, x0, y0, x1, y1, wide, light, kind) => rows.push(...d, high, x0, y0, x1, y1, wide, rnd(), light, kind);
  for (const p of places) {
    const turn = p.luck*PI*2, along = (x, y) => [x*cos(turn) - y*sin(turn), x*sin(turn) + y*cos(turn)];
    if (!p.name) { // a small flame
      const high = .010 + .014*p.luck, [x, y] = along(high*.5, 0); for (let i = 0; i < 2; i++) add(p.d, high*(.6 + .5*rnd()), -x, -y, x, y, high*.26, .3, 1); continue;
    }
    const high = .016 + .10*p.size**1.35, n = round((small ? 3 : 4) + (small ? 7 : 13)*p.size), glare = 1.9/Math.sqrt(n)*min(1, .6 + p.size*2); p.top = high*.95;
    if (p.luck < .3) for (let i = 0; i < n; i++) { // a fountain: up from one point, down all round
      const a = (i + rnd()*.8)/n*PI*2, r = high*(.2 + .7*rnd()), up = high*(1.05 - .55*(r/high)*rnd()); add(p.d, up, rnd()*.004, rnd()*.004, r*cos(a), r*sin(a), high*(.05 + .07*rnd()) + .0018, glare*(.8 + .5*rnd()), 0);
    } else for (let i = 0; i < n; i++) { // a row of loops, one inside the other
      const y = (rnd() + rnd() - 1)*high*.5, k = 1 - .62*rnd()**1.4, half = high*(.30 + .22*p.luck)*k, [x0, y0] = along(-half + (rnd() - .5)*.006, y), [x1, y1] = along(half + (rnd() - .5)*.006, y*.8 + (rnd() - .5)*.012);
      add(p.d, high*k*(1 - .5*Math.abs(y)/high), x0, y0, x1, y1, high*(.04 + .08*rnd()) + .0018, glare*(.75 + .6*rnd()), 1);
    }
  }
  for (let i = 0; i < ARCHES; i++) { // prominences: great curtains of cooler gas, see stir()
    const high = .07 + .11*rnd(), half = high*(.5 + .9*rnd()), a = rnd()*PI, on = (x, y) => [x*cos(a) - y*sin(a), x*sin(a) + y*cos(a)];
    for (let j = small ? 5 : 9; j-- > 0;) { const k = .35 + .75*rnd(), mid = (rnd() - .5)*half*1.1*(1 - k*.6), y = (rnd() - .5)*half*.35, [x0, y0] = on(mid - half*k, y), [x1, y1] = on(mid + half*k*(.6 + .6*rnd()), y + (rnd() - .5)*half*.3); add([i, 0, 0], high*(k*.8 + .25*rnd()), x0, y0, x1, y1, high*(.14 + .2*rnd()), .55 + .5*rnd(), 2); }
  }
  strands = copies(ribbon, [2], rows, [4, 4, 4]); named = places.filter(p => p.name); arches.fill(null); bursts.fill(null);
}

/* ---------- what comes and goes ---------- */
// Prominences rise and fall at the edge of the star, half of them where the opening view sees it, the others where the whole globe ends.
// Flares break out at a place in sight, or somewhere on the ground if there is none. Everything follows from the time, so a paused star stands still.
let named = []; const arches = Array(ARCHES).fill(null), bursts = Array(BURSTS).fill(null), arch = new Float32Array(ARCHES*4), burst = new Float32Array(BURSTS*4), age = new Float32Array(BURSTS);
const seen = (a, c) => { const v = [cos(a)*sin(c), sin(a)*sin(c), cos(c)]; return [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(x => kit.dot(kit.turned(x), v)); }; // a direction from the camera's space: a around the line of sight, c away from it
function stir(time) {
  const chance = (i, n) => kit.random(i*7919 + n*104729 + 13);
  for (let i = 0; i < ARCHES; i++) {
    const life = time/(46 + i*3.1) + (i*.618 + .32) % 1, n = floor(life);
    if (arches[i]?.n !== n) { const rnd = chance(i, n), whole = i % 2; arches[i] = {n, d: seen(whole ? rnd()*PI*2 : .25 + rnd()*2.2, (whole ? 1.29 : .77) + (rnd() - .4)*.12)}; }
    arch.set([...arches[i].d, life - n], i*4);
  }
  for (let i = 0; i < BURSTS; i++) {
    const every = 13 + i*4.7, life = time/every + [.12, .55, .8][i], n = floor(life), s = age[i] = (life - n)*every;
    if (bursts[i]?.n !== n) {
      const rnd = chance(i + 50, n), near = named.filter(p => p.size > .15 && kit.turned(p.d)[2] > .74 && !bursts.some(b => b?.d === p.d));
      bursts[i] = {n, power: .5 + .5*rnd(), d: near[floor(rnd()*near.length)]?.d || seen(rnd()*PI*2, .3 + rnd()*.4)};
    }
    burst.set([...bursts[i].d, bursts[i].power*min(1, s/1.1)**2*Math.exp(-max(s - 1.1, 0)/3.2)], i*4);
  }
}
function feed(u, time) {
  stir(time); pour(u); gl.uniform4fv(u['uBurst[0]'], burst); gl.uniform1fv(u['uAge[0]'], age);
}

/* ---------- corona ---------- */
// A band standing on the edge of the star. Its pattern belongs to the ground below, so it turns with the star
const CORONA_V = HEAD + CAM + `layout(location=0) in vec2 aP;uniform mat3 uBelt;uniform vec2 uBand;out vec3 r,side;out float h;
void main(){float a=aP.x*6.2831853,s=sin(uBand.x);h=(aP.y*.5+.5);h*=h;vec3 d=uBelt*vec3(cos(a)*s,cos(uBand.x),sin(a)*s);r=d*uM;side=(uBelt*vec3(-sin(a),0.,cos(a)))*uM;h*=uBand.y;gl_Position=uVP*vec4(d*(.997+h),1);}`;
const CORONA_F = HEAD + `in vec3 r,side;in float h;out vec4 o;uniform float uT,uGlowK,uDim;uniform vec2 uRes,uBand;uniform vec3 uHalo[3];uniform highp sampler3D tGas;
void main(){float y=max(h,0.),lean=texture(tGas,r*.21+vec3(0,0,uT*.0021)).a-.5;vec3 q=r+side*lean*y*1.3;
 float wide=texture(tGas,q*.19+vec3(.31,uT*.0016,0)).g-.5,mid=texture(tGas,q*.55+vec3(uT*.003,.5,y*.05)).g-.5;
 vec4 ray=texture(tGas,q*1.9+vec3(0,uT*.004,y*.16-uT*.005)),fine=texture(tGas,q*7.5+vec3(y*.6-uT*.02,0,uT*.009));
 float body=.5+wide*1.5+mid*.9,helm=smoothstep(.18+y*.75,.78+y*.75,body),rays=.55+.9*smoothstep(.25,.8,ray.g)*(.7+.6*fine.g);
 float low=exp(-y*30.)*(.35+.9*body)*(.55+.9*fine.g),mist=exp(-y*10.)*(.18+.95*helm)*rays,far=exp(-y*4.6)*helm*rays,hair=smoothstep(0.,1.,1.-y/(.008+.030*fine.b*ray.g))*(.4+.6*fine.r);
 vec3 c=uHalo[2]*(low*.13+hair*.20)+uHalo[1]*(low*.26+mist*.075)+uHalo[0]*(mist*.24+far*.13);
 c*=smoothstep(uBand.y,uBand.y*.4,y)*mix(1.,.12+.88*smoothstep(.2,.68,gl_FragCoord.x/uRes.x),uDim);o=vec4(c*uGlowK,0);}`;
const corona = program(CORONA_V, CORONA_F), edge = gl.createVertexArray(), RINGS = small ? 8 : 12, ROUND = 200;
{ const v = []; for (let y = 0; y < RINGS; y++) for (let x = 0; x <= ROUND; x++) for (const j of x || !y ? [0, 1] : [0, 0, 1]) v.push(x/ROUND, (y + j)/RINGS*2 - 1); edge.n = v.length/2; gl.bindVertexArray(edge); kit.attrib(kit.buffer(new Float32Array(v)), 0, 2); gl.bindVertexArray(null); }
function glow(time) {
  const u = use(corona), {cam} = kit, d = Math.hypot(...cam.eye), y = norm(cam.eye), z = norm(kit.cross([1, 0, 0], y)); pour(u);
  gl.uniformMatrix3fv(u.uBelt, false, [...kit.cross(y, z), ...y, ...z]); gl.uniform2f(u.uBand, Math.acos(1/d), .72); gl.uniform1f(u.uT, time); gl.uniform2f(u.uRes, ...kit.size); gl.uniform1f(u.uDim, (1 - cam.s)*.8);
  gl.bindVertexArray(edge); gl.drawArrays(gl.TRIANGLE_STRIP, 0, edge.n);
}
return {
  sites: {reach: p => p.name ? .013 + .028*p.size : 0, gap: p => .062 + .055*p.size, small: named => named + 260, smallGap: .03},
  ground, surface, build, feed, glow,
  over(time) {
    const u = use(strand), [, H] = kit.size; pour(u); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.uniform1f(u.uT, time); gl.uniform1f(u.uPx, kit.mix(1.1, 1.5 + H/900, kit.cam.s)*kit.cam.lens[1]*2/H);
    gl.uniform4fv(u['uArch[0]'], arch); gl.uniform4fv(u['uBurst[0]'], burst);
    gl.bindVertexArray(strands.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, ribbon.length/2, strands.n);
  },
  // links are held up by the magnetic field: high loops of three twisted strands
  links: {
    width: 3.4, beacon: .5,
    path: `vec3 route(vec3 a,vec3 b,float t,float th,float ph){float s=max(sin(th),1e-4),k=sin(t*3.14159);vec3 d=(sin((1.-t)*th)*a+sin(t*th)*b)/s;
 d=normalize(d+cross(a,b)/s*k*(ph-.5)*th*.3);return d*(1.008+min(th*(.2+.16*ph),.10+.06*ph)*mix(1.,.75,uRest)*pow(k,.75));}`,
    look: `vec4 look(vec3 c,float q,float e,float ph,float len,float head,float base,float crowd){
 float turn=q*len*22.-uT*.9+ph*20.,open=.42*sin(q*3.14159),line=0.;for(int i=0;i<3;i++){float x=e-open*sin(turn+float(i)*2.094);line+=exp(-x*x*70.)*(.75+.25*cos(turn+float(i)*2.094));}
 float soft=exp(-e*e*3.)*(1.-e*e);
 line*=mix(1.,.5,uRest)*mix(1.,.42,crowd);soft*=mix(1.,.4,crowd);head*=mix(1.,.45,uRest)*mix(1.,.6,crowd);
 return vec4(c*base*(line*1.1+soft*.18)+mix(c,vec3(1),.45)*head*(line*1.6+soft*.5),clamp(line*.6+soft*.55,0.,.92)*mix(.9,.5,crowd));}`,
  },
};
};
