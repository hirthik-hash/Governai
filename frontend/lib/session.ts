// Where the login token lives in the browser.
//
// sessionStorage: cleared when the tab closes, but readable by any script on
// the page, so an XSS bug would expose it. An httpOnly cookie would not be
// readable by scripts, at the cost of backend and CSRF work. Everything else
// reads the token only through this module, so swapping the storage later
// changes this file and nothing else.

const TOKEN_KEY = "governai.token";
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

/** For useSyncExternalStore: called with a callback to run whenever the token changes. */
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getToken(): string | null {
  try {
    return window.sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

/** The server has no browser storage, so during server rendering there is never a token. */
export function getServerToken(): string | null {
  return null;
}

/** Returns false if the browser refused to store it (storage blocked or full). */
export function saveToken(token: string): boolean {
  try {
    window.sessionStorage.setItem(TOKEN_KEY, token);
  } catch {
    return false;
  }
  notify();
  return true;
}

export function clearToken(): void {
  try {
    window.sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // Nothing stored, so nothing to clear.
  }
  notify();
}