from pathlib import Path
from datetime import datetime, timezone
import re, os, hashlib, json, zipfile, shutil, tempfile, uuid, time, tomllib
from urllib.parse import urlsplit, urljoin
import requests
from engine import need, progress, Problem

MR = "https://api.modrinth.com/v2/"
CF = "https://api.curseforge.com/v1/"
UA = "Shadownighter/ShdwnCraft/1.0.0-rc.1 (personal desktop launcher)"
FOLDERS = {"mod": "mods", "resourcepack": "resourcepacks", "shader": "shaderpacks"}
CLASSES = {"mod": 6, "modpack": 4471, "resourcepack": 12, "shader": 6552}
LOADERS = {"vanilla": 0, "forge": 1, "fabric": 4, "quilt": 5, "neoforge": 6}
LIMIT = 768 * 1024**2

OPTIMIZATION_PRESETS = {
    "fabric": [
        ("AANobbMI", "Sodium", "Мощное ускорение рендеринга и FPS"),
        ("gvQqBUqZ", "Lithium", "Оптимизация физики, тиков и ИИ мобов"),
        ("uXXizFIs", "FerriteCore", "Снижение потребления оперативной памяти"),
        ("NNAgCjsB", "Entity Culling", "Отсечение невидимых мобов и сущностей"),
        ("5ZwdcRci", "ImmediatelyFast", "Ускорение отрисовки интерфейса и сущностей"),
        ("YL57xq9U", "Iris Shaders", "Поддержка современных шейдеров для Sodium"),
    ],
    "quilt": [
        ("AANobbMI", "Sodium", "Мощное ускорение рендеринга и FPS"),
        ("gvQqBUqZ", "Lithium", "Оптимизация физики, тиков и ИИ мобов"),
        ("uXXizFIs", "FerriteCore", "Снижение потребления оперативной памяти"),
        ("NNAgCjsB", "Entity Culling", "Отсечение невидимых мобов и сущностей"),
        ("5ZwdcRci", "ImmediatelyFast", "Ускорение отрисовки интерфейса и сущностей"),
        ("YL57xq9U", "Iris Shaders", "Поддержка современных шейдеров для Sodium"),
    ],
    "neoforge": [
        ("AANobbMI", "Sodium", "Мощное ускорение рендеринга и FPS"),
        ("sk9rgfiA", "Embeddium", "Оптимизация рендеринга для Forge/NeoForge"),
        ("gvQqBUqZ", "Lithium", "Оптимизация физики, тиков и ИИ мобов"),
        ("uXXizFIs", "FerriteCore", "Снижение потребления оперативной памяти"),
        ("nmDcB62a", "ModernFix", "Ускорение запуска и снижение расхода памяти"),
        ("NNAgCjsB", "Entity Culling", "Отсечение невидимых мобов и сущностей"),
        ("5ZwdcRci", "ImmediatelyFast", "Ускорение отрисовки интерфейса и сущностей"),
        ("YL57xq9U", "Iris Shaders", "Поддержка шейдеров"),
    ],
    "forge": [
        ("sk9rgfiA", "Embeddium", "Оптимизация рендеринга на базе Sodium"),
        ("uXXizFIs", "FerriteCore", "Снижение потребления оперативной памяти"),
        ("nmDcB62a", "ModernFix", "Ускорение запуска и снижение расхода памяти"),
        ("NNAgCjsB", "Entity Culling", "Отсечение невидимых мобов и сущностей"),
        ("5ZwdcRci", "ImmediatelyFast", "Ускорение отрисовки интерфейса и сущностей"),
        ("Gchcooul", "Oculus", "Поддержка шейдеров для Embeddium"),
    ],
}


def api(path, params=None, cf=False):
    headers = {"User-Agent": UA}
    if cf:
        key = os.getenv("SHD_CF_KEY")
        need(
            key,
            "Каталог CurseForge временно недоступен. Попробуйте выбрать Modrinth.",
        )
        headers["x-api-key"] = key
    r = requests.get(
        (CF if cf else MR) + path,
        params=params,
        timeout=30,
        headers=headers,
        allow_redirects=False,
    )
    need(r.status_code == 200, "Каталог вернул HTTP " + str(r.status_code) + ". Попробуйте позже.")
    return r.json()["data"] if cf else r.json()


def slug(x):
    need(re.fullmatch("[a-zA-Z0-9_-]{1,100}", str(x)), "Неверный идентификатор")
    return str(x)


def safe(path):
    need(isinstance(path, str) and len(path) < 240, "Слишком длинный путь")
    for s in path.split("/"):
        need(
            s
            and not re.search(r'[\\:*?"<>|\x00-\x1f]', s)
            and s[-1] not in " ."
            and not re.match(r"^(con|prn|aux|nul|com\d|lpt\d)(\.|$)", s, re.I),
            "Небезопасный путь в сборке",
        )
    return path


def content_path(path):
    parts = safe(path).split("/")
    need(
        len(parts) >= 2
        and parts[0] in [*FOLDERS.values(), "config", "defaultconfigs"],
        "Недопустимая папка сборки",
    )
    ext = Path(path).suffix.lower()
    need(
        ext
        in (
            [".jar"]
            if parts[0] == "mods"
            else [".zip"]
            if parts[0] in ["resourcepacks", "shaderpacks"]
            else [
                ".json",
                ".json5",
                ".toml",
                ".cfg",
                ".properties",
                ".txt",
                ".yml",
                ".yaml",
                ".conf",
                ".ini",
                ".xml",
                ".snbt",
            ]
        ),
        "Неподдерживаемый тип файла сборки",
    )
    return path


def download(url, path, hashes, label=""):
    alg = next((a for a in ["sha512", "sha256", "sha1"] if hashes.get(a)), None)
    need(alg, "Нет контрольной суммы файла")
    h = hashlib.new(alg)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name("." + uuid.uuid4().hex + ".part")
    title = label or path.name
    try:
        for hop in range(4):
            u = urlsplit(url)
            allowed = {
                "cdn.modrinth.com",
                "mediafilez.forgecdn.net",
                "edge.forgecdn.net",
                "media.forgecdn.net",
                "mediafiles.forgecdn.net",
            }
            need(
                u.scheme == "https" and u.netloc.lower() in allowed,
                "Недоступный источник файла. Установите вручную из официального каталога.",
            )
            with requests.get(
                url,
                headers={"User-Agent": UA},
                stream=True,
                timeout=45,
                allow_redirects=False,
            ) as r:
                if r.status_code in (301, 302, 303, 307, 308):
                    need(
                        hop < 3 and r.headers.get("Location"),
                        "Слишком много перенаправлений или неверный адрес файла",
                    )
                    url = urljoin(url, r.headers["Location"])
                    continue
                need(
                    r.status_code == 200,
                    "Скачивание ограничено площадкой или автором. Файл не установлен.",
                )
                try:
                    total = int(r.headers.get("Content-Length") or 0)
                except ValueError:
                    total = 0
                started = time.monotonic()
                last = started
                with temp.open("xb") as out:
                    for chunk in r.iter_content(131072):
                        if not chunk:
                            continue
                        need(out.tell() + len(chunk) <= LIMIT, "Слишком большой файл")
                        out.write(chunk)
                        h.update(chunk)
                        now = time.monotonic()
                        if now - last >= 0.35:
                            done = out.tell()
                            elapsed = max(0.05, now - started)
                            speed = int(done / elapsed)
                            pct = round(min(100, done * 100 / total), 1) if total else None
                            eta = int((total - done) / speed) if total and speed > 0 else None
                            progress(
                                "Загрузка · " + title,
                                stage="download",
                                current=done,
                                total=total or None,
                                percent=pct,
                                speed=speed,
                                eta=eta,
                            )
                            last = now
                break
        need(
            h.hexdigest() == hashes[alg].lower(),
            "Контрольная сумма не совпала. Файл отклонён.",
        )
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


