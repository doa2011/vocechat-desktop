type Status = "signed-out" | "unsupported" | "failed" | "ambiguous";
type Guest = { id: number; active: boolean; source: string };
type Match = { executeJavaScript(source: string): Promise<unknown>; flush(): Promise<void> };

const pageKey = (url: string) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin + u.pathname : "";
  } catch {
    return "";
  }
};

export async function quitStatus(
  views: Guest[],
  match: (id: number, page: string) => Match | undefined,
  quit: () => void
): Promise<Status> {
  if (views.length === 0) {
    quit();
    return "signed-out";
  }
  const active = views.filter((v) => v.active);
  const target = active.length === 1 ? active[0] : views.length === 1 ? views[0] : undefined;
  if (!target) return "ambiguous";
  const page = pageKey(target.source);
  if (!page) return "unsupported";
  const guest = match(target.id, page);
  if (!guest) return "unsupported";
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const args = JSON.stringify(page).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
    const request = guest.executeJavaScript(`((page) => {
      if (location.origin + location.pathname !== page || typeof window.vocechatDesktopLogoutV1 !== "function") {
        return { status: "unsupported" };
      }
      return window.vocechatDesktopLogoutV1();
    })(${args})`);
    const result = await Promise.race([
      request, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), 15000); })
    ]);
    const status = (result as { status?: string } | null)?.status;
    if (status === "unsupported") return "unsupported";
    if (status !== "signed-out") return "failed";
    await guest.flush();
    quit();
    return "signed-out";
  } catch {
    return "failed";
  } finally {
    clearTimeout(timer);
  }
}
