import {
  configure,
  environmentFor,
  type Settings,
  type Slot,
} from "./integrations";
import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  safeStorage,
  session,
} from "electron";
import { autoUpdater } from "electron-updater";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { join, basename } from "node:path";
import { pathToFileURL } from "node:url";
import { totalmem } from "node:os";
import * as fs from "node:fs";
import {
  defaults,
  goodId,
  validate,
  localName,
  memory,
  type Pack,
  type User,
  type State,
} from "./settings";
const root = app.getPath("userData"),
  instances = join(root, "instances"),
  data = join(root, "library.json"),
  assets = app.isPackaged ? process.resourcesPath : app.getAppPath(),
  entry = join(__dirname, "../dist/index.html");
let win: BrowserWindow,
  busy = false,
  playing = false;
const mb = Math.floor(totalmem() / 1048576);
const types = ["mods", "resourcepacks", "shaderpacks"];
type DB = State & { vault: Record<string, string>; theme?: string };
let db: DB;
const connections = join(root, "integrations.dat");
let config: Settings = {};
function configured(key: Slot) {
  return !!(config[key] || process.env[key]);
}
function resolveSlot(key: Slot) {
  const saved = config[key];
  if (!saved) return process.env[key];
  try {
    return safeStorage.decryptString(Buffer.from(saved, "base64"));
  } catch {
    throw Error(
      "Параметры недоступны в этом профиле Windows. Задайте их снова в настройках.",
    );
  }
}
function storeSettings(next: Settings) {
  atomic(connections, JSON.stringify(next));
  config = next;
}