MR_CAT_MAP = {
    "modpack": {
        "horror": ([], "horror"),
        "combat": (["combat"], ""),
        "technology": (["technology"], ""),
        "magic": (["magic"], ""),
        "survival": (["challenging", "adventure"], "survival"),
        "adventure": (["adventure"], ""),
        "rpg": ([], "rpg"),
        "optimization": (["optimization"], ""),
        "worldgen": (["adventure"], "exploration"),
    },
    "mod": {
        "horror": ([], "horror"),
        "combat": ([], "pvp"),
        "technology": (["technology"], ""),
        "magic": (["magic"], ""),
        "survival": ([], "survival"),
        "adventure": (["adventure"], ""),
        "rpg": ([], "rpg"),
        "optimization": (["optimization"], ""),
        "worldgen": (["worldgen"], ""),
    },
    "resourcepack": {
        "horror": ([], "horror"),
        "combat": (["combat"], ""),
        "technology": (["modded"], ""),
        "magic": ([], "magic"),
        "survival": (["vanilla-like"], ""),
        "adventure": (["themed"], ""),
        "rpg": ([], "rpg"),
        "optimization": (["simplistic"], ""),
        "worldgen": (["environment"], ""),
    },
    "shader": {
        "horror": ([], "horror"),
        "combat": (["potato", "low"], ""),
        "technology": (["pbr", "path-tracing"], ""),
        "magic": (["fantasy"], ""),
        "survival": (["vanilla-like"], ""),
        "adventure": (["atmosphere"], ""),
        "rpg": (["fantasy"], ""),
        "optimization": (["potato", "low"], ""),
        "worldgen": (["realistic"], ""),
    },
}

CF_CAT_KEYWORDS = {
    "horror": "horror",
    "combat": "pvp",
    "technology": "tech",
    "magic": "magic",
    "survival": "survival",
    "adventure": "adventure",
    "rpg": "rpg",
    "optimization": "optimization",
    "worldgen": "exploration",
}


def search(d):
    p = d.get("pack")
    kind = d["type"]
    q = d["query"][:100]
    cat = d.get("category", "")
    sort = d.get("sort", "relevance")
    page = max(0, min(100, int(d.get("page", 0))))
    compat_only = d.get("compatibleOnly", True) is not False
    if d["source"] == "cf":
        cf_sort = {"relevance": 1, "downloads": 6, "updated": 3, "newest": 11}.get(sort, 6)
        cf_q = " ".join(part for part in [q, CF_CAT_KEYWORDS.get(cat, cat if cat else "")] if part)[:100]
        params = dict(
            gameId=432,
            classId=CLASSES[kind],
            searchFilter=cf_q,
            pageSize=18,
            index=18 * page,
            sortField=cf_sort,
            sortOrder="desc",
        )
        if p and kind != "modpack" and compat_only:
            params["gameVersion"] = p["mc"]
        if p and kind == "mod" and compat_only:
            params["modLoaderType"] = LOADERS[p["loader"]]
        rows = api("mods/search", params, True)
        cf_loader_names = {1: "forge", 4: "fabric", 5: "quilt", 6: "neoforge"}
        return [
            dict(
                key=str(x["id"]),
                name=x["name"],
                desc=x["summary"],
                image=(x.get("logo") or {}).get("thumbnailUrl", ""),
                gallery=((x.get("screenshots") or [{}])[0]).get("thumbnailUrl")
                or ((x.get("screenshots") or [{}])[0]).get("url")
                or "",
                count=x["downloadCount"],
                updated=x.get("dateModified", ""),
                author=((x.get("authors") or [{}])[0]).get("name", ""),
                categories=[c.get("name", "") for c in (x.get("categories") or [])[:3]],
                latestVersion=((x.get("latestFilesIndexes") or [{}])[0]).get("gameVersion", ""),
                loaders=list(
                    dict.fromkeys(
                        cf_loader_names[idx["modLoader"]]
                        for idx in (x.get("latestFilesIndexes") or [])
                        if idx.get("modLoader") in cf_loader_names
                    )
                ),
                source="cf",
            )
            for x in rows
        ]
    facets = [["project_type:" + kind]]
    q_eff = q
    if cat:
        kind_map = MR_CAT_MAP.get(kind, {})
        if cat in kind_map:
            tags, kw = kind_map[cat]
            if tags:
                facets.append(["categories:" + slug(t) for t in tags])
            if kw:
                q_eff = (f"{q} {kw}" if q else kw)[:120]
        else:
            facets.append(["categories:" + slug(cat)])
    if p and kind != "modpack" and compat_only:
        facets.append(["versions:" + p["mc"]])
    if p and kind == "mod" and p["loader"] != "vanilla" and compat_only:
        facets.append(["categories:" + p["loader"]])
    mr_index = sort if sort in ("relevance", "downloads", "updated", "newest") else "relevance"
    rows = api(
        "search",
        dict(
            query=q_eff,
            facets=json.dumps(facets),
            index=mr_index,
            limit=18,
            offset=18 * page,
        ),
    )["hits"]
    def _mr_row(x):
        vers = [v for v in (x.get("versions") or []) if isinstance(v, str)]
        return dict(
            key=x["project_id"],
            name=x["title"],
            desc=x["description"],
            image=x.get("icon_url") or "",
            gallery=x.get("featured_gallery") or ((x.get("gallery") or [""])[0]),
            count=x["downloads"],
            updated=x.get("date_modified", ""),
            author=x.get("author", ""),
            categories=(x.get("categories") or [])[:3],
            latestVersion=vers[-1] if vers else "",
            loaders=[c for c in (x.get("categories") or []) if c in LOADERS],
            source="mr",
        )

    return [_mr_row(x) for x in rows]


