#!/usr/bin/env python3
"""The browser test: `make browser`, or `make browser ONLY="flight not_found"` for some checks.

Serves site/ on a free port and opens it in Chromium, on the GPU if there is one. Every check
gets a fresh browser context and also fails on any console warning or error, on any uncaught
exception and on any request to another host. Every wait has a condition and a limit.

Without a GPU a frame takes about a second, so there the worlds are drawn small and without
animation, and the animated flight runs with the drawing switched off (see `flight`).
"""
import base64
import http.client
import importlib.util
import sys
import time
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

import serve
from browser import launch, planet, until

WORLDS = "earth ice lava gas ringed toxic desert storm ocean shattered sun asteroid aurora energy galaxy".split()
DAYLIT = "earth storm sun".split()  # without a GPU only these are measured in the light theme, and only at the top of the page: what everybody sees first, the darkest, the busiest
DESKTOP, PHONE = (1440, 860), (390, 844)
AXE = Path(importlib.util.find_spec("axe_playwright_python").origin).with_name("axe.min.js")

# What a visitor sees, in one object
STATE = """() => {
  const visible = e => {
    if (!e || e.hidden || e.inert) return false;
    const css = getComputedStyle(e);
    return css.display !== 'none' && css.visibility === 'visible' && css.opacity > .95;
  };
  const $ = css => document.querySelector(css), root = document.documentElement;
  return {
    path: location.pathname, search: location.search, title: document.title, lang: root.lang,
    homepage: visible($('body>main')) && visible($('body>footer')), impressum: visible($('#impressum')),
    focus: document.activeElement.textContent.trim().slice(0, 20), scroll: Math.round(scrollY),
    world: root.dataset.world, flying: root.classList.contains('flying'), sameDocument: !!window.marked,
  };
}"""

# The planet as 48x30 pixels. WebGL forgets its picture after each frame, so ask for a frame
# and copy it before the browser shows it.
PICTURE = """() => new Promise(done => {
  dispatchEvent(new Event('resize'));
  requestAnimationFrame(() => {
    const small = Object.assign(document.createElement('canvas'), {width: 48, height: 30}), c = small.getContext('2d');
    c.drawImage(document.getElementById('planet'), 0, 0, 48, 30);
    done([...c.getImageData(0, 0, 48, 30).data].filter((_, i) => i % 4 < 3));
  });
})"""

# Contrast of text on the pixels really behind it. First: make the text invisible, but keep its shading, and return
# colour and lines of everything that is in view. Then, with a picture of that: the text with the lowest contrast.
HIDE_TEXT = """() => {
  const texts = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const node = walk.currentNode, e = node.parentElement, css = getComputedStyle(e);
    if (!node.data.trim() || css.visibility !== 'visible' || e.closest('script,[hidden],legend,details:not([open])>:not(summary)')) continue;
    const range = document.createRange(); range.selectNodeContents(node);
    const lines = [...range.getClientRects()].filter(r => r.width > 1 && r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth).map(r => [r.x, r.y, r.width, r.height]);
    if (lines.length) texts.push({text: node.data.trim().slice(0, 30), colour: css.color.match(/[\\d.]+/g).slice(0, 3).map(Number), lines, e});
  }
  document.getElementById('caption')?.style.setProperty('--lead', '0px'); // the line from the label to its place is no background
  return texts.map(({e, ...rest}) => { e.style.setProperty('color', 'transparent', 'important'); e.style.setProperty('transition', 'none', 'important'); return rest; });
}"""
SHOW_TEXT = "() => document.querySelectorAll('[style*=transparent]').forEach(e => { e.style.removeProperty('color'); e.style.removeProperty('transition'); })"
# `spare` is how many pixels behind a line of text may be worse: in the dark a star is smaller than a letter and hides none
LOWEST_CONTRAST = """async ([picture, texts, spare]) => {
  const image = new Image(); image.src = 'data:image/png;base64,' + picture; await image.decode();
  const c = Object.assign(document.createElement('canvas'), {width: image.width, height: image.height}).getContext('2d', {willReadFrequently: true}); c.drawImage(image, 0, 0);
  const light = v => { v /= 255; return v <= .04045 ? v/12.92 : ((v + .055)/1.055)**2.4; }, luminance = (r, g, b) => .2126*light(r) + .7152*light(g) + .0722*light(b);
  let worst = {ratio: 99};
  for (const {text, colour, lines} of texts) for (const [x, y, w, h] of lines) {
    const own = luminance(...colour), d = c.getImageData(x, y, Math.max(w, 1), Math.max(h, 1)).data;
    const all = [];
    for (let i = 0; i < d.length; i += 4) {
      const l = luminance(d[i], d[i+1], d[i+2]); all.push([(Math.max(l, own) + .05)/(Math.min(l, own) + .05), i]);
    }
    const [ratio, i] = all.sort((a, b) => a[0] - b[0])[Math.min(spare, all.length - 1)];
    if (ratio < worst.ratio) worst = {ratio, text, on: [d[i], d[i+1], d[i+2]], at: [Math.round(x + i/4 % Math.floor(w)), Math.round(y)]};
  }
  return worst;
}"""

