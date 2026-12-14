import sys, unittest, tempfile, json, hashlib
from pathlib import Path
from unittest.mock import patch, MagicMock

sys.path[:0] = ["runtime", "core"]
import engine, catalog


class Integrations(unittest.TestCase):
    def test_microsoft_flow_with_fixture(self):
        # No network and no real user data. Only verify provider interfaces.
        with patch.dict(engine.os.environ, {"SHD_MSA_ID": "test-id"}), patch.object(
            engine.requests, "post"
        ) as refresh, patch.object(
            engine.msa, "authenticate_with_xbl", return_value={"Token": "fixture"}
        ), patch.object(
            engine.msa,
            "authenticate_with_xsts",
            return_value={
                "Token": "example",
                "DisplayClaims": {"xui": [{"uhs": "example", "xid": "1"}]},
            },
        ), patch.object(
            engine.msa,
            "authenticate_with_minecraft",
            return_value={"access_token": "example"},
        ), patch.object(
            engine.msa, "get_profile", return_value={"id": "abc", "name": "Tester"}
        ):
            refresh.return_value.json.return_value = {
                "access_token": "fixture",
                "refresh_token": "new-fixture",
            }
            result = engine.oauth("Microsoft", "fixture")
            self.assertEqual(result["name"], "Tester")
            self.assertEqual(result["refresh"], "new-fixture")
            self.assertEqual(
                refresh.call_args.args[0],
                "https://login.microsoftonline.com/consumers/oauth2/v2.0/token",
            )

    def test_ely_profile_fixture(self):
        with patch.dict(
            engine.os.environ, {"SHD_ELY_ID": "example", "SHD_ELY_SECRET": "example"}
        ), patch.object(engine.requests, "post") as refresh, patch.object(
            engine.requests, "get"
        ) as who:
            refresh.return_value.json.return_value = {"access_token": "fixture"}
            who.return_value.json.return_value = {
                "username": "Demo",
                "uuid": "1234-5678",
            }
            result = engine.oauth("Ely.by", "fixture")
            self.assertEqual(result["id"], "12345678")
            self.assertEqual(result["refresh"], "fixture")
        # Публичный настольный клиент Ely.by без client_secret
        with patch.dict(
            engine.os.environ, {"SHD_ELY_ID": "shdwncraft"}, clear=False
        ), patch.object(engine.requests, "post") as refresh, patch.object(
            engine.requests, "get"
        ) as who:
            engine.os.environ.pop("SHD_ELY_SECRET", None)
            refresh.return_value.json.return_value = {"access_token": "fixture"}
            who.return_value.json.return_value = {
                "username": "DemoPublic",
                "uuid": "abcd-1234",
            }
            result = engine.oauth("Ely.by", "fixture")
            self.assertEqual(result["id"], "abcd1234")
            self.assertNotIn("client_secret", refresh.call_args.kwargs["data"])

    def test_cf_file(self):
        with patch.object(
            catalog,
            "api",
            return_value=[
                {
                    "fileName": "example.jar",
                    "releaseType": 1,
                    "downloadUrl": "https://mediafilez.forgecdn.net/example.jar",
                    "id": 2,
                    "hashes": [{"algo": 1, "value": "demo"}],
                    "dependencies": [{"relationType": 3, "modId": 3}],
                }
            ],
        ) as api:
            f = catalog.cf_file(123, None, "mod", {"mc": "1.21.1", "loader": "fabric"})
            self.assertEqual(f["deps"], [{"cf": 3}])
            self.assertEqual(api.call_args.args[1]["modLoaderType"], 4)

    def test_redirect(self):
        def response(status, dest=""):
            result = MagicMock()
            result.__enter__.return_value = result
            result.status_code = status
            result.headers = {"Location": dest}
            result.iter_content.return_value = [b"abc"]
            return result

        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "result.jar"
            url = "https://edge.forgecdn.net/file"
            hashes = {"sha512": hashlib.sha512(b"abc").hexdigest()}
            with patch.object(
                catalog.requests,
                "get",
                side_effect=[
                    response(302, "https://mediafilez.forgecdn.net/file"),
                    response(200),
                ],
            ):
                catalog.download(url, out, hashes)
                self.assertEqual(out.read_bytes(), b"abc")
            with patch.object(
                catalog.requests,
                "get",
                return_value=response(302, "https://example.org/file"),
            ) as get:
                with self.assertRaises(engine.Problem):
                    catalog.download(url, out, hashes)
                self.assertEqual(get.call_count, 1)
            with patch.object(catalog.requests, "get", return_value=response(200)):
                with self.assertRaises(engine.Problem):
                    catalog.download(url, out, {"sha512": "wrong"})
                self.assertEqual(out.read_bytes(), b"abc")
                self.assertEqual(len(list(Path(tmp).iterdir())), 1)

    def test_install_transaction(self):
        file = {
            "name": "new.jar",
            "ref": {"mr": "test", "version": "new"},
            "deps": [],
            "url": "fixture",
            "hashes": {},
        }

        def staging(url, path, hashes):
            path.parent.mkdir(exist_ok=True)
            path.write_bytes(b"new")

        with tempfile.TemporaryDirectory() as tmp, patch.object(
            catalog, "getfile", return_value=file
        ), patch.object(catalog, "download", side_effect=staging), patch.object(
            catalog, "progress"
        ):
            folder = Path(tmp) / "pack"
            mods = folder / "mods"
            mods.mkdir(parents=True)
            old = mods / "old.jar.disabled"
            old.write_bytes(b"old")
            new = mods / "new.jar"
            refs = {"mods/old.jar": {"mr": "test", "version": "old"}}
            catalog.save(folder, refs)

            def install():
                catalog.install_content(
                    folder, {"mr": "test"}, "mod", {"loader": "fabric"}
                )

            new.write_bytes(b"local")
            with self.assertRaises(engine.Problem):
                install()
            self.assertEqual(new.read_bytes(), b"local")
            new.unlink()
            with patch.object(catalog, "save", side_effect=OSError("fixture")):
                with self.assertRaises(OSError):
                    install()
            self.assertEqual(old.read_bytes(), b"old")
            self.assertEqual(catalog.records(folder), refs)
            self.assertEqual(list(mods.iterdir()), [old])
            install()
            self.assertFalse(old.exists())
            self.assertEqual((mods / "new.jar.disabled").read_bytes(), b"new")
            self.assertEqual(catalog.records(folder), {"mods/new.jar": file["ref"]})

    def test_mod_updates_and_rollback(self):
        v2 = {
            "name": "mod-2.0.jar",
            "ref": {"mr": "proj1", "version": "v2"},
            "deps": [],
            "url": "fixture",
            "hashes": {},
            "versionNumber": "2.0.0",
        }

        def staging(url, path, hashes):
            path.parent.mkdir(exist_ok=True)
            path.write_bytes(b"v2-bytes")

        with tempfile.TemporaryDirectory() as tmp, patch.object(
            catalog, "getfile", return_value=v2
        ), patch.object(catalog, "download", side_effect=staging), patch.object(
            catalog, "progress"
        ):
            root = Path(tmp)
            pack = {"id": "p1", "mc": "1.21.1", "loader": "fabric"}
            folder = root / "instances" / "p1"
            mods = folder / "mods"
            mods.mkdir(parents=True)
            (mods / "mod-1.0.jar").write_bytes(b"v1-bytes")
            catalog.save(folder, {"mods/mod-1.0.jar": {"mr": "proj1", "version": "v1"}})

            updates = catalog.check_updates(folder, pack)
            self.assertEqual(len(updates), 1)
            self.assertEqual(updates[0]["latestVersion"], "2.0.0")

            catalog.update_mods(root, folder, pack, updates)
            self.assertTrue((mods / "mod-2.0.jar").exists())
            self.assertFalse((mods / "mod-1.0.jar").exists())
            self.assertTrue(catalog.has_mod_rollback(root, "p1"))

            catalog.rollback_mods(root, folder, pack)
            self.assertTrue((mods / "mod-1.0.jar").exists())
            self.assertEqual((mods / "mod-1.0.jar").read_bytes(), b"v1-bytes")
            self.assertFalse((mods / "mod-2.0.jar").exists())
            self.assertFalse(catalog.has_mod_rollback(root, "p1"))

    def test_category_mapping(self):
        with patch.object(catalog, "api", return_value={"hits": []}) as api:
            catalog.search(
                dict(source="mr", type="modpack", query="", category="horror", sort="downloads", page=0)
            )
            params = api.call_args.args[1]
            self.assertEqual(params["query"], "horror")
            self.assertEqual(json.loads(params["facets"]), [["project_type:modpack"]])

            catalog.search(
                dict(source="mr", type="modpack", query="", category="rpg", sort="downloads", page=0)
            )
            params = api.call_args.args[1]
            self.assertEqual(params["query"], "rpg")
            self.assertEqual(json.loads(params["facets"]), [["project_type:modpack"]])

            catalog.search(
                dict(source="mr", type="modpack", query="", category="worldgen", sort="downloads", page=0)
            )
            params = api.call_args.args[1]
            self.assertEqual(params["query"], "exploration")
            self.assertEqual(
                json.loads(params["facets"]),
                [["project_type:modpack"], ["categories:adventure"]],
            )

            catalog.search(
                dict(source="mr", type="mod", query="mini", category="combat", sort="downloads", page=0)
            )
            params = api.call_args.args[1]
            self.assertEqual(params["query"], "mini pvp")
            self.assertEqual(json.loads(params["facets"]), [["project_type:mod"]])

        with patch.object(catalog, "api", return_value=[]) as api:
            catalog.search(
                dict(source="cf", type="modpack", query="", category="horror", sort="downloads", page=0)
            )
            self.assertEqual(api.call_args.args[1]["searchFilter"], "horror")
            self.assertTrue(api.call_args.args[2])

    def test_install_auto_dependencies(self):
        main_file = {
            "name": "create.jar",
            "ref": {"mr": "create", "version": "v1"},
            "deps": [
                {"mr": "already-lib"},
                {"mr": "missing-lib"},
            ],
            "url": "https://cdn.modrinth.com/data/create.jar",
            "hashes": {},
        }
        missing_file = {
            "name": "missing-lib.jar",
            "ref": {"mr": "missing-lib", "version": "v1"},
            "deps": [],
            "url": "https://cdn.modrinth.com/data/missing-lib.jar",
            "hashes": {},
        }

        def fake_getfile(ref, kind, p):
            return main_file if ref.get("mr") == "create" else missing_file

        def fake_download(url, path, hashes):
            path.parent.mkdir(exist_ok=True, parents=True)
            path.write_bytes(b"mod-jar")

        with tempfile.TemporaryDirectory() as tmp, patch.object(
            catalog, "getfile", side_effect=fake_getfile
        ) as gf, patch.object(
            catalog, "download", side_effect=fake_download
        ), patch.object(
            catalog, "progress"
        ):
            folder = Path(tmp) / "pack"
            mods = folder / "mods"
            mods.mkdir(parents=True)
            (mods / "already.jar").write_bytes(b"ok")
            catalog.save(folder, {"mods/already.jar": {"mr": "already-lib", "version": "v1"}})

            msg = catalog.install_content(
                folder, {"mr": "create"}, "mod", {"loader": "fabric", "mc": "1.21.1"}
            )
            self.assertEqual(msg, "Установлено: create.jar и 1 зависимость")
            self.assertTrue((mods / "create.jar").exists())
            self.assertTrue((mods / "missing-lib.jar").exists())
            self.assertEqual(gf.call_count, 2)


if __name__ == "__main__":
    unittest.main()
