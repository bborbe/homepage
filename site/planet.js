// A procedural planet in plain WebGL2. No libraries, no textures, no build step.
// 0. world: the seed picks a kind of world from worlds.js, which supplies colours and settings
// 1. bake: height, normals, streets and clouds go into cubemaps once, one face per frame
// 2. draw: sky, planet mesh, towers, roads, cloud shells, then ray-marched atmosphere
// 3. post: bloom and tone mapping
//
// What the cities stand for is data from cities.js: places with a name, a group and links between them.
// arcs.js draws those links and handles selection. The page talks to the planet only like this:
//   PLANET.ask(name, how)   show a place for as long as somebody points at it elsewhere, ask(null) ends it
//   PLANET.keep(name, how)  select a place until something else is selected; how: 'always' or 'hidden', see aim() in arcs.js
//   PLANET.seed             number of the planet in view
//   document events         planet:new {home}: another world, and what to call it if it is no planet
//                           planet:show {name, by}, planet:keep {name}, planet:visit {name, event}
(() => {
'use strict';
const root = document.documentElement, canvas = document.getElementById('planet');
const gl = canvas.getContext('webgl2', {antialias: false, alpha: false, powerPreference: 'high-performance'});
if (!gl) return;
const HDR = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const small = Math.min(innerWidth, innerHeight) < 600;
const FACE = small ? 768 : 1536, GRID = small ? 80 : 160, SEA = .5;
const query = new URLSearchParams(location.search);
let seed = /^\d{1,9}$/.test(query.get('seed')) && +query.get('seed') || 1862; // anything else in the address is ignored
const WORLDS = window.WORLDS; // worlds.js: palettes and settings per kind of world
let world = WORLDS.find(w => w.id === query.get('type')) || WORLDS.of(seed);
const DATA = window.CITIES || {}, places = (DATA.places || []).map(([name, note, group]) => ({name, group, links: [], linkedBy: []}));
(DATA.places || []).forEach((row, i) => { for (const k of row[3] || []) if (places[k] && k !== i) { places[i].links.push(places[k]); places[k].linkedBy.push(places[i]); } });
const called = name => places.find(p => p.name === name), first = called(DATA.first) || [...places].sort((a, b) => b.linkedBy.length - a.linkedBy.length)[0], tour = (DATA.tour || []).map(called).filter(Boolean);
const SKIES = window.SKIES; // worlds.js: things far away in the sky
let sky = null, wish = query.get('sky');

/* ---------- shaders ---------- */
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp samplerCube; precision highp sampler2D; precision highp usamplerCube;
#define SEA ${SEA}
uniform float uRelief;
#define RELIEF uRelief
`;
const NOISE = `
uniform vec3 uSeed;
float sq(float x){return x*x;}
float hash(ivec3 p){uvec3 q=uvec3(p)*uvec3(1597334673u,3812015801u,2798796415u);uint n=(q.x^q.y^q.z)*1597334673u;n^=n>>15;n*=2246822519u;n^=n>>13;return float(n>>8)/16777215.;}
vec3 hash3(ivec3 p){return vec3(hash(p),hash(p+ivec3(71,13,5)),hash(p+ivec3(7,113,47)));}
float vn(vec3 p){ivec3 i=ivec3(floor(p));vec3 f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
 return mix(mix(mix(hash(i),hash(i+ivec3(1,0,0)),f.x),mix(hash(i+ivec3(0,1,0)),hash(i+ivec3(1,1,0)),f.x),f.y),
 mix(mix(hash(i+ivec3(0,0,1)),hash(i+ivec3(1,0,1)),f.x),mix(hash(i+ivec3(0,1,1)),hash(i+ivec3(1,1,1)),f.x),f.y),f.z);}
const mat3 TW=mat3(.00,.80,.60,-.80,.36,-.48,-.60,-.48,.64);
float fbm(vec3 p,int o){float a=.5,s=0.,n=0.;for(int i=0;i<o;i++){s+=a*vn(p);n+=a;a*=.5;p=TW*p*2.03;}return s/n;}
float ridge(vec3 p,int o){float a=.5,s=0.,n=0.,w=1.;for(int i=0;i<o;i++){float r=1.-abs(vn(p)*2.-1.);r*=r;s+=a*r*w;n+=a;w=clamp(r*1.6,0.,1.);a*=.5;p=TW*p*2.07;}return s/n;}
`;
// noise with its slope (xyz) and value (w), for bumps too fine to be baked
const SLOPE = `
vec4 nd(vec3 p){ivec3 i=ivec3(floor(p));vec3 f=fract(p),u=f*f*(3.-2.*f),e=6.*f*(1.-f);
 float a=hash(i),b=hash(i+ivec3(1,0,0)),c=hash(i+ivec3(0,1,0)),g=hash(i+ivec3(1,1,0)),h=hash(i+ivec3(0,0,1)),j=hash(i+ivec3(1,0,1)),k=hash(i+ivec3(0,1,1)),l=hash(i+ivec3(1));
 vec4 x=mix(vec4(a,c,h,k),vec4(b,g,j,l),u.x),dx=vec4(b,g,j,l)-vec4(a,c,h,k);vec2 y=mix(x.xz,x.yw,u.y),dy=x.yw-x.xz,xy=mix(dx.xz,dx.yw,u.y);
 return vec4(mix(xy.x,xy.y,u.z)*e.x,mix(dy.x,dy.y,u.z)*e.y,(y.y-y.x)*e.z,mix(y.x,y.y,u.z));}
`;
const FSQ = HEAD + `out vec2 uv;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p;gl_Position=vec4(p*2.-1.,0,1);}`;
const FAR = FSQ.replace('0,1);}', '1,1);}'); // the same behind everything: only where nothing has been drawn
const FACEDIR = `uniform int uFace;vec3 faceDir(vec2 q){return normalize(uFace==0?vec3(1,-q.y,-q.x):uFace==1?vec3(-1,-q.y,q.x):uFace==2?vec3(q.x,1,q.y):uFace==3?vec3(q.x,-1,-q.y):uFace==4?vec3(q.x,-q.y,1):vec3(-q.x,-q.y,-1));}`;

const BAKE = HEAD + NOISE + FACEDIR + `
in vec2 uv;layout(location=0) out vec4 A;layout(location=1) out vec4 B;
float height(vec3 d){
 vec3 q=d+.22*(vec3(vn(d*2.1+uSeed),vn(d*2.1+uSeed.yzx+9.),vn(d*2.1+uSeed.zxy+17.))-.5);
 float c=fbm(q*1.75+uSeed,9);
 float land=smoothstep(.49,.6,c);
 float m=ridge(q*4.2+uSeed.zyx,8)*smoothstep(.45,.68,vn(q*2.3+uSeed.yxz+31.));
 return clamp(SEA+(c-.505)*1.5+land*(m*.55+.03),0.,1.);
}
float streets(vec3 p){ivec3 c=ivec3(floor(p));vec3 f=fract(p);float a=9.,b=9.;
 for(int z=-1;z<2;z++)for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){ivec3 o=ivec3(x,y,z);vec3 r=vec3(o)+hash3(c+o)-f;float d=dot(r,r);if(d<a){b=a;a=d;}else if(d<b)b=d;}
 return sqrt(b)-sqrt(a);}
void main(){vec3 d=faceDir(uv*2.-1.);
 vec3 t=normalize(abs(d.y)<.9?cross(vec3(0,1,0),d):cross(vec3(1,0,0),d)),b=cross(d,t);
 float e=.0016,h=height(d),hx=height(normalize(d+t*e)),hy=height(normalize(d+b*e));
 float s=max(h,SEA);vec3 n=normalize(d-(t*(max(hx,SEA)-s)+b*(max(hy,SEA)-s))/e*RELIEF*1.1);
 A=vec4(n*.5+.5,h);
 vec3 w=d*2.3+uSeed.yzx;vec3 q=vec3(fbm(w,4),fbm(w+5.2,4),fbm(w+9.7,4));
 vec3 y=vec3(d.x,d.y*1.9,d.z);
 float cl=fbm(y*2.6+q*2.4+uSeed,8)*.72+ridge(y*7.+q*3.,5)*.28;
 float st=max(1.-smoothstep(.015,.075,streets(d*95.)),.65*(1.-smoothstep(.03,.12,streets(d*230.))));
 B=vec4(st,smoothstep(.3,.72,cl),fbm(d*3.1+uSeed.zxy+40.,5),fbm(d*24.,4));
}`;
const DENS = HEAD + FACEDIR + `in vec2 uv;out vec4 o;uniform sampler2D tPlaces;uniform int uN;
void main(){vec3 d=faceDir(uv*2.-1.);float s=0.;for(int i=0;i<uN;i++){vec3 k=d-texelFetch(tPlaces,ivec2(i,0),0).xyz;float r=dot(k,k),w=texelFetch(tPlaces,ivec2(i,1),0).a;s+=w*exp(-r/(w*w*.0011+.00012))+.055*w*exp(-r/(w*w*.011+.001));}o=vec4(1.-exp(-s*.8));}`;

// For every small patch of the ground the places that can reach it, nearest first: baked once, so that no shader has to ask all of them
const NEAR = HEAD + FACEDIR + `in vec2 uv;layout(location=0) out uvec4 A;layout(location=1) out uvec4 B;uniform sampler2D tPlaces;uniform int uN;
void main(){vec3 d=faceDir(uv*2.-1.);uint id[8]=uint[8](65535u,65535u,65535u,65535u,65535u,65535u,65535u,65535u);float far[8]=float[8](9.,9.,9.,9.,9.,9.,9.,9.);
 for(int i=0;i<uN;i++){vec4 c=texelFetch(tPlaces,ivec2(i,0),0);float k=distance(d,c.xyz)-c.w;if(k>.03||k>=far[7])continue;
  uint n=uint(i);for(int j=0;j<8;j++)if(k<far[j]){float f=far[j];uint m=id[j];far[j]=k;id[j]=n;k=f;n=m;}}
 A=uvec4(id[0],id[1],id[2],id[3]);B=uvec4(id[4],id[5],id[6],id[7]);}`;
// what a form's own ground can ask for: for(int i=0;i<8;i++){Place p;if(!place(d,i,p))break; ...}
const PLACES = `uniform sampler2D tPlaces;uniform usamplerCube tNearA,tNearB;
struct Place{vec3 d;float reach,size,luck;bool named;}; // direction, radius of its ground, importance 0 to 1, a random number, has a name
bool place(vec3 d,int i,out Place p){uint n=(i<4?texture(tNearA,d):texture(tNearB,d))[i&3];if(n==65535u)return false;
 vec4 a=texelFetch(tPlaces,ivec2(int(n),0),0),b=texelFetch(tPlaces,ivec2(int(n),1),0);p=Place(a.xyz,a.w,b.x,b.y,b.z>.5);return true;}
`;
const CAM = `uniform vec3 uEye,uSun;uniform mat3 uM;uniform mat4 uVP;`;
const LIT = `
uniform vec3 uDusk,uDay;
vec3 sunTint(float mu){return mix(uDusk,uDay,smoothstep(-.02,.32,mu))*smoothstep(-.07,.16,mu);}
const vec3 MOON=vec3(-.42,.52,.74);
`;
// What the ground does to light. D is a direction from the centre, L points to the light, both in the space of the planet
const GROUND = `uniform samplerCube tA;
float high(vec3 D,float lod){return RELIEF*(max(textureLod(tA,D,lod).a,SEA)-SEA);} // height above the sea in planet radii
float grain(){return fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))));}
// walk towards the light: 0 = something high stands in the way, 1 = the light arrives
// (the round ground itself does not count, or evening would begin with a hard edge)
float lit(vec3 D,float h,vec3 L){L=normalize(L+D*max(.045-dot(D,L),0.));vec3 p=D*(1.+h+.001);float s=1.,t=.003*(.9+.25*grain());
 for(int i=0;i<14;i++){vec3 q=p+L*t;float r=length(q);if(r>1.+RELIEF*.5)break;s=min(s,.5+(r-1.-high(q,.8+float(i)*.25))/t*18.);if(s<=0.)return 0.;t*=1.38;}
 return smoothstep(0.,1.,s);}
float hollow(vec3 D,float h){return smoothstep(-.012,.006,h-high(D,4.5))*.5+smoothstep(-.03,.012,h-high(D,6.))*.5;} // darker in valleys
`;
// The light theme: uNoon is 1, the sun stands high, and this is the sky in direction v. uAbove: at the edge of the planet, above it, overhead
const NOON = `uniform float uNoon;uniform vec3 uAbove[3];uniform vec2 uView;
vec3 heaven(vec3 v){float d=length(uEye),a=acos(clamp(-dot(v,uEye)/d,-1.,1.))-asin(min(1./d,1.));float far=.6*smoothstep(1.5,3.2,d);
 return mix(mix(uAbove[0],uAbove[1],max(max(smoothstep(-.02,.17,a),smoothstep(-.05,-.2,a)),far)),uAbove[2],smoothstep(.1,.62,a));} // seen from afar only a trace of the warm edge
