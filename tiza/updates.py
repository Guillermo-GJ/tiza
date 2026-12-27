"""Updates for copies made with ``git clone``: they follow the branch that is checked out."""

from __future__ import annotations

import os
import subprocess
import sys
import threading
from pathlib import Path

PROJECT = Path(__file__).resolve().parent.parent
MENU_ENTRY = Path(".local/share/applications/tiza.desktop")
TIMEOUT = 60  # seconds


class Offline(Exception):
    """The remote repository cannot be reached."""


class LocalChanges(Exception):
    """This copy has changes of its own, so the new version cannot simply replace it."""


class Updater:
    def __init__(self, project: Path = PROJECT):
        self.project = project
        self._lock = threading.Lock()

    def _git(self, *args: str) -> str:
        environment = {
            **os.environ,
            "GIT_TERMINAL_PROMPT": "0",  # nobody is there to answer
            "GIT_SSH_COMMAND": os.environ.get("GIT_SSH_COMMAND", "ssh -o BatchMode=yes"),
        }
        result = subprocess.run(
            ["git", "-C", str(self.project), *args],
            env=environment,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=TIMEOUT,
            check=True,
        )
        return result.stdout.strip()

    def supported(self) -> bool:
        """Whether this copy is a clone with a remote branch to follow."""
        if not (self.project / ".git").exists():  # it could be inside another repository
            return False
        try:
            return bool(self._git("rev-parse", "--abbrev-ref", "@{upstream}"))
        except (OSError, subprocess.SubprocessError):
            return False

    def check(self) -> dict:
        with self._lock:
            if not self.supported():
                return {"supported": False, "available": False}
            try:
                self._git("fetch", "--quiet")
            except subprocess.SubprocessError as e:
                raise Offline from e
            new_commits = int(self._git("rev-list", "--count", "HEAD..@{upstream}"))
            return {"supported": True, "available": new_commits > 0}

    def apply(self) -> None:
        """Move to the version found by the last check. It is used from the next start."""
        with self._lock:
            try:
                self._git("merge", "--ff-only", "--quiet", "@{upstream}")
            except subprocess.SubprocessError as e:
                raise LocalChanges from e
            self._refresh_menu_entry()

    def _refresh_menu_entry(self) -> None:
        """Run the new code to renew the menu entry, if there is one for this copy."""
        entry = Path.home() / MENU_ENTRY
        if entry.is_file() and f"Path={self.project}\n" in entry.read_text("utf-8"):
            command = [sys.executable, "-m", "tiza", "--install"]
            # The update is already done: failing here only leaves the old icon.
            subprocess.run(command, cwd=self.project, capture_output=True, timeout=TIMEOUT)
