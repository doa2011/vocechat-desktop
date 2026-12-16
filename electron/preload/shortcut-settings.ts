import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("voceShortcutSettings", {
  details: () => ipcRenderer.invoke("shortcut-settings:details"),
  save: (action: "window" | "notifications", value: string) => ipcRenderer.invoke("shortcut-settings:save", action, value),
  onNotificationState: (callback: (enabled: boolean) => void) => {
    ipcRenderer.on("shortcut-settings:notification-state", (_event, enabled: unknown) => {
      if (typeof enabled === "boolean") callback(enabled);
    });
  }
});
