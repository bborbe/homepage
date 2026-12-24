// The form "storm": a world without ground. Every place is the eye of a storm in the clouds: the bands bend round it, its
// wall towers over them, and inside it goes down into the dark, where lightning flickers. The most used are great storms.
(window.FORMS ||= {}).storm = kit => {
'use strict';
const {gl, small, HEAD, NOISE, SLOPE, CAM, LIT, program, copies, use, cubes, norm} = kit;
const WIDE = 2.3; // how far a storm stirs the bands around it, in radii of its wall
const radius = p => p.name ? .026 + .012*(p.luck ?? .5) + .1*p.size**3 : .008 + .008*p.luck;

/* ---------- ground: the tops of the clouds, baked once ---------- */
// returns height, colour of the band (0 to 1), and how the clouds turn: .5 not at all, towards 1 or 0 to the left or right
const ground = `
float puff(vec3 p,int o){float a=.5,s=0.,n=0.;for(int i=0;i<o;i++){s+=a*abs(vn(p)*2.-1.);n+=a;a*=.52;p=TW*p*2.1;}return s/n;} // round on top, sharp below
vec3 ground(vec3 d,vec2 f){
 vec3 q=d,mess=warp(d*22.+uSeed,3);float turn=0.,mark=0.,tone=0.,sum=1e-4,most=1e-4,dome=0.,hole=0.,arms=0.;
 for(int i=0;i<8;i++){Place p;if(!place(d,i,p))break;
  float R=p.reach/${WIDE.toFixed(1)},big=smoothstep(.3,.95,p.size),way=p.luck>.35?1.:-1.;
  vec3 k=normalize(cross(vec3(0,1,0),p.d)),n=cross(p.d,k),o=d-p.d;
  vec2 g=vec2(dot(o,k)*(.66+.2*fract(p.luck*7.)),dot(o,n))/R;
  float r=length(g),reach=smoothstep(${WIDE.toFixed(1)},1.2,r);if(reach<=0.)continue;
  float a=way*(2.5+3.5*big)*exp(-r*r*.8)*reach,c=cos(a),s=sin(a);vec2 h=vec2(g.x*c-g.y*s,g.x*s+g.y*c)-g; // stir the bands like paint
  q+=(k*h.x/.7+n*h.y)*R;
  // a hurricane: a dome of clouds in spiral arms, highest at the wall round a deep hole
  float an=atan(g.y,g.x),tw=way*(4.+1.5*big)*log(r+.08)+p.luck*6.+mess.x*1.3,hole1=.12+.05*p.luck;
  float arm=.5+.5*sin(2.*an+tw),thin=.5+.5*sin(5.*an+tw*2.6+mess.y*4.),cut=pow(mix(arm,thin,.3),1.4)*smoothstep(hole1*.8,.5,r);
  float up=exp(-max(r-hole1*1.6,0.)*1.5)*smoothstep(1.9,1.,r),in1=smoothstep(1.35,.7,r+(1.-arm)*.35);
  mark=max(mark,in1);float share=in1*in1*in1;sum+=share;tone+=share*(p.named?mix(.64,.2+.25*p.luck,step(.6,fract(p.luck*13.)))-.62*cut*(.55+.45*big):.6);
  dome=max(dome,up*(.45+.55*big)*(1.-.8*cut));hole=max(hole,(1.-smoothstep(hole1*.2,hole1*2.1,r))*float(p.named));
  arms=max(arms,cut);float t=1.-smoothstep(0.,1.7,r);turn+=t*t*t*t*way;most+=t*t*t;}
 tone/=sum;turn/=most;
 vec3 w=warp(vec3(q.x*2.2,q.y*7.,q.z*2.2)+uSeed,5),v=warp(vec3(q.x*7.,q.y*19.,q.z*7.)+w*3.5+uSeed.yzx,5);
 float calm=.35+.65*vn(vec3(q.y*9.,uSeed.z,5.)),y=q.y+w.x*.07+v.x*.075*calm,fil=fbm(vec3(q.x*5.,y*46.,q.z*5.)+v*5.+uSeed.zxy,6);
 float b=vn(vec3(y*7.4,uSeed.x,1.))*.62+vn(vec3(y*17.,uSeed.y,2.))*.26+vn(vec3(y*38.,uSeed.z,3.))*.12;
 b=smoothstep(.3,.7,b)+(fil-.5)*.42;
 // light bands stand higher than dark ones; at their edges some clouds tower up
 float edge=exp(-sq((b-.5)/.16)),tower=edge*smoothstep(.55,.8,vn(d*7.+uSeed.zxy))*puff(d*26.+v,5)*(1.-mark);
 float h=.13+.12*smoothstep(.1,.8,b)+(fil-.5)*.10+tower*.45;
 h=mix(h,.2+dome*.27+(fil-.5)*.06,mark);h=mix(h,.01+.05*arms,hole);
 return vec3(SEA+clamp(h,.004,.495),clamp(mix(b,tone+(fil-.5)*.4,mark),0.,1.),.5+.5*turn);}`;

/* ---------- surface: the baked clouds drift, everything finer is made here ---------- */
const surface = NOISE + SLOPE + `
vec4 curl(vec3 D,float px){vec4 s=vec4(0);float f=80.,a=.5;for(int i=0;i<4;i++){float keep=1.-smoothstep(.2,.9,px*f);if(keep<=0.)break;vec4 n=nd(D*f+uSeed);float k=n.w*2.-1.;
  s+=vec4(n.xyz*2.*sign(k),abs(k)-.3)*a*keep*vec4(vec3(1),1.);f*=2.3;a*=.62;}return s;}
void main(){vec3 D=normalize(d),N0=normalize(uM*D),V=normalize(uEye-w),S=uSun*uM;float px=length(fwidth(D)),e=.004;
 // the way the clouds flow: round every storm, and along the bands
 vec3 E=normalize(cross(vec3(0,1,0),D)),Q=cross(D,E);float r0=texture(tB,D).r;
 vec2 g=vec2(textureLod(tB,normalize(D+E*e),2.).r-textureLod(tB,normalize(D-E*e),2.).r,textureLod(tB,normalize(D+Q*e),2.).r-textureLod(tB,normalize(D-Q*e),2.).r);
 float spin=abs(r0-.5)*2.;vec3 flow=(E*-g.y+Q*g.x)/max(length(g),.004)*smoothstep(0.,.25,spin)*(.35+spin)*.012+E*(vn(vec3(D.y*9.,uSeed.z,5.))-.5)*.014*(1.-smoothstep(0.,.3,spin));
 // two copies that move and fade into each other, so that the stream never ends
 vec4 a=vec4(0),b=vec4(0),fine=vec4(0);float T=uT*.07,thin=.4;
 for(int i=0;i<2;i++){float ph=fract(T+.5*float(i)),k=1.-abs(ph*2.-1.);vec3 P=normalize(D-flow*(ph-.5));a+=texture(tA,P)*k;b+=texture(tB,P)*k;fine+=curl(vec3(P.x*thin,P.y,P.z*thin)+flow*float(i),px)*k;}
 a.a=texture(tA,D).a;
 float h=a.a-SEA,mu=dot(N0,uSun),up=high(D,0.),open=hollow(D,up),deep=smoothstep(.3,.04,h)*smoothstep(.72,.95,spin),f=b.a-.5;
 vec3 n=normalize(a.rgb*2.-1.);n=normalize(n-(fine.xyz-D*dot(fine.xyz,D))*.22);vec3 N=normalize(uM*n);
 float sh=mu>-.12?mix(.3,1.,lit(D,up,S)):1.,crest=smoothstep(.3,.45,h);
 vec3 c0=ramp(b.b+f*.12+fine.w*.13);c0=mix(c0,uPal[3],crest*.5);c0*=mix(vec3(1),vec3(.10,.045,.05),deep);
 vec3 sun=sunTint(mu)*uSunK*mix(1.,.5,smoothstep(1.5,3.,length(uEye)));float ml=max(dot(N,normalize(MOON)),0.),back=pow(max(dot(-V,uSun),0.),4.); // less sun for the whole globe, or white burns out
 vec3 c=c0*sun*(max(dot(N,uSun)*.8+.2,0.)*sh+back*.35*crest);
 c+=c0*uFill*(.15+.85*open)*(.25+.95*ml)*(1.+fine.w*.6);
 // lightning: now and then, somewhere, deep in the clouds
 float fl=0.;for(int i=0;i<2;i++){float q=uT*(.21+.05*float(i))+float(i)*.5,m=floor(q),t=fract(q);vec3 z=vec3(h1(vec3(m,1.+float(i),2.)),h1(vec3(3.,m,4.)),h1(vec3(5.,6.+float(i),m)))-.5;
  fl+=exp(-sq(distance(N0,normalize(vec3(z.x*1.3,z.y*1.3+.35,1.)))*4.))*exp(-t*9.)*smoothstep(0.,.02,t);}
 c+=uGlow[1]*fl*uFlash*uGlowK*(deep*.8+.1*(1.-open))*(.2+.8*vn(D*60.));
 c+=uGlow[0]*pow(deep,5.)*b.a*b.a*uGlowK;
 o=vec4(c,1);}`;

/* ---------- puffs: soft clouds that ride on the walls and circle round the eyes ---------- */
const PUFF_V = HEAD + CAM + LIT + `layout(location=0) in vec2 aP;layout(location=1) in vec4 iA;layout(location=2) in vec4 iB; // storm, distance from its eye; angle, size, speed, luck
uniform samplerCube tA,tB;uniform vec3 uPal[6];uniform float uT;out vec2 q;out vec3 w,tint;flat out float luck;out float thin;
vec3 ramp(float x){x=clamp(x,0.,1.)*5.;int i=int(min(x,4.));return mix(uPal[i],uPal[i+1],x-float(i));}
void main(){q=aP;luck=iB.w;vec3 k=normalize(cross(vec3(0,1,0),iA.xyz)),n=cross(iA.xyz,k);float a=iB.x+iB.z*uT;
 vec3 D=normalize(iA.xyz+(k*cos(a)*1.3+n*sin(a))*iA.w),N=uM*D;float h=RELIEF*(textureLod(tA,D,2.).a-SEA);
 vec3 at=N*(1.+h+iB.y*.25),V=normalize(uEye-at),X=normalize(cross(N,V)),Y=normalize(mix(cross(V,X),N,.35));
 tint=mix(ramp(textureLod(tB,D,3.).b),uPal[3],.55);thin=smoothstep(.2,.33,h/RELIEF)*smoothstep(.62,.38,dot(N,V))*smoothstep(3.2,1.8,length(uEye)); // only high up and towards the horizon, where they soften the edge
 w=at+(X*aP.x*1.25+Y*aP.y)*iB.y;gl_Position=uVP*vec4(w,1);if(thin<=0.)gl_Position=vec4(2,2,2,1);}`;
const PUFF_F = HEAD + NOISE + CAM + LIT + `in vec2 q;in vec3 w,tint;flat in float luck;in float thin;out vec4 o;uniform vec3 uFill,uHaze;uniform float uSunK,uT;
float lump(vec2 p){vec3 z=vec3(p*1.2+luck*9.,luck*60.+uT*.03);return abs(vn(z)*2.-1.)*.62+abs(vn(z*2.2)*2.-1.)*.28+abs(vn(z*4.7)*2.-1.)*.14;}
void main(){float r=dot(q,q);if(r>1.)discard;float n=lump(q),n2=lump(q+vec2(-.12,.16)),k=smoothstep(.1,.9,1.-r+(n-.4)*1.1)*smoothstep(1.,.6,r);
 vec3 U=normalize(w),v=normalize(w-uEye);float mu=dot(U,uSun),light=clamp(.55+(n-n2)*1.6+q.y*.35-q.x*.18,0.,1.4),back=pow(max(dot(v,uSun),0.),3.);
 vec3 c=tint*(sunTint(mu)*uSunK*(.2+.42*light+back*(1.-k)*1.2)+uFill*(.2+.75*light));
 o=vec4(mix(c,uHaze*3.,.25*smoothstep(.75,1.,1.-dot(U,-v))),k*.72*thin);}`;
const puff = program(PUFF_V, PUFF_F); let puffs;
function build(places, rnd) {
  const rows = [];
  for (const p of places) {
    p.top = (p.name ? .3 : .2)*kit.world.u.uRelief; if (!p.name) continue;
    const R = radius(p), way = p.luck > .35 ? 1 : -1, n = Math.round((16 + 110*p.size**2)*(small ? .4 : 1));
    for (let i = 0; i < n; i++) { const r = .24 + 1.1*rnd()**1.3; rows.push(...p.d, r*R, rnd()*6.283, R*(.12 + .2*rnd())/(1 + 1.1*p.size), way*.05/(r + .2), rnd()); }
  }
  puffs = copies([-1, -1, 1, -1, -1, 1, 1, 1], [2], rows, [4, 4]);
}

return {
  build,
  over(time) {
    const u = use(puff); cubes(u); gl.uniform1f(u.uT, time);
    gl.bindVertexArray(puffs.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, puffs.n);
  },
  sites: {reach: p => radius(p)*WIDE, gap: p => .068 + .09*p.size**3, small: named => named + 70, smallGap: .035,
    arrange(places) { // no small storm in the wall of a great one: the smaller of two gives way
      const named = places.filter(p => p.name).sort((a, b) => b.size - a.size);
      for (let round = 0; round < 12; round++) named.forEach((p, i) => named.slice(i + 1).forEach(q => {
        const gap = (radius(p) + radius(q))*1.15, far = Math.hypot(...p.d.map((x, k) => x - q.d[k])); if (far < gap) q.d = norm(q.d.map((x, k) => x + (x - p.d[k])*(gap/(far + .001) - 1)*.6));
      }));
    }},
  ground, surface,
};
};
