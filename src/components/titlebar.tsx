// import React from "react";
import IconLogo from "@/assets/icon.png";
import IconClose from "@/assets/icons/ctl.close.svg?react";
import IconMini from "@/assets/icons/ctl.mini.svg?react";
import IconMax from "@/assets/icons/ctl.max.svg?react";
import { ipcRenderer } from "electron";
// type Props = {}

const TitleBar = () => {
  const handleControl = (cmd: "mini" | "max" | "close" | "fullscreen") => {
    switch (cmd) {
      case "mini":
        ipcRenderer.send("control-mini");
        break;
      case "max":
        ipcRenderer.send("control-max");
        break;
      case "fullscreen":
        ipcRenderer.send("control-fullscreen");
        break;
      case "close":
        ipcRenderer.send("control-close");
        break;

      default:
        break;
    }
  };
  const btnClass = "outline-none rounded-sm p-3 hover:bg-gray-200 dark:hover:bg-gray-800";
  return (
    <header
      onDoubleClick={handleControl.bind(null, "max")}
      className="app-drag relative flex h-12 w-full items-center justify-center gap-2 border-b border-black/5 bg-gray-300 dark:bg-gray-700"
    >
      {process.platform === "win32" && (
        <button
          type="button"
          className="app-no-drag absolute left-3.5 top-1/2 -translate-y-1/2 rounded border border-black/10 px-2.5 py-1 text-sm text-gray-800 hover:bg-gray-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:border-white/20 dark:text-gray-100 dark:hover:bg-gray-800"
          title="设置主窗口和弹窗通知的全局快捷键"
          onClick={() => ipcRenderer.send("shortcut-settings:open")}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          快捷键设置
        </button>
      )}
      <img className="h-5 w-5 object-contain" src={IconLogo} />
      <span className="text-sm text-gray-800 dark:text-gray-200">RustDesk (VoceChat)</span>
      <div className="app-no-drag absolute right-3.5 top-1/2 flex -translate-y-1/2 items-center">
        <button onClick={handleControl.bind(null, "mini")} className={btnClass}>
          <IconMini className="dark:fill-gray-100" />
        </button>
        <button onClick={handleControl.bind(null, "fullscreen")} className={btnClass}>
          <IconMax className="dark:fill-gray-100" />
        </button>
        <button onClick={handleControl.bind(null, "close")} className={btnClass}>
          <IconClose className="dark:fill-gray-100" />
        </button>
      </div>
    </header>
  );
};

export default TitleBar;
