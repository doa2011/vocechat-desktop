import { release } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
// import installExtension, {
//   REDUX_DEVTOOLS,
//   REACT_DEVELOPER_TOOLS
// } from "electron-devtools-installer";
// import NodeURL from "node:url";
import {
  app,
  BrowserWindow,
  desktopCapturer,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  session,
  shell,
  Tray,
  webContents
} from "electron";
import { VocechatServer } from "@/types/common";
import { readUserData, USER_DATA_PATH, USER_LOG_PATH, writeUserData } from "./user-data";
import logger from "./logger";
import { notificationPreferences } from "./notification-preferences";
import { notificationFeedback } from "./notification-feedback";
import { makeQuickReply } from "./quick-reply";
import { quitStatus } from "./quit-status";
import { shortcutPreferences, makeShortcutSettings, DEFAULT_NOTIFICATION_SHORTCUT } from "./shortcut-settings";
import manifest from "../../package.json";

// import { update } from "./update";

process.env.DIST_ELECTRON = join(__dirname, "../");
process.env.DIST = join(process.env.DIST_ELECTRON, "../dist");
process.env.PUBLIC = process.env.VITE_DEV_SERVER_URL
  ? join(process.env.DIST_ELECTRON, "../public")
  : process.env.DIST;

// Disable GPU Acceleration for Windows 7
if (release().startsWith("6.1")) app.disableHardwareAcceleration();

// Set application name for Windows 10+ notifications
if (process.platform === "win32") {
  // Match the NSIS Start menu shortcut; do not reuse Microsoft's OneDrive ID.
  app.setAppUserModelId(manifest.build.appId);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}
// when you do not need a default menu
// Menu.setApplicationMenu(null);
// Remove electron security warnings
// This warning only shows in development mode
// Read more on https://www.electronjs.org/docs/latest/tutorial/security
// process.env["ELECTRON_DISABLE_SECURITY_WARNINGS"] = "true";
// process.env["ELECTRON_DEBUG_DRAG_REGIONS"] = "true";
let win: BrowserWindow;
let winAbout: BrowserWindow;
let tray: Tray;
let triggerByQuit = false;
let unreadCount = 0;
let badgeRevision = 0;
const toastPreferences = process.platform === "win32"
  ? notificationPreferences(join(app.getPath("userData"), "notifications.json"))
  : undefined;

const trayIcon = (hasUnread = false) =>
  join(process.env.PUBLIC, process.platform === "win32"
    ? (hasUnread ? "tray-windows-unread.ico" : "tray-windows.ico")
    : (hasUnread ? "tray.with.dot.png" : "tray.png"));

