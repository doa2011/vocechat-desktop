const { EventEmitter } = require("node:events");
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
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

async function launch(profile, occupiedShortcuts = [], platform = "win32") {
  let tray, window, shortcutWindow, finishOverlay, menu, appId, lastNotification, notifications = 0, settingsOpened = 0;
  const uiEvents = new EventEmitter();
  const shortcuts = new Map(occupiedShortcuts.map((key) => [key, () => {}]));
  class Tray extends EventEmitter {
    constructor(icon) { super(); tray = this; this.icon = icon; }
    isDestroyed() { return false; }
    setTitle() { assert.fail("setTitle is macOS-only"); }
    setImage(icon) { this.icon = icon; }
    popUpContextMenu(items) { menu = items; }
    setToolTip(tip) { this.tip = tip; }
  }
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super();
      this.title = options?.title;
      this.icon = options?.icon;
      this.isShortcutSettings = options?.title === "快捷键设置";
      if (this.isShortcutSettings) shortcutWindow = this;
      else window = this;
      this.focused = false;
      this.visible = false;
      this.minimized = false;
      this.overlay = null;
      this.webContents = Object.assign(new EventEmitter(), {
        setWindowOpenHandler() {},
        isDestroyed: () => false,
        mainFrame: { url: "" },
        loadFile(file) { this.mainFrame.url = pathToFileURL(file).href; },
        send: (channel, ...args) => { assert(this.isShortcutSettings); uiEvents.emit(channel, {}, ...args); },
        executeJavaScript: () => new Promise((resolve) => { finishOverlay = resolve; })
      });
    }
    async loadFile(file) { this.webContents.loadFile(file); this.emit("ready-to-show"); }
    isFocused() { return this.focused; }
    isDestroyed() { return false; }
    isMinimized() { return this.minimized; }
    isVisible() { return this.visible; }
    show() { if (this.isShortcutSettings) settingsOpened++; this.visible = true; this.emit("show"); }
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
  const handlers = new Map();
  const ipcMain = Object.assign(new EventEmitter(), { handle(key, fn) { handlers.set(key, fn); } });
  const invokeSettings = async (channel, ...args) => handlers.get(channel)({
    sender: shortcutWindow.webContents, senderFrame: shortcutWindow.webContents.mainFrame
  }, ...args);
  const mocks = {
    "node:os": { release: () => "10.0.26100" },
    electron: {
      app, Tray, BrowserWindow, ipcMain,
      globalShortcut: { register: (key, fn) => !shortcuts.has(key) && !!shortcuts.set(key, fn), unregister: key => shortcuts.delete(key) },
      Menu: { buildFromTemplate: (items) => items.map((item) => ({ ...item })) },
      session: { defaultSession: { setPermissionRequestHandler() {} } },
      nativeImage: { createFromDataURL: (v) => v },
      Notification: class extends EventEmitter {
        constructor(options) { super(); lastNotification = options; }
        show() { notifications++; }
      }
    },
    "./user-data": { readUserData: () => [], writeUserData() {} },
    "./logger": {},
    "./notification-preferences": preferences,
    "./quick-reply": { makeQuickReply: () => ({ target() {}, open() { return false; } }) },
    "./quit-status": { quitStatus() {} },
    "./shortcut-settings": {},
    "../../package.json": require("../package.json")
  };
  const req = (id) => Object.hasOwn(mocks, id) ? mocks[id] : require(id);
  new Function("exports", "require", shortcutCode)(mocks["./shortcut-settings"], req);
  new Function("exports", "require", "process", "__dirname", "console", source)(
    {}, req, { platform, env: {} }, path.resolve("dist-electron/main"), { log() {}, error() {} }
  );
  await Promise.resolve();
  return {
    tray, window, appId, shortcuts, ipcMain, uiEvents, invokeSettings, handlers,
    settingsOpened: () => settingsOpened,
    quit: () => app.emit("will-quit"),
    openSettingsFromTray: () => {
      tray.emit("right-click");
      menu.find((item) => item.label === "快捷键设置…").click();
    },
    menuLabels: () => { tray.emit("right-click"); return menu.map((item) => item.label); },
    notificationToggle: () => {
      tray.emit("right-click");
      return menu.find((item) => item.type === "checkbox");
    },
    receive: () => ipcMain.emit("vocechat-new-msg", {}, { content: "local test" }),
    notifications: () => notifications,
    lastNotification: () => lastNotification,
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
  assert.equal(h.tray.tip, "RustDesk (VoceChat)");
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


test("Quit Status sits directly above Quit RustDesk (VoceChat)", async (t) => {
  const h = await launch(temporaryProfile(t));
  assert.deepEqual(h.menuLabels().slice(-2), ["Quit Status", "Quit RustDesk (VoceChat)"]);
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

function titlebarFor(platform, ipcRenderer) {
  const code = ts.transpileModule(readFileSync("src/components/titlebar.tsx", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }
  }).outputText;
  const exports = {};
  const make = (type, props) => ({ type, props });
  new Function("exports", "require", "process", code)(exports, (id) => {
    if (id === "react/jsx-runtime") return { jsx: make, jsxs: make };
    if (id === "electron") return { ipcRenderer };
    if (id.startsWith("@/assets/")) return () => null;
    throw new Error("Unexpected title bar dependency: " + id);
  }, { platform });
  return exports.default();
}

test("the visible Windows title-bar button and tray open the same local shortcut settings", async (t) => {
  const h = await launch(temporaryProfile(t), ["Alt+S"]);
  const main = h.window.webContents;
  const original = main.mainFrame.url;
  main.mainFrame.url += "#/";
  const sender = { send: (channel) => h.ipcMain.emit(channel, { sender: main, senderFrame: main.mainFrame }) };
  const findButton = (root) => root.props.children.find(
    (node) => node?.type === "button" && node.props.children === "快捷键设置"
  );

  assert.equal(findButton(titlebarFor("linux", sender)), undefined);
  assert.equal(findButton(titlebarFor("darwin", sender)), undefined);
  const button = findButton(titlebarFor("win32", sender));
  assert.equal(button.props.type, "button");
  assert.match(button.props.className, /app-no-drag/);
  button.props.onClick();
  assert.equal(h.settingsOpened(), 1);
  const details = await h.invokeSettings("shortcut-settings:details");
  assert.deepEqual(details.window, { accelerator: "Alt+S", active: "", defaultAccelerator: "Alt+S" });
  assert.deepEqual(details.notifications, { accelerator: "Alt+X", active: "Alt+X", defaultAccelerator: "Alt+X" });
  h.openSettingsFromTray();
  assert.equal(h.settingsOpened(), 2);

  const event = { sender: main, senderFrame: main.mainFrame };
  h.ipcMain.emit("shortcut-settings:open", { ...event, sender: {} });
  h.ipcMain.emit("shortcut-settings:open", { ...event, senderFrame: { url: original } });
  assert.equal(h.settingsOpened(), 2);
  main.mainFrame.url = "https://example.invalid/index.html";
  button.props.onClick();
  assert.equal(h.settingsOpened(), 2);
});

test("Alt+X toggles only persisted desktop popups and leaves the unread badge and window intact", async (t) => {
  const profile = temporaryProfile(t);
  let h = await launch(profile);
  const altX = h.shortcuts.get("Alt+X");
  assert.equal(typeof altX, "function");
  h.tray.emit("click");
  h.window.hide();
  altX();
  assert.equal(h.notifications(), 0, "switching off does not create a toast");
  assert.equal(h.window.isVisible(), false);
  assert.equal(h.notificationToggle().checked, false);
  assert.equal(JSON.parse(readFileSync(path.join(profile, "notifications.json"))).showToasts, false);
  h.receive();
  assert.equal(h.notifications(), 0);
  assert.equal(path.basename(h.tray.icon), "tray-windows-unread.ico");
  assert.match(h.tray.tip, /1 new message$/);
  h.finishOverlay("muted taskbar overlay");
  await new Promise(setImmediate);
  assert.equal(h.window.overlay, "muted taskbar overlay");
  h.quit();
  assert.equal(h.shortcuts.get("Alt+X"), undefined);
  assert.equal(h.shortcuts.get("Alt+S"), undefined);

  h = await launch(profile);
  assert.equal(h.notificationToggle().checked, false);
  h.shortcuts.get("Alt+X")();
  assert.equal(h.notifications(), 0, "switching on does not create a toast");
  assert.equal(h.notificationToggle().checked, true);
  h.receive();
  assert.equal(h.notifications(), 1);
  let menuItem = h.notificationToggle();
  menuItem.checked = false;
  menuItem.click(menuItem);
  assert.equal(h.notificationToggle().checked, false);
  h.shortcuts.get("Alt+X")();
  assert.equal(h.notificationToggle().checked, true);
  assert.equal((await launch(profile)).notificationToggle().checked, true);
});

test("Older window/popup settings are retained, including a personalized Alt+X assignment", async (t) => {
  const profile = temporaryProfile(t);
  writeFileSync(path.join(profile, "window-shortcut.json"), '{"accelerator":"Alt+X"}');
  writeFileSync(path.join(profile, "notifications.json"), '{"showToasts":false}');
  let h = await launch(profile);
  h.openSettingsFromTray();
  let details = await h.invokeSettings("shortcut-settings:details");
  assert.equal(details.window.active, "Alt+X");
  assert.deepEqual(details.notifications, { accelerator: "Alt+X", active: "", defaultAccelerator: "Alt+X" });
  assert.equal(details.showToasts, false);
  assert.equal((await h.invokeSettings("shortcut-settings:save", "notifications", "Alt+X")).status, "conflict");
  assert.equal((await h.invokeSettings("shortcut-settings:save", "notifications", "Alt+Q")).status, "ok");
  h.shortcuts.get("Alt+X")();
  assert.equal(h.window.isVisible(), true);
  assert.equal(h.notificationToggle().checked, false);
  h.shortcuts.get("Alt+Q")();
  assert.equal(h.window.isVisible(), true);
  assert.equal(h.notificationToggle().checked, true);
  assert.equal((await h.invokeSettings("shortcut-settings:save", "notifications", "")).status, "ok");
  assert.equal(h.shortcuts.has("Alt+Q"), false);
  h.quit();
  h = await launch(profile);
  h.openSettingsFromTray();
  details = await h.invokeSettings("shortcut-settings:details");
  assert.deepEqual(details.notifications, { accelerator: "", active: "", defaultAccelerator: "Alt+X" });
  assert.equal(details.window.active, "Alt+X");
  assert.equal(details.showToasts, true);
});

test("Linux does not register Windows shortcuts", async (t) => {
  const h = await launch(temporaryProfile(t), [], "linux");
  assert.equal(h.shortcuts.size, 0);
  assert.equal(h.notificationToggle(), undefined);
  assert(!h.menuLabels().includes("快捷键设置…"));
});

function loadShortcutDialog(h) {
  const exports = {};
  const preloadCode = ts.transpileModule(readFileSync("electron/preload/shortcut-settings.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS }
  }).outputText;
  const window = {};
  new Function("exports", "require", preloadCode)(exports, () => ({
    contextBridge: { exposeInMainWorld: (key, value) => { window[key] = value; } },
    ipcRenderer: { invoke: h.invokeSettings, on: h.uiEvents.on.bind(h.uiEvents) }
  }));
  const make = () => Object.assign(new EventEmitter(), {
    disabled: true, textContent: "", value: "", focus() {},
    addEventListener(name, fn) { this.on(name, fn); }
  });
  const html = readFileSync("public/shortcut-settings.html", "utf8");
  const forms = Array.from(html.matchAll(/<form data-shortcut="([^"]+)">([\s\S]*?)<\/form>/g), ([, action, body]) => {
    assert.match(body, /<input /);
    assert.match(body, /data-disable/);
    assert.match(body, /data-reset/);
    assert.match(body, /class="shortcut-status" role="status"/);
    const parts = { input: make(), ".shortcut-status": make(), "[data-disable]": make(), "[data-reset]": make() };
    return Object.assign(make(), {
      dataset: { shortcut: action }, parts,
      querySelector: (key) => parts[key],
      querySelectorAll: (key) => { assert.equal(key, "button"); return [parts["[data-disable]"], parts["[data-reset]"], make()]; }
    });
  });
  assert.match(html, /id="notification-state" role="status"/);
  const notificationState = make();
  const document = {
    querySelector: (key) => { assert.equal(key, "#notification-state"); return notificationState; },
    querySelectorAll: (key) => { assert.equal(key, "form[data-shortcut]"); return forms; }
  };
  new Function("window", "document", readFileSync("public/shortcut-settings-ui.js", "utf8"))(window, document);
  return { forms, notificationState, api: window.voceShortcutSettings };
}

