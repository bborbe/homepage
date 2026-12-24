#!/usr/bin/env python3
"""Fast checks that need no browser: `make check`, a second or so.

Every function named check_* yields one sentence per problem. Needs Python and Node, no packages.
"""
import json
import re
import subprocess
import sys
from datetime import datetime, timezone
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

from serve import SITE, resolve

HOME = "https://benjamin-borbe.de"
PAGES = sorted(SITE.glob("**/*.html"))
STYLES = sorted(SITE.glob("**/*.css"))
SCRIPTS = sorted(SITE.glob("**/*.js"))

# where the list of places is, and at which position of an entry its connections are
PLACES = "cities.js", "window.CITIES.places", 3

# <link> relations that only say something about the page; every other one makes the browser connect
QUIET_LINKS = {"canonical", "alternate", "author", "license", "me"}
LOADING = {"src", "srcset", "poster", "data", "background"}


class Page(HTMLParser):
    """All tags of a page, and the text inside #impressum."""

    def __init__(self, file):
        super().__init__()
        self.tags, self.inline_scripts, self.impressum = [], 0, []
        self._script = False
        self._depth = 0
        self.feed(file.read_text("utf-8"))

    def handle_starttag(self, tag, attrs):
        attrs = {name: value or "" for name, value in attrs}
        self.tags.append((tag, attrs, self.getpos()[0]))
        self._script = tag == "script" and "src" not in attrs
        if tag == "div" and (self._depth or attrs.get("id") == "impressum"):
            self._depth += 1
        if self._depth and "href" in attrs:
            self.impressum.append(attrs["href"])

    def handle_endtag(self, tag):
        self._script = False
        if tag == "div" and self._depth:
            self._depth -= 1

    def handle_data(self, data):
        if self._script and data.strip():
            self.inline_scripts += 1
        if self._depth and data.strip():
            self.impressum.append(data.strip())


def name(file):
    return file.relative_to(SITE.parent)


def run_node(code, *args):
    return subprocess.run(["node", "-e", code, *map(str, args)], capture_output=True, text=True)


def references(file):
    """(address, does the browser load it by itself, line) for everything an HTML or CSS file points to."""
    if file.suffix == ".css":
        css = re.sub(r"/\*.*?\*/", lambda m: "\n" * m[0].count("\n"), file.read_text("utf-8"), flags=re.S)
        for m in re.finditer(r"""url\(\s*["']?(.*?)["']?\s*\)|@import\s+["'](.*?)["']""", css):
            yield m[1] or m[2], True, css.count("\n", 0, m.start()) + 1
        return
    for tag, attrs, line in Page(file).tags:
        for key in LOADING & attrs.keys():
            for part in attrs[key].split(",") if key == "srcset" else [attrs[key]]:
                yield part.split()[0] if part.strip() else "", True, line
        if "href" in attrs:
            quiet = tag in ("a", "area") or tag == "link" and set(attrs.get("rel", "").split()) <= QUIET_LINKS
            yield attrs["href"], not quiet, line
        if tag == "meta" and attrs.get("property") in ("og:image", "og:url"):
            yield attrs.get("content", ""), False, line


def check_javascript_syntax():
    # as classic scripts, which is how the pages load them
    code = "new (require('vm').Script)(require('fs').readFileSync(process.argv[1], 'utf8'), {filename: process.argv[1]})"
    for file in SCRIPTS:
        result = run_node(code, file)
        if result.returncode:
            yield f"{name(file)}: " + " ".join(result.stderr.strip().splitlines()[:5])


def check_local_references():
    for file in PAGES + STYLES:
        ids = {attrs.get("id") for _, attrs, _ in Page(file).tags} if file.suffix == ".html" else set()
        for address, _, line in references(file):
            where = f"{name(file)}:{line}"
            if address.startswith(HOME):
                address = address[len(HOME):] or "/"
            if address.startswith("#"):
                if address[1:] not in ids:
                    yield f"{where}: nothing has the id {address}"
                continue
            if urlsplit(address).scheme or address.startswith("//"):
                continue
            if not address:
                yield f"{where}: empty address"
            elif not resolve(urljoin("/" + file.relative_to(SITE).as_posix(), address)):
                yield f"{where}: {address} does not exist"
            elif file.name == "404.html" and not address.startswith("/"):
                yield f"{where}: {address} must start with /, this page answers addresses at any depth"


def check_nothing_from_other_hosts():
    for file in PAGES + STYLES:
        for address, loads, line in references(file):
            if loads and (address.startswith("//") or urlsplit(address).scheme not in ("", "data")):
                yield f"{name(file)}:{line}: the browser would load {address}"
    # The browser test watches the real requests. This finds the obvious ones without a browser.
    call = r"\b(?:fetch|import|importScripts|Worker|WebSocket|EventSource|sendBeacon|open)\s*\(\s*(?:'GET',\s*)?"
    remote = re.compile(rf"(?:{call}|\.(?:src|srcset)\s*=\s*|\bfrom\s+|\bimport\s+)[\"'`](?:\w+:)?//[^\"'`]*")
    for file in SCRIPTS:
        text = file.read_text("utf-8")
        for m in remote.finditer(text):
            yield f"{name(file)}:{text.count(chr(10), 0, m.start()) + 1}: loads from another host: {m[0]}"


