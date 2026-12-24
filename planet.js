// A procedural planet in plain WebGL2. No libraries, no textures, no build step.
// 1. bake: height, normals, streets and clouds go into cubemaps once, one face per frame
// 2. draw: sky, planet mesh, towers, roads, cloud shells, then ray-marched atmosphere
// 3. post: bloom and tone mapping
(() => {
'use strict';
const root = document.documentElement, canvas = document.getElementById('planet');
const gl = canvas.getContext('webgl2', {antialias: false, alpha: false, powerPreference: 'high-performance'});
if (!gl) return;
const HDR = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const small = Math.min(innerWidth, innerHeight) < 600;
const FACE = small ? 768 : 1536, GRID = small ? 80 : 160, SEA = .5, RELIEF = .045;
const query = new URLSearchParams(location.search);
let seed = (parseInt(query.get('seed'), 10) || 1862) >>> 0;

/* ---------- shaders ---------- */
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp samplerCube; precision highp sampler2D;
#define SEA ${SEA}
#define RELIEF ${RELIEF}
`;
const NOISE = `
uniform vec3 uSeed;
float hash(ivec3 p){uvec3 q=uvec3(p)*uvec3(1597334673u,3812015801u,2798796415u);uint n=(q.x^q.y^q.z)*1597334673u;n^=n>>15;n*=2246822519u;n^=n>>13;return float(n>>8)/16777215.;}
vec3 hash3(ivec3 p){return vec3(hash(p),hash(p+ivec3(71,13,5)),hash(p+ivec3(7,113,47)));}
float vn(vec3 p){ivec3 i=ivec3(floor(p));vec3 f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
 return mix(mix(mix(hash(i),hash(i+ivec3(1,0,0)),f.x),mix(hash(i+ivec3(0,1,0)),hash(i+ivec3(1,1,0)),f.x),f.y),
 mix(mix(hash(i+ivec3(0,0,1)),hash(i+ivec3(1,0,1)),f.x),mix(hash(i+ivec3(0,1,1)),hash(i+ivec3(1,1,1)),f.x),f.y),f.z);}
const mat3 TW=mat3(.00,.80,.60,-.80,.36,-.48,-.60,-.48,.64);
float fbm(vec3 p,int o){float a=.5,s=0.,n=0.;for(int i=0;i<o;i++){s+=a*vn(p);n+=a;a*=.5;p=TW*p*2.03;}return s/n;}
float ridge(vec3 p,int o){float a=.5,s=0.,n=0.,w=1.;for(int i=0;i<o;i++){float r=1.-abs(vn(p)*2.-1.);r*=r;s+=a*r*w;n+=a;w=clamp(r*1.6,0.,1.);a*=.5;p=TW*p*2.07;}return s/n;}
`;
const FSQ = HEAD + `out vec2 uv;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p;gl_Position=vec4(p*2.-1.,0,1);}`;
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
 float s=max(h,SEA);vec3 n=normalize(d-(t*(max(hx,SEA)-s)+b*(max(hy,SEA)-s))/e*RELIEF*1.7);
 A=vec4(n*.5+.5,h);
 vec3 w=d*2.3+uSeed.yzx;vec3 q=vec3(fbm(w,4),fbm(w+5.2,4),fbm(w+9.7,4));
 vec3 y=vec3(d.x,d.y*1.9,d.z);
 float cl=fbm(y*2.6+q*2.4+uSeed,8)*.72+ridge(y*7.+q*3.,5)*.28;
 float st=max(1.-smoothstep(.015,.075,streets(d*95.)),.65*(1.-smoothstep(.03,.12,streets(d*230.))));
 B=vec4(st,smoothstep(.3,.72,cl),fbm(d*3.1+uSeed.zxy+40.,5),fbm(d*24.,4));
}`;
const DENS = HEAD + FACEDIR + `in vec2 uv;out vec4 o;uniform sampler2D uCity;uniform int uN;
void main(){vec3 d=faceDir(uv*2.-1.);float s=0.;for(int i=0;i<uN;i++){vec4 c=texelFetch(uCity,ivec2(i,0),0);vec3 k=d-c.xyz;float r=dot(k,k),w=c.w;s+=w*exp(-r/(w*w*.0011+.00012))+.055*w*exp(-r/(w*w*.011+.001));}o=vec4(1.-exp(-s*.8));}`;

const CAM = `uniform vec3 uEye,uSun;uniform mat3 uM;uniform mat4 uVP;`;
const LIT = `
vec3 sunTint(float mu){return mix(vec3(1.,.34,.1),vec3(1.,.95,.88),smoothstep(-.02,.32,mu))*smoothstep(-.07,.16,mu);}
const vec3 MOON=vec3(-.42,.52,.74);
`;
const SKYF = HEAD + NOISE + CAM + `in vec2 uv;out vec4 o;uniform vec3 uR,uU,uF;uniform vec4 uLens;
void main(){vec2 q=uv*2.-1.;vec3 v=normalize(uF+uR*(q.x-uLens.z)*uLens.x+uU*(q.y-uLens.w)*uLens.y);
 vec3 c=vec3(.0011,.0022,.0055);
 float band=exp(-pow(dot(v,normalize(vec3(.55,.62,.5)))*3.2,2.));
 float dust=fbm(v*5.+3.,5);c+=band*dust*dust*vec3(.022,.03,.055);
 for(int k=0;k<2;k++){float f=k==0?130.:260.;vec3 p=v*f;ivec3 i=ivec3(floor(p));vec3 h=hash3(i);
  float on=step(k==0?.972:.955-band*.05,hash(i+ivec3(3,91,k)));vec3 r=fract(p)-.25-.5*h;
  c+=on*exp(-dot(r,r)*(k==0?90.:55.))*mix(vec3(1.,.8,.6),vec3(.65,.82,1.),h.x)*pow(h.y,3.)*(k==0?2.2:.7);}
 float m=max(dot(v,uSun),0.);
 c+=vec3(1.,.93,.82)*(smoothstep(.99988,.99994,m)*22.+pow(m,2600.)*.9+pow(m,220.)*.05);
 o=vec4(c,1);}`;

const PLV = HEAD + CAM + `layout(location=0) in vec3 aP;uniform samplerCube tA;uniform float uShell;out vec3 d,w;
void main(){d=normalize(aP);float r=uShell>0.?uShell:1.+RELIEF*(max(textureLod(tA,d,1.).a,SEA)-SEA);w=uM*d*r;gl_Position=uVP*vec4(w,1);}`;
const PLF = HEAD + CAM + LIT + `in vec3 d,w;out vec4 o;uniform samplerCube tA,tB,tD;uniform mat3 uCl;
float h1(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
void main(){vec3 D=normalize(d);vec4 a=texture(tA,D),b=texture(tB,D);float den=texture(tD,D).r;
 vec3 N0=normalize(uM*D),N=normalize(uM*normalize(a.rgb*2.-1.)),V=normalize(uEye-w);
 float h=a.a-SEA,land=smoothstep(-.002,.004,h),mu=dot(N0,uSun),lat=abs(D.y);
 vec3 sea=mix(vec3(.004,.02,.055),vec3(.012,.11,.15),smoothstep(-.12,0.,h));
 vec3 grass=mix(vec3(.17,.135,.07),vec3(.035,.085,.03),smoothstep(.36,.6,b.b));
 vec3 g=mix(vec3(.21,.18,.11),grass,smoothstep(.004,.02,h));
 g=mix(g,vec3(.115,.1,.088),smoothstep(.12,.24,h+(b.a-.5)*.1));
 g=mix(g,vec3(.72,.78,.86),smoothstep(.27,.34,h+(b.a-.5)*.12+smoothstep(.62,.95,lat)*.33));
 g*=.7+.6*b.a;
 float wave=1.-land;N=normalize(mix(N,N0,wave*.9));
 vec3 alb=mix(sea,g,land),sun=sunTint(mu)*2.7;
 float cs=texture(tB,uCl*normalize(D+transpose(uM)*uSun*.02)).g;
 vec3 c=alb*sun*max(dot(N,uSun),0.)*(1.-.62*smoothstep(.3,.8,cs));
 vec3 H=normalize(uSun+V);c+=wave*sun*(pow(max(dot(N,H),0.),140.)*.9+pow(max(dot(N,H),0.),18.)*.05);
 float ml=max(dot(N,normalize(MOON)),0.);
 c+=(alb+.012)*vec3(.13,.29,.5)*(.07+.5*ml*ml)*mix(1.,.45,wave);
 c+=wave*vec3(.05,.12,.22)*pow(max(dot(N0,normalize(normalize(MOON)+V)),0.),40.)*.16;
 float night=1.-smoothstep(-.12,.12,mu),px=length(fwidth(D))*300.;
 vec3 q=D*300.;vec3 iq=floor(q),fq=fract(q)-.5;float sp=step(.72,h1(iq+7.))*exp(-dot(fq,fq)*22.)*(1.-smoothstep(.35,1.1,px));
 float net=b.r*den*(.35+.65*smoothstep(.05,.6,den));
 vec3 am=mix(vec3(1.,.42,.11),vec3(1.,.74,.42),den);
 c+=land*night*am*(net*1.15+den*den*den*.22+sp*den*2.4+den*.015);
 o=vec4(c,1);}`;
const CLF = HEAD + CAM + LIT + `in vec3 d,w;out vec4 o;uniform samplerCube tB,tD;uniform mat3 uCl;uniform float uK;
void main(){vec3 D=normalize(d),N=normalize(uM*D);float c=texture(tB,uCl*D).g,f=texture(tB,uCl*D*1.).a;
 float th=.38+uK*.4;float al=smoothstep(th,th+.3,c+(f-.5)*.22);if(al<.01)discard;
 vec3 S=transpose(uM)*uSun,M=transpose(uM)*normalize(MOON);
 float sh=c-texture(tB,uCl*normalize(D+S*.011)).g,ms=c-texture(tB,uCl*normalize(D+M*.012)).g;
 float mu=dot(N,uSun),den=texture(tD,D).r,V=dot(N,normalize(uEye-w));
 vec3 col=sunTint(mu)*(.75+1.5*clamp(sh*3.+.3,0.,1.))*max(mu+.12,0.)*.82;
 col+=vec3(.034,.082,.135)*(.16+uK*.5+1.5*clamp(ms*2.6+.12,0.,1.));
 col+=vec3(1.,.5,.18)*den*(1.-uK)*.16*(1.-smoothstep(-.12,.1,mu));
 o=vec4(col,al*.42*smoothstep(.02,.3,V));}`;

const TWV = HEAD + CAM + `layout(location=0) in vec3 aP;layout(location=1) in vec3 aN;layout(location=2) in vec4 iP;layout(location=3) in vec4 iS;
uniform samplerCube tA;out vec3 n,w,l,sz;out float id;
void main(){vec3 D=normalize(iP.xyz);vec3 t=normalize(cross(vec3(.02,1,.01),D)),b=cross(D,t);float s=sin(iS.w),c=cos(iS.w);vec3 T=t*c+b*s,B=b*c-t*s;
 float r=1.+RELIEF*(max(textureLod(tA,D,1.).a,SEA)-SEA);
 vec3 p=D*(r-.002)+T*aP.x*iS.x+B*aP.z*iS.y+D*aP.y*(iS.z+.002);
 n=uM*(T*aN.x+B*aN.z+D*aN.y);w=uM*p;l=vec3(abs(aN.x)>.5?aP.z*iS.y:aP.x*iS.x,aP.y*iS.z,aN.y);sz=iS.xyz;id=iP.w;gl_Position=uVP*vec4(w,1);}`;
const TWF = HEAD + CAM + LIT + `in vec3 n,w,l,sz;in float id;out vec4 o;uniform float uOver;
float h1(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
void main(){vec3 N=normalize(n),U=normalize(w),V=normalize(uEye-w);float mu=dot(U,uSun);
 vec3 al=vec3(.05,.062,.08);vec3 c=al*sunTint(mu)*3.*max(dot(N,uSun),0.);
 float ml=max(dot(N,normalize(MOON)),0.);c+=al*vec3(.3,.55,1.)*(.12+.75*ml);
 float rim=pow(1.-max(dot(N,V),0.),3.);c+=vec3(.05,.14,.28)*rim*.35*smoothstep(-.5,.05,mu);
 float night=1.-smoothstep(-.1,.14,mu);
 if(l.z<.5){vec2 g=vec2(l.x/.00115,l.y/.00135);vec2 i=floor(g),f=fract(g);vec2 fw=fwidth(g);float aa=clamp(1.25-1.1*max(fw.x,fw.y),0.,1.);
  float on=step(.58,h1(i+id*91.7));float box=smoothstep(.12,.25,f.x)*smoothstep(.88,.75,f.x)*smoothstep(.15,.3,f.y)*smoothstep(.85,.7,f.y);
  float win=mix(.07,on*box,aa);if(uOver>.5)win*=.75;
  c+=win*mix(vec3(1.,.55,.2),vec3(.75,.88,1.),step(.8,h1(vec2(id,i.y))))*1.15*(night*.95+.05);
  c+=vec3(1.,.5,.17)*exp(-l.y/.0035)*.5*night;}
 float a=1.;if(uOver>.5){float f=1.-max(dot(U,V),0.);a=max(smoothstep(1.016,1.032,length(w)),smoothstep(.62,.86,f));c=mix(c,vec3(.02,.09,.2),.42*smoothstep(.45,1.,f));}
 o=vec4(c,a);}`;

const RDV = HEAD + CAM + `layout(location=0) in vec2 aP;layout(location=1) in vec4 iA;layout(location=2) in vec4 iB;uniform samplerCube tA;uniform vec2 uRes;uniform float uW;
out float t,e,len,ph;out vec3 w;
vec3 at(float t){vec3 a=iA.xyz,b=iB.xyz;vec3 s=normalize(cross(a,b));vec3 d=normalize(mix(a,b,t)+s*sin(t*3.1416)*iB.w*.12+s*sin(t*12.6)*iB.w*.015);
 return uM*d*(1.0012+RELIEF*(max(textureLod(tA,d,1.).a,SEA)-SEA));}
void main(){t=aP.x;e=aP.y;ph=iA.w;len=length(iA.xyz-iB.xyz);w=at(t);vec4 p=uVP*vec4(w,1),q=uVP*vec4(at(t+.02),1);
 vec2 k=normalize((q.xy/q.w-p.xy/p.w)*uRes+1e-5);p.xy+=vec2(-k.y,k.x)/uRes*2.*e*uW*p.w;p.z-=.0006*p.w;gl_Position=p;}`;
const RDF = HEAD + CAM + `in float t,e,len,ph;in vec3 w;out vec4 o;uniform float uT;
void main(){vec3 U=normalize(w);float night=1.-smoothstep(-.1,.1,dot(U,uSun)),face=smoothstep(.0,.25,dot(U,normalize(uEye-w)));
 float x=exp(-e*e*5.);float s=fract(t*len*9.-uT*.11*(ph>.5?1.:-1.)+ph*7.);float pulse=exp(-pow((s-.5)*len*9.*3.2,2.)*2.2/(len*len*12.+.2));
 o=vec4((vec3(1.,.47,.14)*.42+vec3(1.,.83,.6)*pulse*1.5)*x*night*face,0);}`;

const ATF = HEAD + CAM + `in vec2 uv;out vec4 o;uniform vec3 uR,uU,uF;uniform vec4 uLens;
const float RA=1.13,Hr=.0125;const vec3 TAU=vec3(.026,.07,.15),SC=vec3(.022,.095,.33);
void main(){vec2 q=uv*2.-1.;vec3 v=normalize(uF+uR*(q.x-uLens.z)*uLens.x+uU*(q.y-uLens.w)*uLens.y);
 float b=dot(uEye,v),cc=dot(uEye,uEye),D=b*b-cc+RA*RA;if(D<0.){o=vec4(0,0,0,1);return;}
 D=sqrt(D);float t0=max(-b-D,0.),t1=-b+D,G=b*b-cc+1.;if(G>0.&&b<0.)t1=min(t1,-b-sqrt(G));
 const int N=18;float ds=(t1-t0)/float(N);vec3 sum=vec3(0),mie=vec3(0),glow=vec3(0);float od=0.;
 float j=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))));
 for(int i=0;i<N;i++){vec3 p=uEye+v*(t0+(float(i)+j)*ds);float r=length(p),mu=dot(p,uSun)/r,rho=exp(-max(r-1.,0.)/Hr);
  float sh=mu>0.?1.:smoothstep(.985,1.03,length(p-uSun*dot(p,uSun)));
  od+=rho*ds/Hr;vec3 T=exp(-TAU*(rho/(max(mu,-.02)+.09)+od));
  sum+=rho*T*sh;mie+=exp(-max(r-1.,0.)/.006)*T*sh;glow+=rho*exp(-TAU*od)*(.35+.65*smoothstep(-.9,.1,mu));}
 float m=dot(v,uSun);sum*=SC/Hr*ds*.75*(1.+m*m)*.62;
 float g=.8;mie*=ds/Hr*.0085*(1.-g*g)/pow(1.+g*g-2.*g*m,1.5);
 glow*=ds/Hr*vec3(.0016,.0125,.036);
 o=vec4(sum+mie+glow,exp(-od*.075));}`;

const DOWN = HEAD + `in vec2 uv;out vec4 o;uniform sampler2D t;uniform vec2 px;uniform float uFirst;
void main(){vec3 c=vec3(0);for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){vec3 s=texture(t,uv+vec2(x,y)*px*1.2).rgb;if(uFirst>.5){s=min(s,vec3(12));float l=max(s.r,max(s.g,s.b));s*=smoothstep(.25,1.1,l);}c+=s*(x==0?2.:1.)*(y==0?2.:1.);}o=vec4(c/16.,1);}`;
const UP = HEAD + `in vec2 uv;out vec4 o;uniform sampler2D t;uniform vec2 px;
void main(){vec3 c=vec3(0);for(int y=-1;y<2;y++)for(int x=-1;x<2;x++)c+=texture(t,uv+vec2(x,y)*px).rgb*(x==0?2.:1.)*(y==0?2.:1.);o=vec4(c/16.,1);}`;
const POST = HEAD + `in vec2 uv;out vec4 o;uniform sampler2D t,b;uniform float uFade,uExp;
void main(){vec3 c=texture(t,uv).rgb+texture(b,uv).rgb*.34;c*=uFade*uExp;c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);c=pow(clamp(c,0.,1.),vec3(1./2.2));
 float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);o=vec4(c+(n-.5)/200.,1);}`;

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
  P = {bake: program(FSQ, BAKE), dens: program(FSQ, DENS), sky: program(FSQ, SKYF), planet: program(PLV, PLF), cloud: program(PLV, CLF),
    tower: program(TWV, TWF), road: program(RDV, RDF), air: program(FSQ, ATF), down: program(FSQ, DOWN), up: program(FSQ, UP), post: program(FSQ, POST)};
} catch (e) { console.error('Planet shaders failed, showing the still background.', e); return; }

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
const box = (() => { // open-bottomed box, position and normal
  const o = [], face = (n, a, b, c, d) => [a, b, c, a, c, d].forEach(p => o.push(...p, ...n)), h = .5;
  face([1,0,0], [h,0,h], [h,0,-h], [h,1,-h], [h,1,h]); face([-1,0,0], [-h,0,-h], [-h,0,h], [-h,1,h], [-h,1,-h]);
  face([0,0,1], [-h,0,h], [h,0,h], [h,1,h], [-h,1,h]); face([0,0,-1], [h,0,-h], [-h,0,-h], [-h,1,-h], [h,1,-h]);
  face([0,1,0], [-h,1,h], [h,1,h], [h,1,-h], [-h,1,-h]); return buffer(new Float32Array(o));
})();
const SEG = 14, strip = buffer(new Float32Array(Array.from({length: (SEG+1)*2}, (_, i) => [(i >> 1)/SEG, i % 2 ? 1 : -1]).flat()));

