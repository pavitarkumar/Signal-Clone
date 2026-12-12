const POST_LOGIN_REDIRECT_KEY = "relay_post_login_redirect";
const SAFE_CALL_LINK_PATH_RE = /^\/call\/[A-Za-z0-9_-]{8,256}$/;

export function isSafePostLoginPath(path: string | null | undefined): path is string {
  if (!path) return false;
  return SAFE_CALL_LINK_PATH_RE.test(path.trim());
}

export function savePostLoginRedirect(path: string): void {
  if (typeof window === "undefined" || !isSafePostLoginPath(path)) return;
  try {
    window.sessionStorage.setItem(POST_LOGIN_REDIRECT_KEY, path.trim());
  } catch {
    // ignore storage failures
  }
}

export function peekPostLoginRedirect(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(POST_LOGIN_REDIRECT_KEY);
    return isSafePostLoginPath(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function consumePostLoginRedirect(fallback = "/chats"): string {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.sessionStorage.getItem(POST_LOGIN_REDIRECT_KEY);
    window.sessionStorage.removeItem(POST_LOGIN_REDIRECT_KEY);
    if (isSafePostLoginPath(raw)) {
      return raw;
    }
  } catch {
    // ignore storage failures
  }
  return fallback;
}
