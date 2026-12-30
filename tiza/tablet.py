"""Turns the graphics tablet mode of repaper-linux on and off.

The driver is another project (https://github.com/Guillermo-GJ/repaper-linux) that runs in its own
process. It is looked for next to the folder of Tiza and among the installed Python packages.
"""

from __future__ import annotations

import contextlib
import os
import signal
import subprocess
import sys
import threading
import time
from collections.abc import Sequence
from importlib.util import find_spec
from pathlib import Path

from .updates import DRIVER

VENDOR = "2c87"  # USB identifier of ISKN
ROTATIONS = (0, 90, 180, 270)
# What the buttons of the tablet can do, and the shortcut of the interface that does it.
BUTTON_ACTIONS = {
    "eraser": "f9",
    "undo": "ctrl+z",
    "redo": "ctrl+shift+z",
    "partialEraser": "shift+e",
    "select": "v",
    "pan": "h",
    "improve": "s",
    "teach": "f",
    "none": "none",
}
DEFAULT_BUTTONS = ("eraser", "undo")
READY = "now a graphics tablet"  # what the driver prints when it starts working
NO_PERMISSION = 2  # its exit status when the udev rule is missing
START_TIMEOUT = 20  # seconds; just plugged in, the tablet may take a while to answer
STOP_TIMEOUT = 3


class TabletError(Exception):
    """The argument is the reason: driver, unplugged, permission or failed."""


class Tablet:
    def __init__(
        self,
        folder: Path = DRIVER,
        usb: Path = Path("/sys/bus/usb/devices"),
        log: Path | None = None,
    ):
        self.folder = folder
        self.usb = usb
        self.log = log  # where the driver writes what the pen does
        self._lock = threading.Lock()
        self._process: subprocess.Popen | None = None
        self._closed = False
        self._screen: str | None = None

    # ------------------------------------------------------------------ state
    def state(self) -> dict:
        """It is offered to those who have the driver or the tablet."""
        plugged = self._plugged()
        supported = sys.platform.startswith("linux") and (self._has_driver() or plugged)
        on = supported and bool(running_drivers())
        return {"supported": supported, "plugged": plugged, "on": on}

    def _has_driver(self) -> bool:
        return (self.folder / "repaper" / "tablet.py").is_file() or bool(find_spec("repaper"))

    def _plugged(self) -> bool:
        for file in self.usb.glob("*/idVendor"):
            try:
                if file.read_text().strip() == VENDOR:
                    return True
            except OSError:  # unplugged just now
                continue
        return False

    # ------------------------------------------------------------------ actions
    def use_screen(self, screen: str | None) -> None:
        """Part of the desktop for the tablet from the next start; None is the whole."""
        self._screen = screen

    def start(self, rotation: int, buttons: Sequence[str] = DEFAULT_BUTTONS) -> None:
        """Start the driver, or start it again if it was already running."""
        with self._lock:
            if not self._has_driver():
                raise TabletError("driver")
            if not self._plugged():
                raise TabletError("unplugged")
            self._stop(running_drivers())
            command = [sys.executable, "-u", "-m", "repaper", "tablet", "--rotate", str(rotation)]
            for number, action in enumerate(buttons, start=1):
                command += [f"--button{number}", BUTTON_ACTIONS[action]]
            if self._screen:
                command += ["--screen", self._screen]
            if self.log:
                command += ["--log", str(self.log)]
            self._process = subprocess.Popen(
                command,
                cwd=self.folder if self.folder.is_dir() else None,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
            )
            if self._closed:  # while it was being started
                self._stop([self._process.pid])
            self._wait_until_ready(self._process)

    def _wait_until_ready(self, process: subprocess.Popen) -> None:
        answered = threading.Event()
        ready = False

        def read():  # until the end, so that the driver never blocks writing
            nonlocal ready
            with process.stdout:
                for line in process.stdout:
                    if READY in line:
                        ready = True
                        answered.set()
                    else:
                        print(f"repaper: {line}", end="", file=sys.stderr)
            process.wait()
            answered.set()

        threading.Thread(target=read, daemon=True).start()
        answered.wait(START_TIMEOUT)
        if ready:
            return
        status = process.poll()
        if status is None:
            self._stop([process.pid])
        raise TabletError("permission" if status == NO_PERMISSION else "failed")

    def stop(self) -> None:
        """Stop the driver, even if it was started from a terminal."""
        with self._lock:
            self._stop(running_drivers())

    def close(self) -> None:
        """Stop only the driver started from here, without waiting for it to start."""
        self._closed = True
        if self._process and self._process.poll() is None:
            self._stop([self._process.pid])

    @staticmethod
    def _stop(drivers: list[int]) -> None:
        for sent in (signal.SIGTERM, signal.SIGKILL):
            for pid in drivers:
                with contextlib.suppress(ProcessLookupError):
                    os.kill(pid, sent)
            deadline = time.monotonic() + STOP_TIMEOUT
            while drivers := [pid for pid in drivers if pid in running_drivers()]:
                if time.monotonic() > deadline:
                    break
                time.sleep(0.05)
            if not drivers:
                return


def running_drivers() -> list[int]:
    """Processes of this user that run ``repaper tablet``."""
    found = []
    for process in Path("/proc").glob("[0-9]*"):
        try:
            if process.stat().st_uid != os.getuid():
                continue
            arguments = (process / "cmdline").read_bytes().split(b"\0")
        except OSError:  # it has just finished
            continue
        names = [os.path.basename(argument) for argument in arguments]
        if (b"repaper", b"tablet") in zip(names, names[1:], strict=False):
            found.append(int(process.name))
    return found
