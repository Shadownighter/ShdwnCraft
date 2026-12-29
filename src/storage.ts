import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { join, resolve, relative, isAbsolute, dirname, sep } from "node:path";
import { writeFileAtomic } from "./wardrobe";
const folders = [
  "game",
  "instances",
  "backups",
  "installs",
  "icons",
  "covers",
  "backgrounds",
  "skins",
  "wardrobe",
  "shared",
];
export function playerFiles(root: string, pack: string, capture: boolean) {
  const shared = join(root, "shared", "player-defaults");
  let n = 0;
  for (const name of ["options.txt", "servers.dat"]) {
    const src = join(capture ? pack : shared, name),
      dest = join(capture ? shared : pack, name);
    if (!fs.existsSync(src) || (!capture && fs.existsSync(dest))) continue;
    const stat = fs.lstatSync(src);
    if (stat.isFile() && stat.size > 0 && stat.size <= 16777216) {
      fs.mkdirSync(dirname(dest), { recursive: true });
      writeFileAtomic(dest, fs.readFileSync(src));
      n++;
    }
  }
  return n;
}
// Папки .rollback-* могут содержать единственные копии модов после сбоя.
export function cacheFiles(root: string) {
  const files = [join(root, "versions.json")];
  for (const name of ["instances", "backups"]) {
    const dir = join(root, name);
    if (!fs.lstatSync(dir, {throwIfNoEntry:false})?.isDirectory()) continue;
    for (const entry of fs.readdirSync(dir, {withFileTypes:true})) {
      if (entry.isFile() && /\.(tmp|partial)$/i.test(entry.name))
        files.push(join(dir, entry.name));
    }
  }
  return files.flatMap(path => {
    const st = fs.lstatSync(path, {throwIfNoEntry:false});
    return st?.isFile() ? [{path, size:st.size}] : [];
  });
}

export class MigrationAccessError extends Error {
  constructor(readonly paths: string[]) {
    super("Нет доступа к игровым данным: " + paths.join(", "));
  }
}

function blocked(error: unknown) {
  return ["EPERM", "EACCES", "EBUSY"].includes((error as NodeJS.ErrnoException)?.code || "");
}

export class MigrationTargetError extends Error {}

export async function migrate(
  from: string, to: string, commit: () => void, report: (s: string) => void,
) {
  try {
    return await transfer(from, to, commit, report);
  } catch (error) {
    const {code, path} = (error || {}) as NodeJS.ErrnoException;
    if (code === "ENOSPC" || code === "EDQUOT")
      throw new MigrationTargetError("На выбранном диске не хватает места. Освободите место и повторите проверку.");
    if (blocked(error) && path) {
      const rel = relative(from, path);
      if (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep))
        throw new MigrationAccessError([rel || from]);
      throw new MigrationTargetError("Не удалось записать данные. Проверьте права на папку назначения и доступность диска.");
    }
    throw error;
  }
}

