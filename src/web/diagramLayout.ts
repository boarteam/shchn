import dagre from "@dagrejs/dagre";
import type { ModelView } from "../core/model/store";

// Lays the model out as a diagram: a card per entity listing its properties,
// and a line from each relation's property to the entity it points to. Cards
// go left to right along the relations (dagre's layered layout); the sizes are
// estimated from text length, which works because rows use a monospace font.

export const CARD = {
  header: 32,
  row: 20,
  padding: 8,
  minWidth: 150,
  maxWidth: 340,
  /** Width of a character: monospace 12.5px rows, 13px semibold names. */
  rowChar: 7.6,
  nameChar: 8.2,
  inset: 28,
};

export interface DiagramRow {
  name: string;
  ref: string | null;
  many: boolean;
  /** Centre of the row, from the top of the diagram. */
  y: number;
}

export interface DiagramNode {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rows: DiagramRow[];
}

export interface DiagramEdge {
  /** Entity.property, unique. */
  key: string;
  from: string;
  to: string;
  many: boolean;
  /** SVG path data. */
  path: string;
}

export interface Diagram {
  width: number;
  height: number;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

export function refLabel(ref: string, many: boolean): string {
  return `→ ${ref}${many ? "[]" : ""}`;
}

function cardSize(entity: ModelView["entities"][number]): { width: number; height: number } {
  let width = entity.name.length * CARD.nameChar + CARD.inset;
  for (const p of entity.properties) {
    const chars = p.name.length + (p.ref ? refLabel(p.ref, p.many).length + 3 : 0);
    width = Math.max(width, chars * CARD.rowChar + CARD.inset);
  }
  return {
    width: Math.round(Math.min(CARD.maxWidth, Math.max(CARD.minWidth, width))),
    height: CARD.header + entity.properties.length * CARD.row + CARD.padding,
  };
}

export type Direction = "LR" | "TB";

type Point = { x: number; y: number };

/** A smooth line through the points: straight at both ends, rounded at each point in between. */
function smooth(points: Point[]): string {
  const [first, ...rest] = points;
  if (!first) return "";
  let path = `M ${first.x} ${first.y}`;
  for (let i = 0; i < rest.length - 1; i++) {
    const point = rest[i] as Point;
    const next = rest[i + 1] as Point;
    path += ` Q ${point.x} ${point.y} ${(point.x + next.x) / 2} ${(point.y + next.y) / 2}`;
  }
  const last = rest.at(-1);
  if (last) path += ` L ${last.x} ${last.y}`;
  return path;
}

const round = (n: number) => Math.round(n * 10) / 10;

/**
 * Lays the model out left to right (relations point right) or top to bottom.
 * Lines leave from the relation's row and go around other cards, through the
 * layout's waypoints.
 */
export function layoutDiagram(view: ModelView, direction: Direction = "LR"): Diagram {
  const graph = new dagre.graphlib.Graph();
  graph.setGraph({ rankdir: direction, nodesep: 28, ranksep: direction === "LR" ? 84 : 56, edgesep: 14, marginx: 16, marginy: 16 });
  graph.setDefaultEdgeLabel(() => ({}));
  const names = new Set(view.entities.map((e) => e.name));
  for (const entity of view.entities) graph.setNode(entity.name, cardSize(entity));
  for (const entity of view.entities) {
    for (const p of entity.properties) {
      if (p.ref && p.ref !== entity.name && names.has(p.ref)) graph.setEdge(entity.name, p.ref);
    }
  }
  dagre.layout(graph);

  const nodes = new Map<string, DiagramNode>();
  for (const entity of view.entities) {
    const placed = graph.node(entity.name) as { x: number; y: number; width: number; height: number };
    const x = Math.round(placed.x - placed.width / 2);
    const y = Math.round(placed.y - placed.height / 2);
    nodes.set(entity.name, {
      name: entity.name,
      x,
      y,
      width: placed.width,
      height: placed.height,
      rows: entity.properties.map((p, i) => ({ name: p.name, ref: p.ref, many: p.many, y: y + CARD.header + i * CARD.row + CARD.row / 2 })),
    });
  }

  const STUB = 14;
  const edges: DiagramEdge[] = [];
  for (const node of nodes.values()) {
    for (const row of node.rows) {
      const target = row.ref ? nodes.get(row.ref) : undefined;
      if (!row.ref || !target) continue;
      let path: string;
      if (target === node) {
        // A relation to itself: out of the right side and back into the header.
        const right = node.x + node.width;
        const headerY = node.y + CARD.header / 2;
        path = `M ${right} ${row.y} C ${right + 44} ${row.y}, ${right + 44} ${headerY}, ${right} ${headerY}`;
      } else {
        const waypoints = ((graph.edge(node.name, target.name) as { points?: Point[] } | undefined)?.points ?? []).slice(1, -1);
        // Leave from the side of the row that faces where the line goes first.
        const toward = waypoints[0] ?? { x: target.x + target.width / 2, y: target.y };
        const right = toward.x >= node.x + node.width / 2;
        const start = { x: right ? node.x + node.width : node.x, y: row.y };
        const out = { x: start.x + (right ? STUB : -STUB), y: start.y };
        let end: Point;
        let into: Point;
        const from = waypoints.at(-1) ?? out;
        if (direction === "LR") {
          const left = from.x <= target.x + target.width / 2;
          end = { x: left ? target.x : target.x + target.width, y: target.y + CARD.header / 2 };
          into = { x: end.x + (left ? -STUB : STUB), y: end.y };
        } else {
          const above = from.y <= target.y + target.height / 2;
          end = { x: target.x + target.width / 2, y: above ? target.y : target.y + target.height };
          into = { x: end.x, y: end.y + (above ? -STUB : STUB) };
        }
        path = smooth([start, out, ...waypoints, into, end].map((p) => ({ x: round(p.x), y: round(p.y) })));
      }
      edges.push({ key: `${node.name}.${row.name}`, from: node.name, to: row.ref, many: row.many, path });
    }
  }

  const size = graph.graph() as { width?: number; height?: number };
  // Room for the loops of relations to the same entity, which stick out on the right.
  return { width: Math.ceil((size.width ?? 0) + 48), height: Math.ceil(size.height ?? 0), nodes: [...nodes.values()], edges };
}

/** How much a diagram must shrink to fit a box (1: it fits as is). */
export function fitScale(diagram: Diagram, width: number, height: number): number {
  if (diagram.width === 0 || width <= 0 || height <= 0) return 1;
  return Math.min(1, width / diagram.width, height / diagram.height);
}

/**
 * Lays out both ways and keeps the one that fits the box larger. Sticks with
 * `current` unless the other is clearly better, so the diagram doesn't flip
 * back and forth as the model grows.
 */
export function bestLayout(view: ModelView, width: number, height: number, current?: Direction): { diagram: Diagram; direction: Direction } {
  const lr = layoutDiagram(view, "LR");
  const tb = layoutDiagram(view, "TB");
  const lrScale = fitScale(lr, width, height);
  const tbScale = fitScale(tb, width, height);
  const margin = 1.15;
  const preferTb =
    current === undefined ? tbScale > lrScale : current === "TB" ? tbScale * margin >= lrScale : tbScale > lrScale * margin;
  return preferTb ? { diagram: tb, direction: "TB" } : { diagram: lr, direction: "LR" };
}
