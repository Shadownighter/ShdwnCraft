from pathlib import Path
from datetime import datetime, timezone
import re, os, hashlib, json, zipfile, shutil, tempfile, uuid, time, tomllib
from urllib.parse import urlsplit, urljoin
import requests
from engine import need, progress, Problem, event
from archive_security import archive_target, checked_zip_entries

MR = "https://api.modrinth.com/v2/"
CF = "https://shdwncraft-curseforge.fxcxgj2023.workers.dev/v1/"
UA = "Shadownighter/ShdwnCraft/1.3.0 (personal desktop launcher)"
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


def quick_request(method, url, **kwargs):
    # Один запрос без длинной цепочки повторов установщика.
    with requests.Session() as session:
        session.mount("https://", requests.adapters.HTTPAdapter(max_retries=0))
        prepared = session.prepare_request(requests.Request(method, url, headers={"User-Agent":UA}, **kwargs))
        return session.send(prepared, timeout=(3, 5), allow_redirects=False)


def api(path, params=None, cf=False, quick=False):
    headers = {"User-Agent": UA}
    url = (CF if cf else MR) + path
    r = quick_request("GET", url, params=params) if quick else requests.get(
        url,
        params=params,
        timeout=30,
        headers=headers,
        allow_redirects=False,
    )
    if cf and r.status_code in (401, 403):
        if path == "mods/search":
            raise Problem("CurseForge отклонил поиск по названию. Введите ID проекта или выберите Modrinth.")
        raise Problem("CurseForge ограничил доступ к проекту.")
    if cf and r.status_code == 429:
        raise Problem("Слишком много запросов к CurseForge. Повторите через минуту.")
    if cf and r.status_code >= 500:
        raise Problem("CurseForge временно недоступен. Попробуйте позже или выберите Modrinth.")
    need(r.status_code == 200, "Каталог вернул HTTP " + str(r.status_code) + ". Попробуйте позже.")
    try:
        return r.json()["data"] if cf else r.json()
    except (ValueError, KeyError, TypeError):
        raise Problem("Каталог вернул некорректный ответ. Повторите позже.") from None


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
                last = 0
                with temp.open("xb") as out:
                    for chunk in r.iter_content(131072):
                        if not chunk:
                            continue
                        need(out.tell() + len(chunk) <= LIMIT, "Слишком большой файл")
                        out.write(chunk)
                        h.update(chunk)
                        now = time.monotonic()
                        done = out.tell()
                        if now - last >= 0.18 or done == total:
                            elapsed = max(0.05, now - started)
                            speed = int(done / elapsed)
                            pct = round(min(100, done * 100 / total), 1) if total else None
                            eta = int((total - done) / speed) if total and speed > 0 else None
                            progress(
                                "Загрузка · " + title,
                                stage="download",
                                unit="bytes",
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


def file_sha1(file):
    return (file.get("hashes") or {}).get("sha1") if isinstance(file.get("hashes"), dict) else next(
        (h.get("value") for h in file.get("hashes") or [] if h.get("algo") == 1), None)


def project_name(name):
    return "".join(c for c in name.casefold() if c.isalnum())


def combined_search(d):
    from concurrent.futures import ThreadPoolExecutor
    from itertools import zip_longest
    with ThreadPoolExecutor(max_workers=2) as pool:
        jobs = {src:pool.submit(search, dict(d, source=src), True) for src in ("mr","cf")}
        results, failed = {}, []
        for src, job in jobs.items():
            try:
                results[src] = job.result()
            except (Problem, requests.RequestException, ValueError, KeyError, TypeError):
                failed.append("Modrinth" if src == "mr" else "CurseForge")
                results[src] = []
    need(len(failed) < 2, "Оба каталога недоступны. Повторите поиск позже.")
    mr, cf = results["mr"], results["cf"]
    more = max(len(mr), len(cf)) >= 18
    # Проверяем только хеши публичных файлов каталога, без отправки данных игрока.
    hashes = list(dict.fromkeys(h for row in cf for h in row["fingerprints"]))[:150]
    matches = {}
    if mr and hashes:
        try:
            response = quick_request("POST", MR + "version_files", json={"hashes":hashes,"algorithm":"sha1"})
            if response.status_code == 200:
                matches = response.json()
        except (requests.RequestException, ValueError):
            pass
    by_id = {row["key"]:row for row in mr}
    remaining = []
    for row in cf:
        ids = {matches[h].get("project_id") for h in row.pop("fingerprints") if h in matches}
        twin = by_id.get(next(iter(ids))) if len(ids) == 1 else None
        if twin and not twin.get("alternative") and project_name(twin["name"]) == project_name(row["name"]):
            twin["alternative"] = row
        else:
            remaining.append(row)
    rows = [item for pair in zip_longest(mr, remaining) for item in pair if item]
    field = {"downloads":"count","updated":"updated","newest":"created"}.get(d.get("sort"))
    if field:
        rows.sort(key=lambda item:item.get(field) or (0 if field=="count" else ""), reverse=True)
    return dict(rows=rows, more=more, failed=failed)


def search(d, quick=False):
    if d["source"] == "all":
        return combined_search(d)
    p = d.get("pack")
    kind = d["type"]
    q = d["query"][:100]
    cat = d.get("category", "")
    sort = d.get("sort", "relevance")
    page = max(0, min(100, int(d.get("page", 0))))
    compat_only = d.get("compatibleOnly", True) is not False
    if p and kind == "mod" and compat_only and p["loader"] == "vanilla":
        return []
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
        project_id = re.fullmatch(r"#?([1-9][0-9]{3,9})", q.strip())
        if project_id:
            if page:
                return []
            project = api("mods/" + project_id[1], cf=True)
            if project.get("classId") != CLASSES[kind] or project.get("gameId") != 432:
                return []
            if p and compat_only and kind != "modpack":
                if not catalog_target_files({"source":"cf", "type":kind, "key":project_id[1]}, p):
                    return []
            rows = [project]
        else:
            rows = api("mods/search", params, True, quick=quick)
        cf_loader_names = {1: "forge", 4: "fabric", 5: "quilt", 6: "neoforge"}
        return [
            dict(
                key=str(x["id"]),
                name=x["name"],
                desc=x["summary"],
                image=(x.get("logo") or {}).get("thumbnailUrl", ""),
                gallery=((x.get("screenshots") or [{}])[0]).get("url" if d.get("coverOnly") else "thumbnailUrl")
                or ((x.get("screenshots") or [{}])[0]).get("url")
                or "",
                count=x["downloadCount"],
                created=x.get("dateCreated"),
                fingerprints=[file_sha1(f) for f in x.get("latestFiles") or [] if file_sha1(f)][:8],
                updated=x.get("dateModified", ""),
                author=((x.get("authors") or [{}])[0]).get("name", ""),
                categories=[c.get("name", "") for c in (x.get("categories") or [])[:3]],
                latestVersion=p["mc"] if p and compat_only and kind != "modpack" else ((x.get("latestFilesIndexes") or [{}])[0]).get("gameVersion", ""),
                gameVersions=list(dict.fromkeys(
                    idx["gameVersion"] for idx in (x.get("latestFilesIndexes") or [])
                    if idx.get("gameVersion")
                )),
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
        ), quick=quick,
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
            created=x.get("date_created"),
            updated=x.get("date_modified", ""),
            author=x.get("author", ""),
            categories=(x.get("categories") or [])[:3],
            latestVersion=p["mc"] if p and compat_only and kind != "modpack" else (vers[-1] if vers else ""),
            gameVersions=vers,
            loaders=[c for c in (x.get("categories") or []) if c in LOADERS],
            source="mr",
        )

    return [_mr_row(x) for x in rows]


def find_pack_covers(name):
    """Только точные совпадения среди сборок. Не используем логотипы модов."""
    from concurrent.futures import ThreadPoolExecutor
    query = re.sub(r"\s+\(\d+\)$", "", name.strip())
    key = project_name(query)
    if (len(key) < 3 or len(query) > 100 or not any(c.isalpha() for c in key)
            or re.search(r"[\\/:@]", query)
            or re.fullmatch(r"(?:minecraft)?(?:forge|neoforge|fabric|quilt|vanilla)?[\d.]*", key)
            or key in {"mods", "modpack", "сборка", "моясборка", "новаясборка", "импорт", "test"}):
        return []
    matches = []
    with ThreadPoolExecutor(max_workers=2) as pool:
        jobs = [pool.submit(search, dict(source=src, type="modpack", query=query,
                                        coverOnly=True), quick=True) for src in ("mr", "cf")]
        for job in jobs:
            try:
                rows = [row for row in job.result() if project_name(row["name"]) == key]
            except (Problem, requests.RequestException, ValueError, KeyError, TypeError):
                continue
            if len(rows) > 1:
                return []
            matches.extend(rows)
    if len(matches) > 1:
        authors = {project_name(row.get("author") or "") for row in matches}
        if "" in authors or len(authors) > 1:
            return []
    return list(dict.fromkeys(row["gallery"] for row in matches if row.get("gallery")))


def featured_modpacks(source="all"):
    from concurrent.futures import ThreadPoolExecutor
    from itertools import zip_longest
    # Подборки независимы: сбой одной площадки не скрывает остальные.
    groups = [("mr", "downloads", ""), ("cf", "downloads", ""),
              ("mr", "downloads", "optimization"), ("cf", "updated", ""),
              ("mr", "newest", "")]
    if source in ("cf", "mr"):
        groups = [(source, sort, cat) for sort, cat in [
            ("downloads", ""), ("downloads", "optimization"), ("updated", ""), ("newest", "")]]
    with ThreadPoolExecutor(max_workers=3) as pool:
        jobs = [pool.submit(search, dict(source=src, type="modpack", query="", sort=sort,
                                        category=cat, coverOnly=True), quick=True)
                for src, sort, cat in groups]
        lists = []
        for job in jobs:
            try:
                rows = job.result()
                lists.append([row for row in rows if row.get("gallery")])
            except (Problem, requests.RequestException, ValueError, KeyError, TypeError):
                continue
    return [row for group in zip_longest(*lists) for row in group if row][:32]


class ManualDownloadOnly(Problem):
    pass


def cf_file(project, fileid=None, kind=None, p=None, manual=False):
    project = int(project)
    if fileid:
        f = api(f"mods/{project}/files/{int(fileid)}", cf=True)
        if kind and kind != "modpack":
            versions = f.get("gameVersions", [])
            need(p["mc"] in versions and (kind != "mod" or p["loader"] in [x.lower() for x in versions]), "Версия не подходит этой сборке")
    else:
        params = {"pageSize": 25}
        if kind != "modpack":
            params["gameVersion"] = p["mc"]
        if kind == "mod":
            params["modLoaderType"] = LOADERS[p["loader"]]
        rows = api(f"mods/{project}/files", params, True)
        need(rows, "Нет совместимых файлов")
        available = [i for i in rows if i.get("downloadUrl")] or rows
        f = next((i for i in available if i["releaseType"] == 1), available[0])
    if not f.get("downloadUrl") and not manual:
        raise ManualDownloadOnly(
            "Этот проект на CurseForge доступен только для скачивания через браузер. Откройте страницу проекта, скачайте файл и добавьте его через «Импорт» или «Из файла»."
        )
    return dict(
        name=f["fileName"],
        url=f.get("downloadUrl"),
        hashes={"sha1": next((i["value"] for i in f["hashes"] if i["algo"] == 1), None)},
        ref={"cf": project, "file": f["id"]},
        deps=[dict(cf=x["modId"]) for x in f.get("dependencies", []) if x["relationType"] == 3],
        stable=f.get("releaseType") == 1,
        versionNumber=f.get("displayName") or f["fileName"],
        gameVersions=f.get("gameVersions") or [],
    )


def mr_file(project, version=None, kind=None, p=None):
    if version:
        v = api("version/" + slug(version))
        need(not project or v["project_id"] == project, "Версия относится к другому проекту")
        need(kind == "modpack" or p["mc"] in v["game_versions"], "Версия игры не подходит")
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


def getfile(ref, kind, p, manual=False):
    if "cf" in ref:
        return cf_file(ref["cf"], ref.get("file"), kind, p, manual)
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


def catalog_target_files(item, pack, quick=False):
    kind, key = item["type"], slug(item["key"])
    if kind == "mod" and pack["loader"] == "vanilla":
        return []
    if item["source"] == "mr":
        params = {"game_versions": json.dumps([pack["mc"]])}
        if kind == "mod":
            params["loaders"] = json.dumps([pack["loader"]])
        return api(f"project/{key}/version", params, quick=quick)
    params = {"gameVersion": pack["mc"], "pageSize": 25}
    if kind == "mod":
        params["modLoaderType"] = LOADERS[pack["loader"]]
    return api(f"mods/{int(key)}/files", params, cf=True, quick=quick)


def recommend(item, pack):
    mr = item["source"] == "mr"
    try:
        rows = catalog_target_files(item, pack, quick=True)
        stable = []
        for row in rows:
            if mr:
                if not row.get("files") or row.get("version_type") != "release":
                    continue
            elif not row.get("downloadUrl") or row.get("releaseType") != 1:
                continue
            stable.append(dict(source=item["source"], key=item["key"], versionId=str(row["id"]),
                               date=row.get("date_published" if mr else "fileDate") or ""))
        return max(stable, key=lambda x:x["date"], default=False)
    except (Problem, requests.RequestException, ValueError, KeyError):
        return None


def catalog_compatibility(item, pack):
    try:
        files_key = "files" if item["source"] == "mr" else "downloadUrl"
        return any(row.get(files_key) for row in catalog_target_files(item, pack))
    except (Problem, requests.RequestException, ValueError) as error:
        event(console=f"ERROR [Каталог] {type(error).__name__}: {error}"[:600])
        return None


def file_changes(key, file_id):
    try:
        return api(f"mods/{int(key)}/files/{int(file_id)}/changelog", cf=True) or ""
    except (Problem, requests.RequestException, ValueError):
        return None


def required_projects(row, mr):
    if mr:
        return [dep["project_id"] for dep in row.get("dependencies") or []
                if dep.get("dependency_type") == "required" and dep.get("project_id")]
    return [str(dep["modId"]) for dep in row.get("dependencies") or []
            if dep.get("relationType") == 3 and dep.get("modId")]


def project_details(d, folder):
    from concurrent.futures import ThreadPoolExecutor
    if d.get("mode") == "recommend":
        with ThreadPoolExecutor(max_workers=6) as pool:
            return list(pool.map(lambda item: recommend(item,d["pack"]),d["items"]))
    if d.get("mode") == "compatibility":
        with ThreadPoolExecutor(max_workers=4) as pool:
            return list(pool.map(lambda item: catalog_compatibility(item, d["pack"]), d["items"]))
    if d.get("mode") == "changelog":
        with ThreadPoolExecutor(max_workers=4) as pool:
            return list(pool.map(lambda file_id: file_changes(d["key"], file_id), d["ids"]))
    mr = d["source"] == "mr"
    key, kind, pack = slug(d["key"]), d["type"], d.get("pack")
    path = "project/" + key if mr else f"mods/{int(key)}"
    project = api(path, cf=not mr)
    links = {k: project.get(k) for k in ("source_url", "wiki_url", "discord_url")} if mr else project.get("links") or {}
    body = (project.get("body") if mr else api(path + "/description", cf=True)) or ""
    rows = api(path + "/version") if mr else api(path + "/files", {"pageSize": 40}, cf=True)
    def version_info(v):
        games = v.get("game_versions" if mr else "gameVersions") or []
        loaders = v.get("loaders") or [x.lower() for x in games if x.lower() in LOADERS]
        if not mr:
            games = [g for g in games if g.lower() not in LOADERS and g not in ("Client", "Server")]
        compatible = kind == "modpack" or bool(pack and pack["mc"] in games and
            (kind != "mod" or (pack["loader"] != "vanilla" and pack["loader"] in loaders)))
        files = v.get("files") or []
        file = next((f for f in files if f.get("primary")), files[0] if files else {})
        return dict(id=str(v["id"]), versionNumber=v.get("version_number") or v.get("displayName"),
            releaseType=v.get("version_type") or {1:"release",2:"beta",3:"alpha"}.get(v.get("releaseType")),
            gameVersions=games, loaders=loaders, datePublished=v.get("date_published") or v.get("fileDate"),
            downloads=v.get("downloads", v.get("downloadCount", 0)), fileName=file.get("filename") or v.get("fileName"),
            sha1=file_sha1(file if mr else v),
            size=file.get("size") or v.get("fileLength") or 0,
            changelog=(v.get("changelog") or "") if mr else None,
            available=bool(files if mr else v.get("downloadUrl")),
            compatible=compatible and bool(files if mr else v.get("downloadUrl")))

    visible_rows = rows[:40]
    versions = [version_info(row) for row in visible_rows]
    checked = mr or len(rows) < 40 or any(version["compatible"] for version in versions)
    if pack and kind != "modpack" and not any(version["compatible"] for version in versions):
        extra = []
        if mr:
            # Modrinth already returned its full list. Reuse older compatible releases.
            extra = [row for row in rows[40:] if version_info(row)["compatible"]][:8]
        elif not checked and (kind != "mod" or pack["loader"] != "vanilla"):
            try:
                extra = catalog_target_files(d, pack)
                checked = True
            except (Problem, requests.RequestException, ValueError) as error:
                event(console=f"ERROR [Версии] {type(error).__name__}: {error}"[:600])
        ids = {row["id"] for row in visible_rows}
        visible_rows.extend([row for row in extra if row["id"] not in ids][:8])
        versions = [version_info(row) for row in visible_rows]
    pattern = r"(?:https?://)?(?:www\.)?(?:youtube\.com/(?:watch\?(?:[^ \n]*?&)?v=|embed/)|youtu\.be/)([\w-]{11})(?![\w-])"
    ids = dict.fromkeys(re.findall(pattern, body + " " + str(links), re.ASCII))
    images = [x for x in project.get("gallery" if mr else "screenshots") or [] if x.get("url")]
    candidates = [i for i, version in enumerate(versions) if version["compatible"]]
    chosen = next((i for i in candidates if versions[i]["releaseType"] == "release"), next(iter(candidates), 0))
    deps = []
    for dep in dict.fromkeys(required_projects(visible_rows[chosen], mr) if visible_rows else []):
        try:
            data = api("project/" + slug(dep)) if mr else api(f"mods/{int(dep)}", cf=True)
            deps.append(data.get("title") or data.get("name") or dep)
        except (Problem, requests.RequestException, ValueError):
            deps.append(dep)
    return dict(title=project.get("title") or project.get("name"), body=body, versions=versions, compatibilityConfirmed=checked,
        updated=project.get("updated") or project.get("dateModified"),
        loaders=project.get("loaders") or list(dict.fromkeys(l for v in versions for l in v["loaders"])),
        gameVersions=project.get("game_versions") or list(dict.fromkeys(g for v in versions for g in v["gameVersions"])),
        dependencies=deps, captions=[x.get("title") or x.get("description") or "" for x in images],
        gallery=[x["url"] for x in images],
        videos=[dict(id=i,url="https://youtu.be/"+i) for i in ids], links=links,
        url=f"https://modrinth.com/project/{key}" if mr else links.get("websiteUrl"),
        icon_url=project.get("icon_url") or (project.get("logo") or {}).get("url"),
        downloads=project.get("downloads",project.get("downloadCount",0)), followers=project.get("followers",0),
        license=project.get("license"),categories=project.get("categories") or [])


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


def _modrinth_hashes(hashes, **filters):
    path = "version_files/update" if filters else "version_files"
    response = quick_request("POST", MR + path, json={
        "hashes": hashes, "algorithm": "sha1", **filters,
    })
    need(response.status_code == 200, "Modrinth временно недоступен")
    result = response.json()
    need(isinstance(result, dict), "Не удалось получить версии модов")
    return result


def _curseforge_match(file, digest, p):
    # Название только сужает поиск. Привязка допустима при точном совпадении файла.
    meta = _read_jar_meta(file)
    name = meta["modName"] or meta["modId"]
    if not name:
        return None
    params = dict(gameVersion=p["mc"], modLoaderType=LOADERS[p["loader"]])
    rows = api("mods/search", dict(params, gameId=432, classId=6,
               pageSize=18, searchFilter=name[:100]), True, quick=True)
    for project in rows[:2]:
        files = api(f"mods/{int(project['id'])}/files", dict(params, pageSize=40), True, quick=True)
        for row in files:
            if (file_sha1(row) or "").lower() == digest:
                return {"cf": project["id"], "file": row["id"], "sha1": digest}
    return None


def check_updates(folder, p, report=False, automatic=False):
    from concurrent.futures import ThreadPoolExecutor
    from collections import Counter
    refs = records(folder)
    mods = folder / "mods"
    need(not mods.is_symlink() and not getattr(mods, "is_junction", lambda: False)(), "Папка модов является ссылкой.")
    files = {}
    for file in sorted(mods.iterdir()) if mods.is_dir() else []:
        if file.is_symlink() or not file.is_file() or not file.name.lower().endswith((".jar", ".jar.disabled")):
            continue
        rel = "mods/" + file.name.removesuffix(".disabled")
        files[rel] = file if rel not in files else None
    if files:
        need(p["loader"] in LOADERS and p["loader"] != "vanilla",
             "Укажите загрузчик модов в настройках сборки.")
    errors = (Problem, requests.RequestException, OSError, ValueError, KeyError, TypeError)
    unknown, found, latest_by_path = {}, {}, {}
    failed = set()
    for rel, file in files.items():
        if not file:
            continue
        ref = refs.get(rel) or {}
        if ("cf" in ref or ("mr" in ref and not report)) and not ref.get("sha1"):
            found[rel] = ref
            continue
        try:
            with file.open("rb") as stream:
                digest = hashlib.file_digest(stream, "sha1").hexdigest()
            if ref.get("sha1") == digest and "cf" in ref:
                found[rel] = ref
            else:
                unknown[rel] = digest
        except OSError:
            failed.add(rel)

    paths = list(unknown)
    for start in range(0, len(paths), 100):
        chunk = paths[start:start+100]
        try:
            matches = _modrinth_hashes(list({unknown[rel] for rel in chunk}))
        except errors:
            failed.update(chunk)
            continue
        matched = {}
        for rel in chunk:
            digest = unknown[rel]
            current = matches.get(digest)
            if current and current.get("project_id") and current.get("id"):
                found[rel] = dict(mr=current["project_id"], version=current["id"], sha1=digest)
                matched[rel] = digest
        if not matched:
            continue
        try:
            newer = _modrinth_hashes(list(set(matched.values())), loaders=[p["loader"]],
                                      game_versions=[p["mc"]], version_types=["release"])
        except errors:
            failed.update(matched)
            continue
        for rel, digest in matched.items():
            v = newer.get(digest)
            current = matches[digest]
            if not v or v.get("project_id") != current["project_id"] or p["loader"] not in v.get("loaders", []) or p["mc"] not in v.get("game_versions", []):
                failed.add(rel)
                continue
            if v.get("id") == current["id"]:
                continue
            if v.get("version_type") != "release" or not v.get("date_published") or not current.get("date_published"):
                failed.add(rel)
                continue
            if v["date_published"] <= current["date_published"]:
                continue
            primary = next((f for f in v["files"] if f.get("primary")), None)
            if not primary or not v.get("id"):
                failed.add(rel)
            else:
                latest_by_path[rel] = dict(name=primary["filename"], versionNumber=v.get("version_number"),
                                           ref=dict(mr=v["project_id"], version=v["id"]))

    def lookup(rel):
        try:
            ref = found.get(rel) or _curseforge_match(files[rel], unknown[rel], p)
            if ref:
                source = "cf" if "cf" in ref else "mr"
                latest = getfile({source: ref[source]}, "mod", p)
                if latest.get("stable") is False:
                    return rel, None, None
                return rel, ref, latest
        except errors:
            return rel, None, None
        return rel, None, False

    pending = [rel for rel in files if files[rel] and rel not in failed and
               not (rel in unknown and rel in found)]
    with ThreadPoolExecutor(max_workers=4) as pool:
        for rel, ref, latest in pool.map(lookup, pending):
            if ref:
                found[rel] = ref
                latest_by_path[rel] = latest
            elif latest is None:
                failed.add(rel)

    def identity(ref):
        return str(ref.get("mr", "")), str(ref.get("cf", ""))
    counts = Counter(identity(ref) for ref in found.values())
    updates, checked = [], 0
    statuses = {file.name: "unknown" for file in files.values() if file}
    for rel, ref in found.items():
        if counts[identity(ref)] != 1 or rel in failed:
            continue
        checked += 1
        statuses[files[rel].name] = "current"
        source = "cf" if "cf" in ref else "mr"
        field = "file" if source == "cf" else "version"
        latest = latest_by_path.get(rel)
        if not latest or str(latest["ref"][field]) == str(ref.get(field)):
            continue
        if source == "cf" and int(latest["ref"][field]) <= int(ref.get(field) or 0):
            continue
        statuses[files[rel].name] = "update"
        updates.append(dict(path=rel, provider=source, projectId=str(ref[source]),
                            currentFile=Path(rel).name, latestFile=latest["name"],
                            latestVersion=latest.get("versionNumber") or str(latest["ref"][field]),
                            latestRef=latest["ref"], disabled=files[rel].name.endswith(".disabled")))
    for rel in failed:
        statuses[files[rel].name] = "failed"
    if not automatic and any(refs.get(rel) != ref for rel, ref in found.items()):
        save(folder, {**refs, **found})
    return dict(updates=updates, statuses=statuses, total=len(files), checked=checked, failed=len(failed)) if report else updates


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
    progress("Сохраняем копию модов…", stage="mod-update")
    ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H-%M-%SZ")
    snap = _rollback_root(root, p["id"]) / f"mods-rollback-{ts}"
    snap.mkdir(parents=True, exist_ok=True)
    snap_mods = snap / "mods"
    snap_mods.mkdir(exist_ok=True)
    refs_before = records(folder)
    (snap / "shdwn.tmp").write_text(json.dumps(refs_before, ensure_ascii=False), encoding="utf8")
    (snap / "shdwn.tmp").replace(snap / "shdwn.json")
    before_files = set()
    mods_dir = folder / "mods"
    if mods_dir.exists():
        for f in mods_dir.iterdir():
            if f.is_file():
                before_files.add(f.name)
                shutil.copy2(f, snap_mods / f.name)
    updated_count = 0
    try:
        for index, item in enumerate(items, 1):
            progress("Подбираем файлы…", stage="mod-update", current=index, total=len(items))
            ref = item["latestRef"]
            if item.get("path"):
                rel = content_path(item["path"])
                old_ref = refs_before.get(rel, {})
                provider = item.get("provider")
                need(provider in ("mr", "cf") and rel.startswith("mods/") and
                     str(old_ref.get(provider)) == str(ref.get(provider)) == str(item.get("projectId")),
                     "Список модов изменился. Проверьте обновления ещё раз.")
                if old_ref.get("sha1"):
                    src = folder / (rel + (".disabled" if item.get("disabled") else ""))
                    need(src.is_file() and not src.is_symlink(), "Файл мода изменился. Повторите проверку.")
                    with src.open("rb") as stream:
                        need(hashlib.file_digest(stream, "sha1").hexdigest() == old_ref["sha1"],
                             "Файл мода изменился. Повторите проверку.")
            install_content(folder, ref, "mod", p)
            updated_count += 1
        after_files = {f.name for f in mods_dir.iterdir() if f.is_file()} if mods_dir.exists() else set()
        added_files = sorted(after_files - before_files)
        (snap / "meta.tmp").write_text(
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
        (snap / "meta.tmp").replace(snap / "meta.json")
    except Exception:
        progress("Восстанавливаем предыдущие версии…", stage="mod-update")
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


def download_checkpoint(current, total, final=False):
    # Родитель отвечает только после возобновления. EOF также прерывает установку.
    import sys
    event(catalogCheckpoint=True, current=current, total=total, final=final)
    need(sys.stdin.buffer.readline() == b"continue\n", "Загрузка отменена")


def receive_file(f, target):
    if f["url"]:
        return download(f["url"], target, f["hashes"])
    import sys
    sha = f["hashes"].get("sha1")
    need(sha and re.fullmatch(r"[0-9a-fA-F]{40}",sha), "Не удалось проверить файл CurseForge.")
    while True:
        event(manualFile=f["name"], project=int(f["ref"]["cf"]), fileId=int(f["ref"]["file"]))
        line = sys.stdin.buffer.readline()
        need(line and line.startswith(b'"'), "Выбор файла отменён")
        src = Path(json.loads(line))
        need(src.is_file() and not src.is_symlink() and src.stat().st_size <= LIMIT, "Недоступный файл")
        target.parent.mkdir(parents=True, exist_ok=True)
        with src.open("rb") as inp, target.open("xb") as out:
            shutil.copyfileobj(inp, out)
        with target.open("rb") as inp:
            if hashlib.file_digest(inp, "sha1").hexdigest() == sha.lower():
                return
        target.unlink()
        progress("Файл не совпадает с версией из сборки. Выберите нужный файл.")


def install_content(folder, ref, kind, p, checkpoint=None):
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
    indexed = {}
    if kind == "mod":
        for jar in [*sub.glob("*.jar"), *sub.glob("*.jar.disabled")]:
            if not jar.is_symlink() and jar.is_file():
                mid = _read_jar_meta(jar)["modId"]
                if mid:
                    indexed[mid] = jar
    with tempfile.TemporaryDirectory(dir=folder.parent) as work:
        while queue:
            cur_ref = queue.pop(0)
            is_dep = bool(seen)
            cur_prov = "cf" if "cf" in cur_ref else "mr"
            cur_id = str(cur_ref[cur_prov])
            if is_dep and (cur_prov, cur_id) in installed_ids:
                continue
            if checkpoint:
                checkpoint(len(todo), len(todo) + 1 + len(queue))
            f = getfile(cur_ref, kind, p, True) if checkpoint and "cf" in cur_ref else getfile(cur_ref, kind, p)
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
            if checkpoint:
                checkpoint(len(todo), len(todo) + 1 + len(queue))
            progress("Загрузка · " + f["name"])
            temp = Path(work) / path
            receive_file(f, temp)
            if kind == "mod":
                mod_id = _read_jar_meta(temp)["modId"]
                if mod_id:
                    other = indexed.get(mod_id)
                    if other and other not in owned:
                        if not owned and other.stat().st_size == temp.stat().st_size:
                            with other.open("rb") as a, temp.open("rb") as b:
                                if hashlib.file_digest(a,"sha256").digest() == hashlib.file_digest(b,"sha256").digest():
                                    if is_dep:
                                        continue
                                    return "Уже установлено"
                        raise Problem("Мод уже есть в сборке: " + other.name + ". Проверьте версии перед заменой.")
                    indexed[mod_id] = temp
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
        if checkpoint:
            checkpoint(len(todo), len(todo), final=True)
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


def infer_mod_profile(samples, game=None, loader=None, build=""):
    from collections import Counter

    loaders, versions = Counter(), Counter()
    # Метаданные имеют приоритет перед именем в пределах одного файла.
    version_pattern = r"(?<![\d.])(?:1\.\d+(?:\.\d+)?|[2-9]\d\.\d+(?:\.\d+)?|\d{2}w\d{2}[a-z])(?!\d|\.\d)"
    for name, jar in samples:
        meta = _read_jar_meta(jar)
        from_name = re.search(r"(?<![a-z])(neoforge|forge|fabric|quilt)(?![a-z])", name, re.I)
        detected = meta["loaders"]
        loaders.update(detected or ([from_name[1].lower()] if from_name else []))
        match = re.search(version_pattern, str(meta["mcSpec"] or "")) or re.search(version_pattern, name, re.I)
        if match:
            versions[match[0]] += 1
    detected_loader = loaders.most_common(1)
    detected_version = versions.most_common(1)
    if (not loader or loader == "vanilla") and detected_loader:
        loader, build = detected_loader[0][0], ""
    return dict(mc=game or (detected_version[0][0] if detected_version else "1.21.4"),
                loader=loader or "vanilla", build=build)


def folder_mod_samples(folder):
    mods = folder / "mods"
    if mods.is_dir() and not mods.is_symlink():
        jars = sorted(p for p in mods.iterdir() if p.is_file() and not p.is_symlink() and p.suffix.lower() == ".jar")
        for jar in jars[:15]:
            yield jar.name, jar


def raw_pack_prefix(names):
    for name in names:
        parts = name.split("/")
        if parts[-1].lower().endswith(".jar") and parts[-2:-1] == ["mods"]:
            return "/".join(parts[:-2]) + ("/" if len(parts) > 2 else "")
    raise Problem("В архиве нет манифеста или папки mods с модами")


def archive_mod_samples(archive, prefixes):
    for prefix in prefixes:
        jars = sorted(n for n in archive.namelist() if re.fullmatch(re.escape(prefix) + r"mods/[^/]+\.jar", n, re.I))
        for name in jars[:15]:
            # Вложенный JAR должен поддерживать произвольный доступ для ZipFile.
            with tempfile.SpooledTemporaryFile(max_size=1024**2) as temp, archive.open(name) as source:
                shutil.copyfileobj(source, temp)
                temp.seek(0)
                yield Path(name).name, temp
        if jars:
            break


def inspect_archive(archive):
    with zipfile.ZipFile(archive) as z:
        names = [item.filename for item in checked_zip_entries(z, 2 * 1024**3, 19999)]

        def manifest(n):
            need(n in names and z.getinfo(n).file_size < 8 * 1024**2, "Неизвестный формат сборки")
            return json.loads(z.read(n))

        if "modrinth.index.json" in names:
            data = manifest("modrinth.index.json")
            deps = data["dependencies"]
            game = deps.get("minecraft")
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
        elif "manifest.json" in names:
            data = manifest("manifest.json")
            m = data["minecraft"]
            game = m.get("version")
            entry = next((x["id"] for x in m.get("modLoaders", []) if x.get("primary")), "vanilla")
            loader, _, build = entry.partition("-")
            files = [x for x in data["files"] if x.get("required", True)]
            prefixes = [safe(data.get("overrides", "overrides")) + "/"]
            fmt = "curseforge"
        elif "shdwn.json" in names:
            data = manifest("shdwn.json")
            game = data.get("mc")
            loader = data.get("loader")
            build = data.get("build", "")
            files = data["files"]
            prefixes = ["overrides/"]
            fmt = "shdwn"
        else:
            data = {"name": Path(archive).stem}
            game, loader, build, files = None, None, "", []
            prefixes = [raw_pack_prefix(names)]
            fmt = "zip"
        missing_game, missing_loader = not game, loader in (None, "", "vanilla")
        if missing_game or missing_loader:
            inferred = infer_mod_profile(archive_mod_samples(z, prefixes), game, loader, build)
            game, loader, build = inferred["mc"], inferred["loader"], inferred["build"]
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
                if rel in ("options.txt", "servers.dat") or (fmt == "zip" and rel.startswith("saves/")):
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
        )


def unpack(archive, folder, checkpoint=None):
    folder.mkdir(exist_ok=True, parents=True)
    progress("Проверка архива сборки…", stage="modpack")
    refs = {}
    skipped = 0
    with zipfile.ZipFile(archive) as z:
        names = [item.filename for item in checked_zip_entries(z, 2 * 1024**3, 19999)]

        def manifest(n):
            need(n in names and z.getinfo(n).file_size < 8 * 1024**2, "Неизвестный формат сборки")
            return json.loads(z.read(n))

        if "modrinth.index.json" in names:
            data = manifest("modrinth.index.json")
            deps = data["dependencies"]
            game = deps.get("minecraft")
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
            game = m.get("version")
            entry = next((x["id"] for x in m.get("modLoaders", []) if x.get("primary")), "vanilla")
            loader, _, build = entry.partition("-")
            files = [x for x in data["files"] if x.get("required", True)]
            prefixes = [safe(data.get("overrides", "overrides")) + "/"]
            fmt = "cf"
        elif "shdwn.json" in names:
            data = manifest("shdwn.json")
            game = data.get("mc")
            loader = data.get("loader")
            build = data.get("build", "")
            files = data["files"]
            prefixes = ["overrides/"]
            fmt = "own"
        else:
            data = {"name": Path(archive).stem}
            game, loader, build, files = None, None, "", []
            prefixes = [raw_pack_prefix(names)]
            fmt = "zip"
        missing_game, missing_loader = not game, loader in (None, "", "vanilla")
        if missing_game or missing_loader:
            inferred = infer_mod_profile(archive_mod_samples(z, prefixes), game, loader, build)
            game, loader, build = inferred["mc"], inferred["loader"], inferred["build"]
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
        destinations = set()
        for i, x in enumerate(files):
            if checkpoint:
                checkpoint(i, len(files))
            if fmt == "mr" or fmt == "own" and "path" in x and "downloads" in x:
                path = content_path(x["path"])
                need(path.casefold() not in destinations, "Список загрузок содержит повторяющийся путь.")
                destinations.add(path.casefold())
                download(x["downloads"][0], archive_target(folder, path), x["hashes"])
                refs[path] = {k: x[k] for k in ["path", "downloads", "hashes"]}
            else:
                if fmt == "cf":
                    f = cf_file(x["projectID"], x["fileID"], manual=bool(checkpoint))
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
                need(path.casefold() not in destinations, "Список загрузок содержит повторяющийся путь.")
                destinations.add(path.casefold())
                receive_file(f, archive_target(folder, path))
                refs[path] = f["ref"]
            if fmt == "own" and x.get("disabled"):
                archive_target(folder, path).rename(archive_target(folder, path + ".disabled"))
            progress("Загрузка файлов сборки…", stage="modpack", unit="files",
                     current=i + 1, total=len(files), percent=(i + 1) * 100 / len(files))
        if checkpoint:
            checkpoint(len(files), len(files), final=True)
        entries = [(prefix, name) for prefix in prefixes for name in names
                   if name.startswith(prefix) and not name.endswith("/")]
        if entries:
            progress("Распаковка сборки…", stage="modpack")
        last_report = 0
        for index, (prefix, name) in enumerate(entries, 1):
            rel = safe(name[len(prefix):])
            if rel not in ("options.txt", "servers.dat") and not (fmt == "zip" and rel.startswith("saves/")):
                try:
                    content_path(rel)
                except Problem:
                    skipped += 1
                    continue
            target = archive_target(folder, rel)
            target.parent.mkdir(exist_ok=True, parents=True)
            with z.open(name) as src, target.open("wb") as out:
                shutil.copyfileobj(src, out)
            now = time.monotonic()
            if now - last_report >= .18 or index == len(entries):
                progress("Распаковка сборки…", stage="modpack", unit="files",
                         current=index, total=len(entries), percent=index * 100 / len(entries))
                last_report = now
    if files and (missing_game or missing_loader):
        inferred = infer_mod_profile(folder_mod_samples(folder), None if missing_game and game == "1.21.4" else game, loader, build)
        game, loader, build = inferred["mc"], inferred["loader"], inferred["build"]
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


def _cmp_ver(a: tuple[int, ...], b: tuple[int, ...]) -> int:
    n = max(len(a), len(b), 3)
    pa = a + (0,) * (n - len(a))
    pb = b + (0,) * (n - len(b))
    return -1 if pa < pb else (1 if pa > pb else 0)


def _match_single_mc(expr: str, mc_ver: str) -> bool:
    e = expr.strip()
    if not e or e in ("*", "x") or "${" in e:
        return True
    mc_t = _ver_tuple(mc_ver)
    if not mc_t:
        return True
    if e.endswith(".x") or e.endswith(".*"):
        pref = _ver_tuple(e[:-2])
        return mc_t[: len(pref)] == pref if pref else True
    if e[0] in "[(" and e[-1] in "])":
        inner = e[1:-1].strip()
        if "," not in inner:
            t = _ver_tuple(inner)
            if not t:
                return True
            return e[0] == "[" and e[-1] == "]" and _cmp_ver(mc_t, t) == 0
        lo, hi = [x.strip() for x in inner.split(",", 1)]
        if lo:
            lo_t = _ver_tuple(lo)
            if lo_t:
                c = _cmp_ver(mc_t, lo_t)
                if c < 0 if e[0] == "[" else c <= 0:
                    return False
        if hi:
            hi_t = _ver_tuple(hi)
            if hi_t:
                c = _cmp_ver(mc_t, hi_t)
                if c > 0 if e[-1] == "]" else c >= 0:
                    return False
        return True
    if e.startswith("~"):
        t = _ver_tuple(e[1:])
        if not t:
            return True
        if _cmp_ver(mc_t, t) < 0:
            return False
        upper = (t[0], t[1] + 1, 0) if len(t) >= 2 else (t[0] + 1, 0, 0)
        return _cmp_ver(mc_t, upper) < 0
    if e.startswith("^"):
        t = _ver_tuple(e[1:])
        if not t:
            return True
        return _cmp_ver(mc_t, t) >= 0 and _cmp_ver(mc_t, (t[0] + 1, 0, 0)) < 0
    for op in (">=", "<=", ">", "<", "="):
        if e.startswith(op):
            t = _ver_tuple(e[len(op) :])
            if not t:
                return True
            c = _cmp_ver(mc_t, t)
            if op == ">=":
                return c >= 0
            if op == "<=":
                return c <= 0
            if op == ">":
                return c > 0
            if op == "<":
                return c < 0
            return c == 0
    t = _ver_tuple(e)
    return _cmp_ver(mc_t, t) == 0 if t else True


def _split_maven_ranges(spec: str) -> list[str]:
    out, cur, depth = [], [], 0
    for ch in spec:
        if ch in "[(":
            depth += 1
        elif ch in "])":
            depth = max(0, depth - 1)
        if ch == "," and depth == 0:
            part = "".join(cur).strip()
            if part:
                out.append(part)
            cur = []
        else:
            cur.append(ch)
    tail = "".join(cur).strip()
    if tail:
        out.append(tail)
    return out


def _mc_spec_compatible(spec, mc_ver: str) -> bool:
    if not spec or not mc_ver:
        return True
    if isinstance(spec, list):
        return any(_mc_spec_compatible(x, mc_ver) for x in spec)
    if isinstance(spec, str):
        s = spec.strip()
        if not s or "${" in s:
            return True
        if "||" in s:
            return any(_mc_spec_compatible(part, mc_ver) for part in s.split("||"))
        maven_parts = _split_maven_ranges(s)
        if len(maven_parts) > 1:
            return any(_mc_spec_compatible(part, mc_ver) for part in maven_parts)
        tokens = s.split()
        if len(tokens) > 1 and all(any(tok.startswith(p) for p in (">", "<", "=", "~", "^", "[", "(")) for tok in tokens):
            return all(_match_single_mc(tok, mc_ver) for tok in tokens)
        return _match_single_mc(s, mc_ver)
    return True


def _format_mc_spec(spec) -> str:
    if not spec:
        return ""
    if isinstance(spec, list):
        vals = [str(x).strip() for x in spec if str(x).strip() and "${" not in str(x)]
        return " / ".join(vals)
    s = str(spec).strip()
    return "" if "${" in s else s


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
        "isZip": False,
        "hasDescriptor": False,
        "loaders": [],
        "mcSpec": None,
        "modId": "",
        "modName": "",
        "modVersion": "",
        "iconPath": "",
    }
    try:
        with zipfile.ZipFile(jar_path) as z:
            meta["isZip"] = True
            names = set(z.namelist())
            if "fabric.mod.json" in names and z.getinfo("fabric.mod.json").file_size < 1024**2:
                info = json.loads(z.read("fabric.mod.json").decode("utf8", errors="replace"))
                meta["hasDescriptor"] = True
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
                meta["hasDescriptor"] = True
                ql = qinfo.get("quilt_loader") or {}
                for dep in ql.get("depends") or []:
                    if isinstance(dep, dict) and dep.get("id") == "minecraft":
                        meta["mcSpec"] = meta["mcSpec"] or dep.get("versions")
                meta["loaders"].append("quilt")
                if not meta["modId"]:
                    meta["modId"] = str(ql.get("id", ""))
                    md = ql.get("metadata") or {}
                    meta["modName"] = str(md.get("name") or meta["modId"])
                    meta["modVersion"] = str(ql.get("version") or "")
                    meta["iconPath"] = _pick_fabric_icon(md.get("icon"))
            for toml_name, default_ldr in (("META-INF/neoforge.mods.toml", "neoforge"), ("META-INF/mods.toml", "forge")):
                if toml_name in names and z.getinfo(toml_name).file_size < 1024**2:
                    tdata = tomllib.loads(z.read(toml_name).decode("utf8", errors="replace"))
                    meta["hasDescriptor"] = True
                    deps_root = tdata.get("dependencies") or {}
                    dep_lists = list(deps_root.values()) if isinstance(deps_root, dict) else []
                    if default_ldr == "neoforge":
                        meta["loaders"].append("neoforge")
                    else:
                        has_neo, has_forge = False, False
                        for lst in dep_lists:
                            if not isinstance(lst, list):
                                continue
                            for dep in lst:
                                if not isinstance(dep, dict):
                                    continue
                                did = str(dep.get("modId") or "").lower()
                                if did == "neoforge":
                                    has_neo = True
                                elif did == "forge":
                                    has_forge = True
                        if has_neo and not has_forge:
                            meta["loaders"].append("neoforge")
                        elif has_neo and has_forge:
                            meta["loaders"].extend(["forge", "neoforge"])
                        else:
                            meta["loaders"].append("forge")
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
                    if not meta["mcSpec"]:
                        search_lists = []
                        if meta["modId"] and isinstance(deps_root, dict) and isinstance(deps_root.get(meta["modId"]), list):
                            search_lists.append(deps_root[meta["modId"]])
                        search_lists.extend(dep_lists)
                        for lst in search_lists:
                            if not isinstance(lst, list):
                                continue
                            for dep in lst:
                                if isinstance(dep, dict) and dep.get("modId") == "minecraft":
                                    vr = dep.get("versionRange")
                                    if isinstance(vr, str) and "${" not in vr:
                                        meta["mcSpec"] = vr
                                        break
                            if meta["mcSpec"]:
                                break
            if "mcmod.info" in names and z.getinfo("mcmod.info").file_size < 1024**2:
                raw_info = json.loads(z.read("mcmod.info").decode("utf8", errors="replace"), strict=False)
                meta["hasDescriptor"] = True
                if "forge" not in meta["loaders"]:
                    meta["loaders"].append("forge")
                items = raw_info if isinstance(raw_info, list) else (raw_info.get("modList") if isinstance(raw_info, dict) else [])
                if isinstance(items, list) and items and isinstance(items[0], dict):
                    m0 = items[0]
                    if not meta["modId"]:
                        meta["modId"] = str(m0.get("modid") or "")
                        meta["modName"] = str(m0.get("name") or meta["modId"])
                        v_raw = str(m0.get("version") or "")
                        if v_raw and not v_raw.startswith("${"):
                            meta["modVersion"] = v_raw
                    if not meta["mcSpec"]:
                        mcv = m0.get("mcversion")
                        if isinstance(mcv, str) and mcv.strip() and "${" not in mcv:
                            meta["mcSpec"] = mcv.strip()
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


