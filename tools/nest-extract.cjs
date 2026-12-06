#!/usr/bin/env node
// Writes a NestJS application as an application model (the YAML that
// src/core/nest/model.ts reads), by asking Nest itself.
//
//   node tools/nest-extract.cjs <app dir>
//       every application listed in <app dir>/.shchn/config.yaml, each into its model file there
//   node tools/nest-extract.cjs <app dir> <module file>#<export> [--name <name>] [--out <file>]
//       one application; to standard output unless --out is given
//
// <app dir> is the package that holds the application (where its package.json and
// tsconfig.json are). A project's .shchn/config.yaml lists its applications:
//
//   apps:
//     - name: Shop API
//       module: src/app.module.ts#AppModule    # the root module: file#export
//       model: api.model.yaml                  # written next to config.yaml
//
// It loads the root module with the application's own packages and creates the
// application in Nest's preview mode: Nest builds the module graph but creates
// no provider or controller, so nothing connects to a database or opens a port.
// Controllers, routes, enhancers and constructor parameters are then read from
// the same decorator metadata Nest's router uses. Middleware comes from running
// each module's configure() against a recorder.
//
// What it cannot see: anything set up in the bootstrap file rather than in a
// module (app.useGlobalPipes(...), app.use(...)); add those to the model by hand.
// Modules from node_modules are listed by name only, without their insides.

const path = require("node:path");
const fs = require("node:fs");
const { createRequire } = require("node:module");

function fail(message) {
  console.error(message);
  process.exit(1);
}

const args = process.argv.slice(2);
const options = {};
const positional = [];
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === "--name" || arg === "--out") options[arg.slice(2)] = args[++i];
  else positional.push(arg);
}
const USAGE = "Usage: nest-extract <app dir> [<module file>#<export> [--name <name>] [--out <file>]]";
if (positional.length < 1 || positional.length > 2) fail(USAGE);
const appDir = path.resolve(positional[0]);
if (!fs.existsSync(path.join(appDir, "package.json"))) fail(`${appDir} has no package.json`);

if (positional.length === 1) {
  // Each application is loaded in a process of its own, so one cannot affect the next.
  const configFile = path.join(appDir, ".shchn", "config.yaml");
  if (!fs.existsSync(configFile)) fail(`${configFile} not found. Create it, or name the root module: ${USAGE}`);
  const config = require("yaml").parse(fs.readFileSync(configFile, "utf8")) || {};
  const apps = Array.isArray(config.apps) ? config.apps : [];
  if (apps.length === 0) fail(`${configFile} lists no apps.`);
  let failed = 0;
  for (const [i, app] of apps.entries()) {
    if (!app || typeof app.module !== "string" || !app.module.includes("#") || typeof app.model !== "string") {
      fail(`${configFile}: apps[${i}] needs "module" (file#export) and "model" (a file name).`);
    }
    const childArgs = [__filename, appDir, app.module, "--out", path.join(".shchn", app.model)];
    if (typeof app.name === "string") childArgs.push("--name", app.name);
    const result = require("node:child_process").spawnSync(process.execPath, childArgs, { stdio: "inherit" });
    if (result.status !== 0) failed++;
  }
  process.exit(failed ? 1 : 0);
}

if (!positional[1].includes("#")) fail(USAGE);
const [moduleFile, exportName] = positional[1].split("#");

// Everything Nest-related is loaded through the application's own node_modules,
// so the decorators and this script share one copy of @nestjs/core and reflect-metadata.
const appRequire = createRequire(path.join(appDir, "package.json"));
process.chdir(appDir);

if (moduleFile.endsWith(".ts")) {
  try {
    appRequire("ts-node").register({ transpileOnly: true, project: path.join(appDir, "tsconfig.json") });
  } catch (error) {
    fail(`The root module is TypeScript, but ts-node could not be loaded from ${appDir}: ${error.message}`);
  }
  try {
    const tsconfigPaths = appRequire("tsconfig-paths");
    const config = tsconfigPaths.loadConfig(appDir);
    if (config.resultType === "success") tsconfigPaths.register({ baseUrl: config.absoluteBaseUrl, paths: config.paths });
  } catch {
    // No path aliases to resolve.
  }
}
appRequire("reflect-metadata");

const notes = [];

