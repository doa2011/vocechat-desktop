import { contextBridge, ipcRenderer } from "electron";
contextBridge.exposeInMainWorld("voceQuickReply", {
  details: () => ipcRenderer.invoke("quick-reply:details"),
  send: (text: string) => ipcRenderer.invoke("quick-reply:send", text),
  close: () => ipcRenderer.invoke("quick-reply:cancel")
});
