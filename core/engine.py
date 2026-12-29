"""ShdwnCraft game worker. One request per process; progress via JSON lines."""
import json, sys, os, re, subprocess, time, uuid, hashlib, secrets, contextlib, shlex, base64, tempfile, shutil
from pathlib import Path
from urllib.parse import urlencode, urlparse, parse_qs
import minecraft_launcher_lib as mc
import requests
from requests.adapters import HTTPAdapter
from java_runtime import JVM_ENV, java_environment, java_security_flags, probe_java, secure_java
from archive_security import archive_target
from urllib3.util.retry import Retry
from urllib3.exceptions import ProtocolError

LAUNCHER_VERSION = "1.3.0"

def ms_client_id() -> str:
    return (
        os.getenv("SHDWNCRAFT_MS_CLIENT_ID", "").strip()
        or os.getenv("SHD_MSA_ID", "").strip()
    )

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
    def send(self, request, **kwargs):
        if not request.url.startswith("https://"):
            raise requests.exceptions.InvalidURL("Для загрузок требуется HTTPS.")
        if kwargs.get("verify") is False:
            raise requests.exceptions.SSLError("Проверка сертификата обязательна.")
        return super().send(request, **kwargs)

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


def _translate_status(raw, current="Подготовка файлов…", stage="install"):
    text = str(raw or "").strip()
    low = text.lower()
    if re.match(r"^(download|check) (?:https?://|\S+\.[a-z0-9]{1,8}$|[0-9a-f]{40}$)", low):
        return current
    if re.search(r"\b(extract\w*|unpack\w*|decompress\w*)\b", low):
        return "Распаковка Java…" if stage == "java" else "Распаковка компонентов…"
    if "librar" in low:
        return "Загрузка библиотек…"
    if "asset" in low:
        return "Загрузка ресурсов игры…"
    if "client" in low:
        return "Загрузка клиента Minecraft…"
    if any(word in low for word in ("jvm", "runtime", "java")):
        return "Загрузка Java…"
    if any(word in low for word in ("check", "verif")):
        return "Проверка файлов…"
    return current


def install_progress_callbacks(stage, label):
    current = 0
    total = 0
    max_changed = False
    previous = None

    def emit():
        nonlocal previous
        measured = current > 0 and total >= current
        state = (label, current, total) if measured else (label, 0, 0)
        if state == previous:
            return
        previous = state
        progress(
            label, stage=stage, unit="files",
            current=current if measured else None,
            total=total if measured else None,
            percent=round(current * 100 / total, 1) if measured else None,
        )

    def set_status(text):
        nonlocal label, current, total, max_changed
        if str(text).lower() == "install java runtime":
            return
        next_label = _translate_status(text, label, stage)
        if next_label == label:
            return
        label = next_label
        current = 0
        # Некоторые установщики задают новый максимум перед статусом этапа.
        if not max_changed or label.startswith(("Распаковка", "Проверка")):
            total = 0
        max_changed = False
        emit()

    def set_max(value):
        nonlocal current, total, max_changed
        total = int(value or 0)
        current = 0
        max_changed = True
        emit()

    def set_progress(value):
        nonlocal current, max_changed
        current = int(value or 0)
        max_changed = False
        emit()

    return {"setStatus": set_status, "setMax": set_max, "setProgress": set_progress}


def _xsts_error_message(xerr) -> str:
    try:
        code = int(xerr)
    except (TypeError, ValueError):
        return ""
    return {
        2148916233: "У этого аккаунта Microsoft ещё нет профиля Xbox. Создайте его на xbox.com и повторите вход.",
        2148916235: "Xbox Live недоступен в регионе этого аккаунта.",
        2148916236: "Требуется подтверждение возраста в настройках аккаунта Xbox.",
        2148916237: "Требуется подтверждение возраста в настройках аккаунта Xbox.",
        2148916238: "Детский аккаунт Xbox: требуется разрешение взрослого в семейной группе Microsoft.",
    }.get(code, "")


