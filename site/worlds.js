// The kinds of world the planet can be. Pure data, plus the rule that gives every seed its kind.
// planet.js uploads each entry of `u` to whichever shader has a uniform of that name.
window.WORLDS = (() => {
'use strict';
// colours are written as sRGB hex and stored as linear light, k scales the brightness
const c = (hex, k = 1) => [1, 3, 5].map(i => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2 * k);
// the other way round: light that the tone curve in planet.js turns into exactly this colour, for skies by day
const seen = (...hexes) => hexes.flatMap(h => c(h)).map(y => { const a = 2.43*y - 2.51, b = .59*y - .03; return (-b - Math.sqrt(b*b - .56*a*y)) / (2*a); });
const ramp = (...stops) => stops.flatMap(s => c(s)); // six stops, low ground (or first band) to high ground

/* Fields
   id, name     ?type=id, and the name shown on the page
   accent, link CSS colours for hover and footer link
   shade        r,g,b of the darkening behind text; warm on warm worlds, or yellow turns olive
   kind         shape of the ground in FORMS: 0 land and sea, 1 cracked rock, 2 craters and canyons, 3 gas bands, 4 ice, 5 star, 6 smooth: all from the form; none = Earth
   form         what places look like and what they do to the ground: an entry of FORMS, see forms/. The page also says it: "Every island is ..."
   hues         colours of the links, {out: '#rrggbb', in: '#rrggbb'}, if those in arcs.js do not stand out from this ground
   floats       places need no land: every height is allowed, and the designed opening position is kept
   land         height range above sea level where cities may stand
   clouds       number of cloud shells (desktop, phone)
   pole, tilt   spin and ring axis seen from low orbit, and from far away
   ring         inner and outer radius, rag = 0 whole, 1 broken, 2 dust, k = brightness, near = its share left in low orbit (it passes behind the title)
   rocks        n, r0, r1 (orbit), thick, size
   moon         position from low orbit and from far away, radius, colour
   halo         band standing on the horizon: kind 0 corona, 1 aurora, 2 electric shell; tall; pole and wide = the ring it closes to from afar; dim = darker behind the title
   beam         light through both poles: long, wide
   caps, moons  colours of the mushrooms and of the moons in the ring
   spots        storms (aurora: the third is the mountain; desert: crater and canyon): [x, y, z as seen from low orbit, size]; eye = the first is a great storm that no city may cover
   spin         how fast it turns, in radians per second, if not .011
   sun          turns the sun in low orbit: to the right, and up from the horizon, in radians
   skies        which phenomena may stand in its sky: [] none, left out = all
   home         what the world is called in the text of the page, if it is no planet
   u            shader settings, see the comments in world() below
   light        the same world in the light theme: accent, link, shade, hues, noon and whatever in `u` differs by day. Nothing that is baked (uForm, uBump, uRelief,
                uCracks, uCloudForm, uNeb...), or a change of theme would need a new planet. `look.light` has what all worlds share */
const earth = {
  id: 'earth', name: 'Earthlike world', accent: '#ffb866', link: '#8fd0ff', clouds: [7, 4], land: [.008, .11], form: 'city',
  light: {shade: '217,232,243', noon: [[.72, .14, .54], [-.74, .4, .54]],
    u: {uWall: c('#dccbb0'), uWin: c('#2f5f80'), uCloud: [.54, .34], uCirrus: .5, uDusk: [1, .7, .46], uSkylight: [.2, .31, .5], uMist: [.018, .034, .072], uAbove: seen('#eeedda', '#b3dbec', '#78b4e2')}},
  u: {
    uDusk: [1, .34, .1], uDay: [1, .95, .88], uStar: [1, .93, .82], uNebula: 0,
    uHr: .0125, uTau: [.026, .07, .15], uSc: [.022, .095, .33], uAir: [.0016, .0125, .036], uMie: .0085, uVeil: 1,
    uCloudDay: [1, 1, 1], uCloudNight: [.034, .082, .135], uCloudLamp: [1, .5, .18], uCloud: [.38, .42],
    uWall: [.05, .062, .08], uWin: [1, .55, .2], uWin2: [.75, .88, 1], uBase: [1, .5, .17], uHaze: [.02, .09, .2], uRim: [.05, .14, .28],
    uRoad: [.42, .197, .059], uPulse: [1, .83, .6], uLift: 0, uFlare: 0, uRelief: .07,
  },
};
const lamps = (win, win2, base, k = 1) => ({uWin: c(win, k), uWin2: c(win2, k), uBase: c(base, k), uRoad: c(base, .42 * k), uPulse: c(win2, k), uCloudLamp: c(base), uLamp: c(base, k), uLamp2: c(win, k)});
const world = w => ({...earth, light: {}, ...w, u: {
  // uFill lights the night side, uVeil is how much air glow stays over the disc (1 = all), uNeb* the smoke behind the planet,
  // uBeat: slow pulse of the glow, lightning; uGlowCap: brightest glow, how much finer cracks are close up; uCloud: threshold (higher = fewer clouds), opacity; uCyclone: spiral storms, uStreak: marbled streaks instead of clouds, uMarble: their colour and strength on the ground
  // uRelief: height of the ground in planet radii (half of it above the sea); uBump: how steep the light sees it, 1 = as steep as it is
  // form: feature size, sea level or contrast, mountain height or turbulence, storm twist
  // uSelf: light of the ground itself; uPeak: height of the mountain; uHalo: three colours for halo and beam; uFlare: rays around the sun
  // uCracks: share of main cracks, share of side cracks, hairlines, bright nodes; uNebDark: how much of the smoke is kept away from the name
  uCyclone: 0, uStreak: 0, uForm: [1.75, .505, .55, 0], uBump: 1.4, uCloudForm: [2.6, 1.9, 2.4],
  // mode: palette follows 0 height / 1 bands, noise in the palette, sea 0/1, shine (uGloss: shine of the sea)
  uMode: [0, .3, 0, 0], uRise: [2.6, .1], uSea: [...c('#04121c'), ...c('#0b3a4a')], uGlow: [0,0,0, 0,0,0, 0,0,0], uBeat: [0, 0], uSunK: 1.9, uSelf: 0, uPeak: 0, uEmber: 0, uCracks: [.6, .5, 1, 0], uNebDark: .8, uGlowCap: [6, 1.6], uGloss: 1, uMarble: [0, 0, 0, 0], uRockC: [.2, .16, .13],
  ...earth.u, uVeil: .3, ...w.u}});

// What the two themes do to every world. exposure: in low orbit and from afar; noon: where the sun stands then, seen from the camera (right, up, towards it)
// uSkyK, uGlowK, uBloom: strength of the sky, of glowing things, of bloom
// uNoon: 1 = day; uAbove: the sky at the edge of the planet, above it, overhead; uCirrus: thin clouds in it; uSkylight: its light in the shade; uMist: how fast far things take its colour
const look = {
  dark: {exposure: [1.1, .62], u: {uNoon: 0, uSkyK: 1, uGlowK: 1, uBloom: .34, uAbove: [0, 0, 0, 0, 0, 0, 0, 0, 0], uSkylight: [0, 0, 0], uMist: [0, 0, 0], uCirrus: 0, uAtlas: 0}},
  light: {exposure: [1, 1], noon: [[.6, .02, .7], [-.72, .42, .55]], accent: '#8f3f00', link: '#0b4f8a', shade: '234,241,246', hues: {out: '#0a5a9c', in: '#9a3d00'},
    u: {uNoon: 1, uSkyK: 1, uGlowK: .3, uBloom: 0, uPlate: [0, 0, 0, 0, 0, 0, 0, 0, 0], uAbove: seen('#f4eee2', '#d3e4ef', '#9cc6e6'), uSkylight: [.3, .38, .47], uMist: [.03, .052, .1], uCirrus: .5, uAtlas: 0,
      uCloudNight: [.42, .5, .6], uCloudLamp: [0, 0, 0], uHaze: [.5, .62, .72], uRim: [0, 0, 0]}},
};

return Object.assign([earth,
world({id: 'ice', name: 'Ice world', accent: '#a9e6ff', link: '#a9e6ff', kind: 4, form: 'crystal', skies: ['blackhole', 'jet', 'galaxy', 'nebula'], clouds: [2, 1], land: [-1, 1], sun: [.3, .22],
  light: {accent: '#0b4d78', link: '#0b4d78', shade: '226,235,248', hues: {out: '#a3126a', in: '#8a4300'}, noon: [[.7, .2, .5], [-.7, .42, .55]],
    u: {uSunK: 1.7, uFill: c('#8fb6e6', .75), uDusk: [1, .72, .66], uAbove: seen('#f3e9ee', '#c9d8f3', '#93aede'), uMist: [.03, .045, .07], uCirrus: .3, uSkylight: [.1, .16, .26]}},
  u: {...lamps('#ffd9a0', '#d8f4ff', '#7fd4ff'),
    uVeil: .12, uForm: [3.6, 0, 1, 0], uRelief: .12, uBump: 1.2, uSunK: 1.15, 
    uPal: ramp('#0a2c4c', '#1f5c8c', '#5596c2', '#9ccbe6', '#c6dff0', '#f2f9ff'),
    uGlow: [...c('#063a6c', .1), ...c('#1c86c4', .1), ...c('#8fe8ff', .05)], uFill: c('#7fb0dc', .85), uDusk: [.75, .62, .7], uDay: [.93, .98, 1],
    uStar: [.85, .94, 1], uNebula: .8, uNeb: [...c('#0a2238'), ...c('#1c547f'), ...c('#8cc4ea')], uNebForm: [2.6, .47, .9, .8],
    uTau: [.05, .06, .09], uSc: [.035, .09, .18], uAir: [.008, .024, .046], uHr: .0145,
    uCloud: [.66, .2], uCloudNight: [.12, .19, .25], uWall: c('#7f9db5', .8), uHaze: [.07, .17, .28], uRim: [.1, .2, .3]}}),
world({id: 'lava', name: 'Lava world', shade: '34,6,3', accent: '#ffc09a', link: '#ffb27a', kind: 1, form: 'volcano', skies: [], clouds: [2, 1], land: [-1, 1], sun: [.35, .30], pole: [.1, -.3, .95], tilt: [-.3, .85, .43],
  light: {accent: '#7a1f04', link: '#7a1f04', shade: '222,212,204', hues: {out: '#0b4a86', in: '#8a1d00'}, noon: [[.72, .2, .5], [-.72, .42, .5]],
    u: {uSunK: 3, uGlowK: 1.1, uFill: c('#c9a596', .9), uDusk: [1, .5, .26], uDay: [1, .84, .68], uAbove: seen('#f2bd86', '#d6c9be', '#b6b1b0'), uMist: [.03, .045, .06], uCirrus: .15, uSkylight: [.1, .07, .06], uCloudNight: [.2, .14, .12]}},
  rocks: {n: 46, r0: 1.45, r1: 2.7, thick: .26, size: .03},
  u: {...lamps('#bfeaff', '#ffffff', '#ff7a30'), uRoad: c('#ff5a18', .5),
    uCracks: [.75, .66, 1, .4], uNebDark: 1, uGlowCap: [3.2, 2], uForm: [2.2, .0062, 1.05, 0], uRelief: .17, uBump: 1.15, uSunK: 3, uVeil: .12, uMode: [0, .5, 0, .1], uRise: [3.2, -.05],
    uPal: ramp('#0b0a0b', '#1b1819', '#322d2d', '#4c4645', '#6b6462', '#8d8583'),
    uGlow: [...c('#ff2400', 1.4), ...c('#ff5208', 3), ...c('#ffc050', 1.5)], uBeat: [.5, 0], uFill: c('#a9a6bc', 2.2), uDusk: [1, .25, .05], uDay: [1, .72, .52],
    uStar: [1, .62, .32], uNebula: .8, uNeb: [...c('#2a0703'), ...c('#a02606'), ...c('#ff7e2e')], uNebForm: [2.2, .53, 1.1, 1.4],
    uTau: [.03, .1, .2], uSc: [.20, .045, .012], uAir: [.018, .005, .002], uHr: .015, uMie: .006,
    uCloud: [.62, .4], uCloudDay: c('#6b5148'), uCloudNight: [.05, .014, .006], uWall: c('#3a2a28'), uHaze: [.24, .045, .01], uRim: [.35, .08, .02], uRockC: c('#5a4038')}}),
world({id: 'gas', name: 'Gas giant', shade: '18,10,6', accent: '#ffc58a', link: '#ffc58a', kind: 6, form: 'storm', floats: true, skies: ['blackhole', 'galaxy', 'nebula', 'wormhole'], clouds: [3, 2], pole: [.42, .9, -.12], tilt: [.42, .85, .32], sun: [-.04, .09],
  light: {accent: '#7d3200', link: '#7d3200', shade: '231,236,222', hues: {out: '#0a4f78', in: '#96200c'}, noon: [[.7, .3, .52], [-.74, .42, .5]],
    u: {uSunK: 1.7, uFill: c('#d8c4b4', .3), uPal: ramp('#4a1606', '#93401c', '#bf7a42', '#e6cb9c', '#b9a88f', '#5f7389'), uDusk: [1, .55, .28], uAbove: seen('#f1efd6', '#d2decb', '#9fbfb0'), uMist: [.02, .03, .045], uCirrus: .2, uSkylight: [.06, .07, .08]}},
  moon: {hero: [.80, 1.36, .40], globe: [-.62, -.36, 1.35], r: [.085, .1], colour: '#b08a68'},
  u: {...lamps('#ffe2b4', '#ffffff', '#ffc070'),
    uForm: [1, 0, 0, 0], uRelief: .12, uBump: 1, uSunK: 2.1, uVeil: .3, uPal: ramp('#5e2410', '#a4532a', '#cf9a6a', '#f4e6cc', '#d8cfc2', '#8e98a6'),
    uGlow: [...c('#8fb4ff', 1.1), ...c('#bcd4ff', 4), 0, 0, 0],
    uFill: c('#d8c4b4', .5),
    uCloud: [.5, .3], uCloudForm: [2.4, 4, 2], uCloudDay: c('#ffe9c8'), uCloudNight: [.05, .05, .055], uDusk: [1, .5, .2], uDay: [1, .97, .93],
    uStar: [.5, .36, .22], uNebula: 1, uNeb: [...c('#0c0b10'), ...c('#3a332f'), ...c('#c09468')], uNebForm: [1.7, .56, 1, .3],
    uTau: [.03, .07, .14], uSc: [.16, .105, .06], uAir: [.03, .016, .007], uHr: .012,
    uWall: c('#8a7460'), uHaze: [.14, .08, .035], uRim: [.25, .15, .08], uRockC: c('#b08a68')}}),
world({id: 'ringed', name: 'Ringed giant', shade: '16,11,6', accent: '#f5d98c', link: '#f5d98c', kind: 3, form: 'moonlet', floats: true, spin: .004, skies: ['galaxy', 'nebula'], clouds: [0, 0], sun: [.12, .16],
  light: {accent: '#6b4a08', link: '#6b4a08', shade: '241,234,220', hues: {out: '#174f8a', in: '#96260c'}, noon: [[.62, .1, .66], [-.72, .42, .54]],
    u: {uSunK: 1.35, uFill: c('#c9c4c0', .75), uAbove: seen('#f8ecca', '#ece1cc', '#d0c6bb'), uMist: [.02, .03, .045], uCirrus: 0, uSkylight: [.08, .09, .11]}},
  pole: innerWidth > innerHeight ? [-.985, -.04, .11] : [-.98, -.1, .12], tilt: [-.44, .78, .42], // low orbit is just above the ring, which rises from the horizon and comes down in front of the planet
  moons: [...c('#b8b0a4'), ...c('#86745f'), ...c('#cdbb94'), ...c('#5c5a60'), ...c('#d8dfe6'), ...c('#9a6a50')], // what the moons are made of
  u: {...lamps('#ffe9b8', '#ffffff', '#ffd27a'),
    uForm: [1.25, 1, .8, 0], uBump: .77, uSunK: 1.2, uVeil: .15, uMode: [1, .1, 0, 0], uPal: ramp('#5f3f22', '#946438', '#c09a64', '#dcc08e', '#ecdcb8', '#b89a6e'),
    uIce: [...c('#6e5f4c'), ...c('#c9b48e'), ...c('#f3e3c0')], uShine: c('#e8b878', .5),
    uFill: c('#c9c4c0', .5), uDusk: [1, .56, .2], uDay: [1, .95, .84],
    uStar: [.6, .5, .36], uNebula: 1, uNeb: [...c('#08080d'), ...c('#2c2723'), ...c('#8d7650')], uNebForm: [1.6, .6, 1, .1],
    uTau: [.03, .06, .12], uSc: [.075, .055, .03], uAir: [.016, .010, .004], uHr: .012,
    uWall: c('#9a8a6a'), uHaze: [.14, .1, .04], uRim: [.26, .2, .1], uRockC: c('#7a6c5c')}}),
world({id: 'toxic', name: 'Toxic world', accent: '#c8f55a', link: '#c8f55a', kind: 6, form: 'mushroom', skies: [], clouds: [2, 1], land: [.012, .2], sun: [.1, .1],
  light: {accent: '#3d5200', link: '#3d5200', shade: '231,238,196', hues: {out: '#5a1f8a', in: '#8f2c00'}, noon: [[.7, .16, .54], [-.72, .42, .54]],
    u: {uSunK: 2, uGlowK: .75, uFill: c('#b4cc90', .7), uDusk: [1, .8, .3], uAbove: seen('#f4f0a8', '#d6e39a', '#a9c878'), uMist: [.045, .035, .09], uCirrus: .1, uSkylight: [.1, .13, .06], uCloudNight: [.3, .36, .16]}},
  moon: {hero: [.78, 1.32, .42], globe: [.93, .92, .6], r: [.05, .08], colour: '#9fae6a'}, caps: [...c('#a6f03c'), ...c('#4cf0b4'), ...c('#f0c848'), ...c('#ff7a5a')], // light of the mushrooms
  u: {...lamps('#d8ff7a', '#ffffff', '#c6ff3a'),
    uForm: [1, 0, 0, 0], uRelief: .1, uBump: 1.3, uSunK: 1.6, uVeil: .3,
    uPal: ramp('#16281a', '#4a4026', '#3a6428', '#7a8c34', '#94782c', '#d8c850'), uSea: [...c('#02170c'), ...c('#0a4422')],
    uGlow: [...c('#2fae20', .5), ...c('#6bea18', 1), ...c('#e6ff5a', 1)], uFill: c('#a4c09a', .8), uDusk: [.9, .85, .2], uDay: [.95, 1, .74],
    uStar: [.7, .8, .4], uNebula: 1, uNeb: [...c('#051203'), ...c('#2f7a0c'), ...c('#a4e03a')], uNebForm: [2.1, .5, 1, .9],
    uTau: [.12, .04, .22], uSc: [.075, .3, .03], uAir: [.012, .05, .004], uHr: .02,
    uCloud: [.55, .2], uCloudForm: [1.8, 2.2, 1.9], uCloudDay: c('#c8d47a'), uCloudNight: [.03, .06, .012], uWall: c('#3c4a2a'), uHaze: [.05, .2, .02], uRim: [.1, .3, .05]}}),
world({id: 'desert', name: 'Desert world', shade: '22,9,6', accent: '#ffb48a', link: '#ffb48a', kind: 2, form: 'dome', skies: ['blackhole', 'wormhole', 'galaxy', 'jet'], clouds: [2, 1], land: [.02, 1], sun: [.6, .42],
  light: {accent: '#7c2c0a', link: '#7c2c0a', shade: '247,228,208', hues: {out: '#0b4f74', in: '#8c1a1a'}, noon: [[.78, .2, .42], [-.76, .4, .48]],
    u: {uSunK: 2.5, uFill: c('#c9a4b4', .75), uDusk: [1, .56, .32], uAbove: seen('#fbe7c4', '#f3d0b4', '#dba894'), uMist: [.025, .034, .046], uCirrus: .25, uSkylight: [.08, .07, .1]}},
  moon: {hero: [-.95, 1.22, .3], globe: [-1.0, 1.02, .3], r: [.04, .06], colour: '#a07860'}, spots: [[-.36, .36, .86, .15], [-.42, .10, .90, .06], [.80, .42, .42, .05]], // great crater, both ends of the canyon
  u: {...lamps('#ffd08a', '#fff2dc', '#ffa650'),
    uForm: [1.5, 0, 1, 0], uRelief: .16, uBump: 1.15, uSunK: 3.4, uVeil: .15, uMode: [0, .24, 0, 0], uRise: [2.7, .02],
    uPal: ramp('#4a2015', '#8f4c30', '#bd7348', '#d49a6a', '#e6bd92', '#f6e0c4'), uFill: c('#dcb4a4', 1.35), uDusk: [1, .42, .2], uDay: [1, .9, .8],
    uStar: [1, .84, .66], uNebula: 1, uNeb: [...c('#1a0e0c'), ...c('#7a4634'), ...c('#f0b090')], uNebForm: [1.8, .54, .9, .8],
    uTau: [.05, .1, .18], uSc: [.17, .09, .06], uAir: [.022, .012, .008], uHr: .017, uMie: .006,
    uCloud: [.7, .16], uCloudForm: [2.2, 2.6, 1.6], uCloudDay: c('#f0c09a'), uCloudNight: [.16, .06, .03], uWall: c('#8a5a42'), uHaze: [.2, .09, .05], uRim: [.28, .13, .08]}}),
world({id: 'storm', name: 'Storm world', accent: '#c9a6ff', link: '#c9a6ff', kind: 6, form: 'spire', floats: true, skies: ['blackhole', 'galaxy', 'jet'], clouds: [2, 1], pole: [-.1, -.3, .95], tilt: [.3, .85, .43], sun: [.1, .02],
  light: {accent: '#4a1f8c', link: '#4a1f8c', shade: '222,214,238', hues: {out: '#00585c', in: '#7d3400'}, noon: [[.74, .2, .48], [-.72, .42, .54]],
    u: {uSunK: 1.7, uGlowK: .8, uFill: c('#a99cd0', .9), uDusk: [.9, .62, 1], uAbove: seen('#f0dff0', '#cbbfe2', '#b4acd8'), uMist: [.03, .038, .03], uCirrus: .25, uSkylight: [.1, .09, .15], uCloudNight: [.26, .22, .36], uCloudDay: c('#b7abd6')}},
  u: {...lamps('#8fe6ff', '#ffc2ff', '#9a6bff'),
    uForm: [1, 0, 0, 0], uRelief: .1, uBump: 1, uSunK: 1.3, uVeil: .2,
    uPal: ramp('#08080e', '#191a26', '#262838', '#3a3d52', '#4a4d64', '#7d80a0'),
    uGlow: [...c('#4a2cff', 1), ...c('#6a7cff', 2.4), ...c('#d8e4ff', 3)], uFill: c('#a2a4c4', .8), uDusk: [.7, .4, 1], uDay: [.86, .82, 1],
    uStar: [.86, .8, 1], uNebula: 1, uNeb: [...c('#0c0424'), ...c('#46179a'), ...c('#b07bff')], uNebForm: [2, .5, 1, 1],
    uTau: [.08, .12, .05], uSc: [.12, .055, .34], uAir: [.018, .008, .062], uHr: .022,
    uCloud: [.62, .3], uCloudForm: [2.2, 1.4, 3], uCloudDay: c('#9a92b4'), uCloudNight: [.03, .02, .1], uWall: c('#3a3466'), uHaze: [.07, .035, .24], uRim: [.14, .08, .36], uRockC: c('#4a4066')}}),
world({id: 'ocean', name: 'Ocean world', accent: '#7ff0e4', link: '#7ff0e4', kind: 6, form: 'island', floats: true, skies: ['nebula', 'galaxy', 'jet', 'wormhole'], clouds: [5, 3], sun: [.1, .6],
  moon: {hero: [.84, 1.3, .42], globe: [.98, .96, .5], r: [.05, .06], colour: '#7fa6bc'}, spots: [[-.62, .55, .55, .5], [.3, -.62, .55, .62], [-.3, -.72, .62, .5]],
  light: {accent: '#00616b', link: '#00616b', shade: '231,243,243', hues: {out: '#8a1f9c', in: '#9a4300'}, noon: [[.62, .3, .6], [-.62, .5, .6]],
    u: {uFill: c('#b9dcec', 1.15), uSunK: 2.9, uDusk: [1, .72, .56], uPal: ramp('#e6cf9c', '#829a50', '#42763f', '#234c30', '#64564c', '#a89c8c'), uSea: [...c('#04497a'), ...c('#1fc4b4')], uAbove: seen('#f8f3e2', '#cfe9ee', '#86c6e2'), uCloudDay: [1.1, 1.08, 1.02], uCloud: [.7, .62], uCirrus: .35}},
  u: {...lamps('#ffe2b0', '#ffffff', '#5ff5e2'), uLamp: c('#ffb45e'),
    uCyclone: 0, uForm: [1, 0, 0, 0], uRelief: .2, uBump: .78, uSunK: 2.2, uVeil: .45,
    uPal: ramp('#dcbd84', '#8fae5a', '#3f7a3a', '#1c4a2c', '#5a5048', '#a89c8c'), uSea: [...c('#032a4c'), ...c('#17a39c')],
    uFill: c('#7fc4e4', .9), uDusk: [1, .55, .3], uDay: [1, .96, .88],
    uStar: [.94, 1, .98], uNebula: 1, uNeb: [...c('#021222'), ...c('#0a4a78'), ...c('#6fdcff')], uNebForm: [1.8, .57, 1, .4],
    uTau: [.05, .06, .10], uSc: [.018, .075, .19], uAir: [.001, .010, .020], uHr: .012, uMie: .005,
    uCloud: [.74, .5], uCloudForm: [4.6, 1.5, 1.6], uCloudNight: [.16, .22, .26]}}),
world({id: 'shattered', name: 'Shattered world', shade: '15,10,6', accent: '#ffcf87', link: '#ffcf87', kind: 6, form: 'shard', floats: true, skies: [], clouds: [0, 0], pole: [-.77, .6, -.1], tilt: [-.42, .84, .34], sun: [.05, .14],
  light: {accent: '#743a00', link: '#743a00', shade: '234,234,222', hues: {out: '#0b4c84', in: '#93260a'}, noon: [[.76, .22, .44], [-.72, .42, .54]],
    u: {uSunK: 2.2, uGlowK: .9, uFill: c('#a8a0b0', .7), uDusk: [1, .66, .4], uAbove: seen('#fee3aa', '#e8e5d4', '#a6c0cc'), uMist: [.012, .02, .03], uCirrus: .25, uSkylight: [.08, .08, .11]}},
  u: {...lamps('#ffd99a', '#fff4dc', '#ffb040'),
    uForm: [1, 0, 0, 0], uRelief: .05, uBump: 1, uSunK: 2.4, uVeil: .25,
    uPal: ramp('#0c0b0b', '#2a2523', '#3f3a37', '#5d5650', '#8a8176', '#b8aa98'),
    uGlow: [...c('#d8480a', 1), ...c('#ff9a24', 2.2), ...c('#ffe0a0', 2.6)], uFill: c('#a8a096', .9), uDusk: [1, .5, .2], uDay: [1, .9, .78],
    uStar: [1, .8, .5], uNebula: 1, uNeb: [...c('#120d0b'), ...c('#6b4a30'), ...c('#ffd9a0')], uNebForm: [2.4, .47, 1.1, 1],
    uTau: [.05, .08, .13], uSc: [.10, .06, .03], uAir: [.05, .024, .008], uHr: .03, uMie: .007,
    uWall: c('#4a3f36'), uHaze: [.12, .07, .035], uRim: [.28, .19, .1], uRockC: c('#6a594a')}}),
world({id: 'sun', name: 'Star', shade: '20,5,2', accent: '#ffd9a0', link: '#ffd9a0', kind: 6, form: 'eruption', floats: true, hues: {out: '#8fe6ff', in: '#ffb8ee'}, clouds: [0, 0], skies: [],
  // a star is always day: its light theme is an engraving in two colours on blue-grey paper. uPlate: ink of the lines, dark and bright tone of the plate below
  light: {accent: '#8a1f08', link: '#8a1f08', shade: '218,227,226', hues: {out: '#0f3f6e', in: '#7a1230'},
    u: {uAtlas: 2, uPlate: [...c('#5a0f06'), ...c('#d9481c'), ...c('#f2b33c')], uAbove: seen('#e4e9e4', '#d5dfde', '#c0cfd1'), uMist: [0, 0, 0], uRockC: c('#5a0f06')}},
  halo: {kind: 0, tall: .34, dim: .8}, moon: {hero: [.3, .62, .85], globe: [.42, -.52, 1.2], r: [.03, .085], colour: '#2a1a14'},
  u: {...lamps('#d8f4ff', '#ffffff', '#8fdcff'), uRelief: .06,
    uForm: [1, 0, 0, 0], uBump: 2, uSunK: 0, uSelf: .8, uVeil: .3, uPal: ramp('#240400', '#6e1500', '#b83a02', '#ee7410', '#ffb03a', '#ffe9a8'),
    uHalo: [...c('#ff5a0a', 1.1), ...c('#ff8a1e', 1.2), ...c('#ffe08a', 1.5)], uFill: c('#ff7a20', .1), uDusk: [1, .5, .15], uDay: [1, .6, .25],
    uStar: [0, 0, 0], uNebula: 1, uNeb: [...c('#140502'), ...c('#5a1c06'), ...c('#c05a1a')], uNebForm: [2.2, .56, .7, .6], uNebDark: 1,
    uTau: [.03, .12, .3], uSc: [0, 0, 0], uAir: [.07, .019, .003], uHr: .017, uMie: 0,
    uWall: c('#2c1a12'), uHaze: [.4, .13, .02], uRim: [.3, .1, .02], uRockC: c('#1c1210')}}),
world({id: 'asteroid', name: 'Asteroid world', shade: '8,10,16', accent: '#ffcf9a', link: '#b9d2ee', kind: 6, form: 'mine', floats: true, clouds: [0, 0], sun: [.7, .42], pole: [-.42, .1, .9], tilt: [-.4, .84, .36],
  light: {accent: '#6d3b06', link: '#274b74', shade: '232,231,228', hues: {out: '#0c4c86', in: '#8c3206'}, noon: [[.74, .2, .48], [-.72, .42, .54]],
    u: {uSunK: 3.4, uGlowK: .8, uFill: c('#b4bccb', 1.3), uDay: [1, .94, .84], uAbove: seen('#eceae6', '#d5d9de', '#a9b2be'), uCirrus: 0, uSkylight: [.06, .07, .09]}},
  ring: {r0: 1.36, r1: 2.4, rag: 2, k: .7, near: .5, stops: ['#2e2722', '#6e5a48', '#b89a78', '#4a3e36']}, rocks: {n: 480, r0: 1.3, r1: 2.3, thick: .2, size: .046}, spots: [[.80, .58, .10, .24], [-.70, .66, .16, .20], [.08, .62, .78, 1.05]],
  skies: ['blackhole', 'nebula', 'galaxy', 'clouds'],
  u: {...lamps('#ffd9a0', '#ffffff', '#ffb060'),
    uForm: [1, 0, 0, 0], uRelief: .44, uBump: 1, uSunK: 3.4, uVeil: .15, uMode: [0, .3, 0, .1], uRise: [2.6, .0], uFlare: 1,
    uPal: ramp('#12161f', '#2c3442', '#4c5666', '#74808f', '#a4a8ac', '#d6d2ca'), uFill: c('#a9b4c6', 1.9), uGlow: [0, 0, 0, ...c('#ff7a18', 2), ...c('#ffc060', 2.4)], uDusk: [1, .55, .25], uDay: [1, .93, .84],
    uStar: [1, .66, .32], uNebula: 1, uNeb: [...c('#0a0c14'), ...c('#3a3038'), ...c('#c08a5a')], uNebForm: [1.9, .58, .9, .6],
    uTau: [0, 0, 0], uSc: [.006, .006, .007], uAir: [0, 0, 0], uMie: .001, uHr: .011,
    uCloud: [.6, .3], uCloudForm: [2.2, 2.8, 2.6], uCloudDay: c('#c8d0da'), uCloudNight: [.05, .07, .1], uWall: c('#4a5160'), uHaze: [.07, .09, .13], uRim: [.16, .2, .28], uRockC: c('#4a3f38')}}),
world({id: 'aurora', name: 'Aurora world', shade: '3,8,20', accent: '#8dffd6', link: '#8dffd6', kind: 6, form: 'village', clouds: [3, 2], land: [.006, .06], sun: [.2, -.10], skies: [],
  light: {accent: '#00594a', link: '#00594a', shade: '225,241,238', hues: {out: '#8f1470', in: '#8c3c00'}, noon: [[.74, .16, .5], [-.72, .42, .54]],
    u: {uSunK: 1.7, uFill: c('#94b4e0', .7), uDusk: [1, .72, .7], uGlowK: 1, uHalo: [...c('#2dff9a', 1.5), ...c('#16c8c0', 1.3), ...c('#7a5cff', 1.2)], uAbove: seen('#fbeedd', '#cfe8dc', '#a8b8e4'), uMist: [.02, .034, .06], uCirrus: 0, uSkylight: [.08, .13, .2]}},
  halo: {kind: 1, tall: .36, dim: .85, layers: 3, wave: .035, pole: [.05, .93, .36], wide: .5},
  u: {...lamps('#ffd9a0', '#e8fbff', '#ffb870'),
    uForm: [1, 0, 0, 0], uRelief: .17, uBump: 1.1, uSunK: 1, uVeil: .3, uMode: [0, .3, 1, 0], uRise: [2.1, .06], uGloss: .5,
    uPal: ramp('#0c2038', '#1a3b5e', '#4a7598', '#a9c6dc', '#eef6fc', '#ffffff'), uSea: [...c('#03101f'), ...c('#0c3a5a')],
    uHalo: [...c('#2dffa0', .8), ...c('#12c8b0', .6), ...c('#5a6cff', .5)], uFill: c('#6e9fd0', .75), uDusk: [.55, .75, 1], uDay: [.85, .95, 1],
    uStar: [.75, .9, 1], uNebula: 1, uNeb: [...c('#030a18'), ...c('#0a2f4a'), ...c('#1f8f8a')], uNebForm: [1.8, .56, .7, .3],
    uTau: [.06, .05, .05], uSc: [.03, .13, .26], uAir: [.002, .024, .042], uHr: .013,
    uCloud: [.60, .34], uCloudForm: [2.4, 2.4, 2.6], uCloudDay: c('#cfe4f6'), uCloudNight: [.035, .085, .13], uWall: c('#1d3048'), uHaze: [.02, .13, .17], uRim: [.05, .26, .28]}}),
world({id: 'energy', name: 'Energy world', shade: '2,7,18', accent: '#9adfff', link: '#9adfff', kind: 6, form: 'node', floats: true, clouds: [0, 0], pole: [.32, .94, .08], tilt: [.1, .96, .26], skies: ['galaxy'],
  light: {accent: '#0a4690', link: '#0a4690', shade: '225,232,245', hues: {out: '#7a1590', in: '#8f3a00'}, noon: [[.7, .2, .54], [-.72, .42, .54]],
    u: {uSunK: 1.8, uGlowK: .9, uFill: c('#8fb0d8', .8), uAbove: seen('#f4f6fb', '#d3dcf0', '#a3b1dc'), uMist: [.03, .04, .06], uCirrus: 0, uSkylight: [.05, .08, .14]}},
  halo: {kind: 2, tall: .5, dim: .85}, beam: {long: 1.7, wide: .16}, rocks: {n: 60, r0: 1.45, r1: 2.6, thick: 1.5, size: .026},
  u: {...lamps('#bff0ff', '#ffffff', '#4fc4ff'), uLift: .04,
    uForm: [1, 0, 0, 0], uRelief: .02, uBump: 1, uSunK: .9, uVeil: .2,
    uPal: ramp('#02050c', '#0d1624', '#1b2a3e', '#2a3f5a', '#41587a', '#6f8cb0'), uGlow: [...c('#0a5cff', .9), ...c('#2fa8ff', 1.9), ...c('#d8f6ff', 2.4)],
    uHalo: [...c('#0a58d8', .7), ...c('#2f9cff', 1), ...c('#c8f2ff', 1.4)], uFill: c('#8fb0d8', .6), uDusk: [.3, .6, 1], uDay: [.7, .88, 1],
    uStar: [.5, .8, 1], uNebula: 1, uNeb: [...c('#020c1e'), ...c('#0b3f7c'), ...c('#3fb0ff')], uNebForm: [2.1, .52, .8, .9],
    uTau: [.1, .06, .03], uSc: [.008, .05, .17], uAir: [.002, .016, .045], uHr: .02,
    uWall: c('#16283e'), uHaze: [.02, .13, .3], uRim: [.06, .3, .6], uRockC: c('#33455c')}}),
// no planet at all: forms/star.js draws it and has the meaning of these settings
world({id: 'galaxy', name: 'Galaxy', form: 'star', home: 'galaxy', accent: '#ffcf9a', link: '#9fc8ff', shade: '4,5,16', skies: [],
  // no daylight reaches a galaxy: its light theme is a star atlas, painted and printed on paper. uPigment: how much red, green and blue a wash takes away: old stars, young stars, gas, dust
  light: {accent: '#93340a', link: '#1d3f8f', shade: '243,236,222', hues: {out: '#1d3f8f', in: '#8f2a08'},
    u: {uAtlas: 1, uAbove: seen('#f4eddf', '#f2ead9', '#ece2cd'), uPigment: [.05, .34, 1.25, 1.45, .85, .16, .2, 1.4, .8, .8, 1.05, 1.2], uOrbit: c('#2a3350'), uFill: [.5, .5, .52]}},
  u: {uStar: [0, 0, 0], uNebula: 0,
    uOld: c('#ffb877'), uYoung: c('#6f9dff'), uGas: c('#ff4f8f'), uCore: c('#ffd29a'), uSmoke: c('#b98a6a'), uOrbit: c('#7f9fd0', .22), uFill: c('#4a6ea8', .5),
    uTint: ramp('#ff9d5c', '#ffe0b8', '#dfe9ff', '#84a9ff'), // stars, old to young
    uTone: ramp( // twelve kinds of body, three colours each: dark, middle, bright
      '#c04408', '#ff9c34', '#ffe6b4', '#7a1604', '#f4561a', '#ffb878', '#1c50d8', '#86b8ff', '#ffffff', // suns: yellow, red, blue
      '#7c4526', '#d09a68', '#f4e2c8', '#123a8c', '#3f86d8', '#a8e0ff', '#8a5a5c', '#dba98c', '#fbe6c6', // gas: striped, blue, pale
      '#1d5f88', '#8cc6e4', '#f6fcff', '#2a2826', '#7c756c', '#c9c0b2', '#4a1a0e', '#b25a34', '#eab088', // ice, grey rock, red rock
      '#04234c', '#2f7a3c', '#e8dcb4', '#0c0808', '#e03c06', '#ffc860', '#17301c', '#5f8a34', '#d8dc7a')}}), // sea and land, embers, moss
], {look});
})();
// Every seed belongs to one kind. The default planet, 1862, is the Earthlike one.
window.WORLDS.of = seed => {
  const mix = n => { n = Math.imul(n ^ n >>> 15, 0x2c1b3c6d); n = Math.imul(n ^ n >>> 12, 0x297a2d39); return (n ^ n >>> 15) >>> 0; };
  const n = window.WORLDS.length; return window.WORLDS[(mix(seed) % n - mix(1862) % n + n) % n];
};
/* Things far away in the sky. The seed picks one, or none, on its own; a world can refuse some of them (`skies`).
   kind         picture in SKYBAKE
   light        false = left out in the light theme: made of glow or smoke alone, it is only a stain on a bright sky
   size         1 = as large as SKIES.at says; shift = moves [low orbit, globe, moon] by [x, y, size]
   map          half width of the picture in units of the object, speed of the flow in the disc, speed of turning, pulse along the beam
   tilt         angle, flatness of the disc, radius without flow
   glow         brightness
   friend       second copy: x, y, scale, brightness; gem = x, y, strength of a twinkling star */