def featured_modpacks():
    rows = api(
        "search",
        dict(
            query="",
            facets=json.dumps([["project_type:modpack"]]),
            index="downloads",
            limit=12,
            offset=0,
        ),
    )["hits"]
    items = []
    for x in rows:
        vers = [v for v in (x.get("versions") or []) if isinstance(v, str)]
        items.append(
            dict(
                key=x["project_id"],
                name=x["title"],
                desc=x["description"],
                image=x.get("icon_url") or "",
                gallery=x.get("featured_gallery") or ((x.get("gallery") or [""])[0]),
                count=x["downloads"],
                updated=x.get("date_modified", ""),
                author=x.get("author", ""),
                categories=(x.get("categories") or [])[:3],
                latestVersion=vers[-1] if vers else "",
                loaders=[c for c in (x.get("categories") or []) if c in LOADERS],
                source="mr",
            )
        )
    with_art = [i for i in items if i["gallery"]]
    without_art = [i for i in items if not i["gallery"]]
    return (with_art + without_art)[:8]


class ManualDownloadOnly(Problem):
    pass


def cf_file(project, fileid=None, kind=None, p=None):
    project = int(project)
    if fileid:
        f = api(f"mods/{project}/files/{int(fileid)}", cf=True)
    else:
        params = {"pageSize": 25}
        if kind != "modpack":
            params["gameVersion"] = p["mc"]
        if kind == "mod":
            params["modLoaderType"] = LOADERS[p["loader"]]
        rows = api(f"mods/{project}/files", params, True)
        need(rows, "Нет совместимых файлов")
        f = next((i for i in rows if i["releaseType"] == 1), rows[0])
    if not f.get("downloadUrl"):
        raise ManualDownloadOnly(
            "Этот проект на CurseForge доступен только для скачивания через браузер. Откройте страницу проекта, скачайте файл и добавьте его через «Импорт» или «Из файла»."
        )
    return dict(
        name=f["fileName"],
        url=f["downloadUrl"],
        hashes={"sha1": next((i["value"] for i in f["hashes"] if i["algo"] == 1), None)},
        ref={"cf": project, "file": f["id"]},
        deps=[dict(cf=x["modId"]) for x in f.get("dependencies", []) if x["relationType"] == 3],
        versionNumber=f.get("displayName") or f["fileName"],
        gameVersions=f.get("gameVersions") or [],
    )


def mr_file(project, version=None, kind=None, p=None):
    if version:
        v = api("version/" + slug(version))
    else:
        params = {}
        if kind != "modpack":
            params["game_versions"] = json.dumps([p["mc"]])
        if kind == "mod":
            params["loaders"] = json.dumps([p["loader"]])
        rows = api("project/" + slug(project) + "/version", params)
        need(rows, "Нет совместимых файлов")
        v = next((i for i in rows if i["version_type"] == "release"), rows[0])
    if kind == "mod":
        need(p["loader"] in v["loaders"] and p["mc"] in v["game_versions"], "Несовместимая зависимость")
    files = v["files"]
    f = next((i for i in files if i["primary"]), files[0])
    return dict(
        name=f["filename"],
        url=f["url"],
        hashes=f["hashes"],
        ref={"mr": v["project_id"], "version": v["id"]},
        deps=[
            dict(mr=x["project_id"], version=x["version_id"])
            for x in v["dependencies"]
            if x["dependency_type"] == "required" and (x.get("project_id") or x.get("version_id"))
        ],
        versionNumber=v.get("version_number") or v["id"],
        gameVersions=v.get("game_versions") or [],
        loaders=v.get("loaders") or [],
    )


def getfile(ref, kind, p):
    if "cf" in ref:
        return cf_file(ref["cf"], ref.get("file"), kind, p)
    return mr_file(ref["mr"], ref.get("version"), kind, p)


def records(folder):
    f = folder / ".shdwn.json"
    return json.loads(f.read_text(encoding="utf8")) if f.exists() else {}


def save(folder, refs):
    tmp = folder / ".shdwn.tmp"
    tmp.write_text(json.dumps(refs, ensure_ascii=False), encoding="utf8")
    tmp.replace(folder / ".shdwn.json")


def _installed_project_ids(folder):
    refs = records(folder)
    ids = set()
    for rel, ref in refs.items():
        if "mr" in ref and ((folder / rel).exists() or (folder / (rel + ".disabled")).exists()):
            ids.add(("mr", ref["mr"]))
        if "cf" in ref and ((folder / rel).exists() or (folder / (rel + ".disabled")).exists()):
            ids.add(("cf", str(ref["cf"])))
    return ids


def project_info(d, folder):
    source = d["source"]
    key = slug(d["key"])
    kind = d["type"]
    p = d.get("pack")
    installed_ids = _installed_project_ids(folder) if p and folder.exists() else set()
    info = dict(
        compatible=False,
        manualDownload=False,
        fileName="",
        versionNumber="",
        gameVersions=[],
        loaders=[],
        deps=[],
        conflict="",
        error="",
        title="",
        desc="",
        downloads=0,
        url="",
    )
    if source == "mr":
        proj = api("project/" + key)
        info["title"] = proj.get("title", "")
        info["desc"] = proj.get("description", "")
        info["downloads"] = proj.get("downloads", 0)
        info["url"] = f"https://modrinth.com/{kind}/{proj.get('slug', key)}"
    else:
        proj = api(f"mods/{int(key)}", cf=True)
        info["title"] = proj.get("name", "")
        info["desc"] = proj.get("summary", "")
        info["downloads"] = proj.get("downloadCount", 0)
        info["url"] = (proj.get("links") or {}).get("websiteUrl", "")
    if kind == "mod" and p and p["loader"] == "vanilla":
        info["error"] = "Для установки модов выберите сборку с загрузчиком (Fabric, Forge, NeoForge, Quilt)."
        return info
    try:
        f = getfile({source: key}, kind, p)
        info["compatible"] = True
        info["fileName"] = f["name"]
        info["versionNumber"] = f.get("versionNumber", "")
        info["gameVersions"] = f.get("gameVersions", [])[:6]
        info["loaders"] = f.get("loaders", [])
        deps = []
        for dep in f.get("deps", []):
            dep_id = dep.get("mr") or str(dep.get("cf", ""))
            dep_provider = "mr" if "mr" in dep else "cf"
            dep_name = dep_id
            if dep_provider == "mr" and dep_id:
                try:
                    dep_name = api("project/" + slug(dep_id)).get("title", dep_id)
                except Exception:
                    pass
            deps.append(
                dict(
                    id=dep_id,
                    name=dep_name,
                    installed=(dep_provider, dep_id) in installed_ids,
                )
            )
        info["deps"] = deps
        if p and kind != "modpack":
            target = folder / FOLDERS[kind] / f["name"]
            if (target.exists() or (target.with_name(target.name + ".disabled")).exists()) and (source, key) not in installed_ids:
                info["conflict"] = f"Файл {f['name']} уже добавлен вручную или из другого источника."
    except ManualDownloadOnly as e:
        info["manualDownload"] = True
        info["error"] = str(e)
    except Problem as e:
        info["error"] = str(e)
    return info


