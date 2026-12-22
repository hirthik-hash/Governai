"use client";

import Link from "next/link";

import { BackendStatus } from "@/components/BackendStatus";
import { ChangePasswordCard } from "@/components/ChangePasswordCard";
import { useAuth } from "@/lib/auth-context";
import { API_BASE_URL } from "@/lib/config";
import { formatTimeLeft, tokenExpiry } from "@/lib/session-info";
import { setThemeChoice, useThemeChoice, type ThemeChoice } from "@/lib/theme";
import { BUTTON_SECONDARY, CARD } from "@/lib/ui";
import { useNow } from "@/lib/useNow";

const THEMES: { id: ThemeChoice; label: string; hint: string }[] = [
  { id: "system", label: "System", hint: "Follow this device's light or dark setting" },
  { id: "light", label: "Light", hint: "Always use the light theme" },
  { id: "dark", label: "Dark", hint: "Always use the dark theme" },
];

export default function SettingsPage() {
  const { token, user, signOut } = useAuth();
  const isAdmin = user.api_role === "admin";
  const theme = useThemeChoice();
  const now = useNow();
  const expires = tokenExpiry(token);

  return (
    <div className="max-w-2xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">Your profile, appearance and session.</p>
      </header>

      <section className={CARD}>
        <h2 className="text-sm font-medium">Your profile</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-zinc-500">User ID</dt>
          <dd>{user.user_id}</dd>
          <dt className="text-zinc-500">Name</dt>
          <dd>{user.name}</dd>
          <dt className="text-zinc-500">Department</dt>
          <dd>{user.department}</dd>
          <dt className="text-zinc-500">Job title</dt>
          <dd>{user.role}</dd>
          <dt className="text-zinc-500">Clearance</dt>
          <dd>{user.clearance_level}</dd>
          <dt className="text-zinc-500">API role</dt>
          <dd>{user.api_role}</dd>
        </dl>
      </section>

      <ChangePasswordCard />
      <fieldset className={CARD}>
        <legend className="text-sm font-medium">Appearance</legend>
        {THEMES.map((option) => (
          <label key={option.id} className="flex items-start gap-3 text-sm">
            <input
              type="radio"
              name="theme"
              value={option.id}
              checked={theme === option.id}
              onChange={() => setThemeChoice(option.id)}
              className="mt-1"
            />
            <span>
              <span className="font-medium">{option.label}</span>
              <span className="block text-xs text-zinc-500">{option.hint}</span>
            </span>
          </label>
        ))}
        <p className="text-xs text-zinc-500">Your choice is remembered in this browser.</p>
      </fieldset>

      <section className={CARD}>
        <h2 className="text-sm font-medium">Session</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-zinc-500">Signed in as</dt>
          <dd>{user.name}</dd>
          <dt className="text-zinc-500">Session ends</dt>
          <dd>{expires ? expires.toLocaleString() : "unknown"}</dd>
          <dt className="text-zinc-500">Time left</dt>
          <dd>{expires && now > 0 ? formatTimeLeft(expires.getTime() - now) : "-"}</dd>
        </dl>
        <p className="text-xs text-zinc-500">
          The login is kept for this browser tab only. Closing the tab, or signing out, ends it.
        </p>
        <button type="button" onClick={signOut} className={BUTTON_SECONDARY}>
          Sign out
        </button>
      </section>

      <section className={CARD}>
        <h2 className="text-sm font-medium">Connection</h2>
        <BackendStatus />
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-zinc-500">Backend address</dt>
          <dd className="break-all">{API_BASE_URL}</dd>
        </dl>
        {isAdmin && (
          <p className="text-sm">
            Operational views:{" "}
            <Link href="/system" className="underline">
              System health
            </Link>
            {", "}
            <Link href="/agents" className="underline">
              Agent monitoring
            </Link>
            .
          </p>
        )}
      </section>
    </div>
  );
}