// The form "volcano": every place is a volcano. The more it is used, the higher the mountain and the wider its crater;
// small ones are cinder cones, vents and fissures. Lava runs down the slopes, smoke and embers rise from the craters.
(window.FORMS ||= {}).volcano = kit => {
'use strict';
const {gl, small, HEAD, NOISE, CAM, LIT, program, buffer, copies, use, cubes} = kit;
const HIGH = [.40, .24]; // height of a mountain as a share of its radius: for the smallest, and what the largest have on top

/* ---------- ground: runs once, while the planet is baked ---------- */
// returns height, heat, and how close the next crater is (ash and sulphur lie there)
const ground = `
vec3 ground(vec3 d,vec2 f){
 float crust=(f.x-SEA)*.26,cracks=f.y*.85,peak=0.,extra=0.,plain=1.,heat=0.,ash=0.; // the crust with its glowing cracks is already there, only lower
 vec3 w=warp(d*19.+uSeed,4),v=warp(d*75.+uSeed.yzx,3);
 for(int i=0;i<8;i++){Place p;if(!place(d,i,p))break;
  float R=p.reach,big=smoothstep(.0,.3,p.size),tall=R*(${HIGH[0]}+${HIGH[1]}*p.size)/uRelief;
  vec3 o=(d-p.d)/R;o+=(w*.42+v*.06)*smoothstep(.12,.8,length(o));vec3 side=normalize(cross(p.d,vec3(.3,1.,.2))),ahead=cross(p.d,side);
  float r=length(o),x=dot(o,side),y=dot(o,ahead);if(r>1.4)continue;
  if(!p.named&&p.luck<.5||p.named&&p.size==0.&&p.luck<.22){ // a fissure: a long, ragged gash with a low wall of slag
   float a=p.luck*40.,u=x*cos(a)+y*sin(a),q=abs(y*cos(a)-x*sin(a)+.22*sin(u*7.+a)+v.x*.5),along=smoothstep(.95,.5,abs(u));
   float open=smoothstep(.10,.02,q)*along;extra+=(.14*exp(-q*q*22.)*along-.10*open)*R/uRelief;
   heat=max(heat,smoothstep(.13,.0,q)*along);continue;}
  float mouth=.13+.10*big*(.4+p.luck),in1=max(1.-r,0.),turn=atan(y,x);vec3 e=vec3(x,y,0.)/max(r,.01);
  float gully=ridge(e*2.6+vec3(p.luck*70.,0.,r*1.3),5),rough=ridge(o*3.+p.luck*50.,5);
  float cone=pow(in1,1.6)*(1.-.34*(1.-gully)*smoothstep(.1,.35,r))+.10*rough*smoothstep(.2,.6,r)*smoothstep(0.,.3,in1);
  float well=smoothstep(mouth*1.12,mouth*.74,r);
  cone*=1.+.22*(vn(e*1.9+p.luck*30.)-.4)*smoothstep(.5,.1,r)*smoothstep(0.,mouth,r);cone=mix(cone,pow(1.-mouth,1.6)*.95-(.12+.12*big),well);                       // the crater: steep walls, flat lake
  float lake=smoothstep(mouth*.86,mouth*.70,r+w.y*.05),hot=lake;
  int runs=p.size>.3?4:p.luck>.55?1:2;                        // streams of lava, each finds its own way down
  for(int k=0;k<runs;k++){vec2 z=vec2(hash(ivec3(k,int(p.luck*9999.),3)),hash(ivec3(k,int(p.luck*9999.),8)));
   float way=(float(k)+.75*z.x)*6.2832/float(runs)+p.luck*6.+.55*sin(r*(6.+5.*z.y)+z.x*9.)+(w.z+v.z)*1.1;
   float off=abs(mod(turn-way+3.1416,6.2832)-3.1416)*r,end=.62+.6*z.y,wide=(.011+.016*z.x+.018*r)*mix(2.2,1.,big);
   float run=smoothstep(wide*1.7,wide*.35,off)*smoothstep(end,end-.35,r)*smoothstep(mouth*.55,mouth*.8,r);
   cone+=(.030*exp(-sq((off-wide*2.)/wide))-.035*run)*smoothstep(1.1,.7,r)*step(mouth,r); // it digs in and leaves a wall on both sides
   hot=max(hot,run*(.95-.4*smoothstep(mouth,end,r)));}
  if(p.size>0.)peak=max(peak,cone*tall);else extra+=cone*tall;  // small ones also grow on the slopes of large ones
  heat=max(heat,hot);plain=min(plain,smoothstep(.75,1.15,r));ash=max(ash,smoothstep(mouth*2.6,mouth,r));}
 return vec3(SEA+clamp(crust*(.15+.85*plain)+peak+extra,0.,.495),clamp(max(heat,cracks*plain),0.,1.),ash);}`;

/* ---------- surface ---------- */
const surface = NOISE + `
// bends the normal N by a fine relief that is too small for the textures; t is that relief in planet radii
vec3 bend(vec3 N,vec3 p,float t){vec3 a=dFdx(p),b=dFdy(p),r=cross(b,N),s=cross(N,a);float k=dot(a,r);
 return normalize(abs(k)*N-sign(k)*(dFdx(t)*r+dFdy(t)*s));}
void main(){vec3 D=normalize(d);vec4 a=texture(tA,D),b=texture(tB,D);float px=length(fwidth(D)),h=a.a-SEA,up=high(D,0.);
 vec3 n0=normalize(a.rgb*2.-1.),N0=normalize(uM*D),V=normalize(uEye-w),S=uSun*uM,M=normalize(MOON)*uM;float mu=dot(N0,uSun),near=smoothstep(.0016,.0003,px);
 // rock: slabs and blisters of cooled lava
 float slab=ridge(D*210.+uSeed,3),grit=vn(D*1300.),steep=1.-dot(n0,D);
 vec3 N=bend(normalize(uM*n0),w,(slab*.0011+grit*.00016)*near);
 vec3 g=ramp(.10+h*.55+(b.a-.5)*.9+slab*.22+grit*.10*near-.35*b.r*smoothstep(.3,.7,b.a));
 g=mix(g,vec3(.20,.085,.045)*(.5+b.a),smoothstep(.5,.8,vn(D*34.+uSeed.zxy)*.7+b.a*.4)*.4); // rusty ash
 g=mix(g,vec3(.30,.20,.08),b.r*smoothstep(.45,.75,vn(D*120.)*.6+b.a*.5)*.35);          // sulphur round the crater
 float dim=.3+.7*hollow(D,up),shade=mu>-.1?lit(D,up,S):1.,ml=max(dot(N,uM*M),0.);if(mu<.5)ml*=.25+.75*lit(D,up,M);
 vec3 c=g*(sunTint(mu)*uSunK*max(dot(N,uSun),0.)*shade+uFill*(.12*dim+1.5*ml*ml*dim));
 // lava: dark flakes drift downhill on it, and its light falls on the rock around
 float k=b.b;vec3 down=(n0-D*dot(n0,D))*7.;
 float t=uT*.05,f1=fract(t),f2=fract(t+.5);vec3 q=D*230.+uSeed;
 float flake=mix(vn(q-down*f1*2.2),vn(q+31.-down*f2*2.2),abs(f1*2.-1.)),fine=vn(D*760.-down*f1*5.);
 float lake=smoothstep(.55,.95,b.r)*smoothstep(.16,.04,steep),crack=1.-smoothstep(.0,.13,abs(vn(D*150.+vn(D*60.+uT*.03)*2.5+vec3(0,uT*.02,0))-.5));
 flake=mix(flake,.18+.75*crack+.25*fine,lake);                                          // a lake has a thin crust with bright gaps
 float heat=k*(.42+.85*flake)+(fine-.5)*.25*k*near;heat*=1.+.07*sin(uT*.6+dot(D,vec3(31,17,23)));heat=max(heat-.06,0.);
 float h2=heat*heat,h4=h2*h2;vec3 glow=uGlow[0]*h2*.9+uGlow[1]*h4*1.1+uGlow[2]*h4*h4*.9;
 glow/=1.+max(glow.r,max(glow.g,glow.b))/uGlowCap.x;
 float around=textureLod(tB,D,3.).b*.6+textureLod(tB,D,5.).b*1.1;
 c+=g*uGlow[1]*around*(.35+.9*smoothstep(-.2,.5,slab-.3))*.62+glow*uGlowK;
 o=vec4(c,1);}`;

/* ---------- smoke and embers ---------- */
// A column of smoke is one upright ribbon that always turns its flat side to the eye. iB: height, width, luck, strength
const SMOKE_V = HEAD + CAM + `layout(location=0) in vec2 aP;layout(location=1) in vec3 iD;layout(location=2) in vec4 iB;uniform samplerCube tA;out vec2 q;out vec3 w,s;flat out vec2 id;
void main(){vec3 D=normalize(iD),U=uM*D;float y=aP.y,r=1.+RELIEF*(textureLod(tA,D,1.).a-SEA);
 vec3 wind=normalize(cross(vec3(.2,1.,.1),D)+.3*cross(D,vec3(1,0,.3))),p=uM*(D*(r+y*iB.x)+wind*iB.x*(.10*y+.55*y*y));
 s=normalize(cross(U+uM*wind*y*.8,uEye-p));q=vec2(aP.x,y);id=iB.zw;w=p+s*aP.x*iB.y*(.16+1.1*sqrt(y)*y+.35*y);gl_Position=uVP*vec4(w,1);}`;
const SMOKE_F = HEAD + NOISE + CAM + LIT + `in vec2 q;in vec3 w,s;flat in vec2 id;out vec4 o;uniform float uT;uniform vec3 uGlow[3],uCloudDay,uFill;
void main(){float y=q.y,t=uT*.09;vec3 p=vec3(q.x*(.9+y*1.6),y*5.-t*2.4,id.x*57.);
 float n=fbm(p*1.5,5),n2=fbm((p+vec3(.25,.16,0.))*1.5,3);
 float body=1.-smoothstep(.35,1.,abs(q.x)+(.5-n)*1.1),a=body*smoothstep(.20,.58,n+.22*(1.-y))*smoothstep(1.,.45,y+(.5-n)*.5)*smoothstep(0.,.03,y)*id.y;
 if(a<.004)discard;
 vec3 N=normalize(s*q.x*1.2+normalize(w)*.3+normalize(uEye-w)*.6);float mu=dot(normalize(w),uSun),side=clamp((n-n2)*4.5+.5,0.,1.);
 vec3 c=uCloudDay*(sunTint(mu+.1)*(.25+1.1*max(dot(N,uSun),0.))*1.5*(.4+side)+uFill*(.16+.9*side*max(dot(N,normalize(MOON)),0.)));
 c+=(uGlow[0]*.35+uGlow[1]*.18)*exp(-y*14.)*(.3+1.3*n);o=vec4(c,a);}`;
// Embers fly up and fall back in an arc. iB: height, width, luck, size
const EMBER_V = HEAD + CAM + `layout(location=0) in vec2 aP;layout(location=1) in vec3 iD;layout(location=2) in vec4 iB;uniform samplerCube tA;uniform float uT,uPx;uniform vec2 uRes;out vec2 q;out float hot;
void main(){vec3 D=normalize(iD),side=normalize(cross(vec3(.02,1,.01),D)),fore=cross(D,side);float l=iB.z,a=l*977.,t=fract(uT*(.16+.14*fract(l*31.))+l*53.),v=.45+.55*fract(l*71.);
 float r=1.+RELIEF*(textureLod(tA,D,1.).a-SEA);vec3 p=uM*(D*(r+iB.x*v*4.*t*(1.-t*.92))+(side*cos(a)+fore*sin(a))*iB.y*t*(.3+.9*fract(l*17.)));
 q=aP;hot=(1.-t)*smoothstep(0.,.06,t);vec4 c=uVP*vec4(p,1);c.xy+=aP*iB.w*uPx/uRes*2.*c.w*min(1.,.5/c.w);gl_Position=c;}`;
const EMBER_F = HEAD + `in vec2 q;in float hot;out vec4 o;uniform vec3 uGlow[3];uniform float uGlowK;
void main(){float x=exp(-dot(q,q)*5.);o=vec4((uGlow[1]*.6+uGlow[2]*.5*hot)*x*hot*1.5*uGlowK,0);}`;
const smoke = program(SMOKE_V, SMOKE_F), ember = program(EMBER_V, EMBER_F);
const STEPS = 12, ribbon = buffer(new Float32Array(Array.from({length: (STEPS + 1)*2}, (_, i) => [i % 2 ? 1 : -1, (i >> 1)/STEPS]).flat()));
const spark = buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));