// A checkout whose node_modules lags behind package.json cannot be loaded at all.
// A dependency that is declared but not installed gets a stand-in that accepts any
// use, so the graph can still be read; what was built from it at load time is missing.
const declared = Object.keys(appRequire("./package.json").dependencies || {});
const notInstalled = declared.filter((name) => {
  try {
    appRequire.resolve(`${name}/package.json`);
    return false;
  } catch {
    try {
      appRequire.resolve(name);
      return false;
    } catch (error) {
      return error.code === "MODULE_NOT_FOUND";
    }
  }
});
if (notInstalled.length) {
  const Module = require("node:module");
  const standIn = () => {
    const proxy = new Proxy(function missingDependency() {}, {
      get: (target, key) => (key === "prototype" ? target.prototype : key === "__esModule" || key === "then" || typeof key === "symbol" ? undefined : proxy),
      apply: () => proxy,
      construct: () => proxy,
    });
    return proxy;
  };
  const load = Module._load;
  const used = new Set();
  Module._load = function (request, ...rest) {
    const name = notInstalled.find((dep) => request === dep || request.startsWith(`${dep}/`));
    if (!name) return load.call(this, request, ...rest);
    if (!used.has(name)) {
      used.add(name);
      notes.push(`${name} is in package.json but not installed; a stand-in was loaded instead. Run the install and extract again to be sure nothing is missing.`);
    }
    return standIn();
  };
}

const INTERNAL_MODULES = new Set(["InternalCoreModule"]);
const INTERNAL_PROVIDERS = new Set(["ModuleRef", "ApplicationConfig"]);
const NOT_INJECTED = new Set(["Object", "Function", "String", "Number", "Boolean", "Array", "Promise", "Symbol", "Date", "Map", "Set"]);
const GLOBAL_ENHANCERS = [
  ["APP_GUARD", "guards"],
  ["APP_INTERCEPTOR", "interceptors"],
  ["APP_PIPE", "pipes"],
  ["APP_FILTER", "filters"],
];
const ENHANCER_METADATA = [
  ["guards", "__guards__"],
  ["interceptors", "__interceptors__"],
  ["pipes", "__pipes__"],
  ["filters", "__exceptionFilters__"],
];
const MODEL_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

const unique = (items) => [...new Set(items)];

function tokenName(token) {
  if (token === null || token === undefined) return null;
  if (typeof token === "function") return className(token);
  if (typeof token === "symbol") return token.description || token.toString();
  if (typeof token === "object" && typeof token.forwardRef === "function") return tokenName(token.forwardRef());
  return String(token);
}

/**
 * A class's name as written in its source. Nest's mixin() replaces `name` with a
 * random id (guards made by a factory, such as AuthGuard("jwt")), but the source keeps it.
 */
function className(cls) {
  if (typeof cls !== "function") return null;
  const written = /^class\s+([A-Za-z_$][\w$]*)/.exec(Function.prototype.toString.call(cls));
  return (written && written[1]) || cls.name || null;
}

function enhancerNames(target, key) {
  const list = Reflect.getMetadata(key, target) || [];
  return list
    .map((e) => (typeof e === "function" ? className(e) : e && e.constructor ? className(e.constructor) : null) || "(anonymous)")
    .filter(Boolean);
}

function bindingsOf(target) {
  const bound = {};
  for (const [key, metadataKey] of ENHANCER_METADATA) {
    const names = enhancerNames(target, metadataKey);
    if (names.length) bound[key] = names;
  }
  return bound;
}

/** What Nest would inject into a class: constructor parameters, then decorated properties. */
function classInjects(cls) {
  const names = (Reflect.getMetadata("design:paramtypes", cls) || []).map(tokenName);
  for (const { index, param } of Reflect.getMetadata("self:paramtypes", cls) || []) names[index] = tokenName(param);
  for (const { type } of Reflect.getMetadata("self:properties_metadata", cls) || []) names.push(tokenName(type));
  return unique(names.filter((n) => n && !NOT_INJECTED.has(n)));
}

const trimPath = (p) => String(p).replace(/^\/+|\/+$/g, "");

