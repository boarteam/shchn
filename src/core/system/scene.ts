import { type Element, type Relation, type SystemModel, fact, relationKey, stateOf, textFact } from "./model";
import { type LegendMark, type View, selectView, titleOf } from "./view";

// The mapping: which design-system component draws each part of a system on one
// picture. It turns a view of the model into a scene: a flat list of boxes, each
// naming its component, variant, text, flags, logo and tags, and the container it
// sits in; and the edges between them. A scene knows nothing of Figma or of
// where things go: layout.ts places it, and the Figma runtime builds it.
//
//   In the model                  Component        Variant                                Text and tags
//   ----------------------------  ---------------  -------------------------------------  ------------------------------------
//   host                          Host             Kind = Development | Production |      Name; Detail = its state
//                                                  Rehearsal | Temporary
//   zone                          Zone             Kind = Network | Internet | Owner |    Name
//                                                  Site
//   service                       Service          State = Running | One-shot | Off       Name; its state, then the note on it,
//                                                                                         as Tags in Badges
//   store                         Store            Kind = Database | Volume | Archive |   Name; state and note as Tags
//                                                  Folder | Remote copy
//   external                      External system  Kind = Live | Development | Emulated   Name; state and note as Tags
//   calls, starts, reads, writes  Edge             Kind = Call                            dashed while the connection is planned
//   stands-in-for                 Edge             Kind = Stands in for                   no arrowhead; a Tag at its middle
//
// The technology behind a box (`tech`) is its logo, in its top-right corner.

export type BoxComponent = "Host" | "Zone" | "Service" | "Store" | "External system";

export interface SceneBox {
  id: string;
  /** The container it is drawn in; none for the top level. */
  parent?: string;
  /** Holds other boxes: drawn as a frame the size layout gives it. */
  container: boolean;
  component: BoxComponent;
  variant: Record<string, string>;
  text: Record<string, string>;
  flags: Record<string, boolean>;
  /** A logo component's name, "Logo/PostgreSQL". */
  logo?: string;
  /** Labels of the Tags in its Badges slot. */
  tags: string[];
}

export type EdgeComponent = "Call" | "Stands in for";

export interface SceneEdge {
  id: string;
  from: string;
  to: string;
  kind: EdgeComponent;
  /** A connection not built yet: dashed. */
  planned: boolean;
  /** An arrowhead at `to`. */
  arrow: boolean;
  /** A Tag at the edge's middle. */
  label?: string;
}

export interface LegendRow {
  mark: LegendMark;
  meaning: string;
  edge: EdgeComponent;
  planned: boolean;
}

export interface SystemScene {
  /** The picture's name on its page. */
  name: string;
  /** The Report frame's text properties. */
  frame: { text: Record<string, string>; flags: Record<string, boolean> };
  /** A container comes before what it holds. */
  boxes: SceneBox[];
  edges: SceneEdge[];
  legend: { heading: string; rows: LegendRow[] };
  layout: { direction: "RIGHT" | "DOWN"; columns?: Record<string, string[][]>; below: Record<string, string> };
  /** What the model has that the picture leaves out or cannot draw, and why. */
  notes: string[];
}

// ---------- the mapping's small tables ----------

const HOST_KIND: Record<string, string> = { development: "Development", production: "Production", rehearsal: "Rehearsal", temporary: "Temporary" };
const ZONE_KIND: Record<string, string> = { network: "Network", internet: "Internet", owner: "Owner", site: "Site" };
const STORE_KIND: Record<string, string> = { database: "Database", volume: "Volume", archive: "Archive", folder: "Folder", "remote-copy": "Remote copy" };
const EXTERNAL_KIND: Record<string, string> = { live: "Live", development: "Development", emulated: "Emulated" };

/** The technologies the library has a logo for, by the id a model uses. */
export const LOGOS: Record<string, string> = {
  postgresql: "Logo/PostgreSQL",
  traefik: "Logo/Traefik",
  nginx: "Logo/NGINX",
  nextjs: "Logo/Next.js",
  nestjs: "Logo/NestJS",
  bash: "Logo/Bash",
  "github-actions": "Logo/GitHub Actions",
};

const LEGEND: Record<LegendMark, string> = {
  call: "Calls; the arrow points at the one called",
  planned: "A planned call, not built yet",
  "stands-in-for": "Stands in for the real system; nothing flows along it",
};

const CALL_KINDS = new Set(["calls", "starts", "reads", "writes"]);

/** "partial: no restore yet" → "Partial: no restore yet". */
export function capitalise(s: string): string {
  return s.length === 0 ? s : s[0]?.toUpperCase() + s.slice(1);
}

/** "installation-1" → "Installation 1". */
export function pictureName(id: string): string {
  return capitalise(id.replace(/[-_]+/g, " "));
}

function depth(model: SystemModel, e: Element, shown: Set<string>): number {
  let d = 0;
  for (let p = textFact(e, "in"); p && shown.has(p); p = textFact(model.elements.get(p) as Element, "in")) d++;
  return d;
}

