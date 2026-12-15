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
