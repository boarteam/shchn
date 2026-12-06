import type { BindingKey, Bindings, NestApp, NestController, NestModule, NestProvider, NestRoute, ProviderKind } from "./model";

// The mapping: which design-system component draws each part of a NestJS
// application. It turns a NestApp into a Scene, a tree of component instances
// named the way the components are named in the Figma file "NestJS Design
// System" (page Components). A Scene says nothing about Figma itself, so the
// same tree can later be rendered by frontend components with the same names.
//
//   In the application              Component    Variant                              Where it goes
//   ------------------------------  -----------  -----------------------------------  ----------------------------------
//   module                          Module       Type = Standard | Global | Dynamic   a column of the structure row
//   controller                      Controller   -                                    the module's Content slot
//   route                           Route        Method = GET | POST | ...            the controller's Routes slot
//   provider                        Provider     Kind = Class | Value | Factory |     the module's Content slot, in the
//                                                Alias                                column after whatever injects it
//   provider injected from another  Provider     -                                    the Content slot of the module that
//   module                          reference                                         injects it, naming its own module
//   enhancer on a route/controller  Badge        Type = Middleware | Guard | ...      the Enhancers slot of that route
//                                                                                     or controller
//   constructor parameter           Edge         Kind = Injection                     from the class to what it injects,
//                                                                                     never out of its module
//   imports: [...]                  Edge         Kind = Import                        from the module to what it imports
//   one step of a request           Step         Type = Middleware | ... | Handler    the request view's row, in the
//                                                nested Scope = Global | Controller   order Nest runs them
//                                                | Route
//   step to the next step           Edge         Kind = Request flow                  between neighbouring steps
//
// Every arrow points at the thing depended on.

/** One node of a picture. */
export type SceneNode = InstanceNode | StackNode | TextNode;

/** An instance of a design-system component. */
export interface InstanceNode {
  type: "instance";
  /** Edges refer to nodes by this. */
  id?: string;
  /** The component or component set, by name. */
  component: string;
  /** Variant properties; anything left out keeps the component's default. */
  variant?: Record<string, string>;
  /** Text properties, by name. */
  text?: Record<string, string>;
  /** Boolean properties, by name. */
  flags?: Record<string, boolean>;
  /** Variant properties of instances nested in the component, by layer name. */
  parts?: Record<string, Record<string, string>>;
  /** What goes into each slot. A slot not listed here is emptied. */
  slots?: Record<string, SceneNode[]>;
}

/** A row or column that only arranges its children. */
export interface StackNode {
  type: "stack";
  name: string;
  direction: "row" | "column";
  /** In pixels; the builder uses the `space/<gap>` token when there is one. */
  gap: number;
  align?: "start" | "center";
  children: SceneNode[];
}

/** Plain text around the components: headings and captions. */
export interface TextNode {
  type: "text";
  text: string;
  /** A text style of the design system, or a font given directly. */
  textStyle?: string;
  font?: { family: string; style: string; size: number };
  /** A colour token. */
  color: string;
}

export type EdgeKind = "Injection" | "Import" | "Request flow";

/** A connection drawn on top of the laid-out nodes, from one node's edge to another's. */
export interface SceneEdge {
  kind: EdgeKind;
  from: string;
  to: string;
}

export interface Scene {
  name: string;
  children: SceneNode[];
  edges: SceneEdge[];
  /** What the model has that the picture leaves out, and why. */
  notes: string[];
}

export type Scope = "Global" | "Controller" | "Route";
export type StepType = "Middleware" | "Guard" | "Interceptor" | "Pipe" | "Handler" | "Filter";

export interface PipelineStep {
  type: StepType;
  name: string;
  /** Where it was bound. */
  scope: Scope;
  note?: "before" | "after";
}

// ---------- the mapping's small tables ----------

const moduleType = (m: NestModule): string => (m.global ? "Global" : m.dynamic ? "Dynamic" : "Standard");

const PROVIDER_KIND: Record<ProviderKind, string> = { class: "Class", value: "Value", factory: "Factory", alias: "Alias" };

/** The Badge and Step variant for each enhancer list, in the order a request meets them. */
const ENHANCER_TYPE: Array<[BindingKey, Exclude<StepType, "Handler">]> = [
  ["middleware", "Middleware"],
  ["guards", "Guard"],
  ["interceptors", "Interceptor"],
  ["pipes", "Pipe"],
  ["filters", "Filter"],
];

// Gaps leave room for the edges drawn across them.
const GAP = { modules: 80, members: 64, steps: 48, column: 16, section: 24, heading: 4, caption: 12 };

const TITLE = { font: { family: "Inter", style: "Semi Bold", size: 16 }, color: "text/primary" };
const NOTE = { font: { family: "Inter", style: "Regular", size: 12 }, color: "text/secondary" };
const CAPTION = { textStyle: "Label/Small", color: "text/secondary" };

