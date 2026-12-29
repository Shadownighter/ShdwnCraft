import sys, unittest, tempfile, json, hashlib, io, zipfile
from pathlib import Path
from unittest.mock import patch, MagicMock

sys.path[:0] = ["runtime", "core"]
import engine, catalog


class Integrations(unittest.TestCase):
    def test_featured_respects_source_and_survives_provider_failure(self):
        def fetch(d, quick):
            self.assertEqual(d["type"], "modpack")
            self.assertTrue(quick)
            if d["source"] == "cf":
                raise catalog.Problem("offline")
            return [dict(source="mr", gallery="art", key=d["category"] or d["sort"])]
        with patch.object(catalog, "search", side_effect=fetch) as request:
            items = catalog.featured_modpacks()
            self.assertEqual([i["key"] for i in items], ["downloads","optimization","newest"])
            request.reset_mock()
            catalog.featured_modpacks("mr")
            self.assertTrue(all(c.args[0]["source"] == "mr" for c in request.call_args_list))

    def test_cover_matches_modpack_only_and_prefers_full_image(self):
        full = "https://media.forgecdn.net/attachments/1/2/art.png"
        def api(path, params, cf=False, quick=False):
            self.assertTrue(quick)
            if cf:
                self.assertEqual(params["classId"], 4471)
                self.assertEqual(params["searchFilter"], "Sky-Test")
                return [dict(id=123, name="Sky Test", summary="", downloadCount=5,
                             screenshots=[dict(url=full, thumbnailUrl="small")])]
            self.assertIn(["project_type:modpack"], json.loads(params["facets"]))
            return {"hits":[dict(project_id="abc",title="Sky Test Plus",description="",
                                 downloads=4,featured_gallery="wrong")]}
        with patch.object(catalog, "api", side_effect=api):
            self.assertEqual(catalog.find_pack_covers("Sky-Test (1)"), [full])

    def test_cover_ambiguity_and_network_failure(self):
        def search(d, quick):
            return [dict(name="Test Pack", author=d["source"], gallery="cover")]
        with patch.object(catalog,"search",side_effect=search):
            self.assertEqual(catalog.find_pack_covers("Test Pack"), [])
        with patch.object(catalog,"search",side_effect=catalog.Problem("offline")) as request:
            self.assertEqual(catalog.find_pack_covers("1.16.5"), [])
            request.assert_not_called()
            self.assertEqual(catalog.find_pack_covers("Test Pack"), [])
        def partial(d, quick):
            if d["source"] == "cf":
                raise catalog.Problem("offline")
            return [dict(name="Test Pack", gallery="mr-art")]
        with patch.object(catalog,"search",side_effect=partial):
            self.assertEqual(catalog.find_pack_covers("TEST PACK"), ["mr-art"])

    def test_archive_and_folder_infer_forge_from_jar(self):
        with tempfile.TemporaryDirectory() as root:
            root = Path(root)
            jar = io.BytesIO()
            with zipfile.ZipFile(jar, "w") as mod:
                mod.writestr("META-INF/mods.toml", """
[[mods]]
modId = "sample"
[[dependencies.sample]]
modId = "minecraft"
versionRange = "[1.19.2,1.20)"
""")
            archive = root / "Pack.zip"
            with zipfile.ZipFile(archive, "w") as bundle:
                bundle.writestr("Pack/mods/sample.jar", jar.getvalue())
                bundle.writestr("Pack/mods/fabric-mc1.20.1.jar", b"filename fallback")
                bundle.writestr("Pack/mods/other-forge-1.19.2.jar", b"filename fallback")
            folder = root / "imported"
            folder.mkdir()
            for profile in (catalog.inspect_archive(archive), catalog.unpack(archive, folder),
                            catalog.infer_mod_profile(catalog.folder_mod_samples(folder))):
                self.assertEqual((profile["mc"], profile["loader"]), ("1.19.2", "forge"))

    def test_compatible_vanilla_mod_search_skips_providers(self):
        with patch.object(catalog, "api") as api:
            for source in ("mr", "cf"):
                query = dict(type="mod", source=source, query="", compatibleOnly=True,
                             pack=dict(mc="1.19.2", loader="vanilla"))
                self.assertEqual(catalog.search(query), [])
            api.assert_not_called()

    def test_project_details(self):
        pack = dict(id="old", dir="novyy", mc="1.21", loader="fabric")
        body = "https://youtu.be/01234567890 https://youtube.com/embed/01234567890 https://youtube.com/watch?v=abcdefghijk"
        with tempfile.TemporaryDirectory() as root:
            for source, data in [
                ("mr", [dict(body=body), [dict(id="xyz", game_versions=["1.21"], loaders=["fabric"], files=[dict(filename="a.jar")])]]),
                ("cf", [dict(links={}), body, [dict(id=123, gameVersions=["1.21","Fabric"], fileName="a.jar", downloadUrl="https://example.com")]])
            ]:
                with patch.object(catalog,"api",side_effect=data):
                    result = catalog.process(dict(root=root, cmd="projectDetails", source=source, type="mod", key="123", pack=pack))
                    self.assertEqual(len(result["videos"]),2)
                    self.assertTrue(result["versions"][0]["compatible"])
                    self.assertEqual(result["versions"][0]["fileName"],"a.jar")

    def test_batch_reuses_installed_project(self):
        with tempfile.TemporaryDirectory() as root:
            folder = Path(root)/"instances"/"mir"
            folder.mkdir(parents=True)
            (folder/"a.jar").write_bytes(b"a")
            catalog.save(folder,{"a.jar":{"mr":"lib"}})
            request = dict(root=root,cmd="install",pack=dict(id="old",dir="mir"),source="mr",key="lib",type="mod",batch=True)
            with patch.object(catalog,"install_content") as install:
                self.assertEqual(catalog.process(request),"Уже установлено")
                install.assert_not_called()
                catalog.process(dict(request,key="other",versionId="chosen"))
                self.assertEqual(install.call_args.args[1],{"mr":"other","version":"chosen"})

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

    def test_all_sources_match_and_failure(self):
        def rows(d, quick):
            if d["source"] == "mr":
                return [dict(source="mr",key="abc",name="Same",count=1)]
            return [dict(source="cf",key="1234",name="Same",count=3,fingerprints=["a"])]
        with patch.object(catalog,"search",side_effect=rows), patch.object(catalog,"quick_request") as request:
            request.return_value.status_code=200
            request.return_value.json.return_value={}
            result=catalog.combined_search({"sort":"downloads"})
            self.assertEqual([x["count"] for x in result["rows"]],[3,1])
            request.return_value.json.return_value={"a":{"project_id":"abc"}}
            merged=catalog.combined_search({})["rows"]
            self.assertEqual(len(merged),1)
            self.assertEqual(merged[0]["alternative"]["key"],"1234")
        def offline(d, quick):
            if d["source"]=="cf":
                raise catalog.Problem("offline")
            return rows(d,quick)
        with patch.object(catalog,"search",side_effect=offline):
            result=catalog.combined_search({})
            self.assertEqual(result["failed"],["CurseForge"])
            self.assertEqual(result["rows"][0]["source"],"mr")

    def test_recommend_stable_and_downloadable(self):
        files=[dict(id=3,releaseType=1,downloadUrl=None), dict(id=2,releaseType=2,downloadUrl="beta"),
               dict(id=1,releaseType=1,downloadUrl="release")]
        with patch.object(catalog,"catalog_target_files",return_value=files):
            self.assertEqual(catalog.recommend(dict(source="cf",key="12"),{})["versionId"],"1")

    def test_manual_verification(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp)
            bad,good=folder/"bad",folder/"good"
            good.write_bytes(b"correct")
            bad.write_bytes(b"bad")
            ref=dict(name="mod.jar",url=None,ref=dict(cf=1,file=2),hashes={"sha1":hashlib.sha1(b"correct").hexdigest()})
            data="".join(json.dumps(str(f))+"\n" for f in (bad,good))
            with patch.object(sys,"stdin") as stdin, patch.object(catalog,"event") as event, patch.object(catalog,"progress"):
                stdin.buffer=io.BytesIO(data.encode())
                catalog.receive_file(ref,folder/"mod.jar")
                self.assertEqual(event.call_count,2)
                self.assertEqual((folder/"mod.jar").read_bytes(),b"correct")

    def test_cf_worker(self):
        query = dict(source="cf", type="mod", query="AppleSkin", pack={"mc":"1.20.1","loader":"forge"})
        with patch.object(catalog.requests, "get") as get:
            get.return_value.status_code = 200
            get.return_value.json.return_value = {"data":[]}
            self.assertEqual(catalog.search(query), [])
            self.assertEqual(get.call_args.args[0], catalog.CF + "mods/search")
            self.assertTrue(catalog.CF.endswith(".workers.dev/v1/"))
            self.assertEqual(set(get.call_args.kwargs["headers"]), {"User-Agent"})
            self.assertEqual(get.call_args.kwargs["params"]["modLoaderType"], 1)
            self.assertEqual(get.call_args.kwargs["params"]["gameVersion"], "1.20.1")
            get.return_value.status_code = 403
            with self.assertRaisesRegex(catalog.Problem, "ID"):
                catalog.search(query)
        project = dict(id=248787, name="AppleSkin", gameId=432, classId=6, summary="", downloadCount=1)
        with patch.object(catalog, "api", side_effect=[project, [{"id":1}]]) as api:
            self.assertEqual(catalog.search(dict(query, query="#248787"))[0]["name"], "AppleSkin")
            self.assertEqual(api.call_args_list[0].args[0], "mods/248787")
            self.assertEqual(api.call_args_list[1].args[0], "mods/248787/files")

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

    def test_background_status_checks(self):
        pack = dict(mc="1.20.1", loader="fabric")
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder / "mods").mkdir()
            (folder / "mods/current.jar").write_bytes(b"current")
            sha = hashlib.sha1(b"current").hexdigest()
            version = dict(project_id="project", id="release1", loaders=["fabric"],
                           game_versions=["1.20.1"], date_published="2025", version_type="release")
            for candidate, expected in [(version,"current"),
                                        (dict(version, id="beta", date_published="2026", version_type="beta"),"failed"),
                                        (dict(version, loaders=["forge"]),"failed")]:
                with patch.object(catalog, "_modrinth_hashes", side_effect=[{sha:version},{sha:candidate}]):
                    result = catalog.check_updates(folder, pack, report=True, automatic=True)
                self.assertEqual(result["statuses"]["current.jar"], expected)
                self.assertFalse(result["updates"])
            with patch.object(catalog, "_modrinth_hashes", side_effect=catalog.Problem("offline")):
                result = catalog.check_updates(folder, pack, report=True, automatic=True)
            self.assertEqual(result["statuses"]["current.jar"], "failed")
            self.assertFalse((folder / ".shdwn.json").exists())

    def test_transferred_mods(self):
        pack = dict(mc="1.20.1", loader="fabric", id="p")
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            mods = folder / "mods"
            mods.mkdir()
            older = mods / "renamed.jar.disabled"
            older.write_bytes(b"original")
            (mods / "unknown.jar").write_bytes(b"unmatched")
            digest = hashlib.sha1(older.read_bytes()).hexdigest()
            current = {digest: dict(project_id="abc", id="v1", date_published="2024")}
            latest = {digest: dict(project_id="abc", id="v2", date_published="2025",
                                   version_type="release", version_number="2", loaders=["fabric"],
                                   game_versions=["1.20.1"], files=[dict(primary=True, filename="new.jar")])}
            with patch.object(catalog, "_modrinth_hashes", side_effect=[current, latest]):
                result = catalog.check_updates(folder, pack, report=True)
            self.assertEqual((result["checked"], result["total"]), (1, 2))
            self.assertTrue(result["updates"][0]["disabled"])
            self.assertEqual(result["statuses"], {"renamed.jar.disabled":"update", "unknown.jar":"unknown"})
            self.assertEqual(catalog.records(folder)["mods/renamed.jar"]["mr"], "abc")
            older.write_bytes(b"replaced")
            with self.assertRaises(catalog.Problem):
                catalog.update_mods(folder, folder, pack, result["updates"])
            self.assertEqual(older.read_bytes(), b"replaced")

    def test_transferred_curseforge_requires_matching_hash(self):
        pack = dict(mc="1.20.1", loader="forge")
        with patch.object(catalog, "_read_jar_meta", return_value={"modName":"Shared"}), patch.object(
            catalog, "api", side_effect=[[{"id":12}, {"id":13}], [{"id":4, "hashes":{"sha1":"wrong"}}], [{"id":5, "hashes":{"sha1":"correct"}}]]):
            ref = catalog._curseforge_match(None, "correct", pack)
            self.assertEqual(ref["cf"], 13)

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


    def test_validate_mod_files(self):
        import zipfile

        def make_jar(path: Path, entries: dict[str, str]):
            with zipfile.ZipFile(path, "w") as z:
                for k, v in entries.items():
                    z.writestr(k, v)

        with tempfile.TemporaryDirectory() as tmp:
            t = Path(tmp)
            fab = t / "fab-1.20.1.jar"
            make_jar(
                fab,
                {
                    "fabric.mod.json": json.dumps(
                        {
                            "schemaVersion": 1,
                            "id": "examplefab",
                            "version": "1.0.0",
                            "depends": {"minecraft": "~1.20.1"},
                        }
                    )
                },
            )
            fab_range = t / "fab-range.jar"
            make_jar(
                fab_range,
                {
                    "fabric.mod.json": json.dumps(
                        {
                            "schemaVersion": 1,
                            "id": "fabrange",
                            "version": "1.2.0",
                            "depends": {"minecraft": ">=1.20.1 <1.21"},
                        }
                    )
                },
            )
            fab_116x = t / "fab-116x.jar"
            make_jar(
                fab_116x,
                {
                    "fabric.mod.json": json.dumps(
                        {
                            "schemaVersion": 1,
                            "id": "fab116",
                            "version": "1.0.0",
                            "depends": {"minecraft": "1.16.x"},
                        }
                    )
                },
            )
            forge_116 = t / "forge-1.16.5.jar"
            make_jar(
                forge_116,
                {
                    "META-INF/mods.toml": (
                        'modLoader="javafml"\n'
                        '[[mods]]\nmodId="exforge"\nversion="1.0.0"\n'
                        '[[dependencies.exforge]]\nmodId="minecraft"\nversionRange="[1.16.5,1.17)"\n'
                    )
                },
            )
            neo_1211 = t / "neo-1.21.1.jar"
            make_jar(
                neo_1211,
                {
                    "META-INF/neoforge.mods.toml": (
                        'modLoader="javafml"\n'
                        '[[mods]]\nmodId="exneo"\nversion="1.0.0"\n'
                        '[[dependencies.exneo]]\nmodId="minecraft"\nversionRange="[1.21.1]"\n'
                    )
                },
            )
            legacy_112 = t / "legacy-1.12.2.jar"
            make_jar(
                legacy_112,
                {
                    "mcmod.info": json.dumps(
                        [{"modid": "exold", "name": "ExOld", "version": "1.0", "mcversion": "1.12.2"}]
                    )
                },
            )
            plain_jar = t / "not-a-mod.jar"
            make_jar(plain_jar, {"META-INF/MANIFEST.MF": "Manifest-Version: 1.0\n"})
            broken_jar = t / "broken.jar"
            broken_jar.write_bytes(b"not-a-zip")

            # Vanilla rejects everything
            r_van = catalog.validate_mod_files([str(fab)], {"loader": "vanilla", "mc": "1.20.1"})
            self.assertFalse(r_van[0]["ok"])
            self.assertIn("Vanilla", r_van[0]["reason"])

            # Fabric mod accepted on Fabric & Quilt, rejected on Forge
            self.assertTrue(catalog.validate_mod_files([str(fab)], {"loader": "fabric", "mc": "1.20.1"})[0]["ok"])
            self.assertTrue(catalog.validate_mod_files([str(fab)], {"loader": "quilt", "mc": "1.20.1"})[0]["ok"])
            r_fab_on_forge = catalog.validate_mod_files([str(fab)], {"loader": "forge", "mc": "1.20.1"})
            self.assertFalse(r_fab_on_forge[0]["ok"])
            self.assertIn("Fabric", r_fab_on_forge[0]["reason"])
            self.assertIn("Forge", r_fab_on_forge[0]["reason"])

            # SemVer ranges
            self.assertTrue(catalog.validate_mod_files([str(fab_range)], {"loader": "fabric", "mc": "1.20.4"})[0]["ok"])
            self.assertFalse(catalog.validate_mod_files([str(fab_range)], {"loader": "fabric", "mc": "1.21"})[0]["ok"])
            self.assertTrue(catalog.validate_mod_files([str(fab_116x)], {"loader": "fabric", "mc": "1.16.5"})[0]["ok"])
            self.assertFalse(catalog.validate_mod_files([str(fab_116x)], {"loader": "fabric", "mc": "1.17.1"})[0]["ok"])

            # Forge Maven range
            self.assertTrue(catalog.validate_mod_files([str(forge_116)], {"loader": "forge", "mc": "1.16.5"})[0]["ok"])
            self.assertFalse(catalog.validate_mod_files([str(forge_116)], {"loader": "forge", "mc": "1.20.1"})[0]["ok"])
            self.assertFalse(catalog.validate_mod_files([str(forge_116)], {"loader": "fabric", "mc": "1.16.5"})[0]["ok"])

            # NeoForge
            self.assertTrue(catalog.validate_mod_files([str(neo_1211)], {"loader": "neoforge", "mc": "1.21.1"})[0]["ok"])
            self.assertFalse(catalog.validate_mod_files([str(neo_1211)], {"loader": "neoforge", "mc": "1.21.4"})[0]["ok"])

            # Legacy Forge mcmod.info
            self.assertTrue(catalog.validate_mod_files([str(legacy_112)], {"loader": "forge", "mc": "1.12.2"})[0]["ok"])
            self.assertFalse(catalog.validate_mod_files([str(legacy_112)], {"loader": "forge", "mc": "1.20.1"})[0]["ok"])

            # Broken / non-mod jar
            for bad in (plain_jar, broken_jar):
                rb = catalog.validate_mod_files([str(bad)], {"loader": "fabric", "mc": "1.20.1"})
                self.assertFalse(rb[0]["ok"])
                self.assertIn("не является модом", rb[0]["reason"])

            # Mixed batch
            rmix = catalog.validate_mod_files([str(fab), str(forge_116)], {"loader": "fabric", "mc": "1.20.1"})
            self.assertEqual([x["ok"] for x in rmix], [True, False])

    def test_microsoft_device_code_and_errors(self):
        class FakeResp:
            def __init__(self, ok, data, status_code=200):
                self.ok = ok
                self.status_code = status_code
                self._data = data
                self.content = b"{}"

            def json(self):
                return self._data

        with patch.dict(engine.os.environ, {}, clear=True):
            self.assertEqual(engine.ms_client_id(), "")
            engine.os.environ["SHD_MSA_ID"] = "test-id"
            self.assertEqual(engine.ms_client_id(), "test-id")
        with patch.dict(engine.os.environ, {"SHDWNCRAFT_MS_CLIENT_ID": "override-id"}):
            self.assertEqual(engine.ms_client_id(), "override-id")

        # 1. Successful device code flow (pending -> ok)
        post_seq = [
            FakeResp(
                True,
                {
                    "device_code": "dc-1",
                    "user_code": "ABCD-1234",
                    "verification_uri": "https://www.microsoft.com/link",
                    "expires_in": 600,
                    "interval": 1,
                },
            ),
            FakeResp(False, {"error": "authorization_pending"}, status_code=400),
            FakeResp(True, {"access_token": "msa-tok", "refresh_token": "msa-ref"}),
        ]
        with patch.dict(engine.os.environ, {"SHDWNCRAFT_MS_CLIENT_ID": "test-id"}), patch.object(
            engine.requests, "post", side_effect=post_seq
        ), patch.object(engine.time, "sleep"), patch.object(engine, "event") as ev, patch.object(
            engine, "progress"
        ), patch.object(
            engine.msa, "authenticate_with_xbl", return_value={"Token": "xbl-tok"}
        ), patch.object(
            engine.msa,
            "authenticate_with_xsts",
            return_value={"Token": "xsts-tok", "DisplayClaims": {"xui": [{"uhs": "u1", "xid": "x1"}]}},
        ), patch.object(
            engine.msa, "authenticate_with_minecraft", return_value={"access_token": "mc-tok"}
        ), patch.object(
            engine.msa, "get_profile", return_value={"id": "uuid1", "name": "PlayerOne"}
        ):
            res = engine.oauth("Microsoft")
            self.assertEqual(res["name"], "PlayerOne")
            self.assertEqual(res["refresh"], "msa-ref")
            ev.assert_called_once()
            self.assertEqual(ev.call_args.kwargs["deviceAuth"]["code"], "ABCD-1234")

        # 2. XSTS child account error (2148916238) and missing Xbox (2148916233)
        for xerr, expected in (
            (2148916238, "Детский аккаунт Xbox"),
            (2148916233, "нет профиля Xbox"),
        ):
            with patch.dict(engine.os.environ, {"SHD_MSA_ID": "test-id"}), patch.object(
                engine.requests,
                "post",
                return_value=FakeResp(True, {"access_token": "tok", "refresh_token": "ref"}),
            ), patch.object(engine.msa, "authenticate_with_xbl", return_value={"Token": "xbl"}), patch.object(
                engine.msa, "authenticate_with_xsts", return_value={"XErr": xerr}
            ):
                with self.assertRaises(engine.Problem) as ctx:
                    engine.oauth("Microsoft", "old-ref")
                self.assertIn(expected, str(ctx.exception))

        # 3. Mojang 401/403 (unapproved Azure Client ID)
        for status in (401, 403):
            with patch.object(
                engine.requests,
                "post",
                return_value=FakeResp(False, {"error": "FORBIDDEN"}, status_code=status),
            ):
                with self.assertRaises(engine.Problem) as ctx:
                    engine._login_minecraft_xbox("u1", "xsts")
                self.assertIn("ещё не одобрен Mojang", str(ctx.exception))

        # 4. Missing Minecraft Java Edition license
        with patch.dict(engine.os.environ, {"SHD_MSA_ID": "test-id"}), patch.object(
            engine.requests,
            "post",
            return_value=FakeResp(True, {"access_token": "tok", "refresh_token": "ref"}),
        ), patch.object(engine.msa, "authenticate_with_xbl", return_value={"Token": "xbl"}), patch.object(
            engine.msa,
            "authenticate_with_xsts",
            return_value={"Token": "xsts", "DisplayClaims": {"xui": [{"uhs": "u1", "xid": "x1"}]}},
        ), patch.object(
            engine.msa, "authenticate_with_minecraft", return_value={"access_token": "mc"}
        ), patch.object(
            engine.msa, "get_profile", return_value={"error": "NOT_FOUND"}
        ):
            with self.assertRaises(engine.Problem) as ctx:
                engine.oauth("Microsoft", "old-ref")
            self.assertIn("не куплена лицензия", str(ctx.exception))

        # 5. Network error
        with patch.dict(engine.os.environ, {"SHD_MSA_ID": "test-id"}), patch.object(
            engine.requests, "post", side_effect=engine.requests.ConnectionError("offline")
        ):
            with self.assertRaises(engine.Problem) as ctx:
                engine.oauth("Microsoft")
            self.assertIn("Ошибка сети", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
