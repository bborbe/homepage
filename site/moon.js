// The Impressum lives on a moon: this file has the moon itself, the flight there and back, and the routing.
// 1. page: which URL shows what, history, focus, and /impressum opened directly
// 2. flight: one number p from 0 (planet) to 1 (moon) drives the camera
// 3. moon: craters are baked into two cubemaps when a flight starts, fine detail is added while drawing
// planet.js calls window.MOON(kit) once WebGL works. Without that call every link stays a plain link.
(() => {
'use strict';
const root = document.documentElement, $ = id => document.getElementById(id);
const onMoon = () => /\/impressum(\.html)?\/?$/.test(location.pathname);
const local = location.protocol === 'file:', direct = onMoon();
const footerLink = () => document.querySelector('footer a[href*="impressum"]');
let homeTitle = document.title;
const moonTitle = 'Imprint · Benjamin Borbe';

// from disk there is no server that maps /impressum to impressum.html, so link the files themselves
if (local) {
  const a = footerLink(), back = document.querySelector('#impressum .back');
  if (a) a.href = 'impressum.html';
  if (back) back.href = 'index.html';
}

/* ---------- page ---------- */
function rest(on) { // the homepage behind the moon is really gone, not only transparent
  for (const el of document.querySelectorAll('body>main,body>footer')) el.inert = on;
  root.classList.toggle('away', on);
}
// /impressum opened directly: the text is already there, fetch the homepage and put it behind the moon
async function graft() {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return;
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  const res = await fetch('/'); if (!res.ok) return;
  const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  const parts = [...doc.querySelectorAll('.sky,body>main,body>footer')];
  if (!parts.some(e => e.querySelector('#planet'))) return;
  homeTitle = doc.title;
  document.body.prepend(...parts.map(e => document.adoptNode(e)));
  rest(true);
  for (const {attributes: {src}} of doc.scripts) if (src && !src.value.includes('moon.js')) {
    const s = document.createElement('script'); s.src = src.value; s.async = false; document.body.append(s);
  }
}

window.MOON = kit => {
  const {gl, canvas, calm, small, HEAD, NOISE, FACEDIR, FSQ, CAM, program, cubemap, unit, use, mesh, empty, wake} = kit;
  const text = $('impressum'), title = text?.querySelector('h1'), back = text?.querySelector('.back'), link = footerLink();
  if (!text || !link || local) return null;
  let P;
  try { P = {bake: program(FSQ, BAKE(HEAD, NOISE, FACEDIR)), moon: program(MOONV(HEAD, CAM), MOONF(HEAD, NOISE, CAM))}; }
  catch (e) { console.error('Moon shaders failed, the Impressum stays a normal page.', e); return null; }

  /* ---------- flight ---------- */
  const THERE = 3.7, HOME = 3.1; // seconds
  let want = direct, p = want ? 1 : 0, v = 0, last = 0, late = 0, shown = want, scrolled = 0; // late: how far the flight is behind the clock
  const here = Math.random().toString(36).slice(2); // marks history entries made by this document
  let search = location.search; // the planet in memory decides, not the history entry

  function show() { // arrival at either end
    if (shown === want) return; shown = want;
    if (want) { text.hidden = text.inert = false; text.offsetWidth; root.classList.remove('flying'); title.focus({preventScroll: true}); }
    else {
      text.hidden = true; rest(false); root.classList.remove('flying');
      scrollTo({top: scrolled, behavior: 'instant'});
      const r = link.getBoundingClientRect(), h = document.querySelector('body>main h1');
      if (r.top < innerHeight && r.bottom > 0) link.focus({preventScroll: true});
      else if (h) { h.tabIndex = -1; h.focus({preventScroll: true}); }
    }
  }
  function go(moon) {
    if (want === moon) return; want = moon; last = late = 0;
    if (moon && !root.classList.contains('away')) scrolled = scrollY;
    document.title = moon ? moonTitle : homeTitle;
    if (moon) rest(true);
    text.inert = true; root.classList.add('flying');
    if (moon) text.hidden = true;
    if (shown === want) shown = !want; // turned round before anything was shown
    if (calm.matches || gl.isContextLost()) { p = want ? 1 : 0; v = 0; show(); }
    wake();
  }
  const url = path => path + search;
  link.addEventListener('click', e => {
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || gl.isContextLost()) return;
    e.preventDefault(); if (want) return;
    search = location.search; history.pushState({moon: here, own: history.state?.own}, '', url('/impressum')); go(true);
  });
  const home = () => {
    if (!want) return;
    if (history.state?.moon === here) history.back(); else history.pushState({own: history.state?.own ?? !search}, '', url('/')); // own: see the start of planet.js
    go(false);
  };
  back.addEventListener('click', e => {
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || gl.isContextLost()) return;
    e.preventDefault(); home();
  });
  addEventListener('keydown', e => { if (e.key === 'Escape' && want && !e.defaultPrevented) { e.preventDefault(); home(); } });
  addEventListener('popstate', () => {
    if (location.search !== search) history.replaceState(history.state, '', location.pathname + search + location.hash);
    go(onMoon());
  });
  document.addEventListener('click', () => { search = location.search; }); // "New planet" has just changed the seed
  canvas.addEventListener('webglcontextlost', () => { p = want ? 1 : 0; show(); });

  /* ---------- camera ---------- */
  const {sin, cos, sqrt, max, min, PI} = Math, Y = [0, 1, 0];
  const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2], len = a => sqrt(dot(a, a));
  const add = (a, b, k = 1) => [a[0]+b[0]*k, a[1]+b[1]*k, a[2]+b[2]*k], norm = a => { const l = len(a) || 1; return a.map(x => x/l); };
  const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const mix = (a, b, t) => a + (b - a)*t, mixv = (a, b, t) => a.map((x, i) => mix(x, b[i], t)), clamp = (x, a, b) => min(max(x, a), b);
  const ease = t => { t = clamp(t, 0, 1); return t*t*(3 - 2*t); };
  const spin = (k, a) => { const c = cos(a), s = sin(a), [x, y, z] = k, t = 1 - c; return [c+x*x*t, y*x*t+z*s, z*x*t-y*s, x*y*t-z*s, c+y*y*t, z*y*t+x*s, x*z*t+y*s, y*z*t-x*s, c+z*z*t]; };
  // camera basis that puts the world origin, the planet, at screen position (x, y)
  const aim = (eye, up, x, y, tx, ty) => {
    const f = norm(eye.map(a => -a)), r = norm(cross(f, up)), u = cross(r, f);
    const F = norm(add(add(f, r, -x*tx), u, -y*ty)), R = norm(cross(F, up)); return {F, R, U: cross(R, F)};
  };
  const RADIUS = .27;
  let centre = [0, 0, 9], near = .05;
  function camera(cam, asp, tall) {
    if (!p) return;
    const q = ease(p), [tx, ty, sx, sy] = cam.lens;
    // landing place: low over the moon, close to where day ends, the planet above the horizon
    const B = [-2.3, 1.3, 11.4], toP = norm(B.map(a => -a)), side = norm(cross(toP, Y)), over = cross(side, toP);
    const lean = mix(.1, -.08, tall), dip = mix(-.24, -.27, tall), low = mix(.13, .16, tall), end = [mix(.46, .1, tall), mix(.34, .03, tall)];
    const a = add(over.map(x => x*cos(lean)), side, sin(lean)), up = norm(add(a.map(x => x*cos(dip)), toP, sin(dip)));
    centre = add(B, up, -RADIUS*(1 + low));
    // half way: behind the moon, with the whole moon and the planet in one picture
    const wide = [mix(.5, .2, tall), mix(.42, .4, tall)], far = mix(1.35, 2.6, tall), v = aim(B, Y, ...wide, tx, ty);
    const C = add(centre, add(add(v.F, v.R, mix(-.34, -.25, tall)*tx), v.U, mix(-.3, -.4, tall)*ty), -far);
    const A = cam.eye, K = .55, one = q < K, k = one ? q/K : (q - K)/(1 - K), k2 = k*k, k3 = k2*k;
    const mid = add(add([0, 0, 0], v.R, -1.1), v.U, .5), from = one ? [.6, .4, 13] : mid, to = one ? mid : add(toP, up, -.5);
    const pos = one ? [A, C] : [C, B], hermite = (x, y, m, n) => (2*k3 - 3*k2 + 1)*x + (k3 - 2*k2 + k)*m + (3*k2 - 2*k3)*y + (k3 - k2)*n;
    const eye = A.map((_, i) => hermite(pos[0][i], pos[1][i], from[i], to[i]));
    const see = one ? mixv([sx, sy], wide, ease(k)) : mixv(wide, end, ease(k)), shift = [sx*(1 - q), sy*(1 - q)];
    const roll = .16*sin(PI*q)**2, tilt = add(over, side, roll - .03*q), w = ease(p/.3);
    const t = aim(eye, norm(mixv(Y, tilt, q)), see[0] - shift[0], see[1] - shift[1], tx, ty);
    const F = norm(mixv(cam.F, t.F, w)), R = norm(cross(F, mixv(cam.U, t.U, w))), U = cross(R, F);
    // the near plane follows the ground, the far plane has to hold the whole trip
    near = clamp(min(len(add(eye, centre, -1)) - RADIUS*1.03, len(eye) - 1.1)*.5, .003, .05);
    const f = 40, z = -(f + near)/(f - near), zt = -2*f*near/(f - near), e = [-dot(R, eye), -dot(U, eye), dot(F, eye)], VP = [];
    for (let c = 0; c < 4; c++) { const x = c < 3 ? R[c] : e[0], y = c < 3 ? U[c] : e[1], d = c < 3 ? -F[c] : e[2]; VP.push(x/tx - shift[0]*d, y/ty - shift[1]*d, z*d + (c === 3 ? zt : 0), -d); }
    Object.assign(cam, {eye, R, U, F, VP, lens: [tx, ty, ...shift], roll: side});
  }

  /* ---------- moon ---------- */
  const SIZE = small ? 768 : 1536, tex = [], fbo = gl.createFramebuffer(); let baked = 0;
  function bake() { // six faces of relief, then six of colour
    const kind = baked < 6 ? 0 : 1, size = kind ? SIZE/2 : SIZE; tex[kind] ||= cubemap(size, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + baked%6, tex[kind], 0);
    gl.viewport(0, 0, size, size); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.useProgram(P.bake.p); gl.uniform3f(P.bake.u.uSeed, 31.7, 12.4, 57.1); gl.uniform1i(P.bake.u.uFace, baked%6); gl.uniform1i(P.bake.u.uKind, kind);
    gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (++baked % 6 === 0) { gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex[kind]); gl.generateMipmap(gl.TEXTURE_CUBE_MAP); }
  }
  function draw(cam, time) {
    if (!p || baked < 12) return;
    gl.disable(gl.BLEND); gl.depthMask(true); gl.enable(gl.CULL_FACE); gl.frontFace(gl.CCW);
    const u = use(P.moon);
    unit(0, gl.TEXTURE_CUBE_MAP, tex[0], u.tH); unit(1, gl.TEXTURE_CUBE_MAP, tex[1], u.tC);
    gl.uniform3f(u.uSeed, 31.7, 12.4, 57.1); gl.uniform4f(u.uBall, ...centre, RADIUS);
    gl.uniformMatrix3fv(u.uTurn, false, spin(cam.roll, .3*sin(time*.04))); // the ground drifts by, as if in orbit
    gl.bindVertexArray(mesh.vao); gl.drawElements(gl.TRIANGLES, mesh.n, gl.UNSIGNED_INT, 0);
  }
  function tick(now) { // true while another frame is needed
    const real = last ? (now - last)/1000 : .016, dt = min(real, .25), end = want ? 1 : 0; last = now;
    if ((late += real - dt) > 1) p = end; // no picture skips more than a quarter of a second; who falls behind by a whole one is there at once
    if (p !== end) {
      const speed = want ? 1/THERE : -1/HOME; v += (speed - v)*min(1, dt*9); p = clamp(p + v*dt, 0, 1); // turning round is a curve, not a jump
      if (want ? p > .88 : p < .1) show();
      if (!want && p < .8) text.hidden = true;
    } else { v = 0; show(); } // show: a flight can end before its first frame
    // most visitors never come here, so the moon exists only during the trip: one face per frame, or more if the pictures are slow: all are there long before it comes into view
    if (p) do if (baked < 12) bake(); while (baked < 12 && baked < p*60);
    else if (baked) { tex.forEach(t => gl.deleteTexture(t)); tex.length = baked = 0; }
    return p !== end;
  }
  if (direct) { rest(true); scrolled = 0; }
  return {camera, draw, tick, zoom: s => mix(s, 1, ease(p/.35)), get away() { return want || p > 0; }};
};