let columns, embers;
function build(places, rnd) {
  const smoky = [], fiery = [];
  for (const p of places) {
    const size = p.name ? p.size : 0, tall = p.reach*(HIGH[0] + HIGH[1]*size), mountain = p.name && (size > 0 || p.luck >= .22);
    p.top = mountain ? Math.min(tall*.95, .495*kit.world.u.uRelief) : .006;
    if (size > .1 || mountain && rnd() < .3) smoky.push(...p.d, .035 + .10*size + rnd()*.02, .016 + .034*size, rnd(), .55 + .4*size);
    if (size > .3) for (let i = small ? 24 : 48; i--;) fiery.push(...p.d, .018 + .03*size, .012 + .022*size, rnd(), 1 + 1.3*rnd()**3);
  }
  columns = copies(ribbon, [2], smoky, [3, 4]); embers = copies(spark, [2], fiery, [3, 4]);
}
return {
  sites: {reach: p => p.name ? p.size ? .062 + .085*p.size : .026 + .02*p.luck : .02 + .03*p.luck, gap: p => .056 + .135*p.size, small: named => named + 170, smallGap: .036},
  ground, surface, build, links: {beacon: .5},
  glow(time) {
    const u = use(ember), [W, H] = kit.size; cubes(u); gl.uniform1f(u.uT, time); gl.uniform2f(u.uRes, W, H); gl.uniform1f(u.uPx, H/430);
    gl.bindVertexArray(embers.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, embers.n);
  },
  over(time) {
    const u = use(smoke); cubes(u); gl.uniform1f(u.uT, time); if (u.uSeed) gl.uniform3f(u.uSeed, 3, 5, 7);
    gl.bindVertexArray(columns.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (STEPS + 1)*2, columns.n);
  },
};
};