/* ---------- world ---------- */
let texA, texB, texD, towers, roads, cities = [], heights, M = [1,0,0,0,1,0,0,0,1], ready = false, baking = 0, fade = 0;
const HN = 96, bakeFBO = gl.createFramebuffer(), seedVec = [0, 0, 0];

function bakeFace(a, b, face, size) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, bakeFBO);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, a, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, b, 0);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  gl.viewport(0, 0, size, size); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
  gl.useProgram(P.bake.p); gl.uniform3fv(P.bake.u.uSeed, seedVec); gl.uniform1i(P.bake.u.uFace, face);
  gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
}
function heightAt([x, y, z]) {
  const X = Math.abs(x), Y = Math.abs(y), Z = Math.abs(z); let f, u, v, m;
  if (X >= Y && X >= Z) { m = X; f = x > 0 ? 0 : 1; u = x > 0 ? -z : z; v = -y; }
  else if (Y >= Z) { m = Y; f = y > 0 ? 2 : 3; u = x; v = y > 0 ? z : -z; }
  else { m = Z; f = z > 0 ? 4 : 5; u = z > 0 ? x : -x; v = -y; }
  const px = clamp(floor((u/m*.5+.5)*HN), 0, HN-1), py = clamp(floor((v/m*.5+.5)*HN), 0, HN-1);
  return heights[f][(py*HN + px)*4 + 3] / 255 - SEA;
}
function family(name) {
  const f = /^(kafka|k8s|vault|github|git|agent|a2a|claude|task)/.exec(name)?.[0];
  if (/^(a2a|claude|task)/.test(name) || name === 'dark-factory' || name === 'attention-controller') return 'agent';
  if (/^(games|driftline|echo-sky-run|snake|pacman|tetrics|breakout|space-invaders|minesweeper|sudoku)$/.test(name)) return 'games';
  return f || '';
}
function populate() {
  const rnd = random(seed), repos = window.REPOS || [], anchors = {}; cities = [];
  const ball = () => { const z = rnd()*2 - 1, a = rnd()*2*PI, r = sqrt(1 - z*z); return [r*cos(a), z*.86, r*sin(a)]; };
  const near = (c, r) => { const b = ball(); return [c[0]+b[0]*r, c[1]+b[1]*r, c[2]+b[2]*r]; };
  const free = (d, gap) => { const h = heightAt(d); return h > .008 && h < .11 && cities.every(c => dot(c.d, d) < cos(gap)); };
  const place = (from, gap) => { for (let i = 0; i < 260; i++) { const d = norm(from(i)); if (free(d, gap * (i > 180 ? .6 : 1))) return d; } return null; };
  // named cities share one part of the world, sized to their number
  let home0 = [0, 0, 1], most = -1;
  for (let i = 0; i < 60; i++) { const c = ball(); let n = 0; for (let k = 0; k < 40; k++) { const h = heightAt(norm(near(c, .6))); if (h > .008 && h < .11) n++; } if (n > most) { most = n; home0 = c; } }
  const reach = sqrt(repos.length / 44) * .62;
  for (const [name, lang] of repos) {
    const f = family(name), home = anchors[f];
    const d = f && home ? place(i => near(home, .16 + i*.0025), .07) : place(i => near(home0, reach + i*.003), .09);
    if (!d) continue;
    if (f && !home) anchors[f] = d;
    cities.push({d, name, lang, w: .72 + rnd()*.5});
  }
  const towns = max(460, repos.length + 220);
  for (let i = cities.length; i < towns; i++) {
    const near1 = cities.length && rnd() < .5 ? cities[floor(rnd()*cities.length)].d : null;
    const d = place(near1 ? () => near(near1, .3) : ball, .04); if (d) cities.push({d, w: rnd() < .22 ? .55 + rnd()*.4 : .2 + rnd()*.28});
  }
  // light density map
  const data = new Float32Array(cities.length * 4); cities.forEach((c, i) => data.set([...c.d, c.w], i*4));
  const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, cities.length, 1, 0, gl.RGBA, gl.FLOAT, data);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
  if (texD) gl.deleteTexture(texD); texD = cubemap(256, false);
  gl.bindFramebuffer(gl.FRAMEBUFFER, bakeFBO); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_CUBE_MAP_POSITIVE_X, null, 0);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0]); gl.viewport(0, 0, 256, 256); gl.useProgram(P.dens.p); gl.bindVertexArray(empty);
  unit(0, gl.TEXTURE_2D, t, P.dens.u.uCity); gl.uniform1i(P.dens.u.uN, cities.length);
  for (let f = 0; f < 6; f++) { gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, texD, 0); gl.uniform1i(P.dens.u.uFace, f); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  gl.deleteTexture(t);
  // towers
  const tw = [];
  for (const c of cities) {
    const big = c.w > .5, n = big ? 20 + floor(c.w*rnd()*34) : 3 + floor(rnd()*6), spread = big ? .034 : .013;
    c.top = 0;
    for (let i = 0; i < n; i++) {
      const g = sqrt(-2*Math.log(1 - rnd()*.95)) * spread * .55, a = rnd()*2*PI;
      const e = norm([c.d[2], .001, -c.d[0]]), k = [c.d[1]*e[2]-c.d[2]*e[1], c.d[2]*e[0]-c.d[0]*e[2], c.d[0]*e[1]-c.d[1]*e[0]];
      const d = norm([0,1,2].map(j => c.d[j] + (e[j]*cos(a) + k[j]*sin(a))*g)); if (heightAt(d) < .002) continue;
      const tall = Math.exp(-((g/spread)**2)*2.2), h = big ? .006 + .05*tall*(.2 + rnd()**1.7) : .003 + rnd()*.008;
      const w = .0024 + rnd()*.0026 + h*.045, q = .7 + rnd()*.5, r = rnd()*.4 + c.w*9, id = rnd();
      if (h > .024) { tw.push(...d, id, w, w*q, h*.62, r, ...d, id, w*.72, w*q*.72, h*.86, r, ...d, id, w*.42, w*q*.42, h, r, ...d, .5, w*.06, w*.06, h*1.16, r); }
      else tw.push(...d, id, w, w*q, h, r);
      c.top = max(c.top, h);
    }
  }
  const tb = buffer(new Float32Array(tw)), vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  attrib(box, 0, 3, 6, 0); attrib(box, 1, 3, 6, 3); attrib(tb, 2, 4, 8, 0, 1); attrib(tb, 3, 4, 8, 4, 1); towers = {vao, n: tw.length / 8};
  // roads: every city to its nearest neighbours, over land
  const rd = [], seen = new Set();
  cities.forEach((c, i) => {
    cities.map((o, j) => [dot(c.d, o.d), j]).filter(([, j]) => j !== i).sort((a, b) => b[0] - a[0]).slice(0, c.w > .5 ? 5 : 3).forEach(([k, j]) => {
      const id = min(i, j) + '-' + max(i, j); if (seen.has(id) || k < cos(.42)) return; seen.add(id);
      const o = cities[j]; let wet = 0;
      for (let s = 1; s < 10; s++) if (heightAt(norm([0,1,2].map(a => mix(c.d[a], o.d[a], s/10)))) < 0) wet++;
      if (wet < 3) rd.push(...c.d, rnd(), ...o.d, (rnd() - .5) * Math.acos(min(k, 1)) * 2);
    });
  });
  const rb = buffer(new Float32Array(rd)), rv = gl.createVertexArray(); gl.bindVertexArray(rv);
  attrib(strip, 0, 2); attrib(rb, 1, 4, 8, 0, 1); attrib(rb, 2, 4, 8, 4, 1); roads = {vao: rv, n: rd.length / 8};
  gl.bindVertexArray(null);
}
const AXIS = norm([.86, .5, 0]);
function start(s) {
  seed = s; ready = false; baking = 0; fade = 0; hot = pinned = null; tag.hidden = true;
  const r = random(s ^ 0x5bd1e995); for (let i = 0; i < 3; i++) seedVec[i] = r()*180 + 20;
  const a = cubemap(HN, false), b = cubemap(HN, false); heights = [];
  for (let f = 0; f < 6; f++) { bakeFace(a, b, f, HN); const px = new Uint8Array(HN*HN*4); gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.readPixels(0, 0, HN, HN, gl.RGBA, gl.UNSIGNED_BYTE, px); heights.push(px); }
  gl.deleteTexture(a); gl.deleteTexture(b);
  populate();
  // open on the part of the world that holds the named cities
  const named = cities.filter(c => c.name), mid = norm((named.length ? named : cities).reduce((a, c) => [a[0]+c.d[0], a[1]+c.d[1], a[2]+c.d[2]], [0, 0, 1e-6]));
  const goal = norm([.12, .36, .92]), turnBy = norm([mid[1]*goal[2]-mid[2]*goal[1], mid[2]*goal[0]-mid[0]*goal[2], mid[0]*goal[1]-mid[1]*goal[0]]), base = rot(turnBy, Math.acos(clamp(dot(mid, goal), -1, 1)));
  let best = -1;
  for (let i = 0; i < 36; i++) {
    const m = mul3(rot(goal, i/36*2*PI), base); let v = 0;
    for (const c of cities) { const p = app(m, c.d); if (p[2] > .75 && p[1] > 0 && Math.abs(p[0]) < .5) v += (c.name ? 4 : 1) * (p[0] > 0 ? 1.5 : 1); }
    if (v > best) { best = v; M = m; }
  }
  if (!texA) { texA = cubemap(FACE, true); texB = cubemap(FACE, true); }
  wake();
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
  [[fmt, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]].forEach(([f, at], i) => {
    gl.bindRenderbuffer(gl.RENDERBUFFER, ms.r[i]); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, f, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, ms.r[i]);
  });
}