/* ---------- shaders ---------- */
// layers of craters: xyz is the slope, w the height
const CRATERS = `
const float TALL=.03;
vec4 craters(vec3 p,float keep,float deep){ivec3 c=ivec3(floor(p));vec3 f=fract(p);vec4 s=vec4(0);
 for(int z=-1;z<2;z++)for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){ivec3 k=c+ivec3(x,y,z);
  float a=hash(k+ivec3(19,7,3));if(a>keep)continue;
  float R=mix(.16,.5,pow(a/keep,2.5));vec3 q=f-vec3(x,y,z)-.15-.7*hash3(k);float l=length(q),e=l/R;if(e>1.8)continue;
  float h,g,old=mix(.25,1.25,hash(k+ivec3(2,41,8)));if(e<1.){h=-1.+1.35*e*e*e;g=4.05*e*e;if(h<-.72){h=-.72;g=0.;}}else{float t=(1.8-e)/.8;h=.35*t*t*t;g=-1.31*t*t;}
  if(R>.33){float b=exp(-e*e*70.);h+=.4*b;g-=56.*e*b;}
  s+=vec4(q/max(l,1e-4)*g,h*R)*deep*old;}
 return s;}
float maria(vec3 d){return smoothstep(.485,.555,fbm(d*1.25+uSeed,4)+(fbm(d*8.+uSeed,5)-.5)*.16);}
`;
const BAKE = (HEAD, NOISE, FACEDIR) => HEAD + NOISE + FACEDIR + CRATERS + `
in vec2 uv;out vec4 o;uniform int uKind;
float land(vec3 d,float m){return (fbm(d*3.1+uSeed.yzx,6)-.5)*mix(.05,.012,m)-m*.012+(fbm(d*21.+uSeed.zxy,4)-.5)*mix(.006,.0016,m);}
void main(){vec3 d=faceDir(uv*2.-1.);float m=maria(d);
 if(uKind==1){ // colour: brightness, maria, and rays of young craters
  float ray=0.;for(int i=0;i<14;i++){vec3 c=normalize(hash3(ivec3(i,5,77))-.5);float r=.02+.035*hash(ivec3(i,9,4)),l=length(d-c);
   vec3 t=normalize(d-c);float s=pow(vn(t*7.+float(i)*9.),3.)*2.2;ray+=(s*exp(-l/(r*5.))+1.2*exp(-l*l/(r*r*2.)))*step(l,1.2);}
  float a=mix(.5,.17,m)*(.72+.56*fbm(d*12.+uSeed,6));o=vec4(a,m,clamp(ray*.5,0.,1.),1);return;}
 float e=.0012,h=land(d,m);vec3 t=normalize(abs(d.y)<.9?cross(vec3(0,1,0),d):cross(vec3(1,0,0),d)),b=cross(d,t);
 vec3 g=(t*(land(normalize(d+t*e),m)-h)+b*(land(normalize(d+b*e),m)-h))/e;
 float f=2.3;for(int i=0;i<7;i++){vec4 c=craters(d*f+uSeed+float(i)*3.7,mix(.62,.2,m)*(i<2?.7:1.),.2-.012*float(7-i));g+=c.xyz;h+=c.w/f;f*=1.93;}
 g-=d*dot(g,d);o=vec4(normalize(d-g)*.5+.5,clamp(.5+h/(2.*TALL),0.,1.));}`;
