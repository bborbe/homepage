# How it works

The page is static HTML. Behind the text lies one `<canvas>`, and a few plain JavaScript files draw a planet on it with WebGL2. This document follows a number through the code until it is a planet, and then says where to change what.

## The split: content here, planet there

The renderer draws a list of places. It does not know that a place is a repository, that there is such a thing as GitHub, or what a click should open.

```text
content/cities.json ─┐
                     ├─ make repos ─→ site/cities.js ──→ planet.js   draws places
GitHub ──────────────┘             └→ list in index.html     ↕
                                      site/index.html ──→ page.js    says what a place means
```

| File | Knows about |
|---|---|
| `content/cities.json` | Which repositories to show and how to group them. Edited by hand, not served |
| `site/cities.js` | The result: places, their groups and their connections. Generated |
| `site/index.html` | All texts and links. Between two markers it holds a generated list of projects |
| `site/page.js` | Both sides: it puts names on labels and opens the right address |
| `site/planet.js` | Places, light, geometry, input. No content |
| `site/worlds.js` | 15 kinds of world and six sky phenomena as data: palettes and settings |
| `site/forms/*.js` | One file per form: what places look like on a kind of world, and what they do to its ground |
| `site/moon.js` | The moon, the flight there, and the address `/impressum` |
| `site/site.css`, `moon.css`, `fonts.css` | Look of the page, of the Impressum, and the font (Archivo, two files in `site/fonts/`) |

So a new link is a change in `index.html`, another set of repositories is a change in `cities.json`, and neither needs a look at a shader. `make check` fails if `planet.js`, `worlds.js`, `moon.js`, `arcs.js` or a form mentions GitHub or the account name.

## From a number to a planet

There are no textures to download. The only input is the seed, 1862 unless the address says `?seed=...`.

### 1. The seed picks a world

`WORLDS.of(seed)` hashes the seed to one of 15 kinds: Earthlike, ice, lava, gas giant, ringed giant, toxic, desert, storm, ocean, shattered, star, asteroid, aurora, energy, galaxy. `SKIES.of(seed, world)` adds something to the sky of about half of them. The seed also starts a small random number generator and moves the noise functions to another place, so two lava worlds have different cracks.

Noise needs random values that are always the same for the same grid point. The popular one-liner `fract(sin(x) * 43758.5)` depends on how a GPU rounds `sin`. The terrain here uses an integer hash instead, because WebGL2 defines unsigned integer arithmetic exactly.

### 2. A tiny planet for the CPU

JavaScript has to know where land is before it can build cities, but the terrain only exists in a shader. So the shader first draws the height into a cubemap with faces of 96×96 pixels, and `readPixels` copies it back. From then on `heightAt(direction)` answers "land or sea?" on the CPU.

A cubemap is a texture on the six sides of a cube around the planet. Unlike a flat map it has no poles where everything is squeezed together.

### 3. People move in

`populate()` looks for a part of the world with plenty of land and puts the named cities there, related ones next to each other. Then it adds a few hundred unnamed towns, so the rest is not empty.

What a place looks like is up to the *form* of the world, one file each in `site/forms/`:

| Places are | On | File |
|---|---|---|
| cities | the Earthlike world | `city.js` |
| part of the ground: islands, volcanoes, domed craters, mines, storms, spires of basalt | ocean, lava, desert, asteroid, gas giant, storm world | `island.js`, `volcano.js`, `dome.js`, `mine.js`, `storm.js`, `spire.js` |
| things that stand on it: crystals, villages, mushrooms | ice, aurora, toxic world | `crystal.js`, `village.js`, `mushroom.js` |
| ribbons of plasma that rise from a dark spot | the star | `eruption.js` |
| above the ground: moons in the ring, pieces of the burst crust, plates and gates around a bright core | ringed giant, shattered, energy world | `moonlet.js`, `shard.js`, `node.js` |
| stars and planets | the galaxy | `star.js` |

On Earth every city becomes a group of towers, and roads lead to its nearest neighbours if there is not too much water in between. On the default planet that is about 16,000 boxes, all drawn with **one** instanced draw call. The windows are not geometry: the fragment shader decides per window whether the light is on, and fades to an average brightness when windows get smaller than a pixel. Otherwise the skyline would flicker.

Finally the planet turns so that the named cities face the visitor: `start()` tries 36 rotations and keeps the best view.

