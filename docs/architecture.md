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
| `site/galaxy.js` | The one world that is no planet: a galaxy, and every place a star or planet in it |
| `site/worlds.js` | 15 kinds of world and six sky phenomena as data: palettes and settings |
| `site/moon.js` | The moon, the flight there, and the address `/impressum` |
| `site/site.css`, `moon.css`, `fonts.css` | Look of the page, of the Impressum, and the font (Archivo, two files in `site/fonts/`) |

So a new link is a change in `index.html`, another set of repositories is a change in `cities.json`, and neither needs a look at a shader. `make check` fails if one of the drawing files mentions GitHub or the account name.

## From a number to a planet

There are no textures to download. The only input is the seed, 1862 unless the address says `?seed=...`.

### 1. The seed picks a world

`WORLDS.of(seed)` hashes the seed to one of 15 kinds: Earthlike, ice, lava, gas giant, ringed giant, toxic, desert, storm, ocean, shattered, star, asteroid, aurora, energy, galaxy. `SKIES.of(seed, world)` adds something to the sky of about half of them. The seed also starts a small random number generator and moves the noise functions to another place, so two lava worlds have different cracks.

Noise needs random values that are always the same for the same grid point. The popular one-liner `fract(sin(x) * 43758.5)` depends on how a GPU rounds `sin`. The terrain here uses an integer hash instead, because WebGL2 defines unsigned integer arithmetic exactly.

### 2. A tiny planet for the CPU

JavaScript has to know where land is before it can build cities, but the terrain only exists in a shader. So the shader first draws the height into a cubemap with faces of 96×96 pixels, and `readPixels` copies it back. From then on `heightAt(direction)` answers "land or sea?" on the CPU.

A cubemap is a texture on the six sides of a cube around the planet. Unlike a flat map it has no poles where everything is squeezed together.

### 3. People move in

`populate()` looks for a part of the world with plenty of land and puts the named cities there, related ones next to each other. Then it adds a few hundred unnamed towns, so the rest is not empty. Gas, ocean and star worlds have no ground to build on; their cities stand on floating platforms.

Every city becomes a group of towers, and roads lead to its nearest neighbours if there is not too much water in between. On the default planet that is about 16,000 boxes, all drawn with **one** instanced draw call. The windows are not geometry: the fragment shader decides per window whether the light is on, and fades to an average brightness when windows get smaller than a pixel. Otherwise the skyline would flicker.

Finally the planet turns so that the named cities face the visitor: `start()` tries 36 rotations and keeps the best view.

### 4. The bake

Mountains need up to nine layers of noise, and three samples per point to know the slope. That is too much for every frame, so it is done once, into cubemaps with 1536×1536 pixels per face (768 on small screens):

| Texture | Red | Green | Blue | Alpha |
|---|---|---|---|---|
| `texA` | surface normal x | y | z | height |
| `texB` | streets | clouds | moisture, or cracks and gas bands | fine noise |
| `texD` (256 pixels) | density of city lights | | | |

One face per frame, six frames, then the planet appears. Text and links are there from the start and never wait for this.

Earth has its own pair of shaders, `BAKE` for the ground and `PLF` for the surface. The other worlds share `FORM` and `SURF`, which are compiled only when such a world is shown. `FORM` exists once per `kind` of ground, chosen with `#if`: a single shader with all kinds took over a minute to compile.

### 5. One frame

`draw()` needs about 25 draw calls for the default planet:

1. **Sky:** stars, sun, and on most worlds a nebula from a cubemap.
2. **Planet:** a sphere made from a cube, with the height moving the vertices and the normals from `texA` doing the rest.
3. **Towers.**
4. **Roads**, with pulses of light travelling along them. Added to the picture, so they glow.
5. **Clouds:** up to seven transparent spheres, one above the other. Higher ones show only the thickest parts, which looks like volume.
6. **Atmosphere**, see below.
7. **Towers again, only the tops.** Not a mistake: the atmosphere covers the whole screen and knows nothing about depth. Without this pass the skyline fades into the blue rim.
8. **Rings, rocks and a small moon,** if the world has them. Then the big moon, during a flight.

All of this goes into a multisampled target with 16-bit floats, where the sun may be brighter than white. Then follow bloom (six smaller copies of the picture, blurred on the way down and added on the way up), a filmic tone curve, gamma, and a little noise that hides colour steps in the dark sky.

### 6. The blue rim

Real atmospheric scattering follows every ray of sight through the air, and from every point on it a second ray to the sun. `ATF` walks only the first one, in 18 steps. For the second it uses a guess: the light passes through less air when the sun is high and through more when it is low, roughly

```glsl
density / (max(sunHeight, -.02) + .09)
```

Density falls exponentially with height. The planet's shadow is a cylinder with a soft edge. Blue light scatters most and red light survives the longest way, so day turns blue and dusk turns orange without anyone painting it. Each pixel starts at a slightly different distance, which turns visible steps into fine grain.

It is not physically exact, but it runs in one pass over the screen. The colours of the air are just numbers in `worlds.js`, which is how lava worlds get a red rim.