// ---------- helpers ----------

/** `joinPath("cats", ":id")` is "/cats/:id"; with nothing to join it is "/". */
export function joinPath(...parts: string[]): string {
  return `/${parts.flatMap((p) => p.split("/")).filter(Boolean).join("/")}`;
}

/** A route as it is written in headings and on the command line: "POST /cats". */
export function routeLabel(controller: NestController, route: NestRoute): string {
  return `${route.method} ${joinPath(controller.path, route.path)}`;
}

/** Finds a route by its label ("POST /cats") or by "Controller.handler". */
export function findRoute(app: NestApp, ref: string): { module: NestModule; controller: NestController; route: NestRoute } {
  const wanted = ref.trim().replace(/\s+/g, " ").replace(/\(\)$/, "");
  const all = app.modules.flatMap((module) => module.controllers.flatMap((controller) => controller.routes.map((route) => ({ module, controller, route }))));
  const found = all.find((r) => routeLabel(r.controller, r.route) === wanted || `${r.controller.name}.${r.route.handler}` === wanted);
  if (!found) throw new Error(`No route "${ref}". The model has: ${all.map((r) => routeLabel(r.controller, r.route)).join(", ") || "no routes"}`);
  return found;
}

/**
 * Puts things in columns so that everything sits to the right of whatever depends on it,
 * and orders each column by where its dependents sit in the columns before it.
 * `base` is the earliest column each may take. A dependency cycle is cut where it closes.
 */
export function columns(ids: string[], dependsOn: (id: string) => string[], base: (id: string) => number = () => 0): string[][] {
  const known = new Set(ids);
  const dependents = new Map<string, string[]>();
  for (const id of ids) {
    for (const dep of dependsOn(id)) {
      if (known.has(dep) && dep !== id) dependents.set(dep, [...(dependents.get(dep) ?? []), id]);
    }
  }
  const depth = new Map<string, number>();
  const visiting = new Set<string>();
  const visit = (id: string): number => {
    const done = depth.get(id);
    if (done !== undefined) return done;
    if (visiting.has(id)) return -1;
    visiting.add(id);
    let d = base(id);
    for (const parent of dependents.get(id) ?? []) d = Math.max(d, visit(parent) + 1);
    visiting.delete(id);
    depth.set(id, d);
    return d;
  };
  const result: string[][] = [];
  for (const id of ids) (result[visit(id)] ??= []).push(id);
  const laidOut = Array.from(result, (column) => column ?? []).filter((column) => column.length > 0);
  // Within a column, follow the order of whatever depends on each thing, so edges to the next column cross less.
  const row = new Map<string, number>();
  for (const column of laidOut) {
    const pull = (id: string): number => {
      const rows = (dependents.get(id) ?? []).flatMap((parent) => row.get(parent) ?? []);
      return rows.length > 0 ? rows.reduce((sum, r) => sum + r, 0) / rows.length : Number.POSITIVE_INFINITY;
    };
    const pulls = new Map(column.map((id) => [id, pull(id)]));
    column.sort((a, b) => (pulls.get(a) ?? 0) - (pulls.get(b) ?? 0) || column.indexOf(a) - column.indexOf(b));
    column.forEach((id, i) => row.set(id, i));
  }
  return laidOut;
}

function stack(name: string, direction: "row" | "column", gap: number, children: SceneNode[], align?: "start" | "center"): StackNode {
  return { type: "stack", name, direction, gap, ...(align ? { align } : {}), children };
}

function heading(title: string, note: string): StackNode {
  return stack(`Heading / ${title}`, "column", GAP.heading, [
    { type: "text", text: title, ...TITLE },
    { type: "text", text: note, ...NOTE },
  ]);
}

/** One column when there are several things in it; the thing itself when it is alone. */
function column(children: SceneNode[]): SceneNode {
  const [only] = children;
  return children.length === 1 && only ? only : stack("Column", "column", GAP.column, children);
}

// ---------- structure view ----------

function badges(bound: Bindings): InstanceNode[] {
  return ENHANCER_TYPE.flatMap(([key, type]) =>
    bound[key].map((name): InstanceNode => ({ type: "instance", component: "Badge", variant: { Type: type }, text: { Label: name } })),
  );
}

function routeNode(controller: NestController, route: NestRoute): InstanceNode {
  return {
    type: "instance",
    component: "Route",
    variant: { Method: route.method },
    text: { Path: joinPath(controller.path, route.path), Handler: `${route.handler}()` },
    slots: { Enhancers: badges(route) },
  };
}

const controllerId = (m: NestModule, c: NestController): string => `controller:${m.name}.${c.name}`;
const providerId = (m: NestModule, p: NestProvider): string => `provider:${m.name}.${p.name}`;
const moduleId = (name: string): string => `module:${name}`;

