const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");

function load(text, globals = {}) {
  const code = ts.transpileModule(text, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  runInNewContext(code, { exports, URL, setTimeout, clearTimeout, ...globals });
  return exports;
}
const { quitStatus } = load(readFileSync("electron/main/quit-status.ts", "utf8"));
const patch = readFileSync("compat/vocechat-web-0.9.125-quick-reply.patch", "utf8");
const webCode = patch.split("diff --git ").find((s) => s.includes("new file mode") && s.includes("src/desktop-logout.ts"))
  .split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).map((l) => l.slice(1)).join("\n");
const source = "https://chat.example.test/root";
const view = { id: 42, active: true, source };
function pageRun(window) {
  return async (code) => runInNewContext(code, { window, location: { origin: "https://chat.example.test", pathname: "/root" } });
}

test("logout revokes only the selected account, saves the cleared state, then quits", async () => {
  const window = {};
  const { installDesktopLogout } = load(webCode, { window });
  let signedIn = true;
  const steps = [];
  let resolveRevoke;
  installDesktopLogout(() => signedIn, async () => {
    steps.push("revoke");
    await new Promise((resolve) => { resolveRevoke = resolve; });
  }, () => { steps.push("clear"); signedIn = false; });
  const guest = { executeJavaScript: pageRun(window), flush: async () => { steps.push("flush"); } };
  const match = (id, page) => { assert.equal(id, 42); assert.equal(page, source); return guest; };
  const promise = quitStatus([{ id: 2, active: false, source }, view], match, () => { steps.push("quit"); });
  assert.deepEqual(steps, ["revoke"]);
  resolveRevoke();
  assert.equal(await promise, "signed-out");
  assert.deepEqual(steps, ["revoke", "clear", "flush", "quit"]);
});

test("failed logout, legacy pages, and ambiguous home selection never quit or clear browser state", async () => {
  const window = {};
  const { installDesktopLogout } = load(webCode, { window });
  const dont = () => assert.fail("should not be called");
  const guest = { executeJavaScript: pageRun(window), flush: dont };
  assert.equal(await quitStatus([view], () => guest, dont), "unsupported");
  installDesktopLogout(() => true, async () => { throw Error("offline"); }, dont);
  assert.equal(await quitStatus([view], () => guest, dont), "failed");
  assert.equal(await quitStatus([{ ...view, active: false }, { ...view, id: 43, active: false }], dont, dont), "ambiguous");
});

test("already signed-out pages safely close without another request", async () => {
  const window = {};
  const { installDesktopLogout } = load(webCode, { window });
  const dont = () => assert.fail("should not request or clear when no session");
  installDesktopLogout(() => false, dont, dont);
  let quit = false;
  assert.equal(await quitStatus([view], () => ({ executeJavaScript: pageRun(window), flush: async () => {} }),
    () => { quit = true; }), "signed-out");
  assert.equal(quit, true);
});
