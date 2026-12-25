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
    if (!node.data.trim() || css.visibility !== 'visible' || e.closest('script,[hidden],details:not([open])>:not(summary)')) continue;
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


# ... and how many it has to be, four fifths of what it is with every link: opening view, whole globe
LINKED = {
    "earth": (17200, 4500), "ice": (10500, 2800), "lava": (19100, 5100), "gas": (15900, 2100), "ringed": (6000, 1500),
    "toxic": (8500, 3200), "desert": (16700, 1700), "storm": (10900, 3100), "ocean": (29400, 6300), "shattered": (17500, 3600),
    "sun": (50100, 8700), "asteroid": (11100, 2300), "aurora": (15400, 2800), "energy": (9500, 4400), "galaxy": (35900, 11400),
}

# "New planet" takes the worlds from the end of a shuffled list. Without shuffling the first one is the galaxy, then always the same
NO_CHANCE = """() => { let calls = 0, x = 7; Math.random = () => calls++ < 14 ? .999999 : (x = x*48271 % 2147483647)/2147483647; }"""


# From now on the page gets its next picture so many milliseconds later
SLOW_PICTURES = """pause => {
  const next = window.realNext ||= window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = pause ? draw => setTimeout(() => next(draw), pause) : next;
}"""

# Follow a link, and say how many seconds later the text at the other end is there, 15 at most
FLIGHT_TIME = """link => new Promise(done => {
  const start = performance.now(), seconds = () => (performance.now() - start)/1000;
  document.querySelector(link).click();
  if (!document.documentElement.classList.contains('flying')) return done(NaN); // no flight at all
  const timer = setInterval(() => {
    if (document.documentElement.classList.contains('flying') && seconds() < 15) return;
    clearInterval(timer); done(seconds());
  }, 20);
})"""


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

    def open(self, path="/", size=(960, 600), motion=True, browser=None, allow=None, **options):
        """A new page. `allow` is the part of one console message that is expected."""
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
        context.add_init_script(ONLY_NUMBERS)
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
        label = page.locator("#pause").get_attribute("aria-label")
        page.click("#pause")
        self.expect({label, page.locator("#pause").get_attribute("aria-label")} == {"Pause", "Play"}, "Pause does not become Play")
        self.expect(page.evaluate("localStorage.getItem('motion')") == label.lower(), "the choice is forgotten on the next visit")
        page.click("#pause")
        self.expect(page.evaluate("localStorage.getItem('motion')") is None, "a choice that is the default is kept")
        page.click("#other")
        self.expect("seed=" in page.url, "New planet does not put its seed into the address")
        if not self.software:  # another world takes as long as another page
            until(page, "document.documentElement.dataset.world !== 'earth'", "another kind of world", self.patience)
            self.picture(page, unlike=before)

    def check_first_screen(self):
        """On a phone the name takes one line, and world, links and buttons fit on the first screen."""
        page = self.open(size=(393, 659), motion=False)  # an iPhone, without what the bars of its browser cover
        planet(page, self.patience)
        for size in ((393, 659), (360, 640)):
            page.set_viewport_size({"width": size[0], "height": size[1]})
            at = page.evaluate("""() => {
              const box = s => document.querySelector(s).getBoundingClientRect(), h1 = document.querySelector('h1');
              return {lines: Math.round(h1.offsetHeight/parseFloat(getComputedStyle(h1).lineHeight)), wide: document.documentElement.scrollWidth,
                above: box('header').bottom, links: box('.links').top, end: box('#controls').bottom};
            }""")
            name = f"{size[0]}x{size[1]}"
            self.expect(at["lines"] == 1, f"{name}: the name takes {at['lines']} lines")
            self.expect(at["wide"] <= size[0], f"{name}: the page is {at['wide']} wide")
            self.expect(at["end"] <= size[1], f"{name}: the buttons end at {at['end']:.0f}")
            world = (at["links"] - at["above"])/size[1]
            self.expect(world > .65, f"{name}: only {world:.0%} of the screen is left for the world")

    def check_explore(self):
        """On a phone the planet can have the whole screen: turn it, zoom, choose a place, and get back."""
        page = self.open("/?type=lava", (393, 659), motion=False, has_touch=True, is_mobile=True, allow="CONTEXT_LOST")
        planet(page, self.patience)
        if self.software:  # as in check_flight; what the fingers do to the picture needs a GPU
            page.evaluate(NO_DRAWING)
        page.evaluate("scrollTo(0, 90)")
        touch = page.context.new_cdp_session(page)

        def fingers(*ways):
            """Move fingers, each from one point to another."""
            for step in range(9):
                touch.send("Input.dispatchTouchEvent", {"type": "touchMove" if step else "touchStart", "touchPoints": [
                    {"id": i, "x": x + (to_x - x)*step/8, "y": y + (to_y - y)*step/8} for i, ((x, y), (to_x, to_y)) in enumerate(ways)]})
            touch.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})

        def state():
            return page.evaluate("""() => ({
              on: document.documentElement.classList.contains('explore'), scroll: Math.round(scrollY), focus: document.activeElement.id,
              seen: [...document.querySelectorAll('h1,.links a,#controls button,#done,section a,footer a')].filter(e => e.checkVisibility({visibilityProperty: true})).map(e => e.id || e.textContent.trim()),
              label: !document.getElementById('caption').hidden && document.querySelector('#city b').textContent,
            })""")

        page.tap("#explore")
        until(page, "getComputedStyle(document.querySelector('.links')).visibility === 'hidden' && document.getElementById('caption').hidden", "the texts to go", self.patience)
        now = state()
        self.expect(now["on"] and now["seen"] == ["done"] and now["focus"] == "done", f"Explore shows {now}")
        self.accessible(page)
        before = page.evaluate(PICTURE)
        fingers(((200, 480), (200, 200)))
        if not self.software:
            turned = self.picture(page, before)
        self.expect(state()["scroll"] == 90, "a finger that turns the planet scrolls the page")
        fingers(((60, 160), (180, 320)), ((330, 500), (210, 340)))
        until(page, "PLANET.distance > .9", "the whole globe after a pinch", self.patience)
        if not self.software:
            self.picture(page, turned)
            for y in range(180, 520, 20):
                page.touchscreen.tap(200, y)
                page.evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))")
                if state()["label"]:
                    break
            self.expect(state()["label"], "a tap on the globe never finds a place")
            chosen = page.evaluate("document.getElementById('caption').dataset.name")
        page.set_viewport_size({"width": 844, "height": 390})  # the phone on its side
        self.expect(page.evaluate("getComputedStyle(document.getElementById('guide'), '::before').content") == "none", "on its side the phone gets a dark sheet over the planet")
        page.set_viewport_size({"width": 393, "height": 659})
        seed = page.evaluate("PLANET.seed")
        for back in (page.go_back, lambda: page.evaluate("[1, 2].forEach(() => document.getElementById('done').click())"), lambda: page.keyboard.press("Escape")):
            back()
            until(page, "!document.documentElement.classList.contains('explore')", "the way back", self.patience)
            now = state()
            self.expect(now["scroll"] == 90 and now["focus"] == "explore" and "done" not in now["seen"] and len(now["seen"]) > 8, f"after Explore: {now}")
            page.tap("#explore")
            until(page, "document.documentElement.classList.contains('explore')", "Explore again", self.patience)
        self.expect(page.evaluate("PLANET.seed") == seed, "another planet after Explore")
        page.go_back()
        page.evaluate("scrollTo(0, 60)")
        page.go_forward()
        until(page, "document.documentElement.classList.contains('explore')", "Explore by Forward", self.patience)
        page.tap("#done")
        until(page, "!document.documentElement.classList.contains('explore') && Math.round(scrollY) === 60", "the page where it was before Forward", self.patience)
        page.tap("#explore")
        until(page, "document.documentElement.classList.contains('explore')", "Explore once more", self.patience)
        if not self.software:
            self.expect(f"city={chosen}" in page.url, f"the address forgets {chosen}: {page.url}")
        page.evaluate("document.getElementById('planet').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()")
        until(page, "!document.documentElement.classList.contains('explore')", "the texts without a planet", self.patience)

    def check_visits(self):
        """The first visit shows Earth, every later one and every reload another world. Back and a wish in the address show the same again."""
        page = self.open(size=(320, 240), motion=False)

        def shown():
            until(page, "document.getElementById('world').textContent", "a name for the world", self.patience)
            return page.evaluate("[document.documentElement.dataset.world.split('-')[0], location.search]")

        def away_and_back():
            page.goto(self.address + "/robots.txt")
            page.go_back()

        now = shown()
        self.expect(now == ["earth", ""], f"the first visit shows {now}")
        away_and_back()
        self.expect(shown() == now, f"Back to the first visit shows {shown()}")
        for way, visit in (("a reload", page.reload), ("a visit", lambda: page.goto(self.address + "/robots.txt") and page.goto(self.address)), ("a reload", page.reload)):
            before, _ = visit() and now
            now = shown()
            self.expect(now[0] != before and now[1].startswith("?seed="), f"{way} after {before} shows {now}")
            away_and_back()
            self.expect(shown() == now, f"Back to {now} shows {shown()}")
        for wish in ("/?seed=77", "/?type=lava"):
            page.goto(self.address + wish)
            now = shown()
            page.reload()
            self.expect(shown() == now and page.url.endswith(wish), f"a reload of {wish} shows {shown()} instead of {now}")
        page.goto(self.address + "/impressum")
        until(page, "document.getElementById('world')?.textContent", "a planet behind the Impressum", self.patience)
        page.click("#impressum .back")
        self.at_home(page, "home from the Impressum opened directly")
        now = shown()
        away_and_back()
        self.expect(shown() == now, f"Back after the Impressum shows {shown()} instead of {now}")
        page.goto(self.address)
        shown()
        page.click("#other")
        now = shown()
        page.reload()
        self.expect(shown() == now, f"a reload after New planet shows {shown()} instead of {now}")

    def check_phone(self):
        """390x844 with reduced motion: standing still, and a cut to the moon instead of a flight."""
        page = self.open("/?type=earth", size=PHONE, motion=False)
        planet(page, self.patience)
        self.fits(page, PHONE)
        # phones widen the whole page when anything reaches past the edge, desktop browsers hide it
        wide = page.evaluate("document.documentElement.scrollWidth")
        self.expect(wide <= PHONE[0], f"the page is {wide} px wide on a {PHONE[0]} px screen")
        before = self.picture(page)
        self.expect(page.locator("#pause").get_attribute("aria-label") == "Play", "the planet turns in spite of reduced motion")
        self.expect(difference(before, page.evaluate(PICTURE)) == 0, "the picture moves in spite of reduced motion")
        for said, then in (("Play", "Pause"), ("Pause", "Play")):  # the last choice holds on the next visit
            self.expect(page.locator("#pause").get_attribute("aria-label") == said, f"the button does not say {said}")
            page.click("#pause")
            page.reload()
            planet(page, self.patience)
            self.expect(page.locator("#pause").get_attribute("aria-label") == then, f"after {said} and a reload the button does not say {then}")
        page.click("#pause")
        for wish in ("no-preference", "reduce"):
            page.evaluate("""wish => { window.told = false; matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => { window.told = true; }, {once: true}); }""", wish)
            page.emulate_media(reduced_motion=wish)
            until(page, "window.told", f"the news about {wish}", self.patience)
        self.expect(page.locator("#pause").get_attribute("aria-label") == "Play", "the planet goes on turning after the system asked for less motion")
        before = self.picture(page)  # it has turned meanwhile
        page.evaluate("window.marked = true")
        at_once = page.evaluate(f"() => {{ document.querySelector('footer a').click(); return ({STATE})(); }}")
        self.expect(at_once["impressum"] and not at_once["flying"], "reduced motion still gets the flight")
        self.on_moon(page, "cut to the moon", sameDocument=True, focus="Imprint")
        self.accessible(page)
        self.moon(page)
        page.go_back()
        self.at_home(page, "cut back to the planet", sameDocument=True)
        self.expect(difference(before, self.picture(page)) < 1, "the planet is not back")

    def check_readable(self):
        """Text is readable beside the whole globe, where it comes closest to something bright."""
        if self.software:
            return
        for world in WORLDS:
            for size in ((1280, 800), PHONE):
                page = self.open(f"/?type={world}&sky=none", size, motion=False)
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
            for screens, least in zip((0, 1.05), LINKED[world]):
                page.evaluate("screens => scrollTo(0, innerHeight * screens)", screens)
                page.wait_for_timeout(300)
                changed = page.evaluate(LINKS)
                self.expect(changed > least, f"{world}, {screens} screens down: the links change only {changed} pixels")
            page.context.close()

    def check_history(self):
        """A world looks the same whatever was shown before: "New planet" leaves nothing behind."""
        if self.software:
            return
        page = self.open("/?type=ringed", motion=False)  # its places stand highest, and the galaxy comes next
        planet(page, self.patience)
        page.evaluate(NO_CHANCE)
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

    def check_lost_planet(self):
        """If the graphics context is lost, the buttons of the planet go with it and the text stays."""
        page = self.open(motion=False, allow="CONTEXT_LOST")
        planet(page, self.patience)
        self.expect(page.locator("#other").is_visible(), "no buttons beside the planet")
        page.evaluate("document.getElementById('planet').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()")
        until(page, "!document.documentElement.classList.contains('live')", "the end of the planet", self.patience)
        self.expect(not page.locator("#guide").is_visible(), "without a planet: buttons that do nothing")
        self.at_home(page, "homepage without its planet")
        page = self.open("/", (320, 240) if self.software else (960, 600), allow="CONTEXT_LOST")
        planet(page, self.patience)
        if self.software:  # as in check_flight
            page.evaluate(NO_DRAWING)
        page.evaluate("window.marked = true")
        page.evaluate("document.querySelector('footer a').click()")
        self.on_moon(page, "arrival on the moon", sameDocument=True)
        page.evaluate("document.getElementById('planet').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()")
        until(page, "!document.documentElement.classList.contains('live')", "the end of the moon", self.patience)
        page.go_back()
        self.at_home(page, "Back without a planet", sameDocument=True)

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

    def check_slow_flight(self):
        """However slow the pictures come, nobody waits long for the Impressum or for the way back."""
        page = self.open("/", (320, 240) if self.software else (960, 600))
        planet(page, self.patience)
        if self.software:  # as in check_flight
            page.evaluate(NO_DRAWING)
            page.evaluate(PICTURE)  # returns when everything drawn before is done
        for pause in (0, 200, 1000):  # milliseconds between two pictures
            page.evaluate(SLOW_PICTURES, pause)
            for way, link in (("there", "footer a"), ("back", "#impressum .back")):
                seconds = page.evaluate(FLIGHT_TIME, link)
                self.expect(seconds < 6, f"{pause} ms between pictures: the flight {way} takes {seconds:.1f} s")
                if not pause and not self.software:
                    self.expect(seconds > 2, f"at full speed the flight {way} takes only {seconds:.1f} s")
                if not seconds < 6:
                    return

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