function controllerNode(m: NestModule, c: NestController): InstanceNode {
  return {
    type: "instance",
    id: controllerId(m, c),
    component: "Controller",
    text: { Name: c.name, Path: joinPath(c.path) },
    slots: { Enhancers: badges(c), Routes: c.routes.map((r) => routeNode(c, r)) },
  };
}

function providerNode(m: NestModule, p: NestProvider): InstanceNode {
  return { type: "instance", id: providerId(m, p), component: "Provider", variant: { Kind: PROVIDER_KIND[p.kind] }, text: { Name: p.name } };
}

/** The modules whose providers `m` can inject: its imports, what those re-export, and the global modules. */
function reachable(app: NestApp, m: NestModule): NestModule[] {
  const byName = new Map(app.modules.map((x) => [x.name, x]));
  const seen = new Set<string>([m.name]);
  const result: NestModule[] = [];
  const take = (moduleNames: string[]): void => {
    for (const moduleName of moduleNames) {
      const x = byName.get(moduleName);
      if (!x || seen.has(moduleName)) continue;
      seen.add(moduleName);
      result.push(x);
      take(x.exports.filter((exported) => x.imports.includes(exported)));
    }
  };
  take(m.imports);
  for (const x of app.modules) if (x.global && !seen.has(x.name)) result.push(x);
  return result;
}

/** One thing inside a module: a controller, a provider, or a reference to a provider of another module. */
export interface ModuleMember {
  kind: "controller" | "provider" | "reference";
  /** The component that draws it. */
  node: InstanceNode;
  /** Ids of the members of the same module that it injects. */
  injects: string[];
  /** The earliest column it may take: providers start one in, so controllers keep the first column. */
  base: number;
}

/**
 * A module's members by id: its controllers, its providers, then its references.
 * A provider injected from another module becomes a reference here, so that no injection
 * leaves the module; there is one reference per provider, however many members inject it.
 */
export function moduleMembers(app: NestApp, m: NestModule, notes: string[] = []): Map<string, ModuleMember> {
  const members = new Map<string, ModuleMember>();
  const references = new Map<string, ModuleMember>();
  const providerBase = m.controllers.length > 0 ? 1 : 0;
  const resolve = (owner: string, tokens: string[]): string[] => {
    const local: string[] = [];
    for (const token of tokens) {
      const own = m.providers.find((p) => p.name === token);
      if (own) {
        local.push(providerId(m, own));
        continue;
      }
      const home = reachable(app, m).find((x) => x.providers.some((p) => p.name === token));
      if (home) {
        const id = `reference:${m.name}>${home.name}.${token}`;
        if (!references.has(id)) {
          const node: InstanceNode = { type: "instance", id, component: "Provider reference", text: { Name: token, Module: home.name } };
          references.set(id, { kind: "reference", node, injects: [], base: providerBase });
        }
        local.push(id);
      } else notes.push(`${owner} injects ${token}, which no module it can reach provides in the model: not drawn.`);
    }
    return local;
  };
  for (const c of m.controllers) members.set(controllerId(m, c), { kind: "controller", node: controllerNode(m, c), injects: resolve(c.name, c.injects), base: 0 });
  for (const p of m.providers) members.set(providerId(m, p), { kind: "provider", node: providerNode(m, p), injects: resolve(p.name, p.injects), base: providerBase });
  // References go last, so in a column they sit below the module's own providers.
  for (const [id, reference] of references) members.set(id, reference);
  return members;
}

/** The module's own card, without what is inside it. */
export function moduleCard(m: NestModule, notes: string[] = []): InstanceNode {
  if (m.global && m.dynamic) notes.push(`${m.name} is both global and dynamic. The Module component shows one of the two, so it is drawn as Global.`);
  return { type: "instance", id: moduleId(m.name), component: "Module", variant: { Type: moduleType(m) }, text: { Name: m.name } };
}

/** The imports between the modules of the model, as edges; an import of a module the model lacks becomes a note. */
export function importEdges(app: NestApp, notes: string[] = []): SceneEdge[] {
  const known = new Set(app.modules.map((m) => m.name));
  const edges: SceneEdge[] = [];
  for (const m of app.modules) {
    for (const imported of m.imports) {
      if (known.has(imported)) edges.push({ kind: "Import", from: moduleId(m.name), to: moduleId(imported) });
      else notes.push(`${m.name} imports ${imported}, which is not in the model: not drawn.`);
    }
  }
  return edges;
}

