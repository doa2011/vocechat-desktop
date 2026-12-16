import { BrowserWindow, ipcMain } from "electron";
import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const DEFAULT_SHORTCUT = "Alt+S";
export const DEFAULT_NOTIFICATION_SHORTCUT = "Alt+X";
type Registry = { register(key: string, action: () => void): boolean; unregister(key: string): void };
type Status = "ok" | "invalid" | "conflict" | "write-failed";
const order = ["Ctrl", "Alt", "Shift", "Super"];
const modifiers = new Map([["ctrl","Ctrl"], ["control","Ctrl"], ["alt","Alt"], ["shift","Shift"], ["super","Super"], ["win","Super"]]);

export function normalizeShortcut(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 48) return null;
  if (!value.trim()) return "";
  const tokens = value.split("+").map((token) => token.trim());
  const key = tokens.pop()?.toUpperCase() || "";
  if (!/^(?:[A-Z0-9]|F(?:[1-9]|1[0-9]|2[0-4]))$/.test(key)) return null;
  const used = new Set<string>();
  for (const token of tokens) {
    const mod = modifiers.get(token.toLowerCase());
    if (!mod || used.has(mod)) return null;
    used.add(mod);
  }
  if (!Array.from(used).some((v) => v !== "Shift")) return null;
  return [...order.filter((v) => used.has(v)), key].join("+");
}

export function shortcutPreferences(path: string, registry: Registry, toggle: () => void, defaultAccelerator = DEFAULT_SHORTCUT) {
  let configured = defaultAccelerator;
  try {
    const stored = JSON.parse(readFileSync(path, "utf8")) as { accelerator?: unknown } | null;
    configured = normalizeShortcut(stored?.accelerator) ?? defaultAccelerator;
  } catch { /* new or unreadable preference */ }
  let active = "";
  const register = (key: string) => {
    try { return registry.register(key, toggle); } catch { return false; }
  };
  if (configured && register(configured)) active = configured;
  const details = () => ({ accelerator: configured, active, defaultAccelerator });
  return {
    details,
    set(value: unknown): { status: Status; details: ReturnType<typeof details> } {
      const next = normalizeShortcut(value);
      if (next === null) return { status: "invalid", details: details() };
      if (next && next !== active && !register(next)) return { status: "conflict", details: details() };
      if (next === active && next === configured) return { status: "ok", details: details() };
      const temp = path + "." + randomUUID() + ".tmp";
      try {
        writeFileSync(temp, JSON.stringify({ accelerator: next }) + "\n", { mode: 0o600, flag: "wx" });
        renameSync(temp, path);
      } catch {
        try { unlinkSync(temp); } catch { /* no temp to remove */ }
        if (next && next !== active) registry.unregister(next);
        return { status: "write-failed", details: details() };
      }
      if (active && active !== next) registry.unregister(active);
      active = configured = next;
      return { status: "ok", details: details() };
    },
    dispose() {
      if (active) registry.unregister(active);
      active = "";
    }
  };
}

type ShortcutAction = "window" | "notifications";

export function makeShortcutSettings(prefs: Record<ShortcutAction, ReturnType<typeof shortcutPreferences>>,
    showToasts: () => boolean, assets: string, preload: string) {
  let win: BrowserWindow | undefined;
  const own = (e: Electron.IpcMainInvokeEvent) => win && !win.isDestroyed() && e.sender === win.webContents &&
    e.senderFrame === win.webContents.mainFrame;
  ipcMain.handle("shortcut-settings:details", (e) => own(e)
    ? { window: prefs.window.details(), notifications: prefs.notifications.details(), showToasts: showToasts() }
    : null);
  ipcMain.handle("shortcut-settings:save", (e, action: unknown, value: unknown) =>
    own(e) && (action === "window" || action === "notifications") ? prefs[action].set(value) : null);
  return {
    refreshNotifications() {
      if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send("shortcut-settings:notification-state", showToasts());
      }
    },
    open() {
      if (win && !win.isDestroyed()) {
        win.show();
        win.focus();
        return;
      }
      const dialog = new BrowserWindow({
        title: "快捷键设置", width: 450, height: 485, show: false, resizable: false,
        maximizable: false, minimizable: false, autoHideMenuBar: true,
        webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true, preload }
      });
      win = dialog;
      dialog.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      dialog.webContents.on("will-navigate", (e) => e.preventDefault());
      dialog.on("closed", () => { if (win === dialog) win = undefined; });
      dialog.once("ready-to-show", () => dialog.show());
      void dialog.loadFile(join(assets, "shortcut-settings.html")).catch(() => {
        if (!dialog.isDestroyed()) dialog.close();
      });
    }
  };
}
