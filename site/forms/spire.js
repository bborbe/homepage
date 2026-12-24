// The form "spire": a dark sea of basalt columns under thunderclouds. Every place is a bundle of columns that rises to a thin
// spire and catches lightning, its tip glows. The more it is used, the higher it stands and the larger the cloud above it.
(window.FORMS ||= {}).spire = kit => {
'use strict';
const {gl, small, calm, HEAD, NOISE, SLOPE, CAM, LIT, AIR, program, copies, apart, use, cubes, norm} = kit, {sin, cos, PI} = Math;
const tall = p => p.name ? .034 + .016*(p.luck ?? .5) + .125*p.size**1.8 : .012 + .02*p.luck;
const SKY = .225; // height of the clouds

/* ---------- ground: columns, flat on top, in long swells ---------- */
// returns height, light in the joints between the columns, and how close a spire is
const ground = `
vec3 ground(vec3 d,vec2 f){
 vec3 w=warp(d*3.+uSeed,4);vec4 c=net((d+w*.02)*84.+uSeed,1.);float swell=fbm(d*3.6+w*1.4+uSeed.zxy,5),near=0.,rise=0.;
 vec4 m=net((d+w*.24+warp(d*17.+uSeed.zxy,3)*.03)*2.7+uSeed.yzx,.75);float vein=m.y*(exp(-m.x/2.7/.0045)+.22*exp(-m.x/2.7/.03)); // rifts, seen from afar as a net of light
 for(int i=0;i<8;i++){Place p;if(!place(d,i,p))break;float r=length(d-p.d)/p.reach,big=smoothstep(.1,.9,p.size);
  near=max(near,exp(-r*r*5.)*(p.named?.45+.55*big:.12));rise=max(rise,exp(-r*r*7.)*(.05+.16*big));}
 float level=floor((swell*1.5-.45+rise*1.2)*13.+c.w*2.6)/13.,edge=smoothstep(.0,.24,c.x); // every column ends at its own step
 float h=.03+max(level,0.)*.42+(c.w-.5)*.02;h=mix(h*.3,h,edge);
 h*=1.-.7*min(vein,1.);
 return vec3(SEA+clamp(h,.002,.495),clamp(max((1.-smoothstep(.0,.13,c.x))*smoothstep(.12,.6,near+vein*2.+(vn(d*9.+uSeed)-.5)*.5),vein),0.,1.),near);}`;
const surface = NOISE + SLOPE + `
void main(){vec3 D=normalize(d),N0=normalize(uM*D),V=normalize(uEye-w),S=uSun*uM;vec4 a=texture(tA,D),b=texture(tB,D);float px=length(fwidth(D)),h=a.a-SEA,mu=dot(N0,uSun),up=high(D,0.),open=hollow(D,up);
 vec4 s=vec4(0);float q=170.,k=.5;for(int i=0;i<3;i++){float keep=1.-smoothstep(.2,.9,px*q);if(keep<=0.)break;s+=(nd(D*q+uSeed)-vec4(0,0,0,.5))*k*keep;q*=2.7;k*=.6;}
 vec3 n=normalize(a.rgb*2.-1.);n=normalize(n-(s.xyz-D*dot(s.xyz,D))*.16);vec3 N=normalize(uM*n);float flat1=smoothstep(.75,.97,dot(n,D));
 vec3 g=mix(uPal[1],uPal[3],flat1)*(.7+.6*vn(D*30.+uSeed)+s.w*.6);vec3 L=normalize(MOON),sun=sunTint(mu)*uSunK;float ml=max(dot(N,L),0.),sh=mu>-.1?lit(D,up,S):1.;
 vec3 c=g*(sun*max(dot(N,uSun),0.)*sh+uFill*(.2+.8*open)*(.12+ml));
 // wet stone mirrors the sky
 float wet=flat1*smoothstep(.35,.65,vn(D*17.+uSeed.zxy)),F=.04+.96*pow(1.-max(dot(N,V),0.),5.);c+=wet*(uFill*.55*F+uFill*pow(max(dot(N,normalize(L+V)),0.),60.)*.7+sun*sh*pow(max(dot(N,normalize(uSun+V)),0.),90.));
 float run=.55+.45*sin(uT*1.1-b.r*22.+vn(D*12.)*7.),j=b.b*b.b;c+=(uGlow[0]*b.b+uGlow[1]*j*1.1+uGlow[2]*j*j*.5)*run*uGlowK*mix(.6,1.,smoothstep(1.5,3.,length(uEye))); // charge runs through the joints
 c+=g*uGlow[1]*b.r*b.r*.6*uGlowK;
 o=vec4(c,1);}`;

/* ---------- columns ---------- */
const COLUMN_V = HEAD + CAM + `layout(location=0) in vec4 aP;layout(location=1) in vec3 aN;layout(location=2) in vec4 iA;layout(location=3) in vec4 iB; // corner (w: 1 on top), normal; foot, height; width, turn, how much thinner on top, glow of the tip
uniform samplerCube tA;out vec3 n,w;out vec4 q;
void main(){vec3 D=normalize(iA.xyz);if(dot(uM*D,uEye)<.93-iA.w){gl_Position=vec4(2,2,2,1);return;} // beyond the horizon
 vec3 T=normalize(cross(vec3(.02,1.,.01),D)),B=cross(D,T);float c=cos(iB.y),s=sin(iB.y);mat3 X=mat3(T*c+B*s,D,B*c-T*s);float r=1.+RELIEF*(max(textureLod(tA,D,2.).a,SEA)-SEA);
 float wide=iB.x*mix(1.,iB.z,aP.w),slant=aP.w*aP.x*iB.x*(.25+.9*fract(iB.y*7.));vec3 p=vec3(aP.x*wide,aP.y*iA.w-(1.-aP.w)*.012+slant,aP.z*wide);
 n=uM*X*normalize(aN+vec3(aN.y*-.5,iB.x*(1.-iB.z)/iA.w*(1.-aN.y),0));w=uM*(D*r+X*p);q=vec4(aP.x*aN.z-aP.z*aN.x,p.y,iA.w,iB.w);gl_Position=uVP*vec4(w,1);}`;
const COLUMN_F = HEAD + NOISE + SLOPE + CAM + LIT + AIR + `in vec3 n,w;in vec4 q;out vec4 o;uniform vec3 uPal[6],uGlow[3],uFill;uniform float uSunK,uT,uGlowK;
void main(){vec3 N=normalize(n),U=normalize(w),v=w-uEye,P=w*uM;float far=length(v),px=length(fwidth(P));v/=far;float mu=dot(U,uSun),t=clamp(q.y/q.z,0.,1.);
 vec4 s=vec4(0);float f=240.,k=.5;for(int i=0;i<3;i++){float keep=1.-smoothstep(.2,.9,px*f);if(keep<=0.)break;s+=(nd(P*f)-vec4(0,0,0,.5))*k*keep;f*=2.6;k*=.6;}
 N=normalize(N-uM*s.xyz*.22);float side=1.-smoothstep(.55,.9,dot(N,U)),band=vn(vec3(q.y*210.,q.z*90.,3.)),ml=max(dot(N,normalize(MOON)),0.);
 vec3 g=mix(uPal[5]*.8,mix(uPal[1],uPal[4],band*.8),side)*(.75+s.w*.8),c=g*(sunTint(mu)*uSunK*max(dot(N,uSun),0.)+uFill*(.12+1.1*ml));
 vec3 H=normalize(normalize(MOON)-v);c+=uFill*(pow(max(dot(N,H),0.),45.)*.35+.35*pow(1.-max(dot(N,-v),0.),4.));
 float tip=q.w*exp(-(1.-t)*max(q.z*70.,5.)),live=.8+.2*sin(uT*1.7+q.z*400.);c+=(uGlow[0]*tip*.5+uGlow[1]*tip*tip*.55+uGlow[2]*pow(tip,5.)*.8)*live*uGlowK;
 c+=g*uGlow[1]*(q.w+.35)*exp(-q.y*60.)*.6; // light from the joints below
 vec4 a=air(v,far,8);o=vec4(c*a.a+a.rgb,1);}`;

/* ---------- thunderclouds ---------- */
const CLOUD_V = HEAD + CAM + `layout(location=0) in vec2 aP;layout(location=1) in vec4 iA;layout(location=2) in vec4 iB; // place, size of its cloud; sideways x and y, size, luck
uniform float uT;out vec2 q;out vec3 w;flat out vec4 id;out float thin;
void main(){q=aP;vec3 D=normalize(iA.xyz),T=normalize(cross(vec3(.02,1.,.01),D)),B=cross(D,T);float a=uT*.02,c=cos(a),s=sin(a);vec2 e=vec2(iB.x*c-iB.y*s,iB.x*s+iB.y*c);
 vec3 at=uM*(D*(1.+${SKY}+iB.w*.03)+T*e.x+B*e.y),V=normalize(uEye-at),N=normalize(at),X=normalize(cross(N,V)),Y=cross(V,X);id=vec4(iB.xyw,iA.w);
 float near=distance(at,uEye);thin=smoothstep(.30,.5,near)*smoothstep(3.6,2.6,length(uEye)); // open where the visitor is, gone from afar
 w=at+(X*aP.x*1.5+Y*aP.y)*iB.z;gl_Position=uVP*vec4(w,1);if(thin<=0.)gl_Position=vec4(2,2,2,1);}`;
const CLOUD_F = HEAD + NOISE + CAM + LIT + kit.NOON + `in vec2 q;in vec3 w;flat in vec4 id;in float thin;out vec4 o;uniform vec3 uFill,uGlow[3],uCloudDay;uniform vec4 uStrike;uniform float uT,uGlowK,uSunK;
vec3 at(vec2 p){return TW*vec3(p*1.3+id.z*9.,id.z*60.+uT*.05);}
float lump(vec3 z){return abs(vn(z)*2.-1.)*.6+abs(vn(TW*z*2.2)*2.-1.)*.28;}
void main(){float r=dot(q,q);if(r>1.)discard;vec3 z=at(q);float n=lump(z),k=smoothstep(.1,.85,1.-r+(n-.33)*1.1)*smoothstep(1.,.6,r)*thin;if(k<.02)discard; // most of a puff is empty
 float n2=lump(at(q+vec2(-.14,.18)));n+=abs(vn(TW*(TW*z)*4.8)*2.-1.)*.15;vec3 U=normalize(w),v=normalize(w-uEye);
 float light=clamp(.45+(n-.07-n2)*1.8+q.y*.4-q.x*.15,0.,1.4),back=pow(max(dot(v,uSun),0.),4.),flash=uStrike.w*exp(-pow(distance(U,uStrike.xyz)*7.,2.));
 vec3 c=uCloudDay*(uFill*(.06+.55*light)+sunTint(dot(U,uSun)+.1)*uSunK*(back*(1.2-k)+.12*light));
 c+=(uGlow[1]*.16*(.6+.4*sin(uT*.7+id.z*30.))+uGlow[2]*flash*.9)*smoothstep(.75,.2,n)*exp(-dot(id.xy,id.xy)*260.)*smoothstep(.4,-.7,q.y+(n-.5))*uGlowK; // lit from inside, below
 if(uNoon>.5)c=mix(c,uCloudDay*(.5+.6*light),.55);o=vec4(c,k*.82*(1.-faded()*.65));}`;

/* ---------- lightning ---------- */
// a bolt runs from the cloud to the tip; a branch leaves it on the way and ends in the air
const SEG = 48;
const BOLT_V = HEAD + NOISE + CAM + `layout(location=0) in vec2 aP;layout(location=1) in vec4 iA;layout(location=2) in vec4 iB; // place, height of its tip; where a branch leaves (0: the bolt itself), luck, importance, number of the place
uniform samplerCube tA;uniform float uT,uPx,uHit;uniform vec2 uRes;out float e,t,power;
vec3 shake(float x,float s){vec3 p=vec3(x*3.5,s*31.,uT*.35);return (vec3(vn(p),vn(p+9.),vn(p+21.))-.5)*.05+(vec3(vn(p*vec3(4.3,1.,2.)+3.),vn(p*vec3(4.3,1.,2.)+14.),vn(p*vec3(4.3,1.,2.)+27.))-.5)*.022+(vec3(vn(p*vec3(15.,1.,3.)+3.),vn(p*vec3(15.,1.,3.)+14.),vn(p*vec3(15.,1.,3.)+27.))-.5)*.008;}
vec3 main1(float x){vec3 D=normalize(iA.xyz);float foot=RELIEF*(max(textureLod(tA,D,2.).a,SEA)-SEA)+iA.w,len=${SKY}-foot;vec3 s=shake(x*len*7.,iB.w);s-=D*dot(s,D)*.75; // it wanders sideways, hardly ever up again
 return D*(1.+mix(${SKY},foot,x))+s*(.25+len*5.)*smoothstep(0.,.12,1.-x)*(.35+.65*smoothstep(0.,.3,x));}
vec3 at(float x){if(iB.x<=0.)return main1(x);vec3 D=normalize(iA.xyz),o=normalize(shake(iB.y*9.,iB.y+3.)+1e-5),from=main1(iB.x);o=normalize(o-D*dot(o,D)*.6-D*.7);return from+o*x*(.025+.04*iB.y)*(1.3-iB.x)+shake(x*.5+iB.y*5.,iB.y+7.)*x*.6;}
void main(){t=aP.x;e=aP.y;vec4 p=uVP*vec4(uM*at(t),1),q=uVP*vec4(uM*at(t+.02),1);vec2 k=normalize((q.xy/q.w-p.xy/p.w)*uRes+1e-5);
 float hit=abs(iB.w-uHit)<.5?1.:0.,far=smoothstep(3.2,1.8,length(uEye)),wide=(iB.x>0.?5.*(1.-t*.7):8.)*(.5+.35*iB.z)*(1.+hit)*mix(.35,1.,far);
 power=(mix(.45,.20,far)*iB.z*smoothstep(.25,.75,vn(vec3(uT*.23,iB.w*7.,1.)))+hit*2.)*(iB.x>0.?.6*(1.-t):1.);p.xy+=vec2(-k.y,k.x)/uRes*2.*e*uPx*wide*p.w;gl_Position=p;}`;
const BOLT_F = HEAD + `in float e,t,power;out vec4 o;uniform vec3 uGlow[3];uniform float uGlowK,uStrength;void main(){float x=e*e;o=vec4((uGlow[2]*exp(-x*60.)*1.5+uGlow[1]*exp(-x*7.)*(1.-x)*.35)*(power>.7?power*uStrength:power)*uGlowK,0);}`;

/* ---------- geometry ---------- */
const prism = (() => { // six sides and a top
  const o = [], at = i => [cos(i*PI/3), sin(i*PI/3)], put = (x, y, z, n) => o.push(x, y, z, y, ...n);
  for (let i = 0; i < 6; i++) {
    const [a, b] = at(i), [c, d] = at(i + 1), n = [(a + c)/1.732, 0, (b + d)/1.732];
    for (const [x, y, z] of [[a, 0, b], [a, 1, b], [c, 1, d], [a, 0, b], [c, 1, d], [c, 0, d]]) put(x, y, z, n); for (const [x, z] of [[0, 0], [c, d], [a, b]]) put(x, 1, z, [0, 1, 0]);
  }
  return kit.buffer(new Float32Array(o));
})();
const strip = kit.buffer(new Float32Array(Array.from({length: (SEG + 1)*2}, (_, i) => [(i >> 1)/SEG, i & 1 ? 1 : -1]).flat()));
const column = program(COLUMN_V, COLUMN_F), cloud = program(CLOUD_V, CLOUD_F), bolt = program(BOLT_V, BOLT_F);
let columns, clouds, bolts, targets = [];

function build(places, rnd) {
  const rows = [], puffs = [], rays = []; targets = places.filter(p => p.size > .3).sort((a, b) => b.size - a.size).slice(0, small ? 14 : 24);
  for (const p of places) {
    const h = tall(p), size = p.name ? p.size : 0, e = norm([p.d[2], .001, -p.d[0]]), k = [p.d[1]*e[2] - p.d[2]*e[1], p.d[2]*e[0] - p.d[0]*e[2], p.d[0]*e[1] - p.d[1]*e[0]];
    const wide = .0026 + .0022*size, step = wide*1.86, rings = Math.ceil((p.name ? 3.4 + 4.6*size : 2.4)*(small ? .8 : 1)); p.top = p.foot + h + .01;
    // columns in a honeycomb, highest in the middle
    for (let i = -rings; i <= rings; i++) for (let j = -rings; j <= rings; j++) {
      const x = (i + j/2)*step, y = j*.866*step, r = Math.hypot(x, y)/(rings*step); if (r > 1) continue;
      const peak = r < .01, high = peak ? h : h*(.80*Math.exp(-r*(3.4 + size))*(.55 + .75*rnd()) + .10*(1 - r)*rnd()); if (high < .0025) continue;
      rows.push(...norm(p.d.map((v, a) => v + e[a]*x + k[a]*y)), high, wide*(peak ? 1.15 : 1.04), .3 + (rnd() < .5 ? 0 : PI/3), peak ? .10 : .97 - .55*high/h*rnd(), p.name && peak ? .55 + .45*size : 0);
    }
  }
  targets.forEach((p, i) => {
    const wide = .035 + .06*p.size; for (let j = 0, n = Math.round((6 + 7*p.size)*(small ? .6 : 1)); j < n; j++) { const a = rnd()*2*PI, r = wide*rnd()**.6; puffs.push(...p.d, wide, cos(a)*r, sin(a)*r, .026 + .032*rnd(), rnd()); }
    for (let j = 0; j < 5; j++) rays.push(...p.d, tall(p), j ? .15 + .62*rnd() : 0, rnd(), p.size, i);
  });
  columns = copies(prism, [4, 3], rows, [4, 4]); clouds = copies([-1, -1, 1, -1, -1, 1, 1, 1], [2], puffs, [4, 4]); bolts = copies(strip, [2], rays, [4, 4]);
}
// Which place is struck now, and how bright: one stroke every 1.7 seconds, so there are never three flashes in a second.
const EVERY = 1.7;
function stroke(time) {
  if (calm.matches || !targets.length) return [-1, 0]; const n = Math.floor(time/EVERY), t = time/EVERY - n;
  return [Math.floor((n*.618034 % 1)**1.5*targets.length), Math.min(t*18, 1)*Math.exp(-t*4.5)];
}
return {
  sites: {reach: p => .016 + tall(p)*.62, gap: p => .064 + .05*p.size**2, small: named => named + 190, smallGap: .03, cluster: [.6, .4], arrange: places => apart(places, (p, q) => .045 + .03*(p.size + q.size))},
  ground, surface, build,
  solid(time) { const u = use(column); cubes(u); gl.uniform1f(u.uT, time); gl.bindVertexArray(columns.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 54, columns.n); },
  over(time) {
    const [hit, strength] = stroke(time); let u = use(cloud); gl.uniform1f(u.uT, time); // the space of the clouds is that of the camera
    const m = targets[hit]; gl.uniform4f(u.uStrike, ...(m ? kit.turned(m.d) : [0, 0, 1]), strength); gl.bindVertexArray(clouds.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, clouds.n);
    if (calm.matches) return; // no lightning for those who asked for less motion
    gl.blendFunc(gl.ONE, gl.ONE); u = use(bolt); cubes(u); gl.uniform1f(u.uT, time); gl.uniform1f(u.uHit, hit); gl.uniform1f(u.uStrength, strength*1.6); gl.uniform2f(u.uRes, ...kit.size); gl.uniform1f(u.uPx, kit.size[1]/860);
    gl.bindVertexArray(bolts.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SEG + 1)*2, bolts.n); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  },
};
};