### 4. The bake

Mountains need up to nine layers of noise, and three samples per point to know the slope. That is too much for every frame, so it is done once, into cubemaps with 1536×1536 pixels per face (768 on small screens):

| Texture | Red | Green | Blue | Alpha |
|---|---|---|---|---|
| `texA` | surface normal x | y | z | height |
| `texB` | streets | clouds | moisture, or cracks and gas bands | fine noise |
| `texD` (256 pixels) | density of city lights | | | |

One face per frame, six frames, then the planet appears. Text and links are there from the start and never wait for this.

Positions are chosen before this bake. Forms that shape the ground get the list of places as a texture, so a mountain can rise exactly where a place is. Asking all 400 places for every one of 14 million pixels would take seconds, so `NEAR` first notes for 24,576 patches which eight places are in reach.

Earth has its own pair of shaders, `BAKE` for the ground and `PLF` for the surface. The other worlds share `FORM` and `SURF`, unless their form brings its own, and those are compiled only when such a world is shown. `FORM` exists once per `kind` of ground, chosen with `#if`: a single shader with all kinds took over a minute to compile.

### 5. One frame

`draw()` needs about 25 draw calls for the default planet:

1. **Ground:** square tiles of 32×32 cells, only those in view, smaller ones in low orbit. The height moves their corners, so mountains stand out against the sky. The fragment shader walks towards the sun, and towards the soft light of the night side, to find shadows (`lit()`), and darkens valleys (`hollow()`).
2. **What the form puts on it** (`solid`), e.g. towers.
3. **Sky:** stars, sun, and on most worlds a nebula from a cubemap. Drawn only where nothing stands in front of it, which saves most of its cost.
4. **Glowing things of the form** (`glow`), e.g. roads with pulses of light. Added to the picture.
5. **Clouds:** up to seven transparent spheres, one above the other. Higher ones show only the thickest parts, which looks like volume.
6. **Atmosphere**, see below: once over the ground, where it ends at the mountains, and once over the sky.
7. **What stands in front of the air** (`over`), e.g. the tops of the towers.
8. **Rings, rocks and a small moon,** if the world has them. Then the big moon, during a flight.

All of this goes into a multisampled target with 16-bit floats, where the sun may be brighter than white. Then follow bloom (six smaller copies of the picture, blurred on the way down and added on the way up), a filmic tone curve, gamma, and a little noise that hides colour steps in the dark sky.

### 6. The blue rim

Real atmospheric scattering follows every ray of sight through the air, and from every point on it a second ray to the sun. `air()` walks only the first one, in 18 steps. It stops where the ground is, so far mountains fade into the air and near ones do not. For the second it uses a guess: the light passes through less air when the sun is high and through more when it is low, roughly

```glsl
density / (max(sunHeight, -.02) + .09)
```

Density falls exponentially with height. The planet's shadow is a cylinder with a soft edge. Blue light scatters most and red light survives the longest way, so day turns blue and dusk turns orange without anyone painting it. Each pixel starts at a slightly different distance, which turns visible steps into fine grain.

It is not physically exact, but it runs in one pass over the screen. The colours of the air are just numbers in `worlds.js`, which is how lava worlds get a red rim.

## Things in the sky

A black hole, a wormhole, a nebula, a galaxy, a cosmic jet or dust clouds can stand behind a planet. They are the list `SKIES` in `worlds.js`. A world names the ones it accepts in `skies`: `[]` means none, nothing written means all. Seed 1862 never has one; `?sky=NAME` forces one, `?sky=none` removes it.

`SKYBAKE` paints the phenomenon once into a square texture and `PHENF` draws that as one rectangle at infinity. The light around the black hole is really ray-marched, but only while painting. Discs seem to stream because two shifted copies fade into each other; galaxy and wormhole simply turn.

Low orbit, the whole globe and the moon look in directions up to 45 degrees apart, so no fixed place in the sky is visible from all three. `heavens()` therefore turns the whole starry sky a little against the camera. `SKIES.at` holds the wanted places on the screen for wide and tall windows. The direction of the moon view is copied from `moon.js`, so change both.

`halo` in a world is a band standing on the visible edge: aurora or electric arcs. From afar the aurora closes to a ring around the pole. The star brings its own corona, see below. `beam` is the light through the poles.

## Adding a world or a form

