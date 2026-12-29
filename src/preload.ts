import { contextBridge, ipcRenderer, webUtils } from "electron";
import { isRendererCommand } from "./ipc-commands";

export type TraySyncPayload = {
  theme: string;
  color: string;
  accentEnd?: string;
  accentSkin?: string;
  still?: boolean;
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

const chosenFiles = new Set<string>();

function allowDroppedFiles(command: string, data: unknown) {
  if (!["dropFiles", "wardrobeAddFile", "inspectArchivePath"].includes(command)) return true;
  const args = data as { path?: unknown; paths?: unknown } | undefined;
  if (command === "wardrobeAddFile" && args?.paths === undefined) return true;
  const paths = command === "inspectArchivePath" ? [args?.path] : args?.paths;
  return Array.isArray(paths) && paths.length <= 100 &&
    paths.every(path => typeof path === "string" && chosenFiles.has(path));
}

function resolveFilePath(file: File): string {
  try {
    const p = webUtils.getPathForFile(file);
    if (p) {
      if (chosenFiles.size >= 200) chosenFiles.delete(chosenFiles.keys().next().value!);
      chosenFiles.add(p);
      return p;
    }
  } catch {
    // fallback below
  }
  return "";
}

import { applyAccent } from "./ui/accent";

const startupColor = process.argv.find(arg => arg.startsWith("--shd-accent="))?.split("=")[1];
if (startupColor) {
  if (document.documentElement) applyAccent(startupColor);
  else {
    const ready = new MutationObserver(() => {
      if (!document.documentElement) return;
      ready.disconnect();
      applyAccent(startupColor);
    });
    ready.observe(document, { childList: true });
  }
}

function subscribe(channel: string, receive: (...payload: any[]) => void) {
  ipcRenderer.on(channel, (_event, ...payload) => receive(...payload));
}

contextBridge.exposeInMainWorld("shd", {
  call: (cmd: string, data?: unknown) => isRendererCommand(cmd) && allowDroppedFiles(cmd, data)
    ? ipcRenderer.invoke("shd", cmd, data)
    : Promise.resolve({ error: "Недопустимая команда" }),
  cancel: () => ipcRenderer.invoke("shd-cancel"),
  winControl: (action: string) => ["minimize", "maximize", "close", "isMaximized"].includes(action)
    ? ipcRenderer.invoke("shd-win", action)
    : Promise.resolve(false),
  trayAction: (action: string) => ipcRenderer.invoke("shd-tray-action", action),
  setTrayGlow: (hex: string) => ipcRenderer.send("tray-glow", hex),
  onConfirm: (fn: (options: unknown) => Promise<boolean>) =>
    subscribe("confirm-request", async (channel, options) => {
      if (typeof channel !== "string" || !/^confirm-reply-[a-f0-9-]{36}$/.test(channel)) return;
      let allowed = false;
      try { allowed = (await fn(options)) === true; }
      catch { allowed = false; }
      finally { ipcRenderer.send(channel, allowed); }
    }),
  getDroppedPaths: (files: FileList | File[]) =>
    Array.from(files).flatMap((file) => {
      const p = resolveFilePath(file);
      return p ? [p] : [];
    }),
  getFilePath: (file: File) => resolveFilePath(file),
  progress: (fn: (payload: unknown) => void) =>
    subscribe("progress", fn),
  queue: (fn: (items: unknown[]) => void) =>
    subscribe("queue", fn),
  onWindowState: (fn: (state: { maximized: boolean }) => void) =>
    subscribe("win-state", fn),
  onPlayingState: (
    fn: (state: { playing: boolean; packId?: string; userId?: string; lastPlayedAt?: string }) => void,
  ) => subscribe("playing-state", fn),
  onTraySync: (fn: (payload: TraySyncPayload) => void) =>
    subscribe("tray-sync", fn),
  onNavigate: (fn: (page: string) => void) =>
    subscribe("navigate", fn),
  onConsoleLine: (
    fn: (entry: { time: string; level: string; text: string }) => void,
  ) => subscribe("console-line", fn),
  onSkinsUpdated: (fn: () => void) =>
    subscribe("skins-updated", () => fn()),
  onAuthDevice: (
    fn: (info: { code: string; url: string; expiresIn?: number }) => void,
  ) => subscribe("auth-device", fn),
});