function ensure(
  condition: unknown,
  msg = "Некорректный запрос",
): asserts condition {
  if (!condition) throw new Error(msg);
}
function atomic(path: string, content: string) {
  const tmp = path + "." + randomUUID() + ".tmp";
  fs.writeFileSync(tmp, content, { flag: "wx" });
  fs.renameSync(tmp, path);
}
function save() {
  atomic(data, JSON.stringify(db, null, 2));
}
function pack() {
  const p = db.packs.find((x) => x.id === db.current);
  ensure(p, "Сначала выберите сборку");
  return p;
}
function folder(p = pack()) {
  ensure(/^[0-9a-f-]{36}$/.test(p.id));
  return join(instances, p.id);
}
function files(p: Pack, dir: string) {
  ensure(types.includes(dir));
  const base = join(folder(p), dir);
  return fs.existsSync(base)
    ? fs
        .readdirSync(base, { withFileTypes: true })
        .filter(
          (x) =>
            x.isFile() &&
            (dir === "mods"
              ? /\.jar(\.disabled)?$/i
              : /\.zip(\.disabled)?$/i
            ).test(x.name),
        )
        .map((x) => x.name)
    : [];
}
function ram(p: Pack) {
  return memory(
    files(p, "mods").filter((x) => !x.endsWith(".disabled")).length,
    mb,
    p.loader,
  );
}
function snapshot() {
  const { vault, ...state } = db;
  return {
    ...state,
    version: app.getVersion(),
    releases: configured("SHD_RELEASES"),
    mb,
    packs: db.packs.map((p) => ({ ...p, recommended: ram(p) })),
    playing,
    cf: configured("SHD_CF_KEY"),
    ms: configured("SHD_MSA_ID"),
    ely: configured("SHD_ELY_ID") && configured("SHD_ELY_SECRET"),
  };
}
function progress(text: string) {
  if (!win.isDestroyed()) win.webContents.send("progress", text);
}
function seal(id: string, refresh: string) {
  ensure(
    safeStorage.isEncryptionAvailable() && refresh,
    "Не удалось защитить профиль",
  );
  db.vault[id] = safeStorage.encryptString(refresh).toString("base64");
  save();
}
function backup(p: Pack) {
  const src = join(folder(p), "saves");
  if (!fs.existsSync(src) || !fs.readdirSync(src).length) return false;
  const dir = join(
    root,
    "backups",
    p.id,
    new Date().toISOString().replace(/:/g, "-"),
  );
  progress("Сохраняю копию миров…");
  const staging = dir + ".partial";
  try {
    fs.cpSync(src, staging, {
      recursive: true,
      force: false,
      errorOnExist: true,
      filter: (f) => !fs.lstatSync(f).isSymbolicLink(),
    });
    fs.renameSync(staging, dir);
  } catch (e) {
    fs.rmSync(staging, { recursive: true, force: true });
    throw e;
  }
  return true;
}
function worker(
  cmd: string,
  params: Record<string, unknown>,
  uid = "",
): Promise<any> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      join(assets, "runtime", "python.exe"),
      ["-I", "-B", join(assets, "core", "engine.py")],
      {
        windowsHide: true,
        env: environmentFor(
          cmd,
          String(params.kind || (params.user as User | undefined)?.kind || ""),
          resolveSlot,
          process.env,
        ),
        cwd: assets,
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    let output: any,
      problem = "";
    child.on("error", () =>
      reject(Error("Модуль игры недоступен. Восстановите установку.")),
    );
    child.stderr.resume();
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify({ ...params, root, cmd }) + "\n");
    createInterface({ input: child.stdout }).on("line", (line) => {
      try {
        if (!line.startsWith("{")) return;
        const r = JSON.parse(line);
        if (r.browser) {
          const u = new URL(r.browser);
          ensure(
            u.protocol === "https:" &&
              ["account.ely.by", "login.microsoftonline.com"].includes(u.host),
          );
          void shell.openExternal(u.toString());
        }
        if (r.progress) progress(r.progress);
        if (r.rotate && uid) seal(uid, r.rotate);
        if (r.playing) {
          playing = true;
          progress("Игра запущена · для изменения сборок закройте Minecraft");
        }
        if ("result" in r) output = r.result;
        if (r.error) problem = r.error;
      } catch {
        problem = "Не удалось обработать ответ игрового модуля";
      }
    });
    child.on("close", () => {
      playing = false;
      if (problem || output === undefined)
        reject(Error(problem || "Игровой модуль остановился"));
      else resolve(output);
    });
  });
}
async function versions() {
  const file = join(root, "versions.json");
  try {
    const r = await fetch(
      "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json",
      { signal: AbortSignal.timeout(12000) },
    );
    ensure(r.ok);
    const arr = (
      (await r.json()) as { versions: { id: string; type: string }[] }
    ).versions
      .filter((x) => ["release", "snapshot"].includes(x.type) && goodId(x.id))
      .map(({ id, type }) => ({ id, type }));
    ensure(arr.length);
    atomic(file, JSON.stringify(arr));
    return arr;
  } catch {
    ensure(
      fs.existsSync(file),
      "Не удалось получить версии Mojang. Проверьте интернет.",
    );
    return JSON.parse(fs.readFileSync(file, "utf8"));
  }
}
async function confirm(message: string, detail: string) {
  return (
    (
      await dialog.showMessageBox(win, {
        message,
        detail,
        type: "question",
        buttons: ["Отмена", "Продолжить"],
        defaultId: 0,
        cancelId: 0,
      })
    ).response === 1
  );
}
async function update() {
  const channel = resolveSlot("SHD_RELEASES");
  ensure(
    channel && /^[\w-]+\/[\w-]+$/.test(channel),
    "Канал GitHub Releases пока не настроен.",
  );
  ensure(app.isPackaged, "Проверка доступна в установленной версии");
  autoUpdater.autoDownload = false;
  autoUpdater.disableDifferentialDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.logger = null;
  autoUpdater.setFeedURL({
    provider: "github",
    owner: channel.split("/")[0],
    repo: channel.split("/")[1],
  });
  const r = await autoUpdater.checkForUpdates();
  if (!r?.isUpdateAvailable) return "Установлена актуальная версия";
  ensure(
    r.updateInfo.files.every((f) => f.sha512),
    "Нет SHA-512",
  );
  if (await confirm("Скачать " + r.updateInfo.version + "?", channel)) {
    await autoUpdater.downloadUpdate();
    if (
      await confirm(
        "Установить обновление?",
        "Контрольная сумма проверена. ShdwnCraft перезапустится.",
      )
    ) {
      busy = false;
      autoUpdater.quitAndInstall();
    }
  }
}
async function execute(cmd: string, a: any): Promise<any> {
  if (cmd === "state") return snapshot();
  if (cmd === "providers") {
    ensure(
      safeStorage.isEncryptionAvailable() &&
        (process.platform !== "linux" ||
          safeStorage.getSelectedStorageBackend() !== "basic_text"),
      "Нет защищённого хранилища ОС. Изменения не сохранены.",
    );
    const next = configure(config, a, (v) =>
      safeStorage.encryptString(v).toString("base64"),
    );
    if (
      a.SHD_RELEASES &&
      !(await confirm(
        "Изменить источник обновлений?",
        "Устанавливайте обновления только из собственного доверенного репозитория: " +
          a.SHD_RELEASES,
      ))
    )
      return "Изменения отменены";
    storeSettings(next);
    return "Настройки подключений сохранены на этом компьютере";
  }
  if (cmd === "clearProviders") {
    if (
      !(await confirm(
        "Сбросить параметры подключений?",
        "Значения из настроек будут удалены. Аккаунты и переменные среды не изменятся.",
      ))
    )
      return;
    storeSettings({});
    return "Локальные параметры подключений сброшены";
  }
  if (cmd === "manualFile") {
    const p = pack();
    ensure(types.includes(a));
    ensure(
      a !== "mods" || p.loader !== "vanilla",
      "Для модов требуется загрузчик",
    );
    const ext = a === "mods" ? "jar" : "zip";
    const selected = await dialog.showOpenDialog(win, {
      properties: ["openFile", "multiSelections"],
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    if (selected.canceled) return;
    const dir = join(folder(p), a);
    fs.mkdirSync(dir, { recursive: true });
    const seen = new Set<string>();
    for (const source of selected.filePaths) {
      const name = basename(source);
      ensure(
        name.toLowerCase().endsWith("." + ext) && fs.lstatSync(source).isFile(),
        "Проверьте формат выбранного файла",
      );
      ensure(
        !seen.has(name.toLowerCase()) &&
          !fs.existsSync(join(dir, name)) &&
          !fs.existsSync(join(dir, name + ".disabled")),
        "Файл уже есть в сборке: " + name,
      );
      seen.add(name.toLowerCase());
    }
    if (
      !(await confirm(
        "Добавить файлы в «" + p.name + "»?",
        "Файлов: " +
          seen.size +
          ". Выбирайте только совместимые файлы из доверенных источников. Моды могут выполнять код.",
      ))
    )
      return;
    if (a === "mods") backup(p);
    const written: string[] = [];
    try {
      for (const source of selected.filePaths) {
        const target = join(dir, basename(source));
        await fs.promises.copyFile(source, target, fs.constants.COPYFILE_EXCL);
        written.push(target);
      }
    } catch (err) {
      for (const dest of written) fs.rmSync(dest, { force: true });
      throw err;
    }
    return "Добавлено файлов: " + written.length;
  }
  if (cmd === "clone") {
    const from = pack(),
      next = {
        ...from,
        id: randomUUID(),
        name: from.name.slice(0, 50) + " · копия",
      };
    const target = folder(next);
    fs.mkdirSync(target, { recursive: false });
    try {
      for (const name of [
        ...types,
        "config",
        "defaultconfigs",
        "options.txt",
        ".shdwn.json",
      ]) {
        const source = join(folder(from), name);
        if (fs.existsSync(source))
          await fs.promises.cp(source, join(target, name), {
            recursive: true,
            force: false,
            errorOnExist: true,
            filter: (f) => !fs.lstatSync(f).isSymbolicLink(),
          });
      }
      fs.mkdirSync(join(target, "saves"));
    } catch (err) {
      fs.rmSync(target, { recursive: true, force: true });
      throw err;
    }
    db.packs.push(next);
    db.current = next.id;
    save();
    return "Создана копия сборки без миров";
  }
  if (cmd === "versions") return versions();
  if (cmd === "update") return update();
  if (cmd === "theme") {
    ensure(/^#[\da-f]{6}$/i.test(a.color));
    ensure(["night", "lagoon", "graphite"].includes(a.theme));
    db.theme = a.theme;
    db.color = a.color;
    db.motion = !!a.motion;
    save();
    return;
  }
  if (cmd === "pickJava") {
    const r = await dialog.showOpenDialog(win, {
      properties: ["openFile"],
      filters: [{ name: "Java", extensions: ["exe"] }],
    });
    if (r.canceled) return "";
    const file = r.filePaths[0];
    ensure(basename(file).toLowerCase() === "java.exe", "Выберите java.exe");
    return file;
  }
  if (cmd === "pack") {
    const old = a.id ? pack() : null;
    ensure(!old || old.id === a.id);
    const p = validate({
      id: old?.id || randomUUID(),
      name: a.name.trim(),
      mc: a.mc,
      loader: a.loader,
      build: a.build.trim(),
      icon: a.icon,
      ram: Number(a.ram),
      java: a.java,
    });
    ensure(
      !p.java ||
        (basename(p.java).toLowerCase() === "java.exe" &&
          fs.statSync(p.java).isFile()),
      "Укажите файл java.exe",
    );
    ensure(p.ram < mb, "Оставьте свободную память для Windows");
    if (
      old &&
      (old.mc !== p.mc || old.loader !== p.loader || old.build !== p.build)
    ) {
      if (
        !(await confirm(
          "Сменить версию или загрузчик?",
          "Перед изменением сохраним миры. Установленные моды могут стать несовместимы.",
        ))
      )
        return;
      backup(old);
    }
    for (const dir of [...types, "saves", "config"])
      fs.mkdirSync(join(folder(p), dir), { recursive: true });
    if (old) Object.assign(old, p);
    else db.packs.push(p);
    db.current = p.id;
    save();
    return "Сборка сохранена";
  }
  if (cmd === "select") {
    ensure(db.packs.some((x) => x.id === a));
    db.current = a;
    save();
    return;
  }
  if (cmd === "offline" || cmd === "auth") {
    let user: User;
    let secret = "";
    if (cmd === "offline") {
      const name = localName(a);
      user = { kind: "Локальный", name, id: "local:" + name.toLowerCase() };
    } else {
      ensure(["Microsoft", "Ely.by"].includes(a));
      const r = await worker("auth", { kind: a });
      user = { name: r.name, id: a + ":" + r.id, kind: a };
      secret = r.refresh;
      ensure(secret);
    }
    if (secret) seal(user.id, secret);
    db.users = db.users.filter((x) => x.id !== user.id).concat(user);
    db.active = user.id;
    save();
    return "Выбран профиль " + user.name;
  }
  if (cmd === "account" || cmd === "forget") {
    ensure(db.users.some((x) => x.id === a));
    if (cmd === "forget") {
      if (
        !(await confirm(
          "Убрать профиль из лаунчера?",
          "Сам аккаунт и миры останутся.",
        ))
      )
        return;
      db.users = db.users.filter((x) => x.id !== a);
      delete db.vault[a];
      if (db.active === a) db.active = db.users[0]?.id || "";
    } else db.active = a;
    save();
    return;
  }
  if (cmd === "skin") {
    ensure(
      typeof a === "string" &&
        a.startsWith("data:image/png;base64,") &&
        a.length < 150000,
    );
    const r = await dialog.showSaveDialog(win, {
      defaultPath: "ShdwnCraft-skin.png",
      filters: [{ name: "PNG", extensions: ["png"] }],
    });
    if (r.filePath) {
      fs.writeFileSync(r.filePath, Buffer.from(a.split(",")[1], "base64"));
      return "Скин сохранён";
    }
    return;
  }
  if (cmd === "search" || cmd === "install" || cmd === "import") {
    const p = db.packs.find((x) => x.id === db.current);
    const newId = randomUUID();
    let path = "";
    if (cmd === "import") {
      const r = await dialog.showOpenDialog(win, {
        properties: ["openFile"],
        filters: [{ name: "Сборка", extensions: ["mrpack", "zip", "shdwn"] }],
      });
      if (r.canceled) return;
      path = r.filePaths[0];
    } else {
      ensure(
        ["mr", "cf"].includes(a.source) &&
          ["mod", "modpack", "resourcepack", "shader"].includes(a.type),
      );
      if (a.type !== "modpack")
        ensure(p, "Сначала создайте сборку или выберите раздел «Сборки»");
    }
    if (cmd !== "search") {
      if (
        !(await confirm(
          "Установить содержимое?",
          "Моды могут выполнять код на компьютере. Устанавливайте только из доверенных источников. Для модов будут загружены обязательные зависимости, если они доступны.",
        ))
      )
        return;
      if (cmd === "install" && a.type === "mod") backup(pack());
    }
    const r = await worker(cmd, {
      source: a?.source,
      key: a?.key,
      query: a?.query,
      type: a?.type,
      page: a?.page,
      category: a?.category,
      pack: p,
      newId,
      path,
    });
    if (cmd === "search" || typeof r === "string") return r;
    const item = validate({
      id: newId,
      name: r.name,
      mc: r.mc,
      loader: r.loader,
      build: r.build,
      ram: 0,
      java: "",
      icon: "❖",
    });
    db.packs.push(item);
    db.current = newId;
    save();
    return (
      "Добавлено: " +
      item.name +
      (r.skipped ? " · Пропущено неподдерживаемых файлов: " + r.skipped : "")
    );
  }
  const p = pack(),
    base = folder(p);
  switch (cmd) {
    case "files":
      return files(p, a);
    case "open": {
      ensure(["", "backups", ...types].includes(a));
      const dir = a === "backups" ? join(root, a, p.id) : join(base, a);
      fs.mkdirSync(dir, { recursive: true });
      const e = await shell.openPath(dir);
      ensure(!e, e);
      return;
    }
    case "restoreList": {
      const dir = join(root, "backups", p.id);
      if (!fs.existsSync(dir)) return [];
      return fs
        .readdirSync(dir, { withFileTypes: true })
        .filter(
          (x) =>
            x.isDirectory() && /^\d{4}-\d{2}-\d{2}T[0-9.-]+Z$/.test(x.name),
        )
        .map((x) => x.name)
        .sort()
        .reverse();
    }
    case "restore": {
      const ids = (await execute("restoreList", null)) as string[];
      ensure(ids.includes(a), "Копия не найдена");
      const dir = join(root, "backups", p.id, a),
        saves = join(base, "saves");
      fs.mkdirSync(saves, { recursive: true });
      const worlds = fs
        .readdirSync(dir, { withFileTypes: true })
        .filter(
          (x) =>
            x.isDirectory() && fs.existsSync(join(dir, x.name, "level.dat")),
        );
      ensure(worlds.length, "В копии нет миров с level.dat");
      for (const world of worlds) {
        const dest = join(
          saves,
          world.name + "-restored-" + randomUUID().slice(0, 8),
        );
        fs.cpSync(join(dir, world.name), dest, {
          recursive: true,
          force: false,
          errorOnExist: true,
          filter: (f) => !fs.lstatSync(f).isSymbolicLink(),
        });
      }
      return (
        "Восстановлено отдельно: " +
        worlds.length +
        ". Исходные миры не изменены."
      );
    }
    case "backup":
      return backup(p)
        ? "Копия миров сохранена"
        : "В этой сборке ещё нет миров";
    case "export": {
      const r = await dialog.showSaveDialog(win, {
        defaultPath: "ShdwnCraft.shdwn",
        filters: [{ name: "ShdwnCraft", extensions: ["shdwn"] }],
      });
      if (r.filePath) return worker("export", { pack: p, path: r.filePath });
      return;
    }
    case "toggle":
    case "trash": {
      ensure(files(p, a.dir).includes(a.name));
      const f = join(base, a.dir, a.name);
      if (cmd === "trash" && !(await confirm("Переместить в корзину?", a.name)))
        return;
      if (a.dir === "mods") backup(p);
      if (cmd === "trash") await shell.trashItem(f);
      else {
        const target = f.endsWith(".disabled")
          ? f.slice(0, -9)
          : f + ".disabled";
        ensure(!fs.existsSync(target), "Файл с таким именем уже существует");
        fs.renameSync(f, target);
      }
      return;
    }
    case "repair":
      backup(p);
      return worker(cmd, { pack: p });
    case "play": {
      const user = db.users.find((u) => u.id === db.active);
      ensure(user, "Выберите аккаунт");
      const refresh =
        user.kind === "Локальный"
          ? ""
          : safeStorage.decryptString(Buffer.from(db.vault[user.id], "base64"));
      return worker(
        cmd,
        { pack: p, user, refresh, ram: p.ram || ram(p) },
        user.id,
      );
    }
    default:
      throw Error("Неизвестная операция");
  }
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    win?.restore();
    win?.focus();
  });
  app
    .whenReady()
    .then(() => {
      fs.mkdirSync(instances, { recursive: true });
      if (fs.existsSync(connections))
        config = JSON.parse(fs.readFileSync(connections, "utf8"));
      autoUpdater.on("error", () => {
        progress("Не удалось проверить или установить обновление");
      });
      db = fs.existsSync(data)
        ? JSON.parse(fs.readFileSync(data, "utf8"))
        : { ...defaults, vault: {} };
      session.defaultSession.setPermissionRequestHandler((_w, _p, cb) =>
        cb(false),
      );
      win = new BrowserWindow({
        width: 1250,
        height: 810,
        minWidth: 940,
        minHeight: 665,
        backgroundColor: "#0c0e18",
        icon: join(__dirname, "../dist/mark.png"),
        autoHideMenuBar: true,
        webPreferences: {
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
          preload: join(__dirname, "preload.cjs"),
        },
      });
      win.setMenu(null);
      win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      win.webContents.on("will-navigate", (e) => e.preventDefault());
      win.on("close", (e) => {
        if (busy) {
          e.preventDefault();
          win.minimize();
        }
      });
      ipcMain.handle("shd", async (e, cmd, a) => {
        if (
          e.senderFrame !== win.webContents.mainFrame ||
          e.senderFrame.url !== pathToFileURL(entry).href ||
          busy
        )
          return { error: "Дождитесь окончания операции" };
        busy = true;
        try {
          return { value: await execute(cmd, a) };
        } catch (err) {
          return {
            error: err instanceof Error ? err.message : "Ошибка операции",
          };
        } finally {
          busy = false;
        }
      });
      void win.loadFile(entry);
    })
    .catch(() => {
      dialog.showErrorBox(
        "ShdwnCraft",
        "Не удалось открыть библиотеку. Оригинал не перезаписан.",
      );
      app.quit();
    });
  app.on("window-all-closed", () => app.quit());
}
