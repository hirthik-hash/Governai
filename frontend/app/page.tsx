import { ConnectionPanel } from "@/components/ConnectionPanel";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-8 px-6 py-16">
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">GovernAI</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          FSM-governed access decisions. The AI advises; the FSM decides.
        </p>
      </header>
      <ConnectionPanel />
    </main>
  );
}