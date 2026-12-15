import { useState } from "react";
import { useDispatch } from "react-redux";
import clsx from "clsx";
import { switchServer, updateAddModalVisible } from "@/app/slices/data";
import { useAppSelector } from "@/app/store";
import IconAdd from "@/assets/icons/add.svg?react";
import IconRefresh from "@/assets/icons/refresh.svg?react";
import IconDebug from "@/assets/icons/debug.svg?react";
import ServerTip from "./server-tip";
import AddServerModal from "./modal-add-server";
import RemoveServerModal from "./modal-remove-server";
import { WebviewTag } from "electron";
import TitleBar from "./titlebar";
import WebviewList from "./webviews";
import ServerList from "./servers";
import OfflineHome from "./offline-home";
import CloudIcon from "@/assets/icon.png";
import { hideAll } from "tippy.js";
const Layout = () => {
  const [removeServer, setRemoveServer] = useState<undefined | string>();
  const [reloading, setReloading] = useState(false);
  const { servers, active, addModalVisible } = useAppSelector((store) => store.data);
  const [menuVisibleMap, setMenuVisibleMap] = useState<Record<string, boolean>>({});
  const [reloadVisible, setReloadVisible] = useState(false);

  const dispatch = useDispatch();
  const showContextMenu = (_key: string) => {
    setMenuVisibleMap((prev) => {
      return {
        ...prev,
        [_key]: true
      };
    });
    setReloadVisible(_key == active);
  };
  const hideContextMenu = (_key: string) => {
    setMenuVisibleMap((prev) => {
      return {
        ...prev,
        [_key]: false
      };
    });
    hideAll();
  };
  const handleAddServer = () => {
    dispatch(updateAddModalVisible(true));
  };
  const handleReload = () => {
    const wv = document.querySelector("webview[data-visible='true']") as WebviewTag;
    if (wv) {
      wv.reloadIgnoringCache();
      setReloading(true);
    }
  };
  const handleOpenWebviewDevTools = () => {
    const wv = document.querySelector("webview[data-visible='true']") as WebviewTag;
    if (wv && wv.dataset.src) {
      wv.openDevTools();
    }
  };

  const handleRemove = (url: string) => {
    updateRemoveServer(url);
  };
  const updateRemoveServer = (web_url?: string) => {
    setRemoveServer(web_url);
  };

  const isMac = process.platform == "darwin";
  const contextMenuVisible = Object.values(menuVisibleMap).some((v) => v);
  return (
    <>
      {!isMac && <TitleBar />}
      <section
        className={clsx(
          "flex select-none bg-transparent",
          isMac ? "h-screen" : "h-[calc(100vh_-_48px)]"
        )}
      >
        <aside
          className={clsx(
            "relative",
            "flex h-full w-[66px] flex-col items-center gap-3 bg-neutral-200 dark:bg-gray-900",
            contextMenuVisible ? "" : "app-drag",
            isMac ? "pt-8" : "pt-1"
          )}
        >
          <ServerTip content="Home / 首页">
            <button
              type="button"
              aria-label="首页"
              aria-current={!active ? "page" : undefined}
              onClick={() => dispatch(switchServer(""))}
              className={clsx(
                "app-no-drag flex h-9 w-9 items-center justify-center rounded hover:bg-gray-500/30",
                !active && "bg-white dark:bg-gray-500/50"
              )}
            >
              <img className="h-6 w-6" src={CloudIcon} alt="" />
            </button>
          </ServerTip>
          {/* server list */}
          <ServerList
            activeURL={active}
            menuVisibleMap={menuVisibleMap}
            hideContextMenu={hideContextMenu}
            showContextMenu={showContextMenu}
            reloadVisible={reloadVisible}
            servers={servers}
            handleReload={handleReload}
            handleRemove={handleRemove}
          />
          <ServerTip content={"Add server"}>
            <div
              role="button"
              onClick={handleAddServer}
              className="app-no-drag group flex h-9 w-9 cursor-pointer items-center justify-center rounded hover:bg-gray-500/50"
            >
              <IconAdd className="outline-none group-hover:fill-white" />
            </div>
          </ServerTip>
          <div className="my-1 h-[1px] w-9 bg-gray-300/50"></div>
          <ServerTip content={"Refresh page"}>
            <button
              disabled={reloading || !active}
              onClick={handleReload}
              className="app-no-drag  group flex h-9 w-9 cursor-pointer items-center justify-center rounded hover:bg-gray-500/50"
            >
              <IconRefresh
                className={clsx(
                  "outline-none group-hover:stroke-white",
                  reloading ? "animate-spin opacity-80" : ""
                )}
              />
            </button>
          </ServerTip>
          <button
            title="Open DevTools"
            onClick={handleOpenWebviewDevTools}
            className="app-no-drag group absolute bottom-4 left-4 flex h-9 w-9 cursor-pointer items-center justify-center rounded  hover:bg-gray-500/50"
          >
            <IconDebug className="invisible outline-none group-hover:visible group-hover:stroke-white" />
          </button>
        </aside>
        <main className="relative flex h-full flex-1 items-center justify-center">
          {!active && <OfflineHome />}
          {/* Keep configured private servers mounted for existing unread notifications. */}
          <WebviewList
            setReloading={setReloading}
            handleReload={handleReload}
            servers={servers}
            activeURL={active}
          />
        </main>

        {contextMenuVisible ? (
          <div className="menu-mask fixed left-0 top-0 z-10 h-full w-full"></div>
        ) : isMac ? (
          <div className="app-drag fixed left-0 top-0 z-50 h-6 w-full"></div>
        ) : null}
      </section>
      {!!removeServer && (
        <RemoveServerModal
          webUrl={removeServer}
          handleCancel={updateRemoveServer.bind(null, undefined)}
        />
      )}
      {addModalVisible ? <AddServerModal /> : null}
    </>
  );
};

export default Layout;
