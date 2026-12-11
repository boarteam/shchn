import { SystemModelError } from "../../../src/core/system/model";
import { type ExtractedElement, type ExtractedRelation, type Extraction, ID } from "./fragment";

// The compose extractor: a Compose project's networks, services and named
// volumes, and who starts after whom and who mounts what. It reads what Docker
// prints for the file,
//
//   docker compose -f <file> --profile '*' config --no-interpolate --no-path-resolution --format json
//
// so that anchors, merge keys, `extends` and the short syntaxes are Docker's to
// resolve, and this reads one canonical form. Every profile is on ('*'), so a
// service that only a profile starts is in the model too. Variables are left as
// written: an installation's values (its addresses, versions, secrets) are not
// the model's, and one without a value would stop Compose.
//
// Two things are resolved here all the same:
//   - an image's name, from the env files the configuration names (a registry
//     prefix such as ${IMAGE_PREFIX:-} is dropped, the tag too), so that the
//     model can say what runs and the few known images can say their technology;
//   - a named volume's source, from the file's own defaults only: in
//     ${DB_DATA:-db-data}, db-data. An installation may put the data on a disk
//     instead; the model draws what the file says when nothing else is given.
//
// What Compose cannot say is left to the hand fragment: titles, states, and
// what a service calls.

/** Known images, by the last part of their repository, and what each says. Kept small on purpose. */
const IMAGES: Record<string, { tech?: string; database?: true }> = {
  postgres: { tech: "postgresql", database: true },
  mysql: { tech: "mysql", database: true },
  mariadb: { database: true },
  mongo: { database: true },
  redis: { tech: "redis" },
  nginx: { tech: "nginx" },
  traefik: { tech: "traefik" },
};

export interface ComposeSettings {
  /** The compose file, relative to the project's root: the sources say it. */
  file: string;
  /** The env files' variables, merged in order; used for image names only. */
  env?: Record<string, string>;
  /** The env files' names, relative to the root, for `read`. */
  envFiles?: string[];
}

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => typeof v === "object" && v !== null && !Array.isArray(v);
const dictOf = (v: unknown): Dict => (isDict(v) ? v : {});

