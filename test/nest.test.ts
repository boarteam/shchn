import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NestModelError, parseNestApp } from "../src/core/nest/model";
import { appGraph, impliedEdges } from "../src/core/nest/graph";
import { type InstanceNode, type SceneNode, appScene, columns, findRoute, joinPath, pipeline } from "../src/core/nest/scene";
import { roundedPieces } from "../src/web/nest/path";
import { DIM, sizer } from "../src/web/nest/sizes";

const cats = parseNestApp(readFileSync(new URL("../examples/nestjs/cats.model.yaml", import.meta.url), "utf8"));

/** Every component instance of a picture, in drawing order, slots included. */
function instances(nodes: SceneNode[]): InstanceNode[] {
  return nodes.flatMap((node) => {
    if (node.type === "text") return [];
    if (node.type === "stack") return instances(node.children);
    return [node, ...Object.values(node.slots ?? {}).flatMap(instances)];
  });
}

const named = (all: InstanceNode[], component: string): InstanceNode[] => all.filter((i) => i.component === component);

describe("the application model", () => {
  it("reads the Cats example, filling in what was left out", () => {
    expect(cats.name).toBe("Cats");
    expect(cats.pipes).toEqual(["ValidationPipe"]);
    expect(cats.guards).toEqual([]);
    const [app, catsModule] = cats.modules;
    expect(app?.imports).toEqual(["CatsModule"]);
    expect(app?.controllers[0]?.path).toBe("");
    expect(catsModule?.global).toBe(false);
    expect(catsModule?.providers).toEqual([
      { name: "CatsService", kind: "class", injects: ["CatsRepository"] },
      { name: "CatsRepository", kind: "class", injects: [] },
    ]);
    expect(catsModule?.controllers[0]?.routes[1]).toMatchObject({ method: "GET", path: ":id", handler: "findOne", pipes: ["ParseIntPipe"], guards: [] });
  });

  it("says where a model is wrong", () => {
    const bad = (yaml: string): string => {
      try {
        parseNestApp(yaml);
      } catch (error) {
        expect(error).toBeInstanceOf(NestModelError);
        return (error as Error).message;
      }
      throw new Error("expected the model to be rejected");
    };
    expect(bad("name: A\nmodules: []")).toContain("at least one module");
    expect(bad("name: A\nmodules:\n  - name: M\n  - name: M")).toContain('"M" is listed twice');
    expect(bad("name: A\nmodules:\n  - name: M\n    controllers:\n      - name: C\n        routes:\n          - { method: OPTIONS, handler: x }")).toContain(
      "modules[0].controllers[0].routes[0].method: expected one of GET, POST, PUT, PATCH, DELETE",
    );
    expect(bad("name: A\nmodules:\n  - name: M\n    controllers:\n      - { name: C, guard: [G] }")).toContain('unknown key "guard"');
    expect(bad("name: A\nmodules:\n  - name: M\n    providers:\n      - { name: P, kind: singleton }")).toContain("expected one of class, value, factory, alias");
  });
});

describe("the request pipeline", () => {
  it("is the Cats example's POST /cats, in Nest's order", () => {
    const { controller, route } = findRoute(cats, "POST /cats");
    expect(pipeline(cats, controller, route)).toEqual({
      steps: [
        { type: "Middleware", name: "LoggerMiddleware", scope: "Global" },
        { type: "Guard", name: "AuthGuard", scope: "Route" },
        { type: "Interceptor", name: "LoggingInterceptor", scope: "Global", note: "before" },
        { type: "Pipe", name: "ValidationPipe", scope: "Global" },
        { type: "Handler", name: "create()", scope: "Route" },
        { type: "Interceptor", name: "LoggingInterceptor", scope: "Global", note: "after" },
      ],
      onException: [{ type: "Filter", name: "HttpExceptionFilter", scope: "Global" }],
    });
  });

  it("runs global bindings first on the way in and last on the way out", () => {
    const app = parseNestApp(`
name: Scopes
guards: [G1]
interceptors: [I1]
filters: [F1]
modules:
  - name: M
    controllers:
      - name: C
        guards: [G2]
        interceptors: [I2a, I2b]
        filters: [F2]
        routes:
          - { method: PUT, path: x, handler: update, guards: [G3], interceptors: [I3], filters: [F3] }
`);
    const { controller, route } = findRoute(app, "C.update");
    const { steps, onException } = pipeline(app, controller, route);
    expect(steps.map((s) => `${s.name}:${s.scope}${s.note ? `:${s.note}` : ""}`)).toEqual([
      "G1:Global",
      "G2:Controller",
      "G3:Route",
      "I1:Global:before",
      "I2a:Controller:before",
      "I2b:Controller:before",
      "I3:Route:before",
      "update():Route",
      "I3:Route:after",
      "I2b:Controller:after",
      "I2a:Controller:after",
      "I1:Global:after",
    ]);
    expect(onException.map((s) => s.name)).toEqual(["F3", "F2", "F1"]);
  });

  it("finds a route by label or by controller and handler, and lists the routes when it can't", () => {
    expect(findRoute(cats, "GET /cats/:id").route.handler).toBe("findOne");
    expect(findRoute(cats, "CatsController.create()").route.method).toBe("POST");
    expect(() => findRoute(cats, "DELETE /cats")).toThrow("GET /health, GET /cats, GET /cats/:id, POST /cats");
  });
});