test("visible settings wire Alt+X through the real dialog and preload, update state, and reject conflict", async (t) => {
  const h = await launch(temporaryProfile(t), ["Alt+X"]);
  const main = h.window.webContents;
  const button = titlebarFor("win32", { send: (channel) => h.ipcMain.emit(channel, {
    sender: main, senderFrame: main.mainFrame
  }) }).props.children.find((node) => node?.type === "button" && node.props.children === "快捷键设置");
  button.props.onClick();
  const { forms, notificationState, api } = loadShortcutDialog(h);
  const tick = () => new Promise(setImmediate);
  await tick();
  assert.deepEqual(forms.map((form) => form.dataset.shortcut), ["window", "notifications"]);
  const [mainForm, popupForm] = forms;
  assert.equal(mainForm.parts.input.value, "Alt+S");
  assert.equal(popupForm.parts.input.value, "Alt+X");
  assert.match(popupForm.parts[".shortcut-status"].textContent, /未能注册/);
  assert.equal(notificationState.textContent, "弹窗通知：已开启");
  assert.equal(await api.save("__proto__", "Alt+T"), null);
  assert.equal(await h.handlers.get("shortcut-settings:save")({ sender: main, senderFrame: main.mainFrame }, "notifications", "Alt+T"), null);
  assert.equal(h.shortcuts.has("Alt+T"), false);
  assert.equal(popupForm.parts.input.disabled, false);
  const submit = () => popupForm.emit("submit", { preventDefault() {} });
  popupForm.parts.input.value = "Alt+S";
  submit();
  await tick();
  assert.match(popupForm.parts[".shortcut-status"].textContent, /被占用/);
  assert.equal(mainForm.parts.input.value, "Alt+S");
  popupForm.parts.input.value = "ctrl+shift+x";
  submit();
  await tick();
  assert.equal(popupForm.parts.input.value, "Ctrl+Shift+X");
  assert.match(popupForm.parts[".shortcut-status"].textContent, /当前生效/);
  assert.equal(h.shortcuts.get("Alt+X") instanceof Function, true); // external registration retained
  h.shortcuts.get("Ctrl+Shift+X")();
  assert.equal(notificationState.textContent, "弹窗通知：已关闭");
  assert.equal(h.notificationToggle().checked, false);
  const checkbox = h.notificationToggle();
  checkbox.checked = true;
  checkbox.click(checkbox);
  assert.equal(notificationState.textContent, "弹窗通知：已开启");
  popupForm.parts["[data-reset]"].emit("click");
  await tick();
  assert.match(popupForm.parts[".shortcut-status"].textContent, /被占用/);
  assert.equal(h.shortcuts.has("Ctrl+Shift+X"), true);
  h.shortcuts.delete("Alt+X"); // Other app released the default.
  popupForm.parts["[data-reset]"].emit("click");
  await tick();
  assert.equal(popupForm.parts.input.value, "Alt+X");
  assert.equal(h.shortcuts.has("Ctrl+Shift+X"), false);
  assert.equal(typeof h.shortcuts.get("Alt+X"), "function");
  popupForm.parts["[data-disable]"].emit("click");
  await tick();
  assert.equal(h.shortcuts.has("Alt+X"), false);
  assert.equal(h.shortcuts.has("Alt+S"), true);
  assert.match(popupForm.parts[".shortcut-status"].textContent, /已禁用/);
  assert.equal(notificationState.textContent, "弹窗通知：已开启");
});