// What floats high above the ground dissolves before it gets behind the name: 1 = gone. From afar it stays, there the name is out of sight
float faded(){vec2 q=gl_FragCoord.xy/uView;bool tall=uView.y>uView.x;return uNoon*smoothstep(tall?.63:.66,tall?.72:.8,q.y)*smoothstep(2.6,1.6,length(uEye));}
`;
const SKYF = HEAD + NOISE + CAM + NOON + `in vec2 uv;out vec4 o;uniform vec3 uR,uU,uF,uStar;uniform vec4 uLens;uniform samplerCube tN;uniform vec3 uPlate[3];uniform float uNebula,uSkyK,uFlare,uCirrus,uAtlas;uniform mat3 uTurn;
void main(){vec2 q=uv*2.-1.;vec3 v=normalize(uF+uR*(q.x-uLens.z)*uLens.x+uU*(q.y-uLens.w)*uLens.y);
 vec3 c=vec3(.0011,.0022,.0055),z=uTurn*v;
 if(uNoon>.5&&uAtlas<.5){vec3 p=z*vec3(2.2,7.,2.2);float s=fbm(p+fbm(p*1.7+3.,4)*1.6,6);o=vec4(mix(heaven(v),vec3(2.6),smoothstep(.5,.85,s)*uCirrus),1);return;}
 float band=exp(-pow(dot(z,normalize(vec3(.55,.62,.5)))*3.2,2.));
 float dust=fbm(z*5.+3.,5);c+=band*dust*dust*vec3(.022,.03,.055);
 for(int k=0;k<2;k++){float f=k==0?130.:260.;vec3 p=z*f;ivec3 i=ivec3(floor(p));vec3 h=hash3(i);
  float on=step(k==0?.972:.955-band*.05,hash(i+ivec3(3,91,k)));vec3 r=fract(p)-.25-.5*h;
  c+=on*exp(-dot(r,r)*(k==0?90.:55.))*mix(vec3(1.,.8,.6),vec3(.65,.82,1.),h.x)*pow(h.y,3.)*(k==0?2.2:.7);}
 if(uAtlas>1.5){ // an engraving: the sky is ruled, and clouds are where the lines get thin
  float s=fbm(v*vec3(2.,7.,2.)+4.,5),y=gl_FragCoord.y/uView.y*190.,f=abs(fract(y+.6*s)-.5)*2.,wide=mix(.1,.42,smoothstep(.62,.36,s)),e=fwidth(y);
  o=vec4(heaven(v)*mix(vec3(1),uPlate[0],.3*smoothstep(wide+e,wide-e,f)),1);return;}
 if(uAtlas>.5){ // a printed chart: the same stars as dots of ink, and the grid of the sky, 10 by 15 degrees
  float px=length(fwidth(z)),r=max(length(z.xz),.03),a=abs(fract(asin(clamp(z.y,-1.,1.))*5.7296+.5)-.5)/5.7296,b=abs(fract(atan(z.z,z.x)*3.8197+.5)-.5)/3.8197*r;
  float grid=max(1.-smoothstep(0.,1.1*px,a),(1.-smoothstep(0.,1.1*px,b))*smoothstep(.1,.3,r));
  o=vec4(heaven(v)*exp(-min(c*3.,1.6)*vec3(1.3,1.1,.8))*(1.-grid*vec3(.36,.3,.2))*(.985+.03*vn(vec3(gl_FragCoord.xy*.4,1.))),1);return;}
 float m=max(dot(v,uSun),0.);
 if(uNebula>0.){vec3 n=texture(tN,v).rgb;c=c*(1.-.6*max(n.r,max(n.g,n.b)))+n*n*uNebula;}
 if(uFlare>0.){vec3 s=normalize(cross(uSun,uU)),t=cross(s,uSun);float x=dot(v,s),y=dot(v,t);if(m>0.)c+=uStar*uFlare*(.10*exp(-abs(y)*260.-abs(x)*7.)+.05*exp(-abs(x)*260.-abs(y)*14.)+.035*exp(-abs(x-y)*160.-abs(x+y)*12.)+.035*exp(-abs(x+y)*160.-abs(x-y)*12.)+.12*exp(-length(vec2(x,y))*16.));}
 c+=uStar*(smoothstep(.99988,.99994,m)*22.+pow(m,2600.)*.9+pow(m,220.)*.05);
 o=vec4(c*uSkyK,1);}`;

const PLV = HEAD + CAM + `layout(location=0) in vec3 aP;uniform float uShell;out vec3 d,w;
void main(){d=normalize(aP);w=uM*d*uShell;gl_Position=uVP*vec4(w,1);}`;
// the ground is made of square tiles, see tiles(): iT is face, column, row, tiles along one edge
const TILEV = HEAD + CAM + `layout(location=0) in vec2 aP;layout(location=1) in vec4 iT;uniform samplerCube tA;uniform float uLod;out vec3 d,w;invariant gl_Position;
float edge(float x){return abs(x)==1.?x:tan(x*.78539816);}
void main(){float a=edge((iT.y+aP.x)/iT.w*2.-1.),b=edge((iT.z+aP.y)/iT.w*2.-1.);int f=int(iT.x);
 d=normalize(f==0?vec3(1,-b,-a):f==1?vec3(-1,-b,a):f==2?vec3(a,1,b):f==3?vec3(a,-1,-b):f==4?vec3(a,-b,1):vec3(-a,-b,-1));
 w=uM*d*(1.+RELIEF*(max(textureLod(tA,d,uLod).a,SEA)-SEA));gl_Position=uVP*vec4(w,1);}`;
const PLF = HEAD + CAM + LIT + GROUND + NOON + `uniform vec3 uSkylight;in vec3 d,w;out vec4 o;uniform samplerCube tB,tD;uniform mat3 uCl;
float h1(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
void main(){vec3 D=normalize(d);vec4 a=texture(tA,D),b=texture(tB,D);float den=texture(tD,D).r;
 vec3 N0=normalize(uM*D),N=normalize(uM*normalize(a.rgb*2.-1.)),V=normalize(uEye-w);
 float h=a.a-SEA,land=smoothstep(-.002,.004,h),mu=dot(N0,uSun),lat=abs(D.y);
 vec3 sea=mix(vec3(.004,.02,.055),vec3(.012,.11,.15),smoothstep(-.12,0.,h));
 vec3 grass=mix(vec3(.17,.135,.07),vec3(.035,.085,.03),smoothstep(.36,.6,b.b));
 vec3 g=mix(vec3(.21,.18,.11),grass,smoothstep(.004,.02,h));
 if(uNoon>.5)g*=vec3(1.,1.55,.8);
 g=mix(g,vec3(.115,.1,.088),smoothstep(.12,.24,h+(b.a-.5)*.1));
 g=mix(g,vec3(.72,.78,.86),smoothstep(.27,.34,h+(b.a-.5)*.12+smoothstep(.62,.95,lat)*.33));
 g*=.7+.6*b.a;
 if(uNoon>.5){g=mix(min(g*vec3(.82,.86,.92),.58),vec3(.25,.225,.17)*(1.-.6*b.r),smoothstep(.15,.9,den)*.7);sea*=vec3(1.2,2.,2.);N=normalize(N+(N-N0)*.7);} // towns are stone, not light; a steeper look for the high sun
 float wave=1.-land;N=normalize(mix(N,N0,wave*.9));
 vec3 alb=mix(sea,g,land),sun=sunTint(mu)*2.7;
 float cs=texture(tB,uCl*normalize(D+transpose(uM)*uSun*.02)).g;
 vec3 S=uSun*uM;float up=high(D,0.),day=mu>-.1?lit(D,up,S):1.,dim=mix(1.,.45+.55*hollow(D,up),land);
 vec3 c=alb*sun*max(dot(N,uSun),0.)*(1.-.62*smoothstep(.3,.8,cs))*day;
 vec3 H=normalize(uSun+V);c+=wave*sun*(pow(max(dot(N,H),0.),140.)*.9+pow(max(dot(N,H),0.),18.)*.05);
 float ml=max(dot(N,normalize(MOON)),0.);
 if(land>0.&&mu<.3)ml*=mix(1.,lit(D,up,normalize(MOON)*uM),land);
 c+=(alb+.012)*vec3(.13,.29,.5)*(.07*dim+.5*ml*ml)*mix(1.,.45,wave);
 c+=wave*vec3(.05,.12,.22)*pow(max(dot(N0,normalize(normalize(MOON)+V)),0.),40.)*.16;
 if(uNoon>.5){c+=alb*uSkylight*dim+wave*heaven(reflect(-V,N))*(.02+.98*pow(1.-max(dot(N,V),0.),5.))*.7;o=vec4(c,1);return;}
 float night=1.-smoothstep(-.12,.12,mu),px=length(fwidth(D))*300.;
 vec3 q=D*300.;vec3 iq=floor(q),fq=fract(q)-.5;float sp=step(.72,h1(iq+7.))*exp(-dot(fq,fq)*22.)*(1.-smoothstep(.35,1.1,px));
 float net=b.r*den*(.35+.65*smoothstep(.05,.6,den));
 vec3 am=mix(vec3(1.,.42,.11),vec3(1.,.74,.42),den);
 c+=land*night*am*(net*1.15+den*den*den*.22+sp*den*2.4+den*.015);
 o=vec4(c,1);}`;
const CLF = HEAD + CAM + LIT + `in vec3 d,w;out vec4 o;uniform samplerCube tB,tD;uniform mat3 uCl;uniform float uK;uniform vec3 uCloudDay,uCloudNight,uCloudLamp;uniform vec2 uCloud;
void main(){vec3 D=normalize(d),N=normalize(uM*D);float c=texture(tB,uCl*D).g,f=texture(tB,uCl*D*1.).a;
 float th=uCloud.x+uK*.4;float al=smoothstep(th,th+.3,c+(f-.5)*.22);if(al<.01)discard;
 vec3 S=transpose(uM)*uSun,M=transpose(uM)*normalize(MOON);
 float sh=c-texture(tB,uCl*normalize(D+S*.011)).g,ms=c-texture(tB,uCl*normalize(D+M*.012)).g;
 float mu=dot(N,uSun),den=texture(tD,D).r,V=dot(N,normalize(uEye-w));
 vec3 col=uCloudDay*sunTint(mu)*(.75+1.5*clamp(sh*3.+.3,0.,1.))*max(mu+.12,0.)*.82;
 col+=uCloudNight*(.16+uK*.5+1.5*clamp(ms*2.6+.12,0.,1.));
 col+=uCloudLamp*den*(1.-uK)*.16*(1.-smoothstep(-.12,.1,mu));
 o=vec4(col,al*uCloud.y*smoothstep(.02,.3,V));}`;

// The air between the eye and something `reach` away in direction v: light it adds, and how much of the light behind it stays (alpha)
const AIR = NOON + `const float RA=1.13;uniform float uHr,uMie,uVeil;uniform vec3 uTau,uSc,uAir,uMist;
vec4 air(vec3 v,float reach,int N){
 float b=dot(uEye,v),cc=dot(uEye,uEye),D=b*b-cc+RA*RA;if(D<0.)return vec4(0,0,0,1);
 D=sqrt(D);float t0=max(-b-D,0.),t1=min(-b+D,reach),G=b*b-cc+1.;if(G>0.&&b<0.)t1=min(t1,-b-sqrt(G));if(t1<=t0)return vec4(0,0,0,1);
 float ds=(t1-t0)/float(N);vec3 sum=vec3(0),mie=vec3(0),glow=vec3(0);float od=0.;
 float j=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))));
 for(int i=0;i<N;i++){vec3 p=uEye+v*(t0+(float(i)+j)*ds);float r=length(p),mu=dot(p,uSun)/r,rho=exp(-max(r-1.,0.)/uHr);
  float sh=mu>0.?1.:smoothstep(.985,1.03,length(p-uSun*dot(p,uSun)));
  od+=rho*ds/uHr;vec3 T=exp(-uTau*(rho/(max(mu,-.02)+.09)+od));
  sum+=rho*T*sh;mie+=exp(-max(r-1.,0.)/.006)*T*sh;glow+=rho*exp(-uTau*od)*(.35+.65*smoothstep(-.9,.1,mu));}
 if(uNoon>.5){vec3 k=exp(-od*uMist);float a=(k.r+k.g+k.b)/3.;return vec4(heaven(v)*(1.-k),a);} // thin air is blue, much of it takes the colour of the sky
 float m=dot(v,uSun);sum*=uSc/uHr*ds*.75*(1.+m*m)*.62;
 float g=.8;mie*=ds/uHr*uMie*(1.-g*g)/pow(1.+g*g-2.*g*m,1.5);
 glow*=ds/uHr*uAir;float veil=G>0.&&b<0.?mix(1.,uVeil,smoothstep(0.,.45,sqrt(G))):1.;
 return vec4((sum+mie+glow)*veil,exp(-od*.075));}
`;
// first over the sky, then over the ground, where it ends at the mountains
const ATF = HEAD + CAM + AIR + `in vec2 uv;out vec4 o;uniform vec3 uR,uU,uF;uniform vec4 uLens;
void main(){vec2 q=uv*2.-1.;o=air(normalize(uF+uR*(q.x-uLens.z)*uLens.x+uU*(q.y-uLens.w)*uLens.y),99.,18);}`;
const HAZEF = HEAD + CAM + AIR + `in vec3 d,w;out vec4 o;void main(){vec3 v=w-uEye;float l=length(v);o=air(v/l,l,18);}`;

const DOWN = HEAD + `in vec2 uv;out vec4 o;uniform sampler2D t;uniform vec2 px;uniform float uFirst;
void main(){vec3 c=vec3(0);for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){vec3 s=texture(t,uv+vec2(x,y)*px*1.2).rgb;if(uFirst>.5){s=min(s,vec3(12));float l=max(s.r,max(s.g,s.b));s*=smoothstep(.25,1.1,l);}c+=s*(x==0?2.:1.)*(y==0?2.:1.);}o=vec4(c/16.,1);}`;
const UP = HEAD + `in vec2 uv;out vec4 o;uniform sampler2D t;uniform vec2 px;
void main(){vec3 c=vec3(0);for(int y=-1;y<2;y++)for(int x=-1;x<2;x++)c+=texture(t,uv+vec2(x,y)*px).rgb*(x==0?2.:1.)*(y==0?2.:1.);o=vec4(c/16.,1);}`;
const POST = HEAD + `in vec2 uv;out vec4 o;uniform sampler2D t,b;uniform float uFade,uExp,uBloom;
void main(){vec3 c=texture(t,uv).rgb+texture(b,uv).rgb*uBloom;c*=uFade*uExp;c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);c=pow(clamp(c,0.,1.),vec3(1./2.2));
 float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);o=vec4(c+(n-.5)/200.,1);}`;

/* ---------- shaders for every world but Earth, compiled when first needed ---------- */
const STREETS = BAKE.slice(BAKE.indexOf('float streets'), BAKE.indexOf('void main'));
// `ground` is the GLSL of a form that shapes the ground itself, see docs/architecture.md
const FORM = (kind, ground) => HEAD + `#define uKind ${kind}
` + NOISE + FACEDIR + STREETS + PLACES + `
in vec2 uv;layout(location=0) out vec4 A;layout(location=1) out vec4 B;
uniform vec4 uForm,uSpot[3];uniform vec3 uCloudForm;uniform vec4 uCracks;uniform float uBump,uTexel,uCyclone,uStreak,uPeak;
vec3 warp(vec3 p,int o){return vec3(fbm(p,o),fbm(p+5.2,o),fbm(p.zxy+9.7,o))-.5;}
vec3 swirl(vec3 d,float k){for(int i=0;i<3;i++){vec4 s=uSpot[i];if(s.w<=0.)continue;float r=acos(clamp(dot(d,s.xyz),-1.,1.))/s.w,a=(i==1?-k:k)*exp(-r*r*1.5),c=cos(a);d=d*c+cross(s.xyz,d)*sin(a)+s.xyz*dot(s.xyz,d)*(1.-c);}return d;}
float crystal(vec3 p){ivec3 c=ivec3(floor(p));vec3 f=fract(p);float m=-9.;
 for(int z=-1;z<2;z++)for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){ivec3 o=ivec3(x,y,z);vec3 h=hash3(c+o),r=vec3(o)+h-f;m=max(m,h.y*.8-length(r)+dot(r,hash3(c+o+37)-.5)*1.3);}return m;}
float craters(vec3 p,float some){ivec3 c=ivec3(floor(p));vec3 f=fract(p);float s=0.;
 for(int z=-1;z<2;z++)for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){ivec3 o=ivec3(x,y,z);if(hash(c+o+91)>some)continue;vec3 h=hash3(c+o);float R=.16+.36*h.y*h.z,k=length(vec3(o)+.15+.7*h-f)/R;
  s+=R*(-(1.-smoothstep(.55,.98,k))*.8+.42*exp(-sq((k-1.05)*4.5)));}return s;}
// tilted flat plates with steep steps between them
float facets(vec3 p){ivec3 c=ivec3(floor(p)),ia,ib;vec3 f=fract(p),a,b;float A=9.,B=9.;
 for(int z=-1;z<2;z++)for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){ivec3 o=ivec3(x,y,z);vec3 r=vec3(o)+hash3(c+o)-f;float d=dot(r,r);if(d<A){B=A;b=a;ib=ia;A=d;a=r;ia=c+o;}else if(d<B){B=d;b=r;ib=c+o;}}
 float g=dot(.5*(a+b),normalize(b-a)),u=hash(ia+51)*.55+dot(a,hash3(ia+37)-.5)*1.7,v=hash(ib+51)*.55+dot(b,hash3(ib+37)-.5)*1.7;return mix(.5*(u+v),u,smoothstep(0.,.09,g));}
float line(vec3 p,int o){return abs(fbm(p,o)-.5)*2.;}
float away(float a){return a/max(fwidth(a),1e-5)*uTexel;} // turns a noise value into a distance, so canyons keep their width
// borders between cells: distance, strength (many borders are left out, so cracks branch and end), distance to the next border, cell
vec4 net(vec3 p,float keep){ivec3 c=ivec3(floor(p)),ia,ib;vec3 f=fract(p),a,b,e;float A=9.,B=9.,C=9.;
 for(int z=-1;z<2;z++)for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){ivec3 o=ivec3(x,y,z);vec3 r=vec3(o)+hash3(c+o)-f;float d=dot(r,r);
  if(d<A){C=B;e=b;B=A;b=a;ib=ia;A=d;a=r;ia=c+o;}else if(d<B){C=B;e=b;B=d;b=r;ib=c+o;}else if(d<C){C=d;e=r;}}
 return vec4(dot(.5*(a+b),normalize(b-a)),smoothstep(1.-keep,1.1-keep,hash(ia+ib)),dot(.5*(a+e),normalize(e-a)),hash(ia+7));}
