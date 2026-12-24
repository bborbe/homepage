#!/usr/bin/env python3
"""Serve site/ on this machine the way the real web server does.

    tools/serve.py              # http://127.0.0.1:8000
    tools/serve.py --port 4711

Compared with `python3 -m http.server` this adds what the page depends on in production:
/impressum is answered with impressum.html, unknown paths get 404.html, and every answer
carries the same security headers, so a violation of the Content-Security-Policy shows up
here and not after a deployment. Browsers keep files but ask before using them again
(ETag, 304). The tests and the screenshot tool use the same code.
"""
import argparse
import email.utils
import http.server
import threading
from pathlib import Path
from urllib.parse import unquote, urlsplit

SITE = Path(__file__).resolve().parent.parent / "site"

# Same values as in production. Strict-Transport-Security is missing on purpose: this is plain HTTP.
HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Content-Security-Policy": "; ".join([
        "default-src 'none'",
        "script-src 'self'",
        "style-src 'self'",
        "font-src 'self'",
        "img-src 'self' data:",
        "connect-src 'self'",  # the Impressum fetches the homepage behind it
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
    ]),
    "Cache-Control": "no-cache",
}

TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".jpg": "image/jpeg",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
}


def resolve(url):
    """The file in site/ that answers this URL path, or None for a 404.

    Like nginx with `try_files $uri $uri.html $uri/ =404`; hidden files stay hidden, except /.well-known.
    """
    path = unquote(urlsplit(url).path)
    parts = [part for part in path.split("/") if part]
    if "\0" in path or ".." in parts or any(part[0] == "." and part != ".well-known" for part in parts):
        return None
    file = SITE.joinpath(*parts)
    candidates = [file / "index.html"] if path.endswith("/") else [file, file.with_name(file.name + ".html")]
    return next((c for c in candidates if c.is_file()), None)


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self):
        file = resolve(self.path)
        status = 200 if file else 404
        file = file or SITE / "404.html"
        body, info = file.read_bytes(), file.stat()
        etag = f'"{info.st_mtime_ns:x}-{info.st_size:x}"'
        if status == 200 and etag in self.headers.get("If-None-Match", ""):
            status, body = 304, b""
        self.send_response(status)
        if status != 304:
            self.send_header("Content-Type", TYPES.get(file.suffix, "application/octet-stream"))
            self.send_header("Content-Length", str(len(body)))
        if status != 404:
            self.send_header("ETag", etag)
            self.send_header("Last-Modified", email.utils.formatdate(info.st_mtime, usegmt=True))
        for name, value in HEADERS.items():
            self.send_header(name, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    do_HEAD = do_GET

    def log_message(self, *args):
        pass


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        pass  # a browser that closes a connection early is not worth a stack trace


def start(port=0):
    """Serve in the background, by default on a free port. Returns the server and its address."""
    server = Server(("127.0.0.1", port), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{server.server_address[1]}"


def main():
    parser = argparse.ArgumentParser(description="Serve site/ like the real web server does.")
    parser.add_argument("--port", type=int, default=8000)
    try:
        server = Server(("127.0.0.1", parser.parse_args().port), Handler)
    except OSError as error:
        raise SystemExit(f"Cannot listen on that port: {error.strerror}. Try PORT=8001 make run")
    print(f"http://127.0.0.1:{server.server_address[1]}  (Ctrl-C stops it)", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
