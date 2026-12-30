import http.client
import json
import tempfile
import threading
import unittest
from pathlib import Path
from urllib.parse import quote

from tiza.server import create_server

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 20


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        cls.server = create_server(folder.name, 0)
        cls.port = cls.server.server_address[1]
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.addClassCleanup(cls.server.server_close)
        cls.addClassCleanup(cls.server.shutdown)

    def request(self, method, path, body=None, **headers):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        self.addCleanup(connection.close)
        if isinstance(body, dict):
            body = json.dumps(body).encode()
        headers = {name.replace("_", "-"): value for name, value in headers.items()}
        connection.request(method, path, body, headers)
        response = connection.getresponse()
        return response.status, response.read(), response

    def test_create_save_and_read(self):
        status, data, _ = self.request("POST", "/api/boards", {"name": "Hello"})
        self.assertEqual(status, 201)
        path = f"/api/boards/{json.loads(data)['id']}"
        change = {"rev": 1, "token": "a", "ops": [["+", [{"id": "1"}]]], "props": {}}
        self.assertEqual(self.request("PUT", path, change)[0], 200)
        self.assertEqual(self.request("PUT", path, {**change, "token": "b"})[0], 409)
        board = json.loads(self.request("GET", path)[1])
        self.assertEqual(board["content"]["items"], [{"id": "1"}])

    def test_folders(self):
        name = "Física / óptica"
        self.assertEqual(self.request("POST", "/api/folders", {"name": name})[0], 201)
        path = f"/api/folders/{quote(name, safe='')}"
        self.assertEqual(self.request("PATCH", path, {"name": "Optics"})[0], 200)
        self.assertEqual(json.loads(self.request("GET", "/api/folders")[1]), ["Optics"])
        self.assertEqual(self.request("DELETE", "/api/folders/Optics")[0], 200)
        self.assertEqual(self.request("DELETE", "/api/folders/Optics")[0], 404)

    def test_pictures(self):
        asset = json.loads(self.request("POST", "/api/assets", PNG)[1])["id"]
        status, data, response = self.request("GET", f"/assets/{asset}")
        self.assertEqual((status, data), (200, PNG))
        self.assertEqual(response.getheader("Content-Type"), "image/png")
        self.assertEqual(self.request("POST", "/api/assets", b"<svg/>")[0], 400)

    def test_recording(self):
        self.assertEqual(self.request("POST", "/api/recording", {"samples": []})[0], 404)
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / "strokes.jsonl"
            self.server.RequestHandlerClass.recording = file
            self.addCleanup(setattr, self.server.RequestHandlerClass, "recording", None)
            for n in range(2):
                self.assertEqual(self.request("POST", "/api/recording", {"n": n})[0], 200)
            self.assertEqual(file.read_text("utf-8"), '{"n": 0}\n{"n": 1}\n')

    def test_other_websites_are_kept_out(self):
        boards = "/api/boards"
        self.assertEqual(self.request("GET", boards, Host="evil.example")[0], 403)
        self.assertEqual(self.request("POST", boards, {}, Origin="https://evil.example")[0], 403)
        self.assertEqual(self.request("GET", boards, Sec_Fetch_Site="cross-site")[0], 403)
        own = f"http://localhost:{self.port}"
        self.assertEqual(self.request("GET", boards, Origin=own)[0], 200)

    def test_only_the_interface_is_served(self):
        paths = ("/../server.py", "/%2e%2e/server.py", "/js/../../storage.py", "/assets/..%2fx")
        for path in paths:
            with self.subTest(path=path):
                self.assertEqual(self.request("GET", path)[0], 404)
        self.assertEqual(self.request("GET", "/")[0], 200)


if __name__ == "__main__":
    unittest.main()
