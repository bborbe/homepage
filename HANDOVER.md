# Handover: benjamin-borbe.de

State as of 2026-12-24. The new homepage is built and looks right in software rendering. It is not deployed. It runs on a Mac GPU (Chromium, Metal), but has not been tried in Safari or Firefox, or on a real phone.

## Goal

Replace the minimal link page at https://benjamin-borbe.de with something spectacular that shows Ben is an experienced developer, while staying a static homepage (HTML, CSS, JavaScript).

## Decisions

| Decision | Reason |
|---|---|
| Procedural planet as the background | Ben's choice ("B. Procedural planet": mountains, oceans, clouds, city lights, atmospheric scattering), over Matrix rain and an endless landscape flight |
| Look: low orbit at night, blue rim, sunrise, amber city lights, exaggerated skyscrapers | Ben's reference picture |
| Cities are Ben's GitHub repositories | Makes the planet personal instead of a generic tech demo |
| Plain WebGL2, no Three.js, React or build step | The page has little UI state. About 38 KB of source, nothing to maintain |
| No third-party requests, fonts embedded | Avoids sending visitor IPs to font or CDN hosts (GDPR) |
| Ten kinds of world, one per seed | Ben wanted more variety from "New planet", realism not needed. `docs/planet-reference.png` is the reference |
| All text and links are real HTML | Readable without WebGL or JavaScript, and indexable |

## Change links or repositories

Nobody has to open the planet code for this. Edit only:

| To change | Edit | Then |
|---|---|---|
| Links, texts, featured projects | `site/index.html` | nothing. `data-city="agent"` ties an entry to its city |
| First city, order of the calm tour, groups, repositories to leave out, a different address, label or note for a city | `content/cities.json` | `tools/update-repos.sh --offline` |
| The repositories themselves (new ones, new dependencies) | nothing | `tools/update-repos.sh` |

The script checks `content/cities.json` and stops with a message if a name is unknown. It writes `content/fetched.json`, `site/cities.js` and the list between the two "all projects" markers in `site/index.html`. Do not edit those by hand.

A featured project that is not a city (for example not on GitHub) is a normal entry without `data-city`.

## Run it

```bash
python3 -m http.server 8000     # then open http://localhost:8000
```

Opening `index.html` directly from disk also works.

Screenshots, for checking visual changes:

```bash
pip install playwright && playwright install chromium
tools/shot.py hero.jpg
tools/shot.py projects.jpg --scroll 1.05
tools/shot.py phone.jpg --size 390x844
tools/shot.py other.jpg --seed 4711
```

Add `--software` on a machine without a GPU. The script prints console and shader errors. By default it uses reduced motion, so the picture is repeatable; `--motion` turns the animation on.

## Files

| File | Purpose | Deploy |
|---|---|---|
| `index.html` | All content | yes |
| `site.css` | Look of the page. Colours of label and connections are variables in the second `:root` rule | yes |
| `worlds.js` | The ten kinds of world: palettes and settings, and the rule from seed to kind | yes |
| `planet.js` | Renderer, world generation, input | yes |
| `moon.js` | The moon, the flight to it, and the routing of the Impressum | yes |
| `arcs.js` | Which city is shown, the arcs of light between cities, where the label stands | yes |
| `page.js` | The only link between page and planet: wording of the label, addresses, project lists, "Copy link", `?city=` | yes |
| `cities.js` | Data: names, notes, groups and links between cities. Generated, the shape is described at its top | yes |
| `moon.css` | Look of the Impressum, used by both HTML files | yes |
| `impressum.html` | The Impressum as a page of its own, served for `/impressum` | yes |
| `fonts.css` | Archivo, subset and embedded as base64 (SIL OFL) | yes |
| `content/cities.json` | Choices made by hand, see above | no |
| `content/fetched.json` | What GitHub said last time | no |
| `tools/update-repos.sh` | Builds `cities.js` and the list of all projects using `gh` and `jq` | no |
| `tools/shot.py` | Screenshot helper | no |
| `README.md`, `HANDOVER.md` | Documentation | no |

## Open tasks

In the order I would do them:

1. **Repositories.** Done: 228 cities with 703 connections. See "Change links or repositories".
2. **Test on real hardware.** Chrome, Safari and Firefox on the Mac, and an iPhone. Check frame rate, startup time, and that the planet appears at all in Safari.
3. **Test touch.** On phones, horizontal drags should turn the planet and vertical drags should scroll. Only emulated touch was tried.
4. **Serve the Impressum.** The server must send `impressum.html` for `/impressum` (nginx: `try_files $uri $uri.html $uri/ =404`). `python3 -m http.server` does not do that: the flight works there, but reloading or opening `/impressum` gives a 404.
5. **Deploy.** How the live site is built and hosted was not looked at.
6. **Optional clean-up.** Remove `<meta name="claude:search">` from `index.html`; only the claude.ai preview uses it. Consider adding a favicon and Open Graph image, since neither exists yet.