describe("the mapping to components", () => {
  const scene = appScene(cats, { routes: ["POST /cats"] });
  const all = instances(scene.children);

  it("picks a component, a variant and the text for each part of the application", () => {
    expect(named(all, "Module").map((m) => [m.variant?.Type, m.text?.Name])).toEqual([
      ["Standard", "AppModule"],
      ["Standard", "CatsModule"],
    ]);
    expect(named(all, "Controller").map((c) => c.text)).toEqual([
      { Name: "AppController", Path: "/" },
      { Name: "CatsController", Path: "/cats" },
    ]);
    expect(named(all, "Route").map((r) => [r.variant?.Method, r.text?.Path, r.text?.Handler])).toEqual([
      ["GET", "/health", "check()"],
      ["GET", "/cats", "findAll()"],
      ["GET", "/cats/:id", "findOne()"],
      ["POST", "/cats", "create()"],
    ]);
    expect(named(all, "Provider").map((p) => [p.variant?.Kind, p.text?.Name])).toEqual([
      ["Class", "CatsService"],
      ["Class", "CatsRepository"],
    ]);
  });

  it("puts each thing in the slot it belongs to", () => {
    const controller = named(all, "Controller")[1];
    expect(controller?.slots?.Enhancers).toEqual([]);
    const routes = controller?.slots?.Routes as InstanceNode[];
    expect(routes.map((r) => r.slots?.Enhancers)).toEqual([
      [],
      [{ type: "instance", component: "Badge", variant: { Type: "Pipe" }, text: { Label: "ParseIntPipe" } }],
      [{ type: "instance", component: "Badge", variant: { Type: "Guard" }, text: { Label: "AuthGuard" } }],
    ]);
    // The module's members, left to right: whoever injects comes before what it injects.
    const content = named(all, "Module")[1]?.slots?.Content;
    expect(content).toHaveLength(1);
    expect(instances(content ?? []).filter((i) => i.id).map((i) => i.id)).toEqual([
      "controller:CatsModule.CatsController",
      "provider:CatsModule.CatsService",
      "provider:CatsModule.CatsRepository",
    ]);
  });

  it("draws an edge for every import, injection and step to the next", () => {
    expect(scene.edges).toEqual([
      { kind: "Import", from: "module:AppModule", to: "module:CatsModule" },
      { kind: "Injection", from: "controller:CatsModule.CatsController", to: "provider:CatsModule.CatsService" },
      { kind: "Injection", from: "provider:CatsModule.CatsService", to: "provider:CatsModule.CatsRepository" },
      ...[0, 1, 2, 3, 4].map((i) => ({ kind: "Request flow", from: `step:POST /cats#${i}`, to: `step:POST /cats#${i + 1}` })),
    ]);
    const ids = new Set(all.flatMap((i) => (i.id ? [i.id] : [])));
    for (const edge of scene.edges) expect(ids.has(edge.from) && ids.has(edge.to)).toBe(true);
    expect(scene.notes).toEqual([]);
  });

  it("marks each step with where it was bound, and interceptors with before or after", () => {
    expect(named(all, "Step").map((s) => [s.variant?.Type, s.text?.Name, s.parts?.Scope?.Scope, s.text?.Note, s.flags])).toEqual([
      ["Middleware", "LoggerMiddleware", "Global", undefined, undefined],
      ["Guard", "AuthGuard", "Route", undefined, undefined],
      ["Interceptor", "LoggingInterceptor", "Global", "before", { "Show note": true }],
      ["Pipe", "ValidationPipe", "Global", undefined, undefined],
      ["Handler", "create()", "Route", undefined, undefined],
      ["Interceptor", "LoggingInterceptor", "Global", "after", { "Show note": true }],
      ["Filter", "HttpExceptionFilter", "Global", undefined, undefined],
    ]);
  });

  it("maps global and dynamic modules and the four kinds of provider, and refers to providers of other modules", () => {
    const app = parseNestApp(`
name: Shop
modules:
  - name: AppModule
    imports: [ConfigModule, DatabaseModule, OrdersModule]
  - name: DatabaseModule
    dynamic: true
    exports: [DB]
    providers:
      - { name: DB, kind: factory, injects: [DB_OPTIONS] }
      - { name: DB_OPTIONS, kind: value }
  - name: LoggerModule
    global: true
    providers: [Logger]
  - name: OrdersModule
    imports: [DatabaseModule]
    providers:
      - { name: OrdersService, injects: [DB, Logger, ConfigService] }
      - { name: ORDERS, kind: alias, injects: [OrdersService] }
`);
    const shop = appScene(app);
    const shopInstances = instances(shop.children);
    expect(Object.fromEntries(named(shopInstances, "Module").map((m) => [m.text?.Name, m.variant?.Type]))).toEqual({
      AppModule: "Standard",
      DatabaseModule: "Dynamic",
      LoggerModule: "Global",
      OrdersModule: "Standard",
    });
    expect(Object.fromEntries(named(shopInstances, "Provider").map((p) => [p.text?.Name, p.variant?.Kind]))).toMatchObject({
      DB: "Factory",
      DB_OPTIONS: "Value",
      OrdersService: "Class",
      ORDERS: "Alias",
    });
    expect(named(shopInstances, "Provider reference").map((r) => r.text)).toEqual([
      { Name: "DB", Module: "DatabaseModule" },
      { Name: "Logger", Module: "LoggerModule" },
    ]);
    expect(shop.edges).toContainEqual({ kind: "Injection", from: "provider:OrdersModule.OrdersService", to: "reference:OrdersModule>DatabaseModule.DB" });
    expect(shop.edges).toContainEqual({ kind: "Injection", from: "provider:OrdersModule.OrdersService", to: "reference:OrdersModule>LoggerModule.Logger" });
    expect(shop.notes).toEqual([
      "AppModule imports ConfigModule, which is not in the model: not drawn.",
      "OrdersService injects ConfigService, which no module it can reach provides in the model: not drawn.",
    ]);
  });

  it("says what the picture leaves out instead of dropping it silently", () => {
    const app = parseNestApp("name: A\nmodules:\n  - { name: ConfigModule, global: true, dynamic: true }");
    const scene = appScene(app);
    expect(named(instances(scene.children), "Module")[0]?.variant).toEqual({ Type: "Global" });
    expect(scene.notes).toEqual(["ConfigModule is both global and dynamic. The Module component shows one of the two, so it is drawn as Global."]);
  });

  it("draws the Shop example with nothing left out", () => {
    const shop = parseNestApp(readFileSync(new URL("../examples/nestjs/shop.model.yaml", import.meta.url), "utf8"));
    const scene = appScene(shop, { routes: ["DELETE /orders/:id"] });
    expect(scene.notes).toEqual([]);
    expect(instances(scene.children)).toHaveLength(37);
    expect(scene.edges).toHaveLength(19);
  });
});

