import {bindings, type Bindings} from "./shortcuts";
import { isMinecraftVersionId, readVersionFilters, versionFilterDefaults, type VersionFilters } from "./minecraft-versions";

export const loaders = [
  "vanilla",
  "fabric",
  "forge",
  "neoforge",
  "quilt",
] as const;

export const themes = [
  "night",
  "obsidian",
  "graphite",
  "charcoal",
  "lagoon",
] as const;
export type ThemeId = (typeof themes)[number];
export type CloseAction = "tray" | "quit";
export type LaunchAction = "tray" | "keep" | "quit";
export type UiDensity = "default" | "compact";
export type UiFontStyle = "sans" | "gaming";
export type MemoryMode = "auto" | "large" | "smooth";

export const packEmblems = [
  "sword",
  "gear",
  "potion",
  "portal",
  "cube",
  "crystal",
  "bolt",
  "star",
  "crafting-table",
  "tnt",
  "herobrine",
  "diamond-pickaxe",
  "totem",
  "elytra",
  "missing",
  "diamond",
] as const;
export type PackEmblem = (typeof packEmblems)[number];

export type Pack = {
  dir?: string;
  id: string;
  name: string;
  mc: string;
  loader: string;
  build: string;
  icon: string;
  iconColor?: string | null;
  ram: number;
  java: string;
  favorite?: boolean;
  lastPlayed?: string;
  playTime?: number;
  jvmArgs?: string;
  windowWidth?: number;
  windowHeight?: number;
  catalogProject?: string;
  cover?: string;
  accountId?: string;
};

