import { humanize, text } from "@/lib/format";
import type { LooseRecord } from "@/lib/types";

/** Shows every field of a backend record, so nothing is hidden while its exact shape is unknown. */
export function RecordDetails({ record }: { record: LooseRecord }) {
  const entries = Object.entries(record);
  if (entries.length === 0) return <p className="text-sm text-zinc-500">No details.</p>;

  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
      {entries.map(([key, value]) => (
        <div key={key} className="contents">
          <dt className="text-zinc-500">{humanize(key)}</dt>
          <dd className="min-w-0 break-words">
            {typeof value === "object" && value !== null ? (
              <pre className="overflow-x-auto whitespace-pre-wrap rounded bg-zinc-50 p-2 text-xs dark:bg-zinc-900">
                {JSON.stringify(value, null, 2)}
              </pre>
            ) : (
              text(value)
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}