import { Badge } from "@/components/Badge";
import { formatTime, humanize } from "@/lib/format";
import type { RequestTimeline } from "@/lib/fsm";

export function Timeline({ timeline }: { timeline: RequestTimeline }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-zinc-500">Current state</span>
        <Badge value={timeline.current_state ? humanize(timeline.current_state) : "-"} />
        {timeline.pending && <Badge value="pending" />}
        {timeline.finished && <span className="text-xs text-zinc-500">finished</span>}
        {timeline.final_decision && <Badge value={timeline.final_decision} />}
      </div>

      <ol aria-label="Request timeline" className="space-y-3 border-l border-zinc-200 pl-5 dark:border-zinc-800">
        {timeline.steps.map((step) => {
          const isBlock = step.entry_type === "safe_mode_block";
          return (
            <li key={step.sequence} className="relative">
              <span
                aria-hidden="true"
                className={`absolute -left-[25px] top-1.5 h-2 w-2 rounded-full ${isBlock ? "bg-amber-500" : "bg-zinc-400"}`}
              />
              <p className={`text-sm font-medium ${isBlock ? "text-amber-700 dark:text-amber-400" : ""}`}>
                {step.from_state && step.to_state ? (
                  <>
                    {humanize(step.from_state)} &rarr; {humanize(step.to_state)}
                  </>
                ) : (
                  "Blocked by safe mode"
                )}
              </p>
              <p className="text-sm text-zinc-600 dark:text-zinc-400">{step.description}</p>
              <p className="text-xs text-zinc-500">
                Step {step.sequence} - {formatTime(step.timestamp)}
              </p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}