## Page structure

- **Hero:** name, "Software engineer in Wiesbaden, Germany.", the four original links (GitHub, LinkedIn, 500px, Games), one sentence about the cities, and the buttons "New planet" and "Pause".
- **Open source:** agent, dark-factory, claude-supervisor, kafka-log-verify, git-rest. Descriptions are reworded from GitHub. Below them "All 228 projects", a closed list with plain links that works without JavaScript.
- **Browser games:** Driftline and Echo Sky Run, then links to the other seven.
- **Footer:** Impressum.

Behaviour:

- Scrolling moves the camera from low orbit to a view of the whole globe, and swings the sun round to light it.
- Dragging turns the planet. Hovering a city shows its label and its arcs: one colour runs out to what it uses, the other comes in from what uses it. The light always moves from the user to the used. Clicking the city or the label opens the repository.
- Touch: the first tap selects, a tap on the label or a second tap opens.
- When nobody points, the first city (`agent`) is shown, then other well-linked ones, 7.5 seconds each. In the globe view too.
- Pointing at a project in the lists turns the globe to its city. Keyboard focus only turns it, slowly, if the city is on the far side. With reduced motion both are a cut.
- `?city=NAME` opens the planet with that city in front. It is written only by a tap or "Copy link", never by hovering. Unknown names, seeds and types are ignored.
- `?seed=NUMBER` selects a planet, and with it the kind of world. The default is 1862, the Earthlike one. "New planet" writes its seed into the URL.
- `?type=NAME` overrides the kind for testing: earth, ice, lava, gas, ringed, toxic, desert, storm, ocean, shattered.
- "New planet" goes through all ten kinds in random order before one returns, and never shows the same kind twice in a row. The name of the kind stands next to the buttons.
- With `prefers-reduced-motion`, the page starts paused and draws only when needed.
- Rendering stops while the tab is hidden.
- Without WebGL2, or if a shader fails to compile, a CSS gradient planet stays visible.

## Kinds of world

`worlds.js` is loaded before `planet.js` and sets `window.WORLDS`. `WORLDS.of(seed)` gives the kind; changing the number or order of worlds changes what old `?seed=` links show.

- Everything in `u` is uploaded by `paint()` to each shader that has a uniform of that name, so most changes need no code. The first entry, Earth, is the set of defaults.
- Earth uses the original `BAKE` and `PLF` shaders. All others share `FORM` (ground, `kind` 0 to 4) and `SURF` (colour, glow). These, and the ring and rock shaders, are compiled on first use by `outfit()`, so the default page starts as fast as before. If they fail, Earth is shown.
- In `FORM` the blue channel of `texB` holds cracks, glowing shores, canyons or gas bands instead of moisture.
- `dress()` makes what belongs to a world but not to its ground: page colours, nebula cubemap (baked once, one texture read per pixel), ring profile, rocks.
- `settle()` ties storms and the spin axis to the opening position. `swing()` turns ringed and banded worlds while scrolling, so the ring arches over the horizon first and is seen from the side later. Meanwhile `plan()` turns them around their pole, so that the first city is in sight at the end as well. `garnish()` draws rocks, small moon and ring after the air.
- Worlds with `floats` have no ground for cities, so they stand on platforms and `heightAt` is not asked.
- Lightning: two slow flashes about every eight seconds, each in one region. Off with `prefers-reduced-motion`.
- On all worlds except Earth the page darkens the sky behind the title (`[data-world]` rules in `index.html`, colour `shade`).

To add a world, append an entry to `worlds.js` and look at it with `?type=`.

## Content and rendering are separate

`planet.js`, `arcs.js` and `worlds.js` know places, names, groups and links between places. They do not know GitHub, repositories or languages. `page.js` knows those, but nothing about WebGL. They meet in `window.PLANET` and three events, described at the top of `planet.js`. The planet also works with an empty list, 3 or 1000 places, and any characters in names.

## Cities, arcs and label (arcs.js)

