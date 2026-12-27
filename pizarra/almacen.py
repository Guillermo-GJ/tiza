"""Guarda las pizarras como archivos normales.

    ~/Pizarras/
        tableros/<id>/meta.json      nombre, carpeta, fechas, revisión
        tableros/<id>/tablero.json   contenido
        tableros/<id>/cambios.jsonl  diario: cambios posteriores a tablero.json
        tableros/<id>/miniatura.webp
        tableros/<id>/copias/        versiones anteriores (una por hora como mucho, .gz)
        imagenes/<sha256>.png        fotos pegadas; las iguales se guardan una vez
        papelera/<id>/               pizarras borradas
        ajustes.json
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
from pathlib import Path

ID_RE = re.compile(r"^[a-z0-9]{12}$")
IMG_RE = re.compile(r"^[0-9a-f]{64}\.(png|jpg|webp|gif)$")
CADA_COPIA = 3600   # segundos entre copias de seguridad
MAX_COPIAS = 20
MAX_DIARIO = 4 * 1024 * 1024  # a partir de este tamaño se vuelca en tablero.json


class NoExiste(Exception):
    pass


class Conflicto(Exception):
    """La pizarra se guardó desde otro sitio después de abrirla aquí."""


class Invalido(Exception):
    pass


def tipo_imagen(b: bytes) -> str | None:
    """Extensión según el contenido. SVG no se admite: puede llevar scripts."""
    if b.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if b.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
        return "webp"
    if b[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    return None


def _escribir(ruta: Path, datos: bytes) -> None:
    """Escritura atómica: si se va la luz queda la versión anterior o la nueva, nunca media."""
    tmp = ruta.with_name(f".{ruta.name}.{secrets.token_hex(4)}.tmp")
    try:
        with open(tmp, "wb") as f:
            f.write(datos)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, ruta)
    finally:
        tmp.unlink(missing_ok=True)


def _json(o) -> bytes:
    return json.dumps(o, ensure_ascii=False, separators=(",", ":")).encode()


def aplicar(items: list, ops: list) -> list:
    """Aplica un cambio: ["=", n] conserva n elementos, ["-", n] quita n, ["+", [...]] añade."""
    out, i = [], 0
    for op, v in ops:
        if op == "+" and isinstance(v, list):
            out += v
        elif op in ("=", "-") and type(v) is int and 0 <= v <= len(items) - i:
            if op == "=":
                out += items[i:i + v]
            i += v
        else:
            raise Invalido("cambio")
    if i != len(items):
        raise Invalido("cambio incompleto")
    return out


def _texto(v, por_defecto: str) -> str:
    v = " ".join(v.split())[:120] if isinstance(v, str) else ""
    return v or por_defecto


class Almacen:
    def __init__(self, raiz: str | Path):
        self.raiz = Path(raiz).expanduser()
        self.tableros = self.raiz / "tableros"
        self.imagenes = self.raiz / "imagenes"
        self.papelera = self.raiz / "papelera"
        for d in (self.tableros, self.imagenes, self.papelera):
            d.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._abiertas: dict[str, dict] = {}  # id -> {"n": elementos, "clave": último guardado}

    def _dir(self, id: str, base: Path | None = None) -> Path:
        d = (base or self.tableros) / id
        if not ID_RE.match(id) or not (d / "meta.json").is_file():
            raise NoExiste(id)
        return d

    @staticmethod
    def _meta(d: Path) -> dict:
        return json.loads((d / "meta.json").read_text("utf-8"))

    # ------------------------------------------------------------ pizarras
    def listar(self, papelera: bool = False) -> list[dict]:
        out = []
        for d in (self.papelera if papelera else self.tableros).iterdir():
            try:
                m = self._meta(d)
            except (OSError, ValueError):
                continue  # carpeta ajena o dañada: no impide ver las demás
            mini = d / "miniatura.webp"
            m["miniatura"] = int(mini.stat().st_mtime * 1000) if mini.is_file() else 0
            out.append(m)
        return sorted(out, key=lambda m: m["modificada"], reverse=True)

    def crear(self, nombre=None, carpeta=None, contenido: dict | None = None) -> dict:
        if contenido is not None and not (isinstance(contenido, dict) and isinstance(contenido.get("items"), list)):
            raise Invalido("contenido")
        with self._lock:
            id = "".join(secrets.choice("abcdefghijkmnpqrstuvwxyz23456789") for _ in range(12))
            d = self.tableros / id
            d.mkdir()
            ahora = int(time.time() * 1000)
            meta = {"id": id, "nombre": _texto(nombre, "Sin título"), "carpeta": _texto(carpeta, ""),
                    "creada": ahora, "modificada": ahora, "rev": 1}
            _escribir(d / "tablero.json", _json({**(contenido or {"version": 1, "items": []}), "rev": 1}))
            _escribir(d / "meta.json", _json(meta))
            return meta

    def leer(self, id: str) -> dict:
        with self._lock:
            contenido = self._volcar(id)
            return {**self._meta(self._dir(id)), "contenido": contenido}

    def _volcar(self, id: str) -> dict:
        """Junta el diario con tablero.json y devuelve el contenido al día."""
        d = self._dir(id)
        diario = d / "cambios.jsonl"
        contenido = json.loads((d / "tablero.json").read_text("utf-8"))
        rev = contenido.pop("rev")
        meta = self._meta(d)
        aplicado = False
        for linea in diario.read_bytes().splitlines() if diario.is_file() else []:
            try:
                c = json.loads(linea)
            except ValueError:
                break  # última línea a medias por un apagón
            if c["rev"] <= rev:
                continue  # ya volcado: el apagón fue antes de vaciar el diario
            contenido = {**contenido, **c["resto"], "items": aplicar(contenido["items"], c["ops"])}
            rev, aplicado = c["rev"], True
        if aplicado:
            self._copia(d)
            _escribir(d / "tablero.json", _json({**contenido, "rev": rev}))
        diario.unlink(missing_ok=True)
        if meta["rev"] != rev:
            meta["rev"] = rev
            _escribir(d / "meta.json", _json(meta))
        self._abiertas[id] = {"n": len(contenido["items"]), "clave": self._abiertas.get(id, {}).get("clave")}
        return contenido

    def guardar(self, id: str, rev, ops, resto, clave: str) -> dict:
        """Añade un cambio al diario. `clave` identifica el envío: repetirlo no lo aplica dos veces."""
        if not isinstance(ops, list) or not isinstance(resto, dict) or "items" in resto or "rev" in resto:
            raise Invalido("cambio")
        with self._lock:
            d = self._dir(id)
            if id not in self._abiertas:
                self._volcar(id)
            abierta = self._abiertas[id]
            meta = self._meta(d)
            if clave and clave == abierta["clave"]:
                return meta
            if rev != meta["rev"]:
                raise Conflicto(id)
            try:
                n = len(aplicar(range(abierta["n"]), ops))
            except (TypeError, ValueError) as e:
                raise Invalido("cambio") from e
            meta["rev"] += 1
            meta["modificada"] = int(time.time() * 1000)
            diario = d / "cambios.jsonl"
            antes = diario.stat().st_size if diario.is_file() else 0
            try:
                with open(diario, "ab") as f:
                    f.write(_json({"rev": meta["rev"], "ops": ops, "resto": resto}) + b"\n")
                    f.flush()
                    os.fsync(f.fileno())
                _escribir(d / "meta.json", _json(meta))
            except OSError:
                if diario.is_file():
                    os.truncate(diario, antes)
                raise
            self._abiertas[id] = {"n": n, "clave": clave}
            if diario.stat().st_size > MAX_DIARIO:
                self._volcar(id)
            return meta

    def _copia(self, d: Path) -> None:
        copias = d / "copias"
        copias.mkdir(exist_ok=True)
        previas = sorted(copias.glob("*.json.gz"))
        if previas and time.time() - int(previas[-1].name.split(".")[0]) < CADA_COPIA:
            return
        _escribir(copias / f"{int(time.time())}.json.gz", gzip.compress((d / "tablero.json").read_bytes(), 3))
        for vieja in previas[: max(0, len(previas) + 1 - MAX_COPIAS)]:
            vieja.unlink()

    def renombrar(self, id: str, cambios: dict) -> dict:
        with self._lock:
            d = self._dir(id)
            meta = self._meta(d)
            if "nombre" in cambios:
                meta["nombre"] = _texto(cambios["nombre"], "Sin título")
            if "carpeta" in cambios:
                meta["carpeta"] = _texto(cambios["carpeta"], "")
            _escribir(d / "meta.json", _json(meta))
            return meta

    def duplicar(self, id: str) -> dict:
        with self._lock:
            o = self.leer(id)
            m = self.crear(f"{o['nombre']} (copia)", o["carpeta"], o["contenido"])
            mini = self.tableros / id / "miniatura.webp"
            if mini.is_file():
                shutil.copyfile(mini, self.tableros / m["id"] / "miniatura.webp")
            return m

    def borrar(self, id: str) -> None:
        with self._lock:
            os.replace(self._dir(id), self.papelera / id)
            self._abiertas.pop(id, None)

    def restaurar(self, id: str) -> dict:
        with self._lock:
            os.replace(self._dir(id, self.papelera), self.tableros / id)
            return self._meta(self.tableros / id)

    # ------------------------------------------------------------ imágenes
    def guardar_imagen(self, datos: bytes) -> str:
        ext = tipo_imagen(datos)
        if ext is None:
            raise Invalido("imagen")
        nombre = f"{hashlib.sha256(datos).hexdigest()}.{ext}"
        ruta = self.imagenes / nombre
        if not ruta.exists():
            _escribir(ruta, datos)
        return nombre

    def ruta_imagen(self, nombre: str) -> Path:
        ruta = self.imagenes / nombre
        if not IMG_RE.match(nombre) or not ruta.is_file():
            raise NoExiste(nombre)
        return ruta

    def guardar_miniatura(self, id: str, datos: bytes) -> None:
        if tipo_imagen(datos) is None:
            raise Invalido("miniatura")
        with self._lock:
            _escribir(self._dir(id) / "miniatura.webp", datos)

    def ruta_miniatura(self, id: str) -> Path:
        for base in (self.tableros, self.papelera):
            ruta = base / id / "miniatura.webp"
            if ID_RE.match(id) and ruta.is_file():
                return ruta
        raise NoExiste(id)

    # ------------------------------------------------------------ ajustes
    def ajustes(self) -> dict:
        try:
            return json.loads((self.raiz / "ajustes.json").read_text("utf-8"))
        except (OSError, ValueError):
            return {}

    def guardar_ajustes(self, a) -> None:
        if not isinstance(a, dict):
            raise Invalido("ajustes")
        _escribir(self.raiz / "ajustes.json", _json(a))
