import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("shd", {
  call: (cmd: string, data?: unknown) => ipcRenderer.invoke("shd", cmd, data),
  cancel: () => ipcRenderer.invoke("shd-cancel"),
  progress: (fn: (payload: unknown) => void) =>
    ipcRenderer.on("progress", (_, payload) => fn(payload)),
  queue: (fn: (items: unknown[]) => void) =>
    ipcRenderer.on("queue", (_, items) => fn(items)),
});
