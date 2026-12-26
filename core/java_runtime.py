"""Checksum-verified Windows Temurin and safeguards for local JVMs."""
import hashlib
import os
import platform
import re
import shutil
import subprocess
import time
import tempfile
import zipfile
from pathlib import Path
from urllib.parse import urljoin, urlsplit

import requests
from archive_security import archive_target, checked_zip_entries

# Eclipse Temurin November 2026 CSPU, CVE-2026-114938.
TEMURIN_FIXED = {17: (17, 0, 21, 1, 2), 21: (21, 0, 13, 1, 2),
                 25: (25, 0, 5, 1, 2), 27: (27, 0, 1, 1, 4)}
JVM_ENV = {"JAVA_TOOL_OPTIONS", "JDK_JAVA_OPTIONS", "_JAVA_OPTIONS", "CLASSPATH"}


def java_environment():
    return {key: value for key, value in os.environ.items()
            if key.upper() not in JVM_ENV and not key.upper().startswith("SHD_")}


def java_version(raw):
    match = re.search(r"(?:1\.)?(\d+)(?:\.(\d+)\.(\d+))?(?:[._](\d+))?(?:\+(\d+))?", str(raw))
    return tuple(int(part or 0) for part in match.groups()) if match else (0, 0, 0, 0, 0)


def probe_java(java):
    java = Path(java)
    if java.name.lower() == "javaw.exe" and java.with_name("java.exe").is_file():
        java = java.with_name("java.exe")
    result = subprocess.run([str(java), "-XshowSettings:properties", "-version"],
                            capture_output=True, timeout=15, env=java_environment(), shell=False)
    output = (result.stderr + result.stdout).decode(errors="replace")
    match = re.search(r"java\.runtime\.version\s*=\s*(\S+)|version \"([^\"]+)\"", output)
    if result.returncode or not match:
        raise ValueError("Не удалось определить версию Java.")
    return java_version(match[1] or match[2]), output


def java_security_flags(java, version, vendor):
    flags = ["-Dlog4j2.formatMsgNoLookups=true"]
    major = version[0]
    minimum = TEMURIN_FIXED.get(major)
    if major < 17 or (major == 17 and version < (17, 0, 6, 0, 0)):
        return flags
    if "temurin" in vendor.lower() and minimum and version >= minimum:
        return flags
    # Other distributors use different backport build numbers.
    mitigation = "-XX:-UseBASE64Intrinsics"
    try:
        result = subprocess.run([str(java), mitigation, "-version"], capture_output=True,
                                timeout=15, env=java_environment(), shell=False)
        if result.returncode == 0:
            flags.append(mitigation)
    except (OSError, subprocess.TimeoutExpired):
        pass
    return flags


def download_temurin(url, checksum, destination, progress, feature):
    digest = hashlib.sha256()
    for _ in range(5):
        endpoint = urlsplit(url)
        if (endpoint.scheme != "https" or endpoint.netloc not in
            {"github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"} or
            (endpoint.hostname == "github.com" and not endpoint.path.startswith("/adoptium/"))):
            raise ValueError("Недопустимый адрес загрузки Java.")
        with requests.get(url, timeout=60, stream=True, allow_redirects=False) as response:
            if response.is_redirect:
                url = urljoin(url, response.headers["Location"])
                continue
            response.raise_for_status()
            size = response.headers.get("Content-Length", "")
            total = int(size) if size.isdigit() and not response.headers.get("Content-Encoding") else 0
            started = last = time.monotonic()
            with destination.open("xb") as out:
                for chunk in response.iter_content(131072):
                    if out.tell() + len(chunk) > 512 * 1024**2:
                        raise ValueError("Архив Java превышает лимит.")
                    out.write(chunk)
                    digest.update(chunk)
                    done = out.tell()
                    now = time.monotonic()
                    if now - last >= 0.18 or done == total:
                        last = now
                        speed = int(done / max(0.05, now - started))
                        progress(f"Загрузка Java {feature}…", stage="java", unit="bytes",
                                 current=done, total=total or None, speed=speed,
                                 percent=round(100 * done / total, 1) if total else None,
                                 eta=int((total - done) / speed) if total and speed else None)
            break
    if digest.hexdigest() != checksum:
        raise ValueError("Контрольная сумма Java не совпала.")


def secure_java(required, root, progress):
    arch = "aarch64" if platform.machine().lower() in ("arm64", "aarch64") else "x64"
    feature = next((major for major in (8, 11, 17, 21, 25, 27) if major >= required), required)
    home = Path(root) / "runtime" / f"temurin-{feature}-{arch}"
    java = home / "bin" / "java.exe"
    minimum = TEMURIN_FIXED.get(feature, (feature, 0, 0, 0, 0))
    if java.is_file():
        try:
            found, vendor = probe_java(java)
            if "temurin" in vendor.lower() and found[0] == feature and found >= minimum:
                return java, found, vendor
        except (ValueError, OSError, subprocess.TimeoutExpired):
            pass
    progress(f"Загрузка защищённой Java {feature}…", stage="java")
    response = requests.get(f"https://api.adoptium.net/v3/assets/latest/{feature}/hotspot",
                            params={"architecture": arch, "image_type": "jre",
                                    "os": "windows", "vendor": "eclipse"}, timeout=30)
    response.raise_for_status()
    builds = [(java_version(row["version"]["semver"]), row["binary"]["package"]) for row in response.json()]
    candidates = [build for build in builds if build[0][0] == feature and build[0] >= minimum]
    if not candidates:
        raise ValueError("Проверенная версия Java недоступна. Укажите обновлённую Java в настройках.")
    _, package = max(candidates, key=lambda build: build[0])
    checksum = package["checksum"].lower()
    if not re.fullmatch(r"[0-9a-f]{64}", checksum):
        raise ValueError("Неверная контрольная сумма Java.")

    home.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".temurin-", dir=home.parent) as directory:
        stage = Path(directory)
        archive_path = stage / "runtime.zip"
        download_temurin(package["link"], checksum, archive_path, progress, feature)
        progress("Распаковка Java…", stage="java")
        runtime = stage / "runtime"
        runtime.mkdir()
        with zipfile.ZipFile(archive_path) as archive:
            for item in checked_zip_entries(archive, 1024**3, 20000):
                target = archive_target(runtime, item.filename)
                if item.is_dir():
                    target.mkdir(parents=True, exist_ok=True)
                else:
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with archive.open(item) as source, target.open("xb") as destination:
                        shutil.copyfileobj(source, destination)
        executables = list(runtime.glob("*/bin/java.exe"))
        if len(executables) != 1:
            raise ValueError("Исполняемый файл Java не найден в архиве.")
        found, vendor = probe_java(executables[0])
        if "temurin" not in vendor.lower() or found[0] != feature or found < minimum:
            raise ValueError("Скачанная сборка Java не соответствует требованиям безопасности.")
        old = stage / "previous"
        if home.exists():
            home.rename(old)
        try:
            executables[0].parent.parent.rename(home)
        except OSError:
            if old.exists():
                old.rename(home)
            raise
    return java, found, vendor
