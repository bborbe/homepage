// The form "island": every place is an island risen from the sea. The more it is used the larger it is, with a mountain in
// the middle; small ones are atolls and sandbanks. Beaches, reefs, waves and sun glint are drawn by the shader of the ground.
(window.FORMS ||= {}).island = kit => {
'use strict';
const {gl, HEAD, NOISE, CAM, LIT, GROUND, program, copies, use, cubes, norm} = kit;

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
   up=R*3.6*(.35+.65*p.size)*(pow(in1,1.55)*(.35+1.15*g)+.10*in1);green=max(green,smoothstep(.08,.3,in1));
  }else if(p.luck<.8){float gap=vn(normalize(o)*1.9+p.luck*90.);s=abs(r-.78)-.17*smoothstep(.3,.5,gap);up=.02*smoothstep(0.,-.1,s);green=max(green,smoothstep(-.03,-.1,s)*.8);} // an atoll
  else{s=max(r-.95,.8-length(o-turn*.62));up=.012*smoothstep(0.,-.12,s);} // a sandbank
  float at=s*R;beach=min(beach,at);
  float floorOf=-.004-.16*smoothstep(0.,.022,at)-.4*smoothstep(.01,.05,at);
  h=max(h,at<0.?.004+min(-at*2.4,.018)+up:floorOf);}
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
 vec3 sky=mix(uFill*.10,uFill*.55,day);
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
  vec3 body=mix(uSea[1],uSea[0],1.-exp(-depth*11.));body=mix(uPal[0]*.75,body,smoothstep(0.,.035,depth+f*.02));
  float low=dot(reflect(-V,N),N0);vec3 mirror=mix(uFill*1.15,uFill*vec3(.25,.42,.6),smoothstep(0.,.5,low))*mix(.09,1.,day);
  c=body*(sun*(.25+.75*max(dot(N0,uSun),0.))*mix(.6,1.,shade)+sky)*(1.-F)+mirror*F;
  float m=.0022+k.w*1.4;vec3 H=normalize(uSun+V);float e=max(dot(N,H),0.),t=(1.-e*e)/(e*e*m);
  c+=sunTint(mu+.05)*exp(-t)/(m*60.)*.55*shade*(.25+F);
  // breaking waves: lines that run up the beach, a reef further out, and a few whitecaps
  float n=vn(D*260.+vec3(0,uT*.05,0)),n2=vn(D*900.-uT*.12),run=fract(off*150.+uT*.16+n*.35+f),line=smoothstep(.25,.0,run)*smoothstep(.014,.002,off);
  float reef=exp(-sq((off-.0125-f*.006)/.0011))*smoothstep(.42,.62,vn(D*48.+uSeed)),foam=max(max(line*.9,smoothstep(.0022,.0,off+.0012*n2)),reef*.8)*smoothstep(.2,.65,n2+.18);
  foam=max(foam,smoothstep(.80,.92,vn(D*340.+uT*.03)*.6+n2*.4)*.35*step(.02,off));
  c=mix(c,vec3(.95,1.,1.)*(sun*max(mu+.1,0.)*shade+sky*1.1),clamp(foam,0.,.92));
  if(sea<1.){c=mix(c*0.+c,c,sea);}
 }
 o=vec4(c,1);}`;

function build(places) {
  const {uRelief} = kit.world.u;
  for (const p of places) p.top = Math.min(.495*uRelief, p.name ? p.reach*3.6*(.35 + .65*p.size)*uRelief + .004 : .004);
}
return {
  sites: {reach: p => p.name ? .017 + .047*p.size : .006 + .009*p.luck, gap: p => .066 + .05*p.size, small: named => named + 190, smallGap: .045},
  ground, surface, build,
};
};
