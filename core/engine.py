"""ShdwnCraft game worker. One request per process; progress via JSON lines."""
import json, sys, os, re, subprocess, time, uuid, hashlib, secrets, contextlib, shlex, base64
from pathlib import Path
from urllib.parse import urlencode, urlparse, parse_qs
import minecraft_launcher_lib as mc
import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry
from urllib3.exceptions import ProtocolError

LAUNCHER_VERSION = "1.0.0-rc.1"

# Bound all provider requests, including calls from the launcher library.
class TimedSession(requests.Session):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        retry = Retry(
            total=5,
            connect=5,
            read=5,
            status=4,
            backoff_factor=0.5,
            status_forcelist=[429, 500, 502, 503, 504],
            allowed_methods=frozenset(["GET", "HEAD", "POST"]),
        )
        adapter = HTTPAdapter(pool_connections=32, pool_maxsize=32, max_retries=retry)
        self.mount("https://", adapter)
        self.mount("http://", adapter)

    def request(self, *args, **kwargs):
        if kwargs.get("timeout") is None:
            kwargs["timeout"] = (12, 60)
        method = str(args[0] if args else kwargs.get("method", "GET")).upper()
        is_stream = bool(kwargs.get("stream"))
        for attempt in range(3):
            try:
                return super().request(*args, **kwargs)
            except (
                requests.exceptions.ChunkedEncodingError,
                requests.exceptions.ConnectionError,
                ProtocolError,
            ):
                if attempt >= 2 or method not in ("GET", "HEAD") or is_stream:
                    raise
                time.sleep(0.5 * (attempt + 1))


requests.sessions.Session = TimedSession
requests.Session = TimedSession
from minecraft_launcher_lib import microsoft_account as msa
from http.server import HTTPServer, BaseHTTPRequestHandler

if __name__ == "__main__":
    sys.modules["engine"] = sys.modules[__name__]


class Problem(Exception):
    pass


@contextlib.contextmanager
def installer_output():
    # Java installers and loader libraries may write unstructured logs to stdout.
    # Never mix them into the JSON channel used by the Electron parent.
    global protocol
    with os.fdopen(os.dup(sys.stdout.fileno()), "w", encoding="utf8") as saved:
        protocol = saved
        try:
            os.dup2(sys.stderr.fileno(), sys.stdout.fileno())
            with contextlib.redirect_stdout(sys.stderr):
                yield
        finally:
            os.dup2(saved.fileno(), sys.stdout.fileno())
            protocol = sys.stdout


protocol = sys.stdout


def event(**payload):
    print(json.dumps(payload, ensure_ascii=True), flush=True, file=protocol)


def progress(msg, **meta):
    payload = {"progress": msg}
    for k, v in meta.items():
        if v is not None:
            payload[k] = v
    event(**payload)


def need(ok, msg):
    if not ok:
        raise Problem(msg)


def _translate_status(raw, current="Подготовка файлов…"):
    text = str(raw or "").strip()
    if re.fullmatch(r"Download [0-9a-f]{40}", text, re.I):
        return current
    low = text.lower()
    if "client" in low:
        return "Загрузка клиента Minecraft…"
    if "librar" in low:
        return "Загрузка библиотек…"
    if "asset" in low:
        return "Загрузка ресурсов игры…"
    if "jvm" in low or "runtime" in low or "java" in low:
        return "Подготовка среды Java…"
    if "extract" in low or "unpack" in low:
        return "Распаковка компонентов…"
    if "install" in low:
        return "Установка загрузчика…"
    if low.startswith("download "):
        return current
    return text or current