async function transfer(
  from: string,
  to: string,
  commit: () => void,
  report: (s: string) => void,
) {
  const io = fs.promises;
  function inside(a: string, b: string) {
    const r = relative(a, b);
    return r !== ".." && !r.startsWith(".." + sep) && !isAbsolute(r);
  }
  if (
    !isAbsolute(to) ||
    resolve(to) === dirname(resolve(to)) ||
    inside(from, to) ||
    inside(to, from)
  )
    throw Error("Выберите отдельную папку вне текущего хранилища.");
  await io.mkdir(to, { recursive: true });
  from = await io.realpath(from);
  to = await io.realpath(to);
  if (inside(from, to) || inside(to, from) || dirname(to) === to)
    throw Error("Выберите другую папку.");
  async function digest(file: string) {
    const hash = createHash("sha256");
    for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
    return hash.digest("hex");
  }
  const verified = new Map<string, fs.Stats>();
  const copies = new Map<string, fs.Stats>();
  const mismatch = () => new Error("Во время переноса данные изменились. Исходные файлы сохранены. Закройте игру и повторите перенос.");
  async function verify(src: string, dst: string): Promise<void> {
    const st = await io.lstat(src);
    const copy = await io.lstat(dst);
    if (st.isDirectory() && copy.isDirectory()) {
      const entries = await io.readdir(src);
      const copied = new Set(await io.readdir(dst));
      if (entries.length !== copied.size || entries.some(name => !copied.has(name))) throw mismatch();
      for (const name of entries) await verify(join(src, name), join(dst, name));
    } else if (!st.isFile() || !copy.isFile() || st.size !== copy.size || (await digest(src)) !== (await digest(dst))) {
      throw mismatch();
    }
    // Дочерние файлы идут раньше папки. Не удаляем новые данные рекурсивно.
    verified.set(src, st);
    copies.set(join(to, relative(from, src)), copy);
  }
  function unchanged(a: fs.Stats, b: fs.Stats) {
    return a.dev === b.dev && a.ino === b.ino && a.size === b.size &&
      a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
  }
  report("Проверяем доступ к игровым данным…");
  // existsSync может скрыть отказ в доступе к целой папке.
  const sourceNames = await io.readdir(from).catch(error => {
    if (blocked(error)) throw new MigrationAccessError([from]);
    throw error;
  });
  const entries = new Set(sourceNames.map(name =>
    process.platform === "win32" ? name.toLowerCase() : name));
  const names = folders.filter(name => entries.has(name));
  const destination = await io.readdir(to);
  for (const name of folders)
    if (destination.some(entry => entry.toLowerCase() === name))
      throw Error("В выбранной папке уже есть игровые данные.");
  const inaccessible = new Set<string>();
  async function size(path: string): Promise<number> {
    try {
      const st = await io.lstat(path);
      if (st.isSymbolicLink()) throw Error("Перенос папок со ссылками не поддерживается.");
      if (st.isFile()) {
        // access(R_OK) в Windows не проверяет разрешения NTFS.
        const handle = await io.open(path, "r");
        await handle.close();
        return st.size;
      }
      let total = 0;
      for (const name of await io.readdir(path)) total += await size(join(path, name));
      return total;
    } catch (error) {
      if (!blocked(error)) throw error;
      inaccessible.add(relative(from, path));
      return 0;
    }
  }
  let bytes = 0;
  for (const name of names) bytes += await size(join(from, name));
  if (inaccessible.size) throw new MigrationAccessError([...inaccessible]);
  const stat = await io.statfs(to);
  if (bytes > stat.bavail * stat.bsize)
    throw new MigrationTargetError("На выбранном диске мало места. Освободите место и повторите проверку.");
  const stage = await io.mkdtemp(join(to, ".shd-"));
  const moved: string[] = [];
  async function removeVerified(base: string, records: Map<string, fs.Stats>) {
    const leftovers = new Set<string>();
    for (const [path, stamp] of records) {
      const name = relative(base, path).split(sep)[0];
      if (base === to && !moved.includes(name)) continue;
      try {
        if (base === from && stamp.isFile()) {
          const dest = join(to, relative(from, path));
          if (!unchanged(copies.get(dest)!, await io.lstat(dest))) throw mismatch();
        }
        const current = await io.lstat(path);
        if (stamp.isDirectory()) {
          if (current.ino !== stamp.ino || current.dev !== stamp.dev) throw mismatch();
          await io.rmdir(path);
        } else {
          if (!unchanged(stamp, current)) throw mismatch();
          await io.unlink(path);
        }
      } catch {
        leftovers.add(name);
      }
    }
    return [...leftovers];
  }
  try {
    for (const [index, name] of names.entries()) {
      report("Копируем данные · " + (index + 1) + " из " + names.length);
      const temp = join(stage, name);
      await io.cp(join(from, name), temp, {
        recursive: true,
        force: false,
        errorOnExist: true,
      });
      report("Проверяем копию · " + (index + 1) + " из " + names.length);
      await verify(join(from, name), temp);
    }
    // Публикуем папки только после проверки всех копий.
    for (const name of names) {
      const dest = join(to, name);
      if (fs.lstatSync(dest, {throwIfNoEntry:false}))
        throw Error("В новой папке появились игровые данные. Перенос остановлен.");
      await io.rename(join(stage, name), dest);
      moved.push(name);
      copies.set(dest, await io.lstat(dest));
    }
    for (const [path, stamp] of verified)
      if (!unchanged(stamp, await io.lstat(path))) throw mismatch();
    for (const [path, stamp] of copies)
      if (!unchanged(stamp, await io.lstat(path))) throw mismatch();
    commit();
  } catch (e) {
    const leftovers = await removeVerified(to, copies);
    if (leftovers.length)
      throw Error("Исходные данные сохранены. В папке назначения остались копии: " + leftovers.join(", "));
    const path = (e as NodeJS.ErrnoException)?.path;
    if (blocked(e) && path && inside(from, path))
      throw new MigrationAccessError([relative(from, path)]);
    throw e;
  } finally {
    await io.rm(stage, { recursive: true, force: true }).catch(() => {});
  }
  return removeVerified(from, verified);
}
