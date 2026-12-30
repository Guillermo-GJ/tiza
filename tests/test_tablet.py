import contextlib
import http.client
import io
import json
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

from tiza.server import create_server
from tiza.tablet import Tablet, TabletError, running_drivers

# Stands in for repaper-linux: prints the same and stays running.
WORKING = """
import sys, time
print("Tablet 'Slate' is now a graphics tablet (turned " + sys.argv[3] + ").")
open("options", "w").write(" ".join(sys.argv[2:]))
time.sleep(60)
"""


@unittest.skipUnless(sys.platform.startswith("linux"), "the driver is only for Linux")
class TabletTest(unittest.TestCase):
    def setUp(self):
        if running_drivers():
            self.skipTest("the tablet is in use on this computer")
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.usb = self.folder / "usb"
        self.driver = self.folder / "repaper-linux"
        self.tablet = Tablet(self.driver, self.usb)
        self.addCleanup(self.tablet.close)

    def install(self, code=WORKING):
        package = self.driver / "repaper"
        package.mkdir(parents=True)
        (package / "tablet.py").touch()
        (package / "__main__.py").write_text(code, "utf-8")

    def plug(self):
        (self.usb / "1-1").mkdir(parents=True)
        (self.usb / "1-1/idVendor").write_text("2c87\n", "utf-8")

    def assert_fails(self, reason):
        with self.assertRaises(TabletError) as caught:
            self.tablet.start(270)
        self.assertEqual(str(caught.exception), reason)
        self.assertEqual(running_drivers(), [])

    def test_turns_on_and_off(self):
        self.install()
        self.plug()
        expected = {"supported": True, "plugged": True, "on": False}
        self.assertEqual(self.tablet.state(), expected)
        self.tablet.start(270)
        self.assertTrue(self.tablet.state()["on"])
        self.tablet.use_screen("0.5,0,0.5,1")
        self.tablet.start(90, ["undo", "none"])  # turned: the first driver is replaced
        self.assertEqual(len(running_drivers()), 1)
        self.assertEqual(
            (self.driver / "options").read_text("utf-8"),
            "--rotate 90 --button1 ctrl+z --button2 none --screen 0.5,0,0.5,1",
        )
        self.tablet.stop()
        self.assertEqual(running_drivers(), [])

    def test_closing_does_not_leave_it_running(self):
        self.install("import time; time.sleep(60)")  # it never answers
        self.plug()
        starting = threading.Thread(target=self.assert_fails, args=["failed"])
        starting.start()
        while not running_drivers():
            time.sleep(0.02)
        self.tablet.close()
        starting.join(5)
        self.assertFalse(starting.is_alive())

    def test_controls_a_driver_started_from_a_terminal(self):
        self.install()
        command = [sys.executable, "-m", "repaper", "tablet", "--rotate", "0"]
        with subprocess.Popen(command, cwd=self.driver, stdout=subprocess.DEVNULL) as process:
            self.addCleanup(process.kill)
            deadline = time.monotonic() + 5
            while not self.tablet.state()["on"] and time.monotonic() < deadline:
                time.sleep(0.02)
            self.tablet.close()  # it is not ours: closing Tiza leaves it alone
            self.assertIsNone(process.poll())
            self.tablet.stop()
        self.assertFalse(self.tablet.state()["on"])

    def test_explains_what_is_missing(self):
        self.assertFalse(self.tablet.state()["supported"])
        self.plug()
        self.assertTrue(self.tablet.state()["supported"])
        self.assert_fails("driver")

    def test_unplugged(self):
        self.install()
        self.assert_fails("unplugged")

    def test_errors_of_the_driver(self):
        self.plug()
        self.install("raise SystemExit(2)")
        self.assert_fails("permission")
        code = "print('The tablet did not answer.'); raise SystemExit(1)"
        (self.driver / "repaper/__main__.py").write_text(code, "utf-8")
        with contextlib.redirect_stderr(io.StringIO()) as output:
            self.assert_fails("failed")
        self.assertIn("did not answer", output.getvalue())  # the detail goes to the terminal

    def test_from_the_page(self):
        self.install()
        server = create_server(self.folder / "data", 0, tablet=self.tablet)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)

        def request(method, body=None):
            connection = http.client.HTTPConnection("127.0.0.1", server.server_address[1])
            self.addCleanup(connection.close)
            connection.request(method, "/api/tablet", json.dumps(body) if body else None)
            response = connection.getresponse()
            return response.status, json.load(response)

        off = {"supported": True, "plugged": False, "on": False}
        self.assertEqual(request("GET"), (200, off))
        self.assertEqual(request("POST", {"rotation": 45})[0], 400)
        for buttons in (["undo"], ["undo", "ctrl+q"], "undo", [1, 2]):
            self.assertEqual(request("POST", {"rotation": 0, "buttons": buttons})[0], 400)
        self.assertEqual(request("POST", {"rotation": 0}), (503, {"error": "unplugged"}))
        self.plug()
        self.assertEqual(
            request("POST", {"rotation": 0}), (200, {**off, "plugged": True, "on": True})
        )
        self.assertEqual(request("DELETE"), (200, {**off, "plugged": True}))


if __name__ == "__main__":
    unittest.main()