export type ProfileTheme = {style: string; color: string; end?: string; cover: boolean; dynamic: boolean};
export function readProfileTheme(value: unknown): ProfileTheme | undefined {
  if (!value || typeof value !== "object") return;
  const t = value as ProfileTheme;
  if (!["gradient","solid","skin"].includes(t.style) || typeof t.color !== "string" || !/^#[a-f0-9]{6}$/i.test(t.color)) return;
  const end = typeof t.end === "string" && /^#[a-f0-9]{6}$/i.test(t.end) ? t.end : undefined;
  return {style:t.style,color:t.color,...(end ? {end} : {}),cover:t.cover===true,dynamic:t.dynamic===true};
}

export type User = {
  skinName?: string;
  lastPlayedAt?: string;
  id: string;
  name: string;
  kind: "Microsoft" | "Ely.by" | "Локальный";
};

export type LaunchRecord = {
  id: string;
  packId: string;
  packName: string;
  mc: string;
  loader: string;
  user: string;
  userId?: string;
  startedAt: string;
  durationSec: number;
  exitCode: number;
  summary?: string;
};

export type State = VersionFilters & {
  firstRunInitialized?: boolean;
  shortcuts?: Bindings;
  profileTheme?: ProfileTheme;
  rememberPlayerDefaults?: boolean;
  packs: Pack[];
  users: User[];
  current: string;
  active: string;
  color: string;
  accentMode: "solid" | "gradient" | "skin";
  accentEnd: string;
  uiScale?: number;
  motion: boolean;
  theme?: ThemeId;
  lowSpec?: boolean;
  background?: string;
  bgOpacity?: number;
  backupLimit?: number;
  favoriteProjects?: string[];
  history?: LaunchRecord[];
  closeAction?: CloseAction;
  launchAction?: LaunchAction;
  defaultRam?: number;
  defaultJava?: string;
  discordRpc?: boolean;
  adaptiveGlow?: boolean;
  density?: UiDensity;
  fontStyle?: UiFontStyle;
  memoryMode?: MemoryMode;
};

export const defaults: State = {
  ...versionFilterDefaults,
  rememberPlayerDefaults: true,
  packs: [],
  users: [],
  current: "",
  active: "",
  color: "#00e9df",
  accentMode: "solid",
  accentEnd: "#2dd4bf",
  uiScale: 0,
  motion: true,
  theme: "night",
  lowSpec: false,
  background: "",
  bgOpacity: 0.28,
  backupLimit: 10,
  favoriteProjects: [],
  history: [],
  closeAction: "tray",
  launchAction: "tray",
  defaultRam: 0,
  defaultJava: "",
  discordRpc: true,
  adaptiveGlow: true,
  density: "default",
  fontStyle: "sans",
  memoryMode: "auto",
};

export const symbol = [
  "◇",
  "❖",
  "⚡",
  "☾",
  "✧",
  "♜",
  "☀",
  "❄",
  "★",
  "◈",
  "▲",
  "✦",
];

export const goodId = (v: string) =>
  typeof v === "string" &&
  /^[a-zA-Z0-9][a-zA-Z0-9+_.-]{0,90}$/.test(v) &&
  !v.endsWith(".") &&
  !v.includes("..");

export function isValidPackIcon(icon: string): boolean {
  if (typeof icon !== "string" || !icon || icon.length > 512) return false;
  if (icon === "auto" || symbol.includes(icon)) return true;
  if (icon.startsWith("emblem:")) {
    return packEmblems.some((e) => e === icon.slice(7));
  }
  if (/^file:icon-[a-zA-Z0-9._-]{1,64}$/i.test(icon)) return true;
  if (
    /^https:\/\/(cdn\.modrinth\.com|media\.forgecdn\.net|mediafilez\.forgecdn\.net|edge\.forgecdn\.net)\/.+$/i.test(
      icon,
    ) &&
    !/[\x00-\x1f\x7f"<>]/.test(icon)
  ) {
    return true;
  }
  return false;
}

export function normalizePackIconColor(value: unknown): string | null {
  if (value === "neutral") return value;
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)
    ? value.toLowerCase()
    : null;
}

export function validate(p: Pack): Pack {
  if (p.dir !== undefined && !validDir(p.dir))
    throw Error("Недопустимое имя папки");
  const w = p.windowWidth ?? 0;
  const h = p.windowHeight ?? 0;
  const jvm = p.jvmArgs ?? "";
  const cover = p.cover ?? "";
  if (
    !p.name.trim() ||
    p.name.length > 60 ||
    !isMinecraftVersionId(p.mc) ||
    !loaders.some((x) => x === p.loader) ||
    (p.build && !goodId(p.build)) ||
    !isValidPackIcon(p.icon) ||
    !Number.isInteger(p.ram) ||
    (p.ram !== 0 && (p.ram < 1024 || p.ram > 65536)) ||
    typeof jvm !== "string" ||
    jvm.length > 500 ||
    /[\x00-\x1f\x7f]/.test(jvm) ||
    typeof cover !== "string" ||
    cover.length > 512 ||
    /[\x00-\x1f\x7f]/.test(cover) ||
    cover.includes("..") ||
    !Number.isInteger(w) ||
    (w !== 0 && (w < 640 || w > 7680)) ||
    !Number.isInteger(h) ||
    (h !== 0 && (h < 480 || h > 4320))
  ) {
    throw Error("Проверьте название, версию, загрузчик и параметры запуска.");
  }
  return p;
}

export function ramLimit(total: number) {
  return Math.max(1024, Math.min(65536, Math.floor((total - 512) / 512) * 512));
}

export function memory(mods: number, total: number, loader: string): number {
  const desired =
    mods > 100 ? 8192 : mods > 40 ? 6144 : loader === "vanilla" ? 3072 : 4096;
  return Math.max(1024, Math.min(desired, Math.floor(total / 2048) * 1024));
}

export function localName(raw: string): string {
  const name = raw.trim();
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name))
    throw Error("Ник: 3–16 латинских букв, цифр или _");
  return name;
}