def oauth(kind, refresh=""):
    ms = kind == "Microsoft"
    client = os.getenv("SHD_MSA_ID" if ms else "SHD_ELY_ID")
    secret = os.getenv("SHD_ELY_SECRET")
    need(
        client and (ms or True),
        "Для входа через "
        + kind
        + " не настроен идентификатор приложения.",
    )
    redirect = "http://localhost:38643/"
    ely_verifier = ""
    if not refresh:
        state = secrets.token_urlsafe(32)
        code = []

        class Callback(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):
                u = urlparse(self.path)
                q = parse_qs(u.query)
                if (
                    u.path != "/"
                    or self.headers.get("Host") != "localhost:38643"
                    or q.get("state") != [state]
                ):
                    self.send_error(400)
                    return
                code.append(q.get("code", [""])[0])
                self.send_response(200)
                self.send_header("Content-Type", "text/plain; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(
                    "Вернитесь в ShdwnCraft. Эту вкладку можно закрыть.".encode()
                )

        if ms:
            url, _, verifier = msa.get_secure_login_data(client, redirect, state)
        else:
            ely_params = dict(
                client_id=client,
                redirect_uri=redirect,
                scope="account_info offline_access",
                response_type="code",
                state=state,
            )
            if not secret:
                ely_verifier = secrets.token_urlsafe(48)
                challenge = (
                    base64.urlsafe_b64encode(
                        hashlib.sha256(ely_verifier.encode()).digest()
                    )
                    .rstrip(b"=")
                    .decode()
                )
                ely_params["code_challenge"] = challenge
                ely_params["code_challenge_method"] = "S256"
            url = "https://account.ely.by/oauth2/v1?" + urlencode(ely_params)
        class ReuseHTTPServer(HTTPServer):
            allow_reuse_address = True

        with ReuseHTTPServer(("127.0.0.1", 38643), Callback) as server:
            server.timeout = 1
            end = time.monotonic() + 180
            progress("Завершите вход в браузере…", stage="auth")
            event(browser=url)
            while not code and time.monotonic() < end:
                server.handle_request()
        need(code and code[0], "Вход отменён или истекло время ожидания.")
    if ms:
        if refresh:
            r = requests.post(
                "https://login.microsoftonline.com/consumers/oauth2/v2.0/token",
                data=dict(
                    client_id=client,
                    grant_type="refresh_token",
                    scope="XboxLive.signin offline_access",
                    refresh_token=refresh,
                ),
                timeout=25,
            )
            need(r.ok, "Повтори вход через Microsoft в разделе «Аккаунты».")
            token = r.json()
        else:
            token = msa.get_authorization_token(
                client, None, redirect, code[0], verifier
            )
        need(token.get("access_token"), "Не удалось завершить вход Microsoft.")
        xbox = msa.authenticate_with_xbl(token["access_token"])
        need(xbox.get("Token"), "Проверьте настройку профиля Xbox.")
        xsts = msa.authenticate_with_xsts(xbox["Token"])
        need(
            xsts.get("Token"),
            "Xbox не разрешил вход. Проверьте настройки аккаунта.",
        )
        identity = xsts["DisplayClaims"]["xui"][0]
        session = msa.authenticate_with_minecraft(identity["uhs"], xsts["Token"])
        need(
            session.get("access_token"),
            "Minecraft Services не подтвердил доступ приложения.",
        )
        profile = msa.get_profile(session["access_token"])
        need(
            profile.get("id") and profile.get("name"),
            "Нужен игровой профиль Minecraft Java Edition.",
        )
        profile.update(
            access_token=session["access_token"],
            refresh_token=token.get("refresh_token", refresh),
        )
        return dict(
            id=profile["id"],
            name=profile["name"],
            refresh=profile["refresh_token"],
            token=profile["access_token"],
            xuid=identity.get("xid", ""),
        )
    args = dict(client_id=client)
    if secret:
        args["client_secret"] = secret
    if refresh:
        args.update(
            grant_type="refresh_token",
            refresh_token=refresh,
            scope="account_info offline_access",
        )
    else:
        args.update(
            grant_type="authorization_code", code=code[0], redirect_uri=redirect
        )
        if ely_verifier:
            args["code_verifier"] = ely_verifier
    r = requests.post(
        "https://account.ely.by/api/oauth2/v1/token", data=args, timeout=25
    )
    r.raise_for_status()
    t = r.json()
    r = requests.get(
        "https://account.ely.by/api/account/v1/info",
        headers={"Authorization": "Bearer " + t["access_token"]},
        timeout=25,
    )
    r.raise_for_status()
    a = r.json()
    return dict(
        id=a["uuid"].replace("-", ""),
        name=a["username"],
        refresh=t.get("refresh_token", refresh),
        token=t["access_token"],
    )


