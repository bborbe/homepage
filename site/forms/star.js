// A world that is no planet: a spiral galaxy in which every place is a star or a planet of its own.
// 1. places: the arms are a formula, and related places get sites next to each other in them
// 2. camera: low over the disc, the whole disc from above, and gently closer to a place that is selected
// 3. draw: a cloud of light and dust, marched in a smaller picture; star points; bodies as spheres computed per pixel
// It is the form "star", see docs/architecture.md, but one with a camera() of its own. planet.js then asks this object instead of
// its sphere: where is a place on the screen, how does a drag turn the world, which way does a link take.
// Coordinates: the disc lies in the plane y = 0 around the origin, RADIUS wide. M turns it into the space of the camera.
(() => {
'use strict';
const RADIUS = 2.4, WIND = 3.3, EDGE = 1.12; // WIND: how tightly the arms are wound; EDGE: half width of the map in radii

(window.FORMS ||= {}).star = kit => {
  const {gl, canvas, calm, small, HEAD, NOISE, NOON, FSQ, CAM, program, buffer, attrib, unit, use, target, empty, stage, order, random, dot, norm, cross, mix, clamp, rot, mul3, app, back} = kit;
  const {sin, cos, sqrt, max, min, abs, floor, log, tan, PI} = Math;
  const add = (a, b, k = 1) => [a[0] + b[0]*k, a[1] + b[1]*k, a[2] + b[2]*k];
  const P = {
    map: program(FSQ, MAP(HEAD, NOISE)), grain: program(FSQ, GRAIN(HEAD, NOISE)), cloud: program(FSQ, CLOUD(HEAD, NOON)), lay: program(FSQ, LAY(HEAD)),
    star: program(STARV(HEAD, CAM), STARF(HEAD)), orbit: program(ORBITV(HEAD, CAM), ORBITF(HEAD)), body: program(BODYV(HEAD, CAM), BODYF(HEAD, NOISE)),
  };

  /* ---------- places ---------- */
  const armAngle = r => WIND*log(r/.1); // r as a share of the radius; the shader of the map uses the same line
  let bodies = [], suns = 0;
  // A site is a point in an arm. Every place takes the free site closest to those it belongs to.
  function settle(seed) {
    const rnd = random(seed), gauss = () => rnd() + rnd() + rnd() - 1.5, n = order.length, tight = min(1, sqrt(240/max(n, 1))), home = new Map(), taken = []; order.forEach(p => { p.d = null; p.foot = p.top = 0; });
    const site = (r, arm) => { const a = armAngle(r) + arm*PI/2 + gauss()*(arm % 2 ? .2 : .42); return [cos(a)*r*RADIUS, gauss()*.07, sin(a)*r*RADIUS]; };
    let sites = Array.from({length: max(5000, n*8)}, () => site(.24 + .68*rnd()**.8, rnd() < .8 ? 2*floor(rnd()*2) : 1 + 2*floor(rnd()*2)));
    const start = site(.55, 0), most = log(1 + max(1, ...order.map(p => p.linkedBy.length)));
    bodies = []; suns = 0;
    order.forEach((p, i) => {
      const size = log(1 + p.linkedBy.length)/most, uses = min(p.links.length/12, 1); p.size = size;
      p.r = (size ? .012 + .032*size**1.4 : .006 + .005*uses + .003*rnd()) * sqrt(tight);
      const near = [...p.links, ...p.linkedBy].filter(q => q.d).slice(0, 6).map(q => q.d); if (home.has(p.group)) near.push(home.get(p.group), home.get(p.group));
      const wish = i === 0 ? start : near.length ? near.reduce((a, b) => add(a, b, 1/near.length), [0, 0, 0]) : sites[floor(rnd()*sites.length)] || start;
      let best = null, far = 1e9;
      for (const s of sites) { const k = add(s, wish, -1), l = dot(k, k); if (l < far && taken.every(t => { const e = add(s, t.d, -1); return dot(e, e) > ((.095 + (p.r + t.r)*2.4)*tight)**2; })) { far = l; best = s; } }
      if (!best) { p.d = null; return; } // no room left: the page still has its link
      const gap = ((.095 + p.r*2.4)*tight)**2; sites = sites.filter(s => { const e = add(s, best, -1); return dot(e, e) > gap; }); // nobody else will fit there
      p.d = best; taken.push(p); if (p.group && !home.has(p.group)) home.set(p.group, best);
      p.tip = add(best, [0, p.r, 0]); // tells the rings of arcs.js how wide they are
      form(p, size, uses, rnd);
    });
  }
  // What a place looks like. `tone` is a row of the palette uTone in worlds.js and decides the surface, see BODYF.
  function form(p, size, uses, rnd) {
    const pick = list => list[floor(rnd()*list.length)], sun = size > .5 || !size && uses < .3 && rnd() < .5, tilt = rnd()*6.3, lean = .1 + rnd()*.45;
    const body = {place: p, r: p.r, tone: sun ? pick([0, 0, 0, 1, 1, 2, 2]) : size ? pick([3, 4, 5, 3, 9]) : pick([4, 6, 6, 7, 8, 9, 10, 11]), ring: 0, spin: rnd()*9, axis: norm([sin(tilt)*lean, 1, cos(tilt)*lean]), sun, moons: []};
    if (!sun && (body.tone === 5 || size && rnd() < .3 || rnd() < .06)) body.ring = 1.9 + rnd()*.5;
    const n = sun ? size > .5 ? 2 + floor(rnd()*3.9) : rnd() < .4 ? 1 : 0 : size ? 1 + floor(rnd()*2) : rnd() < .3 ? 1 : 0; let at = body.ring ? body.ring + .4 : sun ? 1.75 : 1.7;
    for (let i = 0; i < n; i++) { at += .3 + rnd()*.45; body.moons.push({at, r: p.r*(sun ? .09 + rnd()*.13 : .12 + rnd()*.1), a: rnd()*6.3, speed: (sun ? .5 : .8)/at**1.5, tone: pick(sun ? [3, 4, 6, 7, 8, 9, 10] : [6, 7, 7]), spin: rnd()*9}); at += .1; }
    if (sun) suns++; bodies.push(body);
  }

  /* ---------- camera ---------- */
  // The camera always looks along -z; the galaxy is turned and moved in front of it.
  let turned = 0, lift = 0, M = [1,0,0,0,1,0,0,0,1], cam = null, home = null, first = null, drift = [0, 0, 0], speed = [0, 0, 0], goal = [0, 0, 0], wanted = null, idle = 0;
  const wide = () => 1 - clamp((1.15 - canvas.width/canvas.height)/.6, 0, 1);
  const ray = (x, y, [tx, ty, sx, sy]) => [(x*2 - 1 - sx)*tx, (1 - y*2 - sy)*ty, -1]; // through a point of the screen, one deep
  const close = () => min(Math.hypot(...drift)*1.3, 1); // how far the camera has gone towards a place
  const whole = () => mix(.60, .74, wide()); // where the middle of the galaxy stands from afar
  const side = W => norm(mix3([-.62, 0, .78], [-.2, 0, .98], 1 - W)); // from the core to the pivot
  const LOW = .30, HIGH = .92, ROLL = .16;
  function camera(s, look, start) {
    const W = wide(), asp = canvas.width/canvas.height, T = tan(mix(.46, .40, W)), lens = [T*asp, T, 0, 0];
    const front = stage.front, tilt = clamp(mix(LOW, HIGH, s) + (start ? 0 : lift - .05*close()*(1 - s)), .14, 1.45), frame = mul3(rot([0, 0, 1], ROLL*(1 - s*.4)), rot([1, 0, 0], tilt));
    const flat = side(W), spot = first ? Math.hypot(first[0], first[2]) : RADIUS*.55; // the first place in front, the core behind it to the right
    const pivot = flat.map(v => v*spot*(1 - s)); if (first) pivot[1] = first[1]*(1 - s);
    const turn0 = mul3(frame, rot([0, 1, 0], turned - Math.atan2(flat[2], flat[0]))), at = app(frame, pivot);
    // the mouse moves the camera around the pivot, so near stars pass far ones
    const k = start ? 0 : mix(1, .5, s), nod = mul3(rot([1, 0, 0], look[1]*.045*k), rot([0, 1, 0], look[0]*.09*k)); M = mul3(nod, turn0);
    const depth = Math.exp(mix(log(mix(1.75, 1.35, W)), log(mix(8.2, 6.1, W)), s));
    const eye = add(app(nod, at), ray(mix(front[0], whole(), s), mix(front[1], mix(.42, .5, W), s), lens), -depth); home = {eye: [...eye], lens, s, W};
    if (!start) for (let i = 0; i < 3; i++) eye[i] += drift[i];
    const R = [1, 0, 0], U = [0, 1, 0], F = [0, 0, -1], n = .01, f = 40, z = -(f + n)/(f - n), VP = [1/lens[0], 0, 0, 0, 0, 1/T, 0, 0, 0, 0, z, -1, -eye[0]/lens[0], -eye[1]/T, -z*eye[2] - 2*f*n/(f - n), eye[2]];
    cam = {eye, R, U, F, VP, lens, sun: [-.886, .33, .327], s}; return [cam, M];
  }
  const mix3 = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
  function see(p, eye) { // where a point of the galaxy is on the screen, as a share of it, and how deep
    const q = add(app(M, p), eye, -1), d = -q[2]; return d < .05 ? null : [q[0]/d/cam.lens[0]*.5 + .5, .5 - q[1]/d/cam.lens[1]*.5, d];
  }
  // The way from the resting camera to the one that shows a place: straight towards it, so that it stays where it is on the
  // screen. A place out of sight, or one behind the text, comes to the front instead. share: how much of the way
  function approach(p, share, bring) {
    const {eye, lens, s, W} = home, q = see(p.d, eye), space = s > .5 ? [mix(.2, .58, W), mix(.8, .86, W), .3, .66] : [mix(.2, .46, W), mix(.8, .82, W), mix(.4, .42, W), mix(.6, .7, W)];
    const seen = q && !bring && q[0] > 0 && q[0] < 1 && q[1] > 0 && q[1] < 1, to = seen ? [clamp(q[0], space[0], space[1]), clamp(q[1], space[2], space[3])] : s > .5 ? [whole(), .5] : stage.front;
    const deep = mix(clamp(p.r*20, .5, .95), 3.7, s), aim = add(app(M, p.d), ray(to[0], to[1], lens), -(seen ? min(deep, q[2]) : deep));
    return add(aim, eye, -1).map(v => v*share);
  }
  // Once per frame. `why` as in arcs.js: tour, pointer, page, kept
  function step(dt, moves, place, why) {
    if (moves) turned += dt*.011;
    if (place !== wanted) wanted = null;
    if (!home) return false;
    idle = place ? 0 : idle + dt;
    if (why === 'kept' || place && place === wanted) goal = approach(place, 1, place === wanted);
    else if (why === 'tour') goal = approach(place, .24);
    else if (place) goal = [...drift]; // nothing moves away from under a mouse
    else if (idle > 1.5 || calm.matches) goal = [0, 0, 0];
    if (place && place === wanted && home.s < .5) { // turn it to where the first place was, so that the core stands behind it again
      const a = Math.atan2(place.d[2], place.d[0]) - turned, k = calm.matches ? 1 : 1 - Math.exp(-dt*1.7); turned += Math.atan2(sin(a), cos(a))*k;
    }
    if (calm.matches) { goal = why === 'tour' ? [0, 0, 0] : goal; drift = [...goal]; return false; }
    let rest = 0; for (let i = 0; i < 3; i++) { speed[i] += ((goal[i] - drift[i])*5.3 - speed[i]*4.6)*dt; drift[i] += speed[i]*dt; rest += abs(goal[i] - drift[i]) + abs(speed[i]); }
    return rest > .004;
  }

  /* ---------- pictures made once ---------- */
  let map, grain, half, dots, ball, count = 0;
  function bake(seed) {
    const size = small ? 1024 : 2048, n = 64, fbo = gl.createFramebuffer(), rnd = random(seed ^ 0x51f15e), wrap = (kind, how) => [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R].forEach(k => gl.texParameteri(kind, k, how));
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.bindVertexArray(empty); gl.activeTexture(gl.TEXTURE0);
    if (!grain) { // noise in three dimensions that repeats without a seam
      grain = gl.createTexture(); gl.bindTexture(gl.TEXTURE_3D, grain); gl.texStorage3D(gl.TEXTURE_3D, 5, gl.RGBA8, n, n, n); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); wrap(gl.TEXTURE_3D, gl.REPEAT);
      gl.useProgram(P.grain.p); gl.viewport(0, 0, n, n); for (let z = 0; z < n; z++) { gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, grain, 0, z); gl.uniform1f(P.grain.u.uZ, z/n); gl.drawArrays(gl.TRIANGLES, 0, 3); }
      gl.generateMipmap(gl.TEXTURE_3D);
      map = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, map); gl.texStorage2D(gl.TEXTURE_2D, floor(Math.log2(size)) + 1, gl.RGBA8, size, size); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); wrap(gl.TEXTURE_2D, gl.CLAMP_TO_EDGE);
    }
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, map, 0); gl.viewport(0, 0, size, size); gl.useProgram(P.map.p); gl.uniform3f(P.map.u.uSeed, rnd()*90, rnd()*90, rnd()*90); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, map); gl.generateMipmap(gl.TEXTURE_2D); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fbo);
    // stars: most of them in the arms, some in a round halo
    count = small ? 26000 : 90000; const v = new Float32Array(count*5);
    for (let i = 0; i < count; i++) {
      const g = () => rnd() + rnd() + rnd() - 1.5, bulge = rnd() < .16, r = bulge ? .2*rnd()**.7 : .08 + .95*rnd()**.75, a = armAngle(max(r, .05)) + PI*floor(rnd()*2) + g()*(rnd() < .6 ? .5 : 2.4);
      v.set([cos(a)*r*RADIUS + g()*.05, g()*(bulge ? .26*(1 - r*3) : .05 + .05*(1 - r)), sin(a)*r*RADIUS + g()*.05, .16 + rnd()**9*1.9, bulge ? rnd()*.3 : rnd()], i*5);
    }
    dots ||= {vao: gl.createVertexArray(), b: gl.createBuffer()}; gl.bindVertexArray(dots.vao); gl.bindBuffer(gl.ARRAY_BUFFER, dots.b); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW); attrib(dots.b, 0, 3, 5, 0); attrib(dots.b, 1, 2, 5, 3);
    if (!ball) { ball = {vao: gl.createVertexArray(), b: gl.createBuffer()}; gl.bindVertexArray(ball.vao); attrib(buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])), 0, 2); for (let i = 0; i < 4; i++) attrib(ball.b, i + 1, 4, 16, i*4, 1); }
    gl.bindVertexArray(null);
  }

  /* ---------- drawing ---------- */
  const shy = () => 1 - .6*close()*(1 - cam.s); // close to a place the core stands behind the title, so it holds back
  function prepare(time) { // light and dust, about half a million pixels on any screen: soft enough for nobody to see
    const k = min(small ? .6 : 1, sqrt(5e5/(canvas.width*canvas.height))), w = max(2, floor(canvas.width*k)), h = max(2, floor(canvas.height*k));
    if (!half || half.w !== w || half.h !== h) { if (half) { gl.deleteTexture(half.t); gl.deleteFramebuffer(half.f); } half = target(w, h); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, half.f); gl.viewport(0, 0, w, h); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    const u = use(P.cloud); unit(0, gl.TEXTURE_2D, map, u.tMap); unit(1, gl.TEXTURE_3D, grain, u.tGrain); gl.uniform1i(u.uSteps, small ? 24 : 30); gl.uniform1f(u.uFar, cam.s); gl.uniform1f(u.uShy, shy()); gl.uniform1f(u.uCone, 2*cam.lens[1]/h * (small ? .5 : 1)); gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.activeTexture(gl.TEXTURE0);
  }
  const back2front = []; let list = new Float32Array(0);
  function gather(time) { // all bodies with their moons, the far ones first
    const eye = back(M, cam.eye), up = back(M, [-.35, .8, .5]), ahead = back(M, cam.F); back2front.length = 0;
    const put = (d, r, tone, ring, spin, axis, light, dim, sun) => { const q = add(d, eye, -1); if (dot(ahead, q) > .02) back2front.push([dot(q, q), ...d, r, tone, ring, spin + time*.06, dim, ...light, sun, ...axis, spin]); };
    for (const b of bodies) {
      const d = b.place.d, core = norm(d.map(v => -v)); put(d, b.r, b.tone, b.ring, b.spin, b.axis, b.sun ? [0, 0, 0] : norm(add(core, up, 1.3)), 1, b.sun && b.place.size > .5 ? 2 : b.sun ? 1 : 0);
      if (!b.moons.length) continue; const x = norm(cross(b.axis, [0, 0, 1])), y = cross(b.axis, x);
      for (const m of b.moons) { const a = m.a + time*m.speed*.35, e = add(x.map(v => v*cos(a)), y, sin(a)); put(add(d, e, m.at*b.r), m.r, m.tone, 0, m.spin, b.axis, b.sun ? e.map(v => -v) : norm(add(core, up, 1.3)), .9, 0); }
    }
    back2front.sort((a, b) => b[0] - a[0]); if (list.length < back2front.length*16) list = new Float32Array(back2front.length*16);
    back2front.forEach((b, i) => { for (let k = 0; k < 16; k++) list[i*16 + k] = b[k + 1]; }); return back2front.length;
  }
  let rings = null;
  function circles() { // thin orbits: position, radius of the sun; axis, seed; up to four orbits
    const v = bodies.filter(b => b.moons.length).flatMap(b => [...b.place.d, b.r, ...b.axis, b.sun ? 1 : .6, ...[0, 1, 2, 3].map(i => b.moons[i]?.at || 0)]);
    rings ||= {vao: gl.createVertexArray(), b: gl.createBuffer(), n: 0}; rings.n = v.length/12; gl.bindVertexArray(rings.vao); gl.bindBuffer(gl.ARRAY_BUFFER, rings.b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    attrib(buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])), 0, 2); for (let i = 0; i < 3; i++) attrib(rings.b, i + 1, 4, 12, i*4, 1); gl.bindVertexArray(null);
  }
  function draw(time) {
    const px = canvas.height; gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.SRC_ALPHA);
    let u = use(P.lay); unit(0, gl.TEXTURE_2D, half.t, u.t); gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
    // light has no alpha and is added, the ink of the light theme has one and covers
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); u = use(P.star); unit(0, gl.TEXTURE_2D, map, u.tMap); gl.uniform1f(u.uPx, px); gl.uniform1f(u.uShy, shy()); gl.bindVertexArray(dots.vao); gl.drawArrays(gl.POINTS, 0, count);
    const n = gather(time); if (!n) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, ball.b); gl.bufferData(gl.ARRAY_BUFFER, list.subarray(0, n*16), gl.DYNAMIC_DRAW);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    u = use(P.body); gl.uniform1f(u.uT, time); gl.uniform1f(u.uGlow, 0); unit(0, gl.TEXTURE_3D, grain, u.tGrain); gl.uniform1f(u.uPx, px); gl.bindVertexArray(ball.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.depthMask(false); gl.uniform1f(u.uGlow, 1); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    u = use(P.orbit); gl.bindVertexArray(rings.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, rings.n);
  }

  /* ---------- answers ---------- */
  const project = (c, foot) => { // foot: the middle of the body and its radius, else the point above it where the label starts
    const q = see(c.d, cam.eye); if (!q) return null;
    const x = q[0]*canvas.clientWidth, y = q[1]*canvas.clientHeight, r = c.r/q[2]/cam.lens[1]*.5*canvas.clientHeight; return foot ? [x, y, r] : [x, y - r];
  };
  return {
    camera, step, prepare, draw, project, links: LINKS,
    get still() { return M; }, // the stars in the background turn with the galaxy
    start(seed) { turned = lift = 0; drift = [0, 0, 0]; speed = [0, 0, 0]; goal = [0, 0, 0]; wanted = null; bake(seed); settle(seed); circles(); first = (order[0]?.d) || null; if (first) turned = Math.atan2(first[2], first[0]); },
    turn(x, y) { wanted = null; turned += x; lift = clamp(lift + y, -.9, 1.2); },
    facing(c) { const q = see(c.d, cam.eye); return q && q[0] > .02 && q[0] < .98 && q[1] > .02 && q[1] < .98 ? 1 : -1; },
    face(c, k) { wanted = c; goal = approach(c, 1, true); if (k === 1) { drift = [...goal]; return 0; } return Math.hypot(...add(goal, drift, -1)); },
  };
};