function structure(app: NestApp, notes: string[]): { node: SceneNode; edges: SceneEdge[] } {
  const edges = importEdges(app, notes);
  const byName = new Map(app.modules.map((m) => [m.name, m]));

  const moduleNode = (m: NestModule): InstanceNode => {
    const card = moduleCard(m, notes);
    const members = moduleMembers(app, m, notes);
    for (const [id, member] of members) for (const injected of member.injects) edges.push({ kind: "Injection", from: id, to: injected });
    const laidOut = columns([...members.keys()], (id) => members.get(id)?.injects ?? [], (id) => members.get(id)?.base ?? 0);
    const content = laidOut.map((ids) => column(ids.flatMap((id) => members.get(id)?.node ?? [])));
    return { ...card, slots: { Content: content.length > 0 ? [stack("Members", "row", GAP.members, content, "center")] : [] } };
  };

  const laidOut = columns(app.modules.map((m) => m.name), (moduleName) => byName.get(moduleName)?.imports ?? []);
  const moduleColumns = laidOut.map((moduleNames) => column(moduleNames.flatMap((moduleName) => { const m = byName.get(moduleName); return m ? [moduleNode(m)] : []; })));
  return { node: stack("Structure", "row", GAP.modules, moduleColumns, "center"), edges };
}

// ---------- request view ----------

/**
 * What one request to a route runs through, in Nest's order: middleware, guards,
 * interceptors, pipes, the handler, then the interceptors again on the way out.
 * Going in, global bindings run first; coming out, last. Exception filters run
 * only when a step throws, the route's own first.
 */
export function pipeline(app: NestApp, controller: NestController, route: NestRoute): { steps: PipelineStep[]; onException: PipelineStep[] } {
  const inward: Array<[Scope, Bindings]> = [["Global", app], ["Controller", controller], ["Route", route]];
  const outward = [...inward].reverse();
  const bound = (order: Array<[Scope, Bindings]>, key: BindingKey, type: StepType, note?: "before" | "after"): PipelineStep[] =>
    order.flatMap(([scope, bindings]) => {
      const names = note === "after" ? [...bindings[key]].reverse() : bindings[key];
      return names.map((name): PipelineStep => ({ type, name, scope, ...(note ? { note } : {}) }));
    });
  return {
    steps: [
      ...bound(inward, "middleware", "Middleware"),
      ...bound(inward, "guards", "Guard"),
      ...bound(inward, "interceptors", "Interceptor", "before"),
      ...bound(inward, "pipes", "Pipe"),
      { type: "Handler", name: `${route.handler}()`, scope: "Route" },
      ...bound(outward, "interceptors", "Interceptor", "after"),
    ],
    onException: bound(outward, "filters", "Filter"),
  };
}

function stepNode(step: PipelineStep, id?: string): InstanceNode {
  return {
    type: "instance",
    ...(id ? { id } : {}),
    component: "Step",
    variant: { Type: step.type },
    text: { Name: step.name, ...(step.note ? { Note: step.note } : {}) },
    ...(step.note ? { flags: { "Show note": true } } : {}),
    parts: { Scope: { Scope: step.scope } },
  };
}

function request(app: NestApp, controller: NestController, route: NestRoute): { nodes: SceneNode[]; edges: SceneEdge[] } {
  const label = routeLabel(controller, route);
  const { steps, onException } = pipeline(app, controller, route);
  const id = (i: number): string => `step:${label}#${i}`;
  const nodes: SceneNode[] = [
    heading(`Request view: ${label}`, "What one request passes through, in order, and where each step was bound."),
    stack("Pipeline", "row", GAP.steps, steps.map((step, i) => stepNode(step, id(i))), "center"),
  ];
  if (onException.length > 0) {
    nodes.push(
      stack("On exception", "row", GAP.caption, [...onException.map((step) => stepNode(step)), { type: "text", text: "Runs only when a step above throws.", ...CAPTION }], "center"),
    );
  }
  const edges = steps.slice(1).map((_, i): SceneEdge => ({ kind: "Request flow", from: id(i), to: id(i + 1) }));
  return { nodes, edges };
}

// ---------- the whole picture ----------

export interface SceneOptions {
  /** The picture's name; the application's name when left out. */
  name?: string;
  /** Routes to draw a request view for, each as "POST /cats" or "CatsController.create". */
  routes?: string[];
}

/** The picture of an application: its structure view, then a request view for each route asked for. */
export function appScene(app: NestApp, options: SceneOptions = {}): Scene {
  const notes: string[] = [];
  const { node, edges } = structure(app, notes);
  const children: SceneNode[] = [
    stack("Structure view", "column", GAP.section, [
      heading("Structure view", "What the application is made of: modules, their controllers and providers, and who depends on whom."),
      node,
    ]),
  ];
  for (const ref of options.routes ?? []) {
    const { controller, route } = findRoute(app, ref);
    const view = request(app, controller, route);
    children.push(stack(`Request view / ${routeLabel(controller, route)}`, "column", GAP.section, view.nodes));
    edges.push(...view.edges);
  }
  return { name: options.name ?? app.name, children, edges, notes };
}
