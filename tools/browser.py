"""What the browser test and the screenshot tool share: start Chromium, wait for the planet."""
import os
import time

SOFTWARE = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
GPU = ["--enable-gpu", "--ignore-gpu-blocklist"]

RENDERER = """() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return 'no WebGL';
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return name;
}"""


def launch(playwright, software=False):
    """Chromium on the GPU if there is one, else with software rendering: (browser, renderer, is it software)."""
    software = software or bool(os.environ.get("SOFTWARE"))
    for args in [SOFTWARE] if software else [GPU, SOFTWARE]:
        # channel "chromium" is the real browser without a window; the default headless shell never uses the GPU
        browser = playwright.chromium.launch(channel="chromium", args=args)
        page = browser.new_page()
        renderer = page.evaluate(RENDERER)
        page.close()
        slow = any(word in renderer.lower() for word in ("no webgl", "swiftshader", "llvmpipe", "basic render"))
        if not slow or args is SOFTWARE:
            return browser, renderer, slow
        browser.close()


def until(page, script, what, seconds):
    """Ask the page again and again until the script returns something true, and return that.

    Playwright's own wait_for_function needs eval in the page, which the Content-Security-Policy forbids.
    """
    end = time.monotonic() + seconds
    while True:
        value = page.evaluate(script)
        if value:
            return value
        if time.monotonic() > end:
            raise AssertionError(f"waited {seconds} s for: {what}")
        page.wait_for_timeout(50)


def planet(page, seconds):
    """Wait for the first drawn frame of the planet."""
    until(page, "document.documentElement.classList.contains('live')", "the planet to be drawn", seconds)