# The theme and what depends on it. `born` was noted when <body> appeared, which is before anything can be painted
THEME = """() => {
  const css = getComputedStyle(document.documentElement), box = document.getElementById('theme'), theme = c => c.match(/\\d+/g).slice(0, 3).reduce((a, b) => a + +b, 0) > 380 ? 'light' : 'dark';
  const bars = [...document.querySelectorAll('meta[name=theme-color]')].map(m => theme(m.content.slice(1).match(/../g).map(x => parseInt(x, 16)).join()));
  return {theme: document.documentElement.dataset.theme, born: window.born, choice: document.querySelector('#theme :checked').value, controls: css.colorScheme,
    page: theme(css.backgroundColor), bar: [...new Set(bars)].join(' and '),
    shown: box.getClientRects().length > 0};
}"""
NOTE_BIRTH = """new MutationObserver((_, o) => { if (document.body) { window.born = document.documentElement.dataset.theme ?? 'none'; o.disconnect(); } }).observe(document, {childList: true, subtree: true})"""
NO_STORAGE = """Object.defineProperty(window, 'localStorage', {get() { throw new DOMException('denied', 'SecurityError'); }})"""

NO_DRAWING = """() => {
  for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced'])
    WebGL2RenderingContext.prototype[name] = () => {};
}"""


# A division by zero reaches the shader as a number that is none, and the thing it belongs to silently disappears
ONLY_NUMBERS = """(() => {
  const gl = window.WebGL2RenderingContext?.prototype, told = new Set();
  for (const name of Object.getOwnPropertyNames(gl || {}).filter(n => /^uniform(\\d|Matrix)/.test(n))) {
    const set = gl[name];
    gl[name] = function (...values) {
      if (!values.slice(1).every(v => typeof v === 'object' ? [...v].every(Number.isFinite) : Number.isFinite(+v)) && !told.has(name)) {
        told.add(name); console.error(`${document.documentElement.dataset.world}: ${name} gets a value that is no number`);
      }
      return set.apply(this, values);
    };
  }
})()"""


# How many pixels of 480x300 change with the links. They are the only strips of 130 corners, so they can be left out alone
LINKS = """async () => {
  const gl = WebGL2RenderingContext.prototype, draw = gl.drawArraysInstanced, planet = document.getElementById('planet');
  const picture = () => new Promise(done => {
    dispatchEvent(new Event('resize'));
    requestAnimationFrame(() => {
      const c = Object.assign(document.createElement('canvas'), {width: 480, height: 300}).getContext('2d');
      c.drawImage(planet, 0, 0, 480, 300); done(c.getImageData(0, 0, 480, 300).data);
    });
  });
  const all = await picture();
  gl.drawArraysInstanced = function (mode, first, count, n) { if (mode !== this.TRIANGLE_STRIP || count !== 130) draw.call(this, mode, first, count, n); };
  const none = await picture(); gl.drawArraysInstanced = draw;
  let changed = 0; for (let i = 0; i < all.length; i += 4) if (Math.abs(all[i] - none[i]) + Math.abs(all[i+1] - none[i+1]) + Math.abs(all[i+2] - none[i+2]) > 40) changed++;
  return changed;
}"""


