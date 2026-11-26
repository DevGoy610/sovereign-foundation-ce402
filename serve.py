"""Tiny local web server for the CE 402 Group 7 platform.

    python serve.py            ->  http://localhost:8080   (opens your browser)
    python serve.py 9000       ->  custom port

Why not just `python -m http.server`?  ES modules need a real HTTP server (file:// is blocked by the
browser) and a correct JavaScript MIME type (some Windows registries map .js to text/plain). This script
forces the MIME type and disables caching so edits show up on a normal refresh.
"""
import http.server
import mimetypes
import socketserver
import sys
import threading
import webbrowser

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("application/javascript", ".mjs")
mimetypes.add_type("text/css", ".css")

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
OPEN_BROWSER = "--no-open" not in sys.argv
PORT = int(ARGS[0]) if ARGS else 8080


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, max-age=0")
        super().end_headers()

    def log_message(self, fmt, *args):          # keep the console quiet
        pass


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == "__main__":
    with Server(("127.0.0.1", PORT), Handler) as httpd:
        url = f"http://localhost:{PORT}/index.html"
        print(f"CE 402 platform running at {url}   (Ctrl+C to stop)")
        if OPEN_BROWSER:
            threading.Timer(0.6, lambda: webbrowser.open(url)).start()
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nstopped")