export function normalizeState(raw: Record<string, unknown>): State {
  const theme = themes.includes(raw.theme as ThemeId)
    ? (raw.theme as ThemeId)
    : "night";
  const color =
    typeof raw.color === "string" && /^#[\da-f]{6}$/i.test(raw.color)
      ? raw.color
      : defaults.color;
  const bgOpacity =
    typeof raw.bgOpacity === "number" &&
    Number.isFinite(raw.bgOpacity) &&
    raw.bgOpacity >= 0.08 &&
    raw.bgOpacity <= 0.7
      ? raw.bgOpacity
      : defaults.bgOpacity;
  const backupLimit =
    typeof raw.backupLimit === "number" &&
    Number.isInteger(raw.backupLimit) &&
    raw.backupLimit >= 0 &&
    raw.backupLimit <= 100
      ? raw.backupLimit
      : defaults.backupLimit;
  const packs = Array.isArray(raw.packs)
    ? raw.packs
        .filter(
          (p): p is Pack =>
            !!p &&
            typeof p === "object" &&
            typeof (p as Pack).id === "string" &&
            typeof (p as Pack).mc === "string",
        )
        .map((p: Pack) => ({
          ...p,
          dir: validDir(p.dir) ? p.dir : undefined,
          name:
            typeof p.name === "string" && p.name.trim()
              ? p.name.trim().slice(0, 60)
              : `Minecraft ${p.mc}`,
          loader: loaders.some((l) => l === p.loader) ? p.loader : "vanilla",
          build: typeof p.build === "string" ? p.build : "",
          icon: isValidPackIcon(p.icon) ? p.icon : "auto",
          iconColor: normalizePackIconColor(p.iconColor),
          ram:
            typeof p.ram === "number" &&
            Number.isInteger(p.ram) &&
            (p.ram === 0 || (p.ram >= 1024 && p.ram <= 65536))
              ? p.ram
              : 0,
          java: typeof p.java === "string" ? p.java : "",
          favorite: !!p.favorite,
          playTime:
            typeof p.playTime === "number" &&
            Number.isFinite(p.playTime) &&
            p.playTime >= 0
              ? p.playTime
              : 0,
          catalogProject: typeof p.catalogProject === "string" && /^(mr|cf):[\w-]+$/.test(p.catalogProject) ? p.catalogProject : undefined,
          cover: typeof p.cover === "string" ? p.cover : "",
          accountId: typeof p.accountId === "string" ? p.accountId : "",
        }))
    : [];
  const users: User[] = Array.isArray(raw.users)
    ? raw.users.filter(
        (u): u is User =>
          !!u &&
          typeof u === "object" &&
          typeof (u as User).id === "string" &&
          typeof (u as User).name === "string" &&
          ["Microsoft", "Ely.by", "Локальный"].includes((u as User).kind),
      ).map(({ id, name, kind, skinName, lastPlayedAt }) => ({ id, name, kind,
        ...(typeof lastPlayedAt === "string" && Number.isFinite(Date.parse(lastPlayedAt)) ? {lastPlayedAt} : {}),
        ...(typeof skinName==="string" ? {skinName:skinName.slice(0,100)} : {}) }))
    : [];
  const favoriteProjects = Array.isArray(raw.favoriteProjects)
    ? raw.favoriteProjects.filter((x): x is string => typeof x === "string")
    : [];
  const history = Array.isArray(raw.history)
    ? (raw.history.slice(0, 50) as LaunchRecord[])
    : [];
  // Старый журнал содержал только ник и время начала подготовки игры.
  for (const user of users) {
    if (user.lastPlayedAt || users.some(other => other !== user && other.name === user.name)) continue;
    const previous = history.find(row => row && !row.userId && row.user === user.name &&
      row.exitCode === 0 && typeof row.startedAt === "string" && Number.isFinite(Date.parse(row.startedAt)));
    if (previous) user.lastPlayedAt = previous.startedAt;
  }
  const closeAction: CloseAction = raw.closeAction === "quit" ? "quit" : "tray";
  const launchAction: LaunchAction =
    raw.launchAction === "keep" || raw.launchAction === "quit"
      ? raw.launchAction
      : "tray";
  const defaultRam =
    typeof raw.defaultRam === "number" &&
    Number.isInteger(raw.defaultRam) &&
    (raw.defaultRam === 0 ||
      (raw.defaultRam >= 1024 && raw.defaultRam <= 65536))
      ? raw.defaultRam
      : 0;
  const defaultJava =
    typeof raw.defaultJava === "string" ? raw.defaultJava : "";
  const density: UiDensity = raw.density === "compact" ? "compact" : "default";
  const fontStyle: UiFontStyle = raw.fontStyle === "gaming" ? "gaming" : "sans";
  const memoryMode: MemoryMode =
    raw.memoryMode === "large" || raw.memoryMode === "smooth"
      ? raw.memoryMode
      : "auto";
  const currentId =
    typeof raw.current === "string" && packs.some((p) => p.id === raw.current)
      ? raw.current
      : packs[0]?.id || "";
  const activeId =
    typeof raw.active === "string" && users.some((u) => u.id === raw.active)
      ? raw.active
      : users[0]?.id || "";
  return {
    ...readVersionFilters(raw),
    firstRunInitialized:raw.firstRunInitialized===true,
    shortcuts:bindings(raw.shortcuts),
    profileTheme:readProfileTheme(raw.profileTheme),
    packs,
    users,
    rememberPlayerDefaults: raw.rememberPlayerDefaults !== false,
    current: currentId,
    active: activeId,
    color,
    accentMode: raw.accentMode === "gradient" || raw.accentMode === "skin" ? raw.accentMode : "solid",
    accentEnd: typeof raw.accentEnd === "string" && /^#[a-f0-9]{6}$/i.test(raw.accentEnd)
      ? raw.accentEnd : defaults.accentEnd,
    uiScale: [100, 110, 125, 150, 175, 200].includes(Number(raw.uiScale)) ? Number(raw.uiScale) : 0,
    motion: raw.motion === undefined ? true : !!raw.motion,
    theme,
    lowSpec: !!raw.lowSpec,
    background: typeof raw.background === "string" ? raw.background : "",
    bgOpacity,
    backupLimit,
    favoriteProjects,
    history,
    closeAction,
    launchAction,
    defaultRam,
    defaultJava,
    discordRpc: raw.discordRpc === undefined ? true : !!raw.discordRpc,
    adaptiveGlow: raw.adaptiveGlow === undefined ? true : !!raw.adaptiveGlow,
    density,
    fontStyle,
    memoryMode,
  };
}