def contrast(picture):
    mean = sum(picture) / len(picture)
    return (sum((v - mean) ** 2 for v in picture) / len(picture)) ** .5


def difference(a, b):
    return sum(abs(x - y) for x, y in zip(a, b)) / len(a)


class Test:
    def __init__(self, playwright):
        self.playwright = playwright
        self.server, self.address = serve.start()
        self.browser, self.renderer, self.software = launch(playwright)
        self.patience = 90 if self.software else 20  # seconds, the limit for a single wait
        self.problems, self.contexts = [], []

    def open(self, path="/", size=(960, 600), motion=True, browser=None, allow=None, script="", **options):
        """A new page. `allow` is the part of one console message that is expected, `script` runs before those of the page."""
        context = (browser or self.browser).new_context(
            viewport={"width": size[0], "height": size[1]},
            reduced_motion="no-preference" if motion else "reduce", **options)
        self.contexts.append(context)
        context.set_default_timeout(self.patience * 1000)

        def on_console(message):
            text = message.text
            if message.type not in ("error", "warning") or allow and allow in text:
                return
            if "GL Driver Message (OpenGL, Performance" not in text:  # reading pixels back is slow, and intended
                self.problems.append(f"console {message.type}: {text}")

        def on_request(request):
            if not request.url.startswith((self.address + "/", "data:")):
                self.problems.append(f"request to another host: {request.url}")

        context.on("console", on_console)
        context.on("weberror", lambda e: self.problems.append(f"uncaught exception: {e.error}"))
        context.on("request", on_request)
        context.add_init_script(ONLY_NUMBERS + ";" + script)
        page = context.new_page()
        response = page.goto(self.address + path)
        page.status = response.status
        return page

    def expect(self, condition, what):
        if not condition:
            self.problems.append(what)

    def state(self, page, what, **wanted):
        """Wait until the page is in this state."""
        end = time.monotonic() + self.patience
        while True:
            state = page.evaluate(STATE)
            wrong = {key: state[key] for key, value in wanted.items() if state[key] != value}
            if not wrong:
                return state
            if time.monotonic() > end:
                raise AssertionError(f"{what}: expected {wanted}, but {wrong}")
            page.wait_for_timeout(50)

    def on_moon(self, page, what, **more):
        return self.state(page, what, path="/impressum", lang="en", title="Imprint · Benjamin Borbe",
                          homepage=False, impressum=True, flying=False, **more)

    def at_home(self, page, what, **more):
        return self.state(page, what, path="/", lang="en", title="Benjamin Borbe",
                          homepage=True, impressum=False, flying=False, **more)

    def picture(self, page, unlike=None):
        """Wait until the planet is more than a plain surface, and not the given picture."""
        end = time.monotonic() + self.patience
        while True:
            picture = page.evaluate(PICTURE)
            if contrast(picture) > 12 and (not unlike or difference(picture, unlike) > 4):
                return picture
            if time.monotonic() > end:
                raise AssertionError("the canvas stays empty" if contrast(picture) <= 12 else "the picture does not change")
            page.wait_for_timeout(50)

    def moon(self, page):
        """Wait until the moon's bright ground fills the bottom of the picture."""
        end = time.monotonic() + self.patience
        while True:
            bottom = page.evaluate(PICTURE)[-6 * 48 * 3:]
            if sum(bottom) / len(bottom) > 60:  # about 130 with the moon, 10 without
                return
            if time.monotonic() > end:
                raise AssertionError("there is no moon in the picture")
            page.wait_for_timeout(50)

    def accessible(self, page):
        """axe-core, https://github.com/dequelabs/axe-core.

        It does not judge the contrast of text on the planet or on a gradient, that needs eyes.
        """
        result = page.evaluate(f"() => {{ {AXE.read_text('utf-8')}; return axe.run(); }}")
        self.expect(result["passes"], "the accessibility check did not run")
        for rule in result["violations"]:
            places = ", ".join(" ".join(map(str, node["target"])) for node in rule["nodes"])
            self.problems.append(f"accessibility: {rule['help']} ({rule['id']}) at {places}")

    def readable(self, page, where, spare=0):
        """At least 4.5:1 for every text in view, measured against each single pixel behind it."""
        texts = page.evaluate(HIDE_TEXT)
        page.wait_for_timeout(100)
        worst = page.evaluate(LOWEST_CONTRAST, [base64.b64encode(page.screenshot()).decode(), texts, spare])
        page.evaluate(SHOW_TEXT)
        self.expect(len(texts) > 3 and worst["ratio"] >= 4.5, f"{where}: contrast {worst['ratio']:.2f}, {worst}")

    def fits(self, page, size):
        """No text or control sticks out at the sides, and the name is on the first screen."""
        for text in page.evaluate("""() => [...document.querySelectorAll('h1,h2,h3,p,li,button,footer a')]
            .filter(e => e.offsetParent && !e.closest('#impressum'))
            .filter(e => { const r = e.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth + 1; })
            .map(e => e.textContent.trim().slice(0, 40))"""):
            self.problems.append(f"{size[0]}x{size[1]}: sticks out at the side: {text}")
        name = page.locator("h1").first.bounding_box()
        self.expect(name["y"] >= 0 and name["y"] + name["height"] < size[1] / 2, f"{size}: the name is not at the top")

    # ---------- checks ----------

    def check_server(self):
        """The server really answers with this checkout, and like production."""
        for file in filter(Path.is_file, serve.SITE.rglob("*")):
            path = "/" + file.relative_to(serve.SITE).as_posix()
            if "/." in path and not path.startswith("/.well-known/"):
                continue  # .DS_Store and the like are not served
            with urllib.request.urlopen(self.address + path) as answer:
                self.expect(answer.read() == file.read_bytes(), f"{path} is not the file of this checkout")
                for name, value in serve.HEADERS.items():
                    self.expect(answer.headers[name] == value, f"{path}: header {name} is {answer.headers[name]}")
        connection = http.client.HTTPConnection(urlsplit(self.address).netloc)
        connection.request("GET", "/")
        first = connection.getresponse()
        first.read()
        connection.request("GET", "/", headers={"If-None-Match": first.headers["ETag"]})
        self.expect(connection.getresponse().status == 304, "an unchanged file is sent again")
        connection.close()

    def check_worlds(self):
        """Every kind of world draws a picture, and no two look alike."""
        pictures = {}
        for world in WORLDS:
            page = self.open(f"/?type={world}", (320, 240) if self.software else (960, 600), motion=not self.software)
            planet(page, self.patience)
            shown = page.evaluate(STATE)["world"]
            self.expect(shown == world, f"{world}: the page shows {shown}")  # falls back to earth if shaders fail
            if self.software:  # so small a window shows little more than sky; the whole globe is one screen further down
                page.evaluate("scrollTo(0, innerHeight)")
                page.wait_for_timeout(100)
            pictures[world] = self.picture(page)
            for other in pictures.keys() - {world}:
                self.expect(difference(pictures[world], pictures[other]) > 3, f"{world} looks like {other}")
            page.context.close()

    def check_worlds_on_phones(self):
        """Small screens get fewer clouds, places and triangles: every world has to cope with that."""
        if self.software:
            return  # there check_worlds uses a window small enough
        for world in WORLDS:
            page = self.open(f"/?type={world}", PHONE)
            planet(page, self.patience)
            shown = page.evaluate(STATE)["world"]
            self.expect(shown == world, f"{world}: the page shows {shown}")
            self.picture(page)
            page.context.close()

    def check_desktop(self):
        """1440x860: layout, buttons, accessibility."""
        page = self.open(size=DESKTOP, motion=not self.software)
        planet(page, self.patience)
        before = self.picture(page)
        self.fits(page, DESKTOP)
        self.accessible(page)
        label = page.locator("#pause").inner_text()
        page.click("#pause")
        self.expect({label, page.locator("#pause").inner_text()} == {"Pause", "Play"}, "Pause does not become Play")
        page.click("#pause")
        page.click("#other")
        self.expect("seed=" in page.url, "New planet does not put its seed into the address")
        if not self.software:  # another world takes as long as another page
            until(page, "document.documentElement.dataset.world !== 'earth'", "another kind of world", self.patience)
            self.picture(page, unlike=before)

    def check_phone(self):
        """390x844 with reduced motion: standing still, and a cut to the moon instead of a flight."""
        page = self.open(size=PHONE, motion=False)
        planet(page, self.patience)
        self.fits(page, PHONE)
        # phones widen the whole page when anything reaches past the edge, desktop browsers hide it
        wide = page.evaluate("document.documentElement.scrollWidth")
        self.expect(wide <= PHONE[0], f"the page is {wide} px wide on a {PHONE[0]} px screen")
        before = self.picture(page)
        self.expect(page.locator("#pause").inner_text() == "Play", "the planet turns in spite of reduced motion")
        self.expect(difference(before, page.evaluate(PICTURE)) == 0, "the picture moves in spite of reduced motion")
        page.evaluate("window.marked = true")
        at_once = page.evaluate(f"() => {{ document.querySelector('footer a').click(); return ({STATE})(); }}")
        self.expect(at_once["impressum"] and not at_once["flying"], "reduced motion still gets the flight")
        self.on_moon(page, "cut to the moon", sameDocument=True, focus="Imprint")
        self.accessible(page)
        self.moon(page)
        page.go_back()
        self.at_home(page, "cut back to the planet", sameDocument=True)
        self.expect(difference(before, self.picture(page)) < 1, "the planet is not back")

    def themed(self, page, what, theme, choice, born=None):
        """The page, its native controls, the bar of the browser and the buttons agree on this theme."""
        wanted = {"theme": theme, "choice": choice, "controls": theme, "page": theme, "bar": theme, "shown": True} | ({"born": born} if born else {})
        for _ in range(20):  # the browser tells about a change of the system a little later
            found = page.evaluate(THEME)
            wrong = {key: found[key] for key, value in wanted.items() if found[key] != value}
            if not wrong:
                return
            page.wait_for_timeout(50)
        self.expect(False, f"{what}: expected {wanted}, but {wrong}")

    def check_theme(self):
        """System, Light, Dark: chosen, remembered, there before the first paint, and following the system only in System."""
        script = NOTE_BIRTH + (f";({NO_DRAWING})()" if self.software else "")  # nobody looks at the planet here
        for path in ("/", "/impressum", "/nothing-here"):
            page = self.open(path, (320, 480) if self.software else (960, 600), motion=False, color_scheme="dark", script=script, allow="status of 404")
            self.themed(page, f"{path} at first", "dark", "system", born="dark")
            page.emulate_media(color_scheme="light")
            self.themed(page, f"{path}: the system turns light", "light", "system")
            for label in page.locator("#theme label").all():
                box = label.bounding_box()
                self.expect(box["width"] >= 44 and box["height"] >= 44, f"{path}: too small for a finger: {box}")
            page.get_by_role("radio", name="Dark").check()
            self.themed(page, f"{path}: Dark on a light system", "dark", "dark")
            page.reload()
            self.themed(page, f"{path}: Dark after a reload", "dark", "dark", born="dark")
            page.get_by_role("radio", name="Dark").focus()
            page.keyboard.press("ArrowLeft")
            self.themed(page, f"{path}: Light with the arrow key", "light", "light")
            page.emulate_media(color_scheme="dark")
            self.themed(page, f"{path}: Light stays when the system turns dark", "light", "light")
            page.get_by_role("radio", name="System").check()
            self.themed(page, f"{path}: back to System", "dark", "system")
            page.reload()
            self.themed(page, f"{path}: System after a reload", "dark", "system", born="dark")
        page = self.open("/impressum", motion=False, color_scheme="dark", script=NO_STORAGE)
        page.get_by_role("radio", name="Light").check()
        self.themed(page, "without storage", "light", "light")
        page = self.open("/nothing-here", color_scheme="dark", allow="status of 404")
        page.evaluate("for (const theme of ['light', 'dark', 'light']) document.querySelector(`#theme [value=${theme}]`).click()")
        self.themed(page, "three quick choices, with fading", "light", "light")

    def check_theme_keeps_the_view(self):
        """A change of theme moves nothing: the light planet is the one a light page would have shown, and dark comes back unchanged."""
        size, path = (320, 240) if self.software else (960, 600), "/?seed=1862&city=errors"
        page = self.open(path, size, motion=False, color_scheme="dark")
        light = self.open(path, size, motion=False, color_scheme="light")
        for p in (page, light):
            planet(p, self.patience)
            p.evaluate("scrollTo(0, 150)")
            p.wait_for_timeout(300)
        choose = "theme => document.querySelector(`#theme [value=${theme}]`).click()"  # Playwright's own click would scroll to the button
        what = "() => [scrollY, location.href, document.getElementById('caption').dataset.name, document.getElementById('pause').textContent]"
        state, before = page.evaluate(what), self.picture(page)
        page.evaluate(choose, "light")
        by_day = self.picture(page, unlike=before)
        self.expect(sum(by_day) / len(by_day) > 140, "the planet stays dark in the light theme")
        self.expect(difference(by_day, self.picture(light)) < .02, "the planet differs from one that was light from the start")
        self.expect(page.evaluate(what) == state, f"the view was {state} and is {page.evaluate(what)}")
        page.evaluate(choose, "dark")
        self.expect(difference(before, self.picture(page, unlike=by_day)) < .02, "the dark planet is not back")

    def check_light_worlds(self):
        """By day, too, no two worlds look alike, and text is readable on each: in low orbit, beside the whole globe, on the moon."""
        pictures = {}
        for world in DAYLIT if self.software else WORLDS:
            for size in [(960, 600)] if self.software else [DESKTOP, PHONE]:
                where = f"{world} {size[0]}x{size[1]}"
                page = self.open(f"/?type={world}", size, motion=False, color_scheme="light")
                planet(page, self.patience)
                shown = page.evaluate(STATE)["world"]
                self.expect(shown == world, f"{where}: the page shows {shown}")
                picture = self.picture(page)
                if size != PHONE:
                    for other in pictures:
                        self.expect(difference(picture, pictures[other]) > 5, f"by day {world} looks like {other}")
                    pictures[world] = picture
                if world == WORLDS[0]:
                    self.accessible(page)
                self.readable(page, where)
                for screens in () if self.software else (1.05,) if size == PHONE else (.35, 1.05):
                    page.evaluate("screens => scrollTo(0, innerHeight * screens)", screens)
                    page.wait_for_timeout(200)
                    self.readable(page, f"{where}, {screens} screens down")
                if not self.software:
                    page.evaluate("document.querySelector('footer a').click()")
                    self.on_moon(page, where)
                    self.moon(page)
                    page.wait_for_timeout(600)  # the text fades in
                    self.readable(page, f"{where}, Impressum")
                page.context.close()

    def check_dark_worlds(self):
        """In the dark theme text is readable beside the whole globe, where it comes closest to something bright."""
        if self.software:
            return  # check_light_worlds takes long enough there
        for world in WORLDS:
            for size in ((1280, 800), PHONE):
                page = self.open(f"/?type={world}&sky=none", size, motion=False, color_scheme="dark")
                planet(page, self.patience)
                for screens in (1.05, 1.6):
                    page.evaluate("screens => scrollTo(0, innerHeight * screens)", screens)
                    page.wait_for_timeout(200)
                    self.readable(page, f"{world} {size[0]}x{size[1]}, {screens} screens down", spare=12)
                page.context.close()

    def check_links(self):
        """The links of a place are visible on every world, in low orbit and from afar."""
        if self.software:
            return
        for world in WORLDS:
            page = self.open(f"/?type={world}&sky=none&city=agent", motion=False)
            planet(page, self.patience)
            for screens, least in ((0, 4000), (1.05, 1000)):
                page.evaluate("screens => scrollTo(0, innerHeight * screens)", screens)
                page.wait_for_timeout(300)
                changed = page.evaluate(LINKS)
                self.expect(changed > least, f"{world}, {screens} screens down: the links change only {changed} pixels")
            page.context.close()

    def check_history(self):
        """A world looks the same whatever was shown before: "New planet" leaves nothing behind."""
        if self.software:
            return
        page = self.open("/?type=ringed", motion=False)
        planet(page, self.patience)
        for _ in WORLDS:
            before = page.url
            page.click("#other")
            until(page, f"location.href !== {before!r} && document.documentElement.classList.contains('live')", "another world", self.patience)
            page.wait_for_timeout(500)
            fresh = self.open(page.url[len(self.address):], motion=False)
            planet(fresh, self.patience)
            fresh.wait_for_timeout(500)
            differs = difference(self.picture(page), self.picture(fresh))
            self.expect(differs < 1, f"{page.evaluate(STATE)['world']} at {urlsplit(page.url).query} depends on the worlds before it: {differs:.1f}")
            fresh.context.close()

    def check_small_windows(self):
        """The switch for the theme never touches the name."""
        for size in ((320, 568), (320, 200), (360, 560), (375, 548), (390, 844), (640, 400), (900, 600), (1280, 720)):
            page = self.open(size=size, motion=False, script=f"({NO_DRAWING})()")
            for theme in page.locator("#theme span").all():
                a, b = theme.bounding_box(), page.locator("h1").first.evaluate("e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().toJSON(); }")
                self.expect(a["y"] + a["height"] <= b["y"] or a["x"] >= b["right"], f"{size[0]}x{size[1]}: the switch {a} covers the name {b}")
            page.context.close()

    def check_lost_planet(self):
        """If the graphics context is lost, the buttons of the planet go with it and the text stays."""
        page = self.open(motion=False, allow="CONTEXT_LOST")
        planet(page, self.patience)
        self.expect(page.locator("#other").is_visible(), "no buttons beside the planet")
        page.evaluate("document.getElementById('planet').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()")
        until(page, "!document.documentElement.classList.contains('live')", "the end of the planet", self.patience)
        self.expect(not page.locator("#guide").is_visible(), "without a planet: buttons that do nothing")
        self.at_home(page, "homepage without its planet")

    def check_flight(self):
        """The animated flight to the Impressum and back, with Back, Escape and the link."""
        page = self.open("/?seed=77", (320, 240) if self.software else (960, 600))
        planet(page, self.patience)
        if self.software:  # 5 minutes with, 10 seconds without; check_phone draws the moon
            page.evaluate(NO_DRAWING)
        page.evaluate("window.marked = true")
        page.locator("footer a").scroll_into_view_if_needed()
        scroll = page.evaluate(STATE)["scroll"]
        for home in (page.go_back, lambda: page.keyboard.press("Escape"), lambda: page.click("#impressum .back")):
            page.click("footer a")
            self.expect(page.evaluate(STATE)["flying"], "no flight to the moon")
            self.on_moon(page, "arrival on the moon", sameDocument=True, search="?seed=77", focus="Imprint")
            home()
            self.at_home(page, "arrival at home", sameDocument=True, search="?seed=77", scroll=scroll)
        page.evaluate("""() => {
          document.querySelector('footer a').click();
          document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
        }""")
        self.at_home(page, "turned round before the flight began", sameDocument=True, search="?seed=77", scroll=scroll)

    def check_direct_impressum(self):
        """/impressum opened directly shows its text, puts the planet behind it, and leads home."""
        page = self.open("/impressum", (320, 240) if self.software else (960, 600), motion=not self.software)
        self.expect(page.status == 200, f"/impressum answers {page.status}")
        self.on_moon(page, "the text of the Impressum")
        planet(page, self.patience)
        self.moon(page)
        self.on_moon(page, "the text in front of the moon")
        page.evaluate("window.marked = true")
        page.click("#impressum .back")
        self.at_home(page, "from the Impressum to the homepage", sameDocument=True)

    def check_no_javascript(self):
        page = self.open(java_script_enabled=False)
        for heading in ("Benjamin Borbe", "Open source", "Browser games"):
            shown = page.get_by_role("heading", name=heading, exact=True).count()
            self.expect(shown, f"without JavaScript: {heading} is missing")
        self.expect(not page.locator("#controls").is_visible(), "without JavaScript: buttons that do nothing")
        self.expect(not page.locator("#theme").is_visible(), "without JavaScript: a choice of theme that does nothing")
        for theme, low, high in (("light", 200, 255), ("dark", 0, 20)):
            page.emulate_media(color_scheme=theme)
            colour = page.evaluate("getComputedStyle(document.documentElement).backgroundColor.match(/\\d+/g).map(Number)")
            self.expect(all(low <= c <= high for c in colour[:3]), f"without JavaScript: {colour} on a {theme} system")
        page.click("footer a")
        page.wait_for_url("**/impressum")
        self.expect(page.locator("#impressum h1").is_visible(), "without JavaScript: no Impressum")
        self.expect(page.locator("a[href^='mailto:']").is_visible(), "without JavaScript: no mail address")
        page.click("#impressum .back")
        page.wait_for_url(self.address + "/")

    def check_no_webgl(self):
        """The CSS planet stays, and links are plain links. Accessibility of all three pages."""
        browser = self.playwright.chromium.launch(channel="chromium", args=["--disable-3d-apis"])
        try:
            for path in ("/", "/impressum"):
                page = self.open(path, browser=browser, size=DESKTOP, color_scheme="light")
                self.accessible(page)
                self.readable(page, f"{path} without WebGL by day")
            page = self.open(browser=browser, size=DESKTOP)
            self.expect(page.evaluate("!document.createElement('canvas').getContext('webgl2')"), "WebGL is still on")
            self.at_home(page, "homepage without WebGL")
            self.expect(not page.locator("#controls").is_visible(), "without WebGL: buttons that do nothing")
            background = page.evaluate("getComputedStyle(document.querySelector('.sky')).backgroundImage")
            self.expect("radial-gradient" in background, "without WebGL: no planet made of CSS")
            self.fits(page, DESKTOP)
            self.accessible(page)
            page.evaluate("window.marked = true")
            page.click("footer a")
            self.state(page, "plain link to the Impressum", path="/impressum", impressum=True, sameDocument=False)
            self.accessible(page)
            page.click("#impressum .back")
            self.at_home(page, "plain link home")
        finally:
            browser.close()

    def check_not_found(self):
        for path in ("/nothing-here", "/not/here/either"):
            page = self.open(path, allow="the server responded with a status of 404")
            self.expect(page.status == 404, f"{path} answers {page.status}")
            self.expect(page.locator("h1").inner_text() == "Lost in space", f"{path}: not the 404 page")
            styled = page.evaluate("getComputedStyle(document.querySelector('.sky')).position")
            self.expect(styled == "fixed", f"{path}: no styles")
            self.accessible(page)
            page.click("a[href='/']")
            self.at_home(page, "from the 404 page to the homepage")

    def run(self, names):
        print(f"Chromium {self.browser.version}, {self.renderer}, {self.address}", flush=True)
        checks = {key[6:]: getattr(self, key) for key in type(self).__dict__ if key.startswith("check_")}
        if unknown := set(names) - checks.keys():
            sys.exit(f"Unknown check: {', '.join(sorted(unknown))}. There are: {', '.join(checks)}")
        failed, begin = [], time.monotonic()
        for name in names or checks:
            start, self.problems = time.monotonic(), []
            try:
                checks[name]()
            except Exception as error:  # a timeout or a failed wait ends this check, not the run
                self.problems.append(f"{type(error).__name__}: {str(error).splitlines()[0]}")
            print("FAIL" if self.problems else "ok  ", name.replace("_", " "), f"({time.monotonic() - start:.1f} s)")
            for problem in dict.fromkeys(self.problems):
                print("     ", problem)
            sys.stdout.flush()
            failed += [name] if self.problems else []
            for context in self.contexts:
                try:
                    context.close()
                except Exception:
                    pass  # its browser is already gone
            self.contexts = []
        self.browser.close()
        print(f"{time.monotonic() - begin:.0f} s" + (f", failed: {', '.join(failed)}" if failed else ", all good"))
        return not failed


if __name__ == "__main__":
    with sync_playwright() as playwright:
        sys.exit(0 if Test(playwright).run(sys.argv[1:]) else 1)
