import { SystemModelError } from "../../../src/core/system/model";
import { type ExtractedRelation, type Extraction, ID } from "./fragment";

// The proxy extractor: which services a reverse proxy passes requests to, read
// from its nginx configuration. Every `location` with a `proxy_pass` is a call
// from the proxy's service to the host the target names: a literal URL
// (http://api:3000/), an `upstream` block's servers, or a variable a `set` gives
// a fixed value in the location or its server. One relation per host, its
// source every location that reaches it.
//
// The configuration may be a template that the nginx image fills in from the
// container's environment before nginx reads it (`${WEB_HOST}`). The template
// alone cannot say what those are, so the configuration of the extractor gives
// them, under `env`, as the container's environment would (in Compose, the
// service's `environment:`). They are filled in first, as the image does, for
// every name `env` gives; whatever else starts with $ is nginx's own.
//
// A host that comes from the request (a `map` on a header, a capture of the
// path) is not known until a request comes, so its location is left out, with
// a note. A port or a path that does is fine: the call is to the host.

export interface ProxySettings {
  /** The configuration file, relative to the project's root: the sources say it. */
  file: string;
  /** The id of the service the configuration belongs to: every call starts there. */
  service: string;
  /** The values of the template's placeholders, by name. */
  env?: Record<string, string>;
}

export interface NginxDirective {
  name: string;
  args: string[];
  line: number;
  /** The directives inside its { }, when it has a block. */
  block?: NginxDirective[];
}

/** Marks a variable with no fixed value inside a resolved target: name. */
const OPEN = "\u{E000}";
const CLOSE = "\u{E001}";

export function proxyFragment(text: string, settings: ProxySettings): Extraction {
  const { file, service } = settings;
  if (!ID.test(service)) throw new SystemModelError(`proxy: service: "${service}" is not an id of the model`);
  const env = settings.env ?? {};
  const directives = parseNginx(fillTemplate(text, env), file);
  const notes: string[] = [];

  const upstreams = new Map<string, NginxDirective[]>();
  const mapped = new Set<string>();
  walk(directives, (d) => {
    if (d.name === "upstream" && d.block && d.args[0]) upstreams.set(d.args[0].toLowerCase(), d.block.filter((s) => s.name === "server"));
    if (d.name === "map" && d.args[1]?.startsWith("$")) mapped.add(d.args[1].slice(1));
    if (d.name === "include") notes.push(`${file}:${d.line}: include ${d.args.join(" ")} is not read`);
  });

  // host → the locations that pass to it, in the order they are met
  const calls = new Map<string, Array<{ line: number; match: string }>>();
  const call = (host: string, line: number, match: string): void => {
    const list = calls.get(host) ?? [];
    list.push({ line, match });
    calls.set(host, list);
  };

  walk(directives, (server) => {
    if (server.name !== "server" || !server.block) return;
    const visit = (location: NginxDirective, scopes: NginxDirective[][]): void => {
      const block = location.block ?? [];
      const chain = [block, ...scopes];
      const match = location.args.join(" ");
      const at = `${file}:${location.line} location ${match}`;
      for (const pass of passesIn(block)) {
        const raw = pass.args.join(" ");
        const target = expand(raw, chain, new Set());
        const host = hostOf(target);
        if (host === undefined || host.includes(OPEN)) {
          const why = unresolvedNames(host ?? target).map((name) => (mapped.has(name) ? `$${name}, which a map sets from the request` : `$${name}, which has no fixed value here`));
          notes.push(`${at}: proxy_pass ${raw} left out: its host comes from ${why.join(" and ") || "something that is not a URL"}`);
          continue;
        }
        const servers = upstreams.get(host.toLowerCase());
        const hosts = servers ? servers.map((s) => ({ host: s.args[0] ?? "", at: `${file}:${s.line} upstream ${host}` })) : [{ host, at }];
        for (const h of hosts) {
          if (h.host.startsWith("unix:")) {
            notes.push(`${h.at}: ${h.host} is a socket on the proxy's own machine, not a service; left out`);
            continue;
          }
          const name = h.host.replace(/:\d+$/, "").toLowerCase();
          if (!ID.test(name)) {
            notes.push(`${h.at}: "${name}" cannot be an id of the model; left out`);
            continue;
          }
          call(name, location.line, match);
        }
      }
      for (const inner of block) if (inner.name === "location" && inner.block) visit(inner, chain);
    };
    for (const d of server.block) if (d.name === "location" && d.block) visit(d, [server.block]);
  });

  const relations: ExtractedRelation[] = [...calls].map(([to, locations]) => ({
    from: service,
    to,
    kind: "calls",
    source: locations.map((l, i) => `${i === 0 ? file : ""}:${l.line} location ${l.match}`).join("; "),
  }));
  const read = Object.keys(env).length > 0 ? [file, ".shchn/config.yaml"] : [file];
  return { fragment: { writer: "proxy", read, elements: [], relations }, notes };
}

/** The proxy_pass directives of a location, inside its `if` and `limit_except` blocks too, but not in a location within it. */
function passesIn(block: NginxDirective[]): NginxDirective[] {
  return block.flatMap((d) => (d.name === "proxy_pass" ? [d] : d.block && d.name !== "location" ? passesIn(d.block) : []));
}