export function systemScene(model: SystemModel, view: View): SystemScene {
  const selection = selectView(model, view);
  const notes: string[] = [];
  const shown = new Set(selection.elements.map((e) => e.id));
  const holds = new Set(selection.elements.map((e) => textFact(e, "in")).filter((p): p is string => p !== undefined && shown.has(p)));

  // Containers before what they hold; otherwise the model's order.
  const ordered = selection.elements.map((e, i) => ({ e, i, d: depth(model, e, shown) })).sort((a, b) => a.d - b.d || a.i - b.i).map((x) => x.e);

  const boxes = ordered.map((e): SceneBox => {
    const inside = textFact(e, "in");
    const parent = inside !== undefined && shown.has(inside) ? inside : undefined;
    const name = titleOf(view, e) ?? e.id;
    const state = view.states ? stateOf(model, e.id) : undefined;
    const tags = state && e.kind !== "host" && e.kind !== "zone" ? [capitalise(state.is), ...(state.note ? [capitalise(state.note)] : [])] : [];
    const tech = textFact(e, "tech");
    const logo = view.logos && tech ? LOGOS[tech] : undefined;
    if (view.logos && tech && !logo) notes.push(`${e.id}: no logo for "${tech}" in the library; drawn without one`);
    const withLogo = (flags: Record<string, boolean>): Record<string, boolean> => ({ ...flags, "Show logo": logo !== undefined });
    const base = { id: e.id, ...(parent ? { parent } : {}), container: holds.has(e.id), ...(logo ? { logo } : {}) };
    switch (e.kind) {
      case "host":
        return {
          ...base,
          component: "Host",
          variant: { Kind: HOST_KIND[textFact(e, "type") ?? "development"] ?? "Development" },
          text: { Name: name, ...(state ? { Detail: capitalise(state.is) + (state.note ? ` · ${state.note}` : "") } : {}) },
          flags: withLogo({ "Show detail": state !== undefined }),
          tags: [],
        };
      case "zone":
        return { ...base, container: true, component: "Zone", variant: { Kind: ZONE_KIND[textFact(e, "type") ?? "network"] ?? "Network" }, text: { Name: name }, flags: {}, tags: [] };
      case "service": {
        const off = fact(e, "off") === true;
        const runs = textFact(e, "runs");
        const image = textFact(e, "image");
        return {
          ...base,
          component: "Service",
          variant: { State: off ? "Off" : runs === "one-shot" ? "One-shot" : "Running" },
          text: { Name: name, ...(view.images && image ? { Image: image } : {}) },
          flags: withLogo({ "Show image": view.images && image !== undefined, "Show badges": tags.length > 0 }),
          tags,
        };
      }
      case "store":
        return {
          ...base,
          component: "Store",
          variant: { Kind: STORE_KIND[textFact(e, "type") ?? "volume"] ?? "Volume" },
          text: { Name: name },
          flags: withLogo({ "Show detail": false, "Show badges": tags.length > 0 }),
          tags,
        };
      case "external":
        return {
          ...base,
          component: "External system",
          variant: { Kind: EXTERNAL_KIND[textFact(e, "type") ?? "live"] ?? "Live" },
          text: { Name: name },
          flags: withLogo({ "Show detail": false, "Show badges": tags.length > 0 }),
          tags,
        };
    }
  });
  for (const b of boxes) {
    if (b.container && b.component !== "Host" && b.component !== "Zone") notes.push(`${b.id}: a ${b.component} cannot hold others; what is in it is drawn beside it`);
  }
  for (const b of boxes) {
    const p = b.parent ? boxes.find((x) => x.id === b.parent) : undefined;
    if (p && !p.container) delete b.parent;
    else if (p && p.component !== "Host" && p.component !== "Zone") delete b.parent;
  }

  const edges = selection.relations.map((r: Relation): SceneEdge => {
    const key = relationKey(r.from, r.to);
    const state = stateOf(model, key);
    const planned = state?.is === "planned";
    if (r.kind === "stands-in-for") return { id: `${r.kind}:${key}`, from: r.from, to: r.to, kind: "Stands in for", planned, arrow: false, label: r.label ?? "Stands in for" };
    if (!CALL_KINDS.has(r.kind)) notes.push(`${key}: ${r.kind} has no mark; drawn as a call`);
    return { id: `${r.kind}:${key}`, from: r.from, to: r.to, kind: "Call", planned, arrow: true, ...(r.label ? { label: r.label } : {}) };
  });
  // Two relations between the same pair (a call and a write) are one line.
  const seen = new Set<string>();
  const drawnEdges = edges.filter((e) => {
    const pair = `${e.kind}:${e.from}->${e.to}`;
    if (seen.has(pair)) return false;
    seen.add(pair);
    return true;
  });

  const rows: LegendRow[] = [];
  const row = (mark: LegendMark, edge: EdgeComponent, planned: boolean): void => {
    rows.push({ mark, meaning: view.legend[mark] ?? LEGEND[mark], edge, planned });
  };
  if (drawnEdges.some((e) => e.kind === "Call" && !e.planned)) row("call", "Call", false);
  if (drawnEdges.some((e) => e.kind === "Call" && e.planned)) row("planned", "Call", true);
  if (drawnEdges.some((e) => e.kind === "Stands in for")) row("stands-in-for", "Stands in for", false);

  if (!view.layout.columns) notes.push("no placement yet: a layout engine places the boxes as a first draft. Run `npm run system -- place` to decide where they go");
  const summary = view.frame.summary.join("\n");
  return {
    name: pictureName(view.id),
    frame: {
      text: { Eyebrow: view.frame.eyebrow, Title: view.frame.title, Summary: summary, ...(view.frame.source ? { Source: view.frame.source } : {}) },
      flags: { "Show summary": summary.length > 0, "Show meta": false },
    },
    boxes,
    edges: drawnEdges,
    legend: { heading: "LEGEND", rows },
    layout: {
      direction: view.layout.direction === "down" ? "DOWN" : "RIGHT",
      ...(view.layout.columns ? { columns: view.layout.columns } : {}),
      below: view.layout.below,
    },
    notes,
  };
}
