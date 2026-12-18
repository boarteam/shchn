import { type Element, type ElementKind, type Relation, type Step, type SystemModel, SystemModelError, fact, hostOf, relationKey, stateOf, stepOf, textFact } from "./model";
import { type PlanData, type PlanStrip, planStatus, planStrip } from "./plan";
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
//   zone                          Zone             Kind = Network | Internet | Owner |    Name, then its platform where it has one
//                                                  Site | Engine                          ("Docker Engine · linux/amd64"); the
//                                                                                         variant carries its own icon
//   service                       Service          State = Running | One-shot | Off       Name; its state, then the note on it,
//                                                                                         as Tags in Badges; the state's Tag
//                                                                                         in its step's variant (Not yet,
//                                                                                         Proved, Real), the note's plain
//   store                         Store            Kind = Database | Volume | Archive |   Name; state and note as Tags
//                                                  Folder | Remote copy | Account
//   external                      External system  Kind = Live | Development | Emulated   Name; state and note as Tags
//   calls, starts, reads, writes  Edge             Kind = Call                            dashed while the connection is planned
//   stands-in-for                 Edge             Kind = Stands in for                   no arrowhead; a Tag at its middle
//
// The technology behind a box (`tech`) is its logo, in its top-right corner; a host's is its
// operating system's (`os`).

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
  /** The Tags in its Badges slot: a state's own takes its step's variant, a note's is plain. */
  tags: SceneTag[];
}

/** The Tag's Step variant: how real a state is. */
export type StepVariant = "Not yet" | "Proved" | "Real";

export interface SceneTag {
  label: string;
  step: StepVariant;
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

/** A row of the legend: a line's sample, or a state's Tag in its step's variant. */
export interface LegendRow {
  mark: LegendMark;
  meaning: string;
  edge?: EdgeComponent;
  planned?: boolean;
  tag?: SceneTag;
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
  /** A report's plan, as a strip across its header: the Report frame's Plan. */
  plan?: PlanStrip;
  /** What the model has that the picture leaves out or cannot draw, and why. */
  notes: string[];
}

// ---------- the mapping's small tables ----------

const HOST_KIND: Record<string, string> = { development: "Development", production: "Production", rehearsal: "Rehearsal", temporary: "Temporary" };
const ZONE_KIND: Record<string, string> = { network: "Network", internet: "Internet", owner: "Owner", site: "Site", engine: "Engine" };
const STORE_KIND: Record<string, string> = { database: "Database", volume: "Volume", archive: "Archive", folder: "Folder", "remote-copy": "Remote copy", account: "Account" };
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
  docker: "Logo/Docker",
  kubernetes: "Logo/Kubernetes",
};

/** The operating systems the library has a logo for, by a host's `os`. */
export const OS_LOGOS: Record<string, string> = {
  macos: "Logo/macOS",
  linux: "Logo/Linux",
  ubuntu: "Logo/Ubuntu",
  debian: "Logo/Debian",
};

const LEGEND: Record<"call" | "planned" | "stands-in-for", string> = {
  call: "Calls; the arrow points at the one called",
  planned: "A planned call, not built yet",
  "stands-in-for": "Stands in for the real system; nothing flows along it",
};

const STEP_VARIANT: Record<Step, StepVariant> = { "not-yet": "Not yet", proved: "Proved", real: "Real" };

/**
 * What each step's legend row says, a phrase per state, in the order a row lists them. The Proved row says
 * "on the rehearsal" when everything on it was proved on a rehearsal host.
 */
const STEP_PHRASES: Record<Step, Array<[ElementKind, string, string]>> = {
  "not-yet": [
    ["service", "planned", "planned"],
    ["store", "planned", "planned"],
    ["host", "planned", "planned"],
    ["service", "built", "built, not yet rehearsed"],
    ["host", "ordered", "ordered"],
    ["host", "handed over", "handed over"],
    ["external", "stand-in", "a stand-in"],
    ["external", "no access yet", "no access yet"],
  ],
  proved: [
    ["service", "rehearsed", "a part rehearsed"],
    ["store", "written", "a store written"],
    ["external", "can connect", "a system we can connect to"],
    ["host", "ready", "a machine ready"],
    ["host", "running the suite", "a machine running the suite"],
  ],
  real: [
    ["service", "deployed", "a part deployed"],
    ["service", "live", "a part live"],
    ["store", "restorable", "a store that restores"],
    ["store", "restorable to a second", "a store that restores to a second machine"],
    ["external", "can read", "a system we read"],
    ["external", "can write", "a system we write to"],
    ["host", "running the suite", "a machine running the suite"],
  ],
};
const STEP_HEADLINE: Record<Step, string> = { "not-yet": "Not there yet", proved: "Proved", real: "Real" };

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

/**
 * The legend's rows for the states' colours: when a Not yet or a Real Tag is on the picture, a row for each
 * step there, the Proved row beside them so that the colour reads against the plain Tag. Each row's sample is
 * a Tag of its step, labelled with the first state its meaning names.
 */