def optimization_preset(d, folder):
    p = d["pack"]
    need(p["loader"] != "vanilla", "Для оптимизационных модов требуется загрузчик.")
    candidates = OPTIMIZATION_PRESETS.get(p["loader"], [])
    installed_ids = _installed_project_ids(folder) if folder.exists() else set()
    mods_dir = folder / "mods"
    existing_names = {x.name.lower() for x in mods_dir.glob("*")} if mods_dir.exists() else set()
    available = []
    for pid, title, summary in candidates:
        try:
            f = mr_file(pid, None, "mod", p)
            already = ("mr", pid) in installed_ids or f["name"].lower() in existing_names or (f["name"].lower() + ".disabled") in existing_names
            available.append(
                dict(
                    key=pid,
                    name=title,
                    desc=summary,
                    fileName=f["name"],
                    versionNumber=f.get("versionNumber", ""),
                    installed=already,
                )
            )
        except Problem:
            continue
    return available


def check_updates(folder, p):
    refs = records(folder)
    updates = []
    for rel, ref in refs.items():
        if not rel.startswith("mods/"):
            continue
        active = folder / rel
        disabled = folder / (rel + ".disabled")
        if not active.exists() and not disabled.exists():
            continue
        provider = "cf" if "cf" in ref else "mr" if "mr" in ref else None
        if not provider:
            continue
        current_ver = str(ref.get("version" if provider == "mr" else "file", ""))
        project_id = ref[provider]
        try:
            latest = getfile({provider: project_id}, "mod", p)
        except Problem:
            continue
        latest_ver = str(latest["ref"].get("version" if provider == "mr" else "file", ""))
        if latest_ver and latest_ver != current_ver:
            updates.append(
                dict(
                    path=rel,
                    provider=provider,
                    projectId=str(project_id),
                    currentFile=Path(rel).name,
                    latestFile=latest["name"],
                    latestVersion=latest.get("versionNumber", latest_ver),
                    latestRef=latest["ref"],
                    disabled=disabled.exists(),
                )
            )
    return updates


def _rollback_root(root: Path, pack_id: str) -> Path:
    return root / "backups" / pack_id


def has_mod_rollback(root: Path, pack_id: str) -> bool:
    base = _rollback_root(root, pack_id)
    if not base.exists():
        return False
    return any(x.is_dir() and x.name.startswith("mods-rollback-") for x in base.iterdir())


def _latest_mod_rollback(root: Path, pack_id: str):
    base = _rollback_root(root, pack_id)
    if not base.exists():
        return None
    dirs = sorted(
        [x for x in base.iterdir() if x.is_dir() and x.name.startswith("mods-rollback-")],
        key=lambda x: x.name,
        reverse=True,
    )
    return dirs[0] if dirs else None


def update_mods(root: Path, folder: Path, p, items):
    need(items, "Не выбраны моды для обновления.")
    ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H-%M-%SZ")
    snap = _rollback_root(root, p["id"]) / f"mods-rollback-{ts}"
    snap.mkdir(parents=True, exist_ok=True)
    snap_mods = snap / "mods"
    snap_mods.mkdir(exist_ok=True)
    refs_before = records(folder)
    (snap / "shdwn.json").write_text(json.dumps(refs_before, ensure_ascii=False), encoding="utf8")
    before_files = set()
    mods_dir = folder / "mods"
    if mods_dir.exists():
        for f in mods_dir.iterdir():
            if f.is_file():
                before_files.add(f.name)
                shutil.copy2(f, snap_mods / f.name)
    updated_count = 0
    try:
        for item in items:
            ref = item["latestRef"]
            install_content(folder, ref, "mod", p)
            updated_count += 1
        after_files = {f.name for f in mods_dir.iterdir() if f.is_file()} if mods_dir.exists() else set()
        added_files = sorted(after_files - before_files)
        (snap / "meta.json").write_text(
            json.dumps(
                {
                    "createdAt": datetime.now(timezone.utc).isoformat(),
                    "updatedCount": updated_count,
                    "addedFiles": added_files,
                },
                ensure_ascii=False,
            ),
            encoding="utf8",
        )
    except Exception:
        # Откат к снимку при частичном сбое
        if mods_dir.exists():
            for f in list(mods_dir.iterdir()):
                if f.is_file() and f.name not in before_files:
                    f.unlink(missing_ok=True)
        for f in snap_mods.iterdir():
            if f.is_file():
                shutil.copy2(f, mods_dir / f.name)
        save(folder, refs_before)
        shutil.rmtree(snap, ignore_errors=True)
        raise
    return f"Обновлено модов: {updated_count}. Сохранён снимок для отката."


def rollback_mods(root: Path, folder: Path, p):
    snap = _latest_mod_rollback(root, p["id"])
    need(snap is not None, "Нет снимка обновления модов для отката.")
    mods_dir = folder / "mods"
    mods_dir.mkdir(exist_ok=True, parents=True)
    snap_mods = snap / "mods"
    restored_names = {f.name for f in snap_mods.iterdir() if f.is_file()}
    for cur in list(mods_dir.iterdir()):
        if cur.is_file() and cur.name not in restored_names:
            cur.unlink(missing_ok=True)
    for f in snap_mods.iterdir():
        if f.is_file():
            shutil.copy2(f, mods_dir / f.name)
    old_refs = json.loads((snap / "shdwn.json").read_text(encoding="utf8"))
    save(folder, old_refs)
    shutil.rmtree(snap, ignore_errors=True)
    return "Предыдущий набор модов восстановлен."