test("RustDesk theme retains distinct VoceChat install identity and routes the uploaded artwork to Windows", async (t) => {
  const h = await launch(temporaryProfile(t));
  const pkg = require("../package.json");
  assert.equal(pkg.name, "VoceChat");
  assert.equal(pkg.build.appId, "chat.voce.privoce");
  assert.equal(pkg.build.productName, "RustDesk (VoceChat)");
  assert.equal(pkg.build.win.executableName, "RustDesk-VoceChat");
  assert.equal(pkg.build.nsis.shortcutName, "RustDesk (VoceChat)");
  assert.equal(pkg.build.nsis.uninstallDisplayName, "RustDesk (VoceChat)");
  assert.equal(pkg.build.nsis.deleteAppDataOnUninstall, false);
  assert.equal(h.window.title, "RustDesk (VoceChat)");
  assert.equal(path.basename(h.window.icon), "favicon.ico");
  h.receive();
  assert.equal(h.lastNotification().title, "RustDesk (VoceChat)");
  assert.equal(path.basename(h.lastNotification().icon), "favicon.ico");
  const icon = readFileSync("src/assets/icon.png");
  assert.equal(icon.readUInt32BE(16), 38);
  assert.equal(icon.readUInt32BE(20), 35);
  assert.equal(require("node:crypto").createHash("sha256").update(icon).digest("hex"),
    "b1a43bb62c44fd8660f5dd674539a1460ec96b8e50a3ab89a7198e2b6f4276fd");
  assert.deepEqual(readFileSync("public/favicon.ico"), readFileSync("build/icon.ico"));
});