def offline(name):
    need(re.fullmatch("[a-zA-Z0-9_]{3,16}", name), "Недопустимый ник")
    digest = hashlib.md5(("OfflinePlayer:" + name).encode()).digest()
    return dict(id=uuid.UUID(bytes=digest, version=3).hex, name=name, token="0")


NEOFORGE_MAVEN_VERSIONS_URL = (
    "https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge"
)


def neoforge_versions_for_mc(mc_ver: str, all_versions: list[str]) -> list[str]:
    """Фильтрует релизные версии NeoForge под 1.20.x, 1.21.x и 26.x (от новых к старым)."""
    mc_clean = str(mc_ver or "").strip()
    if not mc_clean or not isinstance(all_versions, list):
        return []
    parts = mc_clean.split(".")
    prefixes: list[str] = []
    if parts[0] == "1" and len(parts) >= 2:
        minor = parts[1]
        patch = parts[2] if len(parts) >= 3 else "0"
        prefixes.append(f"{minor}.{patch}.")
    else:
        # Версии формата 26.1 -> 26.1.0.*, 26.1.1 -> 26.1.1.*
        if len(parts) == 2:
            prefixes.append(f"{parts[0]}.{parts[1]}.0.")
            prefixes.append(f"{parts[0]}.{parts[1]}.")
        elif len(parts) >= 3:
            prefixes.append(f"{parts[0]}.{parts[1]}.{parts[2]}.")

    matched: list[str] = []
    for raw in all_versions:
        v = str(raw or "").strip()
        if not v or v.startswith("0."):
            continue
        if len(parts) == 2 and parts[0] != "1":
            if v.startswith(prefixes[0]):
                matched.append(v)
            elif v.startswith(prefixes[1]):
                rest = v[len(prefixes[1]) :]
                first_seg = rest.split(".", 1)[0].split("-", 1)[0]
                if first_seg == "0" or "." not in rest:
                    matched.append(v)
        elif any(v.startswith(pref) for pref in prefixes):
            matched.append(v)
    matched.reverse()
    return matched


def neoforge_loader_versions(mc_ver: str) -> list[str]:
    if not mc_ver:
        return []
    try:
        r = requests.get(NEOFORGE_MAVEN_VERSIONS_URL, timeout=15)
        if r.ok:
            data = r.json()
            versions = neoforge_versions_for_mc(mc_ver, data.get("versions") or [])
            if versions:
                return versions
    except Exception:
        pass
    try:
        mod = mc.mod_loader.get_mod_loader("neoforge")
        return list(mod.get_loader_versions(mc_ver, False))
    except Exception:
        return []


def loader_versions(d):
    loader = d.get("loader", "vanilla")
    mc_ver = d.get("mc", "")
    if loader == "vanilla" or not mc_ver:
        return []
    if loader == "neoforge":
        return neoforge_loader_versions(mc_ver)[:40]
    mod = mc.mod_loader.get_mod_loader(loader)
    try:
        items = mod.get_loader_versions(mc_ver, False)
    except Exception:
        return []
    return list(items)[:40]


def _read_crash_tail(folder: Path) -> str:
    chunks = []
    for rel in ("logs/latest.log", "logs/launcher-launch.log"):
        f = folder / rel
        if f.is_file():
            try:
                raw = f.read_bytes()[-24576:].decode("utf8", errors="replace")
                if raw.strip():
                    chunks.append(f"--- {rel} ---\n{raw}")
            except OSError:
                pass
    return "\n".join(chunks)[-32768:]


