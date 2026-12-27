"""
Uso:
  python3 -m pizarra                     abre la aplicación
  python3 -m pizarra --carpeta RUTA      guarda las pizarras en otra carpeta (por defecto ~/Pizarras)
  python3 -m pizarra --instalar          añade «Pizarra» al menú de aplicaciones
  python3 -m pizarra --solo-servidor     sin ventana (para usarla desde un navegador)
"""
from __future__ import annotations

import argparse
import errno
import sys
from pathlib import Path

from .servidor import WEB, crear_servidor

PUERTO = 8737


def instalar() -> int:
    destino = Path.home() / ".local/share/applications/pizarra.desktop"
    destino.parent.mkdir(parents=True, exist_ok=True)
    proyecto = Path(__file__).resolve().parent.parent
    destino.write_text(
        "[Desktop Entry]\nType=Application\nName=Pizarra\n"
        "Comment=Apuntes, ejercicios y clases\n"
        f'Exec="{sys.executable}" -m pizarra\nPath={proyecto}\nIcon={WEB / "icono.svg"}\n'
        "Categories=Education;Graphics;\nTerminal=false\n", "utf-8")
    print(f"Añadida al menú de aplicaciones: {destino}")
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="pizarra", description="Pizarra para apuntes y clases")
    ap.add_argument("--carpeta", default="~/Pizarras")
    ap.add_argument("--puerto", type=int, default=PUERTO)
    ap.add_argument("--solo-servidor", action="store_true")
    ap.add_argument("--instalar", action="store_true")
    args = ap.parse_args(argv)
    if args.instalar:
        return instalar()

    def arrancar(intentos: int = 10):
        for puerto in range(args.puerto, args.puerto + intentos):
            try:
                srv = crear_servidor(args.carpeta, puerto)
                return srv, f"http://localhost:{srv.server_address[1]}/"
            except OSError as e:
                if e.errno != errno.EADDRINUSE:
                    raise
        raise SystemExit(f"El puerto {args.puerto} está ocupado. Elige otro con --puerto.")

    if args.solo_servidor:
        srv, url = arrancar(1)
        print(f"Pizarra en {url}  (se guarda en {Path(args.carpeta).expanduser()}). Ctrl+C para salir.", flush=True)
        try:
            srv.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            srv.server_close()
        return 0

    try:
        from .escritorio import ejecutar
    except ImportError as e:
        print(f"Falta Qt para abrir la ventana ({e}). Instálalo con:\n"
              "  sudo apt install python3-pyqt6.qtwebengine", file=sys.stderr)
        return 1
    return ejecutar(arrancar)


if __name__ == "__main__":
    sys.exit(main())