- **Sites.** `populate()` places the first city, then everything linked with it, then the tour, then the most used. So the neighbourhood of the first city is around it. Size grows with the logarithm of how often a city is used.
- **Opening view.** `arcs.front()` says where the first city should stand: beside the links, or low in the gap between title and links on a phone, where it also lowers the horizon. `opening()` then tries 72 turns around that point and scores skyline, horizon, linked cities in sight and water. Worlds with `floats` keep their designed position and place the first city there.
- **Drawing.** All arcs and beacons are one instanced draw call. Two slots: the current city and the one fading out. Colours are in `HUES`, per kind of world, and nowhere else; the label gets them as `--arc-in` and `--arc-out`.
- **Who is shown.** In this order: what the page asks for (`ask`), the pointer, a kept selection (`keep`), the tour. While anything but the tour is shown, the planet does not turn by itself.
- **Label.** `spot()` measures the real label and tries places around the city until one is free. `TEXT` lists what it must not cover. If nothing is free, there is no label. On phones it stays away while the project text fills the screen.
- The label can be reached with the mouse although other cities lie on the way: `heading()` ignores them while the pointer gets closer to the label.

## How planet.js works

1. **Small height bake.** `start(seed)` renders a 96 px height cubemap and reads it back, so JavaScript can tell land from sea (`heightAt`).
2. **Population.** `populate()` picks a region with plenty of land for the named cities, groups related places, adds unnamed towns (at least 460 places in total), then builds the light density map, towers and roads.
3. **Opening view.** `opening()` picks the best view with the first city in front, see above.
4. **Full bake.** `tick()` renders one cubemap face per frame, six in total:
   - `texA`: surface normal in RGB, height in A
   - `texB`: streets, clouds, moisture, fine noise
   - `texD`: city light density (made in step 2)
5. **Drawing.** `draw()` renders into a multisampled half-float target, in this order: sky, planet, towers, roads, cloud shells, atmosphere, tower tops again.
6. **Post-processing.** Bloom, tone mapping and dithering.

The second tower pass is deliberate. The atmosphere is drawn over the whole screen without knowing about depth, so without that pass the skyline fades into the blue rim.

### Where to change things

| To change | Look at |
|---|---|
| Default planet | `seed`, near the top |
| Texture and mesh detail | `FACE`, `GRID`, near the top |
| Mountain height | `RELIEF`, near the top |
| Continents, mountains | `height()` in `BAKE` |
| Colours, clouds, air, storms, rings of one kind of world | its entry in `worlds.js` |
| Surface colours, city light strength | `PLF` (Earth), `SURF` (others) |
| Cloud amount | `uCloud` in `worlds.js` (higher first number means fewer clouds) |
| Atmosphere thickness and colour | `uHr`, `uTau`, `uSc`, `uAir` in `worlds.js` |
| Window lights | `win` in `TWF` |
| Number of towns, tower size | `towns`, `n`, `h`, `w` in `populate()` |
| Camera distance, horizon position, sun | `camera()` |
| Turning speed | `dt*.011` in `tick()` (twice) |
| Exposure | `uExp` at the end of `draw()` |
| Where the automatic label may appear | `open()` in `arcs.js` |
| Arc colours, height, speed | `HUES`, `path()` in `VERT`, `f` in `FRAG`, all in `arcs.js` |
| How long the tour stays | `STAY`, `REST` in `arcs.js` |
| Which place opens the page, tour, groups | `content/cities.json` |

### Pitfalls

- `setCam()` must run for any program that uses camera uniforms. Unused uniforms are removed by the GLSL compiler, so `use()` checks for `uEye`, `uR` and `uVP`.
- The planet mesh winds counter-clockwise. With `gl.CW` you see the inside of the far, sunlit half.
- `wake()` does nothing until `texA` exists. Removing that check makes frames render before the bake.
- `worlds.js` must be loaded before `planet.js`.
- Every uniform in `u` is set by name. A misspelt name fails silently.
- `FORM` uses screen derivatives (`away()`) to keep cracks equally wide, so it depends on `uTexel` matching the size of the bake.
- `arcs.reset()` must run at the end of `start()`, otherwise the label keeps following a city from the previous planet.
- Multisampling can push a varying a little outside its range at the edge of an arc. `pow()` of a negative number is then NaN and bloom spreads it, so `FRAG` clamps.
- A tap or click is resolved with the camera and the position at that moment (`drop()`), never with what the last frame found.
- Text shading uses pseudo-elements with `z-index:-1`. They need `isolation:isolate` on `main`, or they disappear behind the planet.

## The Impressum on the moon (moon.js)

A click on "Impressum" flies to a moon, and the text appears there. Back, Escape or "Zurück zum Planeten" fly home.

**Text.** The Impressum text is in two places: `impressum.html`, and a hidden block at the end of `index.html`. Change both.

**Who shows what**

| Situation | Result |
|---|---|
| Click in the page | `pushState` to `/impressum`, flight, text from `index.html` |
| `/impressum` opened directly | `impressum.html` is complete on its own. With WebGL, `graft()` then fetches `/`, adds its styles, content and scripts, and the moon appears behind the text, so going back is a flight too |
| No JavaScript, no WebGL, shader error, or the fetch fails | Plain links between two normal pages |
| Ctrl, Cmd or middle click | Normal browser behaviour |
| `prefers-reduced-motion` | A cut instead of the flight |
| Opened from disk (`file://`) | Plain links to `impressum.html` and `index.html` |