A **world** is an entry in `worlds.js`: colours, light, sky, and the name of a form. A **form** is a file in `site/forms/`: what the places are on this world. Towers are one form, islands another. Two worlds should not only differ in colour, so think of the form first: what would the places be here? Then check the idea as a black silhouette.

To add a world: append an entry to `worlds.js` (the comment at the top lists all fields), name its `form`, look at it with `?type=`, and add it to `WORLDS` in `tools/browser_test.py`. This changes which kind old `?seed=` links show, so do not insert it in the middle.

To add a form, copy the one that comes closest and load it in `index.html` before `planet.js`. The file adds one function to `FORMS`. The page uses its name in a sentence, "Every crater is one of my repositories", so take a noun in the singular. The function is called when a world with this form is shown for the first time, so shaders of other forms are never compiled:

```js
(window.FORMS ||= {}).crater = kit => {
  const p = kit.program(VERTEX, FRAGMENT); let stones;
  return {
    sites: {gap: p => .07 + .04*p.size, reach: p => .02 + .04*p.size, small: named => named + 150, smallGap: .04},
    ground: `vec3 ground(vec3 d,vec2 f){...}`,
    surface: `void main(){...}`,
    build(places, rnd) { stones = kit.copies(SHAPE, [3, 3], rows, [4, 4]); },
    solid(time) {}, glow(time) {}, over(time) {},
    links: {width: 1.5, path: `...`, look: `...`},
  };
};
```

Every part is optional except `build`.

| Part | What it does |
|---|---|
| `sites` | Where places may stand. `gap`: smallest distance to the others in radians. `reach`: radius of the ground a place shapes, 0 for none. `small`: how many places there are in all, given the number of named ones. `smallGap`: distance for the small ones. `cluster`: which share of them keeps close to another place, and how close; `[.5, .3]` if left out. `arrange(places, rnd)`: called before the bake, may move places (`d`) once more; `kit.apart(places, gap)` pushes them apart. Which heights are allowed is `land` in the world; `floats: true` allows every height and keeps the designed opening position |
| `ground` | GLSL for the bake. Gets the direction `d` and what the world's `kind` has made there: height (`SEA` = sea level, 0 to 1) and a mark. Returns height, mark, and a third value of your own. They end up in `texA.a`, `texB.b` and `texB.r`. `kind: 6` is a smooth ball to start from. Not possible with Earth's own ground (no `kind`) |
| `surface` | GLSL for the ground on the screen, instead of `SURF`. Everything declared in `SKIN` is there: colours of the world, light, `lit()`, `hollow()`, `high()`. Put `kit.NOISE` in front to use noise, and `kit.SLOPE` after it for `nd(p)`, noise that also returns its slope |
| `build(places, rnd)` | Called for every new planet. Named and small places in one list; a place has `d` (direction), `size` (importance 0 to 1, only named ones), `reach`, `luck` (random 0 to 1), `name`. Set `top`, the height of its tip above the sea in planet radii: there the label points to |
| `foot`, `front`, `orbit` | For places high above the ground. In `build`, set `foot` of a place to the height of its base above the sea: labels and links start there, and it is seen beyond the horizon. If the base moves, as in `shard.js`, add a function `foot(place)` that returns the present height. `front(cam)` returns the direction, as seen from low orbit, towards which the first place turns. `orbit: true` lets places travel only round the pole, so that a ring keeps its position |
| `feed(u, time)` | Called before the ground is drawn, with its uniforms: hand over what your `surface` needs besides the usual, textures too. Units 0 to 2 are taken |
| `solid`, `glow`, `over` | Draw calls at three moments of a frame, see "One frame". Depth is written in `solid`, light is added in `glow`, `over` is the usual blending in front of the air. The state of blending and depth is already set; put it back if you change it |
| `links` | How the links between places run and look: `width`, `beacon` (height of the light at an end), `path`, `ends` and `look`. It replaces parts of `ARC` in `arcs.js`, where the signatures are. Use `uRest` in your `path` and `look`, so that links stay in the background until somebody points at a place |

In `ground` the places near `d` come nearest first:

```glsl
for(int i=0;i<8;i++){Place p;if(!place(d,i,p))break;   // p.d p.reach p.size p.luck p.named
 float r=distance(d,p.d)/p.reach;                      // 0 in the middle, 1 at the edge
 h=max(h,.3*p.size*(1.-r));}
```

