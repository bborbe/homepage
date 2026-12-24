# benjamin-borbe.de

My homepage: <https://benjamin-borbe.de>

A planet you can turn, drawn by the browser from a single number. The cities, islands or volcanoes on it are my GitHub repositories.

![The homepage: a planet at night with lit cities, a blue rim of atmosphere and the name Benjamin Borbe](docs/screenshot.jpg)

## What you see

- **A planet** with mountains, oceans, clouds, city lights and a sunrise. There are no textures or 3D models in this repository, everything is computed when the page opens.
- **Places.** Every named place is one of my public repositories, and what it looks like depends on the world: a city on the Earthlike one, an island in the ocean, a crystal in the ice, a mushroom in the toxic swamp, a moon in the ring of a giant. The more it is used the larger it is. Drag to turn the planet, click a place to open its repository.
- **Lines of light** show which repositories use each other. They come from the `go.mod` files, none is invented.
- **15 kinds of world**, each with its own ground and its own kind of place, and one that is no planet at all: a galaxy. "New planet" picks another one. `?seed=4711` always shows the same planet, `?type=lava` a certain kind.
- **Light and dark.** Not an inverted page: by day the sun stands high, the lamps are off and the towers cast shadows. Every world has a sky of its own. The galaxy, where it is never day, becomes a page of a star atlas, and the star an engraving. System, Light or Dark at the top right.
- **A moon** with the imprint (the legal notice German sites need) on it. The link in the footer flies there.

Without WebGL or JavaScript it is a normal page with the same texts and links.

## How it works

Plain HTML, CSS and JavaScript with WebGL2. No framework, no build step, no runtime dependencies, no requests to other hosts. The files in `site/` are what the browser gets, so "view source" shows the real thing.

**Content and rendering are separate.** That is the main idea of the structure:

| To change | Edit |
|---|---|
| Links and texts | `site/index.html` |
| First city, groups, repositories to leave out | `content/cities.json`, then `make cities` |
| New repositories and connections | nothing by hand: `make repos` fetches them |
| How the planet looks | `site/worlds.js` for colours and settings, `site/planet.js` for the renderer |

The planet only draws a list of places and the links between them. It does not know what GitHub is, and a test keeps it that way.

[docs/architecture.md](docs/architecture.md) explains how a number becomes a planet: noise, cubemaps, the atmosphere, and what happens on slow machines.

## Run it

```bash
make run     # http://127.0.0.1:8000
```

This needs only Python 3. The small server in `tools/serve.py` behaves like the real one: same security headers, `/impressum` without `.html`, and the 404 page.

## Test it

```bash
make test
```

- `make check` takes about a second and needs Python and Node: JavaScript syntax, dead local links, nothing loaded from other hosts, nothing inline that the Content-Security-Policy would block, valid city data.
- `make browser` opens the page in Chromium with Playwright, which it installs into `.venv` the first time. It draws every world, flies to the moon and back, and tries the page with reduced motion, without JavaScript, without WebGL and in phone size. It changes the theme in every way there is and measures the contrast of text on the light planet. Any console message of level warning or error fails it. axe-core checks accessibility.

The test uses the GPU if there is one. In GitHub Actions there is none, so the CPU draws the planet there.

## Repository layout

| Path | What it is |
|---|---|
| `site/` | The website, exactly as served |
| `site/index.html`, `impressum.html`, `404.html` | The pages |
| `site/planet.js` | World generation, renderer, input |
| `site/worlds.js` | The kinds of world, as data |
| `site/forms/` | What places are on a world and how they shape its ground, one file each |
| `site/moon.js` | The moon, the flight, the address of the Impressum |
| `site/theme.js` | Light or dark, before the first paint |
| `site/arcs.js` | The lines of light between places, the tour and the label |
| `site/page.js` | Connects the page with the planet: wording, addresses, project lists |
| `site/cities.js` | Generated: the places the planet shows and their links |
| `content/` | What goes into `site/cities.js`, not served |
| `tools/` | Local server, tests, screenshots, update of the repository list |
| `docs/` | [How it works](docs/architecture.md), [definition of done](docs/dod.md) |

`make` lists all commands.

## Deployment

nginx serves `site/`. The server is configured with BundleWrap in [bborbe/bw](https://github.com/bborbe/bw), which pins one commit of this repository. A push or a release here therefore changes nothing on the live site until that commit is updated and applied.

## Licence

[BSD-2-Clause](LICENSE). The font Archivo in `site/fonts/` is under the [SIL Open Font License](https://openfontlicense.org).