// height, glow (or band), rock
vec2 field(vec3 d){
#if uKind==0
 {vec3 q=d+.22*2.*warp(d*2.1+uSeed,2);float c=fbm(q*uForm.x+uSeed,8),l=smoothstep(uForm.y-.015,uForm.y+.095,c);
  float h=(c-uForm.y)*1.5+l*(ridge(q*4.2+uSeed.zyx,7)*smoothstep(.4,.66,vn(q*2.3+uSeed.yxz+31.))*uForm.z+.02);
  if(uPeak>0.){vec3 e=d-uSpot[2].xyz;float R=length(e+warp(d*8.+uSeed,5)*.09)/uSpot[2].w,g=ridge(d*15.+uSeed.zxy,7);h=mix(h,max(h,uPeak*(pow(max(1.-R*1.15,0.),2.2)*.75+pow(max(1.-R,0.),1.2)*g*.6)+.012),smoothstep(1.,.75,R));} // one great mountain
  return vec2(SEA+h,h<0.?exp(h*26.):exp(-h*60.));}
#elif uKind==1
 {vec3 w=warp(d*2.6+uSeed,6),v=warp(d*15.+uSeed.zxy,5),q=d+w*.2+v*.07;float t=uForm.y,x=uForm.x;
  float wide=.35+1.3*vn(d*7.+uSeed.yxz),mask=smoothstep(.3,.62,vn(d*1.8+uSeed.zxy)*.65+vn(d*4.1+uSeed.yzx)*.35);
  vec4 a=net(q*x+uSeed,uCracks.x),b=net((q+v*.02)*x*2.7+uSeed.yzx,uCracks.y),c=net((q+v*.03)*x*6.5+uSeed.zxy,.62);
  float da=a.x/x,db=b.x/(x*2.7),dc=c.x/(x*6.5),on=a.y*(.5+.5*mask),near=on*exp(-da*x*2.);
  float k=on*exp(-da/(t*wide)),kb=b.y*smoothstep(.08,.6,near+mask*.25)*exp(-db/(t*.55*wide)),reach=b.y*exp(-db*x*5.),kc=c.y*smoothstep(.12,.7,near*.6+reach*.6)*exp(-dc/(t*.34))*uCracks.z;
  k=max(max(k,kb*.8),kc*.6);k+=uCracks.w*on*exp(-(da+max(a.z,0.)/x)/(t*3.2));
  float heat=near*near*.1*uCracks.z,rock=ridge(d*5.+w*1.4+uSeed.yxz,8),pl=crystal(q*x*3.2+uSeed),pm=crystal(q*x*8.+w*2.+uSeed.zxy);
  float lip=1.-exp(-min(da/max(a.y,.05),db/max(b.y,.05))/.012);
  return vec2(SEA+max(0.,(.045+(rock*.26+pl*.14+pm*.05+(b.w-.4)*.07)*uForm.z)*(.45+.55*lip)*(1.-.95*min(k,1.))-k*.03),clamp(k+heat,0.,1.));}
#elif uKind==2
 {vec3 w=warp(d*2.4+uSeed,6),q=d+w*.16;float c=fbm(q*uForm.x*1.4+uSeed,8),r=ridge(d*8.+w+uSeed,7);
  float cr=craters(d*5.1+w*.15+uSeed.yzx,.28)*.42+craters(d*13.+w*.3,.4)*.2,mesa=smoothstep(.52,.545,c)*.035+smoothstep(.6,.62,c)*.03;
  float h=.1+(c-.5)*.3+mesa+r*.05*smoothstep(.4,.65,c)+cr*.42,cn=0.;
  if(uTexel<.01){ // landmarks, placed so they are seen: one great crater, one long canyon (too fine for the small height map)
   vec3 p=normalize(uSpot[1].xyz),z=normalize(uSpot[2].xyz),n=normalize(cross(p,z)),m=d+w*.09+warp(d*9.+uSeed.zxy,4)*.035;
   float len=acos(dot(p,z)),u=atan(dot(m,cross(n,p)),dot(m,p))/len,off=dot(m,n)+.05*sin(u*7.+uSeed.x)+.025*sin(u*17.),end=smoothstep(-.05,.18,u)*smoothstep(1.05,.75,u);
   float g=abs(off)/(uSpot[1].w*(.35+.65*end))+(r-.45)*.75+(1.-end)*2.;cn=1.-smoothstep(.55,1.,g);float step2=1.-smoothstep(1.,1.5,g);
   h=mix(h,h*.62,step2*.6);h=mix(h,.012+.03*r,cn);
   float R=acos(clamp(dot(normalize(d+w*.012),uSpot[0].xyz),-1.,1.))/uSpot[0].w,in1=1.-smoothstep(.7,.98,R);
   h=mix(h,.02+.02*r+.05*exp(-R*R*40.),in1);h+=.1*exp(-sq((R-1.04)*(R<1.04?8.:3.2)));}
  return vec2(SEA+max(0.,h),cn);}
#elif uKind==3
 {float t=uForm.z,y=d.y;vec3 q=d;float R0=9.,R1=9.;int hit=0;
  // the bands part and flow round each storm
  if(uForm.w>0.)for(int i=0;i<3;i++){vec4 s=uSpot[i];vec3 k=normalize(cross(vec3(0,1,0),s.xyz)),n=cross(s.xyz,k),o=d-s.xyz;vec2 g=vec2(dot(o,k)*.55,dot(o,n))/s.w*1.9;float R=length(g);
   if(dot(d,s.xyz)>0.){float a=uForm.w*exp(-R*R*.9)*(i==1?-1.:1.),ca=cos(a);q=mix(q,q*ca+cross(s.xyz,q)*sin(a)+s.xyz*dot(s.xyz,q)*(1.-ca),smoothstep(3.,1.,R));y=mix(s.y+(y-s.y)*.25,y,smoothstep(.85,2.4,R));if(R<R0){R0=R;hit=i;}}}
  vec3 w=warp(vec3(q.x*2.2,q.y*7.,q.z*2.2)+uSeed,5),v=warp(vec3(q.x*7.,q.y*19.,q.z*7.)+w*3.5+uSeed.yzx,5),z=warp(vec3(q.x*15.,q.y*34.,q.z*15.)+v*4.+uSeed.zxy,4);
  float calm=.35+.65*vn(vec3(y*9.,uSeed.z,5.));y+=(w.x*.07+v.x*.075*calm+z.x*.03*calm)*t;
  float fil=fbm(vec3(q.x*5.,y*46.,q.z*5.)+v*5.*t+uSeed.zxy,6);
  float b=vn(vec3(y*7.4,uSeed.x,1.))*.62+vn(vec3(y*17.,uSeed.y,2.))*.26+vn(vec3(y*38.,uSeed.z,3.))*.12;
  b=mix(.5,smoothstep(.3,.7,b),uForm.y);b+=((fil-.5)*.42+z.y*.35*calm)*t*uForm.y+(1.-uForm.y)*(q.y*.3+.12);
  if(uForm.w>0.){float R=R0+(fil-.5)*.12,m=1.-smoothstep(.86,.98,R);float ring=hit==0?.05+.3*smoothstep(-.6,.9,sin(R*15.+v.x*3.))*smoothstep(.1,.5,R):.12+.2*R;
   b=mix(b,ring,m);b=mix(b,.6,(1.-smoothstep(.04,.17,abs(R-1.08)))*.9);b=mix(b,.16,(1.-smoothstep(.02,.1,abs(R-1.3)))*.5);}
  return vec2(SEA+fil*.05*t,clamp(b,0.,1.));}
#elif uKind==5
 vec3 w=warp(d*2.6+uSeed,6),v=warp(d*9.+w*2.+uSeed.yzx,5),q=d+w*.3+v*.07;
 float b=.02+(fbm(q*2.3+uSeed.zxy,6)-.5)*1.1+pow(ridge(q*6.5+uSeed,7),1.4)*.8+ridge(q*21.+v*2.+uSeed.yzx,5)*.28;return vec2(SEA+b*.05,clamp(b,0.,1.));
#elif uKind==6
 return vec2(SEA,0); // smooth: everything comes from the form
#else
 vec3 w=warp(d*2.2+uSeed,6),v=warp(d*11.+uSeed.yzx,4),q=d+w*.16+v*.03;float a=facets(q*uForm.x+uSeed),b=facets(q*8.7+uSeed.zxy),c=facets(q*21.+uSeed.yxz),r=ridge(d*2.3+w*.6+uSeed.yzx,8),l=fbm(d*2.1+w*.5+uSeed.zxy,6);
 vec4 n=net(q*2.4+uSeed.zyx,.5);float cv=n.y*(1.-smoothstep(.0,.02,n.x/2.4+(b-.1)*.012));
 return vec2(SEA+max(0.,.02+(l-.5)*.42+r*.3+a*.15+b*.1+c*.045-cv*.1),clamp(cv,0.,1.));
#endif
}
` + (ground || 'vec3 ground(vec3 d,vec2 f){return vec3(f,-1);}') + `
void main(){vec3 d=faceDir(uv*2.-1.);
 vec3 t=normalize(abs(d.y)<.9?cross(vec3(0,1,0),d):cross(vec3(1,0,0),d)),b=cross(d,t);
 float e=.0016,H[3];vec3 f;for(int i=2;i>=0;i--){vec3 p=normalize(d+(i==1?t:i==2?b:vec3(0))*e);f=ground(p,field(p));H[i]=f.x;}float h=H[0],hx=H[1],hy=H[2],s=max(h,SEA);
 vec3 n=normalize(d-(t*(max(hx,SEA)-s)+b*(max(hy,SEA)-s))/e*RELIEF*uBump);A=vec4(n*.5+.5,h);
 vec3 dd=uKind==3?d:swirl(d,uForm.w),w=dd*2.3+uSeed.yzx,q=vec3(fbm(w,4),fbm(w+5.2,4),fbm(w+9.7,4)),y=vec3(dd.x,dd.y*uCloudForm.y,dd.z);
 float cl=uKind==3?0.:fbm(y*uCloudForm.x+q*uCloudForm.z+uSeed,8)*.72+ridge(y*7.+q*3.,5)*.28;
 if(uStreak>0.)cl=mix(cl,ridge(y*uCloudForm.x*1.7+(q-.5)*uCloudForm.z+(vec3(fbm(y*7.+q*3.,5),fbm(y*7.+q*3.+4.,5),fbm(y*7.+q*3.+8.,5))-.5)*1.3+uSeed.zxy,9)*.62+fbm(y*uCloudForm.x+q*2.+uSeed,7)*.62-.16,uStreak);
 if(uCyclone>0.)for(int i=0;i<3;i++){vec4 z=uSpot[i];vec3 k=normalize(cross(z.xyz,vec3(.1,1,.2))),e=d-z.xyz;vec2 g=vec2(dot(e,k),dot(e,cross(k,z.xyz)))/z.w*2.;g+=(q.xy-.5)*.35;float R=length(g),turn=(i==1?-1.:1.)*log(R+.06)*4.2,an=atan(g.y,g.x)*2.+turn;
  vec2 h=vec2(cos(an*.5),sin(an*.5))*2.2;float fray=fbm(vec3(h*vec2(1.6),R*9.)+q*2.5+float(i)*9.,6);
  cl=mix(cl,.3+.36*smoothstep(-.1,.95,cos(an))+(fray-.5)*.75-.5*exp(-R*R*45.),uCyclone*exp(-pow(R*.72,4.)));}
 float st=uKind==3?0.:max(1.-smoothstep(.015,.075,streets(d*95.)),.65*(1.-smoothstep(.03,.12,streets(d*230.))));
 B=vec4(f.z<0.?st:f.z,smoothstep(.3,.72,cl),f.y,uKind==3?fbm(vec3(d.x*9.,d.y*60.,d.z*9.)+q*4.,5):fbm(d*24.,6));}`;

const SKIN = HEAD + CAM + LIT + GROUND + `in vec3 d,w;out vec4 o;uniform samplerCube tB,tD;uniform mat3 uCl;
uniform vec3 uPal[6],uSea[2],uGlow[3],uFill,uLamp,uLamp2;uniform vec4 uMode;uniform vec2 uRise,uBeat,uGlowCap;uniform float uT,uFlash,uSunK,uGloss,uGlowK,uSelf,uNoon;uniform vec4 uMarble;uniform vec3 uSkylight;
float h1(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
vec3 ramp(float x){x=clamp(x,0.,1.)*5.;int i=int(min(x,4.));return mix(uPal[i],uPal[i+1],smoothstep(0.,1.,x-float(i)));}
`;
const SURF = SKIN + `void main(){vec3 D=normalize(d);vec4 a=texture(tA,D),b=texture(tB,D);float den=texture(tD,D).r;
 vec3 N0=normalize(uM*D),N=normalize(uM*normalize(a.rgb*2.-1.)),V=normalize(uEye-w);
 float h=a.a-SEA,land=uMode.z>0.?smoothstep(-.002,.004,h):1.,mu=dot(N0,uSun),f=b.a-.5;
 vec3 g=ramp(mix(h*uRise.x+uRise.y,b.b,uMode.x)+f*uMode.y)*(1.+f*mix(1.1,.35,uMode.x));
 g=mix(mix(uSea[0],uSea[1],smoothstep(-.16,.0,h)),g,land);
 float wet=1.-land;N=normalize(mix(N,N0,wet*.9));
 if(uMarble.w>0.){float m=texture(tB,uCl*D).g+f*.5;g=mix(g,uMarble.rgb*(.55+.9*m),smoothstep(.12,1.,m)*uMarble.w);}
 float cs=texture(tB,uCl*normalize(D+transpose(uM)*uSun*.02)).g*(1.-uMode.x)*(1.-uMarble.w);
 vec3 sun=sunTint(mu)*uSunK,H=normalize(uSun+V);float sh=1.-.55*smoothstep(.3,.8,cs);
 vec3 S=uSun*uM;float up=high(D,0.),dim=mix(1.,.35+.65*hollow(D,up),land);if(mu>-.1)sh*=lit(D,up,S);
 vec3 c=g*sun*max(dot(N,uSun),0.)*sh+(wet*uGloss+uMode.w)*sun*sh*(pow(max(dot(N,H),0.),110.)*.7+pow(max(dot(N,H),0.),16.)*.06);
 float ml=max(dot(N,normalize(MOON)),0.);
 if(land>0.&&mu<.5)ml*=mix(1.,lit(D,up,normalize(MOON)*uM),land);
 c+=(g+.01)*uFill*(.1*dim+.95*ml*ml*dim)+(wet+uMode.w*.6)*uFill*pow(max(dot(N,normalize(normalize(MOON)+V)),0.),30.)*.22;
 c+=g*uSkylight*dim;
 // cracks, veins and glowing shores
 float k=b.b*(1.-uMode.x),k2=k*k;if(uBeat.x>0.){k=pow(k,mix(uGlowCap.y,1.,smoothstep(1.4,3.,length(uEye)))); // finer lines close up
  float id=dot(D,vec3(3.1,5.3,4.1))+f*2.;k*=1.-.22*uBeat.x*(1.+sin(uT*.7+id*3.));k2=k*k;
  float fl=0.;if(uBeat.y>0.){for(int i=0;i<2;i++){float q=uT*(.11+.03*float(i))+float(i)*.5+.35,n=floor(q);vec3 z=normalize(vec3(h1(vec3(n,1.+float(i),2.)),h1(vec3(3.,n,4.)),h1(vec3(5.,6.+float(i),n)))-.5);
   fl+=smoothstep(.45,.95,dot(normalize(uM*D),normalize(vec3(z.xy,abs(z.z)+.3))))*exp(-fract(q)*7.)*smoothstep(0.,.03,fract(q));}fl*=uFlash;}
  vec3 gl=(uGlow[0]*(k2+k*.05)+uGlow[1]*k2*k2+uGlow[2]*k2*k2*k2*k2)*(1.+fl*.8);c+=gl/(1.+max(gl.r,max(gl.g,gl.b))/uGlowCap.x)*uGlowK;}
 else c+=uGlow[0]*k+uGlow[1]*k2;
 if(uSelf>0.){float q=b.b*.6+texture(tB,uCl*D).b*.6-.1;c+=ramp(q+f*.3)*uSelf*uGlowK*(.8+1.5*pow(1.-max(dot(N0,V),0.),3.));} // a star: two layers slide over each other
 float night=(1.-smoothstep(-.12,.12,mu))*(1.-uNoon),px=length(fwidth(D))*300.;
 vec3 q=D*300.;vec3 iq=floor(q),fq=fract(q)-.5;float sp=step(.72,h1(iq+7.))*exp(-dot(fq,fq)*22.)*(1.-smoothstep(.35,1.1,px))*(1.-uMode.x);
 vec3 am=mix(uLamp,uLamp2,den);float net=b.r*den*(.35+.65*smoothstep(.05,.6,den));
 c+=land*night*am*(net*.8+den*den*den*.2+sp*den*1.8+den*.015)+wet*night*am*den*den*.22;
 o=vec4(c,1);}`;

// a band standing on the ground, all round: along the visible edge, or around a pole
const HALOV = HEAD + CAM + `layout(location=0) in vec2 aP;uniform mat3 uBelt;uniform vec4 uBand;uniform float uT;out float a,h;out vec3 r;
void main(){a=aP.x*6.2831853;h=aP.y*.5+.5;r=vec3(cos(a),sin(a),uBand.z*3.7);
 float c=uBand.x+uBand.w*(sin(a*3.+uT*.07+uBand.z*2.)*.6+sin(a*7.-uT*.05+uBand.z*5.)*.28+sin(a*2.+uT*.03)*.5);
 vec3 d=uBelt*vec3(cos(a)*sin(c),cos(c),sin(a)*sin(c));gl_Position=uVP*vec4(d*(.996+h*uBand.y),1);}`;
const HALOF = kind => HEAD + `#define HALO ${kind}\n` + NOISE + `in float a,h;in vec3 r;out vec4 o;uniform float uT,uGlowK,uDim,uNoon;uniform vec3 uHalo[3],uPlate[3];uniform vec2 uRes;
float ray(float d,float w){return exp(-d*d/(w*w));}
void main(){vec3 c=vec3(0);vec2 e=vec2(r.x,r.y);
#if HALO==0
 // corona; engraved it is a ring of rays, long and short in turn
 if(uNoon>.5){float x=atan(r.y,r.x)*28.6479,f=abs(fract(x)-.5)*2.,to=mod(floor(x),2.)<.5?.95:.55,wide=1.-(h-.02)/(to-.02),y=x*7.,g=abs(fract(y)-.5)*2.,e=fwidth(x)*2.,l=fwidth(y)*2.;
  float in1=smoothstep(wide+e,wide-e,f)*step(h,to),line=smoothstep(.5+l,.5-l,g);vec2 q=gl_FragCoord.xy/uRes;
  o=vec4(mix(uPlate[2],uPlate[0],line*.8),1.)*in1*.9*(1.-min(uDim*1.2,1.)*(uRes.y>uRes.x?smoothstep(.6,.7,q.y):smoothstep(.62,.74,q.y)));return;}
 float s=fbm(vec3(e*7.,h*2.2-uT*.05),5),s2=fbm(vec3(e*26.,h*3.-uT*.09),4),fade=smoothstep(1.,.55,h);
 c=(uHalo[0]*exp(-h*7.)*(.35+3.*s*s2)+uHalo[1]*pow(s,2.5)*s2*exp(-h*3.2)*3.)*fade;
#elif HALO==1
 // curtains: fine rays hanging from slow folds
 float t=uT*.05,on=smoothstep(.34,.62,vn(vec3(e*2.1+r.z,t*.6)))*.9+.1,fold=fbm(vec3(e*7.+r.z,t),3),fine=vn(vec3(e*70.+r.z,t*2.5))*.6+vn(vec3(e*190.,t*3.))*.4;
 float lift=(.03+.22*smoothstep(.3,.75,vn(vec3(e*3.1+r.z*2.,t*.8))))*(1.-.5*r.z/7.4),H=h-lift,high=.35+.75*fold+.35*vn(vec3(e*28.+r.z,t*1.5)),y=max(H,0.)/high,p=smoothstep(-.012,.035+.03*fold,H)*exp(-y*3.4)*smoothstep(1.,.7,h);
 c=mix(uHalo[0],uHalo[1],smoothstep(.05,.5,y))*p*(.25+1.5*fine*fine)*(.4+1.4*fold)*on*1.5+uHalo[2]*exp(-y*1.7)*smoothstep(.12,.5,H)*smoothstep(1.,.6,h)*fine*on*.5;
#else
 // electric shell with arcs that leave it
 c=uHalo[2]*exp(-h*75.)*2.2+uHalo[1]*exp(-h*13.)*.5+uHalo[0]*exp(-h*4.)*.4*(.4+1.2*fbm(vec3(e*6.,h*4.-uT*.08),4));
 float j=(vn(vec3(e*13.,uT*.35))-.5)*.10+(vn(vec3(e*37.,uT*.6))-.5)*.045+(vn(vec3(e*110.,uT*.6))-.5)*.016;
 for(int i=0;i<4;i++){float q=float(i),n=vn(vec3(e*1.2+q*7.3,uT*.05+q)),y=(n-.42)*(1.1+.25*q)+j*(.8+.3*q),d=h-y,f=max(length(vec2(dFdx(d),dFdy(d))),.0012),on=smoothstep(.42,.7,vn(vec3(e*2.6+q*3.7,uT*.09+q*5.)));
  c+=(uHalo[2]*ray(d,f*.75)*1.2+uHalo[1]*exp(-abs(d)*34.)*.16)*on*smoothstep(.0,.06,y)*smoothstep(1.,.7,h);}
#endif
 c*=mix(1.,.12+.88*smoothstep(.2,.68,gl_FragCoord.x/uRes.x),uDim);o=vec4(c*uGlowK,0);
 if(uNoon>.5){float m=max(c.r,max(c.g,c.b)),a=min(m*1.2,.62);vec3 k=c/max(m,1e-4);o=vec4(k*k*.75*a,a);}}`; // by day a veil of colour
const BEAMV = HEAD + CAM + `layout(location=0) in vec2 aP;uniform vec3 uPole;uniform vec4 uBeam;out vec2 q;
void main(){q=vec2(aP.y,aP.x);vec3 p=uPole*uBeam.x*(.985+aP.x*uBeam.y);vec3 s=normalize(cross(uPole,uEye-p));gl_Position=uVP*vec4(p+s*aP.y*uBeam.z*(1.+aP.x*.5),1);}`;
const BEAMF = HEAD + `in vec2 q;out vec4 o;uniform vec3 uHalo[3];uniform float uT,uGlowK;
void main(){float x=q.x*q.x,l=1.-q.y,p=.85+.15*sin(q.y*34.-uT*2.2);o=vec4((uHalo[2]*exp(-x*260.)*1.7*p+uHalo[1]*exp(-x*34.)*.6+uHalo[0]*exp(-x*5.)*.32*(1.-x))*smoothstep(0.,.75,l)*(1.+2.5*exp(-q.y*26.))*uGlowK,0);}`;

// smoke behind the planet, baked once into a cubemap fixed to the camera's space
const NEB = HEAD + NOISE + FACEDIR + `in vec2 uv;out vec4 o;uniform vec3 uNeb[3];uniform vec4 uNebForm;uniform float uNebDark;
void main(){vec3 v=faceDir(uv*2.-1.);float a=acos(clamp(-v.z,-1.,1.));vec3 q=v*uNebForm.x+uSeed.zyx;
 vec3 w=vec3(fbm(q,5),fbm(q+5.2,5),fbm(q+9.7,5))-.5;float n=fbm(q+w*1.5,8),r=ridge(q*2.2+w*1.4+7.,7);
 float far=exp(-pow(max(a-.24,0.)/.34,2.)),low=exp(-sq((a-.88)/.3))*smoothstep(0.,.6,v.y+v.x*.35)*mix(1.,smoothstep(-.42,.3,v.x-(a-.9)*.7),uNebDark),m=max(far,low);
 float s=smoothstep(uNebForm.y-.1,uNebForm.y+.26,n*.86+r*.16+(m-.55)*.2*uNebForm.w)*(.12+.88*m);
 o=vec4(sqrt(uNeb[0]*(.12+1.03*m)*(.4+n)+uNeb[1]*s*(.45+.8*r)*.7+uNeb[2]*pow(s*(.55+.6*r),3.)*.5*uNebForm.z),1);}`;

const RINGV = HEAD + CAM + `layout(location=0) in vec2 aP;uniform mat3 uBelt;uniform vec2 uRad;out vec3 w,l;out float k;
void main(){float a=aP.x*6.28319;k=aP.y*.5+.5;l=vec3(cos(a),0,sin(a))*mix(uRad.x,uRad.y,k);w=uBelt*l;gl_Position=uVP*vec4(w,1);}`;
const RINGF = HEAD + NOISE + CAM + LIT + `in vec3 w,l;in float k;out vec4 o;uniform sampler2D tR;uniform vec3 uRing;uniform float uT;
void main(){vec4 t=texture(tR,vec2(k,.5));float s=dot(w,uSun),sh=s>0.?1.:smoothstep(.97,1.05,length(w-uSun*s));vec3 V=normalize(w-uEye);
 if(uRing.x>0.){float a=uT*.012,c=cos(a),n=sin(a);vec3 p=vec3(l.x*c-l.z*n,0,l.x*n+l.z*c);float f=fbm(p*5.+3.,5);if(uRing.x>1.5){float g=fbm(p*vec3(13.)+f*2.,5);t=vec4(mix(texture(tR,vec2(.3,.5)).rgb,texture(tR,vec2(.62,.5)).rgb,g),smoothstep(0.,.3,k)*smoothstep(1.,.5,k)*smoothstep(.35,.75,g)*.8);}t.a*=smoothstep(.36,.62,f)*(.55+.9*vn(p*42.));}
 float fw=pow(max(dot(V,uSun),0.),5.);vec3 c=t.rgb*t.rgb*(uDay*sh*(1.05+1.5*fw)+.05)*uRing.y;o=vec4(c,t.a*uRing.z);}`;
const ROCKV = HEAD + NOISE + CAM + `layout(location=0) in vec3 aP;layout(location=1) in vec4 iA;layout(location=2) in vec4 iB;uniform mat3 uBelt;uniform vec4 uMoon;uniform float uT;out vec3 w,l,n;
void main(){vec3 q=normalize(aP),p,c;l=q;
 if(uMoon.w>0.){n=q;c=uMoon.xyz;p=q*uMoon.w;l=q*3.+20.;}
 else{l=q+iB.xyz*60.;q*=(1.+1.3*(vn(q*1.4+iB.xyz*50.)-.5)+.6*(vn(q*3.3+iB.zxy*50.)-.5))*(.65+.7*iB.yzx);
  float a=iA.x+uT*.03/(iA.y*iA.y),s=iB.w*6.28+uT*(iB.x-.5)*.5,k=cos(s);vec3 e=normalize(iB.xyz-.5);p=(q*k+cross(e,q)*sin(s)+e*dot(e,q)*(1.-k))*iA.w;n=normalize(p);
  c=uBelt*vec3(cos(a)*iA.y,iA.z,sin(a)*iA.y);}
 w=c+p;gl_Position=uVP*vec4(w,1);}`;
const ROCKF = HEAD + NOISE + CAM + LIT + NOON + `in vec3 w,l,n;out vec4 o;uniform vec4 uMoon;uniform vec3 uRockC,uFill,uRim,uGlow[3],uPlate[3];uniform float uEmber,uAtlas;
void main(){vec3 V=normalize(uEye-w),N=normalize(cross(dFdx(w),dFdy(w)));if(dot(N,V)<0.)N=-N;vec3 S=normalize(n);float f=fbm(l*3.,4);
 if(uMoon.w>0.){float e=.05;vec3 q=l*1.7;float g=ridge(q,4);N=normalize(S-.55*(vec3(ridge(q+vec3(e,0,0),4),ridge(q+vec3(0,e,0),4),ridge(q+vec3(0,0,e),4))-g)/e*.2);N=normalize(mix(S,N,smoothstep(.05,.5,dot(S,V))));}else N=normalize(N+S*.45+(hash3(ivec3(floor(l*40.)))-.5)*.12);
 float s=dot(w,uSun),sh=s>0.?1.:smoothstep(.97,1.04,length(w-uSun*s));vec3 g=uRockC*(.45+1.1*f);
 vec3 c=g*uDay*2.4*max(dot(N,uSun),0.)*sh+g*uFill*(.12+(uMoon.w>0.?1.3:.5)*max(dot(N,normalize(MOON)),0.))+uRim*pow(1.-max(dot(S,V),0.),3.)*.45*(.3+.7*sh);
 float e=(1.-smoothstep(0.,.035,abs(vn(l*2.2+9.)-.5)))*smoothstep(.5,.62,vn(l*1.3+30.));c+=uGlow[1]*e*uEmber;if(uNoon>.5){if(uMoon.w>0.&&uAtlas>.5){float q=dot(S,vec3(.45,.8,.3))*11.,k=abs(fract(q)-.5)*2.,e=fwidth(q)*2.;c=mix(heaven(-V),uPlate[0],smoothstep(-e,e,.9-1.1*max(dot(S,normalize(MOON)),0.)-k+.25));}else if(uMoon.w>0.)c=heaven(-V)*.93+c*.16;else{float gone=faded();if(gone>.98)discard;c=mix(c,heaven(-V),gone);}}o=vec4(c,1);}`; // by day a moon is as blue as the sky before it

/* ---------- sky phenomena: baked once into a picture, then moved a little ---------- */
const SKYBAKE = kind => HEAD + `#define SKY ${kind}\n` + NOISE + `in vec2 uv;out vec4 o;uniform float uSpan;
float sq(vec2 p){return dot(p,p);}
mat2 turn(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
vec3 fire(float x){return mix(mix(vec3(.20,.03,.008),vec3(1.,.33,.06),smoothstep(0.,.5,x)),vec3(1.,.82,.55),smoothstep(.45,1.,x));}
vec3 warp(vec3 p,int n){return vec3(fbm(p,n),fbm(p+5.2,n),fbm(p.zxy+9.7,n))-.5;}
float grains(vec2 p,float f,float some){vec3 g=vec3(p*f,1.);ivec3 i=ivec3(floor(g));vec3 h=hash3(i);return step(1.-some,hash(i+ivec3(5,9,2)))*exp(-sq(fract(g.xy)-.3-.4*h.xy)*mix(420.,60.,h.z*h.z*h.z))*(.15+1.3*h.z*h.z);}
float glint(vec2 d,float s){d=abs(d)/s;return exp(-sq(d)*9.)*2.+exp(-length(d)*3.2)*.35+exp(-d.y*26.-d.x*1.7)*.5+exp(-d.x*26.-d.y*1.7)*.5;}
void main(){vec2 p=(uv*2.-1.)*uSpan;float r=length(p),an=atan(p.y,p.x);vec3 c=vec3(0);float a=0.;
#if SKY==1
 // light bent round a black hole: every pixel follows its ray, 1 unit is the radius of the shadow
 const float I=.2;vec3 n=vec3(0,cos(I),sin(I)),x=vec3(p*2.6,24.),v=vec3(0,0,-1),e2=cross(n,vec3(1,0,0));vec3 k=cross(x,v);float h2=dot(k,k),T=1.,fold=1.;
 for(int i=0;i<260;i++){float q=dot(x,x),l=sqrt(q);if(l<1.){a=1.;break;}if(l>27.&&dot(x,v)>0.)break;
  float dt=clamp(.045*l*l/(1.+.12*l),.02,.9);vec3 y=x;v+=-1.5*h2*x/(q*q*l)*dt;x+=v*dt;float s0=dot(y,n),s1=dot(x,n);
  if(s0*s1<0.){vec3 z=mix(y,x,s0/(s0-s1));float d=length(z);vec2 f=vec2(dot(z,vec3(1,0,0)),dot(z,e2))/d;
   float sp=2.4*log(d),cs=cos(sp),sn=sin(sp);vec3 g=vec3(f.x*cs-f.y*sn,f.x*sn+f.y*cs,0.);
   float w=fbm(vec3(g.xy*1.3,d*1.9)+3.,6),w2=ridge(vec3(g.xy*2.1,d*3.7)+9.,5),den=smoothstep(2.5,3.5,d)*smoothstep(11.5,4.2,d)*(.25+1.5*w*w2*2.);
   float hot=pow(3.4/d,1.25)*(.45+.95*w),shift=1.+.55*f.x*sqrt(3./d);c+=T*fire(hot*.86)*den*shift*pow(4./d,1.5)*1.15*fold;fold=.3;T*=1.-clamp(den*.8,0.,.93);}}
 a=max(a,1.-T);
 float ring=exp(-sq(vec2(r-1.012))/.0006);c+=vec3(1.,.8,.55)*ring*.9*smoothstep(-.35,.1,p.y);
 float y=abs(p.y),jw=.045+.05*y,j=exp(-p.x*p.x/(jw*jw))*smoothstep(.95,1.25,y)*exp(-y*(p.y>0.?.42:1.1));c+=vec3(.32,.5,1.)*j*(.35+1.1*fbm(vec3(p.x*9.,p.y*1.3,4.),5))*(p.y>0.?1.:.4);
 float re=length(p*vec2(1.,3.)),st=fbm(vec3(cos(an+log(re+.1)*1.5)*1.5,sin(an+log(re+.1)*1.5)*1.5,re*2.2),6);c+=mix(vec3(.05,.035,.09),vec3(.32,.12,.05),st)*smoothstep(.46,.75,st)*exp(-re*.24)*(1.-a);
#elif SKY==2
 // a tunnel of spiralling light
 float u=an+2.3*log(r+.02),lr=log(r+.02);vec3 g=vec3(cos(u),sin(u),0.);
 float n1=ridge(g*5.5+vec3(0,0,lr*1.3),6),n2=ridge(g*15.+vec3(3,0,lr*2.1),5),n3=ridge(g*38.+vec3(0,7,lr*3.),3),lo=fbm(g*1.5+vec3(4,4,lr*1.8),4);
 float wall=smoothstep(.93,1.12,r)*exp(-(r-1.)*.85),b=pow(n1,2.2)*1.1+pow(n2,3.)*1.4+pow(n3,4.)*.9;
 vec3 hue=mix(vec3(.30,.13,.95),vec3(.09,.32,1.),smoothstep(.38,.62,lo+.12*cos(an-.6)));hue=mix(hue,vec3(.35,.75,1.),smoothstep(1.2,2.4,b));
 float hot=exp(-sq((p-vec2(1.02,-.42))/vec2(.42,.55)));c=hue*wall*(.10+b*1.25)*(.7+.9*cos(an+.5)*cos(an+.5));c+=vec3(.6,.8,1.)*hot*(.15+b)*smoothstep(.86,1.02,r)*.85;
 c+=vec3(.55,.45,1.)*exp(-sq(vec2(r-1.02,0.))/.0016)*(.35+.8*n2);
 c+=mix(vec3(.7,.6,1.),vec3(1.,.6,.8),lo)*grains(p,9.,.12)*wall*1.6;
 c+=vec3(.012,.02,.09)*smoothstep(1.05,.2,r)+vec3(.05,.07,.28)*smoothstep(.55,1.,r)*smoothstep(1.06,.98,r);a=smoothstep(1.12,.9,r)*.94+.5*wall;
#elif SKY==3
 // glowing gas, dark dust with bright edges
 vec2 q=turn(-.65)*p;vec3 z=vec3(p*.62,2.3),w=warp(z*1.1,5),w2=warp(z*3.+w*2.,5);float m=exp(-q.x*q.x*.085-q.y*q.y*(.32+.06*q.x));
 float gas=fbm(z*1.25+w*1.7+w2*.35,8),dust=fbm(z*1.15+w*2.1+w2*.5+vec3(7,3,1),9)+.045*sin(q.y*1.7+.9),d=smoothstep(.475,.56,dust),edge=(dust<.492?exp((dust-.492)*24.):exp(-sq(vec2((dust-.492)/.012,0.))))*(.25+1.5*smoothstep(.35,.7,fbm(z*2.+w*3.+4.,5))),fil=pow(ridge(z*2.6+w*2.6+w2,7),2.5);
 vec3 mag=vec3(1.,.12,.62),vio=vec3(.42,.16,1.),blu=vec3(.08,.30,1.),red=vec3(1.,.10,.16);
 vec3 hue=mix(vio,mag,smoothstep(-.05,.10,w.x+.05*q.y));hue=mix(hue,blu,smoothstep(.02,.13,w.y-.02));hue=mix(hue,red,smoothstep(.6,2.6,q.x)*smoothstep(-.4,.7,q.y));
 float e=smoothstep(.34,.72,gas)*m;c=hue*e*(.34+1.5*fil)*(1.-.9*d)*1.2+mix(hue,vec3(1.,.55,.78),.42*edge)*edge*m*(.3+1.5*gas)*(.35+fil*1.6)*1.1;
 c+=hue*exp(-sq(p)*.9)*.35*(1.-d);
 vec2 s1=p-vec2(-.35,1.05),s2=p-vec2(1.35,-.75),s3=p-vec2(.75,-1.9);c+=vec3(.35,.65,1.)*(glint(s1,.34)*.9+glint(s2,.24)*.8+glint(s3,.2)*.7+exp(-sq(s1)*2.2)*.28+exp(-sq(s2)*3.5)*.3);
 c+=mix(vec3(1.,.8,.85),vec3(.7,.8,1.),w.z*4.+.5)*grains(p,11.,.10)*m*1.2;a=clamp(m*(.25+.75*d),0.,.93);
#elif SKY==4
 // a spiral galaxy seen from above; it is tilted while drawing
 vec3 w=warp(vec3(p*1.6,3.),5);float rr=r+.06*w.z,u=an+w.x*.55,sp=u-2.9*log(rr+.16),arm=pow(.5+.5*cos(2.*sp),1.7),arm2=pow(.5+.5*cos(2.*sp+1.9),4.)+.35*pow(.5+.5*cos(4.*sp+.6),3.);
 float s=u-3.3*log(rr+.16);vec3 g=vec3(cos(s),sin(s),0.);float n=fbm(g*3.2+vec3(0,0,rr*5.),7),nf=ridge(g*7.+vec3(2,1,rr*11.),6),lane=smoothstep(.42,.62,fbm(g*4.+vec3(5,5,rr*7.),7))*smoothstep(2.1,.5,rr)*smoothstep(.16,.42,rr);
 float body=exp(-rr*1.05)*smoothstep(3.3,2.2,rr);vec3 warm=vec3(1.,.62,.34),cool=vec3(.13,.28,1.);
 c=mix(warm,cool,smoothstep(.35,1.25,rr+.25*w.y))*body*((arm+arm2*.6)*(.15+1.9*n*nf*1.6)+.10)*2.6;c*=1.-.82*lane;
 c+=vec3(1.,.72,.42)*(exp(-rr*rr*13.)*2.3+exp(-rr*3.3)*.75*(1.-.55*lane));c+=vec3(1.,.93,.8)*exp(-rr*rr*60.)*2.;
 float kn=grains(p,13.,.22)*arm*body;c+=mix(vec3(.45,.6,1.),vec3(1.,.35,.55),step(.62,vn(vec3(p*5.,8.))))*kn*5.*smoothstep(.5,1.1,rr);a=clamp(body*1.5+exp(-rr*3.),0.,.85);
#elif SKY==5
 // a bright disc with a beam of light through its middle
 vec2 q=vec2(p.x,p.y/.36);float d=length(q),b=atan(q.y,q.x),s=b+1.7*log(d+.1);vec3 g=vec3(cos(s),sin(s),0.);
 float n=fbm(g*2.+vec3(0,0,d*5.5),7),f=ridge(g*4.+vec3(1,2,d*10.),6),ringy=.55+.45*sin(d*13.+n*7.),den=smoothstep(4.4,1.2,d)*smoothstep(.10,.24,d);
 c=fire(pow(.75/(d+.28),1.05)*(.42+.8*n))*den*(.12+1.5*n*ringy+.9*f*f)*pow(1./(d+.45),1.25)*1.5;c+=mix(vec3(.16,.05,.20),vec3(.42,.10,.12),n)*smoothstep(.42,.7,n)*smoothstep(4.6,2.2,d)*.35;a=clamp(den*(.35+n),0.,.9);
 float y=abs(p.y),back=p.y<0.?smoothstep(.55,1.35,y):1.,fall=exp(-y*(p.y>0.?.16:.45))*smoothstep(uSpan,uSpan*.5,y),wob=(fbm(vec3(p.y*2.4,3.,1.),4)-.5)*.012*y,x=p.x-wob;
 float core=exp(-x*x/(.0009+.0010*y)),halo=exp(-abs(x)/(.09+.05*y)),st=fbm(vec3(x*16.,p.y*1.1,7.),5);
 c+=(vec3(.75,.85,1.)*core*1.7+vec3(.20,.22,1.)*halo*(.25+1.*st)+vec3(.45,.15,.95)*exp(-abs(x)/(.32+.1*y))*.16*st)*fall*back;c+=vec3(1.,.92,.85)*exp(-dot(p,p)*46.)*2.6;
 vec3 z=vec3(p*.7,5.),w=warp(z,5);float mist=fbm(z*1.5+w*2.,7);c+=mix(vec3(.10,.05,.38),vec3(.42,.07,.20),smoothstep(.4,-2.2,p.y))*smoothstep(.45,.8,mist)*exp(-r*r*.09)*.5;
#else
 // dust in front of a warm star: thick towards the star means a lit edge
 vec2 L=vec2(.55,.2);vec3 z=vec3(p*.62,1.7),w=warp(z*1.2,5);vec2 q=turn(.75)*p;
 #define THICK(P) (fbm(vec3((P)*.95,1.7)+w*.9,9)+.11*sin((turn(.75)*(P)).y*1.25+2.2)-.035*abs((turn(.75)*(P)).y))
 float D=THICK(p),d=smoothstep(.47,.60,D);vec2 l=L-p;float far=length(l);l/=far+.001;
 float g1=D-THICK(p+l*.07),g2=D-THICK(p+l*.2),g3=D-THICK(p+vec2(-.10,.17));float warmth=1./(1.+far*far*1.5),bil=ridge(vec3(p*2.4,3.)+w*2.2,7);
 float m=smoothstep(uSpan*.98,uSpan*.45,r);
 c=vec3(.016,.026,.045)*d*(.5+1.6*bil)+vec3(1.,.46,.17)*warmth*d*(clamp(g1*9.,0.,1.)*.95+clamp(g2*4.,0.,1.)*.55)*(.35+1.2*bil)+vec3(.30,.60,.85)*d*(clamp(g3*7.,0.,1.)*.55*(.3+1.1*bil)*smoothstep(1.2,-1.2,p.x-.5*p.y));
 c+=vec3(1.,.42,.15)*(1.-d)*smoothstep(.40,.50,D)*warmth*.32+vec3(.07,.17,.30)*(1.-d)*smoothstep(.30,.50,D)*.55*smoothstep(1.,-1.5,p.x-.4*p.y);
 c+=vec3(1.,.70,.42)*(glint(p-L,.5)*1.4*(1.-.45*d)+exp(-far*2.2)*.16*(1.-.8*d));c*=m;a=d*.96*m;
#endif
 float rim=smoothstep(1.,.72,length(uv*2.-1.));if(SKY==5||SKY==1)rim=smoothstep(1.,.8,max(abs(uv.x*2.-1.),abs(uv.y*2.-1.)));
 o=vec4(sqrt(clamp(c*rim*.25,0.,1.)),a*rim);}`;
// uSkyMap: half width in units of the object, speed of the flow, speed of turning, pulse; uTilt: angle, flatness, companion
const PHENV = HEAD + `uniform vec3 uEye;uniform mat4 uVP;uniform mat3 uAt;uniform vec4 uSkyMap;out vec2 p;
void main(){p=(vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.)*uSkyMap.x;gl_Position=uVP*vec4(uEye+uAt*vec3(p,1.)*3.,1);gl_Position.z=gl_Position.w;}`;
const PHENF = HEAD + `in vec2 p;out vec4 o;uniform sampler2D tS;uniform vec4 uSkyMap,uTilt,uFriend,uGem;uniform float uT,uSkyK,uGlowK;
vec4 at(vec2 q){vec4 c=texture(tS,q/uSkyMap.x*.5+.5);return vec4(c.rgb*c.rgb*4.,c.a);}
vec4 disc(vec2 q){q=vec2(q.x*uTilt.x+q.y*uTilt.y,(q.y*uTilt.x-q.x*uTilt.y)/uTilt.z);float a=uT*uSkyMap.z,c=cos(a),s=sin(a);return at(vec2(q.x*c-q.y*s,q.x*s+q.y*c));}
void main(){vec4 c;
 if(uSkyMap.z!=0.){c=disc(p);if(uFriend.z>0.)c+=disc((p-uFriend.xy)/uFriend.z)*uFriend.w;}
 else{vec2 q=vec2(p.x*uTilt.x+p.y*uTilt.y,p.y*uTilt.x-p.x*uTilt.y);
  if(uSkyMap.y>0.){ // two shifted copies fade into each other, so the disc seems to stream for ever
   float r=length(vec2(q.x,q.y/uTilt.z));vec2 v=vec2(-q.y/uTilt.z,q.x*uTilt.z)*uSkyMap.y/pow(max(r,.6),1.5);v*=min(1.,.7/max(length(v),.001))*smoothstep(uTilt.w,uTilt.w+.5,r);
   float a=fract(uT*.11),b=fract(a+.5);c=mix(at(q-v*(a-.5)),at(q-v*(b-.5)),abs(a*2.-1.));}
  else c=at(q);
  c.rgb*=1.+uSkyMap.w*exp(-q.x*q.x*40.)*sin(abs(q.y)*5.-uT*1.6);}
 c.rgb*=1.+uGem.z*exp(-dot(p-uGem.xy,p-uGem.xy)*5.)*sin(uT*.8);
 o=vec4(c.rgb*uSkyK*uGlowK*uGem.w,c.a);}`;

/* ---------- gl helpers ---------- */
function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw Error(gl.getShaderInfoLog(s));
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw Error(gl.getProgramInfoLog(p));
  const u = {};
  for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) {
    const {name} = gl.getActiveUniform(p, i); u[name] = gl.getUniformLocation(p, name);
  }
  return {p, u};
}
function buffer(data, target = gl.ARRAY_BUFFER) { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; }
function attrib(buf, loc, size, stride = 0, offset = 0, div = 0) {
  gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride * 4, offset * 4); gl.vertexAttribDivisor(loc, div);
}
function cubemap(size, mips) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_CUBE_MAP, t);
  gl.texStorage2D(gl.TEXTURE_CUBE_MAP, mips ? Math.floor(Math.log2(size)) + 1 : 1, gl.RGBA8, size, size);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return t;
}
const unit = (n, target, t, loc) => { gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(target, t); gl.uniform1i(loc, n); };
const cubes = u => { unit(0, gl.TEXTURE_CUBE_MAP, texA, u.tA); unit(1, gl.TEXTURE_CUBE_MAP, texB, u.tB); unit(2, gl.TEXTURE_CUBE_MAP, texD, u.tD); };

/* ---------- small maths ---------- */
const {sin, cos, sqrt, max, min, floor, PI} = Math;
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const norm = a => { const l = Math.hypot(...a) || 1; return [a[0]/l, a[1]/l, a[2]/l]; };
const mix = (a, b, t) => a + (b - a) * t, clamp = (x, a, b) => min(max(x, a), b), ease = t => t*t*(3 - 2*t);
const rot = ([x, y, z], a) => { const c = cos(a), s = sin(a), k = 1 - c; return [c+x*x*k, y*x*k+z*s, z*x*k-y*s, x*y*k-z*s, c+y*y*k, z*y*k+x*s, x*z*k+y*s, y*z*k-x*s, c+z*z*k]; };
const mul3 = (a, b) => { const o = []; for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) o.push(a[r]*b[c*3] + a[3+r]*b[c*3+1] + a[6+r]*b[c*3+2]); return o; };
const app = (m, v) => [m[0]*v[0]+m[3]*v[1]+m[6]*v[2], m[1]*v[0]+m[4]*v[1]+m[7]*v[2], m[2]*v[0]+m[5]*v[1]+m[8]*v[2]];
function random(s) { return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/* ---------- programs and geometry ---------- */
let P;
try {
  P = {bake: program(FSQ, BAKE), dens: program(FSQ, DENS), sky: program(FAR, SKYF), planet: program(TILEV, PLF), cloud: program(PLV, CLF),
    air: program(FAR, ATF), haze: program(TILEV, HAZEF), down: program(FSQ, DOWN), up: program(FSQ, UP), post: program(FSQ, POST)};
} catch (e) { console.error('Planet shaders failed, showing the still background.', e); return; }
// What stands on a world, and how places shape its ground: one entry of FORMS, see forms/ and docs/architecture.md
const FORMS = window.FORMS || {}, built = {}; let form, baker, skin, realm = null; // realm: a form that is no planet, draws itself and says where its places are, see forms/star.js
// the other worlds need more shaders: compile them on first use, and stay on Earth if that fails
function outfit() {
  try {
    form = built[world.form] ||= FORMS[world.form](kit);
    if (world.kind !== undefined) {
      P.neb ||= program(FSQ, NEB); if (form.ground) P.near ||= program(FSQ, NEAR);
      baker = (P.form ||= {})[form.ground ? world.kind + world.form : world.kind] ||= program(FSQ, FORM(world.kind, form.ground));
      skin = (P.surf ||= {})[form.surface ? world.form : 'any'] ||= program(TILEV, form.surface ? SKIN + form.surface : SURF);
    } else { baker = P.bake; skin = P.planet; }
    if (world.ring && !P.ring) P.ring = program(RINGV, RINGF);
    if ((world.rocks || world.moon) && !P.rock) P.rock = program(ROCKV, ROCKF);
    if (world.halo) (P.halo ||= [])[world.halo.kind] ||= program(HALOV, HALOF(world.halo.kind));
    if (world.beam) P.beam ||= program(BEAMV, BEAMF);
    realm = form.camera ? form : null;
  } catch (e) { console.error('Shaders for this world failed, showing Earth.', e); if (world === WORLDS[0]) throw e; world = WORLDS[0]; return outfit(); }
  sky = SKIES.find(k => k.id === wish) || SKIES.of(seed, world); wish = null;
  if (sky?.kind) try { P.phen ||= program(PHENV, PHENF); if (!(P.skies ||= {})[sky.id]) P.skies[sky.id] = program(FSQ, SKYBAKE(sky.kind)); }
  catch (e) { console.error('The sky phenomenon failed, showing plain stars.', e); sky = null; }
  if (sky?.id === 'none') sky = null;
}

const empty = gl.createVertexArray();
const sphere = n => { // cube sphere
  const v = [], ix = [];
  for (let f = 0; f < 6; f++) for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) {
    const a = Math.tan((x/n*2-1)*PI/4), b = Math.tan((y/n*2-1)*PI/4);
    v.push(...[[1,-b,-a],[-1,-b,a],[a,1,b],[a,-1,-b],[a,-b,1],[-a,-b,-1]][f]);
    if (x < n && y < n) { const i = f*(n+1)*(n+1) + y*(n+1) + x; ix.push(i, i+n+1, i+1, i+1, i+n+1, i+n+2); }
  }
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao); attrib(buffer(new Float32Array(v)), 0, 3);
  buffer(new Uint32Array(ix), gl.ELEMENT_ARRAY_BUFFER); return {vao, n: ix.length};
};
const mesh = sphere(GRID), shell = sphere(48);
// The ground: tiles of 32x32 squares, all of the same size, so that there are no gaps. Near the ground more and smaller ones, and only those in view.
const TILE = 32, tile = (() => {
  const v = [], ix = []; for (let y = 0; y <= TILE; y++) for (let x = 0; x <= TILE; x++) { v.push(x/TILE, y/TILE); if (x < TILE && y < TILE) { const i = y*(TILE+1) + x; ix.push(i, i+TILE+1, i+1, i+1, i+TILE+1, i+TILE+2); } }
  const vao = gl.createVertexArray(), rows = gl.createBuffer(); gl.bindVertexArray(vao); attrib(buffer(new Float32Array(v)), 0, 2); attrib(rows, 1, 4, 4, 0, 1);
  buffer(new Uint32Array(ix), gl.ELEMENT_ARRAY_BUFFER); gl.bindVertexArray(null); return {vao, rows, n: ix.length, count: 0, lod: 0, sets: {}};
})();
function tiles() {
  const d = Math.hypot(...cam.eye), n = (d < 2 ? 20 : 10) * (small ? .6 : 1), top = (world.u.uRelief ?? WORLDS[0].u.uRelief)*.5, round = PI/2/n*.75, V = cam.VP, rows = [];
  const all = tile.sets[n] ||= Array.from({length: 6*n*n}, (_, i) => { const f = floor(i/n/n), y = floor(i/n) % n, x = i % n, [a, b] = [x, y].map(k => Math.tan(((k + .5)/n*2 - 1)*PI/4)); return {row: [f, x, y, n], d: norm([[1,-b,-a],[-1,-b,a],[a,1,b],[a,-1,-b],[a,-b,1],[-a,-b,-1]][f])}; });
  const see = cos(min(PI, Math.acos(1/d) + Math.acos(1/(1 + top)) + round)), up = cam.eye.map(x => x/d), r = round + top;
  const sides = [0, 1].flatMap(i => [1, -1].map(k => { const p = [0,1,2,3].map(c => V[c*4+3] + k*V[c*4+i]), l = Math.hypot(p[0], p[1], p[2]); return p.map(x => x/l); }));
  for (const t of all) { const p = app(M, t.d); if (dot(p, up) > see && sides.every(q => dot(q, p) + q[3] > -r)) rows.push(...t.row); }
  tile.count = rows.length/4; tile.lod = Math.log2(FACE/n/TILE); gl.bindBuffer(gl.ARRAY_BUFFER, tile.rows); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(rows), gl.DYNAMIC_DRAW);
}
const terrain = u => { gl.uniform1f(u.uLod, tile.lod); gl.bindVertexArray(tile.vao); gl.drawElementsInstanced(gl.TRIANGLES, tile.n, gl.UNSIGNED_INT, 0, tile.count); };


/* ---------- many copies of one thing, for the forms ---------- */
// one draw call: `shape` holds the numbers of one thing, `rows` one line per copy; the sizes say how they split into attributes 0, 1, 2 ...
function copies(shape, sizes, rows, rowSizes) {
  const vao = gl.createVertexArray(), a = Array.isArray(shape) ? buffer(new Float32Array(shape)) : shape, b = buffer(new Float32Array(rows)), sum = v => v.reduce((x, y) => x + y, 0); let loc = 0, at = 0;
  gl.bindVertexArray(vao); for (const k of sizes) { attrib(a, loc++, k, sum(sizes), at); at += k; } at = 0; for (const k of rowSizes) { attrib(b, loc++, k, sum(rowSizes), at, 1); at += k; } gl.bindVertexArray(null);
  litter.push(() => { gl.deleteVertexArray(vao); gl.deleteBuffer(b); if (Array.isArray(shape)) gl.deleteBuffer(a); }); return {vao, n: rows.length/sum(rowSizes)};
}

// for `arrange` of a form: push named places apart until `gap(p, q)` lies between them. The smaller one gives way, the first place never does.
function apart(all, gap) {
  const named = all.filter(p => p.name), sorted = named[0] ? [named[0], ...named.slice(1).sort((a, b) => b.size - a.size)] : [];
  for (let round = 0; round < 14; round++) sorted.forEach((p, i) => sorted.slice(i + 1).forEach(q => {
    const want = gap(p, q), far = Math.hypot(...p.d.map((x, k) => x - q.d[k])); if (far < want) q.d = norm(q.d.map((x, k) => x + (x - p.d[k])*(want/(far + .001) - 1)*.6));
  }));
}

/* ---------- world ---------- */
let texA, texB, texD, texP, near, cities = [], heights, M = [1,0,0,0,1,0,0,0,1], ready = false, baking = 0, fade = 0;
const HN = 96, bakeFBO = gl.createFramebuffer(), seedVec = [0, 0, 0];

function bakeFace(a, b, face, size) {
  const q = baker;
  gl.bindFramebuffer(gl.FRAMEBUFFER, bakeFBO);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, a, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, b, 0);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  gl.viewport(0, 0, size, size); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
  gl.useProgram(q.p); paint(q.u); gl.uniform3fv(q.u.uSeed, seedVec); gl.uniform1i(q.u.uFace, face);
  if (q !== P.bake) { gl.uniform1f(q.u.uTexel, 2/size); if (q.u['uSpot[0]']) gl.uniform4fv(q.u['uSpot[0]'], spots); }
  if (q.u.tPlaces) { unit(0, gl.TEXTURE_2D, texP, q.u.tPlaces); near.forEach((t, i) => unit(1 + i, gl.TEXTURE_CUBE_MAP, t, q.u[i ? 'tNearB' : 'tNearA'])); }
  gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
}
function survey() { // a tiny copy of the ground for the processor
  const a = cubemap(HN, false), b = cubemap(HN, false); heights = [];
  for (let f = 0; f < 6; f++) { bakeFace(a, b, f, HN); const px = new Uint8Array(HN*HN*4); gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.readPixels(0, 0, HN, HN, gl.RGBA, gl.UNSIGNED_BYTE, px); heights.push(px); }
  gl.deleteTexture(a); gl.deleteTexture(b);
}
function register() { // hand the places to the shaders: a list, and for every part of the ground those nearby
  const n = max(cities.length, 1), data = new Float32Array(n*8), size = 64;
  cities.forEach((c, i) => { data.set([...c.d, c.reach], i*4); data.set([c.size ?? 0, c.luck, c.name ? 1 : 0, c.w], (n + i)*4); });
  if (texP) gl.deleteTexture(texP); texP = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texP);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, n, 2, 0, gl.RGBA, gl.FLOAT, data);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
  if (!form.ground) return;
  near ||= [0, 1].map(() => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_CUBE_MAP, t); gl.texStorage2D(gl.TEXTURE_CUBE_MAP, 1, gl.RGBA16UI, size, size); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_CUBE_MAP, k, gl.NEAREST); return t; });
  gl.bindFramebuffer(gl.FRAMEBUFFER, listFBO ||= gl.createFramebuffer()); gl.viewport(0, 0, size, size); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
  gl.useProgram(P.near.p); unit(0, gl.TEXTURE_2D, texP, P.near.u.tPlaces); gl.uniform1i(P.near.u.uN, cities.length); gl.bindVertexArray(empty);
  for (let f = 0; f < 6; f++) { near.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, t, 0)); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); gl.uniform1i(P.near.u.uFace, f); gl.drawArrays(gl.TRIANGLES, 0, 3); }
}
let listFBO, litter = []; // buffers of the planet in view, deleted with it
function heightAt([x, y, z]) {
  const X = Math.abs(x), Y = Math.abs(y), Z = Math.abs(z); let f, u, v, m;
  if (X >= Y && X >= Z) { m = X; f = x > 0 ? 0 : 1; u = x > 0 ? -z : z; v = -y; }
  else if (Y >= Z) { m = Y; f = y > 0 ? 2 : 3; u = x; v = y > 0 ? z : -z; }
  else { m = Z; f = z > 0 ? 4 : 5; u = z > 0 ? x : -x; v = -y; }
  const px = clamp(floor((u/m*.5+.5)*HN), 0, HN-1), py = clamp(floor((v/m*.5+.5)*HN), 0, HN-1);
  return heights[f][(py*HN + px)*4 + 3] / 255 - SEA;
}
// who gets a site first, and so stands closer to the middle: the first place, everything linked with it, the tour, then the most used
const order = (() => {
  const rank = p => p === first ? 3 : p.links.includes(first) || first.links.includes(p) ? 2 : tour.includes(p) ? 1 : 0;
  return [...places].sort((a, b) => rank(b) - rank(a) || b.linkedBy.length - a.linkedBy.length);
})();
const busiest = Math.log(1 + Math.max(1, ...places.map(p => p.linkedBy.length)));
function populate() {
  const {gap: room = p => .075 + .035*p.size, small: crowd = n => max(460, n + 220), smallGap = .04, cluster: [together, around] = [.5, .3], reach: wide = () => 0} = form.sites || {};
  const rnd = random(seed), anchors = new Map(); cities = [];
  const ball = () => { const z = rnd()*2 - 1, a = rnd()*2*PI, r = sqrt(1 - z*z); return [r*cos(a), z*.86, r*sin(a)]; };
  const near = (c, r) => { const b = ball(); return [c[0]+b[0]*r, c[1]+b[1]*r, c[2]+b[2]*r]; };
  const ground = d => { const h = heightAt(d); return world.floats || h > world.land[0] && h < world.land[1]; };
  const eye = world.eye ? spots : null; // nobody builds in the great storm
  const free = (d, gap) => { if (!ground(d) || eye && dot(d, eye) > cos(eye[3]*1.25)) return false; const k = cos(gap); return cities.every(c => dot(c.d, d) < k); };
  const place = (from, gap, tries = 260) => { for (let i = 0; i < tries; i++) { const d = norm(from(i)); if (free(d, gap * (i > tries*.7 ? .6 : 1))) return d; } return null; };
  // named cities share one part of the world, sized to their number
  let home0 = [0, 0, 1], most = -1;
  for (let i = 0; i < 60; i++) { const c = ball(); let n = 0; for (let k = 0; k < 40; k++) if (ground(norm(near(c, .6)))) n++; if (n > most) { most = n; home0 = c; } }
  if (world.floats) home0 = back(M, front);
  const reach = min(1.5, sqrt(places.length / 44) * .52), tight = min(1, sqrt(228 / max(places.length, 1))); // many places stand closer
  order.forEach((p, i) => {
    p.size = Math.log(1 + p.linkedBy.length) / busiest; // 0 to 1: the most used place is a metropolis
    const gap = room(p) * tight, home = anchors.get(p.group), r = reach * sqrt(i / places.length);
    p.d = i === 0 ? place(k => near(home0, .02 + k*.0008), gap, 1500) : (home ? place(k => near(home, .16 + k*.0025), gap) : null) || place(k => near(home0, r + k*.004), gap) || place(ball, gap*.6, 2000);
    if (!p.d) return; // no room left: the page still has its link
    if (p.group && !home) anchors.set(p.group, p.d);
    cities.push(Object.assign(p, {w: .56 + p.size*.62 + rnd()*.12}));
  });
  const towns = crowd(cities.length);
  for (let i = cities.length; i < towns; i++) {
    const near1 = cities.length && rnd() < together ? cities[floor(rnd()*cities.length)].d : null;
    const d = place(near1 ? () => near(near1, around) : ball, smallGap); if (d) cities.push({d, w: rnd() < .22 ? .55 + rnd()*.4 : .2 + rnd()*.28});
  }
  const luck = random(seed ^ 0x3c6ef372); for (const c of cities) { c.luck = luck(); c.reach = wide(c); c.top = c.foot = world.u.uLift || 0; c.tip = null; }
  form.sites?.arrange?.(cities, rnd);
  register(); if (form.ground) survey();
  // light density map
  if (texD) gl.deleteTexture(texD); texD = cubemap(256, false);
  gl.bindFramebuffer(gl.FRAMEBUFFER, bakeFBO); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_CUBE_MAP_POSITIVE_X, null, 0);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0]); gl.viewport(0, 0, 256, 256); gl.useProgram(P.dens.p); gl.bindVertexArray(empty);
  unit(0, gl.TEXTURE_2D, texP, P.dens.u.tPlaces); gl.uniform1i(P.dens.u.uN, cities.length);
  for (let f = 0; f < 6; f++) { gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, texD, 0); gl.uniform1i(P.dens.u.uFace, f); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  litter.forEach(free => free()); litter = [];
  form.build(cities, rnd); gl.bindVertexArray(null);
}
const AXIS = norm([.86, .5, 0]), GOAL = norm([.12, .36, .92]);
function start(s, w) {
  seed = s; world = w || WORLDS.of(s); outfit(); dress(); ready = false; baking = 0; fade = 0; resize(); document.dispatchEvent(new CustomEvent('planet:new', {detail: {home: world.home}}));
  if (realm) { realm.start(s); texD ||= cubemap(4, false); compose(); baking = 6; ready = true; if (!running) fade = 1; arcs?.reset(); wake(); return; } // no ground to bake, no towns
  compose();
  const r = random(s ^ 0x5bd1e995); for (let i = 0; i < 3; i++) seedVec[i] = r()*180 + 20;
  if (world.floats) { M = world.pole ? mul3(turnTo([0, 1, 0], world.pole), rot([0, 1, 0], r()*6)) : mul3(rot([0, 1, 0], r()*6), rot([1, 0, 0], r()*6)); settle(); }
  if (form.ground) { cities = []; register(); } survey();
  populate();
  if (!world.floats) M = opening();
  if (!world.floats) settle();
  plan();
  if (!texA) { texA = cubemap(FACE, true); texB = cubemap(FACE, true); }
  arcs?.reset(); wake();
}
let front = GOAL, horizon = .2; // where the first place faces in the opening view, and how high the edge of the planet is
function compose() { stage.front = arcs?.front() || [.6, .69, .2]; horizon = stage.front[2]; camera(true); front = form.front?.(cam) || into(...stage.front); }
// Turn the planet so that its first place stands at `front`, and pick the turn around it with the best skyline in the open
// part of the view, more of it on the horizon, linked places in sight, and some water.
function opening() {
  const goal = first?.d || cities[0]?.d || [0, 0, 1], wide = W > H, ez = cam.eye[2], base = turnTo(goal, front); let best = -1, found = base;
  const looks = []; for (let y = 0; y < 5; y++) for (let x = 0; x < 6; x++) looks.push(into(wide ? .38 + x*.1 : .1 + x*.16, wide ? .5 + y*.1 : .46 + y*.05));
  for (let i = 0; i < 72; i++) {
    const m = mul3(rot(front, i/72*2*PI), base); let v = 0, wet = 0;
    for (const c of cities) {
      const p = app(m, c.d); if (p[2]*ez < 1) continue; const [x, y] = screen(p, 1.01); if (x < 0 || x > 1 || y > 1) continue;
      const weight = c.name ? .4 + 1.6*c.size + (first && c.links.includes(first) ? .5 : 0) : .15, hidden = wide ? x < .37 && y > .64 || x > .7 && y > .78 : y > .64;
      v += weight * (hidden ? .1 : p[2]*ez < 1.12 ? 1.5 : 1);
    }
    for (const l of looks) if (heightAt(back(m, l)) < 0) wet++;
    v *= 1 - .6*Math.abs(wet/looks.length - .3); if (v > best) { best = v; found = m; }
  }
  return found;
}

/* ---------- what makes a world more than its ground ---------- */
let tones = [], spots = new Float32Array(12), pole = null, swung = 0, texN, texR, texS, skyFBO, skyAt, painted, ringBand, rocks;
const back = (m, v) => [0, 3, 6].map(i => m[i]*v[0] + m[i+1]*v[1] + m[i+2]*v[2]);
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const turnTo = (a, b, k = 1) => { a = norm(a); b = norm(b); return rot(norm(cross(a, b)), Math.acos(clamp(dot(a, b), -1, 1)) * k); };
function paint(u) { // hand the world's settings to any shader that asks for them
  for (const [name, v] of tones) { const at = u[name]; if (!at) continue;
    if (typeof v === 'number') gl.uniform1f(at, v); else if (v.length === 2) gl.uniform2fv(at, v); else if (v.length === 4) gl.uniform4fv(at, v); else gl.uniform3fv(at, v); }
}
function settle() { // the planet has its opening position: fix the storms and the spin axis to it
  spots.fill(0); (world.spots || []).forEach((p, i) => spots.set([...back(M, norm(p.slice(0, 3))), p[3]], i*4));
  pole = world.pole ? back(M, norm(world.pole)) : null; swung = 0;
}
let view; // the world in the light or the dark theme: settings from worlds.js
function tune() { // only uniforms and colours, nothing is baked again
  const light = root.dataset.theme === 'light', look = WORLDS.look[light ? 'light' : 'dark'], own = light && world.light || {};
  view = {...world, ...look, ...own, light}; tones = Object.entries({...world.u, ...look.u, ...own.u}).map(([k, v]) => [v.length % 3 === 0 && v.length > 3 ? k + '[0]' : k, v]);
  for (const [name, value] of [['--lamp', view.accent], ['--sky', view.link], ['--shade', view.shade || '3,7,16'], ['--deep', light ? view.shade : '3,7,16']]) root.style.setProperty(name, value);
  const name = document.getElementById('world'); if (name) name.textContent = sky && !(light && sky.light === false) ? world.name + ', ' + sky.name : world.name;
}
function dress() {
  tune(); root.dataset.world = sky ? world.id + '-' + sky.id : world.id; // Earth with something bright in its sky needs the darker title, too
  const what = document.getElementById('what'); if (what) what.textContent = world.form; // "Every island is ..."
  const rnd = random(seed ^ 0x2545f491);
  if (sky && sky !== painted) paintSky();
  if (world.u.uNebula) {
    const n = small ? 256 : 512; texN ||= cubemap(n, false);
    gl.bindFramebuffer(gl.FRAMEBUFFER, bakeFBO); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_CUBE_MAP_POSITIVE_X, null, 0); gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    gl.viewport(0, 0, n, n); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.useProgram(P.neb.p); paint(P.neb.u); gl.uniform3f(P.neb.u.uSeed, rnd()*90, rnd()*90, rnd()*90); gl.bindVertexArray(empty);
    for (let f = 0; f < 6; f++) { gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, texN, 0); gl.uniform1i(P.neb.u.uFace, f); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  }
  if (world.ring) { // ringlets and gaps
    const n = 1024, px = new Uint8Array(n*4), wave = (x, f, s) => { const h = i => random(i*7919 + s*131)(), i = floor(x*f); return mix(h(i), h(i+1), ease(x*f - i)); }, s = seed % 9973;
    const stops = world.ring.stops.map(h => [1, 3, 5].map(i => parseInt(h.slice(i, i+2), 16)));
    for (let i = 0; i < n; i++) {
      const x = i/(n-1), t = clamp(wave(x, 7, s)*.5 + wave(x, 31, s+1)*.32 + wave(x, 120, s+2)*.24, 0, .999)*3, a = stops[floor(t)], b = stops[floor(t)+1];
      let d = .35 + .75*wave(x, 11, s+3)*(.5 + .7*wave(x, 90, s+4)) + .25*wave(x, 260, s+5);
      d *= ease(clamp(x/.05, 0, 1)) * ease(clamp((1-x)/.04, 0, 1)) * (.06 + .94*ease(clamp(Math.abs(x - .68)/.022 - .4, 0, 1))) * mix(.35, 1, ease(clamp((x - .12)/.16, 0, 1)));
      px.set([...a.map((c, j) => mix(c, b[j], t % 1)), clamp(d, 0, 1)*255], i*4);
    }
    texR ||= gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texR); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, n, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  }
  if (!ringBand && (world.ring || world.halo || world.beam)) { const m = 256, v = new Float32Array((m+1)*4); for (let i = 0; i <= m; i++) v.set([i/m, -1, i/m, 1], i*4); ringBand = {vao: gl.createVertexArray(), n: (m+1)*2}; gl.bindVertexArray(ringBand.vao); attrib(buffer(v), 0, 2); }
  if (world.rocks || world.moon) {
    rocks ||= {...sphere(7), a: gl.createBuffer(), ball: sphere(20)}; const k = world.rocks, v = []; rocks.count = k ? small ? k.n >> 1 : k.n : 0;
    for (let i = 0; i < rocks.count; i++) v.push(rnd()*2*PI, mix(k.r0, k.r1, rnd()), (rnd() + rnd() - 1)*k.thick, k.size*(.18 + rnd()**5*1.5), rnd(), rnd(), rnd(), rnd());
    gl.bindVertexArray(rocks.vao); gl.bindBuffer(gl.ARRAY_BUFFER, rocks.a); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW); attrib(rocks.a, 1, 4, 8, 0, 1); attrib(rocks.a, 2, 4, 8, 4, 1);
  }
  gl.bindVertexArray(null);
}
function paintSky() {
  const n = small ? 768 : 1536, u = P.skies[sky.id].u; painted = sky;
  if (!texS) {
    texS = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texS); gl.texStorage2D(gl.TEXTURE_2D, floor(Math.log2(n)) + 1, gl.RGBA8, n, n);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, skyFBO ||= gl.createFramebuffer()); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texS, 0);
  gl.viewport(0, 0, n, n); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.useProgram(P.skies[sky.id].p);
  gl.uniform3f(u.uSeed, 11.3, 4.7, 23.9); gl.uniform1f(u.uSpan, sky.map[0]); gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texS); gl.generateMipmap(gl.TEXTURE_2D);
}
// Low orbit, the whole globe and the moon look in three directions, up to 45 degrees apart. One fixed star direction cannot be seen from all of them,
// so with a phenomenon the starry sky as a whole turns a little less than the camera, and the phenomenon keeps its place among the stars.
function heavens(at) {
  if (!sky) { gl.uniformMatrix3fv(at, !!realm, realm ? M : [1,0,0,0,1,0,0,0,1]); return; } // the stars around a galaxy turn with it
  const {eye, lens: [X, T]} = cam, tall = clamp((1.15 - W/H)/.6, 0, 1), spots = SKIES.at.wide.map((a, i) => a.map((v, j) => mix(v + (sky.shift?.[i]?.[j] || 0), SKIES.at.tall[i][j], tall)));
  const pitch = Math.asin(1/mix(1.36, 1.46, tall)) - Math.atan(mix(.2, .16, tall)*T); // as in camera()
  const views = [[[0, sin(pitch), -cos(pitch)], 0, 0], [[0, 0, -1], mix(.42, .1, tall), mix(0, .1, tall)], [norm([2.3, -1.3, -11.4]), mix(.46, .1, tall), mix(.34, .03, tall)]]; // the last one as in moon.js
  const [low, whole, moon] = views.map(([F, x, y], i) => { const R = norm(cross(F, [0, 1, 0])), U = cross(R, F), [px, py] = spots[i]; return [norm([0,1,2].map(j => F[j] + R[j]*(px - x)*X + U[j]*(py - y)*T)), U]; });
  const far = ease(clamp((Math.hypot(...eye) - 5.5)/6, 0, 1)), blend = (a, b, t) => a.map((v, i) => norm([0,1,2].map(j => mix(v[j], b[i][j], t))));
  const basis = ([d, up]) => { const x = norm(cross(d, up)); return [...x, ...cross(x, d), ...d]; }, b = basis(blend(blend(low, whole, cam.s), moon, far)), k = mix(mix(spots[0][2], spots[1][2], cam.s), spots[2][2], far)*T*(sky.size || 1);
  skyAt = b.map((v, i) => i < 6 ? v*k : v);
  gl.uniformMatrix3fv(at, false, mul3(basis(low), [b[0], b[3], b[6], b[1], b[4], b[7], b[2], b[5], b[8]]));
}
function phenomenon() {
  if (!sky || view.light && sky.light === false) return;
  const u = use(P.phen), [turn, flat, hole] = sky.tilt; gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.CULL_FACE);
  unit(0, gl.TEXTURE_2D, texS, u.tS); gl.uniformMatrix3fv(u.uAt, false, skyAt); gl.uniform4fv(u.uSkyMap, sky.map); gl.uniform4f(u.uTilt, cos(turn), sin(turn), flat, hole);
  gl.uniform4fv(u.uFriend, sky.friend || [0, 0, 0, 0]); gl.uniform4f(u.uGem, ...(sky.gem || [0, 0, 0]), sky.glow || 1); gl.uniform1f(u.uT, time);
  gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disable(gl.BLEND);
}
function swing() { // scrolling away also orbits the planet, so rings are seen from a better side
  if (world.tilt && cam.s !== swung) { M = mul3(turnTo(world.pole, world.tilt, cam.s - swung), mul3(rot(app(M, pole), ahead*(cam.s - swung)), M)); swung = cam.s; }
}
let ahead = 0; // how far to turn around the pole meanwhile, so that the first place is in sight at the end too
function plan() {
  if (!world.tilt || !first?.d) return ahead = 0;
  const n = norm(world.tilt), flat = v => v.map((x, i) => x - n[i]*dot(v, n)), a = flat(app(mul3(turnTo(world.pole, n), M), first.d)), b = flat([0, 0, 1]);
  ahead = Math.atan2(dot(cross(a, b), n), dot(a, b));
}
function garnish() { // rings, rocks and a small moon, drawn over the air; depth keeps them behind the planet where they belong
  const {ring, rocks: belt, moon, halo, beam} = world; if (!ring && !belt && !moon && !halo && !beam) return;
  const n = pole ? app(M, pole) : [0, 1, 0], x = norm(cross(n, Math.abs(n[2]) < .9 ? [0, 0, 1] : [1, 0, 0])), basis = [...x, ...n, ...cross(x, n)]; let u;
  gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST);
  if (belt || moon) {
    u = use(P.rock); gl.uniformMatrix3fv(u.uBelt, false, basis); gl.uniform1f(u.uT, time); gl.disable(gl.BLEND); gl.depthMask(true);
    if (belt) { gl.uniform4f(u.uMoon, 0, 0, 0, 0); gl.bindVertexArray(rocks.vao); gl.drawElementsInstanced(gl.TRIANGLES, rocks.n, gl.UNSIGNED_INT, 0, rocks.count); }
    if (moon) {
      const a = time*.012, aside = sky && world.id !== 'sun', from = aside ? [-.95, 1.22, .3] : moon.hero, to = aside && moon.globe[0] > 0 ? [-1, 1.02, .3] : moon.globe, at = [0,1,2].map(i => mix(from[i], to[i], cam.s)), p = app(rot([0, 1, 0], a), at);
      gl.uniform4f(u.uMoon, p[0]*min(1, W/H/1.6), p[1], p[2], mix(...moon.r, cam.s)); gl.uniform3fv(u.uRockC, moon.rgb ||= [1, 3, 5].map(i => (parseInt(moon.colour.slice(i, i+2), 16)/255)**2.2));
      gl.bindVertexArray(rocks.ball.vao); gl.drawElements(gl.TRIANGLES, rocks.ball.n, gl.UNSIGNED_INT, 0);
    }
    gl.depthMask(false); gl.enable(gl.BLEND);
  }
  if (halo) { // seen from low orbit it stands on the horizon; from afar it can close to a ring around its pole
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); u = use(P.halo[halo.kind]); setCam(u); const near = halo.pole ? 1 - cam.s : 1, d = Math.hypot(...cam.eye), e = norm(cam.eye), up = halo.pole ? norm(halo.pole) : e;
    const y = norm([0,1,2].map(i => mix(up[i], e[i], near))), z = norm(cross([1, 0, 0], y)), col = mix(halo.wide || 0, Math.acos(1/d), near);
    gl.uniformMatrix3fv(u.uBelt, false, [...cross(y, z), ...y, ...z]); gl.uniform1f(u.uT, time); gl.uniform2f(u.uRes, W, H); gl.uniform1f(u.uDim, (1 - cam.s) * (halo.dim || 0)); gl.bindVertexArray(ringBand.vao);
    for (let i = 0; i < (halo.layers || 1); i++) { gl.uniform4f(u.uBand, col + i*.05*(near - .4), halo.tall * (1 - i*.18), i, halo.wave || 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, ringBand.n); }
  }
  if (beam) {
    gl.blendFunc(gl.ONE, gl.ONE); u = use(P.beam); gl.uniform3fv(u.uPole, n); gl.uniform1f(u.uT, time); gl.bindVertexArray(ringBand.vao);
    for (const s of [1, -1]) { gl.uniform4f(u.uBeam, s, beam.long, beam.wide * mix(.3, 1, cam.s), 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, ringBand.n); }
  }
  if (ring) {
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    u = use(P.ring); gl.uniformMatrix3fv(u.uBelt, false, basis); gl.uniform2f(u.uRad, ring.r0, ring.r1); gl.uniform1f(u.uT, time); gl.uniform3f(u.uRing, ring.rag, ring.k * mix(ring.near, 1, cam.s), .95); unit(0, gl.TEXTURE_2D, texR, u.tR);
    gl.bindVertexArray(ringBand.vao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, ringBand.n);
  }
}

/* ---------- targets ---------- */
let W = 0, H = 0, scale = 1, ms, scene, sceneTex, bloom = [];
function target(w, h) {
  const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, HDR ? gl.RGBA16F : gl.RGBA8, w, h);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  return {t, f, w, h};
}
function resize() {
  const dpr = min(devicePixelRatio || 1, small ? 1.75 : 2) * scale, w = max(2, floor(canvas.clientWidth*dpr)), h = max(2, floor(canvas.clientHeight*dpr));
  if (w === W && h === H) return;
  W = canvas.width = w; H = canvas.height = h;
  if (scene) { [scene, ...bloom].forEach(x => { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); }); gl.deleteFramebuffer(ms.f); ms.r.forEach(r => gl.deleteRenderbuffer(r)); }
  scene = target(w, h); bloom = [];
  for (let i = 1; i < 7; i++) bloom.push(target(max(2, w >> i), max(2, h >> i)));
  const fmt = HDR ? gl.RGBA16F : gl.RGBA8, s = gl.getInternalformatParameter(gl.RENDERBUFFER, fmt, gl.SAMPLES), n = s && s.length ? min(4, s[0]) : 0;
  ms = {f: gl.createFramebuffer(), r: [gl.createRenderbuffer(), gl.createRenderbuffer()]}; gl.bindFramebuffer(gl.FRAMEBUFFER, ms.f);
  [[fmt, gl.COLOR_ATTACHMENT0], [gl.DEPTH24_STENCIL8, gl.DEPTH_STENCIL_ATTACHMENT]].forEach(([f, at], i) => {
    gl.bindRenderbuffer(gl.RENDERBUFFER, ms.r[i]); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, f, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, ms.r[i]);
  });
}

/* ---------- camera ---------- */
let time = 0, scroll = 0, look = [0, 0], aim = [0, 0], cam;
function camera(start) { // start: as if at the top of the page, whatever the visitor does
  const asp = W / H, tall = clamp((1.15 - asp) / .6, 0, 1), s = start ? 0 : travel?.zoom(ease(clamp(scroll, 0, 1))) ?? ease(clamp(scroll, 0, 1));
  if (realm) { [cam, M] = realm.camera(s, look, start); if (!start) travel?.camera(cam, asp, tall); return; }
  const d = mix(mix(1.36, 1.46, tall), mix(3.5, 5.2, tall), s), T = Math.tan(mix(.40, .46, tall));
  const limb = Math.asin(1 / d), up = mix(horizon, 0, s);
  const pitch = mix(limb - Math.atan(up * T), 0, s) + look[1]*.02*(1 - s), yaw = look[0]*.035*(1 - s);
  const eye = [0, 0, d], sx = mix(0, mix(.42, .1, tall), s), sy = mix(0, mix(0, .1, tall), s);
  const F0 = [0, sin(pitch), -cos(pitch)], R0 = [1, 0, 0];
  const F = norm([0,1,2].map(i => F0[i]*cos(yaw) + R0[i]*sin(yaw))), R = norm([0,1,2].map(i => R0[i]*cos(yaw) - F0[i]*sin(yaw)));
  const U = [R[1]*F[2]-R[2]*F[1], R[2]*F[0]-R[0]*F[2], R[0]*F[1]-R[1]*F[0]];
  const n = .05, f = 9, a = 1/(T*asp), b = 1/T, e = [-dot(R, eye), -dot(U, eye), dot(F, eye)], z = -(f+n)/(f-n), zt = -2*f*n/(f-n), VP = [];
  for (let c = 0; c < 4; c++) { const x = c < 3 ? R[c] : e[0], y = c < 3 ? U[c] : e[1], q = c < 3 ? -F[c] : e[2]; VP.push(a*x - sx*q, b*y - sy*q, z*q + (c === 3 ? zt : 0), -q); }
  // sunrise on the limb first, then the sun swings round to light the whole globe
  const [aside, rise] = world.sun || [0, 0], az = mix(.46, .2, tall) + aside*(1 - s), el = limb + .012 + rise*(1 - s), s0 = [sin(el)*sin(az), sin(el)*cos(az), -cos(el)], k = s * 1.95, axis = norm([s0[1]*.75, -s0[0]*.35 + .82, 0.12]);
  cam = {eye, R, U, F, VP, lens: [T*asp, T, sx, sy], sun: view.light ? norm([0,1,2].map(i => mix(view.noon[0][i], view.noon[1][i], s))) : norm(app(rot(axis, k), s0)), s};
  if (!start) travel?.camera(cam, asp, tall);
}
function setCam(u) {
  gl.uniform3fv(u.uEye, cam.eye); gl.uniform3fv(u.uSun, cam.sun); if (u.uM) gl.uniformMatrix3fv(u.uM, false, M); if (u.uVP) gl.uniformMatrix4fv(u.uVP, false, cam.VP);
  if (u.uView) gl.uniform2f(u.uView, W, H);
  if (u.uR) { gl.uniform3fv(u.uR, cam.R); gl.uniform3fv(u.uU, cam.U); gl.uniform3fv(u.uF, cam.F); gl.uniform4fv(u.uLens, cam.lens); }
}
const use = q => { gl.useProgram(q.p); if (q.u.uEye || q.u.uR || q.u.uVP) setCam(q.u); paint(q.u); return q.u; };

function draw() {
  resize(); camera(); swing(); realm?.prepare(time);
  const cl = rot([.1, .99, 0], time * .0035);
  gl.bindFramebuffer(gl.FRAMEBUFFER, ms.f); gl.viewport(0, 0, W, H); gl.depthMask(true); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
  gl.disable(gl.BLEND); let u;
  if (realm) { // sky first, since most of what follows is see-through
    gl.disable(gl.DEPTH_TEST); u = use(P.sky); unit(0, gl.TEXTURE_CUBE_MAP, texN || texD, u.tN); heavens(u.uTurn); gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3); realm.draw(time);
  } else {
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.frontFace(gl.CCW); tiles();
  u = use(skin); cubes(u); if (u.uSeed) gl.uniform3fv(u.uSeed, seedVec); if (u.uT) { gl.uniform1f(u.uT, time); gl.uniform1f(u.uFlash, calm.matches ? 0 : 1); } gl.uniformMatrix3fv(u.uCl, false, cl); terrain(u);
  gl.disable(gl.CULL_FACE); form.solid?.(time);
  // the sky only where nothing stands in front of it
  gl.depthMask(false); u = use(P.sky); unit(0, gl.TEXTURE_CUBE_MAP, texN || texD, u.tN); heavens(u.uTurn); gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3); phenomenon();
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); form.glow?.(time);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.CULL_FACE);
  u = use(P.cloud); cubes(u); gl.uniformMatrix3fv(u.uCl, false, cl); gl.bindVertexArray(shell.vao);
  const N = world.clouds[small ? 1 : 0]; for (let i = 0; i < N; i++) { const k = i/max(N - 1, 1); gl.uniform1f(u.uShell, 1.017 + k*.014); gl.uniform1f(u.uK, k); gl.drawElements(gl.TRIANGLES, shell.n, gl.UNSIGNED_INT, 0); }
  gl.blendFunc(gl.ONE, gl.SRC_ALPHA); u = use(P.haze); unit(0, gl.TEXTURE_CUBE_MAP, texA, u.tA); terrain(u);
  gl.disable(gl.CULL_FACE); use(P.air); gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); form.over?.(time);
  garnish(); }
  arcs?.draw(time);
  travel?.draw(cam, time);
  gl.bindVertexArray(empty); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, ms.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, scene.f); gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  // bloom, not by day: there everything is bright
  if (!view.light) { u = use(P.down); let src = scene;
  bloom.forEach((b, i) => { gl.bindFramebuffer(gl.FRAMEBUFFER, b.f); gl.viewport(0, 0, b.w, b.h); unit(0, gl.TEXTURE_2D, src.t, u.t); gl.uniform2f(u.px, 1/src.w, 1/src.h); gl.uniform1f(u.uFirst, i ? 0 : 1); gl.drawArrays(gl.TRIANGLES, 0, 3); src = b; });
  u = use(P.up); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  for (let i = bloom.length - 1; i > 0; i--) { const a = bloom[i], b = bloom[i-1]; gl.bindFramebuffer(gl.FRAMEBUFFER, b.f); gl.viewport(0, 0, b.w, b.h); unit(0, gl.TEXTURE_2D, a.t, u.t); gl.uniform2f(u.px, 1/a.w, 1/a.h); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  } gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
  u = use(P.post); unit(0, gl.TEXTURE_2D, scene.t, u.t); unit(1, gl.TEXTURE_2D, bloom[0].t, u.b); gl.uniform1f(u.uFade, view.light ? 1 : fade); gl.uniform1f(u.uExp, mix(...view.exposure, cam.s)); gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/* ---------- places on the screen ---------- */
let pointer = null, dragged = false;
function screen(p, r) { // a direction seen from the camera, r from the centre, as a share of the view
  const q = [p[0]*r, p[1]*r, p[2]*r], V = cam.VP, w = V[3]*q[0]+V[7]*q[1]+V[11]*q[2]+V[15];
  return [(V[0]*q[0]+V[4]*q[1]+V[8]*q[2]+V[12])/w*.5+.5, .5-(V[1]*q[0]+V[5]*q[1]+V[9]*q[2]+V[13])/w*.5];
}
function into(x, y) { // the other way round: which direction is seen at this point, or the one closest to it
  const [tx, ty, sx, sy] = cam.lens, a = (x*2 - 1 - sx)*tx, b = (1 - y*2 - sy)*ty, v = norm([0,1,2].map(i => cam.F[i] + cam.R[i]*a + cam.U[i]*b));
  const k = dot(cam.eye, v), D = k*k - dot(cam.eye, cam.eye) + 1, t = -k - sqrt(max(D, 0)); return norm(cam.eye.map((e, i) => e + v[i]*t));
}
function hidden(p) { // beyond the horizon, or behind the camera; what floats high above the ground is seen further
  const e = cam.eye[2]; if (dot([p[0], p[1], p[2] - e], cam.F) < .04) return true;
  return p[2]*e < 1.03 && Math.hypot(p[0], p[1]) < (e - p[2])/sqrt(e*e - 1)*1.02;
}
const base = c => form.foot?.(c) ?? c.foot; // how high above the sea a place starts; pieces of a broken world move
function project(c, foot) {
  if (realm) return realm.project(c, foot);
  const p = app(M, c.d);
  const low = base(c); if (hidden(p.map(x => x*(1 + low)))) return null;
  const [x, y] = screen(p, foot ? 1.004 + low : 1.006 + c.top + low - c.foot); return [x*canvas.clientWidth, y*canvas.clientHeight];
}
function at(x, y, only) { // the place under a point: its whole skyline counts, not only the ground
  if (!cam || travel?.away) return null;
  let best = null, score = only ? 26 : mix(42, 22, cam.s);
  for (const c of only ? [only] : places) {
    const a = c.d && project(c, true); if (!a) continue; const b = project(c), l = [b[0]-a[0], b[1]-a[1]], t = clamp(((x-a[0])*l[0] + (y-a[1])*l[1]) / (l[0]*l[0] + l[1]*l[1] || 1), 0, 1);
    const d = Math.hypot(a[0] + l[0]*t - x, a[1] + l[1]*t - y) - (a[2] || 0); if (d < score) { score = d; best = c; }
  }
  return best;
}
const facing = c => realm ? realm.facing(c) : dot(app(M, c.d), norm(cam.eye)); // 1 straight below the visitor, less than 0 on the far side
function face(c, k) { // turn a share k of the way until the place faces the visitor, returns the angle that is left
  if (realm) return realm.face(c, k);
  const goal = norm([0,1,2].map(i => mix(front[i], [0, .06, 1][i], cam.s)));
  if (form.orbit) { // places on a ring only travel round the pole, so that the ring keeps its position
    const n = app(M, pole), flat = v => v.map((x, i) => x - n[i]*dot(v, n)), a = flat(app(M, c.d)), b = flat(goal), turn = Math.atan2(dot(cross(a, b), n), dot(a, b));
    M = mul3(rot(n, turn*k), M); return Math.abs(turn)*(1 - k);
  }
  let m = mul3(turnTo(app(M, c.d), goal), M);
  if (pole) { // then turn around the place until rings and bands lie as they were designed
    const flat = v => norm(v.map((x, i) => x - goal[i]*dot(v, goal))), a = flat(app(m, pole)), b = flat([0,1,2].map(i => mix(world.pole[i], (world.tilt || world.pole)[i], cam.s)));
    m = mul3(rot(goal, Math.atan2(dot(cross(a, b), goal), dot(a, b))), m);
  }
  const r = mul3(m, [0,3,6,1,4,7,2,5,8].map(i => M[i])), angle = Math.acos(clamp((r[0] + r[4] + r[8] - 1)/2, -1, 1));
  M = mul3(rot(norm([r[5]-r[7], r[6]-r[2], r[1]-r[3]]), angle*k), M); return angle*(1 - k);
}

/* ---------- loop ---------- */
let running = !calm.matches, raf = 0, last = 0, spin = [0, 0], slow = [];
const wake = () => { if ((texA || realm) && !raf && !document.hidden) { last = 0; raf = requestAnimationFrame(tick); } };
function tick(now) {
  raf = 0; const dt = last ? min((now - last)/1000, .05) : .016, real = last ? now - last : 0; last = now;
  if (baking < 6) { // one face per frame keeps the page responsive
    bakeFace(texA, texB, baking++, FACE);
    if (baking === 6) { for (const t of [texA, texB]) { gl.bindTexture(gl.TEXTURE_CUBE_MAP, t); gl.generateMipmap(gl.TEXTURE_CUBE_MAP); } ready = true; if (!running) fade = 1; }
    raf = requestAnimationFrame(tick); return;
  }
  fade = min(1, fade + dt*.9);
  if (running) { time += dt; if (!drag && !arcs?.held) { const k = dt*(world.spin ?? .011); M = pole ? mul3(M, rot(pole, k)) : mul3(rot(AXIS, k), M); } }
  if (!drag && (Math.abs(spin[0]) + Math.abs(spin[1]) > 1e-5)) { turn(spin[0], spin[1]); spin = [spin[0]*.94, spin[1]*.94]; }
  look = [mix(look[0], aim[0], .05), mix(look[1], aim[1], .05)];
  const flying = travel?.tick(now), busy = arcs?.step(dt) | realm?.step(dt, running && !drag && !arcs?.held, arcs?.shown, arcs?.why);
  draw(); if (travel?.away) arcs?.hide(); else arcs?.place(); root.classList.add('live');
  if (running && real > 0 && slow.push(real) === 45) { // trade resolution for frame rate
    const ms = slow.sort((a, b) => a - b)[22]; slow = [];
    if (ms > 24 && scale > .45) scale *= .82; }
  if (running || flying || busy || fade < 1 || drag || Math.abs(spin[0]) + Math.abs(spin[1]) > 1e-5) raf = requestAnimationFrame(tick);
}
const turn = (x, y) => { if (realm) realm.turn(x, y); else M = mul3(rot([0, 1, 0], x), mul3(rot([1, 0, 0], y), M)); };

/* ---------- input ---------- */
let drag = null;
// what forms/*.js get to work with
const kit = {gl, canvas, small, calm, HEAD, NOISE, SLOPE, CAM, LIT, GROUND, NOON, AIR, program, buffer, copies, apart, unit, use, cubes, random, heightAt, norm, dot, mix, FSQ, attrib, target, empty, order, cross, clamp, rot, mul3, app, back, turned: d => app(M, d), get stage() { return stage; }, get world() { return world; }, get light() { return view.light; }, get cam() { return cam; }, get size() { return [W, H]; }};
// the flight to the moon and the Impressum there, see moon.js; null leaves the plain link
const travel = window.MOON?.({gl, canvas, calm, small, HEAD, NOISE, FACEDIR, FSQ, CAM, NOON, program, cubemap, unit, use, mesh, empty, wake});
// what the choice of a place needs to know, always as it is right now
const stage = {first, tour, places, facing, face, foot: base, get moves() { return !!form?.foot; }, front: [.6, .69, .2], get cam() { return cam; }, get world() { return world; }, get view() { return view; }, get links() { return form?.links; }, get texA() { return texA; }, get running() { return running; }, get drag() { return drag; }, get pointer() { return drag ? null : pointer; }, get away() { return !!travel?.away; }};
const arcs = window.ARCS?.({gl, canvas, calm, stage, HEAD, CAM, NOON, program, attrib, unit, use, project, at, wake});
canvas.addEventListener('pointerdown', e => {
  if (drag) { dragged = true; return; } // a second finger: whatever this becomes, it is no tap
  if (e.button) return;
  drag = [e.clientX, e.clientY, e.pointerId]; dragged = false; spin = [0, 0]; canvas.setPointerCapture(e.pointerId); wake();
});
canvas.addEventListener('pointermove', e => {
  if (drag && e.pointerId !== drag[2]) return;
  pointer = e.pointerType === 'mouse' ? [e.clientX, e.clientY] : null; // a finger points at nothing until it taps
  if (drag) { const k = mix(.0011, .0042, cam ? cam.s : 0), x = (e.clientX - drag[0])*k, y = (e.clientY - drag[1])*k; if (Math.abs(x) + Math.abs(y) > k*(pointer ? 3 : 9)) dragged = true; if (dragged) { turn(x, y); spin = [x, y]; drag = [e.clientX, e.clientY, e.pointerId]; } }
  wake();
});
const drop = e => { if (!drag || e.pointerId !== drag[2]) return;
  const quick = !dragged && e.type === 'pointerup'; drag = null; dragged = false; if (e.type === 'pointercancel') spin = [0, 0];
  if (quick && ready && !travel?.away) { camera(); swing(); // a quick tap ends before the next frame, so look at the planet as it is now
    if (e.pointerType === 'mouse') arcs?.click(e.clientX, e.clientY, e); else arcs?.tap(e.clientX, e.clientY); }
  wake(); };
canvas.addEventListener('pointerup', drop); canvas.addEventListener('pointercancel', drop);
canvas.addEventListener('pointerleave', () => { pointer = null; wake(); });
addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !calm.matches) aim = [e.clientX/innerWidth*2 - 1, 1 - e.clientY/innerHeight*2]; }, {passive: true});
const onScroll = () => { scroll = scrollY / (innerHeight * .95); wake(); };
addEventListener('scroll', onScroll, {passive: true}); addEventListener('resize', () => { onScroll(); if (cam) { resize(); compose(); } wake(); });
document.addEventListener('visibilitychange', () => { slow = []; if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else wake(); });
const guide = document.getElementById('guide'); // what the planet is and its buttons: nothing to say without one
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); cancelAnimationFrame(raf); raf = 1; arcs?.hide(); root.classList.remove('live'); guide.hidden = true; });
canvas.addEventListener('webglcontextrestored', () => location.reload());

document.addEventListener('theme', () => { if (view) { tune(); arcs?.tint(); wake(); } });
const pause = document.getElementById('pause'), other = document.getElementById('other');
const showPause = () => { pause.textContent = running ? 'Pause' : 'Play'; };
pause.addEventListener('click', () => { running = !running; showPause(); wake(); });
// every kind of world comes up once before any returns, and never twice in a row
let bag = [], lastSky = null; // the same phenomenon does not return directly either
const another = () => {
  lastSky = sky || lastSky;
  if (!bag.length) { bag = [...WORLDS]; for (let i = bag.length - 1; i > 0; i--) { const j = floor(Math.random()*(i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; } if (bag.at(-1) === world) bag.unshift(bag.pop()); }
  let next = bag.pop(); if (next === world) next = bag.pop() || WORLDS[1];
  for (;;) { const s = 1 + floor(Math.random()*999998); if (WORLDS.of(s) !== next) continue; const k = SKIES.of(s, next); if (k && k === lastSky) continue; lastSky = k || lastSky; return s; }
};
other.addEventListener('click', () => { const s = another(); arcs?.keep(null); document.dispatchEvent(new CustomEvent('planet:keep', {detail: {name: null}})); start(s); try { const u = new URL(location.href); u.searchParams.delete('type'); u.searchParams.delete('sky'); u.searchParams.set('seed', s); history.replaceState(null, '', u); } catch {} });
calm.addEventListener('change', () => { running = !calm.matches; showPause(); wake(); });
guide.hidden = false; showPause(); onScroll();
window.PLANET = {ask: (name, how) => !!arcs?.ask(name, how), keep: (name, how) => !!arcs?.keep(name, how), get seed() { return seed; }, get missing() { return ready ? places.filter(p => !p.d).map(p => p.name) : null; }};
// text paints first, the planet follows
requestAnimationFrame(() => setTimeout(() => { try { start(seed, world); } catch (e) { guide.hidden = true; throw e; } }, 30));
})();
