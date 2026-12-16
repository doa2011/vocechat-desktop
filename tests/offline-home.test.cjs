const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

function load(filename, replacements = {}) {
  const source = readFileSync(filename, "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX }
  });
  const result = { exports: {} };
  new Function("module", "exports", "require", outputText)(
    result, result.exports, (id) => Object.hasOwn(replacements, id) ? replacements[id] : require(id)
  );
  return result.exports;
}

test("old built-in endpoints are hidden without hiding independently hosted servers", () => {
  const c = load("src/app/config.ts");
  for (const address of ["https://dev.voce.chat", "https://PRIVOCE.voce.chat./", "http://privoce.voce.chat:8080/"]) {
    assert.equal(c.isBundledPublicEndpoint(address), true);
  }
  for (const address of [undefined, "", "http://localhost:3009", "https://chat.example.org", "https://dev.voce.chat.example.org"]) {
    assert.equal(c.isBundledPublicEndpoint(address), false);
  }
  const data = [
    { name: "Privoce", web_url: "https://privoce.voce.chat/", api_url: "https://dev.voce.chat" },
    { name: "Privoce", web_url: "https://chat.example.org" }
  ];
  const profilePaths = [];
  const electron = { app: {
    getPath: () => "/profile",
    setName: (name) => assert.equal(name, "云笺"),
    setPath: (key, value) => profilePaths.push([key, value])
  } };
  const fsWith = (value) => ({
    readFileSync: () => JSON.stringify(value),
    mkdirSync: (dir) => assert.equal(dir, path.join("/profile", "VoceChat"))
  });
  const store = load("electron/main/user-data.ts", {
    electron, "../../src/app/config": c, fs: fsWith(data)
  });
  assert.deepEqual(store.readUserData(), [data[1]]);
  if (process.platform === "win32") {
    assert.deepEqual(profilePaths, ["userData", "sessionData"].map((key) => [key, path.join("/profile", "VoceChat")]));
  }
  const fresh = load("electron/main/user-data.ts", { electron, "../../src/app/config": c, fs: fsWith([]) });
  assert.deepEqual(fresh.readUserData(), []);
});

test("startup shows the local home while self-hosted servers stay listed", () => {
  const app = load("src/app/slices/data.ts");
  const server = { name: "Private", web_url: "https://chat.example.org" };
  let state = app.default(undefined, app.initializeServers([server]));
  assert.deepEqual(state.servers, [server]);
  assert.equal(state.active, "");
  state = app.default(state, app.switchServer(server.web_url));
  assert.equal(state.active, server.web_url);
  state = app.default(state, app.switchServer(""));
  assert.equal(state.active, "");
});

test("home renders an original chat welcome with no credentials, fake data, or navigation", () => {
  const View = load("src/components/offline-home.tsx", { "@/assets/icon.png": "/icon.png" }).default;
  const html = renderToStaticMarkup(React.createElement(View));
  assert.match(html, /连接自己的聊天服务器，收发消息。/);
  assert.match(html, /欢迎使用云笺/);
  assert.match(html, /src="\/icon\.png"/);
  assert.doesNotMatch(html, /<(form|input|button|iframe|webview|a)\b|https?:\/\/|演示数据|设备\s*ID|远程桌面|RustDesk|OneDrive/i);
});
