// The kinds of world the planet can be. Pure data, plus the rule that gives every seed its kind.
// planet.js uploads each entry of `u` to whichever shader has a uniform of that name.
window.WORLDS = (() => {
'use strict';
// colours are written as sRGB hex and stored as linear light, k scales the brightness
const c = (hex, k = 1) => [1, 3, 5].map(i => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2 * k);
const ramp = (...stops) => stops.flatMap(s => c(s)); // six stops, low ground (or first band) to high ground

/* Fields
   id, name     ?type=id, and the name shown on the page
   accent, link CSS colours for hover and footer link
   shade        r,g,b of the darkening behind text; warm on warm worlds, or yellow turns olive
   kind         shape of the ground in FORMS: 0 land and sea, 1 cracked rock, 2 craters and canyons, 3 gas bands, 4 ice, 5 star, 6 smooth: all from the form; none = Earth
   form         what places look like and what they do to the ground: an entry of FORMS, see forms/. The page also says it: "Every island is ..."
   hues         colours of the links, {out: '#rrggbb', in: '#rrggbb'}, if those in arcs.js do not stand out from this ground
   floats       no ground: cities are platforms, `lift` above the surface
   land         height range above sea level where cities may stand
   clouds       number of cloud shells (desktop, phone)
   pole, tilt   spin and ring axis seen from low orbit, and from far away
   ring         inner and outer radius, rag = 0 whole, 1 broken, 2 dust, k = brightness, near = its share left in low orbit (it passes behind the title)
   rocks        n, r0, r1 (orbit), thick, size
   moon         position from low orbit and from far away, radius, colour
   halo         band standing on the horizon: kind 0 corona, 1 aurora, 2 electric shell; tall; pole and wide = the ring it closes to from afar; dim = darker behind the title
   beam         light through both poles: long, wide
   spots        storms (aurora: the third is the mountain; desert: crater and canyon): [x, y, z as seen from low orbit, size]; eye = the first is a great storm that no city may cover
   sun          turns the sun in low orbit: to the right, and up from the horizon, in radians
   skies        which phenomena may stand in its sky: [] none, left out = all
   home         what the world is called in the text of the page, if it is no planet
   u            shader settings, see the comments in world() below */
const earth = {
  id: 'earth', name: 'Earthlike world', accent: '#ffb866', link: '#8fd0ff', clouds: [7, 4], land: [.008, .11], form: 'city',
  u: {
    uDusk: [1, .34, .1], uDay: [1, .95, .88], uStar: [1, .93, .82], uNebula: 0,
    uHr: .0125, uTau: [.026, .07, .15], uSc: [.022, .095, .33], uAir: [.0016, .0125, .036], uMie: .0085, uVeil: 1,
    uCloudDay: [1, 1, 1], uCloudNight: [.034, .082, .135], uCloudLamp: [1, .5, .18], uCloud: [.38, .42],
    uWall: [.05, .062, .08], uWin: [1, .55, .2], uWin2: [.75, .88, 1], uBase: [1, .5, .17], uHaze: [.02, .09, .2], uRim: [.05, .14, .28],
    uRoad: [.42, .197, .059], uPulse: [1, .83, .6], uLift: 0, uFlare: 0, uRelief: .07,
  },
};
const lamps = (win, win2, base, k = 1) => ({uWin: c(win, k), uWin2: c(win2, k), uBase: c(base, k), uRoad: c(base, .42 * k), uPulse: c(win2, k), uCloudLamp: c(base), uLamp: c(base, k), uLamp2: c(win, k)});
const world = w => ({...earth, ...w, u: {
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

return [earth,
world({id: 'ice', name: 'Ice world', accent: '#a9e6ff', link: '#a9e6ff', kind: 4, form: 'crystal', skies: ['blackhole', 'jet', 'galaxy', 'nebula'], clouds: [2, 1], land: [-1, 1], sun: [.3, .22],
  u: {...lamps('#ffd9a0', '#d8f4ff', '#7fd4ff'),
    uVeil: .12, uForm: [3.6, 0, 1, 0], uRelief: .12, uBump: 1.2, uSunK: 1.15, 
    uPal: ramp('#0a2c4c', '#1f5c8c', '#5596c2', '#9ccbe6', '#c6dff0', '#f2f9ff'),
    uGlow: [...c('#063a6c', .1), ...c('#1c86c4', .1), ...c('#8fe8ff', .05)], uFill: c('#7fb0dc', .85), uDusk: [.75, .62, .7], uDay: [.93, .98, 1],
    uStar: [.85, .94, 1], uNebula: .8, uNeb: [...c('#0a2238'), ...c('#1c547f'), ...c('#8cc4ea')], uNebForm: [2.6, .47, .9, .8],
    uTau: [.05, .06, .09], uSc: [.035, .09, .18], uAir: [.008, .024, .046], uHr: .0145,
    uCloud: [.66, .2], uCloudNight: [.12, .19, .25], uWall: c('#7f9db5', .8), uHaze: [.07, .17, .28], uRim: [.1, .2, .3]}}),
world({id: 'lava', name: 'Lava world', shade: '34,6,3', accent: '#ffc09a', link: '#ffb27a', kind: 1, form: 'volcano', skies: [], clouds: [2, 1], land: [-1, 1], sun: [.35, .30], pole: [.1, -.3, .95], tilt: [-.3, .85, .43],
  rocks: {n: 46, r0: 1.45, r1: 2.7, thick: .26, size: .03},
  u: {...lamps('#bfeaff', '#ffffff', '#ff7a30'), uRoad: c('#ff5a18', .5),
    uCracks: [.75, .66, 1, .4], uNebDark: 1, uGlowCap: [3.2, 2], uForm: [2.2, .0062, 1.05, 0], uRelief: .17, uBump: 1.15, uSunK: 3, uVeil: .12, uMode: [0, .5, 0, .1], uRise: [3.2, -.05],
    uPal: ramp('#0b0a0b', '#1b1819', '#322d2d', '#4c4645', '#6b6462', '#8d8583'),
    uGlow: [...c('#ff2400', 1.4), ...c('#ff5208', 3), ...c('#ffc050', 1.5)], uBeat: [.5, 0], uFill: c('#a9a6bc', 2.2), uDusk: [1, .25, .05], uDay: [1, .72, .52],
    uStar: [1, .62, .32], uNebula: .8, uNeb: [...c('#2a0703'), ...c('#a02606'), ...c('#ff7e2e')], uNebForm: [2.2, .53, 1.1, 1.4],
    uTau: [.03, .1, .2], uSc: [.20, .045, .012], uAir: [.018, .005, .002], uHr: .015, uMie: .006,
    uCloud: [.62, .4], uCloudDay: c('#6b5148'), uCloudNight: [.05, .014, .006], uWall: c('#3a2a28'), uHaze: [.24, .045, .01], uRim: [.35, .08, .02], uRockC: c('#5a4038')}}),
world({id: 'gas', name: 'Gas giant', shade: '18,10,6', accent: '#ffc58a', link: '#ffc58a', kind: 3, floats: true, eye: true, skies: ['blackhole', 'galaxy', 'nebula', 'wormhole'], clouds: [0, 0], pole: [.42, .9, -.12], tilt: [.42, .85, .32],
  moon: {hero: [.80, 1.36, .40], globe: [-.62, -.36, 1.35], r: [.085, .1], colour: '#b08a68'}, spots: [[.16, .4, .9, .17], [-.36, .5, .78, .045], [.42, -.02, .9, .04]],
  u: {...lamps('#ffe2b4', '#ffffff', '#ffc070'), uLift: .014,
    uForm: [1, 1, 1, 2.6], uBump: .64, uSunK: 1.2, uVeil: .15, uMode: [1, .12, 0, 0], uPal: ramp('#7c3a1a', '#ab6236', '#cfa27c', '#f1ebe0', '#c3c8cc', '#8b949e'),
    uFill: c('#c9ccd0', .5), uDusk: [1, .5, .2], uDay: [1, .97, .93],
    uStar: [1, .86, .66], uNebula: 1, uNeb: [...c('#0c0b10'), ...c('#3a332f'), ...c('#c09468')], uNebForm: [1.7, .56, 1, .3],
    uTau: [.03, .07, .14], uSc: [.16, .105, .06], uAir: [.03, .016, .007], uHr: .012,
    uWall: c('#8a7460'), uHaze: [.14, .08, .035], uRim: [.25, .15, .08], uRockC: c('#b08a68')}}),
world({id: 'ringed', name: 'Ringed giant', shade: '16,11,6', accent: '#f5d98c', link: '#f5d98c', kind: 3, floats: true, skies: ['galaxy', 'nebula'], clouds: [0, 0], pole: [-.46, -.22, .86], tilt: [-.44, .78, .42],
  ring: {r0: 1.32, r1: 2.25, rag: 0, k: .8, near: .22, stops: ['#6e5f4c', '#c9b48e', '#f3e3c0', '#a8937a']}, rocks: {n: 26, r0: 2.35, r1: 2.9, thick: .2, size: .026},
  u: {...lamps('#ffe9b8', '#ffffff', '#ffd27a'), uLift: .014,
    uForm: [1.25, .8, .45, 0], uBump: .77, uSunK: 1.15, uVeil: .15, uMode: [1, .1, 0, 0], uPal: ramp('#8f6a3c', '#bd9560', '#dbbd88', '#ecd8ae', '#f7ebcd', '#d9c49a'),
    uFill: c('#ecd6b0', .6), uDusk: [1, .56, .2], uDay: [1, .95, .84],
    uStar: [1, .9, .7], uNebula: 1, uNeb: [...c('#08080d'), ...c('#2c2723'), ...c('#8d7650')], uNebForm: [1.6, .6, 1, .1],
    uTau: [.03, .06, .12], uSc: [.17, .13, .065], uAir: [.032, .022, .009], uHr: .012,
    uWall: c('#9a8a6a'), uHaze: [.14, .1, .04], uRim: [.26, .2, .1], uRockC: c('#7a6c5c')}}),
world({id: 'toxic', name: 'Toxic world', accent: '#c8f55a', link: '#c8f55a', kind: 0, skies: [], clouds: [3, 2],
  moon: {hero: [.78, 1.32, .42], globe: [.93, .92, .6], r: [.05, .08], colour: '#9fae6a'}, spots: [[.3, .4, .86, .5], [-.7, .1, .7, .4], [.2, -.7, .68, .4]],
  u: {...lamps('#eaff9a', '#ffffff', '#c6ff3a'),
    uGloss: .2, uStreak: 1, uMarble: [...c('#e8bc34'), .95], uForm: [2.4, .5, .7, 1.1], uRelief: .08, uBump: 2, uSunK: 1.6, uVeil: .1, uMode: [0, .5, 1, 0], uRise: [2.6, .02],
    uPal: ramp('#0a1e10', '#12381a', '#1f4e22', '#386020', '#5f7424', '#a89a3a'), uSea: [...c('#02170c'), ...c('#0a4422')],
    uGlow: [...c('#1fae10', .3), ...c('#7dff1e', .6), ...c('#e6ff8a', .6)], uBeat: [.4, 0], uFill: c('#3c8a3a', .5), uDusk: [.7, .8, .12], uDay: [.95, 1, .74],
    uStar: [.88, 1, .6], uNebula: 1, uNeb: [...c('#051203'), ...c('#2f7a0c'), ...c('#a4e03a')], uNebForm: [2.1, .5, 1, .9],
    uTau: [.12, .04, .22], uSc: [.075, .3, .03], uAir: [.012, .05, .004], uHr: .017,
    uCloud: [.5, .26], uCloudForm: [1.8, 2.2, 1.9], uCloudDay: c('#c8d47a'), uCloudNight: [.03, .06, .012], uWall: c('#3c4a2a'), uHaze: [.05, .2, .02], uRim: [.1, .3, .05]}}),
world({id: 'desert', name: 'Desert world', shade: '22,9,6', accent: '#ffb48a', link: '#ffb48a', kind: 2, form: 'dome', skies: ['blackhole', 'wormhole', 'galaxy', 'jet'], clouds: [2, 1], land: [.02, 1], sun: [.6, .42],
  moon: {hero: [-.95, 1.22, .3], globe: [-1.0, 1.02, .3], r: [.04, .06], colour: '#a07860'}, spots: [[-.36, .36, .86, .15], [-.42, .10, .90, .06], [.80, .42, .42, .05]], // great crater, both ends of the canyon
  u: {...lamps('#ffd08a', '#fff2dc', '#ffa650'),
    uForm: [1.5, 0, 1, 0], uRelief: .16, uBump: 1.15, uSunK: 3.4, uVeil: .15, uMode: [0, .24, 0, 0], uRise: [2.7, .02],
    uPal: ramp('#4a2015', '#8f4c30', '#bd7348', '#d49a6a', '#e6bd92', '#f6e0c4'), uFill: c('#dcb4a4', 1.35), uDusk: [1, .42, .2], uDay: [1, .9, .8],
    uStar: [1, .84, .66], uNebula: 1, uNeb: [...c('#1a0e0c'), ...c('#7a4634'), ...c('#f0b090')], uNebForm: [1.8, .54, .9, .8],
    uTau: [.05, .1, .18], uSc: [.17, .09, .06], uAir: [.022, .012, .008], uHr: .017, uMie: .006,
    uCloud: [.7, .16], uCloudForm: [2.2, 2.6, 1.6], uCloudDay: c('#f0c09a'), uCloudNight: [.16, .06, .03], uWall: c('#8a5a42'), uHaze: [.2, .09, .05], uRim: [.28, .13, .08]}}),
world({id: 'storm', name: 'Storm world', accent: '#c9a6ff', link: '#c9a6ff', kind: 1, skies: ['blackhole', 'galaxy', 'jet'], clouds: [5, 3], land: [.012, .2], pole: [-.1, -.3, .95], tilt: [.3, .85, .43],
  rocks: {n: 30, r0: 1.5, r1: 2.7, thick: .3, size: .028}, spots: [[.3, .4, .86, .6], [-.7, .1, .7, .5], [.2, -.7, .68, .5]],
  u: {...lamps('#8fe6ff', '#ffc2ff', '#9a6bff'),
    uCracks: [.6, .5, .8, .6], uGlowCap: [4.5, 1.6], uForm: [1.7, .0034, .85, 1.2], uRelief: .09, uBump: 2, uSunK: 1, uVeil: .12, uMode: [0, .45, 0, .3], uRise: [3, 0],
    uPal: ramp('#030309', '#07071a', '#0f0d2c', '#1b1646', '#2f2668', '#54489a'),
    uGlow: [...c('#2a1cff', .9), ...c('#3f6cff', 2.4), ...c('#c4d8ff', 2.4)], uBeat: [.3, 1], uFill: c('#4a3cc0', .42), uDusk: [.6, .3, 1], uDay: [.86, .82, 1],
    uStar: [.86, .8, 1], uNebula: 1, uNeb: [...c('#0c0424'), ...c('#46179a'), ...c('#b07bff')], uNebForm: [2, .5, 1, 1],
    uTau: [.08, .12, .05], uSc: [.12, .055, .34], uAir: [.018, .008, .062], uHr: .016,
    uCloud: [.62, .3], uCloudForm: [2.2, 1.4, 3], uCloudDay: c('#5c4aa8'), uCloudNight: [.03, .02, .1], uWall: c('#3a3466'), uHaze: [.07, .035, .24], uRim: [.14, .08, .36], uRockC: c('#4a4066')}}),
world({id: 'ocean', name: 'Ocean world', accent: '#7ff0e4', link: '#7ff0e4', kind: 6, form: 'island', floats: true, skies: ['nebula', 'galaxy', 'jet', 'wormhole'], clouds: [5, 3], sun: [.1, .6],
  moon: {hero: [.84, 1.3, .42], globe: [.98, .96, .5], r: [.05, .06], colour: '#7fa6bc'}, spots: [[-.62, .55, .55, .5], [.3, -.62, .55, .62], [-.3, -.72, .62, .5]],
  u: {...lamps('#ffe2b0', '#ffffff', '#5ff5e2'), uLamp: c('#ffb45e'),
    uCyclone: 0, uForm: [1, 0, 0, 0], uRelief: .2, uBump: .78, uSunK: 2.2, uVeil: .45,
    uPal: ramp('#dcbd84', '#8fae5a', '#3f7a3a', '#1c4a2c', '#5a5048', '#a89c8c'), uSea: [...c('#032a4c'), ...c('#17a39c')],
    uFill: c('#7fc4e4', .9), uDusk: [1, .55, .3], uDay: [1, .96, .88],
    uStar: [.94, 1, .98], uNebula: 1, uNeb: [...c('#021222'), ...c('#0a4a78'), ...c('#6fdcff')], uNebForm: [1.8, .57, 1, .4],
    uTau: [.05, .06, .10], uSc: [.018, .075, .19], uAir: [.001, .010, .020], uHr: .012, uMie: .005,
    uCloud: [.74, .5], uCloudForm: [4.6, 1.5, 1.6], uCloudNight: [.16, .22, .26]}}),
world({id: 'shattered', name: 'Shattered world', shade: '15,10,6', accent: '#ffcf87', link: '#ffcf87', kind: 1, skies: [], clouds: [0, 0], land: [.012, .2], pole: [-.5, -.2, .84], tilt: [-.42, .84, .34],
  ring: {r0: 1.46, r1: 1.86, rag: 1, k: .75, near: .4, stops: ['#3c2f24', '#8d7356', '#e6c99a', '#5a4636']}, rocks: {n: 190, r0: 1.2, r1: 2.5, thick: .22, size: .034},
  u: {...lamps('#ffd99a', '#fff4dc', '#ffb040'),
    uCracks: [.5, .42, .8, .4], uGlowCap: [4, 2], uForm: [2, .005, 1.3, 0], uRelief: .12, uBump: 2.3, uSunK: 2, uVeil: .1, uEmber: .45, uMode: [0, .5, 0, 0], uRise: [2.6, -.02],
    uPal: ramp('#0c0b0b', '#1d1b1a', '#343130', '#514d49', '#77716a', '#a39b90'),
    uGlow: [...c('#b84a08', .8), ...c('#ffa62a', 2), ...c('#ffe0a0', 2)], uBeat: [.35, 0], uFill: c('#a89a88', .42), uDusk: [1, .5, .2], uDay: [1, .9, .78],
    uStar: [1, .88, .66], uNebula: 1, uNeb: [...c('#120d0b'), ...c('#6b4a30'), ...c('#ffd9a0')], uNebForm: [2.4, .47, 1.1, 1],
    uTau: [.05, .08, .13], uSc: [.14, .09, .05], uAir: [.03, .018, .009], uHr: .012, uMie: .007,
    uWall: c('#4a3f36'), uHaze: [.12, .07, .035], uRim: [.28, .19, .1], uRockC: c('#6a594a')}}),
world({id: 'sun', name: 'Star', shade: '20,5,2', accent: '#ffd9a0', link: '#ffd9a0', kind: 6, form: 'eruption', floats: true, hues: {out: '#8fe6ff', in: '#ffb8ee'}, clouds: [0, 0], skies: [],
  halo: {kind: 0, tall: .34, dim: .8}, moon: {hero: [.3, .62, .85], globe: [.42, -.52, 1.2], r: [.03, .085], colour: '#2a1a14'},
  u: {...lamps('#d8f4ff', '#ffffff', '#8fdcff'), uRelief: .06,
    uForm: [1, 0, 0, 0], uBump: 2, uSunK: 0, uSelf: .8, uVeil: .3, uPal: ramp('#240400', '#6e1500', '#b83a02', '#ee7410', '#ffb03a', '#ffe9a8'),
    uHalo: [...c('#ff5a0a', 1.1), ...c('#ff8a1e', 1.2), ...c('#ffe08a', 1.5)], uFill: c('#ff7a20', .1), uDusk: [1, .5, .15], uDay: [1, .6, .25],
    uStar: [0, 0, 0], uNebula: 1, uNeb: [...c('#140502'), ...c('#5a1c06'), ...c('#c05a1a')], uNebForm: [2.2, .56, .7, .6], uNebDark: 1,
    uTau: [.03, .12, .3], uSc: [0, 0, 0], uAir: [.07, .019, .003], uHr: .017, uMie: 0,
    uWall: c('#2c1a12'), uHaze: [.4, .13, .02], uRim: [.3, .1, .02], uRockC: c('#1c1210')}}),
world({id: 'asteroid', name: 'Asteroid world', shade: '8,10,16', accent: '#ffcf9a', link: '#b9d2ee', kind: 6, form: 'mine', floats: true, clouds: [0, 0], sun: [.7, .42], pole: [-.42, .1, .9], tilt: [-.4, .84, .36],
  ring: {r0: 1.36, r1: 2.4, rag: 2, k: .7, near: .5, stops: ['#2e2722', '#6e5a48', '#b89a78', '#4a3e36']}, rocks: {n: 480, r0: 1.3, r1: 2.3, thick: .2, size: .046}, spots: [[.80, .58, .10, .24], [-.70, .66, .16, .20], [.08, .62, .78, 1.05]],
  skies: ['blackhole', 'nebula', 'galaxy', 'clouds'],
  u: {...lamps('#ffd9a0', '#ffffff', '#ffb060'),
    uForm: [1, 0, 0, 0], uRelief: .44, uBump: 1, uSunK: 3.4, uVeil: .15, uMode: [0, .3, 0, .1], uRise: [2.6, .0], uFlare: 1,
    uPal: ramp('#12161f', '#2c3442', '#4c5666', '#74808f', '#a4a8ac', '#d6d2ca'), uFill: c('#a9b4c6', 1.9), uGlow: [0, 0, 0, ...c('#ff7a18', 2), ...c('#ffc060', 2.4)], uDusk: [1, .55, .25], uDay: [1, .93, .84],
    uStar: [1, .66, .32], uNebula: 1, uNeb: [...c('#0a0c14'), ...c('#3a3038'), ...c('#c08a5a')], uNebForm: [1.9, .58, .9, .6],
    uTau: [0, 0, 0], uSc: [.006, .006, .007], uAir: [0, 0, 0], uMie: .001, uHr: .011,
    uCloud: [.6, .3], uCloudForm: [2.2, 2.8, 2.6], uCloudDay: c('#c8d0da'), uCloudNight: [.05, .07, .1], uWall: c('#4a5160'), uHaze: [.07, .09, .13], uRim: [.16, .2, .28], uRockC: c('#4a3f38')}}),
world({id: 'aurora', name: 'Aurora world', shade: '3,8,20', accent: '#8dffd6', link: '#8dffd6', kind: 6, form: 'village', clouds: [3, 2], land: [.006, .06], sun: [.2, -.10], skies: [],
  halo: {kind: 1, tall: .36, dim: .85, layers: 3, wave: .035, pole: [.05, .93, .36], wide: .5},
  u: {...lamps('#ffd9a0', '#e8fbff', '#ffb870'),
    uForm: [1, 0, 0, 0], uRelief: .17, uBump: 1.1, uSunK: 1, uVeil: .3, uMode: [0, .3, 1, 0], uRise: [2.1, .06], uGloss: .5,
    uPal: ramp('#0c2038', '#1a3b5e', '#4a7598', '#a9c6dc', '#eef6fc', '#ffffff'), uSea: [...c('#03101f'), ...c('#0c3a5a')],
    uHalo: [...c('#2dffa0', .8), ...c('#12c8b0', .6), ...c('#5a6cff', .5)], uFill: c('#6e9fd0', .75), uDusk: [.55, .75, 1], uDay: [.85, .95, 1],
    uStar: [.75, .9, 1], uNebula: 1, uNeb: [...c('#030a18'), ...c('#0a2f4a'), ...c('#1f8f8a')], uNebForm: [1.8, .56, .7, .3],
    uTau: [.06, .05, .05], uSc: [.03, .13, .26], uAir: [.002, .024, .042], uHr: .013,
    uCloud: [.60, .34], uCloudForm: [2.4, 2.4, 2.6], uCloudDay: c('#cfe4f6'), uCloudNight: [.035, .085, .13], uWall: c('#1d3048'), uHaze: [.02, .13, .17], uRim: [.05, .26, .28]}}),
world({id: 'energy', name: 'Energy world', shade: '2,7,18', accent: '#9adfff', link: '#9adfff', kind: 1, clouds: [0, 0], land: [.012, .2], pole: [.36, .57, .74], tilt: [0, .998, .06], skies: ['galaxy'],
  halo: {kind: 2, tall: .5, dim: .85}, beam: {long: 1.7, wide: .16}, rocks: {n: 110, r0: 1.35, r1: 2.6, thick: 1.5, size: .034},
  u: {...lamps('#bff0ff', '#ffffff', '#4fc4ff'),
    uForm: [1.4, .0036, .8, 0], uCracks: [.55, .5, .9, .7], uRelief: .09, uBump: 1.8, uSunK: .7, uVeil: .1, uMode: [0, .4, 0, .4], uRise: [2.7, 0], uGlowCap: [4.5, 1.6],
    uPal: ramp('#02050c', '#050d1c', '#0a1b34', '#123054', '#235080', '#5a92bc'), uGlow: [...c('#0a5cff', .8), ...c('#2fa8ff', 2.2), ...c('#d8f6ff', 2.6)], uBeat: [.5, 0],
    uHalo: [...c('#0a58d8', .7), ...c('#2f9cff', 1), ...c('#c8f2ff', 1.4)], uFill: c('#1f6fc8', .5), uDusk: [.3, .6, 1], uDay: [.7, .88, 1],
    uStar: [.5, .8, 1], uNebula: 1, uNeb: [...c('#020c1e'), ...c('#0b3f7c'), ...c('#3fb0ff')], uNebForm: [2.1, .52, .8, .9],
    uTau: [.1, .06, .03], uSc: [.012, .09, .3], uAir: [.003, .03, .08], uHr: .011,
    uWall: c('#16283e'), uHaze: [.02, .13, .3], uRim: [.06, .3, .6], uRockC: c('#33455c')}}),
// no planet at all: forms/star.js draws it and has the meaning of these settings
world({id: 'galaxy', name: 'Galaxy', form: 'star', home: 'galaxy', accent: '#ffcf9a', link: '#9fc8ff', shade: '4,5,16', skies: [],
  u: {uStar: [0, 0, 0], uNebula: 0,
    uOld: c('#ffb877'), uYoung: c('#6f9dff'), uGas: c('#ff4f8f'), uCore: c('#ffd29a'), uSmoke: c('#b98a6a'), uOrbit: c('#7f9fd0', .22), uFill: c('#4a6ea8', .5),
    uTint: ramp('#ff9d5c', '#ffe0b8', '#dfe9ff', '#84a9ff'), // stars, old to young
    uTone: ramp( // twelve kinds of body, three colours each: dark, middle, bright
      '#c04408', '#ff9c34', '#ffe6b4', '#7a1604', '#f4561a', '#ffb878', '#1c50d8', '#86b8ff', '#ffffff', // suns: yellow, red, blue
      '#7c4526', '#d09a68', '#f4e2c8', '#123a8c', '#3f86d8', '#a8e0ff', '#8a5a5c', '#dba98c', '#fbe6c6', // gas: striped, blue, pale
      '#1d5f88', '#8cc6e4', '#f6fcff', '#2a2826', '#7c756c', '#c9c0b2', '#4a1a0e', '#b25a34', '#eab088', // ice, grey rock, red rock
      '#04234c', '#2f7a3c', '#e8dcb4', '#0c0808', '#e03c06', '#ffc860', '#17301c', '#5f8a34', '#d8dc7a')}}), // sea and land, embers, moss
];
})();
// Every seed belongs to one kind. The default planet, 1862, is the Earthlike one.
window.WORLDS.of = seed => {
  const mix = n => { n = Math.imul(n ^ n >>> 15, 0x2c1b3c6d); n = Math.imul(n ^ n >>> 12, 0x297a2d39); return (n ^ n >>> 15) >>> 0; };
  const n = window.WORLDS.length; return window.WORLDS[(mix(seed) % n - mix(1862) % n + n) % n];
};
// overall brightness, the same for every world; a light theme can change these
window.WORLDS.look = {exposure: [1.1, .62], u: {uSkyK: 1, uGlowK: 1, uBloom: .34}}; // exposure in low orbit and from afar; sky, glowing things, bloom

/* Things far away in the sky. The seed picks one, or none, on its own; a world can refuse some of them (`skies`).
   kind         picture in SKYBAKE
   size         1 = as large as SKIES.at says; shift = moves [low orbit, globe, moon] by [x, y, size]
   map          half width of the picture in units of the object, speed of the flow in the disc, speed of turning, pulse along the beam
   tilt         angle, flatness of the disc, radius without flow
   glow         brightness
   friend       second copy: x, y, scale, brightness; gem = x, y, strength of a twinkling star */
window.SKIES = [
  {id: 'none'},
  {id: 'blackhole', name: 'black hole', kind: 1, size: .165, glow: .75, map: [4.4, .5, 0, 0], tilt: [.36, .22, 1.15]},
  {id: 'wormhole', name: 'wormhole', kind: 2, size: .17, glow: .8, map: [3.6, 0, .03, 0], tilt: [.5, .86, 0]},
  {id: 'nebula', name: 'nebula', kind: 3, size: .21, glow: .75, map: [3.6, 0, 0, 0], tilt: [0, 1, 0], gem: [-.35, 1.05, .2]},
  {id: 'galaxy', name: 'galaxy', kind: 4, size: .27, glow: .55, map: [3.4, 0, .008, 0], tilt: [.62, .46, 0], friend: [1.05, -1.25, .16, .8]},
  {id: 'jet', name: 'cosmic jet', kind: 5, size: .17, glow: .55, map: [5, .45, 0, .22], tilt: [.45, .36, .2]},
  {id: 'clouds', name: 'dust clouds', kind: 6, size: .26, glow: .8, map: [3.4, 0, 0, 0], tilt: [0, 1, 0], gem: [.55, .2, .12]},
];
// where a phenomenon stands on the screen, -1 to 1, and its size: in low orbit, beside the whole globe, above the moon
window.SKIES.at = {wide: [[.74, .52, 1], [.84, .76, .8], [.82, .7, .72]], tall: [[.5, .35, .36], [.62, .8, .55], [-.56, -.3, .36]]};
window.SKIES.of = (seed, world) => {
  if (seed === 1862) return null;
  const open = window.SKIES.filter(k => k.kind && (!world.skies || world.skies.includes(k.id))), roll = n => { n = Math.imul(n ^ 0x5f356495 ^ n >>> 14, 0x6c8e9cf5); n = Math.imul(n ^ n >>> 13, 0x2545f491); return ((n ^ n >>> 16) >>> 0) / 4294967296; };
  return open.length && roll(seed) < .78 ? open[Math.floor(roll(seed + 7919) * open.length)] : null; // about half of all planets, since some worlds take none
};
