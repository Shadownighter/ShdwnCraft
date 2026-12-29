import { loaders, type Pack, type State } from "../settings";
import type { RouteId } from "./routes";

export type ProgressPayload = {
  launchPackId?: string;
  text: string;
  stage?: string;
  current?: number;
  total?: number;
  percent?: number;
  speed?: number;
  eta?: number;
};

export type QueueItem = {
  installedFile?: string;
  id: string;
  name: string;
  type: string;
  source: string;
  key: string;
  packId?: string;
  cover?: string;
  icon?: string;
  message?: string;
  status: "pending" | "running" | "done" | "error";
  error?: string;
};

export type ModFileMeta = {
  compatible: boolean;
  reason: string;
  modName?: string;
  modId?: string;
  modVersion?: string;
  duplicate?: boolean;
  detectedLoaders?: string[];
  managed?: {
    source: "mr" | "cf";
    projectId: string;
    currentVersion: string;
  } | null;
};

export type WorldEntry = {
  name: string;
  sizeBytes: number;
  updatedAt: string;
  iconUrl?: string;
};

export type ScreenshotEntry = {
  packId: string;
  packName: string;
  file: string;
  url: string;
  sizeBytes: number;
  mtime: string;
};

export type WardrobeEntry = {
  id: string;
  name: string;
  file: string;
  headFile?: string;
  url: string;
  headUrl?: string;
  slim: boolean;
  createdAt: string;
  source?: string;
};

export type ExternalLauncherPack = {
  id: string;
  launcher: string;
  name: string;
  mc: string;
  loader: string;
  build: string;
  sourceDir: string;
  modCount: number;
  hasSaves: boolean;
};

export type ConsoleEntry = {
  time: string;
  level: "info" | "warn" | "error";
  text: string;
};

export type StorageInfo = {
  gameBytes: number;
  backupsBytes: number;
  tempBytes: number;
  packs: { id: string; name: string; bytes: number }[];
};

export type AppState = Omit<State, "packs" | "users"> & {
  catalogInstalled?: string[];
  packs: (Pack & { recommended: number; modCount?: number; autoIconUrl?: string })[];
  users: (State["users"][number] & { skinUrl?: string; headUrl?: string })[];
  defaultSteveUrl?: string;
  defaultSteveHeadUrl?: string;
  mb: number;
  version: string;
  ms: boolean;
  ely: boolean;
  releases: boolean;
  discordConfigured?: boolean;
  dataDir:string;
  recentScreenshots?: ScreenshotEntry[];
  playing: boolean;
  playingPackId?: string;
  updateState: {
    status: string;
    version?: string;
    releaseDate?: string;
    size?: number;
    sha512Verified?: boolean;
    message: string;
  };
  lastCrash?: { pack: Pack; report: any; time: string } | null;
};

export const loaderLabels = [
  "Vanilla",
  "Fabric",
  "Forge",
  "NeoForge",
  "Quilt",
];

export const loaderLabel = (x: string) =>
  loaderLabels[loaders.findIndex((i) => i === x)] || x;

export const api = (window as any).shd;

export const store = {
  batchTarget:'',
  catalogSelected: new Map<string,any>(),
  state: null as unknown as AppState,
  page: "House" as RouteId,
  packView: "grid" as "grid" | "detail",
  packSearch: "",
  packTab: "mods" as "mods" | "resourcepacks" | "shaderpacks" | "worlds",
  items: [] as string[],
  worlds: [] as WorldEntry[],
  screenshots: [] as ScreenshotEntry[],
  screenshotFilter: "",
  lightboxIndex: -1,
  wardrobe: [] as WardrobeEntry[],
  skinViewMode: "3d" as "3d" | "2d" | "both",
  skinHiddenParts: {
    head: false,
    body: false,
    arms: false,
    legs: false,
  },
  fileQuery: "",
  modMeta: {} as Record<string, ModFileMeta>,
  customRamOpen: false,
  hasRollback: false,
  storage: null as StorageInfo | null,
  featured: [] as any[],
  featuredIndex: 0,
  results: [] as any[],
  catalogNotice: "",
  catalogMore: false,
  searched: false,
  working: false,
  maximized: false,
  online: navigator.onLine,
  popoverOpen: false,
  accountPopoverOpen: false,
  consoleOpen: false,
  consoleFilter: "all" as "all" | "warn" | "error",
  consoleQuery: "",
  consoleLines: [] as ConsoleEntry[],
  cmdOpen: false,
  heroBgUrl: "./hero.jpg",
  heroPrevBgUrl: "",
  launchingPackId: "",
  launchProgress: { text: "" } as ProgressPayload,
  lastProgress: { text: "" } as ProgressPayload,
  queue: [] as QueueItem[],
  filter: {
    source: typeof localStorage !== "undefined" && ["mr","cf"].includes(localStorage.getItem("catalog-source") || "") ? localStorage.getItem("catalog-source")! : "all",
    query: "",
    type: "modpack",
    category: "",
    sort: "downloads",
    favoritesOnly: false,
    compatibleOnly: true,
    page: 0,
  },
};

export function currentPack() {
  return store.state?.packs.find((p) => p.id === store.state.current);
}

export function currentUser() {
  return store.state?.users.find((u) => u.id === store.state.active);
}

export function packCoverUrl(p?: Pack | null): string {
  const c = p?.cover?.trim();
  if (!c) return "./hero.jpg";
  if (c.startsWith("https://")) return c;
  if (/^cover-[a-zA-Z0-9._-]+$/i.test(c)) {
    return `shd-local://cover/${encodeURIComponent(c)}`;
  }
  return "./hero.jpg";
}