def _parse_jvm_args(raw: str, ram: int, memory_mode: str = "auto", java_major: int = 21):
    args = ["-Xmx" + str(ram) + "M"]
    user_tokens = []
    if raw and isinstance(raw, str):
        try:
            extra = shlex.split(raw, posix=False)
        except ValueError:
            extra = raw.split()
        for token in extra:
            t = token.strip().strip('"')
            if not t or t.startswith("-Xmx"):
                continue
            user_tokens.append(t)

    has_gc_flag = any("Use" in t and "GC" in t for t in user_tokens)
    if not has_gc_flag:
        if memory_mode == "smooth" and java_major >= 21:
            args.extend(["-XX:+UseZGC", "-XX:+ZGenerational"])
        elif memory_mode in ("large", "smooth"):
            args.extend([
                "-XX:+UseG1GC",
                "-XX:+ParallelRefProcEnabled",
                "-XX:MaxGCPauseMillis=200",
                "-XX:+UnlockExperimentalVMOptions",
                "-XX:+DisableExplicitGC",
                "-XX:G1NewSizePercent=30",
                "-XX:G1MaxNewSizePercent=40",
                "-XX:G1HeapRegionSize=8M",
                "-XX:G1ReservePercent=20",
            ])

    args.extend(user_tokens)
    return args


