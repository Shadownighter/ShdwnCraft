import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("shd", {
  call: (cmd: string, data?: unknown) => ipcRenderer.invoke("shd", cmd, data),
  cancel: () => ipcRenderer.invoke("shd-cancel"),
  winControl: (action: string) => ipcRenderer.invoke("shd-win", action),
  trayAction: (action: string) => ipcRenderer.invoke("shd-tray-action", action),
  progress: (fn: (payload: unknown) => void) =>
    ipcRenderer.on("progress", (_, payload) => fn(payload)),
  queue: (fn: (items: unknown[]) => void) =>
    ipcRenderer.on("queue", (_, items) => fn(items)),
  onWindowState: (fn: (state: { maximized: boolean }) => void) =>
    ipcRenderer.on("win-state", (_, state) => fn(state)),
  onPlayingState: (fn: (state: { playing: boolean; packId?: string }) => void) =>
    ipcRenderer.on("playing-state", (_, state) => fn(state)),
  onTraySync: (fn: (payload: { packName: string; canPlay: boolean }) => void) =>
    ipcRenderer.on("tray-sync", (_, payload) => fn(payload)),
});
