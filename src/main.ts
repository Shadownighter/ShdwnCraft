import {
  DEFAULT_INTEGRATIONS,
  environmentFor,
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
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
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
  type MemoryMode,
} from "./settings";
import { analyzeCrash, sanitizeReport, type CrashReport } from "./diagnostics";
import { DiscordPresence } from "./discord";
import {
  extractSkinHeadPng,
  fetchOfficialStevePng,
  fetchSkinPng,
  skinCacheKey,
} from "./skins";
import {
  addWardrobeSkin,
  deleteWardrobeSkin,
  isValidPngBuffer,
  loadWardrobe,
  writeFileAtomic,
} from "./wardrobe";
import { extractWorldSeed } from "./nbt";
import {
  detectExternalLaunchers,
  importExternalInstance,
} from "./launchers";

const execFileAsync = promisify(execFile);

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
  wardrobeDir = join(root, "wardrobe"),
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
  playingPackId = "",
  cancelled = false,
  isQuitting = false,
  activeChild: ChildProcess | null = null;

const mb = Math.floor(totalmem() / 1048576);
const types = ["mods", "resourcepacks", "shaderpacks"];

type DB = State & { vault: Record<string, string> };
let db: DB;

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
let trayGlowColor = "";
let lastProgressText = "";

function configured(key: Slot) {
  return !!(process.env[key] || DEFAULT_INTEGRATIONS[key]);
}

function resolveSlot(key: Slot) {
  return process.env[key] || DEFAULT_INTEGRATIONS[key];
}

function ensure(
  condition: unknown,
  msg = "Некорректный запрос",
): asserts condition {
  if (!condition) throw new Error(msg);
}

function atomic(path: string, content: string) {
  writeFileAtomic(path, content);
}