function stepRows(model: SystemModel, view: View, elements: Element[]): LegendRow[] {
  if (view.states !== "steps") return [];
  const present = new Map<Step, Array<{ kind: ElementKind; is: string; onRehearsal: boolean }>>();
  for (const e of elements) {
    const state = stateOf(model, e.id);
    const s = stepOf(model, e.id);
    if (!state || !s || e.kind === "host" || e.kind === "zone") continue;
    const host = hostOf(model, e);
    present.set(s.step, [...(present.get(s.step) ?? []), { kind: e.kind, is: state.is, onRehearsal: host !== undefined && textFact(host, "type") === "rehearsal" }]);
  }
  if (!present.has("not-yet") && !present.has("real")) return [];
  const rows: LegendRow[] = [];
  for (const step of ["proved", "not-yet", "real"] as const) {
    const here = present.get(step);
    if (!here) continue;
    const phrases = STEP_PHRASES[step].filter(([kind, is]) => here.some((h) => h.kind === kind && h.is === is));
    const first = phrases[0];
    const said = [...new Set(phrases.map(([, , phrase]) => phrase))];
    const headline = step === "proved" && here.every((h) => h.onRehearsal) ? "Proved on the rehearsal" : STEP_HEADLINE[step];
    const mark: LegendMark = step;
    rows.push({ mark, meaning: view.legend[mark] ?? `${headline}: ${said.join(", ")}`, tag: { label: capitalise(first ? first[1] : step), step: STEP_VARIANT[step] } });
  }
  return rows;
}

/** The strip of a report's plan, from the plans the project has; an error says what is missing. */
export function stripOf(view: View, plans: ReadonlyMap<string, PlanData>): PlanStrip | undefined {
  if (!view.plan) return undefined;
  const plan = plans.get(view.plan.id);
  if (!plan) throw new SystemModelError(`view ${view.id}: plan names "${view.plan.id}", and .shchn/plans has no ${view.plan.id}.yaml. Run \`npm run system -- extract\``);
  if (!view.status) throw new SystemModelError(`view ${view.id}: a report with a plan needs its own status, its phase's on the strip`);
  return planStrip(plan, {
    title: view.plan.title,
    phase: view.plan.phase,
    status: planStatus(view.status, `view ${view.id}: status`),
    ...(view.plan.note ? { note: view.plan.note } : {}),
    ...(view.plan.marker ? { marker: view.plan.marker } : {}),
  });
}

export function systemScene(model: SystemModel, view: View, plans: ReadonlyMap<string, PlanData> = new Map()): SystemScene {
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
    const state = view.states !== "none" ? stateOf(model, e.id) : undefined;
    const step = view.states === "steps" ? STEP_VARIANT[stepOf(model, e.id)?.step ?? "proved"] : "Proved";
    const tags: SceneTag[] =
      state && e.kind !== "host" && e.kind !== "zone"
        ? [{ label: capitalise(state.is), step }, ...(state.note ? [{ label: capitalise(state.note), step: "Proved" as const }] : [])]
        : [];
    // A host's logo is its operating system's; an engine's, the technology it is (the renderers draw Docker's for one that
    // names none); any other zone's icon is its variant's own; every other box's logo, the technology behind it.
    const tech = e.kind === "host" ? textFact(e, "os") : e.kind === "zone" ? (textFact(e, "type") === "engine" ? textFact(e, "tech") : undefined) : textFact(e, "tech");
    const logo = view.logos && tech ? (e.kind === "host" ? OS_LOGOS : LOGOS)[tech] : undefined;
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
      {
        const platform = textFact(e, "platform");
        return {
          ...base,
          container: true,
          component: "Zone",
          variant: { Kind: ZONE_KIND[textFact(e, "type") ?? "network"] ?? "Network" },
          text: { Name: platform ? `${name} · ${platform}` : name },
          flags: {},
          tags: [],
        };
      }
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
  const row = (mark: keyof typeof LEGEND, edge: EdgeComponent, planned: boolean): void => {
    rows.push({ mark, meaning: view.legend[mark] ?? LEGEND[mark], edge, planned });
  };
  if (drawnEdges.some((e) => e.kind === "Call" && !e.planned)) row("call", "Call", false);
  if (drawnEdges.some((e) => e.kind === "Call" && e.planned)) row("planned", "Call", true);
  if (drawnEdges.some((e) => e.kind === "Stands in for")) row("stands-in-for", "Stands in for", false);
  rows.push(...stepRows(model, view, ordered));

  if (!view.layout.columns) notes.push("no placement yet: a layout engine places the boxes as a first draft. Run `npm run system -- place` to decide where they go");
  const summary = view.frame.summary.join("\n");
  const plan = stripOf(view, plans);
  return {
    name: pictureName(view.id),
    frame: {
      text: { Eyebrow: view.frame.eyebrow, Title: view.frame.title, Summary: summary, ...(view.frame.source ? { Source: view.frame.source } : {}) },
      flags: { "Show summary": summary.length > 0, "Show meta": false, "Show plan": plan !== undefined },
    },
    boxes,
    edges: drawnEdges,
    legend: { heading: "LEGEND", rows },
    layout: {
      direction: view.layout.direction === "down" ? "DOWN" : "RIGHT",
      ...(view.layout.columns ? { columns: view.layout.columns } : {}),
      below: view.layout.below,
    },
    ...(plan ? { plan } : {}),
    notes,
  };
}
