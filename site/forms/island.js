// The form "island": every place is an island risen from the sea. The more it is used the larger it is, with a mountain in
// the middle; small ones are atolls and sandbanks. Beaches, reefs, waves and sun glint are drawn by the shader of the ground.
(window.FORMS ||= {}).island = kit => {
'use strict';
const {gl, small, HEAD, NOISE, CAM, LIT, AIR, program, copies, use, cubes, norm} = kit;

/* ---------- ground: runs once, while the planet is baked ---------- */
// returns height, distance to the nearest beach (.5 = on it, less = on land), how much grows there
const ground = `
const float SHORE=.08;
vec3 ground(vec3 d,vec2 f){
 vec3 w=warp(d*17.+uSeed,3),v=warp(d*70.+uSeed.yzx,3);
 float h=-.3+.2*fbm(d*3.+uSeed.zxy,4),beach=9.,green=0.;
 for(int i=0;i<8;i++){Place p;if(!place(d,i,p))break;
  float R=p.reach,big=smoothstep(.1,.45,p.size)*float(p.named);vec3 o=(d-p.d)/R+w*1.15+v*.4;float r=length(o),s,up=0.;
  if(r>3.)continue;
  vec3 side=normalize(cross(p.d,vec3(.3,1.,.2))),turn=side*cos(p.luck*6.3)+cross(p.d,side)*sin(p.luck*6.3);
  if(big>0.||p.luck<.45){ // an island: beach, then hills, then ridges up to the summit
   s=r-1.;float in1=max(1.-r,0.),g=ridge(o*1.15+p.luck*50.,6);
   up=R*6.6*(.42+.58*p.size)*(pow(in1,1.7)*(.25+1.4*g)+.5*in1*in1*in1+.05*in1);green=max(green,smoothstep(.08,.3,in1));
  }else if(p.luck<.8){float gap=vn(normalize(o)*1.9+p.luck*90.);s=abs(r-.78)-.17*smoothstep(.3,.5,gap);up=.013*smoothstep(0.,-.1,s);green=max(green,smoothstep(-.03,-.1,s)*.8);} // an atoll
  else{s=max(r-.95,.8-length(o-turn*.62));up=.008*smoothstep(0.,-.12,s);} // a sandbank
  float at=s*R;beach=min(beach,at);
  float floorOf=-.004-.16*smoothstep(0.,.017,at)-.4*smoothstep(.01,.05,at);
  h=max(h,at<0.?.003+min(-at*1.6,.012)+up:floorOf);}
 h=h>0.?h/(1.+h*1.15):h; // the highest summits come closer to each other, none is cut off
 return vec3(SEA+min(h,.495),clamp(.5+beach/SHORE,0.,1.),green);}`;

/* ---------- surface ---------- */
const surface = NOISE + `
const float SHORE=.08;
// waves: sum of moving ridges, xyz is the slope, w what is too fine to see and only blurs the glint
vec4 waves(vec3 D,float px,float rough){vec3 g=vec3(0);float lost=0.,f=70.,a=.05;
 for(int i=0;i<11;i++){float n=float(i);vec3 k=normalize(vec3(sin(n*2.4+1.),cos(n*1.7),sin(n*3.9+2.)));float keep=1.-smoothstep(.25,1.1,px*f*.5);
  g+=k*cos(dot(D,k)*f+uT*(.5+.045*sqrt(f)*2.)+rough*5.+n*1.9)*a*keep;lost+=a*a*(1.-keep)*.5;f*=1.42;a*=.97;}
 return vec4(g,lost);}
void main(){vec3 D=normalize(d);vec4 a=texture(tA,D),b=texture(tB,D);float px=length(fwidth(D)),off=(b.b-.5)*SHORE;
 vec3 N0=normalize(uM*D),V=normalize(uEye-w),S=uSun*uM;float h=a.a-SEA,mu=dot(N0,uSun),up=high(D,0.),f=b.a-.5;
 float aa=max(fwidth(off),.0002),sea=smoothstep(-aa,aa,off);
 float cs=texture(tB,uCl*normalize(D+S*.02)).g,shade=(1.-.6*smoothstep(.3,.8,cs))*(mu>-.1?lit(D,up,S):1.);
 vec3 sun=sunTint(mu)*uSunK,c=vec3(0);float day=smoothstep(-.25,.35,mu);
 vec3 sky=mix(uFill*.13,uFill*.6,day);
 if(sea<1.){ // land
  vec3 N=normalize(uM*normalize(a.rgb*2.-1.));float steep=1.-dot(N,N0),fine=vn(D*900.),grow=b.r*smoothstep(.42,.3,h+f*.25)*smoothstep(.34,.12,steep+f*.2);
  vec3 g=mix(uPal[0]*(.8+.5*fine),mix(uPal[1],mix(uPal[2],uPal[3],fine),smoothstep(.3,.7,b.b*.2+b.a+fine*.2)),smoothstep(.1,.5,grow));
  g=mix(g,mix(uPal[4],uPal[5],smoothstep(.2,.42,h+f*.2))*(.6+.8*b.a),smoothstep(.10,.3,steep+f*.25)*smoothstep(-.004,-.012,off)*(1.-.4*grow));
  float open=hollow(D,up),ml=max(dot(N,normalize(MOON)),0.);
  c=g*(sun*max(dot(N,uSun),0.)*shade+sky*(.35+.65*open)*(.55+.9*ml));
  float night=1.-smoothstep(-.02,.2,mu);vec3 q=D*420.,iq=floor(q),fq=fract(q)-.5;
  c+=uLamp*step(.86,h1(iq+3.))*exp(-dot(fq,fq)*26.)*(1.-smoothstep(.35,1.2,px*420.))*night*smoothstep(-.014,-.006,off)*smoothstep(0.,-.002,off)*3.;
 }
 if(sea>0.){vec4 k=waves(D,px,f);vec3 N=normalize(N0-uM*(k.xyz-D*dot(k.xyz,D))*mix(.35,1.,smoothstep(.0,.03,off)));
  float depth=-min(h,0.),NV=max(dot(N,V),.02),F=.02+.98*pow(1.-NV,5.);
  vec3 body=mix(uSea[1],uSea[0],1.-exp(-depth*15.));body=mix(uPal[0]*.5,body,smoothstep(0.,.035,depth+f*.02));
  float low=dot(reflect(-V,N),N0);vec3 mirror=mix(uFill*1.15,uFill*vec3(.25,.42,.6),smoothstep(0.,.5,low))*mix(.09,1.,day);
  c=body*(sun*(.25+.75*max(dot(N0,uSun),0.))*mix(.6,1.,shade)+sky)*(1.-F)+mirror*F;
  float m=.0035+k.w*1.6;vec3 H=normalize(uSun+V);float e=max(dot(N,H),0.),t=(1.-e*e)/(e*e*m);
  c+=sunTint(mu+.05)*exp(-t)/(m*60.)*.9*shade*(.25+F);
  // breaking waves: lines that run up the beach, a reef further out, and a few whitecaps
  float n=vn(D*260.+vec3(0,uT*.05,0)),n2=vn(D*900.-uT*.12),run=fract(off*210.+uT*.16+n*.8+f),line=smoothstep(.3,.0,run)*smoothstep(.008,.001,off)*smoothstep(.35,.6,n);
  float reef=exp(-sq((off-.012-(n-.5)*.004-f*.006)/.0008))*smoothstep(.5,.7,vn(D*40.+uSeed)),foam=max(max(line*.9,smoothstep(.0022,.0,off+.0012*n2)),reef*.8)*smoothstep(.2,.65,n2+.18);
  foam=max(foam,smoothstep(.80,.92,vn(D*340.+uT*.03)*.6+n2*.4)*.35*step(.02,off));
  foam*=1.-.75*smoothstep(.0005,.0018,px); // from afar only a hint of it
  c=mix(c,vec3(.62,.68,.7)*(sun*max(mu+.1,0.)*shade+sky*1.1),clamp(foam,0.,.92));
  if(sea<1.){c=mix(c*0.+c,c,sea);}
 }
 o=vec4(c,1);}`;

/* ---------- palms ---------- */
const PALM = (() => { // position with the height from 0 to 1, and how much it is leaf
  const out = [], quad = (a, b, c, d) => out.push(...a, ...b, ...c, ...b, ...d, ...c), bend = t => .22*t*t;
  for (let i = 0; i < 3; i++) for (const [x, z] of [[1, 0], [0, 1]]) { const at = (t, k) => { const w = .022*(1.5 - t)*k; return [bend(t) + x*w, t*.8, z*w, 0]; }; quad(at(i/3, -1), at(i/3, 1), at((i+1)/3, -1), at((i+1)/3, 1)); }
  for (let l = 0; l < 7; l++) { const a = l*.9, c = Math.cos(a), s = Math.sin(a), long = .46 + .08*(l % 3);
    const at = (t, k) => { const w = .075*Math.sin(Math.PI*(.12 + .86*t))*k, r = long*t; return [bend(1) + c*r - s*w, .8 + .2*Math.sin(t*2.6) - .34*t*t, s*r + c*w, 1]; };
    for (let i = 0; i < 3; i++) quad(at(i/3, -1), at(i/3, 1), at((i+1)/3, -1), at((i+1)/3, 1)); }
  return out;
})();
const PALM_V = HEAD + CAM + `layout(location=0) in vec4 aP;layout(location=1) in vec4 iA;layout(location=2) in vec2 iB;uniform samplerCube tA,tB;uniform float uT;out vec3 w,n;out float leaf,luck;
void main(){vec3 D=iA.xyz,x=normalize(cross(vec3(.02,1.,.01),D)),z=cross(D,x);float off=(textureLod(tB,D,0.).b-.5)*.08,h=textureLod(tA,D,1.).a-SEA,c=cos(iB.x),s=sin(iB.x);
 float size=iA.w*step(.0012,-off)*step(off,.0)*step(-off,.011)*smoothstep(2.6,1.8,length(uEye)); // nothing left of those in the water or on a hill
 vec3 p=vec3(aP.x*c-aP.z*s,aP.y,aP.x*s+aP.z*c);p.xz+=.05*aP.y*aP.y*sin(uT*.9+iB.y*20.+D.x*60.);leaf=aP.w;luck=iB.y;
 n=uM*normalize(D+(x*p.x+z*p.z)*1.4*leaf);w=uM*(D*(1.+RELIEF*max(h,0.)-.0003+p.y*size)+(x*p.x+z*p.z)*size);gl_Position=uVP*vec4(w,1);}`;
const PALM_F = HEAD + CAM + LIT + AIR + `in vec3 w,n;in float leaf,luck;out vec4 o;uniform vec3 uFill,uPal[6];uniform float uSunK;
void main(){vec3 N=normalize(n),U=normalize(w),v=w-uEye;float mu=dot(U,uSun),l=length(v);vec3 g=mix(vec3(.16,.11,.07),mix(uPal[2],uPal[1],luck*.7)*1.15,leaf);
 vec3 c=g*(sunTint(mu)*uSunK*(.25+.75*max(dot(N,uSun),0.))+uFill*mix(.13,.6,smoothstep(-.25,.35,mu))*(.4+.6*max(dot(N,normalize(MOON)),0.)));
 vec4 a=air(v/l,l,5);o=vec4(c*a.a+a.rgb,1);}`;
const palm = program(PALM_V, PALM_F); let palms;

function build(places, rnd) {
  const {uRelief} = kit.world.u;
  for (const p of places) p.top = Math.min(.4*uRelief, p.name ? p.reach*3.4*(.42 + .58*p.size)*uRelief + .006 : .004);
  // palms: many are tried, the vertex shader keeps those that stand at a beach
  const rows = [];
  for (const p of places) {
    const x = norm([p.d[2], .001, -p.d[0]]), y = [p.d[1]*x[2] - p.d[2]*x[1], p.d[2]*x[0] - p.d[0]*x[2], p.d[0]*x[1] - p.d[1]*x[0]], n = (small ? 3 : 5) + Math.round(p.reach*(small ? 150 : 380));
    for (let i = 0; i < n; i++) { const a = rnd()*Math.PI*2, r = p.reach*(.45 + .75*rnd()); rows.push(...norm(p.d.map((v, j) => v + r*(x[j]*Math.cos(a) + y[j]*Math.sin(a)))), .0045 + .0045*rnd(), rnd()*6.3, rnd()); }
  }
  palms = copies(PALM, [4], rows, [4, 2]);
}
return {
  sites: {reach: p => p.name ? .014 + .054*p.size**1.2 + .008*p.luck : .0025 + .0145*p.luck**4, gap: p => .066 + .06*p.size, small: named => named + 330, smallGap: .019, cluster: [.93, .13]},
  ground, surface, build,
  solid(time) {
    if (kit.cam.eye[2] > 2.6) return; // too small to see
    const u = use(palm); cubes(u); gl.uniform1f(u.uT, time); gl.bindVertexArray(palms.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, PALM.length/4, palms.n);
  },
  // low routes that clear the summits in between (lod 6 is the ground without its details), with ships of light on them
  links: {
    width: 1.7, beacon: .3,
    path: `vec3 route(vec3 a,vec3 b,float t,float th,float ph){float s=max(sin(th),1e-4);vec3 d=(sin((1.-t)*th)*a+sin(t*th)*b)/s,n=cross(a,b)/s;
 d=normalize(d+n*(sin(t*3.1416)*(ph-.5)*th*.34+sin(t*9.4+ph*20.)*.004));
 return d*(max(mix(ground(a),ground(b),smoothstep(0.,1.,t)),1.+RELIEF*(max(textureLod(tA,d,6.).a,SEA)-SEA)*1.7)+.004+min(th,.6)*mix(.11,.045,uRest)*4.*t*(1.-t));}`,
    look: `vec4 look(vec3 c,float q,float e,float ph,float len,float head,float base,float crowd){
 float line=exp(-e*e*34.),wake=exp(-e*e*4.)*(1.-e*e),dash=.55+.45*smoothstep(-.3,.3,sin(q*len*150.-uT*3.));
 return vec4(c*base*(line*dash*1.15+wake*.22)+mix(c,vec3(1),.4)*head*(line*2.4+wake*.7),clamp(line*.7*dash+wake*.3,0.,.95)*mix(.85,.5+.3*uInk,crowd));}`,
  },
};
};
