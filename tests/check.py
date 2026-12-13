import sys, unittest, tempfile, json, zipfile
from pathlib import Path

sys.path[:0] = ["core", "runtime"]
import engine, catalog


class Test(unittest.TestCase):
    def test_names(self):
        for n in [
            "../a",
            "C:/test",
            "mods/../x",
            "mods/a:b",
            "/abs",
            "mods/CON.jar",
            "mods/a.",
            "mods/x.exe",
            "mods/a\\b.jar",
            "options.txt",
        ]:
            with self.assertRaises(engine.Problem):
                catalog.content_path(n)
        self.assertEqual(catalog.content_path("mods/a.jar"), "mods/a.jar")

    def test_roundtrip(self):
        with tempfile.TemporaryDirectory() as t:
            root = Path(t)
            f = root / "one"
            f.mkdir()
            (f / "private.txt").write_text("private")
            out = root / "out.shdwn"
            data = {
                "name": "Тест",
                "mc": "1.20.1",
                "loader": "fabric",
                "build": "0.16.10",
                "java": "private",
            }
            catalog.export_pack(f, out, data)
            dest = root / "two"
            dest.mkdir()
            r = catalog.unpack(out, dest)
            self.assertEqual(r["name"], "Тест")
            self.assertNotIn("private", zipfile.ZipFile(out).read("shdwn.json").decode())

    def test_mr_and_inspect(self):
        with tempfile.TemporaryDirectory() as t:
            root = Path(t)
            archive = root / "test.mrpack"
            with zipfile.ZipFile(archive, "w") as z:
                z.writestr(
                    "modrinth.index.json",
                    json.dumps(
                        dict(
                            name="Modpack",
                            files=[],
                            dependencies={"minecraft": "1.21", "fabric-loader": "0.16.8"},
                        )
                    ),
                )
                z.writestr("overrides/config/test.toml", "enabled = true")
                z.writestr("overrides/forbidden.exe", "x")
            preview = catalog.inspect_archive(archive)
            self.assertEqual(preview["format"], "mrpack")
            self.assertEqual(preview["loader"], "fabric")
            self.assertEqual(preview["overrideCount"], 1)
            self.assertEqual(preview["skippedCount"], 1)
            r = catalog.unpack(archive, root)
            self.assertEqual(r["build"], "0.16.8")
            self.assertEqual(r["skipped"], 1)
            self.assertTrue((root / "config/test.toml").exists())
            self.assertFalse((root / "forbidden.exe").exists())

    def test_cf(self):
        with tempfile.TemporaryDirectory() as t:
            root = Path(t)
            archive = root / "test.zip"
            with zipfile.ZipFile(archive, "w") as z:
                z.writestr(
                    "manifest.json",
                    json.dumps(
                        dict(
                            name="CF",
                            files=[],
                            minecraft={
                                "version": "1.20.1",
                                "modLoaders": [{"id": "forge-47.3.0", "primary": True}],
                            },
                        )
                    ),
                )
            self.assertEqual(catalog.unpack(archive, root)["loader"], "forge")

    def test_offline(self):
        self.assertEqual(
            engine.offline("Shadownighter")["id"], engine.offline("Shadownighter")["id"]
        )
        self.assertEqual(
            set(engine.mc.mod_loader.list_mod_loader()),
            {"forge", "neoforge", "fabric", "quilt"},
        )

    def test_block(self):
        with self.assertRaises(engine.Problem):
            catalog.download("http://example.org/external", Path("unused"), {})


if __name__ == "__main__":
    unittest.main()
