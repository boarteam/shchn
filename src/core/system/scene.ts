import { ENVIRONMENTS, type Element, type ElementKind, type Relation, type Step, type SystemModel, SystemModelError, fact, hostOf, relationKey, stateOf, stepOf, textFact } from "./model";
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
//   host                          Host             Kind = Development | Production |      Name; Detail = its state; drawn by its
//                                                  Rehearsal | Temporary                  header alone (Show content off) when it
//                                                                                         holds nothing on the picture
//   zone                          Zone             Kind = Network | Internet | Owner |    Name, then its platform where it has one
//                                                  Account | Site | Engine | Edge |       ("Docker Engine · linux/amd64"), hidden when
//                                                  Service |
//                                                  Script | Step                          it only repeats the kind ("The internet");
//                                                                                         a step's "Step 1"; the variant carries its
//                                                                                         own icon, the tech's logo goes top-right
//   service                       Service          State = Running | One-shot | Off       Name; its state, then the note on it,
//                                                                                         as Tags in Badges; the state's Tag
//                                                                                         in its step's variant (Not yet,
//                                                                                         Proved, Real), the note's plain
//   store                         Store            Kind = Database | Volume | Archive |   Name; state and note as Tags
//                                                  Folder | Remote copy | Account
//   external                      External system  Kind = Live | Development | Emulated   Name; state and note as Tags
//   external, role: sender        Actor            Kind = Person | Bot (`actor`),         Name; Caption
//                                                  Threat = No | Yes (`threat`)
//   service, role: check          Check            (the view's checks: rows, with         Name; Stops (and Lets through); an Action
//                                 (Rule)           lets_through: a Rule)                  chip from `does` or `action`, its Tone
//                                                                                         Redirect for a redirect, Stop otherwise
//   service with `adds`, no role  Transform                                               Name; Does; a Change chip, "Adds"
//   outcome                       Outcome          Kind = Refused | Redirected            Caption
//   calls, starts, writes         Edge             Kind = Call                            dashed while the connection is planned
//   reads                         Edge             Kind = Read                            from what is read to the reader, dashed grey
//   stands-in-for                 Edge             Kind = Stands in for                   no arrowhead; a Tag at its middle
//
// The technology behind a box (`tech`) is its logo, in its top-right corner; a host's is its
// operating system's (`os`).
//
// On a picture that shows parts of two or more environments (`env`), each Service, Store and External system that
// says its environment carries that environment's Environment badge, first in its Badges, and the legend explains
// each badge once: colour marks the environment, as it marks a state.

export type BoxComponent = "Host" | "Zone" | "Service" | "Store" | "External system" | "Check" | "Rule" | "Transform" | "Actor" | "Outcome";

/** The Action chip's tone: what a check or a transform does to a request. */
export type ChipTone = "Stop" | "Redirect" | "Change";

/** The Action chip on a Check, a Rule or a Transform: what it does to a request, in a word. */
export interface SceneChip {
  label: string;
  tone: ChipTone;
}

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
  /** A Check's, a Rule's or a Transform's Action chip. */
  chip?: SceneChip;
  /** The Environment badge's Kind, first in its Badges: on a picture of two or more environments. */
  env?: string;
}

/** The Tag's Step variant: how real a state is. */
export type StepVariant = "Not yet" | "Proved" | "Real";

export interface SceneTag {
  label: string;
  step: StepVariant;
}

export type EdgeComponent = "Call" | "Read" | "Stands in for";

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

/** A row of the legend: a line's sample, a state's Tag in its step's variant, or an Action chip. */
export interface LegendRow {
  mark: LegendMark | "chip" | "env";
  meaning: string;
  edge?: EdgeComponent;
  planned?: boolean;
  tag?: SceneTag;
  chip?: SceneChip;
  /** An Environment badge, by its Kind. */
  env?: string;
}

export interface SystemScene {
  /** The picture's name on its page. */
  name: string;
  /** The Report frame's text properties. */
  frame: { text: Record<string, string>; flags: Record<string, boolean>; width?: "narrow" };
  /** A container comes before what it holds. */
  boxes: SceneBox[];
  edges: SceneEdge[];
  legend: { heading: string; rows: LegendRow[] };
  layout: { direction: "RIGHT" | "DOWN"; columns?: Record<string, string[][]>; below: Record<string, string>; level?: Record<string, string> };
  /** A report's plan, as a strip across its header: the Report frame's Plan. */
  plan?: PlanStrip;
  /** What the model has that the picture leaves out or cannot draw, and why. */
  notes: string[];
}

// ---------- the mapping's small tables ----------

const HOST_KIND: Record<string, string> = { development: "Development", production: "Production", rehearsal: "Rehearsal", temporary: "Temporary" };
const ZONE_KIND: Record<string, string> = {
  network: "Network",
  internet: "Internet",
  owner: "Owner",
  account: "Account",
  site: "Site",
  engine: "Engine",
  edge: "Edge",
  service: "Service",
  script: "Script",
  step: "Step",
};
const STORE_KIND: Record<string, string> = { database: "Database", volume: "Volume", archive: "Archive", folder: "Folder", "remote-copy": "Remote copy", account: "Account", list: "List" };
const OUTCOME_KIND: Record<string, string> = { refused: "Refused", redirected: "Redirected" };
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
  cloudflare: "Logo/Cloudflare",
};

