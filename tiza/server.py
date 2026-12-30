"""Local HTTP server: serves the interface and stores the boards.

It only listens on 127.0.0.1 and has no passwords. To keep web pages open in the user's
browser from reading or changing boards, it also checks the Host and Origin headers.
"""

from __future__ import annotations

import errno
import json
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

from .storage import BoardStore, Conflict, Invalid, NotFound, image_type
from .tablet import BUTTON_ACTIONS, DEFAULT_BUTTONS, ROTATIONS, Tablet, TabletError
from .updates import LocalChanges, Offline, Updater

WEB_ROOT = Path(__file__).resolve().parent / "web"
CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
}
MAX_BODY = 200 * 1024 * 1024
CONTENT_SECURITY_POLICY = (
    "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; "
    "object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
)


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "Tiza"
    store: BoardStore
    # Only with the desktop window: it can restart itself, and it is on the same computer.
    updater: Updater | None
    tablet: Tablet | None
    recording: Path | None  # where the page writes how the pen moves, to study it

    def log_message(self, *args):
        pass

    # ------------------------------------------------------------------ helpers
    def _send(
        self, status: int, body: bytes = b"", content_type="application/json", cache="no-store"
    ):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", CONTENT_SECURITY_POLICY)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, value, status: int = 200) -> None:
        self._send(status, json.dumps(value, ensure_ascii=False).encode())

    def _error(self, status: int, reason: str) -> None:
        self.close_connection = True  # part of the body may be left unread
        self._json({"error": reason}, status)

    def _body(self) -> bytes:
        length = int(self.headers.get("Content-Length") or 0)
        if not 0 <= length <= MAX_BODY:
            raise Invalid("size")
        return self.rfile.read(length)

    def _json_body(self) -> dict:
        try:
            value = json.loads(self._body() or b"{}")
        except ValueError as e:
            raise Invalid("json") from e
        if not isinstance(value, dict):
            raise Invalid("json")
        return value

    def _allowed(self) -> bool:
        port = self.server.server_address[1]
        hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        if self.headers.get("Host") not in hosts:
            return False
        origin = self.headers.get("Origin")
        if origin is None:
            # Browsers send Origin with every request that writes.
            return self.headers.get("Sec-Fetch-Site") in (None, "same-origin", "none")
        return origin in {f"http://{host}" for host in hosts}

    # ------------------------------------------------------------------ routing
    def _dispatch(self) -> None:
        if not self._allowed():
            return self._error(403, "origin not allowed")
        path = unquote(urlsplit(self.path).path)
        method = "GET" if self.command == "HEAD" else self.command
        try:
            for route_method, pattern, action in ROUTES:
                if route_method == method and (match := re.fullmatch(pattern, path)):
                    return action(self, *match.groups())
            if method == "GET":
                return self._static(path)
            self._error(404, "not found")
        except NotFound:
            self._error(404, "not found")
        except Conflict:
            self._error(409, "conflict")
        except Invalid as e:
            self._error(400, f"invalid {e}")
        except LocalChanges:
            self._error(409, "local changes")
        except Offline:
            self._error(502, "offline")
        except TabletError as e:
            self._error(503, str(e))
        except (BrokenPipeError, ConnectionResetError):
            pass
        except OSError as e:
            self._error(507 if e.errno == errno.ENOSPC else 500, e.strerror or "disk error")

    do_GET = do_HEAD = do_POST = do_PUT = do_PATCH = do_DELETE = _dispatch

    def _static(self, path: str) -> None:
        file = (WEB_ROOT / ("index.html" if path == "/" else path.lstrip("/"))).resolve()
        inside = file.is_relative_to(WEB_ROOT)
        if not inside or not file.is_file() or file.suffix not in CONTENT_TYPES:
            raise NotFound(path)
        self._send(200, file.read_bytes(), CONTENT_TYPES[file.suffix], "no-cache")

    # ------------------------------------------------------------------ actions
    def _list(self):
        self._json(self.store.list())

    def _create(self):
        body = self._json_body()
        self._json(
            self.store.create(body.get("name"), body.get("folder"), body.get("content")), 201
        )

    def _read(self, board_id):
        self._json(self.store.read(board_id))

    def _save(self, board_id):
        body = self._json_body()
        change = (body.get(key) for key in ("rev", "ops", "props", "token"))
        self._json(self.store.save(board_id, *change))

    def _update(self, board_id):
        self._json(self.store.update(board_id, self._json_body()))

    def _delete(self, board_id):
        self.store.delete(board_id)
        self._json({"ok": True})

    def _duplicate(self, board_id):
        self._json(self.store.duplicate(board_id, self._json_body().get("name")), 201)

    def _thumbnail(self, board_id):
        data = self.store.thumbnail_path(board_id).read_bytes()
        content_type = CONTENT_TYPES["." + (image_type(data) or "webp")]
        self._send(200, data, content_type, "private, max-age=31536000")

    def _save_thumbnail(self, board_id):
        self.store.save_thumbnail(board_id, self._body())
        self._json({"ok": True})

    def _list_trash(self):
        self._json(self.store.list(trash=True))

    def _restore(self, board_id):
        self._json(self.store.restore(board_id))

    def _purge(self, board_id):
        self._json({"pictures": self.store.purge(board_id)})

    def _empty_trash(self):
        self._json({"pictures": self.store.empty_trash()})

    def _list_folders(self):
        self._json(self.store.folders())

    def _create_folder(self):
        self._json({"name": self.store.create_folder(self._json_body().get("name"))}, 201)

    def _rename_folder(self, name):
        self._json({"name": self.store.rename_folder(name, self._json_body().get("name"))})

    def _delete_folder(self, name):
        self.store.delete_folder(name)
        self._json({"ok": True})

    def _asset(self, name):
        file = self.store.asset_path(name)
        cache = "private, max-age=31536000, immutable"
        self._send(200, file.read_bytes(), CONTENT_TYPES[file.suffix], cache)

    def _save_asset(self):
        self._json({"id": self.store.save_asset(self._body())}, 201)

    def _settings(self):
        self._json(self.store.settings())

    def _save_settings(self):
        self.store.save_settings(self._json_body())
        self._json({"ok": True})

    def _check_update(self):
        nothing = {"supported": False, "available": False}
        self._json(self.updater.check() if self.updater else nothing)

    def _apply_update(self):
        if not self.updater:
            raise NotFound("update")
        self.updater.apply()
        self._json({"ok": True})

    def _tablet(self):
        self._json(self.tablet.state() if self.tablet else {"supported": False})

    def _start_tablet(self):
        body = self._json_body()
        rotation, buttons = body.get("rotation"), body.get("buttons", list(DEFAULT_BUTTONS))
        if not self.tablet:
            raise NotFound("tablet")
        if rotation not in ROTATIONS:
            raise Invalid("rotation")
        known = isinstance(buttons, list) and all(
            isinstance(action, str) and action in BUTTON_ACTIONS for action in buttons
        )
        if not known or len(buttons) != len(DEFAULT_BUTTONS):
            raise Invalid("buttons")
        self.tablet.start(rotation, buttons)
        self._tablet()

    def _stop_tablet(self):
        if not self.tablet:
            raise NotFound("tablet")
        self.tablet.stop()
        self._tablet()

    def _record(self):
        if not self.recording:
            raise NotFound("recording")
        line = json.dumps(self._json_body())
        with self.recording.open("a", encoding="utf-8") as file:
            file.write(line + "\n")
        self._json({"ok": True})