A place is only found within `reach` + 0.03 radians, and only eight of them, so keep `reach` close to what is really changed.

Good to know:

- Combine places so that their order does not matter, with `max` or a weighted mean. The nearest first is a different one a step further on, and `h=mix(h,...)` in a loop leaves straight seams.
- A place must not change the ground further away than `reach`, for the same reason.
- Height is a number between 0 and 1 in 8 bits. `uRelief` says how much that is in planet radii: at .12 the highest summit is .06 above the sea, and one step is .0005. Do not colour by height alone, or the steps become visible.
- `uBump: 1` is the true slope. More exaggerates the light, not the shape.
- In low orbit the sun stands on the horizon and what you see is lit by `uFill` from the upper left. `sun: [aside, rise]` in the world lifts the sun, which gives daylight.
- `kit.copies(shape, sizes, rows, rowSizes)` makes one instanced draw call and deletes it with the planet. Things drawn in `solid` stand in front of the air: call `air()` from `kit.AIR` to give them some.
- `kit.turned(d)` turns a direction from the space of the planet into that of the camera.
- `kit.use(program)` sets camera, sun and all settings of the world. Set only what is your own.
- Look at the hero view, the whole globe (scroll down) and 390x844, in colour and in grey.

## The star (forms/eruption.js)

The surface of a star is gas, so it has no light from outside, no relief and no lines drawn around anything. Nothing on it is a picture that is moved about: it is noise that changes.

- **A block of gas.** `brew()` fills a 3D texture once with noise that repeats in all directions: cells that melt into each other, clouds, threads and slow swells, one per channel. 128 texels a side, 64 on small screens. Ground, plasma and corona all look into this block, which is much cheaper than computing noise for every pixel.
- **Cells that are born and vanish.** The ground is a cut through the block along a ball. `gas()` lets that ball grow slowly, so a cell swells, drifts, merges and is gone. Before the ball has grown noticeably a second one takes over, somewhere else in the block. The two fade into each other for ever, so nothing stretches and nothing repeats. Mixing two patterns makes them paler; the square root in `gas()` makes up for that.
- **Five sizes.** From regions a tenth of the disc wide, which take about twenty seconds, to grains that live for two and are only drawn close up (not on small screens). Each size bends the next smaller one, which gives the flow.
- **Baked is only what stays:** dark spots with their rays, and long dark filaments. Both are looked up through the moving gas and so they waver. Where many places are, the ground is hotter (`act`).
- **Plasma.** A place is a bundle of wide ribbons, and `STRAND_F` draws threads on them. Prominences are the same ribbons, larger and cooler: `stir()` puts them at the edge of the star as it is seen at that moment, where they rise and fall. In front of the disc they are darker than the ground, as on the real sun.
- **Flares.** `stir()` picks a place in sight every few seconds. The ground there brightens in about a second and fades in ten, its loops with it, and a faint wave runs outwards.
- **Corona.** A band on the edge. Its pattern belongs to the ground below it, so the streamers turn with the star.

Everything follows from the time, so a paused star stands still, and with reduced motion it is one picture with a flare and a few prominences in it.

## The galaxy (forms/star.js)

The form `star` is not something that stands on a planet, it is the whole world. `planet.js` recognises that by its `camera()` and calls the form `realm` while it is in view. Sky, bloom, input, flight, tour and label stay the same; wherever the code would assume a sphere, it asks the form instead:

| Question | Asked by |
|---|---|
| `camera(s, look)`: eye, projection and the matrix `M`, from low orbit (0) to the whole view (1) | `camera()` |
| `project(place, foot)`: where is it on the screen | `project()`, so also hit test and label |
| `facing(place)`: is it in sight | tour, `aim()` in `arcs.js` |
| `face(place, k)`: bring it to the front | `turn()` in `arcs.js` |
| `turn(x, y)`: the visitor drags | `turn()` in `planet.js` |
| `step(dt, moves, place, why)`: one frame has passed, this place is shown | `tick()` |
| `prepare()`, `draw()`: before the main target is bound, and into it | `draw()` |
| `start(seed)`: another galaxy | `start()` |
| `links`: as in every form, with rings as `ends` | `arcs.js` |

