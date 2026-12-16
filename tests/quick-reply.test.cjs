const { readFileSync } = require("node:fs");
const { webcrypto } = require("node:crypto");
const { runInNewContext } = require("node:vm");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");

function load(text, globals = {}) {
  const code = ts.transpileModule(text, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  runInNewContext(code, { exports, require: (id) => id === "electron" ? {} : require(id), ...globals });
  return exports;
}
const desktop = load(readFileSync("electron/main/quick-reply.ts", "utf8"), { setTimeout, clearTimeout });
const patch = readFileSync("compat/vocechat-web-0.9.125-quick-reply.patch", "utf8");
const bridgeSection = patch.split("diff --git ").find((s) => s.includes("new file mode") && s.includes("desktop-reply.ts"));
const bridgeCode = bridgeSection.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).map((l) => l.slice(1)).join("\n");
const page = "https://chat.example.test/path";

test("sends once to the exact notification; same names and text on another server do not matter", async () => {
  const a = {}, b = {};
  const log = [];
  const A = load(bridgeCode, { crypto: webcrypto, window: a });
  const B = load(bridgeCode, { crypto: webcrypto, window: b });
  const ticket = A.desktopReplyOffer(async (text) => { log.push(["a", text]); return { ok: true }; });
  B.desktopReplyOffer(async (text) => { log.push(["b", text]); return { ok: true }; });
  const run = (source, window = a, origin = "https://chat.example.test") =>
    runInNewContext(source, { window, location: { origin, pathname: "/path", search: "" } });
  const payload = { ticket, page };
  const text = 'a") ; alert("not code") //\n中文';
  assert.equal((await desktop.sendQuickReply(payload, text, s => run(s, a, "https://elsewhere.test"))).status, "unavailable");
  assert.equal((await desktop.sendQuickReply(payload, text, s => run(s, b))).status, "unavailable");
  assert.equal((await desktop.sendQuickReply(payload, text, s => run(s))).status, "sent");
  assert.equal((await desktop.sendQuickReply(payload, text, s => run(s))).status, "unavailable");
  assert.deepEqual(log, [["a", text]]);
});

test("a transport failure cannot trigger a second send, but a confirmed rejection can be retried", async () => {
  const window = {};
  const { desktopReplyOffer } = load(bridgeCode, { crypto: webcrypto, window });
  let calls = 0;
  const one = desktopReplyOffer(async () => { calls++; throw Error("network"); });
  const two = desktopReplyOffer(async () => { calls++; return { ok: false, retryable: true }; });
  const send = (ticket) => desktop.sendQuickReply({ ticket, page }, "hello", (s) =>
    runInNewContext(s, { window, location: { origin: "https://chat.example.test", pathname: "/path", search: "" } }));
  assert.equal((await send(one)).status, "uncertain");
  assert.equal((await send(one)).status, "unavailable");
  assert.equal((await send(two)).status, "rejected");
  assert.equal((await send(two)).status, "rejected");
  assert.equal(calls, 3);
});

test("bubble stays near the notification in the clicked monitor's work area", () => {
  const work = { x: -1600, y: -40, width: 1600, height: 860 };
  const asPlain = (v) => JSON.parse(JSON.stringify(v));
  assert.deepEqual(asPlain(desktop.quickReplyBounds(work, { x: -100, y: 610 })),
    { x: -372, y: 578, width: 360, height: 156 });
  assert.deepEqual(asPlain(desktop.quickReplyBounds(work, { x: -20, y: 815 })),
    { x: -372, y: 652, width: 360, height: 156 });
  assert.deepEqual(asPlain(desktop.quickReplyBounds(work, { x: -900, y: 100 })),
    { x: -372, y: 652, width: 360, height: 156 });
  const tiny = { x: 70, y: 35, width: 250, height: 120 };
  const bounds = desktop.quickReplyBounds(tiny, { x: 319, y: 150 });
  assert(bounds.x >= tiny.x && bounds.y >= tiny.y);
  assert(bounds.x + bounds.width <= tiny.x + tiny.width);
  assert(bounds.y + bounds.height <= tiny.y + tiny.height);
});

test("Enter sends the text, both newline chords and IME confirmation never send", async () => {
  class Element {
    handlers = {};
    value = "";
    disabled = true;
    maxLength = 4000;
    selectionStart = 0;
    selectionEnd = 0;
    addEventListener(name, fn) { this.handlers[name] = fn; }
    focus() {}
    setRangeText(text, start, end) {
      this.value = this.value.slice(0, start) + text + this.value.slice(end);
      this.selectionStart = this.selectionEnd = start + text.length;
    }
  }
  const ids = Object.fromEntries(["#text", "#send", "#status", "#cancel", "#recipient", "#preview", "form"].map(id => [id, new Element()]));
  const field = ids["#text"];
  let submissions = 0, closes = 0, pending;
  const sent = [];
  ids.form.requestSubmit = () => { submissions++; pending = ids.form.handlers.submit({ preventDefault() {} }); };
  runInNewContext(readFileSync("public/quick-reply-ui.js", "utf8"), {
    window: { voceQuickReply: {
      details: async () => ({ title: "原通知", preview: "通知正文" }),
      send: async text => { sent.push(text); return { status: "sent" }; },
      close: () => { closes++; }
    } },
    document: { querySelector: id => ids[id], addEventListener() {} }
  });
  await Promise.resolve();
  field.value = "甲乙"; field.selectionStart = field.selectionEnd = 1;
  field.handlers.input();
  function key(args = {}) {
    const event = { key: "Enter", prevented: false, preventDefault() { this.prevented = true; }, ...args };
    field.handlers.keydown(event);
    return event.prevented;
  }
  assert.equal(key({ shiftKey: true }), false, "native textarea inserts the newline");
  assert.equal(key({ ctrlKey: true }), true);
  assert.equal(field.value, "甲\n乙");
  field.handlers.compositionstart();
  assert.equal(key(), false);
  field.handlers.compositionend();
  assert.equal(key({ isComposing: true }), false);
  assert.equal(key({ keyCode: 229 }), false);
  assert.equal(submissions, 0);
  assert.equal(key(), true);
  assert.equal(key({ repeat: true }), true);
  await pending;
  assert.equal(submissions, 1);
  assert.deepEqual(sent, ["甲\n乙"]);
  assert.equal(closes, 1);
});
