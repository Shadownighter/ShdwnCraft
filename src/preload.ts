import { contextBridge, ipcRenderer } from "electron";
contextBridge.exposeInMainWorld("shd", {
  call: (cmd: string, data: unknown) => ipcRenderer.invoke("shd", cmd, data),
  progress: (fn: (s: string) => void) =>
    ipcRenderer.on("progress", (_, s) => fn(s)),
});
