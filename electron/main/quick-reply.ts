import { BrowserWindow, ipcMain, webContents } from "electron";
import { join } from "node:path";

type Target = { guestId: number; ticket: string; page: string; title: string; preview: string };
type Reply = { status: "sent" | "rejected" | "unavailable" | "uncertain" };
const allowedStatus = new Set(["sent", "rejected", "unavailable", "uncertain"]);

export async function sendQuickReply(target: Target, text: string, run: (source: string) => Promise<unknown>): Promise<Reply> {
  const plain = typeof text === "string" ? text.trim() : "";
  if (!plain || plain.length > 4000 || !/^[a-f0-9]{32}$/.test(target.ticket)) return { status: "unavailable" };
  const args = JSON.stringify([target.page, target.ticket, plain]).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const request = run(`(([page, ticket, text]) => {
      const current = location.origin + location.pathname + location.search;
      if (current !== page || typeof window.vocechatDesktopReplyV1 !== "function") return { status: "unavailable" };
      return window.vocechatDesktopReplyV1(ticket, text);
    })(${args})`);
    const result = await Promise.race([
      request, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), 25_000); })
    ]);
    const status = (result as Reply | null)?.status;
    return status && allowedStatus.has(status) ? { status } : { status: "uncertain" };
  } catch {
    return { status: "uncertain" };
  } finally {
    clearTimeout(timer);
  }
}

export function makeQuickReply(getHost: () => BrowserWindow | undefined, assets: string, preload: string) {
  const windows = new Map<number, { window: BrowserWindow; target: Target; sending: boolean; used: boolean }>();
  const matchGuest = (guestId: number) => {
    const host = getHost();
    const guest = Number.isSafeInteger(guestId) && guestId > 0 ? webContents.fromId(guestId) : undefined;
    return host && !host.isDestroyed() && guest && !guest.isDestroyed() && guest.getType() === "webview" &&
      guest.hostWebContents?.id === host.webContents.id ? guest : undefined;
  };
  const pageKey = (url: string) => {
    try {
      const u = new URL(url);
      if (u.protocol !== "http:" && u.protocol !== "https:") return "";
      return u.origin + u.pathname + u.search;
    } catch { return ""; }
  };
  ipcMain.handle("quick-reply:details", (e) => {
    const state = windows.get(e.sender.id);
    return state ? { title: state.target.title, preview: state.target.preview } : null;
  });
  ipcMain.handle("quick-reply:cancel", (e) => {
    const state = windows.get(e.sender.id);
    if (state && !state.sending) state.window.close();
  });
  ipcMain.handle("quick-reply:send", async (e, text: string): Promise<Reply> => {
    const state = windows.get(e.sender.id);
    if (!state || state.used || state.sending) return { status: "unavailable" };
    if (typeof text !== "string" || !text.trim() || text.length > 4000) return { status: "rejected" };
    const guest = matchGuest(state.target.guestId);
    if (!guest || pageKey(guest.getURL()) !== state.target.page) return { status: "unavailable" };
    state.sending = true;
    const result = await sendQuickReply(state.target, text, (source) => guest.executeJavaScript(source));
    state.sending = false;
    state.used = result.status !== "rejected";
    return result;
  });
  return {
    target(guestId: number, ticket: string, title: string, preview: string): Target | undefined {
      if (!/^[a-f0-9]{32}$/.test(ticket)) return;
      const guest = matchGuest(guestId);
      const page = guest && pageKey(guest.getURL());
      if (page) return { guestId, ticket, page, title: title.slice(0, 180), preview: preview.slice(0, 240) };
    },
    open(target: Target) {
      for (const existing of windows.values()) {
        if (existing.target.ticket === target.ticket && existing.target.guestId === target.guestId) {
          existing.window.focus();
          return true;
        }
      }
      if (windows.size >= 5 || pageKey(matchGuest(target.guestId)?.getURL() || "") !== target.page) return false;
      const window = new BrowserWindow({
        width: 460, height: 340, resizable: false, show: false, title: "快捷回复",
        autoHideMenuBar: true, minimizable: false, maximizable: false,
        webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true, preload }
      });
      const id = window.webContents.id;
      windows.set(id, { window, target, sending: false, used: false });
      window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      window.webContents.on("will-navigate", (e) => e.preventDefault());
      window.on("closed", () => windows.delete(id));
      window.once("ready-to-show", () => window.show());
      void window.loadFile(join(assets, "quick-reply.html")).catch(() => {
        if (!window.isDestroyed()) window.close();
      });
      return true;
    }
  };
}
