import contextlib
import io
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tiza import __main__ as cli


@unittest.skipUnless(sys.platform.startswith("linux"), "the menu entry is only for Linux")
class InstallTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name)
        patch = mock.patch.dict(os.environ, {"HOME": folder.name})
        patch.start()
        self.addCleanup(patch.stop)

    def install(self, web_root: Path) -> Path:
        """Install and return the icon that the menu entry points to."""
        silent = contextlib.redirect_stdout(io.StringIO())
        with mock.patch.object(cli, "WEB_ROOT", web_root), silent:
            self.assertEqual(cli.install(), 0)
        entry = (self.home / ".local/share/applications/tiza.desktop").read_text("utf-8")
        line = next(x for x in entry.splitlines() if x.startswith("Icon="))
        return Path(line.removeprefix("Icon="))

    def test_a_new_icon_gets_a_new_path(self):
        web_root = self.home / "web"
        web_root.mkdir()
        (web_root / "icon.svg").write_text("<svg>1</svg>", "utf-8")
        first = self.install(web_root)
        self.assertEqual(self.install(web_root), first)
        self.assertTrue(first.is_file())

        (web_root / "icon.svg").write_text("<svg>2</svg>", "utf-8")
        second = self.install(web_root)
        self.assertNotEqual(second, first)
        self.assertEqual(second.read_text("utf-8"), "<svg>2</svg>")
        self.assertFalse(first.exists())


if __name__ == "__main__":
    unittest.main()
