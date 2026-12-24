// The form "mushroom": a jungle of glowing mushrooms between pools of acid. Every place is a mushroom with its young around
// it. The more it is used, the higher it stands and the brighter its gills shine; spores drift around the great ones.
(window.FORMS ||= {}).mushroom = kit => {
'use strict';
const {gl, small, HEAD, NOISE, SLOPE, CAM, LIT, AIR, program, copies, use, cubes, heightAt, norm} = kit, {sin, cos, sqrt, PI} = Math;
const tall = p => p.name ? .022 + .012*p.luck + .085*p.size**1.7 : .012 + .012*p.luck;

/* ---------- ground: hills of moss, pools, and threads that spread from every mushroom ---------- */
// returns height, how bright the threads shine, and how much light the caps throw on the ground
const ground = `
vec3 ground(vec3 d,vec2 f){
 vec3 w=warp(d*4.+uSeed,4),v=warp(d*26.+uSeed.zxy,3);float land=fbm(d*4.6+w*1.5+uSeed.yzx,6)-.47;
 float lump=1.-abs(vn(d*34.+v*2.)*2.-1.),h=land*1.1+smoothstep(0.,.08,land)*(.03+.05*lump*lump+.05*(fbm(d*60.+uSeed,3)-.4)),thread=0.,shine=0.;
 for(int i=0;i<8;i++){Place p;if(!place(d,i,p))break;
  vec3 o=(d-p.d)/p.reach;float r=length(o);if(r>1.4)continue;
  vec3 k=normalize(cross(vec3(.02,1,.01),p.d)),n=cross(p.d,k);float a=atan(dot(o,n),dot(o,k)),big=smoothstep(.1,.8,p.size);
  float root=pow(abs(sin(a*(3.+floor(p.luck*3.))+v.x*7.*r+p.luck*9.)),14.)*exp(-r*3.2)*smoothstep(1.2,.6,r);
  h=max(h,mix(h,.012+.05*big*exp(-r*r*14.)+root*.05*big,smoothstep(.55,.2,r)));
  thread=max(thread,root*(.35+.65*big)*1.3);shine+=exp(-r*r*(p.named?5.:12.))*(.25+.75*big);}
 return vec3(SEA+clamp(h,-.4,.495),clamp(thread,0.,1.),clamp(shine,0.,1.));}`;

/* ---------- surface ---------- */
const surface = NOISE + SLOPE + `
// bubbles that rise, swell and burst: slope, and how bright their skin is
vec4 bubbles(vec3 p,float t){vec3 i=floor(p),f=fract(p);vec4 s=vec4(0);
 for(int z=-1;z<2;z++)for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){vec3 o=vec3(x,y,z),h=vec3(h1(i+o),h1(i+o+7.),h1(i+o+13.));float age=fract(t*(.12+.2*h.x)+h.y),R=.42*h.z*h.z*smoothstep(0.,.8,age)*step(age,.94);
  vec3 r=f-o-.2-.6*h;float k=length(r)/max(R,.01);if(k<1.&&R>.05){s.xyz+=r/R*.9;s.w+=.25+pow(k,5.);}}return s;}
void main(){vec3 D=normalize(d);vec4 a=texture(tA,D),b=texture(tB,D);float px=length(fwidth(D)),h=a.a-SEA,f=b.a-.5;
 vec3 N0=normalize(uM*D),V=normalize(uEye-w),S=uSun*uM;float mu=dot(N0,uSun),up=high(D,0.),aa=max(fwidth(h),.002),pool=smoothstep(aa,-aa,h);
 vec3 sun=sunTint(mu)*uSunK,c=vec3(0);float sh=mu>-.1?lit(D,up,S):1.;
 if(pool<1.){vec4 m=vec4(0);float q=260.,k=.5;for(int i=0;i<3;i++){float keep=1.-smoothstep(.2,.9,px*q);if(keep<=0.)break;m+=(nd(D*q+uSeed)-vec4(0,0,0,.5))*k*keep;q*=2.6;k*=.6;}
  vec3 n=normalize(a.rgb*2.-1.);n=normalize(n-(m.xyz-D*dot(m.xyz,D))*.7);vec3 N=normalize(uM*n);
  float open=hollow(D,up),ml=max(dot(N,normalize(MOON)),0.),steep=1.-dot(n,D);
  vec3 g=mix(uPal[0],uPal[2],smoothstep(-.25,.35,f+m.w*.5));g=mix(g,uPal[3],smoothstep(.02,.16,h+f*.1)*.8);g=mix(g,uPal[4],smoothstep(.12,.0,h+f*.05)*smoothstep(.45,.62,vn(D*30.+uSeed)));
  g=mix(g,uPal[1],smoothstep(.1,.35,steep));g*=.85+1.3*m.w;
  c=g*(sun*max(dot(N,uSun)*.8+.15,0.)*sh+uFill*(.35+.65*open)*(.3+.9*ml));
  c+=g*uLamp*b.r*b.r*(.6+m.w)*1.5*uGlowK; // the light under the caps
  float k2=b.b*b.b;c+=(uGlow[0]*b.b+uGlow[1]*k2)*(.7+.3*sin(uT*.9+f*30.))*uGlowK;
  c+=uGlow[1]*.3*exp(-h*90.)*uGlowK;} // the shore is lit by the pool
 if(pool>0.){float depth=clamp(-h*6.,0.,1.);float near=1.-smoothstep(.25,1.,px*150.),near2=1.-smoothstep(.25,1.,px*420.);vec4 q=near>0.?bubbles(D*150.,uT):vec4(0),q2=near2>0.?bubbles(D*420.+9.,uT*1.4):vec4(0);
  vec4 r=nd(D*90.+vec3(0,uT*.12,0))-vec4(0,0,0,.5),r2=nd(D*230.-uT*.2);vec3 s=r.xyz*.10+r2.xyz*.05+q.xyz*near*.8+q2.xyz*near2*.5;vec3 N=normalize(N0-uM*(s-D*dot(s,D)));
  vec3 z=D*20.+(vec3(vn(D*31.+uT*.02),vn(D*31.+9.),vn(D*31.+19.-uT*.02))-.5)*2.6;float swirl=abs(vn(z)*2.-1.)*.7+abs(vn(z*2.7)*2.-1.)*.35,F=.03+.97*pow(1.-max(dot(N,V),0.),5.),e=max(dot(N,normalize(uSun+V)),0.);
  vec3 body=mix(uGlow[1]*.75,uGlow[0]*.5,smoothstep(0.,.5,depth+swirl*.35))*(.2+.8*smoothstep(.75,.05,swirl))*uGlowK;body*=1.+(q.w*near+q2.w*near2*.6)*.9;
  vec3 p=body*(.8+.2*sin(uT*.5+swirl*6.))+uSea[1]*uFill*.6;p=mix(p,uFill*.7+sun*.12,F)+sun*pow(e,180.)*.8*sh;
  p=mix(p,uPal[5]*(uFill*.5+sun*.2),smoothstep(-.02,-.002,h+r2.w*.012-.006)*.7); // a crust along the shore
  c=mix(c,p,pool);}
 o=vec4(c,1);}`;

/* ---------- mushrooms: one curve turned round its axis, from the foot over the gills to the top ---------- */
const BODY_V = HEAD + CAM + `layout(location=0) in vec2 aP;layout(location=1) in vec4 iA;layout(location=2) in vec4 iB; // place, height; width of the cap, luck, shape, bend
uniform samplerCube tA;uniform float uT;out vec3 n,w,q;out vec2 at;flat out float luck,kind,tall;flat out vec3 hue;uniform vec3 uCaps[4];
vec3 curve(float u,float v){float a=u*6.2831853,H=iA.w,C=iB.x,k=iB.z,r,y;
 // shapes: 0 parasol, 1 bell, 2 funnel, 3 pod
 float top=k<.5?.5:k<1.5?1.05:k<2.5?.02:1.1,drop=k<.5?.14:k<1.5?.5:k<2.5?-.34:.75;
 if(v<.3){float t=v/.3;r=C*(k>2.5?.3:.13)*(1.+1.1*exp(-t*7.)+.35*t*t*t);y=H*t-.002;}
 else if(v<.52){float t=(v-.3)/.22;r=C*mix(k>2.5?.3:.17,.97,t);y=H+C*(.12*sin(t*3.1416)*(1.-k*.2)-drop*t*t);}
 else{float t=(v-.52)/.48,f=min(t*1.5708,1.5706);r=C*pow(cos(f),k>.5&&k<1.5?1.25:.85);y=H-C*drop+C*(drop+top)*(k>1.5&&k<2.5?1.-pow(cos(f),1.5):sin(f));if(k>1.5&&k<2.5)y=H-C*drop-C*(-drop-top)*sin(f)*(2.-sin(f))*.95;}
 float rim=smoothstep(.3,.5,v);r*=1.+rim*(.05*sin(a*3.+iB.y*40.)+.03*sin(a*7.+iB.y*90.));y+=C*rim*smoothstep(1.,.55,v)*.05*sin(a*4.+iB.y*70.);
 float b=iB.w+.025*sin(uT*.7+iB.y*30.),t=clamp(y/H,0.,1.6);return vec3(r*cos(a)+b*H*t*t,y,r*sin(a));}
void main(){vec3 D=normalize(iA.xyz);if(dot(uM*D,uEye)<.93-iA.w){gl_Position=vec4(2,2,2,1);return;} // beyond the horizon
 vec3 T=normalize(cross(vec3(.02,1.,.01),D)),B=cross(D,T);float c=cos(iB.y*40.),z=sin(iB.y*40.);mat3 X=mat3(T*c+B*z,D,B*c-T*z);
 vec3 p=curve(aP.x,aP.y),du=curve(aP.x+.01,aP.y)-p,dv=curve(aP.x,min(aP.y+.01,.995))-curve(aP.x,min(aP.y+.01,.995)-.012);
 n=uM*X*normalize(cross(dv,du)+vec3(0,1e-9,0));if(aP.y>.99)n=uM*D;float r=1.+RELIEF*(max(textureLod(tA,D,1.).a,SEA)-SEA);
 q=vec3(p.x-iB.w*iA.w,p.y-iA.w,p.z)/iB.x;at=aP;luck=iB.y;kind=iB.z;tall=smoothstep(.03,.1,iA.w);
 float region=sin(dot(D,vec3(9.1,12.3,-8.7)))+sin(dot(D,vec3(-14.7,7.1,11.9)))*.8+iB.y*.9; // neighbours glow in similar colours, and a few do not
 hue=iB.y>.94?uCaps[3]:region<.35?uCaps[0]:region<1.2?uCaps[1]:uCaps[2];w=uM*(D*r+X*p);gl_Position=uVP*vec4(w,1);}`;
const BODY_F = HEAD + NOISE + CAM + LIT + AIR + `in vec3 n,w,q;in vec2 at;flat in float luck,kind,tall;flat in vec3 hue;out vec4 o;uniform vec3 uFill,uRim;uniform float uSunK,uT,uGlowK;
float warts(vec3 p){ivec3 i=ivec3(floor(p-.5));float s=0.;for(int k=0;k<8;k++){ivec3 c=i+ivec3(k&1,k>>1&1,k>>2);vec3 h=hash3(c),r=vec3(c)+.25+.5*h-p;float R=.1+.26*h.x*h.y+.05;s=max(s,smoothstep(R,R*.55,length(r)+.05*vn(p*9.)));}return s;}
void main(){vec2 s=vec2(at.x,clamp(at.y,0.,1.)); // at the edge of a tiny triangle the value can lie far outside
 vec3 N=normalize(n),v=w-uEye,U=normalize(w);float far=length(v);v/=far;if(dot(N,v)>0.)N=-N;
 float mu=dot(U,uSun),ml=max(dot(N,normalize(MOON)),0.),beat=.8+.2*sin(uT*.8+luck*50.);
 vec3 sun=sunTint(mu)*uSunK,c,glow=vec3(0);float through=pow(max(dot(v,uSun),0.),3.),px=fwidth(s.x);
 if(s.y<.3){float t=s.y/.3,fibre=vn(vec3(q.x*26.,q.y*3.,q.z*26.)); // stem
  vec3 g=mix(vec3(.16,.17,.10),vec3(.42,.42,.30),fibre)*(.6+.4*t);c=g*(sun*max(dot(N,uSun),0.)+uFill*(.15+.8*ml));glow=hue*pow(t,5.)*.35*(.3+fibre)+hue*exp(-t*9.)*.06;}
 else if(s.y<.52){float t=(s.y-.3)/.22,lines=s.x*(kind>2.5?18.:64.),a=abs(fract(lines)-.5)*2.,keep=1.-smoothstep(.25,.8,px*(kind>2.5?18.:64.)),blade=mix(.45,smoothstep(.25,.95,a),keep); // gills
  c=hue*.05*(uFill+sun*.3);glow=hue*(.16+1.25*blade)*mix(1.25,.5,t)*beat*(.45+.75*tall);}
 else{float t=(s.y-.52)/.48;vec3 z=q*(3.4+2.*luck)+luck*50.;float spot=warts(z); // cap
  float hair=vn(vec3(s.x*90.,t*2.5+luck*9.,luck*30.))*.6+vn(vec3(s.x*230.,t*5.,luck*7.))*.4,skin=vn(q*9.+luck*9.);
  vec3 dark=mix(vec3(.085,.075,.035),hue*vec3(.10,.13,.10)+vec3(.02,.028,.018),smoothstep(.75,.0,t+skin*.4-.2));dark*=.55+.9*mix(.5,hair,.7);
  float wart=spot*smoothstep(.02,.3,t);dark=mix(dark,vec3(.55,.55,.38)*(.6+.5*skin),wart*.8);
  c=dark*(sun*(max(dot(N,uSun),0.)+.08)+uFill*(.14+1.25*ml));vec3 H=normalize(normalize(MOON)-v);c+=uFill*pow(max(dot(N,H),0.),30.)*.10*(1.-wart);
  float lines=.35+.65*pow(vn(vec3(s.x*70.,luck*9.,0.)),2.)*2.; // the gills shine through where the cap is thin
  glow=hue*(exp(-t*9.)*lines*(.5+.4*tall)+exp(-t*40.)*.5+wart*.16*beat)+hue*through*.7*exp(-t*2.2)*sunTint(mu+.1);}
 c+=uRim*pow(1.-max(dot(N,-v),0.),4.)*.3*smoothstep(-.4,.1,mu)+glow*uGlowK;
 vec4 a=air(v,far,5);o=vec4(c*a.a+a.rgb,1);}`;

/* ---------- spores ---------- */
const SPORE_V = HEAD + CAM + `layout(location=0) in vec2 aP;layout(location=1) in vec4 iA;layout(location=2) in vec4 iB; // place, height; angle, distance, luck, size
uniform samplerCube tA;uniform float uT;uniform vec2 uRes;uniform vec3 uCaps[4];out vec2 q;out vec3 c;
void main(){q=aP;vec3 D=normalize(iA.xyz),T=normalize(cross(vec3(.02,1.,.01),D)),B=cross(D,T);float t=fract(uT*(.018+.02*iB.z)+iB.z*7.),a=iB.x+t*3.+sin(uT*.3+iB.z*40.)*.4,r=iB.y*(.5+t)+iA.w*.12*sin(uT*.5+iB.x*9.);
 float h=RELIEF*(max(textureLod(tA,D,1.).a,SEA)-SEA)+iA.w*(.75+t*1.5);vec4 p=uVP*vec4(uM*(D*(1.+h)+(T*cos(a)+B*sin(a))*r),1);
 float px=max(iB.w/p.w*uRes.y,1.6),big=iB.w/p.w*uRes.y;p.xy+=aP*px/uRes*2.*p.w;gl_Position=p;c=uCaps[int(fract(iB.z*3.3)*2.99)]*smoothstep(0.,.15,t)*smoothstep(1.,.6,t)*clamp(big/1.6,0.,1.)*smoothstep(3.,1.6,length(uEye))*(.6+.4*sin(uT*2.+iB.z*90.));}`;
const SPORE_F = HEAD + `in vec2 q;in vec3 c;out vec4 o;uniform float uGlowK;void main(){float r=dot(q,q);o=vec4(c*(exp(-r*9.)*1.6+exp(-r*3.)*.25)*smoothstep(1.,.6,r)*uGlowK,0);}`;

/* ---------- geometry ---------- */
const lathe = (around, V) => { // triangles between lines of equal u and v
  const o = []; for (let i = 0; i < around; i++) for (let j = 1; j < V.length; j++) { const a = i/around, b = (i + 1)/around, c = V[j - 1], d = V[j]; o.push(a, c, b, c, b, d, a, c, b, d, a, d); }
  return {mesh: kit.buffer(new Float32Array(o)), n: o.length/2};
};
const even = n => Array.from({length: n + 1}, (_, i) => i/n), bends = [0, .06, .29, .31, .4, .515, .525, .56, .62, .7, .8, .9, 1];
const shapes = [lathe(small ? 28 : 44, even(small ? 25 : 33)), lathe(small ? 14 : 22, bends), lathe(10, [0, .29, .31, .515, .525, .62, .76, .9, 1])]; // for great, middle and small ones
const body = program(BODY_V, BODY_F), spore = program(SPORE_V, SPORE_F);
let crowds, spores;

function build(places, rnd) {
  const rows = [[], [], []], dust = [], many = small ? .45 : 1;
  const grow = (d, h, wide, kind) => { const row = [...d, h, wide, rnd(), kind, (rnd() - .5)*.7]; rows[h > .045 ? 0 : h > .013 ? 1 : 2].push(...row); };
  const beside = (d, r, a) => { const e = norm([d[2], .001, -d[0]]), k = [d[1]*e[2] - d[2]*e[1], d[2]*e[0] - d[0]*e[2], d[0]*e[1] - d[1]*e[0]]; return norm(d.map((x, j) => x + (e[j]*cos(a) + k[j]*sin(a))*r)); };
  for (const p of places) {
    const h = tall(p), kind = p.size > .5 ? (p.luck < .75 ? 0 : 1) : p.name ? [0, 1, 2, 0, 1][Math.floor(p.luck*5)] : [3, 1, 3][Math.floor(p.luck*3)];
    const wide = h*([.62, .36, .5, .4][kind] + .14*p.luck); grow(p.d, h, wide, kind); p.top = p.foot + h*1.25;
    const n = Math.round((p.name ? 10 + 22*p.size : 9)*many); // its young, smaller the further away
    for (let i = 0; i < n; i++) {
      const r = wide*.5 + (.018 + .04*(p.size || .1))*rnd()**.7*1.6, d = beside(p.d, r, rnd()*2*PI); if (heightAt(d) < .004) continue;
      const k = [0, 1, 1, 2, 3][Math.floor(rnd()*5)], s = (.0035 + .011*rnd()**2 + h*.32*rnd()**3)*1.2; grow(d, s, s*(k === 1 ? .4 : .62), k);
    }
    if (p.size > .3) for (let i = 0, n = 80*p.size*many; i < n; i++) dust.push(...p.d, h, rnd()*2*PI, wide*(.4 + 1.8*rnd()), rnd(), .0008 + .0018*rnd()**3);
  }
  crowds = shapes.map((s, i) => ({...copies(s.mesh, [2], rows[i], [4, 4]), corners: s.n})); spores = copies([-1, -1, 1, -1, -1, 1, 1, 1], [2], dust, [4, 4]);
}
const caps = u => gl.uniform3fv(u['uCaps[0]'], kit.world.caps);
return {
  sites: {reach: p => .02 + tall(p)*.9, gap: p => .062 + .06*p.size**2, small: named => named + 170, smallGap: .03},
  ground, surface, build,
  solid(time) {
    const u = use(body); cubes(u); caps(u); gl.uniform1f(u.uT, time);
    for (const c of crowds) { gl.bindVertexArray(c.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, c.corners, c.n); }
  },
  glow(time) {
    const u = use(spore); cubes(u); caps(u); gl.uniform1f(u.uT, time); gl.uniform2f(u.uRes, ...kit.size);
    gl.bindVertexArray(spores.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, spores.n);
  },
};
};
