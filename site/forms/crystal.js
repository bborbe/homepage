// The form "crystal": every place is a cluster of ice crystals that has broken out of the glacier. The more it is used, the more
// and the taller they are, up to the size of a cathedral. The light in them is computed: each ray is bent, crosses the crystal and leaves it.
(window.FORMS ||= {}).crystal = kit => {
'use strict';
const {gl, small, HEAD, NOISE, CAM, LIT, AIR, program, copies, use, cubes, norm} = kit, {sin, cos, sqrt, max, floor} = Math;

/* ---------- ground: runs once, while the planet is baked ---------- */
// returns height, depth of the crevasse, and how much light comes from the crystals nearby
const ground = `
vec3 ground(vec3 d,vec2 f){
 float h=(f.x-SEA)*.62,split=f.y,near=0.;vec3 w=warp(d*21.+uSeed,4);
 h+=.07*facets(d*17.+w*.5+uSeed)*smoothstep(.35,.65,vn(d*5.+uSeed.zxy))+.035*facets(d*43.+w+uSeed.yzx); // seracs: blocks and steps
 for(int i=0;i<8;i++){Place p;if(!place(d,i,p))break;
  float R=p.reach,big=smoothstep(.05,.5,p.size)*float(p.named);vec3 o=(d-p.d)/R+w*.3,side=normalize(cross(p.d,vec3(.3,1.,.2)));
  float r=length(o);if(r>1.5)continue;float x=dot(o,side),y=dot(o,cross(p.d,side)),turn=atan(y,x),in1=max(1.-r,0.);
  // the ice is pushed up in broken slabs ...
  h+=R*(.16+.14*big)/uRelief*(smoothstep(1.,.2,r)*(.55+.9*facets(o*2.6+p.luck*40.)));
  // ... and torn open all round
  float rays=5.+floor(p.luck*4.),wave=turn*rays/6.2832+.10*sin(r*5.+p.luck*20.)+w.z*.35,off=abs(fract(wave)-.5)*6.2832/rays*r;
  float tear=smoothstep(.05,.012,off/(.35+in1))*smoothstep(1.35,.8,r+w.y*.6)*smoothstep(.12,.45,r)*big;
  split=max(split,tear*.62);near=max(near,exp(-r*r*2.2)*(.35+.65*p.size)*float(p.named));}
 return vec3(SEA+clamp(h-split*split*.085,0.,.495),split,near);}`;

/* ---------- surface ---------- */
const surface = NOISE + `
vec3 bend(vec3 N,vec3 p,float t){vec3 a=dFdx(p),b=dFdy(p),r=cross(b,N),s=cross(N,a);float k=dot(a,r); // a fine relief t bends the normal
 return normalize(abs(k)*N-sign(k)*(dFdx(t)*r+dFdy(t)*s));}
void main(){vec3 D=normalize(d);vec4 a=texture(tA,D),b=texture(tB,D);float px=length(fwidth(D)),h=a.a-SEA,up=high(D,0.),close=smoothstep(.0018,.0004,px);
 vec3 n0=normalize(a.rgb*2.-1.),N0=normalize(uM*D),V=normalize(uEye-w),S=uSun*uM,M=normalize(MOON)*uM;float mu=dot(N0,uSun),steep=1.-dot(n0,D);
 // wind packs the snow into ridges, bare ice shows its layers
 float drift=vn(vec3(D.x*60.,D.y*230.,D.z*60.)+uSeed+b.a*4.),grit=vn(D*1500.),layer=vn(vec3(h*150.+b.a*5.,D.xy*14.));
 // some regions are swept bare, most of all where crystals grow
 float bare=smoothstep(.45,.66,vn(D*3.3+uSeed.yxz)*.55+vn(D*9.+uSeed)*.3+b.a*.2+b.r*.32),snow=smoothstep(.17,.05,steep+(b.a-.5)*.22+bare*.16)*(1.-smoothstep(.12,.5,b.b));
 vec3 N=bend(normalize(uM*n0),w,(drift*.0007*snow+(layer*.0009+grit*.00012)*(1.-snow)+b.a*.002)*close);
 vec3 ice=mix(uPal[1],uPal[2],layer)*(.65+.7*b.a),g=mix(ice,mix(uPal[4],uPal[5],drift*.7+.3*b.a),snow);
 float open=.25+.75*hollow(D,up),shade=mu>-.1?lit(D,up,S):1.,ml=max(dot(N,uM*M),0.);ml*=.3+.7*lit(D,up,M);
 vec3 sun=sunTint(mu)*uSunK*mix(1.,.5,smoothstep(1.5,3.,length(uEye))),c=g*(sun*max(dot(N,uSun),0.)*shade+uFill*(.17*open+1.05*ml*ml*open));
 // ice lets light through: a blue shine where it is thin, and glints on bare faces
 vec3 H=normalize(uSun+V),R=normalize(normalize(MOON)+V);float F=pow(1.-max(dot(N,V),0.),4.);
 c+=(1.-snow)*(sun*shade*pow(max(dot(N,H),0.),90.)*.8+uFill*(pow(max(dot(N,R),0.),50.)*.35+F*.25));
 vec3 q=D*900.,i=floor(q);float spark=step(.985,h1(i))*pow(max(dot(normalize(N+(vec3(h1(i+3.),h1(i+7.),h1(i+11.))-.5)*.9),R),0.),60.);c+=spark*snow*close*uFill*1.6;
 float gap=b.b,deep=gap*gap;c*=1.-.8*deep;c+=uGlow[1]*(gap*(1.-gap)*1.6+deep*.8)+uGlow[2]*pow(gap,6.)*.10;
 c+=g*uLamp*b.r*b.r*(.16+.12*snow);
 o=vec4(c,1);}`;

/* ---------- crystals ---------- */
// iD: foot, iB: direction and angle of the lean, height, width; iC: turn, luck, strength of the light inside
const CRYSTAL_V = HEAD + CAM + `layout(location=0) in vec4 aP;layout(location=1) in vec3 iD;layout(location=2) in vec4 iB;layout(location=3) in vec3 iC;uniform samplerCube tA;
out vec3 w,l;out vec2 e;flat out vec3 X,Y,Z,id;flat out vec2 size;
invariant gl_Position;
float rnd(float x){return fract(sin(x*12.7+iC.y*311.)*917.3);}
void main(){vec3 D=normalize(iD),t=normalize(cross(vec3(.02,1,.01),D)),b=cross(D,t),A=normalize(D*cos(iB.y)+(t*cos(iB.x)+b*sin(iB.x))*sin(iB.y));
 vec3 x=normalize(cross(A,abs(A.y)<.9?vec3(0,1,0):vec3(1,0,0))),z=cross(A,x);float c=cos(iC.x),s=sin(iC.x);vec3 u=x*c+z*s;z=z*c-x*s;x=u;
 // aP: corner 0 to 5, ring 0 foot, 1 shoulder, 2 tip, then two numbers for the edges. No two crystals have the same shoulders
 float a=(aP.x+.32*(rnd(aP.x)-.5))*1.0471976;vec3 q=aP.y<.5?vec3(cos(a)*.86,0.,sin(a)*.86):aP.y<1.5?vec3(cos(a),.66+.17*rnd(aP.x+7.),sin(a)):vec3((rnd(3.)-.5)*.9,1.,(rnd(5.)-.5)*.9);
 float r=1.+RELIEF*(textureLod(tA,D,1.).a-SEA);l=q;e=aP.zw;X=uM*x;Y=uM*A;Z=uM*z;id=iC;size=iB.wz;
 w=uM*(D*(r-iB.z*.06)+(x*q.x+z*q.z)*iB.w+A*q.y*iB.z);gl_Position=uVP*vec4(w,1);}`;
const CRYSTAL_F = HEAD + NOISE + CAM + LIT + AIR + `in vec3 w,l;in vec2 e;flat in vec3 X,Y,Z,id;flat in vec2 size;out vec4 o;uniform vec3 uFill,uPal[6],uGlow[3],uLamp;uniform float uSunK,uT,uGlowK;
// what a ray sees that leaves the crystal: dark sky, snow below, the bright edge of the world and the sun
vec3 around(vec3 v,vec3 U){float y=dot(v,U),s=max(dot(v,uSun),0.);
 vec3 c=mix(uFill*.16,uFill*.62,smoothstep(.5,.0,y));c=mix(c,uPal[3]*uFill*.55,smoothstep(.05,-.35,y));return c+sunTint(.3)*uSunK*(pow(s,40.)*1.6+pow(s,5.)*.28)+uFill*pow(max(dot(v,normalize(MOON)),0.),12.)*.8;}
void main(){vec3 v=normalize(w-uEye),U=normalize(w),N=normalize(cross(dFdx(w),dFdy(w)));if(dot(N,v)>0.)N=-N;
 mat3 T=transpose(mat3(X,Y,Z));vec3 q=vec3(l.x,l.y*size.y/size.x,l.z);
 // small steps on every face
 float grain=vn(vec3(q.x*2.,q.y*7.,q.z*2.)+id.y*50.);N=normalize(N+Y*(grain-.5)*.10);
 vec3 r=T*refract(v,N,.76);float far=9.;vec3 m=vec3(0,1,0);                       // the ray inside, and the face where it leaves
 for(int i=0;i<6;i++){float a=(float(i)+.5)*1.0471976;vec3 n=vec3(cos(a),0.,sin(a));float k=dot(n,r);if(k>1e-3){float t=max(.87-dot(n,q),0.)/k;if(t<far){far=t;m=n;}}}
 vec3 p=q+r*far;float y=clamp(p.y*size.x/size.y,-.2,1.);
 vec3 out1=refract(r,-m,1.31);if(dot(out1,out1)<.1)out1=reflect(r,-m);vec3 back=around(transpose(T)*out1,U);
 // cracks and bubbles inside, seen on the way and on the far face
 float veil=fbm((q+r*far*.45)*vec3(1.6,.55,1.6)+id.y*30.,3),veil2=vn(p*vec3(2.6,1.,2.6)+id.y*70.),flaw=smoothstep(.09,.0,abs(veil-.5))*.5+smoothstep(.62,.9,veil2)*.5;
 vec3 tint=exp(-vec3(1.25,.42,.16)*(.3+far*.75));
 vec3 c=back*tint*(.75+.5*m.x*m.z)+uPal[3]*uFill*flaw*.34*(.4+.6*l.y);
 c+=mix(uPal[2],uPal[3],l.y)*(sunTint(dot(U,uSun)+.12)*uSunK*(.05+.30*max(dot(N,uSun),0.))+uFill*(.02+.34*pow(max(dot(N,normalize(MOON)),0.),2.)));
 // the light inside comes from the ground and fades towards the tip
 float beat=.88+.12*sin(uT*.5+id.y*40.);c+=mix(uGlow[1],uLamp,.10+.35*id.z)*id.z*(exp(-max(y,0.)*3.6)*(.35+1.1*veil)+.10)*tint*2.4*beat*uGlowK;
 float F=.03+.97*pow(1.-max(dot(N,-v),0.),5.);c=mix(c,around(reflect(v,N),U),F*.85);
 // edges catch the light
 vec2 m2=max(fwidth(e),1e-4);float edge=1.-smoothstep(.5,2.1,min((1.-abs(e.x))/m2.x,abs(e.y)/m2.y));
 c+=(uFill*.5+sunTint(dot(U,uSun)+.1)*.7)*edge*(.18+.4*l.y);
 float frost=smoothstep(.20,.02,l.y+(grain-.5)*.14);c=mix(c,uPal[4]*uFill*(.16+.8*pow(max(dot(normalize(N+U),normalize(MOON)),0.),2.)),frost*.8);
 c*=mix(1.,.75,smoothstep(1.5,3.,length(uEye)));float reach=length(w-uEye);vec4 fog=air(v,reach,5);o=vec4(c*fog.a+fog.rgb,1);}`;

// six sides and six faces of the tip; corner, ring, then place across the face (-1 to 1) and distance to the shoulder
const shape = []; for (let i = 0; i < 6; i++) { const j = i + 1, side = (c, ring, across, below) => shape.push(c % 6, ring, across, below);
  side(i,0,-1,1); side(j,0,1,1); side(j,1,1,0); side(i,0,-1,1); side(j,1,1,0); side(i,1,-1,0); side(i,1,-1,0); side(j,1,1,0); side(i,2,0,1); }
const crystal = program(CRYSTAL_V, CRYSTAL_F), outline = program(CRYSTAL_V, HEAD + 'out vec4 o;void main(){o=vec4(0);}'); let crystals;
function build(places, rnd) {
  const rows = [], add = (p, away, turn, tilt, height, width, shine) => {
    const d = p.d, e = norm([d[2], .001, -d[0]]), k = [d[1]*e[2]-d[2]*e[1], d[2]*e[0]-d[0]*e[2], d[0]*e[1]-d[1]*e[0]]; // two directions along the ground, as in the shader
    rows.push(...norm([0,1,2].map(i => d[i] + (e[i]*cos(turn) + k[i]*sin(turn))*away)), turn, tilt, height, width, rnd()*6.3, rnd(), shine); };
  for (const p of places) {
    const size = p.name ? p.size : 0, big = size > .1, tall = big ? .036 + .062*size : p.name ? .014 + .022*p.luck : .008 + .012*p.luck, n = floor((big ? 16 + 44*size : p.name ? 6 + rnd()*7 : 3 + rnd()*5) * (small ? .7 : 1));
    const spread = big ? .016 + .032*size : tall*.75, shine = p.name ? .25 + .75*size : 0, lean = rnd()*6.3;
    for (let i = 0; i < n; i++) { // the tallest in the middle and almost upright, the others lean outwards
      const r = sqrt(i/n), h = tall*(1 - .8*r**.8)*(i ? .55 + .6*rnd() : 1), turn = i*2.39996 + rnd()*.8;
      add(p, spread*r, i ? turn : lean, i ? .08 + r*.75*(.5 + .7*rnd()) : .06, h, h*(.085 + .05*rnd()) + .0011, shine*(1 - .55*r)); }
    p.top = tall*.92 + max(0, kit.heightAt(p.d))*kit.world.u.uRelief;
  }
  crystals = copies(shape, [4], rows, [3, 4, 3]);
}
return {
  sites: {reach: p => p.name ? .026 + .06*p.size : .014, gap: p => .056 + .10*p.size, small: named => named + 190, smallGap: .04},
  ground, surface, build,
  solid(time) {
    const all = () => { gl.bindVertexArray(crystals.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 54, crystals.n); };
    gl.colorMask(false, false, false, false); cubes(use(outline)); all(); gl.colorMask(true, true, true, true); // depth first: only what is seen is worth computing
    const u = use(crystal); cubes(u); gl.uniform1f(u.uT, time); gl.uniform3f(u.uSeed, 3, 5, 7); all();
  },
};
};
