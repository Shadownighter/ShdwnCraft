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
] as const;
export type PackEmblem = (typeof packEmblems)[number];

export type Pack = {
  id: string;
  name: string;
  mc: string;
  loader: string;
  build: string;
  icon: string;
  ram: number;
  java: string;
  favorite?: boolean;
  lastPlayed?: string;
  playTime?: number;
  jvmArgs?: string;
  windowWidth?: number;
  windowHeight?: number;
  cover?: string;
  accountId?: string;
};

export type User = {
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
  startedAt: string;
  durationSec: number;
  exitCode: number;
  summary?: string;
};

export type State = {
  packs: Pack[];
  users: User[];
  current: string;
  active: string;
  color: string;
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
  packs: [],
  users: [],
  current: "",
  active: "",
  color: "#ae8bff",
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

export function validate(p: Pack): Pack {
  const w = p.windowWidth ?? 0;
  const h = p.windowHeight ?? 0;
  const jvm = p.jvmArgs ?? "";
  const cover = p.cover ?? "";
  if (
    !p.name.trim() ||
    p.name.length > 60 ||
    !goodId(p.mc) ||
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
        .filter((p): p is Pack => !!p && typeof p === "object" && typeof (p as Pack).id === "string" && typeof (p as Pack).mc === "string")
        .map((p: Pack) => ({
          ...p,
          name: typeof p.name === "string" && p.name.trim() ? p.name.trim().slice(0, 60) : `Minecraft ${p.mc}`,
          loader: loaders.some((l) => l === p.loader) ? p.loader : "vanilla",
          build: typeof p.build === "string" ? p.build : "",
          icon: isValidPackIcon(p.icon) ? p.icon : "auto",
          ram: typeof p.ram === "number" && Number.isInteger(p.ram) && (p.ram === 0 || (p.ram >= 1024 && p.ram <= 65536)) ? p.ram : 0,
          java: typeof p.java === "string" ? p.java : "",
          favorite: !!p.favorite,
          playTime:
            typeof p.playTime === "number" && Number.isFinite(p.playTime) && p.playTime >= 0
              ? p.playTime
              : 0,
          cover: typeof p.cover === "string" ? p.cover : "",
          accountId: typeof p.accountId === "string" ? p.accountId : "",
        }))
    : [];
  const users = Array.isArray(raw.users)
    ? raw.users.filter(
        (u): u is User =>
          !!u &&
          typeof u === "object" &&
          typeof (u as User).id === "string" &&
          typeof (u as User).name === "string" &&
          ["Microsoft", "Ely.by", "Локальный"].includes((u as User).kind),
      )
    : [];
  const favoriteProjects = Array.isArray(raw.favoriteProjects)
    ? raw.favoriteProjects.filter((x): x is string => typeof x === "string")
    : [];
  const history = Array.isArray(raw.history)
    ? (raw.history.slice(0, 50) as LaunchRecord[])
    : [];
  const closeAction: CloseAction = raw.closeAction === "quit" ? "quit" : "tray";
  const launchAction: LaunchAction =
    raw.launchAction === "keep" || raw.launchAction === "quit"
      ? raw.launchAction
      : "tray";
  const defaultRam =
    typeof raw.defaultRam === "number" &&
    Number.isInteger(raw.defaultRam) &&
    (raw.defaultRam === 0 || (raw.defaultRam >= 1024 && raw.defaultRam <= 65536))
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
  const currentId = typeof raw.current === "string" && packs.some((p) => p.id === raw.current)
    ? raw.current
    : packs[0]?.id || "";
  const activeId = typeof raw.active === "string" && users.some((u) => u.id === raw.active)
    ? raw.active
    : users[0]?.id || "";
  return {
    packs,
    users,
    current: currentId,
    active: activeId,
    color,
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