/* ---------- shaders ---------- */
const SHAPE = `const float RADIUS=${RADIUS.toFixed(2)},WIND=${WIND.toFixed(2)},EDGE=${EDGE.toFixed(2)};
`;
// The disc seen from above: old stars, young stars, dust, glowing gas
const MAP = (HEAD, NOISE) => HEAD + NOISE + SHAPE + `in vec2 uv;out vec4 o;
void main(){vec2 p=(uv*2.-1.)*EDGE;float r=max(length(p),.004);vec3 q=vec3(p*3.1,0)+uSeed;
 vec2 w=vec2(fbm(q,5),fbm(q+7.3,5))-.5;
 float a=atan(p.y,p.x)-WIND*log(r/.1),b=a+w.x*1.5; // 0 on the ridge of an arm
 // noise in coordinates that are wound up with the arms becomes streaks along them
 vec3 s=vec3(cos(b)*3.4,sin(b)*3.4,log(r)*4.2)+uSeed.zxy;float streak=fbm(s*1.3,8),fine=ridge(s*2.3+vec3(w,0)*3.,8);
 float arm=pow(.5+.5*cos(2.*b),2.6),side=pow(.5-.5*cos(2.*b+.3),7.)*.5,rim=smoothstep(1.02,.5,r+(streak-.5)*.5);
 float old=exp(-r*7.)*1.1+.34*exp(-r*2.3)*(.35+.9*arm+.4*side)*rim;
 float young=(arm*(.12+1.7*streak*streak)+side*streak)*smoothstep(.06,.34,r)*rim*(.4+1.1*exp(-r*1.5));
 float lane=pow(.5+.5*cos(2.*b+1.15),4.),spur=smoothstep(.3,.62,fine);
 float dust=(lane*(.15+1.5*fine*fine+.5*spur)+(.12+.5*arm)*spur*spur+.1*side*fine)*rim*smoothstep(.03,.16,r);
 float gas=arm*smoothstep(.6,.78,vn(vec3(p*21.,1)+uSeed)*.6+streak*.55)*smoothstep(.15,.4,r)*rim;
 o=sqrt(clamp(vec4(old,young,dust,gas),0.,1.));}`;