/** Calls `visit` on every directive, at any depth. */
function walk(directives: NginxDirective[], visit: (d: NginxDirective) => void): void {
  for (const d of directives) {
    visit(d);
    if (d.block) walk(d.block, visit);
  }
}

/** What the image's entrypoint does (envsubst): ${NAME} and $NAME for every name `env` gives, the rest as it is. */
export function fillTemplate(text: string, env: Record<string, string>): string {
  return text.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (whole, braced?: string, bare?: string) => env[braced ?? bare ?? ""] ?? whole);
}

/**
 * A value with nginx's variables replaced by what a `set` gives them in the
 * nearest scope that has one (the location, then the location around it, then
 * the server). A `set` inside an `if` only sometimes runs, so it gives no fixed
 * value; a variable with none is left marked.
 */
function expand(value: string, scopes: NginxDirective[][], seen: Set<string>): string {
  return value.replace(/\$\{(\w+)\}|\$(\w+)/g, (_whole, braced?: string, bare?: string) => {
    const name = braced ?? bare ?? "";
    const set = seen.has(name) ? undefined : fixedValue(name, scopes);
    return set === undefined ? `${OPEN}${name}${CLOSE}` : expand(set, scopes, new Set([...seen, name]));
  });
}

function fixedValue(name: string, scopes: NginxDirective[][]): string | undefined {
  for (const scope of scopes) {
    const set = scope.filter((d) => d.name === "set" && d.args[0] === `$${name}`).at(-1);
    if (set) return set.args[1] ?? "";
  }
  return undefined;
}

/** The host of a URL (http://api:3000/x → api), or undefined when it is not a URL. */
function hostOf(target: string): string | undefined {
  return /^[a-z][a-z0-9+.-]*:\/\/([^/:?#]*)/i.exec(target)?.[1] || undefined;
}

function unresolvedNames(text: string): string[] {
  return [...text.matchAll(new RegExp(`${OPEN}(\\w+)${CLOSE}`, "g"))].map((m) => m[1] ?? "");
}

// ---------- reading nginx's configuration ----------

interface Token {
  text: string;
  line: number;
  /** A word, quoted or not, or one of { } ; */
  kind: "word" | "{" | "}" | ";";
}

/**
 * nginx's configuration as directives with their arguments, blocks and lines.
 * Enough of nginx's own reader for what the extractor asks: words, quoted
 * strings, ${name} inside a word, # comments at the start of a word, and blocks.
 */
export function parseNginx(text: string, file: string): NginxDirective[] {
  const root: NginxDirective[] = [];
  const stack: Array<{ block: NginxDirective[]; line: number }> = [{ block: root, line: 0 }];
  let words: Token[] = [];
  for (const token of tokens(text, file)) {
    if (token.kind === "word") {
      words.push(token);
      continue;
    }
    const top = stack.at(-1);
    if (!top) break;
    if (token.kind === "}") {
      if (words.length > 0) throw new SystemModelError(`${file}:${words[0]?.line}: ${words[0]?.text} has no ";" before the "}" on line ${token.line}`);
      if (stack.length === 1) throw new SystemModelError(`${file}:${token.line}: a "}" closes no block`);
      stack.pop();
      continue;
    }
    const [first, ...rest] = words;
    if (!first) throw new SystemModelError(`${file}:${token.line}: "${token.kind}" with no directive before it`);
    const directive: NginxDirective = { name: first.text, args: rest.map((w) => w.text), line: first.line };
    top.block.push(directive);
    if (token.kind === "{") {
      directive.block = [];
      stack.push({ block: directive.block, line: first.line });
    }
    words = [];
  }
  if (words.length > 0) throw new SystemModelError(`${file}:${words[0]?.line}: ${words[0]?.text} is not ended with ";"`);
  const open = stack.at(-1);
  if (stack.length > 1 && open) throw new SystemModelError(`${file}:${open.line}: the block opened here is never closed`);
  return root;
}

function tokens(text: string, file: string): Token[] {
  const out: Token[] = [];
  let line = 1;
  let i = 0;
  while (i < text.length) {
    const c = text[i] ?? "";
    if (c === "\n") {
      line++;
      i++;
    } else if (/\s/.test(c)) {
      i++;
    } else if (c === "#") {
      while (i < text.length && text[i] !== "\n") i++;
    } else if (c === "{" || c === "}" || c === ";") {
      out.push({ text: c, line, kind: c });
      i++;
    } else if (c === '"' || c === "'") {
      const start = line;
      let value = "";
      i++;
      while (i < text.length && text[i] !== c) {
        if (text[i] === "\\" && i + 1 < text.length) i++;
        if (text[i] === "\n") line++;
        value += text[i];
        i++;
      }
      if (i >= text.length) throw new SystemModelError(`${file}:${start}: a quoted string is never closed`);
      i++;
      out.push({ text: value, line: start, kind: "word" });
    } else {
      let value = "";
      while (i < text.length && !/[\s;{}]/.test(text[i] ?? "")) {
        // ${name} is one word, its braces included
        if (text[i] === "$" && text[i + 1] === "{") {
          const end = text.indexOf("}", i);
          if (end < 0) throw new SystemModelError(`${file}:${line}: a "\${" is never closed`);
          value += text.slice(i, end + 1);
          i = end + 1;
          continue;
        }
        value += text[i];
        i++;
      }
      out.push({ text: value, line, kind: "word" });
    }
  }
  return out;
}