export function validDir(s: unknown): s is string {
  return (
    typeof s === "string" &&
    /^[a-z0-9][a-z0-9_-]{0,79}$/i.test(s) &&
    !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(s)
  );
}
export function slugifyPackDir(name: string, usedDirs: Iterable<string>) {
  const letters = "абвгдеёжзийклмнопрстуфхцчшщъыьэюя";
  const latin =
    "a b v g d e yo zh z i y k l m n o p r s t u f kh ts ch sh shch  y  e yu ya".split(
      " ",
    );
  const base =
    name
      .toLowerCase()
      .replace(/[а-яё]/g, (c) => latin[letters.indexOf(c)])
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 64)
      .replace(/^-|-$/g, "") || "minecraft";
  const taken = new Set(Array.from(usedDirs, (x) => x.toLowerCase()));
  let dir = base,
    i = 1;
  while (!validDir(dir) || taken.has(dir)) dir = base + "-" + ++i;
  return dir;
}
export function reorderPacks<T extends { id: string }>(
  packs: T[],
  ids: string[],
) {
  const byId = new Map(packs.map((p) => [p.id, p]));
  if (
    !Array.isArray(ids) ||
    ids.length !== packs.length ||
    new Set(ids).size !== packs.length ||
    ids.some((id) => !byId.has(id))
  )
    throw Error("Список сборок изменился. Обновите страницу.");
  return ids.map((id) => byId.get(id)!);
}
