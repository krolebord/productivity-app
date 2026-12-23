const STORAGE_KEY = "productivity-return-path";
const TTL_MS = 20 * 60 * 1000; // as long as a sign-in code lasts

/**
 * Remembers the page a signed-out visitor asked for, so signing in can lead back to it.
 * In localStorage because the link in the sign-in email opens in a new tab.
 */
export function rememberReturnPath(path: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ path, expiresAt: Date.now() + TTL_MS }));
  } catch {
    // Without storage, signing in leads to the default page.
  }
}

/** The remembered page, once: reading it forgets it. */
export function takeReturnPath(): string | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    localStorage.removeItem(STORAGE_KEY);
    const { path, expiresAt } = JSON.parse(raw) as { path?: unknown; expiresAt?: unknown };
    if (typeof path !== "string" || typeof expiresAt !== "number" || expiresAt < Date.now()) return null;
    return /^\/(?!\/)/.test(path) ? path : null;
  } catch {
    return null;
  }
}