def install_content(folder, ref, kind, p):
    need(kind != "mod" or p["loader"] != "vanilla", "Выберите сборку с загрузчиком модов.")
    refs = records(folder)
    installed_ids = _installed_project_ids(folder)
    queue = [ref]
    seen = set()
    todo = {}
    old = []
    sub = folder / FOLDERS[kind]
    primary_name = ""
    extra_deps = 0

    def regular(path):
        need(
            not path.is_symlink() and not getattr(path, "is_junction", lambda: False)(),
            "Ссылки в папке сборки не поддерживаются",
        )
        return path

    regular(folder)
    regular(sub)
    sub.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=folder.parent) as work:
        while queue:
            cur_ref = queue.pop(0)
            is_dep = bool(seen)
            cur_prov = "cf" if "cf" in cur_ref else "mr"
            cur_id = str(cur_ref[cur_prov])
            if is_dep and (cur_prov, cur_id) in installed_ids:
                continue
            f = getfile(cur_ref, kind, p)
            r = f["ref"]
            provider = "cf" if "cf" in r else "mr"
            key = (provider, str(r[provider]))
            if key in seen:
                continue
            if is_dep and key in installed_ids:
                continue
            seen.add(key)
            need(len(seen) <= 100, "Слишком много зависимостей")
            need("/" not in f["name"], "Неожиданное имя")
            path = content_path(FOLDERS[kind] + "/" + f["name"])
            need(path.casefold() not in todo, "Два проекта используют одно имя файла")
            disabled = False
            owned = set()
            for rel, known in list(refs.items()):
                if str(known.get(provider)) != key[1]:
                    continue
                need(
                    Path(content_path(rel)).parent.as_posix() == FOLDERS[kind],
                    "Проверьте тип обновляемого файла",
                )
                refs.pop(rel)
                for suffix in ("", ".disabled"):
                    src = regular(folder / (rel + suffix))
                    if src.exists():
                        need(
                            src.is_file() and not owned,
                            "Найдено несколько копий. Проверьте файлы сборки.",
                        )
                        old.append(src)
                        owned.add(src)
                        disabled = bool(suffix)
            for suffix in ("", ".disabled"):
                dest = regular(folder / (path + suffix))
                need(
                    not dest.exists() or dest in owned,
                    "Файл уже добавлен из другого источника: " + f["name"],
                )
            progress("Загрузка · " + f["name"])
            temp = Path(work) / path
            download(f["url"], temp, f["hashes"])
            todo[path.casefold()] = (
                temp,
                folder / (path + (".disabled" if disabled else "")),
            )
            refs[path] = r
            if not primary_name:
                primary_name = f["name"]
            else:
                extra_deps += 1
            if kind == "mod":
                queue.extend(f["deps"])
        recovery = Path(tempfile.mkdtemp(prefix=".rollback-", dir=folder.parent))
        moved = []
        written = []
        try:
            for n, src in enumerate(old):
                backup = recovery / str(n)
                src.replace(backup)
                moved.append((src, backup))
            for temp, target in todo.values():
                need(not target.exists(), "Файл уже существует")
                temp.rename(target)
                written.append(target)
            save(folder, refs)
        except Exception:
            for target in reversed(written):
                target.unlink(missing_ok=True)
            for src, backup in reversed(moved):
                backup.replace(src)
            recovery.rmdir()
            raise
        shutil.rmtree(recovery, ignore_errors=True)
    if extra_deps > 0:
        dep_word = "зависимость" if extra_deps == 1 else "зависимости" if extra_deps < 5 else "зависимостей"
        return f"Установлено: {primary_name} и {extra_deps} {dep_word}"
    return "Установлено файлов: " + str(len(todo))


def inspect_archive(archive):
    with zipfile.ZipFile(archive) as z:
        names = z.namelist()
        need(
            len(names) < 20000 and sum(i.file_size for i in z.infolist()) <= 2 * 1024**3,
            "Архив превышает лимит",
        )

        def manifest(n):
            need(n in names and z.getinfo(n).file_size < 8 * 1024**2, "Неизвестный формат сборки")
            return json.loads(z.read(n))

        if "modrinth.index.json" in names:
            data = manifest("modrinth.index.json")
            deps = data["dependencies"]
            game = deps["minecraft"]
            loader = "vanilla"
            build = ""
            for l in LOADERS:
                k = l + "-loader" if l in ["fabric", "quilt"] else l
                if k in deps:
                    loader = l
                    build = deps[k]
            files = [x for x in data["files"] if x.get("env", {}).get("client", "required") == "required"]
            prefixes = ["overrides/", "client-overrides/"]
            fmt = "mrpack"
            needs_cf = False
        elif "manifest.json" in names:
            data = manifest("manifest.json")
            m = data["minecraft"]
            game = m["version"]
            entry = next((x["id"] for x in m["modLoaders"] if x.get("primary")), "vanilla")
            loader, _, build = entry.partition("-")
            files = [x for x in data["files"] if x.get("required", True)]
            prefixes = [safe(data.get("overrides", "overrides")) + "/"]
            fmt = "curseforge"
            needs_cf = not bool(os.getenv("SHD_CF_KEY"))
        else:
            data = manifest("shdwn.json")
            game = data["mc"]
            loader = data["loader"]
            build = data["build"]
            files = data["files"]
            prefixes = ["overrides/"]
            fmt = "shdwn"
            needs_cf = any("cf" in (x.get("ref") or {}) for x in files) and not bool(os.getenv("SHD_CF_KEY"))
        need(
            loader in LOADERS
            and all(
                isinstance(i, str)
                and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9+_.-]{0,90}", i)
                and ".." not in i
                for i in [game, build or "auto"]
            ),
            "Проверьте версию и загрузчик сборки",
        )
        override_count = 0
        skipped_count = 0
        for prefix in prefixes:
            for n in names:
                if not n.startswith(prefix) or n.endswith("/"):
                    continue
                rel = safe(n[len(prefix) :])
                if rel == "options.txt":
                    override_count += 1
                else:
                    try:
                        content_path(rel)
                        override_count += 1
                    except Problem:
                        skipped_count += 1
        return dict(
            format=fmt,
            name=str(data.get("name", game))[:60] or game,
            mc=game,
            loader=loader,
            build=build,
            fileCount=len(files),
            overrideCount=override_count,
            skippedCount=skipped_count,
            needsCfKey=needs_cf,
        )