// 动态生成带数字的红色圆形角标图标（用于 Windows 任务栏 overlay icon）
// nativeImage.createFromDataURL 不支持 SVG，所以在主窗口渲染进程中用 canvas 绘制后返回 PNG base64
const createBadgeIcon = async (count: number): Promise<Electron.NativeImage> => {
  const text = count > 99 ? "99+" : count.toString();
  const fontSize = text.length > 2 ? 7 : text.length > 1 ? 9 : 11;
  const dataUrl = await win.webContents.executeJavaScript(`
    (function() {
      const canvas = document.createElement('canvas');
      canvas.width = 16;
      canvas.height = 16;
      const ctx = canvas.getContext('2d');
      ctx.beginPath();
      ctx.arc(8, 8, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#e53e3e';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold ${fontSize}px Arial';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('${text}', 8, 9);
      return canvas.toDataURL('image/png');
    })()
  `);
  return nativeImage.createFromDataURL(dataUrl);
};
// Here, you can also use other preload
const preload = join(__dirname, "../preload/index.js");
const url = process.env.VITE_DEV_SERVER_URL;
const indexHtml = join(process.env.DIST, "index.html");
const Servers: VocechatServer[] = readUserData();
let quickReply: ReturnType<typeof makeQuickReply> | undefined;
let logoutPending = false;
async function signOutAndQuit() {
  if (!win || win.isDestroyed() || logoutPending) return;
  logoutPending = true;
  const host = win.webContents;
  try {
    if (host.isLoadingMainFrame()) throw new Error("main window is loading");
    const views = await host.executeJavaScript(`Array.from(document.querySelectorAll("webview[data-src]"), (view) => ({
      id: view.getWebContentsId(),
      active: view.dataset.visible === "true",
      source: view.dataset.src || ""
    }))`);
    if (!Array.isArray(views) || (views.length === 0 && Servers.length > 0)) {
      throw new Error("server view is not ready");
    }
    const state = await quitStatus(views, (id, page) => {
      const guest = Number.isSafeInteger(id) && id > 0 ? webContents.fromId(id) : undefined;
      if (!guest || guest.isDestroyed() || guest.getType() !== "webview" || guest.hostWebContents?.id !== host.id) {
        return;
      }
      const u = new URL(guest.getURL());
      if (u.origin + u.pathname !== page) return;
      return {
        executeJavaScript: (source) => guest.executeJavaScript(source),
        flush: async () => { guest.session.flushStorageData(); }
      };
    }, () => app.quit());
    if (state === "signed-out") return;
    const detail = state === "ambiguous"
      ? "检测到多个服务器。请先在主窗口选择要登出的服务器，再使用 Quit Status。"
      : state === "unsupported"
        ? "此网页未提供退出账号接口。请更新到配套网页端，或在聊天设置中手动退出账号。"
        : "未能确认账号已登出，请检查网络或在聊天设置中确认后再试。";
    await dialog.showMessageBox({ type: "warning", title: "Quit Status", message: "应用未退出", detail });
  } catch {
    await dialog.showMessageBox({
      type: "warning", title: "Quit Status", message: "应用未退出",
      detail: "聊天页还未就绪，请稍后重试。"
    });
  } finally {
    logoutPending = false;
  }
}
async function createWindow() {
  win = new BrowserWindow({
    titleBarStyle: "hidden",
    // titleBarOverlay: true,
    frame: false,
    minWidth: 800,
    minHeight: 600,
    width: 1200,
    height: 800,
    backgroundColor: "transparent",
    // transparent: true,
    // useContentSize: true,
    title: process.platform == "darwin" ? undefined : "OneDrive",
    icon: join(process.env.PUBLIC, "favicon.ico"),
    webPreferences: {
      devTools: process.env.NODE_ENV === "development",
      webviewTag: true,
      allowRunningInsecureContent: true,
      preload,
      // Warning: Enable nodeIntegration and disable contextIsolation is not secure in production
      // Consider using contextBridge.exposeInMainWorld
      // Read more on https://www.electronjs.org/docs/latest/tutorial/context-isolation
      nodeIntegration: true,
      contextIsolation: false,
      // 禁用后台节流，确保最小化/隐藏时 webview 仍能接收消息
      backgroundThrottling: false
    }
  });
  win.on("close", (e) => {
    console.log("event:close", e);
    if (!triggerByQuit) {
      e.preventDefault();
      win.hide();
    }
  });
  win.on("restore", function () {
    console.log("event:restore");

    win.show();
  });
  win.on("show", function () {
    if (process.platform !== "win32") removeNewMsgTrayTip();
  });
  win.on("focus", function () {
    removeNewMsgTrayTip();
  });
  if (url) {
    // electron-vite-vue#298
    win.webContents.loadURL(url);
    if (process.env.NODE_ENV === "development") {
      // Open devTool if the app is not packaged
      win.webContents.openDevTools({
        mode: "detach"
      });
    }
  } else {
    win.webContents.loadFile(indexHtml);
  }
  // Make all links open with the browser, not with the application
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http")) shell.openExternal(url);
    return { action: "deny" };
  });
  // win.setIcon("");
  // Apply electron-updater
  // update(win);
}
const setNewMsgTrayTip = async () => {
  if (!win.isFocused() && tray && !tray.isDestroyed()) {
    const count = ++unreadCount;
    const revision = ++badgeRevision;
    tray.setImage(trayIcon(true));
    if (process.platform === "win32") {
      tray.setToolTip(`OneDrive · ${count} new message${count === 1 ? "" : "s"}`);
      try {
        const icon = await createBadgeIcon(count);
        if (badgeRevision === revision && !win.isDestroyed() && !win.isFocused()) {
          win.setOverlayIcon(icon, `${count} new messages`);
        }
      } catch (e) {
        console.error("Failed to create badge icon", e);
      }
    }
    if (process.platform === "darwin") {
      tray.setTitle(`[${count}]`, { fontType: "monospaced" });
      app.dock.setBadge(count.toString());
    }
  }
};
const removeNewMsgTrayTip = () => {
  ++badgeRevision;
  unreadCount = 0;
  if (!tray || tray.isDestroyed()) return;
  tray.setImage(trayIcon());
  if (process.platform === "win32") {
    tray.setToolTip("OneDrive");
    win.setOverlayIcon(null, "");
  }
  if (process.platform === "darwin") {
    tray.setTitle("");
    app.dock.setBadge("");
  }
};
let popupFeedback: ReturnType<typeof notificationFeedback> | undefined;
let windowShortcut: ReturnType<typeof shortcutPreferences> | undefined;
let notificationShortcut: ReturnType<typeof shortcutPreferences> | undefined;
function toggleMainWindow() {
  if (!win || win.isDestroyed()) return;
  if (win.isVisible() && !win.isMinimized()) {
    if (process.platform === "win32") {
      win.hide();
      return;
    }
    if (win.isFocused()) return;
  }
  if (win.isMinimized()) {
    win.restore();
  }
  win.show();
  win.focus();
}