const MOONV = (HEAD, CAM) => HEAD + CAM + `layout(location=0) in vec3 aP;uniform samplerCube tH;uniform vec4 uBall;uniform mat3 uTurn;out vec3 d,w;
void main(){vec3 n=normalize(aP);d=n;w=uBall.xyz+uTurn*n*uBall.w*(1.+.03*(textureLod(tH,n,1.).a*2.-1.));gl_Position=uVP*vec4(w,1);}`;
const MOONF = (HEAD, NOISE, CAM) => HEAD + NOISE + CAM + CRATERS + `in vec3 d,w;out vec4 o;uniform samplerCube tH,tC;uniform vec4 uBall;uniform mat3 uTurn;
void main(){vec3 D=normalize(d),S=uSun*uTurn,V=normalize(uEye-w)*uTurn;vec4 a=texture(tH,D);vec3 c=texture(tC,D).rgb;
 float px=length(fwidth(D)),f=330.;vec3 N=normalize(a.rgb*2.-1.),g=vec3(0);float grain=0.;
 for(int i=0;i<3;i++){float k=1.-smoothstep(.1,.35,px*f);if(k<=0.)break;g+=craters(D*f+uSeed,mix(.55,.3,c.g),.13).xyz*k;
  vec3 q=D*f*1.7;float n=vn(q);g+=(vec3(vn(q+vec3(.2,0,0)),vn(q+vec3(0,.2,0)),vn(q+vec3(0,0,.2)))-n)*5.*.16*k;grain+=(n-.5)*k;f*=2.4;}
 N=normalize(N-(g-D*dot(g,D)));
 // march towards the sun: long crater shadows, and the ball shades itself
 vec3 P0=D*(1.+TALL*(a.a*2.-1.)+.0006);float lit=1.,t=.003*(.7+.6*hash(ivec3(gl_FragCoord.xy,3)));
 for(int i=0;i<18;i++){vec3 q=P0+S*t;float r=length(q);if(r>1.+TALL)break;lit=min(lit,.5+(r-1.-TALL*(textureLod(tH,q,0.).a*2.-1.))/t*22.);t*=1.34;}
 lit=smoothstep(0.,1.,lit);
 float m0=max(dot(N,S),0.),m=max(dot(N,V),.05),alb=(c.r+c.b*.3)*(1.+grain*.25);
 vec3 col=alb*mix(vec3(1.,.97,.92),vec3(.93,.97,1.),c.g)*lit*(m0/(m0+m)*.8+m0*.7)*1.15;
 vec3 E=normalize(-w)*uTurn;col+=alb*vec3(.10,.17,.28)*(.09+max(dot(N,E),0.)*.35);
 o=vec4(col,1);}`;

if (direct && !local && !$('planet')) graft().catch(e => console.warn('No flight, the Impressum stays a normal page.', e));
})();