def unpack(archive, folder):
    refs = {}
    skipped = 0
    with zipfile.ZipFile(archive) as z:
        names = z.namelist()
        need(
            len(names) < 20000 and sum(i.file_size for i in z.infolist()) <= 2 * 1024**3,
            "Архив превышает лимит",
        )

        def manifest(n):
            need(n in names and z.getinfo(n).file_size < 8 * 1024**2, "Неизвестный формат сборки")
            return json.loads(z.read(n))

        if "modrinth.index.json" in names:
            data = manifest("modrinth.index.json")
            deps = data["dependencies"]
            game = deps["minecraft"]
            loader = "vanilla"
            build = ""
            for l in LOADERS:
                k = l + "-loader" if l in ["fabric", "quilt"] else l
                if k in deps:
                    loader = l
                    build = deps[k]
            files = [x for x in data["files"] if x.get("env", {}).get("client", "required") == "required"]
            prefixes = ["overrides/", "client-overrides/"]
            fmt = "mr"
        elif "manifest.json" in names:
            data = manifest("manifest.json")
            m = data["minecraft"]
            game = m["version"]
            entry = next((x["id"] for x in m["modLoaders"] if x.get("primary")), "vanilla")
            loader, _, build = entry.partition("-")
            files = [x for x in data["files"] if x.get("required", True)]
            prefixes = [safe(data.get("overrides", "overrides")) + "/"]
            fmt = "cf"
        else:
            data = manifest("shdwn.json")
            game = data["mc"]
            loader = data["loader"]
            build = data["build"]
            files = data["files"]
            prefixes = ["overrides/"]
            fmt = "own"
        need(
            loader in LOADERS
            and all(
                isinstance(i, str)
                and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9+_.-]{0,90}", i)
                and ".." not in i
                for i in [game, build or "auto"]
            ),
            "Проверьте версию и загрузчик сборки",
        )
        need(len(files) <= 1500, "Слишком много файлов")
        for i, x in enumerate(files):
            pct = round((i + 1) * 100 / len(files), 1) if files else 100
            progress(
                f"Сборка · {i + 1} / {len(files)}",
                stage="modpack",
                current=i + 1,
                total=len(files),
                percent=pct,
            )
            if fmt == "mr" or fmt == "own" and "path" in x and "downloads" in x:
                path = content_path(x["path"])
                download(x["downloads"][0], folder / path, x["hashes"])
                refs[path] = {k: x[k] for k in ["path", "downloads", "hashes"]}
            else:
                if fmt == "cf":
                    f = cf_file(x["projectID"], x["fileID"])
                    kind = {".jar": "mod", ".zip": "resourcepack"}.get(Path(f["name"]).suffix)
                    need(kind, "Неподдерживаемый файл CurseForge")
                else:
                    kind = x["type"]
                    ref = x["ref"]
                    need(
                        ("mr" in ref and "version" in ref) or ("cf" in ref and "file" in ref),
                        "Не задана версия",
                    )
                    f = getfile(ref, kind, {"mc": game, "loader": loader})
                need("/" not in f["name"], "Некорректное имя файла")
                path = content_path(FOLDERS[kind] + "/" + f["name"])
                download(f["url"], folder / path, f["hashes"])
                refs[path] = f["ref"]
            if fmt == "own" and x.get("disabled"):
                (folder / path).rename(folder / (path + ".disabled"))
        for prefix in prefixes:
            for n in names:
                if not n.startswith(prefix) or n.endswith("/"):
                    continue
                rel = safe(n[len(prefix) :])
                target = folder / rel
                if rel != "options.txt":
                    try:
                        content_path(rel)
                    except Problem:
                        skipped += 1
                        continue
                target.parent.mkdir(exist_ok=True, parents=True)
                with z.open(n) as src, target.open("wb") as out:
                    shutil.copyfileobj(src, out)
    save(folder, refs)
    return dict(
        name=str(data["name"])[:60] or game,
        mc=game,
        loader=loader,
        build=build,
        skipped=skipped,
    )


def export_pack(folder, out, p, mode="light"):
    refs = records(folder)
    files = []
    skip = 0
    mode = "full" if mode == "full" else "light"
    if mode == "light":
        for kind, sub in FOLDERS.items():
            for file in (folder / sub).glob("*"):
                if not file.is_file():
                    continue
                rel = file.relative_to(folder).as_posix().removesuffix(".disabled")
                r = refs.get(rel)
                if not r:
                    skip += 1
                    continue
                files.append(
                    dict(
                        **(r if "downloads" in r else {"ref": r, "type": kind}),
                        disabled=file.suffix == ".disabled",
                    )
                )
    data = {k: p[k] for k in ["name", "mc", "loader", "build"]}
    data["mode"] = mode
    data["files"] = files
    override_roots = ["config", "defaultconfigs"] + (
        ["mods", "resourcepacks", "shaderpacks"] if mode == "full" else []
    )
    packed_overrides = 0
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr("shdwn.json", json.dumps(data, ensure_ascii=False))
        for sub_name in override_roots:
            sub_dir = folder / sub_name
            if not sub_dir.is_dir():
                continue
            for item in sub_dir.rglob("*"):
                if not item.is_file() or item.is_symlink():
                    continue
                rel = item.relative_to(folder).as_posix()
                try:
                    if sub_name in ("mods", "resourcepacks", "shaderpacks"):
                        content_path(rel.removesuffix(".disabled"))
                    elif ".." in rel:
                        continue
                except Problem:
                    continue
                z.write(item, f"overrides/{rel}")
                packed_overrides += 1
    if mode == "full":
        return f"Полный архив создан: файлов {packed_overrides}. Миры и личные настройки не включены."
    extra = f" · Конфигов: {packed_overrides}" if packed_overrides else ""
    return f"Экспортировано ссылок: {len(files)}{extra} · Без источника: {skip}. Личные настройки и миры не включены."


_LIB_MOD_HINTS = {
    "fabric-api",
    "fabric_api",
    "fabric-language-kotlin",
    "architectury",
    "cloth-config",
    "cloth_config",
    "geckolib",
    "curios",
    "patchouli",
    "moonlight",
    "kotlinforforge",
    "yungsapi",
    "puzzleslib",
    "balm",
    "collective",
    "bookshelf",
    "resourcefullib",
    "citadel",
    "placebo",
    "ferritecore",
    "lithium",
    "immediatelyfast",
    "entityculling",
    "modmenu",
    "rei",
    "jei",
}


def _ver_tuple(v: str):
    base = re.split(r"[-+]", v.strip(), maxsplit=1)[0]
    nums = [int(x) for x in re.findall(r"\d+", base)]
    return tuple(nums[:4]) if nums else ()


def _match_single_mc(expr: str, mc_ver: str) -> bool:
    e = expr.strip()
    if not e or e in ("*", "x"):
        return True
    mc_t = _ver_tuple(mc_ver)
    if not mc_t:
        return True
    if e.endswith(".x") or e.endswith(".*"):
        pref = _ver_tuple(e[:-2])
        return mc_t[: len(pref)] == pref if pref else True
    if e[0] in "[(" and e[-1] in "])" and "," in e:
        inner = e[1:-1]
        parts = [x.strip() for x in inner.split(",", 1)]
        lo, hi = parts[0], parts[1]
        if lo:
            lo_t = _ver_tuple(lo)
            if lo_t and (mc_t < lo_t if e[0] == "[" else mc_t <= lo_t):
                return False
        if hi:
            hi_t = _ver_tuple(hi)
            if hi_t:
                pad_mc = mc_t + (0,) * max(0, len(hi_t) - len(mc_t))
                pad_hi = hi_t + (0,) * max(0, len(mc_t) - len(hi_t))
                if pad_mc > pad_hi if e[-1] == "]" else pad_mc >= pad_hi:
                    return False
        return True
    if e.startswith("~"):
        t = _ver_tuple(e[1:])
        return len(t) >= 2 and mc_t[:2] == t[:2] and mc_t >= t if t else True
    if e.startswith("^"):
        t = _ver_tuple(e[1:])
        return bool(t) and mc_t[0] == t[0] and mc_t >= t
    for op in (">=", "<=", ">", "<", "="):
        if e.startswith(op):
            t = _ver_tuple(e[len(op) :])
            if not t:
                return True
            if op == ">=":
                return mc_t >= t
            if op == "<=":
                return mc_t <= t
            if op == ">":
                return mc_t > t
            if op == "<":
                return mc_t < t
            return mc_t == t
    t = _ver_tuple(e)
    return mc_t == t if t else True


