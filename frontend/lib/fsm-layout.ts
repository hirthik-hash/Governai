import type { FsmDefinition } from "@/lib/fsm";

// Lays out an FSM as top-to-bottom layers, from the rulebook alone. Nothing here
// knows about specific states, so a changed rulebook redraws itself.
//
//   1. Edges that return to a state still being explored are "backward" (loops).
//   2. With those removed the rest is acyclic; each state sits one layer below
//      its lowest-placed predecessor (longest path), so decisions flow downward.
//   3. Backward edges are drawn as curves down the left side.

export const NODE_W = 156;
export const NODE_H = 40;
const H_GAP = 28;
const V_GAP = 52;
const PAD = 20;
const PORT_STEP = 18;

export interface PlacedNode {
  id: string;
  layer: number;
  x: number;
  y: number;
}

export interface PlacedEdge {
  key: string;
  from: string;
  to: string;
  condition: string;
  description: string;
  path: string;
  backward: boolean;
}

export interface DiagramLayout {
  width: number;
  height: number;
  nodes: PlacedNode[];
  edges: PlacedEdge[];
}

function push(map: Map<string, string[]>, key: string, value: string): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

export function layoutFsm(def: FsmDefinition): DiagramLayout {
  const ids = def.states.map((s) => s.id);
  const known = new Set(ids);
  const transitions = def.transitions.filter(
    (t) => t.from_state !== t.to_state && known.has(t.from_state) && known.has(t.to_state),
  );
  const edgeKey = (from: string, to: string) => `${from}>${to}`;

  // 1. Backward edges.
  const successors = new Map<string, string[]>();
  for (const t of transitions) push(successors, t.from_state, t.to_state);
  const progress = new Map<string, "open" | "done">();
  const backward = new Set<string>();
  const explore = (id: string): void => {
    progress.set(id, "open");
    for (const next of successors.get(id) ?? []) {
      const seen = progress.get(next);
      if (seen === "open") backward.add(edgeKey(id, next));
      else if (seen === undefined) explore(next);
    }
    progress.set(id, "done");
  };
  if (known.has(def.initial_state)) explore(def.initial_state);
  for (const id of ids) if (!progress.has(id)) explore(id);

  // 2. Layers (longest path over the forward edges).
  const predecessors = new Map<string, string[]>();
  for (const t of transitions) {
    if (!backward.has(edgeKey(t.from_state, t.to_state))) push(predecessors, t.to_state, t.from_state);
  }
  const layerOf = new Map<string, number>();
  const depth = (id: string): number => {
    const cached = layerOf.get(id);
    if (cached !== undefined) return cached;
    const parents = predecessors.get(id) ?? [];
    const value = parents.length === 0 ? 0 : 1 + Math.max(...parents.map((p) => depth(p)));
    layerOf.set(id, value);
    return value;
  };
  const layers: string[][] = [];
  for (const id of ids) {
    const layer = depth(id);
    while (layers.length <= layer) layers.push([]);
    layers[layer].push(id);
  }

  // 3. Size, with room on the left for the backward curves.
  const backEdges = transitions.filter((t) => backward.has(edgeKey(t.from_state, t.to_state)));
  const maxSpan = Math.max(1, ...backEdges.map((t) => depth(t.from_state) - depth(t.to_state)));
  const leftMargin = backEdges.length > 0 ? PAD + 24 + 22 * maxSpan : PAD;
  const widest = Math.max(1, ...layers.map((l) => l.length));
  const rowMax = widest * NODE_W + (widest - 1) * H_GAP;
  const rows = Math.max(1, layers.length);
  const width = leftMargin + rowMax + PAD;
  const height = PAD * 2 + rows * NODE_H + (rows - 1) * V_GAP;

  const nodes: PlacedNode[] = [];
  layers.forEach((layer, index) => {
    const rowWidth = layer.length * NODE_W + (layer.length - 1) * H_GAP;
    const startX = leftMargin + (rowMax - rowWidth) / 2;
    layer.forEach((id, column) => {
      nodes.push({ id, layer: index, x: startX + column * (NODE_W + H_GAP), y: PAD + index * (NODE_H + V_GAP) });
    });
  });
  const placed = new Map(nodes.map((n) => [n.id, n] as const));

  // Edges leaving or entering the same node fan out a little instead of overlapping.
  const targetsOf = new Map<string, string[]>();
  const sourcesOf = new Map<string, string[]>();
  for (const t of transitions) {
    if (backward.has(edgeKey(t.from_state, t.to_state))) continue;
    push(targetsOf, t.from_state, t.to_state);
    push(sourcesOf, t.to_state, t.from_state);
  }
  const byX = (list: string[]) => [...list].sort((a, b) => (placed.get(a)?.x ?? 0) - (placed.get(b)?.x ?? 0));
  const shift = (list: string[] | undefined, item: string): number => {
    if (!list || list.length < 2) return 0;
    const ordered = byX(list);
    return (ordered.indexOf(item) - (ordered.length - 1) / 2) * PORT_STEP;
  };

  const edges: PlacedEdge[] = [];
  transitions.forEach((t, index) => {
    const a = placed.get(t.from_state);
    const b = placed.get(t.to_state);
    if (!a || !b) return;
    const isBackward = backward.has(edgeKey(t.from_state, t.to_state));
    let path: string;
    if (isBackward) {
      const bulge = 24 + 22 * Math.max(1, a.layer - b.layer);
      const x1 = a.x;
      const y1 = a.y + NODE_H / 2;
      const x2 = b.x;
      const y2 = b.y + NODE_H / 2;
      const cx = Math.min(x1, x2) - bulge;
      path = `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`;
    } else {
      const x1 = a.x + NODE_W / 2 + shift(targetsOf.get(t.from_state), t.to_state);
      const y1 = a.y + NODE_H;
      const x2 = b.x + NODE_W / 2 + shift(sourcesOf.get(t.to_state), t.from_state);
      const y2 = b.y;
      const dy = Math.max(24, (y2 - y1) / 2);
      path = `M ${x1} ${y1} C ${x1} ${y1 + dy}, ${x2} ${y2 - dy}, ${x2} ${y2}`;
    }
    edges.push({
      key: `${index}:${edgeKey(t.from_state, t.to_state)}`,
      from: t.from_state,
      to: t.to_state,
      condition: t.condition,
      description: t.description,
      path,
      backward: isBackward,
    });
  });

  return { width, height, nodes, edges };
}