def _login_minecraft_xbox(uhs: str, xsts_token: str) -> dict:
    if (
        getattr(msa.authenticate_with_minecraft, "__module__", "")
        != "minecraft_launcher_lib.microsoft_account"
    ):
        return msa.authenticate_with_minecraft(uhs, xsts_token)
    r = requests.post(
        "https://api.minecraftservices.com/authentication/login_with_xbox",
        json={"identityToken": f"XBL3.0 x={uhs};{xsts_token}"},
        headers={"Content-Type": "application/json", "Accept": "application/json"},
        timeout=25,
    )
    if r.status_code in (401, 403):
        need(
            False,
            "Этот Azure Client ID ещё не одобрен Mojang для входа в Minecraft (нужна заявка Minecraft API Access)",
        )
    need(r.ok, "Minecraft Services не подтвердил доступ приложения.")
    try:
        return r.json()
    except ValueError:
        need(False, "Minecraft Services вернул некорректный ответ.")


def oauth(kind, refresh=""):
    ms = kind == "Microsoft"
    client = ms_client_id() if ms else os.getenv("SHD_ELY_ID")
    secret = os.getenv("SHD_ELY_SECRET")
    need(
        client and (ms or True),
        "Для входа через "
        + kind
        + " не настроен идентификатор приложения.",
    )
    if ms:
        try:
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
                dc_res = requests.post(
                    "https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode",
                    data=dict(
                        client_id=client,
                        scope="XboxLive.signin offline_access",
                    ),
                    timeout=20,
                )
                need(
                    dc_res.ok,
                    "Не удалось запросить код входа Microsoft. Попробуйте позже.",
                )
                dc = dc_res.json()
                device_code = dc.get("device_code") or ""
                user_code = dc.get("user_code") or ""
                verify_url = dc.get("verification_uri") or "https://www.microsoft.com/link"
                expires_in = int(dc.get("expires_in") or 900)
                interval = max(1, int(dc.get("interval") or 5))
                need(
                    device_code and user_code,
                    "Microsoft не выдал код подтверждения. Попробуйте ещё раз.",
                )
                event(
                    deviceAuth=dict(
                        code=user_code,
                        url=verify_url,
                        expiresIn=expires_in,
                    )
                )
                progress("Введите код на сайте Microsoft…", stage="auth")
                deadline = time.monotonic() + expires_in
                token = {}
                while time.monotonic() < deadline:
                    time.sleep(interval)
                    tr = requests.post(
                        "https://login.microsoftonline.com/consumers/oauth2/v2.0/token",
                        data=dict(
                            client_id=client,
                            grant_type="urn:ietf:params:oauth:grant-type:device_code",
                            device_code=device_code,
                        ),
                        timeout=20,
                    )
                    tj = tr.json() if tr.content else {}
                    if tr.ok and tj.get("access_token"):
                        token = tj
                        break
                    err = tj.get("error", "")
                    if err == "authorization_pending":
                        continue
                    if err == "slow_down":
                        interval += 5
                        continue
                    if err == "authorization_declined":
                        need(False, "Вход через Microsoft отменён пользователем.")
                    if err == "expired_token":
                        need(False, "Время действия кода истекло. Попробуйте войти снова.")
                    need(False, "Не удалось завершить вход через Microsoft. Попробуйте ещё раз.")
                need(
                    token.get("access_token"),
                    "Время действия кода истекло. Попробуйте войти снова.",
                )

            need(token.get("access_token"), "Не удалось завершить вход Microsoft.")
            xbox = msa.authenticate_with_xbl(token["access_token"])
            need(xbox.get("Token"), "Проверьте настройку профиля Xbox.")
            xsts = msa.authenticate_with_xsts(xbox["Token"])
            xsts_msg = _xsts_error_message(xsts.get("XErr"))
            need(not xsts_msg, xsts_msg)
            need(
                xsts.get("Token"),
                "Xbox не разрешил вход. Проверьте настройки аккаунта.",
            )
            identity = xsts["DisplayClaims"]["xui"][0]
            session = _login_minecraft_xbox(identity["uhs"], xsts["Token"])
            if not session.get("access_token") and (
                session.get("status") in (401, 403)
                or session.get("error") in ("FORBIDDEN", "Unauthorized")
            ):
                need(
                    False,
                    "Этот Azure Client ID ещё не одобрен Mojang для входа в Minecraft (нужна заявка Minecraft API Access)",
                )
            need(
                session.get("access_token"),
                "Minecraft Services не подтвердил доступ приложения.",
            )
            profile = msa.get_profile(session["access_token"])
            need(
                profile.get("id") and profile.get("name"),
                "На этом аккаунте Microsoft не куплена лицензия Minecraft Java Edition.",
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
        except requests.RequestException:
            need(
                False,
                "Ошибка сети при подключении к Microsoft. Проверьте интернет и повторите попытку.",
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


def redact_log(line, sensitive=()):
    for secret in sensitive:
        if not isinstance(secret, str) or len(secret) < 6:
            continue
        line = re.sub(re.escape(secret), "***", line, flags=re.I)
        if re.fullmatch(r"[0-9a-f]{32}", secret, re.I):
            line = re.sub(re.escape(str(uuid.UUID(secret))), "***", line, flags=re.I)
    line = re.sub(r'(?i)(authorization["\']?\s*[:=]\s*)[^\r\n,}]+', r'\1***', line)
    line = re.sub(r'(?i)(\bbearer\s+)\S+', r'\1***', line)
    line = re.sub(r'(?i)((?:--)?(?:access[_-]?token|refresh[_-]?token|session[_-]?(?:id|uuid)|uuid|xuid|client_secret)["\']?(?:\s*[:=]\s*|\s+))(?:"[^"]*"|\S+)', r'\1***', line)
    return line


def redact_game_logs(directory, sensitive):
    for name in ("latest.log", "debug.log"):
        file = directory / name
        if not file.is_file() or file.is_symlink():
            continue
        fd, temp = tempfile.mkstemp(prefix=".redacted-", dir=directory)
        try:
            with os.fdopen(fd, "w", encoding="utf8") as out, file.open(encoding="utf8", errors="replace") as source:
                for line in source:
                    out.write(redact_log(line, sensitive))
            os.replace(temp, file)
        except OSError:
            pass
        finally:
            Path(temp).unlink(missing_ok=True)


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
            if t.startswith("-Dlog4j2.formatMsgNoLookups=") or t == "-XX:+UseBASE64Intrinsics":
                continue
            # JVM options cannot replace the launcher-selected class or inject an agent/argument file.
            need(re.fullmatch(r"(?:-D[^\s=]+(?:=.*)?|-X(?:X:[+-]?[\w]+(?:=.*)?|[ms][0-9]+[kKmMgG]|ss[0-9]+[kKmMgG]|log:[^\s]+)|--(?:add-opens|add-exports|add-modules|enable-native-access)=\S+|-(?:ea|da))", t)
                 and not re.match(r"(?i)-D(?:java\.library\.path|java\.system\.class\.loader|log4j2?\.)|(?i:-XX:.*(?:OnError|HeapDumpPath|Path|Flags|Settings|CompileCommand))", t),
                 "В аргументах Java указан неподдерживаемый параметр запуска.")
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


def capture_after_exit(proc, root, folder):
    """При закрытом лаунчере завершения игры дожидается игровой модуль."""
    proc.wait()
    shared = root / "shared" / "player-defaults"
    for name in ("options.txt", "servers.dat"):
        src = folder / name
        tmp = shared / (name + "." + uuid.uuid4().hex + ".tmp")
        try:
            if not src.is_file() or src.is_symlink() or not 0 < src.stat().st_size <= 16777216:
                continue
            shared.mkdir(parents=True, exist_ok=True)
            data = src.read_bytes()
            if data:
                tmp.write_bytes(data)
                tmp.replace(shared / name)
        except OSError:
            with contextlib.suppress(OSError):
                tmp.unlink(missing_ok=True)


@contextlib.contextmanager
def installer_java_options(flags):
    os.environ["JAVA_TOOL_OPTIONS"] = " ".join(flags)
    try:
        yield
    finally:
        os.environ.pop("JAVA_TOOL_OPTIONS", None)


def requires_legacy_java(version_id, data):
    if data.get("type") in ("old_beta", "old_alpha"):
        return True
    release = re.fullmatch(r"1\.(\d+)(?:\.(\d+))?", version_id)
    return bool(data.get("type") == "release" and release and
                (int(release[1]), int(release[2] or 0)) < (7, 10))


def prepare_legacy_assets(base, folder, data):
    asset_id = data.get("assets")
    if asset_id not in ("legacy", "pre-1.6"):
        return None
    assets = base / "assets"
    index_file = assets / "indexes" / (asset_id + ".json")
    if not index_file.is_file() and not data.get("assetIndex"):
        return None
    need(index_file.is_file(), "Нет списка ресурсов. Запустите проверку файлов сборки.")
    index = json.loads(index_file.read_text(encoding="utf8"))
    virtual = archive_target(assets, "virtual/" + asset_id)
    resources = archive_target(folder, "resources")
    targets = []
    if index.get("virtual", asset_id == "legacy"):
        targets.append(virtual)
    if index.get("map_to_resources", asset_id == "pre-1.6"):
        targets.append(resources)
    for target in targets:
        target.mkdir(parents=True, exist_ok=True)
        for name, entry in index["objects"].items():
            digest = entry["hash"]
            need(re.fullmatch(r"[a-f0-9]{40}", digest), "Неверный хеш ресурса Minecraft.")
            source = archive_target(assets, f"objects/{digest[:2]}/{digest}")
            need(source.is_file(), "Не все ресурсы Minecraft на месте. Запустите проверку файлов сборки.")
            destination = archive_target(target, name)
            if destination.is_file() and destination.stat().st_size == source.stat().st_size:
                continue
            destination.parent.mkdir(parents=True, exist_ok=True)
            temp = destination.with_name(".asset-" + uuid.uuid4().hex + ".tmp")
            try:
                shutil.copyfile(source, temp)
                temp.replace(destination)
            finally:
                temp.unlink(missing_ok=True)
    return targets[0] if targets else None


def game_java_major(version, data):
    if requires_legacy_java(version, data):
        return 8
    declared = (data.get("javaVersion") or {}).get("majorVersion")
    if declared:
        return int(declared)
    if re.fullmatch(r"\d+\.\d+(?:\.\d+)?", version):
        parts = tuple(map(int, version.split(".")))
        for since, major in [((26, 1), 25), ((1, 20, 5), 21), ((1, 18), 17), ((1, 17), 16)]:
            if parts >= since:
                return major
    return 8


def mod_java_major(folder, loader, required):
    import zipfile
    if loader == "vanilla":
        return required
    for jar in (folder / "mods").glob("*.jar"):
        if jar.is_symlink():
            continue
        try:
            with zipfile.ZipFile(jar) as archive:
                names = ("fabric.mod.json", "quilt.mod.json") if loader == "quilt" else (
                    ("fabric.mod.json",) if loader == "fabric" else ("META-INF/neoforge.mods.toml", "META-INF/mods.toml"))
                for name in names:
                    if name not in archive.NameToInfo or archive.getinfo(name).file_size > 512 * 1024:
                        continue
                    raw = archive.read(name).decode("utf-8-sig")
                    if name.endswith(".json"):
                        data = json.loads(raw)
                        if name == "quilt.mod.json":
                            deps = data["quilt_loader"]["depends"]
                            spec = next((d.get("versions") for d in deps if isinstance(d, dict)
                                         and d.get("id") == "java" and not d.get("optional")), None)
                        else:
                            spec = data["depends"].get("java")
                    else:
                        import tomllib
                        features = tomllib.loads(raw).get("features", {})
                        spec = next((v["javaVersion"] for v in features.values()
                                     if isinstance(v, dict) and "javaVersion" in v), None)
                    match = re.fullmatch(r"(?:>=|\[)?\s*(\d+)(?:\.0)*(?:,\))?", str(spec).strip())
                    if match and int(match[1]) in (8, 11, 16, 17, 21, 25, 27):
                        required = max(required, int(match[1]))
        except (KeyError, ValueError, AttributeError, TypeError, OSError, RuntimeError, zipfile.BadZipFile):
            continue
    return required


@contextlib.contextmanager
def game_presence(directory, pack_id, pid, started):
    # Windows удаляет временный файл при закрытии дескриптора игрового модуля.
    marker = None
    try:
        if directory:
            try:
                marker = tempfile.NamedTemporaryFile(dir=directory, prefix="shd-game-", suffix=".tmp")
                marker.write(json.dumps({"packId": pack_id, "pid": pid, "started": started}).encode())
                marker.flush()
            except OSError:
                pass  # Недоступность статуса Discord не должна мешать запуску.
        yield
    finally:
        if marker:
            with contextlib.suppress(OSError):
                marker.close()


def game(d):
    p = d["pack"]
    for key in list(os.environ):
        if key.upper() in JVM_ENV:
            del os.environ[key]
    root = Path(d["root"])
    base = root / "game"
    folder = root / "instances" / (p.get("dir") or p["id"])
    folder.mkdir(exist_ok=True, parents=True)
    v = p["mc"]
    need(re.fullmatch(r"[a-z0-9][a-z0-9+_. -]{0,90}", v, re.I) and
         not v.endswith((" ", ".")) and ".." not in v, "Недопустимая версия Minecraft.")
    client_json = base / "versions" / v / (v + ".json")
    client_data = json.loads(client_json.read_text(encoding="utf8")) if client_json.is_file() else {}
    asset_id = client_data.get("assets")
    legacy_assets_missing = (asset_id in ("legacy", "pre-1.6") and client_data.get("assetIndex") and
                             not (base / "assets" / "indexes" / (asset_id + ".json")).is_file())
    loader = p["loader"]
    marker = root / "installs" / (p["id"] + ".json")
    spec = [v, loader, p["build"]]
    info = json.loads(marker.read_text(encoding="utf8")) if marker.exists() else {}
    ready = (
        info.get("spec") == spec
        and not legacy_assets_missing
        and (base / "versions" / v / (v + ".jar")).is_file()
        and (base / "versions" / info.get("version", "") / (info.get("version", "") + ".json")).is_file()
    )
    install = not ready or d["cmd"] == "repair"
    if install:
        progress(f"Проверка Minecraft {v} и Java…", stage="install")
        cb = install_progress_callbacks("install", "Загрузка файлов игры…")
        if not client_json.is_file():
            r = requests.get(
                "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json",
                timeout=30,
            )
            r.raise_for_status()
            row = next(
                (
                    x
                    for x in r.json()["versions"]
                    if x["id"] == v and x["type"] in ("release", "snapshot", "old_beta", "old_alpha")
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
        client_data = json.loads(client_json.read_text(encoding="utf8"))
    game_major = game_java_major(v, client_data)
    required = mod_java_major(folder, loader, game_major)
    java = None
    if p.get("java"):
        try:
            selected = Path(p["java"]).resolve()
            if selected.is_file() and selected.name.lower() in ("java.exe", "javaw.exe"):
                version_info, vendor = probe_java(selected)
                if version_info[0] >= required and (game_major != 8 or version_info[0] == required):
                    java = selected
        except (ValueError, OSError, subprocess.TimeoutExpired):
            pass
        if java is None:
            progress(f"Выбранная Java не подходит. Подбираем Java {required}…", stage="java")
    if java is None:
        try:
            java, version_info, vendor = secure_java(required, base, progress)
        except (ValueError, subprocess.TimeoutExpired) as error:
            raise Problem(str(error)) from error
    detected_java_major = version_info[0]
    need(detected_java_major >= required, f"Нужна Java {required} или новее.")
    security_flags = java_security_flags(java, version_info, vendor)
    if install:
        version = v
        build = ""
        if loader != "vanilla":
            label = "Установка " + loader + "…"
            progress(label, stage="loader")
            cb = install_progress_callbacks("loader", label)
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
                with installer_output(), installer_java_options(security_flags):
                    if mod.is_minecraft_version_supported(v):
                        version = mod.install(
                            v, str(base), loader_version=build, callback=cb, java=str(java)
                        )
                    else:
                        import tempfile
                        lp = base / "launcher_profiles.json"
                        if not lp.exists():
                            draft = lp.with_suffix(".json.tmp")
                            draft.write_text(json.dumps({"profiles": {}}), encoding="utf8")
                            draft.replace(lp)
                        inst_url = f"https://maven.neoforged.net/releases/net/neoforged/neoforge/{build}/neoforge-{build}-installer.jar"
                        with tempfile.TemporaryDirectory(prefix="shd-nf-") as nf_tmp:
                            inst_jar = Path(nf_tmp) / "neoforge-installer.jar"
                            r_inst = requests.get(inst_url, timeout=45, stream=True)
                            r_inst.raise_for_status()
                            total = int(r_inst.headers.get("Content-Length") or 0)
                            last_report = 0
                            with inst_jar.open("wb") as fout:
                                for chunk in r_inst.iter_content(131072):
                                    if not chunk:
                                        continue
                                    fout.write(chunk)
                                    now = time.monotonic()
                                    received = fout.tell()
                                    if now - last_report >= .18 or received == total:
                                        progress("Загрузка установщика NeoForge…", stage="loader",
                                                 unit="bytes", current=received, total=total or None,
                                                 percent=min(100, received * 100 / total) if total else None)
                                        last_report = now
                            progress("Установка NeoForge…", stage="loader")
                            subprocess.run(
                                [str(java), *security_flags, "-jar", str(inst_jar), "--install-client", str(base)],
                                shell=False, env=java_environment(),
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
                with installer_output(), installer_java_options(security_flags):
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
    legacy_assets = prepare_legacy_assets(base, folder, client_data)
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
    user_jvm_args = _parse_jvm_args(p.get("jvmArgs", ""), d["ram"], str(d.get("memoryMode") or "auto"), detected_java_major)
    options = {
        "username": ident["name"],
        "uuid": ident["id"],
        "token": ident["token"],
        "gameDirectory": str(folder),
        "executablePath": str(java),
        "jvmArguments": user_jvm_args + [flag for flag in security_flags if flag not in user_jvm_args],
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
    client = ms_client_id() if kind == "Microsoft" else ""
    cmd = [
        {"${clientid}": client, "${auth_xuid}": str(ident.get("xuid", ""))}.get(x, x)
        for x in cmd
    ]
    if legacy_assets and "minecraftArguments" in client_data:
        # Библиотека подставляет legacy для всех шаблонов ${game_assets}.
        library_assets = str(base / "assets" / "virtual" / "legacy")
        cmd = [str(legacy_assets) if value == library_assets else value for value in cmd]
    progress("Запуск · " + p["name"], stage="launch")
    clean = java_environment()
    log_dir = folder / "logs"
    log_dir.mkdir(exist_ok=True, parents=True)
    launch_log = log_dir / "launcher-launch.log"
    detach = bool(d.get("detach"))
    flags = 0
    if detach and sys.platform == "win32":
        flags = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
    sensitive = (ident.get("token"), ident.get("refresh"), d.get("refresh"), ident.get("id"), ident.get("xuid"))
    with launch_log.open("w", encoding="utf8", errors="replace") as log_file:
        with subprocess.Popen(
            cmd, cwd=str(folder), env=clean, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT, text=True, encoding="utf8", errors="replace", bufsize=1,
            creationflags=flags, shell=False,
        ) as proc:
            started = int(time.time())
            with game_presence(d.get("presenceDir"), p["id"], proc.pid, started):
                event(playing=True, started=started)
                if detach:
                    event(result="Игра запущена")
                forward_logs = not detach
                if proc.stdout:
                    for raw_line in proc.stdout:
                        cleaned = redact_log(raw_line, sensitive)
                        log_file.write(cleaned)
                        log_file.flush()
                        if forward_logs and cleaned.strip():
                            try:
                                event(console=cleaned.rstrip("\r\n")[:1000])
                            except OSError:
                                # Лаунчер закрыли из трея. Читаем лог до выхода Java.
                                forward_logs = False
                rc = proc.wait()
            if d.get("rememberPlayerDefaults") and detach:
                capture_after_exit(proc, root, folder)
    redact_game_logs(log_dir, sensitive)
    if detach:
        return "Игра закрыта"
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
        # В этом однозадачном процессе game() всегда задаёт executablePath
        # и проверяет Java самостоятельно, в том числе при восстановлении игры.
        install_runtime = mc.install.install_jvm_runtime
        try:
            mc.install.install_jvm_runtime = lambda *args, **kwargs: None
            return game(d)
        finally:
            mc.install.install_jvm_runtime = install_runtime
    from catalog import process

    return process(d)


if __name__ == "__main__":
    try:
        event(result=main(json.loads(sys.stdin.buffer.readline())))
    except (Problem, ValueError) as e:
        event(error=redact_log(str(e)))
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
