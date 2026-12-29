import { enableGameSkins, gameSkinsEnabled, putGameSkin } from "./game-skins";
import {bindings} from "./shortcuts";
import {
  DEFAULT_INTEGRATIONS,
  checked,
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
import { join, basename, extname, dirname, isAbsolute, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { totalmem, release as osRelease } from "node:os";
import * as fs from "node:fs";
import {
  defaults,
  isValidPackIcon,
  normalizePackIconColor,
  validate,
  localName,
  memory,
  normalizeState,
  ramLimit,
  readProfileTheme,
  themes,
  type Pack,
  type User,
  type State,
  type ThemeId,
  type MemoryMode,
} from "./settings";
import {
  isMinecraftVersionId, isMinecraftVersionType, minecraftVersion, versionFilterKeys,
  type MinecraftVersion, type MinecraftVersionType,
} from "./minecraft-versions";
import { isRendererCommand } from "./ipc-commands";
import { humanizeError } from "./messages";
import type { CatalogCheck, CatalogVersionEvidence } from "./catalog-compatibility";
import { analyzeCrash, sanitizeReport, type CrashReport } from "./diagnostics";
import { DiscordPresence } from "./discord";
import { watchRunningGame } from "./game-session";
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
  describeSharedFolders,
  detectExternalLaunchers,
  importExternalInstance,
  readInstanceIcon,
  readInstanceCover,
} from "./launchers";

const execFileAsync = promisify(execFile);

if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
app.commandLine.removeSwitch("ignore-certificate-errors");
app.commandLine.removeSwitch("disable-web-security");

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

import { slugifyPackDir, reorderPacks } from "./settings";
import { cacheFiles, migrate, MigrationAccessError, MigrationTargetError, playerFiles } from "./storage";
import { scanExternal } from "./launchers";
const userData = app.getPath("userData"),
  storage = join(userData, "storage.json");
function getDataDir(): string {
  if (!fs.existsSync(storage)) return userData;
  const dir = JSON.parse(fs.readFileSync(storage, "utf8")).dataDir;
  if (typeof dir !== "string" || !fs.existsSync(dir))
    throw Error("Подключите диск с игровыми данными.");
  return dir;
}
function paths(root: string) {
  const [instances, backgrounds, covers, iconsDir, skinsDir, wardrobeDir] = [
    "instances",
    "backgrounds",
    "covers",
    "icons",
    "skins",
    "wardrobe",
  ].map((n) => join(root, n));
  return {
    root,
    instances,
    backgrounds,
    covers,
    iconsDir,
    skinsDir,
    wardrobeDir,
  };
}
let { root, instances, backgrounds, covers, iconsDir, skinsDir, wardrobeDir } =
  paths(userData);
const data = join(userData, "library.json"),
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
  launchInProgress = false,
  archiveImportInProgress = false,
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
  launchPackId?: string;
  text: string;
  stage?: string;
  current?: number;
  total?: number;
  percent?: number;
  speed?: number;
  eta?: number;
  unit?: "bytes" | "files";
  updateState?: UpdateState;
};

