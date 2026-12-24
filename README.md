# benjamin-borbe.de

Static homepage: no build step, no dependencies, no third-party requests. Copy the folder to any web server.

- `index.html`: all text and links, readable without JavaScript or WebGL
- `worlds.js`: the ten kinds of world, as data
- `planet.js`: the procedural planet (plain WebGL2)
- `repos.js`: the repositories shown as cities
- `update-repos.sh`: rebuilds `repos.js` from GitHub, public repositories only, without archived ones, forks or the profile repo `bborbe` (needs `gh` and `jq`)
- `tools/shot.py`: screenshot helper (needs Playwright, see below)
- `fonts.css`: Archivo, embedded (SIL Open Font License)

Append `?seed=4711` for another planet, or `?type=lava` for a certain kind. The default seed is set near the top of `planet.js`.

## Screenshots

Playwright is not installed globally. Install it in a venv:

```bash
python3 -m venv /tmp/planet-tools/venv
/tmp/planet-tools/venv/bin/pip install playwright
/tmp/planet-tools/venv/bin/playwright install chromium
```

Then take screenshots (the script serves this folder locally and maps `/impressum` to `impressum.html`):

```bash
/tmp/planet-tools/venv/bin/python tools/shot.py hero.jpg
/tmp/planet-tools/venv/bin/python tools/shot.py projects.jpg --scroll 1.05
/tmp/planet-tools/venv/bin/python tools/shot.py phone.jpg --size 390x844
/tmp/planet-tools/venv/bin/python tools/shot.py other.jpg --seed 4711
/tmp/planet-tools/venv/bin/python tools/shot.py impressum.jpg --path /impressum
```

Add `--software` on a machine without a GPU. By default it uses the new headless Chromium on the GPU (Metal) and reduced motion, so the picture is repeatable; `--motion` turns the animation on. It prints console and shader errors and the WebGL renderer.
