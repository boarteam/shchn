import type { NestApp } from "./model";
import { type InstanceNode, type ModuleMember, importEdges, moduleCard, moduleMembers } from "./scene";

// An application as a graph to explore: modules that fold and unfold, the members
// inside each, and the edges. It uses the same mapping as the pictures (scene.ts),
// so a module, a controller or a provider is the same component with the same
// properties wherever it is drawn. Layout is left to whoever draws the graph.
//
// Two things make it cheap to draw. No injection leaves a module (scene.ts draws a
// provider of another module as a reference), so a module's inside can be laid out
// on its own. And an import that a longer path already implies is marked, so it can
// be left out of the map until someone asks for it.

export interface GraphMember extends ModuleMember {
  id: string;
}

export interface GraphModule {
  id: string;
  name: string;
  /** The module's card, without its inside. */
  node: InstanceNode;
  members: GraphMember[];
  /** What a folded module says about its inside. */
  counts: { controllers: number; routes: number; providers: number; references: number };
}

export interface GraphImport {
  from: string;
  to: string;
  /** A longer path of imports already leads from `from` to `to`. */
  implied: boolean;
}

export interface NestGraph {
  name: string;
  modules: GraphModule[];
  imports: GraphImport[];
  /** What the model has that the graph leaves out, and why. */
  notes: string[];
}

/**
 * Marks the edges that add nothing to what can be reached: A → C when A → B → C exists.
 * Edges are tried in order and an implied one is dropped before the next is tried, so
 * every node stays reachable from wherever it was, cycles included.
 */
export function impliedEdges(edges: ReadonlyArray<{ from: string; to: string }>): boolean[] {
  const implied = edges.map(() => false);
  const out = new Map<string, Set<number>>();
  edges.forEach((e, i) => out.set(e.from, (out.get(e.from) ?? new Set()).add(i)));
  const reaches = (from: string, to: string, without: number): boolean => {
    const seen = new Set<string>([from]);
    const todo = [from];
    while (todo.length > 0) {
      const at = todo.pop() as string;
      for (const i of out.get(at) ?? []) {
        const edge = edges[i];
        if (i === without || implied[i] || !edge) continue;
        if (edge.to === to) return true;
        if (!seen.has(edge.to)) {
          seen.add(edge.to);
          todo.push(edge.to);
        }
      }
    }
    return false;
  };
  edges.forEach((e, i) => {
    if (e.from !== e.to && reaches(e.from, e.to, i)) implied[i] = true;
  });
  return implied;
}

export function appGraph(app: NestApp): NestGraph {
  const notes: string[] = [];
  const imports = importEdges(app, notes);
  const implied = impliedEdges(imports);
  const modules = app.modules.map((m): GraphModule => {
    const members = [...moduleMembers(app, m, notes)].map(([id, member]): GraphMember => ({ id, ...member }));
    return {
      id: `module:${m.name}`,
      name: m.name,
      node: moduleCard(m, notes),
      members,
      counts: {
        controllers: m.controllers.length,
        routes: m.controllers.reduce((n, c) => n + c.routes.length, 0),
        providers: m.providers.length,
        references: members.filter((member) => member.kind === "reference").length,
      },
    };
  });
  return { name: app.name, modules, imports: imports.map((e, i) => ({ from: e.from, to: e.to, implied: implied[i] ?? false })), notes };
}