/* ---------- camera ---------- */
let time = 0, scroll = 0, look = [0, 0], aim = [0, 0], cam;
function camera() {
  const asp = W / H, tall = clamp((1.15 - asp) / .6, 0, 1), s = travel?.zoom(ease(clamp(scroll, 0, 1))) ?? ease(clamp(scroll, 0, 1));
  const d = mix(mix(1.36, 1.46, tall), mix(3.5, 5.2, tall), s), T = Math.tan(mix(.40, .46, tall));
  const limb = Math.asin(1 / d), up = mix(mix(.2, .16, tall), 0, s);
  const pitch = mix(limb - Math.atan(up * T), 0, s) + look[1]*.02*(1 - s), yaw = look[0]*.035*(1 - s);
  const eye = [0, 0, d], sx = mix(0, mix(.42, .1, tall), s), sy = mix(0, mix(0, .1, tall), s);
  const F0 = [0, sin(pitch), -cos(pitch)], R0 = [1, 0, 0];
  const F = norm([0,1,2].map(i => F0[i]*cos(yaw) + R0[i]*sin(yaw))), R = norm([0,1,2].map(i => R0[i]*cos(yaw) - F0[i]*sin(yaw)));
  const U = [R[1]*F[2]-R[2]*F[1], R[2]*F[0]-R[0]*F[2], R[0]*F[1]-R[1]*F[0]];
  const n = .05, f = 9, a = 1/(T*asp), b = 1/T, e = [-dot(R, eye), -dot(U, eye), dot(F, eye)], z = -(f+n)/(f-n), zt = -2*f*n/(f-n), VP = [];
  for (let c = 0; c < 4; c++) { const x = c < 3 ? R[c] : e[0], y = c < 3 ? U[c] : e[1], q = c < 3 ? -F[c] : e[2]; VP.push(a*x - sx*q, b*y - sy*q, z*q + (c === 3 ? zt : 0), -q); }
  // sunrise on the limb first, then the sun swings round to light the whole globe
  const az = mix(.46, .2, tall), el = limb + .012, s0 = [sin(el)*sin(az), sin(el)*cos(az), -cos(el)], k = s * 1.95, axis = norm([s0[1]*.75, -s0[0]*.35 + .82, 0.12]);
  cam = {eye, R, U, F, VP, lens: [T*asp, T, sx, sy], sun: norm(app(rot(axis, k), s0)), s};
  travel?.camera(cam, asp, tall);
}
function setCam(u) {
  gl.uniform3fv(u.uEye, cam.eye); gl.uniform3fv(u.uSun, cam.sun); if (u.uM) gl.uniformMatrix3fv(u.uM, false, M); if (u.uVP) gl.uniformMatrix4fv(u.uVP, false, cam.VP);
  if (u.uR) { gl.uniform3fv(u.uR, cam.R); gl.uniform3fv(u.uU, cam.U); gl.uniform3fv(u.uF, cam.F); gl.uniform4fv(u.uLens, cam.lens); }
}
const use = q => { gl.useProgram(q.p); if (q.u.uEye || q.u.uR) setCam(q.u); return q.u; };

