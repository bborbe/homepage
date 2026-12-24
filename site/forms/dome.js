// The form "dome": every place is an impact crater somebody has moved into. Terraces are cut into its walls, and glass domes
// with gardens stand on its floor; the more it is used, the wider the crater and the more domes. Some small ones sit on table mountains.
(window.FORMS ||= {}).dome = kit => {
'use strict';
const {gl, small, HEAD, NOISE, CAM, LIT, AIR, program, buffer, copies, use, cubes, norm, dot} = kit, {sin, cos, sqrt, max, floor} = Math;
const TABLE = .30; // named places without size and with less luck than this stand on a table mountain

/* ---------- ground: runs once, while the planet is baked ---------- */
// returns height, how steep and layered the rock is meant to be, and how much is built there
const ground = `
float steps(float x,float n){x*=n;float i=floor(x),f=x-i;return (i+smoothstep(.62,.98,f))/n;} // a staircase
vec3 ground(vec3 d,vec2 f){
 float h=.05+(f.x-SEA)*.62,built=0.,rock=f.y,sum=0.,all=0.,wild=1.,pits=0.;vec3 w=warp(d*16.+uSeed,4),v=warp(d*60.+uSeed.yzx,3);
 h+=.018*pow(1.-abs(sin(dot(d,normalize(uSeed-90.))*150.+w.x*9.+v.y*1.5)),1.6)*smoothstep(.55,.35,vn(d*4.+uSeed.zxy)); // dunes
 for(int i=0;i<8;i++){Place p;if(!place(d,i,p))break;
  float R=p.reach*.72,big=float(p.named)*smoothstep(0.,.3,p.size);vec3 o=(d-p.d)/R+(w*.16+v*.05);float r=length(o),level=.20;if(r>1.45)continue;
  if(p.named&&p.size==0.&&p.luck<${TABLE}){ // a table mountain: cliffs in layers, flat on top
   float up=smoothstep(.74,.42,r+.12*(fbm(o*2.5+p.luck*30.,4)-.5));float a=smoothstep(1.,.8,r);sum+=a*a*a*(level+steps(up,3.)*R*.62/uRelief);all+=a*a*a;wild*=1.-a;built=max(built,smoothstep(.5,.3,r));continue;}
  vec3 e=o/max(r,.01);float deep=R*(.20+.06*p.luck)/uRelief,rays=ridge(e*3.2+p.luck*50.,4);
  float wall=smoothstep(.36,.64,r),bowl=mix(wall,steps(wall,4.),float(p.named)*.92);                       // people cut terraces, nature does not
  float rim=exp(-sq((r-.68)*(r<.68?9.:4.2)))*(.75+.5*vn(e*2.+p.luck*20.)),spill=smoothstep(1.35,.75,r)*rays*.10;
  float crater=level-deep*(1.-bowl)+R*(.115*rim+spill*.35)/uRelief+(p.named?0.:.05*exp(-r*r*90.)*R/uRelief);
  float a=smoothstep(1.35,.70,r);if(p.named){sum+=a*a*a*crater;all+=a*a*a;wild*=1.-a;}else pits+=(crater-level)*a;
  built=max(built,float(p.named)*smoothstep(.72,.6,r)*(.45+.55*big));}
 if(all>0.)h=mix(sum/all,h,wild);h+=pits; // the same in any order, or there would be seams
 h=mix(h,min(h,.012+(f.x-SEA)*.9),rock*(1.-built)); // the canyon cuts through everything but the settlements
 return vec3(SEA+clamp(h,0.,.495),rock,built);}`;

/* ---------- surface ---------- */
const surface = NOISE + `
vec3 bend(vec3 N,vec3 p,float t){vec3 a=dFdx(p),b=dFdy(p),r=cross(b,N),s=cross(N,a);float k=dot(a,r); // a fine relief t bends the normal
 return normalize(abs(k)*N-sign(k)*(dFdx(t)*r+dFdy(t)*s));}
void main(){vec3 D=normalize(d);vec4 a=texture(tA,D),b=texture(tB,D);float px=length(fwidth(D)),h=a.a-SEA,up=high(D,0.),close=smoothstep(.0018,.0004,px);
 vec3 n0=normalize(a.rgb*2.-1.),N0=normalize(uM*D),V=normalize(uEye-w),S=uSun*uM,M=normalize(MOON)*uM;float mu=dot(N0,uSun),steep=1.-dot(n0,D),f=b.a-.5;
 float afar=smoothstep(1.5,3.,length(uEye)),flat1=smoothstep(.14,.04,steep),big=vn(D*7.+uSeed),grit=vn(D*1400.),stone=ridge(D*170.+uSeed,3);
 // wind draws ripples into the sand
 float wave=sin(dot(D,normalize(uSeed.yzx-100.))*1500.+vn(D*45.)*16.+vn(D*160.)*3.),sand=flat1*smoothstep(.62,.40,big*.6+b.a*.5)*(1.-b.r);
 vec3 N=bend(normalize(uM*n0),w,(wave*.00022*sand+stone*.0010*(1.-sand)+grit*.00010)*close);
 // rock in layers, the same at the same height all over the world
 float y=h*46.+f*2.2+vn(D*22.)*1.2,layer=vn(vec3(y,3.,7.))*.65+vn(vec3(y*3.1,9.,1.))*.35;
 vec3 cliff=mix(mix(uPal[0],uPal[1],smoothstep(.2,.5,layer)),mix(uPal[2],uPal[5],smoothstep(.6,.85,layer)),smoothstep(.4,.7,layer))*(.75+.8*stone);cliff=mix(cliff,uPal[2],.4*afar);
 vec3 plain=mix(mix(uPal[1],uPal[2],smoothstep(.3,.6,b.a+big*.3-.1)),mix(uPal[3],uPal[4],b.a),smoothstep(.35,.7,big+f*.8));
 plain=mix(plain,uPal[1]*(.6+.8*b.a),afar*smoothstep(.45,.62,vn(D*2.6+uSeed.zxy)*.7+b.a*.35)*.8); // from far away dark plains show
 vec3 g=mix(cliff,plain*(.8+.25*stone+.12*wave*sand*close),flat1);g=mix(g,uPal[4]*.85,b.r*flat1*.45);
 float open=.3+.7*hollow(D,up),shade=mu>-.1?lit(D,up,S):1.,ml=max(dot(N,uM*M),0.);if(mu<.6)ml*=.3+.7*lit(D,up,M);
 vec3 c=g*(sunTint(mu)*uSunK*mix(1.,.40,afar)*max(dot(N,uSun),0.)*shade+uFill*(.14*open+.95*ml*ml*open));
 // lamps on the terraces, where it is dark enough
 float dark=1.-.93*smoothstep(-.04,.25,mu)*shade;vec3 q=D*520.,i=floor(q),k=fract(q)-.5;
 c+=uLamp*b.r*dark*(step(.93,h1(i+5.))*exp(-dot(k,k)*60.)*(1.-smoothstep(.4,1.5,px*520.))*3.*smoothstep(.015,.05,steep)+.03+.05*smoothstep(.4,1.5,px*520.)*b.r);
 o=vec4(c,1);}`;

/* ---------- domes ---------- */
// The dome is a net of triangles, as real ones are; their edges are the frame. Inside, the ray of sight is followed to the garden on the floor.
const DOME_V = HEAD + CAM + `layout(location=0) in vec3 aP;layout(location=1) in vec3 aE;layout(location=2) in vec3 iD;layout(location=3) in vec2 iB;uniform samplerCube tA;
out vec3 w,l,e;flat out mat3 B;flat out vec2 id;
void main(){vec3 D=normalize(iD),t=normalize(cross(vec3(.02,1,.01),D)),b=cross(D,t);B=uM*mat3(t,D,b);l=aP;e=aE;id=iB;
 w=uM*D*(1.+RELIEF*(textureLod(tA,D,1.).a-SEA)-iB.x*.10)+B*aP*iB.x;gl_Position=uVP*vec4(w,1);}`;
const DOME_F = HEAD + NOISE + CAM + LIT + AIR + `in vec3 w,l,e;flat in mat3 B;flat in vec2 id;out vec4 o;uniform vec3 uFill,uLamp,uPal[6];uniform float uSunK;
void main(){vec3 v=normalize(w-uEye),V=v*B,N=normalize(l),S=uSun*B;float mu=dot(B[1],uSun),day=smoothstep(-.05,.3,mu);
 vec3 light=sunTint(mu)*uSunK*.75+uFill*.5;
 // the floor: beds of green in rings, white paths between them, warm lamps along the paths
 float t=-l.y/min(V.y,-.02);vec3 q=l+V*t;float r=length(q.xz);bool floorSeen=V.y<-.02&&r<1.;
 vec3 back=vec3(0);
 if(floorSeen){float a=atan(q.z,q.x),n=6.+floor(id.y*5.),ring=abs(fract(r*3.+.15)-.5),spoke=abs(fract(a*n/6.2832)-.5)*r*2.,tree=vn(vec3(q.xz*16.,id.y*40.)),leaf=vn(vec3(q.xz*45.,id.y*9.));
  float path=max(smoothstep(.40,.46,ring),smoothstep(.09,.04,spoke));back=mix(mix(vec3(.03,.13,.03),vec3(.20,.42,.07),tree*.7+leaf*.3),vec3(.75,.66,.52),path*.8)*light*(.35+.9*tree*(1.-path)+.4*path);
  back+=uLamp*(path*.12+pow(leaf,7.)*1.6)*(1.1-day*.85);}
 else back=mix(vec3(.05,.13,.12),vec3(.13,.24,.27),clamp(l.y,0.,1.))*light*1.2;   // over the garden: moist air
 
 // glass: the brighter the flatter it is seen, with sky, ground and sun in it
 float F=.10+.90*pow(1.-max(dot(N,-V),0.),4.);vec3 R=reflect(V,N);
 vec3 sky=mix(uPal[2]*.45,mix(uFill*.8,vec3(.16,.34,.50),smoothstep(0.,.5,R.y)),smoothstep(-.1,.12,R.y))*(.35+.65*day);
 vec3 c=back*vec3(.80,.95,.98)*(1.-F)+sky*F+sunTint(mu+.05)*uSunK*(pow(max(dot(R,S),0.),500.)*14.+pow(max(dot(R,S),0.),24.)*.22);
 c+=uFill*pow(max(dot(R,normalize(MOON)*B),0.),60.)*.7;
 vec3 g=e/max(fwidth(e),1e-4);float bar=1.-smoothstep(.3,1.1,min(min(g.x,g.y),g.z)),ringed=smoothstep(.13,.10,l.y);
 vec3 metal=(uPal[5]*.8)*(sunTint(mu)*uSunK*max(dot(N,S),0.)+uFill*(.15+.6*max(dot(N,normalize(MOON)*B),0.)));
 c=mix(c,metal,max(bar*.42,ringed));c+=uLamp*ringed*step(.6,fract(atan(l.z,l.x)*5.1))*smoothstep(.03,.07,l.y)*(1.3-day);
 vec4 fog=air(v,length(w-uEye),5);o=vec4(c*fog.a+fog.rgb,1);}`;

/* ---------- boulders ---------- */
const STONE_V = HEAD + NOISE + CAM + `layout(location=0) in vec3 aP;layout(location=2) in vec3 iD;layout(location=3) in vec2 iB;uniform samplerCube tA;out vec3 w,l,n;
void main(){vec3 D=normalize(iD),t=normalize(cross(vec3(.02,1,.01),D)),b=cross(D,t),p=aP*(1.+1.1*(vn(aP*1.6+iB.y*90.)-.5)+.5*(vn(aP*4.+iB.y*70.)-.5))*vec3(1.,.72,1.);
 l=p*3.+iB.y*50.;n=uM*(t*p.x+D*p.y+b*p.z);w=uM*D*(1.+RELIEF*(textureLod(tA,D,0.).a-SEA)+iB.x*.15)+n*iB.x;gl_Position=uVP*vec4(w,1);}`;
const STONE_F = HEAD + NOISE + CAM + LIT + AIR + `in vec3 w,l,n;out vec4 o;uniform vec3 uFill,uPal[6];uniform float uSunK;
void main(){vec3 v=w-uEye,N=normalize(cross(dFdx(w),dFdy(w)));if(dot(N,v)>0.)N=-N;float f=fbm(l*2.,3),mu=dot(normalize(w),uSun);N=normalize(N+normalize(n)*.4+(f-.5)*.5);
 vec3 c=mix(uPal[1],uPal[3],f)*(sunTint(mu)*uSunK*max(dot(N,uSun),0.)+uFill*(.10+.85*pow(max(dot(N,normalize(MOON)),0.),2.)));
 vec4 fog=air(normalize(v),length(v),5);o=vec4(c*fog.a+fog.rgb,1);}`;

// a ball made of triangles: every face of an icosahedron cut into k x k smaller ones; each corner also says which edges it is on
function ball(k, keep) {
  const g = (1 + sqrt(5))/2, v = [[-1,g,0],[1,g,0],[-1,-g,0],[1,-g,0],[0,-1,g],[0,1,g],[0,-1,-g],[0,1,-g],[g,0,-1],[g,0,1],[-g,0,-1],[-g,0,1]], out = [];
  for (const [a, b, c] of [[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]]) {
    const at = (i, j) => norm([0,1,2].map(x => v[a][x] + (v[b][x] - v[a][x])*i/k + (v[c][x] - v[a][x])*j/k));
    for (let i = 0; i < k; i++) for (let j = 0; i + j < k; j++) for (const t of i + j < k - 1 ? [[[0,0],[1,0],[0,1]], [[1,0],[1,1],[0,1]]] : [[[0,0],[1,0],[0,1]]]) {
      const p = t.map(([x, y]) => at(i + x, j + y)); if (p.some(q => q[1] > keep)) p.forEach((q, n) => out.push(...q, +(n === 0), +(n === 1), +(n === 2))); } }
  return out;
}
const HALF = ball(4, .02), ROCK = ball(small ? 2 : 3, -2);
const glass = program(DOME_V, DOME_F), stone = program(STONE_V, STONE_F); let domes, stones;

function build(places, rnd) {
  const glassy = [], rocky = [], top = Math.max(0, kit.heightAt(places[0]?.d || [0, 0, 1]));
  const beside = (d, away, turn) => { const e = norm([d[2], .001, -d[0]]), k = [d[1]*e[2]-d[2]*e[1], d[2]*e[0]-d[0]*e[2], d[0]*e[1]-d[1]*e[0]]; return norm([0,1,2].map(i => d[i] + (e[i]*cos(turn) + k[i]*sin(turn))*away)); };
  for (const p of places) {
    const R = p.reach*.72, turn = rnd()*6.3, ground = max(0, kit.heightAt(p.d))*kit.world.u.uRelief; p.foot = ground; p.top = ground + .01;
    if (p.name) {
      const main = R*(p.size > .1 ? .20 : .19), n = floor(p.size*11 + rnd()*2.5), taken = [[0, 0, main]]; glassy.push(...p.d, main, rnd()); p.top = ground + main;
      for (let i = 0, tries = 0; i < n && tries < 90; tries++) { // smaller domes find room on the floor
        const r = R*(.05 + .05*rnd()), a = rnd()*6.3, far = R*(.18 + .26*rnd()), x = cos(a)*far, y = sin(a)*far; if (taken.some(([u, v, s]) => Math.hypot(u - x, v - y) < (s + r)*1.08)) continue;
        taken.push([x, y, r]); glassy.push(...beside(p.d, far, a), r, rnd()); i++; }
    }
    for (let i = small ? 3 : p.name ? 7 : 6; i--;) rocky.push(...beside(p.d, R*(.75 + rnd()*1.1), rnd()*6.3), .0006 + .0030*rnd()**6 + .0005*rnd(), rnd());
  }
  domes = copies(HALF, [3, 3], glassy, [3, 2]); stones = copies(ROCK, [3, 3], rocky, [3, 2]);
}
return {
  sites: {reach: p => p.name ? p.size ? .08 + .10*p.size : .038 + .032*p.luck : .02 + .11*p.luck**4, gap: p => .080 + .125*p.size, small: named => named + 110, smallGap: .055},
  ground, surface, build,
  solid() {
    for (const [q, what, n] of [[glass, domes, HALF], [stone, stones, ROCK]]) { cubes(use(q)); if (q.u.uSeed) gl.uniform3f(q.u.uSeed, 3, 5, 7); gl.bindVertexArray(what.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, n.length/6, what.n); }
  },
};
};
