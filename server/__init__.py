"""The toolkit's server: it serves the built site, and adds portfolio login, each account's own dice sets and its
character sheet."""
import os
from pathlib import Path

from flask import Flask, send_from_directory

from server import dice, login, sheet, storage

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
COVERAGE = ROOT / "coverage"


def create_app(config: dict | None = None) -> Flask:
    app = Flask(__name__, static_folder=None)
    app.config.update(
        DATA_DIR=os.environ.get("DATA_DIR", "data"),
        MAX_CONTENT_LENGTH=max(dice.MAX_REQUEST, sheet.MAX_REQUEST),
        PORTFOLIO_LOGIN=login.available(),
    )
    if config:
        app.config.update(config)
    storage.create_tables(app)
    storage.add_error_handlers(app)
    login.add_routes(app)
    dice.add_routes(app)
    sheet.add_routes(app)
    add_site(app)
    return app


def add_site(app: Flask) -> None:
    """The built site from dist/, and the coverage reports."""
    @app.get("/")
    def home():
        response = send_from_directory(DIST, "index.html")
        response.headers["Cache-Control"] = "no-cache"
        return response

    @app.get("/assets/<path:filename>")
    def assets(filename):
        return send_from_directory(DIST / "assets", filename, max_age=storage.YEAR)

    @app.get("/<path:filename>")
    def public(filename):
        return send_from_directory(DIST, filename)

    @app.get("/coverage/", defaults={"path": ""}, strict_slashes=True)
    @app.get("/coverage/<path:path>")
    def coverage(path):
        if not path or path.endswith("/"):
            path += "index.html"
        return send_from_directory(COVERAGE, path)