window.SKIES = [
  {id: 'none'},
  {id: 'blackhole', name: 'black hole', kind: 1, size: .165, glow: .75, map: [4.4, .5, 0, 0], tilt: [.36, .22, 1.15]},
  {id: 'wormhole', name: 'wormhole', light: false, kind: 2, size: .17, glow: .8, map: [3.6, 0, .03, 0], tilt: [.5, .86, 0]},
  {id: 'nebula', name: 'nebula', light: false, kind: 3, size: .21, glow: .75, map: [3.6, 0, 0, 0], tilt: [0, 1, 0], gem: [-.35, 1.05, .2]},
  {id: 'galaxy', name: 'galaxy', kind: 4, size: .27, glow: .55, map: [3.4, 0, .008, 0], tilt: [.62, .46, 0], friend: [1.05, -1.25, .16, .8]},
  {id: 'jet', name: 'cosmic jet', kind: 5, size: .17, glow: .55, map: [5, .45, 0, .22], tilt: [.45, .36, .2]},
  {id: 'clouds', name: 'dust clouds', light: false, kind: 6, size: .26, glow: .8, map: [3.4, 0, 0, 0], tilt: [0, 1, 0], gem: [.55, .2, .12]},
];
// where a phenomenon stands on the screen, -1 to 1, and its size: in low orbit, beside the whole globe, above the moon
window.SKIES.at = {wide: [[.74, .52, 1], [.84, .76, .8], [.82, .7, .72]], tall: [[.5, .35, .36], [.62, .8, .55], [-.56, -.3, .36]]};
window.SKIES.of = (seed, world) => {
  if (seed === 1862) return null;
  const open = window.SKIES.filter(k => k.kind && (!world.skies || world.skies.includes(k.id))), roll = n => { n = Math.imul(n ^ 0x5f356495 ^ n >>> 14, 0x6c8e9cf5); n = Math.imul(n ^ n >>> 13, 0x2545f491); return ((n ^ n >>> 16) >>> 0) / 4294967296; };
  return open.length && roll(seed) < .78 ? open[Math.floor(roll(seed + 7919) * open.length)] : null; // about half of all planets, since some worlds take none
};