async function main() {
  const { NestFactory, MetadataScanner } = appRequire("@nestjs/core");
  const { RequestMethod } = appRequire("@nestjs/common");

  const rootModule = appRequire(path.resolve(appDir, moduleFile))[exportName];
  if (typeof rootModule !== "function") fail(`${moduleFile} does not export a class named ${exportName}`);

  const app = await NestFactory.createApplicationContext(rootModule, { preview: true, abortOnError: false, logger: false });
  const container = app.container;
  if (!container || typeof container.getModules !== "function") fail("This version of @nestjs/core does not expose its module container.");

  // Classes that come from the application's own files; everything else is a library.
  const own = new Set();
  for (const [file, loaded] of Object.entries(require.cache)) {
    if (!file.startsWith(appDir + path.sep) || file.includes(`${path.sep}node_modules${path.sep}`)) continue;
    const exported = loaded && loaded.exports;
    if (!exported || typeof exported !== "object") continue;
    for (const value of Object.values(exported)) if (typeof value === "function") own.add(value);
  }

  const scanner = new MetadataScanner();
  const app_ = { guards: [], interceptors: [], pipes: [], filters: [], middleware: [] };
  const byName = new Map();
  const controllerByClass = new Map();
  let skippedRoutes = 0;

  function controllerOf(wrapper) {
    const cls = wrapper.metatype;
    const paths = [Reflect.getMetadata("path", cls)].flat().filter((p) => p !== undefined);
    if (paths.length > 1) notes.push(`${cls.name} is mounted at ${paths.length} paths; only "${paths[0]}" is in the model.`);
    const routes = [];
    for (const methodName of scanner.getAllMethodNames(cls.prototype)) {
      const handler = cls.prototype[methodName];
      const routePath = Reflect.getMetadata("path", handler);
      if (routePath === undefined) continue;
      const method = RequestMethod[Reflect.getMetadata("method", handler)];
      if (!MODEL_METHODS.has(method)) {
        skippedRoutes++;
        continue;
      }
      for (const p of [routePath].flat()) {
        routes.push({ method, path: trimPath(p), handler: methodName, ...bindingsOf(handler) });
      }
    }
    return { cls, name: cls.name, path: trimPath(paths[0] ?? ""), injects: classInjects(cls), ...bindingsOf(cls), routes };
  }

  function providerOf(wrapper) {
    const name = tokenName(wrapper.token) || wrapper.name;
    if (wrapper.isAlias) return { name, kind: "alias", injects: unique((wrapper.inject || []).map(tokenName).filter(Boolean)) };
    if (Array.isArray(wrapper.inject)) return { name, kind: "factory", injects: unique(wrapper.inject.map((t) => tokenName(t && t.token !== undefined ? t.token : t)).filter(Boolean)) };
    if (!wrapper.metatype) return { name, kind: "value", injects: [] };
    return { name, kind: "class", injects: classInjects(wrapper.metatype) };
  }

  // The root module first, then what it imports, and so on outwards.
  const everyModule = [...container.getModules().values()].filter((m) => !INTERNAL_MODULES.has(m.metatype.name));
  const modules = everyModule.filter((m) => m.metatype === rootModule);
  for (let i = 0; i < modules.length; i++) {
    for (const imported of modules[i].imports) {
      if (!INTERNAL_MODULES.has(imported.metatype.name) && !modules.includes(imported)) modules.push(imported);
    }
  }
  for (const m of everyModule) if (!modules.includes(m)) modules.push(m);
  for (const mod of modules) {
    const name = mod.metatype.name;
    const isOwn = own.has(mod.metatype);
    const dynamicMetadata = container.dynamicModulesMetadata && container.dynamicModulesMetadata.get(mod.token);
    const entry = byName.get(name) || { name, own: isOwn, global: false, dynamic: false, instances: 0, imports: [], exports: [], controllers: [], providers: [], classes: new Set() };
    byName.set(name, entry);
    entry.instances++;
    entry.global = entry.global || Boolean(mod.isGlobal);
    entry.dynamic = entry.dynamic || Boolean(dynamicMetadata && Object.keys(dynamicMetadata).length > 0);
    // Nest also links every global module to every module. Keep a global module
    // among the imports only where the module names it itself.
    const declared = new Set();
    for (const item of [...(Reflect.getMetadata("imports", mod.metatype) || []), ...((dynamicMetadata && dynamicMetadata.imports) || [])]) {
      let resolved = item && typeof item.then === "function" ? await item.catch(() => null) : item;
      if (resolved && typeof resolved.forwardRef === "function") resolved = resolved.forwardRef();
      if (resolved && typeof resolved.then === "function") resolved = await resolved.catch(() => null);
      const cls = resolved && typeof resolved === "object" ? resolved.module : resolved;
      if (typeof cls === "function") declared.add(cls.name);
    }
    for (const imported of mod.imports) {
      const importedName = imported.metatype.name;
      if (INTERNAL_MODULES.has(importedName) || importedName === name || entry.imports.includes(importedName)) continue;
      if (imported.isGlobal && !declared.has(importedName)) continue;
      entry.imports.push(importedName);
    }

    // A request-scoped enhancer is kept among the module's injectables, not its providers.
    for (const wrapper of [...mod.providers.values(), ...mod.injectables.values()]) {
      const token = wrapper.token;
      if (token === mod.metatype || INTERNAL_PROVIDERS.has(wrapper.name)) continue;
      const globalKind = typeof token === "string" && GLOBAL_ENHANCERS.find(([prefix]) => token.startsWith(`${prefix} (UUID:`));
      if (globalKind) {
        const enhancer = (wrapper.metatype && !Array.isArray(wrapper.inject) && className(wrapper.metatype)) || `(${globalKind[0]} from ${name})`;
        if (!app_[globalKind[1]].includes(enhancer)) app_[globalKind[1]].push(enhancer);
        continue;
      }
      if (!isOwn || !mod.providers.has(token)) continue;
      const provider = providerOf(wrapper);
      if (!entry.providers.some((p) => p.name === provider.name)) entry.providers.push(provider);
    }
    for (const exported of mod.exports) {
      const exportedName = tokenName(exported);
      if (exportedName && !entry.exports.includes(exportedName)) entry.exports.push(exportedName);
    }
    for (const wrapper of mod.controllers.values()) {
      if (!wrapper.metatype || entry.classes.has(wrapper.metatype)) continue;
      entry.classes.add(wrapper.metatype);
      const controller = controllerOf(wrapper);
      controllerByClass.set(wrapper.metatype, controller);
      entry.controllers.push(controller);
    }
  }

  // Middleware: run each module's configure() against a recorder, then put every
  // middleware on what its forRoutes() names.
  const allControllers = [...byName.values()].flatMap((m) => m.controllers);
  const fullPath = (c, r) => `/${[c.path, r.path].filter(Boolean).join("/")}`;
  const add = (target, name) => {
    target.middleware = target.middleware || [];
    if (!target.middleware.includes(name)) target.middleware.push(name);
  };
  for (const mod of modules) {
    const configure = mod.metatype.prototype && mod.metatype.prototype.configure;
    if (typeof configure !== "function") continue;
    const applied = [];
    const consumer = {
      apply(...middleware) {
        const record = { names: middleware.flat().map((m) => (typeof m === "function" ? className(m) || "(function)" : "(function)")), routes: [] };
        applied.push(record);
        const chain = { exclude: () => chain, forRoutes: (...routes) => { record.routes.push(...routes.flat()); return consumer; } };
        return chain;
      },
    };
    try {
      configure.call(Object.create(mod.metatype.prototype), consumer);
    } catch (error) {
      notes.push(`${mod.metatype.name}.configure() could not be read (${error.message}); its middleware is not in the model.`);
      continue;
    }
    for (const { names, routes } of applied) {
      for (const route of routes) {
        const targets = [];
        if (typeof route === "function") {
          const controller = controllerByClass.get(route);
          if (controller) targets.push(controller);
        } else {
          const wanted = typeof route === "string" ? { path: route } : route;
          const wantedMethod = wanted.method === undefined ? "ALL" : RequestMethod[wanted.method];
          if (wantedMethod !== "ALL" && !MODEL_METHODS.has(wantedMethod)) continue;
          const segments = trimPath(wanted.path).split("/").filter(Boolean);
          const isWildcard = (segment) => /^(\*\w*|\{\*\w*\}|\(\.\*\))$/.test(segment);
          if (segments.every(isWildcard) && wantedMethod === "ALL") targets.push(app_);
          else {
            const pattern = new RegExp(`^/${segments.map((s) => (isWildcard(s) ? ".+" : s.startsWith(":") ? "[^/]+" : s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("/")}$`);
            for (const c of allControllers) {
              for (const r of c.routes) {
                if (pattern.test(fullPath(c, r)) && (wantedMethod === "ALL" || wantedMethod === r.method)) targets.push(r);
              }
            }
          }
        }
        if (targets.length === 0) notes.push(`${mod.metatype.name} applies ${names.join(", ")} to ${typeof route === "function" ? route.name : JSON.stringify(route)}, which matches nothing in the model.`);
        for (const target of targets) for (const name of names) add(target, name);
      }
    }
  }

  if (skippedRoutes) notes.push(`${skippedRoutes} route(s) use a method other than GET, POST, PUT, PATCH or DELETE and are left out.`);
  const repeated = [...byName.values()].filter((m) => m.own && m.instances > 1);
  if (repeated.length) {
    notes.push(`Nest holds more than one instance of ${repeated.length} module(s), because they are imported both bare and through a factory such as forRoot(). Each is one entry here, with everything its instances have: ${repeated.map((m) => `${m.name} ×${m.instances}`).join(", ")}.`);
  }

  // ---------- YAML ----------
  const q = (s) => (/^[A-Za-z_][\w.$-]*$/.test(s) && !/^(true|false|null|yes|no|on|off|~)$/i.test(s) ? s : JSON.stringify(s));
  const flow = (items) => `[${items.map(q).join(", ")}]`;
  const BINDING_KEYS = ["middleware", "guards", "interceptors", "pipes", "filters"];
  const lines = [];
  const title = options.name || exportName.replace(/Module$/, "");
  lines.push(`# ${title}: a NestJS application model, in the format of shchn (https://github.com/boarteam/shchn).`);
  lines.push(`# Written by nest-extract from ${moduleFile}#${exportName}. Regenerate it rather than editing by hand.`);
  for (const note of notes) lines.push(`# Note: ${note}`);
  lines.push(`name: ${q(title)}`);
  const globals = BINDING_KEYS.filter((k) => app_[k] && app_[k].length);
  if (globals.length) {
    lines.push("", "# Bound for the whole application.");
    for (const key of globals) lines.push(`${key}: ${flow(app_[key])}`);
  }
  lines.push("", "modules:");
  for (const m of byName.values()) {
    lines.push(`  - name: ${q(m.name)}`);
    if (m.global) lines.push("    global: true");
    if (m.dynamic) lines.push("    dynamic: true");
    if (m.imports.length) lines.push(`    imports: ${flow(m.imports)}`);
    if (m.own && m.exports.length) lines.push(`    exports: ${flow(m.exports)}`);
    if (m.controllers.length) {
      lines.push("    controllers:");
      for (const c of m.controllers) {
        lines.push(`      - name: ${q(c.name)}`);
        if (c.path) lines.push(`        path: ${q(c.path)}`);
        if (c.injects.length) lines.push(`        injects: ${flow(c.injects)}`);
        for (const key of BINDING_KEYS) if (c[key] && c[key].length) lines.push(`        ${key}: ${flow(c[key])}`);
        if (c.routes.length) {
          lines.push("        routes:");
          for (const r of c.routes) {
            const parts = [`method: ${r.method}`];
            if (r.path) parts.push(`path: ${q(r.path)}`);
            parts.push(`handler: ${q(r.handler)}`);
            for (const key of BINDING_KEYS) if (r[key] && r[key].length) parts.push(`${key}: ${flow(r[key])}`);
            lines.push(`          - { ${parts.join(", ")} }`);
          }
        }
      }
    }
    if (m.providers.length) {
      lines.push("    providers:");
      for (const p of m.providers) {
        const parts = [`name: ${q(p.name)}`];
        if (p.kind !== "class") parts.push(`kind: ${p.kind}`);
        if (p.injects.length) parts.push(`injects: ${flow(p.injects)}`);
        lines.push(parts.length === 1 ? `      - ${q(p.name)}` : `      - { ${parts.join(", ")} }`);
      }
    }
    lines.push("");
  }
  const yaml = lines.join("\n");

  const all = [...byName.values()];
  const summary = {
    modules: all.length,
    ownModules: all.filter((m) => m.own).length,
    controllers: allControllers.length,
    routes: allControllers.reduce((n, c) => n + c.routes.length, 0),
    providers: all.reduce((n, m) => n + m.providers.length, 0),
    global: Object.fromEntries(BINDING_KEYS.map((k) => [k, (app_[k] || []).length])),
    notes: notes.length,
  };
  if (options.out) {
    const out = path.resolve(appDir, options.out);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, yaml);
    console.log(JSON.stringify({ wrote: out, ...summary }, null, 1));
  } else {
    process.stdout.write(yaml);
    console.error(JSON.stringify(summary));
  }
  process.exit(0);
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : String(error));
  process.exit(1);
});
