const { EventEmitter } = require("node:events");
const { mkdtempSync, readFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const ts = require("typescript");

const source = ts.transpileModule(readFileSync("electron/main/index.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true }
}).outputText;

const preferencesSource = ts.transpileModule(
  readFileSync("electron/main/notification-preferences.ts", "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS } }
).outputText;
const preferences = {};
new Function("exports", "require", preferencesSource)(preferences, require);
const shortcutCode = ts.transpileModule(readFileSync("electron/main/shortcut-settings.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS }
}).outputText;
const shortcutModule = {};
new Function("exports", "require", shortcutCode)(shortcutModule, (id) => id === "electron" ? {} : require(id));

function temporaryProfile(t) {
  const profile = mkdtempSync(path.join(tmpdir(), "vocechat-tray-test-"));
  t.after(() => rmSync(profile, { recursive: true, force: true }));
  return profile;
}

async function launch(profile) {
  let tray, window, finishOverlay, menu, appId, notifications = 0;
  const shortcuts = new Map();
  class Tray extends EventEmitter {
    constructor(icon) { super(); tray = this; this.icon = icon; }
    isDestroyed() { return false; }
    setTitle() { assert.fail("setTitle is macOS-only"); }
    setImage(icon) { this.icon = icon; }
    popUpContextMenu(items) { menu = items; }
    setToolTip(tip) { this.tip = tip; }
  }
  class BrowserWindow extends EventEmitter {
    constructor() {
      super();
      window = this;
      this.focused = false;
      this.visible = false;
      this.minimized = false;
      this.overlay = null;
      this.webContents = {
        setWindowOpenHandler() {},
        loadFile() {},
        executeJavaScript: () => new Promise((resolve) => { finishOverlay = resolve; })
      };
    }
    loadFile() {}
    isFocused() { return this.focused; }
    isDestroyed() { return false; }
    isMinimized() { return this.minimized; }
    isVisible() { return this.visible; }
    show() { this.visible = true; this.emit("show"); }
    hide() { this.visible = false; this.focused = false; }
    restore() { this.minimized = false; this.visible = true; this.emit("restore"); }
    focus() { this.focused = true; this.emit("focus"); }
    setOverlayIcon(icon) { this.overlay = icon; }
  }
  const app = Object.assign(new EventEmitter(), {
    whenReady: () => Promise.resolve(),
    commandLine: { appendSwitch() {} },
    getPath: (key) => { assert.equal(key, "userData"); return profile; },
    requestSingleInstanceLock: () => true,
    setAppUserModelId(id) { appId = id; }
  });
  const ipcMain = Object.assign(new EventEmitter(), { handle() {} });
  const mocks = {
    "node:os": { release: () => "10.0.26100" },
    electron: {
      app, Tray, BrowserWindow, ipcMain,
      globalShortcut: { register: (key, fn) => !shortcuts.has(key) && !!shortcuts.set(key, fn), unregister: key => shortcuts.delete(key) },
      Menu: { buildFromTemplate: (items) => items },
      session: { defaultSession: { setPermissionRequestHandler() {} } },
      nativeImage: { createFromDataURL: (v) => v },
      Notification: class extends EventEmitter { show() { notifications++; } }
    },
    "./user-data": { readUserData: () => [] },
    "./logger": {},
    "./notification-preferences": preferences,
    "./quick-reply": { makeQuickReply: () => ({ target() {}, open() { return false; } }) },
    "./quit-status": { quitStatus() {} },
    "./shortcut-settings": { ...shortcutModule, makeShortcutSettings: () => ({ open() {} }) },
    "../../package.json": require("../package.json")
  };
  const req = (id) => Object.hasOwn(mocks, id) ? mocks[id] : require(id);
  new Function("exports", "require", "process", "__dirname", "console", source)(
    {}, req, { platform: "win32", env: {} }, path.resolve("dist-electron/main"), { log() {}, error() {} }
  );
  await Promise.resolve();
  return {
    tray, window, appId, shortcuts,
    menuLabels: () => { tray.emit("right-click"); return menu.map((item) => item.label); },
    notificationToggle: () => {
      tray.emit("right-click");
      return menu.find((item) => item.type === "checkbox");
    },
    receive: () => ipcMain.emit("vocechat-new-msg", {}, { content: "local test" }),
    notifications: () => notifications,
    finishOverlay: (v) => finishOverlay(v)
  };
}

test("Windows IPC switches the system tray immediately when unfocused and clears it on return", async (t) => {
  const h = await launch(temporaryProfile(t));
  assert.equal(path.basename(h.tray.icon), "tray-windows.ico");
  h.receive();
  assert.equal(path.basename(h.tray.icon), "tray-windows-unread.ico");
  assert.match(h.tray.tip, /1 new message$/);
  assert.equal(h.notifications(), 1);
  h.window.show();
  assert.equal(path.basename(h.tray.icon), "tray-windows-unread.ico");
  h.window.hide();
  h.tray.emit("click");
  assert.equal(path.basename(h.tray.icon), "tray-windows.ico");
  assert.equal(h.tray.tip, "OneDrive");
  h.finishOverlay("stale overlay");
  await new Promise(setImmediate);
  assert.equal(h.window.overlay, null);
  h.receive();
  assert.equal(h.notifications(), 1);
  assert.equal(path.basename(h.tray.icon), "tray-windows.ico");
});

test("Windows icons include standard tray sizes and distinct unread artwork", () => {
  const requiredSizes = [16, 20, 24, 32, 40, 48, 64];
  const normal = readFileSync("public/tray-windows.ico");
  const badged = readFileSync("public/tray-windows-unread.ico");
  for (const icon of [normal, badged]) {
    assert.equal(icon.readUInt16LE(0), 0);
    assert.equal(icon.readUInt16LE(2), 1);
    const sizes = Array.from({ length: icon.readUInt16LE(4) }, (_, i) => icon[6 + i * 16]);
    assert.deepEqual(sizes.sort((a, b) => a - b), requiredSizes);
  }
  assert.notDeepEqual(normal, badged);
});


test("Windows uses the installer AppUserModelID and saves toast mute independently of the tray dot", async (t) => {
  const profile = temporaryProfile(t);
  let h = await launch(profile);
  assert.equal(h.appId, "chat.voce.privoce");
  assert.equal(h.appId, require("../package.json").build.appId);
  let toggle = h.notificationToggle();
  assert.equal(toggle.label, "显示弹窗通知");
  assert.equal(toggle.checked, true);
  toggle.checked = false;
  toggle.click(toggle);
  h.receive();
  assert.equal(h.notifications(), 0);
  assert.equal(path.basename(h.tray.icon), "tray-windows-unread.ico");
  assert.match(h.tray.tip, /1 new message$/);
  h = await launch(profile);
  toggle = h.notificationToggle();
  assert.equal(toggle.checked, false);
  h.receive();
  assert.equal(h.notifications(), 0);
  assert.equal(path.basename(h.tray.icon), "tray-windows-unread.ico");
  toggle.checked = true;
  toggle.click(toggle);
  h.receive();
  assert.equal(h.notifications(), 1);
  assert.match(h.tray.tip, /2 new messages$/);
  const restarted = await launch(profile);
  assert.equal(restarted.notificationToggle().checked, true);
});

test("Windows left click toggles hidden and visible, including an unfocused visible window", async (t) => {
  const h = await launch(temporaryProfile(t));
  h.tray.emit("click");
  assert.equal(h.window.isVisible(), true);
  assert.equal(h.window.isFocused(), true);
  h.tray.emit("click");
  assert.equal(h.window.isVisible(), false);
  h.window.show(); // Visible but unfocused.
  assert.equal(h.window.isFocused(), false);
  h.tray.emit("click");
  assert.equal(h.window.isVisible(), false);
  h.window.show();
  h.window.minimized = true;
  h.tray.emit("click");
  assert.equal(h.window.isMinimized(), false);
  assert.equal(h.window.isVisible(), true);
  assert.equal(h.window.isFocused(), true);
  h.tray.emit("right-click");
  assert.equal(h.window.isVisible(), true);
});


test("Quit Status sits directly above Quit OneDrive", async (t) => {
  const h = await launch(temporaryProfile(t));
  assert.deepEqual(h.menuLabels().slice(-2), ["Quit Status", "Quit OneDrive"]);
});

test("Alt+S and tray click toggle the same window without touching reply or notification settings", async (t) => {
  const h = await launch(temporaryProfile(t));
  const toggle = h.shortcuts.get("Alt+S");
  assert.equal(typeof toggle, "function");
  assert(h.menuLabels().includes("快捷键设置…"));
  toggle();
  assert.equal(h.window.isVisible(), true);
  h.tray.emit("click");
  assert.equal(h.window.isVisible(), false);
  h.window.minimized = true;
  toggle();
  assert.equal(h.window.isMinimized(), false);
  assert.equal(h.window.isFocused(), true);
  toggle();
  assert.equal(h.window.isVisible(), false);
});

test("shortcut preferences persist, reject conflicts without losing the previous key, and disable on restart", (t) => {
  const profile = temporaryProfile(t);
  const pathToPrefs = path.join(profile, "shortcut.json");
  const registered = new Map([["Ctrl+K", () => {}]]);
  const registry = { register: (key, cb) => !registered.has(key) && !!registered.set(key, cb), unregister: key => registered.delete(key) };
  const prefs = shortcutModule.shortcutPreferences(pathToPrefs, registry, () => {});
  assert.equal(prefs.details().active, "Alt+S");
  assert.equal(prefs.set("Ctrl+K").status, "conflict");
  assert(registered.has("Alt+S"));
  assert.equal(prefs.set("Shift+L").status, "invalid");
  assert.equal(prefs.set("shift + control + s").status, "ok");
  assert(!registered.has("Alt+S"));
  assert.equal(JSON.parse(readFileSync(pathToPrefs)).accelerator, "Ctrl+Shift+S");
  prefs.dispose();
  assert(!registered.has("Ctrl+Shift+S"));
  const reopened = shortcutModule.shortcutPreferences(pathToPrefs, registry, () => {});
  assert.equal(reopened.details().active, "Ctrl+Shift+S");
  assert.equal(reopened.set("").status, "ok");
  reopened.dispose();
  assert.equal(shortcutModule.shortcutPreferences(pathToPrefs, registry, () => {}).details().active, "");
});

test("a save failure releases only the new registration", (t) => {
  const profile = temporaryProfile(t);
  const registered = new Set();
  const registry = { register: key => { registered.add(key); return true; }, unregister: key => registered.delete(key) };
  const prefs = shortcutModule.shortcutPreferences(path.join(profile, "missing", "shortcut.json"), registry, () => {});
  assert.equal(prefs.set("Ctrl+Y").status, "write-failed");
  assert.deepEqual([...registered], ["Alt+S"]);
});
