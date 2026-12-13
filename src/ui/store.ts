import { loaders, type Pack, type State } from "../settings";
import type { RouteId } from "./routes";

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
  type: string;
  source: string;
  key: string;
  packId?: string;
  status: "pending" | "running" | "done" | "error";
  error?: string;
};

export type WorldEntry = {
  name: string;
  sizeBytes: number;
  updatedAt: string;
};

export type StorageInfo = {
  gameBytes: number;
  backupsBytes: number;
  tempBytes: number;
  packs: { id: string; name: string; bytes: number }[];
};

export type AppState = Omit<State, "packs"> & {
  packs: (Pack & { recommended: number })[];
  mb: number;
  version: string;
  ms: boolean;
  ely: boolean;
  cf: boolean;
  releases: boolean;
  playing: boolean;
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
  state: null as unknown as AppState,
  page: "House" as RouteId,
  packTab: "mods" as "mods" | "resourcepacks" | "shaderpacks" | "worlds",
  items: [] as string[],
  worlds: [] as WorldEntry[],
  fileQuery: "",
  hasRollback: false,
  storage: null as StorageInfo | null,
  featured: [] as any[],
  featuredIndex: 0,
  results: [] as any[],
  searched: false,
  working: false,
  maximized: false,
  online: navigator.onLine,
  popoverOpen: false,
  cmdOpen: false,
  lastProgress: { text: "" } as ProgressPayload,
  queue: [] as QueueItem[],
  filter: {
    source: "mr",
    query: "",
    type: "modpack",
    category: "",
    sort: "downloads",
    favoritesOnly: false,
    page: 0,
  },
};

export function currentPack() {
  return store.state?.packs.find((p) => p.id === store.state.current);
}

export function currentUser() {
  return store.state?.users.find((u) => u.id === store.state.active);
}