def _mc_spec_compatible(spec, mc_ver: str) -> bool:
    if not spec or not mc_ver:
        return True
    if isinstance(spec, list):
        return any(_mc_spec_compatible(x, mc_ver) for x in spec)
    if isinstance(spec, str):
        if "||" in spec:
            return any(_mc_spec_compatible(part, mc_ver) for part in spec.split("||"))
        tokens = spec.split()
        if len(tokens) > 1 and all(any(tok.startswith(p) for p in (">", "<", "=", "~", "^", "[")) for tok in tokens):
            return all(_match_single_mc(tok, mc_ver) for tok in tokens)
        return _match_single_mc(spec, mc_ver)
    return True


def _pick_fabric_icon(icon_field) -> str:
    if isinstance(icon_field, str):
        return icon_field.lstrip("/")
    if isinstance(icon_field, dict) and icon_field:
        best_k = max(icon_field.keys(), key=lambda k: int(k) if str(k).isdigit() else 0)
        v = icon_field.get(best_k)
        return v.lstrip("/") if isinstance(v, str) else ""
    return ""


def _read_jar_meta(jar_path: Path):
    meta = {
        "loaders": [],
        "mcSpec": None,
        "modId": "",
        "modName": "",
        "modVersion": "",
        "iconPath": "",
    }
    try:
        with zipfile.ZipFile(jar_path) as z:
            names = set(z.namelist())
            if "fabric.mod.json" in names and z.getinfo("fabric.mod.json").file_size < 1024**2:
                info = json.loads(z.read("fabric.mod.json").decode("utf8", errors="replace"))
                meta["loaders"].append("fabric")
                meta["modId"] = str(info.get("id", ""))
                meta["modName"] = str(info.get("name") or meta["modId"])
                meta["modVersion"] = str(info.get("version") or "")
                deps = info.get("depends") or {}
                if isinstance(deps, dict) and "minecraft" in deps:
                    meta["mcSpec"] = deps["minecraft"]
                meta["iconPath"] = _pick_fabric_icon(info.get("icon"))
            if "quilt.mod.json" in names and z.getinfo("quilt.mod.json").file_size < 1024**2:
                qinfo = json.loads(z.read("quilt.mod.json").decode("utf8", errors="replace"))
                ql = qinfo.get("quilt_loader") or {}
                meta["loaders"].append("quilt")
                if not meta["modId"]:
                    meta["modId"] = str(ql.get("id", ""))
                    md = ql.get("metadata") or {}
                    meta["modName"] = str(md.get("name") or meta["modId"])
                    meta["modVersion"] = str(ql.get("version") or "")
                    meta["iconPath"] = _pick_fabric_icon(md.get("icon"))
            for toml_name, ldr in (("META-INF/neoforge.mods.toml", "neoforge"), ("META-INF/mods.toml", "forge")):
                if toml_name in names and z.getinfo(toml_name).file_size < 1024**2:
                    tdata = tomllib.loads(z.read(toml_name).decode("utf8", errors="replace"))
                    meta["loaders"].append(ldr)
                    mods_arr = tdata.get("mods") or []
                    if isinstance(mods_arr, list) and mods_arr and isinstance(mods_arr[0], dict):
                        m0 = mods_arr[0]
                        if not meta["modId"]:
                            meta["modId"] = str(m0.get("modId", ""))
                            meta["modName"] = str(m0.get("displayName") or meta["modId"])
                            v_raw = str(m0.get("version") or "")
                            if v_raw and not v_raw.startswith("${"):
                                meta["modVersion"] = v_raw
                        if not meta["iconPath"] and isinstance(m0.get("logoFile"), str):
                            meta["iconPath"] = m0["logoFile"].lstrip("/")
                    if not meta["iconPath"] and isinstance(tdata.get("logoFile"), str):
                        meta["iconPath"] = tdata["logoFile"].lstrip("/")
                    if not meta["mcSpec"] and meta["modId"]:
                        dep_tbl = (tdata.get("dependencies") or {}).get(meta["modId"]) or []
                        if isinstance(dep_tbl, list):
                            for dep in dep_tbl:
                                if isinstance(dep, dict) and dep.get("modId") == "minecraft":
                                    meta["mcSpec"] = dep.get("versionRange")
                                    break
    except Exception:
        pass
    return meta


def mod_versions(d):
    source = d.get("source")
    project_id = str(d.get("projectId") or "")
    p = d.get("pack") or {}
    need(source in ("mr", "cf") and project_id, "Не указан проект мода")
    if source == "mr":
        params = {}
        if p.get("mc"):
            params["game_versions"] = json.dumps([p["mc"]])
        if p.get("loader") and p["loader"] != "vanilla":
            params["loaders"] = json.dumps([p["loader"]])
        rows = api("project/" + slug(project_id) + "/version", params)
        out = []
        for v in (rows or [])[:25]:
            files = v.get("files") or []
            primary = next((i for i in files if i.get("primary")), files[0] if files else {})
            out.append(
                dict(
                    id=v["id"],
                    versionNumber=v.get("version_number") or v["id"],
                    releaseType=v.get("version_type", "release"),
                    datePublished=v.get("date_published", ""),
                    fileName=primary.get("filename", ""),
                )
            )
        return out
    params = {"pageSize": 25}
    if p.get("mc"):
        params["gameVersion"] = p["mc"]
    if p.get("loader") and p["loader"] in LOADERS:
        params["modLoaderType"] = LOADERS[p["loader"]]
    rows = api(f"mods/{int(project_id)}/files", params, True)
    rtype = {1: "release", 2: "beta", 3: "alpha"}
    return [
        dict(
            id=str(f["id"]),
            versionNumber=f.get("displayName") or f["fileName"],
            releaseType=rtype.get(f.get("releaseType", 1), "release"),
            datePublished=f.get("fileDate", ""),
            fileName=f.get("fileName", ""),
        )
        for f in (rows or [])[:25]
        if f.get("downloadUrl")
    ]


