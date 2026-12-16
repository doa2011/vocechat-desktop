const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const { EventEmitter } = require("node:events");
const ts = require("typescript");

test("switch feedback never takes focus, shows for 1000 ms and replaces prior feedback", () => {
  const windows = [];
  const timers = new Map();
  let seq = 0;
  class Tip extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.webContents = new EventEmitter();
      this.webContents.setWindowOpenHandler = () => {};
      windows.push(this);
    }
    setIgnoreMouseEvents(value) { this.clickThrough = value; }
    isDestroyed() { return !!this.destroyed; }
    destroy() { this.destroyed = true; }
    showInactive() { this.shown = true; }
    async loadURL(url) { this.html = decodeURIComponent(url); }
  }
  const screen = { getCursorScreenPoint: () => ({ x: -40, y: 16 }),
    getDisplayNearestPoint: () => ({ workArea: { x: -1200, y: 0, width: 1200, height: 860 } }) };
  const result = {};
  const { outputText } = ts.transpileModule(readFileSync("electron/main/notification-feedback.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  });
  new Function("exports", "require", "setTimeout", "clearTimeout", outputText)(
    result, () => ({ BrowserWindow: Tip, screen }),
    (fn, delay) => (timers.set(++seq, { fn, delay }), seq), (id) => timers.delete(id)
  );
  const feedback = result.notificationFeedback();
  assert.equal(windows.length, 0, "no startup feedback");
  feedback.show(true);
  assert.equal(timers.size, 0, "starts only when visible");
  assert.match(windows[0].html, /消息通知已开启/);
  assert.equal(windows[0].options.focusable, false);
  assert.equal(windows[0].options.skipTaskbar, true);
  assert.ok(windows[0].options.x < 0);
  assert.equal(windows[0].clickThrough, true);
  windows[0].emit("ready-to-show");
  assert.equal(windows[0].shown, true);
  assert.equal(timers.get(1).delay, 1000);
  feedback.show(false);
  assert.equal(windows[0].destroyed, true);
  assert.equal(timers.size, 0);
  assert.match(windows[1].html, /消息通知已关闭/);
  windows[1].emit("ready-to-show");
  assert.equal(timers.get(2).delay, 1000);
  timers.get(2).fn();
  assert.equal(windows[1].destroyed, true);
  assert.equal(timers.size, 0);
});
