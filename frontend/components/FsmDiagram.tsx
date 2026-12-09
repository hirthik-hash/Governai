"use client";

import { useId, useMemo } from "react";

import { humanize } from "@/lib/format";
import type { FsmDefinition, TimelineStep } from "@/lib/fsm";
import { layoutFsm, NODE_H, NODE_W } from "@/lib/fsm-layout";

interface Props {
  definition: FsmDefinition;
  /** A request's steps: the states and transitions it used are highlighted. */
  steps?: TimelineStep[];
  currentState?: string | null;
}

export function FsmDiagram({ definition, steps, currentState = null }: Props) {
  // Marker ids must be unique per diagram on the page.
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const layout = useMemo(() => layoutFsm(definition), [definition]);

  const visited = new Set<string>();
  const taken = new Set<string>();
  for (const step of steps ?? []) {
    if (step.from_state && step.to_state) {
      visited.add(step.from_state);
      visited.add(step.to_state);
      taken.add(`${step.from_state}>${step.to_state}`);
    }
  }
  const stateInfo = new Map(definition.states.map((s) => [s.id, s] as const));

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-lg border border-zinc-200 p-2 dark:border-zinc-800">
        <svg
          role="img"
          aria-label={`${definition.name} state diagram`}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width={layout.width}
          height={layout.height}
          className="mx-auto max-w-none"
        >
          <defs>
            <marker id={`${uid}-arrow`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M 0 0 L 10 5 L 0 10 z" className="fill-zinc-400 dark:fill-zinc-500" />
            </marker>
            <marker id={`${uid}-arrow-taken`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M 0 0 L 10 5 L 0 10 z" className="fill-emerald-600 dark:fill-emerald-400" />
            </marker>
          </defs>

          {layout.edges.map((edge) => {
            const isTaken = taken.has(`${edge.from}>${edge.to}`);
            return (
              <path
                key={edge.key}
                d={edge.path}
                fill="none"
                strokeWidth={isTaken ? 2.5 : 1.25}
                className={isTaken ? "stroke-emerald-600 dark:stroke-emerald-400" : "stroke-zinc-300 dark:stroke-zinc-600"}
                markerEnd={`url(#${uid}-arrow${isTaken ? "-taken" : ""})`}
              >
                <title>{`${edge.description} (${edge.condition})`}</title>
              </path>
            );
          })}

          {layout.nodes.map((node) => {
            const info = stateInfo.get(node.id);
            const isCurrent = node.id === currentState;
            const isVisited = visited.has(node.id);
            const tone = isCurrent
              ? "fill-amber-50 stroke-amber-500 dark:fill-amber-950"
              : isVisited
                ? "fill-emerald-50 stroke-emerald-600 dark:fill-emerald-950 dark:stroke-emerald-400"
                : "fill-white stroke-zinc-300 dark:fill-zinc-900 dark:stroke-zinc-600";
            const notes = [info?.terminal ? "final state" : "", node.id === definition.initial_state ? "starting state" : ""]
              .filter(Boolean)
              .join(", ");
            return (
              <g key={node.id}>
                <title>{notes ? `${humanize(node.id)} (${notes})` : humanize(node.id)}</title>
                <rect
                  x={node.x}
                  y={node.y}
                  width={NODE_W}
                  height={NODE_H}
                  rx={info?.terminal ? 20 : 8}
                  strokeWidth={isCurrent ? 3 : isVisited ? 2 : 1.25}
                  className={tone}
                />
                <text
                  x={node.x + NODE_W / 2}
                  y={node.y + NODE_H / 2}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={12}
                  className="fill-zinc-800 dark:fill-zinc-100"
                >
                  {humanize(node.id)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {visited.size > 0 && (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-600 dark:text-zinc-400">
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-sm border-2 border-emerald-600 bg-emerald-50" /> Visited
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-sm border-2 border-amber-500 bg-amber-50" /> Current state
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-5 bg-emerald-600" /> Transition taken
          </span>
        </p>
      )}

      <details className="text-sm">
        <summary className="cursor-pointer font-medium">All rules ({definition.transitions.length})</summary>
        <ul className="space-y-2 pt-3">
          {definition.transitions.map((t, index) => (
            <li key={index}>
              <span className="font-medium">
                {humanize(t.from_state)} &rarr; {humanize(t.to_state)}
              </span>
              <span className="text-zinc-600 dark:text-zinc-400">: {t.description} </span>
              <code className="text-xs text-zinc-500">{t.condition}</code>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}