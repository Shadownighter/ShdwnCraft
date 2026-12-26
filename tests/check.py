import sys, unittest, tempfile, json, zipfile
from pathlib import Path

sys.path[:0] = ["core", "runtime"]
import engine, catalog


class Test(unittest.TestCase):
    def test_java_download(self):
        import java_runtime, hashlib
        from unittest.mock import patch, MagicMock
        original = engine.mc.install.install_jvm_runtime
        with patch.object(engine, "game", side_effect=lambda d: engine.mc.install.install_jvm_runtime("test", "dir")):
            self.assertIsNone(engine.main({"cmd":"repair"}))
        self.assertIs(engine.mc.install.install_jvm_runtime, original)
        with tempfile.TemporaryDirectory() as tmp, patch.object(java_runtime.requests, "get") as get:
            response = get.return_value.__enter__.return_value
            response.is_redirect = False
            response.headers = {"Content-Length":"6"}
            response.iter_content.return_value = [b"abc", b"def"]
            report = MagicMock()
            url = "https://github.com/adoptium/test"
            java_runtime.download_temurin(url, hashlib.sha256(b"abcdef").hexdigest(), Path(tmp)/"runtime", report, 21)
            self.assertEqual(report.call_args.kwargs["percent"], 100)
            self.assertEqual(report.call_args.kwargs["current"], 6)
            with self.assertRaises(ValueError):
                java_runtime.download_temurin(url, "0"*64, Path(tmp)/"broken", report, 21)

    def test_shader_queue_target(self):
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as path:
            folder = Path(path) / "imported"
            folder.mkdir()
            item = {"ref": {"cf": "123"}, "name": "shader.zip"}
            def receive(meta, target):
                target.parent.mkdir(parents=True, exist_ok=True)
                with zipfile.ZipFile(target, "w") as z:
                    z.writestr("shaders/test.fsh", "test")
            with patch.object(catalog, "getfile", return_value=item) as getfile, patch.object(catalog, "receive_file", receive):
                catalog.install_content(folder, {"cf":"123"}, "shader", {}, lambda *args, **kwargs: None)
                getfile.assert_called_once_with({"cf":"123"}, "shader", {}, True)
            self.assertTrue(zipfile.is_zipfile(folder / "shaderpacks" / "shader.zip"))
            self.assertIn(("cf", "123"), catalog._installed_project_ids(folder))

    def test_import_runtime(self):
        for version, expected in [("1.16.5", 8), ("1.19.2", 17), ("1.20.4", 17), ("1.20.5", 21), ("26.1", 25)]:
            self.assertEqual(engine.game_java_major(version, {}), expected)
        with tempfile.TemporaryDirectory() as path:
            folder = Path(path)
            (folder / "mods").mkdir()
            with zipfile.ZipFile(folder / "mods" / "test.jar", "w") as jar:
                jar.writestr("fabric.mod.json", json.dumps({"depends": {"java": ">=21"}}))
            self.assertEqual(engine.mod_java_major(folder, "fabric", 17), 21)
            self.assertEqual(engine.mod_java_major(folder, "forge", 17), 17)
            self.assertEqual(engine.mod_java_major(folder, "vanilla", 17), 17)

    def test_detached_session_defaults(self):
        with tempfile.TemporaryDirectory() as path:
            root = Path(path)
            folder = root / "Новая сборка"
            folder.mkdir()
            (folder / "options.txt").write_bytes(b"before")
            class Session:
                def wait(self):
                    (folder / "options.txt").write_bytes(b"after")
                    (folder / "servers.dat").write_bytes(b"")
            engine.capture_after_exit(Session(), root, folder)
            defaults = root / "shared" / "player-defaults"
            self.assertEqual((defaults / "options.txt").read_bytes(), b"after")
            self.assertFalse((defaults / "servers.dat").exists())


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

    def test_export_light_and_full(self):
        with tempfile.TemporaryDirectory() as t:
            root = Path(t)
            f = root / "pack"
            (f / "mods").mkdir(parents=True)
            (f / "config").mkdir(parents=True)
            (f / "saves" / "World1").mkdir(parents=True)
            (f / "mods" / "local-mod.jar").write_bytes(b"jarbytes")
            (f / "config" / "sodium.json").write_text('{"fps":true}')
            (f / "saves" / "World1" / "level.dat").write_bytes(b"save")
            pack = {"name": "PackX", "mc": "1.21.1", "loader": "fabric", "build": "0.16.9"}

            light_out = root / "light.shdwn"
            msg_light = catalog.export_pack(f, light_out, pack, mode="light")
            self.assertIn("Конфигов: 1", msg_light)
            with zipfile.ZipFile(light_out) as z:
                names = set(z.namelist())
                self.assertIn("overrides/config/sodium.json", names)
                self.assertNotIn("overrides/mods/local-mod.jar", names)

            dest_light = root / "dest_light"
            dest_light.mkdir()
            catalog.unpack(light_out, dest_light)
            self.assertTrue((dest_light / "config" / "sodium.json").exists())

            full_out = root / "full.zip"
            msg_full = catalog.export_pack(f, full_out, pack, mode="full")
            self.assertIn("Полный архив", msg_full)
            dest_full = root / "dest_full"
            dest_full.mkdir()
            catalog.unpack(full_out, dest_full)
            self.assertEqual((dest_full / "mods" / "local-mod.jar").read_bytes(), b"jarbytes")
            self.assertFalse((dest_full / "saves").exists())

    def test_inspect_mods_compat_and_icon(self):
        png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
        with tempfile.TemporaryDirectory() as t:
            root = Path(t)
            folder = root / "inst"
            mods = folder / "mods"
            icons_dir = root / "icons"
            mods.mkdir(parents=True)

            with zipfile.ZipFile(mods / "create-good.jar", "w") as z:
                z.writestr(
                    "fabric.mod.json",
                    json.dumps(
                        {
                            "id": "create",
                            "name": "Create",
                            "icon": "assets/create/icon.png",
                            "depends": {"minecraft": "~1.21"},
                        }
                    ),
                )
                z.writestr("assets/create/icon.png", png_bytes)

            with zipfile.ZipFile(mods / "wrong-loader.jar", "w") as z:
                z.writestr(
                    "META-INF/mods.toml",
                    '[[mods]]\nmodId="someforge"\ndisplayName="Forge Mod"\n[[dependencies.someforge]]\nmodId="minecraft"\nversionRange="[1.20,1.21)"\n',
                )

            with zipfile.ZipFile(mods / "old-mc.jar", "w") as z:
                z.writestr(
                    "fabric.mod.json",
                    json.dumps(
                        {
                            "id": "oldmod",
                            "name": "OldMod",
                            "depends": {"minecraft": "1.19.2"},
                        }
                    ),
                )

            res = catalog.inspect_mods(
                folder,
                icons_dir,
                {"id": "p-123", "mc": "1.21.1", "loader": "fabric"},
            )
            self.assertTrue(res["files"]["create-good.jar"]["compatible"])
            self.assertFalse(res["files"]["wrong-loader.jar"]["compatible"])
            self.assertIn("Forge", res["files"]["wrong-loader.jar"]["reason"])
            self.assertFalse(res["files"]["old-mc.jar"]["compatible"])
            self.assertTrue(res["autoIconUpdated"])
            self.assertEqual((icons_dir / "auto-p-123.png").read_bytes(), png_bytes)

            # Дубликат modId в mods/
            with zipfile.ZipFile(mods / "create-dup.jar", "w") as z:
                z.writestr(
                    "fabric.mod.json",
                    json.dumps(
                        {
                            "id": "create",
                            "name": "Create",
                            "version": "6.0.1",
                            "depends": {"minecraft": "~1.21"},
                        }
                    ),
                )
            res_dup = catalog.inspect_mods(
                folder,
                icons_dir,
                {"id": "p-123", "mc": "1.21.1", "loader": "fabric"},
            )
            self.assertTrue(res_dup["files"]["create-good.jar"]["duplicate"])
            self.assertTrue(res_dup["files"]["create-dup.jar"]["duplicate"])
            self.assertEqual(res_dup["files"]["create-dup.jar"]["modVersion"], "6.0.1")

    def test_neoforge_versions_and_jvm_modes(self):
        nf_list = [
            "20.4.230",
            "20.4.237",
            "21.1.60",
            "21.1.77",
            "26.1.0.10",
            "26.1.0.25",
            "26.1.1.4",
        ]
        self.assertEqual(
            engine.neoforge_versions_for_mc("1.21.1", nf_list),
            ["21.1.77", "21.1.60"],
        )
        self.assertEqual(
            engine.neoforge_versions_for_mc("26.1", nf_list),
            ["26.1.0.25", "26.1.0.10"],
        )
        self.assertEqual(
            engine.neoforge_versions_for_mc("26.1.1", nf_list),
            ["26.1.1.4"],
        )
        self.assertEqual(engine.neoforge_versions_for_mc("26.9", nf_list), [])

        large_args = engine._parse_jvm_args("", 6144, "large", 21)
        self.assertIn("-Xmx6144M", large_args)
        self.assertIn("-XX:+UseG1GC", large_args)
        smooth_args = engine._parse_jvm_args("", 8192, "smooth", 21)
        self.assertIn("-XX:+UseZGC", smooth_args)
        smooth_j17 = engine._parse_jvm_args("", 4096, "smooth", 17)
        self.assertIn("-XX:+UseG1GC", smooth_j17)


if __name__ == "__main__":
    unittest.main()
