const STORAGE_KEY = "relay_created_call_links";

function readMap(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string") clean[k] = v;
    }
    return clean;
  } catch {
    return {};
  }
}

export function rememberCreatedCallLink(linkId: number, sharePath: string): void {
  if (typeof window === "undefined") return;
  try {
    const map = readMap();
    map[String(linkId)] = sharePath;
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function getRememberedSharePath(linkId: number): string | null {
  const map = readMap();
  return map[String(linkId)] ?? null;
}

export function forgetCreatedCallLink(linkId: number): void {
  if (typeof window === "undefined") return;
  try {
    const map = readMap();
    delete map[String(linkId)];
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}