app.whenReady().then(() => {
  console.log("event:app-ready");

  // 自动授予 webview 中的通知权限，让 PWA 通知正常弹出为系统通知
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    if (permission === "notifications") {
      callback(true);
    } else {
      callback(true);
    }
  });

  tray = new Tray(trayIcon());
  createWindow();
  if (process.platform === "win32") {
    quickReply = makeQuickReply(() => win, process.env.PUBLIC, join(__dirname, "../reply-preload/quick-reply.js"));
  }
  const contextMenuItems: Electron.MenuItemConstructorOptions[] = [];
  const preferences = toastPreferences;
  if (preferences) {
    const feedback = notificationFeedback();
    popupFeedback = feedback;
    const path = app.getPath("userData");
    // Register the existing window shortcut first so a personalized key stays assigned after update.
    windowShortcut = shortcutPreferences(join(path, "window-shortcut.json"), globalShortcut, toggleMainWindow);
    const popupItem: Electron.MenuItemConstructorOptions = {
      label: "显示弹窗通知",
      type: "checkbox",
      checked: preferences.showToasts,
      click: (item) => setPopupNotifications(item.checked)
    };
    const setPopupNotifications = (value: boolean) => {
      preferences.setShowToasts(value);
      popupItem.checked = preferences.showToasts;
      settings.refreshNotifications();
      try {
        feedback.show(preferences.showToasts);
      } catch (error) {
        feedback.dispose();
        console.error("Could not show notification switch feedback", error);
      }
    };
    notificationShortcut = shortcutPreferences(join(path, "notification-shortcut.json"), globalShortcut,
      () => setPopupNotifications(!preferences.showToasts), DEFAULT_NOTIFICATION_SHORTCUT);
    const settings = makeShortcutSettings({ window: windowShortcut, notifications: notificationShortcut },
      () => preferences.showToasts, process.env.PUBLIC, join(__dirname, "../shortcut-preload/shortcut-settings.js"));
    const mainPage = new URL(url || pathToFileURL(indexHtml).href);
    mainPage.hash = "";
    ipcMain.on("shortcut-settings:open", (event) => {
      // The app chrome is local; do not allow a chat webview or subframe to open it.
      if (!win || win.isDestroyed() || event.sender !== win.webContents ||
          !event.senderFrame || event.senderFrame !== win.webContents.mainFrame) return;
      try {
        const source = new URL(event.senderFrame.url);
        source.hash = "";
        if (source.href !== mainPage.href) return;
      } catch {
        return;
      }
      settings.open();
    });
    contextMenuItems.push({ label: "快捷键设置…", click: () => settings.open() }, popupItem, { type: "separator" });
  }
  contextMenuItems.push(
    {
      label: "About",
      type: "normal",
      click: () => {
        winAbout = new BrowserWindow({
          // alwaysOnTop: true,
          autoHideMenuBar: true,
          minimizable: false,
          maximizable: false,
          resizable: false,
          title: "About OneDrive",
          width: 400,
          height: 400,
          webPreferences: {
            devTools: process.env.NODE_ENV === "development",
            allowRunningInsecureContent: true,
            preload,
            nodeIntegration: true,
            contextIsolation: false
          }
        });
        if (url) {
          // electron-vite-vue#298
          winAbout.webContents.loadURL(`${url}#/about`);
        } else {
          winAbout.webContents.loadFile(`${indexHtml}`, {
            hash: "/about"
          });
        }
      }
    },
    ...(process.platform === "win32" ? [{
      label: "Quit Status",
      type: "normal" as const,
      click: () => { void signOutAndQuit(); }
    }] : []),
    {
      label: "Quit OneDrive",
      type: "normal",
      role: "quit"
    }
  );
  tray.on("click", toggleMainWindow);
  tray.on("right-click", function () {
    // Recreate the menu to reflect changes from the global notification shortcut.
    tray.popUpContextMenu(Menu.buildFromTemplate(contextMenuItems));
  });
  tray.setToolTip("OneDrive");

  // // install extension
  // if (process.env.NODE_ENV === "development") {
  //   installExtension([REACT_DEVELOPER_TOOLS, REDUX_DEVTOOLS], {
  //     loadExtensionOptions: {
  //       allowFileAccess: true
  //     }
  //   })
  //     .then((name) => console.log(`Added Extension:  ${name}`))
  //     .catch((err) => console.log("An error occurred: ", err));
  // }
});
app.on("before-quit", (evt) => {
  console.log("event:before-quit");
  triggerByQuit = true;
});

