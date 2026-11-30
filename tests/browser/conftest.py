from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

import pytest


ROOT = Path(__file__).resolve().parents[2]


class QuietHandler(SimpleHTTPRequestHandler):

    def log_message(self, format, *args):
        pass


@pytest.fixture(scope="session")
def site_url():
    handler = partial(
        QuietHandler,
        directory=str(ROOT),
    )

    server = ThreadingHTTPServer(
        ("127.0.0.1", 0),
        handler,
    )

    thread = Thread(
        target=server.serve_forever,
        daemon=True,
    )

    thread.start()

    host, port = server.server_address

    try:
        yield f"http://{host}:{port}"
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)


@pytest.fixture
def assistant_page(page, site_url):
    # Prevent unexpected external network requests.
    page.route(
        "**/*",
        lambda route: (
            route.continue_()
            if route.request.url.startswith(site_url + "/")
            else route.abort()
        ),
    )

    # Fail closed unless an individual test supplies a response.
    page.route(
        "**/api/ask-dorsalaq-public",
        lambda route: route.fulfill(
            status=503,
            json={"error": "public_ai_disabled"},
        ),
    )

    page.goto(f"{site_url}/assistant.html")

    return page
