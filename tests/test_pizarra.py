import gzip
import http.client
import json
import os
import sys
import tempfile
import threading
import unittest
from pathlib import Path

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from pizarra import almacen as A  # noqa: E402
from pizarra.servidor import crear_servidor  # noqa: E402

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 20


class TestAlmacen(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.a = A.Almacen(self.tmp.name)
        self.id = self.a.crear("Álgebra", "Mates")["id"]

    def tearDown(self):
        self.tmp.cleanup()

    def items(self, a=None):
        return (a or self.a).leer(self.id)["contenido"]["items"]

    def test_diario(self):
        m = self.a.guardar(self.id, 1, [["+", ["a", "b", "c"]]], {"fondo": "rayas"}, "k1")
        m = self.a.guardar(self.id, m["rev"], [["=", 1], ["-", 1], ["+", ["x"]], ["=", 1]], {}, "k2")
        b = A.Almacen(self.tmp.name)  # como si se reiniciara el programa sin cerrar bien
        self.assertEqual(self.items(b), ["a", "x", "c"])
        self.assertEqual(b.leer(self.id)["rev"], m["rev"])
        self.assertEqual(b.leer(self.id)["contenido"]["fondo"], "rayas")

    def test_repetir_envio_no_duplica(self):
        self.a.guardar(self.id, 1, [["+", ["a"]]], {}, "k")
        self.a.guardar(self.id, 1, [["+", ["a"]]], {}, "k")
        self.assertEqual(self.items(), ["a"])

    def test_conflicto_y_cambio_invalido(self):
        self.a.guardar(self.id, 1, [["+", ["a"]]], {}, "k")
        with self.assertRaises(A.Conflicto):
            self.a.guardar(self.id, 1, [["+", ["b"]]], {}, "otra")
        for ops in ([["=", 5]], [["-", -1]], [["+", ["b"]]], [["?", 1]], [3], "x"):
            with self.assertRaises(A.Invalido):
                self.a.guardar(self.id, 2, ops, {}, "z")
        self.assertEqual(self.items(), ["a"])

    def test_apagon_a_media_linea(self):
        self.a.guardar(self.id, 1, [["+", ["a"]]], {}, "k")
        with open(Path(self.tmp.name) / "tableros" / self.id / "cambios.jsonl", "ab") as f:
            f.write(b'{"rev":3,"ops":[["=",1],["+",["b')
        b = A.Almacen(self.tmp.name)
        self.assertEqual(self.items(b), ["a"])
        b.guardar(self.id, 2, [["=", 1], ["+", ["c"]]], {}, "k2")
        self.assertEqual(self.items(b), ["a", "c"])

    def test_apagon_entre_volcar_y_vaciar_diario(self):
        self.a.guardar(self.id, 1, [["+", ["a"]]], {}, "k")
        diario = Path(self.tmp.name) / "tableros" / self.id / "cambios.jsonl"
        copia = diario.read_bytes()
        self.items()
        diario.write_bytes(copia)
        self.assertEqual(self.items(A.Almacen(self.tmp.name)), ["a"])

    def test_diario_grande_se_vuelca_y_deja_copia(self):
        A.MAX_DIARIO, antes = 10, A.MAX_DIARIO
        try:
            self.a.guardar(self.id, 1, [["+", ["a"]]], {}, "k")
        finally:
            A.MAX_DIARIO = antes
        d = Path(self.tmp.name) / "tableros" / self.id
        self.assertFalse((d / "cambios.jsonl").exists())
        self.assertEqual(json.loads((d / "tablero.json").read_text())["items"], ["a"])
        copias = list((d / "copias").glob("*.gz"))
        self.assertEqual(json.loads(gzip.decompress(copias[0].read_bytes()))["items"], [])

    def test_papelera_y_duplicar(self):
        self.a.guardar(self.id, 1, [["+", ["a"]]], {}, "k")
        d = self.a.duplicar(self.id)
        self.assertEqual(self.a.leer(d["id"])["contenido"]["items"], ["a"])
        self.a.borrar(self.id)
        with self.assertRaises(A.NoExiste):
            self.a.leer(self.id)
        self.assertEqual([m["id"] for m in self.a.listar(papelera=True)], [self.id])
        self.a.restaurar(self.id)
        self.assertEqual(self.items(), ["a"])

    def test_rutas_malas(self):
        for id in ("../x", "", "a" * 12, "..", "a/b"):
            with self.assertRaises(A.NoExiste):
                self.a.leer(id)
        with self.assertRaises(A.NoExiste):
            self.a.ruta_imagen("../ajustes.json")
        with self.assertRaises(A.Invalido):
            self.a.guardar_imagen(b"<svg onload=alert(1)>")


class TestServidor(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.srv = crear_servidor(cls.tmp.name, 0)
        cls.puerto = cls.srv.server_address[1]
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.srv.server_close()
        cls.tmp.cleanup()

    def pedir(self, metodo, ruta, cuerpo=None, **cab):
        c = http.client.HTTPConnection("127.0.0.1", self.puerto, timeout=5)
        c.request(metodo, ruta, cuerpo, {k.replace("_", "-"): v for k, v in cab.items()})
        r = c.getresponse()
        datos = r.read()
        c.close()
        return r.status, datos, r

    def test_ciclo(self):
        e, d, _ = self.pedir("POST", "/api/pizarras", b'{"nombre":"Hola"}')
        self.assertEqual(e, 201)
        id = json.loads(d)["id"]
        cambio = {"rev": 1, "clave": "k", "ops": [["+", [{"id": "1"}]]], "resto": {"version": 1}}
        self.assertEqual(self.pedir("PUT", f"/api/pizarras/{id}", json.dumps(cambio).encode())[0], 200)
        cambio["clave"] = "k2"
        self.assertEqual(self.pedir("PUT", f"/api/pizarras/{id}", json.dumps(cambio).encode())[0], 409)
        self.assertEqual(len(json.loads(self.pedir("GET", f"/api/pizarras/{id}")[1])["contenido"]["items"]), 1)

    def test_imagen(self):
        img = json.loads(self.pedir("POST", "/api/imagenes", PNG)[1])["id"]
        e, d, r = self.pedir("GET", f"/imagenes/{img}")
        self.assertEqual((e, d, r.getheader("Content-Type")), (200, PNG, "image/png"))
        self.assertEqual(self.pedir("POST", "/api/imagenes", b"<svg/>")[0], 400)

    def test_otras_webs_no_entran(self):
        self.assertEqual(self.pedir("GET", "/api/pizarras", Host="malo.example")[0], 403)
        self.assertEqual(self.pedir("POST", "/api/pizarras", b"{}", Origin="https://malo.example")[0], 403)
        self.assertEqual(self.pedir("GET", "/api/pizarras", Sec_Fetch_Site="cross-site")[0], 403)
        self.assertEqual(self.pedir("GET", "/api/pizarras", Origin=f"http://localhost:{self.puerto}")[0], 200)

    def test_no_sale_de_la_carpeta(self):
        for r in ("/../servidor.py", "/%2e%2e/servidor.py", "/js/../../almacen.py", "/imagenes/..%2fajustes.json"):
            self.assertEqual(self.pedir("GET", r)[0], 404, r)
        self.assertEqual(self.pedir("GET", "/")[0], 200)


if __name__ == "__main__":
    unittest.main()