_BOARD = r"/api/boards/([a-z0-9]+)"
ROUTES = [
    ("GET", "/api/boards", Handler._list),
    ("POST", "/api/boards", Handler._create),
    ("GET", _BOARD, Handler._read),
    ("PUT", _BOARD, Handler._save),
    ("PATCH", _BOARD, Handler._update),
    ("DELETE", _BOARD, Handler._delete),
    ("POST", _BOARD + "/duplicate", Handler._duplicate),
    ("GET", _BOARD + "/thumbnail", Handler._thumbnail),
    ("PUT", _BOARD + "/thumbnail", Handler._save_thumbnail),
    ("GET", "/api/folders", Handler._list_folders),
    ("POST", "/api/folders", Handler._create_folder),
    ("PATCH", "/api/folders/(.+)", Handler._rename_folder),
    ("DELETE", "/api/folders/(.+)", Handler._delete_folder),
    ("GET", "/api/trash", Handler._list_trash),
    ("DELETE", "/api/trash", Handler._empty_trash),
    ("DELETE", "/api/trash/([a-z0-9]+)", Handler._purge),
    ("POST", "/api/trash/([a-z0-9]+)/restore", Handler._restore),
    ("POST", "/api/assets", Handler._save_asset),
    ("GET", "/assets/([^/]+)", Handler._asset),
    ("GET", "/api/settings", Handler._settings),
    ("PUT", "/api/settings", Handler._save_settings),
    ("GET", "/api/update", Handler._check_update),
    ("POST", "/api/update", Handler._apply_update),
    ("GET", "/api/tablet", Handler._tablet),
    ("POST", "/api/tablet", Handler._start_tablet),
    ("DELETE", "/api/tablet", Handler._stop_tablet),
    ("POST", "/api/recording", Handler._record),
]


class Server(ThreadingHTTPServer):
    daemon_threads = True


def create_server(
    root: str | Path,
    port: int,
    updater: Updater | None = None,
    tablet: Tablet | None = None,
    recording: Path | None = None,
) -> Server:
    attributes = {
        "store": BoardStore(root),
        "updater": updater,
        "tablet": tablet,
        "recording": recording,
    }
    handler = type("BoundHandler", (Handler,), attributes)
    return Server(("127.0.0.1", port), handler)
