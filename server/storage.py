"""Where the server keeps what accounts upload: folders under DATA_DIR, and one SQLite database with a table for
each kind of upload."""
import sqlite3
from contextlib import closing
from pathlib import Path

from flask import Flask, current_app, jsonify, send_from_directory

DATABASE = "toolkit.db"
SCHEMAS = (
    """CREATE TABLE IF NOT EXISTS sets (
        id TEXT PRIMARY KEY, account TEXT NOT NULL, label TEXT NOT NULL, thumbnail TEXT, created REAL NOT NULL)""",
    """CREATE TABLE IF NOT EXISTS sheets (
        account TEXT PRIMARY KEY, id TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL,
        field_values TEXT NOT NULL, updated REAL NOT NULL)""",
)
YEAR = 365 * 24 * 60 * 60


class Refused(ValueError):
    """Why an upload was turned down, in words for the player."""


def folder(name: str) -> Path:
    path = Path(current_app.config["DATA_DIR"]) / name
    path.mkdir(parents=True, exist_ok=True)
    return path


def stored_file(kind: str, file_id: str, extension: str) -> Path:
    """Where the upload with this id is kept. `kind` names its folder under DATA_DIR."""
    return folder(kind) / f"{file_id}.{extension}"


def send_stored(kind: str, file_id: str, extension: str, **options):
    """A kept upload as a response. `options` go to Flask's send_from_directory."""
    path = stored_file(kind, file_id, extension)
    return send_from_directory(path.parent, path.name, **options)


def connect(data_dir: str) -> sqlite3.Connection:
    return sqlite3.connect(Path(data_dir) / DATABASE)


def create_tables(app: Flask) -> None:
    Path(app.config["DATA_DIR"]).mkdir(parents=True, exist_ok=True)
    with closing(connect(app.config["DATA_DIR"])) as db, db:
        for schema in SCHEMAS:
            db.execute(schema)


def query(sql: str, params: tuple = (), one: bool = False):
    with closing(connect(current_app.config["DATA_DIR"])) as db, db:
        db.row_factory = sqlite3.Row
        rows = db.execute(sql, params).fetchall()
    return (rows[0] if rows else None) if one else rows


def refused(error):
    return jsonify(error=str(error)), 400


def add_error_handlers(app: Flask) -> None:
    app.register_error_handler(Refused, refused)

    @app.errorhandler(413)
    def too_big(_):
        return jsonify(error="That upload is too big."), 413