const GRAIN = (HEAD, NOISE) => HEAD + NOISE + `in vec2 uv;out vec4 o;uniform float uZ;
float vm(vec3 p,int m){ivec3 i=ivec3(floor(p));vec3 f=fract(p);f=f*f*(3.-2.*f);float s=0.;for(int k=0;k<8;k++){ivec3 c=ivec3(k&1,k>>1&1,k>>2);vec3 g=mix(1.-f,f,vec3(c));s+=hash((i+c)%m)*g.x*g.y*g.z;}return s;}
float loud(vec3 p,int m,int o){float a=.5,s=0.,n=0.;for(int i=0;i<o;i++){s+=a*vm(p*float(m),m);n+=a;a*=.5;m*=2;p+=.37;}return s/n;}
void main(){vec3 p=vec3(uv,uZ);float a=loud(p,4,4),b=loud(p+.31,5,4),c=0.,k=.5;int m=4;for(int i=0;i<4;i++){float v=1.-abs(vm(p*float(m)+.0,m)*2.-1.);c+=k*v*v;k*=.5;m*=2;}o=vec4(smoothstep(.2,.8,a),smoothstep(.2,.8,b),c,1);}`;

// The light on its way through the disc. rgb: light, a: how much of what lies behind gets through
// By day the same clouds are pigment instead of light: washes that take colour out of the paper, see `ink`
const CLOUD = (HEAD, NOON) => HEAD + SHAPE + `in vec2 uv;out vec4 o;uniform sampler2D tMap;uniform highp sampler3D tGrain;uniform vec3 uEye,uR,uU,uF;uniform vec4 uLens;uniform mat3 uM;uniform int uSteps;uniform float uFar,uCone,uShy;uniform vec3 uOld,uYoung,uGas,uCore,uSmoke,uPigment[4];
` + NOON + `const float TALL=.115; // half the height of the disc
vec4 at(vec2 p,float lod){vec4 m=textureLod(tMap,p/(RADIUS*EDGE)*.5+.5,lod);return m*m;}
void main(){vec2 q=uv*2.-1.;vec3 v=normalize(uF+uR*(q.x-uLens.z)*uLens.x+uU*(q.y-uLens.w)*uLens.y),v0=v,e=uEye*uM;v=v*uM;
 // the bulge is a soft ball: its light along the ray has a formula, half of it behind the disc
 vec3 B=vec3(1,1.45,1);vec3 be=e*B,bv=v*B;float l=length(bv);bv/=l;float tc=-dot(be,bv),b2=dot(be,be)-tc*tc;
 float ball=exp(-b2*15.)*.16+exp(-b2*90.)*1.1+exp(-b2*3.5)*.022;vec3 bulge=uCore*ball*uShy*smoothstep(-.4,.4,tc);tc/=l;
 vec3 c=bulge*.42,T=vec3(1),ink=uPigment[0]*(exp(-b2*22.)*.55+exp(-b2*4.)*.25);
 float iy=1./(abs(v.y)<1e-4?1e-4:v.y),ta=(TALL-e.y)*iy,tb=(-TALL-e.y)*iy,t0=max(min(ta,tb),.03),t1=max(ta,tb);
 float A=dot(v.xz,v.xz),hb=dot(e.xz,v.xz),D=hb*hb-A*(dot(e.xz,e.xz)-RADIUS*RADIUS*1.1);
 if(D>0.){D=sqrt(D);t0=max(t0,(-hb-D)/A);t1=min(t1,(-hb+D)/A);}else t1=0.;
 float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
 if(t1>t0){int steps=int(min(8.+(t1-t0)*40.,float(uSteps)));float n=float(steps),grow=log(t1/t0)/n;bool passed=false;
  for(int i=0;i<steps;i++){float t=t0*exp((float(i)+j)*grow),ds=t*grow;vec3 p=e+v*t;
   if(!passed&&t>tc){passed=true;c+=T*bulge*.58;}
   float wide=log2(t*uCone);vec4 m=at(p.xz,wide+8.57);if(max(m.r,max(m.g,m.b))<.002)continue; // log2 of the width of a pixel here; the map has 2^8.57 texels per unit, the grain 2^6 per repeat
   vec3 g=textureLod(tGrain,p*vec3(1.5,2.2,1.5),wide+6.6).rgb,h=textureLod(tGrain,p*vec3(6.1,7.5,6.1)+.3,wide+8.6).rgb;
   float close=smoothstep(1.7,.5,t),tiny=close>0.?textureLod(tGrain,p*vec3(23.,27.,23.)+.7,wide+10.5).b:0.;
   float r=length(p.xz)/RADIUS,puff=g.r*.6+h.r*.4+(tiny-.42)*.45*close,y=p.y-(g.g-.45)*.11;
   float thin=exp(-y*y/(.0009+.0016*puff)),thick=exp(-abs(p.y)/(.045+.05*exp(-r*5.)))*smoothstep(TALL,TALL*.6,abs(p.y));
   float dust=(m.b+.06*m.g)*smoothstep(.42,.62,puff+m.b*.2)*thin*(.5+1.4*h.b),shade=0.;
   if(uNoon>.5){ink+=ds*(uPigment[0]*m.r*thick*7.+uPigment[1]*m.g*thick*(.3+2.6*h.b*g.b)*34.+uPigment[2]*m.a*thin*(.2+1.5*puff*puff)*24.+uPigment[3]*dust*17.);continue;}
   // clouds are bright on the side of the core and in the light of young stars, dark on the other
   vec2 k=normalize(p.xz+1e-4)*.045;if(dust>.002)shade=clamp(.5+(m.b*puff-at(p.xz-k,wide+9.6).b*textureLod(tGrain,(p-vec3(k.x,-.02,k.y))*vec3(1.5,2.2,1.5),wide+7.).r)*4.5,.04,1.5);
   vec3 light=uOld*m.r*thick*mix(1.5,2.2,uFar)+uYoung*m.g*thick*(.12+2.4*h.b*h.b*g.b)*mix(4.6,9.,uFar)+uGas*m.a*thin*(.1+1.5*puff*puff)*mix(1.5,3.2,uFar);
   light+=uSmoke*dust*shade*(uCore*exp(-r*3.2)*8.+uYoung*(m.g*34.+1.6)+uGas*m.a*5.+uSmoke*2.*exp(-r*1.5));
   vec3 s=dust*vec3(62.,74.,88.);vec3 a=exp(-s*ds);
   c+=T*light*ds;T*=a;if(T.r<.02)break;}
  if(!passed)c+=T*bulge*.58;}
 else c+=bulge*.58;
 o=vec4(c*mix(1.,1.9,uFar),dot(T,vec3(.33)));
 if(uNoon>.5){ink*=mix(1.,1.4,uFar);vec3 p=exp(-ink/(1.+ink*.24));float a=min(p.r,min(p.g,p.b));o=vec4(heaven(v0)*(p-a),a);}}`; // what LAY adds and keeps makes paper times p
