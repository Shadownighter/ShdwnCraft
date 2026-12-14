import { contextBridge, ipcRenderer, webUtils } from "electron";

export type TraySyncPayload = {
  theme: string;
  color: string;
  glowColor: string;
  version: string;
  status: "ready" | "playing" | "busy";
  statusText: string;
  canPlay: boolean;
  user?: {
    name: string;
    kind: string;
    headUrl?: string;
  } | null;
  updateVersion?: string;
  packs: {
    id: string;
    name: string;
    mc: string;
    loader: string;
    icon: string;
    current: boolean;
  }[];
};

contextBridge.exposeInMainWorld("shd", {
  call: (cmd: string, data?: unknown) => ipcRenderer.invoke("shd", cmd, data),
  cancel: () => ipcRenderer.invoke("shd-cancel"),
  winControl: (action: string) => ipcRenderer.invoke("shd-win", action),
  trayAction: (action: string) => ipcRenderer.invoke("shd-tray-action", action),
  setTrayGlow: (hex: string) => ipcRenderer.send("tray-glow", hex),
  getFilePath: (file: File) => webUtils.getPathForFile(file),
  progress: (fn: (payload: unknown) => void) =>
    ipcRenderer.on("progress", (_, payload) => fn(payload)),
  queue: (fn: (items: unknown[]) => void) =>
    ipcRenderer.on("queue", (_, items) => fn(items)),
  onWindowState: (fn: (state: { maximized: boolean }) => void) =>
    ipcRenderer.on("win-state", (_, state) => fn(state)),
  onPlayingState: (fn: (state: { playing: boolean; packId?: string }) => void) =>
    ipcRenderer.on("playing-state", (_, state) => fn(state)),
  onTraySync: (fn: (payload: TraySyncPayload) => void) =>
    ipcRenderer.on("tray-sync", (_, payload) => fn(payload)),
  onNavigate: (fn: (page: string) => void) =>
    ipcRenderer.on("navigate", (_, page) => fn(page)),
  onConsoleLine: (
    fn: (entry: { time: string; level: string; text: string }) => void,
  ) => ipcRenderer.on("console-line", (_, entry) => fn(entry)),
  onSkinsUpdated: (fn: () => void) =>
    ipcRenderer.on("skins-updated", () => fn()),
});