**Flight.** One number `p` runs from 0 (planet) to 1 (moon). `want` says where it should go, so turning round in flight only changes the direction. `camera()` in moon.js changes the camera that planet.js has computed: pull back from the planet, pass the moon, see both, then go down to the surface. `THERE` and `HOME` are the durations. `B`, `lean`, `dip` and `low` place the landing site, `end` places the planet in the final picture, `wide` and `far` compose the view half way.

**Moon.** Two cubemaps (relief and colour, together about 95 MB on desktop, 24 MB on small screens) are baked in the first 12 frames of a flight and deleted after the return. Visitors who never open the Impressum pay nothing for them. The fragment shader adds small craters and marches towards the sun for the shadows.

**Hooks in planet.js.** All start with `travel`: creation above the input code, `zoom` and `camera` in `camera()`, `draw` in `draw()`, `tick` and `away` in `tick()`. Remove `moon.js` and everything still works with plain links.

Things to know:

- The moon is drawn after the atmosphere and the second tower pass. The atmosphere ignores depth and would otherwise shine through the moon.
- During the trip the far clip plane is 40 instead of 9, and the near plane follows the distance to the ground.
- The homepage is `inert` and `visibility:hidden` on the moon, not `display:none`. It keeps its height, so the scroll position survives.
- After a round trip the seed in the URL comes from the planet in memory, not from the old history entry.

## Performance

- The two large cubemaps take roughly 150 MB of GPU memory on desktop (1536 px faces) and about 38 MB on small screens (768 px).
- Each group of 45 frames is checked. If the median frame takes longer than 24 ms, the resolution drops by 18 %, down to a limit. It never goes back up.
- If it is still slow, try these first: lower `FACE`, fewer cloud shells (`clouds` in `worlds.js`), fewer atmosphere steps (`N` in `ATF`), or a lower pixel ratio limit in `resize()`.

- One frame including a wait for the GPU, M5 Max, 2880×1720 pixels: 5 to 7 ms for every kind of world, about 1 ms of it noise. Earth before the ten worlds were added: 5.1 to 5.8 ms, after: 5.7 to 6.3 ms. Phones were not measured; there the other worlds use fewer cloud shells and half the rocks.
- The arcs do not show in the frame time: median 6 to 8 ms with and without them, also with the 88 arcs of `errors` (same machine and size, 180 frames each).

## Tested so far

Cities and arcs, by script in headless Chromium 1255 on a Mac GPU: first city, hover, click, label click, tap, second tap, tap within one frame, pointer cancel, second finger, drag, rotation, "Copy link", links with known and unknown city, seed and type, Impressum round trip, keyboard focus, Pause, reduced motion, "New planet", no JavaScript, no WebGL, context loss. All ten kinds with three seeds each on desktop and one on a phone: every city placed, `agent` first, label never over text. Contrast of text at least 4.5:1 in three frames of every kind. Other data: none, empty, 3, 1000 places, odd names. Real touch devices, Safari and Firefox were not tried.

Before that:

In headless Chromium 1255 on a Mac GPU (ANGLE Metal), for all ten kinds: hero and globe at 1440×860, three seeds each, hero and globe at 390×844, all 44 repositories placed, clicking a city, text contrast behind hero and projects, no shader or JavaScript errors. Also: seed links, "New planet", Pause, hidden tab, reduced motion, the fallback without WebGL, `file://`, and failure of the extra shaders.

Earlier, in headless Chromium with software rendering:

- Hero at 1440×860 and 1100×700, projects at 1440×860, hero and games at 390×844
- Several seeds
- Pause, "New planet" while paused, dragging with a mouse
- No shader or JavaScript errors

The Impressum trip, in headless Chromium on the GPU of an M5 Max (60 fps at 2880×1720; some runs had a single frame of 80 to 230 ms while the machine was very busy, cause not looked into): click, Back, Forward, Escape, turning round in flight, double click, Pause, direct load, reload, seed, focus, scroll position, reduced motion, no JavaScript, no WebGL, `file://`, WebGL context loss in flight.

Not tested: a real phone, real Safari, and the trip in Firefox or WebKit.

## Prompt to continue in Claude Code

```text
Read HANDOVER.md, then work through the open tasks in order. Start by
taking screenshots with tools/shot.py at desktop and phone
size. Keep it static: no framework, no build step, no third-party requests.
Check visual changes with a screenshot before calling them done. Ask me before
deploying.
```