const LAY = HEAD => HEAD + `in vec2 uv;out vec4 o;uniform sampler2D t; // the mean of 3 by 3 pixels is free of the grain that CLOUD adds to hide its steps
void main(){vec2 p=1./vec2(textureSize(t,0));o=(texture(t,uv+p)+texture(t,uv-p)+texture(t,uv+vec2(p.x,-p.y))+texture(t,uv+vec2(-p.x,p.y)))*.25;}`;

const STARV = (HEAD, CAM) => HEAD + SHAPE + CAM + `layout(location=0) in vec3 aP;layout(location=1) in vec2 aL;uniform sampler2D tMap;uniform float uPx,uShy;uniform vec3 uTint[4];out vec3 c;
void main(){vec3 w=uM*aP;gl_Position=uVP*vec4(w,1);float d=gl_Position.w,s=aL.x*uPx*.0021/max(d,.12);vec4 m=textureLod(tMap,aP.xz/(RADIUS*EDGE)*.5+.5,2.);
 float k=aL.y*3.;c=mix(uTint[int(k)],uTint[min(int(k)+1,3)],fract(k))*min(1.,s*s)*(.35+aL.x)*1.5*uShy;
 c*=exp(-m.b*m.b*(aP.y<.0?3.4:.8))*smoothstep(.05,.3,d);gl_PointSize=clamp(s*1.7,1.4,uPx*.0045);}`;
