const { EventEmitter } = require("node:events");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const ts = require("typescript");

const source = ts.transpileModule(readFileSync("electron/main/index.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS }
}).outputText;

async function launch() {
  let tray, window, finishOverlay, notifications = 0;
  class Tray extends EventEmitter {
    constructor(icon) { super(); tray = this; this.icon = icon; }
    isDestroyed() { return false; }
    setTitle() { assert.fail("setTitle is macOS-only"); }
    setImage(icon) { this.icon = icon; }
    setToolTip(tip) { this.tip = tip; }
  }
  class BrowserWindow extends EventEmitter {
    constructor() {
      super();
      window = this;
      this.focused = false;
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
    isMinimized() { return false; }
    isVisible() { return false; }
    show() { this.emit("show"); }
    focus() { this.focused = true; this.emit("focus"); }
    setOverlayIcon(icon) { this.overlay = icon; }
  }
  const app = Object.assign(new EventEmitter(), {
    whenReady: () => Promise.resolve(),
    commandLine: { appendSwitch() {} },
    getName: () => "VoceChat",
    requestSingleInstanceLock: () => true,
    setAppUserModelId() {}
  });
  const ipcMain = Object.assign(new EventEmitter(), { handle() {} });
  const mocks = {
    "node:os": { release: () => "10.0.26100" },
    electron: {
      app, Tray, BrowserWindow, ipcMain,
      Menu: { buildFromTemplate() {} },
      session: { defaultSession: { setPermissionRequestHandler() {} } },
      nativeImage: { createFromDataURL: (v) => v },
      Notification: class extends EventEmitter { show() { notifications++; } }
    },
    "./user-data": { readUserData: () => [] },
    "./logger": {}
  };
  const req = (id) => Object.hasOwn(mocks, id) ? mocks[id] : require(id);
  new Function("exports", "require", "process", "__dirname", "console", source)(
    {}, req, { platform: "win32", env: {} }, path.resolve("dist-electron/main"), { log() {}, error() {} }
  );
  await Promise.resolve();
  return {
    tray, window,
    receive: () => ipcMain.emit("vocechat-new-msg", {}, { content: "local test" }),
    notifications: () => notifications,
    finishOverlay: (v) => finishOverlay(v)
  };
}

test("Windows IPC switches the system tray immediately when unfocused and clears it on return", async () => {
  const h = await launch();
  assert.equal(path.basename(h.tray.icon), "tray-windows.ico");
  h.receive();
  assert.equal(path.basename(h.tray.icon), "tray-windows-unread.ico");
  assert.match(h.tray.tip, /1 new message$/);
  assert.equal(h.notifications(), 1);
  h.window.show();
  assert.equal(path.basename(h.tray.icon), "tray-windows-unread.ico");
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