- **Arms.** One line, angle = `WIND` · ln(radius), is used twice: in JavaScript to find sites, and in the shader `MAP`, which paints the disc from above once (old stars, young stars, dust, gas). Noise in coordinates that are wound up in the same way becomes streaks along the arms.
- **Sites.** 5000 random points in the arms. Every place takes the free one closest to those it is linked with and to its group.
- **Light and dust.** `CLOUD` walks through the disc along each ray, in up to 30 steps. Stars add light, dust takes some of it away, blue more than red, and is lit from the core. It works in a picture of about half a million pixels. Each pixel starts a little further than its neighbour, and `LAY` takes the mean of 3×3 pixels, which removes that pattern again.
- **Bodies.** A square per body; the pixel shader intersects the ray with the sphere and its ring. Sorted from far to near, drawn once solid and once for corona and air. Size follows how often a place is used: the most used are suns with planets.
- **Camera.** `home` is where it rests, `drift` how far it has gone from there, moved by a damped spring. A selected place is approached along the line of sight, so it stays under the finger. One that comes from an address or the project list also turns the galaxy until the core is behind it. A place under the mouse never moves.

`home` in `worlds.js` is the word `page.js` puts into "Back to the galaxy".

## The moon

A click on "Impressum" flies to a moon, and the text appears there. Back, Escape and the link "Back to the planet" fly home.

One number `p` goes from 0 (planet) to 1 (moon), and `want` says where it should go. Turning round in flight only changes the direction. `camera()` in `moon.js` takes the camera `planet.js` has computed and bends it: away from the planet, past the moon until both are in the picture, then down to the surface.

The flight follows the clock, not the number of pictures: with fewer of them each one covers more of the way, up to a quarter of a second. What a slower picture leaves over adds up in `late`, and more than a second of that ends the flight at once. So a device that draws one picture a second waits about three seconds instead of a minute.

The moon is baked like the planet, in the first frames of a flight, and deleted after the return. Visitors who never open the Impressum do not pay for it. The fragment shader adds small craters and walks towards the sun to find their shadows.

The address is real: `/impressum` also works when opened directly, bookmarked or reloaded.

| Situation | Result |
|---|---|
| Click in the page | The address becomes `/impressum`, flight, text from the hidden block in `index.html` |
| `/impressum` opened directly | `impressum.html` is a complete page. With WebGL it then fetches the homepage and puts it behind the text, so going back is a flight too |
| No JavaScript, no WebGL, a shader error, or the fetch fails | Two normal pages with normal links |
| Ctrl, Cmd or middle click | What the browser always does |
| `prefers-reduced-motion` | A cut instead of a flight |
| Fewer than about three pictures a second, or a tab that was hidden meanwhile | The flight ends early, see `late` above |

## Cities, arcs and label (arcs.js)

- **Sites.** `populate()` places the first city, then everything linked with it, then the tour, then the most used. So the neighbourhood of the first city is around it. Size grows with the logarithm of how often a city is used.
- **Opening view.** `arcs.front()` says where the first city should stand: beside the links, or low in the gap between title and links on a phone, where it also lowers the horizon. `opening()` then tries 72 turns around that point and scores skyline, horizon, linked cities in sight and water. Worlds with `floats` keep their designed position and place the first city there.
- **World first, links second.** While only the tour shows a place, its links are low, thin and faint, and just the five to the most used places are brighter. Pointing at a place, or choosing one, brings them all to full light. In GLSL that is `uRest`, 1 while nobody asks.
- **Drawing.** All arcs and beacons are one instanced draw call. Two slots: the current city and the one fading out. Colours are in `HUES`, per kind of world, and nowhere else; the label gets them as `--arc-in` and `--arc-out`.
- **Who is shown.** In this order: what the page asks for (`ask`), the pointer, a kept selection (`keep`), the tour. While anything but the tour is shown, the planet does not turn by itself.
- **Label.** `spot()` measures the real label and tries places around the city until one is free. `TEXT` lists what it must not cover. If nothing is free, there is no label. On phones it stays away while the project text fills the screen.
- The label can be reached with the mouse although other cities lie on the way: `heading()` ignores them while the pointer gets closer to the label.

## Which planet (planet.js)

| The address | What is shown |
|---|---|
| `/`, first visit | Earth, seed 1862 |
| `/`, any later visit, and a reload | A random world, but not the last one seen. Its number is put into the address |
| `?seed=`, `?type=`, `?sky=` or `?city=` | What it says, after a reload too. "New planet" and a chosen place write such an address |
| Back from another page | The same planet as before |