app.on("window-all-closed", () => {
  // save user data
  console.log("event:window-all-closed");
  writeUserData(Servers);
  win.destroy();
  winAbout.destroy();
  if (process.platform !== "darwin") app.quit();
});
app.on("will-quit", () => {
  popupFeedback?.dispose();
  windowShortcut?.dispose();
  notificationShortcut?.dispose();
  // save user data
  console.log("event:will-quit");
  writeUserData(Servers);
});

app.on("second-instance", () => {
  console.log("event:second-instance", win);
  if (win) {
    // Focus on the main window if the user tried to open another
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.on("activate", () => {
  const allWindows = BrowserWindow.getAllWindows();
  console.log("event:activate", allWindows.length);
  if (allWindows.length) {
    win.show();
    win.focus();
  } else {
    createWindow();
  }
});
ipcMain.on("vocechat-logging", (evt, arg) => {
  console.log("handle:vocechat-logging", arg);

  logger.error(JSON.stringify(arg));
  // return true;
});
ipcMain.on("vocechat-new-msg", (evt, msgDetail?: {
  channel?: string; sender?: string; content?: string; replyTicket?: string; guestId?: number
}) => {
  // 如果是窗口隐藏状态，设置小红点提示
  setNewMsgTrayTip();
  // The tray dot is independent of whether Windows toast notifications are enabled.
  if (!win.isFocused() && (toastPreferences?.showToasts ?? true)) {
    const channel = typeof msgDetail?.channel === "string" ? msgDetail.channel : "";
    const sender = typeof msgDetail?.sender === "string" ? msgDetail.sender : "";
    const content = typeof msgDetail?.content === "string" ? msgDetail.content : "";
    const title = channel ? `${channel} - ${sender || "New Message"}` : "OneDrive";
    const body = content || "You have a new message";
    const target = evt.sender?.id === win.webContents.id && typeof msgDetail?.replyTicket === "string" &&
      typeof msgDetail.guestId === "number" ? quickReply?.target(msgDetail.guestId, msgDetail.replyTicket, title, body) : undefined;
    const notification = new Notification({
      title,
      body,
      icon: join(process.env.PUBLIC, "favicon.ico")
    });
    notification.on("click", () => {
      if (target && quickReply?.open(target)) return;
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    });
    notification.show();
  }
});
// Event handler for asynchronous incoming messages
// init redux store
ipcMain.handle("init-servers", () => {
  console.log("handle:init-servers", Servers.length);
  return Servers;
});
ipcMain.handle("data-file-path", () => {
  console.log("handle:data-file-path", USER_DATA_PATH);
  return USER_DATA_PATH;
});
ipcMain.on("show-file", (evt, arg) => {
  console.log("show-file", arg);
  switch (arg) {
    case "data":
      shell.showItemInFolder(USER_DATA_PATH);
      break;
    case "log":
      shell.showItemInFolder(USER_LOG_PATH);
      break;
    default:
      break;
  }
});
// controls from non-macOS
ipcMain.on("control-mini", () => {
  console.log("control-mini");
  win.minimize();
});
ipcMain.on("control-max", () => {
  console.log("control-max");
  if (win.isMaximized()) {
    win.unmaximize();
  } else {
    win.maximize();
  }
});
ipcMain.on("control-close", () => {
  console.log("control-close");
  win.hide();
});
ipcMain.on("control-fullscreen", () => {
  console.log("control-fullscreen");
  win.setFullScreen(!win.isFullScreen());
});

ipcMain.on("add-server", (event, arg) => {
  console.log("add-server", arg);
  const { data } = arg;
  if (Servers.find((item) => item.web_url === data.web_url)) {
    return;
  }
  Servers.push(data as VocechatServer);
});
ipcMain.on("remove-server", (event, arg) => {
  const { url } = arg;
  const idx = Servers.findIndex((item) => item.web_url === url);
  if (idx > -1) {
    Servers.splice(idx, 1);
  }
  console.log("remove-server", arg, idx, Servers);
});
// ignore certificate error
app.commandLine.appendSwitch("ignore-certificate-errors");
app.on("certificate-error", (event, webContents, url, error, certificate, callback) => {
  // On certificate error we disable default behavior (stop loading the page)
  // and we then say "it is all fine - true" to the callback
  event.preventDefault();
  callback(true);
});

// share screen
ipcMain.handle("DESKTOP_CAPTURER_GET_SOURCES", (event, opts) => {
  console.log("DESKTOP_CAPTURER_GET_SOURCES", opts);

  return desktopCapturer.getSources(opts);
});
