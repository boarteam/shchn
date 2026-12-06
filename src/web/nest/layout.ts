import ELK, { type ElkNode } from "elkjs/lib/elk-api.js";
import elkWorkerUrl from "elkjs/lib/elk-worker.min.js?url";
import type { GraphModule, NestGraph } from "../../core/nest/graph";
import type { Point } from "./path";
import { type Box, DIM, type Sizer } from "./sizes";

// Where everything goes. ELK does the placing, in a worker of its own.
//
// The layout is done module by module: no injection leaves a module, so the inside
// of each open module is laid out alone (and remembered), and then the map is laid
// out from the modules' sizes. Unfolding one module costs that module and the map.

export interface Placed extends Box, Point {}

export interface LaidEdge {
  id: string;
  kind: "Import" | "Injection";
  from: string;
  to: string;
  /** The route, in the picture's coordinates. */
  points: Point[];
}

export interface Layout {
  /** Modules, in the picture's coordinates. */
  modules: Map<string, Placed>;
  /** The members of open modules, relative to their module's corner. */
  members: Map<string, Placed & { module: string }>;
  edges: LaidEdge[];
  /** How long the placing took, in milliseconds. */
  ms: { inside: number; map: number };
}

let engine: InstanceType<typeof ELK> | null = null;
const elk = (): InstanceType<typeof ELK> => (engine ??= new ELK({ workerFactory: () => new Worker(elkWorkerUrl) }));

const LAYERED = {
  "elk.algorithm": "layered",
  "elk.direction": "RIGHT",
  "elk.edgeRouting": "ORTHOGONAL",
  "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
  "elk.padding": "[top=0,left=0,bottom=0,right=0]",
};
const MAP = { ...LAYERED, "elk.layered.spacing.nodeNodeBetweenLayers": "72", "elk.spacing.nodeNode": "20", "elk.spacing.edgeNode": "14", "elk.layered.spacing.edgeNodeBetweenLayers": "16" };
const INSIDE = { ...LAYERED, "elk.layered.spacing.nodeNodeBetweenLayers": "44", "elk.spacing.nodeNode": "10", "elk.spacing.edgeNode": "10", "elk.layered.spacing.edgeNodeBetweenLayers": "12" };

interface Flat {
  width: number;
  height: number;
  nodes: Map<string, Placed>;
  routes: Map<string, Point[]>;
}

async function place(options: Record<string, string>, nodes: Array<Box & { id: string }>, edges: Array<{ id: string; from: string; to: string }>): Promise<Flat> {
  const graph: ElkNode = {
    id: "root",
    layoutOptions: options,
    // Cards of one column line up on their left edges.
    children: nodes.map((n) => ({ id: n.id, width: n.width, height: n.height, layoutOptions: { "elk.alignment": "LEFT" } })),
    edges: edges.map((e) => ({ id: e.id, sources: [e.from], targets: [e.to] })),
  };
  const laid = await elk().layout(graph);
  const routes = new Map<string, Point[]>();
  for (const edge of laid.edges ?? []) {
    routes.set(edge.id, (edge.sections ?? []).flatMap((s) => [s.startPoint, ...(s.bendPoints ?? []), s.endPoint]));
  }
  return {
    width: laid.width ?? 0,
    height: laid.height ?? 0,
    nodes: new Map((laid.children ?? []).map((c) => [c.id, { x: c.x ?? 0, y: c.y ?? 0, width: c.width ?? 0, height: c.height ?? 0 }])),
    routes,
  };
}

// The engine takes a moment to start and its first layout is its slowest, so it gets
// a small one to do as soon as the page loads, while the model is still on its way.
if (typeof Worker !== "undefined") {
  void place(MAP, [{ id: "a", width: 100, height: 40 }, { id: "b", width: 100, height: 40 }, { id: "c", width: 100, height: 40 }], [{ id: "ab", from: "a", to: "b" }, { id: "ac", from: "a", to: "c" }]).catch(() => undefined);
}

/** The inside of an open module never depends on anything outside it, so it is kept by what went in. */
const insides = new Map<string, Promise<Flat>>();

function inside(m: GraphModule, open: ReadonlySet<string>, sizes: Sizer): Promise<Flat> {
  const nodes = m.members.map((member) => ({ id: member.id, ...sizes.member(member, open.has(member.id)) }));
  const edges = m.members.flatMap((member) => member.injects.map((to) => ({ id: `inject:${member.id}>${to}`, from: member.id, to })));
  const key = JSON.stringify([m.id, nodes]);
  let known = insides.get(key);
  if (!known) {
    known = place(INSIDE, nodes, edges);
    insides.set(key, known);
  }
  return known;
}

/**
 * Places the map and the inside of every open module.
 * `open` holds the ids of unfolded modules and unfolded controllers.
 */
export async function layout(graph: NestGraph, open: ReadonlySet<string>, allImports: boolean, sizes: Sizer): Promise<Layout> {
  const started = performance.now();
  const opened = graph.modules.filter((m) => open.has(m.id) && m.members.length > 0);
  const laidInside = new Map(await Promise.all(opened.map(async (m) => [m.id, await inside(m, open, sizes)] as const)));
  const insideDone = performance.now();

  const boxes = graph.modules.map((m) => {
    const header = sizes.moduleHeader(m);
    const content = laidInside.get(m.id);
    if (!content) return { id: m.id, ...header };
    return { id: m.id, width: Math.max(header.width, Math.ceil(content.width) + DIM.modulePad * 2 + DIM.border), height: DIM.moduleHeader + Math.ceil(content.height) + DIM.modulePad + DIM.border };
  });
  const imports = graph.imports.filter((e) => allImports || !e.implied).map((e) => ({ id: `import:${e.from}>${e.to}`, from: e.from, to: e.to }));
  const map = await place(MAP, boxes, imports);

  const members: Layout["members"] = new Map();
  const edges: LaidEdge[] = imports.map((e) => ({ ...e, kind: "Import", points: map.routes.get(e.id) ?? [] }));
  for (const m of opened) {
    const content = laidInside.get(m.id);
    const at = map.nodes.get(m.id);
    if (!content || !at) continue;
    const dx = DIM.modulePad, dy = DIM.moduleHeader;
    for (const [id, box] of content.nodes) members.set(id, { ...box, x: box.x + dx, y: box.y + dy, module: m.id });
    for (const member of m.members) {
      for (const to of member.injects) {
        const id = `inject:${member.id}>${to}`;
        edges.push({ id, kind: "Injection", from: member.id, to, points: (content.routes.get(id) ?? []).map((p) => ({ x: p.x + dx + at.x, y: p.y + dy + at.y })) });
      }
    }
  }
  return { modules: map.nodes, members, edges, ms: { inside: Math.round(insideDone - started), map: Math.round(performance.now() - insideDone) } };
}