export type QueueItem = {
  installedFile?: string;
  canPause?: boolean;
  isPaused?: boolean;
  pauseCurrent?: number;
  pauseTotal?: number;
  batchId?: string;
  versionId?: string;
  batch?: boolean;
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
let stopRestoredGame: (() => void) | undefined;
let consoleLines: ConsoleLine[] = [];

export type UpdateState = {
  status:
    | "not-configured"
    | "idle"
    | "checking"
    | "offline"
    | "up-to-date"
    | "available"
    | "downloading"
    | "downloaded"
    | "error";
  version?: string;
  releaseDate?: string;
  checkedAt?: string;
  releaseNotes?: string;
  percent?: number;
  size?: number;
  sha512Verified?: boolean;
  message: string;
};

let downloadQueue: QueueItem[] = [];
let queueRunning = false;
let catalogGate: {
  item: QueueItem;
  release?: (proceed: boolean) => void;
} | undefined;

function resetCatalogGate() {
  const gate = catalogGate;
  catalogGate = undefined;
  if (!gate) return;
  gate.item.isPaused = false;
  gate.item.canPause = false;
  gate.release?.(false);
}

async function chooseCatalogFile(child: ChildProcess, request: any) {
  let path = "";
  try {
    if (child !== activeChild || cancelled || !Number.isSafeInteger(request.project) ||
        !Number.isSafeInteger(request.fileId)) return;
    const name = basename(String(request.manualFile)).slice(0,160);
    const answer = await dialog.showMessageBox(win, {
      title:"Скачать вручную", message:name,
      detail:"Автор ограничил автоматическую загрузку. Скачайте указанный файл с CurseForge и выберите его на компьютере. Лаунчер проверит файл и продолжит установку.",
      buttons:["Открыть CurseForge","Выбрать файл","Отмена"],cancelId:2,
    });
    if (answer.response===2 || child!==activeChild || cancelled) return;
    if (!answer.response) await shell.openExternal(
      "https://www.curseforge.com/projects/"+request.project+"/files/"+request.fileId);
    const result = await dialog.showOpenDialog(win,{title:"Выберите "+name,
      properties:["openFile"],filters:[{name:"Файл сборки",extensions:["jar","zip"]}]});
    if (!result.canceled && child===activeChild && !cancelled) path = result.filePaths[0] || "";
  } catch { /* Завершаем ожидание при закрытии окна. */ }
  finally {
    if (child.stdin?.writable) child.stdin.write((path ? JSON.stringify(path) : "cancel")+"\n");
  }
}

async function catalogCheckpoint(child: ChildProcess, current: number, total: number, final: boolean) {
  const gate = catalogGate;
  if (!gate || cancelled || activeChild !== child) {
    child.stdin?.write("cancel\n");
    return;
  }
  const item = gate.item;
  if (item.batchId) {
    const jobs = downloadQueue.filter(job => job.batchId === item.batchId);
    item.pauseCurrent = jobs.filter(job => job.status === "done").length;
    item.pauseTotal = jobs.filter(job => job.status !== "error").length;
  } else {
    item.pauseCurrent = current;
    item.pauseTotal = total;
  }
  if (item.isPaused) {
    const ready = new Promise<boolean>(resolve => { gate.release = resolve; });
    emitQueue();
    const proceed = await ready;
    gate.release = undefined;
    if (!proceed || cancelled || catalogGate !== gate) {
      child.stdin?.write("cancel\n");
      return;
    }
  }
  if (final) {
    item.canPause = false;
    emitQueue();
  }
  child.stdin?.write("continue\n");
}
let updateState: UpdateState = {
  status: "idle",
  message: "Проверка обновлений ещё не выполнялась.",
};
let lastCrash: { pack: Pack; report: CrashReport; time: string } | null = null;
const featuredCache = new Map<string, {at:number; items:any[]}>();
let trayGlowColor = "";
let trayProgress: ProgressPayload | undefined;

function configured(key: Slot) {
  return !!resolveSlot(key);
}

function resolveSlot(key: Slot) {
  const alias = key === "SHD_MSA_ID" ? "MS_CLIENT_ID" :
    key === "SHD_DISCORD_ID" ? "DISCORD_CLIENT_ID" : key;
  let local: unknown;
  try {
    const config = JSON.parse(fs.readFileSync(join(userData, "config.json"), "utf8"));
    local = config?.[alias] || config?.[key];
  } catch { /* Необязательные локальные настройки. */ }
  for (const value of [local, process.env[alias], process.env[key],
    key === "SHD_MSA_ID" ? process.env.SHDWNCRAFT_MS_CLIENT_ID : undefined,
    DEFAULT_INTEGRATIONS[key]]) {
    if (typeof value !== "string" || !value.trim()) continue;
    try { return checked(key,value); } catch { /* Пропускаем неправильное значение. */ }
  }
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

function copyAtomic(src: string, dst: string) {
  const tmp = dst + "." + randomUUID() + ".tmp";
  try {
    fs.copyFileSync(src, tmp, fs.constants.COPYFILE_EXCL);
    fs.renameSync(tmp, dst);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}
function save() {
  atomic(data, JSON.stringify({ ...db, vaultVersion: 1 }, null, 2));
}

function applyWindowScale() {
  if (!win || win.isDestroyed()) return;
  const [width,height] = win.getContentSize();
  if (!width || !height) return;
  const auto = Math.max(1, Math.floor(Math.min(width / 1500, height / 850) * 10) / 10);
  const factor = Math.min(db.uiScale ? db.uiScale / 100 : auto, Math.max(1,width / 960), Math.max(1,height / 620));
  if (Math.abs(win.webContents.getZoomFactor() - factor) > 0.001)
    win.webContents.setZoomFactor(factor);
}

function pack(id?: string) {
  const p = db.packs.find((x) => x.id === (id || db.current));
  ensure(p, "Сначала выберите сборку");
  return p;
}

function folder(p = pack()) {
  ensure(/^[0-9a-f-]{36}$/.test(p.id));
  return join(instances, p.dir || p.id);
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

function operationError(error: unknown, command: string) {
  const detail = error instanceof Error ? error.stack || error.message : String(error);
  pushConsole(sanitizeReport("ERROR [" + command + "] " + detail, db?.users.map(user => user.name) || []));
  return humanizeError(error, command);
}

const pickedJava = new Set<string>();
let pickedDataDir: string | undefined;
let movingData = false;

function allowedJava(file: string, previous?: string) {
  return !file || /^[a-z]:[\\/]/i.test(file) &&
    basename(file).toLowerCase() === "java.exe" &&
    (file === previous || pickedJava.has(file)) &&
    !!fs.statSync(file, { throwIfNoEntry: false })?.isFile();
}

function safeWebUrl(input: unknown) {
  if (typeof input !== "string" || input.length > 4096 || !/^https?:\/\//i.test(input)) return undefined;
  try {
    const url = new URL(input);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return undefined;
    return url;
  } catch {
    return undefined;
  }
}

function trustedRenderer(frame: Electron.WebFrameMain | null, window: BrowserWindow, hash = "") {
  const expected = pathToFileURL(entry);
  expected.hash = hash;
  return !!frame && frame === window.webContents.mainFrame && frame.url === expected.href;
}

function protectWindow(window: BrowserWindow) {
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", event => event.preventDefault());
  window.webContents.on("will-redirect", event => event.preventDefault());
  window.webContents.on("will-attach-webview", event => event.preventDefault());
}

function pushConsole(rawText: string) {
  const text = sanitizeReport(String(rawText || "")).replaceAll("<REDACTED>", "***").slice(0, 1000);
  if (!text) return;
  const level: ConsoleLine["level"] = /\b(ERROR|FATAL|Exception|CRASH)\b/i.test(
    text,
  )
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

function configureDiscord() {
  let cid = "";
  try {
    cid = resolveSlot("SHD_DISCORD_ID") || "";
  } catch {
    cid = "";
  }
  const enabled = db ? db.discordRpc !== false : false;
  discord.setConfig(enabled, cid);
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
  return join(folder(pack(packId)), "screenshots", file);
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
    const dir = join(folder(p), "screenshots");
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

type ModReport = {statuses: Record<string, string>; failed: number};
const modReports = new Map<string, {sig: string; expires: number; report: ModReport}>();
const modChecks = new Map<string, Promise<ModReport>>();

async function checkPackMods(p: Pack, automatic: boolean) {
  const sig = modsDirSignature(p);
  const cached = modReports.get(p.id);
  if (automatic && cached?.sig === sig && cached.expires > Date.now()) return cached.report;
  const key = p.id + ":" + sig;
  if (automatic && modChecks.has(key)) return modChecks.get(key);
  const check = worker("checkUpdates", {pack:p, automatic}, "", automatic || playing);
  modChecks.set(key, check);
  try {
    const report: ModReport = await check;
    if (modsDirSignature(p) !== sig) throw Error("Список модов изменился. Повторите проверку.");
    if (modChecks.get(key) === check) {
      if (modReports.size >= 48) modReports.delete(modReports.keys().next().value!);
      modReports.set(p.id, {sig, report, expires:Date.now() + (report.failed ? 5 : 180) * 60_000});
    }
    if (!automatic) modMetaCache.delete(p.id);
    return report;
  } finally {
    if (modChecks.get(key) === check) modChecks.delete(key);
  }
}

function modsDirSignature(p: Pack): string {
  const dir = join(folder(p), "mods");
  if (!fs.existsSync(dir)) return `${p.loader}|${p.mc}|empty`;
  try {
    const items = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && /\.(jar|jar\.disabled)$/i.test(e.name))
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
  if (user.skinName && user.kind !== "Microsoft" && fs.existsSync(fullPath)) return false;
  if (!force && fs.existsSync(headPath)) {
    try {
      const ageMs = Date.now() - fs.statSync(headPath).mtimeMs;
      if (ageMs < 30 * 60 * 1000) return false;
    } catch {
      // continue refresh
    }
  }
  const png = await fetchSkinPng(user);
  if (user.skinName && user.kind !== "Microsoft" && fs.existsSync(fullPath)) return false;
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
  if (changed && user.skinName) { delete user.skinName; save(); }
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
  const screenshots = listScreenshots();
  return {
    ...state,
    dataDir: root,
    ...defaultSteveUrls(),
    users: db.users.map((u) => ({ ...u, ...userSkinUrls(u) })),
    version: app.getVersion(),
    releases: configured("SHD_RELEASES") || !!process.env.SHD_UPDATE_TEST_URL,
    mb,
    packs: db.packs.map(p => {
      const modFiles = files(p,"mods");
      const modCount = modFiles.filter(x=>/\.jar$/i.test(x)).length;
      return {...p, recommended:memory(modCount, mb, p.loader), modFiles,
        modCount, autoIconUrl:packAutoIconUrl(p.id)};
    }),
    catalogInstalled: db.packs.filter(p=>p.id===db.current).flatMap(p=>[...installedCatalogProjects(p)]),
    playing,
    playingPackId,
    ms: configured("SHD_MSA_ID"),
    ely: configured("SHD_ELY_ID"),
    discordConfigured: configured("SHD_DISCORD_ID"),
    screenshotCount: screenshots.length,
    recentScreenshots: screenshots.slice(0, 3),
    updateState,
    lastCrash,
  };
}

function progress(payload: string | ProgressPayload) {
  const data: ProgressPayload =
    typeof payload === "string" ? { text: payload } : payload;
  if (data.stage !== "update" && data.stage !== "update-status") {
    trayProgress = data.text && data.stage !== "playing" ? data : undefined;
  }
  if (data.stage !== "update-status" && trayWin?.isVisible() && !trayRefreshTimer) {
    trayRefreshTimer = setTimeout(() => {
      trayRefreshTimer = undefined;
      refreshVisibleTray();
    }, 100);
  }
  if (!win || win.isDestroyed()) return;
  win.webContents.send("progress", data);
}

function emitQueue() {
  if (!win || win.isDestroyed()) return;
  win.webContents.send("queue", downloadQueue);
}

function loadVault(loaded: any, users: User[]) {
  const vault: Record<string, string> = Object.create(null);
  const saved = loaded.vault && typeof loaded.vault === "object" ? loaded.vault : {};
  let migrated = false;
  for (const user of users) {
    const rawUser = Array.isArray(loaded.users) ? loaded.users.find((value: any) => value?.id === user.id) : undefined;
    if (rawUser && ["token", "access_token", "accessToken", "refresh_token", "refreshToken", "refresh"]
        .some(key => Object.hasOwn(rawUser, key))) migrated = true;
    if (user.kind === "Локальный") continue;
    const stored = Object.hasOwn(saved, user.id) ? saved[user.id] : undefined;
    const legacy = (stored && typeof stored === "object" ? stored : rawUser);
    let clear = legacy?.refresh_token || legacy?.refreshToken || legacy?.refresh || rawUser?.refresh_token ||
      rawUser?.refreshToken || rawUser?.refresh;
    if (typeof stored === "string" && stored) {
      const encrypted = Buffer.from(stored, "base64");
      const prefix = encrypted.subarray(0, 3).toString("ascii");
      if (loaded.vaultVersion === 1 || /^AQAAANCMnd8/i.test(stored) || ["v10", "v11", "v20"].includes(prefix)) {
        vault[user.id] = stored;
        if (typeof clear === "string" && clear) migrated = true;
        continue;
      }
      try {
        safeStorage.decryptString(encrypted);
        vault[user.id] = stored;
        if (typeof clear === "string" && clear) migrated = true;
        continue;
      } catch {
        if (!clear && /^[A-Za-z0-9._~+\/=-]{16,8192}$/.test(stored)) clear = stored;
      }
    }
    if (typeof clear === "string" && clear) {
      ensure(safeStorage.isEncryptionAvailable(), "Хранилище Windows недоступно. Профили не изменены.");
      vault[user.id] = safeStorage.encryptString(clear).toString("base64");
      migrated = true;
    }
  }
  return { vault, migrated };
}

function openVault(id: string) {
  try {
    ensure(safeStorage.isEncryptionAvailable() && db.vault[id]);
    return safeStorage.decryptString(Buffer.from(db.vault[id], "base64"));
  } catch {
    throw new Error("Не удалось открыть профиль в хранилище Windows. Войдите в аккаунт снова.");
  }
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
    writeFileAtomic(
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
  const waiting = !!catalogGate?.release;
  resetCatalogGate();
  if (waiting) return;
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
  background = false,
): Promise<any> {
  return new Promise((resolve, reject) => {
    if (!background) cancelled = false;
    const child = spawn(
      join(assets, "runtime", "python.exe"),
      ["-I", "-B", join(assets, "core", "engine.py")],
      {
        windowsHide: true,
        shell: false,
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
    if (!background) activeChild = child;
    let output: any,
      problem = "",
      crashRaw: { exitCode: number; log: string } | null = null;
    child.on("error", () => {
      if (activeChild === child) activeChild = null;
      reject(Error("Модуль игры недоступен. Восстановите установку."));
    });
    child.stderr.resume();
    child.stdin.on("error", () => {});
    const interactive = cmd === "install" && params.catalogGate === true;
    child.stdin.write(
      JSON.stringify({
        ...params,
        root,
        cmd,
        launcherVersion: app.getVersion(),
      }) + "\n",
    );
    if (!interactive) child.stdin.end();
    createInterface({ input: child.stdout }).on("line", (line) => {
      try {
        if (!line.startsWith("{")) return;
        const r = JSON.parse(line);
        if (interactive && r.manualFile) {
          void chooseCatalogFile(child,r);
          return;
        }
        if (interactive && r.catalogCheckpoint === true) {
          void catalogCheckpoint(child, r.current, r.total, r.final === true);
          return;
        }
        if (r.browser) {
          const u = safeWebUrl(r.browser);
          ensure(
            u?.protocol === "https:" &&
              ["account.ely.by", "login.microsoftonline.com"].includes(u.host),
          );
          void shell.openExternal(u.toString());
        }
        if (r.deviceAuth && win && !win.isDestroyed()) {
          win.webContents.send("auth-device", r.deviceAuth);
        }
        if (!background && r.progress) {
          progress({
            text: String(r.progress),
            launchPackId: cmd === "play" ? (params.pack as Pack).id : undefined,
            stage: r.stage,
            unit: r.unit === "bytes" || r.unit === "files" ? r.unit : undefined,
            current: typeof r.current === "number" ? r.current : undefined,
            total: typeof r.total === "number" ? r.total : undefined,
            percent: typeof r.percent === "number" ? r.percent : undefined,
            speed: typeof r.speed === "number" ? r.speed : undefined,
            eta: typeof r.eta === "number" ? r.eta : undefined,
          });
        }
        if (r.console) pushConsole(String(r.console));
        if (r.rotate && uid) seal(uid, r.rotate);
        if (cmd === "play" && r.playing && !playing) {
          playing = true;
          // Запущенная игра живёт до выхода из Minecraft. Отмена относится только к загрузке.
          if (activeChild === child) activeChild = null;
          const packObj = params.pack as Pack | undefined;
          const packId = packObj?.id;
          playingPackId = packId || "";
          const started = new Date();
          const startedAt = Number.isSafeInteger(r.started) ? r.started : Math.floor(started.getTime() / 1000);
          const player = cmd === "play" ? db.users.find(user => user.id === uid) : undefined;
          if (player) {
            player.lastPlayedAt = started.toISOString();
            try { save(); } catch { pushConsole("Не удалось сохранить время последней игры"); }
          }
          if (packObj) discord.setPlaying(packObj.name, packObj.mc, packObj.loader, packObj.cover, startedAt);
          if (!win.isDestroyed()) {
            win.webContents.send("playing-state", {
              playing: true, packId, userId: player?.id, lastPlayedAt: player?.lastPlayedAt,
            });
          }
          progress({
            text: "Игра запущена",
            stage: "playing",
          });
          if (cmd === "play" && process.env.SHD_TEST_NO_TRAY !== "1") {
            const action = params.detach ? "quit" : db.launchAction === "tray" ? "tray" : "keep";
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
      const wasPlaying = cmd === "play" && playing;
      if (cmd === "play") {
        if (!playing) progress({ text: "", launchPackId: (params.pack as Pack).id });
        playing = false;
        playingPackId = "";
        if (wasPlaying && !isQuitting) discord.setMenu();
      }
      if (activeChild === child) activeChild = null;
      if (wasPlaying && !win.isDestroyed()) {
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
      if (!background && cancelled && !wasPlaying) {
        reject(Error("Операция отменена пользователем"));
        return;
      }
      if (crashRaw && params.pack) {
        const p = params.pack as Pack;
        const report = analyzeCrash(crashRaw.log, crashRaw.exitCode, {
          mc: p.mc,
          loader: p.loader,
          ram: Number(params.ram) || p.ram || db.defaultRam || ram(p),
        });
        if (report.rawTail) pushConsole("ERROR [Minecraft] " + report.rawTail.slice(-950));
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
  type ManifestVersion = { id: string; type: MinecraftVersionType };
  let manifest: ManifestVersion[] = [];
  const readManifestVersions = (rows: unknown): ManifestVersion[] =>
    Array.isArray(rows) ? rows.flatMap(row =>
      isMinecraftVersionId(row?.id) && isMinecraftVersionType(row?.type)
        ? [{ id: row.id, type: row.type }] : []) : [];

  let fresh = false;
  try {
    const age = Date.now() - fs.statSync(file).mtimeMs;
    manifest = readManifestVersions(JSON.parse(fs.readFileSync(file, "utf8")));
    fresh = manifest.length > 0 && age >= 0 && age < 10 * 60_000;
  } catch { /* Первый запуск или повреждённый кеш. */ }
  if (!fresh) {
    try {
      const r = await fetch(
        "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json",
        { signal: AbortSignal.timeout(12000) },
      );
      ensure(r.ok);
      const rows = readManifestVersions((await r.json()).versions);
      ensure(rows.length);
      manifest = rows;
      atomic(file, JSON.stringify(rows));
    } catch { /* При сбое сети показываем кеш и локальные версии. */ }
  }

  const available = new Map<string, MinecraftVersion>(manifest.map(({ id, type }) =>
    [id, minecraftVersion(id, type, false)]));
  const directory = join(root, "game", "versions");
  let installed: fs.Dirent[] = [];
  try {
    installed = fs.readdirSync(directory, { withFileTypes: true });
  } catch {
    // Папка появится при первой установке игры.
  }
  for (const entry of installed) {
    const id = entry.name;
    if (!entry.isDirectory() || !isMinecraftVersionId(id)) continue;
    const jsonPath = join(directory, id, id + ".json");
    try {
      const json = fs.lstatSync(jsonPath);
      const jar = fs.lstatSync(join(directory, id, id + ".jar"));
      if (!json.isFile() || !jar.isFile() || !json.size || !jar.size || json.size > 2 * 1024 * 1024) continue;
      const official = available.get(id);
      if (official) {
        official.installed = true;
      } else {
        const local = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
        if (local?.id !== id) continue;
        const knownType = isMinecraftVersionType(local.type);
        available.set(id, minecraftVersion(id, knownType ? local.type : "snapshot", true, !knownType));
      }
    } catch {
      // Недокачанный либо повреждённый локальный клиент.
    }
  }
  ensure(available.size, "Не удалось получить версии Mojang. Проверьте интернет.");
  return [...available.values()];
}

function confirm(title: string, message: string) {
  return new Promise<boolean>((resolve) => {
    const channel = "confirm-reply-" + randomUUID();
    const wc = win.webContents;
    function cleanup() {
      ipcMain.removeListener(channel, reply);
      wc.removeListener("destroyed", cancel);
      wc.removeListener("did-start-loading", cancel);
    }
    function cancel() {
      cleanup();
      resolve(false);
    }
    function reply(e: Electron.IpcMainEvent, value: boolean) {
      if (e.sender !== wc || !trustedRenderer(e.senderFrame, win)) return;
      cleanup();
      resolve(value === true);
    }
    ipcMain.on(channel, reply);
    wc.once("destroyed", cancel);
    wc.once("did-start-loading", cancel);
    wc.send("confirm-request", channel, {
      title,
      message,
      danger: /удал|корзин|очист|забыть|откат/i.test(title),
    });
  });
}
function newDir(name: string) {
  return slugifyPackDir(name, [
    ...fs.readdirSync(instances),
    ...db.packs.map((x) => x.dir || x.id),
  ]);
}
const decodeArt = (max: number) => (bytes: Buffer) => {
  const image = nativeImage.createFromBuffer(bytes);
  if (image.isEmpty()) return;
  const {width, height} = image.getSize();
  const scale = Math.min(1, max / Math.max(width, height));
  return scale === 1 ? image.toPNG() : image.resize({
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }).toPNG();
};

async function importCover(item: Pack, source: string, name: string) {
  if (item.cover) return;
  try {
    const cover = await readInstanceCover(source, decodeArt(1920), () => {
      if (source !== folder(item)) progress({ text: "Ищем обложку сборки…", percent: 97, stage: "external-import" });
      return worker("findPackCovers", { name }, "", true);
    });
    if (!cover?.length) return;
    const filename = "cover-" + item.id + ".png";
    fs.mkdirSync(covers, {recursive:true});
    writeFileAtomic(join(covers, filename), cover);
    item.cover = filename;
  } catch { /* Отсутствие сети или обложки не мешает импорту. */ }
}

function registerImported(item: Pack, applyPlayerDefaults = true) {
  const source = folder(item);
  item.dir = newDir(item.name);
  fs.renameSync(source, folder(item));
  if (applyPlayerDefaults && db.rememberPlayerDefaults !== false)
    playerFiles(root, folder(item), false);
  db.packs.push(item);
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

let checkingUpdate: Promise<UpdateState> | undefined;
let downloadingUpdate = false;
let installingUpdate = false;
const updatesSupported = () => app.isPackaged || !!process.env.SHD_UPDATE_TEST_URL;

function syncUpdateTrayTooltip() {
  const tip = updateState.status === "downloaded"
    ? "ShdwnCraft — обновление готово к установке"
    : updateState.status === "available"
      ? `ShdwnCraft — доступно обновление v${updateState.version}`
      : "ShdwnCraft";
  tray?.setToolTip(tip);
}

function setUpdateState(next: UpdateState) {
  updateState = next;
  progress({ text: "", stage: "update-status", updateState });
  syncUpdateTrayTooltip();
  if (trayWin?.isVisible()) sendTraySync();
  return next;
}

function notesSummary(notes: unknown): string {
  const text = Array.isArray(notes)
    ? notes.map(entry => entry?.note || "").join("\n")
    : typeof notes === "string" ? notes : "";
  return text.replace(/<\/(?:p|li|div)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^\s*#+\s*/gm, "")
    .split(/\r?\n/).map(line => line.trim()).filter(Boolean)
    .slice(0, 6).join("\n").slice(0, 620);
}

function updateNetworkError(error: unknown): boolean {
  return /ERR_(?:NETWORK|INTERNET|CONNECTION|NAME)|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|net::|ECONN/i
    .test(error instanceof Error ? error.message : String(error));
}

function checkUpdatesStatus(): Promise<UpdateState> {
  if (checkingUpdate) return checkingUpdate;
  if (downloadingUpdate || updateState.status === "downloaded") return Promise.resolve(updateState);
  if (!updatesSupported()) return Promise.resolve(setUpdateState({
    status: "not-configured",
    message: "Проверка обновлений доступна после установки ShdwnCraft.",
  }));

  checkingUpdate = (async () => {
    setUpdateState({ status: "checking", message: "Проверяем обновления…" });
    try {
      if (!setupUpdaterFeed()) return setUpdateState({
        status: "not-configured",
        message: "Источник обновлений не настроен.",
      });
      const result = await autoUpdater.checkForUpdates();
      const checkedAt = new Date().toISOString();
      if (!result) return setUpdateState({
        status: "error", checkedAt,
        message: "Не удалось получить сведения об обновлениях. Повторите проверку позже.",
      });
      if (!result.isUpdateAvailable) return setUpdateState({
        status: "up-to-date", checkedAt, version: app.getVersion(),
        message: `Установлена последняя версия (v${app.getVersion()})`,
      });
      const { version, releaseDate, files, releaseNotes } = result.updateInfo;
      if (!files.length || !files.every(file => !!file.sha512)) return setUpdateState({
        status: "error", checkedAt,
        message: "Не удалось проверить данные обновления. Повторите проверку позже.",
      });
      return setUpdateState({
        status: "available", checkedAt, version, releaseDate,
        releaseNotes: notesSummary(releaseNotes),
        size: files.reduce((total, file) => total + (file.size || 0), 0),
        message: `Доступно обновление v${version}`,
      });
    } catch (error) {
      const offline = updateNetworkError(error);
      return setUpdateState({
        status: offline ? "offline" : "error",
        checkedAt: new Date().toISOString(),
        message: offline
          ? "Не удалось подключиться к GitHub. Проверьте интернет и повторите проверку."
          : "Не удалось проверить обновления. Повторите проверку позже.",
      });
    }
  })().finally(() => { checkingUpdate = undefined; });
  return checkingUpdate;
}

async function downloadUpdateCmd(): Promise<UpdateState> {
  if (downloadingUpdate) return updateState;
  ensure(updateState.status === "available", "Сначала проверьте наличие новой версии.");
  downloadingUpdate = true;
  const available = updateState;
  try {
    if (!(await confirm(
      `Скачать обновление v${available.version}?`,
      "После загрузки лаунчер проверит контрольную сумму файла.",
    ))) return updateState;
    setUpdateState({
      ...available, status: "downloading", percent: 0, message: "Загрузка обновления…",
    });
    await autoUpdater.downloadUpdate();
    return setUpdateState({
      ...available, status: "downloaded", percent: 100, sha512Verified: true,
      message: `Обновление v${available.version} готово`,
    });
  } catch (error) {
    return setUpdateState({
      ...available, status: updateNetworkError(error) ? "offline" : "error",
      message: "Не удалось скачать или проверить обновление. Проверьте интернет и попробуйте снова.",
    });
  } finally {
    downloadingUpdate = false;
  }
}

async function installUpdateCmd() {
  ensure(updateState.status === "downloaded", "Сначала скачайте обновление.");
  if (
    await confirm(
      "Установить обновление сейчас?",
      "Контрольная сумма SHA-512 проверена. ShdwnCraft закроется и запустит установщик.",
    )
  ) {
    installingUpdate = true;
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
      next.canPause = next.type === "mod" || next.type === "modpack";
      next.isPaused = false;
      next.pauseCurrent = 0;
      next.pauseTotal = 1;
      catalogGate = {item:next};
      progress({text: "Подготовка · " + next.name, stage:"catalog"});
      emitQueue();
      try {
        const p = next.packId ? pack(next.packId) : undefined;
        if (next.type === "mod") {
          ensure(p);
          backup(p, "Перед установкой " + next.name);
        }
        const newId = randomUUID();
        const r = await worker("install", {
          catalogGate: true,
          source: next.source,
          versionId: next.versionId,
          batch: next.batch,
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
            catalogProject: next.source + ":" + next.key,
            cover: safeCoverUrl(next.cover),
          });
          registerImported(item);
          db.current = newId;
          save();
        }
        if (typeof r === "string" && r) next.message = r;
        next.status = "done";
        if (p && next.type === "mod" && !next.batch && r !== "Уже установлено") {
          installedCatalogProjects(p, undefined, next);
        }
      } catch (err) {
        next.status = "error";
        next.error = cancelled
          ? "Загрузка отменена"
          : operationError(err, "install");
      }
      resetCatalogGate();
      if (cancelled) downloadQueue = downloadQueue.filter(item => item !== next);
      emitQueue();
      if (cancelled) break;
    }
  } finally {
    resetCatalogGate();
    queueRunning = false;
    progress({ text: "" });
    if (!isQuitting && downloadQueue.some(item => item.status === "pending")) void processQueue();
  }
}

let trayAnchor: { x: number; y: number } | undefined;
let trayRefreshTimer: ReturnType<typeof setTimeout> | undefined;
let trayHeight = 0;
let traySnapshot = "";

function refreshVisibleTray() {
  if (trayWin && !trayWin.isDestroyed() && trayWin.isVisible()) sendTraySync();
}

function fitTray(height: number) {
  if (!trayWin || !trayAnchor) return;
  const pt = trayAnchor;
  const wa = screen.getDisplayNearestPoint(pt).workArea;
  const width = 336;
  height = Math.min(height, wa.height - 16);
  if (height === trayHeight) return;
  trayHeight = height;
  const x = Math.min(Math.max(wa.x + 8, pt.x - width + 16), wa.x + wa.width - width - 8);
  const y = Math.min(Math.max(wa.y + 8, pt.y - height - 8), wa.y + wa.height - height - 8);
  trayWin.setBounds({ x, y, width, height });
}

function sendTraySync() {
  if (!trayWin || trayWin.isDestroyed() || !db) return;
  const sortedPacks = [...db.packs]
    .sort((a, b) => {
      if (a.id === playingPackId) return -1;
      if (b.id === playingPackId) return 1;
      if (a.id === db.current) return -1;
      if (b.id === db.current) return 1;
      if (!!a.favorite !== !!b.favorite) return a.favorite ? -1 : 1;
      return (b.lastPlayed || "").localeCompare(a.lastPlayed || "");
    })
    .slice(0, 3);
  const activeUser = db.users.find((u) => u.id === db.active);
  const updating = updateState.status === "downloading";
  const running = playing && db.packs.find(p => p.id === playingPackId);
  const cancellable = queueRunning || (busy && !playing && !!(launchInProgress || archiveImportInProgress || trayProgress));
  const status = updating || cancellable ? "busy" : playing ? "playing" : "ready";
  const raw = updating ? updateState.percent : trayProgress?.percent ??
    (trayProgress?.total && trayProgress.current != null ? 100 * trayProgress.current / trayProgress.total : undefined);
  const percent = status === "busy" && raw != null && Number.isFinite(raw)
    ? Math.max(0, Math.min(100, Math.round(raw))) : undefined;
  const statusText = status === "playing" ? (running ? "В игре · " + running.name : "В игре")
    : status === "busy" ? (percent == null ? "Загрузка…" : "Загрузка · " + percent + "%") : "Готов";
  const updateVersion =
    updateState.status === "available" || updateState.status === "downloaded"
      ? updateState.version || ""
      : "";
  const traySkin = activeUser ? userSkinUrls(activeUser) : undefined;
  const userInfo = activeUser
    ? {
        name: activeUser.name,
        kind: activeUser.kind,
        headUrl:
          traySkin?.headUrl ||
          defaultSteveUrls().defaultSteveHeadUrl ||
          "",
      }
    : null;
  const glowColor =
    db.adaptiveGlow !== false && trayGlowColor
      ? trayGlowColor
      : db.color;

  const payload = {
    percent, cancellable: cancellable && !updating, playingPackId,
    theme: db.theme || "night",
    color: db.color,
    accentEnd: db.accentMode === "gradient" ? db.accentEnd : undefined,
    accentSkin: db.accentMode === "skin" ? traySkin?.skinUrl : undefined,
    still: !db.motion || db.lowSpec,
    glowColor,
    version: app.getVersion(),
    status,
    statusText,
    canPlay: !!(sortedPacks.length && activeUser && !busy && !playing && !queueRunning),
    user: userInfo,
    updateVersion,
    updateReady: updateState.status === "downloaded",
    packs: sortedPacks.map((p) => ({
      id: p.id,
      name: p.name,
      mc: p.mc,
      loader: p.loader,
      icon: p.icon,
      current: p.id === db.current,
    })),
  };
  const snapshot = JSON.stringify(payload);
  if (snapshot === traySnapshot) return;
  traySnapshot = snapshot;
  trayWin.webContents.send("tray-sync", payload);
  // Размеры строк с промежутками соответствуют стилям .tray-popup.
  const rows = sortedPacks.length;
  const frame = 16 + 44 + 37 + 2 * 5; // Отступы, шапка, подвал и интервалы
  const navigation = 36 + 4 * 32 + 9 + 5 * 2; // Открыть, навигация, разделитель и интервалы
  const quickLaunch = rows ? 24 + rows * 38 : 0;
  fitTray(frame + navigation + quickLaunch + (payload.cancellable ? 34 : 0) + (updateVersion ? 39 : 0));
}

function showTrayMenu() {
  if (!trayWin || trayWin.isDestroyed()) return;
  trayAnchor = screen.getCursorScreenPoint();
  trayHeight = 0;
  traySnapshot = "";
  sendTraySync();
  trayWin.show();
  trayWin.focus();
}

function createTray() {
  if (process.env.SHD_TEST_NO_TRAY === "1") return;
  const iconPath = join(__dirname, "../dist/tray.png");
  if (!fs.existsSync(iconPath)) return;
  tray = new Tray(nativeImage.createFromPath(iconPath));
  syncUpdateTrayTooltip();
  tray.on("click", () => {
    if (!win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
  tray.on("right-click", () => showTrayMenu());

  trayWin = new BrowserWindow({
    width: 336,
    height: 290,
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
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      preload: join(__dirname, "preload.cjs"),
    },
  });
  protectWindow(trayWin);
  trayWin.setMenu(null);
  trayWin.webContents.on("did-finish-load", () => {
    traySnapshot = "";
    refreshVisibleTray();
  });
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
  const safeFileName = (
    p.name.replace(/[\\/:*?"<>|]/g, "_").trim() || "ShdwnCraft"
  ).slice(0, 50);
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
    { windowsHide: true, shell: false, timeout: 15000 },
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
      copyAtomic(src, join(dstDir, name));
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

let preset: { key: string; items: any[] } | undefined;
const catalogCacheMs = 300_000;
const detailCache = new Map<string, { time: number; value: any }>();
const compatibilityCache = new Map<string, { time: number; compatible: boolean }>();
type CatalogRef = { source: string; type: string; key: string };

function catalogKey(item: CatalogRef, target?: Pack) {
  return JSON.stringify([item.source, item.type, item.key, target?.mc, target?.loader]);
}

function installedCatalogProjects(target: Pack, versions?:Map<string,string>, mod?: QueueItem) {
  const installed = new Set<string>();
  const manifest = join(folder(target), ".shdwn.json");
  if (!fs.existsSync(manifest)) return installed;
  let records: Record<string, {mr?: string; cf?: number;version?: string;file?: number}>;
  try {
    records = JSON.parse(fs.readFileSync(manifest, "utf8")) || {};
  } catch (error) {
    operationError(error, "catalogManifest");
    return installed;
  }
  for (const [path, ref] of Object.entries(records)) {
    if (!/^(mods|resourcepacks|shaderpacks)[/\\][^/\\:]+$/i.test(path)) continue;
    if (!ref || typeof ref !== "object") continue;
    if (mod) {
      // Для уведомления достаточно проверить файл именно этого проекта.
      if (!/^mods[/\\].+\.jar$/i.test(path) || String(ref[mod.source] ?? "") !== mod.key) continue;
      if (!fs.existsSync(join(folder(target), path))) continue;
      mod.installedFile = basename(path);
      break;
    }
    const file = join(folder(target), path);
    if (!fs.existsSync(file) && !fs.existsSync(file + ".disabled")) continue;
    if (ref.mr && ref.version) versions?.set("mr:"+ref.mr,ref.version);
    if (ref.cf && ref.file) versions?.set("cf:"+ref.cf,String(ref.file));
    if (ref.mr) installed.add("mr:" + ref.mr);
    if (ref.cf) installed.add("cf:" + ref.cf);
  }
  return installed;
}

async function checkCatalogCompatibility(target: Pack, items: CatalogRef[]): Promise<CatalogCheck[]> {
  const installed = installedCatalogProjects(target);
  const pending: number[] = [];
  const now = Date.now();
  const results = items.map<CatalogCheck>((item, index) => {
    const key = catalogKey(item, target);
    const detail = detailCache.get(key);
    const prefix = JSON.stringify([item.source, item.type, item.key]).slice(0, -1) + ",";
    const available = detail && now - detail.time < catalogCacheMs ? detail :
      Array.from(detailCache.entries()).find(([candidate, entry]) =>
        candidate.startsWith(prefix) && now - entry.time < catalogCacheMs)?.[1];
    const evidence = available ? {
      loaders: available.value.loaders,
      gameVersions: available.value.gameVersions,
      versions: (available.value.versions as CatalogVersionEvidence[]).map(version => ({
        loaders: version.loaders, gameVersions: version.gameVersions, available: version.available,
      })),
    } : undefined;
    const result: CatalogCheck = {
      installed: installed.has(item.source + ":" + item.key), compatible: null, evidence,
    };
    if (result.installed) return result;
    if (item.type === "mod" && target.loader === "vanilla") {
      result.compatible = false;
    } else if (detail && now - detail.time < catalogCacheMs && detail.value.compatibilityConfirmed) {
      result.compatible = detail.value.versions.some((version: CatalogVersionEvidence) => version.compatible);
    } else {
      const cached = compatibilityCache.get(key);
      if (cached && now - cached.time < catalogCacheMs) result.compatible = cached.compatible;
      else pending.push(index);
    }
    return result;
  });
  if (pending.length) {
    const compatible: (boolean | null)[] = await worker("projectDetails", {
      mode: "compatibility", pack: target, items: pending.map(index => items[index]),
    }, "", launchInProgress || archiveImportInProgress || queueRunning);
    pending.forEach((index, offset) => {
      const value = compatible[offset];
      results[index].compatible = typeof value === "boolean" ? value : null;
      if (typeof value !== "boolean") return;
      if (compatibilityCache.size >= 500) compatibilityCache.delete(compatibilityCache.keys().next().value!);
      compatibilityCache.set(catalogKey(items[index], target), { time: Date.now(), compatible: value });
    });
  }
  return results;
}
async function execute(cmd: string, a: any): Promise<any> {
  if (cmd === "openUrl") {
    const u = safeWebUrl(a);
    const youtubeVideo = u?.origin === "https://www.youtube.com" &&
      u.pathname === "/watch" && /^\?v=[\w-]{11}$/.test(u.search) && !u.hash;
    ensure(
      u &&
        (youtubeVideo || [
          "modrinth.com",
          "www.curseforge.com",
          "curseforge.com",
          "github.com",
        ].includes(u.hostname) || [...detailCache.values()].some(({value}) =>
          Object.values(value.links || {}).includes(String(a)))),
      "Недопустимый адрес ссылки",
    );
    await shell.openExternal(u.toString());
    return;
  }

  if (cmd === "reorderProfiles") {
    const users = new Map(db.users.map(user => [user.id, user]));
    ensure(Array.isArray(a) && a.length === users.size &&
      new Set(a).size === users.size && a.every(id => users.has(id)),
      "Список профилей изменился. Попробуйте ещё раз.");
    const previous = db.users;
    db.users = (a as string[]).map(id => users.get(id)!);
    try {
      save();
    } catch (error) {
      db.users = previous;
      throw error;
    }
    return;
  }
  if (cmd === "reorderPacks") {
    db.packs = reorderPacks(db.packs, a);
    save();
    return;
  }
  if (cmd === "capturePlayerDefaults")
    return playerFiles(root, folder(), true)
      ? "Настройки сохранены"
      : "В сборке пока нет настроек";
  if (cmd === "pickDataDir" || cmd === "pickExternalLauncherDir") {
    const r = await dialog.showOpenDialog(win, {
      properties: ["openDirectory", "createDirectory"],
    });
    if (r.canceled) return;
    return cmd === "pickDataDir"
      ? (pickedDataDir = r.filePaths[0])
      : describeSharedFolders(scanExternal(r.filePaths[0]), path =>
          worker("inferModProfile", { path }, "", true));
  }
  if (cmd === "setDataDir" || cmd === "resetDataDir") {
    const dest = cmd === "resetDataDir" ? userData : String(a);
    if (dest === root) return;
    ensure(cmd === "resetDataDir" || (dest === pickedDataDir && /^[a-z]:[\\/]/i.test(dest)),
      "Выберите папку через окно выбора.");
    pickedDataDir = undefined;
    ensure(
      !playing &&
        !activeChild &&
        !downloadQueue.some((x) => ["pending", "running"].includes(x.status)),
      "Дождитесь завершения игры и загрузок.",
    );
    if (
      !(await confirm(
        "Перенести игру и сборки?",
        dest + " · После проверки копии удалим прежние игровые файлы.",
      ))
    )
      return;
    movingData = true;
    const original = root;
    try {
      while (true) {
        try {
          const remaining = await migrate(
            root,
            dest,
            () => {
              atomic(storage, JSON.stringify({ dataDir: dest }));
              ({
                root,
                instances,
                backgrounds,
                covers,
                iconsDir,
                skinsDir,
                wardrobeDir,
              } = paths(dest));
            },
            (text) => progress({ text }),
          );
          if (remaining.length) {
            await dialog.showMessageBox(win, {
              type: "warning", title: "Перенос игровых данных",
              message: "Перенос завершён. Часть файлов осталась в прежней папке.",
              detail: original + "\n" + remaining.join(", ") +
                "\n\nПроверьте оставшиеся файлы перед удалением. Они могли измениться во время переноса.",
            }).catch(() => {});
          }
          break;
        } catch (error) {
          if (error instanceof MigrationTargetError) {
            progress({ text: "" });
            const answer = await dialog.showMessageBox(win, {
              type: "warning", title: "Перенос игровых данных",
              message: error.message, detail: "Исходные данные сохранены.",
              buttons: ["Повторить проверку", "Отмена"], defaultId: 0, cancelId: 1,
            });
            if (answer.response !== 0) return;
            continue;
          }
          if (!(error instanceof MigrationAccessError)) throw error;
          progress({ text: "" });
          const paths = error.paths.slice(0, 5).map(path => {
            const dir = path.split(/[\\/]/)[1];
            const pack = db.packs.find(p => (p.dir || p.id) === dir);
            return pack ? pack.name + " — " + path : path;
          });
          if (error.paths.length > 5) paths.push("И ещё " + (error.paths.length - 5));
          const answer = await dialog.showMessageBox(win, {
            type: "warning", title: "Перенос игровых данных",
            message: "Windows не разрешает прочитать игровые данные",
            detail: paths.join("\n") + "\n\nЗакройте игру и проверьте права доступа к этим папкам. Исходные данные сохранены.",
            buttons: ["Повторить проверку", "Отмена"], defaultId: 0, cancelId: 1,
          });
          if (answer.response !== 0) return;
        }
      }
    } finally {
      movingData = false;
      progress({ text: "" });
    }
    return "Игровые данные перенесены";
  }
  if (cmd === "state") return snapshot();
  if (cmd === "featuredModpacks") {
    const source = a?.source === "mr" || a?.source === "cf" ? a.source : "all";
    const cached = featuredCache.get(source);
    if (cached && Date.now() - cached.at < 600_000) return cached.items;
    const items = await worker("featuredModpacks", {source}, "", true);
    if (items?.length) featuredCache.set(source, {at:Date.now(),items});
    return items;
  }
  if (cmd === "updateStatus") return updateState;
  if (cmd === "updateCheck") return checkUpdatesStatus();
  if (cmd === "updateDownload") return downloadUpdateCmd();
  if (cmd === "updateInstall") return installUpdateCmd();

  if (cmd === "detectExternalLaunchers") {
    const result = await detectExternalLaunchers(file => shell.readShortcutLink(file));
    await describeSharedFolders(result.instances, path =>
      worker("inferModProfile", { path }, "", true));
    return result;
  }

  if (cmd === "importExternalLauncher") {
    const srcDir = String(a?.sourceDir || "");
    ensure(
      srcDir && fs.existsSync(srcDir) && fs.lstatSync(srcDir).isDirectory(),
      "Папка сборки не найдена",
    );
    const newId = randomUUID();
    const destDir = join(instances, newId);
    const copyOptions = {
      copyMods: a.copyMods !== false,
      copyWorlds: a.copyWorlds ?? a.includeSaves !== false,
      copyPacks: a.copyPacks !== false,
      copySettings: a.copySettings !== false,
    };
    const report = (payload: Omit<ProgressPayload, "stage">) =>
      progress({ ...payload, stage: "external-import" });
    const previous = db.current;
    let item: Pack | undefined;
    let skippedFiles = 0;
    try {
      report({ text: "Определяем версию игры и загрузчик…", percent: 3 });
      let profile = { mc: a.mc, loader: a.loader, build: a.build || "" };
      if (a.overrideMcVersion || a.overrideLoader) {
        profile = {
          mc: a.overrideMcVersion || profile.mc,
          loader: a.overrideLoader || profile.loader,
          build: profile.build,
        };
      } else if (!profile.mc || !profile.loader || profile.loader === "vanilla" || a.needsVersionInference) {
        const needsVersion = a.needsVersionInference || (profile.mc === "1.21.4" && profile.loader === "vanilla");
        profile = await worker("inferModProfile", {
          path: srcDir, ...profile, mc: needsVersion ? undefined : profile.mc,
        });
      }
      item = validate({
        id: newId,
        name: String(a.customName || a.name || basename(srcDir) || "Импорт").trim().slice(0, 60),
        ...profile,
        ram: 0, java: "", icon: "auto",
      });
      ({ skippedFiles } = await importExternalInstance(srcDir, destDir, copyOptions, report));
      report({ text: "Переносим иконку и обложку…", percent: 96 });
      const [png] = await Promise.all([
        readInstanceIcon(srcDir, decodeArt(512)).catch(() => undefined),
        importCover(item, srcDir, String(a.name || item.name)),
      ]);
      if (png?.length) {
        const name = "icon-" + newId + ".png";
        try {
          writeFileAtomic(join(iconsDir, name), png);
          item.icon = "file:" + name;
        } catch { /* При недоступном кеше используется «Авто». */ }
      }
      registerImported(item, false);
      db.current = newId;
      save();
      report({ text: "Готово", percent: 100 });
    } catch (err) {
      db.current = previous;
      if (item?.cover === "cover-" + newId + ".png")
        await fs.promises.rm(join(covers, item.cover), {force:true}).catch(() => {});
      if (item?.icon === "file:icon-" + newId + ".png")
        await fs.promises.rm(join(iconsDir, item.icon.slice(5)), {force:true}).catch(() => {});
      db.packs = db.packs.filter(pack => pack.id !== newId);
      for (const dir of new Set([destDir, item ? folder(item) : destDir])) {
        await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
      }
      throw err;
    } finally {
      progress({ text: "", stage: "external-import" });
    }
    const skipped = skippedFiles ? ` · Пропущено файлов: ${skippedFiles}` : "";
    return `Сборка «${item.name}» перенесена${skipped}`;
  }

  if (cmd === "setHighPerfGpu") {
    ensure(process.platform === "win32", "Доступно только в Windows");
    const exes = findJavaExecutablesForGpu();
    ensure(
      exes.length > 0,
      "Сначала запустите любую сборку, чтобы лаунчер нашёл Java. Затем закройте игру и нажмите кнопку ещё раз.",
    );
    const regPath = "HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences";
    for (const exe of exes) {
      await execFileAsync(
        "reg.exe",
        [
          "add",
          regPath,
          "/v",
          exe,
          "/t",
          "REG_SZ",
          "/d",
          "GpuPreference=2;",
          "/f",
        ],
        { windowsHide: true, shell: false, timeout: 10000 },
      );
    }
    return `Приоритет мощной видеокарты сохранён в Windows. Если Minecraft уже открыт, перезапустите игру.`;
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
    ensure(
      copied > 0,
      "В выбранной сборке ещё нет сохранённого управления или серверов",
    );
    return `Перенесено файлов настроек: ${copied}`;
  }

  if (cmd === "wardrobeList") {
    const list = loadWardrobe(wardrobeDir);
    return list.map((w) => ({
      ...w,
      url: `shd-local://wardrobe/${encodeURIComponent(w.file)}`,
      headUrl: w.headFile
        ? `shd-local://wardrobe/${encodeURIComponent(w.headFile)}`
        : undefined,
    }));
  }

  if (cmd === "wardrobeSaveCurrent") {
    const dataUrl = String(a?.dataUrl || "");
    ensure(
      dataUrl.startsWith("data:image/png;base64,") && dataUrl.length < 250000,
      "Некорректный PNG",
    );
    const pngBuf = Buffer.from(dataUrl.split(",")[1], "base64");
    const headPng = extractSkinHeadPng(pngBuf, nativeImage);
    const item = addWardrobeSkin(
      wardrobeDir,
      String(a?.name || "Мой скин"),
      pngBuf,
      headPng,
      !!a?.slim,
      "studio",
    );
    return {
      ...item,
      url: `shd-local://wardrobe/${encodeURIComponent(item.file)}`,
      headUrl: item.headFile
        ? `shd-local://wardrobe/${encodeURIComponent(item.headFile)}`
        : undefined,
    };
  }

  if (cmd === "wardrobeAddFile") {
    let paths: string[] = Array.isArray(a?.paths)
      ? a.paths.filter((x: unknown) => typeof x === "string")
      : [];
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
      if (!fs.existsSync(filePath) || !fs.lstatSync(filePath).isFile())
        continue;
      const buf = fs.readFileSync(filePath);
      const img = nativeImage.createFromBuffer(buf);
      const sz = img.getSize();
      ensure(
        sz.width === 64 && (sz.height === 64 || sz.height === 32),
        `Файл ${basename(filePath)} должен быть 64×64 или 64×32 PNG`,
      );
      const headPng = extractSkinHeadPng(buf, nativeImage);
      addWardrobeSkin(
        wardrobeDir,
        basename(filePath, ".png"),
        buf,
        headPng,
        false,
        "file",
      );
      added++;
    }
    ensure(added > 0, "Не выбрано корректных PNG-скинов");
    return `Добавлено в гардероб: ${added}`;
  }

  if (cmd === "wardrobeAddByNick") {
    const nick = localName(String(a?.nick || ""));
    let png = await fetchSkinPng({
      id: "nick:" + nick,
      name: nick,
      kind: "Microsoft",
    });
    if (!png) {
      png = await fetchSkinPng({
        id: "ely:" + nick,
        name: nick,
        kind: "Ely.by",
      });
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

  if (cmd === "gameSkin") {
    const user = db.users.find(u => u.id === db.active);
    ensure(user, "Сначала выберите профиль.");
    const own = join(skinsDir, skinCacheKey(user) + ".png");
    if (a?.mode === "share") {
      ensure(fs.existsSync(own), "Сначала наденьте скин из гардероба.");
      const result = await dialog.showSaveDialog(win, {
        defaultPath: localName(user.name) + ".png", filters:[{name:"Скин PNG", extensions:["png"]}],
      });
      if (!result.filePath) return;
      writeFileAtomic(result.filePath, fs.readFileSync(own));
      return "Отправьте PNG другу и укажите ваш игровой ник.";
    }
    const target = pack(a?.packId);
    ensure(target.loader !== "vanilla", "Выберите сборку Fabric, Forge, NeoForge или Quilt.");
    ensure(!playing, "Закройте Minecraft перед изменением скинов.");
    const base = folder(target);
    const mode = a?.mode;
    ensure(["enable","friend","ely"].includes(mode));
    const nick = mode === "enable" ? "" : localName(String(a.nick || ""));
    let image: Buffer | undefined;
    if (mode === "friend") {
      const result = await dialog.showOpenDialog(win, {properties:["openFile"], filters:[{name:"Скин PNG", extensions:["png"]}]});
      if (!result.filePaths[0]) return;
      const file = result.filePaths[0];
      const st = fs.lstatSync(file);
      ensure(st.isFile() && st.size <= 1024*1024, "Выберите PNG до 1 МБ.");
      image = fs.readFileSync(file);
    } else if (mode === "ely") {
      image = await fetchSkinPng({kind:"Ely.by",name:nick,id:"ely:"+nick}) || undefined;
      ensure(image, "Не удалось получить публичный скин Ely.by по этому нику.");
    }
    if (image) {
      ensure(isValidPngBuffer(image), "Выберите PNG со скином.");
      const size = nativeImage.createFromBuffer(image).getSize();
      ensure(size.width === 64 && [32,64].includes(size.height), "Нужен скин 64×64 или 64×32.");
    }
    const mods = files(target, "mods");
    const loader = mods.find(name => /^customskinloader(?:[_. -]|$)/i.test(name));
    ensure(!loader?.endsWith(".disabled"), "Включите CustomSkinLoader в списке модов.");
    if (!loader) {
      if (!await confirm("Установить CustomSkinLoader?", "В сборку «"+target.name+"» будет добавлен мод с Modrinth. Он проверяет скины игроков по никам через внешние сервисы.")) return;
      await worker("install", {pack:target, source:"mr", key:"idMHQ4n2", type:"mod"});
      modMetaCache.delete(target.id);
    }
    enableGameSkins(base);
    if (image) {
      putGameSkin(base, nick, image);
      return "Скин для "+nick+" добавлен в «"+target.name+"». Запустите игру заново.";
    }
    const player = db.users.find(u => u.id === target.accountId) || user;
    const file = join(skinsDir, skinCacheKey(player) + ".png");
    if (player.kind !== "Microsoft" && fs.existsSync(file)) putGameSkin(base, player.name, fs.readFileSync(file));
    return "Скины включены в «"+target.name+"». Профиль для запуска — "+player.name+".";
  }

  if (cmd === "wardrobeWear") {
    let skinName = "Свой скин";
    let pngBuf: Buffer | null = null;
    if (a?.id) {
      const item = loadWardrobe(wardrobeDir).find((x) => x.id === a.id);
      ensure(item, "Скин не найден в гардеробе");
      skinName = item.name;
      pngBuf = fs.readFileSync(join(wardrobeDir, item.file));
    } else if (
      typeof a?.dataUrl === "string" &&
      a.dataUrl.startsWith("data:image/png;base64,")
    ) {
      pngBuf = Buffer.from(a.dataUrl.split(",")[1], "base64");
    }
    ensure(pngBuf, "Не передан скин");
    const u = applySkinPngToActiveUser(pngBuf);
    u.skinName = skinName;
    save();
    return u.kind !== "Microsoft"
      ? `Скин применён к профилю ${u.name}. Для игры включите «Скины в игре» в гардеробе.`
      : `Скин сохранён в профиле ${u.name} (для серверов также загрузите PNG в личный кабинет ${u.kind})`;
  }

  if (cmd === "catalogCompatibility") {
    ensure(Array.isArray(a.items) && a.items.length <= 100, "Выберите до 100 проектов");
    const target = pack(a.packId);
    if (a.recommend) {
      const installed = installedCatalogProjects(target);
      const choices = await worker("projectDetails",{mode:"recommend",pack:target,items:a.items},"",true);
      return a.items.map((item:CatalogRef,index:number)=>({
        installed:installed.has(item.source+":"+item.key),
        compatible:choices[index] === null ? null : !!choices[index],
        choice:choices[index] || undefined
      }));
    }
    return checkCatalogCompatibility(target, a.items);
  }
  if (cmd === "catalogChanges") {
    ensure(Array.isArray(a.ids) && a.ids.length <= 5 && /^\d+$/.test(a.key));
    return worker("projectDetails", {mode: "changelog", key: a.key, ids: a.ids}, "", queueRunning || launchInProgress || archiveImportInProgress);
  }
  if (cmd === "getCatalogProjectDetails") {
    const p =
      a.type === "modpack" ? undefined : a.packId ? pack(a.packId) : undefined;
    const request = { source: a.source, type: a.type, key: a.key, pack: p };
    const key = catalogKey(a, p);
    const versions = new Map<string,string>();
    const installed = p ? installedCatalogProjects(p,versions).has(a.source + ":" + a.key) : false;
    const installedVersion = versions.get(a.source + ":" + a.key);
    const cached = detailCache.get(key);
    if (cached && Date.now() - cached.time < catalogCacheMs) return { ...cached.value, installed, installedVersion };
    const value = await worker("projectDetails", request, "", true);
    if (detailCache.size >= 40)
      detailCache.delete(detailCache.keys().next().value!);
    detailCache.set(key, { time: Date.now(), value });
    return { ...value, installed, installedVersion };
  }
  if (cmd === "catalog:pause-download" || cmd === "catalog:resume-download") {
    const gate = catalogGate;
    if (!gate?.item.canPause || gate.item.id !== a || cancelled) return;
    gate.item.isPaused = cmd === "catalog:pause-download";
    if (!gate.item.isPaused) gate.release?.(true);
    emitQueue();
    return;
  }
  if (cmd === "enqueueBatch") {
    const target = pack(a.packId);
    ensure(
      Array.isArray(a.items) && a.items.length <= 100,
      "Выберите до 100 проектов",
    );
    const pending = new Map<string, QueueItem>();
    const installed = installedCatalogProjects(target);
    for (const x of a.items) {
      ensure(
        ["mr", "cf"].includes(x.source) &&
          ["mod", "resourcepack", "shader"].includes(x.type) &&
          /^[a-zA-Z0-9_-]{1,100}$/.test(x.key),
      );
      if (x.type === "mod" && target.loader === "vanilla") continue;
      const key = String(x.key);
      if (installed.has(x.source + ":" + key)) continue;
      if (
        downloadQueue.some(
          (q) =>
            q.packId === target.id &&
            q.source === x.source &&
            q.key === key &&
            ["pending", "running"].includes(q.status),
        )
      )
        continue;
      pending.set(x.source + ":" + key, {
        id: randomUUID(),
        packId: target.id,
        source: x.source,
        key,
        type: x.type,
        name: String(x.name).slice(0, 60),
        versionId: x.versionId ? String(x.versionId) : undefined,
        batch: true,
        status: "pending",
      });
    }
    if (pending.size) {
      const jobs = [...pending.values()];
      const eligibility = await checkCatalogCompatibility(target, jobs);
      jobs.forEach((job, index) => {
        if (eligibility[index].compatible !== true || eligibility[index].installed)
          pending.delete(job.source + ":" + job.key);
      });
    }
    if (!pending.size) return "Подходящие файлы уже установлены, стоят в очереди или недоступны";
    if (
      !(await confirm(
        "Установить в «" + target.name + "»?",
        [...pending.values()].map((x) => x.name).join("\n") +
          "\nДобавим необходимые библиотеки. Устанавливайте моды только из проверенных источников.",
      ))
    )
      return;
    const batchId = randomUUID();
    for (const job of pending.values()) job.batchId = batchId;
    downloadQueue.push(...pending.values());
    emitQueue();
    void processQueue();
    return "Добавлено в очередь";
  }
  if (cmd === "enqueue") {
    ensure(
      ["mr", "cf"].includes(a?.source) &&
        ["mod", "modpack", "resourcepack", "shader"].includes(a?.type),
    );
    const targetPack = a.type === "modpack" ? undefined : pack(a.packId);
    if (downloadQueue.some(q=>q.packId===targetPack?.id && q.source===a.source &&
        q.key===String(a.key) && ["pending","running"].includes(q.status)))
      return "Уже в очереди";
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
      versionId: a.versionId,
      packId: targetPack?.id,
      cover: a.type === "modpack" ? safeCoverUrl(a.cover) : undefined,
      icon: a.type === "modpack" ? safePackIcon(a.icon) : undefined,
      status: "pending",
    });
    emitQueue();
    void processQueue();
    const message = "Добавлено в очередь загрузки";
    return a.withReceipt ? {message, queued:true} : message;
  }

  if (cmd === "retryQueue") {
    const failed = downloadQueue.find(
      (x) => x.id === a && x.status === "error",
    );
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

  async function installModFiles(
    p: Pack,
    rawPaths: string[],
    backupReason: string,
  ): Promise<{ added: string[]; rejected: { name: string; reason: string }[] }> {
    ensure(
      p.loader !== "vanilla",
      "На сборку Vanilla нельзя установить моды — смените загрузчик на Forge, Fabric, NeoForge или Quilt в настройках сборки",
    );
    const dir = join(folder(p), "mods");
    fs.mkdirSync(dir, { recursive: true });
    const seen = new Set<string>();
    const toCheck: string[] = [];
    const rejected: { name: string; reason: string }[] = [];

    for (const raw of rawPaths) {
      if (typeof raw !== "string" || !raw) continue;
      const name = basename(raw);
      const low = name.toLowerCase();
      if (!low.endsWith(".jar") || !fs.existsSync(raw) || !fs.lstatSync(raw).isFile()) {
        rejected.push({
          name,
          reason: `Файл «${name}» не является .jar-модом Minecraft`,
        });
        continue;
      }
      if (seen.has(low)) continue;
      seen.add(low);
      if (fs.existsSync(join(dir, name)) || fs.existsSync(join(dir, name + ".disabled"))) {
        rejected.push({
          name,
          reason: `Файл уже есть в сборке: ${name}`,
        });
        continue;
      }
      toCheck.push(raw);
    }

    const validPaths: string[] = [];
    if (toCheck.length > 0) {
      const checked = (await worker("validateModFiles", {
        pack: p,
        paths: toCheck,
      })) as Array<{ path: string; name: string; ok: boolean; reason?: string }>;
      for (const item of checked || []) {
        if (item.ok) {
          validPaths.push(item.path);
        } else {
          rejected.push({
            name: item.name || basename(item.path),
            reason: item.reason || `Файл «${item.name || basename(item.path)}» несовместим`,
          });
        }
      }
    }

    const added: string[] = [];
    if (validPaths.length > 0) {
      backup(p, backupReason);
      const written: string[] = [];
      try {
        for (const source of validPaths) {
          const name = basename(source);
          const target = join(dir, name);
          const tmp = target + "." + randomUUID() + ".tmp";
          try {
            await fs.promises.copyFile(source, tmp, fs.constants.COPYFILE_EXCL);
            ensure(!fs.existsSync(target), "Файл уже есть в сборке");
            fs.renameSync(tmp, target);
          } finally {
            fs.rmSync(tmp, { force: true });
          }
          written.push(target);
          added.push(name);
        }
      } catch (err) {
        for (const dest of written) fs.rmSync(dest, { force: true });
        throw err;
      }
      modMetaCache.delete(p.id);
    }
    return { added, rejected };
  }

  if (cmd === "dropFiles") {
    const p = pack();
    const dirName = String(a?.dir || "");
    const rawPaths: string[] = Array.isArray(a?.paths) ? a.paths : [];
    ensure(
      types.includes(dirName) && rawPaths.length > 0 && rawPaths.length <= 50,
    );
    if (dirName === "mods") {
      return await installModFiles(p, rawPaths, "Перед добавлением перетащенных модов");
    }
    const ext = ".zip";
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
    const written: string[] = [];
    try {
      for (const source of validPaths) {
        const target = join(dir, basename(source));
        const tmp = target + "." + randomUUID() + ".tmp";
        try {
          await fs.promises.copyFile(source, tmp, fs.constants.COPYFILE_EXCL);
          ensure(!fs.existsSync(target), "Файл уже есть в сборке");
          fs.renameSync(tmp, target);
        } finally {
          fs.rmSync(tmp, { force: true });
        }
        written.push(target);
      }
    } catch (err) {
      for (const dest of written) fs.rmSync(dest, { force: true });
      throw err;
    }
    return "Добавлено файлов: " + written.length;
  }

  if (cmd === "manualFile") {
    const p = pack();
    ensure(types.includes(a));
    ensure(
      a !== "mods" || p.loader !== "vanilla",
      "На сборку Vanilla нельзя установить моды — смените загрузчик на Forge, Fabric, NeoForge или Quilt в настройках сборки",
    );
    const ext = a === "mods" ? "jar" : "zip";
    const selected = await dialog.showOpenDialog(win, {
      properties: ["openFile", "multiSelections"],
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    if (selected.canceled) return;
    if (a === "mods") {
      return await installModFiles(p, selected.filePaths, "Перед добавлением файла мода");
    }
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
    const written: string[] = [];
    try {
      for (const source of selected.filePaths) {
        const target = join(dir, basename(source));
        const tmp = target + "." + randomUUID() + ".tmp";
        try {
          await fs.promises.copyFile(source, tmp, fs.constants.COPYFILE_EXCL);
          ensure(!fs.existsSync(target), "Файл уже есть в сборке");
          fs.renameSync(tmp, target);
        } finally {
          fs.rmSync(tmp, { force: true });
        }
        written.push(target);
      }
    } catch (err) {
      for (const dest of written) fs.rmSync(dest, { force: true });
      throw err;
    }
    return "Добавлено файлов: " + written.length;
  }

  if (cmd === "clone") {
    const packId =
      typeof a === "object" && a
        ? a.packId
        : typeof a === "string"
          ? a
          : undefined;
    const mode = typeof a === "object" && a?.mode ? a.mode : "no-worlds";
    const from = pack(packId),
      next: Pack = {
        ...from,
        id: randomUUID(),
        name: from.name.slice(0, 50) + " · копия",
        playTime: 0,
        lastPlayed: undefined,
      };
    next.dir = newDir(next.name);
    const target = folder(next);
    fs.mkdirSync(target, { recursive: false });
    const copyList =
      mode === "full"
        ? [
            ...types,
            "saves",
            "config",
            "defaultconfigs",
            "options.txt",
            "servers.dat",
            ".shdwn.json",
          ]
        : mode === "mods-only"
          ? [
              "mods",
              "config",
              "defaultconfigs",
              "options.txt",
              "servers.dat",
              ".shdwn.json",
            ]
          : [
              ...types,
              "config",
              "defaultconfigs",
              "options.txt",
              "servers.dat",
              ".shdwn.json",
            ];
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
      for (const dir of types)
        fs.mkdirSync(join(target, dir), { recursive: true });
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
    if (a.defaultRam !== undefined) {
      ensure(Number.isInteger(a.defaultRam) && (a.defaultRam === 0 ||
        (a.defaultRam >= 1024 && a.defaultRam <= ramLimit(mb) && a.defaultRam < mb)),
        `Укажите от 1024 до ${ramLimit(mb)} МБ или выберите «Авто»`);
    }
    if (a.defaultJava !== undefined) {
      ensure(typeof a.defaultJava === "string" && allowedJava(a.defaultJava, db.defaultJava),
        "Выберите java.exe через окно выбора.");
    }
    for (const key of versionFilterKeys) {
      if (typeof a[key] === "boolean") db[key] = a[key];
    }
    if (a.accentMode !== undefined) {
      ensure(["solid", "gradient", "skin"].includes(a.accentMode));
      db.accentMode = a.accentMode;
    }
    if (a.accentEnd !== undefined) {
      ensure(typeof a.accentEnd === "string" && /^#[a-f0-9]{6}$/i.test(a.accentEnd));
      db.accentEnd = a.accentEnd;
    }
    if (a.color !== undefined) {
      ensure(/^#[\da-f]{6}$/i.test(a.color));
      db.color = a.color;
    }
    if (a.theme !== undefined) {
      ensure(themes.includes(a.theme as ThemeId));
      db.theme = a.theme;
    }
    if (typeof a.rememberPlayerDefaults === "boolean")
      db.rememberPlayerDefaults = a.rememberPlayerDefaults;
    if (a.shortcuts !== undefined) db.shortcuts = bindings(a.shortcuts);
    if (a.profileTheme !== undefined) {
      const theme = readProfileTheme(a.profileTheme);
      ensure(theme,"Проверьте цвет фона профиля");
      db.profileTheme = theme;
    }
    if ([0,100,110,125,150,175,200].includes(a.uiScale)) {
      db.uiScale = a.uiScale;
      applyWindowScale();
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
    if (a.defaultRam !== undefined) db.defaultRam = a.defaultRam;
    if (a.defaultJava !== undefined) db.defaultJava = a.defaultJava;
    if (a.discordRpc !== undefined) {
      db.discordRpc = !!a.discordRpc;
      configureDiscord();
    }
    if (a.adaptiveGlow !== undefined) db.adaptiveGlow = !!a.adaptiveGlow;
    if (a.density === "default" || a.density === "compact") {
      db.density = a.density;
    }
    if (a.fontStyle === "sans" || a.fontStyle === "gaming") {
      db.fontStyle = a.fontStyle;
    }
    if (
      a.memoryMode === "auto" ||
      a.memoryMode === "large" ||
      a.memoryMode === "smooth"
    ) {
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
    copyAtomic(src, join(backgrounds, name));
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
    copyAtomic(src, join(iconsDir, name));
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
    copyAtomic(src, join(covers, name));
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
    ensure(/^[a-z]:[\\/]/i.test(file) && basename(file).toLowerCase() === "java.exe" &&
      fs.statSync(file).isFile(), "Выберите локальный файл java.exe");
    if (pickedJava.size >= 30) pickedJava.delete(pickedJava.keys().next().value!);
    pickedJava.add(file);
    return file;
  }

  if (cmd === "pack") {
    const old = a.id ? pack(a.id) : null;
    ensure(!old || old.id === a.id);
    const icon = safePackIcon(a.icon || old?.icon || "auto");
    const p = validate({
      id: old?.id || randomUUID(),
      name: String(a.name || "").trim(),
      mc: String(a.mc || ""),
      loader: String(a.loader || "vanilla"),
      build: String(a.build || "").trim(),
      icon,
      iconColor: normalizePackIconColor(
        a.iconColor === undefined && icon === old?.icon ? old?.iconColor : a.iconColor,
      ),
      ram: Number(a.ram || 0),
      java: String(a.java || ""),
      favorite: old?.favorite ?? false,
      lastPlayed: old?.lastPlayed,
      playTime: old?.playTime ?? 0,
      jvmArgs: String(a.jvmArgs || "").trim(),
      windowWidth: Number(a.windowWidth || 0),
      windowHeight: Number(a.windowHeight || 0),
      catalogProject: old?.catalogProject,
      cover: old?.cover || safeCoverUrl(a.cover),
      accountId:
        typeof a.accountId === "string" &&
        db.users.some((u) => u.id === a.accountId)
          ? a.accountId
          : "",
    });
    ensure(allowedJava(p.java, old?.java || ""), "Выберите java.exe через окно выбора.");
    ensure(p.ram <= ramLimit(mb) && p.ram < mb, "Оставьте свободную память для Windows");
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
    const previous = old ? { ...old } : null,
      current = db.current;
    p.dir = old ? old.dir : newDir(p.name);
    const moved =
      old &&
      old.name !== p.name &&
      playingPackId !== p.id &&
      fs.existsSync(folder(old));
    if (moved) {
      p.dir = newDir(p.name);
      fs.renameSync(folder(old), folder(p));
    }
    try {
      for (const dir of [...types, "saves", "config"])
        fs.mkdirSync(join(folder(p), dir), { recursive: true });
      if (old) Object.assign(old, p);
      else db.packs.push(p);
      db.current = p.id;
      if (
        typeof a.copyFromPackId === "string" &&
        a.copyFromPackId &&
        a.copyFromPackId !== p.id
      ) {
        try {
          copyPackControlAndServers(a.copyFromPackId, p.id);
        } catch {
          // ignore if source has no prefs
        }
      }
      if (!old && db.rememberPlayerDefaults !== false)
        playerFiles(root, folder(p), false);
      save();
    } catch (e) {
      db.current = current;
      if (old && previous) {
        Object.assign(old, previous, { dir: previous.dir });
        if (moved) fs.renameSync(folder(p), folder(previous));
      } else db.packs = db.packs.filter((x) => x.id !== p.id);
      throw e;
    }
    return "Сборка сохранена";
  }

  if (cmd === "select") {
    ensure(db.packs.some((x) => x.id === a));
    db.current = a;
    save();
    return [...installedCatalogProjects(pack(a))];
  }

  if (cmd === "offline" || cmd === "auth") {
    let user: User;
    let secret = "";
    if (cmd === "offline") {
      const name = localName(a);
      user = { kind: "Локальный", name, id: "local:" + name.toLowerCase() };
    } else {
      ensure(["Microsoft", "Ely.by"].includes(a));
      if (a === "Microsoft")
        ensure(configured("SHD_MSA_ID"), "В этой сборке лаунчера вход через Microsoft не настроен. Можно добавить локальный профиль.");
      const r = await worker("auth", { kind: a });
      user = { name: r.name, id: a + ":" + r.id, kind: a };
      secret = r.refresh;
      ensure(secret);
    }
    if (secret) seal(user.id, secret);
    const index = db.users.findIndex(existing => existing.id === user.id);
    if (index === -1) db.users.push(user);
    else db.users[index] = { ...db.users[index], ...user };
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

  if (cmd === "copyAndOpenAuth") {
    const code = String(a?.code || "").trim();
    const rawUrl = String(a?.url || "https://www.microsoft.com/link").trim();
    ensure(code.length >= 1 && code.length <= 32, "Некорректный код входа");
    const u = safeWebUrl(rawUrl);
    ensure(
      u?.protocol === "https:" &&
        ["www.microsoft.com", "microsoft.com", "login.microsoftonline.com"].includes(
          u.host,
        ),
      "Недопустимый адрес авторизации",
    );
    clipboard.writeText(code);
    void shell.openExternal(u.toString());
    return "Код скопирован, открываем сайт Microsoft…";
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
      writeFileAtomic(r.filePath, Buffer.from(a.split(",")[1], "base64"));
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
    const tempBytes = cacheFiles(root).reduce((sum, file) => sum + file.size, 0);
    return { gameBytes, backupsBytes, tempBytes, packs };
  }

  if (cmd === "cleanCache") {
    let freedBytes = 0;
    for (const file of cacheFiles(root)) {
      fs.unlinkSync(file.path);
      freedBytes += file.size;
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
    ensure(
      path && fs.existsSync(path) && fs.lstatSync(path).isFile(),
      "Файл сборки не найден",
    );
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
    await importCover(item, folder(item), item.name);
    registerImported(item);
    db.current = newId;
    save();
    const message = "Добавлено: " + item.name +
      (r.skipped ? " · Пропущено неподдерживаемых файлов: " + r.skipped : "");
    return a.withTarget ? {message, packId:newId} : message;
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
        (["mr", "cf"].includes(a.source) || (cmd === "search" && a.source === "all")) &&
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
      versionId: a?.versionId,
      query: a?.query,
      type: a?.type,
      page: a?.page,
      category: a?.category,
      sort: a?.sort,
      compatibleOnly: a?.compatibleOnly !== false,
      pack: p,
      newId,
      path,
    }, "", cmd === "search" || ((launchInProgress || archiveImportInProgress || queueRunning) && cmd === "projectInfo"));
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
    await importCover(item, folder(item), item.name);
    registerImported(item);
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
    const full = resolveShotPath(
      String(a?.packId || ""),
      String(a?.file || ""),
    );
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
    const full = resolveShotPath(
      String(a?.packId || ""),
      String(a?.file || ""),
    );
    ensure(fs.existsSync(full), "Скриншот не найден");
    shell.showItemInFolder(full);
    return;
  }

  if (cmd === "deleteScreenshot") {
    const full = resolveShotPath(
      String(a?.packId || ""),
      String(a?.file || ""),
    );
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
    const full = resolveShotPath(
      String(a?.packId || ""),
      String(a?.file || ""),
    );
    ensure(fs.existsSync(full), "Скриншот не найден");
    const target = pack(a?.targetPackId || a?.packId);
    const ext = extname(full).toLowerCase() || ".png";
    fs.mkdirSync(covers, { recursive: true });
    const name = `cover-${target.id.slice(0, 8)}-${randomUUID().slice(0, 6)}${ext}`;
    copyAtomic(full, join(covers, name));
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

  const p = pack(cmd === "play" ? a?.packId : undefined),
    base = folder(p);

  switch (cmd) {
    case "files":
      return files(p, a);
    case "worlds":
      return listWorlds(p);
    case "openWorld": {
      const name = String(a || "");
      ensure(
        name &&
          !name.includes("/") &&
          !name.includes("\\") &&
          !name.includes(".."),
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
        name &&
          !name.includes("/") &&
          !name.includes("\\") &&
          !name.includes(".."),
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
        name &&
          !name.includes("/") &&
          !name.includes("\\") &&
          !name.includes(".."),
      );
      const levelDat = join(base, "saves", name, "level.dat");
      ensure(fs.existsSync(levelDat), "Файл сохранения level.dat не найден");
      const seed = extractWorldSeed(fs.readFileSync(levelDat));
      ensure(seed !== null, "Не удалось прочитать сид мира");
      if (a?.copy === true) clipboard.writeText(String(seed));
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
    case "optimizationPreset": {
      const items = await worker("optimizationPreset", { pack: p });
      preset = { key: JSON.stringify([p.id, p.mc, p.loader]), items };
      return items;
    }
    case "installOptimization": {
      const keys: string[] = Array.isArray(a) ? a : [];
      const choices =
        preset?.key === JSON.stringify([p.id, p.mc, p.loader])
          ? preset.items
          : [];
      preset = undefined;
      const selected = choices.filter(
        (x) => keys.includes(x.key) && !x.installed,
      );
      ensure(
        selected.length === keys.length,
        "Список модов изменился. Выберите их ещё раз.",
      );
      ensure(keys.length > 0, "Выберите хотя бы один мод");
      if (
        !(await confirm(
          "Установить моды оптимизации?",
          selected.map((x) => x.name + " — " + x.desc).join("\n") +
            "\nПеред установкой сохраним копию миров.",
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
      ensure(!a?.packId || a.packId === p.id, "Выберите сборку заново.");
      return checkPackMods(p, a?.automatic === true);
    case "updateMods": {
      ensure(!playing, "Закройте Minecraft перед обновлением модов.");
      const list = Array.isArray(a) ? a : [];
      ensure(list.length > 0, "Выберите моды для обновления");
      if (
        !(await confirm(
          "Обновить выбранные моды?",
          `Количество: ${list.length}. Предыдущая версия модов сохранится для отката, а миры будут скопированы.`,
        ))
      )
        return;
      progress({text:"Сохраняем резервную копию…",stage:"mod-update"});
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
      ensure(
        list.some((x) => x.id === a),
        "Копия не найдена",
      );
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
        fs.readdirSync(modsPath).some((n) => /\.(jar|jar\.disabled)$/i.test(n));
      if (!hasJars) return {};
      const sig = modsDirSignature(p);
      const cached = modMetaCache.get(p.id);
      if (cached && cached.sig === sig) return cached.files;
      const res = await worker("inspectMods", { pack: p }, "", launchInProgress || archiveImportInProgress || queueRunning);
      const fileMap =
        res &&
        typeof res === "object" &&
        res.files &&
        typeof res.files === "object"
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
      ensure(
        ["mr", "cf"].includes(source) && projectId && versionId,
        "Укажите версию мода",
      );
      backup(p, "Перед сменой версии мода");
      modMetaCache.delete(p.id);
      return worker("switchModVersion", {
        source,
        projectId,
        versionId,
        pack: p,
      });
    }
    case "export": {
      const mode = a?.mode === "full" ? "full" : "light";
      const safeName = p.name.replace(/[\\/:*?"<>|]/g, "_") || "ShdwnCraft";
      const ext = mode === "full" ? "zip" : "shdwn";
      const r = await dialog.showSaveDialog(win, {
        defaultPath: `${safeName}${mode === "full" ? "-full" : ""}.${ext}`,
        filters: [
          {
            name:
              mode === "full"
                ? "Полный архив сборки"
                : "Лёгкий манифест ShdwnCraft",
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
          : openVault(user.id);
      const startedAt = new Date().toISOString();
      const t0 = Date.now();
      let exitCode = 0;
      let summary = "Успешный выход";
      const effRam = Math.min(p.ram || db.defaultRam || ram(p), ramLimit(mb));
      ensure(effRam < mb, "Недостаточно свободной памяти для запуска игры");
      if (user.kind === "Microsoft")
        ensure(configured("SHD_MSA_ID"), "В этой сборке лаунчера вход через Microsoft не настроен. Выберите другой профиль.");
      const effPack = {
        ...p,
        ram: effRam,
        java: p.java || db.defaultJava || "",
      };
      if (user.kind !== "Microsoft" && p.loader !== "vanilla") {
        try {
          const file = join(skinsDir, skinCacheKey(user) + ".png");
          if (fs.existsSync(file) && gameSkinsEnabled(base)) putGameSkin(base,user.name,fs.readFileSync(file));
        } catch { pushConsole("Не удалось подготовить скин. Проверьте папку CustomSkinLoader."); }
      }
      const detach = db.launchAction === "quit";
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
            presenceDir: userData,
            rememberPlayerDefaults: db.rememberPlayerDefaults !== false,
            detach,
          },
          user.id,
        );
        return res;
      } catch (err) {
        exitCode = err instanceof CrashError ? 1 : -1;
        summary = humanizeError(err, "play");
        throw err;
      } finally {
        if (
          cmd === "play" &&
          !detach &&
          exitCode !== -1 &&
          db.rememberPlayerDefaults !== false
        )
          try {
            playerFiles(root, folder(p), true);
          } catch (e) {
            console.warn(e);
          }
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
            userId: user.id,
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
    launchInProgress = true;
    void execute("play", undefined)
      .catch(() => {
        if (win && !win.isDestroyed()) {
          win.show();
          win.focus();
        }
      })
      .finally(() => {
        busy = false;
        launchInProgress = false;
        if (!queueRunning) trayProgress = undefined;
        refreshVisibleTray();
      });
  };

  app.on("second-instance", (_e, argv) => {
    discord.refreshPlaying();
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
  app.on("before-quit", (event) => {
    if (movingData) {
      event.preventDefault();
      isQuitting = false;
      if (win && !win.isDestroyed()) {
        win.show();
        win.focus();
      }
      return;
    }
    isQuitting = true;
    cancelled = true;
    killActiveChild();
    stopRestoredGame?.();
    discord.dispose();
    tray?.destroy();
    tray = null;
  });
  app
    .whenReady()
    .then(() => {
      ({
        root,
        instances,
        backgrounds,
        covers,
        iconsDir,
        skinsDir,
        wardrobeDir,
      } = paths(getDataDir()));
      fs.mkdirSync(instances, { recursive: true });
      fs.mkdirSync(backgrounds, { recursive: true });
      fs.mkdirSync(covers, { recursive: true });
      fs.mkdirSync(iconsDir, { recursive: true });
      fs.mkdirSync(skinsDir, { recursive: true });
      fs.mkdirSync(wardrobeDir, { recursive: true });

      function localImage(base: string, path: string) {
        if (!fs.existsSync(path) || !fs.lstatSync(path).isFile()) return undefined;
        const target = fs.realpathSync(path);
        const rel = relative(fs.realpathSync(base), target);
        if (!rel || rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) return undefined;
        return target;
      }
      protocol.handle("shd-local", async (request) => {
        if (request.method !== "GET") return new Response("Forbidden", {status: 403});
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
            if (!/\.(?:png|jpe?g|webp|gif|bmp)$/i.test(name)) return new Response("Forbidden", {status: 403});
            const target = localImage(dir, join(dir, name));
            if (!target) {
              return new Response("Not found", { status: 404 });
            }
            const r = await net.fetch(pathToFileURL(target).toString());
            const headers = new Headers(r.headers);
            const origin = request.headers.get("Origin");
            if (origin === "null" || origin === "file://") headers.set("Access-Control-Allow-Origin", origin);
            headers.set("X-Content-Type-Options", "nosniff");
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
            if (parts.length !== 2)
              return new Response("Not found", { status: 404 });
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
            const saves = join(folder(pack(packId)), "saves");
            const target = localImage(saves, join(saves, worldName, "icon.png"));
            if (!target) return new Response("Not found", { status: 404 });
            return net.fetch(pathToFileURL(target).toString());
          }
          if (u.host === "shot") {
            const parts = u.pathname.replace(/^\/+/, "").split("/");
            if (parts.length !== 2) {
              return new Response("Not found", { status: 404 });
            }
            const packId = decodeURIComponent(parts[0]);
            const file = decodeURIComponent(parts[1]);
            const instance = folder(pack(packId));
            const target = localImage(instance, resolveShotPath(packId, file));
            if (!target) {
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
        if (updateState.status !== "downloading") return;
        const percent = Math.max(0, Math.min(100, info.percent));
        updateState.percent = percent;
        progress({
          text: "Загрузка обновления…",
          stage: "update",
          unit: "bytes",
          current: info.transferred,
          total: info.total,
          percent,
          speed: info.bytesPerSecond,
        });
      });

      autoUpdater.on("error", () => {
        if (!installingUpdate) return;
        installingUpdate = false;
        isQuitting = false;
        setUpdateState({
          ...updateState, status: "downloaded",
          message: "Не удалось запустить установку. Попробуйте ещё раз.",
        });
      });

      if (!updatesSupported()) {
        updateState = {
          status: "not-configured",
          message: "Проверка обновлений доступна после установки ShdwnCraft.",
        };
      }

      const loaded = fs.existsSync(data)
        ? JSON.parse(fs.readFileSync(data, "utf8"))
        : { ...defaults, vault: {} };
      const normalized = normalizeState(loaded);
      const { vault, migrated } = loadVault(loaded, normalized.users);
      db = { ...normalized, vault };
      const firstRun = !db.firstRunInitialized;
      if (firstRun) {
        db.defaultRam ||= mb >= 8192 ? 4096 : 2048;
        db.defaultJava ||= "";
        db.firstRunInitialized = true;
      }
      if (db.defaultRam) db.defaultRam = Math.min(db.defaultRam, ramLimit(mb));
      if (firstRun || migrated) save();
      stopRestoredGame = watchRunningGame(userData, db.packs, game => {
        playing = !!game;
        playingPackId = game?.pack.id ?? "";
        if (game) {
          const { pack, started } = game;
          discord.setPlaying(pack.name, pack.mc, pack.loader, pack.cover, started);
        } else {
          discord.setMenu();
        }
        if (win && !win.isDestroyed()) {
          win.webContents.send("playing-state", { playing, packId: playingPackId });
          refreshVisibleTray();
        }
      });
      configureDiscord();
      if (process.env.SHD_TEST_NO_TRAY !== "1") {
        setTimeout(() => void refreshAllSkins(false), 600);
      }

      session.defaultSession.setPermissionCheckHandler(() => false);
      session.defaultSession.setPermissionRequestHandler((_w, _p, cb) =>
        cb(false),
      );
      win = new BrowserWindow({
        show: false,
        width: 1280,
        height: 820,
        minWidth: 960,
        minHeight: 620,
        frame: false,
        backgroundColor: "#090b12",
        icon: join(__dirname, "../dist/mark.png"),
        autoHideMenuBar: true,
        webPreferences: {
          additionalArguments: [`--shd-accent=${db.color}`],
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
          webSecurity: true,
          allowRunningInsecureContent: false,
          webviewTag: false,
          preload: join(__dirname, "preload.cjs"),
        },
      });
      win.on("resize", applyWindowScale);
      win.webContents.on("did-finish-load", applyWindowScale);
      win.once("ready-to-show", () => { if (!win.isDestroyed() && !isQuitting) win.show(); });
      win.setMenu(null);
      win.on("focus", () => discord.refreshPlaying());
      win.on("show", () => discord.refreshPlaying());
      protectWindow(win);
      const launcherContentsId = win.webContents.id;
      session.defaultSession.webRequest.onBeforeSendHeaders(
        { urls: ["*://*.youtube.com/*", "*://*.youtube-nocookie.com/*", "*://*.ytimg.com/*"] },
        ({ webContentsId, requestHeaders }, callback) => {
          const name = Object.keys(requestHeaders).find(key => key.toLowerCase() === "referer") ?? "Referer";
          const referer = requestHeaders[name]?.trim();
          if (webContentsId !== launcherContentsId || (referer && !/^file:\/\//i.test(referer))) {
            callback({});
            return;
          }
          callback({ requestHeaders: { ...requestHeaders, [name]: "https://modrinth.com/" } });
        },
      );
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
        if (!win || !trustedRenderer(e.senderFrame, win)) return;
        if (typeof hex === "string" && /^#[\da-f]{6}$/i.test(hex)) {
          trayGlowColor = hex;
          if (trayWin && !trayWin.isDestroyed() && trayWin.isVisible()) {
            sendTraySync();
          }
        }
      });

      ipcMain.handle("shd-win", (e, action) => {
        if (
          !trustedRenderer(e.senderFrame, win)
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
        if (!trayWin || !trustedRenderer(e.senderFrame, trayWin, "tray")) {
          return;
        }
        trayWin.hide();
        const actStr = String(action || "");
        if (actStr === "open") {
          if (win.isMinimized()) win.restore();
          win.show();
          win.focus();
        } else if (actStr === "quit") {
          if (movingData) {
            win.show();
            win.focus();
            return;
          }
          isQuitting = true;
          cancelled = true;
          killActiveChild();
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
          if (
            [
              "House",
              "Boxes",
              "Compass",
              "Shirt",
              "Camera",
              "Users",
              "Settings",
              "Settings:updates",
              "Console",
            ].includes(page)
          ) {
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
          launchInProgress = true;
          try {
            await execute("play", undefined);
          } catch {
            if (!win.isDestroyed()) {
              win.show();
              win.focus();
            }
          } finally {
            busy = false;
            launchInProgress = false;
            if (!queueRunning) trayProgress = undefined;
            refreshVisibleTray();
          }
        }
      });

      ipcMain.handle("shd-cancel", async (e) => {
        if (
          !trustedRenderer(e.senderFrame, win)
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
          !trustedRenderer(e.senderFrame, win)
        ) {
          return { error: "Недопустимый источник" };
        }
        if (!isRendererCommand(cmd)) return { error: "Недопустимая команда" };
        const navigationCommands = (cmd === "checkUpdates" && a?.automatic === true) || [
          "state", "select", "search", "featuredModpacks", "getCatalogProjectDetails", "catalogCompatibility", "files",
          "worlds", "inspectMods", "hasModRollback", "screenshots", "versions", "saveSettings",
          "theme", "storageInfo", "wardrobeList", "pickJava", "account",
        ].includes(cmd);
        const updaterCommand = ["updateStatus", "updateCheck", "updateDownload"].includes(cmd);
        const duringGame = playing && [
          "enqueue", "enqueueBatch", "retryQueue", "catalog:pause-download", "catalog:resume-download",
          "projectInfo", "catalogChanges", "toggleFavoriteProject", "openUrl", "checkUpdates"
        ].includes(cmd);
        const allowDuringBusy = duringGame || updaterCommand || cmd === "saveSettings" || ((launchInProgress || archiveImportInProgress) && navigationCommands) || [
          "defaultSteve",
          "removeQueueItem",
          "clearQueue",
          "consoleBuffer",
          "clearConsole",
          "wardrobeList",
          "worldSeed",
          "detectExternalLaunchers",
          "copyAndOpenAuth",
        ].includes(cmd);
        const allowDuringQueue = updaterCommand || navigationCommands || [
          "catalog:pause-download", "catalog:resume-download",
          "state",
          "defaultSteve",
          "inspectMods",
          "enqueue", "enqueueBatch", "catalogChanges", "projectInfo", "openUrl",
          "retryQueue",
          "clearQueue",
          "removeQueueItem",
          "toggleFavoriteProject",
          "toggleFavoritePack",
          "wardrobeList",
          "worldSeed",
          "detectExternalLaunchers",
          "copyAndOpenAuth",
        ].includes(cmd);
        if ((busy && !allowDuringBusy) || (queueRunning && !allowDuringQueue)) {
          return { error: "Дождитесь окончания операции" };
        }
        if (allowDuringBusy || allowDuringQueue) {
          try {
            return { value: await execute(cmd, a) };
          } catch (err) {
            return {
              error: operationError(err, cmd),
            };
          }
        }
        busy = true;
        launchInProgress = cmd === "play";
        archiveImportInProgress = cmd === "confirmImport";
        try {
          return { value: await execute(cmd, a) };
        } catch (err) {
          if (err instanceof CrashError) {
            return {
              error: operationError(err, cmd),
              crashReport: err.crashReport,
            };
          }
          return {
            error: operationError(err, cmd),
          };
        } finally {
          busy = false;
          launchInProgress = false;
          if (!queueRunning) trayProgress = undefined;
          refreshVisibleTray();
          if (archiveImportInProgress) progress({ text: "" });
          archiveImportInProgress = false;
        }
      });

      void win.loadFile(entry).then(() => {
        if (updatesSupported()) setTimeout(() => {
          if (!isQuitting && updateState.status === "idle") void checkUpdatesStatus();
        }, 7000).unref();
        const startLaunchId = parseLaunchPackArg(process.argv);
        if (startLaunchId) {
          setTimeout(() => triggerLaunchPackId(startLaunchId), 350);
        }
      });
    })
    .catch((error) => {
      dialog.showErrorBox(
        "ShdwnCraft",
        error?.message === "Подключите диск с игровыми данными."
          ? error.message
          : "Не удалось открыть библиотеку. Оригинал не перезаписан.",
      );
      app.quit();
    });
  app.on("window-all-closed", () => {
    if (isQuitting || process.env.SHD_TEST_NO_TRAY === "1") app.quit();
  });
}
