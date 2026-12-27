import json
import tempfile
import unittest
from pathlib import Path

from tiza.legacy import migrate
from tiza.storage import BoardStore

STROKE = {"id": "1", "t": "trazo", "c": "#1b1f24", "w": 2.5, "p": [1, 2, 3, 4], "hl": 1}
IMAGE = {
    "id": "2",
    "t": "imagen",
    "a": "0.png",
    "x": 1,
    "y": 2,
    "w": 3,
    "h": 4,
    "g": 0.5,
    "rec": [0, 0, 1, 1],
    "ex": -1,
    "ey": 1,
    "bloq": 1,
}
TEXT = {"id": "3", "t": "texto", "txt": "x", "c": "#1b1f24", "s": 24, "g": 0}
BOARD_ID = "abcdefghijkm"


class MigrationTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.old = Path(folder.name) / "Pizarras"
        self.new = Path(folder.name) / "Tiza"
        board = self.old / "tableros" / BOARD_ID
        board.mkdir(parents=True)
        (self.old / "imagenes").mkdir()
        (self.old / "imagenes" / "0.png").write_bytes(b"picture")
        self.write(
            self.old / "ajustes.json", {"tema": "oscuro", "lapices": [{"c": "#fff", "w": 3}]}
        )
        meta = {"id": BOARD_ID, "nombre": "Límites", "carpeta": "Mates", "creada": 1}
        self.write(board / "meta.json", {**meta, "modificada": 2, "rev": 2})
        content = {"version": 1, "fondo": "rayas", "hojas": "v", "items": [STROKE], "rev": 1}
        self.write(board / "tablero.json", content)
        change = {"rev": 2, "ops": [["=", 1], ["+", [IMAGE, TEXT]]], "resto": {"fondo": "puntos"}}
        self.write(board / "cambios.jsonl", change)

    @staticmethod
    def write(path, value):
        path.write_text(json.dumps(value), "utf-8")

    def test_boards_are_converted(self):
        before = {p: p.read_bytes() for p in self.old.rglob("*") if p.is_file()}
        self.assertEqual(migrate(self.old, self.new), 1)
        store = BoardStore(self.new)
        board = store.read(BOARD_ID)
        self.assertEqual((board["name"], board["folder"], board["rev"]), ("Límites", "Mates", 2))
        self.assertEqual(store.folders(), ["Mates"])
        content = board["content"]
        self.assertEqual((content["background"], content["pages"]), ("dots", "portrait"))
        stroke, image, text = content["items"]
        self.assertEqual(
            stroke,
            {
                "id": "1",
                "type": "stroke",
                "color": "#1b1f24",
                "width": 2.5,
                "points": [1, 2, 3, 4],
                "highlighter": 1,
            },
        )
        self.assertEqual((image["asset"], image["flipX"], image["locked"]), ("0.png", -1, 1))
        self.assertEqual((text["text"], text["size"], text["angle"]), ("x", 24, 0))
        self.assertTrue((self.new / "assets" / "0.png").is_file())
        settings = store.settings()
        self.assertEqual((settings["language"], settings["theme"]), ("es", "dark"))
        self.assertEqual(settings["pens"], [{"color": "#fff", "width": 3}])
        after = {p: p.read_bytes() for p in self.old.rglob("*") if p.is_file()}
        self.assertEqual(before, after, "the old folder must not be touched")

    def test_it_never_overwrites(self):
        self.new.mkdir()
        self.assertEqual(migrate(self.old, self.new), 0)
        self.assertEqual(list(self.new.iterdir()), [])

    def test_a_damaged_board_does_not_stop_the_rest(self):
        broken = self.old / "tableros" / "bbbbbbbbbbbb"
        broken.mkdir()
        (broken / "meta.json").write_text("{", "utf-8")
        self.assertEqual(migrate(self.old, self.new), 1)
        self.assertEqual(len(BoardStore(self.new).list()), 1)


if __name__ == "__main__":
    unittest.main()
