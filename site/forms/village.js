// The form "village": it is night, and every place is a village at the shore of a fjord or in a valley between snowy mountains.
// The more it is used, the more houses; the larger ones have a church, the first one a lighthouse. Firs and mountains fill the rest.
(window.FORMS ||= {}).village = kit => {
'use strict';
const {gl, small, HEAD, NOISE, CAM, LIT, AIR, program, buffer, copies, use, cubes, norm} = kit, {sin, cos, sqrt, max, floor, PI} = Math;

/* ---------- ground: runs once, while the planet is baked ---------- */
// returns height, where firs like to grow, and how close a village is
const ground = `
vec3 ground(vec3 d,vec2 f){
 vec3 w=warp(d*2.3+uSeed,5),v=warp(d*13.+uSeed.zxy,4),q=d+w*.30+v*.012;
 float c=fbm(d*1.7+w*.55+uSeed,6),inland=smoothstep(.40,.56,c);                       // where land is
 float arm=abs(fbm(q*3.1+uSeed.yzx,4)-.5)*2.,side=abs(fbm(q*7.3+uSeed.zxy,4)-.5)*2.;  // fjords and their side valleys, thin winding lines
 float wall=smoothstep(.10,.30,arm)*(.35+.65*smoothstep(.03,.30,side)),peaks=ridge(d*5.6+w*.5+uSeed.yxz,8),range=smoothstep(.38,.52,fbm(d*3.7+uSeed.zyx+7.,3)); // mountains come in ranges
 float h=.012+(c-.42)*.10+inland*wall*(.02+.05*peaks+range*(.10+.78*pow(peaks,1.35)));
 h=mix(-.03-.12*smoothstep(.07,.0,arm),h,smoothstep(.066,.096,arm+(v.x+v.y)*.03));    // the sea fills the deepest ones
 h=mix(-.10,h,smoothstep(.30,.42,c+(peaks-.4)*.10));
 float home=0.,level=0.;
 for(int i=0;i<8;i++){Place p;if(!place(d,i,p))break;if(!p.named)continue;float r=length((d-p.d)/p.reach+v*.35);
  level=max(level,smoothstep(1.,.55,r));home=max(home,exp(-r*r*2.6)*(.45+.55*p.size)*smoothstep(1.25,.9,r));}
 h=h>0.?mix(h,min(h,.012+h*.22),level):mix(h,h*.6,level);                              // villages stand on gentle ground
 if(h>.28)h=.28+.21*(1.-exp((.28-h)/.21));                                              // no summit is cut off flat
 float firs=smoothstep(.17,.06,h)*smoothstep(.004,.014,h)*smoothstep(.42,.58,vn(d*19.+uSeed)*.6+v.z+.22);
 return vec3(SEA+clamp(h,-.45,.495),firs,home);}`;

/* ---------- surface ---------- */
// the aurora as seen in the water and on the snow: rays standing on the horizon; e is a direction along the ground, y the height above it
const GLOW = `uniform vec3 uHalo[3];
vec3 curtain(vec3 e,float y){float t=uT*.05,fold=vn(e*4.+t),fine=vn(e*19.+t*2.);return (uHalo[0]*exp(-y*2.6)+uHalo[1]*exp(-y*1.3)*.5)*(.15+2.2*fold*fold)*(.25+1.5*fine*fine);}
`;
const surface = NOISE + GLOW + `
vec3 bend(vec3 N,vec3 p,float t){vec3 a=dFdx(p),b=dFdy(p),r=cross(b,N),s=cross(N,a);float k=dot(a,r); // a fine relief t bends the normal
 return normalize(abs(k)*N-sign(k)*(dFdx(t)*r+dFdy(t)*s));}
void main(){vec3 D=normalize(d);vec4 a=texture(tA,D),b=texture(tB,D);float px=length(fwidth(D)),h=a.a-SEA,up=high(D,0.),close=smoothstep(.0018,.0004,px),f=b.a-.5;
 vec3 n0=normalize(a.rgb*2.-1.),N0=normalize(uM*D),V=normalize(uEye-w),S=uSun*uM,M=normalize(MOON)*uM;float mu=dot(N0,uSun),steep=1.-dot(n0,D);
 float land=smoothstep(-.0015,.0015,h+f*.004),warm=textureLod(tB,D,2.).r,wide=textureLod(tB,D,4.5).r,afar=smoothstep(1.5,3.,length(uEye));vec3 c=vec3(0),sun=sunTint(mu)*uSunK*mix(1.,.8,afar);
 vec3 away=normalize(-V-N0*dot(-V,N0)); // along the ground, towards the aurora on the horizon
 if(land>0.){
  float drift=vn(vec3(D.x*70.,D.y*190.,D.z*70.)+b.a*4.),grit=vn(D*1400.),stone=ridge(D*150.+uSeed,3);
  float snow=smoothstep(.50,.26,steep+f*.30+stone*.12-.30*afar)*smoothstep(-.001,.006,h+f*.01);
  vec3 N=bend(normalize(uM*n0),w,(drift*.0006*snow+stone*.0013*(1.-snow)+grit*.0001)*close);
  vec3 g=mix(mix(uPal[0],uPal[1],stone)*(.5+b.a),mix(uPal[3],uPal[5],drift*.6+b.a*.5),snow);g=mix(g,uPal[0]*.8,b.b*.30*(.5+b.a));
  float open=.25+.75*hollow(D,up),ml=max(dot(N,uM*M),0.);ml*=.2+.8*lit(D,up,M);
  c=g*(sun*max(dot(N,uSun),0.)*(mu>-.1?lit(D,up,S):1.)+uFill*(.13*open+1.0*ml*ml*open));
  c+=g*uHalo[0]*open*(.10+1.1*pow(max(dot(N,normalize(N0*.55+away)),0.),2.5))*.42;      // green light from the sky
  c+=g*uLamp*(warm*warm*.85+wide*.12);                                               // and warm light from the windows
  // paths and lanterns between the houses
  vec3 q=D*560.,i=floor(q),k=fract(q)-.5;c+=uLamp*warm*step(.90,h1(i+5.))*exp(-dot(k,k)*40.)*(1.-smoothstep(.4,1.6,px*560.))*2.2+uLamp*warm*warm*.10*smoothstep(.4,1.6,px*560.);
 }
 if(land<1.){ // water, calm and black: it shows what stands above it
  vec3 g=vec3(vn(D*240.+vec3(0,uT*.10,0)),vn(D*240.+vec3(9,0,uT*.12)),vn(D*240.+vec3(uT*.09,5,5)))-.5,g2=vec3(vn(D*900.+uT*.2),vn(D*900.+7.-uT*.2),vn(D*900.+19.))-.5;
  vec3 N=normalize(N0+uM*(g*.045+g2*.05*close)),R=reflect(-V,N);float y=max(dot(R,N0),0.),F=.03+.97*pow(1.-max(dot(N,V),0.),5.);
  vec3 sea=mix(uSea[1],uSea[0],smoothstep(.0,-.05,h)),r=normalize(R-N0*dot(R,N0));
  vec3 q=sea*(uFill*.5+sun*max(mu,0.))+curtain(r,y)*(F+.30)*(1.-.75*afar)+uFill*.10*(F+.10)+sun*pow(max(dot(N,normalize(uSun+V)),0.),160.)*.6;
  float lit1=textureLod(tB,normalize(D+g*.03),2.).r;q+=uLamp*lit1*lit1*.9*pow(vn(D*600.+uT*.4),2.);      // windows of the village at the shore
  float ice=smoothstep(-.022,-.002,h+f*.03)*smoothstep(.45,.6,vn(D*150.+uSeed)*.5+vn(D*47.)*.5+.1);q=mix(q,uPal[3]*(uFill*.30+uHalo[0]*.10+uLamp*warm*.3),ice*.55);
  c=mix(q,c,land);}
 o=vec4(c,1);}`;

/* ---------- houses, church towers and firs ---------- */
const LAND = `float shore(vec3 D){return textureLod(tA,D,0.).a-SEA;}
vec3 stand(vec3 D){return D*(1.+RELIEF*max(shore(D),0.));}
`;
// aP: aside, level (0 ground, 1 eaves, 2 ridge), ahead. iD: place, turn; iB: width, depth, height of the wall, height of the roof (less than 0: a spire)
const HOUSE_V = HEAD + CAM + `layout(location=0) in vec3 aP;layout(location=1) in vec4 iD;layout(location=2) in vec4 iB;uniform samplerCube tA;out vec3 w,l;flat out vec3 size;flat out float luck;
` + LAND + `void main(){vec3 D=normalize(iD.xyz),t=normalize(cross(vec3(.02,1,.01),D)),b=cross(D,t);float s=sin(iD.w),c=cos(iD.w);vec3 x=t*c+b*s,z=b*c-t*s,p=aP;
 bool roof=p.y>1.5;if(roof&&iB.w<0.)p.z=0.;float y=p.y<.5?-.0025:roof?iB.z+abs(iB.w):iB.z;l=vec3(p.x*iB.x,y,p.z*iB.y);size=iB.xyz;luck=fract(dot(iD.xyz,vec3(371,173,97)));
 w=uM*(stand(D)+x*l.x+D*y+z*l.z);gl_Position=shore(D)>.003?uVP*vec4(w,1):vec4(2,2,2,1);}`; // never in the water
const HOUSE_F = HEAD + CAM + LIT + AIR + `in vec3 w,l;flat in vec3 size;flat in float luck;out vec4 o;uniform vec3 uFill,uLamp,uHalo[3],uPal[6];uniform float uSunK;
float h1(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
void main(){vec3 N=normalize(cross(dFdx(w),dFdy(w))),U=normalize(w),v=w-uEye;if(dot(N,v)>0.)N=-N;float mu=dot(U,uSun),top=step(size.z,l.y);bool gable=abs(dot(N,U))<.05;
 vec3 paint=luck<.42?vec3(.30,.035,.02):luck<.62?vec3(.34,.19,.05):luck<.8?vec3(.10,.07,.05):vec3(.42,.40,.36),g=gable?paint:uPal[5]*.9;
 vec3 c=g*(sunTint(mu)*uSunK*max(dot(N,uSun),0.)+uFill*(.16+.8*pow(max(dot(N,normalize(MOON)),0.),2.))+uHalo[0]*.08+uLamp*(gable?.55*exp(-l.y*260.):0.));
 if(gable){float x=abs(abs(l.x)-size.x*.5)<abs(abs(l.z)-size.y*.5)?l.z:l.x;vec2 q=vec2(x,l.y-.0004)/vec2(.0017,.0021),i=floor(q),f=fract(q),e=fwidth(q);
  float glass=step(.30,h1(i+luck*91.+N.xy*3.))*smoothstep(.18,.28,f.x)*smoothstep(.82,.72,f.x)*smoothstep(.22,.32,f.y)*smoothstep(.80,.70,f.y);
  c+=uLamp*mix(glass*2.6,.62,smoothstep(.35,1.1,max(e.x,e.y)))*step(l.y,size.z+.001);}
 vec4 fog=air(normalize(v),length(v),5);o=vec4(c*fog.a+fog.rgb,1);}`;
const FIR_V = HEAD + CAM + `layout(location=0) in vec3 aP;layout(location=1) in vec4 iD;uniform samplerCube tA;out vec3 w;out float y;
` + LAND + `void main(){vec3 D=normalize(iD.xyz),t=normalize(cross(vec3(.02,1,.01),D)),b=cross(D,t);y=aP.y;float a=shore(D);vec3 n=normalize(textureLod(tA,D,1.).rgb*2.-1.);
 w=uM*(stand(D)+(t*aP.x+b*aP.z)*iD.w*.30+D*(aP.y*iD.w-.0004));gl_Position=a>.004&&a<.24&&dot(n,D)>.72?uVP*vec4(w,1):vec4(2,2,2,1);}`; // not in the water, not on rock faces
const FIR_F = HEAD + CAM + LIT + AIR + `in vec3 w;in float y;out vec4 o;uniform vec3 uFill,uHalo[3],uPal[6];uniform float uSunK;
void main(){vec3 N=normalize(cross(dFdx(w),dFdy(w))),v=w-uEye;if(dot(N,v)>0.)N=-N;vec3 U=normalize(w);float white=smoothstep(.15,.95,y+.35*fract(y*2.));
 vec3 c=mix(vec3(.012,.03,.025),uPal[4]*.7,white*.75)*(sunTint(dot(U,uSun))*uSunK*max(dot(N,uSun),0.)+uFill*(.16+.8*max(dot(N,normalize(MOON)),0.))+uHalo[0]*.16);vec4 fog=air(normalize(v),length(v),4);o=vec4(c*fog.a+fog.rgb,1);}`;

/* ---------- lighthouse and smoke ---------- */
const TALL = .046; // of the lighthouse
const HOUSE_L = HEAD + CAM + `layout(location=0) in vec3 aP;layout(location=1) in vec3 iD;uniform samplerCube tA;out vec3 w,l;
` + LAND + `void main(){vec3 D=normalize(iD),t=normalize(cross(vec3(.02,1,.01),D)),b=cross(D,t);l=aP;w=uM*(stand(D)+(t*aP.x+b*aP.z+D*aP.y)*${TALL});gl_Position=uVP*vec4(w,1);}`;
const HOUSE_LF = HEAD + CAM + LIT + `in vec3 w,l;out vec4 o;uniform vec3 uFill,uLamp,uHalo[3];uniform float uSunK;
void main(){vec3 N=normalize(cross(dFdx(w),dFdy(w)));if(dot(N,uEye-w)<0.)N=-N;vec3 g=l.y>.92?vec3(.25,.02,.015):l.y>.74?vec3(.05):mix(vec3(.75),vec3(.45,.03,.02),step(.5,fract(l.y*3.1)));
 vec3 c=g*(sunTint(dot(normalize(w),uSun))*uSunK*max(dot(N,uSun),0.)+uFill*(.16+.8*max(dot(N,normalize(MOON)),0.))+uHalo[0]*.15+uLamp*.25*exp(-l.y*9.));if(l.y>.80&&l.y<.92)c=uLamp*5.;o=vec4(c,1);}`;
// two beams go round, a full turn takes 24 seconds; they are flat ribbons that face the eye
const RAY_V = HEAD + CAM + `layout(location=0) in vec2 aP;uniform vec3 uAt;uniform samplerCube tA;uniform float uT;out vec2 q;
` + LAND + `void main(){vec3 D=uAt,t=normalize(cross(vec3(.02,1,.01),D)),b=cross(D,t);float a=uT*.262+1.+(aP.y>1.5?3.1416:0.),y=mod(aP.y,2.);vec3 r=uM*(t*cos(a)+b*sin(a)),p=uM*(stand(D)+D*${TALL}*.86)+r*y*.20;
 vec3 s=normalize(cross(r,uEye-p));q=vec2(aP.x,y);gl_Position=uVP*vec4(p+s*aP.x*(.0016+.020*y),1);}`;
const RAY_F = HEAD + `in vec2 q;out vec4 o;uniform vec3 uLamp;uniform float uGlowK;void main(){float y=1.-q.y;o=vec4(uLamp*exp(-q.x*q.x*4.5)*(1.-q.x*q.x)*y*y*(.35+1.3*exp(-q.y*9.))*.75*uGlowK,0);}`;
const SMOKE_V = HEAD + CAM + `layout(location=0) in vec2 aP;layout(location=1) in vec3 iD;layout(location=2) in vec2 iB;uniform samplerCube tA;out vec2 q;out vec3 w;flat out float luck;
` + LAND + `void main(){vec3 D=normalize(iD),wind=normalize(cross(vec3(.3,1.,.2),D));float y=aP.y;vec3 p=uM*(stand(D)+D*(.005+y*iB.x)+wind*iB.x*(.15*y+.5*y*y)),s=normalize(cross(uM*D,uEye-p));
 q=vec2(aP.x,y);luck=iB.y;w=p+s*aP.x*iB.x*(.035+.20*y);gl_Position=shore(D)>.003?uVP*vec4(w,1):vec4(2,2,2,1);}`;
const SMOKE_F = HEAD + NOISE + `in vec2 q;in vec3 w;flat in float luck;out vec4 o;uniform float uT;uniform vec3 uFill,uLamp,uHalo[3];
void main(){float n=fbm(vec3(q.x*1.6,q.y*4.5-uT*.16,luck*60.),4),a=(1.-smoothstep(.2,1.,abs(q.x)+(.5-n)*.9))*smoothstep(1.,.3,q.y)*smoothstep(0.,.06,q.y)*smoothstep(.25,.6,n+.15);if(a<.01)discard;
 o=vec4(uFill*.42+uHalo[0]*.10+uLamp*.5*exp(-q.y*9.),a*.55);}`;

const house = program(HOUSE_V, HOUSE_F), fir = program(FIR_V, FIR_F), tower = program(HOUSE_L, HOUSE_LF), ray = program(RAY_V, RAY_F), smoke = program(SMOKE_V, SMOKE_F);
const quad = (a, b, c, d) => [a, b, c, a, c, d].flat(), h = .5, H = .58; // the roof reaches a little over the walls
const HOME = [quad([-h,0,h],[h,0,h],[h,1,h],[-h,1,h]), quad([h,0,-h],[-h,0,-h],[-h,1,-h],[h,1,-h]), quad([h,0,h],[h,0,-h],[h,1,-h],[h,1,h]), quad([-h,0,-h],[-h,0,h],[-h,1,h],[-h,1,-h]),
  quad([H,1,H],[H,1,-H],[0,2,-H],[0,2,H]), quad([-H,1,-H],[-H,1,H],[0,2,H],[0,2,-H]), [-h,1,h,h,1,h,0,2,h], [h,1,-h,-h,1,-h,0,2,-h]].flat();
const turned = (rings, n) => { const o = [], at = ([r, y], i) => [r*cos(i/n*2*PI), y, r*sin(i/n*2*PI)]; for (let k = 1; k < rings.length; k++) for (let i = 0; i < n; i++) o.push(...quad(at(rings[k-1], i), at(rings[k-1], i+1), at(rings[k], i+1), at(rings[k], i))); return o; };
const FIR = turned([[1, .12], [.35, .52], [.75, .45], [0, 1]], small ? 4 : 5), LIGHT = turned([[.17, -.08], [.10, .74], [.15, .74], [.15, .79], [.085, .79], [.085, .92], [.125, .92], [0, 1.06]], 12);
const STEPS = 8, ribbon = buffer(new Float32Array(Array.from({length: (STEPS + 1)*2}, (_, i) => [i % 2 ? 1 : -1, (i >> 1)/STEPS]).flat()));

let homes, firs, lights, rays, plumes, at;
function build(places, rnd) {
  const rows = [], trees = [], smoky = [], beside = (d, away, turn) => { const e = norm([d[2], .001, -d[0]]), k = [d[1]*e[2]-d[2]*e[1], d[2]*e[0]-d[0]*e[2], d[0]*e[1]-d[1]*e[0]]; return norm([0,1,2].map(i => d[i] + (e[i]*cos(turn) + k[i]*sin(turn))*away)); };
  // the lighthouse of the first place stands where its land ends
  const first = places[0], spot = [.03, 0]; if (first.name) search: for (let r = .026; r < .12; r += .008) for (let i = 0; i < 24; i++) if (kit.heightAt(beside(first.d, r + .012, i*PI/12)) < 0) { spot[0] = r; spot[1] = i*PI/12; break search; }
  at = beside(first.d, ...spot);
  for (const p of places) {
    const ground = max(0, kit.heightAt(p.d))*kit.world.u.uRelief; p.top = ground + .008;
    if (p.name) {
      const size = p.size, n = floor(size > .1 ? 14 + size*100 : 5 + rnd()*7), spread = size > .1 ? .016 + .034*size : .013, main = rnd()*3.1, taken = p === first ? [[cos(spot[1])*spot[0], sin(spot[1])*spot[0], .007]] : [];
      const free = (x, y, r) => taken.every(t => (t[0] - x)**2 + (t[1] - y)**2 > (t[2] + r)**2) && taken.push([x, y, r]);
      if (size > .1) { // a church in the middle, its tower beside it
        const s = .8 + .7*size; taken.push([0, 0, .012*s]); rows.push(...p.d, main, .0075*s, .015*s, .006*s, .006*s, ...beside(p.d, .0095*s, main + PI/2 + PI), main, .0052*s, .0052*s, .016*s, -.017*s); p.top = ground + .034*s; }
      for (let i = 0; i < n*4 && taken.length < n; i++) { // houses stand in rows along the slope, with gaps
        const a = rnd()*2*PI, r = spread*sqrt(rnd()), x = cos(a)*r, y = sin(a)*r, w = .0042 + .0022*rnd(), long = w*(1.1 + .7*rnd()); if (!free(x, y, w*.72)) continue;
        const d = beside(p.d, r, a); rows.push(...d, main + (rnd() < .3 ? PI/2 : 0) + (rnd() - .5)*.3, w, long, .0026 + .0016*rnd(), w*.62); if (rnd() < (size > .1 ? .16 : .3)) smoky.push(...d, .016 + .014*rnd(), rnd()); }
    }
    const groves = small ? 14 : 34; for (let i = 0; i < groves; i++) { const r = (p.name ? .012 + .035*p.size : 0) + .055*rnd()**.7; trees.push(...beside(p.d, r, rnd()*2*PI), .0035 + .0045*rnd()); }
  }
  homes = copies(HOME, [3], rows, [4, 4]); firs = copies(FIR, [3], trees, [4]); lights = copies(LIGHT, [3], [...at], [3]); plumes = copies(ribbon, [2], smoky, [3, 2]);
  rays = copies([-1,0, 1,0, 1,.999, -1,0, 1,.999, -1,.999, -1,2, 1,2, 1,2.999, -1,2, 1,2.999, -1,2.999], [2], [0], [1]);
}
const show = (q, what, shape) => { cubes(use(q)); gl.bindVertexArray(what.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, shape.length/3, what.n); };
return {
  sites: {reach: p => p.name ? p.size ? .034 + .040*p.size : .022 : 0, gap: p => .056 + .095*p.size, small: named => named + 210, smallGap: .040},
  ground, surface, build, links: {beacon: .5},
  solid() { show(house, homes, HOME); show(tower, lights, LIGHT); show(fir, firs, FIR); },
  glow(time) { const u = use(ray); cubes(u); gl.uniform3fv(u.uAt, at); gl.uniform1f(u.uT, time); gl.bindVertexArray(rays.vao); gl.drawArrays(gl.TRIANGLES, 0, 12); },
  over(time) { const u = use(smoke); cubes(u); gl.uniform1f(u.uT, time); gl.uniform3f(u.uSeed, 3, 5, 7); gl.bindVertexArray(plumes.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (STEPS + 1)*2, plumes.n); },
};
};
