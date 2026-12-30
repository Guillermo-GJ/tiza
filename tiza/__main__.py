"""Command line entry point: ``python3 -m tiza``."""

from __future__ import annotations

import argparse
import errno
import hashlib
import os
import shutil
import sys
from pathlib import Path

from . import __version__
from .legacy import migrate
from .server import WEB_ROOT, create_server
from .tablet import Tablet
from .updates import Updater

DEFAULT_PORT = 8737
PORT_ATTEMPTS = 10
DEFAULT_ROOT = Path.home() / "Tiza"
LEGACY_ROOT = Path.home() / "Pizarras"

DESKTOP_ENTRY = """[Desktop Entry]
Type=Application
Name=Tiza
GenericName=Whiteboard
GenericName[es]=Pizarra
Comment=Notes, exercises and lessons
Comment[es]=Apuntes, ejercicios y clases
Exec="{python}" -m tiza
Path={project}
Icon={icon}
Categories=Education;Graphics;
Keywords=whiteboard;notes;pizarra;apuntes;
Terminal=false
"""


def install_icon() -> Path:
    """Copy the icon under a name that depends on its content.

    GNOME keeps icons in memory by path: a new icon in the same file is not seen until the next
    login.
    """
    source = WEB_ROOT / "icon.svg"
    folder = Path.home() / ".local/share/tiza"
    folder.mkdir(parents=True, exist_ok=True)
    icon = folder / f"icon-{hashlib.sha256(source.read_bytes()).hexdigest()[:8]}.svg"
    shutil.copyfile(source, icon)
    for old in folder.glob("icon-*.svg"):
        if old != icon:
            old.unlink()
    return icon


def install() -> int:
    """Add the app to the applications menu (Linux)."""
    if not sys.platform.startswith("linux"):
        print("--install only works on Linux.", file=sys.stderr)
        return 1
    applications = Path.home() / ".local/share/applications"
    applications.mkdir(parents=True, exist_ok=True)
    old = applications / "pizarra.desktop"  # name used by version 0.1
    if old.is_file() and "-m pizarra" in old.read_text("utf-8"):
        old.unlink()
    entry = applications / "tiza.desktop"
    project = Path(__file__).resolve().parent.parent
    text = DESKTOP_ENTRY.format(python=sys.executable, project=project, icon=install_icon())
    entry.write_text(text, "utf-8")
    print(f"Added to the applications menu: {entry}")
    return 0


def start_server(root: Path, port: int, attempts: int, **desktop):
    for candidate in range(port, port + attempts):
        try:
            server = create_server(root, candidate, **desktop)
        except OSError as e:
            if e.errno != errno.EADDRINUSE:
                raise
        else:
            return server, f"http://localhost:{server.server_address[1]}/"
    raise SystemExit(f"Port {port} is in use. Choose another one with --port.")


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="tiza", description=sys.modules[__package__].__doc__)
    parser.add_argument(
        "--data",
        type=Path,
        default=DEFAULT_ROOT,
        metavar="DIR",
        help="where boards are stored (default: ~/Tiza)",
    )
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument(
        "--server-only", action="store_true", help="do not open a window; use it from a browser"
    )
    parser.add_argument(
        "--record",
        type=Path,
        metavar="DIR",
        help="write how the pen moves to a folder, to study the handwriting (nothing is sent)",
    )
    parser.add_argument("--install", action="store_true", help="add Tiza to the applications menu")
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    args = parser.parse_args(argv)
    if args.install:
        return install()

    root = args.data.expanduser()

    def start(attempts: int = PORT_ATTEMPTS, **desktop):
        if root == DEFAULT_ROOT and (count := migrate(LEGACY_ROOT, root)):
            print(f"Imported {count} boards from {LEGACY_ROOT}, which was left untouched.")
        return start_server(root, args.port, attempts, **desktop)

    if args.server_only:
        server, url = start(attempts=1)
        print(f"Tiza is running at {url} (boards in {root}). Press Ctrl+C to quit.", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.server_close()
        return 0

    try:
        from .desktop import run
    except ImportError as e:
        print(
            f"Qt is needed to open the window ({e}). Install it with:\n"
            "  sudo apt install python3-pyqt6.qtwebengine",
            file=sys.stderr,
        )
        return 1
    recording = args.record and args.record.expanduser().resolve()
    if recording:
        recording.mkdir(parents=True, exist_ok=True)
        print(f"Recording to {recording}")
    tablet = Tablet(log=recording and recording / "tablet.jsonl")

    def start_desktop():
        strokes = recording and recording / "strokes.jsonl"
        server, url = start(updater=Updater(), tablet=tablet, recording=strokes)
        return server, f"{url}?record" if recording else url

    status, restart = run(start_desktop, tablet.use_screen)
    tablet.close()
    if restart:
        os.execv(sys.executable, [sys.executable, *sys.orig_argv[1:]])
    return status


if __name__ == "__main__":
    sys.exit(main())
