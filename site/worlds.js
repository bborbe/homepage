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
   kind         shape of the ground in FORMS: 0 land and sea, 1 cracked rock, 2 craters and canyons, 3 gas bands, 4 ice; none = Earth
   floats       no ground: cities are platforms, `lift` above the surface
   land         height range above sea level where cities may stand
   clouds       number of cloud shells (desktop, phone)
   pole, tilt   spin and ring axis seen from low orbit, and from far away
   ring         inner and outer radius, rag = how broken it is, k = brightness, near = its share left in low orbit (it passes behind the title)
   rocks        n, r0, r1 (orbit), thick, size
   moon         position from low orbit and from far away, radius, colour
   spots        storms: [x, y, z as seen from low orbit, size]; eye = the first is a great storm that no city may cover
   u            shader settings, see the comments in world() below */
const earth = {
  id: 'earth', name: 'Earthlike world', accent: '#ffb866', link: '#8fd0ff', clouds: [7, 4], land: [.008, .11],
  u: {
    uDusk: [1, .34, .1], uDay: [1, .95, .88], uStar: [1, .93, .82], uNebula: 0,
    uHr: .0125, uTau: [.026, .07, .15], uSc: [.022, .095, .33], uAir: [.0016, .0125, .036], uMie: .0085, uVeil: 1,
    uCloudDay: [1, 1, 1], uCloudNight: [.034, .082, .135], uCloudLamp: [1, .5, .18], uCloud: [.38, .42],
    uWall: [.05, .062, .08], uWin: [1, .55, .2], uWin2: [.75, .88, 1], uBase: [1, .5, .17], uHaze: [.02, .09, .2], uRim: [.05, .14, .28],
    uRoad: [.42, .197, .059], uPulse: [1, .83, .6], uLift: 0,
  },
};
const lamps = (win, win2, base, k = 1) => ({uWin: c(win, k), uWin2: c(win2, k), uBase: c(base, k), uRoad: c(base, .42 * k), uPulse: c(win2, k), uCloudLamp: c(base), uLamp: c(base, k), uLamp2: c(win, k)});
const world = w => ({...earth, ...w, u: {
  // uFill lights the night side, uVeil is how much air glow stays over the disc (1 = all), uNeb* the smoke behind the planet,
  // uBeat: slow pulse of the glow, lightning; uCloud: threshold (higher = fewer clouds), opacity; uCyclone: spiral storms
  // form: feature size, sea level or contrast, mountain height or turbulence, storm twist
  uCyclone: 0, uForm: [1.75, .505, .55, 0], uBump: 2.2, uCloudForm: [2.6, 1.9, 2.4],
  // mode: palette follows 0 height / 1 bands, noise in the palette, sea 0/1, shine
  uMode: [0, .3, 0, 0], uRise: [2.6, .1], uSea: [...c('#04121c'), ...c('#0b3a4a')], uGlow: [0,0,0, 0,0,0, 0,0,0], uBeat: [0, 0], uSunK: 1.9, uEmber: 0, uRockC: [.2, .16, .13],
  ...earth.u, uVeil: .3, ...w.u}});