function draw() {
  resize(); camera();
  const cl = rot([.1, .99, 0], time * .0035);
  gl.bindFramebuffer(gl.FRAMEBUFFER, ms.f); gl.viewport(0, 0, W, H); gl.depthMask(true); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
  let u = use(P.sky); gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
  u = use(P.planet); cubes(u); gl.uniform1f(u.uShell, 0); gl.uniformMatrix3fv(u.uCl, false, cl); gl.frontFace(gl.CCW); gl.bindVertexArray(mesh.vao); gl.drawElements(gl.TRIANGLES, mesh.n, gl.UNSIGNED_INT, 0);
  u = use(P.tower); cubes(u); gl.uniform1f(u.uOver, 0); gl.disable(gl.CULL_FACE); gl.bindVertexArray(towers.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, towers.n);
  gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  u = use(P.road); cubes(u); gl.uniform2f(u.uRes, W, H); gl.uniform1f(u.uT, time); gl.uniform1f(u.uW, max(1.1, H / 620) * mix(1, .6, cam.s)); gl.bindVertexArray(roads.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SEG+1)*2, roads.n);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.CULL_FACE);
  u = use(P.cloud); cubes(u); gl.uniformMatrix3fv(u.uCl, false, cl); gl.bindVertexArray(shell.vao);
  const N = small ? 4 : 7; for (let i = 0; i < N; i++) { gl.uniform1f(u.uShell, 1.017 + i/(N-1)*.014); gl.uniform1f(u.uK, i/(N-1)); gl.drawElements(gl.TRIANGLES, shell.n, gl.UNSIGNED_INT, 0); }
  gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST); gl.blendFunc(gl.ONE, gl.SRC_ALPHA);
  use(P.air); gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
  // tower tops stand in front of the air behind them
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  u = use(P.tower); cubes(u); gl.uniform1f(u.uOver, 1); gl.bindVertexArray(towers.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, towers.n);
  travel?.draw(cam, time);
  gl.bindVertexArray(empty); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, ms.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, scene.f); gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  // bloom
  u = use(P.down); let src = scene;
  bloom.forEach((b, i) => { gl.bindFramebuffer(gl.FRAMEBUFFER, b.f); gl.viewport(0, 0, b.w, b.h); unit(0, gl.TEXTURE_2D, src.t, u.t); gl.uniform2f(u.px, 1/src.w, 1/src.h); gl.uniform1f(u.uFirst, i ? 0 : 1); gl.drawArrays(gl.TRIANGLES, 0, 3); src = b; });
  u = use(P.up); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  for (let i = bloom.length - 1; i > 0; i--) { const a = bloom[i], b = bloom[i-1]; gl.bindFramebuffer(gl.FRAMEBUFFER, b.f); gl.viewport(0, 0, b.w, b.h); unit(0, gl.TEXTURE_2D, a.t, u.t); gl.uniform2f(u.px, 1/a.w, 1/a.h); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
  u = use(P.post); unit(0, gl.TEXTURE_2D, scene.t, u.t); unit(1, gl.TEXTURE_2D, bloom[0].t, u.b); gl.uniform1f(u.uFade, fade); gl.uniform1f(u.uExp, mix(1.1, .62, cam.s)); gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/* ---------- city labels ---------- */
const tag = document.getElementById('city'), tagName = tag.querySelector('b'), tagLang = tag.querySelector('span');
let hot = null, pointer = null, pinned = null, dragged = false;
function project(c) {
  const p = app(M, c.d), r = 1.006 + c.top, q = [p[0]*r, p[1]*r, p[2]*r], V = cam.VP, w = V[3]*q[0]+V[7]*q[1]+V[11]*q[2]+V[15];
  if (p[2] * cam.eye[2] < 1.03) return null; // beyond the horizon
  return [((V[0]*q[0]+V[4]*q[1]+V[8]*q[2]+V[12])/w*.5+.5)*canvas.clientWidth, (.5-(V[1]*q[0]+V[5]*q[1]+V[9]*q[2]+V[13])/w*.5)*canvas.clientHeight];
}
function label() {
  const w = canvas.clientWidth, h = canvas.clientHeight, wide = w > 760; let best = null, score = 1e9; hot = null;
  if (travel?.away) { tag.hidden = true; canvas.style.cursor = ''; return; }
  const named = cities.filter(c => c.name);
  if (pointer && !dragged) for (const c of named) { const p = project(c); if (!p) continue; const d = Math.hypot(p[0]-pointer[0], p[1]+10-pointer[1]); if (d < 46 && d < score) { score = d; best = c; hot = c; } }
  if (!best && cam.s < .06) { // otherwise keep one city in the open part of the view labelled
    const open = p => p && p[0] > w*(wide ? .5 : .12) && p[0] < w*(wide ? .84 : .6) && p[1] > h*(wide ? .48 : .43) && p[1] < h*(wide ? .74 : .53);
    if (!pinned || !open(project(pinned))) { pinned = null; for (const c of named) { const p = project(c); if (!open(p)) continue; const d = Math.hypot(p[0]-w*(wide ? .68 : .4), p[1]-h*(wide ? .6 : .48)); if (d < score) { score = d; pinned = c; } } }
    best = pinned;
  }
  canvas.style.cursor = hot ? 'pointer' : 'grab';
  if (!best) { tag.hidden = true; return; }
  const p = project(best); tag.hidden = false;
  if (tag.dataset.name !== best.name) { tag.dataset.name = tagName.textContent = best.name; tagLang.textContent = best.lang; tag.href = 'https://github.com/bborbe/' + encodeURIComponent(best.name); }
  tag.style.transform = `translate(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px)`;
}

/* ---------- loop ---------- */
let running = !calm.matches, raf = 0, last = 0, spin = [0, 0], slow = [];
const wake = () => { if (texA && !raf && !document.hidden) { last = 0; raf = requestAnimationFrame(tick); } };
function tick(now) {
  raf = 0; const dt = last ? min((now - last)/1000, .05) : .016, real = last ? now - last : 0; last = now;
  if (baking < 6) { // one face per frame keeps the page responsive
    bakeFace(texA, texB, baking++, FACE);
    if (baking === 6) { for (const t of [texA, texB]) { gl.bindTexture(gl.TEXTURE_CUBE_MAP, t); gl.generateMipmap(gl.TEXTURE_CUBE_MAP); } ready = true; if (!running) fade = 1; }
    raf = requestAnimationFrame(tick); return;
  }
  fade = min(1, fade + dt*.9);
  if (running) { time += dt; if (!drag) M = mul3(rot(AXIS, dt*.011), M); }
  if (!drag && (Math.abs(spin[0]) + Math.abs(spin[1]) > 1e-5)) { turn(spin[0], spin[1]); spin = [spin[0]*.94, spin[1]*.94]; }
  look = [mix(look[0], aim[0], .05), mix(look[1], aim[1], .05)];
  const flying = travel?.tick(now);
  draw(); label(); root.classList.add('live');
  if (running && real > 0 && slow.push(real) === 45) { // trade resolution for frame rate
    const ms = slow.sort((a, b) => a - b)[22]; slow = [];
    if (ms > 24 && scale > .45) scale *= .82; }
  if (running || flying || fade < 1 || drag || Math.abs(spin[0]) + Math.abs(spin[1]) > 1e-5) raf = requestAnimationFrame(tick);
}
const turn = (x, y) => { M = mul3(rot([0, 1, 0], x), mul3(rot([1, 0, 0], y), M)); };

/* ---------- input ---------- */
let drag = null;
// the flight to the moon and the Impressum there, see moon.js; null leaves the plain link
const travel = window.MOON?.({gl, canvas, calm, small, HEAD, NOISE, FACEDIR, FSQ, CAM, program, cubemap, unit, use, mesh, empty, wake});
canvas.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; dragged = false; spin = [0, 0]; pointer = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); wake(); });
canvas.addEventListener('pointermove', e => {
  pointer = [e.clientX, e.clientY];
  if (drag) { const k = mix(.0011, .0042, cam ? cam.s : 0), x = (e.clientX - drag[0])*k, y = (e.clientY - drag[1])*k; if (Math.abs(x) + Math.abs(y) > k*3) dragged = true; if (dragged) { turn(x, y); spin = [x, y]; drag = pointer; } }
  wake();
});
const drop = e => { if (drag && !dragged && e.type === 'pointerup') { pointer = [e.clientX, e.clientY]; label(); if (hot) tag.click(); } // a quick tap ends before the next frame
  drag = null; dragged = false; if (e.pointerType !== 'mouse') pointer = null; wake(); };