`localStorage` holds the last world (`world`) and a choice of play or pause that differs from the system (`motion`). Without storage every visit is the first one. `own` in the state of the history marks a number that chance has put into the address.

## Explore (page.js, planet.js)

On a phone a finger that moves up scrolls the page, so there the planet only turns sideways. The button "Explore" gives it the whole screen: one finger turns it in every direction, two change the distance, a tap chooses a place.

| Part | Where |
|---|---|
| Who sees what | The class `explore` on `<html>`. The texts turn invisible and keep their place, so the page is where it was afterwards |
| Way there and back | `show()` in `page.js`. Explore is an entry of its own in the history: "Done", Escape and the Back gesture do the same, and a reload stays there |
| Distance | `zoom` in `planet.js`, 0 to 1, takes the place of the scroll position. After the way back it glides to where the page has it |
| Fingers | `fingers` in `planet.js`. With two of them their distance counts, and the one that stays goes on turning |
| Hint | The text beside the buttons on wide screens. It goes with the first touch |

## When things are slow, or missing

- **Slow GPU:** the median of every 45 frames is checked. Above 24 ms the resolution drops by 18 %, repeatedly if needed, down to a limit. It never goes up again, so it cannot swing back and forth.
- **Phone:** up to 760 px the name and the four links take one line each, so that the world has two thirds of the first screen and its buttons are on it. The label of the tour is only the name. "Explore" gives the planet the whole screen, see above.
- **Small screen:** smaller cubemaps (about 38 MB instead of 150 MB for the two big ones), a coarser mesh, fewer cloud layers, half the rocks, a smaller block of gas for the star.
- **Hidden tab:** nothing is drawn.
- **Reduced motion:** the page starts paused and draws only when something changes. No flight, no lightning. Who presses play all the same gets a moving planet on later visits, too: a choice that differs from the system is kept as `motion` in the storage of the browser.
- **No WebGL2, or a shader does not compile:** a planet made of CSS gradients stays visible, which is also what you see during the first moments. If only the shaders of another world fail, Earth is shown.
- **WebGL context lost:** the CSS planet returns, and the page reloads when the browser offers a new context.

If it is still too slow, try in this order: smaller `FACE`, fewer cloud layers, fewer steps in `ATF` and `HAZEF`, a lower pixel ratio in `resize()`.

One frame takes 4 to 12 ms at 2880×1720 on an M5 Max, measured in low orbit in December 2026 while the machine was busy with other work. Earth, the shattered and the energy world are the lightest, the storm world (thunderclouds) and the toxic world (mushrooms, pools) the heaviest. Phones were not measured.

## Where to change things

| To change | Look at |
|---|---|
| Links and texts | `site/index.html` |
| Repositories and groups | `content/cities.json`, then `make repos` |
| Impressum | `site/index.html` **and** `site/impressum.html` |
| Brightness and colours of the galaxy | `uOld` to `uTone` in `worlds.js`, factors in `CLOUD` |
| View of the galaxy | `LOW`, `HIGH`, `ROLL`, `side()` and `depth` in `forms/star.js` |
| Default planet | `seed` at the top of `planet.js` |
| Colours, clouds, air, storms, rings of a kind of world | its entry in `worlds.js` |
| Exposure, sky brightness, glow and bloom of all worlds | `WORLDS.look` in `worlds.js` |
| Place and size of a sky phenomenon | `SKIES.at`, and `size` in its entry |
| Cloud amount | `uCloud` in `worlds.js`, a higher first number means fewer clouds |
| Thickness and colour of the air | `uHr`, `uTau`, `uSc`, `uAir` in `worlds.js` |
| Detail of textures and mesh | `FACE` at the top of `planet.js`, `tiles()` |
| Mountain height | `uRelief` in `worlds.js` |
| Continents and mountains | `height()` in `BAKE` for Earth, `field()` in `FORM` for the others |
| Colours of the ground, strength of city lights | `PLF` for Earth, `SURF` for the others |
| Window lights | `win` in `forms/city.js` |
| Number of small places | `sites.small` of the form |
| Size of towers | `n`, `h`, `w` in `forms/city.js` |
| Islands, waves, beaches | `forms/island.js` |
| Heat and movement of the star's ground | `surface` in `forms/eruption.js`: `gas(place, flow, cells per radian, cells it rises, seconds)` for each size, `hot` for the brightness |
| Eruptions, prominences, how often there are flares, corona | `forms/eruption.js`: `build()`, `ARCHES`, `stir()`, `CORONA_F` |
| Cones, craters, lava streams, smoke, embers | `forms/volcano.js` |
| Crystals and the light in them, crevasses, snow | `forms/crystal.js` |
| Impact craters, terraces, table mountains, glass domes, boulders | `forms/dome.js` |
| Shape of the asteroid, pits, towers and cranes, moored rocks | `forms/mine.js`, and `spots` of the world for its humps |
| Fjords, mountains, houses, firs, lighthouse, reflections of the aurora | `forms/village.js` |
| Storms, clouds around them, lightning in their eyes | `forms/storm.js` |
| Mushrooms, their shapes, spores, acid pools | `forms/mushroom.js`; the four colours they glow in are `caps` in `worlds.js` |
| Moons, the ring, who floats in the opening view | `forms/moonlet.js`; colours of the moons are `moons` in `worlds.js` |
| Pieces of the shattered world, how far they drift | `forms/shard.js`: `lift` in `build()` |
| Spires, thunderclouds, how often lightning strikes | `forms/spire.js`: `EVERY` |
| Plates, gates, beams of light | `forms/node.js` |
| Camera, horizon, sun | `camera()` in `planet.js` |
| Turning speed | `spin` of the world, or .011 radians per second in `tick()` |
| Flight time | `THERE` and `HOME` in `moon.js` |
| Landing place and the view there | `B`, `lean`, `dip`, `low`, `end` in `camera()` in `moon.js` |

