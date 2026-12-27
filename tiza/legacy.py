"""Imports boards from version 0.1, which used Spanish names for its files and fields.

The old folder is only read, never changed, so 0.1 can still open it.
"""

from __future__ import annotations

import json
import os
import shutil
import tempfile
from pathlib import Path

from .storage import apply_ops, to_json, write_atomic

META = {"nombre": "name", "carpeta": "folder", "creada": "created", "modificada": "modified"}
PAPER = {"cuadros": "grid", "puntos": "dots", "rayas": "lines", "liso": "blank"}
PAGES = {"": "", "v": "portrait", "h": "landscape"}
TYPES = {"trazo": "stroke", "imagen": "image", "texto": "text"}
FIELDS = {
    "stroke": {"c": "color", "w": "width", "p": "points", "hl": "highlighter", "recto": "straight"},
    "image": {"a": "asset", "g": "angle", "rec": "crop", "ex": "flipX", "ey": "flipY"},
    "text": {"txt": "text", "c": "color", "s": "size", "g": "angle"},
}


def convert_item(item: dict) -> dict:
    kind = TYPES[item["t"]]
    names = {**FIELDS[kind], "bloq": "locked"}
    return {"type": kind, **{names.get(k, k): v for k, v in item.items() if k != "t"}}


def convert_board(source: Path, target: Path) -> None:
    content = json.loads((source / "tablero.json").read_text("utf-8"))
    meta = json.loads((source / "meta.json").read_text("utf-8"))
    rev = content.get("rev", 0)
    journal = source / "cambios.jsonl"
    for line in journal.read_bytes().splitlines() if journal.is_file() else []:
        try:
            change = json.loads(line)
        except ValueError:
            break
        if change["rev"] > rev:
            items = apply_ops(content["items"], change["ops"])
            content = {**content, **change["resto"], "items": items}
            rev = change["rev"]
    target.mkdir(parents=True)
    board = {
        "version": 1,
        "background": PAPER.get(content.get("fondo"), "grid"),
        "pages": PAGES.get(content.get("hojas"), ""),
        "items": [convert_item(i) for i in content["items"]],
        "rev": rev,
    }
    write_atomic(target / "board.json", to_json(board))
    new_meta = {META.get(k, k): v for k, v in meta.items()}
    write_atomic(target / "meta.json", to_json({**new_meta, "rev": rev}))
    if (source / "miniatura.webp").is_file():
        shutil.copyfile(source / "miniatura.webp", target / "thumbnail.webp")


def convert_settings(old: dict) -> dict:
    pens = []
    for pen in old.get("lapices") or []:
        new = {"color": pen["c"], "width": pen["w"]}
        if pen.get("hl"):
            new["highlighter"] = 1
        pens.append(new)
    settings = {"language": "es", "theme": "dark" if old.get("tema") == "oscuro" else "light"}
    if pens:
        settings |= {"pens": pens, "pen": min(old.get("lapiz", 0), len(pens) - 1)}
    if "radioGoma" in old:
        settings["eraserRadius"] = old["radioGoma"]
    return settings


def migrate(old_root: Path, new_root: Path) -> int:
    """Copy every board from ``old_root``. Does nothing if ``new_root`` already exists."""
    if new_root.exists() or not (old_root / "tableros").is_dir():
        return 0
    # Build it aside and rename it at the end: an interrupted copy starts over next time.
    work = Path(tempfile.mkdtemp(prefix=".tiza-import-", dir=new_root.parent))
    try:
        count = 0
        for old_name, new_name in (("tableros", "boards"), ("papelera", "trash")):
            for source in (old_root / old_name).glob("*/meta.json"):
                target = work / new_name / source.parent.name
                try:
                    convert_board(source.parent, target)
                    count += 1
                except (OSError, ValueError, KeyError, TypeError) as e:
                    shutil.rmtree(target, ignore_errors=True)
                    print(f"Could not import {source.parent}: {e!r}")
        if (old_root / "imagenes").is_dir():
            shutil.copytree(old_root / "imagenes", work / "assets")
        try:
            settings = json.loads((old_root / "ajustes.json").read_text("utf-8"))
            write_atomic(work / "settings.json", to_json(convert_settings(settings)))
        except (OSError, ValueError, KeyError, TypeError):
            write_atomic(work / "settings.json", to_json({"language": "es"}))
        os.chmod(work, 0o755)
        os.replace(work, new_root)
        return count
    finally:
        shutil.rmtree(work, ignore_errors=True)