describe("a provider injected from another module", () => {
  const shop = parseNestApp(readFileSync(new URL("../examples/nestjs/shop.model.yaml", import.meta.url), "utf8"));
  const scene = appScene(shop);
  const all = instances(scene.children);

  it("is drawn as a reference inside the module that injects it, naming the module it comes from", () => {
    expect(named(all, "Provider reference").map((r) => [r.id, r.text])).toEqual([
      ["reference:OrdersModule>AuthModule.AuthService", { Name: "AuthService", Module: "AuthModule" }],
      ["reference:OrdersModule>DatabaseModule.DATABASE", { Name: "DATABASE", Module: "DatabaseModule" }],
    ]);
    const orders = named(all, "Module").find((m) => m.text?.Name === "OrdersModule");
    expect(instances(orders?.slots?.Content ?? []).filter((i) => i.id).map((i) => i.id)).toEqual([
      "controller:OrdersModule.OrdersController",
      "provider:OrdersModule.OrdersService",
      "provider:OrdersModule.OrdersRepository",
      "provider:OrdersModule.PaymentGateway",
      "reference:OrdersModule>AuthModule.AuthService",
      // Next column: DATABASE first, because OrdersRepository, which injects it, sits above PaymentGateway.
      "reference:OrdersModule>DatabaseModule.DATABASE",
      "provider:OrdersModule.StripeGateway",
    ]);
  });

  it("leaves no injection edge crossing from one module into another", () => {
    const moduleOf = (id: string): string => id.replace(/^[a-z]+:/, "").split(/[.>]/)[0] ?? "";
    const injections = scene.edges.filter((e) => e.kind === "Injection");
    expect(injections).toHaveLength(8);
    for (const edge of injections) expect(moduleOf(edge.from)).toBe(moduleOf(edge.to));
    expect(scene.edges).toContainEqual({ kind: "Injection", from: "provider:OrdersModule.OrdersRepository", to: "reference:OrdersModule>DatabaseModule.DATABASE" });
  });

  it("uses one reference however many members inject the same provider", () => {
    const app = parseNestApp(`
name: Shared
modules:
  - name: LoggerModule
    global: true
    providers: [Logger]
  - name: M
    providers:
      - { name: A, injects: [Logger] }
      - { name: B, injects: [Logger] }
`);
    const shared = appScene(app);
    expect(named(instances(shared.children), "Provider reference")).toHaveLength(1);
    expect(shared.edges.filter((e) => e.to === "reference:M>LoggerModule.Logger").map((e) => e.from)).toEqual(["provider:M.A", "provider:M.B"]);
  });
});