/** The operating systems the library has a logo for, by a host's `os`. */
export const OS_LOGOS: Record<string, string> = {
  macos: "Logo/macOS",
  linux: "Logo/Linux",
  ubuntu: "Logo/Ubuntu",
  debian: "Logo/Debian",
};

const LEGEND: Record<"call" | "planned" | "read" | "stands-in-for", string> = {
  call: "Calls; the arrow points at the one called",
  planned: "A planned call, not built yet",
  read: "Read every time it runs; the arrow points at the one that reads",
  "stands-in-for": "Stands in for the real system; nothing flows along it",
};

/** What an action chip's word means, where the view says nothing of it. */
const CHIP_MEANING: Record<string, string> = {
  blocks: "Stops the request before it reaches what is behind the check",
  challenges: "Asks the sender to prove it is a person; a script cannot",
  refuses: "Answers with an error; nothing behind the check runs",
  redirects: "Sends the request elsewhere instead of an error",
  adds: "Changes the request and passes it on",
};

/** The boxes that have a Badges slot, where a part's state and its environment's badge go. */
const BADGED = new Set<BoxComponent>(["Service", "Store", "External system"]);

/** A fact that may be one word or a list of them, as a list. */
function wordsOf(e: Element, key: string): string[] {
  const v = fact(e, key);
  return Array.isArray(v) ? v.map(String) : v === undefined ? [] : [String(v)];
}

/** A check's chip: its `action` where it gives one, otherwise what it `does`, "Blocks or challenges". */
function checkChip(e: Element): SceneChip {
  const does = wordsOf(e, "does");
  const action = textFact(e, "action");
  return { label: action ?? capitalise(does.join(" or ") || "stops"), tone: does.includes("redirects") ? "Redirect" : "Stop" };
}

/** The legend's rows for the chips on the picture: a check's `action` as it is, otherwise each word it `does`. */
function chipRows(view: View, elements: Element[], boxes: SceneBox[]): LegendRow[] {
  const rows: LegendRow[] = [];
  const seen = new Set<string>();
  // In the model's order, which is the order a person wrote the path in, rather than the boxes' (containers first)
  for (const e of elements) {
    const b = boxes.find((x) => x.id === e.id);
    if (!b?.chip) continue;
    const action = textFact(e, "action");
    const words = b.component === "Transform" || action ? [b.chip.label] : wordsOf(e, "does").map(capitalise);
    for (const label of words) {
      if (seen.has(label)) continue;
      seen.add(label);
      const tone: ChipTone = b.component === "Transform" ? "Change" : /^redirect/i.test(label) ? "Redirect" : "Stop";
      rows.push({ mark: "chip", meaning: view.chips[label] ?? CHIP_MEANING[label.toLowerCase()] ?? `${label} the request`, chip: { label, tone } });
    }
  }
  return rows;
}

