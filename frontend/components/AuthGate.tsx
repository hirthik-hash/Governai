"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

import { AppShell } from "@/components/AppShell";
import { LiveProvider } from "@/components/LiveProvider";
import { SignInScreen } from "@/components/SignInScreen";
import { ApiError, getCurrentUser } from "@/lib/api";
import { AuthContext } from "@/lib/auth-context";
import { clearToken } from "@/lib/session";
import type { CurrentUser } from "@/lib/types";
import { useToken } from "@/lib/useToken";

// The profile is stored with the token it was fetched for, so a stale profile
// is never shown after the token changes.
interface Profile {
  token: string;
  user: CurrentUser | null;
  message: string | null;
}

function subscribeNothing(): () => void {
  return () => {
    // Nothing to subscribe to: "mounted" never changes after hydration.
  };
}

/** False while the server renders and during hydration, true afterwards. */
function useMounted(): boolean {
  return useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
}

function FullPageMessage({ children }: { children: ReactNode }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-sm text-zinc-600 dark:text-zinc-400">
      {children}
    </main>
  );
}

/** Shows the sign-in screen when signed out, otherwise the app inside its shell. */
export function AuthGate({ children }: { children: ReactNode }) {
  const mounted = useMounted();
  const token = useToken();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    getCurrentUser(token)
      .then((user) => {
        if (!cancelled) setProfile({ token, user, message: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // 401: the API client already cleared the token, so the gate falls back to sign-in.
        if (err instanceof ApiError && err.status === 401) return;
        setProfile({
          token,
          user: null,
          message: err instanceof ApiError ? err.message : "Could not load your profile.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [token, attempt]);

  if (!mounted) return <FullPageMessage>Loading...</FullPageMessage>;
  if (token === null) return <SignInScreen />;

  const current = profile !== null && profile.token === token ? profile : null;
  if (current === null) return <FullPageMessage>Loading your profile...</FullPageMessage>;

  if (current.user === null) {
    return (
      <FullPageMessage>
        <p role="alert" className="text-red-600 dark:text-red-400">
          {current.message ?? "Could not load your profile."}
        </p>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => {
              setProfile(null);
              setAttempt((n) => n + 1);
            }}
            className="rounded bg-zinc-900 px-4 py-2 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={clearToken}
            className="rounded border border-zinc-300 px-4 py-2 text-sm font-medium dark:border-zinc-700"
          >
            Sign out
          </button>
        </div>
      </FullPageMessage>
    );
  }

  return (
    <AuthContext.Provider value={{ token, user: current.user, signOut: clearToken }}>
      <LiveProvider token={token}>
        <AppShell>{children}</AppShell>
      </LiveProvider>
    </AuthContext.Provider>
  );
}