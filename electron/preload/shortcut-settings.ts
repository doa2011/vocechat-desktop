import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("voceShortcutSettings", {
  details: () => ipcRenderer.invoke("shortcut-settings:details"),
  save: (value: string) => ipcRenderer.invoke("shortcut-settings:save", value)
});