## Pitfalls

- **Misspelt uniforms fail silently.** Everything in `u` of a world is handed to each shader that has a uniform of that name.
- **Glow is squared several times in `SURF`.** Multiplying it before that burns out to white; `uGlowCap` limits the result. Look at the storm world with animation on.
- **`pow()` of a negative number is undefined in GLSL.** Use `sq()`.
- **`data-world` reads `earth-galaxy`** when there is a phenomenon, so CSS for one world needs `[data-world^=earth]`.
- **`worlds.js` and the forms must be loaded before `planet.js`.**
- **A value at the edge of a triangle can lie outside.** With multisampling a tiny triangle gets values far beyond its corners: `exp(-t)` becomes infinite, `pow()` of a negative number is no number, and bloom makes a white spot of it. Clamp such values first.
- **Two kinds of sampler must not share a texture unit.** One that is never set points at unit 0, where a cubemap is, and then nothing is drawn. The 3D texture of the star is on unit 5.
- **Unused uniforms do not exist.** The GLSL compiler removes them, so `use()` checks for both `uEye` and `uR` before it sets the camera.
- **The planet mesh winds counter-clockwise.** With `gl.CW` you look at the inside of the far, sunlit half, which is surprisingly hard to recognise.
- **`wake()` does nothing until `texA` exists.** Without that check frames are drawn before the bake.
- **`FORM` measures cracks with screen derivatives** (`away()`), so `uTexel` has to match the size of the bake.
- **The moon is drawn after the atmosphere.** The atmosphere ignores depth and would shine through it.
- **On the moon the homepage is `inert` and `visibility:hidden`,** not `display:none`. It keeps its height, so the scroll position survives.
- **Text shading uses pseudo-elements with `z-index:-1`.** They need `isolation:isolate` on `main`, or they vanish behind the planet.
- **The Content-Security-Policy also applies to tests.** Playwright's `wait_for_function` and `add_style_tag` do not work here; `tools/browser.py` has a replacement for the first.

## Tests

`tools/check.py` reads the files, `tools/browser_test.py` opens the page in Chromium. Each check there fails on any console warning or error, any uncaught exception and any request to another host.

A black canvas throws no error. The test therefore copies the planet to 48×30 pixels and asks whether there is any contrast, whether every kind of world gives a different picture, and whether the lower edge is bright after landing on the moon.

GitHub's runners have no GPU, so the CPU draws there and a frame takes about a second. For that case the worlds are drawn small and without animation, and the animated flight runs with drawing switched off. The moon itself is still drawn there once, after the cut that `prefers-reduced-motion` gets.

Not covered by the automatic test: Safari, Firefox, real phones, frame rates, the text on the labels, and the contrast of text on top of the planet. axe-core cannot judge the last one.
