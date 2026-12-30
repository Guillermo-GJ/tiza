"""Updates for copies made with ``git clone``: they follow the branch that is checked out.

The driver of the tablet, repaper-linux, is updated along with Tiza if it is next to its folder.
"""

from __future__ import annotations

import contextlib
import os
import subprocess
import sys
import threading
from pathlib import Path

PROJECT = Path(__file__).resolve().parent.parent
DRIVER = PROJECT.parent / "repaper-linux"
MENU_ENTRY = Path(".local/share/applications/tiza.desktop")
TIMEOUT = 60  # seconds


class Offline(Exception):
    """The remote repository cannot be reached."""


class LocalChanges(Exception):
    """This copy has changes of its own, so the new version cannot simply replace it."""


class Updater:
    def __init__(self, project: Path = PROJECT, driver: Path = DRIVER):
        self.project = project
        self.driver = driver
        self._lock = threading.Lock()

    @staticmethod
    def _git(folder: Path, *args: str) -> str:
        environment = {
            **os.environ,
            "GIT_TERMINAL_PROMPT": "0",  # nobody is there to answer
            "GIT_SSH_COMMAND": os.environ.get("GIT_SSH_COMMAND", "ssh -o BatchMode=yes"),
        }
        result = subprocess.run(
            ["git", "-C", str(folder), *args],
            env=environment,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=TIMEOUT,
            check=True,
        )
        return result.stdout.strip()

    def _supported(self, folder: Path) -> bool:
        """Whether a folder is a clone with a remote branch to follow."""
        if not (folder / ".git").exists():  # it could be inside another repository
            return False
        try:
            return bool(self._git(folder, "rev-parse", "--abbrev-ref", "@{upstream}"))
        except (OSError, subprocess.SubprocessError):
            return False

    def _is_behind(self, folder: Path) -> bool:
        self._git(folder, "fetch", "--quiet")
        return int(self._git(folder, "rev-list", "--count", "HEAD..@{upstream}")) > 0

    def _driver_is_behind(self) -> bool:
        """Whether the driver can be updated. Its problems never get in the way of Tiza."""
        try:
            return (
                self._supported(self.driver)
                and self._is_behind(self.driver)
                and not self._git(self.driver, "status", "--porcelain", "--untracked-files=no")
                and self._git(self.driver, "rev-list", "--count", "@{upstream}..HEAD") == "0"
            )
        except subprocess.SubprocessError:
            return False

    def check(self) -> dict:
        with self._lock:
            if not self._supported(self.project):
                return {"supported": False, "available": False}
            try:
                available = self._is_behind(self.project)
            except subprocess.SubprocessError as e:
                raise Offline from e
            return {"supported": True, "available": available or self._driver_is_behind()}

    def apply(self) -> None:
        """Move to the version found by the last check. It is used from the next start."""
        with self._lock:
            try:
                self._git(self.project, "merge", "--ff-only", "--quiet", "@{upstream}")
            except subprocess.SubprocessError as e:
                raise LocalChanges from e
            if self._driver_is_behind():
                with contextlib.suppress(subprocess.SubprocessError):
                    self._git(self.driver, "merge", "--ff-only", "--quiet", "@{upstream}")
            self._refresh_menu_entry()

    def _refresh_menu_entry(self) -> None:
        """Run the new code to renew the menu entry, if there is one for this copy."""
        entry = Path.home() / MENU_ENTRY
        if entry.is_file() and f"Path={self.project}\n" in entry.read_text("utf-8"):
            command = [sys.executable, "-m", "tiza", "--install"]
            # The update is already done: failing here only leaves the old icon.
            subprocess.run(command, cwd=self.project, capture_output=True, timeout=TIMEOUT)
