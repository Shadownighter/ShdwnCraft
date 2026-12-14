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
  protocol,
  net,
  Tray,
  nativeImage,
  screen,
  clipboard,
  ClipboardItem,
} from "electron";
import { autoUpdater } from "electron-updater";
import { randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { join, basename, extname, dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { totalmem, release as osRelease } from "node:os";
import * as fs from "node:fs";
import {
  defaults,
  goodId,
  isValidPackIcon,
  validate,
  localName,
  memory,
  normalizeState,
  themes,
  type Pack,
  type User,
  type State,
  type ThemeId,
} from "./settings";
import { analyzeCrash, sanitizeReport, type CrashReport } from "./diagnostics";
import { DiscordPresence } from "./discord";
import {
  extractSkinHeadPng,
  fetchOfficialStevePng,
  fetchSkinPng,
  skinCacheKey,
} from "./skins";

protocol.registerSchemesAsPrivileged([
  {
    scheme: "shd-local",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: false,
      corsEnabled: true,
    },
  },
]);

const root = app.getPath("userData"),
  instances = join(root, "instances"),
  backgrounds = join(root, "backgrounds"),
  covers = join(root, "covers"),
  iconsDir = join(root, "icons"),
  skinsDir = join(root, "skins"),
  data = join(root, "library.json"),
  assets = app.isPackaged
    ? process.resourcesPath
    : fs.existsSync(join(app.getAppPath(), "runtime", "python.exe"))
      ? app.getAppPath()
      : dirname(app.getAppPath()),
  entry = join(__dirname, "../dist/index.html");

let win: BrowserWindow,
  tray: Tray | null = null,
  trayWin: BrowserWindow | null = null,
  busy = false,
  playing = false,
  cancelled = false,
  isQuitting = false,
  activeChild: ChildProcess | null = null;

const mb = Math.floor(totalmem() / 1048576);
const types = ["mods", "resourcepacks", "shaderpacks"];

type DB = State & { vault: Record<string, string> };
let db: DB;
const connections = join(root, "integrations.dat");
let config: Settings = {};

export type ProgressPayload = {
  text: string;
  stage?: string;
  current?: number;
  total?: number;
  percent?: number;
  speed?: number;
  eta?: number;
};

export type QueueItem = {
  id: string;
  name: string;
  type: "mod" | "modpack" | "resourcepack" | "shader";
  source: "mr" | "cf";
  key: string;
  packId?: string;
  cover?: string;
  icon?: string;
  message?: string;
  status: "pending" | "running" | "done" | "error";
  error?: string;
};

const modMetaCache = new Map<
  string,
  { sig: string; files: Record<string, unknown> }
>();

type ConsoleLine = {
  time: string;
  level: "info" | "warn" | "error";
  text: string;
};

const discord = new DiscordPresence();
let consoleLines: ConsoleLine[] = [];

type UpdateState = {
  status:
    | "not-configured"
    | "offline"
    | "up-to-date"
    | "available"
    | "downloading"
    | "downloaded"
    | "error";
  version?: string;
  releaseDate?: string;
  size?: number;
  sha512Verified?: boolean;
  message: string;
};

let downloadQueue: QueueItem[] = [];
let queueRunning = false;
let updateState: UpdateState = {
  status: "not-configured",
  message: "Проверка обновлений готова",
};
let lastCrash: { pack: Pack; report: CrashReport; time: string } | null = null;
let featuredCache: { at: number; items: any[] } | null = null;

const PUBLIC_DEFAULTS: Partial<Record<Slot, string>> = {
  SHD_RELEASES: "Shadownighter/ShdwnCraft",
  SHD_ELY_ID: "shdwncraft",
};

function configured(key: Slot) {
  return !!(config[key] || process.env[key] || PUBLIC_DEFAULTS[key]);
}

function resolveSlot(key: Slot) {
  const saved = config[key];
  if (!saved) return process.env[key] || PUBLIC_DEFAULTS[key];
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

function pack(id?: string) {
  const p = db.packs.find((x) => x.id === (id || db.current));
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

function dirSize(dir: string): number {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const full = join(cur, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (e.isFile()) {
        try {
          total += fs.statSync(full).size;
        } catch {
          // ignore unreadable file
        }
      }
    }
  }
  return total;
}

function pushConsole(rawText: string) {
  const text = String(rawText || "").slice(0, 1000);
  if (!text) return;
  const level: ConsoleLine["level"] =
    /\b(ERROR|FATAL|Exception|CRASH)\b/i.test(text)
      ? "error"
      : /\b(WARN|WARNING)\b/i.test(text)
        ? "warn"
        : "info";
  const now = new Date();
  const time = now.toTimeString().slice(0, 8);
  const entry: ConsoleLine = { time, level, text };
  consoleLines.push(entry);
  if (consoleLines.length > 1000) consoleLines = consoleLines.slice(-1000);
  if (win && !win.isDestroyed()) {
    win.webContents.send("console-line", entry);
  }
}

function syncDiscordPresence(playingPack?: Pack) {
  let cid = "";
  try {
    cid = resolveSlot("SHD_DISCORD_ID") || "";
  } catch {
    cid = "";
  }
  const enabled = db ? db.discordRpc !== false : false;
  discord.setConfig(enabled, cid);
  if (!enabled || !cid) return;
  if (playingPack) {
    discord.setPlaying(playingPack.name, playingPack.mc, playingPack.loader);
  } else {
    discord.setMenu();
  }
}

function safeCoverUrl(raw: unknown): string {
  if (typeof raw !== "string" || !raw) return "";
  const v = raw.trim();
  if (/^cover-[a-zA-Z0-9._-]{1,80}\.(png|jpe?g|webp)$/i.test(v)) return v;
  try {
    const u = new URL(v);
    if (
      u.protocol === "https:" &&
      [
        "cdn.modrinth.com",
        "media.forgecdn.net",
        "mediafilez.forgecdn.net",
        "edge.forgecdn.net",
      ].includes(u.hostname.toLowerCase())
    ) {
      return u.toString();
    }
  } catch {
    // ignore invalid URL
  }
  return "";
}

function resolveShotPath(packId: string, file: string): string {
  ensure(
    /^[0-9a-f-]{36}$/.test(packId) &&
      typeof file === "string" &&
      /^[a-zA-Z0-9._()\-\s]{1,120}\.(png|jpe?g|webp)$/i.test(file) &&
      !file.includes(".."),
    "Недопустимый путь скриншота",
  );
  return join(instances, packId, "screenshots", file);
}

function listScreenshots(filterPackId = "") {
  const out: {
    packId: string;
    packName: string;
    file: string;
    url: string;
    sizeBytes: number;
    mtime: string;
  }[] = [];
  const targetPacks = filterPackId
    ? db.packs.filter((p) => p.id === filterPackId)
    : db.packs;
  for (const p of targetPacks) {
    if (!/^[0-9a-f-]{36}$/.test(p.id)) continue;
    const dir = join(instances, p.id, "screenshots");
    if (!fs.existsSync(dir)) continue;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (
        !e.isFile() ||
        e.isSymbolicLink() ||
        !/\.(png|jpe?g|webp)$/i.test(e.name)
      )
        continue;
      const full = join(dir, e.name);
      try {
        const st = fs.statSync(full);
        out.push({
          packId: p.id,
          packName: p.name,
          file: e.name,
          url: `shd-local://shot/${encodeURIComponent(p.id)}/${encodeURIComponent(e.name)}`,
          sizeBytes: st.size,
          mtime: st.mtime.toISOString(),
        });
      } catch {
        // skip unreadable
      }
    }
  }
  return out.sort((a, b) => b.mtime.localeCompare(a.mtime));
}

function safePackIcon(raw: unknown): string {
  if (typeof raw !== "string") return "auto";
  const v = raw.trim();
  return isValidPackIcon(v) ? v : "auto";
}

function packAutoIconUrl(packId: string): string {
  if (!/^[0-9a-f-]{36}$/.test(packId)) return "";
  const full = join(iconsDir, `auto-${packId}.png`);
  try {
    if (fs.existsSync(full)) {
      const m = Math.floor(fs.statSync(full).mtimeMs);
      return `shd-local://icon/auto-${packId}.png?v=${m}`;
    }
  } catch {
    // ignore stat error
  }
  return "";
}

function modsDirSignature(p: Pack): string {
  const dir = join(folder(p), "mods");
  if (!fs.existsSync(dir)) return `${p.loader}|${p.mc}|empty`;
  try {
    const items = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter(
        (e) =>
          e.isFile() &&
          (/\.(jar|jar\.disabled)$/i.test(e.name)),
      )
      .map((e) => {
        const st = fs.statSync(join(dir, e.name));
        return `${e.name}:${st.size}:${Math.floor(st.mtimeMs)}`;
      })
      .sort();
    return `${p.loader}|${p.mc}|${items.join(",")}`;
  } catch {
    return `${p.loader}|${p.mc}|err`;
  }
}

function defaultSteveUrls(): {
  defaultSteveUrl?: string;
  defaultSteveHeadUrl?: string;
} {
  const fullPath = join(skinsDir, "default-steve.png");
  const headPath = join(skinsDir, "default-steve-head.png");
  const out: { defaultSteveUrl?: string; defaultSteveHeadUrl?: string } = {};
  try {
    if (fs.existsSync(fullPath)) {
      const m = Math.floor(fs.statSync(fullPath).mtimeMs);
      out.defaultSteveUrl = `shd-local://skin/default-steve.png?v=${m}`;
    }
    if (fs.existsSync(headPath)) {
      const m = Math.floor(fs.statSync(headPath).mtimeMs);
      out.defaultSteveHeadUrl = `shd-local://skin/default-steve-head.png?v=${m}`;
    }
  } catch {
    // ignore stat error
  }
  return out;
}

async function ensureDefaultSteveCached(force = false): Promise<boolean> {
  fs.mkdirSync(skinsDir, { recursive: true });
  const fullPath = join(skinsDir, "default-steve.png");
  const headPath = join(skinsDir, "default-steve-head.png");
  if (!force && fs.existsSync(fullPath) && fs.existsSync(headPath)) {
    return false;
  }
  const png = await fetchOfficialStevePng();
  if (!png) return false;
  const headPng = extractSkinHeadPng(png, nativeImage);
  const prev = fs.existsSync(fullPath) ? fs.readFileSync(fullPath) : null;
  const changed = !prev || !prev.equals(png) || !fs.existsSync(headPath);
  const tmpFull = fullPath + ".tmp";
  fs.writeFileSync(tmpFull, png);
  fs.renameSync(tmpFull, fullPath);
  if (headPng) {
    const tmpHead = headPath + ".tmp";
    fs.writeFileSync(tmpHead, headPng);
    fs.renameSync(tmpHead, headPath);
  }
  return changed;
}

function userSkinUrls(user: User): { skinUrl?: string; headUrl?: string } {
  const key = skinCacheKey(user);
  const fullPath = join(skinsDir, `${key}.png`);
  const headPath = join(skinsDir, `${key}-head.png`);
  const out: { skinUrl?: string; headUrl?: string } = {};
  try {
    if (fs.existsSync(fullPath)) {
      const m = Math.floor(fs.statSync(fullPath).mtimeMs);
      out.skinUrl = `shd-local://skin/${key}.png?v=${m}`;
    }
    if (fs.existsSync(headPath)) {
      const m = Math.floor(fs.statSync(headPath).mtimeMs);
      out.headUrl = `shd-local://skin/${key}-head.png?v=${m}`;
    }
  } catch {
    // ignore stat error
  }
  return out;
}

async function refreshUserSkin(user: User, force = false): Promise<boolean> {
  fs.mkdirSync(skinsDir, { recursive: true });
  const key = skinCacheKey(user);
  const fullPath = join(skinsDir, `${key}.png`);
  const headPath = join(skinsDir, `${key}-head.png`);
  if (!force && fs.existsSync(headPath)) {
    try {
      const ageMs = Date.now() - fs.statSync(headPath).mtimeMs;
      if (ageMs < 30 * 60 * 1000) return false;
    } catch {
      // continue refresh
    }
  }
  const png = await fetchSkinPng(user);
  if (!png) {
    if (force) {
      let removed = false;
      for (const f of [fullPath, headPath]) {
        if (fs.existsSync(f)) {
          fs.rmSync(f, { force: true });
          removed = true;
        }
      }
      return removed;
    }
    return false;
  }
  const headPng = extractSkinHeadPng(png, nativeImage);
  const prev = fs.existsSync(fullPath) ? fs.readFileSync(fullPath) : null;
  const changed = !prev || !prev.equals(png) || !fs.existsSync(headPath);
  const tmpFull = fullPath + ".tmp";
  fs.writeFileSync(tmpFull, png);
  fs.renameSync(tmpFull, fullPath);
  if (headPng) {
    const tmpHead = headPath + ".tmp";
    fs.writeFileSync(tmpHead, headPng);
    fs.renameSync(tmpHead, headPath);
  }
  return changed;
}

async function refreshAllSkins(force = false) {
  let anyChanged = false;
  try {
    if (await ensureDefaultSteveCached(force)) anyChanged = true;
  } catch {
    // ignore default steve fetch error
  }
  for (const u of [...(db?.users || [])]) {
    try {
      if (await refreshUserSkin(u, force)) anyChanged = true;
    } catch {
      // ignore per-user skin errors
    }
  }
  if (anyChanged && win && !win.isDestroyed()) {
    win.webContents.send("skins-updated");
  }
}

function snapshot() {
  const { vault, ...state } = db;
  return {
    ...state,
    ...defaultSteveUrls(),
    users: db.users.map((u) => ({ ...u, ...userSkinUrls(u) })),
    version: app.getVersion(),
    releases: configured("SHD_RELEASES") || !!process.env.SHD_UPDATE_TEST_URL,
    mb,
    packs: db.packs.map((p) => ({
      ...p,
      recommended: ram(p),
      modCount: files(p, "mods").filter((x) => !x.endsWith(".disabled")).length,
      autoIconUrl: packAutoIconUrl(p.id),
    })),
    playing,
    cf: configured("SHD_CF_KEY"),
    ms: configured("SHD_MSA_ID"),
    ely: configured("SHD_ELY_ID"),
    discordConfigured: configured("SHD_DISCORD_ID"),
    recentScreenshots: listScreenshots().slice(0, 3),
    updateState,
    lastCrash,
  };
}

function progress(payload: string | ProgressPayload) {
  if (!win || win.isDestroyed()) return;
  const data: ProgressPayload =
    typeof payload === "string" ? { text: payload } : payload;
  win.webContents.send("progress", data);
}

function emitQueue() {
  if (!win || win.isDestroyed()) return;
  win.webContents.send("queue", downloadQueue);
}

function seal(id: string, refresh: string) {
  ensure(
    safeStorage.isEncryptionAvailable() && refresh,
    "Не удалось защитить профиль",
  );
  db.vault[id] = safeStorage.encryptString(refresh).toString("base64");
  save();
}

function backup(p: Pack, reason = "Вручную") {
  const src = join(folder(p), "saves");
  if (!fs.existsSync(src) || !fs.readdirSync(src).length) return false;
  const stamp = new Date().toISOString().replace(/:/g, "-");
  const dir = join(root, "backups", p.id, stamp);
  progress({ text: "Сохраняю копию миров…", stage: "backup" });
  const staging = dir + ".partial";
  try {
    fs.cpSync(src, staging, {
      recursive: true,
      force: false,
      errorOnExist: true,
      filter: (f) => !fs.lstatSync(f).isSymbolicLink(),
    });
    const worlds = fs
      .readdirSync(staging, { withFileTypes: true })
      .filter(
        (x) =>
          x.isDirectory() && fs.existsSync(join(staging, x.name, "level.dat")),
      )
      .map((x) => x.name);
    const sizeBytes = dirSize(staging);
    fs.writeFileSync(
      join(staging, "backup-meta.json"),
      JSON.stringify(
        {
          createdAt: new Date().toISOString(),
          reason,
          worlds,
          sizeBytes,
        },
        null,
        2,
      ),
      "utf8",
    );
    fs.renameSync(staging, dir);
  } catch (e) {
    fs.rmSync(staging, { recursive: true, force: true });
    throw e;
  }
  return true;
}

function listBackups(p: Pack) {
  const dir = join(root, "backups", p.id);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter(
      (x) => x.isDirectory() && /^\d{4}-\d{2}-\d{2}T[0-9.-]+Z$/.test(x.name),
    )
    .map((x) => {
      const full = join(dir, x.name);
      const metaPath = join(full, "backup-meta.json");
      if (fs.existsSync(metaPath)) {
        try {
          const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
          return {
            id: x.name,
            createdAt: meta.createdAt || x.name,
            reason: meta.reason || "Автокопия",
            worlds: Array.isArray(meta.worlds) ? meta.worlds : [],
            sizeBytes:
              typeof meta.sizeBytes === "number"
                ? meta.sizeBytes
                : dirSize(full),
          };
        } catch {
          // fallback below
        }
      }
      const worlds = fs
        .readdirSync(full, { withFileTypes: true })
        .filter(
          (w) =>
            w.isDirectory() && fs.existsSync(join(full, w.name, "level.dat")),
        )
        .map((w) => w.name);
      return {
        id: x.name,
        createdAt: x.name,
        reason: "Автокопия",
        worlds,
        sizeBytes: dirSize(full),
      };
    })
    .sort((a, b) => b.id.localeCompare(a.id));
}

function listWorlds(p: Pack) {
  const saves = join(folder(p), "saves");
  if (!fs.existsSync(saves)) return [];
  return fs
    .readdirSync(saves, { withFileTypes: true })
    .filter(
      (x) =>
        x.isDirectory() &&
        !x.isSymbolicLink() &&
        fs.existsSync(join(saves, x.name, "level.dat")),
    )
    .map((x) => {
      const full = join(saves, x.name);
      const st = fs.statSync(join(full, "level.dat"));
      return {
        name: x.name,
        sizeBytes: dirSize(full),
        updatedAt: st.mtime.toISOString(),
      };
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function killActiveChild() {
  const child = activeChild;
  if (!child || child.killed) return;
  try {
    if (process.platform === "win32" && child.pid) {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        windowsHide: true,
      });
    } else {
      child.kill("SIGTERM");
    }
  } catch {
    // ignore process kill error
  }
}

class CrashError extends Error {
  crashReport: CrashReport;
  constructor(message: string, report: CrashReport) {
    super(message);
    this.crashReport = report;
  }
}

function worker(
  cmd: string,
  params: Record<string, unknown>,
  uid = "",
): Promise<any> {
  return new Promise((resolve, reject) => {
    cancelled = false;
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
    activeChild = child;
    let output: any,
      problem = "",
      crashRaw: { exitCode: number; log: string } | null = null;
    child.on("error", () => {
      activeChild = null;
      reject(Error("Модуль игры недоступен. Восстановите установку."));
    });
    child.stderr.resume();
    child.stdin.on("error", () => {});
    child.stdin.end(
      JSON.stringify({
        ...params,
        root,
        cmd,
        launcherVersion: app.getVersion(),
      }) + "\n",
    );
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
        if (r.progress) {
          progress({
            text: String(r.progress),
            stage: r.stage,
            current: typeof r.current === "number" ? r.current : undefined,
            total: typeof r.total === "number" ? r.total : undefined,
            percent: typeof r.percent === "number" ? r.percent : undefined,
            speed: typeof r.speed === "number" ? r.speed : undefined,
            eta: typeof r.eta === "number" ? r.eta : undefined,
          });
        }
        if (r.console) pushConsole(String(r.console));
        if (r.rotate && uid) seal(uid, r.rotate);
        if (r.playing) {
          playing = true;
          const packObj = params.pack as Pack | undefined;
          const packId = packObj?.id;
          if (cmd === "play" && packObj) syncDiscordPresence(packObj);
          if (!win.isDestroyed()) {
            win.webContents.send("playing-state", { playing: true, packId });
          }
          progress({
            text: "Игра запущена",
            stage: "playing",
          });
          if (cmd === "play" && process.env.SHD_TEST_NO_TRAY !== "1") {
            const action = db.launchAction || "tray";
            if (action === "tray" && !win.isDestroyed()) win.hide();
            if (action === "quit") {
              isQuitting = true;
              setTimeout(() => app.quit(), 400);
            }
          }
        }
        if (r.crash) crashRaw = r.crash;
        if ("result" in r) output = r.result;
        if (r.error) problem = r.error;
      } catch {
        problem = "Не удалось обработать ответ игрового модуля";
      }
    });
    child.on("close", () => {
      const wasPlaying = playing;
      playing = false;
      if (activeChild === child) activeChild = null;
      if (wasPlaying && !win.isDestroyed()) {
        syncDiscordPresence(undefined);
        win.webContents.send("playing-state", { playing: false });
        if (
          db.launchAction !== "keep" &&
          db.launchAction !== "quit" &&
          !isQuitting &&
          process.env.SHD_TEST_NO_TRAY !== "1"
        ) {
          if (!win.isVisible()) win.show();
          win.focus();
        }
      }
      if (cancelled) {
        reject(Error("Операция отменена пользователем"));
        return;
      }
      if (crashRaw && params.pack) {
        const p = params.pack as Pack;
        const report = analyzeCrash(crashRaw.log, crashRaw.exitCode, {
          mc: p.mc,
          loader: p.loader,
          ram: p.ram || ram(p),
        });
        lastCrash = {
          pack: p,
          report,
          time: new Date().toISOString(),
        };
        reject(new CrashError(problem || report.title, report));
        return;
      }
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

function setupUpdaterFeed() {
  const testUrl = process.env.SHD_UPDATE_TEST_URL;
  autoUpdater.autoDownload = false;
  autoUpdater.disableDifferentialDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.logger = null;
  if (testUrl) {
    autoUpdater.forceDevUpdateConfig = true;
    autoUpdater.setFeedURL({
      provider: "generic",
      url: testUrl,
    });
    return "test-channel";
  }
  const channel = resolveSlot("SHD_RELEASES");
  if (!channel || !/^[\w-]+\/[\w-]+$/.test(channel)) return "";
  autoUpdater.setFeedURL({
    provider: "github",
    owner: channel.split("/")[0],
    repo: channel.split("/")[1],
  });
  return channel;
}

async function checkUpdatesStatus(): Promise<UpdateState> {
  const channel = setupUpdaterFeed();
  if (!channel) {
    updateState = {
      status: "not-configured",
      message: "Канал GitHub Releases не настроен.",
    };
    return updateState;
  }
  if (!app.isPackaged && !process.env.SHD_UPDATE_TEST_URL) {
    updateState = {
      status: "not-configured",
      message: "Проверка обновлений доступна в установленной версии ShdwnCraft.",
    };
    return updateState;
  }
  try {
    const r = await autoUpdater.checkForUpdates();
    if (!r?.isUpdateAvailable) {
      updateState = {
        status: "up-to-date",
        version: app.getVersion(),
        message: `Установлена актуальная версия (${app.getVersion()})`,
      };
      return updateState;
    }
    const hasSha = r.updateInfo.files.every((f) => !!f.sha512);
    if (!hasSha) {
      updateState = {
        status: "error",
        message: "В манифесте обновления отсутствует контрольная сумма SHA-512.",
      };
      return updateState;
    }
    const size = r.updateInfo.files.reduce((acc, f) => acc + (f.size || 0), 0);
    updateState = {
      status: "available",
      version: r.updateInfo.version,
      releaseDate: r.updateInfo.releaseDate,
      size,
      sha512Verified: true,
      message: `Доступна версия ${r.updateInfo.version} (${channel})`,
    };
    return updateState;
  } catch (err) {
    const msg = (err instanceof Error ? err.message : String(err))
      .split(/\r?\n/)[0]
      .slice(0, 200);
    const offline =
      /ERR_NETWORK|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|net::|ECONNREFUSED/i.test(msg);
    updateState = {
      status: offline ? "offline" : "error",
      message: offline
        ? "Нет подключения к сети для проверки обновлений."
        : "Не удалось проверить обновления: " + msg,
    };
    return updateState;
  }
}

async function downloadUpdateCmd(): Promise<UpdateState> {
  const channel = setupUpdaterFeed();
  ensure(channel, "Канал обновлений не настроен");
  ensure(
    updateState.status === "available",
    "Сначала проверьте наличие новой версии.",
  );
  if (
    !(await confirm(
      "Скачать обновление " + (updateState.version || "") + "?",
      "Источник: " + channel + ". После загрузки контрольная сумма SHA-512 будет проверена.",
    ))
  ) {
    return updateState;
  }
  updateState = {
    ...updateState,
    status: "downloading",
    message: "Загрузка обновления…",
  };
  try {
    await autoUpdater.downloadUpdate();
    updateState = {
      ...updateState,
      status: "downloaded",
      sha512Verified: true,
      message: `Обновление ${updateState.version || ""} загружено и проверено (SHA-512).`,
    };
    return updateState;
  } catch (err) {
    const msg = (err instanceof Error ? err.message : String(err))
      .split(/\r?\n/)[0]
      .slice(0, 200);
    updateState = {
      status: "error",
      message: "Ошибка загрузки или проверки SHA-512: " + msg,
    };
    throw Error(updateState.message);
  }
}

async function installUpdateCmd() {
  ensure(
    updateState.status === "downloaded",
    "Сначала скачайте обновление.",
  );
  if (
    await confirm(
      "Установить обновление сейчас?",
      "Контрольная сумма SHA-512 проверена. ShdwnCraft закроется и запустит установщик.",
    )
  ) {
    isQuitting = true;
    busy = false;
    autoUpdater.quitAndInstall();
    return "Установка обновления…";
  }
  return "Установка отложена";
}

async function processQueue() {
  if (queueRunning) return;
  queueRunning = true;
  cancelled = false;
  try {
    while (true) {
      const next = downloadQueue.find((x) => x.status === "pending");
      if (!next) break;
      next.status = "running";
      emitQueue();
      try {
        const p = next.packId ? pack(next.packId) : undefined;
        if (next.type === "mod") {
          ensure(p);
          backup(p, "Перед установкой " + next.name);
        }
        const newId = randomUUID();
        const r = await worker("install", {
          source: next.source,
          key: next.key,
          type: next.type,
          pack: p,
          newId,
        });
        if (next.type === "modpack" && r && typeof r === "object") {
          const item = validate({
            id: newId,
            name: r.name,
            mc: r.mc,
            loader: r.loader,
            build: r.build,
            ram: 0,
            java: "",
            icon: safePackIcon(next.icon),
            cover: safeCoverUrl(next.cover),
          });
          db.packs.push(item);
          db.current = newId;
          save();
        }
        if (typeof r === "string" && r) next.message = r;
        next.status = "done";
      } catch (err) {
        next.status = "error";
        next.error = cancelled
          ? "Загрузка отменена"
          : err instanceof Error
            ? err.message
            : "Ошибка загрузки";
      }
      emitQueue();
      if (cancelled) break;
    }
  } finally {
    queueRunning = false;
    progress({ text: "" });
  }
}

function showTrayMenu() {
  if (!trayWin || trayWin.isDestroyed()) return;
  const sortedPacks = [...db.packs]
    .sort((a, b) => {
      if (a.id === db.current) return -1;
      if (b.id === db.current) return 1;
      if (!!a.favorite !== !!b.favorite) return a.favorite ? -1 : 1;
      return (b.lastPlayed || "").localeCompare(a.lastPlayed || "");
    })
    .slice(0, 8);
  const hasUser = db.users.some((u) => u.id === db.active);
  const status = playing ? "playing" : busy || queueRunning ? "busy" : "ready";
  trayWin.webContents.send("tray-sync", {
    status,
    canPlay: !!(sortedPacks.length && hasUser && !busy && !playing),
    packs: sortedPacks.map((p) => ({
      id: p.id,
      name: p.name,
      mc: p.mc,
      loader: p.loader,
      icon: p.icon,
      current: p.id === db.current,
    })),
  });
  const pt = screen.getCursorScreenPoint();
  const wa = screen.getDisplayNearestPoint(pt).workArea;
  const w = 280;
  const baseH = status === "busy" ? 268 : 226;
  const h = Math.min(
    376,
    wa.height - 24,
    baseH + (sortedPacks.length ? Math.min(sortedPacks.length, 3) * 38 + 20 : 0),
  );
  const x = Math.min(Math.max(wa.x + 8, pt.x - w + 16), wa.x + wa.width - w - 8);
  const y = Math.min(Math.max(wa.y + 8, pt.y - h - 8), wa.y + wa.height - h - 8);
  trayWin.setBounds({ x, y, width: w, height: h });
  trayWin.show();
  trayWin.focus();
}

function createTray() {
  if (process.env.SHD_TEST_NO_TRAY === "1") return;
  const iconPath = join(__dirname, "../dist/tray.png");
  if (!fs.existsSync(iconPath)) return;
  tray = new Tray(nativeImage.createFromPath(iconPath));
  tray.setToolTip("ShdwnCraft");
  tray.on("click", () => {
    if (!win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
  tray.on("right-click", () => showTrayMenu());

  trayWin = new BrowserWindow({
    width: 280,
    height: 300,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: true,
    show: false,
    backgroundColor: "#00000000",
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      preload: join(__dirname, "preload.cjs"),
    },
  });
  trayWin.setMenu(null);
  trayWin.on("blur", () => {
    if (trayWin && !trayWin.isDestroyed()) trayWin.hide();
  });
  void trayWin.loadFile(entry, { hash: "tray" });
}

async function execute(cmd: string, a: any): Promise<any> {
  if (cmd === "openUrl") {
    const u = new URL(String(a || ""));
    ensure(
      u.protocol === "https:" &&
        [
          "modrinth.com",
          "www.curseforge.com",
          "curseforge.com",
          "github.com",
        ].includes(u.hostname),
      "Недопустимый адрес ссылки",
    );
    await shell.openExternal(u.toString());
    return;
  }
  if (cmd === "state") return snapshot();
  if (cmd === "featuredModpacks") {
    if (featuredCache && Date.now() - featuredCache.at < 600_000) {
      return featuredCache.items;
    }
    const items = await worker("featuredModpacks", {});
    featuredCache = { at: Date.now(), items };
    return items;
  }
  if (cmd === "updateStatus") {
    const channel = setupUpdaterFeed();
    if (!channel && updateState.status === "not-configured") {
      return {
        status: "not-configured",
        message: "Канал GitHub Releases не настроен.",
      };
    }
    return updateState;
  }
  if (cmd === "updateCheck") return checkUpdatesStatus();
  if (cmd === "updateDownload") return downloadUpdateCmd();
  if (cmd === "updateInstall") return installUpdateCmd();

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
    syncDiscordPresence();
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
    syncDiscordPresence();
    return "Локальные параметры подключений сброшены";
  }

  if (cmd === "enqueue") {
    ensure(
      ["mr", "cf"].includes(a?.source) &&
        ["mod", "modpack", "resourcepack", "shader"].includes(a?.type),
    );
    const targetPack = a.type === "modpack" ? undefined : pack(a.packId);
    if (a.type === "mod") {
      ensure(
        targetPack && targetPack.loader !== "vanilla",
        "Для модов выберите сборку с загрузчиком.",
      );
    }
    if (
      !(await confirm(
        "Установить «" + String(a.name || a.key).slice(0, 60) + "»?",
        "Моды могут выполнять код на компьютере; устанавливайте только из доверенных источников.",
      ))
    )
      return;
    downloadQueue.push({
      id: randomUUID(),
      name: String(a.name || a.key).slice(0, 60),
      type: a.type,
      source: a.source,
      key: String(a.key),
      packId: targetPack?.id,
      cover: a.type === "modpack" ? safeCoverUrl(a.cover) : undefined,
      icon: a.type === "modpack" ? safePackIcon(a.icon) : undefined,
      status: "pending",
    });
    emitQueue();
    void processQueue();
    return "Добавлено в очередь загрузки";
  }

  if (cmd === "retryQueue") {
    const failed = downloadQueue.find((x) => x.id === a && x.status === "error");
    ensure(failed, "Задание не найдено");
    failed.status = "pending";
    failed.error = undefined;
    emitQueue();
    void processQueue();
    return "Повторная попытка запущена";
  }

  if (cmd === "removeQueueItem") {
    const item = downloadQueue.find((x) => x.id === a);
    if (!item) return;
    if (item.status === "running") {
      cancelled = true;
      killActiveChild();
      return "Загрузка отменена";
    }
    downloadQueue = downloadQueue.filter((x) => x.id !== a);
    emitQueue();
    return "Убрано из очереди";
  }

  if (cmd === "clearQueue") {
    downloadQueue = downloadQueue.filter((x) => x.status === "running");
    emitQueue();
    return "Список загрузок очищен";
  }

  if (cmd === "dropFiles") {
    const p = pack();
    const dirName = String(a?.dir || "");
    const rawPaths: string[] = Array.isArray(a?.paths) ? a.paths : [];
    ensure(types.includes(dirName) && rawPaths.length > 0 && rawPaths.length <= 50);
    ensure(
      dirName !== "mods" || p.loader !== "vanilla",
      "Для модов требуется загрузчик",
    );
    const ext = dirName === "mods" ? ".jar" : ".zip";
    const dir = join(folder(p), dirName);
    fs.mkdirSync(dir, { recursive: true });
    const seen = new Set<string>();
    const validPaths: string[] = [];
    for (const raw of rawPaths) {
      if (typeof raw !== "string" || !raw) continue;
      const name = basename(raw);
      ensure(
        name.toLowerCase().endsWith(ext) &&
          fs.existsSync(raw) &&
          fs.lstatSync(raw).isFile(),
        "Поддерживаются только файлы " + ext,
      );
      ensure(
        !seen.has(name.toLowerCase()) &&
          !fs.existsSync(join(dir, name)) &&
          !fs.existsSync(join(dir, name + ".disabled")),
        "Файл уже есть в сборке: " + name,
      );
      seen.add(name.toLowerCase());
      validPaths.push(raw);
    }
    ensure(validPaths.length > 0, "Не выбрано подходящих файлов " + ext);
    if (dirName === "mods") backup(p, "Перед добавлением перетащенных модов");
    const written: string[] = [];
    try {
      for (const source of validPaths) {
        const target = join(dir, basename(source));
        await fs.promises.copyFile(source, target, fs.constants.COPYFILE_EXCL);
        written.push(target);
      }
    } catch (err) {
      for (const dest of written) fs.rmSync(dest, { force: true });
      throw err;
    }
    modMetaCache.delete(p.id);
    return "Добавлено файлов: " + written.length;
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
          ". Выбирайте только совместимые файлы из доверенных источников.",
      ))
    )
      return;
    if (a === "mods") backup(p, "Перед добавлением файла мода");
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
      next: Pack = {
        ...from,
        id: randomUUID(),
        name: from.name.slice(0, 50) + " · копия",
        playTime: 0,
        lastPlayed: undefined,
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

  if (cmd === "deletePack") {
    const p = pack(a);
    if (
      !(await confirm(
        "Удалить сборку «" + p.name + "»?",
        "Папка сборки вместе с мирами и модами будет перемещена в корзину. Резервные копии останутся.",
      ))
    )
      return;
    const dir = folder(p);
    if (fs.existsSync(dir)) {
      await shell.trashItem(dir);
    }
    const marker = join(root, "installs", p.id + ".json");
    if (fs.existsSync(marker)) fs.rmSync(marker, { force: true });
    if (p.cover && /^cover-[a-zA-Z0-9._-]+$/i.test(p.cover)) {
      const cf = join(covers, p.cover);
      if (fs.existsSync(cf)) fs.rmSync(cf, { force: true });
    }
    if (p.icon?.startsWith("file:icon-")) {
      const icf = join(iconsDir, p.icon.slice(5));
      if (fs.existsSync(icf)) fs.rmSync(icf, { force: true });
    }
    fs.rmSync(join(iconsDir, `auto-${p.id}.png`), { force: true });
    modMetaCache.delete(p.id);
    db.packs = db.packs.filter((x) => x.id !== p.id);
    if (db.current === p.id) db.current = db.packs[0]?.id || "";
    save();
    return "Сборка перемещена в корзину";
  }

  if (cmd === "toggleFavoritePack") {
    const p = pack(a);
    p.favorite = !p.favorite;
    save();
    return p.favorite ? "Добавлено в избранное" : "Убрано из избранного";
  }

  if (cmd === "toggleFavoriteProject") {
    const key = String(a || "");
    ensure(/^(mr|cf):[a-zA-Z0-9_-]+$/.test(key));
    const list = db.favoriteProjects || [];
    if (list.includes(key)) {
      db.favoriteProjects = list.filter((x) => x !== key);
    } else {
      db.favoriteProjects = [key, ...list];
    }
    save();
    return db.favoriteProjects;
  }

  if (cmd === "versions") return versions();
  if (cmd === "loaderVersions") return worker("loaderVersions", a || {});

  if (cmd === "theme" || cmd === "saveSettings") {
    if (a.color !== undefined) {
      ensure(/^#[\da-f]{6}$/i.test(a.color));
      db.color = a.color;
    }
    if (a.theme !== undefined) {
      ensure(themes.includes(a.theme as ThemeId));
      db.theme = a.theme;
    }
    if (a.motion !== undefined) db.motion = !!a.motion;
    if (a.lowSpec !== undefined) db.lowSpec = !!a.lowSpec;
    if (typeof a.bgOpacity === "number" && Number.isFinite(a.bgOpacity)) {
      db.bgOpacity = Math.max(0.08, Math.min(0.7, a.bgOpacity));
    }
    if (
      typeof a.backupLimit === "number" &&
      Number.isInteger(a.backupLimit) &&
      a.backupLimit >= 0 &&
      a.backupLimit <= 100
    ) {
      db.backupLimit = a.backupLimit;
    }
    if (a.closeAction === "tray" || a.closeAction === "quit") {
      db.closeAction = a.closeAction;
    }
    if (
      a.launchAction === "tray" ||
      a.launchAction === "keep" ||
      a.launchAction === "quit"
    ) {
      db.launchAction = a.launchAction;
    }
    if (
      typeof a.defaultRam === "number" &&
      Number.isInteger(a.defaultRam) &&
      (a.defaultRam === 0 || (a.defaultRam >= 1024 && a.defaultRam < mb))
    ) {
      db.defaultRam = a.defaultRam;
    }
    if (typeof a.defaultJava === "string") {
      ensure(
        !a.defaultJava ||
          (basename(a.defaultJava).toLowerCase() === "java.exe" &&
            fs.statSync(a.defaultJava).isFile()),
        "Укажите файл java.exe",
      );
      db.defaultJava = a.defaultJava;
    }
    if (a.discordRpc !== undefined) {
      db.discordRpc = !!a.discordRpc;
      syncDiscordPresence();
      if (process.env.SHD_TEST_NO_TRAY !== "1") {
        setTimeout(() => void refreshAllSkins(false), 600);
      }
    }
    if (a.adaptiveGlow !== undefined) db.adaptiveGlow = !!a.adaptiveGlow;
    if (a.density === "default" || a.density === "compact") {
      db.density = a.density;
    }
    if (a.fontStyle === "sans" || a.fontStyle === "gaming") {
      db.fontStyle = a.fontStyle;
    }
    save();
    return "Сохранено";
  }

  if (cmd === "pickBackground") {
    const r = await dialog.showOpenDialog(win, {
      properties: ["openFile"],
      filters: [
        { name: "Изображения", extensions: ["png", "jpg", "jpeg", "webp"] },
      ],
    });
    if (r.canceled) return;
    const src = r.filePaths[0];
    const stat = fs.statSync(src);
    ensure(
      stat.isFile() && stat.size <= 10 * 1024 * 1024,
      "Выберите изображение до 10 МБ",
    );
    const ext = extname(src).toLowerCase();
    ensure([".png", ".jpg", ".jpeg", ".webp"].includes(ext));
    fs.mkdirSync(backgrounds, { recursive: true });
    const name = "bg-" + randomUUID().slice(0, 8) + ext;
    fs.copyFileSync(src, join(backgrounds, name));
    if (db.background) {
      const old = join(backgrounds, db.background);
      if (fs.existsSync(old)) fs.rmSync(old, { force: true });
    }
    db.background = name;
    save();
    return "Фон обновлён";
  }

  if (cmd === "clearBackground") {
    if (db.background) {
      const old = join(backgrounds, db.background);
      if (fs.existsSync(old)) fs.rmSync(old, { force: true });
    }
    db.background = "";
    save();
    return "Фон сброшен";
  }

  if (cmd === "pickPackIcon") {
    const r = await dialog.showOpenDialog(win, {
      properties: ["openFile"],
      filters: [
        { name: "Изображения", extensions: ["png", "jpg", "jpeg", "webp"] },
      ],
    });
    if (r.canceled) return "";
    const src = r.filePaths[0];
    const stat = fs.statSync(src);
    ensure(
      stat.isFile() && stat.size <= 5 * 1024 * 1024,
      "Выберите изображение до 5 МБ",
    );
    const ext = extname(src).toLowerCase();
    ensure([".png", ".jpg", ".jpeg", ".webp"].includes(ext));
    fs.mkdirSync(iconsDir, { recursive: true });
    const name = `icon-${randomUUID().slice(0, 10)}${ext}`;
    fs.copyFileSync(src, join(iconsDir, name));
    return `file:${name}`;
  }

  if (cmd === "pickPackCover") {
    const p = pack(a);
    const r = await dialog.showOpenDialog(win, {
      properties: ["openFile"],
      filters: [
        { name: "Изображения", extensions: ["png", "jpg", "jpeg", "webp"] },
      ],
    });
    if (r.canceled) return;
    const src = r.filePaths[0];
    const stat = fs.statSync(src);
    ensure(
      stat.isFile() && stat.size <= 15 * 1024 * 1024,
      "Выберите изображение до 15 МБ",
    );
    const ext = extname(src).toLowerCase();
    ensure([".png", ".jpg", ".jpeg", ".webp"].includes(ext));
    fs.mkdirSync(covers, { recursive: true });
    const name = `cover-${p.id.slice(0, 8)}-${randomUUID().slice(0, 6)}${ext}`;
    fs.copyFileSync(src, join(covers, name));
    if (p.cover && /^cover-[a-zA-Z0-9._-]+$/i.test(p.cover)) {
      const old = join(covers, p.cover);
      if (fs.existsSync(old)) fs.rmSync(old, { force: true });
    }
    p.cover = name;
    save();
    return "Обложка сборки обновлена";
  }

  if (cmd === "clearPackCover") {
    const p = pack(a);
    if (p.cover && /^cover-[a-zA-Z0-9._-]+$/i.test(p.cover)) {
      const old = join(covers, p.cover);
      if (fs.existsSync(old)) fs.rmSync(old, { force: true });
    }
    p.cover = "";
    save();
    return "Обложка сброшена";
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
    const old = a.id ? pack(a.id) : null;
    ensure(!old || old.id === a.id);
    const p = validate({
      id: old?.id || randomUUID(),
      name: String(a.name || "").trim(),
      mc: String(a.mc || ""),
      loader: String(a.loader || "vanilla"),
      build: String(a.build || "").trim(),
      icon: safePackIcon(a.icon || old?.icon || "auto"),
      ram: Number(a.ram || 0),
      java: String(a.java || ""),
      favorite: old?.favorite ?? false,
      lastPlayed: old?.lastPlayed,
      playTime: old?.playTime ?? 0,
      jvmArgs: String(a.jvmArgs || "").trim(),
      windowWidth: Number(a.windowWidth || 0),
      windowHeight: Number(a.windowHeight || 0),
      cover: old?.cover || safeCoverUrl(a.cover),
      accountId:
        typeof a.accountId === "string" &&
        db.users.some((u) => u.id === a.accountId)
          ? a.accountId
          : "",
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
      backup(old, "Перед сменой версии игры");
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
    if (process.env.SHD_TEST_NO_TRAY !== "1") {
      void refreshUserSkin(user, true).then((changed) => {
        if (changed && win && !win.isDestroyed()) {
          win.webContents.send("skins-updated");
        }
      });
    }
    return "Выбран профиль " + user.name;
  }

  if (cmd === "refreshSkins") {
    await refreshAllSkins(true);
    return "Скины профилей обновлены";
  }

  if (cmd === "defaultSteve") {
    await ensureDefaultSteveCached(false);
    return defaultSteveUrls().defaultSteveUrl || "";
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
      const oldUser = db.users.find((x) => x.id === a);
      db.users = db.users.filter((x) => x.id !== a);
      delete db.vault[a];
      if (oldUser) {
        const key = skinCacheKey(oldUser);
        fs.rmSync(join(skinsDir, `${key}.png`), { force: true });
        fs.rmSync(join(skinsDir, `${key}-head.png`), { force: true });
      }
      for (const pk of db.packs) {
        if (pk.accountId === a) pk.accountId = "";
      }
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

  if (cmd === "storageInfo") {
    const gameBytes = dirSize(join(root, "game"));
    const backupsBytes = dirSize(join(root, "backups"));
    const packs = db.packs.map((x) => ({
      id: x.id,
      name: x.name,
      bytes: dirSize(folder(x)),
    }));
    let tempBytes = 0;
    for (const parent of [instances, join(root, "backups")]) {
      if (!fs.existsSync(parent)) continue;
      for (const e of fs.readdirSync(parent, { withFileTypes: true })) {
        if (
          e.name.startsWith(".rollback-") ||
          e.name.endsWith(".partial") ||
          e.name.endsWith(".tmp")
        ) {
          tempBytes += e.isDirectory()
            ? dirSize(join(parent, e.name))
            : fs.statSync(join(parent, e.name)).size;
        }
      }
    }
    return { gameBytes, backupsBytes, tempBytes, packs };
  }

  if (cmd === "cleanCache") {
    let freedBytes = 0;
    for (const parent of [instances, join(root, "backups"), root]) {
      if (!fs.existsSync(parent)) continue;
      for (const e of fs.readdirSync(parent, { withFileTypes: true })) {
        const full = join(parent, e.name);
        if (
          e.name.startsWith(".rollback-") ||
          e.name.endsWith(".partial") ||
          e.name.endsWith(".tmp") ||
          (parent === root && e.name === "versions.json")
        ) {
          const sz = e.isDirectory() ? dirSize(full) : fs.statSync(full).size;
          fs.rmSync(full, { recursive: true, force: true });
          freedBytes += sz;
        }
      }
    }
    return { freedBytes };
  }

  if (cmd === "inspectImport") {
    const r = await dialog.showOpenDialog(win, {
      properties: ["openFile"],
      filters: [{ name: "Сборка", extensions: ["mrpack", "zip", "shdwn"] }],
    });
    if (r.canceled) return null;
    const path = r.filePaths[0];
    const info = await worker("inspectArchive", { path });
    return { path, ...info };
  }

  if (cmd === "confirmImport") {
    ensure(a?.path && typeof a.path === "string" && fs.existsSync(a.path));
    const newId = randomUUID();
    const r = await worker("import", { path: a.path, newId });
    const item = validate({
      id: newId,
      name: r.name,
      mc: r.mc,
      loader: r.loader,
      build: r.build,
      ram: 0,
      java: "",
      icon: "auto",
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

  if (
    cmd === "search" ||
    cmd === "install" ||
    cmd === "import" ||
    cmd === "projectInfo"
  ) {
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
      if (a.type !== "modpack" && cmd !== "search")
        ensure(p, "Сначала создайте сборку или выберите раздел «Сборки»");
    }
    if (cmd === "install" || cmd === "import") {
      if (
        !(await confirm(
          "Установить содержимое?",
          "Моды могут выполнять код на компьютере. Устанавливайте только из доверенных источников.",
        ))
      )
        return;
      if (cmd === "install" && a.type === "mod")
        backup(pack(), "Перед установкой мода");
    }
    const r = await worker(cmd, {
      source: a?.source,
      key: a?.key,
      query: a?.query,
      type: a?.type,
      page: a?.page,
      category: a?.category,
      sort: a?.sort,
      pack: p,
      newId,
      path,
    });
    if (cmd === "search" || cmd === "projectInfo" || typeof r === "string")
      return r;
    const item = validate({
      id: newId,
      name: r.name,
      mc: r.mc,
      loader: r.loader,
      build: r.build,
      ram: 0,
      java: "",
      icon: "auto",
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

  const buildDiagnosticsText = () => {
    const lines = [
      `ShdwnCraft Diagnostics Report (${app.getVersion()})`,
      `OS: ${process.platform} ${process.arch} ${osRelease()}`,
      `RAM MB: ${mb}`,
      `Time: ${new Date().toISOString()}`,
    ];
    if (lastCrash) {
      lines.push(
        `Pack: ${lastCrash.pack.name} (${lastCrash.pack.mc} / ${lastCrash.pack.loader} ${lastCrash.pack.build})`,
        `Diagnosis: ${lastCrash.report.title}`,
        `Explanation: ${lastCrash.report.explanation}`,
        `Conflicts: ${lastCrash.report.conflicts.join(", ") || "none"}`,
        "--- LOG TAIL ---",
        lastCrash.report.rawTail,
      );
    } else {
      const p = db.packs.find((x) => x.id === db.current);
      if (p) {
        lines.push(`Pack: ${p.name} (${p.mc} / ${p.loader})`);
        const logFile = join(folder(p), "logs", "latest.log");
        if (fs.existsSync(logFile)) {
          lines.push(
            "--- LATEST.LOG TAIL ---",
            fs.readFileSync(logFile, "utf8").slice(-16384),
          );
        }
      }
    }
    const secrets = db.users.map((u) => u.name);
    return sanitizeReport(lines.join("\n"), secrets);
  };

  if (cmd === "exportDiagnostics") {
    const r = await dialog.showSaveDialog(win, {
      defaultPath: "ShdwnCraft-diagnostics.txt",
      filters: [{ name: "Текст", extensions: ["txt"] }],
    });
    if (!r.filePath) return;
    fs.writeFileSync(r.filePath, buildDiagnosticsText(), "utf8");
    return "Очищенный отчёт сохранён";
  }

  if (cmd === "copyCrashReport") {
    await clipboard.writeText(buildDiagnosticsText());
    return "Чистый отчёт скопирован в буфер обмена";
  }

  if (cmd === "screenshots") {
    return listScreenshots(typeof a?.packId === "string" ? a.packId : "");
  }

  if (cmd === "copyScreenshot") {
    const full = resolveShotPath(String(a?.packId || ""), String(a?.file || ""));
    ensure(fs.existsSync(full), "Скриншот не найден");
    const png = nativeImage.createFromPath(full).toPNG();
    await clipboard.write([
      new ClipboardItem({
        "image/png": new Blob([new Uint8Array(png)], { type: "image/png" }),
      }),
    ]);
    return "Скриншот скопирован в буфер";
  }

  if (cmd === "revealScreenshot") {
    const full = resolveShotPath(String(a?.packId || ""), String(a?.file || ""));
    ensure(fs.existsSync(full), "Скриншот не найден");
    shell.showItemInFolder(full);
    return;
  }

  if (cmd === "deleteScreenshot") {
    const full = resolveShotPath(String(a?.packId || ""), String(a?.file || ""));
    ensure(fs.existsSync(full), "Скриншот не найден");
    if (
      !(await confirm(
        "Удалить скриншот?",
        `Файл ${String(a?.file || "")} будет перемещён в корзину.`,
      ))
    )
      return;
    await shell.trashItem(full);
    return "Скриншот перемещён в корзину";
  }

  if (cmd === "consoleBuffer") return consoleLines;

  if (cmd === "clearConsole") {
    consoleLines = [];
    return "Консоль очищена";
  }

  const p = pack(),
    base = folder(p);

  switch (cmd) {
    case "files":
      return files(p, a);
    case "worlds":
      return listWorlds(p);
    case "openWorld": {
      const name = String(a || "");
      ensure(
        name && !name.includes("/") && !name.includes("\\") && !name.includes(".."),
      );
      const dir = join(base, "saves", name);
      ensure(fs.existsSync(dir), "Мир не найден");
      const e = await shell.openPath(dir);
      ensure(!e, e);
      return;
    }
    case "deleteWorld": {
      const name = String(a || "");
      ensure(
        name && !name.includes("/") && !name.includes("\\") && !name.includes(".."),
      );
      const dir = join(base, "saves", name);
      ensure(fs.existsSync(dir), "Мир не найден");
      if (
        !(await confirm(
          "Удалить мир «" + name + "»?",
          "Перед удалением будет создана резервная копия, а папка мира отправится в корзину.",
        ))
      )
        return;
      backup(p, "Перед удалением мира " + name);
      await shell.trashItem(dir);
      return "Мир перемещён в корзину";
    }
    case "open": {
      ensure(["", "backups", "logs", "saves", ...types].includes(a));
      const dir = a === "backups" ? join(root, a, p.id) : join(base, a);
      fs.mkdirSync(dir, { recursive: true });
      const e = await shell.openPath(dir);
      ensure(!e, e);
      return;
    }
    case "optimizationPreset":
      return worker("optimizationPreset", { pack: p });
    case "installOptimization": {
      const keys: string[] = Array.isArray(a) ? a : [];
      ensure(keys.length > 0, "Выберите хотя бы один мод");
      if (
        !(await confirm(
          "Установить моды оптимизации?",
          `Будет установлено модов: ${keys.length}. Перед этим сохраним копию миров.`,
        ))
      )
        return;
      backup(p, "Перед установкой оптимизации");
      let ok = 0;
      for (const key of keys) {
        await worker("install", {
          source: "mr",
          key,
          type: "mod",
          pack: p,
          newId: randomUUID(),
        });
        ok++;
      }
      return `Установлено модов оптимизации: ${ok}`;
    }
    case "checkUpdates":
      return worker("checkUpdates", { pack: p });
    case "updateMods": {
      const list = Array.isArray(a) ? a : [];
      ensure(list.length > 0, "Выберите моды для обновления");
      if (
        !(await confirm(
          "Обновить выбранные моды?",
          `Количество: ${list.length}. Предыдущая версия модов сохранится для отката, а миры будут скопированы.`,
        ))
      )
        return;
      backup(p, "Перед обновлением модов");
      return worker("updateMods", { pack: p, items: list });
    }
    case "rollbackMods": {
      if (
        !(await confirm(
          "Откатить последнее обновление модов?",
          "Моды вернутся к состоянию до последнего массового обновления.",
        ))
      )
        return;
      return worker("rollbackMods", { pack: p });
    }
    case "hasModRollback": {
      const bdir = join(root, "backups", p.id);
      if (!fs.existsSync(bdir)) return false;
      return fs
        .readdirSync(bdir, { withFileTypes: true })
        .some((x) => x.isDirectory() && x.name.startsWith("mods-rollback-"));
    }
    case "restoreList":
      return listBackups(p);
    case "backupCleanupPreview": {
      const list = listBackups(p);
      const limit = Math.max(1, db.backupLimit || 0);
      if (!db.backupLimit || list.length <= 1 || list.length <= limit) {
        return { toDelete: [], keepCount: list.length, freedBytes: 0 };
      }
      const toDelete = list.slice(limit);
      const freedBytes = toDelete.reduce((s, x) => s + x.sizeBytes, 0);
      return { toDelete, keepCount: limit, freedBytes };
    }
    case "backupCleanupApply": {
      const list = listBackups(p);
      const limit = Math.max(1, db.backupLimit || 0);
      if (!db.backupLimit || list.length <= 1 || list.length <= limit)
        return "Удаление не требуется (сохранена защита единственной копии)";
      const toDelete = list.slice(limit);
      if (
        !(await confirm(
          "Очистить устаревшие копии миров?",
          `Будет удалено копий: ${toDelete.length}. Самые свежие (${limit}) останутся.`,
        ))
      )
        return;
      for (const item of toDelete) {
        fs.rmSync(join(root, "backups", p.id, item.id), {
          recursive: true,
          force: true,
        });
      }
      return `Удалено старых копий: ${toDelete.length}`;
    }
    case "deleteBackup": {
      const list = listBackups(p);
      ensure(list.some((x) => x.id === a), "Копия не найдена");
      ensure(
        list.length > 1,
        "Нельзя удалить единственную копию миров этой сборки.",
      );
      if (
        !(await confirm(
          "Удалить снимок миров?",
          `Снимок ${a} будет удалён без возможности восстановления.`,
        ))
      )
        return;
      fs.rmSync(join(root, "backups", p.id, a), {
        recursive: true,
        force: true,
      });
      return "Снимок удалён";
    }
    case "restore": {
      const ids = listBackups(p).map((x) => x.id);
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
      return backup(p, "Создана пользователем")
        ? "Копия миров сохранена"
        : "В этой сборке ещё нет миров";
    case "inspectMods": {
      const modsPath = join(base, "mods");
      const hasJars =
        fs.existsSync(modsPath) &&
        fs
          .readdirSync(modsPath)
          .some((n) => /\.(jar|jar\.disabled)$/i.test(n));
      if (!hasJars) return {};
      const sig = modsDirSignature(p);
      const cached = modMetaCache.get(p.id);
      if (cached && cached.sig === sig) return cached.files;
      const res = await worker("inspectMods", { pack: p });
      const fileMap =
        res && typeof res === "object" && res.files && typeof res.files === "object"
          ? res.files
          : {};
      modMetaCache.set(p.id, { sig, files: fileMap });
      return fileMap;
    }
    case "export": {
      const mode = a?.mode === "full" ? "full" : "light";
      const safeName = p.name.replace(/[\\/:*?"<>|]/g, "_") || "ShdwnCraft";
      const ext = mode === "full" ? "zip" : "shdwn";
      const r = await dialog.showSaveDialog(win, {
        defaultPath: `${safeName}${mode === "full" ? "-full" : ""}.${ext}`,
        filters: [
          {
            name: mode === "full" ? "Полный архив сборки" : "Лёгкий манифест ShdwnCraft",
            extensions: [ext],
          },
        ],
      });
      if (r.filePath) {
        return worker("export", { pack: p, path: r.filePath, mode });
      }
      return;
    }
    case "toggle":
    case "trash": {
      ensure(files(p, a.dir).includes(a.name));
      const f = join(base, a.dir, a.name);
      if (cmd === "trash" && !(await confirm("Переместить в корзину?", a.name)))
        return;
      if (a.dir === "mods")
        backup(
          p,
          cmd === "trash" ? "Перед удалением мода" : "Перед переключением мода",
        );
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
      backup(p, "Перед проверкой файлов");
      return worker(cmd, { pack: p });
    case "play": {
      const user =
        (p.accountId && db.users.find((u) => u.id === p.accountId)) ||
        db.users.find((u) => u.id === db.active);
      ensure(user, "Выберите аккаунт");
      pushConsole(`=== Запуск «${p.name}» (${p.mc} · ${p.loader}) · ${user.name} ===`);
      const refresh =
        user.kind === "Локальный"
          ? ""
          : safeStorage.decryptString(Buffer.from(db.vault[user.id], "base64"));
      const startedAt = new Date().toISOString();
      const t0 = Date.now();
      let exitCode = 0;
      let summary = "Успешный выход";
      const effPack = {
        ...p,
        java: p.java || db.defaultJava || "",
      };
      const effRam = p.ram || db.defaultRam || ram(p);
      try {
        const res = await worker(
          cmd,
          {
            pack: effPack,
            user,
            refresh,
            ram: effRam,
            detach: db.launchAction === "quit",
          },
          user.id,
        );
        return res;
      } catch (err) {
        exitCode = err instanceof CrashError ? 1 : -1;
        summary = err instanceof Error ? err.message : "Сбой";
        throw err;
      } finally {
        const durationSec = Math.max(0, Math.round((Date.now() - t0) / 1000));
        p.lastPlayed = startedAt;
        p.playTime = (p.playTime || 0) + durationSec;
        db.history = [
          {
            id: randomUUID(),
            packId: p.id,
            packName: p.name,
            mc: p.mc,
            loader: p.loader,
            user: user.name,
            startedAt,
            durationSec,
            exitCode,
            summary,
          },
          ...(db.history || []),
        ].slice(0, 50);
        save();
      }
    }
    default:
      throw Error("Неизвестная операция");
  }
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (!win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
  app.on("before-quit", () => {
    isQuitting = true;
    cancelled = true;
    if (!playing) killActiveChild();
    discord.dispose();
    tray?.destroy();
    tray = null;
  });
  app
    .whenReady()
    .then(() => {
      fs.mkdirSync(instances, { recursive: true });
      fs.mkdirSync(backgrounds, { recursive: true });
      fs.mkdirSync(covers, { recursive: true });
      fs.mkdirSync(iconsDir, { recursive: true });
      fs.mkdirSync(skinsDir, { recursive: true });

      protocol.handle("shd-local", async (request) => {
        try {
          const u = new URL(request.url);
          if (
            u.host === "bg" ||
            u.host === "cover" ||
            u.host === "icon" ||
            u.host === "skin"
          ) {
            const name = decodeURIComponent(u.pathname.replace(/^\/+/, ""));
            if (!/^[a-zA-Z0-9._-]{1,80}$/.test(name) || name.includes("..")) {
              return new Response("Forbidden", { status: 403 });
            }
            const dir =
              u.host === "bg"
                ? backgrounds
                : u.host === "cover"
                  ? covers
                  : u.host === "icon"
                    ? iconsDir
                    : skinsDir;
            const target = join(dir, name);
            if (!fs.existsSync(target)) {
              return new Response("Not found", { status: 404 });
            }
            const r = await net.fetch(pathToFileURL(target).toString());
            const headers = new Headers(r.headers);
            headers.set("Access-Control-Allow-Origin", "*");
            if (u.host === "skin") headers.set("Content-Type", "image/png");
            return new Response(r.body, {
              status: r.status,
              headers,
            });
          }
          if (u.host === "shot") {
            const parts = u.pathname.replace(/^\/+/, "").split("/");
            if (parts.length !== 2) {
              return new Response("Not found", { status: 404 });
            }
            const packId = decodeURIComponent(parts[0]);
            const file = decodeURIComponent(parts[1]);
            const target = resolveShotPath(packId, file);
            if (!fs.existsSync(target) || fs.lstatSync(target).isSymbolicLink()) {
              return new Response("Not found", { status: 404 });
            }
            return net.fetch(pathToFileURL(target).toString());
          }
          return new Response("Not found", { status: 404 });
        } catch {
          return new Response("Bad request", { status: 400 });
        }
      });

      if (fs.existsSync(connections))
        config = JSON.parse(fs.readFileSync(connections, "utf8"));

      autoUpdater.on("download-progress", (info) => {
        progress({
          text: `Загрузка обновления · ${Math.round(info.percent)}%`,
          stage: "update",
          current: info.transferred,
          total: info.total,
          percent: Math.round(info.percent * 10) / 10,
          speed: info.bytesPerSecond,
        });
      });

      autoUpdater.on("error", () => {
        progress({ text: "Не удалось проверить или установить обновление" });
      });

      const loaded = fs.existsSync(data)
        ? JSON.parse(fs.readFileSync(data, "utf8"))
        : { ...defaults, vault: {} };
      const normalized = normalizeState(loaded);
      db = {
        ...normalized,
        vault:
          loaded && typeof loaded.vault === "object" && loaded.vault
            ? loaded.vault
            : {},
      };
      syncDiscordPresence();
      if (process.env.SHD_TEST_NO_TRAY !== "1") {
        setTimeout(() => void refreshAllSkins(false), 600);
      }

      session.defaultSession.setPermissionRequestHandler((_w, _p, cb) =>
        cb(false),
      );
      win = new BrowserWindow({
        width: 1280,
        height: 820,
        minWidth: 920,
        minHeight: 600,
        frame: false,
        backgroundColor: "#090b12",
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
      win.on("maximize", () =>
        win.webContents.send("win-state", { maximized: true }),
      );
      win.on("unmaximize", () =>
        win.webContents.send("win-state", { maximized: false }),
      );
      win.on("close", (e) => {
        if (isQuitting) return;
        if (
          busy ||
          queueRunning ||
          (process.env.SHD_TEST_NO_TRAY !== "1" && db.closeAction !== "quit")
        ) {
          e.preventDefault();
          win.hide();
        }
      });

      createTray();

      ipcMain.handle("shd-win", (e, action) => {
        if (
          e.senderFrame !== win.webContents.mainFrame ||
          !e.senderFrame.url.startsWith(pathToFileURL(entry).href)
        ) {
          return false;
        }
        if (action === "minimize") win.minimize();
        else if (action === "maximize") {
          if (win.isMaximized()) win.unmaximize();
          else win.maximize();
        } else if (action === "close") {
          if (
            process.env.SHD_TEST_NO_TRAY !== "1" &&
            (busy || queueRunning || db.closeAction !== "quit")
          ) {
            win.hide();
          } else {
            isQuitting = true;
            win.close();
          }
        } else if (action === "isMaximized") {
          return win.isMaximized();
        }
        return true;
      });

      ipcMain.handle("shd-tray-action", async (e, action) => {
        if (!trayWin || e.senderFrame !== trayWin.webContents.mainFrame) {
          return;
        }
        trayWin.hide();
        const actStr = String(action || "");
        if (actStr === "open") {
          if (win.isMinimized()) win.restore();
          win.show();
          win.focus();
        } else if (actStr === "quit") {
          isQuitting = true;
          cancelled = true;
          if (!playing) killActiveChild();
          app.quit();
        } else if (actStr === "cancel") {
          cancelled = true;
          downloadQueue = downloadQueue.filter((x) => x.status === "running");
          emitQueue();
          killActiveChild();
        } else if (actStr.startsWith("nav:")) {
          const page = actStr.slice(4);
          if (win.isMinimized()) win.restore();
          win.show();
          win.focus();
          if (["House", "Boxes", "Compass", "Shirt", "Camera", "Users", "Settings"].includes(page)) {
            win.webContents.send("navigate", page);
          }
        } else if (actStr === "quickPlay" || actStr.startsWith("play:")) {
          if (busy || playing) return;
          const targetId = actStr.startsWith("play:") ? actStr.slice(5) : "";
          const recent =
            (targetId && db.packs.find((x) => x.id === targetId)) ||
            db.packs.find((x) => x.id === db.current) ||
            [...db.packs].sort((a, b) =>
              (b.lastPlayed || "").localeCompare(a.lastPlayed || ""),
            )[0];
          if (!recent) return;
          db.current = recent.id;
          save();
          busy = true;
          try {
            await execute("play", undefined);
          } catch {
            if (!win.isDestroyed()) {
              win.show();
              win.focus();
            }
          } finally {
            busy = false;
          }
        }
      });

      ipcMain.handle("shd-cancel", async (e) => {
        if (
          e.senderFrame !== win.webContents.mainFrame ||
          !e.senderFrame.url.startsWith(pathToFileURL(entry).href)
        ) {
          return { error: "Недопустимый источник" };
        }
        cancelled = true;
        downloadQueue = downloadQueue.filter((x) => x.status === "running");
        emitQueue();
        const hadChild = !!activeChild;
        killActiveChild();
        if (!hadChild) progress({ text: "" });
        return { value: "Загрузка отменена" };
      });

      ipcMain.handle("shd", async (e, cmd, a) => {
        if (
          e.senderFrame !== win.webContents.mainFrame ||
          !e.senderFrame.url.startsWith(pathToFileURL(entry).href)
        ) {
          return { error: "Недопустимый источник" };
        }
        const allowDuringBusy = [
          "defaultSteve",
          "removeQueueItem",
          "clearQueue",
          "retryQueue",
          "consoleBuffer",
          "clearConsole",
        ].includes(cmd);
        const allowDuringQueue = [
          "state",
          "defaultSteve",
          "inspectMods",
          "enqueue",
          "retryQueue",
          "clearQueue",
          "removeQueueItem",
          "toggleFavoriteProject",
          "toggleFavoritePack",
        ].includes(cmd);
        if ((busy && !allowDuringBusy) || (queueRunning && !allowDuringQueue)) {
          return { error: "Дождитесь окончания операции" };
        }
        if (allowDuringBusy || (allowDuringQueue && cmd !== "state")) {
          try {
            return { value: await execute(cmd, a) };
          } catch (err) {
            return {
              error: err instanceof Error ? err.message : "Ошибка операции",
            };
          }
        }
        busy = true;
        try {
          return { value: await execute(cmd, a) };
        } catch (err) {
          if (err instanceof CrashError) {
            return {
              error: err.message,
              crashReport: err.crashReport,
            };
          }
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
  app.on("window-all-closed", () => {
    if (isQuitting || process.env.SHD_TEST_NO_TRAY === "1") app.quit();
  });
}