## Things in the sky

A black hole, a wormhole, a nebula, a galaxy, a cosmic jet or dust clouds can stand behind a planet. They are the list `SKIES` in `worlds.js`. A world names the ones it accepts in `skies`: `[]` means none, nothing written means all. Seed 1862 never has one; `?sky=NAME` forces one, `?sky=none` removes it.

`SKYBAKE` paints the phenomenon once into a square texture and `PHENF` draws that as one rectangle at infinity. The light around the black hole is really ray-marched, but only while painting. Discs seem to stream because two shifted copies fade into each other; galaxy and wormhole simply turn.

Low orbit, the whole globe and the moon look in directions up to 45 degrees apart, so no fixed place in the sky is visible from all three. `heavens()` therefore turns the whole starry sky a little against the camera. `SKIES.at` holds the wanted places on the screen for wide and tall windows. The direction of the moon view is copied from `moon.js`, so change both.

`halo` in a world is a band standing on the visible edge: loops of fire, aurora or electric arcs. From afar the aurora closes to a ring around the pole. `beam` is the light through the poles.

## The galaxy (galaxy.js)

A world with `scene` in `worlds.js` is drawn by a file of its own. `outfit()` creates it when it is first shown, and `realm` in `planet.js` is that object while it is in view. Sky, bloom, input, flight, tour and label stay the same; wherever the code would assume a sphere, it asks the scene instead:

| Question | Asked by |
|---|---|
| `camera(s, look)`: eye, projection and the matrix `M`, from low orbit (0) to the whole view (1) | `camera()` |
| `project(place, foot)`: where is it on the screen | `project()`, so also hit test and label |
| `facing(place)`: is it in sight | tour, `aim()` in `arcs.js` |
| `face(place, k)`: bring it to the front | `turn()` in `arcs.js` |
| `turn(x, y)`: the visitor drags | `turn()` in `planet.js` |
| `step(dt, moves, place, why)`: one frame has passed, this place is shown | `tick()` |
| `prepare()`, `draw()`: before the main target is bound, and into it | `draw()` |
| `bridge`: GLSL for the way a link takes, and the rings at its ends | `arcs.js`, one program per way |

- **Arms.** One line, angle = `WIND` · ln(radius), is used twice: in JavaScript to find sites, and in the shader `MAP`, which paints the disc from above once (old stars, young stars, dust, gas). Noise in coordinates that are wound up in the same way becomes streaks along the arms.
- **Sites.** 5000 random points in the arms. Every place takes the free one closest to those it is linked with and to its group.
- **Light and dust.** `CLOUD` walks through the disc along each ray, in up to 30 steps. Stars add light, dust takes some of it away, blue more than red, and is lit from the core. It works in a picture of about half a million pixels. Each pixel starts a little further than its neighbour, and `LAY` takes the mean of 3×3 pixels, which removes that pattern again.
- **Bodies.** A square per body; the pixel shader intersects the ray with the sphere and its ring. Sorted from far to near, drawn once solid and once for corona and air. Size follows how often a place is used: the most used are suns with planets.
- **Camera.** `home` is where it rests, `drift` how far it has gone from there, moved by a damped spring. A selected place is approached along the line of sight, so it stays under the finger. One that comes from an address or the project list also turns the galaxy until the core is behind it. A place under the mouse never moves.

`thing` and `home` in `worlds.js` are the words `page.js` puts into the text: "Every star is one of my repositories", "Back to the galaxy".

## The moon

A click on "Impressum" flies to a moon, and the text appears there. Back, Escape and the link "Back to the planet" fly home.

One number `p` goes from 0 (planet) to 1 (moon), and `want` says where it should go. Turning round in flight only changes the direction. `camera()` in `moon.js` takes the camera `planet.js` has computed and bends it: away from the planet, past the moon until both are in the picture, then down to the surface.

The moon is baked like the planet, in the first twelve frames of a flight, and deleted after the return. Visitors who never open the Impressum do not pay for it. The fragment shader adds small craters and walks towards the sun to find their shadows.

The address is real: `/impressum` also works when opened directly, bookmarked or reloaded.

| Situation | Result |
|---|---|
| Click in the page | The address becomes `/impressum`, flight, text from the hidden block in `index.html` |
| `/impressum` opened directly | `impressum.html` is a complete page. With WebGL it then fetches the homepage and puts it behind the text, so going back is a flight too |
| No JavaScript, no WebGL, a shader error, or the fetch fails | Two normal pages with normal links |
| Ctrl, Cmd or middle click | What the browser always does |
| `prefers-reduced-motion` | A cut instead of a flight |

## Cities, arcs and label (arcs.js)