const STARF = HEAD => HEAD + `in vec3 c;out vec4 o;uniform float uNoon;void main(){vec2 q=gl_PointCoord*2.-1.;float d=dot(q,q);o=vec4(c*exp(-d*3.2)*max(1.-d,0.)*1.6,0);
 if(uNoon>.5){float a=clamp(max(c.r,c.b)*1.5,0.,.85)*smoothstep(1.,.5,d);o=vec4(vec3(.012,.022,.07)*a,a);}}`;

// A square in the plane of the orbits with thin circles on it
const ORBITV = (HEAD, CAM) => HEAD + CAM + `layout(location=0) in vec2 aP;layout(location=1) in vec4 iA;layout(location=2) in vec4 iB;layout(location=3) in vec4 iC;out vec2 q;flat out vec4 at;flat out float k;
void main(){at=iC;float far=max(max(iC.x,iC.y),max(iC.z,iC.w))+.1;q=aP*far;vec3 x=normalize(cross(iB.xyz,vec3(0,0,1))),y=cross(iB.xyz,x);
 gl_Position=uVP*vec4(uM*(iA.xyz+(x*q.x+y*q.y)*iA.w),1);k=iB.w*smoothstep(.0035,.012,iA.w/gl_Position.w);}`;
const ORBITF = HEAD => HEAD + `in vec2 q;flat in vec4 at;flat in float k;out vec4 o;uniform vec3 uOrbit;uniform float uNoon;
void main(){float r=length(q),w=max(fwidth(r),1e-4),s=0.;for(int i=0;i<4;i++)if(at[i]>0.)s+=clamp(1.2-abs(r-at[i])/w,0.,1.);o=vec4(uOrbit*s*k*min(1.,.04/w),0);if(uNoon>.5){float a=min(s*k*min(1.,.04/w),1.)*.45;o=vec4(uOrbit*a,a);}}`;