def switch_mod_version(folder: Path, d):
    source = d.get("source")
    project_id = str(d.get("projectId") or "")
    version_id = str(d.get("versionId") or "")
    p = d["pack"]
    need(source in ("mr", "cf") and project_id and version_id, "Укажите версию мода")
    ref = (
        {"mr": slug(project_id), "version": slug(version_id)}
        if source == "mr"
        else {"cf": int(project_id), "file": int(version_id)}
    )
    return install_content(folder, ref, "mod", p)


def inspect_mods(folder: Path, icons_dir: Path, p):
    mods_dir = folder / "mods"
    if not mods_dir.exists() or not p:
        return {"files": {}, "autoIconUpdated": False}
    pack_loader = str(p.get("loader", "vanilla")).lower()
    mc_ver = str(p.get("mc", ""))
    accepted = {
        "fabric": {"fabric"},
        "quilt": {"quilt", "fabric"},
        "forge": {"forge"},
        "neoforge": {"neoforge", "forge"},
        "vanilla": set(),
    }.get(pack_loader, {pack_loader})
    loader_ru = {
        "fabric": "Fabric",
        "quilt": "Quilt",
        "forge": "Forge",
        "neoforge": "NeoForge",
    }
    refs = records(folder)
    files_out = {}
    active_id_counts = {}
    parsed = []
    best_icon = None  # (score, jar_path, icon_path)
    for jar in mods_dir.iterdir():
        if not jar.is_file() or jar.is_symlink():
            continue
        low = jar.name.lower()
        if not (low.endswith(".jar") or low.endswith(".jar.disabled")):
            continue
        meta = _read_jar_meta(jar)
        parsed.append((jar, low, meta))
        mid = (meta["modId"] or "").strip().lower()
        if mid and mid != "examplemod" and not low.endswith(".disabled"):
            active_id_counts[mid] = active_id_counts.get(mid, 0) + 1

    for jar, low, meta in parsed:
        detected = list(dict.fromkeys(meta["loaders"]))
        compat = True
        reasons = []
        if detected:
            if pack_loader == "vanilla":
                compat = False
                reasons.append("В сборке Vanilla моды не запускаются")
            elif not (set(detected) & accepted):
                compat = False
                found_names = ", ".join(loader_ru.get(x, x) for x in detected)
                reasons.append(f"Мод для {found_names}, а сборка на {loader_ru.get(pack_loader, pack_loader)}")
        if compat and meta["mcSpec"] and not _mc_spec_compatible(meta["mcSpec"], mc_ver):
            compat = False
            reasons.append(f"Нужен Minecraft {meta['mcSpec']}, в сборке {mc_ver}")
        mid = (meta["modId"] or "").strip().lower()
        is_dup = bool(mid and not low.endswith(".disabled") and active_id_counts.get(mid, 0) > 1)
        rel_key = "mods/" + (jar.name[:-9] if low.endswith(".disabled") else jar.name)
        ref = refs.get(rel_key)
        managed = None
        if isinstance(ref, dict):
            if "mr" in ref:
                managed = {"source": "mr", "projectId": str(ref["mr"]), "currentVersion": str(ref.get("version", ""))}
            elif "cf" in ref:
                managed = {"source": "cf", "projectId": str(ref["cf"]), "currentVersion": str(ref.get("file", ""))}
        files_out[jar.name] = {
            "compatible": compat,
            "reason": "; ".join(reasons),
            "modName": meta["modName"] or "",
            "modId": meta["modId"] or "",
            "modVersion": meta["modVersion"] or "",
            "duplicate": is_dup,
            "detectedLoaders": detected,
            "managed": managed,
        }
        if compat and meta["iconPath"] and not low.endswith(".disabled"):
            mid_icon = (meta["modId"] or jar.stem).lower()
            is_lib = mid_icon in _LIB_MOD_HINTS or mid_icon.endswith(("-api", "_api", "-lib", "_lib", "core", "library"))
            score = (-500.0 if is_lib else 100.0) + min(jar.stat().st_size / 1_048_576, 80.0)
            if best_icon is None or score > best_icon[0]:
                best_icon = (score, jar, meta["iconPath"])

    auto_updated = False
    if best_icon:
        try:
            _, jar_path, icon_rel = best_icon
            with zipfile.ZipFile(jar_path) as z:
                target_name = next((n for n in z.namelist() if n.lstrip("/").lower() == icon_rel.lower()), None)
                if target_name and z.getinfo(target_name).file_size <= 2 * 1024 * 1024:
                    raw = z.read(target_name)
                    if raw[:4] in (b"\x89PNG", b"\xff\xd8\xff\xe0", b"\xff\xd8\xff\xe1") or raw[:4] == b"RIFF":
                        icons_dir.mkdir(parents=True, exist_ok=True)
                        dest = icons_dir / f"auto-{p['id']}.png"
                        if not dest.exists() or dest.read_bytes() != raw:
                            tmp = dest.with_suffix(".tmp")
                            tmp.write_bytes(raw)
                            tmp.replace(dest)
                            auto_updated = True
        except Exception:
            pass
    return {"files": files_out, "autoIconUpdated": auto_updated}


def process(d):
    cmd = d["cmd"]
    p = d.get("pack")
    root = Path(d["root"])
    base = root / "instances"
    base.mkdir(exist_ok=True, parents=True)
    if cmd == "search":
        return search(d)
    if cmd == "featuredModpacks":
        return featured_modpacks()
    if cmd == "projectInfo":
        return project_info(d, base / p["id"] if p else base)
    if cmd == "optimizationPreset":
        return optimization_preset(d, base / p["id"])
    if cmd == "checkUpdates":
        return check_updates(base / p["id"], p)
    if cmd == "updateMods":
        return update_mods(root, base / p["id"], p, d.get("items", []))
    if cmd == "rollbackMods":
        return rollback_mods(root, base / p["id"], p)
    if cmd == "hasModRollback":
        return has_mod_rollback(root, p["id"])
    if cmd == "inspectArchive":
        return inspect_archive(d["path"])
    if cmd == "inspectMods":
        return inspect_mods(base / p["id"], root / "icons", p)
    if cmd == "modVersions":
        return mod_versions(d)
    if cmd == "switchModVersion":
        return switch_mod_version(base / p["id"], d)
    if cmd == "export":
        return export_pack(base / p["id"], d["path"], p, d.get("mode", "light"))
    with tempfile.TemporaryDirectory(dir=base) as work:
        if cmd == "install":
            ref = {d["source"]: slug(d["key"])}
            kind = d["type"]
            if kind != "modpack":
                return install_content(base / p["id"], ref, kind, p)
            f = getfile(ref, kind, p)
            archive = Path(work) / "bundle.zip"
            download(f["url"], archive, f["hashes"], f["name"])
        else:
            archive = d["path"]
        folder = Path(work) / "new"
        folder.mkdir()
        result = unpack(archive, folder)
        folder.rename(base / d["newId"])
        return result
