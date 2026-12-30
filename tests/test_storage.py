import gzip
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tiza import storage
from tiza.storage import BoardStore, Conflict, Invalid, NotFound


class StoreTestCase(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.store = BoardStore(self.root)
        self.id = self.store.create("Álgebra", "Maths")["id"]

    def reopen(self) -> BoardStore:
        """As if the program had been restarted without closing properly."""
        return BoardStore(self.root)

    def items(self, store: BoardStore | None = None) -> list:
        return (store or self.store).read(self.id)["content"]["items"]


class SavingTest(StoreTestCase):
    def test_changes_survive_a_restart(self):
        self.store.save(self.id, 1, [["+", ["a", "b", "c"]]], {"background": "lines"}, "t1")
        ops = [["=", 1], ["-", 1], ["+", ["x"]], ["=", 1]]
        meta = self.store.save(self.id, 2, ops, {}, "t2")
        board = self.reopen().read(self.id)
        self.assertEqual(board["content"]["items"], ["a", "x", "c"])
        self.assertEqual(board["content"]["background"], "lines")
        self.assertEqual(board["rev"], meta["rev"])

    def test_a_repeated_request_is_applied_once(self):
        self.store.save(self.id, 1, [["+", ["a"]]], {}, "same")
        self.store.save(self.id, 1, [["+", ["a"]]], {}, "same")
        self.assertEqual(self.items(), ["a"])

    def test_an_outdated_window_cannot_overwrite(self):
        self.store.save(self.id, 1, [["+", ["a"]]], {}, "t1")
        with self.assertRaises(Conflict):
            self.store.save(self.id, 1, [["+", ["b"]]], {}, "t2")
        self.assertEqual(self.items(), ["a"])

    def test_wrong_changes_are_rejected(self):
        self.store.save(self.id, 1, [["+", ["a"]]], {}, "t1")
        for ops in ([["=", 5]], [["-", -1]], [["+", ["b"]]], [["?", 1]], [3], "x"):
            with self.subTest(ops=ops), self.assertRaises(Invalid):
                self.store.save(self.id, 2, ops, {}, "t2")
        self.assertEqual(self.items(), ["a"])

    def test_power_cut_halfway_through_a_line(self):
        self.store.save(self.id, 1, [["+", ["a"]]], {}, "t1")
        with open(self.root / "boards" / self.id / "journal.jsonl", "ab") as f:
            f.write(b'{"rev":3,"ops":[["=",1],["+",["b')
        store = self.reopen()
        self.assertEqual(self.items(store), ["a"])
        store.save(self.id, 2, [["=", 1], ["+", ["c"]]], {}, "t2")
        self.assertEqual(self.items(store), ["a", "c"])

    def test_power_cut_before_the_journal_is_removed(self):
        self.store.save(self.id, 1, [["+", ["a"]]], {}, "t1")
        journal = self.root / "boards" / self.id / "journal.jsonl"
        contents = journal.read_bytes()
        self.items()
        journal.write_bytes(contents)
        self.assertEqual(self.items(self.reopen()), ["a"])

    def test_a_big_journal_is_folded_and_leaves_a_backup(self):
        with mock.patch.object(storage, "MAX_JOURNAL_SIZE", 10):
            self.store.save(self.id, 1, [["+", ["a"]]], {}, "t1")
        folder = self.root / "boards" / self.id
        self.assertFalse((folder / "journal.jsonl").exists())
        self.assertEqual(json.loads((folder / "board.json").read_text())["items"], ["a"])
        [backup] = (folder / "backups").glob("*.gz")
        self.assertEqual(json.loads(gzip.decompress(backup.read_bytes()))["items"], [])


class OrganizingTest(StoreTestCase):
    def test_duplicate_delete_and_restore(self):
        self.store.save(self.id, 1, [["+", ["a"]]], {}, "t1")
        copy = self.store.duplicate(self.id)
        self.assertEqual(self.store.read(copy["id"])["content"]["items"], ["a"])
        self.store.delete(self.id)
        with self.assertRaises(NotFound):
            self.store.read(self.id)
        self.assertEqual([m["id"] for m in self.store.list(trash=True)], [self.id])
        self.store.restore(self.id)
        self.assertEqual(self.items(), ["a"])

    def picture(self, data: bytes = b"") -> str:
        return self.store.save_asset(b"\x89PNG\r\n\x1a\n" + data)

    def test_deleting_forever_only_takes_pictures_nobody_uses(self):
        alone, shared, earlier = map(self.picture, (b"alone", b"shared", b"earlier"))
        other = self.store.create("Other", "")["id"]
        items = [{"asset": name} for name in (alone, shared, earlier)]
        self.store.save(self.id, 1, [["+", items]], {}, "")
        self.store.save(other, 1, [["+", items[1:]]], {}, "")
        with mock.patch.object(storage, "BACKUP_INTERVAL", 0):
            self.store.read(other)
            self.store.save(other, 2, [["=", 1], ["-", 1]], {}, "")
            self.store.read(other)  # from now on, `earlier` is only in a backup
        with self.assertRaises(NotFound):
            self.store.purge(self.id)  # it is not in the trash

        self.store.delete(self.id)
        self.assertEqual(self.store.purge(self.id), [alone])
        self.assertEqual({p.name for p in self.store.assets.iterdir()}, {shared, earlier})
        self.assertEqual(self.store.list(trash=True), [])
        self.assertEqual(self.store.read(other)["content"]["items"], [{"asset": shared}])

        self.store.delete(other)
        (self.store.trash / "notes").mkdir()  # not ours
        self.assertEqual(self.store.empty_trash(), sorted([shared, earlier]))
        self.assertEqual([p.name for p in self.store.trash.iterdir()], ["notes"])

    def test_pictures_are_kept_if_some_board_cannot_be_read(self):
        name = self.picture()
        self.store.save(self.id, 1, [["+", [{"asset": name}]]], {}, "")
        self.store.delete(self.id)
        backups = self.store.boards / self.store.create("Damaged", "")["id"] / "backups"
        backups.mkdir()
        (backups / "1.json.gz").write_bytes(b"not gzip")
        self.assertEqual(self.store.purge(self.id), [])
        self.assertEqual(self.store.list(trash=True), [])
        self.assertTrue(self.store.asset_path(name))

    def test_empty_folders_are_kept(self):
        self.store.create_folder("  Physics ")
        self.assertEqual(self.reopen().folders(), ["Maths", "Physics"])
        with self.assertRaises(Conflict):
            self.store.create_folder("Physics")
        with self.assertRaises(Invalid):
            self.store.create_folder("  ")

    def test_renaming_a_folder_moves_its_boards(self):
        trashed = self.store.create("Old", "Maths")["id"]
        self.store.delete(trashed)
        self.store.create_folder("Physics")
        with self.assertRaises(Conflict):
            self.store.rename_folder("Maths", "Physics")
        self.store.rename_folder("Maths", "Mathematics")
        self.assertEqual(self.store.folders(), ["Mathematics", "Physics"])
        self.assertEqual(self.store.list()[0]["folder"], "Mathematics")
        self.assertEqual(self.store.restore(trashed)["folder"], "Mathematics")

    def test_deleting_a_folder_keeps_its_boards(self):
        self.store.delete_folder("Maths")
        self.assertEqual(self.store.folders(), [])
        self.assertEqual(self.store.list()[0]["folder"], "")
        with self.assertRaises(NotFound):
            self.store.delete_folder("Maths")


class SafetyTest(StoreTestCase):
    def test_paths_cannot_leave_the_folder(self):
        for board_id in ("../x", "", "a" * 12, "..", "a/b"):
            with self.subTest(board_id=board_id), self.assertRaises(NotFound):
                self.store.read(board_id)
        with self.assertRaises(NotFound):
            self.store.asset_path("../settings.json")

    def test_svg_pictures_are_rejected(self):
        with self.assertRaises(Invalid):
            self.store.save_asset(b"<svg onload=alert(1)>")


if __name__ == "__main__":
    unittest.main()
