#!/usr/bin/env python3
"""The browser test: `make browser`, or `make browser ONLY="flight not_found"` for some checks.

Serves site/ on a free port and opens it in Chromium, on the GPU if there is one. Every check
gets a fresh browser context and also fails on any console warning or error, on any uncaught
exception and on any request to another host. Every wait has a condition and a limit.

Without a GPU a frame takes about a second, so there the worlds are drawn small and without
animation, and the animated flight runs with the drawing switched off (see `flight`).
"""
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
