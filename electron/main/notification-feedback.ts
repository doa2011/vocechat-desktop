import { BrowserWindow, screen } from "electron";

export const NOTIFICATION_FEEDBACK_MS = 1000;

export function notificationFeedback() {
  let current: BrowserWindow | undefined;
  let hide: ReturnType<typeof setTimeout> | undefined;
  const dispose = () => {
    if (hide !== undefined) clearTimeout(hide);
    hide = undefined;
    const previous = current;
    current = undefined;
    if (previous && !previous.isDestroyed()) previous.destroy();
  };
  const show = (enabled: boolean) => {
    dispose();
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const width = Math.min(230, area.width);
    const height = 48;
    const tip = new BrowserWindow({
      x: area.x + Math.floor((area.width - width) / 2),
      y: Math.max(area.y, area.y + area.height - height - 36),
      width, height, show: false, frame: false, transparent: true,
      focusable: false, skipTaskbar: true, alwaysOnTop: true,
      resizable: false, movable: false, hasShadow: false,
      webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true, javascript: false }
    });
    current = tip;
    tip.setIgnoreMouseEvents(true);
    tip.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    tip.webContents.on("will-navigate", (e) => e.preventDefault());
    tip.once("ready-to-show", () => {
      if (current !== tip || tip.isDestroyed()) return;
      tip.showInactive();
      hide = setTimeout(dispose, NOTIFICATION_FEEDBACK_MS);
    });
    const label = enabled ? "消息通知已开启" : "消息通知已关闭";
    const html = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><style>body{margin:0;display:grid;place-items:center;height:100vh;color:white;background:transparent;font:600 15px "Segoe UI","Microsoft YaHei",sans-serif}p{margin:0;border-radius:9px;padding:10px 22px;background:#212630}</style><body><p role="status">' + label + '</p></body></html>';
    void tip.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html)).catch(() => {
      if (current === tip) dispose();
    });
  };
  return { show, dispose };
}