/** "The internet" repeats the kind Internet: a zone so named shows its kind alone. */
function repeatsKind(name: string, kind: string): boolean {
  return name.toLowerCase().replace(/^the\s+/, "") === kind.toLowerCase();
}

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
    // A host's logo is its operating system's; every other box's and every zone's, the technology behind it, in its
    // top-right corner. An engine shows Docker's where it names none.
    const tech = e.kind === "host" ? textFact(e, "os") : (textFact(e, "tech") ?? (e.kind === "zone" && textFact(e, "type") === "engine" ? "docker" : undefined));
    const logo = view.logos && tech ? (e.kind === "host" ? OS_LOGOS : LOGOS)[tech] : undefined;
    if (view.logos && tech && !logo) notes.push(`${e.id}: no logo for "${tech}" in the library; drawn without one`);
    const withLogo = (flags: Record<string, boolean>): Record<string, boolean> => ({ ...flags, "Show logo": logo !== undefined });
    const base = { id: e.id, ...(parent ? { parent } : {}), container: holds.has(e.id), ...(logo ? { logo } : {}) };
    // A check, a transform, a sender and an outcome have no logo and no Badges
    const plain = { id: e.id, ...(parent ? { parent } : {}), container: holds.has(e.id), flags: {}, tags: [] };
    const words = (key: string): string => capitalise(textFact(e, key) ?? "");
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
        const kind = ZONE_KIND[textFact(e, "type") ?? "network"] ?? "Network";
        return {
          ...base,
          container: true,
          component: "Zone",
          variant: { Kind: kind },
          text: { Name: platform ? `${name} · ${platform}` : name, ...(kind === "Step" ? { Step: `Step ${String(fact(e, "step") ?? 1)}` } : {}) },
          flags: withLogo({ "Show name": !repeatsKind(name, kind) || platform !== undefined }),
          tags: [],
        };
      }
      case "service": {
        const role = textFact(e, "role");
        if (role === "check") {
          const letsThrough = textFact(e, "lets_through");
          if (view.checks === "rows" && letsThrough) {
            return { ...plain, component: "Rule", variant: {}, text: { Name: name, Stops: words("stops"), "Lets through": capitalise(letsThrough) }, chip: checkChip(e) };
          }
          return { ...plain, component: "Check", variant: {}, text: { Name: name, Stops: words("stops") }, chip: checkChip(e) };
        }
        if (role === undefined && textFact(e, "adds") !== undefined) {
          return { ...plain, component: "Transform", variant: {}, text: { Name: name, Does: words("adds") }, chip: { label: textFact(e, "action") ?? "Adds", tone: "Change" } };
        }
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
      case "outcome":
        return { ...plain, component: "Outcome", variant: { Kind: OUTCOME_KIND[textFact(e, "type") ?? "refused"] ?? "Refused" }, text: { Caption: capitalise(textFact(e, "caption") ?? textFact(e, "brief") ?? "") } };
      case "external":
        if (textFact(e, "role") === "sender") {
          return {
            ...plain,
            component: "Actor",
            variant: { Kind: textFact(e, "actor") === "bot" ? "Bot" : "Person", Threat: fact(e, "threat") === true ? "Yes" : "No" },
            text: { Name: name, Caption: capitalise(textFact(e, "caption") ?? textFact(e, "brief") ?? "") },
          };
        }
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
  // A host that holds nothing on this picture is drawn by its header alone, with no empty space under it
  for (const b of boxes) if (b.component === "Host" && !b.container) b.flags["Show content"] = false;
  // Colour marks the environment where a picture shows parts of two or more: each part carries its badge
  const envOf = new Map(selection.elements.map((e) => [e.id, textFact(e, "env")]));
  const badged = boxes.filter((b) => BADGED.has(b.component) && envOf.get(b.id) !== undefined);
  const envs = ENVIRONMENTS.filter((env) => badged.some((b) => envOf.get(b.id) === env));
  if (envs.length >= 2) {
    for (const b of badged) {
      b.env = capitalise(envOf.get(b.id) as string);
      b.flags["Show badges"] = true;
    }
  }

  const edges = selection.relations.map((r: Relation): SceneEdge => {
    const key = relationKey(r.from, r.to);
    const state = stateOf(model, key);
    // A view that leaves the states off (`states: none`, its header saying them all at once) draws its lines
    // solid too: on a picture where everything is planned, a dash would say nothing.
    const planned = view.states !== "none" && state?.is === "planned";
    if (r.kind === "stands-in-for") return { id: `${r.kind}:${key}`, from: r.from, to: r.to, kind: "Stands in for", planned, arrow: false, label: r.label ?? "Stands in for" };
    // A read flows from what is read to the one that reads it, where the arrow points
    if (r.kind === "reads") return { id: `${r.kind}:${key}`, from: r.to, to: r.from, kind: "Read", planned, arrow: true, ...(r.label ? { label: r.label } : {}) };
    if (!CALL_KINDS.has(r.kind)) notes.push(`${key}: ${r.kind} has no mark; drawn as a call`);
    return { id: `${r.kind}:${key}`, from: r.from, to: r.to, kind: "Call", planned, arrow: true, ...(r.label ? { label: r.label } : {}) };
  });
  // Two relations between the same pair (a call and a write) are one line, and so is a read beside a call or a write
  // between the same two: the line drawn for the call says that they are joined.
  const seen = new Set<string>();
  const joined = new Set(edges.filter((e) => e.kind === "Call").map((e) => `${e.from}->${e.to}`));
  const drawnEdges = edges.filter((e) => {
    if (e.kind === "Read" && (joined.has(`${e.to}->${e.from}`) || joined.has(`${e.from}->${e.to}`))) return false;
    const pair = `${e.kind}:${e.from}->${e.to}`;
    if (seen.has(pair)) return false;
    seen.add(pair);
    return true;
  });

  // The chips first, as the boxes they sit on come before the lines between them; then the lines; then the steps
  const rows: LegendRow[] = chipRows(view, selection.elements, boxes);
  if (envs.length >= 2) for (const env of envs) rows.push({ mark: "env", meaning: view.environments[env] ?? `A part of ${env}`, env: capitalise(env) });
  const row = (mark: keyof typeof LEGEND, edge: EdgeComponent, planned: boolean): void => {
    rows.push({ mark, meaning: view.legend[mark] ?? LEGEND[mark], edge, planned });
  };
  if (drawnEdges.some((e) => e.kind === "Call" && !e.planned)) row("call", "Call", false);
  if (drawnEdges.some((e) => e.kind === "Call" && e.planned)) row("planned", "Call", true);
  if (drawnEdges.some((e) => e.kind === "Read")) row("read", "Read", false);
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
      ...(view.frame.width ? { width: view.frame.width } : {}),
    },
    boxes,
    edges: drawnEdges,
    legend: { heading: "LEGEND", rows },
    layout: {
      direction: view.layout.direction === "down" ? "DOWN" : "RIGHT",
      ...(view.layout.columns ? { columns: view.layout.columns } : {}),
      below: view.layout.below,
      level: view.layout.level ?? {},
    },
    ...(plan ? { plan } : {}),
    notes,
  };
}