def game(d):
    p = d["pack"]
    root = Path(d["root"])
    base = root / "game"
    folder = root / "instances" / p["id"]
    folder.mkdir(exist_ok=True, parents=True)
    v = p["mc"]
    loader = p["loader"]
    marker = root / "installs" / (p["id"] + ".json")
    spec = [v, loader, p["build"]]
    info = json.loads(marker.read_text(encoding="utf8")) if marker.exists() else {}
    ready = (
        info.get("spec") == spec
        and (base / "versions" / v / (v + ".jar")).is_file()
        and (base / "versions" / info.get("version", "") / (info.get("version", "") + ".json")).is_file()
    )
    last = [0.0]
    mx = [0]
    status_label = ["Подготовка файлов…"]

    def set_status(text):
        next_label = _translate_status(text, status_label[0])
        now = time.monotonic()
        if next_label != status_label[0] or now - last[0] > 0.35:
            status_label[0] = next_label
            progress(status_label[0], stage="install", current=0, total=mx[0] or None)
            last[0] = now

    def report(i):
        now = time.monotonic()
        if now - last[0] > 0.35 or (mx[0] and i >= mx[0]):
            pct = round(min(100, (i * 100 / mx[0])), 1) if mx[0] else None
            msg = f"{status_label[0]} ({i} / {mx[0]})" if mx[0] else f"{status_label[0]} ({i})"
            progress(
                msg,
                stage="install",
                current=i,
                total=mx[0] or None,
                percent=pct,
            )
            last[0] = now

    cb = {
        "setStatus": set_status,
        "setMax": lambda x: mx.__setitem__(0, int(x or 0)),
        "setProgress": report,
    }
    install = not ready or d["cmd"] == "repair"
    if install:
        progress(f"Проверка Minecraft {v} и Java…", stage="install")
        if not (base / "versions" / v / (v + ".json")).exists():
            r = requests.get(
                "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json",
                timeout=30,
            )
            r.raise_for_status()
            row = next(
                (
                    x
                    for x in r.json()["versions"]
                    if x["id"] == v and x["type"] in ["release", "snapshot"]
                ),
                None,
            )
            need(row, "Версия не найдена у Mojang")
            mc.install.do_version_install(
                v, str(base), cb, url=row["url"], sha1=row["sha1"]
            )
        else:
            mc.install.install_minecraft_version(v, str(base), callback=cb)
        need(
            (base / "versions" / v / (v + ".jar")).is_file(),
            "Загрузка клиента не завершена. Повторите проверку.",
        )
    runtime = mc.runtime.get_version_runtime_information(v, str(base)) or {
        "name": "jre-legacy",
        "javaMajorVersion": 8,
    }
    java = p["java"] or mc.runtime.get_executable_path(runtime["name"], str(base))
    if not java:
        progress(
            f"Загрузка Java {runtime.get('javaMajorVersion', '')} от Mojang…",
            stage="java",
        )
        mc.runtime.install_jvm_runtime(runtime["name"], str(base), callback=cb)
        java = mc.runtime.get_executable_path(runtime["name"], str(base))
    need(
        java and Path(java).is_file(),
        "Java не найдена. Укажите java.exe в настройках сборки.",
    )
    detected_java_major = int(runtime.get("javaMajorVersion") or 21)
    if p["java"]:
        s = subprocess.run(
            [java, "-version"], capture_output=True, timeout=15
        ).stderr.decode(errors="ignore")
        major = re.search(r'version "(?:1\.)?(\d+)', s)
        need(
            major and int(major[1]) >= runtime["javaMajorVersion"],
            "Нужна Java " + str(runtime["javaMajorVersion"]) + " или новее.",
        )
        detected_java_major = int(major[1])
    if install:
        version = v
        build = ""
        if loader != "vanilla":
            progress("Установка " + loader + "…", stage="loader")
            if loader == "neoforge":
                nf_versions = neoforge_loader_versions(v)
                need(
                    nf_versions,
                    f"Для Minecraft {v} ещё нет версий NeoForge. Попробуйте выбрать другую версию игры или Fabric.",
                )
                build = p["build"] or (info.get("build") if ready else None) or nf_versions[0]
                need(
                    build in nf_versions,
                    f"Выбранная версия NeoForge ({build}) не подходит для Minecraft {v}.",
                )
                mod = mc.mod_loader.get_mod_loader("neoforge")
                with installer_output():
                    if mod.is_minecraft_version_supported(v):
                        version = mod.install(
                            v, str(base), loader_version=build, callback=cb, java=str(java)
                        )
                    else:
                        import tempfile
                        lp = base / "launcher_profiles.json"
                        if not lp.exists():
                            lp.write_text(json.dumps({"profiles": {}}), encoding="utf8")
                        inst_url = f"https://maven.neoforged.net/releases/net/neoforged/neoforge/{build}/neoforge-{build}-installer.jar"
                        with tempfile.TemporaryDirectory(prefix="shd-nf-") as nf_tmp:
                            inst_jar = Path(nf_tmp) / "neoforge-installer.jar"
                            r_inst = requests.get(inst_url, timeout=45, stream=True)
                            r_inst.raise_for_status()
                            with inst_jar.open("wb") as fout:
                                for chunk in r_inst.iter_content(131072):
                                    if chunk:
                                        fout.write(chunk)
                            subprocess.run(
                                [str(java), "-jar", str(inst_jar), "--install-client", str(base)],
                                stdout=subprocess.PIPE,
                                stderr=subprocess.PIPE,
                                cwd=nf_tmp,
                                check=True,
                            )
                        version = f"neoforge-{build}"
                        mc.install.install_minecraft_version(version, str(base), callback=cb)
            else:
                mod = mc.mod_loader.get_mod_loader(loader)
                build = (
                    p["build"]
                    or (info.get("build") if ready else None)
                    or mod.get_latest_loader_version(v)
                )
                need(
                    build in mod.get_loader_versions(v, False),
                    "Нет совместимой версии " + loader + " для " + v,
                )
                with installer_output():
                    version = mod.install(
                        v, str(base), loader_version=build, callback=cb, java=str(java)
                    )
        marker.parent.mkdir(exist_ok=True)
        temp = marker.with_suffix(".tmp")
        temp.write_text(
            json.dumps(dict(spec=spec, version=version, build=build)),
            encoding="utf8",
        )
        temp.replace(marker)
    else:
        version = info["version"]
    if d["cmd"] == "repair":
        return "Проверка файлов завершена"
    user = d["user"]
    kind = user["kind"]
    if kind == "Локальный":
        ident = offline(user["name"])
    else:
        progress("Проверка профиля…", stage="auth")
        ident = oauth(kind, d["refresh"])
        need(
            ident["id"] == user["id"].split(":")[-1],
            "Профиль изменился. Войдите снова.",
        )
        event(rotate=ident["refresh"])
    options = {
        "username": ident["name"],
        "uuid": ident["id"],
        "token": ident["token"],
        "gameDirectory": str(folder),
        "executablePath": str(java),
        "jvmArguments": _parse_jvm_args(
            p.get("jvmArgs", ""),
            d["ram"],
            str(d.get("memoryMode") or "auto"),
            detected_java_major,
        ),
        "launcherName": "ShdwnCraft",
        "launcherVersion": d.get("launcherVersion", LAUNCHER_VERSION),
        "enableLoggingConfig": True,
    }
    if d.get("quickPlayWorld"):
        options["quickPlaySingleplayer"] = str(d["quickPlayWorld"])
    w = int(p.get("windowWidth") or 0)
    h = int(p.get("windowHeight") or 0)
    if w >= 640 and h >= 480:
        options["customResolution"] = True
        options["resolutionWidth"] = str(w)
        options["resolutionHeight"] = str(h)
    # Third-party identity is for local play only until provider-specific game support is enabled.
    if kind == "Ely.by":
        options["token"] = "0"
    cmd = mc.command.get_minecraft_command(version, str(base), options)
    client = os.getenv("SHD_MSA_ID", "") if kind == "Microsoft" else ""
    cmd = [
        {"${clientid}": client, "${auth_xuid}": str(ident.get("xuid", ""))}.get(x, x)
        for x in cmd
    ]
    progress("Запуск · " + p["name"], stage="launch")
    clean = {k: v for k, v in os.environ.items() if not k.upper().startswith("SHD_")}
    log_dir = folder / "logs"
    log_dir.mkdir(exist_ok=True, parents=True)
    launch_log = log_dir / "launcher-launch.log"
    if d.get("detach"):
        flags = 0
        if sys.platform == "win32":
            flags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(
                subprocess, "CREATE_NEW_PROCESS_GROUP", 0
            )
        log_f = launch_log.open("w", encoding="utf8", errors="replace")
        subprocess.Popen(
            cmd,
            cwd=str(folder),
            env=clean,
            stdin=subprocess.DEVNULL,
            stdout=log_f,
            stderr=subprocess.STDOUT,
            creationflags=flags,
            close_fds=True,
        )
        event(playing=True)
        return "Игра запущена"
    with launch_log.open("w", encoding="utf8", errors="replace") as log_file:
        with subprocess.Popen(
            cmd,
            cwd=str(folder),
            env=clean,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf8",
            errors="replace",
            bufsize=1,
        ) as proc:
            event(playing=True)
            if proc.stdout:
                for raw_line in proc.stdout:
                    log_file.write(raw_line)
                    log_file.flush()
                    cleaned = raw_line.rstrip("\r\n")
                    if cleaned:
                        event(console=cleaned[:1000])
            rc = proc.wait()
    if rc != 0:
        event(crash={"exitCode": rc, "log": _read_crash_tail(folder)})
    need(
        rc == 0,
        "Minecraft завершился с кодом "
        + str(rc)
        + ". Откройте папку сборки → logs/latest.log.",
    )
    return "Игра закрыта"


def main(d):
    if d["cmd"] == "auth":
        a = oauth(d["kind"])
        a.pop("token")
        return a
    if d["cmd"] == "loaderVersions":
        return loader_versions(d)
    if d["cmd"] in ["play", "repair"]:
        return game(d)
    from catalog import process

    return process(d)


if __name__ == "__main__":
    try:
        event(result=main(json.loads(sys.stdin.buffer.readline())))
    except Problem as e:
        event(error=str(e))
    except requests.Timeout:
        event(error="Сервер не ответил вовремя. Повторите операцию.")
    except requests.RequestException:
        event(
            error="Сбой соединения с сервисом. Проверьте сеть и повторите операцию."
        )
    except subprocess.CalledProcessError as e:
        event(
            error="Установщик загрузчика вернул код "
            + str(e.returncode)
            + ". Проверьте выбранную Java и версию загрузчика."
        )
    except Exception as e:
        event(
            error="Не удалось завершить операцию ("
            + type(e).__name__
            + "). Проверьте сеть, совместимость, права доступа и настройки профиля."
        )