async function safeTrash(targetPath: string, label: string): Promise<boolean> {
  if (!fs.existsSync(targetPath)) return true;
  try {
    await shell.trashItem(targetPath);
    return true;
  } catch {
    const ok = await confirm(
      "Удалить безвозвратно?",
      `Корзина на этом диске недоступна для «${label}». Удалить напрямую?`,
    );
    if (!ok) return false;
    fs.rmSync(targetPath, { recursive: true, force: true });
    return true;
  }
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
    playingPackId,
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
  const data: ProgressPayload =
    typeof payload === "string" ? { text: payload } : payload;
  lastProgressText = data.text || "";
  if (trayWin && !trayWin.isDestroyed() && trayWin.isVisible()) {
    sendTraySync();
  }
  if (!win || win.isDestroyed()) return;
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
      const hasIcon = fs.existsSync(join(full, "icon.png"));
      return {
        name: x.name,
        sizeBytes: dirSize(full),
        updatedAt: st.mtime.toISOString(),
        iconUrl: hasIcon
          ? `shd-local://worldicon/${encodeURIComponent(p.id)}/${encodeURIComponent(x.name)}`
          : undefined,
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
          playingPackId = packId || "";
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
      playingPackId = "";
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

function sendTraySync() {
  if (!trayWin || trayWin.isDestroyed() || !db) return;
  const sortedPacks = [...db.packs]
    .sort((a, b) => {
      if (a.id === db.current) return -1;
      if (b.id === db.current) return 1;
      if (!!a.favorite !== !!b.favorite) return a.favorite ? -1 : 1;
      return (b.lastPlayed || "").localeCompare(a.lastPlayed || "");
    })
    .slice(0, 3);
  const activeUser = db.users.find((u) => u.id === db.active);
  const status = playing ? "playing" : busy || queueRunning ? "busy" : "ready";
  const statusText =
    status === "playing"
      ? "В игре"
      : status === "busy"
        ? lastProgressText || "Загрузка…"
        : "Готов";
  const updateVersion =
    updateState.status === "available" || updateState.status === "downloaded"
      ? updateState.version || ""
      : "";
  const userInfo = activeUser
    ? {
        name: activeUser.name,
        kind: activeUser.kind,
        headUrl:
          userSkinUrls(activeUser).headUrl || defaultSteveUrls().defaultSteveHeadUrl || "",
      }
    : null;
  const glowColor =
    db.adaptiveGlow !== false && !db.lowSpec && trayGlowColor
      ? trayGlowColor
      : db.color;

  trayWin.webContents.send("tray-sync", {
    theme: db.theme || "night",
    color: db.color,
    glowColor,
    version: app.getVersion(),
    status,
    statusText,
    canPlay: !!(sortedPacks.length && activeUser && !busy && !playing),
    user: userInfo,
    updateVersion,
    packs: sortedPacks.map((p) => ({
      id: p.id,
      name: p.name,
      mc: p.mc,
      loader: p.loader,
      icon: p.icon,
      current: p.id === db.current,
    })),
  });
  return { sortedPacks, status, updateVersion };
}

function showTrayMenu() {
  if (!trayWin || trayWin.isDestroyed()) return;
  const synced = sendTraySync();
  if (!synced) return;
  const { sortedPacks, status, updateVersion } = synced;
  const pt = screen.getCursorScreenPoint();
  const wa = screen.getDisplayNearestPoint(pt).workArea;
  const w = 292;
  const baseH =
    252 + (status === "busy" ? 36 : 0) + (updateVersion ? 44 : 0);
  const h = Math.min(
    440,
    wa.height - 24,
    baseH + (sortedPacks.length ? sortedPacks.length * 38 + 22 : 0),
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

function pngToVistaIco(png: Buffer): Buffer {
  // ICONDIR (6 байт) + ICONDIRENTRY (16 байт) + сырой PNG 256×256
  const hdr = Buffer.alloc(22);
  hdr.writeUInt16LE(0, 0);
  hdr.writeUInt16LE(1, 2);
  hdr.writeUInt16LE(1, 4);
  hdr.writeUInt8(0, 6); // 0 = 256px
  hdr.writeUInt8(0, 7);
  hdr.writeUInt8(0, 8);
  hdr.writeUInt8(0, 9);
  hdr.writeUInt16LE(1, 10);
  hdr.writeUInt16LE(32, 12);
  hdr.writeUInt32LE(png.length, 14);
  hdr.writeUInt32LE(22, 18);
  return Buffer.concat([hdr, png]);
}

function buildShortcutIco(p: Pack): string {
  const destIco = join(iconsDir, `shortcut-${p.id}.ico`);
  const candidates: string[] = [];
  if (p.icon?.startsWith("file:icon-")) {
    candidates.push(join(iconsDir, p.icon.slice(5)));
  }
  const autoIcon = join(iconsDir, `auto-${p.id}.png`);
  if (fs.existsSync(autoIcon)) candidates.push(autoIcon);
  candidates.push(join(__dirname, "../dist/mark.png"));
  for (const cand of candidates) {
    if (!fs.existsSync(cand)) continue;
    try {
      const img = nativeImage.createFromPath(cand);
      if (!img.isEmpty()) {
        const png256 = img.resize({ width: 256, height: 256 }).toPNG();
        writeFileAtomic(destIco, pngToVistaIco(png256));
        return destIco;
      }
    } catch {
      // try next candidate
    }
  }
  const fallbackIco = join(assets, "assets", "mark.ico");
  return fs.existsSync(fallbackIco) ? fallbackIco : "";
}

async function createPackDesktopShortcut(p: Pack): Promise<string> {
  const desktop = app.getPath("desktop");
  const safeFileName = (p.name.replace(/[\\/:*?"<>|]/g, "_").trim() || "ShdwnCraft").slice(0, 50);
  const lnkPath = join(desktop, `${safeFileName}.lnk`);
  const targetExe = process.execPath;
  const icoPath = buildShortcutIco(p);
  const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
  const psScript = `
$u = [System.Text.Encoding]::UTF8
$lnk = $u.GetString([Convert]::FromBase64String('${b64(lnkPath)}'))
$tgt = $u.GetString([Convert]::FromBase64String('${b64(targetExe)}'))
$wrk = $u.GetString([Convert]::FromBase64String('${b64(dirname(targetExe))}'))
$arg = $u.GetString([Convert]::FromBase64String('${b64(`--launch ${p.id}`)}'))
$desc = $u.GetString([Convert]::FromBase64String('${b64(`Запустить ${p.name} через ShdwnCraft`)}'))
$ico = $u.GetString([Convert]::FromBase64String('${b64(icoPath)}'))
$ws = New-Object -ComObject WScript.Shell
$sc = $ws.CreateShortcut($lnk)
$sc.TargetPath = $tgt
$sc.Arguments = $arg
$sc.WorkingDirectory = $wrk
$sc.Description = $desc
if ($ico) { $sc.IconLocation = "$ico,0" }
$sc.Save()
`;
  const encoded = Buffer.from(psScript, "utf16le").toString("base64");
  await execFileAsync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
    { windowsHide: true, timeout: 15000 },
  );
  return lnkPath;
}

function copyPackControlAndServers(fromId: string, toId: string): number {
  const srcPack = pack(fromId);
  const dstPack = pack(toId);
  ensure(srcPack.id !== dstPack.id, "Выберите другую сборку-источник");
  const srcDir = folder(srcPack);
  const dstDir = folder(dstPack);
  fs.mkdirSync(dstDir, { recursive: true });
  let copied = 0;
  for (const name of ["options.txt", "servers.dat"]) {
    const src = join(srcDir, name);
    if (fs.existsSync(src) && fs.lstatSync(src).isFile()) {
      fs.copyFileSync(src, join(dstDir, name));
      copied++;
    }
  }
  return copied;
}

function applySkinPngToActiveUser(pngBuf: Buffer): User {
  const user = db.users.find((u) => u.id === db.active);
  ensure(user, "Сначала выберите или создайте профиль в разделе «Аккаунты»");
  ensure(isValidPngBuffer(pngBuf), "Некорректный PNG-файл скина");
  fs.mkdirSync(skinsDir, { recursive: true });
  const key = skinCacheKey(user);
  const fullPath = join(skinsDir, `${key}.png`);
  const headPath = join(skinsDir, `${key}-head.png`);
  writeFileAtomic(fullPath, pngBuf);
  const headPng = extractSkinHeadPng(pngBuf, nativeImage);
  if (headPng) writeFileAtomic(headPath, headPng);
  return user;
}

function findJavaExecutablesForGpu(): string[] {
  const found = new Set<string>();
  const addPair = (exePath: string) => {
    if (!exePath || !fs.existsSync(exePath)) return;
    found.add(exePath);
    const dir = dirname(exePath);
    const javaw = join(dir, "javaw.exe");
    const java = join(dir, "java.exe");
    if (fs.existsSync(javaw)) found.add(javaw);
    if (fs.existsSync(java)) found.add(java);
  };
  if (db.defaultJava) addPair(db.defaultJava);
  for (const pk of db.packs) {
    if (pk.java) addPair(pk.java);
  }
  const rtRoot = join(root, "game", "runtime");
  if (fs.existsSync(rtRoot)) {
    const stack = [rtRoot];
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
        else if (e.isFile() && /^(java|javaw)\.exe$/i.test(e.name)) {
          found.add(full);
        }
      }
    }
  }
  return [...found];
}

function parseLaunchPackArg(argv: string[]): string {
  const idx = argv.indexOf("--launch");
  if (idx >= 0 && argv[idx + 1] && /^[0-9a-f-]{36}$/i.test(argv[idx + 1])) {
    return argv[idx + 1];
  }
  const eq = argv.find((x) => x.startsWith("--launch="));
  if (eq) {
    const id = eq.slice(9).trim();
    if (/^[0-9a-f-]{36}$/i.test(id)) return id;
  }
  return "";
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

  if (cmd === "detectExternalLaunchers") {
    return detectExternalLaunchers();
  }

  if (cmd === "importExternalLauncher") {
    const srcDir = String(a?.sourceDir || "");
    ensure(srcDir && fs.existsSync(srcDir) && fs.lstatSync(srcDir).isDirectory(), "Папка сборки не найдена");
    const newId = randomUUID();
    const item = validate({
      id: newId,
      name: String(a?.name || basename(srcDir) || "Импорт").trim().slice(0, 60),
      mc: String(a?.mc || "1.21.4"),
      loader: String(a?.loader || "vanilla"),
      build: String(a?.build || ""),
      ram: 0,
      java: "",
      icon: "auto",
    });
    const destDir = join(instances, newId);
    try {
      await importExternalInstance(srcDir, destDir, a?.includeSaves !== false);
    } catch (err) {
      fs.rmSync(destDir, { recursive: true, force: true });
      throw err;
    }
    db.packs.push(item);
    db.current = newId;
    save();
    return `Сборка «${item.name}» перенесена`;
  }

  if (cmd === "setHighPerfGpu") {
    ensure(process.platform === "win32", "Доступно только в Windows");
    const exes = findJavaExecutablesForGpu();
    ensure(
      exes.length > 0,
      "Файлы Java ещё не найдены. Запустите любую сборку один раз или укажите Java вручную.",
    );
    const regPath = "HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences";
    for (const exe of exes) {
      await execFileAsync(
        "reg.exe",
        ["add", regPath, "/v", exe, "/t", "REG_SZ", "/d", "GpuPreference=2;", "/f"],
        { windowsHide: true, timeout: 10000 },
      );
    }
    return `Мощная видеокарта включена (файлов Java: ${exes.length})`;
  }

  if (cmd === "createShortcut") {
    const p = pack(a);
    const lnk = await createPackDesktopShortcut(p);
    return `Ярлык создан на рабочем столе (${basename(lnk)})`;
  }

  if (cmd === "copyPackPrefs") {
    const fromId = String(a?.fromPackId || "");
    const toId = String(a?.toPackId || "");
    const copied = copyPackControlAndServers(fromId, toId);
    ensure(copied > 0, "В выбранной сборке ещё нет сохранённого управления или серверов");
    return `Перенесено файлов настроек: ${copied}`;
  }

  if (cmd === "wardrobeList") {
    const list = loadWardrobe(wardrobeDir);
    return list.map((w) => ({
      ...w,
      url: `shd-local://wardrobe/${encodeURIComponent(w.file)}`,
      headUrl: w.headFile ? `shd-local://wardrobe/${encodeURIComponent(w.headFile)}` : undefined,
    }));
  }

  if (cmd === "wardrobeSaveCurrent") {
    const dataUrl = String(a?.dataUrl || "");
    ensure(dataUrl.startsWith("data:image/png;base64,") && dataUrl.length < 250000, "Некорректный PNG");
    const pngBuf = Buffer.from(dataUrl.split(",")[1], "base64");
    const headPng = extractSkinHeadPng(pngBuf, nativeImage);
    const item = addWardrobeSkin(wardrobeDir, String(a?.name || "Мой скин"), pngBuf, headPng, !!a?.slim, "studio");
    return {
      ...item,
      url: `shd-local://wardrobe/${encodeURIComponent(item.file)}`,
      headUrl: item.headFile ? `shd-local://wardrobe/${encodeURIComponent(item.headFile)}` : undefined,
    };
  }

  if (cmd === "wardrobeAddFile") {
    let paths: string[] = Array.isArray(a?.paths) ? a.paths.filter((x: unknown) => typeof x === "string") : [];
    if (!paths.length) {
      const r = await dialog.showOpenDialog(win, {
        properties: ["openFile", "multiSelections"],
        filters: [{ name: "Скин PNG", extensions: ["png"] }],
      });
      if (r.canceled) return null;
      paths = r.filePaths;
    }
    let added = 0;
    for (const filePath of paths) {
      if (!fs.existsSync(filePath) || !fs.lstatSync(filePath).isFile()) continue;
      const buf = fs.readFileSync(filePath);
      const img = nativeImage.createFromBuffer(buf);
      const sz = img.getSize();
      ensure(sz.width === 64 && (sz.height === 64 || sz.height === 32), `Файл ${basename(filePath)} должен быть 64×64 или 64×32 PNG`);
      const headPng = extractSkinHeadPng(buf, nativeImage);
      addWardrobeSkin(wardrobeDir, basename(filePath, ".png"), buf, headPng, false, "file");
      added++;
    }
    ensure(added > 0, "Не выбрано корректных PNG-скинов");
    return `Добавлено в гардероб: ${added}`;
  }

  if (cmd === "wardrobeAddByNick") {
    const nick = localName(String(a?.nick || ""));
    let png = await fetchSkinPng({ id: "nick:" + nick, name: nick, kind: "Microsoft" });
    if (!png) {
      png = await fetchSkinPng({ id: "ely:" + nick, name: nick, kind: "Ely.by" });
    }
    ensure(png, `Скин игрока «${nick}» не найден (ни в Mojang, ни в Ely.by)`);
    const headPng = extractSkinHeadPng(png, nativeImage);
    addWardrobeSkin(wardrobeDir, nick, png, headPng, false, `nick:${nick}`);
    return `Скин игрока ${nick} добавлен в гардероб`;
  }

  if (cmd === "wardrobeDelete") {
    const id = String(a?.id || a || "");
    ensure(deleteWardrobeSkin(wardrobeDir, id), "Скин не найден в гардеробе");
    return "Скин удалён из гардероба";
  }

  if (cmd === "wardrobeWear") {
    let pngBuf: Buffer | null = null;
    if (a?.id) {
      const item = loadWardrobe(wardrobeDir).find((x) => x.id === a.id);
      ensure(item, "Скин не найден в гардеробе");
      pngBuf = fs.readFileSync(join(wardrobeDir, item.file));
    } else if (typeof a?.dataUrl === "string" && a.dataUrl.startsWith("data:image/png;base64,")) {
      pngBuf = Buffer.from(a.dataUrl.split(",")[1], "base64");
    }
    ensure(pngBuf, "Не передан скин");
    const u = applySkinPngToActiveUser(pngBuf);
    return u.kind === "Локальный"
      ? `Скин применён к профилю ${u.name}`
      : `Скин сохранён в профиле ${u.name} (для серверов также загрузите PNG в личный кабинет ${u.kind})`;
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
    const packId = typeof a === "object" && a ? a.packId : typeof a === "string" ? a : undefined;
    const mode = typeof a === "object" && a?.mode ? a.mode : "no-worlds";
    const from = pack(packId),
      next: Pack = {
        ...from,
        id: randomUUID(),
        name: from.name.slice(0, 50) + " · копия",
        playTime: 0,
        lastPlayed: undefined,
      };
    const target = folder(next);
    fs.mkdirSync(target, { recursive: false });
    const copyList =
      mode === "full"
        ? [...types, "saves", "config", "defaultconfigs", "options.txt", "servers.dat", ".shdwn.json"]
        : mode === "mods-only"
          ? ["mods", "config", "defaultconfigs", "options.txt", "servers.dat", ".shdwn.json"]
          : [...types, "config", "defaultconfigs", "options.txt", "servers.dat", ".shdwn.json"];
    try {
      for (const name of copyList) {
        const source = join(folder(from), name);
        if (fs.existsSync(source))
          await fs.promises.cp(source, join(target, name), {
            recursive: true,
            force: false,
            errorOnExist: true,
            filter: (f) => !fs.lstatSync(f).isSymbolicLink(),
          });
      }
      fs.mkdirSync(join(target, "saves"), { recursive: true });
      for (const dir of types) fs.mkdirSync(join(target, dir), { recursive: true });
    } catch (err) {
      fs.rmSync(target, { recursive: true, force: true });
      throw err;
    }
    db.packs.push(next);
    db.current = next.id;
    save();
    return mode === "full"
      ? "Создана полная копия сборки"
      : mode === "mods-only"
        ? "Создана копия (моды и настройки)"
        : "Создана копия сборки без миров";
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
      if (!(await safeTrash(dir, p.name))) return;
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
    fs.rmSync(join(iconsDir, `shortcut-${p.id}.ico`), { force: true });
    modMetaCache.delete(p.id);
    db.packs = db.packs.filter((x) => x.id !== p.id);
    if (db.current === p.id) db.current = db.packs[0]?.id || "";
    save();
    return "Сборка удалена";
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
    if (a.memoryMode === "auto" || a.memoryMode === "large" || a.memoryMode === "smooth") {
      db.memoryMode = a.memoryMode as MemoryMode;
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
    if (typeof a.copyFromPackId === "string" && a.copyFromPackId && a.copyFromPackId !== p.id) {
      try {
        copyPackControlAndServers(a.copyFromPackId, p.id);
      } catch {
        // ignore if source has no prefs
      }
    }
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

  if (cmd === "inspectArchivePath") {
    const path = String(a?.path || a || "");
    ensure(path && fs.existsSync(path) && fs.lstatSync(path).isFile(), "Файл сборки не найден");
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
      compatibleOnly: a?.compatibleOnly !== false,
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
        `Файл ${String(a?.file || "")} будет удалён.`,
      ))
    )
      return;
    if (!(await safeTrash(full, String(a?.file || "скриншот")))) return;
    return "Скриншот удалён";
  }

  if (cmd === "setScreenshotAsCover") {
    const full = resolveShotPath(String(a?.packId || ""), String(a?.file || ""));
    ensure(fs.existsSync(full), "Скриншот не найден");
    const target = pack(a?.targetPackId || a?.packId);
    const ext = extname(full).toLowerCase() || ".png";
    fs.mkdirSync(covers, { recursive: true });
    const name = `cover-${target.id.slice(0, 8)}-${randomUUID().slice(0, 6)}${ext}`;
    fs.copyFileSync(full, join(covers, name));
    if (target.cover && /^cover-[a-zA-Z0-9._-]+$/i.test(target.cover)) {
      const old = join(covers, target.cover);
      if (fs.existsSync(old)) fs.rmSync(old, { force: true });
    }
    target.cover = name;
    save();
    return `Скриншот установлен обложкой сборки «${target.name}»`;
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
          "Перед удалением будет создана резервная копия, а папка мира удалится.",
        ))
      )
        return;
      backup(p, "Перед удалением мира " + name);
      if (!(await safeTrash(dir, name))) return;
      return "Мир удалён";
    }
    case "worldSeed": {
      const name = String(a?.world || a || "");
      ensure(
        name && !name.includes("/") && !name.includes("\\") && !name.includes(".."),
      );
      const levelDat = join(base, "saves", name, "level.dat");
      ensure(fs.existsSync(levelDat), "Файл сохранения level.dat не найден");
      const seed = extractWorldSeed(fs.readFileSync(levelDat));
      ensure(seed !== null, "Не удалось прочитать ключ мира (Сид)");
      return seed;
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
    case "modVersions": {
      const source = String(a?.source || "");
      const projectId = String(a?.projectId || "");
      ensure(["mr", "cf"].includes(source) && projectId, "Укажите проект мода");
      return worker("modVersions", { source, projectId, pack: p });
    }
    case "switchModVersion": {
      const source = String(a?.source || "");
      const projectId = String(a?.projectId || "");
      const versionId = String(a?.versionId || "");
      ensure(["mr", "cf"].includes(source) && projectId && versionId, "Укажите версию мода");
      backup(p, "Перед сменой версии мода");
      modMetaCache.delete(p.id);
      return worker("switchModVersion", { source, projectId, versionId, pack: p });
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
      if (cmd === "trash") {
        if (!(await safeTrash(f, a.name))) return;
        modMetaCache.delete(p.id);
      } else {
        const target = f.endsWith(".disabled")
          ? f.slice(0, -9)
          : f + ".disabled";
        ensure(!fs.existsSync(target), "Файл с таким именем уже существует");
        fs.renameSync(f, target);
        modMetaCache.delete(p.id);
      }
      return;
    }
    case "repair":
      backup(p, "Перед проверкой файлов");
      return worker(cmd, { pack: p });
    case "play": {
      ensure(
        !playing,
        "Игра уже запущена. Закройте текущее окно Minecraft перед новым запуском.",
      );
      const quickPlayWorld =
        a && typeof a === "object" && typeof a.world === "string"
          ? a.world.trim()
          : "";
      if (quickPlayWorld) {
        ensure(
          !quickPlayWorld.includes("/") &&
            !quickPlayWorld.includes("\\") &&
            !quickPlayWorld.includes("..") &&
            fs.existsSync(join(base, "saves", quickPlayWorld, "level.dat")),
          "Выбранный мир не найден",
        );
      }
      const user =
        (p.accountId && db.users.find((u) => u.id === p.accountId)) ||
        db.users.find((u) => u.id === db.active);
      ensure(user, "Выберите аккаунт");
      pushConsole(
        `=== Запуск «${p.name}» (${p.mc} · ${p.loader}) · ${user.name}${quickPlayWorld ? ` · мир «${quickPlayWorld}»` : ""} ===`,
      );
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
            memoryMode: db.memoryMode || "auto",
            quickPlayWorld,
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
  const triggerLaunchPackId = (packId: string) => {
    if (!packId || busy || playing || !db) return;
    const found = db.packs.find((x) => x.id === packId);
    if (!found) return;
    db.current = found.id;
    save();
    busy = true;
    void execute("play", undefined)
      .catch(() => {
        if (win && !win.isDestroyed()) {
          win.show();
          win.focus();
        }
      })
      .finally(() => {
        busy = false;
      });
  };

  app.on("second-instance", (_e, argv) => {
    const launchId = parseLaunchPackArg(argv);
    if (launchId) {
      triggerLaunchPackId(launchId);
      return;
    }
    if (win && !win.isDestroyed()) {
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
      fs.mkdirSync(wardrobeDir, { recursive: true });

      protocol.handle("shd-local", async (request) => {
        try {
          const u = new URL(request.url);
          if (
            u.host === "bg" ||
            u.host === "cover" ||
            u.host === "icon" ||
            u.host === "skin" ||
            u.host === "wardrobe"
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
                    : u.host === "wardrobe"
                      ? wardrobeDir
                      : skinsDir;
            const target = join(dir, name);
            if (!fs.existsSync(target)) {
              return new Response("Not found", { status: 404 });
            }
            const r = await net.fetch(pathToFileURL(target).toString());
            const headers = new Headers(r.headers);
            headers.set("Access-Control-Allow-Origin", "*");
            if (u.host === "skin" || u.host === "wardrobe") {
              headers.set("Content-Type", "image/png");
            }
            return new Response(r.body, {
              status: r.status,
              headers,
            });
          }
          if (u.host === "worldicon") {
            const parts = u.pathname.replace(/^\/+/, "").split("/");
            if (parts.length !== 2) return new Response("Not found", { status: 404 });
            const packId = decodeURIComponent(parts[0]);
            const worldName = decodeURIComponent(parts[1]);
            if (
              !/^[0-9a-f-]{36}$/.test(packId) ||
              !worldName ||
              worldName.includes("..") ||
              worldName.includes("/") ||
              worldName.includes("\\")
            ) {
              return new Response("Forbidden", { status: 403 });
            }
            const target = join(instances, packId, "saves", worldName, "icon.png");
            if (!fs.existsSync(target) || fs.lstatSync(target).isSymbolicLink()) {
              return new Response("Not found", { status: 404 });
            }
            return net.fetch(pathToFileURL(target).toString());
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

      ipcMain.on("tray-glow", (e, hex) => {
        if (!win || e.senderFrame !== win.webContents.mainFrame) return;
        if (typeof hex === "string" && /^#[\da-f]{6}$/i.test(hex)) {
          trayGlowColor = hex;
          if (trayWin && !trayWin.isDestroyed() && trayWin.isVisible()) {
            sendTraySync();
          }
        }
      });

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
          "wardrobeList",
          "worldSeed",
          "detectExternalLaunchers",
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
          "wardrobeList",
          "worldSeed",
          "detectExternalLaunchers",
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

      void win.loadFile(entry).then(() => {
        const startLaunchId = parseLaunchPackArg(process.argv);
        if (startLaunchId) {
          setTimeout(() => triggerLaunchPackId(startLaunchId), 350);
        }
      });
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
