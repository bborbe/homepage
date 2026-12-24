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
| `index.html` | All content, plus the CSS | yes |
| `worlds.js` | The ten kinds of world: palettes and settings, and the rule from seed to kind | yes |
| `planet.js` | Renderer, world generation, input | yes |
| `repos.js` | `window.REPOS = [[name, language], ...]` | yes |
| `fonts.css` | Archivo, subset and embedded as base64 (SIL OFL) | yes |
| `update-repos.sh` | Rebuilds `repos.js` using `gh` and `jq` | no |
| `tools/shot.py` | Screenshot helper | no |
| `README.md`, `HANDOVER.md` | Documentation | no |

## Open tasks

In the order I would do them:

1. **Fill in the repositories.** `repos.js` has 44 hand-collected names. GitHub showed 241 public repositories on 2026-12-24. Run `./update-repos.sh`, then look at the page again: the named region grows with the count (`reach` in `populate()`). The script was only tested with a fake `gh`. It skips archived repositories and includes forks.
2. **Test on real hardware.** Chrome, Safari and Firefox on the Mac, and an iPhone. Check frame rate, startup time, and that the planet appears at all in Safari.
3. **Test touch.** On phones, horizontal drags should turn the planet and vertical drags should scroll. A very quick tap on a city may not open it, because `hot` is only set in the next frame (see `label()`).
4. **Keep the Impressum.** The footer links to `https://benjamin-borbe.de/impressum`. That page already exists on the live site and is not in this folder, so the deployment must not delete it.
5. **Deploy.** How the live site is built and hosted was not looked at.
6. **Optional clean-up.** Remove `<meta name="claude:search">` from `index.html`; only the claude.ai preview uses it. Consider adding a favicon and Open Graph image, since neither exists yet.

## Page structure

- **Hero:** name, "Software engineer in Wiesbaden, Germany.", the four original links (GitHub, LinkedIn, 500px, Games), a short note, and the buttons "New planet" and "Pause".
- **Open source:** agent, dark-factory, claude-supervisor, kafka-log-verify, git-rest. Descriptions are reworded from GitHub.
- **Browser games:** Driftline and Echo Sky Run, then links to the other seven.
- **Footer:** Impressum.

Behaviour:

- Scrolling moves the camera from low orbit to a view of the whole globe, and swings the sun round to light it.
- Dragging turns the planet. Hovering shows a city's name; clicking opens the repository. With no pointer nearby, one named city in the open part of the view is labelled, if there is one.
- `?seed=NUMBER` selects a planet, and with it the kind of world. The default is 1862, the Earthlike one. "New planet" writes its seed into the URL.
- `?type=NAME` overrides the kind for testing: earth, ice, lava, gas, ringed, toxic, desert, storm, ocean, shattered.
- "New planet" goes through all ten kinds in random order before one returns, and never shows the same kind twice in a row. The name of the kind stands next to the buttons.
- With `prefers-reduced-motion`, the page starts paused and draws only when needed.
- Rendering stops while the tab is hidden.
- Without WebGL2, or if a shader fails to compile, a CSS gradient planet stays visible.

## Kinds of world

`worlds.js` is loaded before `planet.js` and sets `window.WORLDS`. `WORLDS.of(seed)` gives the kind; changing the number or order of worlds changes what old `?seed=` links show.

- Everything in `u` is uploaded by `paint()` to each shader that has a uniform of that name, so most changes need no code. The first entry, Earth, is the set of defaults.
- Earth uses the original `BAKE` and `PLF` shaders. All others share `FORM` (ground, one variant per `kind` 0 to 4, chosen with `#if`, because one shader with all of them took over a minute to compile) and `SURF` (colour, glow). These, and the ring and rock shaders, are compiled on first use by `outfit()`, so the default page starts as fast as before. If they fail, Earth is shown.
- In `FORM` the blue channel of `texB` holds cracks, glowing shores, canyons or gas bands instead of moisture.
- `dress()` makes what belongs to a world but not to its ground: page colours, nebula cubemap (baked once, one texture read per pixel), ring profile, rocks.
- `settle()` ties storms and the spin axis to the opening position. `swing()` turns ringed and banded worlds while scrolling, so the ring arches over the horizon first and is seen from the side later. `garnish()` draws rocks, small moon and ring after the air.
- Worlds with `floats` have no ground for cities, so they stand on platforms and `heightAt` is not asked.
- Lightning: two slow flashes about every eight seconds, each in one region. Off with `prefers-reduced-motion`.
- On all worlds except Earth the page darkens the sky behind the title (`[data-world]` rules in `index.html`, colour `shade`).

