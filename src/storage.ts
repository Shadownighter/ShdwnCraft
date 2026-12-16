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
export async function migrate(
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
  async function verify(src: string, dst: string): Promise<void> {
    const st = await io.lstat(src);
    if (st.isDirectory()) {
      for (const name of await io.readdir(src))
        await verify(join(src, name), join(dst, name));
    } else if (!st.isFile() || (await digest(src)) !== (await digest(dst))) {
      throw Error("Не удалось проверить копию. Исходные данные сохранены.");
    }
  }
  const names = folders.filter((n) => fs.existsSync(join(from, n)));
  for (const name of folders)
    if (fs.existsSync(join(to, name)))
      throw Error("В выбранной папке уже есть игровые данные.");
  async function size(path: string): Promise<number> {
    const st = await io.lstat(path);
    if (st.isSymbolicLink())
      throw Error("Перенос папок со ссылками не поддерживается.");
    if (st.isFile()) return st.size;
    let total = 0;
    for (const name of await io.readdir(path))
      total += await size(join(path, name));
    return total;
  }
  let bytes = 0;
  for (const name of names) bytes += await size(join(from, name));
  const stat = await io.statfs(to);
  if (bytes > stat.bavail * stat.bsize)
    throw Error("На выбранном диске мало места.");
  const stage = await io.mkdtemp(join(to, ".shd-"));
  const moved: string[] = [];
  try {
    for (const name of names) {
      report("Копируем данные · " + (moved.length + 1) + " из " + names.length);
      const temp = join(stage, name);
      await io.cp(join(from, name), temp, {
        recursive: true,
        force: false,
        errorOnExist: true,
      });
      if ((await size(temp)) !== (await size(join(from, name))))
        throw Error("Размер копии не совпадает.");
      await verify(join(from, name), temp);
      await io.rename(temp, join(to, name));
      moved.push(name);
    }
    commit();
  } catch (e) {
    for (const n of moved)
      await io.rm(join(to, n), { recursive: true, force: true });
    throw e;
  } finally {
    await io.rm(stage, { recursive: true, force: true }).catch(() => {});
  }
  for (const name of names)
    await io
      .rm(join(from, name), { recursive: true, force: true })
      .catch(() => report("Не удалось удалить старую копию " + name));
}
