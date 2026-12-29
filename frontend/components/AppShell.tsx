"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { BackendStatus } from "@/components/BackendStatus";
import { LiveIndicator } from "@/components/LiveIndicator";
import { useAuth } from "@/lib/auth-context";
import { NAV_ITEMS } from "@/lib/nav";

function matches(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user, signOut } = useAuth();
  const pathname = usePathname();
  const isAdmin = user.api_role === "admin";

  const items = NAV_ITEMS.filter((item) => !item.adminOnly || isAdmin);
  // Highlight only the most specific match, so /policy/library does not also light up /policy.
  const current = items
    .filter((item) => item.ready && matches(pathname, item.href))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  const linkBase = "whitespace-nowrap rounded px-3 py-3 text-sm md:py-2";

  return (
    <div className="flex min-h-screen flex-1 flex-col md:flex-row">
      <aside className="flex shrink-0 flex-col gap-4 border-b border-zinc-200 p-4 md:w-60 md:border-b-0 md:border-r dark:border-zinc-800">
        <div>
          <p className="text-lg font-semibold tracking-tight">GovernAI</p>
          <p className="text-xs text-zinc-500">The AI advises; the FSM decides.</p>
        </div>

        <nav aria-label="Main" className="flex flex-row gap-1 overflow-x-auto md:flex-col">
          {items.map((item) =>
            item.ready ? (
              <Link
                key={item.href}
                href={item.href}
                aria-current={item.href === current ? "page" : undefined}
                className={`${linkBase} ${
                  item.href === current
                    ? "bg-zinc-100 font-medium dark:bg-zinc-800"
                    : "hover:bg-zinc-100 dark:hover:bg-zinc-900"
                }`}
              >
                {item.label}
              </Link>
            ) : (
              <span
                key={item.href}
                aria-disabled="true"
                className={`${linkBase} flex items-center justify-between gap-2 text-zinc-400 dark:text-zinc-600`}
              >
                {item.label}
                <span className="text-xs">soon</span>
              </span>
            ),
          )}
        </nav>

        <div className="space-y-3 md:mt-auto">
          <BackendStatus compact />
          <LiveIndicator />
          <div className="text-sm">
            <p className="font-medium">{user.name}</p>
            <p className="text-xs text-zinc-500">
              {user.department} - {user.api_role}
            </p>
          </div>
          <button
            type="button"
            onClick={signOut}
            className="rounded border border-zinc-300 px-3 py-3 text-sm font-medium md:py-1.5 dark:border-zinc-700"
          >
            Sign out
          </button>
        </div>
      </aside>

      <main className="flex-1 p-6 md:p-10">{children}</main>
    </div>
  );
}