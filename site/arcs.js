// Which place is shown right now, the arcs of light to the places it is linked with, and where its label stands.
// 1. arcs: one instanced draw call for all arcs and the beacons at their ends
// 2. choice: pointer, tap, the page, or a calm tour through well-linked places when nobody does anything
// 3. label: finds a free spot next to the place. What the label says is up to the page, see page.js
// planet.js calls window.ARCS(kit) once WebGL works. Nothing here knows what a place stands for.
(() => {
'use strict';
// The only place for arc colours, as seen on the page: `out` runs to what a place uses, `in` comes from what uses it.
// A world can bring its own (`hues` in worlds.js). The two differ in warmth and in brightness, not only in hue. The label takes them from --arc-out and --arc-in.
const HUES = {
  any: {out: '#6fdcff', in: '#ffb964'},
  ice: {out: '#ff8fd0', in: '#ffc24d'}, // light blue ground swallows the usual blue
  ocean: {out: '#f0b4ff', in: '#ffd060'},
  toxic: {out: '#7fe0ff', in: '#ffb27a'},
  gas: {out: '#6fd0ff', in: '#ff9a80'}, // golden ground: coral instead of amber
  ringed: {out: '#6fd0ff', in: '#ff9a80'},
  shattered: {out: '#6fd0ff', in: '#ffa48c'},
  storm: {out: '#74f0e0', in: '#ffbe6b'},
};
// what the label must never cover
const TEXT = '#theme,h1,.role,.links,.guide,main section>div,footer a';
const SEG = 64, GROW = .55, FADE = .4, STAY = 7.5, REST = .8; // points per arc, then seconds

// How a link runs and what it looks like. A form can bring its own `path`, `look` and `width`, see forms/ and docs/architecture.md
const ARC = {
  width: 1, beacon: 1, // width of the line, height of the light at its end
  day: 1, ring: 0, // how much the whole view from afar is lit by day; 1 if the ends are closed rings instead of beacons
  // uRest is 1 while nobody points at anything: then links stay low, thin and faint, so that the world comes first
  // from a to b, longer than 1 if the place stands above the sea: t runs from 0 to 1, th is the angle between them, ph a random number per link; the result is in the space of the planet
  path: `vec3 route(vec3 a,vec3 b,float t,float th,float ph){
 // great circle, a little to one side so that arcs to the same region fan out, higher the further it goes
 float ha=foot(a),hb=foot(b),s=max(sin(th),1e-4);a=normalize(a);b=normalize(b);vec3 d=(sin((1.-t)*th)*a+sin(t*th)*b)/s;
 d=normalize(d+cross(a,b)/s*sin(t*3.1416)*(ph-.5)*th*.2);
 return d*(mix(ha,hb,t)+.004+min(th*(.13+.12*ph),.19)*mix(1.,.6,uRest)*4.*t*(1.-t));}`,
  // the light at the end of a link and at the place itself (own): t runs from 0 to 1, b is the `tip` of the place, if it has one
  ends: `vec3 ends(vec3 a,vec3 b,float t,bool own){return uM*normalize(a)*(foot(a)+t*(own?.13:.05)*uBeacon);}`, // stands upright
  // c is the colour, q 0 where the light starts and 1 where it arrives, e -1 to 1 across, head a running pulse, base the steady light, crowd 1 for a place with very many links
  // the result is light and how much it covers, both multiplied by the cover
  look: `vec4 look(vec3 c,float q,float e,float ph,float len,float head,float base,float crowd){float line=exp(-e*e*13.),soft=exp(-e*e*2.6)*(1.-e*e);
 return vec4((c*base+mix(c,vec3(1),.35)*head*mix(2.6,1.5,crowd))*line,clamp(line*.6+soft*mix(.4,1.1,uInk),0.,.96)*mix(.8,.34+.3*uInk,crowd));}`,
};
const VERT = (HEAD, CAM, path, ends) => HEAD + CAM + `
layout(location=0) in vec2 aP;layout(location=1) in vec4 iA;layout(location=2) in vec4 iB;
uniform samplerCube tA;uniform vec2 uRes;uniform float uLift,uPx,uWide,uBeacon,uT,uRest,uRing;
out float at,e;flat out float kind,slot,ph,len,rank;
float ground(vec3 d){return 1.+uLift+RELIEF*(max(textureLod(tA,d,1.).a,SEA)-SEA);}
float foot(vec3 a){return max(ground(a),length(a)+uLift);} // where a link starts: on the ground, or on what floats above it
` + path + '\n' + ends + `
vec3 path(float t){vec3 a=iA.xyz,b=iB.xyz;
 if(kind>1.5)return ends(a,b,t,kind>2.5);
 return uM*route(a,b,t,acos(clamp(dot(normalize(a),normalize(b)),-1.,1.)),ph);}
void main(){float t=at=aP.x;e=aP.y;kind=floor(iA.w);rank=fract(iA.w)*2.;slot=floor(iB.w);ph=fract(iB.w);len=distance(iA.xyz,iB.xyz);
 vec4 p=uVP*vec4(path(t),1),q=uVP*vec4(path(t+.01),1);vec2 k=normalize((q.xy/q.w-p.xy/p.w)*uRes+1e-5);
 p.xy+=vec2(-k.y,k.x)/uRes*2.*e*uPx*(kind>1.5?mix(kind>2.5?13.:7.,3.2,uRing):4.5*uWide)*mix(1.,.55+.25*rank,uRest)*p.w;gl_Position=p;}`;
const FRAG = (HEAD, CAM, NOON, look) => HEAD + CAM + NOON + `
in float at,e;flat in float kind,slot,ph,len,rank;out vec4 o; // at: along the arc, can leave 0 to 1 a little at the edges
uniform float uT,uFlow,uGain,uInk,uRest,uRing;uniform vec4 uSlot[2];uniform vec3 uHue[2]; // slot: age, strength, how crowded, seconds to grow
vec3 tint(int i){return mix(uHue[i],uHue[i]*uHue[i],uInk*.75*(1.-uNoon));} // by day only a deep colour stays a colour; those of the light theme are deep already
` + look + `
void main(){vec4 s=uSlot[int(slot)];s.y*=mix(1.,mix(.2,.72,rank),uRest*(1.-uInk*.25));float t=clamp(at,0.,1.),line=exp(-e*e*13.),soft=exp(-e*e*2.6)*(1.-e*e);
 if(kind>1.5){ // the end of an arc lights up when the arc arrives
  float up=kind>2.5?1.:smoothstep(.75,1.4,s.x/s.w);vec3 c=kind>2.5?mix(tint(1),vec3(1),.55):tint(int(ph*2.));
  float b=(line*.9+soft*.35)*mix(pow(1.-t,kind>2.5?1.6:1.3),1.,uRing)*up*s.y*(kind>2.5?.6:mix(1.,.5,s.z));
  if(uNoon>.5){b=min(b*1.6,1.)*(1.-faded());o=vec4(tint(kind>2.5?1:int(ph*2.))*b,b);return;}
  o=vec4(c*b*1.7*uGain,b*mix(.55,.9,uInk));return;}
 float g=clamp(s.x/s.w-ph*.25*s.z,0.,1.);g=1.-(1.-g)*(1.-g)*(1.-g);if(t>g)discard;
 float q=kind<.5?t:1.-t; // 0 where the light starts, 1 where it arrives: always from the user to the used
 float f=fract(uT*mix(.42,.26,min(len,1.))+ph*7.-q),head=exp(-f*9.)*smoothstep(0.,.015,f)*uFlow;
 float near=mix(1.,smoothstep(0.,.3,t),s.z*.8),tip=exp(-(g-t)*26.)*(1.-g)*1.5;
 float base=mix(.16,mix(.62,.9,q*q),1.-s.z*.72);
 float v=s.y*near;vec4 c=look(tint(int(kind)),q,e,ph,len,head,base+tip,s.z);
 if(uNoon>.5){float a=clamp(c.a*v*1.7,0.,.95)*(1.-faded());o=vec4(mix(tint(int(kind)),vec3(1),min(head,1.)*.6)*a,a);return;} // drawn in ink, a white spark runs along it
 // premultiplied: the arc darkens what is behind it a little, or it would vanish over snow and clouds
 o=vec4(c.rgb*v*uGain,c.a*v);}`;

window.ARCS = kit => {
  const {gl, canvas, calm, stage, HEAD, CAM, NOON, program, attrib, unit, use, project, at, wake} = kit;
  const label = document.getElementById('caption'), card = label.firstElementChild, root = document.documentElement;
  const {min, max, abs, floor} = Math, linear = h => [1, 3, 5].map(i => (parseInt(h.slice(i, i + 2), 16)/255)**2.2);
  const tell = (what, detail) => document.dispatchEvent(new CustomEvent('planet:' + what, {detail}));

  /* ---------- arcs ---------- */
  // Two slots: the arcs of the place that is shown, and those of the one before while they fade away.
  let q = null, hue = [], current = 0, resting = 1, style = ARC; const programs = {}; const slots = [0, 1].map(() => ({age: 0, power: 0, on: false, data: [], crowd: 0}));
  const vao = gl.createVertexArray(), lines = gl.createBuffer();
  try {
    dress(); gl.bindVertexArray(vao);
    const strip = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, strip);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(Array.from({length: (SEG + 1)*2}, (_, i) => [(i >> 1)/SEG, i % 2 ? 1 : -1]).flat()), gl.STATIC_DRAW);
    attrib(strip, 0, 2); attrib(lines, 1, 4, 8, 0, 1); attrib(lines, 2, 4, 8, 4, 1); gl.bindVertexArray(null);
  } catch (e) { console.error('No arcs: their shader failed.', e); }

  function dress() { // the links of this kind of world
    style = {...ARC, ...stage.links}; const {path, ends, look} = style; q = programs[path + ends + look] ||= program(VERT(HEAD, CAM, path, ends), FRAG(HEAD, CAM, NOON, look));
  }
  function light(place) { // fill the free slot; kinds: 0 uses, 1 used by, 2 beacon, 3 beacon of the place itself
    slots[current].on = false; current ^= 1;
    const s = slots[current]; s.age = s.power = 0; s.on = !!place; s.data = []; s.place = place; if (!place) return;
    s.ends = [...place.links.map(p => [p, 0]), ...place.linkedBy.map(p => [p, 1])].filter(([p]) => p.d); // never an arc to nowhere
    s.best = new Set([...s.ends].sort(([p], [r]) => r.size - p.size).slice(0, 5)); // the strongest few stay visible while nobody asks
    s.crowd = min(max((s.ends.length - 12)/70, 0), 1); fill(s); send();
  }
  function fill(s) { // where everything stands at the moment
    const {place, ends, best} = s, slot = slots.indexOf(s), data = s.data = []; if (!place?.d) return;
    const stand = p => p.d.map(x => x*(1 + stage.foot(p) - (stage.world.u.uLift || 0))), a = stand(place); // longer than 1 if the place floats above the ground
    ends.forEach((end, i) => {
      const [p, kind] = end, rank = best.has(end) ? .49 : 0;
      const spread = (i*.618034) % 1; // golden ratio: neighbours in the list get very different heights and phases
      const b = stand(p); data.push(...a, kind + rank, ...b, slot + .001 + spread*.998, ...b, 2 + rank, ...(p.tip || b), slot + .25 + kind*.5);
    });
    data.push(...a, 3.49, ...(place.tip || a), slot + .5);
  }
  function send() { gl.bindBuffer(gl.ARRAY_BUFFER, lines); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([...slots[0].data, ...slots[1].data]), gl.DYNAMIC_DRAW); }
  function glow(dt) { // true while something still grows or fades
    const still = by === 'tour' ? 1 : 0; let busy = abs(resting - still) > .002; resting = calm.matches ? still : resting + max(-dt/.3, min(dt/.8, still - resting));
    for (const s of slots) {
      const goal = s.on ? 1 : 0; s.age = calm.matches ? 9 : s.age + dt;
      s.power = calm.matches ? goal : s.power + max(-dt/FADE, min(dt/.15, goal - s.power));
      if (abs(s.power - goal) > .001 || s.on && s.age < GROW*2) busy = true;
    }
    return busy;
  }
  function draw(time) {
    const n = (slots[0].data.length + slots[1].data.length)/8; if (!q || !n || slots.every(s => s.power < .002)) return;
    if (stage.moves) { slots.filter(s => s.data.length).forEach(fill); send(); } // the links go with the pieces
    gl.enable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const u = use(q), {cam, texA, view: {light}} = stage; unit(0, gl.TEXTURE_CUBE_MAP, texA, u.tA);
    gl.uniform2f(u.uRes, canvas.width, canvas.height); gl.uniform1f(u.uPx, canvas.width/canvas.clientWidth); gl.uniform1f(u.uWide, style.width); gl.uniform1f(u.uBeacon, style.beacon); gl.uniform1f(u.uRest, resting);
    gl.uniform1f(u.uT, time); gl.uniform1f(u.uFlow, time ? 1 : 0); gl.uniform1f(u.uGain, light ? 1 : 1.15 + cam.s*.75); gl.uniform1f(u.uInk, light ? 1 : cam.s*style.day); gl.uniform1f(u.uRing, style.ring); // the globe is exposed darker, and seen by day
    gl.uniform4fv(u['uSlot[0]'], slots.flatMap(s => [s.age, s.power, s.crowd, GROW])); gl.uniform3fv(u['uHue[0]'], hue);
    gl.bindVertexArray(vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SEG + 1)*2, n);
  }

  /* ---------- choice ---------- */
  let shown = null, by = '', hot = null, left = 0, over = false, asked = null, kept = null, queue = [], recent = [], own = null, age = 0, rest = 0, turning = null;
  function show(place, why) {
    if (place === shown && why === by) return;
    const other = place !== shown; shown = place; by = why; if (other) light(place);
    label.dataset.by = why; tell('show', {name: place?.name ?? null, by: why}); size = null;
  }
  // The label tells the page which place to describe, so a place can only be judged with its text in place.
  const fits = (place, why = 'tour') => { const p = project(place); if (!p) return null; if (place !== shown) { label.dataset.by = why; tell('show', {name: place.name, by: why}); size = null; shown = undefined; } return spot(p); };
  const narrow = () => canvas.clientWidth <= 760, far = () => stage.cam.s > .94, close = () => stage.cam.s < .06;
  function open(place) { // in the part of the view that belongs to the planet
    const p = place.d && project(place); if (!p) return false;
    if (far()) return stage.facing(place) > .72;
    const w = canvas.clientWidth, h = root.clientHeight, wide = !narrow();
    return p[0] > w*(wide ? .4 : .08) && p[0] < w*.92 && p[1] > h*.36 && !boxes().some(b => p[0] > b[0] && p[0] < b[2] && p[1] > b[1] && p[1] < b[3]);
  }
  function next() {
    for (let round = 0; round < 2; round++) {
      for (const p of queue) if (!recent.includes(p) && open(p) && (far() && narrow() || fits(p))) { recent.push(p); if (recent.length > 8) recent = [p]; return p; }
      recent = recent.slice(-1); // everyone had a turn
    }
    return null;
  }
  function tour(dt) {
    const running = stage.running; if (!far() && !close()) { own = null; rest = .3; return null; }
    if (own) { if (running) age += dt; if (open(own) && (age < STAY || !running)) return own; own = null; rest = running ? REST : 0; }
    if ((rest -= dt) > 0) return null;
    own = next(); age = 0; if (!own) rest = 1; return own;
  }
  // On its way to the label the mouse passes other cities. As long as it gets closer to the label, it does not mean them.
  let from = null, way = 0;
  function heading(dt) {
    const to = stage.pointer, r = card.getBoundingClientRect(), far = ([x, y]) => Math.hypot(max(r.left - x, x - r.right, 0), max(r.top - y, y - r.bottom, 0));
    way = to && from && hot && !label.hidden && far(to) < min(far(from) - .5, 260) ? .25 : way - dt; from = to; return way > 0;
  }
  function step(dt) { // once per frame, true while another frame is needed
    if (stage.away || !stage.cam) { show(null, ''); hot = null; return glow(dt); }
    const busy = heading(dt); let under = stage.pointer && at(...stage.pointer); if (under && hot && busy) under = hot;
    if (under) { hot = under; left = .35; } else if (over) { hot = shown || hot; left = .35; } else if ((left -= dt) <= 0) hot = null; // time to reach the label
    if (asked) show(asked.place, 'page'); else if (hot) show(hot, 'pointer'); else if (kept) show(kept, 'kept');
    else { const p = tour(dt); show(p, p ? 'tour' : ''); }
    return !!(turn(dt) | glow(dt)) || left > 0 && !!hot;
  }

  /* ---------- turning the planet ---------- */
  function turn(dt) {
    if (stage.drag) turning = null; // the visitor's hand wins
    if (!turning || turning.place !== shown) return false;
    turning.age += dt; const k = calm.matches ? 1 : 1 - Math.exp(-dt*turning.speed*min(1, turning.age*1.8));
    const angle = stage.face(turning.place, k); if (turning.once && angle < .003) turning = null; // otherwise keep facing it, also while the page scrolls
    return angle > .003;
  }
  // how: 'always' brings the place to the front, 'hidden' only if it is on the far side, and slowly
  function aim(place, how) {
    turning = null; if (!how || !place?.d) return;
    if (how === 'hidden' && (!stage.cam || stage.facing(place) > .3)) return;
    turning = {place, age: 0, once: how === 'hidden', speed: how === 'hidden' ? 1.3 : 3.4};
  }
  const find = name => stage.places.find(p => p.name === name && p.d);

  /* ---------- label ---------- */
  let size = null, blocked = null, last = null; const fresh = () => { blocked = null; };
  const boxes = () => blocked ||= [...document.querySelectorAll(TEXT)].map(e => e.getBoundingClientRect()).filter(r => r.width && r.bottom > 0 && r.top < innerHeight).map(r => [r.left - 10, r.top - 10, r.right + 10, r.bottom + 10]);
  for (const what of ['scroll', 'resize']) addEventListener(what, fresh, {passive: true});
  new ResizeObserver(() => { fresh(); size = null; wake(); }).observe(document.querySelector('main')); document.fonts?.ready.then(() => { fresh(); size = null; wake(); });
  function spot([x, y]) { // where the card can stand: above the place, then higher, then below; right of it, across, then left
    if (!size) { const was = label.hidden; label.hidden = false; size = [card.offsetWidth, card.offsetHeight]; label.hidden = was; }
    const [w, h] = size, W = root.clientWidth, H = root.clientHeight, all = boxes();
    const attempt = ([lead, side]) => {
      const left = min(max(x + side*w, 10), W - w - 10), top = lead > 0 ? y - lead - h : y - lead;
      if (left > x || left + w < x || x < 0 || x > W || left < 10 || top < 10 || top + h > H - 10) return null;
      return all.some(b => left < b[2] && left + w > b[0] && top < b[3] && top + h > b[1]) ? null : {left: left - x, top: top - y, lead, side};
    };
    const same = last && attempt([last.lead, last.side]); if (same) return same; // stay on one side while the planet turns
    for (const lead of [24, 12, 48, 80, 120, 170, 230, -18, -60, -120]) for (const side of [0, -.5, -1]) { const s = attempt([lead, side]); if (s) return s; }
    return null;
  }
  const hide = () => { label.hidden = true; last = null; };
  function place() {
    canvas.style.cursor = hot && stage.pointer ? 'pointer' : 'grab';
    const p = shown && !(narrow() && stage.cam.s > .5 && (by === 'tour' || by === 'page')) && project(shown), s = p && spot(p);
    if (!s) return hide(); last = s; label.hidden = false;
    label.style.transform = `translate(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px)`;
    for (const [k, v] of [['--x', s.left], ['--y', s.top], ['--from', min(-s.lead, 0)], ['--lead', abs(s.lead)]]) label.style.setProperty(k, v.toFixed(1) + 'px');
  }
  label.addEventListener('pointerenter', e => { over = e.pointerType === 'mouse'; wake(); });
  label.addEventListener('pointerleave', () => { over = false; wake(); });

  return {
    draw, step, place, hide,
    get shown() { return shown; }, get why() { return by; },
    get held() { return !!shown && by !== 'tour'; }, // the planet stands still for whoever is looking at something
    tint() { const h = stage.view.hues || HUES[stage.world.id] || HUES.any; hue = [...linear(h.out), ...linear(h.in)]; root.style.setProperty('--arc-out', h.out); root.style.setProperty('--arc-in', h.in); },
    reset() { // a new planet: `order` starts with the place to show first
      hot = asked = own = turning = null; shown = null; by = ''; over = false; recent = []; rest = 0; slots.forEach(s => { s.on = false; s.power = 0; s.data = []; }); hide();
      try { dress(); } catch (e) { console.error('No links: their shader failed.', e); q = null; }
      this.tint();
      const {first, tour, places} = stage, linked = [...places].sort((a, b) => b.linkedBy.length - a.linkedBy.length).filter((p, i, all) => p.linkedBy.length > max(1, all[0].linkedBy.length*.05)); // no odd small ones
      queue = [...new Set([first, ...tour, ...linked])].filter(p => p?.d); if (!queue.length) queue = places.filter(p => p.d);
      kept = kept && find(kept.name) || null; if (kept) aim(kept, 'always');
    },
    // Where the first place should appear, as a share of the view, and how high the horizon may be (1 top, -1 bottom).
    // Beside the links on a wide screen, in the gap between title and links on a phone.
    front() {
      const w = canvas.clientWidth, h = root.clientHeight, [title, links] = ['.role', '.links'].map(q => document.querySelector(q)?.getBoundingClientRect());
      if (!title || !links) return [.6, .69, .2];
      if (!narrow()) return [min(max(.6, (links.right + 60)/w), .85), .69, .2];
      const top = title.bottom + scrollY, gap = links.top - title.bottom; return [.4, min(max((top + gap*.78)/h, .3), .8), min(.16, 1 - 2*(top + gap*.16)/h)];
    },
    ask(name, how) { asked = name == null ? null : {place: find(name)}; if (!asked?.place) asked = null; else aim(asked.place, how); wake(); return !!asked; },
    keep(name, how) { // before the planet is ready only the name is known
      kept = name == null ? null : stage.places.find(p => p.name === name) || null; if (stage.cam && kept) { if (!kept.d) kept = null; else aim(kept, how); } wake(); return !!kept;
    },
    click(x, y, e) { // a mouse has seen the label before, so it opens the place at once
      const p = at(x, y); if (p) { show(p, 'pointer'); tell('visit', {name: p.name, event: e}); } else if (kept) { kept = null; tell('keep', {name: null}); }
    },
    tap(x, y) { // a finger has not: the first tap selects, the label or a second tap opens
      const p = at(x, y); if (kept && kept === shown && !label.hidden && (p === kept || at(x, y, kept))) return tell('visit', {name: kept.name});
      if (p) {
        let how = null; if (!fits(p, 'kept')) { if (!spot([0, 1].map(i => stage.front[i]*[canvas.clientWidth, root.clientHeight][i])) || far() && narrow()) { shown = undefined; return; } how = 'always'; }
        kept = p; aim(p, how);
      } else if (kept) kept = null; else return;
      tell('keep', {name: kept?.name ?? null});
    },
  };
};
})();