- **Sites.** `populate()` places the first city, then everything linked with it, then the tour, then the most used. So the neighbourhood of the first city is around it. Size grows with the logarithm of how often a city is used.
- **Opening view.** `arcs.front()` says where the first city should stand: beside the links, or low in the gap between title and links on a phone, where it also lowers the horizon. `opening()` then tries 72 turns around that point and scores skyline, horizon, linked cities in sight and water. Worlds with `floats` keep their designed position and place the first city there.
- **Drawing.** All arcs and beacons are one instanced draw call. Two slots: the current city and the one fading out. Colours are in `HUES`, per kind of world, and nowhere else; the label gets them as `--arc-in` and `--arc-out`.
- **Who is shown.** In this order: what the page asks for (`ask`), the pointer, a kept selection (`keep`), the tour. While anything but the tour is shown, the planet does not turn by itself.
- **Label.** `spot()` measures the real label and tries places around the city until one is free. `TEXT` lists what it must not cover. If nothing is free, there is no label. On phones it stays away while the project text fills the screen.
- The label can be reached with the mouse although other cities lie on the way: `heading()` ignores them while the pointer gets closer to the label.

## When things are slow, or missing

- **Slow GPU:** the median of every 45 frames is checked. Above 24 ms the resolution drops by 18 %, repeatedly if needed, down to a limit. It never goes up again, so it cannot swing back and forth.
- **Small screen:** smaller cubemaps (about 38 MB instead of 150 MB for the two big ones), a coarser mesh, fewer cloud layers, half the rocks.
- **Hidden tab:** nothing is drawn.
- **Reduced motion:** the page starts paused and draws only when something changes. No flight, no lightning.
- **No WebGL2, or a shader does not compile:** a planet made of CSS gradients stays visible, which is also what you see during the first moments. If only the shaders of another world fail, Earth is shown.
- **WebGL context lost:** the CSS planet returns, and the page reloads when the browser offers a new context.

If it is still too slow, try in this order: smaller `FACE`, fewer cloud layers, fewer steps `N` in `ATF`, a lower pixel ratio in `resize()`.

One frame took 5 to 7 ms at 2880×1720 on an M5 Max, measured in December 2026 for every kind of world. Phones were not measured.

## Where to change things

| To change | Look at |
|---|---|
| Links and texts | `site/index.html` |
| Repositories and groups | `content/cities.json`, then `make repos` |
| Impressum | `site/index.html` **and** `site/impressum.html` |
| Brightness and colours of the galaxy | `uOld` to `uTone` in `worlds.js`, factors in `CLOUD` |
| View of the galaxy | `LOW`, `HIGH`, `ROLL`, `side()` and `depth` in `galaxy.js` |
| Default planet | `seed` at the top of `planet.js` |
| Colours, clouds, air, storms, rings of a kind of world | its entry in `worlds.js` |
| Exposure, sky brightness, glow and bloom of all worlds | `WORLDS.look` in `worlds.js` |
| Place and size of a sky phenomenon | `SKIES.at`, and `size` in its entry |
| Cloud amount | `uCloud` in `worlds.js`, a higher first number means fewer clouds |
| Thickness and colour of the air | `uHr`, `uTau`, `uSc`, `uAir` in `worlds.js` |
| Detail of textures and mesh, mountain height | `FACE`, `GRID`, `RELIEF` at the top of `planet.js` |
| Continents and mountains | `height()` in `BAKE` for Earth, `field()` in `FORM` for the others |
| Colours of the ground, strength of city lights | `PLF` for Earth, `SURF` for the others |
| Window lights | `win` in `TWF` |
| Number of towns, size of towers | `towns`, `n`, `h`, `w` in `populate()` |
| Camera, horizon, sun | `camera()` in `planet.js` |
| Turning speed | `dt*.011` in `tick()`, twice |
| Exposure | `uExp` at the end of `draw()` |
| Flight time | `THERE` and `HOME` in `moon.js` |
| Landing place and the view there | `B`, `lean`, `dip`, `low`, `end` in `camera()` in `moon.js` |

To add a kind of world, append an entry to `worlds.js`, look at it with `?type=`, and add it to `WORLDS` in `tools/browser_test.py`. This changes which kind old `?seed=` links show.

## Pitfalls

- **Misspelt uniforms fail silently.** Everything in `u` of a world is handed to each shader that has a uniform of that name.
- **Glow is squared several times in `SURF`.** Multiplying it before that burns out to white; `uGlowCap` limits the result. Look at the storm world with animation on.
- **`pow()` of a negative number is undefined in GLSL.** Use `sq()`.
- **`data-world` reads `earth-galaxy`** when there is a phenomenon, so CSS for one world needs `[data-world^=earth]`.
- **`worlds.js` must be loaded before `planet.js`.**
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

A black canvas throws no error. The test therefore copies the planet to 48×30 pixels and asks whether there is any contrast, whether all kinds of world give different pictures, and whether the lower edge is bright after landing on the moon.

GitHub's runners have no GPU, so the CPU draws there and a frame takes about a second. For that case the worlds are drawn small and without animation, and the animated flight runs with drawing switched off. The moon itself is still drawn there once, after the cut that `prefers-reduced-motion` gets.

Not covered by the automatic test: Safari, Firefox, real phones, frame rates, the text on the labels, and the contrast of text on top of the planet. axe-core cannot judge the last one.