/** The compose project as a fragment of the model, from `docker compose config --format json`. */
export function composeFragment(config: unknown, settings: ComposeSettings): Extraction {
  const { file } = settings;
  const env = settings.env ?? {};
  if (!isDict(config) || !isDict(config.services)) throw new SystemModelError(`${file}: docker compose config printed no services`);
  const notes: string[] = [];
  const elements: ExtractedElement[] = [];
  const relations: ExtractedRelation[] = [];
  const checked = (name: string, at: string): string => {
    if (!ID.test(name)) throw new SystemModelError(`${file}: ${at}: "${name}" cannot name an element of the model: lower-case letters, digits, dots, dashes and underscores`);
    return name;
  };

  for (const name of Object.keys(dictOf(config.networks))) {
    elements.push({ id: checked(name, `networks.${name}`), kind: "zone", type: "network", source: `${file}: networks.${name}` });
  }

  const volumes = new Set(Object.keys(dictOf(config.volumes)));

  for (const [name, raw] of Object.entries(config.services)) {
    const at = `services.${name}`;
    const service = dictOf(raw);
    const id = checked(name, at);
    const image = typeof service.image === "string" ? imageName(service.image, env) : undefined;
    if (typeof service.image === "string" && image === undefined) {
      notes.push(`${file}: ${at}.image: ${service.image} needs a value the env files do not give; written without an image`);
    }
    const known = image === undefined ? undefined : IMAGES[image.split("/").at(-1) ?? ""];

    const element: ExtractedElement = known?.database ? { id, kind: "store", type: "database" } : { id, kind: "service" };
    const networks = Object.keys(dictOf(service.networks));
    if (networks.length === 1 && networks[0]) element.in = networks[0];
    if (element.kind === "service") element.runs = service.restart === undefined || service.restart === "no" ? "one-shot" : "always";
    const profiles = Array.isArray(service.profiles) ? service.profiles.filter((p): p is string => typeof p === "string") : [];
    if (profiles[0]) element.profile = profiles[0];
    if (image) element.image = image;
    if (known?.tech) element.tech = known.tech;
    if (hasHealthcheck(service.healthcheck)) element.healthcheck = true;
    const ports = (Array.isArray(service.ports) ? service.ports : []).map(published).filter((p): p is string => p !== undefined);
    if (ports.length > 0) element.ports = ports;
    element.source = `${file}: ${at}`;
    elements.push(element);

    // depends_on is a mapping in Docker's canonical form; a list is read too
    const dependsOn = Array.isArray(service.depends_on) ? service.depends_on : Object.keys(dictOf(service.depends_on));
    for (const dependency of dependsOn) {
      if (typeof dependency !== "string") continue;
      relations.push({ from: id, to: checked(dependency, `${at}.depends_on`), kind: "starts-after", source: `${file}: ${at}.depends_on` });
    }

    for (const mount of Array.isArray(service.volumes) ? service.volumes : []) {
      if (!isDict(mount) || mount.type !== "volume" || typeof mount.source !== "string") continue;
      // The file's own defaults only, not the env files: see the top of this file
      const source = interpolate(mount.source, {});
      if (!volumes.has(source)) continue;
      const kind = mount.read_only === true ? "reads" : "writes";
      if (relations.some((r) => r.from === id && r.to === source && r.kind === kind)) continue;
      relations.push({ from: id, to: source, kind, source: `${file}: ${at}.volumes` });
    }
  }

  for (const name of volumes) {
    elements.push({ id: checked(name, `volumes.${name}`), kind: "store", type: "volume", source: `${file}: volumes.${name}` });
  }

  return { fragment: { writer: "compose", read: [file, ...(settings.envFiles ?? [])], elements, relations }, notes };
}

function hasHealthcheck(raw: unknown): boolean {
  if (!isDict(raw) || raw.disable === true) return false;
  return !(Array.isArray(raw.test) && raw.test[0] === "NONE");
}

/**
 * A published port as "<published>:<target>", as written: "${HTTP_PORT:-8080}:8080".
 * A port Docker could not read without interpolating stays in the short form, a
 * string, and its host address is dropped; one with no published port is just its
 * target, which the host publishes on a port of its choosing.
 */
export function published(port: unknown): string | undefined {
  if (typeof port === "string" || typeof port === "number") {
    const parts = splitOutside(String(port), ":");
    return parts.length >= 2 ? parts.slice(-2).join(":") : String(port);
  }
  if (!isDict(port) || port.target === undefined) return undefined;
  const protocol = typeof port.protocol === "string" && port.protocol !== "tcp" ? `/${port.protocol}` : "";
  const target = `${String(port.target)}${protocol}`;
  return port.published === undefined || port.published === "" ? target : `${String(port.published)}:${target}`;
}

/** Splits on `separator` outside ${...} and [...] (an IPv6 address). */
function splitOutside(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if ((c === "$" && text[i + 1] === "{") || c === "[") {
      depth++;
      if (c === "$") i++;
    } else if ((c === "}" || c === "]") && depth > 0) depth--;
    else if (c === separator && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

// ---------- variables ----------

/** Stands for a variable with no value and no default, until the caller decides what that means. */
const UNSET = "\u{E000}";

/**
 * Fills a value the way Compose does: ${VAR}, $VAR, ${VAR:-default}, ${VAR-default},
 * ${VAR:?error}, ${VAR?error}, ${VAR:+other}, ${VAR+other} and $$. A variable `env`
 * does not give is not taken to be empty, as Compose would: it may be given where
 * the extractor cannot see (the shell that runs Compose), so it becomes `unset`.
 */
export function interpolate(text: string, env: Record<string, string>, unset = UNSET): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c !== "$") {
      out += c;
      continue;
    }
    const next = text[i + 1];
    if (next === "$") {
      out += "$";
      i++;
    } else if (next === "{") {
      const end = closingBrace(text, i + 1);
      if (end < 0) {
        out += text.slice(i);
        break;
      }
      out += substitute(text.slice(i + 2, end), env, unset);
      i = end;
    } else {
      const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(i + 1))?.[0];
      if (!name) {
        out += c;
        continue;
      }
      out += env[name] ?? unset;
      i += name.length;
    }
  }
  return out;
}