To add a world, append an entry to `worlds.js` and look at it with `?type=`.

## How planet.js works

1. **Small height bake.** `start(seed)` renders a 96 px height cubemap and reads it back, so JavaScript can tell land from sea (`heightAt`).
2. **Population.** `populate()` picks a region with plenty of land for the named cities, groups related repositories (`family()`), adds unnamed towns (at least 460 places in total), then builds the light density map, towers and roads.
3. **Opening view.** `start()` turns the planet so the named cities face the camera.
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
| Default planet | `seed`, line 15 |
| Texture and mesh detail | `FACE`, `GRID`, line 13 |
| Mountain height | `RELIEF`, line 13 |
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
| Where the automatic label may appear | `open` in `label()` |

### Pitfalls

- `setCam()` must run for any program that uses camera uniforms. Unused uniforms are removed by the GLSL compiler, so `use()` checks for both `uEye` and `uR`.
- The planet mesh winds counter-clockwise. With `gl.CW` you see the inside of the far, sunlit half.
- `wake()` does nothing until `texA` exists. Removing that check makes frames render before the bake.
- `worlds.js` must be loaded before `planet.js`.
- Every uniform in `u` is set by name. A misspelt name fails silently.
- `FORM` skips the great crater and canyon in the small height map, using `uTexel`.
- Glow is squared several times in `SURF`. Do not multiply it before that; `uGlowCap` limits the result. Look at the storm world with animation on.
- `pow()` of a negative number is undefined in GLSL. Use `sq()`.
- Reset `pinned` in `start()`, otherwise the label keeps following a city from the previous planet.
- Text shading uses pseudo-elements with `z-index:-1`. They need `isolation:isolate` on `main`, or they disappear behind the planet.

## Performance

- The two large cubemaps take roughly 150 MB of GPU memory on desktop (1536 px faces) and about 38 MB on small screens (768 px).
- Each group of 45 frames is checked. If the median frame takes longer than 24 ms, the resolution drops by 18 %, down to a limit. It never goes back up.
- If it is still slow, try these first: lower `FACE`, fewer cloud shells (`clouds` in `worlds.js`), fewer atmosphere steps (`N` in `ATF`), or a lower pixel ratio limit in `resize()`.

- One frame including a wait for the GPU, M5 Max, 2880×1720 pixels: 5 to 7 ms for every kind of world, about 1 ms of it noise. Earth before the ten worlds were added: 5.1 to 5.8 ms, after: 5.7 to 6.3 ms. Phones were not measured; there the other worlds use fewer cloud shells and half the rocks.

## Tested so far

In headless Chromium 1255 on a Mac GPU (ANGLE Metal), for all ten kinds: hero and globe at 1440×860, three seeds each, hero and globe at 390×844, all 44 repositories placed, clicking a city, text contrast behind hero and projects, no shader or JavaScript errors. Also: seed links, "New planet", Pause, hidden tab, reduced motion, the fallback without WebGL, `file://`, and failure of the extra shaders.

Earlier, in headless Chromium with software rendering:

- Hero at 1440×860 and 1100×700, projects at 1440×860, hero and games at 390×844
- Several seeds
- Pause, "New planet" while paused, dragging with a mouse
- No shader or JavaScript errors

Not tested: WebGL context loss, and everything listed under open tasks 2 and 3 except Chrome on the Mac.

## Prompt to continue in Claude Code

```text
Read HANDOVER.md, then work through the open tasks in order. Start by running
./update-repos.sh and taking screenshots with tools/shot.py at desktop and phone
size. Keep it static: no framework, no build step, no third-party requests.
Check visual changes with a screenshot before calling them done. Ask me before
deploying.
```
