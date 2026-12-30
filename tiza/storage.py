"""Stores boards as plain files.

~/Tiza/
    boards/<id>/meta.json        name, folder, dates, revision
    boards/<id>/board.json       contents
    boards/<id>/journal.jsonl    changes made after board.json was written
    boards/<id>/thumbnail.webp
    boards/<id>/backups/         earlier versions (at most one per hour, gzipped)
    assets/<sha256>.png          pasted pictures; identical ones are stored once
    trash/<id>/                  deleted boards
    folders.json                 names of the folders, so that empty ones are kept
    settings.json
"""

from __future__ import annotations

import gzip
import hashlib
import json
import os
import re
import secrets
import shutil
import threading
import time
import zlib
from pathlib import Path

BOARD_ID = re.compile(r"^[a-z0-9]{12}$")
ASSET_NAME = re.compile(r"^[0-9a-f]{64}\.(png|jpg|webp|gif)$")
ASSET_IN_TEXT = re.compile(rb"[0-9a-f]{64}\.(?:png|jpg|webp|gif)")
ID_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789"  # no look-alike characters

BACKUP_INTERVAL = 3600  # seconds
MAX_BACKUPS = 20
UNREADABLE = (OSError, EOFError, zlib.error)
MAX_JOURNAL_SIZE = 4 * 1024 * 1024  # beyond this size it is folded into board.json


class NotFound(Exception):
    pass


class Conflict(Exception):
    """The board was saved from somewhere else after being opened here."""


class Invalid(Exception):
    pass


