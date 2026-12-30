import http.client
import json
import os
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

from tiza.server import create_server
from tiza.updates import LocalChanges, Offline, Updater


class UpdatesTest(unittest.TestCase):
    """The copy follows a repository in another folder, so no network is needed."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.origin = self.folder / "origin"
        self.copy = self.folder / "copy"
        environment = {
            "HOME": folder.name,
            "GIT_CONFIG_NOSYSTEM": "1",
            **{f"GIT_{who}_NAME": "Test" for who in ("AUTHOR", "COMMITTER")},
            **{f"GIT_{who}_EMAIL": "test@example.com" for who in ("AUTHOR", "COMMITTER")},
        }
        patch = mock.patch.dict(os.environ, environment)
        patch.start()
        self.addCleanup(patch.stop)
        self.git("init", "--quiet", "--initial-branch=main", self.origin)
        self.publish("1")
        self.git("clone", "--quiet", self.origin, self.copy)
        self.driver = self.folder / "driver"
        self.updater = Updater(self.copy, self.driver)

    def git(self, *args):
        subprocess.run(["git", *map(str, args)], check=True, capture_output=True)

    def publish(self, version):
        (self.origin / "version").write_text(version, "utf-8")
        self.git("-C", self.origin, "add", ".")
        self.git("-C", self.origin, "commit", "--quiet", "-m", version)

    def test_finds_and_applies_an_update(self):
        self.assertEqual(self.updater.check(), {"supported": True, "available": False})
        self.publish("2")
        self.assertEqual(self.updater.check(), {"supported": True, "available": True})
        self.updater.apply()
        self.assertEqual((self.copy / "version").read_text("utf-8"), "2")
        self.assertFalse(self.updater.check()["available"])

    def test_local_changes_are_not_overwritten(self):
        self.publish("2")
        (self.copy / "version").write_text("mine", "utf-8")
        self.updater.check()
        with self.assertRaises(LocalChanges):
            self.updater.apply()
        self.assertEqual((self.copy / "version").read_text("utf-8"), "mine")

    def test_the_driver_is_updated_too(self):
        self.git("clone", "--quiet", self.origin, self.driver)
        self.publish("2")
        self.updater.check()
        self.updater.apply()
        self.assertEqual((self.driver / "version").read_text("utf-8"), "2")
        self.git("-C", self.driver, "reset", "--hard", "--quiet", "HEAD~1")
        self.assertTrue(self.updater.check()["available"])  # only the driver is behind
        (self.driver / "version").write_text("mine", "utf-8")
        self.assertFalse(self.updater.check()["available"])  # it cannot be updated
        self.updater.apply()
        self.assertEqual((self.driver / "version").read_text("utf-8"), "mine")

    def test_offline(self):
        self.origin.rename(self.folder / "gone")
        with self.assertRaises(Offline):
            self.updater.check()

    def test_only_clones_are_updated(self):
        nothing = {"supported": False, "available": False}
        self.assertEqual(Updater(self.folder, self.driver).check(), nothing)
        inside = self.copy / "inside"  # like an environment in the folder of another project
        inside.mkdir()
        self.assertEqual(Updater(inside, self.driver).check(), nothing)

    def test_from_the_page(self):
        for updater, supported, status in ((self.updater, True, 200), (None, False, 404)):
            server = create_server(self.folder / "data", 0, updater)
            threading.Thread(target=server.serve_forever, daemon=True).start()
            self.addCleanup(server.server_close)
            self.addCleanup(server.shutdown)
            connection = http.client.HTTPConnection("127.0.0.1", server.server_address[1])
            self.addCleanup(connection.close)
            connection.request("GET", "/api/update")
            self.assertEqual(json.load(connection.getresponse())["supported"], supported)
            connection.request("POST", "/api/update")
            response = connection.getresponse()
            response.read()
            self.assertEqual(response.status, status)


if __name__ == "__main__":
    unittest.main()