/** The index of the } that closes the { at `open`, past any ${...} inside it; -1 when there is none. */
function closingBrace(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

function substitute(inner: string, env: Record<string, string>, unset: string): string {
  const m = /^([A-Za-z_][A-Za-z0-9_]*)(?:(:?[-?+])([\s\S]*))?$/.exec(inner);
  if (!m) return unset;
  const [, name = "", operator, argument = ""] = m;
  const value = env[name];
  const given = operator?.startsWith(":") ? value !== undefined && value !== "" : value !== undefined;
  switch (operator?.slice(-1)) {
    case "-":
      return given ? (value ?? "") : interpolate(argument, env, unset);
    case "+":
      return given ? interpolate(argument, env, unset) : "";
    default:
      // ${VAR} and ${VAR:?error}: the value, or nothing the extractor can know
      return given ? (value ?? "") : unset;
  }
}

/** How long the variable reference that `text` starts with is: ${...} or $NAME; 0 when it starts with none. */
function leadingVariable(text: string): number {
  if (text.startsWith("${")) return closingBrace(text, 1) + 1;
  return text.startsWith("$") ? (/^\$[A-Za-z_][A-Za-z0-9_]*/.exec(text)?.[0].length ?? 0) : 0;
}

// ---------- images ----------

/**
 * The repository an image reference names, without its registry, a prefix
 * variable or its tag: `${IMAGE_PREFIX:-}shop-api:${VERSION}` is shop-api, and
 * `${DB_IMAGE:-postgres:17}` is postgres. Undefined when it is all variables
 * the env does not give.
 */
export function imageName(image: string, env: Record<string, string>): string | undefined {
  let rest = image;
  // A variable the name follows is a prefix: a registry path ("ghcr.io/owner/"), or
  // nothing. Where the image comes from is an installation's, so it is dropped; a
  // prefix that is part of the name ("shop-") is kept.
  const lead = leadingVariable(image);
  if (lead > 0 && lead < image.length) {
    const prefix = interpolate(image.slice(0, lead), env);
    rest = image.slice(lead);
    if (prefix !== "" && !prefix.includes(UNSET) && !prefix.endsWith("/")) rest = prefix + rest;
  }
  const name = repository(interpolate(rest, env));
  if (!name.includes(UNSET)) return name || undefined;
  // Some of the name itself has no value: what is written around the variables is the best name there is
  return repository(interpolate(rest, env, "")).replace(/^[-_.]+|[-_.]+$/g, "") || undefined;
}

/** `registry.example.com:5000/shop/api:1.2@sha256:…` → shop/api. */
function repository(reference: string): string {
  let r = reference.replace(/@.*$/, "");
  const colon = r.lastIndexOf(":");
  if (colon > r.lastIndexOf("/")) r = r.slice(0, colon);
  const parts = r.split("/").filter((p) => p !== "");
  if (parts.length > 1 && /[.:]|^localhost$/.test(parts[0] ?? "")) parts.shift();
  return parts.join("/");
}

/** An env file's variables: NAME=value lines, `export` allowed, quotes taken off, # comments skipped. */
export function parseEnvFile(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    const [, name = "", raw = ""] = m;
    const quoted = /^(["'])([\s\S]*)\1$/.exec(raw);
    env[name] = quoted ? (quoted[2] ?? "") : raw.replace(/\s+#.*$/, "");
  }
  return env;
}