canvas.addEventListener('pointerup', drop); canvas.addEventListener('pointercancel', drop);
canvas.addEventListener('pointerleave', () => { pointer = null; wake(); });
addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !calm.matches) aim = [e.clientX/innerWidth*2 - 1, 1 - e.clientY/innerHeight*2]; }, {passive: true});
const onScroll = () => { scroll = scrollY / (innerHeight * .95); wake(); };
addEventListener('scroll', onScroll, {passive: true}); addEventListener('resize', () => { onScroll(); wake(); });
document.addEventListener('visibilitychange', () => { slow = []; if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else wake(); });
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); cancelAnimationFrame(raf); raf = 1; tag.hidden = true; root.classList.remove('live'); });
canvas.addEventListener('webglcontextrestored', () => location.reload());

const pause = document.getElementById('pause'), other = document.getElementById('other');
const showPause = () => { pause.textContent = running ? 'Pause' : 'Play'; };
pause.addEventListener('click', () => { running = !running; showPause(); wake(); });
other.addEventListener('click', () => { const s = 1 + floor(Math.random()*999998); start(s); try { const u = new URL(location.href); u.searchParams.set('seed', s); history.replaceState(null, '', u); } catch {} });
calm.addEventListener('change', () => { running = !calm.matches; showPause(); wake(); });
document.getElementById('controls').hidden = false; showPause(); onScroll();
// text paints first, the planet follows
requestAnimationFrame(() => setTimeout(() => { start(seed); }, 30));
})();