def check_nothing_inline():
    for file in PAGES:
        page = Page(file)
        if page.inline_scripts:
            yield f"{name(file)}: inline script"
        for tag, attrs, line in page.tags:
            if tag == "style":
                yield f"{name(file)}:{line}: style element"
            for key, value in attrs.items():
                if key == "style" or key.startswith("on") or value.strip().lower().startswith("javascript:"):
                    yield f"{name(file)}:{line}: {key} attribute on <{tag}>"


def check_impressum_is_the_same_twice():
    one, two = (Page(SITE / file).impressum for file in ("index.html", "impressum.html"))
    if one != two:
        yield f"site/index.html has {one}, site/impressum.html has {two}"
    if not any(part.startswith("mailto:") for part in one):
        yield "the Impressum has no mail address"


def check_places():
    """The generated list of places on the planet: names are unique, connections lead to other places."""
    file, places = PLACES[0], None
    code = "window = {}; require('vm').runInThisContext(require('fs').readFileSync(process.argv[1], 'utf8'));" \
           "console.log(JSON.stringify(eval(process.argv[2]) ?? null))"
    result = run_node(code, SITE / file, PLACES[1])
    if result.returncode == 0:
        places = json.loads(result.stdout)
    if not isinstance(places, list) or not places:
        yield f"site/{file}: no list in {PLACES[1]}"
        return
    names = [place[0] for place in places]
    for double in sorted({n for n in names if names.count(n) > 1}):
        yield f"site/{file}: {double} is listed twice"
    for i, place in enumerate(places):
        if not place[0] or not isinstance(place[0], str):
            yield f"site/{file}: entry {i} has no name"
        links = place[PLACES[2]] if len(place) > PLACES[2] else []
        if any(type(k) is not int or not 0 <= k < len(places) or k == i for k in links) or len(set(links)) != len(links):
            yield f"site/{file}: {place[0]} has a wrong connection in {links}"


def check_addresses():
    """No link has a second address inside, as when an address is put in the place of a name."""
    for file in PAGES:
        for _, attrs, line in Page(file).tags:
            if attrs.get("href", "").startswith("http") and "://" in attrs["href"][8:]:
                yield f"{name(file)}:{line}: broken address {attrs['href']}"


def check_renderer_knows_no_content():
    # links and texts belong to index.html, repositories to content/cities.json
    for file in ("planet.js", "worlds.js", "moon.js", "arcs.js", *sorted(f"forms/{f.name}" for f in SITE.glob("forms/*.js"))):
        if not (SITE / file).exists():
            yield f"site/{file} is missing"
            continue
        for number, line in enumerate((SITE / file).read_text("utf-8").splitlines(), 1):
            for word in re.findall(r"github|bborbe", line, re.I):
                yield f"site/{file}:{number}: mentions {word}"


def check_forms():
    """Every form a world names has a file, and index.html loads every file before planet.js."""
    files = {file.stem for file in SITE.glob("forms/*.js")}
    named = set(re.findall(r"\bform: '(\w+)'", (SITE / "worlds.js").read_text("utf-8")))
    scripts = [attrs.get("src", "") for tag, attrs, _ in Page(SITE / "index.html").tags if tag == "script"]
    for form in sorted(named - files):
        yield f"site/worlds.js: there is no site/forms/{form}.js"
    for form in sorted(files):
        if f"forms/{form}.js" not in scripts[:scripts.index("planet.js")]:
            yield f"site/index.html does not load forms/{form}.js before planet.js"


def check_security_txt():
    text = (SITE / ".well-known/security.txt").read_text("utf-8")
    expires = re.search(r"^Expires: (\S+)$", text, re.M)
    if not re.search(r"^Contact: \S+$", text, re.M) or not expires:
        yield "site/.well-known/security.txt needs Contact and Expires"
    elif datetime.fromisoformat(expires[1].replace("Z", "+00:00")) < datetime.now(timezone.utc):
        yield f"site/.well-known/security.txt expired on {expires[1]}"


def check_preview_picture():
    file = SITE / "og.jpg"
    if not file.exists():
        yield "site/og.jpg is missing, make it with: make shots"
        return
    data = file.read_bytes()
    if len(data) > 300_000:
        yield f"site/og.jpg has {len(data) // 1000} KB, some services ignore more than 300"
    at = 2
    while data[at + 1] not in (0xC0, 0xC1, 0xC2):  # walk the JPEG segments to the one with the size
        at += 2 + int.from_bytes(data[at + 2:at + 4], "big")
    size = int.from_bytes(data[at + 7:at + 9], "big"), int.from_bytes(data[at + 5:at + 7], "big")
    if size != (1200, 630):
        yield f"site/og.jpg is {size[0]}x{size[1]}, index.html says 1200x630"


def main():
    failed = 0
    for key, check in list(globals().items()):
        if key.startswith("check_"):
            problems = list(check())
            failed += bool(problems)
            print("FAIL" if problems else "ok  ", key[6:].replace("_", " "))
            for problem in problems:
                print("     ", problem)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
