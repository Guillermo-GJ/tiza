"""Servidor local: sirve la aplicación web y guarda las pizarras.

Solo escucha en 127.0.0.1 y no tiene contraseñas. Para que ninguna página web abierta en el
navegador pueda leer o cambiar las pizarras, comprueba además las cabeceras Host y Origin.
"""
from __future__ import annotations

import json
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

from .almacen import Almacen, Conflicto, Invalido, NoExiste, tipo_imagen

WEB = Path(__file__).resolve().parent / "web"
TIPOS = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
         ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
         ".jpg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
         ".webmanifest": "application/manifest+json"}
MAX_CUERPO = 200 * 1024 * 1024
CSP = ("default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; "
       "object-src 'none'; base-uri 'none'; frame-ancestors 'none'")


class Manejador(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "Pizarra"
    almacen: Almacen

    def log_message(self, *a):
        pass

    # ------------------------------------------------------------ respuestas
    def _enviar(self, codigo: int, cuerpo: bytes = b"", tipo: str = "application/json",
                cache: str = "no-store") -> None:
        self.send_response(codigo)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(cuerpo)))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", CSP)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(cuerpo)

    def _json(self, o, codigo: int = 200) -> None:
        self._enviar(codigo, json.dumps(o, ensure_ascii=False).encode())

    def _error(self, codigo: int, motivo: str) -> None:
        self.close_connection = True  # puede quedar cuerpo sin leer
        self._json({"error": motivo}, codigo)

    def _cuerpo(self) -> bytes:
        n = int(self.headers.get("Content-Length") or 0)
        if not 0 <= n <= MAX_CUERPO:
            raise Invalido("tamaño")
        return self.rfile.read(n)

    def _cuerpo_json(self) -> dict:
        try:
            o = json.loads(self._cuerpo() or b"{}")
        except ValueError as e:
            raise Invalido("json") from e
        if not isinstance(o, dict):
            raise Invalido("json")
        return o

    def _permitido(self) -> bool:
        puerto = self.server.server_address[1]
        hosts = {f"127.0.0.1:{puerto}", f"localhost:{puerto}"}
        if self.headers.get("Host") not in hosts:
            return False
        origen = self.headers.get("Origin")
        if origen is None:
            # Los navegadores mandan Origin en toda petición que escribe.
            return self.headers.get("Sec-Fetch-Site") in (None, "same-origin", "none")
        return origen in {f"http://{h}" for h in hosts}

    # ------------------------------------------------------------ rutas
    def _atender(self) -> None:
        if not self._permitido():
            return self._error(403, "origen no permitido")
        ruta = unquote(urlsplit(self.path).path)
        metodo = "GET" if self.command == "HEAD" else self.command
        try:
            for m, patron, fn in RUTAS:
                if m == metodo and (r := re.fullmatch(patron, ruta)):
                    return fn(self, *r.groups())
            if metodo == "GET":
                return self._estatico(ruta)
            self._error(404, "no existe")
        except NoExiste:
            self._error(404, "no existe")
        except Conflicto:
            self._error(409, "conflicto")
        except Invalido as e:
            self._error(400, f"no válido: {e}")
        except (BrokenPipeError, ConnectionResetError):
            pass
        except OSError as e:
            self._error(507 if e.errno == 28 else 500, e.strerror or "error de disco")

    do_GET = do_HEAD = do_POST = do_PUT = do_PATCH = do_DELETE = _atender

    def _estatico(self, ruta: str) -> None:
        f = (WEB / ("index.html" if ruta == "/" else ruta.lstrip("/"))).resolve()
        if not f.is_relative_to(WEB) or not f.is_file() or f.suffix not in TIPOS:
            raise NoExiste(ruta)
        self._enviar(200, f.read_bytes(), TIPOS[f.suffix], "no-cache")

    def _imagen(self, nombre: str) -> None:
        f = self.almacen.ruta_imagen(nombre)
        self._enviar(200, f.read_bytes(), TIPOS[f.suffix], "private, max-age=31536000, immutable")

    def _miniatura(self, id: str) -> None:
        b = self.almacen.ruta_miniatura(id).read_bytes()
        self._enviar(200, b, TIPOS["." + (tipo_imagen(b) or "webp")], "private, max-age=31536000")

    def _crear(self) -> None:
        o = self._cuerpo_json()
        self._json(self.almacen.crear(o.get("nombre"), o.get("carpeta"), o.get("contenido")), 201)

    def _guardar(self, id: str) -> None:
        o = self._cuerpo_json()
        self._json(self.almacen.guardar(id, o.get("rev"), o.get("ops"), o.get("resto"), o.get("clave")))


_ID = r"/api/pizarras/([a-z0-9]+)"
RUTAS = [
    ("GET", "/api/pizarras", lambda s: s._json(s.almacen.listar())),
    ("POST", "/api/pizarras", Manejador._crear),
    ("GET", _ID, lambda s, i: s._json(s.almacen.leer(i))),
    ("PUT", _ID, Manejador._guardar),
    ("PATCH", _ID, lambda s, i: s._json(s.almacen.renombrar(i, s._cuerpo_json()))),
    ("DELETE", _ID, lambda s, i: s._json({"ok": s.almacen.borrar(i) is None})),
    ("POST", _ID + "/duplicar", lambda s, i: s._json(s.almacen.duplicar(i), 201)),
    ("GET", _ID + "/miniatura", Manejador._miniatura),
    ("PUT", _ID + "/miniatura", lambda s, i: s._json({"ok": s.almacen.guardar_miniatura(i, s._cuerpo()) is None})),
    ("GET", "/api/papelera", lambda s: s._json(s.almacen.listar(papelera=True))),
    ("POST", "/api/papelera/([a-z0-9]+)/restaurar", lambda s, i: s._json(s.almacen.restaurar(i))),
    ("POST", "/api/imagenes", lambda s: s._json({"id": s.almacen.guardar_imagen(s._cuerpo())}, 201)),
    ("GET", "/imagenes/([^/]+)", Manejador._imagen),
    ("GET", "/api/ajustes", lambda s: s._json(s.almacen.ajustes())),
    ("PUT", "/api/ajustes", lambda s: s._json({"ok": s.almacen.guardar_ajustes(s._cuerpo_json()) is None})),
]


class Servidor(ThreadingHTTPServer):
    daemon_threads = True


def crear_servidor(carpeta, puerto: int) -> Servidor:
    m = type("ManejadorPizarra", (Manejador,), {"almacen": Almacen(carpeta)})
    return Servidor(("127.0.0.1", puerto), m)
