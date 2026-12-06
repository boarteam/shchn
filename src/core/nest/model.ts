import { parse } from "yaml";

// A NestJS application in Nest's own terms: modules, controllers, routes,
// providers, and what is bound where. Nothing here knows how any of it is drawn;
// scene.ts turns this model into design-system components.
//
// The file format is YAML. By example:
//
//   name: Cats
//   pipes: [ValidationPipe]                # bound for the whole application
//   modules:
//     - name: CatsModule
//       imports: [DatabaseModule]
//       controllers:
//         - name: CatsController
//           path: cats                     # as in @Controller("cats")
//           injects: [CatsService]         # constructor parameters
//           guards: [RolesGuard]           # bound to the controller
//           routes:
//             - { method: GET, path: ":id", handler: findOne, pipes: [ParseIntPipe] }
//       providers:
//         - { name: CatsService, injects: [CatsRepository] }
//         - { name: CATS_OPTIONS, kind: value }
//
// Middleware, guards, interceptors, pipes and filters can be listed on the
// application, a controller or a route: wherever they were bound. Middleware is
// declared in a module's configure(); list it on what its forRoutes() names.

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

/** How a provider is registered: a class (the default), useValue, useFactory or useExisting. */
export const PROVIDER_KINDS = ["class", "value", "factory", "alias"] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];

/** The enhancer lists, in the order a request meets them. */
export const BINDING_KEYS = ["middleware", "guards", "interceptors", "pipes", "filters"] as const;
export type BindingKey = (typeof BINDING_KEYS)[number];

/** Class names of what is bound at one place: the application, a controller or a route. */
export type Bindings = Record<BindingKey, string[]>;

export interface NestRoute extends Bindings {
  method: HttpMethod;
  /** As in the decorator, relative to the controller: "" for `@Get()`, ":id" for `@Get(":id")`. */
  path: string;
  /** The method name, without parentheses. */
  handler: string;
}

export interface NestController extends Bindings {
  name: string;
  /** As in `@Controller("cats")`; "" when it has no prefix. */
  path: string;
  injects: string[];
  routes: NestRoute[];
}

export interface NestProvider {
  /** The class name, or the injection token for value, factory and alias providers. */
  name: string;
  kind: ProviderKind;
  injects: string[];
}

export interface NestModule {
  name: string;
  /** Decorated with `@Global()`. */
  global: boolean;
  /** Configured where it is imported: `forRoot()`, `register()` and their async forms. */
  dynamic: boolean;
  imports: string[];
  exports: string[];
  controllers: NestController[];
  providers: NestProvider[];
}

/** The application; its own bindings are the global ones. */
export interface NestApp extends Bindings {
  name: string;
  modules: NestModule[];
}

export class NestModelError extends Error {}

type Dict = Record<string, unknown>;

function dict(value: unknown, at: string, allowed: readonly string[]): Dict {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new NestModelError(`${at}: expected a mapping`);
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new NestModelError(`${at}: unknown key "${key}". Known keys: ${allowed.join(", ")}`);
  }
  return value as Dict;
}

function name(value: unknown, at: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new NestModelError(`${at}: expected a name`);
  return value;
}

function path(value: unknown, at: string): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new NestModelError(`${at}: expected a path such as "cats" or ":id"`);
  return value;
}

function flag(value: unknown, at: string): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value !== "boolean") throw new NestModelError(`${at}: expected true or false`);
  return value;
}

function list(value: unknown, at: string): unknown[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new NestModelError(`${at}: expected a list`);
  return value;
}

function names(value: unknown, at: string): string[] {
  return list(value, at).map((item, i) => name(item, `${at}[${i}]`));
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], at: string, fallback?: T): T {
  if ((value === undefined || value === null) && fallback !== undefined) return fallback;
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new NestModelError(`${at}: expected one of ${allowed.join(", ")}, got ${JSON.stringify(value)}`);
  }
  return value as T;
}

function unique(items: Array<{ name: string }>, at: string): void {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.name)) throw new NestModelError(`${at}: "${item.name}" is listed twice`);
    seen.add(item.name);
  }
}

function bindings(d: Dict, at: string): Bindings {
  return {
    middleware: names(d.middleware, `${at}.middleware`),
    guards: names(d.guards, `${at}.guards`),
    interceptors: names(d.interceptors, `${at}.interceptors`),
    pipes: names(d.pipes, `${at}.pipes`),
    filters: names(d.filters, `${at}.filters`),
  };
}

function route(value: unknown, at: string): NestRoute {
  const d = dict(value, at, ["method", "path", "handler", ...BINDING_KEYS]);
  return {
    method: oneOf(d.method, HTTP_METHODS, `${at}.method`),
    path: path(d.path, `${at}.path`),
    handler: name(d.handler, `${at}.handler`).replace(/\(\)$/, ""),
    ...bindings(d, at),
  };
}

function controller(value: unknown, at: string): NestController {
  const d = dict(value, at, ["name", "path", "injects", "routes", ...BINDING_KEYS]);
  return {
    name: name(d.name, `${at}.name`),
    path: path(d.path, `${at}.path`),
    injects: names(d.injects, `${at}.injects`),
    routes: list(d.routes, `${at}.routes`).map((r, i) => route(r, `${at}.routes[${i}]`)),
    ...bindings(d, at),
  };
}

function provider(value: unknown, at: string): NestProvider {
  if (typeof value === "string") return { name: name(value, at), kind: "class", injects: [] };
  const d = dict(value, at, ["name", "kind", "injects"]);
  return {
    name: name(d.name, `${at}.name`),
    kind: oneOf(d.kind, PROVIDER_KINDS, `${at}.kind`, "class"),
    injects: names(d.injects, `${at}.injects`),
  };
}

function module(value: unknown, at: string): NestModule {
  const d = dict(value, at, ["name", "global", "dynamic", "imports", "exports", "controllers", "providers"]);
  const controllers = list(d.controllers, `${at}.controllers`).map((c, i) => controller(c, `${at}.controllers[${i}]`));
  const providers = list(d.providers, `${at}.providers`).map((p, i) => provider(p, `${at}.providers[${i}]`));
  unique(controllers, `${at}.controllers`);
  unique(providers, `${at}.providers`);
  return {
    name: name(d.name, `${at}.name`),
    global: flag(d.global, `${at}.global`),
    dynamic: flag(d.dynamic, `${at}.dynamic`),
    imports: names(d.imports, `${at}.imports`),
    exports: names(d.exports, `${at}.exports`),
    controllers,
    providers,
  };
}

/** Reads an application model from YAML (or JSON), checking its shape. Throws `NestModelError` saying where it is wrong. */
export function parseNestApp(text: string): NestApp {
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (error) {
    throw new NestModelError(`not valid YAML: ${error instanceof Error ? error.message : String(error)}`);
  }
  const d = dict(raw, "model", ["name", "modules", ...BINDING_KEYS]);
  const modules = list(d.modules, "modules").map((m, i) => module(m, `modules[${i}]`));
  if (modules.length === 0) throw new NestModelError("modules: expected at least one module");
  unique(modules, "modules");
  return { name: name(d.name, "name"), modules, ...bindings(d, "model") };
}
