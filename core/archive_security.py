"""Containment checks for archives written by the launcher."""
import os
import re
import stat
from pathlib import Path

_DEVICE = re.compile(r"^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)", re.I)


def archive_parts(name):
    parts = name.removesuffix("/").split("/")
    if any(not part or part in (".", "..") or part.endswith((" ", ".")) or
           _DEVICE.match(part) or re.search(r'[\\:*?"<>|\x00-\x1f]', part)
           for part in parts):
        raise ValueError("Недопустимый путь внутри архива.")
    return parts


def checked_zip_entries(archive, max_size, max_count):
    entries = archive.infolist()
    if len(entries) > max_count or sum(item.file_size for item in entries) > max_size:
        raise ValueError("Архив превышает лимит.")
    seen = set()
    for entry in entries:
        parts = archive_parts(entry.orig_filename)
        mode = stat.S_IFMT(entry.external_attr >> 16)
        if mode not in (0, stat.S_IFREG, stat.S_IFDIR) or entry.external_attr & 0x400:
            raise ValueError("Архив содержит ссылку или специальный файл.")
        key = "/".join(parts).casefold()
        if key in seen:
            raise ValueError("Архив содержит повторяющиеся пути.")
        seen.add(key)
    return entries


def archive_target(root, name):
    base = Path(root).resolve(strict=True)
    parts = archive_parts(name)
    target = base.joinpath(*parts)
    current = base
    for part in parts:
        current = current / part
        if current.is_symlink() or (current.exists() and
            getattr(current.lstat(), "st_file_attributes", 0) & 0x400):
            raise ValueError("Путь внутри архива ведёт через ссылку.")
    if not Path(os.path.realpath(target)).is_relative_to(base):
        raise ValueError("Путь внутри архива выходит за пределы сборки.")
    return target