describe("the application as a graph to explore", () => {
  const shop = parseNestApp(readFileSync(new URL("../examples/nestjs/shop.model.yaml", import.meta.url), "utf8"));
  const graph = appGraph(shop);

  it("gives each module its card, its members and what a folded module says about them", () => {
    const orders = graph.modules.find((m) => m.name === "OrdersModule");
    expect(orders?.node).toEqual({ type: "instance", id: "module:OrdersModule", component: "Module", variant: { Type: "Standard" }, text: { Name: "OrdersModule" } });
    expect(orders?.counts).toEqual({ controllers: 1, routes: 5, providers: 4, references: 2 });
    expect(orders?.members.map((m) => [m.kind, m.node.text?.Name, m.injects.length])).toEqual([
      ["controller", "OrdersController", 1],
      ["provider", "OrdersService", 3],
      ["provider", "OrdersRepository", 1],
      ["provider", "PaymentGateway", 1],
      ["provider", "StripeGateway", 0],
      ["reference", "AuthService", 0],
      ["reference", "DATABASE", 0],
    ]);
    // Nothing a member injects is outside its own module.
    for (const m of graph.modules) {
      const ids = new Set(m.members.map((member) => member.id));
      for (const member of m.members) for (const injected of member.injects) expect(ids.has(injected)).toBe(true);
    }
  });

  it("marks the import that a longer path already implies", () => {
    expect(graph.imports).toEqual([
      { from: "module:AppModule", to: "module:DatabaseModule", implied: true },
      { from: "module:AppModule", to: "module:AuthModule", implied: false },
      { from: "module:AppModule", to: "module:OrdersModule", implied: false },
      { from: "module:OrdersModule", to: "module:DatabaseModule", implied: false },
    ]);
  });

  it("keeps everything reachable when it drops implied edges, in a cycle too", () => {
    const edges = [
      { from: "a", to: "b" },
      { from: "b", to: "a" },
      { from: "a", to: "c" },
      { from: "b", to: "c" },
    ];
    const implied = impliedEdges(edges);
    expect(implied.filter(Boolean)).toHaveLength(1);
    const kept = edges.filter((_, i) => !implied[i]);
    expect(kept.some((e) => e.to === "c")).toBe(true);
    expect(impliedEdges([{ from: "a", to: "b" }, { from: "b", to: "c" }])).toEqual([false, false]);
  });
});

