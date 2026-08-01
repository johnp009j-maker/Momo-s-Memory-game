"""
Tiny static file server for hosting the card-match game on Railway.

Railway assigns a port dynamically via the PORT environment variable, so
this wraps Python's built-in http.server to respect that instead of using
a hardcoded port like `python -m http.server 8000` would.
"""

import http.server
import os
import socketserver

PORT = int(os.environ.get("PORT", 8000))
DIRECTORY = "."  # index.html, game.js, style.css, images/, audio/ all live at project root


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIRECTORY, **kwargs)


if __name__ == "__main__":
    with socketserver.TCPServer(("0.0.0.0", PORT), Handler) as httpd:
        print(f"Serving {DIRECTORY}/ on port {PORT}")
        httpd.serve_forever()