def image_type(data: bytes) -> str | None:
    """File extension according to the contents. SVG is rejected: it can carry scripts."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    return None


def write_atomic(path: Path, data: bytes) -> None:
    """After a power cut the file holds either the old version or the new one, never half."""
    tmp = path.with_name(f".{path.name}.{secrets.token_hex(4)}.tmp")
    try:
        with open(tmp, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def to_json(value) -> bytes:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


def apply_ops(items: list, ops: list) -> list:
    """Apply a diff: ["=", n] keeps n items, ["-", n] drops n, ["+", [...]] inserts."""
    result, i = [], 0
    for op, value in ops:
        if op == "+" and isinstance(value, list):
            result += value
        elif op in ("=", "-") and type(value) is int and 0 <= value <= len(items) - i:
            if op == "=":
                result += items[i : i + value]
            i += value
        else:
            raise Invalid("ops")
    if i != len(items):
        raise Invalid("incomplete ops")
    return result


def clean_text(value, default: str) -> str:
    value = " ".join(value.split())[:120] if isinstance(value, str) else ""
    return value or default


class BoardStore:
    def __init__(self, root: str | Path):
        self.root = Path(root).expanduser()
        self.boards = self.root / "boards"
        self.assets = self.root / "assets"
        self.trash = self.root / "trash"
        for directory in (self.boards, self.assets, self.trash):
            directory.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._open: dict[str, dict] = {}  # id -> {"count": items, "token": last save}

    def _dir(self, board_id: str, base: Path | None = None) -> Path:
        directory = (base or self.boards) / board_id
        if not BOARD_ID.match(board_id) or not (directory / "meta.json").is_file():
            raise NotFound(board_id)
        return directory

    @staticmethod
    def _meta(directory: Path) -> dict:
        return json.loads((directory / "meta.json").read_text("utf-8"))

    # ------------------------------------------------------------------ boards
    def list(self, trash: bool = False) -> list[dict]:
        boards = []
        for directory in (self.trash if trash else self.boards).iterdir():
            try:
                meta = self._meta(directory)
            except (OSError, ValueError):
                continue  # a stray or damaged folder must not hide the others
            thumbnail = directory / "thumbnail.webp"
            meta["thumbnail"] = int(thumbnail.stat().st_mtime * 1000) if thumbnail.is_file() else 0
            boards.append(meta)
        return sorted(boards, key=lambda m: m["modified"], reverse=True)

    def create(self, name=None, folder=None, content: dict | None = None) -> dict:
        if content is None:
            content = {"version": 1, "items": []}
        if not isinstance(content, dict) or not isinstance(content.get("items"), list):
            raise Invalid("content")
        with self._lock:
            board_id = "".join(secrets.choice(ID_ALPHABET) for _ in range(12))
            directory = self.boards / board_id
            directory.mkdir()
            now = int(time.time() * 1000)
            meta = {
                "id": board_id,
                "name": clean_text(name, "Untitled"),
                "folder": clean_text(folder, ""),
                "created": now,
                "modified": now,
                "rev": 1,
            }
            write_atomic(directory / "board.json", to_json({**content, "rev": 1}))
            write_atomic(directory / "meta.json", to_json(meta))
            return meta

    def read(self, board_id: str) -> dict:
        with self._lock:
            content = self._compact(board_id)
            return {**self._meta(self._dir(board_id)), "content": content}

    def _compact(self, board_id: str) -> dict:
        """Fold the journal into board.json and return the up-to-date contents."""
        directory = self._dir(board_id)
        journal = directory / "journal.jsonl"
        content = json.loads((directory / "board.json").read_text("utf-8"))
        rev = content.pop("rev")
        meta = self._meta(directory)
        changed = False
        for line in journal.read_bytes().splitlines() if journal.is_file() else []:
            try:
                change = json.loads(line)
            except ValueError:
                break  # last line cut short by a power failure
            if change["rev"] <= rev:
                continue  # already folded: the power went out before the journal was removed
            items = apply_ops(content["items"], change["ops"])
            content = {**content, **change["props"], "items": items}
            rev, changed = change["rev"], True
        if changed:
            self._backup(directory)
            write_atomic(directory / "board.json", to_json({**content, "rev": rev}))
        journal.unlink(missing_ok=True)
        if meta["rev"] != rev:
            meta["rev"] = rev
            write_atomic(directory / "meta.json", to_json(meta))
        token = self._open.get(board_id, {}).get("token")
        self._open[board_id] = {"count": len(content["items"]), "token": token}
        return content

    def save(self, board_id: str, rev, ops, props, token) -> dict:
        """Append a change to the journal.

        ``token`` identifies the request, so a retry is never applied twice.
        """
        valid = isinstance(ops, list) and isinstance(props, dict)
        if not valid or "items" in props or "rev" in props:
            raise Invalid("change")
        with self._lock:
            directory = self._dir(board_id)
            if board_id not in self._open:
                self._compact(board_id)
            state = self._open[board_id]
            meta = self._meta(directory)
            if token and token == state["token"]:
                return meta
            if rev != meta["rev"]:
                raise Conflict(board_id)
            try:
                count = len(apply_ops(range(state["count"]), ops))
            except (TypeError, ValueError) as e:
                raise Invalid("ops") from e
            meta["rev"] += 1
            meta["modified"] = int(time.time() * 1000)
            self._append(directory, {"rev": meta["rev"], "ops": ops, "props": props}, meta)
            self._open[board_id] = {"count": count, "token": token}
            if (directory / "journal.jsonl").stat().st_size > MAX_JOURNAL_SIZE:
                self._compact(board_id)
            return meta

    @staticmethod
    def _append(directory: Path, change: dict, meta: dict) -> None:
        journal = directory / "journal.jsonl"
        size = journal.stat().st_size if journal.is_file() else 0
        try:
            with open(journal, "ab") as f:
                f.write(to_json(change) + b"\n")
                f.flush()
                os.fsync(f.fileno())
            write_atomic(directory / "meta.json", to_json(meta))
        except OSError:
            if journal.is_file():
                os.truncate(journal, size)
            raise

    @staticmethod
    def _backup(directory: Path) -> None:
        backups = directory / "backups"
        backups.mkdir(exist_ok=True)
        previous = sorted(backups.glob("*.json.gz"))
        if previous and time.time() - int(previous[-1].name.split(".")[0]) < BACKUP_INTERVAL:
            return
        data = gzip.compress((directory / "board.json").read_bytes(), 3)
        write_atomic(backups / f"{int(time.time())}.json.gz", data)
        for old in previous[: max(0, len(previous) + 1 - MAX_BACKUPS)]:
            old.unlink()

    def update(self, board_id: str, changes: dict) -> dict:
        with self._lock:
            directory = self._dir(board_id)
            meta = self._meta(directory)
            if "name" in changes:
                meta["name"] = clean_text(changes["name"], "Untitled")
            if "folder" in changes:
                meta["folder"] = clean_text(changes["folder"], "")
            write_atomic(directory / "meta.json", to_json(meta))
            return meta

    def duplicate(self, board_id: str, name=None) -> dict:
        with self._lock:
            original = self.read(board_id)
            name = clean_text(name, f"{original['name']} (copy)")
            meta = self.create(name, original["folder"], original["content"])
            thumbnail = self.boards / board_id / "thumbnail.webp"
            if thumbnail.is_file():
                shutil.copyfile(thumbnail, self.boards / meta["id"] / "thumbnail.webp")
            return meta

    def delete(self, board_id: str) -> None:
        with self._lock:
            os.replace(self._dir(board_id), self.trash / board_id)
            self._open.pop(board_id, None)

    def restore(self, board_id: str) -> dict:
        with self._lock:
            os.replace(self._dir(board_id, self.trash), self.boards / board_id)
            return self._meta(self.boards / board_id)

    def purge(self, board_id: str) -> list[str]:
        """Delete a board of the trash forever. Returns the pictures that were deleted with it."""
        with self._lock:
            return self._purge([self._dir(board_id, self.trash)])

    def empty_trash(self) -> list[str]:
        with self._lock:
            return self._purge([d for d in self.trash.iterdir() if BOARD_ID.match(d.name)])

    def _purge(self, directories: list[Path]) -> list[str]:
        try:
            pictures = set().union(*map(self._pictures_in, directories))
        except UNREADABLE:
            pictures = set()
        for directory in directories:
            # Without it the board no longer exists, even if the power goes out halfway.
            (directory / "meta.json").unlink(missing_ok=True)
            shutil.rmtree(directory)
        try:
            for directory in (*self.boards.iterdir(), *self.trash.iterdir()):
                if not pictures:
                    break
                pictures -= self._pictures_in(directory)
        except UNREADABLE:
            return []  # it could be using them
        for name in pictures:
            (self.assets / name).unlink(missing_ok=True)
        return sorted(pictures)

    @staticmethod
    def _pictures_in(directory: Path) -> set[str]:
        """Every picture that a board uses or has used, earlier versions included."""
        names = set()
        for path in directory.rglob("*.json*"):
            data = path.read_bytes()
            if path.suffix == ".gz":
                data = gzip.decompress(data)
            names.update(name.decode() for name in ASSET_IN_TEXT.findall(data))
        return names

    # ------------------------------------------------------------------ folders
    def folders(self) -> list[str]:
        """Folders in the order they were created, including those that have no boards."""
        with self._lock:
            try:
                names = json.loads((self.root / "folders.json").read_text("utf-8"))
            except (OSError, ValueError):
                names = []
            used = sorted({meta["folder"] for meta in self.list() if meta["folder"]})
            return list(dict.fromkeys([*names, *used]))

    def _save_folders(self, names: list[str]) -> None:
        write_atomic(self.root / "folders.json", to_json(names))

    def create_folder(self, name) -> str:
        name = clean_text(name, "")
        if not name:
            raise Invalid("name")
        with self._lock:
            names = self.folders()
            if name in names:
                raise Conflict(name)
            self._save_folders([*names, name])
            return name

    def rename_folder(self, name: str, new_name) -> str:
        new_name = clean_text(new_name, "")
        if not new_name:
            raise Invalid("name")
        with self._lock:
            names = self.folders()
            if name not in names:
                raise NotFound(name)
            if new_name == name:
                return name
            if new_name in names:
                raise Conflict(new_name)
            self._save_folders([new_name if n == name else n for n in names])
            self._move_boards(name, new_name)
            return new_name

    def delete_folder(self, name: str) -> None:
        """Delete a folder. Its boards are kept, outside any folder."""
        with self._lock:
            names = self.folders()
            if name not in names:
                raise NotFound(name)
            self._save_folders([n for n in names if n != name])
            self._move_boards(name, "")

    def _move_boards(self, folder: str, new_folder: str) -> None:
        for base, trash in ((self.boards, False), (self.trash, True)):
            for meta in self.list(trash=trash):
                if meta.pop("folder") == folder:
                    del meta["thumbnail"]  # not stored, see list()
                    path = base / meta["id"] / "meta.json"
                    write_atomic(path, to_json({**meta, "folder": new_folder}))

    # ------------------------------------------------------------------ pictures
    def save_asset(self, data: bytes) -> str:
        extension = image_type(data)
        if extension is None:
            raise Invalid("image")
        name = f"{hashlib.sha256(data).hexdigest()}.{extension}"
        path = self.assets / name
        if not path.exists():
            write_atomic(path, data)
        return name

    def asset_path(self, name: str) -> Path:
        path = self.assets / name
        if not ASSET_NAME.match(name) or not path.is_file():
            raise NotFound(name)
        return path

    def save_thumbnail(self, board_id: str, data: bytes) -> None:
        if image_type(data) is None:
            raise Invalid("thumbnail")
        with self._lock:
            write_atomic(self._dir(board_id) / "thumbnail.webp", data)

    def thumbnail_path(self, board_id: str) -> Path:
        for base in (self.boards, self.trash):
            path = base / board_id / "thumbnail.webp"
            if BOARD_ID.match(board_id) and path.is_file():
                return path
        raise NotFound(board_id)

    # ------------------------------------------------------------------ settings
    def settings(self) -> dict:
        try:
            return json.loads((self.root / "settings.json").read_text("utf-8"))
        except (OSError, ValueError):
            return {}

    def save_settings(self, settings) -> None:
        if not isinstance(settings, dict):
            raise Invalid("settings")
        write_atomic(self.root / "settings.json", to_json(settings))
