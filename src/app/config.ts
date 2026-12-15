export const LOCAL_DATA_KEY = "VC_DESKTOP_DATA";

// Recognize the old bundled endpoint even in saved profiles with a trailing slash.
export function isBundledPublicEndpoint(value?: string): boolean {
  if (!value) return false;
  try {
    const name = new URL(value).hostname.toLowerCase().replace(/\.$/, "");
    return name === "dev.voce.chat" || name === "privoce.voce.chat";
  } catch {
    return false;
  }
}
