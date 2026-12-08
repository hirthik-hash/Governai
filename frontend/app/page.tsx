"use client";

import { useAuth } from "@/lib/auth-context";

export default function OverviewPage() {
  const { user } = useAuth();

  return (
    <div className="max-w-2xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">Signed in as {user.name}.</p>
      </header>

      <section className="space-y-4 rounded-lg border border-zinc-200 p-6 dark:border-zinc-800">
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
    </div>
  );
}