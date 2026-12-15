import { readFileSync, writeFileSync } from "node:fs";

export function notificationPreferences(path: string) {
  let showToasts = true;
  try {
    const stored = JSON.parse(readFileSync(path, "utf8")) as { showToasts?: unknown } | null;
    if (typeof stored?.showToasts === "boolean") showToasts = stored.showToasts;
  } catch {
    // A new installation or an unreadable preference retains the previous default.
  }
  return {
    get showToasts() {
      return showToasts;
    },
    setShowToasts(value: boolean) {
      showToasts = value;
      try {
        writeFileSync(path, JSON.stringify({ showToasts: value }) + "\n", "utf8");
      } catch (error) {
        // Apply the change now even if the profile cannot persist it.
        console.error("Could not save notification preferences", error);
      }
    }
  };
}
