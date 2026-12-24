#!/usr/bin/env python3
"""Take a picture of the page. `make shots` uses it, and it is handy for looking at a change.

    .venv/bin/python tools/shot.py shots/hero.jpg
    .venv/bin/python tools/shot.py shots/projects.jpg --scroll 1.05
    .venv/bin/python tools/shot.py shots/phone.jpg --size 390x844
    .venv/bin/python tools/shot.py shots/other.jpg --seed 4711
    .venv/bin/python tools/shot.py shots/lava.jpg --type lava --motion
    .venv/bin/python tools/shot.py shots/day.jpg --theme light
    .venv/bin/python tools/shot.py shots/impressum.jpg --path /impressum

The page runs with reduced motion, so the same command gives the same picture; --motion turns
the animation on. Uses the GPU if there is one, --software does without. Prints what the page
writes to the console and fails if that includes an error.
"""
import argparse
import sys
from pathlib import Path
from urllib.parse import urlencode

from playwright.sync_api import sync_playwright

import serve
from browser import launch, planet


def main():
    ap = argparse.ArgumentParser(description="Take a picture of the page.")
    ap.add_argument("output", type=Path, help="image path, .jpg or .png")
    ap.add_argument("--size", default="1440x860", help="viewport, default 1440x860")
    ap.add_argument("--scroll", type=float, default=0, help="scroll down by this many screens")
    ap.add_argument("--seed", type=int, help="planet seed (?seed=NUMBER)")
    ap.add_argument("--type", help="kind of world (?type=NAME)")
    ap.add_argument("--theme", choices=("light", "dark"), default="dark", help="what the system asks for, default dark")
    ap.add_argument("--path", default="/", help="page path, e.g. /impressum")
    ap.add_argument("--hide", help="CSS selector of elements to leave out")
    ap.add_argument("--quality", type=int, default=84, help="JPEG quality, default 84")
    ap.add_argument("--software", action="store_true", help="software rendering instead of the GPU")
    ap.add_argument("--motion", action="store_true", help="turn the animation on")
    ap.add_argument("--wait", type=float, help="seconds between the first planet frame and the picture")
    args = ap.parse_args()
    try:
        width, height = map(int, args.size.split("x"))
    except ValueError:
        ap.error("--size must look like 1440x860")

    query = urlencode({key: value for key, value in (("seed", args.seed), ("type", args.type)) if value is not None})
    server, address = serve.start()
    errors = []

    def on_console(message):
        if "GL Driver Message (OpenGL, Performance" not in message.text:
            print(f"[{message.type}] {message.text}")
        if message.type == "error":
            errors.append(message.text)

    with sync_playwright() as p:
        browser, renderer, software = launch(p, args.software)
        page = browser.new_page(viewport={"width": width, "height": height},
                                reduced_motion="no-preference" if args.motion else "reduce", color_scheme=args.theme)
        page.on("console", on_console)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(f"{address}/{args.path.lstrip('/')}" + (f"?{query}" if query else ""))
        if page.query_selector("#planet, script[src*=moon]"):
            planet(page, 120 if software else 30)
        if args.scroll:
            page.evaluate("screens => scrollTo(0, innerHeight * screens)", args.scroll)
        if args.hide:  # through the DOM: the Content-Security-Policy forbids added styles
            page.evaluate("css => document.querySelectorAll(css).forEach(e => { e.style.visibility = 'hidden'; })", args.hide)
        page.wait_for_timeout(1000 * (args.wait if args.wait is not None else 2.5 if args.motion else 0.5))
        args.output.parent.mkdir(parents=True, exist_ok=True)
        jpeg = args.output.suffix.lower() in (".jpg", ".jpeg")
        page.screenshot(path=args.output, timeout=120_000, **({"quality": args.quality} if jpeg else {}))
        browser.close()
    server.shutdown()
    print(f"{args.output}: {width}x{height}, {args.output.stat().st_size // 1000} KB, {renderer}")
    if errors:
        sys.exit("Errors on the page:\n" + "\n".join(errors))


if __name__ == "__main__":
    main()
