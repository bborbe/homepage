# AGENTS.md

Instructions for coding agents working on homepage, the source of <https://benjamin-borbe.de>. What it is: `README.md`. How the renderer works: `docs/architecture.md`.

## Commands

| Command | What it does |
|---|---|
| `make run` | Serve `site/` on <http://127.0.0.1:8000> with the headers of the real server. `PORT=8001` for another port |
| `make test` | `make check` and `make browser`. Must be green before every commit; CI runs the same |
| `make check` | Checks without a browser, about a second (`tools/check.py`) |
| `make browser` | Playwright test, about three minutes on a GPU (`tools/browser_test.py`). `ONLY="phone flight"` runs some checks, `SOFTWARE=1` does without the GPU like CI and takes minutes |
| `make shots` | Take `docs/screenshot.jpg` and `site/og.jpg` again. Run it when the look has changed, and commit both |
| `make cities` | Apply `content/cities.json` to the last fetched list, without network |
| `make repos` | Fetch the repositories from GitHub and rebuild the list of cities. Needs `gh` (logged in) and `jq` |
| `.venv/bin/python tools/shot.py shots/x.jpg --type lava --size 390x844` | One picture of any state. `shots/` is ignored by git. All options: `--help` |

## Where things belong

| To change | Edit |
|---|---|
| Links, texts | `site/index.html` |
| First city, tour, groups, repositories to leave out | `content/cities.json`, then `make cities` (no network) |
| Colours and settings of a kind of world | `site/worlds.js` |
| Light and dark: the choice, colours of the page | `site/theme.js`, the top of `site/site.css` |
| The same world by day | `light` in `site/worlds.js`, see "Light and dark" in `docs/architecture.md` |
| What stands on a world and shapes its ground: towers, islands, eruptions | `site/forms/`, see "Adding a world or a form" in `docs/architecture.md` |
| Renderer, camera, input | `site/planet.js`, see the table in `docs/architecture.md` |
| Moon, flight, routing of `/impressum` | `site/moon.js` |
| Wording of the label, where a city leads | `site/page.js` |
| Connections, tour, place of the label | `site/arcs.js` |
| The galaxy: arms, bodies, its camera | `site/forms/star.js` |

## Rules

- **Content and rendering stay separate.** `planet.js`, `arcs.js`, `worlds.js`, `moon.js` and `forms/` draw places and do not know what they stand for. `make check` fails if they mention GitHub or its account name.
- **Never edit generated files:** `site/cities.js` and the marked project list in `site/index.html` come from `make repos` or `make cities`.
- **Static.** No framework, no bundler, no build step. Playwright and axe-core are for the tests and never part of the page.
- **Nothing from other hosts:** no CDN, web font, analytics or cookie.
- **Nothing inline in the HTML:** no `<script>` with content, `<style>`, `style=""` or `onclick=""`. The Content-Security-Policy of the server blocks them, and so does `make run`. Styles set from JavaScript through `element.style` are fine.
- **The page works without the planet.** Every text and link is HTML. JavaScript and WebGL only add to it.
- **The Impressum text is in two files,** `site/index.html` and `site/impressum.html`. Change both.
- **Do not renumber the worlds.** The order in `worlds.js` decides which kind a `?seed=` shows, so a new entry changes old links.
- **Look at visual changes** at 1440x860 and 390x844, light and dark, before calling them done. The tests notice a black canvas, not an ugly one.
- **A new check must be able to fail:** break the page on purpose and see it red once.

`docs/dod.md` is the checklist for a finished change.

## Workflow

Feature branch and pull request into `master`, merged with a merge commit. The job `test` in `.github/workflows/ci.yml` is a required check. The `do-not-merge` label blocks a pull request.

Releases are made automatically from the commit subjects (`.maintainer.yaml`), so write subjects that make sense in a changelog and do not edit `CHANGELOG.md`. A release does not deploy: the web server pins a commit in [bborbe/bw](https://github.com/bborbe/bw).