describe("the viewer's card sizes and edge paths", () => {
  const shop = parseNestApp(readFileSync(new URL("../examples/nestjs/shop.model.yaml", import.meta.url), "utf8"));
  const orders = appGraph(shop).modules.find((m) => m.name === "OrdersModule");
  // Every letter is 7 pixels wide, so the sizes below can be worked out by hand.
  const sizes = sizer((text) => text.length * 7);
  const member = (name: string) => {
    const found = orders?.members.find((m) => m.node.text?.Name === name);
    if (!found) throw new Error(`no member ${name}`);
    return found;
  };

  it("sizes a card from its text alone, before anything is drawn", () => {
    expect(sizes.member(member("OrdersService"), false)).toEqual({ width: 12 + 16 + 8 + (13 * 7 + 1) + 8 + (6 + 5 * 7 + 1 + 3 + 6) + 12 + 3, height: DIM.card });
    // A reference is as tall as a provider, so the two line up in a column.
    expect(sizes.member(member("AuthService"), false).height).toBe(DIM.card);
  });

  it("makes an unfolded controller as tall as its routes and as wide as its widest row", () => {
    const controller = member("OrdersController");
    const folded = sizes.member(controller, false);
    const open = sizes.member(controller, true);
    expect(folded.height).toBe(DIM.controllerHeader + DIM.border);
    expect(open.height).toBe(DIM.controllerHeader + DIM.routesPad * 2 + DIM.routeRow * 5 + DIM.border);
    // The DELETE route carries three badges, so it is the widest thing in the card.
    expect(open.width).toBeGreaterThan(folded.width);
  });

  it("gives a folded module room for its name, its type and its counts", () => {
    const [app, auth] = appGraph(shop).modules;
    if (!app || !auth) throw new Error("the Shop example lost its modules");
    expect(sizes.moduleHeader(app)).toEqual({ width: DIM.moduleMinWidth, height: DIM.moduleHeader + DIM.border });
    expect(sizes.moduleHeader(auth).width).toBeGreaterThan(DIM.moduleMinWidth);
  });

  it("rounds the corners of a route and leaves a straight one alone", () => {
    expect(roundedPieces([{ x: 0, y: 0 }, { x: 100, y: 0 }])).toEqual([{ d: "M0,0 L100,0", offset: 0 }]);
    // One piece per straight run and per corner, each starting where the one before ended.
    const turn = roundedPieces([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 40 }], 6);
    expect(turn.map((piece) => piece.d)).toEqual(["M0,0 L44,0", "M44,0 Q50,0 50,6", "M50,6 L50,40"]);
    // And each knows how far along the route it starts, so dashes carry on across pieces.
    expect(turn.map((piece) => piece.offset)).toEqual([0, 44, expect.closeTo(54.24, 1)]);
    // A corner too close to its neighbours gets a smaller radius, never an overshoot.
    expect(roundedPieces([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 40 }], 6).map((piece) => piece.d)).toEqual(["M0,0 L2,0", "M2,0 Q4,0 4,2", "M4,2 L4,40"]);
    expect(roundedPieces([{ x: 0, y: 0 }])).toEqual([]);
  });
});

describe("helpers", () => {
  it("joins paths the way Nest does", () => {
    expect(joinPath("", "")).toBe("/");
    expect(joinPath("cats", ":id")).toBe("/cats/:id");
    expect(joinPath("/api/", "/cats")).toBe("/api/cats");
  });

  it("puts everything to the right of whatever depends on it, and survives a cycle", () => {
    const deps: Record<string, string[]> = { a: ["b", "c"], b: ["c"], c: [], d: [] };
    expect(columns(["a", "b", "c", "d"], (id) => deps[id] ?? [])).toEqual([["a", "d"], ["b"], ["c"]]);
    expect(columns(["a", "b", "c", "d"], (id) => deps[id] ?? [], (id) => (id === "d" ? 1 : 0))).toEqual([["a"], ["b", "d"], ["c"]]);
    // In a column, things follow the order of what depends on them: q before p, because c (which needs q) is above d.
    const crossing: Record<string, string[]> = { a: ["c", "d"], c: ["q"], d: ["p"] };
    expect(columns(["a", "c", "d", "p", "q"], (id) => crossing[id] ?? [])).toEqual([["a"], ["c", "d"], ["q", "p"]]);
    const cycle: Record<string, string[]> = { x: ["y"], y: ["x"] };
    expect(columns(["x", "y"], (id) => cycle[id] ?? []).flat().sort()).toEqual(["x", "y"]);
  });
});
