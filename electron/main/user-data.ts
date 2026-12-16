// https://www.reddit.com/r/electronjs/comments/10dh3lz/what_is_the_proper_way_to_permanently_store_data/
import fs from "fs";
import path from "path";
import { app } from "electron";
import { isBundledPublicEndpoint } from "../../src/app/config";
import type { VocechatServer } from "@/types/common";

// Keep existing profiles at their original path when using a new display name.
if (process.platform === "win32") {
  const profilePath = path.join(app.getPath("appData"), "VoceChat");
  fs.mkdirSync(profilePath, { recursive: true });
  app.setName("RustDesk (VoceChat)");
  app.setPath("userData", profilePath);
  app.setPath("sessionData", profilePath);
}
const date = new Date();
const d = date.getDate();
const m = date.getMonth() + 1;
export const USER_DATA_PATH = path.join(app.getPath("userData"), "server_list.json");
export const USER_LOG_PATH = path.join(app.getPath("userData"), "log/");
export const USER_ERROR_LOG_FILE = path.join(USER_LOG_PATH, `error-${m}-${d}.log`);
export const USER_LOG_FILE = path.join(USER_LOG_PATH, `combined-${m}-${d}.log`);

export function readUserData(): VocechatServer[] {
  try {
    const data: unknown = JSON.parse(fs.readFileSync(USER_DATA_PATH, "utf-8"));
    if (!Array.isArray(data)) return [];
    return (data as VocechatServer[]).filter(
      (server) =>
        server &&
        !isBundledPublicEndpoint(server.web_url) &&
        !isBundledPublicEndpoint(server.api_url)
    );
  } catch (error) {
    console.log("Error retrieving user data", error);
    return [];
  }
}

export function writeUserData(data: object) {
  fs.writeFileSync(USER_DATA_PATH, JSON.stringify(data));
}