def validate_mod_files(paths, p):
    pack_loader = str((p or {}).get("loader", "vanilla")).lower()
    mc_ver = str((p or {}).get("mc", ""))
    accepted = {
        "fabric": {"fabric"},
        "quilt": {"quilt", "fabric"},
        "forge": {"forge"},
        "neoforge": {"neoforge", "forge"} if mc_ver == "1.20.1" else {"neoforge"},
        "vanilla": set(),
    }.get(pack_loader, {pack_loader})
    loader_ru = {
        "fabric": "Fabric",
        "quilt": "Quilt",
        "forge": "Forge",
        "neoforge": "NeoForge",
        "vanilla": "Vanilla",
    }
    pack_str = f"{loader_ru.get(pack_loader, pack_loader)} {mc_ver}".strip()
    out = []
    for raw in paths or []:
        fp = str(raw or "")
        name = Path(fp).name or fp
        if pack_loader == "vanilla":
            out.append({
                "path": fp,
                "name": name,
                "ok": False,
                "reason": "На сборку Vanilla нельзя установить моды — смените загрузчик на Forge, Fabric, NeoForge или Quilt в настройках сборки",
            })
            continue
        jar = Path(fp)
        if not name.lower().endswith(".jar") or not jar.is_file():
            out.append({
                "path": fp,
                "name": name,
                "ok": False,
                "reason": f"Файл «{name}» не является .jar-модом Minecraft",
            })
            continue
        meta = _read_jar_meta(jar)
        if not meta["isZip"] or not meta["hasDescriptor"]:
            out.append({
                "path": fp,
                "name": name,
                "ok": False,
                "reason": f"Файл «{name}» не является модом Minecraft",
            })
            continue
        detected = list(dict.fromkeys(meta["loaders"]))
        loader_ok = bool(set(detected) & accepted) if detected else False
        mc_ok = _mc_spec_compatible(meta["mcSpec"], mc_ver) if meta["mcSpec"] else True
        if not loader_ok or not mc_ok:
            req_loaders = "/".join(loader_ru.get(x, x) for x in detected)
            req_mc = _format_mc_spec(meta["mcSpec"])
            req_str = f"{req_loaders} {req_mc}".strip() or "другая конфигурация"
            out.append({
                "path": fp,
                "name": name,
                "ok": False,
                "reason": f"Файл «{name}» не подходит: требуется {req_str}, а ваша сборка — {pack_str}",
            })
            continue
        out.append({
            "path": fp,
            "name": name,
            "ok": True,
            "modName": meta["modName"] or "",
            "modVersion": meta["modVersion"] or "",
        })
    return out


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
        "neoforge": {"neoforge", "forge"} if mc_ver == "1.20.1" else {"neoforge"},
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
    if cmd == "inferModProfile":
        return infer_mod_profile(folder_mod_samples(Path(d["path"])), d.get("mc"), d.get("loader"), d.get("build", ""))
    if cmd == "findPackCovers":
        return find_pack_covers(d["name"])
    if cmd == "search":
        return search(d)
    if cmd == "featuredModpacks":
        return featured_modpacks(d.get("source", "all"))
    if cmd == "projectDetails":
        return project_details(d, base / (p.get("dir") or p["id"]) if p else base)
    if cmd == "projectInfo":
        return project_info(d, base / (p.get("dir") or p["id"]) if p else base)
    if cmd == "optimizationPreset":
        return optimization_preset(d, base / (p.get("dir") or p["id"]))
    if cmd == "checkUpdates":
        return check_updates(base / (p.get("dir") or p["id"]), p, report=True, automatic=d.get("automatic", False))
    if cmd == "updateMods":
        return update_mods(root, base / (p.get("dir") or p["id"]), p, d.get("items", []))
    if cmd == "rollbackMods":
        return rollback_mods(root, base / (p.get("dir") or p["id"]), p)
    if cmd == "hasModRollback":
        return has_mod_rollback(root, p["id"])
    if cmd == "inspectArchive":
        return inspect_archive(d["path"])
    if cmd == "inspectMods":
        return inspect_mods(base / (p.get("dir") or p["id"]), root / "icons", p)
    if cmd == "validateModFiles":
        return validate_mod_files(d.get("paths") or [], p)
    if cmd == "modVersions":
        return mod_versions(d)
    if cmd == "switchModVersion":
        return switch_mod_version(base / (p.get("dir") or p["id"]), d)
    if cmd == "export":
        return export_pack(base / (p.get("dir") or p["id"]), d["path"], p, d.get("mode", "light"))
    with tempfile.TemporaryDirectory(dir=base) as work:
        checkpoint = download_checkpoint if cmd == "install" and d.get("catalogGate") else None
        if cmd == "install":
            ref = {d["source"]: slug(d["key"])}
            kind = d["type"]
            if d.get("versionId"):
                ref["version" if d["source"] == "mr" else "file"] = slug(d["versionId"])
            if kind != "modpack" and d.get("batch") and (d["source"], str(d["key"])) in _installed_project_ids(base / (p.get("dir") or p["id"])):
                return "Уже установлено"
            if kind != "modpack":
                return install_content(base / (p.get("dir") or p["id"]), ref, kind, p, checkpoint)
            if checkpoint:
                checkpoint(0, 1)
            f = getfile(ref, kind, p)
            archive = Path(work) / "bundle.zip"
            if checkpoint:
                checkpoint(0, 1)
            download(f["url"], archive, f["hashes"], f["name"])
            if checkpoint:
                checkpoint(1, 1)
        else:
            archive = d["path"]
        folder = Path(work) / "new"
        folder.mkdir()
        result = unpack(archive, folder, checkpoint)
        folder.rename(base / d["newId"])
        return result