// Bodies: a square in front of each, and the sphere is computed per pixel. Drawn twice: solid, then what glows around it
const BODYV = (HEAD, CAM) => HEAD + CAM + `layout(location=0) in vec2 aP;layout(location=1) in vec4 iA;layout(location=2) in vec4 iB;layout(location=3) in vec4 iC;layout(location=4) in vec4 iD;uniform float uGlow;
out vec3 w;flat out vec4 ball,look,lit,own;
void main(){vec3 c=uM*iA.xyz,z=normalize(uEye-c),x=normalize(cross(vec3(0,1,0),z)),y=cross(z,x);float r=iA.w,wide=uGlow>.5?(iC.w>1.5?4.6:iC.w>.5?3.6:1.6):max(iB.y,1.)*1.06+.02;
 ball=vec4(c,r);look=iB;lit=iC;own=iD;w=c+z*r+(x*aP.x+y*aP.y)*r*wide;gl_Position=uVP*vec4(w,1);}`;
const BODYF = (HEAD, NOISE) => HEAD + NOISE + `in vec3 w;flat in vec4 ball,look,lit,own;out vec4 o; // own: axis, a number of its own
uniform vec3 uEye,uTone[36],uFill;uniform mat3 uM;uniform float uT,uGlow,uPx,uNoon;uniform highp sampler3D tGrain;
float crater(vec3 p){ivec3 c=ivec3(floor(p));vec3 f=fract(p);float s=0.;for(int k=0;k<27;k++){ivec3 g=ivec3(k%3,k/3%3,k/9)-1;if(hash(c+g+91)>.45)continue;vec3 h=hash3(c+g);float R=.15+.35*h.y*h.z,d=length(vec3(g)+.15+.7*h-f)/R;s+=R*(-(1.-smoothstep(.5,1.,d))*.9+.5*exp(-sq((d-1.05)*4.)));}return s;}
// height of the ground and the place in the palette, 0 to 2
vec2 ground(int k,vec3 s,int n){
 if(k<6){s.xz+=own.w;float t=fbm(s*vec3(2.2,5.,2.2),n)-.5,u=fbm(s*vec3(5.,14.,5.)+t*3.,n)-.5;float y=s.y+t*.16+u*.07;return vec2(0,2.*smoothstep(.22,.78,vn(vec3(y*(k==4?4.:7.5),own.w*3.,2.))*.66+vn(vec3(y*19.,own.w*5.,4.))*.34+u*.3));}
 if(k==6){float r=ridge(s*2.3,n),q=fbm(s*5.,n);return vec2(r*.16,clamp(.5+r*1.9-abs(fbm(s*3.+9.,n)-.5)*3.,0.,2.)+q*.2-.2);}
 if(k==9){vec3 q=s+.3*(vec3(vn(s*2.),vn(s*2.+5.),vn(s*2.+9.))-.5);float h=fbm(q*1.8,n);return vec2(max(h-.51,0.)*.7,h<.51?.25*smoothstep(.3,.51,h):1.+(h-.51)*3.);}
 if(k==10){float a=abs(fbm(s*2.6,n)-.5),b=abs(fbm(s*6.+3.,n)-.5);return vec2(min(a*2.,.3)*.5+b*.1,2.*exp(-min(a*26.,b*34.+.6)));}
 float h=fbm(s*2.4,n),c=crater(s*2.6)*.5+(n>4?crater(s*6.)*.22:0.);return vec2(h*.22+c*.32,clamp(h*2.6-.4+c*.5,0.,2.));}
vec3 ramp(int k,float x){x=clamp(x,0.,1.999);int i=int(x);return mix(uTone[k*3+i],uTone[k*3+i+1],smoothstep(0.,1.,x-float(i)));}
void main(){vec3 v=normalize(w-uEye),oc=uEye-ball.xyz,near=oc-v*dot(oc,v);float r=ball.w,h=length(near)/r,px=max(fwidth(h),1e-4);int k=int(look.x+.5);bool sun=lit.w>.5;
 vec3 L=normalize(uM*lit.xyz+1e-6),axis=own.xyz;
 if(uGlow>.5&&uNoon>.5){ // by day a sun has engraved rays, long and short in turn, and nothing else glows
  if(!sun||h<1.)discard;float n=lit.w>1.5?32.:16.,x=atan(near.y,near.x)/6.2832*n,i=floor(x),f=abs(fract(x)-.5),to=mod(i,2.)<.5?1.95:1.5,wide=.42*(1.-(h-1.12)/(to-1.12)),e=max(fwidth(h)*n/6.,.02);
  float a=smoothstep(e,-e,f-wide)*smoothstep(1.1,1.12+px,h)*smoothstep(.12,.03,px);o=vec4(uTone[k*3]*a,a)*.85;return;}
 if(uGlow>.5){
  if(sun){ // corona with rays that drift slowly, dying out towards the edge of the square
   float edge=lit.w>1.5?4.6:3.6,out1=max(h-1.,0.),f=smoothstep(edge,edge*.35,h);vec3 d=normalize(near)*uM;float ray=textureLod(tGrain,d*.62+vec3(0,uT*.006,own.w*.1),0.).r;
   float g=exp(-out1*2.8)*.42*(.1+1.5*ray*ray)+.035/(1.+out1*out1*5.)+exp(-out1*13.)*.42;o=vec4(mix(uTone[k*3+1],uTone[k*3+2],exp(-out1*3.))*g*f*f*smoothstep(.9,1.,h),0);return;}
  float a=exp(-max(h-1.,0.)*9.)*smoothstep(.55,1.,h)*smoothstep(1.55,1.2,h),day=.25+.75*smoothstep(-.5,.7,dot(normalize(near),L));o=vec4(mix(uTone[k*3+1],vec3(.35,.6,1.),k==9||k==4?.8:.35)*a*day*(k==7||k==8?.1:.42),0);return;}
 vec4 c=vec4(0);
 if(h<1.+px){float dz=sqrt(max(1.-h*h,0.));vec3 N=normalize(near/r-v*dz),s=N*uM;
  vec3 x=normalize(cross(axis,vec3(.01,0,1))),y=cross(axis,x);float sp=look.z,cs=cos(sp),sn=sin(sp);vec3 b=vec3(dot(s,x),dot(s,axis),dot(s,y));b=vec3(b.x*cs-b.z*sn,b.y,b.x*sn+b.z*cs);
  vec3 q=b;if(k>5)q+=own.w*7.;int n=int(clamp(log2(1./px)-.5,1.,5.));
  if(sun){ // a boiling surface, brighter in the middle of each cell, with a few dark spots
   vec3 i=b*3.+own.w,j=vec3(fbm(i+uT*.02,3),fbm(i+5.2,3),fbm(i+9.1-uT*.015,3))-.5;float g=ridge(b*7.+j*3.5+own.w,n),f=fbm(b*2.4+j*1.6-uT*.01,min(n,4)),e=1.-dz;
   float m=clamp(.5+g*1.25+(f-.5)*2.6-e*.75,0.,2.);c.rgb=ramp(k,m)*(.6+.55*dz+.9*g*g)*(1.-.65*smoothstep(.36,.27,f))+uTone[k*3+1]*pow(e,2.5)*1.3;}
  else{vec2 g=ground(k,q,n);if(k>5&&n>2){float d=max(px*1.5,.012);vec3 t=normalize(cross(b,vec3(.2,1,.1))),u=cross(b,t);
    vec3 e=(t*(ground(k,q+t*d,n).x-g.x)+u*(ground(k,q+u*d,n).x-g.x))/d;vec3 bn=normalize(b-e*1.5);bn=vec3(bn.x*cs+bn.z*sn,bn.y,-bn.x*sn+bn.z*cs);N=normalize(uM*(x*bn.x+axis*bn.y+y*bn.z));}
   vec3 a=ramp(k,g.y);float mu=dot(N,L),day=smoothstep(-.12,1.,mu)*.35+max(mu,0.)*.9;
   if(k==9&&n>2){float cl=smoothstep(.5,.72,fbm(q*2.7+vec3(uT*.01,4,0)+fbm(q*4.,3),n));a=mix(a,vec3(.85),cl);if(g.y<.5)c.rgb+=vec3(.9,.95,1)*pow(max(dot(reflect(v,N),L),0.),40.)*.5*(1.-cl);}
   c.rgb+=a*(day*2.5*vec3(1.,.95,.88)+uFill*(.35+.65*max(dot(N,-v),0.)));
   if(k==10)c.rgb+=uTone[32]*pow(g.y*.5,3.)*2.2;
   c.rgb+=mix(a,vec3(.4,.65,1.),.6)*pow(1.-dz,3.)*(.15+day)*(k==7||k==8?.25:1.);}
  c.a=clamp((1.-h)/px+.5,0.,1.);c.rgb*=c.a;}
 if(look.y>0.){ // a ring: where the ray meets its plane, before or behind the ball
  vec3 A=uM*axis;float t=-dot(oc,A)/dot(v,A);vec3 p=(oc+v*t)/r;float R=length(p),e=max(fwidth(R),1e-4),in0=1.28,to=look.y,x=(R-in0)/(to-in0);
  if(t>0.&&x>0.&&x<1.){float band=.35+.65*vn(vec3(R*13.,own.w,1.));if(e<.08)band*=.6+.55*vn(vec3(R*55.,own.w,2.));band*=1.-.85*exp(-sq((x-.66)*28.));
   float al=band*smoothstep(0.,.08,x)*smoothstep(1.,.93,x)*.85;bool front=h>1.||t<-dot(oc,v);
   float dark=dot(p,L)<0.?smoothstep(.9,1.05,length(p-L*dot(p,L))):1.;vec3 col=mix(uTone[k*3+2],uTone[k*3+1],vn(vec3(R*9.,7.,own.w)))*(.35+1.35*dark);
   if(front)c=vec4(col*al,al)+c*(1.-al);else c+=vec4(col*al,al)*(1.-c.a);}}
 if(c.a<.02)discard;c.rgb*=look.w;if(uNoon>.5&&h<1.+px)c.rgb*=mix(1.,.12,smoothstep(1.-max(px*2.2,.045),1.-max(px,.02),h));o=c;}`; // with an outline in ink

// How links run here, see ARC in arcs.js: bridges that rise a little over the disc, lower while nobody asks, and rings around the bodies
const LINKS = {
  day: 0, ring: 1,
  path: `vec3 route(vec3 a,vec3 b,float t,float th,float ph){vec3 k=b-a;float l=length(k),up=4.*t*(1.-t)*mix(1.,.6,uRest);
 return mix(a,b,t)+vec3(0,up*l*(.04+.09*ph),0)+normalize(vec3(k.z,0,-k.x)+1e-5)*up*l*(ph-.5)*.16;}`,
  ends: `vec3 ends(vec3 a,vec3 b,float t,bool own){vec3 c=uM*a,z=normalize(uEye-c),x=normalize(cross(vec3(0,1,0),z));
 float r=distance(a,b)*(own?1.42:1.3)+.0035*distance(uEye,c);return c+z*r*.5+(x*cos(6.2832*t)+cross(z,x)*sin(6.2832*t))*r;}`,
};
})();
