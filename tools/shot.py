#!/usr/bin/env python3
"""Screenshot helper for the homepage.

Serves this folder on a random local port, mapping /impressum to impressum.html
like nginx does, and takes a viewport screenshot with Playwright Chromium.

    tools/shot.py hero.jpg
    tools/shot.py projects.jpg --scroll 1.05
    tools/shot.py phone.jpg --size 390x844
    tools/shot.py other.jpg --seed 4711
    tools/shot.py lava.jpg --type lava --motion
    tools/shot.py impressum.jpg --path /impressum

By default it uses the new headless Chromium on the GPU (Metal). Add --software
on a machine without a GPU. By default it uses reduced motion, so the picture
is repeatable; --motion turns the animation on. Console messages, shader errors
and the WebGL renderer are printed. Exits non-zero on a console error.

Playwright is not installed globally. Use a venv:

    python3 -m venv /tmp/planet-tools/venv
    /tmp/planet-tools/venv/bin/pip install playwright
    /tmp/planet-tools/venv/bin/playwright install chromium
    /tmp/planet-tools/venv/bin/python tools/shot.py hero.jpg
"""
import argparse
import http.server
import os
import sys
import threading
import time
from urllib.parse import urlencode

from playwright.sync_api import sync_playwright

ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'site')


class Handler(http.server.SimpleHTTPRequestHandler):
    """Static files from site/; /name falls back to name.html like nginx."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def translate_path(self, path):
        p = super().translate_path(path)
        if not os.path.exists(p) and not p.endswith(".html"):
            alt = p.rstrip(os.sep) + ".html"
            if os.path.isfile(alt):
                return alt
        return p

    def log_message(self, *args):
        pass


def serve():
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, httpd.server_address[1]


RENDERER = """() => {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl2') || c.getContext('webgl');
  if (!gl) return 'no WebGL';
  const e = gl.getExtension('WEBGL_debug_renderer_info');
  return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
}"""


def main():
    ap = argparse.ArgumentParser(description="Take a screenshot of the homepage.")
    ap.add_argument("output", help="image path, e.g. hero.jpg")
    ap.add_argument("--size", default="1440x860", help="viewport WxH (default 1440x860)")
    ap.add_argument("--scroll", type=float, default=0, help="scroll down by N viewport heights")
    ap.add_argument("--seed", type=int, help="planet seed (?seed=NUMBER)")
    ap.add_argument("--type", dest="planet_type", help="planet type (?type=NAME)")
    ap.add_argument("--path", default="/", help="page path, e.g. /impressum")
    ap.add_argument("--software", action="store_true", help="software rendering instead of the GPU")
    ap.add_argument("--motion", action="store_true", help="turn the animation on")
    ap.add_argument("--wait", type=float, help="extra seconds to wait after the first planet frame")
    args = ap.parse_args()

    try:
        w, h = (int(x) for x in args.size.lower().split("x"))
    except ValueError:
        sys.exit("--size must look like 1440x860")

    httpd, port = serve()
    query = {}
    if args.seed is not None:
        query["seed"] = args.seed
    if args.planet_type:
        query["type"] = args.planet_type
    path = args.path if args.path.startswith("/") else "/" + args.path
    url = f"http://127.0.0.1:{port}{path}" + ("?" + urlencode(query) if query else "")

    if args.software:
        gpu_args = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
    else:
        gpu_args = ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]

    errors = []

    def on_console(m):
        where = m.location.get("url", "")
        print(f"[console.{m.type}] {m.text}" + (f" ({where})" if m.type == "error" and where else ""))
        if m.type == "error":
            errors.append((m.text, where))

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True, channel="chromium", args=gpu_args)
            context = browser.new_context(
                viewport={"width": w, "height": h},
                reduced_motion="no-preference" if args.motion else "reduce",
            )
            page = context.new_page()
            page.on("console", on_console)
            page.on("pageerror", lambda e: (print(f"[pageerror] {e}"), errors.append((str(e), ""))))
            page.goto(url, wait_until="load")
            print(f"url: {url}")
            print(f"webgl renderer: {page.evaluate(RENDERER)}")
            if page.evaluate("!!document.getElementById('planet')"):
                t0 = time.monotonic()
                try:
                    page.wait_for_function("document.documentElement.classList.contains('live')", timeout=60000)
                    print(f"first planet frame after {time.monotonic() - t0:.2f}s")
                except Exception:
                    print(f"no planet frame within 60s ({time.monotonic() - t0:.2f}s); taking the fallback picture")
            else:
                print("no planet canvas on this page")
            if args.scroll:
                page.evaluate("y => window.scrollTo(0, innerHeight * y)", args.scroll)
            wait = args.wait if args.wait is not None else (2.5 if args.motion else 0.5)
            time.sleep(wait)
            page.screenshot(path=args.output)
            browser.close()
    finally:
        httpd.shutdown()
    print(f"saved {args.output} ({w}x{h})")
    # A page without its own favicon link makes the browser ask for /favicon.ico.
    favicon = [t for t, u in errors if t.startswith("Failed to load resource") and u.endswith("/favicon.ico")]
    errors = [e for e in errors if not (e[0].startswith("Failed to load resource") and e[1].endswith("/favicon.ico"))]
    if favicon:
        print(f"ignored {len(favicon)} missing /favicon.ico (the page has no favicon link)")
    if errors:
        print(f"{len(errors)} console error(s)", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