return [earth,
world({id: 'ice', name: 'Ice world', accent: '#a9e6ff', link: '#a9e6ff', kind: 4, clouds: [3, 2], land: [.0, .2],
  u: {...lamps('#ffd9a0', '#d8f4ff', '#7fd4ff'),
    uForm: [3.2, 0, 1, 0], uBump: 4.5, uSunK: 1.15, uMode: [0, .32, 0, .5], uRise: [2.3, .05],
    uPal: ramp('#0c3f6e', '#2b78aa', '#6db4d8', '#a9d8ec', '#dbf1fa', '#ffffff'),
    uGlow: [...c('#0a5c9c', .16), ...c('#2fb4e6', .16), ...c('#8fe8ff', .1)], uFill: c('#6fb6e6', 1.15), uDusk: [.75, .62, .7], uDay: [.93, .98, 1],
    uStar: [.85, .94, 1], uNebula: 1, uNeb: [...c('#0a2238'), ...c('#1f5f8f'), ...c('#a8dcff')], uNebForm: [2.6, .47, .9, .8],
    uTau: [.05, .06, .09], uSc: [.10, .19, .34], uAir: [.012, .034, .062], uHr: .0145,
    uCloud: [.5, .3], uCloudNight: [.12, .19, .25], uWall: c('#7f9db5', .8), uHaze: [.07, .17, .28], uRim: [.1, .2, .3]}}),
world({id: 'lava', name: 'Lava world', shade: '34,6,3', accent: '#ff9a5c', link: '#ffb27a', kind: 1, clouds: [3, 2], land: [.012, .2], pole: [.1, -.3, .95], tilt: [-.3, .85, .43],
  rocks: {n: 46, r0: 1.45, r1: 2.7, thick: .26, size: .03},
  u: {...lamps('#bfeaff', '#ffffff', '#ff7a30'), uRoad: c('#ff5a18', .5),
    uForm: [1.9, .013, 1.05, 0], uBump: 4, uSunK: 2.2, uVeil: .12, uMode: [0, .5, 0, .1], uRise: [3.2, -.05],
    uPal: ramp('#0c0706', '#1c1110', '#30201c', '#4a322b', '#6b4a3e', '#8d6a5a'),
    uGlow: [...c('#ff2400', 1.2), ...c('#ff3c04', 2), ...c('#ff7a1c', 1.5)], uBeat: [.5, 0], uFill: c('#c2410c', .5), uDusk: [1, .25, .05], uDay: [1, .72, .52],
    uStar: [1, .62, .32], uNebula: 1, uNeb: [...c('#2a0703'), ...c('#a02606'), ...c('#ff7e2e')], uNebForm: [2.2, .5, 1.1, 1.4],
    uTau: [.03, .12, .3], uSc: [.36, .06, .012], uAir: [.07, .0105, .0022], uHr: .015, uMie: .006,
    uCloud: [.52, .5], uCloudDay: c('#6b5148'), uCloudNight: [.05, .014, .006], uWall: c('#3a2a28'), uHaze: [.24, .045, .01], uRim: [.35, .08, .02], uRockC: c('#5a4038')}}),
world({id: 'gas', name: 'Gas giant', shade: '18,10,6', accent: '#ffc58a', link: '#ffc58a', kind: 3, floats: true, eye: true, clouds: [0, 0], pole: [.42, .9, -.12], tilt: [.42, .85, .32],
  moon: {hero: [.80, 1.36, .40], globe: [-.62, -.36, 1.35], r: [.085, .1], colour: '#b08a68'}, spots: [[.16, .4, .9, .2], [-.36, .5, .78, .07], [.3, -.1, .95, .05]],
  u: {...lamps('#ffe2b4', '#ffffff', '#ffc070'), uLift: .014,
    uForm: [1, 1, 1, 3.2], uBump: 1.4, uSunK: 1.35, uVeil: .15, uMode: [1, .16, 0, 0], uPal: ramp('#7a3516', '#b4622c', '#d89a62', '#ead0ab', '#f6ecd9', '#bfa48c'),
    uFill: c('#d8c0a4', .62), uDusk: [1, .5, .2], uDay: [1, .95, .88],
    uStar: [1, .86, .66], uNebula: 1, uNeb: [...c('#0c0b10'), ...c('#4a3322'), ...c('#d08a4a')], uNebForm: [1.7, .56, 1, .3],
    uTau: [.03, .07, .14], uSc: [.16, .105, .06], uAir: [.03, .016, .007], uHr: .012,
    uWall: c('#8a7460'), uHaze: [.14, .08, .035], uRim: [.25, .15, .08], uRockC: c('#b08a68')}}),
world({id: 'ringed', name: 'Ringed giant', shade: '16,11,6', accent: '#f5d98c', link: '#f5d98c', kind: 3, floats: true, clouds: [0, 0], pole: [-.46, -.22, .86], tilt: [-.44, .78, .42],
  ring: {r0: 1.32, r1: 2.25, rag: 0, k: .8, near: .22, stops: ['#6e5f4c', '#c9b48e', '#f3e3c0', '#a8937a']}, rocks: {n: 26, r0: 2.35, r1: 2.9, thick: .2, size: .026},
  u: {...lamps('#ffe9b8', '#ffffff', '#ffd27a'), uLift: .014,
    uForm: [1.25, .8, .45, 0], uBump: 1.2, uSunK: 1.15, uVeil: .15, uMode: [1, .1, 0, 0], uPal: ramp('#8f6a3c', '#bd9560', '#dbbd88', '#ecd8ae', '#f7ebcd', '#d9c49a'),
    uFill: c('#ecd6b0', .6), uDusk: [1, .56, .2], uDay: [1, .95, .84],
    uStar: [1, .9, .7], uNebula: 1, uNeb: [...c('#08080d'), ...c('#2c2723'), ...c('#8d7650')], uNebForm: [1.6, .6, 1, .1],
    uTau: [.03, .06, .12], uSc: [.17, .13, .065], uAir: [.032, .022, .009], uHr: .012,
    uWall: c('#9a8a6a'), uHaze: [.14, .1, .04], uRim: [.26, .2, .1], uRockC: c('#7a6c5c')}}),
world({id: 'toxic', name: 'Toxic world', accent: '#c8f55a', link: '#c8f55a', kind: 0, clouds: [6, 4],
  moon: {hero: [.78, 1.32, .42], globe: [.93, .92, .6], r: [.05, .08], colour: '#9fae6a'}, spots: [[.3, .4, .86, .5], [-.7, .1, .7, .4], [.2, -.7, .68, .4]],
  u: {...lamps('#eaff9a', '#ffffff', '#c6ff3a'),
    uForm: [2.4, .5, .7, 1.6], uBump: 3, uSunK: 1.7, uVeil: .15, uMode: [0, .5, 1, 0], uRise: [3.4, .02],
    uPal: ramp('#142a0a', '#2c5212', '#5c7a18', '#a59a1e', '#d9b52a', '#f2e27a'), uSea: [...c('#032008'), ...c('#0d5a12')],
    uGlow: [...c('#1fae10', .5), ...c('#7dff1e', .9), ...c('#e6ff8a', .8)], uBeat: [.4, 0], uFill: c('#5fae2a', .6), uDusk: [.7, .8, .12], uDay: [.95, 1, .74],
    uStar: [.88, 1, .6], uNebula: 1, uNeb: [...c('#051203'), ...c('#2f7a0c'), ...c('#b8ff3a')], uNebForm: [2.1, .5, 1, .9],
    uTau: [.12, .04, .22], uSc: [.075, .3, .03], uAir: [.012, .05, .004], uHr: .017,
    uCloud: [.42, .5], uCloudForm: [2.2, 1.3, 3.2], uCloudDay: c('#d6dc7c'), uCloudNight: [.05, .115, .018], uWall: c('#3c4a2a'), uHaze: [.05, .2, .02], uRim: [.1, .3, .05]}}),
world({id: 'desert', name: 'Desert world', shade: '22,9,6', accent: '#ffb48a', link: '#ffb48a', kind: 2, clouds: [2, 1], land: [.012, .2],
  moon: {hero: [-.95, 1.22, .3], globe: [-1.0, 1.02, .3], r: [.04, .06], colour: '#a07860'},
  u: {...lamps('#ffd08a', '#fff2dc', '#ffa650'),
    uForm: [1.5, 0, 1, 0], uBump: 3.6, uSunK: 1.75, uVeil: .15, uMode: [0, .34, 0, 0], uRise: [2.9, .06],
    uPal: ramp('#2c130d', '#74402c', '#a86a4c', '#c48a68', '#dcae8c', '#f2d6bc'), uFill: c('#e0a284', .8), uDusk: [1, .42, .2], uDay: [1, .9, .8],
    uStar: [1, .84, .66], uNebula: 1, uNeb: [...c('#1a0e0c'), ...c('#7a4634'), ...c('#f0b090')], uNebForm: [1.8, .54, .9, .8],
    uTau: [.05, .1, .18], uSc: [.27, .135, .085], uAir: [.05, .024, .0145], uHr: .017, uMie: .006,
    uCloud: [.62, .22], uCloudForm: [2.2, 2.6, 1.6], uCloudDay: c('#f0c09a'), uCloudNight: [.16, .06, .03], uWall: c('#8a5a42'), uHaze: [.2, .09, .05], uRim: [.28, .13, .08]}}),
world({id: 'storm', name: 'Storm world', accent: '#c9a6ff', link: '#c9a6ff', kind: 1, clouds: [5, 3], land: [.012, .2], pole: [-.1, -.3, .95], tilt: [.3, .85, .43],
  rocks: {n: 30, r0: 1.5, r1: 2.7, thick: .3, size: .028}, spots: [[.3, .4, .86, .6], [-.7, .1, .7, .5], [.2, -.7, .68, .5]],
  u: {...lamps('#8fe6ff', '#ffc2ff', '#9a6bff'),
    uForm: [1.7, .0075, .85, 1.2], uBump: 3.4, uSunK: 1.5, uVeil: .25, uMode: [0, .45, 0, .3], uRise: [3, 0],
    uPal: ramp('#080618', '#120e30', '#211a52', '#382b7a', '#5b46a8', '#8a78d0'),
    uGlow: [...c('#5a20ff', .9), ...c('#7a6bff', 2.2), ...c('#dfe6ff', 5)], uBeat: [.3, 1], uFill: c('#5a34d8', .62), uDusk: [.6, .3, 1], uDay: [.86, .82, 1],
    uStar: [.86, .8, 1], uNebula: 1, uNeb: [...c('#0c0424'), ...c('#46179a'), ...c('#b07bff')], uNebForm: [2, .5, 1, 1],
    uTau: [.08, .12, .05], uSc: [.12, .055, .34], uAir: [.018, .008, .062], uHr: .016,
    uCloud: [.6, .34], uCloudForm: [2.2, 1.4, 3], uCloudDay: c('#9a8ce0'), uCloudNight: [.05, .03, .15], uWall: c('#3a3466'), uHaze: [.07, .035, .24], uRim: [.14, .08, .36], uRockC: c('#4a4066')}}),
world({id: 'ocean', name: 'Ocean world', accent: '#7ff0e4', link: '#7ff0e4', kind: 0, floats: true, clouds: [7, 4],
  moon: {hero: [.84, 1.3, .42], globe: [.98, .96, .5], r: [.05, .06], colour: '#7fa6bc'}, spots: [[.24, .22, .94, .5], [-.72, .42, .55, .36], [-.1, -.72, .68, .4]],
  u: {...lamps('#ffe2b0', '#ffffff', '#5ff5e2'), uLift: .006,
    uCyclone: 1, uForm: [2.3, .64, .4, 1.5], uBump: 2, uSunK: 1.5, uVeil: .35, uMode: [0, .4, 1, 1], uRise: [5, .2],
    uPal: ramp('#d8cfa0', '#8fae6a', '#3f8a52', '#2c6b46', '#5a7a5a', '#c8d8c0'), uSea: [...c('#046a80'), ...c('#2fe0cc')],
    uFill: c('#4fd2d8', .8), uDusk: [1, .6, .5], uDay: [1, .98, .94],
    uStar: [.94, 1, .98], uNebula: 1, uNeb: [...c('#021222'), ...c('#0a4a78'), ...c('#6fdcff')], uNebForm: [1.8, .57, 1, .4],
    uTau: [.09, .035, .06], uSc: [.02, .19, .30], uAir: [.002, .03, .04], uHr: .015,
    uCloud: [.42, .5], uCloudForm: [1.7, 1.35, 2.2], uCloudNight: [.16, .25, .26], uWall: c('#c8dcdc', .5), uHaze: [.015, .15, .2], uRim: [.05, .24, .3]}}),
world({id: 'shattered', name: 'Shattered world', shade: '15,10,6', accent: '#ffcf87', link: '#ffcf87', kind: 1, clouds: [0, 0], land: [.012, .2], pole: [-.5, -.2, .84], tilt: [-.42, .84, .34],
  ring: {r0: 1.46, r1: 1.86, rag: 1, k: .75, near: .4, stops: ['#3c2f24', '#8d7356', '#e6c99a', '#5a4636']}, rocks: {n: 190, r0: 1.2, r1: 2.5, thick: .22, size: .034},
  u: {...lamps('#ffd99a', '#fff4dc', '#ffb040'),
    uForm: [2.5, .009, 1.35, 0], uBump: 5, uSunK: 2, uVeil: .1, uEmber: .45, uMode: [0, .5, 0, 0], uRise: [2.6, -.02],
    uPal: ramp('#0b0908', '#1a1614', '#2c2622', '#443a33', '#66584c', '#8f7f6e'),
    uGlow: [...c('#b84a08', .8), ...c('#ffa62a', 2.6), ...c('#fff0b8', 4)], uBeat: [.35, 0], uFill: c('#a8835c', .42), uDusk: [1, .5, .2], uDay: [1, .9, .78],
    uStar: [1, .88, .66], uNebula: 1, uNeb: [...c('#120d0b'), ...c('#6b4a30'), ...c('#ffd9a0')], uNebForm: [2.4, .47, 1.1, 1],
    uTau: [.05, .08, .13], uSc: [.14, .09, .05], uAir: [.03, .018, .009], uHr: .012, uMie: .007,
    uWall: c('#4a3f36'), uHaze: [.12, .07, .035], uRim: [.28, .19, .1], uRockC: c('#6a594a')}}),
];
})();
// Every seed belongs to one kind. The default planet, 1862, is the Earthlike one.
window.WORLDS.of = seed => {
  const mix = n => { n = Math.imul(n ^ n >>> 15, 0x2c1b3c6d); n = Math.imul(n ^ n >>> 12, 0x297a2d39); return (n ^ n >>> 15) >>> 0; };
  const n = window.WORLDS.length; return window.WORLDS[(mix(seed) % n - mix(1862) % n + n) % n];
};
