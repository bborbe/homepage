// The form "eruption": the ground is a boiling star, and every place is an eruption on it. Plasma rises from a dark spot and
// falls back in loops or as a fountain, the higher the more the place is used. Small places are only little flames.
(window.FORMS ||= {}).eruption = kit => {
'use strict';
const {gl, small, HEAD, NOISE, CAM, program, copies, use, cubes, norm} = kit, {sin, cos, sqrt, min, max, round, PI} = Math;

/* ---------- ground: runs once, while the planet is baked ---------- */
// returns height, how hot (cells of rising gas with cooler lanes between them), how deep in a dark spot
const ground = `
float cells(vec3 p){ivec3 c=ivec3(floor(p));vec3 f=fract(p);float a=9.,b=9.;
 for(int z=-1;z<2;z++)for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){ivec3 o=ivec3(x,y,z);vec3 r=vec3(o)+hash3(c+o)-f;float d=dot(r,r);if(d<a){b=a;a=d;}else if(d<b)b=d;}
 return smoothstep(.02,.42,sqrt(b)-sqrt(a));}
vec3 ground(vec3 d,vec2 f){
 vec3 w=warp(d*3.2+uSeed,5),v=warp(d*26.+uSeed.yzx,3);
 float cell=cells(d*38.+v*1.3+uSeed),flame=ridge(d*4.6+w*2.6+uSeed.zxy,7),veins=ridge(d*15.+w*5.+v+uSeed,5),spot=0.,rim=0.;
 for(int i=0;i<8;i++){Place p;if(!place(d,i,p))break;if(!p.named)continue;
  vec3 o=(d-p.d)/p.reach;float r=length(o);vec3 a=o/max(r,.01);
  float hair=vn(a*15.+p.luck*70.+r*1.2)*.6+vn(a*37.+p.luck*30.)*.4,s=1.-smoothstep(.38,.98,r+(hair-.5)*.5*smoothstep(.2,.5,r)+(v.x+v.y)*.2);
  spot=max(spot,s);rim=max(rim,exp(-sq((r-1.12)/.2)));}
 float hot=clamp(.16+cell*.34+flame*flame*.75+veins*veins*.3+rim*.34*(.5+flame),0.,1.)*(1.-.35*spot);
 return vec3(SEA+max(.005,.12+cell*.10+flame*.16+rim*.05-spot*.26),hot,spot);}`;

/* ---------- surface ---------- */
// The bright cells boil: two shifted copies of the baked pattern fade into each other, each one moves on while it cannot be seen.
const surface = NOISE + `uniform vec3 uPlate[3];
vec3 nudge(float n){return normalize(vec3(sin(n*12.9),cos(n*7.3),sin(n*4.1+1.)));}
float boil(vec3 D,float phase,out float show){float t=uT*.045+phase,n=floor(t),k=t-n;show=1.-abs(k*2.-1.);
 vec3 flow=vec3(sin(D.y*7.+n),sin(D.z*6.+n*2.),sin(D.x*8.+n*3.))*.012*(k-.5);return texture(tB,normalize(D+cross(D,nudge(n+phase*9.))*.05+flow)).b;}
void main(){vec3 D=normalize(d);vec4 a=texture(tA,D),b=texture(tB,D);
 vec3 N0=normalize(uM*D),N=normalize(uM*normalize(a.rgb*2.-1.)),V=normalize(uEye-w);float s0,s1,h0=boil(D,0.,s0),h1=boil(D,.5,s1),px=length(fwidth(D));
 float hot=mix(b.b,(h0*s0+h1*s1)/(s0+s1),.62),NV=max(dot(N0,V),0.);
 float fine=vn(D*210.+vec3(0,uT*.16,0))*.6+vn(D*430.-vec3(uT*.2,0,0))*.4;hot+=(fine-.5)*.26*(1.-smoothstep(.2,1.,px*300.));
 float shape=dot(N,normalize(V+vec3(-.5,.7,.1)))-dot(N0,normalize(V+vec3(-.5,.7,.1)));hot+=shape*.38; // relief, as if lit from the upper left
 float spot=smoothstep(.0,.9,b.r);hot=mix(hot,hot*.28-.05,spot);
 hot+=.05*sin(uT*.35+b.a*14.);
 if(uNoon>.5){ // engraved: one plate of colour, and one of lines that swell where it is darker and cross in the deepest shade
  float tone=clamp(1.25-hot*1.15+spot*.5+pow(1.-NV,3.)*.55-shape*.5,0.,1.);vec3 X=normalize(vec3(.35,.9,.25)),Z=normalize(cross(X,vec3(0,.2,1)));
  float ink=0.;for(int i=0;i<2;i++){float q=dot(D,i==0?X:Z)+hot*.006+(b.a-.5)*.004,w1=max(length(vec2(dFdx(q),dFdy(q))),1e-6),k=log2(1./(w1*5.5)),n=floor(k),m=k-n,cover=i==0?tone:tone*2.-1.1;
   for(int j=0;j<2;j++){float f=exp2(n+float(j)),x=abs(fract(q*f)-.5)*2.,e=w1*f*2.;ink=max(ink,smoothstep(cover+e,cover-e,x+.12)*(j==0?1.-m:m));}}
  o=vec4(mix(mix(uPlate[1],uPlate[2],smoothstep(.15,.6,hot)),uPlate[0],clamp(ink,0.,1.)*.92),1);return;}
 hot=min(hot*.92-.06,.86);vec3 c=ramp(hot)*uSelf*uGlowK*(.35+.85*hot);
 c*=mix(vec3(1),vec3(1.,.72,.5),spot*.6);
 c+=ramp(.55)*pow(1.-NV,4.)*.3; // the edge is seen through more of the glowing gas
 o=vec4(c,1);}`;

/* ---------- plasma ---------- */
// One strand is a ribbon from foot to foot. iA: place, height; iB: both feet in the plane of the ground; iC: width, phase, brightness, spread at the top
const STRAND_V = HEAD + CAM + `layout(location=0) in vec2 aP;layout(location=1) in vec4 iA;layout(location=2) in vec4 iB;layout(location=3) in vec4 iC;
uniform float uT,uPx;out float t,e,h;flat out vec4 k;out vec3 w;
vec3 at(float t){vec3 D=iA.xyz,x=normalize(cross(vec3(.02,1.,.01),D)),y=cross(D,x);float s=sin(t*3.14159),ph=iC.y*6.283;
 vec2 g=mix(iB.xy,iB.zw,.5-.5*cos(t*3.14159)*(1.+iC.w*s));g+=vec2(sin(uT*.23+ph),cos(uT*.19+ph*2.))*.07*iA.w*s*s;
 float up=iA.w*pow(s,.8)*(1.+.07*sin(uT*.31+ph*3.));return uM*normalize(D+x*g.x+y*g.y)*(1.004+up);}
void main(){t=aP.x;e=aP.y;k=iC;h=sin(t*3.14159);w=at(t);vec3 dir=at(min(t+.01,1.))-at(max(t-.01,0.));
 float far=length(uEye-w),wide=iC.x*(.55+.45*h);vec3 side=normalize(cross(dir,uEye-w))*max(wide,uPx*far);k.z*=clamp(wide/(uPx*far),.62,1.);
 gl_Position=uVP*vec4(w+side*e,1);}`;
const STRAND_F = HEAD + NOISE + `in float t,e,h;flat in vec4 k;in vec3 w;out vec4 o;uniform float uT,uGlowK,uNoon;uniform vec3 uHalo[3],uPlate[3];
void main(){float run=t*(3.+k.y*3.)-uT*(.10+.08*k.y)*(k.y>.5?1.:-1.),n=vn(vec3(run*2.6,k.y*60.,e*.6))*.65+vn(vec3(run*8.,k.y*90.,e*1.4+4.))*.35;
 float core=exp(-e*e*9.),soft=exp(-e*e*2.4)*(1.-e*e),lump=smoothstep(.25,.8,n),b=k.z*(.12+.9*lump*lump)*smoothstep(0.,.05,t)*smoothstep(1.,.95,t);
 vec3 c=mix(uHalo[0],uHalo[1],soft)*soft*.22+mix(uHalo[1],uHalo[2],lump*(.4+.6*h))*core*.62;
 o=vec4(c*b*uGlowK,clamp((core*.7+soft*.45)*b*1.3,0.,.85));
 if(uNoon>.5){float a=clamp((core*1.2+soft*.12)*b,0.,.95);o=vec4(mix(uPlate[0],uPlate[1],lump*.6)*a,a);}}`;

const STEPS = small ? 24 : 40, ribbon = Array.from({length: (STEPS + 1)*2}, (_, i) => [(i >> 1)/STEPS, i % 2 ? 1 : -1]).flat();
const strand = program(STRAND_V, STRAND_F); let strands;
function build(places, rnd) {
  const rows = [], add = (p, high, x0, y0, x1, y1, wide, light, open) => rows.push(...p.d, high, x0, y0, x1, y1, wide, rnd(), light, open);
  for (const p of places) {
    const turn = p.luck*PI*2, along = (x, y) => [x*cos(turn) - y*sin(turn), x*sin(turn) + y*cos(turn)];
    if (!p.name) { // a few small flames
      const high = .006 + .012*p.luck; for (let i = 0; i < 3; i++) { const [x, y] = along(rnd() - .5, rnd() - .5); add(p, high*(.5 + rnd()), x*.012, y*.012, x*.02, y*.02, .0016, .5, 0); } continue;
    }
    const high = .016 + .10*p.size**1.35, n = round((small ? 4 : 6) + (small ? 8 : 15)*p.size); p.top = high*.95;
    if (p.luck < .3) for (let i = 0; i < n; i++) { // a fountain: up from one point, down all round
      const a = rnd()*PI*2, r = high*(.15 + .75*rnd()), up = high*(1.05 - .55*(r/high)*rnd()); add(p, up, rnd()*.004, rnd()*.004, r*cos(a), r*sin(a), .0011 + .0034*rnd()**3, .75 + .5*rnd(), 0);
    } else for (let i = 0; i < n; i++) { // a row of loops, one inside the other
      const y = (rnd() + rnd() - 1)*high*.5, k = 1 - .62*rnd()**1.4, half = high*(.30 + .22*p.luck)*k, [x0, y0] = along(-half + (rnd() - .5)*.006, y), [x1, y1] = along(half + (rnd() - .5)*.006, y*.8 + (rnd() - .5)*.012);
      add(p, high*k*(1 - .5*Math.abs(y)/high), x0, y0, x1, y1, .0010 + .0036*rnd()**3, .7 + .6*rnd(), .45);
    }
    for (let i = 0; i < 2; i++) { const [x, y] = along(high*.3, (i - .5)*high*.2); add(p, high*(.9 - i*.3), -x, -y, x, y, high*.15, .17, .4); } // glowing gas around them
  }
  strands = copies(ribbon, [2], rows, [4, 4, 4]);
}
return {
  sites: {reach: p => p.name ? .013 + .028*p.size : 0, gap: p => .062 + .055*p.size, small: named => named + 260, smallGap: .03},
  ground, surface, build,
  over(time) {
    const u = use(strand), [, H] = kit.size; gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.uniform1f(u.uT, time); gl.uniform1f(u.uPx, kit.mix(1.1, 1.5 + H/900, kit.cam.s)*kit.cam.lens[1]*2/H);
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
